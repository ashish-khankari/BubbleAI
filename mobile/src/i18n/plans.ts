import type {ResolvedLocale} from "./translations";
import {planFeatures,tiers} from "../domain/plans";

export function planCopy(locale:ResolvedLocale){
  const tr=(en:string,hi:string,mr:string)=>({en,hi,mr})[locale];
  const voice=tr("Voice commands","वॉइस कमांड","व्हॉइस कमांड");
  const typed=tr("Typed AI requests","लिखित AI अनुरोध","लिखित AI विनंत्या");
  const shots=tr("Screenshot tasks","स्क्रीनशॉट से काम","स्क्रीनशॉटवरून कामं");
  const backup=tr("Automatic cloud backup & restore","ऑटो क्लाउड बैकअप और रीस्टोर","स्वयंचलित क्लाउड बॅकअप व पुनर्संचयित करणे");
  const core=tr("Unlimited manual tasks, offline lists and reminders","असीमित मैनुअल काम, ऑफ़लाइन सूची और रिमाइंडर","अमर्याद हाताने जोडलेली कामं, ऑफलाइन यादी आणि आठवणी");
  const mic=tr("Floating mic in English, Hindi and Marathi","अंग्रेज़ी, हिंदी और मराठी में फ़्लोटिंग माइक","इंग्रजी, हिंदी व मराठीत फ्लोटिंग माइक");
  const brief=tr("Morning briefings & smart rescheduling","सुबह का सारांश और स्मार्ट रीशेड्यूलिंग","सकाळचा आढावा व स्मार्ट वेळापत्रक");
  const trial=tr("Optional 7-day Premium trial","7 दिन का वैकल्पिक ट्रायल","७ दिवसांचा ऐच्छिक ट्रायल");
  const memory=tr("Personal memory","निजी मेमोरी","वैयक्तिक मेमरी");
  const follow=tr("Intelligent follow-ups","स्मार्ट फ़ॉलो-अप","स्मार्ट फॉलो-अप");
  const manual=tr("Manual tasks","मैनुअल काम","हाताने जोडलेली कामं");
  const reminders=tr("Reminders","रिमाइंडर","आठवणी");
  const local=tr("Tasks stay on this phone","काम इसी फ़ोन पर रहते हैं","कामं याच फोनवर राहतात");
  return {
    names:[tr("Guest","मेहमान","पाहुणे"),tr("Free","मुफ़्त","मोफत"),"Premium"],
    current:tr("Your plan","आपका प्लान","तुमची योजना"),
    region:[tr("India","भारत","भारत"),tr("Other countries","अन्य देश","इतर देश")],
    notice:tr("Preview only. Purchases are unavailable.","यह सिर्फ़ झलक है। अभी खरीद उपलब्ध नहीं है।","ही फक्त झलक आहे. सध्या खरेदी उपलब्ध नाही."),
    today:tr("No account needed","बिना खाते के","खात्याशिवाय"),
    account:tr("With an account","खाते के साथ","खात्यासह"),
    soon:tr("Coming soon","जल्द उपलब्ध","लवकरच"),
    perMonth:tr("/ month","/ महीना","/ महिना"),
    monthly:tr("Every month","हर महीने","दर महिन्याला"),
    guest:tr("To get started","शुरुआत के लिए","सुरुवातीसाठी"),
    compare:tr("Compare all plans","सभी प्लान की तुलना करें","सर्व योजनांची तुलना करा"),
    explore:tr("Back to plans","प्लान पर वापस जाएँ","योजनांकडे परत जा"),
    stats:[voice,typed,shots],
    guestStats:[tr("Voice commands to try","पहली वॉइस कमांड","सुरुवातीच्या व्हॉइस कमांड"),manual,reminders],
    features:{
      guest:[local,mic,tr("Offline lists and reminders","ऑफ़लाइन सूची और रिमाइंडर","ऑफलाइन यादी व आठवणी"),
        tr("Sign in anytime to keep a cloud copy","बैकअप के लिए कभी भी साइन इन करें","बॅकअपसाठी कधीही साइन इन करा")],
      free:[backup,core,mic,trial],
      premium:[backup,follow,brief,memory],
    },
    unlimited:tr("Unlimited","असीमित","अमर्याद"),
    table:[
      [voice,tr("3 once","3 एक बार","३ एकदा"),"—","200"],
      [typed,"—","—","30"],[shots,"—","—","20"],
      [follow,"—","—","30"],[memory,"—","—","30"],
      [tr("Automatic backup","ऑटो बैकअप","स्वयंचलित बॅकअप"),...tiers.map(t=>planFeatures[t].automaticBackup?"✓":"—")],
      [tr("Morning briefings","सुबह का सारांश","सकाळचा आढावा"),"—","—","✓"],
      [tr("Smart rescheduling","स्मार्ट रीशेड्यूलिंग","स्मार्ट वेळापत्रक"),"—","—","30"],
    ],
    shared:tr("All plans","सभी प्लान","सर्व योजना"),core,mic,
    included:tr("Included","शामिल","समाविष्ट"),excluded:tr("Not included","शामिल नहीं","समाविष्ट नाही"),
  };
}
