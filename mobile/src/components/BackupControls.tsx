import {usePaperDialog} from "./PaperDialog";
import {Feedback} from "./Feedback";
import {Illustration} from "./LivingSky";
import React,{useState} from "react";
import {Pressable,StyleSheet,Text,View} from "react-native";
import {useAuth} from "../context/AuthContext";
import {useApp} from "../context/AppContext";
import {paperStyles} from "./usePaper";
import {issueCode,usernameRecoveryEnabled} from "../services/cloud";
import {accountCopy} from "../i18n/onboarding";
import {planFeatures} from "../domain/plans";

export function BackupControls(){
  const showDialog=usePaperDialog();
  const [c,s]=useStyles();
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
  const enable=()=>showDialog(tr("backup"),tr("backupConsent"),[
    {text:t.cancel,style:"cancel"},{text:tr("enableBackup"),onPress:()=>void sync("enable")},
  ]);
  const remove=()=>showDialog(tr("eraseCloud"),tr("eraseCloudBody"),[
    {text:t.cancel,style:"cancel"},{text:t.delete,style:"destructive",onPress:()=>void sync("remove")},
  ]);
  const issue=()=>showDialog(tr("recovery"),tr("issueWarning"),[
    {text:t.cancel,style:"cancel"},
    {text:tr("generate"),onPress:async()=>{
      setIssuing(true);setCode("");
      try{
        const value=await issueCode(uid);
        if(!value) showDialog(tr("recentCode"));
        else setCode(value);
      }catch{ showDialog(tr("failed")); }
      finally{setIssuing(false);}
    }},
  ]);
  return <View style={s.panel}>
    <View style={s.heading}>
      <Text accessibilityRole="header" style={s.title}>{tr("backup")}</Text>
      {busy || issuing ? <Feedback kind="working"/> :
        ["verified","recovered","present"].includes(cloud.status) ? <Feedback kind="success"/> :
          ["failed","denied","network","timeout","response","locked","quota","service"].includes(cloud.status) ? <Feedback kind="error"/> : null}
    </View>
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
const useStyles=paperStyles(c=>StyleSheet.create({
  panel:{borderWidth:1,borderColor:c.border,padding:18,borderRadius:24,backgroundColor:c.surface,gap:10},
  heading:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",minHeight:36,gap:10},
  title:{flexShrink:1,color:c.textPrimary,fontFamily:"Gelasio",fontSize:24},
  sub:{color:c.textSecondary,fontFamily: "Manrope", fontSize:14,lineHeight:20},
  actions:{flexDirection:"row",columnGap:20,flexWrap:"wrap",justifyContent:"space-around"},
  touch:{borderBottomWidth:1,borderColor:c.border,justifyContent:"center",minHeight:44,alignItems:"center"},
  button:{minHeight:48,borderRadius:26,alignItems:"center",justifyContent:"center",backgroundColor:c.accent,marginTop:5},
  link:{fontSize:15,color:c.accent,fontFamily: "ManropeSemi",textAlign:"center"},
  code:{color:c.textPrimary,fontSize:16,fontFamily:"monospace",textAlign:"center"},
}));
