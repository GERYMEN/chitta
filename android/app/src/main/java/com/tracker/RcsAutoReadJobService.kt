package com.tracker

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import com.facebook.react.ReactApplication
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.common.LifecycleState
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.facebook.react.jstasks.HeadlessJsTaskEventListener

/**
 * Auto-read for RCS business messages (see RcsBusinessMessages). They never
 * fire SMS_RECEIVED, so this job watches the MMS store instead: a
 * JobScheduler content-URI trigger on content://mms. It needs no new
 * permission (reading uses READ_SMS, already held), no wake lock and no
 * foreground service.
 *
 * The trigger fires on ANY MMS-store change, including a person's RCS chat.
 * So the job first checks, off the main thread, whether a new INCOMING
 * BUSINESS message arrived. It reads only `_id` / `thread_id` of rows newer
 * than the baseline (the last incoming MMS `_id` checked), plus their sender
 * verdict. Only then does it start the same JS auto-read as
 * SmsAutoReadService: the "TrackerSmsReceived" event when the app is in
 * front, else the "TrackerSmsAutoRead" headless task. A job may not start a
 * background service, so the task is started here directly. Nothing here
 * reads, logs or passes message text.
 *
 * The baseline moves past a business message only once it was handed to JS
 * (event emitted / headless task finished). A run that ends any other way
 * (stopped, watchdog, no React host, rounds used up) leaves it, so the next
 * trigger finds that message again. Rows with no business message are passed
 * at once.
 *
 * Content-trigger jobs fire once and cannot be persisted. ONE job id: it is
 * re-armed when a run ends (the documented pattern; one id never runs twice
 * at once), unless auto-read was turned off meanwhile. While a run reads, the
 * trigger is not armed, so after the headless task the job checks again and
 * reads again if a message arrived meanwhile (at most MAX_ROUNDS).
 * SmsAutoReadModule (every app start / toggle), SmsReceivedReceiver (any SMS)
 * and NotificationBootReceiver (boot) re-arm it after a reboot or an update.
 */
class RcsAutoReadJobService : JobService(), HeadlessJsTaskEventListener {
  private val handler = Handler(Looper.getMainLooper())
  private val activeTasks = mutableSetOf<Int>()
  private var taskContext: HeadlessJsTaskContext? = null
  private var running: JobParameters? = null
  private var rounds = 0
  /** Baseline to store once the current dispatch has handed the message to JS. */
  private var handOffBaseline: Long? = null
  /** Ends a run whose React start or headless task never reports back. */
  private val watchdog = Runnable { finish() }

  override fun onStartJob(params: JobParameters): Boolean {
    // Off, or READ_SMS revoked: stop watching (the next app start / toggle re-arms it).
    if (!SmsAutoReadPrefs.isEnabled(this) || !hasReadSms(this)) return false
    running = params
    rounds = 0
    check()
    return true
  }

  /** The system stopped the run (time limit, quota, cancel): keep watching if still on. */
  override fun onStopJob(params: JobParameters): Boolean {
    val wasRunning = running != null
    handler.removeCallbacks(watchdog)
    detachTasks()
    handOffBaseline = null
    running = null
    // A stop caused by our own re-arm in finish() needs nothing more.
    if (wasRunning) handler.post { schedule(this) }
    return false
  }

  /** Off the main thread: did a new business message arrive? Then read it, else end the run. */
  private fun check() {
    val app = applicationContext
    Thread {
      val seen = try {
        detect(app)
      } catch (e: Exception) {
        null
      }
      handler.post {
        if (running == null) return@post
        if (seen == null) {
          finish()
          return@post
        }
        val (found, maxId) = seen
        when {
          !found -> {
            // Only non-business rows since the last check: safe to move past them.
            storeBaseline(app, maxId)
            finish()
          }
          rounds < MAX_ROUNDS -> {
            rounds++
            handOffBaseline = maxId
            dispatch()
          }
          // Rounds used up: keep the baseline, the next trigger (or any sync) reads it.
          else -> finish()
        }
      }
    }.start()
  }

  /** The message reached JS: move the baseline past it. */
  private fun commitHandOff() {
    handOffBaseline?.let { storeBaseline(applicationContext, it) }
    handOffBaseline = null
  }

  private fun reactHost() = (application as? ReactApplication)?.reactHost

  private fun dispatch() {
    if (running == null) return
    handler.removeCallbacks(watchdog)
    handler.postDelayed(watchdog, WATCHDOG_MS)
    try {
      val host = reactHost()
      if (host == null) {
        finish()
        return
      }
      val context = host.currentReactContext
      if (context != null && context.lifecycleState == LifecycleState.RESUMED && context.hasActiveReactInstance()) {
        // App in front: JS coalesces the event into its single-flight sync (a busy run retries once).
        context.emitDeviceEvent(SmsAutoReadService.EVENT_NAME, null)
        commitHandOff()
        finish()
        return
      }
      if (context != null) {
        startTask(context)
      } else {
        host.addReactInstanceEventListener(
          object : ReactInstanceEventListener {
            override fun onReactContextInitialized(context: ReactContext) {
              host.removeReactInstanceEventListener(this)
              handler.post { startTask(context) }
            }
          },
        )
        host.start()
      }
    } catch (e: Exception) {
      finish()
    }
  }

  private fun startTask(context: ReactContext) {
    if (running == null) return
    try {
      val tasks = HeadlessJsTaskContext.getInstance(context)
      taskContext = tasks
      tasks.addTaskEventListener(this)
      val id = tasks.startTask(
        HeadlessJsTaskConfig(SmsAutoReadService.TASK_NAME, Arguments.createMap(), TASK_TIMEOUT_MS, true),
      )
      activeTasks.add(id)
    } catch (e: Exception) {
      finish()
    }
  }

  override fun onHeadlessJsTaskStart(taskId: Int) = Unit

  override fun onHeadlessJsTaskFinish(taskId: Int) {
    if (!activeTasks.remove(taskId) || activeTasks.isNotEmpty()) return
    detachTasks()
    handler.removeCallbacks(watchdog)
    commitHandOff()
    // The trigger was not armed while JS read: catch a message that arrived meanwhile.
    if (running != null) check()
  }

  private fun detachTasks() {
    taskContext?.removeTaskEventListener(this)
    taskContext = null
    activeTasks.clear()
  }

  private fun finish() {
    handler.removeCallbacks(watchdog)
    detachTasks()
    handOffBaseline = null
    val params = running ?: return
    running = null
    // Re-arm before finishing, as JobScheduler documents for content triggers.
    schedule(this)
    jobFinished(params, false)
  }

  companion object {
    private const val JOB_ID = 0x7C5A01
    private const val TASK_TIMEOUT_MS = 30000L
    private const val WATCHDOG_MS = TASK_TIMEOUT_MS + 30000L
    private const val MAX_ROUNDS = 3
    /** Batch a burst of store writes (one message = several rows) into one run. */
    private const val UPDATE_DELAY_MS = 3000L
    private const val MAX_DELAY_MS = 30000L
    private const val PREFS = "tracker_rcs_auto_read"
    private const val KEY_LAST_MMS_ID = "last_incoming_mms_id"
    private val MMS_URI: Uri = Uri.parse("content://mms")

    private fun hasReadSms(context: Context): Boolean =
      ContextCompat.checkSelfPermission(context, android.Manifest.permission.READ_SMS) ==
        PackageManager.PERMISSION_GRANTED

    private fun scheduler(context: Context): JobScheduler? =
      context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler

    private fun schedule(context: Context) {
      // Never re-arm a watcher the user turned off (or that lost READ_SMS) during a run.
      if (!SmsAutoReadPrefs.isEnabled(context) || !hasReadSms(context)) return
      try {
        val job = JobInfo.Builder(JOB_ID, ComponentName(context, RcsAutoReadJobService::class.java))
          .addTriggerContentUri(JobInfo.TriggerContentUri(MMS_URI, JobInfo.TriggerContentUri.FLAG_NOTIFY_FOR_DESCENDANTS))
          .setTriggerContentUpdateDelay(UPDATE_DELAY_MS)
          .setTriggerContentMaxDelay(MAX_DELAY_MS)
          .build()
        scheduler(context)?.schedule(job)
      } catch (e: Exception) {
        // Best effort: the next app start / SMS re-arms it, and every sync reads the store anyway.
      }
    }

    /**
     * Arm the watcher if auto-read is on and it is not already armed or
     * running (a running job re-arms itself when it ends). Cheap; safe to call often.
     */
    fun ensureScheduled(context: Context) {
      try {
        if (!SmsAutoReadPrefs.isEnabled(context) || !hasReadSms(context)) return
        val jobs = scheduler(context) ?: return
        if (jobs.getPendingJob(JOB_ID) != null) return
        rememberBaseline(context)
        schedule(context)
      } catch (e: Exception) {
        // Never crash a caller (receiver / module).
      }
    }

    fun cancel(context: Context) {
      try {
        scheduler(context)?.cancel(JOB_ID)
      } catch (e: Exception) {
        // Nothing to undo.
      }
    }

    /** Messages already in the store when the watcher starts are the normal sync's job. */
    private fun rememberBaseline(context: Context) {
      val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      if (prefs.contains(KEY_LAST_MMS_ID)) return
      storeBaseline(context, RcsBusinessMessages.maxIncomingId(context.contentResolver))
    }

    private fun storeBaseline(context: Context, id: Long) {
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putLong(KEY_LAST_MMS_ID, id).apply()
    }

    /**
     * Reads (never stores) what arrived since the baseline: (an incoming
     * business message is among it, the baseline to store once it is handled).
     * MMS ids are AUTOINCREMENT, so a max below the baseline only means the
     * newest incoming rows were deleted: nothing to read, the baseline drops.
     */
    private fun detect(context: Context): Pair<Boolean, Long> {
      val resolver = context.contentResolver
      val last = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(KEY_LAST_MMS_ID, -1)
      val currentMax = RcsBusinessMessages.maxIncomingId(resolver)
      if (currentMax < last) return Pair(false, currentMax)
      return RcsBusinessMessages.newSince(resolver, last)
    }
  }
}
