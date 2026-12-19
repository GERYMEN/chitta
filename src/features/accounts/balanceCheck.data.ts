/**
 * Per-bank balance-enquiry contacts — missed-call (voice) and send-SMS
 * (keyword) numbers, keyed by Tracker's canonical bank id
 * (`bankCanonicalForText`). Sourced from the issuer `misc_information
 * .get_balance` data (public bank short-codes; no personal data). Phone-only:
 * a `tel:`/`sms:` intent opens the dialer / SMS composer — the user places the
 * call or sends the SMS. No network, no new permission.
 *
 * `keyword`: the exact message to send. `XXXX` / `XXXXXX` is replaced with the
 * account's last-4 at use; `<...>` placeholders are left for the user to fill
 * in the SMS composer.
 */
export type BalanceCheckMethod = 'call' | 'sms';
export type BalanceCheckAccountType = 'bank' | 'credit_card';

export interface BalanceCheckContact {
  method: BalanceCheckMethod;
  numbers: ReadonlyArray<string>;
  /** Only for method 'sms': the keyword/body to send. */
  keyword?: string;
}

export interface BalanceCheckEntry {
  accountType: BalanceCheckAccountType;
  contacts: ReadonlyArray<BalanceCheckContact>;
}

/** canonical bank id → balance-enquiry entries. */
export const BALANCE_CHECK: Record<string, ReadonlyArray<BalanceCheckEntry>> = {
  axis: [
    { accountType: 'bank', contacts: [{ method: 'sms', numbers: ['5676782', '+919717000002'], keyword: 'BAL' }, { method: 'call', numbers: ['18004195959'] }] },
    { accountType: 'credit_card', contacts: [{ method: 'sms', numbers: ['5676782'], keyword: 'CARDBAL XXXX' }] },
  ],
  bob: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['8468001111', '9223011311'] }] }],
  boi: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['09015135135'] }] }],
  bom: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['9222281818'] }] }],
  canara: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['09015483483'] }] }],
  csb: [{ accountType: 'bank', contacts: [{ method: 'sms', numbers: ['9895923000'], keyword: 'BAL <Account No>' }] }],
  central: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['09555244442'] }] }],
  cub: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['9278177444'] }] }],
  dbs: [{ accountType: 'bank', contacts: [{ method: 'sms', numbers: ['77767'], keyword: 'BALANCE XXXX' }] }],
  equitas: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['18001031222'] }, { method: 'sms', numbers: ['8086077575'], keyword: 'BAL' }] }],
  federal: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['8431900900'] }] }],
  hdfc: [
    { accountType: 'bank', contacts: [{ method: 'sms', numbers: ['7308080808'], keyword: 'Balance' }, { method: 'call', numbers: ['18002703333'] }] },
    { accountType: 'credit_card', contacts: [{ method: 'sms', numbers: ['5676712'], keyword: 'CCBAL XXXX' }] },
  ],
  hsbc: [{ accountType: 'bank', contacts: [{ method: 'sms', numbers: ['9611124722'], keyword: 'BAL <Account nickname>' }] }],
  icici: [
    { accountType: 'bank', contacts: [{ method: 'sms', numbers: ['+919215676766'], keyword: 'IBAL' }, { method: 'call', numbers: ['+919594612612'] }] },
    { accountType: 'credit_card', contacts: [{ method: 'sms', numbers: ['+919215676766'], keyword: 'IBALCC XXXXXX' }] },
  ],
  idbi: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['18008431122'] }] }],
  idfc: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['18002700720'] }] }],
  indian: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['9289592895'] }] }],
  indusind: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['18002741000'] }] }],
  iob: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['09210622122', '04442220004'] }] }],
  ippb: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['8424046556'] }, { method: 'sms', numbers: ['7738062873'], keyword: 'BAL' }] }],
  kbl: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['18004251445'] }] }],
  kotak: [
    { accountType: 'bank', contacts: [{ method: 'sms', numbers: ['+919971056767', '5676788'], keyword: 'BAL' }, { method: 'call', numbers: ['18002707300'] }] },
    { accountType: 'credit_card', contacts: [{ method: 'sms', numbers: ['+919971056767', '5676788'], keyword: 'CCAVBL XXXX' }] },
  ],
  kvb: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['09266292666'] }] }],
  pnb: [{ accountType: 'bank', contacts: [{ method: 'sms', numbers: ['5607040'], keyword: 'BAL <Account number>' }, { method: 'call', numbers: ['18001802223'] }] }],
  psb: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['9223984344'] }] }],
  rbl: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['18004190610'] }] }],
  saraswat: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['9223040000'] }] }],
  sbi: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['+919223766666'] }, { method: 'sms', numbers: ['09223866666'], keyword: 'MSTMT' }] }],
  sib: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['09223008488'] }] }],
  stanc: [{ accountType: 'bank', contacts: [{ method: 'sms', numbers: ['+919987123123'], keyword: 'BAL' }] }],
  svc: [{ accountType: 'bank', contacts: [{ method: 'sms', numbers: ['9820620454'], keyword: 'SBAL <Account number>' }] }],
  tmb: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['09211937373'] }] }],
  uco: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['09278792787'] }] }],
  union: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['09223008586', '09223009292'] }] }],
  yes: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['09223920000'] }] }],
  bandhan: [{ accountType: 'bank', contacts: [{ method: 'call', numbers: ['09223008666'] }, { method: 'sms', numbers: ['9223011000'], keyword: 'BAL <Account No>' }] }],
};
