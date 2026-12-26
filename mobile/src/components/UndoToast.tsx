import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { UndoEntry } from "../types";
import { COLORS, RADII, SPACING } from "../constants/theme";
import { useApp } from "../context/AppContext";

interface Props {
  entry: UndoEntry | null;
  onUndo: () => void;
}

export function UndoToast({ entry, onUndo }: Props) {
  const { t } = useApp();
  if (!entry) return null;

  return (
    <View
      style={styles.container}
      accessibilityLiveRegion="polite"
      accessibilityLabel={`${entry.label}. Tap Undo within 5 seconds.`}
    >
      <Text style={styles.label} numberOfLines={1}>
        {entry.label}
      </Text>
      <Pressable
        onPress={onUndo}
        accessibilityRole="button"
        accessibilityLabel="Undo last change"
        style={styles.undoBtn}
      >
        <Text style={styles.undoText}>{t.undo}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#15233E",
    borderWidth: 1,
    borderColor: COLORS.specular,
    borderRadius: RADII.md,
    paddingLeft: SPACING.lg,
    paddingRight: 6,
    minHeight: 50,
    elevation: 10,
  },
  label: {
    flex: 1,
    color: "#FFFAEE",
    fontSize: 14,
    fontFamily: "Manrope",
  },
  undoBtn: {
    minHeight: 38,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.pill,
    backgroundColor: "transparent",
    justifyContent: "center",
    alignItems: "center",
  },
  undoText: {
    color: "#FFBE89",
    fontSize: 13,
    fontFamily: "ManropeBold",
  },
});
