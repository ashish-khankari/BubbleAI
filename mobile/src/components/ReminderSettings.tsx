import {usePaperDialog} from "./PaperDialog";
import {paperStyles} from "./usePaper";
import React, { useEffect, useState } from "react";
import { AppState, Linking, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { BubbleOverlay } from "bubble-overlay";

import { useApp } from "../context/AppContext";
import { resolvedMode } from "../domain/alerts";
import type { AlertMode, AppSettings, TaskCategory, TaskPriority } from "../types";

const modes = ["smart","gentle","standard","important","voice","silent"] as const;
export const modeLabels = {
  en: { smart:"Smart", gentle:"Gentle", standard:"Standard", important:"Important", voice:"Voice", silent:"Silent", inherit:"Use default" },
  hi: { smart:"स्मार्ट", gentle:"हल्की", standard:"सामान्य", important:"ज़रूरी", voice:"बोलकर", silent:"मौन", inherit:"डिफ़ॉल्ट" },
  mr: { smart:"स्मार्ट", gentle:"सौम्य", standard:"नेहमीची", important:"महत्त्वाची", voice:"बोलून", silent:"मूक", inherit:"मूळ पर्याय" },
};
type Locale = keyof typeof modeLabels;
const trFor = (language:Locale) => (en:string,hi:string,mr:string) => ({ en, hi, mr })[language];

function Chip({title, selected, press}: {title:string; selected:boolean; press:()=>void}) {
  const [C, s] = useStyles();
  return <Pressable accessibilityRole="radio" accessibilityState={{checked:selected}} onPress={press}
    style={({pressed})=>[s.chip, selected && s.chosen, pressed && {opacity:0.7}]}>
    <Text style={[s.chipText, selected && {color:C.onAccent}]}>{title}</Text>
  </Pressable>;
}

export function ModePicker({value, onSelect, inherit, priority, category}: {
  value:AlertMode|null; onSelect:(mode:AlertMode|null)=>void; inherit?:boolean;
  priority?:TaskPriority; category?:TaskCategory;
}) {
  const [C, s] = useStyles();
  const {uiLocale,settings}=useApp();
  const tr = trFor(uiLocale);
  const l = modeLabels[uiLocale];
  const selected = value ?? settings.alertMode ?? "smart";
  const mode = resolvedMode(selected, priority, category);
  const detail = {
    smart: tr("Uses task priority and category. Health and bills get stronger alerts, errands a gentle chime.",
      "काम की प्राथमिकता और श्रेणी से आवाज़ चुनता है। दवा और बिल के लिए तेज़ अलर्ट।",
      "कामाचे प्राधान्य आणि प्रकार पाहून आवाज निवडतो. औषधे व बिलांसाठी ठळक सूचना."),
    gentle: tr("One soft chime at the due time.","समय पर एक हल्की घंटी।","वेळेवर एक सौम्य घंटा."),
    standard: tr("A 10-second ringtone with vibration.","10 सेकंड की घंटी और कंपन।","10 सेकंदांची घंटा आणि कंपन."),
    important: tr("Repeats for up to 30 seconds. Dismiss to stop.","बंद करने तक अधिकतम 30 सेकंड बजेगी।","बंद करेपर्यंत जास्तीत जास्त 30 सेकंद वाजते."),
    voice: tr("Reads the task title aloud, even when locked. Uses an installed offline voice. A chime plays if unavailable.",
      "लॉक होने पर भी काम का नाम सुनाई देगा। ऑफलाइन आवाज़ न हो तो घंटी बजेगी।",
      "फोन लॉक असतानाही कामाचे नाव वाचून दाखवते. ऑफलाइन आवाज नसल्यास घंटा वाजते."),
    silent: tr("Vibration and visual alerts only.","सिर्फ़ कंपन और स्क्रीन पर सूचना।","फक्त कंपन आणि स्क्रीनवर सूचना."),
  };
  return <View style={s.block}>
    <Text style={s.title}>{tr("Reminder style","रिमाइंडर का तरीका","आठवणीची पद्धत")}</Text>
    <View style={s.chips} accessibilityRole="radiogroup">
      {inherit && <Chip title={l.inherit} selected={value===null} press={()=>onSelect(null)}/>}
      {modes.map(m=><Chip key={m} title={l[m]} selected={value===m} press={()=>onSelect(m)}/>)}
    </View>
    <Text style={s.hint}>{inherit ? l[mode]+" · "+detail[mode] : detail[selected]}</Text>
  </View>;
}

export function ReminderSettings() {
  const showDialog=usePaperDialog();
  const [C, s] = useStyles();
  const {uiLocale, settings, updateSettings, permissions, exactAlarmsAllowed} = useApp();
  const tr = trFor(uiLocale);
  const [report, setReport] = useState<Awaited<ReturnType<typeof BubbleOverlay.alertDiagnostics>>>(null);
  const [busy,setBusy] = useState(false);
  const mode = settings.alertMode ?? "smart";
  const tone = settings.alertTone ?? "sunrise";
  const fail = () => showDialog(tr("Check Android notification settings","नोटिफ़िकेशन सेटिंग देखें","सूचना सेटिंग्ज तपासा"));
  const patch = (change:Partial<AppSettings>) => { void updateSettings(change).catch(fail); };
  useEffect(()=>{
    let live=true;
    const check=()=>BubbleOverlay.alertDiagnostics().then(r=>{if(live)setReport(r);}).catch(()=>{if(live)setReport(null);});
    void check();
    const sub=AppState.addEventListener("change", state=>{if(state==="active")void check();});
    return ()=>{live=false;sub.remove();};
  },[settings,permissions.notifications]);
  const preview=async()=>{
    if(busy)return;
    if(!permissions.notifications){await Linking.openSettings();return;}
    setBusy(true);
    try {await BubbleOverlay.previewAlert(tone,mode);}
    finally {setBusy(false);}
  };
  const warnings = [
    report && !report.notifications && tr("Notifications off","सूचनाएँ बंद","सूचना बंद"),
    report?.blocked && tr("Channel blocked","चैनल बंद","चॅनल बंद"),
    report?.muted && tr("Sound muted","आवाज़ बंद","आवाज बंद"),
    report && !report.vibrate && tr("Vibration off","कंपन बंद","कंपन बंद"),
    mode!=="silent" && report?.quiet && tr("Quiet mode or Do Not Disturb","साइलेंट या DND","सायलेंट किंवा DND"),
    mode!=="silent" && report?.volume===0 && tr("Volume is zero","आवाज़ शून्य","आवाज शून्य"),
    !exactAlarmsAllowed && tr("Exact alarms off","सटीक अलार्म बंद","अचूक अलार्म बंद"),
    settings.reminderCards!==false && !permissions.overlay && tr("Overlay permission needed","ओवरले की अनुमति दें","ओव्हरलेला परवानगी द्या"),
    report && !report.voice && tr("Offline voice unavailable","ऑफलाइन आवाज़ उपलब्ध नहीं","ऑफलाइन आवाज उपलब्ध नाही"),
  ].filter(Boolean);
  const toggle=(label:string, detail:string, on:boolean, change:(v:boolean)=>void)=>
    <View style={s.row}>
      <View style={{flex:1,gap:4}}><Text style={s.title}>{label}</Text><Text style={s.hint}>{detail}</Text></View>
      <Switch accessibilityLabel={label} value={on} onValueChange={change} trackColor={{true:C.success}}/>
    </View>;
  return <View style={s.panel}>
    <ModePicker value={mode} onSelect={m=>patch({alertMode:m??"smart"})}/>
    <View style={s.block}>
      <Text style={s.title}>{tr("Ringtone","रिंगटोन","रिंगटोन")}</Text>
      <View style={s.chips}>{(["sunrise","breeze","orbit"] as const).map((key,i)=>
        <Chip key={key} selected={key===tone} title={["Sunrise","Breeze","Orbit"][i]} press={()=>patch({alertTone:key})}/>)}</View>
      <Pressable style={s.play} onPress={()=>preview().catch(fail)} accessibilityRole="button">
        <Text style={s.link}>▷  {tr("Preview alert","आवाज़ सुनें","आवाज ऐका")}</Text>
      </Pressable>
    </View>
    {toggle(tr("Progressive alerts","क्रमिक अलर्ट","टप्प्याटप्प्याने सूचना"),
      tr("Adds a 5-minute warning and repeats 5 and 15 minutes after the due time until acknowledged. Gentle and Silent skip these alerts.",
        "5 मिनट पहले और फिर 5 और 15 मिनट बाद। हल्की और मौन में नहीं।",
        "5 मिनिटे आधी, तसेच 5 व 15 मिनिटे नंतर. सौम्य व मूक पद्धतीला लागू नाही."),
      settings.progressiveAlerts!==false,progressiveAlerts=>patch({progressiveAlerts}))}
    {toggle(tr("Floating reminder card","फ्लोटिंग कार्ड","तरंगते कार्ड"),
      tr("Show controls over other apps when unlocked.","अनलॉक होने पर अन्य ऐप्स के ऊपर दिखाएँ।","फोन अनलॉक असताना इतर अ‍ॅप्सवर दाखवा."),
      settings.reminderCards!==false,reminderCards=>patch({reminderCards}))}
    {settings.reminderCards!==false && !permissions.overlay &&
      <Pressable style={s.play} onPress={()=>BubbleOverlay.openOverlayPermissionSettings().catch(fail)}>
        <Text style={s.link}>{tr("Allow display over apps","दूसरे ऐप्स पर दिखाएँ","इतर अ‍ॅप्सवर दाखवा")}</Text>
      </Pressable>}
    <View style={s.block}>
      <Text style={s.title}>{tr("Voice language","आवाज़ की भाषा","आवाजाची भाषा")}</Text>
      <View style={s.chips}>{(["auto","en","hi","mr"] as const).map((lang,i)=>
        <Chip key={lang} title={["Auto","English","हिन्दी","मराठी"][i]} selected={(settings.announcementLanguage??"auto")===lang}
          press={()=>patch({announcementLanguage:lang})}/>)}</View>
    </View>
    <View style={s.diagnostics}>
      <Text style={s.title}>{tr("Alert check","अलर्ट जाँच","सूचना तपासणी")}{report ? "  ·  "+report.volume+"%" : ""}</Text>
      <Text style={[s.hint,{color:warnings.length?C.warning:C.success}]}>{warnings.join("  ·  ") ||
        (report ? tr("Checks passed","जाँच पूरी हुई","तपासणी पूर्ण") : tr("Checking…","जाँच रहे हैं…","तपासत आहे…"))}</Text>
      <Pressable accessibilityRole="button" style={s.play} onPress={()=>(
        !permissions.notifications ? Linking.openSettings() : BubbleOverlay.openAlertSettings(tone, mode)).catch(fail)}>
        <Text style={s.link}>{tr("Android sound settings ↗","आवाज़ की सेटिंग ↗","आवाज सेटिंग्ज ↗")}</Text>
      </Pressable>
    </View>
  </View>;
}

const useStyles = paperStyles(C => StyleSheet.create({
  panel:{backgroundColor:C.surface,borderRadius:24,padding:16,gap:18,marginBottom:14,borderWidth:1,borderColor:C.border},
  block:{gap:10,marginVertical:6},
  title:{fontFamily:"ManropeBold",fontSize:15,color:C.textPrimary},
  chips:{flexDirection:"row",flexWrap:"wrap",gap:8},
  chip:{borderWidth:1,borderColor:C.borderStrong,borderRadius:22,paddingHorizontal:14,minHeight:44,justifyContent:"center",backgroundColor:C.bg},
  chosen:{backgroundColor:C.accent},
  chipText:{fontFamily: "ManropeSemi",color:C.textSecondary,fontSize:14},
  hint:{fontFamily: "Manrope", fontSize:13,lineHeight:19,color:C.textSecondary},
  row:{flexDirection:"row",alignItems:"center",gap:10},
  play:{minHeight:44,alignItems:"center",justifyContent:"center",backgroundColor:C.accentSoft,borderRadius:15},
  link:{fontFamily: "ManropeBold",color:C.accentText,fontSize:14},
  diagnostics:{gap:10,padding:14,borderRadius:18,backgroundColor:C.bgSubtle},
}));
