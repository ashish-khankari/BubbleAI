import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from "expo-speech-recognition";
import type { LanguageMode } from "../types";
import { buildBiasingPhrases } from "../domain/transcriptNormalizer";

/**
 * In-app wrapper around expo-speech-recognition (Android SpeechRecognizer).
 * Audio is NEVER uploaded or stored by this app — only recognized text is used.
 */

export function mapLanguageToSpeechLocale(language: LanguageMode): string {
  switch (language) {
    case "hi-IN":
      return "hi-IN";
    case "mr-IN":
      return "mr-IN";
    case "mixed":
    case "en-IN":
    default:
      return "en-IN";
  }
}

export async function requestMicrophonePermission(): Promise<boolean> {
  const result = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
  return result.granted;
}

export async function checkMicrophonePermission(): Promise<boolean> {
  const result = await ExpoSpeechRecognitionModule.getPermissionsAsync();
  return result.granted;
}

export function startInAppSpeechRecognition(
  language: LanguageMode,
  openTaskTitles: string[] = []
): void {
  const locale = mapLanguageToSpeechLocale(language);
  const contextualStrings = buildBiasingPhrases(openTaskTitles);

  const androidIntentOptions: Record<string, unknown> = {
    EXTRA_ENABLE_FORMATTING: "quality",
    EXTRA_HIDE_PARTIAL_TRAILING_PUNCTUATION: true,
    EXTRA_ENABLE_BIASING_DEVICE_CONTEXT: true,
    EXTRA_MASK_OFFENSIVE_WORDS: false,
  };

  if (language === "mixed") {
    androidIntentOptions.EXTRA_ENABLE_LANGUAGE_SWITCH = "balanced";
    androidIntentOptions.EXTRA_LANGUAGE_SWITCH_ALLOWED_LANGUAGES = [
      "en-IN",
      "hi-IN",
      "mr-IN",
    ];
    androidIntentOptions.EXTRA_LANGUAGE_DETECTION_ALLOWED_LANGUAGES = [
      "en-IN",
      "hi-IN",
      "mr-IN",
    ];
  }

  ExpoSpeechRecognitionModule.start({
    lang: locale,
    interimResults: true,
    maxAlternatives: 5,
    continuous: false,
    requiresOnDeviceRecognition: false,
    addsPunctuation: true,
    contextualStrings,
    volumeChangeEventOptions: {
      enabled: true,
      intervalMillis: 120,
    },
    androidIntentOptions,
  });
}

export function stopInAppSpeechRecognition(): void {
  ExpoSpeechRecognitionModule.stop();
}

export function abortInAppSpeechRecognition(): void {
  ExpoSpeechRecognitionModule.abort();
}

export { useSpeechRecognitionEvent };
