import { getWallClockParts, makeWallClockDate } from "./dateParser";
import type { TaskWithComputed } from "../types";

// Boundaries are in the same calendar as reminders, including short or long DST days.
export function dailyDeck(tasks: TaskWithComputed[], now: Date, timezone: string) {
  const {year, month, day} = getWallClockParts(now, timezone);
  const start = makeWallClockDate(year, month, day, 0, 0, timezone).getTime();
  const end = makeWallClockDate(year, month, day + 1, 0, 0, timezone).getTime();
  const open: TaskWithComputed[] = [];
  let done = 0;
  let future = 0;
  for (const task of tasks) {
    if (task.status === "completed") {
      const at = Date.parse(task.completedAt ?? task.updatedAt);
      if (at >= start && at < end) done++;
    } else if (task.due && Date.parse(task.due) >= end) {
      future++;
    } else {
      open.push(task);
    }
  }
  const due = (task: TaskWithComputed) => task.due ? Date.parse(task.due) : Infinity;
  open.sort((a,b) => due(a) - due(b) ||
    Number(b.priority === "high") - Number(a.priority === "high") ||
    a.createdAt.localeCompare(b.createdAt));
  return {open, done, future, start};
}
