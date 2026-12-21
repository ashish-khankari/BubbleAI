import type { AlertMode, TaskCategory, TaskPriority } from "../types";

// Mirrors the Android scheduler, including explicit priority before inferred urgency.
export function resolvedMode(choice: AlertMode, priority: TaskPriority = "normal", category: TaskCategory = "personal"): AlertMode {
  if (choice !== "smart") return choice;
  if (priority === "low") return "gentle";
  if (priority === "high" || category === "health" || category === "bills") return "important";
  return category === "errands" ? "gentle" : "standard";
}
