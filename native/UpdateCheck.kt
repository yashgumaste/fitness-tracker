package com.yashgumaste.fitnesstracker

import android.content.Context
import android.content.Intent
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
 * release; while it's newer than this install, say so at most once a week, until it's installed (UpdateNote.kt).
 * Update opens the app and starts the download; a tap anywhere else opens Settings → About & updates, where Install is.
 * (The Google Play build has PlayUpdateCheck.kt instead.)
 */
object UpdateCheck {
    private const val WORK = "lm_update_check"
    private const val REPO = "yashgumaste/fitness-tracker"

    fun schedule(c: Context) {
        UpdateNote.tidy(c)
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

    fun check(c: Context) {
        val cur = installed(c); if (cur.isEmpty() || !cur[0].isDigit()) return
        val con = URL("https://api.github.com/repos/$REPO/releases/latest").openConnection() as HttpURLConnection
        con.connectTimeout = 15000; con.readTimeout = 15000
        con.setRequestProperty("Accept", "application/vnd.github+json"); con.setRequestProperty("User-Agent", "FitnessTracker-app")
        if (con.responseCode != 200) return
        val j = JSONObject(con.inputStream.bufferedReader().readText())
        val latest = j.optString("tag_name").removePrefix("v"); if (latest.isEmpty() || !newer(latest, cur)) return
        if (!UpdateNote.due(c)) return   // once a week at most
        // the release notes start with one sentence on what's new (scripts/whats-new.cjs); older ones with the download line
        val first = j.optString("body").trim().lines().first().trim()
        UpdateNote.show(c, latest, if (first.contains("**") || first.startsWith("<")) "" else first)
    }

    /** The app at Settings → About & updates; now: and the download starts right away (the Update button) */
    fun open(c: Context, now: Boolean): Intent? = c.packageManager.getLaunchIntentForPackage(c.packageName)?.apply {
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP; putExtra(Logs.EXTRA_KIND, if (now) "update-now" else "update") }
}

class UpdateWorker(c: Context, p: WorkerParameters) : CoroutineWorker(c, p) {
    override suspend fun doWork(): Result {
        try { UpdateCheck.check(applicationContext) } catch (e: Exception) { }
        return Result.success()
    }
}
