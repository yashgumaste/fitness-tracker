package com.yashgumaste.fitnesstracker

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.pm.PackageInfoCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.google.android.gms.tasks.Tasks
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.install.model.UpdateAvailability
import java.util.concurrent.TimeUnit

/**
 * Google Play build (copied in as UpdateCheck.kt by scripts/patch-android.cjs): "update waiting on Google Play"
 * notification. Once a day, with the app closed too, ask Play's in-app updates API whether a newer version is waiting
 * for this phone; while one is, say so at most once a week, until it's installed. Tapping it opens the app's Play Store
 * page, where Update is one tap. Inside the app, Home shows it whenever one is waiting.
 */
object UpdateCheck {
    private const val WORK = "lm_play_update_check"
    private const val CHANNEL = "updates"
    private const val NOTE_ID = 7700
    private const val WEEK = 7 * 24 * 3600_000L

    fun schedule(c: Context) {
        val req = PeriodicWorkRequestBuilder<UpdateWorker>(1, TimeUnit.DAYS)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build()
        WorkManager.getInstance(c).enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, req)
    }

    /**
     * The name of the version with this build number, which is all Play tells us. Both count up together within a big
     * version (2.1 is 161, so 165 is 2.5; scripts/version.cjs), so it's worked out from the installed one.
     */
    fun nameOf(c: Context, code: Int): String {
        if (code <= 0) return ""
        return try {
            val p = c.packageManager.getPackageInfo(c.packageName, 0)
            val name = p.versionName ?: ""
            if (name.contains("-beta.")) return name.substringBefore("-")   // from 2.0-beta.2: the next beta or 2.0, Play doesn't say which
            val (big, small) = name.split(".").map { it.toInt() }
            "$big.${small + code - PackageInfoCompat.getLongVersionCode(p).toInt()}"
        } catch (e: Exception) { "" }
    }

    fun check(c: Context) {
        val info = Tasks.await(AppUpdateManagerFactory.create(c).appUpdateInfo, 30, TimeUnit.SECONDS)
        if (info.updateAvailability() != UpdateAvailability.UPDATE_AVAILABLE) return
        val p = c.getSharedPreferences("lm_update", Context.MODE_PRIVATE)
        if (System.currentTimeMillis() - p.getLong("toldAt", 0L) < WEEK) return     // once a week at most
        if (notify(c, info.availableVersionCode())) p.edit().putLong("toldAt", System.currentTimeMillis()).apply()
    }

    private fun notify(c: Context, code: Int): Boolean {
        val nm = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_DEFAULT)
                .apply { description = "When a new version of the app is ready" })
        if (!NotificationManagerCompat.from(c).areNotificationsEnabled()) return false
        val store = Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=${c.packageName}")).apply {
            setPackage("com.android.vending"); flags = Intent.FLAG_ACTIVITY_NEW_TASK }
        val target = if (store.resolveActivity(c.packageManager) != null) store
            else Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=${c.packageName}")).apply { flags = Intent.FLAG_ACTIVITY_NEW_TASK }
        val pi = PendingIntent.getActivity(c, NOTE_ID, target, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val v = nameOf(c, code).ifEmpty { "A new version" }
        val body = "$v is waiting on Google Play, with fixes and new things. Tap to update: your data stays."
        val n = NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(Water.smallIcon(c)).setColor(0xFF5CF2A6.toInt())
            .setContentTitle("Update Yash Fit 🎁")
            .setContentText(body).setStyle(NotificationCompat.BigTextStyle().bigText(body))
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
