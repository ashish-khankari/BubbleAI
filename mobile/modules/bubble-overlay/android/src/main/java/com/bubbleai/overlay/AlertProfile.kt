package com.bubbleai.overlay

/** Decisions are shared by app-created and floating mic tasks. AI supplies priority and category. */
internal data class AlertProfile(
  val mode: String = "standard",
  val tone: String = "sunrise",
  val progressive: Boolean = true,
  val cards: Boolean = true,
  val locale: String = "en",
  val speech: String = "en",
  val lead: Int = 15,
  val customLead: Boolean = false,
  val due: Long? = null,
  val closed: Boolean = false
) {
  companion object {
    fun resolve(override: String?, default: String, priority: String?, category: String?): String {
      val choice = override ?: default
      if (choice in listOf("gentle", "standard", "important", "voice", "silent")) return choice
      return when {
        priority == "low" -> "gentle"
        priority == "high" || category in listOf("health", "bills") -> "important"
        category == "errands" -> "gentle"
        else -> "standard"
      }
    }
  }

  val escalates get() = progressive && mode !in listOf("gentle", "silent")
  fun extraMinutes(snoozed: Boolean): List<Int> = buildList {
    if (escalates) {
      // An explicit voice lead (including "only at the time") takes precedence.
      if (!snoozed && !customLead && lead > 5) add(-5)
      add(5)
      add(15)
    }
  }

  fun tr(en: String, hi: String, mr: String) = when (locale) {
    "hi" -> hi
    "mr" -> mr
    else -> en
  }

  fun sound(kind: String): String = when {
    mode == "silent" -> "silent"
    kind == "near" -> "double"
    kind == "upcoming" || mode == "voice" -> "gentle"
    else -> mode
  }
}
