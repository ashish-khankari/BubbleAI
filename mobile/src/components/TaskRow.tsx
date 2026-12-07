import React, { useRef } from "react";
import { Alert, Pressable, StyleSheet, Text, Vibration, View } from "react-native";
import { Swipeable } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
} from "react-native-reanimated";
import { AppIcon } from "./AppIcon";
import type { TaskWithComputed } from "../types";
import { COLORS, RADII, SPACING } from "../constants/theme";
import { formatCountdownLabel, formatDueLabel } from "../domain/dateParser";
import { CATEGORY_META, RECURRENCE_LABELS } from "../domain/recurrence";
import { useApp } from "../context/AppContext";

interface Props {
  task: TaskWithComputed;
  timezone: string;
  onToggleComplete: (task: TaskWithComputed) => void;
  onPressEdit: (task: TaskWithComputed) => void;
  onConfirmDelete: (task: TaskWithComputed) => void;
}

export function TaskRow({
  task,
  timezone,
  onToggleComplete,
  onPressEdit,
  onConfirmDelete,
}: Props) {
  const { uiLocale, t, clockTick } = useApp();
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

  const badgeText = countdown ?? dueLabel;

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

  const promptDelete = () => {
    swipeRef.current?.close();
    Alert.alert(t.deleteConfirmTitle, `"${task.title}"`, [
      { text: t.cancel, style: "cancel" },
      {
        text: t.delete,
        style: "destructive",
        onPress: () => onConfirmDelete(task),
      },
    ]);
  };

  const renderRightActions = () => (
    <View style={styles.swipeWrap}>
      <Pressable
        onPress={promptDelete}
        accessibilityRole="button"
        accessibilityLabel={`Delete task ${task.title}`}
        style={styles.swipeDeleteAction}
      >
        <AppIcon name="trash-outline" size={20} color="#FFFFFF" />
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
  if (countdown && dueLabel) {
    subTags.push(dueLabel);
  }

  const showCategoryPill = !isCompleted && task.category !== "personal";
  const showRecurrencePill = !isCompleted && task.recurrence !== "none";
  const categoryMeta = CATEGORY_META[task.category] ?? CATEGORY_META.personal;

  return (
    <Swipeable
      ref={swipeRef}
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
                  <View
                    style={[
                      styles.metaPill,
                      { backgroundColor: categoryMeta.tint },
                    ]}
                  >
                    <Text
                      style={[
                        styles.metaPillText,
                        { color: categoryMeta.color },
                      ]}
                      numberOfLines={1}
                    >
                      {categoryMeta.label}
                    </Text>
                  </View>
                )}
                {showRecurrencePill && (
                  <View style={styles.repeatPill}>
                    <Text style={styles.repeatPillText} numberOfLines={1}>
                      ↻ {RECURRENCE_LABELS[task.recurrence]}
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

          {badgeText && !isCompleted && (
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
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 66,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    marginBottom: 10,
    paddingRight: SPACING.md,
  },
  cardNear: {
    backgroundColor: COLORS.surfaceTinted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
  },
  cardStale: {
    backgroundColor: COLORS.warningContainer,
  },
  cardCompleted: {
    backgroundColor: COLORS.bgSubtle,
    opacity: 0.72,
  },
  checkboxHit: {
    width: 52,
    minHeight: 62,
    alignItems: "center",
    justifyContent: "center",
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: COLORS.textMuted,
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
    opacity: 0.65,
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
    fontSize: 16,
    fontWeight: "500",
    lineHeight: 21,
    letterSpacing: -0.15,
  },
  titleCompleted: {
    color: COLORS.textMuted,
    textDecorationLine: "line-through",
    fontWeight: "400",
  },
  subMeta: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  pillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
  },
  metaPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
  },
  metaPillText: {
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.1,
  },
  repeatPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceElevated,
  },
  repeatPillText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: "600",
  },
  notes: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  timeBadge: {
    backgroundColor: COLORS.surfaceElevated,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    maxWidth: 128,
  },
  timeBadgeNear: {
    backgroundColor: COLORS.accentContainer,
  },
  timeBadgeStale: {
    backgroundColor: COLORS.warningSoft,
  },
  timeBadgeUpcoming: {
    backgroundColor: COLORS.infoContainer,
  },
  timeBadgeText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "600",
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
  swipeWrap: {
    justifyContent: "center",
    paddingLeft: 8,
    marginBottom: 10,
  },
  swipeDeleteAction: {
    width: 64,
    flex: 1,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.danger,
    justifyContent: "center",
    alignItems: "center",
  },
});
