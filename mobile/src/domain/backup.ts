import {z} from "zod";
import type {AppSettings,Task} from "../types";

// Only these fields can leave the device or be applied from a remote snapshot.
const date = z.string().max(48).refine(v => Number.isFinite(Date.parse(v)));
const mode = z.enum(["smart","gentle","standard","important","voice","silent"]);
const language = z.enum(["auto","en","hi","mr"]);
const record = z.object({
  id:z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  title:z.string().min(1).max(120), status:z.enum(["pending","in_progress","completed"]),
  due:date.nullable(), priority:z.enum(["low","normal","high"]),
  category:z.enum(["personal","work","errands","calls","health","bills"]),
  recurrence:z.enum(["none","daily","weekdays","weekly","monthly"]),
  notes:z.string().max(24000).nullable(), alertMode:mode.nullish(),
  reminderMinutesBefore:z.number().int().min(0).max(10080).nullish(),
  createdAt:date, updatedAt:date, completedAt:date.nullable(),
});
const preferences = z.object({
  language:z.enum(["mixed","en-IN","hi-IN","mr-IN"]),uiLanguage:language,
  reminderLeadMinutes:z.number().int().min(0).max(1440),
  alertMode:mode.optional(),alertTone:z.enum(["sunrise","breeze","orbit"]).optional(),
  progressiveAlerts:z.boolean().optional(),announcementLanguage:language.optional(),
});
const schema = z.object({version:z.literal(1), tasks:z.array(record), preferences});
export type Backup = z.infer<typeof schema>;
export type SavedTask = Backup["tasks"][number];

export function snapshot(tasks:Task[], settings:AppSettings):Backup {
  const value=schema.parse({version:1,tasks,preferences:settings});
  value.tasks.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  return value;
}
export function encodeBackup(value:Backup) {
  const text=JSON.stringify(value);
  if (encodeURIComponent(text).replace(/%[0-9a-f]{2}/gi,".").length > 900*1024) throw new Error("size");
  return text;
}
export function decodeBackup(text:string):Backup {
  const value=schema.parse(JSON.parse(text));
  if (new Set(value.tasks.map(t=>t.id)).size!==value.tasks.length) throw new Error("invalid");
  return value;
}

const index = (value?:Backup) => new Map(value?.tasks.map(task=>[task.id,task]));
const same = (a:unknown,b:unknown) => JSON.stringify(a)===JSON.stringify(b);

// A missing task counts as a deletion only if it existed at the last successful
// backup on this phone. Concurrent edits survive a delete. Newer edits win ties.
export function mergeBackups(base:Backup|undefined, local:Backup, remote:Backup):Backup {
  const a=index(base), b=index(local), c=index(remote);
  const tasks:SavedTask[]=[];
  for (const id of Array.from(new Set([...b.keys(),...c.keys()])).sort()) {
    const old=a.get(id), here=b.get(id), there=c.get(id);
    const winner = same(here,old) ? there : same(there,old) ? here :
      !here ? there : !there ? here : Date.parse(here.updatedAt)>=Date.parse(there.updatedAt) ? here : there;
    if (winner) tasks.push(winner);
  }
  const useRemote = !base || same(local.preferences,base.preferences);
  return {version:1,tasks,preferences:useRemote?remote.preferences:local.preferences};
}
