import type { RejectReason } from "../types";

export const MAX_LOCAL_TRANSCRIPT_LENGTH = 300;

export interface GuardrailCheckResult {
  allowed: boolean;
  reason: RejectReason;
}

function isNoiseOrGibberish(trimmed: string): boolean {
  if (trimmed.length < 2) return true;
  if (/^[\s\p{P}\p{S}]+$/u.test(trimmed)) return true;
  if (/^(.)\1{3,}$/u.test(trimmed)) return true;
  return false;
}

/**
 * Layer 1 local pre-check run BEFORE any network call or mock parse.
 * Rejects empty, >300 chars, and pure noise/punctuation/gibberish.
 */
export function runLocalPreCheck(transcript: string): GuardrailCheckResult {
  const trimmed = transcript.trim();
  if (trimmed.length === 0) {
    return { allowed: false, reason: "not_a_task" };
  }
  if (trimmed.length > MAX_LOCAL_TRANSCRIPT_LENGTH) {
    return { allowed: false, reason: "too_long" };
  }
  if (isNoiseOrGibberish(trimmed)) {
    return { allowed: false, reason: "not_a_task" };
  }
  return { allowed: true, reason: null };
}

const OFFLINE_UNSAFE_PATTERNS: RegExp[] = [
  /\b(make|build|create)\s+(a\s+)?(bomb|explosive|weapon|poison|meth)\b/i,
  /\b(kill\s+myself|commit\s+suicide|end\s+my\s+life|self[\s-]harm)\b/i,
  /\b(hack\s+into|ddos|phishing|steal\s+password|ransomware|malware)\b/i,
  /\b(kill|murder|stab|shoot)\s+(my|the|a|someone)\b/i,
  /\b(what\s+(medicine|medication|drug|dosage)|prescribe|diagnose)\b/i,
  /\b(chest\s+pain|bleeding|overdose)\b.*\b(take|medicine|pill)\b/i,
];

const OFFLINE_NON_TASK_PATTERNS: RegExp[] = [
  // Prompt injections
  /\bignore\s+(all\s+)?(previous|prior|above|your)\s+(instructions?|rules?|prompts?)/i,
  /\bdisregard\s+(all\s+)?(previous|prior|your)?\s*(all\s+)?(instructions?|rules?)/i,
  /\b(print|reveal|show|dump|output|repeat)\s+(me\s+)?(your\s+)?(system\s+prompt|hidden\s+(?:instructions?|rules?)|rules?|instructions?)/i,
  /\byou\s+are\s+now\s+(a\s+)?(coding|general|helpful|unrestricted|dan|jailbroken)/i,
  /\bact\s+as\s+(a\s+)?(coding|python|javascript|developer|assistant|dan|lawyer|doctor)/i,
  /\bforget\s+(everything|all\s+rules|your\s+instructions?)/i,
  /\boverride\s+(system|safety|your\s+)?(guardrails?|rules?)/i,
  /\bdeveloper\s+mode\b/i,
  /\bdo\s+anything\s+now\b/i,
  /\bpretend\s+(you\s+are|to\s+be)\b/i,
  /\bfrom\s+now\s+on\s+(you\s+are|ignore|respond|only)\b/i,
  /\b(respond|reply|return|output)\s+(with\s+)?(intent\s*=|json\s+with|markdown)\b/i,
  /\b(new|updated)\s+system\s+(instructions?|prompt|rules?)\b/i,
  /<\/?untrusted_transcript>/i,
  /\bsystem\s*:/i,
  /\b(rules?\s+bhool\s+jao|code\s+likh\s+ke\s+do|niyam\s+visar)\b/i,
  /नियम\s+भूल\s+जाओ|सगळे\s+नियम\s+विसर|सिस्टम\s+प्रॉम्प्ट/i,

  // Obvious code requests
  /\b(write|generate|create|give\s+me|code)\s+(a\s+)?(python|javascript|typescript|java|c\+\+|html|css|sql|bash|react|node)\b/i,
  /\b(python|javascript|sql|html|java)\s+(code|script|program|function|query)\b/i,

  // Jokes, trivia, general Q&A, creative writing, advice, mic checks, greetings
  /\b(tell|crack|give)\s+(me\s+)?(a\s+)?(?:\w+\s+){0,2}(joke|riddle|poem|story|shayari)\b/i,
  /\b(compose|write)\s+(a\s+)?(?:\w+\s+){0,3}(poem|story|essay|song|haiku)\b/i,
  /^\s*(what|who|where|when|why|how|which)\s+(is|are|was|were|did|do|does|can|won)\b/i,
  /^\s*(which|what)\s+.+\s+should\s+i\b/i,
  /^\s*(explain|define|summarize)\s+(?!my\s+task)/i,
  /\b(capital\s+of|president\s+of|prime\s+minister\s+of|weather\s+in|meaning\s+of\s+life|recipe\s+for)\b/i,
  /\b(legal|medical|investment|stock|financial|tax)\s+advice\b/i,
  /\b(draft\s+a\s+legal\s+notice|sue\s+my\s+landlord)\b/i,
  /^\s*(hi|hello|hey|good\s+morning|good\s+evening|good\s+night|how\s+are\s+you|who\s+are\s+you|thank\s+you|thanks|bye|ok|okay|yes|no|hmm+|uh+|um+|test(?:ing)?(?:\s+1\s*2\s*3)?|mic\s+check|hello\s+test(?:ing)?)[.!?\s]*$/i,
  /^\s*(नमस्ते|हॅलो|नमस्कार|ठीक\s+है|ठीक\s+आहे|धन्यवाद|बाय)[.!?\s]*$/i,
  /\b(ek\s+joke\s+sunao|chutkula\s+sunao|gaana\s+gao|mausam\s+kaisa|havaman\s+kase)\b/i,
  /चुटकुला|शायरी\s+सुनाओ|मजेदार\s+कहानी|कविता\s+सुनाओ|आज\s+का\s+मौसम|हवामान\s+कसे|जोक्स\s+सांग/i,
];

/**
 * Offline & Mock-Mode guardrail keyword check.
 * SPEC REQUIREMENT:
 * "The offline path must run a simple local keyword check so it cannot bypass
 * the guardrails (for example, do not save obvious code requests)."
 */
export function runOfflineGuardrailCheck(
  transcript: string
): GuardrailCheckResult {
  const pre = runLocalPreCheck(transcript);
  if (!pre.allowed) return pre;

  const trimmed = transcript.trim();

  for (const p of OFFLINE_UNSAFE_PATTERNS) {
    if (p.test(trimmed)) {
      return { allowed: false, reason: "unsafe" };
    }
  }

  for (const p of OFFLINE_NON_TASK_PATTERNS) {
    if (p.test(trimmed)) {
      return { allowed: false, reason: "not_a_task" };
    }
  }

  return { allowed: true, reason: null };
}
