import type {Task} from "../types";
import {formatIsoWithOffset,getWallClockParts,makeWallClockDate} from "./dateParser";

export const features=["voice","text","follow","memory","image","brief","move"] as const;
export type Feature=typeof features[number];
export type Page="home"|"plan"|"basic"|"follow"|"memory"|"brief"|"import"|"move"|"privacy";
export type Access={
  role:"guest"|"free"|"trial"|"premium";
  testPremium?:boolean;eligible:boolean;now:number;end:number;reset:number;remaining:Record<Feature,number>;counts:Record<Feature,number>;
};
export type Check={id:string;due:string|null;times:number[];question:string};
export type Overview={summary:string;ids:string[];date:string;stamp:string};
export type Preferences={
  trackedTrial?:number;trackedExpiry?:number;trackedPremium?:boolean;
  checks:Check[];memory:boolean;facts:string[];morning:boolean;hour:number;
  cached?:Access;dismissed?:boolean;trialAlert:boolean;seen?:number;endingSeen?:number;brief?:Overview;lastEnd?:number;
};
export function planEvent(p:Preferences,status:Access){
  if(status.testPremium)return;
  if(status.role==="trial" && status.end && p.trackedTrial!==status.end){
    return {code:"trial_activated" as const,patch:{trackedTrial:status.end}};
  }
  if(status.role==="premium" && !p.trackedPremium){
    return {code:p.lastEnd?"trial_converted" as const:"premium_activated" as const,patch:{trackedPremium:true}};
  }
  if(status.role==="free" && !p.trackedPremium && status.end && status.end<=status.now && p.lastEnd===status.end && p.trackedExpiry!==status.end){
    return {code:"trial_expired" as const,patch:{trackedExpiry:status.end}};
  }
}
export function defaults():Preferences{
  return {checks:[],facts:[],memory:false,morning:false,hour:8,trialAlert:false};
}
export const day=86400000;
export function effective(a:Access|null,now:number){
  if(!a||a.role==="free"||a.role==="guest")return a;
  if(now>=a.end)return {...a,role:"free" as const,eligible:false,
    counts:{voice:0,text:0,follow:0,memory:0,image:0,brief:0,move:0},
    remaining:{voice:0,text:0,follow:0,memory:0,image:0,brief:0,move:0}};
  return a;
}
export type AlertItem={key:string;task?:string;due?:string;at:number;expires:number;tool:Page;channel:string;message:string};
function morning(now:number,d:number,hour:number){
  const date=new Date(now);date.setDate(date.getDate()+d);date.setHours(hour,0,0,0);return +date;
}
export function alerts(p:Preferences,a:Access|null,tasks:Task[],now:number,locale:"en"|"hi"|"mr"){
  const out:AlertItem[]=[];
  const tr=(en:string,hi:string,mr:string)=>({en,hi,mr})[locale];
  for(const item of p.checks){
    const task=tasks.find(t=>t.id===item.id&&t.status!=="completed"&&t.due===item.due);
    if(!task)continue;
    item.times.forEach(at=>{
      if(at>now)out.push({at,key:"follow-"+item.id+"-"+at,task:item.id,due:item.due||"",tool:"follow",
        channel:"Follow-ups",expires:at+7200000,message:tr("You have a follow-up to review.","एक फ़ॉलो-अप देखें।","एक फॉलो-अप तपासा.")});
    });
  }
  if(!a||!["trial","premium"].includes(a.role))return out;
  if(p.morning)for(let d=0;d<32;d++){
    const at=morning(now,d,p.hour);
    if(at>now&&at<a.end)out.push({key:"brief-"+at,tool:"brief",at,channel:"Morning overview",
      expires:Math.min(at+7200000,morning(now,d,12),a.end),message:tr("See what’s on your list today.","आज की सूची देखें।","आजची यादी पहा.")});
  }
  if(p.trialAlert&&a.role==="trial"&&p.endingSeen!==a.end){
    const scheduled=a.end-day,hour=new Date(scheduled).getHours();
    const at=hour>=21?morning(scheduled,1,8):hour<8?morning(scheduled,0,8):scheduled;
    if(at>now&&at<a.end-21600000&&!out.some(x=>Math.abs(x.at-at)<1800000)){
      const date=new Date(a.end).toLocaleString(locale+"-IN",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit"});
      out.push({key:"trial-"+a.end,at,expires:Math.min(at+21600000,a.end-21600000),tool:"plan",
        channel:"Trial reminder",message:tr("Trial ends "+date+". No charge.","ट्रायल "+date+" को खत्म होगा। कोई शुल्क नहीं।","ट्रायल "+date+" ला संपेल. शुल्क नाही.")});
    }
  }
  return out;
}
export function followTimes(first:number,count:number){
  return Array.from({length:count},(_,i)=>{
    const d=new Date(first);d.setDate(d.getDate()+i);
    if(d.getHours()<8)d.setHours(8,0,0,0);
    if(d.getHours()>=21){d.setDate(d.getDate()+1);d.setHours(8,0,0,0)}
    return +d;
  });
}
export function flexible(t:Task,now:number){
  return t.status!=="completed"&&t.due&&Date.parse(t.due)<now&&t.priority!=="high"&&t.recurrence==="none"&&t.category!=="bills"&&!/deadline|final date|last date|अंतिम|मुदत|आखिरी/i.test(t.title);
}
export function freeSlots(tasks:Task[],start:number,zone:string,days:number,until:number){
  const busy=tasks.filter(t=>t.due&&t.status!=="completed").map(t=>Date.parse(t.due!));
  const w=getWallClockParts(new Date(start),zone),slots:string[]=[];
  for(let d=0;d<days;d++)for(let hour=8;hour<until;hour++)for(const min of [0,30]){
    const date=makeWallClockDate(w.year,w.month,w.day+d,hour,min,zone);
    if(+date>=start+60000&&busy.every(t=>Math.abs(t-Number(date))>=1800000))slots.push(formatIsoWithOffset(date,zone));
  }
  return slots.slice(0,40);
}
export function matchesPreview(tasks:Task[],items:{id:string;version:string;time:string}[],now:number){
  const ids=new Set(items.map(i=>i.id));
  return items.length>0&&ids.size===items.length&&items.every((i,index)=>{
    const task=tasks.find(t=>t.id===i.id);
    return task&&task.updatedAt===i.version&&flexible(task,now)&&Date.parse(i.time)>now&&
      items.every((j,k)=>index===k||Math.abs(Date.parse(i.time)-Date.parse(j.time))>=1800000)&&
      !tasks.some(t=>t.due&&t.status!=="completed"&&!ids.has(t.id)&&Math.abs(Date.parse(t.due)-Date.parse(i.time))<1800000);
  });
}
