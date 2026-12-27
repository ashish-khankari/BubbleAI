import {recordMetric} from "./monitoring";
import {getAppIntegrityHeaders} from "./appIntegrity";
import {requireNativeModule,requireOptionalNativeModule} from "expo-modules-core";
import * as Crypto from "expo-crypto";
import {getOrCreateInstallId} from "./installId";
import {currentOwner} from "./cloud";
import {getDatabase} from "../db/database";
import {defaults,type Access,type Preferences} from "../domain/assistant";

export const assistantNative=requireNativeModule<{
  profile(data:string):Promise<void>;takeShare():Promise<string|null>;takeVoice(tool:string):Promise<string|null>;
  speakBrief(text:string,locale:string):Promise<boolean>;dictate(language:string):Promise<string>;stopDictation():void
}>("BubbleOverlay");
const firebase=requireOptionalNativeModule<{accessToken(uid:string):Promise<string>}>("BubbleAuth");
export async function sessionHeaders(owner:string){
  if(owner!==currentOwner())throw Error("session");
  const [integrity,token]=await Promise.all([getAppIntegrityHeaders(),owner?firebase?.accessToken(owner):null]);
  if(owner!==currentOwner()||(owner&&!token))throw Error("session");
  return {...integrity,"X-Request-Id":Crypto.randomUUID(),"X-Local-Day":new Date().toLocaleDateString("sv-SE"),
    ...(token?{Authorization:"Bearer "+token}:{})};
}
export const events=new Set<()=>void>();
export function refreshUsage(){events.forEach(fn=>fn())}
export async function postAssistant(base:string,owner:string,path:"access"|"assist",input:unknown){
  if(!/^https:\/\/[^?#]+\/parseVoice\/?$/.test(base))throw Error("configuration");
  const install=await getOrCreateInstallId();
  const headers=await sessionHeaders(owner);
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
  try{
    const res=await fetch(base.replace(/\/parseVoice\/?$/,"/"+path),{
      method:"POST",headers:{"Content-Type":"application/json","X-Install-Id":install,...headers},
      body:JSON.stringify(input),signal:controller.signal});
    if(owner!==currentOwner())throw Error("session");
    if(res.status===401 && (await res.json().catch(()=>null))?.error==="app_verification"){
      recordMetric("app_check_failed");throw Error("appcheck");
    }
    if(!res.ok)throw Error(res.status===429?"limit":res.status===401?"session":"service");
    const value=await res.json();
    const status:Access=path==="assist"?value.access:value;
    if(!status?.remaining||!Number.isFinite(status.now)||owner!==currentOwner())throw Error("session");
    return {status,result:value.result};
  }catch(error){
    if(!(error instanceof Error && ["limit","appcheck","session"].includes(error.message)))recordMetric("ai_unavailable");
    throw error;
  }finally{clearTimeout(timer)}
}
async function storage(){
  const db=await getDatabase();
  await db.execAsync("CREATE TABLE IF NOT EXISTS assistant_local(owner TEXT PRIMARY KEY, data TEXT NOT NULL)");
  return db;
}
export async function readPrefs(owner:string):Promise<Preferences>{
  const db=await storage();
  const row=await db.getFirstAsync<{data:string}>("SELECT data FROM assistant_local WHERE owner=?",owner);
  return {...defaults(),...JSON.parse(row?.data||"{}")};
}
export async function writePrefs(owner:string,value:Preferences){
  const db=await storage();
  if(currentOwner()!==owner)throw Error("session");
  await db.runAsync("INSERT OR REPLACE INTO assistant_local(owner,data) VALUES(?,?)",owner,JSON.stringify(value));
}
export async function clearAssistant(owner?:string){
  const db=await storage();
  if(owner!==undefined)await db.runAsync("DELETE FROM assistant_local WHERE owner=?",owner);
  else await db.runAsync("DELETE FROM assistant_local");
  await assistantNative.profile("{}");
}
