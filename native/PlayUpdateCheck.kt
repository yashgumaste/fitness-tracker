package com.yashgumaste.fitnesstracker

import android.content.Context
import android.content.Intent
import android.net.Uri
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
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

/**
 * Google Play build (copied in as UpdateCheck.kt by scripts/patch-android.cjs): "update waiting on Google Play"
 * notification. Once a day, with the app closed too, ask Play's in-app updates API whether a newer version is waiting
 * for this phone; while one is, say so at most once a week, until it's installed (UpdateNote.kt). Update, or a tap on
 * it, opens the app's Play Store page, where Update is one tap. Inside the app, Home shows it whenever one is waiting.
 */
object UpdateCheck {
    private const val WORK = "lm_play_update_check"

    fun schedule(c: Context) {
        UpdateNote.tidy(c)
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
            val (big, small) = (p.versionName ?: "").split(".").map { it.toInt() }
            "$big.${small + code - PackageInfoCompat.getLongVersionCode(p).toInt()}"
        } catch (e: Exception) { "" }
    }

    fun check(c: Context) {
        val info = Tasks.await(AppUpdateManagerFactory.create(c).appUpdateInfo, 30, TimeUnit.SECONDS)
        if (info.updateAvailability() != UpdateAvailability.UPDATE_AVAILABLE) return
        if (!UpdateNote.due(c)) return     // once a week at most
        val code = info.availableVersionCode()
        val (v, what) = about(code)
        UpdateNote.show(c, v.ifEmpty { nameOf(c, code) }, what)
    }

    /** The app's Play Store page, where Update is one tap */
    fun open(c: Context, now: Boolean): Intent? {
        val store = Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=${c.packageName}")).apply {
            setPackage("com.android.vending"); flags = Intent.FLAG_ACTIVITY_NEW_TASK }
        return if (store.resolveActivity(c.packageManager) != null) store
            else Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=${c.packageName}")).apply { flags = Intent.FLAG_ACTIVITY_NEW_TASK }
    }

    /** {version, what}: Play says only the build number, so play.yml keeps each build's name and sentence in this file */
    private fun about(code: Int): Pair<String, String> = try {
        val con = URL("https://raw.githubusercontent.com/yashgumaste/fitness-tracker/main/docs/play/whats-new.json").openConnection() as HttpURLConnection
        con.connectTimeout = 15000; con.readTimeout = 15000
        val o = JSONObject(con.inputStream.bufferedReader().readText()).optJSONObject(code.toString())
        Pair(o?.optString("version") ?: "", o?.optString("what") ?: "")
    } catch (e: Exception) { Pair("", "") }
}

class UpdateWorker(c: Context, p: WorkerParameters) : CoroutineWorker(c, p) {
    override suspend fun doWork(): Result {
        try { UpdateCheck.check(applicationContext) } catch (e: Exception) { }
        return Result.success()
    }
}
