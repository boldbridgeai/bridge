package dev.bridgeai.phone

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.util.Patterns
import android.webkit.WebResourceResponse
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FilterInputStream
import java.io.InputStream
import java.io.RandomAccessFile
import java.util.UUID

// What you share to Bridge AI from another app (ShareActivity, Android's share sheet): photos,
// videos, files, links and words. Each file is copied into a folder of the app's own (its cache,
// never backed up), as it streams, one 2 GB at most and 50 things at once, with batch.json beside
// them; the phone page (relay/web/shell.js bridgeRelay.shared) asks where they go and reads each one
// at /_relay/shared/<id>/<n> (serve, a part at a time), and once they're sent or let go, they're
// deleted. Only the newest is held: sharing again lets go of the one before; one nobody sent or let
// go goes after a day. Nothing is sent anywhere from here.
//
// Only content:// addresses are read: a file:// address another app hands over could name this
// app's own files (its pairing among them), so it's refused, as is anything of this app's own.
object SharedFiles {
    const val EACH = 2L * 1024 * 1024 * 1024 // the most one file can be (server/transfers.js PHONE_EACH)
    const val MOST = 50
    private const val WORDS = 100_000
    private const val KEEP_MS = 24 * 3600 * 1000L
    private val ID = Regex("^[A-Za-z0-9-]{8,64}$")

    private fun root(c: Context) = File(c.cacheDir, "shared")

    class Took(val id: String?, val why: String?, val left: List<String>)

    // What an ACTION_SEND or ACTION_SEND_MULTIPLE shares, as a new batch (on a thread of its own:
    // a big video takes a while). id null: nothing could be taken, and why.
    fun take(c: Context, intent: Intent): Took {
        val id = UUID.randomUUID().toString()
        val dir = File(root(c), id)
        if (!dir.mkdirs()) return Took(null, "Bridge AI couldn't take them: this phone may be out of space.", emptyList())
        val items = JSONArray()
        val left = JSONArray()
        val leftNames = mutableListOf<String>()
        for (uri in streams(intent)) {
            if (items.length() >= MOST) { left.put(JSONObject().put("name", "file").put("size", 0).put("why", "many")); continue }
            val n = items.length()
            val (name, known) = describe(c, uri)
            if (known != null && known > EACH) { left.put(JSONObject().put("name", name).put("size", known).put("why", "big")); leftNames.add(name); continue }
            val to = File(dir, n.toString())
            val size = runCatching { copy(c, uri, to) }.getOrNull()
            if (size == null) { to.delete(); continue }
            if (size < 0) { to.delete(); left.put(JSONObject().put("name", name).put("size", -size).put("why", "big")); leftNames.add(name); continue }
            val type = (c.contentResolver.getType(uri) ?: intent.type)?.takeIf { '/' in it && it != "*/*" } ?: "application/octet-stream"
            items.put(JSONObject().put("n", n).put("kind", "file").put("name", name).put("type", type).put("size", size))
        }
        val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim()?.take(WORDS)
        if (!text.isNullOrEmpty() && items.length() < MOST) {
            val link = Patterns.WEB_URL.matcher(text).matches() && Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(text)
            val name = if (link) Uri.parse(text).host ?: "Link" else "Text"
            items.put(JSONObject().put("n", items.length()).put("kind", if (link) "link" else "text").put("name", name).put("type", if (link) "text/uri-list" else "text/plain").put("size", text.toByteArray().size).put("text", text))
        }
        if (items.length() == 0) {
            dir.deleteRecursively()
            val why = leftNames.firstOrNull()?.let { "$it is too big to send from the phone: a file can be 2 GB at most." } ?: "Nothing here Bridge AI can take. Share photos, videos, files, links or words."
            return Took(null, why, leftNames)
        }
        File(dir, "batch.json").writeText(JSONObject().put("id", id).put("at", System.currentTimeMillis() / 1000.0).put("items", items).put("left", left).toString())
        // The one before goes (only the newest is held).
        root(c).listFiles()?.forEach { if (it.name != id) it.deleteRecursively() }
        return Took(id, null, leftNames)
    }

    // The files shared: content:// addresses of other apps only.
    private fun streams(intent: Intent): List<Uri> {
        val all = mutableListOf<Uri>()
        if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
            val list = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
            else @Suppress("DEPRECATION") intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
            list?.let { all.addAll(it) }
        } else {
            val one = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            else @Suppress("DEPRECATION") intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
            one?.let { all.add(it) }
        }
        return all.filter { it.scheme == "content" && it.authority?.startsWith(BuildConfig.APPLICATION_ID) != true }
    }

    // Its name (as the other app gives it, made safe) and size, when it says.
    private fun describe(c: Context, uri: Uri): Pair<String, Long?> {
        var name: String? = null
        var size: Long? = null
        runCatching {
            c.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cur ->
                if (cur.moveToFirst()) {
                    val ni = cur.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val si = cur.getColumnIndex(OpenableColumns.SIZE)
                    if (ni >= 0 && !cur.isNull(ni)) name = cur.getString(ni)
                    if (si >= 0 && !cur.isNull(si)) size = cur.getLong(si)
                }
            }
        }
        return clean(name ?: uri.lastPathSegment ?: "file") to size
    }

    // A file's name as it's kept here: one part of a path, nothing hidden. (The computer makes it safe
    // again for itself: server/transfers.js phoneName.)
    fun clean(name: String): String {
        var s = name.replace(Regex("[\\p{Cf}]"), "").replace(Regex("[\\\\/:*?\"<>|\\x00-\\x1f]+"), "-").trim().trimStart('.', ' ')
        if (s.length > 200) s = s.take(200)
        return s.ifEmpty { "file" }
    }

    // Copied as it comes: its size, or minus how far it got when it's over EACH (one that didn't say
    // its size), or null when it couldn't be read.
    private fun copy(c: Context, uri: Uri, to: File): Long? {
        val input = c.contentResolver.openInputStream(uri) ?: return null
        var n = 0L
        input.use { inp ->
            to.outputStream().use { out ->
                val buf = ByteArray(256 * 1024)
                while (true) {
                    val r = inp.read(buf)
                    if (r < 0) break
                    n += r
                    if (n > EACH) return -n
                    out.write(buf, 0, r)
                }
            }
        }
        return n
    }

    // The batch held now (batch.json), or null; anything older than a day goes.
    fun current(c: Context): JSONObject? {
        val dirs = root(c).listFiles()?.filter { it.isDirectory } ?: return null
        val now = System.currentTimeMillis()
        var newest: JSONObject? = null
        for (d in dirs) {
            val b = runCatching { JSONObject(File(d, "batch.json").readText()) }.getOrNull()
            if (b == null || b.optString("id") != d.name || !ID.matches(d.name) || now - (b.optDouble("at") * 1000).toLong() > KEEP_MS) { d.deleteRecursively(); continue }
            if (newest == null || b.optDouble("at") > newest.optDouble("at")) newest = b
        }
        return newest
    }

    // For the page: the batch, as JSON, or "null".
    fun json(c: Context): String = current(c)?.toString() ?: "null"

    // Sent, or let go: deleted.
    fun done(c: Context, id: String) {
        if (ID.matches(id)) File(root(c), id).deleteRecursively()
    }

    // A file of the batch held now: /_relay/shared/<id>/<n>, all of it or the part a Range asks for.
    // Anything else is a 404: another batch, one let go, a number it hasn't.
    fun serve(c: Context, path: String, range: String?): WebResourceResponse {
        val parts = path.trim('/').split('/') // _relay, shared, id, n
        val batch = current(c)
        val n = parts.getOrNull(3)?.toIntOrNull()
        val item = if (parts.size == 4 && batch != null && parts[2] == batch.optString("id") && n != null) {
            val items = batch.optJSONArray("items") ?: JSONArray()
            (0 until items.length()).map { items.getJSONObject(it) }.find { it.optInt("n", -1) == n && it.optString("kind") == "file" }
        } else null
        val file = item?.let { File(File(root(c), batch!!.optString("id")), n.toString()) }
        if (item == null || file == null || !file.isFile) return WebResourceResponse("text/plain", "utf-8", 404, "Not found", mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(ByteArray(0)))
        val size = file.length()
        val headers = mutableMapOf("Cache-Control" to "no-store", "X-Content-Type-Options" to "nosniff", "Accept-Ranges" to "bytes")
        val type = item.optString("type", "application/octet-stream")
        val m = range?.let { Regex("^bytes=(\\d+)-(\\d*)$").find(it.trim()) }
        val a = m?.groupValues?.get(1)?.toLongOrNull()
        if (m != null && a != null && a < size) {
            val b = minOf(m.groupValues[2].toLongOrNull() ?: (size - 1), size - 1)
            if (b >= a) {
                val raf = RandomAccessFile(file, "r").apply { seek(a) }
                headers["Content-Range"] = "bytes $a-$b/$size"
                headers["Content-Length"] = (b - a + 1).toString()
                return WebResourceResponse(type, null, 206, "Partial Content", headers, Part(raf, b - a + 1))
            }
        }
        headers["Content-Length"] = size.toString()
        return WebResourceResponse(type, null, 200, "OK", headers, file.inputStream())
    }

    // count bytes of a file from where it's been sought to.
    private class Part(private val raf: RandomAccessFile, private var left: Long) : FilterInputStream(null as InputStream?) {
        override fun read(): Int = if (left <= 0) -1 else raf.read().also { if (it >= 0) left-- }
        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (left <= 0) return -1
            val r = raf.read(b, off, minOf(len.toLong(), left).toInt())
            if (r > 0) left -= r
            return r
        }
        override fun available(): Int = minOf(left, Int.MAX_VALUE.toLong()).toInt()
        override fun close() = raf.close()
    }
}
