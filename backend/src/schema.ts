import { z } from "zod";

/**
 * Strict ISO-8601 datetime validator.
 * Requires date + time and timezone offset (Z or ±HH:MM) and a reasonable calendar year.
 */
const ISO_DATETIME_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

export function isValidIsoDateTime(value: string): boolean {
  if (!ISO_DATETIME_REGEX.test(value)) {
    return false;
  }
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) {
    return false;
  }
  const year = new Date(parsed).getUTCFullYear();
  return year >= 2020 && year <= 2100;
}

export const LanguageModeSchema = z.enum(["en-IN", "hi-IN", "mr-IN", "mixed"]);
export type LanguageMode = z.infer<typeof LanguageModeSchema>;

export const TaskPrioritySchema = z.enum(["low", "normal", "high"]);
export type TaskPriority = z.infer<typeof TaskPrioritySchema>;

export const TaskCategorySchema = z.enum([
  "personal",
  "work",
  "errands",
  "calls",
  "health",
  "bills",
]);
export type TaskCategory = z.infer<typeof TaskCategorySchema>;

export const TaskRecurrenceSchema = z.enum([
  "none",
  "daily",
  "weekdays",
  "weekly",
  "monthly",
]);
export type TaskRecurrence = z.infer<typeof TaskRecurrenceSchema>;

export const StoredTaskStatusSchema = z.enum([
  "pending",
  "in_progress",
  "completed",
]);
export type StoredTaskStatus = z.infer<typeof StoredTaskStatusSchema>;

export const VoiceIntentSchema = z.enum([
  "create_task",
  "update_status",
  "reschedule",
  "delete_task",
  "reject",
]);
export type VoiceIntent = z.infer<typeof VoiceIntentSchema>;

export const RejectReasonSchema = z
  .enum(["not_a_task", "unsafe", "too_long"])
  .nullable();
export type RejectReason = z.infer<typeof RejectReasonSchema>;

/**
 * Minimal reference to open tasks sent by the client (max 50).
 * Includes optional `due` and `status` so Gemini can resolve time-based
 * references like "push my 9 pm task by 30 minutes" or "mark what I'm working on done".
 */
export const OpenTaskRefSchema = z.object({
  id: z.string().trim().min(1).max(64),
  title: z.string().trim().min(1).max(160),
  due: z.string().nullable().optional(),
  status: StoredTaskStatusSchema.optional(),
});
export type OpenTaskRef = z.infer<typeof OpenTaskRefSchema>;

export const ParseRequestSchema = z.object({
  transcript: z.string(),
  purpose: z.enum(["command", "due_only"]).optional(),
  recent_task_id: z.string().trim().min(1).max(64).optional(),
  now_iso: z.string().refine(isValidIsoDateTime, "Invalid ISO-8601 now_iso"),
  timezone: z.string().trim().min(1).max(64).default("Asia/Kolkata"),
  language: LanguageModeSchema.default("en-IN"),
  open_tasks: z.array(OpenTaskRefSchema).max(50).default([]),
});
export type ParseRequest = z.infer<typeof ParseRequestSchema>;

export const ParsedTaskSchema = z.object({
  title: z.string().trim().min(1).max(120),
  due: z
    .string()
    .refine(isValidIsoDateTime, "Invalid ISO-8601 due date")
    .nullable(),
  reminder_minutes_before: z.number().int().min(0).max(10080).nullable().optional(),
  priority: TaskPrioritySchema,
  category: TaskCategorySchema.optional().default("personal"),
  recurrence: TaskRecurrenceSchema.optional().default("none"),
  notes: z.string().trim().max(240).nullable(),
});
export type ParsedTask = z.infer<typeof ParsedTaskSchema>;

export const ParsedTargetSchema = z.object({
  task_id: z.string().trim().min(1).max(64),
  new_status: StoredTaskStatusSchema.nullable(),
  new_due: z
    .string()
    .refine(isValidIsoDateTime, "Invalid ISO-8601 new_due date")
    .nullable(),
});
export type ParsedTarget = z.infer<typeof ParsedTargetSchema>;

export const ParseResponseSchema = z.object({
  intent: VoiceIntentSchema,
  reject_reason: RejectReasonSchema,
  tasks: z.array(ParsedTaskSchema).max(5),
  target: ParsedTargetSchema.nullable(),
  confidence: z.number().min(0).max(1),
  needs_clarification: z.boolean(),
  candidate_task_ids: z.array(z.string().trim().min(1).max(64)).max(5).optional(),
});
export type ParseResponse = z.infer<typeof ParseResponseSchema>;

/**
 * Gemini structured-output JSON schema (subset of OpenAPI 3.0 supported by Gemini).
 */
export const GEMINI_RESPONSE_JSON_SCHEMA = {
  type: "OBJECT",
  required: [
    "intent",
    "reject_reason",
    "tasks",
    "target",
    "confidence",
    "needs_clarification",
  ],
  properties: {
    intent: {
      type: "STRING",
      enum: [
        "create_task",
        "update_status",
        "reschedule",
        "delete_task",
        "reject",
      ],
    },
    reject_reason: {
      type: "STRING",
      nullable: true,
      enum: ["not_a_task", "unsafe", "too_long"],
    },
    tasks: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["title", "due", "priority", "category", "recurrence", "notes", "reminder_minutes_before"],
        properties: {
          title: { type: "STRING" },
          reminder_minutes_before: { type: "INTEGER", nullable: true },
          due: { type: "STRING", nullable: true },
          priority: {
            type: "STRING",
            enum: ["low", "normal", "high"],
          },
          category: {
            type: "STRING",
            enum: ["personal", "work", "errands", "calls", "health", "bills"],
          },
          recurrence: {
            type: "STRING",
            enum: ["none", "daily", "weekdays", "weekly", "monthly"],
          },
          notes: { type: "STRING", nullable: true },
        },
      },
    },
    target: {
      type: "OBJECT",
      nullable: true,
      required: ["task_id", "new_status", "new_due"],
      properties: {
        task_id: { type: "STRING" },
        new_status: {
          type: "STRING",
          nullable: true,
          enum: ["pending", "in_progress", "completed"],
        },
        new_due: { type: "STRING", nullable: true },
      },
    },
    confidence: { type: "NUMBER" },
    needs_clarification: { type: "BOOLEAN" },
    candidate_task_ids: {
      type: "ARRAY",
      items: { type: "STRING" },
    },
  },
} as const;
