import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { runningBalancesFor, useRunningBalances } from '../hooks/useRunningBalances';
import { useTransactionsStore } from '../state/transactionsStore';
import type { Account } from '../../../domain/accounts/account.types';
import type { Transaction } from '../../../domain/transactions/transaction.types';
import type { RunningBalances } from '../../../domain/accounts/runningBalance';

jest.mock('../../../data/db/connection', () => ({
  getDatabase: jest.fn(),
  runMigrations: jest.fn(async () => undefined),
}));

const ISO = '2026-10-10T10:00:00.000Z';
const account = (patch: Partial<Account> = {}): Account => ({
  id: 'acc-1',
  name: 'QA Bank',
  type: 'bank',
  lastFour: null,
  openingBalanceMinor: 100000,
  currency: 'INR',
  isActive: true,
  balanceAnchorMinor: null,
  balanceAnchorAt: null,
  deletedAt: null,
  creditLimitMinor: null,
  createdAt: ISO,
  updatedAt: ISO,
  ...patch,
});
const txn = (id: string): Transaction =>
  ({
    id,
    type: 'expense',
    status: 'approved',
    amountMinor: 20000,
    accountId: 'acc-1',
    occurredAt: ISO,
    createdAt: ISO,
    transferAccountId: null,
  }) as unknown as Transaction;

describe('runningBalancesFor', () => {
  it('computes balances and caches per (txns, accounts) array pair', () => {
    const txns = [txn('t1')];
    const accounts = [account()];
    const a = runningBalancesFor(txns, accounts);
    expect(a.get('acc-1')?.get('t1')?.balanceMinor).toBe(80000);
    expect(runningBalancesFor(txns, accounts)).toBe(a);
  });

  it('recomputes when either array identity changes', () => {
    const txns = [txn('t1')];
    const accounts = [account()];
    const a = runningBalancesFor(txns, accounts);
    const b = runningBalancesFor([...txns], accounts);
    expect(b).not.toBe(a);
    const c = runningBalancesFor([...txns], [...accounts]);
    expect(c).not.toBe(b);
  });
});

describe('useRunningBalances', () => {
  it('is stable across re-renders and follows the store', async () => {
    useTransactionsStore.setState({ transactions: [txn('t1')], accounts: [account()] });
    const seen: RunningBalances[] = [];
    function Probe() {
      seen.push(useRunningBalances());
      return null;
    }
    let r!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      r = ReactTestRenderer.create(<Probe />);
    });
    await ReactTestRenderer.act(async () => {
      r.update(<Probe />);
    });
    expect(seen[seen.length - 1]).toBe(seen[0]);
    expect(seen[0].get('acc-1')?.get('t1')?.balanceMinor).toBe(80000);

    await ReactTestRenderer.act(async () => {
      useTransactionsStore.setState({ transactions: [txn('t1'), txn('t2')] });
    });
    const last = seen[seen.length - 1];
    expect(last).not.toBe(seen[0]);
    expect(last.get('acc-1')?.get('t2')?.balanceMinor).toBe(60000);
    await ReactTestRenderer.act(async () => r.unmount());
  });
});
