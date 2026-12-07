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
  type OverlayCardPayload,
} from "bubble-overlay";
import type {
  AppSettings,
  LanguageMode,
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
  formatDueLabel,
  formatIsoWithOffset,
  getWallClockParts,
} from "../domain/dateParser";
import { findMatchingOpenTasks } from "../domain/mockParser";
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
import { isMockModeEnabled, parseVoiceTranscript } from "../services/aiClient";
import {
  ACTION_MARK_DONE,
  ACTION_SNOOZE_15M,
  ACTION_SNOOZE_1H,
  cancelAllAppNotifications,
  cancelTaskReminder,
  configureNotificationActions,
  hasNotificationPermission,
  initializeNotificationChannels,
  notifyRejection,
  sendTestTaskNotification,
  syncDailyStaleNudge,
  syncTaskReminder,
} from "../services/notifications";
import { processOfflineReviewQueue } from "../services/offlineQueue";
import { checkMicrophonePermission } from "../services/speechRecognition";
import { REJECT_USER_MESSAGE } from "../constants/theme";

interface AppContextValue {
  ready: boolean;
  clockTick: number;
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
  isMockMode: boolean;
  isOffline: boolean;
  stats: TesterStats;
  pendingConfirmation: PendingConfirmation | null;
  undoEntry: UndoEntry | null;
  rejectionBanner: string | null;
  editingTask: TaskWithComputed | null;

  refreshAll: () => Promise<void>;
  refreshPermissions: () => Promise<PermissionStatusMap>;
  requestUnrestrictedBattery: () => Promise<void>;
  openExactAlarmSettings: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  setBubbleEnabled: (enabled: boolean) => Promise<boolean>;
  handleSpokenTranscript: (
    transcript: string,
    source: "bubble" | "in_app",
    tapTimestampMs?: number
  ) => Promise<void>;
  commitPendingConfirmation: (
    confirmationId?: string
  ) => Promise<Task | null>;
  cancelPendingConfirmation: () => void;
  selectClarificationCandidate: (
    confirmationId: string,
    taskId: string
  ) => Promise<void>;
  triggerUndo: () => Promise<void>;
  dismissRejectionBanner: () => void;
  openTaskEditor: (task: TaskWithComputed | null) => void;
  createManualTask: (input: {
    title: string;
    due: string | null;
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
  language: "en-IN",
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
  const pendingRef = useRef(pendingConfirmation);
  pendingRef.current = pendingConfirmation;
  const undoRef = useRef(undoEntry);
  undoRef.current = undoEntry;
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedTimestampsRef = useRef<Map<string, number>>(new Map());

  const isMockMode = useMemo(() => isMockModeEnabled(), []);

  const uiLocale = useMemo(
    () => resolveUiLocale(settings.uiLanguage, settings.language),
    [settings.uiLanguage, settings.language]
  );

  const t = useMemo(() => getTranslations(uiLocale), [uiLocale]);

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

  const reloadTasksAndStats = useCallback(async () => {
    const loaded = await listAllTasks();
    setRawTasks(loaded);
    setClockTick(Date.now());
    const nextStats = await computeTesterStats(loaded);
    setStats(nextStats);
    const loc = resolveUiLocale(
      settingsRef.current.uiLanguage,
      settingsRef.current.language
    );
    await syncDailyStaleNudge(loaded, loc);
    if (isBubbleOverlayAvailable) {
      const openTitles = loaded
        .filter((tItem) => tItem.status !== "completed")
        .slice(0, 25)
        .map((tItem) => tItem.title);
      BubbleOverlay.updateBiasingHints(openTitles).catch(() => {});
    }
    return loaded;
  }, []);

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

  /**
   * Imports any voice captures queued inside `:overlay` while the main app process was closed.
   */
  const drainHeadlessCaptures = useCallback(
    async (lang: LanguageMode, timezone: string) => {
      if (!isBubbleOverlayAvailable) return;
      const captures = await BubbleOverlay.consumePendingCaptures();
      if (captures.length === 0) return;

      for (const item of captures) {
        // Cancel any temporary headless alarm tied to item.id before replacing with the real task alarm
        await BubbleOverlay.cancelTaskReminders(item.id).catch(() => {});
        const clean = item.transcript.trim();
        if (!clean) continue;
        await recordTesterEvent("bubble_opened");

        const openRefs = await listOpenTaskRefs(50);
        const outcome = await parseVoiceTranscript({
          transcript: clean,
          language: (item.language as LanguageMode) || lang,
          timezone,
          openTasks: openRefs,
        });

        if (outcome.kind === "offline_needs_review") {
          const created = await createTask({
            title: clean.slice(0, 120),
            due: null,
            priority: "normal",
            rawTranscript: clean,
            needsReview: true,
          });
          await recordTesterEvent(
            "tap_to_saved",
            Math.max(0, Date.now() - item.tapTimestampMs)
          );
          const notifId = await syncTaskReminder(created, getReminderOpts());
          if (notifId) await updateTask(created.id, { notificationId: notifId });
          continue;
        }

        if (outcome.kind === "rejected") {
          await recordTesterEvent("rejection");
          continue;
        }

        const res = outcome.response;
        if (res.intent === "create_task" && res.tasks.length > 0) {
          for (const parsedTask of res.tasks) {
            const created = await createTask({
              title: parsedTask.title,
              due: parsedTask.due,
              priority: parsedTask.priority,
              category: parsedTask.category,
              recurrence: parsedTask.recurrence,
              notes: parsedTask.notes,
              rawTranscript: clean,
              needsReview: false,
            });
            const notifId = await syncTaskReminder(created, getReminderOpts());
            if (notifId) await updateTask(created.id, { notificationId: notifId });
          }
          await recordTesterEvent(
            "tap_to_saved",
            Math.max(0, Date.now() - item.tapTimestampMs)
          );
        } else {
          // Ambiguous or mutation command captured while app was closed: preserve safely for review
          await createTask({
            title: clean.slice(0, 120),
            due: null,
            priority: "normal",
            rawTranscript: clean,
            needsReview: true,
          });
        }
      }
    },
    []
  );

  const pushUndo = useCallback((label: string, revert: () => Promise<void>) => {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
    }
    const entry: UndoEntry = {
      id: Crypto.randomUUID(),
      label,
      expiresAtMs: Date.now() + 5_000,
      revert,
    };
    setUndoEntry(entry);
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
    await current.revert();
    await reloadTasksAndStats();
  }, [reloadTasksAndStats]);

  const showOverlayForPending = useCallback(
    async (pending: PendingConfirmation) => {
      if (!isBubbleOverlayAvailable || pending.source !== "bubble") return;

      const { response } = pending;
      let payload: OverlayCardPayload;

      if (response.needs_clarification && pending.candidateTasks) {
        payload = {
          mode: "clarify",
          confirmationId: pending.id,
          headline: "Multiple matching tasks found",
          subtitle: "Tap the task you meant:",
          transcript: pending.transcript,
          candidates: pending.candidateTasks.map((t) => ({
            id: t.id,
            title: t.title,
          })),
        };
      } else if (response.intent === "delete_task" && pending.targetTask) {
        payload = {
          mode: "confirm_delete",
          confirmationId: pending.id,
          headline: `Delete "${pending.targetTask.title}"?`,
          subtitle: "This removes the task and its reminder.",
          transcript: pending.transcript,
          taskId: pending.targetTask.id,
        };
      } else if (response.intent === "create_task") {
        const first = response.tasks[0];
        const extraCount = response.tasks.length - 1;
        const headline =
          extraCount > 0
            ? `${first.title} (+${extraCount} more)`
            : first.title;
        const dueText = formatDueLabel(
          first.due,
          new Date(),
          settingsRef.current.timezone
        );
        const repeatPart =
          first.recurrence && first.recurrence !== "none"
            ? ` · ${RECURRENCE_LABELS[first.recurrence]}`
            : "";
        payload = {
          mode: "confirm",
          confirmationId: pending.id,
          headline,
          subtitle: pending.offlineFallback
            ? "Offline — saved for review when internet returns"
            : `${dueText}${repeatPart} • ${first.priority.toUpperCase()}`,
          transcript: pending.transcript,
          badge: pending.offlineFallback ? "Needs review" : "Auto-save 3s",
          autoSaveMs: 3000,
        };
      } else if (
        (response.intent === "update_status" ||
          response.intent === "reschedule") &&
        pending.targetTask
      ) {
        const target = response.target!;
        const statusLabel =
          target.new_status === "completed"
            ? "Mark Done"
            : target.new_status === "in_progress"
            ? "Mark In Progress"
            : target.new_status === "pending"
            ? "Move to Pending"
            : "Reschedule";
        const duePart = pending.revivalDefaultLabel
          ? `Default due: ${pending.revivalDefaultLabel}`
          : target.new_due
          ? `Due: ${formatDueLabel(target.new_due, new Date(), settingsRef.current.timezone)}`
          : "";
        payload = {
          mode: "confirm",
          confirmationId: pending.id,
          headline: `${statusLabel}: ${pending.targetTask.title}`,
          subtitle: duePart,
          transcript: pending.transcript,
          badge: pending.revivalDefaultLabel ? "Revived" : "Auto-save 3s",
          autoSaveMs: 3000,
          taskId: pending.targetTask.id,
        };
      } else {
        return;
      }

      await BubbleOverlay.showOverlayCard(payload);
    },
    []
  );

  const handleSpokenTranscript = useCallback(
    async (
      transcript: string,
      source: "bubble" | "in_app",
      tapTimestampMs = Date.now()
    ) => {
      const openRefs = await listOpenTaskRefs(50);
      const outcome = await parseVoiceTranscript({
        transcript,
        language: settingsRef.current.language,
        timezone: settingsRef.current.timezone,
        openTasks: openRefs,
      });

      if (outcome.kind === "rejected") {
        await recordTesterEvent("rejection");
        setRejectionBanner(REJECT_USER_MESSAGE);
        await notifyRejection(REJECT_USER_MESSAGE);
        if (source === "bubble" && isBubbleOverlayAvailable) {
          await BubbleOverlay.showOverlayCard({
            mode: "reject",
            confirmationId: Crypto.randomUUID(),
            headline: REJECT_USER_MESSAGE,
            transcript: transcript.trim(),
            badge: outcome.response.reject_reason ?? "rejected",
          });
        }
        await reloadTasksAndStats();
        return;
      }

      if (outcome.kind === "offline_needs_review") {
        const pending: PendingConfirmation = {
          id: Crypto.randomUUID(),
          source,
          transcript: transcript.trim(),
          tapTimestampMs,
          offlineFallback: true,
          response: {
            intent: "create_task",
            reject_reason: null,
            tasks: [
              {
                title: outcome.fallbackTitle,
                due: null,
                priority: "normal",
                category: "personal",
                recurrence: "none",
                notes: null,
              },
            ],
            target: null,
            confidence: 0.5,
            needs_clarification: false,
          },
        };
        setPendingConfirmation(pending);
        await showOverlayForPending(pending);
        return;
      }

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

          // Fallback fuzzy match if model set needs_clarification without candidate_task_ids
          if (candidateTasks.length < 2) {
            const matchedRefs = findMatchingOpenTasks(
              transcript,
              openRefs,
              settingsRef.current.timezone
            );
            candidateTasks = matchedRefs
              .map((r) => allWithStale.find((t) => t.id === r.id))
              .filter((t): t is TaskWithComputed => Boolean(t));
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

      const pending: PendingConfirmation = {
        id: Crypto.randomUUID(),
        source,
        transcript: transcript.trim(),
        tapTimestampMs,
        response,
        offlineFallback: false,
        targetTask,
        candidateTasks,
        revivalDefaultLabel,
      };

      setPendingConfirmation(pending);
      await showOverlayForPending(pending);
    },
    [reloadTasksAndStats, showOverlayForPending]
  );

  const commitPendingConfirmation = useCallback(
    async (confirmationId?: string): Promise<Task | null> => {
      const pending = pendingRef.current;
      if (!pending) return null;
      if (confirmationId && pending.id !== confirmationId) return null;

      setPendingConfirmation(null);
      pendingRef.current = null;

      const { response, transcript, tapTimestampMs, offlineFallback } = pending;
      const elapsedMs = Math.max(0, Date.now() - tapTimestampMs);
      let primaryTask: Task | null = null;
      let undoLabel = "Task updated";

      if (response.intent === "create_task") {
        const existingOpen = (await listAllTasks()).filter(
          (tItem) => tItem.status !== "completed"
        );
        const tz = settingsRef.current.timezone;
        const normalizeTitle = (s: string) =>
          s.trim().toLowerCase().replace(/\s+/g, " ");
        const getCalendarKey = (iso: string | null): string | null => {
          if (!iso) return null;
          const d = new Date(iso);
          if (Number.isNaN(d.getTime())) return null;
          const p = getWallClockParts(d, tz);
          return `${p.year}-${p.month}-${p.day}`;
        };

        const createdList: Task[] = [];
        const updatedBeforeList: Task[] = [];

        for (const item of response.tasks) {
          const itemKey = normalizeTitle(item.title);
          const itemDay = getCalendarKey(item.due);

          // Smart duplicate protection: if an open task with the same title & due day
          // already exists, update it cleanly instead of creating a duplicate card.
          const duplicate = existingOpen.find(
            (ex) =>
              normalizeTitle(ex.title) === itemKey &&
              getCalendarKey(ex.due) === itemDay
          );

          if (duplicate) {
            updatedBeforeList.push(duplicate);
            const merged = await updateTask(duplicate.id, {
              due: item.due ?? duplicate.due,
              priority: item.priority,
              category: item.category ?? duplicate.category,
              recurrence:
                item.recurrence && item.recurrence !== "none"
                  ? item.recurrence
                  : duplicate.recurrence,
              notes: item.notes ?? duplicate.notes,
              rawTranscript: transcript,
              needsReview: offlineFallback,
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
            due: item.due,
            priority: item.priority,
            category: item.category,
            recurrence: item.recurrence,
            notes: item.notes,
            rawTranscript: transcript,
            needsReview: offlineFallback,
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
        undoLabel =
          createdList.length === 0 && updatedBeforeList.length > 0
            ? `Updated "${primaryTask?.title ?? "task"}"`
            : totalTouched > 1
            ? `Added ${totalTouched} tasks`
            : `Added "${primaryTask?.title ?? "task"}"`;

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
        });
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
              rolledOver = await spawnNextRecurrenceIfNeeded(updated);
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

      await reloadTasksAndStats();

      if (pending.source === "bubble" && isBubbleOverlayAvailable) {
        await BubbleOverlay.showOverlayCard({
          mode: "saved",
          confirmationId: pending.id,
          headline: undoLabel,
          subtitle: `Saved in ${(elapsedMs / 1000).toFixed(1)}s`,
          transcript,
          autoSaveMs: 5000, // 5-second Undo window
          taskId: primaryTask?.id,
        });
      }

      return primaryTask;
    },
    [pushUndo, reloadTasksAndStats]
  );

  const cancelPendingConfirmation = useCallback(() => {
    const curr = pendingRef.current;
    setPendingConfirmation(null);
    pendingRef.current = null;
    if (curr?.source === "bubble" && isBubbleOverlayAvailable) {
      BubbleOverlay.dismissOverlayCard().catch(() => {});
    }
  }, []);

  const selectClarificationCandidate = useCallback(
    async (confirmationId: string, taskId: string) => {
      const pending = pendingRef.current;
      if (!pending || pending.id !== confirmationId) return;

      const selected = await getTaskById(taskId);
      if (!selected) return;

      const now = new Date();
      const selectedComputed = withComputedStale(selected, now);
      const nextResponse = { ...pending.response, needs_clarification: false };
      let revivalDefaultLabel: string | undefined;

      if (nextResponse.intent === "delete_task") {
        nextResponse.target = { task_id: taskId, new_status: null, new_due: null };
      } else if (nextResponse.intent === "reschedule") {
        const currentDue = nextResponse.target?.new_due ?? null;
        if (selectedComputed.isStale && !currentDue) {
          const def = getDefaultRevivalDue(now, settingsRef.current.timezone);
          revivalDefaultLabel = def.label;
          nextResponse.target = {
            task_id: taskId,
            new_status: "pending",
            new_due: def.dueIso,
          };
        } else {
          nextResponse.target = {
            task_id: taskId,
            new_status: selectedComputed.isStale ? "pending" : null,
            new_due: currentDue,
          };
        }
      } else {
        // update_status
        const desiredStatus = nextResponse.target?.new_status ?? "completed";
        let desiredDue = nextResponse.target?.new_due ?? null;
        if (selectedComputed.isStale && desiredStatus === "pending" && !desiredDue) {
          const def = getDefaultRevivalDue(now, settingsRef.current.timezone);
          desiredDue = def.dueIso;
          revivalDefaultLabel = def.label;
        }
        nextResponse.target = {
          task_id: taskId,
          new_status: desiredStatus,
          new_due: desiredDue,
        };
      }

      const resolved: PendingConfirmation = {
        ...pending,
        response: nextResponse,
        targetTask: selectedComputed,
        candidateTasks: undefined,
        revivalDefaultLabel,
      };
      setPendingConfirmation(resolved);
      pendingRef.current = resolved;
      await showOverlayForPending(resolved);
    },
    [showOverlayForPending]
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
        patch.reminderLeadMinutes !== undefined ||
        patch.uiLanguage !== undefined ||
        patch.language !== undefined
      ) {
        const nextLocale = resolveUiLocale(next.uiLanguage, next.language);
        await configureNotificationActions(nextLocale);
        const all = await listAllTasks();
        for (const item of all) {
          if (item.status !== "completed" && item.due) {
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

  const createManualTask = useCallback(
    async (input: {
      title: string;
      due: string | null;
      priority: TaskPriority;
      category?: TaskCategory;
      recurrence?: TaskRecurrence;
      notes: string | null;
      status?: StoredTaskStatus;
    }): Promise<Task> => {
      const created = await createTask({
        title: input.title,
        due: input.due,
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
          await spawnNextRecurrenceIfNeeded(updated);
        }
      }
      await reloadTasksAndStats();
    },
    [getReminderOpts, reloadTasksAndStats, spawnNextRecurrenceIfNeeded]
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

  const setBubbleEnabled = useCallback(
    async (enabled: boolean): Promise<boolean> => {
      if (!isBubbleOverlayAvailable) {
        await updateSettings({ bubbleEnabled: false });
        return false;
      }

      if (enabled) {
        const hasOverlay = await BubbleOverlay.hasOverlayPermission();
        if (!hasOverlay) {
          await BubbleOverlay.openOverlayPermissionSettings();
          return false;
        }
        const started = await BubbleOverlay.startBubble(
          settingsRef.current.language
        );
        setBubbleRunning(started);
        await updateSettings({ bubbleEnabled: started });
        return started;
      } else {
        await BubbleOverlay.stopBubble();
        setBubbleRunning(false);
        await updateSettings({ bubbleEnabled: false });
        return true;
      }
    },
    [updateSettings]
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
          rolledOver = await spawnNextRecurrenceIfNeeded(updated);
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
    [getReminderOpts, pushUndo, reloadTasksAndStats, spawnNextRecurrenceIfNeeded]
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
          rolledOver = await spawnNextRecurrenceIfNeeded(updated);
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
    [getReminderOpts, pushUndo, reloadTasksAndStats, spawnNextRecurrenceIfNeeded]
  );

  const deleteAllUserData = useCallback(async () => {
    if (isBubbleOverlayAvailable) {
      await BubbleOverlay.stopBubble();
      setBubbleRunning(false);
    }
    await cancelAllAppNotifications();
    await wipeAllLocalData();
    setRawTasks([]);
    setPendingConfirmation(null);
    setUndoEntry(null);
    setEditingTask(null);
    setRejectionBanner(null);
    const freshSettings = await loadSettings();
    setSettings(freshSettings);
    setStats(EMPTY_STATS);
  }, []);

  const refreshAll = useCallback(async () => {
    const perms = await refreshPermissions();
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
    await drainHeadlessCaptures(
      settingsRef.current.language,
      settingsRef.current.timezone
    );
    await drainPendingNotificationActions();
    await processOfflineReviewQueue({
      language: settingsRef.current.language,
      timezone: settingsRef.current.timezone,
    });
    await reloadTasksAndStats();
  }, [
    drainHeadlessCaptures,
    drainPendingNotificationActions,
    refreshPermissions,
    reloadTasksAndStats,
  ]);

  // Initial boot
  useEffect(() => {
    let mounted = true;
    (async () => {
      const loadedSettings = await loadSettings();
      if (!mounted) return;
      setSettings(loadedSettings);
      settingsRef.current = loadedSettings;
      const resolvedLoc = resolveUiLocale(
        loadedSettings.uiLanguage,
        loadedSettings.language
      );
      await initializeNotificationChannels(resolvedLoc);

      const perms = await refreshPermissions();
      await drainHeadlessCaptures(
        loadedSettings.language,
        loadedSettings.timezone
      );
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

      // Auto-restore bubble service if user had it enabled and permission is still valid
      if (
        loadedSettings.bubbleEnabled &&
        perms.overlay &&
        isBubbleOverlayAvailable
      ) {
        const running = await BubbleOverlay.isBubbleRunning();
        const nativeEnabled = await BubbleOverlay.isBubbleEnabled();
        if (!nativeEnabled) {
          // Turned off from the notification while the app was closed
          const next = await saveSettingsPatch({ bubbleEnabled: false });
          if (mounted) setSettings(next);
        } else if (!running) {
          const started = await BubbleOverlay.startBubble(
            loadedSettings.language
          );
          if (mounted) setBubbleRunning(started);
        } else {
          // Already running (possibly restarted in background) — re-promote to restore mic access
          const refreshed = await BubbleOverlay.refreshBubble(loadedSettings.language);
          if (mounted) setBubbleRunning(refreshed);
        }
      }

      if (mounted) setReady(true);
    })();
    return () => {
      mounted = false;
    };
  }, [
    drainHeadlessCaptures,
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

  // Network listener for processing offline "needs review" queue when connectivity returns
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      const offlineNow = !(state.isConnected && state.isInternetReachable !== false);
      setIsOffline(offlineNow);
      if (!offlineNow) {
        processOfflineReviewQueue({
          language: settingsRef.current.language,
          timezone: settingsRef.current.timezone,
        })
          .then((count) => {
            if (count > 0) reloadTasksAndStats().catch(() => {});
          })
          .catch(() => {});
      }
    });
    return () => unsubscribe();
  }, [reloadTasksAndStats]);

  // Native Floating Bubble Event Listeners
  useEffect(() => {
    if (!isBubbleOverlayAvailable) return;

    const subOpened = BubbleOverlay.addListener("onBubbleOpened", () => {
      recordTesterEvent("bubble_opened").catch(() => {});
    });

    const subTranscript = BubbleOverlay.addListener(
      "onTranscriptReady",
      (evt) => {
        handleSpokenTranscript(evt.transcript, "bubble", evt.tapTimestampMs).catch(
          () => {
            // Never leave the overlay stuck on "Understanding your task…"
            BubbleOverlay.dismissOverlayCard().catch(() => {});
          }
        );
      }
    );

    const subAction = BubbleOverlay.addListener("onOverlayAction", async (evt) => {
      switch (evt.action) {
        case "save":
        case "confirm_delete":
          await commitPendingConfirmation(evt.confirmationId);
          break;
        case "cancel":
          cancelPendingConfirmation();
          break;
        case "undo":
          await triggerUndo();
          break;
        case "select_candidate":
          if (evt.taskId) {
            await selectClarificationCandidate(evt.confirmationId, evt.taskId);
          }
          break;
        case "edit": {
          // If confirmation hasn't been committed yet, save it first then open editor
          let targetId = evt.taskId;
          if (!targetId && pendingRef.current?.id === evt.confirmationId) {
            const saved = await commitPendingConfirmation(evt.confirmationId);
            targetId = saved?.id;
          }
          if (targetId) {
            const found = await getTaskById(targetId);
            if (found) setEditingTask(withComputedStale(found));
          }
          break;
        }
      }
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
      subTranscript.remove();
      subAction.remove();
      subState.remove();
      subNotifAction.remove();
    };
  }, [
    cancelPendingConfirmation,
    commitPendingConfirmation,
    drainPendingNotificationActions,
    handleSpokenTranscript,
    reloadTasksAndStats,
    selectClarificationCandidate,
    triggerUndo,
  ]);

  // Handle deep links opened by BubbleOverlayService ("Edit" or cold-start transcript)
  useEffect(() => {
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
          await handleSpokenTranscript(transcript, "in_app", tapMs);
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
  }, [handleSpokenTranscript]);

  const value: AppContextValue = {
    ready,
    clockTick,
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
    isMockMode,
    isOffline,
    stats,
    pendingConfirmation,
    undoEntry,
    rejectionBanner,
    editingTask,
    refreshAll,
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
    createManualTask,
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
