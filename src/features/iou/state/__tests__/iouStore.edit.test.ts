/**
 * Edit an IOU through the store + repository over the in-memory fake DB.
 * SYNTHETIC ids / names / amounts only.
 */
import { getDatabase } from '../../../../data/db/connection';
import { createFakeDb, FakeDb } from '../../../../test/fakeDb';
import { useIouStore } from '../iouStore';
import { useTransactionsStore } from '../../../transactions/state/transactionsStore';
import { iouShareRepository } from '../../../../data/repositories/iouShare.repository';
import { IouShare } from '../../../../domain/iou/iou.types';
import { Transaction } from '../../../../domain/transactions/transaction.types';

jest.mock('../../../../data/db/connection', () => ({ getDatabase: jest.fn(), runMigrations: jest.fn() }));
const mockGetDatabase = getDatabase as jest.MockedFunction<typeof getDatabase>;

let db: FakeDb;
const shareRows = () => Array.from(db.tables.get('iou_shares')?.values() ?? []);
const audits = (type: string) =>
  Array.from(db.tables.get('audit_events')?.values() ?? []).filter(a => a.event_type === type);

function share(id: string, patch: Partial<IouShare> = {}): IouShare {
  return {
    id,
    personId: 'p-qa-1',
    direction: 'lent',
    sourceTransactionId: null,
    amountMinor: 83500,
    note: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    dueAt: null,
    settledAt: null,
    repaymentTransactionId: null,
    ...patch,
  };
}

const EXPENSE = { id: 'exp-1', type: 'expense', status: 'approved', amountMinor: 100000 } as Transaction;

beforeEach(async () => {
  db = createFakeDb();
  mockGetDatabase.mockReturnValue(db as never);
  useIouStore.setState({ people: [], shares: [] });
  useTransactionsStore.setState({ transactions: [EXPENSE] });
});
afterEach(() => mockGetDatabase.mockReset());

async function seed(...shares: IouShare[]) {
  await iouShareRepository.addShares({ newPeople: [], shares });
  await useIouStore.getState().refresh();
}

describe('editShare', () => {
  it('saves amount, note, due date and direction of a manual entry; audits field names only', async () => {
    await seed(share('m1'));
    const result = await useIouStore.getState().editShare(share('m1'), {
      amountMinor: 90000,
      note: '  QA private note  ',
      dueAt: '2026-12-31T00:00:00.000Z',
      direction: 'borrowed',
    });
    expect(result).toEqual({ prior: expect.objectContaining({ id: 'm1', amountMinor: 83500, direction: 'lent' }) });
    const row = shareRows()[0];
    expect(row.amount_minor).toBe(90000);
    expect(row.note).toBe('QA private note');
    expect(row.due_at).toBe('2026-12-31T00:00:00.000Z');
    expect(row.direction).toBe('borrowed');
    const edited = audits('iou_share_edited');
    expect(edited).toHaveLength(1);
    expect(String(edited[0].metadata_json)).not.toMatch(/QA private note/);
    expect(JSON.parse(String(edited[0].metadata_json)).fields).toEqual(['amountMinor', 'note', 'dueAt', 'direction']);
    expect(useIouStore.getState().shares[0].amountMinor).toBe(90000);
  });

  it('Undo (editing back to the prior values) restores the share', async () => {
    await seed(share('m1', { note: 'QA trip' }));
    const result = await useIouStore.getState().editShare(share('m1'), {
      amountMinor: 1000,
      note: null,
      dueAt: null,
      direction: 'lent',
    });
    if (typeof result === 'string') throw new Error(result);
    const prior = result.prior;
    await useIouStore.getState().editShare(prior, {
      amountMinor: prior.amountMinor,
      note: prior.note,
      dueAt: prior.dueAt,
      direction: prior.direction,
    });
    expect(shareRows()[0].amount_minor).toBe(83500);
    expect(shareRows()[0].note).toBe('QA trip');
  });

  it('no change writes nothing', async () => {
    await seed(share('m1'));
    await useIouStore.getState().editShare(share('m1'), { amountMinor: 83500, note: '', dueAt: null, direction: 'lent' });
    expect(audits('iou_share_edited')).toHaveLength(0);
  });

  it('a split share cannot switch direction or exceed the expense with the other shares', async () => {
    await seed(share('a', { sourceTransactionId: 'exp-1', amountMinor: 60000 }), share('b', { sourceTransactionId: 'exp-1', amountMinor: 30000 }));
    const s = useIouStore.getState();
    expect(await s.editShare(share('b', { sourceTransactionId: 'exp-1', amountMinor: 30000 }), {
      amountMinor: 40001,
      note: null,
      dueAt: null,
      direction: 'lent',
    })).toBe('over-expense');
    expect(await s.editShare(share('b', { sourceTransactionId: 'exp-1', amountMinor: 30000 }), {
      amountMinor: 30000,
      note: null,
      dueAt: null,
      direction: 'borrowed',
    })).toBe('direction-locked');
    expect(audits('iou_share_edited')).toHaveLength(0);
    expect(await s.editShare(share('b', { sourceTransactionId: 'exp-1' }), {
      amountMinor: 40000,
      note: null,
      dueAt: null,
      direction: 'lent',
    })).toEqual({ prior: expect.objectContaining({ id: 'b' }) });
    expect(shareRows().find(r => r.id === 'b')!.amount_minor).toBe(40000);
  });

  it('a share settled or deleted meanwhile is not touched', async () => {
    await seed(share('m1'));
    const stale = useIouStore.getState().shares[0];
    // Settled in the DB after the screen loaded (the store copy is stale).
    await iouShareRepository.settle(stale, '2026-12-10T00:00:00.000Z', null, null);
    useIouStore.setState({ shares: [stale] });
    expect(await useIouStore.getState().editShare(stale, { amountMinor: 1, note: null, dueAt: null, direction: 'lent' })).toBe('missing');
    expect(shareRows()[0].amount_minor).toBe(83500);
    expect(await useIouStore.getState().editShare(share('gone'), { amountMinor: 1, note: null, dueAt: null, direction: 'lent' })).toBe('missing');
  });
});
