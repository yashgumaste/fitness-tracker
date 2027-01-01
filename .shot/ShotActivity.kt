package com.yashgumaste.fitnesstracker
import android.app.Activity
import android.appwidget.*
import android.content.*
import android.graphics.*
import android.os.*
import android.util.Log
import android.view.*
import android.widget.*
import org.json.*
import java.time.LocalDate
class ShotActivity : Activity() {
    private lateinit var host: AppWidgetHost; private val h = Handler(Looper.getMainLooper()); private lateinit var root: FrameLayout
    private val ids = ArrayList<Int>()
    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
    private fun snap(s: Int): String { val d = LocalDate.now(); val days = JSONObject(); val mon = d.with(java.time.DayOfWeek.MONDAY)
        val W = listOf(listOf(8420,1640,2250,1680), listOf(10640,1560,2380,1690), listOf(7910,1700,2240,1680), listOf(9870,1650,2340,1690), listOf(10120,1700,2280,1685))
        W.forEachIndexed { i, x -> days.put(mon.plusDays(i.toLong()).toString(), JSONObject().put("s", x[0]).put("e", x[1]).put("o", x[2]).put("r", x[3])) }
        val hrs = intArrayOf(0,0,0,0,0,0,300,2100,420,260,180,240,510,390,1280,560,0,0,0,0,0,0,0,0); if (s == 2) hrs[15] += 3790
        val now = System.currentTimeMillis(); val ate = s > 0
        fun ml(a: String, b: String, c: String, k: Int, p: Int) = JSONArray().put(a).put(b).put(c).put(k).put(p)
        val dinner = ml("Dinner","8:30 PM","2 rotis + 1 bowl dal + 1 bowl curd",560,30)
        val rm = JSONArray().apply { if (!ate) put(ml("Snack","6 PM","1 bowl roasted chana + 1 glass buttermilk",260,14)); put(dinner) }
        val eat = if (ate) 920 else 660
        val meals = JSONArray().put(JSONArray(listOf("Breakfast","2 idli, sambar, 1 cup tea",240))).put(JSONArray(listOf("Lunch","2 chapati, 1 bowl dal, salad",420)))
            .put(if (ate) JSONArray(listOf("Snack","Roasted chana, buttermilk",260)) else JSONArray(listOf("Snack","Not logged yet",-1))).put(JSONArray(listOf("Dinner","Not logged yet",-1)))
        val rod = JSONObject().put("left", 1775 - eat).put("loLeft", 1700 - eat).put("over", 0).put("pro", if (ate) 44 else 58).put("done", false).put("closed", false)
            .put("next", JSONArray()).put("head", "Light snack now, a full dinner later").put("tip", "").put("meals", rm)
        val tummy = JSONObject().put("on", true).put("last", now - 3600000).put("left", if (ate) 357 else 247).put("rate", 0.0).put("full", 650).put("hungryAt", now + 7200000).put("hungry", if (ate) "8:10 PM" else "5:50 PM")
            .put("act", "").put("act1", "").put("act2", "").put("rows", JSONArray().put(JSONArray(listOf("Snack at 6 PM","Light, so dinner still fits",0))).put(JSONArray(listOf("Dinner by 8:30 PM","Two hours or more before bed",0)))).put("until", 0)
        val t = JSONObject().put("date", d.toString()).put("steps", hrs.sum()).put("hours", JSONArray(hrs.toList())).put("walkHours", JSONArray(listOf(7,14))).put("walks", JSONArray().put(JSONArray(listOf("Morning walk",1.5))).put(JSONArray(listOf("Afternoon walk",0.9))))
            .put("walkSteps", 3380).put("walkKcal", 230).put("workout", 0).put("eat", eat).put("pro", if (ate) 56 else 42).put("carbs", if (ate) 118 else 86).put("fat", if (ate) 27 else 19).put("meals", meals).put("rod", rod).put("tummy", tummy).put("cheer", JSONObject().put("on", false))
        return JSONObject().put("at", now).put("accent", "#00FFFF").put("goal", "lose").put("stepGoal", 10000).put("lo", 1700).put("hi", 1850).put("kmStep", 0.0007).put("kps", 0.035).put("restDay", 1685).put("tPro", 100).put("tCarbs", 200).put("tFat", 55).put("days", days).put("today", t).toString() }
    private fun put(s: Int, then: () -> Unit) { Motion.seen(this); Widgets.save(this, snap(s)); Thread { val a = SystemClock.elapsedRealtime(); Widgets.refreshAll(applicationContext); Log.i("SHOT", "state $s drawn in ${SystemClock.elapsedRealtime() - a} ms for ${ids.size} widgets"); h.post(then) }.start() }
    private val P = listOf(
        listOf("Dash 18 12 376 376","Dash 18 420 376 280"), listOf("Dash 18 12 376 184","Dash 18 228 184 376","Dash 210 228 184 184","Dash 18 636 376 88"),
        std("Steps"), std("Burn"), std("Food"), std("InToday"), listOf("InOut 18 12 376 376","InOut 18 420 376 184","InOut 18 636 184 184"), std("Eat"), std("Tummy"))
    private fun std(k: String) = listOf("$k 18 12 376 376","$k 18 420 376 184","$k 18 636 184 184","$k 210 636 184 88","$k 210 756 88 88")
    override fun onCreate(b: Bundle?) { super.onCreate(b); window.setFlags(1024, 1024); window.addFlags(128)
        window.attributes = window.attributes.apply { layoutInDisplayCutoutMode = 1 }
        window.decorView.systemUiVisibility = 0x1706
        root = FrameLayout(this).apply { background = android.graphics.drawable.GradientDrawable(android.graphics.drawable.GradientDrawable.Orientation.TL_BR, intArrayOf(0xFF223A4E.toInt(), 0xFF30284C.toInt(), 0xFF4A2C46.toInt())) }
        setContentView(root)
        host = object : AppWidgetHost(applicationContext, 77) { override fun onCreateView(c: Context, id: Int, i: AppWidgetProviderInfo?) = object : AppWidgetHostView(c) { override fun getErrorView(): View { Log.e("SHOT", "ERROR VIEW $id"); return super.getErrorView() } } }
        host.deleteHost(); host.startListening()
        val first = intent.getIntExtra("first", 0); val last = intent.getIntExtra("last", P.size - 1); if (intent.hasExtra("still")) Motion.set(this, false) else Motion.set(this, true)
        h.postDelayed({ page(first, last) }, 1500) }
    private fun page(i: Int, last: Int) { if (i > last) { Log.i("SHOT", "DONE"); return }
        root.removeAllViews(); ids.forEach { host.deleteAppWidgetId(it) }; ids.clear()
        Widgets.save(this, snap(0)); val m = AppWidgetManager.getInstance(this)
        for (e in P[i]) { val (k, x, y, w, hh) = e.split(" "); val id = host.allocateAppWidgetId(); val cn = ComponentName(this, "com.yashgumaste.fitnesstracker.${k}Widget")
            val o = Bundle().apply { putInt("appWidgetMinWidth", w.toInt()); putInt("appWidgetMaxWidth", w.toInt()); putInt("appWidgetMinHeight", hh.toInt()); putInt("appWidgetMaxHeight", hh.toInt()) }
            if (!m.bindAppWidgetIdIfAllowed(id, cn, o)) Log.e("SHOT", "bind refused")
            ids.add(id); val v = host.createView(this, id, m.getAppWidgetInfo(id)); if (i == 0 || i == 6) v.setPadding(dp(8), dp(3), dp(8), dp(12)) else v.setPadding(0, 0, 0, 0)
            root.addView(v, FrameLayout.LayoutParams(dp(w.toInt()), dp(hh.toInt())).apply { leftMargin = dp(x.toInt()) + (root.width - dp(412)) / 2; topMargin = dp(y.toInt()) }) }
        Log.i("SHOT", "PAGE $i")
        // one after the other: still for a while, the snack, then the goal
        h.postDelayed({ put(0) { Log.i("SHOT", "STILL $i"); h.postDelayed({ put(1) { Log.i("SHOT", "SNACK $i"); h.postDelayed({ put(2) { Log.i("SHOT", "GOAL $i"); h.postDelayed({ page(i + 1, last) }, 5000) } }, 5000) } }, 6000) } }, 2500) }
}
