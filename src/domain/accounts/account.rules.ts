import { Account, AccountType } from './account.types';
import { Transaction } from '../transactions/transaction.types';
import { affectsBalance } from '../transactions/transaction.rules';
import { redactLast4 } from '../../shared/privacy/redaction';

/**
 * Signed effect of ONE row on `accountId`'s balance, ignoring status/date
 * (callers gate on those). income +, expense -, transfer - on its source and
 * + on its destination, a self-transfer or an unrelated account 0. Shared by
 * calculateBalance and the running-balance module so they cannot drift.
 */
export function balanceDelta(
  t: Pick<Transaction, 'type' | 'amountMinor' | 'accountId'> &
    Partial<Pick<Transaction, 'transferAccountId'>>,
  accountId: string,
): number {
  if (t.type === 'transfer') {
    // A transfer onto the same account is a no-op (never created; guarded anyway).
    if (t.accountId === accountId && t.transferAccountId !== accountId) return -t.amountMinor;
    if (t.transferAccountId === accountId && t.accountId !== accountId) return t.amountMinor;
    return 0;
  }
  if (t.accountId !== accountId) return 0;
  return t.type === 'income' ? t.amountMinor : -t.amountMinor;
}

/**
 * calculated_balance = anchor + approved_income - approved_expense for
 * approved transactions dated strictly AFTER the balance anchor
 * (docs/PROJECT.md §12). Pending and rejected transactions never affect it.
 *
 * When no anchor is set (both `balanceAnchorMinor` and `balanceAnchorAt`
 * are `null`), the anchor is `openingBalanceMinor` and every transaction
 * counts — byte-identical to the pre-anchor formula for all existing
 * accounts. When an anchor IS set, only transactions dated strictly after
 * `balanceAnchorAt` count, starting from `balanceAnchorMinor`; transactions
 * at or before the anchor are history-only and excluded from the sum here.
 *
 * Credit cards track outstanding liability rather than cash-on-hand: an
 * approved expense increases what's owed, an approved payment/income
 * (e.g. a bill payment) reduces it. The arithmetic is identical — only
 * the interpretation of the sign differs at the UI layer (a card balance is
 * negative while money is owed; Accounts shows |balance| as outstanding).
 *
 * R3a transfers: a 'transfer' row subtracts on its `accountId` (from) and
 * adds on its `transferAccountId` (to). Bank → card (bill payment) therefore
 * lowers the bank balance and raises the card balance toward 0 — i.e. it
 * REDUCES what is owed. A transfer between two non-card accounts leaves the
 * sum of both balances unchanged.
 */
export function calculateBalance(
  account: Pick<Account, 'openingBalanceMinor' | 'balanceAnchorMinor' | 'balanceAnchorAt'>,
  transactions: ReadonlyArray<
    Pick<Transaction, 'status' | 'type' | 'amountMinor' | 'accountId' | 'occurredAt'> &
      Partial<Pick<Transaction, 'transferAccountId'>>
  >,
  accountId: string,
  /**
   * R6: balance AS OF this instant (epoch ms) — only rows with
   * `occurredAt <= asOfMs` count. A user anchor newer than `asOfMs` did not
   * exist yet at that instant, so it is ignored and the pre-anchor baseline
   * (opening balance + every counted row up to `asOfMs`) is used. Omitted =
   * the current balance (unchanged behaviour).
   */
  asOfMs?: number,
): number {
  const rawAnchorAtMs = account.balanceAnchorAt ? Date.parse(account.balanceAnchorAt) : -Infinity;
  const anchorInEffect = asOfMs === undefined || rawAnchorAtMs <= asOfMs;
  const anchorMinor = anchorInEffect
    ? account.balanceAnchorMinor ?? account.openingBalanceMinor
    : account.openingBalanceMinor;
  const anchorAtMs = anchorInEffect ? rawAnchorAtMs : -Infinity;
  const cutoffMs = asOfMs ?? Infinity;

  let balance = anchorMinor;
  for (const t of transactions) {
    const at = Date.parse(t.occurredAt);
    if (!affectsBalance(t) || !(at > anchorAtMs) || at > cutoffMs) continue;
    balance += balanceDelta(t, accountId);
  }
  return balance;
}

export function isLiabilityAccount(type: AccountType): boolean {
  return type === 'credit_card';
}

/** D10: an account is soft-deleted when `deletedAt` is set. */
export function isDeletedAccount(account: Pick<Account, 'deletedAt'>): boolean {
  return account.deletedAt != null;
}

/** D10: accounts that count toward balances, pickers and SMS matching. */
export function activeAccounts<T extends Pick<Account, 'deletedAt'>>(
  accounts: ReadonlyArray<T>,
): T[] {
  return accounts.filter(account => !isDeletedAccount(account));
}

/** D10: soft-deleted accounts (shown only in the "Deleted accounts" section). */
export function deletedAccounts<T extends Pick<Account, 'deletedAt'>>(
  accounts: ReadonlyArray<T>,
): T[] {
  return accounts.filter(isDeletedAccount);
}

/**
 * Label for the account a transaction belongs to. Single source of truth for
 * every place a transaction's account is shown.
 * - active:   "HDFC Salary ••••1859" (or just the name with no last four)
 * - deleted:  "Deleted account ••1859 (HDFC Salary)" / "Deleted account (Cash)"
 * - missing:  "Unknown"
 */
export function accountDisplayLabel(
  account: Pick<Account, 'name' | 'lastFour' | 'deletedAt'> | null | undefined,
): string {
  if (!account) return 'Unknown';
  if (isDeletedAccount(account)) {
    return account.lastFour
      ? `Deleted account ••${redactLast4(account.lastFour)} (${account.name})`
      : `Deleted account (${account.name})`;
  }
  // R4c: last-4 masked while the feedback screenshot is taken.
  return account.lastFour ? `${account.name} ••••${redactLast4(account.lastFour)}` : account.name;
}
