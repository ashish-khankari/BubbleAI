// Twilight surfaces and high-contrast controls shared across the app.
export const COLORS = {
  bg: "#18152F",
  bgSubtle: "#201D38",
  surface: "#272340",
  surfaceElevated: "#35304F",
  surfaceHigh: "#48405F",
  surfaceTinted: "#302845",
  border: "rgba(255,233,211,0.10)",
  borderStrong: "rgba(255,233,211,0.21)",
  specular: "rgba(255,233,211,0.16)",
  textPrimary: "#FFF8EF",
  textSecondary: "#D4CBDE",
  textMuted: "#ABA3C1",
  accent: "#FFEDC3",
  accentPressed: "#FFCD93",
  accentSoft: "rgba(255,198,139,0.17)",
  accentContainer: "#48344A",
  accentText: "#FFD198",
  onAccent: "#18152F",
  onAccentMuted: "rgba(24,19,49,0.76)",
  danger: "#FF899D",
  dangerSoft: "rgba(255,128,150,0.15)",
  warning: "#FFC18D",
  warningSoft: "rgba(255,177,120,0.14)",
  warningContainer: "#322330",
  success: "#74E6CC",
  successSoft: "rgba(107,232,204,0.14)",
  successContainer: "#112F33",
  info: "#90CEFF",
  infoSoft: "rgba(128,190,255,0.16)",
  infoContainer: "#192B46",
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
} as const;

export const RADII = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 24,
  xxl: 28,
  pill: 999,
} as const;

export const MIN_TOUCH_TARGET = 48;

export const REJECT_USER_MESSAGE =
  "Didn't look like a task. Try saying \"Call the electrician tomorrow at 5.\"";

export const OVERLAY_PLAY_REVIEW_EXPLANATION =
  "\"Display over other apps\" lets Bubble keep a small movable mic button on screen so you can add a task while reading messages or browsing. Hide or turn it off anytime from the notification or Settings.";
