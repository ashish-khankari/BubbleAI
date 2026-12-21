package com.bubbleai.overlay

import java.util.Calendar
import java.util.Locale

/**
 * Lightweight native time extractor used ONLY when the user speaks a task into the floating
 * bubble while the main React Native process was swiped closed.
 *
 * Ensures that tasks spoken while the app is killed STILL fire an exact alarm on time,
 * even if the user never reopens the main app before the task becomes due.
 */
object HeadlessDueParser {
  private val hours = listOf(
    "एक ek one", "दोन दो don do two", "तीन teen tin three", "चार char chaar four",
    "पाच पांच पाँच pach panch paanch five", "सहा छह saha chhe six", "सात saat sat seven",
    "आठ aath ath eight", "नऊ नौ nau nav nine", "दहा दस daha das ten",
    "अकरा ग्यारह akra gyarah eleven", "बारा बारह bara barah twelve"
  ).flatMapIndexed { index, names -> names.split(" ").map { it to index + 1 } }.toMap()

  private val spokenClock = Regex(
    """(?<!\S)(?:(साडे|साढे|साढ़े|saadhe|sade|sadhe|saade|सव्वा|सवा|sava|savva|पावणे|पौने|pavne|paune)\s+)?(\d{1,2}|""" +
      hours.keys.joinToString("|") + """)\s*(?:वाजता|बजे|va?aj[a]?ta|wajta|vazta|baje|bje|ला)(?=\s|$|[.,!?।])""",
    RegexOption.IGNORE_CASE
  )

  private fun normalizeClock(raw: String): String =
    spokenClock.replace(normalizeDevanagariDigits(raw)) { match ->
      val number = match.groupValues[2].lowercase(Locale.ROOT)
      val h = hours[number] ?: number.toInt()
      when (match.groupValues[1].lowercase(Locale.ROOT)) {
        "" -> "$h बजे"
        "सव्वा", "सवा", "sava", "savva" -> "$h:15 बजे"
        "पावणे", "पौने", "pavne", "paune" -> (if (h == 1) 12 else h - 1).toString() + ":45 बजे"
        else -> "$h:30 बजे"
      }
    }

  private val IN_MINUTES_REGEX = Regex(
    """(?:in\s+(\d{1,3})\s*(?:min|mins|minute|minutes|m)\b|(\d{1,3})\s*(?:मिनट|मिनिट|मिनिटांत|मिनिटांनी|मिनट\s*में))""",
    RegexOption.IGNORE_CASE
  )

  private val IN_HOURS_REGEX = Regex(
    """(?:in\s+(\d{1,2})\s*(?:hr|hrs|hour|hours|h)\b|(\d{1,2})\s*(?:घंटे|घंटों|तास|तासात|तासांनी))""",
    RegexOption.IGNORE_CASE
  )

  fun extractDueMillis(raw: String, nowMs: Long = System.currentTimeMillis()): Long? {
    val text = normalizeClock(raw).trim()
    if (text.isEmpty()) return null
    val lower = text.lowercase(Locale.ROOT)

    // 1. "in X minutes" / "5 मिनट में" / "10 मिनिटांत"
    IN_MINUTES_REGEX.find(text)?.let { match ->
      val num = (match.groupValues[1].ifBlank { match.groupValues[2] }).toIntOrNull()
      if (num != null && num in 1..720) {
        return nowMs + num * 60_000L
      }
    }

    // 2. "in X hours" / "2 घंटे" / "1 तासात"
    IN_HOURS_REGEX.find(text)?.let { match ->
      val num = (match.groupValues[1].ifBlank { match.groupValues[2] }).toIntOrNull()
      if (num != null && num in 1..72) {
        return nowMs + num * 3_600_000L
      }
    }

    val isTomorrow = Regex("""(?:^|\s)(?:tomorrow|kal|udyaa?|कल|उद्या)(?=\s|$|[.,!?।])""").containsMatchIn(lower)
    val isMorning = lower.contains("morning") || lower.contains("subah") ||
      text.contains("सुबह") || text.contains("सकाळी") || Regex("""\bsakaali?\b|\bsakali\b""").containsMatchIn(lower)
    val isEvening = lower.contains("evening") || lower.contains("tonight") ||
      lower.contains("shaam") || lower.contains("sham") ||
      Regex("""\b(?:sandhyakaali|sandhyakali|ratri|raat|dupari|dopahar)\b|दुपारी|दोपहर""").containsMatchIn(lower) ||
      text.contains("शाम") || text.contains("संध्याकाळी") || text.contains("रात्री") || text.contains("रात")

    // 3. Explicit clock time like "at 5 pm", "10:30 am", "5 बजे", "9 वाजता"
    val explicitTimeCandidate = Regex(
      """(?:(?:at|by|around)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?|(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|बजे|वाजता))""",
      RegexOption.IGNORE_CASE
    ).find(text)

    if (explicitTimeCandidate != null) {
      val hourRaw = (explicitTimeCandidate.groupValues[1].ifBlank { explicitTimeCandidate.groupValues[4] }).toIntOrNull()
      val minRaw = (explicitTimeCandidate.groupValues[2].ifBlank { explicitTimeCandidate.groupValues[5] }).toIntOrNull() ?: 0
      val meridiem = (explicitTimeCandidate.groupValues[3].ifBlank { explicitTimeCandidate.groupValues[6] }).lowercase(Locale.ROOT)

      if (hourRaw != null && hourRaw in 0..23 && minRaw in 0..59) {
        var hour = hourRaw
        when {
          meridiem.startsWith("p") -> if (hour in 1..11) hour += 12
          meridiem.startsWith("a") -> if (hour == 12) hour = 0
          isEvening && hour in 1..11 -> hour += 12
          isMorning && hour == 12 -> hour = 0
          !isMorning && hour in 1..7 -> hour += 12
        }

        val cal = Calendar.getInstance().apply {
          timeInMillis = nowMs
          if (isTomorrow) add(Calendar.DAY_OF_YEAR, 1)
          set(Calendar.HOUR_OF_DAY, hour)
          set(Calendar.MINUTE, minRaw)
          set(Calendar.SECOND, 0)
          set(Calendar.MILLISECOND, 0)
        }
        // If no meridiem was specified and the time already passed today, try +12h (PM) or tomorrow
        if (!isTomorrow && cal.timeInMillis <= nowMs + 15_000L) {
          if (meridiem.isEmpty() && !isMorning && hour in 1..11) {
            cal.add(Calendar.HOUR_OF_DAY, 12)
          }
          if (cal.timeInMillis <= nowMs + 15_000L) {
            cal.add(Calendar.DAY_OF_YEAR, 1)
          }
        }
        return cal.timeInMillis
      }
    }

    // 4. General day-part without clock ("tomorrow morning", "tonight")
    if (isTomorrow) {
      val cal = Calendar.getInstance().apply {
        timeInMillis = nowMs
        add(Calendar.DAY_OF_YEAR, 1)
        set(Calendar.HOUR_OF_DAY, if (isEvening) 18 else 9)
        set(Calendar.MINUTE, 0)
        set(Calendar.SECOND, 0)
        set(Calendar.MILLISECOND, 0)
      }
      return cal.timeInMillis
    }

    if (isEvening) {
      val cal = Calendar.getInstance().apply {
        timeInMillis = nowMs
        set(Calendar.HOUR_OF_DAY, 19)
        set(Calendar.MINUTE, 0)
        set(Calendar.SECOND, 0)
        set(Calendar.MILLISECOND, 0)
      }
      if (cal.timeInMillis > nowMs + 60_000L) {
        return cal.timeInMillis
      }
    }

    return null
  }

  /**
   * Produces a clean, concise task title from conversational speech for headless overlay cards
   * and closed-app reminders (e.g. "I am going for swimming please remind me at 9 pm" -> "Go for swimming").
   */
  fun cleanTitle(raw: String): String {
    var s = normalizeClock(raw.trim()).replace(
      Regex("""(?<!\S)(?:कल|उद्या|आज|सुबह|शाम|सकाळी|संध्याकाळी|रात्री|दुपारी|दोपहर|udyaa?|kal|sakaali|sakali|subah|shaam|sandhyakali|ratri)(?=\s|$|[.,!?।])""", RegexOption.IGNORE_CASE),
      " "
    )
    // Strip explicit time/day suffixes for cleaner preview
    s = s.replace(
      Regex("""(?:^|\s+)(?:(?:at|by|around)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?|\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.|बजे|वाजता)|in\s+\d{1,3}\s*(?:min|mins|minute|minutes|hr|hrs|hour|hours)\b|tomorrow|tonight|today)\b""", RegexOption.IGNORE_CASE),
      " "
    )
    // Strip trailing reminder requests
    s = s.replace(
      Regex("""(?:[,;\-]\s*|\s+)(?:please\s+|pls\s+)?(?:remind\s+me|don'?t\s+let\s+me\s+forget|set\s+(?:a\s+)?reminder|yaad\s+dila\w*|aathvan\s+kar\w*|याद\s+दिला\s*\S*|आठवण\s+करून\s+दे|आठवण\s+कर)(?:\s+(?:for\s+it|about\s+it|please|pls))*\s*$""", RegexOption.IGNORE_CASE),
      ""
    )
    // Strip leading reminder/conversational prefixes
    s = s.replace(
      Regex("""^(?:please\s+|pls\s+|hey\s+|ok\s+|okay\s+|so\s+)*(?:remind\s+me(?:\s+(?:to|about|for|that))?|don'?t\s+forget\s+to|i\s+need\s+to|i\s+have\s+to|i\s+want\s+to|i\s+will|i'll|i\s+have\s+(?:a|an)\s+|create\s+(?:a\s+)?task(?:\s+to)?|add\s+(?:a\s+)?(?:task|reminder)(?:\s+to)?)\s*""", RegexOption.IGNORE_CASE),
      ""
    )
    s = s.replace(Regex("""^(?:i(?:'m|\s+am))\s+going\s+for\s+""", RegexOption.IGNORE_CASE), "Go for ")
    s = s.replace(Regex("""^(?:i(?:'m|\s+am))\s+going\s+to\s+""", RegexOption.IGNORE_CASE), "Go to ")
    s = s.replace(Regex("""\s+"""), " ").trim(' ', ',', '.', '-', ':')
    if (s.isEmpty()) s = raw.trim()
    return s.replaceFirstChar { if (it.isLowerCase()) it.titlecase(Locale.ROOT) else it.toString() }
  }

  private fun normalizeDevanagariDigits(input: String): String {
    val sb = StringBuilder(input.length)
    for (ch in input) {
      if (ch in '०'..'९') {
        sb.append(('0'.code + (ch.code - '०'.code)).toChar())
      } else {
        sb.append(ch)
      }
    }
    return sb.toString()
  }
}
