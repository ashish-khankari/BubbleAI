import React, {useEffect, useRef, useState} from "react";
import {AppState, StyleSheet, View} from "react-native";
import {useIsFocused} from "@react-navigation/native";
import {Accelerometer} from "expo-sensors";
import Animated, {
  cancelAnimation, Easing, type SharedValue, useAnimatedStyle, useReducedMotion,
  useSharedValue, withDelay, withRepeat, withTiming,
} from "react-native-reanimated";
import Svg, {Circle, Defs, Ellipse, LinearGradient, Path, Rect, Stop} from "react-native-svg";
import {moonPath, type Sky} from "../domain/sky";

const ridges = [
  "M-24 137 Q59 93 144 140 T284 138 T416 118",
  "M-24 175 C68 129 115 131 191 161 S291 207 416 113",
  "M-24 214 Q58 142 203 197 T416 160",
  "M-24 207 Q103 269 261 200 T416 222",
  "M-24 215 Q86 184 175 228 T416 202",
];
const stars = Array.from({length:80},(_,i)=>({
  x:(i*103.4+i*i*1.324)%390, y: (i*77.2+i*i*0.223)%184, r:0.55+i%4*0.32,
}));
export const ground = "#18152F";

function Ridge({index, color, tilt, reveal}: {
  index:number;color:string;tilt:SharedValue<number>;reveal:SharedValue<number>;
}) {
  const style = useAnimatedStyle(()=>({transform:[{translateX:tilt.value*(index+1)*2},{translateY:(1-reveal.value)*(9+index*6)}]}));
  return <Animated.View style={[styles.ridge,style]}>
    <Svg width="100%" height="100%" viewBox="-24 0 440 300" preserveAspectRatio="none">
      <Path d={ridges[index]+" V305H-24Z"} fill={color}/>
    </Svg>
  </Animated.View>;
}

function Sun({size}: {size:number}) {
  return <Svg width={size} height={size} viewBox="0 0 200 200">
    <Defs><LinearGradient id="disc" x1="0" y1="0" x2="0" y2="1">
      <Stop offset="0" stopColor="#F54930"/><Stop offset="1" stopColor="#FFB443"/>
    </LinearGradient></Defs>
    <Circle cx="100" cy="100" r="100" fill="url(#disc)"/>
    <Path d={stripes} stroke="#FFEDB2" strokeWidth="0.95" opacity={0.8}/>
  </Svg>;
}
const stripes=Array.from({length:40},(_,i)=>{
  const y=2.5+i*5, x=Math.sqrt(10000-(y-100)**2);
  return "M"+(100-x)+" "+y+"h"+2*x;
}).join("");

function Birds({color,small=false}: {color:string;small?:boolean}) {
  return <Svg width={small?50:76} height={small?37:56} viewBox="0 0 76 56">
    <Path d="M4 26q8-1 13 6q5-10 15-12M39 43q6-1 9 4q3-7 10-7M41 7q6-1 9 4q3-7 10-7"
      stroke={color} strokeLinecap="round" strokeWidth={2.4} fill="none"/>
  </Svg>;
}

function Meteor() {
  return <Svg width={108} height={42} viewBox="0 0 108 42">
    <Defs><LinearGradient id="tail" x1="0" x2="1" y1="0" y2="0">
      <Stop offset="0" stopColor="#FFF6D4" stopOpacity={0}/>
      <Stop offset="1" stopColor="#FFF6D4"/>
    </LinearGradient></Defs>
    <Path d="M0 0 L100 32 L100 36Z" fill="url(#tail)"/>
    <Circle cx={100} cy={34} r={3} fill="#FFF6D4"/>
  </Svg>;
}

interface Props {
  sky:Sky;
  height:number;
  width:number;
  celebration?:number;
  voice?:SharedValue<number>;
  paused?:boolean;
  banner?:boolean;
  landscapeHeight?:number;
}

export function LivingSky({sky,height,width,celebration=0,voice,paused,banner,landscapeHeight}:Props) {
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const [active,setActive] = useState(AppState.currentState!=="background");
  useEffect(()=>{
    const sub=AppState.addEventListener("change",s=>setActive(s==="active"));
    return ()=>sub.remove();
  },[]);
  const motion=active && focused && !reduced && !paused;
  // Give the welcome landscape a single entrance, then follow the real sky.
  const reveal=useSharedValue(landscapeHeight && motion ? 0 : 1);
  useEffect(()=>{
    if (!landscapeHeight || !motion) {
      reveal.value=1;
      return;
    }
    reveal.value=withTiming(1,{duration:820,easing:Easing.out(Easing.cubic)});
    return ()=>{cancelAnimation(reveal);reveal.value=1;};
  },[landscapeHeight,motion,reveal]);
  const drift=useSharedValue(0), tilt=useSharedValue(0), glimmer=useSharedValue(0);
  const flight=useSharedValue(0), meteor=useSharedValue(0);
  const {colors,moon,sun,night}=sky;
  const played=useRef(0);

  useEffect(()=>{
    if (!motion) return;
    drift.value=withRepeat(withTiming(1,{duration:18000,easing:Easing.inOut(Easing.sin)}),-1,true);
    glimmer.value=withRepeat(withTiming(1,{duration:2400,easing:Easing.inOut(Easing.sin)}),-1,true);
    if (night) meteor.value=withRepeat(withDelay(24000,withTiming(1,{duration:1000})), -1);
    let alive=true;
    let listener: ReturnType<typeof Accelerometer.addListener> | undefined;
    Accelerometer.isAvailableAsync().then(ok=>{
      if(!alive || !ok) return;
      Accelerometer.setUpdateInterval(110);
      listener=Accelerometer.addListener(({x})=>{
        tilt.value=withTiming(Math.max(-1,Math.min(1,x*1.8)),{duration:210});
      });
    }).catch(()=>{ /* Static depth on devices without this sensor. */ });
    return ()=>{
      alive=false;
      listener?.remove();
      for (const value of [drift,glimmer,tilt,meteor]) {
        cancelAnimation(value);
        value.value=0;
      }
    };
  },[motion,night,drift,glimmer,tilt,meteor]);

  useEffect(()=>{
    if (!celebration || played.current===celebration) return;
    played.current=celebration;
    if (!motion) return;
    flight.value=withTiming(1,{duration:night?1350:2400,easing:Easing.out(Easing.quad)});
    return ()=>{cancelAnimation(flight);flight.value=0;};
  },[celebration,night,flight,motion]);

  const cloudStyle=useAnimatedStyle(()=>({transform:[{translateX:drift.value*68-25}]}));
  const birdsStyle=useAnimatedStyle(()=>({transform:[{translateX:drift.value*36},{translateY:-glimmer.value*4}]}));
  const sparkle=useAnimatedStyle(()=>({opacity:0.38+0.56*glimmer.value}));
  const wind=useAnimatedStyle(()=>({transform:[{translateY:glimmer.value*9},{translateX:drift.value*12}]}));
  const trail=useAnimatedStyle(()=>({opacity:Math.sin(meteor.value*Math.PI),
    transform:[{translateX:meteor.value*width},{translateY:meteor.value*82}]}));
  const burst=useAnimatedStyle(()=>({opacity:Math.sin(flight.value*Math.PI),
    transform:[{translateX:flight.value*width},{translateY:night?flight.value*90:115-flight.value*145}]}));
  const pulse=useAnimatedStyle(()=>({transform:[{translateY:(1-reveal.value)*65},{scale:1+(voice && motion ? voice.value*0.16:0)}]}));
  // Keep the artwork below the live transcript on shorter screens, including mic peaks.
  const skyHeight = landscapeHeight ?? (banner ? height * 0.84 : Math.min(height*(voice?0.31:height<600?0.36:0.45),width*0.92));
  const sunSize = Math.min(width*(banner?0.32:0.53),skyHeight*0.61);
  const moonSize = Math.min(width*(banner?0.20:0.34),skyHeight*0.43);
  // Reserve the left half of a header for text, even at sunrise.
  const bannerX = (x:number) => width*(0.57 + 0.36*x);
  const sunX = banner ? bannerX(sun.x) : width/2+(sun.x-0.5)*(width-sunSize)*1.47;
  return <View style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false}>
    <Svg width="100%" height="100%">
      <Defs><LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={colors[0]}/><Stop offset="0.84" stopColor={colors[1]}/>
      </LinearGradient></Defs>
      <Rect width="100%" height="100%" fill="url(#sky)"/>
    </Svg>
    <View style={[styles.scene,{height:skyHeight}]}>
      {sky.stars>0 && <View style={[StyleSheet.absoluteFill,{opacity:sky.stars}]}>
        <Animated.View style={[StyleSheet.absoluteFill,sparkle]}>
          <Svg width="100%" height="100%" viewBox="0 0 392 300" preserveAspectRatio="none">
            {stars.map((s,i)=><Circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#FFF5CE"/>)}
          </Svg>
        </Animated.View>
        <Animated.View style={[styles.meteor,trail]}><Meteor/></Animated.View>
      </View>}
      {sun.visibility>0 && <Animated.View style={[{position:"absolute",opacity:sun.visibility,
        left:sunX-sunSize/2,top:skyHeight*(banner ? 0.11+sun.y*0.8 : sun.y)-sunSize/2},pulse]}>
        <Sun size={sunSize}/>
      </Animated.View>}
      {moon.visibility>0 && moon.fraction>0.004 && <Animated.View style={[{position:"absolute",
        top:skyHeight*(banner ? 0.1+moon.y*0.8 : moon.y)-moonSize/2,left:(banner ? bannerX(moon.x) : width*moon.x)-moonSize/2,
        opacity:moon.visibility*(night?1:0.56)},pulse]}>
        <Svg width={moonSize} height={moonSize} viewBox="0 0 100 100">
          <Path d={moonPath(moon.fraction)} fill={night?"#FFF1C1":"#FFFFFF"}
            transform={"rotate("+moon.rotation+" 50 50)"}/>
        </Svg>
      </Animated.View>}
      {!night && <>
        <Animated.View style={[styles.clouds,banner && {top:'33%'},cloudStyle]}>
          <Svg width="100%" height={37} viewBox="0 0 392 37">
            <Path d="M2 30Q8 23 32 25Q51 7 75 23Q99 22 126 30Z M230 12Q243 7 259 9Q283 -2 301 8Q330 8 350 12Z" fill="#fff" opacity={0.42}/>
          </Svg>
        </Animated.View>
        <Animated.View style={[styles.birds,banner && {left:"56%",top:"6%"},
          landscapeHeight !== undefined && {left:"11%",top:"5%"},birdsStyle]}>
          <Birds color={sky.ink} small={banner || skyHeight<165}/>
        </Animated.View>
      </>}
      {ridges.map((_,i)=><Ridge key={i} index={i} color={colors[i+2]??ground} tilt={tilt} reveal={reveal}/>)}
      {sky.stars>0 && <Animated.View style={[styles.lights,{opacity:sky.stars},wind]}>
        <Animated.View style={sparkle}><Svg width="100%" height={60} viewBox="0 0 392 60">
          {stars.slice(0,14).map((s,i)=><Ellipse key={i} cx={s.x} cy={s.y%55} rx={s.r+0.45} ry={s.r+0.45} fill="#FCE28C"/>)}
        </Svg></Animated.View>
      </Animated.View>}
      {!!celebration && <Animated.View style={[styles.meteor,burst]}>
        {night?<Meteor/>:<Birds color={sky.ink}/>}
      </Animated.View>}
    </View>
  </View>;
}

const styles=StyleSheet.create({
  scene:{position:"absolute",bottom:-1,left:0,right:0},
  ridge:{position:"absolute",top:0,bottom:0,left:"-6.13%",right:"-6.13%"},
  birds:{position:"absolute",left:"10%",top:"19%"},
  clouds:{position:"absolute",left:0,right:0,top:"13%"},
  meteor:{position:"absolute",left:-62,top:0},
  lights:{position:"absolute",left:0,right:0,bottom:"11%"},
});
