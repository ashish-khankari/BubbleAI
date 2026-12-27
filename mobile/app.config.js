/**
 * Dynamic Expo configuration for Bubble AI (Android-only MVP).
 *
 * SECURITY:
 * - The Gemini API key is NEVER placed in Expo config or EXPO_PUBLIC_* env vars.
 * - Only the backend proxy URL (`EXPO_PUBLIC_BACKEND_URL`) is injected;
 *   when unset, voice captures are drafts awaiting AI review.
 *
 * Uses CommonJS (.js) so `eas-cli`, Expo SDK 52, and EAS Cloud Prebuild
 * always load it reliably across Node versions without TS transpiler issues.
 */
module.exports = ({ config }) => ({
  ...config,
  name: "Bubble AI",
  slug: "bubble-ai",
  owner: "ashishkhankari",
  version: "0.2.10",
  orientation: "portrait",
  icon: "./assets/icon.png",
  scheme: "bubbleai",
  userInterfaceStyle: "light",
  backgroundColor: "#FDFAF1",
  androidStatusBar: { backgroundColor: "#FDFAF1", barStyle: "dark-content" },
  androidNavigationBar: { backgroundColor: "#FDFAF1", barStyle: "dark-content" },
  newArchEnabled: false, // Stable compatibility for custom Kotlin overlay service
  platforms: ["android"],
  android: {
    softwareKeyboardLayoutMode: "resize",
    allowBackup: false,
    package: "com.bubbleai.app",
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? "./google-services.json",
    versionCode: 15,
    blockedPermissions: [
      "android.permission.ACCESS_FINE_LOCATION",
      "android.permission.ACTIVITY_RECOGNITION",
      "com.google.android.gms.permission.AD_ID",
      "android.permission.ACCESS_ADSERVICES_AD_ID",
      "android.permission.ACCESS_ADSERVICES_ATTRIBUTION",
    ],
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon.png",
      // Android uses the foreground alpha for themed icons.
      monochromeImage: "./assets/adaptive-icon.png",
      backgroundColor: "#FDFAF1",
    },
    // Permissions are also reinforced by plugins/withBubbleOverlay.js
    permissions: [
      "android.permission.ACCESS_COARSE_LOCATION",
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
    ["expo-splash-screen", {
      image: "./assets/adaptive-icon.png", imageWidth: 200, backgroundColor: "#FDFAF1"
    }],
    "./plugins/withLaunchTheme",
    "./plugins/withPlanFonts",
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
          // Compatible with React Native 0.76 and the libraries shared with Firebase.
          kotlinVersion: "2.0.21",
        },
      },
    ],
    [
      "expo-notifications",
      {
        color: "#E64D1E",
        defaultChannel: "task-reminders",
      },
    ],
    "./plugins/withBubbleOverlay",
    "./plugins/withFirebaseAnalytics",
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
