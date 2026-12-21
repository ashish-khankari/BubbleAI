import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import {
  BubbleOverlay,
  isBubbleOverlayAvailable,
  type NativeReminderPayload,
} from "bubble-overlay";
import type { Task } from "../types";
import { isTaskStale } from "../domain/stale";
import { getTranslations, type ResolvedLocale } from "../i18n/translations";

const TASK_REMINDER_CHANNEL = "task-reminders";
const UPCOMING_ALERT_CHANNEL = "upcoming-alerts";
const STALE_NUDGE_CHANNEL = "stale-nudge";
const REJECTION_CHANNEL = "voice-rejections";
const DAILY_STALE_NOTIFICATION_ID = "bubble-ai-daily-stale-nudge";

export const TASK_ALERT_CATEGORY = "task_alert_actions";
export const ACTION_MARK_DONE = "bubble_mark_done";
export const ACTION_SNOOZE_15M = "bubble_snooze_15m";
export const ACTION_SNOOZE_1H = "bubble_snooze_1h";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export function parseNotificationIds(raw: string | null): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.filter((x): x is string => typeof x === "string" && x.length > 0);
      }
    } catch {
      return [];
    }
  }
  return [trimmed];
}

function serializeNotificationIds(ids: string[]): string | null {
  if (ids.length === 0) return null;
  if (ids.length === 1) return ids[0];
  return JSON.stringify(ids);
}

export async function configureNotificationActions(
  locale: ResolvedLocale = "en"
): Promise<void> {
  const t = getTranslations(locale);
  try {
    await Notifications.setNotificationCategoryAsync(TASK_ALERT_CATEGORY, [
      {
        identifier: ACTION_MARK_DONE,
        buttonTitle: t.notifActionDone,
        options: { opensAppToForeground: false },
      },
      {
        identifier: ACTION_SNOOZE_15M,
        buttonTitle: t.notifActionSnooze15,
        options: { opensAppToForeground: false },
      },
      {
        identifier: ACTION_SNOOZE_1H,
        buttonTitle: t.notifActionSnooze1h,
        options: { opensAppToForeground: false },
      },
    ]);
  } catch {
    // Ignore on platforms that don't support categories
  }
}

export async function initializeNotificationChannels(
  locale: ResolvedLocale = "en"
): Promise<void> {
  await configureNotificationActions(locale);
  if (Platform.OS !== "android") return;

  await Notifications.setNotificationChannelAsync(UPCOMING_ALERT_CHANNEL, {
    name: "Upcoming Task Alerts",
    description: "Early heads-up notifications before a task becomes due.",
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 140, 100, 140],
    lightColor: "#FF6440",
    sound: "default",
  });

  await Notifications.setNotificationChannelAsync(TASK_REMINDER_CHANNEL, {
    name: "Task Reminders",
    description: "Alerts when a scheduled task is due.",
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 220, 120, 220],
    lightColor: "#FF6440",
    sound: "default",
  });

  await Notifications.setNotificationChannelAsync(STALE_NUDGE_CHANNEL, {
    name: "Daily Overdue Nudge",
    description: "Daily reminder when tasks become overdue.",
    importance: Notifications.AndroidImportance.DEFAULT,
    lightColor: "#FF6440",
  });

  await Notifications.setNotificationChannelAsync(REJECTION_CHANNEL, {
    name: "Voice Feedback",
    description: "Notifies when a spoken phrase cannot be saved as a task.",
    importance: Notifications.AndroidImportance.HIGH,
    lightColor: "#FF6440",
  });
}

export async function hasNotificationPermission(): Promise<boolean> {
  const settings = await Notifications.getPermissionsAsync();
  return settings.granted;
}

export async function requestNotificationPermission(): Promise<boolean> {
  const existing = await Notifications.getPermissionsAsync();
  if (existing.granted) return true;
  const requested = await Notifications.requestPermissionsAsync();
  return requested.granted;
}

export interface SyncReminderOptions {
  leadMinutes?: number;
  locale?: ResolvedLocale;
}

/**
 * Schedules BOTH:
 * 1. An advance "coming up soon" heads-up alert (`leadMinutes` before due, e.g. 15 min)
 * 2. The exact due-time reminder alert
 *
 * On Android with the native `bubble-overlay` module, schedules exact `RTC_WAKEUP`
 * alarms into the resilient `:overlay` process (`TaskReminderScheduler`) so reminders
 * fire reliably on the exact second even when the main app is swiped closed or the
 * phone is in Doze mode. Falls back to `expo-notifications` otherwise.
 */
export async function syncTaskReminder(
  task: Task,
  options: SyncReminderOptions = {}
): Promise<string | null> {
  await cancelTaskReminder(task.notificationId, task.id);

  if (task.status === "completed" || !task.due) {
    return null;
  }

  const dueDate = new Date(task.due);
  const nowMs = Date.now();
  if (Number.isNaN(dueDate.getTime()) || dueDate.getTime() <= nowMs + 5_000) {
    return null;
  }

  let granted = await hasNotificationPermission();
  if (!granted) {
    granted = await requestNotificationPermission();
  }
  if (!granted) return null;

  const locale = options.locale ?? "en";
  const leadMinutes = task.reminderMinutesBefore ?? options.leadMinutes ?? 15;
  const t = getTranslations(locale);

  // Build both advance heads-up + exact due-time payloads
  const nativeReminders: NativeReminderPayload[] = [];
  const preMs = leadMinutes > 0 ? dueDate.getTime() - leadMinutes * 60_000 : 0;

  if (leadMinutes > 0 && preMs > nowMs + 10_000) {
    const leadLabel =
      leadMinutes === 60 ? t.leadHour : t.leadMin(leadMinutes);
    nativeReminders.push({
      reminderId: `${task.id}::upcoming::${preMs}`,
      taskId: task.id,
      kind: "upcoming",
      title: t.notifUpcomingTitle(leadLabel),
      body: task.title,
      triggerAtMs: preMs,
      channelId: UPCOMING_ALERT_CHANNEL,
      actionDoneLabel: t.notifActionDone,
      actionSnooze15Label: t.notifActionSnooze15,
      actionSnooze1hLabel: t.notifActionSnooze1h,
      dueTitle: t.notifDueTitle,
    });
  }

  nativeReminders.push({
    reminderId: `${task.id}::due::${dueDate.getTime()}`,
    taskId: task.id,
    kind: "due",
    title: t.notifDueTitle,
    body: task.title,
    triggerAtMs: dueDate.getTime(),
    channelId: TASK_REMINDER_CHANNEL,
    actionDoneLabel: t.notifActionDone,
    actionSnooze15Label: t.notifActionSnooze15,
    actionSnooze1hLabel: t.notifActionSnooze1h,
    dueTitle: t.notifDueTitle,
  });

  // Primary path on Android: native exact AlarmManager -> :overlay TaskReminderReceiver
  if (Platform.OS === "android" && isBubbleOverlayAvailable) {
    try {
      const scheduledNatively = await BubbleOverlay.scheduleTaskReminders(
        task.id,
        nativeReminders
      );
      if (scheduledNatively) {
        return `native:${task.id}`;
      }
    } catch {
      // Fall through to expo-notifications fallback
    }
  }

  // Fallback path (non-Android or older APK prior to native rebuild)
  const scheduledIds: string[] = [];

  for (const item of nativeReminders) {
    try {
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title: item.title,
          body: item.body,
          categoryIdentifier: TASK_ALERT_CATEGORY,
          sound: "default",
          data: { taskId: item.taskId, kind: item.kind },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(item.triggerAtMs),
          channelId: item.channelId,
        },
      });
      scheduledIds.push(id);
    } catch {
      // Continue trying remaining triggers
    }
  }

  return serializeNotificationIds(scheduledIds);
}

export async function cancelTaskReminder(
  notificationId: string | null,
  taskId?: string
): Promise<void> {
  const ids = parseNotificationIds(notificationId);
  let resolvedNativeTaskId = taskId ?? null;

  for (const id of ids) {
    if (id.startsWith("native:")) {
      resolvedNativeTaskId = id.slice("native:".length);
      continue;
    }
    try {
      await Notifications.cancelScheduledNotificationAsync(id);
    } catch {
      // Already fired or cancelled
    }
  }

  if (resolvedNativeTaskId && isBubbleOverlayAvailable) {
    try {
      await BubbleOverlay.cancelTaskReminders(resolvedNativeTaskId);
    } catch {
      // Ignore if native method unavailable
    }
  }
}

export async function sendTestTaskNotification(
  locale: ResolvedLocale = "en"
): Promise<boolean> {
  const granted = await requestNotificationPermission();
  if (!granted) return false;
  const t = getTranslations(locale);
  const sampleBody =
    locale === "hi"
      ? "बिजली का बिल भरना है"
      : locale === "mr"
      ? "वीजबिल भरायचे आहे"
      : "Call the electrician";
  const sampleTitle = t.notifUpcomingTitle(t.leadMin(15));

  if (Platform.OS === "android" && isBubbleOverlayAvailable) {
    try {
      const scheduled = await BubbleOverlay.scheduleTestReminder({
        title: sampleTitle,
        body: sampleBody,
        delaySeconds: 5,
        doneLabel: t.notifActionDone,
        snooze15Label: t.notifActionSnooze15,
        snooze1hLabel: t.notifActionSnooze1h,
        dueTitle: t.notifDueTitle,
      });
      if (scheduled) return true;
    } catch {
      // Fall through to expo-notifications
    }
  }

  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: sampleTitle,
        body: sampleBody,
        categoryIdentifier: TASK_ALERT_CATEGORY,
        sound: "default",
        data: { kind: "test" },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: 5,
        channelId: UPCOMING_ALERT_CHANNEL,
      },
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Updates the daily local notification nudge (09:00 AM) when tasks are overdue.
 */
export async function syncDailyStaleNudge(
  tasks: Task[],
  locale: ResolvedLocale = "en"
): Promise<void> {
  try {
    await Notifications.cancelScheduledNotificationAsync(
      DAILY_STALE_NOTIFICATION_ID
    );
  } catch {
    // Ignore if none scheduled
  }

  const now = new Date();
  const staleCount = tasks.filter((t) => isTaskStale(t, now)).length;
  if (staleCount === 0) return;

  const granted = await hasNotificationPermission();
  if (!granted) return;

  const t = getTranslations(locale);

  try {
    await Notifications.scheduleNotificationAsync({
      identifier: DAILY_STALE_NOTIFICATION_ID,
      content: {
        title: t.notifOverdueTitle,
        body: t.notifOverdueBody(staleCount),
        data: { section: "stale" },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: 9,
        minute: 0,
        channelId: STALE_NUDGE_CHANNEL,
      },
    });
  } catch {
    // Ignore scheduling failure on restricted OEMs
  }
}

/**
 * Shows an immediate local notification when guardrails reject a spoken phrase.
 */
export async function notifyRejection(message: string): Promise<void> {
  if (isBubbleOverlayAvailable) {
    try {
      await BubbleOverlay.showRejectionNotification(message);
      return;
    } catch {
      // Fallback to expo-notifications
    }
  }

  const granted = await hasNotificationPermission();
  if (!granted) return;

  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: "Not saved",
        body: message,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: 1,
        channelId: REJECTION_CHANNEL,
      },
    });
  } catch {
    // Ignore
  }
}

export async function cancelAllAppNotifications(): Promise<void> {
  if (isBubbleOverlayAvailable) {
    try {
      await BubbleOverlay.cancelAllTaskReminders();
    } catch {
      // Ignore
    }
  }
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
  } catch {
    // Ignore
  }
}
