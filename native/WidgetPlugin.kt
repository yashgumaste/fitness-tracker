package com.yashgumaste.fitnesstracker

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.DashPathEffect
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.widget.RemoteViews
import androidx.activity.result.ActivityResult
import androidx.core.graphics.PathParser
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateGroupByDurationRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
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
import org.json.JSONArray
import org.json.JSONObject
import java.time.DayOfWeek
import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.concurrent.TimeUnit
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * Home-screen widgets: Steps, Calories burned, Calories eaten, In & out, What to eat, Tummy and the Dashboard (all of them in one).
 *
 * The app does the sums and hands over a snapshot (update) whenever something changes; the widgets draw from it.
 * While the app is closed, a worker reads today's steps from Health Connect every 15 minutes (only if you allowed
 * reading in the background) and the widgets recompute what depends on steps and the time of day: distance,
 * calories from steps and resting burn so far. Each widget is drawn as one picture at its exact size, so it can
 * change layout as you resize it (1×1 up to 4×4) and use the app's shapes and colours. The parts that move
 * (WidgetMotion.kt) lie on top of that picture.
 */
@CapacitorPlugin(name = "Widgets")
class WidgetPlugin : Plugin() {
    private val scope = CoroutineScope(Dispatchers.Main + SupervisorJob())

    /** data: the snapshot built by the app (see Widgets.model for the fields). */
    @PluginMethod
    fun update(call: PluginCall) {
        val data = call.getObject("data")
        if (data == null) { call.reject("no data"); return }
        Widgets.save(context, data.toString())
        Widgets.refreshSoon(context)
        try { if (Live.on(context)) (context.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager).let { nm ->
            if (nm.activeNotifications.any { it.id == Live.NOTE_ID }) nm.notify(Live.NOTE_ID, Live.note(context)) } } catch (e: Exception) { }
        if (Widgets.count(context).values.sum() > 0) Widgets.schedule(context)
        call.resolve()
    }

    /** Live widgets (the always-there notification that keeps widgets up to the minute): on / off */
    @PluginMethod
    fun live(call: PluginCall) {
        val on = call.getBoolean("on")
        if (on != null) Live.set(context, on) else Live.start(context)
        val r = JSObject(); r.put("on", Live.on(context)); call.resolve(r)
    }

    /** The home screen is about to show: from here on the widgets count as seen */
    override fun handleOnStop() { Motion.seen(context) }

    /** Animated widgets (Settings → Health Connect): on / off */
    @PluginMethod
    fun motion(call: PluginCall) {
        val on = call.getBoolean("on")
        if (on != null && on != Motion.on(context)) { Motion.set(context, on); Widgets.refreshSoon(context) }
        val r = JSObject(); r.put("on", Motion.on(context)); call.resolve(r)
    }

    /** Which widgets are on the home screen, and whether steps can be read in the background. */
    @PluginMethod
    fun status(call: PluginCall) {
        scope.launch {
            val r = JSObject()
            val n = JSObject(); for ((k, v) in Widgets.count(context)) n.put(k, v); r.put("count", n)
            val g = Widgets.granted(context)
            r.put("hc", g != null)
            r.put("steps", g?.contains(HealthPermission.getReadPermission(StepsRecord::class)) == true)
            r.put("background", g?.contains(HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND) == true)
            call.resolve(r)
        }
    }

    /** Shows Health Connect's own screen for reading steps, also while the app is closed. */
    @PluginMethod
    fun requestBackground(call: PluginCall) {
        try {
            val contract = PermissionController.createRequestPermissionResultContract()
            val intent = contract.createIntent(context, setOf(HealthPermission.getReadPermission(StepsRecord::class),
                HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND))
            startActivityForResult(call, intent, "backgroundResult")
        } catch (e: Exception) { call.reject(e.message ?: "Could not open Health Connect") }
    }

    @ActivityCallback
    private fun backgroundResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        scope.launch {
            val g = Widgets.granted(context)
            val r = JSObject()
            r.put("steps", g?.contains(HealthPermission.getReadPermission(StepsRecord::class)) == true)
            r.put("background", g?.contains(HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND) == true)
            call.resolve(r)
            Widgets.schedule(context, now = true)
        }
    }
}

open class LmWidget(private val kind: String) : AppWidgetProvider() {
    override fun onUpdate(c: Context, m: AppWidgetManager, ids: IntArray) {
        redraw(c, ids)
        Widgets.schedule(c)
    }
    override fun onAppWidgetOptionsChanged(c: Context, m: AppWidgetManager, id: Int, o: Bundle) = redraw(c, intArrayOf(id))
    override fun onDeleted(c: Context, ids: IntArray) = Motion.forget(c, ids)
    /** in the background: with its moving parts, a widget takes too long to draw for the main thread */
    private fun redraw(c: Context, ids: IntArray) { val done = goAsync(); Widgets.drawSoon(c, ids, kind) { done?.finish() } }
    override fun onEnabled(c: Context) { Widgets.schedule(c, now = true) }
    override fun onDisabled(c: Context) { if (Widgets.count(c).values.sum() == 0) WorkManager.getInstance(c).cancelUniqueWork(Widgets.WORK) }
}
class StepsWidget : LmWidget("steps")
class BurnWidget : LmWidget("burn")
class FoodWidget : LmWidget("food")
class InOutWidget : LmWidget("io")
class InTodayWidget : LmWidget("today")
class EatWidget : LmWidget("eat")
class TummyWidget : LmWidget("tummy")
class DashWidget : LmWidget("dash")

/** Every 15 minutes: today's steps from Health Connect (if allowed in the background), then redraw. */
class WidgetWorker(c: Context, p: WorkerParameters) : CoroutineWorker(c, p) {
    override suspend fun doWork(): Result {
        try { Widgets.readSteps(applicationContext) } catch (e: Exception) { }
        Widgets.refreshAll(applicationContext)
        try { Cheer.check(applicationContext) } catch (e: Exception) { }
        return Result.success()
    }
}

object Widgets {
    const val WORK = "lm_widgets"
    private const val PREFS = "lm_widgets"
    private val KINDS = linkedMapOf("steps" to StepsWidget::class.java, "burn" to BurnWidget::class.java,
        "food" to FoodWidget::class.java, "io" to InOutWidget::class.java, "today" to InTodayWidget::class.java, "eat" to EatWidget::class.java,
        "tummy" to TummyWidget::class.java, "dash" to DashWidget::class.java)

    fun save(c: Context, s: String) { c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("snap", s).apply() }
    private fun snap(c: Context): JSONObject? = try { c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("snap", null)?.let { JSONObject(it) } } catch (e: Exception) { null }
    private fun live(c: Context): JSONObject? = try { c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("live", null)?.let { JSONObject(it) } } catch (e: Exception) { null }

    /** The app's numbers for today (null when they're from another day) */
    fun todayJson(c: Context): JSONObject? { val ts = LocalDate.now(ZoneId.systemDefault()).toString(); return snap(c)?.optJSONObject("today")?.takeIf { it.optString("date") == ts } }

    fun count(c: Context): Map<String, Int> {
        val m = AppWidgetManager.getInstance(c)
        return KINDS.mapValues { (_, cls) -> try { m.getAppWidgetIds(ComponentName(c, cls)).size } catch (e: Exception) { 0 } }
    }

    suspend fun granted(c: Context): Set<String>? {
        if (HealthConnectClient.getSdkStatus(c) != HealthConnectClient.SDK_AVAILABLE) return null
        return try { HealthConnectClient.getOrCreate(c).permissionController.getGrantedPermissions() } catch (e: Exception) { null }
    }

    fun schedule(c: Context, now: Boolean = false) {
        val req = PeriodicWorkRequestBuilder<WidgetWorker>(15, TimeUnit.MINUTES).build()
        WorkManager.getInstance(c).enqueueUniquePeriodicWork(WORK, if (now) ExistingPeriodicWorkPolicy.UPDATE else ExistingPeriodicWorkPolicy.KEEP, req)
    }

    /** Today's steps, hour by hour: from Health Connect (other apps and watches) and the phone's own count
     *  (PhoneSteps), the higher of the two for each hour. */
    suspend fun readSteps(c: Context) {
        val z = ZoneId.systemDefault(); val d = LocalDate.now(z)
        val from = d.atStartOfDay(z).toInstant(); val to = d.plusDays(1).atStartOfDay(z).toInstant()
        val hours = LongArray(24); var any = false; val phone = PhoneSteps.active(c)
        val g = granted(c)
        if (g != null && g.contains(HealthPermission.getReadPermission(StepsRecord::class)) && g.contains(HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND)) try {
            val hc = HealthConnectClient.getOrCreate(c)
            val f = if (phone) PhoneSteps.otherOrigins(c, hc, from, to).ifEmpty { null } else emptySet()
            if (f != null) {
                val res = hc.aggregateGroupByDuration(AggregateGroupByDurationRequest(
                    metrics = setOf(StepsRecord.COUNT_TOTAL), timeRangeFilter = TimeRangeFilter.between(from, to),
                    timeRangeSlicer = Duration.ofHours(1), dataOriginFilter = f))
                for (r in res) { val i = Duration.between(from, r.startTime).toHours().toInt(); if (i in 0..23) hours[i] += r.result[StepsRecord.COUNT_TOTAL] ?: 0L }
            }
            any = true
        } catch (e: Exception) { }
        if (phone) try {
            val p = PhoneSteps.slices(c, from, to, 60)
            for (i in 0..23) if (i < p.size && p[i] > hours[i]) hours[i] = p[i]
            any = true
        } catch (e: Exception) { }
        if (!any) return
        val o = JSONObject().put("date", d.toString()).put("at", System.currentTimeMillis()).put("steps", hours.sum())
            .put("hours", JSONArray().apply { hours.forEach { put(it) } })
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("live", o.toString()).apply()
    }

    private val drawing = java.util.concurrent.Executors.newSingleThreadExecutor()
    private val waiting = java.util.concurrent.atomic.AtomicBoolean(false)
    /** Redraws in the background, for callers that mustn't wait (one redraw at a time, and at most one more after it) */
    fun refreshSoon(c: Context, then: () -> Unit = {}) { val app = c.applicationContext
        if (waiting.getAndSet(true)) then() else drawing.execute { waiting.set(false); try { refreshAll(app) } finally { then() } } }
    fun drawSoon(c: Context, ids: IntArray, kind: String, then: () -> Unit) { val app = c.applicationContext
        drawing.execute { try { val m = AppWidgetManager.getInstance(app); for (id in ids) draw(app, m, id, kind, force = true) } finally { then() } } }
    fun refreshAll(c: Context) {
        val m = AppWidgetManager.getInstance(c)
        for ((k, cls) in KINDS) try { for (id in m.getAppWidgetIds(ComponentName(c, cls))) draw(c, m, id, k) } catch (e: Exception) { }
    }

    /** Draws one widget and sends it to the home screen; nothing is sent when it looks the same as last time (force: always). */
    @Synchronized fun draw(c: Context, m: AppWidgetManager, id: Int, kind: String, force: Boolean = false) {
        try {
            val o = m.getAppWidgetOptions(id)
            // on a phone held upright the widget is its narrowest width and tallest height
            var w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0).toFloat()
            var h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0).toFloat()
            if (w < 30 || h < 30) { w = if (kind == "dash") 376f else 184f; h = 184f }
            val face = Motion.Face(c, id, kind, w, h, model(c))
            if (!face.changed() && !force) return
            try { m.updateAppWidget(id, face.views(Motion.allowed(c))) }
            catch (e: Exception) { android.util.Log.w("Widgets", "moving $kind", e); m.updateAppWidget(id, face.views(false)) }   // too big for this phone: the still picture
            face.sent()
        } catch (e: Exception) { android.util.Log.w("Widgets", "draw $kind", e) }
    }

    /** Tapping a widget opens its page in the app (Steps, In & out, Food; Home for the Dashboard). */
    fun open(c: Context, kind: String): PendingIntent? {
        val i = c.packageManager.getLaunchIntentForPackage(c.packageName) ?: return null
        i.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        i.putExtra("lm_log_kind", "w-$kind")
        return PendingIntent.getActivity(c, 7950 + KINDS.keys.indexOf(kind), i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    class Day(val label: String, val date: String, val steps: Int, val eat: Int, val out: Int, val rest: Int, val restDay: Int, val today: Boolean, val future: Boolean) {
        val logged get() = eat > 0
    }
    class Pace(val key: String, val label: String, val color: Int)
    /** Rest of today: kcal to land mid-target (left), until the bottom of it (loLeft), over the top (over), protein to go,
     *  meals still ahead [meal, about when], and the coach's meals when up to date [meal, by, what, kcal, protein]. */
    class Rod(val left: Int, val loLeft: Int, val over: Int, val pro: Int, val done: Boolean, val closed: Boolean,
              val next: List<Pair<String, String>>, val head: String, val tip: String, val meals: List<RodMeal>)
    class RodMeal(val meal: String, val by: String, val eat: String, val kcal: Int, val pro: Int)
    /** Tummy: food left in the stomach after the last meal (left, kcal at last, a time in ms) and how fast it goes (rate,
     *  kcal a minute), so the widget keeps emptying while the app is closed; 100% = full kcal. curve: the kcal inside every
     *  15 mins from the last meal, worked out by the app (slower in the evening and at night); left and rate are used
     *  without it, and past its end. The app's advice in short
     *  forms (act: 1×2, act1: 2×1, act2: a second line) and rows [title, why, amber], shown until `until` (ms). */
    class Tummy(val on: Boolean, val last: Long, val left: Double, val rate: Double, val full: Double, val hungryAt: Long, val hungry: String,
                val act: String, val act1: String, val act2: String, val rows: List<Triple<String, String, Boolean>>, val until: Long,
                val curve: DoubleArray = DoubleArray(0))

    class Model(
        val ok: Boolean, val accent: Int, val goal: String, val stepGoal: Int, val lo: Int, val hi: Int,
        val steps: Int, val hours: IntArray, val walkHours: Set<Int>, val km: Double, val walks: List<Pair<String, Double>>, val nowH: Int,
        val rest: Int, val restDay: Int, val walkKcal: Int, val walkN: Int, val everyday: Int, val workout: Int, val digest: Int,
        val eat: Int, val pro: Int, val carbs: Int, val fat: Int, val tPro: Int, val tCarbs: Int, val tFat: Int,
        val meals: List<Triple<String, String, Int>>, val week: List<Day>, val weekTitle: String, val rod: Rod?, val tummy: Tummy?
    ) {
        val move get() = walkKcal + everyday + workout + digest; val out get() = rest + move
        /** These numbers on their way here from what the widget showed before (f 0–1): only what the pictures count up */
        fun after(o: Motion.Shown, f: Float): Model { fun v(a: Int, b: Int) = (a + (b - a) * f).roundToInt()
            val e = v(o.eat, eat); val s = v(o.steps, steps); val pr = v(o.pro, pro); val rs = v(o.rest, rest); val wk = v(o.walk, walkKcal); val ev = v(o.everyday, everyday); val wo = v(o.workout, workout); val dg = v(o.digest, digest)
            return Model(ok, accent, goal, stepGoal, lo, hi, s, hours, walkHours, km, walks, nowH, rs, restDay, wk, walkN, ev, wo, dg,
                e, pr, v(o.carbs, carbs), v(o.fat, fat), tPro, tCarbs, tFat, meals,
                week.map { if (it.today) Day(it.label, it.date, s, e, rs + wk + ev + wo + dg, rs, restDay, true, false) else it }, weekTitle,
                rod?.let { Rod(if (it.over > 0) it.left else it.left + eat - e, if (it.over > 0) it.loLeft else it.loLeft + eat - e, it.over, if (it.pro > 0) it.pro + pro - pr else it.pro, it.done, it.closed, it.next, it.head, it.tip, it.meals) }, tummy) }
    }

    /**
     * snapshot: {at, accent, goal, stepGoal, lo, hi, kmStep, kps, restDay, tPro, tCarbs, tFat,
     *   days: {"YYYY-MM-DD": {s: steps, e: eaten, o: burned, r: resting burn for the whole day}},
     *   today: {date, steps, hours[24], walkHours[], walks[[name, km]], walkSteps, walkKcal, workout, pro, carbs, fat, meals[[meal, what, kcal or -1]]}}
     */
    fun model(c: Context): Model {
        val s = snap(c) ?: JSONObject()
        val z = ZoneId.systemDefault(); val now = LocalDateTime.now(z); val today = now.toLocalDate(); val ts = today.toString()
        val t = s.optJSONObject("today")?.takeIf { it.optString("date") == ts }
        val lv = live(c)?.takeIf { it.optString("date") == ts && it.optLong("at") > (if (t != null) s.optLong("at") else 0L) }
        val src = lv ?: t
        val hours = IntArray(24) { src?.optJSONArray("hours")?.optInt(it) ?: 0 }
        val steps = max(src?.optInt("steps") ?: 0, hours.sum())
        val walkSteps = t?.optInt("walkSteps") ?: 0
        val frac = (now.hour * 60 + now.minute) / 1440.0
        val restDay = s.optInt("restDay", 1600)
        val eat = t?.optInt("eat") ?: 0
        val walks = ArrayList<Pair<String, Double>>()
        t?.optJSONArray("walks")?.let { a -> for (i in 0 until a.length()) a.optJSONArray(i)?.let { walks.add(it.optString(0) to it.optDouble(1)) } }
        val wh = HashSet<Int>(); t?.optJSONArray("walkHours")?.let { a -> for (i in 0 until a.length()) wh.add(a.optInt(i)) }
        val meals = ArrayList<Triple<String, String, Int>>()
        val ma = t?.optJSONArray("meals")
        if (ma != null) for (i in 0 until ma.length()) ma.optJSONArray(i)?.let { meals.add(Triple(it.optString(0), it.optString(1), it.optInt(2, -1))) }
        else listOf("Breakfast", "Lunch", "Snack", "Dinner").forEach { meals.add(Triple(it, "Not logged yet", -1)) }
        val kmStep = s.optDouble("kmStep", 0.00075)
        val km = max(steps * kmStep, walks.sumOf { it.second })
        val everyday = (max(0, steps - walkSteps) * s.optDouble("kps", 0.035)).roundToInt()
        val pro = t?.optInt("pro") ?: 0
        val digest = (eat * 0.1).roundToInt()
        val rest = (restDay * frac).roundToInt()
        val walkKcal = t?.optInt("walkKcal") ?: 0; val workout = t?.optInt("workout") ?: 0
        // this week, Monday to Sunday, like In & out
        val days = s.optJSONObject("days") ?: JSONObject()
        val mon = today.with(DayOfWeek.MONDAY)
        val week = (0..6).map { i ->
            val d = mon.plusDays(i.toLong()); val k = d.toString(); val dd = days.optJSONObject(k)
            val lab = d.dayOfWeek.getDisplayName(java.time.format.TextStyle.NARROW, Locale.ENGLISH)
            if (d == today) Day(lab, k, steps, eat, rest + walkKcal + everyday + workout + digest, rest, restDay, true, false)
            else Day(lab, k, dd?.optInt("s") ?: 0, dd?.optInt("e") ?: 0, dd?.optInt("o") ?: 0, dd?.optInt("r") ?: 0, dd?.optInt("r") ?: 0, false, d.isAfter(today))
        }
        val f = DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH)
        val rod = t?.optJSONObject("rod")?.let { r ->
            val nx = ArrayList<Pair<String, String>>(); r.optJSONArray("next")?.let { a -> for (i in 0 until a.length()) a.optJSONArray(i)?.let { nx.add(it.optString(0) to it.optString(1)) } }
            val ml = ArrayList<RodMeal>(); r.optJSONArray("meals")?.let { a -> for (i in 0 until a.length()) a.optJSONArray(i)?.let { ml.add(RodMeal(it.optString(0), it.optString(1), it.optString(2), it.optInt(3), it.optInt(4))) } }
            Rod(r.optInt("left"), r.optInt("loLeft"), r.optInt("over"), r.optInt("pro"), r.optBoolean("done"), r.optBoolean("closed"), nx, r.optString("head"), r.optString("tip"), ml) }
        // Tummy carries over midnight (last night's dinner), so it's read from any day's snapshot
        val tummy = s.optJSONObject("today")?.optJSONObject("tummy")?.let { o ->
            val rows = ArrayList<Triple<String, String, Boolean>>()
            o.optJSONArray("rows")?.let { a -> for (i in 0 until a.length()) a.optJSONArray(i)?.let { rows.add(Triple(it.optString(0), it.optString(1), it.optInt(2) == 1)) } }
            val today0 = t != null
            Tummy(o.optBoolean("on", true), o.optLong("last"), o.optDouble("left", 0.0), o.optDouble("rate", 4.0), o.optDouble("full", 650.0),
                o.optLong("hungryAt"), o.optString("hungry"), if (today0) o.optString("act") else "", if (today0) o.optString("act1") else "",
                if (today0) o.optString("act2") else "", if (today0) rows else emptyList(), o.optLong("until"),
                o.optJSONArray("curve")?.let { a -> DoubleArray(a.length()) { i -> a.optDouble(i, 0.0) } } ?: DoubleArray(0)) }
        return Model(s.has("at"), parse(s.optString("accent"), 0xFF00FFFF.toInt()), s.optString("goal", "lose"), s.optInt("stepGoal", 10000),
            s.optInt("lo", 1700), s.optInt("hi", 1850), steps, hours, wh, km, walks, now.hour,
            rest, restDay, walkKcal, walks.size, everyday, workout, digest,
            eat, pro, t?.optInt("carbs") ?: 0, t?.optInt("fat") ?: 0, s.optInt("tPro", 100), s.optInt("tCarbs", 200), s.optInt("tFat", 70),
            meals, week, "${mon.format(f)} – ${mon.plusDays(6).format(f)}", rod, tummy)
    }

    private fun parse(h: String, d: Int) = try { if (Regex("^#[0-9a-fA-F]{6}$").matches(h)) android.graphics.Color.parseColor(h) else d } catch (e: Exception) { d }

    /** Is the gap between eaten and burned healthy? The same rules as the app's In & out page, by goal. */
    fun pace(inK: Double, outK: Double, restK: Double, goal: String, partial: Boolean): Pace {
        val net = inK - outK; val d = -net
        if (partial) return Pace("partial", "Day not over yet", C.FG3)
        if (restK > 0 && inK < restK * 0.95) return Pace("low", "Ate less than resting burn", C.ERR)
        if (goal == "gain") return if (net > 600) Pace("big", "Big surplus", C.AMBER) else if (net >= 200) Pace("ok", "Healthy surplus", C.MINT) else Pace("even", "Not enough to gain", C.SKY)
        if (goal == "maintain") return if (abs(net) <= 250) Pace("ok", "In balance", C.MINT) else if (d > 1000) Pace("toofast", "Too big a deficit", C.ERR)
            else Pace("big", if (net > 0) "Surplus" else "Deficit", C.AMBER)
        return when {
            d > 1000 -> Pace("toofast", "Too big a deficit", C.ERR)
            d > 750 -> Pace("big", "Big deficit", C.AMBER)
            d >= 250 -> Pace("ok", "Healthy deficit", C.MINT)
            d > -250 -> Pace("even", "About even", C.SKY)
            else -> Pace("surplus", "Surplus", C.PINK)
        }
    }
}

/** The app's colours. Every widget is drawn twice, dark and light; the home screen shows the one that
 *  matches the phone's dark/light mode (layout and layout-night), so it switches by itself. */
object C {
    @Volatile var light = false
    private fun t(d: Long, l: Long) = (if (light) l else d).toInt()
    val BG get() = t(0xFF131B1D, 0xFFF6FAFA); val S3 get() = t(0xFF1C2628, 0xFFE6EEEE); val S4 get() = t(0xFF263235, 0xFFD5E1E2)
    val FG get() = t(0xFFEAFEFE, 0xFF0C1A1C); val FG2 get() = t(0xFFA4BEC0, 0xFF3D5154); val FG3 get() = t(0xFF6F888A, 0xFF677B7E); val LINE get() = t(0xFF2B3B3E, 0xFFC5D2D3)
    val MINT get() = t(0xFF5CF2A6, 0xFF00764A); val MINT_C get() = t(0xFF00391F, 0xFFB2F5CF)
    val AMBER get() = t(0xFFFFC247, 0xFFB57700); val AMBER_C get() = t(0xFF463000, 0xFFFFDFA6); val ON_AMBER_C get() = t(0xFFFFE5B0, 0xFF2B1A00); val REST get() = t(0xFF8A6A2C, 0xFFE2C68A)
    val REST_LATER get() = t(0xFF2A2416, 0xFFF3EAD5)
    val VIOLET get() = t(0xFFB9A2FF, 0xFF5B3FD0); val PINK get() = t(0xFFFF6FD1, 0xFFB3207D); val ERR get() = t(0xFFFF6B6B, 0xFFBA1A1A); val SKY get() = t(0xFF7AB8FF, 0xFF1F63B0)
    val BAR get() = t(0xFF3A5154, 0xFFAFC0C1)
    /** a of colour x over black in the dark (the app's color-mix(x, #000)); over white in the light */
    fun dim(x: Int, a: Double): Int {
        val bg = if (light) 255.0 else 0.0
        fun ch(v: Int) = (v * a + bg * (1 - a)).roundToInt().coerceIn(0, 255)
        return (0xFF shl 24) or (ch(x shr 16 and 255) shl 16) or (ch(x shr 8 and 255) shl 8) or ch(x and 255)
    }
    /** In the light: the accent darkened until it reads on white (as the app does) */
    fun onWhite(x: Int): Int {
        if (!light) return x
        val hsv = FloatArray(3); android.graphics.Color.colorToHSV(x, hsv); var c = x
        while (lum(c) > 0.17 && hsv[2] > 0.15f) { hsv[2] -= 0.02f; c = android.graphics.Color.HSVToColor(hsv) }
        return c
    }
    private fun lum(c: Int): Double { fun f(v: Int): Double { val s = v / 255.0; return if (s <= 0.03928) s / 12.92 else Math.pow((s + 0.055) / 1.055, 2.4) }
        return 0.2126 * f(c shr 16 and 255) + 0.7152 * f(c shr 8 and 255) + 0.0722 * f(c and 255) }
}

/** Draws one widget at its size (in dp). Layouts follow the mockups; sizes in between stretch the nearest one. */
class Draw(private val cv: Canvas, private val m: Widgets.Model, private val W0: Float, private val H0: Float, private val radius: Float,
           private val pass: Pass = Pass()) {
    /** What to draw. ALL: the whole widget, still. BASE: the widget without its moving parts (they're listed in parts).
     *  PART: only moving part number `only`, at step t of its loop. For a change of numbers, ALL with fade (how much of a new
     *  meal shows), burst (0–1: the step goal's burst), and pct and lit (Tummy on its way from the old value to the new). */
    class Pass(val mode: Int = ALL, val only: Int = -1, val t: Int = -1, val fade: Float = 1f, val burst: Float = 0f, val pct: Int = -1, val lit: Float = -1f)
    /** A moving part: where it is (dp in the widget) and how many pictures its loop has, 80 ms each (160 when slow) */
    class Part(val x: Float, val y: Float, val w: Float, val h: Float, val steps: Int, val slow: Boolean)
    val parts = ArrayList<Part>()
    /** Did this pass draw anything? (a light that rests between two runs is an empty picture) */
    var painted = false; private set
    private var vis = pass.mode != PART
    private var seq = 0
    private var ga = 1f
    private val p = Paint(Paint.ANTI_ALIAS_FLAG)
    private var W = W0; private var H = H0
    private val acc = C.onWhite(m.accent); private val accC = C.dim(acc, if (C.light) 0.2 else 0.3)

    private fun face(w: Int): Typeface = if (Build.VERSION.SDK_INT >= 28) Typeface.create(Typeface.SANS_SERIF, w, false)
        else Typeface.create(Typeface.SANS_SERIF, if (w >= 600) Typeface.BOLD else Typeface.NORMAL)
    private fun tf(w: Int) = faces.getOrPut(w) { face(w) }

    private fun fmt(n: Int) = String.format(Locale.US, "%,d", n)
    /** 6,240 → 6.2k (rounded down, so it never shows more than you've done) */
    private fun short(n: Int) = if (n < 1000) n.toString() else { val t = floor(n / 100.0) / 10; if (t >= 100) "${t.toInt()}k" else String.format(Locale.US, "%.1fk", t) }

    // ── primitives ──
    private fun seen(): Boolean { if (vis) painted = true; return vis }
    private fun ink(c: Int): Int = if (ga >= 1f) c else (c and 0x00FFFFFF) or (((c ushr 24) * ga).roundToInt() shl 24)
    private inline fun faded(a: Float, draw: () -> Unit) { val was = ga; ga *= a.coerceIn(0f, 1f); draw(); ga = was }
    private fun fill(x: Float, y: Float, w: Float, h: Float, r: Float, color: Int) { if (!seen()) return; p.style = Paint.Style.FILL; p.color = ink(color); p.pathEffect = null; cv.drawRoundRect(RectF(x, y, x + w, y + h), r, r, p) }
    /** Measured once and remembered: a moving part draws the widget over and over */
    private fun width(s: String, size: Float, wt: Int): Float = widths.getOrPut(Triple(s, size, wt)) { if (widths.size > 1500) widths.clear(); p.typeface = tf(wt); p.textSize = size; p.measureText(s) }
    private fun text(s: String, x: Float, y: Float, size: Float, color: Int, wt: Int = 720, align: Paint.Align = Paint.Align.LEFT, maxW: Float = 0f): Float {
        var sz = size
        if (maxW > 0) while (sz > 7 && width(s, sz, wt) > maxW) sz -= 0.5f
        var str = s
        if (maxW > 0 && width(str, sz, wt) > maxW) { while (str.length > 1 && width("$str…", sz, wt) > maxW) str = str.dropLast(1); str = "$str…" }
        if (seen()) { p.style = Paint.Style.FILL; p.color = ink(color); p.typeface = tf(wt); p.textSize = sz; p.textAlign = align; p.pathEffect = null
            cv.drawText(str, x, y, p); p.textAlign = Paint.Align.LEFT }
        return width(str, sz, wt)
    }
    private fun num(s: String, x: Float, y: Float, size: Float, color: Int = C.FG, align: Paint.Align = Paint.Align.LEFT, maxW: Float = 0f) = text(s, x, y, size, color, 850, align, maxW)
    private fun arc(cx: Float, cy: Float, r: Float, f0: Double, f1: Double, color: Int, sw: Float) {
        if (f1 - f0 <= 0.002 || !seen()) return
        p.style = Paint.Style.STROKE; p.strokeWidth = sw; p.strokeCap = Paint.Cap.ROUND; p.color = ink(color); p.pathEffect = null
        cv.drawArc(RectF(cx - r, cy - r, cx + r, cy + r), (-90 + f0 * 360).toFloat(), (min(f1 - f0, 0.999) * 360).toFloat(), false, p)
    }
    /** Material 3 Expressive wavy progress ring, with a gap before the flat track: the wave travels along it. A flat ring has a light running round it. */
    private fun ring(cx: Float, cy: Float, r: Float, f: Double, color: Int, sw: Float, wavy: Boolean) {
        if (!wavy) { flatRing(cx, cy, r, f, color, sw); glint(cx, cy, r, f, sw); return }
        track(cx, cy, r, f, sw)
        if (f <= 0.001) return
        val o = r * 1.05f + sw / 2
        part(cx - o, cy - o, 2 * o, 2 * o, 12) { t ->
            val path = Path(); val n = max(2, (f * 260).toInt()); val amp = r * 0.045f; val waves = 11; val ph = if (t < 0) 0.0 else t / 12.0
            for (i in 0..n) { val u = i.toDouble() / n * f; val a = -PI / 2 + u * 2 * PI; val rr = r + amp * sin((waves * u - ph) * 2 * PI)
                val x = (cx + rr * cos(a)).toFloat(); val y = (cy + rr * sin(a)).toFloat(); if (i == 0) path.moveTo(x, y) else path.lineTo(x, y) }
            p.style = Paint.Style.STROKE; p.strokeWidth = sw; p.strokeCap = Paint.Cap.ROUND; p.strokeJoin = Paint.Join.ROUND; p.color = color; p.pathEffect = null
            if (seen()) cv.drawPath(path, p) }
    }
    private fun track(cx: Float, cy: Float, r: Float, f: Double, sw: Float) {
        val gap = if (f >= 0.999 || f <= 0.001) 0.0 else 0.045
        arc(cx, cy, r, if (f <= 0.001) 0.0 else f + gap, if (f <= 0.001) 1.0 else 1 - gap, C.S4, sw)
    }
    private fun flatRing(cx: Float, cy: Float, r: Float, f: Double, color: Int, sw: Float) { track(cx, cy, r, f, sw); if (f > 0.001) arc(cx, cy, r, 0.0, f, color, sw) }
    /** The app's expressive shapes: polar "cookie" (n bumps) and "flower" outlines */
    private fun shape(cx: Float, cy: Float, R: Float, n: Int, a: Double, color: Int, turn: Double = 0.0) {
        if (!seen()) return
        val path = Path()
        for (i in 0..120) { val t = i * 2 * PI / 120; val r = R * (1 + a * cos(n * t)) / (1 + a)
            val x = (cx + r * cos(t + turn)).toFloat(); val y = (cy + r * sin(t + turn)).toFloat(); if (i == 0) path.moveTo(x, y) else path.lineTo(x, y) }
        path.close(); p.style = Paint.Style.FILL; p.color = ink(color); p.pathEffect = null; cv.drawPath(path, p)
    }
    private fun dot(x: Float, y: Float, r: Float, color: Int) { if (!seen()) return; p.style = Paint.Style.FILL; p.color = ink(color); cv.drawCircle(x, y, r, p) }
    /** A dashed line whose dashes move along slowly (not in a legend) */
    private fun dash(x0: Float, x1: Float, y: Float, color: Int, moves: Boolean = false) {
        val line = { t: Int -> p.style = Paint.Style.STROKE; p.strokeWidth = 1.5f; p.color = color; p.strokeCap = Paint.Cap.BUTT
            p.pathEffect = DashPathEffect(floatArrayOf(4f, 3f), if (t < 0) 0f else -7f * t / 14)
            if (seen()) cv.drawLine(x0, y, x1, y, p); p.pathEffect = null }
        if (moves) part(x0, y - 1.5f, x1 - x0, 3f, 14, slow = true) { line(it) } else line(-1)
    }
    private fun card() = fill(0f, 0f, W, H, radius, C.BG)
    /** Lays the content out in a box of about ref size: scales it down a little or up, keeping proportions. */
    private fun fit(refW: Float, refH: Float) {
        val s = min(W0 / refW, H0 / refH).coerceIn(0.8f, 1.3f)
        cv.scale(s, s); W = W0 / s; H = H0 / s
    }

    // ── moving parts ── (what they look like still is the t < 0 case)
    /** Something that moves inside this box: draw gets the step of its loop, or -1 to draw it still */
    private inline fun part(x: Float, y: Float, w: Float, h: Float, steps: Int, slow: Boolean = false, draw: (Int) -> Unit) {
        val id = seq++; val s = W0 / W
        if (pass.mode == BASE) parts.add(Part((x - 1) * s, (y - 1) * s, (w + 2) * s, (h + 2) * s, steps, slow))
        val was = vis; vis = pass.mode == ALL || (pass.mode == PART && pass.only == id)
        if (vis) draw(if (pass.mode == PART) pass.t else -1)
        vis = was
    }
    /** How far a light is on its way (0–1), or null while it rests before the next run */
    private fun run(t: Int, off: Float): Float? = if (t < 0) null else ((t.toFloat() / LIGHT + 1 - off) % 1f / 0.6f).takeIf { it < 1f }
    private fun light(x: Float, w: Float, u: Float): Shader { val b = max(24f, w * 0.3f); val c = x - b + u * (w + 2 * b); val on = if (C.light) 0x99FFFFFF.toInt() else 0xBFFFFFFF.toInt()
        return LinearGradient(c - b, 0f, c + b, 0f, intArrayOf(0x00FFFFFF, on, 0x00FFFFFF), null, Shader.TileMode.CLAMP) }
    /** A soft light that runs along a bar, then rests */
    private fun sweep(x: Float, y: Float, w: Float, h: Float, off: Float = 0f) {
        if (w < 5f) return
        part(x, y, w, h, LIGHT) { t -> run(t, off)?.let { u -> p.shader = light(x, w, u); fill(x, y, w, h, h / 2, 0xFFFFFFFF.toInt()); p.shader = null } }
    }
    /** The same light round a flat ring */
    private fun glint(cx: Float, cy: Float, r: Float, f: Double, sw: Float, off: Float = 0f) {
        if (f < 0.03) return
        val o = r + sw / 2
        part(cx - o, cy - o, 2 * o, 2 * o, LIGHT) { t -> run(t, off)?.let { u -> val len = 0.07; val c = u * (f + 2 * len) - len
            p.style = Paint.Style.STROKE; p.strokeWidth = sw * 0.9f; p.strokeCap = Paint.Cap.BUTT; p.pathEffect = null
            for (i in 0..13) { val a = c - len + i / 7.0 * len; val b = a + len / 7; if (a < 0 || b > f || !seen()) continue
                p.color = ((190 * sin((i + 0.5) / 14 * PI)).toInt() shl 24) or 0x00FFFFFF
                cv.drawArc(RectF(cx - r, cy - r, cx + r, cy + r), (-90 + a * 360).toFloat(), ((b - a) * 360 + 0.3).toFloat(), false, p) } } }
    }
    /** Text (a meal's name) with the same light passing over it; returns its width */
    private fun shine(s: String, x: Float, y: Float, size: Float, color: Int, wt: Int = 850, maxW: Float = 0f, off: Float = 0.3f): Float {
        val w = text(s, x, y, size, color, wt, maxW = maxW)
        if (w > 5f && ga >= 1f) part(x, y - size, w, size * 1.3f, LIGHT) { t -> run(t, off)?.let { u -> p.shader = light(x, w, u); text(s, x, y, size, 0xFFFFFFFF.toInt(), wt, maxW = maxW); p.shader = null } }
        return w
    }
    /** Breathes: now's bar, today, Tummy's top cell */
    private inline fun glow(x: Float, y: Float, w: Float, h: Float, draw: () -> Unit) =
        part(x, y, w, h, 12, slow = true) { t -> faded(if (t < 0) 1f else 0.675f + 0.325f * cos(t / 12.0 * 2 * PI).toFloat()) { draw() } }
    /** A light that passes over a row of bars, one after the other: i of n is drawn white with this much of it */
    private inline fun wave(x: Float, y: Float, w: Float, h: Float, n: Int, draw: (Int) -> Unit) =
        part(x, y, w, h, LIGHT) { t -> if (t >= 0) for (i in 0 until n) { val u = (t.toFloat() / LIGHT - 0.6f * i / n) / 0.3f
            if (u > 0f && u < 1f) faded(0.5f * sin(u * PI).toFloat()) { draw(i) } } }
    /** A cookie shape that turns by one bump per loop, so it never jumps; what lies on it is drawn by over */
    private inline fun cookie(cx: Float, cy: Float, R: Float, n: Int, a: Double, color: Int, over: () -> Unit = {}) =
        part(cx - R, cy - R, 2 * R, 2 * R, 24, slow = true) { t -> shape(cx, cy, R, n, a, color, if (t < 0) 0.0 else t / 24.0 * 2 * PI / n); over() }
    /** An icon that moves its own way: the shoe steps, the flame flickers, the bolt glows, the cutlery sways */
    private fun mover(d: String, x: Float, y: Float, s: Float, color: Int) {
        if (d == IC_TUMMY) { glow(x, y, s, s) { icon(d, x, y, s, color) }; return }
        val n = if (d == IC_STEPS) 16 else 24; val m = s * 0.2f
        part(x - m, y - m, s + 2 * m, s + 2 * m, n) { t -> if (t < 0) { icon(d, x, y, s, color); return@part }
            val u = { k: Int -> sin(t.toDouble() / k * 2 * PI).toFloat() }
            cv.save()
            if (d == IC_BURN) { cv.translate(x + s / 2, y + s * 0.95f); cv.skew(0.08f * u(24), 0f); cv.scale(1 + 0.05f * u(8), 1 + 0.11f * u(12)); cv.translate(-x - s / 2, -y - s * 0.95f) }
            else cv.rotate((if (d == IC_STEPS) 11f else 8f) * u(n), x + s / 2, y + s * 0.8f)
            icon(d, x, y, s, color); cv.restore() }
    }
    /** The step goal was just reached: one burst behind the number */
    private fun boom(cx: Float, cy: Float, r: Float) { val b = pass.burst; if (b > 0f && b < 1f) faded(0.42f * (1 - b)) { shape(cx, cy, r * 0.86f * (0.35f + 0.65f * min(1f, b * 1.6f)), 9, 0.07, C.MINT) } }

    fun widget(kind: String): String {
        if (!m.ok) { card(); text("Open Yash Fit", W / 2, H / 2 - 2, 13f, C.FG, 820, Paint.Align.CENTER, W - 20)
            text("once to set up", W / 2, H / 2 + 16, 12f, C.FG2, 720, Paint.Align.CENTER, W - 20); return "Open Yash Fit once to set up this widget" }
        if (kind == "dash") return dash()
        val size = when { W0 < 150 && H0 < 150 -> "1"; H0 < 130 -> "w"; W0 < 260 -> "s"; H0 < 270 -> "m"; else -> "l" }
        return when (kind) { "steps" -> steps(size); "burn" -> burn(size); "food" -> food(size); "today" -> today(size); "eat" -> eat(size); "tummy" -> tummy(); else -> io(if (size == "1" || size == "w") "s" else size) }
    }

    // ═══ STEPS ═══
    private fun steps(size: String): String {
        val f = min(1.0, m.steps.toDouble() / m.stepGoal); val met = m.steps >= m.stepGoal; val col = if (met) C.MINT else acc
        val left = max(0, m.stepGoal - m.steps)
        val sub = if (met) "Goal reached" else "${(f * 100).toInt()}% · ${fmt(left)} to go"
        val walksTxt = "${String.format(Locale.US, "%.1f", m.km)} km · ${m.walkN} walk${if (m.walkN == 1) "" else "s"}"
        when (size) {
            "1" -> { val R = min(W, H) / 2 - 1; val cx = W / 2; val cy = H / 2
                cookie(cx, cy, R, 12, 0.05, C.BG) { boom(cx, cy, R * 0.8f); flatRing(cx, cy, R * 0.68f, f, col, R * 0.11f)
                    num(short(m.steps), cx, cy + R * 0.12f, R * 0.46f, C.FG, Paint.Align.CENTER, R * 1.1f)
                    text("steps", cx, cy + R * 0.38f, R * 0.22f, C.FG2, 720, Paint.Align.CENTER) }
                glint(cx, cy, R * 0.68f, f, R * 0.11f) }
            "w" -> { fit(184f, 88f); card(); val d = min(H - 28, 64f); val cx = 12 + d / 2; val cy = H / 2
                cookie(cx, cy, d * 0.25f, 9, 0.08, accC); boom(cx, cy, d / 2); ring(cx, cy, d / 2 - 3, f, col, 5f, false)
                val x = 12 + d + 10; num(fmt(m.steps), x, cy + 2, 26f, C.FG, maxW = W - x - 12); text(sub, x, cy + 20, 11.5f, C.FG2, maxW = W - x - 12) }
            "s" -> { fit(184f, 184f); card(); val d = min(W - 40, H - 52); val cx = W / 2; val cy = 10 + d / 2 + (H - 52 - d) / 2
                boom(cx, cy, d / 2 - 4); ring(cx, cy, d / 2 - 4, f, col, 7f * d / 128, true)
                num(fmt(m.steps), cx, cy + 6, 30f * d / 128, C.FG, Paint.Align.CENTER, d - 30); text("of ${fmt(m.stepGoal)}", cx, cy + 6 + 18 * d / 128, 11f, C.FG2, align = Paint.Align.CENTER)
                text(walksTxt, cx, H - 16, 12f, C.FG2, align = Paint.Align.CENTER, maxW = W - 20) }
            "m" -> { fit(376f, 184f); card(); val d = min(H - 40, 150f); val cx = 14 + d / 2; val cy = H / 2
                boom(cx, cy, d / 2 - 4); ring(cx, cy, d / 2 - 4, f, col, 7f, true)
                num(fmt(m.steps), cx, cy + 6, 30f * d / 128, C.FG, Paint.Align.CENTER, d - 30); text("of ${fmt(m.stepGoal)}", cx, cy + 6 + 18 * d / 128, 11f, C.FG2, align = Paint.Align.CENTER)
                val x = 14 + d + 14; val cw = W - x - 16
                text("Today", x, 30f, 13f, C.FG, 820); text(walksTxt, W - 16, 30f, 11.5f, C.FG2, align = Paint.Align.RIGHT)
                stepBars(x, 44f, cw, H - 44 - 34); hourLabels(x, H - 18, cw, false) }
            else -> { fit(376f, 376f); card(); val pad = 18f; val d = 120f; val cx = pad + d / 2; val cy = pad + d / 2
                boom(cx, cy, d / 2 - 4); ring(cx, cy, d / 2 - 4, f, col, 7f, true)
                num(fmt(m.steps), cx, cy + 6, 28f, C.FG, Paint.Align.CENTER, d - 26); text("of ${fmt(m.stepGoal)}", cx, cy + 22, 11f, C.FG2, align = Paint.Align.CENTER)
                val x = pad + d + 16; var y = pad + 26
                text(if (met) "Goal reached" else "${fmt(left)} to go", x, y, 15f, if (met) C.MINT else C.FG, 850, maxW = W - x - pad)
                for (w in m.walks.take(2)) { y += 22; dot(x + 4, y - 4, 4f, C.MINT); text("${w.first} · ${String.format(Locale.US, "%.1f", w.second)} km", x + 14, y, 12.5f, C.FG, maxW = W - x - pad - 14) }
                y += 22; text("${String.format(Locale.US, "%.1f", m.km)} km in all today", x, y, 12f, C.FG2, maxW = W - x - pad)
                var top = pad + d + 16
                val weekH = 70f; val room = H - pad - top
                val chartH = if (room > 58 + 16 + 14 + weekH) 58f else min(58f, room - 18)
                stepBars(pad, top, W - 2 * pad, chartH); hourLabels(pad, top + chartH + 14, W - 2 * pad, true); top += chartH + 26
                if (H - pad - top >= weekH) { fill(pad, top, W - 2 * pad, 1f, 0f, C.LINE); weekRings(pad, H - pad - 62, W - 2 * pad) }
            }
        }
        return "Steps: ${fmt(m.steps)} of ${fmt(m.stepGoal)}"
    }
    private fun stepBars(x: Float, y: Float, w: Float, h: Float) {
        val mx = max(1, m.hours.maxOrNull() ?: 1); val step = w / 24; val bw = step * 0.62f
        for (i in 0..23) { val fut = i > m.nowH; val bh = if (fut) 3f else max(3f, m.hours[i].toFloat() / mx * h)
            val bar = { fill(x + i * step, y + h - bh, bw, bh, min(bw / 2, 3f), when { i == m.nowH -> acc; i in m.walkHours -> C.MINT; fut -> C.S3; else -> C.BAR }) }
            if (i == m.nowH) glow(x + i * step, y + h - bh, bw, bh) { bar() } else bar() }
    }
    private fun hourLabels(x: Float, y: Float, w: Float, end: Boolean) {
        val l = if (end) listOf("12 AM", "6 AM", "12 PM", "6 PM", "12 AM") else listOf("12 AM", "6 AM", "12 PM", "6 PM")
        val step = w / 24
        l.forEachIndexed { i, s -> val px = x + i * 6 * step; text(s, if (end && i == 4) x + w else px, y, 10f, C.FG2, align = if (end && i == 4) Paint.Align.RIGHT else Paint.Align.LEFT) }
    }
    private fun weekRings(x: Float, y: Float, w: Float) {
        val slot = w / 7
        m.week.forEachIndexed { i, d -> val cx = x + slot * i + slot / 2; val met = d.steps >= m.stepGoal
            val col = if (d.today) acc else if (met) C.MINT else C.FG3
            arc(cx, y + 17, 13f, 0.0, 1.0, C.S4, 4f); if (!d.future && d.steps > 0) arc(cx, y + 17, 13f, 0.0, min(1.0, d.steps.toDouble() / m.stepGoal), col, 4f)
            if (d.today) glint(cx, y + 17, 13f, min(1.0, d.steps.toDouble() / m.stepGoal), 4f, 0.2f)
            text(d.label, cx, y + 47, 10.5f, C.FG2, align = Paint.Align.CENTER)
            text(if (d.future) "" else short(d.steps), cx, y + 61, 11f, if (d.today) acc else if (met) C.MINT else C.FG2, 800, Paint.Align.CENTER) }
    }

    // ═══ CALORIES BURNED ═══
    private fun burn(size: String): String {
        val total = m.out; val more = max(0, m.restDay - m.rest)
        val moreTxt = "+ about ${fmt((more / 10.0).roundToInt() * 10)} more at rest by midnight"
        when (size) {
            "1" -> { val R = min(W, H) / 2 - 1; val cx = W / 2; val cy = H / 2
                cookie(cx, cy, R, 8, 0.12, C.AMBER_C) {
                    num(short(total), cx, cy + R * 0.1f, R * 0.46f, C.ON_AMBER_C, Paint.Align.CENTER, R * 1.3f)
                    text("kcal out", cx, cy + R * 0.38f, R * 0.22f, C.AMBER, 720, Paint.Align.CENTER) } }
            "w" -> { fit(184f, 88f); card(); val d = min(H - 36, 56f); val cx = 12 + d / 2; val cy = H / 2
                cookie(cx, cy, d / 2, 8, 0.12, C.AMBER_C); mover(IC_BURN, cx - d * 0.23f, cy - d * 0.25f, d * 0.46f, C.AMBER)
                val x = 12 + d + 10; num(fmt(total), x, cy, 26f, maxW = W - x - 14); split(x, cy + 10, W - x - 14, 6f) }
            "s" -> { fit(184f, 184f); card(); val pad = 16f
                cookie(pad + 15, pad + 15, 15f, 8, 0.12, C.AMBER_C); mover(IC_BURN, pad + 8, pad + 7.5f, 14f, C.AMBER)
                text("Burned", pad + 38, pad + 20, 13f, C.FG, 820)
                val y = pad + 30 + (H - 184) / 2 + 40
                val w = num(fmt(total), pad, y, 36f, maxW = W - 2 * pad - 30); text("kcal", pad + w + 5, y, 12f, C.FG2)
                split(pad, y + 12, W - 2 * pad, 12f)
                legend(pad, y + 42, C.REST, "${fmt(m.rest)} resting"); legend(pad, y + 60, C.AMBER, "${fmt(m.move)} moving") }
            "m" -> { fit(376f, 184f); card(); val pad = 16f; val lw = 132f
                text("Burned today", pad, pad + 13, 13f, C.FG, 820)
                val w = num(fmt(total), pad, pad + 52, 34f, maxW = lw - 30); text("kcal", pad + w + 4, pad + 52, 12f, C.FG2)
                legend(pad, pad + 76, C.REST, "${fmt(m.rest)} resting"); legend(pad, pad + 94, C.AMBER, "${fmt(m.move)} moving")
                wrap(moreTxt, pad, pad + 118, lw, 11f, C.FG2, 2)
                val x = pad + lw + 16; burnBars(x, pad, W - x - pad, H - 2 * pad - 18); hourLabels(x, H - pad, W - x - pad, false) }
            else -> { fit(376f, 376f); card(); val pad = 18f
                cookie(pad + 22, pad + 22, 22f, 8, 0.12, C.AMBER_C); mover(IC_BURN, pad + 12, pad + 11.5f, 20f, C.AMBER)
                val nw = width(fmt(total), 32f, 850); val kw = width("kcal", 12f, 720)
                num(fmt(total), W - pad - kw - 4, pad + 34, 32f, align = Paint.Align.RIGHT); text("kcal", W - pad, pad + 34, 12f, C.FG2, align = Paint.Align.RIGHT)
                text("Burned today", pad + 56, pad + 18, 14f, C.FG, 820, maxW = W - pad * 2 - 56 - nw - kw - 8)
                text(moreTxt, pad + 56, pad + 36, 11.5f, C.FG2, maxW = W - pad * 2 - 56 - nw - kw - 8)
                var top = pad + 60
                burnBars(pad, top, W - 2 * pad, 64f); hourLabels(pad, top + 78, W - 2 * pad, true); top += 92
                val parts = listOf(Triple("Resting", m.rest, C.REST), Triple("Walks · ${m.walkN}", m.walkKcal, C.AMBER), Triple("Everyday steps", m.everyday, C.AMBER),
                    Triple("Workout", m.workout, if (m.workout > 0) C.AMBER else C.FG3), Triple("Digesting", m.digest, C.AMBER))
                val cw = (W - 2 * pad - 6) / 2; val rh = 28f
                parts.forEachIndexed { i, (l, v, c) -> val cx = pad + (i % 2) * (cw + 6); val cy = top + (i / 2) * (rh + 6)
                    fill(cx, cy, cw, rh, 14f, C.S3); fill(cx + 10, cy + rh / 2 - 4.5f, 9f, 9f, 3f, c)
                    text(l, cx + 26, cy + rh / 2 + 4, 11.5f, C.FG2, maxW = cw - 26 - 46); num(if (v > 0 || l == "Resting") fmt(v) else "—", cx + cw - 10, cy + rh / 2 + 5, 14f, align = Paint.Align.RIGHT) }
                top += 3 * (rh + 6) + 4
                if (H - pad - top >= 72) { fill(pad, top, W - 2 * pad, 1f, 0f, C.LINE); weekBars(pad, H - pad - 70, W - 2 * pad) }
            }
        }
        return "Calories burned today: ${fmt(total)}, ${fmt(m.rest)} resting and ${fmt(m.move)} moving"
    }
    private fun split(x: Float, y: Float, w: Float, h: Float) {
        val tot = max(1, m.out); val rw = (w - 2) * m.rest / tot
        fill(x, y, w, h, h / 2, C.S4); fill(x, y, max(h, rw), h, h / 2, C.REST)
        if (m.move > 0) fill(x + rw + 2, y, max(h, w - rw - 2), h, h / 2, C.AMBER)
        sweep(x, y, w, h)
    }
    private fun legend(x: Float, y: Float, c: Int, s: String) { fill(x, y - 8.5f, 9f, 9f, 3f, c); text(s, x + 15, y, 11.5f, C.FG, 720) }
    private fun wrap(s: String, x: Float, y: Float, w: Float, size: Float, color: Int, lines: Int) {
        val words = s.split(" "); var line = ""; var yy = y; var n = 0
        for (wd in words) { val t = if (line.isEmpty()) wd else "$line $wd"
            if (width(t, size, 720) > w && line.isNotEmpty()) { text(line, x, yy, size, color); yy += size * 1.35f; line = wd; n++; if (n >= lines) return } else line = t }
        if (line.isNotEmpty()) text(line, x, yy, size, color, maxW = w)
    }
    private fun burnBars(x: Float, y: Float, w: Float, h: Float) {
        val restH = m.restDay / 24.0; val perStep = if (m.steps > 0) (m.walkKcal + m.everyday).toDouble() / m.steps else 0.0
        val moves = DoubleArray(24) { m.hours[it] * perStep }; val top = restH + max(1.0, moves.maxOrNull() ?: 1.0)
        val step = w / 24; val bw = step * 0.62f
        for (i in 0..23) { val fut = i > m.nowH; val rh = (restH / top * h).toFloat(); fill(x + i * step, y + h - rh, bw, rh, 2f, if (fut) C.REST_LATER else C.REST)
            if (!fut && moves[i] > 0.5) { val mh = (moves[i] / top * h).toFloat(); val by = y + h - rh - mh - 1.5f
                if (i == m.nowH) glow(x + i * step, by, bw, mh) { fill(x + i * step, by, bw, mh, 2f, C.AMBER) } else fill(x + i * step, by, bw, mh, 2f, C.AMBER) } }
        val rh = (restH / top * h).toFloat()
        if (moves.any { it > 0.5 }) wave(x, y - 1.5f, w, h - rh, 24) { i -> if (i < m.nowH && moves[i] > 0.5) { val mh = (moves[i] / top * h).toFloat(); fill(x + i * step, y + h - rh - mh - 1.5f, bw, mh, 2f, 0xFFFFFFFF.toInt()) } }
    }
    private fun weekBars(x: Float, y: Float, w: Float) {
        val slot = w / 7; val mx = max(1, m.week.maxOf { it.out })
        m.week.forEachIndexed { i, d -> val cx = x + slot * i + slot / 2
            if (!d.future && d.out > 0) { val bh = 40f * d.out / mx; text(short(d.out), cx, y + 10, 10f, C.FG2, 780, Paint.Align.CENTER); if (d.today) glow(cx - 9, y + 54 - bh, 18f, bh) { fill(cx - 9, y + 54 - bh, 18f, bh, 6f, C.AMBER) } else fill(cx - 9, y + 54 - bh, 18f, bh, 6f, C.REST) }
            text(d.label, cx, y + 68, 10.5f, if (d.today) C.AMBER else C.FG2, 780, Paint.Align.CENTER) }
    }

    // ═══ CALORIES EATEN ═══
    private fun food(size: String): String {
        val f = min(1.0, m.eat.toDouble() / m.lo); val over = m.eat > m.hi; val inRange = m.eat >= m.lo && !over
        val col = if (over) C.ERR else if (inRange) C.MINT else acc
        val status = when { m.eat == 0 -> "Nothing logged yet"; m.eat < m.lo -> "${fmt(m.lo - m.eat)} to go"; inRange -> "In range"; else -> "${fmt(m.eat - m.hi)} over" }
        val range = "${fmt(m.lo)}–${fmt(m.hi)}"
        when (size) {
            "1" -> { val R = min(W, H) / 2 - 1; val cx = W / 2; val cy = H / 2
                cookie(cx, cy, R, 9, 0.07, C.BG) { flatRing(cx, cy, R * 0.68f, f, col, R * 0.11f)
                    num(short(m.eat), cx, cy + R * 0.12f, R * 0.46f, C.FG, Paint.Align.CENTER, R * 1.1f)
                    text("of ${short(m.lo)}", cx, cy + R * 0.38f, R * 0.22f, C.FG2, 720, Paint.Align.CENTER) }
                glint(cx, cy, R * 0.68f, f, R * 0.11f) }
            "w" -> { fit(184f, 88f); card(); val d = min(H - 28, 64f); val cx = 12 + d / 2; val cy = H / 2
                cookie(cx, cy, d * 0.25f, 9, 0.08, accC); ring(cx, cy, d / 2 - 3, f, col, 5f, false)
                val x = 12 + d + 10; num(fmt(m.eat), x, cy + 2, 26f, maxW = W - x - 12); text("kcal · $status", x, cy + 20, 11.5f, C.FG2, maxW = W - x - 12) }
            "s" -> { fit(184f, 184f); card(); val d = min(W - 40, H - 52); val cx = W / 2; val cy = 10 + d / 2 + (H - 52 - d) / 2
                ring(cx, cy, d / 2 - 5, f, col, 9f * d / 128, false)
                num(fmt(m.eat), cx, cy + 6, 30f * d / 128, C.FG, Paint.Align.CENTER, d - 30); text("of $range", cx, cy + 6 + 18 * d / 128, 11f, C.FG2, align = Paint.Align.CENTER, maxW = d - 30)
                text(status, cx, H - 16, 12f, if (inRange) C.MINT else if (over) C.ERR else C.FG2, align = Paint.Align.CENTER, maxW = W - 20) }
            "m" -> { fit(376f, 184f); card(); val d = min(H - 40, 150f); val cx = 14 + d / 2; val cy = H / 2
                ring(cx, cy, d / 2 - 5, f, col, 9f, false)
                num(fmt(m.eat), cx, cy + 6, 30f * d / 128, C.FG, Paint.Align.CENTER, d - 30); text(status, cx, cy + 6 + 18 * d / 128, 11f, C.FG2, align = Paint.Align.CENTER, maxW = d - 24)
                val x = 14 + d + 16; val cw = W - x - 18; val gap = (H - 3 * 26) / 4
                macros().forEachIndexed { i, mc -> macroBar(mc, x, gap + i * (26 + gap), cw, 8f, 0.08f * i) } }
            else -> { fit(376f, 376f); card(); val pad = 18f; val d = 96f; val cx = pad + d / 2; val cy = pad + d / 2
                ring(cx, cy, d / 2 - 6, f, col, 8f, false); num("${(m.eat * 100.0 / m.lo).toInt()}%", cx, cy + 5, 15f, C.FG2, Paint.Align.CENTER)
                val x = pad + d + 16
                text("Eaten today", x, pad + 22, 14f, C.FG, 820)
                val w = num(fmt(m.eat), x, pad + 62, 36f, maxW = W - x - pad - 80); text("/ $range kcal", x + w + 5, pad + 62, 12f, C.FG2, maxW = W - x - w - 5 - pad)
                text(status, x, pad + 84, 12f, if (inRange) C.MINT else if (over) C.ERR else C.FG2)
                var top = pad + d + 16; val cw = (W - 2 * pad - 20) / 3
                macros().forEachIndexed { i, mc -> val mx = pad + i * (cw + 10)
                    text(mc.l, mx, top + 12, 11.5f, mc.c, 800)
                    val vw = num(fmt(mc.v), mx, top + 32, 15f); text(" / ${mc.t} g", mx + vw, top + 32, 11.5f, C.FG2, maxW = cw - vw)
                    fill(mx, top + 40, cw, 6f, 3f, C.S4); fill(mx, top + 40, max(6f, cw * min(1f, mc.v.toFloat() / max(1, mc.t))), 6f, 3f, mc.c)
                    if (mc.v > 0) sweep(mx, top + 40, max(6f, cw * min(1f, mc.v.toFloat() / max(1, mc.t))), 6f, 0.08f * i) }
                top += 62; fill(pad, top, W - 2 * pad, 1f, 0f, C.LINE); top += 8
                val rh = min(26f, (H - pad - top) / max(1, m.meals.size))
                m.meals.forEachIndexed { i, (l, what, k) -> val y = top + i * rh + rh / 2 + 5; val none = k < 0
                    text(l, pad, y, 12.5f, if (none) C.FG3 else C.FG, 820, maxW = 70f)
                    text(what, pad + 78, y, 12f, C.FG2, 650, maxW = W - 2 * pad - 78 - 50)
                    num(if (none) "—" else fmt(k), W - pad, y + 1, 14f, if (none) C.FG3 else C.FG, Paint.Align.RIGHT) }
            }
        }
        return "Calories eaten today: ${fmt(m.eat)} of $range, $status"
    }
    private class Mac(val l: String, val v: Int, val t: Int, val c: Int)
    private fun macros() = listOf(Mac("Protein", m.pro, m.tPro, C.VIOLET), Mac("Carbs", m.carbs, m.tCarbs, C.AMBER), Mac("Fat", m.fat, m.tFat, C.PINK))
    private fun macroBar(mc: Mac, x: Float, y: Float, w: Float, h: Float, off: Float) {
        text(mc.l, x, y + 12, 12.5f, mc.c, 800)
        val tw = width(" / ${mc.t} g", 12f, 720); text(" / ${mc.t} g", x + w, y + 12, 12f, C.FG2, align = Paint.Align.RIGHT); num(fmt(mc.v), x + w - tw, y + 12, 13f, align = Paint.Align.RIGHT)
        fill(x, y + 18, w, h, h / 2, C.S4); fill(x, y + 18, max(h, w * min(1f, mc.v.toFloat() / max(1, mc.t))), h, h / 2, mc.c)
        if (mc.v > 0) sweep(x, y + 18, max(h, w * min(1f, mc.v.toFloat() / max(1, mc.t))), h, off)
    }

    // ═══ IN & OUT (this week, like the In & out page) ═══
    private fun io(size: String): String {
        val goal = m.goal
        val logged = m.week.filter { it.logged && !it.future }
        val avgIn = if (logged.isEmpty()) 0.0 else logged.sumOf { it.eat }.toDouble() / logged.size
        val avgOut = if (logged.isEmpty()) 0.0 else logged.sumOf { it.out }.toDouble() / logged.size
        val (pc, paceTxt) = weekPace()
        val net = avgOut - avgIn; val netL = if (net >= 0) "Deficit" else "Surplus"; val netC = if (pc.key == "partial") (if (net >= 0) C.MINT else C.PINK) else pc.color
        if (logged.isEmpty()) {
            fit(184f, 184f); card(); text("In & out · this week", 16f, 28f, 12.5f, C.FG, 820)
            wrap("No food logged this week yet. Days count once you log what you eat.", 16f, 60f, W - 32, 12.5f, C.FG2, 4)
            return "In and out this week: nothing logged yet"
        }
        when (size) {
            "s" -> { fit(184f, 184f); card(); val pad = 16f
                text("In & out · this week", pad, pad + 10, 12.5f, C.FG, 820, maxW = W - 2 * pad)
                val ch = H - 2 * pad - 20 - 40; pairs(pad, pad + 20, W - 2 * pad, ch, 8f, 2f, false)
                val y = H - pad - 6; val nw = num(fmt(abs(net).roundToInt()), pad, y, 28f, netC)
                text("kcal ${netL.lowercase()} a day", pad + nw + 10, y - 15, 10.5f, C.FG2, maxW = W - 2 * pad - nw - 10)
                dot(pad + nw + 14, y - 3, 4.5f, pc.color); text(shortPace(pc), pad + nw + 22, y + 1, 11.5f, pc.color, 820, maxW = W - 2 * pad - nw - 22) }
            "m" -> { fit(376f, 184f); card(); val pad = 15f; val cw = min(W * 0.55f, W - 2 * pad - 150)
                text("In & out · this week", pad, pad + 10, 12.5f, C.FG, 820)
                pairs(pad, pad + 22, cw, H - 2 * pad - 22 - 14, 10f, 2f, true)
                val x = pad + cw + 16; val rw = W - x - pad; var y = (H - 120) / 2 + 14
                for ((l, v, c) in listOf(Triple("Eaten a day", avgIn, acc), Triple("Burned a day", avgOut, C.AMBER), Triple("$netL a day", abs(net), netC))) {
                    text(l, x, y, 11.5f, C.FG2); num(fmt(v.roundToInt()), x + rw, y + 1, 17f, c, Paint.Align.RIGHT); y += 26 }
                fill(x, y - 14, rw, 1f, 0f, C.LINE)
                val lw = text(shortPace(pc), x, y + 6, 12f, pc.color, 820, maxW = rw); text(" · $paceTxt", x + lw, y + 6, 12f, C.FG2, maxW = rw - lw) }
            else -> { fit(376f, 376f); card(); val pad = 17f
                text("In & out", pad, pad + 14, 14f, C.FG, 820); text(m.weekTitle, W - pad, pad + 14, 11.5f, C.FG2, align = Paint.Align.RIGHT)
                val extra = H - 376; pairs(pad, pad + 26, W - 2 * pad, 108f + max(0f, extra * 0.6f), 17f, 3f, true, letters = true)
                var y = pad + 26 + 108 + max(0f, extra * 0.6f) + 32
                // legend
                val items = listOf(Triple("Eaten", acc, 0), Triple("At rest", C.REST, 0), Triple("Moving", C.AMBER, 0), Triple("Resting burn", C.VIOLET, 1))
                var lx = (W - items.sumOf { (l, _, _) -> (width(l, 10.5f, 720) + 28).toDouble() }.toFloat()) / 2
                for ((l, c, k) in items) { if (k == 1) dash(lx, lx + 12, y - 4, c) else fill(lx, y - 8.5f, 9f, 9f, 3f, c); lx += 15 + text(l, lx + 15, y, 10.5f, C.FG2) + 13 }
                y += 16; val cw = (W - 2 * pad) / 3
                for ((i, t) in listOf(Triple("Eaten a day", avgIn, acc), Triple("Burned a day", avgOut, C.AMBER), Triple("$netL a day", abs(net), netC)).withIndex()) {
                    val cx = pad + cw * i + cw / 2; text(t.first, cx, y + 12, 11f, C.FG2, align = Paint.Align.CENTER); num(fmt(t.second.roundToInt()), cx, y + 38, 22f, t.third, Paint.Align.CENTER) }
                y += 52; val ch = H - pad - y
                fill(pad, y, W - 2 * pad, ch, 20f, C.S3)
                cookie(pad + 31, y + ch / 2, 19f, 9, 0.07, C.dim(pc.color, 0.25)) { text(if (pc.key == "ok") "✓" else if (pc.key == "partial") "…" else "!", pad + 31, y + ch / 2 + 6, 17f, pc.color, 900, Paint.Align.CENTER) }
                val tx = pad + 62; val tw = W - pad - 12 - tx
                val lw = text(pc.label, tx, y + ch / 2 - 3, 13f, pc.color, 850, maxW = tw); text(" · $paceTxt", tx + lw, y + ch / 2 - 3, 13f, C.FG, 850, maxW = tw - lw)
                val td = m.week.firstOrNull { it.today }
                if (td != null) text("Today so far: ate ${fmt(td.eat)} · burned ${fmt(td.out)}", tx, y + ch / 2 + 15, 11f, C.FG2, maxW = tw) }
        }
        return "In and out this week: ate ${fmt(avgIn.roundToInt())} and burned ${fmt(avgOut.roundToInt())} kcal a day, ${pc.label}"
    }
    /** How this week is going (its full, logged days): the pace, and "0.59 kg a week down" */
    private fun weekPace(): Pair<Widgets.Pace, String> {
        val full = m.week.filter { it.logged && !it.future && !it.today }
        if (full.isEmpty()) return Widgets.Pace("partial", "Only today so far", C.FG3) to "pace shows after a full day"
        val pc = Widgets.pace(full.sumOf { it.eat }.toDouble() / full.size, full.sumOf { it.out }.toDouble() / full.size, full.sumOf { it.restDay }.toDouble() / full.size, m.goal, false)
        val kgWk = (full.sumOf { it.out } - full.sumOf { it.eat }).toDouble() / full.size * 7 / 7700
        return pc to if (abs(kgWk) < 0.05) "about even" else "${String.format(Locale.US, "%.2f", abs(kgWk))} kg a week ${if (kgWk > 0) "down" else "up"}"
    }
    private fun shortPace(pc: Widgets.Pace) = when (pc.key) { "ok" -> pc.label.substringBefore(" ").let { if (it == "In") "In balance" else it }; "partial" -> "Today only"; else -> pc.label }
    /** Eaten next to burned (resting + moving) for each day of the week, with the eating target and resting line. */
    private fun pairs(x: Float, y: Float, w: Float, h: Float, bw: Float, gap: Float, dots: Boolean, letters: Boolean = false) {
        val foot = (if (dots) 12f else 0f) + (if (letters) 16f else 0f); val ch = h - foot
        val top = max(2500.0, (m.week.maxOfOrNull { max(it.eat, it.out) } ?: 0) * 1.05)
        val yv = { v: Double -> (y + ch - v / top * ch).toFloat() }
        fill(x, yv(m.hi.toDouble()), w, yv(m.lo.toDouble()) - yv(m.hi.toDouble()), 3f, C.dim(acc, 0.22))
        val slot = w / 7; val r = min(bw / 2, 5f)
        m.week.forEachIndexed { i, d -> val c = x + slot * i + slot / 2
            if (!d.future) {
                val low = !d.today && d.logged && d.eat < d.restDay * 0.95
                val bars = { if (d.eat > 0) fill(c - gap / 2 - bw, yv(d.eat.toDouble()), bw, (y + ch) - yv(d.eat.toDouble()), r, if (low) C.ERR else if (d.today) C.dim(acc, 0.5) else acc)
                if (d.out > 0) { val rest = min(d.rest, d.out); val ry = yv(rest.toDouble()); fill(c + gap / 2, ry, bw, (y + ch) - ry, r, C.REST)
                    val mv = d.out - rest; if (mv > 0) { val my = yv(d.out.toDouble()); fill(c + gap / 2, my - 1.5f, bw, ry - my, r, C.AMBER) } } }
                if (d.today && max(d.eat, d.out) > 0) { val ty = yv(max(d.eat, d.out).toDouble()) - 1.5f; glow(c - gap / 2 - bw, ty, 2 * bw + gap, y + ch - ty) { bars() } } else bars()
                if (dots && d.logged) dot(c, y + ch + 7, 3.2f, Widgets.pace(d.eat.toDouble(), d.out.toDouble(), d.restDay.toDouble(), m.goal, d.today).color)
            }
            if (letters) text(d.label, c, y + h - 2, 10.5f, if (d.today) acc else C.FG2, 780, Paint.Align.CENTER) }
        val past = { d: Widgets.Day -> !d.future && !d.today && max(d.eat, d.out) > 0 }
        if (m.week.any(past)) { val ty = yv(m.week.filter(past).maxOf { max(it.eat, it.out) }.toDouble()) - 1.5f
            wave(x, ty, w, y + ch - ty, 7) { i -> val d = m.week[i]; val c = x + slot * i + slot / 2; val rest = yv(min(d.rest, d.out).toDouble()); val my = yv(d.out.toDouble())
                if (past(d)) { if (d.eat > 0) fill(c - gap / 2 - bw, yv(d.eat.toDouble()), bw, y + ch - yv(d.eat.toDouble()), r, 0xFFFFFFFF.toInt())
                    if (d.out > d.rest) fill(c + gap / 2, my - 1.5f, bw, rest - my, r, 0xFFFFFFFF.toInt()) } } }
        val logged = m.week.filter { it.logged && !it.future }
        if (logged.isNotEmpty()) dash(x, x + w, yv(logged.sumOf { it.restDay }.toDouble() / logged.size), C.VIOLET, moves = true)
    }

    // ═══ IN & OUT · TODAY ═══
    /** a horizontal bar of coloured parts (value, colour), on a track, scaled to top */
    private fun hbar(x: Float, y: Float, w: Float, h: Float, parts: List<Pair<Int, Int>>, top: Double, band: Pair<Int, Int>? = null) {
        fill(x, y, w, h, h / 2, C.S4)
        if (band != null) { val a = (band.first / top * w).toFloat(); val b = (band.second / top * w).toFloat(); fill(x + a, y - 2, max(2f, b - a), h + 4, 3f, C.dim(acc, 0.28)) }
        var cx = x; val gap = 2f
        val on = parts.filter { it.first > 0 }
        on.forEachIndexed { i, (v, c) -> val pw = (v / top * w).toFloat(); if (pw < 0.5f) return@forEachIndexed
            fill(cx, y, max(h * 0.6f, pw - (if (i < on.size - 1) gap else 0f)), h, h / 2, c); cx += pw }
        sweep(x, y, min(w, cx - x), h, if (band == null) 0.12f else 0f)
    }
    private val mealCols = listOf(C.AMBER, C.MINT, C.PINK, C.SKY)
    private fun inParts(): List<Pair<Int, Int>> { val ps = m.meals.mapIndexedNotNull { i, (_, _, k) -> if (k > 0) k to mealCols[i % 4] else null }
        val s = ps.sumOf { it.first }; if (s <= 0) return listOf(m.eat to acc)
        var left = m.eat   // while the bar grows to a new meal, the meals fill up in order
        return ps.map { (k, c) -> min(k, left).also { left -= it } to c } + listOf(max(0, m.eat - s) to acc) }
    private fun outParts() = listOf(m.rest to C.VIOLET, m.walkKcal to C.MINT, m.everyday to C.SKY, m.workout to C.AMBER, m.digest to C.PINK)
    private fun leftTxt(): String { val r = m.rod
        return when { r == null -> if (m.eat < m.lo) "Eat ~${fmt((m.lo + m.hi) / 2 - m.eat)} more" else if (m.eat > m.hi) "${fmt(m.eat - m.hi)} over target" else "In range"
            r.over > 0 -> "${fmt(r.over)} kcal over"; r.loLeft > 0 -> "Eat ~${fmt(r.left)} more"; else -> "In range" } }
    private fun proTxt(): String { val r = m.rod ?: return ""; return if (r.pro > 0) "${r.pro} g protein to go" else "Protein done ✓" }
    private fun today(size: String): String {
        val net = m.out - m.eat; val netL = if (net >= 0) "deficit" else "surplus"; val netC = if (net >= 0) (if (net > 1000) C.AMBER else C.MINT) else C.PINK
        val top = max(max(m.out, m.eat), m.hi).toDouble() * 1.06
        val desc = "In and out today: ate ${fmt(m.eat)}, burned ${fmt(m.out)} kcal, ${fmt(abs(net))} $netL. ${leftTxt()}"
        when (size) {
            "1" -> { fit(120f, 120f); card(); val pad = 12f; val bw = W - 2 * pad
                text("Today", pad, pad + 10, 11f, C.FG2, 780)
                hbar(pad, pad + 20, bw, 9f, inParts(), top, m.lo to m.hi); hbar(pad, pad + 35, bw, 9f, outParts(), top)
                num(short(abs(net)), pad, H - pad - 14, 26f, netC, maxW = bw); text("kcal $netL", pad, H - pad, 10.5f, C.FG2, maxW = bw) }
            "w" -> { fit(280f, 100f); card(); val pad = 14f; val bw = W * 0.55f
                text("In & out · today", pad, pad + 10, 12f, C.FG, 820, maxW = bw)
                text("In ${fmt(m.eat)}", pad, pad + 30, 10.5f, C.FG2); hbar(pad, pad + 35, bw, 8f, inParts(), top, m.lo to m.hi)
                text("Out ${fmt(m.out)}", pad, pad + 58, 10.5f, C.FG2); hbar(pad, pad + 63, bw, 8f, outParts(), top)
                val rx = W - pad; num(fmt(abs(net)), rx, pad + 40, 24f, netC, Paint.Align.RIGHT, W - bw - 3 * pad)
                text("kcal $netL", rx, pad + 56, 10.5f, C.FG2, align = Paint.Align.RIGHT); text(leftTxt(), rx, H - pad, 11f, acc, 800, Paint.Align.RIGHT, W - bw - 2.5f * pad) }
            "s" -> { fit(184f, 184f); card(); val pad = 15f; val bw = W - 2 * pad
                text("In & out · today", pad, pad + 10, 12.5f, C.FG, 820, maxW = bw)
                text("Eaten", pad, pad + 34, 11f, C.FG2); num(fmt(m.eat), W - pad, pad + 35, 15f, acc, Paint.Align.RIGHT); hbar(pad, pad + 41, bw, 10f, inParts(), top, m.lo to m.hi)
                text("Burned", pad, pad + 72, 11f, C.FG2); num(fmt(m.out), W - pad, pad + 73, 15f, C.AMBER, Paint.Align.RIGHT); hbar(pad, pad + 79, bw, 10f, outParts(), top)
                val nw = num(fmt(abs(net)), pad, H - pad - 18, 24f, netC); text("kcal $netL", pad + nw + 6, H - pad - 18, 10.5f, C.FG2, maxW = bw - nw - 6)
                text(leftTxt() + (if (m.rod != null && m.rod.pro > 0) " · ${m.rod.pro} g protein" else ""), pad, H - pad, 11.5f, acc, 800, maxW = bw) }
            "m" -> { fit(376f, 184f); card(); val pad = 16f; val lw = W * 0.56f
                text("In & out · today", pad, pad + 10, 12.5f, C.FG, 820)
                text("Eaten", pad, pad + 36, 11f, C.FG2); num(fmt(m.eat), pad + lw, pad + 37, 15f, acc, Paint.Align.RIGHT); hbar(pad, pad + 43, lw, 11f, inParts(), top, m.lo to m.hi)
                text("Burned", pad, pad + 78, 11f, C.FG2); num(fmt(m.out), pad + lw, pad + 79, 15f, C.AMBER, Paint.Align.RIGHT); hbar(pad, pad + 85, lw, 11f, outParts(), top)
                text("target ${fmt(m.lo)}–${fmt(m.hi)} · resting ${fmt(m.restDay)}", pad, H - pad, 10.5f, C.FG3, maxW = lw)
                val x = pad + lw + 18; val rw = W - x - pad
                num(fmt(abs(net)), x, pad + 46, 28f, netC, maxW = rw); text("kcal $netL so far", x, pad + 62, 10.5f, C.FG2, maxW = rw)
                shine(leftTxt(), x, pad + 92, 13f, acc, maxW = rw); text(proTxt(), x, pad + 110, 11f, C.FG2, maxW = rw)
                val nx = m.rod?.meals?.firstOrNull(); if (nx != null) wrapN("${nx.meal}: ${nx.eat}", x, pad + 132, rw, 11f, C.FG, 2) }
            else -> { fit(376f, 376f); card(); val pad = 17f; val bw = W - 2 * pad
                text("In & out · today", pad, pad + 12, 14f, C.FG, 820); text(leftTxt(), W - pad, pad + 12, 12f, acc, 850, Paint.Align.RIGHT, bw * 0.5f)
                text("Eaten", pad, pad + 40, 11f, C.FG2); num(fmt(m.eat), W - pad, pad + 41, 15f, acc, Paint.Align.RIGHT); hbar(pad, pad + 47, bw, 12f, inParts(), top, m.lo to m.hi)
                text("Burned", pad, pad + 80, 11f, C.FG2); num(fmt(m.out), W - pad, pad + 81, 15f, C.AMBER, Paint.Align.RIGHT); hbar(pad, pad + 87, bw, 12f, outParts(), top)
                var y = pad + 128; val cw = bw / 3
                val r = m.rod; val more = r?.let { if (it.over > 0) -it.over else it.left } ?: max(0, (m.lo + m.hi) / 2 - m.eat)
                for ((i, t) in listOf(Triple(netL.replaceFirstChar { it.uppercase() } + " so far", fmt(abs(net)), netC),
                        Triple(if (more < 0) "Over target" else "To eat", fmt(abs(more)), if (more < 0) C.AMBER else acc),
                        Triple("Protein to go", if (r == null) "—" else if (r.pro > 0) "${r.pro} g" else "✓", C.VIOLET)).withIndex()) {
                    val cx = pad + cw * i + cw / 2; text(t.first, cx, y, 11f, C.FG2, align = Paint.Align.CENTER, maxW = cw - 6); num(t.second, cx, y + 24, 20f, t.third, Paint.Align.CENTER, cw - 6) }
                y += 44; fill(pad, y, bw, H - pad - y, 20f, C.S3)
                eatList(pad + 14, y + 22, bw - 28, H - pad - y - 30, 3) }
        }
        return desc
    }

    // ═══ WHAT TO EAT ═══
    /** the coach's meals for the rest of today, or what's next when they aren't up to date */
    private fun eatList(x: Float, y0: Float, w: Float, h: Float, maxMeals: Int): Float {
        val r = m.rod; var y = y0
        if (r == null) { text("Open the app for what to eat next", x, y, 12f, C.FG2, maxW = w); return y + 18 }
        if (r.closed) { text("Kitchen’s closed for today", x, y, 13f, C.FG, 820, maxW = w); text("Water if you’re hungry, and an early night", x, y + 18, 11.5f, C.FG2, maxW = w); return y + 36 }
        if (r.done) { text("All meals logged for today", x, y, 13f, C.FG, 820, maxW = w); return y + 18 }
        if (r.meals.isEmpty()) { text("Next: " + r.next.joinToString(", ") { "${it.first.lowercase()} ~${it.second}" }, x, y, 12.5f, C.FG, 800, maxW = w)
            text("Open the app for the coach’s suggestions", x, y + 18, 11f, C.FG2, maxW = w); return y + 36 }
        val lines = if (h / max(1, min(maxMeals, r.meals.size)) > 80) 3 else 2
        r.meals.take(maxMeals).forEachIndexed { i, ml -> if (y <= y0 + h - 14) faded(pass.fade) {
            val kw = text("${fmt(ml.kcal)} kcal · ${ml.pro} g", x + w, y, 11f, C.FG2, 760, Paint.Align.RIGHT)
            val lw = shine(ml.meal, x, y, 12.5f, acc, maxW = w * 0.5f, off = 0.3f + 0.12f * i)
            if (ml.by.isNotEmpty() && w - lw - kw - 10 > 40) text(" · by ${ml.by}", x + lw, y, 11f, C.FG2, maxW = w - lw - kw - 10)
            y = wrapN(ml.eat, x, y + 17, w, 12f, C.FG, lines) + 24 } }
        if (r.tip.isNotEmpty() && y < y0 + h + 4) text("💡 " + r.tip, x, y - 4, 11f, C.FG2, maxW = w)
        return y
    }
    /** wrap() that says where it ended */
    private fun wrapN(s: String, x: Float, y: Float, w: Float, size: Float, color: Int, lines: Int): Float {
        val words = s.split(" "); var line = ""; var yy = y; var n = 1
        for (wd in words) { val t = if (line.isEmpty()) wd else "$line $wd"
            if (width(t, size, 720) > w && line.isNotEmpty()) { if (n >= lines) { text("$line…", x, yy, size, color, maxW = w); return yy }
                text(line, x, yy, size, color); yy += size * 1.3f; line = wd; n++ } else line = t }
        if (line.isNotEmpty()) text(line, x, yy, size, color, maxW = w)
        return yy
    }
    /** in & out today in one thin strip: eaten over burned, with the numbers */
    private fun strip(x: Float, y: Float, w: Float) {
        val top = max(max(m.out, m.eat), m.hi).toDouble() * 1.06
        hbar(x, y, w, 6f, inParts(), top, m.lo to m.hi); hbar(x, y + 9, w, 6f, outParts(), top)
        val net = m.out - m.eat
        text("${fmt(m.eat)} in · ${fmt(m.out)} out · ${fmt(abs(net))} ${if (net >= 0) "deficit" else "surplus"}", x, y + 29, 10.5f, C.FG2, maxW = w)
    }
    private fun eat(size: String): String {
        val r = m.rod; val first = r?.meals?.firstOrNull()
        val head = when { r == null -> "Eat ~${fmt(max(0, (m.lo + m.hi) / 2 - m.eat))} more"; r.over > 0 -> "${fmt(r.over)} over"; r.loLeft > 0 -> "~${fmt(r.left)} kcal more"; else -> "In range" }
        val desc = "What to eat: $head" + (first?.let { ". ${it.meal}: ${it.eat}" } ?: "")
        when (size) {
            "1" -> { val R = min(W, H) / 2 - 1; val cx = W / 2; val cy = H / 2
                val v = if (r != null && r.over > 0) "+" + short(r.over) else short(r?.left ?: max(0, (m.lo + m.hi) / 2 - m.eat))
                cookie(cx, cy, R, 9, 0.07, C.BG) { num(v, cx, cy + R * 0.2f, R * 0.42f, if (r != null && r.over > 0) C.AMBER else acc, Paint.Align.CENTER, R * 1.2f)
                text(if (r != null && r.over > 0) "over" else "kcal to eat", cx, cy + R * 0.45f, R * 0.18f, C.FG2, 720, Paint.Align.CENTER, R * 1.3f) }
                mover(IC_EAT, cx - R * 0.15f, cy - R * 0.62f, R * 0.3f, C.FG) }
            "w" -> { fit(280f, 100f); card(); val pad = 14f; val bw = W - 2 * pad
                if (first != null) { faded(pass.fade) { shine("${first.meal} · ${head}", pad, pad + 10, 12f, acc, maxW = bw); wrapN(first.eat, pad, pad + 30, bw, 12f, C.FG, 2) } }
                else { text(head, pad, pad + 10, 13f, acc, 850, maxW = bw); eatList(pad, pad + 30, bw, 30f, 1) }
                val top = max(max(m.out, m.eat), m.hi).toDouble() * 1.06
                hbar(pad, H - pad - 13, bw, 5f, inParts(), top, m.lo to m.hi); hbar(pad, H - pad - 5, bw, 5f, outParts(), top) }
            "s" -> { fit(184f, 184f); card(); val pad = 14f; val bw = W - 2 * pad
                text("What to eat", pad, pad + 10, 12.5f, C.FG, 820, maxW = bw * 0.55f); text(head, W - pad, pad + 10, 11.5f, acc, 850, Paint.Align.RIGHT, bw * 0.5f)
                strip(pad, pad + 20, bw)
                eatList(pad, pad + 72, bw, H - pad - 72 - pad, 2) }
            "m" -> { fit(376f, 184f); card(); val pad = 16f; val lw = W * 0.36f
                text("What to eat", pad, pad + 12, 13f, C.FG, 820)
                num(head.replace(" kcal more", ""), pad, pad + 48, 24f, if (r != null && r.over > 0) C.AMBER else acc, maxW = lw)
                text(if (r != null && r.over > 0) "kcal over today" else "kcal more today", pad, pad + 64, 10.5f, C.FG2, maxW = lw)
                text(proTxt(), pad, pad + 84, 11f, C.FG2, maxW = lw)
                strip(pad, H - pad - 44, lw)
                val x = pad + lw + 16; fill(x - 6, pad - 4, W - x - pad + 10, H - 2 * pad + 8, 18f, C.S3)
                eatList(x + 8, pad + 16, W - x - pad - 12, H - 2 * pad - 16, 2) }
            else -> { fit(376f, 376f); card(); val pad = 17f; val bw = W - 2 * pad
                text("What to eat · rest of today", pad, pad + 12, 14f, C.FG, 820, maxW = bw * 0.62f); text(head, W - pad, pad + 12, 12.5f, acc, 850, Paint.Align.RIGHT, bw * 0.38f)
                strip(pad, pad + 24, bw)
                if (r != null && r.head.isNotEmpty()) text(r.head, pad, pad + 86, 12.5f, C.FG, 800, maxW = bw)
                val y = pad + 100; fill(pad, y, bw, H - pad - y, 20f, C.S3)
                eatList(pad + 14, y + 24, bw - 28, H - pad - y - 32, 4) }
        }
        return desc
    }

    // ═══ TUMMY: a pencil cell with 5 slots (about 20% each) that empties as food digests; amber when it's nearly
    // empty, and past 100% the cap band and the + end light up. One widget: the layout follows its shape. ═══
    fun tummyPct(t: Widgets.Tummy): Int {
        if (pass.pct >= 0) return pass.pct
        if (t.last <= 0L || t.full <= 0.0) return 0
        val now = System.currentTimeMillis(); val c = t.curve
        // the app's curve: kcal inside every 15 mins from the last meal (the pace changes with the time of day)
        val k = if (c.isNotEmpty() && now >= t.last) {
            val f = (now - t.last) / 900000.0; val i = f.toInt()
            if (i < c.size - 1) c[i] + (c[i + 1] - c[i]) * (f - i)
            else max(0.0, c[c.size - 1] - t.rate * (now - t.last - (c.size - 1) * 900000.0) / 60000.0)
        } else max(0.0, t.left - t.rate * (now - t.last) / 60000.0)
        return (k * 100 / t.full).roundToInt()
    }
    private fun outline(x: Float, y: Float, w: Float, h: Float, r: Float, color: Int, sw: Float) {
        p.style = Paint.Style.STROKE; p.strokeWidth = sw; p.color = ink(color); p.pathEffect = null
        if (seen()) cv.drawRoundRect(RectF(x + sw / 2, y + sw / 2, x + w - sw / 2, y + h - sw / 2), r, r, p)
    }
    private fun alpha(c: Int, a: Int): Int = (c and 0x00FFFFFF) or (a shl 24)
    /** One of the cell's five slots: the top one that's lit breathes; while Tummy fills up it's lit in part */
    private fun slot(i: Int, lit: Float, x: Float, y: Float, w: Float, h: Float, r: Float, col: Int, standing: Boolean) {
        fill(x, y, w, h, r, C.S4); val f = (lit - i).coerceIn(0f, 1f); if (f <= 0.02f) return
        if (f < 1f) { if (standing) fill(x, y + h * (1 - f), w, h * f, r, col) else fill(x, y, w * f, h, r, col) }
        else if (i == lit.toInt() - 1) glow(x, y, w, h) { fill(x, y, w, h, r, col) } else fill(x, y, w, h, r, col)
    }
    /** The pencil cell at (x, y): len along it, thick across; the + end on top when standing, on the right when lying */
    private fun cell(x: Float, y: Float, len: Float, thick: Float, standing: Boolean, pct: Int) {
        val low = pct <= 20; val col = if (low) C.AMBER else acc; val box = if (low) C.AMBER_C else accC
        val lit = if (pass.lit >= 0) pass.lit else cells(pct).toFloat(); val stuffed = pct > 100
        val nubL = thick * 0.09f + 2f; val nubT = thick * 0.42f; val bodyL = len - nubL; val r = max(3f, thick * 0.2f)
        val pad = max(2.5f, thick * 0.09f); val cap = bodyL * 0.13f; val g = max(1.5f, thick * 0.06f); val sr = max(1.5f, min(4f, thick * 0.08f))
        val sl = (bodyL - 2 * pad - cap - 4 * g) / 5
        if (standing) {
            val by = y + nubL; val nx = x + (thick - nubT) / 2
            fill(nx, y, nubT, nubL + 2f, 2f, if (stuffed) col else box); outline(nx, y, nubT, nubL + 2f, 2f, col, 1.5f)
            fill(x, by, thick, bodyL, r, box); outline(x, by, thick, bodyL, r, col, 1.5f)
            if (stuffed) fill(x + pad, by + pad, thick - 2 * pad, cap - pad - g, sr, alpha(col, 0x99))
            fill(x + 1.5f, by + cap, thick - 3f, 1f, 0f, alpha(col, 0x8C))
            for (i in 0 until 5) { val sy = by + bodyL - pad - (i + 1) * sl - i * g; slot(i, lit, x + pad, sy, thick - 2 * pad, sl, sr, col, true) }
        } else {
            val ny = y + (thick - nubT) / 2
            fill(x + bodyL - 3f, ny, nubL + 3f, nubT, 2f, if (stuffed) col else box); outline(x + bodyL - 3f, ny, nubL + 3f, nubT, 2f, col, 1.5f)
            fill(x, y, bodyL, thick, r, box); outline(x, y, bodyL, thick, r, col, 1.5f)
            if (stuffed) fill(x + bodyL - cap + g, y + pad, cap - pad - g, thick - 2 * pad, sr, alpha(col, 0x99))
            fill(x + bodyL - cap, y + 1.5f, 1f, thick - 3f, 0f, alpha(col, 0x8C))
            for (i in 0 until 5) slot(i, lit, x + pad + i * (sl + g), y + pad, sl, thick - 2 * pad, sr, col, false)
        }
    }
    private fun tummy(): String {
        val t = m.tummy
        if (t == null || !t.on) { card(); text("Tummy is off", W / 2, H / 2 - 2, 13f, C.FG, 820, Paint.Align.CENTER, W - 20)
            text("Settings → Goals", W / 2, H / 2 + 16, 11.5f, C.FG2, 720, Paint.Align.CENTER, W - 20); return "Tummy is off. Turn it on in Settings, Goals." }
        val now = System.currentTimeMillis(); val pct = tummyPct(t); val col = if (pct <= 20) C.AMBER else acc
        val level = when { pct <= 0 -> "Empty"; pct <= 20 -> "Light"; pct <= 60 -> "Half full"; pct <= 100 -> "Full"; else -> "Stuffed" }
        val full = if (pct <= 0) "Empty" else "$pct% full"
        val live = t.until == 0L || now < t.until
        val act = if (live) t.act else ""; val act1 = if (live) t.act1 else ""; val act2 = if (live) t.act2 else ""
        val amber = live && t.rows.firstOrNull()?.third == true; val actCol = if (amber) C.AMBER else C.FG2
        val hungry = when { t.last <= 0L -> "Nothing logged lately"; t.hungryAt in 1..now -> "Likely hungry now"; t.hungry.isNotEmpty() -> "Hungry by ~${t.hungry}"; else -> "" }
        val desc = "Tummy: $full" + (if (act1.isNotEmpty()) ". $act1" else if (hungry.isNotEmpty()) ". $hungry" else "")
        when {
            W0 < 150 && H0 < 150 -> { fit(88f, 88f); card(); val cx = W / 2
                text("Tummy", cx, 22f, 11.5f, C.FG, 820, Paint.Align.CENTER, W - 14)
                cell(cx - 31f, 31f, 62f, 20f, false, pct)
                num(full, cx, 70f, 13f, col, Paint.Align.CENTER, W - 12) }
            W0 < 150 -> { fit(88f, 184f); card(); val cx = W / 2; val len = H - 86f
                text("Tummy", cx, 22f, 11.5f, C.FG, 820, Paint.Align.CENTER, W - 14)
                cell(cx - 15f, 30f, len, 30f, true, pct)
                num(full, cx, 30f + len + 20f, 13f, col, Paint.Align.CENTER, W - 10)
                if (act.isNotEmpty()) text(act, cx, 30f + len + 36f, 11f, actCol, 760, Paint.Align.CENTER, W - 10) }
            H0 < 130 && W0 < 260 -> { fit(184f, 88f); card(); val pad = 14f
                val lw = text("Tummy", pad, 26f, 14f, C.FG, 820, maxW = 70f)
                num(full, W - pad, 26f, 14f, col, Paint.Align.RIGHT, W - 2 * pad - lw - 8)
                cell(pad, 35f, W - 2 * pad, 22f, false, pct)
                text(act1.ifEmpty { hungry }, pad, 75f, 12f, if (act1.isNotEmpty()) actCol else C.FG2, 760, maxW = W - 2 * pad) }
            H0 < 130 -> { fit(376f, 88f); card(); val pad = 16f
                val lw = text("Tummy · ", pad, 30f, 16f, C.FG, 820); val fw = num(full, pad + lw, 30f, 16f, col, maxW = 130f)
                val room = W - 2 * pad - lw - fw - 12
                val both = listOf(act1, act2).filter { it.isNotEmpty() }.joinToString(" · ")
                val right = (if (both.isNotEmpty() && width(both, 12.5f, 760) <= room) both else act1).ifEmpty { hungry }   // never tiny: the first one alone
                text(right, W - pad, 30f, 12.5f, if (act1.isNotEmpty()) actCol else C.FG2, 760, Paint.Align.RIGHT, room)
                cell(pad, 44f, W - 2 * pad, 26f, false, pct) }
            W0 < 260 -> { fit(184f, 184f); card(); val pad = 16f; val len = H - 36f
                cell(pad, 18f, len, 40f, true, pct)
                val x = pad + 56f; val w = W - x - pad
                text("Tummy", x, 34f, 13f, C.FG, 820, maxW = w)
                if (pct > 0) { num("$pct%", x, 70f, 30f, col, maxW = w); text("full", x, 90f, 14f, C.FG, 720, maxW = w) }
                else num("Empty", x, 70f, 24f, col, maxW = w)
                if (act.isNotEmpty()) { text(act, x, 124f, 13.5f, if (amber) C.AMBER else C.FG, 800, maxW = w)
                    if (act2.isNotEmpty() && act2 != act) text(act2, x, 142f, 12f, C.FG2, 650, maxW = w) }
                else if (hungry.isNotEmpty()) wrapN(hungry, x, 124f, w, 12f, C.FG2, 2) }
            else -> { fit(376f, 184f); card(); val pad = 16f; val len = min(H - 36f, 240f)
                cell(pad, 18f, len, 44f, true, pct)
                val x = pad + 60f; val w = W - x - pad
                val lw = text("Tummy · ", x, 38f, 16f, C.FG, 820); num(full, x + lw, 38f, 16f, col, maxW = w - lw)
                text(if (hungry.isNotEmpty()) hungry else level, x, 58f, 12.5f, C.FG2, 650, maxW = w)
                var y = 70f; val rows = if (live) t.rows.take(2) else emptyList(); val two = H > 250; val rh = if (two) 66f else 48f
                for (row in rows) {
                    fill(x, y, w, rh, if (rows.size == 1) 14f else 10f, C.S3)
                    text(row.first, x + 10f, y + 20f, 13.5f, if (row.third) C.AMBER else C.FG, 800, maxW = w - 20f)
                    wrapN(row.second, x + 10f, y + 38f, w - 20f, 11.5f, C.FG2, if (two) 2 else 1)
                    y += rh + 4f }
            }
        }
        return desc
    }

    // ═══ DASHBOARD: the key parts of every widget in one, each number once. Smaller sizes leave parts out instead of
    // shrinking them: 4×4 has everything, 4×3 leaves out the week, 4×2 also protein, carbs and fat, 2×2 has four numbers. ═══
    /** a part you can tap: where it is (dp), the widget kind whose page it opens, and what it says */
    class Zone(val x: Float, val y: Float, val w: Float, val h: Float, val kind: String, val desc: String)
    val zones = ArrayList<Zone>()
    private fun zone(x: Float, y: Float, w: Float, h: Float, kind: String, desc: String) { val s = W0 / W; zones.add(Zone(x * s, y * s, w * s, h * s, kind, desc)) }
    private fun tile(x: Float, y: Float, w: Float, h: Float) = fill(x, y, w, h, 18f, C.S3)

    private fun dash(): String {
        val pad = 10f; val g = 6f
        when {
            H0 < 130 -> { fit(376f, 88f); card(); val cw = (W - 2 * pad - 3 * g) / 4
                for (i in 0..3) dashStat(i, pad + i * (cw + g), pad, cw, H - 2 * pad) }
            W0 < 260 && H0 < 300 -> { fit(184f, 184f); card(); val cw = (W - 2 * pad - g) / 2; val ch = (H - 2 * pad - g) / 2
                for (i in 0..3) dashStat(i, pad + i % 2 * (cw + g), pad + i / 2 * (ch + g), cw, ch) }
            W0 < 260 -> { fit(184f, 376f); card(); val w = W - 2 * pad; val nh = 68f; val th = if (tummyOn) 62f else 0f; val ih = 112f
                val rh = H - 2 * pad - nh - ih - 2 * g - (if (th > 0) th + g else 0f)
                dashSteps(pad, pad, w, rh); var y = pad + rh + g
                dashInOut(pad, y, w, ih, true); y += ih + g
                if (th > 0) { dashTummy(pad, y, w, th, false); y += th + g }
                dashNext(pad, y, w, nh, false) }
            H0 < 230 -> { fit(376f, 184f); card(); val sw = min(H - 2 * pad, 128f); val x = pad + sw + 8; val w = W - pad - x; val bh = 62f; val th = H - 2 * pad - bh - g
                dashSteps(pad, pad, sw, H - 2 * pad)
                dashInOut(x, pad, w, th, th >= 110f)
                val y = pad + th + g; val hw = (w - g) / 2
                if (tummyOn) { dashTummy(x, y, hw, bh, false); dashNext(x + hw + g, y, hw, bh, true) } else dashNext(x, y, w, bh, false) }
            else -> { val all = H0 >= 340; fit(376f, if (all) 376f else 280f); card(); val w = W - 2 * pad
                val mh = 86f; val nh = 58f; val wh = 62f; val th = H - 2 * pad - mh - nh - 2 * g - (if (all) wh + g else 0f)
                val sw = min(th, 134f); dashSteps(pad, pad, sw, th); dashInOut(pad + sw + 8, pad, w - sw - 8, th, true)
                var y = pad + th + g; val hw = (w - g) / 2
                if (tummyOn) { dashTummy(pad, y, hw, mh, true); dashMacros(pad + hw + g, y, hw, mh) } else dashMacros(pad, y, w, mh)
                y += mh + g; dashNext(pad, y, w, nh, false)
                if (all) dashWeek(pad, y + nh + g, w, wh) }
        }
        return "Dashboard. " + zones.joinToString(". ") { it.desc }
    }
    private val tummyOn get() = m.tummy?.on == true
    private val eatCol get() = if (m.eat > m.hi) C.ERR else if (m.eat >= m.lo) C.MINT else acc
    private val stepDesc get() = "${fmt(m.steps)} of ${fmt(m.stepGoal)} steps"

    /** 2×2: one number in its own tile (steps, eaten, burned, tummy; protein when Tummy is off) */
    private fun dashStat(i: Int, x: Float, y: Float, w: Float, h: Float) {
        class S(val icon: String, val col: Int, val v: String, val l: String, val kind: String)
        val s = when (i) {
            0 -> S(IC_STEPS, if (m.steps >= m.stepGoal) C.MINT else acc, fmt(m.steps), "steps", "steps")
            1 -> S(IC_EAT, eatCol, fmt(m.eat), "kcal eaten", "food")
            2 -> S(IC_BURN, C.AMBER, fmt(m.out), "kcal burned", "burn")
            else -> if (tummyOn) { val p = tummyPct(m.tummy!!); S(IC_TUMMY, if (p <= 20) C.AMBER else acc, if (p <= 0) "Empty" else "$p%", if (p <= 0) "tummy" else "tummy full", "tummy") }
                else S(IC_EAT, C.VIOLET, "${m.pro} g", "protein", "food") }
        tile(x, y, w, h); val px = x + 11; val mw = w - 16; val top = y + (h - 56f) / 2
        if (i == 0) boom(px + 8.5f, top + 8.5f, 30f)
        mover(s.icon, px, top, 17f, s.col)
        num(s.v, px, top + 37, 20f, maxW = mw); text(s.l, px, top + 53, 10.5f, C.FG2, maxW = mw)
        zone(x, y, w, h, s.kind, "${s.v} ${s.l}")
    }
    private fun dashSteps(x: Float, y: Float, w: Float, h: Float) {
        val d = min(w, h) - 2; val cx = x + w / 2; val cy = y + h / 2
        boom(cx, cy, d / 2 - d * 0.06f); ring(cx, cy, d / 2 - d * 0.06f, min(1.0, m.steps.toDouble() / m.stepGoal), if (m.steps >= m.stepGoal) C.MINT else acc, d * 0.055f, true)
        num(fmt(m.steps), cx, cy, d * 0.235f, C.FG, Paint.Align.CENTER, d * 0.68f)
        text("of ${fmt(m.stepGoal)}", cx, cy + d * 0.125f, max(9.5f, d * 0.095f), C.FG2, align = Paint.Align.CENTER, maxW = d * 0.6f)
        text("steps", cx, cy + d * 0.23f, max(9.5f, d * 0.095f), C.FG2, align = Paint.Align.CENTER)
        zone(x, y, w, h, "steps", stepDesc)
    }
    /** Eaten against its target and burned (resting + moving) on one scale; the difference on its own line, or beside burned when short */
    private fun dashInOut(x: Float, y: Float, w: Float, h: Float, line: Boolean) {
        tile(x, y, w, h); val px = x + 13; val pw = w - 26; val rx = x + w - 13
        val net = m.out - m.eat; val netL = if (net >= 0) "deficit" else "surplus"; val netC = if (net < 0) C.PINK else if (net > 1000) C.AMBER else C.MINT
        val top = max(max(m.out, m.eat), m.hi).toDouble() * 1.06
        val step = if (line) 36f else 34f; val used = step + 24 + (if (line) 25f else 0f); var by = y + (h - used) / 2 + 12
        var room = pw - text("Eaten", px, by, 11.5f, C.FG2) - 8
        val tgt = " of ${fmt(m.lo)}–${fmt(m.hi)}"; val ew = width(fmt(m.eat), 16f, 850); val tw = width(tgt, 10.5f, 720)
        if (ew + tw <= room) { text(tgt, rx, by, 10.5f, C.FG2, align = Paint.Align.RIGHT); num(fmt(m.eat), rx - tw, by, 16f, eatCol, Paint.Align.RIGHT) }
        else num(fmt(m.eat), rx, by, 16f, eatCol, Paint.Align.RIGHT, room)
        hbar(px, by + 6, pw, 8f, listOf(m.eat to eatCol), top, m.lo to m.hi); by += step
        room = pw - text("Burned", px, by, 11.5f, C.FG2) - 8; var ox = rx
        if (!line) { val s = " · ${fmt(abs(net))} $netL"; if (width(s, 11.5f, 800) + width(fmt(m.out), 16f, 850) <= room) ox -= text(s, rx, by, 11.5f, netC, 800, Paint.Align.RIGHT) }
        num(fmt(m.out), ox, by, 16f, C.AMBER, Paint.Align.RIGHT)
        hbar(px, by + 6, pw, 8f, listOf(m.rest to C.REST, m.move to C.AMBER), top); by += step
        if (line) { val nw = num(fmt(abs(net)), px, by, 20f, netC); text("kcal $netL", px + nw + 5, by, 11f, C.FG2, maxW = pw - nw - 5) }
        zone(x, y, w, h, "today", "Ate ${fmt(m.eat)} of ${fmt(m.lo)} to ${fmt(m.hi)}, burned ${fmt(m.out)} kcal, ${fmt(abs(net))} $netL")
    }
    private fun dashTummy(x: Float, y: Float, w: Float, h: Float, hungry: Boolean) {
        val t = m.tummy!!; val pct = tummyPct(t); val col = if (pct <= 20) C.AMBER else acc; val now = System.currentTimeMillis()
        tile(x, y, w, h); val px = x + 13; val pw = w - 26; val by = y + (h - (if (hungry) 60f else 40f)) / 2 + 12
        val lw = text("Tummy", px, by, 11.5f, C.FG2); val room = pw - lw - 6
        val full = when { pct <= 0 -> "Empty"; width("$pct% full", 15f, 850) <= room -> "$pct% full"; else -> "$pct%" }
        num(full, x + w - 13, by, 15f, col, Paint.Align.RIGHT, room)
        cell(px, by + 8, pw, 20f, false, pct)
        val hs = when { t.last <= 0L -> "Nothing logged lately"; t.hungryAt in 1..now -> "Likely hungry now"; t.hungry.isNotEmpty() -> "Hungry by ~${t.hungry}"; else -> "" }
        if (hungry && hs.isNotEmpty()) text(hs, px, by + 46, 11f, C.FG2, maxW = pw)
        zone(x, y, w, h, "tummy", "Tummy " + (if (pct <= 0) "empty" else "$pct% full") + (if (hs.isNotEmpty()) ", $hs" else ""))
    }
    private fun dashMacros(x: Float, y: Float, w: Float, h: Float) {
        tile(x, y, w, h); val px = x + 13; val pw = w - 26; val rh = (h - 14) / 3
        macros().forEachIndexed { i, mc -> val by = y + 7 + i * rh + 12; val t = " / ${mc.t} g"
            text(mc.l, px, by, 11.5f, mc.c, 800); val tw = text(t, px + pw, by, 10.5f, C.FG2, align = Paint.Align.RIGHT)
            num(fmt(mc.v), px + pw - tw, by, 13f, align = Paint.Align.RIGHT)
            fill(px, by + 4, pw, 4f, 2f, C.S4); if (mc.v > 0) fill(px, by + 4, max(4f, pw * min(1f, mc.v.toFloat() / max(1, mc.t))), 4f, 2f, mc.c)
            if (mc.v > 0) sweep(px, by + 4, max(4f, pw * min(1f, mc.v.toFloat() / max(1, mc.t))), 4f, 0.08f * i) }
        zone(x, y, w, h, "food", macros().joinToString(", ") { "${it.l} ${it.v} of ${it.t} g" })
    }
    /** The next meal: the coach's when it's up to date, otherwise which meal is next and about when */
    private fun dashNext(x: Float, y: Float, w: Float, h: Float, small: Boolean) {
        tile(x, y, w, h); val px = x + 13; val pw = w - 26; val r = m.rod; val ml = r?.meals?.firstOrNull(); val nx = r?.next?.firstOrNull()
        val open = r != null && !r.closed && !r.done
        val name = when { r == null -> "Next meal"; r.closed -> "Kitchen’s closed"; r.done -> "All meals logged"; ml != null -> ml.meal; nx != null -> nx.first; else -> "Next meal" }
        val at = if (!open) "" else if (ml != null) (if (ml.by.isNotEmpty()) "by ${ml.by}" else "") else if (nx != null) "~${nx.second}" else ""
        val amt = if (open && ml != null) "${fmt(ml.kcal)} kcal · ${ml.pro} g" else ""
        val what = when { r == null -> "Open the app for what to eat"; r.closed -> "Water if you’re hungry"; r.done -> "That’s it for today"; ml != null -> ml.eat; else -> "Open the app for what to eat" }
        faded(pass.fade) { if (small) {
            val by = y + (h - (if (open && nx != null && ml == null) 29 else 46)) / 2 + 11
            shine(if (open && (ml != null || nx != null)) "Next: ${name.lowercase()}" else name, px, by, 13f, acc, maxW = pw)
            if (amt.isNotEmpty()) { text(at, px, by + 17, 11f, C.FG2, maxW = pw); text(amt, px, by + 32, 11f, C.FG2, maxW = pw) }
            else if (at.isNotEmpty()) { text(at, px, by + 17, 11f, C.FG2, maxW = pw) } else wrapN(what, px, by + 17, pw, 11f, C.FG2, 2)
        } else {
            val two = width(what, 12.5f, 720) > pw && h >= 64; val by = y + (h - (if (two) 49 else 34)) / 2 + 12
            val lw = shine(name, px, by, 13f, acc, maxW = pw); var room = pw - lw - 8
            if (amt.isNotEmpty() && width(amt, 11f, 760) + width(" · $at", 11f, 720) <= room) room -= text(amt, px + pw, by, 11f, C.FG2, 760, Paint.Align.RIGHT) + 8
            if (at.isNotEmpty() && room > 30) text(" · $at", px + lw, by, 11f, C.FG2, maxW = room)
            wrapN(what, px, by + 18, pw, 12.5f, C.FG, if (two) 2 else 1)
        } }
        zone(x, y, w, h, "eat", listOf(if (open) "Next: $name" else name, at, what).filter { it.isNotEmpty() }.joinToString(", "))
    }
    /** This week: each full day's gap between eaten and burned in the colour of its pace, and how the week is going */
    private fun dashWeek(x: Float, y: Float, w: Float, h: Float) {
        tile(x, y, w, h); val px = x + 13; val base = y + h - 21; val slot = 18f; val bh = h - 32
        val gap = { d: Widgets.Day -> if (d.logged && !d.today && !d.future) abs(d.out - d.eat) else 0 }; val mx = max(500, m.week.maxOf { gap(it) })
        m.week.forEachIndexed { i, d -> val v = gap(d); val b = max(4f, bh * v / mx)
            fill(px + i * slot, base - b, 11f, b, min(4f, b / 2), if (v > 0) Widgets.pace(d.eat.toDouble(), d.out.toDouble(), d.restDay.toDouble(), m.goal, false).color else C.S4)
            text(d.label, px + i * slot + 5.5f, y + h - 9, 9.5f, if (d.today) acc else C.FG2, 780, Paint.Align.CENTER) }
        val past = { i: Int -> gap(m.week[i]) > 0 }
        if (m.week.indices.any(past)) wave(px, base - bh, 7 * slot, bh, 7) { i -> if (past(i)) { val b = max(4f, bh * gap(m.week[i]) / mx); fill(px + i * slot, base - b, 11f, b, min(4f, b / 2), 0xFFFFFFFF.toInt()) } }
        m.week.indexOfFirst { it.today }.let { i -> if (i >= 0) part(px + i * slot, base - 4, 11f, 4f, 12, slow = true) { t -> if (t >= 0) faded(0.5f - 0.5f * cos(t / 12.0 * 2 * PI).toFloat()) { fill(px + i * slot, base - 4, 11f, 4f, 2f, acc) } } }
        val (pc, txt) = weekPace(); val tx = px + 7 * slot + 9; val tw = x + w - 13 - tx; val partial = pc.key == "partial"
        val head = if (partial) "This week" else "${pc.label} this week"
        text(head, tx, y + h / 2 - 4, 13f, if (partial) C.FG else pc.color, 850, maxW = tw)
        val sub = txt.replaceFirstChar { it.uppercase() }; text(sub, tx, y + h / 2 + 14, 11.5f, C.FG2, maxW = tw)
        zone(x, y, w, h, "io", "$head, $txt")
    }
    /** A Material Symbols Rounded icon (24×24 outline) at (x, y), s dp wide */
    private fun icon(d: String, x: Float, y: Float, s: Float, color: Int) {
        if (!seen()) return
        val path = PathParser.createPathFromPathData(d) ?: return
        cv.save(); cv.translate(x, y); cv.scale(s / 24f, s / 24f)
        p.style = Paint.Style.FILL; p.color = ink(color); p.pathEffect = null; cv.drawPath(path, p); cv.restore()
    }
    companion object {
        // drawing happens one widget at a time (Widgets.draw)
        private val faces = HashMap<Int, Typeface>()
        private val widths = HashMap<Triple<String, Float, Int>, Float>()
        const val ALL = 0; const val BASE = 1; const val PART = 2
        /** steps in the loop of a light: about 1.7 s of running and 1.2 s of rest */
        private const val LIGHT = 36
        /** how many of Tummy's five cells are lit */
        fun cells(pct: Int) = if (pct <= 0) 0 else min(5, kotlin.math.ceil(pct / 20.0 - 1e-9).toInt())
        // steps, restaurant, local_fire_department and bolt from src/icons.woff2
        private const val IC_STEPS = "M4.1 8.9Q5.2 8.9 6.3 9.3Q7.3 9.7 8.2 10.5L19.7 21.5H20.4Q20.9 21.5 21.2 21.1Q21.6 20.8 21.6 20.3Q21.6 20 21.5 19.7Q21.5 19.5 21.2 19.2L15.7 13.7L13.6 7.3Q13.6 7.3 13.6 7.3Q13.6 7.3 13.6 7.3L11.4 7.8Q10.2 8.1 9.3 7.4Q8.4 6.7 8.4 5.5V3Q8.4 3 8.4 3Q8.4 3 8.4 3L7.5 2.6Q7.5 2.6 7.5 2.6Q7.5 2.6 7.5 2.6L2.9 8.8Q2.9 8.8 2.9 8.8Q2.9 8.8 2.9 8.9ZM4.1 11.3H2.7Q2.8 11.5 2.9 11.6Q3 11.8 3.2 12L12.9 20.8Q13.3 21.2 13.7 21.3Q14.1 21.5 14.6 21.5H16.2L6.5 12.2Q6 11.7 5.4 11.5Q4.7 11.3 4.1 11.3ZM14.6 23.9Q13.7 23.9 12.8 23.5Q12 23.2 11.3 22.6L1.6 13.7Q0.2 12.5 0 10.7Q-0.1 8.8 1 7.3L5.6 1.1Q6.1 0.5 7 0.2Q7.8 0 8.6 0.4L9.5 0.8Q10.1 1.2 10.4 1.7Q10.8 2.3 10.8 3V5.5L13 5Q13.9 4.7 14.7 5.2Q15.6 5.6 15.9 6.5L17.8 12.4L22.9 17.5Q23.5 18.1 23.7 18.8Q24 19.5 24 20.3Q24 21.8 22.9 22.8Q21.9 23.9 20.4 23.9Z"
        private const val IC_EAT = "M6.6 8.4V1.2Q6.6 0.7 6.9 0.3Q7.3 0 7.8 0Q8.3 0 8.7 0.3Q9 0.7 9 1.2V8.4H10.2V1.2Q10.2 0.7 10.5 0.3Q10.9 0 11.4 0Q11.9 0 12.3 0.3Q12.6 0.7 12.6 1.2V8.4Q12.6 10.1 11.6 11.3Q10.5 12.6 9 13V22.8Q9 23.3 8.7 23.7Q8.3 24 7.8 24Q7.3 24 6.9 23.7Q6.6 23.3 6.6 22.8V13Q5.1 12.6 4 11.3Q3 10.1 3 8.4V1.2Q3 0.7 3.3 0.3Q3.7 0 4.2 0Q4.7 0 5.1 0.3Q5.4 0.7 5.4 1.2V8.4ZM18.6 14.4H16.2Q15.7 14.4 15.3 14.1Q15 13.7 15 13.2V6Q15 3.9 16.5 2Q18.1 0 19.7 0Q20.3 0 20.6 0.4Q21 0.8 21 1.4V22.8Q21 23.3 20.7 23.7Q20.3 24 19.8 24Q19.3 24 18.9 23.7Q18.6 23.3 18.6 22.8Z"
        private const val IC_BURN = "M2.4 13.3Q2.4 9.9 4.4 6.8Q6.4 3.7 9.9 1.3Q10.6 0.9 11.3 1.3Q12 1.7 12 2.5V4.1Q12 5.1 12.7 5.8Q13.4 6.5 14.4 6.5Q14.9 6.5 15.4 6.2Q15.9 6 16.2 5.6Q16.5 5.3 16.8 5.2Q17.2 5.1 17.6 5.4Q19.4 6.7 20.5 8.8Q21.6 10.9 21.6 13.3Q21.6 17.3 18.8 20.1Q16 22.9 12 22.9Q8 22.9 5.2 20.1Q2.4 17.3 2.4 13.3ZM4.8 13.3Q4.8 14.9 5.4 16.3Q6.1 17.7 7.2 18.7Q7.2 18.6 7.2 18.4Q7.2 18.3 7.2 18.2Q7.2 17.2 7.6 16.4Q7.9 15.5 8.6 14.8L12 11.5L15.4 14.8Q16.1 15.5 16.4 16.4Q16.8 17.2 16.8 18.2Q16.8 18.3 16.8 18.4Q16.8 18.6 16.8 18.7Q17.9 17.7 18.6 16.3Q19.2 14.9 19.2 13.3Q19.2 11.8 18.6 10.5Q18.1 9.1 17 8.1Q17 8.1 17 8.1Q17 8.1 17 8.1Q16.4 8.5 15.8 8.7Q15.1 8.9 14.4 8.9Q12.6 8.9 11.2 7.6Q9.8 6.4 9.6 4.6Q9.6 4.6 9.6 4.6Q9.6 4.6 9.6 4.6Q7.3 6.6 6 8.8Q4.8 11.1 4.8 13.3ZM12 14.9 10.3 16.5Q10 16.9 9.8 17.3Q9.6 17.7 9.6 18.2Q9.6 19.1 10.3 19.8Q11 20.5 12 20.5Q13 20.5 13.7 19.8Q14.4 19.1 14.4 18.2Q14.4 17.7 14.2 17.3Q14 16.9 13.7 16.5Z"
        private const val IC_TUMMY = "M10.4 19.4 16.6 12H11.8L12.7 5.1L7.1 13.2H11.3ZM8.5 15.6H4.8Q4.1 15.6 3.8 14.9Q3.4 14.3 3.8 13.7L12.8 0.8Q13.1 0.3 13.6 0.2Q14.1 0 14.6 0.2Q15.1 0.4 15.3 0.8Q15.6 1.3 15.5 1.8L14.5 9.6H19.2Q20 9.6 20.3 10.2Q20.6 10.9 20.1 11.5L10.2 23.4Q9.9 23.7 9.4 23.9Q8.9 24 8.5 23.8Q8 23.6 7.8 23.1Q7.5 22.7 7.6 22.2ZM11.9 12.3Z"
    }
}
