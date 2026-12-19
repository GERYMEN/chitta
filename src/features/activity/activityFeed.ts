import { AuditFeedEvent, SmsRunCounts } from '../../domain/audit/audit.types';
import {
  Transaction,
  TransactionType,
} from '../../domain/transactions/transaction.types';
import { Account } from '../../domain/accounts/account.types';
import { Category } from '../../domain/categories/category.types';
import { categoryLabel } from '../../domain/categories/category.rules';
import { formatRupeesFromMinor } from '../../shared/utils/currency';
import { REDACTED_TEXT, redactLast4 } from '../../shared/privacy/redaction';
import { institutionDisplayName } from '../sms-sync/parser/institutions';
import {
  SmsSyncStartMode,
  START_MODE_LABEL,
  syncStartLabel,
} from '../../domain/settings/smsSyncStart.rules';

/**
 * Pure sentence building for the Activity feed. No React, no store — every
 * string the feed shows comes from here and is unit-tested.
 */

export type ImpactTone =
  | 'income'
  | 'expense'
  | 'pending'
  | 'negative'
  | 'neutral';

export interface ActivityItem {
  id: string;
  eventAt: string;
  icon: string;
  sentence: string;
  impact: { text: string; tone: ImpactTone } | null;
  /** Set for transaction events — the row opens Transaction Detail. */
  transactionId: string | null;
  /** The transaction no longer exists (Detail shows "Transaction deleted"). */
  transactionDeleted: boolean;
}

export interface ActivityContext {
  /** Live transaction, if it still exists. */
  transaction?: Pick<
    Transaction,
    'merchantName' | 'amountMinor' | 'type'
  > | null;
  account?: Pick<Account, 'name' | 'lastFour'> | null;
  /**
   * R3a: for a transfer subject — `account` is the "from" account and this
   * the "to" account (looked up by the screen from the row / snapshot).
   */
  transferAccount?: Pick<Account, 'name' | 'lastFour'> | null;
  /** R2: the category a rule/category event refers to (looked up by id). */
  category?: Pick<Category, 'name' | 'archivedAt'> | null;
  /**
   * R3b: the OTHER row of a refund/duplicate event — the original expense of
   * a refund, the kept row of a duplicate (looked up by the id in metadata).
   */
  linkedTransaction?: Pick<Transaction, 'merchantName'> | null;
  /**
   * B4: the row's type AT EVENT TIME (typesAtEventTime). When set it replaces
   * the live row's type, so e.g. the "added" event of an expense later marked
   * as a transfer still reads "You added …", not "You moved …".
   */
  typeAtEvent?: TransactionType | null;
}

export interface ActivityOptions {
  /**
   * R2 T0: amounts are private by default. When false (the default) every
   * amount in the sentence and the impact line renders as MASKED_AMOUNT.
   */
  showAmounts?: boolean;
  /**
   * R4c: feedback screenshot (redaction on) — merchant / payee names render
   * as REDACTED_TEXT and amounts stay masked.
   */
  hideNames?: boolean;
}

export const MASKED_AMOUNT = '₹ ••••';

const ICON: Record<AuditFeedEvent['eventType'], string> = {
  detected: 'message-text-outline',
  created: 'plus-circle-outline',
  added: 'plus-circle-outline',
  auto_approved: 'lightning-bolt',
  approved: 'check-circle-outline',
  edited: 'pencil-outline',
  rejected: 'close-circle-outline',
  deleted: 'trash-can-outline',
  account_created: 'wallet-plus-outline',
  account_updated: 'wallet-outline',
  account_removed: 'bank-remove',
  account_restored: 'backup-restore',
  settings_changed: 'tune-variant',
  rule_saved: 'bookmark-check-outline',
  rule_deleted: 'bookmark-remove-outline',
  category_created: 'tag-plus-outline',
  category_updated: 'tag-outline',
  category_archived: 'archive-outline',
  category_restored: 'archive-arrow-up-outline',
  transfer_paired: 'swap-horizontal',
  transfer_unpaired: 'undo-variant',
  refund_linked: 'cash-refund',
  refund_unlinked: 'link-variant-off',
  duplicate_marked: 'content-duplicate',
  duplicate_restored: 'backup-restore',
  approval_undone: 'undo-variant',
  backup_restored: 'database-import-outline',
  sms_rescan: 'message-text-clock-outline',
  account_linked: 'link-variant',
  account_unlinked: 'link-variant-off',
  auto_read: 'message-badge-outline',
  transfer_marked: 'swap-horizontal',
  transfer_unmarked: 'undo-variant',
  meaning_rule_removed: 'playlist-remove',
  bill_created: 'file-document-outline',
  bill_updated: 'file-document-edit-outline',
  bill_paid: 'file-check-outline',
  bill_reopened: 'file-refresh-outline',
  bill_dismissed: 'file-remove-outline',
  bill_accepted: 'file-plus-outline',
  chain_suggested: 'link-variant',
  chain_accepted: 'link-variant',
  chain_dismissed: 'link-variant-off',
  budget_set: 'gauge',
  budget_updated: 'gauge',
  budget_deleted: 'gauge-empty',
  iou_person_added: 'account-plus-outline',
  iou_share_added: 'account-cash-outline',
  iou_repayment_recorded: 'check-circle-outline',
  iou_repayment_undone: 'undo-variant',
  iou_share_deleted: 'account-remove-outline',
  iou_share_edited: 'pencil-outline',
  tag_added: 'tag-plus-outline',
  tag_removed: 'tag-remove-outline',
  receipt_added: 'receipt',
  receipt_removed: 'image-remove',
};

/** R5i (G3): the relation a chain suggestion proposes (for Activity sentences). */
const CHAIN_RELATION: Record<string, string> = {
  duplicate: 'a repeat',
  refund_link: 'a refund',
  transfer_twin: 'a transfer',
  incomplete: 'a matching alert',
};

const FIELD_LABEL: Record<string, string> = {
  type: 'type',
  amountMinor: 'amount',
  merchantName: 'merchant',
  categoryId: 'category',
  accountId: 'account',
  paymentMethod: 'payment method',
  occurredAt: 'date',
  note: 'notes',
  transferAccountId: 'to account',
  name: 'name',
  lastFour: 'last four digits',
  openingBalanceMinor: 'opening balance',
  balanceAnchorMinor: 'balance',
  balanceAnchorAt: 'balance date',
  icon: 'icon',
  color: 'colour',
};

interface Subject {
  merchantName: string;
  amountMinor: number;
  type: TransactionType;
}

function amountLabel(amountMinor: number, show: boolean): string {
  return show
    ? formatRupeesFromMinor(amountMinor, { showPaise: true })
    : MASKED_AMOUNT;
}

/** Signed amount, or the mask (no sign either — the amount stays private). */
function flowAmount(
  amountMinor: number,
  type: TransactionType,
  show: boolean,
): string {
  return show ? signedAmount(amountMinor, type) : MASKED_AMOUNT;
}

/**
 * "-₹50.00" for an expense, "+₹50.00" for income (DESIGN.md flow notation).
 * R3a: a transfer has no sign (it is neither in nor out of your money).
 */
export function signedAmount(
  amountMinor: number,
  type: TransactionType,
): string {
  if (type === 'transfer')
    return formatRupeesFromMinor(amountMinor, { showPaise: true });
  return type === 'income'
    ? formatRupeesFromMinor(amountMinor, {
        showPaise: true,
        showPositiveSign: true,
      })
    : formatRupeesFromMinor(-amountMinor, { showPaise: true });
}

/** R3a: "QA Wallet 8888" / "HDFC ••1234" — a transfer side in a sentence. */
export function transferSideLabel(
  account: Pick<Account, 'name' | 'lastFour'> | null | undefined,
): string {
  if (!account) return 'an account';
  return account.lastFour
    ? `${account.name} ••${redactLast4(account.lastFour)}`
    : account.name;
}

/** R3a: "You moved ₹ •••• from A to B" (masked unless amounts are shown). */
export function movedSentence(
  amountMinor: number,
  from: Pick<Account, 'name' | 'lastFour'> | null | undefined,
  to: Pick<Account, 'name' | 'lastFour'> | null | undefined,
  show: boolean,
): string {
  return `You moved ${amountLabel(amountMinor, show)} from ${transferSideLabel(
    from,
  )} to ${transferSideLabel(to)}`;
}

const TRANSFER_NOTE = 'not income or expense';

export function accountShortLabel(
  account: Pick<Account, 'name' | 'lastFour'> | null | undefined,
): string {
  if (!account) return 'an account';
  return account.lastFour ? `••${redactLast4(account.lastFour)}` : account.name;
}

function fieldList(fields: ReadonlyArray<string>): string {
  const labels = fields.map(field => FIELD_LABEL[field] ?? field);
  return labels.length > 0
    ? `Changed ${labels.join(', ')}`
    : 'No visible changes';
}

function balanceImpact(
  subject: Subject | null,
  show: boolean,
): ActivityItem['impact'] {
  if (!subject) return null;
  if (subject.type === 'transfer') {
    return {
      text: `Moved between your accounts · ${TRANSFER_NOTE}`,
      tone: 'neutral',
    };
  }
  return {
    text: `Balance ${flowAmount(subject.amountMinor, subject.type, show)}`,
    tone: subject.type === 'income' ? 'income' : 'expense',
  };
}

function subjectFor(
  event: AuditFeedEvent,
  context: ActivityContext,
): Subject | null {
  const base: Subject | null = context.transaction
    ? context.transaction
    : event.metadata?.kind === 'deleted'
    ? event.metadata
    : event.deletedSnapshot ?? null;
  if (!base) return null;
  // The deleted event's own snapshot is already "as it was"; others take the
  // event-time type when known (B4).
  if (event.metadata?.kind === 'deleted' || !context.typeAtEvent) return base;
  return {
    merchantName: base.merchantName,
    amountMinor: base.amountMinor,
    type: context.typeAtEvent,
  };
}

/** The type an event recorded itself (B4 metadata; none on pre-R4 events). */
function recordedType(event: AuditFeedEvent): TransactionType | null {
  const metadata = event.metadata;
  if (!metadata) return null;
  switch (metadata.kind) {
    case 'created':
    case 'added':
    case 'approved':
    case 'rejected':
    case 'approval_undone':
      return metadata.transactionType;
    case 'detected':
    case 'auto_approved':
      return metadata.transactionType ?? null;
    case 'edited':
      return metadata.toType ?? metadata.transactionType ?? null;
    case 'deleted':
      return metadata.type;
    default:
      return null;
  }
}

/**
 * B4: the transaction type each event's row had AT EVENT TIME, by event id.
 * `events` must be newest first (feed order). Walking back in time per row:
 *  1. an event that recorded its type (R4 metadata) uses it;
 *  2. otherwise the type is derived from later type-changing events: an
 *     `edited` fromType, the `transfer_paired` previous snapshot (both rows),
 *     a `transfer_unpaired` (the row was a transfer before the undo), or a
 *     pre-R4 type edit (Mark as transfer: income if the account also moved,
 *     else expense — R3a's patch; an income/expense edit flipped the other);
 *  3. otherwise the current row's type (or its deleted snapshot's).
 */
export function typesAtEventTime(
  events: ReadonlyArray<AuditFeedEvent>,
  currentType: (transactionId: string) => TransactionType | null,
): Map<string, TransactionType> {
  const result = new Map<string, TransactionType>();
  // Type of each row at the point the walk has reached (going back in time).
  const typeNow = new Map<string, TransactionType>();
  const known = (id: string, event: AuditFeedEvent): TransactionType | null =>
    typeNow.get(id) ??
    currentType(id) ??
    event.deletedSnapshot?.type ??
    (event.metadata?.kind === 'deleted' ? event.metadata.type : null);

  for (const event of events) {
    const id = event.transactionId;
    const metadata = event.metadata;
    if (metadata?.kind === 'transfer_paired') {
      // After pairing the debit is the transfer; before, both rows had their snapshot types.
      result.set(event.id, 'transfer');
      typeNow.set(metadata.debit_id, metadata.previous.debit.type);
      typeNow.set(metadata.credit_id, metadata.previous.credit.type);
      continue;
    }
    if (metadata?.kind === 'transfer_unpaired') {
      const after = known(metadata.debit_id, event);
      if (after) result.set(event.id, after);
      typeNow.set(metadata.debit_id, 'transfer');
      continue;
    }
    // R5e: a confirmed money meaning — same shape as a pairing (twin optional).
    if (metadata?.kind === 'transfer_marked') {
      result.set(event.id, 'transfer');
      typeNow.set(metadata.transaction_id, metadata.previous.transfer.type);
      if (metadata.twin_id && metadata.previous.twin)
        typeNow.set(metadata.twin_id, metadata.previous.twin.type);
      continue;
    }
    if (metadata?.kind === 'transfer_unmarked') {
      const after = known(metadata.transaction_id, event);
      if (after) result.set(event.id, after);
      typeNow.set(metadata.transaction_id, 'transfer');
      continue;
    }
    if (!id) continue;
    const at = recordedType(event) ?? known(id, event);
    if (!at) continue;
    result.set(event.id, at);
    let before: TransactionType = at;
    if (metadata?.kind === 'edited') {
      if (metadata.fromType) before = metadata.fromType;
      else if (!metadata.toType && metadata.fields.includes('type')) {
        before =
          at === 'transfer'
            ? metadata.fields.includes('accountId')
              ? 'income'
              : 'expense'
            : at === 'income'
            ? 'expense'
            : 'income';
      }
    }
    typeNow.set(id, before);
  }
  return result;
}

/** "QA-Merchant-07 ₹50.00" (or "QA-Merchant-07 ₹ ••••"), or "a transaction". */
function subjectText(subject: Subject | null, show: boolean): string {
  return subject
    ? `${subject.merchantName} ${amountLabel(subject.amountMinor, show)}`
    : 'a transaction';
}

export function describeActivity(
  event: AuditFeedEvent,
  context: ActivityContext = {},
  options: ActivityOptions = {},
): ActivityItem {
  const hideNames = options.hideNames ?? false;
  const show = (options.showAmounts ?? false) && !hideNames;
  const rawSubject = subjectFor(event, context);
  const subject =
    rawSubject && hideNames
      ? { ...rawSubject, merchantName: REDACTED_TEXT }
      : rawSubject;
  const what = subjectText(subject, show);
  const merchant = subject ? subject.merchantName : null;
  const categoryName = context.category
    ? categoryLabel(context.category)
    : 'a category';
  const accountLabel = accountShortLabel(context.account);
  const isTransfer = subject?.type === 'transfer';
  const moved = subject
    ? movedSentence(
        subject.amountMinor,
        context.account,
        context.transferAccount,
        show,
      )
    : 'You moved money between your accounts';
  let sentence: string;
  let impact: ActivityItem['impact'] = null;

  switch (event.eventType) {
    case 'created':
      if (isTransfer) {
        sentence = moved;
        impact = {
          text: `Between your accounts · ${TRANSFER_NOTE}`,
          tone: 'neutral',
        };
        break;
      }
      sentence = `You added ${what}`;
      impact = { text: 'Waiting for approval', tone: 'pending' };
      break;
    case 'added':
      // R5: a record the user typed is recorded straight away.
      sentence = `You added ${what}`;
      impact = { text: 'Recorded · counts in your totals', tone: 'neutral' };
      break;
    case 'transfer_paired':
      sentence = moved;
      impact = {
        text: `Confirmed as a transfer · ${TRANSFER_NOTE}`,
        tone: 'neutral',
      };
      break;
    case 'transfer_unpaired':
      sentence = subject
        ? `You undid a transfer of ${amountLabel(subject.amountMinor, show)}`
        : 'You undid a transfer';
      impact = { text: 'Both items restored as they were', tone: 'neutral' };
      break;
    case 'transfer_marked': {
      // R5e: a card bill / cash withdrawal / wallet top-up / own transfer.
      const md =
        event.metadata?.kind === 'transfer_marked' ? event.metadata : null;
      const byRule = md?.rule;
      sentence = moved;
      // R5e-FIX K1: a late matching SMS joined an existing transfer as its twin.
      impact = md?.twin_added
        ? {
            text: `Matching alert joined this transfer · ${TRANSFER_NOTE}`,
            tone: 'neutral',
          }
        : {
            text: `${
              byRule
                ? 'Recorded by your automatic rule'
                : 'Confirmed as a transfer'
            } · ${TRANSFER_NOTE}`,
            tone: 'neutral',
          };
      break;
    }
    case 'transfer_unmarked': {
      const twinOnly =
        event.metadata?.kind === 'transfer_unmarked' &&
        event.metadata.twin_only;
      sentence = subject
        ? `You undid a transfer of ${amountLabel(subject.amountMinor, show)}`
        : 'You undid a transfer';
      impact = {
        text: twinOnly
          ? 'Matching alert restored as it was'
          : 'Restored as it was',
        tone: 'neutral',
      };
      break;
    }
    case 'meaning_rule_removed': {
      const md =
        event.metadata?.kind === 'meaning_rule_removed' ? event.metadata : null;
      sentence = md
        ? `You removed an automatic money rule for ${institutionDisplayName(
            md.bankCanonical,
          )} SMS`
        : 'You removed an automatic money rule';
      impact = {
        text: 'Matching SMS will be asked about again',
        tone: 'neutral',
      };
      break;
    }
    case 'refund_linked':
    case 'refund_unlinked': {
      const refundAmount = subject
        ? amountLabel(subject.amountMinor, show)
        : MASKED_AMOUNT;
      const original = context.linkedTransaction
        ? hideNames
          ? REDACTED_TEXT
          : context.linkedTransaction.merchantName
        : 'an expense';
      sentence =
        event.eventType === 'refund_linked'
          ? `You linked a ${refundAmount} refund to ${original}`
          : `You unlinked a ${refundAmount} refund from ${original}`;
      impact =
        event.eventType === 'refund_linked'
          ? { text: 'Not income · reduces spending', tone: 'neutral' }
          : { text: 'Counts as income again', tone: 'neutral' };
      break;
    }
    case 'duplicate_marked':
      sentence = `You marked ${what} as a duplicate`;
      impact = { text: 'Hidden · not in totals or balances', tone: 'neutral' };
      break;
    case 'duplicate_restored':
      sentence = `You restored ${what} — not a duplicate`;
      impact = { text: 'Back exactly as it was', tone: 'neutral' };
      break;
    case 'detected': {
      sentence = `Detected ${what} from SMS`;
      const confidence =
        event.metadata?.kind === 'detected' &&
        event.metadata.confidence !== null
          ? ` · ${Math.round(event.metadata.confidence)}% match`
          : '';
      impact = { text: `Waiting for approval${confidence}`, tone: 'pending' };
      break;
    }
    case 'auto_approved': {
      const confidence =
        event.metadata?.kind === 'auto_approved'
          ? ` at ${Math.round(event.metadata.confidence)}% match`
          : '';
      // R2b: the Pending "Auto-approve (N)" button audits actor 'user'.
      sentence =
        event.actor === 'user'
          ? `You auto-approved ${what}${confidence}`
          : `Auto-approved ${what}${confidence}`;
      impact = balanceImpact(subject, show);
      break;
    }
    case 'approved':
      sentence = `You approved ${what}`;
      impact = balanceImpact(subject, show);
      break;
    case 'approval_undone':
      sentence = `You undid the approval of ${what}`;
      impact = { text: 'Back in Pending · not in balance', tone: 'pending' };
      break;
    case 'rejected':
      sentence = `You rejected ${what}`;
      impact = { text: 'Not counted in balance', tone: 'neutral' };
      break;
    case 'edited': {
      const fields =
        event.metadata?.kind === 'edited' ? event.metadata.fields : [];
      if (
        isTransfer &&
        fields.includes('type') &&
        fields.includes('transferAccountId')
      ) {
        // R3a "Mark as transfer" converted an income/expense.
        sentence = moved;
        impact = {
          text: `Marked as a transfer · ${TRANSFER_NOTE}`,
          tone: 'neutral',
        };
        break;
      }
      sentence = `You edited ${
        subject ? subject.merchantName : 'a transaction'
      }`;
      impact = { text: fieldList(fields), tone: 'neutral' };
      break;
    }
    case 'deleted': {
      sentence = `You deleted ${what}`;
      const snapshot =
        event.metadata?.kind === 'deleted'
          ? event.metadata
          : event.deletedSnapshot;
      impact =
        snapshot?.status === 'approved' && snapshot.type === 'transfer'
          ? { text: 'Balances moved back', tone: 'negative' }
          : snapshot?.status === 'approved'
          ? {
              text: `No longer in balance (was ${flowAmount(
                snapshot.amountMinor,
                snapshot.type,
                show,
              )})`,
              tone: 'negative',
            }
          : { text: 'Removed from records', tone: 'negative' };
      break;
    }
    case 'account_created':
      sentence = `You added account ${accountLabel}`;
      impact = { text: 'New money source', tone: 'neutral' };
      break;
    case 'account_updated':
      sentence = `You updated account ${accountLabel}`;
      impact = {
        text: fieldList(
          event.metadata?.kind === 'account_updated'
            ? event.metadata.fields
            : [],
        ),
        tone: 'neutral',
      };
      break;
    case 'account_removed':
      sentence = `You removed account ${accountLabel}`;
      impact = {
        text: 'Left totals · its transactions are kept',
        tone: 'negative',
      };
      break;
    case 'account_restored':
      sentence = `You restored account ${accountLabel}`;
      impact = { text: 'Counted in totals again', tone: 'income' };
      break;
    case 'settings_changed':
      ({ sentence, impact } = describeSettingsChange(event));
      break;
    case 'rule_saved':
      sentence = merchant
        ? `You set ${merchant} to always use ${categoryName}`
        : `You saved a merchant rule for ${categoryName}`;
      impact = { text: 'Applies to future SMS items', tone: 'neutral' };
      break;
    case 'rule_deleted':
      sentence = `You removed a merchant rule for ${categoryName}`;
      impact = {
        text: 'Future SMS items go to Uncategorised',
        tone: 'neutral',
      };
      break;
    case 'category_created':
      sentence = `You created category ${categoryName}`;
      impact = { text: 'New category', tone: 'neutral' };
      break;
    case 'category_updated':
      sentence = `You updated category ${categoryName}`;
      impact = {
        text: fieldList(
          event.metadata?.kind === 'category_updated'
            ? event.metadata.fields
            : [],
        ),
        tone: 'neutral',
      };
      break;
    case 'category_archived':
      sentence = `You archived category ${
        context.category?.name ?? 'a category'
      }`;
      impact = {
        text: 'Hidden from pickers · items keep their label',
        tone: 'neutral',
      };
      break;
    case 'category_restored':
      sentence = `You restored category ${context.category?.name ?? 'a category'}`;
      impact = { text: 'Back in pickers', tone: 'neutral' };
      break;
    case 'backup_restored': {
      const counts =
        event.metadata?.kind === 'backup_restored' ? event.metadata.counts : {};
      const n = counts.transactions ?? 0;
      sentence = 'You restored Chittaa from a backup';
      impact = {
        text: `All data replaced · ${n} transaction${n === 1 ? '' : 's'}`,
        tone: 'neutral',
      };
      break;
    }
    case 'account_linked':
    case 'account_unlinked': {
      const md =
        event.metadata?.kind === 'account_linked' ||
        event.metadata?.kind === 'account_unlinked'
          ? event.metadata
          : null;
      const from = md
        ? `${institutionDisplayName(md.bankCanonical)} SMS`
        : 'SMS';
      const n = md?.items ?? 0;
      if (event.eventType === 'account_linked') {
        sentence = `You linked ${from} to ${accountLabel}`;
        impact = {
          text: `${n} item${
            n === 1 ? '' : 's'
          } added to Pending · future SMS go there`,
          tone: 'neutral',
        };
      } else {
        sentence = `You undid linking ${from} to ${accountLabel}`;
        impact = {
          text: `${n} pending item${n === 1 ? '' : 's'} removed`,
          tone: 'neutral',
        };
      }
      break;
    }
    case 'sms_rescan':
    case 'auto_read': {
      const counts =
        event.metadata?.kind === 'sms_rescan' ||
        event.metadata?.kind === 'auto_read'
          ? event.metadata.counts
          : { scanned: 0, created: 0, notUnderstood: 0, autoApproved: 0 };
      const described = describeSmsRun(event.eventType, counts);
      sentence = described.sentence;
      impact = described.impact;
      break;
    }
    case 'bill_created': {
      const amount =
        event.metadata?.kind === 'bill_created' ? amountLabel(event.metadata.amountMinor, show) : MASKED_AMOUNT;
      const fromSms = event.metadata?.kind === 'bill_created' && event.metadata.source === 'sms';
      const suggested = event.metadata?.kind === 'bill_created' && event.metadata.suggested === true;
      sentence = fromSms ? `A bill for ${amount} was found` : `You added a bill for ${amount}`;
      impact = suggested
        ? { text: 'Suggested · waiting for you to add it', tone: 'pending' }
        : { text: 'Bill added · not a transaction', tone: 'neutral' };
      break;
    }
    case 'bill_accepted':
      sentence = 'You added a suggested bill';
      impact = { text: 'Bill added · not a transaction', tone: 'neutral' };
      break;
    case 'bill_updated':
      sentence = 'A bill was updated';
      impact = { text: 'Bill details changed', tone: 'neutral' };
      break;
    case 'bill_paid': {
      const amount =
        event.metadata?.kind === 'bill_paid' ? amountLabel(event.metadata.paidMinor, show) : MASKED_AMOUNT;
      sentence = `You marked a bill paid${amount !== MASKED_AMOUNT ? ` · ${amount}` : ''}`;
      impact = { text: 'Bill paid', tone: 'neutral' };
      break;
    }
    case 'bill_reopened':
      sentence = 'A bill was reopened';
      impact = { text: 'Bill is open again', tone: 'pending' };
      break;
    case 'bill_dismissed':
      sentence = 'You dismissed a bill';
      impact = { text: 'Bill dismissed', tone: 'neutral' };
      break;
    case 'chain_suggested': {
      const chainKind = event.metadata?.kind === 'chain_suggested' ? event.metadata.chainKind : 'incomplete';
      const relation = CHAIN_RELATION[chainKind] ?? 'a link';
      sentence =
        chainKind === 'incomplete'
          ? `The rules flagged ${what} — waiting for a matching alert`
          : `The rules linked ${what} as ${relation}`;
      impact = { text: 'Waiting in Review · nothing changed yet', tone: 'pending' };
      break;
    }
    case 'chain_accepted': {
      const chainKind = event.metadata?.kind === 'chain_accepted' ? event.metadata.chainKind : 'incomplete';
      const relation = CHAIN_RELATION[chainKind] ?? 'a link';
      sentence = `You accepted ${what} as ${relation}`;
      impact = { text: 'Linked by rules', tone: 'neutral' };
      break;
    }
    case 'chain_dismissed':
      sentence = `You dismissed a rule link for ${what}`;
      impact = { text: 'Kept as separate items', tone: 'neutral' };
      break;
    case 'budget_set':
    case 'budget_updated':
    case 'budget_deleted': {
      // R5c (D-g): the budgeted scope — "overall" or a category name. The
      // amount follows the masked-amount rule; the audit never stores a name.
      const md =
        event.metadata?.kind === 'budget_set' ||
        event.metadata?.kind === 'budget_updated' ||
        event.metadata?.kind === 'budget_deleted'
          ? event.metadata
          : null;
      const scope = md && md.categoryId === null ? 'overall' : `the ${categoryName}`;
      const amount = md ? amountLabel(md.amountMinor, show) : MASKED_AMOUNT;
      if (event.eventType === 'budget_deleted') {
        sentence = `You removed ${scope} budget`;
        impact = { text: 'No longer tracked', tone: 'neutral' };
      } else if (event.eventType === 'budget_updated') {
        sentence = `You changed ${scope} budget to ${amount}`;
        impact = { text: 'Monthly spending cap', tone: 'neutral' };
      } else {
        sentence = `You set ${scope} budget to ${amount}`;
        impact = { text: 'Monthly spending cap', tone: 'neutral' };
      }
      break;
    }
    case 'iou_person_added':
      // R10: the person's name is user content and is not in the audit.
      sentence = 'You added a person to your IOU list';
      impact = { text: 'Personal ledger only', tone: 'neutral' };
      break;
    case 'iou_share_added': {
      const md = event.metadata?.kind === 'iou_share_added' ? event.metadata : null;
      const amount = md ? amountLabel(md.amountMinor, show) : MASKED_AMOUNT;
      sentence =
        md?.direction === 'borrowed'
          ? `You noted you owe ${amount}`
          : `You noted someone owes you ${amount}`;
      impact = { text: 'Spend unchanged · tracked in IOUs', tone: 'neutral' };
      break;
    }
    case 'iou_repayment_recorded': {
      const md = event.metadata?.kind === 'iou_repayment_recorded' ? event.metadata : null;
      const amount = md ? amountLabel(md.amountMinor, show) : MASKED_AMOUNT;
      sentence =
        md?.direction === 'borrowed' ? `You marked ${amount} as paid back` : `You recorded ${amount} paid back to you`;
      impact = { text: md?.transactionId ? 'Linked credit is not income' : 'Settled', tone: 'neutral' };
      break;
    }
    case 'iou_repayment_undone':
      sentence = 'You undid an IOU repayment';
      impact = { text: 'Open again', tone: 'pending' };
      break;
    case 'iou_share_deleted': {
      const md = event.metadata?.kind === 'iou_share_deleted' ? event.metadata : null;
      sentence = `You removed an IOU of ${md ? amountLabel(md.amountMinor, show) : MASKED_AMOUNT}`;
      impact = { text: 'No longer tracked', tone: 'neutral' };
      break;
    }
    case 'iou_share_edited': {
      const md = event.metadata?.kind === 'iou_share_edited' ? event.metadata : null;
      sentence = `You edited an IOU · now ${md ? amountLabel(md.amountMinor, show) : MASKED_AMOUNT}`;
      impact = { text: 'IOU details changed', tone: 'neutral' };
      break;
    }
    case 'tag_added':
      sentence = 'You added a tag';
      impact = { text: 'Amounts unchanged', tone: 'neutral' };
      break;
    case 'tag_removed':
      sentence = 'You removed a tag';
      impact = { text: 'Amounts unchanged', tone: 'neutral' };
      break;
    case 'receipt_added':
      sentence = 'You attached a receipt';
      impact = { text: 'Stays on this phone', tone: 'neutral' };
      break;
    case 'receipt_removed':
      sentence = 'You removed a receipt';
      impact = { text: 'Amounts unchanged', tone: 'neutral' };
      break;
    default:
      sentence = 'Something changed';
  }

  const isTransactionEvent = event.transactionId !== null;
  return {
    id: event.id,
    eventAt: event.eventAt,
    icon: ICON[event.eventType] ?? 'history',
    sentence,
    impact,
    transactionId: event.transactionId,
    transactionDeleted: isTransactionEvent && !context.transaction,
  };
}

/** R5: reader runs — counts only. */
export function describeSmsRun(
  type: 'sms_rescan' | 'auto_read',
  counts: SmsRunCounts,
): Pick<ActivityItem, 'sentence' | 'impact'> {
  const parts = [`${counts.created} new`];
  if (counts.notUnderstood > 0)
    parts.push(`${counts.notUnderstood} not understood`);
  // R5h: runs never approve; an older audit's autoApproved count is not shown.
  // R5g: two readers disagreed — those items wait in Pending for a check.
  if ((counts.heldForRuleDisagreement ?? 0) > 0)
    parts.push(`${counts.heldForRuleDisagreement} to check`);
  if (type === 'auto_read') {
    return {
      sentence: `Read automatically: ${parts.join(' · ')}`,
      impact: {
        text: 'New SMS arrived · new items wait in Pending',
        tone: 'pending',
      },
    };
  }
  return {
    sentence: `You re-read your messages with the new reader: ${parts.join(
      ' · ',
    )}`,
    impact: {
      text: `Scanned ${counts.scanned} SMS · existing items unchanged`,
      tone: 'neutral',
    },
  };
}

function describeSettingsChange(
  event: AuditFeedEvent,
): Pick<ActivityItem, 'sentence' | 'impact'> {
  const metadata = event.metadata;
  if (metadata?.kind !== 'settings_changed') {
    return { sentence: 'You changed approval settings', impact: null };
  }
  if (
    metadata.key === 'sms_sync_start_at' ||
    metadata.key === 'sms_sync_start_mode'
  ) {
    return describeSyncStartChange(
      event.actor,
      metadata.key,
      metadata.from,
      metadata.to,
    );
  }
  if (metadata.key === 'sms_auto_read') {
    return {
      sentence:
        metadata.to === 'on'
          ? 'You turned on reading new SMS automatically'
          : 'You turned off reading new SMS automatically',
      impact: { text: 'Sync SMS still works by hand', tone: 'neutral' },
    };
  }
  if (metadata.key === 'hide_amounts') {
    return {
      sentence: metadata.to === 'on' ? 'You turned on Private mode' : 'You turned off Private mode',
      impact: { text: 'Amounts, names, notes and card numbers are masked', tone: 'neutral' },
    };
  }
  if (metadata.key === 'app_lock_enabled') {
    return {
      sentence: metadata.to === 'on' ? 'You turned on App lock' : 'You turned off App lock',
      impact: null,
    };
  }
  if (metadata.key === 'theme_mode') {
    return {
      sentence:
        metadata.to === 'system'
          ? 'You set the theme to follow your phone'
          : `You set the theme to ${metadata.to === 'dark' ? 'dark' : 'light'}`,
      impact: null,
    };
  }
  if (metadata.key === 'app_lock_timeout') {
    return {
      sentence:
        metadata.to === 'immediate'
          ? 'You set App lock to ask every time you leave the app'
          : `You set App lock to ask after ${metadata.to} ${metadata.to === '1' ? 'minute' : 'minutes'} away`,
      impact: null,
    };
  }
  if (
    metadata.key === 'notif_bills' ||
    metadata.key === 'notif_recurring' ||
    metadata.key === 'notif_weekly'
  ) {
    const what =
      metadata.key === 'notif_bills'
        ? 'bill reminders'
        : metadata.key === 'notif_recurring'
        ? 'recurring payment reminders'
        : 'the weekly summary';
    return {
      sentence: `You turned ${metadata.to === 'on' ? 'on' : 'off'} ${what}`,
      impact: null,
    };
  }
  if (metadata.key === 'notif_weekly_day' || metadata.key === 'notif_weekly_hour') {
    return { sentence: 'You changed when the weekly summary arrives', impact: null };
  }
  if (metadata.key === 'notif_recurring_series') {
    return { sentence: 'You changed which recurring payments send a reminder', impact: null };
  }
  if (metadata.key === 'secure_screen') {
    return {
      sentence:
        metadata.to === 'on'
          ? 'You turned on Hide in recents and block screenshots'
          : 'You turned off Hide in recents and block screenshots',
      impact: null,
    };
  }
  if (metadata.key === 'approval_mode') {
    return {
      sentence:
        metadata.to === 'auto'
          ? 'You turned on auto-approve'
          : 'You turned off auto-approve',
      impact: { text: 'Applies to future SMS syncs', tone: 'neutral' },
    };
  }
  return {
    sentence: `You set the auto-approve threshold to ${metadata.to}%`,
    impact: { text: `Was ${metadata.from}%`, tone: 'neutral' },
  };
}

const UNSET = 'unset';

/** R4b: '' = whole inbox; 'unset' = the key did not exist yet (upgrade). */
function syncStartValueLabel(value: string): string {
  if (value === UNSET) return 'not set';
  return syncStartLabel(value === '' ? null : value);
}

function describeSyncStartChange(
  actor: AuditFeedEvent['actor'],
  key: 'sms_sync_start_at' | 'sms_sync_start_mode',
  from: string,
  to: string,
): Pick<ActivityItem, 'sentence' | 'impact'> {
  if (key === 'sms_sync_start_mode') {
    const label = START_MODE_LABEL[to as SmsSyncStartMode] ?? to;
    const was = START_MODE_LABEL[from as SmsSyncStartMode];
    return {
      sentence:
        actor === 'system'
          ? `SMS sync start mode set to ${label}`
          : `You chose SMS sync start: ${label}`,
      impact: was ? { text: `Was ${was}`, tone: 'neutral' } : null,
    };
  }
  const target = syncStartValueLabel(to);
  return {
    sentence:
      actor === 'system'
        ? `SMS sync start set to ${target}`
        : to === ''
        ? 'You set SMS sync to read the whole inbox'
        : `You set SMS sync to start from ${target}`,
    impact:
      actor === 'system' && from === UNSET
        ? { text: 'Set automatically on update', tone: 'neutral' }
        : { text: `Was ${syncStartValueLabel(from)}`, tone: 'neutral' },
  };
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** "Just now", "5 min ago", "3 h ago" (same day), else the time of day. */
export function formatRelativeTime(
  iso: string,
  now: Date = new Date(),
): string {
  const date = new Date(iso);
  const diffMs = now.getTime() - date.getTime();
  if (diffMs < 60_000) return 'Just now';
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 60) return `${minutes} min ago`;
  if (isSameDay(date, now)) return `${Math.floor(minutes / 60)} h ago`;
  return date.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export function dayHeading(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (isSameDay(date, now)) return 'Today';
  if (isSameDay(date, yesterday)) return 'Yesterday';
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

export interface ActivitySection {
  title: string;
  data: ActivityItem[];
}

/** Items must already be newest first; keeps that order within each day. */
export function groupActivityByDay(
  items: ReadonlyArray<ActivityItem>,
  now: Date = new Date(),
): ActivitySection[] {
  const sections: ActivitySection[] = [];
  let currentKey: string | null = null;
  for (const item of items) {
    const date = new Date(item.eventAt);
    const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    if (key !== currentKey) {
      sections.push({ title: dayHeading(item.eventAt, now), data: [] });
      currentKey = key;
    }
    sections[sections.length - 1].data.push(item);
  }
  return sections;
}
