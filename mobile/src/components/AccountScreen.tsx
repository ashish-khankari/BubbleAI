import React, {useEffect, useRef, useState} from "react";
import {ActivityIndicator, Alert, BackHandler, Image, Keyboard, Linking, Pressable,
  ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {useRouter} from "expo-router";
import Animated, {FadeInDown, useReducedMotion} from "react-native-reanimated";
import Svg, {Path, Rect} from "react-native-svg";
import {useApp} from "../context/AppContext";
import {useAuth} from "../context/AuthContext";
import {COLORS as c} from "../constants/theme";
import {usernameAddress, validateUsernameForm, validateEmailForm, type PasswordMode, type Result} from "../domain/auth";
import {accountCopy} from "../i18n/onboarding";
import {WelcomeSky} from "./Welcome";

type Mode = "choose" | PasswordMode;
type ActionProps = {title:string; press:()=>void; kind?:"google"|"username"|"email"|"link"|"danger"};

function Action({title, press, kind}: ActionProps) {
  const plain = kind==="link" || kind==="danger";
  const method = kind==="email" || kind==="username";
  const color = kind==="google" ? "#1F1F1F" : method ? c.textPrimary :
    kind==="danger" ? c.danger : plain ? c.accentText : c.bg;
  return <Pressable accessibilityRole="button" onPress={press}
    style={({pressed})=>[s.action,plain?s.plain:kind==="google"?s.google:method?s.method:s.primary,
      pressed && {opacity:.74,transform:[{scale:.985}]}]}>
    {kind==="google" && <View style={s.googleLogo}>
      <Image source={require("../../assets/google-signin.png")} style={{width:40,height:40}}/>
    </View>}
    {kind==="email" && <Svg width={21} height={21} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.7}>
      <Rect x={2} y={4} width={20} height={16} rx={4}/><Path d="m3 6 9 7 9-7"/>
    </Svg>}
    {kind==="username" && <Svg width={21} height={21} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.7}>
      <Path d="M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21c0-9 16-9 16 0" strokeLinecap="round"/>
    </Svg>}
    <Text style={[s.label,{color,fontWeight:kind==="google"?"500":"600",fontSize:plain?15:16}]}>{title}</Text>
  </Pressable>;
}

export function AccountScreen({onBack}: {onBack?:()=>void}) {
  const router = useRouter();
  const {width,height} = useWindowDimensions();
  const small = height<750 || width<365;
  const onboarding = !!onBack;
  const {uiLocale,t,settings,updateSettings} = useApp();
  const {user,perform,signOut} = useAuth();
  const tr = accountCopy(uiLocale);
  const member = !!user && !user.anonymous;
  const pending = member && !!user.email && !user.verified && !user.google;
  const [mode,setMode] = useState<Mode>("choose");
  const [useUsername,setUseUsername] = useState(false);
  const [address,setAddress] = useState("");
  const [password,setPassword] = useState("");
  const [confirmation,setConfirmation] = useState("");
  const [shown,setShown] = useState(false);
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const [error,setError] = useState("");
  const locked = useRef(false);
  const passwordInput = useRef<TextInput>(null);
  const confirmationInput = useRef<TextInput>(null);
  const reduced = useReducedMotion();
  const form = !member && mode!=="choose";
  const creatingUsername = useUsername && mode==="register";
  const identifierLabel = tr(useUsername?"username":"address");

  function switchTo(next:Mode) {
    Keyboard.dismiss();
    setNotice(""); setError(""); setPassword(""); setConfirmation(""); setShown(false);
    if (next==="choose") { setAddress(""); setUseUsername(false); }
    setMode(next);
  }

  function back() {
    if (locked.current) return;
    if (form) switchTo(mode==="reset"?"login":"choose");
    else if (onBack) onBack();
    else if (router.canGoBack()) router.back();
    else router.replace("/");
  }
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { back(); return true; });
    return () => sub.remove();
  });

  async function run(action:()=>Promise<void>) {
    if (locked.current) return;
    Keyboard.dismiss();
    locked.current = true;
    setBusy(true); setNotice(""); setError("");
    try { await action(); }
    catch { setError(tr("failed")); }
    finally { setBusy(false); locked.current = false; }
  }

  function ok(result:Result) {
    if (result==="ok") return true;
    if (result!=="cancel") setError(tr(result));
    return false;
  }

  async function enter(guest:boolean) {
    if (!onboarding && settings.onboardingCompleted) {
      await updateSettings({guestRequested:guest});
      if (router.canGoBack()) router.back();
      else router.replace("/");
      return;
    }
    await updateSettings({guestRequested:guest, consentAccepted:true, onboardingCompleted:true});
    router.replace("/");
  }

  async function signedIn(sendVerification=false) {
    switchTo("choose");
    if (!onboarding) await updateSettings({guestRequested:false});
    if (sendVerification) {
      const sent = await perform(auth=>auth.verify());
      if (sent==="ok") setNotice(tr("sent"));
      else setError(tr("retry"));
    } else if (onboarding) {
      await enter(false);
    }
  }

  function submit() {
    if (mode==="choose") return;
    void run(async()=>{
      if (mode==="reset") {
        if (useUsername || !ok(validateEmailForm(mode,address,password))) return;
        if (ok(await perform(auth=>auth.reset(address.trim())))) {
          switchTo("login");
          setNotice(tr("resetSent"));
        }
        return;
      }
      const register = mode==="register";
      const validation = useUsername ? validateUsernameForm(mode,address,password,confirmation)
        : validateEmailForm(mode,address,password);
      if (!ok(validation)) return;
      const loginId = useUsername ? usernameAddress(address) : address.trim();
      if (!loginId) return;
      const result = await perform(auth=>auth.email(loginId,password,register));
      if (useUsername && result==="exists") setError(tr("usernameTaken"));
      else if (useUsername && result==="invalid") setError(tr("usernameInvalid"));
      else if (useUsername && result==="badEmail") setError(tr("failed"));
      else if (ok(result)) await signedIn(register && !useUsername);
    });
  }

  function confirmDeletion() {
    Alert.alert(tr("deleteAccount"),tr("deleteBody"),[
      {text:t.cancel,style:"cancel"},
      {text:t.delete,style:"destructive",onPress:()=>void run(async()=>{
        if (ok(await signOut(true))) switchTo("choose");
      })},
    ]);
  }

  const title = member ? (pending?"verify":"account") : mode==="choose" ? (onboarding?"welcome":"account") : mode;
  return <SafeAreaView style={s.safe} edges={["left","right","bottom"]}>
    <ScrollView key={member?"member":mode} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
      contentContainerStyle={{flexGrow:1}}>
      <WelcomeSky step={2} back={back} compact={form || !onboarding || member}/>
      <Animated.View entering={reduced?undefined:FadeInDown.duration(290)} style={[s.content,small&&{gap:12,paddingBottom:6}]}>
        <View style={s.heading}>
          <Text accessibilityRole="header" style={[s.title,uiLocale==="en"&&{letterSpacing:-.9},small&&{fontSize:26}]}>{tr(title)}</Text>
          {member && <Text selectable style={s.description}>{user.username || user.email}</Text>}
          {!form && !member && <Text style={s.description}>{tr(onboarding?"later":"local")}</Text>}
          {member && user.username && <Text style={s.note}>{tr("noRecovery")}</Text>}
          {member && user.email && !pending && <Text style={s.success}>{user.google?"Google":tr("verified")}</Text>}
          {form && useUsername && <Text style={s.description}>{tr(creatingUsername?"noRecovery":"usernameLogin")}</Text>}
        </View>
        <View pointerEvents={busy?"none":"auto"} accessibilityState={{busy}} style={s.options}>
          {member ? <>
            {pending && <>
              <Action title={tr("check")} press={()=>void run(async()=>{
                let verified = false;
                const result = await perform(async auth=>{
                  const status = await auth.refresh();
                  verified = !!auth.current()?.verified;
                  return status;
                });
                if (ok(result) && !verified) setNotice(tr("pending"));
              })}/>
              <Action title={tr("resend")} kind="link" press={()=>void run(async()=>{
                if (ok(await perform(auth=>auth.verify()))) setNotice(tr("sent"));
              })}/>
            </>}
            <Text style={s.description}>{tr("local")}</Text>
            {onboarding && <Action title={tr("done")} press={()=>void run(()=>enter(false))}/>}
            <Action title={tr("logout")} kind="link" press={()=>void run(async()=>{
              if (ok(await signOut())) switchTo("choose");
            })}/>
          </> : mode==="choose" ? <>
            {(onboarding || (!user && !settings.guestRequested)) &&
              <Action title={tr("guest")} press={()=>void run(()=>enter(true))}/>}
            <Action kind="google" title={tr("google")} press={()=>void run(async()=>{
              if (ok(await perform(auth=>auth.google()))) await signedIn();
            })}/>
            <View style={s.methods}>
              <Action kind="username" title={tr("username")} press={()=>{setUseUsername(true); switchTo("login");}}/>
              <Action kind="email" title={tr("email")} press={()=>{setUseUsername(false); switchTo("login");}}/>
            </View>
          </> : <>
            <Text style={s.fieldName}>{identifierLabel}</Text>
            <TextInput accessibilityLabel={identifierLabel} value={address} onChangeText={setAddress}
              style={s.field} placeholder={useUsername?tr("usernameExample"):"name@example.com"} placeholderTextColor={c.textMuted}
              keyboardType={useUsername?"default":"email-address"} autoCapitalize="none" autoCorrect={false}
              autoComplete={useUsername?"username":"email"}
              returnKeyType={mode==="reset"?"send":"next"} editable={!busy}
              onSubmitEditing={()=>mode==="reset"?submit():passwordInput.current?.focus()}/>
            {creatingUsername && <Text style={s.hint}>{tr("badUsername")}</Text>}
            {mode!=="reset" && <>
              <Text style={s.fieldName}>{tr("password")}</Text>
              <View style={s.pass}>
                <TextInput ref={passwordInput} accessibilityLabel={tr("password")} value={password}
                  style={[s.field,{flex:1,backgroundColor:"transparent"}]} onChangeText={setPassword} secureTextEntry={!shown}
                  placeholder={tr(creatingUsername?"usernamePassword":mode==="register"?"passwordHint":"password")} placeholderTextColor={c.textMuted}
                  autoCapitalize="none" autoCorrect={false} autoComplete={mode==="register"?"new-password":"current-password"}
                  returnKeyType={creatingUsername?"next":"go"} editable={!busy}
                  onSubmitEditing={()=>creatingUsername?confirmationInput.current?.focus():submit()}/>
                <Pressable accessibilityRole="button" onPress={()=>setShown(!shown)} style={s.show}>
                  <Text style={{color:c.accent}}>{tr(shown?"hide":"show")}</Text>
                </Pressable>
              </View>
            </>}
            {creatingUsername && <>
              <Text style={s.fieldName}>{tr("confirm")}</Text>
              <TextInput ref={confirmationInput} accessibilityLabel={tr("confirm")} value={confirmation}
                onChangeText={setConfirmation} style={s.field} secureTextEntry={!shown}
                autoCapitalize="none" autoCorrect={false} autoComplete="new-password" editable={!busy}
                returnKeyType="go" onSubmitEditing={submit}/>
            </>}
            {mode==="login" && !useUsername && <Pressable accessibilityRole="button" onPress={()=>switchTo("reset")} style={s.forgot}>
              <Text style={{color:c.accent}}>{tr("forgot")}</Text>
            </Pressable>}
            {!!error && <Text accessibilityLiveRegion="polite" style={[s.description,{color:c.warning}]}>{error}</Text>}
            <View style={{marginTop:8}}>
              <Action title={tr(mode==="reset"?"send":mode)} press={submit}/>
            </View>
            {mode!=="reset" && <Action kind="link" title={tr(mode==="register"?"existing":"newAccount")}
              press={()=>switchTo(mode==="register"?"login":"register")}/>}
          </>}
          {busy && <ActivityIndicator color={c.accent} size="small"/>}
          {!!(notice||(!form && error)) && <Text accessibilityLiveRegion="polite"
            style={[s.description,{color:error?c.warning:c.success}]}>{error||notice}</Text>}
          {user && !onboarding && !form && <Action kind="danger" title={tr("deleteAccount")} press={confirmDeletion}/>}
        </View>
        {!member && (onboarding || form) && <View style={s.legal}>
          {!form && <Text style={s.note}>{tr("disclosure")}</Text>}
          <Text style={s.note}>{tr("legal")}</Text>
          <View style={s.links}>
            {(["terms","privacy"] as const).map(path=>
              <Pressable key={path} accessibilityRole="link" style={s.link} onPress={()=>{
                Linking.openURL("https://bubble-ai-backend.bubbleaiworkersdev.workers.dev/"+path)
                  .catch(()=>setError(tr("network")));
              }}><Text style={s.linkText}>{tr(path)}</Text></Pressable>)}
          </View>
        </View>}
      </Animated.View>
    </ScrollView>
  </SafeAreaView>;
}

const s=StyleSheet.create({
  safe:{flex:1,backgroundColor:c.bg},
  content:{flexGrow:1,justifyContent:"space-evenly",gap:22,paddingTop:10,paddingBottom:20,paddingHorizontal:24,
    width:"100%",maxWidth:476,alignSelf:"center"},
  heading:{gap:9},
  title:{fontSize:32,fontWeight:"800",color:c.textPrimary,textAlign:"center"},
  description:{fontSize:15,lineHeight:22,color:c.textSecondary,textAlign:"center"},
  success:{fontSize:14,textAlign:"center",color:c.success},
  options:{gap:10},
  action:{minHeight:55,paddingHorizontal:15,borderRadius:30,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:10},
  label:{textAlign:"center",flexShrink:1},
  primary:{backgroundColor:c.accent},
  google:{backgroundColor:"#FFF"},
  googleLogo:{width:24,height:24,overflow:"hidden",alignItems:"center",justifyContent:"center"},
  methods:{flexDirection:"row",gap:10},
  method:{flex:1,borderColor:c.borderStrong,borderWidth:1,gap:7,paddingHorizontal:8,paddingVertical:8},
  hint:{fontSize:13,lineHeight:18,color:c.textMuted,paddingHorizontal:4},
  plain:{minHeight:48},
  fieldName:{color:c.textSecondary,fontSize:14,paddingLeft:4,fontWeight:"500"},
  field:{minHeight:55,borderRadius:17,backgroundColor:c.surface,color:c.textPrimary,fontSize:16,paddingHorizontal:16},
  pass:{borderRadius:17,backgroundColor:c.surface,flexDirection:"row",alignItems:"center"},
  show:{minHeight:48,paddingHorizontal:16,justifyContent:"center"},
  forgot:{minHeight:44,alignSelf:"flex-end",justifyContent:"center",paddingHorizontal:5},
  legal:{gap:6},
  note:{fontSize:13,lineHeight:19,color:c.textMuted,textAlign:"center"},
  links:{flexDirection:"row",justifyContent:"center",flexWrap:"wrap",columnGap:19},
  link:{minHeight:44,justifyContent:"center"},
  linkText:{fontSize:13,color:c.accent,textDecorationLine:"underline"},
});
