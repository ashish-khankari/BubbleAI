// Printed paper, navy ink and vermilion. Keep status colours readable on paper.
export const COLORS = {
  bg:"#FDFAF1", bgSubtle:"#FAF4E7", surface:"#FFFDF8",
  surfaceElevated:"#F6ECD9", surfaceHigh:"#E9DECA", surfaceTinted:"#FCF2DF",
  border:"#16254226", borderStrong:"#16254244", specular:"#16254224",
  textPrimary:"#15233E", textSecondary:"#40485B", textMuted:"#596073",
  accent:"#15233E", accentPressed:"#263955", accentSoft:"#F7ECD9",
  accentContainer:"#F7ECD9", accentText:"#B13815", onAccent:"#FFFAEE", onAccentMuted:"#F7EBD3",
  danger:"#B2291C", dangerSoft:"#FFE4D7", warning:"#975319", warningSoft:"#FFEDD2",
  warningContainer:"#F8E4CC", success:"#167267", successSoft:"#DCF1E8",
  successContainer:"#E1F3EC", info:"#205F84", infoSoft:"#E4F0F5", infoContainer:"#E0F0F4",
};

export const NIGHT: typeof COLORS = {
  bg:"#101D35", bgSubtle:"#15233E", surface:"#1B2C48", surfaceElevated:"#253953",
  surfaceHigh:"#364D66", surfaceTinted:"#203450", border:"#FFF2D729", borderStrong:"#FFF2D74D",
  specular:"#FFF2D737", textPrimary:"#FFF3D8", textSecondary:"#E0E6F1", textMuted:"#C2CCDF",
  accent:"#FFF3D8", accentPressed:"#FFE3AD", accentSoft:"#243854", accentContainer:"#243854",
  accentText:"#FFB17C", onAccent:"#14223D", onAccentMuted:"#343D50", danger:"#FF9B86",
  dangerSoft:"#462939", warning:"#FFBD85", warningSoft:"#3E3140", warningContainer:"#422E38",
  success:"#85DFCA", successSoft:"#183C43", successContainer:"#173840",
  info:"#91CEEB", infoSoft:"#1D394D", infoContainer:"#1D344E",
};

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
