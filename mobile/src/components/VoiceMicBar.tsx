import { useEffect, useRef, useState } from "react";
import { AppState, Vibration } from "react-native";
import { useSharedValue, withTiming } from "react-native-reanimated";
import { BubbleOverlay } from "bubble-overlay";
import { useApp } from "../context/AppContext";
import { requestMicrophonePermission, voiceCopy } from "../services/speechRecognition";

/** The native controller owns recording, pause detection and upload for both mics. */
export function useVoiceCapture() {
  const { voiceEnabled, setVoiceEnabled, isOffline, aiUnconfigured, t, uiLocale, handleSpokenTranscript, settings } = useApp();
  const [listening, setListening] = useState(false);
  const [micReady, setMicReady] = useState(false);
  const [interpreting, setInterpreting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const volumeLevel = useSharedValue(0);
  const tapMsRef = useRef(0);
  const active = useRef(false);
  const starting = useRef(false);
  const copy = voiceCopy[uiLocale];

  function reset() {
    setListening(false);
    setMicReady(false);
    volumeLevel.value = 0;
  }

  function cancel() {
    active.current = false;
    reset();
    setInterpreting(false);
    void BubbleOverlay.cancelVoice().catch(() => {});
  }

  useEffect(() => {
    const sub = BubbleOverlay.addListener("onVoiceCapture", event => {
      if (!active.current) return;
      switch (event.type) {
        case "ready":
          setMicReady(true);
          Vibration.vibrate(15);
          break;
        case "level":
          volumeLevel.value = withTiming(Math.min(1, Math.max(0, (event.value + 2) / 12)), {duration:100});
          break;
        case "processing":
          reset();
          setInterpreting(true);
          break;
        case "error":
          active.current = false;
          reset();
          setInterpreting(false);
          setErrorText(event.code === "no_speech" ? t.noSpeechDetected :
            event.code === "permission_revoked" ? t.micPermissionNeeded :
            event.code === "network" ? copy.unavailable : t.retryMic);
          break;
        case "result":
          active.current = false;
          reset();
          void handleSpokenTranscript(event.transcript, "in_app", tapMsRef.current, false, event.result)
            .catch(() => setErrorText(t.retryMic))
            .finally(() => setInterpreting(false));
          break;
      }
    });
    return () => sub.remove();
  }, [handleSpokenTranscript, t, copy, volumeLevel]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", state => {
      if (state === "background" && active.current) cancel();
    });
    return () => {
      sub.remove();
      if (active.current) void BubbleOverlay.cancelVoice().catch(() => {});
      active.current = false;
    };
  }, []);

  useEffect(() => {
    if (!errorText) return;
    const hide = setTimeout(() => setErrorText(null), 5000);
    return () => clearTimeout(hide);
  }, [errorText]);

  async function start() {
    if (starting.current || active.current || interpreting) return;
    if (isOffline || aiUnconfigured) {
      setErrorText(copy.unavailable);
      return;
    }
    starting.current = true;
    setErrorText(null);
    try {
      if (!voiceEnabled && !await setVoiceEnabled(true)) return;
      if (!await requestMicrophonePermission()) {
        setErrorText(t.micPermissionNeeded);
        return;
      }
      if (AppState.currentState === "background") return;
      tapMsRef.current = Date.now();
      active.current = true;
      setListening(true);
      await BubbleOverlay.startVoice(settings.language);
    } catch {
      cancel();
      setErrorText(copy.unavailable);
    } finally {
      starting.current = false;
    }
  }

  function finish() {
    void BubbleOverlay.finishVoice().catch(() => { cancel(); setErrorText(t.retryMic); });
  }

  return { listening, micReady, interpreting, errorText, setErrorText, tapMsRef,
    volumeLevel, start, finish, cancel };
}
