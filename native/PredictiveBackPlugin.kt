package com.yashgumaste.fitnesstracker

import androidx.activity.BackEventCompat
import androidx.activity.OnBackPressedCallback
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Android's predictive back (Android 13+; the live preview from Android 14). The app takes the back gesture only
 * while it has somewhere to go back to (a sheet, a page, another tab): the web page is told how far the swipe has
 * got, shrinks the screen with it, and goes back when the finger lifts, or springs back if the swipe is let go early.
 * With nowhere to go back to (Home, nothing open), the app lets go of the gesture, so Android itself shows the
 * preview of the home screen. (The App plugin's own back handling is turned off in capacitor.config.json.)
 */
@CapacitorPlugin(name = "PredictiveBack")
class PredictiveBackPlugin : Plugin() {
    private var cb: OnBackPressedCallback? = null

    private fun send(phase: String, e: BackEventCompat? = null) {
        val o = JSObject(); o.put("phase", phase)
        if (e != null) {
            o.put("progress", e.progress.toDouble()); o.put("edge", if (e.swipeEdge == BackEventCompat.EDGE_LEFT) "left" else "right")
            o.put("y", (e.touchY / activity.resources.displayMetrics.density).toDouble())   // in dp, like the page's px
        }
        notifyListeners("back", o)
    }

    override fun load() {
        val c = object : OnBackPressedCallback(false) {
            override fun handleOnBackStarted(backEvent: BackEventCompat) { send("start", backEvent) }
            override fun handleOnBackProgressed(backEvent: BackEventCompat) { send("progress", backEvent) }
            override fun handleOnBackCancelled() { send("cancel") }
            override fun handleOnBackPressed() { send("done") }
        }
        cb = c
        activity.runOnUiThread { activity.onBackPressedDispatcher.addCallback(activity, c) }
    }

    /** on: the app has somewhere to go back to, so it takes the gesture. */
    @PluginMethod
    fun setEnabled(call: PluginCall) {
        val on = call.getBoolean("on", false) == true
        activity.runOnUiThread { cb?.isEnabled = on; call.resolve() }
    }

    /** The app had nowhere to go after all: do what Android would (leave to the home screen). */
    @PluginMethod
    fun systemBack(call: PluginCall) {
        activity.runOnUiThread {
            val c = cb; c?.isEnabled = false
            activity.onBackPressedDispatcher.onBackPressed()
            call.resolve()
        }
    }
}
