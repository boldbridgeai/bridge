package dev.bridgeai.phone

import android.app.Activity
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.service.notification.StatusBarNotification
import android.text.Layout
import android.view.ContextThemeWrapper
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import java.util.UUID

// A notification from your computer while the app is closed (push/README.md). Google wakes the app with
// sealed bytes alone; they're opened here with this phone's key for the computer they're from (the one
// that opens them) and shown. A tap opens the app there; an answer button opens it too (a Yes, once
// you've seen all of what it's for), and the page, which has this phone's link to that computer, gives
// the answer (NoteActivity, MainActivity).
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
        private const val ALL = 5 // what they're under, together
        private const val KIND = "bridge.kind"
        private const val WHICH = "bridge.which"

        // One no key here opens says nothing at all: it's from a computer you forgot on this phone, or
        // turned these off for, that hasn't heard, or from nobody it knows. Unless a key here can't be
        // read (PushVault): it may be that computer's, so that's said, quietly and in words of its own.
        // Bridge AI makes other keys as it opens (Push.state).
        fun came(context: Context, b: String) {
            for (c in PushVault.all(context)) {
                val note = PushOpen.open(b, c.keys)?.let(PushNote::of) ?: continue
                // On the screen already.
                if (!MainActivity.looking(c.relay)) show(context, c.relay, note)
                return
            }
            if (PushVault.unread(context)) show(context, null, PushNote("Bridge AI", "Open Bridge AI to see what's new", "/", "unopened", "", true, emptyList()))
        }

        // relay: the computer it's from, or none for one that couldn't be opened.
        private fun show(context: Context, relay: String?, n: PushNote) {
            val nm = context.getSystemService(NotificationManager::class.java)
            val channel = if (relay == null) NotificationChannel(UNOPENED, "Couldn't be opened", NotificationManager.IMPORTANCE_LOW).apply {
                description = "One from a computer whose key this phone can't read"
            } else NotificationChannel(CHANNEL, "From your computer", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "While the app is closed: an agent that needs you or finished, and what else your computer tells you"
            }
            nm.createNotificationChannel(channel)
            // A newer one about the same thing, from the same computer, takes its place.
            val which = UUID.randomUUID().toString()
            val tag = tagOf(relay.orEmpty(), n.tag ?: which)
            val needsYou = n.kind == PushNote.NEEDS_YOU
            val note = NotificationCompat.Builder(context, channel.id)
                .setSmallIcon(R.drawable.ic_agents)
                .setColor(Color.parseColor(if (needsYou) "#FFA833" else "#61A6FF"))
                .setContentTitle(n.title)
                .setContentText(n.body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(n.body))
                .setSubText(relay?.let { nameOf(context, it) })
                .setContentIntent(NoteActivity.tap(context, which, relay, n))
                .setAutoCancel(true)
                // (No button of Android's own beside these: "Open link", for an address in a command, say.)
                .setAllowSystemGeneratedContextualActions(false)
                .setSilent(n.silent)
                .setCategory(if (needsYou) NotificationCompat.CATEGORY_MESSAGE else NotificationCompat.CATEGORY_STATUS)
                .addExtras(Bundle().apply { putString(KIND, n.kind); putString(WHICH, which) })
                // On a lock screen set to hide what's private, only that there's something.
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setPublicVersion(NotificationCompat.Builder(context, channel.id).setSmallIcon(R.drawable.ic_agents).setContentTitle("Bridge AI").build())
            for (a in n.actions) note.addAction(NotificationCompat.Action.Builder(0, a.title, NoteActivity.tap(context, which, relay, n, a)).setAuthenticationRequired(!a.safe).build())
            together(context, tag, ID, note.setGroup(channel.id).build())
        }

        // Shown with the others of its group, under one of the app's own (Cloud agents' too: CloudCheck).
        // Android 16 puts any two of an app's together by itself, and then the second and those after it
        // make no sound and don't pop up.
        fun together(context: Context, tag: String, id: Int, note: Notification) {
            val nm = context.getSystemService(NotificationManager::class.java)
            val all = NotificationCompat.Builder(context, note.channelId).setSmallIcon(R.drawable.ic_agents).setColor(note.color).setContentTitle("Bridge AI")
                .setGroup(note.group).setGroupSummary(true).setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN).build()
            runCatching {
                nm.notify(tag, id, note)
                nm.notify(note.group, ALL, all)
            }
        }

        // Whether one would show: allowed for the app, and this kind of it not turned off by itself.
        fun shown(context: Context): Boolean {
            val nm = context.getSystemService(NotificationManager::class.java)
            return CloudCheck.allowed(context) && nm.areNotificationsEnabled() && nm.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE
        }

        private fun tagOf(relay: String, tag: String) = "$relay $tag"

        // The computer's name, with more than one paired.
        fun nameOf(context: Context, relay: String): String? {
            val list = PushVault.computers(context)
            if (list.size < 2) return null
            return list.find { it.optString("relay") == relay }?.optString("name")?.ifEmpty { null } ?: Uri.parse(relay).host?.substringBefore('.')
        }

        // One tapped or answered. A newer one that took its place since stays.
        fun cancel(context: Context, which: String) = drop(context) { it.notification.extras.getString(WHICH) == which }

        // An agent that was waiting on you isn't now (AgentsService hears it while the app's link is up).
        fun answered(context: Context, relay: String, agent: String) = drop(context) { it.tag == tagOf(relay, "agent-$agent") && it.notification.extras.getString(KIND) == PushNote.NEEDS_YOU }

        // A computer let go of: what it had said goes.
        fun clear(context: Context, relay: String) = drop(context) { it.id == ID && it.tag?.startsWith(tagOf(relay, "")) == true }

        // Those go, and with the last of a group, the one they were under.
        fun drop(context: Context, which: (StatusBarNotification) -> Boolean) {
            val nm = context.getSystemService(NotificationManager::class.java)
            val (gone, left) = nm.activeNotifications.filter { it.id != ALL }.partition(which)
            for (n in gone) {
                nm.cancel(n.tag, n.id)
                if (n.notification.group != null && left.none { it.notification.group == n.notification.group }) nm.cancel(n.notification.group, ALL)
            }
        }
    }
}

// A notification from your computer, or one of its buttons, tapped: a step on the way to the app, with
// nothing to see, but for an answer that lets something happen, which it asks about first (ask). It
// isn't exported, so only this app's own notifications open it, and it tells MainActivity what was
// tapped inside the app, never in an intent, which any app could send there.
class NoteActivity : Activity() {
    // relay: the computer it's from. token: a button's, for that computer alone; label: what it said.
    class Tap(val relay: String, val url: String, val token: String?, val label: String) {
        val id: String = UUID.randomUUID().toString()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // (A question left open here goes, unanswered: its notification is still there.)
        asking?.finish()
        val token = intent.getStringExtra(TOKEN)
        if (token == null || intent.getBooleanExtra(SAFE, false)) return go(token)
        // An answer that lets something happen, only from an unlocked phone. Android asks you to unlock
        // it first; a tap that got here another way (a watch's) opens the question instead, unanswered.
        val until = SystemClock.elapsedRealtime() + 1500 // (just unlocked, it can say it's locked a moment longer)
        val keyguard = getSystemService(KeyguardManager::class.java)
        val main = Handler(Looper.getMainLooper())
        fun look() {
            if (isFinishing || isDestroyed) return
            if (!keyguard.isDeviceLocked) ask(token)
            else if (SystemClock.elapsedRealtime() < until) main.postDelayed(::look, 100)
            else go(null)
        }
        look()
    }

    // To the app, with the answer to give, if there's one.
    private fun go(token: String?) {
        val url = intent.getStringExtra(URL)?.takeIf(PushNote::isPage) ?: "/"
        MainActivity.tapped = intent.getStringExtra(RELAY)?.let { Tap(it, url, token, intent.getStringExtra(LABEL).orEmpty()) }
        startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        intent.getStringExtra(NOTE)?.let { BridgeMessages.cancel(this, it) }
        finish()
    }

    // ---------- before an answer that lets something happen ----------
    // A pop-up shows one line of what it's for, which can end right before what matters, with Yes under
    // it. So Yes there answers nothing yet: this shows all of it, then Yes again. The words came with
    // the button that was pressed, as its token did, so what you read is what you answer, whatever your
    // computer said since. Cancel, Back or a tap beside it leaves the notification where it was.
    private fun ask(token: String) {
        asking = this
        val said = { name: String -> intent.getStringExtra(name).orEmpty() }
        title = said(TITLE) // (what TalkBack says first)
        // The page's own colours (src/styles.css), light or dark as the phone is.
        val night = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
        val (pane, box, ink, quiet, accent) = (if (night) listOf("#16191F", "#242932", "#E9EBF0", "#A9B0BF", "#4471D0") else listOf("#FFFFFF", "#ECEEF2", "#12151B", "#4A5263", "#2A63C7")).map(Color::parseColor)
        val look = ContextThemeWrapper(this, if (night) android.R.style.Theme_Material else android.R.style.Theme_Material_Light)
        val dp = resources.displayMetrics.density
        fun px(n: Int) = (n * dp).toInt()
        fun shape(colour: Int, corner: Int) = GradientDrawable().apply { setColor(colour); cornerRadius = corner * dp }
        fun row(above: Int) = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = px(above) }

        val words = LinearLayout(look).apply { orientation = LinearLayout.VERTICAL }
        fun add(what: String?, size: Float, colour: Int, above: Int, more: TextView.() -> Unit = {}) {
            if (what.isNullOrEmpty()) return
            words.addView(TextView(look).apply {
                text = what
                textSize = size
                setTextColor(colour)
                hyphenationFrequency = Layout.HYPHENATION_FREQUENCY_NONE // (a hyphen it never had could change a command)
                more()
            }, row(above))
        }
        val body = PushNote.parts(said(KIND), said(BODY))
        add(said(TITLE), 18f, ink, 0) { setTypeface(typeface, Typeface.BOLD) }
        add(intent.getStringExtra(RELAY)?.let { BridgeMessages.nameOf(this, it) }, 14f, quiet, 2)
        add(body.ask, 16f, ink, 10)
        add(body.about, 14f, ink, 10) {
            typeface = Typeface.MONOSPACE
            textDirection = View.TEXT_DIRECTION_LTR
            background = shape(box, 10)
            setPadding(px(12), px(10), px(12), px(10))
        }
        add(body.more, 14f, quiet, 10)

        fun button(name: String, fill: Int, colour: Int, on: Button = Button(look), press: () -> Unit) = on.apply {
            text = name
            isAllCaps = false
            textSize = 16f
            setTextColor(colour)
            stateListAnimator = null
            background = RippleDrawable(ColorStateList.valueOf(0x33888888), shape(fill, 12), null)
            minHeight = px(48)
            setPadding(px(14), px(10), px(14), px(10))
            setOnClickListener { press() }
        }
        // No press on Yes counts while another app's window covers any of this: what you read there may
        // not be what this says. (Before Android 10, only one over Yes itself can be told.)
        val covered = MotionEvent.FLAG_WINDOW_IS_OBSCURED or MotionEvent.FLAG_WINDOW_IS_PARTIALLY_OBSCURED
        val yes = button(said(LABEL), accent, Color.WHITE, object : Button(look) {
            override fun onFilterTouchEventForSecurity(e: MotionEvent): Boolean {
                if (e.flags and covered == 0) return true
                if (e.actionMasked == MotionEvent.ACTION_DOWN) Toast.makeText(context, "Another app is showing over this. Close it, then try again.", Toast.LENGTH_LONG).show()
                return false
            }
        }) { go(token) }
        // (Not the second half of a double tap on the notification's own button.)
        yes.isEnabled = false
        yes.postDelayed({ yes.isEnabled = true }, 500)

        // Over whatever was showing, at the bottom. Longer than the screen (large text, say), its words
        // scroll, with a bar that says there's more, and the buttons stay.
        window.setGravity(Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL)
        window.attributes = window.attributes.apply { y = px(12) }
        window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
        window.setDimAmount(0.6f)
        setFinishOnTouchOutside(true)
        setContentView(LinearLayout(look).apply {
            orientation = LinearLayout.VERTICAL
            background = shape(pane, 20)
            setPadding(px(18), px(18), px(18), px(14))
            addView(ScrollView(look).apply { isScrollbarFadingEnabled = false; addView(words) }, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            addView(yes, row(16))
            addView(button("Cancel", box, ink) { finish() }, row(8))
        })
        window.setLayout(px(minOf(resources.configuration.screenWidthDp - 24, 520)), WRAP_CONTENT)
    }

    // Left for something else: it goes, as Cancel does.
    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (asking === this) finish()
    }

    override fun onDestroy() {
        if (asking === this) asking = null
        super.onDestroy()
    }

    companion object {
        private const val NOTE = "note"
        private const val RELAY = "relay"
        private const val URL = "url"
        private const val TOKEN = "token"
        private const val LABEL = "label"
        private const val SAFE = "safe"
        private const val TITLE = "title"
        private const val BODY = "body"
        private const val KIND = "kind"

        // The one that's asking now.
        private var asking: NoteActivity? = null

        // Each its own (by its data), and nobody can change what it carries. A button that lets
        // something happen carries what it's for (ask). note: which notification (BridgeMessages.cancel).
        fun tap(context: Context, note: String, relay: String?, n: PushNote, button: PushNote.Action? = null): PendingIntent {
            val intent = Intent(context, NoteActivity::class.java).setData(Uri.parse("bridge-note:${UUID.randomUUID()}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                .putExtra(NOTE, note).putExtra(RELAY, relay).putExtra(URL, n.url)
            if (button != null) intent.putExtra(TOKEN, button.token).putExtra(LABEL, button.title).putExtra(SAFE, button.safe)
            if (button?.safe == false) intent.putExtra(TITLE, n.title).putExtra(BODY, n.body).putExtra(KIND, n.kind)
            return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE)
        }
    }
}
