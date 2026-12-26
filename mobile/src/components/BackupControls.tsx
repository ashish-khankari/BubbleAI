import {Illustration} from "./LivingSky";
import React,{useState} from "react";
import {Alert,Pressable,StyleSheet,Text,View} from "react-native";
import {useAuth} from "../context/AuthContext";
import {useApp} from "../context/AppContext";
import {COLORS as c} from "../constants/theme";
import {issueCode,usernameRecoveryEnabled} from "../services/cloud";
import {accountCopy} from "../i18n/onboarding";
import {planFeatures} from "../domain/plans";

export function BackupControls(){
  const {user,tier,cloud,sync}=useAuth();
  const {uiLocale,t,isOffline,tasks}=useApp();
  const tr=accountCopy(uiLocale);
  const [issuing,setIssuing]=useState(false);
  const [code,setCode]=useState("");
  const uid=user?.uid;
  if (!uid || !planFeatures[tier].automaticBackup) return null;
  const busy=cloud.status==="busy";
  const labels:Record<string,Parameters<typeof tr>[0]>={
    busy:"saving",size:"size",removed:"removed",failed:"backupFailed",changed:"waiting",
    session:"backupSession",denied:"backupDenied",configuration:"backupDenied",
    service:"backupService",quota:"limited",network:"network",timeout:"backupTimeout",
    response:"backupResponse",localData:"backupLocalData",remoteData:"backupRemoteData",
    receipt:"backupReceipt",locked:"backupLocked",conflict:"backupConflict",
    reminders:"backupReminders",verified:"backupVerified",
    recovered:"tasksRecovered",present:"alreadyHere",noCopy:"noCopy",emptyCopy:"emptyCopy",
  };
  const label=isOffline?"offline":labels[cloud.status]??(cloud.enabled?"enabled":"disabled");
  const enable=()=>Alert.alert(tr("backup"),tr("backupConsent"),[
    {text:t.cancel,style:"cancel"},{text:tr("enableBackup"),onPress:()=>void sync("enable")},
  ]);
  const remove=()=>Alert.alert(tr("eraseCloud"),tr("eraseCloudBody"),[
    {text:t.cancel,style:"cancel"},{text:t.delete,style:"destructive",onPress:()=>void sync("remove")},
  ]);
  const issue=()=>Alert.alert(tr("recovery"),tr("issueWarning"),[
    {text:t.cancel,style:"cancel"},
    {text:tr("generate"),onPress:async()=>{
      setIssuing(true);setCode("");
      try{
        const value=await issueCode(uid);
        if(!value) Alert.alert(tr("recentCode"));
        else setCode(value);
      }catch{ Alert.alert(tr("failed")); }
      finally{setIssuing(false);}
    }},
  ]);
  return <View style={s.panel}>
    <Text style={s.title}>{tr("backup")}</Text>
    {label==="tasksRecovered" && <View style={{alignSelf:"center"}}><Illustration scene="boat" size={126}/></View>}
    <Text accessibilityLiveRegion="polite" style={s.sub}>{tr(label)}{label==="tasksRecovered" && ` · ${cloud.recovered}`}</Text>
    {cloud.enabled && ["tasksRecovered","alreadyHere","emptyCopy"].includes(label) && <Text style={s.sub}>{tr("enabled")}</Text>}
    {!cloud.enabled && label!=="disabled" && !busy && <Text style={s.sub}>{tr("disabled")}</Text>}
    <Text style={s.sub}>{tr("onDevice")} · {tasks.length}</Text>
    {!!cloud.time && <Text style={s.sub}>{tr("lastBackup")} · {new Date(cloud.time).toLocaleString()}</Text>}
    <Pressable disabled={busy} accessibilityRole="button" style={s.button} onPress={cloud.enabled?()=>void sync("now"):enable}>
      <Text style={[s.link,{color:c.onAccent}]}>{tr(cloud.enabled?"syncNow":"enableBackup")}</Text>
    </Pressable>
    <Pressable disabled={busy || isOffline} accessibilityRole="button" style={s.touch} onPress={()=>void sync("restore")}>
      <Text style={s.link}>{tr("restoreMissing")}</Text>
    </Pressable>
    {(cloud.enabled || cloud.time) && <View style={s.actions}>
      {cloud.enabled && <Pressable disabled={busy} accessibilityRole="button" style={s.touch} onPress={()=>void sync("pause")}>
        <Text style={s.link}>{tr("pause")}</Text>
      </Pressable>}
      <Pressable disabled={busy} accessibilityRole="button" style={s.touch} onPress={remove}>
        <Text style={{color:c.danger}}>{tr("eraseCloud")}</Text>
      </Pressable>
    </View>}
    {!!user.username && usernameRecoveryEnabled && <>
      <Pressable disabled={issuing} accessibilityRole="button" onPress={issue} style={s.touch}>
        <Text style={s.link}>{tr("recovery")}</Text>
      </Pressable>
      {!!code && <>
        <Text selectable style={s.code}>{code}</Text>
        <Pressable onPress={()=>setCode("")} accessibilityRole="button" style={s.touch}>
          <Text style={s.link}>{tr("stored")}</Text>
        </Pressable>
      </>}
    </>}
  </View>;
}
const s=StyleSheet.create({
  panel:{borderWidth:1,borderColor:c.border,padding:17,borderRadius:24,backgroundColor:c.surface,gap:7},
  title:{color:c.textPrimary,fontFamily:"Gelasio",fontSize:24},
  sub:{color:c.textSecondary,fontFamily: "Manrope", fontSize:14,lineHeight:20},
  actions:{flexDirection:"row",columnGap:20,flexWrap:"wrap",justifyContent:"space-around"},
  touch:{borderBottomWidth:1,borderColor:c.border,justifyContent:"center",minHeight:44,alignItems:"center"},
  button:{minHeight:48,borderRadius:26,alignItems:"center",justifyContent:"center",backgroundColor:c.accent,marginTop:5},
  link:{fontSize:15,color:c.accent,fontFamily: "ManropeSemi",textAlign:"center"},
  code:{color:c.textPrimary,fontSize:16,fontFamily:"monospace",textAlign:"center"},
});
