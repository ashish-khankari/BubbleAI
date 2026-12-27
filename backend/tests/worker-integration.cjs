// Run after a Wrangler dry run. No real project, device data or model calls.
const {Miniflare,Response,convertV4MiniflareOptions}=require("miniflare")
const {SignJWT,generateKeyPair,exportJWK}=require("jose")
const assert=require("node:assert/strict")
;(async()=>{
const {privateKey,publicKey}=await generateKeyPair("RS256")
const key={...await exportJWK(publicKey),alg:"RS256",kid:"local-test",use:"sig"}
const now=Math.floor(Date.now()/1000)
const token=await new SignJWT({auth_time:now,firebase:{sign_in_provider:"password"}}).setProtectedHeader({alg:"RS256",kid:key.kid}).setIssuer("https://securetoken.google.com/localproject").setAudience("localproject").setSubject("synthetic").setIssuedAt().setExpirationTime("5m").sign(privateKey)
const mf=new Miniflare(convertV4MiniflareOptions({cf:false,modules:true,scriptPath:"dist/preview/worker.js",compatibilityDate:"2025-01-01",bindings:{FIREBASE_PROJECT:"localproject",GEMINI_API_KEY:"local-placeholder"},durableObjects:{USAGE:{className:"UsageLedger", useSQLite:true}},outboundService:async(req)=>{
 if(req.url.includes("googleapis.com/service_accounts/"))return Response.json({keys:[key]})
 if(!req.url.startsWith("https://generativelanguage.googleapis.com/"))throw Error("Unexpected URL")
 const text=JSON.parse((await req.json()).contents[0].parts[0].text)
 const item={items:[{title:"Test task",due:null}]},summary={summary:"Overview",ids:["test"]}
 const out={image:item,text:item,brief:summary,memory:summary,follow:{question:"Done?",time:text.choices[0]},move:{moves:[{id:"test",time:text.choices[0]}]}}[text.tool]
 return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(out)}]}}]})
}}))
const send=async(path,input,auth=true)=>{
 const res=await mf.dispatchFetch("https://example.test/"+path,{method:"POST",headers:{"Content-Type":"application/json","X-Install-Id":"inst_"+"a".repeat(32),...(auth?{Authorization:"Bearer "+token}:{})},body:JSON.stringify(input)})
 if(!res.ok)throw Error(path+" status "+res.status+" "+(await res.text()).slice(0,220))
 return await res.json()
}
try{
assert.equal((await send("access",{},false)).remaining.voice,3)
assert.equal((await send("access",{})).role,"free")
const period=await send("access",{start:true})
assert.equal(period.role,"trial")
for(const tool of ["memory","image","text","follow","brief","move"]){
 const response=await send("assist",{tool,language:"mr",zone:"Asia/Kolkata",now:new Date().toISOString(),tasks:[{id:"test",title:"Test",priority:"normal",status:"pending",due:null}],choices:["2030-01-01T10:30:00+05:30"],question:"Example",...(tool==="image"?{image:"/9j/AAAA"}:{})})
 assert.equal(response.access.remaining[tool],tool==="brief"?0:period.remaining[tool]-1)
 console.log(tool,"OK")
}
assert.equal((await send("access",{start:true})).end,period.end)
console.log("Local Worker integration passed")
}finally{await mf.dispose()}
})().catch(e=>{console.error(e.message);process.exitCode=1})
