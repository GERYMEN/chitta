import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

jest.mock('../../../../data/db/connection', () => ({ getDatabase: jest.fn(), runMigrations: jest.fn() }));
jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
    useFocusEffect: jest.fn(),
  };
});

import { BillsScreen } from '../BillsScreen';
import { useBillsStore } from '../../state/billsStore';
import { useTransactionsStore } from '../../../transactions/state/transactionsStore';
import { Bill } from '../../../../domain/bills/bill.types';

function bill(partial: Partial<Bill>): Bill {
  return {
    id: 'bill-1',
    accountId: null,
    kind: 'card_statement',
    payee: 'QA Bank',
    amountDueMinor: 500000,
    minDueMinor: null,
    statementDate: null,
    dueDate: '2099-01-10T06:30:00.000Z',
    status: 'suggested',
    paidMinor: 0,
    paidTransactionId: null,
    source: 'sms',
    sourceHash: 'hash-1',
    repeat: 'none',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...partial,
  };
}

describe('BillsScreen R15 suggestions', () => {
  const acceptSuggestion = jest.fn(async () => undefined);
  const dismiss = jest.fn(async () => undefined);

  beforeEach(() => {
    acceptSuggestion.mockClear();
    dismiss.mockClear();
    useTransactionsStore.setState({ accounts: [], transactions: [] });
    useBillsStore.setState({
      bills: [bill({ id: 'sg-1' }), bill({ id: 'open-1', status: 'open', source: 'manual', sourceHash: null })],
      refresh: async () => undefined,
      acceptSuggestion,
      dismiss,
    });
  });

  function render() {
    let tree: ReactTestRenderer.ReactTestRenderer | undefined;
    ReactTestRenderer.act(() => {
      tree = ReactTestRenderer.create(<BillsScreen />);
    });
    return tree!;
  }

  it('shows SMS suggestions in their own section with Add and Dismiss', () => {
    const tree = render();
    expect(tree.root.findAllByProps({ testID: 'bills-suggested' }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: 'bill-suggestion-sg-1' }).length).toBeGreaterThan(0);
    // The open bill is not listed as a suggestion.
    expect(tree.root.findAllByProps({ testID: 'bill-suggestion-open-1' })).toHaveLength(0);
    ReactTestRenderer.act(() => tree.unmount());
  });

  it('Add to bills adds that suggestion; Dismiss dismisses it', async () => {
    const tree = render();
    await ReactTestRenderer.act(async () => {
      tree.root.findByProps({ testID: 'bill-suggestion-add-sg-1' }).props.onPress();
    });
    expect(acceptSuggestion).toHaveBeenCalledWith(expect.objectContaining({ id: 'sg-1' }));
    await ReactTestRenderer.act(async () => {
      tree.root.findByProps({ testID: 'bill-suggestion-dismiss-sg-1' }).props.onPress();
    });
    expect(dismiss).toHaveBeenCalledWith(expect.objectContaining({ id: 'sg-1' }));
    ReactTestRenderer.act(() => tree.unmount());
  });

  it('no suggestion section when there are none', () => {
    useBillsStore.setState({ bills: [bill({ id: 'open-1', status: 'open' })] });
    const tree = render();
    expect(tree.root.findAllByProps({ testID: 'bills-suggested' })).toHaveLength(0);
    ReactTestRenderer.act(() => tree.unmount());
  });
});
