import React from "react";
import {Modal, Pressable, StyleSheet, Text, View} from "react-native";
import {useSafeAreaInsets} from "react-native-safe-area-context";
import {useReducedMotion} from "react-native-reanimated";
import {useApp} from "../context/AppContext";
import {Illustration} from "./LivingSky";
import {usePaper} from "./usePaper";

export function DeleteSheet({title,cancel,confirm}:{
  title:string; cancel:()=>void; confirm:()=>void;
}) {
  const c=usePaper();
  const {t}=useApp();
  const insets=useSafeAreaInsets();
  const reduced=useReducedMotion();
  return <Modal transparent animationType={reduced?"none":"fade"} onRequestClose={cancel}>
    <View style={s.scrim}>
      <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel={t.cancel} onPress={cancel}/>
      <View style={[s.paper,{backgroundColor:c.bg,paddingBottom:insets.bottom+20}]}>
        <View style={[s.handle,{backgroundColor:c.borderStrong}]}/>
        <Text accessibilityRole="header" style={[s.title,{color:c.textPrimary}]}>{t.deleteConfirmTitle}</Text>
        <Illustration scene="flowers" size={124}/>
        <Text style={[s.task,{color:c.textSecondary}]} numberOfLines={4}>“{title}”</Text>
        <View style={s.buttons}>
          <Pressable style={[s.action,{borderColor:c.borderStrong}]} onPress={cancel} accessibilityRole="button">
            <Text style={[s.label,{color:c.textPrimary}]}>{t.cancel}</Text>
          </Pressable>
          <Pressable style={[s.action,s.destructive]} onPress={confirm} accessibilityRole="button">
            <Text style={[s.label,{color:"#FFFDF7"}]}>{t.delete}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  </Modal>;
}

const s=StyleSheet.create({
  scrim:{flex:1,justifyContent:"flex-end",backgroundColor:"#101D3599"},
  paper:{alignItems:"center",paddingHorizontal:22,paddingTop:12,borderTopLeftRadius:28,borderTopRightRadius:28},
  handle:{width:38,height:4,borderRadius:4,marginBottom:18},
  title:{fontFamily:"Gelasio",fontSize:26,alignSelf:"flex-start"},
  task:{fontFamily:"Manrope",fontSize:16,textAlign:"center"},
  buttons:{marginTop:22,flexDirection:"row",gap:12},
  action:{flex:1,borderRadius:28,borderWidth:1,minHeight:52,justifyContent:"center",alignItems:"center"},
  destructive:{backgroundColor:"#C13A16",borderColor:"#C13A16"},
  label:{fontFamily:"ManropeBold",fontSize:15},
});
