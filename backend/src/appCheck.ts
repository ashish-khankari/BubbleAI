export interface AppIntegrityResult {
  valid: boolean;
  reason?: string;
}

export interface AppIntegrityVerifier {
  verify(headers: Record<string, string | undefined>): Promise<AppIntegrityResult>;
}

/**
 * Extracts a header value case-insensitively.
 */
export function getHeader(
  headers: Record<string, string | undefined>,
  name: string
): string | undefined {
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return v;
    }
  }
  return undefined;
}

/**
 * Strict verifier used when running on platforms without firebase-admin (e.g., Cloudflare Workers)
 * or local dev/eval. Rejects every request without a verified token unless allowUnverifiedDev
 * is explicitly enabled for local development.
 */
export function createConfigurableVerifier(options: {
  allowUnverifiedDev: boolean;
  verifyAppCheckToken?: (token: string) => Promise<boolean>;
  verifyPlayIntegrityToken?: (token: string) => Promise<boolean>;
}): AppIntegrityVerifier {
  return {
    async verify(headers): Promise<AppIntegrityResult> {
      const appCheckToken = getHeader(headers, "x-firebase-appcheck");
      if (appCheckToken && options.verifyAppCheckToken) {
        try {
          const ok = await options.verifyAppCheckToken(appCheckToken);
          return ok
            ? { valid: true }
            : { valid: false, reason: "invalid_app_check_token" };
        } catch {
          return { valid: false, reason: "app_check_verification_failed" };
        }
      }

      const playIntegrityToken = getHeader(headers, "x-play-integrity-token");
      if (playIntegrityToken && options.verifyPlayIntegrityToken) {
        try {
          const ok = await options.verifyPlayIntegrityToken(playIntegrityToken);
          return ok
            ? { valid: true }
            : { valid: false, reason: "invalid_play_integrity_token" };
        } catch {
          return { valid: false, reason: "play_integrity_verification_failed" };
        }
      }

      if (options.allowUnverifiedDev) {
        return { valid: true };
      }

      return { valid: false, reason: "missing_app_attestation" };
    },
  };
}
