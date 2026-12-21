import type { TaskCategory, TaskRecurrence } from "../types";
import {
  formatIsoWithOffset,
  getWallClockParts,
  makeWallClockDate,
} from "./dateParser";

export const ALL_TASK_CATEGORIES: TaskCategory[] = [
  "personal",
  "work",
  "errands",
  "calls",
  "health",
  "bills",
];

export const ALL_TASK_RECURRENCES: TaskRecurrence[] = [
  "none",
  "daily",
  "weekdays",
  "weekly",
  "monthly",
];

export interface CategoryMeta {
  label: string;
  color: string;
  tint: string;
}

export const CATEGORY_META: Record<TaskCategory, CategoryMeta> = {
  personal: {
    label: "Personal",
    color: "#E8D7C7",
    tint: "rgba(180, 169, 158, 0.14)",
  },
  work: {
    label: "Work",
    color: "#9BCBFF",
    tint: "rgba(96, 165, 250, 0.14)",
  },
  errands: {
    label: "Errands",
    color: "#FFCE89",
    tint: "rgba(251, 191, 36, 0.14)",
  },
  calls: {
    label: "Calls",
    color: "#38BDF8",
    tint: "rgba(56, 189, 248, 0.14)",
  },
  health: {
    label: "Health",
    color: "#75E8CB",
    tint: "rgba(52, 211, 153, 0.14)",
  },
  bills: {
    label: "Bills",
    color: "#FB923C",
    tint: "rgba(251, 146, 60, 0.15)",
  },
};

export const RECURRENCE_LABELS: Record<TaskRecurrence, string> = {
  none: "One-time",
  daily: "Daily",
  weekdays: "Weekdays",
  weekly: "Weekly",
  monthly: "Monthly",
};

const categories = {
  mr: {personal:"वैयक्तिक",work:"काम",errands:"बाहेरची कामे",calls:"फोन",health:"आरोग्य",bills:"बिले"},
  hi: {personal:"निजी",work:"काम",errands:"बाहर के काम",calls:"फ़ोन",health:"सेहत",bills:"बिल"},
};

const repeats = {
  mr: {none:"एकदाच",daily:"दररोज",weekdays:"सोम ते शुक्र",weekly:"दर आठवड्याला",monthly:"दर महिन्याला"},
  hi: {none:"एक बार",daily:"हर दिन",weekdays:"सोम से शुक्र",weekly:"हर हफ़्ते",monthly:"हर महीने"},
  en: RECURRENCE_LABELS,
};

export function categoryLabel(category:TaskCategory, locale:"en"|"mr"|"hi") {
  return locale === "en" ? CATEGORY_META[category]?.label ?? "" : categories[locale][category] ?? "";
}

export function recurrenceLabel(recurrence:TaskRecurrence, locale:"en"|"mr"|"hi") {
  return repeats[locale][recurrence] ?? "";
}

function daysInMonth(year: number, monthZeroBased: number): number {
  return new Date(Date.UTC(year, monthZeroBased + 1, 0)).getUTCDate();
}

/**
 * Computes the next scheduled ISO timestamp for a recurring task when it is completed.
 * Guarantees the returned occurrence is strictly in the future relative to `now`
 * (so completing an overdue recurring task rolls forward cleanly to the next cycle).
 */
export function computeNextRecurrenceDue(
  dueIso: string | null,
  recurrence: TaskRecurrence,
  timezone = "Asia/Kolkata",
  now: Date = new Date()
): string | null {
  if (recurrence === "none") return null;

  const parsedDue = dueIso ? new Date(dueIso) : null;
  const hasValidDue = Boolean(parsedDue && !Number.isNaN(parsedDue.getTime()));

  const baseParts = hasValidDue
    ? getWallClockParts(parsedDue as Date, timezone)
    : { ...getWallClockParts(now, timezone), hour: 9, minute: 0 };

  const anchorDay = baseParts.day;
  const hour = baseParts.hour;
  const minute = baseParts.minute;
  const nowMs = now.getTime();

  let candidate: Date;

  if (recurrence === "monthly") {
    let monthOffset = 1;
    do {
      const totalMonths = baseParts.year * 12 + baseParts.month + monthOffset;
      const targetYear = Math.floor(totalMonths / 12);
      const targetMonth = totalMonths % 12;
      const clampedDay = Math.min(anchorDay, daysInMonth(targetYear, targetMonth));
      candidate = makeWallClockDate(
        targetYear,
        targetMonth,
        clampedDay,
        hour,
        minute,
        timezone
      );
      monthOffset += 1;
    } while (candidate.getTime() <= nowMs && monthOffset < 120);
    return formatIsoWithOffset(candidate, timezone);
  }

  let dayCursor = makeWallClockDate(
    baseParts.year,
    baseParts.month,
    baseParts.day,
    hour,
    minute,
    timezone
  );
  let guard = 0;

  while (guard < 400) {
    guard += 1;
    const parts = getWallClockParts(dayCursor, timezone);
    const stepDays = recurrence === "weekly" ? 7 : 1;
    dayCursor = makeWallClockDate(
      parts.year,
      parts.month,
      parts.day + stepDays,
      hour,
      minute,
      timezone
    );

    if (recurrence === "weekdays") {
      const dow = getWallClockParts(dayCursor, timezone).dayOfWeek;
      if (dow === 0 || dow === 6) continue;
    }

    if (dayCursor.getTime() > nowMs) {
      return formatIsoWithOffset(dayCursor, timezone);
    }
  }

  return formatIsoWithOffset(dayCursor, timezone);
}

/**
 * Extracts recurrence intent from English, Hinglish, Hindi, or Marathi voice text
 * while preserving time-of-day / weekday cues for the date parser.
 */
export function detectRecurrence(text: string): {
  recurrence: TaskRecurrence;
  cleanedText: string;
} {
  let cleaned = text;

  // 1. Weekdays (Mon–Fri)
  const weekdayPattern =
    /\b(?:every\s+weekday|on\s+weekdays|weekdays\s+only|weekdays|mon(?:day)?\s*(?:to|-|through)\s*fri(?:day)?)\b|हर\s+वर्किंग\s+डे|प्रत्येक\s+आठवड्याच्या\s+दिवशी/gi;
  if (weekdayPattern.test(cleaned)) {
    cleaned = cleaned.replace(weekdayPattern, " ").replace(/\s+/g, " ").trim();
    return { recurrence: "weekdays", cleanedText: cleaned };
  }

  // 2. Monthly
  const monthlyPattern =
    /\b(?:every\s+month|each\s+month|once\s+a\s+month|monthly|har\s+mahine|dar\s+mahinyala)\b|हर\s+महीने|दर\s+महिन्याला|मासिक/gi;
  if (monthlyPattern.test(cleaned)) {
    cleaned = cleaned.replace(monthlyPattern, " ").replace(/\s+/g, " ").trim();
    return { recurrence: "monthly", cleanedText: cleaned };
  }

  // 3. Weekly (preserve specific weekday name if "every Monday" -> "Monday")
  const everyNamedWeekdayPattern =
    /\b(?:every|each|har|dar)\s+(sunday|sun|monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thur|thurs|friday|fri|saturday|sat|somvar|mangalvar|budhvar|guruvar|shukravar|shanivar|ravivar)\b/gi;
  if (everyNamedWeekdayPattern.test(cleaned)) {
    cleaned = cleaned
      .replace(everyNamedWeekdayPattern, "$1")
      .replace(/\s+/g, " ")
      .trim();
    return { recurrence: "weekly", cleanedText: cleaned };
  }

  const weeklyPattern =
    /\b(?:every\s+week|each\s+week|once\s+a\s+week|weekly|har\s+hafte|dar\s+aathavdyala)\b|हर\s+हफ्ते|दर\s+आठवड्याला|साप्ताहिक/gi;
  if (weeklyPattern.test(cleaned)) {
    cleaned = cleaned.replace(weeklyPattern, " ").replace(/\s+/g, " ").trim();
    return { recurrence: "weekly", cleanedText: cleaned };
  }

  // 4. Daily (preserve time-of-day word if "every morning" -> "morning")
  const everyTimeOfDayPattern =
    /\b(?:every|each)\s+(morning|afternoon|evening|night)\b/gi;
  if (everyTimeOfDayPattern.test(cleaned)) {
    cleaned = cleaned
      .replace(everyTimeOfDayPattern, "$1")
      .replace(/\s+/g, " ")
      .trim();
    return { recurrence: "daily", cleanedText: cleaned };
  }

  const dailyPattern =
    /\b(?:every\s+day|everyday|each\s+day|daily|har\s+roz|har\s+din|rozana|darroj|roz|roj)\b|हर\s+रोज़?|हर\s+दिन|रोजाना|रोज़|रोज|दररोज/gi;
  if (dailyPattern.test(cleaned)) {
    cleaned = cleaned.replace(dailyPattern, " ").replace(/\s+/g, " ").trim();
    return { recurrence: "daily", cleanedText: cleaned };
  }

  return { recurrence: "none", cleanedText: text };
}

/**
 * Classifies a task into a practical Bubble AI category using multilingual keywords.
 */
export function inferCategory(text: string): TaskCategory {
  if (
    /\b(call|phone|ring|text|message|whatsapp|email|mail|reply|ping|follow\s*up|speak\s+to|talk\s+to)\b|कॉल|फोन|मेसेज|ईमेल/i.test(
      text
    )
  ) {
    return "calls";
  }

  if (
    /\b(bill|bills|pay|payment|rent|emi|tax|taxes|recharge|electricity|internet|wifi|broadband|credit\s+card|insurance|invoice|fee|fees|subscription|netflix|bank|deposit|transfer|renew\s+plan)\b|बिल|किराया|भाडे|भाडं|वीज|बिजली|रिचार्ज|हप्ता/i.test(
      text
    )
  ) {
    return "bills";
  }

  if (
    /\b(gym|swim|swimming|workout|exercise|yoga|run|running|walk|walking|jog|jogging|medicine|medicines|meds|pill|pills|tablet|vitamin|vitamins|doctor|dentist|clinic|hospital|checkup|health|water|meditate|meditation|physio|therapy)\b|दवाई|औषध|औषधे|डॉक्टर|डेंटिस्ट|जिम|व्यायाम|चालायला/i.test(
      text
    )
  ) {
    return "health";
  }

  if (
    /\b(meeting|standup|sync|client|boss|manager|report|deck|slides|presentation|sprint|deploy|release|pull\s+request|code\s+review|interview|project|deadline|submit|office|work|resume|proposal|demo|team)\b|मीटिंग|बैठक|ऑफिस|प्रोजेक्ट|रिपोर्ट/i.test(
      text
    )
  ) {
    return "work";
  }

  if (
    /\b(buy|shop|shopping|groceries|grocery|milk|bread|veggies|vegetables|fruits|pharmacy|market|store|pickup|pick\s+up|drop\s+off|plumber|electrician|mechanic|laundry|tailor|courier|parcel|amazon|order|repair|clean|wash|passport|bank\s+branch|post\s+office)\b|दूध|भाजी|किराणा|मार्केट|दुकान|प्लंबर|इलेक्ट्रिशियन|आणायचे|लाना/i.test(
      text
    )
  ) {
    return "errands";
  }

  return "personal";
}
