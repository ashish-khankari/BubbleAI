import React, { useEffect, useRef } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import type { PendingConfirmation } from "../types";
import { COLORS, MIN_TOUCH_TARGET, RADII, SPACING } from "../constants/theme";
import { formatDueLabel } from "../domain/dateParser";
import { CATEGORY_META, RECURRENCE_LABELS } from "../domain/recurrence";
import { useApp } from "../context/AppContext";

interface Props {
  pending: PendingConfirmation;
  timezone: string;
  onSaveNow: (id: string) => void;
  onEdit: (id: string) => void;
  onCancel: () => void;
  onSelectCandidate: (confirmationId: string, taskId: string) => void;
}

const AUTO_SAVE_MS = 3000;

export function ConfirmationCard({
  pending,
  timezone,
  onSaveNow,
  onEdit,
  onCancel,
  onSelectCandidate,
}: Props) {
  const { t, uiLocale } = useApp();
  const progress = useRef(new Animated.Value(1)).current;
  const { response } = pending;

  const isClarify =
    response.needs_clarification &&
    Boolean(pending.candidateTasks && pending.candidateTasks.length > 0);
  const isDelete = response.intent === "delete_task" && !isClarify;
  const shouldAutoSave = !isClarify && !isDelete;

  useEffect(() => {
    if (!shouldAutoSave) return;
    progress.setValue(1);

    const anim = Animated.timing(progress, {
      toValue: 0,
      duration: AUTO_SAVE_MS,
      useNativeDriver: false,
    });
    anim.start();

    const timer = setTimeout(() => {
      onSaveNow(pending.id);
    }, AUTO_SAVE_MS);

    return () => {
      anim.stop();
      clearTimeout(timer);
    };
  }, [onSaveNow, pending.id, progress, shouldAutoSave]);

  const widthInterpolated = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ["0%", "100%"],
  });

  return (
    <View
      style={styles.card}
      accessibilityLiveRegion="polite"
      accessibilityLabel="Voice task confirmation"
    >
      {shouldAutoSave && (
        <View style={styles.progressTrack}>
          <Animated.View
            style={[styles.progressFill, { width: widthInterpolated }]}
          />
        </View>
      )}

      <View style={styles.inner}>
        <Text
          style={[
            styles.kicker,
            isDelete && { color: COLORS.danger },
            isClarify && { color: COLORS.warning },
          ]}
        >
          {isClarify
            ? t.whichTask
            : isDelete
            ? t.confirmDelete
            : pending.offlineFallback
            ? t.savingOffline
            : t.savingIn3s}
        </Text>

        {isClarify && pending.candidateTasks ? (
          <View style={styles.section}>
            <Text style={styles.headline}>{t.severalMatch}</Text>
            {pending.candidateTasks.map((cand) => (
              <Pressable
                key={cand.id}
                onPress={() => onSelectCandidate(pending.id, cand.id)}
                accessibilityRole="button"
                accessibilityLabel={`Select task ${cand.title}`}
                style={styles.candidateBtn}
              >
                <Text style={styles.candidateTitle} numberOfLines={1}>
                  {cand.title}
                </Text>
                {cand.due && (
                  <Text style={styles.candidateSub}>
                    {formatDueLabel(cand.due, new Date(), timezone)}
                  </Text>
                )}
              </Pressable>
            ))}
          </View>
        ) : isDelete && pending.targetTask ? (
          <View style={styles.section}>
            <Text style={styles.headline}>
              Delete "{pending.targetTask.title}"?
            </Text>
            <Text style={styles.subtitle}>
              Requires confirmation before removing.
            </Text>
          </View>
        ) : response.intent === "create_task" ? (
          <View style={styles.section}>
            {response.tasks.map((taskItem, idx) => {
              const catMeta =
                CATEGORY_META[taskItem.category] ?? CATEGORY_META.personal;
              const showCat = taskItem.category !== "personal";
              const showRec = taskItem.recurrence !== "none";
              return (
                <View key={idx} style={styles.taskPreview}>
                  <Text style={styles.headline}>{taskItem.title}</Text>
                  <Text style={styles.subtitle}>
                    {formatDueLabel(taskItem.due, new Date(), timezone, uiLocale)}
                    {taskItem.priority !== "normal" ? ` · ${taskItem.priority}` : ""}
                  </Text>
                  {(showCat || showRec) && (
                    <View style={styles.previewPills}>
                      {showCat && (
                        <View
                          style={[
                            styles.previewPill,
                            { backgroundColor: catMeta.tint },
                          ]}
                        >
                          <Text
                            style={[
                              styles.previewPillText,
                              { color: catMeta.color },
                            ]}
                          >
                            {catMeta.label}
                          </Text>
                        </View>
                      )}
                      {showRec && (
                        <View style={styles.previewRepeatPill}>
                          <Text style={styles.previewRepeatText}>
                            ↻ {RECURRENCE_LABELS[taskItem.recurrence]}
                          </Text>
                        </View>
                      )}
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        ) : pending.targetTask && response.target ? (
          <View style={styles.section}>
            <Text style={styles.headline}>{pending.targetTask.title}</Text>
            <Text style={styles.subtitle}>
              {response.target.new_status
                ? `Status → ${response.target.new_status.replace("_", " ")}`
                : "Reschedule"}
              {pending.revivalDefaultLabel
                ? ` · ${pending.revivalDefaultLabel}`
                : response.target.new_due
                ? ` · ${formatDueLabel(response.target.new_due, new Date(), timezone)}`
                : ""}
            </Text>
          </View>
        ) : null}

        <Text style={styles.transcriptText} numberOfLines={2}>
          "{pending.transcript}"
        </Text>

        <View style={styles.actions}>
          <Pressable
            onPress={onCancel}
            style={styles.secondaryBtn}
            accessibilityRole="button"
            accessibilityLabel="Cancel voice action"
          >
            <Text style={styles.secondaryBtnText}>{t.cancel}</Text>
          </Pressable>

          {shouldAutoSave && (
            <Pressable
              onPress={() => onEdit(pending.id)}
              style={styles.secondaryBtn}
              accessibilityRole="button"
              accessibilityLabel="Edit parsed task"
            >
              <Text style={styles.secondaryBtnText}>{t.edit}</Text>
            </Pressable>
          )}

          {!isClarify && (
            <Pressable
              onPress={() => onSaveNow(pending.id)}
              style={[styles.primaryBtn, isDelete && styles.dangerBtn]}
              accessibilityRole="button"
              accessibilityLabel={
                isDelete ? "Confirm delete task" : "Save task now"
              }
            >
              <Text
                style={[
                  styles.primaryBtnText,
                  isDelete && styles.dangerBtnText,
                ]}
              >
                {isDelete ? t.delete : t.save}
              </Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.specular,
    overflow: "hidden",
    elevation: 14,
  },
  progressTrack: {
    height: 3,
    backgroundColor: COLORS.surfaceHigh,
  },
  progressFill: {
    height: "100%",
    backgroundColor: COLORS.accent,
  },
  inner: {
    padding: SPACING.lg,
  },
  kicker: {
    color: COLORS.accentText,
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 6,
  },
  section: {
    marginBottom: 8,
  },
  taskPreview: {
    marginBottom: 4,
  },
  previewPills: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 6,
  },
  previewPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  previewPillText: {
    fontSize: 11,
    fontWeight: "600",
  },
  previewRepeatPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceHigh,
  },
  previewRepeatText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: "600",
  },
  headline: {
    color: COLORS.textPrimary,
    fontSize: 18,
    fontWeight: "700",
    lineHeight: 23,
    letterSpacing: -0.2,
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: "500",
    marginTop: 3,
  },
  transcriptText: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginBottom: SPACING.md,
  },
  candidateBtn: {
    minHeight: MIN_TOUCH_TARGET,
    backgroundColor: COLORS.surfaceHigh,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    justifyContent: "center",
    marginTop: SPACING.sm,
  },
  candidateTitle: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: "600",
  },
  candidateSub: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  actions: {
    flexDirection: "row",
    gap: SPACING.sm,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceHigh,
    justifyContent: "center",
    alignItems: "center",
  },
  secondaryBtnText: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: "600",
  },
  primaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    justifyContent: "center",
    alignItems: "center",
  },
  dangerBtn: {
    backgroundColor: COLORS.danger,
  },
  primaryBtnText: {
    color: COLORS.onAccent,
    fontSize: 14,
    fontWeight: "700",
  },
  dangerBtnText: {
    color: "#FFFFFF",
  },
});
