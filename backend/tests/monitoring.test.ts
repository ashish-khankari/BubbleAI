import test from "node:test";
import assert from "node:assert/strict";
import worker, {type WorkerEnv} from "../src/worker.js";
import {accumulate,operation,measure,Operations} from "../src/monitoring.js";
import {stepAccess,day,type Ledger} from "../src/access.js";

test("meter counts retries, audio and thinking, retaining unknown prices",()=>{
  const o=operation("/parseAudio");
  measure(o,"gemini-3.1-flash-lite"); // failed attempt
  measure(o,"gemini-3.1-flash-lite");
  measure(o,"gemini-3.1-flash-lite",{promptTokenCount:100,candidatesTokenCount:20,
    thoughtsTokenCount:10,promptTokensDetails:[{modality:"AUDIO",tokenCount:70}]});
  assert.equal(o.nanoUsd,30*250+70*500+30*1500);
  measure(o,"gemini-3.5-flash-lite");
  measure(o,"gemini-3.5-flash-lite",{promptTokenCount:200,totalTokenCount:210});
  measure(o,"unknown");
  measure(o,"unknown",{promptTokenCount:10});
  assert.equal(o.nanoUsd,172500);
  assert.equal(o.calls,4);
  assert.equal(accumulate(undefined,o,{},Date.now()).summary.unpriced,2);
});

test("warnings fire once daily, reset at UTC midnight and throttle failure spikes",()=>{
  const start=Date.UTC(2026,11,19);
  const o={...operation("/assist"),calls:1,measured:1,nanoUsd:500000000,failures:1};
  const env={DAILY_AI_CALLS:"2"};
  let v=accumulate(undefined,o,env,start);
  assert.deepEqual(v.alarms,[]);
  v=accumulate(v.summary,o,env,start+1);
  assert.deepEqual(v.alarms,["daily_ai_calls","daily_estimated_cost"]);
  for(let i=2;i<6;i++){
    v=accumulate(v.summary,o,env,start+i);
    assert.deepEqual(v.alarms,i===4?["five_failures_in_five_minutes"]:[]);
  }
  assert.deepEqual(accumulate(v.summary,o,env,start+day).alarms,[]);
  assert.equal(accumulate(v.summary,o,env,start+day).summary.calls,1);
});

test("only aggregate alert fields go to an HTTPS webhook, redirects forbidden",async t=>{
  const bodies:string[]=[];
  t.mock.method(globalThis,"fetch",async (_url:unknown,init:RequestInit)=>{
    bodies.push(String(init.body));assert.equal(init.redirect,"manual");
    return new Response("");
  });
  for(const endpoint of ["http://example.invalid","https://example.invalid/secret"]){
    const ops=new Operations({blockConcurrencyWhile:f=>f(),storage:{async get(){return undefined},async put(){}}},
      {DAILY_AI_CALLS:"1",ALERT_WEBHOOK_URL:endpoint});
    await ops.fetch(new Request("https://internal/",{method:"POST",body:JSON.stringify({
      ...operation("/assist"),calls:1,task:"private",uid:"private",reason:"private"
    })}));
  }
  assert.equal(bodies.length,1);
  assert.deepEqual(Object.keys(JSON.parse(bodies[0])).sort(),
    ["alarms","estimatedUsd","event","failedRequests","modelCalls","unpricedCalls","utcDay"]);
});

test("no development flag bypasses App Check, bursts rejected before validation",async()=>{
  const env={ALLOW_UNVERIFIED_DEV:"true",USAGE:{},FIREBASE_PROJECT:"example",FIREBASE_ANDROID_APP_ID:"1:123:android:aba",GEMINI_API_KEY:"dummy"} as unknown as WorkerEnv;
  for(const route of ["access","parseAudio","parseVoice","assist"]){
    const req=()=>new Request("https://example.invalid/"+route,{method:"POST",headers:{"CF-Connecting-IP":"192.0.2.5"}});
    assert.equal((await worker.fetch(req(),env)).status,401);
    assert.equal((await worker.fetch(req(),{...env,EDGE_LIMIT:{limit:async()=>({success:false})}})).status,429);
  }
});

test("failed attempts are limited even after returning the credit",()=>{
  const p={id:"user:demo",guest:false,paidStart:0,paidEnd:0};
  const state:Ledger={tickets:{}};
  const now=Date.now();
  stepAccess(state,p,{action:"start"},now);
  for(let i=0;i<30;i++){
    const key="demo_request_"+i;
    assert.equal(stepAccess(state,p,{action:"reserve",tool:"voice",key},now).error,"");
    assert.equal(stepAccess(state,p,{action:"release",key},now).remaining.voice,7);
  }
  const next={action:"reserve",tool:"voice",key:"demo_request_last"} as const;
  assert.equal(stepAccess(state,p,next,now).error,"rate");
  assert.equal(stepAccess(state,p,next,now+3600001).error,"");
});
