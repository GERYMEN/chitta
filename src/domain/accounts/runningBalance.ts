import { Account, AccountType } from './account.types';
import { balanceDelta } from './account.rules';
import { Transaction } from '../transactions/transaction.types';
import { affectsBalance } from '../transactions/transaction.rules';

/**
 * R14: pure passbook-style running balance per account. No I/O, no clock.
 *
 * Each counted row (approved, parseable `occurredAt`, non-zero effect on the
 * account, decided by the same `balanceDelta` calculateBalance uses) gets the
 * account balance right after it. Rows sort ascending by
 * (occurredAt ms, createdAt, id), so output never depends on input order.
 *
 * Anchor semantics: rows strictly AFTER `balanceAnchorAt` run forward from
 * the seed (`balanceAnchorMinor ?? openingBalanceMinor`, exactly
 * calculateBalance's seed) and are exact. Rows at/before the anchor are
 * BACKFILLED: the latest pre-anchor row equals the seed and each earlier row
 * is the next row's balance minus the next row's delta; they are flagged
 * `estimated`. This deliberately differs from calculateBalance(asOf < anchorAt),
 * whose engine path ignores a later anchor and starts from the opening
 * balance: the backfill keeps the history consistent with the figure the user
 * pinned instead of with the opening balance.
 *
 * Ties: rows sharing an occurredAt ms on one account have no knowable order,
 * so they are flagged `tied`. The last row of a tie group equals
 * calculateBalance(..., asOf = that instant), which counts the whole group.
 */
export type RbTxn = Pick<
  Transaction,
  'id' | 'status' | 'type' | 'amountMinor' | 'accountId' | 'occurredAt' | 'createdAt'
> &
  Partial<Pick<Transaction, 'transferAccountId'>>;

export interface RunningBalanceEntry {
  balanceMinor: number;
  deltaMinor: number;
  estimated: boolean;
  tied: boolean;
}
export type AccountRunningBalances = ReadonlyMap<string, RunningBalanceEntry>;
export type RunningBalances = ReadonlyMap<string, AccountRunningBalances>;
export const EMPTY_RUNNING_BALANCES: RunningBalances = new Map();

type RbAccount = Pick<Account, 'openingBalanceMinor' | 'balanceAnchorMinor' | 'balanceAnchorAt'>;

interface Counted {
  id: string;
  at: number;
  createdAt: string;
  delta: number;
}

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compute(
  account: RbAccount,
  accountId: string,
  rows: ReadonlyArray<RbTxn>,
): Map<string, RunningBalanceEntry> {
  const counted: Counted[] = [];
  for (const t of rows) {
    if (!affectsBalance(t)) continue;
    const at = Date.parse(t.occurredAt);
    if (Number.isNaN(at)) continue;
    const delta = balanceDelta(t, accountId);
    if (delta === 0) continue;
    counted.push({ id: t.id, at, createdAt: t.createdAt, delta });
  }
  counted.sort((a, b) => a.at - b.at || cmpStr(a.createdAt, b.createdAt) || cmpStr(a.id, b.id));

  const anchorAt = account.balanceAnchorAt ? Date.parse(account.balanceAnchorAt) : -Infinity;
  const seed = account.balanceAnchorMinor ?? account.openingBalanceMinor;
  const out = new Map<string, RunningBalanceEntry>();

  const tiedAt = new Set<number>();
  for (let i = 1; i < counted.length; i++) {
    if (counted[i].at === counted[i - 1].at) tiedAt.add(counted[i].at);
  }

  // First post-anchor index (rows are sorted by time).
  let split = counted.findIndex(c => c.at > anchorAt);
  if (split === -1) split = counted.length;

  let bal = seed;
  for (let i = split; i < counted.length; i++) {
    const c = counted[i];
    bal += c.delta;
    out.set(c.id, {
      balanceMinor: bal,
      deltaMinor: c.delta,
      estimated: false,
      tied: tiedAt.has(c.at),
    });
  }

  let next = seed;
  for (let i = split - 1; i >= 0; i--) {
    const c = counted[i];
    out.set(c.id, { balanceMinor: next, deltaMinor: c.delta, estimated: true, tied: tiedAt.has(c.at) });
    next -= c.delta;
  }
  return out;
}

export function computeRunningBalances(
  account: RbAccount,
  accountId: string,
  transactions: ReadonlyArray<RbTxn>,
): Map<string, RunningBalanceEntry> {
  return compute(account, accountId, transactions);
}

/** One grouping pass over `transactions`, then per-account computation. */
export function buildRunningBalances(
  accounts: ReadonlyArray<Pick<Account, 'id'> & RbAccount>,
  transactions: ReadonlyArray<RbTxn>,
): RunningBalances {
  const known = new Set(accounts.map(a => a.id));
  const groups = new Map<string, RbTxn[]>();
  const push = (id: string, t: RbTxn) => {
    if (!known.has(id)) return;
    const g = groups.get(id);
    if (g) g.push(t);
    else groups.set(id, [t]);
  };
  for (const t of transactions) {
    push(t.accountId, t);
    if (t.transferAccountId && t.transferAccountId !== t.accountId) {
      push(t.transferAccountId, t);
    }
  }
  const result = new Map<string, AccountRunningBalances>();
  for (const a of accounts) {
    result.set(a.id, compute(a, a.id, groups.get(a.id) ?? []));
  }
  return result;
}

/** Credit cards and pay-later wallets track what is owed, not cash held. */
export function isLiabilityType(type: AccountType): boolean {
  return type === 'credit_card' || type === 'pay_later';
}

export type BalanceLabel = 'Bal' | 'Owed' | 'Credit';

export interface RowBalance {
  accountId: string;
  amountMinor: number;
  label: BalanceLabel;
  source: 'bank' | 'tracked';
  estimated: boolean;
  bankMinor: number | null;
  trackedMinor: number | null;
  /** tracked - bank (positive = Tracker higher, as accountReconcile); null if not comparable or tied. */
  diffMinor: number | null;
}

/**
 * Balance to show on a row: the bank-reported figure when present (only for
 * the row's own, non-liability account), else the tracked running balance.
 */
export function rowBalanceFor(
  txn: Pick<Transaction, 'id' | 'accountId'> & Partial<Pick<Transaction, 'smsBalanceMinor'>>,
  accountId: string,
  balances: RunningBalances,
  account: Pick<Account, 'type'> | undefined,
): RowBalance | null {
  const sms = txn.smsBalanceMinor;
  const bankMinor =
    typeof sms === 'number' && accountId === txn.accountId && account && !isLiabilityType(account.type)
      ? sms
      : null;
  const entry = balances.get(accountId)?.get(txn.id);
  const trackedMinor = entry?.balanceMinor ?? null;
  const shown = bankMinor ?? trackedMinor;
  if (shown == null) return null;
  const liability = account ? isLiabilityType(account.type) : false;
  let label: BalanceLabel = 'Bal';
  let amountMinor = shown;
  if (liability) {
    if (shown <= 0) {
      label = 'Owed';
      amountMinor = -shown;
    } else {
      label = 'Credit';
    }
  }
  const source = bankMinor != null ? 'bank' : 'tracked';
  return {
    accountId,
    amountMinor,
    label,
    source,
    estimated: source === 'tracked' && !!entry?.estimated,
    bankMinor,
    trackedMinor,
    diffMinor: bankMinor != null && entry && !entry.tied ? entry.balanceMinor - bankMinor : null,
  };
}
