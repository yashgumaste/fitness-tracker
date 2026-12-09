package com.yashgumaste.fitnesstracker

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.SystemClock
import androidx.core.content.ContextCompat
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.metadata.DataOrigin
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.fitness.FitnessLocal
import com.google.android.gms.fitness.LocalRecordingClient
import com.google.android.gms.fitness.data.LocalDataType
import com.google.android.gms.fitness.data.LocalField
import com.google.android.gms.fitness.request.LocalDataReadRequest
import com.google.android.gms.tasks.Tasks
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * The phone counts steps itself, all day, with nothing else installed: Google Play services' Recording API
 * (on-device, no Google account, low power, no notification). The app subscribes once when the person turns it on;
 * Play services then counts in the background and keeps the last 10 days, which the app reads in slices.
 *
 * Steps other apps and watches share through Health Connect are still read. For each slice the higher count is used,
 * so the same steps are never added twice. While this is on, the app's own step records in Health Connect (the
 * phone's slices it writes there for other apps, and recorded walks) are left out of what it reads back, since the
 * phone's count already has them.
 */
object PhoneSteps {
    private const val PREFS = "lm_phone_steps"
    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    fun on(c: Context) = prefs(c).getBoolean("on", false)
    fun since(c: Context) = prefs(c).getLong("since", 0L)
    fun permission(c: Context) = Build.VERSION.SDK_INT < 29 ||
        ContextCompat.checkSelfPermission(c, Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED
    /** Google Play services new enough for the Recording API (most phones update it by themselves). */
    fun playOk(c: Context) = try {
        GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(c, LocalRecordingClient.LOCAL_RECORDING_CLIENT_STEPS_MIN_VERSION_CODE) == ConnectionResult.SUCCESS
    } catch (e: Exception) { false }
    fun active(c: Context) = on(c) && permission(c) && playOk(c)

    /** Starts counting (once; Play services keeps it going across restarts). Blocking: not on the main thread. */
    fun subscribe(c: Context) {
        Tasks.await(FitnessLocal.getLocalRecordingClient(c).subscribe(LocalDataType.TYPE_STEP_COUNT_DELTA), 30, TimeUnit.SECONDS)
        val since = since(c).takeIf { it > 0 } ?: System.currentTimeMillis()
        prefs(c).edit().putBoolean("on", true).putLong("since", since).apply()
    }

    fun unsubscribe(c: Context) {
        try { Tasks.await(FitnessLocal.getLocalRecordingClient(c).unsubscribe(LocalDataType.TYPE_STEP_COUNT_DELTA), 30, TimeUnit.SECONDS) } catch (e: Exception) { }
        prefs(c).edit().putBoolean("on", false).remove("since").apply()
    }

    /** Steps in slices of [mins] minutes from [from] to [to] (slice 0 starts at [from]). Read in pieces of at most
     *  360 slices. Blocking: not on the main thread. */
    fun slices(c: Context, from: Instant, to: Instant, mins: Int): LongArray {
        val n = ((Duration.between(from, to).toMinutes() + mins - 1) / mins).toInt().coerceAtLeast(0)
        val out = LongArray(n)
        val stop = minOf(to, Instant.now())
        val client = FitnessLocal.getLocalRecordingClient(c)
        var a = from
        while (a.isBefore(stop)) {
            val b = minOf(a.plus(Duration.ofMinutes(mins * 360L)), stop)
            val req = LocalDataReadRequest.Builder()
                .aggregate(LocalDataType.TYPE_STEP_COUNT_DELTA)
                .bucketByTime(mins, TimeUnit.MINUTES)
                .setTimeRange(a.epochSecond, b.epochSecond.coerceAtLeast(a.epochSecond + 1), TimeUnit.SECONDS)
                .build()
            val res = Tasks.await(client.readData(req), 30, TimeUnit.SECONDS)
            for (bk in res.buckets) {
                val i = ((bk.getStartTime(TimeUnit.SECONDS) - from.epochSecond) / 60 / mins).toInt()
                if (i !in 0 until n) continue
                for (ds in bk.dataSets) for (dp in ds.dataPoints)
                    out[i] += try { dp.getValue(LocalField.FIELD_STEPS).asInt().toLong() } catch (e: Exception) { 0L }
            }
            a = b
        }
        return out
    }

    private val origins = ConcurrentHashMap<String, Pair<Long, Set<DataOrigin>>>()

    /** The apps (and watches, and Health Connect's own phone counting) other than this one that put steps into
     *  Health Connect between [from] and [to]; kept for 5 minutes (for good, for a time that is over). */
    suspend fun otherOrigins(c: Context, hc: HealthConnectClient, from: Instant, to: Instant): Set<DataOrigin> {
        val key = "${from.epochSecond}-${to.epochSecond}"; val now = System.currentTimeMillis()
        origins[key]?.let { (at, v) -> if (to.isBefore(Instant.now().minusSeconds(3600)) || now - at < 5 * 60_000) return v }
        val own = c.packageName; val set = HashSet<String>(); var token: String? = null; var pages = 0
        do {
            val res = hc.readRecords(ReadRecordsRequest(StepsRecord::class, TimeRangeFilter.between(from, to), pageSize = 5000, pageToken = token))
            for (r in res.records) { val k = r.metadata.dataOrigin.packageName; if (k != own) set.add(k) }
            token = res.pageToken; pages++
        } while (token != null && pages < 20)
        val v = set.map { DataOrigin(it) }.toSet()
        if (origins.size > 200) origins.clear()
        origins[key] = now to v
        return v
    }
}

/**
 * Floors, counted all day by the phone while the Live steps service runs (the app has to be running to watch the
 * sensors): the barometer's height and the step sensor together. A floor is about 3 m up *while stepping*: at least
 * 8 steps during the rise, within 2 minutes. So a lift (height but no steps), flat walking (steps but no height) and
 * the weather (slow pressure drift, no steps) don't count. Going down isn't counted. Phones without a barometer don't
 * count floors at all (no guessing from movement alone).
 *
 * The sensors deliver in batches, so the samples are worked through about a minute late, once both batches are in.
 * Each floor is kept as its minute of the day, per day, for 30 days.
 */
object FloorCounter : SensorEventListener {
    private const val PREFS = "lm_phone_floors"
    private const val FLOOR_M = 3.0; private const val MIN_STEPS = 8; private const val MAX_MS = 120_000L; private const val LAG_MS = 70_000L
    private var sm: SensorManager? = null; private var app: Context? = null
    private val pressure = ArrayDeque<DoubleArray>()          // [wall time ms, altitude m], not yet worked through
    private val stepTimes = ArrayDeque<Long>()                // wall times of recent steps
    private var alt = Double.NaN; private var base = Double.NaN; private var baseAt = 0L; private var lastT = 0L

    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    fun hasBarometer(c: Context) = (c.getSystemService(Context.SENSOR_SERVICE) as SensorManager).getDefaultSensor(Sensor.TYPE_PRESSURE) != null
    fun since(c: Context) = prefs(c).getLong("since", 0L)
    fun running() = sm != null

    @Synchronized fun start(c: Context) {
        if (sm != null || !PhoneSteps.permission(c)) return
        val m = c.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        val p = m.getDefaultSensor(Sensor.TYPE_PRESSURE, true) ?: m.getDefaultSensor(Sensor.TYPE_PRESSURE) ?: return
        val st = m.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR) ?: return
        app = c.applicationContext; sm = m
        m.registerListener(this, p, 2_000_000, 50_000_000)       // a reading every 2 s, delivered at least every 50 s
        m.registerListener(this, st, SensorManager.SENSOR_DELAY_NORMAL, 50_000_000)
        if (since(c) == 0L) prefs(c).edit().putLong("since", System.currentTimeMillis()).apply()
    }

    @Synchronized fun stop() {
        sm?.unregisterListener(this); sm = null
        pressure.clear(); stepTimes.clear(); alt = Double.NaN; base = Double.NaN
    }

    /** Asks for what the sensors are holding, then works through what's old enough. */
    fun tick() { try { sm?.flush(this) } catch (e: Exception) { }; synchronized(this) { work(System.currentTimeMillis() - LAG_MS) } }

    override fun onAccuracyChanged(s: Sensor?, a: Int) {}
    @Synchronized override fun onSensorChanged(e: SensorEvent) {
        val t = System.currentTimeMillis() - (SystemClock.elapsedRealtimeNanos() - e.timestamp) / 1_000_000
        when (e.sensor.type) {
            Sensor.TYPE_STEP_DETECTOR -> { stepTimes.addLast(t); while (stepTimes.size > 4000) stepTimes.removeFirst() }
            Sensor.TYPE_PRESSURE -> { val v = e.values[0]; if (v > 300f && v < 1100f)
                pressure.addLast(doubleArrayOf(t.toDouble(), SensorManager.getAltitude(SensorManager.PRESSURE_STANDARD_ATMOSPHERE, v).toDouble())) }
        }
        work(System.currentTimeMillis() - LAG_MS)
    }

    private fun stepsBetween(a: Long, b: Long) = stepTimes.count { it > a && it <= b }

    private fun work(upTo: Long) {
        while (pressure.isNotEmpty() && pressure.first()[0] <= upTo) {
            val (tt, a) = pressure.removeFirst().let { it[0].toLong() to it[1] }
            if (alt.isNaN() || tt - lastT > 5 * 60_000L) { alt = a; base = Double.NaN } else alt += 0.35 * (a - alt)   // after a gap, start afresh
            lastT = tt
            if (base.isNaN()) { base = alt; baseAt = tt; continue }
            val rise = alt - base
            when {
                rise <= -1.0 -> { base = alt; baseAt = tt }                         // going down: start again from here
                rise >= FLOOR_M -> {
                    if (stepsBetween(baseAt, tt) >= MIN_STEPS && tt - baseAt <= MAX_MS) { add(tt); base += FLOOR_M }
                    else base = alt                                                 // a lift, or too slow: not stairs
                    baseAt = tt
                }
                tt - baseAt > MAX_MS -> { base = alt; baseAt = tt }                 // nothing for 2 minutes: weather drift
            }
        }
        val old = upTo - 10 * 60_000L
        while (stepTimes.isNotEmpty() && stepTimes.first() < old) stepTimes.removeFirst()
    }

    private fun add(t: Long) {
        val c = app ?: return
        val z = ZoneId.systemDefault(); val d = Instant.ofEpochMilli(t).atZone(z)
        val key = "d:" + d.toLocalDate().toString(); val p = prefs(c)
        val cur = p.getString(key, "") ?: ""
        val e = p.edit().putString(key, if (cur.isEmpty()) "${d.hour * 60 + d.minute}" else "$cur,${d.hour * 60 + d.minute}")
        val cut = LocalDate.now(z).minusDays(30).toString()
        for (k in p.all.keys) if (k.startsWith("d:") && k.substring(2) < cut) e.remove(k)
        e.apply()
    }

    /** The floors of a day, by the hour. */
    fun hours(c: Context, d: LocalDate): IntArray {
        val h = IntArray(24)
        (prefs(c).getString("d:$d", "") ?: "").split(',').forEach { it.toIntOrNull()?.let { m -> if (m in 0 until 1440) h[m / 60]++ } }
        return h
    }
}

@CapacitorPlugin(name = "PhoneSteps", permissions = [Permission(alias = "activity", strings = [Manifest.permission.ACTIVITY_RECOGNITION])])
class PhoneStepsPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private fun state(): JSObject {
        val c = context; val r = JSObject()
        r.put("available", PhoneSteps.playOk(c)); r.put("permission", PhoneSteps.permission(c))
        r.put("on", PhoneSteps.on(c)); r.put("active", PhoneSteps.active(c)); r.put("since", PhoneSteps.since(c))
        r.put("barometer", FloorCounter.hasBarometer(c)); r.put("floorsSince", FloorCounter.since(c))
        r.put("floors", FloorCounter.hasBarometer(c) && Live.on(c) && PhoneSteps.permission(c))
        return r
    }

    @PluginMethod
    fun status(call: PluginCall) { call.resolve(state()) }

    /** Turns counting on. The physical activity permission must be given first (requestPermissions). */
    @PluginMethod
    fun start(call: PluginCall) {
        if (!PhoneSteps.permission(context)) { call.reject("permission"); return }
        if (!PhoneSteps.playOk(context)) { call.reject("play-services"); return }
        scope.launch {
            try { PhoneSteps.subscribe(context); call.resolve(state()) }
            catch (e: Exception) { call.reject(e.message ?: "Could not start counting steps") }
        }
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        scope.launch { PhoneSteps.unsubscribe(context); call.resolve(state()) }
    }

    /** Same shape as HealthConnect.readStepBuckets: {days:[{date, minutes, b:[…]}]} ending at "end". */
    @PluginMethod
    fun readBuckets(call: PluginCall) {
        val days = (call.getInt("days", 1) ?: 1).coerceIn(1, 11)
        val mins = (call.getInt("minutes", 10) ?: 10).coerceIn(5, 60)
        val z = ZoneId.systemDefault()
        val end = try { call.getString("end")?.let { LocalDate.parse(it) } } catch (e: Exception) { null } ?: LocalDate.now(z)
        scope.launch {
            try {
                if (!PhoneSteps.active(context)) { val r = JSObject(); r.put("days", JSArray()); call.resolve(r); return@launch }
                val out = JSArray()
                for (i in 0 until days) {
                    val d = end.minusDays(i.toLong())
                    val s = PhoneSteps.slices(context, d.atStartOfDay(z).toInstant(), d.plusDays(1).atStartOfDay(z).toInstant(), mins)
                    val b = JSArray(); for (v in s) b.put(v)
                    val o = JSObject(); o.put("date", d.toString()); o.put("minutes", mins); o.put("b", b); out.put(o)
                }
                val r = JSObject(); r.put("days", out); call.resolve(r)
            } catch (e: Exception) { call.reject(e.message ?: "Could not read the phone's steps") }
        }
    }

    /** Floors the phone counted: {days:[{date, n, h:[24 by the hour]}]} for the last N days. */
    @PluginMethod
    fun readFloors(call: PluginCall) {
        val days = (call.getInt("days", 7) ?: 7).coerceIn(1, 30)
        try { FloorCounter.tick() } catch (e: Exception) { }
        val today = LocalDate.now(ZoneId.systemDefault()); val out = JSArray()
        for (i in 0 until days) {
            val d = today.minusDays(i.toLong()); val h = FloorCounter.hours(context, d)
            val a = JSArray(); for (v in h) a.put(v)
            val o = JSObject(); o.put("date", d.toString()); o.put("n", h.sum()); o.put("h", a); out.put(o)
        }
        val r = JSObject(); r.put("days", out); call.resolve(r)
    }

    /** Same shape as HealthConnect.readStepMinutes: {date, m:[[minute of day, steps], …]}. */
    @PluginMethod
    fun readMinutes(call: PluginCall) {
        val z = ZoneId.systemDefault()
        val d = try { call.getString("date")?.let { LocalDate.parse(it) } } catch (e: Exception) { null } ?: LocalDate.now(z)
        scope.launch {
            try {
                val m = JSArray()
                if (PhoneSteps.active(context)) {
                    val s = PhoneSteps.slices(context, d.atStartOfDay(z).toInstant(), d.plusDays(1).atStartOfDay(z).toInstant(), 1)
                    for (i in s.indices) if (s[i] > 0) m.put(JSArray().put(i).put(s[i]))
                }
                val r = JSObject(); r.put("date", d.toString()); r.put("m", m); call.resolve(r)
            } catch (e: Exception) { call.reject(e.message ?: "Could not read the phone's steps") }
        }
    }
}
