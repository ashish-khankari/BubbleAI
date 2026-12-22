// Only run with the Auth and Firestore emulators. No live credentials or network calls.
const assert = require("node:assert/strict");
const {DatabaseSync} = require("node:sqlite");
const Module=require("node:module");
const auth=process.env.FIREBASE_AUTH_EMULATOR_HOST;
const firestore=process.env.FIRESTORE_EMULATOR_HOST;
assert.equal(auth,"127.0.0.1:19099");
assert.equal(firestore,"127.0.0.1:18080");
const project="demo-bubble";
process.env.GCLOUD_PROJECT=project;
require("tsx/cjs");
const db=new DatabaseSync(":memory:");
const handle={
  execAsync:async sql=>db.exec(sql),
  runAsync:async(sql,...params)=>db.prepare(sql).run(...params.flat()),
  getFirstAsync:async(sql,...params)=>db.prepare(sql).get(...params.flat()),
  getAllAsync:async(sql,...params)=>db.prepare(sql).all(...params.flat()),
  withExclusiveTransactionAsync:async work=>{
    db.exec("BEGIN IMMEDIATE");
    try {await work(handle); db.exec("COMMIT");} catch(error){db.exec("ROLLBACK"); throw error;}
  }
};
const prev=Module._load;
let user;
const native={project:()=>project,current:()=>user&&{uid:user.localId,anonymous:false},accessToken:async uid=>{
  assert.equal(uid,user.localId);return user.idToken;
}};
Module._load=function(name,...args){
  if(name==="expo-sqlite")return {openDatabaseAsync:async()=>handle};
  if(name==="expo/fetch")return {fetch:(...args)=>global.fetch(...args)};
  if(name==="expo-crypto")return require("node:crypto");
  if(name==="expo-modules-core")return {requireOptionalNativeModule:()=>native};
  return prev.call(this,name,...args);
};
const cloud=require("../../../src/services/cloud.ts");
const repo=require("../../../src/db/taskRepository.ts");
const store=require("../../../src/db/backup.ts");
const {usernameAddress}=require("../../../src/domain/auth.ts");
const admin=require("../../../../backend/node_modules/firebase-admin");
admin.initializeApp({projectId:project});
const {recover}=require("../../../../backend/dist/recovery.js");
const request=global.fetch;
let loseAcknowledgement=false;
let writes=0;
global.fetch=async(url,...args)=>{
  assert.ok(url.startsWith("https://firestore.googleapis.com/v1/projects/demo-bubble/"));
  const response=await request(url.replace("https://firestore.googleapis.com","http://"+firestore),...args);
  if(args[0]?.method==="POST"){
    writes++;
    if(loseAcknowledgement && response.ok) {
      loseAcknowledgement=false;
      throw new Error("connection dropped after commit");
    }
  }
  return response;
};
async function account(action,email,password){
  const r=await request("http://"+auth+"/identitytoolkit.googleapis.com/v1/accounts:"+action+"?key=demo",{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password,returnSecureToken:true})
  });
  return r.json();
}

async function test(){
  const alias=usernameAddress("पुणे_2026");
  const first=await account("signUp",alias,"One-Test-Password");
  const second=await account("signUp","another@example.com","Two-Test-Password");
  const guest=await account("signUp");
  const uid=first.localId;
  assert.ok(uid && second.localId && guest.localId);
  await repo.createTask({title:"आईला फोन कर",notes:"notes",due:null,rawTranscript:"excluded",notificationId:"local-only"});
  user=first;
  await store.switchOwner(uid);
  assert.equal(await store.openBackup(uid,"guest",false),undefined);
  assert.equal(await store.backupState(uid),undefined);
  assert.equal(await store.openBackup(uid,"free",true),undefined);
  assert.equal((await store.backupState(uid)).enabled,1);
  assert.equal(await store.openBackup(uid,"free",false),null);
  assert.equal(writes,0);
  const exclusive=handle.withExclusiveTransactionAsync;
  handle.withExclusiveTransactionAsync=async()=>{throw new Error("Unexpected second connection for upload")};
  loseAcknowledgement=true;
  await store.backup(uid,"check");
  const initial=await cloud.readRemote(uid);
  assert.ok((await store.backupState(uid)).synced_at);
  assert.equal(writes,1);
  db.exec("UPDATE backup_state SET synced_at=NULL, snapshot=NULL");
  await store.backup(uid,"now");
  assert.equal(writes,1);
  assert.equal((await store.backupState(uid)).snapshot,initial.text);
  assert.ok(Date.parse((await store.backupState(uid)).synced_at));
  const run=handle.runAsync;
  let locked=true;
  handle.runAsync=async(sql,...values)=>{
    if(locked && sql.includes("SET snapshot=")){
      locked=false;
      throw Error("SQLITE_BUSY: database is locked");
    }
    return run(sql,...values);
  };
  await store.backup(uid,"now");
  assert.equal(locked,false);
  assert.equal(writes,1);
  handle.runAsync=run;
  handle.withExclusiveTransactionAsync=exclusive;
  console.log("PASS missing commit acknowledgement, missing timestamp, manual check and SQLite contention");
  assert.ok(initial.text.includes("आईला फोन कर"));
  assert.ok(!initial.text.includes("excluded")&&!initial.text.includes("local-only"));
  assert.equal(await store.backup(uid,"check"),false);
  const url=cloud.backupUrl(uid);
  for(const token of [null,guest.idToken,second.idToken]){
    const headers=token?{Authorization:"Bearer "+token}:{};
    for(const method of ["GET","DELETE"]){
      const res=await fetch(url,{method,headers});
      assert.equal(res.status,403);
    }
  }
  const anon=await fetch(cloud.backupUrl(guest.localId),{headers:{Authorization:"Bearer "+guest.idToken}});
  assert.equal(anon.status,403);
  const old=(await repo.listAllTasks())[0];
  await repo.updateTask(old.id,{title:"Changed"});
  await store.backup(uid,"check");
  await assert.rejects(()=>cloud.writeRemote(uid,initial.text,initial.time));
  user=second;
  await store.switchOwner(second.localId);
  assert.equal((await repo.listAllTasks()).length,0);
  await repo.createTask({title:"Other account",due:null});
  user=first;
  await store.switchOwner(uid);
  assert.deepEqual((await repo.listAllTasks()).map(t=>t.title),["Changed"]);
  await repo.wipeAllLocalData();
  await store.switchOwner(uid);
  const beforeRestore=writes;
  assert.deepEqual(await store.openBackup(uid,"free",false),{added:1,total:1});
  assert.equal((await store.backupState(uid)).enabled,1);
  assert.equal((await repo.listAllTasks())[0].title,"Changed");
  assert.equal(await store.openBackup(uid,"premium",false),undefined);
  assert.deepEqual(await store.restoreMissing(uid),{added:0,total:1});
  assert.equal(writes,beforeRestore);
  await store.backup(uid,"check");
  const restored=(await repo.listAllTasks())[0];
  assert.equal(restored.title,"Changed");
  assert.equal(restored.rawTranscript,null);
  assert.equal(restored.notificationId,null);
  // Simulate an older installation with a valid receipt but missing local rows.
  db.exec("DELETE FROM tasks; DELETE FROM settings WHERE key LIKE 'emptyByDelete:%'");
  const beforeRepair=writes;
  assert.equal(await store.backup(uid,"check"),true);
  assert.equal((await repo.listAllTasks())[0].id,restored.id);
  assert.equal(writes,beforeRepair);
  await store.backup(uid,"pause");
  await repo.deleteTaskById(restored.id);
  assert.equal(await store.openBackup(uid,"premium",false),undefined);
  assert.equal(await store.openBackup(uid,"free",false),undefined);
  assert.equal((await repo.listAllTasks()).length,0);
  assert.deepEqual(await store.restoreMissing(uid),{added:1,total:1});
  assert.equal((await store.backupState(uid)).enabled,0);
  await repo.updateTask(restored.id,{title:"Local edit"});
  assert.deepEqual(await store.restoreMissing(uid),{added:0,total:1});
  assert.equal((await repo.listAllTasks())[0].title,"Local edit");
  assert.equal(writes,beforeRepair);
  await store.backup(uid,"enable");
  console.log("PASS Guest stays local, Free starts backup on reconnect, reinstall recovers and plan changes respect pause");
  await repo.deleteTaskById(restored.id);
  await store.backup(uid,"check");
  assert.equal(JSON.parse((await cloud.readRemote(uid)).text).tasks.length,0);
  // The overlay can save a task between the upload and its acknowledgement.
  const manual=await repo.createTask({title:"Manual",due:null,notes:"हिंदी"});
  const voice=await repo.createTask({title:"आईला फोन कर",due:"2027-01-01T10:00:00+05:30",
    alertMode:"voice",reminderMinutesBefore:20,rawTranscript:"excluded"});
  let overlay;
  handle.runAsync=async(sql,...values)=>{
    if(!overlay && sql.includes("SET snapshot=")){
      overlay=await repo.createTask({title:"डॉक्टर से मिलना",due:"2027-01-02T13:00:00Z"});
    }
    return run(sql,...values);
  };
  await store.backup(uid,"now");
  handle.runAsync=run;
  assert.equal((await repo.listAllTasks()).length,3);
  assert.equal(JSON.parse((await store.backupState(uid)).snapshot).tasks.length,2);
  await store.backup(uid,"check");
  const all=await cloud.readRemote(uid);
  assert.deepEqual(JSON.parse(all.text).tasks.map(t=>t.id).sort(),[voice.id,manual.id,overlay.id].sort());
  assert.ok(!all.text.includes("excluded"));
  await repo.wipeAllLocalData();
  await store.switchOwner(uid);
  const writesBeforePremium=writes;
  assert.deepEqual(await store.openBackup(uid,"premium",false),{added:3,total:3});
  assert.equal((await store.backupState(uid)).enabled,1);
  assert.equal(writes,writesBeforePremium);
  assert.equal((await repo.listAllTasks()).length,3);
  assert.equal((await repo.getTaskById(voice.id)).reminderMinutesBefore,20);
  assert.equal((await repo.getTaskById(overlay.id)).title,overlay.title);
  console.log("PASS mixed manual, voice and concurrent overlay writes survive backup and restore");
  await store.backup(uid,"remove");
  await store.openBackup(uid,"free",false);
  assert.equal((await store.backupState(uid)).enabled,0);
  await store.backup(uid,"check");
  assert.equal(await cloud.readRemote(uid),null);
  assert.equal(await store.restoreMissing(uid),null);
  await assert.rejects(()=>store.restoreMissing(second.localId),/session/);
  console.log("PASS private backup, offline restore simulation, stale writes, deletion, account isolation and guest migration");
  const issued=await recover({action:"issue"},"Bearer "+first.idToken);
  assert.ok(issued.code);
  const recoveryURL=url.replace("bubbleBackups","bubbleRecovery");
  const protectedRead=await fetch(recoveryURL,{headers:{Authorization:"Bearer "+first.idToken}});
  assert.equal(protectedRead.status,403);
  const reset={action:"reset",email:alias,code:issued.code.replace(/-/g,""),password:"Changed-Test-Pass"};
  await assert.rejects(()=>recover({...reset,code:"A".repeat(32)},""));
  await recover(reset,"");
  await assert.rejects(()=>recover(reset,""));
  assert.equal((await account("signInWithPassword",alias,reset.password)).localId,uid);
  console.log("PASS private single-use recovery and username login");
}
test().then(()=>process.exit(0)).catch(err=>{console.error(err.message,err.stack?.split("\n").slice(1,4));process.exit(1)});
