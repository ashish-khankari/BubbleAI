package com.bubbleai.overlay

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.AudioFormat
import android.os.Handler
import android.os.Looper
import android.util.Base64
import androidx.core.content.ContextCompat
import java.net.URL
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import javax.net.ssl.HttpsURLConnection
import kotlin.concurrent.thread
import org.json.JSONObject

/** Shared by the Expo mic and the standalone overlay process. No audio files,
 * recognition service, deferred audio uploads or automatic network retries. */
private class VoiceLimit:Exception()
class BubbleSpeechController(private val context: Context, private val callbacks: Callbacks,
  private val refreshTasks: ((JSONObject) -> Unit)? = null) {
  interface Callbacks {
    fun onReady()
    fun onProcessing()
    fun onRmsChanged(rmsdB: Float)
    fun onFinalTranscript(text: String, result: String)
    fun onError(code: String, userMessage: String)
  }

  private val main = Handler(Looper.getMainLooper())
  private class Session(val owner:String) {
    @Volatile var finish = false
    @Volatile var cancelled = false
    @Volatile var connection: HttpsURLConnection? = null
    val start = System.currentTimeMillis()
  }
  @Volatile private var active: Session? = null

  private fun dispatch(session: Session, terminal: Boolean = false, block: () -> Unit) {
    main.post {
      if (active === session && !session.cancelled) {
        if (terminal) active = null
        block()
      }
    }
  }

  fun cancel() {
    val session = active ?: return
    session.cancelled = true
    active = null
    session.connection?.let { thread { it.disconnect() } }
  }

  fun stopAndFinalize() { active?.finish = true }

  fun startListening(language: String) {
    cancel()
    val session = Session(AssistantBridge.state(context).optString("owner"))
    active = session
    thread(name = "BubbleVoice") {
      fun fail(code: String, message: String) = dispatch(session, true) { callbacks.onError(code, message) }
      val config = VoiceSettings.read(context)
      if (config == null) {
        fail("consent", "Open Bubble and enable AI voice in Settings before recording.")
        return@thread
      }
      if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
        fail("permission_revoked", "Allow microphone access to speak a reminder.")
        return@thread
      }
      val clip = VoiceClip()
      var processing = false
      try {
        capture(session, clip)
        if (session.cancelled) return@thread
        if (!clip.hasSpeech) {
          fail("no_speech", noSpeechMessage(language))
          return@thread
        }
        processing = true
        dispatch(session) { callbacks.onProcessing() }
        val response = upload(session, config, language, clip)
        if (session.cancelled) return@thread
        if (VoiceSettings.read(context) == null) {
          fail("consent", "AI voice was turned off.")
          return@thread
        }
        val text = (response.opt("transcript") as? String)?.trim().orEmpty()
        if (text.none { it.isLetterOrDigit() }) {
          fail("no_speech", noSpeechMessage(language))
        } else if (text.length > 300 || response.optString("intent") == "reject") {
          fail("unclear", "I couldn't understand a task. Please speak again or type it in Bubble.")
        } else {
          dispatch(session, true) { callbacks.onFinalTranscript(text, response.toString()) }
        }
      } catch (_: VoiceLimit) {
        fail("limit","AI voice allowance used. Use Basic voice or type instead.")
      } catch (_: Exception) {
        if (processing) fail("network", "AI voice unavailable. Check your connection and try again. No recording was saved.")
        else fail("mic", "Microphone unavailable. Close any other recording and try again.")
      } finally {
        clip.clear()
        session.connection?.disconnect()
        session.connection = null
      }
    }
  }

  private fun noSpeechMessage(language: String) = when (language.substringBefore('-')) {
    "hi" -> "आवाज़ नहीं मिली — माइक दबाकर फिर बोलें।"
    "mr" -> "आवाज आला नाही — माइक दाबून पुन्हा बोला."
    else -> "Didn't hear anything — tap the mic and speak."
  }

  @android.annotation.SuppressLint("MissingPermission")
  private fun capture(session: Session, clip: VoiceClip) {
    val channel = AudioFormat.CHANNEL_IN_MONO
    val format = AudioFormat.ENCODING_PCM_16BIT
    val min = AudioRecord.getMinBufferSize(VoiceClip.RATE, channel, format)
    check(min > 0)
    val manager = context.getSystemService(AudioManager::class.java)
    val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
      .setAudioAttributes(AudioAttributes.Builder().setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
      .setOnAudioFocusChangeListener { if (it < 0 && active === session) {
        cancel()
        callbacks.onError("interrupted", "Recording interrupted. Tap the mic to try again.")
      } }.build()
    val buffer = ShortArray(VoiceClip.FRAME)
    val recorder = AudioRecord(MediaRecorder.AudioSource.MIC, VoiceClip.RATE, channel, format, maxOf(min, buffer.size * 8))
    try {
      if (session.cancelled) return
      manager.requestAudioFocus(focus)
      recorder.startRecording()
      check(recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING)
      dispatch(session) { callbacks.onReady() }
      while (!session.cancelled && !session.finish && !clip.finished) {
        val count = recorder.read(buffer, 0, buffer.size)
        check(count > 0)
        clip.add(buffer, count)
        val level = clip.level * 12f - 2f
        dispatch(session) { callbacks.onRmsChanged(level) }
      }
    } finally {
      buffer.fill(0)
      runCatching { recorder.stop() }
      recorder.release()
      manager.abandonAudioFocusRequest(focus)
    }
  }

  private fun upload(session: Session, config: JSONObject, language: String, clip: VoiceClip): JSONObject {
    refreshTasks?.invoke(config)
    val endpoint = config.getString("endpoint")
    val zone = config.getString("timezone")
    val now = Instant.ofEpochMilli(session.start).atZone(ZoneId.of(zone)).withNano(0)
    val wav = clip.wav()
    val body = JSONObject()
      .put("now_iso", DateTimeFormatter.ISO_OFFSET_DATE_TIME.format(now))
      .put("timezone", zone)
      .put("language", language)
      .put("open_tasks", config.getJSONArray("tasks"))
      .put("consent", true)
      .put("audio", Base64.encodeToString(wav, Base64.NO_WRAP))
    wav.fill(0)
    clip.clear()
    val recent = config.optJSONObject("recent")
    if (recent != null && recent.optLong("expiresAt") > session.start) {
      body.put("recent_task_id", recent.getString("id"))
    }
    val conn = URL(endpoint).openConnection() as HttpsURLConnection
    session.connection = conn
    conn.instanceFollowRedirects = false
    conn.requestMethod = "POST"
    conn.connectTimeout = 6000
    conn.readTimeout = 18000
    conn.doOutput = true
    conn.useCaches = false
    conn.setRequestProperty("Content-Type", "application/json")
    conn.setRequestProperty("X-Install-Id", config.getString("installId"))
    check(AssistantBridge.state(context).getString("owner")==session.owner)
    AssistantBridge.authorize(context,conn)
    // Android JSON may escape forward slashes in base64 and inflate the payload.
    val bytes = body.toString().replace("\\/", "/").toByteArray()
    conn.setFixedLengthStreamingMode(bytes.size)
    try {
      check(!session.cancelled && AssistantBridge.state(context).getString("owner")==session.owner && VoiceSettings.read(context)?.getString("endpoint") == endpoint)
      conn.outputStream.use { out ->
        check(!session.cancelled)
        out.write(bytes)
      }
    } finally { bytes.fill(0) }
    val status=conn.responseCode
    runCatching{AssistantBridge.received(context,session.owner,conn)}
    check(AssistantBridge.state(context).getString("owner")==session.owner)
    if(status==429)throw VoiceLimit()
    check(conn.responseCode == 200)
    return JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
  }
}
