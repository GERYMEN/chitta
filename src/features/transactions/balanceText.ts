import { formatRupeesFromMinor } from '../../shared/utils/currency';
import { isRedacted } from '../../shared/privacy/redaction';
import type { RowBalance } from '../../domain/accounts/runningBalance';

/**
 * R14: money text for a balance figure. A liability ("Owed") is shown
 * positive; a negative cash balance gets a leading minus. Under Private
 * mode only the mask is returned (no sign, no "~" hint).
 */
export function balanceMoneyText(amountMinor: number, estimated = false): string {
  const money = formatRupeesFromMinor(Math.abs(amountMinor));
  if (isRedacted()) return money;
  return `${estimated ? '~' : ''}${amountMinor < 0 ? '-' : ''}${money}`;
}

/** "Owed ₹X" for cards / pay-later, the plain amount otherwise. */
export function rowBalanceValue(rb: RowBalance, amountMinor: number, estimated = false): string {
  const liability = rb.label !== 'Bal';
  if (!liability) return balanceMoneyText(amountMinor, estimated);
  // Liability: amounts arrive in account sign (<= 0 means owed).
  const owed = amountMinor <= 0;
  return `${owed ? 'Owed' : 'Credit'} ${balanceMoneyText(Math.abs(amountMinor), estimated)}`;
}

/** Sentence for a bank-vs-tracked mismatch, or null when they agree. */
export function balanceDiffNote(rb: RowBalance): string | null {
  if (rb.diffMinor == null || rb.diffMinor === 0) return null;
  // Private mode: "more" / "less" would still leak which way it is off.
  if (isRedacted()) {
    return 'Chittaa and the bank balance differ. A transaction may be missing or duplicated.';
  }
  const amount = formatRupeesFromMinor(Math.abs(rb.diffMinor));
  return rb.diffMinor > 0
    ? `Chittaa shows ${amount} more than the bank reported. A transaction may be missing or duplicated.`
    : `Chittaa shows ${amount} less than the bank reported. A transaction may be missing or duplicated.`;
}
