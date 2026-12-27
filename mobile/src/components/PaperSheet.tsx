import React from "react";
import {KeyboardAvoidingView, Modal, Pressable, StyleSheet, View, type ViewStyle} from "react-native";
import {useSafeAreaInsets} from "react-native-safe-area-context";
import Animated, {Easing, FadeInDown, useReducedMotion} from "react-native-reanimated";
import {usePaper} from "./usePaper";

type Props = React.PropsWithChildren<{
  close:()=>void;
  backdropLabel?:string;
  keyboard?:boolean;
  style?:ViewStyle;
}>;

// Fade the backdrop with the native window. Only the paper moves upward.
export function PaperSheet({close,backdropLabel,keyboard,style,children}:Props) {
  const c=usePaper();
  const reduced=useReducedMotion();
  const {bottom}=useSafeAreaInsets();
  return <Modal transparent animationType={reduced?"none":"fade"} onRequestClose={close}>
    <KeyboardAvoidingView enabled={!!keyboard} behavior="padding" style={s.scrim}>
      {backdropLabel && <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button"
        accessibilityLabel={backdropLabel} onPress={close}/>}
      <Animated.View accessibilityViewIsModal
        entering={reduced?undefined:FadeInDown.duration(260).easing(Easing.out(Easing.cubic))}
        style={[s.panel,{backgroundColor:c.surface,borderColor:c.border,paddingBottom:Math.max(20,bottom+10)},style]}>
        <View style={[s.grip,{backgroundColor:c.borderStrong}]}/>
        {children}
      </Animated.View>
    </KeyboardAvoidingView>
  </Modal>;
}

const s=StyleSheet.create({
  scrim:{flex:1,justifyContent:"flex-end",backgroundColor:"#08122499"},
  panel:{alignSelf:"center",width:"100%",maxWidth:580,maxHeight:"94%",paddingHorizontal:22,paddingTop:10,
    borderTopLeftRadius:28,borderTopRightRadius:28,borderTopWidth:StyleSheet.hairlineWidth},
  grip:{height:4,width:40,borderRadius:4,alignSelf:"center",marginBottom:14},
});
