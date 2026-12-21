import React from "react";
import {Pressable, StyleSheet, Text, useWindowDimensions, View} from "react-native";
import {StatusBar} from "expo-status-bar";
import {useSafeAreaInsets} from "react-native-safe-area-context";
import {useIsFocused} from "@react-navigation/native";
import {AppIcon, type AppIconName} from "./AppIcon";
import {LivingSky, ground} from "./LivingSky";
import {cream, useSky} from "./SkyFrame";

interface Props {
  title: string;
  caption?: string;
  actions?: React.ReactNode;
  detail?: React.ReactNode;
  celebration?: number;
  back?: () => void;
}

export function SkyAction({name,label,onPress,primary=false}:{
  name:AppIconName;label:string;onPress:()=>void;primary?:boolean;
}) {
  return <Pressable onPress={onPress} accessibilityLabel={label} accessibilityRole="button"
    style={({pressed})=>[s.button,primary && {backgroundColor:cream},pressed && {transform:[{scale:0.92}]}]}>
    <AppIcon name={name} size={primary?26:21} color={primary?ground:cream}/>
  </Pressable>;
}

export function SkyHeader({title,caption,actions,detail,celebration,back}:Props) {
  const {width,height}=useWindowDimensions();
  const insets=useSafeAreaInsets();
  const sky=useSky();
  const focused=useIsFocused();
  const compact=height<690;
  const size=(compact?142:185)+insets.top;
  return <View style={{height:size,overflow:"hidden",backgroundColor:ground}}>
    {focused && <StatusBar style={sky.night?"light":"dark"} backgroundColor={sky.colors[0]}/>}
    <LivingSky banner sky={sky} height={size} width={width} celebration={celebration}/>
    <View style={[s.top,{paddingTop:insets.top+(compact?2:8)}]}>
      {back ? <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={10}
        style={s.back} onPress={back}><AppIcon name="arrow-back" size={24} color={sky.ink}/></Pressable>
        : <Text style={[s.caption,{color:sky.ink}]} numberOfLines={1} adjustsFontSizeToFit>{caption ?? "Bubble"}</Text>}
      <Text maxFontSizeMultiplier={1.08} numberOfLines={1} adjustsFontSizeToFit style={[s.title,{color:sky.ink,fontSize:compact?32:back?36:41}]}>{title}</Text>
    </View>
    {(actions || detail) && <View style={s.bar}>
      <View style={s.detail}>{detail}</View>
      {actions}
    </View>}
  </View>;
}

const s=StyleSheet.create({
  top:{paddingLeft:21,width:"54%"},
  caption:{fontSize:12,fontWeight:"700",letterSpacing:1.1,textTransform:"uppercase"},
  back:{alignSelf:"flex-start",height:28,width:44,justifyContent:"center"},
  title:{fontWeight:"800",letterSpacing:-1.7,includeFontPadding:false},
  bar:{position:"absolute",left:20,right:20,bottom:3,flexDirection:"row",gap:8,alignItems:"center"},
  detail:{flex:1,alignItems:"flex-start"},
  button:{width:48,height:48,borderRadius:24,backgroundColor:ground,alignItems:"center",justifyContent:"center",
    borderWidth:1,borderColor:"#FFF0CF45"},
});

