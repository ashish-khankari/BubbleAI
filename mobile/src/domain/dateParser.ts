/**
 * Deterministic date/time utilities with Asia/Kolkata (+05:30) default offset.
 * Used by Local/Mock Mode, Stale Revival defaults, Task Editor quick due input,
 * and UI date formatting.
 */
import { normalizeTranscript } from "./transcriptNormalizer";

const IST_OFFSET_MINUTES = 330; // +05:30

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Formats a Date into an ISO-8601 string with local timezone offset
 * (or +05:30 when timezone === "Asia/Kolkata").
 */
export function formatIsoWithOffset(
  date: Date,
  timezone = "Asia/Kolkata"
): string {
  const offsetMinutes =
    timezone === "Asia/Kolkata"
      ? IST_OFFSET_MINUTES
      : -date.getTimezoneOffset();

  const shifted = new Date(date.getTime() + offsetMinutes * 60_000);
  const year = shifted.getUTCFullYear();
  const month = pad2(shifted.getUTCMonth() + 1);
  const day = pad2(shifted.getUTCDate());
  const hours = pad2(shifted.getUTCHours());
  const minutes = pad2(shifted.getUTCMinutes());
  const seconds = pad2(shifted.getUTCSeconds());

  const sign = offsetMinutes >= 0 ? "+" : "-";
  const absOffset = Math.abs(offsetMinutes);
  const offH = pad2(Math.floor(absOffset / 60));
  const offM = pad2(absOffset % 60);

  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}${sign}${offH}:${offM}`;
}

/**
 * Builds a Date representing a wall-clock date/time in the given timezone
 * (exact for Asia/Kolkata +05:30, or device local offset otherwise).
 */
export function makeWallClockDate(
  year: number,
  monthZeroBased: number,
  day: number,
  hour: number,
  minute: number,
  timezone = "Asia/Kolkata"
): Date {
  if (timezone === "Asia/Kolkata") {
    const utcMs =
      Date.UTC(year, monthZeroBased, day, hour, minute, 0, 0) -
      IST_OFFSET_MINUTES * 60_000;
    return new Date(utcMs);
  }
  return new Date(year, monthZeroBased, day, hour, minute, 0, 0);
}

export function getWallClockParts(
  date: Date,
  timezone = "Asia/Kolkata"
): {
  year: number;
  month: number; // 0-based
  day: number;
  hour: number;
  minute: number;
  dayOfWeek: number; // 0=Sun..6=Sat
} {
  const offsetMinutes =
    timezone === "Asia/Kolkata"
      ? IST_OFFSET_MINUTES
      : -date.getTimezoneOffset();
  const shifted = new Date(date.getTime() + offsetMinutes * 60_000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    dayOfWeek: shifted.getUTCDay(),
  };
}

const WEEKDAY_MAP: Record<string, number> = {
  sunday: 0,
  sun: 0,
  ravivar: 0,
  raviwari: 0,
  monday: 1,
  mon: 1,
  somvar: 1,
  somwari: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  mangalvar: 2,
  mangalwari: 2,
  wednesday: 3,
  wed: 3,
  budhvar: 3,
  budhwari: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  guruvar: 4,
  guruwari: 4,
  friday: 5,
  fri: 5,
  shukravar: 5,
  shukrawari: 5,
  saturday: 6,
  sat: 6,
  shanivar: 6,
  shaniwari: 6,
};

const MONTH_MAP: Record<string, number> = {
  jan: 0,
  january: 0,
  janavari: 0,
  janwari: 0,
  "जनवरी": 0,
  "जानेवारी": 0,

  feb: 1,
  february: 1,
  februari: 1,
  farvari: 1,
  farwari: 1,
  "फ़रवरी": 1,
  "फरवरी": 1,
  "फेब्रुवारी": 1,

  mar: 2,
  march: 2,
  "मार्च": 2,

  apr: 3,
  april: 3,
  "अप्रैल": 3,
  "एप्रिल": 3,

  may: 4,
  mai: 4,
  "मई": 4,
  "मे": 4,

  jun: 5,
  june: 5,
  "जून": 5,

  jul: 6,
  july: 6,
  julai: 6,
  "जुलाई": 6,
  "जुलै": 6,

  aug: 7,
  august: 7,
  agast: 7,
  "अगस्त": 7,
  "ऑगस्ट": 7,

  sep: 8,
  sept: 8,
  september: 8,
  sitambar: 8,
  "सितंबर": 8,
  "सप्टेंबर": 8,

  oct: 9,
  october: 9,
  aktubar: 9,
  "अक्टूबर": 9,
  "ऑक्टोबर": 9,

  nov: 10,
  november: 10,
  navambar: 10,
  "नवंबर": 10,
  "नोव्हेंबर": 10,

  dec: 11,
  december: 11,
  disambar: 11,
  "दिसंबर": 11,
  "डिसेंबर": 11,
};

const LATIN_MONTH_KEYS = Object.keys(MONTH_MAP)
  .filter((k) => /^[a-z]+$/i.test(k))
  .sort((a, b) => b.length - a.length)
  .join("|");

const DEVA_MONTH_KEYS = Object.keys(MONTH_MAP)
  .filter((k) => !/^[a-z]+$/i.test(k))
  .sort((a, b) => b.length - a.length)
  .join("|");

const MONTH_TOKEN_PATTERN = `(?:\\b(?:${LATIN_MONTH_KEYS})\\.?\\b|(?:${DEVA_MONTH_KEYS}))`;

function normalizeDevanagariDigits(text: string): string {
  const map: Record<string, string> = {
    "०": "0", "१": "1", "२": "2", "३": "3", "४": "4",
    "५": "5", "६": "6", "७": "7", "८": "8", "९": "9",
  };
  return text.replace(/[०-९]/g, (d) => map[d] ?? d);
}

function isValidCalendarDate(
  year: number,
  monthZeroBased: number,
  day: number
): boolean {
  if (year < 2020 || year > 2100) return false;
  if (monthZeroBased < 0 || monthZeroBased > 11) return false;
  if (day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, monthZeroBased, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === monthZeroBased &&
    check.getUTCDate() === day
  );
}

function inferYearForMonthDay(
  monthZeroBased: number,
  day: number,
  nowParts: { year: number; month: number; day: number }
): number | null {
  let year = nowParts.year;
  if (
    monthZeroBased < nowParts.month ||
    (monthZeroBased === nowParts.month && day < nowParts.day)
  ) {
    year += 1;
  }
  // Handle Feb 29 rolling to next leap year
  for (let i = 0; i < 8; i++) {
    if (isValidCalendarDate(year + i, monthZeroBased, day)) {
      return year + i;
    }
  }
  return null;
}

function parseExplicitTime(
  rawText: string
): { hour: number; minute: number; matched: string } | null {
  const text = normalizeDevanagariDigits(rawText);
  // Matches: "at 5", "by 5:30 pm", "around 6", "5 p.m.", "5 baje", "8 vajta", "8 बजे", "9 वाजता", "17:30", "9 am"
  const match = text.match(
    /(?:\b(?:at|by|around|before|till|until)\s+)?\b(\d{1,2})(?::(\d{2}))?(?:\s*(a\.?m\.?|p\.?m\.?|baje|vajta|o'clock|बजे|वाजता))?(?=\s|$|[,;.!?])/i
  );
  if (!match) return null;

  const rawHour = Number(match[1]);
  const minute = match[2] ? Number(match[2]) : 0;
  const suffix = (match[3] || "").toLowerCase().replace(/\./g, "");

  // Require either a time preposition ("at/by/around/before/till/until "), ":MM", or an explicit time suffix
  const hasTimeCue =
    /\b(?:at|by|around|before|till|until)\s+/i.test(match[0]) ||
    Boolean(match[2]) ||
    Boolean(suffix);
  if (!hasTimeCue) return null;

  if (rawHour < 0 || rawHour > 23 || minute < 0 || minute > 59) return null;

  let hour = rawHour;
  const lower = text.toLowerCase();
  if (suffix === "pm" && hour < 12) {
    hour += 12;
  } else if (suffix === "am" && hour === 12) {
    hour = 0;
  } else if (
    !suffix ||
    suffix === "baje" ||
    suffix === "vajta" ||
    suffix === "o'clock" ||
    suffix === "बजे" ||
    suffix === "वाजता"
  ) {
    const isMorning = /\b(morning|subah|sakali|savere)\b|सुबह|सकाळी/i.test(lower);
    const isEveningOrNight =
      /\b(evening|night|tonight|shaam|sham|raat|ratri|sandhyakali|afternoon|dopahar|dupari)\b|शाम|संध्याकाळी|रात|दोपहर|दुपारी/i.test(
        lower
      );
    if (isEveningOrNight && hour >= 1 && hour <= 11) {
      hour += 12;
    } else if (!isMorning && hour >= 1 && hour <= 7) {
      // "tomorrow at 5" -> 5 PM (17:00) by default in Indian everyday speech
      hour += 12;
    }
  }

  return { hour, minute, matched: match[0] };
}

function resolveHourForCalendarDate(
  remainingText: string,
  explicit: { hour: number; minute: number } | null,
  isToday: boolean,
  nowParts: { hour: number }
): { hour: number; minute: number; strippedText: string } {
  if (explicit) {
    return {
      hour: explicit.hour,
      minute: explicit.minute,
      strippedText: remainingText,
    };
  }

  const lower = remainingText.toLowerCase();
  if (/\b(morning|subah|sakali|savere)\b|सुबह|सकाळी/i.test(lower)) {
    return {
      hour: 9,
      minute: 0,
      strippedText: remainingText.replace(
        /\b(?:in\s+the\s+)?(morning|subah|sakali|savere)\b|सुबह|सकाळी/gi,
        ""
      ),
    };
  }
  if (/\b(afternoon|dopahar|dupari)\b|दोपहर|दुपारी/i.test(lower)) {
    return {
      hour: 14,
      minute: 0,
      strippedText: remainingText.replace(
        /\b(?:in\s+the\s+)?(afternoon|dopahar|dupari)\b|दोपहर|दुपारी/gi,
        ""
      ),
    };
  }
  if (/\b(evening|shaam|sham|sandhyakali)\b|शाम|संध्याकाळी/i.test(lower)) {
    return {
      hour: 18,
      minute: 0,
      strippedText: remainingText.replace(
        /\b(?:in\s+the\s+)?(evening|shaam|sham|sandhyakali)\b|शाम|संध्याकाळी/gi,
        ""
      ),
    };
  }
  if (/\b(night|tonight|raat|ratri)\b|रात|रात्री/i.test(lower)) {
    return {
      hour: 20,
      minute: 0,
      strippedText: remainingText.replace(
        /\b(?:at\s+)?(night|tonight|raat|ratri)\b|रात|रात्री/gi,
        ""
      ),
    };
  }

  if (isToday) {
    const defaultTodayHour =
      nowParts.hour < 18 ? 18 : nowParts.hour < 20 ? 20 : 23;
    return { hour: defaultTodayHour, minute: 0, strippedText: remainingText };
  }

  return { hour: 9, minute: 0, strippedText: remainingText };
}

function finalizeCalendarDateMatch(
  year: number,
  monthZeroBased: number,
  day: number,
  workingWithoutDate: string,
  nowParts: { year: number; month: number; day: number; hour: number },
  timezone: string
): { dueIso: string; cleanedText: string } {
  const explicit = parseExplicitTime(workingWithoutDate);
  let remaining = workingWithoutDate;
  if (explicit) {
    remaining = remaining.replace(explicit.matched, "");
  }
  const isToday =
    year === nowParts.year &&
    monthZeroBased === nowParts.month &&
    day === nowParts.day;
  const { hour, minute, strippedText } = resolveHourForCalendarDate(
    remaining,
    explicit,
    isToday,
    nowParts
  );
  const target = makeWallClockDate(
    year,
    monthZeroBased,
    day,
    hour,
    minute,
    timezone
  );
  return {
    dueIso: formatIsoWithOffset(target, timezone),
    cleanedText: normalizeSpaces(strippedText),
  };
}

function normalizeYear(rawYear: string): number {
  const n = Number(rawYear);
  if (rawYear.length === 2) return 2000 + n;
  return n;
}

/**
 * Extracts a due ISO-8601 timestamp from English / Hindi / Marathi / mixed text,
 * returning both the ISO string (or null) and the cleaned remaining text.
 */
export function parseNaturalDueDate(
  rawInput: string,
  now: Date = new Date(),
  timezone = "Asia/Kolkata"
): { dueIso: string | null; cleanedText: string } {
  const input = normalizeDevanagariDigits(normalizeTranscript(rawInput));
  let working = input;
  const lower = input.toLowerCase();
  const parts = getWallClockParts(now, timezone);

  // 0A. Explicit ISO calendar date: "2057-01-27", "on 2027-07-27"
  const isoDateMatch = working.match(
    /(?:\b(?:on|for|by|before|due|till|until)\s+)?\b(20\d{2}|2100)-(\d{1,2})-(\d{1,2})\b/i
  );
  if (isoDateMatch) {
    const year = Number(isoDateMatch[1]);
    const month = Number(isoDateMatch[2]) - 1;
    const day = Number(isoDateMatch[3]);
    if (isValidCalendarDate(year, month, day)) {
      const withoutDate = working.replace(isoDateMatch[0], " ");
      return finalizeCalendarDateMatch(year, month, day, withoutDate, parts, timezone);
    }
  }

  // 0B. Explicit Day + Month (+ optional Year):
  // "on 27 Jan 2057", "27th January 2027", "27th of July 2027", "5 dec at 6 pm", "27 जनवरी 2027 को"
  const dayMonthRegex = new RegExp(
    `(?:\\b(?:on|for|by|before|due|till|until)\\s+)?(?:\\bthe\\s+)?\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?(${MONTH_TOKEN_PATTERN})(?:[,\\s]+(20\\d{2}|2100))?(?:\\s*(?:ko|को|ला))?`,
    "i"
  );
  const dayMonthMatch = working.match(dayMonthRegex);
  if (dayMonthMatch) {
    const day = Number(dayMonthMatch[1]);
    const monthKey = dayMonthMatch[2].toLowerCase().replace(/\.$/, "");
    const month = MONTH_MAP[monthKey];
    const explicitYear = dayMonthMatch[3] ? Number(dayMonthMatch[3]) : null;
    const afterIdx = (dayMonthMatch.index ?? 0) + dayMonthMatch[0].length;
    const afterText = working.slice(afterIdx).toLowerCase();
    const looksLikeModalMay =
      monthKey === "may" && !explicitYear && /^\s+(be|have|not|need)\b/.test(afterText);
    if (month !== undefined && !looksLikeModalMay) {
      const year = explicitYear ?? inferYearForMonthDay(month, day, parts);
      if (year !== null && isValidCalendarDate(year, month, day)) {
        const withoutDate = working.replace(dayMonthMatch[0], " ");
        return finalizeCalendarDateMatch(year, month, day, withoutDate, parts, timezone);
      }
    }
  }

  // 0C. Explicit Month + Day (+ optional Year):
  // "on Jan 27 2057", "July 27th, 2027", "December 25", "Jan 27"
  const monthDayRegex = new RegExp(
    `(?:\\b(?:on|for|by|before|due|till|until)\\s+)?(${MONTH_TOKEN_PATTERN})\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?(?:(?:,\\s*|\\s+)(20\\d{2}|2100))?(?:\\s*(?:ko|को|ला))?\\b`,
    "i"
  );
  const monthDayMatch = working.match(monthDayRegex);
  if (monthDayMatch) {
    const monthKey = monthDayMatch[1].toLowerCase().replace(/\.$/, "");
    const day = Number(monthDayMatch[2]);
    const explicitYear = monthDayMatch[3] ? Number(monthDayMatch[3]) : null;
    const month = MONTH_MAP[monthKey];

    // Guard against modal verb "may" (e.g. "I may buy 2 apples") unless clearly a date
    const matchIndex = monthDayMatch.index ?? 0;
    const prefixBefore = working.slice(0, matchIndex).toLowerCase();
    const looksLikeModalMay =
      monthKey === "may" &&
      !explicitYear &&
      !/\b(on|for|by|before|due|till|until)\b/i.test(monthDayMatch[0]) &&
      !/(st|nd|rd|th)\b/i.test(monthDayMatch[0]) &&
      /\b(i|we|you|he|she|they|it|that|this)\s+$/.test(prefixBefore);

    if (month !== undefined && !looksLikeModalMay) {
      const year = explicitYear ?? inferYearForMonthDay(month, day, parts);
      if (year !== null && isValidCalendarDate(year, month, day)) {
        const withoutDate = working.replace(monthDayMatch[0], " ");
        return finalizeCalendarDateMatch(year, month, day, withoutDate, parts, timezone);
      }
    }
  }

  // 0D. Numeric calendar date: "27/01/2057", "27-07-2027", "27.07.27" (DMY default; auto-handles MM/DD/YYYY when second > 12)
  const numericDateMatch = working.match(
    /(?:\b(?:on|for|by|before|due|till|until)\s+)?\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2}|\d{4})\b/i
  );
  if (numericDateMatch) {
    const first = Number(numericDateMatch[1]);
    const second = Number(numericDateMatch[2]);
    const year = normalizeYear(numericDateMatch[3]);
    let day = first;
    let month = second - 1;
    if (first <= 12 && second > 12) {
      // Unambiguously MM/DD/YYYY (e.g., 01/27/2057)
      month = first - 1;
      day = second;
    }
    if (isValidCalendarDate(year, month, day)) {
      const withoutDate = working.replace(numericDateMatch[0], " ");
      return finalizeCalendarDateMatch(year, month, day, withoutDate, parts, timezone);
    }
  }

  // 1. "in N hours" / "in N minutes" / "in N days" / "in N weeks" / Hindi & Marathi equivalents
  const inHours = lower.match(/\b(?:in|after)\s+(\d{1,2})\s*(hours?|hrs?)\b|\b(\d{1,2})\s*(ghante|taas)\s*(?:mein|me|madhe|baad|nantar)\b/i);
  if (inHours) {
    const hrs = Number(inHours[1] ?? inHours[3]);
    const target = new Date(now.getTime() + hrs * 60 * 60 * 1000);
    working = working.replace(
      /\b(?:(?:in|after)\s+\d{1,2}\s*(?:hours?|hrs?)|\d{1,2}\s*(?:ghante|taas)\s*(?:mein|me|baad|madhe|nantar)?)\b/gi,
      ""
    );
    return {
      dueIso: formatIsoWithOffset(target, timezone),
      cleanedText: normalizeSpaces(working),
    };
  }

  const hindiHours = input.match(/(एक|दो|तीन|चार|\d{1,2})\s*(घंटे|घंटों|तास)\s*(में|बाद|नंतर|मध्ये)/);
  if (hindiHours) {
    const wordToNum: Record<string, number> = { "एक": 1, "दो": 2, "तीन": 3, "चार": 4 };
    const hrs = wordToNum[hindiHours[1]] ?? Number(hindiHours[1]);
    const target = new Date(now.getTime() + hrs * 60 * 60 * 1000);
    return {
      dueIso: formatIsoWithOffset(target, timezone),
      cleanedText: normalizeSpaces(working.replace(hindiHours[0], "")),
    };
  }

  const inMins = working.match(
    /\b(?:in|after)\s+(\d{1,3})\s*(minutes?|mins?)\b|\b(\d{1,3})\s*(minit|minutes?)\s*(?:mein|me|madhe|baad|nantar)\b|(\d{1,3})\s*(?:मिनट|मिनिटे|मिनिटांत)\s*(?:में|बाद|नंतर|मध्ये)?/i
  );
  if (inMins) {
    const mins = Number(inMins[1] ?? inMins[3] ?? inMins[5]);
    const target = new Date(now.getTime() + mins * 60 * 1000);
    return {
      dueIso: formatIsoWithOffset(target, timezone),
      cleanedText: normalizeSpaces(working.replace(inMins[0], "")),
    };
  }

  const inDays = working.match(
    /\b(?:in|after)\s+(\d{1,3})\s*days?\b|\b(\d{1,3})\s*(?:din|divas)\s*(?:mein|me|baad|nantar|madhe)\b|(\d{1,3})\s*(?:दिन|दिवस)\s*(?:में|बाद|नंतर|मध्ये)/i
  );
  if (inDays) {
    const days = Number(inDays[1] ?? inDays[2] ?? inDays[3]);
    if (days >= 1 && days <= 3650) {
      const withoutDate = working.replace(inDays[0], " ");
      const base = new Date(Date.UTC(parts.year, parts.month, parts.day + days));
      return finalizeCalendarDateMatch(
        base.getUTCFullYear(),
        base.getUTCMonth(),
        base.getUTCDate(),
        withoutDate,
        parts,
        timezone
      );
    }
  }

  const inWeeks = working.match(
    /\b(?:in|after)\s+(\d{1,2})\s*weeks?\b|\b(\d{1,2})\s*(?:hafte|aathavde)\s*(?:mein|me|baad|nantar)\b/i
  );
  if (inWeeks) {
    const weeks = Number(inWeeks[1] ?? inWeeks[2]);
    if (weeks >= 1 && weeks <= 260) {
      const withoutDate = working.replace(inWeeks[0], " ");
      const base = new Date(Date.UTC(parts.year, parts.month, parts.day + weeks * 7));
      return finalizeCalendarDateMatch(
        base.getUTCFullYear(),
        base.getUTCMonth(),
        base.getUTCDate(),
        withoutDate,
        parts,
        timezone
      );
    }
  }

  const nextWeekMatch = working.match(
    /(?:\b(?:on|for|by|in)\s+)?\b(next\s+week|agle\s+hafte|pudhchya\s+aathavdyat)\b|अगले\s+हफ्ते|पुढच्या\s+आठवड्यात/i
  );
  if (nextWeekMatch) {
    const withoutDate = working.replace(nextWeekMatch[0], " ");
    const base = new Date(Date.UTC(parts.year, parts.month, parts.day + 7));
    return finalizeCalendarDateMatch(
      base.getUTCFullYear(),
      base.getUTCMonth(),
      base.getUTCDate(),
      withoutDate,
      parts,
      timezone
    );
  }

  const nextMonthMatch = working.match(
    /(?:\b(?:on|for|by|in)\s+)?\b(next\s+month|agle\s+mahine|pudhchya\s+mahinyat)\b|अगले\s+महीने|पुढच्या\s+महिन्यात/i
  );
  if (nextMonthMatch) {
    const withoutDate = working.replace(nextMonthMatch[0], " ");
    const base = new Date(Date.UTC(parts.year, parts.month + 1, 1));
    return finalizeCalendarDateMatch(
      base.getUTCFullYear(),
      base.getUTCMonth(),
      base.getUTCDate(),
      withoutDate,
      parts,
      timezone
    );
  }

  const inMonths = working.match(
    /\b(?:in|after)\s+(\d{1,2})\s*months?\b|\b(\d{1,2})\s*(?:mahine|mahinyat)\s*(?:mein|me|baad|nantar)\b/i
  );
  if (inMonths) {
    const months = Number(inMonths[1] ?? inMonths[2]);
    if (months >= 1 && months <= 120) {
      const withoutDate = working.replace(inMonths[0], " ");
      const base = new Date(Date.UTC(parts.year, parts.month + months, parts.day));
      return finalizeCalendarDateMatch(
        base.getUTCFullYear(),
        base.getUTCMonth(),
        base.getUTCDate(),
        withoutDate,
        parts,
        timezone
      );
    }
  }

  const inYears = working.match(
    /\b(?:in|after)\s+(\d{1,2})\s*years?\b|\b(next\s+year|agle\s+saal|pudhchya\s+varshi)\b|अगले\s+साल/i
  );
  if (inYears) {
    const yrs = inYears[1] ? Number(inYears[1]) : 1;
    if (yrs >= 1 && yrs <= 70) {
      const withoutDate = working.replace(inYears[0], " ");
      const targetYear = parts.year + yrs;
      const targetMonth = inYears[1] ? parts.month : 0;
      const targetDay = inYears[1] ? parts.day : 1;
      const base = new Date(Date.UTC(targetYear, targetMonth, targetDay));
      return finalizeCalendarDateMatch(
        base.getUTCFullYear(),
        base.getUTCMonth(),
        base.getUTCDate(),
        withoutDate,
        parts,
        timezone
      );
    }
  }

  // "this weekend" / "next weekend" / "weekend" -> Saturday 10:00 AM (unless explicit time given)
  const weekendMatch = working.match(
    /(?:\b(?:on|for|by|over)\s+)?\b(next\s+weekend|this\s+weekend|weekend)\b/i
  );
  if (weekendMatch) {
    const isNextWeekend = /^next\s+weekend$/i.test(weekendMatch[1].trim());
    let daysToSat = (6 - parts.dayOfWeek + 7) % 7;
    if (daysToSat === 0 && parts.hour >= 18) daysToSat = 7;
    if (isNextWeekend) daysToSat += 7;
    const withoutDate = working.replace(weekendMatch[0], " ");
    const explicit = parseExplicitTime(withoutDate);
    const cleaned = explicit ? withoutDate.replace(explicit.matched, "") : withoutDate;
    const target = makeWallClockDate(
      parts.year,
      parts.month,
      parts.day + daysToSat,
      explicit ? explicit.hour : 10,
      explicit ? explicit.minute : 0,
      timezone
    );
    return {
      dueIso: formatIsoWithOffset(target, timezone),
      cleanedText: normalizeSpaces(cleaned),
    };
  }

  // "end of week" / "end of the week" -> upcoming Friday 18:00
  const endOfWeekMatch = working.match(
    /(?:\b(?:by|at|on|for)\s+)?\b(end\s+of\s+(?:the\s+)?week|eow)\b/i
  );
  if (endOfWeekMatch) {
    let daysToFri = (5 - parts.dayOfWeek + 7) % 7;
    if (daysToFri === 0 && parts.hour >= 18) daysToFri = 7;
    const withoutDate = working.replace(endOfWeekMatch[0], " ");
    const explicit = parseExplicitTime(withoutDate);
    const cleaned = explicit ? withoutDate.replace(explicit.matched, "") : withoutDate;
    const target = makeWallClockDate(
      parts.year,
      parts.month,
      parts.day + daysToFri,
      explicit ? explicit.hour : 18,
      explicit ? explicit.minute : 0,
      timezone
    );
    return {
      dueIso: formatIsoWithOffset(target, timezone),
      cleanedText: normalizeSpaces(cleaned),
    };
  }

  // "end of day" / "EOD" / "after work" / "after lunch" / "before bed" / "this afternoon" / "this morning"
  const todayShortcutMatch = working.match(
    /(?:\b(?:by|at|for)\s+)?\b(end\s+of\s+(?:the\s+)?day|eod|after\s+work|after\s+lunch|before\s+bed|this\s+afternoon|this\s+morning)\b/i
  );
  if (todayShortcutMatch) {
    const phrase = todayShortcutMatch[1].toLowerCase().replace(/\s+/g, " ");
    const defaultTime: [number, number] =
      phrase === "this morning"
        ? [9, 0]
        : phrase === "after lunch" || phrase === "this afternoon"
        ? [14, 0]
        : phrase === "after work"
        ? [18, 30]
        : phrase === "before bed"
        ? [22, 0]
        : [18, 0]; // EOD / end of day
    const withoutDate = working.replace(todayShortcutMatch[0], " ");
    const explicit = parseExplicitTime(withoutDate);
    const cleaned = explicit ? withoutDate.replace(explicit.matched, "") : withoutDate;
    const h = explicit ? explicit.hour : defaultTime[0];
    const m = explicit ? explicit.minute : defaultTime[1];
    let target = makeWallClockDate(parts.year, parts.month, parts.day, h, m, timezone);
    if (target.getTime() <= now.getTime() && phrase !== "this morning") {
      target = makeWallClockDate(parts.year, parts.month, parts.day + 1, h, m, timezone);
    }
    return {
      dueIso: formatIsoWithOffset(target, timezone),
      cleanedText: normalizeSpaces(cleaned),
    };
  }

  // 2. "end of the month" / "month end" / Hindi & Marathi equivalents
  if (
    /\b(end\s+of\s+(the\s+)?month|month\s+end|mahine\s+ke\s+end|mahinyachya\s+shevti)\b|महिन्याच्या\s+शेवटी|महीने\s+के\s+अंत/i.test(
      lower
    )
  ) {
    const lastDay = new Date(Date.UTC(parts.year, parts.month + 1, 0)).getUTCDate();
    const withoutDate = working.replace(
      /\b(by\s+|at\s+|on\s+|for\s+)?(end\s+of\s+(the\s+)?month|month\s+end|mahine\s+ke\s+end|mahinyachya\s+shevti)\b|महिन्याच्या\s+शेवटी|महीने\s+के\s+अंत/gi,
      ""
    );
    const explicit = parseExplicitTime(withoutDate);
    const target = makeWallClockDate(
      parts.year,
      parts.month,
      lastDay,
      explicit ? explicit.hour : 18,
      explicit ? explicit.minute : 0,
      timezone
    );
    const cleaned = explicit ? withoutDate.replace(explicit.matched, "") : withoutDate;
    return {
      dueIso: formatIsoWithOffset(target, timezone),
      cleanedText: normalizeSpaces(cleaned),
    };
  }

  // 2B. Ordinal day of month without month ("on the 27th", "on 27th", "27 tarikh", "27 तारीख", "27 तारखेला")
  const ordinalDayMatch = working.match(
    /(?:\b(?:on|for|by|before|due)\s+(?:the\s+)?)(\d{1,2})(?:st|nd|rd|th)\b|\b(\d{1,2})\s*(?:tarikh|tareekh|tarkhela|तारीख|तारखेला)(?:\s*(?:ko|को|ला))?/i
  );
  if (ordinalDayMatch) {
    const day = Number(ordinalDayMatch[1] ?? ordinalDayMatch[2]);
    if (day >= 1 && day <= 31) {
      let monthOffset = day >= parts.day ? 0 : 1;
      for (let i = 0; i < 4; i++) {
        const probe = new Date(Date.UTC(parts.year, parts.month + monthOffset + i, 1));
        const candYear = probe.getUTCFullYear();
        const candMonth = probe.getUTCMonth();
        if (isValidCalendarDate(candYear, candMonth, day)) {
          const withoutDate = working.replace(ordinalDayMatch[0], " ");
          return finalizeCalendarDateMatch(
            candYear,
            candMonth,
            day,
            withoutDate,
            parts,
            timezone
          );
        }
      }
    }
  }

  // 3. "next Monday" .. "next Sunday" or Devanagari सोमवार / सोमवारी / मंगळवारी / ...
  const weekdayMatch = working.match(
    /(?:\b(?:on|for|by)\s+)?\b(next\s+|this\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|somvar|somwari|mangalvar|mangalwari|budhvar|budhwari|guruvar|guruwari|shukravar|shukrawari|shanivar|shaniwari|ravivar|raviwari)\b/i
  );
  const devaWeekdayMatch = input.match(
    /(रविवारी|रविवार|सोमवारी|सोमवार|मंगळवारी|मंगळवार|मंगलवार|बुधवारी|बुधवार|गुरुवारी|गुरुवार|शुक्रवारी|शुक्रवार|शनिवारी|शनिवार)/
  );
  if (weekdayMatch || devaWeekdayMatch) {
    const devaMap: Record<string, number> = {
      "रविवार": 0, "रविवारी": 0, "सोमवार": 1, "सोमवारी": 1,
      "मंगलवार": 2, "मंगळवार": 2, "मंगळवारी": 2,
      "बुधवार": 3, "बुधवारी": 3, "गुरुवार": 4, "गुरुवारी": 4,
      "शुक्रवार": 5, "शुक्रवारी": 5, "शनिवार": 6, "शनिवारी": 6,
    };
    const targetDow = weekdayMatch
      ? WEEKDAY_MAP[weekdayMatch[2].toLowerCase()]
      : devaMap[devaWeekdayMatch![1]];
    let delta = (targetDow - parts.dayOfWeek + 7) % 7;
    if (delta === 0) delta = 7;
    let withoutDate = working;
    if (weekdayMatch) withoutDate = withoutDate.replace(weekdayMatch[0], " ");
    if (devaWeekdayMatch) withoutDate = withoutDate.replace(devaWeekdayMatch[0], " ");
    const explicit = parseExplicitTime(withoutDate);
    const hour = explicit
      ? explicit.hour
      : /\b(morning|subah|sakali)\b|सुबह|सकाळी/i.test(lower)
      ? 9
      : /\b(evening|shaam|sandhyakali)\b|शाम|संध्याकाळी/i.test(lower)
      ? 18
      : 10;
    const target = makeWallClockDate(
      parts.year,
      parts.month,
      parts.day + delta,
      hour,
      explicit ? explicit.minute : 0,
      timezone
    );
    if (explicit) withoutDate = withoutDate.replace(explicit.matched, "");
    return {
      dueIso: formatIsoWithOffset(target, timezone),
      cleanedText: normalizeSpaces(withoutDate),
    };
  }

  // 4. Day after tomorrow ("parso" / "parwa" / "day after tomorrow")
  if (/\b(day\s+after\s+tomorrow|parso|parwa)\b|परसों|परवा/i.test(lower)) {
    let withoutDate = working.replace(
      /(?:\b(?:on|for|by)\s+)?\b(day\s+after\s+tomorrow|parso|parwa|subah|shaam|morning|evening|sakali|sandhyakali)\b|परसों|परवा/gi,
      ""
    );
    const explicit = parseExplicitTime(withoutDate);
    const hour = explicit
      ? explicit.hour
      : /\b(morning|subah|sakali)\b|सुबह|सकाळी/i.test(lower)
      ? 9
      : /\b(evening|shaam|sandhyakali)\b|शाम|संध्याकाळी/i.test(lower)
      ? 18
      : 10;
    const target = makeWallClockDate(
      parts.year,
      parts.month,
      parts.day + 2,
      hour,
      explicit ? explicit.minute : 0,
      timezone
    );
    if (explicit) withoutDate = withoutDate.replace(explicit.matched, "");
    return {
      dueIso: formatIsoWithOffset(target, timezone),
      cleanedText: normalizeSpaces(withoutDate),
    };
  }

  // 5. Tomorrow ("tomorrow", "kal", "udya", "कल", "उद्या")
  if (/\b(tomorrow|kal|udya)\b|(?:^|\s)(?:कल|उद्या)(?=\s|$|[,.!?])/i.test(lower)) {
    const explicit = parseExplicitTime(working);
    const hour = explicit
      ? explicit.hour
      : /\b(morning|subah|sakali)\b|सुबह|सकाळी/i.test(lower)
      ? 9
      : /\b(evening|shaam|sham|sandhyakali)\b|शाम|संध्याकाळी/i.test(lower)
      ? 18
      : /\b(night|raat|ratri)\b|रात|रात्री/i.test(lower)
      ? 20
      : 9;
    const target = makeWallClockDate(
      parts.year,
      parts.month,
      parts.day + 1,
      hour,
      explicit ? explicit.minute : 0,
      timezone
    );
    working = working.replace(
      /(?:\b(?:on|for|by)\s+)?\b(tomorrow|kal|udya|morning|evening|night|afternoon|subah|shaam|sham|raat|sakali|sandhyakali|ratri|dupari|dopahar)\b|(?:^|\s)(?:कल|उद्या|सुबह|सकाळी|शाम|संध्याकाळी|रात्री|रात|दुपारी|दोपहर)(?:\s+को)?(?=\s|$|[,.!?])/gi,
      ""
    );
    if (explicit) working = working.replace(explicit.matched, "");
    return {
      dueIso: formatIsoWithOffset(target, timezone),
      cleanedText: normalizeSpaces(working),
    };
  }

  // 6. Tonight / today evening / today ("आज शाम", "आज संध्याकाळी", "आज")
  if (/\b(tonight|aaj\s+raat|aaj\s+ratri)\b|आज\s+रात|आज\s+रात्री/i.test(lower)) {
    const explicit = parseExplicitTime(working);
    const target = makeWallClockDate(
      parts.year,
      parts.month,
      parts.day,
      explicit ? explicit.hour : 20,
      explicit ? explicit.minute : 0,
      timezone
    );
    working = working.replace(
      /(?:\b(?:for|by)\s+)?\b(tonight|aaj\s+raat|aaj\s+ratri)\b|आज\s+रात|आज\s+रात्री/gi,
      ""
    );
    if (explicit) working = working.replace(explicit.matched, "");
    return {
      dueIso: formatIsoWithOffset(target, timezone),
      cleanedText: normalizeSpaces(working),
    };
  }

  if (
    /\b(today\s+evening|this\s+evening|aaj\s+shaam|shaam\s+ko|aaj\s+sandhyakali)\b|आज\s+शाम|आज\s+संध्याकाळी/i.test(
      lower
    )
  ) {
    const explicit = parseExplicitTime(working);
    const target = makeWallClockDate(
      parts.year,
      parts.month,
      parts.day,
      explicit ? explicit.hour : 18,
      explicit ? explicit.minute : 0,
      timezone
    );
    working = working.replace(
      /(?:\b(?:for|by)\s+)?\b(today\s+evening|this\s+evening|aaj\s+shaam|shaam\s+ko|aaj\s+sandhyakali)\b|आज\s+शाम|आज\s+संध्याकाळी/gi,
      ""
    );
    if (explicit) working = working.replace(explicit.matched, "");
    return {
      dueIso: formatIsoWithOffset(target, timezone),
      cleanedText: normalizeSpaces(working),
    };
  }

  if (/\b(today|aaj)\b|(?:^|\s)आज(?=\s|$|[,.!?])/i.test(lower)) {
    const explicit = parseExplicitTime(working);
    const target = makeWallClockDate(
      parts.year,
      parts.month,
      parts.day,
      explicit ? explicit.hour : 18,
      explicit ? explicit.minute : 0,
      timezone
    );
    working = working.replace(/(?:\b(?:for|by|on)\s+)?\b(today|aaj|morning|sakali|subah|dupari|dopahar)\b|(?:^|\s)(?:आज|सुबह|सकाळी|दुपारी|दोपहर)(?=\s|$|[,.!?])/gi, "");
    if (explicit) working = working.replace(explicit.matched, "");
    return {
      dueIso: formatIsoWithOffset(target, timezone),
      cleanedText: normalizeSpaces(working),
    };
  }

  // 7. Standalone explicit time (e.g. "at 5 pm", "5 baje") -> today if upcoming, else tomorrow
  const explicitOnly = parseExplicitTime(working);
  if (explicitOnly) {
    let target = makeWallClockDate(
      parts.year,
      parts.month,
      parts.day,
      explicitOnly.hour,
      explicitOnly.minute,
      timezone
    );
    if (target.getTime() <= now.getTime()) {
      target = makeWallClockDate(
        parts.year,
        parts.month,
        parts.day + 1,
        explicitOnly.hour,
        explicitOnly.minute,
        timezone
      );
    }
    working = working
      .replace(explicitOnly.matched, " ")
      .replace(
        /(?:\b(?:in\s+the\s+)?(?:morning|afternoon|evening|night|subah|shaam|sham|raat|dopahar|sakali|dupari|sandhyakali|ratri)(?:\s+ko)?\b|(?:सुबह|दोपहर|शाम|रात|सकाळी|दुपारी|संध्याकाळी|रात्री)(?:\s*(?:को|ला))?)/gi,
        " "
      );
    return {
      dueIso: formatIsoWithOffset(target, timezone),
      cleanedText: normalizeSpaces(working),
    };
  }

  return { dueIso: null, cleanedText: normalizeSpaces(input) };
}

function normalizeSpaces(s: string): string {
  return s.replace(/\s+/g, " ").replace(/^[\s,.\-:]+|[\s,.\-:]+$/g, "").trim();
}

/**
 * Formats an ISO due timestamp into a concise human-friendly label
 * (e.g. "Today, 6:00 PM", "Tomorrow, 9:00 AM", "25 Dec, 5:00 PM", "27 Jan 2057, 9:00 AM").
 * Supports English ("en"), Hindi ("hi"), and Marathi ("mr") labels.
 */
export function formatDueLabel(
  dueIso: string | null,
  now: Date = new Date(),
  timezone = "Asia/Kolkata",
  uiLocale: "en" | "hi" | "mr" = "en"
): string {
  if (!dueIso) {
    return uiLocale === "hi"
      ? "कोई समय नहीं"
      : uiLocale === "mr"
      ? "वेळ नाही"
      : "No due date";
  }
  const dueDate = new Date(dueIso);
  if (Number.isNaN(dueDate.getTime())) return "Invalid date";

  const nowParts = getWallClockParts(now, timezone);
  const dueParts = getWallClockParts(dueDate, timezone);

  const hour12 = dueParts.hour % 12 === 0 ? 12 : dueParts.hour % 12;
  const ampm = dueParts.hour >= 12 ? "PM" : "AM";
  const timeStr = `${hour12}:${pad2(dueParts.minute)} ${ampm}`;

  const todayKey = Date.UTC(nowParts.year, nowParts.month, nowParts.day);
  const dueKey = Date.UTC(dueParts.year, dueParts.month, dueParts.day);
  const dayDiff = Math.round((dueKey - todayKey) / (24 * 60 * 60 * 1000));

  if (dayDiff === 0) {
    const word = uiLocale === "en" ? "Today" : "आज";
    return `${word}, ${timeStr}`;
  }
  if (dayDiff === 1) {
    const word = uiLocale === "hi" ? "कल" : uiLocale === "mr" ? "उद्या" : "Tomorrow";
    return `${word}, ${timeStr}`;
  }
  if (dayDiff === -1) {
    const word = uiLocale === "hi" ? "बीता कल" : uiLocale === "mr" ? "काल" : "Yesterday";
    return `${word}, ${timeStr}`;
  }

  const monthsByLocale: Record<"en" | "hi" | "mr", string[]> = {
    en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    hi: ["जन", "फ़र", "मार्च", "अप्रैल", "मई", "जून", "जुला", "अग", "सित", "अक्टू", "नव", "दिस"],
    mr: ["जाने", "फेब्रु", "मार्च", "एप्रिल", "मे", "जून", "जुलै", "ऑग", "सप्टें", "ऑक्टो", "नोव्हें", "डिसें"],
  };
  const months = monthsByLocale[uiLocale] ?? monthsByLocale.en;
  const yearPart = dueParts.year !== nowParts.year ? ` ${dueParts.year}` : "";
  return `${dueParts.day} ${months[dueParts.month]}${yearPart}, ${timeStr}`;
}

/**
 * Formats a concise live countdown when a task is due within 24 hours (or null if further away / past).
 */
export function formatCountdownLabel(
  dueIso: string | null,
  now: Date = new Date(),
  uiLocale: "en" | "hi" | "mr" = "en"
): string | null {
  if (!dueIso) return null;
  const diffMs = Date.parse(dueIso) - now.getTime();
  if (Number.isNaN(diffMs) || diffMs < 0 || diffMs > 24 * 60 * 60 * 1000) {
    return null;
  }
  const totalMin = Math.ceil(diffMs / 60_000);
  if (totalMin <= 1) {
    return uiLocale === "hi" ? "अभी" : uiLocale === "mr" ? "आत्ताच" : "Due now";
  }
  if (totalMin < 60) {
    return uiLocale === "hi"
      ? `${totalMin} मि में`
      : uiLocale === "mr"
      ? `${totalMin} मि मध्ये`
      : `In ${totalMin}m`;
  }
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (uiLocale === "hi") return mins > 0 ? `${hrs} घं ${mins} मि में` : `${hrs} घं में`;
  if (uiLocale === "mr") return mins > 0 ? `${hrs} ता ${mins} मि मध्ये` : `${hrs} तासांत`;
  return mins > 0 ? `In ${hrs}h ${mins}m` : `In ${hrs}h`;
}
