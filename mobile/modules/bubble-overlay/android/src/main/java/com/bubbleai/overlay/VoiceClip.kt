package com.bubbleai.overlay

import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.sqrt

/** PCM16 mono, 50 ms per frame. The only copy retained during capture is in RAM. */
internal class VoiceClip {
  companion object {
    const val RATE = 16000
    const val FRAME = RATE / 20
    const val MAX_SAMPLES = 20 * RATE
  }

  private val pcm = ShortArray(MAX_SAMPLES)
  private var size = 0
  private var lastVoice = 0
  private val detector = SpeechGate()
  var level = 0f
    private set
  val hasSpeech get() = detector.detected && size >= RATE / 4
  val finished get() = size >= MAX_SAMPLES ||
    (if (hasSpeech) size - lastVoice >= RATE * 26 / 10 else size >= RATE * 7)

  fun add(frame: ShortArray, count: Int) {
    val n = minOf(count, MAX_SAMPLES - size)
    if (n <= 0) return
    frame.copyInto(pcm, size, 0, n)
    // AudioRecord may split a frame across reads. Only analyse complete frames.
    var end = (size / FRAME + 1) * FRAME
    size += n
    while (end <= size) {
      if (detector.accept(pcm, end - FRAME)) lastVoice = end
      level = sqrt(detector.rms / 5000.0).toFloat().coerceIn(0f, 1f)
      end += FRAME
    }
  }

  fun wav(): ByteArray {
    val bytes = size * 2
    val out = ByteBuffer.allocate(44 + bytes).order(ByteOrder.LITTLE_ENDIAN)
    out.put("RIFF".toByteArray()).putInt(36 + bytes).put("WAVEfmt ".toByteArray())
    out.putInt(16).putShort(1).putShort(1).putInt(RATE).putInt(RATE * 2)
    out.putShort(2).putShort(16).put("data".toByteArray()).putInt(bytes)
    out.asShortBuffer().put(pcm, 0, size)
    return out.array()
  }

  fun clear() {
    pcm.fill(0)
    detector.clear()
    size = 0
    lastVoice = 0
    level = 0f
  }
}

/** Reject silence, taps and steady noise locally, before either mic contacts AI.
 * This only looks for voiced sound, independent of the language being spoken. */
private class SpeechGate {
  private val samples = DoubleArray(VoiceClip.FRAME / 2)
  private val recent = DoubleArray(12) // 600 ms sliding window
  private var cursor = 0
  var detected = false
    private set
  var rms = 0.0
    private set

  fun accept(pcm: ShortArray, offset: Int): Boolean {
    var energy = 0.0
    var change = 0.0
    var previous = 0.0
    for (i in samples.indices) {
      val j = offset + 2 * i
      val value = (pcm[j] + pcm[j+1]) * 0.5
      energy += value * value
      // First difference at 8 kHz suppresses DC and low-frequency rumble.
      val delta = if (i == 0) 0.0 else value - previous
      samples[i] = delta
      change += delta * delta
      previous = value
    }
    rms = sqrt(energy / samples.size)
    val voiced = rms >= 75 && change > energy * 0.025 && periodic(change)
    recent[cursor] = if (voiced) rms else 0.0
    cursor = (cursor + 1) % recent.size
    if (voiced && !detected) {
      // A single vibration or a sustained tone is not a spoken command.
      var count = 0
      var low = Double.MAX_VALUE
      var high = 0.0
      for (amplitude in recent) if (amplitude > 0) {
        count++
        low = minOf(low, amplitude)
        high = maxOf(high, amplitude)
      }
      detected = count >= 3 && high > low * 1.35
    }
    return voiced
  }

  // Normalised autocorrelation over plausible voice periods at 8 kHz.
  private fun periodic(energy: Double): Boolean {
    for (lag in 18..106) {
      var correlation = 0.0
      for (i in lag until samples.size) correlation += samples[i] * samples[i-lag]
      if (correlation > energy * 0.34) return true
    }
    return false
  }

  fun clear() {
    samples.fill(0.0)
    recent.fill(0.0)
    cursor = 0
    detected = false
    rms = 0.0
  }
}
