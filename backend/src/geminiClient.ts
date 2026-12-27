import type {Metering,UsageMetadata} from "./monitoring.js";
import { GEMINI_RESPONSE_JSON_SCHEMA, type ParseRequest } from "./schema.js";
import { audioInstructions, audioResponseSchema } from "./audio.js";
import { BUBBLE_AI_SYSTEM_PROMPT, buildUserPrompt } from "./prompt.js";

export interface GeminiClientConfig {
  meter?:Metering;
  apiKey: string;
  model?: string;
  endpointBase?: string;
}

export type GeminiCallResult =
  | { kind: "json"; data: unknown }
  | { kind: "safety_blocked" }
  | { kind: "invalid_json" }
  | { kind: "timeout" }
  | { kind: "upstream_error"; statusCode?: number };

export interface LlmClient {
  parseVoiceTranscript(
    req: ParseRequest & { audio?: string },
    options: { timeoutMs: number; isRetry: boolean }
  ): Promise<GeminiCallResult>;
}

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_ENDPOINT_BASE =
  "https://generativelanguage.googleapis.com/v1beta/models";

interface GeminiApiResponse {
  usageMetadata?:UsageMetadata;
  promptFeedback?: {
    blockReason?: string;
  };
  candidates?: Array<{
    finishReason?: string;
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
  }
  return trimmed;
}

export function createGeminiClient(config: GeminiClientConfig): LlmClient {
  const model = config.model?.trim() || DEFAULT_MODEL;
  const endpointBase = (
    config.endpointBase?.trim() || DEFAULT_ENDPOINT_BASE
  ).replace(/\/$/, "");

  return {
    async parseVoiceTranscript(
      req: ParseRequest & { audio?: string },
      { timeoutMs, isRetry }
    ): Promise<GeminiCallResult> {
      if (timeoutMs <= 50) {
        return { kind: "timeout" };
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const url = `${endpointBase}/${encodeURIComponent(model)}:generateContent`;

        const body = {
          systemInstruction: {
            parts: [{ text: req.audio ? audioInstructions : BUBBLE_AI_SYSTEM_PROMPT }],
          },
          contents: [
            {
              role: "user",
              parts: [
                ...(req.audio ? [{ inlineData: { mimeType: "audio/wav", data: req.audio } }] : []),
                { text: buildUserPrompt(req, isRetry) },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            topP: 0.9,
            maxOutputTokens: 2048,
            responseMimeType: "application/json",
            responseSchema: req.audio ? audioResponseSchema : GEMINI_RESPONSE_JSON_SCHEMA,
            ...(model.startsWith("gemini-2.5")
              ? { thinkingConfig: { thinkingBudget: 0 } }
              : model.startsWith("gemini-3")
              ? { thinkingConfig: { thinkingLevel: req.audio ? "LOW" : "MINIMAL" } }
              : {}),
          },
        };

        config.meter?.(model);
        const response = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            // Pass API key in header rather than URL query string so it never appears in URL logs
            "x-goog-api-key": config.apiKey,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        if (!response.ok) {
          return { kind: "upstream_error", statusCode: response.status };
        }

        const payload = (await response.json()) as GeminiApiResponse;
        if(payload.usageMetadata)config.meter?.(model,payload.usageMetadata);

        if (payload.promptFeedback?.blockReason) {
          return { kind: "safety_blocked" };
        }

        const candidate = payload.candidates?.[0];
        if (!candidate) {
          return { kind: "invalid_json" };
        }

        if (
          candidate.finishReason === "SAFETY" ||
          candidate.finishReason === "PROHIBITED_CONTENT" ||
          candidate.finishReason === "RECITATION"
        ) {
          return { kind: "safety_blocked" };
        }

        const rawText = candidate.content?.parts?.map(part => part.text ?? "").join("");
        if (typeof rawText !== "string" || rawText.trim().length === 0) {
          return { kind: "invalid_json" };
        }

        try {
          const parsed = JSON.parse(stripJsonFences(rawText)) as unknown;
          return { kind: "json", data: parsed };
        } catch {
          return { kind: "invalid_json" };
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return { kind: "timeout" };
        }
        return { kind: "upstream_error" };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
