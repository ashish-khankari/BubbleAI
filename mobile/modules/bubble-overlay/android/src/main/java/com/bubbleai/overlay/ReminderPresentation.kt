package com.bubbleai.overlay

import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.AudioAttributes
import android.media.AudioManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.content.ContextCompat
import java.text.DateFormat
import java.util.Date

/** Short-lived UI owned by :overlay. System notifications still work with no overlay permission. */
internal object ReminderPresentation {
  private const val CLOSE = "com.bubbleai.overlay.CLOSE_ALERT"
  private val main = Handler(Looper.getMainLooper())
  private var active: Presentation? = null

  fun dismiss(context: Context, id: String) {
    context.sendBroadcast(Intent(CLOSE).setPackage(context.packageName).putExtra("id", id))
  }

  fun show(context: Context, item: TaskReminderScheduler.ScheduledReminder, prefs: AlertProfile,
           canSpeak: Boolean, preview: Boolean) {
    main.post {
      active?.close()
      val presentation = Presentation(context, item, prefs)
      active = presentation
      runCatching { presentation.start(canSpeak, preview) }.onFailure { presentation.close() }
    }
  }

  private class Presentation(val ctx: Context, val item: TaskReminderScheduler.ScheduledReminder,
                             val prefs: AlertProfile) {
    val wm = ctx.getSystemService(WindowManager::class.java)
    private var card: View? = null
    private var engine: TextToSpeech? = null
    private val receiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_SCREEN_OFF || intent.getStringExtra("id") == item.taskId) close()
      }
    }

    fun close() {
      if (active !== this) return
      active = null
      runCatching { ctx.unregisterReceiver(receiver) }
      runCatching { card?.let { wm.removeViewImmediate(it) } }
      runCatching { engine?.stop(); engine?.shutdown() }
      engine = null
      card = null
    }

    fun start(canSpeak: Boolean, preview: Boolean) {
      ContextCompat.registerReceiver(ctx, receiver, IntentFilter(CLOSE).apply {
        addAction(Intent.ACTION_SCREEN_OFF)
      }, ContextCompat.RECEIVER_NOT_EXPORTED)
      main.postDelayed({ close() }, if (preview) 4500 else 7400)
      if (!preview && prefs.cards && Settings.canDrawOverlays(ctx) &&
          !ctx.getSystemService(KeyguardManager::class.java).isKeyguardLocked &&
          ctx.getSystemService(PowerManager::class.java).isInteractive &&
          (!BubbleOverlayState.isEnabled(ctx) || BubbleOverlayState.isVisiblePref(ctx))) {
        runCatching { display() }
      }
      if (canSpeak && prefs.mode == "voice" && !ReminderAudio.quiet(ctx)) speak()
    }

    private fun speak() {
      val audio = ctx.getSystemService(AudioManager::class.java)
      if (audio.getStreamVolume(AudioManager.STREAM_NOTIFICATION) == 0 ||
          audio.mode != AudioManager.MODE_NORMAL) return
      val message = when (prefs.speech) {
        "hi" -> "याद दिलाना है। ${item.body}"
        "mr" -> "आठवण करून देते. ${item.body}"
        else -> "It's time. ${item.body}"
      }
      engine = TextToSpeech(ctx) { status ->
        main.postDelayed({
          val tts = engine
          if (active === this && tts != null && status == TextToSpeech.SUCCESS && !ReminderAudio.quiet(ctx)) {
            runCatching {
              val local = ReminderAudio.offlineVoice(tts, prefs.speech) ?: return@runCatching
              if (tts.setVoice(local) != TextToSpeech.SUCCESS) return@runCatching
              tts.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
              tts.speak(message, TextToSpeech.QUEUE_FLUSH, null, item.reminderId)
            }
          }
        }, 950)
      }
    }

    private fun dp(n: Int) = (n * ctx.resources.displayMetrics.density).toInt()
    private fun text(label: String, size: Int, color: String) = TextView(ctx).apply {
      text = label
      textSize = size.toFloat()
      typeface = Typeface.createFromAsset(ctx.assets,"fonts/ManropeSemi.ttf")
      setTextColor(Color.parseColor(color))
      maxLines = 2
      ellipsize = android.text.TextUtils.TruncateAt.END
    }

    private fun action(key: String) {
      val request = TaskReminderScheduler.buildActionPendingIntent(ctx, key, item, item.taskId.hashCode())
      close()
      runCatching { request.send() }
    }

    private fun display() {
      val panel = LinearLayout(ctx).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(18), dp(12), dp(18), dp(18))
        background = GradientDrawable().apply {
          setColor(0xfffdfaf1.toInt())
          cornerRadius = dp(24).toFloat()
          setStroke(dp(1), 0xff15233e.toInt())
        }
        elevation = dp(12).toFloat()
      }
      val header = LinearLayout(ctx).apply { gravity = Gravity.CENTER_VERTICAL }
      val time = DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(item.dueAtMs.takeIf { it > 0 } ?: item.triggerAtMs))
      header.addView(text("Bubble AI", 17, "#15233E").apply {
        setCompoundDrawablesWithIntrinsicBounds(R.drawable.bubble_imprint, 0, 0, 0)
        compoundDrawablePadding = dp(6)
      }, LinearLayout.LayoutParams(0, -2, 1f))
      header.addView(text("×", 23, "#15233E").apply {
        gravity = Gravity.CENTER
        contentDescription = prefs.tr("Dismiss", "बंद करें", "बंद करा")
        setOnClickListener { action(TaskReminderReceiver.ACTION_DISMISS) }
      }, LinearLayout.LayoutParams(dp(44), dp(44)))
      panel.addView(header)
      val copy = LinearLayout(ctx).apply {
        orientation = LinearLayout.VERTICAL
        addView(text("${item.title}  ·  $time", 12, "#555C6B"))
        addView(text(item.body, 23, "#15233E").apply {
          typeface = Typeface.createFromAsset(ctx.assets, "fonts/Gelasio.ttf")
        })
      }
      val row = LinearLayout(ctx).apply {
        gravity = Gravity.CENTER_VERTICAL
        setPadding(0, dp(6), 0, dp(16))
        addView(copy, LinearLayout.LayoutParams(0, -2, 1f))
        addView(android.widget.ImageView(ctx).apply {
          setImageResource(R.drawable.bubble_flowers)
          rotation = -9f
          animate().rotation(0f).setDuration(470).start()
        }, LinearLayout.LayoutParams(dp(85), dp(85)))
      }
      panel.addView(row)
      val buttons = LinearLayout(ctx)
      fun button(title: String, primary: Boolean = false, onTap: () -> Unit) {
        val view = text(title, 13, if (primary) "#FFF9EA" else "#15233E").apply {
          gravity = Gravity.CENTER
          background = GradientDrawable().apply {
            setColor(Color.parseColor(if (primary) "#15233E" else "#F6ECD9"))
            cornerRadius = dp(24).toFloat()
          }
          setOnClickListener { onTap() }
        }
        buttons.addView(view, LinearLayout.LayoutParams(0, dp(48), 1f).apply {
          if (buttons.childCount > 0) marginStart = dp(6)
        })
      }
      if (item.kind == "test") {
        button(prefs.tr("Dismiss", "बंद करें", "बंद करा"), true) { action(TaskReminderReceiver.ACTION_DISMISS) }
      } else {
        button(item.actionDoneLabel, true) { action(TaskReminderReceiver.ACTION_NOTIF_MARK_DONE) }
        button(prefs.tr("Snooze 15m", "15 मिनट बाद", "15 मिनिटांनी")) { action(TaskReminderReceiver.ACTION_NOTIF_SNOOZE_15M) }
        button(prefs.tr("Reschedule", "समय बदलें", "वेळ बदला")) {
          buttons.removeAllViews()
          button("+15 min") { action(TaskReminderReceiver.ACTION_NOTIF_SNOOZE_15M) }
          button("+1 h") { action(TaskReminderReceiver.ACTION_NOTIF_SNOOZE_1H) }
          button(prefs.tr("Pick time", "समय चुनें", "वेळ निवडा"), true) {
            val uri = Uri.parse("bubbleai:///?editTaskId=${Uri.encode(item.taskId)}")
            runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, uri).setPackage(ctx.packageName)
              .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)) }
              .onSuccess { action(TaskReminderReceiver.ACTION_DISMISS) }
          }
        }
      }
      panel.addView(buttons)
      val params = WindowManager.LayoutParams(
        minOf(dp(390), ctx.resources.displayMetrics.widthPixels - dp(22)),
        WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_SECURE,
        PixelFormat.TRANSLUCENT).apply {
          gravity = Gravity.CENTER
        }
      card = panel
      panel.alpha = 0f
      panel.translationY = -dp(24).toFloat()
      wm.addView(panel, params)
      panel.animate().alpha(1f).translationY(0f).setDuration(320L).start()
    }
  }
}
