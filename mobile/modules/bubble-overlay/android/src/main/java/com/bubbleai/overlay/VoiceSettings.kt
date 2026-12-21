package com.bubbleai.overlay

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.net.URL
import org.json.JSONObject

/** Only the main process writes. A missing/corrupt consent file always means off. */
internal object VoiceSettings {
  private fun file(ctx: Context) = AtomicFile(File(ctx.noBackupFilesDir, "voice-consent-v1.json"))

  fun read(ctx: Context): JSONObject? = try {
    JSONObject(String(file(ctx).readFully(), Charsets.UTF_8)).takeIf {
      it.optBoolean("enabled") && URL(it.getString("endpoint")).protocol == "https"
    }
  } catch (_: Exception) { null }

  @Synchronized fun configure(ctx: Context, json: String) {
    val target = file(ctx)
    if (json.isEmpty()) {
      target.delete()
      check(read(ctx) == null)
      return
    }
    val settings = JSONObject(json)
    require(settings.getBoolean("enabled") && URL(settings.getString("endpoint")).protocol == "https")
    val stream = target.startWrite()
    try {
      stream.write(json.toByteArray())
      target.finishWrite(stream)
    } catch (e: Exception) {
      target.failWrite(stream)
      throw e
    }
  }
}
