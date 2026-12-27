package com.bubbleai.overlay

import android.content.Context
import android.graphics.Color
import android.os.Build
import android.util.AtomicFile
import android.view.HapticFeedbackConstants
import android.view.View
import java.io.File
import java.time.LocalTime
import org.json.JSONArray

// Let Android honour the device's touch feedback setting and actuator strength.
internal fun View.paperFeedback(confirm: Boolean = false) {
  performHapticFeedback(if (confirm && Build.VERSION.SDK_INT >= 30)
    HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.CLOCK_TICK)
}

internal class OverlayPaper(val night: Boolean) {
  private fun ink(day: String, dark: String) = Color.parseColor(if (night) dark else day)
  val surface = ink("#FDFAF1","#101D35")
  val raised = ink("#F6ECD9","#253953")
  val border = ink("#D4CAB7","#43526B")
  val text = ink("#15233E","#FFF3D8")
  val secondary = ink("#40485B","#E0E6F1")
  val muted = ink("#596073","#C2CCDF")
  val inverse = ink("#FFFAEE","#14223D")
  val danger = ink("#B2291C","#FF9B86")
  val success = ink("#167267","#85DFCA")
  val successSoft = ink("#DCF1E8","#183C43")
  val accent = ink("#B13815","#FFB17C")

  companion object {
    // The overlay lives in a separate process. Cache only the sky's colour
    // change times, never coordinates, and don't wake the service for them.
    private fun file(context: Context) = AtomicFile(File(context.cacheDir, "overlay-paper.json"))
    fun save(context: Context, times: List<Double>) {
      val data = JSONArray(times.map { it.toLong() }).toString().toByteArray()
      val target = file(context)
      val stream = target.startWrite()
      try {
        stream.write(data)
        target.finishWrite(stream)
      } catch (error: Exception) {
        target.failWrite(stream)
        throw error
      }
    }

    fun current(context: Context): OverlayPaper {
      val now = System.currentTimeMillis()
      val night = runCatching {
        val times = JSONArray(String(file(context).readFully()))
        require(now in times.getLong(0)..times.getLong(times.length()-1))
        var dark = times.getLong(1) == 1L
        for (i in 2 until times.length()-1) {
          if (times.getLong(i) > now) break
          dark = !dark
        }
        dark
      }.getOrElse { LocalTime.now().hour !in 6..18 }
      return OverlayPaper(night)
    }
  }
}
