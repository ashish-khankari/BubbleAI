import {createRemoteJWKSet, jwtVerify} from "jose";

export const tools = ["voice","text","follow","memory","image","brief","move"] as const;
export type Tool = typeof tools[number];
type Role="guest"|"free"|"trial"|"premium";
export const day=86400000;
const limits:Record<Role, number[]>={
  guest:[3,0,0,0,0,0,0], free:[0,0,0,0,0,0,0],
  trial:[7,7,5,5,3,7,3], premium:[200,30,30,30,20,1,30],
};
export type Identity={id:string;guest:boolean;paidStart:number;paidEnd:number};
type Ticket={bucket:string;tool:Tool;time:number;used?:boolean};
export type Ledger={requests?:number[];start?:number;paid?:boolean;briefAt?:number;briefDay?:string;tickets:Record<string,Ticket>};
const keys=createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));

export async function identity(req:Request,project:string,testOwnerHash?:string):Promise<Identity> {
  const auth=req.headers.get("Authorization");
  if(!auth){
    const id=req.headers.get("x-install-id")||"";
    if(!/^inst_[a-z0-9]{32}$/i.test(id))throw Error("guest");
    return {id:"install:"+id,guest:true,paidStart:0,paidEnd:0};
  }
  if(!project||!auth.startsWith("Bearer "))throw Error("auth");
  const {payload:p}=await jwtVerify(auth.slice(7),keys,{
    issuer:"https://securetoken.google.com/"+project,audience:project,algorithms:["RS256"],
    requiredClaims:["sub","iat","exp","auth_time"]
  });
  if(!p.sub||p.sub.length>128||typeof p.auth_time!=="number"||typeof p.iat!=="number"||
    p.auth_time>Date.now()/1000+60||p.iat>Date.now()/1000+60||
    (p.firebase as {sign_in_provider?:string})?.sign_in_provider==="anonymous")throw Error("identity");
  const normal={id:"user:"+p.sub,guest:false,paidStart:Number(p.bubblePremiumStart)||0,paidEnd:Number(p.bubblePremiumEnd)||0};
  const now=Date.now();
  if(normal.paidStart>0&&normal.paidStart<=now&&normal.paidEnd>now)return normal;

  // The signed test grant gets its own ledger. It cannot record a purchase,
  // consume a voice credit or change the start time in the real account.
  const start=p.bubbleTestPremiumStart,end=p.bubbleTestPremiumEnd;
  if(testOwnerHash&&typeof start==="number"&&typeof end==="number"&&
      Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&
      start>0&&start<=now&&end>now&&end-start<=30*day){
    const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(p.sub));
    const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
    if(hash===testOwnerHash)return {id:"test:"+p.sub,guest:false,paidStart:start,paidEnd:end};
  }
  return normal;
}

type Op = {action:"start"|"status"|"reserve"|"finish"|"release";tool?:Tool;key?:string;localDay?:string};
export function stepAccess(state:Ledger, person:Identity, op:Op, now:number){
  const active=person.paidStart>0&&person.paidStart<=now&&person.paidEnd>now;
  if(active) state.paid=true;
  if(op.action==="start"&&!person.guest&&!state.start&&!state.paid) state.start=now;
  const end=state.start?state.start+7*day:0;
  const role:Role=person.guest?"guest":active?"premium":!state.paid&&end>now?"trial":"free";
  const period=role==="premium"?person.paidStart:state.start||0;
  const n=Math.floor((now-period)/day);
  const bucket=(t:Tool)=>[role,period,t,role==="trial"&&t==="voice"?n:
    role==="premium"&&t==="brief"?op.localDay||"":"-"].join("/");
  for(const [id,t] of Object.entries(state.tickets)){
    if(now-t.time>(t.used?40*day:120000)&&!(person.guest&&t.used))delete state.tickets[id];
  }
  function snapshot(){
    const remaining={} as Record<Tool,number>;
    const counts={} as Record<Tool,number>;
    tools.forEach((t,i)=>{
      counts[t]=limits[role][i];
      remaining[t]=Math.max(0,counts[t]-Object.values(state.tickets).filter(x=>x.bucket===bucket(t)).length);
    });
    if(state.briefAt && (state.briefDay===op.localDay||now-state.briefAt<3600000))remaining.brief=0;
    return {now,role,testPremium:person.id.startsWith("test:"),eligible:role==="free"&&!state.start&&!state.paid,
      end:active?person.paidEnd:end,reset:role==="trial"?Math.min(end,period+(n+1)*day):active?person.paidEnd:0,
      counts,remaining};
  }
  let error="";
  const {key,tool}=op;
  if(op.action==="reserve"){
    // Count attempts as well as successful requests, including failed/released model calls.
    state.requests=(state.requests??[]).filter(t=>t>now-day);
    if(state.requests.length>=200||state.requests.filter(t=>t>now-3600000).length>=30)error="rate";
    else if(!key||!tool||!tools.includes(tool)||!/^[\w-]{12,80}$/.test(key))error="invalid";
    else if(state.tickets[key])error="duplicate";
    else if(!snapshot().remaining[tool] || (tool==="brief"&&Object.values(state.tickets).some(t=>!t.used&&t.tool==="brief")))error="limit";
    else {state.requests.push(now);state.tickets[key]={time:now,tool,bucket:bucket(tool)}}
  }else if(key&&(op.action==="finish"||op.action==="release")){
    const t=state.tickets[key];
    if(!t)error="expired";
    else if(!t.used){
      if(op.action==="release")delete state.tickets[key];
      else {t.used=true;if(t.tool==="brief"){state.briefAt=now;state.briefDay=op.localDay;}}
    }
  }
  return {...snapshot(),error};
}

// This internal object receives only counters and opaque request IDs, never user content.
interface Storage {get(key:string):Promise<Ledger|undefined>;put(key:string,value:Ledger):Promise<void>}
export class UsageLedger {
  constructor(private ctx:{storage:Storage;blockConcurrencyWhile<T>(fn:()=>Promise<T>):Promise<T>}){}
  async fetch(req:Request){
    const {person,op}=await req.json() as {person:Identity;op:Op};
    return this.ctx.blockConcurrencyWhile(async()=>{
      const state=await this.ctx.storage.get("usage")??{tickets:{}};
      const result=stepAccess(state,person,op,Date.now());
      await this.ctx.storage.put("usage",state);
      return Response.json(result);
    });
  }
}
export type Namespace={idFromName(name:string):unknown;get(id:unknown):{fetch(req:Request):Promise<Response>}};
export function meter(ns:Namespace, person:Identity,req:Request){
  const stub=ns.get(ns.idFromName(person.id));
  const key=req.headers.get("x-request-id")||crypto.randomUUID();
  const date=req.headers.get("x-local-day")||"";
  const localDay=/^\d{4}-\d{2}-\d{2}$/.test(date)&&Math.abs(Date.parse(date)-Date.now())<2*day?date:new Date().toISOString().slice(0,10);
  return async (action:Op["action"],tool?:Tool)=>{
    const res=await stub.fetch(new Request("https://ledger.internal/",{method:"POST",
      body:JSON.stringify({person,op:{action,tool,key,localDay}})}));
    if(!res.ok)throw Error("quota");
    return await res.json() as ReturnType<typeof stepAccess>;
  };
}
