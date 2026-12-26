import {paperStyles} from "../../src/components/usePaper";
import React, { useEffect, useMemo, useState } from "react";
import {
  Modal, Pressable,
  RefreshControl,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { AppIcon } from "../../src/components/AppIcon";
import { useApp } from "../../src/context/AppContext";
import { SkyHeader, SkyAction } from "../../src/components/SkyHeader";
import { dailyDeck } from "../../src/domain/dailyDeck";
import { VoicePalette } from "../../src/components/VoiceStudio";
import { RADII, SPACING } from "../../src/constants/theme";
import {
  getWallClockParts,
} from "../../src/domain/dateParser";
import {
  ALL_TASK_CATEGORIES,
  categoryLabel,
  recurrenceLabel,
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
  const [COLORS, styles] = useStyles();
  const router = useRouter();
  const {
    ready,
    clockTick,
    tasks,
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
    deleteTaskWithUndo,
    saveTaskEdits,
  } = useApp();

  const [refreshing, setRefreshing] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const { view } = useLocalSearchParams<{view?: string}>();
  const [filter, setFilter] = useState<FilterKey>(view === "done" ? "done" : "all");
  useEffect(() => {
    setFilter(view === "done" ? "done" : "all");
    setSelectedDayKey(null);
    setSearchOpen(false);
    setSearchQuery("");
  }, [view]);
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [creatingTask, setCreatingTask] = useState(false);

  const now = useMemo(() => new Date(clockTick), [clockTick]);

  const dateLine = useMemo(() => {
    const loc =
      uiLocale === "hi" ? "hi-IN" : uiLocale === "mr" ? "mr-IN" : "en-IN";
    try {
      return new Intl.DateTimeFormat(loc, {
        timeZone: settings.timezone,
        weekday: "short",
        day: "numeric",
        month: "short",
      })
        .format(now)
        .toUpperCase();
    } catch {
      return "";
    }
  }, [now, uiLocale, settings.timezone]);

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

  const [expanded,setExpanded] = useState(false);
  const [showWeek,setShowWeek] = useState(false);
  const [burst,setBurst] = useState(0);
  const progress = useMemo(() => dailyDeck(tasks,now,settings.timezone),[tasks,now,settings.timezone]);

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
            categoryLabel(item.category,uiLocale).toLowerCase().includes(q) ||
            categoryLabel(item.category,"en").toLowerCase().includes(q) ||
            (item.recurrence !== "none" &&
              [uiLocale,"en" as const].some(locale => recurrenceLabel(item.recurrence,locale).toLowerCase().includes(q)))
          );
        }),
      }))
      .filter((sec) => sec.data.length > 0);
  }, [
    sections,
    filter,
    searchQuery,
    selectedDayKey,
    uiLocale,
    settings.timezone,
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
    { key: "done", label: t.filterDone },
    { key: "stale", label: t.filterOverdue },
    { key: "high", label: t.filterHigh },
    ...(dynamicFilterExtras.hasRecurring
      ? [{ key: "recurring" as FilterKey, label: {en:"↻ Repeating",hi:"↻ दोहराएँ",mr:"↻ पुन्हा होणारी"}[uiLocale] }]
      : []),
    ...dynamicFilterExtras.activeCategories.map((cat) => ({
      key: `cat:${cat}` as FilterKey,
      label: categoryLabel(cat,uiLocale),
    })),
  ];

  const renderTools = () => {
    return (
      <View style={styles.listHeaderWrap}>
        {showWeek && !searchOpen && (
        <View style={styles.weekRibbon}>
          {weekRibbon.map((day) => {
            const isSelected = selectedDayKey === day.key;
            const highlighted = isSelected || (!selectedDayKey && day.isToday);
            return (
              <Pressable
                key={day.key}
                accessibilityRole="button"
                accessibilityLabel={day.key + " · " + day.taskCount}
                accessibilityState={{selected:isSelected}}
                onPress={() => {
                  setSelectedDayKey((prev) => (prev === day.key ? null : day.key));
                }}
                style={({pressed}) => [
                  styles.dayPill,
                  pressed && {transform:[{scale:0.91}]},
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

        )}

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

        {searchOpen && <VoicePalette />}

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

            <View style={styles.filterRow}>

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

              {filterChips.filter((chip,i)=>i<4 || chip.key===filter).map((chip) => {
                const active = filter === chip.key;
                return (
                  <Pressable
                    key={chip.key}
                    onPress={() => {setFilter(chip.key);setExpanded(false);}}
                    accessibilityRole="button" accessibilityState={{selected:active}}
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

            </View>
          </>
        )}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={["left","right"]}>
      <SkyHeader title={{en:"My tasks",hi:"मेरे काम",mr:"माझी कामे"}[uiLocale]} caption={dateLine + (isOffline ? " · " + t.offline : "")} celebration={burst}
        detail={<Pressable accessibilityRole="switch" accessibilityState={{checked:bubbleRunning}}
          style={styles.floatToggle} onPress={() => setBubbleEnabled(!bubbleRunning)}>
          <View style={[styles.dot, {backgroundColor:bubbleRunning ? COLORS.success : COLORS.textMuted}]} />
          <Text style={styles.floatToggleText} numberOfLines={1}>{uiLocale==="en"?(bubbleRunning?"Floating mic on":"Floating mic off"):(bubbleRunning?t.floatOn:t.floatOff)}</Text>
        </Pressable>}
        corner={<SkyAction name="settings-outline" label={t.settingsTitle} onPress={() => router.push("/settings")}/>}
        actions={<>
          {tasks.length>0 && <>
            <SkyAction name={searchOpen?"close":"search-outline"} label={t.searchPlaceholder} onPress={()=>{setSearchQuery("");setShowWeek(false);setSearchOpen(!searchOpen);}}/>
            <SkyAction name="options-outline" label={{en:"Filter tasks",hi:"फ़िल्टर",mr:"फिल्टर"}[uiLocale]} onPress={()=>setExpanded(true)}/>
          </>}
          <SkyAction primary name="add" label={t.newTaskTitle} onPress={() => setCreatingTask(true)}/>
        </>}/>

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
          {renderTools()}
          <EmptyState
            bubbleRunning={bubbleRunning}
            onEnableBubble={() => {
              setBubbleEnabled(true).catch(() => {});
            }}
            onTryExample={(exampleText) => {
              handleSpokenTranscript(exampleText, "in_app", Date.now(), true).catch(
                () => {}
              );
            }}
          />
        </ScrollView>
      ) : (
        <SectionList
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          sections={filteredSections}
          keyExtractor={(item) => item.id}
          stickySectionHeadersEnabled={false}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={renderTools()}
          ListEmptyComponent={
              <View style={styles.noMatchWrap}>
                <Text style={styles.noMatchText}>{t.noSearchResults}</Text>
              </View>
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
                const last = progress.open.length === 1 && progress.open[0].id === taskItem.id;
                toggleTaskComplete(taskItem).then(() => {
                  if (last) setBurst(value => value + 1);
                }).catch(() => {});
              }}
              onPressEdit={(taskItem) => openTaskEditor(taskItem)}
              onConfirmDelete={(taskItem) => {
                deleteTaskWithUndo(taskItem).catch(() => {});
              }}
            />
          )}
        />
      )}

      <Modal transparent visible={expanded} animationType="slide" onRequestClose={()=>setExpanded(false)}>
        <View style={{flex:1,justifyContent:"flex-end",backgroundColor:"#101D3599"}}>
          <Pressable style={StyleSheet.absoluteFill} accessibilityLabel={t.cancel} onPress={()=>setExpanded(false)}/>
          <View style={{backgroundColor:COLORS.bg,borderTopLeftRadius:30,borderTopRightRadius:30,padding:22,maxHeight:"82%"}}>
            <View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between"}}>
              <Text style={{fontFamily:"Gelasio",fontSize:26,color:COLORS.textPrimary}}>{{en:"Filter tasks",hi:"काम फ़िल्टर करें",mr:"कामे फिल्टर करा"}[uiLocale]}</Text>
              <SkyAction name="close" label={t.cancel} onPress={()=>setExpanded(false)}/>
            </View>
            <ScrollView>
              {filterChips.map(chip=><Pressable key={chip.key} accessibilityRole="radio" accessibilityState={{checked:filter===chip.key}}
                onPress={()=>{setFilter(chip.key);setExpanded(false);}} style={styles.choice}>
                <Text style={{fontFamily:"ManropeSemi",color:COLORS.textPrimary}}>{chip.label}</Text>
                <View style={{height:19,width:19,borderRadius:12,borderWidth:1,borderColor:COLORS.borderStrong,
                  backgroundColor:filter===chip.key?COLORS.success:COLORS.bg}}>
                  {filter===chip.key && <AppIcon name="checkmark" size={16} color={COLORS.bg}/>}
                </View>
              </Pressable>)}
              <Pressable style={styles.choice} accessibilityRole="switch" accessibilityState={{checked:showWeek}}
                onPress={()=>{setShowWeek(!showWeek);setSelectedDayKey(null);setSearchOpen(false);setSearchQuery("");setExpanded(false);}}>
                <Text style={{color:COLORS.textPrimary}}>{t.tabSchedule}</Text>
                <AppIcon name="calendar-outline" color={showWeek?COLORS.success:COLORS.textPrimary} size={22}/>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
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

const useStyles = paperStyles(COLORS => StyleSheet.create({
  loadingWrap: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  safe: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  floatToggle: {
    flexDirection:"row",alignItems:"center",gap:8,paddingHorizontal:0,
    backgroundColor:COLORS.bg,borderRadius:22,minHeight:40,maxWidth:"100%",
  },
  dot:{width:8,height:8,borderRadius:4},
  floatToggleText:{color:COLORS.textPrimary,fontFamily: "ManropeSemi",fontSize:13,flexShrink:1},
  listHeaderWrap: {
    paddingTop: 10,
    paddingBottom: SPACING.xs,
  },
  weekRibbon: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 3,
    padding:4,
    backgroundColor:COLORS.bgSubtle,
    borderRadius:22,
    marginBottom: SPACING.md,
  },
  dayPill: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 8,
    borderRadius: 18,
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
    fontFamily: "ManropeSemi",
  },
  dayNum: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontFamily: "ManropeBold",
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
    fontFamily: "Manrope",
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
    fontFamily: "ManropeBold",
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
    fontFamily: "Manrope", fontSize: 13,
    lineHeight: 18,
  },
  rejectDismiss: {
    width: 36,
    height: 36,
    justifyContent: "center",
    alignItems: "center",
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
    fontFamily: "Manrope", fontSize: 14,
    paddingVertical: 0,
  },
  clearSearchBtn: {
    padding: 4,
  },
  filterRow: {
    flexDirection:"row", flexWrap:"wrap", gap:7, alignItems:"center", marginBottom:6,
  },
  choice:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",minHeight:55,borderBottomWidth:1,borderColor:COLORS.border},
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
    fontFamily: "ManropeBold",
  },
  filterChip: {
    paddingHorizontal:12,minHeight:37,borderWidth:1,borderColor:COLORS.border,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
    justifyContent: "center",
  },
  filterChipActive: {
    backgroundColor: COLORS.accent,
  },
  filterChipText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontFamily: "ManropeSemi",
  },
  filterChipTextActive: {
    color: COLORS.onAccent,
    fontFamily: "ManropeBold",
  },
  listContent: {
    paddingHorizontal: SPACING.xl,
    paddingBottom: 24,
  },
  emptyScroll: {
    flexGrow: 1,
    paddingBottom:24,
    paddingHorizontal: SPACING.xl,
  },
  noMatchWrap: {
    paddingVertical: SPACING.xxl,
    alignItems: "center",
  },
  noMatchText: {
    color: COLORS.textMuted,
    fontFamily: "Manrope", fontSize: 14,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
  },
  sectionTitle: {
    color:COLORS.textPrimary,fontSize:23,fontFamily:"Gelasio",letterSpacing:-.5,
  },
  sectionTitleStale: {
    color: COLORS.warning,
  },
  sectionCountPill: {
    marginLeft:"auto",paddingHorizontal:6,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
  },
  sectionCount: {
    color: COLORS.accentText,
    fontSize: 11,
    fontFamily: "ManropeBold",
  },
}));
