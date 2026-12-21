import type {
  LanguageMode,
  OpenTaskRef,
  ParseResponse,
  ParsedTaskItem,
  TaskPriority,
} from "../types";
import {
  formatIsoWithOffset,
  getWallClockParts,
  parseNaturalDueDate,
} from "./dateParser";
import { runOfflineGuardrailCheck } from "./guardrails";
import { detectRecurrence, inferCategory } from "./recurrence";
import { normalizeTranscript } from "./transcriptNormalizer";

/**
 * Simple rule-based local parser used in Mock Mode (when EXPO_PUBLIC_BACKEND_URL is not set).
 * Enables full end-to-end testing of Bubble AI with ZERO API key.
 */

const STOP_WORDS = new Set([
  "the", "a", "an", "to", "for", "of", "on", "at", "in", "by", "my", "me", "it", "is",
  "was", "be", "and", "aur", "le", "liya", "wala", "wali",
  "mark", "set", "move", "push", "change", "reschedule", "shift", "postpone",
  "revive", "delete", "remove", "cancel", "drop", "task", "todo", "reminder",
  "done", "completed", "complete", "finished", "finish", "started", "start",
  "working", "progress", "pending", "reopen", "again", "back", "current", "ongoing", "active",
  "am", "pm", "min", "mins", "minute", "minutes", "hr", "hrs", "hour", "hours",
  "ko", "ka", "ki", "ke", "se", "ho", "gaya", "kar", "do", "karo", "hata", "nikal",
  "zhala", "zala", "kara", "dya", "tomorrow", "today", "tonight", "kal", "udya",
  "next", "evening", "morning", "please", "pls",
]);

const DEVANAGARI_HINTS: Array<[RegExp, string]> = [
  [/डेंटिस्ट/g, "dentist"],
  [/अपॉइंटमेंट/g, "appointment"],
  [/बिजली|वीज/g, "electricity"],
  [/इंटरनेट/g, "internet"],
  [/बिल/g, "bill"],
  [/दूध/g, "milk"],
  [/प्लंबर/g, "plumber"],
  [/जिम/g, "gym"],
  [/पासपोर्ट/g, "passport"],
  [/डॉक्टर/g, "doctor"],
  [/दवाई|औषध|औषधे/g, "medicine"],
  [/किराया|भाडे|भाडं/g, "rent"],
  [/मीटिंग|बैठक/g, "meeting"],
  [/कॉल|फोन/g, "call"],
];

function normalizeForMatching(text: string): string {
  let out = text.toLowerCase();
  for (const [pattern, ascii] of DEVANAGARI_HINTS) {
    out = out.replace(pattern, ` ${ascii} `);
  }
  return out;
}

function tokenize(text: string): string[] {
  return normalizeForMatching(text)
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

export function findMatchingOpenTasks(
  transcript: string,
  openTasks: OpenTaskRef[],
  timezone = "Asia/Kolkata"
): OpenTaskRef[] {
  if (openTasks.length === 0) return [];
  const queryTokens = tokenize(transcript);

  if (queryTokens.length > 0) {
    const scored = openTasks
      .map((task) => {
        const titleTokens = tokenize(task.title);
        let hits = 0;
        for (const qt of queryTokens) {
          if (
            titleTokens.some(
              (tt) =>
                tt === qt ||
                (qt.length >= 4 && tt.length >= 4 && (tt.includes(qt) || qt.includes(tt)))
            )
          ) {
            hits += 1;
          }
        }
        return { task, hits };
      })
      .filter((entry) => entry.hits > 0)
      .sort((a, b) => b.hits - a.hits);

    if (scored.length > 0) {
      const topScore = scored[0].hits;
      return scored
        .filter((s) => s.hits === topScore)
        .slice(0, 5)
        .map((s) => s.task);
    }
  }

  // Fallback 1: status-based reference ("the task I'm working on", "my in progress task", "current task")
  if (
    /\b(working\s+on|in[\s-]progress|current\s+task|ongoing\s+task|active\s+task)\b/i.test(
      transcript
    )
  ) {
    const active = openTasks.filter((t) => t.status === "in_progress");
    if (active.length > 0) return active.slice(0, 5);
  }

  // Fallback 2: time-based reference ("my 9 pm task", "the 5:30 task")
  const timeRef = transcript.match(
    /\b(?:my|the)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|o'?clock)?\s*(?:task|reminder|meeting|call|appointment)?\b/i
  );
  if (timeRef) {
    let targetHour = Number(timeRef[1]);
    const targetMin = timeRef[2] ? Number(timeRef[2]) : null;
    const meridiem = timeRef[3]?.toLowerCase();
    if (meridiem === "pm" && targetHour < 12) targetHour += 12;
    if (meridiem === "am" && targetHour === 12) targetHour = 0;

    const timeMatches = openTasks.filter((t) => {
      if (!t.due) return false;
      const d = new Date(t.due);
      if (Number.isNaN(d.getTime())) return false;
      const parts = getWallClockParts(d, timezone);
      if (parts.hour !== targetHour) return false;
      if (targetMin !== null && parts.minute !== targetMin) return false;
      return true;
    });
    if (timeMatches.length > 0) return timeMatches.slice(0, 5);
  }

  return [];
}

function parseRelativeShiftMs(text: string): number | null {
  const match = text.match(
    /\b(?:by|for|ahead\s+by|later\s+by|delay(?:ed)?\s+by)\s+(\d+|an?|half\s+an?)\s*(min(?:ute)?s?|hr|hrs|hours?|days?)\b/i
  );
  if (!match) return null;
  const rawQty = match[1].toLowerCase();
  const unit = match[2].toLowerCase();
  let qty = 1;
  if (rawQty.startsWith("half")) {
    qty = 0.5;
  } else if (rawQty === "a" || rawQty === "an") {
    qty = 1;
  } else {
    qty = Number(rawQty);
  }
  if (!Number.isFinite(qty) || qty <= 0) return null;

  if (unit.startsWith("min")) return qty * 60_000;
  if (unit.startsWith("h")) return qty * 60 * 60_000;
  if (unit.startsWith("d")) return qty * 24 * 60 * 60_000;
  return null;
}

function detectPriority(text: string): TaskPriority {
  if (
    /\b(urgent|asap|important|high\s+priority|must\s+do|zaroori|tatkal|critical|mahatvache|tatadiche)\b|जरूरी|तत्काल|महत्वपूर्ण|अर्जंट|तातडीचे|महत्त्वाचे/i.test(
      text
    )
  ) {
    return "high";
  }
  if (/\b(low\s+priority|whenever|someday|no\s+rush|baad\s+mein)\b|नंतर/i.test(text)) {
    return "low";
  }
  return "normal";
}

function extractInlineNote(text: string): { main: string; notes: string | null } {
  const match = text.match(
    /\b(?:with\s+notes?|add\s+note|note\s+that|notes?\s*[:,-])\s*(.+)$/i
  );
  if (!match) return { main: text, notes: null };
  const idx = match.index ?? 0;
  const before = text.slice(0, idx).trim();
  if (before.length < 3) return { main: text, notes: null };
  const noteText = match[1].trim().slice(0, 240);
  return {
    main: before,
    notes: noteText ? noteText.charAt(0).toUpperCase() + noteText.slice(1) : null,
  };
}

const FILLER_PREFIX_REGEX =
  /^(?:(?:hey|hi|ok|okay|so|also|actually|basically|well|please|pls|plz|kindly)\s+)*(?:remind\s+me(?:\s+(?:to|about|for|that))?|don'?t\s+let\s+me\s+forget(?:\s+(?:to|about|that))?|note\s+down(?:\s+(?:to|that))?|add\s+to\s+(?:my\s+)?list(?:\s+(?:to|that))?|put\s+on\s+(?:my\s+)?list(?:\s+(?:to|that))?|set\s+(?:a\s+|an\s+|up\s+a\s+)?(?:task|todo|to-do|reminder)(?:\s+(?:to|for|about|named|called|that))?|add\s+(?:a\s+|an\s+)?(?:task|todo|to-do|reminder)(?:\s+(?:to|for|about|named|called|that))?|create\s+(?:a\s+|an\s+|e\s+)?(?:task|todo|to-do|reminder)(?:\s+(?:to|for|about|named|called|that))?|make\s+(?:a\s+|an\s+)?(?:task|todo|to-do|reminder)(?:\s+(?:to|for|about|named|called|that))?|new\s+(?:task|todo|to-do|reminder)(?:\s+(?:to|for|about|that))?|reminder(?:\s+(?:to|for|about|that))?|don'?t\s+forget(?:\s+(?:to|about|that))?|remember(?:\s+(?:to|that))?|i\s+need\s+to|we\s+need\s+to|need\s+to|i\s+have\s+to|we\s+have\s+to|have\s+to|i(?:'ve|\s+have)\s+got\s+to|i\s+gotta|i\s+want\s+to|i\s+wanna|i\s+would\s+like\s+to|i\s+must|i\s+should|we\s+should|i(?:'ll|\s+will)|we(?:'ll|\s+will)|i(?:'m|\s+am)\s+planning\s+to|i\s+plan\s+to|i(?:'m|\s+am)\s+gonna|i\s+have\s+(?:a|an)\b|i(?:'ve|\s+have)\s+got\s+(?:a|an)\b|we\s+have\s+(?:a|an)\b|there(?:'s|\s+is)\s+(?:a|an)\b|mujhe|mala|yaad\s+dilana(?:\s+ki)?|aathvan\s+karun\s+de|मुझे|मला|याद\s+दिलाना(?:\s+कि)?|याद\s+दिला\s+दो|याद\s+दिला\s+देना|टास्क\s+बनाओ|टास्क\s+जोड़ो|काम\s+जोड़ो|रिमाइंडर\s+लगाओ|आठवण\s+करून\s+दे|आठवण\s+कर|काम\s+जोड|टास्क\s+तयार\s+कर|रिमाइंडर\s+लाव|लक्षात\s+ठेव)\s*/i;

const TRAILING_REMINDER_CLAUSE_REGEX =
  /(?:[,;\-–]\s*|\s+)(?:(?:so|and)\s+)?(?:(?:please|pls|plz|kindly)\s+)*(?:remind\s+me|don'?t\s+let\s+me\s+forget|don'?t\s+forget|set\s+(?:a\s+|an\s+)?reminder|keep\s+(?:a\s+)?reminder|add\s+(?:this|it|that)?\s*(?:as\s+(?:a\s+)?|to\s+(?:my\s+)?)?(?:task|todo|to-do|reminder|list)|note\s+(?:this|it)\s+down|notify\s+me|alert\s+me|ping\s+me|yaad\s+dila\s*(?:na|dena|do|dijiye)|yaad\s+rakhna|reminder\s+(?:laga|set\s+kar|rakh)\s*(?:do|dena|de|dijiye)?|aathvan\s+kar(?:un\s+de|a|aychi)?|lakshat\s+thev(?:a)?|याद\s+दिला\s*(?:ना|देना|दो|दीजिए)|याद\s+रखना|रिमाइंडर\s+(?:लगा|सेट\s+कर|लाव)\s*(?:दो|देना|दे|दीजिए)?|आठवण\s+करून\s+दे|आठवण\s+कर|लक्षात\s+ठेव)(?:\s+(?:for\s+it|about\s+it|for\s+this|about\s+this|for\s+that|about\s+that|for\s+the\s+same|on\s+time|please|pls|plz|kindly|later|then))*\s*$/i;

const GOING_TO_ACTION_VERB_REGEX =
  /^(?:i(?:'m|\s+am)|we(?:'re|\s+are))\s+going\s+to\s+(?=(?:call|buy|pay|book|send|email|check|pick|schedule|submit|clean|fix|wash|order|renew|visit|finish|update|prepare|meet|reply|message|text|take|do|make|get|read|study|write|watch|cook|eat|drink|walk|run|swim|workout|exercise|attend|join|cancel|drop|return|deposit|transfer|collect|file|pack|start|complete|review|talk|speak|ask)\b)/i;

const CONVERSATIONAL_PROGRESSIVE_REWRITES: Array<[RegExp, string]> = [
  [/^(?:i(?:'m|\s+am)|we(?:'re|\s+are))\s+going\s+for\s+/i, "Go for "],
  [/^(?:i(?:'m|\s+am)|we(?:'re|\s+are))\s+going\s+to\s+/i, "Go to "],
  [/^(?:i(?:'m|\s+am)|we(?:'re|\s+are))\s+meeting\s+/i, "Meet "],
  [/^(?:i(?:'m|\s+am)|we(?:'re|\s+are))\s+calling\s+/i, "Call "],
  [/^(?:i(?:'m|\s+am)|we(?:'re|\s+are))\s+visiting\s+/i, "Visit "],
  [/^(?:i(?:'m|\s+am)|we(?:'re|\s+are))\s+attending\s+/i, "Attend "],
  [/^(?:i(?:'m|\s+am)|we(?:'re|\s+are))\s+picking\s+up\s+/i, "Pick up "],
  [/^(?:i(?:'m|\s+am)|we(?:'re|\s+are))\s+dropping\s+/i, "Drop "],
];

function cleanTaskTitle(raw: string, fallback = "New task"): string {
  let cleaned = raw
    .replace(
      /\b(urgent|asap|high\s+priority|low\s+priority|karna\s+hai|karaycha\s+ahe|lana\s+hai|aanaycha\s+ahe)\b|जरूरी|तत्काल|तातडीचे|महत्त्वाचे|करना\s+है|करायचे\s+आहे|करायचं\s+आहे|लाना\s+है|आणायचे\s+आहे|आणायचं\s+आहे/gi,
      ""
    )
    .replace(/\s+/g, " ")
    .replace(/^[\s,.\-:;]+|[\s,.\-:;]+$/g, "")
    .trim();

  // Iteratively strip trailing reminder requests ("..., please remind me", "याद दिला देना", etc.)
  // and leading filler prefixes ("please remind me that...", "I have to...", etc.)
  for (let pass = 0; pass < 4; pass++) {
    const prev = cleaned;
    cleaned = cleaned
      .replace(TRAILING_REMINDER_CLAUSE_REGEX, "")
      .replace(FILLER_PREFIX_REGEX, "")
      .replace(/^(?:please|pls|plz|kindly|so|also|and|that|to|about)\s+/i, "")
      .replace(/\s+(?:please|pls|plz|kindly|on|for|at|by|before|due|to|so|then)$/i, "")
      .replace(/^[\s,.\-:;]+|[\s,.\-:;]+$/g, "")
      .trim();

    if (GOING_TO_ACTION_VERB_REGEX.test(cleaned)) {
      cleaned = cleaned.replace(GOING_TO_ACTION_VERB_REGEX, "").trim();
    } else {
      for (const [pattern, replacement] of CONVERSATIONAL_PROGRESSIVE_REWRITES) {
        if (pattern.test(cleaned)) {
          cleaned = cleaned.replace(pattern, replacement).trim();
          break;
        }
      }
    }

    // "My meeting with Rohan is" (after time stripped) -> "Meeting with Rohan"
    if (/\s+(?:is|starts|begins)$/i.test(cleaned)) {
      cleaned = cleaned
        .replace(/\s+(?:is|starts|begins)$/i, "")
        .replace(/^my\s+/i, "")
        .trim();
    }

    if (cleaned === prev) break;
  }

  cleaned = cleaned
    .replace(/\s+/g, " ")
    .replace(/^[\s,.\-:;]+|[\s,.\-:;]+$/g, "")
    .trim();

  if (
    /^(?:(?:please|pls|plz|kindly)\s*)*(?:remind\s+me|create\s+a?\s*task|add\s+a?\s*(?:task|reminder)|new\s+task|task|todo|reminder|something|anything|yaad\s+dilana|aathvan\s+karun\s+de|याद\s+दिलाना|आठवण\s+करून\s+दे)?[.!?\s]*$/i.test(
      cleaned
    )
  ) {
    cleaned = "";
  }

  if (!cleaned) cleaned = fallback;
  if (cleaned.length > 120) cleaned = cleaned.slice(0, 120).trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : "";
}

export function parseTranscriptMock(input: {
  transcript: string;
  now?: Date;
  timezone?: string;
  language?: LanguageMode;
  openTasks: OpenTaskRef[];
}): ParseResponse {
  const now = input.now ?? new Date();
  const timezone = input.timezone ?? "Asia/Kolkata";
  const raw = normalizeTranscript(input.transcript.trim());

  // 1. Layered guardrails first
  const guard = runOfflineGuardrailCheck(raw);
  if (!guard.allowed) {
    return {
      intent: "reject",
      reject_reason: guard.reason ?? "not_a_task",
      tasks: [],
      target: null,
      confidence: 0.99,
      needs_clarification: false,
    };
  }

  const lower = raw.toLowerCase();

  // 2. Delete intent (only reject when user explicitly asked to delete/remove a task that doesn't exist;
  // phrases like "Cancel Netflix on 27 Jan" or "Drop kids at school tomorrow" create tasks when no open task matches)
  const isDelete =
    /\b(delete|remove|cancel|drop|hata\s*do|nikal\s*do|delete\s+kar|kadun\s+tak|kadhun\s+tak)\b|हटा\s+दो|निकाल\s+दो|मिटा\s+दो|डिलीट\s+कर|काढून\s+टाक|हटव|रद्द\s+कर/i.test(
      lower
    );
  if (isDelete) {
    const matches = findMatchingOpenTasks(raw, input.openTasks, timezone);
    if (matches.length === 1) {
      return {
        intent: "delete_task",
        reject_reason: null,
        tasks: [],
        target: {
          task_id: matches[0].id,
          new_status: null,
          new_due: null,
        },
        confidence: 0.88,
        needs_clarification: false,
      };
    }
    if (matches.length > 1) {
      return {
        intent: "delete_task",
        reject_reason: null,
        tasks: [],
        target: null,
        confidence: 0.72,
        needs_clarification: true,
        candidate_task_ids: matches.map((m) => m.id),
      };
    }
    const explicitDeleteCommand =
      (/\b(delete|remove|hata\s*do|nikal\s*do|delete\s+kar|kadun\s+tak|kadhun\s+tak)\b|हटा\s+दो|निकाल\s+दो|मिटा\s+दो|डिलीट\s+कर|काढून\s+टाक|हटव/i.test(lower)) &&
      !FILLER_PREFIX_REGEX.test(raw);
    if (explicitDeleteCommand) {
      return {
        intent: "reject",
        reject_reason: "not_a_task",
        tasks: [],
        target: null,
        confidence: 0.85,
        needs_clarification: false,
      };
    }
  }

  // 3. Reschedule / Revive / Snooze intent
  const isReschedule =
    /\b(reschedule|postpone|snooze|delay|shift|move|push|revive|extend|aage\s+badha|parso\s+shift|pudhe\s+dhakal)\b|शिफ्ट|आगे\s+बढ़ा|टाल\s+दो|पुढे\s+ढकल|वेळ\s+बदल/i.test(
      lower
    );
  if (isReschedule) {
    const matches = findMatchingOpenTasks(raw, input.openTasks, timezone);
    const relativeShiftMs = parseRelativeShiftMs(raw);
    const { dueIso: parsedDueIso } = parseNaturalDueDate(raw, now, timezone);
    const isRevive = /\b(revive|back\s+to\s+pending|reopen)\b/i.test(lower);

    if (matches.length === 1) {
      let resolvedDue = parsedDueIso;
      if (relativeShiftMs !== null) {
        const baseMs =
          matches[0].due && !Number.isNaN(Date.parse(matches[0].due))
            ? Date.parse(matches[0].due)
            : now.getTime();
        resolvedDue = formatIsoWithOffset(
          new Date(baseMs + relativeShiftMs),
          timezone
        );
      }
      return {
        intent: "reschedule",
        reject_reason: null,
        tasks: [],
        target: {
          task_id: matches[0].id,
          new_status: isRevive ? "pending" : null,
          new_due: resolvedDue,
        },
        confidence: 0.86,
        needs_clarification: false,
      };
    }
    if (matches.length > 1) {
      return {
        intent: "reschedule",
        reject_reason: null,
        tasks: [],
        target: null,
        confidence: 0.7,
        needs_clarification: true,
        candidate_task_ids: matches.map((m) => m.id),
      };
    }
  }

  // 4. Update status intent (completed / in_progress / pending)
  const isComplete =
    /\b(mark\b.*\b(done|completed?)|finished|completed|ho\s+gaya|kar\s+diya|zhala|zala|purn\s+zhala|done\s+with)\b|हो\s+गया|पूरा\s+हो\s+गया|खत्म\s+हो\s+गया|पूर्ण\s+झाले|पूर्ण\s+झालं|झाले|झालं|पूर्ण\s+कर/i.test(
      lower
    );
  const isInProgress =
    /\b(in\s+progress|started\s+working|start\s+working|working\s+on|shuru\s+kiya|chalu\s+kela|suru\s+kela)\b|शुरू\s+किया|कर\s+रहा|कर\s+रही|चालू\s+आहे|चालू\s+केले|सुरू\s+केले|सुरू\s+केलं/i.test(
      lower
    );
  const isPending =
    /\b(reopen|move\s+back\s+to\s+pending|mark\b.*\bpending|not\s+done\s+yet)\b|फिर\s+से\s+खोल|पुन्हा\s+उघड/i.test(
      lower
    );

  if (isComplete || isInProgress || isPending) {
    const matches = findMatchingOpenTasks(raw, input.openTasks, timezone);
    const newStatus = isComplete
      ? "completed"
      : isInProgress
      ? "in_progress"
      : "pending";
    const { dueIso } = parseNaturalDueDate(raw, now, timezone);

    if (matches.length === 1) {
      return {
        intent: "update_status",
        reject_reason: null,
        tasks: [],
        target: {
          task_id: matches[0].id,
          new_status: newStatus,
          new_due: newStatus === "pending" ? dueIso : null,
        },
        confidence: 0.87,
        needs_clarification: false,
      };
    }
    if (matches.length > 1) {
      return {
        intent: "update_status",
        reject_reason: null,
        tasks: [],
        target: null,
        confidence: 0.72,
        needs_clarification: true,
        candidate_task_ids: matches.map((m) => m.id),
      };
    }
  }

  // 5. Create task(s): split on "and also" / "also" / "and" when both sides look like verb phrases
  const globalRecurrence = detectRecurrence(raw);
  const globalDue = parseNaturalDueDate(globalRecurrence.cleanedText, now, timezone);
  const priority = detectPriority(raw);

  const segments = raw
    // Separate commands, keeping noun lists like "दूध आणि ब्रेड" intact.
    .replace(/\s+(?:आणि|और|फिर|मग|aani|ani|aur|phir|and)\s+(?=(?:उद्या|कल|आज|सकाळी|शाम|सुबह|संध्याकाळी|रात्री|दुपारी|tomorrow|today|udya|kal|aaj|sakali|shaam|subah|call|send|buy|pay|email|submit)(?:\s|$))/gi, " and also ")
    .split(/\b(?:and\s+also|,\s*and\s+|;\s*|\b(?:and|then)\s+(?=(?:call|buy|pay|book|send|email|check|pick|schedule|submit|clean|fix|wash|order|renew|visit|finish|update|prepare|meet|reply|message|text|take|do|go)\b))\b/i)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 5);

  const tasks: ParsedTaskItem[] = [];
  for (const seg of segments) {
    const { main, notes } = extractInlineNote(seg);
    const segRec = detectRecurrence(main);
    const segDue = parseNaturalDueDate(segRec.cleanedText, now, timezone);
    const due = segDue.dueIso ?? globalDue.dueIso;
    const hasDue = Boolean(due);
    const title = cleanTaskTitle(
      segDue.cleanedText || segRec.cleanedText || main,
      hasDue ? "New task" : ""
    );
    if (!title) continue;
    const segPriority = detectPriority(seg);
    tasks.push({
      title,
      due,
      priority: segPriority !== "normal" ? segPriority : priority,
      category: inferCategory(seg),
      recurrence:
        segRec.recurrence !== "none"
          ? segRec.recurrence
          : globalRecurrence.recurrence,
      notes,
    });
  }

  if (tasks.length === 0 || !tasks[0].title) {
    return {
      intent: "reject",
      reject_reason: "not_a_task",
      tasks: [],
      target: null,
      confidence: 0.85,
      needs_clarification: false,
    };
  }

  return {
    intent: "create_task",
    reject_reason: null,
    tasks,
    target: null,
    confidence: 0.82,
    needs_clarification: false,
  };
}
