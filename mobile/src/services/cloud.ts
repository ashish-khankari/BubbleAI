import {getAppIntegrityHeaders} from "./appIntegrity";
import {requireOptionalNativeModule} from "expo-modules-core";
import {fetch as nativeFetch} from "expo/fetch";
import type {Account} from "../domain/auth";

type FirebaseSession = {
  current():Account|null;
  project():string;
  accessToken(uid:string):Promise<string>;
};
const session=requireOptionalNativeModule<FirebaseSession>("BubbleAuth");
// The Spark deployment supports Firestore backups without Cloud Functions.
export const usernameRecoveryEnabled=process.env.EXPO_PUBLIC_USERNAME_RECOVERY==="true";
export function currentOwner() {
  const account=session?.current();
  return account && !account.anonymous ? account.uid || "" : "";
}
function project() {
  const name=session?.project();
  if (!name || !/^[a-z0-9-]+$/.test(name)) throw new Error("configuration");
  return name;
}

async function firebaseRequest(url:string, uid:string|null, method:string, body?:unknown) {
  const headers:Record<string,string>={Accept:"application/json","Cache-Control":"no-cache"};
  // Additional protection for Firebase REST requests when available. Firestore
  // rules and Auth remain required, even on phones without Play services.
  if(url.startsWith("https://firestore.googleapis.com/"))Object.assign(headers,await getAppIntegrityHeaders().catch(()=>({})));
  if(body!==undefined) headers["Content-Type"]="application/json";
  if (uid) {
    if (!session || currentOwner()!==uid) throw new Error("session");
    const token=await session.accessToken(uid).catch(()=>{throw new Error("session");});
    if(!token || currentOwner()!==uid) throw new Error("session");
    headers.Authorization="Bearer "+token;
  }
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),18000);
  try {
    // Read the body inside the timeout. Expo's native text reader avoids the
    // Android Blob/FileReader step of React Native's global fetch implementation.
    const response=await nativeFetch(url,{method,headers,signal:controller.signal,credentials:"omit",
      body:body===undefined?undefined:JSON.stringify(body)});
    const content=await response.text();
    if(uid && currentOwner()!==uid) throw new Error("session");
    return {ok:response.ok,status:response.status,json(){
      try { return JSON.parse(content); } catch { throw new Error("response"); }
    }};
  } catch(error) {
    if(uid && currentOwner()!==uid) throw new Error("session");
    throw new Error(controller.signal.aborted?"timeout":"network");
  } finally { clearTimeout(timeout); }
}

function firestoreFailure(status:number) {
  if(status===401) return new Error("session");
  if(status===403) return new Error("denied");
  if(status===429) return new Error("quota");
  if(status>=500) return new Error("service");
  return new Error("response");
}

export function recoveryUrl() {
  if(!usernameRecoveryEnabled) throw new Error("configuration");
  return "https://asia-south1-"+project()+".cloudfunctions.net/usernameRecovery";
}
export function backupUrl(uid:string) {
  return "https://firestore.googleapis.com/v1/projects/"+project()+
    "/databases/(default)/documents/bubbleBackups/"+encodeURIComponent(uid);
}

export async function readRemote(uid:string) {
  const response=await firebaseRequest(backupUrl(uid),uid,"GET");
  if (response.status===404) return null;
  if (!response.ok) throw firestoreFailure(response.status);
  const doc=response.json();
  if (typeof doc?.updateTime!=="string" || typeof doc.fields?.snapshot?.stringValue!=="string") throw new Error("remoteData");
  return {text:doc.fields.snapshot.stringValue as string,time:doc.updateTime as string};
}

export async function writeRemote(uid:string, text:string, time?:string):Promise<string>{
  const name="projects/"+project()+"/databases/(default)/documents";
  try {
    const response=await firebaseRequest("https://firestore.googleapis.com/v1/"+name+":commit",uid,"POST",
      {writes:[{update:{name:name+"/bubbleBackups/"+uid,fields:{snapshot:{stringValue:text}}},
        currentDocument:time?{updateTime:time}:{exists:false}}]});
    if (!response.ok) {
      if(response.status===409 || response.status===412 ||
        (response.status===400 && response.json()?.error?.status==="FAILED_PRECONDITION")) {
        throw new Error("conflict");
      }
      throw firestoreFailure(response.status);
    }
    const written=response.json()?.writeResults?.[0]?.updateTime;
    if(typeof written!=="string") throw new Error("response");
    return written;
  } catch(error) {
    // A commit can succeed even if Android never receives its acknowledgement.
    // Only an exact read-back can confirm it. Never overwrite on uncertainty.
    if(error instanceof Error && ["response","network","timeout","service"].includes(error.message)){
      const saved=await readRemote(uid);
      if(saved?.text===text) return saved.time;
    }
    throw error;
  }
}

export async function deleteRemote(uid:string) {
  const response=await firebaseRequest(backupUrl(uid),uid,"DELETE");
  if (!response.ok && response.status!==404) throw firestoreFailure(response.status);
}

export async function removeRecovery(uid:string) {
  const url=backupUrl(uid).replace("/bubbleBackups/","/bubbleRecovery/");
  const response=await firebaseRequest(url,uid,"DELETE");
  if (!response.ok && response.status!==404) throw new Error("unavailable");
}

export async function issueCode(uid:string) {
  const result=await firebaseRequest(recoveryUrl(),uid,"POST",{action:"issue"});
  if(!result.ok) throw new Error("failed");
  const data=await result.json();
  if(data.recent) return null;
  if(typeof data.code!=="string") throw new Error("failed");
  return data.code as string;
}

export async function recoverUsername(email:string,code:string,password:string) {
  const clean=code.replace(/[\s-]/g,"").toUpperCase();
  if(!/^[A-F0-9]{32}$/.test(clean)) return false;
  const result=await firebaseRequest(recoveryUrl(),null,"POST",{action:"reset",email,code:clean,password});
  return result.ok && (await result.json()).ok===true;
}
