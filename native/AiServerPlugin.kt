package com.yashgumaste.fitnesstracker

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.appcheck.FirebaseAppCheck
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory

/**
 * The app's AI (Google Play build only). The AI server (server/ in the repo) answers only the genuine app from
 * Google Play: this gives the page an App Check token from Play Integrity to send with each request.
 * Firebase's settings come from the FIREBASE_ANDROID_CONFIG secret (google-services.json), written into
 * ServerConfig by scripts/patch-android.cjs; without it the build still works, and the app's AI says it isn't set up.
 */
@CapacitorPlugin(name = "AiServer")
class AiServerPlugin : Plugin() {
    private var app: FirebaseApp? = null

    private fun firebase(): FirebaseApp {
        app?.let { return it }
        val ctx = context.applicationContext
        val a = FirebaseApp.getApps(ctx).firstOrNull { it.name == NAME } ?: FirebaseApp.initializeApp(
            ctx,
            FirebaseOptions.Builder()
                .setApplicationId(ServerConfig.APP_ID)
                .setApiKey(ServerConfig.API_KEY)
                .setProjectId(ServerConfig.PROJECT_ID)
                .setGcmSenderId(ServerConfig.SENDER_ID)
                .build(),
            NAME
        )
        FirebaseAppCheck.getInstance(a).installAppCheckProviderFactory(PlayIntegrityAppCheckProviderFactory.getInstance())
        app = a
        return a
    }

    /** Whether this build has the app's AI, and where the server is */
    @PluginMethod
    fun info(call: PluginCall) {
        call.resolve(JSObject().put("ready", ServerConfig.READY).put("url", ServerConfig.URL))
    }

    /**
     * An App Check token for the next request. limited: a one-time token, new from Play Integrity each time (the
     * server can mark it used, so a copied token can't be sent again); otherwise the cached one (force = a fresh one).
     */
    @PluginMethod
    fun token(call: PluginCall) {
        if (!ServerConfig.READY) { call.reject("The app’s AI isn’t set up in this build", "NOT_READY"); return }
        val a = try { firebase() } catch (e: Exception) { call.reject(e.message ?: "Firebase failed to start", "FIREBASE"); return }
        val ac = FirebaseAppCheck.getInstance(a)
        (if (call.getBoolean("limited", false) == true) ac.limitedUseAppCheckToken else ac.getAppCheckToken(call.getBoolean("force", false) == true))
            .addOnSuccessListener { t -> call.resolve(JSObject().put("token", t.token).put("expires", t.expireTimeMillis)) }
            .addOnFailureListener { e -> call.reject(e.message ?: "App Check failed", "APP_CHECK") }
    }

    companion object { private const val NAME = "ai" }
}
