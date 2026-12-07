import { initializeApp, getApps } from "firebase-admin/app";
import { getAppCheck } from "firebase-admin/app-check";
import { onRequest } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { createConfigurableVerifier } from "./appCheck.js";
import { createGeminiClient } from "./geminiClient.js";
import { createCoreHandler, MAX_REQUEST_BYTES } from "./handler.js";
import { InMemoryRateLimitStore } from "./rateLimiter.js";

const geminiApiKeySecret = defineSecret("GEMINI_API_KEY");

if (getApps().length === 0) {
  initializeApp();
}

const rateLimiter = new InMemoryRateLimitStore();

function parseAllowedOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Firebase Cloud Function (2nd Gen) HTTPS endpoint: POST /parseVoice
 *
 * Security notes:
 * - API key is injected at runtime from Firebase Secret Manager (`GEMINI_API_KEY`),
 *   NEVER bundled in app code or committed to git.
 * - Verifies Firebase App Check (backed by Play Integrity on Android) in production.
 * - Strict 10s infra ceiling / 5s handler SLA, 16KB body cap, zero transcript logging.
 */
export const parseVoice = onRequest(
  {
    region: "asia-south1", // Mumbai region for lowest latency to India testers
    timeoutSeconds: 10,
    memory: "256MiB",
    maxInstances: 20,
    secrets: [geminiApiKeySecret],
  },
  async (req, res) => {
    const apiKey = geminiApiKeySecret.value();
    if (!apiKey) {
      res.status(500).json({ error: "server_misconfigured" });
      return;
    }

    const allowUnverifiedDev = process.env.ALLOW_UNVERIFIED_DEV === "true";

    const integrityVerifier = createConfigurableVerifier({
      allowUnverifiedDev,
      verifyAppCheckToken: async (token: string) => {
        const claims = await getAppCheck().verifyToken(token);
        return Boolean(claims.appId);
      },
    });

    const coreHandler = createCoreHandler({
      llmClient: createGeminiClient({
        apiKey,
        model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
      }),
      rateLimiter,
      integrityVerifier,
      allowedOrigins: parseAllowedOrigins(process.env.ALLOWED_ORIGINS),
    });

    // Firebase parses req.rawBody as Buffer; fall back to JSON.stringify if already parsed
    let rawBody = "";
    if (Buffer.isBuffer(req.rawBody)) {
      if (req.rawBody.byteLength > MAX_REQUEST_BYTES) {
        res.status(413).json({ error: "payload_too_large" });
        return;
      }
      rawBody = req.rawBody.toString("utf8");
    } else if (typeof req.body === "string") {
      rawBody = req.body;
    } else if (req.body && typeof req.body === "object") {
      rawBody = JSON.stringify(req.body);
    }

    const flatHeaders: Record<string, string | undefined> = {};
    for (const [key, value] of Object.entries(req.headers)) {
      flatHeaders[key] = Array.isArray(value) ? value[0] : value;
    }

    const result = await coreHandler({
      method: req.method,
      headers: flatHeaders,
      rawBody,
    });

    for (const [k, v] of Object.entries(result.headers)) {
      res.setHeader(k, v);
    }
    if (result.status === 204) {
      res.status(204).send("");
      return;
    }
    res.status(result.status).json(result.body);
  }
);
