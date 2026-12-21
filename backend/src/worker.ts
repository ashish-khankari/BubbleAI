import { createConfigurableVerifier } from "./appCheck.js";
import { createGeminiClient } from "./geminiClient.js";
import { MAX_AUDIO_REQUEST_BYTES } from "./audio.js";
import { MAX_REQUEST_BYTES, createCoreHandler } from "./handler.js";
import { renderPrivacyPolicyHtml, renderTermsHtml } from "./legalPages.js";
import { InMemoryRateLimitStore } from "./rateLimiter.js";

/**
 * Cloudflare Workers adapter for the exact same framework-agnostic core handler.
 * Demonstrates zero lock-in to Firebase Cloud Functions.
 */
export interface WorkerEnv {
  GEMINI_API_KEY: string;
  GEMINI_MODEL?: string;
  GEMINI_AUDIO_MODEL?: string;
  ALLOWED_ORIGINS?: string;
  ALLOW_UNVERIFIED_DEV?: string;
  SUPPORT_EMAIL?: string;
}

const workerRateLimiter = new InMemoryRateLimitStore();

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (request.method === "GET" && (path === "/" || path === "/health")) {
      return new Response(
        JSON.stringify({
          ok: true,
          service: "bubble-ai-backend",
          model: env.GEMINI_MODEL || "gemini-3.5-flash-lite",
          audioModel: env.GEMINI_AUDIO_MODEL || "gemini-3.1-flash-lite",
          legal: {
            privacy: `${url.origin}/privacy`,
            terms: `${url.origin}/terms`,
          },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    if (
      request.method === "GET" &&
      (path === "/privacy" || path === "/privacy-policy")
    ) {
      return new Response(renderPrivacyPolicyHtml(env.SUPPORT_EMAIL), {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=3600",
        },
      });
    }

    if (
      request.method === "GET" &&
      (path === "/terms" || path === "/terms-and-conditions")
    ) {
      return new Response(renderTermsHtml(env.SUPPORT_EMAIL), {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=3600",
        },
      });
    }

    if (!env.GEMINI_API_KEY) {
      return new Response(JSON.stringify({ error: "server_misconfigured" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    const headers: Record<string, string | undefined> = {};
    request.headers.forEach((value, key) => {
      headers[key] = value;
    });

    const audioRequest = path === "/parseAudio";
    let rawBody = "";
    if (request.method === "POST" && request.body) {
      const limit = audioRequest ? MAX_AUDIO_REQUEST_BYTES : MAX_REQUEST_BYTES;
      const reader = request.body.getReader();
      const decoder = new TextDecoder();
      let size = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) {
          await reader.cancel();
          return Response.json({ error: "payload_too_large" }, { status: 413 });
        }
        rawBody += decoder.decode(value, { stream: true });
      }
      rawBody += decoder.decode();
    }

    const handler = createCoreHandler({
      llmClient: createGeminiClient({
        apiKey: env.GEMINI_API_KEY,
        model: audioRequest
          ? env.GEMINI_AUDIO_MODEL || "gemini-3.1-flash-lite"
          : env.GEMINI_MODEL || "gemini-3.5-flash-lite",
      }),
      rateLimiter: workerRateLimiter,
      integrityVerifier: createConfigurableVerifier({
        allowUnverifiedDev: env.ALLOW_UNVERIFIED_DEV === "true",
        // Plug in Firebase App Check JWKS verification or Play Integrity server API here
      }),
      allowedOrigins: (env.ALLOWED_ORIGINS || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    });

    const result = await handler({
      method: request.method,
      headers,
      rawBody, audioRequest,
    });

    return new Response(
      result.status === 204 ? null : JSON.stringify(result.body),
      {
        status: result.status,
        headers: result.headers,
      }
    );
  },
};
