package com.bubbleai.overlay

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.PowerManager

/**
 * Runs in `:overlay` to deliver exact-alarm task reminders and process interactive
 * notification buttons (`Mark done`, `Snooze 15m`, `Snooze 1h`) synchronously —
 * guaranteed to notify even when the main React Native app is completely swiped closed.
 */
class TaskReminderReceiver : BroadcastReceiver() {
  companion object {
    const val ACTION_FIRE_REMINDER = "com.bubbleai.overlay.ACTION_FIRE_REMINDER"
    const val ACTION_NOTIF_MARK_DONE = "com.bubbleai.overlay.ACTION_NOTIF_MARK_DONE"
    const val ACTION_NOTIF_SNOOZE_15M = "com.bubbleai.overlay.ACTION_NOTIF_SNOOZE_15M"
    const val ACTION_NOTIF_SNOOZE_1H = "com.bubbleai.overlay.ACTION_NOTIF_SNOOZE_1H"

    const val EXTRA_REMINDER_ID = "extra_reminder_id"
    const val EXTRA_TASK_ID = "extra_task_id"
    const val EXTRA_KIND = "extra_kind"
    const val EXTRA_TITLE = "extra_title"
    const val EXTRA_BODY = "extra_body"
    const val EXTRA_CHANNEL_ID = "extra_channel_id"
    const val EXTRA_DUE_TITLE = "extra_due_title"
    const val EXTRA_DONE_LABEL = "extra_done_label"
    const val EXTRA_SNOOZE_15_LABEL = "extra_snooze_15_label"
    const val EXTRA_SNOOZE_1H_LABEL = "extra_snooze_1h_label"
  }

  override fun onReceive(context: Context, intent: Intent?) {
    val action = intent?.action ?: return

    // Hold a brief partial wake lock so sleeping devices never suspend mid-notification
    val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
    val wakeLock = try {
      pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BubbleAI:TaskReminderWake")?.apply {
        setReferenceCounted(false)
        acquire(4_000L)
      }
    } catch (_: Exception) {
      null
    }

    try {
      when (action) {
        ACTION_FIRE_REMINDER -> {
          val reminderId = intent.getStringExtra(EXTRA_REMINDER_ID).orEmpty()
          val fallback = TaskReminderScheduler.ScheduledReminder(
            reminderId = reminderId.ifBlank { "fallback" },
            taskId = intent.getStringExtra(EXTRA_TASK_ID).orEmpty(),
            kind = intent.getStringExtra(EXTRA_KIND) ?: "due",
            title = intent.getStringExtra(EXTRA_TITLE) ?: "Task due now",
            body = intent.getStringExtra(EXTRA_BODY).orEmpty(),
            triggerAtMs = System.currentTimeMillis(),
            channelId = intent.getStringExtra(EXTRA_CHANNEL_ID) ?: TaskReminderScheduler.CHANNEL_DUE,
            actionDoneLabel = intent.getStringExtra(EXTRA_DONE_LABEL) ?: "Mark done",
            actionSnooze15Label = intent.getStringExtra(EXTRA_SNOOZE_15_LABEL) ?: "Snooze 15m",
            actionSnooze1hLabel = intent.getStringExtra(EXTRA_SNOOZE_1H_LABEL) ?: "Snooze 1h",
            dueTitle = intent.getStringExtra(EXTRA_DUE_TITLE) ?: "Task due now"
          )
          val claimed = TaskReminderScheduler.claimReminderForBroadcast(
            context = context,
            reminderId = reminderId,
            fallback = fallback
          )
          if (claimed != null && (claimed.body.isNotBlank() || claimed.title.isNotBlank())) {
            TaskReminderScheduler.postReminderNotification(context, claimed)
          }
          // If the floating mic service is alive in :overlay, refresh its next-alarm timer too
          BubbleOverlayState.activeService?.scheduleNextReminderCheck()
        }

        ACTION_NOTIF_MARK_DONE -> {
          val taskId = intent.getStringExtra(EXTRA_TASK_ID).orEmpty()
          if (taskId.isNotBlank()) {
            TaskReminderScheduler.markDoneFromNotification(context, taskId)
          }
        }

        ACTION_NOTIF_SNOOZE_15M -> {
          val taskId = intent.getStringExtra(EXTRA_TASK_ID).orEmpty()
          if (taskId.isNotBlank()) {
            TaskReminderScheduler.snoozeTaskFromNotification(
              context = context,
              taskId = taskId,
              body = intent.getStringExtra(EXTRA_BODY).orEmpty(),
              dueTitle = intent.getStringExtra(EXTRA_DUE_TITLE) ?: "Task due now",
              actionDoneLabel = intent.getStringExtra(EXTRA_DONE_LABEL) ?: "Mark done",
              actionSnooze15Label = intent.getStringExtra(EXTRA_SNOOZE_15_LABEL) ?: "Snooze 15m",
              actionSnooze1hLabel = intent.getStringExtra(EXTRA_SNOOZE_1H_LABEL) ?: "Snooze 1h",
              minutes = 15
            )
          }
        }

        ACTION_NOTIF_SNOOZE_1H -> {
          val taskId = intent.getStringExtra(EXTRA_TASK_ID).orEmpty()
          if (taskId.isNotBlank()) {
            TaskReminderScheduler.snoozeTaskFromNotification(
              context = context,
              taskId = taskId,
              body = intent.getStringExtra(EXTRA_BODY).orEmpty(),
              dueTitle = intent.getStringExtra(EXTRA_DUE_TITLE) ?: "Task due now",
              actionDoneLabel = intent.getStringExtra(EXTRA_DONE_LABEL) ?: "Mark done",
              actionSnooze15Label = intent.getStringExtra(EXTRA_SNOOZE_15_LABEL) ?: "Snooze 15m",
              actionSnooze1hLabel = intent.getStringExtra(EXTRA_SNOOZE_1H_LABEL) ?: "Snooze 1h",
              minutes = 60
            )
          }
        }
      }
    } finally {
      try {
        if (wakeLock?.isHeld == true) wakeLock.release()
      } catch (_: Exception) {
      }
    }
  }
}
