package com.yashgumaste.fitnesstracker

import android.animation.ValueAnimator
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Point
import android.hardware.display.DisplayManager
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import android.view.Display
import android.widget.RemoteViews
import java.nio.ByteBuffer
import java.time.LocalDate
import java.util.Arrays
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt
import org.json.JSONObject

/**
 * Animated widgets. A widget can't run code on the home screen, so what moves is sent along as small pictures:
 *  - the widget is one picture (dark and light, as before), without its moving parts in the phone's current mode;
 *  - each moving part (Draw.part: the wavy ring, a light along a bar, Tummy's top cell…) is a ViewFlipper on top of it
 *    with one small picture per step of its loop. A ViewFlipper stops by itself while the home screen isn't showing;
 *  - when a number has changed, a short run of pictures goes from the old value to the new one, once (a layoutAnimation:
 *    every picture appears after the one before it, and the last is the finished widget with its moving parts).
 * Everything still looks right if a launcher doesn't play them: the last picture is the finished one.
 */
object Motion {
    private const val PREFS = "lm_motion"
    private const val NIAGARA = "bitpit.launcher"
    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    fun on(c: Context) = prefs(c).getBoolean("on", true)
    fun set(c: Context, on: Boolean) { prefs(c).edit().putBoolean("on", on).apply() }

    /** On in Settings, and nothing on the phone asks for stillness (battery saver, "Remove animations"). */
    fun allowed(c: Context): Boolean = on(c) && ValueAnimator.areAnimatorsEnabled() &&
        (c.getSystemService(Context.POWER_SERVICE) as PowerManager).isPowerSaveMode.not() && !oldLayouts(c)

    /** Niagara keeps using the app's old files after an update until the phone restarts, and the layouts of the moving
     *  parts aren't in those: its widgets would show an error. There, wait for a restart after the update that brought them. */
    private fun oldLayouts(c: Context): Boolean = try {
        val pm = c.packageManager
        val home = pm.resolveActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName
        var since = prefs(c).getLong("since", -1)
        if (since < 0) { val i = pm.getPackageInfo(c.packageName, 0); since = if (i.firstInstallTime == i.lastUpdateTime) 0 else System.currentTimeMillis()
            prefs(c).edit().putLong("since", since).apply() }
        home == NIAGARA && System.currentTimeMillis() - SystemClock.elapsedRealtime() < since
    } catch (e: Exception) { false }

    /** The numbers a widget last showed, to move on from */
    class Shown(val date: String, val steps: Int, val eat: Int, val rest: Int, val walk: Int, val everyday: Int, val workout: Int, val digest: Int,
                val pro: Int, val carbs: Int, val fat: Int, val pct: Int, val meal: String) {
        fun json() = JSONObject().put("date", date).put("steps", steps).put("eat", eat).put("rest", rest).put("walk", walk).put("everyday", everyday)
            .put("workout", workout).put("digest", digest).put("pro", pro).put("carbs", carbs).put("fat", fat).put("pct", pct).put("meal", meal).toString()
        companion object {
            fun of(m: Widgets.Model, pct: Int) = Shown(LocalDate.now().toString(), m.steps, m.eat, m.rest, m.walkKcal, m.everyday, m.workout, m.digest, m.pro, m.carbs, m.fat, pct,
                (m.rod?.meals?.firstOrNull()?.let { it.meal + it.eat } ?: m.rod?.next?.firstOrNull()?.first ?: "") + m.rod?.done + m.rod?.closed)
            fun read(s: String?): Shown? = try { s?.let { JSONObject(it) }?.let { o -> Shown(o.getString("date"), o.getInt("steps"), o.getInt("eat"), o.getInt("rest"), o.getInt("walk"),
                o.getInt("everyday"), o.getInt("workout"), o.getInt("digest"), o.getInt("pro"), o.getInt("carbs"), o.getInt("fat"), o.getInt("pct"), o.getString("meal")) } } catch (e: Exception) { null }
        }
    }

    private val sentKeys = HashMap<Int, Int>()

    /** Is the app itself on the screen? Then nobody sees the widgets change, and they keep what they last showed on the home
     *  screen to move on from: log a meal, go home, and the widget moves then. */
    private fun appOpen(): Boolean { val i = ActivityManager.RunningAppProcessInfo(); ActivityManager.getMyMemoryState(i)
        return i.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND }
    /** The app was left: what was sent last is now what the widgets show */
    fun seen(c: Context) { val p = prefs(c); val e = p.edit(); for ((k, v) in p.all) if (k.startsWith("sent") && v is String) e.putString("shown" + k.drop(4), v); e.apply() }
    fun forget(c: Context, ids: IntArray) { val e = prefs(c).edit(); for (id in ids) { sentKeys.remove(id); e.remove("sent$id"); e.remove("shown$id") }; e.apply() }

    /** One widget at one moment: its pictures, and the views that show them. */
    class Face(private val c: Context, private val id: Int, private val kind: String, private val w: Float, private val h: Float, private val m: Widgets.Model) {
        private val dm = c.resources.displayMetrics
        private val night = c.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
        private val radius = (if (Build.VERSION.SDK_INT >= 31) try { c.resources.getDimension(android.R.dimen.system_app_widget_background_radius) / dm.density } catch (e: Exception) { 24f } else 24f).coerceIn(12f, 32f)
        /** pixels per dp of the full pictures: two of them (dark and light) per widget */
        private val k = min(dm.density, sqrt(MAX_PX / (w * h)))
        private var desc = ""; private var zones: List<Draw.Zone> = emptyList()
        private val dark = full(false, k); private val lite = full(true, k)
        private val pct = m.tummy?.takeIf { it.on }?.let { t -> Draw(Canvas(), m, w, h, radius).tummyPct(t) } ?: -1
        private val now = Shown.of(m, pct)
        private val before = Shown.read(prefs(c).getString("shown$id", null))
        private val key = Arrays.hashCode(intArrayOf(hash(dark), hash(lite), if (night) 1 else 0, if (allowed(c)) 1 else 0, w.toInt(), h.toInt()))

        fun changed() = sentKeys[id] != key
        fun sent() { sentKeys[id] = key; prefs(c).edit().putString("sent$id", now.json()).also { if (!appOpen()) it.putString("shown$id", now.json()) }.apply() }

        private fun hash(b: Bitmap): Int { val a = ByteArray(b.byteCount); b.copyPixelsToBuffer(ByteBuffer.wrap(a)); return Arrays.hashCode(a) }

        /** Draws the widget, or the box (dp) of it, at s pixels per dp. Null when nothing was drawn. */
        private fun paint(light: Boolean, s: Float, pass: Draw.Pass, model: Widgets.Model = m, box: FloatArray? = null, seen: (Draw) -> Unit = {}): Bitmap? {
            val x = box?.get(0) ?: 0f; val y = box?.get(1) ?: 0f; val bw = box?.get(2) ?: w; val bh = box?.get(3) ?: h
            val b = Bitmap.createBitmap((bw * s).roundToInt().coerceAtLeast(1), (bh * s).roundToInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
            val cv = Canvas(b); cv.scale(b.width / bw, b.height / bh); cv.translate(-x, -y)
            C.light = light
            val d = Draw(cv, model, w, h, radius, pass)
            try { desc = d.widget(kind) } finally { C.light = false }
            seen(d)
            return if (d.painted) b else { b.recycle(); null }
        }
        private fun full(light: Boolean, s: Float) = paint(light, s, Draw.Pass()) { zones = it.zones }!!
        /** small pictures travel as shared memory, or many of them together would be too much for one message */
        private fun pack(b: Bitmap): Bitmap = if (Build.VERSION.SDK_INT >= 31) b.asShared() else b

        private fun px(v: Float) = (v * dm.density).roundToInt().coerceAtLeast(0)
        private fun pad(rv: RemoteViews, view: Int, b: FloatArray) = rv.setViewPadding(view, px(b[0]), px(b[1]), px(w - b[0] - b[2]), px(h - b[1] - b[3]))
        /** Puts a box (dp) in its place in the picture (see lm_flip in scripts/patch-android.cjs) */
        private fun place(rv: RemoteViews, b: FloatArray) { val (x, y, bw, bh) = b
            rv.setFloat(R.id.lm_box1, "setWeightSum", w / (w - x)); rv.setFloat(R.id.lm_box2, "setWeightSum", max(1f, (w - x) / bw))
            rv.setFloat(R.id.lm_box3, "setWeightSum", h / (h - y)); rv.setFloat(R.id.lm_box4, "setWeightSum", max(1f, (h - y) / bh)) }
        private fun layout(l: Int) = RemoteViews(c.packageName, l)

        fun views(moving: Boolean): RemoteViews {
            val rv = layout(R.layout.lm_widget)
            for (v in intArrayOf(R.id.lm_anim, R.id.lm_anim_l)) rv.removeAllViews(v)
            val text = desc
            var d = dark; var l = lite
            if (moving && m.ok) {
                val light = !night; var parts: List<Draw.Part> = emptyList()
                val base = paint(light, k, Draw.Pass(Draw.BASE)) { parts = it.parts.map { p -> roomy(p) } }
                if (base != null) {
                    val size = Point().also { (c.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager).getDisplay(Display.DEFAULT_DISPLAY).getRealSize(it) }
                    // Android's limit for all the pictures of one widget is 1.5 screens
                    val limit = 6f * size.x * size.y * 0.85f
                    val change = before?.let { change(it, light) }
                    // while the widget moves on from the old numbers, the other mode's picture gives up some sharpness if the room is needed
                    if (change != null && (limit - 2f * base.byteCount) < 4f * change.box[2] * change.box[3] * change.n * 4) {
                        val o = full(!light, k / 2); if (night) l = o else d = o }
                    if (night) d = base else l = base
                    val room = limit - d.byteCount - l.byteCount
                    val live = layout(R.layout.lm_live)
                    addParts(live, parts, light, if (change != null) room * 0.45f else room)
                    val anim = if (night) R.id.lm_anim else R.id.lm_anim_l
                    val stage = layout(R.layout.lm_stage)
                    base.density = 20; stage.setImageViewBitmap(R.id.lm_sizer, base)   // a low density: the sizer is as big as the widget's room lets it be
                    if (change == null || !addChange(stage, change, light, room * 0.55f, live, base, parts)) stage.addView(R.id.lm_stage_in, live)
                    rv.addView(anim, stage)
                }
            }
            rv.setImageViewBitmap(R.id.lm_img, d); rv.setImageViewBitmap(R.id.lm_img_l, l)
            rv.setContentDescription(R.id.lm_img, text); rv.setContentDescription(R.id.lm_img_l, text)
            rv.setOnClickPendingIntent(R.id.lm_root, Widgets.open(c, kind))
            // the Dashboard: a see-through button over each part, which opens that part's page
            rv.removeAllViews(R.id.lm_taps)
            for (z in zones) {
                val b = layout(R.layout.lm_tap)
                pad(b, R.id.lm_tap_pad, floatArrayOf(z.x, z.y, z.w, z.h))
                b.setOnClickPendingIntent(R.id.lm_tap, Widgets.open(c, z.kind))
                b.setContentDescription(R.id.lm_tap, z.desc)
                rv.addView(R.id.lm_taps, b)
            }
            return rv
        }

        /** A part's box, kept inside the widget. Before Android 12 a tiny picture would travel inside the message itself, so it gets see-through room around it. */
        private fun roomy(p: Draw.Part): Draw.Part {
            var y = p.y; var ph = p.h
            if (Build.VERSION.SDK_INT < 31) { val need = 4400f / (p.w * SOFTEST * SOFTEST); if (ph < need) { y -= (need - ph) / 2; ph = need } }
            val x0 = p.x.coerceIn(0f, w - 1); ph = min(ph, h); y = y.coerceIn(0f, h - ph)
            return Draw.Part(x0, y, min(p.w, w - x0), ph, p.steps, p.slow)
        }

        private fun addParts(live: RemoteViews, parts: List<Draw.Part>, light: Boolean, room: Float) {
            val need = parts.sumOf { (it.w * it.h * it.steps * 4).toDouble() }.toFloat()
            if (need <= 0f) return
            val s = min(k, sqrt(room / need))
            parts.forEachIndexed { i, p ->
                val box = floatArrayOf(p.x, p.y, p.w, p.h)
                val flip = layout(if (p.slow) R.layout.lm_flip_slow else R.layout.lm_flip)
                place(flip, box)
                for (t in 0 until p.steps) {
                    val f = layout(R.layout.lm_frame)
                    paint(light, s, Draw.Pass(Draw.PART, i, t), box = box)?.let { f.setImageViewBitmap(R.id.lm_frame, pack(it)) }
                    flip.addView(R.id.lm_flip, f)
                }
                live.addView(R.id.lm_live_parts, flip)
            }
        }

        private class Change(val from: Shown, val box: FloatArray, val n: Int, val burst: Boolean)

        /** What's worth moving for: food, a stretch of steps or Tummy; and only the box of the widget where it shows. */
        private fun change(o: Shown, light: Boolean): Change? {
            if (o.date != now.date || now.steps < o.steps) return null
            if (now.eat == o.eat && now.steps - o.steps < 60 && now.pro == o.pro && now.carbs == o.carbs && now.fat == o.fat && abs(now.pct - o.pct) < 5 && now.workout == o.workout) return null
            val a = paint(light, 1f, step(o, 0f, 0f), m.after(o, 0f)) ?: return null; val b = paint(light, 1f, Draw.Pass()) ?: return null
            val bw = a.width; val pa = IntArray(bw * a.height); val pb = IntArray(bw * a.height)
            a.getPixels(pa, 0, bw, 0, 0, bw, a.height); b.getPixels(pb, 0, bw, 0, 0, bw, a.height)
            var x0 = bw; var x1 = -1; var y0 = a.height; var y1 = -1
            for (i in pa.indices) if (pa[i] != pb[i]) { val x = i % bw; val y = i / bw; x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y) }
            a.recycle(); b.recycle()
            if (x1 < 0) return null
            val burst = o.steps < m.stepGoal && now.steps >= m.stepGoal
            // numbers grow wider on their way, and the ring's wave moves: a little room around it
            val x = max(0f, x0 - 14f); val y = max(0f, y0 - 6f)
            val box = floatArrayOf(x, y, min(w, x1 + 15f) - x, min(h, y1 + 7f) - y)
            return Change(o, box, if (box[2] * box[3] > 60_000) 9 else 16, burst)
        }
        private fun step(o: Shown, f: Float, burst: Float) = Draw.Pass(fade = if (o.meal == now.meal) 1f else f, burst = burst,
            pct = if (pct < 0 || o.pct < 0) -1 else (o.pct + (pct - o.pct) * f).roundToInt(),
            lit = if (pct < 0 || o.pct < 0) -1f else Draw.cells(o.pct).let { it + (Draw.cells(pct) - it) * f })

        /** The run from the old numbers to the new ones, ending in the finished picture with its moving parts. False when there's no room for it. */
        private fun addChange(stage: RemoteViews, ch: Change, light: Boolean, room: Float, live: RemoteViews, base: Bitmap, parts: List<Draw.Part>): Boolean {
            val b = ch.box; val tail = if (ch.burst) 8 else 0
            val s = min(k, sqrt(room / (b[2] * b[3] * 4 * (ch.n + tail))))
            if (s < SOFTEST) return false
            val once = layout(if (ch.n > 9) R.layout.lm_once else R.layout.lm_once_slow)
            // the moving parts are missing from the picture below: they stand still beside the run until it ends
            parts.forEachIndexed { i, p ->
                val box = floatArrayOf(p.x, p.y, p.w, p.h)
                val inside = p.x >= b[0] && p.y >= b[1] && p.x + p.w <= b[0] + b[2] && p.y + p.h <= b[1] + b[3]
                if (!inside) paint(light, s, Draw.Pass(Draw.PART, i, -1), box = box)?.let {
                    val still = layout(R.layout.lm_crop); place(still, box); still.setImageViewBitmap(R.id.lm_crop, pack(it)); once.addView(R.id.lm_from, still) }
            }
            for (i in 0 until ch.n + tail) {
                val x = min(1f, i / (ch.n - 1f)); val f = 1 - (1 - x) * (1 - x) * (1 - x)
                val pic = paint(light, s, step(ch.from, f, if (i >= ch.n) (i - ch.n + 1f) / (tail + 1) else 0f), m.after(ch.from, f), b) ?: continue
                val crop = layout(R.layout.lm_crop); place(crop, b); crop.setImageViewBitmap(R.id.lm_crop, pack(pic))
                once.addView(if (i == 0) R.id.lm_from else R.id.lm_run, crop)
            }
            live.setImageViewBitmap(R.id.lm_live_img, base)
            once.addView(R.id.lm_run, live)
            stage.addView(R.id.lm_stage_in, once)
            return true
        }
    }
    private const val MAX_PX = 1_000_000f
    /** pixels per dp below which a moving picture would look blurred */
    private const val SOFTEST = 0.8f
}
