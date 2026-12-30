package dev.bridgeai.phone

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.tasks.Tasks
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

// Notifications from your computer while the app is closed, turned on and off for each computer
// (push/README.md). Bridge AI's page asks (src/pwa.js), and the app does the rest: it asks Android,
// gets Google's address for this phone, makes keys for that computer alone, has Bridge AI's
// notification service seal the address for it (push/worker.js), and hands the page what the computer
// needs to send here. What comes is opened and shown by BridgeMessages.

// This phone's keys for each computer that may notify it. The private key and the secret are sealed
// with an AES key that stays in Android's Keystore, in the app's no-backup folder, as Cloud agents'
// keys are (CloudVault): never in a backup, and never given to the page (which needs the public key
// and the secret alone, for the computer).
object PushVault {
    // relay: the address its page is at. key: the computer's own public key. token: Google's address
    // for this phone when the endpoint was made from it, as a hash, to know when Google gave another.
    // endpoint: empty while there's none that works, until the notification service gives another.
    class Computer(val relay: String, val key: String, val keys: PushOpen.Keys, val token: String, val endpoint: String, val max: Int)

    private const val ALIAS = "bridge-push-keys"
    private fun file(context: Context) = File(context.noBackupFilesDir, "push-keys.json")

    private fun read(context: Context): List<JSONObject> {
        val list = runCatching { JSONArray(file(context).readText()) }.getOrDefault(JSONArray())
        return (0 until list.length()).mapNotNull { list.optJSONObject(it) }
    }
    private fun write(context: Context, list: List<JSONObject>) {
        val to = file(context)
        val tmp = File("${to.path}.tmp")
        tmp.writeText(JSONArray(list).toString())
        if (!tmp.renameTo(to)) throw IOException("The keys couldn't be kept")
    }

    private fun secret(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build())
        return gen.generateKey()
    }
    private fun seal(plain: ByteArray): String {
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, secret()) }
        return PushOpen.b64u(c.iv + c.doFinal(plain))
    }
    private fun unseal(box: String): ByteArray {
        val b = PushOpen.unb64u(box)!!
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, secret(), GCMParameterSpec(128, b, 0, 12)) }
        return c.doFinal(b, 12, b.size - 12)
    }

    private fun of(o: JSONObject): Computer? = runCatching {
        val own = unseal(o.getString("box"))
        Computer(o.getString("relay"), o.getString("key"), PushOpen.Keys(own.copyOf(32), PushOpen.unb64u(o.getString("pub"))!!, own.copyOfRange(32, 48)), o.getString("token"), o.getString("endpoint"), o.getInt("max"))
    }.getOrNull()

    @Synchronized fun all(context: Context): List<Computer> = read(context).mapNotNull(::of)
    @Synchronized fun get(context: Context, relay: String, key: String): Computer? = read(context).find { it.optString("relay") == relay && it.optString("key") == key }?.let(::of)
    @Synchronized fun any(context: Context): Boolean = read(context).isNotEmpty()
    // Whether one here can't be read (that computer's, or any's): Android can lose the Keystore key
    // they're sealed with, or not have it just now.
    @Synchronized fun unread(context: Context, relay: String? = null, key: String? = null): Boolean =
        read(context).any { (relay == null || it.optString("relay") == relay && it.optString("key") == key) && of(it) == null }
    // Whether that computer can send here now, and be read.
    @Synchronized fun sends(context: Context, relay: String): Boolean = all(context).any { it.relay == relay && it.endpoint.isNotEmpty() }

    // The computers this phone has (MainActivity's list).
    fun computers(context: Context): List<JSONObject> {
        val list = runCatching { JSONArray(context.getSharedPreferences("bridge", Context.MODE_PRIVATE).getString("computers", "[]")) }.getOrDefault(JSONArray())
        return (0 until list.length()).mapNotNull { list.optJSONObject(it) }
    }

    // Kept only for a computer this phone still has: one let go of while its address was on the way is
    // off that list before its keys are dropped, so none is kept after. False for one that's gone.
    @Synchronized fun put(context: Context, c: Computer): Boolean {
        if (computers(context).none { it.optString("relay") == c.relay }) return false
        val o = JSONObject().put("relay", c.relay).put("key", c.key).put("pub", PushOpen.b64u(c.keys.pub)).put("box", seal(c.keys.priv + c.keys.auth))
            .put("token", c.token).put("endpoint", c.endpoint).put("max", c.max)
        write(context, read(context).filterNot { it.optString("relay") == c.relay && it.optString("key") == c.key } + o)
        return true
    }

    // One turned off, or (no key) all of a computer you let go of. Whether there was any.
    @Synchronized fun drop(context: Context, relay: String, key: String? = null): Boolean {
        val list = read(context)
        val left = list.filterNot { it.optString("relay") == relay && (key == null || it.optString("key") == key) }
        if (left.size == list.size) return false
        // (No room to write even that: they all go, rather than one that shouldn't be here staying.)
        runCatching { write(context, left) }.onFailure { file(context).delete() }
        return true
    }
}

class Push(private val activity: MainActivity) {
    private val app: Context = activity.applicationContext
    private val prefs = activity.getSharedPreferences("bridge", Context.MODE_PRIVATE)

    // The page's request, { id, do: 'state' | 'on' | 'off' | 'renew', key }, from the computer at that
    // relay (the one showing, as WebView says: MainActivity's PageBridge), and its answer:
    // { id, permission, on, subscription?, error? }.
    fun ask(relay: String, json: String, answer: (JSONObject) -> Unit) {
        val m = runCatching { JSONObject(json) }.getOrNull() ?: return
        val id = m.optString("id").take(80).ifEmpty { return }
        val key = m.optString("key")
        val say = { on: PushVault.Computer?, error: String? -> main.post { answer(said(id, on, error)) }; Unit }
        if (!COMPUTER.matches(key)) return say(null, "Bridge AI on your computer didn't say which computer it is. Update it there, then try again.")
        when (m.optString("do")) {
            "state" -> work.execute { state(relay, key, 5, 4, say) }
            // The notification service stopped taking the address (its key changed, say): another, from the
            // same keys. The one it had goes first, so if that can't be done now it's done next time. Not on
            // for that computer: as it is.
            "renew" -> work.execute {
                on(relay, key)?.let { runCatching { PushVault.put(app, PushVault.Computer(relay, key, it.keys, "", "", it.max)) } }
                state(relay, key, 15, 12, say)
            }
            "on" -> {
                unavailable(app)?.let { return say(null, it) }
                activity.showsOwn { own ->
                    if (!own) say(null, "This phone reaches this computer through another one, which sends its notifications. Turn them on there.")
                    else permitted { if (it) work.execute { turnOn(relay, key, say) } else say(null, null) }
                }
            }
            "off" -> work.execute {
                val had = PushVault.drop(app, relay, key)
                say(null, null)
                if (had) noneLeft(app)
            }
        }
    }

    private fun said(id: String, on: PushVault.Computer?, error: String?) = JSONObject().put("id", id).put("permission", permission()).put("on", on != null).also { out ->
        if (on != null) out.put("subscription", JSONObject().put("endpoint", on.endpoint).put("max", on.max)
            .put("keys", JSONObject().put("p256dh", PushOpen.b64u(on.keys.pub)).put("auth", PushOpen.b64u(on.keys.auth))))
        else if (error != null) out.put("error", error)
        // (Not here at all, so the page says why instead of offering them. Else trying again may help.)
        if (error != null && error == unavailable(app)) out.put("can", false)
    }

    private fun can() = unavailable(app) == null && BridgeMessages.shown(app)
    private fun on(relay: String, key: String): PushVault.Computer? = if (can()) PushVault.get(app, relay, key) else null

    // On for that computer now: with the address it had, or another when it has none or Google gave this
    // phone a new one since (the page gives it to the computer). With no network to ask, the one it had.
    // On, with keys this phone can't read any more: others, with an address of their own.
    // (The page waits 15 seconds for how things are, and 45 for another address.)
    private fun state(relay: String, key: String, tokenSeconds: Long, seconds: Int, say: (PushVault.Computer?, String?) -> Unit) {
        val c = on(relay, key)
        if (c == null && !(can() && PushVault.unread(app, relay, key))) return say(null, unavailable(app))
        runCatching { addressed(relay, key, c, tokenSeconds, seconds) }
            .onSuccess { say(it, null) }
            .onFailure { if (c != null && c.endpoint.isNotEmpty() && it !is LetGo) say(c, null) else say(null, why(it)) }
    }

    private fun turnOn(relay: String, key: String, say: (PushVault.Computer?, String?) -> Unit) {
        runCatching { addressed(relay, key, PushVault.get(app, relay, key), 30, 30) }.onSuccess { say(it, null) }.onFailure { say(null, why(it)) }
    }

    private fun why(e: Throwable) = (e as? Refused)?.message ?: "Couldn't reach Bridge AI's notification service. Check the connection, then try again."

    // ---------- Android's question (Android 13 and later) ----------
    private val waiting = mutableListOf<(Boolean) -> Unit>()
    private fun permitted(then: (Boolean) -> Unit) {
        if (Build.VERSION.SDK_INT < 33 || CloudCheck.allowed(app)) return then(BridgeMessages.shown(app))
        waiting += then
        if (waiting.size == 1) activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), PERMISSION)
    }

    // What you answered (MainActivity), whoever asked: the agents at work and Cloud agents do too.
    // Nothing at all: Android didn't get to ask.
    fun permissionAnswered(asked: Int, results: IntArray) {
        if (results.isNotEmpty()) prefs.edit().putBoolean(ASKED, true).apply()
        if (asked != PERMISSION) return
        val on = results.firstOrNull() == PackageManager.PERMISSION_GRANTED && BridgeMessages.shown(app)
        waiting.toList().also { waiting.clear() }.forEach { it(on) }
    }

    // default: Android can still ask you (it does twice, and says so with its rationale in between).
    private fun permission(): String = when {
        BridgeMessages.shown(app) -> "granted"
        Build.VERSION.SDK_INT >= 33 && !CloudCheck.allowed(app) && (!prefs.getBoolean(ASKED, false) || activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) -> "default"
        else -> "denied"
    }

    // Why there's no address, in words to show.
    open class Refused(why: String) : Exception(why)
    class LetGo : Refused("This phone isn't paired with that computer any more.")

    companion object {
        const val PERMISSION = 5
        private const val ASKED = "askedPushNotify"
        private const val SERVICE = "https://push.boldbridge.ai"
        private val COMPUTER = Regex("[A-Za-z0-9_-]{87}")
        private val ADDRESS = Regex("https://push\\.boldbridge\\.ai/v1/send/[A-Za-z0-9_-]{40,3000}")
        private val main = Handler(Looper.getMainLooper())
        // One at a time, so a computer let go of while its keys were being made has none after.
        private val work = Executors.newSingleThreadExecutor()

        // A computer let go of (MainActivity.forget): its keys go with it, and what it had said.
        fun letGo(context: Context, relay: String) {
            val had = PushVault.drop(context, relay)
            BridgeMessages.clear(context, relay)
            work.execute { if (PushVault.drop(context, relay) || had) noneLeft(context) }
        }

        // On for no computer: Google's address for this phone is given up too, if it can be told now
        // (the page asks how things are next, and waits for this).
        private fun noneLeft(context: Context) {
            if (PushVault.any(context) || firebase(context) == null) return
            @Suppress("DEPRECATION")
            runCatching { Tasks.await(FirebaseMessaging.getInstance().deleteToken(), 5, TimeUnit.SECONDS) }
        }

        // Why this phone can't have them, if it can't.
        private fun unavailable(context: Context): String? = when {
            firebase(context) == null -> "This version of the Bridge AI app can't get notifications yet. They come with an update."
            GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(context) != ConnectionResult.SUCCESS -> "Notifications come through Google Play services, which this phone doesn't have, or which needs an update."
            else -> null
        }

        // Google's messaging, started here by hand and only when it's asked for: with the four values the
        // app was built with (app/build.gradle.kts), or null without them.
        @Synchronized private fun firebase(context: Context): FirebaseApp? = runCatching {
            if (listOf(BuildConfig.FIREBASE_PROJECT_ID, BuildConfig.FIREBASE_APP_ID, BuildConfig.FIREBASE_API_KEY, BuildConfig.FIREBASE_SENDER_ID).any { it.isEmpty() }) return null
            FirebaseApp.getApps(context).firstOrNull() ?: FirebaseApp.initializeApp(context, FirebaseOptions.Builder()
                .setProjectId(BuildConfig.FIREBASE_PROJECT_ID)
                .setApplicationId(BuildConfig.FIREBASE_APP_ID)
                .setApiKey(BuildConfig.FIREBASE_API_KEY)
                .setGcmSenderId(BuildConfig.FIREBASE_SENDER_ID)
                .build())
        }.getOrNull()

        // Google's address for this phone. (Its newer installation ids aren't the same thing: the
        // notification service takes tokens, push/worker.js, and an app has one or the other.)
        @Suppress("DEPRECATION")
        private fun token(seconds: Long): String = runCatching { Tasks.await(FirebaseMessaging.getInstance().token, seconds, TimeUnit.SECONDS) }
            .getOrElse { throw Refused("Google didn't give this phone an address for notifications. Check the connection, then try again.") }
        private fun hash(token: String) = PushOpen.b64u(MessageDigest.getInstance("SHA-256").digest(token.toByteArray()))
    }

    // The address a computer sends to, with its keys: the one it had (was), if that's still for the
    // address Google gives this phone, or one from the notification service, kept for next time.
    private fun addressed(relay: String, key: String, was: PushVault.Computer?, tokenSeconds: Long, seconds: Int): PushVault.Computer {
        val token = token(tokenSeconds)
        if (was != null && was.endpoint.isNotEmpty() && was.token == hash(token)) return was
        val conn = URL("$SERVICE/v1/address").openConnection() as HttpURLConnection
        val got = try {
            conn.requestMethod = "POST"
            conn.connectTimeout = seconds * 1000
            conn.readTimeout = seconds * 1000
            conn.instanceFollowRedirects = false
            conn.useCaches = false
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json")
            conn.setRequestProperty("User-Agent", "BridgeAI/${BuildConfig.VERSION_NAME} (Android)")
            conn.outputStream.use { it.write(JSONObject().put("platform", "android").put("token", token).put("key", key).toString().toByteArray()) }
            when (conn.responseCode) {
                200 -> JSONObject(conn.inputStream.use { String(it.readNBytesUpTo(8192)) })
                429 -> throw Refused("That was too many tries at once. Wait a minute, then try again.")
                503 -> throw Refused("Bridge AI's notification service isn't on for Android phones right now. Try again later.")
                else -> throw Refused("Bridge AI's notification service didn't take this phone (${conn.responseCode}). Try again later.")
            }
        } finally { conn.disconnect() }
        val endpoint = got.optString("endpoint").takeIf { ADDRESS.matches(it) } ?: throw Refused("Bridge AI's notification service gave no address for this phone. Try again later.")
        val c = PushVault.Computer(relay, key, was?.keys ?: PushOpen.makeKeys(), hash(token), endpoint, got.optInt("max").takeIf { it in 500..4000 } ?: 2700)
        val kept = runCatching { PushVault.put(app, c) }.getOrElse { throw Refused("This phone couldn't keep its keys for notifications. Make some room on it, then try again.") }
        return if (kept) c else throw LetGo()
    }

    // (InputStream.readNBytes comes with Android 13.)
    private fun java.io.InputStream.readNBytesUpTo(most: Int): ByteArray {
        val buf = ByteArray(most)
        var n = 0
        while (n < most) { val r = read(buf, n, most - n); if (r < 0) break; n += r }
        return buf.copyOf(n)
    }
}
