import React from "react";
import {Pressable, ScrollView, StyleSheet, Text, View} from "react-native";
import {PaperSheet} from "./PaperSheet";
import {useApp} from "../context/AppContext";
import {Illustration} from "./LivingSky";
import {usePaper} from "./usePaper";

export function DeleteSheet({title,cancel,confirm}:{
  title:string; cancel:()=>void; confirm:()=>void;
}) {
  const c=usePaper();
  const {t}=useApp();
  return <PaperSheet close={cancel} backdropLabel={t.cancel}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={[s.title,{color:c.textPrimary}]}>{t.deleteConfirmTitle}</Text>
        <Illustration scene="flowers" size={124}/>
        <Text style={[s.task,{color:c.textSecondary}]} numberOfLines={4}>“{title}”</Text>
        <View style={s.buttons}>
          <Pressable style={[s.action,{borderColor:c.borderStrong}]} onPress={cancel} accessibilityRole="button">
            <Text style={[s.label,{color:c.textPrimary}]}>{t.cancel}</Text>
          </Pressable>
          <Pressable style={[s.action,{backgroundColor:c.danger,borderColor:c.danger}]} onPress={confirm} accessibilityRole="button">
            <Text style={[s.label,{color:c.onAccent}]}>{t.delete}</Text>
          </Pressable>
        </View>
      </ScrollView>
  </PaperSheet>;
}

const s=StyleSheet.create({
  content:{alignItems:"center",paddingBottom:4},
  title:{fontFamily:"Gelasio",fontSize:26,alignSelf:"flex-start"},
  task:{fontFamily:"Manrope",fontSize:16,textAlign:"center"},
  buttons:{alignSelf:"stretch",marginTop:22,flexDirection:"row",gap:12},
  action:{flex:1,borderRadius:28,borderWidth:1,minHeight:52,justifyContent:"center",alignItems:"center"},
  label:{fontFamily:"ManropeBold",fontSize:15},
});
