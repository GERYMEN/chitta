import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { PendingTransactionCard } from '../PendingTransactionCard';
import { useTransactionsStore } from '../../../transactions/state/transactionsStore';
import { setRedacted, REDACTED_AMOUNT } from '../../../../shared/privacy/redaction';
import type { Transaction } from '../../../../domain/transactions/transaction.types';

jest.mock('../../../../data/db/connection', () => ({
  getDatabase: jest.fn(),
  runMigrations: jest.fn(async () => undefined),
}));
jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);

const ISO = '2026-10-10T10:00:00.000Z';
function pending(patch: Partial<Transaction>): Transaction {
  return {
    id: 'p1',
    type: 'expense',
    status: 'pending',
    amountMinor: 20000,
    currency: 'INR',
    merchantName: 'QA-Merchant',
    categoryId: 'cat-food',
    accountId: 'acc-qa',
    paymentMethod: 'upi',
    occurredAt: ISO,
    detectedAt: ISO,
    approvedAt: null,
    note: null,
    sourceType: 'sms',
    sourceReferenceHash: null,
    sanitizedPreview: null,
    confidenceScore: 80,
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
async function render(t: Transaction) {
  let r!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    r = ReactTestRenderer.create(
      <PendingTransactionCard transaction={t} onApprove={jest.fn()} onReview={jest.fn()} />,
    );
  });
  mounted.push(r);
  return r;
}
const bal = (r: ReactTestRenderer.ReactTestRenderer) =>
  r.root.findAll(n => n.props.testID === 'pending-balance' && (n.type as unknown as string) === 'Text');

beforeEach(() => {
  useTransactionsStore.setState({ accounts: [], categories: [], meaningSuggestions: [] });
});
afterEach(async () => {
  await ReactTestRenderer.act(async () => {
    mounted.splice(0).forEach(r => r.unmount());
  });
  setRedacted(false);
});

describe('PendingTransactionCard bank balance (R14)', () => {
  it('shows "Bal ₹X" when the SMS reported a balance', async () => {
    const [n] = bal(await render(pending({ smsBalanceMinor: 123400 })));
    expect([n.props.children].flat().join('')).toBe('Bal ₹1,234');
  });

  it('shows zero balance (0 is a number)', async () => {
    expect(bal(await render(pending({ smsBalanceMinor: 0 })))).toHaveLength(1);
  });

  it('absent when null or undefined', async () => {
    expect(bal(await render(pending({ smsBalanceMinor: null })))).toHaveLength(0);
    expect(bal(await render(pending({})))).toHaveLength(0);
  });

  it('masked in Private mode', async () => {
    setRedacted(true);
    const [n] = bal(await render(pending({ smsBalanceMinor: 123400 })));
    expect([n.props.children].flat().join('')).toBe(`Bal ${REDACTED_AMOUNT}`);
  });
});
