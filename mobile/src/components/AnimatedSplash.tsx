import React, { useEffect, useState } from "react";
import { StyleSheet, Text, useWindowDimensions } from "react-native";
import Animated, { FadeInDown, FadeOut, useReducedMotion } from "react-native-reanimated";
import {Illustration} from "./LivingSky";
import {Wordmark} from "./Welcome";
import {useApp} from "../context/AppContext";

export function AnimatedSplash({appReady}: {appReady: boolean}) {
  const {uiLocale}=useApp();
  const {width,height}=useWindowDimensions();
  const reduced = useReducedMotion();
  const [entered, setEntered] = useState(reduced);
  useEffect(() => {
    if (reduced) return;
    const timeout = setTimeout(() => setEntered(true), 1100);
    return () => clearTimeout(timeout);
  }, [reduced]);
  if (appReady && entered) return null;
  return <Animated.View exiting={reduced?undefined:FadeOut.duration(240)}
    style={[StyleSheet.absoluteFill,{alignItems:"center",zIndex:100,backgroundColor:"#FFE5B7"}]}>
    <Illustration scene="splash"/>
    <Animated.View entering={reduced?undefined:FadeInDown.duration(420)}
      style={{marginTop:height*.15,alignItems:"center",gap:6}}>
      <Wordmark size={Math.min(47,width*.115)}/>
      <Text style={{color:"#AC3718",fontFamily:uiLocale==="en"?"Caveat":"NotoSansDevanagari_500Medium",fontSize:uiLocale==="en"?24:17}}>
        {{en:"Say it before it slips away.",hi:"भूलने से पहले कह दें।",mr:"विसरण्याआधी बोलून ठेवा."}[uiLocale]}
      </Text>
    </Animated.View>
  </Animated.View>;
}