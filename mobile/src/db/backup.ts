import type {SQLiteDatabase} from "expo-sqlite";
import {getDatabase} from "./database";
import {listAllTasks,loadSettings,restoreTaskSnapshot} from "./taskRepository";
import {snapshot,mergeBackups,decodeBackup,encodeBackup,type Backup} from "../domain/backup";
import {currentOwner,deleteRemote,readRemote,writeRemote} from "../services/cloud";
import type {Task} from "../types";
import {planFeatures,type Tier} from "../domain/plans";

interface State {enabled:number; snapshot:string|null; synced_at:string|null}
export async function backupState(uid:string) {
  const db=await getDatabase();
  return db.getFirstAsync<State>("SELECT * FROM backup_state WHERE uid=?",uid);
}
async function owner(db:SQLiteDatabase) {
  return (await db.getFirstAsync<{value:string}>("SELECT value FROM settings WHERE key='taskOwner'"))?.value ?? "";
}

// Keep the active tasks table compatible with the separate Android overlay process.
// Sign-out parks private rows locally. Only unowned guest rows migrate on sign-in.
export async function switchOwner(uid:string, deleted=false) {
  const db=await getDatabase();
  if (await owner(db)===uid) return false;
  await db.withExclusiveTransactionAsync(async tx=>{
    const previous=await owner(tx);
    if (previous===uid) return;
    if (previous) {
      if (deleted) {
        await tx.runAsync("DELETE FROM settings WHERE key=?","emptyByDelete:"+previous);
        await tx.runAsync("DELETE FROM backup_state WHERE uid=?",previous);
        await tx.runAsync("DELETE FROM parked_tasks WHERE uid=?",previous);
      } else {
        for (const task of await listAllTasks(tx)) {
          await tx.runAsync("INSERT OR REPLACE INTO parked_tasks VALUES (?,?,?)",previous,task.id,
            JSON.stringify({...task,notificationId:null}));
        }
        await tx.runAsync("DELETE FROM tasks");
      }
    }
    await tx.runAsync("INSERT OR REPLACE INTO settings(key,value) VALUES ('taskOwner',?)",uid);
    if (uid) {
      for (const row of await tx.getAllAsync<{task:string}>("SELECT task FROM parked_tasks WHERE uid=?",uid)) {
        await restoreTaskSnapshot(JSON.parse(row.task) as Task,tx);
      }
      await tx.runAsync("DELETE FROM parked_tasks WHERE uid=?",uid);
    }
  });
  return true;
}

export type BackupAction="enable"|"check"|"now"|"pause"|"remove";
let queue=Promise.resolve();
export function serial<T>(work:()=>Promise<T>) {
  const next=queue.then(work);
  queue=next.then(()=>{},()=>{});
  return next;
}

function checkedCopy(text:string,source:"localData"|"remoteData") {
  try { return decodeBackup(text); } catch { throw new Error(source); }
}

// Firestore always returns UTC. Hermes versions differ on timestamps with
// microsecond/nanosecond fractions. Preserve the exact revision for writes,
// and only shorten the timestamp used for display on this phone.
function displayTime(time:string) {
  return time.replace(/(\.\d{3})\d+Z$/,"$1Z");
}

// Create the per-account default once, even offline. Reopening the app,
// changing plans or reconnecting must never undo an explicit pause/removal.
export async function openBackup(uid:string,tier:Tier,offline:boolean) {
  if(!planFeatures[tier].automaticBackup) return;
  const db=await getDatabase();
  if(!uid || currentOwner()!==uid || await owner(db)!==uid) throw new Error("session");
  await db.runAsync("INSERT OR IGNORE INTO backup_state(uid,enabled) VALUES (?,1)",uid);
  const state=await backupState(uid);
  if(offline || !state?.enabled || state.snapshot) return;
  // The provider starts its upload checks after recovery finishes.
  return restoreMissing(uid,true);
}

// Manual recovery can also run while paused. It never turns uploads back on.
export async function restoreMissing(uid:string, firstSignIn=false) {
  const db=await getDatabase();
  if(!uid || currentOwner()!==uid || await owner(db)!==uid) throw new Error("session");
  const state=await backupState(uid);
  if(firstSignIn && (!state?.enabled || state.snapshot)) return;
  const remote=await readRemote(uid);
  if(!remote) return null;
  const saved=checkedCopy(remote.text,"remoteData");
  let added=0;
  await db.withExclusiveTransactionAsync(async tx=>{
    if(currentOwner()!==uid || await owner(tx)!==uid) throw new Error("session");
    const local=new Set((await listAllTasks(tx)).map(task=>task.id));
    for(const task of saved.tasks) {
      if(local.has(task.id)) continue;
      await restoreTaskSnapshot({...task,needsReview:false,rawTranscript:null,notificationId:null},tx);
      added++;
    }
    // Only a fresh install inherits preferences. Never reset an existing
    // phone's settings or replace its merge baseline during manual recovery.
    if(firstSignIn) {
      for(const [key,value] of Object.entries(saved.preferences)) {
        if(value!==undefined) await tx.runAsync("INSERT OR IGNORE INTO settings VALUES (?,?)",key,String(value));
      }
      await recordBackup(tx,uid,remote.text,remote.time);
    }
    if(currentOwner()!==uid) throw new Error("session");
  });
  await verifyTasks(db,uid,saved);
  return {added,total:saved.tasks.length};
}

async function verifyTasks(db:SQLiteDatabase,uid:string,copy:Backup) {
  if(currentOwner()!==uid || await owner(db)!==uid) throw new Error("session");
  const ids=new Set((await db.getAllAsync<{id:string}>("SELECT id FROM tasks")).map(row=>row.id));
  if(copy.tasks.some(task=>!ids.has(task.id))) throw new Error("changed");
}

async function recordBackup(db:SQLiteDatabase,uid:string,text:string,time:string) {
  if(currentOwner()!==uid) throw new Error("session");
  const result=await db.runAsync(
    `UPDATE backup_state SET snapshot=?, synced_at=?
     WHERE uid=? AND enabled=1 AND uid=(SELECT value FROM settings WHERE key='taskOwner')`,
    text,displayTime(time),uid);
  if(result.changes!==1) throw new Error("session");
}

export async function backup(uid:string, action:BackupAction):Promise<boolean> {
  for(let attempt=0;;attempt++){
    try { return await runBackup(uid,action); }
    catch(error) {
      const reason=error instanceof Error?error.message:"";
      // Re-read both sides after contention. Never replay destructive actions.
      if(attempt===0 && action!=="remove" && action!=="pause" &&
        (reason==="conflict" || /SQLITE_BUSY|database is locked/i.test(reason))) {
        await new Promise(resolve=>setTimeout(resolve,300));
        continue;
      }
      throw error;
    }
  }
}

async function runBackup(uid:string, action:BackupAction) {
  const db=await getDatabase();
  if(!uid || currentOwner()!==uid || await owner(db)!==uid) throw new Error("session");
  if(action==="remove" || action==="pause") {
    if(action==="remove") {
      await deleteRemote(uid);
      await db.runAsync("INSERT OR REPLACE INTO backup_state(uid,enabled) VALUES (?,0)",uid);
    } else await db.runAsync(
      "INSERT INTO backup_state(uid,enabled) VALUES (?,0) ON CONFLICT(uid) DO UPDATE SET enabled=0",uid);
    return false;
  }
  if(action==="enable") await db.runAsync(
    "INSERT INTO backup_state(uid,enabled) VALUES (?,1) ON CONFLICT(uid) DO UPDATE SET enabled=1",uid);
  const state=await backupState(uid);
  if(!state?.enabled) return false;
  const rows=await listAllTasks();
  const settings=await loadSettings();
  let here:Backup;
  try { here=snapshot(rows,settings); } catch { throw new Error("localData"); }
  const localText=encodeBackup(here);
  if(action==="check" && state.synced_at && localText===state.snapshot) return false;
  const remote=await readRemote(uid);
  if(!remote && state.snapshot && action!=="enable") {
    await db.runAsync("UPDATE backup_state SET enabled=0 WHERE uid=?",uid);
    throw new Error("removed");
  }
  // An interrupted acknowledgement can leave no local timestamp even though
  // the cloud already has this exact snapshot. No task merge is needed then.
  let merged=here;
  const unexpectedEmpty=remote && !rows.length && state.snapshot &&
    checkedCopy(state.snapshot,"localData").tasks.length>0 &&
    !await db.getFirstAsync("SELECT 1 FROM settings WHERE key=?","emptyByDelete:"+uid);
  if(remote && remote.text!==localText && (unexpectedEmpty || remote.text!==state.snapshot)) {
    const base=state.snapshot && !unexpectedEmpty?checkedCopy(state.snapshot,"localData"):undefined;
    merged=mergeBackups(base,here,checkedCopy(remote.text,"remoteData"));
  }
  const text=merged===here?localText:encodeBackup(merged);
  const time=remote?.text===text ? remote.time : await writeRemote(uid,text,remote?.time);
  if(currentOwner()!==uid) throw new Error("session");
  if(text===localText) {
    // Ordinary uploads only change one row. Use the open WAL connection so
    // a concurrent overlay edit cannot block a read-to-write upgrade. Later
    // edits remain dirty against exactly the version the server accepted.
    try { await recordBackup(db,uid,text,time); }
    catch(error) {
      if(error instanceof Error && /session|SQLITE_BUSY|database is locked/i.test(error.message)) throw error;
      throw new Error("receipt");
    }
    if(action==="now" || action==="enable") await verifyTasks(db,uid,merged);
    return false;
  }
  // Don't overwrite edits made by the app or the overlay while the request was in flight.
  await db.withExclusiveTransactionAsync(async tx=>{
    if(await owner(tx)!==uid) throw new Error("session");
    const latest=await listAllTasks(tx);
    if(encodeBackup(snapshot(latest,settings))!==localText) throw new Error("changed");
    const old=new Map(latest.map(task=>[task.id,task]));
    const ids=new Set(merged.tasks.map(task=>task.id));
    for(const row of latest) if(!ids.has(row.id)) await tx.runAsync("DELETE FROM tasks WHERE id=?",row.id);
    for(const task of merged.tasks) {
      const previous=old.get(task.id);
      await restoreTaskSnapshot({...task,needsReview:false,rawTranscript:previous?.rawTranscript??null,
        notificationId:previous?.notificationId??null},tx);
    }
    for(const [key,value] of Object.entries(merged.preferences)) {
      if(value===undefined) continue;
      const current=await tx.getFirstAsync<{value:string}>("SELECT value FROM settings WHERE key=?",key);
      const initial=settings[key as keyof typeof settings];
      if(!current || current.value===String(initial)) {
        await tx.runAsync("INSERT OR REPLACE INTO settings VALUES (?,?)",key,String(value));
      }
    }
    await recordBackup(tx,uid,text,time);
  });
  await verifyTasks(db,uid,merged);
  return true;
}
