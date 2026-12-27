import React, {useEffect, useRef, useState} from "react";
import {AppState, StyleSheet, View, type ViewProps} from "react-native";
import {useIsFocused} from "@react-navigation/native";
import {requireNativeViewManager} from "expo-modules-core";
import Animated, {FadeIn, FadeOutUp, useReducedMotion, type SharedValue} from "react-native-reanimated";
import Svg, {Circle, Path} from "react-native-svg";
import {moonPath, type Sky} from "../domain/sky";

export const ground = "#FDFAF1";
export type Coast = "day"|"dusk"|"night";
type Scene = Coast|"voice"|"splash"|"flowers"|"chai"|"boat"|"plane";
const Print = requireNativeViewManager<ViewProps & {scene:Scene; running:boolean}>("BubbleOverlay");

// The launch scene lives outside the navigation stack and has no focused route.
export function LaunchScene() {
  return <Print scene="splash" running style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false}/>;
}

export function Illustration({scene,size,paused=false}:{scene:Scene;size?:number;paused?:boolean}) {
  const focused=useIsFocused();
  const reduced=useReducedMotion();
  const [active,setActive]=useState(AppState.currentState!=="background");
  useEffect(()=>{
    const sub=AppState.addEventListener("change",s=>setActive(s==="active"));
    return ()=>sub.remove();
  },[]);
  return <Print scene={scene} running={focused && active && !paused && !reduced}
    style={size?{width:size,height:size}:StyleSheet.absoluteFill} pointerEvents="none" accessible={false}/>;
}

export function coastFor(sky:Sky):Coast {
  return sky.night?"night":sky.sun.elevation<14?"dusk":"day";
}
export const paper = {night:"#112744",day:"#FFE5B7",dusk:"#FFD09B"};

interface Props {
  sky:Sky; height:number; width:number; celebration?:number;
  voice?:SharedValue<number>; paused?:boolean; banner?:boolean; scene?:Coast;
}

export function LivingSky({sky,height,width,celebration=0,paused,banner,scene=coastFor(sky)}:Props) {
  const reduced=useReducedMotion();
  const {moon,sun}=sky;
  const night=scene==="night";
  const focused=useIsFocused();
  const seen=useRef(celebration);
  const [flight,setFlight]=useState(0);
  useEffect(()=>{
    const changed=seen.current!==celebration;
    seen.current=celebration;
    if (!focused || reduced || !celebration) {
      setFlight(0);
      return;
    }
    if (!changed) return;
    setFlight(celebration);
    const timer=setTimeout(()=>setFlight(0),1000);
    return ()=>clearTimeout(timer);
  },[celebration,reduced,focused]);
  // Map the visible sky to the space beside the heading. The viewport for a
  // full-height voice session is anchored to the bottom shoreline.
  const h=banner?height:Math.min(height,width*.66);
  const x=(position:number)=>width*(banner ? .51+.49*position : position);
  const y=(position:number)=>h*(.68+(position-.49)*1.24);
  const r=Math.min(width*.054,h*.105);
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:paper[scene]}]}>
    <View style={{position:"absolute",bottom:0,width:"100%",height:h}}>
      <Illustration scene={scene} paused={paused}/>
      <Svg width={width} height={h} style={StyleSheet.absoluteFill}>
        {sun.visibility>0 && <Circle cx={x(sun.x)} cy={y(sun.y)} r={r}
          fill={scene==="dusk"?"#FD6D0B":"#FFA400"} opacity={sun.visibility*.92}/>}
        {moon.visibility>0 && <Path d={moonPath(moon.fraction)} fill="#FFE3A6"
          opacity={moon.visibility*(night?1:.7)}
          transform={`translate(${x(moon.x)} ${y(moon.y)}) rotate(${moon.rotation}) scale(${r*.014}) translate(-50 -50)`}/>}
      </Svg>
      {flight > 0 && <Animated.View key={flight} entering={FadeIn.duration(180)} exiting={FadeOutUp.duration(640)}
        style={{position:"absolute",right:width*.16,bottom:h*.14}}>
        <Illustration scene="plane" size={86}/>
      </Animated.View>}
    </View>
  </View>;
}
