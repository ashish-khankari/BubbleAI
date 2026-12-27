package com.bubbleai.overlay

import android.app.AlarmManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.core.content.ContextCompat

/**
 * Restores scheduled exact task reminders AND the floating mic service after device reboot,
 * app update, clock/timezone changes, or exact-alarm permission changes.
 */
class BubbleBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    val action = intent?.action ?: return
    val isExactAlarmChanged = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
      action == AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED
    val isTimeChange = action == Intent.ACTION_TIME_CHANGED ||
      action == Intent.ACTION_TIMEZONE_CHANGED
    val isBootOrUpdate = action == Intent.ACTION_BOOT_COMPLETED ||
      action == "android.intent.action.QUICKBOOT_POWERON" ||
      action == Intent.ACTION_MY_PACKAGE_REPLACED

    if (!isBootOrUpdate && !isTimeChange && !isExactAlarmChanged) {
      return
    }

    // Always restore scheduled task reminders even if the floating bubble is turned off
    TaskReminderScheduler.rescheduleAllPending(context)
    runCatching { AssistantReceiver.sync(context) }

    if (!isBootOrUpdate) return
    if (!BubbleOverlayState.isEnabled(context)) return
    if (!Settings.canDrawOverlays(context)) return

    val serviceIntent = Intent(context, BubbleOverlayService::class.java).apply {
      this.action = BubbleOverlayService.ACTION_RESTART
      putExtra(
        BubbleOverlayService.EXTRA_LANGUAGE,
        BubbleOverlayState.getLanguage(context)
      )
    }
    try {
      ContextCompat.startForegroundService(context, serviceIntent)
    } catch (_: Exception) {
      // Restricted until next app launch if battery optimization is still active
    }
  }
}
