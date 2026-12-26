import {DeleteSheet} from "./DeleteSheet";
import {paperStyles} from "./usePaper";
import { ModePicker } from "./ReminderSettings";
import type { AlertMode } from "../types";
import React, { useEffect, useState } from "react";
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type {
  StoredTaskStatus,
  TaskCategory,
  TaskPriority,
  TaskRecurrence,
  TaskWithComputed,
} from "../types";
import { MIN_TOUCH_TARGET, RADII, SPACING } from "../constants/theme";
import {
  formatDueLabel,
  formatIsoWithOffset,
  getWallClockParts,
  makeWallClockDate,
} from "../domain/dateParser";
import {
  ALL_TASK_CATEGORIES,
  ALL_TASK_RECURRENCES,
  categoryLabel,
  recurrenceLabel,
} from "../domain/recurrence";
import { getDefaultRevivalDue } from "../domain/stale";
import { parseVoiceTranscript } from "../services/aiClient";
import { useApp } from "../context/AppContext";

interface Props {
  /** Pass `task` to edit an existing task, or `creating = true` to create a brand-new task. */
  task: TaskWithComputed | null;
  creating?: boolean;
  initialDueIso?: string | null;
  timezone: string;
  onClose: () => void;
  onCreate?: (input: {
    title: string;
    status: StoredTaskStatus;
    due: string | null;
    alertMode?: AlertMode | null;
    priority: TaskPriority;
    category: TaskCategory;
    recurrence: TaskRecurrence;
    notes: string | null;
  }) => Promise<void>;
  onSave: (
    taskId: string,
    patch: {
      title: string;
      status: StoredTaskStatus;
      due: string | null;
      alertMode?: AlertMode | null;
      priority: TaskPriority;
      category: TaskCategory;
      recurrence: TaskRecurrence;
      notes: string | null;
    }
  ) => Promise<void>;
  onDelete: (task: TaskWithComputed) => Promise<void>;
}

export function TaskEditorModal({
  task,
  creating = false,
  initialDueIso = null,
  timezone,
  onClose,
  onCreate,
  onSave,
  onDelete,
}: Props) {
  const [COLORS, styles] = useStyles();
  const { t, uiLocale, settings } = useApp();
  const [checkingTime,setCheckingTime] = useState(false);
  const requestId = React.useRef(0);
  const isOpen = Boolean(task) || creating;
  const isCreateMode = !task && creating;

  const [title, setTitle] = useState("");
  const [status, setStatus] = useState<StoredTaskStatus>("pending");
  const [due, setDue] = useState<string | null>(null);
  const [dueQuickText, setDueQuickText] = useState("");
  const [alertMode, setAlertMode] = useState<AlertMode | null>(null);
  const [priority, setPriority] = useState<TaskPriority>("normal");
  const [category, setCategory] = useState<TaskCategory>("personal");
  const [recurrence, setRecurrence] = useState<TaskRecurrence>("none");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    requestId.current++;
    setCheckingTime(false);
    if (task) {
      setTitle(task.title);
      setStatus(task.status);
      setDue(task.due);
      setDueQuickText("");
      setAlertMode(task.alertMode ?? null);
      setPriority(task.priority);
      setCategory(task.category ?? "personal");
      setRecurrence(task.recurrence ?? "none");
      setNotes(task.notes ?? "");
    } else if (creating) {
      setTitle("");
      setStatus("pending");
      setDue(initialDueIso ?? null);
      setDueQuickText("");
      setAlertMode(null);
      setPriority("normal");
      setCategory("personal");
      setRecurrence("none");
      setNotes("");
    }
  }, [task, creating, initialDueIso]);

  const [deleting,setDeleting]=useState(false);
  useEffect(()=>setDeleting(false),[task?.id,isOpen]);
  if (!isOpen) return null;

  const applyPresetDue = (
    preset: "in_30m" | "evening" | "tomorrow_5pm" | "none"
  ) => {
    requestId.current++;
    setCheckingTime(false);
    setDueQuickText("");
    const now = new Date();
    const parts = getWallClockParts(now, timezone);
    if (preset === "none") {
      setDue(null);
      return;
    }
    if (preset === "in_30m") {
      setDue(formatIsoWithOffset(new Date(now.getTime() + 30 * 60_000), timezone));
      return;
    }
    if (preset === "evening") {
      setDue(getDefaultRevivalDue(now, timezone).dueIso);
      return;
    }
    const d = makeWallClockDate(
      parts.year,
      parts.month,
      parts.day + 1,
      17,
      0,
      timezone
    );
    setDue(formatIsoWithOffset(d, timezone));
  };

  const applyNaturalDueText = async () => {
    if (!dueQuickText.trim() || checkingTime) return null;
    const id=++requestId.current;
    setCheckingTime(true);
    const result=await parseVoiceTranscript({
      transcript:dueQuickText.trim(), language:settings.language, timezone,
      openTasks:[], purpose:"due_only",
    });
    if (requestId.current !== id) return null;
    setCheckingTime(false);
    const iso=result.kind==="parsed" && result.response.intent==="create_task" &&
      result.response.tasks.length===1 && result.response.tasks[0].due;
    if (!iso) {
      Alert.alert(t.dueLabel, result.kind==="unavailable"
        ? "AI is unavailable. Try again or choose a preset time."
        : "Please give one date or time, for example tomorrow at 5 PM.");
      return null;
    }
    setDue(iso);
    setDueQuickText("");
    return iso;
  };

  const handleSave = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      Alert.alert(t.titleLabel, t.titlePlaceholder);
      return;
    }
    if (checkingTime) return;
    const finalDue = dueQuickText.trim() ? await applyNaturalDueText() : due;
    if (dueQuickText.trim() && !finalDue) return;
    const payload = {
      title: cleanTitle.slice(0, 120),
      status,
      due: finalDue,
      alertMode,
      priority,
      category,
      recurrence,
      notes: notes.trim() ? notes.trim().slice(0, 240) : null,
    };
    if (isCreateMode && onCreate) {
      await onCreate(payload);
      onClose();
      return;
    }
    if (task) {
      await onSave(task.id, payload);
    }
  };

  const handleDelete=()=>setDeleting(true);

  return (
    <Modal
      visible={isOpen}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      {deleting && task && <DeleteSheet title={task.title} cancel={()=>setDeleting(false)}
        confirm={()=>{setDeleting(false);onClose();void onDelete(task);}}/>}
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={styles.headerTitle}>
              {isCreateMode ? t.newTaskTitle : t.editTaskTitle}
            </Text>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close editor"
              style={styles.closeBtn}
            >
              <Text style={styles.closeText}>{t.cancel}</Text>
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.scrollContent}
          >
            {task?.rawTranscript && (
              <Text style={styles.transcriptNote}>
                {t.spokenPrefix}: "{task.rawTranscript}"
              </Text>
            )}

            <Text style={styles.label}>{t.titleLabel}</Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              maxLength={120}
              autoFocus={isCreateMode}
              placeholder={t.titlePlaceholder}
              placeholderTextColor={COLORS.textMuted}
              style={[styles.input,styles.titleField]}
              accessibilityLabel="Task title"
            />

            {!isCreateMode && (
              <>
                <Text style={styles.label}>{t.statusLabel}</Text>
                <View style={styles.segmented}>
                  {(
                    ["pending", "in_progress", "completed"] as StoredTaskStatus[]
                  ).map((st) => {
                    const selected = status === st;
                    return (
                      <Pressable
                        key={st}
                        onPress={() => setStatus(st)}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        style={[
                          styles.segmentItem,
                          selected && styles.segmentItemSelected,
                        ]}
                      >
                        <Text
                          style={[
                            styles.segmentText,
                            selected && styles.segmentTextSelected,
                          ]}
                        >
                          {st === "in_progress"
                            ? t.statusInProgress
                            : st === "completed"
                            ? t.statusDone
                            : t.statusOpen}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            )}

            <Text style={styles.label}>
              {t.dueLabel} · {formatDueLabel(due, new Date(), timezone, uiLocale)}
            </Text>
            <View style={styles.chipRow}>
              <Pressable
                onPress={() => applyPresetDue("in_30m")}
                style={styles.chip}
              >
                <Text style={styles.chipText}>+30m</Text>
              </Pressable>
              <Pressable
                onPress={() => applyPresetDue("evening")}
                style={styles.chip}
              >
                <Text style={styles.chipText}>{t.presetTonight}</Text>
              </Pressable>
              <Pressable
                onPress={() => applyPresetDue("tomorrow_5pm")}
                style={styles.chip}
              >
                <Text style={styles.chipText}>{t.presetTomorrow5}</Text>
              </Pressable>
              <Pressable
                onPress={() => applyPresetDue("none")}
                style={styles.chip}
              >
                <Text style={styles.chipText}>{t.presetClear}</Text>
              </Pressable>
            </View>

            <View style={styles.inlineRow}>
              <TextInput
                value={dueQuickText}
                editable={!checkingTime}
                onChangeText={setDueQuickText}
                placeholder={t.quickDatePlaceholder}
                placeholderTextColor={COLORS.textMuted}
                style={[styles.input, { flex: 1, marginBottom: 0 }]}
              />
              <Pressable
                disabled={checkingTime}
                onPress={applyNaturalDueText}
                style={styles.setDueBtn}
                accessibilityRole="button"
                accessibilityLabel="Parse natural due time"
              >
                <Text style={styles.setDueText}>{t.setBtn}</Text>
              </Pressable>
            </View>

            <ModePicker value={alertMode} onSelect={setAlertMode} inherit priority={priority} category={category} />

            <Text style={styles.label}>{t.priorityLabel}</Text>
            <View style={styles.segmented}>
              {(["low", "normal", "high"] as TaskPriority[]).map((p) => {
                const selected = priority === p;
                return (
                  <Pressable
                    key={p}
                    onPress={() => setPriority(p)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    style={[
                      styles.segmentItem,
                      selected && styles.segmentItemSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.segmentText,
                        selected && styles.segmentTextSelected,
                      ]}
                    >
                      {p === "low"
                        ? t.priorityLow
                        : p === "high"
                        ? t.priorityHigh
                        : t.priorityNormal}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.label}>Category</Text>
            <View style={styles.chipRow}>
              {ALL_TASK_CATEGORIES.map((cat) => {
                const selected = category === cat;
                return (
                  <Pressable
                    key={cat}
                    onPress={() => setCategory(cat)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    style={[
                      styles.chip,
                      selected && {
                        backgroundColor: COLORS.accent,
                        borderWidth: 1,
                        borderColor: COLORS.accent,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected && { color: COLORS.onAccent, fontFamily: "ManropeBold" },
                      ]}
                    >
                      {categoryLabel(cat,uiLocale)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.label}>Repeat</Text>
            <View style={styles.chipRow}>
              {ALL_TASK_RECURRENCES.map((rec) => {
                const selected = recurrence === rec;
                return (
                  <Pressable
                    key={rec}
                    onPress={() => setRecurrence(rec)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    style={[
                      styles.chip,
                      selected && styles.chipSelectedAccent,
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected && styles.chipTextSelectedAccent,
                      ]}
                    >
                      {rec !== "none" && "↻ "}{recurrenceLabel(rec,uiLocale)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.label}>{t.notesLabel}</Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              maxLength={240}
              multiline
              placeholder={t.notesPlaceholder}
              placeholderTextColor={COLORS.textMuted}
              style={[
                styles.input,
                { minHeight: 72, textAlignVertical: "top" },
              ]}
            />
          </ScrollView>

          <View style={styles.footer}>
            {!isCreateMode && (
              <Pressable
                onPress={handleDelete}
                style={styles.deleteBtn}
                accessibilityRole="button"
                accessibilityLabel="Delete task"
              >
                <Text style={styles.deleteText}>{t.delete}</Text>
              </Pressable>
            )}
            <Pressable
              disabled={checkingTime}
              onPress={handleSave}
              style={styles.saveBtn}
              accessibilityRole="button"
              accessibilityLabel={isCreateMode ? "Create task" : "Save task changes"}
            >
              <Text style={styles.saveText}>
                {checkingTime ? "…" : isCreateMode ? t.addTask : t.save}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const useStyles = paperStyles(COLORS => StyleSheet.create({
  titleField: {
    backgroundColor: COLORS.bgSubtle, borderColor: COLORS.borderStrong, borderWidth:1,
    fontSize:20,fontFamily: "ManropeSemi",minHeight:62,
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(4, 6, 19, 0.78)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADII.xxl,
    borderTopRightRadius: RADII.xxl,
    borderTopWidth: 1,
    borderColor: COLORS.specular,
    height: "94%",
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.xl,
  },
  handle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.surfaceHigh,
    marginBottom: SPACING.md,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.sm,
  },
  headerTitle: {
    color: COLORS.textPrimary,
    fontSize: 27,
    fontFamily: "Gelasio",
    letterSpacing: -0.4,
  },
  closeBtn: {
    minHeight: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceElevated,
    justifyContent: "center",
    paddingHorizontal: SPACING.md,
  },
  closeText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontFamily: "ManropeSemi",
  },
  scrollContent: {
    paddingBottom: SPACING.lg,
  },
  transcriptNote: {
    color: COLORS.textMuted,
    fontFamily: "Manrope", fontSize: 13,
    marginBottom: SPACING.sm,
  },
  label: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontFamily: "ManropeSemi",
    letterSpacing: 0.3,
    textTransform: "uppercase",
    marginBottom: 8,
    marginTop: SPACING.md,
  },
  input: {
    backgroundColor: COLORS.bg,
    borderWidth:1,borderColor:COLORS.borderStrong,borderRadius: 13,
    color: COLORS.textPrimary,
    fontFamily: "Manrope", fontSize: 15,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 13,
    marginBottom: SPACING.xs,
  },
  segmented: {
    flexDirection: "row",
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: RADII.pill,
    padding: 4,
    marginBottom: SPACING.xs,
  },
  segmentItem: {
    flex: 1,
    minHeight: 40,
    borderRadius: RADII.pill,
    justifyContent: "center",
    alignItems: "center",
  },
  segmentItemSelected: {
    backgroundColor: COLORS.accent,
  },
  segmentText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontFamily: "ManropeSemi",
  },
  segmentTextSelected: {
    color: COLORS.onAccent,
    fontFamily: "ManropeBold",
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: SPACING.sm,
  },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceElevated,
    justifyContent: "center",
  },
  chipText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontFamily: "Manrope",
  },
  chipSelectedAccent: {
    backgroundColor: COLORS.accent,
  },
  chipTextSelectedAccent: {
    color: COLORS.onAccent,
    fontFamily: "ManropeBold",
  },
  inlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: SPACING.xs,
  },
  setDueBtn: {
    minHeight: 48,
    paddingHorizontal: 18,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.surfaceHigh,
    justifyContent: "center",
    alignItems: "center",
  },
  setDueText: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontFamily: "ManropeSemi",
  },
  footer: {
    flexDirection: "row",
    gap: SPACING.sm,
    paddingTop: SPACING.md,
  },
  deleteBtn: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.dangerSoft,
    justifyContent: "center",
    alignItems: "center",
  },
  deleteText: {
    color: COLORS.danger,
    fontFamily: "ManropeBold",
    fontSize: 15,
  },
  saveBtn: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    justifyContent: "center",
    alignItems: "center",
  },
  saveText: {
    color: COLORS.onAccent,
    fontFamily: "ManropeBold",
    fontSize: 15,
  },
}));
