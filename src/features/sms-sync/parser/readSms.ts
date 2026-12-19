import type { TransactionType } from '../../../domain/transactions/transaction.types';
import type { AccountType } from '../../../domain/accounts/account.types';
import { CONFIDENCE_HIGH } from '../../../domain/transactions/transaction.rules';
import { formatRupeesPlain } from '../../../shared/utils/currency';
import { bankCanonicalForText, extractLastDigits, normalizeAccountKey } from '../normalizeAccountKey';
import { AccountKeyV1, normalizeAccountKeyV1 } from '../legacy/normalizeAccountKeyV1';
import { parseSender, SenderInfo } from './senders';
import { institutionDisplayName, V1_CANONICALS } from './institutions';
import { refDigestFor, smsContentHash } from '../smsIdentity';
import type { RuleMoneyKind, RuleRefType } from '../rules/rules.types';
import type { CompiledRules } from '../rules/rulesLoader';
import type { RuleChainInfo, SmsEvent } from '../rules/ruleRead';
import { combineWithRules } from '../rules/combineReaders';
import {
  AmountHit,
  balanceFromBody,
  bindTransaction,
  BoundTxn,
  Direction,
  extractPayee,
  extractReference,
  findAmounts,
  findVerbs,
  hasSalaryToken,
  isAtmCashWithdrawal,
  VerbHit,
} from './extract';

/**
 * R5 — SMS reader v2 (pure TS). Pipeline: sender stage → classifier →
 * extraction → confidence. See ongoing/roadmap/R5-sms-reading-v2.md.
 *
 * Privacy invariant: nothing returned here contains the SMS body or the
 * sender address. Only derived fields leave: amounts, a direction, a payee
 * label, the account last-4, a public institution id, a hashed reference.
 */
export const PARSER_VERSION = 2;

export type SmsLabel =
  | 'txn_debit'
  | 'txn_credit'
  | 'card_spend'
  | 'refund'
  | 'failed'
  | 'otp'
  | 'mandate_future'
  | 'collect_request'
  | 'bill_due'
  | 'statement'
  | 'loan_or_promo'
  | 'balance_info'
  | 'unknown_financial'
  | 'not_financial';

/** Labels that become a pending transaction. */
export const TRANSACTION_LABELS: ReadonlySet<SmsLabel> = new Set([
  'txn_debit',
  'txn_credit',
  'card_spend',
  'refund',
]);

export type NotUnderstoodReason =
  /** A money verb but no transaction amount (only a balance / nothing). */
  | 'no_amount'
  /** An amount but no debit/credit wording. */
  | 'no_direction'
  /** A financial sender, but no shape we know. */
  | 'unknown_format'
  /** R5g: a template read a non-INR amount (not supported until R5e). */
  | 'foreign_currency';

export interface SmsInput {
  id: string;
  address: string;
  body: string;
  date: number;
}

/**
 * R5d: what a transaction means beyond its direction (R5e converts these).
 * R5g: a template's money_kind adds transfer / atm / wallet_load / emi /
 * refund. R5e: + 'interest' (income), and the reader sets atm / wallet_load /
 * emi / transfer / interest itself (T0 parity). card_payment / transfer / atm /
 * wallet_load stay held until the user confirms a meaning (or a stored meaning
 * rule converts them); emi / interest / refund only set a category / release.
 */
export type MoneyHint =
  | 'card_payment'
  | 'transfer'
  | 'atm'
  | 'wallet_load'
  | 'emi'
  | 'refund'
  | 'interest';

/** R5g: which reader produced the record ('rule' = a rules.json template). */
export type ReadSource = 'rule' | 'reader';

/** R5d: the per-install salt that keys the reference digest and the content hash. */
export interface SmsReadOptions {
  salt?: string | null;
  /**
   * R5g: the compiled rules document. Undefined = the active (bundled /
   * stored) document; null = reader only (rules engine off).
   */
  rules?: CompiledRules | null;
}

export interface ParsedSmsTransaction {
  type: TransactionType;
  amountMinor: number;
  merchantName: string;
  occurredAt: string;
  confidenceScore: number;
  sanitizedPreview: string;
  sourceReferenceHash: string;
  bankName: string;
  /** Canonical lowercase bank id from `normalizeAccountKey` ('unknown' if none). */
  bankCanonical: string;
  accountKind: AccountType;
  lastFour: string | null;
  /** R5: the class this transaction came from. */
  label?: SmsLabel;
  /** R5: a salary credit (SAL / SALARY / PAYROLL token). */
  salary?: boolean;
  /**
   * R5d T2: salted SHA-256 digest (32 hex) of the UPI/IMPS/NEFT reference —
   * never the raw ref. Null when there is no reference or no salt was given.
   */
  refDigest?: string | null;
  /**
   * R5d T1: stable identity of the SMS itself (salted SHA-256 of header +
   * second + whitespace-folded body, 32 hex). Survives a new phone / an SMS
   * restore that changes the content-provider `_id`. Undefined without a salt.
   */
  smsContentHash?: string;
  /** R5d T0b/T0e: the OTHER side's account digits (display only, never matched). */
  counterpartyLastFour?: string;
  /** R5d T0d: 3 visible digits of a 3-digit mask ("Acct XX888"); lastFour stays null. */
  lastDigits?: string;
  /** R5d T0e: a credit card bill paid from this bank a/c — held from auto-approve. */
  moneyHint?: MoneyHint;
  /**
   * R5e T0: the wallet a bank debit topped up ("added to your Paytm Wallet")
   * — a public institution id (e.g. 'paytm'), used to find the wallet account.
   */
  counterpartyInstitution?: string;
  /** R5e: a 3-digit mask on the OTHER side (template counterparty_pan, min_digits 3). */
  counterpartyLastDigits?: string;
  /**
   * R5-fix C1: the EXACT key parser v1 produced for this SMS (frozen v1
   * normalizer over the raw body), so decisions and account matches saved
   * under v1 keep routing. Undefined for rows built outside the reader.
   */
  legacyKey?: AccountKeyV1;
  /** R5g T3: 'rule' = built from a template's data_fields; undefined = reader. */
  source?: ReadSource;
  /** R5g T3: the template that matched (also stamped into parser_version). */
  patternUid?: string;
  /** R5g: the rules document version the template came from. */
  rulesVersion?: number;
  /**
   * R5g N1: the template and the reader disagree — the row carries the
   * READER's values and is held from auto-approve ("two readers disagree").
   */
  ruleDisagreement?: boolean;
  /** R5g item 13: the template's money_kind (Tracker-only). */
  moneyKind?: RuleMoneyKind;
  /** R5g item 9: a debit card's alert (the last-4 is the CARD, R5d T3b). */
  panKind?: 'debit_card';
  /** R5g item 16: rail of the network reference (refund / duplicate rankers). */
  refType?: RuleRefType;
  /** R5g item 15: merchant-rule key only (never a new category). */
  categoryHint?: string;
  /** R5g item 18: display name proposed in "New accounts found". */
  accountNameOverride?: string;
  /** R5g item 19: wallet / prepaid — spends are expenses, loads are transfers (R5e). */
  setAccountAsExpense?: boolean;
  /** R5g item 17: 'Unknown' merchant is expected for this template. */
  setNoPos?: boolean;
  recurring?: boolean;
  /** R5g/R6: the account balance the SMS reported (stored as the account's snapshot). */
  balanceMinor?: number;
  /** R5g item 21: chaining rule of the template (sync looks for a parent). */
  chain?: RuleChainInfo;
}

/** R5b input: a bill / statement message (never inserted as a transaction). */
export interface SmsNonTransaction {
  label: Exclude<SmsLabel, 'txn_debit' | 'txn_credit' | 'card_spend' | 'refund'>;
  /** Total due (bill/statement) or the reported balance, if any. */
  amountMinor: number | null;
  minDueMinor: number | null;
  lastFour: string | null;
  /** R5b: the bill's due date (ISO), when the SMS / template gives one. */
  dueDate?: string | null;
  /** R5b: a card statement's statement date (ISO), when given. */
  statementDate?: string | null;
  /** R5b/R6: an "available limit" figure the SMS reported (display only). */
  availableLimitMinor?: number | null;
}

/** Best guess for "Add as transaction" on a message that was not understood. */
export interface SmsBestGuess {
  type: Exclude<TransactionType, 'transfer'> | null;
  amountMinor: number | null;
  lastFour: string | null;
  occurredAt: string;
}

export interface SmsReadResult {
  label: SmsLabel;
  /** Canonical institution id ('unknown' if none) — public. */
  institution: string;
  senderKind: SenderInfo['kind'];
  transaction: ParsedSmsTransaction | null;
  nonTransaction: SmsNonTransaction | null;
  /** Set when the message should be listed in "Messages not understood". */
  notUnderstood: { reason: NotUnderstoodReason } | null;
  /** R5g: who produced this result (undefined = reader; rules engine off). */
  source?: ReadSource;
  /** R5g: the template that matched (agreeing, winning or disagreeing). */
  patternUid?: string | null;
  /** R5g N1: template and reader disagree (any transaction is held). */
  ruleDisagreement?: boolean;
  /** R5g item 7: reparse records 2..3 (own `#n` reference hash each). */
  extraTransactions?: ParsedSmsTransaction[];
  /** R5g item 23: an event SMS (dropped for now). */
  event?: SmsEvent | null;
  /** R5g item 8: a template's ignore_reason. */
  ignoreReason?: string | null;
}

// ---- class signals -----------------------------------------------------------

const OTP_RE =
  /\b(?:otp|one[\s-]?time[\s-]?password|verification\s+code|security\s+code)\b\s*(?:is|:|-)?\s*[:-]?\s*\d{4,8}\b|\b\d{4,8}\s+is\s+(?:your|the)\s+(?:otp|one[\s-]?time|verification|security)|\botp\b(?:[^.]|\.(?!\s)){0,90}?\bis\s*:?\s*\d{4,8}\b/i;
const OTP_WORD_RE = /\b(?:otp|one[\s-]?time[\s-]?password)\b/i;

const COLLECT_RE =
  /\bhas\s+requested\b|\brequested\s+(?:money|payment|rs|inr|₹)|\brequest(?:ing)?\s+money\b|\bcollect\s+request\b|\bpayment\s+request\b|\bon\s+approv(?:al|ing)\b/i;

const REFUND_RE = /\b(?:refund(?:ed)?|revers(?:al|ed)|chargeback|cash\s*back)\b/i;
/** C6: "Refund of Rs 500 … credited" — a refund even when a debit verb is nearer. */
const REFUND_EXPLICIT_RE =
  /\b(?:refund|reversal|cash\s*back)\s+(?:of\s+)?(?:rs\.?|inr\.?|₹)\s*[\d,]+(?:\.\d{1,2})?[^.]{0,60}?\b(?:credited|refunded|reversed|added)\b/i;

/**
 * R5d T0a: "Rs X debited on <d> … has been reversed to your A/c XX1234" —
 * the debit verb is bound, but the sentence says the money came BACK. Only a
 * completed reversal INTO the user's account (C6's "reversal of credit"
 * debits never match).
 */
const REVERSED_DEBIT_RE =
  /\bdebited\b[^.;]{0,80}?\b(?:has\s+been|is|was)\s+(?:reversed|refunded)\s+(?:to|in|into)\s+(?:your|ur)\s+(?:a\/?c|acct|account)\b/i;

/**
 * R5d T0b: "from <words> A/c XX1234" — the OTHER side's account on a credit
 * ("added to your Paytm Wallet from HDFC Bank A/c XX1234").
 */
const FROM_ACCOUNT_RE =
  /\bfrom\s+(?:(?!your\b|ur\b)[A-Za-z&'-]+\.?\s+){0,5}?(?:a\/?c|acct|account)\s*(?:no\.?\s*)?[x*#.]*\s*(\d{3,})\b/i;

/** R5d T0e: a debit verb bound to "from (your) … A/c XX1234", or "A/c XX1234 (is) debited". */
const BANK_DEBIT_FROM_RE =
  /\b(?:debited|deducted|paid|transferred|sent)\b[^.;]{0,40}?\bfrom\s+(?:your\s+|ur\s+)?(?:[A-Za-z]+\s+){0,3}?(?:a\/?c|acct|account)\b\s*(?:no\.?\s*)?[x*#.]*\s*(\d{4})\b|\b(?:a\/?c|acct|account)\s*(?:no\.?\s*)?[x*#.]*\s*(\d{4})\s+(?:is\s+|has\s+been\s+|was\s+)?(?:debited|deducted)\b/i;

/** R5d T0e: "… Credit Card XX9999 payment" / "payment of Credit Card XX9999". */
const CARD_PAYMENT_RE =
  /\bcredit\s*card\b(?:\s*(?:no\.?|number|ending(?:\s*with)?))?\s*[x*#]*\s*(\d{4})\b[^.;]{0,40}?\bpayment\b|\bpayment\s+(?:of|for|towards)\s+(?:your\s+)?(?:[A-Za-z]+\s+){0,3}?credit\s*card\b(?:\s*(?:no\.?|number|ending(?:\s*with)?))?\s*[x*#]*\s*(\d{4})\b/i;

/**
 * R5e T0: own-account transfer wording ("to your own A/c XX9999") — the
 * digits (if any) are the OTHER own account.
 */
const OWN_ACCOUNT_RE =
  /\b(?:to|into|from)\s+(?:your\s+|ur\s+)?own\s+(?:[A-Za-z]+\s+){0,2}?(?:a\/?c|acct|account)\b(?:\s*(?:no\.?\s*)?[x*#.]*\s*(\d{4,})\b)?/i;
// R5e-FIX P4: "to Self Help Group" / "from Self Employed" / "self-service" are payees.
const SELF_TRANSFER_RE =
  /\bself[\s-]?transfer\b|\b(?:to|from)\s+self\b(?![\s-]*(?:help|employ|serv|care|made|drive|group))/i;

/**
 * R5e T0: a bank debit that loads a wallet ("added to your Paytm Wallet",
 * "top-up of Amazon Pay balance", "load money to QA wallet"). Group 1 = the
 * wallet's name words, group 2 = 'wallet' | 'balance'.
 */
const WALLET_LOAD_RE =
  /\b(?:add(?:ed)?|load(?:ed|ing)?|top(?:ped)?[\s-]?up|recharg(?:e|ed))\b(?:\s+money)?\s+(?:to|in|into|on|of|for)\s+(?:your\s+|ur\s+)?((?:[A-Za-z]+\s+){0,3}?)(wallet|balance)\b/i;
/** Wallet institutions a "… balance" top-up may name (a plain "balance" never counts). */
const WALLET_INSTITUTIONS: ReadonlySet<string> = new Set(['paytm', 'amazonpay']);

/** R5e T0: an EMI / loan instalment debit — not "No Cost EMI" / "convert to EMI" advice. */
const EMI_RE = /\bemi\b|\bloan\s+(?:instal+ment|repayment)\b|\binstal+ment\b/i;
// R5e-FIX P5: promo cues ("pay via EMI", "EMI available at 0%", "easy EMIs", "starting at").
const NOT_EMI_RE =
  /\bno[\s-]?cost\s+emi\b|\bconvert(?:ed)?\b[^.;]{0,40}?\bemi\b|\beligible\b[^.;]{0,40}?\bemi\b|\b(?:available|pay\s+via|easy|starting|at\s+0\s*%|plans?)\b[^.;]{0,30}?\bemis?\b|\bemis?\b[^.;]{0,30}?\b(?:available|at\s+0\s*%|starting|plans?|options?)\b/i;

/** R5e-FIX K3: "Loan A/c XX0099" — a loan account named beside the debited bank a/c. */
const LOAN_ACCOUNT_RE = /\bloan\s+(?:a\/?c|acct|account)\b\s*(?:no\.?\s*)?[x*#.]*\s*(\d{4,})\b/i;
/** R5e-FIX K3: "debited from (your) A/c XX1234" (the bank a/c the money left). */
const DEBITED_FROM_ACCOUNT_RE =
  /\b(?:debited|deducted)\b[^.;]{0,40}?\bfrom\s+(?:your\s+|ur\s+)?(?:(?!loan\b)[A-Za-z]+\s+){0,3}?(?:a\/?c|acct|account)\b\s*(?:no\.?\s*)?[x*#.]*\s*(\d{4})\b/i;

/**
 * R5e T0: an interest credit ("Interest of Rs … credited", "towards interest",
 * "Int.Pd"). R5e-FIX P1: only an interest POSTING — never an FD / RD maturity
 * or closure (principal + interest), "interest free", or a narration that
 * merely mentions interest.
 */
const INTEREST_POSTING_RE =
  /\binterest\b[^;]{0,30}?\bcredited\b|\b(?:towards|as|for)\s+(?:the\s+)?interest\b/i;
const INT_PD_RE = /\bint\.?\s*pd\b/i;
const NOT_INTEREST_POSTING_RE = /\b(?:principal|maturity|matured|closure|closed|free)\b/i;

/** U2: a charge / penalty debit is real money out even when it names a failure. */
const CHARGE_RE = /\b(?:charges?|fees?|penalty|penal|bounce)\b/i;

const FAILED_RE =
  /\b(?:failed|declined|unsuccessful|could\s+not\s+be\s+(?:processed|completed)|not\s+(?:been\s+)?(?:processed|completed)|rejected|insufficient\s+(?:funds|balance|bal))\b/i;

const FUTURE_RE =
  /\bwill\s+be\s+(?:auto[\s-]?)?(?:debited|credited|deducted|charged|processed|reversed|refunded|paid|presented)\b|\bshall\s+be\s+debited\b|\b(?:due\s+)?to\s+be\s+(?:auto[\s-]?)?(?:debited|credited|deducted|charged|presented)\b|\bpre[\s-]?debit\b|\bis\s+scheduled\b|\bscheduled\s+(?:for|on)\b|\bupcoming\b|\bdue\s+for\s+debit\b|\bis\s+due\s+(?:on|by)\b/gi;
const MANDATE_RE =
  /\b(?:e-?mandate|mandate|auto[\s-]?pay|standing\s+instruction|nach|si)\b.{0,120}?\b(?:registered|created|set\s*up|activated|scheduled|will)\b/i;

const BILL_RE =
  /\b(?:min(?:imum)?\.?\s*(?:amt|amount)?\s*due|total\s*(?:amt|amount)?\s*due|amount\s+due|payment\s+due|due\s+(?:on|by|date)|is\s+due|bill\s+(?:is\s+)?generated|bill\s+of)\b/i;
const STATEMENT_RE = /\bstatement\b/i;

const PROMO_RE =
  /\b(?:pre[\s-]?approved|eligible|apply\s+now|limit\s+(?:has\s+been\s+)?(?:increased|enhanced|upgraded)|upgrade|offer|t\s*&\s*c|win|congratulations|get\s+up\s+to|instant\s+loan|click|loan\s+of\s+up\s+to)\b/i;

const BALANCE_RE = /\b(?:avl|avail(?:able)?|clear|closing|ledger)?\.?\s*bal(?:ance)?\b/i;

/** Account / card / rail words — required for a transaction from an unknown sender. */
const ACCOUNT_MENTION_RE =
  /\ba\/?c\b|\bacct\b|\baccount\b|\bcard\b|\bupi\b|\bvpa\b|\bwallet\b|\bbank\b|\bimps\b|\bneft\b|\brtgs\b/i;

const CARD_CONTEXT_RE = /\bcredit\s*card\b|\bdebit\s*card\b|\bcard\b/i;

const PAST_VERB_RE =
  /^(?:debited|debit|deducted|withdrawn|withdrawal|withdrew|spent|purchase[ds]?|charged|sent|paid|used|using|txn|transaction|transferred|trfd?|credited|credit|deposited|received|added|reversed|refunded|dr|cr)/i;

// ---- helpers ------------------------------------------------------------------

/**
 * The fraud-help footer ("If not you, call … / SMS BLOCK 1234 to 9…",
 * "Not You? Call …", "Not done by you? …") never supplies a payee, an
 * account or an amount (owner report 2026-11-06: v1 took the payee from
 * "to 9000000000" in that footer). Everything is read from the text before it.
 */
const FOOTER_RE =
  /\b(?:if\s+not\s+(?:you|u|done\s+by\s+you)\b|not\s+you\b|not\s+done\s+by\s+you\b|call\s+(?:us\s+(?:at|on)\s+)?\+?\d|sms\s+block\b|to\s+block\b|report\s+fraud\b)/i;

export function cutFooter(body: string): string {
  const m = FOOTER_RE.exec(body);
  return m ? body.slice(0, m.index).trim() : body;
}

function normalizeBody(body: string): string {
  return cutFooter(body.replace(/\s+/g, ' ').trim());
}

function insideAny(index: number, spans: ReadonlyArray<{ start: number; end: number }>): boolean {
  return spans.some(span => index >= span.start && index < span.end);
}

/** Abbreviations whose trailing '.' is not a sentence end ("Rs. 500", "A/c. no."). */
const ABBREVIATIONS = new Set([
  'rs', 'inr', 'no', 'nos', 'ac', 'a/c', 'acct', 'avl', 'bal', 'ref', 'txn', 'dt', 'info', 'amt',
  'pvt', 'ltd', 'mr', 'ms', 'mrs', 'dr', 'cr', 'st', 'sr', 'int', 'chq', 'vpa', 'upi', 'mob',
]);

function isSentenceBreak(body: string, i: number): boolean {
  const ch = body[i];
  if (ch === '!' || ch === '?' || ch === ';' || ch === '|') return true;
  if (ch !== '.') return false;
  if (i + 1 < body.length && !/\s/.test(body[i + 1])) return false; // "Rs.500", "01.11.26"
  const word = /([A-Za-z/]+)$/.exec(body.slice(Math.max(0, i - 6), i));
  if (word && (word[1].length === 1 || ABBREVIATIONS.has(word[1].toLowerCase()))) return false;
  return true;
}

/**
 * The sentence(s) holding the bound transaction (verb + amount). Footer /
 * advisory sentences ("Never share your OTP", "Beware of collect requests")
 * lie outside it.
 */
function coreOf(body: string, bound: BoundTxn): string {
  let start = Math.min(bound.verb.start, bound.amount.start);
  let end = Math.max(bound.verb.end, bound.amount.end);
  while (start > 0 && !isSentenceBreak(body, start - 1)) start--;
  while (end < body.length && !isSentenceBreak(body, end)) end++;
  return body.slice(start, end);
}

/**
 * R5e-FIX P3/P5: the transaction's own clause — its sentence cut at the first
 * ", " / " - " / " – " after the bound verb and amount, so an advice or promo
 * clause joined by a comma ("…, add money to wallet and earn cashback") never
 * adds a meaning.
 */
function clauseOf(body: string, bound: BoundTxn, core: string): string {
  const coreStart = body.indexOf(core);
  if (coreStart < 0) return core;
  const after = Math.max(bound.verb.end, bound.amount.end) - coreStart;
  const cut = /,\s|\s[-–]\s/g;
  cut.lastIndex = Math.max(0, after);
  const hit = cut.exec(core);
  return hit ? core.slice(0, hit.index) : core;
}

function futureSpans(body: string): Array<{ start: number; end: number }> {
  const spans: Array<{ start: number; end: number }> = [];
  FUTURE_RE.lastIndex = 0;
  for (let m = FUTURE_RE.exec(body); m; m = FUTURE_RE.exec(body)) {
    spans.push({ start: m.index, end: m.index + m[0].length });
  }
  return spans;
}

/**
 * Account key, keeping v1 keys stable: a v1 bank name in the body wins
 * (v1 used the body only); otherwise a known sender's institution; otherwise
 * a v2-only body alias; otherwise 'unknown'.
 */
function bankCanonicalFor(body: string, sender: SenderInfo): string {
  const fromBody = bankCanonicalForText(body);
  if (V1_CANONICALS.has(fromBody)) return fromBody;
  if (sender.kind === 'known') return sender.institution;
  return fromBody;
}

const SENDER_PRIOR: Record<SenderInfo['kind'], number> = {
  known: 15,
  unknown_dlt: 5,
  promo: 0,
  personal: 0,
  other: 0,
};

/** Unknown senders never reach the top tier on wording alone. */
const SENDER_CAP: Record<SenderInfo['kind'], number> = {
  known: CONFIDENCE_HIGH,
  unknown_dlt: 85,
  promo: 0,
  personal: 0,
  other: 80,
};

/** C9: the ceiling for any parse that is not clean (see scoreConfidence). */
export const UNCERTAIN_CAP = 85;

interface ConfidenceSignals {
  sender: SenderInfo;
  bound: BoundTxn;
  hasLastFour: boolean;
  hasMerchant: boolean;
  hasReference: boolean;
  salary: boolean;
}

/**
 * Recomputed from signals (R5 T1e). Integer amounts are NOT penalised. The
 * ceiling stays CONFIDENCE_HIGH (90) = SMS_PARSER_MAX_CONFIDENCE.
 */
export function scoreConfidence(signals: ConfidenceSignals): number {
  const { sender, bound } = signals;
  let score = 30 + SENDER_PRIOR[sender.kind];
  if (sender.kind === 'unknown_dlt' && (sender.suffix === 'T' || sender.suffix === 'S')) score += 5;
  score += bound.distance <= 40 ? 20 : 10;
  score += bound.amount.prefixed ? 10 : 5;
  if (signals.hasLastFour) score += 10;
  if (signals.hasMerchant) score += 10;
  if (signals.hasReference) score += 5;
  let cap = SENDER_CAP[sender.kind];
  if (sender.kind === 'unknown_dlt' && (sender.suffix === 'T' || sender.suffix === 'S')) cap = 88;
  // C9: only a CLEAN parse reaches the top tier (= the default auto-approve
  // threshold, 90): known sender + verb within 40 chars of a currency-prefixed
  // amount + account last-4 + payee. Anything uncertain stays at <= 85.
  const clean =
    sender.kind === 'known' &&
    bound.distance <= 40 &&
    bound.amount.prefixed &&
    signals.hasLastFour &&
    signals.hasMerchant;
  if (!clean) cap = Math.min(cap, UNCERTAIN_CAP);
  // A salary credit from a known sender with an account is clean on its own.
  if (signals.salary && sender.kind === 'known' && signals.hasLastFour) {
    return CONFIDENCE_HIGH;
  }
  return Math.min(score, cap);
}

function labelForBound(bound: BoundTxn, body: string, sender: SenderInfo): SmsLabel {
  if (bound.verb.direction === 'credit') return 'txn_credit';
  if (isAtmCashWithdrawal(body)) return 'txn_debit'; // cash withdrawal at an ATM
  const card = sender.institutionKind === 'card' || CARD_CONTEXT_RE.test(body);
  return card ? 'card_spend' : 'txn_debit';
}

function firstAmount(amounts: AmountHit[], role: AmountHit['role']): number | null {
  return amounts.find(a => a.role === role)?.minor ?? null;
}

const MONTHS_LC = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * R5b: a bill's due date, from "due by / due date / due on / payable by /
 * auto-debit on / will be debited on <date>". Supports dd-mm-yyyy,
 * dd/mm/yyyy, dd-Mon-yy and dd Mon yyyy. Returns an ISO date (noon local to
 * avoid timezone day-shift) or null. Reader side; the rules engine resolves
 * its own dates.
 */
function extractDueDate(body: string): string | null {
  const m = body.match(
    /\b(?:due\s+(?:by|date|on)|payable\s+by|auto[-\s]?debit(?:ed)?\s+on|will\s+be\s+debited\s+on|debit\s+on)\b[:\s]*([0-3]?\d)[-/\s]([0-3]?\d|[a-z]{3,9})[-/\s](\d{2,4})/i,
  );
  if (!m) return null;
  const day = parseInt(m[1], 10);
  let month: number;
  if (/^\d+$/.test(m[2])) {
    month = parseInt(m[2], 10) - 1;
  } else {
    month = MONTHS_LC.indexOf(m[2].slice(0, 3).toLowerCase());
  }
  let year = parseInt(m[3], 10);
  if (year < 100) year += 2000;
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  const d = new Date(year, month, day, 12, 0, 0, 0);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function nonTransaction(
  label: SmsNonTransaction['label'],
  amounts: AmountHit[],
  lastFour: string | null,
  body: string,
): SmsNonTransaction {
  const amountMinor =
    label === 'balance_info'
      ? firstAmount(amounts, 'balance')
      : firstAmount(amounts, 'due') ?? firstAmount(amounts, 'txn');
  const isBill = label === 'bill_due' || label === 'statement' || label === 'mandate_future';
  return {
    label,
    amountMinor,
    minDueMinor: firstAmount(amounts, 'min_due'),
    lastFour,
    dueDate: isBill ? extractDueDate(body) : null,
    statementDate: null,
    availableLimitMinor: firstAmount(amounts, 'limit'),
  };
}

// ---- entry ---------------------------------------------------------------------

/**
 * Full read of one SMS: its class, plus a transaction (txn classes), a typed
 * non-transaction (bill/statement/balance/…), or a "not understood" reason.
 *
 * R5g: the reader below AND the rules engine both run (pure, in memory);
 * `combineWithRules` applies the owner's N1 rule (agree → template record,
 * reader failed → template, disagreement → reader's values held for review).
 */
export function readSmsMessage(msg: SmsInput, options: SmsReadOptions = {}): SmsReadResult {
  return combineWithRules(msg, readSmsWithReader(msg, options), options);
}

/** The heuristic reader v2 alone (unchanged by R5g). */
export function readSmsWithReader(msg: SmsInput, options: SmsReadOptions = {}): SmsReadResult {
  const sender = parseSender(msg.address);
  const body = normalizeBody(msg.body ?? '');
  const base = { institution: sender.institution, senderKind: sender.kind };
  const result = (
    label: SmsLabel,
    extra: Partial<Pick<SmsReadResult, 'transaction' | 'nonTransaction' | 'notUnderstood' | 'institution'>> = {},
  ): SmsReadResult => ({
    ...base,
    label,
    transaction: null,
    nonTransaction: null,
    notUnderstood: null,
    ...extra,
  });

  // a) Sender stage: promotional headers and personal numbers are dropped.
  if (sender.kind === 'promo' || sender.kind === 'personal' || body === '') {
    return result('not_financial');
  }

  const key = normalizeAccountKey(body);
  const lastFour = key.lastFour === '' ? null : key.lastFour;
  const institution = sender.kind === 'known' ? sender.institution : bankCanonicalForText(body);
  const amounts = findAmounts(body);
  const verbs = findVerbs(body);
  const bound = bindTransaction(amounts, verbs);
  const knownSender = sender.kind === 'known';
  const accountMention = ACCOUNT_MENTION_RE.test(body);
  // RCS business agents carry no promotional (-P) marker: even a listed bank's
  // agent needs an account / card / rail mention to count, like an unknown sender.
  const needsMention = !knownSender || sender.rcs === true;
  const nt = (label: SmsNonTransaction['label']) =>
    result(label, { institution, nonTransaction: nonTransaction(label, amounts, lastFour, body) });

  // b) Classifier — targeted classes instead of blanket reject words.
  // U1: with a STRONG bound transaction verb, OTP / collect / failed / promo
  // wording only counts inside the transaction's own sentence (footers and
  // advisories elsewhere never drop a completed transaction).
  const future = futureSpans(body);
  const core = bound ? coreOf(body, bound) : body;
  // C5: a future marker in the transaction's own sentence makes it a notice.
  const coreIsFuture = bound != null && futureSpans(core).length > 0;
  const boundIsPast =
    bound != null &&
    !coreIsFuture &&
    !insideAny(bound.verb.start, future) &&
    PAST_VERB_RE.test(body.slice(bound.verb.start, bound.verb.end));
  const markerText = boundIsPast && !bound!.verb.weak ? core : body;

  if (OTP_RE.test(markerText) || (OTP_WORD_RE.test(body) && !bound)) return nt('otp');
  if (COLLECT_RE.test(markerText)) return nt('collect_request');

  // C6: refund / reversal only when the BOUND verb is a credit (or an explicit
  // "refund of Rs X … credited") — never flips a bound debit into income.
  // R5d T0a: … or a debit that "has been reversed to your a/c".
  const refund =
    boundIsPast &&
    ((REFUND_RE.test(body) &&
      (bound!.verb.direction === 'credit' || REFUND_EXPLICIT_RE.test(body))) ||
      REVERSED_DEBIT_RE.test(body));
  // U2: "… return charges debited …" is a real debit even with failure words.
  const chargeDebit = boundIsPast && bound!.verb.direction === 'debit' && CHARGE_RE.test(core);
  if (!refund && !chargeDebit && FAILED_RE.test(markerText)) return nt('failed');

  if (bound && !boundIsPast) return nt('mandate_future');

  if (bound && boundIsPast) {
    // Promotional copy that merely mentions "credited" (loan offers) — no account, no txn.
    if (PROMO_RE.test(markerText) && lastFour == null && !refund) return nt('loan_or_promo');
    // Unknown senders (and RCS agents) need an account / card / rail mention to count.
    if (needsMention && !accountMention) return result('not_financial');
    const direction: Direction = refund ? 'credit' : bound.verb.direction;
    const account = accountFor(body, sender, direction, {
      // U11: a card issuer's own sender (OneCard, SBI Card…) never means a UPI handle.
      accountKind:
        key.accountKind === 'upi' && sender.institutionKind === 'card' ? 'credit_card' : key.accountKind,
      lastFour,
    });
    const label: SmsLabel = refund
      ? 'refund'
      : account.moneyHint === 'card_payment'
      ? 'txn_debit'
      : labelForBound(bound, body, sender);
    // R5e T0: the same meaning hints the templates give (never changes the
    // type, amount, last-4 or account key — only adds the hint).
    const meant = refund ? account : withMeaningHint(account, body, core, clauseOf(body, bound, core), direction);
    return result(label, {
      institution,
      transaction: buildTransaction(msg, body, sender, bound, label, meant, options.salt ?? null),
    });
  }

  // No bound past-tense transaction.
  if (BILL_RE.test(body)) return nt(STATEMENT_RE.test(body) ? 'statement' : 'bill_due');
  if (STATEMENT_RE.test(body) && amounts.length > 0) return nt('statement');
  if (future.length > 0 || MANDATE_RE.test(body)) return nt('mandate_future');
  if (PROMO_RE.test(body)) return nt('loan_or_promo');
  if (BALANCE_RE.test(body) && amounts.some(a => a.role === 'balance')) return nt('balance_info');

  const txnAmounts = amounts.filter(a => a.role === 'txn');
  const financial = !needsMention
    ? amounts.length > 0 || verbs.length > 0
    : verbs.some(v => !v.weak) && accountMention && amounts.length > 0;
  if (!financial) return result('not_financial');

  const reason: NotUnderstoodReason =
    verbs.length > 0 && txnAmounts.length === 0
      ? 'no_amount'
      : txnAmounts.length > 0 && verbs.length === 0
      ? 'no_direction'
      : 'unknown_format';
  return result('unknown_financial', { institution, notUnderstood: { reason } });
}

/** The account a transaction lands on, plus R5d's display-only extras. */
interface ReadAccount {
  accountKind: AccountType;
  lastFour: string | null;
  /** Set when the account is not the body's bank (T0b wallet credits). */
  bankCanonical?: string;
  counterpartyLastFour?: string;
  lastDigits?: string;
  moneyHint?: MoneyHint;
  /** R5e T0: the wallet a bank debit loaded. */
  counterpartyInstitution?: string;
}

/**
 * R5e T0 — reader parity with the templates' money_kind. Debits: ATM cash
 * withdrawal → 'atm', a wallet load → 'wallet_load', an EMI / loan instalment
 * → 'emi', own-account / self transfer → 'transfer'. Credits: own-account /
 * self transfer → 'transfer', interest → 'interest'. A hint already set
 * (R5d card payment, T0b wallet credit) wins. `core` = the transaction's own
 * sentence (footers / advisories never add a meaning).
 */
function withMeaningHint(
  account: ReadAccount,
  body: string,
  core: string,
  clause: string,
  direction: Direction,
): ReadAccount {
  if (account.moneyHint) return account;
  const ownTransfer = (): ReadAccount | null => {
    const own = OWN_ACCOUNT_RE.exec(clause);
    if (!own && !SELF_TRANSFER_RE.test(clause)) return null;
    const digits = own?.[1] ? lastFourOfRun(own[1]) : null;
    const counterparty =
      account.counterpartyLastFour ?? (digits && digits !== account.lastFour ? digits : undefined);
    return { ...account, moneyHint: 'transfer', ...(counterparty ? { counterpartyLastFour: counterparty } : {}) };
  };
  if (direction === 'debit') {
    // R5e-FIX P2/P3: the transaction clause only, and never an ATM fee.
    if (isAtmCashWithdrawal(clause) && !CHARGE_RE.test(core)) return { ...account, moneyHint: 'atm' };
    const wallet = WALLET_LOAD_RE.exec(clause);
    if (wallet) {
      const institution = bankCanonicalForText(wallet[1] ?? '');
      const isWallet = wallet[2].toLowerCase() === 'wallet' || WALLET_INSTITUTIONS.has(institution);
      if (isWallet) {
        return {
          ...account,
          moneyHint: 'wallet_load',
          ...(institution !== 'unknown' ? { counterpartyInstitution: institution } : {}),
        };
      }
    }
    if (EMI_RE.test(core) && !NOT_EMI_RE.test(core)) return { ...account, moneyHint: 'emi' };
    return ownTransfer() ?? account;
  }
  const transfer = ownTransfer();
  if (transfer) return transfer;
  if ((INTEREST_POSTING_RE.test(core) || INT_PD_RE.test(body)) && !NOT_INTEREST_POSTING_RE.test(core)) {
    return { ...account, moneyHint: 'interest' };
  }
  return account;
}

function lastFourOfRun(digits: string): string {
  return digits.slice(-4);
}

/**
 * R5d T0b / T0d / T0e on top of the v2 key. Each rule only applies to its own
 * shape; everything else keeps the v2 key unchanged.
 */
function accountFor(
  body: string,
  sender: SenderInfo,
  direction: Direction,
  v2: { accountKind: AccountType; lastFour: string | null },
): ReadAccount {
  if (direction === 'credit') {
    const from = FROM_ACCOUNT_RE.exec(body);
    if (from) {
      const counterparty = lastFourOfRun(from[1]);
      // A wallet's own alert: the money landed in the wallet, not the bank a/c.
      if (sender.institutionKind === 'wallet') {
        return {
          accountKind: 'other',
          lastFour: null,
          bankCanonical: sender.institution,
          counterpartyLastFour: counterparty,
          // R5e T0: a wallet loaded from a bank a/c (template money_kind wallet_load).
          moneyHint: 'wallet_load',
        };
      }
      // Another (own) account is named outside the "from … a/c" phrase.
      const blanked =
        body.slice(0, from.index) + ' '.repeat(from[0].length) + body.slice(from.index + from[0].length);
      const own = normalizeAccountKey(blanked).lastFour;
      if (own !== '' && own !== counterparty) {
        return { ...v2, lastFour: own, counterpartyLastFour: counterparty };
      }
    }
  } else {
    // R5e-FIX K3: "EMI … for your Loan A/c XX0099 … debited from your A/c
    // XX1234" — the money left the bank a/c; the loan a/c is the other side.
    // Only when the v2 key picked the loan a/c (the key itself is unchanged).
    const loan = EMI_RE.test(body) ? LOAN_ACCOUNT_RE.exec(body) : null;
    const debitedFrom = loan ? DEBITED_FROM_ACCOUNT_RE.exec(body) : null;
    if (loan && debitedFrom) {
      const loanFour = lastFourOfRun(loan[1]);
      if (v2.lastFour === loanFour && debitedFrom[1] !== loanFour) {
        return { ...v2, lastFour: debitedFrom[1] };
      }
    }
    const bankDebit = BANK_DEBIT_FROM_RE.exec(body);
    const card = CARD_PAYMENT_RE.exec(body);
    if (bankDebit && card) {
      const bankDigits = bankDebit[1] ?? bankDebit[2];
      const cardDigits = card[1] ?? card[2];
      if (bankDigits !== cardDigits) {
        return {
          accountKind: 'bank',
          lastFour: bankDigits,
          counterpartyLastFour: cardDigits,
          moneyHint: 'card_payment',
        };
      }
    }
  }
  if (v2.lastFour == null) {
    const lastDigits = extractLastDigits(body);
    if (lastDigits) return { ...v2, lastDigits };
  }
  return v2;
}

function buildTransaction(
  msg: SmsInput,
  body: string,
  sender: SenderInfo,
  bound: BoundTxn,
  label: SmsLabel,
  account: ReadAccount,
  salt: string | null,
): ParsedSmsTransaction {
  const { accountKind, lastFour } = account;
  // C6: 'refund' is only labelled for a bound credit or an explicit "refund of Rs X credited".
  const direction: Direction = label === 'refund' ? 'credit' : bound.verb.direction;
  const type: TransactionType = direction === 'credit' ? 'income' : 'expense';
  const extracted = extractPayee(body, direction);
  // "withdrawn at <bank> banking point" — the bank itself is not a payee.
  const payee = extracted && bankCanonicalForText(extracted) !== 'unknown' ? null : extracted;
  const merchantName = payee ?? 'Unknown';
  const reference = extractReference(body);
  const salary = label === 'txn_credit' && hasSalaryToken(body);
  const bankCanonical = account.bankCanonical ?? bankCanonicalFor(body, sender);
  const amountMinor = bound.amount.minor;
  // Zero kept (emptied account), "Dr" = overdrawn (negative).
  const balanceMinor = balanceFromBody(body);
  const confidenceScore = scoreConfidence({
    sender,
    bound,
    hasLastFour: lastFour != null,
    hasMerchant: payee != null,
    hasReference: reference != null,
    salary,
  });
  return {
    type,
    amountMinor,
    merchantName,
    occurredAt: new Date(msg.date).toISOString(),
    confidenceScore,
    sanitizedPreview: `${type === 'expense' ? 'Debited' : 'Credited'} ${formatRupeesPlain(
      amountMinor,
    )} — ${merchantName}`,
    // UNCHANGED from v1 (sms-<id>-<date>): re-scans must dedupe against
    // items v1 already recorded. R5d adds `smsContentHash` beside it (an id
    // change on a new phone keeps deduping); the reference only feeds `refDigest`.
    sourceReferenceHash: `sms-${msg.id}-${msg.date}`,
    bankName: institutionDisplayName(bankCanonical),
    bankCanonical,
    accountKind,
    lastFour,
    label,
    salary,
    refDigest: reference && salt ? refDigestFor(salt, reference) : null,
    ...(salt ? { smsContentHash: smsContentHash(salt, msg) } : {}),
    ...(account.counterpartyLastFour ? { counterpartyLastFour: account.counterpartyLastFour } : {}),
    ...(account.lastDigits ? { lastDigits: account.lastDigits } : {}),
    ...(account.moneyHint ? { moneyHint: account.moneyHint } : {}),
    ...(account.counterpartyInstitution ? { counterpartyInstitution: account.counterpartyInstitution } : {}),
    legacyKey: normalizeAccountKeyV1(msg.body ?? ''),
    // R6: the "Avl Bal" figure the SMS reported (a number only — the text is
    // never kept). Rule-read rows set the same field from `account_balance`.
    ...(balanceMinor != null ? { balanceMinor } : {}),
  };
}

/** Best-effort prefill for "Add as transaction" (computed live, never stored). */
export function bestGuessForSms(msg: SmsInput): SmsBestGuess {
  const body = normalizeBody(msg.body ?? '');
  const amounts = findAmounts(body);
  const verbs = findVerbs(body);
  const bound = bindTransaction(amounts, verbs);
  const amount = bound?.amount ?? amounts.find(a => a.role === 'txn') ?? null;
  const verb: VerbHit | null = bound?.verb ?? verbs.find(v => !v.weak) ?? null;
  const lastFour = normalizeAccountKey(body).lastFour;
  return {
    type: verb ? (verb.direction === 'credit' ? 'income' : 'expense') : null,
    amountMinor: amount?.minor ?? null,
    lastFour: lastFour === '' ? null : lastFour,
    occurredAt: new Date(msg.date).toISOString(),
  };
}
