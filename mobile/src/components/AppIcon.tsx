import React from "react";
import { StyleSheet, View } from "react-native";
import * as Font from "expo-font";
import { Ionicons } from "@expo/vector-icons";
import { COLORS } from "../constants/theme";

export type AppIconName =
  | "mic"
  | "stop"
  | "checkmark-circle-outline"
  | "calendar-outline"
  | "compass-outline"
  | "search-outline"
  | "search"
  | "add"
  | "close"
  | "close-circle"
  | "options-outline"
  | "arrow-back"
  | "chevron-back"
  | "chevron-forward"
  | "checkmark"
  | "trash-outline"
  | "open-outline"
  | "share-outline";

interface Props {
  name: AppIconName;
  size?: number;
  color?: string;
}

function isIoniconsNativeLoaded(): boolean {
  try {
    return Font.isLoaded("ionicons");
  } catch {
    return false;
  }
}

/**
 * Renders the native Ionicons vector glyph when `ionicons.ttf` is bundled in the APK
 * (`android/app/src/main/assets/fonts/ionicons.ttf`), and automatically renders
 * crisp pure-View geometric icons as a zero-dependency fallback so icons never
 * disappear even on dev-client builds before a native rebuild or without `expo-file-system`.
 */
export function AppIcon({
  name,
  size = 20,
  color = COLORS.textPrimary,
}: Props) {
  if (isIoniconsNativeLoaded()) {
    return <Ionicons name={name} size={size} color={color} />;
  }

  return <GeometricIcon name={name} size={size} color={color} />;
}

function GeometricIcon({
  name,
  size,
  color,
}: {
  name: AppIconName;
  size: number;
  color: string;
}) {
  const s = size;
  const stroke = Math.max(1.6, Math.round(s * 0.095 * 10) / 10);

  switch (name) {
    case "mic": {
      const capW = s * 0.3;
      const capH = s * 0.45;
      const cradleW = s * 0.62;
      const cradleBoxH = s * 0.34;
      const stemH = s * 0.16;
      const baseW = s * 0.38;
      return (
        <View style={[styles.box, { width: s, height: s }]}>
          {/* Capsule */}
          <View
            style={{
              position: "absolute",
              top: s * 0.08,
              width: capW,
              height: capH,
              borderRadius: capW / 2,
              backgroundColor: color,
            }}
          />
          {/* U-cradle (bottom half of rounded border clipped cleanly) */}
          <View
            style={{
              position: "absolute",
              top: s * 0.36,
              width: cradleW,
              height: cradleBoxH,
              overflow: "hidden",
              alignItems: "center",
            }}
          >
            <View
              style={{
                position: "absolute",
                bottom: 0,
                width: cradleW,
                height: cradleW * 0.96,
                borderRadius: cradleW / 2,
                borderWidth: stroke,
                borderColor: color,
              }}
            />
          </View>
          {/* Stem */}
          <View
            style={{
              position: "absolute",
              top: s * 0.69,
              width: stroke,
              height: stemH,
              backgroundColor: color,
            }}
          />
          {/* Base */}
          <View
            style={{
              position: "absolute",
              top: s * 0.85,
              width: baseW,
              height: stroke,
              borderRadius: stroke / 2,
              backgroundColor: color,
            }}
          />
        </View>
      );
    }

    case "stop": {
      const side = s * 0.58;
      return (
        <View style={[styles.box, { width: s, height: s }]}>
          <View
            style={{
              width: side,
              height: side,
              borderRadius: Math.max(2, s * 0.12),
              backgroundColor: color,
            }}
          />
        </View>
      );
    }

    case "checkmark-circle-outline": {
      const ring = s * 0.84;
      return (
        <View style={[styles.box, { width: s, height: s }]}>
          <View
            style={{
              width: ring,
              height: ring,
              borderRadius: ring / 2,
              borderWidth: stroke,
              borderColor: color,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <View
              style={{
                width: s * 0.34,
                height: s * 0.19,
                borderLeftWidth: stroke,
                borderBottomWidth: stroke,
                borderColor: color,
                marginTop: -s * 0.05,
                transform: [{ rotate: "-45deg" }],
              }}
            />
          </View>
        </View>
      );
    }

    case "calendar-outline": {
      const frameW = s * 0.8;
      const frameH = s * 0.72;
      const dot = Math.max(2, s * 0.1);
      return (
        <View style={[styles.box, { width: s, height: s }]}>
          {/* Binding rings */}
          <View
            style={{
              position: "absolute",
              top: s * 0.08,
              left: s * 0.28,
              width: stroke,
              height: s * 0.16,
              borderRadius: stroke / 2,
              backgroundColor: color,
            }}
          />
          <View
            style={{
              position: "absolute",
              top: s * 0.08,
              right: s * 0.28,
              width: stroke,
              height: s * 0.16,
              borderRadius: stroke / 2,
              backgroundColor: color,
            }}
          />
          {/* Body */}
          <View
            style={{
              position: "absolute",
              top: s * 0.18,
              width: frameW,
              height: frameH,
              borderRadius: s * 0.14,
              borderWidth: stroke,
              borderColor: color,
              overflow: "hidden",
            }}
          >
            <View
              style={{
                marginTop: s * 0.18,
                height: stroke * 0.85,
                width: "100%",
                backgroundColor: color,
              }}
            />
            <View
              style={{
                flex: 1,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-evenly",
                paddingHorizontal: s * 0.08,
              }}
            >
              <View
                style={{
                  width: dot,
                  height: dot,
                  borderRadius: dot / 2,
                  backgroundColor: color,
                }}
              />
              <View
                style={{
                  width: dot,
                  height: dot,
                  borderRadius: dot / 2,
                  backgroundColor: color,
                }}
              />
              <View
                style={{
                  width: dot,
                  height: dot,
                  borderRadius: dot / 2,
                  backgroundColor: color,
                }}
              />
            </View>
          </View>
        </View>
      );
    }

    case "compass-outline": {
      const ring = s * 0.84;
      const diamond = s * 0.3;
      const centerDot = Math.max(2.2, s * 0.11);
      return (
        <View style={[styles.box, { width: s, height: s }]}>
          <View
            style={{
              width: ring,
              height: ring,
              borderRadius: ring / 2,
              borderWidth: stroke,
              borderColor: color,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <View
              style={{
                width: diamond,
                height: diamond,
                borderRadius: Math.max(1.5, s * 0.04),
                borderWidth: stroke * 0.9,
                borderColor: color,
                transform: [{ rotate: "45deg" }],
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <View
                style={{
                  width: centerDot,
                  height: centerDot,
                  borderRadius: centerDot / 2,
                  backgroundColor: color,
                }}
              />
            </View>
          </View>
        </View>
      );
    }

    case "search-outline":
    case "search": {
      const lens = s * 0.58;
      return (
        <View style={[styles.box, { width: s, height: s }]}>
          <View
            style={{
              position: "absolute",
              top: s * 0.11,
              left: s * 0.11,
              width: lens,
              height: lens,
              borderRadius: lens / 2,
              borderWidth: stroke,
              borderColor: color,
            }}
          />
          <View
            style={{
              position: "absolute",
              bottom: s * 0.19,
              right: s * 0.08,
              width: s * 0.32,
              height: stroke,
              borderRadius: stroke / 2,
              backgroundColor: color,
              transform: [{ rotate: "45deg" }],
            }}
          />
        </View>
      );
    }

    case "add": {
      const len = s * 0.64;
      return (
        <View style={[styles.box, { width: s, height: s }]}>
          <View
            style={{
              width: len,
              height: stroke,
              borderRadius: stroke / 2,
              backgroundColor: color,
            }}
          />
          <View
            style={{
              position: "absolute",
              width: stroke,
              height: len,
              borderRadius: stroke / 2,
              backgroundColor: color,
            }}
          />
        </View>
      );
    }

    case "close": {
      const len = s * 0.66;
      return (
        <View style={[styles.box, { width: s, height: s }]}>
          <View
            style={{
              position: "absolute",
              width: len,
              height: stroke,
              borderRadius: stroke / 2,
              backgroundColor: color,
              transform: [{ rotate: "45deg" }],
            }}
          />
          <View
            style={{
              position: "absolute",
              width: len,
              height: stroke,
              borderRadius: stroke / 2,
              backgroundColor: color,
              transform: [{ rotate: "-45deg" }],
            }}
          />
        </View>
      );
    }

    case "close-circle": {
      const circle = s * 0.84;
      const cross = s * 0.4;
      return (
        <View style={[styles.box, { width: s, height: s }]}>
          <View
            style={{
              width: circle,
              height: circle,
              borderRadius: circle / 2,
              backgroundColor: color,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <View
              style={{
                position: "absolute",
                width: cross,
                height: Math.max(1.5, stroke * 0.9),
                borderRadius: stroke / 2,
                backgroundColor: COLORS.surface,
                transform: [{ rotate: "45deg" }],
              }}
            />
            <View
              style={{
                position: "absolute",
                width: cross,
                height: Math.max(1.5, stroke * 0.9),
                borderRadius: stroke / 2,
                backgroundColor: COLORS.surface,
                transform: [{ rotate: "-45deg" }],
              }}
            />
          </View>
        </View>
      );
    }

    case "options-outline": {
      const trackW = s * 0.78;
      const knob = s * 0.22;
      const rows = [
        { top: s * 0.2, knobLeft: s * 0.22 },
        { top: s * 0.5, knobLeft: s * 0.62 },
        { top: s * 0.8, knobLeft: s * 0.34 },
      ];
      return (
        <View style={[styles.box, { width: s, height: s }]}>
          {rows.map((r, idx) => (
            <React.Fragment key={idx}>
              <View
                style={{
                  position: "absolute",
                  top: r.top - stroke / 2,
                  width: trackW,
                  height: stroke * 0.9,
                  borderRadius: stroke / 2,
                  backgroundColor: color,
                }}
              />
              <View
                style={{
                  position: "absolute",
                  top: r.top - knob / 2,
                  left: r.knobLeft - knob / 2,
                  width: knob,
                  height: knob,
                  borderRadius: knob / 2,
                  backgroundColor: COLORS.bg,
                  borderWidth: stroke * 0.9,
                  borderColor: color,
                }}
              />
            </React.Fragment>
          ))}
        </View>
      );
    }

    case "arrow-back": {
      const head = s * 0.34;
      return (
        <View style={[styles.box, { width: s, height: s }]}>
          <View
            style={{
              position: "absolute",
              left: s * 0.2,
              width: head,
              height: head,
              borderLeftWidth: stroke,
              borderBottomWidth: stroke,
              borderColor: color,
              transform: [{ rotate: "45deg" }],
            }}
          />
          <View
            style={{
              position: "absolute",
              left: s * 0.2,
              width: s * 0.62,
              height: stroke,
              borderRadius: stroke / 2,
              backgroundColor: color,
            }}
          />
        </View>
      );
    }

    case "chevron-back": {
      const arm = s * 0.36;
      return (
        <View style={[styles.box, { width: s, height: s }]}>
          <View
            style={{
              width: arm,
              height: arm,
              marginLeft: s * 0.12,
              borderLeftWidth: stroke,
              borderBottomWidth: stroke,
              borderColor: color,
              transform: [{ rotate: "45deg" }],
            }}
          />
        </View>
      );
    }

    case "chevron-forward": {
      const arm = s * 0.36;
      return (
        <View style={[styles.box, { width: s, height: s }]}>
          <View
            style={{
              width: arm,
              height: arm,
              marginRight: s * 0.12,
              borderRightWidth: stroke,
              borderTopWidth: stroke,
              borderColor: color,
              transform: [{ rotate: "45deg" }],
            }}
          />
        </View>
      );
    }

    case "checkmark": {
      return (
        <View style={[styles.box, { width: s, height: s }]}>
          <View
            style={{
              width: s * 0.56,
              height: s * 0.3,
              marginTop: -s * 0.08,
              borderLeftWidth: stroke * 1.15,
              borderBottomWidth: stroke * 1.15,
              borderColor: color,
              transform: [{ rotate: "-45deg" }],
            }}
          />
        </View>
      );
    }

    case "trash-outline": {
      return (
        <View style={[styles.box, { width: s, height: s }]}>
          {/* Handle */}
          <View
            style={{
              position: "absolute",
              top: s * 0.1,
              width: s * 0.28,
              height: s * 0.13,
              borderTopLeftRadius: s * 0.06,
              borderTopRightRadius: s * 0.06,
              borderWidth: stroke * 0.9,
              borderBottomWidth: 0,
              borderColor: color,
            }}
          />
          {/* Lid */}
          <View
            style={{
              position: "absolute",
              top: s * 0.22,
              width: s * 0.72,
              height: stroke,
              borderRadius: stroke / 2,
              backgroundColor: color,
            }}
          />
          {/* Bin body */}
          <View
            style={{
              position: "absolute",
              top: s * 0.28,
              width: s * 0.54,
              height: s * 0.58,
              borderWidth: stroke,
              borderTopWidth: 0,
              borderBottomLeftRadius: s * 0.1,
              borderBottomRightRadius: s * 0.1,
              borderColor: color,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-evenly",
              paddingBottom: s * 0.04,
            }}
          >
            <View
              style={{
                width: Math.max(1.2, stroke * 0.75),
                height: s * 0.3,
                backgroundColor: color,
                borderRadius: 1,
              }}
            />
            <View
              style={{
                width: Math.max(1.2, stroke * 0.75),
                height: s * 0.3,
                backgroundColor: color,
                borderRadius: 1,
              }}
            />
          </View>
        </View>
      );
    }

    case "open-outline": {
      const box = s * 0.64;
      const head = s * 0.26;
      return (
        <View style={[styles.box, { width: s, height: s }]}>
          <View
            style={{
              position: "absolute",
              left: s * 0.12,
              bottom: s * 0.12,
              width: box,
              height: box,
              borderRadius: s * 0.12,
              borderWidth: stroke,
              borderColor: color,
            }}
          />
          {/* Break top-right corner of box */}
          <View
            style={{
              position: "absolute",
              right: s * 0.16,
              top: s * 0.16,
              width: s * 0.32,
              height: s * 0.32,
              backgroundColor: COLORS.surface,
            }}
          />
          {/* NE arrow shaft */}
          <View
            style={{
              position: "absolute",
              right: s * 0.12,
              top: s * 0.28,
              width: s * 0.44,
              height: stroke,
              borderRadius: stroke / 2,
              backgroundColor: color,
              transform: [{ rotate: "-45deg" }],
            }}
          />
          {/* NE arrow head */}
          <View
            style={{
              position: "absolute",
              right: s * 0.14,
              top: s * 0.14,
              width: head,
              height: head,
              borderTopWidth: stroke,
              borderRightWidth: stroke,
              borderColor: color,
            }}
          />
        </View>
      );
    }

    case "share-outline": {
      const head = s * 0.26;
      return (
        <View style={[styles.box, { width: s, height: s }]}>
          {/* Upward arrow head */}
          <View
            style={{
              position: "absolute",
              top: s * 0.14,
              width: head,
              height: head,
              borderLeftWidth: stroke,
              borderTopWidth: stroke,
              borderColor: color,
              transform: [{ rotate: "45deg" }],
            }}
          />
          {/* Upward shaft */}
          <View
            style={{
              position: "absolute",
              top: s * 0.14,
              width: stroke,
              height: s * 0.46,
              borderRadius: stroke / 2,
              backgroundColor: color,
            }}
          />
          {/* Open U tray */}
          <View
            style={{
              position: "absolute",
              bottom: s * 0.12,
              width: s * 0.66,
              height: s * 0.38,
              borderWidth: stroke,
              borderTopWidth: 0,
              borderBottomLeftRadius: s * 0.12,
              borderBottomRightRadius: s * 0.12,
              borderColor: color,
            }}
          />
        </View>
      );
    }
  }
}

const styles = StyleSheet.create({
  box: {
    alignItems: "center",
    justifyContent: "center",
  },
});
