import React,{useContext,createContext} from "react";
import {Pressable,Text,TextInput,View} from "react-native";
import {Ionicons} from "@expo/vector-icons";
import {useApp} from "../context/AppContext";
import {useAssistant} from "../context/AssistantContext";
import {usePaper} from "./usePaper";
import type {Task} from "../types";
import type {Feature,Page} from "../domain/assistant";

export const Action=createContext((fn:()=>Promise<unknown>,success?:string)=>{});
export function useWords(){
  const {uiLocale}=useApp();
  const tr=(en:string,hi:string,mr:string)=>({en,hi,mr})[uiLocale];
  const names:Record<Page|"voice"|"text"|"image",string>={
    home:tr("Your assistant","आपका सहायक","तुमचा सहाय्यक"),
    plan:tr("Plan & usage","प्लान और उपयोग","योजना आणि वापर"),
    basic:tr("Basic voice","बेसिक वॉइस","बेसिक व्हॉइस"),
    follow:tr("Follow-ups","फ़ॉलो-अप","फॉलो-अप"),
    import:tr("Shared with Bubble","Bubble के साथ साझा","Bubble सोबत शेअर केलेले"),
    memory:tr("Personal memory","निजी मेमोरी","वैयक्तिक मेमरी"),
    brief:tr("Morning briefing","सुबह का सारांश","सकाळचा आढावा"),
    move:tr("Review new times","नया समय जाँचें","नवीन वेळा तपासा"),
    privacy:tr("Privacy & alerts","गोपनीयता और अलर्ट","गोपनीयता आणि सूचना"),
    voice:tr("AI voice","AI वॉइस","AI व्हॉइस"),
    text:tr("Typed & shared text","लिखा और साझा टेक्स्ट","लिखित आणि शेअर केलेला मजकूर"),
    image:tr("Screenshot to task","स्क्रीनशॉट से काम","स्क्रीनशॉटवरून काम"),
  };
  const fmt=(time:string|number|null)=>time?new Date(time).toLocaleString(uiLocale+"-IN",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit"}):tr("No time","समय तय नहीं","वेळ ठरलेली नाही");
  const roles={guest:tr("Guest","मेहमान","पाहुणे"),free:tr("Free","मुफ़्त","मोफत"),trial:tr("Trial","ट्रायल","ट्रायल"),premium:"Premium"};
  return {tr,names,fmt,roles};
}
export function Copy({children,kind="body"}:React.PropsWithChildren<{kind?:"title"|"body"|"accent"|"label"|"bold"|"success"}>){
  const c=usePaper();
  return <Text style={{
    title:{fontFamily:"Gelasio",fontSize:24,lineHeight:31,color:c.textPrimary,letterSpacing:-.55},
    body:{fontFamily:"Manrope",fontSize:14,lineHeight:21,color:c.textSecondary},
    accent:{fontFamily:"GelasioItalic",fontSize:18,color:c.accentText},
    label:{fontFamily:"ManropeBold",fontSize:11,letterSpacing:1,textTransform:"uppercase" as const,color:c.textMuted},
    bold:{fontFamily:"ManropeBold",fontSize:15,color:c.textPrimary},
    success:{fontFamily:"ManropeBold",fontSize:14,color:c.success},
  }[kind]}>{children}</Text>
}
export function Box({children}:React.PropsWithChildren){
  const c=usePaper();
  return <View style={{backgroundColor:c.surfaceTinted,padding:16,borderRadius:21,gap:10}}>{children}</View>
}
export function Button({label,press,secondary,disabled}:{label:string;press:()=>void;secondary?:boolean;disabled?:boolean}){
  const c=usePaper();
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={press}
    style={({pressed})=>({paddingHorizontal:15,paddingVertical:13,minHeight:46,alignItems:"center",justifyContent:"center",
      borderRadius:28,backgroundColor:secondary?"transparent":c.accent,opacity:disabled?.42:pressed?.65:1})}>
    <Text style={{fontFamily:"ManropeBold",fontSize:15,textAlign:"center",color:secondary?c.accentText:c.onAccent}}>{label}</Text>
  </Pressable>
}
type Icon=React.ComponentProps<typeof Ionicons>["name"];
export function Row({title,sub,icon,press,checked}:{title:string;sub?:string;icon?:Icon;press?:()=>void;checked?:boolean}){
  const c=usePaper();
  return <Pressable accessibilityRole={checked!==undefined?"checkbox":press?"button":"text"}
    accessibilityState={{checked}} disabled={!press} onPress={press}
    style={({pressed})=>({flexDirection:"row",gap:12,alignItems:"center",paddingVertical:13,
      borderBottomColor:c.border,borderBottomWidth:.7,opacity:pressed?.6:1})}>
    {(icon||checked!==undefined)&&<View style={{borderRadius:20,padding:8,backgroundColor:checked?c.success:c.surfaceElevated}}>
      <Ionicons name={checked?"checkmark":icon||"ellipse-outline"} size={18} color={checked?c.bg:c.textPrimary}/>
    </View>}
    <View style={{flex:1,gap:3}}><Copy kind="bold">{title}</Copy>{!!sub&&<Copy>{sub}</Copy>}</View>
    {!!press&&checked===undefined&&<Ionicons name="chevron-forward" size={18} color={c.textMuted}/>}
  </Pressable>
}
export function Field({label,value,change,hint,max=120,multi=false}:{label:string;value:string;change:(v:string)=>void;hint?:string;max?:number;multi?:boolean}){
  const c=usePaper();
  return <View style={{gap:6}}><Copy kind="label">{label}</Copy>
    <TextInput multiline={multi} value={value} onChangeText={change} maxLength={max} accessibilityLabel={label}
      placeholder={hint} placeholderTextColor={c.textMuted} style={{fontSize:16,fontFamily:"ManropeSemi",color:c.textPrimary,
        backgroundColor:c.surface,borderColor:c.borderStrong,borderWidth:1,borderRadius:15,padding:13,minHeight:multi?82:48}}/>
  </View>
}
export function Options({labels,index,select}:{labels:string[];index:number;select:(i:number)=>void}){
  const c=usePaper();
  return <View style={{flexDirection:"row",gap:6,flexWrap:"wrap"}}>{labels.map((item,i)=>
    <Pressable key={i} onPress={()=>select(i)} accessibilityRole="radio" accessibilityState={{checked:i===index}}
      style={{borderRadius:24,backgroundColor:i===index?c.accent:c.surfaceElevated,padding:13}}>
      <Text style={{fontFamily:"ManropeBold",color:i===index?c.onAccent:c.textPrimary}}>{item}</Text></Pressable>)}</View>
}
export function Gate({tool,children}:React.PropsWithChildren<{tool:Feature}>){
  const a=useAssistant(),{isOffline}=useApp(),{tr,names}=useWords();
  if(isOffline||!a.access||a.failed)return <Box>
    <Copy>{tr("AI is unavailable. Your saved tasks are safe.","AI उपलब्ध नहीं है। आपके काम सुरक्षित हैं।","AI उपलब्ध नाही. तुमची कामे सुरक्षित आहेत.")}</Copy>
    <Button secondary label={tr("Check again","फिर जाँचें","पुन्हा तपासा")} press={()=>void a.refresh()}/>
  </Box>
  if(!a.access.remaining[tool])return <Row title={a.access.counts[tool]?names[tool]+tr(" · limit reached"," · सीमा पूरी"," · मर्यादा संपली"):tr("Included in Premium","Premium में शामिल","Premium मध्ये उपलब्ध")}
    sub={a.access.eligible?tr("See the 7-day trial","7 दिन का ट्रायल देखें","७ दिवसांची चाचणी पहा"):names.plan} icon="sparkles-outline" press={()=>a.open("plan")}/>
  return <>{children}<Copy>{names[tool]} · {a.access.remaining[tool]} {tr("left","बाकी","शिल्लक")}</Copy></>
}
export function TaskLink({id}:{id:string}){
  const {tasks,openTaskEditor}=useApp(),a=useAssistant(),{fmt}=useWords();
  const t=tasks.find(t=>t.id===id);
  if(!t)return null;
  return <Row title={t.title} icon={t.status==="completed"?"checkmark-circle":"time-outline"} sub={fmt(t.due)}
    press={()=>{a.close();openTaskEditor(t)}}/>
}
export function contextFor(tasks:Task[]){
  return tasks.slice(0,50).map(({id,title,due,status,priority})=>({id,title,due,status,priority}));
}
export const useAction=()=>useContext(Action);
