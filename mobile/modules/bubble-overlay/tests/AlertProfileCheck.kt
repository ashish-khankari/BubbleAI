package com.bubbleai.overlay

// Standalone JVM test. Compile together with AlertProfile.kt and run AlertProfileCheckKt.
fun main() {
  val standard = AlertProfile()
  check(standard.extraMinutes(false) == listOf(-5, 5, 15))
  check(standard.copy(lead = 0).extraMinutes(false) == listOf(5, 15))
  check(standard.copy(lead = 5).extraMinutes(false) == listOf(5, 15))
  check(standard.copy(customLead = true).extraMinutes(false) == listOf(5, 15))
  check(standard.extraMinutes(true) == listOf(5, 15))
  check(standard.copy(progressive = false).extraMinutes(false).isEmpty())
  check(standard.sound("upcoming") == "gentle")
  check(standard.sound("near") == "double")
  check(standard.sound("due") == "standard")
  check(standard.copy(mode = "voice").sound("due") == "gentle")
  check(standard.copy(mode = "important").sound("final") == "important")
  for (mode in listOf("silent", "gentle")) {
    check(standard.copy(mode = mode).extraMinutes(false).isEmpty())
    check(standard.copy(mode = mode).sound("due") == mode)
  }
  check(AlertProfile.resolve(null, "smart", "normal", "errands") == "gentle")
  check(AlertProfile.resolve(null, "smart", "normal", "work") == "standard")
  check(AlertProfile.resolve(null, "smart", "normal", "bills") == "important")
  check(AlertProfile.resolve(null, "smart", "high", "errands") == "important")
  check(AlertProfile.resolve(null, "smart", "low", "health") == "gentle")
  check(AlertProfile.resolve("silent", "voice", "high", "health") == "silent")
  check(AlertProfile.resolve(null, "gentle", "high", "work") == "gentle")
  println("PASS: reminder stages, quiet modes, snooze, category, priority and overrides")
}
