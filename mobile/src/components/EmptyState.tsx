import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { COLORS as c } from "../constants/theme";
import { useApp } from "../context/AppContext";
import { AppIcon } from "./AppIcon";
import { VoicePalette } from "./VoiceStudio";

interface Props {
  bubbleRunning: boolean;
  onEnableBubble: () => void;
  onTryExample: (exampleText: string) => void;
}

const samples = {
  en: ["Call Ravi tomorrow at 9 am", "उद्या सुबह साढ़े आठ बजे report पाठव", "Buy milk in 30 minutes"],
  hi: ["कल शाम सवा छह बजे बिल भरो", "आज रात ९ बजे पापा को फोन करो", "१५ मिनट में दूध लाना है"],
  mr: ["उद्या सकाळी साडे सात वाजता आईला फोन कर", "आज संध्याकाळी ७ वाजता जिमला जा", "उद्या सकाळी आठ वाजता report पाठव"],
};

export function EmptyState({ bubbleRunning, onEnableBubble, onTryExample }: Props) {
  const { t, uiLocale, settings } = useApp();
  const locale = settings.language === "hi-IN" ? "hi" : settings.language === "mr-IN" ? "mr" : uiLocale;
  return (
    <View>
      <View style={s.scene}>
        <Text style={s.title}>{t.emptyTitle}</Text>
        <Text style={s.body}>{bubbleRunning ? t.emptyBodyRunning : t.emptyBodyStopped}</Text>
        {!bubbleRunning && (
          <Pressable onPress={onEnableBubble} accessibilityRole="button"
            style={({pressed}) => [s.enable, pressed && {transform:[{scale:0.96}]}]}>
            <AppIcon name="mic" size={16} color={c.onAccent} />
            <Text style={s.action}>{t.enableFloatingMic}</Text>
          </Pressable>
        )}
      </View>
      <VoicePalette />
      <Text style={s.label}>{{en:"Try a reminder",hi:"एक रिमाइंडर आज़माएँ",mr:"एक आठवण वापरून पाहा"}[uiLocale]}</Text>
      {samples[locale].map((example,i) => (
        <Pressable key={example} onPress={() => onTryExample(example)} accessibilityRole="button"
          style={({pressed}) => [s.sample, pressed && {backgroundColor:c.surfaceElevated}]}>
          <View style={[s.dot,{backgroundColor:[c.accent,c.success,c.info][i]}]} />
          <Text style={s.quote}>{example}</Text>
          <AppIcon name="chevron-forward" size={16} color={c.textMuted} />
        </Pressable>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  scene:{backgroundColor:c.surfaceTinted, borderRadius:30, overflow:"hidden", minHeight:138, justifyContent:"center",
    padding:22, marginBottom:14, borderWidth:1, borderColor:c.specular},
  title:{color:c.textPrimary,fontWeight:"700",letterSpacing:-0.9,fontSize:29,lineHeight:35},
  body:{marginTop:10,color:c.textPrimary,lineHeight:21,fontSize:14},
  enable:{flexDirection:"row",alignSelf:"flex-start",gap:8,alignItems:"center",backgroundColor:c.textPrimary,
    marginTop:20,minHeight:48,borderRadius:26,paddingHorizontal:16},
  action:{color:c.onAccent,fontWeight:"700",fontSize:14,flexShrink:1},
  label:{fontWeight:"700",fontSize:18,color:c.textPrimary,marginBottom:12,marginTop:10},
  sample:{flexDirection:"row",alignItems:"center",gap:14,padding:17,backgroundColor:c.surface,marginBottom:8,borderRadius:19},
  quote:{color:c.textPrimary,fontSize:15,lineHeight:22,flex:1},
  dot:{width:8,height:8,borderRadius:4},
});
