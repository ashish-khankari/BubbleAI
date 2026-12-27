const test = require("node:test");
const assert = require("node:assert/strict");
const {createHash} = require("node:crypto");
const {execute, duration} = require("../scripts/premium.cjs");

const now = Date.UTC(2026,11,27);
function fakeAccount(customClaims = {}) {
  const user = {uid:"synthetic", email:"sample@example.invalid", disabled:false, customClaims};
  const target = {email:user.email, hash:createHash("sha256").update(user.uid).digest("hex")};
  const writes = [];
  const auth = {
    getUserByEmail:async email => {assert.equal(email,user.email);return structuredClone(user)},
    getUser:async id => {assert.equal(id,user.uid);return structuredClone(user)},
    setCustomUserClaims:async (id,claims) => {
      assert.equal(id,user.uid);
      writes.push(claims);
      user.customClaims = structuredClone(claims);
    },
  };
  return {auth,user,target,writes,run:(command,when=now)=>execute(auth,target,command,when)};
}

test("status is read-only, enable and disable are reversible and idempotent",async()=>{
  const initial={unrelated:{sample:1},bubblePremiumStart:100,bubblePremiumEnd:200};
  const f=fakeAccount(initial);
  assert.equal((await f.run("status")).until,null);
  assert.equal(f.writes.length,0);
  assert.equal((await f.run("enable")).until,now+duration);
  assert.equal((await f.run("enable",now+1000)).changed,false);
  assert.equal((await f.run("status",now+duration)).until,null);
  assert.equal(f.writes.length,1);
  assert.equal((await f.run("disable")).until,null);
  assert.deepEqual(f.user.customClaims,initial);
  assert.equal((await f.run("disable")).changed,false);
  assert.equal(f.writes.length,2);
});
test("wrong account, disabled account and unknown commands cannot write",async()=>{
  for(const edit of [user=>user.disabled=true,user=>user.uid="other"]){
    const f=fakeAccount();
    edit(f.user);
    await assert.rejects(f.run("enable"),/permitted/);
    assert.equal(f.writes.length,0);
  }
  const f=fakeAccount();
  await assert.rejects(f.run("grant"),/npm/);
  assert.equal(f.writes.length,0);
});
test("regular Premium is protected and stale claim snapshots are rejected",async()=>{
  const paid=fakeAccount({bubblePremiumStart:now-1000,bubblePremiumEnd:now+86400000});
  await assert.rejects(paid.run("enable"),/regular Premium/);
  assert.equal((await paid.run("disable")).paid,true);
  assert.equal(paid.writes.length,0);
  const f=fakeAccount();
  f.auth.getUser=async()=>({...f.user,customClaims:{newFlag:true}});
  await assert.rejects(f.run("enable"),/changed/);
  assert.equal(f.writes.length,0);
});
test("unverified writes are reported",async()=>{
  const f=fakeAccount();
  f.auth.setCustomUserClaims=async()=>{};
  await assert.rejects(f.run("enable"),/verify/);
});
