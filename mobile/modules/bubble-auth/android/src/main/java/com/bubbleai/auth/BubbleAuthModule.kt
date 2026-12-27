package com.bubbleai.auth

import android.content.Context
import androidx.credentials.*
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.NoCredentialException
import com.bubbleai.identity.Accounts
import com.bubbleai.identity.Production
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Firebase owns session storage and refresh. Short-lived tokens are used only for Firebase requests. */
class BubbleAuthModule : Module() {
  private val accounts by lazy { Accounts() }
  private val context: Context get() = requireNotNull(appContext.reactContext).applicationContext
  private val lock = Mutex()

  override fun definition() = ModuleDefinition {
    Name("BubbleAuth")
    Function("current") { accounts.current() }
    AsyncFunction("attestation") Coroutine { -> Production.token().await() }
    AsyncFunction("diagnostics") { consent:Boolean, choice:String ->
      val prefs=context.getSharedPreferences("diagnostics",Context.MODE_PRIVATE)
      if(choice=="on"||choice=="off")prefs.edit().putBoolean("enabled",choice=="on").apply()
      val enabled=consent && prefs.getBoolean("enabled",false)
      Production.collection(context,enabled)
      enabled
    }
    AsyncFunction("recordMetric") { event:String,count:Int ->
      if(context.getSharedPreferences("diagnostics",Context.MODE_PRIVATE).getBoolean("enabled",false))
        Production.event(context,event,count)
    }
    Function("project") { accounts.project() }
    AsyncFunction("accessToken") Coroutine { uid: String -> accounts.accessToken(uid).await() }
    AsyncFunction("guest") Coroutine { -> runAuth { accounts.guest().await() } }
    AsyncFunction("google") Coroutine { -> runAuth { accounts.google(googleToken()).await() } }
    AsyncFunction("email") Coroutine { email: String, password: String, register: Boolean ->
      runAuth { accounts.email(email, password, register).await() }
    }
    AsyncFunction("verify") Coroutine { -> runAuth { accounts.verify().await() } }
    AsyncFunction("refresh") Coroutine { -> runAuth { accounts.refresh().await() } }
    AsyncFunction("reset") Coroutine { email: String -> runAuth { accounts.reset(email).await() } }
    AsyncFunction("signOut") Coroutine { ->
      runAuth {
        accounts.signOut()
        clearPicker()
      }
    }
    AsyncFunction("deleteAccount") Coroutine { ->
      runAuth {
        accounts.deleteAccount().await()
        clearPicker()
      }
    }
  }

  private suspend fun googleToken(): String {
    val activity = requireNotNull(appContext.currentActivity)
    val resource = context.resources.getIdentifier("default_web_client_id", "string", context.packageName)
    val google = GetSignInWithGoogleOption.Builder(context.getString(resource)).build()
    val request = GetCredentialRequest.Builder().addCredentialOption(google).build()
    val result = CredentialManager.create(context).getCredential(activity, request).credential
    require(result is CustomCredential && result.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL)
    return GoogleIdTokenCredential.createFrom(result.data).idToken
  }

  private suspend fun clearPicker() {
    // Clearing provider hints is best effort after Firebase has already signed out.
    try {
      CredentialManager.create(context).clearCredentialState(ClearCredentialStateRequest())
    } catch (e: CancellationException) { throw e } catch (_: Exception) { }
  }

  // Serialize session changes, including guest retries. Never expose raw exceptions to JS.
  private suspend fun runAuth(action: suspend () -> Unit): String = lock.withLock {
    try {
      action()
      "ok"
    } catch (e: CancellationException) { throw e }
      catch (_: GetCredentialCancellationException) { "cancel" }
      catch (_: NoCredentialException) { "noGoogle" }
      catch (e: Exception) { Accounts.errorCode(e) }
  }
}
