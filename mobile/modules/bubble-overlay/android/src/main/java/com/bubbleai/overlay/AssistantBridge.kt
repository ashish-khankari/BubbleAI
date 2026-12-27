package com.bubbleai.overlay

import android.app.Activity
import android.content.*
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.*
import android.speech.*
import android.util.AtomicFile
import android.util.Base64
import org.json.JSONObject
import java.io.*
import java.util.UUID
import javax.net.ssl.HttpsURLConnection
import kotlin.concurrent.thread

internal object AssistantBridge {
  private fun file(c:Context)=AtomicFile(File(c.noBackupFilesDir,"assistant-profile.json"))
  fun state(c:Context)=runCatching {JSONObject(String(file(c).readFully()))}.getOrElse{JSONObject()}
  fun save(c:Context,s:String){
    val f=file(c)
    val stream=f.startWrite()
    try{stream.write(s.toByteArray());f.finishWrite(stream)}catch(t:Exception){f.failWrite(stream);throw t}
  }
  private fun balance(c:Context)=AtomicFile(File(c.noBackupFilesDir,"assistant-balance.json"))
  fun received(c:Context,owner:String,conn:HttpsURLConnection){
    val remaining=conn.getHeaderField("x-voice-left")?.toIntOrNull()?:return
    val f=balance(c)
    val data=JSONObject().put("owner",owner).put("stamp",conn.getHeaderField("x-access-now")?.toLongOrNull()?:0L)
      .put("voice",remaining).put("reset",conn.getHeaderField("x-access-reset")?.toLongOrNull()?:0L)
    val stream=f.startWrite()
    try{stream.write(data.toString().toByteArray());f.finishWrite(stream)}catch(t:Exception){f.failWrite(stream)}
  }
  fun available(c:Context,entry:JSONObject=state(c)):Int{
    val now=System.currentTimeMillis()
    if(entry.optLong("until")<=now)return 0
    val last=runCatching{JSONObject(String(balance(c).readFully()))}.getOrNull()
    val info=if(last!=null&&last.optString("owner")==entry.optString("owner")&&last.optLong("stamp")>entry.optLong("stamp"))last else entry
    if(entry.optString("role")=="trial"&&info.optLong("reset") in 1L..now)return 7
    return info.optInt("voice")
  }
  fun ai(c:Context):Boolean {
    val entry=state(c)
    return available(c,entry)>0 && VoiceSettings.read(c)!=null
  }
  fun authorize(c:Context,conn:HttpsURLConnection){
    val owner=state(c).getString("owner")
    val session=checkNotNull(c.contentResolver.call(Uri.parse("content://"+c.packageName+".voiceidentity"),"voice",owner,null))
    conn.setRequestProperty("X-Firebase-AppCheck",checkNotNull(session.getString("appCheck")))
    if(owner.isNotEmpty())conn.setRequestProperty("Authorization","Bearer "+checkNotNull(session.getString("token")))
    conn.setRequestProperty("X-Request-Id",UUID.randomUUID().toString())
    conn.instanceFollowRedirects=false
  }
  @Volatile private var pending:JSONObject?=null
  @Synchronized fun take(c:Context):String?{
    val item=pending?:return null
    pending=null
    if(item.optLong("expires")<SystemClock.elapsedRealtime() || item.optString("owner")!=state(c).optString("owner"))return null
    return item.toString()
  }
  fun open(c:Context,tool:String,extra:JSONObject=JSONObject()){
    pending=extra.put("tool",tool).put("expires",SystemClock.elapsedRealtime()+180000).put("owner",state(c).optString("owner"))
    val intent=Intent(Intent.ACTION_VIEW,Uri.parse("bubbleai:///?assistant="+Uri.encode(tool)))
      .setPackage(c.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    c.startActivity(intent)
  }
}

// Input remains in memory until reviewed. Do not forward arbitrary URIs to JS.
class ShareReviewActivity: Activity(){
  override fun onCreate(savedInstanceState:Bundle?){
    super.onCreate(savedInstanceState)
    if(intent.action!=Intent.ACTION_SEND){finish();return}
    val owner=AssistantBridge.state(this).optString("owner")
    thread {
      val value=runCatching {
        if(intent.type=="text/plain"){
          val text=intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim().orEmpty()
          require(text.length in 1..2000)
          JSONObject().put("text",text)
        }else{
          val uri=checkNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
          require(uri.scheme=="content" && uri.authority?.startsWith(packageName)!=true)
          require(checkUriPermission(uri,Binder.getCallingPid(),android.os.Process.myUid(),Intent.FLAG_GRANT_READ_URI_PERMISSION)==android.content.pm.PackageManager.PERMISSION_GRANTED)
          val bytes=checkNotNull(contentResolver.openInputStream(uri)).use { source ->
            val out=ByteArrayOutputStream()
            val buffer=ByteArray(8192)
            while(true){val n=source.read(buffer);if(n<=0)break;require(out.size()+n<=10485760);out.write(buffer,0,n)}
            out.toByteArray()
          }
          val opt=BitmapFactory.Options().apply{inJustDecodeBounds=true}
          BitmapFactory.decodeByteArray(bytes,0,bytes.size,opt)
          require(opt.outWidth>0&&opt.outHeight>0)
          while(maxOf(opt.outWidth,opt.outHeight)/opt.inSampleSize.coerceAtLeast(1)>1920)
            opt.inSampleSize=opt.inSampleSize.coerceAtLeast(1)*2
          opt.inJustDecodeBounds=false
          val bmp=checkNotNull(BitmapFactory.decodeByteArray(bytes,0,bytes.size,opt))
          val out=ByteArrayOutputStream()
          try {check(bmp.compress(Bitmap.CompressFormat.JPEG,88,out))}finally{bmp.recycle()}
          require(out.size()<=2200000)
          JSONObject().put("image",Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP))
        }
      }.getOrElse{JSONObject().put("invalid",true)}
      runOnUiThread {
        if(!isDestroyed && owner==AssistantBridge.state(this).optString("owner"))
          runCatching{AssistantBridge.open(this,"import",value)}
        finish()
      }
    }
  }
}

internal class DeviceVoice(private val context:Context): RecognitionListener {
  private var recorder:SpeechRecognizer?=null
  private var result:((String)->Unit)?=null
  fun start(language:String, receive:(String)->Unit){
    cancel()
    result=receive
    runCatching {
      check(SpeechRecognizer.isRecognitionAvailable(context))
      recorder=SpeechRecognizer.createSpeechRecognizer(context)
      recorder!!.setRecognitionListener(this)
      recorder!!.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply{
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        if(language!="mixed")putExtra(RecognizerIntent.EXTRA_LANGUAGE,language)
        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS,1)
      })
    }.onFailure{complete("")}
  }
  fun finish(){recorder?.stopListening()}
  fun cancel(){complete("")}
  private fun complete(text:String){
    val old=result;result=null
    val r=recorder;recorder=null;r?.destroy()
    old?.invoke(text)
  }
  override fun onError(error:Int)=complete("")
  override fun onResults(bundle:Bundle)=complete(bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim().orEmpty())
  override fun onReadyForSpeech(params:Bundle?){}
  override fun onBeginningOfSpeech(){}
  override fun onRmsChanged(rmsdB:Float){}
  override fun onBufferReceived(buffer:ByteArray?){}
  override fun onEndOfSpeech(){}
  override fun onPartialResults(partialResults:Bundle?){}
  override fun onEvent(eventType:Int,params:Bundle?){}
}
