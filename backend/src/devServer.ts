import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createConfigurableVerifier } from "./appCheck.js";
import { createGeminiClient } from "./geminiClient.js";
import { createCoreHandler, MAX_REQUEST_BYTES } from "./handler.js";
import { InMemoryRateLimitStore } from "./rateLimiter.js";

/**
 * Minimal .env loader (avoids extra deps and NEVER logs loaded secret values).
 */
function loadLocalEnv(): void {
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(__dirname, "..", ".env"),
  ];
  const envPath = candidates.find((p) => fs.existsSync(p));
  if (!envPath) return;

  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadLocalEnv();

const port = Number(process.env.PORT || 8787);
const apiKey = process.env.GEMINI_API_KEY || "";
const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const allowUnverifiedDev = process.env.ALLOW_UNVERIFIED_DEV !== "false";

if (!apiKey) {
  console.error(
    "ERROR: GEMINI_API_KEY is not set. Create backend/.env from backend/.env.example or set GEMINI_API_KEY in your shell."
  );
  process.exit(1);
}

const rateLimiter = new InMemoryRateLimitStore();
const handler = createCoreHandler({
  llmClient: createGeminiClient({ apiKey, model }),
  rateLimiter,
  integrityVerifier: createConfigurableVerifier({
    allowUnverifiedDev,
  }),
  allowedOrigins: (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
});

const server = http.createServer(async (req, res) => {
  if (req.url === "/health" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "bubble-ai-backend", model }));
    return;
  }

  if (req.url !== "/parseVoice" && req.url !== "/") {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
    return;
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  let aborted = false;

  req.on("data", (chunk: Buffer) => {
    totalBytes += chunk.byteLength;
    if (totalBytes > MAX_REQUEST_BYTES) {
      aborted = true;
      res.writeHead(413, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "payload_too_large" }));
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });

  req.on("end", async () => {
    if (aborted) return;

    const rawBody = Buffer.concat(chunks).toString("utf8");
    const flatHeaders: Record<string, string | undefined> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      flatHeaders[k] = Array.isArray(v) ? v[0] : v;
    }

    const result = await handler({
      method: req.method || "GET",
      headers: flatHeaders,
      rawBody,
    });

    res.writeHead(result.status, result.headers);
    res.end(result.status === 204 ? "" : JSON.stringify(result.body));
  });
});

function getLanIpv4(): string | null {
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    for (const info of entries ?? []) {
      if (info.family === "IPv4" && !info.internal) {
        return info.address;
      }
    }
  }
  return null;
}

server.listen(port, "0.0.0.0", () => {
  const lanIp = getLanIpv4();
  console.log(
    JSON.stringify({
      event: "server_started",
      port,
      model,
      localEndpoint: `http://localhost:${port}/parseVoice`,
      ...(lanIp ? { lanEndpoint: `http://${lanIp}:${port}/parseVoice` } : {}),
      allowUnverifiedDev,
    })
  );
});
