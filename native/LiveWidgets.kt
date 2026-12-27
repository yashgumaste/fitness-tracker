package com.yashgumaste.fitnesstracker

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Live widgets: a quiet, always-there notification ("2,837 steps · 785 kcal deficit") that keeps a small service
 * running, so every minute the widgets and that notification are redrawn from the same numbers as the app: today's
 * steps from Health Connect (when it allows reading in the background), the phone's own count, and what the app
 * last sent. While it runs, the phone also counts floors (FloorCounter: barometer + steps). On Android 16 the notification can show as a Live Update in the status bar. Off until the person turns it
 * on (in the setup, from the pill when a widget is added, or in Settings); installs that already had it keep it, since
 * the app has always saved the choice here. Google Play expects a health foreground service to be the person's choice.
 */
object Live {
    private const val PREFS = "lm_live"
    const val CHANNEL = "live"
    const val NOTE_ID = 7800
    fun on(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("on", false)
    fun set(c: Context, on: Boolean) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("on", on).apply()
        if (on) start(c) else c.stopService(Intent(c, LiveService::class.java))
    }
    fun start(c: Context) {
        if (!on(c)) return
        try {
            val i = Intent(c, LiveService::class.java)
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i) else c.startService(i)
        } catch (e: Exception) { }                 // Android may refuse while the app is in the background; the next open retries
    }

    private fun fmt(n: Int) = String.format(Locale.US, "%,d", n)
    fun note(c: Context): android.app.Notification {
        val nm = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Live steps & widgets", NotificationManager.IMPORTANCE_LOW)
                .apply { description = "Today's steps and calories, kept up to date along with the home-screen widgets"; setShowBadge(false) })
        val m = try { Widgets.model(c) } catch (e: Exception) { null }
        val title: String; val text: String; var chip = ""
        if (m == null || !m.ok) { title = "Yash Fit"; text = "Open the app once to start" }
        else {
            val gap = m.eat - m.out
            title = "${fmt(m.steps)} steps · ${fmt(kotlin.math.abs(gap))} kcal ${if (gap <= 0) "deficit" else "surplus"}"
            text = "${fmt(m.eat)} eaten · ${fmt(m.out)} burned · updated ${SimpleDateFormat("h:mm a", Locale.ENGLISH).format(Date())}"
            chip = if (m.steps >= 1000) String.format(Locale.US, "%.1fk", m.steps / 1000.0) else m.steps.toString()
        }
        val open = c.packageManager.getLaunchIntentForPackage(c.packageName)?.apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP; putExtra(Logs.EXTRA_KIND, "home") }
        val pi = if (open != null) PendingIntent.getActivity(c, NOTE_ID, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE) else null
        // Android 16 "Live Update": ask for the promoted (status bar chip) look; older phones ignore these
        val extras = Bundle().apply { putBoolean("android.requestPromotedOngoing", true); if (chip.isNotEmpty()) putString("android.shortCriticalText", "$chip steps") }
        return NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(Water.smallIcon(c)).setColor(0xFF5CF2A6.toInt())
            .setContentTitle(title).setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setOngoing(true).setOnlyAlertOnce(true).setSilent(true).setShowWhen(false)
            .setCategory(NotificationCompat.CATEGORY_STATUS).setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .addExtras(extras).setContentIntent(pi)
            .build()
    }
}

class LiveService : Service() {
    private val handler = Handler(Looper.getMainLooper())
    private val scope = CoroutineScope(Dispatchers.Default + SupervisorJob())
    private val tick = object : Runnable { override fun run() {
        scope.launch {
            try { FloorCounter.tick() } catch (e: Exception) { }                       // floors: barometer + steps
            try { Widgets.readSteps(applicationContext) } catch (e: Exception) { }      // Health Connect, as the app reads it
            // nobody sees them while the screen is off: they catch up as it turns on
            try { if ((getSystemService(Context.POWER_SERVICE) as PowerManager).isInteractive) Widgets.refreshAll(applicationContext) } catch (e: Exception) { }
            try { (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(Live.NOTE_ID, Live.note(applicationContext)) } catch (e: Exception) { }
            try { Cheer.check(applicationContext) } catch (e: Exception) { }
        }
        handler.postDelayed(this, 60_000) } }

    private val screenOn = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { handler.removeCallbacks(tick); handler.post(tick) } }
    override fun onCreate() { super.onCreate(); registerReceiver(screenOn, IntentFilter(Intent.ACTION_SCREEN_ON)) }
    override fun onBind(i: Intent?): IBinder? = null
    override fun onStartCommand(i: Intent?, flags: Int, startId: Int): Int {
        if (!Live.on(this)) { stopSelf(); return START_NOT_STICKY }
        val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH else 0
        try { ServiceCompat.startForeground(this, Live.NOTE_ID, Live.note(this), type) } catch (e: Exception) { stopSelf(); return START_NOT_STICKY }
        try { FloorCounter.start(applicationContext) } catch (e: Exception) { }
        handler.removeCallbacks(tick); handler.post(tick)
        return START_STICKY
    }
    override fun onDestroy() { try { unregisterReceiver(screenOn) } catch (e: Exception) { }; try { FloorCounter.stop() } catch (e: Exception) { }; handler.removeCallbacks(tick); scope.cancel(); super.onDestroy() }
}

/** After a restart or an app update: start the live notification again (if it's on). */
class LiveBootReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) { Live.start(c) }
}

/**
 * Cheers: a notification when today's steps reach the goal, and "Most steps in 30 days" (and so on) when they beat
 * your best of that stretch. The app sends the goal and the bests to beat with the widgets' numbers
 * (today.cheer = {on, rec: [[days, best], …] (days -1 = ever), told: {goal, rec}}); this checks them each time the
 * steps are read in the background (Live widgets every minute, the widgets every 15). Once a day each; a bigger
 * record later the same day replaces the first one quietly. The app shows its own trophy when you're in it.
 */
object Cheer {
    const val CHANNEL = "cheers2"; private const val ID_GOAL = 7810; private const val ID_REC = 7811; private const val PREFS = "lm_cheer"
    private fun fmt(n: Int) = String.format(Locale.US, "%,d", n)
    fun recName(days: Int) = when { days < 0 -> "Your most steps ever"; days >= 365 -> "Most steps in a year"; else -> "Most steps in $days days" }

    fun check(c: Context) {
        val ch = try { Widgets.todayJson(c)?.optJSONObject("cheer") } catch (e: Exception) { null } ?: return
        if (!ch.optBoolean("on", true)) return
        val m = try { Widgets.model(c) } catch (e: Exception) { null } ?: return
        if (!m.ok) return
        val today = java.time.LocalDate.now().toString()
        val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (p.getString("date", "") != today) p.edit().putString("date", today).putBoolean("goal", false).putInt("rec", 0).apply()
        val told = ch.optJSONObject("told")
        if (m.steps >= m.stepGoal && m.stepGoal > 0 && !p.getBoolean("goal", false) && told?.optBoolean("goal") != true) {
            if (post(c, ID_GOAL, "🏆 Step goal reached!", "${fmt(m.steps)} steps today: your ${fmt(m.stepGoal)} goal is done. Well walked!", false))
                p.edit().putBoolean("goal", true).apply()
        }
        // the biggest record beaten: rank by days, "ever" (-1) on top
        val rank = { d: Int -> if (d < 0) 100000 else d }
        var best = 0; var bestMax = 0
        ch.optJSONArray("rec")?.let { a -> for (i in 0 until a.length()) a.optJSONArray(i)?.let { r ->
            val d = r.optInt(0); val mx = r.optInt(1)
            if (m.steps > mx && m.steps >= 3000 && (best == 0 || rank(d) > rank(best))) { best = d; bestMax = mx } } }
        val prevRec = p.getInt("rec", 0); val appRec = told?.optInt("rec", 0) ?: 0
        val had = maxOf(if (prevRec != 0) rank(prevRec) else 0, if (appRec != 0) rank(appRec) else 0)
        if (best != 0 && rank(best) > had) {
            if (post(c, ID_REC, "🏅 ${recName(best)}!", "${fmt(m.steps)} steps today, past your best of ${fmt(bestMax)}${if (best > 0) " in the last $best days" else ""}.", had > 0))
                p.edit().putInt("rec", best).apply()
        }
    }

    private fun post(c: Context, id: Int, title: String, text: String, quiet: Boolean): Boolean {
        val nm = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            val ch = NotificationChannel(CHANNEL, "Goals & records", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "A cheer when you reach your step goal or set a record"
                val snd = c.resources.getIdentifier("lm_cheer", "raw", c.packageName)
                if (snd != 0) setSound(android.net.Uri.parse("android.resource://${c.packageName}/$snd"),
                    android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION).setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                enableVibration(true); vibrationPattern = longArrayOf(0, 40, 70, 40, 70, 160)
            }
            nm.createNotificationChannel(ch)
        }
        if (!androidx.core.app.NotificationManagerCompat.from(c).areNotificationsEnabled()) return false
        val open = c.packageManager.getLaunchIntentForPackage(c.packageName)?.apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP; putExtra(Logs.EXTRA_KIND, "cheer") }
        val pi = if (open != null) PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE) else null
        val n = NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(Water.smallIcon(c)).setColor(0xFFFFC247.toInt())
            .setContentTitle(title).setContentText(text).setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setAutoCancel(true).setOnlyAlertOnce(quiet).setSilent(quiet).setContentIntent(pi).build()
        return try { nm.notify(id, n); true } catch (e: SecurityException) { false }
    }

    /** In the app: the cheer sound (at notification volume, so it's quiet when the phone is on silent) and a buzz. */
    private var player: android.media.MediaPlayer? = null
    fun play(c: Context, sound: Boolean) {
        try {
            val v: android.os.Vibrator? = if (Build.VERSION.SDK_INT >= 31) (c.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as android.os.VibratorManager).defaultVibrator
                else c.getSystemService(Context.VIBRATOR_SERVICE) as android.os.Vibrator
            if (v != null && v.hasVibrator() && Build.VERSION.SDK_INT >= 26)
                v.vibrate(android.os.VibrationEffect.createWaveform(longArrayOf(0, 40, 70, 40, 70, 160), intArrayOf(0, 180, 0, 200, 0, 255), -1))
        } catch (e: Exception) { }
        if (!sound) return
        try {
            val am = c.getSystemService(Context.AUDIO_SERVICE) as android.media.AudioManager
            if (am.ringerMode != android.media.AudioManager.RINGER_MODE_NORMAL) return
            val snd = c.resources.getIdentifier("lm_cheer", "raw", c.packageName); if (snd == 0) return
            player?.release()
            player = android.media.MediaPlayer().apply {
                setAudioAttributes(android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION_EVENT)
                    .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                c.resources.openRawResourceFd(snd).use { setDataSource(it.fileDescriptor, it.startOffset, it.length) }
                setOnCompletionListener { it.release(); if (player === it) player = null }
                prepare(); start() }
        } catch (e: Exception) { }
    }
}
