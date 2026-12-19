import type { SmsMessage } from '../../native/android/sms/smsReader';
import { compareRowsDesc, rowMatchesPage } from '../../features/sms-sync/inboxPaging';

type Rows = () => ReadonlyArray<SmsMessage> | Promise<ReadonlyArray<SmsMessage>>;

/** The native paging contract over one synthetic list (same selection and order). */
function pager(getRows: Rows) {
  return async (
    sinceMs: number,
    beforeMs: number,
    beforeId: number,
    limit: number,
  ): Promise<SmsMessage[]> => {
    const rows = await getRows();
    return rows
      .filter(row => rowMatchesPage(row, sinceMs, { beforeMs, beforeId }))
      .sort(compareRowsDesc)
      .slice(0, limit)
      .map(row => ({ ...row }));
  };
}

function counter(getRows: Rows) {
  return async (sinceMs: number): Promise<number> => {
    const rows = await getRows();
    return rows.filter(row => row.date >= sinceMs).length;
  };
}

/**
 * R4b test double of the native SmsReader paging: the same selection and
 * order as `readInboxPage` / `countInboxSince` (via the pure inboxPaging
 * mirror), over a synthetic in-memory inbox. `getRcs` is the synthetic list
 * of RCS business messages (ids "rcs-<n>"), paged the same way; default none.
 */
export function fakeInboxModule(getInbox: Rows, getRcs: Rows = () => []) {
  return {
    readInboxPage: pager(getInbox),
    countInboxSince: counter(getInbox),
    readRcsBusinessPage: pager(getRcs),
    countRcsBusinessSince: counter(getRcs),
    readSmsById: async () => null,
  };
}
