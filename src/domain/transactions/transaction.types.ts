/**
 * R3a: 'transfer' = money moved between two of the owner's own accounts.
 * One row: `accountId` is the "from" account, `transferAccountId` the "to"
 * account. It changes both balances and never counts as income or expense.
 */
export type TransactionType = 'income' | 'expense' | 'transfer';

/**
 * R3a: what a link on a row means. 'transfer_twin' = the SMS credit half of a
 * confirmed transfer pair (kept, rejected, for dedup). R3b: 'refund' = an
 * income linked to the expense it gives money back for (not income; reduces
 * spend); 'duplicate' = a row hidden as a duplicate of the linked (kept) row
 * (rejected, kept for dedup). R10: 'iou_repayment' = an income that is
 * someone paying back an IOU share (money coming back, not earned: excluded
 * from income; linkedTransactionId = the split expense, if any).
 */
export type LinkKind = 'transfer_twin' | 'refund' | 'duplicate' | 'iou_repayment';

export type TransactionStatus = 'pending' | 'approved' | 'rejected' | 'invalid';

export type PaymentMethod = 'bank' | 'upi' | 'cash' | 'card' | 'other';

export type SourceType = 'sms' | 'notification' | 'manual';

/**
 * amount_minor is an integer (paise) — financial values are never
 * represented internally as floating-point money amounts.
 */
export interface Transaction {
  id: string;
  type: TransactionType;
  status: TransactionStatus;
  amountMinor: number;
  currency: 'INR';
  merchantName: string;
  categoryId: string;
  accountId: string;
  paymentMethod: PaymentMethod;
  occurredAt: string;
  detectedAt: string;
  approvedAt: string | null;
  note: string | null;
  sourceType: SourceType;
  sourceReferenceHash: string | null;
  /** Sanitized preview only — never the complete raw message body (docs/PROJECT.md §16). */
  sanitizedPreview: string | null;
  confidenceScore: number | null;
  parserVersion: string | null;
  bulkBatchId: string | null;
  /** R3a: the "to" account of a transfer (null/absent for income/expense). */
  transferAccountId?: string | null;
  /** R3a/R3b: the row this one is linked to (twin → transfer, refund → expense, duplicate → kept row). */
  linkedTransactionId?: string | null;
  linkKind?: LinkKind | null;
  /**
   * R5d: salted SHA-256 identity of the source SMS (32 hex) — dedupes the
   * same SMS after its inbox id changed (new phone / SMS restore). Never SMS text.
   */
  smsContentHash?: string | null;
  /** R5d: salted SHA-256 digest of the UPI/IMPS/NEFT reference (32 hex), never the ref. */
  refDigest?: string | null;
  /**
   * R11: sandbox file name of the attached receipt (files/receipts/<name>) —
   * never a content:// uri, never in a backup/export/audit. May point at a
   * missing file (restore on a new phone): the UI handles that.
   */
  receiptPath?: string | null;
  /**
   * R14: the account balance (paise) the bank SMS for this row reported right
   * after it ("Avl Bal Rs X"). A number only — never SMS text. Null when the
   * SMS gave none, the row is manual, the account is a card / pay-later (its
   * "balance" is available credit, not a ledger figure), or one SMS produced
   * several rows (the figure is after all of them). Display + comparison
   * only: it never changes a balance.
   */
  smsBalanceMinor?: number | null;
  createdAt: string;
  updatedAt: string;
}
