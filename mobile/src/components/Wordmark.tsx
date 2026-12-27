import React from "react";
import {View, Image, Text} from "react-native";
import {COLORS} from "../constants/theme";

export function Wordmark({size=22,ink=COLORS.textPrimary}:{size?:number;ink?:string}) {
  return <View style={{flexDirection:"row",alignItems:"center",gap:size*.24}}>
    <View style={{width:size*.88,height:size*1.16,alignItems:"center",justifyContent:"center"}}>
      <Image source={require("../../assets/adaptive-icon.png")} fadeDuration={0}
        accessible={false} style={{width:size*2.24,height:size*2.24}}/>
    </View>
    <Text maxFontSizeMultiplier={1.15} style={{fontFamily:"ManropeBold",fontSize:size,letterSpacing:-size*.055,color:ink}}>
      Bubble <Text style={{fontFamily:"Manrope"}}>AI</Text>
    </Text>
  </View>;
}
