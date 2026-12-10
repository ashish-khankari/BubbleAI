const {
  withAndroidManifest,
  withGradleProperties,
  AndroidConfig,
} = require("@expo/config-plugins");

/**
 * Expo Config Plugin: withBubbleOverlay
 *
 * Configures AndroidManifest.xml for Bubble AI's floating voice mic:
 * 1. Declares Android 10+ permissions for overlay, mic, notifications, exact/inexact
 *    restart alarms, and Android 14+ foreground service types (specialUse + microphone).
 * 2. Adds <queries> package visibility entry for Android SpeechRecognizer services.
 * 3. Runs BubbleOverlayService, BubbleActionReceiver, and BubbleBootReceiver in a
 *    dedicated `:overlay` process (`stopWithTask="false"`) so swiping the main UI
 *    task away from Recents does NOT kill the floating mic.
 */

const OVERLAY_PROCESS = ":overlay";

const REQUIRED_PERMISSIONS = [
  "android.permission.SYSTEM_ALERT_WINDOW",
  "android.permission.RECORD_AUDIO",
  "android.permission.POST_NOTIFICATIONS",
  "android.permission.FOREGROUND_SERVICE",
  "android.permission.FOREGROUND_SERVICE_MICROPHONE",
  "android.permission.FOREGROUND_SERVICE_SPECIAL_USE",
  "android.permission.RECEIVE_BOOT_COMPLETED",
  "android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS",
  "android.permission.SCHEDULE_EXACT_ALARM",
  "android.permission.WAKE_LOCK",
];

function ensureUsesPermission(manifest, permissionName) {
  if (!manifest["uses-permission"]) {
    manifest["uses-permission"] = [];
  }
  const exists = manifest["uses-permission"].some(
    (entry) => entry.$ && entry.$["android:name"] === permissionName
  );
  if (!exists) {
    manifest["uses-permission"].push({
      $: { "android:name": permissionName },
    });
  }
}

function ensureSpeechRecognizerQuery(manifest) {
  if (!manifest.queries) {
    manifest.queries = [{}];
  }
  const queriesNode = manifest.queries[0];
  if (!queriesNode.intent) {
    queriesNode.intent = [];
  }
  const hasSpeechAction = queriesNode.intent.some((intent) =>
    (intent.action || []).some(
      (a) => a.$ && a.$["android:name"] === "android.speech.RecognitionService"
    )
  );
  if (!hasSpeechAction) {
    queriesNode.intent.push({
      action: [
        {
          $: { "android:name": "android.speech.RecognitionService" },
        },
      ],
    });
  }
}

function upsertByName(list, name, value) {
  const idx = list.findIndex((item) => item.$ && item.$["android:name"] === name);
  if (idx >= 0) {
    list[idx] = value;
  } else {
    list.push(value);
  }
}

function ensureOverlayComponents(mainApplication) {
  if (!mainApplication.service) {
    mainApplication.service = [];
  }
  if (!mainApplication.receiver) {
    mainApplication.receiver = [];
  }

  // 1. Dedicated :overlay foreground service hosting the floating mic + SpeechRecognizer
  const serviceName = "com.bubbleai.overlay.BubbleOverlayService";
  upsertByName(mainApplication.service, serviceName, {
    $: {
      "android:name": serviceName,
      "android:process": OVERLAY_PROCESS,
      "android:enabled": "true",
      "android:exported": "false",
      "android:stopWithTask": "false",
      "android:foregroundServiceType": "specialUse|microphone",
    },
    property: [
      {
        $: {
          "android:name": "android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE",
          "android:value":
            "Persistent floating voice button over other apps allowing users to capture and update to-dos without leaving their active app.",
        },
      },
    ],
  });

  // 2. Notification & watchdog restart receiver in :overlay
  const actionReceiverName = "com.bubbleai.overlay.BubbleActionReceiver";
  upsertByName(mainApplication.receiver, actionReceiverName, {
    $: {
      "android:name": actionReceiverName,
      "android:process": OVERLAY_PROCESS,
      "android:enabled": "true",
      "android:exported": "false",
    },
  });

  // 2b. Exact-alarm task reminder receiver in :overlay (works reliably even when main app is closed)
  const reminderReceiverName = "com.bubbleai.overlay.TaskReminderReceiver";
  upsertByName(mainApplication.receiver, reminderReceiverName, {
    $: {
      "android:name": reminderReceiverName,
      "android:process": OVERLAY_PROCESS,
      "android:enabled": "true",
      "android:exported": "false",
    },
  });

  // 3. Boot, package-update & clock-change receiver in :overlay
  const bootReceiverName = "com.bubbleai.overlay.BubbleBootReceiver";
  upsertByName(mainApplication.receiver, bootReceiverName, {
    $: {
      "android:name": bootReceiverName,
      "android:process": OVERLAY_PROCESS,
      "android:enabled": "true",
      "android:exported": "false",
    },
    "intent-filter": [
      {
        action: [
          { $: { "android:name": "android.intent.action.BOOT_COMPLETED" } },
          { $: { "android:name": "android.intent.action.QUICKBOOT_POWERON" } },
          { $: { "android:name": "android.intent.action.MY_PACKAGE_REPLACED" } },
          { $: { "android:name": "android.intent.action.TIME_SET" } },
          { $: { "android:name": "android.intent.action.TIMEZONE_CHANGED" } },
          {
            $: {
              "android:name":
                "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED",
            },
          },
        ],
      },
    ],
  });
}

const withBubbleOverlay = (config) => {
  config = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;

    for (const perm of REQUIRED_PERMISSIONS) {
      ensureUsesPermission(manifest, perm);
    }

    ensureSpeechRecognizerQuery(manifest);

    const mainApplication = AndroidConfig.Manifest.getMainApplicationOrThrow(
      modConfig.modResults
    );
    ensureOverlayComponents(mainApplication);

    return modConfig;
  });

  // Suppress AGP warning when compiling against Android 16 (API 36) on Expo SDK 52
  config = withGradleProperties(config, (modConfig) => {
    const key = "android.suppressUnsupportedCompileSdk";
    const existing = modConfig.modResults.find(
      (item) => item.type === "property" && item.key === key
    );
    if (existing) {
      existing.value = "36";
    } else {
      modConfig.modResults.push({
        type: "property",
        key,
        value: "36",
      });
    }
    return modConfig;
  });

  return config;
};

module.exports = withBubbleOverlay;
