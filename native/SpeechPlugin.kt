package com.yashgumaste.fitnesstracker

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/**
 * Say what you ate.
 *
 * Live (start/stop/cancel): the phone's speech recognizer listens right inside the text box. The words come in as
 * they're said ("partial" events), with the voice's loudness for the waveform ("level", ~16 a second), and "end"
 * when it's done (by itself after a pause, or on stop). It needs the microphone permission, asked the first time;
 * the phone's speech service (usually Google's) hears the sound and the app gets only the text.
 *
 * Popup (listen): the older way, Google's "Speak now" box. No microphone permission; the app uses it when the
 * permission is refused or the phone has no live recognizer.
 */
@CapacitorPlugin(name = "Speech", permissions = [Permission(alias = "mic", strings = [Manifest.permission.RECORD_AUDIO])])
class SpeechPlugin : Plugin() {
    private val main = Handler(Looper.getMainLooper())
    private var rec: SpeechRecognizer? = null
    private var session = 0          // events from an older recognizer are dropped
    private var heard = ""           // the latest words, kept in case the final answer comes back empty
    private var lastLevel = 0L

    private fun intent(prompt: String?) = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        if (!prompt.isNullOrBlank()) putExtra(RecognizerIntent.EXTRA_PROMPT, prompt)
    }

    /** ok: the phone has speech input (nearly every phone with Google's app); live: it can listen in the box */
    @PluginMethod
    fun available(call: PluginCall) {
        val live = SpeechRecognizer.isRecognitionAvailable(context)
        val r = JSObject()
        r.put("ok", live || intent(null).resolveActivity(context.packageManager) != null)
        r.put("live", live)
        call.resolve(r)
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

    /** Starts listening in the box (asks for the microphone the first time). lang: e.g. "en-IN"; none: the phone's */
    @PluginMethod
    fun start(call: PluginCall) {
        if (!SpeechRecognizer.isRecognitionAvailable(context)) { call.reject("No live speech input on this phone", "unavailable"); return }
        if (getPermissionState("mic") != PermissionState.GRANTED) { requestPermissionForAlias("mic", call, "micAnswered"); return }
        begin(call)
    }

    @PermissionCallback
    private fun micAnswered(call: PluginCall) {
        if (getPermissionState("mic") == PermissionState.GRANTED) begin(call)
        else call.reject("Microphone not allowed", "denied")
    }

    private fun begin(call: PluginCall) = main.post {
        drop()
        val id = ++session
        heard = ""
        val r = try { SpeechRecognizer.createSpeechRecognizer(context) } catch (e: Exception) { null }
        if (r == null) { call.reject("No live speech input on this phone", "unavailable"); return@post }
        r.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) { if (id == session) notifyListeners("ready", JSObject()) }
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {
                val now = System.currentTimeMillis()
                if (id != session || now - lastLevel < 60) return
                lastLevel = now
                val o = JSObject(); o.put("rms", rmsdB.toDouble()); notifyListeners("level", o)
            }
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onPartialResults(b: Bundle?) {
                val t = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim() ?: return
                if (id != session || t.isEmpty()) return
                heard = t
                val o = JSObject(); o.put("text", t); notifyListeners("partial", o)
            }
            override fun onResults(b: Bundle?) {
                if (id != session) return
                val t = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim()
                end(if (t.isNullOrEmpty()) heard else t, null)
            }
            override fun onError(error: Int) {
                if (id != session) return
                val why = when (error) {
                    SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "nothing"
                    SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT, SpeechRecognizer.ERROR_SERVER -> "network"
                    SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "busy"
                    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "denied"
                    SpeechRecognizer.ERROR_AUDIO -> "mic"
                    else -> "other"
                }
                // words already heard count, even if it then timed out
                end(heard, if (heard.isNotEmpty() && why == "nothing") null else why)
            }
            override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        val i = intent(null).apply {
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
            call.getString("lang")?.takeIf { it.isNotBlank() }?.let { putExtra(RecognizerIntent.EXTRA_LANGUAGE, it) }
            // a short pause while thinking of the next dish shouldn't end it (some recognizers ignore these)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2000L)
        }
        rec = r
        try { r.startListening(i); call.resolve() }
        catch (e: Exception) { drop(); call.reject("Couldn't start listening", "other") }
    }

    private fun end(text: String, error: String?) {
        val o = JSObject(); o.put("text", text); if (error != null) o.put("error", error)
        drop()
        notifyListeners("end", o)
    }

    private fun drop() {
        session++
        rec?.let { try { it.cancel(); it.destroy() } catch (_: Exception) {} }
        rec = null
    }

    /** Done (✓): stop listening; the words so far come back in "end" */
    @PluginMethod
    fun stop(call: PluginCall) {
        main.post {
            val r = rec
            if (r == null) { call.resolve(); return@post }
            try { r.stopListening() } catch (_: Exception) { end(heard, null) }
            call.resolve()
        }
    }

    /** ✕ or the box closed: stop and throw away what was heard */
    @PluginMethod
    fun cancel(call: PluginCall) {
        main.post {
            val was = rec != null
            drop()
            if (was) { val o = JSObject(); o.put("text", ""); o.put("cancelled", true); notifyListeners("end", o) }
            call.resolve()
        }
    }

    override fun handleOnPause() {
        super.handleOnPause()
        // the app went to the background: keep what was heard so far
        main.post { if (rec != null) end(heard, null) }
    }
}
