import React,{useEffect,useRef,useState} from "react";
import {AppState,Keyboard,KeyboardAvoidingView,Modal,Pressable,ScrollView,Text,useWindowDimensions,View} from "react-native";
import {useSafeAreaInsets} from "react-native-safe-area-context";
import {useRouter} from "expo-router";
import {Ionicons} from "@expo/vector-icons";
import {useReducedMotion} from "react-native-reanimated";
import {useAssistant} from "../context/AssistantContext";
import {useApp} from "../context/AppContext";
import {day,features,type Page} from "../domain/assistant";
import {assistantNative} from "../services/assistant";
import {requestNotificationPermission} from "../services/notifications";
import {LivingSky} from "./LivingSky";
import {useSky} from "./SkyProvider";
import {usePaper} from "./usePaper";
import {Feedback} from "./Feedback";
import {Action,Box,Button,Copy,Row,useAction,useWords} from "./AssistantKit";
import {Brief,Follow,Memory,Move,Review} from "./AssistantTools";

export function AssistantEntry({page="home",target,before}:{page?:Page;target?:string;before?:()=>void}){
  const a=useAssistant(),c=usePaper(),{tr,names,fmt,roles}=useWords(),{tasks}=useApp();
  const role=a.access?.role||(a.owner?"free":"guest");
  const end=a.access?.end||0;
  const remaining=a.access?.remaining.voice||0;
  const trial=role==="trial";
  const endsSoon=trial&&end-a.now<=2*day&&a.prefs.endingSeen!==end;
  const ended=role==="free"&&end>0&&end<=a.now&&a.prefs.seen!==end;
  const invite=a.access?.eligible&&!a.prefs.dismissed;
  const morning=tasks.some(t=>t.status!=="completed"&&t.due&&Date.parse(t.due)<new Date().setHours(24,0,0,0))&&a.prefs.morning&&["trial","premium"].includes(role)&&new Date().getHours()>=a.prefs.hour&&new Date().getHours()<12;
  const dueCheck=a.prefs.checks.find(x=>x.times.some(t=>a.now>=t&&a.now<t+7200000)&&tasks.some(t=>t.id===x.id&&t.status!=="completed"&&t.due===x.due));
  const home=page==="home";
  const special=home&&!dueCheck&&(endsSoon||ended||invite);
  const destination=home&&dueCheck?"follow":special?"plan":home&&morning?"brief":page;
  const roleName=trial?roles.trial+" · "+Math.ceil((end-a.now)/day)+tr(" days left"," दिन बाकी"," दिवस बाकी"):roles[role];
  const body=ended?tr("Trial ended · Tasks and backup stay","ट्रायल खत्म · काम सुरक्षित हैं","ट्रायल संपले · कामे सुरक्षित आहेत"):
    endsSoon?tr("Trial ends ","ट्रायल खत्म ","ट्रायल संपेल ")+fmt(end):
    invite?tr("Try Premium for 7 days","7 दिन Premium आज़माएँ","७ दिवस Premium वापरून पहा"):
    roleName+" · "+(remaining?remaining+" "+names.voice+(trial?" / 7":""):names.basic);
  const dismiss=()=>void a.save(ended?{seen:end}:endsSoon?{endingSeen:end}:{dismissed:true}).catch(()=>{});
  return <View style={{flexDirection:"row",alignItems:"center",backgroundColor:c.surfaceTinted,borderRadius:18,marginVertical:6}}>
    <Pressable onPress={()=>{before?.();a.open(destination,target||(home?dueCheck?.id:undefined))}} accessibilityRole="button"
      style={({pressed})=>({flex:1,flexDirection:"row",alignItems:"center",gap:10,padding:14,opacity:pressed?.6:1})}>
      <Ionicons name={destination==="brief"?"sunny-outline":destination==="move"?"calendar-outline":destination==="follow"?"notifications-outline":"sparkles-outline"} size={19} color={c.accentText}/>
      <View style={{flex:1,gap:3}}><Text style={{fontFamily:"ManropeBold",color:c.textPrimary,fontSize:14}}>
        {home&&destination==="home"?names.home:home&&destination==="plan"?body:names[destination]}</Text>
        {(page==="plan"||home&&!special)&&<Text style={{fontFamily:"Manrope",fontSize:13,color:c.textSecondary}}>{body}</Text>}
      </View>
      <Ionicons name="chevron-forward" size={17} color={c.textSecondary}/>
    </Pressable>
    {special&&<Pressable accessibilityLabel={tr("Dismiss","हटाएँ","बंद करा")} accessibilityRole="button" onPress={dismiss} style={{padding:13}}>
      <Ionicons name="close" size={19} color={c.textMuted}/></Pressable>}
  </View>
}

function Hub(){
  const a=useAssistant(),{names,tr}=useWords();
  return <>
    <Copy kind="accent">{tr("A little help with your day","आपके दिन में थोड़ी मदद","तुमच्या दिवसासाठी थोडी मदत")}</Copy>
    <View>
      <Row title={names.follow} sub={tr("Check back until it’s done","काम पूरा होने तक याद दिलाएँ","काम पूर्ण होईपर्यंत आठवण")} icon="notifications-outline" press={()=>a.open("follow")}/>
      <Row title={names.memory} sub={tr("Ask about your tasks","कामों के बारे में पूछें","कामांबद्दल विचारा")} icon="search-outline" press={()=>a.open("memory")}/>
      <Row title={names.image} sub={tr("Review a screenshot or message","स्क्रीनशॉट या संदेश जाँचें","स्क्रीनशॉट किंवा संदेश तपासा")} icon="images-outline" press={()=>a.open("import")}/>
      <Row title={names.brief} sub={tr("See what needs you today","आज के काम देखें","आजची कामे पहा")} icon="sunny-outline" press={()=>a.open("brief")}/>
      <Row title={names.move} sub={tr("Make room for overdue tasks","देर हुए कामों का समय बदलें","उशीर झालेल्या कामांना वेळ द्या")} icon="calendar-outline" press={()=>a.open("move")}/>
    </View>
    <AssistantEntry page="plan"/>
    <Row title={names.basic} icon="mic-outline" press={()=>a.open("basic")}/>
    <Row title={names.privacy} icon="shield-checkmark-outline" press={()=>a.open("privacy")}/>
  </>
}
function Plan(){
  const a=useAssistant(),{names,roles,tr,fmt}=useWords(),router=useRouter(),act=useAction();
  const status=a.access;
  const [confirm,setConfirm]=useState(false);
  const {isOffline}=useApp();
  const guest=!a.owner;
  const trial=status?.role==="trial";
  const ended=status?.role==="free"&&!!status.end;
  return <>
    <Copy kind="title">{ended?tr("Your trial has ended","ट्रायल खत्म हो गया","ट्रायल संपले"):roles[status?.role||(guest?"guest":"free")]}</Copy>
    {(a.failed||!status||isOffline)&&<Box>
      <Copy>{a.verificationFailed?tr("We couldn’t verify this copy of Bubble. Check your connection and update through Google Play. You can still use Basic voice and type tasks.","ऐप की पुष्टि नहीं हुई। कनेक्शन जाँचें और Google Play से अपडेट करें। आप बोलकर या लिखकर काम जोड़ सकते हैं।","ॲपची पडताळणी झाली नाही. कनेक्शन तपासा आणि Google Play वरून अपडेट करा. बोलून किंवा लिहून कामे जोडा."):tr("Connect to check your latest usage. Basic voice and manual entry remain available.","उपयोग देखने के लिए कनेक्ट करें।","वापर पाहण्यासाठी कनेक्ट करा.")}</Copy>
      <Button secondary label={tr("Refresh","फिर जाँचें","पुन्हा तपासा")} press={()=>act(async()=>{if(!await a.refresh())throw Error()})}/>
    </Box>}
    {guest?<Box><Copy>{tr("Your tasks stay on this phone. Sign in for automatic backup and a seven-day trial you can start when ready.","काम इस फ़ोन पर हैं। बैकअप और ट्रायल के लिए साइन इन करें।","कामे या फोनवर आहेत. बॅकअप आणि ट्रायलसाठी साइन इन करा.")}</Copy>
      <Button label={tr("Sign in","साइन इन","साइन इन")} press={()=>{a.close();router.push("/account")}}/></Box>:
      <Copy>{tr("Tasks, reminders, Basic voice and cloud backup stay available on Free.","मुफ़्त में काम, रिमाइंडर, बेसिक वॉइस और बैकअप जारी हैं।","मोफत योजनेत कामे, आठवणी, बेसिक व्हॉइस आणि बॅकअप सुरू राहतील.")}</Copy>}
    {(trial||status?.role==="premium")&&<Box>
      <Copy kind="bold">{tr("Ends ","खत्म ","संपेल ")+fmt(status.end)}</Copy>
      {trial&&<><Copy>{tr("No automatic charge. Voice resets at ","कोई शुल्क नहीं। वॉइस रीसेट ","शुल्क नाही. व्हॉइस रीसेट ")+fmt(status.reset)}</Copy>
        {status.end-a.now>day&&<Row checked={a.prefs.trialAlert} title={tr("Remind me a day before","एक दिन पहले याद दिलाएँ","एक दिवस आधी आठवण द्या")}
          press={()=>act(async()=>{if(!a.prefs.trialAlert&&!await requestNotificationPermission())throw Error("permission");await a.save({trialAlert:!a.prefs.trialAlert})})}/>}</>}
    </Box>}
    {status&&<View>{features.filter(t=>status.counts[t]).map(t=><View key={t} style={{flexDirection:"row",justifyContent:"space-between",paddingVertical:7}}>
      <Copy>{names[t]}</Copy><Copy kind="bold">{status.remaining[t]} / {status.counts[t]}</Copy></View>)}</View>}
    {status?.eligible&&<Box>
      <Copy kind="title">{tr("Seven days of Premium","सात दिन Premium","सात दिवस Premium")}</Copy>
      <Copy>{tr("7 AI voice commands per day. One command can create up to five tasks. One morning briefing per day.","हर दिन 7 AI वॉइस कमांड और एक सुबह का सारांश। एक कमांड में 5 काम तक।","दररोज ७ AI व्हॉइस कमांड आणि एक सकाळचा आढावा. एका कमांडमध्ये ५ कामांपर्यंत.")}</Copy>
      <Copy kind="label">{tr("Across the full trial","पूरे ट्रायल में","संपूर्ण ट्रायलमध्ये")}</Copy>
      <Copy>7 {names.text} · 3 {names.image} · 5 {names.follow} · 5 {names.memory} · 3 {names.move}</Copy>
      {confirm&&<Copy kind="bold">{tr("Starts now for 168 hours. Returns to Free automatically. No payment or auto-renewal.","अभी शुरू होगा। 168 घंटे बाद अपने आप मुफ़्त प्लान। कोई शुल्क नहीं।","आता सुरू होईल. १६८ तासांनी आपोआप मोफत योजना. शुल्क नाही.")}</Copy>}
      <Button disabled={isOffline||a.failed} label={confirm?tr("Start my free trial","ट्रायल शुरू करें","ट्रायल सुरू करा"):tr("Review trial","ट्रायल देखें","ट्रायल पहा")}
        press={()=>confirm?act(async()=>{const s=await a.refresh(true);if(s?.role!=="trial")throw Error("changed");setConfirm(false)},tr("Trial started","ट्रायल शुरू","ट्रायल सुरू")):setConfirm(true)}/>
      {confirm&&<Button secondary label={tr("Maybe later","बाद में","नंतर")} press={()=>setConfirm(false)}/>}
    </Box>}
    <Button label={names.home} press={()=>{if(ended)void a.save({seen:status.end}).catch(()=>{});a.resume()}}/>
    <Button secondary label={tr("Compare plans","प्लान की तुलना","योजना तुलना")} press={()=>{a.close();router.navigate("/plans")}}/>
  </>
}
function Privacy(){
  const a=useAssistant(),act=useAction(),{tr,names}=useWords();
  const [confirm,setConfirm]=useState(false);
  const {voiceEnabled,setVoiceEnabled}=useApp();
  return <>
    <Copy kind="title">{tr("You choose what to share","साझा करना आपके हाथ में","काय शेअर करायचे ते तुम्ही ठरवा")}</Copy>
    <Copy>{tr("Gemini receives only the information described before each AI request. Notes and your inbox stay out. Saved preferences, check-ins and the briefing are local to this phone.","हर AI अनुरोध से पहले बताया गया डेटा ही Gemini को जाता है। नोट और इनबॉक्स नहीं।","प्रत्येक विनंतीपूर्वी सांगितलेली माहितीच Gemini ला जाते. नोट्स व इनबॉक्स नाही.")}</Copy>
    <Box>
      <Row title={names.voice} checked={voiceEnabled} press={()=>act(()=>setVoiceEnabled(!voiceEnabled))}/>
      {!!a.owner&&<Row title={names.memory} checked={a.prefs.memory} press={()=>act(()=>a.save({memory:!a.prefs.memory}))}/>}
      <Row title={names.brief} checked={a.prefs.morning} press={()=>a.open("brief")}/>
      <Row title={names.follow+" · "+a.prefs.checks.length} press={()=>a.open("follow")}/>
      <Row title={names.plan} press={()=>a.open("plan")}/>
    </Box>
    <Button secondary label={confirm?tr("Confirm deletion","हटाने की पुष्टि","हटवण्याची खात्री करा"):tr("Forget preferences & briefing","पसंद और सारांश हटाएँ","पसंती आणि आढावा विसरा")}
      press={()=>confirm?act(async()=>{await a.save({memory:false,facts:[],brief:undefined});setConfirm(false)},tr("Cleared","हटाया गया","हटवले")):setConfirm(true)}/>
  </>
}
export function AssistantPanel(){
  const {route,loaded}=useAssistant();
  return route&&loaded?<Screen key={route.key}/>:null;
}
function Screen(){
  const a=useAssistant(),{names,tr,roles}=useWords(),sky=useSky(),c=usePaper(),reduced=useReducedMotion();
  const route=a.route!,page=route.page,role=a.access?.role||(a.owner?"free":"guest");
  const {width,height}=useWindowDimensions(),insets=useSafeAreaInsets();
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState(false);
  const running=useRef(false);
  const back=()=>{if(page==="plan")a.resume();else if(page==="home"||page==="import"||page==="basic"||route.target)a.close();else a.open("home")};
  useEffect(()=>{
    const stop=()=>{assistantNative.stopDictation();if(page==="brief")void assistantNative.speakBrief("","en").catch(()=>{})};
    const sub=AppState.addEventListener("change",state=>{if(state==="background")stop()});
    return ()=>{sub.remove();stop()};
  },[]);
  async function act(fn:()=>Promise<unknown>,success=""){
    if(running.current)return;
    Keyboard.dismiss();running.current=true;setBusy(true);setMessage("");setError(false);
    try{await fn();setMessage(success)}
    catch(e){
      setError(true);
      const key=e instanceof Error?e.message:"";
      const messages:Record<string,string>={
        permission:tr("Allow notifications in Android Settings to get alerts.","सेटिंग में सूचनाएँ चालू करें।","सेटिंग्जमध्ये सूचना सुरू करा."),
        speech:tr("Couldn’t hear you. Try again or type.","आवाज़ नहीं मिली। लिखकर देखें।","आवाज ऐकू आला नाही. लिहून पहा."),
        changed:tr("The list or time changed. Review it again.","सूची या समय बदल गया। फिर जाँचें।","यादी किंवा वेळ बदलली. पुन्हा तपासा."),
        limit:tr("Limit reached. Basic tools are still available.","सीमा पूरी। बेसिक टूल उपलब्ध हैं।","मर्यादा संपली. बेसिक साधने उपलब्ध आहेत."),
        duplicate:tr("This task is already on your list.","यह काम पहले से है।","हे काम आधीच आहे."),
        date:tr("Check the time. Choose a future date.","भविष्य का समय चुनें।","पुढची वेळ निवडा."),
        reading:tr("This device voice is unavailable.","फ़ोन की आवाज़ उपलब्ध नहीं है।","फोनचा आवाज उपलब्ध नाही."),
      };
      setMessage(messages[key]||tr("Couldn’t finish. Check your connection and try again.","कनेक्शन जाँचें और फिर कोशिश करें।","कनेक्शन तपासा आणि पुन्हा प्रयत्न करा."));
    }finally{running.current=false;setBusy(false)}
  }
  const top=insets.top+Math.min(162,height*.2);
  const title=page==="brief"?tr("Your day","आपका दिन","तुमचा दिवस"):page==="import"?tr("Check the details","विवरण जाँचें","तपशील तपासा"):names[page];
  return <Modal visible animationType={reduced?"none":"slide"} onRequestClose={back} statusBarTranslucent>
    <Action.Provider value={act}>
      <KeyboardAvoidingView behavior="height" style={{flex:1,backgroundColor:c.bg,paddingBottom:insets.bottom}}>
        <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{paddingBottom:26}}>
          <View style={{height:top,overflow:"hidden"}}>
            <LivingSky banner sky={sky} height={top} width={width}/>
            <View style={{position:"absolute",top:insets.top+4,left:20,right:20,gap:5}}>
              <View style={{flexDirection:"row",alignItems:"center",gap:10}}>
                <Pressable accessibilityLabel="Back" accessibilityRole="button" hitSlop={9} onPress={back}><Ionicons name="arrow-back-circle-outline" size={30} color={sky.ink}/></Pressable>
                <Text numberOfLines={1} style={{flex:1,fontFamily:"ManropeBold",textTransform:"uppercase",letterSpacing:1,fontSize:11,color:sky.ink}}>{page==="home"?"Bubble AI":names[page]}</Text>
                <Pressable onPress={()=>a.open("plan")} style={{backgroundColor:c.bg,paddingHorizontal:11,paddingVertical:6,borderRadius:20}}><Text style={{fontFamily:"ManropeBold",fontSize:12,color:c.textPrimary}}>{roles[role]}</Text></Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={a.close} hitSlop={8}><Ionicons name="close" size={23} color={sky.ink}/></Pressable>
              </View>
              <Text numberOfLines={1} adjustsFontSizeToFit style={{fontSize:33,width:"82%",fontFamily:"Gelasio",color:sky.ink,letterSpacing:-1}}>{title}</Text>
            </View>
          </View>
          <View pointerEvents={busy?"none":"auto"} style={{gap:16,paddingHorizontal:22,paddingTop:21}}>
            {page==="home"?<Hub/>:page==="plan"?<Plan/>:page==="privacy"?<Privacy/>:page==="follow"?<Follow/>:page==="memory"?<Memory/>:page==="brief"?<Brief/>:page==="move"?<Move/>:<Review basic={page==="basic"}/>}
          </View>
        </ScrollView>
        {(busy||!!message)&&<Pressable onPress={()=>setMessage("")} accessibilityLiveRegion="polite" style={{flexDirection:"row",padding:15,gap:12,alignItems:"center",backgroundColor:error?c.dangerSoft:c.surfaceElevated}}>
          <Feedback kind={busy?"working":error?"error":"success"}/><Text style={{flex:1,color:error?c.danger:c.textPrimary,fontFamily:"ManropeBold"}}>{busy?tr("Working…","जारी है…","सुरू आहे…"):message}</Text>
        </Pressable>}
      </KeyboardAvoidingView>
    </Action.Provider>
  </Modal>
}
