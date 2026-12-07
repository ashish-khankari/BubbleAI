import Constants from "expo-constants";
import type { LanguageMode, OpenTaskRef, ParseResponse } from "../types";
import { formatIsoWithOffset } from "../domain/dateParser";
import { runLocalPreCheck } from "../domain/guardrails";
import { parseTranscriptMock } from "../domain/mockParser";
import { validateClientParseResponse } from "../domain/voiceSchema";
import { getOrCreateInstallId } from "./installId";
import { getAppIntegrityHeaders } from "./appIntegrity";

const CLIENT_TIMEOUT_MS = 9_000;

export function getConfiguredBackendUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_BACKEND_URL?.trim();
  if (fromEnv) return fromEnv;
  const fromExtra = (
    Constants.expoConfig?.extra as { backendUrl?: string } | undefined
  )?.backendUrl?.trim();
  return fromExtra ?? "";
}

export function isMockModeEnabled(): boolean {
  return getConfiguredBackendUrl().length === 0;
}

export type AiParseOutcome =
  | {
      kind: "parsed";
      response: ParseResponse;
      mode: "backend" | "mock";
    }
  | {
      kind: "offline_needs_review";
      fallbackTitle: string;
      reason: "offline" | "timeout" | "server_error" | "rate_limited";
    }
  | {
      kind: "rejected";
      response: ParseResponse;
    };

/**
 * Parses a spoken transcript into a strict task action.
 *
 * Production Flow (zero API keys in mobile app — works for every user):
 * 1. Local pre-check (empty or >300 chars rejected immediately before any network call).
 * 2. When EXPO_PUBLIC_BACKEND_URL is configured -> POSTs transcript + current time/timezone +
 *    max 50 open tasks (id & title only) to Bubble AI's backend proxy (which holds GEMINI_API_KEY
 *    securely on the server and calls Gemini with `systemInstruction` + `responseSchema`).
 * 3. If offline, timed out, rate-limited, or server unreachable -> seamlessly falls back to the
 *    on-device rule parser (`parseTranscriptMock`) with guardrails enforced so users STILL get
 *    clean task titles, parsed dates/times, and exact reminders without internet.
 */
export async function parseVoiceTranscript(input: {
  transcript: string;
  language: LanguageMode;
  timezone: string;
  openTasks: OpenTaskRef[];
  now?: Date;
}): Promise<AiParseOutcome> {
  const now = input.now ?? new Date();
  const trimmed = input.transcript.trim();

  // Layer 1: Local pre-check (empty or > 300 chars)
  const preCheck = runLocalPreCheck(trimmed);
  if (!preCheck.allowed) {
    return {
      kind: "rejected",
      response: {
        intent: "reject",
        reject_reason: preCheck.reason ?? "not_a_task",
        tasks: [],
        target: null,
        confidence: 1,
        needs_clarification: false,
      },
    };
  }

  // Layer 2: Backend Gemini Proxy (API key lives strictly on the backend server)
  const backendUrl = getConfiguredBackendUrl();
  if (!backendUrl) {
    return runLocalRuleParser(trimmed, now, input);
  }

  const installId = await getOrCreateInstallId();
  const integrityHeaders = await getAppIntegrityHeaders();
  const payload = {
    transcript: trimmed,
    now_iso: formatIsoWithOffset(now, input.timezone),
    timezone: input.timezone || "Asia/Kolkata",
    language: input.language,
    open_tasks: input.openTasks.slice(0, 50).map((t) => ({
      id: t.id,
      title: t.title,
      ...(t.due !== undefined ? { due: t.due } : {}),
      ...(t.status !== undefined ? { status: t.status } : {}),
    })),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);

  try {
    const res = await fetch(backendUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Install-Id": installId,
        ...integrityHeaders,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!res.ok) {
      return runLocalRuleParser(trimmed, now, input);
    }

    const json = (await res.json()) as unknown;
    const validated = validateClientParseResponse(json);
    if (!validated.ok) {
      return runLocalRuleParser(trimmed, now, input);
    }

    if (validated.data.intent === "reject") {
      return { kind: "rejected", response: validated.data };
    }

    return { kind: "parsed", response: validated.data, mode: "backend" };
  } catch {
    // Offline or timeout -> seamless local rule fallback with dates, clean titles & guardrails
    return runLocalRuleParser(trimmed, now, input);
  } finally {
    clearTimeout(timer);
  }
}

function runLocalRuleParser(
  trimmed: string,
  now: Date,
  input: {
    language: LanguageMode;
    timezone: string;
    openTasks: OpenTaskRef[];
  }
): AiParseOutcome {
  const mockRes = parseTranscriptMock({
    transcript: trimmed,
    now,
    timezone: input.timezone,
    language: input.language,
    openTasks: input.openTasks.slice(0, 50),
  });

  if (mockRes.intent === "reject") {
    return { kind: "rejected", response: mockRes };
  }
  return { kind: "parsed", response: mockRes, mode: "mock" };
}
