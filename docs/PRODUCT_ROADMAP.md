# Bubble AI · Feature roadmap and freemium plan

> The [assistant implementation and release checklist](ASSISTANT.md) supersedes the earlier AI quotas and feature proposals below. The seven-day trial is opt-in. Payment integration remains deferred.

**Scope** · Android tester build and proposed subscription experiments. The app calls the paid tier **Premium**. Earlier estimates below use **Pro** for the same tier.

Launch the current experience free. Let people capture a task in the language they speak before asking them to create an account. Keep reliable reminders, multilingual accuracy and corrections available to everyone. Give people reasons to upgrade through higher usage, planning, personalization and automation.

| Decision | Position |
|---|---|
| Billing | **Chosen.** Direct Google Play Billing for Premium. Purchases and subscription quotas are disabled in the tester build. |
| India | **Recommended for testing.** ₹99/month. The original ₹79/month remains a possible introductory price. |
| Other countries | **Target.** US$4/month, with local prices reviewed in Play Console. |
| Free voice quota | Basic speech and manual tasks remain free. A signed-in user may activate 7 AI voice commands per trial day for seven days. |
| Accounts | **Implemented locally.** Guest access, Google, username/password and email/password sign-in. Device testing and rollout pending. |
| Release status | The Cloudflare voice and text routes and Firestore backup rules are deployed. Accounts, backup and the plan preview await Android rollout. Username recovery remains disabled until the function is deployed. Quota enforcement and Google Play Billing remain pending. |

## 1. Current product and release checks

| Priority | Available in the tester codebase | What still needs testing |
|---|---|---|
| Essential | In-app and floating microphones use Gemini for speech and task extraction. English, Hindi, Marathi, Romanized input and mixed speech are supported. | Test real regional accents, noisy rooms, names, dates, numbers and switches between languages. |
| Essential | Local reminders, recurrence, advance alerts and Android background scheduling. | Test after reboot, screen lock, app dismissal and battery restrictions on multiple manufacturers’ phones. |
| Essential | In-sentence corrections and short follow-ups to a recently confirmed task. Ambiguous targets prompt a choice. | Verify that corrections preserve the intended date and never modify an unrelated task. |
| High | Up to five independent tasks in one command, with separate times and advance alerts. | Check every action and time, including a shared date across languages. |
| Experience | List-based task views, animated onboarding, focus view and a live sky with real-time sun and moon movement. | Check motion, readability, battery use and accessibility on older phones. Weather and custom landscapes are still planned. |

**Voice privacy and review.** The user opts in separately before sending audio. Bubble captures up to 20 seconds in memory and sends the clip through the Worker to Gemini. Bubble keeps no audio file or offline audio queue. Users can review and correct the transcript before saving. Clear new voice tasks auto-save in three seconds, or five for a batch. The countdown allows cancellation and editing. Undo lasts five seconds. Changes, uncertain results and typed commands need confirmation. The Android overlay saves directly to SQLite and schedules reminders while the main app is closed. Failed AI requests require a retry or manual entry.

Synthetic clips demonstrated the main flow, but tests also revealed missed words and incorrect times. Keep review available and use the [Android test checklist](MANUAL_TEST_CHECKLIST.md) before a wider release. Track task, date and time accuracy separately from transcription accuracy.

## 2. Proposed plan comparison

All allowances below are **per month** unless marked otherwise. These are product targets for testing. The current Worker’s per-install request limits are technical safeguards and do not implement subscription quotas.

| Feature | Guest | Free account | Pro |
|---|---|---|---|
| Manual tasks, lists and local reminders | Unlimited | Unlimited | Unlimited |
| Floating bubble, in-app mic and multilingual AI quality | Same quality | Same quality | Same quality |
| Voice corrections | Included | Included | Included |
| Multiple tasks per command | Try during introduction | Limited trial | Up to five per command |
| Follow-ups on open commitments and personal memory | — | Limited trial | Included with user approval |
| Voice commands | 10 introductory, once | 30 | 200 |
| Typed AI requests | — | 2 | 30 |
| Screenshot to task | — | 2 | 20 |
| AI task breakdowns | — | — | 10 |
| Morning briefing and evening reflection | — | — | Daily |
| Live sky | Included | Included | Included |
| Home screen widgets | — | Basic | Advanced |
| Completion celebrations | Basic | Basic | Personalized |
| Automatic backup and restore | Local only | On by default | On by default |
| Live cross-device sync | — | — | Planned |
| Basic repeat schedules | Included | Included | Included |
| Smart rescheduling, advanced repeats, habits and location reminders | — | — | Planned |
| Shared-message import, spoken responses and reminder escalation | — | — | Planned |
| Weather animations and custom landscapes | — | — | Planned |

**Quota policy to test.** Count a successful voice capture once even if it creates several tasks. Let people edit fields, see existing tasks and receive scheduled reminders after they reach the AI limit. Decide how to treat corrections, failed requests and repeat attempts before publishing plan terms. Track the actual API spend even for calls that do not consume a customer credit.

The tester build already supports batch capture across plans. Test whether a Free trial of batch capture helps conversion or hurts repeat use before restricting it. Trial counts remain open. Keep standard alerts and existing progressive reminders available to everyone.

An earlier idea offered 20 extra welcome commands. Choose either that offer or the guest allowance for the first experiment. Avoid stacking both by default. The earlier 10 free and 100 Pro commands **per day** were dropped because heavy use could exceed subscription revenue.

## 3. Feature backlog and suggested release order

### First Premium experiment

Start with Indian small-business owners and professionals who make commitments on calls and WhatsApp. Test one complete workflow in Marathi, Hindi, English and mixed speech.

1. **Capture.** After a call, say “Send Ravi the invoice at 4 today and follow up on the payment Friday at 10.” Check that both microphones create two tasks with the right dates.
2. **Follow through.** If the Friday task is still open, ask “Did Ravi pay?” Offer **Paid**, **Remind me later** and **Stop follow-ups**. Let the user choose a follow-up schedule and quiet hours. Stop on completion or opt-out. Existing progressive alerts only cover the minutes around a due time.
3. **Recall.** Let the user ask “What’s still pending with Ravi?” Show the matching tasks and ask for clarification if two people share a name. Ask before remembering preferences such as preferred call hours. Give the user controls to inspect, edit and forget them.

### Suggested release order

First verify voice accuracy, multi-task capture and reminder delivery on real devices. Test the illustrated interface for readability. Pilot follow-ups and screenshot capture before charging. Add Google Play Billing once testers return to use those features. Expand into memory and daily planning after the pilot.

| Phase | Priority | Feature | User experience |
|---|---|---|---|
| 1 · Free launch | Essential | Reliability | Capture a task from either mic, correct it in the same language and receive the reminder on time. |
| 2 · Pilot | Essential for paid plans | Account and backup checks | Verify guest task migration and automatic restore after reinstall. Add remaining AI usage to the account view. |
| 2 · Pilot | High | Follow-ups on unfinished work | Track an unpaid invoice or promised callback over several days with a clear way to stop. |
| 2 · Pilot | High | Screenshot to task | Share a bill, ticket, chat screenshot or appointment. Review extracted tasks, dates and alerts before saving. |
| 3 · Pro launch | High | Google Play subscriptions | See local pricing and renewal terms, subscribe, restore access and manage or cancel through Play. |
| 3 · Pro launch | High | Home screen widgets | See today’s tasks and launch voice capture. Advanced widgets could add filters and quick actions. |
| 3 · Pro launch | High | WhatsApp and shared-message import | Share selected text through Android’s share menu. Bubble only receives what the user chooses to share. |
| 4 · Daily planning | High | Conversational memory | Ask about past and open commitments. Inspect, edit or forget explicitly saved preferences. |
| 4 · Daily planning | High | Morning briefing | Read or listen to a short summary of priorities, overdue work and upcoming deadlines in the preferred language. |
| 4 · Daily planning | High | Smart rescheduling | Suggest free times around existing tasks and approved working hours. Wait for approval before moving a deadline. |
| 4 · Daily planning | High | Advanced repeats | Support “every second Tuesday” and “the last working day of each month.” Preview the next dates before saving. |
| 4 · Daily planning | High | Evening reflection | Summarize completed tasks and let the user choose what to carry forward. |
| 4 · Daily planning | High | AI task breakdown | Turn a large goal into an editable list of smaller steps. |
| 4 · Daily planning | High | Live cross-device sync | Extend automatic backup with ongoing updates across devices, reconcile offline edits and avoid duplicate reminders. |
| 5 · Personalization | Later | Opt-in family reminders | Invite someone to accept a specific reminder. Let either person stop sharing. Keep other tasks private. Plan eligibility remains open. |
| 5 · Personalization | Later | Habit intelligence | Spot repeating activities and suggest a routine for approval. |
| 5 · Personalization | Later | Location-based reminders | Trigger an alert on arrival at a chosen place. Request location access separately from the live sky. |
| 5 · Personalization | Later | Intelligent reminder escalation | Offer additional nudges for important unfinished work with quiet hours and a stop control. |
| 5 · Personalization | Later | Multilingual voice responses | Read back confirmations and briefings in the chosen language, with an option to stay silent. |
| 6 · Visual polish | Delight | Weather and landscapes | Try illustrated scenes with morning chai, monsoon rain and city lights. Match greetings to the time of day. |
| 6 · Visual polish | Delight | Personalized completion celebrations | Try a paper plane taking flight when the last task is done. Offer reduced-motion and silent options. |

## 4. Pricing and launch experiments

| Offer | India | Other markets | Status |
|---|---:|---:|---|
| Free | ₹0 | US$0 | Keep core capture and reminders accessible. |
| Pro monthly | ₹99 | US$4 | Recommended standard prices to test. |
| Early adopter | ₹79/month for three months | Undecided | Optional Indian offer. Show the ₹99 renewal price upfront. |
| Premium annual | ₹799 | US$35 | Proposed annual test. Compare ₹799 with the earlier ₹899 option after measuring monthly retention and costs. |
| Free trial | 7 days | 7 days | Optional. Test separately from introductory discounts. |

Compare paid conversion, retention after the first full-price renewal, refund rates and contribution per active user. Review regional prices and local taxes in [Play Console](https://support.google.com/googleplay/android-developer/answer/140504?hl=en) before publishing. The international target is a USD reference price. Local checkout prices may differ.

### From 50 to 500 paying customers

Recruit the first **50 paying customers** with short demos in Marathi, Hindi and English showing a real invoice or callback workflow. Track how many use follow-ups again in week two, complete an open commitment and renew at full price. Ask customers who cancel what they stopped using.

The next milestone is **500 active subscribers**. At ₹99/month each, that would mean **₹49,500 gross per month** or **₹5,94,000 over 12 months** if all 500 stay on the monthly plan. This excludes discounts, refunds, taxes, Play fees, AI usage and other expenses. At an illustrative 5% paid share, reaching 500 subscribers would require 10,000 active users including the paying members. Measure the actual paid share and cost of serving Free users before scaling.

## 5. Monthly economics

These estimates use paid Gemini rates and assumed usage. They are neither production usage measurements nor a net profit forecast. Prices and taxes can change.

| Per paying user | India at ₹79 | India at ₹99 | US$4 market |
|---|---:|---:|---:|
| Subscription price | ₹79.00 | ₹99.00 | $4.00 |
| Included customer tax, illustrative | ₹12.05 | ₹15.10 | $0.00 |
| Play fee on price excluding included tax | ₹10.04 | ₹12.58 | $0.60 |
| Proceeds before AI | ₹56.91 | ₹71.31 | $3.40 |
| Left after earlier ₹34.75 AI budget | ₹22.16 | ₹36.56 | $3.02 |
| **Left at full proposed metered usage** | **₹13.38** | **₹27.79** | **$2.93** |

The model assumes a combined 15% Google Play charge, 18% GST included in the Indian price and no tax deducted from the US$4 example. For India, divide the price by 1.18 and multiply by 0.85. Confirm the actual tax treatment and service-fee obligations with an adviser. See [Google Play fees](https://support.google.com/googleplay/android-developer/answer/112622?hl=en), [India tax guidance](https://support.google.com/paymentscenter/answer/7421525) and [CBIC guidance](https://cbic-gst.gov.in/hindi/sectoral-faq.html).

### What changed between the two AI budgets

| Monthly usage assumption | Voice | Typed AI | Screenshots | Briefings and reflections | Breakdowns | AI cost |
|---|---:|---:|---:|---:|---:|---:|
| Free at proposed limits | 30 | 2 | 2 | 0 | 0 | ₹4.58 |
| Pro, earlier comparison | 150 | 30 | 10 | 60 | 5 | ₹34.75 |
| Pro at proposed limits | 200 | 30 | 20 | 60 | 10 | ₹43.53 |

The **₹36.56** figure used in the ₹99 pricing discussion assumes the earlier budget. With the larger allowances, budget **₹27.79** per Indian subscriber before supporting free users and covering other expenses. The Pro estimates use a 30-day month. AI voice generation, memory, additional automation, retries, storage, weather data, infrastructure, support, refunds, marketing and business taxes are outside the calculation.

**Free users matter.** At 5% paid conversion, each subscriber supports 19 free users. With ₹27.79 left per Indian subscriber, average AI cost per free user must stay below about **₹1.46/month** just to cover the modeled AI costs. If all 50 Pro and 950 free users in a 1,000-user Indian cohort use every proposed allowance, the monthly shortfall is about **₹2,959** before other costs. Measure average usage separately from allowances.

### Cost assumptions to revisit

| Operation | Assumed tokens per request | Estimated cost |
|---|---|---:|
| Voice and task extraction together | 2,000 text input, 10 seconds of audio, 500 output including reasoning | ₹0.130 |
| Typed AI command | 4,500 input, 250 output | ₹0.182 |
| Screenshot import | 3,000 input, 300 output | ₹0.152 |
| Morning briefing or evening reflection | 2,000 input, 300 output | ₹0.125 |
| Task breakdown | 2,000 input, 400 output | ₹0.148 |
| Local reminder delivery | No model call | ₹0 |

Voice uses [Gemini 3.1 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite). The estimate uses US$0.25 per million text input tokens, US$0.50 for audio and US$1.50 for output, at [32 audio tokens per second](https://ai.google.dev/gemini-api/docs/audio). Text and future feature estimates use [Gemini 3.5 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) at US$0.30 per million input tokens and US$2.50 per million output tokens. Calculations use the [RBI reference rate](https://www.rbi.org.in/) of ₹92.3659 per US dollar on 18 December 2026. Totals use unrounded unit costs.

### Reduce cost while preserving accuracy

1. Measure input, audio, output and reasoning tokens by operation. Track failed calls and retries without logging raw speech or task text.
2. Reuse validated results across the floating bubble and app. Keep ordinary field edits and local reminders off the AI path.
3. Test shorter instructions, compact outputs and smaller relevant task lists. Preserve enough context to identify ambiguous targets and follow-up corrections.
4. Compare against the same multilingual recordings before shipping. Check names, dates, times, separate actions, missed words and wrong-task edits by language. Keep the same quality standard across plans.

The optimization target is about **₹0.077 per voice request** at 1,200 text input tokens, 10 seconds of audio and 250 output tokens. This is a hypothesis. Keep the higher estimate in the launch budget until measured results support a change.

## 6. Account and billing design

| Component | Proposed role |
|---|---|
| Firebase Authentication | Guest access with optional Google, username or email sign-in. |
| Firebase Firestore and Functions | [Automatic backup and recovery codes](FIREBASE_SETUP.md). Guests use local storage. |
| Google Play Billing | Monthly subscription, purchase restoration, renewal and subscription management. |
| Cloudflare Workers | Existing AI backend. Add token verification, purchase validation and server-side quota checks. |
| Cloudflare D1 | Proposed storage for minimal account records, usage counters and verified subscription access. |
| SQLite | Keep local tasks and reminders usable offline. Remember each member's backup choice on this installation. |

Google Play can handle a subscription without a separate Bubble login. Decide how to link purchases, guest tasks and credits to an account without duplicating benefits or losing data. A lapsed subscription should preserve existing tasks and scheduled reminders. See [Play Billing integration](https://developer.android.com/google/play/billing/integrate).

## 7. Decisions before launch

- [ ] Test the two microphones, regional speech, corrections and background reminders on physical Android devices.
- [ ] Before broad public access, enable app verification, resolve the previously flagged Cloudflare credential binding and review abuse limits.
- [ ] Measure real AI cost per active user and per successful capture. Revisit the free allowance against actual conversion and usage.
- [ ] Confirm ₹99 versus ₹79, regional pricing, guest credits, quota resets, treatment of corrections and trial eligibility.
- [ ] Test purchase validation, restore, cancellation, expiry, refunds and access after reinstall with Google Play test accounts.
- [ ] Define account deletion, backup retention, data export and guest migration. Update privacy disclosures before account or sync rollout. Review [Google Play account deletion requirements](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en).
