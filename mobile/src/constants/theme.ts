/**
 * Warm Expressive Bento design tokens (Material 3 Expressive + tactile editorial warmth).
 * Espresso-obsidian canvas, tonal squircle cards (minimal borders), expressive typography,
 * and rich contextual accents (Vermilion Coral, Warm Amber, Sage Emerald, Sky Slate).
 */
export const COLORS = {
  bg: "#0E0D0C",
  bgSubtle: "#141210",
  surface: "#1B1917",
  surfaceElevated: "#262320",
  surfaceHigh: "#302C28",
  surfaceTinted: "#241916",
  border: "rgba(248, 244, 236, 0.08)",
  borderStrong: "rgba(248, 244, 236, 0.14)",
  specular: "rgba(255, 250, 242, 0.12)",

  textPrimary: "#F7F4EE",
  textSecondary: "#ACA59B",
  textMuted: "#746E66",

  accent: "#FF6440",
  accentPressed: "#E65230",
  accentSoft: "rgba(255, 100, 64, 0.16)",
  accentContainer: "#321B15",
  accentText: "#FF9276",
  onAccent: "#180A06",
  onAccentMuted: "rgba(24, 10, 6, 0.68)",

  danger: "#F25C54",
  dangerSoft: "rgba(242, 92, 84, 0.16)",
  warning: "#F2B441",
  warningSoft: "rgba(242, 180, 65, 0.15)",
  warningContainer: "#292112",
  success: "#4CD08E",
  successSoft: "rgba(76, 208, 142, 0.15)",
  successContainer: "#12241B",
  info: "#72AEFF",
  infoSoft: "rgba(114, 174, 255, 0.15)",
  infoContainer: "#141E2B",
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
