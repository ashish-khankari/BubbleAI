export type StoredTaskStatus = "pending" | "in_progress" | "completed";
export type TaskPriority = "low" | "normal" | "high";
export type TaskCategory =
  | "personal"
  | "work"
  | "errands"
  | "calls"
  | "health"
  | "bills";
export type TaskRecurrence =
  | "none"
  | "daily"
  | "weekdays"
  | "weekly"
  | "monthly";
export type LanguageMode = "en-IN" | "hi-IN" | "mr-IN" | "mixed";
export type UiLanguage = "auto" | "en" | "hi" | "mr";

export type VoiceIntent =
  | "create_task"
  | "update_status"
  | "reschedule"
  | "delete_task"
  | "reject";

export type RejectReason = "not_a_task" | "unsafe" | "too_long" | null;

export type AlertMode = "smart" | "gentle" | "standard" | "important" | "voice" | "silent";
export type AlertTone = "sunrise" | "breeze" | "orbit";

export interface Task {
  alertMode?: AlertMode | null;
  reminderMinutesBefore?: number | null;
  id: string;
  title: string;
  status: StoredTaskStatus; // Note: "stale" is NEVER stored; always computed!
  due: string | null; // ISO-8601 string or null
  priority: TaskPriority;
  category: TaskCategory;
  recurrence: TaskRecurrence;
  notes: string | null;
  rawTranscript: string | null; // Preserved so STT mistakes can be edited quickly
  needsReview: boolean; // Legacy records only
  notificationId: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface TaskWithComputed extends Task {
  isStale: boolean;
}

export interface OpenTaskRef {
  id: string;
  title: string;
  due?: string | null;
  status?: StoredTaskStatus;
}

export interface ParsedTaskItem {
  reminder_minutes_before?: number | null;
  title: string;
  due: string | null;
  priority: TaskPriority;
  category: TaskCategory;
  recurrence: TaskRecurrence;
  notes: string | null;
}

export interface ParsedTarget {
  task_id: string;
  new_status: StoredTaskStatus | null;
  new_due: string | null;
}

export interface ParseResponse {
  intent: VoiceIntent;
  reject_reason: RejectReason;
  tasks: ParsedTaskItem[];
  target: ParsedTarget | null;
  confidence: number;
  needs_clarification: boolean;
  candidate_task_ids?: string[];
}

export interface AppSettings {
  alertMode?: AlertMode;
  alertTone?: AlertTone;
  progressiveAlerts?: boolean;
  reminderCards?: boolean;
  announcementLanguage?: UiLanguage;
  onboardingCompleted: boolean;
  guestRequested?: boolean;
  consentAccepted: boolean;
  bubbleEnabled: boolean;
  language: LanguageMode;
  uiLanguage: UiLanguage;
  reminderLeadMinutes: number; // 0 = off, else 10 / 15 / 30 / 60 min before due
  timezone: string;
  skyLocation?: string;
}

export interface TesterStats {
  tasksCreatedToday: number;
  tasksPerDayAvg: number;
  totalTasksCreated: number;
  bubbleOpens: number;
  avgTapToSavedMs: number;
  rejectionCount: number;
  editsWithin10sCount: number;
  currentStaleCount: number;
}

export interface UndoEntry {
  followId?:string;
  id: string;
  label: string;
  expiresAtMs: number;
  revert: () => Promise<void>;
}

/**
 * Pending voice action awaiting smart auto-save, user confirmation (delete),
 * or disambiguation ("Which one?").
 */
export interface PendingConfirmation {
  followUp?:boolean;
  id: string;
  source: "bubble" | "in_app";
  transcript: string;
  tapTimestampMs: number;
  response: ParseResponse;
  autoSaveMs: 0 | 3000 | 5000;
  /** Default revival due label shown in confirmation card when reviving a stale task without an explicit date */
  revivalDefaultLabel?: string;
  /** Pre-resolved target task for update_status / reschedule / delete_task */
  targetTask?: TaskWithComputed;
  /** Candidate tasks when needs_clarification === true */
  candidateTasks?: TaskWithComputed[];
}

export type TaskSectionKey =
  | "stale"
  | "today"
  | "in_progress"
  | "upcoming"
  | "done";

export interface PermissionStatusMap {
  overlay: boolean;
  microphone: boolean;
  notifications: boolean;
}
