import React, {useEffect, useState} from "react";
import {Image, StyleSheet, Text, useWindowDimensions, View} from "react-native";
import * as SplashScreen from "expo-splash-screen";
import Animated, {
  cancelAnimation, Easing, FadeOut, runOnJS, useAnimatedProps, useAnimatedStyle,
  useReducedMotion, useSharedValue, withTiming,
} from "react-native-reanimated";
import Svg, {Defs, LinearGradient, Path, Stop} from "react-native-svg";
import {LaunchScene} from "./LivingSky";
import {Wordmark} from "./Wordmark";
import {useApp} from "../context/AppContext";
import {COLORS} from "../constants/theme";

const Ribbon = Animated.createAnimatedComponent(Path);
const logo = require("../../assets/adaptive-icon.png");

function ease(ms:number, start:number, end:number) {
  "worklet";
  const t = Math.max(0, Math.min(1, (ms-start)/(end-start)));
  return t*t*(3-2*t);
}

export function AnimatedSplash({appReady}: {appReady:boolean}) {
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced && appReady) SplashScreen.hide();
  }, [reduced, appReady]);
  return reduced ? null : <ScarfIntro appReady={appReady}/>;
}

function ScarfIntro({appReady}: {appReady:boolean}) {
  const {uiLocale} = useApp();
  const {width:w, height:h} = useWindowDimensions();
  const [loaded, setLoaded] = useState(false);
  const [finished, setFinished] = useState(false);
  const elapsed = useSharedValue(0);

  useEffect(() => {
    if (!loaded) {
      // A missing image callback must never trap the user on the system screen.
      const fallback = setTimeout(() => setLoaded(true), 1800);
      return () => clearTimeout(fallback);
    }
    SplashScreen.hide();
    elapsed.value = withTiming(1450, {duration:1450, easing:Easing.linear}, done => {
      if (done) runOnJS(setFinished)(true);
    });
    return () => cancelAnimation(elapsed);
  }, [loaded, elapsed]);

  const letter = useAnimatedStyle(() => {
    const pull = ease(elapsed.value, 0, 380);
    return {
      opacity:1-ease(elapsed.value, 100, 365),
      transform:[{translateY:pull*18}, {rotate:`${pull*12}deg`}, {scale:1-pull*.18}],
    };
  });
  const scene = useAnimatedStyle(() => ({opacity:ease(elapsed.value, 180, 720)}));
  const rise = useAnimatedStyle(() => ({
    transform:[{translateY:32*(1-ease(elapsed.value, 180, 850))}],
  }));
  const title = useAnimatedStyle(() => ({
    opacity:ease(elapsed.value, 530, 930),
    transform:[{translateY:12*(1-ease(elapsed.value, 530, 930))}],
  }));

  // Stretch the fold out of the b, then settle on the printed shoulder.
  // Coordinates correspond to HarbourView's bottom-right anchored 1774x887 print.
  const ribbon = useAnimatedProps(() => {
    const t = elapsed.value;
    const s = Math.min(w/870, h/1400);
    const land = ease(t, 160, 810);
    const reach = ease(t, 0, 590);
    const lift = Math.sin(Math.PI*land);
    const x = (w/2-34)*(1-land) + (w-504*s)*land;
    const y = (h/2+11)*(1-land) + (h-316*s)*land;
    const length = (w+18-x)*reach;
    const a = x+length*.33, b = x+length*.63, end = x+length;
    const crest = y-125*s*reach-115*lift;
    const dip = y+68*lift-12*s*reach;
    const tip = y-142*s*reach-64*lift;
    const depth = 22+lift*25;
    return {
      opacity:ease(t, 0, 110)*(1-ease(t, 610, 885)),
      d:`M${x} ${y} C${a} ${crest} ${b} ${dip} ${end} ${tip} Q${end-8} ${tip+depth} ${end+5} ${tip+depth*1.7} C${b} ${dip+depth*2} ${a} ${crest+depth*.35} ${x} ${y+depth} Z`,
    };
  });

  if (appReady && finished) return null;
  return <Animated.View exiting={FadeOut.duration(220)} style={styles.cover}>
    <Animated.View style={[StyleSheet.absoluteFill, scene]}>
      <View style={{backgroundColor:"#FFE5B7",height:33}}/>
      <Animated.View style={[StyleSheet.absoluteFill, rise]}>
        <LaunchScene/>
      </Animated.View>
    </Animated.View>
    <Animated.View style={letter}>
      <Image source={logo} fadeDuration={0} accessible={false} style={styles.logo}
        onLoadEnd={() => setLoaded(true)}/>
    </Animated.View>
    <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <LinearGradient id="silk" x1="0%" x2="100%" y1="0%" y2="0%">
          <Stop offset="0" stopColor="#AA1A09"/>
          <Stop offset=".34" stopColor="#FF620D"/>
          <Stop offset=".62" stopColor="#C92408"/>
          <Stop offset="1" stopColor="#FF8913"/>
        </LinearGradient>
      </Defs>
      <Ribbon animatedProps={ribbon} fill="url(#silk)"/>
    </Svg>
    <Animated.View style={[styles.heading, {top:h*.17}, title]}>
      <Wordmark size={Math.min(47,w*.115,h*.062)}/>
      <Text maxFontSizeMultiplier={1.2}
        style={{color:"#AC3718",fontFamily:uiLocale==="en"?"Caveat":"NotoSansDevanagari_500Medium",fontSize:uiLocale==="en"?24:17}}>
        {{en:"Say it before it slips away.",hi:"भूलने से पहले कह दें।",mr:"विसरण्याआधी बोलून ठेवा."}[uiLocale]}
      </Text>
    </Animated.View>
  </Animated.View>;
}

const styles = StyleSheet.create({
  cover:{...StyleSheet.absoluteFillObject,alignItems:"center",justifyContent:"center",zIndex:100,backgroundColor:COLORS.bg},
  // Same foreground and 200dp artboard as the Android splash drawable.
  logo:{width:200,height:200},
  heading:{position:"absolute",alignItems:"center",gap:6},
});
