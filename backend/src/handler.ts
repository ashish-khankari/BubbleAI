import { AudioRequestSchema, MAX_AUDIO_REQUEST_BYTES } from "./audio.js";
import { ParseRequestSchema, type ParseResponse } from "./schema.js";
import {
  makeRejectResponse,
  runServerPreGuardrails,
  validateAndSanitizeModelOutput,
} from "./guardrails.js";
import type { LlmClient } from "./geminiClient.js";
import {
  isValidInstallId,
  type RateLimitStore,
} from "./rateLimiter.js";
import { getHeader, type AppIntegrityVerifier } from "./appCheck.js";

export const MAX_REQUEST_BYTES = 16 * 1024; // 16 KB
export const REQUEST_TIMEOUT_MS = 8_000; // 8 seconds (covers cold TLS + 1 retry if needed)

export interface CoreHttpRequest {
  method: string;
  headers: Record<string, string | undefined>;
  rawBody: string;
  audioRequest?: boolean;
}

export interface CoreHttpResponse {
  status: number;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/**
 * Privacy-preserving structured log entry.
 * STRICT RULE: NEVER include transcript, task titles, notes, or user identifiers.
 */
export interface SafeLogEntry {
  ts: string;
  status: number;
  code: string;
  intent?: string;
  latency_ms: number;
}

export interface CoreHandlerDeps {
  llmClient: LlmClient;
  rateLimiter: RateLimitStore;
  integrityVerifier: AppIntegrityVerifier;
  allowedOrigins?: string[];
  timeoutMs?: number;
  now?: () => number;
  logger?: (entry: SafeLogEntry) => void;
}

function defaultSafeLogger(entry: SafeLogEntry): void {
  // Intentionally logs only status codes, error codes, intent enum, and latency.
  console.log(JSON.stringify(entry));
}

function buildCorsHeaders(
  origin: string | undefined,
  allowedOrigins: string[]
): Record<string, string> {
  const base: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };

  if (origin && allowedOrigins.length > 0 && allowedOrigins.includes(origin)) {
    base["Access-Control-Allow-Origin"] = origin;
    base["Vary"] = "Origin";
    base["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    base["Access-Control-Allow-Headers"] =
      "Content-Type, Authorization, X-Install-Id, X-Firebase-AppCheck, X-Request-Id, X-Local-Day";
    base["Access-Control-Max-Age"] = "3600";
  }

  return base;
}

/**
 * Framework-agnostic core request handler for Bubble AI voice parsing.
 * Can be mounted directly in Firebase Cloud Functions, Cloudflare Workers, or Node HTTP.
 */
export function createCoreHandler(deps: CoreHandlerDeps) {
  const allowedOrigins = deps.allowedOrigins ?? [];
  const timeoutMs = deps.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const now = deps.now ?? (() => Date.now());
  const log = deps.logger ?? defaultSafeLogger;

  return async function handleParseRequest(
    req: CoreHttpRequest
  ): Promise<CoreHttpResponse> {
    const startMs = now();
    const origin = getHeader(req.headers, "origin");
    const headers = buildCorsHeaders(origin, allowedOrigins);

    const respond = (
      status: number,
      code: string,
      body: Record<string, unknown>,
      extraHeaders?: Record<string, string>,
      intent?: string
    ): CoreHttpResponse => {
      log({
        ts: new Date(now()).toISOString(),
        status,
        code,
        ...(intent ? { intent } : {}),
        latency_ms: Math.max(0, now() - startMs),
      });
      return {
        status,
        headers: { ...headers, ...(extraHeaders ?? {}) },
        body,
      };
    };

    // Reject browser origins outside allowlist if allowlist is configured
    if (
      origin &&
      allowedOrigins.length > 0 &&
      !allowedOrigins.includes(origin)
    ) {
      return respond(403, "cors_origin_denied", {
        error: "origin_not_allowed",
      });
    }

    if (req.method === "OPTIONS") {
      return respond(204, "cors_preflight", {});
    }

    if (req.method !== "POST") {
      return respond(405, "method_not_allowed", {
        error: "method_not_allowed",
      });
    }

    // Check payload byte length (UTF-8 safe in both Node & Workers)
    const byteLength = new TextEncoder().encode(req.rawBody).byteLength;
    if (byteLength > (req.audioRequest ? MAX_AUDIO_REQUEST_BYTES : MAX_REQUEST_BYTES)) {
      return respond(413, "payload_too_large", {
        error: "payload_too_large",
      });
    }

    // 1. Verify Play Integrity / Firebase App Check
    const integrity = await deps.integrityVerifier.verify(req.headers);
    if (!integrity.valid) {
      return respond(401, integrity.reason ?? "unauthorized_app", {
        error: "unauthorized_client",
      });
    }

    // 2. Validate install ID & apply rate limit (30/hr, 200/day)
    const installId = getHeader(req.headers, "x-install-id");
    if (!isValidInstallId(installId)) {
      return respond(400, "invalid_install_id", {
        error: "missing_or_invalid_install_id",
      });
    }

    const rateDecision = await deps.rateLimiter.checkAndConsume(
      installId,
      now()
    );
    if (!rateDecision.allowed) {
      return respond(
        429,
        `rate_limited_${rateDecision.limitType ?? "quota"}`,
        {
          error: "rate_limit_exceeded",
          retry_after_seconds: rateDecision.retryAfterSeconds ?? 60,
        },
        {
          "Retry-After": String(rateDecision.retryAfterSeconds ?? 60),
        }
      );
    }

    // 3. Parse JSON body & validate request schema
    let rawJson: unknown;
    try {
      rawJson = JSON.parse(req.rawBody);
    } catch {
      return respond(400, "invalid_json_body", {
        error: "invalid_json",
      });
    }

    const reqParsed = (req.audioRequest ? AudioRequestSchema : ParseRequestSchema).safeParse(rawJson);
    if (!reqParsed.success) {
      return respond(400, "invalid_request_schema", {
        error: "invalid_request",
      });
    }

    const parseReq = reqParsed.data;
    if (parseReq.purpose === "due_only") {
      parseReq.open_tasks = [];
      delete parseReq.recent_task_id;
    }
    if (parseReq.recent_task_id && !parseReq.open_tasks.some(task=>task.id===parseReq.recent_task_id)) {
      delete parseReq.recent_task_id;
    }

    // 4. Deterministic pre-guardrails (empty, >300 chars, obvious prompt injection / unsafe / code)
    const preRejected = req.audioRequest ? null : runServerPreGuardrails(parseReq.transcript);
    if (preRejected) {
      return respond(
        200,
        `pre_guardrail_${preRejected.reject_reason ?? "reject"}`,
        preRejected as unknown as Record<string, unknown>,
        undefined,
        preRejected.intent
      );
    }

    // 5. Call Gemini with strict Zod validation + retry ONCE on schema failure
    const deadlineMs = startMs + (req.audioRequest && !deps.timeoutMs ? 15_000 : timeoutMs);
    let lastErrorCode = "ai_unavailable";

    for (let attempt = 0; attempt < (req.audioRequest ? 1 : 2); attempt++) {
      const remainingMs = deadlineMs - now();
      if (remainingMs <= 100) {
        lastErrorCode = "timeout";
        break;
      }

      // Reserve enough time on first attempt so retry is feasible if schema fails fast
      const callTimeoutMs =
        attempt === 0 && !req.audioRequest ? Math.min(remainingMs, timeoutMs - 200) : remainingMs;

      const llmResult = await deps.llmClient.parseVoiceTranscript(parseReq, {
        timeoutMs: callTimeoutMs,
        isRetry: attempt === 1,
      });

      if (llmResult.kind === "safety_blocked") {
        const rejected: ParseResponse = makeRejectResponse("unsafe", 0.99);
        return respond(
          200,
          "model_safety_block",
          rejected as unknown as Record<string, unknown>,
          undefined,
          rejected.intent
        );
      }

      if (llmResult.kind === "timeout") {
        lastErrorCode = "upstream_timeout";
        break;
      }

      if (llmResult.kind === "upstream_error") {
        lastErrorCode = `upstream_http_${llmResult.statusCode ?? "err"}`;
        break;
      }

      if (llmResult.kind === "invalid_json") {
        lastErrorCode = "model_invalid_json";
        continue; // retry once
      }

      let transcript: string | undefined;
      let assistant:unknown;
      if (req.audioRequest) {
        const spoken = (llmResult.data as { transcript?: unknown } | null)?.transcript;
        if (typeof spoken !== "string") {
          lastErrorCode = "missing_transcript";
          break;
        }
        assistant=(llmResult.data as {assistant?:unknown}).assistant;
        transcript = spoken.trim();
        const rejection = runServerPreGuardrails(transcript);
        if (rejection) return respond(200, "speech_rejected", { ...rejection }, undefined, "reject");
      }

      const reqNowMs = Date.parse(parseReq.now_iso);
      const validated = validateAndSanitizeModelOutput(
        llmResult.data,
        parseReq.open_tasks,
        Number.isNaN(reqNowMs) ? undefined : reqNowMs
      );

      if (validated.ok) {
        const result = validated.data;
        if(transcript&&result.intent==="reject"&&result.reject_reason==="not_a_task"&&typeof assistant==="string"&&["memory","move","brief","follow"].includes(assistant)){
          return respond(200,"tool_review",{intent:"assistant",assistant,transcript});
        }
        if (parseReq.purpose === "due_only" && result.intent !== "reject" &&
            (result.intent !== "create_task" || result.tasks.length !== 1 || !result.tasks[0].due)) {
          lastErrorCode = "invalid_time_expression";
          continue;
        }
        return respond(
          200,
          attempt === 0 ? "ok" : "ok_after_retry",
          { ...validated.data, ...(transcript ? { transcript } : {}),
            ...(transcript&&assistant==="after_save"&&result.intent==="create_task"&&result.tasks.length===1?{followUp:true}:{}) },
          undefined,
          validated.data.intent
        );
      }

      lastErrorCode = validated.error;
      // Continue loop to retry ONCE on Zod/semantic validation failure
    }

    // Fallback: notify client to save as "needs review" after local guardrail check
    const status = lastErrorCode === "upstream_timeout" || lastErrorCode === "timeout" ? 504 : 502;
    return respond(status, lastErrorCode, {
      error: lastErrorCode,
      fallback: "needs_review",
    });
  };
}
