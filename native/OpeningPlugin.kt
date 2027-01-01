package com.yashgumaste.fitnesstracker

import android.app.Activity
import android.content.Context
import android.graphics.Canvas
import android.graphics.drawable.Drawable
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.annotation.RequiresApi
import androidx.core.content.ContextCompat
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.util.WebColor

/**
 * Opening the app in one piece. Android's splash goes as soon as the app draws its first frame, but the web view is
 * still empty then: the page's loading screen (the same logo in the same place, app.html) comes a moment later, and in
 * between the screen was plain black. So until the page says its loading screen is there (shown), a copy of Android's
 * splash covers the page. An empty web view has the splash's own colour, and later the app's (background). A web view
 * also shows its scroll bars for a moment while a page loads (thin lines on the right and at the bottom): they stay off
 * until the loading screen has gone (done).
 */
@CapacitorPlugin(name = "Opening")
class OpeningPlugin : Plugin() {
    private var cover: View? = null

    override fun load() {
        val bg = ContextCompat.getColor(activity, R.color.ic_bg)
        bridge.webView.setBackgroundColor(bg)
        scrollBars(false)
        if (Build.VERSION.SDK_INT >= 31) AndroidSplash.leaveAtOnce(activity)
        val id = context.resources.getIdentifier("ic_fg_" + AppIconPlugin.current(context), "drawable", context.packageName)
        val logo = (if (id != 0) ContextCompat.getDrawable(activity, id) else null) ?: return
        val c = Cover(activity, logo).apply { setBackgroundColor(bg) }
        cover = c
        activity.addContentView(c, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        c.postDelayed({ uncover() }, 5000)   // never stuck behind it, whatever the page does
    }

    private fun uncover() {
        val c = cover ?: return
        cover = null
        c.animate().alpha(0f).setDuration(150).withEndAction { (c.parent as? ViewGroup)?.removeView(c) }.start()
    }

    private fun scrollBars(on: Boolean) {
        bridge.webView.isVerticalScrollBarEnabled = on
        bridge.webView.isHorizontalScrollBarEnabled = on
    }

    /** The page has its loading screen: once that is really on screen, the cover goes. */
    @PluginMethod
    fun shown(call: PluginCall) {
        activity.runOnUiThread {
            bridge.webView.postVisualStateCallback(0, object : WebView.VisualStateCallback() {
                override fun onComplete(requestId: Long) = uncover()
            })
            call.resolve()
        }
    }

    /** The loading screen has gone and the app is there. */
    @PluginMethod
    fun done(call: PluginCall) {
        activity.runOnUiThread { scrollBars(true); call.resolve() }
    }

    /** color (#RRGGBB): what shows where the page hasn't drawn yet, such as when the keyboard closes. */
    @PluginMethod
    fun background(call: PluginCall) {
        val c = try { WebColor.parseColor(call.getString("color") ?: "") } catch (e: IllegalArgumentException) { return call.reject("Not a colour") }
        activity.runOnUiThread { bridge.webView.setBackgroundColor(c); call.resolve() }
    }

    /** What Android's splash shows: the app icon's logo, 288 dp, in the middle of the whole screen. */
    private class Cover(c: Context, private val logo: Drawable) : View(c) {
        private val at = IntArray(2)
        override fun onDraw(canvas: Canvas) {
            getLocationInWindow(at)   // on older phones the app starts below the status bar
            val x = rootView.width / 2 - at[0]
            val y = rootView.height / 2 - at[1]
            val r = (144 * resources.displayMetrics.density).toInt()
            logo.setBounds(x - r, y - r, x + r, y + r)
            logo.draw(canvas)
        }
    }
}

/**
 * Android 12 and newer fade the logo out as their splash goes, which looks like a blink with the same logo right behind
 * it; so it's taken away at once. This is a class of its own because Capacitor goes through a plugin's methods, and
 * one that names Android 12's splash there crashes the app on Android 11 and older.
 */
@RequiresApi(31)
private object AndroidSplash {
    fun leaveAtOnce(a: Activity) = a.splashScreen.setOnExitAnimationListener { it.remove() }
}
