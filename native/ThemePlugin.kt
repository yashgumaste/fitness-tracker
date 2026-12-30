package com.yashgumaste.fitnesstracker

import android.content.res.Configuration
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Whether the phone is in light or dark mode, for the app's "System" theme. The app stays open when the phone's theme
 * changes, and the web page's own prefers-color-scheme can keep the old answer, so this asks Android itself: when the
 * page asks, when the theme changes, and each time the app comes back to the front.
 */
@CapacitorPlugin(name = "PhoneTheme")
class ThemePlugin : Plugin() {
    private fun state(c: Configuration = context.applicationContext.resources.configuration) =
        JSObject().put("light", c.uiMode and Configuration.UI_MODE_NIGHT_MASK != Configuration.UI_MODE_NIGHT_YES)

    @PluginMethod
    fun get(call: PluginCall) = call.resolve(state())

    override fun handleOnConfigurationChanged(newConfig: Configuration) {
        super.handleOnConfigurationChanged(newConfig)
        notifyListeners("change", state(newConfig))
    }

    override fun handleOnResume() {
        super.handleOnResume()
        notifyListeners("change", state())
    }
}
