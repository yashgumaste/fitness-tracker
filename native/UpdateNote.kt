package com.yashgumaste.fitnesstracker

import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/**
 * The "Yash Fit 1.168 is available" notification of both builds: one sentence on what's new, Update and Not now.
 * UpdateCheck (UpdateCheck.kt or PlayUpdateCheck.kt) says when, and where Update goes. Once a week at most.
 */
object UpdateNote {
    private const val CHANNEL = "updates"
    private const val NOTE_ID = 7700
    private const val WEEK = 7 * 24 * 3600_000L
    private const val KEPT = "Your data and settings are kept."

    private fun prefs(c: Context) = c.getSharedPreferences("lm_update", Context.MODE_PRIVATE)
    fun due(c: Context) = System.currentTimeMillis() - prefs(c).getLong("toldAt", 0L) >= WEEK
    fun told(c: Context) { prefs(c).edit().putLong("toldAt", System.currentTimeMillis()).apply() }
    /** Once the version it was about is installed, the notification goes */
    fun tidy(c: Context) {
        val v = try { c.packageManager.getPackageInfo(c.packageName, 0).versionName } catch (e: Exception) { null }
        if (v != null && v == prefs(c).getString("told", null)) cancel(c)
    }
    fun cancel(c: Context) { NotificationManagerCompat.from(c).cancel(NOTE_ID) }

    /** v: the version's name ("" if it isn't known); what: the sentence on what's new ("" without one) */
    fun show(c: Context, v: String, what: String): Boolean {
        val nm = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_DEFAULT)
                .apply { description = "When a new version of the app is ready" })
        if (!NotificationManagerCompat.from(c).areNotificationsEnabled()) return false
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        // Update goes through UpdateGoActivity, which also takes the notification away (a button doesn't by itself)
        val go = PendingIntent.getActivity(c, NOTE_ID + 1, Intent(c, UpdateGoActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), flags)
        val later = PendingIntent.getBroadcast(c, NOTE_ID + 2, Intent(c, UpdateLaterReceiver::class.java), flags)
        val say = what.trim().take(160)
        val n = NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(Water.smallIcon(c)).setColor(0xFF5CF2A6.toInt())
            .setContentTitle(if (v.isEmpty()) "A new version of Yash Fit is available" else "Yash Fit $v is available")
            .setContentText(say.ifEmpty { KEPT })
            .setStyle(NotificationCompat.BigTextStyle().bigText(if (say.isEmpty()) KEPT else "$say\n$KEPT"))
            .setContentIntent(UpdateCheck.open(c, false)?.let { PendingIntent.getActivity(c, NOTE_ID, it, flags) })
            .addAction(0, "Update", go).addAction(0, "Not now", later)
            .setAutoCancel(true).build()
        return try { NotificationManagerCompat.from(c).notify(NOTE_ID, n); prefs(c).edit().putString("told", v).apply(); told(c); true } catch (e: SecurityException) { false }
    }
}

/** Update: never seen itself. Takes the notification away and opens where the update is. */
class UpdateGoActivity : Activity() {
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        UpdateNote.cancel(this)
        try { UpdateCheck.open(this, true)?.let { startActivity(it) } } catch (e: Exception) { }
        finish()
    }
}

/** Not now: quiet for a week from this tap. */
class UpdateLaterReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) { UpdateNote.told(c); UpdateNote.cancel(c) }
}
