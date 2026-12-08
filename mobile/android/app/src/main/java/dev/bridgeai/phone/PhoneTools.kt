package dev.bridgeai.phone

import android.app.Activity
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PersistableBundle
import android.provider.DocumentsContract
import android.util.Base64
import android.webkit.WebView
import androidx.core.content.FileProvider
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import com.google.mlkit.vision.segmentation.subject.SubjectSegmentation
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenterOptions
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.util.concurrent.Executors

// The phone's own tools (src/phonetools), what only the app can do for them: Scan Paper (ML Kit's
// document scanner, which finds the page's edges and straightens it), reading the text in a picture
// (ML Kit, its Latin model inside the app) and cutting out what's in front (ML Kit's subject
// segmentation), reading a picture the page can't (HEIC: Android's own decoder), saving what a tool
// made (Android's Save to, where you pick) or sharing it (the share sheet), and copying a password
// marked as sensitive, taken off the clipboard after 90 seconds. The pictures never leave the phone.
// Share in Bridge AI (src/share/out.js) uses the share sheet too, for what comes from your computer:
// a big file (a video of the screen) a part at a time, each written as it comes, so it never sits
// in memory whole.
//
// A message channel (window.bridgeTools) offered to the page of tools bundled in the app and to the
// phone page at the relay showing now, which asks for Bridge AI's frame (relay/web/shell.js
// bridgeRelay.tools); the app answers their main frame alone.
class PhoneTools(private val activity: Activity) : WebViewCompat.WebMessageListener {
    // The phone page that may also ask (MainActivity sets it with the relay showing).
    var relay: String? = null

    // Parts of a file left from before (the app closed while one came) go as the app starts: no page
    // has started one since.
    init { runCatching { File(activity.cacheDir, "parts").deleteRecursively() } }

    override fun onPostMessage(view: WebView, message: WebMessageCompat, sourceOrigin: Uri, isMainFrame: Boolean, reply: JavaScriptReplyProxy) {
        val origin = RelayPage.originOf(sourceOrigin)
        if (!isMainFrame || origin == null || (origin != ORIGIN && origin != relay)) return
        val m = runCatching { JSONObject(message.data ?: return) }.getOrNull() ?: return
        val id = m.optInt("id")
        val answer: (Any?, String?) -> Unit = { result, error ->
            val out = JSONObject().put("id", id)
            if (error != null) out.put("error", error) else out.put("result", result ?: JSONObject.NULL)
            main.post { runCatching { reply.postMessage(out.toString()) } }
        }
        when (val op = m.optString("op")) {
            "caps" -> answer(caps(), null)
            "scan" -> scan(answer)
            "save" -> save(m.optJSONArray("files"), answer)
            "share" -> share(m.optJSONArray("files"), answer)
            "part" -> work.execute { try { answer(part(m), null) } catch (e: Exception) { answer(null, e.message ?: "It couldn't be kept on the phone.") } }
            "drop" -> { refOf(m)?.let { File(activity.cacheDir, "parts/$it").delete() }; answer(JSONObject().put("done", true), null) }
            "copy" -> copy(m.optString("text"), answer)
            "ocr", "cutout", "decode" -> work.execute {
                try {
                    val data = Base64.decode(m.optString("data"), Base64.DEFAULT)
                    require(data.isNotEmpty() && data.size <= MOST) { "That picture couldn't be read." }
                    answer(picture(op, data), null)
                } catch (e: Exception) { answer(null, e.message ?: "That picture couldn't be read.") }
            }
            else -> answer(null, "Unknown request")
        }
    }

    // What this phone can do: the scanner and Remove Background need Google Play services (their
    // screens and models come with it); reading text is inside the app.
    private fun caps(): JSONObject {
        val play = GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(activity) == ConnectionResult.SUCCESS
        return JSONObject().put("scan", play).put("ocr", true).put("cutout", play).put("decode", Build.VERSION.SDK_INT >= 28)
            .put("save", true).put("share", true).put("copy", true).put("parts", true)
    }

    // ---------- Scan Paper ----------
    private var scanning: ((Any?, String?) -> Unit)? = null
    private fun scan(answer: (Any?, String?) -> Unit) {
        if (scanning != null) return answer(null, "A scan is already open.")
        val options = GmsDocumentScannerOptions.Builder()
            .setGalleryImportAllowed(true)
            .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
            .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
            .build()
        scanning = answer
        GmsDocumentScanning.getClient(options).getStartScanIntent(activity)
            .addOnSuccessListener { sender -> runCatching { activity.startIntentSenderForResult(sender, SCAN, null, 0, 0, 0) }.onFailure { done(null, "The scanner couldn't open.") } }
            .addOnFailureListener { e -> done(null, "The scanner couldn't open: ${e.message ?: "Google Play services may need an update."}") }
    }
    private fun done(result: Any?, error: String?) { val a = scanning; scanning = null; a?.invoke(result, error) }

    // ---------- What comes back from Android's screens ----------
    // true when it was for these tools (MainActivity.onActivityResult asks first).
    fun onResult(requestCode: Int, resultCode: Int, data: Intent?): Boolean {
        when (requestCode) {
            SCAN -> {
                if (resultCode != Activity.RESULT_OK) { done(JSONObject().put("cancelled", true), null); return true }
                val pages = GmsDocumentScanningResult.fromActivityResultIntent(data)?.pages.orEmpty()
                work.execute {
                    try {
                        val out = JSONArray()
                        for (p in pages) activity.contentResolver.openInputStream(p.imageUri)?.use { out.put(Base64.encodeToString(it.readBytes(), Base64.NO_WRAP)) }
                        done(JSONObject().put("pages", out), null)
                    } catch (e: Exception) { done(null, "The scanned pages couldn't be read: ${e.message}") }
                }
            }
            SAVE_ONE, SAVE_MANY -> {
                val (files, answer) = saving ?: return true
                saving = null
                val uri = data?.data
                if (resultCode != Activity.RESULT_OK || uri == null) { answer(JSONObject().put("cancelled", true), null); return true }
                work.execute {
                    try {
                        if (requestCode == SAVE_ONE) write(uri, files.getJSONObject(0))
                        else {
                            val parent = DocumentsContract.buildDocumentUriUsingTree(uri, DocumentsContract.getTreeDocumentId(uri))
                            for (i in 0 until files.length()) {
                                val f = files.getJSONObject(i)
                                val made = DocumentsContract.createDocument(activity.contentResolver, parent, f.optString("type", "application/octet-stream"), nameOf(f)) ?: throw IllegalStateException("A file couldn't be made there.")
                                write(made, f)
                            }
                        }
                        answer(JSONObject().put("done", true), null)
                    } catch (e: Exception) { answer(null, e.message ?: "It couldn't be saved there.") }
                }
            }
            else -> return false
        }
        return true
    }

    // ---------- Saving and sharing ----------
    // One file: Android's Save to (Files, Drive, a folder), named as the tool named it. Several: a
    // folder you pick, each in it.
    private var saving: Pair<JSONArray, (Any?, String?) -> Unit>? = null
    private fun save(files: JSONArray?, answer: (Any?, String?) -> Unit) {
        if (files == null || files.length() == 0 || files.length() > 200) return answer(null, "There's nothing to save.")
        saving?.second?.invoke(JSONObject().put("cancelled", true), null)
        saving = files to answer
        val one = files.length() == 1
        val intent = if (one) Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(files.getJSONObject(0).optString("type", "application/octet-stream")).putExtra(Intent.EXTRA_TITLE, nameOf(files.getJSONObject(0)))
        else Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
        runCatching { activity.startActivityForResult(intent, if (one) SAVE_ONE else SAVE_MANY) }.onFailure { saving = null; answer(null, "This phone has no place to save files to.") }
    }
    private fun write(uri: Uri, f: JSONObject) {
        val bytes = Base64.decode(f.optString("data"), Base64.DEFAULT)
        activity.contentResolver.openOutputStream(uri, "wt")?.use { it.write(bytes) } ?: throw IllegalStateException("It couldn't be written there.")
    }
    // Its name only, never a path.
    private fun nameOf(f: JSONObject) = f.optString("name").replace('/', '-').replace('\\', '-').take(200).ifBlank { "File" }.let { if (it.startsWith(".")) "File$it" else it }

    // A part of a file to share (in order: at, where it goes, is how much there is so far; 0 starts
    // it, and any other one left from before goes). In the app's cache, until it's shared or dropped.
    // A part is PART_MOST at most and the file PARTS_MOST, and room is kept on the phone besides it
    // (ROOM): a page can't fill the phone's storage with parts.
    private fun refOf(m: JSONObject) = m.optString("ref").takeIf { REF.matches(it) }
    private fun part(m: JSONObject): JSONObject {
        val ref = refOf(m) ?: throw IllegalArgumentException("That part isn't one of a file being shared.")
        val data = m.optString("data")
        if (data.length > PART_MOST / 3 * 4 + 16) throw IllegalArgumentException("That part is too big.")
        val bytes = Base64.decode(data, Base64.DEFAULT)
        val dir = File(activity.cacheDir, "parts").apply { mkdirs() }
        val file = File(dir, ref)
        val at = m.optLong("at", -1)
        if (at == 0L) dir.listFiles()?.forEach { it.delete() }
        if (at != (if (file.exists()) file.length() else 0L)) throw IllegalStateException("A part of it went missing on the way. Try again.")
        if (at + bytes.size > PARTS_MOST) { file.delete(); throw IllegalStateException("It's too big to share from this phone.") }
        if (dir.usableSpace < bytes.size + ROOM) { file.delete(); throw IllegalStateException("This phone hasn't the room for it. Free some space, then try again.") }
        FileOutputStream(file, true).use { it.write(bytes) }
        return JSONObject().put("got", file.length())
    }

    // The share sheet: another app, Nearby Share, a message. The files are the app's own for the
    // moment (a folder of its cache, given only to the app you pick), cleared the next time. A file
    // that came in parts (ref) is moved there whole.
    private fun share(files: JSONArray?, answer: (Any?, String?) -> Unit) {
        if (files == null || files.length() == 0 || files.length() > 200) return answer(null, "There's nothing to share.")
        work.execute {
            try {
                val dir = File(activity.cacheDir, "tools").apply { deleteRecursively(); mkdirs() }
                val uris = ArrayList<Uri>()
                var type: String? = null
                for (i in 0 until files.length()) {
                    val f = files.getJSONObject(i)
                    val file = File(dir, "$i").apply { mkdirs() }.resolve(nameOf(f))
                    val ref = refOf(f)
                    if (ref != null) {
                        val kept = File(activity.cacheDir, "parts/$ref")
                        if (!kept.exists() || !kept.renameTo(file)) throw IllegalStateException("It isn't on the phone any more. Share it again.")
                    } else file.writeBytes(Base64.decode(f.optString("data"), Base64.DEFAULT))
                    uris.add(FileProvider.getUriForFile(activity, "${activity.packageName}.tools", file))
                    val t = f.optString("type", "application/octet-stream")
                    type = if (type == null || type == t) t else "*/*"
                }
                val send = if (uris.size == 1) Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, uris[0])
                else Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
                send.setType(type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                main.post {
                    runCatching { activity.startActivity(Intent.createChooser(send, null)) }
                        .onSuccess { answer(JSONObject().put("done", true), null) }
                        .onFailure { answer(null, "There's no app to share it with.") }
                }
            } catch (e: Exception) { answer(null, e.message ?: "It couldn't be shared.") }
        }
    }

    // ---------- A password ----------
    // On the clipboard marked sensitive (Android 13 and later hide it from the clipboard's preview
    // and keyboards' suggestions), and taken off after 90 seconds unless something else was copied.
    private var copied: ClipData? = null
    private fun copy(text: String, answer: (Any?, String?) -> Unit) {
        if (text.isEmpty() || text.length > 1024) return answer(null, "There's nothing to copy.")
        val cm = activity.getSystemService(ClipboardManager::class.java) ?: return answer(null, "This phone has no clipboard.")
        val clip = ClipData.newPlainText("Password", text)
        clip.description.extras = PersistableBundle().apply {
            putBoolean(if (Build.VERSION.SDK_INT >= 33) ClipDescription.EXTRA_IS_SENSITIVE else "android.content.extra.IS_SENSITIVE", true)
        }
        cm.setPrimaryClip(clip)
        copied = clip
        var since = false
        val changed = ClipboardManager.OnPrimaryClipChangedListener { since = true }
        main.post { cm.addPrimaryClipChangedListener(changed) }
        main.postDelayed({
            cm.removePrimaryClipChangedListener(changed)
            if (copied === clip && !since) { if (Build.VERSION.SDK_INT >= 28) cm.clearPrimaryClip() else cm.setPrimaryClip(ClipData.newPlainText("", "")) }
            if (copied === clip) copied = null
        }, CLEARS * 1000L)
        answer(JSONObject().put("done", true).put("clears", CLEARS), null)
    }

    // ---------- A picture ----------
    // As the phone shows it (turned as the camera says), no bigger than ML Kit needs.
    private fun bitmap(data: ByteArray, most: Int = 4096): Bitmap {
        if (Build.VERSION.SDK_INT >= 28) {
            return ImageDecoder.decodeBitmap(ImageDecoder.createSource(ByteBuffer.wrap(data))) { d, info, _ ->
                d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                val side = maxOf(info.size.width, info.size.height)
                if (side > most) d.setTargetSize(info.size.width * most / side, info.size.height * most / side)
            }
        }
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / sample > most) sample *= 2
        val b = BitmapFactory.decodeByteArray(data, 0, data.size, BitmapFactory.Options().apply { inSampleSize = sample })
            ?: throw IllegalArgumentException("That picture is a kind this phone can't read.")
        val turn = when (ExifInterface(ByteArrayInputStream(data)).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
            ExifInterface.ORIENTATION_ROTATE_90 -> 90f
            ExifInterface.ORIENTATION_ROTATE_180 -> 180f
            ExifInterface.ORIENTATION_ROTATE_270 -> 270f
            else -> 0f
        }
        return if (turn == 0f) b else Bitmap.createBitmap(b, 0, 0, b.width, b.height, Matrix().apply { postRotate(turn) }, true)
    }

    private fun picture(op: String, data: ByteArray): JSONObject {
        val image = bitmap(data)
        return when (op) {
            "ocr" -> {
                val text = Tasks.await(TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS).process(InputImage.fromBitmap(image, 0)))
                JSONObject().put("text", text.text)
            }
            "cutout" -> {
                val options = SubjectSegmenterOptions.Builder().enableForegroundBitmap().build()
                val found = try { Tasks.await(SubjectSegmentation.getClient(options).process(InputImage.fromBitmap(image, 0))) } catch (e: Exception) {
                    throw IllegalStateException("Remove Background isn't ready on this phone yet: Google Play services gets it ready the first time. Try again in a minute.")
                }
                val fg = found.foregroundBitmap ?: throw IllegalStateException("The phone found nothing in front to keep.")
                JSONObject().put("data", encode(fg, Bitmap.CompressFormat.PNG, 100))
            }
            else -> JSONObject().put("data", encode(image, Bitmap.CompressFormat.JPEG, 92)).put("type", "image/jpeg")
        }
    }
    private fun encode(b: Bitmap, format: Bitmap.CompressFormat, quality: Int): String =
        ByteArrayOutputStream().use { out -> b.compress(format, quality, out); Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP) }

    companion object {
        // The page of tools, served from the app's assets at an address of its own (apart from the
        // demo's and Cloud agents', so its storage and its channel are its own).
        const val HOST = "tools.appassets.androidplatform.net"
        const val ORIGIN = "https://$HOST"
        const val PAGE = "$ORIGIN/assets/tools/index.html"
        // The channel, as the page sees it.
        const val PORT = "bridgeTools"
        private const val SCAN = 41
        private const val SAVE_ONE = 42
        private const val SAVE_MANY = 43
        private const val CLEARS = 90
        private const val MOST = 80 * 1024 * 1024
        private val REF = Regex("^[A-Za-z0-9_-]{8,40}$")
        private const val PART_MOST = 4 * 1024 * 1024 // (src/share/out.js sends 2 MB)
        private const val PARTS_MOST = 8L * 1024 * 1024 * 1024
        private const val ROOM = 512L * 1024 * 1024
        private val main = Handler(Looper.getMainLooper())
        private val work = Executors.newFixedThreadPool(2)

        fun loader(activity: Activity): WebViewAssetLoader = WebViewAssetLoader.Builder().setDomain(HOST).addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(activity)).build()
    }
}
