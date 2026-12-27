import React,{useState} from "react";
import {Image,View} from "react-native";
import {useAssistant} from "../context/AssistantContext";
import {useApp} from "../context/AppContext";
import {assistantNative} from "../services/assistant";
import {currentOwner} from "../services/cloud";
import {requestNotificationPermission} from "../services/notifications";
import {requestMicrophonePermission} from "../services/speechRecognition";
import {listAllTasks} from "../db/taskRepository";
import {flexible,followTimes,freeSlots} from "../domain/assistant";
import {parseNaturalDueDate,formatIsoWithOffset} from "../domain/dateParser";
import {taskTitleKey} from "../domain/voiceSave";
import {Box,Button,Copy,Field,Gate,Options,Row,TaskLink,contextFor,useAction,useWords} from "./AssistantKit";

function useDictation(){
  const {settings}=useApp();
  const {tr}=useWords();
  const act=useAction();
  const [recording,setRecording]=useState(false);
  const listen=(result:(s:string)=>void)=>act(async()=>{
    if(!await requestMicrophonePermission())throw Error("speech");
    setRecording(true);
    try{
      const text=(await assistantNative.dictate(settings.language)).trim();
      if(!text)throw Error("speech");
      result(text);
    }finally{setRecording(false)}
  });
  return (set:(s:string)=>void)=><>
    <Button label={recording?tr("Listening…","सुन रहा है…","ऐकत आहे…"):tr("Speak with Android","Android से बोलें","Android वर बोला")} press={()=>listen(set)}/>
    <Copy>{tr("Your phone’s speech service may use the internet.","फ़ोन की वॉइस सेवा इंटरनेट का उपयोग कर सकती है।","फोनची व्हॉइस सेवा इंटरनेट वापरू शकते.")}</Copy>
  </>
}
type Draft={title:string;due:string;include:boolean};
function inputTime(iso:string|null,zone:string){
  return iso?formatIsoWithOffset(new Date(iso),zone).slice(0,16).replace("T"," "):"";
}
function localTime(text:string,zone:string){
  if(!text.trim())return null;
  const due=parseNaturalDueDate(text,new Date(),zone).dueIso;
  if(!due||Date.parse(due)<=Date.now())throw Error("date");
  return due;
}

export function Review({basic}:{basic:boolean}){
  const a=useAssistant(),act=useAction(),{tr,names,fmt}=useWords(),dictate=useDictation();
  const {tasks,settings,createManualTask}=useApp(),zone=settings.timezone;
  const route=a.route!,image=route.image;
  const [text,setText]=useState(basic?route.target||"":route.text||"");
  const [drafts,setDrafts]=useState<Draft[]>([]);
  const [saved,setSaved]=useState<string[]>([]);
  const update=(i:number,patch:Partial<Draft>)=>setDrafts(prev=>prev.map((d,k)=>i===k?{...d,...patch}:d));
  const pick=drafts.filter(d=>d.include);
  const {access}=a;
  const extract=()=>act(async()=>{
    const result=await a.run(image?"image":"text",image?{image}:{question:text});
    setDrafts(result.items.map((t:{title:string;due:string|null})=>({title:t.title,due:inputTime(t.due,zone),include:true})));
  });
  const manual=()=>{
    const parsed=parseNaturalDueDate(text,new Date(),zone);
    setDrafts([{title:(parsed.cleanedText||text).trim().slice(0,120),due:inputTime(parsed.dueIso,zone),include:true}]);
  };
  const save=()=>act(async()=>{
    const items=pick.map(d=>({title:d.title.trim(),due:localTime(d.due,zone)}));
    const current=await listAllTasks();
    const keys=new Set(current.filter(t=>t.status!=="completed").map(t=>taskTitleKey(t.title)+"|"+(t.due?Date.parse(t.due):"")));
    for(const item of items){
      const key=taskTitleKey(item.title)+"|"+(item.due?Date.parse(item.due):"");
      if(keys.has(key))throw Error("duplicate");
      keys.add(key);
    }
    for(const [index,item] of items.entries()){
      if(a.owner!==currentOwner())throw Error("session");
      const task=await createManualTask({...item,priority:"normal",notes:null});
      update(drafts.indexOf(pick[index]),{include:false});
      setSaved(old=>[...old,task.id]);
    }
    setDrafts([]);setText("");
  },tr("Saved to your tasks","काम सहेजा गया","काम जतन केले"));
  return <>
    {route.invalid&&<Box><Copy>{tr("Couldn’t read that share. Send one image under 10 MB or paste your text.","एक तस्वीर या टेक्स्ट भेजें।","एक चित्र किंवा मजकूर पाठवा.")}</Copy></Box>}
    {image&&!saved.length&&<Image resizeMode="contain" accessibilityLabel={names.image} source={{uri:"data:image/jpeg;base64,"+image}} style={{height:210,width:"100%",borderRadius:18}}/>}
    {saved.length>0&&<><Copy kind="success">{saved.length} {tr("saved","सहेजे गए","जतन केले")}</Copy>{saved.map(id=><TaskLink key={id} id={id}/>)}
      <Button label={tr("Done","हो गया","झाले")} press={a.close}/></>}
    {!drafts.length&&!saved.length&&<>
      {basic&&<>
        {!access?.remaining.voice&&<Copy>{access?.role==="trial"?tr("AI voice resets ","AI वॉइस रीसेट ","AI व्हॉइस रीसेट ")+fmt(access.reset):tr("Keep using voice and review the time before saving.","सेव करने से पहले समय जाँचें।","जतन करण्यापूर्वी वेळ तपासा.")}</Copy>}
        {dictate(setText)}
      </>}
      {!basic&&!image&&<Copy>{tr("Share one screenshot or message from WhatsApp or Photos using Share → Bubble AI. Or paste the message below.","स्क्रीनशॉट या संदेश के लिए शेयर → Bubble AI चुनें।","स्क्रीनशॉट किंवा संदेशासाठी शेअर → Bubble AI निवडा.")}</Copy>}
      {!image&&<Field label={basic?tr("Your words","आपके शब्द","तुमचे शब्द"):names.text} value={text} multi max={basic?300:2000} change={setText} hint={tr("Call Aai tomorrow at 5 pm","कल शाम 5 बजे माँ को फोन","उद्या संध्याकाळी ५ वाजता आईला फोन")}/>}
      {!basic&&<Gate tool={image?"image":"text"}>
        <Copy>{tr("Send just this item to Gemini to find up to five tasks. Remove private details first. Nothing saves until you approve.","केवल यह सामग्री Gemini को भेजें। निजी जानकारी हटा दें। जाँच के बाद ही सेव होगा।","फक्त हा मजकूर किंवा फोटो Gemini कडे जाईल. खाजगी तपशील काढा. तपासल्यानंतरच जतन होईल.")}</Copy>
        <Button label={tr("Find tasks","काम खोजें","कामे शोधा")} disabled={!image&&!text.trim()} press={extract}/>
      </Gate>}
      <Button secondary={!basic} label={basic?tr("Review task","काम जाँचें","काम तपासा"):tr("Enter manually","खुद लिखें","स्वतः लिहा")} disabled={basic&&!text.trim()} press={manual}/>
      {basic&&<Row title={names.plan} press={()=>a.open("plan")}/>}
    </>}
    {!!drafts.length&&<>
      <Copy kind="accent">{tr("Check the details before saving.","सेव करने से पहले जाँचें।","जतन करण्यापूर्वी तपासा.")}</Copy>
      {drafts.map((draft,i)=>{
        const due=draft.due?parseNaturalDueDate(draft.due,new Date(),zone).dueIso:null;
        return <Box key={i}>
          <Row checked={draft.include} title={tr("Task ","काम ","काम ")+(i+1)} press={()=>update(i,{include:!draft.include})}/>
          <Field label={tr("Title","नाम","शीर्षक")} value={draft.title} change={title=>update(i,{title})}/>
          {tasks.some(t=>t.status!=="completed"&&taskTitleKey(t.title)===taskTitleKey(draft.title))&&<Copy kind="bold">{tr("Similar task already saved","ऐसा काम पहले से है","असे काम आधीच आहे")}</Copy>}
          <Field label={tr("Time · optional","समय · वैकल्पिक","वेळ · ऐच्छिक")} hint="YYYY-MM-DD HH:mm" value={draft.due} change={due=>update(i,{due})}/>
          <Copy>{fmt(due)}</Copy>
        </Box>
      })}
      <Button label={tr("Save selected","चुने हुए सेव करें","निवडलेले जतन करा")+" · "+pick.length} disabled={!pick.length||pick.some(d=>!d.title.trim())} press={save}/>
      <Button secondary label={tr("Discard review","रद्द करें","रद्द करा")} press={a.close}/>
    </>}
  </>
}

export function Follow(){
  const a=useAssistant(),act=useAction(),{tr,fmt}=useWords(),{tasks,settings,setTaskStatus,snoozeTask}=useApp();
  const [id,select]=useState(a.route?.target),[count,setCount]=useState(1);
  const [proposal,propose]=useState<{time:string;question:string;version:string}|null>(null);
  const open=tasks.filter(t=>t.status!=="completed");
  const task=open.find(t=>t.id===id);
  const keep=a.prefs.checks.filter(c=>c.id!==id);
  const check=task&&a.prefs.checks.find(c=>c.id===id&&c.due===task.due);
  const [filter,setFilter]=useState("");
  if(!task)return <>
    <Copy kind="title">{tr("What are you waiting on?","किसका इंतज़ार है?","कशाची वाट पाहत आहात?")}</Copy>
    {!!a.route?.text&&<Copy kind="accent">{a.route.text}</Copy>}
    {!open.length?<Copy>{tr("No open tasks.","कोई काम बाकी नहीं।","कामे बाकी नाहीत.")}</Copy>:<>
      <Field label={tr("Choose a task","काम चुनें","काम निवडा")} value={filter} change={setFilter}/>
      {open.filter(t=>t.title.toLowerCase().includes(filter.toLowerCase())).sort((x,y)=>Number(a.prefs.checks.some(c=>c.id===y.id))-Number(a.prefs.checks.some(c=>c.id===x.id))).slice(0,50).map(t=><Row key={t.id} title={t.title} icon="time-outline" sub={a.prefs.checks.some(c=>c.id===t.id&&c.due===t.due)?tr("Following up","फ़ॉलो-अप","फॉलो-अप"):fmt(t.due)} press={()=>{select(t.id);propose(null)}}/>)}
    </>}
  </>
  const suggest=()=>act(async()=>{
    const choices=freeSlots(tasks,Math.max(Date.now(),Date.parse(task.due||"")||0)+1800000,settings.timezone,4,21);
    if(!choices.length)throw Error("changed");
    propose({...await a.run("follow",{tasks:contextFor([task]),choices}),version:task.updatedAt});
  });
  const times=proposal?followTimes(Date.parse(proposal.time),count):check?.times||[];
  const save=()=>act(async()=>{
    if(!await requestNotificationPermission())throw Error("permission");
    const current=(await listAllTasks()).find(t=>t.id===task.id);
    if(!proposal||current?.updatedAt!==proposal.version||times[0]<=Date.now())throw Error("changed");
    await a.save({checks:[...keep,{id:task.id,due:task.due,times,question:proposal.question}]});
    propose(null);
  },tr("Follow-ups scheduled","फ़ॉलो-अप तय हुआ","फॉलो-अप ठरवले"));
  return <>
    <TaskLink id={task.id}/>
    <Copy kind="title">{check?.question||proposal?.question||tr("Check back if it’s still open","बाकी हो तो फिर याद दिलाएँ","बाकी असल्यास पुन्हा आठवण")}</Copy>
    <Box>
      <Copy kind="label">{tr("Only you get these alerts","सूचना सिर्फ़ आपको मिलेगी","या सूचना फक्त तुम्हाला मिळतील")}</Copy>
      <Copy>{tr("Checks stop when you complete, delete or move the task. Bubble never messages anyone.","काम पूरा होने, हटाने या बदलने पर फ़ॉलो-अप बंद होगा।","काम पूर्ण, हटवले किंवा वेळ बदलली की तपासणी थांबेल.")}</Copy>
    </Box>
    {!!proposal&&<Options labels={["1×","2×","3×"]} index={count-1} select={i=>setCount(i+1)}/>}
    <View>{times.map(time=><Row key={time} icon={time<=a.now?"checkmark":"notifications-outline"} title={fmt(time)}/>)}</View>
    {check?<><Button label={tr("Mark done","पूरा करें","पूर्ण करा")} press={()=>act(async()=>{
      await setTaskStatus(task.id,"completed");await a.save({checks:keep});a.close();
    })}/>
      <Button secondary label={tr("Ask again in an hour","एक घंटे बाद पूछें","एका तासाने विचारा")} press={()=>act(async()=>{
        const at=followTimes(Date.now()+3600000,1)[0];
        await a.save({checks:[...keep,{...check,times:[at,...check.times.filter(t=>t>at+1800000)].slice(0,3)}]});
      },tr("Snoozed","टाला गया","पुढे ढकलले"))}/>
      <Button secondary label={tr("Stop checks","फ़ॉलो-अप रोकें","तपासणी थांबवा")} press={()=>act(()=>a.save({checks:keep}),tr("Checks stopped","रोक दिया","थांबवले"))}/>
    </>:proposal?<Button label={tr("Approve check-ins","मंज़ूर करें","मंजूर करा")} press={save}/>:<>
      <Gate tool="follow"><Copy>{tr("Share this task’s title, time, priority and status with Gemini for a check-in suggestion.","इस काम के विवरण से Gemini सुझाव देगा।","या कामाच्या तपशिलावरून Gemini सूचना देईल.")}</Copy><Button label={tr("Suggest a check-in","समय सुझाएँ","वेळ सुचवा")} press={suggest}/></Gate>
      <Button secondary label={tr("Snooze task for an hour","एक घंटा टालें","एक तास पुढे ढकला")} press={()=>act(async()=>{await snoozeTask(task.id,60);a.close()})}/>
    </>}
  </>
}
export function Memory(){
  const a=useAssistant(),act=useAction(),{tr}=useWords(),{tasks}=useApp(),dictate=useDictation();
  const [query,ask]=useState(a.route?.text||""),[fact,edit]=useState(""),[idx,pick]=useState(-1);
  const [answer,show]=useState<{summary:string;ids:string[]}|null>(null);
  const [manage,setManage]=useState(false);
  const search=(q:string)=>{ask(q);show(null)};
  const matches=tasks.filter(t=>t.title.toLowerCase().includes(query.toLowerCase().trim()));
  const words=query.toLowerCase().split(/[^\p{L}\p{M}\d]+/u).filter(word=>word.length>=3);
  const relevant=tasks.filter(t=>words.some(word=>t.title.toLowerCase().includes(word)));
  const context=(relevant.length?relevant:tasks).slice(0,50);
  const facts=a.prefs.facts;
  const enabled=["premium","trial"].includes(a.access?.role||"");
  return <>
    <Field label={tr("Ask about a task","काम के बारे में पूछें","कामाबद्दल विचारा")} value={query} change={search} hint={tr("What’s pending with Ravi?","रवि के साथ क्या बाकी है?","रवीकडे काय बाकी आहे?")}/>
    {dictate(search)}
    {answer?<><Copy kind="title">{answer.summary}</Copy>
      <Copy kind="label">{tr("From your task list","आपकी सूची से","तुमच्या यादीतून")}</Copy>
      {[...new Set(answer.ids)].map(id=><TaskLink key={id} id={id}/>)}
      <Button label={tr("Ask another question","फिर पूछें","पुन्हा विचारा")} press={()=>search("")}/>
    </>:<>
      <Gate tool="memory">
        <Copy>{tr("Share this question and "+context.length+" task titles, times, priorities and statuses with Gemini. Notes stay private.","सवाल और "+context.length+" कामों के नाम, समय, प्राथमिकता और स्थिति Gemini को भेजें।","प्रश्न आणि "+context.length+" कामांची नावे, वेळा, प्राधान्य आणि स्थिती Gemini ला पाठवा.")}</Copy>
        <Row title={tr("Include saved preferences","पसंद शामिल करें","पसंती वापरा")+" · "+facts.length} checked={a.prefs.memory} press={()=>act(()=>a.save({memory:!a.prefs.memory}))}/>
        <Button label={tr("Ask Gemini","Gemini से पूछें","Gemini ला विचारा")} disabled={!query.trim()||(!context.length&&!(a.prefs.memory&&facts.length))}
          press={()=>act(async()=>show(await a.run("memory",{tasks:contextFor(context),question:query,preferences:a.prefs.memory?facts:[]})))}/>
      </Gate>
      <Copy kind="label">{tr("On this phone","इस फ़ोन पर","या फोनवर")+" · "+matches.length}</Copy>
      {matches.slice(0,6).map(t=><TaskLink key={t.id} id={t.id}/>)}
    </>}
    <Button secondary label={tr("Manage memory","मेमोरी प्रबंधित करें","मेमरी व्यवस्थापन")} press={()=>setManage(!manage)}/>
    {manage&&<Box>
      <Copy>{tr("Only preferences you approve are saved on this device. Avoid passwords, financial details and private contacts.","सिर्फ़ मंज़ूर पसंद इस फ़ोन पर रहेंगी। पासवर्ड या निजी जानकारी न डालें।","मंजूर केलेली पसंती याच फोनवर जतन होते. पासवर्ड किंवा खाजगी माहिती लिहू नका.")}</Copy>
      {facts.map((item,i)=><View key={i}><Row title={item} press={()=>{edit(item);pick(i)}}/>
        <Button secondary label={tr("Forget","हटाएँ","विसरा")} press={()=>act(async()=>{await a.save({facts:facts.filter((_,j)=>i!==j)});pick(-1);edit("");show(null)})}/></View>)}
      {(enabled||idx!==-1)&&<><Field label={tr("Preference","पसंद","पसंती")} value={fact} change={edit} hint={tr("I prefer calls after 10 am","फ़ोन 10 बजे के बाद","कॉल १० नंतर")} max={140}/>
        <Button label={tr("Save on this phone","फ़ोन पर रखें","फोनवर जतन करा")} disabled={!fact.trim()||(idx<0&&facts.length>=12)}
          press={()=>act(async()=>{
            const list=[...facts];list[idx<0?facts.length:idx]=fact.trim();await a.save({facts:list});edit("");pick(-1);
          },tr("Preference saved","पसंद सहेजी","पसंती जतन केली"))}/></>}
    </Box>}
  </>
}

export function Brief(){
  const a=useAssistant(),act=useAction(),{tasks,settings,uiLocale}=useApp(),{tr}=useWords();
  const day=(d:Date)=>d.toLocaleDateString("sv-SE",{timeZone:settings.timezone}),today=day(new Date());
  const due=tasks.filter(t=>t.status!=="completed"&&t.due&&day(new Date(t.due))<=today)
    .sort((x,y)=>Date.parse(x.due!)-Date.parse(y.due!));
  const behind=due.filter(t=>day(new Date(t.due!))<today).length;
  const stamp=due.map(t=>t.id+"."+t.updatedAt).join("|");
  const brief=a.prefs.brief;
  const fresh=brief&&brief.date===today&&brief.stamp===stamp?brief:null;
  const enabled=["trial","premium"].includes(a.access?.role||"");
  const [full,expand]=useState(false);
  const hours=[6,7,8,9,10,11];
  const [reading,setReading]=useState(false);
  return <>
    <Copy kind="accent">{due.length-behind} {tr("due today","आज","आज")} · {behind} {tr("overdue","देर से","थकीत")}</Copy>
    {fresh?<><Copy kind="title">{fresh.summary}</Copy>
      <Row title={reading?tr("Stop","रोकें","थांबा"):tr("Listen","सुनें","ऐका")} icon={reading?"stop":"play"} press={()=>act(async()=>{
        const ok=await assistantNative.speakBrief(reading?"":fresh.summary,uiLocale+"-IN");
        if(!reading&&!ok)throw Error("reading");
        setReading(!reading);
      })}/>
      {[...new Set(fresh.ids)].map(id=><TaskLink key={id} id={id}/>)}
    </>:due.length?<Gate tool="brief">
      <Copy>{tr("Send up to 50 due and overdue task titles, times, priorities and statuses to Gemini for today’s highlights.","आज और देरी वाले 50 तक कामों का विवरण Gemini को भेजें।","आजची आणि उशीर झालेली ५० पर्यंत कामे Gemini ला पाठवा.")}</Copy>
      <Button label={tr("Prepare my briefing","मेरा सारांश बनाएँ","आढावा तयार करा")} press={()=>act(async()=>{
        const result=await a.run("brief",{tasks:contextFor(due)});
        await a.save({brief:{...result,date:today,stamp}});
      })}/>
    </Gate>:<Copy kind="title">{tr("Nothing due. Enjoy a slower morning.","आज कोई काम तय नहीं।","आज काही बाकी नाही.")}</Copy>}
    {brief?.date===today&&!fresh&&<Copy>{tr("Your list has changed. Here’s the latest.","सूची बदल गई। नई सूची देखें।","यादी बदलली आहे. नवीन यादी पहा.")}</Copy>}
    {!!due.length&&<><Copy kind="label">{tr("Your day","आपका दिन","तुमचा दिवस")}</Copy>
      <View>{due.filter(t=>!fresh?.ids.includes(t.id)).slice(0,full?due.length:3).map(t=><TaskLink key={t.id} id={t.id}/>)}</View>
      {!full&&due.length>3&&<Button label={tr("See my day","दिन देखें","दिवस पहा")} press={()=>expand(true)}/>}</>}
    {(enabled||a.prefs.morning)&&<Box>
      <Row checked={a.prefs.morning} title={tr("Morning reminder","सुबह की सूचना","सकाळची आठवण")}
        press={()=>act(async()=>{
          if(!a.prefs.morning&&(!enabled||!await requestNotificationPermission()))throw Error("permission");
          await a.save({morning:!a.prefs.morning});
        })}/>
      <Copy>{tr("A private alert on days with tasks. AI runs only when you ask.","काम होने पर निजी सूचना। AI सिर्फ़ अनुरोध पर।","काम असल्यास खाजगी सूचना. AI फक्त विनंती केल्यावर.")}</Copy>
      {a.prefs.morning&&<Options labels={hours.map(h=>h+":00")} index={hours.indexOf(a.prefs.hour)} select={i=>act(()=>a.save({hour:hours[i]}))}/>}
    </Box>}
  </>
}
type Change={id:string;version:string;time:string;include:boolean};
export function Move(){
  const a=useAssistant(),act=useAction(),{tasks,settings,moveTasks}=useApp(),{fmt,tr}=useWords();
  const overdue=tasks.filter(t=>t.status!=="completed"&&t.due&&Date.parse(t.due)<Date.now());
  const eligible=overdue.filter(t=>flexible(t,Date.now()));
  const [ids,setIds]=useState<string[]>(()=>eligible.slice(0,5).map(t=>t.id));
  const [changes,setChanges]=useState<Change[]>([]);
  const [instruction,edit]=useState(a.route?.text||"");
  const selected=eligible.filter(t=>ids.includes(t.id));
  const chosen=changes.filter(i=>i.include);
  const zone=settings.timezone;
  const preview=()=>act(async()=>{
    const choices=freeSlots(tasks,Date.now()+15*60000,zone,4,20);
    if(choices.length<selected.length)throw Error("changed");
    const data=await a.run("move",{tasks:contextFor(selected),choices,question:instruction});
    setChanges(data.moves.map((m:{id:string;time:string})=>({...m,include:true,version:selected.find(t=>t.id===m.id)!.updatedAt,time:inputTime(m.time,zone)})));
  });
  const update=(i:number,patch:Partial<Change>)=>setChanges(old=>old.map((m,j)=>i===j?{...m,...patch}:m));
  return <>
    {changes.length?<><Copy kind="accent">{tr("Only checked reminders will move.","सिर्फ़ चुने हुए रिमाइंडर बदलेंगे।","निवडलेल्या आठवणींच्या वेळा बदलतील.")}</Copy>
      {changes.map((m,i)=>{
        const t=tasks.find(t=>t.id===m.id);
        return <Box key={m.id}><Row checked={m.include} title={t?.title||tr("Task missing","काम नहीं मिला","काम सापडले नाही")} sub={fmt(t?.due||null)} press={()=>update(i,{include:!m.include})}/>
          {m.include&&<Field label={tr("New time","नया समय","नवीन वेळ")+" · YYYY-MM-DD HH:mm"} value={m.time} change={time=>update(i,{time})}/>}</Box>
      })}
      <Button label={tr("Apply changes","बदलाव लागू करें","बदल लागू करा")+" · "+chosen.length} disabled={!chosen.length} press={()=>act(async()=>{
        const items=chosen.map(m=>({...m,time:localTime(m.time,zone)||""}));
        if(currentOwner()!==a.owner)throw Error("session");
        await moveTasks(items);a.close();
      })}/>
      <Button secondary label={tr("Keep original times","पुराना समय रखें","मूळ वेळ ठेवा")} press={()=>setChanges([])}/>
    </>:<>
      <Copy kind="title">{eligible.length?tr("Make room in your day","दिन में समय निकालें","दिवसात वेळ काढा"):tr("Nothing flexible is overdue","कोई लचीला काम बाकी नहीं","बदलण्यासारखे थकीत काम नाही")}</Copy>
      {eligible.length>0&&<Gate tool="move">
        <View>{eligible.map(t=><Row key={t.id} checked={ids.includes(t.id)} title={t.title} sub={fmt(t.due)} press={()=>setIds(ids.includes(t.id)?ids.filter(id=>id!==t.id):ids.length<10?[...ids,t.id]:ids)}/>)}</View>
        <Field label={tr("Preferences for this plan","इस योजना की पसंद","या योजनेसाठी पसंती")} value={instruction} change={edit} hint={tr("Keep lunch free","दोपहर खाली रखें","दुपार मोकळी ठेवा")}/>
        <Copy>{tr("Send the selected task details and open times to Gemini for a preview. No changes until you approve.","चुने काम और खाली समय Gemini को भेजें। बदलाव मंज़ूरी के बाद।","निवडलेली कामे व मोकळा वेळ Gemini ला पाठवा. मंजुरीनंतर बदल होतील.")}</Copy>
        <Button label={tr("Preview times","समय देखें","वेळा पहा")} disabled={!selected.length} press={preview}/>
      </Gate>}
      <Box><Copy kind="bold">{tr("Kept in place","समय सुरक्षित","वेळ कायम")}</Copy>
        <Copy>{tr("Bills, repeats, high priorities and marked deadlines stay put. Tap a task to change it yourself.","बिल, दोहराव, ज़रूरी काम और समय सीमाएँ नहीं बदलेंगे।","बिले, पुनरावृत्ती, महत्त्वाची कामे आणि अंतिम मुदती बदलणार नाहीत.")}</Copy>
        {overdue.filter(t=>!a.access?.remaining.move||!eligible.includes(t)).map(t=><TaskLink key={t.id} id={t.id}/>)}
      </Box>
    </>}
  </>
}
