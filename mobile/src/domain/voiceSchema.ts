import { z } from "zod";
import type { OpenTaskRef, ParseResponse } from "../types";

const ISO_DATETIME_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

export function isValidIsoDateTime(value: string): boolean {
  if (!ISO_DATETIME_REGEX.test(value)) return false;
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return false;
  const year = new Date(ms).getUTCFullYear();
  return year >= 2020 && year <= 2100;
}

export const ClientParseResponseSchema = z.object({
  intent: z.enum([
    "create_task",
    "update_status",
    "reschedule",
    "delete_task",
    "reject",
  ]),
  reject_reason: z.enum(["not_a_task", "unsafe", "too_long"]).nullable(),
  tasks: z
    .array(
      z.object({
        reminder_minutes_before: z.number().int().min(0).max(10080).nullable().optional(),
        title: z.string().trim().min(1).max(120),
        due: z
          .string()
          .refine(isValidIsoDateTime, "Invalid due ISO datetime")
          .nullable(),
        priority: z.enum(["low", "normal", "high"]),
        category: z
          .enum(["personal", "work", "errands", "calls", "health", "bills"])
          .default("personal"),
        recurrence: z
          .enum(["none", "daily", "weekdays", "weekly", "monthly"])
          .default("none"),
        notes: z.string().trim().max(240).nullable(),
      })
    )
    .max(5),
  target: z
    .object({
      task_id: z.string().trim().min(1).max(64),
      new_status: z.enum(["pending", "in_progress", "completed"]).nullable(),
      new_due: z
        .string()
        .refine(isValidIsoDateTime, "Invalid new_due ISO datetime")
        .nullable(),
    })
    .nullable(),
  confidence: z.number().min(0).max(1),
  needs_clarification: z.boolean(),
  candidate_task_ids: z.array(z.string().trim().min(1).max(64)).max(5).optional(),
});

export function validateClientParseResponse(
  raw: unknown, refs?: OpenTaskRef[]
): { ok: true; data: ParseResponse } | { ok: false } {
  const res = ClientParseResponseSchema.safeParse(raw);
  if (!res.success) return { ok: false };
  const data=res.data;
  const known=(id:string)=>!refs || refs.some(ref=>ref.id===id);
  if (data.intent==="create_task") {
    if (!data.tasks.length || data.target || data.needs_clarification ||
        data.tasks.some(task=>task.reminder_minutes_before!=null && !task.due)) return {ok:false};
  } else if(data.intent!=="reject") {
    if (data.tasks.length) return {ok:false};
    if (data.needs_clarification) {
      const ids=[...new Set(data.candidate_task_ids ?? [])];
      if(ids.length<2 || !ids.every(known))return {ok:false};
      data.candidate_task_ids=ids;
    } else if(!data.target || !known(data.target.task_id) ||
      (data.intent==="update_status" && !data.target.new_status)) return {ok:false};
  }
  return { ok:true, data };
}
