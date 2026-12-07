import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";

const INSTALL_ID_KEY = "bubble_ai_install_id";
let cachedInstallId: string | null = null;

/**
 * Generates and stores a random per-install UUID in Android Keystore via expo-secure-store.
 * Used strictly for backend rate-limiting (30/hr, 200/day) without user accounts.
 */
export async function getOrCreateInstallId(): Promise<string> {
  if (cachedInstallId) return cachedInstallId;

  try {
    const existing = await SecureStore.getItemAsync(INSTALL_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      cachedInstallId = existing;
      return existing;
    }
  } catch {
    // Fallback if keystore temporarily unavailable
  }

  const fresh = `inst_${Crypto.randomUUID().replace(/-/g, "")}`;
  cachedInstallId = fresh;
  try {
    await SecureStore.setItemAsync(INSTALL_ID_KEY, fresh);
  } catch {
    // Keep in-memory fallback for current session
  }
  return fresh;
}
