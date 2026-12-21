/**
 * Cleans up raw speech-to-text output before it is parsed into a task.
 *
 * Android's recognizer often returns numbers and times as words
 * ("twenty seventh of january twenty fifty seven", "half past five",
 * "saade paanch baje"), and makes a few common slips ("create e task",
 * "to morrow"). The rule-based parser works on digits, so this module
 * converts those spoken forms into a canonical shape:
 *
 *   "twenty seventh of january twenty fifty seven" -> "27th of january 2057"
 *   "at five thirty pm"                            -> "at 5:30 pm"
 *   "half past five" / "quarter to six"            -> "5:30" / "5:45"
 *   "saade paanch baje" / "साढ़े पांच बजे"           -> "5:30 baje" / "5:30 बजे"
 *
 * Numbers are only converted in date/time context so titles like
 * "pick one book" are left untouched. The function is idempotent.
 */

const UNITS: Record<string, number> = {
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19,
};

const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

const ORDINAL_UNITS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6,
  seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12,
  thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16,
  seventeenth: 17, eighteenth: 18, nineteenth: 19,
};

const ORDINAL_TENS: Record<string, number> = {
  twentieth: 20, thirtieth: 30,
};

const MONTH_WORDS = new Set([
  "jan", "january", "feb", "february", "mar", "march", "apr", "april",
  "may", "jun", "june", "jul", "july", "aug", "august", "sep", "sept",
  "september", "oct", "october", "nov", "november", "dec", "december",
]);

const PREV_CONTEXT = new Set([
  "at", "by", "around", "in", "after", "on", "till", "until", "before",
  "within", "from", "the",
]);

const NEXT_CONTEXT = new Set([
  "am", "pm", "a.m.", "p.m.", "a.m", "p.m", "o'clock", "oclock", "baje",
  "vajta", "hours", "hour", "hrs", "hr", "minutes", "minute", "mins", "min",
  "days", "day", "weeks", "week", "months", "month", "years", "year",
  "ghante", "ghanta", "din", "divas", "taas", "tarikh", "tareekh",
]);

function ordinalSuffix(n: number): string {
  if (n % 100 >= 11 && n % 100 <= 13) return "th";
  switch (n % 10) {
    case 1: return "st";
    case 2: return "nd";
    case 3: return "rd";
    default: return "th";
  }
}

interface NumberParse {
  value: number;
  length: number; // tokens consumed
  ordinal: boolean;
  startsWithTensOrTeen: boolean;
}

/** Parses a 0-99 number (cardinal or ordinal) starting at token index i. */
function parseSmallNumber(tokens: string[], i: number): NumberParse | null {
  const w = tokens[i];
  if (w === undefined) return null;

  if (w in ORDINAL_UNITS) {
    return { value: ORDINAL_UNITS[w], length: 1, ordinal: true, startsWithTensOrTeen: ORDINAL_UNITS[w] >= 10 };
  }
  if (w in ORDINAL_TENS) {
    return { value: ORDINAL_TENS[w], length: 1, ordinal: true, startsWithTensOrTeen: true };
  }
  if (w in TENS) {
    const tens = TENS[w];
    const next = tokens[i + 1];
    if (next !== undefined) {
      if (next in UNITS && UNITS[next] >= 1 && UNITS[next] <= 9) {
        return { value: tens + UNITS[next], length: 2, ordinal: false, startsWithTensOrTeen: true };
      }
      if (next in ORDINAL_UNITS && ORDINAL_UNITS[next] <= 9) {
        return { value: tens + ORDINAL_UNITS[next], length: 2, ordinal: true, startsWithTensOrTeen: true };
      }
    }
    return { value: tens, length: 1, ordinal: false, startsWithTensOrTeen: true };
  }
  if (w in UNITS) {
    return { value: UNITS[w], length: 1, ordinal: false, startsWithTensOrTeen: UNITS[w] >= 10 };
  }
  return null;
}

/**
 * Parses a spoken year: "twenty fifty seven" -> 2057, "twenty twenty seven" -> 2027,
 * "two thousand twenty seven" / "two thousand and twenty seven" -> 2027.
 */
function parseSpokenYear(tokens: string[], i: number): { value: number; length: number } | null {
  if (tokens[i] === "twenty") {
    const rest = parseSmallNumber(tokens, i + 1);
    if (rest && !rest.ordinal && rest.startsWithTensOrTeen && rest.value >= 10) {
      return { value: 2000 + rest.value, length: 1 + rest.length };
    }
  }
  if (tokens[i] === "two" && tokens[i + 1] === "thousand") {
    let j = i + 2;
    if (tokens[j] === "and") j += 1;
    const rest = parseSmallNumber(tokens, j);
    if (rest && !rest.ordinal) {
      return { value: 2000 + rest.value, length: j - i + rest.length };
    }
    return { value: 2000, length: 2 };
  }
  return null;
}

function stripPunct(word: string): string {
  return word.toLowerCase().replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}'.]+$/gu, "").replace(/\.$/, (m) => m);
}

/**
 * Converts English number words to digits where they clearly refer to dates, times, or durations.
 */
function convertEnglishNumberWords(text: string): string {
  // Split hyphenated compound numbers ("twenty-seventh" -> "twenty seventh", "fifty-seven" -> "fifty seven")
  const expanded = text.replace(
    /\b(twenty|thirty|forty|fourty|fifty|sixty|seventy|eighty|ninety)-(one|two|three|four|five|six|seven|eight|nine|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)\b/gi,
    "$1 $2"
  );
  const rawTokens = expanded.split(/\s+/).filter(Boolean);
  const tokens = rawTokens.map((t) => stripPunct(t).replace(/[,!?;]+$/, ""));
  const out: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const prev = out.length > 0 ? stripPunct(out[out.length - 1]) : "";
    const prev2 = out.length > 1 ? stripPunct(out[out.length - 2]) : "";

    // Spoken year after a month / day-month ("january twenty fifty seven", "27th of july two thousand twenty seven")
    const year = parseSpokenYear(tokens, i);
    if (year) {
      const prevIsMonthOrDay =
        MONTH_WORDS.has(prev) || /^\d{1,2}(st|nd|rd|th)?$/.test(prev) || prev === "year";
      if (prevIsMonthOrDay || year.length >= 3) {
        out.push(String(year.value));
        i += year.length - 1;
        continue;
      }
    }

    // Digit hour + word minutes ("at 5 thirty pm" -> "at 5:30 pm")
    if (/^\d{1,2}$/.test(tokens[i])) {
      const hourVal = Number(tokens[i]);
      if (hourVal >= 1 && hourVal <= 12) {
        const minutes = parseSmallNumber(tokens, i + 1);
        if (minutes && !minutes.ordinal && minutes.value >= 10 && minutes.value <= 59) {
          const afterMinutes = tokens[i + 1 + minutes.length] ?? "";
          const isTimeContext =
            prev === "at" ||
            prev === "by" ||
            prev === "around" ||
            prev === "before" ||
            /^(am|pm|a\.m\.?|p\.m\.?|baje|o'?clock)$/.test(afterMinutes);
          if (isTimeContext) {
            out.push(`${hourVal}:${String(minutes.value).padStart(2, "0")}`);
            i += minutes.length;
            continue;
          }
        }
      }
    }

    const num = parseSmallNumber(tokens, i);
    if (!num) {
      out.push(rawTokens[i]);
      continue;
    }

    const after = tokens[i + num.length] ?? "";
    const afterNext = tokens[i + num.length + 1] ?? "";

    // Ordinals: only in date context ("twenty seventh of january", "january twenty seventh", "on the fifth")
    if (num.ordinal) {
      const dateContext =
        MONTH_WORDS.has(after) ||
        (after === "of" && MONTH_WORDS.has(afterNext)) ||
        MONTH_WORDS.has(prev) ||
        prev === "the" ||
        prev === "on";
      if (dateContext && num.value >= 1 && num.value <= 31) {
        out.push(`${num.value}${ordinalSuffix(num.value)}`);
        i += num.length - 1;
        continue;
      }
      out.push(rawTokens[i]);
      continue;
    }

    // Clock time "five thirty pm" / "at seven fifteen" -> "5:30 pm"
    if (num.value >= 1 && num.value <= 12) {
      const minutes = parseSmallNumber(tokens, i + num.length);
      if (minutes && !minutes.ordinal && minutes.value >= 10 && minutes.value <= 59) {
        const afterMinutes = tokens[i + num.length + minutes.length] ?? "";
        const isTimeContext =
          prev === "at" ||
          prev === "by" ||
          prev === "around" ||
          prev === "before" ||
          /^(am|pm|a\.m\.?|p\.m\.?|baje|o'?clock)$/.test(afterMinutes);
        if (isTimeContext) {
          out.push(`${num.value}:${String(minutes.value).padStart(2, "0")}`);
          i += num.length + minutes.length - 1;
          continue;
        }
      }
      // "five oh five pm" -> 5:05
      if (tokens[i + num.length] === "oh") {
        const m = parseSmallNumber(tokens, i + num.length + 1);
        if (m && !m.ordinal && m.value >= 1 && m.value <= 9) {
          out.push(`${num.value}:0${m.value}`);
          i += num.length + 1 + m.length - 1;
          continue;
        }
      }
    }

    // Clock phrase context: "half past five", "quarter past five", "quarter to six"
    const isClockPhraseNumber =
      (prev === "past" && (prev2 === "half" || prev2 === "quarter")) ||
      (prev === "to" && prev2 === "quarter");

    // Cardinal in date/time/duration context
    const inContext =
      isClockPhraseNumber ||
      PREV_CONTEXT.has(prev) ||
      MONTH_WORDS.has(prev) ||
      NEXT_CONTEXT.has(after) ||
      /^(?:vajta|baje|बजे|वाजता)$/.test(after) ||
      MONTH_WORDS.has(after) ||
      (after === "of" && MONTH_WORDS.has(afterNext));
    if (inContext && num.value !== 0) {
      out.push(String(num.value));
      i += num.length - 1;
      continue;
    }

    out.push(rawTokens[i]);
  }

  return out.join(" ");
}

/** "half past 5" -> "5:30", "quarter past 5" -> "5:15", "quarter to 6" -> "5:45", noon/midnight, "in half an hour". */
function convertClockPhrases(text: string): string {
  return text
    .replace(/\bhalf\s+past\s+(\d{1,2})\b/gi, (_m, h) => `${Number(h)}:30`)
    .replace(/\b(?:a\s+)?quarter\s+past\s+(\d{1,2})\b/gi, (_m, h) => `${Number(h)}:15`)
    .replace(/\b(?:a\s+)?quarter\s+to\s+(\d{1,2})\b/gi, (_m, h) => {
      const hour = Number(h) === 1 ? 12 : Number(h) - 1;
      return `${hour}:45`;
    })
    .replace(/\b(?:in|after)\s+half\s+an?\s+hour\b/gi, "in 30 minutes")
    .replace(/\b(aadhe|adhe)\s+ghante\s+(mein|me|baad)\b|आधे\s+घंटे\s+(में|बाद)|अर्ध्या\s+तासात/gi, "in 30 minutes")
    .replace(/\b(in|after)\s+an?\s+(hour|hr|minute|min|day|week|month|year)\b/gi, "$1 1 $2")
    .replace(/\b(?:at\s+)?(?:12\s+)?(noon|midday)\b/gi, "at 12:00 pm")
    .replace(/\b(?:at\s+)?midnight\b/gi, "at 11:59 pm");
}

// Hinglish / Marathi romanized + Devanagari number words that appear before time/duration/date units
const INDIC_NUMBERS: Record<string, number> = {
  ek: 1, do: 2, don: 2, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5,
  panch: 5, pach: 5, chhe: 6, chah: 6, cheh: 6, saha: 6, saat: 7, sat: 7,
  aath: 8, ath: 8, nau: 9, nav: 9, nauu: 9, das: 10, daha: 10, gyarah: 11, gyara: 11,
  akra: 11, barah: 12, bara: 12, baara: 12, pandrah: 15, pandhra: 15,
  bees: 20, vees: 20, pacchees: 25, panchees: 25, panchvis: 25,
  sattais: 27, sattavis: 27, tees: 30, tis: 30,
  "एक": 1, "दो": 2, "दोन": 2, "तीन": 3, "चार": 4, "पांच": 5, "पाँच": 5,
  "पाच": 5, "छह": 6, "छः": 6, "सहा": 6, "सात": 7, "आठ": 8, "नौ": 9,
  "नऊ": 9, "दस": 10, "दहा": 10, "ग्यारह": 11, "अकरा": 11, "बारह": 12, "बारा": 12,
  "पंद्रह": 15, "पंधरा": 15, "बीस": 20, "वीस": 20, "पच्चीस": 25, "पंचवीस": 25,
  "सत्ताईस": 27, "सत्तावीस": 27, "तीस": 30,
};

const INDIC_NUM_PATTERN = Object.keys(INDIC_NUMBERS)
  .sort((a, b) => b.length - a.length)
  .join("|");

const INDIC_UNIT_PATTERN =
  "baje|vajta|ghante|ghanta|ghanton|taas|din|divas|minute|minit|tarikh|tareekh|बजे|वाजता|घंटे|घंटा|तास|दिन|दिवस|मिनट|मिनिटे|मिनिटांत|तारीख|तारखेला|जनवरी|जानेवारी|फरवरी|फेब्रुवारी|मार्च|अप्रैल|एप्रिल|मई|मे|जून|जुलाई|जुलै|अगस्त|ऑगस्ट|सितंबर|सप्टेंबर|अक्टूबर|ऑक्टोबर|नवंबर|नोव्हेंबर|दिसंबर|डिसेंबर";

function convertIndicNumberWords(text: string): string {
  let out = text;

  // Fractional hours: saade/sadhe X -> X:30, sava/savva X -> X:15, paune/pavne X -> (X-1):45
  const fraction = new RegExp(
    `(^|[\\s,])(saade|sade|sadhe|saadhe|साढ़े|साडे|सव्वा|sava|savva|paune|pavne|pone|पौने|पावणे)\\s+(\\d{1,2}|${INDIC_NUM_PATTERN})(?=\\s*(?:${INDIC_UNIT_PATTERN}|$|[\\s,]))`,
    "gi"
  );
  out = out.replace(fraction, (_m, lead: string, word: string, numRaw: string) => {
    const n = /^\d+$/.test(numRaw) ? Number(numRaw) : INDIC_NUMBERS[numRaw.toLowerCase()] ?? INDIC_NUMBERS[numRaw];
    if (!n) return _m;
    const w = word.toLowerCase();
    if (/^(saade|sade|sadhe|saadhe|साढ़े|साडे)$/.test(w)) return `${lead}${n}:30`;
    if (/^(sava|savva|सव्वा)$/.test(w)) return `${lead}${n}:15`;
    const hour = n === 1 ? 12 : n - 1;
    return `${lead}${hour}:45`;
  });

  // dhai (2:30), derh (1:30)
  out = out
    .replace(/(^|[\s,])(dhai|dhaai|अढ़ाई|ढाई|अडीच)(?=\s*(?:baje|vajta|बजे|वाजता))/gi, "$12:30")
    .replace(/(^|[\s,])(derh|dedh|डेढ़|दीड)(?=\s*(?:baje|vajta|बजे|वाजता))/gi, "$11:30");

  // Plain number words before a time/duration unit: "paanch baje" -> "5 baje", "do ghante mein" -> "2 ghante mein"
  const plain = new RegExp(
    `(^|[\\s,])(${INDIC_NUM_PATTERN})(?=\\s*(?:${INDIC_UNIT_PATTERN}))`,
    "gi"
  );
  out = out.replace(plain, (m, lead: string, word: string) => {
    const n = INDIC_NUMBERS[word.toLowerCase()] ?? INDIC_NUMBERS[word];
    return n ? `${lead}${n}` : m;
  });

  return out;
}

/** Fixes frequent recognizer slips that confuse intent/title parsing. */
function fixCommonSlips(text: string): string {
  return text
    .replace(/\bcreate\s+(?:e|at|it|eight|the|uh)\s+(task|tusk|tasks)\b/gi, "create a task")
    .replace(/\b(add|set|make)\s+(?:e|at|eight|uh)\s+(task|tusk|reminder)\b/gi, "$1 a $2")
    .replace(/\btusk\b/gi, "task")
    .replace(/\b(?:to\s+morrow|tomorow|tommorow|tommorrow|tomorro)\b/gi, "tomorrow")
    .replace(/\bto\s+night\b/gi, "tonight")
    .replace(/\bremind\s+me\s+too\b/gi, "remind me to")
    .replace(/\b(\d{1,2})\s*(?:p\s*m|p\.\s*m\.?)(?=\s|$|[,.!?])/gi, "$1 pm")
    .replace(/\b(\d{1,2})\s*(?:a\s*m|a\.\s*m\.?)(?=\s|$|[,.!?])/gi, "$1 am")
    // "27 th january" -> "27th january"
    .replace(/\b(\d{1,2})\s+(st|nd|rd|th)\b/gi, "$1$2");
}

// Canonicalize time expressions only. Keep the speaker's script for task titles.
function normalizeIndicTime(input: string): string {
  const text = input.normalize("NFC")
    .replace(/[०-९]/g, d => String(d.charCodeAt(0) - 0x966))
    .replace(/।/g, ".")
    .replace(/\b(?:udya[ah]|udyaach)\b/gi, "udya")
    .replace(/\b(?:sakaali|sakalli|sakalee)\b/gi, "sakali")
    .replace(/\b(?:sandhyakaali|sandhyakalee|sandhyakalli)\b/gi, "sandhyakali")
    .replace(/\b(?:vaajta|vazta|wajta|wazta|vajata|vaajata|vajtaach)\b|वाजतां|वाजता(?:च)?(?=\s|$|[.,!?])/gi, "vajta")
    .replace(/\b(?:bajey|bje|bajein)\b/gi, "baje")
    .replace(/(^|\s)(?:सवा|savvaa)(?=\s)/gi, "$1sava")
    .replace(/(^|\s)(?:साडे|साढे|साढ़े|saadey)(?=\s)/gi, "$1sade")
    .replace(/(^|\s)(?:पावणे|paavne|paavane)(?=\s)/gi, "$1pavne")
    .replace(/(^|\s)(\d{1,2}(?::\d\d)?)ला(?=\s|$|[.,!?])/g, "$1$2 vajta");
  return text;
}

export function normalizeTranscript(raw: string): string {
  if (!raw) return raw;
  let text = normalizeIndicTime(raw).replace(/\s+/g, " ").trim();
  text = fixCommonSlips(text);
  text = convertIndicNumberWords(text);
  text = convertEnglishNumberWords(text);
  text = convertClockPhrases(text);
  text = fixCommonSlips(text);
  return text.replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------------------
// Recognizer alternative ranking & biasing vocabulary
// ---------------------------------------------------------------------------

const DATE_CUE =
  /\b(today|tonight|tomorrow|kal|parso|udya|morning|evening|night|noon|week|month|year|monday|tuesday|wednesday|thursday|friday|saturday|sunday|jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?|am|pm|baje|vajta|\d{1,2}(:\d{2})?)\b|बजे|वाजता|कल|उद्या/i;

const TASK_VERB =
  /\b(call|buy|pay|book|send|email|check|pick|schedule|submit|clean|fix|wash|order|renew|visit|finish|update|prepare|meet|remind|create|add|mark|move|reschedule|delete|remove|cancel|done|complete|lana|karna|jaana|bhejna)\b/i;

export interface RecognitionAlternative {
  transcript: string;
  confidence?: number; // 0..1, or -1/undefined when unavailable
}

/**
 * Picks the most task-like alternative from the recognizer's N-best list.
 * The recognizer's own ranking and confidence dominate; date/time and
 * task-verb cues only break near-ties (e.g. "27th January" vs "20 7th January").
 */
export function pickBestAlternative(alternatives: RecognitionAlternative[]): string {
  const cleaned = alternatives
    .map((a) => ({ ...a, transcript: (a.transcript ?? "").trim() }))
    .filter((a) => a.transcript.length > 0);
  if (cleaned.length === 0) return "";
  if (cleaned.length === 1) return cleaned[0].transcript;

  let best = cleaned[0];
  let bestScore = -Infinity;
  cleaned.forEach((alt, index) => {
    const conf = typeof alt.confidence === "number" && alt.confidence >= 0 ? alt.confidence : null;
    const normalized = normalizeTranscript(alt.transcript);
    const words = normalized.split(/\s+/).length;
    let score = conf !== null ? conf : 0.5 - index * 0.1;
    score -= index * 0.04; // trust recognizer order
    if (DATE_CUE.test(normalized)) score += 0.08;
    if (TASK_VERB.test(normalized) || /करना|करायच|पाठव|भेज|आठवण|दिलाना|फोन|कॉल|घेऊन|जाना|जायच/.test(normalized)) score += 0.05;
    if (words < 2) score -= 0.15;
    if (words > 40) score -= 0.1;
    if (score > bestScore) {
      bestScore = score;
      best = alt;
    }
  });
  return best.transcript;
}

/** Static vocabulary that nudges the recognizer toward task/date phrasing. */
export const TASK_BIASING_PHRASES: string[] = [
  "create a task", "remind me to", "add a task", "set a reminder",
  "mark as done", "mark it done", "reschedule", "move to tomorrow", "delete task",
  "tomorrow morning", "tomorrow evening", "tonight", "day after tomorrow",
  "next week", "next month", "end of the month", "this weekend",
  "next Monday", "next Friday", "in two hours", "at 5 pm", "half past",
  "January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December",
  "kal subah", "kal shaam", "parso", "baje", "yaad dilana",
  "udya sakali", "vajta", "ho gaya", "shift kar do",
  "आठवण करून दे", "उद्या सकाळी", "परवा", "संध्याकाळी", "वाजता", "पूर्ण झाले",
  "याद दिलाना", "कल सुबह", "कल शाम", "बजे", "हो गया",
];

/** Builds the biasing list: static phrases + the user's open task titles (for update/delete commands). */
export function buildBiasingPhrases(openTaskTitles: string[], max = 60): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (s: string) => {
    const t = s.trim();
    if (!t || t.length > 60) return;
    const key = t.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(t);
  };
  openTaskTitles.slice(0, 25).forEach(push);
  TASK_BIASING_PHRASES.forEach(push);
  return out.slice(0, max);
}
