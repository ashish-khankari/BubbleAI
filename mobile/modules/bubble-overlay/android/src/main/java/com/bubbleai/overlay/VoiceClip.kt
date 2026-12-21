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
  private var voiced = 0
  var level = 0f
    private set
  val hasSpeech get() = voiced >= RATE / 10 && size >= RATE / 4
  val finished get() = size >= MAX_SAMPLES ||
    (if (hasSpeech) size - lastVoice >= RATE * 26 / 10 else size >= RATE * 7)

  fun add(frame: ShortArray, count: Int) {
    val n = minOf(count, MAX_SAMPLES - size)
    if (n <= 0) return
    frame.copyInto(pcm, size, 0, n)
    size += n
    var energy = 0.0
    for (i in 0 until n) energy += frame[i].toDouble() * frame[i]
    val rms = sqrt(energy / n)
    level = (sqrt(rms / 5000.0)).toFloat().coerceIn(0f, 1f)
    if (rms >= 115) {
      lastVoice = size
      voiced += n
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

  fun clear() = pcm.fill(0)
}
