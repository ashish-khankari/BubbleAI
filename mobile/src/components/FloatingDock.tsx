import {paperStyles} from "./usePaper";
import React, { useEffect, useState } from "react";
import {Feedback} from "./Feedback";
import {BubbleOverlay} from "bubble-overlay";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  Easing, FadeInDown, FadeOut, useReducedMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { RADII, SPACING } from "../constants/theme";
import { useApp } from "../context/AppContext";
import { useVoiceCapture } from "./VoiceMicBar";
import { AppIcon, type AppIconName } from "./AppIcon";
import { ConfirmationCard } from "./ConfirmationCard";
import { VoiceSky } from "./VoiceSky";
import { VoiceStudio } from "./VoiceStudio";
import { UndoToast } from "./UndoToast";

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
  const [COLORS, styles] = useStyles();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const enter = reduced ? undefined : FadeInDown.duration(220).easing(Easing.out(Easing.cubic));
  const {
    settings,
    t,
    uiLocale,
    pendingConfirmation,
    undoEntry,
    commitPendingConfirmation,
    cancelPendingConfirmation,
    selectClarificationCandidate,
    triggerUndo,
  } = useApp();

  const [correction, setCorrection] = useState<string | null>(null);
  const { listening, micReady, interpreting, errorText, setErrorText, tapMsRef,
    volumeLevel, start, finish, cancel } = useVoiceCapture();

  const fabScale = useSharedValue(1);
  const pulseScale = useSharedValue(1);
  const [navWidth, setNavWidth] = useState(0);
  const position = useSharedValue(state.index);
  const tabWidth = Math.max(0,navWidth - 12) / state.routes.length;
  useEffect(() => {
    position.value = reduced ? state.index : withSpring(state.index, {damping:22, stiffness:255, overshootClamping:true});
  }, [state.index, position, reduced]);
  const glider = useAnimatedStyle(() => ({
    transform:[{translateX:position.value * tabWidth}],
  }));

  useEffect(() => {
    if (listening && !reduced) {
      pulseScale.value = withRepeat(
        withTiming(1.36, { duration: 1100, easing: Easing.out(Easing.cubic) }),
        -1,
        false
      );
    } else {
      pulseScale.value = 1;
    }
  }, [listening, pulseScale, reduced]);

  const fabAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: fabScale.value }],
  }));

  const pulseAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulseScale.value }],
    opacity: listening ? Math.max(0.05, 0.45 - (pulseScale.value - 1) * 1.2) : 0,
  }));

  const handleMicPress = async () => {
    if (listening) return finish();
    if (!pendingConfirmation && correction === null) await start();
  };

  const bottomOffset = Math.max(insets.bottom, 10) + 6;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.dockOverlay, { paddingBottom: bottomOffset }]}
    >
      {correction !== null && (
        <VoiceStudio initial={correction} close={() => setCorrection(null)} />
      )}
      {interpreting && !pendingConfirmation && (
        <Animated.View entering={enter} accessibilityLiveRegion="polite" style={[styles.listenSheet,styles.errorRow]}>
          <Feedback kind="working"/>
          <Text style={styles.message}>
            {{en:"Gemini is checking your request…",hi:"Gemini आपकी बात समझ रहा है…",mr:"Gemini तुमचं म्हणणं समजून घेत आहे…"}[uiLocale]}
          </Text>
        </Animated.View>
      )}
      {/* Floating Confirmation Card above dock when speaking in-app */}
      {pendingConfirmation && pendingConfirmation.source === "in_app" && (
        <Animated.View key={pendingConfirmation.id} entering={enter} style={styles.sheetSlot}>
          <ConfirmationCard key={pendingConfirmation.id}
            pending={pendingConfirmation}
            onCorrect={() => {
              setCorrection(pendingConfirmation.transcript);
              cancelPendingConfirmation();
            }}
            timezone={settings.timezone}
            onSaveNow={(id,modes) => {
              commitPendingConfirmation(id,modes).catch(() => setErrorText({
                en:"Couldn't confirm the change. Check your tasks.",
                hi:"बदलाव की पुष्टि नहीं हुई। अपने काम जाँचें।",
                mr:"बदलाची खात्री झाली नाही. तुमची कामे तपासा.",
              }[uiLocale]));
            }}
            onCancel={cancelPendingConfirmation}
            onSelectCandidate={(cid, tid) => {
              selectClarificationCandidate(cid, tid).catch(() => {});
            }}
          />
        </Animated.View>
      )}

      {/* Live Voice Listening Sheet */}
      {listening && (
        <VoiceSky cancel={cancel} finish={finish}
          ready={micReady} text="" level={volumeLevel} start={tapMsRef.current}/>
      )}
      {errorText && !listening && !interpreting && !pendingConfirmation && (
        <Animated.View entering={enter} accessibilityLiveRegion="polite" style={styles.listenSheet}>
          <View style={styles.errorRow}>
            <Feedback kind="error"/>
            <Text style={styles.errorText}>{errorText}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t.cancel} onPress={() => setErrorText(null)} style={styles.cancelListenBtn}>
              <AppIcon name="close" size={16} color={COLORS.textSecondary} />
            </Pressable>
          </View>
        </Animated.View>
      )}

      {/* Floating Undo Toast */}
      {undoEntry && !pendingConfirmation && !listening && (
        <Animated.View key={undoEntry.id} entering={enter} exiting={reduced?undefined:FadeOut.duration(125)} style={styles.sheetSlot}>
          <UndoToast
            entry={undoEntry}
            onUndo={() => {
              triggerUndo().catch(() => {});
            }}
          />
        </Animated.View>
      )}

      {/* Sliding navigation and voice capture */}
      <View style={styles.dockRow}>
        <View style={styles.navPill} onLayout={event => setNavWidth(event.nativeEvent.layout.width)}>
          <Animated.View pointerEvents="none" style={[styles.indicator,{width:tabWidth},glider]} />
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
                BubbleOverlay.feedback();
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
                  pressed && !isFocused && { opacity: 0.72 },
                ]}
              >
                <AppIcon
                  name={iconName}
                  size={20}
                  color={isFocused ? COLORS.accentText : COLORS.textMuted}
                />
                <Text
                  style={[
                    styles.tabLabel,
                    isFocused && styles.tabLabelActive,
                  ]}
                  numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Voice capture */}
        <View style={styles.fabWrap}>
          <Animated.View
            pointerEvents="none"
            style={[styles.fabPulseRing, pulseAnimStyle]}
          />
          <Animated.View style={fabAnimStyle}>
            <Pressable
              disabled={interpreting || Boolean(pendingConfirmation)}
              onPress={() => handleMicPress().catch(() => setErrorText(t.retryMic))}
              onLongPress={() => {
                if (!listening && !interpreting && !pendingConfirmation) setCorrection("");
              }}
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
              <AppIcon name={listening ? "stop" : "mic"} size={27} color="#FFFAEE" />
            </Pressable>
          </Animated.View>
        </View>
      </View>
    </View>
  );
}

const useStyles = paperStyles(COLORS => StyleSheet.create({
  dockOverlay: {
    backgroundColor: COLORS.bg,
    paddingTop: 10,
    paddingHorizontal: SPACING.lg,
  },
  sheetSlot: {
    marginBottom: SPACING.sm,
  },
  message:{flex:1,fontFamily:"ManropeSemi",fontSize:14,lineHeight:21,color:COLORS.textPrimary},
  listenSheet: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.specular,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    marginBottom: SPACING.sm,
    elevation: 6,
  },
  cancelListenBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.surfaceHigh,
    alignItems: "center",
    justifyContent: "center",
  },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  errorText: {
    flex: 1,
    color: COLORS.textPrimary,
    fontFamily: "Manrope", fontSize: 14,
    lineHeight: 21,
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
    elevation: 4,
  },
  tabItem: {
    flex: 1,
    height: "100%",
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    paddingHorizontal: 1,
  },
  indicator: {
    position:"absolute", left:5, top:5, bottom:5, borderRadius:27,
    backgroundColor:COLORS.accentSoft, borderWidth:1, borderColor:COLORS.border,
  },
  tabLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontFamily: "ManropeSemi",
  },
  tabLabelActive: {
    color: COLORS.textPrimary,
    fontFamily: "ManropeSemi",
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
    borderRadius: 32,
    backgroundColor: "#E64D1E",
  },
  micFab: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "#E64D1E",
    alignItems: "center",
    justifyContent: "center",
    elevation: 6, borderWidth:2,borderColor:"#FFF6E7",borderBottomWidth:4,borderBottomColor:"#9A3218",
  },
  micFabActive: {
    backgroundColor: COLORS.danger,
  },
}));
