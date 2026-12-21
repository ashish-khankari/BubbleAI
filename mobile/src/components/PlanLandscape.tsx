import React,{useEffect} from "react";
import {StyleSheet,View} from "react-native";
import {useIsFocused} from "@react-navigation/native";
import Animated,{cancelAnimation,Easing,useAnimatedStyle,useReducedMotion,useSharedValue,withRepeat,withTiming} from "react-native-reanimated";
import Svg,{Circle,Defs,Ellipse,G,LinearGradient,Path,RadialGradient,Rect,Stop} from "react-native-svg";

export type Tier = "guest"|"free"|"premium";

// Sky, haze, horizon, distant and nearby ridges, silk and its shaded edge.
const palettes={
  guest:["#171932","#5A508E","#AB9DE2","#7964AC","#4D447F","#CAADFB","#855ECC","#413A80"],
  free:["#101F39","#276681","#FFD398","#508897","#285476","#7EEADC","#339DA5","#304C78"],
  premium:["#19162F","#763F70","#FFB270","#B55573","#6B3965","#FFB55E","#FA6149","#912E5B"],
};
export const highlights={guest:"#D6C3FF",free:"#A4F4DF",premium:"#FFDB98"};
const dots=Array.from({length:82},(_,i)=>({
  x:(i*35.59+i*i*1.45)%390,y:(i*61.87+i*i*0.415)%174,r:0.4+(i%5)*0.15,
})).filter(({x,y})=> y<24 || (x>190 && (y>80 || x<230)));
const glints=[[218,37,4],[355,79,5],[216,120,5],[247,72,3],[376,149,2.5],[338,24,2],[191,88,2.5],[237,167,3]];
const pine="M0 0L-3 9L-1.6 8L-4.5 15L-2 14L-6 21L-1 20V23H1V20L6 21L2 14L4.5 15L1.6 8L3 9Z";
const trees=Array.from({length:38},(_,i)=>{
  const left=i<19;
  const x=left?i*7:(i-19)*7+268;
  const y=left?241+x*0.23:263-(x-268)*0.32;
  const h=(left?1-x/170:(x-240)/156)*(0.55+((i*13)%7)*0.26);
  return `M${x} ${y-18*h}l${-2*h} ${7*h}h${h}l${-3*h} ${6*h}h${2*h}l${-3*h} ${7*h}h${10*h}l${-3*h} ${-7*h}h${2*h}l${-3*h} ${-6*h}h${h}Z`;
}).join(" ");

function Spark({x,y,r}:{x:number;y:number;r:number}){
  return <Path d="M0-10Q.9-.9 7 0Q.9.9 0 10Q-.9.9-7 0Q-.9-.9 0-10" fill="#FFE9B8"
    transform={`translate(${x} ${y}) scale(${r/8})`}/>;
}

function Canopy({tier}:{tier:Tier}){
  const colors=palettes[tier];
  const id="canopy"+tier;
  return <Svg width="100%" height="100%" viewBox="0 0 144 184">
    <Defs>
      <LinearGradient id={id} x1="22%" y1="5%" x2="74%" y2="99%">
        <Stop offset="0" stopColor={colors[5]}/><Stop offset=".52" stopColor={colors[6]}/><Stop offset="1" stopColor={colors[7]}/>
      </LinearGradient>
      <LinearGradient id={id+"gold"} x1="15%" y1="0%" x2="80%" y2="90%">
        <Stop offset="0" stopColor="#FFFBE3"/><Stop offset=".44" stopColor="#FFE8AE"/><Stop offset="1" stopColor="#FB9E48"/>
      </LinearGradient>
      <RadialGradient id={id+"light"} cx="50%" cy="50%" r="50%">
        <Stop offset="0" stopColor="#FFEA91"/><Stop offset="1" stopColor="#FF7738" stopOpacity={0}/>
      </RadialGradient>
    </Defs>
    <Path d="M52 134L62 165M92 134L82 165M66 142L67 165M78 142L77 165" fill="none" stroke="#FFD797" strokeWidth={1.15}/>
    <Rect x={65} y={5} width={14} height={7} rx={3} fill="#F6A66C"/>
    <Path d="M72 8C29 8 9 39 9 68C9 99 39 117 55 143H89C105 117 135 99 135 68C135 39 115 8 72 8" fill={`url(#${id})`}/>
    <Path d="M72 8C26 9 17 64 36 96C45 111 56 132 59 143H85C89 132 99 111 108 96C127 64 118 9 72 8" fill={`url(#${id}gold)`}/>
    <Path d="M72 8C38 11 35 67 49 101L63 143H81L95 101C109 67 106 11 72 8" fill={`url(#${id})`}/>
    <Path d="M72 8C56 12 58 91 69 142H75C86 91 88 12 72 8" fill={`url(#${id}gold)`}/>
    <Path d="M72 8C118 19 102 117 74 143H89C105 117 135 99 135 68C135 39 115 8 72 8" fill="#4D174C" opacity={0.22}/>
    <Path d="M72 8C37 5 4 36 10 75C12 40 33 17 72 8" fill="#FFE9A7" opacity={0.85}/>
    <Path d="M11 79Q19 92 32 87Q38 101 48 97Q56 109 72 101Q88 109 96 97Q106 101 112 87Q125 92 133 79" fill="none" stroke="#93234A" strokeOpacity={.3} strokeWidth={3}/>
    <Path d="M11 77Q19 90 32 85Q38 99 48 95Q56 107 72 99Q88 107 96 95Q106 99 112 85Q125 90 133 77" fill="none" stroke="#FFF1BE" strokeWidth={1.7}/>
    {[[32,86],[48,96],[72,100],[96,96],[112,86]].map(([x,y])=><Path key={x} d={`M${x} ${y}l2.1 4 -2.1 4 -2.1-4Z`} fill="#FFF4CA"/>)}
    <Rect x={54} y={140} width={36} height={6} rx={2} fill="#552345"/>
    <Path d="M55 140h34M60 164h24" stroke="#FFDB8D" strokeWidth={2}/>
    <Circle cx={72} cy={153} r={23} fill={`url(#${id}light)`}/>
    <Path d="M72 158Q65 157 72 147Q79 157 72 158" fill="#FFF3A7"/>
    <Path d="M60 164H84L81 177Q72 180 63 177Z" fill="#602A47"/>
    <Path d="M62 165H75L74 176H64Z" fill="#BE6848"/>
    <Path d="M60 164H84" stroke="#FFD889" strokeWidth={3.1} strokeLinecap="round"/>
  </Svg>;
}

// The artwork sits behind the native text, so prices and labels can scale independently.
export function PlanLandscape({tier,width,height,topInset}:{tier:Tier;width:number;height:number;topInset:number}){
  const focused=useIsFocused();
  const reduced=useReducedMotion();
  const wave=useSharedValue(0);
  useEffect(()=>{
    if(focused && !reduced) wave.value=withRepeat(withTiming(1,{duration:3600,easing:Easing.inOut(Easing.sin)}),-1,true);
    return ()=>{cancelAnimation(wave);wave.value=0;};
  },[focused,reduced,wave]);
  const float=useAnimatedStyle(()=>({transform:[{translateY:wave.value*-8},{translateX:wave.value*3},{rotate:(wave.value*3+4)+"deg"}]}));
  const glimmer=useAnimatedStyle(()=>({opacity:0.7+wave.value*0.3}));
  const [top,haze,horizon,far,near]=palettes[tier];
  const id="sky"+tier;
  const size=Math.min(width*.31,(height-topInset)*.34+2,135);
  const night=tier==="guest";
  return <View style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false}>
    <Svg width="100%" height="100%" viewBox="0 0 390 300" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id={id} x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0" stopColor={top}/><Stop offset=".25" stopColor={top}/>
          <Stop offset=".54" stopColor={haze}/><Stop offset=".75" stopColor={horizon}/>
          <Stop offset="1" stopColor={near}/>
        </LinearGradient>
        <LinearGradient id={id+"ink"} x1="0%" x2="76%" y1="0%" y2="0%">
          <Stop offset="0" stopColor={top} stopOpacity=".86"/><Stop offset=".42" stopColor={top} stopOpacity=".72"/>
          <Stop offset=".91" stopColor={top} stopOpacity="0"/>
        </LinearGradient>
        <RadialGradient id={id+"halo"} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#FFF4B7" stopOpacity=".92"/><Stop offset=".42" stopColor={horizon} stopOpacity=".53"/>
          <Stop offset="1" stopColor={horizon} stopOpacity="0"/>
        </RadialGradient>
      </Defs>
      <Rect width={390} height={300} fill={`url(#${id})`}/>
      <Ellipse cx={269} cy={207} rx={168} ry={114} fill={`url(#${id}halo)`}/>
      <Rect width={390} height={241} fill={`url(#${id}ink)`}/>
      {dots.map(({x,y,r},i)=><Circle key={i} cx={x} cy={y} r={r} fill="#FFEACC" opacity={.35+i%4*.13}/>)}
      <Path d="M159 236C179 213 229 193 237 159C246 122 203 132 223 158S311 164 356 123Q380 101 401 98" stroke="#FFE4A3" strokeDasharray="2.4 5" strokeWidth={1.25} strokeLinecap="round" fill="none" opacity={.75}/>
      <Path d="M176 201H259L234 198H214L209 196ZM342 157H395V147L378 148L373 151H358ZM285 215H360L334 210H314Z" fill="#FFE1B8" opacity={.44}/>
      {night?<Path d="M272 184a21 21 0 1 0 20 31a20 20 0 0 1-20-31" fill="#FFF1CC"/>:
        <Circle cx={261} cy={217} r={22} fill="#FFF1BC"/>}
      <Path d="M0 203L45 210L69 205L109 221L143 209L167 216L200 206L233 226L252 223L271 228L291 216L318 221L342 204L394 182V265H0Z" fill={far}/>
      <Path d="M0 194L22 201L49 220L80 226L96 219L130 231L159 228L206 241L241 240L272 236L295 230L314 234L355 213L390 206V266H0Z" fill={near}/>
      <Path d="M0 223Q99 240 163 242L390 238V300H0Z" fill={far}/>
      <Path d="M190 242H319L270 245H224L250 247L301 249L232 251L257 254L220 256L191 253L225 250L205 247L245 245Z" fill={horizon} opacity={.82}/>
      <Path d="M222 243h60m-55 4h25m16 1h8m-55 4h23m-62 2h16m51 2h24" stroke="#FFF3C4" opacity={.83} strokeLinecap="round"/>
      <Path d="M-4 209Q58 214 102 240T214 265L390 247V300H-4Z" fill="#30234B"/>
      <Path d="M390 188Q362 203 340 229T242 260L390 266Z" fill="#322047"/>
      <Path d="M0 233Q83 243 133 260Q240 283 390 217V300H0Z" fill="#18152F"/>
      <Path d={trees} fill="#18152F"/>
      {[[7,176,2.9],[34,203,2],[51,219,1.55],[356,193,2.4],[374,166,3],[385,188,2.4],[335,220,1.4]].map(([x,y,s])=>
        <Path key={x} d={pine} transform={`translate(${x} ${y}) scale(${s})`} fill="#18152F"/>)}
      <G transform="translate(102 230)">
        <Path d="M0 9L9 0L19 8V18H0ZM9 0H24L34 10V19H18V8Z" fill="#261937"/>
        <Path d="M-2 10L9 0L19 9H34" stroke={horizon} strokeWidth={1.3} fill="none"/>
        <Path d="M6 10h5v6H6Zm15 2h3v3h-3Zm6 0h3v3h-3Z" fill="#FFDC86"/>
        <Path d="M21 2v-6" stroke="#2C2044" strokeWidth={3}/>
        <Path d="M21-7q7-2 4-5t13-5" stroke="#FFD8BE" strokeWidth={1.5} fill="none" opacity={.38}/>
      </G>
    </Svg>
    <Animated.View style={[StyleSheet.absoluteFill,glimmer]}>
      <Svg width="100%" height="100%" viewBox="0 0 390 300" preserveAspectRatio="none">
        {glints.map(([x,y,r])=><Spark key={x} x={x} y={y} r={r}/>)}
      </Svg>
    </Animated.View>
    <Animated.View style={[{position:"absolute",right:width*.068,top:topInset+65,width:size,height:size*1.28},float]}>
      <Canopy tier={tier}/>
    </Animated.View>
  </View>;
}
