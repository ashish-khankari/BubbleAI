import {AssistantEntry} from "../../src/components/AssistantPanel";
import {paperStyles} from "../../src/components/usePaper";
import React, { useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {Illustration} from "../../src/components/LivingSky";
import { SkyHeader } from "../../src/components/SkyHeader";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";
import { AppIcon } from "../../src/components/AppIcon";
import { useApp } from "../../src/context/AppContext";
import { RADII, SPACING } from "../../src/constants/theme";
import {
  formatCountdownLabel,
  formatIsoWithOffset,
  getWallClockParts,
  makeWallClockDate,
} from "../../src/domain/dateParser";
import { TaskRow } from "../../src/components/TaskRow";
import { TaskEditorModal } from "../../src/components/TaskEditorModal";

function dayKey(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function formatClockShort(iso: string | null, timezone: string): string {
  if (!iso) return "Any";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Any";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: timezone,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(d);
  } catch {
    return "";
  }
}

export default function ScheduleScreen() {
  const [COLORS, styles] = useStyles();
  const {
    tasks,
    clockTick,
    settings,
    uiLocale,
    t,
    openTaskEditor,
    createManualTask,
    toggleTaskComplete,
    snoozeTask,
    deleteTaskWithUndo,
    saveTaskEdits,
  } = useApp();

  const nowParts = useMemo(
    () => getWallClockParts(new Date(clockTick), settings.timezone),
    [clockTick, settings.timezone]
  );

  const [viewYear, setViewYear] = useState(nowParts.year);
  const [viewMonth, setViewMonth] = useState(nowParts.month);
  const [selectedDay, setSelectedDay] = useState(
    dayKey(nowParts.year, nowParts.month, nowParts.day)
  );
  const [createHour, setCreateHour] = useState<number | null>(null);
  const [compact, setCompact] = useState(false);

  const todayStr = dayKey(nowParts.year, nowParts.month, nowParts.day);

  const tasksByDay = useMemo(() => {
    const map = new Map<string, typeof tasks>();
    for (const item of tasks) {
      if (!item.due) continue;
      const d = new Date(item.due);
      if (Number.isNaN(d.getTime())) continue;
      const p = getWallClockParts(d, settings.timezone);
      const key = dayKey(p.year, p.month, p.day);
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return map;
  }, [tasks, settings.timezone]);

  const selectedTasks = useMemo(
    () =>
      [...(tasksByDay.get(selectedDay) ?? [])].sort(
        (a, b) => Date.parse(a.due ?? "") - Date.parse(b.due ?? "")
      ),
    [tasksByDay, selectedDay]
  );

  // Suggest three unoccupied hours, excluding times already past on the selected day.
  const openHours = useMemo(() => {
    if (selectedDay < todayStr) return [];
    const taken = new Set(selectedTasks.filter(t => t.status !== "completed" && t.due)
      .map(t => getWallClockParts(new Date(t.due!), settings.timezone).hour));
    const slots = [9, 14, 18, 10, 15, 19, 11, 16, 20, 12, 17, 21, 13, 22];
    return slots.filter(h => !taken.has(h) && (selectedDay !== todayStr || h > nowParts.hour))
      .slice(0,3).sort((a,b) => a-b);
  }, [selectedDay, selectedTasks, settings.timezone, nowParts.hour, todayStr]);

  const next24hTasks = useMemo(() => {
    const horizon = clockTick + 24 * 60 * 60 * 1000;
    return tasks
      .filter((item) => {
        if (item.status === "completed" || !item.due) return false;
        const ms = Date.parse(item.due);
        return !Number.isNaN(ms) && ms >= clockTick && ms <= horizon;
      })
      .sort((a, b) => Date.parse(a.due!) - Date.parse(b.due!));
  }, [tasks, clockTick]);

  const monthHeading = useMemo(() => {
    const loc =
      uiLocale === "hi" ? "hi-IN" : uiLocale === "mr" ? "mr-IN" : "en-IN";
    try {
      return new Intl.DateTimeFormat(loc, {
        month: "long",
        year: "numeric",
      }).format(new Date(Date.UTC(viewYear, viewMonth, 15)));
    } catch {
      return `${viewMonth + 1}/${viewYear}`;
    }
  }, [viewYear, viewMonth, uiLocale]);

  const weekdayLabels =
    uiLocale === "hi" || uiLocale === "mr"
      ? ["र", "सो", "मं", "बु", "गु", "शु", "श"]
      : ["S", "M", "T", "W", "T", "F", "S"];

  const calendarCells = useMemo(() => {
    const firstDow = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
    const daysInMonth = new Date(
      Date.UTC(viewYear, viewMonth + 1, 0)
    ).getUTCDate();
    const cells: Array<{ key: string; day: number | null }> = [];
    for (let i = 0; i < firstDow; i++) {
      cells.push({ key: `blank-${i}`, day: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ key: dayKey(viewYear, viewMonth, d), day: d });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ key: `tail-${cells.length}`, day: null });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const selectedWeek = Math.floor(calendarCells.findIndex(cell => cell.key === selectedDay) / 7);

  const shiftMonth = (delta: number) => {
    const next = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(next.getUTCFullYear());
    setViewMonth(next.getUTCMonth());
    const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth()+1, 0)).getUTCDate();
    setSelectedDay(dayKey(next.getUTCFullYear(), next.getUTCMonth(), Math.min(last, Number(selectedDay.slice(-2)))));
  };

  const selectedDueDefaultIso = useMemo(() => {
    const [y, m, d] = selectedDay.split("-").map(Number);
    if (!y || !m || !d) return null;
    const dt = makeWallClockDate(y, m - 1, d, createHour ?? 9, 0, settings.timezone);
    return formatIsoWithOffset(dt, settings.timezone);
  }, [selectedDay, settings.timezone, createHour]);

  const selectedDateHeading = useMemo(() => {
    const [y, m, d] = selectedDay.split("-").map(Number);
    if (!y || !m || !d) return selectedDay;
    const loc =
      uiLocale === "hi" ? "hi-IN" : uiLocale === "mr" ? "mr-IN" : "en-IN";
    try {
      return new Intl.DateTimeFormat(loc, {
        weekday: "short",
        day: "numeric",
        month: "short",
      }).format(new Date(Date.UTC(y, m - 1, d, 12)));
    } catch {
      return selectedDay;
    }
  }, [selectedDay, uiLocale]);

  return (
    <SafeAreaView style={styles.safe} edges={["left","right"]}>
      <SkyHeader title={t.scheduleTitle} caption={monthHeading}
        corner={<Pressable accessibilityRole="button" style={styles.todayBtn} onPress={() => {
          setViewYear(nowParts.year);
          setViewMonth(nowParts.month);
          setSelectedDay(todayStr);
        }}><Text style={styles.todayBtnText}>{t.filterToday}</Text></Pressable>}/>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <AssistantEntry page="move"/>
        {/* Tap the month to switch between a full grid and the selected week. */}
        <View style={styles.calendarCard}>
          <View style={styles.monthNav}>
            <Pressable
              onPress={() => shiftMonth(-1)}
              style={styles.navArrow}
              accessibilityLabel="Previous month"
            >
              <AppIcon
                name="chevron-back"
                size={18}
                color={COLORS.textPrimary}
              />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityState={{expanded:!compact}}
              onPress={() => setCompact(!compact)} style={styles.monthSwitch}>
              <Text style={styles.monthLabel}>
                {compact ? {en:"Week",hi:"सप्ताह",mr:"आठवडा"}[uiLocale] : {en:"Month",hi:"महीना",mr:"महिना"}[uiLocale]}
              </Text>
              <View style={{transform:[{rotate:compact ? "90deg" : "-90deg"}]}}>
                <AppIcon name="chevron-forward" size={15} color={COLORS.accent} />
              </View>
            </Pressable>
            <Pressable
              onPress={() => shiftMonth(1)}
              style={styles.navArrow}
              accessibilityLabel="Next month"
            >
              <AppIcon
                name="chevron-forward"
                size={18}
                color={COLORS.textPrimary}
              />
            </Pressable>
          </View>

          <View style={styles.weekRow}>
            {weekdayLabels.map((w, idx) => (
              <Text key={idx} style={styles.weekCell}>
                {w}
              </Text>
            ))}
          </View>

          <Animated.View key={monthHeading + compact} entering={FadeIn.duration(200)} style={styles.grid}>
            {calendarCells.map((cell,index) => {
              if (compact && Math.floor(index/7) !== selectedWeek) return null;
              if (cell.day === null) {
                return <View key={cell.key} style={styles.dayCell} />;
              }
              const dayTasks = tasksByDay.get(cell.key) ?? [];
              const openCount = dayTasks.filter(
                (i) => i.status !== "completed"
              ).length;
              const isSelected = cell.key === selectedDay;
              const isToday = cell.key === todayStr;

              return (
                <Pressable
                  key={cell.key}
                  onPress={() => setSelectedDay(cell.key)}
                  accessibilityRole="button" accessibilityState={{selected:isSelected}}
                  accessibilityLabel={cell.key + " · " + openCount}
                  style={({pressed}) => [styles.dayCell,pressed && {transform:[{scale:0.88}]}]}
                >
                  <View
                    style={[
                      styles.dayCircle,
                      isToday && !isSelected && styles.dayToday,
                      isSelected && styles.daySelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayText,
                        isToday && !isSelected && styles.dayTextToday,
                        isSelected && styles.dayTextSelected,
                      ]}
                    >
                      {cell.day}
                    </Text>
                  </View>
                  <View style={styles.dotsRow}>
                    {openCount > 0 ? (
                      Array.from({ length: Math.min(openCount, 3) }).map(
                        (_, i) => (
                          <View
                            key={i}
                            style={[
                              styles.dot,
                              isSelected && styles.dotOnSelected,
                            ]}
                          />
                        )
                      )
                    ) : dayTasks.length > 0 ? (
                      <View style={styles.dotDone} />
                    ) : (
                      <View style={styles.dotSpacer} />
                    )}
                  </View>
                </Pressable>
              );
            })}
          </Animated.View>
        </View>

        {/* Visual Day Timeline for Selected Date */}
        <View style={styles.dayHeaderRow}>
          <Text style={styles.sectionHeading}>{selectedDateHeading}</Text>
          <Pressable
            onPress={() => setCreateHour(openHours[0] ?? 9)}
            style={({ pressed }) => [
              styles.addForDayBtn,
              pressed && { opacity: 0.85 },
            ]}
          >
            <AppIcon name="add" size={15} color={COLORS.onAccent} />
            <Text style={styles.addForDayText}>{t.addTask}</Text>
          </Pressable>
        </View>

        {openHours.length > 0 && (
          <Animated.View key={selectedDay} entering={FadeInDown.duration(190)} style={styles.slots}>
            <Text style={styles.slotHeading}>
              {{en:"Open hours",hi:"खाली समय",mr:"मोकळा वेळ"}[uiLocale]}
            </Text>
            <View style={styles.slotRow}>
              {openHours.map(h => (
                <Pressable key={h} accessibilityRole="button" onPress={() => setCreateHour(h)}
                  style={({pressed}) => [styles.slot,pressed && {backgroundColor:COLORS.surfaceHigh}]}>
                  <AppIcon name="add" size={14} color={COLORS.success} />
                  <Text style={styles.slotText}>{String(h).padStart(2,"0")}:00</Text>
                </Pressable>
              ))}
            </View>
          </Animated.View>
        )}

        {selectedTasks.length === 0 ? (
          <View style={styles.emptyDayCard}>
            <Illustration scene="boat" size={108}/>
            <Text style={styles.emptyDayText}>{t.nothingOnDate}</Text>
          </View>
        ) : (
          <View style={styles.timelineWrap}>
            {selectedTasks.map((item, idx) => {
              const isLast = idx === selectedTasks.length - 1;
              const isDone = item.status === "completed";
              return (
                <View key={item.id} style={styles.timelineRow}>
                  {/* Left Time Spine */}
                  <View style={styles.spineCol}>
                    <Text style={styles.spineTime} numberOfLines={1}>
                      {formatClockShort(item.due, settings.timezone)}
                    </Text>
                    <View
                      style={[
                        styles.spineDot,
                        isDone && styles.spineDotDone,
                        item.isStale && !isDone && styles.spineDotStale,
                      ]}
                    />
                    {!isLast && <View style={styles.spineLine} />}
                  </View>

                  <View style={styles.timelineCardSlot}>
                    <TaskRow timeline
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
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {/* Next 24 hours countdown strip */}
        {next24hTasks.length > 0 && (
          <View style={styles.soonSection}>
            <Text style={styles.sectionHeading}>{t.comingUpSoon}</Text>
            <View style={styles.soonList}>
              {next24hTasks.map((item) => {
                const cd = formatCountdownLabel(
                  item.due,
                  new Date(clockTick),
                  uiLocale
                );
                return (
                  <View key={item.id} style={styles.soonCard}>
                    <Pressable
                      onPress={() => openTaskEditor(item)}
                      style={{ flex: 1 }}
                    >
                      <View style={styles.soonBadge}>
                        <Text style={styles.soonCountdown}>
                          {cd ?? t.dueNow}
                        </Text>
                      </View>
                      <Text style={styles.soonTitle} numberOfLines={1}>
                        {item.title}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        snoozeTask(item.id, 15).catch(() => {});
                      }}
                      style={styles.miniBtn}
                    >
                      <Text style={styles.miniBtnText}>{t.snooze15m}</Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </View>
        )}
      </ScrollView>

      <TaskEditorModal
        task={null}
        creating={createHour !== null}
        initialDueIso={selectedDueDefaultIso}
        timezone={settings.timezone}
        onClose={() => setCreateHour(null)}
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
  safe: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  todayBtn: {
    paddingHorizontal: 16,
    height: 38,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceElevated,
    justifyContent: "center",
  },
  todayBtnText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontFamily: "ManropeSemi",
  },
  content: {
    paddingHorizontal: SPACING.xl,
    paddingBottom: 24,
  },
  monthSwitch: {flexDirection:"row",gap:8,minHeight:48,alignItems:"center",justifyContent:"center",flex:1},
  slots:{flexDirection:"row",alignItems:"center",flexWrap:"wrap",marginBottom:12,gap:9},
  slotHeading:{fontSize:13,color:COLORS.textSecondary,fontFamily: "ManropeSemi"},
  slotRow:{flexDirection:"row",gap:6,flex:1,flexWrap:"wrap"},
  slot:{paddingHorizontal:9,minHeight:38,flexDirection:"row",gap:4,justifyContent:"center",alignItems:"center",
    borderWidth:1,borderColor:COLORS.border,borderRadius:22},
  slotText:{fontSize:14,fontFamily: "ManropeSemi",fontVariant:["tabular-nums"],color:COLORS.success},
  calendarCard: {paddingVertical:4,marginBottom:8},
  monthNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.md,
  },
  navArrow: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  monthLabel: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontFamily: "ManropeBold",
    letterSpacing: -0.2,
  },
  weekRow: {
    flexDirection: "row",
    marginBottom: 8,
  },
  weekCell: {
    flex: 1,
    textAlign: "center",
    color: COLORS.textMuted,
    fontSize: 11,
    fontFamily: "ManropeBold",
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  dayCell: {
    minHeight:43,
    width: "14.2857%",
    alignItems: "center",
    paddingVertical: 4,
  },
  dayCircle: {
    width: 34,
    height: 34,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  dayToday: {
    backgroundColor: COLORS.accentContainer,
  },
  daySelected: {
    backgroundColor:"#D74519",
    borderRadius:17,
  },
  dayText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontFamily: "ManropeSemi",
  },
  dayTextToday: {
    color: COLORS.accentText,
    fontFamily: "ManropeBold",
  },
  dayTextSelected: {
    color:"#FFFFFF",
    fontFamily: "ManropeBold",
  },
  dotsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    marginTop: 3,
    height: 5,
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.accent,
  },
  dotOnSelected: {
    backgroundColor: COLORS.textPrimary,
  },
  dotDone: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.success,
  },
  dotSpacer: {
    width: 4,
    height: 4,
  },
  dayHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.md,
  },
  sectionHeading: {
    color: COLORS.textPrimary,
    fontSize: 18,
    fontFamily:"Gelasio",
    letterSpacing: -0.3,
  },
  addForDayBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 14,
    height: 36,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
  },
  addForDayText: {
    color: COLORS.onAccent,
    fontSize: 13,
    fontFamily: "ManropeBold",
  },
  emptyDayCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    padding: SPACING.xl,
    alignItems: "center",
    marginBottom: SPACING.lg,
  },
  emptyDayText: {
    fontFamily:"Gelasio",fontSize:21,lineHeight:28,textAlign:"center",color:COLORS.textSecondary,
  },
  timelineWrap: {
    marginBottom: SPACING.md,
  },
  timelineRow: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  spineCol: {
    width: 62,
    alignItems: "center",
    paddingTop: 14,
    marginRight: 8,
  },
  spineTime: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontFamily: "ManropeBold",
    marginBottom: 6,
  },
  spineDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: COLORS.accent,
  },
  spineDotDone: {
    backgroundColor: COLORS.success,
  },
  spineDotStale: {
    backgroundColor: COLORS.warning,
  },
  spineLine: {
    width: 2,
    flex: 1,
    backgroundColor: COLORS.surfaceElevated,
    marginTop: 4,
    marginBottom: 2,
    borderRadius: 1,
  },
  timelineCardSlot: {
    flex: 1,
  },
  soonSection: {
    marginTop: SPACING.lg,
    gap: SPACING.sm,
  },
  soonList: {
    gap: 10,
  },
  soonCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 14,
  },
  soonBadge: {
    alignSelf: "flex-start",
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentContainer,
    marginBottom: 5,
  },
  soonCountdown: {
    color: COLORS.accentText,
    fontSize: 11,
    fontFamily: "ManropeBold",
  },
  soonTitle: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontFamily: "ManropeSemi",
  },
  miniBtn: {
    paddingHorizontal: 14,
    height: 36,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceElevated,
    justifyContent: "center",
  },
  miniBtnText: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontFamily: "ManropeBold",
  },
}));
