import { Alert, PermissionsAndroid, Platform } from "react-native";
import { BubbleOverlay } from "bubble-overlay";
import type { ResolvedLocale } from "../i18n/translations";
import type { OpenTaskRef } from "../types";
import { getConfiguredBackendUrl } from "./aiClient";
import { getOrCreateInstallId } from "./installId";

export async function requestMicrophonePermission() {
  if (Platform.OS !== "android") return false;
  const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  return await PermissionsAndroid.check(permission) ||
    await PermissionsAndroid.request(permission) === PermissionsAndroid.RESULTS.GRANTED;
}

export function checkMicrophonePermission() {
  return BubbleOverlay.hasMicrophonePermission();
}

export const voiceCopy = {
  en: {
    title: "AI voice", allow: "Enable AI voice", cancel: "Not now",
    description: "For the app and floating bubble. Internet required.",
    notice: "When you tap either mic, Bubble sends up to 20 seconds of audio and open task details through its server to Google Gemini for transcription and task suggestions. Recording ends on a pause or when you tap Finish. Bubble doesn’t keep audio files. Google’s data policies apply. Turn this off anytime in Settings.",
    unavailable: "AI voice is unavailable. Type your request or try again online.",
  },
  hi: {
    title: "AI वॉइस", allow: "चालू करें", cancel: "अभी नहीं",
    description: "ऐप और फ़्लोटिंग बबल के लिए। इंटरनेट ज़रूरी है।",
    notice: "माइक पर टैप करने पर Bubble अधिकतम 20 सेकंड की आवाज़ और खुले कामों की जानकारी अपने सर्वर से Google Gemini को भेजता है ताकि वह आवाज़ को टेक्स्ट में बदले और काम सुझाए। रुकने या समाप्त करें दबाने पर रिकॉर्डिंग बंद होती है। Bubble ऑडियो फ़ाइल नहीं रखता। Google की डेटा नीति लागू होती है। सेटिंग में कभी भी बंद करें।",
    unavailable: "AI वॉइस उपलब्ध नहीं है। टाइप करें या ऑनलाइन फिर कोशिश करें।",
  },
  mr: {
    title: "AI आवाज", allow: "सुरू करा", cancel: "आत्ता नको",
    description: "ॲप आणि फ्लोटिंग बबलसाठी. इंटरनेट आवश्यक आहे.",
    notice: "माइकवर टॅप केल्यावर Bubble जास्तीत जास्त २० सेकंदांचा आवाज आणि अपूर्ण कामांची माहिती आपल्या सर्व्हरमार्फत Google Gemini कडे पाठवते. Gemini त्याचे मजकुरात रूपांतर करून कामे सुचवते. तुम्ही थांबल्यावर किंवा पूर्ण करा दाबल्यावर रेकॉर्डिंग थांबते. Bubble ध्वनिफीत जतन करत नाही. Google चे डेटा धोरण लागू आहे. सेटिंग्जमध्ये कधीही बंद करा.",
    unavailable: "AI आवाज उपलब्ध नाही. टाइप करा किंवा ऑनलाइन पुन्हा प्रयत्न करा.",
  },
};

export function askVoiceConsent(locale: ResolvedLocale) {
  const copy = voiceCopy[locale];
  return new Promise<boolean>(resolve => Alert.alert(copy.title, copy.notice, [
    { text: copy.cancel, style: "cancel", onPress: () => resolve(false) },
    { text: copy.allow, onPress: () => resolve(true) },
  ], { cancelable: true, onDismiss: () => resolve(false) }));
}

// Serialize writes so a pending refresh cannot re-enable voice after revocation.
let writes = Promise.resolve();
export function configureVoice(config: {
  timezone: string;
  tasks: OpenTaskRef[];
  recent: { id: string; expiresAt: number } | null;
} | null): Promise<void> {
  const work = writes.then(async () => {
    if (!config) return BubbleOverlay.configureVoice("");
    // React Native's URL implementation can throw when reading pathname.
    const url = getConfiguredBackendUrl();
    if (!/^https:\/\/[^/?#@\s]+(?:\/[^?#\s]*)?\/parseVoice\/?$/.test(url)) {
      throw new Error("AI voice requires the HTTPS Bubble backend");
    }
    const endpoint = url.replace(/\/parseVoice\/?$/, "/parseAudio");
    const installId = await getOrCreateInstallId();
    await BubbleOverlay.configureVoice(JSON.stringify({ ...config, enabled: true, installId, endpoint }));
  });
  writes = work.catch(() => {});
  return work;
}
