package com.yashgumaste.fitnesstracker

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.GnssStatus
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.os.VibrationEffect
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.graphics.Typeface
import android.speech.tts.TextToSpeech
import android.text.SpannableString
import android.text.Spanned
import android.text.style.StyleSpan
import android.speech.tts.UtteranceProgressListener
import android.os.Vibrator
import android.os.VibratorManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/**
 * Records a walk you start and stop yourself: GPS route, distance, moving time and steps.
 * Recording runs in a foreground service (with an ongoing notification), so it keeps going
 * with the screen off or the app in the background. The app polls status() for the live screen
 * and gets the whole walk from stop().
 */
@CapacitorPlugin(
    name = "WalkTracker",
    permissions = [
        Permission(alias = "location", strings = [Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION]),
        Permission(alias = "activity", strings = [Manifest.permission.ACTIVITY_RECOGNITION])
    ]
)
class WalkTrackerPlugin : Plugin() {

    override fun load() { checkOpen(activity?.intent) }
    override fun handleOnNewIntent(intent: Intent) { super.handleOnNewIntent(intent); checkOpen(intent) }
    private fun checkOpen(i: Intent?) {
        if (i?.getBooleanExtra(WalkState.EXTRA_OPEN, false) == true) {
            val fin = i.getBooleanExtra(WalkState.EXTRA_FINISH, false)      // the notification's Finish: the app asks "Finish this walk?"
            i.removeExtra(WalkState.EXTRA_OPEN); i.removeExtra(WalkState.EXTRA_FINISH); notifyListeners("open", JSObject().put("finish", fin), true) }
    }

    @PluginMethod
    fun start(call: PluginCall) {
        if (getPermissionState("location") != PermissionState.GRANTED) { requestPermissionForAlias("location", call, "afterLocation"); return }
        afterLocation(call)
    }

    @PermissionCallback
    private fun afterLocation(call: PluginCall) {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            call.reject("Allow precise location to record the route", "NO_LOCATION"); return }
        // steps are a bonus: ask once, record the walk either way
        if (Build.VERSION.SDK_INT >= 29 && getPermissionState("activity") != PermissionState.GRANTED && !call.getBoolean("askedActivity", false)!!) {
            call.data.put("askedActivity", true); requestPermissionForAlias("activity", call, "afterActivity"); return
        }
        begin(call)
    }

    @PermissionCallback
    private fun afterActivity(call: PluginCall) { begin(call) }

    private fun begin(call: PluginCall) {
        if (WalkState.state == "idle") WalkState.reset(call.getString("kind", "walk") ?: "walk")
        val i = Intent(context, WalkService::class.java)
        ContextCompat.startForegroundService(context, i)
        call.resolve(WalkState.status(0))
    }

    /** Walk training: the plan of blocks for this walk (or null to stop the cues). */
    @PluginMethod fun train(call: PluginCall) {
        val p = call.getObject("plan"); WalkState.setTrain(if (p == null || p.length() == 0) null else p)
        call.resolve()
    }
    /** Walks on your watch, on or off (Settings → Reminders); see WatchNote. */
    @PluginMethod fun watch(call: PluginCall) {
        call.getBoolean("on")?.let { WatchNote.set(context, it) }
        call.resolve(JSObject().put("on", WatchNote.on(context)))
    }
    /** One of the training buzzes, to feel what it means. */
    @PluginMethod fun buzz(call: PluginCall) { Cues.buzz(context, call.getString("kind", "block") ?: "block"); call.resolve() }

    // ── voices for the spoken cues: the English voices the phone's text-to-speech has (Google's has many accents) ──
    private var tts: android.speech.tts.TextToSpeech? = null; private var ttsOk = false
    private fun withTts(fn: (android.speech.tts.TextToSpeech?) -> Unit) {
        val t = tts; if (t != null && ttsOk) { fn(t); return }
        tts = android.speech.tts.TextToSpeech(context) { st -> ttsOk = st == android.speech.tts.TextToSpeech.SUCCESS; fn(if (ttsOk) tts else null) }
    }
    @PluginMethod fun voices(call: PluginCall) {
        withTts { t ->
            if (t == null) { call.reject("Text-to-speech isn't available on this phone"); return@withTts }
            val arr = com.getcapacitor.JSArray()
            try {
                for (v in (t.voices ?: emptySet()).sortedBy { it.name }) {
                    if (v.locale.language != "en") continue
                    val feats = v.features ?: emptySet()
                    arr.put(JSObject().put("name", v.name).put("lang", v.locale.toLanguageTag()).put("country", v.locale.getDisplayCountry(java.util.Locale.ENGLISH))
                        .put("quality", v.quality).put("network", v.isNetworkConnectionRequired)
                        .put("installed", !feats.contains(android.speech.tts.TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)))
                }
            } catch (e: Exception) { }
            call.resolve(JSObject().put("voices", arr).put("current", t.voice?.name ?: ""))
        }
    }
    /** Say a line in a voice, to hear it before choosing it. */
    @PluginMethod fun sayTest(call: PluginCall) {
        val text = call.getString("text", "Start jogging for 2 minutes.") ?: ""; val name = call.getString("voice", "") ?: ""
        withTts { t ->
            if (t == null) { call.reject("Text-to-speech isn't available on this phone"); return@withTts }
            try { val v = t.voices?.firstOrNull { it.name == name }; if (v != null) t.voice = v else t.language = java.util.Locale("en", "IN")
                t.speak(text, android.speech.tts.TextToSpeech.QUEUE_FLUSH, null, "test") } catch (e: Exception) { }
            call.resolve()
        }
    }

    /** Ask for the Physical activity permission during a walk (steps), then start the step sensors. */
    @PluginMethod fun allowSteps(call: PluginCall) {
        if (Build.VERSION.SDK_INT < 29 || getPermissionState("activity") == PermissionState.GRANTED) { afterAllowSteps(call); return }
        requestPermissionForAlias("activity", call, "afterAllowSteps")
    }
    @PermissionCallback
    private fun afterAllowSteps(call: PluginCall) {
        val ok = Build.VERSION.SDK_INT < 29 || ContextCompat.checkSelfPermission(context, Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED
        if (ok && WalkState.state != "idle") context.startService(Intent(context, WalkService::class.java).putExtra("refresh", true).putExtra("steps", true))
        call.resolve(JSObject().put("granted", ok))
    }

    @PluginMethod fun pause(call: PluginCall) { WalkState.pause(); WalkService.refresh(context); call.resolve(WalkState.status(Int.MAX_VALUE)) }
    @PluginMethod fun resume(call: PluginCall) { WalkState.resume(); WalkService.refresh(context); call.resolve(WalkState.status(Int.MAX_VALUE)) }

    /** Live numbers plus route points from index `from` on (so polling stays small). */
    @PluginMethod fun status(call: PluginCall) { call.resolve(WalkState.status(call.getInt("from", 0) ?: 0)) }

    /** Ends the walk and returns all of it. */
    @PluginMethod
    fun stop(call: PluginCall) {
        val r = WalkState.status(0, true); r.put("end", System.currentTimeMillis())
        WatchNote.end(context)
        WalkState.state = "idle"
        MoveCheck.prefs(context).edit().putLong("movedAt", System.currentTimeMillis()).apply()   // just walked: no "you've been sitting" nudge
        context.stopService(Intent(context, WalkService::class.java))
        call.resolve(r)
    }

    @PluginMethod
    fun discard(call: PluginCall) {
        WalkState.state = "idle"; WalkState.points.clear()
        WatchNote.cancel(context)
        context.stopService(Intent(context, WalkService::class.java))
        call.resolve()
    }
}

/** The walk being recorded (one at a time), shared by the plugin and the service. */
object WalkState {
    const val EXTRA_OPEN = "lm_walk_open"
    const val EXTRA_FINISH = "lm_walk_finish"
    @Volatile var state = "idle"          // idle | recording | paused
    var kind = "walk"
    var start = 0L                        // wall clock ms
    private var movingBase = 0L           // elapsedRealtime when (re)started
    private var movingAcc = 0L            // ms recorded before the last pause
    var distanceM = 0.0
    var stepsBase = -1L; var stepsNow = -1L; var stepsPaused = 0L
    val points = ArrayList<DoubleArray>()  // [time ms, lat, lon, altitude m (NaN if none), accuracy m, barometer altitude m (NaN if none), steps so far]
    @Volatile var baro = Double.NaN        // smoothed height from the air-pressure sensor (good for climb, not for absolute height)
    var gainM = 0.0                        // climb so far, for the live screen
    private var refAlt = Double.NaN
    var lastFix = 0L; var lastAcc = 0f
    @Volatile var satsUsed = 0; @Volatile var satsSeen = 0   // while finding GPS: satellites in the fix / in view
    private var last: Location? = null
    // GPS near tall buildings sometimes throws a point across the road and back (a reflection off glass), and the first
    // fix can land far off while it settles. The newest point's leg (pendingM) is only counted as certain once the next
    // point shows it wasn't one of those, by the same rules the app uses to clean the saved route (cleanTrack), so the
    // live distance, the kilometre and finish cues and the saved walk all agree.
    private var prev: Location? = null
    private var pendingM = 0.0
    private var trimmed = false   // a point was dropped: the app's copy of the route is resent whole
    fun confirmedM() = distanceM - pendingM

    // Where steps come from: the phone's step counter, else its step detector, else our own step counting from the
    // motion sensor (accelerometer). Some phones' step sensors go quiet (no events until they're restarted, or no
    // permission): steps then sat at "—" for a whole walk. The service re-arms them, and counts from motion meanwhile.
    @Volatile var stepPerm = true; @Volatile var hasCounter = false; @Volatile var hasDetector = false
    @Volatile var lastHw = 0L                // elapsed ms of the last event from the phone's step sensors
    private var detTotal = 0L                // steps from the step detector while recording
    private var accTotal = 0L                // steps counted from motion while the step sensors were quiet
    @Volatile var accOn = false
    private var accGapStart = 0L; private var hwAtGap = 0L

    // walk training (set by the app when the walk starts): the plan and its blocks
    class Block(val from: Long, val kind: String, val label: String, val cadMin: Double, val kmhMin: Double, val strideMin: Double, val cadMax: Double, val jog: Boolean, val say: String, val word: String = "")
    // race mode: the race's distance (for "km to go"), and a log of every cue given (shown after the race, to check them)
    @Volatile var race = false
    @Volatile var goalM = 0.0
    // race mode follows you: running in a walk break (or walking in a run) moves the plan on to the step you're doing.
    // The plan is read at (moving seconds + planShift).
    @Volatile var planShift = 0L
    val cueLog = ArrayList<String>()
    @Synchronized fun logCue(kind: String, text: String) { if (cueLog.size < 400) cueLog.add(JSONArray().put(movingMs() / 1000).put(kind).put(text).toString()) }
    @Volatile var trainJson: String? = null
    @Volatile var blocks: List<Block>? = null
    @Volatile var trainVib = true
    @Volatile var trainVoice = true
    @Volatile var kmVoice = true
    @Volatile var voiceName = ""
    @Synchronized fun setTrain(p: JSONObject?) {
        if (p == null) { trainJson = null; blocks = null; return }
        val a = p.optJSONArray("blocks") ?: JSONArray(); val out = ArrayList<Block>()
        for (i in 0 until a.length()) { val b = a.optJSONObject(i) ?: continue
            out.add(Block(b.optLong("from"), b.optString("kind"), b.optString("label"), b.optDouble("cadMin", 0.0).let { if (it.isNaN()) 0.0 else it },
                b.optDouble("kmhMin", 0.0).let { if (it.isNaN()) 0.0 else it }, b.optDouble("strideMin", 0.0).let { if (it.isNaN()) 0.0 else it },
                b.optDouble("cadMax", 0.0).let { if (it.isNaN()) 0.0 else it }, b.optBoolean("jog", false), b.optString("say", ""), b.optString("word", ""))) }
        trainJson = p.toString(); blocks = out; jogSkips = 0; race = p.optBoolean("race", false); goalM = p.optDouble("goalM", 0.0).let { if (it.isNaN()) 0.0 else it }; cueLog.clear(); planShift = 0L; trainVib = p.optBoolean("vib", true); trainVoice = p.optBoolean("voice", true); kmVoice = p.optBoolean("kmVoice", true); voiceName = p.optString("voiceName", "")
    }
    // walk training: jogs skipped on this walk (the plan eases off; see JogAdapt)
    @Volatile var jogSkips = 0
    /** The plan changed while walking (a skipped jog): the new blocks, also in the plan the app reads back. */
    @Synchronized fun replaceBlocks(out: List<Block>, eased: Boolean, note: String) {
        blocks = out
        try {
            val p = JSONObject(trainJson ?: return); val a = JSONArray()
            for (b in out) a.put(JSONObject().put("from", b.from).put("kind", b.kind).put("label", b.label)
                .put("cadMin", if (b.cadMin > 0) b.cadMin else JSONObject.NULL).put("kmhMin", if (b.kmhMin > 0) b.kmhMin else JSONObject.NULL)
                .put("strideMin", if (b.strideMin > 0) b.strideMin else JSONObject.NULL).put("cadMax", if (b.cadMax > 0) b.cadMax else JSONObject.NULL)
                .put("jog", b.jog).put("say", b.say).put("word", b.word))
            p.put("blocks", a).put("jogSkips", jogSkips).put("adaptNote", note)
            if (eased) { p.put("eased", true); p.put("canJog", false) }
            trainJson = p.toString()
        } catch (e: Exception) { }
    }
    /** Speed over the last ~15 s of fixes (km/h); 0 if no fix for 6 s; null before there are two. */
    @Synchronized fun recentKmh(): Double? {
        if (points.size < 2) return null
        val L = points[points.size - 1]; if (System.currentTimeMillis() - L[0] > 6000) return 0.0
        var i = points.size - 1; while (i > 0 && L[0] - points[i - 1][0] <= 15000) i--
        val dt = (L[0] - points[i][0]) / 1000.0; if (dt < 5) return null
        var d = 0.0; val r = FloatArray(1)
        for (k in i + 1 until points.size) { Location.distanceBetween(points[k - 1][1], points[k - 1][2], points[k][1], points[k][2], r); d += r[0] }
        return d / dt * 3.6
    }

    @Synchronized fun reset(k: String) {
        kind = k; state = "recording"; start = System.currentTimeMillis()
        movingBase = SystemClock.elapsedRealtime(); movingAcc = 0
        distanceM = 0.0; stepsBase = -1; stepsNow = -1; stepsPaused = 0
        points.clear(); last = null; prev = null; pendingM = 0.0; trimmed = false; lastFix = 0; gainM = 0.0; refAlt = Double.NaN; det.clear(); cnt.clear(); cntRise = 0L; satsUsed = 0; satsSeen = 0
        trainJson = null; blocks = null; lastHw = SystemClock.elapsedRealtime(); detTotal = 0; accTotal = 0; accOn = false; accRhythm = false; accPend.clear(); accLast = 0L; beats.clear(); accS = Double.NaN; accBase = Double.NaN; accUp = false
    }

    fun onPressure(hPa: Float) {
        val a = SensorManager.getAltitude(SensorManager.PRESSURE_STANDARD_ATMOSPHERE, hPa).toDouble()
        baro = if (baro.isNaN()) a else baro * 0.85 + a * 0.15
    }
    fun movingMs(): Long = movingAcc + if (state == "recording") SystemClock.elapsedRealtime() - movingBase else 0
    @Synchronized fun pause() { if (state != "recording") return; movingAcc = movingMs(); state = "paused"; last = null }
    @Synchronized fun resume() { if (state != "paused") return; movingBase = SystemClock.elapsedRealtime(); lastHw = movingBase; state = "recording" }
    private fun hwSteps(): Long = maxOf(if (stepsBase < 0 || stepsNow < 0) 0 else maxOf(0, stepsNow - stepsBase - stepsPaused), detTotal)
    fun steps(): Long = hwSteps() + accTotal
    fun stepSrc(): String = if (accOn && accTotal > accGapStart) "motion" else if (stepsNow >= 0) "counter" else if (detTotal > 0) "detector" else if (accTotal > 0) "motion" else "none"

    /** The step sensors have gone quiet: count from motion until they're back. */
    @Synchronized fun beginMotion() { if (accOn) return; accOn = true; accGapStart = accTotal; hwAtGap = hwSteps(); accRhythm = false; accPend.clear() }
    /** They're back: if they caught up on the steps in between (a late batch), drop ours so nothing counts twice. */
    @Synchronized fun endMotion() {
        if (!accOn) return; accOn = false
        val hw = hwSteps() - hwAtGap; val acc = accTotal - accGapStart
        if (acc > 0 && hw >= acc / 2) accTotal = accGapStart
    }
    // a simple pedometer: smoothed acceleration against its slow average; a step is a rise above an adaptive
    // threshold and back; counting starts once 4 steps keep a walking rhythm (0.25–2 s apart), so a jolt isn't one
    private var accS = Double.NaN; private var accBase = Double.NaN; private var accUp = false
    private var accPeak = 0.0; private var accAmp = 2.0; private var accLast = 0L; private var accRhythm = false
    private val accPend = ArrayList<Long>()
    // every motion peak (elapsed ms, last 8 s): the live rhythm of your steps, with none of the step sensors' delay
    private val beats = ArrayDeque<Long>()
    @Synchronized fun onAccel(x: Float, y: Float, z: Float, tNs: Long) {
        if (state != "recording") return
        val m = Math.sqrt((x * x + y * y + z * z).toDouble()); val t = eventMs(tNs)
        accS = if (accS.isNaN()) m else accS + 0.25 * (m - accS)
        accBase = if (accBase.isNaN()) m else accBase + 0.02 * (m - accBase)
        val d = accS - accBase; val thr = maxOf(0.6, accAmp * 0.45)
        if (!accUp) { if (d > thr) { accUp = true; accPeak = d }; return }
        if (d > accPeak) accPeak = d
        if (d > thr * 0.3) return
        accUp = false; accAmp = accAmp * 0.8 + accPeak * 0.2
        val gap = t - accLast
        if (accLast != 0L && gap < 250) return
        accLast = t
        beats.addLast(t); while (beats.isNotEmpty() && t - beats.first() > 8000) beats.removeFirst()
        if (!accOn) return
        if (accRhythm && gap <= 2000) { accTotal++; onStepDetected(t, false); return }
        if (gap > 2000) { accPend.clear(); accRhythm = false }
        accPend.add(t)
        if (accPend.size >= 4) { accTotal += accPend.size; for (p in accPend) onStepDetected(p, false); accPend.clear(); accRhythm = true }
    }

    // live cadence: when the latest steps happened. The step detector fires once a step, straight away;
    // the step counter can arrive in batches a few seconds late, so it's only the fallback.
    // Some phones (Samsung among them) hold step-detector events back and hand them over in a batch, or stop
    // sending them while the counter keeps counting: so steps are timed by when they happened (the event's own
    // time), and when the detector goes quiet but the counter is still going up, the counter decides.
    private val det = ArrayDeque<Long>()          // elapsed ms of each detected step (last 10 s)
    private val cnt = ArrayDeque<LongArray>()     // [elapsed ms, counter value] (last 20 s)
    private var cntRise = 0L                      // when the counter last went up
    /** A sensor event's time in elapsed ms; its arrival time if the phone's sensor clock is on another base. */
    fun eventMs(tsNanos: Long): Long {
        val now = SystemClock.elapsedRealtime(); val t = tsNanos / 1_000_000
        return if (t in (now - 60_000)..(now + 1000)) minOf(t, now) else now
    }
    @Synchronized fun onStepDetected(t: Long = SystemClock.elapsedRealtime(), hw: Boolean = true) {
        if (state != "recording") return
        if (hw) { detTotal++; lastHw = SystemClock.elapsedRealtime() }
        if (det.isEmpty() || t >= det.last()) det.addLast(t)
        val now = SystemClock.elapsedRealtime()
        while (det.isNotEmpty() && now - det.first() > 10000) det.removeFirst()
    }
    private fun median(a: List<Long>): Double { val s = a.sorted(); val n = s.size; return if (n % 2 == 1) s[n / 2].toDouble() else (s[n / 2 - 1] + s[n / 2]) / 2.0 }
    /** Steps a minute from the motion peaks of the last ~3 s, if they keep a steady walking rhythm. */
    private fun beatSpm(now: Long): Double? {
        if (beats.isEmpty() || now - beats.last() > 1500) return null
        val w = beats.filter { beats.last() - it <= 3500 }; if (w.size < 5) return null
        val gaps = w.zipWithNext { a, b -> b - a }; val m = median(gaps)
        if (m < 250 || m > 1600) return null
        if (gaps.count { Math.abs(it - m) <= m * 0.25 } < gaps.size * 0.7) return null    // not a steady rhythm
        return 60000.0 / m
    }
    /** Steps a minute over the last 10–20 s from the step sensors: late, but the right size. */
    private fun sensorSpm(now: Long): Double? {
        if (cnt.size >= 2 && now - cntRise <= 12000) {
            val last = cnt.last(); val first = cnt.firstOrNull { last[0] - it[0] >= 8000 }
            if (first != null && last[1] > first[1]) return (last[1] - first[1]) * 60000.0 / (last[0] - first[0])
        }
        val w = det.filter { now - it <= 10000 }
        return if (w.size >= 8 && w.last() > w.first()) (w.size - 1) * 60000.0 / (w.last() - w.first()) else null
    }
    /** Steps a minute over the last ~15 s of steps, from the step sensors (timed by when the steps happened, so a
     *  late batch doesn't make it look slow): what "pick up the pace" is judged on, so a moment's dip isn't nagged. */
    @Synchronized fun steadySpm(): Double? {
        val now = SystemClock.elapsedRealtime()
        if (cnt.size >= 2 && now - cntRise <= 12000) {
            val last = cnt.last(); val first = cnt.firstOrNull { last[0] - it[0] <= 16000 && last[0] - it[0] >= 8000 }
            if (first != null && last[1] > first[1]) return (last[1] - first[1]) * 60000.0 / (last[0] - first[0])
        }
        if (det.isNotEmpty() && now - det.last() <= 4000) {
            val w = det.filter { det.last() - it <= 15000 }
            if (w.size >= 10 && w.last() > w.first()) return (w.size - 1) * 60000.0 / (w.last() - w.first())
        }
        return liveSpm()
    }
    /** Steps a minute right now; 0 once steps stop; null if it can't tell yet. */
    @Synchronized fun liveSpm(): Double? {
        val now = SystemClock.elapsedRealtime()
        // 0. the motion sensor's rhythm: no delay. The step sensors (which arrive late on some phones) only
        //    check it's counting steps, not arm swings (a phone held in a swinging hand peaks once every 2 steps)
        beatSpm(now)?.let { b ->
            val ref = sensorSpm(now)
            if (ref == null) { if (accOn) return b }
            else { val v = if (ref / b in 1.6..2.4) b * 2 else b
                // close to the step sensors' count: the quick reading. Further off, it's missing steps (or counting
                // arm swings), so the step sensors' own count, which is the right size, is shown instead
                if (Math.abs(v / ref - 1) <= 0.1) return v; return ref }
        }
        // 1. step detector, while it's keeping up: the typical gap between the last few steps (one missed step doesn't halve it)
        if (det.isNotEmpty() && now - det.last() <= 2500) {
            val w = det.filter { det.last() - it <= 3000 }
            if (w.size >= 4 && w.last() > w.first()) {
                val m = median(w.zipWithNext { a, b -> b - a })
                return if (m >= 250) 60000.0 / m else (w.size - 1) * 60000.0 / (w.last() - w.first())
            }
        }
        // 2. step counter, while it's still going up (it may come in batches every few seconds)
        if (cnt.size >= 2 && now - cntRise <= 12000) {
            val last = cnt.last(); val first = cnt.firstOrNull { last[0] - it[0] <= 12000 && last[0] - it[0] >= 3000 }
            if (first != null && last[1] > first[1]) return (last[1] - first[1]) * 60000.0 / (last[0] - first[0])
            return null
        }
        // 3. neither has new steps: standing still (once we've seen steps at all)
        return if (det.isNotEmpty() || cntRise > 0) 0.0 else null
    }

    @Synchronized fun onSteps(v: Long, tEv: Long = SystemClock.elapsedRealtime()) {
        val now = SystemClock.elapsedRealtime()
        if (state == "recording" && v != stepsNow) lastHw = now
        if (state == "recording") {
            // timed by when the steps happened (the event's own time): a batch handed over late isn't a burst of speed
            val t = if (cnt.isNotEmpty()) maxOf(tEv, cnt.last()[0]) else tEv
            if (cnt.isNotEmpty() && v > cnt.last()[1]) cntRise = now
            cnt.addLast(longArrayOf(t, v)); while (cnt.isNotEmpty() && t - cnt.first()[0] > 30000) cnt.removeFirst()
        }
        if (stepsBase < 0) stepsBase = v
        if (state == "paused" && stepsNow >= 0) stepsPaused += maxOf(0, v - stepsNow)
        stepsNow = v
    }

    @Synchronized fun onLocation(l: Location) {
        lastFix = System.currentTimeMillis(); lastAcc = l.accuracy
        if (state != "recording") return
        if (!l.hasAccuracy() || l.accuracy > 25f) return          // too rough to draw (Wi-Fi positions indoors are 20-50 m)
        val p = last
        if (p != null) {
            val d = p.distanceTo(l)
            if (d < maxOf(3f, l.accuracy * 0.5f)) return          // standing still: GPS jitter
            if (d / maxOf(1f, (l.time - p.time) / 1000f) > 12f) return   // > 43 km/h: a jump, not walking
            val a = prev
            if (a != null && pendingM > 30 && d > 30 && a.distanceTo(l) < 0.35 * (pendingM + d)) {
                // the last point stuck out and back: drop it and go straight on from the one before
                distanceM -= pendingM; if (points.isNotEmpty()) { points.removeAt(points.size - 1); trimmed = true }
                val ad = a.distanceTo(l).toDouble(); distanceM += ad; pendingM = ad   // prev stays: the new leg is from it
            } else {
                // the first point far from the rest (the fix still settling): drop it
                if (a != null && points.size == 2 && pendingM > 40 && d < 0.3 * pendingM) { distanceM -= pendingM; points.removeAt(0); trimmed = true }
                distanceM += d; pendingM = d.toDouble(); prev = p
            }
        }
        last = l
        // height above sea level where Android can give it (14+), otherwise GPS height
        // skip a height the GPS itself says is rough (just after it starts it can be 100 m out)
        val roughHeight = Build.VERSION.SDK_INT >= 26 && l.hasVerticalAccuracy() && l.verticalAccuracyMeters > 25f
        val alt = if (roughHeight) Double.NaN
            else if (Build.VERSION.SDK_INT >= 34 && l.hasMslAltitude()) l.mslAltitudeMeters
            else if (l.hasAltitude()) l.altitude else Double.NaN
        val b = baro
        points.add(doubleArrayOf(l.time.toDouble(), l.latitude, l.longitude, alt, l.accuracy.toDouble(), b, steps().toDouble()))
        // live climb: barometer if there is one (steady), else GPS height with a bigger dead band (it wobbles)
        val h = if (!b.isNaN()) b else alt
        if (!h.isNaN()) {
            if (refAlt.isNaN()) refAlt = h
            val dz = h - refAlt
            if (Math.abs(dz) >= (if (!b.isNaN()) 2.0 else 6.0)) { if (dz > 0) gainM += dz; refAlt = h }
        }
    }

    @Synchronized fun status(from: Int, final: Boolean = false): JSObject {
        val o = JSObject()
        o.put("state", state); o.put("kind", kind); o.put("start", start)
        o.put("movingMs", movingMs()); o.put("distanceM", if (final) distanceM else confirmedM()); o.put("steps", steps())
        o.put("gps", if (lastFix == 0L) "searching" else if (System.currentTimeMillis() - lastFix > 15000) "lost" else "ok")
        o.put("accuracy", lastAcc.toDouble())
        o.put("count", points.size); o.put("gainM", gainM)
        o.put("alt", if (points.isEmpty() || points[points.size - 1][3].isNaN()) JSONObject.NULL else points[points.size - 1][3])
        o.put("baro", !baro.isNaN())
        o.put("spm", liveSpm() ?: JSONObject.NULL)
        o.put("sspm", steadySpm() ?: JSONObject.NULL)   // steadier, for the on-screen "pick up the pace"
        o.put("stepSrc", stepSrc())
        o.put("train", trainJson?.let { try { JSObject(it) } catch (e: Exception) { null } } ?: JSONObject.NULL)
        o.put("planShift", planShift)
        if (race) { val cl = JSArray(); for (x in cueLog) try { cl.put(JSONArray(x)) } catch (e: Exception) { }; o.put("cues", cl) }
        o.put("stepIssue", if (!stepPerm) "permission" else if (!hasCounter && !hasDetector) "nosensor" else JSONObject.NULL)
        o.put("sats", JSArray().put(satsUsed).put(satsSeen))
        val a = JSArray(); val f0 = if (trimmed || from > points.size) 0 else maxOf(0, from); trimmed = false
        for (i in f0 until points.size) {
            val p = points[i]; val q = JSONArray()
            q.put(p[0].toLong()); q.put(p[1]); q.put(p[2]); q.put(if (p[3].isNaN()) JSONObject.NULL else p[3]); q.put(p[4])
            q.put(if (p.size < 6 || p[5].isNaN()) JSONObject.NULL else p[5])
            q.put(if (p.size < 7) JSONObject.NULL else p[6].toLong())     // steps so far (for cadence and jogs)
            a.put(q)
        }
        o.put("points", a); o.put("from", f0)
        return o
    }

    fun line(): String {
        val km = String.format(Locale.US, "%.2f km", confirmedM() / 1000)
        val s = movingMs() / 1000; val t = if (s >= 3600) String.format(Locale.US, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60) else String.format(Locale.US, "%d:%02d", s / 60, s % 60)
        val st = steps(); val up = if (kind == "hike" && gainM >= 1) " · ↑ ${gainM.toInt()} m" else ""
        return "$km · $t$up" + (if (st > 0) " · $st steps" else "") + (if (state == "paused") " · paused" else "")
    }
}

class WalkService : Service(), LocationListener, SensorEventListener {
    private val fused = object : LocationCallback() {
        override fun onLocationResult(r: LocationResult) { for (l in r.locations) WalkState.onLocation(l) }
    }
    // how many satellites the phone sees and uses, so "Finding GPS…" can show progress
    private val gnss: Any? = if (Build.VERSION.SDK_INT >= 24) object : GnssStatus.Callback() {
        override fun onSatelliteStatusChanged(st: GnssStatus) {
            var used = 0; for (i in 0 until st.satelliteCount) if (st.usedInFix(i)) used++
            WalkState.satsUsed = used; WalkState.satsSeen = st.satelliteCount
        }
    } else null
    private val handler = Handler(Looper.getMainLooper())
    // every 5 s; every 1 s with training or race cues, so a change is cued on time. With cues on, a partial wake lock keeps
    // this running with the screen off (otherwise the phone can doze between GPS fixes and the cues come late or not at all)
    private var wake: android.os.PowerManager.WakeLock? = null
    private val tick = object : Runnable { override fun run() {
        update()
        val cues = WalkState.blocks != null && WalkState.state != "idle"
        try { if (cues && wake == null) wake = (getSystemService(Context.POWER_SERVICE) as android.os.PowerManager)
                .newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "lm:walkcues").apply { setReferenceCounted(false); acquire(6 * 3600_000L) }
              else if (!cues && wake != null) { wake?.release(); wake = null } } catch (e: Exception) { }
        handler.postDelayed(this, if (cues) 1000 else 5000) } }

    companion object {
        const val NOTE_ID = 7400
        private const val CHANNEL = "walk"
        private const val EXTRA_DO = "do"      // a notification button: pause | resume | skip
        private const val EXTRA_PART = "part"  // skip: the part of the plan it was shown for
        fun refresh(c: Context) { c.startService(Intent(c, WalkService::class.java).putExtra("refresh", true)) }
    }

    override fun onBind(i: Intent?): IBinder? = null

    override fun onStartCommand(i: Intent?, flags: Int, startId: Int): Int {
        if (WalkState.state == "idle") { stopSelf(); return START_NOT_STICKY }
        val button = i?.getStringExtra(EXTRA_DO)
        if (button != null) { try { onButton(button, i.getIntExtra(EXTRA_PART, -1)) } catch (e: Exception) { }; update(); return START_STICKY }
        val type = if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0
        ServiceCompat.startForeground(this, NOTE_ID, note(), type)
        if (i?.getBooleanExtra("refresh", false) != true) {
            val lm = getSystemService(Context.LOCATION_SERVICE) as LocationManager
            try {
                // Google's fused location (like Google Maps): GPS plus Wi-Fi, cell towers and the motion sensors, and it
                // keeps the satellite data warm, so it finds you far sooner than the GPS chip alone. Without Google Play
                // services, the GPS chip on its own.
                if (GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(this) == ConnectionResult.SUCCESS) {
                    val req = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 2000L).setMinUpdateIntervalMillis(1000L)
                        .setWaitForAccurateLocation(false).build()
                    LocationServices.getFusedLocationProviderClient(this).requestLocationUpdates(req, fused, Looper.getMainLooper())
                } else lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 2000L, 0f, this, Looper.getMainLooper())
                if (Build.VERSION.SDK_INT >= 24 && gnss != null) lm.registerGnssStatusCallback(gnss as GnssStatus.Callback, handler)
            } catch (e: SecurityException) { } catch (e: IllegalArgumentException) { }
            val sm = getSystemService(Context.SENSOR_SERVICE) as SensorManager
            armSteps(sm)
            // the motion sensor runs for the whole walk: live steps-a-minute without the step sensors' delay,
            // and steps counted from motion if the step sensors go quiet
            sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)?.let { sm.registerListener(this, it, SensorManager.SENSOR_DELAY_GAME) }
            // air pressure gives a much steadier height than GPS, for climb on hikes (most phones have the sensor)
            sm.getDefaultSensor(Sensor.TYPE_PRESSURE)?.let { sm.registerListener(this, it, 1_000_000) }
            handler.removeCallbacks(tick); handler.post(tick)
        } else { if (i.getBooleanExtra("steps", false)) armSteps(getSystemService(Context.SENSOR_SERVICE) as SensorManager); update() }
        return START_STICKY
    }

    private fun note(): android.app.Notification {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Walk recording", NotificationManager.IMPORTANCE_LOW)
                .apply { description = "Shown while a walk is being recorded" })
        // Google Maps' navigation look: the whole card in one colour (what you're doing now), in bold what that is, what's
        // next, a progress bar and buttons. The same on every Android version from 8. A coloured card can't be an
        // Android 16 "Live Update" (no status bar chip); Yash chose the colour.
        val paused = WalkState.state == "paused"; val moving = WalkState.movingMs() / 1000
        val sec = moving + WalkState.planShift; val bl = WalkState.blocks
        val card = WalkCard.make(WalkState.kind, paused, bl, sec, moving, WalkState.confirmedM(), WalkState.steps(), WalkState.gainM,
            WalkState.lastFix != 0L, WalkState.race, WalkState.goalM, System.currentTimeMillis())
        val title = SpannableString(card.bold + card.rest).apply { setSpan(StyleSpan(Typeface.BOLD), 0, card.bold.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE) }
        val b = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(Water.smallIcon(this)).setColor(WalkCard.COLORS[card.look] ?: 0xFF0B6146.toInt()).setColorized(true)
            .setLargeIcon(cardIcon(card.look))
            .setSubText(card.sub).setContentTitle(title).setContentText(card.text)
            .setProgress(1000, card.progress, false)
            .setOngoing(true).setOnlyAlertOnce(true).setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_WORKOUT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)           // readable on the lock screen
            .setContentIntent(openApp(false))
            .addAction(0, if (paused) "Resume" else "Pause", button(if (paused) "resume" else "pause", 1))
        if (card.skip != null && bl != null) b.addAction(0, card.skip, button("skip", 2, WalkCard.at(bl, sec)))
        return b.addAction(0, "Finish", openApp(true)).build()
    }
    private var iconLook = ""; private var icon: android.graphics.Bitmap? = null   // redrawn only when it changes: the card updates every second
    private fun cardIcon(look: String): android.graphics.Bitmap? {
        if (look != iconLook || icon == null) { icon = Water.largeIcon(this, WalkCard.ICONS[look] ?: "ic_card_walk"); iconLook = look }
        return icon
    }
    private fun openApp(finish: Boolean): PendingIntent? {
        val open = packageManager.getLaunchIntentForPackage(packageName)?.apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(WalkState.EXTRA_OPEN, true); if (finish) putExtra(WalkState.EXTRA_FINISH, true) } ?: return null
        return PendingIntent.getActivity(this, if (finish) NOTE_ID + 50 else NOTE_ID, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
    private fun button(what: String, code: Int, part: Int = -1): PendingIntent = PendingIntent.getService(this, NOTE_ID + 50 + code,
        Intent(this, WalkService::class.java).setAction("lm.walk.$what").putExtra(EXTRA_DO, what).putExtra(EXTRA_PART, part), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    private var lastButton = 0L
    /** Pause, Resume or Skip on the notification. A quick second tap is ignored: Resume sits where Pause was. */
    private fun onButton(what: String, part: Int) {
        val now = SystemClock.elapsedRealtime(); if (now - lastButton < 800) return; lastButton = now
        when (what) {
            "pause" -> WalkState.pause()
            "resume" -> WalkState.resume()
            "skip" -> {
                val bl = WalkState.blocks ?: return; if (WalkState.race || WalkState.state != "recording") return
                val (i, sec) = trainBlock() ?: return; if (i != part) return      // the plan has already moved on
                val (nb, to) = WalkCard.skip(bl, sec) ?: return
                if (bl[i].jog) WalkState.jogSkips++                               // a jog cut short isn't a jog done
                WalkState.replaceBlocks(nb, false, "You skipped ahead to $to.")   // update() then cues the new part
            }
        }
    }

    /** (Re)start the phone's step sensors. Re-registering wakes up ones that have gone quiet on some phones. */
    private fun armSteps(sm: SensorManager) {
        WalkState.stepPerm = Build.VERSION.SDK_INT < 29 || ContextCompat.checkSelfPermission(this, Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED
        val c = sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER); val d = sm.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR)
        WalkState.hasCounter = c != null; WalkState.hasDetector = d != null
        if (!WalkState.stepPerm) return
        c?.let { sm.unregisterListener(this, it); sm.registerListener(this, it, SensorManager.SENSOR_DELAY_NORMAL) }
        // one event a step, with no delay: lets the screen show "Jogging" within a few seconds
        d?.let { sm.unregisterListener(this, it); sm.registerListener(this, it, SensorManager.SENSOR_DELAY_FASTEST) }
    }
    private var lastRearm = 0L
    /** No step events for 20 s while recording: re-arm the step sensors (once a minute at most) and count from
     *  motion meanwhile; once they deliver again, stop counting from motion. */
    private fun stepWatch() {
        if (WalkState.state != "recording") return
        val sm = getSystemService(Context.SENSOR_SERVICE) as SensorManager
        val now = SystemClock.elapsedRealtime(); val quiet = now - WalkState.lastHw
        if (quiet > 20_000) {
            if (!WalkState.accOn && sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) != null) WalkState.beginMotion()
            if (now - lastRearm > 60_000) { lastRearm = now; armSteps(sm) }
        } else if (quiet < 6000 && WalkState.accOn) WalkState.endMotion()
    }

    // walk training: a buzz when a block starts, and when you're off its target for 15 s (once a minute at most)
    private var runTicks = 0; private var walkTicks = 0
    /** Move the plan on so block nb starts now; the block change is cued with this line instead of the planned one */
    private fun adapt(nb: WalkState.Block, sec: Long, kind: String, line: String) {
        WalkState.planShift += nb.from - sec
        val (i, _) = trainBlock() ?: return; trainIdx = i; soonIdx = -1; offTicks = 0
        if (WalkState.trainVib) Cues.buzz(this, kind); say(line); WalkState.logCue("adapt", line)
    }
    private fun sayDur(s: Long): String { val m = s / 60; val x = s % 60
        return listOfNotNull(if (m > 0) "$m minute" + (if (m != 1L) "s" else "") else null, if (x > 0) "$x seconds" else null).joinToString(" ").ifEmpty { "a minute" } }
    private var onTicks = 0; private var lastGood = 0L; private var blockAt = 0L
    private var trainIdx = -1; private var offTicks = 0; private var lastCue = 0L; private var lastKind = ""; private var soonIdx = -1; private var lastTired = 0L
    private fun trainBlock(): Pair<Int, Long>? {
        val bl = WalkState.blocks ?: return null; if (bl.isEmpty()) return null
        val sec = WalkState.movingMs() / 1000 + WalkState.planShift; var i = 0
        for (k in bl.indices) if (bl[k].from <= sec) i = k
        return Pair(i, sec)
    }
    private fun trainWatch() {
        val bl = WalkState.blocks ?: run { trainIdx = -1; return }
        if (WalkState.state != "recording") return
        val (i, sec) = trainBlock() ?: return
        val b = bl[i]; val now = SystemClock.elapsedRealtime()
        if (i != trainIdx) {
            val prevJog = trainIdx >= 0 && trainIdx < bl.size && bl[trainIdx].jog
            val first = trainIdx < 0; trainIdx = i; offTicks = 0; onTicks = 0; blockAt = now; jogOn = 0; notJog = 0
            if (!first || sec > 5) cue(if (b.kind == "drink") "drink" else if (b.jog) "jog" else if (prevJog) "walk" else if (b.kind == "push" || b.kind == "race") "faster" else if (b.kind == "cool" || b.kind == "easy") "easy" else "block")
            say(b.say); if (WalkState.race) WalkState.logCue("say", b.say)
            return
        }
        val into = sec - b.from; val spm = WalkState.liveSpm(); val kmh = WalkState.recentKmh()
        if (WalkState.race) {
            // 3 quick buzzes 10 s before you switch between running and walking, or reach a drink
            val nx = if (i + 1 < bl.size) bl[i + 1] else null
            if (nx != null && soonIdx != i && nx.from - sec in 1L..10L && (nx.jog != b.jog || nx.kind == "drink")) { soonIdx = i; if (WalkState.trainVib) Cues.buzz(this, "soon"); WalkState.logCue("soon", "") }
            // follow what you're actually doing: running for 20 s in a walk break → the next run starts now;
            // walking (not just a slow jog) for 25 s in a run → the next walk break starts now. The plan moves on, never back.
            val nextOf = { want: Boolean -> (i + 1 until bl.size).firstOrNull { bl[it].jog == want && bl[it].kind != "steady" } }
            if (!b.jog && b.kind != "steady" && into >= 15 && spm != null && spm >= 140) {
                if (++runTicks >= 20) { runTicks = 0; nextOf(true)?.let { k -> adapt(bl[k], sec, "jog", "You're running. Run for ${sayDur(bl.getOrNull(k + 1)?.let { it.from - bl[k].from } ?: 0L)}.") } }
            } else runTicks = 0
            if (b.jog && into >= 30 && spm != null && spm < 110) {
                if (++walkTicks >= 25) { walkTicks = 0; nextOf(false)?.let { k -> adapt(bl[k], sec, "walk", "You're walking. Walk for ${sayDur(bl.getOrNull(k + 1)?.let { it.from - bl[k].from } ?: 0L)}, then run again.") } }
            } else walkTicks = 0
            // running but slowing (a slow jog, not a walk) for 20 s: suggest a walk, at most every 5 minutes (no nagging)
            if (b.jog && into >= 45 && spm != null && spm in 110.0..125.0) { if (++offTicks >= 20 && now - lastTired > 300_000) { lastTired = now; offTicks = 0; cue("tired", b) } }
            else offTicks = 0
            return
        }
        // a jog that isn't happening: cued at its start, and still walking (not standing, not jogging at all in it) for
        // 40 s, or 60% of a short jog → the plan eases off to what you can do today (JogAdapt)
        if (b.jog) {
            if (spm != null && spm >= 135) { jogOn++; notJog = 0 } else if (spm != null && spm >= 40 && spm < 130) notJog++
            val dur = (if (i + 1 < bl.size) bl[i + 1].from else b.from + 120) - b.from
            if (jogOn < 10 && notJog >= minOf(40L, maxOf(20L, dur * 6 / 10))) { skipJog(i, sec); return }
        }
        val sspm = WalkState.steadySpm() ?: spm
        val stride = if (spm != null && spm >= 40 && kmh != null && kmh > 0.5) kmh / 3.6 * 60 / spm else null
        val c: String? = when {
            b.jog -> if (into >= 15 && (spm == null || spm < 135)) "jog" else null
            i > 0 && bl[i - 1].jog && into in 15L..45L && spm != null && spm >= 140 -> "walk"
            b.cadMax > 0 && spm != null && spm > b.cadMax + 4 -> "easy"
            into < 20 -> null
            b.cadMin > 0 && sspm != null && spm != null && sspm < b.cadMin - 3 && spm < b.cadMin -> "faster"
            b.strideMin > 0 && stride != null && stride < b.strideMin * 0.97 -> "longer"
            // steps quick enough but speed low: the steps are short, so it's "longer steps", not "faster"
            b.kmhMin > 0 && kmh != null && kmh > 0.5 && kmh < b.kmhMin * 0.97 -> if (b.cadMin > 0 && sspm != null && sspm >= b.cadMin - 3) "longer" else "faster"
            else -> null
        }
        // on target: a word of praise once you're back on it after a nudge (10 s), and every 4 minutes you keep it
        val aimed = !b.jog && (b.cadMin > 0 || b.kmhMin > 0 || b.strideMin > 0) && b.kind != "cool" && b.kind != "warm"
        if (c == null && aimed && into >= 20 && sspm != null && sspm >= 40) {
            onTicks++
            val back = lastKind in setOf("faster", "longer") && onTicks >= 10 && lastGood < lastCue
            if (back || (onTicks >= 60 && now - maxOf(lastGood, lastCue, blockAt) >= 240_000)) {
                lastGood = now; onTicks = 0; if (WalkState.trainVib) Cues.buzz(this, "good")
                val n = Math.round(sspm).toInt()
                sayWatch(if (back) "That's it. Good pace${if (b.cadMin > 0) ", $n steps a minute" else ""}. Keep it there."
                    else "Good pace${if (b.cadMin > 0) ", $n steps a minute" else ""}. Keep it up.")
            }
        } else if (c != null) onTicks = 0
        if (c == null) { offTicks = 0; return }
        if (++offTicks >= 15 && now - lastCue > 60_000) { cue(c, b); offTicks = 0 }   // off target for 15 s (1 tick a second)
    }
    private var jogOn = 0; private var notJog = 0
    /** The jog that isn't happening: the plan eases off (JogAdapt), and the voice says what changed */
    private fun skipJog(i: Int, sec: Long) {
        val bl = WalkState.blocks ?: return
        WalkState.jogSkips++
        val r = JogAdapt.skip(bl, i, sec, WalkState.jogSkips) ?: return
        WalkState.replaceBlocks(r.blocks, r.eased, r.line)
        trainIdx = i; jogOn = 0; notJog = 0; offTicks = 0; onTicks = 0; blockAt = SystemClock.elapsedRealtime()
        lastCue = blockAt; lastKind = "walk"
        if (WalkState.trainVib) Cues.buzz(this, "walk")
        say(r.line)
    }
    private fun cue(kind: String, b: WalkState.Block? = null) {
        lastCue = SystemClock.elapsedRealtime(); lastKind = kind; if (WalkState.trainVib) Cues.buzz(this, kind)
        if (WalkState.race) WalkState.logCue(kind, "")
        if (b == null) return
        sayWatch(when (kind) {
            "tired" -> "You're slowing. Walk a minute, then run easy."
            "faster" -> if (b.cadMin > 0) "Pick up the pace. ${b.cadMin.toInt()} steps a minute." else "A bit faster. ${fmt1(b.kmhMin)} kilometres an hour."
            "longer" -> if (b.kmhMin > 0) "Good rhythm. Now longer steps, for ${fmt1(b.kmhMin)} kilometres an hour." else "Longer steps. Push off from your back foot."
            "jog" -> "Jog now. Light, quick steps."
            "walk" -> "Walk now. Back to fast walking."
            "easy" -> "Ease off. Keep it easy today."
            else -> "" })
    }
    private fun fmt1(v: Double) = if (v % 1.0 == 0.0) v.toInt().toString() else String.format(Locale.US, "%.1f", v)

    // ── the spoken cues: Android's text-to-speech, lowering any music for a moment ──
    private var tts: TextToSpeech? = null; private var ttsReady = false; private var focus: AudioFocusRequest? = null
    private val speechAttrs = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
    private fun ensureTts() {
        if (tts != null || !WalkState.trainVoice) return
        tts = TextToSpeech(this) { st ->
            if (st == TextToSpeech.SUCCESS) { val t = tts ?: return@TextToSpeech
                val loc = listOf(Locale("en", "IN"), Locale.UK, Locale.US).firstOrNull { t.isLanguageAvailable(it) >= TextToSpeech.LANG_AVAILABLE }
                if (loc != null) t.language = loc
                // the voice chosen in Settings → Walk training (an accent), if the phone has it
                if (WalkState.voiceName.isNotEmpty()) try { t.voices?.firstOrNull { it.name == WalkState.voiceName && !it.isNetworkConnectionRequired }?.let { t.voice = it } } catch (e: Exception) { }
                t.setAudioAttributes(speechAttrs); t.setSpeechRate(1.02f)
                t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(id: String?) {}
                    override fun onDone(id: String?) { unduck() }
                    @Deprecated("Deprecated in Java") override fun onError(id: String?) { unduck() } })
                ttsReady = true }
        }
    }
    @Suppress("DEPRECATION")
    private fun duck() {
        val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        if (Build.VERSION.SDK_INT >= 26) { val f = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(speechAttrs).build(); focus = f; am.requestAudioFocus(f) }
        else am.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
    }
    @Suppress("DEPRECATION")
    private fun unduck() {
        val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        if (tts?.isSpeaking == true) return
        if (Build.VERSION.SDK_INT >= 26) focus?.let { am.abandonAudioFocusRequest(it) } else am.abandonAudioFocus(null)
    }
    /** A coaching cue: spoken, and shown on the watch with a buzz. */
    private fun sayWatch(text: String) { say(text); try { WatchNote.cue(this, text) } catch (e: Exception) { } }
    private fun say(text: String) {
        if (text.isBlank() || !WalkState.trainVoice) return
        ensureTts(); val t = tts ?: return
        if (!ttsReady) { handler.postDelayed({ if (ttsReady) say(text) }, 1500); return }
        duck(); t.speak(text, TextToSpeech.QUEUE_ADD, null, "lm" + SystemClock.elapsedRealtime())
    }
    // every kilometre: the time so far and the last kilometre's time
    private var lastKm = 0; private var lastKmMs = 0L
    private fun kmWatch() {
        if (WalkState.blocks == null || !WalkState.kmVoice || !WalkState.trainVoice || WalkState.state != "recording") return
        val k = (WalkState.confirmedM() / 1000).toInt(); val ms = WalkState.movingMs()
        if (k <= lastKm) { if (k < lastKm) { lastKm = k; lastKmMs = ms }; return }
        val split = ms - lastKmMs; lastKm = k; lastKmMs = ms
        fun words(t: Long): String { val s = t / 1000; val h = s / 3600; val m = (s % 3600) / 60; val x = s % 60
            return listOfNotNull(if (h > 0) "$h hour" + (if (h > 1) "s" else "") else null, if (m > 0) "$m minute" + (if (m != 1L) "s" else "") else null,
                if (x > 0 && h == 0L) "$x second" + (if (x != 1L) "s" else "") else null).joinToString(" ") }
        val g = WalkState.goalM
        if (WalkState.race && g > 0) {
            val left = (g - WalkState.confirmedM()) / 1000
            val line = "Kilometre $k. ${words(ms)}." + when {
                left <= 0.05 -> ""
                left < 1 -> " Less than a kilometre to go. Give it what's left."
                else -> " " + (if (left >= 10) left.toInt().toString() else String.format(Locale.US, "%.1f", left)) + " kilometres to go." }
            say(line); WalkState.logCue("km", line)
            return
        }
        say("Kilometre $k. ${words(ms)}." + (if (k > 1) " Last kilometre ${words(split)}." else ""))
    }
    // race: once, at the full distance
    private var finished = false
    private fun finishWatch() {
        val g = WalkState.goalM; if (!WalkState.race || g <= 0 || WalkState.state != "recording") return
        if (!finished && WalkState.confirmedM() >= g) { finished = true; if (WalkState.trainVib) Cues.buzz(this, "jog"); val l = "That's the full distance. Well done!"; say(l); WalkState.logCue("finish", l) }
    }
    private fun trainTitle(): String? {
        val bl = WalkState.blocks ?: return null; val (i, sec) = trainBlock() ?: return null
        val nx = if (i + 1 < bl.size) bl[i + 1].from - sec else -1L
        val togo = if (WalkState.race && WalkState.goalM > 0) " · " + String.format(Locale.US, "%.1f", Math.max(0.0, (WalkState.goalM - WalkState.confirmedM()) / 1000)) + " km to go" else ""
        if (WalkState.race && bl[i].word.isNotEmpty()) return bl[i].word + (if (nx > 0) " · " + String.format(Locale.US, "%d:%02d", nx / 60, nx % 60) + " left" else "") + togo
        if (nx <= 0 || bl[i].kind == "done") return bl[i].label   // the plan's end: no countdown, just "stop now"
        val m = nx / 60; val sc = nx % 60
        val left = (if (m > 0) "$m min" + (if (m > 1) "s" else "") else "") + (if (sc > 0) (if (m > 0) " " else "") + "$sc sec" + (if (sc > 1) "s" else "") else "")
        return bl[i].label + " · " + left + " left"
    }

    private fun update() {
        if (WalkState.state == "idle") { stopSelf(); return }
        try { stepWatch() } catch (e: Exception) { }
        try { trainWatch() } catch (e: Exception) { }
        try { kmWatch() } catch (e: Exception) { }
        try { finishWatch() } catch (e: Exception) { }
        try { (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(NOTE_ID, note()) } catch (e: Exception) { }
        try { WatchNote.tick(this, watchTitle()) } catch (e: Exception) { }
    }
    private fun watchTitle(): String { val w = if (WalkState.kind == "hike") "Hike" else "Walk"
        return if (WalkState.state == "paused") "$w paused" else (trainTitle() ?: w) }

    override fun onLocationChanged(l: Location) { WalkState.onLocation(l) }
    @Deprecated("Deprecated in Java") override fun onStatusChanged(p: String?, s: Int, e: android.os.Bundle?) {}
    override fun onProviderEnabled(p: String) {}
    override fun onProviderDisabled(p: String) {}
    override fun onSensorChanged(e: SensorEvent) {
        when (e.sensor.type) {
            Sensor.TYPE_PRESSURE -> WalkState.onPressure(e.values[0])
            Sensor.TYPE_STEP_DETECTOR -> WalkState.onStepDetected(WalkState.eventMs(e.timestamp))
            Sensor.TYPE_ACCELEROMETER -> WalkState.onAccel(e.values[0], e.values[1], e.values[2], e.timestamp)
            Sensor.TYPE_STEP_COUNTER -> WalkState.onSteps(e.values[0].toLong(), WalkState.eventMs(e.timestamp))
            else -> {}
        }
    }
    override fun onAccuracyChanged(s: Sensor?, a: Int) {}

    override fun onDestroy() {
        try { WatchNote.leftOver(this) } catch (e: Exception) { }
        try { wake?.release(); wake = null } catch (e: Exception) { }
        handler.removeCallbacks(tick)
        try { tts?.stop(); tts?.shutdown(); tts = null; unduck() } catch (e: Exception) { }
        try { (getSystemService(Context.LOCATION_SERVICE) as LocationManager).removeUpdates(this) } catch (e: Exception) { }
        try { LocationServices.getFusedLocationProviderClient(this).removeLocationUpdates(fused) } catch (e: Exception) { }
        try { if (Build.VERSION.SDK_INT >= 24 && gnss != null) (getSystemService(Context.LOCATION_SERVICE) as LocationManager).unregisterGnssStatusCallback(gnss as GnssStatus.Callback) } catch (e: Exception) { }
        try { (getSystemService(Context.SENSOR_SERVICE) as SensorManager).unregisterListener(this) } catch (e: Exception) { }
        super.onDestroy()
    }
}

/** The walk-training buzzes: each one a different rhythm, so you can tell them apart in a pocket. */
object Cues {
    private val PAT = mapOf(
        "jog" to longArrayOf(0, 400, 150, 400, 150, 400),      // 3 long: start jogging
        "walk" to longArrayOf(0, 900),                         // 1 very long: walk now
        "faster" to longArrayOf(0, 120, 100, 120, 100, 120),   // 3 quick: pick up the pace
        "longer" to longArrayOf(0, 120, 150, 500),             // short + long: longer steps
        "easy" to longArrayOf(0, 500, 300, 500),               // 2 medium: ease off
        "block" to longArrayOf(0, 200),
        "good" to longArrayOf(0, 60, 90, 60),                  // 2 light taps: good pace
        "soon" to longArrayOf(0, 80, 120, 80, 120, 80),        // 3 very short: a change in 10 s
        "drink" to longArrayOf(0, 150, 100, 150, 100, 700),    // 2 short + long: drink
        "tired" to longArrayOf(0, 500, 300, 500))              // 2 medium: ease off, walk a bit                        // a new block starts
    @Suppress("DEPRECATION")
    fun buzz(c: Context, kind: String) {
        val p = PAT[kind] ?: PAT["block"]!!
        try {
            val v: Vibrator? = if (Build.VERSION.SDK_INT >= 31) (c.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
                else c.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            if (v == null || !v.hasVibrator()) return
            // as an alarm vibration: Android (and Samsung's vibration settings) can drop an ordinary vibration from an
            // app that isn't on screen, which is the whole point of these cues
            val aa = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
            if (Build.VERSION.SDK_INT >= 33) v.vibrate(VibrationEffect.createWaveform(p, -1), android.os.VibrationAttributes.createForUsage(android.os.VibrationAttributes.USAGE_ALARM))
            else if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createWaveform(p, -1), aa) else v.vibrate(p, -1, aa)
        } catch (e: Exception) { }
    }
}

/** Walks on your watch (Settings → Reminders → Walks on your watch). The walk's own notification is pinned and silent,
 *  and watches don't show those, so while a walk records this posts an ordinary one that they do: Wear OS watches, and
 *  bands through their phone apps (Noise, boAt, Fire-Boltt, Amazfit, Mi Band…) when Yash Fit's notifications are
 *  allowed there. One buzz at the start, then updated quietly about once a minute (distance, time, steps, steps a
 *  minute); a buzz at each kilometre and with each coaching cue ("Pick up the pace…"). When the walk is saved it says
 *  so and goes away by itself after 15 minutes. The phone shows it too (no sound; it vibrates with the watch). */
object WatchNote {
    const val CHANNEL = "walk_watch"; const val ID = 7401
    private var lastPost = 0L; private var lastKm = 0
    private fun prefs(c: Context) = c.getSharedPreferences("lm_watch", Context.MODE_PRIVATE)
    fun on(c: Context) = prefs(c).getBoolean("walk", false)
    fun set(c: Context, v: Boolean) { prefs(c).edit().putBoolean("walk", v).apply(); if (!v) cancel(c) }
    private fun pace(): String { val s = WalkState.steadySpm() ?: return ""; return if (s >= 40) " · ${Math.round(s)} steps/min" else "" }
    private fun text() = WalkState.line() + pace()
    private fun post(c: Context, title: String, text: String, alert: Boolean, endsIn: Long = 0L) {
        val nm = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Walks on your watch", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "While a walk records: distance, time and pace for your watch, with a buzz each kilometre and with each cue"
                setSound(null, null); enableVibration(true) })
        val open = c.packageManager.getLaunchIntentForPackage(c.packageName)?.apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP; putExtra(WalkState.EXTRA_OPEN, true) }
        val pi = if (open != null) PendingIntent.getActivity(c, ID, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE) else null
        val b = NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(Water.smallIcon(c)).setColor(0xFF5CF2A6.toInt())
            .setContentTitle(title).setContentText(text).setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setCategory(NotificationCompat.CATEGORY_WORKOUT).setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setShowWhen(false)
            .setOnlyAlertOnce(!alert).setSilent(!alert).setContentIntent(pi)
            .extend(NotificationCompat.WearableExtender().setHintContentIntentLaunchesActivity(true))
        if (endsIn > 0) b.setTimeoutAfter(endsIn)
        try { NotificationManagerCompat.from(c).notify(ID, b.build()) } catch (e: SecurityException) { }
        lastPost = SystemClock.elapsedRealtime()
    }
    /** Each second while a walk records (the walk's own notification is updated then too). */
    fun tick(c: Context, title: String) {
        if (!on(c) || WalkState.state == "idle") return
        val k = (WalkState.confirmedM() / 1000).toInt(); val now = SystemClock.elapsedRealtime()
        when {
            lastPost == 0L -> { lastKm = k; post(c, title, text(), true) }
            k > lastKm && WalkState.state == "recording" -> { lastKm = k; post(c, "Kilometre $k", text(), true) }
            now - lastPost >= 60_000 -> post(c, title, text(), false)
        }
    }
    fun cue(c: Context, words: String) { if (on(c) && words.isNotBlank() && WalkState.state != "idle") post(c, words, text(), true) }
    /** The walk is saved: a last word on the watch, gone after 15 minutes. */
    fun end(c: Context) {
        if (on(c) && lastPost != 0L) post(c, (if (WalkState.kind == "hike") "Hike" else "Walk") + " saved", WalkState.line(), false, 15 * 60_000L)
        lastPost = 0L; lastKm = 0
    }
    fun cancel(c: Context) { try { NotificationManagerCompat.from(c).cancel(ID) } catch (e: Exception) { }; lastPost = 0L; lastKm = 0 }
    /** The walk's service stopped without a stop or discard (the app was closed): take it off the watch. */
    fun leftOver(c: Context) { if (lastPost != 0L) cancel(c) }
}

/**
 * Walk training: a jog the person didn't do. The plan follows what they can do today, and the walk keeps its length.
 * First skip: this jog becomes a longer break, and the jogs still to come get a third shorter (never under 30 s),
 * their time going to the walk after each. A second skip (or no jogs left): no more jogs on this walk, fast walking
 * up to the cool-down. Pure (no Android), so it can be checked on its own.
 */
object JogAdapt {
    class Result(val blocks: List<WalkState.Block>, val line: String, val eased: Boolean)
    fun sayDur(s: Long): String { val m = s / 60; val x = s % 60
        return listOfNotNull(if (m > 0) "$m minute" + (if (m != 1L) "s" else "") else null, if (x > 0) "$x seconds" else null).joinToString(" ").ifEmpty { "a minute" } }
    private fun copy(b: WalkState.Block, from: Long = b.from, kind: String = b.kind, label: String = b.label, jog: Boolean = b.jog, say: String = b.say,
                     aims: WalkState.Block = b) =
        WalkState.Block(from, kind, label, aims.cadMin, aims.kmhMin, aims.strideMin, if (jog) b.cadMax else 0.0, jog, say, b.word)

    fun skip(bl: List<WalkState.Block>, i: Int, sec: Long, skips: Int): Result? {
        if (i !in bl.indices || !bl[i].jog) return null
        // the fast-walk aims come from the plan's own fast walking
        val fw = bl.firstOrNull { !it.jog && it.kind == "brisk" && (it.cadMin > 0 || it.kmhMin > 0) } ?: bl[i]
        val end = (i + 1 until bl.size).firstOrNull { bl[it].kind == "cool" || bl[it].kind == "done" }
        val later = (i + 1 until (end ?: bl.size)).filter { bl[it].jog }
        // jogged a few minutes ago: the last jog ended within 6 minutes
        val recent = (i - 1 downTo 0).firstOrNull { bl[it].jog }?.let { k -> sec - bl[k + 1].from <= 360 } ?: false
        if (skips >= 2 || later.isEmpty()) {
            val out = ArrayList<WalkState.Block>(bl.subList(0, i))
            out.add(copy(bl[i], kind = "brisk", label = "Fast walk: no more jogs today", jog = false, say = "", aims = fw))
            if (end != null) out.addAll(bl.subList(end, bl.size))
            val left = end?.let { bl[it].from - sec } ?: 0L
            val why = if (skips >= 2) "No jog again? That's fine, let's leave the jogs for today." else "No jog this time? That's fine."
            return Result(out, why + (if (left > 30) " Fast walking for ${sayDur(left)}, then cool down." else " Keep fast walking."), true)
        }
        val out = ArrayList<WalkState.Block>(bl)
        out[i] = copy(bl[i], kind = "brisk", label = "Fast walk: a longer break", jog = false, say = "", aims = fw)
        // the walk after it joins the longer break: one stage, so no "walk now" while you're already walking
        if (i + 1 < out.size && !out[i + 1].jog && out[i + 1].kind == "brisk") out.removeAt(i + 1)
        val ahead = (i + 1 until out.size).takeWhile { out[it].kind != "cool" && out[it].kind != "done" }.filter { out[it].jog }
        for (k in ahead) {
            val nx = out.getOrNull(k + 1) ?: continue
            val dur = nx.from - out[k].from; val nd = maxOf(30L, Math.round(dur * 2 / 3.0 / 15.0) * 15)
            if (nd >= dur) continue
            val walkFor = (out.getOrNull(k + 2)?.from ?: (nx.from + 60)) - (out[k].from + nd)
            out[k] = copy(out[k], say = "Start jogging for ${sayDur(nd)}. A shorter one.")
            out[k + 1] = copy(nx, from = out[k].from + nd, say = if (nx.jog) nx.say else "Walk now. Fast walking for ${sayDur(walkFor)}.")
        }
        val nextIn = out[ahead.first()].from - sec
        val line = (if (recent) "You jogged a few minutes ago, so take a longer break." else "No jog this time? That's fine, take a longer break.") +
            " Fast walking now. The next jog in ${sayDur(maxOf(0L, nextIn))}, and a shorter one."
        return Result(out, line, false)
    }
}
