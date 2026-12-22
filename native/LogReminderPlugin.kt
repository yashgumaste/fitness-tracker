package com.yashgumaste.fitnesstracker

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONArray
import org.json.JSONObject

/**
 * Logging reminders: "Good morning, Yash! How did you sleep?" and "Lunch done? Log it".
 * The app writes each message ahead of time (it knows your usual times and yesterday's day) and
 * hands over a list of {at, kind, title, body}. When you log something, the app sends a new list,
 * so a reminder for a meal you already logged is dropped.
 * Tapping a reminder opens the app straight on the right log screen; "Later" asks again in 30 minutes.
 * kind "nudge" is the coach's plan for the day (what to eat before a meal, a brisk walk, a good habit to keep,
 * or "get tomorrow's plan" after dinner): it also carries tag (which nudge), open (what tapping opens) and
 * icon ("meal", "walk", "star", "coach" or "sleep": the nap reminders after a short night).
 */
@CapacitorPlugin(name = "LogReminder")
class LogReminderPlugin : Plugin() {
    private var pending: JSObject? = null
    private val ACTION_EXERCISE = "com.yashgumaste.fitnesstracker.VOICE_START_EXERCISE"
    private val ACTION_FOOD = "com.yashgumaste.fitnesstracker.VOICE_LOG_FOOD"

    override fun load() { check(activity?.intent); try { UpdateCheck.schedule(context) } catch (e: Exception) { } }   // and the "update ready" check

    override fun handleOnNewIntent(intent: Intent) { super.handleOnNewIntent(intent); check(intent) }

    private fun check(i: Intent?) {
        if (i == null) return
        val o = JSObject()
        var k: String
        when (i.action) {
            // Google's voice commands (res/xml/shortcuts.xml, written by scripts/patch-android.cjs).
            // "Start a walk on Yash Fit": a hike if that's what was said, otherwise a walk
            ACTION_EXERCISE -> {
                val ex = i.getStringExtra("lm_exercise") ?: ""
                k = if (Regex("hik|trek|trail|climb", RegexOption.IGNORE_CASE).containsMatchIn(ex)) "hike" else "walk"
            }
            // "Log that I had poha for breakfast on Yash Fit": Log food with it written in (water: the water amounts)
            ACTION_FOOD -> {
                val food = (i.getStringExtra("lm_food") ?: "").trim()
                val meal = i.getStringExtra("lm_meal") ?: ""
                k = if (Regex("^(a |some |\\d+ ?\\w* )?(glass(es)? of )?water$", RegexOption.IGNORE_CASE).matches(food)) "water" else "food-say"
                o.put("text", food)
                listOf("Breakfast", "Lunch", "Dinner", "Snack").firstOrNull { meal.contains(it, true) }?.let { o.put("meal", it) }
            }
            else -> k = i.getStringExtra(Logs.EXTRA_KIND) ?: return
        }
        // handled once (not again when the screen turns or the app comes back)
        i.removeExtra(Logs.EXTRA_KIND); if (i.action == ACTION_EXERCISE || i.action == ACTION_FOOD) i.setAction(Intent.ACTION_MAIN)
        // already recording (the walk's service keeps the app alive): show that walk instead of starting another
        if ((k == "walk" || k == "hike") && WalkState.state != "idle") k = "walk-open"
        o.put("kind", k)
        pending = o
        notifyListeners("open", o, true)
    }

    /** items: [{at: epoch ms, kind: "sleep"|"Breakfast"|"Lunch"|"Snack"|"Dinner", title, body}] */
    @PluginMethod
    fun schedule(call: PluginCall) {
        val items = call.getArray("items") ?: JSArray()
        val list = ArrayList<JSONObject>()
        for (i in 0 until items.length()) list.add(items.getJSONObject(i))
        Logs.setAlarms(context, list)
        val r = JSObject(); r.put("count", list.size); call.resolve(r)
    }

    /** The kind of log screen to open if the app was opened from a reminder (once). */
    @PluginMethod
    fun takeOpen(call: PluginCall) {
        val r = pending ?: JSObject(); pending = null; call.resolve(r)
    }

    /** Clears a reminder that is showing, once its thing has been logged. */
    @PluginMethod
    fun clear(call: PluginCall) {
        val k = call.getString("kind", "") ?: ""
        // "nudge:<tag>" clears one of the coach's nudges
        NotificationManagerCompat.from(context).cancel(if (k.startsWith("nudge:")) Logs.nudgeId(k.removePrefix("nudge:")) else Logs.noteId(k))
        Logs.dropSnooze(context, k)
        call.resolve()
    }

    @PluginMethod
    fun test(call: PluginCall) {
        val o = JSONObject().put("kind", call.getString("kind", "sleep")).put("title", call.getString("title", "Good morning!"))
            .put("body", call.getString("body", "How did you sleep?"))
        val r = JSObject(); r.put("ok", Logs.post(context, o)); call.resolve(r)
    }
}

object Logs {
    const val EXTRA_KIND = "lm_log_kind"
    private const val CHANNEL = "logs"
    private const val ALARM_BASE = 9100
    private const val MAX = 40
    private val KINDS = listOf("sleep", "Breakfast", "Lunch", "Snack", "Dinner", "bedtime")

    fun prefs(c: Context) = c.getSharedPreferences("log_reminder", Context.MODE_PRIVATE)
    fun noteId(kind: String) = 7500 + maxOf(0, KINDS.indexOf(kind))
    fun nudgeId(tag: String) = 7520 + Math.floorMod(tag.hashCode(), 40)
    fun idFor(o: JSONObject) = if (o.optString("kind") == "nudge") nudgeId(o.optString("tag")) else noteId(o.optString("kind"))

    private fun setExact(am: AlarmManager, at: Long, pi: PendingIntent) {
        try {
            if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            else am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        } catch (e: SecurityException) { am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi) }
    }

    fun setAlarms(c: Context, items: List<JSONObject>) {
        val am = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        for (i in 0 until MAX) {
            val pi = PendingIntent.getBroadcast(c, ALARM_BASE + i, Intent(c, LogAlarmReceiver::class.java),
                PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)
            if (pi != null) { am.cancel(pi); pi.cancel() }
        }
        val now = System.currentTimeMillis()
        val future = items.filter { it.optLong("at") > now }.sortedBy { it.optLong("at") }.take(MAX)
        future.forEachIndexed { i, o ->
            val pi = PendingIntent.getBroadcast(c, ALARM_BASE + i, Intent(c, LogAlarmReceiver::class.java).putExtra("slot", i),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            setExact(am, o.optLong("at"), pi)
        }
        prefs(c).edit().putString("items", JSONArray(future).toString()).apply()
    }

    private fun items(c: Context): JSONArray = try { JSONArray(prefs(c).getString("items", "[]")) } catch (e: Exception) { JSONArray() }

    /** After a restart or an app update, put the remaining alarms back. */
    fun reschedule(c: Context) {
        val a = items(c); val list = ArrayList<JSONObject>()
        for (i in 0 until a.length()) list.add(a.getJSONObject(i))
        setAlarms(c, list)
        // a "Later" still to come goes back too; an old one (e.g. yesterday's, left over when the app updated) is dropped,
        // or it would go off straight away
        val s = prefs(c).getString("snooze", null)
        if (s != null) try { val o = JSONObject(s)
            if (fresh(o)) snooze(c, o, maxOf(o.optLong("at"), System.currentTimeMillis() + 5_000L)) else prefs(c).edit().remove("snooze").apply()
        } catch (e: Exception) { prefs(c).edit().remove("snooze").apply() }
    }

    /** A snoozed reminder still worth showing: due in the future or in the last 3 hours, and for today. */
    private fun fresh(o: JSONObject): Boolean {
        val now = System.currentTimeMillis(); val at = o.optLong("at")
        val today = java.time.LocalDate.now().toString(); val day = o.optString("day", today)
        return at > now - 3 * 3600_000L && (day.isEmpty() || day >= today)
    }

    /** Logged it (or cleared it): a pending "Later" for the same thing shouldn't come back. */
    fun dropSnooze(c: Context, k: String) {
        val s = prefs(c).getString("snooze", null) ?: return
        val o = try { JSONObject(s) } catch (e: Exception) { prefs(c).edit().remove("snooze").apply(); return }
        val same = if (k.startsWith("nudge:")) o.optString("tag") == k.removePrefix("nudge:") else o.optString("kind") == k
        if (!same) return
        prefs(c).edit().remove("snooze").apply()
        val pi = PendingIntent.getBroadcast(c, ALARM_BASE + 90, Intent(c, LogAlarmReceiver::class.java),
            PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)
        if (pi != null) { (c.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(pi); pi.cancel() }
    }

    /** An alarm went off: post the reminder that was due (the newest one not later than now). */
    fun fire(c: Context, slot: Int) {
        val a = items(c); val now = System.currentTimeMillis()
        var due: JSONObject? = if (slot in 0 until a.length()) a.getJSONObject(slot) else null
        if (due == null || due.optLong("at") > now + 60_000) {
            due = null
            for (i in 0 until a.length()) { val o = a.getJSONObject(i); if (o.optLong("at") <= now + 60_000) due = o }
        }
        due ?: return
        if (now - due.optLong("at") > 3 * 3600_000L) return     // phone was off for hours: too late to ask
        if (stale(due, now)) return                              // a tip about a time that's already gone
        post(c, due)
    }

    private fun channel(c: Context) {
        val nm = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Logging reminders", NotificationManager.IMPORTANCE_DEFAULT)
                .apply { description = "Morning sleep check-in and meal logging reminders" })
    }

    private fun openApp(c: Context, kind: String): PendingIntent? {
        val i = c.packageManager.getLaunchIntentForPackage(c.packageName) ?: return null
        i.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        i.putExtra(EXTRA_KIND, kind)
        // one request code per thing to open, so two reminders never swap where they lead
        val code = if (kind in KINDS) noteId(kind) else 7600 + Math.floorMod(kind.hashCode(), 300)
        return PendingIntent.getActivity(c, code, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun action(c: Context, o: JSONObject, what: String): PendingIntent =
        PendingIntent.getBroadcast(c, idFor(o) * 10 + (if (what == "later") 1 else 2),
            Intent(c, LogActionReceiver::class.java).putExtra("what", what).putExtra("item", o.toString()),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    fun post(c: Context, o: JSONObject): Boolean {
        if (WalkState.race && WalkState.state != "idle") return false              // no reminders during a race: only the race cues
        channel(c)
        if (!NotificationManagerCompat.from(c).areNotificationsEnabled()) return false
        val kind = o.optString("kind", "sleep"); val bed = kind == "bedtime"; val sleep = kind == "sleep" || bed
        val body = o.optString("body")
        if (kind == "nudge") return postNudge(c, o, body)
        val n = NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(Water.smallIcon(c)).setColor(if (sleep) 0xFFB39DDB.toInt() else 0xFFFFB74D.toInt())
            .setLargeIcon(Water.largeIcon(c, if (sleep) "ic_large_sleep" else "ic_large_meal"))
            .setContentTitle(o.optString("title"))
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(openApp(c, kind))
            .apply {
                // bedtime: nothing to log, just "off to bed" (dismiss) or "later"
                if (bed) addAction(0, "😴 Off to bed", action(c, o, "skip"))
                else addAction(0, if (sleep) "😴 Log sleep" else "🍽️ Log ${kind.lowercase()}", openApp(c, kind))
            }
            .addAction(0, "⏰ Later", action(c, o, "later"))
            .apply { if (kind == "Snack") addAction(0, "No snack", action(c, o, "skip")) }
            .build()
        return try { NotificationManagerCompat.from(c).notify(noteId(kind), n); true } catch (e: SecurityException) { false }
    }

    /** The coach's nudges: a tip before a meal, a brisk walk, a habit to keep, or "get tomorrow's plan". */
    private fun postNudge(c: Context, o: JSONObject, body: String): Boolean {
        val icon = o.optString("icon", "star"); val open = o.optString("open", "home")
        val color = when (icon) { "meal" -> 0xFFFFB74D; "walk" -> 0xFF5CF2A6; "coach" -> 0xFF90CAF9; "sleep" -> 0xFFB39DDB; else -> 0xFFFFD54F }.toInt()
        val n = NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(Water.smallIcon(c)).setColor(color)
            .setLargeIcon(Water.largeIcon(c, "ic_large_$icon"))
            .setContentTitle(o.optString("title"))
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(openApp(c, open))
            .apply {
                when (open) {
                    "walk" -> addAction(0, "🚶 Start walk", openApp(c, "walk"))
                    "coach" -> addAction(0, "🧠 Get my plan", openApp(c, "coach"))
                    "bp" -> addAction(0, "🩺 Log BP", openApp(c, "bp"))
                    "sugar" -> addAction(0, "🩸 Log sugar", openApp(c, "sugar"))
                    "nap" -> addAction(0, "💤 Log nap", openApp(c, "nap"))
                    else -> addAction(0, "👍 Got it", action(c, o, "skip"))
                }
            }
            .addAction(0, "⏰ Later", action(c, o, "later"))
            .apply { if (open == "nap") addAction(0, "No nap", action(c, o, "skip")) }
            .build()
        return try { NotificationManagerCompat.from(c).notify(idFor(o), n); true } catch (e: SecurityException) { false }
    }

    /** "Later": ask again in 30 minutes. */
    fun snooze(c: Context, o: JSONObject, at: Long) {
        val am = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val item = JSONObject(o.toString()).put("at", at)
        prefs(c).edit().putString("snooze", item.toString()).apply()
        val pi = PendingIntent.getBroadcast(c, ALARM_BASE + 90, Intent(c, LogAlarmReceiver::class.java).putExtra("snooze", true),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        setExact(am, at, pi)
    }

    /** A reminder with `until` (a coach's tip about a meal or a time) isn't worth showing after it. */
    fun stale(o: JSONObject, now: Long = System.currentTimeMillis()): Boolean = o.optLong("until", 0L).let { it > 0 && now > it }

    fun fireSnooze(c: Context) {
        val s = prefs(c).getString("snooze", null) ?: return
        prefs(c).edit().remove("snooze").apply()
        try { val o = JSONObject(s); if (fresh(o) && !stale(o)) post(c, o) } catch (e: Exception) { }
    }
}

class LogAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        if (i.getBooleanExtra("snooze", false)) Logs.fireSnooze(c) else Logs.fire(c, i.getIntExtra("slot", -1))
    }
}

class LogActionReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val o = try { JSONObject(i.getStringExtra("item") ?: "{}") } catch (e: Exception) { JSONObject() }
        NotificationManagerCompat.from(c).cancel(Logs.idFor(o))
        if (i.getStringExtra("what") == "later") Logs.snooze(c, o, System.currentTimeMillis() + 30 * 60_000L)
    }
}

class LogBootReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) { Logs.reschedule(c) }
}
