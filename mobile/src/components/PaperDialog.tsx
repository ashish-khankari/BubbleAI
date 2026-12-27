import React, {createContext, useContext, useState} from "react";
import {Pressable, ScrollView, StyleSheet, Text, type AlertButton} from "react-native";
import {useApp} from "../context/AppContext";
import {PaperSheet} from "./PaperSheet";
import {usePaper} from "./usePaper";

type Notice = {title:string; message?:string; actions:AlertButton[]; cancelable?:boolean};
type Show = (title:string, message?:string, actions?:AlertButton[], options?:{cancelable?:boolean})=>void;
const DialogContext=createContext<Show | null>(null);

export function usePaperDialog() {
  const show=useContext(DialogContext);
  if (!show) throw new Error("PaperDialogProvider is missing");
  return show;
}

// Only app-owned confirmations. Microphone consent and Android permissions
// continue to use their original prompts.
export function PaperDialogProvider({children}:React.PropsWithChildren) {
  const [notice,setNotice]=useState<Notice|null>(null);
  const {t,uiLocale}=useApp();
  const c=usePaper();
  const show:Show=React.useCallback((title,message,actions,options)=>{
    const ok={en:"OK",hi:"ठीक है",mr:"ठीक आहे"}[uiLocale];
    setNotice({title,message,actions:actions?.length ? actions : [{text:ok}],cancelable:options?.cancelable});
  },[uiLocale]);
  const close=()=>setNotice(null);
  const hasCancel=notice?.actions.some(a=>a.style==="cancel");
  return <DialogContext.Provider value={show}>
    {children}
    {notice && <PaperSheet close={close} backdropLabel={notice.cancelable ? t.cancel : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
        <Text accessibilityRole="header" style={[s.heading,{color:c.textPrimary}]}>{notice.title}</Text>
        {!!notice.message && <Text style={[s.body,{color:c.textSecondary}]}>{notice.message}</Text>}
        {notice.actions.map((action,i)=>{
          const primary=hasCancel ? action.style!=="cancel" : notice.actions.length===1;
          const fill=action.style==="destructive"?c.danger:primary?c.accent:c.surfaceElevated;
          return <Pressable key={i} accessibilityRole="button"
            style={({pressed})=>[s.button,{backgroundColor:fill,opacity:pressed ? .76 : 1}]}
            onPress={()=>{close();action.onPress?.();}}>
            <Text style={[s.label,{color:primary?c.onAccent:c.textPrimary}]}>{action.text}</Text>
          </Pressable>;
        })}
      </ScrollView>
    </PaperSheet>}
  </DialogContext.Provider>;
}

const s=StyleSheet.create({
  content:{gap:10,paddingBottom:4},
  heading:{fontFamily:"Gelasio",fontSize:25,lineHeight:33,marginBottom:4},
  body:{fontFamily:"Manrope",fontSize:15,lineHeight:23,marginBottom:12},
  button:{borderRadius:18,minHeight:50,paddingVertical:12,paddingHorizontal:16,justifyContent:"center"},
  label:{fontFamily:"ManropeBold",fontSize:15,lineHeight:22,textAlign:"center"},
});
