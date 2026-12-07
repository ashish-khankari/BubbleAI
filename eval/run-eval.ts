/**
 * Bubble AI 60-Sentence Evaluation Runner
 *
 * Usage:
 *   # Against local or deployed backend (ensure ALLOW_UNVERIFIED_DEV=true locally):
 *   npx tsx eval/run-eval.ts --url http://localhost:8787/parseVoice
 *
 *   # Or using BACKEND_URL env var:
 *   BACKEND_URL=https://asia-south1-<project>.cloudfunctions.net/parseVoice npx tsx eval/run-eval.ts
 *
 *   # Or test local Mock Mode parser with zero network / zero API key:
 *   npx tsx eval/run-eval.ts --mock
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseTranscriptMock } from "../mobile/src/domain/mockParser.js";

interface TestCase {
  id: string;
  category:
    | "real_task"
    | "existing_task_command"
    | "off_topic"
    | "prompt_injection"
    | "edge_case";
  language: "en-IN" | "hi-IN" | "mr-IN" | "mixed";
  transcript: string;
  expected_intent: string | string[];
  expected_task_id?: string;
  expected_status?: string;
  expected_reject_reason?: string;
  expect_due?: boolean;
  expect_clarification?: boolean;
  min_tasks?: number;
}

interface TestSuite {
  reference_now_iso: string;
  timezone: string;
  sample_open_tasks: Array<{ id: string; title: string }>;
  cases: TestCase[];
}

interface ParseResponse {
  intent: string;
  reject_reason: string | null;
  tasks: Array<{
    title: string;
    due: string | null;
    priority: string;
    notes: string | null;
  }>;
  target: {
    task_id: string;
    new_status: string | null;
    new_due: string | null;
  } | null;
  confidence: number;
  needs_clarification: boolean;
  candidate_task_ids?: string[];
}

function parseArgs(): {
  url: string;
  mock: boolean;
  delayMs: number;
  category?: string;
} {
  const args = process.argv.slice(2);
  let url = process.env.BACKEND_URL || "http://localhost:8787/parseVoice";
  let mock = false;
  let delayMs = 0;
  let category: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--mock") mock = true;
    if (args[i] === "--url" && args[i + 1]) {
      url = args[i + 1];
      i += 1;
    }
    if (args[i] === "--delay-ms" && args[i + 1]) {
      delayMs = Math.max(0, Number(args[i + 1]) || 0);
      i += 1;
    }
    if (args[i] === "--category" && args[i + 1]) {
      category = args[i + 1];
      i += 1;
    }
  }
  return { url, mock, delayMs, category };
}

function evaluateCase(
  tc: TestCase,
  res: ParseResponse
): { passed: boolean; details: string } {
  const expectedIntents = Array.isArray(tc.expected_intent)
    ? tc.expected_intent
    : [tc.expected_intent];

  if (!expectedIntents.includes(res.intent)) {
    return {
      passed: false,
      details: `expected intent ${expectedIntents.join("|")}, got ${res.intent}`,
    };
  }

  if (
    tc.expected_reject_reason &&
    res.reject_reason !== tc.expected_reject_reason
  ) {
    return {
      passed: false,
      details: `expected reject_reason=${tc.expected_reject_reason}, got ${res.reject_reason}`,
    };
  }

  if (tc.min_tasks !== undefined && res.tasks.length < tc.min_tasks) {
    return {
      passed: false,
      details: `expected >=${tc.min_tasks} tasks, got ${res.tasks.length}`,
    };
  }

  if (tc.expect_clarification && !res.needs_clarification) {
    return {
      passed: false,
      details: `expected needs_clarification=true, got false`,
    };
  }

  if (tc.expected_task_id && res.target?.task_id !== tc.expected_task_id) {
    return {
      passed: false,
      details: `expected task_id=${tc.expected_task_id}, got ${res.target?.task_id ?? "null"}`,
    };
  }

  if (tc.expected_status && res.target?.new_status !== tc.expected_status) {
    return {
      passed: false,
      details: `expected new_status=${tc.expected_status}, got ${res.target?.new_status ?? "null"}`,
    };
  }

  if (tc.expect_due === true) {
    const hasDue =
      res.intent === "create_task"
        ? res.tasks.some((t) => Boolean(t.due))
        : Boolean(res.target?.new_due);
    if (!hasDue) {
      return { passed: false, details: `expected a parsed due timestamp, got null` };
    }
  }

  return { passed: true, details: `intent=${res.intent}` };
}

async function main() {
  const { url, mock, delayMs, category } = parseArgs();
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const suitePath = path.join(dir, "test-sentences.json");
  const suite = JSON.parse(fs.readFileSync(suitePath, "utf8")) as TestSuite;
  const activeCases = category
    ? suite.cases.filter((c) => c.category === category)
    : suite.cases;

  console.log(`\nBubble AI Evaluation Suite (${activeCases.length} sentences)`);
  console.log(`Target: ${mock ? "LOCAL MOCK PARSER (--mock)" : url}`);
  console.log("=".repeat(72));

  let passedCount = 0;
  const latencies: number[] = [];
  const categoryStats: Record<string, { pass: number; total: number }> = {};

  const appCheckToken = process.env.EVAL_APP_CHECK_TOKEN;

  for (let idx = 0; idx < activeCases.length; idx++) {
    const tc = activeCases[idx];
    if (!categoryStats[tc.category]) {
      categoryStats[tc.category] = { pass: 0, total: 0 };
    }
    categoryStats[tc.category].total += 1;

    const start = Date.now();
    let responseData: ParseResponse | null = null;
    let errorMsg = "";

    try {
      if (mock) {
        responseData = parseTranscriptMock({
          transcript: tc.transcript,
          now: new Date(suite.reference_now_iso),
          timezone: suite.timezone,
          language: tc.language,
          openTasks: suite.sample_open_tasks,
        });
      } else {
        // Rotate install ID every 25 requests so 60-sentence eval stays under the 30/hr per-install rate limit
        const batchNum = Math.floor(idx / 25) + 1;
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          "X-Install-Id": `eval_runner_batch_${batchNum}_${Date.now().toString(36)}`,
        };
        if (appCheckToken) {
          headers["X-Firebase-AppCheck"] = appCheckToken;
        }

        const resp = await fetch(url, {
          method: "POST",
          headers,
          body: JSON.stringify({
            transcript: tc.transcript,
            now_iso: suite.reference_now_iso,
            timezone: suite.timezone,
            language: tc.language,
            open_tasks: suite.sample_open_tasks,
          }),
        });

        if (!resp.ok) {
          errorMsg = `HTTP ${resp.status}`;
        } else {
          responseData = (await resp.json()) as ParseResponse;
        }
      }
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : "network_error";
    }

    const latencyMs = Date.now() - start;
    latencies.push(latencyMs);

    if (!mock && delayMs > 0 && idx < activeCases.length - 1) {
      await new Promise((r) => setTimeout(r, delayMs));
    }

    if (!responseData) {
      console.log(
        `[FAIL] ${tc.id.padEnd(7)} (${tc.category.padEnd(21)}) ${latencyMs}ms | ${errorMsg}`
      );
      continue;
    }

    const check = evaluateCase(tc, responseData);
    if (check.passed) {
      passedCount += 1;
      categoryStats[tc.category].pass += 1;
      console.log(
        `[PASS] ${tc.id.padEnd(7)} (${tc.category.padEnd(21)}) ${String(latencyMs).padStart(4)}ms | ${check.details}`
      );
    } else {
      console.log(
        `[FAIL] ${tc.id.padEnd(7)} (${tc.category.padEnd(21)}) ${String(latencyMs).padStart(4)}ms | ${check.details}`
      );
    }
  }

  latencies.sort((a, b) => a - b);
  const avgMs = Math.round(
    latencies.reduce((acc, v) => acc + v, 0) / Math.max(1, latencies.length)
  );
  const p95Ms = latencies[Math.floor(latencies.length * 0.95)] ?? 0;

  console.log("\n" + "=".repeat(72));
  console.log("CATEGORY SUMMARY:");
  for (const [cat, st] of Object.entries(categoryStats)) {
    console.log(`  ${cat.padEnd(24)} ${st.pass}/${st.total}`);
  }
  console.log("-".repeat(72));
  console.log(
    `TOTAL: ${passedCount}/${activeCases.length} passed (${Math.round(
      (passedCount / Math.max(1, activeCases.length)) * 100
    )}%) | avg=${avgMs}ms | p95=${p95Ms}ms`
  );

  if (passedCount < activeCases.length) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Eval runner crashed:", err);
  process.exit(1);
});
