import type { Task, TaskSectionKey, TaskWithComputed } from "../types";
import {
  formatIsoWithOffset,
  getWallClockParts,
  makeWallClockDate,
} from "./dateParser";

/**
 * Computes whether a task is stale.
 *
 * SPEC RULES:
 * - "stale" is NEVER stored in the database; it is always computed.
 * - A task is stale iff status is "pending" or "in_progress", it has a due time,
 *   and that due time has passed (< now).
 * - Tasks with no due date NEVER become stale.
 */
export function isTaskStale(task: Task, now: Date = new Date()): boolean {
  if (task.status !== "pending" && task.status !== "in_progress") {
    return false;
  }
  if (!task.due) {
    return false;
  }
  const dueMs = Date.parse(task.due);
  if (Number.isNaN(dueMs)) {
    return false;
  }
  return dueMs < now.getTime();
}

export function withComputedStale(
  task: Task,
  now: Date = new Date()
): TaskWithComputed {
  return {
    ...task,
    isStale: isTaskStale(task, now),
  };
}

/**
 * Computes the default due time when moving a stale task back to "pending"
 * and the user did not provide a new due time.
 *
 * SPEC RULE:
 * - Default to "today evening" (18:00) if it is still at least 15 minutes in the future,
 *   otherwise "tomorrow morning" (09:00), and show the chosen default in the confirmation card.
 */
export function getDefaultRevivalDue(
  now: Date = new Date(),
  timezone = "Asia/Kolkata"
): { dueIso: string; label: string } {
  const parts = getWallClockParts(now, timezone);
  const todayEvening = makeWallClockDate(
    parts.year,
    parts.month,
    parts.day,
    18,
    0,
    timezone
  );

  if (todayEvening.getTime() - now.getTime() >= 15 * 60 * 1000) {
    return {
      dueIso: formatIsoWithOffset(todayEvening, timezone),
      label: "Today evening (6:00 PM)",
    };
  }

  const tomorrowMorning = makeWallClockDate(
    parts.year,
    parts.month,
    parts.day + 1,
    9,
    0,
    timezone
  );
  return {
    dueIso: formatIsoWithOffset(tomorrowMorning, timezone),
    label: "Tomorrow morning (9:00 AM)",
  };
}

export interface TaskSectionData {
  key: TaskSectionKey;
  title: string;
  data: TaskWithComputed[];
}

/**
 * Groups tasks into the 5 main screen sections specified in the MVP:
 * Today, Upcoming, In progress, Stale, Done.
 */
export function groupTasksIntoSections(
  tasks: Task[],
  now: Date = new Date(),
  timezone = "Asia/Kolkata"
): TaskSectionData[] {
  const nowParts = getWallClockParts(now, timezone);
  const endOfTodayMs = makeWallClockDate(
    nowParts.year,
    nowParts.month,
    nowParts.day,
    23,
    59,
    timezone
  ).getTime() + 59_999;

  const today: TaskWithComputed[] = [];
  const upcoming: TaskWithComputed[] = [];
  const inProgress: TaskWithComputed[] = [];
  const stale: TaskWithComputed[] = [];
  const done: TaskWithComputed[] = [];

  for (const raw of tasks) {
    const task = withComputedStale(raw, now);

    if (task.status === "completed") {
      done.push(task);
      continue;
    }

    if (task.isStale) {
      stale.push(task);
      continue;
    }

    if (task.status === "in_progress") {
      inProgress.push(task);
      continue;
    }

    // Pending & not stale
    if (task.due) {
      const dueMs = Date.parse(task.due);
      if (!Number.isNaN(dueMs) && dueMs <= endOfTodayMs) {
        today.push(task);
      } else {
        upcoming.push(task);
      }
    } else {
      // Tasks with no due date live in Today so they are immediately actionable (and never go stale)
      today.push(task);
    }
  }

  const byDueAsc = (a: TaskWithComputed, b: TaskWithComputed) => {
    if (a.due && b.due) return Date.parse(a.due) - Date.parse(b.due);
    if (a.due) return -1;
    if (b.due) return 1;
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  };

  today.sort(byDueAsc);
  upcoming.sort(byDueAsc);
  inProgress.sort(byDueAsc);
  stale.sort(byDueAsc);
  done.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

  return [
    { key: "today", title: "Today", data: today },
    { key: "upcoming", title: "Upcoming", data: upcoming },
    { key: "in_progress", title: "In progress", data: inProgress },
    { key: "stale", title: "Stale", data: stale },
    { key: "done", title: "Done", data: done },
  ];
}
