# Bubble Android cloud setup

**Deployment status · 21 December 2026** — The default Firestore Native database is in Mumbai. The deployed rules matched `backend/firestore.rules` at verification. Anonymous, email and Google sign-in are enabled. Billing is off. Username recovery remains disabled. Existing Android binaries need an update for cloud backup.

Use the existing project `bubble-ai-6596c` and package `com.bubbleai.app`. The Android module reads the project ID and obtains short-lived Firebase credentials from the signed-in session. The existing `mobile/google-services.json` is sufficient. Keep passwords, tokens and service account files out of the repository and chat.

## Before distributing the app

1. Keep Anonymous, Google and Email/Password enabled in Authentication. Username accounts use the password provider.
2. In [Firestore Database](https://console.firebase.google.com/project/bubble-ai-6596c/firestore), check for an existing `(default)` database. If absent, create a Standard edition Firestore Native database in production mode. Mumbai (`asia-south1`) is a convenient choice for India if available. Confirm the [permanent location](https://firebase.google.com/docs/firestore/locations) first.
3. Review [firestore.rules](../backend/firestore.rules) alongside the current console rules. [Publishing rules](https://firebase.google.com/docs/firestore/security/get-started) replaces the current ruleset. Preserve other applications’ rules and ensure no broader match grants public access to the Bubble collections. Apply the reviewed file from the backend folder.

```powershell
Set-Location C:\dev\BubbleAI\backend
npx firebase-tools login
npx firebase-tools deploy --only firestore:rules --project bubble-ai-6596c
```

4. For username recovery, [Cloud Functions deployment requires Blaze](https://firebase.google.com/docs/functions/get-started). Review billing and set budget alerts before enabling it. Firestore backup works independently. With backend dependencies installed and Node 22, deploy only the recovery endpoint.

```powershell
npx firebase-tools deploy --only functions:bubble-ai-backend:usernameRecovery --project bubble-ai-6596c
```

5. Verify that the HTTPS endpoint in `asia-south1` is reachable for password resets while signed out. Code issuance checks a recent authenticated username session. Only the server can read or write the digest. Replacing or using a code invalidates the old one. Before public launch, review endpoint abuse limits, recovery failure handling and billing alerts.
6. Once the recovery endpoint is verified, set `EXPO_PUBLIC_USERNAME_RECOVERY=true` in the mobile build environment and rebuild to show recovery code actions. Leave it unset or false on Spark. Email reset links work independently.
7. Review and publish the updated privacy text served by the Worker and any static policy host. Build a new Android binary for the changed native authentication and launch code. Test with disposable accounts before release. See the [device checklist](MANUAL_TEST_CHECKLIST.md).

## What users can expect

- Guest tasks live in SQLite. Signing in attaches unowned guest rows to the account. Signing out hides that account’s rows and pauses its reminders until sign-in. Upgrades treat existing rows as belonging to the current signed-in user, or as guest tasks when signed out.
- [Plan rules](../mobile/src/domain/plans.ts) keep Guest local and enable automatic backup and restore for Free and Premium. The app currently assigns Free to members. Connect the verified active subscriber UID to `tierFor` in AuthContext when Play billing launches. The preview never grants Premium. Live cross-device sync remains planned.
- On a fresh install, sign-in checks for an existing backup and restores missing tasks before uploading local changes. Offline devices retry when connected. A pause or deletion stays in effect for that account on this installation, even after a tier change. Earlier installations with backup already set to off keep that setting because the old database cannot distinguish a pause from the previous default.
- Settings → Account → Restore missing tasks rechecks the saved copy and adds missing task IDs without replacing local edits or enabling backup. The account screen shows the task count on this phone. The backup timestamp describes the cloud copy, so it can predate the latest local edit.
- Back up & restore resumes a paused backup and merges the saved copy into this phone. Subsequent local changes upload while the main app is open and connected. Floating-bubble changes made while it is closed can upload when it reopens. Use the manual check to fetch changes from another phone. Reminders are scheduled locally subject to Android permissions.
- Each user gets a single snapshot at `bubbleBackups/{uid}`, capped at 900 KiB. This includes task details, notes, schedules and selected language and alert preferences. It excludes recordings, raw transcript fields, notification IDs, location, device permissions and credentials. The snapshot is readable by authorized project administrators. There is no end-to-end encryption or snapshot history.
- The last successful snapshot on each phone distinguishes new tasks from deletions. A concurrent edit survives a deletion. Two edits use the later device timestamp. Conflicting server versions trigger a retry on a later check. An oversized snapshot leaves the previous backup intact and displays a warning.
- Pause keeps the online copy. Delete backup removes it and keeps local tasks. Clear data signs out and removes all local accounts’ task data without erasing the cloud. Account deletion requires a recent login and removes the backup and recovery record before deleting the Firebase identity. If interrupted, retry deletion. Local tasks stay visible as guest tasks after successful deletion.
- Settings → Compare plans shows proposed features and prices. No checkout, purchase SDK, or paid access enforcement is included.

## Local integration tests

With dependencies installed in both projects, use Node 22.13+ and a compatible JDK. From `backend` run the following against a disposable demo project.

```powershell
npm run build
npx firebase-tools emulators:exec --only auth,firestore --project demo-bubble "node --experimental-sqlite ../mobile/modules/bubble-auth/tests/cloud.cjs"
```

This exercises the SQLite adapter, Firestore REST requests and rules, Firebase Auth and the recovery handler. It does not deploy resources or verify the production HTTPS gateway.
