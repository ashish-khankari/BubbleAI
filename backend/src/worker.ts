import {verifyApp} from "./attestation.js";
import {measure,operation,report,type Metering,type MonitorConfig,type Operation} from "./monitoring.js";
export {Operations} from "./monitoring.js";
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
export interface WorkerEnv extends MonitorConfig {
  FIREBASE_ANDROID_APP_ID?:string;
  EDGE_LIMIT?: {limit(input:{key:string}):Promise<{success:boolean}>};
  USAGE?: Namespace;
  FIREBASE_PROJECT?: string;
  PREMIUM_TEST_UID_SHA256?: string;
  GEMINI_API_KEY: string;
  GEMINI_MODEL?: string;
  GEMINI_AUDIO_MODEL?: string;
  ALLOWED_ORIGINS?: string;
  SUPPORT_EMAIL?: string;
}

const workerRateLimiter = new InMemoryRateLimitStore();

type Background={waitUntil(p:Promise<unknown>):void};
type Dependencies={verify:typeof verifyApp;identify:typeof identity};

export function createWorker(deps:Dependencies){
  return {
    async fetch(request:Request,env:WorkerEnv,ctx?:Background):Promise<Response>{
      const started=Date.now();
      const op=operation(new URL(request.url).pathname.replace(/\/+$/,""));
      let response:Response;
      try{
        response=await serve(request,env,deps,op);
      }catch{
        op.reason="service_failure";
        response=Response.json({error:"unavailable"},{status:503});
      }
      if(request.method==="POST"){
        op.status=response.status;
        op.latencyMs=Date.now()-started;
        op.failures=op.status>=500?1:0;
        const pending=report(env,op);
        if(ctx)ctx.waitUntil(pending);else await pending;
        response.headers.set("Cache-Control","no-store");
      }
      return response;
    }
  };
}
export default createWorker({verify:verifyApp,identify:identity});

async function serve(request:Request,env:WorkerEnv,deps:Dependencies,op:Operation):Promise<Response> {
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

    const deny=(status:number,reason:string)=>{
      op.reason=reason;
      return Response.json({error:reason},{status});
    };
    if(op.route==="other")return deny(404,"route");
    const origin=request.headers.get("Origin");
    if(origin&&!(env.ALLOWED_ORIGINS||"").split(",").map(v=>v.trim()).includes(origin))return deny(403,"origin");
    if(request.method==="OPTIONS"){
      return new Response(null,{status:204,headers:{
        "Access-Control-Allow-Origin":origin||"null","Vary":"Origin","Access-Control-Allow-Methods":"POST, OPTIONS",
        "Access-Control-Allow-Headers":"Content-Type, Authorization, X-Install-Id, X-Firebase-AppCheck, X-Request-Id, X-Local-Day"
      }});
    }
    if(request.method!=="POST")return deny(405,"method");
    if(!env.USAGE||!env.FIREBASE_PROJECT||!env.FIREBASE_ANDROID_APP_ID)return deny(503,"configuration");
    // A loose per-location burst limit before JWT verification, body reads or storage.
    // The durable allowance below is independent of the network customers share.
    const address=request.headers.get("CF-Connecting-IP");
    if(address && env.EDGE_LIMIT && !(await env.EDGE_LIMIT.limit({key:address})).success){
      return deny(429,"burst");
    }
    const verified=await deps.verify(request,env.FIREBASE_ANDROID_APP_ID);
    if(!verified)return deny(401,"app_verification");
    const person=await deps.identify(request,env.FIREBASE_PROJECT,env.PREMIUM_TEST_UID_SHA256).catch(()=>null);
    if(!person)return deny(401,"session");
    const headers:Record<string,string>={};
    const install=request.headers.get("x-install-id")||"";
    if(!/^[a-zA-Z0-9_-]{8,64}$/.test(install))return deny(400,"install");
    headers["x-install-id"]=install;
    if(origin)headers.origin=origin;
    const charge=meter(env.USAGE,person,request);
    const usage:Metering=(model,metadata)=>measure(op,model,metadata);
    const audioRequest = path === "/parseAudio";
    const assistant=path==="/assist";
    let rawBody = "";
    if (request.method === "POST" && request.body) {
      const limit = op.route==="access"?1024:assistant ? 3100000 : audioRequest ? MAX_AUDIO_REQUEST_BYTES : MAX_REQUEST_BYTES;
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

    let data:unknown;
    try {data=JSON.parse(rawBody)} catch {return deny(400,"invalid")}
    if(path==="/access"){
      const start=(data as {start?:boolean})?.start===true;
      const snapshot=await charge(start?"start":"status");
      op.role=snapshot.testPremium?"test":snapshot.role;
      return Response.json(snapshot);
    }
    const input=assistant?requestSchema.safeParse(data):null;
    if(input&&!input.success)return deny(400,"invalid");
    const tool:Tool=input?.data?.tool??(audioRequest?"voice":"text");
    op.tool=tool;
    const status=await charge("reserve",tool);
    op.role=status.testPremium?"test":status.role;
    if(status.error){
      op.reason=status.error;
      return Response.json(status,{status:status.error==="duplicate"?409:429,headers:{
        "x-voice-left":String(status.remaining.voice),"x-access-reset":String(status.reset),"x-access-now":String(status.now)}});
    }
    if(input?.success){
      try{
        const result=await generate(input.data,env.GEMINI_API_KEY,env.GEMINI_MODEL,usage);
        return Response.json({result,access:await charge("finish")});
      }catch{
        await charge("release");
        return deny(502,"assistant_failure");
      }
    }
    const handler = createCoreHandler({
      llmClient: createGeminiClient({
        apiKey: env.GEMINI_API_KEY, meter:usage,
        model: audioRequest
          ? env.GEMINI_AUDIO_MODEL || "gemini-3.1-flash-lite"
          : env.GEMINI_MODEL || "gemini-3.5-flash-lite",
      }),
      rateLimiter: workerRateLimiter,
      // The Worker verified the token before reading any body or reserving usage.
      integrityVerifier:{verify:async()=>({valid:verified})},
      logger:entry=>{op.reason=entry.code},
      allowedOrigins: (env.ALLOWED_ORIGINS || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    });

    const result = await handler({
      method: request.method,
      headers,
      rawBody, audioRequest,
    }).catch(async()=>{await charge("release");throw Error("parse")});

    {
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
}
