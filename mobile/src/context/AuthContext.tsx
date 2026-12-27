import {recordMetric} from "../services/monitoring";
import {assistantNative,clearAssistant} from "../services/assistant";
import React, {createContext, useCallback, useContext, useEffect, useState} from "react";
import {AppState} from "react-native";
import {requireOptionalNativeModule} from "expo-modules-core";
import type {Account, Result} from "../domain/auth";
import {displayAccount, shouldCreateGuest} from "../domain/auth";
import {useApp} from "./AppContext";
import {backup,backupState,openBackup,restoreMissing,serial,type BackupAction} from "../db/backup";
import {planFeatures,tierFor,type Tier} from "../domain/plans";
import {currentOwner,deleteRemote,removeRecovery} from "../services/cloud";

// Only expose known failure categories. Native messages can contain task data.
function backupFailure(error:unknown) {
  const reason=error instanceof Error?error.message:"";
  if(/SQLITE_BUSY|database is locked/i.test(reason)) return "locked";
  if(["size","removed","changed","session","denied","quota","service","network","timeout",
      "response","localData","remoteData","receipt","conflict","configuration"].includes(reason)) return reason;
  return "failed";
}

type NativeAuth = {
  current(): Account | null;
  guest(): Promise<Result>;
  google(): Promise<Result>;
  email(address: string, password: string, register: boolean): Promise<Result>;
  reset(address: string): Promise<Result>;
  verify(): Promise<Result>;
  refresh(): Promise<Result>;
  signOut(): Promise<Result>;
  deleteAccount(): Promise<Result>;
};

const native = requireOptionalNativeModule<NativeAuth>("BubbleAuth");
type AuthAction = (auth: NativeAuth) => Promise<Result>;
type AuthState = {
  user: Account | null;
  tier: Tier;
  perform: (action: AuthAction) => Promise<Result>;
  signOut: (remove?: boolean) => Promise<Result>;
  cloud: {enabled:boolean; time?:string|null; status:string; recovered?:number};
  sync: (action:BackupAction|"restore")=>Promise<void>;
};
const Auth = createContext<AuthState | null>(null);

function snapshot() {
  try { return displayAccount(native?.current() ?? null); } catch { return null; }
}

export function AuthProvider({children}: React.PropsWithChildren) {
  const {ready, settings, tasks, updateSettings, isOffline, reloadAccount, reloadTaskList} = useApp();
  const [user, setUser] = useState(snapshot);
  const tier=tierFor(user);
  const uid=planFeatures[tier].automaticBackup ? user?.uid : undefined;
  const [cloud,setCloud]=useState<AuthState["cloud"]>({enabled:false,status:"idle"});
  const perform = useCallback(async (action: AuthAction, removing=false): Promise<Result> => {
    if (!native) return "failed";
    return serial(async ():Promise<Result>=>{
      const before=currentOwner();
      try {
        if (removing && before) {
          // Ask for a fresh sign-in before any destructive cloud operation.
          const age=Date.now()-(native.current()?.lastSignIn??0);
          if(age<0 || age>4*60*1000) return "recent";
          await removeRecovery(before);
          await deleteRemote(before);
          await backup(before,"pause");
          setCloud({enabled:false,status:"removed"});
        }
        const result=await action(native);
        if (before!==currentOwner()) {
          await assistantNative.profile("{}").catch(()=>{});
          if(removing&&result==="ok")await clearAssistant(before).catch(()=>{});
          setCloud({enabled:false,status:"idle"});
          await reloadAccount(false,removing && result==="ok");
        }
        return result;
      } catch { return "failed"; }
      finally { setUser(snapshot()); }
    });
  }, [reloadAccount]);

  const sync=useCallback(async(action:BackupAction|"restore"|"open")=>{
    if(!uid) return;
    await serial(async()=>{
      if (currentOwner()!==uid) return;
      let status=action==="now" || action==="enable" ? "verified":"idle";
      let recovered:number|undefined;
      try {
        if(action!=="check") setCloud(prev=>({...prev,status:"busy",recovered:undefined}));
        let changed=false;
        if(action==="restore" || action==="open") {
          const result=action==="open" ? await openBackup(uid,tier,isOffline) : await restoreMissing(uid);
          if(result) {
            recovered=result.added;
            changed=result.added>0 || action==="open";
            status=!result.total?"emptyCopy":result.added?"recovered":"present";
          } else if(result===null && action==="restore") status="noCopy";
        } else changed=await backup(uid,action);
        if(changed) {
          try { await reloadAccount(true); }
          catch { status="reminders"; }
        } else if(action==="now" || action==="enable" || action==="restore") await reloadTaskList();
      } catch(e) {
        status=backupFailure(e);
        if(!isOffline)recordMetric("backup_failed");
      }
      try {
        const row=await backupState(uid);
        if(currentOwner()!==uid) return;
        if(status==="verified" && !row?.synced_at) status="receipt";
        setCloud(prev=>{
          if(action==="check" && status==="idle" && prev.time===row?.synced_at && prev.enabled===!!row?.enabled) return prev;
          return {enabled:!!row?.enabled,time:row?.synced_at,status,recovered};
        });
      } catch {
        if(currentOwner()===uid) setCloud(prev=>({...prev,status:"locked"}));
      }
    });
  },[uid,tier,reloadAccount,reloadTaskList,isOffline]);

  useEffect(()=>{
    if(!ready||!uid) return;
    void sync("open");
  },[uid,ready,sync]);

  // Debounce local changes, including overlay writes discovered on foreground.
  const changes = tasks.map(task=>task.id+task.updatedAt).join(",");
  useEffect(()=>{
    if(!ready || !uid || !cloud.enabled || isOffline) return;
    const timer=setTimeout(()=>void sync("check"),450);
    return ()=>clearTimeout(timer);
  },[ready,uid,cloud.enabled,isOffline,changes,settings,sync]);
  useEffect(()=>{
    if (!uid || !cloud.enabled || isOffline) return;
    const sub=AppState.addEventListener("change",state=>{
      if(state==="active" || state==="background") void sync("check");
    });
    const retry=setInterval(()=>{if(AppState.currentState==="active") void sync("check");},60000);
    return ()=>{sub.remove();clearInterval(retry);};
  },[uid,cloud.enabled,isOffline,sync]);

  // A guest can start offline. Only attempt anonymous sign-in after an explicit choice.
  const startGuest = ready && shouldCreateGuest(settings.consentAccepted,
    !!settings.guestRequested, isOffline, user);
  useEffect(() => {
    if (startGuest) void perform(auth => auth.guest());
  }, [startGuest, perform]);

  // Recheck persisted members on cold start and after regaining connectivity.
  useEffect(() => {
    if (ready && !isOffline && snapshot()?.anonymous === false) void perform(auth => auth.refresh());
  }, [ready, isOffline, perform]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", state => {
      if (state !== "active") return;
      const current = snapshot();
      setUser(current);
      if (current && !current.anonymous && !isOffline) void perform(auth => auth.refresh());
      else if (startGuest) void perform(auth => auth.guest());
    });
    return () => sub.remove();
  }, [isOffline, perform, startGuest]);

  const signOut = useCallback(async (remove = false): Promise<Result> => {
    // Don't re-create a Firebase identity immediately after an explicit deletion.
    try { await updateSettings({guestRequested: false}); } catch { return "failed"; }
    return perform(auth => remove ? auth.deleteAccount() : auth.signOut(),remove);
  }, [perform, updateSettings]);

  return <Auth.Provider value={{user,tier,perform,signOut,cloud,sync}}>{children}</Auth.Provider>;
}

export function useAuth() {
  const auth = useContext(Auth);
  if (!auth) throw new Error("AuthProvider missing");
  return auth;
}
