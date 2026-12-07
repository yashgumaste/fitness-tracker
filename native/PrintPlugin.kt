package com.yashgumaste.fitnesstracker

import android.content.Context
import android.print.PrintAttributes
import android.print.PrintManager
import android.webkit.WebView
import android.webkit.WebViewClient
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Prints a page the app made (the report for your doctor) with Android's own print screen,
 * which also offers "Save as PDF" to keep or share it.
 */
@CapacitorPlugin(name = "Printer")
class PrintPlugin : Plugin() {
    // the page being printed must stay alive until Android has laid it out
    private var page: WebView? = null

    @PluginMethod
    fun print(call: PluginCall) {
        val html = call.getString("html")
        if (html.isNullOrEmpty()) { call.reject("Nothing to print"); return }
        val name = call.getString("name") ?: "Fitness Tracker report"
        activity.runOnUiThread {
            try {
                val w = WebView(activity)
                var started = false
                w.webViewClient = object : WebViewClient() {
                    override fun onPageFinished(view: WebView, url: String?) {
                        if (started) return
                        started = true
                        val pm = activity.getSystemService(Context.PRINT_SERVICE) as PrintManager
                        pm.print(name, view.createPrintDocumentAdapter(name),
                            PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build())
                        call.resolve()
                    }
                }
                page = w
                w.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
            } catch (e: Exception) { call.reject(e.message ?: "Couldn't open printing") }
        }
    }
}
