package com.bubbleai.overlay

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.io.RandomAccessFile
import org.json.JSONObject

// The overlay runs in another process. Lock the read/modify/write across both
// processes and never store an ID, a time, a title or an exception message.
object ReminderDiagnostics {
  private val events = setOf("reminder_scheduled", "reminder_inexact", "reminder_posted",
    "reminder_late", "reminder_failed", "reminder_missed", "reminder_blocked", "overlay_crash")

  fun record(context: Context, event: String) {
    if (event in events) update(context, event, false, false)
  }

  fun snapshot(context: Context, drain: Boolean, reset: Boolean) =
    update(context, null, drain, reset)

  @Synchronized private fun update(context: Context, event: String?, drain: Boolean, reset: Boolean): String =
    runCatching {
      val dir = context.noBackupFilesDir
      RandomAccessFile(File(dir, "metrics.lock"), "rw").channel.use { channel ->
        channel.lock().use {
          val file = AtomicFile(File(dir, "metrics.json"))
          if (reset) {
            file.delete()
            return@runCatching "{}"
          }
          val data = if (!file.baseFile.exists()) JSONObject() else JSONObject(String(file.readFully(), Charsets.UTF_8))
          if (event != null) for (key in listOf("totals", "pending")) {
            val counters = data.optJSONObject(key) ?: JSONObject().also { data.put(key, it) }
            counters.put(event, counters.optLong(event) + 1L)
          }
          val result = data.toString()
          if (drain) data.remove("pending")
          if (event != null || drain) {
            val out = file.startWrite()
            try {
              out.write(data.toString().toByteArray(Charsets.UTF_8))
              file.finishWrite(out)
            } catch (err: Exception) {
              file.failWrite(out)
              throw err
            }
          }
          result
        }
      }
    }.getOrDefault("{}")
}
