package dev.bridgeai.phone

import org.json.JSONObject
import java.math.BigInteger
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.SecureRandom
import java.security.interfaces.ECPrivateKey
import java.security.interfaces.ECPublicKey
import java.security.spec.ECFieldFp
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPrivateKeySpec
import java.security.spec.ECPublicKeySpec
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

// Opening a notification your computer sealed for this phone: Web Push's encryption (RFC 8291, one
// record of RFC 8188's aes128gcm), as server/webpush.js makes it, with the phone's own cryptography.
// Nothing here is Android's, so it's tested as it is (src/test, on test/fixtures/push-vectors.json).
object PushOpen {
    // This phone's keys for one computer: a P-256 pair (the private number, 32 bytes; the public
    // point, 65) and the 16 bytes both know, which the computer is given (Push.kt).
    class Keys(val priv: ByteArray, val pub: ByteArray, val auth: ByteArray)

    private const val HEAD = 16 + 4 + 1 + 65 // the salt, the record's size, the sender's key and its length
    private const val TAG = 16
    private const val MOST = 4096 // Google passes on no more than this in all
    private const val LAST = 2 // what ends the text in a last (here, the only) record, before any padding

    private val curve: ECParameterSpec by lazy {
        AlgorithmParameters.getInstance("EC").run { init(ECGenParameterSpec("secp256r1")); getParameterSpec(ECParameterSpec::class.java) }
    }

    fun makeKeys(): Keys {
        val pair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
        val w = (pair.public as ECPublicKey).w
        return Keys(fixed((pair.private as ECPrivateKey).s), byteArrayOf(4) + fixed(w.affineX) + fixed(w.affineY), ByteArray(16).also { SecureRandom().nextBytes(it) })
    }

    // The text in b (base64url), or null: not for these keys, changed on the way, or not a sealed
    // message at all.
    fun open(b: String, keys: Keys): String? = runCatching { text(unseal(unb64u(b) ?: return null, keys) ?: return null) }.getOrNull()

    private fun unseal(sealed: ByteArray, keys: Keys): ByteArray? {
        if (keys.auth.size != 16 || sealed.size > MOST || sealed.size < HEAD + 1 + TAG) return null
        val salt = sealed.copyOfRange(0, 16)
        val record = ByteBuffer.wrap(sealed, 16, 4).int.toLong() and 0xffffffffL
        if (sealed[20].toInt() != 65) return null
        val theirs = sealed.copyOfRange(21, HEAD)
        val box = sealed.copyOfRange(HEAD, sealed.size)
        // One record alone, so shorter than it says a record is (RFC 8291, section 4).
        if (box.size >= record) return null
        val agree = KeyAgreement.getInstance("ECDH")
        agree.init(KeyFactory.getInstance("EC").generatePrivate(ECPrivateKeySpec(BigInteger(1, keys.priv), curve)))
        agree.doPhase(KeyFactory.getInstance("EC").generatePublic(ECPublicKeySpec(pointOf(theirs) ?: return null, curve)), true)
        val ikm = hkdf(keys.auth, agree.generateSecret(), "WebPush: info\u0000".toByteArray() + keys.pub + theirs, 32)
        val key = hkdf(salt, ikm, "Content-Encoding: aes128gcm\u0000".toByteArray(), 16)
        val nonce = hkdf(salt, ikm, "Content-Encoding: nonce\u0000".toByteArray(), 12)
        // (Throws unless every byte is as it was sealed.)
        val padded = Cipher.getInstance("AES/GCM/NoPadding").run {
            init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(TAG * 8, nonce))
            doFinal(box)
        }
        val end = padded.indexOfLast { it.toInt() != 0 }
        return if (end >= 0 && padded[end].toInt() == LAST) padded.copyOf(end) else null
    }

    // A point as sent (4, x, y), only if it's on the curve: one that isn't could be made to draw the
    // private key out.
    private fun pointOf(b: ByteArray): ECPoint? {
        if (b.size != 65 || b[0].toInt() != 4) return null
        val x = BigInteger(1, b.copyOfRange(1, 33))
        val y = BigInteger(1, b.copyOfRange(33, 65))
        val p = (curve.curve.field as ECFieldFp).p
        if (x >= p || y >= p) return null
        val right = x.pow(3).add(curve.curve.a.multiply(x)).add(curve.curve.b).mod(p)
        return if (y.pow(2).mod(p) == right) ECPoint(x, y) else null
    }

    // HKDF with SHA-256 (RFC 5869), for no more than one block of it.
    private fun hkdf(salt: ByteArray, ikm: ByteArray, info: ByteArray, length: Int): ByteArray =
        hmac(hmac(salt, ikm), info + 1).copyOf(length)

    private fun hmac(key: ByteArray, data: ByteArray): ByteArray = Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(key, "HmacSHA256")); doFinal(data) }

    // A number as 32 bytes, whatever Java makes of it (a sign byte in front, leading zeros dropped).
    private fun fixed(n: BigInteger): ByteArray = n.toByteArray().let { b -> if (b.size >= 32) b.copyOfRange(b.size - 32, b.size) else ByteArray(32 - b.size) + b }

    private fun text(b: ByteArray): String = Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(b)).toString()

    fun b64u(b: ByteArray): String = Base64.getUrlEncoder().withoutPadding().encodeToString(b)
    fun unb64u(s: String): ByteArray? = runCatching { Base64.getUrlDecoder().decode(s) }.getOrNull()
}

// What came of an answer pressed on a notification, in a few words. m is the page's: { ok, said?, why? }
// (window.bridgeAnswerNote, relay/web/shell.js), why being no when the computer didn't take it (it asks
// something else by now, say), offline when it never went, and unpaired when it couldn't: this phone
// has no pairing with that computer any more. Anything else, and nobody here can know:
// it was on its way when the link went, and may have been typed.
object NoteAnswer {
    const val UNSURE = "The connection dropped, so it may or may not have been answered. Open Bridge AI to see."
    fun words(m: JSONObject, label: String): String = when {
        m.opt("ok") == true -> said(m).ifEmpty { "Answered: $label" }
        m.opt("why") == "no" -> said(m).ifEmpty { "That wasn't answered. See what it asks now." }
        m.opt("why") == "offline" -> "Your computer is offline, so nothing was answered."
        m.opt("why") == "unpaired" -> "This phone isn't paired with that computer any more, so nothing was answered."
        else -> UNSURE
    }
    private fun said(m: JSONObject) = (m.opt("said") as? String).orEmpty().trim().take(200)
}

// What a notification says, once it's opened: { title, body, url, tag, kind, silent?, actions? }
// (push/README.md). Sealed by your computer, but its words are an agent's, so they're only ever
// text: cut to a length, with nothing in them that could hide or turn round what they say, and an
// address only of Bridge AI's own page.
class PushNote(val title: String, val body: String, val url: String, val tag: String?, val kind: String, val silent: Boolean, val actions: List<Action>) {
    // A button: safe, when it lets nothing happen (a No), so it needs no unlocked phone.
    class Action(val title: String, val token: String, val safe: Boolean)

    // What it says, in parts to draw (NoteActivity.ask), all of it: an agent's question on its first
    // line, what that's about under it (the command, say), and last, how many more wait on you.
    class Parts(val ask: String, val about: String, val more: String)

    companion object {
        const val NEEDS_YOU = "needs-you"
        private val MORE = Regex("1 more waits on you|\\d+ more wait on you") // (server/notify.js alsoWaiting)
        fun parts(kind: String, body: String): Parts {
            if (kind != NEEDS_YOU) return Parts(body, "", "")
            val lines = body.split('\n')
            val more = lines.last().takeIf { lines.size > 1 && MORE.matches(it) }
            return Parts(lines[0], lines.subList(1, lines.size - (if (more == null) 0 else 1)).joinToString("\n"), more.orEmpty())
        }

        private const val TITLE = 200
        private const val BODY = 2000
        private const val BUTTON = 60
        private const val BUTTONS = 3 // as many as Android shows
        private val TOKEN = Regex("[A-Za-z0-9_.-]{1,2000}")
        private val PAGE = Regex("/(\\?[^#]*)?")
        // Characters that don't show, and those that turn round the ones after them.
        private val HIDDEN = Regex("[\\p{Cc}&&[^\\n]]|[\\u202A-\\u202E\\u2066-\\u2069]")

        // Bridge AI's own page, at one of its links: never another site, a script or a file.
        fun isPage(url: String) = url.length <= 2000 && PAGE.matches(url) && !HIDDEN.containsMatchIn(url) && '\n' !in url

        fun of(text: String): PushNote? {
            val o = runCatching { JSONObject(text) }.getOrNull() ?: return null
            fun words(from: JSONObject, name: String) = (from.opt(name) as? String).orEmpty().replace("\r\n", "\n").replace('\t', ' ').replace(HIDDEN, "\uFFFD").trim()
            val title = words(o, "title").replace('\n', ' ').ifEmpty { return null }
            val body = words(o, "body")
            val list = o.optJSONArray("actions")
            val buttons = (0 until (list?.length() ?: 0)).mapNotNull { i ->
                val a = list?.optJSONObject(i) ?: return@mapNotNull null
                val name = words(a, "title").replace('\n', ' ')
                val token = a.opt("token") as? String ?: return@mapNotNull null
                // (One whose name wouldn't all show isn't offered: it could say yes to more than it reads as.)
                if (name.isEmpty() || name.length > BUTTON || !TOKEN.matches(token)) null else Action(name, token, a.opt("safe") == true)
            }.take(BUTTONS)
            // Never a Yes under words that don't all show.
            val whole = title.length <= TITLE && body.length <= BODY
            return PushNote(
                cut(title, TITLE), cut(body, BODY),
                (o.opt("url") as? String)?.takeIf(::isPage) ?: "/",
                (o.opt("tag") as? String)?.takeIf { it.isNotEmpty() && it.length <= 300 },
                (o.opt("kind") as? String).orEmpty().take(40),
                o.opt("silent") == true,
                if (whole) buttons else buttons.filter { it.safe },
            )
        }

        // (Not in the middle of a letter that takes two of Java's.)
        private fun cut(s: String, n: Int): String {
            if (s.length <= n) return s
            val end = if (s[n - 2].isHighSurrogate()) n - 2 else n - 1
            return "${s.take(end).trimEnd()}…"
        }
    }
}
