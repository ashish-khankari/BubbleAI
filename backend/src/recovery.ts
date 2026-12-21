import {createHash,randomBytes} from "node:crypto";
import {getAuth} from "firebase-admin/auth";
import {getFirestore} from "firebase-admin/firestore";
import {onRequest} from "firebase-functions/v2/https";

const alias = /^u1-(?:[a-z0-9]{3}){3,20}@username\.bubble\.invalid$/;
const digest = (code:string) => createHash("sha256").update(code).digest("hex");

// The secret is returned once. Only the Admin SDK can read the stored digest.
export async function recover(body:Record<string,unknown>, authorization:string) {
  const auth=getAuth();
  const db=getFirestore();
  const codes=db.collection("bubbleRecovery");
  if(body.action==="issue"){
    const claims=await auth.verifyIdToken(authorization.replace(/^Bearer /,""),true);
    const user=await auth.getUser(claims.uid);
    if(!alias.test(user.email??"") || user.disabled) throw new Error("denied");
    if(Date.now()/1000-claims.auth_time>600) return {recent:true};
    const code=randomBytes(16).toString("hex").toUpperCase();
    await codes.doc(user.uid).set({digest:digest(code)});
    return {code:code.match(/.{4}/g)!.join("-")};
  }
  const {email,code,password}=body;
  if(body.action!=="reset" || typeof email!=="string" || !alias.test(email) ||
    typeof password!=="string" || password.length<8 || password.length>128 ||
    typeof code!=="string" || !/^[0-9A-F]{32}$/.test(code)) throw new Error("denied");
  const user=await auth.getUserByEmail(email);
  if(user.disabled) throw new Error("denied");
  const ref=codes.doc(user.uid);
  await db.runTransaction(async tx=>{
    const record=await tx.get(ref);
    if(record.get("digest")!==digest(code)) throw new Error("denied");
    tx.delete(ref);
  });
  await auth.updateUser(user.uid,{password});
  await auth.revokeRefreshTokens(user.uid);
  return {ok:true};
}

export const usernameRecovery=onRequest({
  region:"asia-south1",timeoutSeconds:20,maxInstances:3,concurrency:5,
},async(req,res)=>{
  res.set("Cache-Control","no-store");
  if(req.method!=="POST" || !req.is("application/json") || req.rawBody.length>2048){
    res.status(400).json({ok:false});return;
  }
  try {res.json(await recover(req.body,req.get("Authorization")||""));}
  catch {res.status(400).json({ok:false});}
});
