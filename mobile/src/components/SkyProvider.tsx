import React, {createContext, useContext, useEffect, useMemo} from "react";
import {BubbleOverlay} from "bubble-overlay";
import {useApp} from "../context/AppContext";
import {skyAt, paperTimes, type Sky} from "../domain/sky";

const SkyContext = createContext<Sky | null>(null);

// One ephemeris calculation per clock tick for the banner, lists and sheets.
export function SkyProvider({children}:React.PropsWithChildren) {
  const {clockTick,settings,ready}=useApp();
  const sky=useMemo(()=>skyAt(new Date(clockTick),settings.skyLocation),
    [clockTick,settings.skyLocation]);
  const date = new Date(clockTick).toDateString();
  useEffect(()=>{
    if (ready) void BubbleOverlay.setPaperTimes(paperTimes(new Date(),settings.skyLocation)).catch(()=>{});
  },[date,ready,settings.skyLocation]);
  return <SkyContext.Provider value={sky}>{children}</SkyContext.Provider>;
}

export function useSky() {
  const sky=useContext(SkyContext);
  if (!sky) throw new Error("SkyProvider is missing");
  return sky;
}
