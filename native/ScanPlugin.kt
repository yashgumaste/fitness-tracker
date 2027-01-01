package com.yashgumaste.fitnesstracker

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Scan a packet: the barcode, and what the open database knows about it.
 *
 * start: Google's own scanner screen (Google Play services). It needs no camera permission from the app, reads the
 * code on the phone and gives the app only the number.
 * lookup: asks Open Food Facts for that number. Done here and not in the page, because their rules ask every app to
 * give its name in the User-Agent, which a page can't set. Only the barcode number is sent.
 */
@CapacitorPlugin(name = "Scan")
class ScanPlugin : Plugin() {

    /** code: the number under the barcode; or cancelled: true. Rejects with code "downloading" (Google's scanner is
     *  still being fetched, the first time) or "unavailable" (no Google Play services…): then the number can be typed */
    @PluginMethod
    fun start(call: PluginCall) {
        val act = activity ?: return call.reject("Not open", "unavailable")
        act.runOnUiThread {
            try {
                val o = GmsBarcodeScannerOptions.Builder()
                    .setBarcodeFormats(Barcode.FORMAT_EAN_13, Barcode.FORMAT_EAN_8, Barcode.FORMAT_UPC_A, Barcode.FORMAT_UPC_E)
                    .enableAutoZoom()
                    .build()
                GmsBarcodeScanning.getClient(act, o).startScan()
                    .addOnSuccessListener { b -> call.resolve(JSObject().put("code", b.rawValue ?: "")) }
                    .addOnCanceledListener { call.resolve(JSObject().put("cancelled", true)) }
                    .addOnFailureListener { e ->
                        val waiting = e is MlKitException && e.errorCode == MlKitException.UNAVAILABLE
                        call.reject(e.message ?: "The scanner didn't open", if (waiting) "downloading" else "unavailable")
                    }
            } catch (e: Exception) {
                call.reject(e.message ?: "The scanner didn't open", "unavailable")
            }
        }
    }

    /** status: the HTTP status, body: the answer's JSON as text. Rejects with "offline" when nothing answered */
    @PluginMethod
    fun lookup(call: PluginCall) {
        val code = call.getString("code") ?: ""
        val fields = call.getString("fields") ?: ""
        if (!Regex("\\d{8,14}").matches(code) || !Regex("[a-z0-9_,]*").matches(fields)) return call.reject("Not a barcode", "bad_code")
        val version = try { context.packageManager.getPackageInfo(context.packageName, 0).versionName } catch (e: Exception) { "1" }
        thread {
            var c: HttpURLConnection? = null
            try {
                c = URL("https://world.openfoodfacts.org/api/v2/product/$code.json?lc=en&fields=$fields").openConnection() as HttpURLConnection
                c.connectTimeout = 10000
                c.readTimeout = 15000
                c.setRequestProperty("User-Agent", "YashFit/$version (Android)")
                c.setRequestProperty("Accept", "application/json")
                val status = c.responseCode
                val body = (if (status < 400) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
                call.resolve(JSObject().put("status", status).put("body", body))
            } catch (e: java.net.SocketTimeoutException) {   // slow, which isn't the same as no internet
                call.reject("Open Food Facts is slow to answer", "busy")
            } catch (e: Exception) {
                call.reject("Couldn't reach Open Food Facts", "offline")
            } finally {
                c?.disconnect()
            }
        }
    }
}
