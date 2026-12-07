import {
  createTask,
  deleteTaskById,
  listNeedsReviewTasks,
  listOpenTaskRefs,
  updateTask,
} from "../db/taskRepository";
import { recordTesterEvent } from "../db/statsRepository";
import type { LanguageMode } from "../types";
import { isMockModeEnabled, parseVoiceTranscript } from "./aiClient";
import {
  cancelTaskReminder,
  notifyRejection,
  syncTaskReminder,
} from "./notifications";
import { REJECT_USER_MESSAGE } from "../constants/theme";

let isProcessingQueue = false;

/**
 * Processes tasks captured while offline or during backend errors ("needs review")
 * as soon as internet connectivity returns.
 */
export async function processOfflineReviewQueue(options: {
  language: LanguageMode;
  timezone: string;
}): Promise<number> {
  if (isProcessingQueue || isMockModeEnabled()) {
    return 0;
  }
  isProcessingQueue = true;

  let processedCount = 0;

  try {
    const queued = await listNeedsReviewTasks();
    if (queued.length === 0) return 0;

    for (const item of queued) {
      const transcript = (item.rawTranscript ?? item.title).trim();
      const openTasks = (await listOpenTaskRefs(50)).filter(
        (t) => t.id !== item.id
      );

      const outcome = await parseVoiceTranscript({
        transcript,
        language: options.language,
        timezone: options.timezone,
        openTasks,
      });

      if (outcome.kind === "offline_needs_review") {
        // Still offline / backend unavailable — stop trying remaining items for now
        break;
      }

      if (outcome.kind === "rejected") {
        // Backend determined this offline transcript is not a valid task
        await cancelTaskReminder(item.notificationId);
        await deleteTaskById(item.id);
        await recordTesterEvent("rejection");
        await notifyRejection(REJECT_USER_MESSAGE);
        processedCount += 1;
        continue;
      }

      const res = outcome.response;

      if (res.intent === "create_task" && res.tasks.length > 0) {
        const [first, ...rest] = res.tasks;
        const updated = await updateTask(item.id, {
          title: first.title,
          due: first.due,
          priority: first.priority,
          category: first.category,
          recurrence: first.recurrence,
          notes: first.notes,
          needsReview: false,
        });
        if (updated) {
          const notifId = await syncTaskReminder(updated);
          if (notifId !== updated.notificationId) {
            await updateTask(updated.id, { notificationId: notifId });
          }
        }

        for (const extra of rest) {
          const created = await createTask({
            title: extra.title,
            due: extra.due,
            priority: extra.priority,
            category: extra.category,
            recurrence: extra.recurrence,
            notes: extra.notes,
            rawTranscript: transcript,
            needsReview: false,
          });
          const notifId = await syncTaskReminder(created);
          if (notifId) {
            await updateTask(created.id, { notificationId: notifId });
          }
        }
        processedCount += 1;
      } else if (
        (res.intent === "update_status" || res.intent === "reschedule") &&
        res.target
      ) {
        const updatedTarget = await updateTask(res.target.task_id, {
          ...(res.target.new_status ? { status: res.target.new_status } : {}),
          ...(res.target.new_due !== null ? { due: res.target.new_due } : {}),
        });
        if (updatedTarget) {
          const notifId = await syncTaskReminder(updatedTarget);
          await updateTask(updatedTarget.id, { notificationId: notifId });
        }
        await deleteTaskById(item.id);
        processedCount += 1;
      } else {
        // Delete / clarification from queued offline capture requires user confirmation;
        // keep visible in list with needsReview = true until user reviews it.
        continue;
      }
    }
  } finally {
    isProcessingQueue = false;
  }

  return processedCount;
}
