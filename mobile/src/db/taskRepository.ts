import * as Crypto from "expo-crypto";
import { getDatabase } from "./database";
import type { SQLiteDatabase } from "expo-sqlite";
import type {
  AppSettings,
  OpenTaskRef,
  StoredTaskStatus,
  Task,
  TaskCategory,
  TaskPriority,
  TaskRecurrence,
} from "../types";

const VALID_CATEGORIES = new Set<TaskCategory>([
  "personal",
  "work",
  "errands",
  "calls",
  "health",
  "bills",
]);

const VALID_RECURRENCES = new Set<TaskRecurrence>([
  "none",
  "daily",
  "weekdays",
  "weekly",
  "monthly",
]);

function normalizeCategory(raw: string | null | undefined): TaskCategory {
  if (raw && VALID_CATEGORIES.has(raw as TaskCategory)) {
    return raw as TaskCategory;
  }
  return "personal";
}

function normalizeRecurrence(raw: string | null | undefined): TaskRecurrence {
  if (raw && VALID_RECURRENCES.has(raw as TaskRecurrence)) {
    return raw as TaskRecurrence;
  }
  return "none";
}

interface TaskRow {
  id: string;
  title: string;
  status: StoredTaskStatus;
  due: string | null;
  priority: TaskPriority;
  category?: string | null;
  recurrence?: string | null;
  notes: string | null;
  raw_transcript: string | null;
  needs_review: number;
  alert_mode: Task["alertMode"];
  reminder_minutes_before: number | null;
  notification_id: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

function rowToTask(row: TaskRow): Task {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    due: row.due,
    priority: row.priority,
    category: normalizeCategory(row.category),
    recurrence: normalizeRecurrence(row.recurrence),
    notes: row.notes,
    rawTranscript: row.raw_transcript,
    alertMode: row.alert_mode,
    reminderMinutesBefore: row.reminder_minutes_before,
    needsReview: row.needs_review === 1,
    notificationId: row.notification_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

export async function listAllTasks(connection?:SQLiteDatabase): Promise<Task[]> {
  const db = connection ?? await getDatabase();
  const rows = await db.getAllAsync<TaskRow>(
    "SELECT * FROM tasks ORDER BY created_at DESC"
  );
  return rows.map(rowToTask);
}

/**
 * Returns open tasks (id, title, due, status, max 50) to send with voice requests
 * for targeting existing tasks (update_status, reschedule, delete_task).
 */
export async function listOpenTaskRefs(limit = 50): Promise<OpenTaskRef[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    id: string;
    title: string;
    due: string | null;
    status: StoredTaskStatus;
  }>(
    `SELECT id, title, due, status FROM tasks
     WHERE needs_review = 0 AND status IN ('pending', 'in_progress')
     ORDER BY updated_at DESC
     LIMIT ?`,
    [Math.min(limit, 50)]
  );
  return rows;
}

export async function getTaskById(id: string): Promise<Task | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<TaskRow>(
    "SELECT * FROM tasks WHERE id = ?",
    [id]
  );
  return row ? rowToTask(row) : null;
}

export async function createTask(input: {
  id?: string;
  title: string;
  due: string | null;
  priority?: TaskPriority;
  category?: TaskCategory;
  recurrence?: TaskRecurrence;
  notes?: string | null;
  rawTranscript?: string | null;
  alertMode?: Task["alertMode"];
  reminderMinutesBefore?: number | null;
  needsReview?: boolean;
  notificationId?: string | null;
  status?: StoredTaskStatus;
}): Promise<Task> {
  const db = await getDatabase();
  const nowIso = new Date().toISOString();
  const id = input.id ?? Crypto.randomUUID();
  const status: StoredTaskStatus = input.status ?? "pending";
  const priority: TaskPriority = input.priority ?? "normal";
  const category: TaskCategory = normalizeCategory(input.category);
  const recurrence: TaskRecurrence = normalizeRecurrence(input.recurrence);

  await db.runAsync(
    `INSERT INTO tasks (
      id, title, status, due, priority, category, recurrence, notes, raw_transcript,
      needs_review, notification_id, created_at, updated_at, completed_at, reminder_minutes_before, alert_mode
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.title.trim().slice(0, 120),
      status,
      input.due,
      priority,
      category,
      recurrence,
      input.notes ?? null,
      input.rawTranscript ?? null,
      input.needsReview ? 1 : 0,
      input.notificationId ?? null,
      nowIso,
      nowIso,
      status === "completed" ? nowIso : null,
      input.reminderMinutesBefore ?? null,
      input.alertMode ?? null,
    ]
  );

  return {
    id,
    title: input.title.trim().slice(0, 120),
    status,
    due: input.due,
    priority,
    category,
    recurrence,
    notes: input.notes ?? null,
    rawTranscript: input.rawTranscript ?? null,
    alertMode: input.alertMode ?? null,
    reminderMinutesBefore: input.reminderMinutesBefore ?? null,
    needsReview: Boolean(input.needsReview),
    notificationId: input.notificationId ?? null,
    createdAt: nowIso,
    updatedAt: nowIso,
    completedAt: status === "completed" ? nowIso : null,
  };
}

export async function restoreTaskSnapshot(task: Task, connection?:SQLiteDatabase): Promise<void> {
  const db = connection ?? await getDatabase();
  await db.runAsync(
    `INSERT OR REPLACE INTO tasks (
      id, title, status, due, priority, category, recurrence, notes, raw_transcript,
      needs_review, notification_id, created_at, updated_at, completed_at, reminder_minutes_before, alert_mode
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      task.id,
      task.title,
      task.status,
      task.due,
      task.priority,
      normalizeCategory(task.category),
      normalizeRecurrence(task.recurrence),
      task.notes,
      task.rawTranscript,
      task.needsReview ? 1 : 0,
      task.notificationId,
      task.createdAt,
      task.updatedAt,
      task.completedAt,
      task.reminderMinutesBefore ?? null,
      task.alertMode ?? null,
    ]
  );
}

export async function updateTask(
  id: string,
  patch: Partial<{
    title: string;
    status: StoredTaskStatus;
    due: string | null;
    priority: TaskPriority;
    category: TaskCategory;
    recurrence: TaskRecurrence;
    notes: string | null;
    rawTranscript: string | null;
    alertMode: Task["alertMode"];
    reminderMinutesBefore: number | null;
    needsReview: boolean;
    notificationId: string | null;
  }>
): Promise<Task | null> {
  if (patch.notificationId !== undefined && Object.keys(patch).length===1) {
    const db=await getDatabase();
    await db.runAsync("UPDATE tasks SET notification_id=? WHERE id=?",patch.notificationId,id);
    return getTaskById(id);
  }
  const existing = await getTaskById(id);
  if (!existing) return null;

  const nowIso = new Date().toISOString();
  const nextStatus = patch.status ?? existing.status;
  const nextCompletedAt =
    nextStatus === "completed"
      ? existing.completedAt ?? nowIso
      : null;

  const updated: Task = {
    ...existing,
    title:
      patch.title !== undefined
        ? patch.title.trim().slice(0, 120)
        : existing.title,
    status: nextStatus,
    due: patch.due !== undefined ? patch.due : existing.due,
    priority: patch.priority ?? existing.priority,
    category:
      patch.category !== undefined
        ? normalizeCategory(patch.category)
        : existing.category,
    recurrence:
      patch.recurrence !== undefined
        ? normalizeRecurrence(patch.recurrence)
        : existing.recurrence,
    notes: patch.notes !== undefined ? patch.notes : existing.notes,
    rawTranscript:
      patch.rawTranscript !== undefined
        ? patch.rawTranscript
        : existing.rawTranscript,
    alertMode: patch.alertMode === undefined ? existing.alertMode : patch.alertMode,
    reminderMinutesBefore: patch.reminderMinutesBefore === undefined
      ? existing.reminderMinutesBefore : patch.reminderMinutesBefore,
    needsReview:
      patch.needsReview !== undefined
        ? patch.needsReview
        : existing.needsReview,
    notificationId:
      patch.notificationId !== undefined
        ? patch.notificationId
        : existing.notificationId,
    updatedAt: nowIso,
    completedAt: nextCompletedAt,
  };

  await restoreTaskSnapshot(updated);
  return updated;
}

export async function deleteTaskById(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync("DELETE FROM tasks WHERE id = ?", [id]);
}

export async function clearCompletedTasks(): Promise<number> {
  const db = await getDatabase();
  const res = await db.runAsync("DELETE FROM tasks WHERE status = 'completed'");
  return res.changes ?? 0;
}

const DEFAULT_SETTINGS: AppSettings = {
  onboardingCompleted: false,
  consentAccepted: false,
  bubbleEnabled: false,
  language: "mixed",
  uiLanguage: "auto",
  reminderLeadMinutes: 15,
  timezone: "Asia/Kolkata",
};

export async function loadSettings(): Promise<AppSettings> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ key: string; value: string }>(
    "SELECT key, value FROM settings"
  );
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const rawLead = map.get("reminderLeadMinutes");
  const parsedLead = rawLead !== undefined ? Number(rawLead) : DEFAULT_SETTINGS.reminderLeadMinutes;
  return {
    onboardingCompleted: map.get("onboardingCompleted") === "true",
    guestRequested: map.get("guestRequested") === "true",
    consentAccepted: map.get("consentAccepted") === "true",
    bubbleEnabled: map.get("bubbleEnabled") === "true",
    language:
      (map.get("language") as AppSettings["language"] | undefined) ??
      DEFAULT_SETTINGS.language,
    uiLanguage:
      (map.get("uiLanguage") as AppSettings["uiLanguage"] | undefined) ??
      DEFAULT_SETTINGS.uiLanguage,
    alertMode: (map.get("alertMode") as AppSettings["alertMode"]) ?? "smart",
    alertTone: (map.get("alertTone") as AppSettings["alertTone"]) ?? "sunrise",
    progressiveAlerts: map.get("progressiveAlerts") !== "false",
    reminderCards: map.get("reminderCards") !== "false",
    announcementLanguage: (map.get("announcementLanguage") as AppSettings["announcementLanguage"]) ?? "auto",
    reminderLeadMinutes: Number.isFinite(parsedLead) ? parsedLead : DEFAULT_SETTINGS.reminderLeadMinutes,
    timezone: map.get("timezone") ?? DEFAULT_SETTINGS.timezone,
    skyLocation: map.get("skyLocation") ?? "",
  };
}

export async function saveSettingsPatch(
  patch: Partial<AppSettings>
): Promise<AppSettings> {
  const db = await getDatabase();
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    await db.runAsync(
      "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
      [key, String(value)]
    );
  }
  return loadSettings();
}

/**
 * Permanently deletes all user tasks, tester stats, and user settings from device storage.
 */
export async function wipeAllLocalData(): Promise<void> {
  const db = await getDatabase();
  await db.execAsync(`
    DELETE FROM tasks;
    DELETE FROM parked_tasks;
    DELETE FROM backup_state;
    DELETE FROM tester_events;
    DELETE FROM settings;
  `);
}
