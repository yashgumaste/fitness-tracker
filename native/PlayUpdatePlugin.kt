package com.yashgumaste.fitnesstracker

import android.content.Intent
import android.net.Uri
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.install.model.UpdateAvailability

/**
 * Google Play build only: asks Play whether a newer version of the app is waiting for this phone (Play's in-app
 * updates API), and opens the app's Play Store page, where Update is one tap.
 */
@CapacitorPlugin(name = "PlayUpdate")
class PlayUpdatePlugin : Plugin() {
    @PluginMethod
    fun check(call: PluginCall) {
        try {
            AppUpdateManagerFactory.create(context).appUpdateInfo
                .addOnSuccessListener { info ->
                    val r = JSObject()
                    r.put("available", info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE)
                    r.put("versionCode", info.availableVersionCode())
                    r.put("version", UpdateCheck.nameOf(context, info.availableVersionCode()))
                    r.put("staleDays", info.clientVersionStalenessDays() ?: -1)
                    call.resolve(r)
                }
                .addOnFailureListener { e -> call.reject(e.message ?: "Couldn't ask Google Play") }
        } catch (e: Exception) { call.reject(e.message ?: "Couldn't ask Google Play") }
    }

    @PluginMethod
    fun openListing(call: PluginCall) {
        val pkg = context.packageName
        try {
            activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$pkg")).setPackage("com.android.vending"))
        } catch (e: Exception) {
            try { activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=$pkg"))) }
            catch (e2: Exception) { call.reject("Couldn't open Google Play"); return }
        }
        call.resolve()
    }
}
