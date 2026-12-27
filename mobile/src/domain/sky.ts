import {getPosition, getMoonPosition, getMoonIllumination} from "suncalc";

export const skyCities: Record<string, [number, number]> = {
  Mumbai:[19.08,72.88], Pune:[18.52,73.86], Nagpur:[21.15,79.09],
  Delhi:[28.61,77.21], Bengaluru:[12.97,77.59], Hyderabad:[17.39,78.49],
  Chennai:[13.08,80.27], Kolkata:[22.57,88.36],
};

export function skyCoordinates(setting: string | undefined, date: Date): [number,number] {
  if (setting && Object.prototype.hasOwnProperty.call(skyCities,setting)) return skyCities[setting];
  if (setting && /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(setting)) {
    const [lat,lon] = setting.split(",").map(Number);
    if (Math.abs(lat)<=90 && Math.abs(lon)<=180) return [lat,lon];
  }
  // An offset is not a location. Estimate only until a city or one-time fix is chosen.
  const offset = -date.getTimezoneOffset();
  if (offset === 330) return [21, 79];
  return [0, ((offset/4 + 540) % 360) - 180];
}

const clamp = (x:number) => Math.max(0, Math.min(1,x));
const deg = 180/Math.PI;
const twilight = -3;

// An offline colour schedule for the floating cards. The first pair is the
// starting instant and its colour, followed by transitions and an expiry.
export function paperTimes(now: Date, location?: string): number[] {
  const [lat,lon]=skyCoordinates(location,now);
  const start=now.getTime(), day=86400000, end=start+day*14;
  // Use the same altitude calculation as skyAt, including when the app
  // opens a few seconds before a colour change.
  const nightAt=(ms:number)=>getPosition(new Date(ms),lat,lon).altitude*deg < twilight;
  let night=nightAt(start);
  const times=[start,Number(night)];
  const hour=3600000;
  for(let sample=start+hour;sample<=end;sample+=hour) {
    const next=nightAt(sample);
    if(next===night) continue;
    let left=sample-hour, right=sample;
    while(right-left>1000) {
      const middle=Math.floor((left+right)/2);
      if(nightAt(middle)===night) left=middle;
      else right=middle;
    }
    times.push(right);
    night=next;
  }
  return [...times,end];
}

// Project the eastern sky to the left and the western sky to the right.
// SunCalc azimuth starts at south and increases toward the west.
function project(body:{altitude:number;azimuth:number}, horizon:number) {
  const elevation = body.altitude*deg;
  return {
    elevation,
    x: 0.5 + 0.32*Math.sin(body.azimuth)*Math.cos(body.altitude),
    y: 0.49 - 0.29*Math.sin(Math.max(0, body.altitude)),
    visibility: clamp((elevation-horizon)/1.5),
  };
}

// Backdrop, horizon and four successive mountain ridges.
const stops = [
  [-12, ["#211D44","#846093","#955F86","#785381","#503E70","#302655"]],
  [-5,  ["#514273","#F18C85","#D46E6A","#AA4259","#753653","#412855"]],
  [0,   ["#FFC399","#FFA766","#FF873D","#E8482E","#A32D36","#42244B"]],
  [12,  ["#FFE7B7","#FFE7B7","#FFA14A","#EF572C","#A83031","#3C2850"]],
  [36,  ["#AEE0F6","#FFF0C5","#F5AC66","#DB6749","#913F50","#42325E"]],
  [90,  ["#89D5FC","#FFF2CE","#F1B36F","#DC7353","#94495C","#443562"]],
] as const;

function mix(a:string,b:string,t:number) {
  return "#" + [1,3,5].map(i => {
    const start = parseInt(a.slice(i,i+2),16);
    const end = parseInt(b.slice(i,i+2),16);
    return Math.round(start+(end-start)*t).toString(16).padStart(2,"0");
  }).join("");
}

export function skyAt(date: Date, location?: string) {
  const [lat,lon] = skyCoordinates(location,date);
  const sun = project(getPosition(date,lat,lon),-0.833);
  const lunar = getMoonPosition(date,lat,lon);
  const light = getMoonIllumination(date);
  const moon = {
    ...project(lunar,0),
    fraction:light.fraction,
    phase:light.phase,
    rotation: -(light.angle-lunar.parallacticAngle)*deg-90,
  };
  const index = Math.max(1,stops.findIndex(([h]) => h >= sun.elevation));
  const [lo,a] = stops[index-1], [hi,b] = stops[index];
  const t = clamp((sun.elevation-lo)/(hi-lo));
  const colors = a.map((c,i)=>mix(c,b[i],t));
  const night = sun.elevation < twilight;
  return {sun, moon, colors, night, stars:clamp((-sun.elevation-2)/8),
    ink:night ? "#FFF3D8" : "#15233E"};
}

export type Sky = ReturnType<typeof skyAt>;

// Right-hand illuminated limb plus a terminator with the measured illuminated area.
// Two quadratic Beziers would approximate the ellipse. Use a true elliptical arc.
export function moonPath(fraction:number) {
  const rx = 50 * (1-2*clamp(fraction));
  const edge = Math.abs(rx)<0.001 ? "L50 0" :
    "A"+Math.abs(rx)+" 50 0 0 "+(rx<0?1:0)+" 50 0";
  return "M50 0 A50 50 0 0 1 50 100 "+edge+"Z";
}
