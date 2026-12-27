import {paperStyles} from "./usePaper";
import React, { useEffect, useRef } from "react";
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import type { PendingConfirmation, AlertMode } from "../types";
import {ModePicker,modeLabels} from "./ReminderSettings";
import {resolvedMode} from "../domain/alerts";
import { MIN_TOUCH_TARGET, RADII, SPACING } from "../constants/theme";
import { formatDueLabel } from "../domain/dateParser";
import { dueDay, taskTitleKey } from "../domain/voiceSave";
import { CATEGORY_META, categoryLabel, recurrenceLabel } from "../domain/recurrence";
import { useApp } from "../context/AppContext";

interface Props {
  pending: PendingConfirmation;
  timezone: string;
  onSaveNow: (id: string, modes?: Record<number, AlertMode | null>) => void;
  onCorrect: () => void;
  onCancel: () => void;
  onSelectCandidate: (confirmationId: string, taskId: string) => void;
}


export function ConfirmationCard({
  pending,
  timezone,
  onSaveNow,
  onCorrect,
  onCancel,
  onSelectCandidate,
}: Props) {
  const [COLORS, styles] = useStyles();
  const { t, uiLocale, tasks, settings } = useApp();
  const [picking, setPicking] = React.useState<number | null>(null);
  const [modes, setModes] = React.useState<Record<number,AlertMode|null>>({});
  const paused = useRef(false);
  const { height } = useWindowDimensions();
  const save = useRef(onSaveNow);
  save.current = onSaveNow;
  const progress = useRef(new Animated.Value(1)).current;
  const reduced = useReducedMotion();
  const { response } = pending;

  const isClarify =
    response.needs_clarification &&
    Boolean(pending.candidateTasks && pending.candidateTasks.length > 0);
  const isDelete = response.intent === "delete_task" && !isClarify;
  const canEdit = !isClarify && !isDelete;
  const { autoSaveMs } = pending;
  const shouldAutoSave = autoSaveMs > 0 && picking === null && !paused.current;

  useEffect(() => {
    if (!shouldAutoSave) return;
    progress.setValue(1);

    const anim = Animated.timing(progress, {
      toValue: 0,
      duration: autoSaveMs,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    if (!reduced) anim.start();

    const timer = setTimeout(() => {
      if (!paused.current) save.current(pending.id);
    }, autoSaveMs);

    return () => {
      anim.stop();
      clearTimeout(timer);
    };
  }, [pending.id, progress, shouldAutoSave, autoSaveMs]);

  return (
    <View
      style={styles.card}
      accessibilityLiveRegion="polite"
      accessibilityLabel="Voice task confirmation"
    >
      {shouldAutoSave && (
        <View style={styles.progressTrack}>
          <Animated.View
            style={[styles.progressFill, { transform: [{scaleX: progress}] }]}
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
            : !shouldAutoSave
            ? ({en: "Check before saving", hi: "सेव करने से पहले जाँचें", mr: "जतन करण्यापूर्वी तपासा"})[uiLocale]
            : t.savingInSeconds(autoSaveMs / 1000)}
        </Text>

        <ScrollView key={pending.id} style={{maxHeight:height * 0.42}} showsVerticalScrollIndicator>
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
              const duplicate = tasks.find(item => item.status !== "completed" &&
                taskTitleKey(item.title) === taskTitleKey(taskItem.title) &&
                dueDay(item.due, timezone) === dueDay(taskItem.due, timezone));
              const showCat = taskItem.category !== "personal";
              const showRec = taskItem.recurrence !== "none";
              return (
                <View key={idx} style={styles.taskPreview}>
                  {duplicate && <Text style={[styles.kicker, { color: COLORS.warning }]}>
                    {{ en: "Updates an existing task", hi: "मौजूदा काम बदलेगा", mr: "आधीचे काम बदलेल" }[uiLocale]}
                  </Text>}
                  <Text style={styles.headline}>{taskItem.title}</Text>
                  <Text style={styles.subtitle}>
                    {formatDueLabel(taskItem.due, new Date(), timezone, uiLocale)}
                    {taskItem.reminder_minutes_before != null && " · " + (taskItem.reminder_minutes_before
                      ? ({en:"Alert "+taskItem.reminder_minutes_before+" min early",mr:taskItem.reminder_minutes_before+" मिनिटे आधी",hi:taskItem.reminder_minutes_before+" मिनट पहले"})[uiLocale]
                      : ({en:"At time only",mr:"फक्त ठरलेल्या वेळी",hi:"केवल तय समय पर"})[uiLocale])}
                    {taskItem.priority !== "normal" ? ` · ${taskItem.priority}` : ""}
                  </Text>
                  {taskItem.due && <>
                    <Pressable accessibilityRole="button" style={{minHeight:42,justifyContent:"center"}}
                      onPress={()=>{paused.current=true;setPicking(picking===idx?null:idx);}}>
                      <Text style={{color:COLORS.accentText,fontFamily: "ManropeBold"}}>
                        {{en:"Alert",hi:"अलर्ट",mr:"सूचना"}[uiLocale]} · {modeLabels[uiLocale][resolvedMode(
                          (idx in modes ? modes[idx] : duplicate?.alertMode) ?? settings.alertMode ?? "smart",
                          taskItem.priority,taskItem.category)]}  ▾
                      </Text>
                    </Pressable>
                    {picking===idx && <ModePicker inherit value={idx in modes?modes[idx]:duplicate?.alertMode??null}
                      priority={taskItem.priority} category={taskItem.category}
                      onSelect={mode=>{setModes({...modes,[idx]:mode});setPicking(null);}}/>}
                  </>}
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
                              { color: COLORS.textPrimary },
                            ]}
                          >
                            {categoryLabel(taskItem.category,uiLocale)}
                          </Text>
                        </View>
                      )}
                      {showRec && (
                        <View style={styles.previewRepeatPill}>
                          <Text style={styles.previewRepeatText}>
                            ↻ {recurrenceLabel(taskItem.recurrence,uiLocale)}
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

        <Text style={styles.transcriptText} numberOfLines={2}>“{pending.transcript}”</Text>

        </ScrollView>
        <View style={styles.actions}>
          <Pressable
            onPress={onCancel}
            style={styles.secondaryBtn}
            accessibilityRole="button"
            accessibilityLabel="Cancel voice action"
          >
            <Text style={styles.secondaryBtnText}>{t.cancel}</Text>
          </Pressable>

          {canEdit && (
            <Pressable
              onPress={onCorrect}
              style={styles.secondaryBtn}
              accessibilityRole="button"
              accessibilityLabel="Edit parsed task"
            >
              <Text style={styles.secondaryBtnText}>{t.edit}</Text>
            </Pressable>
          )}

          {!isClarify && (
            <Pressable
              onPress={() => onSaveNow(pending.id, modes)}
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

const useStyles = paperStyles(COLORS => StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.specular,
    overflow: "hidden",
    elevation: 8,
  },
  progressTrack: {
    height: 3,
    backgroundColor: COLORS.surfaceHigh,
  },
  progressFill: {
    height: "100%",
    transformOrigin: "left center",
    backgroundColor: COLORS.accentText,
  },
  inner: {
    padding: SPACING.lg,
  },
  kicker: {
    color: COLORS.accentText,
    fontSize: 12,
    fontFamily: "ManropeBold",
    lineHeight: 18,
    marginBottom: 8,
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
    fontFamily: "ManropeSemi",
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
    fontFamily: "ManropeSemi",
  },
  headline: {
    color: COLORS.textPrimary,
    fontSize: 22,
    fontFamily:"Gelasio",
    lineHeight: 28,
    letterSpacing: -0.2,
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontFamily: "Manrope",
    marginTop: 3,
  },
  transcriptText: {
    color: COLORS.textSecondary,
    fontFamily: "Manrope", fontSize: 14,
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
    fontFamily: "ManropeSemi",
  },
  candidateSub: {
    color: COLORS.textMuted,
    fontFamily: "Manrope", fontSize: 12,
    marginTop: 2,
  },
  actions: {
    marginTop:12,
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
    fontFamily: "ManropeSemi",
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
    fontFamily: "ManropeBold",
  },
  dangerBtnText: {
    color: COLORS.onAccent,
  },
}));
