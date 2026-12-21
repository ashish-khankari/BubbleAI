import React, {useEffect, useState} from "react";
import {Alert, Pressable, StyleSheet, Text, useWindowDimensions, View} from "react-native";
import {useSafeAreaInsets} from "react-native-safe-area-context";
import {StatusBar} from "expo-status-bar";
import {useIsFocused} from "@react-navigation/native";
import Animated, {
  cancelAnimation, Easing, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue,
  withRepeat, withTiming,
} from "react-native-reanimated";
import Svg, {Circle, Defs, LinearGradient, Path, Rect, Stop} from "react-native-svg";
import {COLORS as c} from "../constants/theme";
import {useApp} from "../context/AppContext";
import {accountCopy, reminderExamples} from "../i18n/onboarding";
import {LivingSky, ground} from "./LivingSky";
import {cream, Glyph, useSky} from "./SkyFrame";

function Balloon({size}: {size: number}) {
  return <Svg width={size} height={size*1.28} viewBox="0 0 120 154">
    <Defs>
      <LinearGradient id="silk" x1="0" y1="0" x2="0.7" y2="1">
        <Stop offset="0" stopColor="#FFAC58"/><Stop offset=".56" stopColor="#FC6049"/>
        <Stop offset="1" stopColor="#962D5B"/>
      </LinearGradient>
      <LinearGradient id="gold" x1="0" y1="0" x2=".2" y2="1">
        <Stop offset="0" stopColor="#FFFFDF"/><Stop offset="1" stopColor="#FFAD52"/>
      </LinearGradient>
    </Defs>
    <Path d="M40 104 L51 138 M80 104 L69 138 M57 115 L57 137 M63 115 L63 137" stroke="#532744" strokeWidth={1.7}/>
    <Path d="M60 3C24 3 6 28 6 54C6 79 28 94 46 119H74C92 94 114 79 114 54C114 28 96 3 60 3" fill="url(#silk)"/>
    <Path d="M60 3C23 3 7 46 29 82L50 119H70L91 82C113 46 97 3 60 3" fill="url(#gold)"/>
    <Path d="M60 3C38 3 32 44 43 83L54 119H66L77 83C88 44 82 3 60 3" fill="url(#silk)"/>
    <Path d="M60 3Q49 8 60 114Q71 8 60 3" fill="#FFCA75" opacity={0.6}/>
    <Path d="M9 66Q16 80 25 75Q35 89 43 83Q60 96 77 83Q85 89 95 75Q104 80 111 66"
      fill="none" stroke="#FFF0C8" strokeWidth={1.5}/>
    <Rect x={45} y={116} width={30} height={6} rx={3} fill="#59274B"/>
    <Path d="M49 136H71L69 149Q60 153 51 149Z" fill="#5B2B47"/>
    <Rect x={48} y={135} width={24} height={4} rx={1.5} fill="#FFAE69"/>
    <Path d="M61 132Q55 131 60 123Q66 132 61 132" fill="#FFEF9D"/>
  </Svg>;
}

function AirMail({size,ink}: {size:number; ink:string}) {
  return <Svg width={size*2.1} height={size*1.15} viewBox="0 0 244 132">
    <Path d="M4 120C85 117 129 54 82 48C37 41 51 120 148 70"
      fill="none" stroke={ink} strokeWidth={2} strokeDasharray="4 7" strokeLinecap="round"/>
    <Path d="M110 40L237 4L186 107L165 67Z" fill="#FFF2CF" stroke="#CE644B" strokeWidth={1.2}/>
    <Path d="M151 60L237 4L165 67L148 95Z" fill="#FF9453"/>
    <Path d="M148 95L165 67L173 83Z" fill="#A73F56"/>
    <Path d="M165 67L237 4L186 107Z" fill="#FF6B48"/>
  </Svg>;
}

const locales = {en:"English",hi:"हिन्दी",mr:"मराठी"};

export function WelcomeSky({step, back, compact=false}: {step:number; back?:()=>void; compact?:boolean}) {
  const {uiLocale,updateSettings} = useApp();
  const tr = accountCopy(uiLocale);
  const {height,width} = useWindowDimensions();
  const {top,bottom} = useSafeAreaInsets();
  const sky = useSky();
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const available = height-top-bottom;
  const scene = compact ? (available < 710 ? 55 : 88) : step === 2
    ? Math.min(185,Math.max(74,available-560))
    : Math.min(330,Math.max(112,available-496));
  const total = top + 58 + scene;
  const lift = useSharedValue(0);
  useEffect(() => {
    if (!reduced && focused) lift.value = withRepeat(withTiming(1,{duration:3400,easing:Easing.inOut(Easing.sin)}),-1,true);
    return () => cancelAnimation(lift);
  }, [focused,reduced,lift]);
  const float = useAnimatedStyle(() => ({transform:[
    {translateY:-10*lift.value},{translateX:7*lift.value},{rotate:(lift.value*4-2)+"deg"},
  ]}));
  const choose = () => Alert.alert(tr("language"), undefined, (Object.keys(locales) as (keyof typeof locales)[]).map(uiLanguage => ({
    text: locales[uiLanguage], onPress: () => void updateSettings({uiLanguage}).catch(() => Alert.alert(tr("failed"))),
  })), {cancelable:true});
  const ink = {color:sky.ink};
  const sun = sky.night ? sky.moon : sky.sun;
  const size = Math.min(width*.30,scene*.46);
  return <View style={{height:total,overflow:"hidden",backgroundColor:sky.colors[0]}}>
    {focused && <StatusBar style={sky.night?"light":"dark"} backgroundColor={sky.colors[0]}/>}
    <LivingSky sky={sky} height={total} width={width} landscapeHeight={scene}/>
    <View style={[s.top,{paddingTop:top+8}]}>
      {back && <Pressable onPress={back} accessibilityRole="button" accessibilityLabel={tr("back")} style={s.back}>
        <Glyph name="previous" ink={sky.ink}/>
      </Pressable>}
      <Svg width={26} height={26} viewBox="0 0 30 30">
        <Circle cx={12} cy={17} r={9} fill="none" stroke={sky.ink} strokeWidth={5}/>
        <Circle cx={24} cy={5} r={4.5} fill={sky.ink}/>
      </Svg>
      <Text style={[s.word,ink]} maxFontSizeMultiplier={1.3}>Bubble</Text>
      {!compact && <Pressable onPress={choose} accessibilityRole="button" accessibilityLabel={tr("language")+", "+locales[uiLocale]}
        style={s.language}>
        <Text style={[s.locale,ink]} maxFontSizeMultiplier={1.3}>{locales[uiLocale]}</Text>
        <Glyph name="menu" size={17} ink={sky.ink}/>
      </Pressable>}
    </View>
    {!compact && <Animated.View pointerEvents="none" style={[{position:"absolute",top:top+59+scene*.035,
      left:step===1 ? width*(sun.x>.54 ? .34 : .58)-size : width*(sun.x>.54 ? .29 : .71)-size/2},float]}>
      {step===1 ? <AirMail size={size} ink={sky.ink}/> : <Balloon size={size}/>}
    </Animated.View>}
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
  word:{fontSize:24,fontWeight:"800",letterSpacing:-1},
  language:{marginLeft:"auto",minHeight:48,flexDirection:"row",alignItems:"center",gap:5},
  locale:{fontSize:14,fontWeight:"600"},
  example:{maxWidth:370,width:"100%",alignSelf:"center",gap:10,paddingTop:8},
  voiceLine:{flexDirection:"row",alignItems:"center",gap:14,paddingHorizontal:12},
  mic:{width:44,height:44,alignItems:"center",justifyContent:"center",backgroundColor:cream,borderRadius:24},
  ring:{position:"absolute",height:47,width:47,borderRadius:24,backgroundColor:cream},
  quote:{flex:1,color:c.textPrimary,fontSize:16,lineHeight:23,fontWeight:"500"},
  result:{minHeight:72,justifyContent:"center"},
  resultLine:{flexDirection:"row",gap:12,alignItems:"center",backgroundColor:c.surface,
    borderWidth:1,borderColor:c.border,borderRadius:22,paddingHorizontal:17,paddingVertical:13},
  check:{height:26,width:26,borderRadius:14,alignItems:"center",justifyContent:"center",backgroundColor:c.successSoft},
  task:{fontSize:16,color:c.textPrimary,fontWeight:"600"},
  due:{fontSize:13,color:c.accentText,marginTop:3},
});
