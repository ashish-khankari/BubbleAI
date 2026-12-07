package com.bubbleai.overlay

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings

/**
 * Helper for launching OEM-specific battery optimization & autostart screens on
 * Android manufacturers known to aggressively kill background foreground services:
 * Xiaomi (MIUI/HyperOS), Oppo (ColorOS), Vivo (FuntouchOS), Realme (Realme UI),
 * OnePlus (OxygenOS), and Samsung (One UI).
 *
 * Always falls back cleanly to standard Android battery optimization settings
 * or App Info so the button never crashes on any ROM variant.
 */
object OemBatterySettingsHelper {

  fun getManufacturer(): String = Build.MANUFACTURER.orEmpty().lowercase()

  fun isIgnoringBatteryOptimizations(context: Context): Boolean {
    val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    return pm.isIgnoringBatteryOptimizations(context.packageName)
  }

  fun openBatterySettings(context: Context, preferredBrand: String? = null) {
    val brand = (preferredBrand ?: getManufacturer()).lowercase()

    // 1. Try OEM-specific autostart / background power management screens first
    val oemIntents = buildOemIntents(brand)
    for (intent in oemIntents) {
      if (tryStartActivity(context, intent)) {
        return
      }
    }

    // 2. Fallback: standard Android "Ignore battery optimizations" dialog for this app
    val directIgnore = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
      data = Uri.parse("package:${context.packageName}")
      flags = Intent.FLAG_ACTIVITY_NEW_TASK
    }
    if (tryStartActivity(context, directIgnore)) {
      return
    }

    // 3. Fallback: general battery optimization list
    val listIntent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK
    }
    if (tryStartActivity(context, listIntent)) {
      return
    }

    // 4. Final fallback: App Info screen
    val appDetails = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
      data = Uri.parse("package:${context.packageName}")
      flags = Intent.FLAG_ACTIVITY_NEW_TASK
    }
    tryStartActivity(context, appDetails)
  }

  private fun buildOemIntents(brand: String): List<Intent> {
    val components: List<Pair<String, String>> = when {
      brand.contains("xiaomi") || brand.contains("redmi") || brand.contains("poco") -> listOf(
        "com.miui.securitycenter" to "com.miui.permcenter.autostart.AutoStartManagementActivity",
        "com.miui.powerkeeper" to "com.miui.powerkeeper.ui.HiddenAppsConfigActivity"
      )
      brand.contains("oppo") || brand.contains("realme") -> listOf(
        "com.coloros.safecenter" to "com.coloros.safecenter.permission.startup.StartupAppListActivity",
        "com.oplus.battery" to "com.oplus.powermanager.fuelgaue.PowerUsageModelActivity",
        "com.oppo.safe" to "com.oppo.safe.permission.startup.StartupAppListActivity"
      )
      brand.contains("vivo") || brand.contains("iqoo") -> listOf(
        "com.vivo.permissionmanager" to "com.vivo.permissionmanager.activity.BgStartUpManagerActivity",
        "com.iqoo.secure" to "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager"
      )
      brand.contains("oneplus") -> listOf(
        "com.oneplus.security" to "com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity",
        "com.oplus.battery" to "com.oplus.powermanager.fuelgaue.PowerUsageModelActivity"
      )
      brand.contains("samsung") -> listOf(
        "com.samsung.android.lool" to "com.samsung.android.sm.battery.ui.BatteryActivity",
        "com.samsung.android.sm" to "com.samsung.android.sm.battery.ui.BatteryActivity"
      )
      else -> emptyList()
    }

    return components.map { (pkg, cls) ->
      Intent().apply {
        component = ComponentName(pkg, cls)
        flags = Intent.FLAG_ACTIVITY_NEW_TASK
      }
    }
  }

  private fun tryStartActivity(context: Context, intent: Intent): Boolean {
    return try {
      if (intent.resolveActivity(context.packageManager) != null) {
        context.startActivity(intent)
        true
      } else {
        false
      }
    } catch (_: Exception) {
      false
    }
  }
}
