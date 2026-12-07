import React, { useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { COLORS, MIN_TOUCH_TARGET, RADII, SPACING } from "../constants/theme";
import { useApp } from "../context/AppContext";
import { AppIcon } from "./AppIcon";

interface Props {
  bubbleRunning: boolean;
  onEnableBubble: () => void;
  onTryExample?: (exampleText: string) => void;
}

export function EmptyState({
  bubbleRunning,
  onEnableBubble,
  onTryExample,
}: Props) {
  const { t, uiLocale } = useApp();
  const breath = useSharedValue(1);

  useEffect(() => {
    breath.value = withRepeat(
      withTiming(1.08, { duration: 1800, easing: Easing.inOut(Easing.sin) }),
      -1,
      true
    );
  }, [breath]);

  const orbStyle = useAnimatedStyle(() => ({
    transform: [{ scale: breath.value }],
  }));

  const examples =
    uiLocale === "hi"
      ? [
          "कल शाम 5 बजे बिजली का बिल भरना है",
          "आज रात 9 बजे स्विमिंग जाना है याद दिला देना",
          "27 जनवरी 2027 को पासपोर्ट रिन्यू करना है",
        ]
      : uiLocale === "mr"
      ? [
          "उद्या सकाळी 9 वाजता दूध आणायचे आहे",
          "आज संध्याकाळी 7 वाजता जिमला जायचे आहे आठवण करून दे",
          "27 जानेवारी 2027 ला पासपोर्ट रिन्यू करायचे आहे",
        ]
      : [
          "I am going for swimming please remind me at 9 pm",
          "Call the electrician tomorrow at 5",
          "Renew passport on 27 Jan 2027",
        ];

  return (
    <View style={styles.container}>
      <View style={styles.heroCard}>
        <Animated.View style={[styles.orbGlow, orbStyle]}>
          <View style={styles.orbInner}>
            <AppIcon name="mic" size={26} color={COLORS.accent} />
          </View>
        </Animated.View>

        <Text style={styles.title}>{t.emptyTitle}</Text>
        <Text style={styles.body}>
          {bubbleRunning ? t.emptyBodyRunning : t.emptyBodyStopped}
        </Text>

        {!bubbleRunning && (
          <Pressable
            onPress={onEnableBubble}
            accessibilityRole="button"
            accessibilityLabel={t.enableFloatingMic}
            style={({ pressed }) => [
              styles.ctaBtn,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Text style={styles.ctaText}>{t.enableFloatingMic}</Text>
          </Pressable>
        )}
      </View>

      <Text style={styles.tryLabel}>
        {uiLocale === "hi"
          ? "बोलकर देखें या टैप करें"
          : uiLocale === "mr"
          ? "बोलून पहा किंवा टॅप करा"
          : "Try saying — or tap to test"}
      </Text>

      <View style={styles.examples}>
        {examples.map((ex, i) => (
          <Pressable
            key={i}
            onPress={() => onTryExample?.(ex)}
            disabled={!onTryExample}
            style={({ pressed }) => [
              styles.examplePill,
              pressed && { opacity: 0.72 },
            ]}
          >
            <Text style={styles.exampleQuote}>“{ex}”</Text>
            {onTryExample && (
              <AppIcon
                name="chevron-forward"
                size={15}
                color={COLORS.textMuted}
              />
            )}
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingTop: SPACING.sm,
    paddingBottom: 120,
  },
  heroCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xxl,
    padding: SPACING.xl,
    alignItems: "center",
    marginBottom: SPACING.xl,
  },
  orbGlow: {
    width: 72,
    height: 72,
    borderRadius: 28,
    backgroundColor: COLORS.accentSoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SPACING.md,
  },
  orbInner: {
    width: 52,
    height: 52,
    borderRadius: 20,
    backgroundColor: COLORS.accentContainer,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 22,
    fontWeight: "700",
    letterSpacing: -0.5,
    textAlign: "center",
    marginBottom: 6,
  },
  body: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
    maxWidth: 290,
  },
  ctaBtn: {
    marginTop: SPACING.lg,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: SPACING.xl,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    justifyContent: "center",
    alignItems: "center",
  },
  ctaText: {
    color: COLORS.onAccent,
    fontSize: 15,
    fontWeight: "700",
  },
  tryLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.3,
    textTransform: "uppercase",
    marginBottom: SPACING.sm,
    paddingHorizontal: 4,
  },
  examples: {
    gap: 8,
  },
  examplePill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 14,
    gap: SPACING.sm,
  },
  exampleQuote: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
});
