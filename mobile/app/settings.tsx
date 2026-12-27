import {configureDiagnostics,diagnosticsSnapshot,reminderKeys} from "../src/services/monitoring";
import {AssistantEntry} from "../src/components/AssistantPanel";
import {usePaperDialog} from "../src/components/PaperDialog";
import {paperStyles} from "../src/components/usePaper";
import { ReminderSettings } from "../src/components/ReminderSettings";
import { voiceCopy } from "../src/services/speechRecognition";
import { SkySettings } from "../src/components/SkySettings";
import React, {useState} from "react";
import {useFocusEffect} from "@react-navigation/native";
import Animated,{FadeInDown,useReducedMotion} from "react-native-reanimated";
import {BackHandler} from "react-native";
import {Ionicons} from "@expo/vector-icons";
import {
  Linking,
  Pressable,
  Share,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { SkyHeader } from "../src/components/SkyHeader";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { AppIcon } from "../src/components/AppIcon";
import * as Device from "expo-device";
import { BubbleOverlay, isBubbleOverlayAvailable } from "bubble-overlay";
import { useApp } from "../src/context/AppContext";
import { useAuth } from "../src/context/AuthContext";
import { accountCopy } from "../src/i18n/onboarding";
import type { LanguageMode, UiLanguage } from "../src/types";
import {
  MIN_TOUCH_TARGET,
  OVERLAY_PLAY_REVIEW_EXPLANATION,
  RADII,
  SPACING,
} from "../src/constants/theme";

const VOICE_LANGUAGES: Array<{ code: LanguageMode; label: string; sub: string }> = [
  { code: "en-IN", label: "English (India)", sub: "en-IN" },
  { code: "hi-IN", label: "हिन्दी (Hindi)", sub: "hi-IN" },
  { code: "mr-IN", label: "मराठी (Marathi)", sub: "mr-IN" },
  { code: "mixed", label: "Mixed", sub: "English · हिन्दी · मराठी" },
];

const LEAD_OPTIONS = [0, 10, 15, 30, 60] as const;

export default function SettingsScreen() {
  const showDialog=usePaperDialog();
  const [COLORS, styles] = useStyles();
  const router = useRouter();
  const {
    settings,
    t,
    permissions,
    bubbleRunning,
    batteryUnrestricted,
    exactAlarmsAllowed,
    aiUnconfigured,
    uiLocale, voiceEnabled, setVoiceEnabled,
    stats,
    requestUnrestrictedBattery,
    openExactAlarmSettings,
    updateSettings,
    setBubbleEnabled,
    sendTestAlert,
    deleteAllUserData,
  } = useApp();

  const [testSent, setTestSent] = useState(false);
  const {user, signOut} = useAuth();
  const account = accountCopy(uiLocale);
  const identity = user?.username || user?.email;

  const uiLanguageOptions: Array<{ code: UiLanguage; label: string }> = [
    { code: "auto", label: t.langAuto },
    { code: "en", label: "English" },
    { code: "hi", label: "हिन्दी (Hindi)" },
    { code: "mr", label: "मराठी (Marathi)" },
  ];

  const handleTestNotification = async () => {
    const ok = await sendTestAlert();
    if (ok) {
      setTestSent(true);
      setTimeout(() => setTestSent(false), 5500);
    } else {
      showDialog(
        t.secReminders,
        "Enable notification permission in Android settings to receive task alerts."
      );
    }
  };

  const handleSendFeedback = async () => {
    const avgSec =
      stats.avgTapToSavedMs > 0
        ? `${(stats.avgTapToSavedMs / 1000).toFixed(2)}s`
        : "N/A";

    const report = [
      "Bubble — Diagnostics",
      `Device: ${Device.manufacturer ?? "Android"} ${Device.modelName ?? ""} (Android ${Device.osVersion ?? "?"})`,
      `Parser: ${aiUnconfigured ? "AI not configured" : "Gemini Cloud"}`,
      `Voice language: ${settings.language}`,
      `UI language: ${settings.uiLanguage}`,
      `Advance alert: ${settings.reminderLeadMinutes} min`,
      "---",
      `Created today: ${stats.tasksCreatedToday}`,
      `Daily average: ${stats.tasksPerDayAvg}`,
      `Total created: ${stats.totalTasksCreated}`,
      `Overlay opens: ${stats.bubbleOpens}`,
      `Avg tap-to-save: ${avgSec}`,
      `Rejections: ${stats.rejectionCount}`,
      `Quick edits (<10s): ${stats.editsWithin10sCount}`,
      `Overdue now: ${stats.currentStaleCount}`,
    ].join("\n");

    await Share.share({
      title: "Bubble Diagnostics",
      message: report,
    });
  };

  const handleDeleteAllData = () => {
    showDialog(
      account("clear"),
      account("clearBody"),
      [
        { text: t.cancel, style: "cancel" },
        {
          text: t.delete,
          style: "destructive",
          onPress: async () => {
            try {
              if (user && await signOut() !== "ok") throw new Error("Sign out failed");
              await deleteAllUserData();
              router.replace("/onboarding");
            } catch { showDialog(account("failed")); }
          },
        },
      ]
    );
  };

  const sections = [
    {title:{en:"Live sky",hi:"आसमान",mr:"आकाश"}[uiLocale],icon:"sunny-outline"},
    {title:{en:"Languages",hi:"भाषाएँ",mr:"भाषा"}[uiLocale],icon:"language-outline"},
    {title:t.secFloatingMic,icon:"mic-outline"},
    {title:t.secReminders,icon:"notifications-outline"},
    {title:t.secDiagnostics,icon:"pulse-outline"},
  ] as const;
  const reduced=useReducedMotion();
  const [page,setPage]=useState<number|null>(null);
  useFocusEffect(React.useCallback(()=>{
    if(page===null) return;
    const sub=BackHandler.addEventListener("hardwareBackPress",()=>{setPage(null);return true;});
    return ()=>sub.remove();
  },[page]));
  return (
    <SafeAreaView style={styles.safe} edges={["left","right","bottom"]}>
      <SkyHeader title={page===null?t.settingsTitle:sections[page].title}
        back={() => page===null?router.back():setPage(null)}/>
      <Animated.ScrollView key={page??"main"} entering={reduced?undefined:FadeInDown.duration(210)}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {page===null && <>
        <AssistantEntry/>
        <AssistantEntry page="privacy"/>
        <Pressable accessibilityRole="button" onPress={()=>router.push("/account")}
          style={({pressed})=>[styles.group,styles.row,{marginBottom:14,opacity:pressed ? .75 : 1}]}>
          <View style={styles.avatar}>
            <Text style={styles.initial}>{(identity || account("guestName")).slice(0,1).toUpperCase()}</Text>
          </View>
          <View style={styles.rowTextCol}>
            <Text style={styles.rowTitle}>{account("account")}</Text>
            <Text style={styles.rowSub} numberOfLines={1}>
              {identity || account("guestName")+"  ·  "+account("login")}
            </Text>
          </View>
          <AppIcon name="chevron-forward" size={19} color={COLORS.accent}/>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={()=>router.push("/plans")}
          style={({pressed})=>[styles.group,styles.row,{marginBottom:14,backgroundColor:COLORS.accentSoft,opacity:pressed ? .75 : 1}]}>
          <Text style={[styles.actionRowText,{color:COLORS.accent}]}>{account("plans")}</Text>
          <Text style={styles.rowSub}>Bubble Premium</Text>
          <AppIcon name="chevron-forward" size={19} color={COLORS.accent}/>
        </Pressable>
        {sections.map(({title,icon},i)=><Pressable key={i} onPress={()=>setPage(i)}
          accessibilityRole="button" style={({pressed})=>[styles.row,{borderBottomWidth:1,borderColor:COLORS.border,opacity:pressed ? .6 : 1}]}>
          <View style={styles.avatar}><Ionicons name={icon} size={20} color={COLORS.textPrimary}/></View>
          <Text style={[styles.rowTitle,{flex:1}]}>{title}</Text>
          <AppIcon name="chevron-forward" size={18} color={COLORS.textSecondary}/>
        </Pressable>)}
        </>}
        {page===0 && <SkySettings/>}
        {page===2 && <>
        <Text style={styles.sectionLabel}>{t.secFloatingMic}</Text>
        <View style={styles.group}>
          <View style={styles.row}>
            <View style={styles.rowTextCol}>
              <View style={{flexDirection:"row", alignItems:"center", gap:8}}>
                <AppIcon name="mic" size={22} color={COLORS.accent}/>
                <Text style={[styles.rowTitle,{flexShrink:1}]}>{t.showOverApps}</Text>
              </View>
              <Text style={styles.rowSub}>
                {bubbleRunning
                  ? t.showOverAppsOn
                  : permissions.overlay
                    ? t.showOverAppsOff
                    : t.showOverAppsNoPerm}
              </Text>
            </View>
            <Switch
              value={bubbleRunning}
              onValueChange={(next) => {
                void (async () => {
                  await setBubbleEnabled(next);
                })().catch(() => showDialog(voiceCopy[uiLocale].unavailable));
              }}
              trackColor={{ false: COLORS.surfaceElevated, true: COLORS.accent }}
              thumbColor={COLORS.textPrimary}
              accessibilityLabel="Toggle floating mic"
            />
          </View>

          {!permissions.overlay && isBubbleOverlayAvailable && (
            <>
              <View style={styles.divider} />
              <Pressable
                onPress={() => {
                  BubbleOverlay.openAppSettings().catch(() => { });
                }}
                style={styles.row}
              >
                <View style={styles.rowTextCol}>
                  <Text style={styles.rowTitle}>
                    Overlay blocked? Unlock restricted settings
                  </Text>
                  <Text style={styles.rowSub}>
                    Open App Info → tap ⋮ (top-right) → Allow restricted settings
                  </Text>
                </View>
                <Text style={[styles.rowMeta, { color: COLORS.warning }]}>
                  Open
                </Text>
              </Pressable>
            </>
          )}

          <View style={styles.divider} />

          <Pressable
            onPress={() => {
              if (!batteryUnrestricted) {
                requestUnrestrictedBattery().catch(() => { });
              } else {
                router.push("/battery-guide");
              }
            }}
            style={styles.row}
          >
            <View style={styles.rowTextCol}>
              <Text style={styles.rowTitle}>{t.keepOpenClosed}</Text>
              <Text style={styles.rowSub}>
                {batteryUnrestricted ? t.unrestrictedOn : t.unrestrictedOff}
              </Text>
            </View>
            <Text
              style={[
                styles.rowMeta,
                !batteryUnrestricted && { color: COLORS.warning },
              ]}
            >
              {batteryUnrestricted ? "On" : t.allow}
            </Text>
          </Pressable>

          <View style={styles.divider} />

          <Pressable
            onPress={() => router.push("/battery-guide")}
            style={styles.row}
          >
            <View style={styles.rowTextCol}>
              <Text style={styles.rowTitle}>{t.oemAutostart}</Text>
              <Text style={styles.rowSub}>
                Xiaomi, Samsung, OnePlus, Oppo, Vivo, Realme
              </Text>
            </View>
            <AppIcon
              name="chevron-forward"
              size={18}
              color={COLORS.textMuted}
            />
          </Pressable>
        </View>

        </>}
        {page===3 && <>
        <ReminderSettings />
        <View style={styles.group}>
          <View style={styles.leadBlock}>
            <Text style={styles.rowTitle}>{t.advanceAlert}</Text>
            <Text style={styles.rowSub}>{t.advanceAlertSub}</Text>
            <View style={styles.leadChips}>
              {LEAD_OPTIONS.map((mins) => {
                const selected = settings.reminderLeadMinutes === mins;
                const label =
                  mins === 0
                    ? t.leadOff
                    : mins === 60
                      ? t.leadHour
                      : t.leadMin(mins);
                return (
                  <Pressable
                    key={mins}
                    onPress={() => {
                      updateSettings({ reminderLeadMinutes: mins }).catch(
                        () => { }
                      );
                    }}
                    style={[
                      styles.leadChip,
                      selected && styles.leadChipSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.leadChipText,
                        selected && styles.leadChipTextSelected,
                      ]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.divider} />

          <Pressable
            onPress={() => {
              openExactAlarmSettings().catch(() => { });
            }}
            style={styles.row}
          >
            <View style={styles.rowTextCol}>
              <Text style={styles.rowTitle}>Exact background alarms</Text>
              <Text style={styles.rowSub}>
                {exactAlarmsAllowed
                  ? "Exact alarms allowed, including when Bubble is closed"
                  : "Allow exact alarms so Android doesn't delay closed-app reminders"}
              </Text>
            </View>
            <Text
              style={[
                styles.rowMeta,
                exactAlarmsAllowed
                  ? { color: COLORS.success }
                  : { color: COLORS.warning },
              ]}
            >
              {exactAlarmsAllowed ? "On" : t.allow}
            </Text>
          </Pressable>

          <View style={styles.divider} />

          <Pressable onPress={handleTestNotification} style={styles.row}>
            <View style={styles.rowTextCol}>
              <Text style={styles.rowTitle}>{t.testNotification}</Text>
              <Text style={styles.rowSub}>
                Fires in 5s — close the app to verify background delivery
              </Text>
            </View>
            <Text
              style={[
                styles.rowMeta,
                testSent ? { color: COLORS.success } : { color: COLORS.accentText },
              ]}
            >
              {testSent ? "5s…" : "Test"}
            </Text>
          </Pressable>
        </View>

        </>}
        {page===1 && <>
        <Text style={styles.sectionLabel}>{t.secAppLanguage}</Text>
        <View style={styles.group}>
          {uiLanguageOptions.map((opt, idx) => {
            const selected = settings.uiLanguage === opt.code;
            return (
              <React.Fragment key={opt.code}>
                {idx > 0 && <View style={styles.divider} />}
                <Pressable
                  onPress={() => {
                    updateSettings({ uiLanguage: opt.code }).catch(() => { });
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  style={styles.row}
                >
                  <Text style={[styles.rowTitle, { flex: 1 }]}>
                    {opt.label}
                  </Text>
                  {selected && (
                    <AppIcon
                      name="checkmark"
                      size={19}
                      color={COLORS.accent}
                    />
                  )}
                </Pressable>
              </React.Fragment>
            );
          })}
        </View>

        <Text style={styles.sectionLabel}>{voiceCopy[uiLocale].title}</Text>
        <View style={styles.group}>
          <View style={styles.row}>
            <View style={styles.rowTextCol}>
              <Text style={styles.rowTitle}>Gemini · 20s</Text>
              <Text style={styles.rowSub}>{voiceCopy[uiLocale].description}</Text>
            </View>
            <Switch accessibilityLabel={voiceCopy[uiLocale].title}
              value={voiceEnabled} disabled={aiUnconfigured}
              onValueChange={enabled => {
                setVoiceEnabled(enabled).catch(() => showDialog(voiceCopy[uiLocale].unavailable));
              }}/>
          </View>
        </View>

        {/* Speech Language */}
        <Text style={styles.sectionLabel}>{t.secVoiceLanguage}</Text>
        <View style={styles.group}>
          {VOICE_LANGUAGES.map((lang, idx) => {
            const selected = settings.language === lang.code;
            return (
              <React.Fragment key={lang.code}>
                {idx > 0 && <View style={styles.divider} />}
                <Pressable
                  onPress={() => {
                    updateSettings({ language: lang.code }).catch(() => { });
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  style={styles.row}
                >
                  <View style={styles.rowTextCol}>
                    <Text style={styles.rowTitle}>{lang.label}</Text>
                    <Text style={styles.rowSub}>{lang.sub}</Text>
                  </View>
                  {selected && (
                    <AppIcon
                      name="checkmark"
                      size={19}
                      color={COLORS.accent}
                    />
                  )}
                </Pressable>
              </React.Fragment>
            );
          })}
        </View>

        </>}
        {page===4 && <>
        <DiagnosticsSettings/>
        <View style={styles.group}>
          <MetricRow
            label="Parser"
            value={aiUnconfigured ? "AI not configured" : "Gemini Cloud"}
          />
          <View style={styles.divider} />
          <MetricRow
            label="Created today"
            value={String(stats.tasksCreatedToday)}
          />
          <View style={styles.divider} />
          <MetricRow
            label="Total created"
            value={String(stats.totalTasksCreated)}
          />
          <View style={styles.divider} />
          <MetricRow
            label="Overlay opens"
            value={String(stats.bubbleOpens)}
          />
          <View style={styles.divider} />
          <MetricRow
            label="Avg tap-to-save"
            value={
              stats.avgTapToSavedMs > 0
                ? `${(stats.avgTapToSavedMs / 1000).toFixed(1)}s`
                : "—"
            }
          />
          <View style={styles.divider} />
          <Pressable onPress={handleSendFeedback} style={styles.row}>
            <Text style={styles.actionRowText}>{t.shareDiagnostics}</Text>
            <AppIcon
              name="share-outline"
              size={18}
              color={COLORS.textSecondary}
            />
          </Pressable>
        </View>

        </>}
        {page===null && <>
        <Text style={styles.sectionLabel}>{t.secOverlayAbout}</Text>
        <Text style={styles.footnote}>{OVERLAY_PLAY_REVIEW_EXPLANATION}</Text>

        <View style={[styles.group, { marginTop: SPACING.md }]}>
          <Pressable accessibilityRole="button" onPress={()=>router.push("/onboarding")} style={styles.row}>
            <Text style={styles.actionRowText}>{account("tour")}</Text>
            <AppIcon name="chevron-forward" size={18} color={COLORS.textMuted}/>
          </Pressable>
          <View style={styles.divider}/>
          <Pressable
            onPress={() => {
              Linking.openURL(
                "https://bubble-ai-backend.bubbleaiworkersdev.workers.dev/privacy"
              ).catch(() => { });
            }}
            style={styles.row}
          >
            <Text style={styles.actionRowText}>Privacy Policy</Text>
            <AppIcon
              name="chevron-forward"
              size={18}
              color={COLORS.textMuted}
            />
          </Pressable>
          <View style={styles.divider} />
          <Pressable
            onPress={() => {
              Linking.openURL(
                "https://bubble-ai-backend.bubbleaiworkersdev.workers.dev/terms"
              ).catch(() => { });
            }}
            style={styles.row}
          >
            <Text style={styles.actionRowText}>Terms &amp; Conditions</Text>
            <AppIcon
              name="chevron-forward"
              size={18}
              color={COLORS.textMuted}
            />
          </Pressable>
        </View>

        {/* Reset */}
        <Pressable onPress={handleDeleteAllData} style={styles.dangerRow}>
          <Text style={styles.dangerText}>{account("clear")}</Text>
        </Pressable>
        </>}
      </Animated.ScrollView>
    </SafeAreaView>
  );
}

function DiagnosticsSettings(){
  const [,styles]=useStyles();
  const {settings,uiLocale}=useApp();
  const [data,setData]=useState<Awaited<ReturnType<typeof diagnosticsSnapshot>>>();
  const [busy,setBusy]=useState(false);
  const tr=(en:string,hi:string,mr:string)=>({en,hi,mr})[uiLocale];
  useFocusEffect(React.useCallback(()=>{
    let active=true;
    void diagnosticsSnapshot().then(value=>{if(active)setData(value)});
    return ()=>{active=false};
  },[]));
  const labels=[
    tr("Scheduled","शेड्यूल हुए","नियोजित"),tr("Flexible timing","लचीला समय","लवचिक वेळ"),
    tr("Posted","भेजे गए","पाठवलेल्या"),tr("Over a minute late","एक मिनट से अधिक देर","एक मिनिटाहून उशीर"),
    tr("Blocked","रोके गए","अवरोधित"),tr("Expired","समय बीत गया","वेळ निघून गेली"),
    tr("Errors","त्रुटियाँ","त्रुटी")
  ];
  const title=tr("Share diagnostics","डायग्नोस्टिक्स साझा करें","निदान माहिती शेअर करा");
  return <>
    <Text style={styles.sectionLabel}>{tr("Reminder activity","रिमाइंडर गतिविधि","आठवणींची नोंद")}</Text>
    <View style={styles.group}>
      {reminderKeys.map((key,i)=><MetricRow key={key} label={labels[i]} value={String(data?.counts[key]??0)}/>)}
      <View style={styles.row}><Text style={[styles.rowSub,{flex:1}]}>{tr(
        "Counts on this phone include rescheduled alerts. Posted means Android accepted the notification. It may still have been silent.",
        "दोबारा शेड्यूल किए गए अलर्ट भी गिने जाते हैं। भेजी गई सूचना साइलेंट भी हो सकती है।",
        "पुन्हा नियोजित केलेल्या सूचनाही मोजल्या जातात. पाठवलेली सूचना मूक असू शकते."
      )}</Text></View>
      <View style={styles.divider}/>
      <View style={styles.row}>
        <View style={{flex:1}}>
          <Text style={styles.metricLabel}>{title}</Text>
          <Text style={styles.rowSub}>{tr(
            "Send crash reports, usage events and reminder counts to Firebase. Custom events exclude task text and recordings.",
            "Firebase को क्रैश रिपोर्ट, उपयोग और रिमाइंडर के आँकड़े भेजें। इन आँकड़ों में काम का टेक्स्ट या ऑडियो नहीं होता।",
            "Firebase ला क्रॅश अहवाल, वापर आणि आठवणींची आकडेवारी पाठवा. आकडेवारीत कामाचा मजकूर वा ऑडिओ नसतो."
          )}</Text>
        </View>
        <Switch accessibilityLabel={title} value={!!data?.enabled} disabled={!data||busy}
          onValueChange={async on=>{
            setBusy(true);
            await configureDiagnostics(settings.consentAccepted,on?"on":"off");
            setData(await diagnosticsSnapshot());
            setBusy(false);
          }}/>
      </View>
    </View>
  </>;
}

function MetricRow({ label, value }: { label: string; value: string }) {
  const [COLORS, styles] = useStyles();
  return (
    <View style={styles.metricRow}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

const useStyles = paperStyles(COLORS => StyleSheet.create({
  avatar:{width:42,height:42,borderRadius:21,backgroundColor:COLORS.accentSoft,alignItems:"center",justifyContent:"center"},
  initial:{fontSize:20,fontFamily: "ManropeBold",color:COLORS.accent},
  safe: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    paddingHorizontal: SPACING.xl,
    paddingBottom: SPACING.xxl,
  },
  sectionLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontFamily: "ManropeBold",
    letterSpacing: 0.7,
    textTransform: "uppercase",
    marginTop: SPACING.lg,
    marginBottom: SPACING.sm,
    paddingLeft: 4,
  },
  group: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    overflow: "hidden",
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginLeft: SPACING.lg,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 58,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 14,
    gap: SPACING.md,
  },
  rowTextCol: {
    flex: 1,
  },
  rowTitle: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontFamily: "ManropeSemi",
  },
  rowSub: {
    color: COLORS.textSecondary,
    fontFamily: "Manrope", fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  rowMeta: {
    color: COLORS.textMuted,
    fontSize: 13,
    fontFamily: "ManropeBold",
  },
  leadBlock: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: 16,
  },
  leadChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: SPACING.md,
  },
  leadChip: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceElevated,
    justifyContent: "center",
  },
  leadChipSelected: {
    backgroundColor: COLORS.accent,
  },
  leadChipText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontFamily: "ManropeSemi",
  },
  leadChipTextSelected: {
    color: COLORS.onAccent,
    fontFamily: "ManropeBold",
  },
  metricRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 48,
    paddingHorizontal: SPACING.lg,
  },
  metricLabel: {
    color: COLORS.textSecondary,
    fontFamily: "Manrope", fontSize: 14,
  },
  metricValue: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontFamily: "ManropeSemi",
    fontVariant: ["tabular-nums"],
  },
  actionRowText: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 14,
    fontFamily: "ManropeSemi",
  },
  footnote: {
    color: COLORS.textMuted,
    fontFamily: "Manrope", fontSize: 13,
    lineHeight: 19,
  },
  dangerRow: {
    marginTop: SPACING.xl,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.dangerSoft,
    justifyContent: "center",
    alignItems: "center",
  },
  dangerText: {
    color: COLORS.danger,
    fontSize: 15,
    fontFamily: "ManropeBold",
  },
}));
