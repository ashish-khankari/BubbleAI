// Optional, paid API checks. Only synthetic commands and fictional task IDs.
import { createGeminiClient } from "../src/geminiClient.js";
import {validateAndSanitizeModelOutput} from "../src/guardrails.js";
import type {ParseRequest} from "../src/schema.js";
import assert from "node:assert/strict";

const request:ParseRequest = {
  now_iso:"2026-12-19T11:00:00+05:30", timezone:"Asia/Kolkata",
  language:"mixed", transcript:"", open_tasks:[],
};

async function main(){
  const apiKey=process.env.GEMINI_API_KEY;
  if (!apiKey) throw Error("Provide GEMINI_API_KEY to run live tests");
  const client=createGeminiClient({apiKey,model:process.env.GEMINI_MODEL});
  async function parse(transcript:string, context:Partial<ParseRequest>={}){
    const req={...request,transcript,...context};
    const result=await client.parseVoiceTranscript(req,{timeoutMs:8000,isRetry:false});
    if(result.kind!=="json")throw Error(result.kind+("statusCode" in result?" "+result.statusCode:""));
    const checked=validateAndSanitizeModelOutput(result.data,req.open_tasks,Date.parse(req.now_iso));
    if(!checked.ok)throw Error(checked.error);
    const data=checked.data;
    console.log(data.intent,data.tasks.map(t=>[t.title,t.due,t.reminder_minutes_before]),data.target);
    return data;
  }
  const tomorrow=(time:string)=>Date.parse("2026-12-20T"+time+":00+05:30");
  const checks=[
    async()=>{
      const r=await parse("Tomorrow call Rahul at 10 am, दूध आणायचं आहे आणि शाम को gym जाना है");
      assert.deepEqual(r.tasks.map(t=>Date.parse(t.due!)),[tomorrow("10:00"),tomorrow("09:00"),tomorrow("18:00")]);
    },
    async()=>{
      const r=await parse("उद्या सकाळी walk ला जा आणि रात्री electricity bill भरो");
      assert.deepEqual(r.tasks.map(t=>Date.parse(t.due!)),[tomorrow("09:00"),tomorrow("20:00")]);
    },
    async()=>{
      const r=await parse("उद्या सकाळी 9 वाजता dentist appointment आहे, मला अर्धा तास आधी आठवण करून दे");
      assert.equal(r.tasks.length,1);
      assert.equal(Date.parse(r.tasks[0].due!),tomorrow("09:00"));
      assert.equal(r.tasks[0].reminder_minutes_before,30);
    },
    async()=>{
      const r=await parse("उद्या सकाळी सव्वा सात वाजता call Ravi आणि शाम को छह बजे दूध और ब्रेड लाना");
      assert.deepEqual(r.tasks.map(t=>Date.parse(t.due!)),[tomorrow("07:15"),tomorrow("18:00")]);
    },
    async()=>{
      const r=await parse("नाही, 10 वाजता कर",{
        recent_task_id:"meeting",open_tasks:[
          {id:"train",title:"Book train tickets",due:null},
          {id:"meeting",title:"Team sync",due:"2026-12-20T09:00:00+05:30",status:"pending"},
        ],
      });
      assert.equal(r.intent,"reschedule");
      assert.equal(r.target?.task_id,"meeting");
      assert.equal(Date.parse(r.target!.new_due!),tomorrow("10:00"));
    },
    async()=>{
      const r=await parse("kal shaam paune nau baje",{purpose:"due_only"});
      assert.equal(Date.parse(r.tasks[0].due!),tomorrow("20:45"));
    },
  ];
  for(const check of checks){
    try{await check();}catch(error){console.error(error);process.exitCode=1;}
  }
}
void main();

