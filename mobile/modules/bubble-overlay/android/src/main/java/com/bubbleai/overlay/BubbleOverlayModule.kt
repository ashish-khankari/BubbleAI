package com.bubbleai.overlay

import android.app.Activity
import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Expo Native Module running in the main React Native process (`com.bubbleai.app`),
 * communicating across processes with `BubbleOverlayService` (`:overlay`) via
 * package-scoped Intents and a private BroadcastReceiver.
 */
class BubbleOverlayModule : Module() {

  private val reactContext: Context
    get() = appContext.reactContext
      ?: throw IllegalStateException("React context unavailable")

  private var voice: BubbleSpeechController? = null
  private var basic: DeviceVoice? = null
  private var reader: android.speech.tts.TextToSpeech? = null
  private val main = android.os.Handler(android.os.Looper.getMainLooper())

  private fun createVoiceController() = BubbleSpeechController(
    reactContext.applicationContext, object : BubbleSpeechController.Callbacks {
      override fun onReady() = sendEvent("onVoiceCapture", mapOf("type" to "ready"))
      override fun onProcessing() = sendEvent("onVoiceCapture", mapOf("type" to "processing"))
      override fun onRmsChanged(rmsdB: Float) = sendEvent("onVoiceCapture",
        mapOf("type" to "level", "value" to rmsdB.toDouble()))
      override fun onFinalTranscript(text: String, result: String) = sendEvent("onVoiceCapture",
        mapOf("type" to "result", "transcript" to text, "result" to result))
      override fun onError(code: String, userMessage: String) = sendEvent("onVoiceCapture",
        mapOf("type" to "error", "code" to code, "message" to userMessage))
    }
  )

  private var bridgeReceiver: BroadcastReceiver? = null
  private var receiverContext: Context? = null

  private fun registerBridgeReceiver() {
    val ctx = appContext.reactContext?.applicationContext ?: return
    unregisterBridgeReceiver()

    val receiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context?, intent: Intent?) {
        if (intent?.action != BubbleOverlayState.ACTION_BRIDGE_EVENT) return
        when (intent.getStringExtra(BubbleOverlayState.EXTRA_EVENT_TYPE)) {
          "opened" -> {
            val ts = intent.getLongExtra("timestampMs", System.currentTimeMillis())
            sendEvent("onBubbleOpened", mapOf("timestampMs" to ts.toDouble()))
            if (isOrderedBroadcast) resultCode = android.app.Activity.RESULT_OK
          }

          "tasks_changed" -> sendEvent("onOverlayTasksChanged",
            mapOf("recentTaskId" to intent.getStringExtra("recentTaskId").orEmpty()))

          "state" -> {
            val running = intent.getBooleanExtra("running", false)
            val visible = intent.getBooleanExtra("visible", true)
            sendEvent(
              "onBubbleStateChanged",
              mapOf("running" to running, "visible" to visible)
            )
            if (isOrderedBroadcast) resultCode = android.app.Activity.RESULT_OK
          }

          "speech_error" -> {
            val code = intent.getStringExtra("code").orEmpty()
            val message = intent.getStringExtra("message").orEmpty()
            sendEvent(
              "onSpeechError",
              mapOf("code" to code, "message" to message)
            )
            if (isOrderedBroadcast) resultCode = android.app.Activity.RESULT_OK
          }

          "notification_action" -> {
            val notifAction = intent.getStringExtra("notifAction").orEmpty()
            val taskId = intent.getStringExtra("taskId").orEmpty()
            val newDueMs = intent.getLongExtra("newDueMs", 0L)
            sendEvent(
              "onNotificationAction",
              mapOf(
                "action" to notifAction,
                "taskId" to taskId,
                "newDueMs" to newDueMs.toDouble()
              )
            )
            if (isOrderedBroadcast) resultCode = android.app.Activity.RESULT_OK
          }
        }
      }
    }

    ContextCompat.registerReceiver(
      ctx,
      receiver,
      IntentFilter(BubbleOverlayState.ACTION_BRIDGE_EVENT),
      ContextCompat.RECEIVER_NOT_EXPORTED
    )
    bridgeReceiver = receiver
    receiverContext = ctx
  }

  private fun unregisterBridgeReceiver() {
    val r = bridgeReceiver
    val ctx = receiverContext
    bridgeReceiver = null
    receiverContext = null
    if (r != null && ctx != null) {
      try {
        ctx.unregisterReceiver(r)
      } catch (_: Exception) {
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("BubbleOverlay")
    View(HarbourView::class) {
      Prop("scene") { view: HarbourView, scene: String -> view.scene = scene }
      Prop("running") { view: HarbourView, running: Boolean -> view.running = running }
    }

    Events(
      "onVoiceCapture",
      "onBubbleOpened",
      "onOverlayTasksChanged",
      "onBubbleStateChanged",
      "onSpeechError",
      "onNotificationAction"
    )

    OnCreate {
      registerBridgeReceiver()
    }

    // Restore before JS boot, permission checks and the reminder resync loop finish.
    OnActivityEntersBackground { AssistantReceiver.visible=false }
    OnActivityEntersForeground {
      AssistantReceiver.visible=true
      val ctx = appContext.reactContext
      if (ctx != null && BubbleOverlayState.isEnabled(ctx) &&
          BubbleOverlayState.isVisiblePref(ctx) && Settings.canDrawOverlays(ctx)) {
        runCatching {
          ContextCompat.startForegroundService(ctx, Intent(ctx, BubbleOverlayService::class.java).apply {
            action = BubbleOverlayService.ACTION_REFRESH
          })
        }
      }
    }

    OnDestroy {
      AssistantReceiver.visible=false
      main.post { basic?.cancel();reader?.shutdown() }
      voice?.cancel()
      unregisterBridgeReceiver()
    }

    AsyncFunction("reminderMetrics") { drain:Boolean, reset:Boolean -> ReminderDiagnostics.snapshot(reactContext,drain,reset) }
    AsyncFunction("profile") { json: String -> AssistantReceiver.sync(reactContext,json) }
    AsyncFunction("takeVoice") { tool:String ->
      val ctx=reactContext
      val state=AssistantBridge.state(ctx)
      val value=ctx.contentResolver.call(android.net.Uri.parse("content://"+ctx.packageName+".voiceidentity"),"take",state.optString("owner"),null)
      if(value?.getString("tool")==tool)value.getString("text") else null
    }
    AsyncFunction("takeShare") { AssistantBridge.take(reactContext) }
    AsyncFunction("dictate") { language:String, promise:expo.modules.kotlin.Promise ->
      val ctx=reactContext
      main.post {
        basic?.cancel()
        basic=DeviceVoice(ctx).also { recorder-> recorder.start(language){promise.resolve(it)} }
      }
      Unit
    }
    Function("stopDictation") { main.post { basic?.cancel() }; Unit }
    AsyncFunction("speakBrief") { text:String, locale:String, promise:expo.modules.kotlin.Promise ->
      val ctx=reactContext
      main.post {
        reader?.shutdown()
        if(text.isBlank()){reader=null;promise.resolve(false)}
        else {
          var engine: android.speech.tts.TextToSpeech?=null
          engine=android.speech.tts.TextToSpeech(ctx) { status ->
            val active=engine
            val ok=active!=null && reader===active && status==0 &&
              active.setLanguage(java.util.Locale.forLanguageTag(locale))>=0 &&
              active.speak(text,0,null,"briefing")==0
            promise.resolve(ok)
          }
          reader=engine
        }
      }
      Unit
    }
    Function("feedback") { confirm: Boolean ->
      appContext.currentActivity?.let { activity ->
        activity.runOnUiThread { activity.window.decorView.paperFeedback(confirm) }
      }
      Unit
    }
    AsyncFunction("setPaperTimes") { times: List<Double> ->
      OverlayPaper.save(reactContext, times)
    }
    AsyncFunction("voiceEnabled") { VoiceSettings.read(reactContext) != null }

    AsyncFunction("configureVoice") { json: String ->
      if (json.isEmpty()) voice?.cancel()
      VoiceSettings.configure(reactContext, json)
    }

    AsyncFunction("startVoice") { language: String ->
      voice?.cancel()
      voice = createVoiceController().also { it.startListening(language) }
    }

    AsyncFunction("finishVoice") { voice?.stopAndFinalize() }
    AsyncFunction("cancelVoice") { voice?.cancel() }

    AsyncFunction("hasOverlayPermission") {
      Settings.canDrawOverlays(reactContext)
    }

    AsyncFunction("openOverlayPermissionSettings") {
      try {
        val intent = Intent(
          Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
          Uri.parse("package:${reactContext.packageName}")
        ).apply {
          flags = Intent.FLAG_ACTIVITY_NEW_TASK
        }
        reactContext.startActivity(intent)
      } catch (_: Exception) {
        try {
          val fallback = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK
          }
          reactContext.startActivity(fallback)
        } catch (_: Exception) {
          val appInfo = Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:${reactContext.packageName}")
          ).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK
          }
          reactContext.startActivity(appInfo)
        }
      }
    }

    AsyncFunction("hasMicrophonePermission") {
      ContextCompat.checkSelfPermission(
        reactContext,
        Manifest.permission.RECORD_AUDIO
      ) == PackageManager.PERMISSION_GRANTED
    }

    AsyncFunction("hasNotificationPermission") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        ContextCompat.checkSelfPermission(
          reactContext,
          Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
      } else {
        NotificationManagerCompat.from(reactContext).areNotificationsEnabled()
      }
    }

    AsyncFunction("openAppSettings") {
      val intent = Intent(
        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
        Uri.parse("package:${reactContext.packageName}")
      ).apply {
        flags = Intent.FLAG_ACTIVITY_NEW_TASK
      }
      reactContext.startActivity(intent)
    }

    AsyncFunction("openNotificationSettings") {
      val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
        putExtra(Settings.EXTRA_APP_PACKAGE, reactContext.packageName)
        flags = Intent.FLAG_ACTIVITY_NEW_TASK
      }
      reactContext.startActivity(intent)
    }

    AsyncFunction("isIgnoringBatteryOptimizations") {
      OemBatterySettingsHelper.isIgnoringBatteryOptimizations(reactContext)
    }

    /**
     * Launches Android's direct one-tap "Allow app to always run in background?" system dialog
     * so the `:overlay` service stays unrestricted when the main app is swiped away.
     */
    AsyncFunction("requestIgnoreBatteryOptimizations") {
      if (OemBatterySettingsHelper.isIgnoringBatteryOptimizations(reactContext)) {
        return@AsyncFunction true
      }
      try {
        val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
          data = Uri.parse("package:${reactContext.packageName}")
          flags = Intent.FLAG_ACTIVITY_NEW_TASK
        }
        reactContext.startActivity(intent)
        true
      } catch (_: Exception) {
        OemBatterySettingsHelper.openBatterySettings(reactContext, null)
        false
      }
    }

    AsyncFunction("openBatteryOptimizationSettings") { brand: String? ->
      OemBatterySettingsHelper.openBatterySettings(reactContext, brand)
    }

    AsyncFunction("getDeviceManufacturer") {
      OemBatterySettingsHelper.getManufacturer()
    }

    AsyncFunction("startBubble") { language: String ->
      if (!Settings.canDrawOverlays(reactContext)) {
        return@AsyncFunction false
      }
      BubbleOverlayState.setLanguage(reactContext, language)
      BubbleOverlayState.setEnabled(reactContext, true)
      BubbleOverlayState.setVisiblePref(reactContext, true)

      val serviceIntent = Intent(reactContext, BubbleOverlayService::class.java).apply {
        action = BubbleOverlayService.ACTION_START
        putExtra(BubbleOverlayService.EXTRA_LANGUAGE, language)
      }
      ContextCompat.startForegroundService(reactContext, serviceIntent)
      true
    }

    AsyncFunction("refreshBubble") { language: String ->
      if (!Settings.canDrawOverlays(reactContext)) return@AsyncFunction false
      if (!BubbleOverlayState.isEnabled(reactContext)) return@AsyncFunction false
      val serviceIntent = Intent(reactContext, BubbleOverlayService::class.java).apply {
        action = BubbleOverlayService.ACTION_REFRESH
        putExtra(BubbleOverlayService.EXTRA_LANGUAGE, language)
      }
      try {
        ContextCompat.startForegroundService(reactContext, serviceIntent)
        true
      } catch (_: Exception) {
        false
      }
    }

    AsyncFunction("isBubbleEnabled") {
      BubbleOverlayState.isEnabled(reactContext)
    }

    AsyncFunction("stopBubble") {
      BubbleOverlayState.setEnabled(reactContext, false)
      BubbleOverlayState.setVisiblePref(reactContext, false)
      BubbleOverlayState.cancelServiceRestart(reactContext)
      reactContext.stopService(Intent(reactContext, BubbleOverlayService::class.java))
    }

    AsyncFunction("setBubbleVisible") { visible: Boolean ->
      BubbleOverlayState.setVisiblePref(reactContext, visible)
      BubbleOverlayState.emitOverlayCommand(
        reactContext,
        BubbleOverlayService.ACTION_SET_VISIBLE
      ) {
        putExtra(BubbleOverlayService.EXTRA_VISIBLE, visible)
      }
    }

    AsyncFunction("isBubbleRunning") {
      BubbleOverlayState.isOverlayServiceRunning(reactContext)
    }

    AsyncFunction("updateLanguage") { language: String ->
      BubbleOverlayState.setLanguage(reactContext, language)
      BubbleOverlayState.emitOverlayCommand(
        reactContext,
        BubbleOverlayService.ACTION_UPDATE_LANGUAGE
      ) {
        putExtra(BubbleOverlayService.EXTRA_LANGUAGE, language)
      }
    }

    AsyncFunction("updateBiasingHints") { hints: List<String> ->
      BubbleOverlayState.setHintPhrases(reactContext, hints)
    }

    AsyncFunction("consumePendingCaptures") {
      BubbleOverlayState.consumeHeadlessCapturesJson(reactContext)
    }

    AsyncFunction("showRejectionNotification") { message: String ->
      BubbleNotificationHelper.showRejectionNotification(reactContext, message)
    }

    AsyncFunction("canScheduleExactAlarms") {
      TaskReminderScheduler.canScheduleExactAlarms(reactContext)
    }

    AsyncFunction("openExactAlarmSettings") {
      TaskReminderScheduler.openExactAlarmSettings(reactContext)
    }

    AsyncFunction("alertDiagnostics") { promise: expo.modules.kotlin.Promise ->
      ReminderAudio.diagnostics(reactContext) { promise.resolve(it) }
    }
    AsyncFunction("previewAlert") { tone: String, mode: String ->
      ReminderAudio.preview(reactContext, tone, mode)
    }
    AsyncFunction("openAlertSettings") { tone: String, mode: String ->
      ReminderAudio.openSettings(reactContext, tone, mode)
    }
    AsyncFunction("acknowledgeReminder") { taskId: String ->
      TaskReminderScheduler.acknowledge(reactContext, taskId)
    }

    AsyncFunction("scheduleTaskReminders") { taskId: String, remindersJson: String ->
      TaskReminderScheduler.scheduleForTaskJson(reactContext, taskId, remindersJson)
    }

    AsyncFunction("cancelTaskReminders") { taskId: String ->
      TaskReminderScheduler.cancelForTask(reactContext, taskId)
    }

    AsyncFunction("cancelAllTaskReminders") {
      TaskReminderScheduler.cancelAll(reactContext)
    }

    AsyncFunction("scheduleTestReminder") {
      title: String,
      body: String,
      delaySeconds: Int,
      doneLabel: String,
      snooze15Label: String,
      snooze1hLabel: String,
      dueTitle: String ->
      TaskReminderScheduler.scheduleTestReminder(
        context = reactContext,
        title = title,
        body = body,
        delaySeconds = delaySeconds,
        actionDoneLabel = doneLabel,
        actionSnooze15Label = snooze15Label,
        actionSnooze1hLabel = snooze1hLabel,
        dueTitle = dueTitle
      )
    }

    AsyncFunction("consumePendingNotificationActions") {
      TaskReminderScheduler.consumePendingActionsJson(reactContext)
    }
  }
}
