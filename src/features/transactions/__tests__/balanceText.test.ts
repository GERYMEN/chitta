import { balanceDiffNote, balanceMoneyText, rowBalanceValue } from '../balanceText';
import { setRedacted, REDACTED_AMOUNT } from '../../../shared/privacy/redaction';
import type { RowBalance } from '../../../domain/accounts/runningBalance';

function rb(patch: Partial<RowBalance>): RowBalance {
  return {
    accountId: 'a1',
    amountMinor: 0,
    label: 'Bal',
    source: 'tracked',
    estimated: false,
    bankMinor: null,
    trackedMinor: null,
    diffMinor: null,
    ...patch,
  };
}

afterEach(() => setRedacted(false));

describe('balanceMoneyText', () => {
  it('plain, estimated and negative forms', () => {
    expect(balanceMoneyText(50000)).toBe('₹500');
    expect(balanceMoneyText(50000, true)).toBe('~₹500');
    expect(balanceMoneyText(-50000)).toBe('-₹500');
    expect(balanceMoneyText(-50000, true)).toBe('~-₹500');
  });

  it('Private mode: mask only, no sign, no tilde', () => {
    setRedacted(true);
    expect(balanceMoneyText(-50000, true)).toBe(REDACTED_AMOUNT);
    expect(balanceMoneyText(50000)).toBe(REDACTED_AMOUNT);
  });
});

describe('rowBalanceValue', () => {
  it('cash label returns the plain amount', () => {
    expect(rowBalanceValue(rb({ label: 'Bal' }), 12300)).toBe('₹123');
    expect(rowBalanceValue(rb({ label: 'Bal' }), -12300, true)).toBe('~-₹123');
  });

  it('liability: Owed when <= 0, Credit when positive', () => {
    expect(rowBalanceValue(rb({ label: 'Owed' }), -12300)).toBe('Owed ₹123');
    expect(rowBalanceValue(rb({ label: 'Owed' }), 0)).toBe('Owed ₹0');
    expect(rowBalanceValue(rb({ label: 'Credit' }), 12300)).toBe('Credit ₹123');
    expect(rowBalanceValue(rb({ label: 'Owed' }), -12300, true)).toBe('Owed ~₹123');
  });
});

describe('balanceDiffNote', () => {
  it('null when no diff or zero', () => {
    expect(balanceDiffNote(rb({ diffMinor: null }))).toBeNull();
    expect(balanceDiffNote(rb({ diffMinor: 0 }))).toBeNull();
  });

  it('positive = Chittaa higher, negative = lower', () => {
    expect(balanceDiffNote(rb({ diffMinor: 5000 }))).toBe(
      'Chittaa shows ₹50 more than the bank reported. A transaction may be missing or duplicated.',
    );
    expect(balanceDiffNote(rb({ diffMinor: -5000 }))).toBe(
      'Chittaa shows ₹50 less than the bank reported. A transaction may be missing or duplicated.',
    );
  });

  it('Private mode: no amount and no direction', () => {
    setRedacted(true);
    for (const diffMinor of [5000, -5000]) {
      const note = balanceDiffNote(rb({ diffMinor }))!;
      expect(note).toContain('differ');
      expect(note).not.toMatch(/more|less|\d/);
    }
  });
});
