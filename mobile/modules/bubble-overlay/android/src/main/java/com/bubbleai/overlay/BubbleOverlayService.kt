package com.bubbleai.overlay

import android.Manifest
import android.animation.ValueAnimator
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.text.TextUtils
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Dedicated `:overlay` Foreground Service hosting the system-wide floating voice mic
 * and inline confirmation cards.
 *
 * SURVIVES APP SWIPE-KILL:
 * - Runs in `:overlay` (`android:stopWithTask="false"`), isolated from MainActivity's process.
 * - Overrides `onTaskRemoved` and `onDestroy` with an AlarmManager self-heal backup.
 * - If the main React Native process is closed when the user speaks, captures and confirms
 *   the task right inside the overlay and queues it durably for sync on next app open.
 */
class BubbleOverlayService : Service() {

  companion object {
    private const val TAG = "BubbleOverlay"

    const val ACTION_START = "com.bubbleai.overlay.ACTION_START"
    const val ACTION_REFRESH = "com.bubbleai.overlay.ACTION_REFRESH"
    const val ACTION_RESTART = "com.bubbleai.overlay.ACTION_RESTART"
    const val ACTION_SET_VISIBLE = "com.bubbleai.overlay.ACTION_SET_VISIBLE"
    const val ACTION_UPDATE_LANGUAGE = "com.bubbleai.overlay.ACTION_UPDATE_LANGUAGE"
    const val ACTION_SHOW_CARD = "com.bubbleai.overlay.ACTION_SHOW_CARD"
    const val ACTION_DISMISS_CARD = "com.bubbleai.overlay.ACTION_DISMISS_CARD"

    const val EXTRA_LANGUAGE = "extra_language"
    const val EXTRA_VISIBLE = "extra_visible"
    const val EXTRA_CARD_JSON = "extra_card_json"

    private const val PARSING_TIMEOUT_MS = 4_500L

    // Ink & Vermilion palette (matched 1:1 with src/constants/theme.ts)
    private val COLOR_SURFACE = Color.parseColor("#161618")
    private val COLOR_ELEVATED = Color.parseColor("#202024")
    private val COLOR_BORDER = Color.parseColor("#2B2B30")
    private val COLOR_BORDER_STRONG = Color.parseColor("#3A3A40")
    private val COLOR_TEXT_PRIMARY = Color.parseColor("#F3F1EC")
    private val COLOR_TEXT_SECONDARY = Color.parseColor("#9B9890")
    private val COLOR_TEXT_MUTED = Color.parseColor("#63615B")
    private val COLOR_ACCENT = Color.parseColor("#FF6440")
    private val COLOR_ON_ACCENT = Color.parseColor("#140905")
    private val COLOR_DANGER = Color.parseColor("#EE534F")
    private val COLOR_SUCCESS = Color.parseColor("#4CC38A")
    private val COLOR_WARNING = Color.parseColor("#E5A93B")
  }

  private lateinit var windowManager: WindowManager
  private lateinit var speechController: BubbleSpeechController
  private val mainHandler = Handler(Looper.getMainLooper())

  private var bubbleView: View? = null
  private var bubbleParams: WindowManager.LayoutParams? = null
  private var cardView: View? = null
  private var cardParams: WindowManager.LayoutParams? = null

  private var listeningTranscriptView: TextView? = null
  private var listeningStatusView: TextView? = null
  private var eqBars: List<View> = emptyList()

  private var autoActionRunnable: Runnable? = null
  private var countdownAnimator: ValueAnimator? = null
  private var parsingTimeoutRunnable: Runnable? = null
  private var reminderCheckRunnable: Runnable? = null
  private var currentTapTimestampMs: Long = 0L
  private var waitingForJsParsing: Boolean = false
  private var pendingFallbackTranscript: String? = null
  private var pendingFallbackTapMs: Long = 0L
  private var pendingFallbackLanguage: String = "en-IN"
  private var micFgsActive = false

  private var commandReceiverRegistered = false
  private val overlayCommandReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      if (intent?.action != BubbleOverlayState.ACTION_OVERLAY_COMMAND) return
      when (intent.getStringExtra(BubbleOverlayState.EXTRA_COMMAND_TYPE)) {
        ACTION_SET_VISIBLE -> {
          val nextVisible = intent.getBooleanExtra(EXTRA_VISIBLE, true)
          setBubbleVisibility(nextVisible)
        }
        ACTION_UPDATE_LANGUAGE -> {
          val lang = intent.getStringExtra(EXTRA_LANGUAGE)
          if (!lang.isNullOrBlank()) {
            BubbleOverlayState.setLanguage(this@BubbleOverlayService, lang)
          }
        }
        ACTION_SHOW_CARD -> {
          val json = intent.getStringExtra(EXTRA_CARD_JSON)
          if (!json.isNullOrBlank()) {
            showCardFromJs(json)
          }
        }
        ACTION_DISMISS_CARD -> {
          dismissCardToBubble()
        }
        TaskReminderScheduler.COMMAND_SYNC_REMINDERS -> {
          scheduleNextReminderCheck()
        }
      }
    }
  }

  private var screenReceiverRegistered = false
  private val screenStateReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      if (intent?.action == Intent.ACTION_SCREEN_ON || intent?.action == Intent.ACTION_USER_PRESENT) {
        mainHandler.post {
          if (!Settings.canDrawOverlays(this@BubbleOverlayService)) {
            stopSelf()
            return@post
          }
          if (BubbleOverlayState.isVisiblePref(this@BubbleOverlayService) && bubbleView == null && cardView == null) {
            attachBubbleView()
          }
          scheduleNextReminderCheck()
        }
      }
    }
  }

  override fun onCreate() {
    super.onCreate()
    windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
    BubbleOverlayState.activeService = this
    BubbleOverlayState.isServiceRunning = true
    TaskReminderScheduler.rescheduleAllPending(this)
    scheduleNextReminderCheck()

    speechController = BubbleSpeechController(
      this,
      object : BubbleSpeechController.Callbacks {
        override fun onReady() {
          listeningStatusView?.text = tr("listening")
        }

        override fun onPartialTranscript(text: String) {
          listeningTranscriptView?.text = text
          listeningTranscriptView?.setTextColor(COLOR_TEXT_PRIMARY)
        }

        override fun onRmsChanged(rmsdB: Float) {
          animateEqualizer(rmsdB)
        }

        override fun onFinalTranscript(text: String) {
          val language = BubbleOverlayState.getLanguage(this@BubbleOverlayService)
          val tapMs = currentTapTimestampMs
          waitingForJsParsing = true
          pendingFallbackTranscript = text
          pendingFallbackTapMs = tapMs
          pendingFallbackLanguage = language
          showParsingCard(text)
          scheduleParsingTimeout()

          BubbleOverlayState.emitTranscriptOrdered(
            context = this@BubbleOverlayService,
            transcript = text,
            tapTimestampMs = tapMs,
            language = language,
            handler = mainHandler
          ) { handledByJs ->
            if (!handledByJs && waitingForJsParsing) {
              // Main React Native process was swiped away — confirm & queue directly in :overlay!
              cancelParsingTimeout()
              waitingForJsParsing = false
              pendingFallbackTranscript = null
              handleHeadlessCapture(text, tapMs, language)
            }
          }
        }

        override fun onError(code: String, userMessage: String) {
          Log.w(TAG, "Speech error code=$code micFgsActive=$micFgsActive")
          BubbleOverlayState.emitBridgeEvent(this@BubbleOverlayService, "speech_error") {
            putExtra("code", code)
            putExtra("message", userMessage)
          }
          val message = if (!micFgsActive && code != "permission_revoked" && code != "language_unavailable") {
            "$userMessage\n\nAndroid paused background mic access after a system restart — tap Open app once to restore it."
          } else {
            userMessage
          }
          showErrorCard(code, message)
        }
      }
    )

    val filter = IntentFilter().apply {
      addAction(Intent.ACTION_SCREEN_ON)
      addAction(Intent.ACTION_USER_PRESENT)
    }
    ContextCompat.registerReceiver(
      this,
      screenStateReceiver,
      filter,
      ContextCompat.RECEIVER_NOT_EXPORTED
    )
    screenReceiverRegistered = true

    ContextCompat.registerReceiver(
      this,
      overlayCommandReceiver,
      IntentFilter(BubbleOverlayState.ACTION_OVERLAY_COMMAND),
      ContextCompat.RECEIVER_NOT_EXPORTED
    )
    commandReceiverRegistered = true
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (!Settings.canDrawOverlays(this)) {
      BubbleOverlayState.setEnabled(this, false)
      stopSelf()
      return START_NOT_STICKY
    }

    val action = intent?.action

    // Lightweight commands delivered via startService while already running
    when (action) {
      ACTION_SET_VISIBLE -> {
        val nextVisible = intent.getBooleanExtra(EXTRA_VISIBLE, true)
        setBubbleVisibility(nextVisible)
        return START_STICKY
      }
      ACTION_UPDATE_LANGUAGE -> {
        val lang = intent.getStringExtra(EXTRA_LANGUAGE)
        if (!lang.isNullOrBlank()) {
          BubbleOverlayState.setLanguage(this, lang)
        }
        return START_STICKY
      }
      ACTION_SHOW_CARD -> {
        val json = intent.getStringExtra(EXTRA_CARD_JSON)
        if (!json.isNullOrBlank()) {
          showCardFromJs(json)
        }
        return START_STICKY
      }
      ACTION_DISMISS_CARD -> {
        dismissCardToBubble()
        return START_STICKY
      }
    }

    val incomingLang = intent?.getStringExtra(EXTRA_LANGUAGE)
    if (!incomingLang.isNullOrBlank()) {
      BubbleOverlayState.setLanguage(this, incomingLang)
    }

    val visible = BubbleOverlayState.isVisiblePref(this)
    if (!startAsForegroundService(visible)) {
      // OS blocked foreground start from background (e.g. restricted battery); stop cleanly
      stopSelf()
      return START_NOT_STICKY
    }

    BubbleOverlayState.setEnabled(this, true)
    BubbleOverlayState.isServiceRunning = true

    if (visible && bubbleView == null && cardView != null && autoActionRunnable == null && parsingTimeoutRunnable == null && !speechActive()) {
      removeCardView()
    }

    if (visible && bubbleView == null && cardView == null) {
      attachBubbleView()
    } else if (!visible) {
      removeBubbleView()
      removeCardView()
    }

    BubbleOverlayState.emitBridgeEvent(this, "state") {
      putExtra("running", true)
      putExtra("visible", visible)
    }
    scheduleNextReminderCheck()
    return START_STICKY
  }

  /**
   * Called when the user swipes the main app card away from Recents.
   * Keeps the floating mic attached and schedules a backup AlarmManager wakeup in case
   * an aggressive OEM ROM kills package processes shortly after task removal.
   */
  override fun onTaskRemoved(rootIntent: Intent?) {
    super.onTaskRemoved(rootIntent)
    if (!BubbleOverlayState.isEnabled(this) || !Settings.canDrawOverlays(this)) return

    val visible = BubbleOverlayState.isVisiblePref(this)
    BubbleNotificationHelper.updateForegroundNotification(this, visible)
    if (visible && bubbleView == null && cardView == null) {
      mainHandler.post { attachBubbleView() }
    }
    BubbleOverlayState.scheduleServiceRestart(this, 650L)
  }

  override fun onDestroy() {
    val shouldRecover = BubbleOverlayState.isEnabled(this) && Settings.canDrawOverlays(this)
    super.onDestroy()
    cancelParsingTimeout()
    cancelAutoAction()
    cancelReminderCheck()
    speechController.cancel()
    removeCardView()
    removeBubbleView()
    if (screenReceiverRegistered) {
      try {
        unregisterReceiver(screenStateReceiver)
      } catch (_: Exception) {
      }
      screenReceiverRegistered = false
    }
    if (commandReceiverRegistered) {
      try {
        unregisterReceiver(overlayCommandReceiver)
      } catch (_: Exception) {
      }
      commandReceiverRegistered = false
    }
    BubbleOverlayState.isServiceRunning = false
    BubbleOverlayState.activeService = null
    BubbleOverlayState.emitBridgeEvent(this, "state") {
      putExtra("running", false)
      putExtra("visible", false)
    }
    if (shouldRecover) {
      BubbleOverlayState.scheduleServiceRestart(this, 900L)
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  private fun startAsForegroundService(bubbleVisible: Boolean): Boolean {
    val notification = BubbleNotificationHelper.buildForegroundNotification(this, bubbleVisible)
    val hasMic = ContextCompat.checkSelfPermission(
      this,
      Manifest.permission.RECORD_AUDIO
    ) == PackageManager.PERMISSION_GRANTED
    val id = BubbleNotificationHelper.FOREGROUND_NOTIFICATION_ID

    if (hasMic) {
      try {
        when {
          Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE -> startForeground(
            id,
            notification,
            ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
          )
          Build.VERSION.SDK_INT >= Build.VERSION_CODES.R -> startForeground(
            id,
            notification,
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
          )
          else -> startForeground(id, notification)
        }
        micFgsActive = true
        return true
      } catch (e: Exception) {
        Log.w(TAG, "Microphone FGS type not allowed from background; falling back to specialUse", e)
      }
    }

    micFgsActive = false
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        startForeground(id, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
      } else {
        startForeground(id, notification)
      }
      true
    } catch (e: Exception) {
      Log.e(TAG, "Unable to start foreground service", e)
      false
    }
  }

  private fun ensureMicForegroundType() {
    if (micFgsActive) return
    startAsForegroundService(BubbleOverlayState.isVisiblePref(this))
  }

  private fun speechActive(): Boolean = listeningStatusView != null

  private fun scheduleParsingTimeout() {
    cancelParsingTimeout()
    val r = Runnable {
      parsingTimeoutRunnable = null
      val fallbackText = pendingFallbackTranscript
      val fallbackTapMs = pendingFallbackTapMs
      val fallbackLang = pendingFallbackLanguage
      waitingForJsParsing = false
      pendingFallbackTranscript = null
      if (!fallbackText.isNullOrBlank()) {
        // Main JS thread was frozen/backgrounded and didn't reply in time:
        // seamlessly capture & schedule the task right inside :overlay so nothing is ever lost!
        Log.i(TAG, "JS parse timed out; falling back to headless capture in :overlay")
        handleHeadlessCapture(fallbackText, fallbackTapMs, fallbackLang)
      } else {
        showErrorCard("parse_timeout", "Took too long to respond. Tap Retry or Open app.")
      }
    }
    parsingTimeoutRunnable = r
    mainHandler.postDelayed(r, PARSING_TIMEOUT_MS)
  }

  private fun cancelParsingTimeout() {
    parsingTimeoutRunnable?.let { mainHandler.removeCallbacks(it) }
    parsingTimeoutRunnable = null
  }

  /**
   * Fires any due reminders immediately and arms an exact in-process timer for the next
   * upcoming reminder (capped at 30s intervals as a clock-drift safeguard). Because this runs
   * inside the active `:overlay` Foreground Service, notifications fire on time even on OEM
   * ROMs that restrict AlarmManager broadcasts after swiping the main app from Recents.
   */
  fun scheduleNextReminderCheck() {
    mainHandler.post {
      cancelReminderCheck()
      val nextDelayMs = TaskReminderScheduler.fireDueRemindersNowAndGetNextDelayMs(this)
      if (nextDelayMs != null) {
        val delay = min(nextDelayMs, 30_000L).coerceAtLeast(250L)
        val r = Runnable {
          reminderCheckRunnable = null
          scheduleNextReminderCheck()
        }
        reminderCheckRunnable = r
        mainHandler.postDelayed(r, delay)
      }
    }
  }

  private fun cancelReminderCheck() {
    reminderCheckRunnable?.let { mainHandler.removeCallbacks(it) }
    reminderCheckRunnable = null
  }

  fun setBubbleVisibility(visible: Boolean) {
    mainHandler.post {
      BubbleOverlayState.setVisiblePref(this, visible)
      BubbleNotificationHelper.updateForegroundNotification(this, visible)
      if (visible) {
        if (bubbleView == null && cardView == null && Settings.canDrawOverlays(this)) {
          attachBubbleView()
        }
      } else {
        cancelParsingTimeout()
        cancelAutoAction()
        speechController.cancel()
        removeCardView()
        removeBubbleView()
      }
    }
  }

  fun showCardFromJs(payloadJson: String) {
    mainHandler.post {
      cancelParsingTimeout()
      if (!Settings.canDrawOverlays(this)) return@post
      try {
        val json = JSONObject(payloadJson)
        val mode = json.optString("mode", "confirm")
        // If headless fallback already took over an earlier transcript, ignore stale late "confirm" cards
        if (mode == "confirm" && !waitingForJsParsing && cardView != null) {
          return@post
        }
        waitingForJsParsing = false
        pendingFallbackTranscript = null
        renderStructuredCard(
          mode = mode,
          confirmationId = json.optString("confirmationId", ""),
          headline = json.optString("headline", ""),
          subtitle = json.optString("subtitle", ""),
          transcript = json.optString("transcript", ""),
          badge = json.optString("badge", ""),
          autoSaveMs = json.optLong("autoSaveMs", 0L),
          taskId = json.optString("taskId", "").ifBlank { null },
          candidates = json.optJSONArray("candidates"),
          headlessCapture = null
        )
      } catch (_: Exception) {
        collapseCardToBubble()
      }
    }
  }

  fun dismissCardToBubble() {
    mainHandler.post {
      cancelParsingTimeout()
      collapseCardToBubble()
    }
  }

  // ---------------------------------------------------------------------------
  // Headless voice capture when the main app was swiped away from Recents
  // ---------------------------------------------------------------------------

  private data class HeadlessDraft(
    val id: String,
    val transcript: String,
    val tapMs: Long,
    val language: String
  )

  private fun handleHeadlessCapture(rawTranscript: String, tapMs: Long, language: String) {
    val cleaned = rawTranscript.trim()
    if (cleaned.length < 2 || cleaned.length > 300) {
      renderStructuredCard(
        mode = "reject",
        confirmationId = UUID.randomUUID().toString(),
        headline = "That doesn't look like a task",
        subtitle = "Try: \"Call the electrician tomorrow at 5\"",
        transcript = cleaned,
        badge = "",
        autoSaveMs = 4000L,
        taskId = null,
        candidates = null,
        headlessCapture = null
      )
      return
    }

    val titlePreview = HeadlessDueParser.cleanTitle(cleaned)
    val draft = HeadlessDraft(
      id = UUID.randomUUID().toString(),
      transcript = cleaned,
      tapMs = tapMs,
      language = language
    )

    renderStructuredCard(
      mode = "confirm",
      confirmationId = draft.id,
      headline = titlePreview,
      subtitle = "Quick capture · Details parsed when app opens",
      transcript = cleaned,
      badge = "",
      autoSaveMs = 3000L,
      taskId = null,
      candidates = null,
      headlessCapture = draft
    )
  }

  private fun commitHeadlessDraft(draft: HeadlessDraft) {
    BubbleOverlayState.enqueueHeadlessCapture(
      this,
      draft.id,
      draft.transcript,
      draft.tapMs,
      draft.language
    )
    val titleText = HeadlessDueParser.cleanTitle(draft.transcript)
    val dueMs = HeadlessDueParser.extractDueMillis(draft.transcript)
    val subtitleText = if (dueMs != null && dueMs > System.currentTimeMillis() + 5_000L) {
      val reminders = mutableListOf<TaskReminderScheduler.ScheduledReminder>()
      val preMs = dueMs - 15 * 60_000L
      if (preMs > System.currentTimeMillis() + 10_000L) {
        reminders.add(
          TaskReminderScheduler.ScheduledReminder(
            reminderId = "${draft.id}::upcoming",
            taskId = draft.id,
            kind = "upcoming",
            title = when (draft.language) {
              "hi-IN" -> "15 मि. में कार्य है"
              "mr-IN" -> "15 मि. मध्ये काम आहे"
              else -> "Due in 15 min"
            },
            body = titleText,
            triggerAtMs = preMs,
            channelId = TaskReminderScheduler.CHANNEL_UPCOMING,
            actionDoneLabel = tr("done"),
            actionSnooze15Label = "+15m",
            actionSnooze1hLabel = "+1h",
            dueTitle = when (draft.language) {
              "hi-IN" -> "कार्य का समय हो गया"
              "mr-IN" -> "कामाची वेळ झाली आहे"
              else -> "Task due now"
            }
          )
        )
      }
      reminders.add(
        TaskReminderScheduler.ScheduledReminder(
          reminderId = "${draft.id}::due",
          taskId = draft.id,
          kind = "due",
          title = when (draft.language) {
            "hi-IN" -> "कार्य का समय हो गया"
            "mr-IN" -> "कामाची वेळ झाली आहे"
            else -> "Task due now"
          },
          body = titleText,
          triggerAtMs = dueMs,
          channelId = TaskReminderScheduler.CHANNEL_DUE,
          actionDoneLabel = tr("done"),
          actionSnooze15Label = "+15m",
          actionSnooze1hLabel = "+1h",
          dueTitle = when (draft.language) {
            "hi-IN" -> "कार्य का समय हो गया"
            "mr-IN" -> "कामाची वेळ झाली आहे"
            else -> "Task due now"
          }
        )
      )
      TaskReminderScheduler.scheduleForTask(this, draft.id, reminders)
      "Saved · Reminder scheduled"
    } else {
      "Saved to inbox"
    }
    renderStructuredCard(
      mode = "saved",
      confirmationId = draft.id,
      headline = titleText,
      subtitle = subtitleText,
      transcript = "",
      badge = "",
      autoSaveMs = 5000L,
      taskId = null,
      candidates = null,
      headlessCapture = draft
    )
  }

  // ---------------------------------------------------------------------------
  // FLOATING BUBBLE VIEW (Hardware-inspired matte disc + vector mic + vermilion dot)
  // ---------------------------------------------------------------------------

  private inner class BubbleMicView(context: Context) : View(context) {
    private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.FILL
      color = COLOR_SURFACE
    }
    private val rimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = dpF(1.5f)
      color = COLOR_BORDER_STRONG
    }
    private val micPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = dpF(1.9f)
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
      color = COLOR_TEXT_PRIMARY
    }
    private val dotPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.FILL
      color = COLOR_ACCENT
    }
    private val capsuleRect = RectF()
    private val arcRect = RectF()

    override fun onDraw(canvas: Canvas) {
      super.onDraw(canvas)
      val cx = width / 2f
      val cy = height / 2f
      val radius = min(width, height) / 2f - dpF(2f)

      // Matte obsidian circle + crisp hairline rim
      canvas.drawCircle(cx, cy, radius, bgPaint)
      canvas.drawCircle(cx, cy, radius, rimPaint)

      // Vector microphone capsule
      val capHalfW = dpF(3.3f)
      val capTop = cy - dpF(8.5f)
      val capBottom = cy + dpF(1.5f)
      capsuleRect.set(cx - capHalfW, capTop, cx + capHalfW, capBottom)
      canvas.drawRoundRect(capsuleRect, capHalfW, capHalfW, micPaint)

      // U-cradle arc around capsule
      val arcHalfW = dpF(6.8f)
      arcRect.set(cx - arcHalfW, cy - dpF(5.5f), cx + arcHalfW, cy + dpF(5.2f))
      canvas.drawArc(arcRect, 0f, 180f, false, micPaint)

      // Vertical stem + subtle base
      val stemTop = cy + dpF(5.2f)
      val stemBottom = cy + dpF(8.8f)
      canvas.drawLine(cx, stemTop, cx, stemBottom, micPaint)
      canvas.drawLine(cx - dpF(3.5f), stemBottom, cx + dpF(3.5f), stemBottom, micPaint)

      // Tactile vermilion indicator dot (top-right)
      canvas.drawCircle(cx + dpF(11f), cy - dpF(11f), dpF(3.2f), dotPaint)
    }
  }

  private fun attachBubbleView() {
    if (bubbleView != null || !Settings.canDrawOverlays(this)) return

    val sizePx = dp(54)
    val screenWidth = resources.displayMetrics.widthPixels
    val screenHeight = resources.displayMetrics.heightPixels
    val edgeMargin = dp(10)

    val container = FrameLayout(this).apply {
      contentDescription = "Floating voice mic. Tap to speak a task, drag to reposition."
      elevation = dp(10).toFloat()
      clipChildren = false
      clipToPadding = false
    }

    container.addView(
      BubbleMicView(this),
      FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.MATCH_PARENT
      )
    )

    val snapRight = BubbleOverlayState.getSavedSnapRight(this)
    val initialX = if (snapRight) screenWidth - sizePx - edgeMargin else edgeMargin
    val defaultY = (screenHeight * 0.38f).toInt()
    val initialY = BubbleOverlayState.getSavedBubbleY(this, defaultY)
      .coerceIn(dp(64), max(dp(120), screenHeight - dp(180)))

    val params = WindowManager.LayoutParams(
      sizePx,
      sizePx,
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
      PixelFormat.TRANSLUCENT
    ).apply {
      gravity = Gravity.TOP or Gravity.START
      x = initialX
      y = initialY
    }

    val touchSlop = ViewConfiguration.get(this).scaledTouchSlop
    var downRawX = 0f
    var downRawY = 0f
    var startX = 0
    var startY = 0
    var moved = false

    container.setOnTouchListener { _, event ->
      when (event.action) {
        MotionEvent.ACTION_DOWN -> {
          downRawX = event.rawX
          downRawY = event.rawY
          startX = params.x
          startY = params.y
          moved = false
          container.scaleX = 0.93f
          container.scaleY = 0.93f
          true
        }

        MotionEvent.ACTION_MOVE -> {
          val dx = (event.rawX - downRawX).toInt()
          val dy = (event.rawY - downRawY).toInt()
          if (abs(dx) > touchSlop || abs(dy) > touchSlop) {
            moved = true
          }
          if (moved) {
            val maxX = resources.displayMetrics.widthPixels - sizePx
            val maxY = resources.displayMetrics.heightPixels - sizePx - dp(40)
            params.x = (startX + dx).coerceIn(0, maxX)
            params.y = (startY + dy).coerceIn(dp(40), max(dp(80), maxY))
            try {
              windowManager.updateViewLayout(container, params)
            } catch (_: Exception) {
            }
          }
          true
        }

        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
          container.scaleX = 1f
          container.scaleY = 1f
          if (!moved && event.action == MotionEvent.ACTION_UP) {
            onBubbleTapped()
          } else {
            snapBubbleToNearestEdge(container, params, sizePx, edgeMargin)
          }
          true
        }

        else -> false
      }
    }

    try {
      windowManager.addView(container, params)
      bubbleView = container
      bubbleParams = params
    } catch (e: Exception) {
      Log.w(TAG, "Failed to attach bubble view; retrying shortly", e)
      bubbleView = null
      bubbleParams = null
      mainHandler.postDelayed({
        if (bubbleView == null && cardView == null && BubbleOverlayState.isVisiblePref(this)) {
          try {
            windowManager.addView(container, params)
            bubbleView = container
            bubbleParams = params
          } catch (_: Exception) {
          }
        }
      }, 1200L)
    }
  }

  private fun snapBubbleToNearestEdge(
    view: View,
    params: WindowManager.LayoutParams,
    sizePx: Int,
    edgeMargin: Int
  ) {
    val screenWidth = resources.displayMetrics.widthPixels
    val center = params.x + sizePx / 2
    val snapRight = center >= screenWidth / 2
    val targetX = if (snapRight) screenWidth - sizePx - edgeMargin else edgeMargin

    BubbleOverlayState.saveBubblePosition(this, params.y, snapRight)

    ValueAnimator.ofInt(params.x, targetX).apply {
      duration = 200L
      interpolator = DecelerateInterpolator()
      addUpdateListener { anim ->
        params.x = anim.animatedValue as Int
        try {
          if (bubbleView != null) {
            windowManager.updateViewLayout(view, params)
          }
        } catch (_: Exception) {
        }
      }
      start()
    }
  }

  private fun removeBubbleView() {
    bubbleView?.let { v ->
      try {
        windowManager.removeView(v)
      } catch (_: Exception) {
      }
    }
    bubbleView = null
    bubbleParams = null
  }

  // ---------------------------------------------------------------------------
  // EXPANDED OVERLAY CARDS (Ink & Vermilion design)
  // ---------------------------------------------------------------------------

  private fun onBubbleTapped() {
    ensureMicForegroundType()
    currentTapTimestampMs = System.currentTimeMillis()
    BubbleOverlayState.emitBridgeEvent(this, "opened") {
      putExtra("timestampMs", currentTapTimestampMs)
    }
    removeBubbleView()
    showListeningCard()
    speechController.startListening(BubbleOverlayState.getLanguage(this))
  }

  private fun createCardShell(): LinearLayout {
    return LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(18), dp(16), dp(18), dp(16))
      elevation = dp(16).toFloat()
      background = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        cornerRadius = dp(16).toFloat()
        setColor(COLOR_SURFACE)
        setStroke(dp(1), COLOR_BORDER)
      }
    }
  }

  private fun mountCardView(view: View) {
    removeCardView()
    if (!Settings.canDrawOverlays(this)) return

    val screenWidth = resources.displayMetrics.widthPixels
    val cardWidth = min(screenWidth - dp(24), dp(384))

    val params = WindowManager.LayoutParams(
      cardWidth,
      WindowManager.LayoutParams.WRAP_CONTENT,
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
      WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
        WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH,
      PixelFormat.TRANSLUCENT
    ).apply {
      gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
      y = dp(68)
    }

    try {
      windowManager.addView(view, params)
      cardView = view
      cardParams = params
    } catch (_: Exception) {
      cardView = null
      cardParams = null
      attachBubbleView()
    }
  }

  private fun removeCardView() {
    cardView?.let { v ->
      try {
        windowManager.removeView(v)
      } catch (_: Exception) {
      }
    }
    cardView = null
    cardParams = null
    listeningTranscriptView = null
    listeningStatusView = null
    eqBars = emptyList()
  }

  private fun collapseCardToBubble() {
    cancelParsingTimeout()
    cancelAutoAction()
    waitingForJsParsing = false
    pendingFallbackTranscript = null
    speechController.cancel()
    removeCardView()
    if (BubbleOverlayState.isVisiblePref(this)) {
      attachBubbleView()
    }
  }

  private inner class OpenAppIconView(context: Context) : View(context) {
    private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = dpF(1.7f)
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
      color = COLOR_TEXT_PRIMARY
    }
    private val boxRect = RectF()

    override fun onDraw(canvas: Canvas) {
      super.onDraw(canvas)
      val cx = width / 2f
      val cy = height / 2f
      val half = dpF(6.5f)
      val left = cx - half
      val top = cy - half
      val right = cx + half
      val bottom = cy + half

      // Open rounded box (left, bottom, and partial top/right)
      canvas.drawLine(left + dpF(1.5f), top + dpF(1.5f), cx - dpF(0.5f), top + dpF(1.5f), strokePaint)
      canvas.drawLine(left + dpF(1.5f), top + dpF(1.5f), left + dpF(1.5f), bottom - dpF(1.5f), strokePaint)
      canvas.drawLine(left + dpF(1.5f), bottom - dpF(1.5f), right - dpF(1.5f), bottom - dpF(1.5f), strokePaint)
      canvas.drawLine(right - dpF(1.5f), bottom - dpF(1.5f), right - dpF(1.5f), cy + dpF(0.5f), strokePaint)

      // Diagonal arrow pointing north-east (open app)
      val tipX = right - dpF(0.8f)
      val tipY = top + dpF(0.8f)
      canvas.drawLine(cx - dpF(1.2f), cy + dpF(1.2f), tipX, tipY, strokePaint)
      canvas.drawLine(tipX - dpF(4.2f), tipY, tipX, tipY, strokePaint)
      canvas.drawLine(tipX, tipY, tipX, tipY + dpF(4.2f), strokePaint)
    }
  }

  private fun buildOpenAppNavButton(taskId: String? = null): FrameLayout {
    return FrameLayout(this).apply {
      contentDescription = tr("open_app")
      background = GradientDrawable().apply {
        cornerRadius = dp(9).toFloat()
        setColor(COLOR_ELEVATED)
        setStroke(dp(1), COLOR_BORDER)
      }
      addView(
        OpenAppIconView(this@BubbleOverlayService),
        FrameLayout.LayoutParams(
          FrameLayout.LayoutParams.MATCH_PARENT,
          FrameLayout.LayoutParams.MATCH_PARENT
        )
      )
      setOnClickListener {
        cancelParsingTimeout()
        cancelAutoAction()
        speechController.cancel()
        openMainApp(taskId)
        collapseCardToBubble()
      }
    }
  }

  private fun tr(key: String): String {
    val lang = BubbleOverlayState.getLanguage(this)
    return when (lang) {
      "hi-IN" -> when (key) {
        "starting_mic" -> "माइक शुरू हो रहा है…"
        "listening" -> "सुन रहा हूँ…"
        "example_hint" -> "उदा. \"कल शाम 5 बजे बिजली का बिल भरना है\""
        "cancel" -> "रद्द करें"
        "done" -> "हो गया"
        "adding_task" -> "कार्य जोड़ा जा रहा है…"
        "couldnt_hear" -> "आवाज़ साफ़ नहीं मिली"
        "close" -> "बंद करें"
        "settings" -> "सेटिंग्स"
        "open_app" -> "ऐप खोलें"
        "retry" -> "फिर कोशिश करें"
        "saving_task" -> "कार्य सेव हो रहा है…"
        "delete_task" -> "कार्य हटाएँ?"
        "which_task" -> "कौन सा कार्य?"
        "not_a_task" -> "यह कार्य नहीं लगा"
        "saved" -> "सेव हो गया"
        "notice" -> "सूचना"
        "edit" -> "बदलें"
        "save" -> "सेव करें"
        "delete" -> "हटाएँ"
        "undo" -> "वापस लें"
        "try_again" -> "फिर बोलें"
        "dismiss" -> "छोड़ें"
        else -> key
      }
      "mr-IN" -> when (key) {
        "starting_mic" -> "माइक सुरू होत आहे…"
        "listening" -> "ऐकत आहे…"
        "example_hint" -> "उदा. \"उद्या सकाळी 9 वाजता दूध आणायचे आहे\""
        "cancel" -> "रद्द करा"
        "done" -> "पूर्ण"
        "adding_task" -> "काम जोडत आहे…"
        "couldnt_hear" -> "आवाज नीट आला नाही"
        "close" -> "बंद करा"
        "settings" -> "सेटिंग्ज"
        "open_app" -> "अ‍ॅप उघडा"
        "retry" -> "पुन्हा प्रयत्न करा"
        "saving_task" -> "काम जतन होत आहे…"
        "delete_task" -> "काम काढायचे का?"
        "which_task" -> "कोणते काम?"
        "not_a_task" -> "हे काम वाटत नाही"
        "saved" -> "जतन झाले"
        "notice" -> "सूचना"
        "edit" -> "संपादित करा"
        "save" -> "जतन करा"
        "delete" -> "काढा"
        "undo" -> "मागे घ्या"
        "try_again" -> "पुन्हा बोला"
        "dismiss" -> "बंद करा"
        else -> key
      }
      else -> when (key) {
        "starting_mic" -> "Starting mic…"
        "listening" -> "Listening…"
        "example_hint" -> "e.g. \"Call the electrician tomorrow at 5\""
        "cancel" -> "Cancel"
        "done" -> "Done"
        "adding_task" -> "Adding task…"
        "couldnt_hear" -> "Couldn't hear that"
        "close" -> "Close"
        "settings" -> "Settings"
        "open_app" -> "Open app"
        "retry" -> "Retry"
        "saving_task" -> "Saving task…"
        "delete_task" -> "Delete task?"
        "which_task" -> "Which task?"
        "not_a_task" -> "Not a task"
        "saved" -> "Saved"
        "notice" -> "Notice"
        "edit" -> "Edit"
        "save" -> "Save"
        "delete" -> "Delete"
        "undo" -> "Undo"
        "try_again" -> "Try again"
        "dismiss" -> "Dismiss"
        else -> key
      }
    }
  }

  private fun showListeningCard() {
    cancelAutoAction()
    val card = createCardShell()
    val lang = BubbleOverlayState.getLanguage(this)

    val headerRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }

    val eqContainer = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(0, 0, dp(10), 0)
    }
    val bars = (0 until 4).map { idx ->
      View(this).apply {
        background = GradientDrawable().apply {
          cornerRadius = dp(2).toFloat()
          setColor(COLOR_ACCENT)
        }
        val lp = LinearLayout.LayoutParams(dp(3), dp(8 + idx * 3)).apply {
          marginEnd = dp(3)
        }
        eqContainer.addView(this, lp)
      }
    }
    eqBars = bars

    val statusText = TextView(this).apply {
      text = tr("starting_mic")
      setTextColor(COLOR_TEXT_PRIMARY)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
      typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
      layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
    }
    listeningStatusView = statusText

    val langLabel = TextView(this).apply {
      text = lang
      setTextColor(COLOR_TEXT_MUTED)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
      setPadding(0, 0, dp(10), 0)
    }

    val navBtn = buildOpenAppNavButton(null)

    headerRow.addView(eqContainer)
    headerRow.addView(statusText)
    headerRow.addView(langLabel)
    headerRow.addView(navBtn, LinearLayout.LayoutParams(dp(34), dp(34)))
    card.addView(headerRow)

    val transcriptView = TextView(this).apply {
      text = tr("example_hint")
      setTextColor(COLOR_TEXT_SECONDARY)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
      setLineSpacing(dpF(3f), 1f)
      setPadding(0, dp(12), 0, dp(16))
      minLines = 2
      maxLines = 4
      ellipsize = TextUtils.TruncateAt.END
    }
    listeningTranscriptView = transcriptView
    card.addView(transcriptView)

    val btnRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.END
    }

    val cancelBtn = buildOverlayButton(tr("cancel"), isPrimary = false) {
      collapseCardToBubble()
    }
    val doneBtn = buildOverlayButton(tr("done"), isPrimary = true) {
      speechController.stopAndFinalize()
    }

    btnRow.addView(cancelBtn, LinearLayout.LayoutParams(0, dp(46), 1f).apply { marginEnd = dp(8) })
    btnRow.addView(doneBtn, LinearLayout.LayoutParams(0, dp(46), 1f))
    card.addView(btnRow)

    mountCardView(card)
  }

  private fun animateEqualizer(rmsdB: Float) {
    if (eqBars.isEmpty()) return
    val normalized = ((rmsdB + 2f) / 12f).coerceIn(0.15f, 1.0f)
    val multipliers = listOf(0.6f, 1.0f, 0.85f, 0.55f)
    eqBars.forEachIndexed { i, bar ->
      val targetHeight = dp((6 + (18 * normalized * multipliers[i])).toInt())
      val lp = bar.layoutParams
      lp.height = targetHeight
      bar.layoutParams = lp
    }
  }

  private fun showParsingCard(transcript: String) {
    val card = createCardShell()

    val row = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }
    val spinner = ProgressBar(this).apply {
      isIndeterminate = true
      layoutParams = LinearLayout.LayoutParams(dp(18), dp(18)).apply { marginEnd = dp(10) }
    }
    val title = TextView(this).apply {
      text = tr("adding_task")
      setTextColor(COLOR_TEXT_PRIMARY)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
      typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
      layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
    }
    row.addView(spinner)
    row.addView(title)
    row.addView(buildOpenAppNavButton(null), LinearLayout.LayoutParams(dp(34), dp(34)))
    card.addView(row)

    val quoted = TextView(this).apply {
      text = "\"$transcript\""
      setTextColor(COLOR_TEXT_SECONDARY)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
      setPadding(0, dp(8), 0, dp(2))
    }
    card.addView(quoted)

    mountCardView(card)
  }

  private fun showErrorCard(code: String, userMessage: String) {
    cancelParsingTimeout()
    cancelAutoAction()
    val card = createCardShell()

    val headerRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }
    val header = TextView(this).apply {
      text = tr("couldnt_hear")
      setTextColor(COLOR_WARNING)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
      typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
      layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
    }
    headerRow.addView(header)
    headerRow.addView(buildOpenAppNavButton(null), LinearLayout.LayoutParams(dp(34), dp(34)))
    card.addView(headerRow)

    val msg = TextView(this).apply {
      text = userMessage
      setTextColor(COLOR_TEXT_PRIMARY)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
      setLineSpacing(dpF(3f), 1f)
      setPadding(0, dp(6), 0, dp(14))
    }
    card.addView(msg)

    val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
    val closeBtn = buildOverlayButton(tr("close"), isPrimary = false) {
      collapseCardToBubble()
    }
    row.addView(closeBtn, LinearLayout.LayoutParams(0, dp(46), 1f).apply { marginEnd = dp(8) })

    when {
      code == "permission_revoked" -> {
        val settingsBtn = buildOverlayButton(tr("settings"), isPrimary = true) {
          val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.parse("package:$packageName")
            flags = Intent.FLAG_ACTIVITY_NEW_TASK
          }
          startActivity(intent)
          collapseCardToBubble()
        }
        row.addView(settingsBtn, LinearLayout.LayoutParams(0, dp(46), 1f))
      }

      !micFgsActive || code == "parse_timeout" -> {
        val openBtn = buildOverlayButton(tr("open_app"), isPrimary = false) {
          openMainApp(null)
          collapseCardToBubble()
        }
        row.addView(openBtn, LinearLayout.LayoutParams(0, dp(46), 1f).apply { marginEnd = dp(8) })
        val retryBtn = buildOverlayButton(tr("retry"), isPrimary = true) {
          ensureMicForegroundType()
          currentTapTimestampMs = System.currentTimeMillis()
          showListeningCard()
          speechController.startListening(BubbleOverlayState.getLanguage(this))
        }
        row.addView(retryBtn, LinearLayout.LayoutParams(0, dp(46), 1f))
      }

      else -> {
        val retryBtn = buildOverlayButton(tr("retry"), isPrimary = true) {
          currentTapTimestampMs = System.currentTimeMillis()
          showListeningCard()
          speechController.startListening(BubbleOverlayState.getLanguage(this))
        }
        row.addView(retryBtn, LinearLayout.LayoutParams(0, dp(46), 1f))
      }
    }

    card.addView(row)
    mountCardView(card)
  }

  private fun emitAction(action: String, confirmationId: String, taskId: String?) {
    BubbleOverlayState.emitBridgeEvent(this, "action") {
      putExtra("action", action)
      putExtra("confirmationId", confirmationId)
      putExtra("taskId", taskId.orEmpty())
    }
  }

  private fun renderStructuredCard(
    mode: String,
    confirmationId: String,
    headline: String,
    subtitle: String,
    transcript: String,
    badge: String,
    autoSaveMs: Long,
    taskId: String?,
    candidates: JSONArray?,
    headlessCapture: HeadlessDraft?
  ) {
    cancelAutoAction()
    val card = createCardShell()

    val topRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }
    val modeLabel = when (mode) {
      "confirm" -> tr("saving_task")
      "confirm_delete" -> tr("delete_task")
      "clarify" -> tr("which_task")
      "reject" -> tr("not_a_task")
      "saved" -> tr("saved")
      else -> tr("notice")
    }
    val modeColor = when (mode) {
      "saved" -> COLOR_SUCCESS
      "confirm_delete", "reject" -> COLOR_DANGER
      "clarify" -> COLOR_WARNING
      else -> COLOR_TEXT_SECONDARY
    }

    val headerLabel = TextView(this).apply {
      text = modeLabel
      setTextColor(modeColor)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
      typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
      layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
    }
    topRow.addView(headerLabel)

    if (badge.isNotBlank()) {
      val badgeView = TextView(this).apply {
        text = badge
        setTextColor(COLOR_TEXT_MUTED)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        setPadding(0, 0, dp(10), 0)
      }
      topRow.addView(badgeView)
    }

    // Top-right navigation button to jump straight into Bubble AI
    topRow.addView(buildOpenAppNavButton(null), LinearLayout.LayoutParams(dp(34), dp(34)))
    card.addView(topRow)

    val headlineView = TextView(this).apply {
      text = headline
      setTextColor(COLOR_TEXT_PRIMARY)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
      typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
      setPadding(0, dp(6), 0, dp(2))
    }
    card.addView(headlineView)

    if (subtitle.isNotBlank()) {
      val subView = TextView(this).apply {
        text = subtitle
        setTextColor(COLOR_TEXT_SECONDARY)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
        setPadding(0, 0, 0, dp(6))
      }
      card.addView(subView)
    }

    if (transcript.isNotBlank() && mode != "saved") {
      val transcriptView = TextView(this).apply {
        text = "\"$transcript\""
        setTextColor(COLOR_TEXT_MUTED)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        setPadding(0, dp(2), 0, dp(10))
      }
      card.addView(transcriptView)
    }

    when (mode) {
      "confirm" -> {
        val progressBg = FrameLayout(this).apply {
          background = GradientDrawable().apply {
            cornerRadius = dp(2).toFloat()
            setColor(COLOR_ELEVATED)
          }
        }
        val progressFill = View(this).apply {
          background = GradientDrawable().apply {
            cornerRadius = dp(2).toFloat()
            setColor(COLOR_ACCENT)
          }
        }
        progressBg.addView(
          progressFill,
          FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, dp(2))
        )
        card.addView(
          progressBg,
          LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(2)).apply {
            bottomMargin = dp(12)
          }
        )

        val btnRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val undoBtn = buildOverlayButton(tr("cancel"), isPrimary = false) {
          cancelAutoAction()
          if (headlessCapture == null) emitAction("cancel", confirmationId, taskId)
          collapseCardToBubble()
        }
        val editBtn = buildOverlayButton(tr("edit"), isPrimary = false) {
          cancelAutoAction()
          if (headlessCapture != null) {
            openMainAppWithTranscript(headlessCapture.transcript, headlessCapture.tapMs)
          } else {
            emitAction("edit", confirmationId, taskId)
            openMainApp(taskId)
          }
          collapseCardToBubble()
        }
        val saveBtn = buildOverlayButton(tr("save"), isPrimary = true) {
          cancelAutoAction()
          if (headlessCapture != null) {
            commitHeadlessDraft(headlessCapture)
          } else {
            emitAction("save", confirmationId, taskId)
          }
        }

        btnRow.addView(undoBtn, LinearLayout.LayoutParams(0, dp(46), 1f).apply { marginEnd = dp(6) })
        btnRow.addView(editBtn, LinearLayout.LayoutParams(0, dp(46), 1f).apply { marginEnd = dp(6) })
        btnRow.addView(saveBtn, LinearLayout.LayoutParams(0, dp(46), 1f))
        card.addView(btnRow)

        val delay = if (autoSaveMs > 0) autoSaveMs else 3000L
        startProgressCountdown(progressBg, progressFill, delay) {
          if (headlessCapture != null) {
            commitHeadlessDraft(headlessCapture)
          } else {
            emitAction("save", confirmationId, taskId)
          }
        }
      }

      "confirm_delete" -> {
        val btnRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val cancelBtn = buildOverlayButton(tr("cancel"), isPrimary = false) {
          emitAction("cancel", confirmationId, taskId)
          collapseCardToBubble()
        }
        val deleteBtn = buildOverlayButton(tr("delete"), isPrimary = true, isDanger = true) {
          emitAction("confirm_delete", confirmationId, taskId)
        }
        btnRow.addView(cancelBtn, LinearLayout.LayoutParams(0, dp(46), 1f).apply { marginEnd = dp(8) })
        btnRow.addView(deleteBtn, LinearLayout.LayoutParams(0, dp(46), 1f))
        card.addView(btnRow)
      }

      "clarify" -> {
        if (candidates != null) {
          for (i in 0 until min(candidates.length(), 4)) {
            val item = candidates.optJSONObject(i) ?: continue
            val cid = item.optString("id")
            val ctitle = item.optString("title")
            val pickBtn = buildOverlayButton(ctitle, isPrimary = false) {
              emitAction("select_candidate", confirmationId, cid)
            }
            card.addView(
              pickBtn,
              LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(46)).apply {
                bottomMargin = dp(6)
              }
            )
          }
        }
        val cancelBtn = buildOverlayButton(tr("cancel"), isPrimary = false) {
          emitAction("cancel", confirmationId, null)
          collapseCardToBubble()
        }
        card.addView(cancelBtn, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(46)))
      }

      "saved" -> {
        val btnRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val undoBtn = buildOverlayButton(tr("undo"), isPrimary = false) {
          cancelAutoAction()
          if (headlessCapture != null) {
            BubbleOverlayState.removeHeadlessCapture(this, headlessCapture.id)
            TaskReminderScheduler.cancelForTask(this, headlessCapture.id)
          } else {
            emitAction("undo", confirmationId, taskId)
          }
          collapseCardToBubble()
        }
        btnRow.addView(undoBtn, LinearLayout.LayoutParams(0, dp(46), 1f).apply { marginEnd = dp(8) })

        if (!taskId.isNullOrBlank()) {
          val editBtn = buildOverlayButton(tr("edit"), isPrimary = true) {
            cancelAutoAction()
            emitAction("edit", confirmationId, taskId)
            openMainApp(taskId)
            collapseCardToBubble()
          }
          btnRow.addView(editBtn, LinearLayout.LayoutParams(0, dp(46), 1f))
        } else {
          val okBtn = buildOverlayButton(tr("done"), isPrimary = true) {
            collapseCardToBubble()
          }
          btnRow.addView(okBtn, LinearLayout.LayoutParams(0, dp(46), 1f))
        }
        card.addView(btnRow)

        val undoWindow = if (autoSaveMs > 0) autoSaveMs else 5000L
        scheduleAutoAction(undoWindow) {
          collapseCardToBubble()
        }
      }

      else -> {
        val btnRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val retryBtn = buildOverlayButton(tr("try_again"), isPrimary = true) {
          cancelAutoAction()
          currentTapTimestampMs = System.currentTimeMillis()
          showListeningCard()
          speechController.startListening(BubbleOverlayState.getLanguage(this))
        }
        val dismissBtn = buildOverlayButton(tr("dismiss"), isPrimary = false) {
          collapseCardToBubble()
        }
        btnRow.addView(dismissBtn, LinearLayout.LayoutParams(0, dp(46), 1f).apply { marginEnd = dp(8) })
        btnRow.addView(retryBtn, LinearLayout.LayoutParams(0, dp(46), 1f))
        card.addView(btnRow)

        scheduleAutoAction(4500L) {
          collapseCardToBubble()
        }
      }
    }

    mountCardView(card)
  }

  private fun buildOverlayButton(
    label: String,
    isPrimary: Boolean,
    isDanger: Boolean = false,
    onClick: () -> Unit
  ): TextView {
    val bgColor = when {
      isDanger -> COLOR_DANGER
      isPrimary -> COLOR_ACCENT
      else -> COLOR_ELEVATED
    }
    val fgColor = when {
      isPrimary && !isDanger -> COLOR_ON_ACCENT
      else -> COLOR_TEXT_PRIMARY
    }
    return TextView(this).apply {
      text = label
      contentDescription = label
      gravity = Gravity.CENTER
      maxLines = 1
      ellipsize = TextUtils.TruncateAt.END
      setTextColor(fgColor)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
      typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
      setPadding(dp(12), dp(8), dp(12), dp(8))
      background = GradientDrawable().apply {
        cornerRadius = dp(10).toFloat()
        setColor(bgColor)
        if (!isPrimary && !isDanger) {
          setStroke(dp(1), COLOR_BORDER)
        }
      }
      setOnClickListener { onClick() }
    }
  }

  private fun startProgressCountdown(
    track: View,
    fill: View,
    durationMs: Long,
    onFinish: () -> Unit
  ) {
    track.post {
      val fullWidth = max(track.width, dp(240))
      countdownAnimator = ValueAnimator.ofInt(fullWidth, 0).apply {
        duration = durationMs
        addUpdateListener { anim ->
          val lp = fill.layoutParams
          lp.width = anim.animatedValue as Int
          fill.layoutParams = lp
        }
        start()
      }
    }
    scheduleAutoAction(durationMs, onFinish)
  }

  private fun scheduleAutoAction(delayMs: Long, action: () -> Unit) {
    cancelAutoAction()
    val r = Runnable { action() }
    autoActionRunnable = r
    mainHandler.postDelayed(r, delayMs)
  }

  private fun cancelAutoAction() {
    autoActionRunnable?.let { mainHandler.removeCallbacks(it) }
    autoActionRunnable = null
    countdownAnimator?.cancel()
    countdownAnimator = null
  }

  private fun openMainApp(editTaskId: String?) {
    val uri = if (!editTaskId.isNullOrBlank()) {
      Uri.parse("bubbleai:///?editTaskId=${Uri.encode(editTaskId)}")
    } else {
      Uri.parse("bubbleai:///")
    }
    val intent = Intent(Intent.ACTION_VIEW, uri).apply {
      setPackage(packageName)
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
    }
    try {
      startActivity(intent)
    } catch (_: Exception) {
      packageManager.getLaunchIntentForPackage(packageName)?.let { fallback ->
        fallback.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        startActivity(fallback)
      }
    }
  }

  private fun openMainAppWithTranscript(transcript: String, tapMs: Long) {
    val uri = Uri.parse(
      "bubbleai:///?transcript=${Uri.encode(transcript)}&tapMs=$tapMs"
    )
    val intent = Intent(Intent.ACTION_VIEW, uri).apply {
      setPackage(packageName)
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
    }
    try {
      startActivity(intent)
    } catch (_: Exception) {
    }
  }

  private fun dp(value: Int): Int =
    TypedValue.applyDimension(
      TypedValue.COMPLEX_UNIT_DIP,
      value.toFloat(),
      resources.displayMetrics
    ).toInt()

  private fun dpF(value: Float): Float =
    TypedValue.applyDimension(
      TypedValue.COMPLEX_UNIT_DIP,
      value,
      resources.displayMetrics
    )
}
