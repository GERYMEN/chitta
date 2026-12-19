/** "Check balance" contacts: per-bank missed-call + send-SMS, from balanceCheck.data. */
import { checkBalanceContacts } from '../checkBalance';

describe('checkBalanceContacts', () => {
  it('bank: offers the SMS keyword and the missed-call number', () => {
    const out = checkBalanceContacts({ name: 'HDFC Bank', type: 'bank', lastFour: '4821' });
    expect(out).toEqual([
      { method: 'sms', url: `sms:7308080808?body=${encodeURIComponent('Balance')}`, label: 'Check balance by SMS (Balance)' },
      { method: 'call', url: 'tel:18002703333', label: 'Check balance (missed call)' },
    ]);
  });

  it('credit card: uses the card entry and fills XXXX with the last 4', () => {
    const out = checkBalanceContacts({ name: 'HDFC Credit Card', type: 'credit_card', lastFour: '1234' });
    expect(out).toEqual([
      { method: 'sms', url: `sms:5676712?body=${encodeURIComponent('CCBAL 1234')}`, label: 'Check balance by SMS (CCBAL 1234)' },
    ]);
  });

  it('keeps the XXXX placeholder when the account has no last 4', () => {
    const out = checkBalanceContacts({ name: 'ICICI', type: 'credit_card', lastFour: null });
    expect(out[0].url).toContain(encodeURIComponent('IBALCC XXXXXX'));
  });

  it('no contacts for cash / unknown banks', () => {
    expect(checkBalanceContacts({ name: 'Cash', type: 'cash' })).toEqual([]);
    expect(checkBalanceContacts({ name: 'Some Random Bank', type: 'bank' })).toEqual([]);
  });

  it('a upi account uses the bank entry', () => {
    const out = checkBalanceContacts({ name: 'SBI', type: 'upi' });
    expect(out.some(c => c.method === 'call' && c.url === 'tel:+919223766666')).toBe(true);
    expect(out.some(c => c.method === 'sms' && c.url.startsWith('sms:09223866666'))).toBe(true);
  });
});
