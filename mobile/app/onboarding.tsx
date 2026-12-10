import React, { useEffect, useState } from "react";
import {
  AppState,
  Linking,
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
import { useApp } from "../src/context/AppContext";
import { requestMicrophonePermission } from "../src/services/speechRecognition";
import { requestNotificationPermission } from "../src/services/notifications";
import {
  COLORS,
  MIN_TOUCH_TARGET,
  OVERLAY_PLAY_REVIEW_EXPLANATION,
  RADII,
  SPACING,
} from "../src/constants/theme";

const PRIVACY_POLICY_URL =
  "https://bubble-ai-backend.bubbleaiworkersdev.workers.dev/privacy";
const TERMS_URL =
  "https://bubble-ai-backend.bubbleaiworkersdev.workers.dev/terms";

export default function OnboardingScreen() {
  const router = useRouter();
  const {
    settings,
    permissions,
    batteryUnrestricted,
    refreshPermissions,
    requestUnrestrictedBattery,
    updateSettings,
    setBubbleEnabled,
  } = useApp();

  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [finishing, setFinishing] = useState(false);
  const [overlayAttempted, setOverlayAttempted] = useState(false);

  useEffect(() => {
    refreshPermissions().catch(() => {});
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        refreshPermissions().catch(() => {});
      }
    });
    return () => sub.remove();
  }, [refreshPermissions]);

  const handleGrantOverlay = async () => {
    setOverlayAttempted(true);
    if (isBubbleOverlayAvailable) {
      await BubbleOverlay.openOverlayPermissionSettings();
    }
  };

  const handleOpenAppInfo = async () => {
    if (isBubbleOverlayAvailable) {
      await BubbleOverlay.openAppSettings();
    }
  };

  const handleGrantMicrophone = async () => {
    const granted = await requestMicrophonePermission();
    if (!granted && isBubbleOverlayAvailable) {
      await BubbleOverlay.openAppSettings();
    }
    await refreshPermissions();
  };

  const handleGrantNotifications = async () => {
    const granted = await requestNotificationPermission();
    if (!granted && isBubbleOverlayAvailable) {
      await BubbleOverlay.openNotificationSettings();
    }
    await refreshPermissions();
  };

  const handleFinishConsent = async () => {
    setFinishing(true);
    try {
      await updateSettings({
        consentAccepted: true,
        onboardingCompleted: true,
      });
      const perms = await refreshPermissions();
      if (perms.overlay) {
        await setBubbleEnabled(true);
      }
      router.replace("/");
    } finally {
      setFinishing(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.topBar}>
        <Text style={styles.stepIndicator}>{step + 1} / 3</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {step === 0 && (
          <View>
            <Text style={styles.title}>
              Speak a task from anywhere on your phone
            </Text>
            <Text style={styles.body}>
              Bubble keeps a small movable mic button on the edge of your
              screen. Tap it while reading messages or browsing, say what you
              need to remember in English, Hindi, or Marathi, and keep going.
            </Text>

            <View style={styles.langRow}>
              {(
                [
                  { code: "en-IN", label: "English" },
                  { code: "hi-IN", label: "हिन्दी" },
                  { code: "mr-IN", label: "मराठी" },
                  { code: "mixed", label: "Mixed" },
                ] as const
              ).map((opt) => {
                const selected = settings.language === opt.code;
                return (
                  <Pressable
                    key={opt.code}
                    onPress={() => {
                      updateSettings({ language: opt.code }).catch(() => {});
                    }}
                    style={[
                      styles.langChip,
                      selected && styles.langChipSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.langChipText,
                        selected && styles.langChipTextSelected,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.noteBlock}>
              <Text style={styles.noteHeading}>Display over other apps</Text>
              <Text style={styles.noteBody}>
                {OVERLAY_PLAY_REVIEW_EXPLANATION}
              </Text>
            </View>
          </View>
        )}

        {step === 1 && (
          <View>
            <Text style={styles.title}>Permissions</Text>
            <Text style={styles.body}>
              Turn these on so the floating mic stays available and can hear you
              when tapped.
            </Text>

            <View style={styles.group}>
              <PermissionRow
                title="Display over other apps"
                description="Draws the floating mic and confirmation card."
                granted={permissions.overlay}
                actionLabel="Allow"
                onPress={handleGrantOverlay}
              />
              {!permissions.overlay && overlayAttempted && (
                <View style={styles.restrictedHint}>
                  <Text style={styles.restrictedHintText}>
                    Toggle blocked ("Restricted setting") on Android 14/15? Open
                    App Info → tap ⋮ (top-right) → Allow restricted settings,
                    then return here.
                  </Text>
                  <Pressable
                    onPress={() => {
                      handleOpenAppInfo().catch(() => {});
                    }}
                    accessibilityRole="button"
                    style={styles.restrictedBtn}
                  >
                    <Text style={styles.restrictedBtnText}>Open App Info</Text>
                  </Pressable>
                </View>
              )}
              <View style={styles.divider} />
              <PermissionRow
                title="Microphone"
                description="Transcribes speech when you tap the mic. Audio is never saved."
                granted={permissions.microphone}
                actionLabel="Allow"
                onPress={handleGrantMicrophone}
              />
              <View style={styles.divider} />
              <PermissionRow
                title="Notifications"
                description="Task reminders and quick Hide / Turn off controls."
                granted={permissions.notifications}
                actionLabel="Allow"
                onPress={handleGrantNotifications}
              />
              <View style={styles.divider} />
              <PermissionRow
                title="Unrestricted background"
                description="Keeps the floating mic open even after you close the app."
                granted={batteryUnrestricted}
                actionLabel="Allow"
                onPress={() => {
                  requestUnrestrictedBattery().catch(() => {});
                }}
              />
            </View>
          </View>
        )}

        {step === 2 && (
          <View>
            <Text style={styles.title}>How your data stays private</Text>
            <Text style={styles.body}>
              No sign-up and no cloud sync — your list lives on this phone.
            </Text>

            <View style={styles.group}>
              <InfoRow
                title="Transcripts only, never audio"
                text="Android transcribes speech on your device. Only text is parsed into a task."
              />
              <View style={styles.divider} />
              <InfoRow
                title="Local database"
                text="Tasks and reminders are stored in SQLite on this device."
              />
              <View style={styles.divider} />
              <InfoRow
                title="One-tap wipe"
                text="Delete every task, reminder, and preference anytime from Settings."
              />
            </View>

            <View style={styles.legalCard}>
              <Text style={styles.legalNotice}>
                By continuing, you agree to our Privacy Policy and Terms &amp; Conditions.
              </Text>
              <View style={styles.legalLinksRow}>
                <Pressable
                  onPress={() => {
                    Linking.openURL(PRIVACY_POLICY_URL).catch(() => {});
                  }}
                  accessibilityRole="link"
                  style={styles.legalLinkBtn}
                >
                  <Text style={styles.legalLinkText}>Privacy Policy</Text>
                  <AppIcon
                    name="chevron-forward"
                    size={14}
                    color={COLORS.accentText}
                  />
                </Pressable>
                <Pressable
                  onPress={() => {
                    Linking.openURL(TERMS_URL).catch(() => {});
                  }}
                  accessibilityRole="link"
                  style={styles.legalLinkBtn}
                >
                  <Text style={styles.legalLinkText}>Terms &amp; Conditions</Text>
                  <AppIcon
                    name="chevron-forward"
                    size={14}
                    color={COLORS.accentText}
                  />
                </Pressable>
              </View>
            </View>
          </View>
        )}
      </ScrollView>

      <View style={styles.footer}>
        {step > 0 && (
          <Pressable
            onPress={() => setStep((s) => (s - 1) as 0 | 1 | 2)}
            accessibilityRole="button"
            accessibilityLabel="Previous step"
            style={styles.backBtn}
          >
            <Text style={styles.backText}>Back</Text>
          </Pressable>
        )}

        {step < 2 ? (
          <Pressable
            onPress={() => setStep((s) => (s + 1) as 0 | 1 | 2)}
            accessibilityRole="button"
            accessibilityLabel="Continue"
            style={styles.nextBtn}
          >
            <Text style={styles.nextText}>
              {step === 1 &&
              !(
                permissions.overlay &&
                permissions.microphone &&
                permissions.notifications
              )
                ? "Skip for now"
                : "Continue"}
            </Text>
          </Pressable>
        ) : (
          <Pressable
            onPress={handleFinishConsent}
            disabled={finishing}
            accessibilityRole="button"
            accessibilityLabel="Accept and start"
            style={styles.nextBtn}
          >
            <Text style={styles.nextText}>
              {finishing ? "Starting…" : "Start using Bubble"}
            </Text>
          </Pressable>
        )}
      </View>
    </SafeAreaView>
  );
}

function PermissionRow({
  title,
  description,
  granted,
  actionLabel,
  onPress,
}: {
  title: string;
  description: string;
  granted: boolean;
  actionLabel: string;
  onPress: () => void;
}) {
  return (
    <View style={styles.permRow}>
      <View style={styles.permTextCol}>
        <Text style={styles.permTitle}>{title}</Text>
        <Text style={styles.permDesc}>{description}</Text>
      </View>
      {granted ? (
        <View style={styles.grantedMark}>
          <AppIcon name="checkmark" size={16} color={COLORS.success} />
        </View>
      ) : (
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={`${actionLabel} ${title}`}
          style={styles.allowBtn}
        >
          <Text style={styles.allowBtnText}>{actionLabel}</Text>
        </Pressable>
      )}
    </View>
  );
}

function InfoRow({ title, text }: { title: string; text: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.permTitle}>{title}</Text>
      <Text style={styles.permDesc}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  topBar: {
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xs,
  },
  stepIndicator: {
    color: COLORS.textMuted,
    fontSize: 13,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  content: {
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xxl,
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 26,
    fontWeight: "600",
    lineHeight: 33,
    letterSpacing: -0.5,
    marginBottom: SPACING.sm,
  },
  body: {
    color: COLORS.textSecondary,
    fontSize: 15,
    lineHeight: 23,
    marginBottom: SPACING.xl,
  },
  langRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: SPACING.xl,
  },
  langChip: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.borderStrong,
    justifyContent: "center",
  },
  langChipSelected: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accent,
  },
  langChipText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: "500",
  },
  langChipTextSelected: {
    color: COLORS.accentText,
  },
  noteBlock: {
    borderLeftWidth: 2,
    borderLeftColor: COLORS.borderStrong,
    paddingLeft: SPACING.md,
  },
  noteHeading: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: "500",
    marginBottom: 4,
  },
  noteBody: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 21,
  },
  group: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.borderStrong,
    overflow: "hidden",
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.border,
    marginLeft: SPACING.lg,
  },
  permRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  permTextCol: {
    flex: 1,
  },
  permTitle: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: "500",
  },
  permDesc: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 2,
  },
  grantedMark: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.successSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  allowBtn: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.borderStrong,
    justifyContent: "center",
    alignItems: "center",
  },
  allowBtnText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "500",
  },
  restrictedHint: {
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.md,
    padding: SPACING.md,
    borderRadius: RADII.md,
    backgroundColor: COLORS.warningContainer,
    gap: SPACING.sm,
  },
  restrictedHintText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  restrictedBtn: {
    alignSelf: "flex-start",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceElevated,
  },
  restrictedBtnText: {
    color: COLORS.warning,
    fontSize: 12,
    fontWeight: "600",
  },
  infoRow: {
    padding: SPACING.lg,
  },
  legalCard: {
    marginTop: SPACING.lg,
    padding: SPACING.md,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.surface,
    gap: SPACING.sm,
  },
  legalNotice: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  legalLinksRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  legalLinkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
  },
  legalLinkText: {
    color: COLORS.accentText,
    fontSize: 13,
    fontWeight: "600",
  },
  footer: {
    flexDirection: "row",
    gap: SPACING.sm,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.lg,
  },
  backBtn: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.borderStrong,
    justifyContent: "center",
    alignItems: "center",
  },
  backText: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: "500",
  },
  nextBtn: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: RADII.md,
    backgroundColor: COLORS.accent,
    justifyContent: "center",
    alignItems: "center",
  },
  nextText: {
    color: COLORS.onAccent,
    fontSize: 15,
    fontWeight: "600",
  },
});
