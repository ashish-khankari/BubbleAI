import {requireOptionalNativeModule} from "expo-modules-core";
import {AppState} from "react-native";

export const reminderKeys = ["reminder_scheduled","reminder_inexact","reminder_posted",
  "reminder_late","reminder_blocked","reminder_missed","reminder_failed"] as const;
type Metric = typeof reminderKeys[number] | "overlay_crash" | "js_fatal" | "ai_unavailable"
  | "app_check_failed" | "backup_failed" | "trial_activated" | "trial_converted"
  | "trial_expired" | "premium_activated";
const auth = requireOptionalNativeModule<{
  diagnostics(consent:boolean,choice:string):Promise<boolean>;
  recordMetric(name:string,count:number):Promise<void>;
}>("BubbleAuth");
const overlay = requireOptionalNativeModule<{
  reminderMetrics(drain:boolean,reset:boolean):Promise<string>;
}>("BubbleOverlay");

let enabled = false;
let ready = Promise.resolve(false);
async function counters(drain:boolean, reset=false) {
  try {
    return JSON.parse(await overlay?.reminderMetrics(drain,reset) || "{}") as
      {pending?:Record<string,number>;totals?:Record<string,number>};
  } catch { return {}; }
}

export function recordMetric(code:Metric,count=1) {
  void ready.then(active=>{
    if(active && enabled && count>0) return auth?.recordMetric(code,count);
  }).catch(()=>{});
}

async function flush() {
  const {pending} = await counters(true);
  if (enabled && pending) for(const key of [...reminderKeys,"overlay_crash"] as const) {
    if(pending[key]) recordMetric(key,pending[key]);
  }
}

export function configureDiagnostics(consent:boolean,choice:"on"|"off"|""="") {
  if(!consent || choice==="off") enabled=false;
  ready=ready.then(async()=>{
    // Do not upload events collected before the user opted in.
    if(choice==="on") await counters(true);
    enabled=!!await auth?.diagnostics(consent,choice);
    await flush();
    return enabled;
  }).catch(()=>enabled=false);
  return ready;
}

export async function diagnosticsSnapshot(){
  await ready;
  return {enabled,counts:(await counters(false)).totals??{}};
}
export async function clearDiagnostics(){
  await configureDiagnostics(false,"off");
  await counters(false,true);
}

type Handler = (error:Error,fatal?:boolean)=>void;
export function startDiagnostics(consent:boolean){
  void configureDiagnostics(consent);
  if(!consent)return;
  const listener=AppState.addEventListener("change",state=>{
    if(state==="active")void ready.then(flush);
  });
  const errors=(globalThis as {ErrorUtils?:{
    getGlobalHandler():Handler;setGlobalHandler(handler:Handler):void
  }}).ErrorUtils;
  const previous=errors?.getGlobalHandler();
  const onError:Handler=(error,fatal)=>{
    if(fatal && enabled)void auth?.recordMetric("js_fatal",1).catch(()=>{});
    previous?.(error,fatal);
  };
  if(previous)errors?.setGlobalHandler(onError);
  return ()=>{
    listener.remove();
    if(previous && errors?.getGlobalHandler()===onError)errors.setGlobalHandler(previous);
  };
}
