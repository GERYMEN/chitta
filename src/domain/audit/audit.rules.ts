import { Transaction, TransactionType } from '../transactions/transaction.types';
import { Account, AccountType } from '../accounts/account.types';
import { AuditMetadata, SmsRunCounts } from './audit.types';
import { TransferRowSnapshot } from '../transfers/transfer.rules';
import type { MeaningRowSnapshot } from '../meaning/meaning.rules';
import { MEANING_KINDS, MeaningKind } from '../meaning/meaning.types';
import { CHAIN_SUGGESTION_KINDS, ChainSuggestionKind } from '../chains/chainSuggestion.types';

const CHAIN_KINDS: ReadonlySet<string> = new Set(CHAIN_SUGGESTION_KINDS);
function chainKindOrDefault(value: unknown): ChainSuggestionKind {
  return CHAIN_KINDS.has(String(value)) ? (value as ChainSuggestionKind) : 'incomplete';
}

/**
 * Rebuild a metadata payload from whitelisted fields only, so an object
 * that happens to carry extra properties (e.g. a whole Transaction with its
 * sanitizedPreview) can never leak them into `metadata_json`.
 */
/** IOU edit audit: the only field names kept. */
const IOU_EDIT_FIELDS: ReadonlySet<string> = new Set(['amountMinor', 'note', 'dueAt', 'direction']);

export function sanitizeAuditMetadata(
  metadata: AuditMetadata | null | undefined,
): AuditMetadata | null {
  if (!metadata) return null;
  switch (metadata.kind) {
    case 'detected':
      return {
        kind: 'detected',
        confidence: finiteOrNull(metadata.confidence),
        ...typeField('transactionType', metadata.transactionType),
      };
    case 'created':
    case 'added':
    case 'approved':
    case 'rejected':
    case 'approval_undone': {
      const type = typeOrNull(metadata.transactionType);
      return type ? { kind: metadata.kind, transactionType: type } : null;
    }
    case 'auto_approved':
      return {
        kind: 'auto_approved',
        confidence: Number(metadata.confidence),
        threshold: Number(metadata.threshold),
        ...typeField('transactionType', metadata.transactionType),
      };
    case 'edited':
      return {
        kind: 'edited',
        fields: metadata.fields.map(String),
        ...typeField('transactionType', metadata.transactionType),
        ...typeField('fromType', metadata.fromType),
        ...typeField('toType', metadata.toType),
      };
    case 'account_updated':
      return { kind: 'account_updated', fields: metadata.fields.map(String) };
    case 'deleted':
      return {
        kind: 'deleted',
        merchantName: String(metadata.merchantName),
        amountMinor: Number(metadata.amountMinor),
        type: metadata.type,
        status: metadata.status,
        ...(metadata.transferAccountId != null
          ? { transferAccountId: String(metadata.transferAccountId) }
          : {}),
      };
    case 'settings_changed':
      return {
        kind: 'settings_changed',
        key: metadata.key,
        from: String(metadata.from),
        to: String(metadata.to),
      };
    case 'rule_saved':
    case 'rule_deleted':
    case 'category_created':
    case 'category_archived':
    case 'category_restored':
      return { kind: metadata.kind, categoryId: String(metadata.categoryId) };
    case 'category_updated':
      return {
        kind: 'category_updated',
        categoryId: String(metadata.categoryId),
        fields: metadata.fields.map(String),
      };
    case 'transfer_paired':
      return {
        kind: 'transfer_paired',
        debit_id: String(metadata.debit_id),
        credit_id: String(metadata.credit_id),
        previous: {
          debit: sanitizeRowSnapshot(metadata.previous.debit),
          credit: sanitizeRowSnapshot(metadata.previous.credit),
        },
      };
    case 'transfer_unpaired':
      return {
        kind: 'transfer_unpaired',
        debit_id: String(metadata.debit_id),
        credit_id: String(metadata.credit_id),
      };
    case 'refund_linked':
      return {
        kind: 'refund_linked',
        refund_id: String(metadata.refund_id),
        expense_id: String(metadata.expense_id),
        previous_category_id: idOrNull(metadata.previous_category_id),
        category_id: idOrNull(metadata.category_id),
      };
    case 'refund_unlinked':
      return {
        kind: 'refund_unlinked',
        refund_id: String(metadata.refund_id),
        expense_id: String(metadata.expense_id),
      };
    case 'duplicate_marked':
      return {
        kind: 'duplicate_marked',
        kept_id: String(metadata.kept_id),
        duplicate_id: String(metadata.duplicate_id),
        previous: sanitizeRowSnapshot(metadata.previous),
      };
    case 'duplicate_restored':
      return {
        kind: 'duplicate_restored',
        kept_id: String(metadata.kept_id),
        duplicate_id: String(metadata.duplicate_id),
      };
    case 'backup_restored':
      return { kind: 'backup_restored', counts: sanitizeCounts(metadata.counts) };
    case 'sms_rescan':
    case 'auto_read':
      return { kind: metadata.kind, counts: sanitizeRunCounts(metadata.counts) };
    case 'account_linked':
    case 'account_unlinked': {
      const items = Number(metadata.items);
      return {
        kind: metadata.kind,
        bankCanonical: /^[a-z]{1,20}$/.test(String(metadata.bankCanonical)) ? String(metadata.bankCanonical) : 'unknown',
        accountKind: ACCOUNT_KINDS.has(String(metadata.accountKind))
          ? (metadata.accountKind as AccountType)
          : 'other',
        items: Number.isInteger(items) && items >= 0 ? items : 0,
      };
    }
    case 'transfer_marked':
      return {
        kind: 'transfer_marked',
        transaction_id: String(metadata.transaction_id),
        twin_id: idOrNull(metadata.twin_id),
        meaning: meaningOrDefault(metadata.meaning),
        rule: metadata.rule === true,
        previous: {
          transfer: sanitizeMeaningSnapshot(metadata.previous.transfer),
          twin: metadata.previous.twin ? sanitizeMeaningSnapshot(metadata.previous.twin) : null,
        },
        rule_id: idOrNull(metadata.rule_id),
        rule_created: metadata.rule_created === true,
        previous_rule_target: idOrNull(metadata.previous_rule_target),
        ...(metadata.twin_added === true ? { twin_added: true } : {}),
      };
    case 'transfer_unmarked':
      return {
        kind: 'transfer_unmarked',
        transaction_id: String(metadata.transaction_id),
        twin_id: idOrNull(metadata.twin_id),
        meaning: meaningOrDefault(metadata.meaning),
        ...(metadata.twin_only === true ? { twin_only: true } : {}),
      };
    case 'meaning_rule_removed':
      return {
        kind: 'meaning_rule_removed',
        meaning: meaningOrDefault(metadata.meaning),
        bankCanonical: /^[a-z]{1,20}$/.test(String(metadata.bankCanonical)) ? String(metadata.bankCanonical) : 'unknown',
      };
    case 'bill_created':
      return {
        kind: 'bill_created',
        billId: String(metadata.billId),
        billKind: BILL_KINDS.has(String(metadata.billKind)) ? metadata.billKind : 'manual',
        source: metadata.source === 'sms' ? 'sms' : 'manual',
        amountMinor: Number(metadata.amountMinor) || 0,
        ...(metadata.suggested === true ? { suggested: true as const } : {}),
      };
    case 'bill_updated':
      return { kind: 'bill_updated', billId: String(metadata.billId), fields: metadata.fields.map(String) };
    case 'bill_paid':
      return {
        kind: 'bill_paid',
        billId: String(metadata.billId),
        paidMinor: Number(metadata.paidMinor) || 0,
        linked: metadata.linked === true,
      };
    case 'bill_reopened':
      return { kind: 'bill_reopened', billId: String(metadata.billId) };
    case 'bill_dismissed':
      return { kind: 'bill_dismissed', billId: String(metadata.billId) };
    case 'bill_accepted':
      return { kind: 'bill_accepted', billId: String(metadata.billId) };
    case 'chain_suggested':
    case 'chain_accepted':
      return {
        kind: metadata.kind,
        childId: String(metadata.childId),
        parentId: idOrNull(metadata.parentId),
        chainKind: chainKindOrDefault(metadata.chainKind),
      };
    case 'chain_dismissed':
      return {
        kind: 'chain_dismissed',
        childId: String(metadata.childId),
        chainKind: chainKindOrDefault(metadata.chainKind),
      };
    case 'iou_person_added':
      return { kind: 'iou_person_added', personId: String(metadata.personId) };
    case 'iou_share_added':
      return {
        kind: 'iou_share_added',
        shareId: String(metadata.shareId),
        personId: String(metadata.personId),
        direction: metadata.direction === 'borrowed' ? 'borrowed' : 'lent',
        amountMinor: Number(metadata.amountMinor) || 0,
        sourceTransactionId: idOrNull(metadata.sourceTransactionId),
      };
    case 'iou_repayment_recorded':
    case 'iou_repayment_undone':
      return {
        kind: metadata.kind,
        shareId: String(metadata.shareId),
        personId: String(metadata.personId),
        direction: metadata.direction === 'borrowed' ? 'borrowed' : 'lent',
        amountMinor: Number(metadata.amountMinor) || 0,
        transactionId: idOrNull(metadata.transactionId),
      };
    case 'iou_share_deleted':
      return {
        kind: 'iou_share_deleted',
        shareId: String(metadata.shareId),
        personId: String(metadata.personId),
        direction: metadata.direction === 'borrowed' ? 'borrowed' : 'lent',
        amountMinor: Number(metadata.amountMinor) || 0,
      };
    case 'iou_share_edited':
      return {
        kind: 'iou_share_edited',
        shareId: String(metadata.shareId),
        personId: String(metadata.personId),
        direction: metadata.direction === 'borrowed' ? 'borrowed' : 'lent',
        amountMinor: Number(metadata.amountMinor) || 0,
        fields: Array.isArray(metadata.fields)
          ? metadata.fields.map(String).filter(f => IOU_EDIT_FIELDS.has(f))
          : [],
      };
    case 'tag_added':
    case 'tag_removed':
      return {
        kind: metadata.kind,
        tagId: String(metadata.tagId),
        transactionId: String(metadata.transactionId),
      };
    case 'receipt_added':
    case 'receipt_removed':
      return { kind: metadata.kind, transactionId: String(metadata.transactionId) };
    case 'budget_set':
    case 'budget_deleted':
      return {
        kind: metadata.kind,
        categoryId: idOrNull(metadata.categoryId),
        amountMinor: Number(metadata.amountMinor) || 0,
      };
    case 'budget_updated':
      return {
        kind: 'budget_updated',
        categoryId: idOrNull(metadata.categoryId),
        amountMinor: Number(metadata.amountMinor) || 0,
        fields: metadata.fields.map(String),
      };
    default:
      return null;
  }
}

/** R4e: table-name → non-negative integer count; anything else is dropped. */
function sanitizeCounts(counts: Record<string, number> | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  if (!counts || typeof counts !== 'object') return out;
  for (const [key, value] of Object.entries(counts)) {
    const n = Number(value);
    if (/^[a-z_]{1,64}$/.test(key) && Number.isInteger(n) && n >= 0) out[key] = n;
  }
  return out;
}

/**
 * R5: exactly the four run counters, each a non-negative integer (else 0).
 * R5g: plus via rule / via reader / held for disagreement when present.
 */
function sanitizeRunCounts(counts: Partial<SmsRunCounts> | null | undefined): SmsRunCounts {
  const n = (value: unknown) => {
    const v = Number(value);
    return Number.isInteger(v) && v >= 0 ? v : 0;
  };
  const out: SmsRunCounts = {
    scanned: n(counts?.scanned),
    created: n(counts?.created),
    notUnderstood: n(counts?.notUnderstood),
    autoApproved: n(counts?.autoApproved),
  };
  for (const key of ['viaRule', 'viaReader', 'heldForRuleDisagreement', 'meaningSuggested'] as const) {
    if (counts?.[key] !== undefined) out[key] = n(counts[key]);
  }
  return out;
}

/** Whitelist the enum/id/timestamp fields of a transfer row snapshot. */
function sanitizeRowSnapshot(snapshot: TransferRowSnapshot): TransferRowSnapshot {
  return {
    type: snapshot.type,
    status: snapshot.status,
    categoryId: String(snapshot.categoryId),
    approvedAt: snapshot.approvedAt == null ? null : String(snapshot.approvedAt),
    transferAccountId: snapshot.transferAccountId == null ? null : String(snapshot.transferAccountId),
    linkedTransactionId:
      snapshot.linkedTransactionId == null ? null : String(snapshot.linkedTransactionId),
    linkKind: snapshot.linkKind ?? null,
  };
}

/** R5e: a meaning row snapshot = the transfer snapshot + the account id. */
function sanitizeMeaningSnapshot(snapshot: MeaningRowSnapshot): MeaningRowSnapshot {
  return { ...sanitizeRowSnapshot(snapshot), accountId: String(snapshot.accountId) };
}

function meaningOrDefault(value: unknown): MeaningKind {
  return typeof value === 'string' && (MEANING_KINDS as ReadonlyArray<string>).includes(value)
    ? (value as MeaningKind)
    : 'transfer';
}

const ACCOUNT_KINDS: ReadonlySet<string> = new Set([
  'bank',
  'cash',
  'credit_card',
  'pay_later',
  'upi',
  'other',
]);

const BILL_KINDS: ReadonlySet<string> = new Set([
  'card_statement',
  'pay_later',
  'biller',
  'scheduled_debit',
  'manual',
]);

const TRANSACTION_TYPES: ReadonlySet<string> = new Set(['income', 'expense', 'transfer']);

/** B4: only a known type enum value survives; anything else is dropped. */
function typeOrNull(value: unknown): TransactionType | null {
  return typeof value === 'string' && TRANSACTION_TYPES.has(value) ? (value as TransactionType) : null;
}

function typeField<K extends string>(key: K, value: unknown): Partial<Record<K, TransactionType>> {
  const type = typeOrNull(value);
  return type ? ({ [key]: type } as Record<K, TransactionType>) : {};
}

/**
 * B4: audit payload of an `edited` event — changed field names, the type
 * right after the edit, and from/to when the type itself changed.
 */
export function editedMetadata(
  before: Pick<Transaction, 'type'>,
  patch: Partial<Pick<Transaction, 'type'>>,
  fields: string[],
): Extract<AuditMetadata, { kind: 'edited' }> {
  const after = patch.type ?? before.type;
  return {
    kind: 'edited',
    fields,
    transactionType: after,
    ...(after !== before.type ? { fromType: before.type, toType: after } : {}),
  };
}

function idOrNull(value: string | null | undefined): string | null {
  return value == null ? null : String(value);
}

function finiteOrNull(value: number | null): number | null {
  return value !== null && Number.isFinite(value) ? value : null;
}

/** Fields a user can change on a transaction through Edit. */
const EDITABLE_TRANSACTION_FIELDS = [
  'type',
  'amountMinor',
  'merchantName',
  'categoryId',
  'accountId',
  'paymentMethod',
  'occurredAt',
  'note',
  'transferAccountId',
] as const;

/** Names (never values) of the editable fields a patch actually changes. */
export function changedTransactionFields(
  before: Pick<Transaction, (typeof EDITABLE_TRANSACTION_FIELDS)[number]>,
  patch: Partial<Transaction>,
): string[] {
  return EDITABLE_TRANSACTION_FIELDS.filter(
    field =>
      field in patch && patch[field] !== undefined && patch[field] !== (before[field] ?? null),
  );
}

const EDITABLE_ACCOUNT_FIELDS = [
  'name',
  'type',
  'lastFour',
  'openingBalanceMinor',
  'balanceAnchorMinor',
  'balanceAnchorAt',
  'creditLimitMinor',
] as const;

export function changedAccountFields(
  before: Pick<Account, (typeof EDITABLE_ACCOUNT_FIELDS)[number]>,
  patch: Partial<Account>,
): string[] {
  return EDITABLE_ACCOUNT_FIELDS.filter(
    field => field in patch && patch[field] !== undefined && patch[field] !== before[field],
  );
}
