import { useMemo } from 'react';
import { useTransactionsStore } from '../../transactions/state/transactionsStore';
import {
  findDuplicatePairs,
  likelyDuplicatePendingIds,
} from '../../../domain/duplicates/duplicate.rules';
import type { Transaction } from '../../../domain/transactions/transaction.types';

// Single-entry cache: every account card on the screen shares one pass.
let cache: {
  txns: ReadonlyArray<Transaction>;
  dismissals: unknown;
  value: ReadonlySet<string>;
} | null = null;

/**
 * Pending rows a bank-balance check must not count (the likely duplicate of
 * another row). Raw selectors + derivation outside the selector.
 */
export function usePendingDuplicateIds(): ReadonlySet<string> {
  const transactions = useTransactionsStore(state => state.transactions);
  const dismissals = useTransactionsStore(state => state.duplicateDismissals);
  return useMemo(() => {
    if (cache && cache.txns === transactions && cache.dismissals === dismissals) return cache.value;
    const value = likelyDuplicatePendingIds(findDuplicatePairs(transactions, dismissals));
    cache = { txns: transactions, dismissals, value };
    return value;
  }, [transactions, dismissals]);
}
