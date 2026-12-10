/**
 * Dynamic Expo configuration for Bubble AI (Android-only MVP).
 *
 * SECURITY:
 * - The Gemini API key is NEVER placed in Expo config or EXPO_PUBLIC_* env vars.
 * - Only the backend proxy URL (`EXPO_PUBLIC_BACKEND_URL`) is injected;
 *   when unset, the app runs cleanly in offline/local mock mode.
 *
 * Uses CommonJS (.js) so `eas-cli`, Expo SDK 52, and EAS Cloud Prebuild
 * always load it reliably across Node versions without TS transpiler issues.
 */
module.exports = ({ config }) => ({
  ...config,
  name: "Bubble AI",
  slug: "bubble-ai",
  owner: "ashishkhankari",
  version: "0.1.1",
  orientation: "portrait",
  icon: "./assets/icon.png",
  scheme: "bubbleai",
  userInterfaceStyle: "dark",
  newArchEnabled: false, // Stable compatibility for custom Kotlin overlay service + expo-speech-recognition
  platforms: ["android"],
  splash: {
    image: "./assets/splash-icon.png",
    resizeMode: "contain",
    backgroundColor: "#0D0D0E",
  },
  android: {
    package: "com.bubbleai.app",
    versionCode: 3,
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon.png",
      monochromeImage: "./assets/monochrome-icon.png",
      backgroundColor: "#0D0D0E",
    },
    // Permissions are also reinforced by plugins/withBubbleOverlay.js
    permissions: [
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
      "android.permission.VIBRATE",
      "android.permission.INTERNET",
      "android.permission.ACCESS_NETWORK_STATE",
    ],
  },
  plugins: [
    "expo-router",
    [
      "expo-font",
      {
        fonts: ["./assets/fonts/ionicons.ttf"],
      },
    ],
    [
      "expo-build-properties",
      {
        android: {
          minSdkVersion: 29, // Android 10 minimum per spec
          compileSdkVersion: 36,
          targetSdkVersion: 36,
          buildToolsVersion: "36.0.0",
        },
      },
    ],
    [
      "expo-notifications",
      {
        color: "#FF6440",
        defaultChannel: "task-reminders",
      },
    ],
    [
      "expo-speech-recognition",
      {
        microphonePermission:
          "Bubble AI needs microphone access to convert your voice into tasks using Android on-device speech recognition. Audio is never uploaded or stored.",
        androidSpeechServicePackages: [
          "com.google.android.googlequicksearchbox",
          "com.google.android.as",
        ],
      },
    ],
    "./plugins/withBubbleOverlay",
  ],
  extra: {
    eas: {
      projectId: "acfcc56a-8da6-4f9d-8b00-5720f50ca5e6",
    },
    backendUrl: process.env.EXPO_PUBLIC_BACKEND_URL ?? "",
    router: {
      origin: false,
    },
  },
});
