package dev.bridgeai.phone

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import kotlin.concurrent.thread

// Debug builds only: a notification from your computer as if Google had just brought it, to see one
// with no Firebase project or notification service. It takes a message of test/fixtures/push-vectors.json
// with its keys, and keeps them as the ones for the computer showing (or --es relay), with an address
// nothing answers at, so that computer counts as one that sends here. Only adb can ask.
//   adb shell am broadcast -n dev.bridgeai.phone/.NoteNow --es priv … --es pub … --es auth … --es sealed …
class NoteNow : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext
        val relay = intent.getStringExtra("relay") ?: app.getSharedPreferences("bridge", Context.MODE_PRIVATE).getString("relay", null) ?: return
        val (priv, pub, auth) = listOf("priv", "pub", "auth").map { PushOpen.unb64u(intent.getStringExtra(it).orEmpty()) ?: return }
        val sealed = intent.getStringExtra("sealed") ?: return
        val done = goAsync()
        thread {
            PushVault.put(app, PushVault.Computer(relay, "a test", PushOpen.Keys(priv, pub, auth), "", "https://push.example/test", 2700))
            BridgeMessages.came(app, sealed)
            done.finish()
        }
    }
}
