import {recordMetric} from "../services/monitoring";
import React,{createContext,useCallback,useContext,useEffect,useRef,useState} from "react";
import {AppState,Linking} from "react-native";
import {useApp} from "./AppContext";
import {useAuth} from "./AuthContext";
import {alerts,day,defaults,effective,planEvent,type Access,type Feature,type Page,type Preferences} from "../domain/assistant";
import {formatIsoWithOffset} from "../domain/dateParser";
import {getConfiguredBackendUrl} from "../services/aiClient";
import {assistantNative,events,postAssistant,readPrefs,writePrefs} from "../services/assistant";
import {currentOwner} from "../services/cloud";

type Route={page:Page;target?:string;image?:string;text?:string;invalid?:boolean;key:number};
let seq=0,initial=false;
const Assistant=createContext<ReturnType<typeof useController>|null>(null);
export function useAssistant(){
  const state=useContext(Assistant);
  if(!state)throw Error("Missing assistant provider");
  return state;
}
export function AssistantProvider({children}:React.PropsWithChildren){
  const {user}=useAuth();
  const owner=user&&!user.anonymous?user.uid||"":"";
  return <Assistant.Provider value={useController(owner)}>{children}</Assistant.Provider>;
}
function useController(owner:string){
  const {ready,settings,tasks,uiLocale,isOffline}=useApp();
  const returnTo=useRef<Route|null>(null);
  const [session,setSession]=useState(owner);
  const [route,setRoute]=useState<Route|null>(null);
  const [prefs,setPrefs]=useState(defaults);
  const latest=useRef(prefs);
  const [loaded,setLoaded]=useState(false);
  const [verificationFailed,setVerificationFailed]=useState(false);
  const [failed,setFailed]=useState(false);
  const [clock,setClock]=useState(Date.now);
  const [raw,setRaw]=useState<Access|null>(null);
  const shift=useRef(0),active=useRef(true),chain=useRef(Promise.resolve());
  if(session!==owner){
    returnTo.current=null;setSession(owner);setPrefs(defaults());setLoaded(false);setRaw(null);setFailed(false);setVerificationFailed(false);setRoute(null);shift.current=0;
  }
  const now=clock+shift.current;
  const access=effective(raw,now);
  const available=ready&&settings.consentAccepted;
  const open=useCallback((page:Page,target?:string,text?:string)=>{
    const key=++seq;
    setRoute(previous=>{
      returnTo.current=page==="plan"&&previous?.page!=="plan"?previous:null;
      return {page,target,text,key};
    });
  },[]);
  const close=useCallback(()=>{returnTo.current=null;setRoute(null)},[]);
  const resume=()=>{const last=returnTo.current;returnTo.current=null;if(last)setRoute(last);else open("home")};
  const save=useCallback((patch:Partial<Preferences>)=>{
    const next=chain.current.then(async()=>{
      if(!active.current||currentOwner()!==owner)throw Error("session");
      const value={...latest.current,...patch};
      await writePrefs(owner,value);
      if(currentOwner()!==owner)throw Error("session");
      latest.current=value;
      if(active.current)setPrefs(value);
    });
    chain.current=next.catch(()=>{});
    return next;
  },[owner]);
  const accept=useCallback((status:Access)=>{
    if(!active.current||currentOwner()!==owner)throw Error("session");
    const local=Date.now();
    shift.current=status.now-local;
    setClock(local);
    setRaw(old=>old&&old.now>status.now?old:status);
    setFailed(false);setVerificationFailed(false);
  },[owner]);
  const refresh=useCallback(async(start=false)=>{
    try{
      const response=await postAssistant(getConfiguredBackendUrl(),owner,"access",{start});
      accept(response.status);
      return response.status;
    }catch(e){setVerificationFailed(e instanceof Error && e.message==="appcheck");setFailed(true);if(start)throw e;return null}
  },[owner,accept]);
  async function run(tool:Exclude<Feature,"voice">,input:object){
    if(isOffline)throw Error("offline");
    if(!access?.remaining[tool])throw Error("limit");
    try{
      const {result,status}=await postAssistant(getConfiguredBackendUrl(),owner,"assist",{
        ...input,tool,language:uiLocale,now:formatIsoWithOffset(new Date(),settings.timezone),zone:settings.timezone
      });
      accept(status);
      return result;
    }catch(e){void refresh();throw e}
  }
  useEffect(()=>{
    active.current=true;
    if(!available){setLoaded(false);setRaw(null);setRoute(null);return}
    let cancelled=false;
    void readPrefs(owner).then(p=>{
      if(cancelled)return;
      latest.current=p;setPrefs(p);setLoaded(true);
    }).catch(()=>{if(!cancelled)setFailed(true)});
    const sync=()=>{setClock(Date.now());if(!isOffline)void refresh()};
    sync();
    events.add(sync);
    const sub=AppState.addEventListener("change",s=>{if(s==="active")sync()});
    const interval=setInterval(()=>{if(AppState.currentState==="active")setClock(Date.now())},30000);
    return ()=>{cancelled=true;events.delete(sync);sub.remove();clearInterval(interval);active.current=false};
  },[owner,available,isOffline,refresh]);
  useEffect(()=>{
    if(!raw||!raw.reset||raw.reset<=raw.now||isOffline)return;
    const tick=setTimeout(()=>{setClock(Date.now());void refresh()},Math.min(2147483647,Math.max(10,raw.reset-now+50)));
    return ()=>clearTimeout(tick);
  },[raw,isOffline,refresh]);
  useEffect(()=>{
    if(!loaded||!raw||raw===prefs.cached)return;
    const event=planEvent(latest.current,raw);
    void save({cached:raw,...event?.patch,...(raw.role==="trial"?{lastEnd:raw.end}:{})})
      .then(()=>{if(event)recordMetric(event.code)}).catch(()=>setFailed(true));
  },[loaded,raw,save]);
  const plan=access||effective(prefs.cached??null,now);
  useEffect(()=>{
    if(!loaded||!available||owner!==currentOwner())return;
    const payload=JSON.stringify({owner,role:plan?.role||(owner?"free":"guest"),
      stamp:plan?.now||0,reset:plan?.reset||0,language:uiLocale,voice:plan?.remaining.voice||0,until:plan?.role==="guest"?Date.now()+30*day:plan?.end||0,
      alerts:alerts(prefs,plan,tasks,Date.now(),uiLocale)});
    void assistantNative.profile(payload).catch(()=>setFailed(true));
  },[loaded,owner,available,prefs,raw,tasks,uiLocale,plan?.role]);
  useEffect(()=>{
    if(!available||!settings.onboardingCompleted)return;
    let live=true;
    async function receive(url:string|null){
      const match=url?.match(/[?&]assistant=(home|plan|import|basic|brief|memory|move|follow|privacy)(&|$)/);
      if(!match)return;
      const page=match[1] as Page;
      const target=url?.match(/[?&]target=([\w-]+)/)?.[1];
      const share=page==="import"?await assistantNative.takeShare():null;
      const text=url?.includes("handoff=1")?await assistantNative.takeVoice(page):undefined;
      if(live&&owner===currentOwner())returnTo.current=null;
      if(live&&owner===currentOwner())setRoute({text:text||undefined,...(share?JSON.parse(share):{}),page,target,key:++seq});
    }
    if(!initial){initial=true;void Linking.getInitialURL().then(receive).catch(()=>{})}
    const listener=Linking.addEventListener("url",e=>void receive(e.url).catch(()=>{}));
    return ()=>{live=false;listener.remove()};
  },[available,owner,settings.onboardingCompleted]);
  return {owner,access:plan,now,failed,verificationFailed,loaded,prefs,route,open,close,resume,save,refresh,run};
}
