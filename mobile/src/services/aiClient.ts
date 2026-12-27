import {recordMetric} from "./monitoring";
import {sessionHeaders,refreshUsage} from "./assistant";
import {currentOwner} from "./cloud";
import Constants from "expo-constants";
import type { LanguageMode, OpenTaskRef, ParseResponse } from "../types";
import { formatIsoWithOffset } from "../domain/dateParser";
import { runLocalPreCheck } from "../domain/guardrails";
import { validateClientParseResponse } from "../domain/voiceSchema";
import { getOrCreateInstallId } from "./installId";

const CLIENT_TIMEOUT_MS = 25_000;

export function getConfiguredBackendUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_BACKEND_URL?.trim();
  if (fromEnv) return fromEnv;
  const fromExtra = (
    Constants.expoConfig?.extra as { backendUrl?: string } | undefined
  )?.backendUrl?.trim();
  return fromExtra ?? "";
}

export function isAiUnconfigured(): boolean {
  return getConfiguredBackendUrl().length === 0;
}

export type AiParseOutcome =
  | {
      kind: "parsed";
      response: ParseResponse;
      mode: "backend";
    }
  | {
      kind: "unavailable";
      reason: "offline" | "timeout" | "server_error" | "rate_limited";
    }
  | {
      kind: "rejected";
      response: ParseResponse;
    };

// Language interpretation happens exclusively on the server. An unavailable
// model produces a reviewable transcript, never a guessed time or action.
export async function parseVoiceTranscript(input: {
  transcript: string;
  language: LanguageMode;
  timezone: string;
  openTasks: OpenTaskRef[];
  now?: Date;
  recentTaskId?: string;
  purpose?: "command" | "due_only";
}): Promise<AiParseOutcome> {
  const owner=currentOwner();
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
  const unavailable = (reason: "server_error"|"rate_limited"|"timeout"|"offline"): AiParseOutcome => ({
    kind:"unavailable",reason,
  });
  if (!backendUrl) return unavailable("server_error");

  const refs = input.purpose === "due_only" ? [] : input.openTasks.slice(0,50);
  const payload = {
    transcript: trimmed,
    now_iso: formatIsoWithOffset(now, input.timezone),
    timezone: input.timezone || "Asia/Kolkata",
    language: input.language,
    purpose: input.purpose ?? "command",
    recent_task_id: refs.some(ref=>ref.id===input.recentTaskId) ? input.recentTaskId : undefined,
    open_tasks: refs.map((t) => ({
      id: t.id,
      title: t.title,
      ...(t.due !== undefined ? { due: t.due } : {}),
      ...(t.status !== undefined ? { status: t.status } : {}),
    })),
  };

  const controller = new AbortController();
  let timer:ReturnType<typeof setTimeout>|undefined;

  try {
    const installId = await getOrCreateInstallId();
    const headers = await sessionHeaders(owner);
    timer=setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);
    const res = await fetch(backendUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Install-Id": installId,
        ...headers,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (owner!==currentOwner())return unavailable("server_error");
    if(res.status>=500) recordMetric("ai_unavailable");
    if (!res.ok) return unavailable(res.status === 429 ? "rate_limited" : "server_error");
    const validated = validateClientParseResponse(await res.json(), refs);
    if (!validated.ok) return unavailable("server_error");

    if (validated.data.intent === "reject") {
      return { kind: "rejected", response: validated.data };
    }

    return { kind: "parsed", response: validated.data, mode: "backend" };
  } catch (error) {
    if(!(error instanceof Error && ["appcheck","session"].includes(error.message)))recordMetric("ai_unavailable");
    return unavailable(controller.signal.aborted ? "timeout" : "offline");
  } finally {
    clearTimeout(timer);
    refreshUsage();
  }
}
