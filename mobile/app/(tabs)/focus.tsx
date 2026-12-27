import {AssistantEntry} from "../../src/components/AssistantPanel";
import {usePaperDialog} from "../../src/components/PaperDialog";
import {paperStyles} from "../../src/components/usePaper";
import {Illustration} from "../../src/components/LivingSky";
import React, { useMemo } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SkyHeader, SkyAction } from "../../src/components/SkyHeader";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { FocusClock } from "../../src/components/FocusClock";
import { AppIcon } from "../../src/components/AppIcon";
import { useApp } from "../../src/context/AppContext";
import { RADII, SPACING } from "../../src/constants/theme";
import {
  formatCountdownLabel,
  formatDueLabel,
} from "../../src/domain/dateParser";

import { dailyDeck } from "../../src/domain/dailyDeck";

export default function FocusScreen() {
  const showDialog=usePaperDialog();
  const [COLORS, styles] = useStyles();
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
    const {open, done, future} = dailyDeck(tasks, now, settings.timezone);
    return {
      todayTotal: done + open.length,
      todayDone: done,
      overdue: open.filter(item => item.isStale).length,
      upcoming: future,
      highPriority: tasks.filter(item => item.status !== "completed" && item.priority === "high").length,
      doneTotal: tasks.filter(item => item.status === "completed").length,
    };
  }, [tasks, now, settings.timezone]);

  const upNextTask = useMemo(() => {
    const openWithDue = tasks
      .filter((item) => item.status !== "completed" && item.due)
      .sort((a, b) => Date.parse(a.due!) - Date.parse(b.due!));
    const activeInProgress = tasks.find((item) => item.status === "in_progress");
    return activeInProgress ?? openWithDue[0] ?? tasks.find(item => item.status !== "completed") ?? null;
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
    showDialog(t.clearCompleted, `${metrics.doneTotal} ${t.filterDone}`, [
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
    <SafeAreaView style={styles.safe} edges={["left","right"]}>
      <SkyHeader title={t.focusTitle} caption={t.completedOf(metrics.todayDone,metrics.todayTotal)+" · "+progressPct+"%"}
        corner={<SkyAction name="settings-outline" label={t.settingsTitle} onPress={() => router.push("/settings")}/>}/>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <AssistantEntry page="brief"/>
        {tasks.some(t=>t.status!=="completed"&&t.due&&Date.parse(t.due)<Date.now())&&<AssistantEntry page="move"/>}
        <FocusClock />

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
            <View style={{alignSelf:"center"}}><Illustration scene="chai" size={130}/></View>
            <Text style={styles.upNextTitle}>{t.allClearTitle}</Text>
            <Text style={styles.clearSubtitle}>{t.allClearSub}</Text>
          </View>
        )}

        <View style={styles.bentoGrid}>
          <View style={styles.bentoRow}>
            <BentoTile label={t.statOverdue} value={metrics.overdue} bg={COLORS.accentSoft} accent={COLORS.warning} />
            <BentoTile label={t.statUpcoming} value={metrics.upcoming} bg={COLORS.accentSoft} accent={COLORS.info} />
          </View>
          <View style={styles.bentoRow}>
            <BentoTile label={t.statHighPriority} value={metrics.highPriority} bg={COLORS.accentSoft} accent={COLORS.accentText} />
            <BentoTile label={t.statDoneTotal} value={metrics.doneTotal} bg={COLORS.accentSoft} accent={COLORS.success} />
          </View>
        </View>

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
  const [COLORS, styles] = useStyles();
  return (
    <View style={[styles.bentoTile, { backgroundColor: bg }]}>
      <Text style={[styles.bentoValue, { color: accent }]}>{value}</Text>
      <Text style={styles.bentoLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const useStyles = paperStyles(COLORS => StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    paddingHorizontal: SPACING.xl,
    paddingBottom: 24,
  },
  clearSubtitle: {color:COLORS.textSecondary,fontFamily: "Manrope", fontSize:14,lineHeight:21,marginTop:6},
  progressTrack: {
    height: 6,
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
    marginTop:16,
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
    fontFamily: "ManropeBold",
    letterSpacing: -0.8,
    marginBottom: 4,
  },
  bentoLabel: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontFamily: "ManropeSemi",
  },
  sectionLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontFamily: "ManropeBold",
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
    fontFamily: "ManropeBold",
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
    fontFamily: "ManropeBold",
  },
  upNextTitle: {
    color: COLORS.textPrimary,
    fontSize: 21,
    fontFamily: "Gelasio",
    lineHeight: 27,
    letterSpacing: -0.3,
  },
  upNextNotes: {
    color: COLORS.textSecondary,
    fontFamily: "Manrope", fontSize: 14,
    marginTop: 6,
    lineHeight: 20,
  },
  upNextActions: {
    flexWrap:"wrap",
    flexDirection: "row",
    gap: 8,
    marginTop: SPACING.lg,
  },
  primaryBtn: {
    flexGrow: 1,
    paddingHorizontal:14,
    height: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: {
    color: COLORS.onAccent,
    fontSize: 14,
    fontFamily: "ManropeBold",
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
    fontFamily: "ManropeSemi",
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
    fontFamily: "ManropeSemi",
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
    fontFamily: "Manrope", fontSize: 14,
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
    fontFamily: "ManropeSemi",
  },
}));
