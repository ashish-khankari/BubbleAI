package com.bubbleai.overlay

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat

/**
 * Notification channels & quiet persistent notification for the floating voice mic.
 */
object BubbleNotificationHelper {
  const val FOREGROUND_CHANNEL_ID = "bubble_overlay_service"
  const val REJECTION_CHANNEL_ID = "bubble_rejections"
  const val FOREGROUND_NOTIFICATION_ID = 41001
  const val REJECTION_NOTIFICATION_ID = 41002

  fun ensureChannels(context: Context) {
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    val serviceChannel = NotificationChannel(
      FOREGROUND_CHANNEL_ID,
      "Floating mic",
      NotificationManager.IMPORTANCE_LOW
    ).apply {
      description = "Keeps the floating voice mic available over other apps."
      setShowBadge(false)
    }

    val rejectionChannel = NotificationChannel(
      REJECTION_CHANNEL_ID,
      "Voice notices",
      NotificationManager.IMPORTANCE_HIGH
    ).apply {
      description = "Shows feedback when a spoken phrase isn't a task."
    }

    nm.createNotificationChannel(serviceChannel)
    nm.createNotificationChannel(rejectionChannel)
  }

  fun buildForegroundNotification(
    context: Context,
    bubbleVisible: Boolean
  ): Notification {
    ensureChannels(context)

    val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
    }
    val contentPendingIntent = PendingIntent.getActivity(
      context,
      100,
      launchIntent ?: Intent(),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val toggleIntent = Intent(context, BubbleActionReceiver::class.java).apply {
      action = BubbleActionReceiver.ACTION_TOGGLE_BUBBLE
    }
    val togglePendingIntent = PendingIntent.getBroadcast(
      context,
      101,
      toggleIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val stopIntent = Intent(context, BubbleActionReceiver::class.java).apply {
      action = BubbleActionReceiver.ACTION_STOP_BUBBLE
    }
    val stopPendingIntent = PendingIntent.getBroadcast(
      context,
      102,
      stopIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val toggleLabel = if (bubbleVisible) "Hide" else "Show"
    val statusText = if (bubbleVisible) {
      "Floating mic active · Tap to capture a task"
    } else {
      "Floating mic hidden · Tap Show to restore"
    }

    val builder = NotificationCompat.Builder(context, FOREGROUND_CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_btn_speak_now)
      .setContentTitle("Bubble")
      .setContentText(statusText)
      .setOngoing(true)
      .setSilent(true)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setContentIntent(contentPendingIntent)
      .addAction(0, toggleLabel, togglePendingIntent)
      .addAction(0, "Turn off", stopPendingIntent)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
    }

    return builder.build()
  }

  fun updateForegroundNotification(context: Context, bubbleVisible: Boolean) {
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    nm.notify(FOREGROUND_NOTIFICATION_ID, buildForegroundNotification(context, bubbleVisible))
  }

  fun showRejectionNotification(context: Context, message: String) {
    ensureChannels(context)

    val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
    }
    val contentPendingIntent = PendingIntent.getActivity(
      context,
      200,
      launchIntent ?: Intent(),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val notification = NotificationCompat.Builder(context, REJECTION_CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_dialog_info)
      .setContentTitle("Not saved")
      .setContentText(message)
      .setStyle(NotificationCompat.BigTextStyle().bigText(message))
      .setAutoCancel(true)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setContentIntent(contentPendingIntent)
      .build()

    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    nm.notify(REJECTION_NOTIFICATION_ID, notification)
  }
}
