package com.bubbleai.overlay

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.media.AudioAttributes
import android.media.AudioManager
import android.net.Uri
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.speech.tts.Voice
import java.util.Locale
import org.json.JSONObject

/** Android plays these finite sounds, even after the delivery process exits. */
internal object ReminderAudio {
  private val tones = setOf("sunrise", "breeze", "orbit")

  fun channel(context: Context, profile: AlertProfile, kind: String): String {
    val tone = profile.tone.takeIf { it in tones } ?: "sunrise"
    val sound = profile.sound(kind)
    val silent = sound == "silent"
    val id = if (silent) "bubble_vibration" else "bubble_${tone}_$sound"
    val manager = context.getSystemService(NotificationManager::class.java)
    if (manager.getNotificationChannel(id) != null) return id
    val name = if (silent) "Vibration only" else tone.replaceFirstChar { it.uppercase() } + " · " + sound
    val channel = NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH).apply {
      enableVibration(true)
      vibrationPattern = when (sound) {
        "gentle" -> longArrayOf(0, 160)
        "double" -> longArrayOf(0, 200, 150, 200)
        "important" -> longArrayOf(0, 600, 250, 600, 500, 600, 250, 600)
        else -> longArrayOf(0, 350, 160, 350, 200, 500)
      }
      enableLights(true)
      lightColor = Color.parseColor("#FFD198")
      lockscreenVisibility = android.app.Notification.VISIBILITY_PRIVATE
      // Stable resource names survive resource ID changes on app upgrades.
      val uri = if (silent) null else Uri.parse("android.resource://${context.packageName}/raw/$id")
      setSound(uri, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
    }
    manager.createNotificationChannel(channel)
    return id
  }

  private fun selected(context: Context, tone: String, mode: String): AlertProfile =
    OverlayTaskStore(context).alertProfile("__test__").copy(tone = tone,
      mode = AlertProfile.resolve(mode, "standard", null, null))

  fun openSettings(context: Context, tone: String, mode: String) {
    val channelId = channel(context, selected(context, tone, mode), "due")
    context.startActivity(Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).apply {
      putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
      putExtra(Settings.EXTRA_CHANNEL_ID, channelId)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    })
  }

  fun preview(context: Context, tone: String, mode: String) {
    val profile = selected(context, tone, mode)
    val title = profile.tr("Sound preview", "आवाज़ सुनें", "आवाज ऐका")
    val example = when (profile.speech) {
      "hi" -> "पानी पीना"
      "mr" -> "पाणी पिण्याची"
      else -> "Drink water"
    }
    TaskReminderScheduler.dismissNotificationForTask(context, "__preview__")
    TaskReminderScheduler.postReminderNotification(context, TaskReminderScheduler.ScheduledReminder(
      "preview", "__preview__", "test", title, example, System.currentTimeMillis(),
      TaskReminderScheduler.CHANNEL_DUE, "", "", "", title), preview = true, override = profile)
  }

  fun quiet(context: Context) =
    context.getSystemService(AudioManager::class.java).ringerMode != AudioManager.RINGER_MODE_NORMAL ||
      context.getSystemService(NotificationManager::class.java).currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL

  fun offlineVoice(tts: TextToSpeech, lang: String): Voice? {
    val locale = Locale(lang, "IN")
    return tts.voices.orEmpty().filter {
      it.locale.language == locale.language && !it.isNetworkConnectionRequired &&
        TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in it.features.orEmpty()
    }.maxByOrNull { (if (it.locale.country == "IN") 1000 else 0) + it.quality }
  }

  fun diagnostics(context: Context, complete: (String) -> Unit) {
    val profile = OverlayTaskStore(context).alertProfile("__test__")
    val manager = context.getSystemService(NotificationManager::class.java)
    val audio = context.getSystemService(AudioManager::class.java)
    val due = manager.getNotificationChannel(channel(context, profile, "due"))
    val chans = listOfNotNull(due,
      manager.getNotificationChannel(channel(context, profile, "upcoming")),
      if (profile.escalates) manager.getNotificationChannel(channel(context, profile, "near")) else null)
    val result = JSONObject()
      .put("volume", audio.getStreamVolume(AudioManager.STREAM_NOTIFICATION) * 100 /
        audio.getStreamMaxVolume(AudioManager.STREAM_NOTIFICATION).coerceAtLeast(1))
      .put("quiet", quiet(context))
      .put("notifications", manager.areNotificationsEnabled())
      .put("blocked", chans.any { it.importance == NotificationManager.IMPORTANCE_NONE })
      .put("muted", profile.mode != "silent" && chans.any {
        it.sound == null || it.importance < NotificationManager.IMPORTANCE_DEFAULT })
      .put("vibrate", due?.shouldVibrate() == true)
    val main = android.os.Handler(android.os.Looper.getMainLooper())
    main.post {
      var engine: TextToSpeech? = null
      var finished = false
      fun resolve(hasVoice: Boolean) {
        if (finished) return
        finished = true
        engine?.shutdown()
        complete(result.put("voice", hasVoice).toString())
      }
      main.postDelayed({ resolve(false) }, 3500)
      runCatching {
        engine = TextToSpeech(context.applicationContext) { status ->
          main.post {
            if (!finished) resolve(status == TextToSpeech.SUCCESS &&
              runCatching { engine?.let { offlineVoice(it, profile.speech) } != null }.getOrDefault(false))
          }
        }
      }.onFailure { resolve(false) }
    }
  }
}
