import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { TransactionRow } from '../TransactionRow';
import { setRedacted, REDACTED_AMOUNT } from '../../../privacy/redaction';
import type { RowBalance } from '../../../../domain/accounts/runningBalance';

function rb(patch: Partial<RowBalance>): RowBalance {
  return {
    accountId: 'a1',
    amountMinor: 80000,
    label: 'Bal',
    source: 'tracked',
    estimated: false,
    bankMinor: null,
    trackedMinor: 80000,
    diffMinor: null,
    ...patch,
  };
}

function texts(node: ReactTestRenderer.ReactTestInstance): string {
  return node
    .findAll(n => (n.type as unknown as string) === 'Text')
    .map(n => [n.props.children].flat().join(''))
    .join('|');
}

async function render(balance: RowBalance | null | undefined, testID?: string) {
  let r!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    r = ReactTestRenderer.create(
      <TransactionRow
        merchantName="QA-Merchant"
        subtitle="Food"
        amountMinor={20000}
        type="expense"
        status="approved"
        icon={null}
        testID={testID}
        balance={balance}
      />,
    );
  });
  return r;
}
const line = (r: ReactTestRenderer.ReactTestRenderer, id = 'transaction-row-balance') =>
  r.root.findAll(n => n.props.testID === id && (n.type as unknown as string) === 'View');

afterEach(() => setRedacted(false));

describe('TransactionRow balance line (R14)', () => {
  it('absent without a balance', async () => {
    expect(line(await render(null))).toHaveLength(0);
    expect(line(await render(undefined))).toHaveLength(0);
  });

  it('tracked balance: "Bal ₹800", no dot, no a11y label', async () => {
    const r = await render(rb({}));
    const [v] = line(r);
    expect(texts(v)).toBe('Bal ₹800');
    expect(v.props.accessibilityLabel).toBeUndefined();
  });

  it('uses `${testID}-balance` when a testID is given', async () => {
    const r = await render(rb({}), 'row-7');
    expect(line(r, 'row-7-balance')).toHaveLength(1);
    expect(line(r)).toHaveLength(0);
  });

  it('estimated shows the "~" prefix', async () => {
    const [v] = line(await render(rb({ estimated: true })));
    expect(texts(v)).toBe('Bal ~₹800');
  });

  it('negative cash balance gets a minus', async () => {
    const [v] = line(await render(rb({ amountMinor: -5000 })));
    expect(texts(v)).toBe('Bal -₹50');
  });

  it('liability label shows Owed with positive amount', async () => {
    const [v] = line(await render(rb({ label: 'Owed', amountMinor: 12300 })));
    expect(texts(v)).toBe('Owed ₹123');
  });

  it('bank != tracked: warning dot + accessibility label', async () => {
    const r = await render(rb({ source: 'bank', bankMinor: 75000, diffMinor: 5000 }));
    const [v] = line(r);
    expect(v.props.accessibilityLabel).toBe('Bal ₹800. The bank and Chittaa balances differ.');
    // dot + text
    expect(v.children).toHaveLength(2);
  });

  it('bank == tracked (diff 0) or incomparable (null): no dot', async () => {
    for (const diffMinor of [0, null]) {
      const [v] = line(await render(rb({ source: 'bank', bankMinor: 80000, diffMinor })));
      expect(v.props.accessibilityLabel).toBeUndefined();
      expect(v.children).toHaveLength(1);
    }
  });

  it('Private mode: mask and no minus sign', async () => {
    setRedacted(true);
    const [v] = line(await render(rb({ amountMinor: -5000 })));
    const t = texts(v);
    expect(t).toBe(`Bal ${REDACTED_AMOUNT}`);
    expect(t).not.toContain('-');
  });
});
