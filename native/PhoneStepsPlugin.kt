package com.yashgumaste.fitnesstracker

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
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

@CapacitorPlugin(name = "PhoneSteps", permissions = [Permission(alias = "activity", strings = [Manifest.permission.ACTIVITY_RECOGNITION])])
class PhoneStepsPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private fun state(): JSObject {
        val c = context; val r = JSObject()
        r.put("available", PhoneSteps.playOk(c)); r.put("permission", PhoneSteps.permission(c))
        r.put("on", PhoneSteps.on(c)); r.put("active", PhoneSteps.active(c)); r.put("since", PhoneSteps.since(c))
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
