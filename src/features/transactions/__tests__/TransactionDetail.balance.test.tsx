import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { TransactionDetailContent } from '../components/TransactionDetailContent';
import { useTransactionsStore } from '../state/transactionsStore';
import { setRedacted } from '../../../shared/privacy/redaction';
import type { Account } from '../../../domain/accounts/account.types';
import type { Transaction } from '../../../domain/transactions/transaction.types';

jest.mock('../../../data/db/connection', () => ({
  getDatabase: jest.fn(),
  runMigrations: jest.fn(async () => undefined),
}));
jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const { useEffect } = require('react');
  return {
    ...actual,
    useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn(), push: jest.fn() }),
    useRoute: () => ({ params: {} }),
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});

const ISO = '2026-10-10T10:00:00.000Z';
const LATER = '2026-10-20T10:00:00.000Z';

function acct(id: string, patch: Partial<Account> = {}): Account {
  return {
    id,
    name: `QA ${id}`,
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
  };
}
function tx(patch: Partial<Transaction>): Transaction {
  return {
    id: 't1',
    type: 'expense',
    status: 'approved',
    amountMinor: 20000,
    currency: 'INR',
    merchantName: 'QA-Merchant',
    categoryId: 'cat-food',
    accountId: 'acc-1',
    paymentMethod: 'upi',
    occurredAt: ISO,
    detectedAt: ISO,
    approvedAt: ISO,
    note: null,
    sourceType: 'manual',
    sourceReferenceHash: null,
    sanitizedPreview: null,
    confidenceScore: null,
    parserVersion: null,
    bulkBatchId: null,
    transferAccountId: null,
    linkedTransactionId: null,
    linkKind: null,
    createdAt: ISO,
    updatedAt: ISO,
    ...patch,
  } as Transaction;
}

const mounted: ReactTestRenderer.ReactTestRenderer[] = [];
async function render(t: Transaction, accounts: Account[]) {
  useTransactionsStore.setState({
    transactions: [t],
    accounts,
    categories: [],
    meaningSuggestions: [],
  });
  let r!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    r = ReactTestRenderer.create(
      <TransactionDetailContent
        transaction={t}
        onApprove={jest.fn()}
        onEdit={jest.fn()}
        onReject={jest.fn()}
      />,
    );
  });
  mounted.push(r);
  return r;
}
const byId = (r: ReactTestRenderer.ReactTestRenderer, id: string) =>
  r.root.findAll(n => n.props.testID === id && (n.type as unknown as string) === 'View' || (n.props.testID === id && (n.type as unknown as string) === 'Text'));
function textOf(n: ReactTestRenderer.ReactTestInstance): string {
  return n
    .findAll(x => (x.type as unknown as string) === 'Text')
    .map(x => [x.props.children].flat().join(''))
    .join('|');
}

afterEach(async () => {
  await ReactTestRenderer.act(async () => {
    mounted.splice(0).forEach(r => r.unmount());
  });
  setRedacted(false);
});

describe('TransactionDetailContent balances (R14)', () => {
  it('tracked only: Tracked balance row, no bank/diff/estimated', async () => {
    const r = await render(tx({}), [acct('acc-1')]);
    expect(textOf(byId(r, 'detail-tracked-balance')[0])).toBe('Tracked balance|₹800');
    expect(byId(r, 'detail-bank-balance')).toHaveLength(0);
    expect(byId(r, 'detail-balance-diff')).toHaveLength(0);
    expect(byId(r, 'detail-balance-estimated')).toHaveLength(0);
    expect(byId(r, 'detail-to-balance')).toHaveLength(0);
  });

  it('bank agrees with tracked: both rows, no diff note', async () => {
    const r = await render(tx({ smsBalanceMinor: 80000 }), [acct('acc-1')]);
    expect(textOf(byId(r, 'detail-bank-balance')[0])).toBe('Bank balance|₹800');
    expect(byId(r, 'detail-tracked-balance')).toHaveLength(1);
    expect(byId(r, 'detail-balance-diff')).toHaveLength(0);
  });

  it('bank differs: diff note says Chittaa shows more', async () => {
    const r = await render(tx({ smsBalanceMinor: 75000 }), [acct('acc-1')]);
    expect(textOf(byId(r, 'detail-balance-diff')[0])).toBe(
      'Chittaa shows ₹50 more than the bank reported. A transaction may be missing or duplicated.',
    );
  });

  it('bank higher than tracked: says less', async () => {
    const r = await render(tx({ smsBalanceMinor: 85000 }), [acct('acc-1')]);
    expect(textOf(byId(r, 'detail-balance-diff')[0])).toContain('Chittaa shows ₹50 less');
  });

  it('estimated (before anchor): "~" value and caption', async () => {
    const r = await render(tx({}), [
      acct('acc-1', { balanceAnchorMinor: 50000, balanceAnchorAt: LATER }),
    ]);
    expect(textOf(byId(r, 'detail-tracked-balance')[0])).toBe('Tracked balance|~₹500');
    expect(textOf(byId(r, 'detail-balance-estimated')[0])).toContain('Estimated');
  });

  it('liability account: Owed label, SMS balance ignored (no bank row)', async () => {
    const r = await render(tx({ smsBalanceMinor: 99999 }), [
      acct('acc-1', { type: 'credit_card', openingBalanceMinor: 0 }),
    ]);
    expect(byId(r, 'detail-bank-balance')).toHaveLength(0);
    expect(textOf(byId(r, 'detail-tracked-balance')[0])).toBe('Tracked balance|Owed ₹200');
  });

  it('transfer: From and To account balances', async () => {
    const r = await render(
      tx({ type: 'transfer', transferAccountId: 'acc-2', categoryId: 'cat-transfer' }),
      [acct('acc-1'), acct('acc-2', { openingBalanceMinor: 10000 })],
    );
    expect(textOf(byId(r, 'detail-tracked-balance')[0])).toBe('From account balance|₹800');
    expect(textOf(byId(r, 'detail-to-balance')[0])).toBe('To account balance|₹300');
  });

  it('Private mode masks balances and the diff amount', async () => {
    setRedacted(true);
    const r = await render(tx({ smsBalanceMinor: 75000 }), [acct('acc-1')]);
    expect(textOf(byId(r, 'detail-bank-balance')[0])).not.toMatch(/\d/);
    expect(textOf(byId(r, 'detail-balance-diff')[0])).not.toMatch(/₹\s?\d/);
  });
});
