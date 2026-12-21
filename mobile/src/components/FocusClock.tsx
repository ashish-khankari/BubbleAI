import React, {useEffect, useState} from "react";
import {AppState, Pressable, StyleSheet, Text, Vibration, View} from "react-native";
import Animated, {useAnimatedStyle, useSharedValue, withTiming} from "react-native-reanimated";
import {COLORS as c} from "../constants/theme";
import {useApp} from "../context/AppContext";

const labels = {
  en: ["Start focus", "Pause", "Resume", "Reset", "Session complete", "min"],
  hi: ["शुरू करें", "रोकें", "जारी रखें", "रीसेट", "सत्र पूरा हुआ", "मिनट"],
  mr: ["सुरू करा", "थांबवा", "पुढे सुरू ठेवा", "रीसेट", "सत्र पूर्ण झाले", "मिनिटे"],
};

export function FocusClock() {
  const {uiLocale} = useApp();
  const [minutes, setMinutes] = useState(25);
  const [seconds, setSeconds] = useState(1500);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [start, pause, resume, reset, done, unit] = labels[uiLocale];
  const running = deadline !== null;
  const full = minutes * 60;
  const fraction = useSharedValue(0);
  const fill = useAnimatedStyle(() => ({ width: (100 * fraction.value + "%") as `${number}%` }));

  useEffect(() => {
    fraction.value = withTiming(1 - seconds / full, {duration: 300});
  }, [seconds, full, fraction]);

  useEffect(() => {
    if (deadline === null) return;
    // Recompute from wall time when Android resumes a suspended process.
    const tick = () => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSeconds(left);
      if (!left) {
        setDeadline(null);
        if (AppState.currentState === "active") Vibration.vibrate([0,90,90,140]);
      }
    };
    const timer = setInterval(tick, 1000);
    const subscription = AppState.addEventListener("change", state => {
      if (state === "active") tick();
    });
    return () => {clearInterval(timer); subscription.remove();};
  }, [deadline]);

  function toggle() {
    if (deadline !== null) {
      setSeconds(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
      setDeadline(null);
    } else {
      setSeconds(seconds || full);
      setDeadline(Date.now() + (seconds || full) * 1000);
    }
  }

  function select(n: number) {
    setDeadline(null);
    setMinutes(n);
    setSeconds(n * 60);
  }

  return (
    <View style={s.scene}>
      <View style={s.presets}>
        {[10,25,50].map(n =>
          <Pressable key={n} disabled={running} onPress={() => select(n)}
            accessibilityRole="radio" accessibilityState={{checked: minutes === n, disabled: running}}
            style={({pressed}) => [s.preset,minutes === n && s.selected,pressed && {opacity:0.75}]}>
            <Text style={[s.label,minutes === n && s.ink]}>{n} {unit}</Text>
          </Pressable>)}
      </View>
      <Text adjustsFontSizeToFit numberOfLines={1} style={s.clock}>
        {String(Math.floor(seconds / 60)).padStart(2,"0")}:{String(seconds % 60).padStart(2,"0")}
      </Text>
      {!seconds && <Text accessibilityLiveRegion="polite" style={s.label}>{done}</Text>}
      <View style={s.track} accessible accessibilityRole="progressbar" accessibilityValue={{min:0,max:full,now:full-seconds}}>
        <Animated.View style={[s.fill,fill]} />
      </View>
      <View style={s.controls}>
        <Pressable accessibilityRole="button" onPress={toggle} style={({pressed}) => [s.start, pressed && {opacity:0.8}]}>
          <Text style={[s.label,s.ink]}>{running ? pause : seconds && seconds < full ? resume : start}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => select(minutes)} style={({pressed}) => [s.reset, pressed && {opacity:0.7}]}>
          <Text style={s.label}>{reset}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  scene:{paddingVertical:14,marginBottom:16},
  presets:{flexDirection:"row",gap:8,justifyContent:"center",flexWrap:"wrap"},
  preset:{paddingHorizontal:10,minHeight:40,justifyContent:"center",backgroundColor:c.surface,borderRadius:22},
  selected:{backgroundColor:c.accent},
  label:{color:c.textPrimary,fontSize:14,fontWeight:"700"},
  ink:{color:c.onAccent},
  clock:{color:c.textPrimary,fontSize:85,fontWeight:"600",letterSpacing:-2.5,fontVariant:["tabular-nums"],textAlign:"center",marginVertical:10},
  track:{height:5, borderRadius:4, backgroundColor:"#0D10277D",marginBottom:18,marginTop:6},
  fill:{height:5, borderRadius:4,backgroundColor:c.success},
  controls:{flexDirection:"row",gap:10},
  start:{flex:1,backgroundColor:c.accent,minHeight:48,justifyContent:"center",alignItems:"center",borderRadius:24},
  reset:{backgroundColor:c.surface,borderWidth:1,borderColor:c.specular,paddingHorizontal:20,minHeight:48,
    justifyContent:"center",borderRadius:24},
});

