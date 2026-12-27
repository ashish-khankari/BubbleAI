package com.bubbleai.overlay

import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.sin
import kotlin.random.Random

// Standalone JVM check. Pass optional 16kHz mono PCM16 speech fixtures as filenames.
fun main(args: Array<String>) {
  val silence = ShortArray(VoiceClip.FRAME)
  fun tone(freq: Int, amplitude: Int) = ShortArray(VoiceClip.FRAME) {
    (sin(2 * PI * freq * it / VoiceClip.RATE) * amplitude).toInt().toShort()
  }
  fun VoiceClip.frame(block: ShortArray) = add(block, block.size)
  val empty = VoiceClip()
  check(!empty.hasSpeech)
  repeat(140) {
    empty.frame(silence)
    check(!empty.hasSpeech)
  }
  check(empty.finished)
  val random = Random(42)
  val noise = VoiceClip()
  repeat(140) {
    val amplitude = random.nextInt(160, 1900)
    noise.frame(ShortArray(VoiceClip.FRAME) { random.nextInt(-amplitude, amplitude).toShort() })
    check(!noise.hasSpeech)
  }
  check(noise.finished)
  val taps = VoiceClip()
  repeat(6) {
    taps.frame(tone(220, 4000))
    taps.frame(tone(220, 1600))
    repeat(15) { taps.frame(silence) }
    check(!taps.hasSpeech)
  }
  for (hz in listOf(60, 120, 220, 440)) {
    val hum = VoiceClip()
    repeat(60) { hum.frame(tone(hz, 1250)) }
    check(!hum.hasSpeech)
  }
  val quiet = VoiceClip()
  for (volume in listOf(150, 220, 375, 200, 150)) quiet.frame(tone(260, volume))
  check(quiet.hasSpeech)
  repeat(51) { quiet.frame(silence) }
  check(!quiet.finished)
  quiet.frame(silence)
  check(quiet.finished)
  quiet.clear()
  check(!quiet.hasSpeech && quiet.wav().size == 44)
  repeat(410) { quiet.frame(tone(260, if (it % 2 == 0) 300 else 550)) }
  check(quiet.finished && quiet.wav().size == 640044)
  for (path in args) {
    val data = File(path).readBytes()
    val pcm = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
    val clip = VoiceClip()
    val chunk = ShortArray(357) // Deliberately split analyser frames.
    while (pcm.hasRemaining()) {
      check(!clip.finished)
      val n = minOf(chunk.size, pcm.remaining())
      pcm.get(chunk, 0, n)
      clip.add(chunk, n)
    }
    check(clip.hasSpeech) { "Missed speech in ${File(path).name}" }
    check(clip.wav().copyOfRange(44, data.size + 44).contentEquals(data))
  }
  println("Passed silence, ambient noise, taps, hum, quiet voice, pause, cap, clearing and ${args.size} speech recordings")
}
