import {requireOptionalNativeModule} from "expo-modules-core";
import {recordMetric} from "./monitoring";

const native=requireOptionalNativeModule<{attestation():Promise<string>}>("BubbleAuth");

// Never persist a bearer credential in JS. Firebase owns caching and refresh.
export async function getAppIntegrityHeaders():Promise<Record<string,string>> {
  try {
    const token=await native?.attestation();
    if(!token)throw Error();
    return {"X-Firebase-AppCheck":token};
  } catch {
    recordMetric("app_check_failed");
    throw Error("appcheck");
  }
}
