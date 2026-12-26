import React, {createContext, useContext, useMemo} from "react";
import {useApp} from "../context/AppContext";
import {skyAt, type Sky} from "../domain/sky";

const SkyContext = createContext<Sky | null>(null);

// One ephemeris calculation per clock tick for the banner, lists and sheets.
export function SkyProvider({children}:React.PropsWithChildren) {
  const {clockTick,settings}=useApp();
  const sky=useMemo(()=>skyAt(new Date(clockTick),settings.skyLocation),
    [clockTick,settings.skyLocation]);
  return <SkyContext.Provider value={sky}>{children}</SkyContext.Provider>;
}

export function useSky() {
  const sky=useContext(SkyContext);
  if (!sky) throw new Error("SkyProvider is missing");
  return sky;
}
