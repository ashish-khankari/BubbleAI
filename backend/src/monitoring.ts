import type {Namespace,Tool} from "./access.js";

export type UsageMetadata={
  promptTokenCount?:number; candidatesTokenCount?:number; thoughtsTokenCount?:number;
  totalTokenCount?:number; promptTokensDetails?:Array<{modality:string;tokenCount:number}>;
};
export type Metering=(model:string,usage?:UsageMetadata)=>void;
export type Operation={
  route:"audio"|"parse"|"assist"|"access"|"other";tool?:Tool;reason?:string;role?:string;
  calls:number;measured:number;input:number;output:number;nanoUsd:number;
  failures:number;status:number;latencyMs:number;
};
export type MonitorConfig={
  METRICS?:Namespace;DAILY_AI_USD?:string;DAILY_AI_CALLS?:string;ALERT_WEBHOOK_URL?:string;
};
export function operation(path:string):Operation{
  const route=path==="/parseAudio"?"audio":path==="/parseVoice"?"parse":path==="/assist"?"assist":path==="/access"?"access":"other";
  return {route,calls:0,measured:0,input:0,output:0,nanoUsd:0,failures:0,status:500,latencyMs:0};
}
const tokens=(n:unknown)=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0?n:0;

// Standard USD list prices, stored in nanodollars per token. Missing metadata
// stays explicitly unpriced. This estimates usage, not a Google invoice.
export function measure(o:Operation,model:string,usage?:UsageMetadata){
  if(!usage){o.calls++;return}
  const input=tokens(usage.promptTokenCount);
  const output=Math.max(0,tokens(usage.totalTokenCount)-input,
    tokens(usage.candidatesTokenCount)+tokens(usage.thoughtsTokenCount));
  o.input+=input;o.output+=output;
  if(!input&&!output)return;
  if(model==="gemini-3.5-flash-lite")o.nanoUsd+=300*input+2500*output;
  else if(model==="gemini-3.1-flash-lite"){
    const audio=usage.promptTokensDetails?.filter(t=>t.modality==="AUDIO")
      .reduce((n,t)=>n+tokens(t.tokenCount),0)??(o.route==="audio"?input:0);
    o.nanoUsd+=250*input+250*Math.min(audio,input)+1500*output;
  }else return;
  o.measured++;
}

type Summary={date:string;calls:number;unpriced:number;nanoUsd:number;failures:number;
  usageWarned:boolean;costWarned:boolean;recent:number[];lastWarning:number};
function threshold(raw:string|undefined,fallback:number){
  const n=Number(raw);return Number.isFinite(n)&&n>0?n:fallback;
}
export function accumulate(previous:Summary|undefined,o:Operation,env:MonitorConfig,now:number){
  const date=new Date(now).toISOString().slice(0,10);
  const s:Summary=previous?.date===date?previous:{date,calls:0,unpriced:0,nanoUsd:0,failures:0,
    usageWarned:false,costWarned:false,recent:[],lastWarning:0};
  s.calls+=o.calls;s.unpriced+=Math.max(0,o.calls-o.measured);s.nanoUsd+=o.nanoUsd;
  const alarms:string[]=[];
  if(!s.usageWarned&&s.calls>=threshold(env.DAILY_AI_CALLS,1000)){
    s.usageWarned=true;alarms.push("daily_ai_calls");
  }
  if(!s.costWarned&&s.nanoUsd>=threshold(env.DAILY_AI_USD,1)*1e9){
    s.costWarned=true;alarms.push("daily_estimated_cost");
  }
  if(o.failures){
    s.failures++;
    s.recent=[...s.recent.filter(t=>t>now-300000),now].slice(-5);
    if(s.recent.length===5&&now-s.lastWarning>=900000){
      s.lastWarning=now;alarms.push("five_failures_in_five_minutes");
    }
  }
  return {summary:s,alarms};
}

interface State {
  storage:{get(key:string):Promise<Summary|undefined>;put(key:string,value:Summary):Promise<void>};
  blockConcurrencyWhile<T>(fn:()=>Promise<T>):Promise<T>;
}
export class Operations {
  constructor(private ctx:State, private env:MonitorConfig){}
  async fetch(request:Request){
    const o=await request.json() as Operation;
    const {summary:s,alarms}=await this.ctx.blockConcurrencyWhile(async()=>{
      const result=accumulate(await this.ctx.storage.get("today"),o,this.env,Date.now());
      await this.ctx.storage.put("today",result.summary);
      return result;
    });
    if(alarms.length){
      const message={event:"bubble_alert",alarms,utcDay:s.date,modelCalls:s.calls,
        estimatedUsd:s.nanoUsd/1e9,unpricedCalls:s.unpriced,failedRequests:s.failures};
      console.warn(JSON.stringify(message));
      if(this.env.ALERT_WEBHOOK_URL){
        try{
          const endpoint=new URL(this.env.ALERT_WEBHOOK_URL);
          if(endpoint.protocol!=="https:"||endpoint.username||endpoint.password)throw Error();
          const sent=await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json"},
            body:JSON.stringify(message),redirect:"manual",signal:AbortSignal.timeout(4000)});
          if(!sent.ok)throw Error();
        }catch{console.error('{"event":"alert_delivery_failed"}')}
      }
    }
    return new Response(null,{status:204});
  }
}
export async function report(env:MonitorConfig,o:Operation){
  console.log(JSON.stringify({event:"bubble_request",...o}));
  if(!env.METRICS||(!o.calls&&!o.failures))return;
  try{
    const ns=env.METRICS;
    const res=await ns.get(ns.idFromName("operations")).fetch(new Request("https://operations.internal/",{
      method:"POST",body:JSON.stringify(o)
    }));
    if(!res.ok)throw Error();
  }catch{console.error('{"event":"usage_aggregation_failed"}')}
}
