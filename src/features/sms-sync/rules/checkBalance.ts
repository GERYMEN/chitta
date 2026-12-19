import type { AccountType } from '../../../domain/accounts/account.types';
import { bankCanonicalForText } from '../normalizeAccountKey';
import {
  BALANCE_CHECK,
  BalanceCheckAccountType,
} from '../../accounts/balanceCheck.data';

/**
 * "Check balance" on the account screen — per-bank balance-enquiry contacts
 * (missed-call + send-SMS keyword), from `balanceCheck.data`. Phone-only: a
 * `tel:` / `sms:` intent opens the dialer / SMS composer; nothing is sent
 * automatically, no network, no new permission. The bank replies by SMS, which
 * the reader parses into a balance snapshot (normal flow).
 */

export interface CheckBalanceContact {
  method: 'call' | 'sms';
  /** tel:<number> or sms:<number>?body=<keyword>. */
  url: string;
  label: string;
}

/** Tracker account type → the enquiry entry's account_type. null = not offered. */
function wantedType(type: AccountType): BalanceCheckAccountType | null {
  switch (type) {
    case 'bank':
    case 'upi':
      return 'bank';
    case 'credit_card':
    case 'pay_later':
      return 'credit_card';
    default:
      return null; // cash / other
  }
}

const cleanNumber = (raw: string) => raw.replace(/[\s-]/g, '');

/** Replace the XXXX / XXXXXX last-4 placeholder with the account's last-4. */
function fillKeyword(keyword: string, lastFour: string | null): string {
  if (!lastFour) return keyword;
  return keyword.replace(/XXXXXX|XXXX/g, lastFour);
}

export function checkBalanceContacts(account: {
  name: string;
  type: AccountType;
  lastFour?: string | null;
}): CheckBalanceContact[] {
  const want = wantedType(account.type);
  if (!want) return [];
  const canonical = bankCanonicalForText(account.name);
  const entries = BALANCE_CHECK[canonical];
  if (!entries) return [];

  const out: CheckBalanceContact[] = [];
  for (const entry of entries) {
    if (entry.accountType !== want) continue;
    for (const contact of entry.contacts) {
      const number = cleanNumber(contact.numbers[0] ?? '');
      if (!number) continue;
      if (contact.method === 'call') {
        out.push({ method: 'call', url: `tel:${number}`, label: 'Check balance (missed call)' });
      } else if (contact.keyword) {
        const body = fillKeyword(contact.keyword, account.lastFour ?? null);
        out.push({
          method: 'sms',
          url: `sms:${number}?body=${encodeURIComponent(body)}`,
          label: `Check balance by SMS (${body})`,
        });
      }
    }
  }
  return out;
}
