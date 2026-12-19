import { NativeModules } from 'react-native';

/**
 * Thin typed wrapper around the native `SmsReader` module. This is the ONLY
 * file in the app allowed to touch the raw `address`/`body` fields — they must
 * never be passed further up the call stack than the SMS parser, and must never
 * be logged or persisted anywhere downstream (privacy rule, STATE.md).
 */
export interface SmsMessage {
  id: string;
  address: string;
  body: string;
  date: number;
}

interface SmsReaderNativeModule {
  readInboxPage(
    sinceMs: number,
    beforeMs: number,
    beforeId: number,
    limit: number,
  ): Promise<SmsMessage[]>;
  countInboxSince(sinceMs: number): Promise<number>;
  readById(id: string): Promise<SmsMessage | null>;
  /** RCS business messages (MMS store). Optional: absent on an older native build. */
  readRcsBusinessPage?(
    sinceMs: number,
    beforeMs: number,
    beforeId: number,
    limit: number,
  ): Promise<SmsMessage[]>;
  countRcsBusinessSince?(sinceMs: number): Promise<number>;
}

const { SmsReader } = NativeModules as { SmsReader?: SmsReaderNativeModule };

function nativeModule(): SmsReaderNativeModule {
  if (!SmsReader) {
    throw new Error('SmsReader native module is not available on this platform');
  }
  return SmsReader;
}

/**
 * R4b: one page of inbox SMS, newest first, with `sinceMs <= date` and
 * (date, _id) strictly before (beforeMs, beforeId). Paging rules live in
 * features/sms-sync/inboxPaging.ts (pure mirror, unit-tested). Bodies are
 * for in-memory parsing only.
 */
export async function readInboxPage(
  sinceMs: number,
  beforeMs: number,
  beforeId: number,
  limit: number,
): Promise<SmsMessage[]> {
  return nativeModule().readInboxPage(sinceMs, beforeMs, beforeId, limit);
}

/** R4b: COUNT of inbox SMS with date >= sinceMs (no text is read). */
export async function countInboxSince(sinceMs: number): Promise<number> {
  return Number(await nativeModule().countInboxSince(sinceMs));
}

/**
 * One page of incoming RCS business messages: bank alerts sent as RCS
 * ("verified business" chats in Google Messages). They are stored in the MMS
 * store, never in the SMS inbox, and never fire SMS_RECEIVED. Same window,
 * cursor contract and row shape as `readInboxPage`. Ids are "rcs-<mms _id>",
 * and `beforeId` is that numeric MMS `_id` (see inboxPaging `cursorRowId`).
 * Only rows whose sender is a business agent are returned; a person's RCS
 * chat or MMS is never read. Bodies are for in-memory parsing only.
 */
export async function readRcsBusinessPage(
  sinceMs: number,
  beforeMs: number,
  beforeId: number,
  limit: number,
): Promise<SmsMessage[]> {
  const native = nativeModule();
  if (typeof native.readRcsBusinessPage !== 'function') return [];
  return native.readRcsBusinessPage(sinceMs, beforeMs, beforeId, limit);
}

/** COUNT of incoming RCS business messages with date >= sinceMs (no text is read). */
export async function countRcsBusinessSince(sinceMs: number): Promise<number> {
  const native = nativeModule();
  if (typeof native.countRcsBusinessSince !== 'function') return 0;
  return Number(await native.countRcsBusinessSince(sinceMs));
}

/**
 * Reads one SMS (any box) by its content-provider `_id`, or `null` if it no
 * longer exists. An "rcs-<id>" id reads that RCS business message instead.
 * Used only for the on-demand "View original SMS" source view:
 * the result must stay in component state and never be stored or logged.
 */
export async function readSmsById(id: string): Promise<SmsMessage | null> {
  return nativeModule().readById(id);
}
