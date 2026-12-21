package com.bubbleai.overlay

/** Keep in sync with mobile/src/domain/voiceSave.ts. Zero means explicit review. */
internal object VoiceSavePolicy {
  fun delay(count: Int, confidence: Double, needsReview: Boolean): Long = when {
    needsReview || confidence !in 0.9..1.0 || count !in 1..5 -> 0L
    count == 1 -> 3000L
    else -> 5000L
  }
}
