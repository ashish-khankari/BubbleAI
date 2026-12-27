import {useAssistant} from "../context/AssistantContext";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { UndoEntry } from "../types";
import { RADII, SPACING } from "../constants/theme";
import { useApp } from "../context/AppContext";
import { Feedback } from "./Feedback";
import { paperStyles } from "./usePaper";

interface Props {
  entry: UndoEntry | null;
  onUndo: () => void;
}

export function UndoToast({ entry, onUndo }: Props) {
  const { t,uiLocale } = useApp();
  const assistant=useAssistant();
  const [, styles] = useStyles();
  if (!entry) return null;

  return (
    <View
      style={styles.container}
      accessibilityLiveRegion="polite"
    >
      <Feedback kind="success"/>
      <Text style={styles.label} numberOfLines={2} accessibilityLiveRegion="polite">
        {entry.label}
      </Text>
      {entry.followId&&<Pressable accessibilityRole="button" style={styles.undoBtn} onPress={()=>assistant.open("follow",entry.followId)}>
        <Text style={styles.undoText}>{{en:"Follow up",hi:"फ़ॉलो-अप",mr:"फॉलो-अप"}[uiLocale]}</Text>
      </Pressable>}
      <Pressable
        onPress={onUndo}
        accessibilityRole="button"
        accessibilityLabel={t.undo}
        style={({pressed})=>[styles.undoBtn,pressed && {opacity:.65}]}
      >
        <Text style={styles.undoText}>{t.undo}</Text>
      </Pressable>
    </View>
  );
}

const useStyles = paperStyles(c=>StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.specular,
    borderRadius: RADII.xl,
    paddingLeft: 14,
    paddingVertical: 8,
    gap: 10,
    paddingRight: 6,
    minHeight: 64,
    elevation: 8,
  },
  label: {
    flex: 1,
    color: c.textPrimary,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: "ManropeSemi",
  },
  undoBtn: {
    minHeight: 48,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.pill,
    backgroundColor: "transparent",
    justifyContent: "center",
    alignItems: "center",
  },
  undoText: {
    color: c.accentText,
    fontSize: 13,
    fontFamily: "ManropeBold",
  },
}));
