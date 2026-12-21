import React, {useMemo, useState} from "react";
import {Pressable, StyleSheet, Text, useWindowDimensions, View} from "react-native";
import {StatusBar} from "expo-status-bar";
import {useSafeAreaInsets} from "react-native-safe-area-context";
import {useIsFocused} from "@react-navigation/native";
import {type SharedValue} from "react-native-reanimated";
import Svg, {Circle, Path, Rect} from "react-native-svg";
import {skyAt} from "../domain/sky";
import {useApp} from "../context/AppContext";
import {ground, LivingSky} from "./LivingSky";

export const cream="#FFEDC3";
export function useSky(){
  const {settings, clockTick}=useApp();
  return useMemo(()=>skyAt(new Date(clockTick),settings.skyLocation),[clockTick,settings.skyLocation]);
}

const paths={
  previous:"M20 12H4m7-7-7 7 7 7",
  next:"M4 12h16m-7-7 7 7-7 7",
  cancel:"M6 6l12 12m0-12L6 18",
  add:"M12 5v14M5 12h14",
  clock:"M3 12a9 9 0 1 1 9 9M12 7v5l3 2M2 18h6m-3-3v6",
  mic:"M5 10v1a7 7 0 0 0 14 0v-1M12 18v4M9 22h6",
  menu:"M5 9l7 7 7-7",
};

export function Glyph({name,ink,size=23}:{name:keyof typeof paths;ink:string;size?:number}){
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={ink}
    strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    {name==="mic" && <Rect x={8.5} y={2} width={7} height={13} rx={3.5}/>}
    <Path d={paths[name]}/>
  </Svg>;
}

export function SkyButton({label,icon,ink=cream,press,hold}:{
  label:string;icon:keyof typeof paths;ink?:string;press:()=>void;hold?:()=>void;
}){
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={press} onLongPress={hold}
    style={({pressed})=>[frame.circle,{borderColor:ink},pressed && frame.pressed]}>
    <Glyph name={icon} ink={ink}/>
  </Pressable>;
}

export function SkyFrame({sky,menu,action,children,footer,burst,level,paused}:{
  sky:ReturnType<typeof skyAt>;menu?:()=>void;action:React.ReactNode;children:React.ReactNode;
  footer:React.ReactNode;burst?:number;level?:SharedValue<number>;paused?:boolean;
}){
  const {t}=useApp();
  const {width,height}=useWindowDimensions();
  const insets=useSafeAreaInsets();
  const focused=useIsFocused();
  const [size,setSize]=useState({width,height:height-100});
  const brand=<View style={frame.brand}>
    <Svg width={30} height={30} viewBox="0 0 30 30">
      <Circle cx={12} cy={17} r={9} fill="none" stroke={sky.ink} strokeWidth={5}/>
      <Circle cx={24} cy={5} r={4.5} fill={sky.ink}/>
    </Svg>
    <Text style={[frame.word,{color:sky.ink}]}>Bubble</Text>
    {menu && <Glyph name="menu" size={18} ink={sky.ink}/>}
  </View>;
  return <View style={{flex:1,backgroundColor:ground}}>
    {focused && <StatusBar style={sky.night?"light":"dark"} backgroundColor={sky.colors[0]}/>}
    <View style={{flex:1,overflow:"hidden"}} onLayout={({nativeEvent:{layout}})=>setSize({width:layout.width,height:layout.height})}>
      <LivingSky width={size.width} height={size.height} sky={sky} celebration={burst} voice={level} paused={paused}/>
      <View style={[frame.header,{paddingTop:insets.top+(height<690?6:16)}]}>
        {menu?<Pressable accessibilityLabel={t.tabTasks} accessibilityRole="button" onPress={menu}
          style={({pressed})=>pressed && frame.pressed}>{brand}</Pressable>:brand}
        <View style={frame.actions}>{action}</View>
      </View>
      {children}
    </View>
    <View style={[frame.footer,{paddingBottom:Math.max(18,insets.bottom+10)}]}>{footer}</View>
  </View>;
}

export const frame=StyleSheet.create({
  header:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",paddingHorizontal:24},
  actions:{flexDirection:"row",alignItems:"center",gap:7},
  brand:{flexDirection:"row",gap:7,alignItems:"center",minHeight:48},
  word:{fontWeight:"700",letterSpacing:-1.1,fontSize:24},
  circle:{minWidth:48,minHeight:48,borderRadius:26,borderWidth:1.35,justifyContent:"center",alignItems:"center"},
  pressed:{opacity:0.7,transform:[{scale:0.96}]},
  footer:{paddingHorizontal:22,flexDirection:"row",alignItems:"center",gap:14,paddingTop:10,backgroundColor:ground},
  primary:{flex:1,minHeight:58,borderRadius:31,backgroundColor:cream,justifyContent:"center",alignItems:"center",
    paddingHorizontal:10,flexDirection:"row",gap:9},
  primaryText:{fontSize:18,fontWeight:"700",letterSpacing:-0.35,color:ground,textAlign:"center",flexShrink:1},
});
