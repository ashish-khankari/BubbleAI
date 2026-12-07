import { createConfigurableVerifier } from "./appCheck.js";
import { createGeminiClient } from "./geminiClient.js";
import { createCoreHandler } from "./handler.js";
import { InMemoryRateLimitStore } from "./rateLimiter.js";

/**
 * Cloudflare Workers adapter for the exact same framework-agnostic core handler.
 * Demonstrates zero lock-in to Firebase Cloud Functions.
 */
export interface WorkerEnv {
  GEMINI_API_KEY: string;
  GEMINI_MODEL?: string;
  ALLOWED_ORIGINS?: string;
  ALLOW_UNVERIFIED_DEV?: string;
}

const workerRateLimiter = new InMemoryRateLimitStore();

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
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

    const rawBody = request.method === "POST" ? await request.text() : "";

    const handler = createCoreHandler({
      llmClient: createGeminiClient({
        apiKey: env.GEMINI_API_KEY,
        model: env.GEMINI_MODEL || "gemini-3.5-flash-lite",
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
      rawBody,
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
