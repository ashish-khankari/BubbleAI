/**
 * App Integrity / Firebase App Check token provider hook.
 *
 * For Play Internal Testing / production builds:
 * - Attach @react-native-firebase/app-check (configured with PlayIntegrityProvider)
 *   and return the token in `getAppIntegrityHeaders()`.
 * - The backend rejects unverified requests in production (`ALLOW_UNVERIFIED_DEV=false`).
 * - During local dev/mock testing with `ALLOW_UNVERIFIED_DEV=true`, headers remain empty
 *   and the app runs smoothly.
 */

export type AppIntegrityTokenProvider = () => Promise<{
  firebaseAppCheckToken?: string;
  playIntegrityToken?: string;
}>;

let customProvider: AppIntegrityTokenProvider | null = null;

export function registerAppIntegrityProvider(
  provider: AppIntegrityTokenProvider
): void {
  customProvider = provider;
}

export async function getAppIntegrityHeaders(): Promise<Record<string, string>> {
  if (!customProvider) {
    return {};
  }
  try {
    const tokens = await customProvider();
    const headers: Record<string, string> = {};
    if (tokens.firebaseAppCheckToken) {
      headers["X-Firebase-AppCheck"] = tokens.firebaseAppCheckToken;
    }
    if (tokens.playIntegrityToken) {
      headers["X-Play-Integrity-Token"] = tokens.playIntegrityToken;
    }
    return headers;
  } catch {
    return {};
  }
}
