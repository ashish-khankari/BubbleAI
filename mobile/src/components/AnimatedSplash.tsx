import React, { useEffect, useState } from "react";
import { StyleSheet, Text, useWindowDimensions } from "react-native";
import Animated, { FadeIn, FadeInDown, FadeOut, useReducedMotion } from "react-native-reanimated";
import { COLORS } from "../constants/theme";
import { LivingSky } from "./LivingSky";
import { useSky } from "./SkyFrame";

export function AnimatedSplash({appReady}: {appReady: boolean}) {
  const sky=useSky();
  const {width,height}=useWindowDimensions();
  const reduced = useReducedMotion();
  const [entered, setEntered] = useState(reduced);
  useEffect(() => {
    if (reduced) return;
    const timeout = setTimeout(() => setEntered(true), 880);
    return () => clearTimeout(timeout);
  }, [reduced]);
  if (appReady && entered) return null;
  return (
    <Animated.View style={styles.canvas} exiting={reduced?undefined:FadeOut.duration(220)}>
      <Animated.View style={StyleSheet.absoluteFill} entering={reduced?undefined:FadeIn.delay(80).duration(510)}>
        <LivingSky sky={sky} width={width} height={height} landscapeHeight={height*.43} paused={reduced}/>
      </Animated.View>
      <Animated.View entering={reduced?undefined:FadeInDown.delay(250).duration(330)}>
        <Text style={[styles.brand,{color:sky.ink}]}>Bubble</Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  canvas: {...StyleSheet.absoluteFillObject, backgroundColor:COLORS.bg, alignItems:"center",
    justifyContent:"center", gap:16, zIndex:100},
  brand: {color:COLORS.textPrimary, fontWeight:"700", fontSize:62, letterSpacing:-1.3},
});
