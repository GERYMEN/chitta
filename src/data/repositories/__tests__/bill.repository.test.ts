import { billRepository } from '../bill.repository';
import { getDatabase } from '../../db/connection';
import { createFakeDb, FakeDb } from '../../../test/fakeDb';

jest.mock('../../db/connection', () => ({ getDatabase: jest.fn() }));
const mockGetDatabase = getDatabase as jest.MockedFunction<typeof getDatabase>;

let db: FakeDb;
beforeEach(() => {
  db = createFakeDb();
  mockGetDatabase.mockReturnValue(db as never);
});
afterEach(() => mockGetDatabase.mockReset());

function rows(): Record<string, unknown>[] {
  return Array.from(db.tables.get('bills')?.values() ?? []);
}
function audits(): Record<string, unknown>[] {
  return Array.from(db.tables.get('audit_events')?.values() ?? []);
}

describe('billRepository.create', () => {
  it('writes one bill row + one bill_created audit, both in a transaction', async () => {
    await billRepository.create({
      accountId: 'acc-1',
      kind: 'manual',
      payee: 'QA Biller',
      amountDueMinor: 100000,
      minDueMinor: null,
      statementDate: null,
      dueDate: '2026-11-20T06:30:00.000Z',
      source: 'manual',
      sourceHash: null,
    });
    expect(rows()).toHaveLength(1);
    expect(rows()[0].status).toBe('open');
    const created = audits().filter(a => a.event_type === 'bill_created');
    expect(created).toHaveLength(1);
    expect(db.transactionCount()).toBe(1);
  });
});

describe('billRepository.markPaid', () => {
  it('force marks paid + writes bill_paid; a monthly manual bill rolls over', async () => {
    const bill = await billRepository.create({
      accountId: null,
      kind: 'manual',
      payee: 'QA Rent',
      amountDueMinor: 500000,
      minDueMinor: null,
      statementDate: null,
      dueDate: '2026-11-20T06:30:00.000Z',
      source: 'manual',
      sourceHash: null,
      repeat: 'monthly',
    });
    await billRepository.markPaid(bill, { addMinor: 500000, transactionId: null, force: true });
    const all = rows();
    // original paid + a new open bill for next month
    expect(all.filter(r => r.status === 'paid')).toHaveLength(1);
    expect(all.filter(r => r.status === 'open')).toHaveLength(1);
    expect(audits().filter(a => a.event_type === 'bill_paid')).toHaveLength(1);
  });

  it('a partial payment keeps the bill open', async () => {
    const bill = await billRepository.create({
      accountId: 'acc-card',
      kind: 'card_statement',
      payee: 'QA Bank',
      amountDueMinor: 100000,
      minDueMinor: 20000,
      statementDate: null,
      dueDate: '2026-11-20T06:30:00.000Z',
      source: 'manual',
      sourceHash: null,
    });
    await billRepository.markPaid(bill, { addMinor: 30000, transactionId: 'txn-1', force: false });
    const row = rows().find(r => r.id === bill.id)!;
    expect(row.status).toBe('open');
    expect(row.paid_minor).toBe(30000);
    expect(row.paid_transaction_id).toBe('txn-1');
  });
});

describe('billRepository.ingestSmsBill (D-d)', () => {
  const base = {
    accountId: 'acc-card',
    kind: 'card_statement' as const,
    payee: 'QA Bank',
    amountDueMinor: 1200000,
    minDueMinor: 60000,
    statementDate: '2026-11-01T06:30:00.000Z',
    dueDate: '2026-11-20T06:30:00.000Z',
    sourceHash: 'hash-aaaa',
  };

  it('R15: an SMS bill is only a SUGGESTION — never added as an open bill', async () => {
    expect(await billRepository.ingestSmsBill(base)).toBe('suggested');
    expect(rows()).toHaveLength(1);
    expect(rows()[0].source).toBe('sms');
    expect(rows()[0].status).toBe('suggested');
    const created = audits().filter(a => a.event_type === 'bill_created');
    expect(created).toHaveLength(1);
    expect(JSON.parse(String(created[0].metadata_json ?? created[0].metadata))).toMatchObject({ suggested: true });
  });

  it('R15: a newer statement for a pending suggestion updates it and keeps it a suggestion', async () => {
    await billRepository.ingestSmsBill(base);
    const outcome = await billRepository.ingestSmsBill({ ...base, sourceHash: 'hash-cccc', amountDueMinor: 1250000 });
    expect(outcome).toBe('updated');
    expect(rows()).toHaveLength(1);
    expect(rows()[0].status).toBe('suggested');
    expect(rows()[0].amount_due_minor).toBe(1250000);
  });

  it('R15: once that period is dismissed or paid, a reminder SMS suggests nothing', async () => {
    await billRepository.ingestSmsBill(base);
    const [suggested] = await billRepository.listAll();
    await billRepository.dismiss(suggested);
    expect(await billRepository.ingestSmsBill({ ...base, sourceHash: 'hash-dddd' })).toBe('resolved');
    expect(rows()).toHaveLength(1);
    expect(rows()[0].status).toBe('dismissed');
  });

  it('R15: a dismissed SMS is never suggested again (same content hash)', async () => {
    await billRepository.ingestSmsBill(base);
    const [suggested] = await billRepository.listAll();
    await billRepository.dismiss(suggested);
    expect(await billRepository.ingestSmsBill(base)).toBe('duplicate');
    expect(rows()).toHaveLength(1);
  });

  it('R15: a bill with no account still becomes a suggestion (cannot match a period)', async () => {
    expect(await billRepository.ingestSmsBill({ ...base, accountId: null })).toBe('suggested');
    expect(rows()[0].status).toBe('suggested');
  });

  it('the same SMS content hash is one bill (dedupe)', async () => {
    await billRepository.ingestSmsBill(base);
    expect(await billRepository.ingestSmsBill(base)).toBe('duplicate');
    expect(rows()).toHaveLength(1);
  });

  it('a newer statement for the same account + period updates, never adds', async () => {
    await billRepository.ingestSmsBill(base);
    const [suggested] = await billRepository.listAll();
    await billRepository.acceptSuggestion(suggested);
    const outcome = await billRepository.ingestSmsBill({
      ...base,
      sourceHash: 'hash-bbbb',
      amountDueMinor: 1300000,
      dueDate: '2026-11-22T06:30:00.000Z',
    });
    expect(outcome).toBe('updated');
    expect(rows()).toHaveLength(1);
    expect(rows()[0].amount_due_minor).toBe(1300000);
  });
});

describe('R15 suggestion Add / Undo / Dismiss', () => {
  const input = {
    accountId: 'acc-card',
    kind: 'card_statement' as const,
    payee: 'QA Bank',
    amountDueMinor: 500000,
    minDueMinor: null,
    statementDate: null,
    dueDate: '2026-11-20T06:30:00.000Z',
    sourceHash: 'hash-eeee',
  };

  it('Add makes it an open bill and audits bill_accepted', async () => {
    await billRepository.ingestSmsBill(input);
    const [suggested] = await billRepository.listAll();
    const added = await billRepository.acceptSuggestion(suggested);
    expect(added?.status).toBe('open');
    expect(rows()[0].status).toBe('open');
    expect(audits().filter(a => a.event_type === 'bill_accepted')).toHaveLength(1);
  });

  it('Add on a bill that is not a suggestion does nothing', async () => {
    const bill = await billRepository.create({ ...input, source: 'manual', sourceHash: null });
    const before = audits().length;
    await billRepository.acceptSuggestion(bill);
    expect(audits().length).toBe(before);
  });

  it('Undo of Add returns it to a suggestion', async () => {
    await billRepository.ingestSmsBill(input);
    const [suggested] = await billRepository.listAll();
    const added = await billRepository.acceptSuggestion(suggested);
    await billRepository.unacceptSuggestion(added!);
    expect(rows()[0].status).toBe('suggested');
  });

  it('a double tap on Add (stale screen copy) adds once', async () => {
    await billRepository.ingestSmsBill(input);
    const [suggested] = await billRepository.listAll();
    await billRepository.acceptSuggestion(suggested);
    expect(await billRepository.acceptSuggestion(suggested)).toBeNull();
    expect(audits().filter(a => a.event_type === 'bill_accepted')).toHaveLength(1);
  });

  it('Add keeps the newer amount an SMS sync wrote after the screen loaded', async () => {
    await billRepository.ingestSmsBill(input);
    const [staleCopy] = await billRepository.listAll();
    await billRepository.ingestSmsBill({ ...input, sourceHash: 'hash-ffff', amountDueMinor: 650000 });
    await billRepository.acceptSuggestion(staleCopy);
    expect(rows()[0].status).toBe('open');
    expect(rows()[0].amount_due_minor).toBe(650000);
  });

  it('a stale Add can never reopen a bill that was paid in between', async () => {
    await billRepository.ingestSmsBill(input);
    const [staleCopy] = await billRepository.listAll();
    const added = await billRepository.acceptSuggestion(staleCopy);
    await billRepository.markPaid(added!, { addMinor: 500000, transactionId: null, force: true });
    expect(await billRepository.acceptSuggestion(staleCopy)).toBeNull();
    expect(await billRepository.unacceptSuggestion(added!)).toBeNull();
    expect(rows()[0].status).toBe('paid');
  });

  it('Undo of Dismiss restores a suggestion as a suggestion, an open bill as open', async () => {
    await billRepository.ingestSmsBill(input);
    const [suggested] = await billRepository.listAll();
    await billRepository.dismiss(suggested);
    await billRepository.undismiss(suggested);
    expect(rows()[0].status).toBe('suggested');

    const manual = await billRepository.create({ ...input, source: 'manual', sourceHash: null });
    await billRepository.dismiss(manual);
    await billRepository.undismiss(manual);
    expect(rows().find(r => r.id === manual.id)!.status).toBe('open');
  });
});

describe('billRepository.reopenByPaidTransaction (D-e)', () => {
  it('clears the link, subtracts the contribution, reopens + audits', async () => {
    const bill = await billRepository.create({
      accountId: 'acc-card',
      kind: 'card_statement',
      payee: 'QA Bank',
      amountDueMinor: 100000,
      minDueMinor: null,
      statementDate: null,
      dueDate: '2026-11-20T06:30:00.000Z',
      source: 'manual',
      sourceHash: null,
    });
    await billRepository.markPaid(bill, { addMinor: 100000, transactionId: 'txn-9', force: false });
    await billRepository.reopenByPaidTransaction('txn-9', 100000);
    const row = rows().find(r => r.id === bill.id)!;
    expect(row.status).toBe('open');
    expect(row.paid_transaction_id).toBeNull();
    expect(row.paid_minor).toBe(0);
    expect(audits().filter(a => a.event_type === 'bill_reopened')).toHaveLength(1);
  });
});
