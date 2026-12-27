import React, {useEffect} from "react";
import {StyleSheet} from "react-native";
import Animated, {cancelAnimation, Easing, useAnimatedProps, useAnimatedStyle, useReducedMotion,
  useSharedValue, withRepeat, withTiming, ZoomIn, type SharedValue} from "react-native-reanimated";
import Svg, {Path} from "react-native-svg";
import {usePaper} from "./usePaper";

const Stroke=Animated.createAnimatedComponent(Path);
type Kind="working"|"success"|"error";

function Bar({index,phase,ink}:{index:number;phase:SharedValue<number>;ink:string}) {
  const motion=useAnimatedStyle(()=>({
    transform:[{scaleY:(5+3*Math.sin(phase.value*2*Math.PI-index*1.1))/8}],
  }));
  return <Animated.View style={[s.bar,{backgroundColor:ink},motion]}/>;
}

/** Small, non-interactive status glyph. The adjacent label conveys the state. */
export function Feedback({kind}:{kind:Kind}) {
  const c=usePaper();
  const reduced=useReducedMotion();
  const phase=useSharedValue(reduced?1:0);
  useEffect(()=>{
    if (reduced) {phase.value=1;return;}
    phase.value=0;
    phase.value=kind==="working"
      ?withRepeat(withTiming(1,{duration:920,easing:Easing.linear}),-1,false)
      :withTiming(1,{duration:340,easing:Easing.out(Easing.quad)});
    return ()=>cancelAnimation(phase);
  },[phase,kind,reduced]);
  const stroke=useAnimatedProps(()=>({strokeDashoffset:24*(1-phase.value)}));
  const bg=kind==="working"?c.surfaceElevated:kind==="success"?c.successSoft:c.warningSoft;
  return <Animated.View accessible={false} entering={reduced?undefined:ZoomIn.duration(175)}
    style={[s.disc,{backgroundColor:bg}]}>
    {kind==="working" ? [0,1,2,3,4].map(i=><Bar key={i} index={i} phase={phase} ink={c.accentText}/>) :
      <Svg width={36} height={36} viewBox="0 0 36 36" fill="none" strokeWidth={2.5}
        strokeLinecap="round" strokeLinejoin="round">
        {kind==="success" ? <Stroke d="M10 18l5.5 5.5L26 12" stroke={c.success}
          strokeDasharray={[24,24]} animatedProps={stroke}/> :
          <Path d="M18 10v10m0 5v.1" stroke={c.warning}/>}
      </Svg>}
  </Animated.View>;
}

const s=StyleSheet.create({
  disc:{height:36,width:36,borderRadius:18,alignItems:"center",justifyContent:"center",flexDirection:"row",gap:1.5},
  bar:{height:16,width:2.5,borderRadius:2},
});
