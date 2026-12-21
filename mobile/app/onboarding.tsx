import React, {useEffect, useState} from "react";
import {BackHandler, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View} from "react-native";
import {useRouter} from "expo-router";
import {SafeAreaView} from "react-native-safe-area-context";
import Animated, {FadeInDown, useReducedMotion} from "react-native-reanimated";
import {AccountScreen} from "../src/components/AccountScreen";
import {WelcomeSky, Example} from "../src/components/Welcome";
import {Glyph} from "../src/components/SkyFrame";
import {COLORS as c} from "../src/constants/theme";
import {useApp} from "../src/context/AppContext";
import {accountCopy} from "../src/i18n/onboarding";

export default function OnboardingScreen() {
  const {uiLocale,settings} = useApp();
  const router = useRouter();
  const {width,height} = useWindowDimensions();
  const small = height < 750 || width < 365;
  const replay = settings.onboardingCompleted;
  const tr = accountCopy(uiLocale);
  const [step,setStep] = useState(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (step!==1) return;
    const listener = BackHandler.addEventListener("hardwareBackPress",()=>{setStep(0); return true;});
    return () => listener.remove();
  },[step]);

  if (step===2) return <AccountScreen onBack={()=>setStep(1)}/>;
  return <SafeAreaView style={s.safe} edges={["left","right","bottom"]}>
    <ScrollView key={step} contentContainerStyle={{flexGrow:1}} showsVerticalScrollIndicator={false}>
      <WelcomeSky step={step} back={step===1 ? ()=>setStep(0) : replay ? ()=>router.back() : undefined}/>
      <Animated.View entering={reduced?undefined:FadeInDown.duration(360)} style={[s.body,small&&{gap:10,paddingVertical:4}]}>
        <View>
          <Text accessibilityRole="header" style={[s.title,uiLocale==="en"&&{letterSpacing:-1.1},small&&{fontSize:width<350?24:27}]}>
            {tr(step===0?"intro":"floating")}
          </Text>
          <Text style={[s.description,small&&{fontSize:15,lineHeight:21,marginTop:6}]}>{tr(step===0?"describe":"explain")}</Text>
        </View>
        <Example key={uiLocale} floating={step===1}/>
      </Animated.View>
    </ScrollView>
    <View style={[s.footer,small&&{gap:12,paddingBottom:10}]}>
      <View style={s.dots} accessible accessibilityRole="progressbar" accessibilityValue={{min:1,max:replay?2:3,now:step+1}}>
        {(replay?[0,1]:[0,1,2]).map(i=><View key={i} style={[s.dot,step===i&&{width:24,backgroundColor:c.accent}]}/>)}
      </View>
      <Pressable accessibilityRole="button" onPress={()=>step===1&&replay ? router.back() : setStep(step+1)}
        style={({pressed})=>[s.next,pressed && {opacity:.86,transform:[{scale:.98}]}]}>
        <Text style={s.buttonText}>{tr(step===0?"next":replay?"back":"start")}</Text>
        <Glyph name="next" ink={c.bg} size={21}/>
      </Pressable>
    </View>
  </SafeAreaView>;
}

const s=StyleSheet.create({
  safe:{flex:1,backgroundColor:c.bg},
  body:{flexGrow:1,paddingHorizontal:23,paddingVertical:10,gap:22,justifyContent:"space-evenly",
    width:"100%",alignSelf:"center",maxWidth:510},
  title:{fontSize:32,fontWeight:"800",color:c.textPrimary,textAlign:"center"},
  description:{fontSize:16,lineHeight:24,textAlign:"center",color:c.textSecondary,marginTop:10},
  footer:{paddingHorizontal:24,paddingBottom:16,paddingTop:8,alignSelf:"center",width:"100%",maxWidth:490,gap:20},
  dots:{flexDirection:"row",alignSelf:"center",gap:6},
  dot:{width:6,height:6,borderRadius:4,backgroundColor:c.surfaceHigh},
  next:{minHeight:58,borderRadius:32,backgroundColor:c.accent,flexDirection:"row",justifyContent:"center",
    alignItems:"center",paddingHorizontal:16,gap:10},
  buttonText:{color:c.bg,fontSize:17,fontWeight:"700",flexShrink:1},
});
