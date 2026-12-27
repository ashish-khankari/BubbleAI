import React, {useEffect, useState} from "react";
import {BackHandler, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View} from "react-native";
import {useRouter} from "expo-router";
import {SafeAreaView} from "react-native-safe-area-context";
import Animated, {FadeInDown, useReducedMotion} from "react-native-reanimated";
import {AccountScreen} from "../src/components/AccountScreen";
import {PermissionTour} from "../src/components/PermissionTour";
import {WelcomeSky, Example} from "../src/components/Welcome";
import {Glyph} from "../src/components/SkyFrame";
import {paperStyles} from "../src/components/usePaper";
import {useApp} from "../src/context/AppContext";
import {accountCopy} from "../src/i18n/onboarding";

export default function OnboardingScreen() {
  const [c,s]=useStyles();
  const {uiLocale,settings} = useApp();
  const router = useRouter();
  const {width,height} = useWindowDimensions();
  const small = height < 750 || width < 365;
  const replay = settings.onboardingCompleted;
  const tr = accountCopy(uiLocale);
  const [step,setStep] = useState(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (step!==1 && step!==2) return;
    const listener = BackHandler.addEventListener("hardwareBackPress",()=>{setStep(step-1); return true;});
    return () => listener.remove();
  },[step]);

  if (step===3) return <AccountScreen onBack={()=>setStep(2)}/>;
  if (step===2) return <PermissionTour back={()=>setStep(1)} next={()=>replay?router.back():setStep(3)}/>;
  return <SafeAreaView style={s.safe} edges={["left","right","bottom"]}>
    <ScrollView key={step} contentContainerStyle={{flexGrow:1}} showsVerticalScrollIndicator={false}>
      <WelcomeSky step={step} back={step===1 ? ()=>setStep(0) : replay ? ()=>router.back() : undefined}/>
      <Animated.View entering={reduced?undefined:FadeInDown.duration(360)} style={[s.body,small&&{gap:10,paddingVertical:4}]}>
        <View>
          <Text style={{fontFamily:uiLocale==="en"?"Caveat":"NotoSansDevanagari_500Medium",fontSize:uiLocale==="en"?23:16,color:c.accentText,marginBottom:4}}>{step===0?{en:"Meet Bubble",hi:"मिलिए Bubble से",mr:"Bubble ची ओळख"}[uiLocale]:{en:"Right where you are",hi:"आप जहाँ भी हों",mr:"तुम्ही जिथे असाल तिथे"}[uiLocale]}</Text>
          <Text accessibilityRole="header" style={[s.title,uiLocale==="en"&&{letterSpacing:-1.1},small&&{fontSize:width<350?24:27}]}>
            {uiLocale==="en"?<>{step===0?"Say it. ":"Stay in the "}<Text style={{fontFamily:"GelasioItalic",color:c.accentText}}>{step===0?"Remember it.":"chat."}</Text></>:tr(step===0?"intro":"floating")}
          </Text>
          <Text style={[s.description,small&&{fontSize:15,lineHeight:21,marginTop:6}]}>{tr(step===0?"describe":"explain")}</Text>
        </View>
        <Example key={uiLocale} floating={step===1}/>
      </Animated.View>
    </ScrollView>
    <View style={[s.footer,small&&{gap:12,paddingBottom:10}]}>
      <View style={s.dots} accessible accessibilityRole="progressbar" accessibilityValue={{min:1,max:replay?3:4,now:step+1}}>
        {(replay?[0,1,2]:[0,1,2,3]).map(i=><View key={i} style={[s.dot,step===i&&{width:24,backgroundColor:"#E64D1E"}]}/>)}
      </View>
      <Pressable accessibilityRole="button" onPress={()=>setStep(step+1)}
        style={({pressed})=>[s.next,pressed && {opacity:.86,transform:[{scale:.98}]}]}>
        <Text style={s.buttonText}>{tr(step===0?"next":"start")}</Text>
        <Glyph name="next" ink={c.bg} size={21}/>
      </Pressable>
    </View>
  </SafeAreaView>;
}

const useStyles=paperStyles(c=>StyleSheet.create({
  safe:{flex:1,backgroundColor:c.bg},
  body:{flexGrow:1,paddingHorizontal:23,paddingVertical:22,gap:16,justifyContent:"flex-start",
    width:"100%",alignSelf:"center",maxWidth:510},
  title:{fontSize:34,fontFamily:"Gelasio",color:c.textPrimary},
  description:{fontFamily: "Manrope", fontSize:16,lineHeight:23,color:c.textSecondary,marginTop:10},
  footer:{paddingHorizontal:24,paddingBottom:16,paddingTop:8,alignSelf:"center",width:"100%",maxWidth:490,gap:20},
  dots:{flexDirection:"row",alignSelf:"center",gap:6},
  dot:{width:6,height:6,borderRadius:4,backgroundColor:c.surfaceHigh},
  next:{minHeight:58,borderRadius:32,backgroundColor:c.accent,flexDirection:"row",justifyContent:"center",
    alignItems:"center",paddingHorizontal:16,gap:10},
  buttonText:{color:c.bg,fontSize:17,fontFamily: "ManropeBold",flexShrink:1},
}));
