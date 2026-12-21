export type Account = {
  uid?: string;
  lastSignIn?: number;
  anonymous: boolean;
  email: string | null;
  username?: string;
  verified: boolean;
  google: boolean;
};

export type Result = "ok" | "failed" | "cancel" | "network" | "limited" | "noGoogle" |
  "badEmail" | "weak" | "invalid" | "recent" | "exists" | "emptyPassword" |
  "badUsername" | "usernameTaken" | "usernameInvalid" | "mismatch" | "longerPassword";

export type PasswordMode = "login" | "register" | "reset";

// Firebase's password provider requires an email-shaped ID. The reserved .invalid
// domain has no inbox. This reversible format is part of the login protocol.
const usernameSuffix = "@username.bubble.invalid";
const letters = "a-z\u0904-\u0939\u0958-\u0961\u0972-\u097f";
const handle = new RegExp(`^[${letters}][${letters}0-9_\u0900-\u0903\u093a-\u094f\u0951-\u0957\u0962-\u0963\u0966-\u096f]{2,19}$`);

export function usernameAddress(input: string): string | null {
  const name = input.trim().normalize("NFC").toLowerCase();
  if (!handle.test(name)) return null;
  // Each allowed code point fits in three base-36 digits. Even a 20-character
  // Devanagari username fits within the 64-byte local part after encoding.
  const encoded = Array.from(name, char => char.charCodeAt(0).toString(36).padStart(3,"0")).join("");
  return "u1-" + encoded + usernameSuffix;
}

export function displayAccount(raw: Account | null): Account | null {
  const address = raw?.email?.toLowerCase();
  if (!raw || !address?.endsWith(usernameSuffix)) return raw;
  const encoded = address.slice(3,-usernameSuffix.length);
  const name = (encoded.match(/[0-9a-z]{3}/g) ?? [])
    .map(part => String.fromCharCode(parseInt(part,36))).join("");
  return {...raw, email:null, username:usernameAddress(name) === address ? name : undefined};
}

export function validateUsernameForm(mode: Exclude<PasswordMode,"reset">, username:string,
  password:string, confirmation:string): Result {
  if (!usernameAddress(username)) return "badUsername";
  if (!password) return "emptyPassword";
  if (mode === "register" && password.length < 8) return "longerPassword";
  if (mode === "register" && password !== confirmation) return "mismatch";
  return "ok";
}

export function validateEmailForm(mode: PasswordMode, email: string, password: string): Result {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      /\.invalid\.?$/i.test(email.trim())) return "badEmail";
  if (mode === "reset") return "ok";
  if (!password) return "emptyPassword";
  if (mode === "register" && password.length < 6) return "weak";
  return "ok";
}

export function shouldCreateGuest(accepted: boolean, requested: boolean, offline: boolean, account: Account | null) {
  return accepted && requested && !offline && account === null;
}
