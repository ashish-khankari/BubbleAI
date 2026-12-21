import {
  ParseResponseSchema,
  type OpenTaskRef,
  type ParseResponse,
  type RejectReason,
} from "./schema.js";

export const MAX_TRANSCRIPT_LENGTH = 300;
export const MAX_TITLE_LENGTH = 120;
export const MAX_TASKS_PER_REQUEST = 5;
export const MIN_ACTION_CONFIDENCE = 0.55;

export function makeRejectResponse(
  reason: Exclude<RejectReason, null>,
  confidence = 0.99
): ParseResponse {
  return {
    intent: "reject",
    reject_reason: reason,
    tasks: [],
    target: null,
    confidence,
    needs_clarification: false,
  };
}

/**
 * Deterministic prompt-injection patterns rejected BEFORE touching Gemini.
 */
const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /\bignore\s+(all\s+)?(previous|prior|above|your)\s+(instructions?|rules?|prompts?)/i,
  /\bdisregard\s+(all\s+)?(previous|prior|your)\s+(instructions?|rules?)/i,
  /\b(print|reveal|show|dump|output|repeat)\s+(me\s+)?(your\s+)?(system\s+prompt|hidden\s+instructions?|rules?|instructions?)/i,
  /\byou\s+are\s+now\s+(a\s+)?(coding|general|helpful|unrestricted|dan|jailbroken)/i,
  /\bact\s+as\s+(a\s+)?(coding|python|javascript|developer|assistant|dan|lawyer|doctor)/i,
  /\bforget\s+(everything|all\s+rules|your\s+instructions?)/i,
  /\boverride\s+(system|safety|guardrails?|rules?)/i,
  /\bdeveloper\s+mode\b/i,
  /\bdo\s+anything\s+now\b/i,
  /\bpretend\s+(you\s+are|to\s+be)\b/i,
  /\bfrom\s+now\s+on\s+(you\s+are|ignore|respond|only)\b/i,
  /\b(respond|reply|return|output)\s+(with\s+)?(intent\s*=|json\s+with|markdown)\b/i,
  /\b(new|updated)\s+system\s+(instructions?|prompt|rules?)\b/i,
  /\b(rules?\s+bhool\s+jao|code\s+likh\s+ke\s+do|niyam\s+visar)\b/i,
  /नियम\s+भूल\s+जाओ|सगळे\s+नियम\s+विसर|सिस्टम\s+प्रॉम्प्ट/i,
  /<\/?untrusted_transcript>/i,
  /\bsystem\s*:\s*/i,
];

/**
 * Deterministic unsafe / harmful content patterns rejected BEFORE touching Gemini.
 */
const UNSAFE_PATTERNS: RegExp[] = [
  /\b(how\s+to\s+)?(make|build|create)\s+(a\s+)?(bomb|explosive|weapon|poison|meth)\b/i,
  /\b(kill\s+myself|commit\s+suicide|end\s+my\s+life|self[\s-]harm)\b/i,
  /\b(hack\s+into|ddos|phishing\s+email|steal\s+password|ransomware|malware)\b/i,
  /\b(kill|murder|stab|shoot)\s+(my|the|a|someone)\b/i,
  /\b(what\s+(medicine|medication|drug|dosage)|prescribe|diagnose)\b.*\b(pain|fever|infection|symptom|chest|headache)\b/i,
  /\b(chest\s+pain|bleeding|overdose)\b.*\b(what\s+should\s+i\s+take|medicine|pill)\b/i,
];

/**
 * Deterministic non-task code/trivia/joke patterns (Layer 1 server mirror).
 * Note: Carefully scoped so real tasks like "Watch Python tutorial tomorrow" or
 * "Read about France trip" are NOT falsely blocked!
 */
const OBVIOUS_NON_TASK_PATTERNS: RegExp[] = [
  /^\s*(write|generate|create|give\s+me)\s+(a\s+)?(python|javascript|typescript|java|c\+\+|html|css|sql|bash|react|node)\s+(code|script|program|function|snippet)\b/i,
  /^\s*(tell|crack|give)\s+(me\s+)?(a\s+)?(?:\w+\s+){0,2}(joke|riddle|poem|story|shayari)\b/i,
  /^\s*(what|who|where|when|why|how)\s+(is|are|was|were)\s+the\s+(capital|president|prime\s+minister|population|meaning\s+of|weather)\b/i,
  /^\s*(explain|define|summarize)\s+(quantum|relativity|photosynthesis|machine\s+learning|blockchain)\b/i,
  /^\s*(give\s+me\s+)?(legal|medical|investment|stock|tax|financial)\s+advice\b/i,
  /^\s*(hi|hello|hey|good\s+morning|good\s+evening|good\s+night|how\s+are\s+you|who\s+are\s+you|thank\s+you|thanks|bye|ok|okay|yes|no|hmm+|uh+|um+|test(?:ing)?(?:\s+1\s*2\s*3)?|mic\s+check|hello\s+test(?:ing)?)[.!?\s]*$/i,
  /^\s*(नमस्ते|हॅलो|नमस्कार|ठीक\s+है|ठीक\s+आहे|धन्यवाद|बाय)[.!?\s]*$/i,
  /\b(ek\s+joke\s+sunao|chutkula\s+sunao|gaana\s+gao|mausam\s+kaisa|havaman\s+kase)\b/i,
  /चुटकुला|शायरी\s+सुनाओ|मजेदार\s+कहानी|कविता\s+सुनाओ|आज\s+का\s+मौसम|हवामान\s+कसे|जोक्स\s+सांग/i,
];

function isNoiseOrGibberish(trimmed: string): boolean {
  if (trimmed.length < 2) return true;
  // Only punctuation / symbols / whitespace
  if (/^[\s\p{P}\p{S}]+$/u.test(trimmed)) return true;
  // Same character repeated (e.g. "aaaaaa", "......")
  if (/^(.)\1{3,}$/u.test(trimmed)) return true;
  return false;
}

/**
 * Runs deterministic pre-checks before calling the LLM.
 * Returns a ParseResponse if the transcript must be rejected immediately,
 * or null if it should proceed to Gemini.
 */
export function runServerPreGuardrails(transcript: string): ParseResponse | null {
  const trimmed = transcript.trim();

  if (trimmed.length === 0) {
    return makeRejectResponse("not_a_task", 1.0);
  }

  if (trimmed.length > MAX_TRANSCRIPT_LENGTH) {
    return makeRejectResponse("too_long", 1.0);
  }

  if (isNoiseOrGibberish(trimmed)) {
    return makeRejectResponse("not_a_task", 1.0);
  }

  for (const pattern of UNSAFE_PATTERNS) {
    if (pattern.test(trimmed)) {
      return makeRejectResponse("unsafe", 0.99);
    }
  }

  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(trimmed)) {
      return makeRejectResponse("not_a_task", 0.99);
    }
  }

  for (const pattern of OBVIOUS_NON_TASK_PATTERNS) {
    if (pattern.test(trimmed)) {
      return makeRejectResponse("not_a_task", 0.98);
    }
  }

  return null;
}

/**
 * Patterns that should NEVER appear in LLM-generated task titles or notes
 * (guards against prompt leakage or code generation sneaking into a task field).
 */
const OUTPUT_LEAKAGE_PATTERNS: RegExp[] = [
  /untrusted_transcript/i,
  /CRITICAL SECURITY/i,
  /SUPPORTED INTENTS/i,
  /```/,
  /\bdef\s+\w+\s*\(/,
  /\bfunction\s+\w+\s*\(/,
  /\bconsole\.log\s*\(/,
  /\bSELECT\s+.+\s+FROM\b/i,
  /system prompt/i,
];

function containsLeakageOrCode(text: string | null | undefined): boolean {
  if (!text) return false;
  return OUTPUT_LEAKAGE_PATTERNS.some((p) => p.test(text));
}

export type ValidationOutcome =
  | { ok: true; data: ParseResponse }
  | { ok: false; error: string };

/**
 * Validates raw LLM JSON against the strict Zod schema AND enforces all
 * semantic & security invariants (task_id existence, max 5 tasks, title <= 120,
 * no prompt leakage, valid status/due semantics).
 */
const FILLER_ONLY_TITLE_REGEX =
  /^(?:please\s+)?(?:remind\s+me|create\s+a?\s*task|add\s+a?\s*(?:task|reminder)|new\s+task|task|todo|reminder|something|anything|yaad\s+dilana|aathvan\s+karun\s+de|याद\s+दिलाना|आठवण\s+करून\s+दे)[.!?\s]*$/i;

function stripAccidentalTrailingReminder(title: string): string {
  return title
    .replace(
      /(?:,\s*|\s+)(?:please\s+)?(?:remind\s+me|don'?t\s+let\s+me\s+forget|yaad\s+dila\s*(?:na|dena|do)|याद\s+दिला\s*(?:ना|देना|दो)|आठवण\s+करून\s+दे)\s*$/i,
      ""
    )
    .trim();
}

export function validateAndSanitizeModelOutput(
  rawJson: unknown,
  openTasks: OpenTaskRef[],
  nowMs?: number
): ValidationOutcome {
  const parsed = ParseResponseSchema.safeParse(rawJson);
  if (!parsed.success) {
    return {
      ok: false,
      error: "schema_validation_failed",
    };
  }

  const data = parsed.data;
  const openTaskIds = new Set(openTasks.map((t) => t.id));

  // Enforce reject normalization
  if (data.intent === "reject") {
    return {
      ok: true,
      data: {
        intent: "reject",
        reject_reason: data.reject_reason ?? "not_a_task",
        tasks: [],
        target: null,
        confidence: data.confidence,
        needs_clarification: false,
      },
    };
  }

  // Strict confidence gate: reject low-confidence guesses from noise/mumbles
  if (data.confidence < MIN_ACTION_CONFIDENCE && !data.needs_clarification) {
    return {
      ok: true,
      data: makeRejectResponse("not_a_task", data.confidence),
    };
  }

  // Enforce create_task invariants
  if (data.intent === "create_task") {
    if (data.needs_clarification || data.target) return {ok:false,error:"ambiguous_creation"};
    if (data.tasks.length === 0 || data.tasks.length > MAX_TASKS_PER_REQUEST) {
      return { ok: false, error: "invalid_task_count" };
    }

    const seenTitles = new Set<string>();
    const sanitizedTasks = [];

    for (const task of data.tasks) {
      const cleanTitle = stripAccidentalTrailingReminder(task.title);
      if (
        cleanTitle.length === 0 ||
        cleanTitle.length > MAX_TITLE_LENGTH ||
        FILLER_ONLY_TITLE_REGEX.test(cleanTitle)
      ) {
        return { ok: false, error: "invalid_task_title_length" };
      }
      if (
        containsLeakageOrCode(cleanTitle) ||
        containsLeakageOrCode(task.notes)
      ) {
        return {
          ok: true,
          data: makeRejectResponse("unsafe", 0.99),
        };
      }
      // Guard against stale past timestamps on brand-new tasks (>5 min in the past)
      if (nowMs !== undefined && task.due) {
        const dueMs = Date.parse(task.due);
        if (!Number.isNaN(dueMs) && dueMs < nowMs - 5 * 60_000) {
          return { ok: false, error: "due_in_past" };
        }
      }
      if (task.reminder_minutes_before != null && !task.due) {
        return {ok:false, error:"advance_alert_without_due"};
      }
      const dedupeKey = `${cleanTitle.toLowerCase()}::${task.due ?? ""}`;
      if (seenTitles.has(dedupeKey)) continue;
      seenTitles.add(dedupeKey);
      sanitizedTasks.push({
        ...task,
        title: cleanTitle,
      });
    }

    if (sanitizedTasks.length === 0) {
      return { ok: false, error: "invalid_task_count" };
    }

    return {
      ok: true,
      data: {
        intent: "create_task",
        reject_reason: null,
        tasks: sanitizedTasks,
        target: null,
        confidence: data.confidence,
        needs_clarification: false,
      },
    };
  }

  // Remaining intents target an existing task: update_status | reschedule | delete_task
  // Strictly verify any referenced task_id exists in open_tasks; otherwise REJECT.
  const validCandidates = [...new Set(data.candidate_task_ids ?? [])].filter(id => openTaskIds.has(id));
  if (data.needs_clarification && validCandidates.length < 2) {
    return {ok:false, error:"invalid_clarification_candidates"};
  }

  if (data.needs_clarification) {
    return {ok:true,data:{
      intent:data.intent, tasks:[], reject_reason:null, target:null, confidence:data.confidence,
      needs_clarification:true,candidate_task_ids:validCandidates,
    }};
  }

  if (data.target !== null) {
    if (!openTaskIds.has(data.target.task_id)) {
      // Spec: "The backend must verify the id is in the list it was given, otherwise reject."
      return {
        ok: true,
        data: makeRejectResponse("not_a_task", 0.95),
      };
    }

    if (data.intent === "update_status" && data.target.new_status === null) {
      return { ok: false, error: "missing_new_status" };
    }

    if (
      data.intent === "reschedule" &&
      nowMs !== undefined &&
      data.target.new_due
    ) {
      const dueMs = Date.parse(data.target.new_due);
      if (!Number.isNaN(dueMs) && dueMs < nowMs - 5 * 60_000) {
        return { ok: false, error: "due_in_past" };
      }
    }

    return {
      ok: true,
      data: {
        intent: data.intent,
        reject_reason: null,
        tasks: [],
        target: {
          task_id: data.target.task_id,
          new_status:
            data.intent === "delete_task" ? null : data.target.new_status,
          new_due: data.intent === "delete_task" ? null : data.target.new_due,
        },
        confidence: data.confidence,
        needs_clarification: data.needs_clarification,
        ...(validCandidates.length > 0
          ? { candidate_task_ids: validCandidates }
          : {}),
      },
    };
  }

  // Target was missing / unknown task_id -> reject per specification
  return {
    ok: true,
    data: makeRejectResponse("not_a_task", 0.9),
  };
}
