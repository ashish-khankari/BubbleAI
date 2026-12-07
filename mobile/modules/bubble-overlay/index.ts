import { requireOptionalNativeModule, EventEmitter } from "expo-modules-core";

export interface OverlayCandidateItem {
  id: string;
  title: string;
}

export interface OverlayCardPayload {
  mode:
    | "confirm"
    | "confirm_delete"
    | "clarify"
    | "reject"
    | "saved"
    | "error";
  confirmationId: string;
  headline: string;
  subtitle?: string;
  transcript: string;
  badge?: string;
  autoSaveMs?: number;
  taskId?: string;
  candidates?: OverlayCandidateItem[];
}

export interface HeadlessCaptureItem {
  id: string;
  transcript: string;
  tapTimestampMs: number;
  language: string;
}

export interface BubbleTranscriptEvent {
  transcript: string;
  tapTimestampMs: number;
  language: string;
}

export interface BubbleOpenedEvent {
  timestampMs: number;
}

export interface BubbleOverlayActionEvent {
  action:
    | "save"
    | "cancel"
    | "edit"
    | "undo"
    | "confirm_delete"
    | "select_candidate"
    | "retry";
  confirmationId: string;
  taskId?: string;
}

export interface BubbleStateChangedEvent {
  running: boolean;
  visible: boolean;
}

export interface BubbleSpeechErrorEvent {
  code: string;
  message: string;
}

export interface NativeReminderPayload {
  reminderId: string;
  taskId: string;
  kind: "upcoming" | "due" | "test";
  title: string;
  body: string;
  triggerAtMs: number;
  channelId: "upcoming-alerts" | "task-reminders";
  actionDoneLabel: string;
  actionSnooze15Label: string;
  actionSnooze1hLabel: string;
  dueTitle: string;
}

export interface PendingNotificationAction {
  action: "done" | "snooze";
  taskId: string;
  newDueMs: number;
  timestampMs?: number;
}

type BubbleOverlayEvents = {
  onBubbleOpened: (event: BubbleOpenedEvent) => void;
  onTranscriptReady: (event: BubbleTranscriptEvent) => void;
  onOverlayAction: (event: BubbleOverlayActionEvent) => void;
  onBubbleStateChanged: (event: BubbleStateChangedEvent) => void;
  onSpeechError: (event: BubbleSpeechErrorEvent) => void;
  onNotificationAction: (event: PendingNotificationAction) => void;
};

interface NativeBubbleOverlayModule {
  hasOverlayPermission(): Promise<boolean>;
  openOverlayPermissionSettings(): Promise<void>;
  hasMicrophonePermission(): Promise<boolean>;
  hasNotificationPermission(): Promise<boolean>;
  openAppSettings(): Promise<void>;
  openNotificationSettings(): Promise<void>;
  isIgnoringBatteryOptimizations(): Promise<boolean>;
  requestIgnoreBatteryOptimizations(): Promise<boolean>;
  openBatteryOptimizationSettings(brand?: string): Promise<void>;
  getDeviceManufacturer(): Promise<string>;
  startBubble(language: string): Promise<boolean>;
  refreshBubble(language: string): Promise<boolean>;
  isBubbleEnabled(): Promise<boolean>;
  stopBubble(): Promise<void>;
  setBubbleVisible(visible: boolean): Promise<void>;
  isBubbleRunning(): Promise<boolean>;
  updateLanguage(language: string): Promise<void>;
  updateBiasingHints(hints: string[]): Promise<void>;
  showOverlayCard(payloadJson: string): Promise<void>;
  dismissOverlayCard(): Promise<void>;
  consumePendingCaptures(): Promise<string>;
  showRejectionNotification(message: string): Promise<void>;
  canScheduleExactAlarms(): Promise<boolean>;
  openExactAlarmSettings(): Promise<void>;
  scheduleTaskReminders(taskId: string, remindersJson: string): Promise<void>;
  cancelTaskReminders(taskId: string): Promise<void>;
  cancelAllTaskReminders(): Promise<void>;
  scheduleTestReminder(
    title: string,
    body: string,
    delaySeconds: number,
    doneLabel: string,
    snooze15Label: string,
    snooze1hLabel: string,
    dueTitle: string
  ): Promise<void>;
  consumePendingNotificationActions(): Promise<string>;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
}

const NativeModule =
  requireOptionalNativeModule<NativeBubbleOverlayModule>("BubbleOverlay");

const emitter = NativeModule
  ? new EventEmitter<BubbleOverlayEvents>(NativeModule as never)
  : null;

export const isBubbleOverlayAvailable = Boolean(NativeModule);

export const BubbleOverlay = {
  async hasOverlayPermission(): Promise<boolean> {
    if (!NativeModule) return false;
    return NativeModule.hasOverlayPermission();
  },

  async openOverlayPermissionSettings(): Promise<void> {
    if (!NativeModule) return;
    await NativeModule.openOverlayPermissionSettings();
  },

  async hasMicrophonePermission(): Promise<boolean> {
    if (!NativeModule) return false;
    return NativeModule.hasMicrophonePermission();
  },

  async hasNotificationPermission(): Promise<boolean> {
    if (!NativeModule) return false;
    return NativeModule.hasNotificationPermission();
  },

  async openAppSettings(): Promise<void> {
    if (!NativeModule) return;
    await NativeModule.openAppSettings();
  },

  async openNotificationSettings(): Promise<void> {
    if (!NativeModule) return;
    await NativeModule.openNotificationSettings();
  },

  async isIgnoringBatteryOptimizations(): Promise<boolean> {
    if (!NativeModule) return false;
    return NativeModule.isIgnoringBatteryOptimizations();
  },

  async requestIgnoreBatteryOptimizations(): Promise<boolean> {
    if (!NativeModule) return false;
    return NativeModule.requestIgnoreBatteryOptimizations();
  },

  async openBatteryOptimizationSettings(brand?: string): Promise<void> {
    if (!NativeModule) return;
    await NativeModule.openBatteryOptimizationSettings(brand);
  },

  async getDeviceManufacturer(): Promise<string> {
    if (!NativeModule) return "unknown";
    return NativeModule.getDeviceManufacturer();
  },

  async startBubble(language: string): Promise<boolean> {
    if (!NativeModule) return false;
    return NativeModule.startBubble(language);
  },

  async refreshBubble(language: string): Promise<boolean> {
    if (!NativeModule) return false;
    return NativeModule.refreshBubble(language);
  },

  async isBubbleEnabled(): Promise<boolean> {
    if (!NativeModule) return false;
    return NativeModule.isBubbleEnabled();
  },

  async stopBubble(): Promise<void> {
    if (!NativeModule) return;
    await NativeModule.stopBubble();
  },

  async setBubbleVisible(visible: boolean): Promise<void> {
    if (!NativeModule) return;
    await NativeModule.setBubbleVisible(visible);
  },

  async isBubbleRunning(): Promise<boolean> {
    if (!NativeModule) return false;
    return NativeModule.isBubbleRunning();
  },

  async updateLanguage(language: string): Promise<void> {
    if (!NativeModule) return;
    await NativeModule.updateLanguage(language);
  },

  async updateBiasingHints(hints: string[]): Promise<void> {
    if (!NativeModule) return;
    await NativeModule.updateBiasingHints(hints);
  },

  async showOverlayCard(payload: OverlayCardPayload): Promise<void> {
    if (!NativeModule) return;
    await NativeModule.showOverlayCard(JSON.stringify(payload));
  },

  async dismissOverlayCard(): Promise<void> {
    if (!NativeModule) return;
    await NativeModule.dismissOverlayCard();
  },

  async consumePendingCaptures(): Promise<HeadlessCaptureItem[]> {
    if (!NativeModule) return [];
    try {
      const raw = await NativeModule.consumePendingCaptures();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  async showRejectionNotification(message: string): Promise<void> {
    if (!NativeModule) return;
    await NativeModule.showRejectionNotification(message);
  },

  async canScheduleExactAlarms(): Promise<boolean> {
    if (!NativeModule || typeof NativeModule.canScheduleExactAlarms !== "function") {
      return false;
    }
    return NativeModule.canScheduleExactAlarms();
  },

  async openExactAlarmSettings(): Promise<void> {
    if (!NativeModule || typeof NativeModule.openExactAlarmSettings !== "function") {
      return;
    }
    await NativeModule.openExactAlarmSettings();
  },

  async scheduleTaskReminders(
    taskId: string,
    reminders: NativeReminderPayload[]
  ): Promise<boolean> {
    if (!NativeModule || typeof NativeModule.scheduleTaskReminders !== "function") {
      return false;
    }
    await NativeModule.scheduleTaskReminders(taskId, JSON.stringify(reminders));
    return true;
  },

  async cancelTaskReminders(taskId: string): Promise<void> {
    if (!NativeModule || typeof NativeModule.cancelTaskReminders !== "function") {
      return;
    }
    await NativeModule.cancelTaskReminders(taskId);
  },

  async cancelAllTaskReminders(): Promise<void> {
    if (!NativeModule || typeof NativeModule.cancelAllTaskReminders !== "function") {
      return;
    }
    await NativeModule.cancelAllTaskReminders();
  },

  async scheduleTestReminder(opts: {
    title: string;
    body: string;
    delaySeconds: number;
    doneLabel: string;
    snooze15Label: string;
    snooze1hLabel: string;
    dueTitle: string;
  }): Promise<boolean> {
    if (!NativeModule || typeof NativeModule.scheduleTestReminder !== "function") {
      return false;
    }
    await NativeModule.scheduleTestReminder(
      opts.title,
      opts.body,
      opts.delaySeconds,
      opts.doneLabel,
      opts.snooze15Label,
      opts.snooze1hLabel,
      opts.dueTitle
    );
    return true;
  },

  async consumePendingNotificationActions(): Promise<PendingNotificationAction[]> {
    if (
      !NativeModule ||
      typeof NativeModule.consumePendingNotificationActions !== "function"
    ) {
      return [];
    }
    try {
      const raw = await NativeModule.consumePendingNotificationActions();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  addListener<K extends keyof BubbleOverlayEvents>(
    eventName: K,
    listener: BubbleOverlayEvents[K]
  ): { remove: () => void } {
    if (!emitter) {
      return { remove: () => {} };
    }
    return emitter.addListener(eventName, listener);
  },
};
