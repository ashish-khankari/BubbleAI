package com.bubbleai.overlay

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Settings
import androidx.core.content.ContextCompat

/**
 * Runs in `:overlay` to handle notification quick actions and watchdog restarts:
 * - "Hide" / "Show": toggles floating mic visibility without stopping the service.
 * - "Turn off": stops the service and disables auto-restart.
 * - ACTION_RESTART_BUBBLE: brings the floating mic back if an OEM task cleaner killed it.
 */
class BubbleActionReceiver : BroadcastReceiver() {
  companion object {
    const val ACTION_TOGGLE_BUBBLE = "com.bubbleai.overlay.ACTION_TOGGLE_BUBBLE"
    const val ACTION_STOP_BUBBLE = "com.bubbleai.overlay.ACTION_STOP_BUBBLE"
    const val ACTION_RESTART_BUBBLE = "com.bubbleai.overlay.ACTION_RESTART_BUBBLE"
  }

  override fun onReceive(context: Context, intent: Intent?) {
    when (intent?.action) {
      ACTION_TOGGLE_BUBBLE -> {
        val nextVisible = !BubbleOverlayState.isVisiblePref(context)
        BubbleOverlayState.setVisiblePref(context, nextVisible)
        BubbleOverlayState.activeService?.setBubbleVisibility(nextVisible)
        BubbleNotificationHelper.updateForegroundNotification(context, nextVisible)
        BubbleOverlayState.emitBridgeEvent(context, "state") {
          putExtra("running", BubbleOverlayState.isServiceRunning)
          putExtra("visible", nextVisible)
        }
      }

      ACTION_STOP_BUBBLE -> {
        BubbleOverlayState.setEnabled(context, false)
        BubbleOverlayState.setVisiblePref(context, false)
        BubbleOverlayState.cancelServiceRestart(context)
        context.stopService(Intent(context, BubbleOverlayService::class.java))
        BubbleOverlayState.emitBridgeEvent(context, "state") {
          putExtra("running", false)
          putExtra("visible", false)
        }
      }

      ACTION_RESTART_BUBBLE -> {
        if (!BubbleOverlayState.isEnabled(context)) return
        if (!Settings.canDrawOverlays(context)) return
        BubbleOverlayState.activeService?.let {
          it.ensureBubbleAttached()
          return
        }
        val serviceIntent = Intent(context, BubbleOverlayService::class.java).apply {
          action = BubbleOverlayService.ACTION_RESTART
          putExtra(BubbleOverlayService.EXTRA_LANGUAGE, BubbleOverlayState.getLanguage(context))
        }
        try {
          ContextCompat.startForegroundService(context, serviceIntent)
        } catch (_: Exception) {
          // Android 14+ may block background FGS restart if battery optimization is still restricted
        }
      }
    }
  }
}
