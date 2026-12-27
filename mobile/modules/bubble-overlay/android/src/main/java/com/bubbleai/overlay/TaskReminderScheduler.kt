package com.bubbleai.overlay

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import androidx.core.app.AlarmManagerCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.math.abs

/**
 * Native Android exact-alarm task reminder engine shared safely across the main process
 * (`com.bubbleai.app`) and the resilient `:overlay` process (`com.bubbleai.app:overlay`).
 *
 * Why native instead of relying solely on expo-notifications when the app is closed:
 * 1. Declares USE_EXACT_ALARM / SCHEDULE_EXACT_ALARM and schedules RTC_WAKEUP exact alarms
 *    (`setExactAndAllowWhileIdle`) so Android Doze mode does not defer reminders.
 * 2. Fires straight into `TaskReminderReceiver` in `:overlay` and calls
 *    `NotificationManagerCompat.notify(...)` SYNCHRONOUSLY inside `onReceive()` — no multi-hop
 *    broadcast chain, no unawaited coroutine race, and zero React Native boot required.
 * 3. Handles Mark Done / Snooze 15m / Snooze 1h actions right in `:overlay` even when the main
 *    app is completely closed, queuing the DB mutation for sync on next launch.
 */
object TaskReminderScheduler {
  private const val TAG = "BubbleReminders"
  private const val REMINDERS_FILE = "bubble_task_reminders.json"
  private const val PENDING_ACTIONS_FILE = "bubble_pending_notif_actions.json"

  const val CHANNEL_UPCOMING = "upcoming-alerts"
  const val CHANNEL_DUE = "task-reminders"
  const val COMMAND_SYNC_REMINDERS = "com.bubbleai.overlay.ACTION_SYNC_REMINDERS"
  private const val NOTIF_TAG = "bubble_task_reminder"
  private const val FIRED_FILE = "bubble_fired_reminders.json"

  private val ioLock = Any()

  // The main app and :overlay run in different JVMs and update the same alarm files.
  private inline fun <T> withStoreLock(context: Context, block: () -> T): T = synchronized(ioLock) {
    java.io.RandomAccessFile(File(context.filesDir, "bubble-reminders.lock"), "rw").use { file ->
      file.channel.lock().use { block() }
    }
  }

  data class ScheduledReminder(
    val reminderId: String,
    val taskId: String,
    val kind: String, // "upcoming" | "due" | "test"
    val title: String,
    val body: String,
    val triggerAtMs: Long,
    val channelId: String,
    val actionDoneLabel: String,
    val actionSnooze15Label: String,
    val actionSnooze1hLabel: String,
    val dueTitle: String,
    val dueAtMs: Long = 0L
  )

  private fun remindersFile(context: Context): File =
    File(context.applicationContext.filesDir, REMINDERS_FILE)

  private fun pendingActionsFile(context: Context): File =
    File(context.applicationContext.filesDir, PENDING_ACTIONS_FILE)

  private fun firedFile(context: Context): File =
    File(context.applicationContext.filesDir, FIRED_FILE)

  fun ensureReminderChannels(context: Context) {
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    val defaultSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
    val audioAttrs = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
      .build()

    val upcoming = NotificationChannel(
      CHANNEL_UPCOMING,
      "Upcoming Task Alerts",
      NotificationManager.IMPORTANCE_HIGH
    ).apply {
      description = "Early heads-up notifications before a task becomes due."
      enableLights(true)
      lightColor = Color.parseColor("#FF6440")
      enableVibration(true)
      vibrationPattern = longArrayOf(0L, 140L, 100L, 140L)
      setSound(defaultSound, audioAttrs)
      lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
    }

    val due = NotificationChannel(
      CHANNEL_DUE,
      "Task Reminders",
      NotificationManager.IMPORTANCE_HIGH
    ).apply {
      description = "Alerts when a scheduled task is due."
      enableLights(true)
      lightColor = Color.parseColor("#FF6440")
      enableVibration(true)
      vibrationPattern = longArrayOf(0L, 220L, 120L, 220L)
      setSound(defaultSound, audioAttrs)
      lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
    }

    nm.createNotificationChannel(upcoming)
    nm.createNotificationChannel(due)
  }

  fun canScheduleExactAlarms(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
    val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    return am.canScheduleExactAlarms()
  }

  fun openExactAlarmSettings(context: Context) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      try {
        val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).apply {
          data = Uri.parse("package:${context.packageName}")
          flags = Intent.FLAG_ACTIVITY_NEW_TASK
        }
        context.startActivity(intent)
        return
      } catch (_: Exception) {
      }
    }
    try {
      val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
        data = Uri.parse("package:${context.packageName}")
        flags = Intent.FLAG_ACTIVITY_NEW_TASK
      }
      context.startActivity(fallback)
    } catch (_: Exception) {
    }
  }

  /**
   * Replaces all scheduled alarms for [taskId] with the new list encoded in [remindersJson].
   */
  fun scheduleForTaskJson(context: Context, taskId: String, remindersJson: String) {
    val parsed = mutableListOf<ScheduledReminder>()
    try {
      val arr = JSONArray(remindersJson)
      for (i in 0 until arr.length()) {
        val obj = arr.optJSONObject(i) ?: continue
        val reminder = fromJson(obj) ?: continue
        if (reminder.triggerAtMs > System.currentTimeMillis() + 1_500L) {
          parsed.add(reminder)
        }
      }
    } catch (e: Exception) {
      ReminderDiagnostics.record(context, "reminder_failed")
      return
    }
    scheduleForTask(context, taskId, parsed)
  }

  private fun profile(context: Context, taskId: String) =
    runCatching { OverlayTaskStore(context).alertProfile(taskId) }
      .getOrElse { AlertProfile(mode = "silent", cards = false, progressive = false) }

  fun scheduleForTask(context: Context, taskId: String, newReminders: List<ScheduledReminder>,
                      snoozed: Boolean = false): Boolean {
    val due = newReminders.firstOrNull { it.kind == "due" }
    val planned = newReminders.map { it.copy(dueAtMs = due?.triggerAtMs ?: 0L) }.toMutableList()
    if (due != null) {
      val options = profile(context, taskId)
      val now = System.currentTimeMillis()
      for (offset in options.extraMinutes(snoozed)) {
        val at = due.triggerAtMs + offset * 60_000L
        if (at <= now + 10_000 || planned.any { it.triggerAtMs == at }) continue
        val (kind, label) = when (offset) {
          -5 -> "near" to options.tr("In 5 minutes", "5 मिनट में", "5 मिनिटांत")
          5 -> "repeat" to options.tr("5 minutes overdue", "5 मिनट देर", "5 मिनिटे उशीर")
          else -> "final" to options.tr("Final reminder", "आखिरी याद", "शेवटची आठवण")
        }
        planned.add(due.copy(reminderId = "$taskId::$kind::$at", triggerAtMs = at, kind = kind,
          dueAtMs = due.triggerAtMs, title = label))
      }
    }
    var armed = true
    ensureReminderChannels(context)
    withStoreLock(context) {
      val all = readAllLocked(context)
      // Cancel any existing alarms for this taskId first
      val existingForTask = all.filter { it.taskId == taskId }
      existingForTask.forEach { cancelAlarmPendingIntent(context, it.reminderId) }

      val remaining = all.filterNot { it.taskId == taskId }.toMutableList()
      val now = System.currentTimeMillis()
      for (item in planned) {
        if (item.triggerAtMs > now) {
          remaining.add(item)
          if (!registerAlarm(context, item)) armed = false
        } else armed = false
      }
      if (!writeAllLocked(context, remaining)) armed = false
    }
    notifyOverlayRemindersChanged(context)
    return armed
  }

  fun scheduleTestReminder(
    context: Context,
    title: String,
    body: String,
    delaySeconds: Int,
    actionDoneLabel: String,
    actionSnooze15Label: String,
    actionSnooze1hLabel: String,
    dueTitle: String
  ) {
    ensureReminderChannels(context)
    val clampedSec = delaySeconds.coerceIn(2, 60)
    val now = System.currentTimeMillis()
    val item = ScheduledReminder(
      reminderId = "bubble-test-alert-$now",
      taskId = "__test__",
      kind = "test",
      title = title,
      body = body,
      triggerAtMs = now + clampedSec * 1_000L,
      channelId = CHANNEL_UPCOMING,
      actionDoneLabel = actionDoneLabel,
      actionSnooze15Label = actionSnooze15Label,
      actionSnooze1hLabel = actionSnooze1hLabel,
      dueTitle = dueTitle
    )
    withStoreLock(context) {
      val all = readAllLocked(context)
      all.filter { it.taskId == "__test__" }.forEach { cancelAlarmPendingIntent(context, it.reminderId) }
      val remaining = all.filterNot { it.taskId == "__test__" }.toMutableList()
      remaining.add(item)
      writeAllLocked(context, remaining)
      registerAlarm(context, item)
    }
    notifyOverlayRemindersChanged(context)
  }

  fun cancelForTask(context: Context, taskId: String) {
    withStoreLock(context) {
      val all = readAllLocked(context)
      val toCancel = all.filter { it.taskId == taskId }
      toCancel.forEach { cancelAlarmPendingIntent(context, it.reminderId) }
      if (toCancel.isNotEmpty()) {
        writeAllLocked(context, all.filterNot { it.taskId == taskId })
      }
    }
    dismissNotificationForTask(context, taskId)
    notifyOverlayRemindersChanged(context)
  }

  fun cancelAll(context: Context) {
    withStoreLock(context) {
      val all = readAllLocked(context)
      all.forEach {
        cancelAlarmPendingIntent(context, it.reminderId)
        dismissNotificationForTask(context, it.taskId)
      }
      writeAllLocked(context, emptyList())
    }
    notifyOverlayRemindersChanged(context)
  }

  private fun notifyOverlayRemindersChanged(context: Context) {
    BubbleOverlayState.emitOverlayCommand(context, COMMAND_SYNC_REMINDERS)
  }

  /**
   * Restores all future alarms after reboot, app update, clock change, or exact-alarm permission change.
   * Also immediately delivers any alarm that became due within the last 10 minutes.
   */
  fun rescheduleAllPending(context: Context) {
    ensureReminderChannels(context)
    val dueNowToFire = mutableListOf<ScheduledReminder>()
    withStoreLock(context) {
      val all = readAllLocked(context)
      if (all.isEmpty()) return
      val now = System.currentTimeMillis()
      val keep = mutableListOf<ScheduledReminder>()
      for (item in all) {
        when {
          item.triggerAtMs > now + 1_000L -> {
            keep.add(item)
            registerAlarm(context, item)
          }
          now - item.triggerAtMs <= 10 * 60_000L -> {
            if (markFiredIfNewLocked(context, item.reminderId)) {
              dueNowToFire.add(item)
            }
          }
          else -> ReminderDiagnostics.record(context, "reminder_missed")
        }
      }
      writeAllLocked(context, keep)
    }
    deliverLatest(context, dueNowToFire)
  }

  /**
   * Called by the live `:overlay` foreground service timer to guarantee reminders fire on the
   * exact second even on OEM ROMs that suppress AlarmManager broadcasts after app swipe-kill.
   * Returns milliseconds until the next upcoming reminder, or null if none remain.
   */
  fun fireDueRemindersNowAndGetNextDelayMs(context: Context): Long? {
    val dueNow = mutableListOf<ScheduledReminder>()
    var nextTriggerMs: Long? = null

    withStoreLock(context) {
      val all = readAllLocked(context)
      if (all.isEmpty()) return null
      val now = System.currentTimeMillis()
      val keep = mutableListOf<ScheduledReminder>()
      for (item in all) {
        when {
          item.triggerAtMs <= now + 500L -> {
            cancelAlarmPendingIntent(context, item.reminderId)
            if (now - item.triggerAtMs > 10 * 60_000L) {
              ReminderDiagnostics.record(context, "reminder_missed")
            } else if (markFiredIfNewLocked(context, item.reminderId)) {
              dueNow.add(item)
            }
          }
          else -> {
            keep.add(item)
            if (nextTriggerMs == null || item.triggerAtMs < nextTriggerMs!!) {
              nextTriggerMs = item.triggerAtMs
            }
          }
        }
      }
      if (keep.size != all.size) {
        writeAllLocked(context, keep)
      }
    }

    deliverLatest(context, dueNow)
    return nextTriggerMs?.let { (it - System.currentTimeMillis()).coerceAtLeast(250L) }
  }

  /**
   * Atomically claims [reminderId] for firing so AlarmManager and `:overlay`'s in-process
   * timer can never display a duplicate notification for the same reminder.
   * Returns null if already fired/cancelled.
   */
  fun claimReminderForBroadcast(
    context: Context,
    reminderId: String
  ): ScheduledReminder? {
    withStoreLock(context) {
      if (reminderId.isNotBlank() && isAlreadyFiredLocked(context, reminderId)) {
        return null
      }
      val all = readAllLocked(context)
      val match = all.firstOrNull { it.reminderId == reminderId }
      if (match != null) {
        writeAllLocked(context, all.filterNot { it.reminderId == reminderId })
        markFiredIfNewLocked(context, reminderId)
        return match
      }
      // A cancelled or replaced alarm may already be in the broadcast queue.
      return null
    }
  }

  fun snoozeTaskFromNotification(
    context: Context,
    taskId: String,
    body: String,
    dueTitle: String,
    actionDoneLabel: String,
    actionSnooze15Label: String,
    actionSnooze1hLabel: String,
    minutes: Int
  ) {
    dismissNotificationForTask(context, taskId)
    if (taskId.isBlank() || taskId == "__test__") return

    val newDueMs = System.currentTimeMillis() + minutes * 60_000L
    if (runCatching { OverlayTaskStore(context).applyNotification(taskId, newDueMs) }.isSuccess) return
    // Old installations may still need the schema migration on first app open.
    val snoozedItem = ScheduledReminder(
      reminderId = "$taskId::due::$newDueMs",
      taskId = taskId,
      kind = "due",
      title = dueTitle.ifBlank { "Task due now" },
      body = body,
      triggerAtMs = newDueMs,
      channelId = CHANNEL_DUE,
      actionDoneLabel = actionDoneLabel.ifBlank { "Mark done" },
      actionSnooze15Label = actionSnooze15Label.ifBlank { "Snooze 15m" },
      actionSnooze1hLabel = actionSnooze1hLabel.ifBlank { "Snooze 1h" },
      dueTitle = dueTitle.ifBlank { "Task due now" }
    )
    scheduleForTask(context, taskId, listOf(snoozedItem), snoozed = true)
    enqueuePendingAction(context, "snooze", taskId, newDueMs)
    BubbleOverlayState.emitBridgeEvent(context, "notification_action") {
      putExtra("notifAction", "snooze")
      putExtra("taskId", taskId)
      putExtra("newDueMs", newDueMs)
    }
  }

  fun markDoneFromNotification(context: Context, taskId: String) {
    cancelForTask(context, taskId)
    if (taskId.isBlank() || taskId == "__test__") return

    if (runCatching { OverlayTaskStore(context).applyNotification(taskId, null) }.isSuccess) return
    enqueuePendingAction(context, "done", taskId, 0L)
    BubbleOverlayState.emitBridgeEvent(context, "notification_action") {
      putExtra("notifAction", "done")
      putExtra("taskId", taskId)
      putExtra("newDueMs", 0L)
    }
  }

  private fun deliverLatest(context: Context, items: List<ScheduledReminder>) {
    items.groupBy { it.taskId }.values.forEach { group ->
      postReminderNotification(context, group.maxBy { it.triggerAtMs })
    }
  }

  fun acknowledge(context: Context, taskId: String, dueAtMs: Long = 0) {
    withStoreLock(context) {
      val all = readAllLocked(context)
      val repeats = all.filter { it.taskId == taskId && it.kind in listOf("repeat", "final") &&
        (dueAtMs == 0L || it.dueAtMs == dueAtMs) }
      repeats.forEach { cancelAlarmPendingIntent(context, it.reminderId) }
      if (repeats.isNotEmpty()) writeAllLocked(context, all - repeats.toSet())
    }
    dismissNotificationForTask(context, taskId)
    notifyOverlayRemindersChanged(context)
  }

  internal fun postReminderNotification(context: Context, reminder: ScheduledReminder,
                               preview: Boolean = false, override: AlertProfile? = null) {
    ensureReminderChannels(context)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val granted = ContextCompat.checkSelfPermission(
        context,
        Manifest.permission.POST_NOTIFICATIONS
      ) == PackageManager.PERMISSION_GRANTED
      if (!granted) {
        ReminderDiagnostics.record(context, "reminder_blocked")
        return
      }
    }

    val notifId = notificationIdForTask(reminder.taskId)
    val prefs = override ?: profile(context, reminder.taskId)
    if (prefs.closed || (prefs.due != null && reminder.dueAtMs != 0L && prefs.due != reminder.dueAtMs)) return
    val early = reminder.kind == "upcoming" || reminder.kind == "near"
    if (early && reminder.dueAtMs in 1..System.currentTimeMillis()) return
    if (!prefs.escalates && reminder.kind in listOf("near", "repeat", "final")) return
    val channelId = ReminderAudio.channel(context, prefs, reminder.kind)
    val channel = context.getSystemService(NotificationManager::class.java).getNotificationChannel(channelId)
    if (channel == null || channel.importance == NotificationManager.IMPORTANCE_NONE ||
      !NotificationManagerCompat.from(context).areNotificationsEnabled()) {
      ReminderDiagnostics.record(context, "reminder_blocked")
      return
    }

    // Tap notification body -> open Bubble AI straight to this task (or main Tasks tab for test)
    val openUri = if (reminder.kind != "test" && reminder.taskId.isNotBlank() && reminder.taskId != "__test__") {
      Uri.parse("bubbleai:///?editTaskId=${Uri.encode(reminder.taskId)}")
    } else {
      Uri.parse("bubbleai:///")
    }
    val openIntent = Intent(Intent.ACTION_VIEW, openUri).apply {
      setPackage(context.packageName)
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
    }
    val contentPi = PendingIntent.getActivity(
      context,
      notifId,
      openIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val builder = NotificationCompat.Builder(context, channelId)
      .setSmallIcon(android.R.drawable.ic_popup_reminder)
      .setColor(Color.parseColor("#FF6440"))
      .setContentTitle(reminder.title)
      .setContentText(reminder.body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(reminder.body))
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setOnlyAlertOnce(false)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setAutoCancel(true)
      .setContentIntent(contentPi)

    if (!early) {
      builder.setDeleteIntent(buildActionPendingIntent(context,
        TaskReminderReceiver.ACTION_DISMISS, reminder, notifId + 4))
    }
    if (preview) builder.setTimeoutAfter(4500L)
    // Interactive actions directly handled by :overlay even when main app is closed
    if (reminder.kind != "test" && reminder.taskId.isNotBlank() && reminder.taskId != "__test__") {
      builder.addAction(
        0,
        reminder.actionDoneLabel.ifBlank { "Mark done" },
        buildActionPendingIntent(
          context,
          TaskReminderReceiver.ACTION_NOTIF_MARK_DONE,
          reminder,
          notifId + 1
        )
      )
      builder.addAction(
        0,
        reminder.actionSnooze15Label.ifBlank { "Snooze 15m" },
        buildActionPendingIntent(
          context,
          TaskReminderReceiver.ACTION_NOTIF_SNOOZE_15M,
          reminder,
          notifId + 2
        )
      )
      builder.addAction(
        0,
        reminder.actionSnooze1hLabel.ifBlank { "Snooze 1h" },
        buildActionPendingIntent(
          context,
          TaskReminderReceiver.ACTION_NOTIF_SNOOZE_1H,
          reminder,
          notifId + 3
        )
      )
    }

    try {
      NotificationManagerCompat.from(context).notify(NOTIF_TAG, notifId, builder.build())
      ReminderDiagnostics.record(context, "reminder_posted")
      if (System.currentTimeMillis() - reminder.triggerAtMs > 60_000L) ReminderDiagnostics.record(context, "reminder_late")
      if (!early) ReminderPresentation.show(context.applicationContext, reminder, prefs,
        canSpeak = channel.sound != null && channel.importance >= NotificationManager.IMPORTANCE_DEFAULT,
        preview = preview)
    } catch (e: SecurityException) {
      ReminderDiagnostics.record(context, "reminder_blocked")
    } catch (e: Exception) {
      ReminderDiagnostics.record(context, "reminder_failed")
    }
  }

  fun dismissNotificationForTask(context: Context, taskId: String) {
    try {
      ReminderPresentation.dismiss(context, taskId)
      NotificationManagerCompat.from(context).cancel(NOTIF_TAG, notificationIdForTask(taskId))
    } catch (_: Exception) {
    }
  }

  internal fun buildActionPendingIntent(
    context: Context,
    action: String,
    reminder: ScheduledReminder,
    reqCode: Int
  ): PendingIntent {
    val intent = Intent(context.applicationContext, TaskReminderReceiver::class.java).apply {
      this.action = action
      data = Uri.parse("bubbleai-notif-action://${Uri.encode(reminder.taskId)}/$action")
      putExtra(TaskReminderReceiver.EXTRA_DUE_AT, reminder.dueAtMs)
      putExtra(TaskReminderReceiver.EXTRA_TASK_ID, reminder.taskId)
      putExtra(TaskReminderReceiver.EXTRA_BODY, reminder.body)
      putExtra(TaskReminderReceiver.EXTRA_DUE_TITLE, reminder.dueTitle)
      putExtra(TaskReminderReceiver.EXTRA_DONE_LABEL, reminder.actionDoneLabel)
      putExtra(TaskReminderReceiver.EXTRA_SNOOZE_15_LABEL, reminder.actionSnooze15Label)
      putExtra(TaskReminderReceiver.EXTRA_SNOOZE_1H_LABEL, reminder.actionSnooze1hLabel)
    }
    return PendingIntent.getBroadcast(
      context.applicationContext,
      reqCode,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  private fun registerAlarm(context: Context, item: ScheduledReminder): Boolean {
    val appCtx = context.applicationContext
    val am = appCtx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val pi = buildFirePendingIntent(appCtx, item)

    try {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()) {
        // Use setAlarmClock() as primary alarm mechanism: it is explicitly exempt from Doze,
        // App Standby, Cached Apps Freezer, and Xiaomi/Samsung/Oppo/Vivo/OnePlus swipe-kill
        // background suppression, waking the app on the exact second even when closed.
        val openUri = if (item.taskId.isNotBlank() && item.taskId != "__test__") {
          Uri.parse("bubbleai:///?editTaskId=${Uri.encode(item.taskId)}")
        } else {
          Uri.parse("bubbleai:///")
        }
        val showIntent = Intent(Intent.ACTION_VIEW, openUri).apply {
          setPackage(appCtx.packageName)
          flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val showPi = PendingIntent.getActivity(
          appCtx,
          requestCodeForReminder(item.reminderId) + 1,
          showIntent,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        AlarmManagerCompat.setAlarmClock(am, item.triggerAtMs, showPi, pi)
      } else {
        AlarmManagerCompat.setAndAllowWhileIdle(
          am,
          AlarmManager.RTC_WAKEUP,
          item.triggerAtMs,
          pi
        )
        ReminderDiagnostics.record(context, "reminder_inexact")
      }
    } catch (e: SecurityException) {
      try {
        AlarmManagerCompat.setAndAllowWhileIdle(
          am,
          AlarmManager.RTC_WAKEUP,
          item.triggerAtMs,
          pi
        )
        ReminderDiagnostics.record(context, "reminder_inexact")
      } catch (_: Exception) {
        ReminderDiagnostics.record(context, "reminder_failed")
        return false
      }
    } catch (e: Exception) {
      ReminderDiagnostics.record(context, "reminder_failed")
      return false
    }
    ReminderDiagnostics.record(context, "reminder_scheduled")
    return true
  }

  private fun cancelAlarmPendingIntent(context: Context, reminderId: String) {
    try {
      val appCtx = context.applicationContext
      val intent = Intent(appCtx, TaskReminderReceiver::class.java).apply {
        action = TaskReminderReceiver.ACTION_FIRE_REMINDER
        data = Uri.parse("bubbleai-alarm://${Uri.encode(reminderId)}")
      }
      val pi = PendingIntent.getBroadcast(
        appCtx,
        requestCodeForReminder(reminderId),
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

  private fun buildFirePendingIntent(context: Context, item: ScheduledReminder): PendingIntent {
    val intent = Intent(context, TaskReminderReceiver::class.java).apply {
      action = TaskReminderReceiver.ACTION_FIRE_REMINDER
      data = Uri.parse("bubbleai-alarm://${Uri.encode(item.reminderId)}")
      // Include full payload in extras so firing works even if disk store had a transient read error
      putExtra(TaskReminderReceiver.EXTRA_REMINDER_ID, item.reminderId)
      putExtra(TaskReminderReceiver.EXTRA_TASK_ID, item.taskId)
      putExtra(TaskReminderReceiver.EXTRA_KIND, item.kind)
      putExtra(TaskReminderReceiver.EXTRA_TITLE, item.title)
      putExtra(TaskReminderReceiver.EXTRA_BODY, item.body)
      putExtra(TaskReminderReceiver.EXTRA_CHANNEL_ID, item.channelId)
      putExtra(TaskReminderReceiver.EXTRA_DUE_TITLE, item.dueTitle)
      putExtra(TaskReminderReceiver.EXTRA_DONE_LABEL, item.actionDoneLabel)
      putExtra(TaskReminderReceiver.EXTRA_SNOOZE_15_LABEL, item.actionSnooze15Label)
      putExtra(TaskReminderReceiver.EXTRA_SNOOZE_1H_LABEL, item.actionSnooze1hLabel)
    }
    return PendingIntent.getBroadcast(
      context,
      requestCodeForReminder(item.reminderId),
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  private fun requestCodeForReminder(reminderId: String): Int =
    50000 + (abs(reminderId.hashCode()) % 500000)

  private fun notificationIdForTask(taskId: String): Int =
    if (taskId == "__test__") 49999 else 60000 + (abs(taskId.hashCode()) % 400000)

  // ---------------------------------------------------------------------------
  // Pending notification action queue (:overlay -> main RN SQLite sync)
  // ---------------------------------------------------------------------------

  private fun enqueuePendingAction(
    context: Context,
    action: String,
    taskId: String,
    newDueMs: Long
  ) = withStoreLock(context) {
    try {
      val arr = readPendingActionsLocked(context)
      arr.put(
        JSONObject().apply {
          put("action", action)
          put("taskId", taskId)
          put("newDueMs", newDueMs)
          put("timestampMs", System.currentTimeMillis())
        }
      )
      writePendingActionsLocked(context, arr)
    } catch (_: Exception) {
    }
  }

  fun consumePendingActionsJson(context: Context): String = withStoreLock(context) {
    val arr = readPendingActionsLocked(context)
    if (arr.length() > 0) {
      writePendingActionsLocked(context, JSONArray())
    }
    arr.toString()
  }

  private fun readPendingActionsLocked(context: Context): JSONArray {
    val file = pendingActionsFile(context)
    if (!file.exists()) return JSONArray()
    return try {
      JSONArray(file.readText())
    } catch (_: Exception) {
      JSONArray()
    }
  }

  private fun writePendingActionsLocked(context: Context, arr: JSONArray) {
    try {
      val file = pendingActionsFile(context)
      val tmp = File(file.parentFile, "$PENDING_ACTIONS_FILE.tmp")
      tmp.writeText(arr.toString())
      if (!tmp.renameTo(file)) {
        file.writeText(arr.toString())
        tmp.delete()
      }
    } catch (_: Exception) {
    }
  }

  // ---------------------------------------------------------------------------
  // Fired reminder deduplication ring buffer (last 50 IDs)
  // ---------------------------------------------------------------------------

  private fun readFiredIdsLocked(context: Context): MutableList<String> {
    val file = firedFile(context)
    if (!file.exists()) return mutableListOf()
    return try {
      val arr = JSONArray(file.readText())
      val out = mutableListOf<String>()
      for (i in 0 until arr.length()) {
        val v = arr.optString(i)
        if (v.isNotBlank()) out.add(v)
      }
      out
    } catch (_: Exception) {
      mutableListOf()
    }
  }

  private fun isAlreadyFiredLocked(context: Context, reminderId: String): Boolean {
    return readFiredIdsLocked(context).contains(reminderId)
  }

  private fun markFiredIfNewLocked(context: Context, reminderId: String): Boolean {
    val ids = readFiredIdsLocked(context)
    if (ids.contains(reminderId)) return false
    ids.add(reminderId)
    val trimmed = if (ids.size > 50) ids.takeLast(50) else ids
    try {
      val file = firedFile(context)
      val tmp = File(file.parentFile, "$FIRED_FILE.tmp")
      val arr = JSONArray()
      trimmed.forEach { arr.put(it) }
      tmp.writeText(arr.toString())
      if (!tmp.renameTo(file)) {
        file.writeText(arr.toString())
        tmp.delete()
      }
    } catch (_: Exception) {
    }
    return true
  }

  // ---------------------------------------------------------------------------
  // Reminders persistence helpers
  // ---------------------------------------------------------------------------

  private fun readAllLocked(context: Context): List<ScheduledReminder> {
    val file = remindersFile(context)
    if (!file.exists()) return emptyList()
    return try {
      val arr = JSONArray(file.readText())
      val list = mutableListOf<ScheduledReminder>()
      for (i in 0 until arr.length()) {
        val item = arr.optJSONObject(i)?.let { fromJson(it) } ?: continue
        list.add(item)
      }
      list
    } catch (_: Exception) {
      emptyList()
    }
  }

  private fun writeAllLocked(context: Context, items: List<ScheduledReminder>): Boolean {
    try {
      val file = remindersFile(context)
      val tmp = File(file.parentFile, "$REMINDERS_FILE.tmp")
      val arr = JSONArray()
      items.forEach { arr.put(toJson(it)) }
      tmp.writeText(arr.toString())
      if (!tmp.renameTo(file)) {
        file.writeText(arr.toString())
        tmp.delete()
      }
      return true
    } catch (_: Exception) {
      return false
    }
  }

  private fun toJson(item: ScheduledReminder): JSONObject = JSONObject().apply {
    put("reminderId", item.reminderId)
    put("taskId", item.taskId)
    put("kind", item.kind)
    put("title", item.title)
    put("body", item.body)
    put("triggerAtMs", item.triggerAtMs)
    put("channelId", item.channelId)
    put("actionDoneLabel", item.actionDoneLabel)
    put("actionSnooze15Label", item.actionSnooze15Label)
    put("actionSnooze1hLabel", item.actionSnooze1hLabel)
    put("dueTitle", item.dueTitle)
    put("dueAtMs", item.dueAtMs)
  }

  private fun fromJson(obj: JSONObject): ScheduledReminder? {
    val reminderId = obj.optString("reminderId").trim()
    val taskId = obj.optString("taskId").trim()
    val triggerAtMs = obj.optLong("triggerAtMs", 0L)
    if (reminderId.isEmpty() || taskId.isEmpty() || triggerAtMs <= 0L) return null
    return ScheduledReminder(
      reminderId = reminderId,
      taskId = taskId,
      kind = obj.optString("kind", "due"),
      title = obj.optString("title", "Task due now"),
      body = obj.optString("body", ""),
      triggerAtMs = triggerAtMs,
      channelId = obj.optString("channelId", CHANNEL_DUE),
      actionDoneLabel = obj.optString("actionDoneLabel", "Mark done"),
      actionSnooze15Label = obj.optString("actionSnooze15Label", "Snooze 15m"),
      actionSnooze1hLabel = obj.optString("actionSnooze1hLabel", "Snooze 1h"),
      dueTitle = obj.optString("dueTitle", "Task due now"),
      dueAtMs = obj.optLong("dueAtMs", 0L)
    )
  }
}
