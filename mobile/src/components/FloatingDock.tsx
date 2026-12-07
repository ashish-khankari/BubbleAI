import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, Vibration, View } from "react-native";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { COLORS, RADII, SPACING } from "../constants/theme";
import { useApp } from "../context/AppContext";
import { pickBestAlternative } from "../domain/transcriptNormalizer";
import {
  abortInAppSpeechRecognition,
  requestMicrophonePermission,
  startInAppSpeechRecognition,
  stopInAppSpeechRecognition,
  useSpeechRecognitionEvent,
} from "../services/speechRecognition";
import { AppIcon, type AppIconName } from "./AppIcon";
import { ConfirmationCard } from "./ConfirmationCard";
import { UndoToast } from "./UndoToast";

const SILENCE_AUTO_STOP_MS = 2600;
const INITIAL_NO_SPEECH_MS = 7000;

const TAB_META: Record<string, { icon: AppIconName }> = {
  index: { icon: "checkmark-circle-outline" },
  schedule: { icon: "calendar-outline" },
  focus: { icon: "compass-outline" },
};

export function FloatingDock({
  state,
  descriptors,
  navigation,
}: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const {
    tasks,
    settings,
    t,
    pendingConfirmation,
    undoEntry,
    handleSpokenTranscript,
    commitPendingConfirmation,
    cancelPendingConfirmation,
    selectClarificationCandidate,
    triggerUndo,
    openTaskEditor,
  } = useApp();

  const [listening, setListening] = useState(false);
  const [micReady, setMicReady] = useState(false);
  const [partial, setPartial] = useState("");
  const [volumeLevel, setVolumeLevel] = useState(0);
  const [errorText, setErrorText] = useState<string | null>(null);

  const tapMsRef = useRef<number>(0);
  const latestTextRef = useRef<string>("");
  const deliveredRef = useRef<boolean>(false);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fabScale = useSharedValue(1);
  const pulseScale = useSharedValue(1);
  const pulseOpacity = useSharedValue(0);

  const openTaskTitles = useMemo(
    () =>
      tasks
        .filter((item) => item.status !== "completed")
        .slice(0, 25)
        .map((item) => item.title),
    [tasks]
  );

  useEffect(() => {
    if (listening) {
      pulseScale.value = withRepeat(
        withTiming(1.36, { duration: 1100, easing: Easing.out(Easing.cubic) }),
        -1,
        false
      );
      pulseOpacity.value = withRepeat(
        withTiming(0, { duration: 1100, easing: Easing.out(Easing.cubic) }),
        -1,
        false
      );
    } else {
      pulseScale.value = 1;
      pulseOpacity.value = 0;
    }
  }, [listening, pulseOpacity, pulseScale]);

  const fabAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: fabScale.value }],
  }));

  const pulseAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulseScale.value }],
    opacity: listening ? Math.max(0.05, 0.45 - (pulseScale.value - 1) * 1.2) : 0,
  }));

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
      // ignore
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
      handleSpokenTranscript(text, "in_app", tapMsRef.current).catch(() => {});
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
      handleSpokenTranscript(finalTxt, "in_app", tapMsRef.current).catch(
        () => {}
      );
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
      handleSpokenTranscript(rescued, "in_app", tapMsRef.current).catch(
        () => {}
      );
      return;
    }
    setErrorText(
      event.error === "not-allowed" ? t.micPermissionNeeded : t.retryMic
    );
  });

  useEffect(() => () => clearTimer(), []);

  useEffect(() => {
    if (!errorText) return;
    const hide = setTimeout(() => setErrorText(null), 4000);
    return () => clearTimeout(hide);
  }, [errorText]);

  const handleMicPress = async () => {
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
      startInAppSpeechRecognition(settings.language, openTaskTitles);
      resetSilenceWatchdog(INITIAL_NO_SPEECH_MS);
    } catch {
      setListening(false);
      setMicReady(false);
      setErrorText("Speech service unavailable on this device.");
    }
  };

  const handleCancelListening = () => {
    clearTimer();
    deliveredRef.current = true;
    latestTextRef.current = "";
    abortInAppSpeechRecognition();
    setListening(false);
    setMicReady(false);
    setVolumeLevel(0);
    setPartial("");
  };

  const handleEditPending = async (confirmationId: string) => {
    const saved = await commitPendingConfirmation(confirmationId);
    if (saved) {
      const found = tasks.find((item) => item.id === saved.id) ?? {
        ...saved,
        isStale: false,
      };
      openTaskEditor(found);
    }
  };

  const eqMultipliers = [0.42, 0.78, 1.0, 0.88, 0.96, 0.68, 0.4];
  const bottomOffset = Math.max(insets.bottom, 10) + 6;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.dockOverlay, { paddingBottom: bottomOffset }]}
    >
      {/* Floating Confirmation Card above dock when speaking in-app */}
      {pendingConfirmation && pendingConfirmation.source === "in_app" && (
        <View style={styles.sheetSlot}>
          <ConfirmationCard
            pending={pendingConfirmation}
            timezone={settings.timezone}
            onSaveNow={(id) => {
              commitPendingConfirmation(id).catch(() => {});
            }}
            onEdit={(id) => {
              handleEditPending(id).catch(() => {});
            }}
            onCancel={cancelPendingConfirmation}
            onSelectCandidate={(cid, tid) => {
              selectClarificationCandidate(cid, tid).catch(() => {});
            }}
          />
        </View>
      )}

      {/* Live Voice Listening Sheet */}
      {(listening || errorText) && (
        <View style={styles.listenSheet}>
          {listening ? (
            <>
              <View style={styles.listenTop}>
                <View style={styles.eqRow}>
                  {eqMultipliers.map((mult, idx) => (
                    <View
                      key={idx}
                      style={[
                        styles.eqBar,
                        {
                          height: Math.round(
                            5 + Math.max(0.18, volumeLevel) * 18 * mult
                          ),
                        },
                      ]}
                    />
                  ))}
                </View>
                <Text style={styles.listenLabel}>
                  {micReady
                    ? `${t.listeningLabel} · ${settings.language}`
                    : t.startingMic}
                </Text>
                <Pressable
                  onPress={handleCancelListening}
                  accessibilityRole="button"
                  accessibilityLabel={t.cancel}
                  style={styles.cancelListenBtn}
                >
                  <AppIcon name="close" size={16} color={COLORS.textSecondary} />
                </Pressable>
              </View>
              <Text
                style={[
                  styles.listenTranscript,
                  !partial && styles.listenTranscriptMuted,
                ]}
                numberOfLines={3}
              >
                {partial || (micReady ? t.speakNow : t.holdOn)}
              </Text>
            </>
          ) : (
            <View style={styles.errorRow}>
              <Text style={styles.errorText}>{errorText}</Text>
              <Pressable
                onPress={() => setErrorText(null)}
                style={styles.cancelListenBtn}
              >
                <AppIcon name="close" size={16} color={COLORS.textSecondary} />
              </Pressable>
            </View>
          )}
        </View>
      )}

      {/* Floating Undo Toast */}
      {undoEntry && (
        <View style={styles.sheetSlot}>
          <UndoToast
            entry={undoEntry}
            onUndo={() => {
              triggerUndo().catch(() => {});
            }}
          />
        </View>
      )}

      {/* Unified Floating Pill Nav + Expressive Squircle Voice Mic FAB */}
      <View style={styles.dockRow}>
        <View style={styles.navPill}>
          {state.routes.map((route, idx) => {
            const { options } = descriptors[route.key];
            const isFocused = state.index === idx;
            const label =
              typeof options.title === "string" ? options.title : route.name;
            const iconName = TAB_META[route.name]?.icon ?? "checkmark-circle-outline";

            const onPress = () => {
              const event = navigation.emit({
                type: "tabPress",
                target: route.key,
                canPreventDefault: true,
              });
              if (!isFocused && !event.defaultPrevented) {
                navigation.navigate(route.name);
              }
            };

            return (
              <Pressable
                key={route.key}
                onPress={onPress}
                accessibilityRole="tab"
                accessibilityState={{ selected: isFocused }}
                accessibilityLabel={label}
                style={({ pressed }) => [
                  styles.tabItem,
                  isFocused && styles.tabItemActive,
                  pressed && !isFocused && { opacity: 0.72 },
                ]}
              >
                <AppIcon
                  name={iconName}
                  size={20}
                  color={isFocused ? COLORS.accent : COLORS.textMuted}
                />
                <Text
                  style={[
                    styles.tabLabel,
                    isFocused && styles.tabLabelActive,
                  ]}
                  numberOfLines={1}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Expressive Squircle Voice Mic FAB */}
        <View style={styles.fabWrap}>
          <Animated.View
            pointerEvents="none"
            style={[styles.fabPulseRing, pulseAnimStyle]}
          />
          <Animated.View style={fabAnimStyle}>
            <Pressable
              onPress={handleMicPress}
              onPressIn={() => {
                fabScale.value = withSpring(0.92, { damping: 16, stiffness: 320 });
              }}
              onPressOut={() => {
                fabScale.value = withSpring(1, { damping: 14, stiffness: 260 });
              }}
              accessibilityRole="button"
              accessibilityLabel={
                listening ? "Stop listening" : t.speakTaskTitle
              }
              style={[styles.micFab, listening && styles.micFabActive]}
            >
              <AppIcon
                name={listening ? "stop" : "mic"}
                size={listening ? 22 : 25}
                color={COLORS.onAccent}
              />
            </Pressable>
          </Animated.View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dockOverlay: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: SPACING.lg,
  },
  sheetSlot: {
    marginBottom: SPACING.sm,
  },
  listenSheet: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.specular,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    marginBottom: SPACING.sm,
    elevation: 14,
  },
  listenTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 8,
  },
  eqRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    height: 24,
  },
  eqBar: {
    width: 3,
    borderRadius: 2,
    backgroundColor: COLORS.accent,
  },
  listenLabel: {
    flex: 1,
    color: COLORS.accentText,
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.2,
  },
  cancelListenBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceHigh,
    alignItems: "center",
    justifyContent: "center",
  },
  listenTranscript: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: "500",
    lineHeight: 23,
  },
  listenTranscriptMuted: {
    color: COLORS.textSecondary,
    fontWeight: "400",
  },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  errorText: {
    flex: 1,
    color: COLORS.warning,
    fontSize: 13,
    lineHeight: 18,
  },
  dockRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  navPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.surface,
    borderRadius: 32,
    borderWidth: 1,
    borderColor: COLORS.specular,
    padding: 5,
    height: 64,
    elevation: 12,
  },
  tabItem: {
    flex: 1,
    height: "100%",
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    paddingHorizontal: 6,
  },
  tabItemActive: {
    backgroundColor: COLORS.surfaceElevated,
  },
  tabLabel: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: "500",
  },
  tabLabelActive: {
    color: COLORS.textPrimary,
    fontWeight: "600",
  },
  fabWrap: {
    width: 64,
    height: 64,
    alignItems: "center",
    justifyContent: "center",
  },
  fabPulseRing: {
    position: "absolute",
    width: 64,
    height: 64,
    borderRadius: 24,
    backgroundColor: COLORS.accent,
  },
  micFab: {
    width: 64,
    height: 64,
    borderRadius: 24,
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
    elevation: 14,
  },
  micFabActive: {
    backgroundColor: COLORS.accentPressed,
    borderRadius: 20,
  },
});
