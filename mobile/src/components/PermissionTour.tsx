import React,{useEffect,useState} from "react";
import {AppState,Linking,Pressable,ScrollView,StyleSheet,Text,View} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import Animated,{ZoomIn,useReducedMotion} from "react-native-reanimated";
import Svg,{Path} from "react-native-svg";
import {BubbleOverlay} from "bubble-overlay";
import {useApp} from "../context/AppContext";
import {paperStyles} from "./usePaper";
import {requestNotificationPermission} from "../services/notifications";
import {requestMicrophonePermission} from "../services/speechRecognition";
import {WelcomeSky} from "./Welcome";

export function PermissionTour({back,next}:{back:()=>void;next:()=>void}){
  const [c,s]=useStyles();
  const {permissions,uiLocale,exactAlarmsAllowed,batteryUnrestricted,refreshPermissions,
    requestUnrestrictedBattery,openExactAlarmSettings}=useApp();
  const tr=(en:string,hi:string,mr:string)=>({en,hi,mr})[uiLocale];
  const [busy,setBusy]=useState(false);
  const [blocked,setBlocked]=useState<number[]>([]);
  const reduced=useReducedMotion();
  useEffect(()=>{
    const refresh=()=>void refreshPermissions().catch(()=>{});
    refresh();
    const sub=AppState.addEventListener("change",s=>{if(s==="active")refresh();});
    return ()=>sub.remove();
  },[refreshPermissions]);
  const rows=[
    {title:tr("Microphone","माइक्रोफ़ोन","मायक्रोफोन"),description:tr("Speak a task when you tap the mic.","माइक दबाकर काम बोलें।","माइकवर टॅप करून काम सांगा."),
      ok:permissions.microphone,ask:requestMicrophonePermission,
      path:"M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 10a7 7 0 0 0 14 0M12 17v5M9 22h6"},
    {title:tr("Floating bubble","फ़्लोटिंग बबल","फ्लोटिंग बबल"),description:tr("Allow the mic over other apps.","दूसरे ऐप पर माइक दिखाएँ।","इतर ॲपवर माइक दाखवा."),
      ok:permissions.overlay,ask:()=>BubbleOverlay.openOverlayPermissionSettings(),
      path:"M19 5a9 9 0 1 1-15 10L3 21l6-1M13 6a5 5 0 1 0 10 0 5 5 0 0 0-10 0"},
    {title:tr("Notifications","सूचनाएँ","सूचना"),description:tr("See and hear reminders.","रिमाइंडर देखें और सुनें।","आठवणी पहा आणि ऐका."),
      ok:permissions.notifications,ask:requestNotificationPermission,
      path:"M5 11a7 7 0 0 1 14 0v3l2 4H3l2-4zM10 21q2 2 4 0M12 2v2"},
    {title:tr("Exact alarms","सटीक अलार्म","अचूक अलार्म"),description:tr("Keep alerts on time.","सही समय पर अलर्ट पाएँ।","वेळेवर सूचना मिळवा."),
      ok:exactAlarmsAllowed,ask:openExactAlarmSettings,
      path:"M20 13a8 8 0 1 1-16 0 8 8 0 1 1 16 0M12 9v4l3 2M3 6l4-4M17 2l4 4"},
    {title:tr("Background access","बैकग्राउंड ऐक्सेस","पार्श्वभूमी प्रवेश"),description:tr("Keep the bubble available longer.","बबल चालू रहने में मदद करें।","बबल चालू ठेवण्यास मदत करा."),
      ok:batteryUnrestricted,ask:requestUnrestrictedBattery,
      path:"M5 6h13v12H2V6h3M21 10v4M6 10v4M10 10v4"},
  ];
  async function allow(i:number){
    setBusy(true);
    try{
      if(blocked.includes(i)) await Linking.openSettings();
      else if(await rows[i].ask()===false) setBlocked(current=>[...current,i]);
      await refreshPermissions();
    }catch{setBlocked(current=>[...current,i]);}
    finally{setBusy(false);}
  }
  return <SafeAreaView edges={["bottom","left","right"]} style={s.root}>
    <ScrollView contentContainerStyle={{flexGrow:1}}>
      <WelcomeSky step={2} back={back} compact/>
      <View style={s.body}>
        <Text accessibilityRole="header" style={s.title}>{tr("Choose what helps.","अपनी पसंद चुनें।","तुमची निवड करा.")}</Text>
        <Text style={s.description}>{tr("Everything here is optional. You can change it later in Settings.","सभी विकल्प वैकल्पिक हैं। इन्हें बाद में सेटिंग्स में बदलें।","सर्व पर्याय ऐच्छिक आहेत. नंतर सेटिंग्जमध्ये बदलू शकता.")}</Text>
        {rows.map(({ok,title,description,path},i)=>
          <Pressable key={i} accessibilityRole="button" accessibilityState={{disabled:ok||busy}}
            accessibilityLabel={title+", "+description+", "+(ok?tr("Allowed","अनुमति मिली","परवानगी आहे"):tr("Allow","अनुमति दें","परवानगी द्या"))}
            disabled={ok||busy} style={({pressed})=>[s.row,pressed&&{opacity:.7}]} onPress={()=>void allow(i)}>
            <Svg width={23} height={23} viewBox="0 0 24 24">
              <Path d={path} fill="none" stroke={c.textPrimary} strokeWidth={1.65} strokeLinejoin="round" strokeLinecap="round"/>
            </Svg>
            <View style={{flex:1,gap:3}}>
              <Text style={s.name}>{title}</Text><Text style={s.sub}>{description}</Text>
            </View>
            {ok?<Animated.View entering={reduced?undefined:ZoomIn.duration(240)} style={s.check}>
              <Svg width={20} height={20} viewBox="0 0 24 24"><Path d="M5 12l5 5 9-10" strokeWidth={2.4} stroke={c.success} fill="none" strokeLinecap="round"/></Svg>
            </Animated.View>:<Text style={s.allow}>{blocked.includes(i)?tr("Settings","सेटिंग्स","सेटिंग्ज"):tr("Allow","अनुमति दें","परवानगी द्या")}</Text>}
          </Pressable>)}
      </View>
    </ScrollView>
    <View style={s.foot}>
      <Pressable accessibilityRole="button" disabled={busy} onPress={next} style={({pressed})=>[s.next,pressed&&{opacity:.8}]}>
        <Text style={s.cta}>{rows.some(row=>row.ok)?tr("Continue","आगे बढ़ें","पुढे"):tr("Set up later","बाद में करें","नंतर ठरवा")}</Text>
      </Pressable>
    </View>
  </SafeAreaView>;
}
const useStyles=paperStyles(c=>StyleSheet.create({
  root:{flex:1,backgroundColor:c.bg},body:{paddingHorizontal:24,width:"100%",maxWidth:480,alignSelf:"center",flexGrow:1,justifyContent:"center"},
  title:{fontSize:35,fontFamily:"Gelasio",letterSpacing:-1,color:c.textPrimary,marginTop:6},description:{fontFamily: "Manrope", fontSize:15,lineHeight:21,color:c.textSecondary,marginTop:7,marginBottom:14},
  name:{fontFamily: "ManropeSemi",fontSize:16,color:c.textPrimary},sub:{fontFamily: "Manrope", fontSize:13,lineHeight:18,color:c.textSecondary},
  row:{flexDirection:"row",gap:14,alignItems:"center",minHeight:72,paddingVertical:12,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:c.borderStrong},
  check:{backgroundColor:c.successSoft,padding:6,borderRadius:20},allow:{color:c.accentText,fontFamily: "ManropeSemi",fontSize:14,paddingVertical:8},
  foot:{paddingHorizontal:24,paddingTop:12,paddingBottom:8,width:"100%",maxWidth:480,alignSelf:"center"},
  next:{minHeight:54,borderRadius:30,backgroundColor:c.accent,alignItems:"center",justifyContent:"center"},
  cta:{fontSize:17,color:c.bg,fontFamily: "ManropeBold"},
}));
