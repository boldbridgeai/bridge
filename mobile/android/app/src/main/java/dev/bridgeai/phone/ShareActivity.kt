package dev.bridgeai.phone

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast

// Bridge AI in Android's share sheet, from any app (AndroidManifest.xml: ACTION_SEND and
// ACTION_SEND_MULTIPLE, any kind): what's shared is copied into the app's own folder (SharedFiles),
// while it says so, then Bridge AI opens and asks where it goes: a computer's Inbox or a folder
// there, one of its tools or Chief of Staff, or the phone's own tools. What couldn't be taken (too
// big, too many, nothing at all) is said. The copy is made here, where Android lets the app read
// what was shared, and nothing is sent anywhere from here.
class ShareActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val dp = resources.displayMetrics.density
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding((20 * dp).toInt(), (18 * dp).toInt(), (20 * dp).toInt(), (18 * dp).toInt())
            setBackgroundColor(Color.parseColor("#1D2129"))
            addView(ProgressBar(context), LinearLayout.LayoutParams((28 * dp).toInt(), (28 * dp).toInt()))
            addView(TextView(context).apply {
                text = "Getting them ready for Bridge AI…"
                textSize = 15f
                setTextColor(Color.parseColor("#E6E8EC"))
                setPadding((14 * dp).toInt(), 0, 0, 0)
            })
        })
        val shared = intent
        if (shared?.action != Intent.ACTION_SEND && shared?.action != Intent.ACTION_SEND_MULTIPLE) return finish()
        Thread {
            val took = runCatching { SharedFiles.take(applicationContext, shared) }.getOrElse { SharedFiles.Took(null, "Bridge AI couldn't take them: ${it.message ?: "they couldn't be read"}.", emptyList()) }
            runOnUiThread { done(took) }
        }.start()
    }

    private fun done(took: SharedFiles.Took) {
        if (isFinishing || isDestroyed) return
        val id = took.id
        if (id == null) {
            AlertDialog.Builder(this).setMessage(took.why).setPositiveButton("OK") { _, _ -> finish() }.setOnCancelListener { finish() }.show()
            return
        }
        if (took.left.isNotEmpty()) {
            val names = if (took.left.size == 1) "${took.left[0]} was" else "${took.left.size} files were"
            Toast.makeText(applicationContext, "$names too big to take (2 GB at most).", Toast.LENGTH_LONG).show()
        }
        startActivity(Intent(this, MainActivity::class.java).putExtra(MainActivity.SHARED, id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        finish()
    }
}
