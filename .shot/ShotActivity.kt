package com.yashgumaste.fitnesstracker
import android.app.Activity
import android.os.Bundle
class ShotActivity : Activity() {
    override fun onCreate(b: Bundle?) { super.onCreate(b)
        if (intent.getBooleanExtra("real", false)) Thread { try { UpdateCheck.check(applicationContext); android.util.Log.i("SHOT", "checked, due " + UpdateNote.due(this)) } catch (e: Exception) { android.util.Log.e("SHOT", "check", e) } }.start()
        else android.util.Log.i("SHOT", "shown " + UpdateNote.show(this, intent.getStringExtra("v") ?: "", intent.getStringExtra("what") ?: ""))
        finish() }
}
