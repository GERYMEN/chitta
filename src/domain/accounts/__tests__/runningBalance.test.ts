import { calculateBalance } from '../account.rules';
import {
  RbTxn,
  buildRunningBalances,
  computeRunningBalances,
  isLiabilityType,
  rowBalanceFor,
} from '../runningBalance';

const NO_ANCHOR = { openingBalanceMinor: 100000, balanceAnchorMinor: null, balanceAnchorAt: null };
let n = 0;
function tx(over: Partial<RbTxn> & { occurredAt: string }): RbTxn {
  n += 1;
  return {
    id: `t${n}`,
    status: 'approved',
    type: 'expense',
    amountMinor: 1000,
    accountId: 'A',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}
const d = (day: number, h = 0) => `2026-03-${String(day).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00.000Z`;

describe('computeRunningBalances', () => {
  it('runs forward from opening with no anchor', () => {
    const a = tx({ id: 'a', occurredAt: d(1), amountMinor: 500 });
    const b = tx({ id: 'b', occurredAt: d(2), type: 'income', amountMinor: 2000 });
    const m = computeRunningBalances(NO_ANCHOR, 'A', [b, a]);
    expect(m.get('a')).toEqual({ balanceMinor: 99500, deltaMinor: -500, estimated: false, tied: false });
    expect(m.get('b')?.balanceMinor).toBe(101500);
    expect(m.get('b')?.balanceMinor).toBe(calculateBalance(NO_ANCHOR, [a, b], 'A'));
  });

  it('anchor: forward after, backfill before and at', () => {
    const acct = { openingBalanceMinor: 0, balanceAnchorMinor: 50000, balanceAnchorAt: d(10) };
    const pre1 = tx({ id: 'p1', occurredAt: d(8), amountMinor: 300 });
    const atAnchor = tx({ id: 'p2', occurredAt: d(10), type: 'income', amountMinor: 700 });
    const post = tx({ id: 'q1', occurredAt: d(12), amountMinor: 200 });
    const m = computeRunningBalances(acct, 'A', [post, pre1, atAnchor]);
    expect(m.get('p2')).toMatchObject({ balanceMinor: 50000, estimated: true });
    expect(m.get('p1')).toMatchObject({ balanceMinor: 49300, estimated: true });
    expect(m.get('q1')).toMatchObject({ balanceMinor: 49800, estimated: false });
    expect(m.get('q1')?.balanceMinor).toBe(calculateBalance(acct, [pre1, atAnchor, post], 'A'));
  });

  it('ignores pending, rejected, invalid, NaN dates, other accounts', () => {
    const rows = [
      tx({ id: 'x1', occurredAt: d(1), status: 'pending' }),
      tx({ id: 'x2', occurredAt: d(1), status: 'rejected' }),
      tx({ id: 'x3', occurredAt: d(1), status: 'invalid' as RbTxn['status'] }),
      tx({ id: 'x4', occurredAt: 'garbage' }),
      tx({ id: 'x5', occurredAt: d(1), accountId: 'Z' }),
      tx({ id: 'ok', occurredAt: d(2) }),
    ];
    const m = computeRunningBalances(NO_ANCHOR, 'A', rows);
    expect([...m.keys()]).toEqual(['ok']);
    expect(m.get('ok')?.balanceMinor).toBe(99000);
  });

  it('transfers: source minus, destination plus, null destination, self no-op', () => {
    const t = tx({ id: 'tr', occurredAt: d(1), type: 'transfer', amountMinor: 400, transferAccountId: 'B' });
    const nul = tx({ id: 'nl', occurredAt: d(2), type: 'transfer', amountMinor: 100, transferAccountId: null });
    const self = tx({ id: 'sf', occurredAt: d(3), type: 'transfer', amountMinor: 900, transferAccountId: 'A' });
    const A = computeRunningBalances(NO_ANCHOR, 'A', [t, nul, self]);
    const B = computeRunningBalances(NO_ANCHOR, 'B', [t, nul, self]);
    expect(A.get('tr')?.balanceMinor).toBe(99600);
    expect(A.get('nl')?.balanceMinor).toBe(99500);
    expect(A.has('sf')).toBe(false);
    expect(B.get('tr')).toMatchObject({ balanceMinor: 100400, deltaMinor: 400 });
    expect(B.has('nl')).toBe(false);
  });

  it('ties: flagged, deterministic, group end equals engine', () => {
    const x = tx({ id: 'b', occurredAt: d(1), amountMinor: 100 });
    const y = tx({ id: 'a', occurredAt: d(1), amountMinor: 200 });
    const z = tx({ id: 'c', occurredAt: d(2), amountMinor: 50 });
    const m1 = computeRunningBalances(NO_ANCHOR, 'A', [x, y, z]);
    const m2 = computeRunningBalances(NO_ANCHOR, 'A', [z, y, x]);
    expect(m1).toEqual(m2);
    expect(m1.get('a')).toMatchObject({ tied: true, balanceMinor: 99800 });
    expect(m1.get('b')).toMatchObject({ tied: true, balanceMinor: 99700 });
    expect(m1.get('c')?.tied).toBe(false);
    expect(m1.get('b')?.balanceMinor).toBe(
      calculateBalance(NO_ANCHOR, [x, y, z], 'A', Date.parse(d(1))),
    );
  });

  it('shuffled input never changes output; untied rows equal engine asOf', () => {
    const rows: RbTxn[] = [];
    for (let i = 1; i <= 20; i++) {
      rows.push(
        tx({
          id: `r${i}`,
          occurredAt: d(1 + (i % 9), i % 3),
          type: i % 4 === 0 ? 'income' : i % 5 === 0 ? 'transfer' : 'expense',
          amountMinor: 100 * i,
          transferAccountId: i % 5 === 0 ? 'B' : null,
        }),
      );
    }
    const acct = { openingBalanceMinor: 7, balanceAnchorMinor: 9000, balanceAnchorAt: d(3) };
    const base = computeRunningBalances(acct, 'A', rows);
    let seed = 1;
    for (let k = 0; k < 10; k++) {
      const shuffled = [...rows].sort(() => ((seed = (seed * 16807) % 2147483647) % 2) - 0.5);
      expect(computeRunningBalances(acct, 'A', shuffled)).toEqual(base);
    }
    for (const r of rows) {
      const e = base.get(r.id);
      if (!e || e.estimated) continue;
      const at = Date.parse(r.occurredAt);
      if (!e.tied) expect(e.balanceMinor).toBe(calculateBalance(acct, rows, 'A', at));
    }
  });
});

describe('buildRunningBalances', () => {
  it('equals per-account compute and skips unknown accounts', () => {
    const accounts = [
      { id: 'A', ...NO_ANCHOR },
      { id: 'B', openingBalanceMinor: 5, balanceAnchorMinor: null, balanceAnchorAt: null },
    ];
    const rows = [
      tx({ id: 'u1', occurredAt: d(1) }),
      tx({ id: 'u2', occurredAt: d(2), type: 'transfer', transferAccountId: 'B' }),
      tx({ id: 'u3', occurredAt: d(3), accountId: 'Q' }),
    ];
    const all = buildRunningBalances(accounts, rows);
    expect(all.has('Q')).toBe(false);
    for (const a of accounts) {
      expect(all.get(a.id)).toEqual(computeRunningBalances(a, a.id, rows));
    }
  });
});

describe('rowBalanceFor', () => {
  const rows = [
    tx({ id: 'r1', occurredAt: d(1), amountMinor: 1000 }),
    tx({ id: 'r2', occurredAt: d(2), type: 'transfer', amountMinor: 500, transferAccountId: 'B' }),
  ];
  const accts = [
    { id: 'A', ...NO_ANCHOR },
    { id: 'B', ...NO_ANCHOR },
  ];
  const bal = buildRunningBalances(accts, rows);

  it('tracked when no bank figure; null when neither', () => {
    const r = rowBalanceFor({ id: 'r1', accountId: 'A' }, 'A', bal, { type: 'bank' });
    expect(r).toMatchObject({ source: 'tracked', amountMinor: 99000, label: 'Bal', diffMinor: null });
    expect(rowBalanceFor({ id: 'nope', accountId: 'A' }, 'A', bal, { type: 'bank' })).toBeNull();
  });

  it('bank wins and diff = tracked - bank', () => {
    const r = rowBalanceFor({ id: 'r1', accountId: 'A', smsBalanceMinor: 98000 }, 'A', bal, { type: 'bank' });
    expect(r).toMatchObject({ source: 'bank', amountMinor: 98000, bankMinor: 98000, trackedMinor: 99000, diffMinor: 1000, estimated: false });
  });

  it('bank figure ignored on destination side and on liability accounts', () => {
    const dest = rowBalanceFor({ id: 'r2', accountId: 'A', smsBalanceMinor: 1 }, 'B', bal, { type: 'bank' });
    expect(dest).toMatchObject({ source: 'tracked', bankMinor: null, amountMinor: 100500 });
    const cc = rowBalanceFor({ id: 'r1', accountId: 'A', smsBalanceMinor: 1 }, 'A', bal, { type: 'pay_later' });
    expect(cc?.source).toBe('tracked');
  });

  it('liability labels', () => {
    const owed = { id: 'C', openingBalanceMinor: -5000, balanceAnchorMinor: null, balanceAnchorAt: null };
    const rs = [
      tx({ id: 'c1', occurredAt: d(1), accountId: 'C', amountMinor: 1000 }),
      tx({ id: 'c2', occurredAt: d(2), accountId: 'C', type: 'income', amountMinor: 9000 }),
    ];
    const b = buildRunningBalances([owed], rs);
    expect(rowBalanceFor(rs[0], 'C', b, { type: 'credit_card' })).toMatchObject({ label: 'Owed', amountMinor: 6000 });
    expect(rowBalanceFor(rs[1], 'C', b, { type: 'credit_card' })).toMatchObject({ label: 'Credit', amountMinor: 3000 });
    expect(isLiabilityType('pay_later')).toBe(true);
    expect(isLiabilityType('bank')).toBe(false);
  });

  it('diff null when tied; estimated carried for tracked', () => {
    const acct = { id: 'A', openingBalanceMinor: 0, balanceAnchorMinor: 5000, balanceAnchorAt: d(5) };
    const t1 = tx({ id: 'e1', occurredAt: d(1) });
    const t2 = tx({ id: 'e2', occurredAt: d(1) });
    const b = buildRunningBalances([acct], [t1, t2]);
    expect(rowBalanceFor(t1, 'A', b, { type: 'bank' })?.estimated).toBe(true);
    expect(rowBalanceFor({ id: 'e1', accountId: 'A', smsBalanceMinor: 1 }, 'A', b, { type: 'bank' })?.diffMinor).toBeNull();
  });
});
