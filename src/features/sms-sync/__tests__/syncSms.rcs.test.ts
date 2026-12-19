/**
 * Bank alerts sent as RCS business messages live in the MMS store, never in
 * the SMS inbox. Sync reads them in a second pass through the same pipeline.
 * Synthetic data only (agent ids "qa000000", card digits "0000").
 */
import { syncSms, CancelToken, RCS_CATCHUP_KEY, rcsSyncWindow } from '../syncSms';
import { useTransactionsStore } from '../../transactions/state/transactionsStore';
import { getDatabase } from '../../../data/db/connection';
import { rowToAccount } from '../../../data/mappers/account.mapper';
import { createFakeDb, FakeDb } from '../../../test/fakeDb';
import { parseSmsReference } from '../smsReference';

jest.mock('../../../data/db/connection', () => ({
  getDatabase: jest.fn(),
  runMigrations: jest.fn(async () => undefined),
}));

jest.mock('../../../native/android/permissions/smsPermission', () => ({
  checkSmsPermission: jest.fn(async () => true),
  requestSmsPermission: jest.fn(async () => 'granted'),
}));

const mockReadInbox = jest.fn();
const mockReadRcs = jest.fn();
jest.mock('../../../native/android/sms/smsReader', () =>
  jest
    .requireActual('../../../test/helpers/fakeInbox')
    .fakeInboxModule(() => mockReadInbox(), () => mockReadRcs()),
);

const mockGetDatabase = getDatabase as jest.MockedFunction<typeof getDatabase>;

const ROW_BASE = {
  opening_balance_minor: 0,
  currency: 'INR',
  is_active: 1,
  balance_anchor_minor: null,
  balance_anchor_at: null,
  deleted_at: null,
  created_at: '2026-10-01T00:00:00.000Z',
  updated_at: '2026-10-01T00:00:00.000Z',
};
const BANK_ROW = { ...ROW_BASE, id: 'acc-qa-bank', name: 'QA Bank 9999', type: 'bank', last_four: '9999' };
const CARD_ROW = { ...ROW_BASE, id: 'acc-qa-card', name: 'QA SBI Card 0000', type: 'credit_card', last_four: '0000' };

const AGENT = 'sbi_cards_and_payment_services_qa000000_agent@rbm.goog';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** 11 Dec 2026 00:00 IST. */
const DEC11 = Date.parse('2026-12-10T18:30:00.000Z');
const START_AT = '2026-12-01T00:00:00.000Z';
const NOW = DEC11 + 20 * HOUR;
const now = () => NOW;

interface Msg {
  id: string;
  address: string;
  body: string;
  date: number;
}

/** dd/mm/yy (IST) of an epoch ms, as SBI Card writes it. */
function ddmmyy(ms: number): string {
  const ist = new Date(ms + 330 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(ist.getUTCDate())}/${pad(ist.getUTCMonth() + 1)}/${String(ist.getUTCFullYear()).slice(2)}`;
}

function rcsSpend(n: number, date: number, rupees = 1000 + n): Msg {
  return {
    id: `rcs-${n}`,
    address: AGENT,
    body: `Rs.${rupees}.50 spent on your SBI Credit Card ending 0000 at QA FUEL ${n} on ${ddmmyy(date)}. Trxn. not done by you? Report at https://qa.example/Dispute`,
    date,
  };
}

function rcsPayment(n: number, date: number): Msg {
  return {
    id: `rcs-${n}`,
    address: AGENT,
    body: 'We have received payment of Rs.2,000.00 via UPI & the same has been credited to your SBI Credit Card. Your available limit is Rs.10,000.00.',
    date,
  };
}

function smsDebit(n: number, date: number): Msg {
  return {
    id: String(n),
    address: 'AD-QABANK-S',
    body: `Rs.${200 + n}.00 debited from A/c XX9999 on ${ddmmyy(date).replace(/\//g, '-')} to QA-SHOP-${n}. Ref 00000000000${n}`,
    date,
  };
}

let db: FakeDb;
let inbox: Msg[];
let rcs: Msg[];

function catchUpState(): unknown {
  return db.tables.get('app_settings')?.get(RCS_CATCHUP_KEY)?.value ?? null;
}

function rcsRows() {
  return useTransactionsStore
    .getState()
    .transactions.filter(t => /^sms-rcs-/.test(t.sourceReferenceHash ?? ''));
}

beforeEach(() => {
  db = createFakeDb({ accounts: [BANK_ROW, CARD_ROW] });
  mockGetDatabase.mockReturnValue(db as never);
  inbox = [];
  rcs = [];
  mockReadInbox.mockImplementation(async () => inbox);
  mockReadRcs.mockImplementation(async () => rcs);
  useTransactionsStore.setState({
    smsSyncStartMode: 'custom',
    smsSyncStartAt: START_AT,
    smsLastSyncedAt: null,
    transactions: [],
    accounts: [rowToAccount(BANK_ROW), rowToAccount(CARD_ROW)],
    categories: [
      { id: 'cat-uncategorised', name: 'Uncategorised', parentId: null, type: 'both', icon: 'x', isSystem: true, archivedAt: null, color: null },
    ],
    merchantRules: {},
    approvalMode: 'manual',
    autoApproveThreshold: 90,
  });
});

afterEach(() => mockGetDatabase.mockReset());

describe('syncSms — RCS business messages (second source)', () => {
  it('reads an SBI Card spend the SMS inbox never had: one pending expense on the card account', async () => {
    rcs = [rcsSpend(1, DEC11 + 15 * HOUR)];
    const result = await syncSms({ now });

    expect(result.cancelled).toBe(false);
    expect(result.scanned).toBe(1);
    expect(result.created).toBe(1);
    expect(result.viaRule).toBe(1);
    const [row] = rcsRows();
    expect(row).toMatchObject({
      accountId: 'acc-qa-card',
      type: 'expense',
      amountMinor: 100150,
      sourceType: 'sms',
      sourceReferenceHash: `sms-rcs-1-${DEC11 + 15 * HOUR}`,
    });
    expect(row.status).toBe('pending');
    expect(parseSmsReference(row.sourceReferenceHash)).toEqual({ smsId: 'rcs-1', dateMs: DEC11 + 15 * HOUR });
  });

  it('SMS and RCS are both read; the cursor moves to the newest message of either source', async () => {
    inbox = [smsDebit(1, DEC11 + 2 * HOUR), smsDebit(2, DEC11 + 3 * HOUR)];
    rcs = [rcsSpend(1, DEC11 + 10 * HOUR), rcsSpend(2, DEC11 + 15 * HOUR)];
    const result = await syncSms({ now });

    expect(result.scanned).toBe(4);
    expect(result.created).toBe(4);
    expect(rcsRows()).toHaveLength(2);
    expect(useTransactionsStore.getState().smsLastSyncedAt).toBe(new Date(DEC11 + 15 * HOUR).toISOString());
  });

  it('the card payment (no last-4) is read and waits as a new-account suggestion, never dropped', async () => {
    rcs = [rcsPayment(1, DEC11 + 5 * HOUR)];
    const result = await syncSms({ now });

    expect(result.scanned).toBe(1);
    expect(result.notUnderstood).toBe(0);
    expect(result.suggestions).toEqual([
      expect.objectContaining({ accountKind: 'credit_card', messageCount: 1 }),
    ]);
  });

  it('first sync after the update catches RCS up from the sync start, once; later syncs read only the incremental window', async () => {
    // The SMS cursor is recent, so the normal window starts at Dec 11 minus 1 day.
    inbox = [smsDebit(1, DEC11 + 1 * HOUR)];
    useTransactionsStore.setState({ smsLastSyncedAt: new Date(DEC11 + 1 * HOUR).toISOString() });
    rcs = [rcsSpend(1, DEC11 - 6 * DAY), rcsSpend(2, DEC11 + 9 * HOUR)];

    const first = await syncSms({ now });
    expect(rcsRows()).toHaveLength(2);
    expect(first.created).toBe(3);
    expect(catchUpState()).toBe('done');

    // A business message older than the incremental window that the catch-up never saw.
    rcs = [...rcs, rcsSpend(3, DEC11 - 5 * DAY)];
    const second = await syncSms({ now });
    expect(second.created).toBe(0);
    expect(rcsRows()).toHaveLength(2);
  });

  it('progress total counts RCS messages, including the catch-up part', async () => {
    inbox = [smsDebit(1, DEC11 + 1 * HOUR)];
    useTransactionsStore.setState({ smsLastSyncedAt: new Date(DEC11 + 1 * HOUR).toISOString() });
    rcs = [rcsSpend(1, DEC11 - 6 * DAY), rcsSpend(2, DEC11 + 9 * HOUR)];
    const totals: number[] = [];
    await syncSms({ now, onProgress: p => totals.push(p.total) });
    expect(new Set(totals)).toEqual(new Set([3]));
  });

  it('an RCS read error never fails the sync: SMS rows land, the cursor moves, the catch-up is re-armed', async () => {
    db = createFakeDb({ accounts: [BANK_ROW, CARD_ROW], app_settings: [{ key: RCS_CATCHUP_KEY, value: 'done' }] });
    mockGetDatabase.mockReturnValue(db as never);
    inbox = [smsDebit(1, DEC11 + 2 * HOUR)];
    mockReadRcs.mockImplementation(async () => {
      throw new Error('provider unavailable');
    });

    const result = await syncSms({ now });
    expect(result.cancelled).toBe(false);
    expect(result.created).toBe(1);
    expect(useTransactionsStore.getState().smsLastSyncedAt).toBe(new Date(DEC11 + 2 * HOUR).toISOString());
    expect(catchUpState()).toBe('pending');

    // Next sync with RCS readable again: the catch-up reads from the sync start.
    mockReadRcs.mockImplementation(async () => [rcsSpend(1, DEC11 - 6 * DAY)]);
    await syncSms({ now });
    expect(rcsRows()).toHaveLength(1);
    expect(catchUpState()).toBe('done');
  });

  it('an RCS read error never prunes a stored new-account candidate (that pass saw nothing of its window)', async () => {
    const candidate = {
      bank_canonical: 'qa-bank',
      account_kind: 'credit_card',
      last_four: '0001',
      txn_count: 2,
      first_seen_at: DEC11 - 5 * DAY,
      last_seen_at: DEC11 - 4 * DAY,
      normalizer_version: 3,
    };
    const stored = () => Array.from(db.tables.get('account_suggestion_candidates')?.values() ?? []);
    const seedCandidate = () => {
      db = createFakeDb({
        accounts: [BANK_ROW, CARD_ROW],
        app_settings: [{ key: RCS_CATCHUP_KEY, value: 'done' }],
        account_suggestion_candidates: [candidate],
      });
      mockGetDatabase.mockReturnValue(db as never);
    };
    inbox = [smsDebit(1, DEC11 + 2 * HOUR)];

    // Control: a completed scan of both sources that no longer sees the candidate removes it.
    seedCandidate();
    await syncSms({ window: { sinceMs: DEC11 - 6 * DAY, beforeMs: NOW }, kind: 'rescan' });
    expect(stored()).toHaveLength(0);

    // The same scan with the RCS pass failing keeps it.
    seedCandidate();
    mockReadRcs.mockImplementation(async () => {
      throw new Error('provider unavailable');
    });
    const result = await syncSms({ window: { sinceMs: DEC11 - 6 * DAY, beforeMs: NOW }, kind: 'rescan' });
    expect(result.cancelled).toBe(false);
    expect(stored()).toHaveLength(1);
  });

  it('Cancel during the RCS pass keeps what was added, does not move the cursor nor finish the catch-up', async () => {
    inbox = [smsDebit(1, DEC11 + 1 * HOUR)];
    rcs = [rcsSpend(1, DEC11 + 2 * HOUR), rcsSpend(2, DEC11 + 3 * HOUR)];
    const cancel: CancelToken = { cancelled: false };
    const result = await syncSms({
      now,
      cancel,
      pageSize: 1,
      onProgress: ({ scanned }) => {
        if (scanned >= 2) cancel.cancelled = true;
      },
    });
    expect(result.cancelled).toBe(true);
    expect(result.created).toBe(2);
    expect(useTransactionsStore.getState().smsLastSyncedAt).toBeNull();
    expect(catchUpState()).toBeNull();

    const again = await syncSms({ now });
    expect(again.cancelled).toBe(false);
    expect(again.created).toBe(1);
    expect(rcsRows()).toHaveLength(2);
  });

  it('a re-sync never duplicates an RCS row (same id or a restored store with new ids)', async () => {
    rcs = [rcsSpend(1, DEC11 + 4 * HOUR)];
    await syncSms({ now });
    expect((await syncSms({ now })).created).toBe(0);
    rcs = [{ ...rcs[0], id: 'rcs-77' }];
    expect((await syncSms({ now })).created).toBe(0);
    expect(rcsRows()).toHaveLength(1);
  });

  it('a re-scan reads RCS over its window and finishes the catch-up; a gap scan leaves it pending', async () => {
    rcs = [rcsSpend(1, DEC11 - 6 * DAY)];
    const gap = await syncSms({ now, window: { sinceMs: DEC11 - 7 * DAY, beforeMs: DEC11 - 5 * DAY } });
    expect(gap.created).toBe(1);
    expect(catchUpState()).toBeNull();

    rcs = [...rcs, rcsSpend(2, DEC11 - 3 * DAY)];
    const rescan = await syncSms({
      now,
      kind: 'rescan',
      window: { sinceMs: Date.parse(START_AT), beforeMs: NOW + 1 },
    });
    expect(rescan.created).toBe(1);
    expect(catchUpState()).toBe('done');
  });

  it('no RCS sender or text in settings writes, audit rows or console output', async () => {
    inbox = [smsDebit(1, DEC11 + 1 * HOUR)];
    rcs = [rcsSpend(1, DEC11 + 2 * HOUR), rcsPayment(2, DEC11 + 3 * HOUR)];
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map(level =>
      jest.spyOn(console, level).mockImplementation(() => undefined),
    );
    try {
      await syncSms({ now, kind: 'auto' });
      const forbidden = ['rbm.goog', 'sbi_cards', 'qa000000', 'spent on', 'QA FUEL', 'received payment', 'Rs.'];
      const settingsWrites = db.calls.filter(c => /app_settings/.test(c.sql));
      expect(settingsWrites.length).toBeGreaterThan(0);
      for (const call of settingsWrites) {
        for (const word of forbidden) expect(JSON.stringify(call.params)).not.toContain(word);
      }
      for (const { row } of db.auditInserts()) {
        for (const word of forbidden) expect(String(row.metadata_json ?? '')).not.toContain(word);
      }
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});

describe('rcsSyncWindow', () => {
  const window = { sinceMs: DEC11 - DAY, beforeMs: NOW + 1 };
  it('catch-up pending: from the sync start (or the whole store when the start is "all")', () => {
    expect(rcsSyncWindow(window, START_AT, true)).toEqual({ sinceMs: Date.parse(START_AT), beforeMs: NOW + 1 });
    expect(rcsSyncWindow(window, null, true)).toEqual({ sinceMs: 0, beforeMs: NOW + 1 });
  });
  it('catch-up done: the normal window, never earlier than it already is', () => {
    expect(rcsSyncWindow(window, START_AT, false)).toBe(window);
    const early = { sinceMs: Date.parse(START_AT) - DAY, beforeMs: NOW + 1 };
    expect(rcsSyncWindow(early, START_AT, true).sinceMs).toBe(early.sinceMs);
  });
});
