import type { LanguageMode, UiLanguage } from "../types";

export type ResolvedLocale = "en" | "hi" | "mr";

export function resolveUiLocale(
  uiLanguage: UiLanguage | undefined,
  voiceLanguage: LanguageMode
): ResolvedLocale {
  if (uiLanguage && uiLanguage !== "auto") return uiLanguage;
  if (voiceLanguage === "hi-IN") return "hi";
  if (voiceLanguage === "mr-IN") return "mr";
  return "en";
}

export interface TranslationStrings {
  // Tabs
  tabTasks: string;
  tabSchedule: string;
  tabFocus: string;

  // Header & status
  tasksTitle: string;
  scheduleTitle: string;
  focusTitle: string;
  settingsTitle: string;
  offline: string;
  floatOn: string;
  floatOff: string;
  keepMicPrompt: string;
  allow: string;
  searchPlaceholder: string;

  // Sections & Filters
  filterAll: string;
  filterToday: string;
  filterUpcoming: string;
  filterOverdue: string;
  filterHigh: string;
  filterDone: string;
  sectionOverdue: string;
  sectionToday: string;
  sectionInProgress: string;
  sectionUpcoming: string;
  sectionDone: string;

  // Due-soon / near task alerts
  dueSoonHeading: string;
  dueNow: string;
  inMinutes: (min: number) => string;
  inHours: (hr: number, min: number) => string;
  snooze15m: string;
  snooze1h: string;
  markDone: string;

  // Task row & empty state
  inProgressTag: string;
  reviewTag: string;
  emptyTitle: string;
  emptyBodyRunning: string;
  emptyBodyStopped: string;
  enableFloatingMic: string;
  noSearchResults: string;

  // Voice bar
  speakTaskTitle: string;
  speakTaskSub: string;
  listeningLabel: string;
  startingMic: string;
  speakNow: string;
  holdOn: string;
  noSpeechDetected: string;
  micPermissionNeeded: string;
  retryMic: string;

  // Editor & Quick Add
  newTaskTitle: string;
  editTaskTitle: string;
  cancel: string;
  save: string;
  addTask: string;
  delete: string;
  deleteConfirmTitle: string;
  titleLabel: string;
  titlePlaceholder: string;
  statusLabel: string;
  statusOpen: string;
  statusInProgress: string;
  statusDone: string;
  dueLabel: string;
  presetTonight: string;
  presetTomorrow5: string;
  presetClear: string;
  quickDatePlaceholder: string;
  setBtn: string;
  priorityLabel: string;
  priorityLow: string;
  priorityNormal: string;
  priorityHigh: string;
  notesLabel: string;
  notesPlaceholder: string;
  spokenPrefix: string;

  // Confirmation & Undo
  savingIn3s: string;
  savingOffline: string;
  confirmDelete: string;
  whichTask: string;
  severalMatch: string;
  edit: string;
  undo: string;

  // Schedule screen
  comingUpSoon: string;
  nothingOnDate: string;
  addForThisDay: string;
  tasksCount: (n: number) => string;

  // Focus / Activity screen
  todayProgress: string;
  completedOf: (done: number, total: number) => string;
  nextUp: string;
  allClearTitle: string;
  allClearSub: string;
  startTask: string;
  statOverdue: string;
  statUpcoming: string;
  statHighPriority: string;
  statDoneTotal: string;
  completedHistory: string;
  clearCompleted: string;
  clearCompletedConfirm: string;
  reopen: string;

  // Settings
  secFloatingMic: string;
  showOverApps: string;
  showOverAppsOn: string;
  showOverAppsOff: string;
  showOverAppsNoPerm: string;
  keepOpenClosed: string;
  unrestrictedOn: string;
  unrestrictedOff: string;
  oemAutostart: string;
  secReminders: string;
  advanceAlert: string;
  advanceAlertSub: string;
  leadOff: string;
  leadMin: (m: number) => string;
  leadHour: string;
  testNotification: string;
  testNotificationSub: string;
  secAppLanguage: string;
  langAuto: string;
  secVoiceLanguage: string;
  secDiagnostics: string;
  shareDiagnostics: string;
  secOverlayAbout: string;
  deleteAllData: string;

  // Notifications
  notifUpcomingTitle: (leadLabel: string) => string;
  notifDueTitle: string;
  notifOverdueTitle: string;
  notifOverdueBody: (count: number) => string;
  notifActionDone: string;
  notifActionSnooze15: string;
  notifActionSnooze1h: string;
}

const EN: TranslationStrings = {
  tabTasks: "Tasks",
  tabSchedule: "Schedule",
  tabFocus: "Focus",

  tasksTitle: "Tasks",
  scheduleTitle: "Schedule",
  focusTitle: "Focus",
  settingsTitle: "Settings",
  offline: "Offline",
  floatOn: "Float on",
  floatOff: "Float off",
  keepMicPrompt: "Keep floating mic open when app closes",
  allow: "Allow",
  searchPlaceholder: "Search tasks…",

  filterAll: "All",
  filterToday: "Today",
  filterUpcoming: "Upcoming",
  filterOverdue: "Overdue",
  filterHigh: "High",
  filterDone: "Done",
  sectionOverdue: "Overdue",
  sectionToday: "Today",
  sectionInProgress: "In progress",
  sectionUpcoming: "Upcoming",
  sectionDone: "Done",

  dueSoonHeading: "Coming up soon",
  dueNow: "Due now",
  inMinutes: (m) => `In ${m} min`,
  inHours: (h, m) => (m > 0 ? `In ${h}h ${m}m` : `In ${h} hr`),
  snooze15m: "+15m",
  snooze1h: "+1h",
  markDone: "Done",

  inProgressTag: "In progress",
  reviewTag: "Review",
  emptyTitle: "Nothing scheduled",
  emptyBodyRunning:
    "Your floating mic is active. Tap it from any app, use the mic below, or tap + to add a task.",
  emptyBodyStopped:
    "Tap the mic below, press + to type a task, or enable the floating mic to capture over other apps.",
  enableFloatingMic: "Enable floating mic",
  noSearchResults: "No matching tasks",

  speakTaskTitle: "Speak a task",
  speakTaskSub: "Add, complete, or reschedule by voice",
  listeningLabel: "Listening",
  startingMic: "Starting mic…",
  speakNow: "Speak now…",
  holdOn: "Hold on…",
  noSpeechDetected: "Didn't hear anything — tap the mic and speak.",
  micPermissionNeeded: "Microphone permission is needed for voice capture.",
  retryMic: "Didn't catch that. Tap mic to retry.",

  newTaskTitle: "New task",
  editTaskTitle: "Edit task",
  cancel: "Cancel",
  save: "Save",
  addTask: "Add task",
  delete: "Delete",
  deleteConfirmTitle: "Delete task?",
  titleLabel: "Title",
  titlePlaceholder: "What needs to be done?",
  statusLabel: "Status",
  statusOpen: "Open",
  statusInProgress: "In progress",
  statusDone: "Done",
  dueLabel: "Due",
  presetTonight: "Tonight / 9 AM",
  presetTomorrow5: "Tomorrow 5 PM",
  presetClear: "Clear",
  quickDatePlaceholder: "Or type: 27 Jan 2027, in 2 hours…",
  setBtn: "Set",
  priorityLabel: "Priority",
  priorityLow: "Low",
  priorityNormal: "Normal",
  priorityHigh: "High",
  notesLabel: "Notes",
  notesPlaceholder: "Add notes…",
  spokenPrefix: "Spoken",

  savingIn3s: "Saving in 3s…",
  savingOffline: "Saving offline · Review later",
  confirmDelete: "Confirm delete",
  whichTask: "Which task?",
  severalMatch: "Several tasks match",
  edit: "Edit",
  undo: "Undo",

  comingUpSoon: "Next 24 hours",
  nothingOnDate: "No tasks on this day",
  addForThisDay: "Add task for this day",
  tasksCount: (n) => (n === 1 ? "1 task" : `${n} tasks`),

  todayProgress: "Today's progress",
  completedOf: (done, total) => `${done} of ${total} completed`,
  nextUp: "Up next",
  allClearTitle: "All caught up",
  allClearSub: "No upcoming tasks with a due time right now.",
  startTask: "Start",
  statOverdue: "Overdue",
  statUpcoming: "Upcoming",
  statHighPriority: "High priority",
  statDoneTotal: "Completed",
  completedHistory: "Recently completed",
  clearCompleted: "Clear completed",
  clearCompletedConfirm: "Remove all completed tasks?",
  reopen: "Reopen",

  secFloatingMic: "Floating mic",
  showOverApps: "Show over other apps",
  showOverAppsOn: "Stays active on screen even after closing Bubble.",
  showOverAppsOff: "Place the voice mic on the edge of your screen.",
  showOverAppsNoPerm: "Requires overlay permission in Android settings.",
  keepOpenClosed: "Keep open after closing app",
  unrestrictedOn: "Unrestricted background enabled · View phone tips",
  unrestrictedOff: "Tap to allow unrestricted background usage",
  oemAutostart: "Manufacturer autostart steps",
  secReminders: "Reminders & near-task alerts",
  advanceAlert: "Notify before task is due",
  advanceAlertSub: "Sends an early heads-up alert before a task's due time.",
  leadOff: "At due time only",
  leadMin: (m) => `${m} min before`,
  leadHour: "1 hour before",
  testNotification: "Send test alert",
  testNotificationSub: "Check how upcoming task notifications sound & appear",
  secAppLanguage: "App display language",
  langAuto: "Follow voice language",
  secVoiceLanguage: "Speech language",
  secDiagnostics: "Activity & diagnostics",
  shareDiagnostics: "Share diagnostics report",
  secOverlayAbout: "About overlay access",
  deleteAllData: "Delete all local data",

  notifUpcomingTitle: (leadLabel) => `Task coming up · ${leadLabel}`,
  notifDueTitle: "Task due now",
  notifOverdueTitle: "Overdue tasks",
  notifOverdueBody: (c) =>
    c === 1
      ? "1 task is overdue. Tap to reschedule or finish it."
      : `${c} tasks are overdue. Tap to review them.`,
  notifActionDone: "Mark done",
  notifActionSnooze15: "Snooze 15m",
  notifActionSnooze1h: "Snooze 1h",
};

const HI: TranslationStrings = {
  tabTasks: "कार्य",
  tabSchedule: "कैलेंडर",
  tabFocus: "फ़ोकस",

  tasksTitle: "कार्य",
  scheduleTitle: "कैलेंडर",
  focusTitle: "फ़ोकस",
  settingsTitle: "सेटिंग्स",
  offline: "ऑफ़लाइन",
  floatOn: "माइक चालू",
  floatOff: "माइक बंद",
  keepMicPrompt: "ऐप बंद करने पर भी फ़्लोटिंग माइक चालू रखें",
  allow: "अनुमति दें",
  searchPlaceholder: "कार्य खोजें…",

  filterAll: "सभी",
  filterToday: "आज",
  filterUpcoming: "आगामी",
  filterOverdue: "बकाया",
  filterHigh: "ज़रूरी",
  filterDone: "पूर्ण",
  sectionOverdue: "बकाया",
  sectionToday: "आज",
  sectionInProgress: "जारी",
  sectionUpcoming: "आगामी",
  sectionDone: "पूर्ण",

  dueSoonHeading: "जल्द आने वाला कार्य",
  dueNow: "अभी समय है",
  inMinutes: (m) => `${m} मिनट में`,
  inHours: (h, m) => (m > 0 ? `${h} घं ${m} मि में` : `${h} घंटे में`),
  snooze15m: "+15 मि",
  snooze1h: "+1 घं",
  markDone: "पूर्ण",

  inProgressTag: "जारी",
  reviewTag: "जाँचें",
  emptyTitle: "कोई कार्य नहीं है",
  emptyBodyRunning:
    "फ़्लोटिंग माइक चालू है। किसी भी ऐप से बोलकर या नीचे माइक / + दबाकर कार्य जोड़ें।",
  emptyBodyStopped:
    "नीचे माइक से बोलें, + दबाकर लिखें, या अन्य ऐप्स पर फ़्लोटिंग माइक चालू करें।",
  enableFloatingMic: "फ़्लोटिंग माइक चालू करें",
  noSearchResults: "कोई मिलता कार्य नहीं मिला",

  speakTaskTitle: "बोलकर कार्य जोड़ें",
  speakTaskSub: "नया कार्य जोड़ें, पूरा करें या समय बदलें",
  listeningLabel: "सुन रहा हूँ",
  startingMic: "माइक शुरू हो रहा है…",
  speakNow: "अब बोलें…",
  holdOn: "रुकिए…",
  noSpeechDetected: "आवाज़ नहीं मिली — माइक दबाकर फिर बोलें।",
  micPermissionNeeded: "बोलने के लिए माइक्रोफ़ोन की अनुमति आवश्यक है।",
  retryMic: "समझ नहीं आया। फिर से कोशिश करें।",

  newTaskTitle: "नया कार्य",
  editTaskTitle: "कार्य बदलें",
  cancel: "रद्द करें",
  save: "सेव करें",
  addTask: "कार्य जोड़ें",
  delete: "हटाएँ",
  deleteConfirmTitle: "कार्य हटाएँ?",
  titleLabel: "शीर्षक",
  titlePlaceholder: "क्या करना है?",
  statusLabel: "स्थिति",
  statusOpen: "बाकी",
  statusInProgress: "जारी",
  statusDone: "पूर्ण",
  dueLabel: "समय",
  presetTonight: "आज शाम / सुबह 9",
  presetTomorrow5: "कल शाम 5 बजे",
  presetClear: "हटाएँ",
  quickDatePlaceholder: "लिखें: 27 जनवरी 2027, 2 घंटे में…",
  setBtn: "सेट",
  priorityLabel: "प्राथमिकता",
  priorityLow: "कम",
  priorityNormal: "सामान्य",
  priorityHigh: "ज़रूरी",
  notesLabel: "नोट्स",
  notesPlaceholder: "अतिरिक्त जानकारी…",
  spokenPrefix: "बोला गया",

  savingIn3s: "3 सेकंड में सेव हो रहा है…",
  savingOffline: "ऑफ़लाइन सेव · बाद में जाँचें",
  confirmDelete: "हटाने की पुष्टि करें",
  whichTask: "कौन सा कार्य?",
  severalMatch: "कई कार्य मिल रहे हैं",
  edit: "बदलें",
  undo: "वापस लें",

  comingUpSoon: "अगले 24 घंटे",
  nothingOnDate: "इस दिन कोई कार्य नहीं",
  addForThisDay: "इस दिन के लिए कार्य जोड़ें",
  tasksCount: (n) => `${n} कार्य`,

  todayProgress: "आज की प्रगति",
  completedOf: (done, total) => `${total} में से ${done} पूर्ण`,
  nextUp: "अगला कार्य",
  allClearTitle: "सब पूरा हो गया",
  allClearSub: "अभी कोई समयबद्ध आगामी कार्य नहीं है।",
  startTask: "शुरू करें",
  statOverdue: "बकाया",
  statUpcoming: "आगामी",
  statHighPriority: "ज़रूरी",
  statDoneTotal: "पूर्ण हुए",
  completedHistory: "हाल ही में पूर्ण",
  clearCompleted: "पूर्ण हटाएँ",
  clearCompletedConfirm: "सभी पूर्ण कार्य हटा दें?",
  reopen: "फिर खोलें",

  secFloatingMic: "फ़्लोटिंग माइक",
  showOverApps: "अन्य ऐप्स के ऊपर दिखाएँ",
  showOverAppsOn: "ऐप बंद करने के बाद भी स्क्रीन पर सक्रिय रहता है।",
  showOverAppsOff: "किसी भी ऐप से बोलकर कार्य जोड़ने के लिए चालू करें।",
  showOverAppsNoPerm: "एंड्रॉइड सेटिंग्स में ओवरले अनुमति आवश्यक है।",
  keepOpenClosed: "ऐप बंद करने पर भी चालू रखें",
  unrestrictedOn: "बैकग्राउंड अनुमति चालू है · फ़ोन टिप्स देखें",
  unrestrictedOff: "बैकग्राउंड बैटरी अनुमति देने के लिए टैप करें",
  oemAutostart: "फ़ोन ब्रांड ऑटोस्टार्ट गाइड",
  secReminders: "रिमाइंडर और अलर्ट",
  advanceAlert: "समय से पहले सूचना दें",
  advanceAlertSub: "कार्य का समय करीब आने पर पहले से अलर्ट भेजता है।",
  leadOff: "केवल निर्धारित समय पर",
  leadMin: (m) => `${m} मिनट पहले`,
  leadHour: "1 घंटे पहले",
  testNotification: "टेस्ट अलर्ट भेजें",
  testNotificationSub: "जाँचें कि कार्य अलर्ट कैसा दिखता और बजता है",
  secAppLanguage: "ऐप की भाषा",
  langAuto: "बोलने की भाषा के अनुसार",
  secVoiceLanguage: "बोलने की भाषा",
  secDiagnostics: "गतिविधि और आँकड़े",
  shareDiagnostics: "रिपोर्ट शेयर करें",
  secOverlayAbout: "ओवरले अनुमति के बारे में",
  deleteAllData: "सभी स्थानीय डेटा हटाएँ",

  notifUpcomingTitle: (leadLabel) => `कार्य करीब है · ${leadLabel}`,
  notifDueTitle: "कार्य का समय हो गया",
  notifOverdueTitle: "बकाया कार्य",
  notifOverdueBody: (c) =>
    c === 1
      ? "1 कार्य का समय निकल गया है। टैप करके जाँचें।"
      : `${c} कार्यों का समय निकल गया है। टैप करके देखें।`,
  notifActionDone: "पूर्ण करें",
  notifActionSnooze15: "15 मि बाद",
  notifActionSnooze1h: "1 घं बाद",
};

const MR: TranslationStrings = {
  tabTasks: "कामे",
  tabSchedule: "वेळापत्रक",
  tabFocus: "लक्ष",

  tasksTitle: "कामे",
  scheduleTitle: "वेळापत्रक",
  focusTitle: "लक्ष",
  settingsTitle: "सेटिंग्ज",
  offline: "ऑफलाइन",
  floatOn: "माइक चालू",
  floatOff: "माइक बंद",
  keepMicPrompt: "अ‍ॅप बंद केल्यावरही फ्लोटिंग माइक चालू ठेवा",
  allow: "परवानगी द्या",
  searchPlaceholder: "कामे शोधा…",

  filterAll: "सर्व",
  filterToday: "आज",
  filterUpcoming: "पुढील",
  filterOverdue: "थकित",
  filterHigh: "तातडीचे",
  filterDone: "पूर्ण",
  sectionOverdue: "मुदत उलटलेली",
  sectionToday: "आज",
  sectionInProgress: "चालू",
  sectionUpcoming: "पुढील",
  sectionDone: "पूर्ण",

  dueSoonHeading: "लवकरच येणारे काम",
  dueNow: "आत्ताच वेळ झाली",
  inMinutes: (m) => `${m} मिनिटांत`,
  inHours: (h, m) => (m > 0 ? `${h} ता ${m} मि मध्ये` : `${h} तासांत`),
  snooze15m: "+15 मि",
  snooze1h: "+1 ता",
  markDone: "पूर्ण",

  inProgressTag: "चालू",
  reviewTag: "तपासा",
  emptyTitle: "कोणतेही काम नाही",
  emptyBodyRunning:
    "फ्लोटिंग माइक चालू आहे. कोणत्याही अ‍ॅपवरून बोलून किंवा खाली माइक / + दाबून काम जोडा.",
  emptyBodyStopped:
    "खाली माइकवर बोला, + दाबून लिहा, किंवा इतर अ‍ॅप्सवर फ्लोटिंग माइक चालू करा.",
  enableFloatingMic: "फ्लोटिंग माइक चालू करा",
  noSearchResults: "जुळणारे काम सापडले नाही",

  speakTaskTitle: "बोलून काम जोडा",
  speakTaskSub: "काम जोडा, पूर्ण करा किंवा वेळ बदला",
  listeningLabel: "ऐकत आहे",
  startingMic: "माइक सुरू होत आहे…",
  speakNow: "आता बोला…",
  holdOn: "थांबा…",
  noSpeechDetected: "आवाज आला नाही — माइक दाबून पुन्हा बोला.",
  micPermissionNeeded: "बोलण्यासाठी मायक्रोफोनची परवानगी आवश्यक आहे.",
  retryMic: "नीट समजले नाही. पुन्हा प्रयत्न करा.",

  newTaskTitle: "नवीन काम",
  editTaskTitle: "काम संपादित करा",
  cancel: "रद्द करा",
  save: "जतन करा",
  addTask: "काम जोडा",
  delete: "काढा",
  deleteConfirmTitle: "काम काढायचे का?",
  titleLabel: "शीर्षक",
  titlePlaceholder: "काय करायचे आहे?",
  statusLabel: "स्थिती",
  statusOpen: "बाकी",
  statusInProgress: "चालू",
  statusDone: "पूर्ण",
  dueLabel: "वेळ",
  presetTonight: "आज संध्या. / सकाळी 9",
  presetTomorrow5: "उद्या संध्या. 5",
  presetClear: "काढा",
  quickDatePlaceholder: "लिहा: 27 जानेवारी 2027, 2 तासांत…",
  setBtn: "सेट",
  priorityLabel: "प्राधान्य",
  priorityLow: "कमी",
  priorityNormal: "सामान्य",
  priorityHigh: "तातडीचे",
  notesLabel: "नोंदी",
  notesPlaceholder: "अधिक माहिती…",
  spokenPrefix: "बोललेले",

  savingIn3s: "3 सेकंदांत जतन होत आहे…",
  savingOffline: "ऑफलाइन जतन · नंतर तपासा",
  confirmDelete: "काढण्याची खात्री करा",
  whichTask: "कोणते काम?",
  severalMatch: "अनेक कामे जुळत आहेत",
  edit: "संपादित करा",
  undo: "मागे घ्या",

  comingUpSoon: "पुढील 24 तास",
  nothingOnDate: "या दिवशी कोणतेही काम नाही",
  addForThisDay: "या दिवसासाठी काम जोडा",
  tasksCount: (n) => (n === 1 ? "1 काम" : `${n} कामे`),

  todayProgress: "आजची प्रगती",
  completedOf: (done, total) => `${total} पैकी ${done} पूर्ण`,
  nextUp: "पुढील काम",
  allClearTitle: "सर्व कामे पूर्ण",
  allClearSub: "सध्या वेळ असलेले कोणतेही पुढील काम नाही.",
  startTask: "सुरू करा",
  statOverdue: "थकित",
  statUpcoming: "पुढील",
  statHighPriority: "तातडीचे",
  statDoneTotal: "पूर्ण झालेली",
  completedHistory: "अलीकडे पूर्ण झालेली",
  clearCompleted: "पूर्ण काढा",
  clearCompletedConfirm: "सर्व पूर्ण झालेली कामे काढायची का?",
  reopen: "पुन्हा उघडा",

  secFloatingMic: "फ्लोटिंग माइक",
  showOverApps: "इतर अ‍ॅप्सवर दाखवा",
  showOverAppsOn: "अ‍ॅप बंद केल्यानंतरही स्क्रीनवर सक्रिय राहतो.",
  showOverAppsOff: "कोणत्याही अ‍ॅपवरून बोलून काम जोडण्यासाठी चालू करा.",
  showOverAppsNoPerm: "अँड्रॉइड सेटिंग्जमध्ये ओव्हरले परवानगी आवश्यक आहे.",
  keepOpenClosed: "अ‍ॅप बंद झाल्यावरही चालू ठेवा",
  unrestrictedOn: "बॅकग्राउंड परवानगी चालू आहे · फोन टिप्स पहा",
  unrestrictedOff: "बॅकग्राउंड बॅटरी परवानगी देण्यासाठी टॅप करा",
  oemAutostart: "फोन ब्रँड ऑटोस्टार्ट मार्गदर्शक",
  secReminders: "सूचना आणि अलर्ट",
  advanceAlert: "कामाच्या वेळेआधी सूचित करा",
  advanceAlertSub: "काम जवळ आल्यावर आधीच अलर्ट पाठवतो.",
  leadOff: "फक्त कामाच्या वेळी",
  leadMin: (m) => `${m} मिनिटे आधी`,
  leadHour: "1 तास आधी",
  testNotification: "चाचणी अलर्ट पाठवा",
  testNotificationSub: "कामाची सूचना कशी दिसते आणि वाजते ते तपासा",
  secAppLanguage: "अ‍ॅपची भाषा",
  langAuto: "बोलण्याच्या भाषेनुसार",
  secVoiceLanguage: "बोलण्याची भाषा",
  secDiagnostics: "क्रियाकलाप आणि आकडेवारी",
  shareDiagnostics: "अहवाल शेअर करा",
  secOverlayAbout: "ओव्हरले परवानगीबद्दल",
  deleteAllData: "सर्व स्थानिक डेटा हटवा",

  notifUpcomingTitle: (leadLabel) => `काम जवळ आले · ${leadLabel}`,
  notifDueTitle: "कामाची वेळ झाली",
  notifOverdueTitle: "मुदत उलटलेली कामे",
  notifOverdueBody: (c) =>
    c === 1
      ? "1 कामाची वेळ उलटली आहे. तपासण्यासाठी टॅप करा."
      : `${c} कामांची वेळ उलटली आहे. पाहण्यासाठी टॅप करा.`,
  notifActionDone: "पूर्ण करा",
  notifActionSnooze15: "15 मि नंतर",
  notifActionSnooze1h: "1 ता नंतर",
};

export const TRANSLATIONS: Record<ResolvedLocale, TranslationStrings> = {
  en: EN,
  hi: HI,
  mr: MR,
};

export function getTranslations(locale: ResolvedLocale): TranslationStrings {
  return TRANSLATIONS[locale] ?? EN;
}
