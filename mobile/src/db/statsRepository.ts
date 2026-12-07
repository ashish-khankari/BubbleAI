import { getDatabase } from "./database";
import type { Task, TesterStats } from "../types";
import { isTaskStale } from "../domain/stale";

export type TesterEventType =
  | "task_created"
  | "bubble_opened"
  | "tap_to_saved"
  | "rejection"
  | "edit_within_10s";

/**
 * Records an anonymized on-device tester telemetry event.
 * Never leaves the device unless the tester manually taps "Send feedback".
 */
export async function recordTesterEvent(
  eventType: TesterEventType,
  durationMs?: number
): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    "INSERT INTO tester_events (event_type, duration_ms, created_at) VALUES (?, ?, ?)",
    [eventType, durationMs ?? null, new Date().toISOString()]
  );
}

export async function computeTesterStats(tasks: Task[]): Promise<TesterStats> {
  const db = await getDatabase();

  const todayPrefix = new Date().toISOString().slice(0, 10);

  const createdRows = await db.getAllAsync<{ created_at: string }>(
    "SELECT created_at FROM tester_events WHERE event_type = 'task_created'"
  );
  const totalTasksCreated = createdRows.length;
  const tasksCreatedToday = createdRows.filter((r) =>
    r.created_at.startsWith(todayPrefix)
  ).length;

  const uniqueDays = new Set(createdRows.map((r) => r.created_at.slice(0, 10)));
  const tasksPerDayAvg =
    uniqueDays.size > 0
      ? Math.round((totalTasksCreated / uniqueDays.size) * 10) / 10
      : 0;

  const bubbleOpensRow = await db.getFirstAsync<{ cnt: number }>(
    "SELECT COUNT(*) as cnt FROM tester_events WHERE event_type = 'bubble_opened'"
  );
  const rejectionsRow = await db.getFirstAsync<{ cnt: number }>(
    "SELECT COUNT(*) as cnt FROM tester_events WHERE event_type = 'rejection'"
  );
  const edits10sRow = await db.getFirstAsync<{ cnt: number }>(
    "SELECT COUNT(*) as cnt FROM tester_events WHERE event_type = 'edit_within_10s'"
  );
  const avgTapRow = await db.getFirstAsync<{ avg_ms: number | null }>(
    "SELECT AVG(duration_ms) as avg_ms FROM tester_events WHERE event_type = 'tap_to_saved' AND duration_ms IS NOT NULL"
  );

  const now = new Date();
  const currentStaleCount = tasks.filter((t) => isTaskStale(t, now)).length;

  return {
    tasksCreatedToday,
    tasksPerDayAvg,
    totalTasksCreated,
    bubbleOpens: bubbleOpensRow?.cnt ?? 0,
    avgTapToSavedMs: Math.round(avgTapRow?.avg_ms ?? 0),
    rejectionCount: rejectionsRow?.cnt ?? 0,
    editsWithin10sCount: edits10sRow?.cnt ?? 0,
    currentStaleCount,
  };
}
