import {DeleteSheet} from "./DeleteSheet";
import {paperStyles} from "./usePaper";
import React, { useRef } from "react";
import { Pressable, StyleSheet, Text, Vibration, View } from "react-native";
import { Swipeable } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
} from "react-native-reanimated";
import { AppIcon } from "./AppIcon";
import type { TaskWithComputed } from "../types";
import { RADII, SPACING } from "../constants/theme";
import { formatCountdownLabel, formatDueLabel } from "../domain/dateParser";
import { categoryLabel, recurrenceLabel } from "../domain/recurrence";
import { useApp } from "../context/AppContext";

interface Props {
  task: TaskWithComputed;
  timezone: string;
  timeline?: boolean;
  onToggleComplete: (task: TaskWithComputed) => void;
  onPressEdit: (task: TaskWithComputed) => void;
  onConfirmDelete: (task: TaskWithComputed) => void;
}

export function TaskRow({
  task,
  timezone,
  timeline = false,
  onToggleComplete,
  onPressEdit,
  onConfirmDelete,
}: Props) {
  const [COLORS, styles] = useStyles();
  const { uiLocale, t, clockTick, snoozeTask } = useApp();
  const swipeRef = useRef<Swipeable>(null);
  const checkScale = useSharedValue(1);
  const isCompleted = task.status === "completed";
  const now = new Date(clockTick);

  const dueMs = task.due ? Date.parse(task.due) : NaN;
  const isNearDue =
    !isCompleted &&
    !task.isStale &&
    !Number.isNaN(dueMs) &&
    dueMs >= clockTick &&
    dueMs - clockTick <= 60 * 60 * 1000;

  const isTodayDue =
    !isCompleted &&
    !task.isStale &&
    !isNearDue &&
    !Number.isNaN(dueMs) &&
    dueMs >= clockTick &&
    dueMs - clockTick <= 18 * 60 * 60 * 1000;

  const countdown = isNearDue
    ? formatCountdownLabel(task.due, now, uiLocale)
    : null;

  const dueLabel = task.due
    ? formatDueLabel(task.due, now, timezone, uiLocale)
    : null;

  const badgeText = timeline ? null : countdown ?? dueLabel?.replace(/^(Today|आज), /, "");

  const checkAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: checkScale.value }],
  }));

  const handleCheckPress = () => {
    checkScale.value = withSequence(
      withSpring(0.82, { damping: 14, stiffness: 420 }),
      withSpring(1.12, { damping: 12, stiffness: 360 }),
      withSpring(1, { damping: 14, stiffness: 300 })
    );
    try {
      Vibration.vibrate(12);
    } catch {
      // ignore
    }
    onToggleComplete(task);
  };

  const [deleting,setDeleting]=React.useState(false);
  const promptDelete=()=>{
    swipeRef.current?.close();
    setDeleting(true);
  };

  const renderRightActions = () => (
    <View style={styles.swipeWrap}>
      <Pressable
        onPress={promptDelete}
        accessibilityRole="button"
        accessibilityLabel={`Delete task ${task.title}`}
        style={styles.swipeDeleteAction}
      >
        <AppIcon name="trash-outline" size={20} color={COLORS.onAccent} />
      </Pressable>
    </View>
  );

  const subTags: string[] = [];
  if (task.status === "in_progress" && !isCompleted) {
    subTags.push(t.inProgressTag);
  }
  if (task.needsReview && !isCompleted) {
    subTags.push(t.reviewTag);
  }
  if (!timeline && countdown && dueLabel) {
    subTags.push(dueLabel);
  }

  const showCategoryPill = task.category !== "personal";
  const showRecurrencePill = task.recurrence !== "none";

  return (
    <>
    {deleting && <DeleteSheet title={task.title} cancel={()=>setDeleting(false)}
      confirm={()=>{setDeleting(false);onConfirmDelete(task);}}/>}
    <Swipeable
      ref={swipeRef}
      renderLeftActions={isCompleted ? undefined : () => (
        <Pressable accessibilityRole="button" accessibilityLabel={t.snooze15m}
          style={styles.snooze} onPress={() => {
            swipeRef.current?.close();
            snoozeTask(task.id,15).catch(() => {});
          }}>
          <Text style={{color:COLORS.onAccent,fontFamily: "ManropeBold"}}>{t.snooze15m}</Text>
        </Pressable>
      )}
      overshootLeft={false}
      renderRightActions={renderRightActions}
      overshootRight={false}
    >
      <View
        style={[
          styles.card,
          isNearDue && styles.cardNear,
          task.isStale && !isCompleted && styles.cardStale,
          isCompleted && styles.cardCompleted,
        ]}
      >
        <Pressable
          onPress={handleCheckPress}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: isCompleted }}
          accessibilityLabel={
            isCompleted
              ? `Mark ${task.title} as not done`
              : `Mark ${task.title} as done`
          }
          style={styles.checkboxHit}
        >
          <Animated.View
            style={[
              styles.checkbox,
              isCompleted && styles.checkboxChecked,
              task.isStale && !isCompleted && styles.checkboxStale,
              isNearDue && styles.checkboxNear,
              checkAnimStyle,
            ]}
          >
            {isCompleted && (
              <AppIcon name="checkmark" size={14} color={COLORS.onAccent} />
            )}
          </Animated.View>
        </Pressable>

        <Pressable
          onPress={() => onPressEdit(task)}
          accessibilityRole="button"
          accessibilityLabel={`Edit task ${task.title}`}
          style={({ pressed }) => [
            styles.contentHit,
            pressed && styles.contentPressed,
          ]}
        >
          <View style={styles.mainCol}>
            <View style={styles.titleRow}>
              {task.priority === "high" && !isCompleted && (
                <View style={styles.priorityDot} />
              )}
              <Text
                style={[styles.title, isCompleted && styles.titleCompleted]}
                numberOfLines={2}
              >
                {task.title}
              </Text>
            </View>

            {(showCategoryPill || showRecurrencePill) && (
              <View style={styles.pillRow}>
                {showCategoryPill && (
                  <View style={styles.metaPill}>
                    <View style={{width:6,height:6,borderRadius:3,backgroundColor:({work:"#327AA1",calls:"#289981",errands:"#D85A27",health:"#9963A7",bills:"#D69537",personal:"#7F869B"})[task.category]}}/>
                    <Text style={[styles.metaPillText,{color:COLORS.textSecondary}]}
                      numberOfLines={1}
                    >
                      {categoryLabel(task.category,uiLocale)}
                    </Text>
                  </View>
                )}
                {showRecurrencePill && (
                  <View style={styles.repeatPill}>
                    <Text style={styles.repeatPillText} numberOfLines={1}>
                      ↻ {recurrenceLabel(task.recurrence,uiLocale)}
                    </Text>
                  </View>
                )}
              </View>
            )}

            {subTags.length > 0 && (
              <Text style={styles.subMeta} numberOfLines={1}>
                {subTags.join(" · ")}
              </Text>
            )}

            {task.notes && !isCompleted && (
              <Text style={styles.notes} numberOfLines={1}>
                {task.notes}
              </Text>
            )}
          </View>

          {badgeText && (
            <View
              style={[
                styles.timeBadge,
                isNearDue && styles.timeBadgeNear,
                task.isStale && styles.timeBadgeStale,
                !isNearDue && !task.isStale && !isTodayDue && styles.timeBadgeUpcoming,
              ]}
            >
              <Text
                style={[
                  styles.timeBadgeText,
                  isNearDue && styles.timeBadgeTextNear,
                  task.isStale && styles.timeBadgeTextStale,
                  !isNearDue &&
                    !task.isStale &&
                    !isTodayDue &&
                    styles.timeBadgeTextUpcoming,
                ]}
                numberOfLines={1}
              >
                {badgeText}
              </Text>
            </View>
          )}
        </Pressable>
      </View>
    </Swipeable>
    </>
  );
}

const useStyles = paperStyles(COLORS => StyleSheet.create({
  card: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.borderStrong,
    flexDirection: "row",
    alignItems: "center",
    minHeight: 74,
    backgroundColor: COLORS.bg,
  },
  cardNear: {borderBottomColor: COLORS.accentSoft},
  cardStale: {borderBottomColor: COLORS.warningSoft},
  cardCompleted: {opacity: 0.8},
  checkboxHit: {
    width: 36,marginLeft:-2,
    paddingRight: 10,
    minHeight: 62,
    alignItems: "center",
    justifyContent: "center",
  },
  checkbox: {
    width: 23,
    height: 23,
    borderRadius: 12,
    borderWidth:1,
    borderColor: COLORS.textMuted,
    backgroundColor: COLORS.bgSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxChecked: {
    backgroundColor: COLORS.success,
    borderColor: COLORS.success,
  },
  checkboxStale: {
    borderColor: COLORS.warning,
  },
  checkboxNear: {
    borderColor: COLORS.accent,
  },
  contentHit: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    gap: SPACING.sm,
  },
  contentPressed: {
    opacity: 0.8,
    transform: [{translateX: 2}],
  },
  mainCol: {
    flex: 1,
    gap: 3,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  priorityDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: COLORS.accent,
  },
  title: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize:16,
    fontFamily: "ManropeSemi",
    lineHeight: 23,
    letterSpacing: -0.15,
  },
  titleCompleted: {
    color: COLORS.textSecondary,
    textDecorationLine: "line-through",
    fontFamily: "Manrope",
  },
  subMeta: {
    color: COLORS.textSecondary,
    fontFamily: "Manrope", fontSize: 12,
  },
  pillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
  },
  metaPill:{flexDirection:"row",gap:6,alignItems:"center"},
  metaPillText: {
    fontSize: 11,
    fontFamily: "ManropeSemi",
    letterSpacing: 0.1,
  },
  repeatPill:{flexShrink:1},
  repeatPillText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontFamily: "ManropeSemi",
  },
  notes: {
    color: COLORS.textMuted,
    fontFamily: "Manrope", fontSize: 12,
  },
  timeBadge: {
    paddingHorizontal:3,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    maxWidth: "42%",
  },
  timeBadgeNear: {
    backgroundColor: COLORS.accentContainer,
  },
  timeBadgeStale: {
    backgroundColor: COLORS.warningSoft,
  },
  timeBadgeUpcoming: {
    backgroundColor: COLORS.bg,
  },
  timeBadgeText: {
    fontVariant: ["tabular-nums"],
    color: COLORS.accent,
    fontSize: 12,
    fontFamily: "ManropeSemi",
  },
  timeBadgeTextNear: {
    color: COLORS.accentText,
  },
  timeBadgeTextStale: {
    color: COLORS.warning,
  },
  timeBadgeTextUpcoming: {
    color: COLORS.info,
  },
  snooze: {
    backgroundColor:COLORS.accent, borderRadius:18, justifyContent:"center",
    marginVertical:7, marginRight:10, paddingHorizontal:16,
  },
  swipeWrap: {
    justifyContent: "center",
    paddingLeft: 8,
    marginVertical: 7,
  },
  swipeDeleteAction: {
    width: 64,
    flex: 1,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.danger,
    justifyContent: "center",
    alignItems: "center",
  },
}));
