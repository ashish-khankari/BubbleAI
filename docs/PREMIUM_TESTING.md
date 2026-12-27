# Testing Premium on your Bubble account

Open PowerShell on the configured computer and switch to the backend folder.

```powershell
Set-Location C:\dev\BubbleAI\backend
```

Run one command at a time.

| PowerShell command | Effect |
| --- | --- |
| `npm.cmd run premium -- status` | Reads the Firebase test grant without changing it. |
| `npm.cmd run premium -- enable` | Grants the verified account up to 30 days of test Premium. Repeating it while active keeps the same end time and counters. |
| `npm.cmd run premium -- disable` | Removes the two temporary claims. Any ordinary Premium access remains intact. |

After a change, sign out of Bubble and sign back in on each device you use for testing. Open **Account → Plan & usage** to check the actual role. The app and floating mic both use your Firebase sign-in. An older token can reflect the previous role until refreshed. [Firebase describes how claims reach signed-in clients](https://firebase.google.com/docs/auth/admin/custom-claims#propagate_custom_claims_to_the_client).

Your seven-day trial keeps running on its original clock. Disabling test Premium returns you to the active trial if time remains, or to Free if the trial has expired or never started. Testing before activation preserves eligibility. Test requests have separate counters but use the real AI service, so usage can incur API costs. Changes to tasks and reminders are real and follow your normal backup settings. No payment or renewal is created.

## Setup and recovery

The helper is installed on this PC. If the ignored build folder is cleared, reinstall it from the backend folder.

```powershell
npm.cmd install --prefix ./dist/premium-cli --no-save --no-audit --no-fund --ignore-scripts --omit=optional firebase-tools@14.27.0
```

If Firebase asks you to sign in again, run the following and choose the Google account with Firebase Authentication admin access for Bubble.

```powershell
node .\dist\premium-cli\node_modules\firebase-tools\lib\bin\firebase.js login --reauth
```

The script also supports existing Application Default Credentials through `GOOGLE_APPLICATION_CREDENTIALS`. Keep service account files outside the project. Never supply a Bubble password to this command.

The ignored file `backend/.env.premium-user` contains only your Bubble username. If it is missing, restore that username as a single line. The script and Worker both check the Firebase UID against the same SHA-256 pin in `backend/wrangler.toml`. Changing the username file cannot authorize a different account. A deleted and recreated login will have a different UID.

The temporary fields are `bubbleTestPremiumStart` and `bubbleTestPremiumEnd` in Firebase Authentication. The script preserves other custom claims. Use the terminal helper instead of editing the regular billing claims or Firestore documents.
