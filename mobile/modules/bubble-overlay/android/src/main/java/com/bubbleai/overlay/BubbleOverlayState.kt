package com.bubbleai.overlay

import android.app.Activity
import android.app.ActivityManager
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Multi-process state & IPC helpers shared between the main React Native process
 * (`com.bubbleai.app`) and the dedicated `:overlay` process (`com.bubbleai.app:overlay`).
 *
 * Uses atomic JSON files in `filesDir` instead of SharedPreferences so reads/writes
 * across `:overlay` and the main UI process never suffer from stale in-memory caches.
 */
object BubbleOverlayState {
  private const val STATE_FILE = "bubble_overlay_state.json"
  private const val CAPTURES_FILE = "bubble_headless_captures.json"
  private const val LEGACY_PREFS = "bubble_ai_overlay_prefs"

  const val ACTION_BRIDGE_EVENT = "com.bubbleai.overlay.ACTION_BRIDGE_EVENT"
  const val ACTION_OVERLAY_COMMAND = "com.bubbleai.overlay.ACTION_OVERLAY_COMMAND"
  const val EXTRA_EVENT_TYPE = "event_type"
  const val EXTRA_COMMAND_TYPE = "command_type"

  private val fileLock = Any()

  @Volatile
  var isServiceRunning: Boolean = false

  @Volatile
  var activeService: BubbleOverlayService? = null

  private data class PersistedState(
    val enabled: Boolean = false,
    val visible: Boolean = true,
    val language: String = "en-IN",
    val yPos: Int = -1,
    val snapRight: Boolean = true,
    val hintPhrases: List<String> = emptyList()
  )

  private fun stateFile(context: Context): File =
    File(context.applicationContext.filesDir, STATE_FILE)

  private fun capturesFile(context: Context): File =
    File(context.applicationContext.filesDir, CAPTURES_FILE)

  private fun readState(context: Context): PersistedState = synchronized(fileLock) {
    val file = stateFile(context)
    if (!file.exists()) {
      // One-time migration from legacy single-process SharedPreferences
      val legacy = context.applicationContext.getSharedPreferences(LEGACY_PREFS, Context.MODE_PRIVATE)
      val migrated = PersistedState(
        enabled = legacy.getBoolean("bubble_enabled", false),
        visible = legacy.getBoolean("bubble_visible", true),
        language = legacy.getString("bubble_language", "en-IN") ?: "en-IN",
        yPos = legacy.getInt("bubble_y_pos", -1),
        snapRight = legacy.getBoolean("bubble_snap_right", true)
      )
      writeStateLocked(context, migrated)
      return migrated
    }
    return try {
      val json = JSONObject(file.readText())
      val hintsJson = json.optJSONArray("hintPhrases")
      val hints = mutableListOf<String>()
      if (hintsJson != null) {
        for (i in 0 until hintsJson.length()) {
          val h = hintsJson.optString(i).trim()
          if (h.isNotEmpty()) hints.add(h)
        }
      }
      PersistedState(
        enabled = json.optBoolean("enabled", false),
        visible = json.optBoolean("visible", true),
        language = json.optString("language", "en-IN").ifBlank { "en-IN" },
        yPos = json.optInt("yPos", -1),
        snapRight = json.optBoolean("snapRight", true),
        hintPhrases = hints
      )
    } catch (_: Exception) {
      PersistedState()
    }
  }

  private fun writeStateLocked(context: Context, state: PersistedState) {
    try {
      val file = stateFile(context)
      val tmp = File(file.parentFile, "$STATE_FILE.tmp")
      val hintsArr = JSONArray()
      state.hintPhrases.take(30).forEach { hintsArr.put(it) }
      val json = JSONObject().apply {
        put("enabled", state.enabled)
        put("visible", state.visible)
        put("language", state.language)
        put("yPos", state.yPos)
        put("snapRight", state.snapRight)
        put("hintPhrases", hintsArr)
      }
      tmp.writeText(json.toString())
      if (!tmp.renameTo(file)) {
        file.writeText(json.toString())
        tmp.delete()
      }
    } catch (_: Exception) {
    }
  }

  private fun updateState(context: Context, transform: (PersistedState) -> PersistedState) {
    synchronized(fileLock) {
      val next = transform(readState(context))
      writeStateLocked(context, next)
    }
  }

  fun setEnabled(context: Context, enabled: Boolean) {
    updateState(context) { it.copy(enabled = enabled) }
  }

  fun isEnabled(context: Context): Boolean = readState(context).enabled

  fun setVisiblePref(context: Context, visible: Boolean) {
    updateState(context) { it.copy(visible = visible) }
  }

  fun isVisiblePref(context: Context): Boolean = readState(context).visible

  fun setLanguage(context: Context, language: String) {
    updateState(context) { it.copy(language = language) }
  }

  fun getLanguage(context: Context): String = readState(context).language

  fun saveBubblePosition(context: Context, yPos: Int, snapRight: Boolean) {
    updateState(context) { it.copy(yPos = yPos, snapRight = snapRight) }
  }

  fun getSavedBubbleY(context: Context, defaultY: Int): Int {
    val saved = readState(context).yPos
    return if (saved >= 0) saved else defaultY
  }

  fun getSavedSnapRight(context: Context): Boolean = readState(context).snapRight

  fun setHintPhrases(context: Context, phrases: List<String>) {
    val cleaned = phrases
      .map { it.trim() }
      .filter { it.isNotEmpty() && it.length <= 60 }
      .distinctBy { it.lowercase() }
      .take(25)
    updateState(context) { it.copy(hintPhrases = cleaned) }
  }

  fun getHintPhrases(context: Context): List<String> = readState(context).hintPhrases

  /**
   * Checks across all processes of this app whether BubbleOverlayService is currently active.
   */
  @Suppress("DEPRECATION")
  fun isOverlayServiceRunning(context: Context): Boolean {
    if (isServiceRunning) return true
    return try {
      val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      val target = BubbleOverlayService::class.java.name
      am.getRunningServices(Int.MAX_VALUE).any { info ->
        info.service.packageName == context.packageName && info.service.className == target
      }
    } catch (_: Exception) {
      false
    }
  }

  // ---------------------------------------------------------------------------
  // Durable queue for voice tasks captured while the main RN process was killed
  // ---------------------------------------------------------------------------

  fun enqueueHeadlessCapture(
    context: Context,
    id: String,
    transcript: String,
    tapTimestampMs: Long,
    language: String
  ) = synchronized(fileLock) {
    try {
      val arr = readCapturesLocked(context)
      arr.put(
        JSONObject().apply {
          put("id", id)
          put("transcript", transcript)
          put("tapTimestampMs", tapTimestampMs)
          put("language", language)
        }
      )
      writeCapturesLocked(context, arr)
    } catch (_: Exception) {
    }
  }

  fun removeHeadlessCapture(context: Context, id: String) = synchronized(fileLock) {
    try {
      val arr = readCapturesLocked(context)
      val filtered = JSONArray()
      for (i in 0 until arr.length()) {
        val item = arr.optJSONObject(i) ?: continue
        if (item.optString("id") != id) {
          filtered.put(item)
        }
      }
      writeCapturesLocked(context, filtered)
    } catch (_: Exception) {
    }
  }

  fun consumeHeadlessCapturesJson(context: Context): String = synchronized(fileLock) {
    val arr = readCapturesLocked(context)
    if (arr.length() > 0) {
      writeCapturesLocked(context, JSONArray())
    }
    arr.toString()
  }

  private fun readCapturesLocked(context: Context): JSONArray {
    val file = capturesFile(context)
    if (!file.exists()) return JSONArray()
    return try {
      JSONArray(file.readText())
    } catch (_: Exception) {
      JSONArray()
    }
  }

  private fun writeCapturesLocked(context: Context, arr: JSONArray) {
    try {
      val file = capturesFile(context)
      val tmp = File(file.parentFile, "$CAPTURES_FILE.tmp")
      tmp.writeText(arr.toString())
      if (!tmp.renameTo(file)) {
        file.writeText(arr.toString())
        tmp.delete()
      }
    } catch (_: Exception) {
    }
  }

  // ---------------------------------------------------------------------------
  // Self-healing restart alarm (survives task swipe-kill on aggressive OEMs)
  // ---------------------------------------------------------------------------

  fun scheduleServiceRestart(context: Context, delayMs: Long = 750L) {
    try {
      val appCtx = context.applicationContext
      val intent = Intent(appCtx, BubbleActionReceiver::class.java).apply {
        action = BubbleActionReceiver.ACTION_RESTART_BUBBLE
      }
      val pi = PendingIntent.getBroadcast(
        appCtx,
        41099,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
      val am = appCtx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
      am.set(
        AlarmManager.ELAPSED_REALTIME_WAKEUP,
        SystemClock.elapsedRealtime() + delayMs,
        pi
      )
    } catch (_: Exception) {
    }
  }

  fun cancelServiceRestart(context: Context) {
    try {
      val appCtx = context.applicationContext
      val intent = Intent(appCtx, BubbleActionReceiver::class.java).apply {
        action = BubbleActionReceiver.ACTION_RESTART_BUBBLE
      }
      val pi = PendingIntent.getBroadcast(
        appCtx,
        41099,
        intent,
        PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
      )
      if (pi != null) {
        val am = appCtx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        am.cancel(pi)
        pi.cancel()
      }
    } catch (_: Exception) {
    }
  }

  // ---------------------------------------------------------------------------
  // Cross-process event broadcasts (:overlay -> main React Native process)
  // ---------------------------------------------------------------------------

  fun emitBridgeEvent(context: Context, eventType: String, configure: Intent.() -> Unit = {}) {
    try {
      val intent = Intent(ACTION_BRIDGE_EVENT).apply {
        setPackage(context.packageName)
        putExtra(EXTRA_EVENT_TYPE, eventType)
        configure()
      }
      context.sendBroadcast(intent)
    } catch (_: Exception) {
    }
  }

  /**
   * Sends a lightweight command from the main process -> `:overlay` via a package-scoped broadcast.
   * Unlike `startService()`, this NEVER throws `BackgroundServiceStartNotAllowedException` on
   * Android 12–15 when the main app is backgrounded or swiped closed.
   */
  fun emitOverlayCommand(context: Context, commandType: String, configure: Intent.() -> Unit = {}) {
    try {
      val intent = Intent(ACTION_OVERLAY_COMMAND).apply {
        setPackage(context.packageName)
        putExtra(EXTRA_COMMAND_TYPE, commandType)
        configure()
      }
      context.sendBroadcast(intent)
    } catch (_: Exception) {
    }
  }

  /**
   * Sends a spoken transcript to the React Native process via an ordered broadcast.
   * `onResult(true)` fires if BubbleOverlayModule is alive and accepted it;
   * `onResult(false)` fires immediately when the main app process was killed.
   */
  fun emitTranscriptOrdered(
    context: Context,
    transcript: String,
    tapTimestampMs: Long,
    language: String,
    handler: Handler = Handler(Looper.getMainLooper()),
    onResult: (handledByJs: Boolean) -> Unit
  ) {
    val intent = Intent(ACTION_BRIDGE_EVENT).apply {
      setPackage(context.packageName)
      putExtra(EXTRA_EVENT_TYPE, "transcript")
      putExtra("transcript", transcript)
      putExtra("tapTimestampMs", tapTimestampMs)
      putExtra("language", language)
    }
    try {
      context.sendOrderedBroadcast(
        intent,
        null,
        object : BroadcastReceiver() {
          override fun onReceive(ctx: Context?, i: Intent?) {
            onResult(resultCode == Activity.RESULT_OK)
          }
        },
        handler,
        Activity.RESULT_CANCELED,
        null,
        null
      )
    } catch (_: Exception) {
      onResult(false)
    }
  }
}
