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

          "transcript" -> {
            // Only claim the transcript if React Native JS is actually live in this process;
            // otherwise leave RESULT_CANCELED so :overlay immediately runs headless capture.
            if (!appContext.hasActiveReactInstance) {
              return
            }
            val transcript = intent.getStringExtra("transcript").orEmpty()
            val tapMs = intent.getLongExtra("tapTimestampMs", System.currentTimeMillis())
            val language = intent.getStringExtra("language") ?: "en-IN"
            sendEvent(
              "onTranscriptReady",
              mapOf(
                "transcript" to transcript,
                "tapTimestampMs" to tapMs.toDouble(),
                "language" to language
              )
            )
            // Acknowledge so :overlay knows React Native is alive and handling this capture
            if (isOrderedBroadcast) resultCode = android.app.Activity.RESULT_OK
          }

          "action" -> {
            val action = intent.getStringExtra("action").orEmpty()
            val confirmationId = intent.getStringExtra("confirmationId").orEmpty()
            val taskId = intent.getStringExtra("taskId").orEmpty()
            sendEvent(
              "onOverlayAction",
              mapOf(
                "action" to action,
                "confirmationId" to confirmationId,
                "taskId" to taskId
              )
            )
            if (isOrderedBroadcast) resultCode = android.app.Activity.RESULT_OK
          }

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

    Events(
      "onBubbleOpened",
      "onTranscriptReady",
      "onOverlayAction",
      "onBubbleStateChanged",
      "onSpeechError",
      "onNotificationAction"
    )

    OnCreate {
      registerBridgeReceiver()
    }

    OnDestroy {
      unregisterBridgeReceiver()
    }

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

    AsyncFunction("showOverlayCard") { payloadJson: String ->
      BubbleOverlayState.emitOverlayCommand(
        reactContext,
        BubbleOverlayService.ACTION_SHOW_CARD
      ) {
        putExtra(BubbleOverlayService.EXTRA_CARD_JSON, payloadJson)
      }
    }

    AsyncFunction("dismissOverlayCard") {
      BubbleOverlayState.emitOverlayCommand(
        reactContext,
        BubbleOverlayService.ACTION_DISMISS_CARD
      )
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
