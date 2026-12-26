import {paperStyles} from "./usePaper";
import React, {useState} from "react";
import {PermissionsAndroid, Pressable, StyleSheet, Text, View} from "react-native";
import * as Location from "expo-location";

import {useApp} from "../context/AppContext";
import {skyCities} from "../domain/sky";

const strings={
  en:["Live sky","Choose a city or use a one-time approximate location. Only the rounded position is stored on this phone. This does not change reminder times.",
    "Time zone estimate","Use my location","Saved location","Locating…","Couldn’t get a location. Choose a city or try again."],
  mr:["आकाश","शहर निवडा किंवा एकदा अंदाजे स्थान वापरा. फक्त अंदाजे स्थान या फोनवर साठवले जाते. आठवणींची वेळ बदलत नाही.",
    "वेळेनुसार अंदाज","माझे स्थान वापरा","जतन केलेले स्थान","स्थान शोधत आहे…","स्थान मिळाले नाही. शहर निवडा किंवा पुन्हा प्रयत्न करा."],
  hi:["आसमान","शहर चुनें या एक बार अनुमानित स्थान लें। सिर्फ़ अनुमानित स्थान इस फ़ोन पर रहता है। रिमाइंडर का समय नहीं बदलेगा।",
    "समय के अनुसार","मेरा स्थान लें","सहेजा गया स्थान","स्थान ढूँढ रहे हैं…","स्थान नहीं मिला। शहर चुनें या फिर कोशिश करें।"],
};

export function SkySettings(){
  const [c, s] = useStyles();
  const {settings,updateSettings,uiLocale}=useApp();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const [title,description,estimate,locate,saved,waiting,failure]=strings[uiLocale];
  const current=settings.skyLocation??"";
  const fixed=current.includes(",");
  async function choose(city?:string){
    setBusy(true);
    setError(false);
    try{
      let value=city;
      if(value===undefined){
        const result=await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION);
        if(result!==PermissionsAndroid.RESULTS.GRANTED)throw new Error("Permission denied");
        if(!await Location.hasServicesEnabledAsync())throw new Error("No location provider");
        const {coords}=await Location.getCurrentPositionAsync({accuracy:Location.Accuracy.Low,mayShowUserSettingsDialog:false});
        value=coords.latitude.toFixed(1)+","+coords.longitude.toFixed(1);
      }
      await updateSettings({skyLocation:value});
    }catch{setError(true);}
    finally{setBusy(false);}
  }
  return <View style={s.block}>
    <Text style={s.title}>{uiLocale==="en"?"Follow the light":title}</Text>
    <Text style={s.description}>{description}</Text>
    <Pressable accessibilityRole="button" onPress={()=>choose()} disabled={busy}
      style={({pressed})=>[s.action,pressed&&{opacity:0.7}]}>
      <Text style={s.actionText}>{busy?waiting:fixed?"✓ "+saved+" · "+locate:locate}</Text>
    </Pressable>
    {error&&<Text accessibilityLiveRegion="polite" style={{color:c.warning}}>{failure}</Text>}
    <View style={s.wrap}>
      {["",...Object.keys(skyCities)].map(city=>
        <Pressable key={city} accessibilityRole="radio" accessibilityState={{checked:city===current}}
          disabled={busy} onPress={()=>choose(city)}
          style={[s.option,city===current&&{backgroundColor:c.accent}]}>
          <Text style={{color:city===current?c.onAccent:c.textPrimary,fontFamily: "ManropeSemi"}}>{city||estimate}</Text>
        </Pressable>)}
    </View>
  </View>;
}

const useStyles = paperStyles(c => StyleSheet.create({
  block:{backgroundColor:c.surface,padding:16,borderRadius:24,gap:12,marginBottom:14},
  title:{fontSize:25,fontFamily:"Caveat",color:c.accentText},
  description:{fontFamily: "Manrope", fontSize:14,lineHeight:21,color:c.textSecondary},
  action:{borderRadius:20,backgroundColor:c.successContainer,padding:13,minHeight:48,justifyContent:"center"},
  actionText:{color:c.success,fontSize:15,fontFamily: "ManropeSemi",textAlign:"center"},
  wrap:{flexDirection:"row",flexWrap:"wrap",gap:6},
  option:{justifyContent:"center",paddingHorizontal:12,minHeight:44,borderRadius:18,backgroundColor:c.surfaceElevated},
}));
