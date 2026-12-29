package com.yashgumaste.fitnesstracker

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

/**
 * GitHub build: "update ready" notification. Every few hours (with the app closed too) ask GitHub for the latest
 * release; while it's newer than this install, say so at most once a week, until it's installed. Tapping it opens
 * Settings → About & updates, where Install is. (The Google Play build has PlayUpdateCheck.kt instead.)
 */
object UpdateCheck {
    private const val WORK = "lm_update_check"
    private const val CHANNEL = "updates"
    private const val NOTE_ID = 7700
    // the repository may be renamed to Yash-Fit: GitHub forwards the old name, and if that fails, ask by the new one
    private val REPOS = listOf("yashgumaste/fitness-tracker", "yashgumaste/Yash-Fit")

    fun schedule(c: Context) {
        val req = PeriodicWorkRequestBuilder<UpdateWorker>(6, TimeUnit.HOURS)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build()
        WorkManager.getInstance(c).enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, req)
    }

    private fun installed(c: Context): String = try { c.packageManager.getPackageInfo(c.packageName, 0).versionName ?: "" } catch (e: Exception) { "" }

    fun newer(a: String, b: String): Boolean {
        val x = a.split(".").map { it.toIntOrNull() ?: 0 }; val y = b.split(".").map { it.toIntOrNull() ?: 0 }
        for (i in 0 until maxOf(x.size, y.size)) { val d = (x.getOrNull(i) ?: 0) - (y.getOrNull(i) ?: 0); if (d != 0) return d > 0 }
        return false
    }

    private fun latestRelease(repo: String): JSONObject? = try {
        val con = URL("https://api.github.com/repos/$repo/releases/latest").openConnection() as HttpURLConnection
        con.connectTimeout = 15000; con.readTimeout = 15000
        con.setRequestProperty("Accept", "application/vnd.github+json"); con.setRequestProperty("User-Agent", "FitnessTracker-app")
        if (con.responseCode != 200) null else JSONObject(con.inputStream.bufferedReader().readText())
    } catch (e: Exception) { null }

    fun check(c: Context) {
        val cur = installed(c); if (cur.isEmpty() || !cur[0].isDigit()) return
        val j = REPOS.firstNotNullOfOrNull { latestRelease(it) } ?: return
        val latest = j.optString("tag_name").removePrefix("v"); if (latest.isEmpty() || !newer(latest, cur)) return
        val p = c.getSharedPreferences("lm_update", Context.MODE_PRIVATE)
        if (System.currentTimeMillis() - p.getLong("toldAt", 0L) < 7 * 24 * 3600_000L) return   // once a week at most
        // the first line of the release notes, as a taste of what's new
        val first = j.optString("body").lines().map { it.trim().trimStart('-', '*', '•', ' ').trim() }
            .firstOrNull { it.length > 8 && !it.startsWith("#") && !it.startsWith("!") && !it.startsWith("<") } ?: ""
        if (notify(c, latest, first)) p.edit().putString("told", latest).putLong("toldAt", System.currentTimeMillis()).apply()
    }

    private fun notify(c: Context, v: String, what: String): Boolean {
        val nm = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_DEFAULT)
                .apply { description = "When a new version of the app is ready" })
        if (!NotificationManagerCompat.from(c).areNotificationsEnabled()) return false
        val open = c.packageManager.getLaunchIntentForPackage(c.packageName)?.apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP; putExtra(Logs.EXTRA_KIND, "update") }
        val pi = if (open != null) PendingIntent.getActivity(c, NOTE_ID, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE) else null
        val body = if (what.isNotEmpty()) "New: ${what.take(140)}" else "Tap to see what's new and install."
        val n = NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(Water.smallIcon(c)).setColor(0xFF5CF2A6.toInt())
            .setContentTitle("Update ready: version $v 🎁")
            .setContentText(body).setStyle(NotificationCompat.BigTextStyle().bigText("$body\nTap to install: your data stays."))
            .setAutoCancel(true).setContentIntent(pi)
            .build()
        return try { NotificationManagerCompat.from(c).notify(NOTE_ID, n); true } catch (e: SecurityException) { false }
    }
}

class UpdateWorker(c: Context, p: WorkerParameters) : CoroutineWorker(c, p) {
    override suspend fun doWork(): Result {
        try { UpdateCheck.check(applicationContext) } catch (e: Exception) { }
        return Result.success()
    }
}
