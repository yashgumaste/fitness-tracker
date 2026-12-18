package com.yashgumaste.fitnesstracker

import android.content.ActivityNotFoundException
import android.content.Intent
import android.speech.RecognizerIntent
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Say what you ate: the phone's own speech input (Google's "Speak now" box) turns speech into text, which goes
 * into Log food as if it was typed. The phone's speech service does the listening, so the app needs no microphone
 * permission and never hears the audio itself.
 */
@CapacitorPlugin(name = "Speech")
class SpeechPlugin : Plugin() {
    private fun intent(prompt: String?) = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        if (!prompt.isNullOrBlank()) putExtra(RecognizerIntent.EXTRA_PROMPT, prompt)
    }

    /** ok: the phone has speech input (nearly every phone with Google's app) */
    @PluginMethod
    fun available(call: PluginCall) {
        val r = JSObject(); r.put("ok", intent(null).resolveActivity(context.packageManager) != null); call.resolve(r)
    }

    /** text: what was said ("" if nothing was heard or the box was closed) */
    @PluginMethod
    fun listen(call: PluginCall) {
        try { startActivityForResult(call, intent(call.getString("prompt")), "heard") }
        catch (e: ActivityNotFoundException) { call.reject("This phone has no speech input", "none") }
    }

    @ActivityCallback
    private fun heard(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val said = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull() ?: ""
        val r = JSObject(); r.put("text", said.trim()); call.resolve(r)
    }
}
