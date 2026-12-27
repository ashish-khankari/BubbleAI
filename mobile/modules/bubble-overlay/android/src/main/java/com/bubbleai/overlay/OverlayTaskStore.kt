package com.bubbleai.overlay

import android.app.NotificationManager
import android.content.ContentValues
import android.content.Context
import android.database.DatabaseUtils
import android.database.sqlite.SQLiteDatabase
import android.util.Log
import java.io.File
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

/** The overlay owns the complete voice transaction, even when React Native is running. */
internal class OverlayTaskStore(private val context: Context) {
  data class Change(val before: ContentValues?, val after: ContentValues?) {
    val row get() = after ?: checkNotNull(before)
    val id get() = row.getAsString("id")
    fun reversed() = Change(after, before)
  }

  data class Plan(
    val transcript: String, val intent: String, val changes: List<Change>,
    val title: String, val delay: Long = 0, val choices: List<ContentValues> = emptyList(),
    val defaultMode: String = "smart", val basic:Boolean=false,
    val owner:String?=null,val follow:Boolean=false
  )

  // Expo's default location is files/SQLite, not Android's databases directory.
  // Never create a second database or let Android delete the user's file on an open error.
  private fun database(): SQLiteDatabase = SQLiteDatabase.openDatabase(
    File(context.filesDir, "SQLite/bubble_ai_v1.db").absolutePath, null,
    SQLiteDatabase.OPEN_READWRITE or SQLiteDatabase.ENABLE_WRITE_AHEAD_LOGGING or
      SQLiteDatabase.NO_LOCALIZED_COLLATORS,
    { throw IllegalStateException("Cannot open task database") }
  )

  private fun rows(db: SQLiteDatabase, where: String, vararg args: String): List<ContentValues> =
    db.rawQuery("SELECT * FROM tasks WHERE $where", args).use { cursor ->
      buildList {
        while (cursor.moveToNext()) add(ContentValues().also {
          DatabaseUtils.cursorRowToContentValues(cursor, it)
        })
      }
    }

  private fun setting(db: SQLiteDatabase, key: String, fallback: String): String =
    db.rawQuery("SELECT value FROM settings WHERE key=?", arrayOf(key)).use {
      if (it.moveToFirst()) it.getString(0) else fallback
    }

  fun alertProfile(taskId: String): AlertProfile = database().use { db ->
    val test = taskId == "__test__"
    val row = if (test) null else rows(db, "id=?", taskId).singleOrNull()
    val locale = setting(db, "uiLanguage", "auto").let {
      if (it == "auto") setting(db, "language", "mixed").take(2) else it
    }.takeIf { it == "mr" || it == "hi" } ?: "en"
    val lead = row?.getAsInteger("reminder_minutes_before")
    AlertProfile(
      mode = AlertProfile.resolve(row?.getAsString("alert_mode"), setting(db, "alertMode", "smart"),
        row?.getAsString("priority"), row?.getAsString("category")),
      tone = setting(db, "alertTone", "sunrise"),
      progressive = setting(db, "progressiveAlerts", "true") == "true",
      cards = setting(db, "reminderCards", "true") == "true",
      locale = locale,
      speech = setting(db, "announcementLanguage", "auto").takeIf { it != "auto" } ?: locale,
      lead = lead ?: setting(db, "reminderLeadMinutes", "15").toIntOrNull() ?: 15,
      customLead = lead != null,
      due = validateDue(row?.getAsString("due"))?.toInstant()?.toEpochMilli(),
      closed = !test && (row == null || row.getAsString("status") == "completed" || row.getAsString("due") == null)
    )
  }

  private fun ContentValues.ref() = JSONObject().put("id", getAsString("id"))
    .put("title", getAsString("title")).put("status", getAsString("status"))
    .put("due", getAsString("due") ?: JSONObject.NULL)

  @Volatile private var recent: JSONObject? = null
  private var sent = emptyMap<String, ContentValues>()

  fun refresh(config: JSONObject) = database().use { db ->
    val open = rows(db, "needs_review=0 AND status!='completed' ORDER BY updated_at DESC LIMIT 50")
    sent = open.associateBy { it.getAsString("id") }
    config.put("tasks", JSONArray(open.map { it.ref() }))
    val last = listOfNotNull(recent, config.optJSONObject("recent")).maxByOrNull { it.optLong("expiresAt") }
    config.put("recent", last?.takeIf { sent.containsKey(it.optString("id")) })
    Unit
  }

  private fun JSONObject.stringOrNull(key: String): String? =
    if (isNull(key)) null else (get(key) as String).trim()

  private fun titleKey(value: String) = value.trim().lowercase().replace(Regex("\\s+"), " ")

  private fun validateDue(value: String?): OffsetDateTime? = value?.let {
    OffsetDateTime.parse(it).also { date -> require(date.year in 2020..2100) }
  }

  fun prepare(transcript: String, response: JSONObject): Plan = database().use { db ->
    val zone = ZoneId.of(setting(db, "timezone", "Asia/Kolkata"))
    val now = Instant.now()
    val stamp = DateTimeFormatter.ISO_INSTANT.format(Instant.ofEpochMilli(now.toEpochMilli()))
    val intent = response.getString("intent")
    val tasks = response.getJSONArray("tasks")
    val confidence = (response.get("confidence") as Number).toDouble()
    require(confidence in 0.0..1.0)
    val clarify = response.getBoolean("needs_clarification")
    val changes = mutableListOf<Change>()
    var review = intent != "create_task"
    fun day(due: String?) = validateDue(due)?.atZoneSameInstant(zone)?.toLocalDate()
    fun describe(row: ContentValues): String {
      val due = validateDue(row.getAsString("due"))?.atZoneSameInstant(zone)
      val date = due?.format(DateTimeFormatter.ofPattern("EEE, d MMM yyyy · h:mm a"))
      val lead = row.getAsInteger("reminder_minutes_before")
      val repeat = row.getAsString("recurrence")?.takeUnless { it == "none" }
      return listOfNotNull(row.getAsString("title"), date, repeat,
        lead?.takeIf { due != null && it > 0 }?.let { "−$it min" }).joinToString(" · ")
    }
    fun target(id: String): ContentValues {
      val current = rows(db, "id=? AND status!='completed'", id).single()
      check(current.getAsString("updated_at") == sent[id]?.getAsString("updated_at"))
      return current
    }
    if (intent == "create_task") {
      require(!clarify && response.isNull("target") && tasks.length() in 1..5)
      val open = rows(db, "status!='completed'")
      val seen = mutableSetOf<String>()
      for (i in 0 until tasks.length()) {
        val task = tasks.getJSONObject(i)
        val title = (task.get("title") as String).trim()
        val due = task.stringOrNull("due")
        val date = validateDue(due)
        val priority = task.getString("priority")
        val category = task.optString("category", "personal")
        val recurrence = task.optString("recurrence", "none")
        val notes = task.stringOrNull("notes")
        val lead = if (task.isNull("reminder_minutes_before")) null else {
          val number = task.get("reminder_minutes_before") as Number
          require(due != null && number.toInt() in 0..10080 && number.toDouble() == number.toInt().toDouble())
          number.toInt()
        }
        require(title.length in 1..120 && (notes?.length ?: 0) <= 240 && task.has("due"))
        require(priority in listOf("low","normal","high"))
        require(category in listOf("personal","work","errands","calls","health","bills"))
        require(recurrence in listOf("none","daily","weekdays","weekly","monthly"))
        if (date != null && !date.toInstant().isAfter(now.plusSeconds(10)) ||
          date == null && recurrence != "none" || !seen.add(titleKey(title))) review = true
        val duplicate = open.firstOrNull { existing ->
          titleKey(existing.getAsString("title")) == titleKey(title) &&
            day(existing.getAsString("due")) == day(due) &&
            changes.none { it.id == existing.getAsString("id") }
        }
        if (duplicate != null) review = true
        val row = duplicate?.let { ContentValues(it) } ?: ContentValues().apply {
          put("id", UUID.randomUUID().toString())
          put("created_at", stamp)
          put("status", "pending")
          put("title", title)
        }
        row.apply {
          put("priority", priority)
          put("category", category)
          if (duplicate == null || recurrence != "none") put("recurrence", recurrence)
          if (notes != null) put("notes", notes)
          if (lead != null) put("reminder_minutes_before", lead)
          put("due", due)
          put("raw_transcript", transcript)
          put("updated_at", stamp)
          put("needs_review", 0)
        }
        changes.add(Change(duplicate, row))
      }
    } else {
      require(tasks.length() == 0 && intent in listOf("update_status", "delete_task", "reschedule"))
      if (clarify) {
        val ids = response.getJSONArray("candidate_task_ids")
        val candidates = (0 until ids.length()).map { ids.getString(it) }.distinct().map(::target)
        require(candidates.size in 2..5)
        return@use Plan(transcript, intent, emptyList(), "", choices = candidates)
      }
      val patch = response.getJSONObject("target")
      val before = target(patch.getString("task_id"))
      val after = if (intent == "delete_task") null else ContentValues(before).apply {
        var status = patch.stringOrNull("new_status")
        var due = patch.stringOrNull("new_due")
        // Use the same visible default as the in-app stale-task revival preview.
        if ((status == "pending" || intent == "reschedule") &&
          validateDue(before.getAsString("due"))?.toInstant()?.isBefore(now) == true) {
          status = "pending"
          if (due == null) {
            val today = now.atZone(zone).toLocalDate()
            val evening = today.atTime(18, 0).atZone(zone)
            val next = if (evening.toInstant() >= now.plusSeconds(900)) evening
              else today.plusDays(1).atTime(9, 0).atZone(zone)
            due = next.format(DateTimeFormatter.ISO_OFFSET_DATE_TIME)
          }
        }
        require(if (intent == "update_status") status != null else due != null)
        if (due != null) {
          validateDue(due)
          put("due", due)
        }
        if (status != null) {
          require(status in listOf("pending", "in_progress", "completed"))
          put("status", status)
          if (status == "completed") put("completed_at", stamp)
        }
        put("updated_at", stamp)
      }
      changes.add(Change(before, after))
      if (after?.getAsString("status") == "completed") {
        nextOccurrence(after, zone, now)?.let { changes.add(Change(null, it)) }
      }
    }
    val language = BubbleOverlayState.getLanguage(context)
    val preview = changes.joinToString("\n") {
      val prefix = when {
        it.before == null || it.after == null -> ""
        intent == "update_status" -> it.row.getAsString("status").replace('_', ' ') + " · "
        else -> when (language) {
          "mr-IN" -> "बदल · "
          "hi-IN" -> "बदलें · "
          else -> "Update · "
        }
      }
      prefix + describe(it.row)
    }
    Plan(transcript, intent, changes, preview, VoiceSavePolicy.delay(tasks.length(), confidence, review),
      defaultMode = setting(db, "alertMode", "smart"), owner=AssistantBridge.state(context).optString("owner"))
  }

  fun basic(text:String):Plan {
    val due=HeadlessDueParser.extractDueMillis(text)?.let {
      Instant.ofEpochMilli(it).atZone(ZoneId.systemDefault()).withNano(0).format(DateTimeFormatter.ISO_OFFSET_DATE_TIME)
    }
    val title=if(due==null) text else HeadlessDueParser.cleanTitle(text).ifBlank{text}
    val item=JSONObject().put("title",title.take(120)).put("priority","normal").put("due",due?:JSONObject.NULL)
    val result=prepare(text,JSONObject().put("intent","create_task").put("confidence",0.0)
      .put("needs_clarification",false).put("tasks",JSONArray().put(item)))
    return result.copy(delay=0,basic=true)
  }

  private fun nextOccurrence(row: ContentValues, zone: ZoneId, now: Instant): ContentValues? {
    val anchor = validateDue(row.getAsString("due"))?.atZoneSameInstant(zone) ?: return null
    var step = 0L
    var next = anchor
    do {
      step++
      next = when (row.getAsString("recurrence")) {
        "daily" -> anchor.plusDays(step)
        "weekdays" -> next.plusDays(1).let { if (it.dayOfWeek.value > 5) it.plusDays(8L - it.dayOfWeek.value) else it }
        "weekly" -> anchor.plusWeeks(step)
        "monthly" -> anchor.plusMonths(step)
        else -> return null
      }
    } while (!next.toInstant().isAfter(now))
    return ContentValues(row).apply {
      put("id", UUID.randomUUID().toString())
      put("status", "pending")
      put("created_at", row.getAsString("updated_at"))
      putNull("completed_at")
      put("due", next.format(DateTimeFormatter.ISO_OFFSET_DATE_TIME))
    }
  }

  /** Re-ask the AI with just the chosen task. Never guess the requested change. */
  fun reparse(transcript: String, tapMs: Long, original: Plan? = null, selected: ContentValues? = null): Plan {
    val config = checkNotNull(VoiceSettings.read(context))
    if (selected == null) refresh(config)
    val endpoint = config.getString("endpoint")
    require(endpoint.endsWith("/parseAudio"))
    val zone = config.getString("timezone")
    val now = Instant.ofEpochMilli(tapMs).atZone(ZoneId.of(zone)).withNano(0)
    val body = JSONObject().put("transcript", transcript)
      .put("now_iso", now.format(DateTimeFormatter.ISO_OFFSET_DATE_TIME))
      .put("timezone", zone).put("language", BubbleOverlayState.getLanguage(context))
      .put("purpose", "command")
      .put("open_tasks", if (selected != null) JSONArray().put(selected.ref()) else config.getJSONArray("tasks"))
    if (selected != null) body.put("recent_task_id", selected.getAsString("id"))
    else config.optJSONObject("recent")?.takeIf { it.optLong("expiresAt") > tapMs }?.let {
      body.put("recent_task_id", it.getString("id"))
    }
    val url = java.net.URL(endpoint.removeSuffix("/parseAudio") + "/parseVoice")
    val connection = url.openConnection() as javax.net.ssl.HttpsURLConnection
    try {
      connection.instanceFollowRedirects = false
      connection.requestMethod = "POST"
      connection.connectTimeout = 6000
      connection.readTimeout = 18000
      connection.doOutput = true
      connection.setRequestProperty("Content-Type", "application/json")
      connection.setRequestProperty("X-Install-Id", config.getString("installId"))
      AssistantBridge.authorize(context,connection)
      connection.outputStream.use { it.write(body.toString().toByteArray()) }
      check(connection.responseCode == 200)
      val result = JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
      if (selected != null) check(result.getString("intent") == original?.intent && !result.getBoolean("needs_clarification") &&
        result.getJSONObject("target").getString("task_id") == selected.getAsString("id"))
      return prepare(transcript, result).copy(delay = 0)
    } finally { connection.disconnect() }
  }

  // A local overview needs no AI call or access to the app underneath.
  fun overview():List<ContentValues> = database().use{db->
    val zone=ZoneId.of(setting(db,"timezone","Asia/Kolkata"))
    val tomorrow=java.time.LocalDate.now(zone).plusDays(1).atStartOfDay(zone).toInstant()
    rows(db,"status!='completed'").filter { row->
      val time=validateDue(row.getAsString("due"))?.toInstant()
      time!=null && time<tomorrow
    }.sortedBy { validateDue(it.getAsString("due"))?.toInstant() }
  }

  /** Notification actions work without JS or a voice connection. */
  fun applyNotification(id: String, snoozeUntil: Long?, version:String?=null) {
    val change = database().use { db ->
      val before = rows(db, "id=? AND status!='completed'", id).singleOrNull() ?: return
      if(version!=null)check(before.getAsString("updated_at")==version)
      val zone = ZoneId.of(setting(db, "timezone", "Asia/Kolkata"))
      val now = Instant.ofEpochMilli(System.currentTimeMillis())
      val after = ContentValues(before).apply {
        put("updated_at", now.toString())
        if (snoozeUntil == null) {
          put("status", "completed")
          put("completed_at", now.toString())
        } else {
          put("status", "pending")
          put("due", Instant.ofEpochMilli(snoozeUntil).atZone(zone).format(DateTimeFormatter.ISO_OFFSET_DATE_TIME))
        }
      }
      val rows = mutableListOf(Change(before, after))
      if (snoozeUntil == null) nextOccurrence(after, zone, now)?.let { rows.add(Change(null, it)) }
      Plan("", if (snoozeUntil == null) "done" else "snooze", rows, "")
    }
    commit(change, false)
  }

  // A whole utterance and its Undo are each atomic. Never overwrite intervening edits.
  fun commit(plan: Plan, undo: Boolean, tapMs: Long = 0): String = database().use { db ->
    val changes = if (undo) plan.changes.map { it.reversed() } else plan.changes
    require(changes.isNotEmpty())
    val lead = setting(db, "reminderLeadMinutes", "15").toIntOrNull() ?: 15
    val language = setting(db, "uiLanguage", "auto").let {
      if (it == "auto") BubbleOverlayState.getLanguage(context).take(2) else it
    }
    val alarms = changes.associate { it.id to reminders(it.after, lead, language).filter { item ->
      plan.intent != "snooze" || item.kind == "due"
    } }
    val zone = ZoneId.of(setting(db, "timezone", "Asia/Kolkata"))
    db.beginTransactionNonExclusive()
    try {
      // Check again under the write lock in case another window saved during the countdown.
      if (!undo && plan.delay > 0) {
        val open = rows(db, "status!='completed'")
        fun day(row: ContentValues) = validateDue(row.getAsString("due"))?.atZoneSameInstant(zone)?.toLocalDate()
        for (change in changes) {
          check(open.none { titleKey(it.getAsString("title")) == titleKey(change.row.getAsString("title")) &&
            day(it) == day(change.row) })
        }
      }
      for (change in changes) {
        val existing = rows(db, "id=?", change.id).singleOrNull()
        check((existing == null) == (change.before == null) &&
          existing?.getAsString("updated_at") == change.before?.getAsString("updated_at"))
        val row = change.after
        if (row == null) {
          check(db.delete("tasks", "id=?", arrayOf(change.id)) == 1)
        } else {
          row.put("notification_id", if (alarms.getValue(change.id).isEmpty()) null else "native:${change.id}")
          if (existing == null) db.insertOrThrow("tasks", null, row)
          else check(db.update("tasks", row, "id=?", arrayOf(change.id)) == 1)
        }
      }
      if (tapMs > 0 && !undo) {
        val timestamp = Instant.now().toString()
        fun event(type: String, elapsed: Long? = null) {
          db.insertOrThrow("tester_events", null, ContentValues().apply {
            put("event_type", type)
            put("created_at", timestamp)
            put("duration_ms", elapsed)
          })
        }
        if (plan.intent == "create_task") changes.filter { it.before == null }.forEach { event("task_created") }
        event("tap_to_saved", (System.currentTimeMillis() - tapMs).coerceAtLeast(0L))
      }
      db.setTransactionSuccessful()
    } finally { db.endTransaction() }

    val id = changes.singleOrNull()?.after?.takeIf { !undo && plan.intent != "snooze" && it.getAsString("status") != "completed" }
      ?.getAsString("id")
    recent = JSONObject().put("id", id ?: "").put("expiresAt", System.currentTimeMillis() + 120000)
    var warning = ""
    for ((taskId, items) in alarms) {
      try {
        if (items.isEmpty()) TaskReminderScheduler.cancelForTask(context, taskId)
        else {
          TaskReminderScheduler.dismissNotificationForTask(context, taskId)
          val armed = TaskReminderScheduler.scheduleForTask(context, taskId, items, snoozed = plan.intent == "snooze")
          val manager = context.getSystemService(NotificationManager::class.java)
          if (!armed) warning = "Check reminders in Bubble"
          else if (!manager.areNotificationsEnabled() ||
            items.any { manager.getNotificationChannel(it.channelId)?.importance == NotificationManager.IMPORTANCE_NONE })
            warning = "Enable notifications in Android Settings"
          else if (!TaskReminderScheduler.canScheduleExactAlarms(context))
            warning = "Allow exact alarms for on-time alerts"
        }
      } catch (e: Exception) {
        Log.w("BubbleOverlay", "Reminder update failed", e)
        warning = "Check reminders in Bubble"
      }
    }
    BubbleOverlayState.emitBridgeEvent(context, "tasks_changed") { putExtra("recentTaskId", id ?: "") }
    warning
  }

  private fun reminders(row: ContentValues?, defaultLead: Int, lang: String): List<TaskReminderScheduler.ScheduledReminder> {
    if (row == null || row.getAsString("status") == "completed") return emptyList()
    val due = validateDue(row.getAsString("due"))?.toInstant()?.toEpochMilli() ?: return emptyList()
    val now = System.currentTimeMillis()
    if (due <= now) return emptyList()
    val id = row.getAsString("id")
    val lead = row.getAsInteger("reminder_minutes_before") ?: defaultLead
    fun tr(en: String, hi: String, mr: String) = when (lang) { "hi" -> hi; "mr" -> mr; else -> en }
    val dueTitle = tr("Task due", "काम का समय", "कामाची वेळ")
    fun reminder(kind: String, time: Long, title: String, channel: String) =
      TaskReminderScheduler.ScheduledReminder("$id::$kind::$time", id, kind, title,
        row.getAsString("title"), time, channel, tr("Done", "पूरा", "पूर्ण"), "+15m", "+1h", dueTitle)
    return buildList {
      val early = due - lead * 60000L
      if (lead > 0 && early > now + 10000) add(reminder("upcoming", early,
        tr("Due in $lead min", "$lead मिनट में", "$lead मिनिटांत"), TaskReminderScheduler.CHANNEL_UPCOMING))
      add(reminder("due", due, dueTitle, TaskReminderScheduler.CHANNEL_DUE))
    }
  }
}
