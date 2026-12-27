import React from "react";
import {Pressable, StyleSheet, Text, useWindowDimensions, View} from "react-native";
import {StatusBar} from "expo-status-bar";
import {useSafeAreaInsets} from "react-native-safe-area-context";
import {useIsFocused} from "@react-navigation/native";
import {Ionicons} from "@expo/vector-icons";
import {AppIcon, type AppIconName} from "./AppIcon";
import {LivingSky, coastFor, paper} from "./LivingSky";
import {useSky} from "./SkyFrame";
import {usePaper} from "./usePaper";
import {useApp} from "../context/AppContext";

interface Props {
  title:string; caption?:string; actions?:React.ReactNode; detail?:React.ReactNode;
  back?:()=>void; corner?:React.ReactNode;
}

export function SkyAction({name,label,onPress,primary=false}:{
  name:AppIconName|"settings-outline";label:string;onPress:()=>void;primary?:boolean;
}) {
  const c=usePaper();
  return <Pressable onPress={onPress} accessibilityLabel={label} accessibilityRole="button"
    style={({pressed})=>[s.button,primary && {backgroundColor:c.accent},pressed && {opacity:.6}]}>
    {name==="settings-outline"?<Ionicons name={name} size={23} color={c.textPrimary}/>:<AppIcon name={name} size={primary?24:22} color={primary?c.onAccent:c.textPrimary}/>}
  </Pressable>;
}

export function SkyHeader({title,caption,actions,detail,back,corner}:Props) {
  const {completionCount} = useApp();
  const {width,height}=useWindowDimensions();
  const insets=useSafeAreaInsets();
  const sky=useSky();
  const focused=useIsFocused();
  const compact=height<700;
  const size=(compact?132:Math.min(199,width*.45))+insets.top;
  return <>
    <View style={{height:size,overflow:"hidden",backgroundColor:paper[coastFor(sky)]}}>
      {focused && <StatusBar style={sky.night?"light":"dark"} backgroundColor={paper[coastFor(sky)]}/>}
      <LivingSky banner sky={sky} height={size} width={width} celebration={completionCount}/>
      <View style={[s.top,{paddingTop:insets.top+(compact?2:8)}]}>
        {back ? <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={10}
          style={s.back} onPress={back}><AppIcon name="arrow-back" size={24} color={sky.ink}/></Pressable>
          : <Text style={[s.caption,{color:sky.ink}]} numberOfLines={1} adjustsFontSizeToFit>{caption ?? "Bubble AI"}</Text>}
        <Text accessibilityRole="header" maxFontSizeMultiplier={1.08} numberOfLines={1} adjustsFontSizeToFit
          style={[s.title,{color:sky.ink,fontSize:compact?34:back?37:44}]}>{title}</Text>
      </View>
      {corner && <View style={{position:"absolute",right:16,top:insets.top+1}}>{corner}</View>}
    </View>
    {(actions || detail) && <View style={s.bar}>
      <View style={s.detail}>{detail}</View>{actions}
    </View>}
  </>;
}

const s=StyleSheet.create({
  top:{paddingLeft:22,width:"57%"},
  caption:{fontSize:11,fontFamily:"ManropeBold",letterSpacing:1.1,textTransform:"uppercase",marginVertical:7},
  back:{alignSelf:"flex-start",height:30,width:44,justifyContent:"center"},
  title:{fontFamily:"Gelasio",letterSpacing:-1.6,includeFontPadding:false},
  bar:{paddingHorizontal:20,paddingTop:10,flexDirection:"row",gap:3,alignItems:"center"},
  detail:{flex:1,alignItems:"flex-start"},
  button:{width:42,height:42,borderRadius:24,alignItems:"center",justifyContent:"center"},
});

