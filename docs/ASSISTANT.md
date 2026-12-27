# Bubble AI assistant

This describes the local Android and Cloudflare implementation. Publishing the Worker and distributing a new native build are separate release steps. The plan comparison shows indicative prices of ₹99 in India and US$4 elsewhere. No checkout or billing SDK is included.

## Access

| Tool | Guest per install | Free | Trial | Premium per period |
|---|---:|---:|---:|---:|
| AI voice commands | 3 | 0 | 7 per 24-hour trial day | 200 |
| Typed commands and shared text | 0 | 0 | 7 total | 30 |
| Follow-up setups | 0 | 0 | 5 total | 30 |
| Personal memory lookups | 0 | 0 | 5 total | 30 |
| Image imports | 0 | 0 | 3 total | 20 |
| Morning briefings | 0 | 0 | 1 per local day, 7 total | 1 per local day |
| Rescheduling previews | 0 | 0 | 3 total | 30 |

A signed-in user starts the trial from Plan & usage after reviewing the terms. One trial runs for 168 hours per Firebase UID. Sign-in and reinstall do not start another trial. The Worker verifies Firebase ID tokens and serializes reservations by user or guest installation. A usable preview consumes the allowance even when discarded. Rejections and model failures release reservations. Requests that time out after the server finishes may have used a credit. Stored preferences, follow-up schedules, alert choices and the briefing cache are device-local. Ordinary saved tasks use the existing backup system.

One voice command can create up to five tasks. Spoken requests that open a tool for review are charged to that tool when the user actually requests the AI result. Basic voice uses the Android speech service and asks for review. Availability, languages and connectivity depend on the installed provider. Switching to Basic never resubmits a prior recording.

## Release checks

1. Use a separate test Worker and test Firebase project before production rollout. Configure the project ID, existing Gemini secret, model names and the SQLite Durable Object migration in the Worker configuration. The mobile backend URL must end in `/parseVoice`. The same base serves `/parseAudio`, `/assist` and `/access`. Keep public deployment separate from local builds. Older apps have no account headers and would be treated as guests on this Worker. Coordinate the endpoint change with distribution.
2. A trusted server can set the Firebase custom claims `bubblePremiumStart` and `bubblePremiumEnd` as UTC epoch milliseconds for one monthly entitlement. Use a test identity and refresh its ID token to test Premium. Revoke or advance the claims through trusted administration. No device role switch grants access. Payment confirmation, subscription renewal, cancellation and refunds remain separate work.
3. Review the existing development integrity settings and enforce production abuse controls before opening to the public. Guest installation IDs alone cannot prevent fresh installations. Review the data retention and deletion policy for the usage ledger.
4. Run `npm run typecheck` and `npm test` in both backend and mobile. In backend run `npx wrangler deploy --dry-run --outdir dist/preview` then `node tests/worker-integration.cjs`. The latter uses ephemeral signing keys, a simulated Google key endpoint and fake AI responses. It checks the built Worker and ledger without sending user data.
5. Rebuild Android with the updated native modules and manifest. A JavaScript-only update cannot add the share destination, speech provider, account bridge or alarm receiver.

## Physical device acceptance

- From the task list open Your assistant. Tapping the mic uses the current voice mode. Long-press the floating mic over another app to open its tools. Verify consent refusal, silence, audio interruption, denied permissions and switching account mid-request. Confirm no draft auto-saves when review is required.
- Use the three guest samples, sign in, dismiss the invitation, start the trial in Account and reinstall. Check the same end time. Confirm each counter across both mics, including a batch, an AI error and a rejected request. Keep the phone offline through expiry. Verify manual tasks, Android voice where supported, normal reminders and backup controls.
- Approve a follow-up, test snooze and completion, then change its due date before the next check. Confirm only generic notification text is visible on a locked screen. Test with the app open, backgrounded, swiped away and after reboot. Android can delay inexact alarms. A force stop blocks scheduled work until the app is opened.
- Search for a task, ask a question and follow the cited task. Add a preference, switch off its use, edit it and forget it. Confirm another account cannot see the preference.
- Share a screenshot and a message via Android Share. Check the preview, incorrect dates, duplicate titles, deselection, cancellation and manual entry. Review a message in each supported language and a mixed-language recording.
- Enable an overview alert, open the daily briefing, listen and change a task. Verify the cache becomes stale. With no tasks due, expect no morning notification.
- Preview flexible late tasks. Verify bills, marked deadlines, high priorities and repeats stay put. Edit an item between preview and approval, verify conflict handling, then apply a fresh selection and undo it.
- With notifications enabled, check the opt-in trial alert, the last 48 hours on Tasks, and expiry. Confirm an approved local follow-up continues and no payment or automatic renewal occurs.
