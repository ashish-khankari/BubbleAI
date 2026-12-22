import React,{useCallback,useEffect,useRef,useState} from "react";
import {BackHandler,Pressable,ScrollView,StyleSheet,Text,useWindowDimensions,View} from "react-native";
import {useSafeAreaInsets} from "react-native-safe-area-context";
import {useRouter} from "expo-router";
import {useIsFocused} from "@react-navigation/native";
import {StatusBar} from "expo-status-bar";
import Animated,{FadeInDown,useReducedMotion} from "react-native-reanimated";
import Svg,{Path} from "react-native-svg";
import {useApp} from "../src/context/AppContext";
import {useAuth} from "../src/context/AuthContext";
import {Glyph} from "../src/components/SkyFrame";
import {PlanLandscape,highlights} from "../src/components/PlanLandscape";
import {tiers,type Tier} from "../src/domain/plans";
import {COLORS as c} from "../src/constants/theme";
import {accountCopy} from "../src/i18n/onboarding";
import {planCopy} from "../src/i18n/plans";

const icons={
  cloud:"M6 18a5 5 0 0 1-1-9.9A7 7 0 0 1 18.5 9a4.6 4.6 0 0 1-.5 9M12 21V11m-3 3 3-3 3 3",
  spark:"M9 4q.8 8 8 9-7.2 1-8 9-1-8-8-9 7-1 8-9ZM19 2q.2 3.5 3.5 4-3.3.5-3.5 4-.3-3.5-3.5-4Q18.7 5.5 19 2Z",
  sun:"M2 17h20M5 20h14M6 14a6 6 0 0 1 12 0M12 2v3M2 6l2.5 2M22 6l-2.5 2M1 13h2m18 0h2",
  grid:"M3 3h7v7H3ZM14 14h7v7h-7ZM3 14h7v7H3ZM17.5 2v9M13 6.5h9",
  compare:"M3 5h7v14H3ZM14 5h7v14h-7Z",
  phone:"M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2Zm4 17h2",
  tasks:"M3 6l2 2 4-5m3 3h9M3 15l2 2 4-5m3 3h9M12 20h6",
  mic:"M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10a7 7 0 0 0 14 0M12 17v5M9 22h6",
  equal:"M5 9h14M5 15h14",
};
const symbols:Record<Tier,(keyof typeof icons)[]>={
  premium:["cloud","spark","sun","grid"],free:["cloud","tasks","mic","grid"],guest:["phone","mic","tasks","cloud"],
};
const inks=["#8FDCE7","#D1B0FF","#FFBC7C","#F9A9BC"];
function Icon({name,ink,size=22}:{name:keyof typeof icons;ink:string;size?:number}){
  return <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={icons[name]} stroke={ink} strokeWidth={1.75} fill="none" strokeLinecap="round" strokeLinejoin="round"/></Svg>;
}
function Star({ink}:{ink:string}){
  return <Svg width={16} height={18} viewBox="0 0 16 18"><Path fill={ink} d="M8 0Q9 8 16 9Q9 10 8 18Q7 10 0 9Q7 8 8 0"/></Svg>;
}

export default function Plans(){
  const {uiLocale}=useApp();
  const s=uiLocale==="en"?latin:devanagari;
  const {tier:accountTier}=useAuth();
  const router=useRouter();
  const focused=useIsFocused();
  const insets=useSafeAreaInsets();
  const {width,height,fontScale}=useWindowDimensions();
  const reduced=useReducedMotion();
  const scroll=useRef<ScrollView>(null);
  const [index,select]=useState(2);
  const [usd,setUsd]=useState(false);
  const [compare,setCompare]=useState(false);
  const tier=tiers[index];
  const accent=highlights[tier];
  const current=tiers.indexOf(accountTier);
  const copy=planCopy(uiLocale);
  const tr=accountCopy(uiLocale);
  const price=(i:number)=>usd?(i===2?"US$4":"$0"):(i===2?"₹99":"₹0");
  const compact=height-insets.top-insets.bottom<735;
  const narrow=width<365;
  const bodyWidth=Math.min(width-insets.left-insets.right,540);
  const artHeight=Math.max(compact?244:280,Math.min(bodyWidth*.77,350),Math.min(385,255*fontScale))+insets.top;
  const animated=reduced?undefined:FadeInDown.duration(260);
  const switchView=useCallback((next:boolean)=>{
    scroll.current?.scrollTo({y:0,animated:false});
    setCompare(next);
  },[]);
  const pick=(i:number)=>{select(i);switchView(false);};
  const back=()=>{
    if(compare) switchView(false);
    else if(router.canGoBack()) router.back();
    else router.replace("/settings");
  };
  useEffect(()=>{
    if(!compare || !focused) return;
    const sub=BackHandler.addEventListener("hardwareBackPress",()=>{switchView(false);return true;});
    return ()=>sub.remove();
  },[compare,focused,switchView]);
  const nav=<View style={[s.nav,{paddingTop:insets.top+4}]}>
    <Pressable accessibilityRole="button" accessibilityLabel={tr("back")} onPress={back}
      style={({pressed})=>[s.back,pressed&&s.press]}><Glyph name="previous" ink={c.textPrimary}/></Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={copy.current+" "+copy.names[current]+", "+tr("account")}
      onPress={()=>router.push("/account")} style={({pressed})=>[s.identity,pressed&&s.press]}>
      <Text style={s.current}>{copy.current} · <Text style={s.currentName}>{copy.names[current]}</Text></Text>
    </Pressable>
    <View style={s.currency}>
      {["₹ INR","$ USD"].map((unit,i)=>{
        const on=Number(usd)===i;
        return <Pressable key={unit} accessibilityRole="radio" accessibilityState={{selected:on,checked:on}}
          accessibilityLabel={copy.region[i]+", "+unit} onPress={()=>setUsd(i===1)}
          style={({pressed})=>[s.currencyHit,pressed&&s.press]}>
          <View style={[s.unit,on&&s.onUnit]}><Text style={[s.currencyText,on&&{color:c.bg}]}>{unit}</Text></View>
        </Pressable>;
      })}
    </View>
  </View>;
  const figures=index===0?["10","∞","∞"]:index===1?["30","2","2"]:["200","30","20"];
  return <View style={[s.screen,{paddingLeft:insets.left,paddingRight:insets.right}]}>
    {focused && <StatusBar style="light" backgroundColor={c.bg}/>}
    <ScrollView ref={scroll} showsVerticalScrollIndicator={false} contentContainerStyle={{flexGrow:1}}>
      <View style={[s.content,{maxWidth:540}]}>
        {!compare?<View style={{minHeight:artHeight,overflow:"hidden",backgroundColor:c.bg}}>
          <PlanLandscape tier={tier} width={bodyWidth} height={artHeight} topInset={insets.top}/>
          {nav}
          <Animated.View key={tier} entering={animated} style={[s.hero,{marginTop:Math.max(7,(artHeight-insets.top)*.28-64),paddingBottom:artHeight*.34}]}>
            <View style={s.eyebrow}>
              <Star ink={accent}/>
              <Text style={[s.heroTag,{color:accent},uiLocale!=="en"&&{fontSize:13,letterSpacing:0}]}>{[copy.today,copy.account,copy.soon][index]}</Text>
            </View>
            <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit
              style={[s.name,{fontSize:Math.min(bodyWidth*.118,55)},index===2&&latin.name]}>{copy.names[index]}</Text>
            <View style={s.priceRow} accessibilityLiveRegion="polite">
              <Text style={[s.price,{color:accent,fontSize:narrow?30:34}]}>{price(index)}</Text>
              {index===2&&<Text style={s.period}>{copy.perMonth}</Text>}
            </View>
          </Animated.View>
        </View>:<>{nav}<Text accessibilityRole="header" style={s.compareTitle}>{tr("plans")}</Text></>}
        {!compare?<View style={[s.details,{paddingHorizontal:narrow?16:22}]}>
          <View style={s.tabs}>
            {copy.names.map((name,i)=><Pressable key={i} accessibilityRole="tab" accessibilityState={{selected:i===index}}
              onPress={()=>pick(i)} style={({pressed})=>[s.tab,i===2&&{flex:1.25},i===index&&{backgroundColor:accent},pressed&&s.press]}>
              {i===2 && bodyWidth>348 && fontScale<1.15 && <Star ink={i===index?c.bg:highlights.premium}/>}
              <Text style={[s.tabName,{fontSize:narrow?14:15},i===index&&{color:c.bg}]}>{name}</Text>
            </Pressable>)}
          </View>
          <Animated.View key={tier} entering={animated} style={{flexGrow:1,justifyContent:"center"}}>
            <View style={[s.subhead,{marginTop:compact?16:23}]}>
              <Text style={[s.smallTitle,uiLocale!=="en"&&{letterSpacing:0,fontSize:13}]}>{index===0?copy.guest:copy.monthly}</Text>
              <View style={s.hairline}/>
            </View>
            <View style={[s.numbers,{paddingBottom:compact?16:21}]}>
              {figures.map((amount,i)=>{
                const label=(index===0?copy.guestStats:copy.stats)[i];
                return <View key={i} style={[s.stat,i>0&&s.separator]} accessible
                  accessibilityLabel={(amount==="∞"?copy.unlimited:amount)+" "+label}>
                  <Text style={[s.amount,{color:accent,fontSize:compact?30:35}]}>{amount}</Text>
                  <Text style={s.metric}>{label}</Text>
                </View>;
              })}
            </View>
            <View style={{gap:compact?10:15,marginTop:compact?16:21}}>
              {copy.features[tier].map((text,i)=><View key={i} style={s.feature}>
                <Icon name={symbols[tier][i]} ink={inks[i]}/>
                <Text style={[s.featureText,{fontSize:narrow?14:15}]}>{text}</Text>
              </View>)}
            </View>
          </Animated.View>
        </View>:<Animated.View entering={animated} style={{paddingHorizontal:narrow?12:20}}>
          <View style={s.tableHead}>
            <Text style={[s.rowLabel,s.month]}>{copy.monthly}</Text>
            {copy.names.map((name,i)=><Pressable key={i} onPress={()=>pick(i)} accessibilityRole="button"
              style={({pressed})=>[s.cell,s.cellHead,i===2&&s.premiumHead,pressed&&s.press]}>
              <Text style={[s.headName,{fontSize:narrow?12:13,color:highlights[tiers[i]]}]}>{name}</Text>
              <Text style={s.tablePrice}>{price(i)}</Text>
            </Pressable>)}
          </View>
          {copy.table.map(([label,...values],i)=><View key={i} style={s.tableRow} accessible
            accessibilityLabel={[label,...values.map((v,j)=>copy.names[j]+" "+(v==="✓"?copy.included:v==="—"?copy.excluded:v))].join(", ")}>
            <Text style={s.rowLabel}>{label}</Text>
            {values.map((v,j)=><View key={j} style={[s.cell,j===2&&s.premiumCell,i===copy.table.length-1&&{borderBottomLeftRadius:16,borderBottomRightRadius:16}]}>
              <Text style={[s.value,{color:v==="—"?c.textMuted:j===2?highlights.premium:c.textPrimary,fontSize:v==="✓"?17:narrow?12:13}]}>{v}</Text>
            </View>)}
          </View>)}
          <Text style={[s.smallTitle,{marginTop:22}]}>{copy.shared}</Text>
          <Text style={s.shared}>{copy.core}. {copy.mic}.</Text>
        </Animated.View>}
        <View style={[s.footer,{paddingBottom:Math.max(insets.bottom+8,16),paddingTop:compact?18:26}]}>
          <Pressable accessibilityRole="button" onPress={()=>switchView(!compare)}
            style={({pressed})=>[s.action,pressed&&s.press]}>
            {compare?<Glyph name="previous" ink={c.bg} size={21}/>:<Icon name="compare" ink={c.bg} size={21}/>}
            <Text style={s.actionText}>{compare?copy.explore:copy.compare}</Text>
          </Pressable>
          <Text style={s.notice}>{copy.notice}</Text>
        </View>
      </View>
    </ScrollView>
  </View>;
}

function planStyles(indic:boolean){
  const regular=indic?"NotoSansDevanagari_400Regular":"DMSans_400Regular";
  const medium=indic?"NotoSansDevanagari_500Medium":"DMSans_500Medium";
  const display=indic?regular:"DMSans_300Light";
  return StyleSheet.create({
  screen:{flex:1,backgroundColor:c.bg},
  content:{width:"100%",alignSelf:"center",flexGrow:1},
  nav:{flexDirection:"row",alignItems:"center",paddingLeft:6,paddingRight:18,minHeight:52},
  back:{width:44,minHeight:48,justifyContent:"center",alignItems:"center"},
  identity:{flex:1,minHeight:48,justifyContent:"center",paddingRight:6},
  current:{color:c.textSecondary,fontSize:13,fontFamily:regular},
  currentName:{color:c.textPrimary,fontFamily:medium},
  currency:{flexDirection:"row",alignItems:"center",borderRadius:25,backgroundColor:"#FFFFFF10",paddingHorizontal:3,borderWidth:1,borderColor:c.border,height:38},
  currencyHit:{minHeight:48,minWidth:49,alignItems:"center",justifyContent:"center"},
  unit:{paddingHorizontal:9,minHeight:30,justifyContent:"center",borderRadius:19},
  onUnit:{backgroundColor:c.textPrimary},
  currencyText:{fontSize:12,fontFamily:"DMSans_500Medium",color:c.textSecondary},
  hero:{paddingLeft:"6.5%",width:"62%",alignItems:"flex-start"},
  eyebrow:{flexDirection:"row",gap:6,alignItems:"center"},
  heroTag:{fontSize:11,letterSpacing:1.35,textTransform:"uppercase",fontFamily:medium,flexShrink:1},
  name:{color:c.textPrimary,letterSpacing:indic?0:-1.6,fontFamily:display,marginTop:3,includeFontPadding:false},
  priceRow:{flexDirection:"row",alignItems:"baseline",gap:6,flexWrap:"wrap"},
  price:{fontFamily:"DMSans_400Regular",letterSpacing:-.8,includeFontPadding:false},
  period:{fontSize:15,color:c.textPrimary,fontFamily:regular},
  details:{marginTop:-19,flexGrow:1},
  tabs:{flexDirection:"row",padding:4,borderRadius:30,backgroundColor:"#2C2846",borderColor:c.borderStrong,borderWidth:1},
  tab:{flex:1,flexDirection:"row",justifyContent:"center",alignItems:"center",gap:5,minHeight:44,borderRadius:25,paddingHorizontal:3},
  tabName:{fontFamily:medium,textAlign:"center",flexShrink:1,color:c.textSecondary},
  subhead:{flexDirection:"row",gap:12,alignItems:"center"},
  smallTitle:{fontFamily:medium,textTransform:"uppercase",fontSize:indic?13:11,letterSpacing:indic?0:1.4,color:c.textSecondary},
  hairline:{height:1,backgroundColor:c.border,flex:1},
  numbers:{flexDirection:"row",borderBottomWidth:1,borderColor:c.border,marginTop:13,alignItems:"stretch"},
  stat:{flex:1,alignItems:"center",paddingHorizontal:5},
  amount:{fontFamily:"DMSans_400Regular",letterSpacing:-.8,fontVariant:["tabular-nums"],includeFontPadding:false},
  metric:{fontFamily:regular,color:c.textSecondary,fontSize:13,lineHeight:indic?20:17,textAlign:"center",marginTop:3,maxWidth:94},
  separator:{borderLeftWidth:1,borderColor:c.borderStrong},
  feature:{flexDirection:"row",alignItems:"center",gap:14,paddingLeft:4},
  featureText:{flex:1,color:c.textPrimary,lineHeight:indic?23:21,fontFamily:regular},
  footer:{paddingHorizontal:22,gap:11,alignItems:"center"},
  action:{backgroundColor:c.accent,alignSelf:"stretch",flexDirection:"row",alignItems:"center",justifyContent:"center",minHeight:54,borderRadius:30,gap:10,paddingHorizontal:14,paddingVertical:10},
  actionText:{color:c.bg,fontSize:16,textAlign:"center",fontFamily:medium,flexShrink:1},
  notice:{fontFamily:regular,color:c.textMuted,textAlign:"center",fontSize:12,lineHeight:indic?19:17},
  compareTitle:{fontSize:32,fontFamily:display,letterSpacing:indic?0:-.9,color:c.textPrimary,paddingHorizontal:20,paddingVertical:14},
  tableHead:{flexDirection:"row",alignItems:"center"},
  tableRow:{flexDirection:"row",alignItems:"stretch",borderTopWidth:StyleSheet.hairlineWidth,borderColor:c.border},
  rowLabel:{fontFamily:regular,flex:1.88,alignSelf:"center",color:c.textSecondary,paddingRight:5,fontSize:13,lineHeight:indic?20:18,paddingVertical:9},
  month:{fontFamily:medium,color:c.textPrimary},
  cell:{flex:1,alignItems:"center",justifyContent:"center",minHeight:39,paddingVertical:5},
  cellHead:{minHeight:70,gap:5},
  premiumCell:{backgroundColor:"#FFDB9810"},
  premiumHead:{backgroundColor:"#FFDB981B",borderTopLeftRadius:16,borderTopRightRadius:16},
  headName:{fontFamily:medium,textAlign:"center"},
  tablePrice:{color:c.textPrimary,fontSize:17,fontFamily:"DMSans_500Medium"},
  value:{fontFamily:medium,textAlign:"center"},
  shared:{fontFamily:regular,color:c.textSecondary,fontSize:14,lineHeight:21,marginTop:7},
  press:{opacity:.76,transform:[{scale:.98}]},
  });
}
const latin=planStyles(false);
const devanagari=planStyles(true);
