package com.bubbleai.auth

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.Bundle
import android.os.Binder
import android.os.Process
import com.bubbleai.identity.Accounts
import com.bubbleai.identity.Production
import com.google.android.gms.tasks.Tasks
import java.util.concurrent.TimeUnit

// Resolve credentials in the Firebase-owning process for a worker-thread upload.
// This provider is private. Never persist a bearer token in overlay preferences.
class VoiceIdentity: ContentProvider() {
  override fun onCreate():Boolean {
    runCatching { Production.install() }
    return true
  }
  private var pending:Bundle?=null
  @Synchronized override fun call(method:String, arg:String?, extras:Bundle?):Bundle {
    check(Binder.getCallingUid()==Process.myUid())
    val accounts=Accounts()
    val user=accounts.current()
    val owner=if(user?.get("anonymous")==false) user["uid"] as String else ""
    check(owner==arg)
    if(method=="handoff"){
      val data=checkNotNull(extras)
      val next=Bundle().apply{
        putString("owner",owner)
        putString("text",data.getString("text")?.take(300))
        putString("tool",data.getString("tool"))
        putLong("at",android.os.SystemClock.elapsedRealtime())
      }
      pending=next
      android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({synchronized(this){if(pending===next)pending=null}},120000)
      return Bundle.EMPTY
    }
    if(method=="take"){
      val value=pending;pending=null
      return value?.takeIf{it.getString("owner")==owner&&android.os.SystemClock.elapsedRealtime()-it.getLong("at")<120000}?:Bundle.EMPTY
    }
    check(method=="voice")
    return Bundle().apply {
      putString("appCheck",Tasks.await(Production.token(),15,TimeUnit.SECONDS))
      if(owner.isNotEmpty()) putString("token",Tasks.await(accounts.accessToken(owner),8,TimeUnit.SECONDS))
    }
  }
  override fun getType(uri:Uri):String?=null
  override fun query(uri:Uri,projection:Array<out String>?,selection:String?,args:Array<out String>?,sort:String?):Cursor?=null
  override fun insert(uri:Uri,values:ContentValues?):Uri?=null
  override fun update(uri:Uri,values:ContentValues?,selection:String?,args:Array<out String>?)=0
  override fun delete(uri:Uri,selection:String?,args:Array<out String>?)=0
}
