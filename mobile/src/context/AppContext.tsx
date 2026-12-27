import {clearDiagnostics} from "../services/monitoring";
import {clearAssistant} from "../services/assistant";
import {matchesPreview} from "../domain/assistant";
import {getDatabase} from "../db/database";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState, Linking } from "react-native";
import * as Notifications from "expo-notifications";
import NetInfo from "@react-native-community/netinfo";
import * as Crypto from "expo-crypto";
import {
  BubbleOverlay,
  isBubbleOverlayAvailable,
} from "bubble-overlay";
import type {
  AppSettings,
  PendingConfirmation,
  PermissionStatusMap,
  StoredTaskStatus,
  Task,
  TaskCategory,
  TaskPriority,
  TaskRecurrence,
  TaskWithComputed,
  TesterStats,
  UndoEntry,
} from "../types";
import {
  clearCompletedTasks,
  createTask,
  deleteTaskById,
  getTaskById,
  listAllTasks,
  listOpenTaskRefs,
  loadSettings,
  restoreTaskSnapshot,
  saveSettingsPatch,
  updateTask,
  wipeAllLocalData,
} from "../db/taskRepository";
import { computeTesterStats, recordTesterEvent } from "../db/statsRepository";
import {
  getDefaultRevivalDue,
  groupTasksIntoSections,
  isTaskStale,
  withComputedStale,
  type TaskSectionData,
} from "../domain/stale";
import {
  formatIsoWithOffset,
} from "../domain/dateParser";
import {
  computeNextRecurrenceDue,
  RECURRENCE_LABELS,
} from "../domain/recurrence";
import {
  getTranslations,
  resolveUiLocale,
  type ResolvedLocale,
  type TranslationStrings,
} from "../i18n/translations";
import { isAiUnconfigured, parseVoiceTranscript } from "../services/aiClient";
import {
  ACTION_MARK_DONE,
  ACTION_SNOOZE_15M,
  ACTION_SNOOZE_1H,
  cancelAllAppNotifications,
  cancelTaskReminder,
  configureNotificationActions,
  hasNotificationPermission,
  requestNotificationPermission,
  initializeNotificationChannels,
  notifyRejection,
  sendTestTaskNotification,
  syncDailyStaleNudge,
  syncTaskReminder,
} from "../services/notifications";
import { voiceSaveDelay, taskTitleKey, dueDay } from "../domain/voiceSave";
import { validateClientParseResponse } from "../domain/voiceSchema";
import { askVoiceConsent, configureVoice, checkMicrophonePermission, requestMicrophonePermission } from "../services/speechRecognition";
import { REJECT_USER_MESSAGE } from "../constants/theme";
import {switchOwner} from "../db/backup";
import {currentOwner} from "../services/cloud";

interface AppContextValue {
  ready: boolean;
  clockTick: number;
  completionCount: number;
  tasks: TaskWithComputed[];
  nearDueTasks: TaskWithComputed[];
  sections: TaskSectionData[];
  settings: AppSettings;
  uiLocale: ResolvedLocale;
  t: TranslationStrings;
  permissions: PermissionStatusMap;
  bubbleRunning: boolean;
  batteryUnrestricted: boolean;
  exactAlarmsAllowed: boolean;
  aiUnconfigured: boolean;
  voiceEnabled: boolean;
  setVoiceEnabled: (enabled: boolean) => Promise<boolean>;
  isOffline: boolean;
  stats: TesterStats;
  pendingConfirmation: PendingConfirmation | null;
  undoEntry: UndoEntry | null;
  rejectionBanner: string | null;
  editingTask: TaskWithComputed | null;

  refreshAll: () => Promise<void>;
  reloadTaskList: () => Promise<Task[]>;
  reloadAccount: (restored?:boolean, deleted?:boolean) => Promise<void>;
  refreshPermissions: () => Promise<PermissionStatusMap>;
  requestUnrestrictedBattery: () => Promise<void>;
  openExactAlarmSettings: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  setBubbleEnabled: (enabled: boolean) => Promise<boolean>;
  handleSpokenTranscript: (
    transcript: string,
    source: "bubble" | "in_app",
    tapTimestampMs?: number,
    requireReview?: boolean,
    audioResult?: string
  ) => Promise<void>;
  commitPendingConfirmation: (
    confirmationId?: string, modes?: Record<number,Task["alertMode"]>
  ) => Promise<Task | null>;
  cancelPendingConfirmation: () => void;
  selectClarificationCandidate: (
    confirmationId: string,
    taskId: string
  ) => Promise<void>;
  triggerUndo: () => Promise<void>;
  dismissRejectionBanner: () => void;
  openTaskEditor: (task: TaskWithComputed | null) => void;
  moveTasks:(items:{id:string;version:string;time:string}[])=>Promise<void>;
  createManualTask: (input: {
    title: string;
    due: string | null;
    alertMode?: Task["alertMode"];
    priority: TaskPriority;
    category?: TaskCategory;
    recurrence?: TaskRecurrence;
    notes: string | null;
    status?: StoredTaskStatus;
  }) => Promise<Task>;
  toggleTaskComplete: (task: TaskWithComputed) => Promise<void>;
  setTaskStatus: (taskId: string, status: StoredTaskStatus) => Promise<void>;
  snoozeTask: (taskId: string, minutes: number) => Promise<void>;
  clearAllCompleted: () => Promise<void>;
  sendTestAlert: () => Promise<boolean>;
  deleteTaskWithUndo: (task: TaskWithComputed) => Promise<void>;
  saveTaskEdits: (
    taskId: string,
    patch: {
      title: string;
      status: StoredTaskStatus;
      due: string | null;
      alertMode?: Task["alertMode"];
      priority: TaskPriority;
      category?: TaskCategory;
      recurrence?: TaskRecurrence;
      notes: string | null;
    }
  ) => Promise<void>;
  deleteAllUserData: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

const DEFAULT_SETTINGS: AppSettings = {
  onboardingCompleted: false,
  consentAccepted: false,
  bubbleEnabled: false,
  language: "mixed",
  uiLanguage: "auto",
  reminderLeadMinutes: 15,
  timezone: "Asia/Kolkata",
};

const EMPTY_STATS: TesterStats = {
  tasksCreatedToday: 0,
  tasksPerDayAvg: 0,
  totalTasksCreated: 0,
  bubbleOpens: 0,
  avgTapToSavedMs: 0,
  rejectionCount: 0,
  editsWithin10sCount: 0,
  currentStaleCount: 0,
};

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [rawTasks, setRawTasks] = useState<Task[]>([]);
  const [completionCount, setCompletionCount] = useState(0);
  const [clockTick, setClockTick] = useState(() => Date.now());
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [permissions, setPermissions] = useState<PermissionStatusMap>({
    overlay: false,
    microphone: false,
    notifications: false,
  });
  const [bubbleRunning, setBubbleRunning] = useState(false);
  const [batteryUnrestricted, setBatteryUnrestricted] = useState(true);
  const [exactAlarmsAllowed, setExactAlarmsAllowed] = useState(true);
  const [isOffline, setIsOffline] = useState(false);
  const [stats, setStats] = useState<TesterStats>(EMPTY_STATS);

  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);
  const [undoEntry, setUndoEntry] = useState<UndoEntry | null>(null);
  const [rejectionBanner, setRejectionBanner] = useState<string | null>(null);
  const [editingTask, setEditingTask] = useState<TaskWithComputed | null>(null);

  // Refs for stable native event callbacks without re-subscribing
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  // In-memory only. A follow-up may refer to one recently confirmed, still-open task.
  const lastVoiceTask = useRef<{id:string; expiresAt:number} | null>(null);
  const pendingRef = useRef(pendingConfirmation);
  pendingRef.current = pendingConfirmation;
  const undoRef = useRef(undoEntry);
  undoRef.current = undoEntry;
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedTimestampsRef = useRef<Map<string, number>>(new Map());

  const aiUnconfigured = useMemo(() => isAiUnconfigured(), []);

  const uiLocale = useMemo(
    () => resolveUiLocale(settings.uiLanguage, settings.language),
    [settings.uiLanguage, settings.language]
  );

  const t = useMemo(() => getTranslations(uiLocale), [uiLocale]);
  const [voiceEnabled, setVoiceState] = useState(false);
  const voiceAllowed = useRef(false);
  const refreshVoice = useCallback(async () => {
    if (!voiceAllowed.current) return;
    const tasks = await listOpenTaskRefs(50);
    if (voiceAllowed.current) {
      await configureVoice({ tasks, recent: lastVoiceTask.current, timezone: settingsRef.current.timezone });
    }
  }, []);

  const setVoiceEnabled = useCallback(async (enabled: boolean) => {
    if (enabled) {
      if (!settingsRef.current.consentAccepted || aiUnconfigured) return false;
      if (!voiceAllowed.current && !await askVoiceConsent(uiLocale)) return false;
      if (!await requestMicrophonePermission()) return false;
      voiceAllowed.current = true;
      try {
        await refreshVoice();
      } catch (e) {
        voiceAllowed.current = false;
        setVoiceState(false);
        await configureVoice(null);
        throw e;
      }
    } else {
      voiceAllowed.current = false;
      await configureVoice(null);
      pendingRef.current = null;
      setPendingConfirmation(null);
    }
    setVoiceState(voiceAllowed.current);
    return voiceAllowed.current;
  }, [aiUnconfigured, uiLocale, refreshVoice]);

  useEffect(() => {
    if (ready && voiceEnabled) void refreshVoice().catch(() => {});
  }, [ready, voiceEnabled, rawTasks, settings.timezone, refreshVoice]);

  const getReminderOpts = useCallback(() => {
    const s = settingsRef.current;
    return {
      leadMinutes: s.reminderLeadMinutes,
      locale: resolveUiLocale(s.uiLanguage, s.language),
    };
  }, []);

  /**
   * When a recurring task is completed, automatically schedules the next cycle
   * and registers its native exact alarm. Returns the created task (for Undo).
   */
  const spawnNextRecurrenceIfNeeded = useCallback(
    async (completedTask: Task): Promise<Task | null> => {
      if (completedTask.recurrence === "none") return null;
      const nextDue = computeNextRecurrenceDue(
        completedTask.due,
        completedTask.recurrence,
        settingsRef.current.timezone,
        new Date()
      );
      if (!nextDue) return null;

      const nextTask = await createTask({
        alertMode: completedTask.alertMode,
        reminderMinutesBefore: completedTask.reminderMinutesBefore,
        title: completedTask.title,
        due: nextDue,
        priority: completedTask.priority,
        category: completedTask.category,
        recurrence: completedTask.recurrence,
        notes: completedTask.notes,
        rawTranscript: completedTask.rawTranscript,
        needsReview: false,
        status: "pending",
      });
      const notifId = await syncTaskReminder(nextTask, getReminderOpts());
      if (notifId) {
        await updateTask(nextTask.id, { notificationId: notifId });
        nextTask.notificationId = notifId;
      }
      return nextTask;
    },
    [getReminderOpts]
  );

  // Only explicit local completions trigger the animation, never a list
  // refresh, a cloud restore, or an edit to an already completed task.
  const onTaskCompleted = useCallback((task: Task) => {
    setCompletionCount(count => count + 1);
    return spawnNextRecurrenceIfNeeded(task);
  }, [spawnNextRecurrenceIfNeeded]);

  const tasks = useMemo(() => {
    const now = new Date(clockTick);
    return rawTasks.map((tItem) => withComputedStale(tItem, now));
  }, [rawTasks, clockTick]);

  // Tasks due within the next 60 minutes (so user immediately sees what is near!)
  const nearDueTasks = useMemo(() => {
    const horizonMs = clockTick + 60 * 60 * 1000;
    return tasks
      .filter((item) => {
        if (item.status === "completed" || !item.due) return false;
        const ms = Date.parse(item.due);
        return !Number.isNaN(ms) && ms >= clockTick && ms <= horizonMs;
      })
      .sort((a, b) => Date.parse(a.due!) - Date.parse(b.due!));
  }, [tasks, clockTick]);

  const sections = useMemo(() => {
    return groupTasksIntoSections(
      rawTasks,
      new Date(clockTick),
      settings.timezone
    );
  }, [rawTasks, clockTick, settings.timezone]);

  const reloadTaskList = useCallback(async () => {
    const loaded=await listAllTasks();
    setRawTasks(loaded);
    setClockTick(Date.now());
    return loaded;
  }, []);

  const reloadTasksAndStats = useCallback(async () => {
    const loaded = await reloadTaskList();
    const nextStats = await computeTesterStats(loaded);
    setStats(nextStats);
    const loc = resolveUiLocale(
      settingsRef.current.uiLanguage,
      settingsRef.current.language
    );
    await syncDailyStaleNudge(loaded, loc);
    return loaded;
  }, [reloadTaskList]);

  const refreshPermissions = useCallback(async (): Promise<PermissionStatusMap> => {
    const [overlay, mic, notif] = await Promise.all([
      isBubbleOverlayAvailable ? BubbleOverlay.hasOverlayPermission() : false,
      isBubbleOverlayAvailable
        ? BubbleOverlay.hasMicrophonePermission()
        : checkMicrophonePermission(),
      hasNotificationPermission(),
    ]);
    const map = { overlay, microphone: mic, notifications: notif };
    setPermissions(map);

    if (isBubbleOverlayAvailable) {
      const [running, ignoringBattery, exactOk] = await Promise.all([
        BubbleOverlay.isBubbleRunning(),
        BubbleOverlay.isIgnoringBatteryOptimizations(),
        BubbleOverlay.canScheduleExactAlarms(),
      ]);
      setBubbleRunning(running);
      setBatteryUnrestricted(ignoringBattery);
      setExactAlarmsAllowed(exactOk);
    }
    return map;
  }, []);

  const requestUnrestrictedBattery = useCallback(async () => {
    if (!isBubbleOverlayAvailable) return;
    await BubbleOverlay.requestIgnoreBatteryOptimizations();
  }, []);

  const openExactAlarmSettings = useCallback(async () => {
    if (!isBubbleOverlayAvailable) return;
    await BubbleOverlay.openExactAlarmSettings();
  }, []);

  /**
   * Applies Mark Done / Snooze actions tapped directly from native notifications
   * while the main React Native app was closed.
   */
  const drainPendingNotificationActions = useCallback(async () => {
    if (!isBubbleOverlayAvailable) return;
    const actions = await BubbleOverlay.consumePendingNotificationActions();
    if (actions.length === 0) return;

    for (const item of actions) {
      if (!item.taskId) continue;
      if (item.action === "done") {
        const before = await getTaskById(item.taskId);
        const updated = await updateTask(item.taskId, {
          status: "completed",
          notificationId: null,
        });
        if (before && before.status !== "completed" && updated) {
          await spawnNextRecurrenceIfNeeded(updated);
        }
      } else if (item.action === "snooze" && item.newDueMs > 0) {
        const nextDueIso = formatIsoWithOffset(
          new Date(item.newDueMs),
          settingsRef.current.timezone
        );
        await updateTask(item.taskId, {
          status: "pending",
          due: nextDueIso,
          notificationId: `native:${item.taskId}`,
        });
      }
    }
  }, []);

  // Preserve text explicitly saved in older versions. Never re-send it to the AI.
  const importLegacyCaptures = useCallback(async () => {
    if (!isBubbleOverlayAvailable) return;
    for (const item of await BubbleOverlay.consumePendingCaptures()) {
      const text = item.transcript.trim();
      if (!text || !item.id || await getTaskById(item.id)) continue;
      await createTask({ id: item.id, title: text.slice(0, 120), due: null, rawTranscript: text });
    }
  }, []);

  const pushUndo = useCallback((label: string, revert: () => Promise<void>,followId?:string) => {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
    }
    const entry: UndoEntry = {
      followId,
      id: Crypto.randomUUID(),
      label,
      expiresAtMs: Date.now() + 5_000,
      revert,
    };
    setUndoEntry(entry);
    BubbleOverlay.feedback(true);
    undoTimerRef.current = setTimeout(() => {
      setUndoEntry((curr) => (curr?.id === entry.id ? null : curr));
    }, 5_000);
    return entry;
  }, []);

  const triggerUndo = useCallback(async () => {
    const current = undoRef.current;
    if (!current) return;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoEntry(null);
    lastVoiceTask.current = null;
    await current.revert();
    await reloadTasksAndStats();
  }, [reloadTasksAndStats]);

  const handleSpokenTranscript = useCallback(
    async (
      transcript: string,
      source: "bubble" | "in_app",
      tapTimestampMs = Date.now(),
      requireReview = false,
      audioResult?: string
    ) => {
      if (audioResult && !voiceAllowed.current) return;
      const openRefs = await listOpenTaskRefs(50);
      const recent = lastVoiceTask.current;
      const outcome = audioResult ? (() => {
        const raw = JSON.parse(audioResult);
        const checked = validateClientParseResponse(raw, openRefs);
        if (!checked.ok || raw.transcript !== transcript || checked.data.intent === "reject") {
          throw new Error("Invalid voice result");
        }
        return { kind: "parsed" as const, response: checked.data };
      })() : await parseVoiceTranscript({
        recentTaskId: recent && recent.expiresAt > Date.now() ? recent.id : undefined,
        transcript,
        language: settingsRef.current.language,
        timezone: settingsRef.current.timezone,
        now: Number.isFinite(tapTimestampMs) && Math.abs(Date.now()-tapTimestampMs)<120_000 ? new Date(tapTimestampMs) : new Date(),
        openTasks: openRefs,
      });

      if (outcome.kind === "rejected") {
        await recordTesterEvent("rejection");
        setRejectionBanner(REJECT_USER_MESSAGE);
        await notifyRejection(REJECT_USER_MESSAGE);
        await reloadTasksAndStats();
        return;
      }

      if (outcome.kind === "unavailable") throw new Error("AI unavailable");

      const response = outcome.response;
      const allNow = await listAllTasks();
      const now = new Date();
      const allWithStale = allNow.map((t) => withComputedStale(t, now));

      let targetTask: TaskWithComputed | undefined;
      let candidateTasks: TaskWithComputed[] | undefined;
      let revivalDefaultLabel: string | undefined;

      if (
        response.intent === "update_status" ||
        response.intent === "reschedule" ||
        response.intent === "delete_task"
      ) {
        if (response.needs_clarification) {
          const ids = response.candidate_task_ids ?? [];
          candidateTasks = ids
            .map((id) => allWithStale.find((t) => t.id === id))
            .filter((t): t is TaskWithComputed => Boolean(t));

          if (candidateTasks.length < 2) {
            setRejectionBanner(REJECT_USER_MESSAGE);
            await notifyRejection(REJECT_USER_MESSAGE);
            return;
          }
        } else if (response.target) {
          targetTask = allWithStale.find(
            (t) => t.id === response.target?.task_id
          );
          if (!targetTask) {
            // Double check: never mutate an unknown task ID
            await recordTesterEvent("rejection");
            setRejectionBanner(REJECT_USER_MESSAGE);
            await notifyRejection(REJECT_USER_MESSAGE);
            return;
          }

          // SPEC: Moving a stale task back to pending (or reviving via reschedule without a due time)
          // requires a new due time -> default to "today evening" or "tomorrow morning" & show it!
          const isRevivingStale =
            targetTask.isStale &&
            ((response.intent === "update_status" &&
              response.target.new_status === "pending") ||
              response.intent === "reschedule");

          if (isRevivingStale && !response.target.new_due) {
            const def = getDefaultRevivalDue(now, settingsRef.current.timezone);
            response.target.new_due = def.dueIso;
            response.target.new_status = "pending";
            revivalDefaultLabel = def.label;
          } else if (isRevivingStale && response.target.new_due) {
            response.target.new_status = "pending";
          }
        }
      }

      if (audioResult && !voiceAllowed.current) return;
      const pending: PendingConfirmation = {
        followUp:audioResult?JSON.parse(audioResult).followUp===true:false,
        id: Crypto.randomUUID(),
        source,
        transcript: transcript.trim(),
        tapTimestampMs,
        response,
        autoSaveMs: requireReview || !audioResult ? 0 :
          voiceSaveDelay(response, allNow, settingsRef.current.timezone),
        targetTask,
        candidateTasks,
        revivalDefaultLabel,
      };

      pendingRef.current = pending;
      setPendingConfirmation(pending);
    },
    [reloadTasksAndStats]
  );

  const commitPendingConfirmation = useCallback(
    async (confirmationId?: string, modes:Record<number,Task["alertMode"]> = {}): Promise<Task | null> => {
      const pending = pendingRef.current;
      if (!pending || pending.response.needs_clarification) return null;
      if (confirmationId && pending.id !== confirmationId) return null;

      setPendingConfirmation(null);
      pendingRef.current = null;

      const { response, transcript, tapTimestampMs } = pending;
      if (pending.autoSaveMs && !voiceAllowed.current) return null;
      const elapsedMs = Math.max(0, Date.now() - tapTimestampMs);
      let primaryTask: Task | null = null;
      let undoLabel = "Task updated";

      if (response.intent === "create_task") {
        const existingOpen = (await listAllTasks()).filter(
          (tItem) => tItem.status !== "completed"
        );
        const tz = settingsRef.current.timezone;
        // The overlay may have added a matching task while this preview counted down.
        if (pending.autoSaveMs && !voiceSaveDelay(response, existingOpen, tz)) {
          const review = { ...pending, autoSaveMs: 0 as const };
          pendingRef.current = review;
          setPendingConfirmation(review);
          return null;
        }

        const createdList: Task[] = [];
        const updatedBeforeList: Task[] = [];

        for (const [idx,item] of response.tasks.entries()) {
          const itemKey = taskTitleKey(item.title);
          const itemDay = dueDay(item.due, tz);

          // Smart duplicate protection: if an open task with the same title & due day
          // already exists, update it cleanly instead of creating a duplicate card.
          const duplicate = existingOpen.find(
            (ex) =>
              !ex.needsReview && !createdList.some(t=>t.id===ex.id) && !updatedBeforeList.some(t=>t.id===ex.id) &&
              taskTitleKey(ex.title) === itemKey &&
              dueDay(ex.due, tz) === itemDay
          );

          if (duplicate) {
            updatedBeforeList.push(duplicate);
            const merged = await updateTask(duplicate.id, {
              alertMode: modes[idx],
              reminderMinutesBefore: item.reminder_minutes_before ?? duplicate.reminderMinutesBefore,
              due: item.due ?? duplicate.due,
              priority: item.priority,
              category: item.category ?? duplicate.category,
              recurrence:
                item.recurrence && item.recurrence !== "none"
                  ? item.recurrence
                  : duplicate.recurrence,
              notes: item.notes ?? duplicate.notes,
              rawTranscript: transcript,
              needsReview: false,
            });
            if (merged) {
              const notifId = await syncTaskReminder(merged, getReminderOpts());
              if (notifId !== merged.notificationId) {
                await updateTask(merged.id, { notificationId: notifId });
                merged.notificationId = notifId;
              }
              savedTimestampsRef.current.set(merged.id, Date.now());
              primaryTask = primaryTask ?? merged;
            }
            continue;
          }

          const created = await createTask({
            title: item.title,
            alertMode: modes[idx],
            reminderMinutesBefore: item.reminder_minutes_before,
            due: item.due,
            priority: item.priority,
            category: item.category,
            recurrence: item.recurrence,
            notes: item.notes,
            rawTranscript: transcript,
            needsReview: false,
          });
          const notifId = await syncTaskReminder(created, getReminderOpts());
          if (notifId) {
            await updateTask(created.id, { notificationId: notifId });
            created.notificationId = notifId;
          }
          savedTimestampsRef.current.set(created.id, Date.now());
          createdList.push(created);
          existingOpen.push(created);
          await recordTesterEvent("task_created");
        }

        primaryTask = createdList[0] ?? primaryTask;
        await recordTesterEvent("tap_to_saved", elapsedMs);

        const totalTouched = createdList.length + updatedBeforeList.length;
        const title = primaryTask?.title ?? "task";
        undoLabel = totalTouched > 1
          ? {en:`Saved ${totalTouched} tasks`,hi:`${totalTouched} काम सेव हुए`,mr:`${totalTouched} कामे सेव्ह झाली`}[uiLocale]
          : createdList.length === 0
          ? {en:`Updated “${title}”`,hi:`“${title}” अपडेट हुआ`,mr:`“${title}” अपडेट केले`}[uiLocale]
          : {en:`Saved “${title}”`,hi:`“${title}” सेव हुआ`,mr:`“${title}” सेव्ह केले`}[uiLocale];

        pushUndo(undoLabel, async () => {
          for (const t of createdList) {
            await cancelTaskReminder(t.notificationId, t.id);
            await deleteTaskById(t.id);
          }
          for (const prev of updatedBeforeList) {
            await restoreTaskSnapshot(prev);
            const restoredNotif = await syncTaskReminder(prev, getReminderOpts());
            await updateTask(prev.id, { notificationId: restoredNotif });
          }
        },pending.followUp?primaryTask?.id:undefined);
      } else if (
        (response.intent === "update_status" ||
          response.intent === "reschedule") &&
        response.target
      ) {
        const before = await getTaskById(response.target.task_id);
        if (before) {
          const updated = await updateTask(before.id, {
            ...(response.target.new_status
              ? { status: response.target.new_status }
              : {}),
            ...(response.target.new_due !== null
              ? { due: response.target.new_due }
              : {}),
            rawTranscript: transcript,
          });
          let rolledOver: Task | null = null;
          if (updated) {
            const notifId = await syncTaskReminder(updated, getReminderOpts());
            await updateTask(updated.id, { notificationId: notifId });
            updated.notificationId = notifId;
            savedTimestampsRef.current.set(updated.id, Date.now());
            primaryTask = updated;
            if (
              before.status !== "completed" &&
              updated.status === "completed"
            ) {
              rolledOver = await onTaskCompleted(updated);
            }
          }
          await recordTesterEvent("tap_to_saved", elapsedMs);
          undoLabel = rolledOver
            ? `Done · Next scheduled`
            : `Updated "${before.title}"`;
          pushUndo(undoLabel, async () => {
            if (rolledOver) {
              await cancelTaskReminder(rolledOver.notificationId, rolledOver.id);
              await deleteTaskById(rolledOver.id);
            }
            await restoreTaskSnapshot(before);
            const restoredNotif = await syncTaskReminder(before, getReminderOpts());
            await updateTask(before.id, { notificationId: restoredNotif });
          });
        }
      } else if (response.intent === "delete_task" && response.target) {
        const before = await getTaskById(response.target.task_id);
        if (before) {
          await cancelTaskReminder(before.notificationId, before.id);
          await deleteTaskById(before.id);
          await recordTesterEvent("tap_to_saved", elapsedMs);
          undoLabel = `Deleted "${before.title}"`;
          pushUndo(undoLabel, async () => {
            await restoreTaskSnapshot(before);
            const restoredNotif = await syncTaskReminder(before, getReminderOpts());
            await updateTask(before.id, { notificationId: restoredNotif });
          });
        }
      }

      lastVoiceTask.current = primaryTask && primaryTask.status !== "completed" &&
        response.tasks.length <= 1
        ? {id:primaryTask.id,expiresAt:Date.now()+120_000} : null;
      await reloadTasksAndStats();

      return primaryTask;
    },
    [pushUndo, reloadTasksAndStats, onTaskCompleted, uiLocale]
  );

  const cancelPendingConfirmation = useCallback(() => {
    setPendingConfirmation(null);
    pendingRef.current = null;
  }, []);

  const selectClarificationCandidate = useCallback(
    async (confirmationId: string, taskId: string) => {
      const pending = pendingRef.current;
      if (!pending || pending.id !== confirmationId) return;

      if (!pending.candidateTasks?.some(task=>task.id===taskId)) return;
      const selected = await getTaskById(taskId);
      if (!selected || selected.status === "completed") return;
      // After a candidate is chosen, let Gemini resolve the original operation
      // against that task. Never infer a status or lose a relative shift.
      const reply=await parseVoiceTranscript({
        transcript:pending.transcript,
        language:settingsRef.current.language,
        timezone:settingsRef.current.timezone,
        now:new Date(pending.tapTimestampMs),
        recentTaskId:selected.id,
        openTasks:[{id:selected.id,title:selected.title,due:selected.due,status:selected.status}],
      });
      if (pendingRef.current?.id !== confirmationId) return;
      if (reply.kind!=="parsed" || reply.response.intent!==pending.response.intent ||
          reply.response.needs_clarification || reply.response.target?.task_id!==taskId) {
        setRejectionBanner("Couldn’t confirm that change. Try again.");
        return;
      }
      const nextResponse = reply.response;
      const selectedComputed=withComputedStale(selected);
      let revivalDefaultLabel: string|undefined;
      if (selectedComputed.isStale && nextResponse.target &&
          (nextResponse.intent==="reschedule" || nextResponse.target.new_status==="pending")) {
        if(!nextResponse.target.new_due) {
          const fallback=getDefaultRevivalDue(new Date(),settingsRef.current.timezone);
          nextResponse.target.new_due=fallback.dueIso;
          revivalDefaultLabel=fallback.label;
        }
        nextResponse.target.new_status="pending";
      }

      const resolved: PendingConfirmation = {
        ...pending,
        autoSaveMs: 0,
        response: nextResponse,
        targetTask: selectedComputed,
        candidateTasks: undefined,
        revivalDefaultLabel,
      };
      setPendingConfirmation(resolved);
      pendingRef.current = resolved;
    },
    []
  );

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const next = await saveSettingsPatch(patch);
      setSettings(next);
      settingsRef.current = next;
      if (patch.language && isBubbleOverlayAvailable) {
        await BubbleOverlay.updateLanguage(patch.language);
      }
      if (
        patch.progressiveAlerts !== undefined ||
        patch.alertMode !== undefined ||
        patch.reminderLeadMinutes !== undefined ||
        patch.uiLanguage !== undefined ||
        patch.language !== undefined
      ) {
        const nextLocale = resolveUiLocale(next.uiLanguage, next.language);
        await configureNotificationActions(nextLocale);
        const all = await listAllTasks();
        for (const item of all) {
          if (item.status !== "completed" && item.due && Date.parse(item.due) > Date.now()) {
            const notifId = await syncTaskReminder(item, {
              leadMinutes: next.reminderLeadMinutes,
              locale: nextLocale,
            });
            if (notifId !== item.notificationId) {
              await updateTask(item.id, { notificationId: notifId });
            }
          }
        }
        await reloadTasksAndStats();
      }
    },
    [reloadTasksAndStats]
  );

  async function moveTasks(items:{id:string;version:string;time:string}[]){
    const db=await getDatabase(),owner=currentOwner();
    const before:Task[]=[],after:Task[]=[];
    async function commit(undo=false){
      await db.withExclusiveTransactionAsync(async tx=>{
        const all=await listAllTasks(tx);
        if(owner!==currentOwner()||(!undo&&!matchesPreview(all,items,Date.now())))throw Error("changed");
        for(const [i,item] of items.entries()){
          const task=all.find(t=>t.id===item.id);
          if(!task||(undo&&task.updatedAt!==after[i].updatedAt))throw Error("changed");
          const update={...task,due:undo?before[i].due:item.time,updatedAt:new Date().toISOString()};
          if(!undo){before.push(task);after.push(update)}
          await restoreTaskSnapshot(update,tx);
        }
      });
      try{
        for(const task of undo?before:after){
          if(currentOwner()!==owner)break;
          const updated=await getTaskById(task.id);
          if(updated&&updated.due===task.due){
            const token=await syncTaskReminder(updated,getReminderOpts());
            await db.runAsync("UPDATE tasks SET notification_id=? WHERE id=? AND updated_at=?",token??null,task.id,updated.updatedAt);
          }
        }
      }finally{await reloadTasksAndStats()}
    }
    await commit();
    pushUndo("Moved "+items.length+" reminders",()=>commit(true).catch(()=>setRejectionBanner("Tasks changed. Review the current times.")));
  }

  const createManualTask = useCallback(
    async (input: {
      title: string;
      due: string | null;
      alertMode?: Task["alertMode"];
      priority: TaskPriority;
      category?: TaskCategory;
      recurrence?: TaskRecurrence;
      notes: string | null;
      status?: StoredTaskStatus;
    }): Promise<Task> => {
      const created = await createTask({
        title: input.title,
        due: input.due,
        alertMode: input.alertMode,
        priority: input.priority,
        category: input.category ?? "personal",
        recurrence: input.recurrence ?? "none",
        notes: input.notes,
        status: input.status ?? "pending",
        needsReview: false,
      });
      const notifId = await syncTaskReminder(created, getReminderOpts());
      if (notifId) {
        await updateTask(created.id, { notificationId: notifId });
      }
      await recordTesterEvent("task_created");
      pushUndo(`Added "${created.title}"`, async () => {
        await cancelTaskReminder(notifId, created.id);
        await deleteTaskById(created.id);
      });
      await reloadTasksAndStats();
      return created;
    },
    [getReminderOpts, pushUndo, reloadTasksAndStats]
  );

  const setTaskStatus = useCallback(
    async (taskId: string, nextStatus: StoredTaskStatus) => {
      const before = await getTaskById(taskId);
      if (!before) return;
      const updated = await updateTask(before.id, { status: nextStatus });
      if (updated) {
        const notifId = await syncTaskReminder(updated, getReminderOpts());
        await updateTask(updated.id, { notificationId: notifId });
        if (before.status !== "completed" && nextStatus === "completed") {
          await onTaskCompleted(updated);
        }
      }
      await reloadTasksAndStats();
    },
    [getReminderOpts, reloadTasksAndStats, onTaskCompleted]
  );

  const snoozeTask = useCallback(
    async (taskId: string, minutes: number) => {
      const before = await getTaskById(taskId);
      if (!before) return;
      const baseMs =
        before.due && !Number.isNaN(Date.parse(before.due))
          ? Math.max(Date.now(), Date.parse(before.due))
          : Date.now();
      const nextDueDate = new Date(baseMs + minutes * 60_000);
      const nextDueIso = formatIsoWithOffset(
        nextDueDate,
        settingsRef.current.timezone
      );
      const updated = await updateTask(before.id, {
        due: nextDueIso,
        status: before.status === "completed" ? "pending" : before.status,
      });
      if (updated) {
        const notifId = await syncTaskReminder(updated, getReminderOpts());
        await updateTask(updated.id, { notificationId: notifId });
      }
      pushUndo(`Snoozed "${before.title}"`, async () => {
        await restoreTaskSnapshot(before);
        const restored = await syncTaskReminder(before, getReminderOpts());
        await updateTask(before.id, { notificationId: restored });
      });
      await reloadTasksAndStats();
    },
    [getReminderOpts, pushUndo, reloadTasksAndStats]
  );

  const clearAllCompleted = useCallback(async () => {
    await clearCompletedTasks();
    await reloadTasksAndStats();
  }, [reloadTasksAndStats]);

  const sendTestAlert = useCallback(async (): Promise<boolean> => {
    const loc = resolveUiLocale(
      settingsRef.current.uiLanguage,
      settingsRef.current.language
    );
    return sendTestTaskNotification(loc);
  }, []);

  const waitingForOverlay = useRef(false);
  const setBubbleEnabled = useCallback(
    async (enabled: boolean): Promise<boolean> => {
      if (!isBubbleOverlayAvailable) {
        await updateSettings({ bubbleEnabled: false });
        return false;
      }

      if (enabled) {
        if (!await requestMicrophonePermission()) return false;
        const hasOverlay = await BubbleOverlay.hasOverlayPermission();
        if (!hasOverlay) {
          waitingForOverlay.current = true;
          await BubbleOverlay.openOverlayPermissionSettings();
          return false;
        }
        // A task saved from the overlay cannot request notification access itself.
        await requestNotificationPermission().catch(() => false);
        const started = await BubbleOverlay.startBubble(
          settingsRef.current.language
        );
        setBubbleRunning(started);
        await updateSettings({ bubbleEnabled: started });
        return started;
      } else {
        waitingForOverlay.current = false;
        await BubbleOverlay.stopBubble();
        setBubbleRunning(false);
        await updateSettings({ bubbleEnabled: false });
        return true;
      }
    },
    [updateSettings, setVoiceEnabled]
  );

  const toggleTaskComplete = useCallback(
    async (task: TaskWithComputed) => {
      const before = await getTaskById(task.id);
      if (!before) return;

      const nextStatus: StoredTaskStatus =
        before.status === "completed" ? "pending" : "completed";
      let nextDue = before.due;

      // Reviving a stale task back to pending defaults due time so it doesn't stay stale
      if (nextStatus === "pending" && isTaskStale({ ...before, status: "pending" })) {
        nextDue = getDefaultRevivalDue(
          new Date(),
          settingsRef.current.timezone
        ).dueIso;
      }

      const updated = await updateTask(before.id, {
        status: nextStatus,
        due: nextDue,
      });
      let rolledOver: Task | null = null;
      if (updated) {
        const notifId = await syncTaskReminder(updated, getReminderOpts());
        await updateTask(updated.id, { notificationId: notifId });
        if (before.status !== "completed" && nextStatus === "completed") {
          rolledOver = await onTaskCompleted(updated);
        }
      }

      pushUndo(
        rolledOver
          ? `Done · Next ${RECURRENCE_LABELS[before.recurrence].toLowerCase()} scheduled`
          : nextStatus === "completed"
          ? `Completed "${before.title}"`
          : `Reopened "${before.title}"`,
        async () => {
          if (rolledOver) {
            await cancelTaskReminder(rolledOver.notificationId, rolledOver.id);
            await deleteTaskById(rolledOver.id);
          }
          await restoreTaskSnapshot(before);
          const restoredNotif = await syncTaskReminder(before, getReminderOpts());
          await updateTask(before.id, { notificationId: restoredNotif });
        }
      );

      await reloadTasksAndStats();
    },
    [getReminderOpts, pushUndo, reloadTasksAndStats, onTaskCompleted]
  );

  const deleteTaskWithUndo = useCallback(
    async (task: TaskWithComputed) => {
      const before = await getTaskById(task.id);
      if (!before) return;

      await cancelTaskReminder(before.notificationId, before.id);
      await deleteTaskById(before.id);

      pushUndo(`Deleted "${before.title}"`, async () => {
        await restoreTaskSnapshot(before);
        const restoredNotif = await syncTaskReminder(before, getReminderOpts());
        await updateTask(before.id, { notificationId: restoredNotif });
      });

      await reloadTasksAndStats();
    },
    [pushUndo, reloadTasksAndStats]
  );

  const saveTaskEdits = useCallback(
    async (
      taskId: string,
      patch: {
        title: string;
        status: StoredTaskStatus;
        due: string | null;
        alertMode?: Task["alertMode"];
        priority: TaskPriority;
        category?: TaskCategory;
        recurrence?: TaskRecurrence;
        notes: string | null;
      }
    ) => {
      const before = await getTaskById(taskId);
      if (!before) return;

      // Track tester metric: edits within 10 seconds of saving
      const savedAt = savedTimestampsRef.current.get(taskId);
      if (savedAt && Date.now() - savedAt <= 10_000) {
        await recordTesterEvent("edit_within_10s");
        savedTimestampsRef.current.delete(taskId);
      }

      let nextDue = patch.due;
      if (
        patch.status === "pending" &&
        isTaskStale({ ...before, status: "pending", due: nextDue })
      ) {
        nextDue = getDefaultRevivalDue(
          new Date(),
          settingsRef.current.timezone
        ).dueIso;
      }

      const updated = await updateTask(taskId, {
        title: patch.title,
        status: patch.status,
        due: nextDue,
        alertMode: patch.alertMode,
        priority: patch.priority,
        category: patch.category ?? before.category,
        recurrence: patch.recurrence ?? before.recurrence,
        notes: patch.notes,
        needsReview: false,
      });

      let rolledOver: Task | null = null;
      if (updated) {
        const notifId = await syncTaskReminder(updated, getReminderOpts());
        await updateTask(updated.id, { notificationId: notifId });
        if (before.status !== "completed" && patch.status === "completed") {
          rolledOver = await onTaskCompleted(updated);
        }
      }

      pushUndo(
        rolledOver ? `Done · Next scheduled` : `Edited "${before.title}"`,
        async () => {
          if (rolledOver) {
            await cancelTaskReminder(rolledOver.notificationId, rolledOver.id);
            await deleteTaskById(rolledOver.id);
          }
          await restoreTaskSnapshot(before);
          const restoredNotif = await syncTaskReminder(before, getReminderOpts());
          await updateTask(before.id, { notificationId: restoredNotif });
        }
      );

      setEditingTask(null);
      await reloadTasksAndStats();
    },
    [getReminderOpts, pushUndo, reloadTasksAndStats, onTaskCompleted]
  );

  const deleteAllUserData = useCallback(async () => {
    waitingForOverlay.current = false;
    lastVoiceTask.current=null;
    if (isBubbleOverlayAvailable) {
      voiceAllowed.current = false;
      setVoiceState(false);
      await configureVoice(null);
      await BubbleOverlay.stopBubble();
      setBubbleRunning(false);
    }
    await cancelAllAppNotifications();
    await clearAssistant();
    await clearDiagnostics();
    await wipeAllLocalData();
    setRawTasks([]);
    setPendingConfirmation(null);
    setUndoEntry(null);
    setEditingTask(null);
    setRejectionBanner(null);
    const freshSettings = await loadSettings();
    settingsRef.current = freshSettings;
    setSettings(freshSettings);
    setStats(EMPTY_STATS);
  }, []);

  const refreshAll = useCallback(async () => {
    const perms = await refreshPermissions();
    if (waitingForOverlay.current && AppState.currentState === "active") {
      waitingForOverlay.current = false;
      if (perms.overlay) await setBubbleEnabled(true).catch(() => false);
    }
    // Re-promote the bubble service while we're in the foreground. Android only grants the
    // microphone foreground-service type in this state, so this repairs a bubble that was
    // restarted in the background (reboot / OEM kill) and lost mic access or disappeared.
    if (
      isBubbleOverlayAvailable &&
      settingsRef.current.bubbleEnabled &&
      perms.overlay
    ) {
      try {
        const refreshed = await BubbleOverlay.refreshBubble(settingsRef.current.language);
        if (refreshed) {
          setBubbleRunning(true);
        } else if (!(await BubbleOverlay.isBubbleEnabled())) {
          // User turned the bubble off from the notification while the app was away
          setBubbleRunning(false);
          setSettings(await saveSettingsPatch({ bubbleEnabled: false }));
        }
      } catch {
        // ignore — user can re-toggle the bubble in Settings
      }
    }
    await drainPendingNotificationActions();
    await reloadTasksAndStats();
  }, [
    drainPendingNotificationActions,
    refreshPermissions,
    reloadTasksAndStats,
    setBubbleEnabled,
  ]);

  const reloadAccount = useCallback(async (restored=false, deleted=false) => {
    const changed = await switchOwner(currentOwner(),deleted);
    if (!restored && !changed) return;
    lastVoiceTask.current=null;
    pendingRef.current=null;
    undoRef.current=null;
    setUndoEntry(null);
    setEditingTask(null);
    setPendingConfirmation(null);
    // The task list must reflect the committed rows even if notification
    // permissions or the native scheduler fail during account recovery.
    await reloadTaskList();
    await cancelAllAppNotifications();
    const next=await loadSettings();
    settingsRef.current=next;
    setSettings(next);
    if (isBubbleOverlayAvailable) await BubbleOverlay.updateLanguage(next.language).catch(()=>{});
    const opts=getReminderOpts();
    await configureNotificationActions(opts.locale);
    const all=await reloadTasksAndStats();
    if(voiceAllowed.current) await refreshVoice();
    for (const item of all) {
      if (item.status==="completed" || !item.due || Date.parse(item.due)<=Date.now()) continue;
      const id=await syncTaskReminder(item,opts);
      if (id!==item.notificationId) await updateTask(item.id,{notificationId:id});
    }
  },[getReminderOpts,reloadTaskList,reloadTasksAndStats,refreshVoice]);

  // Initial boot
  useEffect(() => {
    let mounted = true;
    (async () => {
      if (await switchOwner(currentOwner())) await cancelAllAppNotifications();
      const loadedSettings = await loadSettings();
      if (!mounted) return;
      setSettings(loadedSettings);
      settingsRef.current = loadedSettings;
      if (isBubbleOverlayAvailable) {
        const optedIn = await BubbleOverlay.voiceEnabled().catch(() => false);
        voiceAllowed.current = optedIn && loadedSettings.consentAccepted && !aiUnconfigured;
        if (optedIn && !voiceAllowed.current) await configureVoice(null);
        if (mounted) setVoiceState(voiceAllowed.current);
      }
      const resolvedLoc = resolveUiLocale(
        loadedSettings.uiLanguage,
        loadedSettings.language
      );
      await initializeNotificationChannels(resolvedLoc);

      const perms = await refreshPermissions();
      // Auto-restore bubble service if user had it enabled and permission is still valid
      if (
        loadedSettings.bubbleEnabled &&
        perms.overlay &&
        isBubbleOverlayAvailable
      ) {
        const nativeEnabled = await BubbleOverlay.isBubbleEnabled();
        if (!nativeEnabled) {
          // Turned off from the notification while the app was closed
          const next = await saveSettingsPatch({ bubbleEnabled: false });
          if (mounted) setSettings(next);
        } else {
          // Refresh also starts a missing service, preserving the user's Hide preference.
          const refreshed = await BubbleOverlay.refreshBubble(loadedSettings.language);
          if (mounted) setBubbleRunning(refreshed);
        }
      }

      await importLegacyCaptures();
      await drainPendingNotificationActions();
      const loadedTasks = await reloadTasksAndStats();

      // Re-sync open future task reminders into the native exact-alarm scheduler
      const nowMs = Date.now();
      for (const taskItem of loadedTasks) {
        if (
          taskItem.status !== "completed" &&
          taskItem.due &&
          Date.parse(taskItem.due) > nowMs + 5_000
        ) {
          const syncedId = await syncTaskReminder(taskItem, {
            leadMinutes: loadedSettings.reminderLeadMinutes,
            locale: resolvedLoc,
          });
          if (syncedId && syncedId !== taskItem.notificationId) {
            await updateTask(taskItem.id, { notificationId: syncedId });
          }
        }
      }

      if (mounted) setReady(true);
    })();
    return () => {
      mounted = false;
    };
  }, [
    importLegacyCaptures,
    drainPendingNotificationActions,
    refreshPermissions,
    reloadTasksAndStats,
  ]);

  // Recompute stale & near-due countdowns every 30 seconds and on app foreground
  useEffect(() => {
    const interval = setInterval(() => {
      setClockTick(Date.now());
    }, 30_000);

    const appStateSub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        setClockTick(Date.now());
        refreshAll().catch(() => {});
      }
    });

    return () => {
      clearInterval(interval);
      appStateSub.remove();
    };
  }, [refreshAll]);

  // Handle interactive notification button taps (Mark done / Snooze 15m / Snooze 1h / Tap to edit)
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const actionId = response.actionIdentifier;
        const data = response.notification.request.content.data as
          | { taskId?: string }
          | undefined;
        const taskId = typeof data?.taskId === "string" ? data.taskId : null;
        if (!taskId) return;

        if (actionId === ACTION_MARK_DONE) {
          setTaskStatus(taskId, "completed").catch(() => {});
        } else if (actionId === ACTION_SNOOZE_15M) {
          snoozeTask(taskId, 15).catch(() => {});
        } else if (actionId === ACTION_SNOOZE_1H) {
          snoozeTask(taskId, 60).catch(() => {});
        } else if (actionId === Notifications.DEFAULT_ACTION_IDENTIFIER) {
          getTaskById(taskId)
            .then((found) => {
              if (found) setEditingTask(withComputedStale(found));
            })
            .catch(() => {});
        }
      }
    );
    return () => sub.remove();
  }, [setTaskStatus, snoozeTask]);

  useEffect(() => {
    if (!ready || !settings.consentAccepted) return;
    const unsubscribe = NetInfo.addEventListener((state) => {
      const offlineNow = !(state.isConnected && state.isInternetReachable !== false);
      setIsOffline(offlineNow);
    });
    return () => unsubscribe();
  }, [reloadTasksAndStats,ready,settings.consentAccepted]);

  // Native Floating Bubble Event Listeners
  useEffect(() => {
    if (!isBubbleOverlayAvailable) return;

    const subOpened = BubbleOverlay.addListener("onBubbleOpened", () => {
      recordTesterEvent("bubble_opened").catch(() => {});
    });

    const subTasks = BubbleOverlay.addListener("onOverlayTasksChanged", ({ recentTaskId }) => {
      lastVoiceTask.current = recentTaskId ? { id: recentTaskId, expiresAt: Date.now() + 120_000 } : null;
      reloadTasksAndStats().catch(() => {});
    });

    const subState = BubbleOverlay.addListener("onBubbleStateChanged", (evt) => {
      // Only reflect the live state. Do NOT persist bubbleEnabled=false here: the service can be
      // killed by the OS/OEM, and persisting that would stop the bubble from being restored on
      // the next app open. Explicit user toggles persist via setBubbleEnabled().
      setBubbleRunning(evt.running);
      if (!evt.running) {
        BubbleOverlay.isBubbleEnabled()
          .then(async (enabled) => {
            if (!enabled) setSettings(await saveSettingsPatch({ bubbleEnabled: false }));
          })
          .catch(() => {});
      }
    });

    const subNotifAction = BubbleOverlay.addListener(
      "onNotificationAction",
      () => {
        drainPendingNotificationActions()
          .then(() => reloadTasksAndStats())
          .catch(() => {});
      }
    );

    return () => {
      subOpened.remove();
      subTasks.remove();
      subState.remove();
      subNotifAction.remove();
    };
  }, [drainPendingNotificationActions, reloadTasksAndStats]);

  // Opening a due task acknowledges its reminder. Future alarms remain scheduled.
  useEffect(() => {
    if (editingTask?.due && Date.parse(editingTask.due) <= Date.now()) {
      BubbleOverlay.acknowledgeReminder(editingTask.id).catch(() => {});
    }
  }, [editingTask]);

  // Handle links to saved tasks. External links must never auto-save.
  useEffect(() => {
    if (!ready || !settings.consentAccepted) return;
    const handleUrl = async (url: string | null) => {
      if (!url) return;
      try {
        const parsed = new URL(url);
        const editTaskId = parsed.searchParams.get("editTaskId");
        const transcript = parsed.searchParams.get("transcript");
        const tapMs = Number(parsed.searchParams.get("tapMs") || Date.now());

        if (editTaskId) {
          const found = await getTaskById(editTaskId);
          if (found) setEditingTask(withComputedStale(found));
        } else if (transcript) {
          await handleSpokenTranscript(transcript, "in_app", tapMs, true);
        }
      } catch {
        // Ignore malformed URLs
      }
    };

    Linking.getInitialURL().then(handleUrl).catch(() => {});
    const sub = Linking.addEventListener("url", ({ url }) => {
      handleUrl(url).catch(() => {});
    });
    return () => sub.remove();
  }, [handleSpokenTranscript, ready, settings.consentAccepted]);

  const value: AppContextValue = {
    ready,
    clockTick,
    completionCount,
    tasks,
    nearDueTasks,
    sections,
    settings,
    uiLocale,
    t,
    permissions,
    bubbleRunning,
    batteryUnrestricted,
    exactAlarmsAllowed,
    aiUnconfigured,
    voiceEnabled,
    setVoiceEnabled,
    isOffline,
    stats,
    pendingConfirmation,
    undoEntry,
    rejectionBanner,
    editingTask,
    refreshAll,
    reloadTaskList,
    reloadAccount,
    refreshPermissions,
    requestUnrestrictedBattery,
    openExactAlarmSettings,
    updateSettings,
    setBubbleEnabled,
    handleSpokenTranscript,
    commitPendingConfirmation,
    cancelPendingConfirmation,
    selectClarificationCandidate,
    triggerUndo,
    dismissRejectionBanner: () => setRejectionBanner(null),
    openTaskEditor: setEditingTask,
    createManualTask,moveTasks,
    toggleTaskComplete,
    setTaskStatus,
    snoozeTask,
    clearAllCompleted,
    sendTestAlert,
    deleteTaskWithUndo,
    saveTaskEdits,
    deleteAllUserData,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
