import React, { useMemo } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { AppIcon } from "../../src/components/AppIcon";
import { useApp } from "../../src/context/AppContext";
import { COLORS, RADII, SPACING } from "../../src/constants/theme";
import {
  formatCountdownLabel,
  formatDueLabel,
  getWallClockParts,
} from "../../src/domain/dateParser";

export default function FocusScreen() {
  const router = useRouter();
  const {
    tasks,
    clockTick,
    settings,
    uiLocale,
    t,
    openTaskEditor,
    toggleTaskComplete,
    setTaskStatus,
    snoozeTask,
    clearAllCompleted,
  } = useApp();

  const now = useMemo(() => new Date(clockTick), [clockTick]);

  const metrics = useMemo(() => {
    const todayP = getWallClockParts(now, settings.timezone);
    let todayTotal = 0;
    let todayDone = 0;
    let overdue = 0;
    let upcoming = 0;
    let highPriority = 0;
    let doneTotal = 0;

    for (const item of tasks) {
      if (item.status === "completed") {
        doneTotal += 1;
        if (item.completedAt) {
          const cp = getWallClockParts(
            new Date(item.completedAt),
            settings.timezone
          );
          if (
            cp.year === todayP.year &&
            cp.month === todayP.month &&
            cp.day === todayP.day
          ) {
            todayDone += 1;
            todayTotal += 1;
          }
        }
        continue;
      }

      if (item.priority === "high") highPriority += 1;
      if (item.isStale) {
        overdue += 1;
      } else if (item.due) {
        const dp = getWallClockParts(new Date(item.due), settings.timezone);
        if (
          dp.year === todayP.year &&
          dp.month === todayP.month &&
          dp.day === todayP.day
        ) {
          todayTotal += 1;
        } else {
          upcoming += 1;
        }
      } else {
        todayTotal += 1;
      }
    }

    return { todayTotal, todayDone, overdue, upcoming, highPriority, doneTotal };
  }, [tasks, now, settings.timezone]);

  const upNextTask = useMemo(() => {
    const openWithDue = tasks
      .filter((item) => item.status !== "completed" && item.due)
      .sort((a, b) => Date.parse(a.due!) - Date.parse(b.due!));
    const activeInProgress = tasks.find((item) => item.status === "in_progress");
    return activeInProgress ?? openWithDue[0] ?? null;
  }, [tasks]);

  const recentCompleted = useMemo(
    () =>
      tasks
        .filter((item) => item.status === "completed")
        .sort(
          (a, b) =>
            Date.parse(b.completedAt ?? b.updatedAt) -
            Date.parse(a.completedAt ?? a.updatedAt)
        )
        .slice(0, 12),
    [tasks]
  );

  const progressPct =
    metrics.todayTotal > 0
      ? Math.round((metrics.todayDone / metrics.todayTotal) * 100)
      : 0;

  const confirmClearCompleted = () => {
    Alert.alert(t.clearCompleted, `${recentCompleted.length} ${t.filterDone}`, [
      { text: t.cancel, style: "cancel" },
      {
        text: t.delete,
        style: "destructive",
        onPress: () => {
          clearAllCompleted().catch(() => {});
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
      <View style={styles.header}>
        <View>
          <Text style={styles.kicker}>{t.todayProgress.toUpperCase()}</Text>
          <Text style={styles.screenTitle}>{t.focusTitle}</Text>
        </View>
        <Pressable
          onPress={() => router.push("/settings")}
          accessibilityRole="button"
          accessibilityLabel={t.settingsTitle}
          style={styles.circleBtn}
        >
          <AppIcon
            name="options-outline"
            size={18}
            color={COLORS.textSecondary}
          />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Daily Momentum Hero Bento Card */}
        <View style={styles.momentumCard}>
          <View style={styles.momentumTop}>
            <View>
              <Text style={styles.momentumPct}>{progressPct}%</Text>
              <Text style={styles.momentumSub}>
                {t.completedOf(metrics.todayDone, metrics.todayTotal)}
              </Text>
            </View>
            <View
              style={[
                styles.statusBadge,
                progressPct === 100 &&
                  metrics.todayTotal > 0 &&
                  styles.statusBadgeDone,
              ]}
            >
              <AppIcon
                name="checkmark"
                size={18}
                color={
                  progressPct === 100 && metrics.todayTotal > 0
                    ? COLORS.onAccent
                    : COLORS.accentText
                }
              />
            </View>
          </View>

          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${progressPct}%` },
                progressPct === 100 && { backgroundColor: COLORS.success },
              ]}
            />
          </View>
        </View>

        {/* 2x2 Tactile Bento Stat Grid */}
        <View style={styles.bentoGrid}>
          <View style={styles.bentoRow}>
            <BentoTile
              label={t.statOverdue}
              value={metrics.overdue}
              bg={metrics.overdue > 0 ? COLORS.warningContainer : COLORS.surface}
              accent={metrics.overdue > 0 ? COLORS.warning : COLORS.textPrimary}
            />
            <BentoTile
              label={t.statUpcoming}
              value={metrics.upcoming}
              bg={COLORS.infoContainer}
              accent={COLORS.info}
            />
          </View>
          <View style={styles.bentoRow}>
            <BentoTile
              label={t.statHighPriority}
              value={metrics.highPriority}
              bg={
                metrics.highPriority > 0
                  ? COLORS.accentContainer
                  : COLORS.surface
              }
              accent={
                metrics.highPriority > 0
                  ? COLORS.accentText
                  : COLORS.textPrimary
              }
            />
            <BentoTile
              label={t.statDoneTotal}
              value={metrics.doneTotal}
              bg={COLORS.successContainer}
              accent={COLORS.success}
            />
          </View>
        </View>

        {/* Up Next Focus Card */}
        <Text style={styles.sectionLabel}>{t.nextUp}</Text>
        {upNextTask ? (
          <View style={styles.upNextCard}>
            <Pressable onPress={() => openTaskEditor(upNextTask)}>
              <View style={styles.upNextTop}>
                <View
                  style={[
                    styles.upNextPill,
                    upNextTask.isStale && {
                      backgroundColor: COLORS.warningSoft,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.upNextDue,
                      upNextTask.isStale && { color: COLORS.warning },
                    ]}
                  >
                    {formatCountdownLabel(upNextTask.due, now, uiLocale) ??
                      formatDueLabel(
                        upNextTask.due,
                        now,
                        settings.timezone,
                        uiLocale
                      )}
                  </Text>
                </View>
                {upNextTask.status === "in_progress" && (
                  <View style={styles.activePill}>
                    <Text style={styles.activeTag}>{t.inProgressTag}</Text>
                  </View>
                )}
              </View>
              <Text style={styles.upNextTitle}>{upNextTask.title}</Text>
              {upNextTask.notes && (
                <Text style={styles.upNextNotes} numberOfLines={2}>
                  {upNextTask.notes}
                </Text>
              )}
            </Pressable>

            <View style={styles.upNextActions}>
              {upNextTask.status !== "in_progress" && (
                <Pressable
                  onPress={() => {
                    setTaskStatus(upNextTask.id, "in_progress").catch(() => {});
                  }}
                  style={styles.secondaryBtn}
                >
                  <Text style={styles.secondaryBtnText}>{t.startTask}</Text>
                </Pressable>
              )}
              <Pressable
                onPress={() => {
                  snoozeTask(upNextTask.id, 15).catch(() => {});
                }}
                style={styles.secondaryBtn}
              >
                <Text style={styles.secondaryBtnText}>{t.snooze15m}</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  toggleTaskComplete(upNextTask).catch(() => {});
                }}
                style={styles.primaryBtn}
              >
                <Text style={styles.primaryBtnText}>{t.markDone}</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={styles.clearCard}>
            <Text style={styles.upNextTitle}>{t.allClearTitle}</Text>
            <Text style={styles.momentumSub}>{t.allClearSub}</Text>
          </View>
        )}

        {/* Recently Completed History */}
        {recentCompleted.length > 0 && (
          <>
            <View style={styles.historyHeader}>
              <Text style={styles.sectionLabel}>{t.completedHistory}</Text>
              <Pressable onPress={confirmClearCompleted}>
                <Text style={styles.clearLink}>{t.clearCompleted}</Text>
              </Pressable>
            </View>
            <View style={styles.historyList}>
              {recentCompleted.map((item) => (
                <View key={item.id} style={styles.historyCard}>
                  <View style={styles.doneMark}>
                    <AppIcon name="checkmark" size={12} color={COLORS.onAccent} />
                  </View>
                  <Text style={styles.historyTitle} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <Pressable
                    onPress={() => {
                      toggleTaskComplete(item).catch(() => {});
                    }}
                    style={styles.reopenBtn}
                  >
                    <Text style={styles.reopenText}>{t.reopen}</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function BentoTile({
  label,
  value,
  bg,
  accent,
}: {
  label: string;
  value: number;
  bg: string;
  accent: string;
}) {
  return (
    <View style={[styles.bentoTile, { backgroundColor: bg }]}>
      <Text style={[styles.bentoValue, { color: accent }]}>{value}</Text>
      <Text style={styles.bentoLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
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
    justifyContent: "space-between",
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.md,
  },
  kicker: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1,
    marginBottom: 2,
  },
  screenTitle: {
    color: COLORS.textPrimary,
    fontSize: 34,
    fontWeight: "700",
    letterSpacing: -0.9,
  },
  circleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    paddingHorizontal: SPACING.xl,
    paddingBottom: 132,
  },
  momentumCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xxl,
    padding: SPACING.xl,
    marginBottom: SPACING.md,
  },
  momentumTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.lg,
  },
  momentumPct: {
    color: COLORS.textPrimary,
    fontSize: 42,
    fontWeight: "800",
    letterSpacing: -1.5,
  },
  momentumSub: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: 2,
  },
  statusBadge: {
    width: 48,
    height: 48,
    borderRadius: 18,
    backgroundColor: COLORS.accentContainer,
    alignItems: "center",
    justifyContent: "center",
  },
  statusBadgeDone: {
    backgroundColor: COLORS.success,
  },
  progressTrack: {
    height: 12,
    borderRadius: 6,
    backgroundColor: COLORS.surfaceElevated,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 6,
    backgroundColor: COLORS.accent,
  },
  bentoGrid: {
    gap: 10,
    marginBottom: SPACING.xl,
  },
  bentoRow: {
    flexDirection: "row",
    gap: 10,
  },
  bentoTile: {
    flex: 1,
    borderRadius: RADII.xl,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.lg,
  },
  bentoValue: {
    fontSize: 30,
    fontWeight: "800",
    letterSpacing: -0.8,
    marginBottom: 4,
  },
  bentoLabel: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: "600",
  },
  sectionLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.7,
    textTransform: "uppercase",
    marginBottom: SPACING.sm,
  },
  upNextCard: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: RADII.xxl,
    padding: SPACING.xl,
    marginBottom: SPACING.xl,
  },
  clearCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xxl,
    padding: SPACING.xl,
    marginBottom: SPACING.xl,
  },
  upNextTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: SPACING.sm,
  },
  upNextPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentContainer,
  },
  upNextDue: {
    color: COLORS.accentText,
    fontSize: 12,
    fontWeight: "700",
  },
  activePill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.successSoft,
  },
  activeTag: {
    color: COLORS.success,
    fontSize: 12,
    fontWeight: "700",
  },
  upNextTitle: {
    color: COLORS.textPrimary,
    fontSize: 21,
    fontWeight: "700",
    lineHeight: 27,
    letterSpacing: -0.3,
  },
  upNextNotes: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: 6,
    lineHeight: 20,
  },
  upNextActions: {
    flexDirection: "row",
    gap: 8,
    marginTop: SPACING.lg,
  },
  primaryBtn: {
    flex: 1,
    height: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: {
    color: COLORS.onAccent,
    fontSize: 14,
    fontWeight: "700",
  },
  secondaryBtn: {
    paddingHorizontal: 16,
    height: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceHigh,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "600",
  },
  historyHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.sm,
  },
  clearLink: {
    color: COLORS.danger,
    fontSize: 13,
    fontWeight: "600",
  },
  historyList: {
    gap: 8,
  },
  historyCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    paddingHorizontal: SPACING.md,
    paddingVertical: 12,
  },
  doneMark: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: COLORS.success,
    alignItems: "center",
    justifyContent: "center",
  },
  historyTitle: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 14,
    textDecorationLine: "line-through",
  },
  reopenBtn: {
    paddingHorizontal: 12,
    height: 32,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceElevated,
    justifyContent: "center",
  },
  reopenText: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: "600",
  },
});
