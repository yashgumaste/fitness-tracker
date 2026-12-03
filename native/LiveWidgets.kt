package com.yashgumaste.fitnesstracker

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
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
 * steps from Health Connect (when it allows reading in the background) and what the app last sent. No counting of
 * its own. On Android 16 the notification can show as a Live Update in the status bar. On by default; Settings turns
 * it off (or the phone's notification settings can minimise it).
 */
object Live {
    private const val PREFS = "lm_live"
    const val CHANNEL = "live"
    const val NOTE_ID = 7800
    fun on(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("on", true)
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
        if (m == null || !m.ok) { title = "Fitness Tracker"; text = "Open the app once to start" }
        else {
            val gap = m.eat - m.out
            title = "${fmt(m.steps)} steps · ${fmt(kotlin.math.abs(gap))} kcal ${if (gap <= 0) "deficit" else "surplus"}"
            text = "${fmt(m.eat)} eaten · ${fmt(m.out)} burned · updated ${SimpleDateFormat("h:mm a", Locale.ENGLISH).format(Date())}"
            chip = if (m.steps >= 1000) String.format(Locale.US, "%.1fk", m.steps / 1000.0) else m.steps.toString()
        }
        val open = c.packageManager.getLaunchIntentForPackage(c.packageName)?.apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP; putExtra(Logs.EXTRA_KIND, "w-today") }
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
            try { Widgets.readSteps(applicationContext) } catch (e: Exception) { }      // Health Connect, as the app reads it
            try { Widgets.refreshAll(applicationContext) } catch (e: Exception) { }
            try { (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(Live.NOTE_ID, Live.note(applicationContext)) } catch (e: Exception) { }
        }
        handler.postDelayed(this, 60_000) } }

    override fun onBind(i: Intent?): IBinder? = null
    override fun onStartCommand(i: Intent?, flags: Int, startId: Int): Int {
        if (!Live.on(this)) { stopSelf(); return START_NOT_STICKY }
        val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH else 0
        try { ServiceCompat.startForeground(this, Live.NOTE_ID, Live.note(this), type) } catch (e: Exception) { stopSelf(); return START_NOT_STICKY }
        handler.removeCallbacks(tick); handler.post(tick)
        return START_STICKY
    }
    override fun onDestroy() { handler.removeCallbacks(tick); scope.cancel(); super.onDestroy() }
}

/** After a restart or an app update: start the live notification again (if it's on). */
class LiveBootReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) { Live.start(c) }
}
