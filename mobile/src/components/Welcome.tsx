import React, {useEffect, useState} from "react";
import {Alert, Pressable, StyleSheet, Text, useWindowDimensions, View} from "react-native";
import {useSafeAreaInsets} from "react-native-safe-area-context";
import {StatusBar} from "expo-status-bar";
import Animated, {cancelAnimation, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming} from "react-native-reanimated";
import Svg,{Circle,Path} from "react-native-svg";
import {useIsFocused} from "@react-navigation/native";
import {COLORS as c} from "../constants/theme";
import {useApp} from "../context/AppContext";
import {accountCopy, reminderExamples} from "../i18n/onboarding";
import {Illustration, LivingSky, ground, paper, coastFor} from "./LivingSky";
import {Glyph, useSky} from "./SkyFrame";

export function Wordmark({size=22,ink=c.textPrimary}:{size?:number;ink?:string}) {
  return <View style={{flexDirection:"row",alignItems:"center",gap:size*.24}}>
    <Svg width={size*1.16} height={size*1.16} viewBox="0 0 30 30">
      <Circle cx={12} cy={17} r={9} fill="none" stroke={ink} strokeWidth={5}/>
      <Circle cx={24} cy={5} r={4.2} fill="#E64D1E"/>
    </Svg>
    <Text maxFontSizeMultiplier={1.15} style={{fontFamily:"ManropeBold",fontSize:size,letterSpacing:-size*.055,color:ink}}>
      Bubble <Text style={{fontFamily:"Manrope"}}>AI</Text>
    </Text>
  </View>;
}


const locales = {en:"English",hi:"हिन्दी",mr:"मराठी"};

export function WelcomeSky({step, back, compact=false}: {step:number; back?:()=>void; compact?:boolean}) {
  const {uiLocale,updateSettings} = useApp();
  const tr = accountCopy(uiLocale);
  const {height,width} = useWindowDimensions();
  const {top,bottom} = useSafeAreaInsets();
  const sky = useSky();
  const focused = useIsFocused();
  const available=height-top-bottom;
  const vista=step===2 && !compact;
  const total=top+(compact?74:vista?Math.min(226,available*.29):step===0?
    Math.max(202,Math.min(width*.98,available*.455)):Math.max(185,Math.min(320,available*.39)));
  const choose = () => Alert.alert(tr("language"), undefined, (Object.keys(locales) as (keyof typeof locales)[]).map(uiLanguage => ({
    text: locales[uiLanguage], onPress: () => void updateSettings({uiLanguage}).catch(() => Alert.alert(tr("failed"))),
  })), {cancelable:true});
  const ink=vista?sky.ink:c.textPrimary;
  const bg=vista?paper[coastFor(sky)]:step===0?"#FFE5B7":c.bg;
  return <View style={{height:total,overflow:"hidden",backgroundColor:bg}}>
    {focused && <StatusBar style={vista && sky.night?"light":"dark"} backgroundColor={bg}/>}
    {vista && <LivingSky sky={sky} width={width} height={total} banner/>}
    {step===0 && <Illustration scene="voice"/>}
    {step===1 && <View style={{position:"absolute",alignSelf:"center",bottom:0}}>
      <Illustration scene="plane" size={total-top-50}/>
    </View>}
    <View style={[s.top,{paddingTop:top+8}]}>
      {back && <Pressable onPress={back} accessibilityRole="button" accessibilityLabel={tr("back")} style={s.back}>
        <Glyph name="previous" ink={ink}/>
      </Pressable>}
      <Wordmark ink={ink} size={width<360?17:21}/>
      <Pressable onPress={choose} accessibilityRole="button" accessibilityLabel={tr("language")+", "+locales[uiLocale]} style={s.language}>
        <Text style={s.locale} maxFontSizeMultiplier={1.3}>{locales[uiLocale]}</Text>
        <Glyph name="menu" size={17} ink={c.textPrimary}/>
      </Pressable>
    </View>
  </View>;
}

// A local, replayable demonstration. The mic is an illustration, never a recorder.
export function Example({floating}: {floating:boolean}) {
  const {uiLocale} = useApp();
  const tr = accountCopy(uiLocale);
  const reduced = useReducedMotion();
  const [replay, setReplay] = useState(0);
  const [saved, setSaved] = useState(false);
  const quote = floating ? tr("chat") : "“"+reminderExamples[uiLocale==="mr"?"mr-IN":uiLocale==="hi"?"hi-IN":"en-IN"]+"”";
  const result = floating ? tr("flowers") : tr("task");
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    pulse.value = withRepeat(withTiming(1,{duration:690}),4,true);
    const timer = setTimeout(() => setSaved(true), 2050);
    return () => {clearTimeout(timer); cancelAnimation(pulse);};
  }, [replay,reduced,pulse]);
  const glow = useAnimatedStyle(() => ({opacity:0.38*(1-pulse.value),transform:[{scale:1+pulse.value*.55}]}));
  return <Pressable accessibilityRole="button" accessibilityLabel={[tr("replay"),quote,result,floating?"":tr("due")].join(". ")}
    onPress={() => {setSaved(false); setReplay(n=>n+1);}}
    style={({pressed})=>[s.example,pressed&&{opacity:.75}]}>
    <View style={[s.voiceLine,floating&&{flexDirection:"row-reverse"}]}>
      <View style={s.mic}>
        {!saved && !reduced && <Animated.View style={[s.ring,glow]}/>}
        <Glyph name="mic" size={23} ink={ground}/>
      </View>
      <Text style={[s.quote,floating&&{textAlign:"right"}]}>{quote}</Text>
    </View>
    <Animated.View key={replay} style={[s.result, !saved && !reduced && {opacity:0}]}>
      {(saved || reduced) && <Animated.View entering={reduced?undefined:FadeInDown.duration(360)} style={s.resultLine}>
        <View style={s.check}><Svg width={16} height={16} viewBox="0 0 16 16">
          <Path d="M3 8l3.5 3.5L13 4.5" fill="none" stroke={c.success} strokeWidth={2} strokeLinecap="round"/>
        </Svg></View>
        <View style={{flex:1}}>
          <Text style={s.task}>{result}</Text>
          {!floating && <Text style={s.due}>{tr("due")}</Text>}
        </View>
        <Svg width={20} height={20} viewBox="0 0 24 24">
          <Path d="M3 11a9 9 0 1 1 2 7M3 5v6h6" fill="none" stroke={c.textMuted} strokeWidth={1.7} strokeLinecap="round"/>
        </Svg>
      </Animated.View>}
    </Animated.View>
  </Pressable>;
}

const s=StyleSheet.create({
  top:{flexDirection:"row",alignItems:"center",paddingHorizontal:22,gap:6},
  back:{minHeight:48,minWidth:44,justifyContent:"center",marginLeft:-4},
  language:{backgroundColor:c.bg,borderRadius:24,paddingHorizontal:12,marginLeft:"auto",minHeight:42,flexDirection:"row",alignItems:"center",gap:5},
  locale:{color:c.textPrimary,fontSize:14,fontFamily: "ManropeSemi"},
  example:{maxWidth:370,width:"100%",alignSelf:"center",gap:10,paddingTop:8},
  voiceLine:{flexDirection:"row",alignItems:"center",gap:14,paddingHorizontal:12},
  mic:{width:44,height:44,alignItems:"center",justifyContent:"center",backgroundColor:"#E64D1E",borderRadius:24},
  ring:{position:"absolute",height:47,width:47,borderRadius:24,backgroundColor:"#E64D1E"},
  quote:{flex:1,color:c.textPrimary,fontSize:16,lineHeight:23,fontFamily: "Manrope"},
  result:{minHeight:72,justifyContent:"center"},
  resultLine:{flexDirection:"row",gap:12,alignItems:"center",backgroundColor:c.surface,
    borderWidth:1,borderColor:c.border,borderRadius:22,paddingHorizontal:17,paddingVertical:13},
  check:{height:26,width:26,borderRadius:14,alignItems:"center",justifyContent:"center",backgroundColor:c.successSoft},
  task:{fontSize:16,color:c.textPrimary,fontFamily: "ManropeSemi"},
  due:{fontFamily: "Manrope", fontSize:13,color:c.accentText,marginTop:3},
});
