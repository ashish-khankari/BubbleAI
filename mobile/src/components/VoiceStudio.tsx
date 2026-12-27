import {useAssistant} from "../context/AssistantContext";
import {Feedback} from "./Feedback";
import {PaperSheet} from "./PaperSheet";
import {paperStyles} from "./usePaper";
import React, { useState } from "react";
import {
  Pressable, ScrollView, StyleSheet,
  Text, TextInput, View,
} from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";

import { useApp } from "../context/AppContext";
import { AppIcon } from "./AppIcon";

const modes = [
  ["mixed", "Mix", "उद्या सुबह साढ़े आठ बजे report पाठव"],
  ["mr-IN", "मराठी", "उद्या सकाळी साडे सात वाजता आईला फोन कर"],
  ["hi-IN", "हिन्दी", "कल शाम सवा छह बजे बिल भरो"],
  ["en-IN", "English", "Send the report tomorrow at 9 am"],
] as const;

const strings = {
  en: ["Voice language", "Try a phrase", "Type or correct a task", "Gemini will interpret your words when you tap Review.", "Review", "Try another phrase", "No time", "Use example"],
  hi: ["बोलने की भाषा", "लिखकर देखें", "काम लिखें या सुधारें", "जाँचें दबाने पर Gemini आपके शब्द समझेगा।", "जाँचें", "फिर से लिखें", "समय तय नहीं", "उदाहरण आज़माएँ"],
  mr: ["बोलण्याची भाषा", "लिहून पाहा", "काम लिहा किंवा दुरुस्त करा", "तपासा दाबल्यावर Gemini तुमचे शब्द समजून घेईल.", "तपासा", "पुन्हा लिहा", "वेळ ठरलेली नाही", "उदाहरण वापरा"],
};

export function VoicePalette() {
  const [c, s] = useStyles();
  const { settings, updateSettings, uiLocale } = useApp();
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const copy = strings[uiLocale];
  return (
    <View style={s.palette}>
      <View style={s.row}>
        <Pressable accessibilityRole="button" accessibilityLabel={copy[0]}
          accessibilityState={{expanded}} onPress={() => setExpanded(!expanded)}
          style={({pressed}) => [s.language, pressed && {opacity:0.7}]}>
          <View style={s.wave} accessible={false}>
            {[6, 13, 21, 9, 16, 7].map((height, i) =>
              <View key={i} style={{width:3,borderRadius:2,height,backgroundColor:i < 3 ? c.accent : c.success}} />
            )}
          </View>
          <Text style={s.heading} numberOfLines={1}>
            {settings.language === "mixed" ? "EN · हिन्दी · मराठी" : modes.find(m => m[0] === settings.language)?.[1]}
          </Text>
          <View style={{transform:[{rotate:expanded ? "-90deg" : "90deg"}]}}>
            <AppIcon name="chevron-forward" size={14} color={c.textSecondary} />
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => setEditing(true)} style={s.link}>
          <Text style={s.linkText}>{copy[1]}</Text>
          <AppIcon name="chevron-forward" size={15} color={c.accentText} />
        </Pressable>
      </View>
      {expanded && <Animated.View entering={FadeInDown.duration(180)} style={s.modes}>
        {modes.map(([language, label]) => {
          const selected = settings.language === language;
          return (
            <Pressable key={language} accessibilityRole="radio" accessibilityState={{checked: selected}}
              onPress={() => {
                setExpanded(false);
                updateSettings({language}).catch(() => setExpanded(true));
              }} style={[s.mode, selected && s.active]}>
              <Text style={[s.modeText, selected && {color: c.onAccent}]}>{label}</Text>
            </Pressable>
          );
        })}
      </Animated.View>}
      {editing && <VoiceStudio initial="" close={() => setEditing(false)} />}
    </View>
  );
}

export function VoiceStudio({initial, close}: {initial: string; close: () => void}) {
  const [c, s] = useStyles();
  const { settings, uiLocale, t, handleSpokenTranscript } = useApp();
  const assistant=useAssistant();
  const basic=assistant.failed||!assistant.access?.remaining.text;
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const copy = strings[uiLocale];
  const example = modes.find(([code]) => code === settings.language)?.[2] ?? modes[0][2];
  const review = async () => {
    if (busy || !value.trim()) return;
    if(basic){close();assistant.open("basic",value);return}
    setBusy(true);
    try {
      await handleSpokenTranscript(value.trim(), "in_app", Date.now(), true);
      close();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <PaperSheet keyboard close={() => !busy && close()}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{gap: 16}}>
            <View style={s.row}>
              <Text style={[s.heading, {fontSize: 26,fontFamily:"Gelasio"}]}>{copy[2]}</Text>
              <Pressable disabled={busy} accessibilityRole="button" accessibilityLabel={t.cancel} onPress={close} style={s.close}>
                <AppIcon name="close" size={21} color={c.textPrimary} />
              </Pressable>
            </View>
            <TextInput autoFocus multiline maxLength={300} editable={!busy} style={s.input}
              value={value} onChangeText={text => {setValue(text); setFailed(false);}}
              accessibilityLabel={copy[2]} placeholder={example} placeholderTextColor={c.textSecondary}
              selectionColor={c.accent} />
            {!value.trim() ? (
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => setValue(example)} style={s.link}>
                <Text style={s.linkText}>{copy[7]}</Text>
              </Pressable>
            ) : (
              <Text style={s.caption}>{basic?{en:"Check the time in Basic voice.",hi:"बेसिक वॉइस में समय जाँचें।",mr:"बेसिक व्हॉइसमध्ये वेळ तपासा."}[uiLocale]:copy[3]}</Text>
            )}
            {failed && <Animated.View entering={FadeInDown.duration(180)} style={s.row}>
              <Feedback kind="error"/><Text accessibilityLiveRegion="polite" style={[s.caption,{color:c.danger,flex:1}]}>{copy[5]}</Text>
            </Animated.View>}
            <Pressable accessibilityRole="button" disabled={busy || !value.trim()} onPress={review}
              style={[s.button, !value.trim() && {opacity: 0.45}]}>
              {busy ? <Feedback kind="working"/> : <Text style={s.buttonText}>{copy[4]}</Text>}
            </Pressable>
          </ScrollView>
    </PaperSheet>
  );
}

const useStyles = paperStyles(c => StyleSheet.create({
  palette: {backgroundColor:c.bgSubtle,paddingHorizontal:12,borderWidth:1,borderColor:c.border,borderRadius:18,marginBottom:14},
  language: {flex:1,minHeight:50,flexDirection:"row",alignItems:"center",gap:9},
  row: {flexDirection: "row", alignItems: "center", gap: 8},
  wave: {flexDirection: "row", alignItems: "center", gap: 2},
  heading: {color: c.textPrimary, flex: 1, fontSize: 14, fontFamily: "ManropeBold"},
  link: {minHeight: 48, flexDirection: "row", alignItems: "center", gap: 3},
  linkText: {fontSize: 13, color: c.accentText, fontFamily: "ManropeBold"},
  modes: {flexDirection: "row", gap: 5, marginBottom:10},
  mode: {flex: 1, alignItems: "center", justifyContent: "center", minHeight: 48, backgroundColor: c.surfaceElevated, borderRadius: 16},
  active: {backgroundColor: c.accent},
  modeText: {color: c.textPrimary, fontSize: 14, fontFamily: "ManropeSemi"},
  close: {width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 24, backgroundColor: c.surfaceHigh},
  input: {fontFamily: "Manrope", fontSize: 21, lineHeight: 32, color: c.textPrimary, minHeight: 116, textAlignVertical: "top", backgroundColor: c.bg, borderRadius: 20, padding: 16},
  caption: {color: c.textSecondary, fontSize: 13, fontFamily: "ManropeSemi"},
  button: {minHeight: 54, alignItems: "center", justifyContent: "center", backgroundColor: c.accent, borderRadius: 27},
  buttonText: {color: c.onAccent, fontFamily: "ManropeBold", fontSize: 16},
}));
