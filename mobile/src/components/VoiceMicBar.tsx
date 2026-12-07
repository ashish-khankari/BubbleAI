import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, Vibration, View } from "react-native";
import { AppIcon } from "./AppIcon";
import type { LanguageMode } from "../types";
import { COLORS, MIN_TOUCH_TARGET, RADII, SPACING } from "../constants/theme";
import { pickBestAlternative } from "../domain/transcriptNormalizer";
import { useApp } from "../context/AppContext";
import {
  abortInAppSpeechRecognition,
  requestMicrophonePermission,
  startInAppSpeechRecognition,
  stopInAppSpeechRecognition,
  useSpeechRecognitionEvent,
} from "../services/speechRecognition";

interface Props {
  language: LanguageMode;
  openTaskTitles?: string[];
  onTranscriptComplete: (transcript: string, tapTimestampMs: number) => void;
}

const SILENCE_AUTO_STOP_MS = 2600;
const INITIAL_NO_SPEECH_MS = 7000;

export function VoiceMicBar({
  language,
  openTaskTitles = [],
  onTranscriptComplete,
}: Props) {
  const { t } = useApp();
  const [listening, setListening] = useState(false);
  const [micReady, setMicReady] = useState(false);
  const [partial, setPartial] = useState("");
  const [volumeLevel, setVolumeLevel] = useState(0); // 0..1 normalized
  const [errorText, setErrorText] = useState<string | null>(null);

  const tapMsRef = useRef<number>(0);
  const latestTextRef = useRef<string>("");
  const deliveredRef = useRef<boolean>(false);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = () => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  };

  const resetSilenceWatchdog = (delayMs = SILENCE_AUTO_STOP_MS) => {
    clearTimer();
    silenceTimerRef.current = setTimeout(() => {
      if (latestTextRef.current.trim()) {
        stopInAppSpeechRecognition();
      } else {
        abortInAppSpeechRecognition();
        setListening(false);
        setMicReady(false);
        setVolumeLevel(0);
        setErrorText(t.noSpeechDetected);
      }
    }, delayMs);
  };

  useSpeechRecognitionEvent("audiostart", () => {
    setMicReady(true);
    try {
      Vibration.vibrate(15);
    } catch {
      // Ignore if vibrator unavailable
    }
    resetSilenceWatchdog(INITIAL_NO_SPEECH_MS);
  });

  useSpeechRecognitionEvent("speechstart", () => {
    setMicReady(true);
    resetSilenceWatchdog(SILENCE_AUTO_STOP_MS + 1000);
  });

  useSpeechRecognitionEvent("volumechange", (event) => {
    const raw = typeof event.value === "number" ? event.value : -2;
    const normalized = Math.max(0, Math.min(1, (raw + 2) / 12));
    setVolumeLevel(normalized);
    // Keep the watchdog alive while steady speech energy is present
    if (raw > 3.5 && latestTextRef.current.trim()) {
      resetSilenceWatchdog(SILENCE_AUTO_STOP_MS);
    }
  });

  useSpeechRecognitionEvent("result", (event) => {
    const alts = (event.results ?? []).map((r) => ({
      transcript: r.transcript ?? "",
      confidence: r.confidence,
    }));
    const text = event.isFinal
      ? pickBestAlternative(alts)
      : (alts[0]?.transcript ?? "").trim();
    if (!text) return;

    latestTextRef.current = text;
    setPartial(text);
    setErrorText(null);
    resetSilenceWatchdog(SILENCE_AUTO_STOP_MS);

    if (event.isFinal && !deliveredRef.current) {
      deliveredRef.current = true;
      clearTimer();
      setListening(false);
      setMicReady(false);
      setVolumeLevel(0);
      setPartial("");
      onTranscriptComplete(text, tapMsRef.current);
    }
  });

  useSpeechRecognitionEvent("end", () => {
    clearTimer();
    setListening(false);
    setMicReady(false);
    setVolumeLevel(0);
    if (!deliveredRef.current && latestTextRef.current.trim()) {
      deliveredRef.current = true;
      const finalTxt = latestTextRef.current.trim();
      setPartial("");
      onTranscriptComplete(finalTxt, tapMsRef.current);
    }
  });

  useSpeechRecognitionEvent("error", (event) => {
    clearTimer();
    setListening(false);
    setMicReady(false);
    setVolumeLevel(0);
    if (!deliveredRef.current && latestTextRef.current.trim()) {
      deliveredRef.current = true;
      const rescued = latestTextRef.current.trim();
      setPartial("");
      onTranscriptComplete(rescued, tapMsRef.current);
      return;
    }
    setErrorText(
      event.error === "not-allowed" ? t.micPermissionNeeded : t.retryMic
    );
  });

  useEffect(() => () => clearTimer(), []);

  const handlePress = async () => {
    if (listening) {
      stopInAppSpeechRecognition();
      return;
    }

    setErrorText(null);
    const granted = await requestMicrophonePermission();
    if (!granted) {
      setErrorText(t.micPermissionNeeded);
      return;
    }

    tapMsRef.current = Date.now();
    latestTextRef.current = "";
    deliveredRef.current = false;
    setPartial("");
    setMicReady(false);
    setVolumeLevel(0);
    setListening(true);

    try {
      startInAppSpeechRecognition(language, openTaskTitles);
      resetSilenceWatchdog(INITIAL_NO_SPEECH_MS);
    } catch {
      setListening(false);
      setMicReady(false);
      setErrorText("Speech service unavailable on this device.");
    }
  };

  const barMultipliers = [0.55, 1.0, 0.8, 0.45];

  return (
    <View style={styles.bar}>
      <Pressable
        onPress={handlePress}
        accessibilityRole="button"
        accessibilityLabel={listening ? "Finish speaking" : "Speak a task"}
        style={styles.promptArea}
      >
        {listening ? (
          <View>
            <View style={styles.liveHeader}>
              <View style={styles.eqRow}>
                {barMultipliers.map((mult, idx) => (
                  <View
                    key={idx}
                    style={[
                      styles.eqBar,
                      {
                        height: Math.round(
                          4 + Math.max(0.15, volumeLevel) * 11 * mult
                        ),
                      },
                    ]}
                  />
                ))}
              </View>
              <Text style={styles.liveLabel}>
                {micReady ? `${t.listeningLabel} · ${language}` : t.startingMic}
              </Text>
            </View>
            <Text
              style={[styles.promptText, partial ? styles.partialActive : null]}
              numberOfLines={2}
            >
              {partial || (micReady ? t.speakNow : t.holdOn)}
            </Text>
          </View>
        ) : errorText ? (
          <Text style={styles.errorText} numberOfLines={2}>
            {errorText}
          </Text>
        ) : (
          <View>
            <Text style={styles.promptTitle}>{t.speakTaskTitle}</Text>
            <Text style={styles.promptSub} numberOfLines={1}>
              {t.speakTaskSub}
            </Text>
          </View>
        )}
      </Pressable>

      <Pressable
        onPress={handlePress}
        accessibilityRole="button"
        accessibilityLabel={
          listening ? "Stop listening" : "Speak a task using microphone"
        }
        style={({ pressed }) => [
          styles.micCircle,
          listening && styles.micCircleActive,
          pressed && styles.micCirclePressed,
        ]}
      >
        <AppIcon
          name={listening ? "stop" : "mic"}
          size={listening ? 20 : 22}
          color={COLORS.onAccent}
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.borderStrong,
    paddingLeft: SPACING.lg,
    paddingRight: 8,
    paddingVertical: 8,
    minHeight: 66,
    gap: SPACING.md,
  },
  promptArea: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: "center",
  },
  promptTitle: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: "500",
  },
  promptSub: {
    color: COLORS.textMuted,
    fontSize: 13,
    marginTop: 1,
  },
  liveHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 2,
  },
  eqRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    height: 15,
  },
  eqBar: {
    width: 2.5,
    borderRadius: 1.5,
    backgroundColor: COLORS.accent,
  },
  liveLabel: {
    color: COLORS.accentText,
    fontSize: 12,
    fontWeight: "500",
  },
  promptText: {
    color: COLORS.textSecondary,
    fontSize: 15,
    lineHeight: 20,
  },
  partialActive: {
    color: COLORS.textPrimary,
  },
  errorText: {
    color: COLORS.warning,
    fontSize: 13,
    lineHeight: 18,
  },
  micCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  micCircleActive: {
    backgroundColor: COLORS.accentPressed,
  },
  micCirclePressed: {
    transform: [{ scale: 0.95 }],
  },
});
