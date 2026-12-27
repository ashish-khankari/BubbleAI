import {paperStyles} from "./usePaper";
import {Illustration} from "./LivingSky";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, useReducedMotion } from "react-native-reanimated";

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
  const [c, s] = useStyles();
  const reduced = useReducedMotion();
  const { t, uiLocale, settings } = useApp();
  const locale = settings.language === "hi-IN" ? "hi" : settings.language === "mr-IN" ? "mr" : uiLocale;
  return (
    <View>
      <Animated.View entering={reduced ? undefined : FadeInDown.duration(240)} style={s.scene}>
        <Illustration scene="chai" size={142}/>
        <Text style={s.title}>{uiLocale==="en"?<>A quiet <Text style={{fontFamily:"GelasioItalic",color:c.accentText}}>day.</Text></>:t.emptyTitle}</Text>
        <Text style={s.body}>{bubbleRunning ? t.emptyBodyRunning : t.emptyBodyStopped}</Text>
        {!bubbleRunning && (
          <Pressable onPress={onEnableBubble} accessibilityRole="button"
            style={({pressed}) => [s.enable, pressed && {transform:[{scale:0.96}]}]}>
            <AppIcon name="mic" size={16} color={c.onAccent} />
            <Text style={s.action}>{t.enableFloatingMic}</Text>
          </Pressable>
        )}
      </Animated.View>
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

const useStyles = paperStyles(c => StyleSheet.create({
  scene:{alignItems:"center",paddingHorizontal:16,marginBottom:20},
  title:{color:c.textPrimary,fontFamily:"Gelasio",fontSize:29},
  body:{textAlign:"center",marginTop:10,color:c.textPrimary,lineHeight:21,fontFamily: "Manrope", fontSize:14},
  enable:{flexDirection:"row",alignSelf:"center",gap:8,alignItems:"center",backgroundColor:c.textPrimary,
    marginTop:20,minHeight:48,borderRadius:26,paddingHorizontal:16},
  action:{color:c.onAccent,fontFamily: "ManropeBold",fontSize:14,flexShrink:1},
  label:{fontFamily: "ManropeBold",fontSize:12,textTransform:"uppercase",letterSpacing:1,color:c.textPrimary,marginBottom:12,marginTop:10},
  sample:{flexDirection:"row",alignItems:"center",gap:14,padding:17,backgroundColor:c.surface,marginBottom:8,borderRadius:19},
  quote:{color:c.textPrimary,fontFamily: "Manrope", fontSize:15,lineHeight:22,flex:1},
  dot:{width:8,height:8,borderRadius:4},
}));
