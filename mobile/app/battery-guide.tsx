import React, { useEffect, useState } from "react";
import {
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { AppIcon } from "../src/components/AppIcon";
import { BubbleOverlay, isBubbleOverlayAvailable } from "bubble-overlay";
import {
  COLORS,
  MIN_TOUCH_TARGET,
  RADII,
  SPACING,
} from "../src/constants/theme";

interface OemGuide {
  id: string;
  brand: string;
  matchKeys: string[];
  steps: string[];
}

const OEM_GUIDES: OemGuide[] = [
  {
    id: "xiaomi",
    brand: "Xiaomi · Redmi · Poco",
    matchKeys: ["xiaomi", "redmi", "poco"],
    steps: [
      "Settings → Apps → Manage apps → Bubble AI.",
      "Turn on Autostart.",
      "Battery saver → No restrictions.",
      "Other permissions → Display pop-up windows while running in the background.",
    ],
  },
  {
    id: "samsung",
    brand: "Samsung",
    matchKeys: ["samsung"],
    steps: [
      "Settings → Apps → Bubble AI → Battery → Unrestricted.",
      "Device Care → Battery → Background usage limits → Never auto sleeping apps → add Bubble AI.",
    ],
  },
  {
    id: "oneplus",
    brand: "OnePlus",
    matchKeys: ["oneplus"],
    steps: [
      "Settings → Apps → App management → Bubble AI → Battery usage.",
      "Turn on Allow background activity and Allow auto-launch.",
    ],
  },
  {
    id: "oppo",
    brand: "Oppo",
    matchKeys: ["oppo"],
    steps: [
      "Settings → Apps → App management → Bubble AI → Battery usage.",
      "Enable Allow background activity and Allow auto-launch.",
    ],
  },
  {
    id: "realme",
    brand: "Realme",
    matchKeys: ["realme"],
    steps: [
      "Settings → Apps → App management → Bubble AI → Battery usage.",
      "Enable Allow foreground activity, Allow background activity, and Allow auto-launch.",
    ],
  },
  {
    id: "vivo",
    brand: "Vivo · iQOO",
    matchKeys: ["vivo", "iqoo"],
    steps: [
      "Settings → Battery → Background power consumption management → High background power usage.",
      "iManager → App manager → Autostart → enable Bubble AI.",
    ],
  },
];

export default function BatteryGuideScreen() {
  const router = useRouter();
  const [manufacturer, setManufacturer] = useState("android");
  const [ignoringBattery, setIgnoringBattery] = useState(false);

  const checkStatus = async () => {
    if (!isBubbleOverlayAvailable) return;
    const [mfr, ignoring] = await Promise.all([
      BubbleOverlay.getDeviceManufacturer(),
      BubbleOverlay.isIgnoringBatteryOptimizations(),
    ]);
    setManufacturer(mfr || "android");
    setIgnoringBattery(ignoring);
  };

  useEffect(() => {
    checkStatus().catch(() => {});
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") checkStatus().catch(() => {});
    });
    return () => sub.remove();
  }, []);

  const sortedGuides = [...OEM_GUIDES].sort((a, b) => {
    const aMatch = a.matchKeys.some((k) => manufacturer.includes(k)) ? 1 : 0;
    const bMatch = b.matchKeys.some((k) => manufacturer.includes(k)) ? 1 : 0;
    return bMatch - aMatch;
  });

  const formattedBrand =
    manufacturer.charAt(0).toUpperCase() + manufacturer.slice(1);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={styles.backBtn}
        >
          <AppIcon name="arrow-back" size={21} color={COLORS.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Background setup</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.summaryGroup}>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Phone</Text>
            <Text style={styles.summaryValue}>{formattedBrand}</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Unrestricted battery</Text>
            <Text
              style={[
                styles.summaryValue,
                { color: ignoringBattery ? COLORS.success : COLORS.warning },
              ]}
            >
              {ignoringBattery ? "Allowed" : "Restricted"}
            </Text>
          </View>

          {!ignoringBattery && (
            <View style={styles.ctaWrap}>
              <Pressable
                onPress={() => {
                  BubbleOverlay.requestIgnoreBatteryOptimizations().catch(
                    () => {}
                  );
                }}
                accessibilityRole="button"
                accessibilityLabel="Allow unrestricted background usage"
                style={styles.primaryBtn}
              >
                <Text style={styles.primaryBtnText}>
                  Allow unrestricted background
                </Text>
              </Pressable>
            </View>
          )}
        </View>

        <Text style={styles.sectionLabel}>Manufacturer settings</Text>

        {sortedGuides.map((guide) => {
          const isDetected = guide.matchKeys.some((k) =>
            manufacturer.includes(k)
          );
          return (
            <View key={guide.id} style={styles.oemGroup}>
              <View style={styles.oemHeader}>
                <Text style={styles.oemTitle}>{guide.brand}</Text>
                {isDetected && (
                  <Text style={styles.detectedLabel}>This device</Text>
                )}
              </View>
              {guide.steps.map((step, i) => (
                <Text key={i} style={styles.stepText}>
                  {i + 1}. {step}
                </Text>
              ))}
              <Pressable
                onPress={() => {
                  BubbleOverlay.openBatteryOptimizationSettings(guide.id).catch(
                    () => {}
                  );
                }}
                accessibilityRole="button"
                accessibilityLabel={`Open ${guide.brand} settings`}
                style={styles.oemLink}
              >
                <Text style={styles.oemLinkText}>Open system page</Text>
                <AppIcon
                  name="open-outline"
                  size={15}
                  color={COLORS.textSecondary}
                />
              </Pressable>
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  backBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    justifyContent: "center",
    alignItems: "center",
  },
  headerTitle: {
    color: COLORS.textPrimary,
    fontSize: 18,
    fontWeight: "600",
    marginLeft: 2,
  },
  content: {
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.xxl,
  },
  summaryGroup: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.borderStrong,
    overflow: "hidden",
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    minHeight: 46,
    paddingHorizontal: SPACING.lg,
  },
  summaryLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  summaryValue: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: "500",
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.border,
    marginLeft: SPACING.lg,
  },
  ctaWrap: {
    padding: SPACING.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
  },
  primaryBtn: {
    minHeight: 44,
    borderRadius: RADII.md,
    backgroundColor: COLORS.accent,
    justifyContent: "center",
    alignItems: "center",
  },
  primaryBtnText: {
    color: COLORS.onAccent,
    fontSize: 14,
    fontWeight: "600",
  },
  sectionLabel: {
    color: COLORS.textMuted,
    fontSize: 13,
    fontWeight: "500",
    marginTop: SPACING.xl,
    marginBottom: SPACING.sm,
  },
  oemGroup: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.borderStrong,
    padding: SPACING.lg,
    marginBottom: SPACING.md,
  },
  oemHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.sm,
  },
  oemTitle: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: "500",
  },
  detectedLabel: {
    color: COLORS.accentText,
    fontSize: 12,
    fontWeight: "500",
  },
  stepText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 20,
    marginBottom: 3,
  },
  oemLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: SPACING.sm,
    paddingTop: SPACING.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
    minHeight: 36,
  },
  oemLinkText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "500",
  },
});
