import React, { useEffect, useMemo, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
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
import {
  ALL_TASK_CATEGORIES,
  CATEGORY_META,
  RECURRENCE_LABELS,
} from "../../src/domain/recurrence";
import type { TaskCategory } from "../../src/types";
import { TaskRow } from "../../src/components/TaskRow";
import { EmptyState } from "../../src/components/EmptyState";
import { TaskEditorModal } from "../../src/components/TaskEditorModal";

type FilterKey =
  | "all"
  | "today"
  | "upcoming"
  | "stale"
  | "high"
  | "recurring"
  | "done"
  | `cat:${TaskCategory}`;

function dayKey(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export default function TaskListScreen() {
  const router = useRouter();
  const {
    ready,
    clockTick,
    tasks,
    nearDueTasks,
    sections,
    settings,
    uiLocale,
    t,
    bubbleRunning,
    batteryUnrestricted,
    isOffline,
    rejectionBanner,
    refreshAll,
    requestUnrestrictedBattery,
    setBubbleEnabled,
    handleSpokenTranscript,
    dismissRejectionBanner,
    openTaskEditor,
    createManualTask,
    toggleTaskComplete,
    snoozeTask,
    deleteTaskWithUndo,
    saveTaskEdits,
  } = useApp();

  const [refreshing, setRefreshing] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [creatingTask, setCreatingTask] = useState(false);

  const now = useMemo(() => new Date(clockTick), [clockTick]);

  const dateLine = useMemo(() => {
    const loc =
      uiLocale === "hi" ? "hi-IN" : uiLocale === "mr" ? "mr-IN" : "en-IN";
    try {
      return new Intl.DateTimeFormat(loc, {
        weekday: "short",
        day: "numeric",
        month: "short",
      })
        .format(now)
        .toUpperCase();
    } catch {
      return "";
    }
  }, [now, uiLocale]);

  // 7-day interactive week ribbon (yesterday + today + next 5 days)
  const weekRibbon = useMemo(() => {
    const todayP = getWallClockParts(now, settings.timezone);
    const todayStr = dayKey(todayP.year, todayP.month, todayP.day);
    const loc =
      uiLocale === "hi" ? "hi-IN" : uiLocale === "mr" ? "mr-IN" : "en-IN";

    const countsByDay = new Map<string, number>();
    for (const item of tasks) {
      if (item.status === "completed" || !item.due) continue;
      const d = new Date(item.due);
      if (Number.isNaN(d.getTime())) continue;
      const p = getWallClockParts(d, settings.timezone);
      const k = dayKey(p.year, p.month, p.day);
      countsByDay.set(k, (countsByDay.get(k) ?? 0) + 1);
    }

    const days: Array<{
      key: string;
      weekday: string;
      dayNum: number;
      isToday: boolean;
      taskCount: number;
    }> = [];

    for (let offset = -1; offset <= 5; offset++) {
      const probe = new Date(
        Date.UTC(todayP.year, todayP.month, todayP.day + offset, 12, 0, 0)
      );
      const y = probe.getUTCFullYear();
      const m = probe.getUTCMonth();
      const d = probe.getUTCDate();
      const key = dayKey(y, m, d);
      let weekday = "";
      try {
        weekday = new Intl.DateTimeFormat(loc, {
          weekday: "narrow",
          timeZone: "UTC",
        }).format(probe);
      } catch {
        weekday = ["S", "M", "T", "W", "T", "F", "S"][probe.getUTCDay()];
      }
      days.push({
        key,
        weekday,
        dayNum: d,
        isToday: key === todayStr,
        taskCount: countsByDay.get(key) ?? 0,
      });
    }
    return days;
  }, [now, settings.timezone, tasks, uiLocale]);

  // Hero "Up Next" task: imminent near-due first, else soonest overdue, else next open task due today
  const heroTask = useMemo(() => {
    if (nearDueTasks.length > 0) {
      return { task: nearDueTasks[0], tone: "imminent" as const };
    }
    const staleOpen = tasks
      .filter((item) => item.status !== "completed" && item.isStale)
      .sort((a, b) => Date.parse(a.due ?? "") - Date.parse(b.due ?? ""));
    if (staleOpen.length > 0) {
      return { task: staleOpen[0], tone: "overdue" as const };
    }
    const todayP = getWallClockParts(now, settings.timezone);
    const todayStr = dayKey(todayP.year, todayP.month, todayP.day);
    const todayDue = tasks
      .filter((item) => {
        if (item.status === "completed" || !item.due) return false;
        const p = getWallClockParts(new Date(item.due), settings.timezone);
        return dayKey(p.year, p.month, p.day) === todayStr;
      })
      .sort((a, b) => Date.parse(a.due!) - Date.parse(b.due!));
    if (todayDue.length > 0) {
      return { task: todayDue[0], tone: "next" as const };
    }
    return null;
  }, [nearDueTasks, tasks, now, settings.timezone]);

  const showHeroCard =
    Boolean(heroTask) &&
    filter === "all" &&
    !selectedDayKey &&
    !searchQuery.trim();

  const sectionLabels = useMemo<Record<string, string>>(
    () => ({
      stale: t.sectionOverdue,
      today: t.sectionToday,
      in_progress: t.sectionInProgress,
      upcoming: t.sectionUpcoming,
      done: t.sectionDone,
    }),
    [t]
  );

  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const excludeHeroId = showHeroCard ? heroTask?.task.id ?? null : null;
    const activeCat = filter.startsWith("cat:")
      ? (filter.slice(4) as TaskCategory)
      : null;

    return sections
      .filter((sec) => {
        if (filter === "all") return true;
        if (filter === "high" || filter === "recurring" || activeCat) {
          return sec.key !== "done";
        }
        return sec.key === filter;
      })
      .map((sec) => ({
        ...sec,
        data: sec.data.filter((item) => {
          if (excludeHeroId && item.id === excludeHeroId) return false;
          if (filter === "high" && item.priority !== "high") return false;
          if (filter === "recurring" && item.recurrence === "none") return false;
          if (activeCat && item.category !== activeCat) return false;
          if (selectedDayKey) {
            if (!item.due) return false;
            const p = getWallClockParts(new Date(item.due), settings.timezone);
            if (dayKey(p.year, p.month, p.day) !== selectedDayKey) return false;
          }
          if (!q) return true;
          return (
            item.title.toLowerCase().includes(q) ||
            (item.notes ?? "").toLowerCase().includes(q) ||
            (item.rawTranscript ?? "").toLowerCase().includes(q) ||
            (CATEGORY_META[item.category]?.label ?? "").toLowerCase().includes(q) ||
            (item.recurrence !== "none" &&
              RECURRENCE_LABELS[item.recurrence].toLowerCase().includes(q))
          );
        }),
      }))
      .filter((sec) => sec.data.length > 0);
  }, [
    sections,
    filter,
    searchQuery,
    selectedDayKey,
    settings.timezone,
    showHeroCard,
    heroTask,
  ]);

  const dynamicFilterExtras = useMemo(() => {
    const open = tasks.filter((item) => item.status !== "completed");
    const hasRecurring = open.some((item) => item.recurrence !== "none");
    const activeCategories = ALL_TASK_CATEGORIES.filter(
      (cat) => cat !== "personal" && open.some((item) => item.category === cat)
    );
    return { hasRecurring, activeCategories };
  }, [tasks]);

  useEffect(() => {
    if (ready && !settings.onboardingCompleted) {
      router.replace("/onboarding");
    }
  }, [ready, settings.onboardingCompleted, router]);

  if (!ready) {
    return <SafeAreaView style={styles.loadingWrap} />;
  }

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshAll();
    } finally {
      setRefreshing(false);
    }
  };

  const filterChips: Array<{ key: FilterKey; label: string }> = [
    { key: "all", label: t.filterAll },
    { key: "today", label: t.filterToday },
    { key: "upcoming", label: t.filterUpcoming },
    { key: "stale", label: t.filterOverdue },
    { key: "high", label: t.filterHigh },
    ...(dynamicFilterExtras.hasRecurring
      ? [{ key: "recurring" as FilterKey, label: "↻ Repeating" }]
      : []),
    ...dynamicFilterExtras.activeCategories.map((cat) => ({
      key: `cat:${cat}` as FilterKey,
      label: CATEGORY_META[cat].label,
    })),
    { key: "done", label: t.filterDone },
  ];

  const renderHeroHeader = () => {
    const heroCountdown = heroTask
      ? formatCountdownLabel(heroTask.task.due, now, uiLocale)
      : null;
    const heroDueFormatted = heroTask
      ? formatDueLabel(heroTask.task.due, now, settings.timezone, uiLocale)
      : "";

    return (
      <View style={styles.listHeaderWrap}>
        {/* Interactive 7-Day Week Ribbon */}
        <View style={styles.weekRibbon}>
          {weekRibbon.map((day) => {
            const isSelected = selectedDayKey === day.key;
            const highlighted = isSelected || (!selectedDayKey && day.isToday);
            return (
              <Pressable
                key={day.key}
                onPress={() => {
                  setSelectedDayKey((prev) => (prev === day.key ? null : day.key));
                }}
                style={[
                  styles.dayPill,
                  highlighted && styles.dayPillActive,
                  isSelected && styles.dayPillSelected,
                ]}
              >
                <Text
                  style={[
                    styles.dayWeekday,
                    highlighted && styles.dayTextOnAccent,
                  ]}
                >
                  {day.weekday}
                </Text>
                <Text
                  style={[
                    styles.dayNum,
                    highlighted && styles.dayTextOnAccent,
                  ]}
                >
                  {day.dayNum}
                </Text>
                <View
                  style={[
                    styles.dayDot,
                    day.taskCount === 0 && { opacity: 0 },
                    highlighted && styles.dayDotOnAccent,
                  ]}
                />
              </Pressable>
            );
          })}
        </View>

        {/* Battery persistence nudge (compact pill) */}
        {bubbleRunning && !batteryUnrestricted && (
          <Pressable
            onPress={() => {
              requestUnrestrictedBattery().catch(() => {});
            }}
            accessibilityRole="button"
            style={styles.batteryPrompt}
          >
            <Text style={styles.batteryPromptText} numberOfLines={1}>
              {t.keepMicPrompt}
            </Text>
            <View style={styles.batteryAllowPill}>
              <Text style={styles.batteryPromptAction}>{t.allow}</Text>
            </View>
          </Pressable>
        )}

        {/* Guardrail rejection feedback */}
        {rejectionBanner && (
          <View style={styles.rejectBanner} accessibilityLiveRegion="assertive">
            <Text style={styles.rejectText}>{rejectionBanner}</Text>
            <Pressable
              onPress={dismissRejectionBanner}
              accessibilityRole="button"
              style={styles.rejectDismiss}
            >
              <AppIcon name="close" size={16} color={COLORS.textSecondary} />
            </Pressable>
          </View>
        )}

        {/* Material 3 Expressive Hero "Up Next" Card */}
        {showHeroCard && heroTask && (
          <Pressable
            onPress={() => openTaskEditor(heroTask.task)}
            style={({ pressed }) => [
              styles.heroCard,
              heroTask.tone === "imminent" && styles.heroCardImminent,
              heroTask.tone === "overdue" && styles.heroCardOverdue,
              pressed && { opacity: 0.94 },
            ]}
          >
            <View style={styles.heroTopRow}>
              <View
                style={[
                  styles.heroKickerPill,
                  heroTask.tone === "imminent" && styles.heroKickerPillOnCoral,
                  heroTask.tone === "overdue" && styles.heroKickerPillOverdue,
                ]}
              >
                <View
                  style={[
                    styles.heroPulseDot,
                    heroTask.tone === "imminent" && {
                      backgroundColor: COLORS.onAccent,
                    },
                    heroTask.tone === "overdue" && {
                      backgroundColor: COLORS.warning,
                    },
                  ]}
                />
                <Text
                  style={[
                    styles.heroKickerText,
                    heroTask.tone === "imminent" && { color: COLORS.onAccent },
                    heroTask.tone === "overdue" && { color: COLORS.warning },
                  ]}
                >
                  {heroTask.tone === "imminent"
                    ? (heroCountdown ?? t.dueNow).toUpperCase()
                    : heroTask.tone === "overdue"
                    ? t.sectionOverdue.toUpperCase()
                    : t.nextUp.toUpperCase()}
                </Text>
              </View>

              <Text
                style={[
                  styles.heroTimeMeta,
                  heroTask.tone === "imminent" && {
                    color: COLORS.onAccentMuted,
                  },
                ]}
              >
                {heroDueFormatted}
                {heroTask.task.recurrence !== "none"
                  ? ` · ↻ ${RECURRENCE_LABELS[heroTask.task.recurrence]}`
                  : ""}
              </Text>
            </View>

            <Text
              style={[
                styles.heroTitle,
                heroTask.tone === "imminent" && { color: COLORS.onAccent },
              ]}
              numberOfLines={2}
            >
              {heroTask.task.title}
            </Text>

            {heroTask.task.notes && (
              <Text
                style={[
                  styles.heroNotes,
                  heroTask.tone === "imminent" && {
                    color: COLORS.onAccentMuted,
                  },
                ]}
                numberOfLines={1}
              >
                {heroTask.task.notes}
              </Text>
            )}

            <View style={styles.heroActions}>
              <Pressable
                onPress={() => {
                  toggleTaskComplete(heroTask.task).catch(() => {});
                }}
                style={[
                  styles.heroPrimaryBtn,
                  heroTask.tone === "imminent" && styles.heroPrimaryBtnOnCoral,
                ]}
              >
                <AppIcon
                  name="checkmark"
                  size={15}
                  color={
                    heroTask.tone === "imminent"
                      ? COLORS.textPrimary
                      : COLORS.onAccent
                  }
                />
                <Text
                  style={[
                    styles.heroPrimaryText,
                    heroTask.tone === "imminent" && {
                      color: COLORS.textPrimary,
                    },
                  ]}
                >
                  {t.markDone}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  snoozeTask(heroTask.task.id, 15).catch(() => {});
                }}
                style={[
                  styles.heroSecondaryBtn,
                  heroTask.tone === "imminent" &&
                    styles.heroSecondaryBtnOnCoral,
                ]}
              >
                <Text
                  style={[
                    styles.heroSecondaryText,
                    heroTask.tone === "imminent" && { color: COLORS.onAccent },
                  ]}
                >
                  {t.snooze15m}
                </Text>
              </Pressable>
            </View>
          </Pressable>
        )}

        {/* Compact Search + Expressive Filter Pills */}
        {tasks.length > 0 && (
          <>
            {searchOpen && (
              <View style={styles.searchWrap}>
                <AppIcon name="search" size={16} color={COLORS.textMuted} />
                <TextInput
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder={t.searchPlaceholder}
                  placeholderTextColor={COLORS.textMuted}
                  autoFocus
                  style={styles.searchInput}
                />
                {searchQuery.length > 0 && (
                  <Pressable
                    onPress={() => setSearchQuery("")}
                    style={styles.clearSearchBtn}
                  >
                    <AppIcon
                      name="close-circle"
                      size={16}
                      color={COLORS.textMuted}
                    />
                  </Pressable>
                )}
              </View>
            )}

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}
              style={styles.filterScroll}
            >
              <Pressable
                onPress={() => {
                  setSearchOpen((prev) => {
                    if (prev) setSearchQuery("");
                    return !prev;
                  });
                }}
                accessibilityRole="button"
                accessibilityLabel="Search tasks"
                style={[
                  styles.searchToggleChip,
                  searchOpen && styles.filterChipActive,
                ]}
              >
                <AppIcon
                  name={searchOpen ? "close" : "search-outline"}
                  size={15}
                  color={searchOpen ? COLORS.onAccent : COLORS.textSecondary}
                />
              </Pressable>

              {selectedDayKey && (
                <Pressable
                  onPress={() => setSelectedDayKey(null)}
                  style={styles.dayClearChip}
                >
                  <Text style={styles.dayClearText}>
                    {selectedDayKey.slice(5)} ×
                  </Text>
                </Pressable>
              )}

              {filterChips.map((chip) => {
                const active = filter === chip.key;
                return (
                  <Pressable
                    key={chip.key}
                    onPress={() => setFilter(chip.key)}
                    style={[
                      styles.filterChip,
                      active && styles.filterChipActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        active && styles.filterChipTextActive,
                      ]}
                    >
                      {chip.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </>
        )}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
      {/* Clean Editorial Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.dateKicker}>
            {dateLine}
            {isOffline ? ` · ${t.offline.toUpperCase()}` : ""}
          </Text>
          <Text style={styles.screenTitle}>{t.tasksTitle}</Text>
        </View>

        <View style={styles.headerActions}>
          <Pressable
            onPress={() => setBubbleEnabled(!bubbleRunning)}
            accessibilityRole="switch"
            accessibilityState={{ checked: bubbleRunning }}
            style={({ pressed }) => [
              styles.floatToggle,
              bubbleRunning && styles.floatToggleOn,
              pressed && { opacity: 0.72 },
            ]}
          >
            <View
              style={[
                styles.dot,
                bubbleRunning ? styles.dotOn : styles.dotOff,
              ]}
            />
            <Text
              style={[
                styles.floatToggleText,
                bubbleRunning && styles.floatToggleTextOn,
              ]}
            >
              {bubbleRunning ? t.floatOn : t.floatOff}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setCreatingTask(true)}
            accessibilityRole="button"
            accessibilityLabel={t.newTaskTitle}
            style={({ pressed }) => [
              styles.circleBtn,
              pressed && { opacity: 0.7 },
            ]}
          >
            <AppIcon name="add" size={20} color={COLORS.textPrimary} />
          </Pressable>

          <Pressable
            onPress={() => router.push("/settings")}
            accessibilityRole="button"
            accessibilityLabel={t.settingsTitle}
            style={({ pressed }) => [
              styles.circleBtn,
              pressed && { opacity: 0.7 },
            ]}
          >
            <AppIcon
              name="options-outline"
              size={18}
              color={COLORS.textSecondary}
            />
          </Pressable>
        </View>
      </View>

      {/* Main Content */}
      {tasks.length === 0 ? (
        <ScrollView
          contentContainerStyle={styles.emptyScroll}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={COLORS.textSecondary}
              colors={[COLORS.accent]}
            />
          }
        >
          {renderHeroHeader()}
          <EmptyState
            bubbleRunning={bubbleRunning}
            onEnableBubble={() => {
              setBubbleEnabled(true).catch(() => {});
            }}
            onTryExample={(exampleText) => {
              handleSpokenTranscript(exampleText, "in_app", Date.now()).catch(
                () => {}
              );
            }}
          />
        </ScrollView>
      ) : (
        <SectionList
          sections={filteredSections}
          keyExtractor={(item) => item.id}
          stickySectionHeadersEnabled={false}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={renderHeroHeader}
          ListEmptyComponent={
            !showHeroCard ? (
              <View style={styles.noMatchWrap}>
                <Text style={styles.noMatchText}>{t.noSearchResults}</Text>
              </View>
            ) : null
          }
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={COLORS.textSecondary}
              colors={[COLORS.accent]}
            />
          }
          renderSectionHeader={({ section }) => (
            <View style={styles.sectionHeader}>
              <Text
                style={[
                  styles.sectionTitle,
                  section.key === "stale" && styles.sectionTitleStale,
                ]}
              >
                {sectionLabels[section.key] ?? section.title}
              </Text>
              <View style={styles.sectionCountPill}>
                <Text style={styles.sectionCount}>{section.data.length}</Text>
              </View>
            </View>
          )}
          renderItem={({ item }) => (
            <TaskRow
              task={item}
              timezone={settings.timezone}
              onToggleComplete={(taskItem) => {
                toggleTaskComplete(taskItem).catch(() => {});
              }}
              onPressEdit={(taskItem) => openTaskEditor(taskItem)}
              onConfirmDelete={(taskItem) => {
                deleteTaskWithUndo(taskItem).catch(() => {});
              }}
            />
          )}
        />
      )}

      {/* Local Quick-Create Modal */}
      <TaskEditorModal
        task={null}
        creating={creatingTask}
        timezone={settings.timezone}
        onClose={() => setCreatingTask(false)}
        onCreate={async (input) => {
          await createManualTask(input);
        }}
        onSave={saveTaskEdits}
        onDelete={deleteTaskWithUndo}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loadingWrap: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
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
  dateKicker: {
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
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  floatToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 38,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
  },
  floatToggleOn: {
    backgroundColor: COLORS.successContainer,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  dotOn: {
    backgroundColor: COLORS.success,
  },
  dotOff: {
    backgroundColor: COLORS.textMuted,
  },
  floatToggleText: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: "600",
  },
  floatToggleTextOn: {
    color: COLORS.success,
  },
  circleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  listHeaderWrap: {
    paddingBottom: SPACING.xs,
  },
  weekRibbon: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 6,
    marginBottom: SPACING.lg,
  },
  dayPill: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.surface,
    gap: 4,
  },
  dayPillActive: {
    backgroundColor: COLORS.accent,
  },
  dayPillSelected: {
    backgroundColor: COLORS.textPrimary,
  },
  dayWeekday: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: "600",
  },
  dayNum: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: "700",
  },
  dayTextOnAccent: {
    color: COLORS.onAccent,
  },
  dayDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: COLORS.accent,
  },
  dayDotOnAccent: {
    backgroundColor: COLORS.onAccent,
  },
  batteryPrompt: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    marginBottom: SPACING.md,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.warningContainer,
    gap: SPACING.sm,
  },
  batteryPromptText: {
    flex: 1,
    color: COLORS.warning,
    fontSize: 13,
    fontWeight: "500",
  },
  batteryAllowPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.warningSoft,
  },
  batteryPromptAction: {
    color: COLORS.warning,
    fontSize: 12,
    fontWeight: "700",
  },
  rejectBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.dangerSoft,
    borderRadius: RADII.lg,
    paddingLeft: SPACING.md,
    paddingRight: SPACING.xs,
    paddingVertical: SPACING.sm,
    marginBottom: SPACING.md,
  },
  rejectText: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 13,
    lineHeight: 18,
  },
  rejectDismiss: {
    width: 36,
    height: 36,
    justifyContent: "center",
    alignItems: "center",
  },
  heroCard: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: RADII.xxl,
    padding: SPACING.xl,
    marginBottom: SPACING.lg,
  },
  heroCardImminent: {
    backgroundColor: COLORS.accent,
  },
  heroCardOverdue: {
    backgroundColor: COLORS.warningContainer,
    borderWidth: 1,
    borderColor: COLORS.warningSoft,
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.md,
    gap: SPACING.sm,
  },
  heroKickerPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentContainer,
  },
  heroKickerPillOnCoral: {
    backgroundColor: "rgba(24, 10, 6, 0.14)",
  },
  heroKickerPillOverdue: {
    backgroundColor: COLORS.warningSoft,
  },
  heroPulseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.accent,
  },
  heroKickerText: {
    color: COLORS.accentText,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.6,
  },
  heroTimeMeta: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "600",
  },
  heroTitle: {
    color: COLORS.textPrimary,
    fontSize: 23,
    fontWeight: "700",
    lineHeight: 29,
    letterSpacing: -0.4,
  },
  heroNotes: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: 4,
  },
  heroActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: SPACING.lg,
  },
  heroPrimaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 18,
    height: 42,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
  },
  heroPrimaryBtnOnCoral: {
    backgroundColor: COLORS.onAccent,
  },
  heroPrimaryText: {
    color: COLORS.onAccent,
    fontSize: 14,
    fontWeight: "700",
  },
  heroSecondaryBtn: {
    paddingHorizontal: 16,
    height: 42,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceHigh,
    justifyContent: "center",
  },
  heroSecondaryBtnOnCoral: {
    backgroundColor: "rgba(24, 10, 6, 0.14)",
  },
  heroSecondaryText: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: "600",
  },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: SPACING.sm,
    paddingHorizontal: SPACING.md,
    height: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
  },
  searchInput: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 14,
    paddingVertical: 0,
  },
  clearSearchBtn: {
    padding: 4,
  },
  filterScroll: {
    flexGrow: 0,
    marginBottom: SPACING.sm,
  },
  filterRow: {
    gap: 8,
    paddingRight: SPACING.md,
    alignItems: "center",
  },
  searchToggleChip: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  dayClearChip: {
    paddingHorizontal: 12,
    height: 36,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentContainer,
    justifyContent: "center",
  },
  dayClearText: {
    color: COLORS.accentText,
    fontSize: 12,
    fontWeight: "700",
  },
  filterChip: {
    paddingHorizontal: 15,
    height: 36,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
    justifyContent: "center",
  },
  filterChipActive: {
    backgroundColor: COLORS.textPrimary,
  },
  filterChipText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: "600",
  },
  filterChipTextActive: {
    color: COLORS.onAccent,
    fontWeight: "700",
  },
  listContent: {
    paddingHorizontal: SPACING.xl,
    paddingBottom: 132,
  },
  emptyScroll: {
    flexGrow: 1,
    paddingHorizontal: SPACING.xl,
  },
  noMatchWrap: {
    paddingVertical: SPACING.xxl,
    alignItems: "center",
  },
  noMatchText: {
    color: COLORS.textMuted,
    fontSize: 14,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
  },
  sectionTitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.7,
    textTransform: "uppercase",
  },
  sectionTitleStale: {
    color: COLORS.warning,
  },
  sectionCountPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
  },
  sectionCount: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: "700",
  },
});
