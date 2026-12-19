package com.tracker

import android.content.ContentResolver
import android.database.Cursor
import android.net.Uri
import java.util.Locale

/**
 * RCS business messages ("verified business" chats in Google Messages, RCS
 * Business Messaging). Banks and card issuers now send many alerts this way
 * INSTEAD of SMS. Google Messages stores each one in the telephony MMS store:
 *
 *   content://mms              one row per message (msg_box 1 = inbox, date in SECONDS)
 *   content://mms/part         its text, in a `text/plain` part (mid = message _id)
 *   content://mms/<id>/addr    its sender, type 137 (FROM) = "<brand>_<id>_agent@rbm.goog"
 *
 * They never reach content://sms and never fire SMS_RECEIVED, so the SMS
 * reader alone cannot see them.
 *
 * Privacy (stricter than the SMS reader, because person-to-person RCS chats
 * and MMS live in the same store): a message's text is read ONLY when its
 * FROM address is a business agent. For every other row only `_id`,
 * `thread_id`, `date` and the sender check are touched: never its parts, and
 * the address is never returned or logged. Bodies go to JS for in-memory
 * parsing only, exactly like SMS bodies.
 */
internal object RcsBusinessMessages {
  /** JS-side id of a business message: "rcs-<mms _id>" (never collides with an SMS `_id`). */
  const val ID_PREFIX = "rcs-"

  private val MMS_URI: Uri = Uri.parse("content://mms")
  private val PART_URI: Uri = Uri.parse("content://mms/part")
  private const val MSG_BOX_INBOX = "1"
  private const val PDU_FROM = 137
  /** RCS Business Messaging agent addresses (Google RBM). */
  private val AGENT_SUFFIXES = listOf("@rbm.goog")
  /** Bank alerts are short; a cap keeps a huge rich message out of memory. */
  private const val MAX_BODY_CHARS = 4000

  data class Row(val mmsId: Long, val dateMs: Long, val address: String, val body: String)

  fun isAgentAddress(address: String?): Boolean {
    if (address == null) return false
    val normalized = address.trim().lowercase(Locale.ROOT)
    return AGENT_SUFFIXES.any { normalized.endsWith(it) && normalized.length > it.length }
  }

  /** "rcs-123" -> 123, anything else -> null. */
  fun mmsIdOf(id: String): Long? =
    if (id.startsWith(ID_PREFIX)) id.substring(ID_PREFIX.length).toLongOrNull()?.takeIf { it > 0 } else null

  /** The FROM address of one MMS row, or null. Only used for the agent check. */
  private fun fromAddress(resolver: ContentResolver, mmsId: Long): String? {
    resolver.query(
      Uri.parse("content://mms/$mmsId/addr"),
      arrayOf("address", "type"),
      null,
      null,
      null,
    )?.use { cursor ->
      val addressIndex = cursor.getColumnIndexOrThrow("address")
      val typeIndex = cursor.getColumnIndexOrThrow("type")
      while (cursor.moveToNext()) {
        if (cursor.getInt(typeIndex) == PDU_FROM) return cursor.getString(addressIndex)
      }
    }
    return null
  }

  /**
   * Per-call thread verdicts. A business thread holds only that agent's
   * messages, so one FROM check per thread skips a person's whole chat
   * without opening it. A row whose sender cannot be read decides nothing
   * (the next row of the thread is checked instead).
   */
  private class ThreadVerdicts(private val resolver: ContentResolver) {
    private val verdicts = HashMap<Long, Boolean>()

    fun isAgentThread(threadId: Long, mmsId: Long): Boolean {
      if (threadId > 0) verdicts[threadId]?.let { return it }
      val from = fromAddress(resolver, mmsId) ?: return false
      val agent = isAgentAddress(from)
      if (threadId > 0) verdicts[threadId] = agent
      return agent
    }
  }

  /** The message's `text/plain` parts, joined (null when there is none). */
  private fun textOf(resolver: ContentResolver, mmsId: Long): String? {
    val parts = mutableListOf<String>()
    resolver.query(
      PART_URI,
      arrayOf("_id", "ct", "text"),
      "mid = ?",
      arrayOf(mmsId.toString()),
      "_id ASC",
    )?.use { cursor ->
      val idIndex = cursor.getColumnIndexOrThrow("_id")
      val typeIndex = cursor.getColumnIndexOrThrow("ct")
      val textIndex = cursor.getColumnIndexOrThrow("text")
      while (cursor.moveToNext()) {
        val type = cursor.getString(typeIndex) ?: continue
        if (!type.trim().equals("text/plain", ignoreCase = true)) continue
        val text = cursor.getString(textIndex) ?: readPartStream(resolver, cursor.getLong(idIndex))
        if (!text.isNullOrBlank()) parts.add(text)
      }
    }
    if (parts.isEmpty()) return null
    val body = parts.joinToString("\n")
    return if (body.length > MAX_BODY_CHARS) body.substring(0, MAX_BODY_CHARS) else body
  }

  /** A text part stored as a file instead of in the `text` column. */
  private fun readPartStream(resolver: ContentResolver, partId: Long): String? =
    try {
      resolver.openInputStream(Uri.parse("content://mms/part/$partId"))?.use { stream ->
        val bytes = ByteArray(MAX_BODY_CHARS * 4)
        var total = 0
        while (total < bytes.size) {
          val read = stream.read(bytes, total, bytes.size - total)
          if (read < 0) break
          total += read
        }
        String(bytes, 0, total, Charsets.UTF_8)
      }
    } catch (e: Exception) {
      null
    }

  private fun secondsCeil(ms: Long): Long = if (ms <= 0) 0 else (ms + 999) / 1000

  /**
   * One page of incoming business messages, newest first, with the same
   * cursor contract as the SMS inbox page (date, then _id; both strictly
   * before the cursor). `date` is stored in seconds and returned in ms, so
   * `ceil(ms / 1000)` turns the ms bounds into exact second bounds.
   *
   * Rows of other threads are skipped while reading, and the page stops at
   * `limit` BUSINESS rows. The cursor of the next page is the last row
   * returned, so a skipped row is at most looked at again (and skipped
   * again). It is never missed.
   */
  fun readPage(resolver: ContentResolver, sinceMs: Long, beforeMs: Long, beforeId: Long, limit: Int): List<Row> {
    val rows = mutableListOf<Row>()
    if (limit <= 0) return rows
    val since = secondsCeil(sinceMs).toString()
    val before = secondsCeil(beforeMs).toString()
    val verdicts = ThreadVerdicts(resolver)
    resolver.query(
      MMS_URI,
      arrayOf("_id", "thread_id", "date"),
      "msg_box = ? AND date >= ? AND (date < ? OR (date = ? AND _id < ?))",
      arrayOf(MSG_BOX_INBOX, since, before, before, beforeId.toString()),
      "date DESC, _id DESC",
    )?.use { cursor ->
      val idIndex = cursor.getColumnIndexOrThrow("_id")
      val threadIndex = cursor.getColumnIndexOrThrow("thread_id")
      val dateIndex = cursor.getColumnIndexOrThrow("date")
      while (rows.size < limit && cursor.moveToNext()) {
        val mmsId = cursor.getLong(idIndex)
        if (!verdicts.isAgentThread(threadIdOf(cursor, threadIndex), mmsId)) continue
        rows.add(rowOf(resolver, mmsId, cursor.getLong(dateIndex) * 1000))
      }
    }
    return rows
  }

  /**
   * The row handed to JS. The sender is re-checked per message: a row whose
   * FROM is not an agent gets an empty body (it parses as nothing) and its
   * address is never returned.
   */
  private fun rowOf(resolver: ContentResolver, mmsId: Long, dateMs: Long): Row {
    val from = fromAddress(resolver, mmsId)
    if (!isAgentAddress(from)) return Row(mmsId, dateMs, "", "")
    return Row(mmsId, dateMs, from!!.trim(), textOf(resolver, mmsId) ?: "")
  }

  private fun threadIdOf(cursor: Cursor, index: Int): Long = if (cursor.isNull(index)) 0 else cursor.getLong(index)

  /** Number of incoming business messages with date >= sinceMs. Reads no text. */
  fun countSince(resolver: ContentResolver, sinceMs: Long): Int {
    var count = 0
    val verdicts = ThreadVerdicts(resolver)
    resolver.query(
      MMS_URI,
      arrayOf("_id", "thread_id"),
      "msg_box = ? AND date >= ?",
      arrayOf(MSG_BOX_INBOX, secondsCeil(sinceMs).toString()),
      null,
    )?.use { cursor ->
      val idIndex = cursor.getColumnIndexOrThrow("_id")
      val threadIndex = cursor.getColumnIndexOrThrow("thread_id")
      while (cursor.moveToNext()) {
        if (verdicts.isAgentThread(threadIdOf(cursor, threadIndex), cursor.getLong(idIndex))) count++
      }
    }
    return count
  }

  /** One incoming business message by its MMS `_id`, or null (also for any non-business row). */
  fun readById(resolver: ContentResolver, mmsId: Long): Row? {
    resolver.query(
      MMS_URI,
      arrayOf("_id", "date"),
      "_id = ? AND msg_box = ?",
      arrayOf(mmsId.toString(), MSG_BOX_INBOX),
      null,
    )?.use { cursor ->
      if (!cursor.moveToFirst()) return null
      val row = rowOf(resolver, mmsId, cursor.getLong(cursor.getColumnIndexOrThrow("date")) * 1000)
      return if (row.address.isEmpty()) null else row
    }
    return null
  }

  /**
   * Auto-read pre-check: did a new incoming business message arrive since the
   * last check? Looks only at rows with `_id > afterId` (ids grow with each
   * insert). Returns the verdict and the highest incoming `_id` seen.
   */
  fun newSince(resolver: ContentResolver, afterId: Long): Pair<Boolean, Long> {
    var found = false
    var maxId = afterId
    val verdicts = ThreadVerdicts(resolver)
    resolver.query(
      MMS_URI,
      arrayOf("_id", "thread_id"),
      "msg_box = ? AND _id > ?",
      arrayOf(MSG_BOX_INBOX, afterId.toString()),
      "_id ASC",
    )?.use { cursor ->
      val idIndex = cursor.getColumnIndexOrThrow("_id")
      val threadIndex = cursor.getColumnIndexOrThrow("thread_id")
      while (cursor.moveToNext()) {
        val mmsId = cursor.getLong(idIndex)
        if (mmsId > maxId) maxId = mmsId
        if (!found && verdicts.isAgentThread(threadIdOf(cursor, threadIndex), mmsId)) found = true
      }
    }
    return Pair(found, maxId)
  }

  /** Highest incoming MMS `_id` now (-1 when none): the auto-read pre-check baseline. */
  fun maxIncomingId(resolver: ContentResolver): Long {
    resolver.query(
      MMS_URI,
      arrayOf("_id"),
      "msg_box = ?",
      arrayOf(MSG_BOX_INBOX),
      "_id DESC",
    )?.use { cursor ->
      if (cursor.moveToFirst()) return cursor.getLong(0)
    }
    return -1
  }
}
