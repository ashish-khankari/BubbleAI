import type { ParseResponse, Task } from "../types";
import { getWallClockParts } from "./dateParser";

export function taskTitleKey(title: string) {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

export function dueDay(iso: string | null, timezone: string) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return null;
  const p = getWallClockParts(new Date(iso), timezone);
  return `${p.year}-${p.month}-${p.day}`;
}

// Mirrors VoiceSavePolicy in the Android overlay. Zero means explicit confirmation.
export function voiceSaveDelay(
  response: ParseResponse,
  open: Pick<Task, "title" | "due" | "status">[],
  timezone: string,
  now = Date.now()
): 0 | 3000 | 5000 {
  const { tasks, confidence, intent } = response;
  if (intent !== "create_task" || response.needs_clarification || response.target ||
      !(confidence >= 0.9 && confidence <= 1) || tasks.length < 1 || tasks.length > 5) return 0;
  const seen = new Set<string>();
  for (const task of tasks) {
    const key = taskTitleKey(task.title);
    if (!key || seen.has(key)) return 0;
    seen.add(key);
    if (task.due ? !(Date.parse(task.due) > now + 10_000) :
        task.recurrence !== "none" || task.reminder_minutes_before != null) return 0;
    if (open.some(row => row.status !== "completed" && taskTitleKey(row.title) === key &&
        dueDay(row.due, timezone) === dueDay(task.due, timezone))) return 0;
  }
  return tasks.length === 1 ? 3000 : 5000;
}
