package com.yashgumaste.fitnesstracker

import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseRoute
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HydrationRecord
import androidx.health.connect.client.records.MealType
import androidx.health.connect.client.records.NutritionRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.FloorsClimbedRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.metadata.DataOrigin
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.Device
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.AggregateGroupByDurationRequest
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.health.connect.client.units.Energy
import androidx.health.connect.client.units.Length
import androidx.health.connect.client.units.Mass
import androidx.health.connect.client.units.Volume
import android.content.Intent
import android.os.Build
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.reflect.KClass

/**
 * Health Connect bridge: reads daily steps and writes meals, water, walks/workouts, weight and sleep,
 * so they show up in Google Health and other Health Connect apps.
 * Records carry a clientRecordId (e.g. "meal-123"), so writing again updates instead of duplicating.
 */
@CapacitorPlugin(name = "HealthConnect")
class HealthConnectPlugin : Plugin() {
    private val scope = CoroutineScope(Dispatchers.Main + SupervisorJob())
    private val phone = Device(type = Device.TYPE_PHONE)

    private val types: Map<String, KClass<out Record>> = mapOf(
        "Steps" to StepsRecord::class,
        "FloorsClimbed" to FloorsClimbedRecord::class,
        "Distance" to DistanceRecord::class,
        "Nutrition" to NutritionRecord::class,
        "Hydration" to HydrationRecord::class,
        "ExerciseSession" to ExerciseSessionRecord::class,
        "Weight" to WeightRecord::class,
        "SleepSession" to SleepSessionRecord::class
    )

    private fun client() = HealthConnectClient.getOrCreate(context)
    private fun zone(at: Instant) = ZoneId.systemDefault().rules.getOffset(at)

    @PluginMethod
    fun available(call: PluginCall) {
        val status = HealthConnectClient.getSdkStatus(context)
        val r = JSObject()
        r.put("available", status == HealthConnectClient.SDK_AVAILABLE)
        r.put("needsUpdate", status == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED)
        call.resolve(r)
    }

    private fun wanted(call: PluginCall): Set<String> {
        val out = mutableSetOf<String>()
        call.getArray("read")?.toList<String>()?.forEach { t -> types[t]?.let { out.add(HealthPermission.getReadPermission(it)) } }
        call.getArray("write")?.toList<String>()?.forEach { t ->
            if (t == "ExerciseRoute") out.add(HealthPermission.PERMISSION_WRITE_EXERCISE_ROUTE)
            else types[t]?.let { out.add(HealthPermission.getWritePermission(it)) } }
        return out
    }

    private fun grantedNames(granted: Set<String>): JSObject {
        val read = JSArray(); val write = JSArray()
        for ((name, k) in types) {
            if (granted.contains(HealthPermission.getReadPermission(k))) read.put(name)
            if (granted.contains(HealthPermission.getWritePermission(k))) write.put(name)
        }
        if (granted.contains(HealthPermission.PERMISSION_WRITE_EXERCISE_ROUTE)) write.put("ExerciseRoute")
        val r = JSObject(); r.put("read", read); r.put("write", write); return r
    }

    @PluginMethod
    fun granted(call: PluginCall) {
        scope.launch {
            try { call.resolve(grantedNames(client().permissionController.getGrantedPermissions())) }
            catch (e: Exception) { call.reject(e.message ?: "Health Connect not available") }
        }
    }

    @PluginMethod
    fun authorize(call: PluginCall) {
        try {
            val contract = PermissionController.createRequestPermissionResultContract()
            val intent = contract.createIntent(context, wanted(call))
            startActivityForResult(call, intent, "authorizeResult")
        } catch (e: Exception) { call.reject(e.message ?: "Could not open Health Connect") }
    }

    @ActivityCallback
    private fun authorizeResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        scope.launch {
            try { call.resolve(grantedNames(client().permissionController.getGrantedPermissions())) }
            catch (e: Exception) { call.reject(e.message ?: "Health Connect not available") }
        }
    }

    /** Total steps per day for the last N days (Health Connect merges all step sources). */
    @PluginMethod
    fun readSteps(call: PluginCall) {
        val days = call.getInt("days", 7) ?: 7; val others = call.getBoolean("others", false) == true
        scope.launch {
            try {
                val z = ZoneId.systemDefault(); val today = LocalDate.now(z); val out = JSArray()
                for (i in 0 until days) {
                    val d = today.minusDays(i.toLong())
                    val from = d.atStartOfDay(z).toInstant(); val to = d.plusDays(1).atStartOfDay(z).toInstant()
                    val f = originFilter(others, from, to)
                    val n = if (f == null) 0L else client().aggregate(AggregateRequest(
                        metrics = setOf(StepsRecord.COUNT_TOTAL), timeRangeFilter = TimeRangeFilter.between(from, to),
                        dataOriginFilter = f))[StepsRecord.COUNT_TOTAL] ?: 0L
                    val o = JSObject(); o.put("date", d.toString()); o.put("steps", n); out.put(o)
                }
                val r = JSObject(); r.put("days", out); call.resolve(r)
            } catch (e: Exception) { call.reject(e.message ?: "Could not read steps") }
        }
    }

    /** Which sources to count: everything (an empty filter), or with "others" (while the phone counts steps itself)
     *  every source but this app; null when no other app has steps then, so there is nothing to read. */
    private suspend fun originFilter(others: Boolean, from: Instant, to: Instant): Set<DataOrigin>? {
        if (!others) return emptySet()
        val o = PhoneSteps.otherOrigins(context, client(), from, to)
        return o.ifEmpty { null }
    }

    /** Floors climbed per day for the last N days (counted by a phone with a pressure sensor, a watch, Samsung Health…). */
    @PluginMethod
    fun readFloors(call: PluginCall) {
        val days = (call.getInt("days", 7) ?: 7).coerceIn(1, 31)
        scope.launch {
            try {
                val z = ZoneId.systemDefault(); val today = LocalDate.now(z); val out = JSArray()
                for (i in 0 until days) {
                    val d = today.minusDays(i.toLong())
                    val res = client().aggregate(AggregateRequest(
                        metrics = setOf(FloorsClimbedRecord.FLOORS_CLIMBED_TOTAL),
                        timeRangeFilter = TimeRangeFilter.between(d.atStartOfDay(z).toInstant(), d.plusDays(1).atStartOfDay(z).toInstant())))
                    val o = JSObject(); o.put("date", d.toString()); o.put("floors", Math.round(res[FloorsClimbedRecord.FLOORS_CLIMBED_TOTAL] ?: 0.0)); out.put(o)
                }
                val r = JSObject(); r.put("days", out); call.resolve(r)
            } catch (e: Exception) { call.reject(e.message ?: "Could not read floors") }
        }
    }

    /** Steps in fixed slices (default 10 min) for each day, ending at "end" (YYYY-MM-DD, default today). */
    @PluginMethod
    fun readStepBuckets(call: PluginCall) {
        val days = (call.getInt("days", 1) ?: 1).coerceIn(1, 31)
        val mins = (call.getInt("minutes", 10) ?: 10).coerceIn(5, 60); val others = call.getBoolean("others", false) == true
        val z = ZoneId.systemDefault()
        val end = try { call.getString("end")?.let { LocalDate.parse(it) } } catch (e: Exception) { null } ?: LocalDate.now(z)
        scope.launch {
            try {
                val per = 1440 / mins; val out = JSArray()
                for (i in 0 until days) {
                    val d = end.minusDays(i.toLong())
                    val from = d.atStartOfDay(z).toInstant(); val to = d.plusDays(1).atStartOfDay(z).toInstant()
                    val f = originFilter(others, from, to)
                    val res = if (f == null) emptyList() else client().aggregateGroupByDuration(AggregateGroupByDurationRequest(
                        metrics = setOf(StepsRecord.COUNT_TOTAL),
                        timeRangeFilter = TimeRangeFilter.between(from, to),
                        timeRangeSlicer = Duration.ofMinutes(mins.toLong()), dataOriginFilter = f))
                    val slots = LongArray(per)
                    for (g in res) {
                        val idx = (Duration.between(from, g.startTime).toMinutes() / mins).toInt()
                        if (idx in 0 until per) slots[idx] += g.result[StepsRecord.COUNT_TOTAL] ?: 0L
                    }
                    val b = JSArray(); for (v in slots) b.put(v)
                    val o = JSObject(); o.put("date", d.toString()); o.put("minutes", mins); o.put("b", b); out.put(o)
                }
                val r = JSObject(); r.put("days", out); call.resolve(r)
            } catch (e: Exception) { call.reject(e.message ?: "Could not read steps") }
        }
    }

    /** One day's steps minute by minute (Health Connect merges the sources), as [[minute of day, steps], …] for the
     *  minutes with any. Read in 6-hour pieces, and only up to now for today. */
    @PluginMethod
    fun readStepMinutes(call: PluginCall) {
        val z = ZoneId.systemDefault()
        val d = try { call.getString("date")?.let { LocalDate.parse(it) } } catch (e: Exception) { null } ?: LocalDate.now(z)
        val others = call.getBoolean("others", false) == true
        scope.launch {
            try {
                val from = d.atStartOfDay(z).toInstant(); val end = d.plusDays(1).atStartOfDay(z).toInstant()
                val stop = minOf(end, Instant.now().plusSeconds(60)); val slots = LongArray(1440)
                val f = originFilter(others, from, end)
                var a = from
                while (f != null && a.isBefore(stop)) {
                    val b = minOf(a.plus(Duration.ofHours(6)), end)
                    val res = client().aggregateGroupByDuration(AggregateGroupByDurationRequest(
                        metrics = setOf(StepsRecord.COUNT_TOTAL),
                        timeRangeFilter = TimeRangeFilter.between(a, b),
                        timeRangeSlicer = Duration.ofMinutes(1), dataOriginFilter = f))
                    for (g in res) {
                        val i = Duration.between(from, g.startTime).toMinutes().toInt()
                        if (i in 0 until 1440) slots[i] += g.result[StepsRecord.COUNT_TOTAL] ?: 0L
                    }
                    a = b
                }
                val m = JSArray(); for (i in 0 until 1440) if (slots[i] > 0) m.put(JSArray().put(i).put(slots[i]))
                val r = JSObject(); r.put("date", d.toString()); r.put("m", m); call.resolve(r)
            } catch (e: Exception) { call.reject(e.message ?: "Could not read steps") }
        }
    }

    private fun meta(o: JSONObject) = Metadata.manualEntry(
        device = phone, clientRecordId = o.getString("id"), clientRecordVersion = o.getLong("version"))

    private var routeOk = false

    /** GPS points [[time ms, lat, lon, altitude|null, accuracy], ...] → a Health Connect route. */
    private fun route(o: JSONObject): ExerciseRoute? {
        if (!routeOk) return null
        val a = o.optJSONArray("route") ?: return null
        val locs = ArrayList<ExerciseRoute.Location>()
        for (i in 0 until a.length()) {
            val p = a.optJSONArray(i) ?: continue
            val alt = if (p.isNull(3)) null else Length.meters(p.getDouble(3))
            locs.add(ExerciseRoute.Location(time = Instant.ofEpochMilli(p.getLong(0)), latitude = p.getDouble(1), longitude = p.getDouble(2),
                horizontalAccuracy = if (p.length() > 4 && !p.isNull(4)) Length.meters(p.getDouble(4)) else null, altitude = alt))
        }
        return if (locs.size >= 2) ExerciseRoute(locs) else null
    }

    private fun build(o: JSONObject): Record? {
        val start = Instant.ofEpochMilli(o.optLong("start", o.optLong("time")))
        val end = Instant.ofEpochMilli(o.optLong("end", start.toEpochMilli() + 60_000))
        return when (o.getString("type")) {
            "Nutrition" -> NutritionRecord(
                startTime = start, startZoneOffset = zone(start), endTime = end, endZoneOffset = zone(end),
                name = o.optString("name").take(100),
                mealType = when (o.optString("mealType")) {
                    "Breakfast" -> MealType.MEAL_TYPE_BREAKFAST; "Lunch" -> MealType.MEAL_TYPE_LUNCH
                    "Dinner" -> MealType.MEAL_TYPE_DINNER; "Snack" -> MealType.MEAL_TYPE_SNACK
                    else -> MealType.MEAL_TYPE_UNKNOWN },
                energy = Energy.kilocalories(o.optDouble("kcal", 0.0)),
                protein = Mass.grams(o.optDouble("protein", 0.0)),
                totalCarbohydrate = Mass.grams(o.optDouble("carbs", 0.0)),
                totalFat = Mass.grams(o.optDouble("fat", 0.0)),
                metadata = meta(o))
            "Hydration" -> HydrationRecord(
                startTime = start, startZoneOffset = zone(start), endTime = end, endZoneOffset = zone(end),
                volume = Volume.milliliters(o.optDouble("ml", 0.0)), metadata = meta(o))
            "ExerciseSession" -> ExerciseSessionRecord(
                startTime = start, startZoneOffset = zone(start), endTime = end, endZoneOffset = zone(end),
                exerciseType = when (o.optString("exercise")) {
                    "walking" -> ExerciseSessionRecord.EXERCISE_TYPE_WALKING
                    "running" -> ExerciseSessionRecord.EXERCISE_TYPE_RUNNING
                    "hiking" -> ExerciseSessionRecord.EXERCISE_TYPE_HIKING
                    "strength" -> ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING
                    else -> ExerciseSessionRecord.EXERCISE_TYPE_OTHER_WORKOUT },
                title = o.optString("title").ifEmpty { null }, metadata = meta(o),
                exerciseRoute = route(o))
            "Steps" -> StepsRecord(
                startTime = start, startZoneOffset = zone(start), endTime = end, endZoneOffset = zone(end),
                count = o.optLong("count", 0).coerceAtLeast(1), metadata = meta(o))
            "Distance" -> DistanceRecord(
                startTime = start, startZoneOffset = zone(start), endTime = end, endZoneOffset = zone(end),
                distance = Length.meters(o.optDouble("meters", 0.0)), metadata = meta(o))
            "Weight" -> WeightRecord(
                time = start, zoneOffset = zone(start), weight = Mass.kilograms(o.getDouble("kg")), metadata = meta(o))
            "SleepSession" -> SleepSessionRecord(
                startTime = start, startZoneOffset = zone(start), endTime = end, endZoneOffset = zone(end),
                title = o.optString("title").ifEmpty { null }, metadata = meta(o))
            // typed in (a day's total), or worked out from a recorded walk's climb ("auto": measured while recording)
            "FloorsClimbed" -> FloorsClimbedRecord(
                startTime = start, startZoneOffset = zone(start), endTime = end, endZoneOffset = zone(end),
                floors = o.optDouble("floors", 0.0),
                metadata = if (o.optBoolean("auto")) Metadata.activelyRecorded(device = phone, clientRecordId = o.getString("id"),
                    clientRecordVersion = o.getLong("version")) else meta(o))
            else -> null
        }
    }

    /** Insert or update records (same id + higher version = update). Skips types without permission. */
    @PluginMethod
    fun upsert(call: PluginCall) {
        val list = call.getArray("records") ?: JSArray()
        scope.launch {
            try {
                val granted = client().permissionController.getGrantedPermissions()
                routeOk = granted.contains(HealthPermission.PERMISSION_WRITE_EXERCISE_ROUTE)
                val recs = mutableListOf<Record>(); val failed = JSArray()
                for (i in 0 until list.length()) {
                    val o = list.getJSONObject(i)
                    val k = types[o.optString("type")] ?: continue
                    if (!granted.contains(HealthPermission.getWritePermission(k))) continue
                    try { build(o)?.let { recs.add(it) } } catch (e: Exception) { failed.put(o.optString("id")) }
                }
                for (chunk in recs.chunked(500)) client().insertRecords(chunk)
                val r = JSObject(); r.put("written", recs.size); r.put("failed", failed); call.resolve(r)
            } catch (e: Exception) { call.reject(e.message ?: "Could not write to Health Connect") }
        }
    }

    @PluginMethod
    fun remove(call: PluginCall) {
        val k = types[call.getString("type") ?: ""]
        val ids = call.getArray("ids")?.toList<String>() ?: emptyList()
        if (k == null || ids.isEmpty()) { call.resolve(); return }
        scope.launch {
            try { client().deleteRecords(k, recordIdsList = emptyList(), clientRecordIdsList = ids); call.resolve() }
            catch (e: Exception) { call.reject(e.message ?: "Could not delete from Health Connect") }
        }
    }

    /** Which apps today's steps in Health Connect came from, with their (raw) step counts: shows whether, say,
     *  Google Fit or Samsung Health shares its steps at all. */
    @PluginMethod
    fun stepSources(call: PluginCall) {
        scope.launch {
            try {
                val z = ZoneId.systemDefault(); val start = LocalDate.now(z).atStartOfDay(z).toInstant()
                val by = LinkedHashMap<String, Long>(); var token: String? = null; var pages = 0
                do {
                    val res = client().readRecords(ReadRecordsRequest(StepsRecord::class, TimeRangeFilter.between(start, Instant.now()), pageSize = 1000, pageToken = token))
                    for (r in res.records) { val k = r.metadata.dataOrigin.packageName; by[k] = (by[k] ?: 0L) + r.count }
                    token = res.pageToken; pages++
                } while (token != null && pages < 50)
                val pm = context.packageManager; val out = JSArray()
                for ((pkg, n) in by.entries.sortedByDescending { it.value }) {
                    val o = JSObject(); o.put("pkg", pkg); o.put("steps", n)
                    try { o.put("name", pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()) } catch (e: Exception) { }
                    out.put(o)
                }
                val r = JSObject(); r.put("sources", out); call.resolve(r)
            } catch (e: Exception) { call.reject(e.message ?: "Could not read step sources") }
        }
    }

    /** Opens Health Connect's own settings (apps and their permissions, data sources). */
    @PluginMethod
    fun openSettings(call: PluginCall) {
        val actions = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= 34) actions.add("android.health.connect.action.HEALTH_HOME_SETTINGS")
        actions.add(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS)
        for (a in actions) {
            try { activity.startActivity(Intent(a)); call.resolve(); return } catch (e: Exception) { }
        }
        call.reject("Couldn't open Health Connect")
    }
}
