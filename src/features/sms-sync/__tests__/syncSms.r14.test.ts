/**
 * R14 (SMS ingest) — the bank-reported balance is stored per transaction row
 * (a number only), gated, multi-record aware, and backfilled onto rows that
 * are re-read. SYNTHETIC inbox only (QA names, XX1234, refs 000000000xxx,
 * public sender codes).
 */
import { syncSms } from '../syncSms';
import { useTransactionsStore } from '../../transactions/state/transactionsStore';
import { getDatabase } from '../../../data/db/connection';
import { rowToAccount } from '../../../data/mappers/account.mapper';
import { createFakeDb, FakeDb } from '../../../test/fakeDb';
import { useSuggestionSession } from '../suggestionSession';
import { useNewAccountsStore } from '../newAccountsStore';
import { SMS_IDENTITY_SALT_KEY } from '../smsIdentitySalt';
import { setStoredRulesDocument } from '../rules/rulesLoader';
import bundled from '../rules/rules.json';
import type { RulesDocument } from '../rules/rules.types';
import { storableSmsBalance, buildSmsPendingRow } from '../smsSyncLogic';

jest.mock('../../../data/db/connection', () => ({
  getDatabase: jest.fn(),
  runMigrations: jest.fn(async () => undefined),
}));
jest.mock('../../../native/android/permissions/smsPermission', () => ({
  checkSmsPermission: jest.fn(async () => true),
  requestSmsPermission: jest.fn(async () => 'granted'),
}));
let mockInbox: Array<{ id: string; address: string; body: string; date: number }> = [];
jest.mock('../../../native/android/sms/smsReader', () =>
  jest.requireActual('../../../test/helpers/fakeInbox').fakeInboxModule(() => mockInbox),
);

const mockGetDatabase = getDatabase as jest.MockedFunction<typeof getDatabase>;
const DAY = 86_400_000;
const T0 = 1_760_000_000_000;
const RESCAN = { window: { sinceMs: 0, beforeMs: T0 + 10 * DAY }, kind: 'rescan' as const };
const HDFC = 'AD-HDFCBK-S';

function storedDoc(): RulesDocument {
  const doc = JSON.parse(JSON.stringify(bundled)) as RulesDocument;
  doc.version = 5;
  const hdfc = doc.rules.find(r => r.name === 'hdfc')!;
  hdfc.patterns.push({
    pattern_UID: 'T-QA-ODD',
    sort_UID: 2,
    sms_type: 'transaction',
    account_type: 'bank',
    flags: 'i',
    reparse: true,
    regex: 'qa odd out ([\\d.,]+) ac (\\d{4}) to ([a-z ]+?) bal ([\\d.,]+)(?:;|$)',
    data_fields: {
      transaction_type: 'debit',
      money_kind: 'spend',
      amount: { group_id: 1 },
      pan: { group_id: 2 },
      pos: { group_id: 3 },
      account_balance: { group_id: 4 },
      date: { use_sms_time: true },
    },
  } as never);
  return doc;
}

const acct = (over: Record<string, unknown> = {}) => ({
  id: 'acc-hdfc',
  name: 'HDFC Bank',
  type: 'bank',
  last_four: '1234',
  opening_balance_minor: 0,
  currency: 'INR',
  is_active: 1,
  balance_anchor_minor: null,
  balance_anchor_at: null,
  deleted_at: null,
  sms_balance_minor: null,
  sms_balance_at: null,
  sms_balance_dismissed_at: null,
  created_at: '2026-10-01T00:00:00.000Z',
  updated_at: '2026-10-01T00:00:00.000Z',
  ...over,
});

let db: FakeDb;
beforeAll(() => setStoredRulesDocument(storedDoc()));
afterAll(() => setStoredRulesDocument(null));
beforeEach(() => {
  mockInbox = [];
  const accounts = [acct()];
  db = createFakeDb({ accounts, app_settings: [{ key: SMS_IDENTITY_SALT_KEY, value: '5a'.repeat(32) }] });
  mockGetDatabase.mockReturnValue(db as never);
  useTransactionsStore.setState({
    accounts: accounts.map(row => rowToAccount(row as never)),
    transactions: [],
    smsSyncStartAt: new Date(T0 - 30 * DAY).toISOString(),
    smsLastSyncedAt: null,
    categories: [
      { id: 'cat-uncategorised', name: 'Uncategorised', parentId: null, type: 'both', icon: 'x', isSystem: true, archivedAt: null, color: null },
    ],
    merchantRules: {},
    approvalMode: 'manual',
    autoApproveThreshold: 70,
    transferDismissals: [],
    duplicateDismissals: [],
  });
  useSuggestionSession.getState().clear();
  useNewAccountsStore.setState({ rows: [] });
});
afterEach(() => mockGetDatabase.mockReset());

const txns = () => useTransactionsStore.getState().transactions;
const dbTxns = () => Array.from(db.tables.get('transactions')!.values());
const debit = (id: string, bal: string | null, date = T0) => ({
  id,
  address: HDFC,
  body: `Rs.250.00 debited from HDFC Bank A/c XX1234 on 05-11-26 to VPA qa.store@okqa (UPI 00000000${id.padStart(4, '0')}).${bal ? ` Avl Bal Rs.${bal}` : ''}`,
  date,
});

describe('R14 ingest', () => {
  it('(a) a bank debit with "Avl Bal" stores the reported paise on the row', async () => {
    mockInbox = [debit('1', '12,345.67')];
    await syncSms(RESCAN);
    expect(txns()).toHaveLength(1);
    expect(txns()[0].smsBalanceMinor).toBe(1234567);
    expect(dbTxns()[0].sms_balance_minor).toBe(1234567);
  });

  it('(b) no balance in the SMS -> null', async () => {
    mockInbox = [debit('1', null)];
    await syncSms(RESCAN);
    expect(txns()[0].smsBalanceMinor).toBeNull();
  });

  it('(c) credit_card / pay_later (and bad numbers) are never stored', () => {
    const base = { balanceMinor: 5000, accountKind: 'bank' } as const;
    expect(storableSmsBalance(base)).toBe(5000);
    expect(storableSmsBalance({ ...base, accountKind: 'credit_card' })).toBeNull();
    expect(storableSmsBalance({ ...base, accountKind: 'pay_later' })).toBeNull();
    expect(storableSmsBalance({ ...base, balanceMinor: -1 })).toBeNull();
    expect(storableSmsBalance({ ...base, balanceMinor: 10.5 })).toBeNull();
    expect(storableSmsBalance({ ...base, balanceMinor: undefined })).toBeNull();
    expect(storableSmsBalance(base, { multiRecord: true })).toBeNull();
  });

  it('(d) a multi-record SMS: no per-row balance, the account snapshot still updates', async () => {
    mockInbox = [
      { id: '7', address: HDFC, body: 'QA ODD OUT 1.00 AC 1234 TO QA STORE BAL 50.00; QA ODD OUT 2.00 AC 1234 TO QA CAFE BAL 50.00', date: T0 },
    ];
    const res = await syncSms(RESCAN);
    expect(res.created).toBe(2);
    expect(txns().map(t => t.smsBalanceMinor ?? null)).toEqual([null, null]);
    expect(dbTxns().map(r => r.sms_balance_minor ?? null)).toEqual([null, null]);
    const account = useTransactionsStore.getState().accounts[0];
    expect(account.smsBalanceMinor).toBe(5000);
  });

  it('(f) re-sync fills a null balance, never overwrites, counts unchanged', async () => {
    mockInbox = [debit('1', '77.00'), debit('2', '100.00', T0 + 1000)];
    await syncSms(RESCAN);
    const idOf = (n: string) => txns().find(t => (t.sourceReferenceHash ?? '').startsWith(`sms-${n}-`))!.id;
    const id1 = idOf('1');
    const id2 = idOf('2');
    // Row 1 predates R14 (no stored balance); row 2 keeps its value.
    await db.execute('UPDATE transactions SET sms_balance_minor = NULL WHERE id = ?', [id1]);
    useTransactionsStore.setState(s => ({
      transactions: s.transactions.map(t => (t.id === id1 ? { ...t, smsBalanceMinor: null } : t)),
    }));
    const before = txns().find(t => t.id === id1)!.updatedAt;
    const second = await syncSms(RESCAN);
    expect(second.created).toBe(0);
    const row1 = txns().find(t => t.id === id1)!;
    expect(row1.smsBalanceMinor).toBe(7700);
    expect(row1.updatedAt).toBe(before);
    expect(txns().find(t => t.id === id2)!.smsBalanceMinor).toBe(10000);
    // A third read never overwrites the stored value.
    mockInbox = [debit('1', '77.00'), debit('2', '100.00', T0 + 1000)];
    await syncSms(RESCAN);
    expect(txns().find(t => t.id === id1)!.smsBalanceMinor).toBe(7700);
  });

  it('(f) a row moved to another account is never backfilled', async () => {
    mockInbox = [debit('1', '77.00')];
    await syncSms(RESCAN);
    const id1 = txns()[0].id;
    // The user moved the row (edit / mark-as-transfer) and its figure was cleared.
    await db.execute('UPDATE transactions SET sms_balance_minor = NULL WHERE id = ?', [id1]);
    useTransactionsStore.setState(s => ({
      accounts: [...s.accounts, rowToAccount(acct({ id: 'acc-other', name: 'QA Wallet', last_four: '9999' }) as never)],
      transactions: s.transactions.map(t => (t.id === id1 ? { ...t, accountId: 'acc-other', smsBalanceMinor: null } : t)),
    }));
    mockInbox = [debit('1', '77.00')];
    await syncSms(RESCAN);
    expect(txns().find(t => t.id === id1)!.smsBalanceMinor ?? null).toBeNull();
  });

  it('(f) a same_reference match (a different SMS) never backfills', async () => {
    mockInbox = [
      { id: '1', address: HDFC, body: 'Rs.250.00 debited from HDFC Bank A/c XX1234 to QA STORE on 03-11-26. UPI Ref 000000000407', date: T0 },
    ];
    await syncSms(RESCAN);
    // Another wording / sender for the same UPI payment, now WITH a balance.
    mockInbox = [
      { id: '2', address: 'AD-HDFCBN-S', body: 'Sent Rs.250.00 From HDFC Bank A/C *1234 To QA STORE On 03/11/26 Ref 000000000407 Avl Bal Rs.55.00', date: T0 + 60_000 },
    ];
    const res = await syncSms(RESCAN);
    expect(res.created).toBe(0);
    expect(txns()).toHaveLength(1);
    expect(txns()[0].smsBalanceMinor ?? null).toBeNull();
  });

  it('(g) only the number is stored: no SMS text in the row or audit', async () => {
    mockInbox = [debit('1', '12,345.67')];
    await syncSms(RESCAN);
    const dump = JSON.stringify([
      ...dbTxns(),
      ...Array.from(db.tables.get('audit_events')?.values() ?? []),
    ]);
    expect(dump).not.toMatch(/Avl Bal/i);
    expect(dump).not.toMatch(/12,345/);
    const row = buildSmsPendingRow(
      { type: 'expense', amountMinor: 100, merchantName: 'QA', occurredAt: 'x', confidenceScore: 90, sanitizedPreview: 'Debited', sourceReferenceHash: 'h', bankName: 'HDFC', bankCanonical: 'hdfc', accountKind: 'bank', lastFour: '1234', balanceMinor: 4200 },
      'cat-uncategorised',
      'now',
    );
    expect(row.smsBalanceMinor).toBe(4200);
  });
});
