# Bubble AI — Android Voice-to-Task MVP

**Bubble AI** places a draggable floating voice bubble over every Android app. Tap the bubble while reading WhatsApp, Chrome, or YouTube, speak naturally (English-India, Hindi, Marathi, or mixed), and AI turns your speech into a clean to-do or updates an existing task in under 3 seconds — without leaving the app you are in.

> **Testing-only MVP (Android 10+ / API 29+).** Built for ~20 internal testers via APK or Google Play Internal Testing. Local SQLite storage only (no user accounts, no cloud database, no audio storage).

---

## Project Structure

```text
Bubble AI/
├── .gitignore                        # Ignores .env, secrets, build outputs, APKs
├── README.md                         # Setup, dev build, APK, backend deploy, mock mode
├── docs/
│   └── MANUAL_TEST_CHECKLIST.md      # 20 manual Android QA test cases
├── eval/
│   ├── test-sentences.json           # 60 labeled test sentences (EN/HI/MR/mixed, cmds, off-topic, injections, edge)
│   └── run-eval.ts                   # Automated pass/fail evaluation script
├── backend/                          # Framework-agnostic Node.js + TypeScript AI proxy
│   ├── src/
│   │   ├── schema.ts                 # Strict Zod request/response schemas + Gemini JSON schema
│   │   ├── prompt.ts                 # Hardened Gemini system prompt + untrusted transcript framing
│   │   ├── guardrails.ts             # Layered pre-checks & post-checks (task_id verification, anti-leakage)
│   │   ├── geminiClient.ts           # Low-cost Gemini REST client (gemini-3.5-flash-lite, 5s timeout)
│   │   ├── rateLimiter.ts            # Per-install-ID sliding window limiter (30/hr, 200/day)
│   │   ├── appCheck.ts               # Firebase App Check / Play Integrity token verifier
│   │   ├── handler.ts                # Core framework-agnostic handler (retry once on Zod failure, zero transcript logs)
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

1. **No API key in the app or in git:** `GEMINI_API_KEY` lives exclusively in Firebase Secret Manager (production) or gitignored `backend/.env` (local dev). Never put it in `mobile/`, `app.config.ts`, or `EXPO_PUBLIC_*` variables.
2. **No audio uploaded or stored:** Both the floating bubble (`BubbleSpeechController.kt`) and in-app voice capture (`expo-speech-recognition`) use Android's native `SpeechRecognizer`. Audio bytes are ignored and never written to disk or sent over the network.
3. **Zero server transcript logs:** `backend/src/handler.ts` logs only `{ ts, status, code, intent, latency_ms }` — never transcripts, task titles, or notes.
4. **Layered guardrails:** Client pre-check (empty / >300 chars) + offline guardrail keyword check + hardened Gemini prompt + strict Zod validation + server-side `task_id` existence verification + anti-leakage/anti-code post-checks.
5. **App attestation & rate limiting:** Production backend enforces Firebase App Check / Play Integrity tokens and limits each install ID to 30 requests/hour and 200 requests/day.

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

Set `EXPO_PUBLIC_BACKEND_URL`:
- **Android Emulator + local backend:** `EXPO_PUBLIC_BACKEND_URL=http://10.0.2.2:8787/parseVoice`
- **Physical Android device on same Wi-Fi:** `EXPO_PUBLIC_BACKEND_URL=http://<your-lan-ip>:8787/parseVoice`
- **Deployed Firebase Function:** `EXPO_PUBLIC_BACKEND_URL=https://asia-south1-<project>.cloudfunctions.net/parseVoice`
- **Mock Mode (no API key):** leave `EXPO_PUBLIC_BACKEND_URL=` blank.

---

## 5. Building an Expo Development Build (Not Expo Go)

Because Bubble AI includes a native Kotlin foreground service (`modules/bubble-overlay`) and `expo-speech-recognition`, it **cannot** run in Expo Go. Use an Expo Development Build:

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
