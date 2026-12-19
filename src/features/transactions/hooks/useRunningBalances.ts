import { useMemo } from 'react';
import { useTransactionsStore } from '../state/transactionsStore';
import { buildRunningBalances, RunningBalances } from '../../../domain/accounts/runningBalance';
import type { Transaction } from '../../../domain/transactions/transaction.types';
import type { Account } from '../../../domain/accounts/account.types';

// R14: single-entry cache so Home and Transactions (both mounted tabs) share
// one computation per (transactions, accounts) array pair.
let cache: {
  txns: ReadonlyArray<Transaction>;
  accounts: ReadonlyArray<Account>;
  value: RunningBalances;
} | null = null;

export function runningBalancesFor(
  txns: ReadonlyArray<Transaction>,
  accounts: ReadonlyArray<Account>,
): RunningBalances {
  if (cache && cache.txns === txns && cache.accounts === accounts) return cache.value;
  const value = buildRunningBalances(accounts, txns);
  cache = { txns, accounts, value };
  return value;
}

/** Raw selectors + derivation in useMemo; never computed inside a selector. */
export function useRunningBalances(): RunningBalances {
  const transactions = useTransactionsStore(state => state.transactions);
  const accounts = useTransactionsStore(state => state.accounts);
  return useMemo(() => runningBalancesFor(transactions, accounts), [transactions, accounts]);
}
