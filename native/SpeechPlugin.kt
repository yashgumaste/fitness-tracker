package com.yashgumaste.fitnesstracker

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSArray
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
 * they're said ("partial" events, after "ready" once the microphone is really on), with the voice's loudness for the waveform ("level", ~16 a second), and "end"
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

    /**
     * Starts listening in the box (asks for the microphone the first time). lang: the main language ("en-IN");
     * alt: languages it may switch to when they're spoken ("mr-IN", "hi-IN"; Android 14+ recognizers that can);
     * hints: words to expect, like foods (Android 13+; the phone's recognizer may ignore them).
     * It keeps listening through pauses: each time the recognizer finishes a sentence it starts again, and the words
     * add up, until ✓ (stop), ✕ (cancel), leaving the app, or about 8 seconds with nothing said.
     */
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

    private var said = ""            // sentences already finished in this listening
    private var stopping = false     // ✓ tapped: the next result is the last
    private var lastSpeech = 0L      // when words last came, for the long-silence stop
    private var startedAt = 0L
    private var others = JSArray()   // the recognizer's other guesses, for the AI check of the words
    private var ready = false        // the microphone is on (told once, not after each pause)

    private fun joined(t: String?) = listOf(said, t ?: "").map { it.trim() }.filter { it.isNotEmpty() }.joinToString(" ")

    private fun begin(call: PluginCall) = main.post {
        drop()
        val id = ++session
        heard = ""; said = ""; stopping = false; others = JSArray(); ready = false
        lastSpeech = System.currentTimeMillis(); startedAt = lastSpeech
        val r = try { SpeechRecognizer.createSpeechRecognizer(context) } catch (e: Exception) { null }
        if (r == null) { call.reject("No live speech input on this phone", "unavailable"); return@post }
        val lang = call.getString("lang")?.takeIf { it.isNotBlank() }
        val alt = ArrayList<String>()
        try { call.getArray("alt")?.toList<String>()?.forEach { if (it.isNotBlank()) alt.add(it) } } catch (_: Exception) {}
        val hints = ArrayList<String>()
        try { call.getArray("hints")?.toList<String>()?.forEach { if (it.isNotBlank()) hints.add(it) } } catch (_: Exception) {}
        val i = intent(null).apply {
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 4)
            if (Build.VERSION.SDK_INT >= 33 && hints.isNotEmpty()) putStringArrayListExtra(RecognizerIntent.EXTRA_BIASING_STRINGS, hints)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
            if (lang != null) putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2000L)
            if (alt.isNotEmpty()) {
                // Android 14+: switch to Marathi or Hindi when they're spoken, and back (recognizers that can; the
                // rest ignore these and stay in the main language)
                val all = ArrayList<String>().apply { if (lang != null) add(lang); addAll(alt) }
                putExtra("android.speech.extra.ENABLE_LANGUAGE_SWITCH", "balanced")
                putStringArrayListExtra("android.speech.extra.LANGUAGE_SWITCH_ALLOWED_LANGUAGES", all)
                putExtra("android.speech.extra.ENABLE_LANGUAGE_DETECTION", true)
                putStringArrayListExtra("android.speech.extra.LANGUAGE_DETECTION_ALLOWED_LANGUAGES", all)
            }
        }
        // one sentence done (or a pause with nothing in it): listen again, unless it's time to finish
        val again: () -> Unit = {
            val quiet = System.currentTimeMillis() - lastSpeech
            if (stopping || quiet > 8000 || System.currentTimeMillis() - startedAt > 180000) end(said, null)
            else {
                main.postDelayed({
                    if (id == session) try { r.cancel(); r.startListening(i) } catch (e: Exception) { end(said, null) }
                }, 60)
            }
        }
        r.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) { if (id == session && !ready) { ready = true; notifyListeners("ready", JSObject()) } }
            override fun onBeginningOfSpeech() { if (id == session) lastSpeech = System.currentTimeMillis() }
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
                heard = t; lastSpeech = System.currentTimeMillis()
                val o = JSObject(); o.put("text", joined(t)); notifyListeners("partial", o)
            }
            override fun onResults(b: Bundle?) {
                if (id != session) return
                val all = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                val t = all?.firstOrNull()?.trim()
                all?.drop(1)?.forEach { if (it.isNotBlank() && others.length() < 9) others.put(it.trim()) }
                said = joined(if (t.isNullOrEmpty()) heard else t); heard = ""
                if (said.isNotEmpty()) { val o = JSObject(); o.put("text", said); notifyListeners("partial", o) }
                again()
            }
            override fun onError(error: Int) {
                if (id != session) return
                when (error) {
                    // a pause with nothing said: keep listening (the long-silence rule ends it)
                    SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> {
                        if (heard.isNotEmpty()) { said = joined(heard); heard = "" }
                        if (stopping || said.isNotEmpty() || System.currentTimeMillis() - lastSpeech <= 8000) { again(); return }
                        end("", "nothing"); return
                    }
                    SpeechRecognizer.ERROR_CLIENT, SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> if (said.isNotEmpty() || heard.isNotEmpty()) { said = joined(heard); heard = ""; again(); return }
                }
                val why = when (error) {
                    SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT, SpeechRecognizer.ERROR_SERVER -> "network"
                    SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "busy"
                    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "denied"
                    SpeechRecognizer.ERROR_AUDIO -> "mic"
                    else -> "other"
                }
                // words already heard count
                val t = joined(heard)
                end(t, if (t.isNotEmpty()) null else why)
            }
            override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        rec = r
        try { r.startListening(i); call.resolve() }
        catch (e: Exception) { drop(); call.reject("Couldn't start listening", "other") }
    }

    private fun end(text: String, error: String?) {
        val o = JSObject(); o.put("text", text); o.put("others", others); if (error != null) o.put("error", error)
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
            stopping = true
            try { r.stopListening() } catch (_: Exception) { end(joined(heard), null) }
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
        main.post { if (rec != null) end(joined(heard), null) }
    }
}
