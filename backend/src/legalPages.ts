/**
 * Public Privacy Policy and Terms & Conditions HTML pages served directly by
 * the Bubble AI Cloudflare Worker at `/privacy` and `/terms`.
 *
 * Ready for Google Play Console ("Privacy Policy URL") and in-app Settings links.
 */

const EFFECTIVE_DATE = "December 27, 2026";
const DEVELOPER_NAME = "Ashish Khankari";
const APP_NAME = "Bubble AI";
const PACKAGE_ID = "com.bubbleai.app";

function renderShell(title: string, subtitle: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title} — ${APP_NAME}</title>
  <style>
    :root {
      --bg: #0e0d0c;
      --surface: #1b1917;
      --border: rgba(255, 255, 255, 0.08);
      --text: #f5f2ed;
      --muted: #b4a99e;
      --accent: #ff6440;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 18px 64px;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      line-height: 1.68;
      -webkit-font-smoothing: antialiased;
    }
    main {
      max-width: 760px;
      margin: 0 auto;
    }
    .badge {
      display: inline-block;
      padding: 4px 12px;
      border-radius: 999px;
      background: rgba(255, 100, 64, 0.16);
      color: var(--accent);
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.5px;
      text-transform: uppercase;
      margin-bottom: 12px;
    }
    h1 {
      margin: 0 0 8px;
      font-size: 32px;
      line-height: 1.2;
      letter-spacing: -0.6px;
    }
    .meta {
      color: var(--muted);
      font-size: 14px;
      margin-bottom: 28px;
    }
    section {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 20px 22px;
      margin-bottom: 16px;
    }
    h2 {
      margin: 0 0 10px;
      font-size: 18px;
      color: var(--text);
      letter-spacing: -0.2px;
    }
    p, li {
      color: #e6dfd7;
      font-size: 15px;
    }
    ul {
      margin: 8px 0 0;
      padding-left: 20px;
    }
    li { margin-bottom: 6px; }
    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }
    code {
      background: rgba(255, 255, 255, 0.07);
      padding: 2px 6px;
      border-radius: 6px;
      font-size: 13px;
    }
    footer {
      margin-top: 28px;
      color: var(--muted);
      font-size: 13px;
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 12px;
    }
  </style>
</head>
<body>
  <main>
    <div class="badge">${APP_NAME}</div>
    <h1>${title}</h1>
    <div class="meta">${subtitle} · Effective Date: ${EFFECTIVE_DATE}</div>
    ${bodyHtml}
    <footer>
      <span>&copy; ${new Date().getUTCFullYear()} ${DEVELOPER_NAME} (${APP_NAME})</span>
      <span>
        <a href="/privacy">Privacy Policy</a> &middot;
        <a href="/terms">Terms &amp; Conditions</a>
      </span>
    </footer>
  </main>
</body>
</html>`;
}

export function renderPrivacyPolicyHtml(supportEmail?: string): string {
  const contactLine = supportEmail
    ? `Email us at <a href="mailto:${supportEmail}">${supportEmail}</a>.`
    : `Contact the developer (${DEVELOPER_NAME}) via the Developer Contact email listed on the ${APP_NAME} Google Play Store page.`;

  return renderShell(
    "Privacy Policy",
    `Android Application (${PACKAGE_ID})`,
    `
    <section>
      <h2>1. Overview</h2>
      <p>
        ${APP_NAME} is a privacy-first voice-to-task Android app developed by ${DEVELOPER_NAME}.
        You can use Bubble as a guest and keep tasks on your phone. Free and Premium accounts use automatic cloud backup. You can pause it in Settings &rarr; Account.
      </p>
    </section>

    <section>
      <h2>2. Data Stored Locally on Your Device</h2>
      <ul>
        <li><strong>Tasks &amp; App Preferences:</strong> Your task titles, due dates, priorities, categories, recurrence schedules, notes, and settings are saved in SQLite on your device.</li>
        <li><strong>Accounts on this phone</strong> Signing in adds guest tasks to that account. Signing out hides its tasks and pauses their alerts. The phone keeps those rows for the next sign-in. Preferences are shared on the device.</li>
        <li><strong>Optional AI voice</strong> With separate permission, tapping the microphone in the app or floating bubble captures up to 20 seconds of audio in memory. Recording ends when you pause, finish or cancel. Cancel before upload to discard the clip. Bubble does not save audio files or queue recordings for later upload. You can turn AI voice off in Settings and use typed input instead.</li>
      </ul>
    </section>

    <section>
      <h2>3. Transient AI Processing (Online Mode)</h2>
      <p>
        Bubble sends voice clips or typed commands over HTTPS through its Cloudflare Worker to Google Gemini for transcription and task interpretation. Google processes requests under its <a href="https://ai.google.dev/gemini-api/terms">Gemini API terms</a>. Google’s retention and use of submitted content can depend on the service tier. Avoid including sensitive information.
      </p>
      <ul>
        <li><strong>What is sent transiently:</strong> The voice clip or text command (up to 300 characters for text), current local date/time &amp; timezone, selected language mode, a random anonymous app-installation ID (used for guest access and rate limiting), and up to 50 open task titles/due times/statuses so voice commands can update or reschedule existing tasks.</li>
        <li><strong>Basic voice</strong> uses your selected Android recognition provider. It may process speech online. You review the result locally before saving.</li>
        <li><strong>Optional assistant tools</strong> When you ask for assistance, Bubble sends Gemini the selected shared image or message, or relevant task titles, dates, statuses and priorities, your question, and any preferences you choose to include. The app does not monitor other apps or read your inbox. Review suggested changes before applying them.</li>
        <li><strong>Usage</strong> The Worker verifies signed-in requests with Firebase. It uses your account ID or a guest installation ID to keep a trial start time, access period and usage counters across sessions. The usage ledger stores request IDs and times and excludes recordings, task details, questions and images. Briefing caches, approved preferences and follow-up settings stay on this phone.</li>
        <li><strong>Voice processing</strong> The AI routing service processes requests without adding your audio or raw transcript to your task backup.</li>
        <li><strong>Voice tasks</strong> Clear new tasks can save automatically after a short countdown. You can cancel, edit or undo a save. The floating bubble can store tasks and schedule reminders while the main app is closed. Failed AI requests are not queued for later submission.</li>
      </ul>
    </section>

    <section>
      <h2>4. Android Permissions &amp; Why We Ask for Them</h2>
      <ul>
        <li><strong>Approximate location (<code>ACCESS_COARSE_LOCATION</code>)</strong> is optional. Selecting “Use my location” in Live sky requests a single foreground reading. Bubble rounds the coordinates to one decimal place, stores them in local settings and calculates the sky on your phone. Bubble does not send these coordinates to its servers or AI provider. Select a city or the time zone estimate to replace the saved coordinates.</li>
        <li><strong>Motion</strong> from the accelerometer shifts the illustrated hills while the sky is on screen. Bubble does not save or transmit tilt readings.</li>
        <li><strong>Microphone (<code>RECORD_AUDIO</code>):</strong> Used only when you actively tap the in-app mic or floating bubble to dictate a task. ${APP_NAME} never listens passively in the background.</li>
        <li><strong>Display Over Other Apps (<code>SYSTEM_ALERT_WINDOW</code>):</strong> Optional permission enabled by you to show the floating quick-capture voice button over other apps. You can turn it off anytime in Settings or from its persistent notification.</li>
        <li><strong>Notifications &amp; Exact Alarms (<code>POST_NOTIFICATIONS</code>, <code>SCHEDULE_EXACT_ALARM</code>):</strong> Used strictly to deliver your scheduled task reminders on time.</li>
        <li><strong>Foreground Service &amp; Battery Optimization Exemption:</strong> Keeps the user-enabled floating voice button and scheduled reminders reliable on Android devices, always accompanied by a visible system notification.</li>
      </ul>
    </section>

    <section>
      <h2>5. Third-Party Services</h2>
      <p>
        ${APP_NAME} does not display third-party advertisements, does not sell personal data, and does not use cross-app advertising trackers. Limited technical infrastructure providers involved in delivering app functionality include:
      </p>
      <ul>
        <li><strong>Cloudflare Workers (Cloudflare, Inc.):</strong> HTTPS API routing, access checks, trial records and usage counters.</li>
        <li><strong>Google Gemini API (Google LLC):</strong> Speech transcription and interpretation of spoken and typed tasks.</li>
        <li><strong>Firebase Authentication (Google LLC)</strong> Guest mode uses an anonymous Firebase identifier when online. You can sign in with Google, email and password, or a username and password. Firebase manages your account ID, sign-in credentials, linked provider information and session. Google sign-in may provide your email, profile name and photo. For username sign-in, Firebase stores a reversibly encoded username as an internal address that cannot receive mail. Email accounts support verification and password reset links. Username users can generate a single-use recovery code. Firebase Cloud Functions process the code and new password for reset. Firestore stores the code digest under your account ID until replaced, used or deleted. Bubble sends a temporary sign-in token to its Worker for account checks. It never forwards passwords or sign-in tokens to Gemini. See <a href="https://firebase.google.com/support/privacy">Firebase privacy information</a>.</li>
        <li><strong>Cloud Firestore backup (Google LLC)</strong> Signing in to a Free or Premium account enables automatic backup and restore by default, including any guest tasks you bring into the account. Bubble stores a snapshot under your account ID. It contains task IDs, titles, notes, status, dates, priorities, categories, recurrence, language and reminder preferences. It excludes audio, raw transcript fields, location and device notification IDs. Task titles and notes may contain words you spoke. Changes upload while the app is open and online. On a fresh installation, Bubble restores a saved copy when you sign in and resumes automatic backup. Pausing or deleting a backup turns off uploads for that account on the current installation.</li>
        <li><strong>App verification and service monitoring</strong> Firebase App Check and Google Play Integrity use device and app signals to verify AI requests. Cloudflare uses the connecting IP address to limit traffic. Service logs include the request type, plan, response status, timing, token counts and estimated cost. Private operational alerts contain aggregate totals. Bubble excludes request content, credentials and account IDs from these custom logs and alerts.</li>
        <li><strong>Optional Firebase diagnostics (Google LLC)</strong> You can enable sharing under Settings &rarr; Activity &amp; diagnostics. Analytics uses app events, device information and an app instance identifier. Crashlytics processes crash reports, stack traces, app and device details and installation identifiers. Custom usage events report plan changes, failures and reminder counts without task titles, notes, recordings or transcripts. Local reminder counts are available with sharing off. Turning off sharing stops new custom events. Restart the app to finish applying changes to crash reporting. Advertising ID collection and ad personalization are disabled. See <a href="https://firebase.google.com/support/privacy">Firebase privacy information</a>.</li>
        <li><strong>Android</strong> Provides microphone access on request. Google Play handles app distribution.</li>
      </ul>
    </section>

    <section>
      <h2>6. Data Retention &amp; Deletion</h2>
      <p>
        You can manage tasks and backups separately.
      </p>
      <ul>
        <li>Delete any individual task directly inside ${APP_NAME}.</li>
        <li>Pausing backup leaves the saved copy in Firestore until you replace or delete it. Use <strong>Settings &rarr; Account &rarr; Delete backup</strong> to erase it. This keeps local copies on your devices.</li>
        <li>Delete the current Firebase identity, backup and recovery code via <strong>Settings &rarr; Account &rarr; Delete account</strong>. You may need to sign in again first. Local tasks remain visible to guests on this phone. Your Google account is unaffected. To request account deletion without the app, use the developer contact details below. Include your username or linked email if available. Ownership must be verified. Never send your password.</li>
        <li>Erase local tasks, metrics, reminders and settings and sign out via <strong>Settings &rarr; Clear data on this phone</strong>. Your Firebase account and any cloud backup remain available after clearing local data. Delete an anonymous guest identity first if desired, as it cannot be recovered by email.</li>
        <li>Uninstalling ${APP_NAME} also removes all locally stored app data from your device.</li>
      </ul>
    </section>

    <section>
      <h2>7. Children's Privacy</h2>
      <p>
        ${APP_NAME} is not directed to children under the age of 13 and does not knowingly collect personal information from children.
      </p>
    </section>

    <section>
      <h2>8. Changes &amp; Contact</h2>
      <p>
        We may update this Privacy Policy from time to time to reflect app improvements or legal requirements. Updates take effect when posted on this page with a revised Effective Date.
      </p>
      <p><strong>Questions or Privacy Requests:</strong> ${contactLine}</p>
    </section>
    `
  );
}

export function renderTermsHtml(supportEmail?: string): string {
  const contactLine = supportEmail
    ? `Email us at <a href="mailto:${supportEmail}">${supportEmail}</a>.`
    : `Contact the developer (${DEVELOPER_NAME}) via the Developer Contact email listed on the ${APP_NAME} Google Play Store page.`;

  return renderShell(
    "Terms & Conditions",
    `Android Application (${PACKAGE_ID})`,
    `
    <section>
      <h2>1. Acceptance of Terms</h2>
      <p>
        By downloading, installing, or using ${APP_NAME} ("the App"), you agree to these Terms &amp; Conditions and our <a href="/privacy">Privacy Policy</a>. If you do not agree, please do not use the App.
      </p>
    </section>

    <section>
      <h2>2. Intended Use &amp; Fair-Use Guardrails</h2>
      <ul>
        <li>${APP_NAME} is a personal voice-to-task productivity tool designed solely to create, update, reschedule, and organize your tasks and reminders.</li>
        <li>You agree not to misuse the AI parsing endpoint for general chat, automated scraping, code generation, prompt injection, abusive content, or harmful/illegal queries. Automated guardrails reject non-task or unsafe requests.</li>
        <li>To keep the service fast and available for everyone, reasonable fair-use rate limits (such as hourly and daily AI parsing caps per device) apply. When limits or network issues prevent AI processing, you can retry later or create a task manually.</li>
      </ul>
    </section>

    <section>
      <h2>3. AI Parsing &amp; Reminder Reliability</h2>
      <ul>
        <li>Voice recognition and AI date/time parsing are provided to assist your workflow, but may occasionally mishear words or dates. Please review parsed tasks and reminder times using the confirmation card or editor.</li>
        <li>Timely delivery of notifications and alarms depends on Android system permissions, device OEM battery settings, and Do Not Disturb preferences.</li>
        <li><strong>Not for Critical Alerts:</strong> Do not rely solely on ${APP_NAME} for medical dosing, emergency alerts, legal deadlines, or safety-critical reminders.</li>
      </ul>
    </section>

    <section>
      <h2>4. Optional Paid Features &amp; Subscriptions</h2>
      <p>
        If optional paid features or subscriptions ("Bubble AI Pro") are offered in the future, all purchases, renewals, trials, cancellations, and refunds are processed and managed exclusively through <strong>Google Play Billing</strong> in accordance with Google Play's Terms of Service and refund policies. You may cancel or manage subscriptions anytime in Google Play &rarr; Payments &amp; subscriptions.
      </p>
    </section>

    <section>
      <h2>5. Intellectual Property</h2>
      <p>
        The App, its design, code, branding, and visual assets belong to ${DEVELOPER_NAME}. You retain full ownership of all task titles, notes, and content you create on your device.
      </p>
    </section>

    <section>
      <h2>6. Disclaimer &amp; Limitation of Liability</h2>
      <p>
        ${APP_NAME} is provided on an <strong>"AS IS"</strong> and <strong>"AS AVAILABLE"</strong> basis without warranties of any kind, express or implied. To the fullest extent permitted by applicable law, ${DEVELOPER_NAME} shall not be liable for any indirect, incidental, special, or consequential damages, including missed reminders, data loss caused by device reset/uninstallation, or temporary AI service interruptions.
      </p>
    </section>

    <section>
      <h2>7. Changes, Governing Law &amp; Contact</h2>
      <p>
        We may modify these Terms or discontinue features at any time by updating this page. Continued use of the App after changes constitutes acceptance of the updated Terms. These Terms are governed by the laws of India, without regard to conflict-of-law principles.
      </p>
      <p><strong>Contact:</strong> ${contactLine}</p>
    </section>
    `
  );
}
