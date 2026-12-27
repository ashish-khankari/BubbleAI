package com.bubbleai.overlay

import android.app.*
import android.content.*
import android.database.sqlite.SQLiteDatabase
import android.net.Uri
import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import kotlin.concurrent.thread

// Only opaque task ids and times are scheduled. Revalidate before posting,
// including after a completion from the independent floating service.
class AssistantReceiver:BroadcastReceiver(){
  companion object {
    @Volatile var visible=false
    private fun id(key:String)=("assistant/"+key).hashCode()
    private fun pending(c:Context,key:String)=PendingIntent.getBroadcast(c,id(key),
      Intent(c,AssistantReceiver::class.java).setData(Uri.parse("bubblealert://local/"+Uri.encode(key))),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    private fun entries(state:JSONObject):Map<String,JSONObject>{
      val a=state.optJSONArray("alerts")?:JSONArray()
      return (0 until a.length()).map{a.getJSONObject(it)}.associateBy{it.getString("key")}
    }
    @Synchronized fun sync(c:Context,json:String?=null){
      val old=AssistantBridge.state(c)
      val next=json?.let{JSONObject(it)}?:old
      val mgr=c.getSystemService(AlarmManager::class.java)
      val notices=c.getSystemService(NotificationManager::class.java)
      val previous=entries(old)
      val upcoming=entries(next)
      if(json!=null)AssistantBridge.save(c,json)
      for((key,row) in previous)if(upcoming[key]?.optLong("at")!=row.optLong("at")||old.optString("owner")!=next.optString("owner")){
        mgr.cancel(pending(c,key));notices.cancel(id(key))
      }
      for((key,e) in upcoming){
        val time=e.getLong("at")
        if(time>System.currentTimeMillis()&&(json==null||previous[key]?.optLong("at")!=time||old.optString("owner")!=next.optString("owner")))
          try {
            mgr.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,time,pending(c,key))
            ReminderDiagnostics.record(c,"reminder_scheduled")
            ReminderDiagnostics.record(c,"reminder_inexact")
          } catch(e:Exception){ ReminderDiagnostics.record(c,"reminder_failed"); throw e }
      }
    }
  }
  override fun onReceive(c:Context,intent:Intent){
    val key=intent.data?.lastPathSegment?:return
    val result=goAsync()
    thread {
      try { post(c,key) } catch(_:SecurityException){ReminderDiagnostics.record(c,"reminder_blocked")} catch(_:Exception){ReminderDiagnostics.record(c,"reminder_failed")} finally {result.finish()}
    }
  }
  private fun post(c:Context,key:String){
    val state=AssistantBridge.state(c)
    val row=entries(state)[key]?:return
    val now=System.currentTimeMillis()
    if(now<row.getLong("at"))return
    if(now>=row.getLong("expires")){ReminderDiagnostics.record(c,"reminder_missed");return}
    val tool=row.getString("tool")
    if(visible && tool!="follow")return
    val task=row.optString("task")
    if(task.isNotEmpty()||tool=="brief"){
      val path=File(c.filesDir,"SQLite/bubble_ai_v1.db")
      val db=SQLiteDatabase.openDatabase(path.path,null,SQLiteDatabase.OPEN_READONLY)
      val ok=db.use{
        val check=if(task.isNotEmpty())"id=? AND COALESCE(due,'')=?" else "due IS NOT NULL AND datetime(due) < datetime('now','localtime','start of day','+1 day','utc')"
        val params=if(task.isNotEmpty())arrayOf(task,row.optString("due"))else null
        it.rawQuery("SELECT 1 FROM tasks WHERE status!='completed' AND "+check+" LIMIT 1",params).use{cur->cur.moveToFirst()}
      }
      if(!ok)return
    }
    val mgr=c.getSystemService(NotificationManager::class.java)
    val channel="assistant_"+tool
    mgr.createNotificationChannel(NotificationChannel(channel,row.getString("channel"),
      if(tool=="follow") NotificationManager.IMPORTANCE_DEFAULT else NotificationManager.IMPORTANCE_LOW))
    val uri=Uri.parse("bubbleai:///?assistant="+tool+"&target="+Uri.encode(task))
    val tap=PendingIntent.getActivity(c,id(key),Intent(Intent.ACTION_VIEW,uri).setPackage(c.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK),PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val notification=Notification.Builder(c,channel).setSmallIcon(android.R.drawable.ic_popup_reminder)
      .setContentTitle("Bubble AI").setContentText(row.getString("message")).setAutoCancel(true)
      .setTimeoutAfter(row.getLong("expires")-now).setVisibility(Notification.VISIBILITY_PRIVATE)
      .setContentIntent(tap).build()
    if(entries(AssistantBridge.state(c))[key]?.optLong("at")==row.optLong("at")){
      if(!mgr.areNotificationsEnabled() || mgr.getNotificationChannel(channel)?.importance==NotificationManager.IMPORTANCE_NONE){
        ReminderDiagnostics.record(c,"reminder_blocked");return
      }
      mgr.notify(id(key),notification)
      ReminderDiagnostics.record(c,"reminder_posted")
      if(now-row.getLong("at")>60_000L)ReminderDiagnostics.record(c,"reminder_late")
    }
  }
}
