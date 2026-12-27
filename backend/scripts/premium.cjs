"use strict";

const {createHash} = require("node:crypto");
const {isDeepStrictEqual} = require("node:util");
const {readFileSync} = require("node:fs");
const {resolve} = require("node:path");
const {applicationDefault, initializeApp, deleteApp} = require("firebase-admin/app");
const {getAuth} = require("firebase-admin/auth");
const {usernameAddress} = require("../../mobile/src/domain/auth.ts");

const projectId = "bubble-ai-6596c";
const root = resolve(__dirname, "..");
const duration = 30 * 86400000;
const commands = ["status", "enable", "disable"];
const usage = "npm.cmd run premium -- status | enable | disable";
class OperatorError extends Error {}

function settings() {
  const config = readFileSync(resolve(root, "wrangler.toml"), "utf8");
  const hash = /^PREMIUM_TEST_UID_SHA256\s*=\s*"([a-f0-9]{64})"\s*$/m.exec(config)?.[1];
  if (!hash || !config.includes('FIREBASE_PROJECT = "' + projectId + '"')) {
    throw new OperatorError("Check the project and account pin in wrangler.toml.");
  }
  let username;
  try {
    username = readFileSync(resolve(root, ".env.premium-user"), "utf8").trim();
  } catch {
    throw new OperatorError("Save just your Bubble username in backend/.env.premium-user.");
  }
  const email = usernameAddress(username);
  if (!email) throw new OperatorError("Invalid Bubble username.");
  return {email, hash};
}

function credential() {
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new OperatorError("Unset FIREBASE_AUTH_EMULATOR_HOST before using this live account tool.");
  }
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) return applicationDefault();
  // Use the pinned local Firebase CLI adapter. No passwords or private keys in the project.
  const modulePath = resolve(root, "dist/premium-cli/node_modules/firebase-tools/lib/auth.js");
  let cli;
  try { cli = require(modulePath); } catch {
    throw new OperatorError("Install the Firebase helper as described in docs/PREMIUM_TESTING.md.");
  }
  const login = cli.getGlobalDefaultAccount();
  if (!login?.tokens?.refresh_token) throw new OperatorError("Run the Firebase login command in docs/PREMIUM_TESTING.md.");
  return {getAccessToken: () => cli.getAccessToken(login.tokens.refresh_token, [])};
}

function checkAccount(record, target) {
  const digest = createHash("sha256").update(record.uid).digest("hex");
  if (record.email !== target.email || record.disabled || digest !== target.hash) {
    throw new OperatorError("The account is disabled or does not match the permitted Firebase user.");
  }
}

function active(claims, now) {
  const start = claims.bubbleTestPremiumStart;
  const end = claims.bubbleTestPremiumEnd;
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) &&
    start > 0 && start <= now && now < end && end - start <= duration;
}

async function execute(auth, target, command, now = Date.now()) {
  if (!commands.includes(command)) throw new OperatorError(usage);
  const record = await auth.getUserByEmail(target.email);
  checkAccount(record, target);
  const before = record.customClaims ?? {};
  const after = {...before};
  const paid = Number(before.bubblePremiumStart) > 0 && Number(before.bubblePremiumStart) <= now &&
    now < Number(before.bubblePremiumEnd);

  if (command === "enable" && !active(before, now)) {
    if (paid) throw new OperatorError("This account already has regular Premium. No test grant was added.");
    after.bubbleTestPremiumStart = now;
    after.bubbleTestPremiumEnd = now + duration;
  }
  if (command === "disable") {
    delete after.bubbleTestPremiumStart;
    delete after.bubbleTestPremiumEnd;
  }
  const changed = !isDeepStrictEqual(before, after);
  if (changed) {
    // setCustomUserClaims replaces the entire map. Refuse a stale write and
    // always verify the two test fields plus the unrelated claims afterwards.
    const current = await auth.getUser(record.uid);
    checkAccount(current, target);
    if (!isDeepStrictEqual(current.customClaims ?? {}, before)) {
      throw new OperatorError("Account claims changed during the check. Run status and retry.");
    }
    await auth.setCustomUserClaims(record.uid, after);
    const saved = await auth.getUser(record.uid);
    checkAccount(saved, target);
    if (!isDeepStrictEqual(saved.customClaims ?? {}, after)) {
      throw new OperatorError("Could not verify the update. Run status before retrying.");
    }
  }
  return {changed, paid, until:active(after, now) ? after.bubbleTestPremiumEnd : null};
}

async function main(args) {
  if (args.length > 1 || (args.length && !commands.includes(args[0]))) {
    if (args[0] === "--help") return console.log(usage);
    throw new OperatorError(usage);
  }
  const command = args[0] ?? "status";
  const target = settings();
  const app = initializeApp({projectId, credential:credential()});
  try {
    const result = await execute(getAuth(app), target, command);
    console.log("Bubble AI · Verified test account");
    console.log(result.until ? "Test Premium ON until " + new Date(result.until).toLocaleString("en-IN", {timeZoneName:"short"}) : "Test Premium OFF");
    if (result.paid) console.log("Regular Premium remains active.");
    if (command !== "status") console.log(result.changed ? "Verified in Firebase. Sign out of Bubble and sign back in to refresh access." : "No change needed.");
  } finally { await deleteApp(app); }
}

if (require.main === module) main(process.argv.slice(2)).catch(error => {
  // Avoid printing the Firebase response, local credentials or account data.
  console.error(error instanceof OperatorError ? error.message :
    "Firebase request failed. Check your admin login and permissions, then run status. " +
    (/^auth\/[a-z-]+$/.test(error?.code) ? error.code : ""));
  process.exitCode = 1;
});
module.exports = {execute, duration};
