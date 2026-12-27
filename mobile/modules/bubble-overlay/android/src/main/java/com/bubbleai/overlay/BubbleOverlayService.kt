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
import android.widget.ImageView
import android.widget.ScrollView
import android.view.animation.LinearInterpolator
import android.graphics.drawable.RippleDrawable
import android.content.res.ColorStateList
import android.widget.TextView
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Dedicated `:overlay` Foreground Service hosting the system-wide floating voice mic
 * and inline confirmation cards.
 *
 * Owns the voice flow, database transaction and alarms independently of MainActivity.
 */
class BubbleOverlayService : Service() {

  companion object {
    private const val TAG = "BubbleOverlay"

    const val ACTION_START = "com.bubbleai.overlay.ACTION_START"
    const val ACTION_REFRESH = "com.bubbleai.overlay.ACTION_REFRESH"
    const val ACTION_RESTART = "com.bubbleai.overlay.ACTION_RESTART"
    const val ACTION_SET_VISIBLE = "com.bubbleai.overlay.ACTION_SET_VISIBLE"
    const val ACTION_UPDATE_LANGUAGE = "com.bubbleai.overlay.ACTION_UPDATE_LANGUAGE"

    const val EXTRA_LANGUAGE = "extra_language"
    const val EXTRA_VISIBLE = "extra_visible"


  }

  private var paper = OverlayPaper(false)

  private lateinit var windowManager: WindowManager
  private lateinit var speechController: BubbleSpeechController
  private val basicVoice by lazy { DeviceVoice(this) }
  private var usingBasic=false
  private var captureOwner=""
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
  private var reminderCheckRunnable: Runnable? = null
  private var currentTapTimestampMs: Long = 0L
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
        TaskReminderScheduler.COMMAND_SYNC_REMINDERS -> {
          scheduleNextReminderCheck()
        }
      }
    }
  }

  private var screenReceiverRegistered = false
  private val screenStateReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      if(intent?.action==Intent.ACTION_SCREEN_OFF){if(cardView!=null)collapseCardToBubble();return}
      if (intent?.action == Intent.ACTION_SCREEN_ON || intent?.action == Intent.ACTION_USER_PRESENT) {
        mainHandler.post {
          if (!Settings.canDrawOverlays(this@BubbleOverlayService)) {
            stopSelf()
            return@post
          }
          ensureBubbleAttached()
          scheduleNextReminderCheck()
        }
      }
    }
  }

  private var previousCrashHandler: Thread.UncaughtExceptionHandler? = null
  private var overlayHandler: Thread.UncaughtExceptionHandler? = null

  override fun onCreate() {
    super.onCreate()
    Thread.getDefaultUncaughtExceptionHandler()?.let { previous ->
      previousCrashHandler = previous
      overlayHandler = Thread.UncaughtExceptionHandler { thread, error ->
        try { ReminderDiagnostics.record(applicationContext, "overlay_crash") }
        finally { previous.uncaughtException(thread, error) }
      }
      Thread.setDefaultUncaughtExceptionHandler(overlayHandler)
    }
    windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
    BubbleOverlayState.activeService = this
    BubbleOverlayState.isServiceRunning = true
    worker.execute { TaskReminderScheduler.rescheduleAllPending(applicationContext) }

    speechController = BubbleSpeechController(
      this,
      object : BubbleSpeechController.Callbacks {
        override fun onReady() {
          listeningStatusView?.text = tr("listening")
        }

        override fun onProcessing() {
          listeningStatusView?.text = tr("checking")
          listeningTranscriptView?.text = when (BubbleOverlayState.getLanguage(this@BubbleOverlayService)) {
            "mr-IN" -> "तुमचं म्हणणं समजून घेत आहे…"
            "hi-IN" -> "आपकी बात समझ रहा हूँ…"
            else -> "Transcribing your reminder…"
          }
          eqBars.forEach { it.animate().cancel(); it.scaleY = .18f }
          listeningStatusView?.let { label ->
            val row = label.parent as? LinearLayout ?: return@let
            row.findViewWithTag<View>("clip-limit")?.visibility = View.GONE
            row.addView(VoiceMark(this@BubbleOverlayService, paper, saved = false), 0,
              LinearLayout.LayoutParams(dp(32),dp(32)).apply { marginEnd = dp(8) })
          }
        }

        override fun onRmsChanged(rmsdB: Float) {
          animateEqualizer(rmsdB)
        }

        override fun onFinalTranscript(text: String, result: String) {
          if(captureOwner!=AssistantBridge.state(this@BubbleOverlayService).optString("owner")) {collapseCardToBubble();return}
          val reply=JSONObject(result)
          val tool=reply.optString("assistant")
          if(reply.optString("intent")=="assistant"&&tool in listOf("memory","move","follow","brief")){
            val owner=captureOwner
            val ticket=++generation
            worker.execute{
              val ok=runCatching{contentResolver.call(Uri.parse("content://"+packageName+".voiceidentity"),"handoff",owner,android.os.Bundle().apply{putString("text",text);putString("tool",tool)})}.isSuccess
              mainHandler.post{
                if(ticket==generation&&!destroyed&&unlocked()) {
                  if(ok)launchAssistant(tool+"&handoff=1") else showTools()
                }
              }
            }
            return
          }
          processVoice(text) { store.prepare(text,reply).copy(follow=reply.optBoolean("followUp")) }
        }

        override fun onError(code: String, userMessage: String) {
          if(code=="limit"){showTools(true);return}
          Log.w(TAG, "Speech error code=$code micFgsActive=$micFgsActive")
          BubbleOverlayState.emitBridgeEvent(this@BubbleOverlayService, "speech_error") {
            putExtra("code", code)
            putExtra("message", userMessage)
          }
          val message = if (!micFgsActive && code != "consent" && code != "permission_revoked" && code != "language_unavailable") {
            "$userMessage\n\nAndroid paused background mic access after a system restart — tap Open app once to restore it."
          } else {
            userMessage
          }
          showErrorCard(code, message)
        }
      },
      refreshTasks = { store.refresh(it) }
    )

    val filter = IntentFilter().apply {
      addAction(Intent.ACTION_SCREEN_ON)
      addAction(Intent.ACTION_SCREEN_OFF)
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
    if (!Settings.canDrawOverlays(this) || !BubbleOverlayState.isEnabled(this)) {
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

    BubbleOverlayState.isServiceRunning = true
    if (visible) ensureBubbleAttached() else {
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
    mainHandler.removeCallbacks(retryAttachment)
    super.onTaskRemoved(rootIntent)
    if (!BubbleOverlayState.isEnabled(this) || !Settings.canDrawOverlays(this)) return

    val visible = BubbleOverlayState.isVisiblePref(this)
    BubbleNotificationHelper.updateForegroundNotification(this, visible)
    if (visible) ensureBubbleAttached()
    BubbleOverlayState.scheduleServiceRestart(this, 650L)
  }

  override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
    super.onConfigurationChanged(newConfig)
    // Recalculate the edge and clamp the saved position to the new screen bounds.
    if (cardView == null) {
      removeBubbleView()
      mainHandler.removeCallbacks(retryAttachment)
      mainHandler.postDelayed(retryAttachment, 150L)
    }
  }

  override fun onDestroy() {
    if (overlayHandler != null && Thread.getDefaultUncaughtExceptionHandler() === overlayHandler) {
      Thread.setDefaultUncaughtExceptionHandler(previousCrashHandler)
    }
    generation++
    basicVoice.cancel()
    val shouldRecover = BubbleOverlayState.isEnabled(this) && Settings.canDrawOverlays(this)
    super.onDestroy()
    destroyed = true
    generation++
    mainHandler.removeCallbacksAndMessages(null)
    worker.shutdown()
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

  /**
   * Fires any due reminders immediately and arms an exact in-process timer for the next
   * upcoming reminder (capped at 30s intervals as a clock-drift safeguard). Because this runs
   * inside the active `:overlay` Foreground Service, notifications fire on time even on OEM
   * ROMs that restrict AlarmManager broadcasts after swiping the main app from Recents.
   */
  fun scheduleNextReminderCheck() {
    mainHandler.post {
      if (destroyed) return@post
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
        ensureBubbleAttached()
      } else {
        generation++
        cancelAutoAction()
        speechController.cancel()
        removeCardView()
        removeBubbleView()
      }
    }
  }

  private val store by lazy { OverlayTaskStore(applicationContext) }
  private val worker = Executors.newSingleThreadExecutor()
  private var generation = 0
  private var destroyed = false
  private var retryDelay = 1000L
  private val retryAttachment = Runnable { ensureBubbleAttached() }
  private val attachmentListener = object : View.OnAttachStateChangeListener {
    override fun onViewAttachedToWindow(v: View) { retryDelay = 1000L }
    override fun onViewDetachedFromWindow(v: View) {
      if (!destroyed && (v === bubbleView || v === cardView)) {
        mainHandler.removeCallbacks(retryAttachment)
        mainHandler.postDelayed(retryAttachment, 350L)
      }
    }
  }

  fun ensureBubbleAttached() {
    mainHandler.removeCallbacks(retryAttachment)
    if (destroyed || !BubbleOverlayState.isEnabled(this) || !BubbleOverlayState.isVisiblePref(this)
      || !Settings.canDrawOverlays(this)) return
    if (cardView?.isAttachedToWindow == true || bubbleView?.isAttachedToWindow == true) return
    if (cardView != null) {
      generation++
      cancelAutoAction()
      speechController.cancel()
      removeCardView()
    }
    if (bubbleView != null) removeBubbleView()
    attachBubbleView()
  }

  private fun processVoice(transcript: String, prepare: () -> OverlayTaskStore.Plan) {
    if (destroyed) return
    cancelAutoAction()
    val ticket = ++generation
    showParsingCard(transcript)
    worker.execute {
      val result = runCatching { prepare() }
      mainHandler.post {
        if (ticket != generation || destroyed || cardView == null) return@post
        val plan = result.getOrNull()
        if (plan == null || (!plan.basic && VoiceSettings.read(this) == null)) {
          showErrorCard("task", "Couldn’t confirm that task. Please try again.")
        } else renderStructuredCard(plan)
      }
    }
  }

  private fun commit(plan: OverlayTaskStore.Plan, undo: Boolean, expected: Int) {
    if (expected != generation || destroyed || cardView?.isAttachedToWindow != true) return
    cancelAutoAction()
    val ticket = ++generation
    val tapMs = currentTapTimestampMs
    showParsingCard(plan.transcript)
    worker.execute {
      val result = runCatching {
        check(plan.owner==null || plan.owner==AssistantBridge.state(this).optString("owner"))
        check(undo || (plan.basic || VoiceSettings.read(this) != null) && BubbleOverlayState.isEnabled(this))
        store.commit(plan, undo, tapMs)
      }
      mainHandler.post {
        if (ticket != generation || destroyed || cardView == null) return@post
        when {
          result.isFailure -> showErrorCard("save", if (undo) "Couldn’t undo. Check the task in Bubble."
            else "Couldn’t save. Check the task and try again.")
          undo -> {
            android.widget.Toast.makeText(this, result.getOrThrow().ifBlank { tr("undo") + " ✓" },
              android.widget.Toast.LENGTH_SHORT).show()
            collapseCardToBubble()
          }
          else -> renderStructuredCard(plan, true, result.getOrThrow())
        }
      }
    }
  }

  private inner class BubbleMicView(context: Context) : View(context) {
    private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.FILL
      color = paper.surface
    }
    private val rimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = dpF(1.5f)
      color = paper.text
    }
    private val micPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = dpF(1.9f)
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
      color = paper.text
    }
    private val base = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xff993015.toInt() }
    init {
      bgPaint.color = 0xffe64d1e.toInt()
      micPaint.color = 0xfffffaee.toInt()
      rimPaint.color = 0xfffff6e7.toInt()
    }
    private val capsuleRect = RectF()
    private val arcRect = RectF()

    override fun onDraw(canvas: Canvas) {
      super.onDraw(canvas)
      val cx = width / 2f
      val cy = height / 2f - dpF(1.5f)
      val radius = min(width, height) / 2f - dpF(3f)

      canvas.drawCircle(cx, cy + dpF(3f), radius, base)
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

    }
  }

  private fun attachBubbleView() {
    if (destroyed || cardView != null || bubbleView != null || !Settings.canDrawOverlays(this) ||
      !BubbleOverlayState.isVisiblePref(this) || !BubbleOverlayState.isEnabled(this)) return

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
          container.animate().scaleX(0.91f).scaleY(0.91f).setDuration(85L).start()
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
          container.animate().scaleX(1f).scaleY(1f).setDuration(160L).start()
          if (!moved && event.action == MotionEvent.ACTION_UP) {
            container.paperFeedback()
            onBubbleTapped(event.eventTime-event.downTime>=ViewConfiguration.getLongPressTimeout())
          } else {
            snapBubbleToNearestEdge(container, params, sizePx, edgeMargin)
          }
          true
        }

        else -> false
      }
    }

    try {
      container.addOnAttachStateChangeListener(attachmentListener)
      windowManager.addView(container, params)
      bubbleView = container
      bubbleParams = params
    } catch (e: Exception) {
      Log.w(TAG, "Failed to attach bubble view; retrying shortly", e)
      bubbleView = null
      bubbleParams = null
      mainHandler.removeCallbacks(retryAttachment)
      mainHandler.postDelayed(retryAttachment, retryDelay)
      retryDelay = min(retryDelay * 2, 30000L)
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
        v.animate().cancel()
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

  private fun onBubbleTapped(menu:Boolean=false) {
    if (cardView != null || destroyed || !unlocked()) return
    ensureMicForegroundType()
    currentTapTimestampMs = System.currentTimeMillis()
    BubbleOverlayState.emitBridgeEvent(this, "opened") {
      putExtra("timestampMs", currentTapTimestampMs)
    }
    removeBubbleView()
    captureOwner=AssistantBridge.state(this).optString("owner")
    if(menu||!AssistantBridge.ai(this)){showTools();return}
    usingBasic=false
    showListeningCard()
    if (cardView == null) return
    speechController.startListening(BubbleOverlayState.getLanguage(this))
  }

  private fun unlocked()=!getSystemService(android.app.KeyguardManager::class.java).isDeviceLocked
  private fun launchAssistant(tool:String){
    collapseCardToBubble()
    startActivity(Intent(Intent.ACTION_VIEW,Uri.parse("bubbleai:///?assistant="+tool))
      .setPackage(packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
  }

  private fun localOverview(tool:String,title:String) {
    if(!unlocked())return collapseCardToBubble()
    val ticket=++generation
    worker.execute {
      val rows=runCatching{store.overview()}.getOrDefault(emptyList())
      val state=AssistantBridge.state(this)
      val checks=state.optJSONArray("alerts")
      val ids=(0 until (checks?.length()?:0)).mapNotNull{checks?.optJSONObject(it)?.optString("task")}.toSet()
      val now=System.currentTimeMillis()
      fun due(item:android.content.ContentValues)=java.time.OffsetDateTime.parse(item.getAsString("due")).toInstant().toEpochMilli()
      val late=rows.filter{due(it)<now}
      val row=when(tool){
        "move"->late.firstOrNull{it.getAsString("priority")!="high" && it.getAsString("category")!="bills" &&
          it.getAsString("recurrence")=="none" && !Regex("deadline|final date|last date|अंतिम|मुदत|आखिरी",RegexOption.IGNORE_CASE).containsMatchIn(it.getAsString("title"))}
        "follow"->rows.firstOrNull{it.getAsString("id") in ids}?:late.firstOrNull()
        else->null
      }
      mainHandler.post {
        if(ticket!=generation||destroyed||!unlocked()||state.optString("owner")!=captureOwner)return@post
        val card=createCardShell()
        fun line(value:String,big:Boolean=false){
          card.addView(TextView(this).apply{
            typeface=if(big)heading else bodyFace
            textSize=if(big)22f else 15f
            text=value
            setTextColor(if(big)paper.text else paper.secondary)
            setPadding(0,dp(5),0,dp(10))
          })
        }
        fun button(label:String,main:Boolean=false,action:()->Unit){
          card.addView(buildOverlayButton(label,main,onClick=action),LinearLayout.LayoutParams(-1,dp(48)).apply{topMargin=dp(6)})
        }
        fun date(t:Long)=android.text.format.DateFormat.format("d MMM · h:mm a",t).toString()
        line(title,true)
        if(tool=="brief"){
          line("${rows.size} due by tonight · ${late.size} past their time")
          rows.take(3).forEach{line(it.getAsString("title")+"  ·  "+date(due(it)))}
        }else if(row!=null){
          val id=row.getAsString("id")
          val version=row.getAsString("updated_at")
          line(row.getAsString("title"),true)
          val next=now+3600000
          line(date(due(row))+(if(tool=="move")"  →  "+date(next) else ""))
          fun update(time:Long?){
            if(ticket!=generation||!unlocked())return
            val action=++generation
            worker.execute {
              val ok=runCatching{
                check(captureOwner==AssistantBridge.state(this).optString("owner")&&unlocked())
                store.applyNotification(id,time,version)
              }.isSuccess
              mainHandler.post {
                if(action!=generation||destroyed)return@post
                android.widget.Toast.makeText(this,if(ok)tr("saved") else tr("retry"),android.widget.Toast.LENGTH_SHORT).show()
                collapseCardToBubble()
              }
            }
          }
          if(tool=="follow")button("Mark done",true){update(null)}
          button(if(tool=="move")"Move by one hour" else "Snooze for an hour",tool=="move"){update(next)}
        }else line("Choose a task in Bubble to review.")
        button("Open in Bubble  ›",row==null){launchAssistant(tool)}
        button("‹  Voice options"){showTools()}
        mountCardView(card)
      }
    }
  }

  private fun showTools(exhausted:Boolean=false) {
    val state=AssistantBridge.state(this)
    val role=if(state.optString("role") in listOf("trial","premium")&&state.optLong("until")<=System.currentTimeMillis())"free" else state.optString("role","guest")
    val left=AssistantBridge.available(this,state)
    val card=createCardShell()
    val local=state.optString("language",BubbleOverlayState.getLanguage(this).take(2))
    fun tr3(en:String,hi:String,mr:String)=when(local){"mr"->mr;"hi"->hi;else->en}
    val label=tr3("Basic voice","बेसिक वॉइस","बेसिक व्हॉइस")
    card.addView(TextView(this).apply {
      typeface=heading;textSize=23f;setTextColor(paper.text)
      text=role.replaceFirstChar { it.uppercase() }+" · "+(if(left>0 && !exhausted) "$left AI" else label)
    })
    card.addView(TextView(this).apply {
      typeface=bodyFace;textSize=14f;setTextColor(paper.secondary);setPadding(0,dp(8),0,dp(12))
      text=(if(exhausted)"AI limit reached. " else "")+tr3("Your phone’s speech service may use the internet. Review the time before saving.",
        "फ़ोन की वॉइस सेवा इंटरनेट इस्तेमाल कर सकती है। समय जाँचें।","फोनची व्हॉइस सेवा इंटरनेट वापरू शकते. वेळ तपासा.")
    })
    fun choice(title:String,primary:Boolean=false,action:()->Unit){
      card.addView(buildOverlayButton(title,primary,onClick=action),LinearLayout.LayoutParams(-1,dp(48)).apply{bottomMargin=dp(7)})
    }
    if(left>0 && VoiceSettings.read(this)==null)choice(tr3("Set up AI voice","AI वॉइस सेट करें","AI व्हॉइस सुरू करा")){launchAssistant("privacy")}
    choice(label,true){
      usingBasic=true
      showListeningCard()
      listeningTranscriptView?.text=label
      listeningStatusView?.text=tr("listening")
      val ticket=++generation
      basicVoice.start(BubbleOverlayState.getLanguage(this)){ words->
        if(ticket==generation&&!destroyed){
          if(captureOwner!=AssistantBridge.state(this).optString("owner"))collapseCardToBubble()
          else if(words.isBlank())showErrorCard("no_speech",tr3("No words detected. Check your phone's speech settings.","आवाज़ नहीं मिली।","आवाज ऐकू आला नाही."))
          else processVoice(words){store.basic(words)}
        }
      }
    }
    choice(tr3("Type a task","काम लिखें","काम लिहा")){launchAssistant("basic")}
    listOf("follow" to tr3("Follow-ups","फ़ॉलो-अप","फॉलो-अप"),"memory" to tr3("Personal memory","निजी मेमोरी","वैयक्तिक मेमरी"),
      "import" to tr3("Shared items","साझा संदेश","शेअर केलेले संदेश"),"brief" to tr3("Morning briefing","सुबह का सारांश","सकाळचा आढावा"),
      "move" to tr3("Review times","समय जाँचें","वेळा तपासा"),"plan" to tr3("Plan & usage","प्लान और उपयोग","योजना आणि वापर")).forEach{(tool,name)->
      choice(name+"  ›"){if(tool in listOf("brief","follow","move"))localOverview(tool,name) else launchAssistant(tool)}
    }
    mountCardView(card)
  }

  private val heading by lazy { Typeface.createFromAsset(assets, "fonts/Gelasio.ttf") }
  private val labelFace by lazy { Typeface.createFromAsset(assets, "fonts/ManropeBold.ttf") }
  private val bodyFace by lazy { Typeface.createFromAsset(assets, "fonts/Manrope.ttf") }
  private val scarfIcon by lazy { resources.getIdentifier("ic_launcher_foreground", "mipmap", packageName) }

  private fun createCardShell(): LinearLayout {
    paper = OverlayPaper.current(this)
    return LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(20), dp(12), dp(20), dp(20))
      elevation = dp(16).toFloat()
      background = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        cornerRadius = dpF(28f)
        setColor(paper.surface)
        setStroke(dp(1), paper.border)
      }
      val branding = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
      if (scarfIcon != 0) branding.addView(ImageView(context).apply {
        setImageResource(scarfIcon)
      }, LinearLayout.LayoutParams(dp(44),dp(44)).apply { marginStart = -dp(11); marginEnd = -dp(5) })
      branding.addView(TextView(context).apply {
        text = "Bubble AI"
        typeface = labelFace
        textSize = 18f
        letterSpacing = -.04f
        setTextColor(paper.text)
      }, LinearLayout.LayoutParams(0, -2, 1f))
      branding.addView(TextView(context).apply {
        text = "×"
        textSize = 24f
        typeface = bodyFace
        gravity = Gravity.CENTER
        contentDescription = tr("close")
        setTextColor(paper.text)
        setOnClickListener { collapseCardToBubble() }
      }, LinearLayout.LayoutParams(dp(44), dp(44)))
      addView(branding, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(10) })
    }
  }

  private fun mountCardView(content: View) {
    val replacing = cardView != null
    val view = if (content is ScrollView) content else ScrollView(this).apply { addView(content) }
    view.isVerticalScrollBarEnabled = false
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
      gravity = Gravity.CENTER
      softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
    }

    try {
      view.addOnAttachStateChangeListener(attachmentListener)
      windowManager.addView(view, params)
      if (ValueAnimator.areAnimatorsEnabled()) {
        view.alpha = if (replacing) .85f else 0f
        view.translationY = dpF(if (replacing) 5f else 20f)
        view.animate().alpha(1f).translationY(0f).setInterpolator(DecelerateInterpolator())
          .setDuration(if (replacing) 150L else 250L).start()
      }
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
    generation++
    basicVoice.cancel()
    cancelAutoAction()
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
      color = paper.text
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
        cornerRadius = dp(20).toFloat()
        setColor(paper.raised)
        setStroke(dp(1), paper.border)
      }
      addView(
        OpenAppIconView(this@BubbleOverlayService),
        FrameLayout.LayoutParams(
          FrameLayout.LayoutParams.MATCH_PARENT,
          FrameLayout.LayoutParams.MATCH_PARENT
        )
      )
      setOnClickListener {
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
        "checking" -> "समझ रहे हैं…"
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
        "checking" -> "समजून घेत आहे…"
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
        "checking" -> "Processing…"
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
    val headerRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }

    val eqContainer = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER
      minimumHeight = dp(64)
    }
    val bars = (0 until 33).map { idx ->
      View(this).apply {
        background = GradientDrawable().apply {
          cornerRadius = dp(2).toFloat()
          setColor(if (idx in 14..18) paper.accent else paper.text)
        }
        val lp = LinearLayout.LayoutParams(dp(3), dp(32)).apply {
          marginEnd = dp(4)
        }
        scaleY = .18f + .1f * (idx % 4)
        eqContainer.addView(this, lp)
      }
    }

    val statusText = TextView(this).apply {
      text = tr("starting_mic")
      accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
      setTextColor(paper.text)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
      typeface = labelFace
      layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
    }

    val langLabel = TextView(this).apply {
      tag = "clip-limit"
      text = when (BubbleOverlayState.getLanguage(this@BubbleOverlayService)) {
        "hi-IN" -> "अधिकतम 20 सेकंड"
        "mr-IN" -> "कमाल 20 सेकंद"
        else -> "20 s max"
      }
      typeface = labelFace
      setTextColor(paper.muted)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
      setPadding(0, 0, dp(10), 0)
    }

    val navBtn = buildOpenAppNavButton(null)

    headerRow.addView(statusText)
    headerRow.addView(langLabel)
    headerRow.addView(navBtn, LinearLayout.LayoutParams(dp(44), dp(44)))
    card.addView(headerRow)

    val transcriptView = TextView(this).apply {
      text = if(usingBasic)tr("example_hint") else "AI · "+AssistantBridge.available(this@BubbleOverlayService)+"   —   "+tr("example_hint")
      typeface = heading
      setTextColor(paper.secondary)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 23f)
      setLineSpacing(dpF(3f), 1f)
      setPadding(0, dp(8), 0, 0)
      minLines = 2
      maxLines = 4
      ellipsize = TextUtils.TruncateAt.END
    }
    card.addView(transcriptView)
    card.addView(eqContainer)

    val btnRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.END
    }

    val cancelBtn = buildOverlayButton(tr("cancel"), isPrimary = false) {
      collapseCardToBubble()
    }
    val doneBtn = buildOverlayButton(tr("done"), isPrimary = true) {
      if(usingBasic)basicVoice.finish() else speechController.stopAndFinalize()
    }

    btnRow.addView(cancelBtn, LinearLayout.LayoutParams(0, dp(48), 1f).apply { marginEnd = dp(8) })
    btnRow.addView(doneBtn, LinearLayout.LayoutParams(0, dp(48), 1f))
    card.addView(btnRow)

    mountCardView(card)
    eqBars = bars
    listeningStatusView = statusText
    listeningTranscriptView = transcriptView
  }

  private fun animateEqualizer(rmsdB: Float) {
    if (eqBars.isEmpty()) return
    val normalized = ((rmsdB + 2f) / 12f).coerceIn(0.15f, 1.0f)
    eqBars.forEachIndexed { i, bar ->
      val taper = 1f - kotlin.math.abs(i - 16) / 20f
      val amplitude = .45f + (i * 7 % 11) * .08f
      val target = .12f + normalized * amplitude * taper
      if (ValueAnimator.areAnimatorsEnabled()) bar.animate().scaleY(target).setDuration(80L).start()
      else bar.scaleY = .4f
    }
  }

  private fun showParsingCard(transcript: String) {
    val card = createCardShell()

    val row = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }
    val spinner = VoiceMark(this, paper, saved = false).apply {
      layoutParams = LinearLayout.LayoutParams(dp(36), dp(36)).apply { marginEnd = dp(10) }
    }
    val title = TextView(this).apply {
      text = tr("adding_task")
      setTextColor(paper.text)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
      typeface = labelFace
      layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
    }
    row.addView(spinner)
    row.addView(title)
    row.addView(buildOpenAppNavButton(null), LinearLayout.LayoutParams(dp(44), dp(44)))
    card.addView(row)

    val quoted = TextView(this).apply {
      typeface = bodyFace
      text = "\"$transcript\""
      setTextColor(paper.secondary)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
      setPadding(0, dp(8), 0, dp(2))
    }
    card.addView(quoted)

    mountCardView(card)
  }

  private fun showErrorCard(code: String, userMessage: String) {
    cancelAutoAction()
    val card = createCardShell()

    val headerRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }
    val header = TextView(this).apply {
      text = if (code in listOf("no_speech", "unclear", "mic")) tr("couldnt_hear") else tr("notice")
      setTextColor(paper.text)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 21f)
      typeface = heading
      layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
    }
    headerRow.addView(header)
    headerRow.addView(buildOpenAppNavButton(null), LinearLayout.LayoutParams(dp(44), dp(44)))
    card.addView(headerRow)

    card.addView(android.widget.ImageView(this).apply {
      setImageResource(R.drawable.bubble_plane)
      if (ValueAnimator.areAnimatorsEnabled()) {
        translationY = dpF(8f)
        rotation = -7f
        animate().translationY(0f).rotation(0f).setDuration(330L).start()
      }
    }, LinearLayout.LayoutParams(-1, dp(96)))
    val msg = TextView(this).apply {
      typeface = bodyFace
      text = userMessage
      setTextColor(paper.text)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
      setLineSpacing(dpF(3f), 1f)
      setPadding(0, dp(6), 0, dp(14))
    }
    card.addView(msg)

    val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
    val closeBtn = buildOverlayButton(tr("close"), isPrimary = false) {
      collapseCardToBubble()
    }
    row.addView(closeBtn, LinearLayout.LayoutParams(0, dp(48), 1f).apply { marginEnd = dp(8) })

    when {
      code == "consent" -> {
        val open = buildOverlayButton(tr("open_app"), isPrimary = true) {
          openMainApp(null)
          collapseCardToBubble()
        }
        row.addView(open, LinearLayout.LayoutParams(0, dp(48), 1f))
      }

      code == "permission_revoked" -> {
        val settingsBtn = buildOverlayButton(tr("settings"), isPrimary = true) {
          val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.parse("package:$packageName")
            flags = Intent.FLAG_ACTIVITY_NEW_TASK
          }
          startActivity(intent)
          collapseCardToBubble()
        }
        row.addView(settingsBtn, LinearLayout.LayoutParams(0, dp(48), 1f))
      }

      !micFgsActive || code == "save" -> {
        val openBtn = buildOverlayButton(tr("open_app"), isPrimary = false) {
          openMainApp(null)
          collapseCardToBubble()
        }
        row.addView(openBtn, LinearLayout.LayoutParams(0, dp(48), 1f).apply { marginEnd = dp(8) })
        val retryBtn = buildOverlayButton(tr("retry"), isPrimary = true) {
          if(usingBasic||!AssistantBridge.ai(this)){showTools();return@buildOverlayButton}
          ensureMicForegroundType()
          currentTapTimestampMs = System.currentTimeMillis()
          showListeningCard()
          speechController.startListening(BubbleOverlayState.getLanguage(this))
        }
        row.addView(retryBtn, LinearLayout.LayoutParams(0, dp(48), 1f))
      }

      else -> {
        val retryBtn = buildOverlayButton(tr("retry"), isPrimary = true) {
          if(usingBasic||!AssistantBridge.ai(this)){showTools();return@buildOverlayButton}
          currentTapTimestampMs = System.currentTimeMillis()
          showListeningCard()
          speechController.startListening(BubbleOverlayState.getLanguage(this))
        }
        row.addView(retryBtn, LinearLayout.LayoutParams(0, dp(48), 1f))
      }
    }

    card.addView(row)
    mountCardView(card)
  }

  private fun renderStructuredCard(plan: OverlayTaskStore.Plan, saved: Boolean = false, subtitle: String = "") {
    cancelAutoAction()
    val ticket = generation
    val mode = when {
      saved -> "saved"
      plan.choices.isNotEmpty() -> "clarify"
      plan.intent == "delete_task" -> "confirm_delete"
      else -> "confirm"
    }
    val headline = plan.title
    val transcript = plan.transcript
    val badge = if (!saved && plan.delay > 0) "${plan.delay / 1000}s" else ""
    val autoSave = plan.delay > 0 && !saved
    val card = createCardShell()

    val topRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }
    val modeLabel = when (mode) {
      "confirm" -> if (plan.delay > 0) tr("saving_task") else when (BubbleOverlayState.getLanguage(this)) {
        "mr-IN" -> "जतन करण्यापूर्वी तपासा"
        "hi-IN" -> "सेव करने से पहले जाँचें"
        else -> "Check before saving"
      }
      "confirm_delete" -> tr("delete_task")
      "clarify" -> tr("which_task")
      "reject" -> tr("not_a_task")
      "saved" -> tr("saved")
      else -> tr("notice")
    }
    val modeColor = when (mode) {
      "saved" -> paper.success
      "confirm_delete", "reject" -> paper.danger
      "clarify" -> paper.accent
      else -> paper.secondary
    }

    if (saved) topRow.addView(VoiceMark(this, paper, saved = true),
      LinearLayout.LayoutParams(dp(36), dp(36)).apply { marginEnd = dp(10) })
    val headerLabel = TextView(this).apply {
      text = modeLabel
      setTextColor(modeColor)
      textSize = if (saved) 17f else 14f
      typeface = labelFace
      accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
      layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
    }
    topRow.addView(headerLabel)

    if (badge.isNotBlank()) {
      val badgeView = TextView(this).apply {
      typeface = bodyFace
        text = badge
        setTextColor(paper.muted)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        setPadding(0, 0, dp(10), 0)
      }
      topRow.addView(badgeView)
    }

    // Top-right navigation button to jump straight into Bubble AI
    topRow.addView(buildOpenAppNavButton(null), LinearLayout.LayoutParams(dp(44), dp(44)))
    card.addView(topRow)

    val headlineView = TextView(this).apply {
      text = headline
      setTextColor(paper.text)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 21f)
      typeface = heading
      setPadding(0, dp(6), 0, dp(12))
    }
    card.addView(headlineView)

    if (subtitle.isNotBlank()) {
      val subView = TextView(this).apply {
      typeface = bodyFace
        text = subtitle
        setTextColor(paper.secondary)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
        setPadding(0, 0, 0, dp(6))
      }
      card.addView(subView)
    }

    if (transcript.isNotBlank() && mode != "saved") {
      val transcriptView = TextView(this).apply {
      typeface = bodyFace
        text = "\"$transcript\""
        setTextColor(paper.muted)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        setPadding(0, dp(2), 0, dp(10))
      }
      card.addView(transcriptView)
    }

    val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
    fun button(label: String, primary: Boolean = false, danger: Boolean = false, action: () -> Unit) {
      row.addView(buildOverlayButton(tr(label), primary, danger) {
        if (ticket == generation) action()
      }, LinearLayout.LayoutParams(0, dp(48), 1f).apply { if (row.childCount > 0) marginStart = dp(6) })
    }
    if (!saved && plan.intent == "create_task") {
      val language = BubbleOverlayState.getLanguage(this)
      val modes = listOf("smart", "gentle", "standard", "important", "voice", "silent")
      val names = when (language) {
        "mr-IN" -> listOf("स्मार्ट", "सौम्य", "नेहमीची", "महत्त्वाची", "बोलून", "मूक")
        "hi-IN" -> listOf("स्मार्ट", "हल्की", "सामान्य", "ज़रूरी", "बोलकर", "मौन")
        else -> listOf("Smart", "Gentle", "Standard", "Important", "Voice", "Silent")
      }
      for (change in plan.changes) {
        val task = change.after ?: continue
        if (task.getAsString("due") == null) continue
        val mode = AlertProfile.resolve(task.getAsString("alert_mode"), plan.defaultMode,
          task.getAsString("priority"), task.getAsString("category"))
        val label = task.getAsString("title").take(23) + "  ·  " + names[modes.indexOf(mode)] + "  ▾"
        card.addView(buildOverlayButton(label, false) {
          if (ticket != generation) return@buildOverlayButton
          generation++
          cancelAutoAction()
          val picker = createCardShell()
          val paused = plan.copy(delay = 0)
          val notice = when (language) {
            "mr-IN" -> "बोलून निवडल्यास फोन लॉक असतानाही कामाचे नाव ऐकू येईल."
            "hi-IN" -> "बोलकर चुनने पर लॉक स्क्रीन पर भी काम का नाम सुनाई देगा।"
            else -> "Voice reads the task aloud, even when locked."
          }
          picker.addView(TextView(this).apply {
            typeface = bodyFace
            text = notice
            setTextColor(paper.secondary)
            setPadding(0, dp(6), 0, dp(12))
          })
          modes.forEachIndexed { i, option ->
            picker.addView(buildOverlayButton(names[i], option == mode) {
              task.put("alert_mode", option)
              renderStructuredCard(paused)
            }, LinearLayout.LayoutParams(-1, dp(48)).apply { bottomMargin = dp(6) })
          }
          picker.addView(buildOverlayButton(tr("cancel"), false) { renderStructuredCard(paused) })
          mountCardView(android.widget.ScrollView(this).apply { addView(picker) })
        }, LinearLayout.LayoutParams(-1, dp(44)).apply { bottomMargin = dp(8) })
      }
    }
    val track = FrameLayout(this).apply { setBackgroundColor(paper.raised) }
    val fill = View(this).apply { setBackgroundColor(paper.accent) }
    if (saved) {
      button("undo") { commit(plan, true, ticket) }
      val id = plan.changes.singleOrNull()?.takeIf { it.after != null }?.id
      if(id!=null&&plan.follow)card.addView(buildOverlayButton("Follow up  ›",false){launchAssistant("follow&target="+Uri.encode(id))})
      if (id != null) button("edit") { collapseCardToBubble(); openMainApp(id) }
      button("done", true) { collapseCardToBubble() }
    } else {
      button("cancel") { collapseCardToBubble() }
      if (plan.choices.isNotEmpty()) {
        for (choice in plan.choices) {
          val label = listOfNotNull(choice.getAsString("title"), choice.getAsString("due")).joinToString(" · ")
          card.addView(buildOverlayButton(label, false) {
            if (ticket == generation) processVoice(transcript) { store.reparse(transcript, currentTapTimestampMs, plan, choice) }
          }, LinearLayout.LayoutParams(-1, dp(48)).apply { bottomMargin = dp(6) })
        }
      } else {
        if (autoSave) {
          track.addView(fill, FrameLayout.LayoutParams(-1, dp(3)))
          card.addView(track, LinearLayout.LayoutParams(-1, dp(3)).apply { bottomMargin = dp(12) })
        }
        button("edit") { editTranscript(plan) }
        val delete = mode == "confirm_delete"
        button(if (delete) "delete" else "save", true, delete) { commit(plan, false, ticket) }
      }
    }
    card.addView(row)
    mountCardView(android.widget.ScrollView(this).apply { addView(card) })
    if (cardView == null) return
    if (saved) {
      card.post { if (card.isAttachedToWindow) card.paperFeedback(confirm = true) }
      scheduleAutoAction(5000L) { collapseCardToBubble() }
    }
    else if (autoSave) startProgressCountdown(track, fill, plan.delay) { commit(plan, false, ticket) }
  }

  private fun buildOverlayButton(
    label: String,
    isPrimary: Boolean,
    isDanger: Boolean = false,
    onClick: () -> Unit
  ): TextView {
    val bgColor = when {
      isDanger -> paper.danger
      isPrimary -> paper.text
      else -> paper.raised
    }
    val fgColor = when {
      isPrimary || isDanger -> paper.inverse
      else -> paper.text
    }
    return TextView(this).apply {
      text = label
      contentDescription = label
      gravity = Gravity.CENTER
      maxLines = 1
      ellipsize = TextUtils.TruncateAt.END
      setTextColor(fgColor)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
      typeface = labelFace
      setPadding(dp(6), dp(5), dp(6), dp(5))
      background = GradientDrawable().apply {
        cornerRadius = dp(25).toFloat()
        setColor(bgColor)
        if (!isPrimary && !isDanger) {
          setStroke(dp(1), paper.border)
        }
      }
      foreground = RippleDrawable(ColorStateList.valueOf((fgColor and 0x00ffffff) or 0x20000000), null,
        GradientDrawable().apply { cornerRadius = dpF(25f); setColor(Color.WHITE) })
      setOnClickListener {
        if (!isPrimary) it.paperFeedback()
        onClick()
      }
    }
  }

  private fun startProgressCountdown(
    track: View,
    fill: View,
    durationMs: Long,
    onFinish: () -> Unit
  ) {
    track.post {
      if (!track.isAttachedToWindow) return@post
      if (!ValueAnimator.areAnimatorsEnabled()) return@post
      fill.pivotX = 0f
      countdownAnimator = ValueAnimator.ofFloat(1f, 0f).apply {
        duration = durationMs
        interpolator = LinearInterpolator()
        addUpdateListener { fill.scaleX = it.animatedValue as Float }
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

  private fun editTranscript(plan: OverlayTaskStore.Plan) {
    generation++
    cancelAutoAction()
    val card = createCardShell()
    val input = android.widget.EditText(this).apply {
      typeface = bodyFace
      setText(plan.transcript)
      setSelection(text.length)
      setTextColor(paper.text)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
      filters = arrayOf(android.text.InputFilter.LengthFilter(300))
      setSingleLine(false)
      maxLines = 5
      importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
      imeOptions = android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING
    }
    card.addView(input)
    val row = LinearLayout(this)
    row.addView(buildOverlayButton(tr("cancel"), false) { collapseCardToBubble() },
      LinearLayout.LayoutParams(0, dp(48), 1f).apply { marginEnd = dp(8) })
    row.addView(buildOverlayButton(tr("done"), true) {
      val text = input.text.toString().trim()
      if (text == plan.transcript) renderStructuredCard(plan.copy(delay = 0))
      else if (text.isNotBlank()) processVoice(text) { if(plan.basic)store.basic(text) else store.reparse(text, currentTapTimestampMs) }
    }, LinearLayout.LayoutParams(0, dp(48), 1f))
    card.addView(row)
    mountCardView(card)
    input.requestFocus()
    input.post {
      if (input.isAttachedToWindow) getSystemService(android.view.inputmethod.InputMethodManager::class.java)
        .showSoftInput(input, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT)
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
