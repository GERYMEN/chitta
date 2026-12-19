import { transactionRepository } from '../transaction.repository';
import { getDatabase } from '../../db/connection';
import { migrateTo, openTestSqlite, sqliteAvailable, TestSqlite } from '../../../test/sqliteDb';

jest.mock('../../db/connection', () => ({ getDatabase: jest.fn() }));
const mockGetDatabase = getDatabase as jest.MockedFunction<typeof getDatabase>;
const describeSql = sqliteAvailable() ? describe : describe.skip;

describeSql('R14 setSmsBalances (real SQLite)', () => {
  let t: TestSqlite;
  const UPDATED = '2026-10-01T10:00:00.000Z';
  const insert = (id: string, balance: number | null) =>
    t.raw
      .prepare(
        `INSERT INTO transactions (id,type,status,amount_minor,currency,merchant_name,category_id,account_id,payment_method,occurred_at,detected_at,source_type,sms_balance_minor,created_at,updated_at)
         VALUES (?, 'expense','approved',1000,'INR','QA','cat-qa','qa-a1','upi','2026-10-01T10:00:00.000Z','2026-10-01T10:00:00.000Z','sms',?,?,?)`,
      )
      .run(id, balance, UPDATED, UPDATED);
  const balanceOf = (id: string) => t.rows('transactions').find(r => r.id === id)?.sms_balance_minor;

  beforeEach(() => {
    t = openTestSqlite();
    migrateTo(t, 18);
    mockGetDatabase.mockReturnValue(t.db as never);
  });
  afterEach(() => {
    t.close();
    mockGetDatabase.mockReset();
  });

  it('fills a NULL, leaves updated_at alone, writes no audit, returns the count', async () => {
    insert('qa-1', null);
    const n = await transactionRepository.setSmsBalances([{ id: 'qa-1', smsBalanceMinor: 4250000 }]);
    expect(n).toBe(1);
    expect(balanceOf('qa-1')).toBe(4250000);
    expect(t.rows('transactions')[0].updated_at).toBe(UPDATED);
    expect(t.rows('audit_events')).toHaveLength(0);
  });

  it('never overwrites an existing value (not counted)', async () => {
    insert('qa-1', 100);
    insert('qa-2', null);
    const n = await transactionRepository.setSmsBalances([
      { id: 'qa-1', smsBalanceMinor: 999 },
      { id: 'qa-2', smsBalanceMinor: 500 },
    ]);
    expect(n).toBe(1);
    expect(balanceOf('qa-1')).toBe(100);
    expect(balanceOf('qa-2')).toBe(500);
  });

  it('skips non-integer / negative values and unknown ids; empty input returns 0', async () => {
    insert('qa-1', null);
    const n = await transactionRepository.setSmsBalances([
      { id: 'qa-1', smsBalanceMinor: 12.5 },
      { id: 'qa-1', smsBalanceMinor: -5 },
      { id: 'qa-1', smsBalanceMinor: Number.NaN },
      { id: 'qa-missing', smsBalanceMinor: 7 },
    ]);
    expect(n).toBe(0);
    expect(balanceOf('qa-1')).toBeNull();
    expect(await transactionRepository.setSmsBalances([])).toBe(0);
  });

  it('update(): moving a row to another account clears its bank balance; other edits keep it', async () => {
    insert('qa-1', 100);
    insert('qa-2', 200);
    const moved = await transactionRepository.update('qa-1', { accountId: 'qa-b2' });
    expect(moved.smsBalanceMinor).toBeNull();
    expect(balanceOf('qa-1')).toBeNull();
    const same = await transactionRepository.update('qa-2', { accountId: 'qa-a1', note: 'qa' });
    expect(same.smsBalanceMinor).toBe(200);
    expect(balanceOf('qa-2')).toBe(200);
  });
});
