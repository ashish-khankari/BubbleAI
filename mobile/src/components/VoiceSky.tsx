import React, {useEffect, useState} from "react";
import {Modal, Pressable, StyleSheet, Text, useWindowDimensions, View} from "react-native";
import Animated, {type SharedValue,useAnimatedStyle,useReducedMotion} from "react-native-reanimated";
import {useApp} from "../context/AppContext";
import {SkyButton, SkyFrame, frame, useSky} from "./SkyFrame";
import {usePaper} from "./usePaper";

function Bar({level,gain,color}:{level:SharedValue<number>;gain:number;color:string}){
  const motion=useAnimatedStyle(()=>({transform:[{scaleY:0.07+gain*(0.11+0.82*level.value)}]}));
  return <Animated.View style={[s.bar,{backgroundColor:color},motion]}/>;
}
const shape=[6,9,14,21,11,22,42,29,12,19,38,61,77,45,23,38,60,91,63,35,18,26,43,74,97,65,34,19,35,49,28,16,24,39,53,30,18,9,15,11,7,5];

export function VoiceSky({cancel,finish,ready,text,level,start}:{
  cancel:()=>void;finish:()=>void;ready:boolean;text:string;level:SharedValue<number>;start:number;
}){
  const {t,uiLocale}=useApp();
  const sky=useSky();
  const c=usePaper();
  const reduced=useReducedMotion();
  const compact=useWindowDimensions().height<700;
  const [elapsed,setElapsed]=useState(0);
  useEffect(()=>{
    const id=setInterval(()=>setElapsed(Math.floor((Date.now()-start)/1000)),1000);
    return ()=>clearInterval(id);
  },[start]);
  const ink={color:sky.ink};
  const lang="English · हिन्दी · मराठी";
  return <Modal visible animationType={reduced?"none":"fade"} statusBarTranslucent onRequestClose={cancel}>
    <SkyFrame sky={sky} level={level}
      action={<SkyButton icon="cancel" ink={sky.ink} label={t.cancel} press={cancel}/>}
      footer={<Pressable accessibilityRole="button" onPress={finish}
        style={({pressed})=>[frame.primary,{backgroundColor:c.accent},pressed&&frame.pressed]}>
        <View style={{width:14,height:14,borderRadius:3,backgroundColor:c.onAccent}}/>
        <Text style={[frame.primaryText,{color:c.onAccent}]}>{{en:"Finish speaking",hi:"बोलना समाप्त करें",mr:"बोलणे पूर्ण करा"}[uiLocale]}</Text>
      </Pressable>}>
      <View style={{paddingHorizontal:24}}>
        <View style={[s.line,{marginTop:compact?8:27,justifyContent:"space-between"}]}>
          <Text style={[ink,s.label]}>{lang}</Text>
          <Text style={[ink,s.label,{fontVariant:["tabular-nums"]}]}>
            {String(Math.floor(elapsed/60)).padStart(2,"0")}:{String(elapsed%60).padStart(2,"0")} / 0:20
          </Text>
        </View>
        <View style={[s.line,{marginTop:compact?16:32}]}>
          <View style={[s.dot,{backgroundColor:sky.night?"#ffb19f":"#ba341e"}]}/>
          <Text style={[ink,s.label]}>{ready?t.listeningLabel:t.startingMic}</Text>
        </View>
        <Text style={[ink,s.speech,{fontSize:compact?28:36,lineHeight:compact?38:49}]}
          numberOfLines={3} ellipsizeMode="head">{text||(ready?t.speakNow:t.holdOn)}</Text>
        <View style={[s.line,{height:compact?62:100,gap:3,marginTop:compact?8:18}]}>
          {shape.map((h,i)=><Bar key={i} color={Math.abs(i-shape.length/2)<3?c.accentText:sky.ink} gain={h/100} level={level}/>)}
        </View>
      </View>
    </SkyFrame>
  </Modal>;
}
const s=StyleSheet.create({
  label:{fontSize:15,fontFamily: "ManropeSemi"},line:{flexDirection:"row",alignItems:"center",gap:10},
  speech:{fontFamily:"Gelasio",letterSpacing:-.7,marginTop:18},
  bar:{flex:1,height:"100%",borderRadius:4},
  dot:{width:11,height:11,borderRadius:6},
});
