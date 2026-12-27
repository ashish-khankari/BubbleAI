import {createRemoteJWKSet, jwtVerify} from "jose";

const keys=createRemoteJWKSet(new URL("https://firebaseappcheck.googleapis.com/v1/jwks"),{
  timeoutDuration:5000, cacheMaxAge:6*3600000
});

// Only a Play Integrity-backed App Check token for the configured Android app.
// This is independent of Firebase Auth (which authenticates a person).
export async function verifyApp(request:Request,appId:string):Promise<boolean>{
  const number=/^1:(\d+):android:[a-f0-9]+$/.exec(appId)?.[1];
  const token=request.headers.get("X-Firebase-AppCheck");
  if(!number||!token||token.length>8192)return false;
  try{
    const {protectedHeader,payload}=await jwtVerify(token,keys,{
      issuer:"https://firebaseappcheck.googleapis.com/"+number,
      audience:"projects/"+number,subject:appId,algorithms:["RS256"],
      requiredClaims:["exp","iat","sub"]
    });
    return protectedHeader.typ==="JWT"&&typeof payload.iat==="number"&&payload.iat<=Date.now()/1000+60;
  }catch{return false}
}
