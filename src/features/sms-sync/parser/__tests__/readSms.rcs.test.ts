/**
 * Bank alerts sent as RCS business messages (Google Messages "verified
 * business" chats). They come from the MMS store with an RBM agent address and
 * must read exactly like the same bank's SMS. Synthetic data only: agent ids
 * use "qa000000", card digits "0000", merchants "QA …".
 */
import { readSmsMessage } from '../readSms';
import { parseSender } from '../senders';
import { identitySender, smsContentHash } from '../../smsIdentity';
import { parseSmsReference } from '../../smsReference';
import { cursorRowId, isRcsRowId, nextCursor, rowMatchesPage, compareRowsDesc } from '../../inboxPaging';

const SBI_CARD_AGENT = 'sbi_cards_and_payment_services_qa000000_agent@rbm.goog';
const HDFC_LOAN_AGENT = 'hdfc_bank_loan_services_qa000000_agent@rbm.goog';
// 11 Dec 2026, 15:03 IST.
const SMS_DATE = Date.UTC(2026, 11, 11, 9, 33, 0);

const SPEND =
  'Rs.1,234.50 spent on your SBI Credit Card ending 0000 at QA FUEL STATION on 11/12/26. Trxn. not done by you? Report at https://qa.example/Dispute';
const PAYMENT =
  'We have received payment of Rs.2,000.00 via UPI & the same has been credited to your SBI Credit Card. Your available limit is Rs.10,000.00.';

function read(address: string, body: string, id = 'rcs-12') {
  return readSmsMessage({ id, address, body, date: SMS_DATE }, { salt: 'qa-salt' });
}

describe('parseSender — RCS business agents', () => {
  it('maps a listed bank / card brand to the same issuer header as its SMS', () => {
    expect(parseSender(SBI_CARD_AGENT)).toEqual({
      kind: 'known',
      header: 'SBICRD',
      suffix: null,
      institution: 'sbi',
      institutionKind: 'card',
      rcs: true,
    });
    expect(parseSender(HDFC_LOAN_AGENT)).toMatchObject({ kind: 'known', header: 'HDFCBK', institution: 'hdfc' });
    expect(parseSender('icici_bank_qa000000_agent@rbm.goog')).toMatchObject({ header: 'ICICIB', institution: 'icici' });
    expect(parseSender('state_bank_of_india_qa000000_agent@rbm.goog')).toMatchObject({ header: 'SBIBNK' });
  });

  it('is case / whitespace tolerant', () => {
    expect(parseSender(` ${SBI_CARD_AGENT.toUpperCase()} `)).toMatchObject({ kind: 'known', header: 'SBICRD' });
  });

  it("an insurance / fund arm of a bank and any unlisted agent are 'other' (lower prior), never the bank", () => {
    for (const address of [
      'hdfc_life_insurance_qa000000_agent@rbm.goog',
      'sbi_life_insurance_qa000000_agent@rbm.goog',
      'icici_prudential_qa000000_agent@rbm.goog',
      'qa_shop_offers_qa000000_agent@rbm.goog',
    ]) {
      expect(parseSender(address)).toEqual({
        kind: 'other',
        header: null,
        suffix: null,
        institution: 'unknown',
        institutionKind: null,
        rcs: true,
      });
    }
  });

  it('an SMS (DLT) sender never carries the RCS flag', () => {
    expect(parseSender('JD-SBICRD-S').rcs).toBeUndefined();
    expect(parseSender('VM-HDFCBK').rcs).toBeUndefined();
  });

  it('only @rbm.goog agents are business senders (a plain e-mail address is not)', () => {
    expect(parseSender('qa.person@example.com').kind).toBe('other');
    expect(parseSender('qa.person@example.com').header).toBeNull();
    expect(parseSender('@rbm.goog').header).toBeNull();
  });

  it('never returns the agent address itself', () => {
    expect(JSON.stringify(parseSender(SBI_CARD_AGENT))).not.toContain('rbm');
    expect(JSON.stringify(parseSender('qa_shop_offers_qa000000_agent@rbm.goog'))).not.toContain('qa_shop');
  });
});

describe('readSmsMessage — SBI Card alerts delivered over RCS', () => {
  it('card spend reads through the SBI template, like the SMS from SBICRD', () => {
    const viaRcs = read(SBI_CARD_AGENT, SPEND);
    const viaSms = readSmsMessage({ id: '7', address: 'JD-SBICRD-S', body: SPEND, date: SMS_DATE }, { salt: 'qa-salt' });
    expect(viaRcs.label).toBe('card_spend');
    expect(viaRcs.source).toBe('rule');
    expect(viaRcs.patternUid).toBe('T-SBI-0007');
    expect(viaRcs.transaction).toMatchObject({
      type: 'expense',
      amountMinor: 123450,
      accountKind: 'credit_card',
      bankCanonical: 'sbi',
      lastFour: '0000',
      confidenceScore: viaSms.transaction!.confidenceScore,
      sourceReferenceHash: `sms-rcs-12-${SMS_DATE}`,
    });
    expect(viaRcs.transaction!.confidenceScore).toBeGreaterThanOrEqual(90);
  });

  it('card payment received reads as a credit on the SBI credit card', () => {
    const result = read(SBI_CARD_AGENT, PAYMENT);
    expect(result.label).toBe('txn_credit');
    expect(result.notUnderstood).toBeNull();
    expect(result.transaction).toMatchObject({
      type: 'income',
      amountMinor: 200000,
      accountKind: 'credit_card',
      bankCanonical: 'sbi',
    });
  });

  it('an unlisted agent still reads a real alert that names an account (lower prior)', () => {
    const result = read(
      'qa_bank_alerts_qa000000_agent@rbm.goog',
      'Rs.500.00 debited from A/c XX0000 on 11-12-26 to QA-MERCHANT. Not you? Call 0000',
    );
    expect(result.senderKind).toBe('other');
    expect(result.transaction).toMatchObject({ type: 'expense', amountMinor: 50000, lastFour: '0000' });
    expect(result.transaction!.confidenceScore).toBeLessThanOrEqual(80);
  });

  it('a promotional RCS message from an unlisted agent is never a transaction', () => {
    const result = read(
      'qa_shop_offers_qa000000_agent@rbm.goog',
      'Flat 50% off on QA shoes! Get cashback up to Rs.500 credited on your first order. Shop now: https://qa.example',
    );
    expect(result.transaction).toBeNull();
    expect(result.notUnderstood).toBeNull();
  });

  it('identity: the content hash keys on the issuer header, never the agent address', () => {
    expect(identitySender(SBI_CARD_AGENT)).toBe('SBICRD');
    expect(identitySender('qa_shop_offers_qa000000_agent@rbm.goog')).toBe('<NUMBER>');
    const msg = { address: SBI_CARD_AGENT, body: SPEND, date: SMS_DATE };
    expect(smsContentHash('qa-salt', msg)).toBe(
      smsContentHash('qa-salt', { ...msg, address: 'AX-SBICRD-T' }),
    );
  });
});

describe('readSmsMessage — RCS has no promotional (-P) marker', () => {
  const HDFC_AGENT = 'hdfc_bank_qa000000_agent@rbm.goog';
  const NO_MENTION_DEBIT = 'Rs 2,000.00 debited on 11-12-26. Ref 000000000000.';
  const CASHBACK_PROMO = 'Rs 500 cashback credited as reward points on your last shopping. Enjoy!';
  const ALERT = 'Rs 2,000.00 debited from a/c XX0000 on 11-12-26. Ref 000000000000.';

  it("a listed bank's RCS agent needs an account / card mention; its SMS header keeps the known-sender reading", () => {
    expect(readSmsMessage({ id: '7', address: 'JD-HDFCBK-S', body: NO_MENTION_DEBIT, date: SMS_DATE }).transaction).not.toBeNull();
    const rcs = read(HDFC_AGENT, NO_MENTION_DEBIT);
    expect(rcs.transaction).toBeNull();
    expect(rcs.label).toBe('not_financial');
  });

  it('a cashback / reward promo from a bank RCS agent is never a transaction', () => {
    const rcs = read(HDFC_AGENT, CASHBACK_PROMO);
    expect(rcs.transaction).toBeNull();
    expect(rcs.notUnderstood).toBeNull();
  });

  it('a real alert that names the account reads the same over RCS as over SMS', () => {
    const viaSms = readSmsMessage({ id: '7', address: 'JD-HDFCBK-S', body: ALERT, date: SMS_DATE }, { salt: 'qa-salt' });
    const viaRcs = read(HDFC_AGENT, ALERT);
    expect(viaRcs.label).toBe(viaSms.label);
    expect(viaRcs.transaction).toMatchObject({
      type: viaSms.transaction!.type,
      amountMinor: viaSms.transaction!.amountMinor,
    });
  });
});

describe('RCS row ids', () => {
  it('the SMS reference keeps the "rcs-<id>" id (View original reads it back)', () => {
    expect(parseSmsReference(`sms-rcs-12-${SMS_DATE}`)).toEqual({ smsId: 'rcs-12', dateMs: SMS_DATE });
    expect(parseSmsReference(`sms-34-${SMS_DATE}`)).toEqual({ smsId: '34', dateMs: SMS_DATE });
    expect(parseSmsReference(`sms-rcsx-12-${SMS_DATE}`)).toBeNull();
    expect(parseSmsReference(`sms-rcs--12-${SMS_DATE}`)).toBeNull();
  });

  it('paging uses the numeric MMS id behind "rcs-<id>"', () => {
    expect(cursorRowId('rcs-45')).toBe(45);
    expect(cursorRowId('45')).toBe(45);
    expect(isRcsRowId('rcs-45')).toBe(true);
    expect(isRcsRowId('45')).toBe(false);
    const page = [
      { id: 'rcs-9', date: 2000 },
      { id: 'rcs-4', date: 1000 },
    ];
    expect(nextCursor(page, { beforeMs: 3000, beforeId: 0 })).toEqual({ beforeMs: 1000, beforeId: 4 });
    expect(rowMatchesPage({ id: 'rcs-3', date: 1000 }, 0, { beforeMs: 1000, beforeId: 4 })).toBe(true);
    expect(rowMatchesPage({ id: 'rcs-4', date: 1000 }, 0, { beforeMs: 1000, beforeId: 4 })).toBe(false);
    expect([{ id: 'rcs-2', date: 5 }, { id: 'rcs-10', date: 5 }].sort(compareRowsDesc)[0].id).toBe('rcs-10');
  });
});
