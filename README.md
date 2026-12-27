# Bubble AI — Android Voice-to-Task MVP

**Bubble AI** places a draggable floating voice bubble over every Android app. Tap the bubble while reading WhatsApp, Chrome, or YouTube, speak naturally (English-India, Hindi, Marathi, or mixed), and AI turns your speech into a clean to-do or updates an existing task in under 3 seconds — without leaving the app you are in.

> **Testing-only MVP (Android 10+ / API 29+).** Built for ~20 internal testers via APK or Google Play Internal Testing. Firebase handles guest, Google, username and email identities. SQLite holds tasks offline. Guest tasks stay on the phone. On a fresh install, signing in enables automatic Firestore backup and restore by default. See [Firebase setup](docs/FIREBASE_SETUP.md) before distributing this build.

---

## Product planning

**The first Premium feature to test is follow-up on unfinished work.** A shop owner finishes a call, taps the floating mic and says, “Remind me tomorrow at 10 to collect the payment from Ravi.” If the task is still open, Bubble could ask “Did Ravi pay?” and offer **Paid**, **Remind me later** or **Stop follow-ups**.

**Already in the tester build** · Both microphones support English, Hindi, Marathi and mixed speech, corrections and up to five tasks in one command. Local reminders include repeat schedules and progressive alerts. The plan screen is a preview. Purchases and subscription quotas are disabled.

| Proposed features | What users could do |
|---|---|
| Follow-ups and personal memory | Track an open commitment across days. Ask what is still pending with Ravi. Review, edit or forget saved preferences. |
| Screenshot and message capture | Share a bill, ticket or selected WhatsApp message and check the extracted date and reminder before saving. |
| Morning briefing and smart rescheduling | Read or hear the day's priorities in a preferred language. Choose a new time for missed work from suggested openings. |
| Advanced repeats and family reminders | Schedule the last working day of each month or invite a family member to accept a shared reminder. |
| Widgets, live sync and personalization | Act from the home screen, keep devices in sync and choose illustrated landscapes, weather effects and completion celebrations. |

**Pricing experiment** · Test Premium at ₹99/month in India and US$4/month elsewhere. Start with 50 paying customers and track first renewals. At 500 subscribers paying ₹99 each, gross monthly billings would be ₹49,500 before fees, taxes and operating costs.

See the [feature roadmap and freemium plan](docs/PRODUCT_ROADMAP.md) for Guest, Free and Premium allowances, the proposed release order, trial and annual pricing, and AI cost estimates.

## Project Structure

```text
Bubble AI/
├── .gitignore                        # Ignores .env, secrets, build outputs, APKs
├── README.md                         # Setup, dev build, APK, backend deploy, mock mode
├── docs/
│   ├── PRODUCT_ROADMAP.md           # Feature priorities, subscriptions and cost estimates
│   └── MANUAL_TEST_CHECKLIST.md      # 20 manual Android QA test cases
├── eval/
│   ├── test-sentences.json           # 60 labeled test sentences (EN/HI/MR/mixed, cmds, off-topic, injections, edge)
│   └── run-eval.ts                   # Automated pass/fail evaluation script
├── backend/                          # Framework-agnostic Node.js + TypeScript AI proxy
│   ├── src/
│   │   ├── schema.ts                 # Strict Zod request/response schemas + Gemini JSON schema
│   │   ├── prompt.ts                 # Hardened Gemini system prompt + untrusted transcript framing
│   │   ├── guardrails.ts             # Layered pre-checks & post-checks (task_id verification, anti-leakage)
│   │   ├── geminiClient.ts           # Gemini REST client for text and audio
│   │   ├── rateLimiter.ts            # Per-install-ID sliding window limiter (30/hr, 200/day)
│   │   ├── appCheck.ts               # Firebase App Check / Play Integrity token verifier
│   │   ├── handler.ts                # Validates task responses and retries only text requests
│   │   ├── firebase.ts               # Firebase Cloud Functions (2nd Gen) HTTPS entry point
│   │   ├── worker.ts                 # Cloudflare Workers adapter (same core handler)
│   │   └── devServer.ts              # Local HTTP server for dev & eval runs
│   └── tests/backend.test.ts         # Backend unit tests
└── mobile/                           # Expo (Development Build) React Native TypeScript Android client
    ├── app.config.ts                 # Android minSdk 29, permissions, no API keys
    ├── eas.json                      # EAS Build profiles (development, tester-apk, play-internal)
    ├── plugins/withBubbleOverlay.js  # Expo Config Plugin (Manifest FGS specialUse|microphone, Boot/Action receivers)
    ├── modules/bubble-overlay/       # Custom Kotlin Expo Native Module
    │   ├── index.ts                  # Typed JS bridge + native events
    │   └── android/.../overlay/      # BubbleOverlayService, BubbleSpeechController, OEM battery helper, notifications
    ├── app/                          # Expo Router screens: index (Task List), onboarding, settings, battery-guide
    └── src/                          # SQLite db, computed stale engine, guardrails, mock parser, reminders, components
```

---

## Security & Privacy Rules (Enforced by Design)

1. Keep `GEMINI_API_KEY` in a Cloudflare Worker secret or a gitignored backend environment file. Never put it in the mobile app.
2. Both microphones use Android AudioRecord. After separate opt-in, Bubble sends up to 20 seconds of audio over HTTPS through the Worker to Gemini. Cancelling before upload discards the clip. Bubble keeps no audio files. Google processes requests under its Gemini API terms.
3. **Zero server transcript logs:** `backend/src/handler.ts` logs only `{ ts, status, code, intent, latency_ms }` — never transcripts, task titles, or notes.
4. The Worker checks the audio format and length, validates the returned transcript and task fields, and verifies referenced IDs. Clear new voice tasks auto-save after three seconds, or five seconds for a batch. Ambiguous results, matches with existing tasks and changes require confirmation.
5. The production Worker requires Firebase App Check on all four AI and access routes. Signed-in users also send a Firebase ID token. The main app and the floating mic obtain tokens through the same Android provider. Follow the [production release and monitoring guide](docs/PRODUCTION.md) before upgrading the Worker.

> **Key hygiene tip:** If an API key was ever pasted into chat, screenshots, or shell history during prototyping, rotate it in Google AI Studio before distributing tester APKs.

---

## Prerequisites

- **Node.js 20+** (tested with Node 22) and `npm`
- **Android Studio + Android SDK (API 35) + JDK 17** for local Expo Development Builds, **OR** an Expo account with **EAS CLI** (`npm install -g eas-cli`) for cloud APK builds
- **Firebase CLI** (`npm install -g firebase-tools`) for deploying the Cloud Function

---

## 1. Quick Start in Mock Mode (No API Key Required)

When `EXPO_PUBLIC_BACKEND_URL` is unset, Bubble AI runs completely locally using the rule-based parser in `mobile/src/domain/mockParser.ts` (including natural dates, multi-task creation, status/reschedule/delete targeting, ambiguity clarification, and guardrails).

```bash
cd mobile
npm install
# Leave EXPO_PUBLIC_BACKEND_URL empty (or omit mobile/.env)
```

Verify domain tests & TypeScript:

```bash
npm run typecheck
npm test
```

---

## 2. Running the Backend Locally

```bash
cd backend
npm install
cp .env.example .env
```

Edit `backend/.env` (gitignored!) and set your Gemini API key:

```env
GEMINI_API_KEY=<your-gemini-api-key>
GEMINI_MODEL=gemini-3.5-flash-lite
PORT=8787
ALLOW_UNVERIFIED_DEV=true
```

Run backend unit tests and start the local server:

```bash
npm run typecheck
npm test
npm run dev
```

The backend listens on `http://localhost:8787/parseVoice` (health check at `http://localhost:8787/health`).

### Running the 60-Sentence Evaluation Suite

From the repository root:

```bash
# Against the local backend (use --delay-ms 4500 on free-tier Gemini keys to stay under RPM limits):
npx tsx eval/run-eval.ts --url http://localhost:8787/parseVoice --delay-ms 4500

# Against a deployed Firebase Function:
BACKEND_URL=https://asia-south1-<your-project>.cloudfunctions.net/parseVoice npx tsx eval/run-eval.ts

# Against the local Mock Mode parser (offline, zero API key):
npx tsx eval/run-eval.ts --mock
```

---

## 3. Deploying the Firebase Cloud Function

1. Create a Firebase project (Blaze plan required for 2nd Gen Cloud Functions & Secret Manager) and link it:

```bash
cd backend
cp .firebaserc.example .firebaserc
# Edit .firebaserc with your Firebase project ID
firebase login
```

2. Store the Gemini API key in Firebase Secret Manager (never in code or `.env` during deploy):

```bash
firebase functions:secrets:set GEMINI_API_KEY
```

3. Deploy `parseVoice` to `asia-south1` (Mumbai):

```bash
npm run build
firebase deploy --only functions
```

4. **Enable Play Integrity / Firebase App Check (Production Protection):**
   - In Firebase Console → **App Check**, register your Android package `com.bubbleai.app` using the **Play Integrity** provider (add your release / Play Internal Testing SHA-256 signing fingerprint).
   - Ensure `ALLOW_UNVERIFIED_DEV` is unset or `"false"` in your Firebase Function runtime environment so requests without a valid App Check / Play Integrity token receive `401 Unauthorized`.
   - In the mobile app, register your `@react-native-firebase/app-check` token provider via `registerAppIntegrityProvider()` in `mobile/src/services/appIntegrity.ts`.

### Moving to Cloudflare Workers (Optional)

Because `backend/src/handler.ts` is framework-agnostic (standard Fetch API + Web `TextEncoder` + Zod), you can deploy `backend/src/worker.ts` directly with Wrangler (`wrangler secret put GEMINI_API_KEY` + `wrangler deploy`) without rewriting any parsing, guardrail, or rate-limiting logic.

---

## 4. Connecting the Mobile App to the Backend

Create `mobile/.env` (gitignored) from `mobile/.env.example`:

```bash
cd mobile
cp .env.example .env
```

For Android AI voice, point `EXPO_PUBLIC_BACKEND_URL` to the HTTPS Worker URL ending in `/parseVoice`. The app uses the sibling `/parseAudio` route for both microphones. The Worker defaults to `gemini-3.1-flash-lite` for audio and `gemini-3.5-flash-lite` for text. Set `GEMINI_AUDIO_MODEL` and `GEMINI_MODEL` separately to change these choices.

Enable **Settings → AI voice** or accept the disclosure at first use. Android microphone permission is also required. The recorder stops after a pause, at 20 seconds, or when the user taps Finish. The normal online flow uses one Gemini request for the transcript and task suggestions. The floating bubble saves directly to the same SQLite database and schedules Android alarms from the overlay process even after a swipe from Recents. Undo is available for five seconds. Editing the transcript or choosing between possible matches may send a follow-up text request. If Gemini cannot respond, the user can retry or enter the task manually. Bubble does not queue recordings or transcripts for later submission.

The floating mic requires overlay permission and an enabled foreground service. Notification permission and exact alarm access control reminder delivery. Android Force stop suspends the app until it is opened again. Some device battery managers can also block service recovery.

The following endpoints support text development only.
- **Android Emulator + local backend:** `EXPO_PUBLIC_BACKEND_URL=http://10.0.2.2:8787/parseVoice`
- **Physical Android device on same Wi-Fi:** `EXPO_PUBLIC_BACKEND_URL=http://<your-lan-ip>:8787/parseVoice`
- **Deployed Firebase Function:** `EXPO_PUBLIC_BACKEND_URL=https://asia-south1-<project>.cloudfunctions.net/parseVoice`
- Leaving the URL blank disables cloud parsing. The manual task editor remains available.

---

## 5. Building an Expo Development Build (Not Expo Go)

Because Bubble AI includes a native Kotlin foreground service (`modules/bubble-overlay`) and a native microphone recorder, it **cannot** run in Expo Go. Use an Expo Development Build:

### Option A: Local Android Build (Android Studio / USB device or Emulator)

```bash
cd mobile
npm install
npx expo prebuild --platform android --clean
npx expo run:android
```

In a second terminal (if needed):

```bash
npx expo start --dev-client
```

### Option B: Cloud APK Build via EAS (Recommended for 20 Testers)

```bash
cd mobile
eas login
eas build:configure

# Development build APK (with dev client):
eas build --profile development --platform android

# Standalone Tester APK (installable directly on testers' Android 10+ phones):
eas build --profile tester-apk --platform android

# Google Play Internal Testing AAB:
eas build --profile play-internal --platform android
```

To inject `EXPO_PUBLIC_BACKEND_URL` into EAS builds without committing it:

```bash
eas env:create --name EXPO_PUBLIC_BACKEND_URL --value "https://asia-south1-<project>.cloudfunctions.net/parseVoice" --environment preview
```

### Building a Release APK Locally via Gradle

```bash
cd mobile
npx expo prebuild --platform android
cd android
./gradlew assembleRelease
# Output APK: mobile/android/app/build/outputs/apk/release/app-release.apk
```

---

## Manual QA

See [docs/MANUAL_TEST_CHECKLIST.md](./docs/MANUAL_TEST_CHECKLIST.md) for the full 20-case Android tester checklist covering permissions, offline reliability, WhatsApp/Chrome/YouTube overlay usage, screen off/on survival, and stale task revival.

### Android sign-in

Enable Anonymous, Google and Email/Password in Firebase. Register the SHA-1 fingerprints for the debug, EAS tester and Play app signing certificates. Download the refreshed Android client config. Its web OAuth client ID becomes `default_web_client_id` during Gradle resource processing. A native rebuild is required.

The local Expo module `modules/bubble-auth` uses Android Credential Manager and Firebase Authentication. Its Java library isolates Firebase Auth 25 from Expo 52’s older Kotlin compiler. The SDK stores the session. Neither the app database nor the voice Worker receives passwords or Firebase tokens. Guest tasks join the signed-in account. Signing out hides that account’s tasks and pauses its alerts. On a fresh install, sign-in checks for missing cloud tasks before uploading local changes. Bubble remembers a backup pause for that account on that phone. Settings → Compare plans is a preview. Purchases and subscription quotas are disabled.

Username accounts use the same Firebase password provider. The app normalizes the name, then encodes it into a non-deliverable `u1-…@username.bubble.invalid` identifier. This format is reversible and must stay stable across app versions. The UI hides the internal address and skips email verification. Users can generate a one-time recovery code from Account and keep it outside the app. The recovery function must be deployed first. Use the Firebase UID for future entitlements, and never treat a username as a verified email.

### Firebase Analytics on Android

Place the Firebase Android client configuration for `com.bubbleai.app` at `mobile/google-services.json`. The file is ignored by Git and included in the local EAS upload. A fresh checkout needs its own copy. Never substitute a service account key.

Expo prebuild copies this file into the generated Android app module. The `withFirebaseAnalytics` plugin pins Google Services and imports Analytics through the Firebase BoM. Analytics and Crashlytics sharing is off by default. Users can enable it under Activity & diagnostics. Custom events contain fixed names and counts. Advertising ID collection and ad personalization are disabled.

To check the configuration locally, run `./gradlew :app:processDebugGoogleServices :app:processReleaseGoogleServices` in `mobile/android` after prebuild. A new native build is required to test Analytics delivery.

### Android reminder styles

In **Settings → Reminders**, choose Smart, Gentle, Standard, Important, Voice or Silent. Smart uses the priority and category returned by the existing AI request. Explicit priority takes precedence. Normal health and bill tasks use Important, errands use Gentle, and other tasks use Standard. Override this in either voice preview or the task editor. Voice is opt-in and can read the title aloud while locked. It requires an offline voice installed for the selected language. If unavailable, the notification chime remains.

With progressive alerts enabled, the default sequence is a 15-minute heads-up, a 5-minute warning, a due-time ringtone and two follow-ups at 5 and 15 minutes overdue. Explicit advance times replace both early warnings. Gentle and Silent skip extra stages. Dismissing a due reminder cancels its follow-ups. Done, Snooze and Reschedule replace or cancel the old alarm schedule.

The Android receiver runs in the overlay process. Notification channels play bundled Sunrise, Breeze or Orbit sounds. Standard and Important sound files last 10 and 30 seconds respectively. Device settings can shorten or mute playback. Android's notification sound settings let users replace the channel sound. Floating cards need overlay permission and an unlocked screen. Notification permission, exact alarm access, Do Not Disturb and device battery policies affect delivery. Force stop suspends the app until user interaction. Use **Send test alert** on a fresh native build and the [device checklist](docs/MANUAL_TEST_CHECKLIST.md).
