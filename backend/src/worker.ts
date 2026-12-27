import { createConfigurableVerifier } from "./appCheck.js";
import { createGeminiClient } from "./geminiClient.js";
import { MAX_AUDIO_REQUEST_BYTES } from "./audio.js";
import { MAX_REQUEST_BYTES, createCoreHandler } from "./handler.js";
import { renderPrivacyPolicyHtml, renderTermsHtml } from "./legalPages.js";
import { InMemoryRateLimitStore } from "./rateLimiter.js";
import {identity,meter,type Namespace,type Tool} from "./access.js";
import {requestSchema,generate} from "./assistant.js";
export {UsageLedger} from "./access.js";

/**
 * Cloudflare Workers adapter for the exact same framework-agnostic core handler.
 * Demonstrates zero lock-in to Firebase Cloud Functions.
 */
export interface WorkerEnv {
  USAGE?: Namespace;
  FIREBASE_PROJECT?: string;
  PREMIUM_TEST_UID_SHA256?: string;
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
    const assistant=path==="/assist";
    let rawBody = "";
    if (request.method === "POST" && request.body) {
      const limit = assistant ? 3100000 : audioRequest ? MAX_AUDIO_REQUEST_BYTES : MAX_REQUEST_BYTES;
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

    let charge: ReturnType<typeof meter>|undefined;
    if(request.method==="POST" && (env.USAGE || assistant || path==="/access")){
      if(!env.USAGE||!env.FIREBASE_PROJECT)return Response.json({error:"configuration"},{status:503});
      const person=await identity(request,env.FIREBASE_PROJECT,env.PREMIUM_TEST_UID_SHA256).catch(()=>null);
      if(!person)return Response.json({error:"session"},{status:401});
      charge=meter(env.USAGE,person,request);
      let data:unknown;
      try {data=JSON.parse(rawBody)} catch {return Response.json({error:"invalid"},{status:400})}
      if(path==="/access")return Response.json(await charge((data as {start?:boolean})?.start===true?"start":"status"),{headers:{"cache-control":"no-store"}});
      if(!assistant&&!audioRequest&&path!=="/parseVoice")return Response.json({error:"route"},{status:404});
      const input=assistant?requestSchema.safeParse(data):null;
      if(input&&!input.success)return Response.json({error:"invalid"},{status:400});
      const tool:Tool=input?.data?.tool??(audioRequest?"voice":"text");
      const status=await charge("reserve",tool);
      if(status.error)return Response.json(status,{status:status.error==="duplicate"?409:429,headers:{
        "x-voice-left":String(status.remaining.voice),"x-access-reset":String(status.reset),"x-access-now":String(status.now)}});
      if(input?.success){
        try {
          const result=await generate(input.data,env.GEMINI_API_KEY,env.GEMINI_MODEL);
          return Response.json({result,access:await charge("finish")},{headers:{"cache-control":"no-store"}});
        } catch {
          await charge("release");
          return Response.json({error:"unavailable"},{status:502});
        }
      }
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

    if(charge){
      const useful=result.status===200&&result.body.intent&&result.body.intent!=="reject"&&result.body.intent!=="assistant"&&!result.body.needs_clarification;
      const state=await charge(useful?"finish":"release");
      result.headers["x-voice-left"]=String(state.remaining.voice);
      result.headers["x-access-reset"]=String(state.reset);
      result.headers["x-access-now"]=String(state.now);
    }
    return new Response(
      result.status === 204 ? null : JSON.stringify(result.body),
      {
        status: result.status,
        headers: result.headers,
      }
    );
  },
};
