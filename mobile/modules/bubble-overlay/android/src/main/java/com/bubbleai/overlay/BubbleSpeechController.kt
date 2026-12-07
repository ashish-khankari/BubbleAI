package com.bubbleai.overlay

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Log
import androidx.core.content.ContextCompat

/**
 * Wraps Android's native SpeechRecognizer for high-precision speech capture inside
 * the floating bubble overlay.
 *
 * PRECISION & PRIVACY FEATURES:
 * - Requests transient audio focus while listening so YouTube/Spotify/Reels duck or pause
 *   instead of bleeding into the microphone, then releases focus immediately when done.
 * - Requests up to 5 N-best hypotheses and scores them using recognizer confidence plus
 *   date/time & task cues.
 * - Passes contextual biasing strings (open task titles + date/task vocabulary) on API 33+
 *   and enables quality formatting + Hinglish/Marathi language switching in mixed mode (API 34+).
 * - Fires a subtle 18ms haptic tick on `onReadyForSpeech` so the user knows the exact instant
 *   the mic opens and won't clip their first words.
 * - Audio is NEVER buffered, saved, or uploaded by this app — only recognized text is delivered.
 */
class BubbleSpeechController(
  private val context: Context,
  private val callbacks: Callbacks
) {
  interface Callbacks {
    fun onReady()
    fun onPartialTranscript(text: String)
    fun onRmsChanged(rmsdB: Float)
    fun onFinalTranscript(text: String)
    fun onError(code: String, userMessage: String)
  }

  companion object {
    private const val TAG = "BubbleSpeech"
    // Slightly more generous post-speech pause so speakers don't lose the date/year at the end
    private const val SILENCE_TIMEOUT_MS = 2600L
    // Minimum listening window before Android considers speech complete
    private const val MIN_SPEECH_LENGTH_MS = 1500L
    // Fallback timeout if user taps mic and says nothing at all
    private const val INITIAL_NO_SPEECH_TIMEOUT_MS = 7500L
    // If the recognizer never reports onReadyForSpeech, advance to next strategy
    private const val READY_TIMEOUT_MS = 4000L
    // Gap between destroying a recognizer and starting the next one
    private const val RESTART_DELAY_MS = 250L

    private const val ERROR_TOO_MANY_REQUESTS = 10
    private const val ERROR_SERVER_DISCONNECTED = 11
    private const val ERROR_LANGUAGE_NOT_SUPPORTED = 12
    private const val ERROR_LANGUAGE_UNAVAILABLE = 13
    private const val ERROR_CANNOT_CHECK_SUPPORT = 14

    private val STATIC_BIASING_PHRASES = listOf(
      "create a task", "remind me to", "add a task", "set a reminder",
      "mark as done", "reschedule", "move to tomorrow", "delete task",
      "tomorrow morning", "tomorrow evening", "tonight", "day after tomorrow",
      "next week", "next month", "end of the month", "this weekend",
      "next Monday", "next Friday", "half past", "quarter to",
      "January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December",
      "kal subah", "kal shaam", "parso", "baje", "yaad dilana",
      "udya sakali", "vajta", "ho gaya", "shift kar do"
    )

    private val DATE_CUE_REGEX = Regex(
      """\b(today|tonight|tomorrow|kal|parso|udya|morning|evening|night|noon|week|month|year|monday|tuesday|wednesday|thursday|friday|saturday|sunday|jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?|am|pm|baje|vajta|\d{1,2}(:\d{2})?)\b|बजे|वाजता|कल|उद्या""",
      RegexOption.IGNORE_CASE
    )

    private val TASK_VERB_REGEX = Regex(
      """\b(call|buy|pay|book|send|email|check|pick|schedule|submit|clean|fix|wash|order|renew|visit|finish|update|prepare|meet|remind|create|add|mark|move|reschedule|delete|remove|cancel|done|complete|lana|karna|jaana|bhejna)\b""",
      RegexOption.IGNORE_CASE
    )
  }

  private data class Strategy(
    val name: String,
    val onDevice: Boolean,
    val useExplicitLocale: Boolean,
    val preferOffline: Boolean,
    val enhancedExtras: Boolean
  )

  private val mainHandler = Handler(Looper.getMainLooper())
  private var recognizer: SpeechRecognizer? = null
  private var audioFocusRequest: AudioFocusRequest? = null
  private var isListening = false
  private var latestPartialText = ""
  private var hasDeliveredResult = false
  private var sessionId = 0
  private var strategies: List<Strategy> = emptyList()
  private var strategyIndex = 0
  private var currentLanguageMode = "en-IN"
  private var receivedAnyCallback = false

  private val silenceWatchdog = Runnable {
    if (isListening && !hasDeliveredResult) {
      if (latestPartialText.isNotBlank()) {
        stopAndFinalize()
      } else {
        failWith("no_speech", "Didn't hear anything. Tap Retry and speak clearly.")
      }
    }
  }

  private val readyWatchdog = Runnable {
    if (isListening && !hasDeliveredResult && !receivedAnyCallback) {
      Log.w(TAG, "Recognizer '${strategies.getOrNull(strategyIndex)?.name}' never became ready")
      if (!tryNextStrategy("ready_timeout")) {
        failWith(
          "start_timeout",
          "Speech engine didn't respond. Check Google app / Speech Services is enabled, then Retry."
        )
      }
    }
  }

  fun startListening(languageMode: String) {
    mainHandler.post {
      if (!context.packageManager.hasSystemFeature(PackageManager.FEATURE_MICROPHONE)) {
        callbacks.onError("no_microphone", "No microphone detected on this device.")
        return@post
      }

      val hasMic = ContextCompat.checkSelfPermission(
        context,
        Manifest.permission.RECORD_AUDIO
      ) == PackageManager.PERMISSION_GRANTED
      if (!hasMic) {
        callbacks.onError(
          "permission_revoked",
          "Microphone permission was revoked. Open Settings to re-enable it."
        )
        return@post
      }

      val standardAvailable = SpeechRecognizer.isRecognitionAvailable(context)
      val onDeviceAvailable =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
          SpeechRecognizer.isOnDeviceRecognitionAvailable(context)

      val list = mutableListOf<Strategy>()
      if (standardAvailable) {
        list += Strategy("standard-enhanced", onDevice = false, useExplicitLocale = true, preferOffline = true, enhancedExtras = true)
        list += Strategy("standard-default-locale", onDevice = false, useExplicitLocale = false, preferOffline = false, enhancedExtras = false)
      }
      if (onDeviceAvailable) {
        list += Strategy("on-device", onDevice = true, useExplicitLocale = true, preferOffline = true, enhancedExtras = true)
        list += Strategy("on-device-default-locale", onDevice = true, useExplicitLocale = false, preferOffline = true, enhancedExtras = false)
      }

      if (list.isEmpty()) {
        callbacks.onError(
          "recognizer_unavailable",
          "Android Speech Recognition is unavailable. Enable the Google app / Speech Services."
        )
        return@post
      }

      cleanupRecognizer()
      sessionId += 1
      strategies = list
      strategyIndex = 0
      currentLanguageMode = languageMode
      latestPartialText = ""
      hasDeliveredResult = false

      requestTransientAudioFocus()

      val session = sessionId
      mainHandler.postDelayed({
        if (session == sessionId && !hasDeliveredResult) startCurrentStrategy()
      }, RESTART_DELAY_MS)
    }
  }

  private fun startCurrentStrategy() {
    val strategy = strategies.getOrNull(strategyIndex) ?: return
    val session = sessionId
    Log.i(TAG, "Starting recognizer strategy='${strategy.name}' lang=$currentLanguageMode")

    destroyRecognizerOnly()
    isListening = true
    receivedAnyCallback = false

    recognizer = try {
      if (strategy.onDevice && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
      } else {
        SpeechRecognizer.createSpeechRecognizer(context)
      }
    } catch (e: Exception) {
      Log.w(TAG, "Failed to create recognizer '${strategy.name}'", e)
      null
    }

    if (recognizer == null) {
      if (!tryNextStrategy("create_failed")) {
        failWith("start_failed", "Could not start the speech engine. Please try again.")
      }
      return
    }

    recognizer?.setRecognitionListener(object : RecognitionListener {
      private fun stale() = session != sessionId || hasDeliveredResult

      override fun onReadyForSpeech(params: Bundle?) {
        if (stale()) return
        receivedAnyCallback = true
        mainHandler.removeCallbacks(readyWatchdog)
        pulseReadyHaptic()
        callbacks.onReady()
        scheduleWatchdog(INITIAL_NO_SPEECH_TIMEOUT_MS)
      }

      override fun onBeginningOfSpeech() {
        if (stale()) return
        receivedAnyCallback = true
        scheduleWatchdog(SILENCE_TIMEOUT_MS + 1500L)
      }

      override fun onRmsChanged(rmsdB: Float) {
        if (stale()) return
        callbacks.onRmsChanged(rmsdB)
        // Keep watchdog alive during continuous speech even if engine batches partial callbacks
        if (rmsdB > 4.0f && latestPartialText.isNotBlank()) {
          scheduleWatchdog(SILENCE_TIMEOUT_MS)
        }
      }

      override fun onBufferReceived(buffer: ByteArray?) {
        // Audio bytes are never buffered, saved, or transmitted.
      }

      override fun onEndOfSpeech() {
        if (stale()) return
        scheduleWatchdog(1600L)
      }

      override fun onError(error: Int) {
        if (stale()) return
        Log.w(TAG, "Recognizer '${strategy.name}' error=$error (${errorName(error)}) partial='${latestPartialText.isNotBlank()}'")

        if (
          latestPartialText.isNotBlank() &&
          (error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT ||
            error == SpeechRecognizer.ERROR_NO_MATCH ||
            error == SpeechRecognizer.ERROR_CLIENT ||
            error == ERROR_SERVER_DISCONNECTED)
        ) {
          deliverFinal(latestPartialText)
          return
        }

        if (isRetryable(error) && tryNextStrategy("error_$error")) {
          return
        }

        val (code, message) = mapSpeechError(error)
        failWith(code, message)
      }

      override fun onResults(results: Bundle?) {
        if (stale()) return
        val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
        val confidences = results?.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES)
        val best = pickBestHypothesis(matches, confidences)
        when {
          best.isNotBlank() -> deliverFinal(best)
          latestPartialText.isNotBlank() -> deliverFinal(latestPartialText)
          else -> failWith("no_speech", "Didn't catch that. Tap Retry to try again.")
        }
      }

      override fun onPartialResults(partialResults: Bundle?) {
        if (stale()) return
        receivedAnyCallback = true
        val partial = partialResults
          ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
          ?.firstOrNull()
          ?.trim()
          .orEmpty()
        if (partial.isNotBlank()) {
          latestPartialText = partial
          callbacks.onPartialTranscript(partial)
          scheduleWatchdog(SILENCE_TIMEOUT_MS)
        }
      }

      override fun onEvent(eventType: Int, params: Bundle?) {}
    })

    val intent = buildRecognizerIntent(strategy)

    try {
      recognizer?.startListening(intent)
      mainHandler.removeCallbacks(readyWatchdog)
      mainHandler.postDelayed(readyWatchdog, READY_TIMEOUT_MS)
    } catch (e: Exception) {
      Log.w(TAG, "startListening threw for '${strategy.name}'", e)
      if (!tryNextStrategy("start_threw")) {
        failWith("start_failed", "Could not start microphone. Please try again.")
      }
    }
  }

  private fun buildRecognizerIntent(strategy: Strategy): Intent {
    return Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
      putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
      if (strategy.useExplicitLocale) {
        val localeTag = resolveLocaleTag(currentLanguageMode)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE, localeTag)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, localeTag)
      }
      putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
      putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
      putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, MIN_SPEECH_LENGTH_MS)
      putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, SILENCE_TIMEOUT_MS)
      putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, SILENCE_TIMEOUT_MS)

      if (strategy.preferOffline) {
        putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
      }

      if (strategy.enhancedExtras) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          val biasing = buildBiasingStrings()
          if (biasing.isNotEmpty()) {
            putStringArrayListExtra(RecognizerIntent.EXTRA_BIASING_STRINGS, ArrayList(biasing))
          }
          putExtra(RecognizerIntent.EXTRA_ENABLE_BIASING_DEVICE_CONTEXT, true)
          putExtra(RecognizerIntent.EXTRA_ENABLE_FORMATTING, RecognizerIntent.FORMATTING_OPTIMIZE_QUALITY)
          putExtra(RecognizerIntent.EXTRA_HIDE_PARTIAL_TRAILING_PUNCTUATION, true)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && currentLanguageMode == "mixed") {
          val allowed = arrayListOf("en-IN", "hi-IN", "mr-IN")
          putExtra(RecognizerIntent.EXTRA_ENABLE_LANGUAGE_SWITCH, RecognizerIntent.LANGUAGE_SWITCH_BALANCED)
          putStringArrayListExtra(RecognizerIntent.EXTRA_LANGUAGE_SWITCH_ALLOWED_LANGUAGES, allowed)
          putStringArrayListExtra(RecognizerIntent.EXTRA_LANGUAGE_DETECTION_ALLOWED_LANGUAGES, allowed)
        }
      }
    }
  }

  private fun buildBiasingStrings(): List<String> {
    val userHints = BubbleOverlayState.getHintPhrases(context)
    val seen = HashSet<String>()
    val merged = ArrayList<String>(60)
    for (p in userHints + STATIC_BIASING_PHRASES) {
      val trimmed = p.trim()
      if (trimmed.isEmpty() || trimmed.length > 60) continue
      if (seen.add(trimmed.lowercase())) {
        merged.add(trimmed)
        if (merged.size >= 60) break
      }
    }
    return merged
  }

  /**
   * Ranks the N-best hypotheses from Android's SpeechRecognizer.
   * Confidence and recognizer order dominate; date/time and task-verb cues break close ties.
   */
  private fun pickBestHypothesis(matches: ArrayList<String>?, confidences: FloatArray?): String {
    if (matches.isNullOrEmpty()) return ""
    val cleaned = matches.mapIndexedNotNull { idx, raw ->
      val text = raw.trim()
      if (text.isEmpty()) null else Triple(idx, text, confidences?.getOrNull(idx) ?: -1f)
    }
    if (cleaned.isEmpty()) return ""
    if (cleaned.size == 1) return cleaned[0].second

    var bestText = cleaned[0].second
    var bestScore = Float.NEGATIVE_INFINITY
    for ((idx, text, conf) in cleaned) {
      var score = if (conf >= 0f) conf else (0.5f - idx * 0.1f)
      score -= idx * 0.04f
      if (DATE_CUE_REGEX.containsMatchIn(text)) score += 0.08f
      if (TASK_VERB_REGEX.containsMatchIn(text)) score += 0.05f
      val wordCount = text.split(Regex("\\s+")).size
      if (wordCount < 2) score -= 0.15f
      if (wordCount > 40) score -= 0.10f
      if (score > bestScore) {
        bestScore = score
        bestText = text
      }
    }
    return bestText
  }

  private fun tryNextStrategy(reason: String): Boolean {
    if (strategyIndex + 1 >= strategies.size) return false
    strategyIndex += 1
    Log.i(TAG, "Falling back ($reason) to '${strategies[strategyIndex].name}'")
    destroyRecognizerOnly()
    isListening = true
    val session = sessionId
    mainHandler.postDelayed({
      if (session == sessionId && !hasDeliveredResult) startCurrentStrategy()
    }, RESTART_DELAY_MS)
    return true
  }

  private fun isRetryable(error: Int): Boolean = when (error) {
    SpeechRecognizer.ERROR_CLIENT,
    SpeechRecognizer.ERROR_RECOGNIZER_BUSY,
    SpeechRecognizer.ERROR_SERVER,
    SpeechRecognizer.ERROR_NETWORK,
    SpeechRecognizer.ERROR_NETWORK_TIMEOUT,
    ERROR_TOO_MANY_REQUESTS,
    ERROR_SERVER_DISCONNECTED,
    ERROR_LANGUAGE_NOT_SUPPORTED,
    ERROR_LANGUAGE_UNAVAILABLE,
    ERROR_CANNOT_CHECK_SUPPORT -> true
    else -> false
  }

  fun stopAndFinalize() {
    mainHandler.post {
      if (!isListening || hasDeliveredResult) return@post
      try {
        recognizer?.stopListening()
      } catch (_: Exception) {
      }
      val session = sessionId
      mainHandler.postDelayed({
        if (session == sessionId && !hasDeliveredResult) {
          if (latestPartialText.isNotBlank()) {
            deliverFinal(latestPartialText)
          } else {
            failWith("no_speech", "No speech detected. Tap Retry and speak after the vibration.")
          }
        }
      }, 900L)
    }
  }

  fun cancel() {
    mainHandler.post {
      sessionId += 1
      hasDeliveredResult = true
      cleanupRecognizer()
    }
  }

  private fun deliverFinal(text: String) {
    hasDeliveredResult = true
    cleanupRecognizer()
    callbacks.onFinalTranscript(text.trim())
  }

  private fun failWith(code: String, message: String) {
    hasDeliveredResult = true
    cleanupRecognizer()
    callbacks.onError(code, message)
  }

  private fun scheduleWatchdog(delayMs: Long) {
    mainHandler.removeCallbacks(silenceWatchdog)
    mainHandler.postDelayed(silenceWatchdog, delayMs)
  }

  private fun destroyRecognizerOnly() {
    isListening = false
    mainHandler.removeCallbacks(silenceWatchdog)
    mainHandler.removeCallbacks(readyWatchdog)
    val r = recognizer
    recognizer = null
    if (r != null) {
      try { r.setRecognitionListener(null) } catch (_: Exception) {}
      try { r.cancel() } catch (_: Exception) {}
      try { r.destroy() } catch (_: Exception) {}
    }
  }

  private fun cleanupRecognizer() {
    destroyRecognizerOnly()
    abandonAudioFocus()
  }

  private fun requestTransientAudioFocus() {
    try {
      val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
      val attrs = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ASSISTANT)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()
      val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
        .setAudioAttributes(attrs)
        .setAcceptsDelayedFocusGain(false)
        .setOnAudioFocusChangeListener { }
        .build()
      am.requestAudioFocus(req)
      audioFocusRequest = req
    } catch (_: Exception) {
    }
  }

  private fun abandonAudioFocus() {
    val req = audioFocusRequest ?: return
    audioFocusRequest = null
    try {
      val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
      am.abandonAudioFocusRequest(req)
    } catch (_: Exception) {
    }
  }

  private fun pulseReadyHaptic() {
    try {
      val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
      } else {
        @Suppress("DEPRECATION")
        context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
      }
      vibrator?.vibrate(VibrationEffect.createOneShot(18L, VibrationEffect.DEFAULT_AMPLITUDE))
    } catch (_: Exception) {
    }
  }

  private fun resolveLocaleTag(languageMode: String): String = when (languageMode) {
    "hi-IN" -> "hi-IN"
    "mr-IN" -> "mr-IN"
    "mixed", "en-IN" -> "en-IN"
    else -> "en-IN"
  }

  private fun errorName(error: Int): String = when (error) {
    SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "NETWORK_TIMEOUT"
    SpeechRecognizer.ERROR_NETWORK -> "NETWORK"
    SpeechRecognizer.ERROR_AUDIO -> "AUDIO"
    SpeechRecognizer.ERROR_SERVER -> "SERVER"
    SpeechRecognizer.ERROR_CLIENT -> "CLIENT"
    SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "SPEECH_TIMEOUT"
    SpeechRecognizer.ERROR_NO_MATCH -> "NO_MATCH"
    SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "RECOGNIZER_BUSY"
    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "INSUFFICIENT_PERMISSIONS"
    ERROR_TOO_MANY_REQUESTS -> "TOO_MANY_REQUESTS"
    ERROR_SERVER_DISCONNECTED -> "SERVER_DISCONNECTED"
    ERROR_LANGUAGE_NOT_SUPPORTED -> "LANGUAGE_NOT_SUPPORTED"
    ERROR_LANGUAGE_UNAVAILABLE -> "LANGUAGE_UNAVAILABLE"
    ERROR_CANNOT_CHECK_SUPPORT -> "CANNOT_CHECK_SUPPORT"
    else -> "UNKNOWN"
  }

  private fun mapSpeechError(error: Int): Pair<String, String> = when (error) {
    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ->
      "permission_revoked" to "Microphone permission required. Open Settings to grant access."
    SpeechRecognizer.ERROR_AUDIO ->
      "audio_error" to "Microphone is busy or blocked. Open Bubble once, then tap Retry."
    SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT ->
      "no_speech" to "Didn't hear any speech. Tap Retry and speak after the vibration."
    SpeechRecognizer.ERROR_RECOGNIZER_BUSY ->
      "busy" to "Speech recognizer is busy. Wait a moment and tap Retry."
    SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
      "recognizer_network" to "Speech engine needs an offline language pack or brief internet."
    ERROR_LANGUAGE_NOT_SUPPORTED, ERROR_LANGUAGE_UNAVAILABLE ->
      "language_unavailable" to "Speech language pack isn't installed. Download it in Google app → Settings → Voice → Offline speech recognition."
    else ->
      "speech_error_$error" to "Couldn't capture speech (${errorName(error)}). Tap Retry."
  }
}
