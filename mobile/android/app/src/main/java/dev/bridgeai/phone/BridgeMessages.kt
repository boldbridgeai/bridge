package dev.bridgeai.phone

import android.app.Activity
import android.app.KeyguardManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import java.util.UUID

// A notification from your computer while the app is closed (push/README.md). Google wakes the app with
// sealed bytes alone; they're opened here with this phone's key for the computer they're from (the one
// that opens them) and shown. A tap opens the app there; an answer button opens it too, and the page,
// which has this phone's link to that computer, gives the answer (NoteActivity, MainActivity).
//
// (Another address from Google is told to your computer by the page, as Bridge AI opens: Push.state.)
class BridgeMessages : FirebaseMessagingService() {
    // Only what's sealed is ever shown. A message can have words beside it that Google's library would
    // show by itself while the app is closed, with nothing here asked: they're taken out before it looks.
    override fun handleIntent(intent: Intent) {
        intent.extras?.keySet()?.filter { it.startsWith("gcm.n") }?.forEach(intent::removeExtra)
        super.handleIntent(intent)
    }

    // (b alone: whatever else came with it says nothing here.)
    override fun onMessageReceived(message: RemoteMessage) {
        message.data["b"]?.let { came(applicationContext, it) }
    }

    companion object {
        // Beside the agents at work and their alert (AgentsService), and Cloud agents (CloudCheck).
        private const val CHANNEL = "from-computer"
        private const val UNOPENED = "from-computer-unopened"
        private const val ID = 4
        private const val KIND = "bridge.kind"
        private const val NEEDS_YOU = "needs-you"

        fun came(context: Context, b: String) {
            // (Turned off since, for every computer: one of them hadn't heard.)
            if (!PushVault.any(context)) return
            for (c in PushVault.all(context)) {
                val note = PushOpen.open(b, c.keys)?.let(PushNote::of) ?: continue
                // On the screen already.
                if (!MainActivity.looking(c.relay)) show(context, c.relay, note)
                return
            }
            // From a computer this phone let go of, say, or from nobody it knows: quietly, in words of its own.
            show(context, null, PushNote("Bridge AI", "Open Bridge AI to see what's new", "/", "unopened", "", true, emptyList()))
        }

        private fun show(context: Context, relay: String?, n: PushNote) {
            val nm = context.getSystemService(NotificationManager::class.java)
            channels(nm)
            val channel = if (relay == null) UNOPENED else CHANNEL
            // A newer one about the same thing, from the same computer, takes its place.
            val tag = tagOf(relay, n.tag ?: UUID.randomUUID().toString())
            val needsYou = n.kind == NEEDS_YOU
            val note = NotificationCompat.Builder(context, channel)
                .setSmallIcon(R.drawable.ic_agents)
                .setColor(Color.parseColor(if (needsYou) "#FFA833" else "#61A6FF"))
                .setContentTitle(n.title)
                .setContentText(n.body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(n.body))
                .setSubText(relay?.let { nameOf(context, it) })
                .setContentIntent(NoteActivity.tap(context, tag, relay, n.url))
                .setAutoCancel(true)
                .setSilent(n.silent)
                .setCategory(if (needsYou) NotificationCompat.CATEGORY_MESSAGE else NotificationCompat.CATEGORY_STATUS)
                .addExtras(Bundle().apply { putString(KIND, n.kind) })
                // On a lock screen set to hide what's private, only that there's something.
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setPublicVersion(NotificationCompat.Builder(context, channel).setSmallIcon(R.drawable.ic_agents).setContentTitle("Bridge AI").build())
            for (a in n.actions) note.addAction(NotificationCompat.Action.Builder(0, a.title, NoteActivity.tap(context, tag, relay, n.url, a)).setAuthenticationRequired(!a.safe).build())
            runCatching { nm.notify(tag, ID, note.build()) }
        }

        // Whether one would show: allowed for the app, and this kind of it not turned off by itself.
        fun shown(context: Context): Boolean {
            val nm = context.getSystemService(NotificationManager::class.java)
            return CloudCheck.allowed(context) && nm.areNotificationsEnabled() && nm.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE
        }

        private fun channels(nm: NotificationManager) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "From your computer", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "While the app is closed: an agent that needs you or finished, and what else your computer tells you"
            })
            nm.createNotificationChannel(NotificationChannel(UNOPENED, "Couldn't be opened", NotificationManager.IMPORTANCE_LOW).apply {
                description = "One this phone has no key for, from a computer you forgot here, say"
            })
        }

        private fun tagOf(relay: String?, tag: String) = "$relay $tag"

        // The computer's name, with more than one paired.
        private fun nameOf(context: Context, relay: String): String? {
            val list = PushVault.computers(context)
            if (list.size < 2) return null
            return list.find { it.optString("relay") == relay }?.optString("name")?.ifEmpty { null } ?: Uri.parse(relay).host?.substringBefore('.')
        }

        fun cancel(context: Context, tag: String) = context.getSystemService(NotificationManager::class.java).cancel(tag, ID)

        // An agent that was waiting on you isn't now (AgentsService hears it while the app's link is up).
        fun answered(context: Context, relay: String, agent: String) = drop(context) { tag, kind -> kind == NEEDS_YOU && tag == tagOf(relay, "agent-$agent") }

        // A computer let go of: what it had said goes.
        fun clear(context: Context, relay: String) = drop(context) { tag, _ -> tag.startsWith(tagOf(relay, "")) }

        private fun drop(context: Context, which: (String, String?) -> Boolean) {
            val nm = context.getSystemService(NotificationManager::class.java)
            for (n in nm.activeNotifications) if (n.id == ID && n.tag != null && which(n.tag, n.notification.extras.getString(KIND))) nm.cancel(n.tag, ID)
        }
    }
}

// A notification from your computer, or one of its buttons, tapped: a step with nothing to see on the
// way to the app. It isn't exported, so only this app's own notifications open it, and it tells
// MainActivity what was tapped inside the app, never in an intent, which any app could send there.
class NoteActivity : Activity() {
    // relay: the computer it's from (none for one that couldn't be opened). token: a button's, for that
    // computer alone; label: what it said.
    class Tap(val relay: String?, val url: String, val token: String?, val label: String) {
        val id: String = UUID.randomUUID().toString()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val relay = intent.getStringExtra(RELAY)
        val url = intent.getStringExtra(URL)?.takeIf(PushNote::isPage) ?: "/"
        val token = intent.getStringExtra(TOKEN)
        val go = { t: String? ->
            MainActivity.tapped = Tap(relay, url, t, intent.getStringExtra(LABEL).orEmpty())
            startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            intent.getStringExtra(NOTE)?.let { BridgeMessages.cancel(this, it) }
            finish()
        }
        if (token == null || intent.getBooleanExtra(SAFE, false)) return go(token)
        // An answer that lets something happen, only from an unlocked phone. Android asks you to unlock
        // it first; a tap that got here another way (a watch's) opens the question instead, unanswered.
        val until = SystemClock.elapsedRealtime() + 1500 // (just unlocked, it can say it's locked a moment longer)
        val keyguard = getSystemService(KeyguardManager::class.java)
        val main = Handler(Looper.getMainLooper())
        fun look() {
            if (isDestroyed) return
            if (!keyguard.isDeviceLocked) go(token)
            else if (SystemClock.elapsedRealtime() < until) main.postDelayed(::look, 100)
            else go(null)
        }
        look()
    }

    companion object {
        private const val NOTE = "note"
        private const val RELAY = "relay"
        private const val URL = "url"
        private const val TOKEN = "token"
        private const val LABEL = "label"
        private const val SAFE = "safe"

        // Each its own (by its data), and nobody can change what it carries.
        fun tap(context: Context, note: String, relay: String?, url: String, button: PushNote.Action? = null): PendingIntent {
            val intent = Intent(context, NoteActivity::class.java).setData(Uri.parse("bridge-note:${UUID.randomUUID()}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                .putExtra(NOTE, note).putExtra(RELAY, relay).putExtra(URL, url)
            if (button != null) intent.putExtra(TOKEN, button.token).putExtra(LABEL, button.title).putExtra(SAFE, button.safe)
            return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE)
        }
    }
}
