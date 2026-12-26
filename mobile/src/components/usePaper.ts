import {COLORS,NIGHT} from "../constants/theme";
import {useSky} from "./SkyProvider";

export function usePaper() {
  return useSky().night ? NIGHT : COLORS;
}

// Each palette has a single precomputed sheet, shared by every row.
export function paperStyles<T>(make:(ink:typeof COLORS)=>T) {
  const light=make(COLORS), dark=make(NIGHT);
  return function useStyles() {
    const ink=usePaper();
    return [ink,ink===NIGHT?dark:light] as const;
  };
}
