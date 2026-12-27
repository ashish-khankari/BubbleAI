// Run after a Wrangler dry run. No real project, device data or model calls.
const {Miniflare,Response,convertV4MiniflareOptions}=require("miniflare")
const {SignJWT,generateKeyPair,exportJWK}=require("jose")
const assert=require("node:assert/strict")
;(async()=>{
const {privateKey,publicKey}=await generateKeyPair("RS256")
const key={...await exportJWK(publicKey),alg:"RS256",kid:"local-test",use:"sig"}
const now=Math.floor(Date.now()/1000)
const sign=(uid,claims={})=>new SignJWT({...claims,auth_time:now,firebase:{sign_in_provider:"password"}}).setProtectedHeader({alg:"RS256",kid:key.kid}).setIssuer("https://securetoken.google.com/localproject").setAudience("localproject").setSubject(uid).setIssuedAt().setExpirationTime("5m").sign(privateKey)
const token=await sign("synthetic")
const appId="1:123456:android:abc123"
const attest=(id=appId,ttl=300)=>new SignJWT({}).setProtectedHeader({alg:"RS256",kid:key.kid,typ:"JWT"}).setIssuer("https://firebaseappcheck.googleapis.com/123456").setAudience("projects/123456").setSubject(id).setIssuedAt().setExpirationTime(now+ttl).sign(privateKey)
const appToken=await attest()
const testGrant={bubbleTestPremiumStart:Date.now()-10000,bubbleTestPremiumEnd:Date.now()+86400000}
const testToken=await sign("synthetic",testGrant)
const ownerHash=require("node:crypto").createHash("sha256").update("synthetic").digest("hex")
const alerts=[]
const mf=new Miniflare(convertV4MiniflareOptions({cf:false,modules:true,scriptPath:"dist/preview/worker.js",compatibilityDate:"2025-01-01",bindings:{DAILY_AI_CALLS:"1",ALERT_WEBHOOK_URL:"https://alerts.invalid/monitor",FIREBASE_ANDROID_APP_ID:appId,PREMIUM_TEST_UID_SHA256:ownerHash,FIREBASE_PROJECT:"localproject",GEMINI_API_KEY:"local-placeholder"},durableObjects:{METRICS:{className:"Operations",useSQLite:true},USAGE:{className:"UsageLedger", useSQLite:true}},outboundService:async(req)=>{
 if(req.url==="https://alerts.invalid/monitor"){alerts.push(await req.json());return new Response(null,{status:204})}
 if(req.url==="https://firebaseappcheck.googleapis.com/v1/jwks")return Response.json({keys:[key]})
 if(req.url.includes("googleapis.com/service_accounts/"))return Response.json({keys:[key]})
 if(!req.url.startsWith("https://generativelanguage.googleapis.com/"))throw Error("Unexpected URL")
 const text=JSON.parse((await req.json()).contents[0].parts[0].text)
 const item={items:[{title:"Test task",due:null}]},summary={summary:"Overview",ids:["test"]}
 const out={image:item,text:item,brief:summary,memory:summary,follow:{question:"Done?",time:text.choices[0]},move:{moves:[{id:"test",time:text.choices[0]}]}}[text.tool]
 return Response.json({usageMetadata:{promptTokenCount:100,totalTokenCount:110},candidates:[{content:{parts:[{text:JSON.stringify(out)}]}}]})
}}))
const send=async(path,input,auth=true)=>{
 const res=await mf.dispatchFetch("https://example.test/"+path,{method:"POST",headers:{"X-Firebase-AppCheck":appToken,"Content-Type":"application/json","X-Install-Id":"inst_"+"a".repeat(32),...(auth?{Authorization:"Bearer "+(auth===true?token:auth)}:{})},body:JSON.stringify(input)})
 if(!res.ok)throw Error(path+" status "+res.status+" "+(await res.text()).slice(0,220))
 return await res.json()
}
try{
for(const path of ["parseVoice","parseAudio","assist","access"]){
 for(const bad of ["","bad",await attest("1:123456:android:deadbeef"),await attest(appId,-30)]){
   const invalid=await mf.dispatchFetch("https://example.test/"+path,{method:"POST",headers:{Authorization:"Bearer "+token,"X-Firebase-AppCheck":bad},body:"{}"})
   assert.equal(invalid.status,401)
   assert.equal((await invalid.json()).error,"app_verification")
 }
}
console.log("All protected routes reject missing, malformed, wrong-app and expired attestations")
assert.equal((await send("access",{},false)).remaining.voice,3)
assert.equal((await send("access",{})).role,"free")
assert.equal((await send("access",{},await sign("other",testGrant))).role,"free")
assert.equal((await send("access",{},await sign("synthetic",{...testGrant,bubbleTestPremiumEnd:Date.now()-1}))).role,"free")
assert.equal((await send("access",{},await sign("synthetic",{...testGrant,bubbleTestPremiumEnd:Date.now()+31*86400000}))).role,"free")
const firstTest=await send("access",{},testToken)
assert.equal(firstTest.role,"premium")
assert.equal(firstTest.remaining.voice,200)
assert.equal((await send("access",{})).eligible,true)
const period=await send("access",{start:true})
assert.equal(period.role,"trial")
for(const tool of ["memory","image","text","follow","brief","move"]){
 const response=await send("assist",{tool,language:"mr",zone:"Asia/Kolkata",now:new Date().toISOString(),tasks:[{id:"test",title:"Test",priority:"normal",status:"pending",due:null}],choices:["2030-01-01T10:30:00+05:30"],question:"Example",...(tool==="image"?{image:"/9j/AAAA"}:{})})
 assert.equal(response.access.remaining[tool],tool==="brief"?0:period.remaining[tool]-1)
 console.log(tool,"OK")
}
const sample={tool:"text",language:"en",zone:"Asia/Kolkata",now:new Date().toISOString(),question:"Test"}
const trialBefore=await send("access",{})
assert.equal((await send("assist",sample,testToken)).access.remaining.text,29)
const restored=await send("access",{})
assert.equal(restored.role,"trial")
assert.deepEqual(restored.remaining,trialBefore.remaining)
assert.equal(restored.end,period.end)
assert.equal((await send("access",{start:true})).end,period.end)
console.log("Owner restriction, temporary Premium and trial restoration OK")
for(let i=0;i<30&&!alerts.length;i++)await new Promise(resolve=>setTimeout(resolve,50))
assert.equal(alerts.length,1)
assert.deepEqual(alerts[0].alarms,["daily_ai_calls"])
assert.equal(alerts[0].estimatedUsd,55000/1e9)
assert.equal(alerts[0].unpricedCalls,0)
console.log("Local Worker integration passed")
}finally{await mf.dispose()}
})().catch(e=>{console.error(e.message);process.exitCode=1})
