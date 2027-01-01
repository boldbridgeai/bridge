package dev.bridgeai.phone

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PersistableBundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowManager
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ServiceWorkerClient
import android.webkit.ServiceWorkerController
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.ScriptHandler
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.zxing.integration.android.IntentIntegrator
import com.journeyapps.barcodescanner.CaptureActivity
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

// The Android app: the phone page (relay/web) in a WebView, at your relay's address but from the
// app's own copy (RelayPage), so the code that does the encrypting never comes from the relay.
// Android's WebView runs the page's service worker, so it works as it does in Chrome: pairing, the
// end-to-end encrypted link to your computer, and Bridge AI from it. Before the first pairing it
// asks for the QR code, which says which relay to open; a pairing link on Bridge AI's relay opens
// the app too (an App Link), and is used the same way.
//
// It can be paired with several computers, each with its own relay. Each relay is its own site in
// the WebView, so each keeps its own pairing; the app keeps the list and which one is showing.
//
// It also runs Cloud agents with no computer at all: Bridge AI's UI for them, bundled in the app,
// with your keys kept by the app (CloudBridge) and a background check (CloudCheck). From the start
// screen, the app's long-press shortcut, or the phone page when it offers it, paired or not. And the
// phone's own tools, the same way (PhoneTools): PDFs, pictures, text and passwords, on the phone.
//
// What you share to Bridge AI from another app (ShareActivity) is held by the app (SharedFiles) and
// given to the phone page, which hands it to Bridge AI to say where it goes; with no computer paired,
// to the phone's own tools instead, when the app has them (bundled: assets/tools).
//
// While it's closed, your computer's notifications come through Google, sealed for this phone (Push,
// BridgeMessages). Bridge AI's page turns them on; a tap on one opens that computer's page at it, and
// an answer button has the page give the answer (tellTap).
class MainActivity : Activity() {
    private var web: PageView? = null
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingPermission: PermissionRequest? = null
    // A video shown full screen: WebView hands over its view, shown over the page until it's closed.
    private var fullView: View? = null
    private var fullDone: WebChromeClient.CustomViewCallback? = null

    private val prefs by lazy { getSharedPreferences("bridge", MODE_PRIVATE) }
    private val push by lazy { Push(this) }
    // The computer showing now, by its relay.
    private var relay: String?
        get() = prefs.getString("relay", null)
        set(v) { prefs.edit().putString("relay", v).apply() }

    // ...for the phone's own tools: { name } alone ("" with none given), or null with no computer paired.
    private fun paired(): String {
        val at = relay ?: return "null"
        val list = computers
        val c = (0 until list.length()).map { list.getJSONObject(it) }.firstOrNull { it.optString("relay") == at }
        return JSONObject().put("name", if (c == null || c.isNull("name")) "" else c.optString("name")).toString()
    }

    // The computers: [{ relay, name }], in the order they were added.
    private var computers: JSONArray
        get() = runCatching { JSONArray(prefs.getString("computers", "[]")) }.getOrDefault(JSONArray())
        set(v) { prefs.edit().putString("computers", v.toString()).apply() }

    private fun without(url: String): JSONArray {
        val list = computers
        return JSONArray().also { out -> for (i in 0 until list.length()) if (list.getJSONObject(i).optString("relay") != url) out.put(list.getJSONObject(i)) }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        fitKeyboard()
        servePageToServiceWorkers()
        // For testing on an emulator, which can't scan: adb shell am start -n dev.bridgeai.phone/.MainActivity --es pair <link>
        val testLink = if (BuildConfig.DEBUG) intent.getStringExtra("pair") else null
        if (testLink != null) return usePairingLink(testLink)
        // ...and --es cloudMock 127.0.0.1 points Cloud agents at stand-in providers (TestHosts).
        if (BuildConfig.DEBUG) TestHosts.remember(this, intent)
        CloudCheck.schedule(this)
        // A notification from your computer, tapped.
        if (takeTap()) return
        // A pairing link on Bridge AI's relay, opened from the camera or a browser (an App Link).
        pairingLinkIn(intent)?.let { return openLink(it) }
        // A cloud agent's notification, or the Cloud agents shortcut; the Tools shortcut.
        if (intent.hasExtra(CLOUD_AGENT) || intent.action == CLOUD_ACTION) return openCloud(intent.getStringExtra(CLOUD_AGENT))
        if (intent.action == TOOLS_ACTION && hasBundled(TOOLS)) return openBundled(TOOLS)
        // ...and --es open demo goes straight to a bundled UI.
        val testOpen = if (BuildConfig.DEBUG) intent.getStringExtra("open") else null
        if (testOpen == CLOUD) return openCloud(null)
        if (testOpen != null && hasBundled(testOpen)) return openBundled(testOpen)
        pendingAgent = intent.getStringExtra(AgentsService.AGENT)
        val r = relay
        // Shared from another app with no computer paired: the phone's own tools, with them.
        if (r == null && intent.hasExtra(SHARED) && sharedToTools()) return openBundled(TOOLS)
        if (r == null) showStart(null) else openPage(r)
    }

    // A tap on the agents notification while the app is open.
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (takeTap()) return
        if (intent.hasExtra(SHARED)) return sharedCame()
        pairingLinkIn(intent)?.let { return openLink(it) }
        if (intent.hasExtra(CLOUD_AGENT) || intent.action == CLOUD_ACTION) return openCloud(intent.getStringExtra(CLOUD_AGENT))
        if (intent.action == TOOLS_ACTION && hasBundled(TOOLS)) return openBundled(TOOLS)
        val id = intent.getStringExtra(AgentsService.AGENT) ?: return
        val w = web ?: return
        w.evaluateJavascript("window.bridgeOpenAgent && window.bridgeOpenAgent(${JSONObject.quote(id)})", null)
    }

    // ...or that opened it: shown once the page is there.
    private var pendingAgent: String? = null

    // ---------- a notification from your computer, tapped ----------
    // NoteActivity says what was tapped (tapped, never an intent's word for it). The app shows that
    // computer's own page, and tells it once it's there: where to go, or an answer to give, which it
    // sends over its link to that computer. True when there was one.
    private var pendingTap: NoteActivity.Tap? = null
    private val answering = mutableMapOf<String, NoteActivity.Tap>() // told, and nothing heard of them yet
    private fun takeTap(): Boolean {
        val t = tapped ?: return false
        tapped = null
        val at = t.relay.takeIf(::isKnown) ?: return false
        dropTap()
        pendingTap = t
        if (relay == at && web != null && !showingBundled) tellTap()
        else {
            relay = at
            openPage(at)
        }
        return true
    }

    // Asked again as each page is there, until it's told; the page keeps which it had, so none is told
    // twice. Only that computer's own page: with another one chosen meanwhile, it goes no further. The
    // page may be showing another of your computers, reached through this one: it goes back to its own
    // first, which loads it again.
    private fun tellTap() {
        val t = pendingTap ?: return
        val at = t.relay
        if (at != relay || showingBundled) return dropTap()
        val url = JSONObject.quote(t.url)
        val id = JSONObject.quote(t.id)
        val tell = if (t.token == null) "window.bridgeOpenLink($url)" else "window.bridgeAnswerNote($id, ${JSONObject.quote(t.token)}, $url)"
        if (t.token != null) answering[t.id] = t
        web?.evaluateJavascript("""
            (() => {
              const b = window.bridgeRelay
              if (location.origin !== ${JSONObject.quote(at)} || !b || !window.bridgeOpenLink || !window.bridgeAnswerNote) return false
              if (window.bridgeTapped === $id) return true
              if (b.relay() !== location.origin) { b.computers.open(location.origin); return false }
              window.bridgeTapped = $id
              $tell
              return true
            })()
        """.trimIndent()) {
            // Not that page yet, or it went before it could say: a place to go to is told to the next one.
            // An answer isn't, unless the page said it hadn't given it.
            if (it == "false" || (it != "true" && t.token == null)) {
                answering.remove(t.id)
                return@evaluateJavascript
            }
            if (pendingTap === t) pendingTap = null
            // The page says what came of an answer (answered). If it went, or says nothing for long, nobody knows.
            window.decorView.postDelayed({ answered(JSONObject().put("id", t.id).toString()) }, if (it == "true") 45_000 else 0)
        }
    }

    // One that won't be told: another was tapped, or another computer chosen, before its page was there.
    private fun dropTap() {
        val t = pendingTap ?: return
        pendingTap = null
        if (t.token != null && t.id !in answering) say("That wasn't answered: another computer or notification was opened first.")
    }

    // What came of an answer (NoteAnswer), said briefly. Not taken, the page opens at the question.
    private fun answered(json: String) {
        val m = runCatching { JSONObject(json) }.getOrNull() ?: return
        val t = answering.remove(m.optString("id")) ?: return
        say(NoteAnswer.words(m, t.label))
    }
    // (Android cuts a toast after two lines, so what may not fit in them waits for your OK instead.)
    private fun say(words: String) {
        if (isFinishing || isDestroyed || words.length <= 60 / resources.configuration.fontScale) Toast.makeText(applicationContext, words, Toast.LENGTH_LONG).show()
        else AlertDialog.Builder(this).setMessage(words).setPositiveButton("OK", null).show()
    }

    // Whether the page shows its own computer, not another of yours reached through it, and (up) is
    // connected to it now.
    fun showsOwn(up: Boolean = false, then: (Boolean) -> Unit) {
        val at = relay
        val w = web
        if (at == null || w == null || showingBundled) return then(false)
        w.evaluateJavascript("(() => { const b = window.bridgeRelay; return location.origin === ${JSONObject.quote(at)} && !!b && b.relay() === location.origin && (${!up} || b.link.up()) })()") { then(it == "true") }
    }

    // A pairing link Android handed the app (AndroidManifest.xml): https://<id>.<hosted domain>/ with
    // #pair=…, only on Bridge AI's relay, which says the app may open them (/.well-known/assetlinks.json).
    // A relay of your own opens in the browser as before; its QR code is scanned in the app.
    private fun pairingLinkIn(intent: Intent?): String? {
        val uri = intent?.takeIf { it.action == Intent.ACTION_VIEW }?.data ?: return null
        val host = uri.host?.lowercase() ?: return null
        return uri.toString().takeIf { uri.scheme == "https" && host.endsWith(".$HOSTED_DOMAIN") }
    }

    // ...which pairs, as a scanned code does; one without a code, to a computer already paired,
    // opens it.
    private fun openLink(link: String) {
        val uri = Uri.parse(link)
        val origin = RelayPage.originOf(uri)
        if (!(uri.fragment ?: "").contains("pair=") && origin != null && isKnown(origin)) {
            relay = origin
            return openPage(origin)
        }
        usePairingLink(link)
    }

    // From Android 15 the app draws under the bars and the keyboard (edge-to-edge), and adjustResize
    // no longer makes room for the keyboard. So the screen ends where the keyboard begins, for the
    // page and the start screen alike: the message box, a dialog or the field you're typing in stays
    // just above it. The bars are still drawn under (the page keeps clear of them with its safe-area
    // insets), less what's now below the screen, so the page doesn't make room a second time.
    // Before Android 15 the system does this.
    private fun fitKeyboard() {
        if (Build.VERSION.SDK_INT < 35) return
        findViewById<View>(android.R.id.content).setOnApplyWindowInsetsListener { v, insets ->
            val keyboard = insets.getInsets(WindowInsets.Type.ime()).bottom
            v.setPadding(0, 0, 0, keyboard)
            insets.inset(0, 0, 0, keyboard)
        }
    }

    // ---------- what you shared from another app ----------
    // Shared while the app was open: the phone page showing hears it at once; a bundled UI or the
    // start screen gives way to it (the page reads it as it loads: bridgeJs). With no computer
    // paired, the phone's own tools open with it, when the app has them (opened again, with the new
    // one, when they're showing).
    private fun sharedCame() {
        val r = relay
        when {
            r == null && sharedToTools() -> openBundled(TOOLS)
            r == null -> showStart(null)
            web == null || showingBundled -> openPage(r)
            else -> tellShared()
        }
    }

    // (The tools are given it through the app's channel, as the phone page is.)
    private fun sharedToTools() = bridgeOn && hasBundled(TOOLS)

    // The app's own addresses for what's bundled in it (WebViewAssetLoader's, kept for apps: the
    // demo's, Cloud agents', the phone's tools').
    private fun isAppOwn(url: Uri) = url.scheme == "https" && (url.host == BUNDLED_HOST || url.host?.endsWith(".$BUNDLED_HOST") == true)

    private fun tellShared() {
        pageReply?.let { p -> runCatching { p.postMessage(JSONObject().put("shared", SharedFiles.current(this) ?: JSONObject.NULL).toString()) } }
        web?.let { offerBridge(it) }
    }

    // ---------- before the first pairing ----------
    private fun showStart(error: String?) {
        web?.destroy()
        web = null
        showingBundled = false
        updateBack()
        val dp = resources.displayMetrics.density
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL or Gravity.CENTER_VERTICAL
            setPadding((24 * dp).toInt(), 0, (24 * dp).toInt(), 0)
            setBackgroundColor(Color.parseColor("#0B0D11"))
        }
        // Centred, and it scrolls when the keyboard (or a small screen) leaves too little room.
        val scroll = ScrollView(this).apply {
            isFillViewport = true
            addView(box)
        }
        // From Android 15 the app draws under the bars (edge-to-edge): keep the form clear of them.
        // (The page does it itself; fitKeyboard keeps both clear of the keyboard.)
        if (Build.VERSION.SDK_INT >= 35) scroll.setOnApplyWindowInsetsListener { v, insets ->
            val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsets.CONSUMED
        }
        val icon = ImageView(this).apply { setImageResource(R.mipmap.ic_launcher) }
        box.addView(icon, LinearLayout.LayoutParams((64 * dp).toInt(), (64 * dp).toInt()))
        box.addView(TextView(this).apply {
            text = "Pair with your computer"
            textSize = 20f
            setTextColor(Color.parseColor("#E6E8EC"))
            gravity = Gravity.CENTER
            setPadding(0, (14 * dp).toInt(), 0, (6 * dp).toInt())
        })
        box.addView(TextView(this).apply {
            text = "Bridge AI runs on your computer. On it, open Settings › Devices & Access › Phone, click Pair a device, and scan the code. Or paste the link from Copy link."
            textSize = 15f
            setTextColor(Color.parseColor("#9AA1AD"))
            gravity = Gravity.CENTER
        })
        val wide = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = (14 * dp).toInt() }
        box.addView(Button(this).apply { text = "Scan the QR code"; setOnClickListener { startScan() } }, wide)
        val field = EditText(this).apply {
            hint = "https://…/#pair=…"
            setSingleLine()
            setTextColor(Color.parseColor("#E6E8EC"))
            setHintTextColor(Color.parseColor("#5D6470"))
        }
        box.addView(field, wide)
        box.addView(Button(this).apply { text = "Pair"; setOnClickListener { usePairingLink(field.text.toString().trim()) } }, wide)
        if (error != null) box.addView(TextView(this).apply { text = error; setTextColor(Color.parseColor("#F87171")); gravity = Gravity.CENTER }, wide)
        // Shared from another app with no computer paired yet: they wait here, go to one of the phone's
        // own tools (when the app has them, and they're files), or go.
        SharedFiles.current(this)?.let { held ->
            val items = held.optJSONArray("items")
            val n = items?.length() ?: 0
            val files = (0 until n).any { items?.optJSONObject(it)?.optString("kind") == "file" }
            val tools = files && sharedToTools()
            box.addView(TextView(this).apply {
                text = "${if (n == 1) "1 thing" else "$n things"} shared from another app wait here. " +
                    if (tools) "Open them in one of this phone's own tools, or pair a computer to send them to it." else "Pair a computer to send them to it."
                textSize = 14f
                setTextColor(Color.parseColor("#E6E8EC"))
                gravity = Gravity.CENTER
                setPadding(0, (22 * dp).toInt(), 0, 0)
            })
            if (tools) box.addView(Button(this).apply { text = "Open in Tools"; setOnClickListener { openBundled(TOOLS) } }, wide)
            box.addView(Button(this).apply { text = "Let them go"; setOnClickListener { SharedFiles.done(this@MainActivity, held.optString("id")); showStart(null) } }, wide)
        }
        // No computer yet: the phone's own tools, the same minute.
        if (hasBundled(TOOLS)) {
            box.addView(TextView(this).apply {
                text = "PDFs, pictures, text and passwords, worked out on this phone with no computer:"
                textSize = 14f
                setTextColor(Color.parseColor("#9AA1AD"))
                gravity = Gravity.CENTER
                setPadding(0, (22 * dp).toInt(), 0, 0)
            })
            box.addView(Button(this).apply { text = "Tools on This Phone"; setOnClickListener { openBundled(TOOLS) } }, wide)
        }
        // Or look around Bridge AI on made-up agents first.
        if (hasBundled("demo")) {
            box.addView(TextView(this).apply {
                text = "No computer to pair yet?"
                textSize = 14f
                setTextColor(Color.parseColor("#9AA1AD"))
                gravity = Gravity.CENTER
                setPadding(0, (22 * dp).toInt(), 0, 0)
            })
            box.addView(Button(this).apply { text = "Try the demo"; setOnClickListener { openBundled("demo") } }, wide)
        }
        // Or no computer at all: coding agents in the cloud, with your own key.
        if (CloudBridge.available(this)) {
            box.addView(TextView(this).apply {
                text = "Or run agents on Cursor, Copilot, Jules or Claude from this phone, with your own key:"
                textSize = 14f
                setTextColor(Color.parseColor("#9AA1AD"))
                gravity = Gravity.CENTER
                setPadding(0, (18 * dp).toInt(), 0, 0)
            })
            box.addView(Button(this).apply { text = "Cloud agents"; setOnClickListener { openCloud(null) } }, wide)
        }
        setContentView(scroll)
    }

    // ---------- Bridge AI's UI bundled in the app ----------
    // Built into the app's assets (app/build.gradle.kts) and served from an https address of the
    // app's own, so the page works as it does on the web. It runs with no computer behind it.
    private val bundled by lazy { WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this)).build() }
    private var showingBundled = false
    private var lastBundled: String? = null // the one the app opened last (the demo, CLOUD), or null for your computer's page

    // (The tools need the message channel for what only the app can do.)
    private fun hasBundled(name: String) = runCatching { assets.list(name)?.contains("index.html") == true }.getOrDefault(false) &&
        (name != TOOLS || bridgeOn)

    private fun openBundled(name: String) {
        leavePage()
        showingBundled = true
        lastBundled = name
        val w = web ?: makeWebView().also { web = it; setContentView(it) }
        offerBridge(w)
        // The tools at an address of their own (PhoneTools), like Cloud agents.
        w.loadUrl(if (name == TOOLS) PhoneTools.PAGE else "https://$BUNDLED_HOST/assets/$name/index.html")
    }
    private val toolsPages by lazy { PhoneTools.loader(this) }
    private val tools by lazy { PhoneTools(this) }

    // Cloud agents (CloudBridge), at an address of its own; agent: open that one (a notification).
    private val cloudPages by lazy { CloudBridge.loader(this) }
    private fun openCloud(agent: String?) {
        if (!CloudBridge.available(this)) return
        val w = web
        if (w != null && Uri.parse(w.url ?: "").host == CloudBridge.HOST) {
            if (agent != null) w.evaluateJavascript("window.bridgeOpenAgent && window.bridgeOpenAgent(${JSONObject.quote(agent)})", null)
            return
        }
        leavePage()
        showingBundled = true
        lastBundled = CLOUD
        val page = web ?: makeWebView().also { web = it; setContentView(it) }
        offerBridge(page)
        page.loadUrl(if (agent != null) "${CloudBridge.PAGE}?agent=${Uri.encode(agent)}" else CloudBridge.PAGE)
    }

    // Away from your computer's page: its link closes, so its agents leave the lock screen until
    // you're back on it.
    private fun leavePage() {
        if (showingBundled || web == null) return
        web?.keepRunning = false
        AgentsService.stop(this)
    }

    // The page the app opened last, again: in a new WebView when the last one's renderer ended.
    private fun restart() {
        val b = lastBundled
        val r = relay
        when {
            b == CLOUD -> openCloud(null)
            b != null -> openBundled(b)
            r != null -> openPage(r)
            else -> showStart(null)
        }
    }

    // Back from a bundled UI: to your computer's page, or the start screen.
    private fun leaveBundled() {
        val r = relay
        if (r != null) openPage(r) else showStart(null)
    }

    // A key was saved or removed on the Cloud agents page: the background check goes on or off,
    // after asking to notify (Android 13 and later) the first time there's a key.
    private fun onCloudKeys() {
        if (CloudVault(this).any() && !CloudCheck.allowed(this) && Build.VERSION.SDK_INT >= 33 && !prefs.getBoolean("askedCloudNotify", false)) {
            prefs.edit().putBoolean("askedCloudNotify", true).apply()
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), CLOUD_NOTIFY)
        }
        CloudCheck.schedule(this)
    }

    // The scanner. What it reads pairs, as an opened pairing link does (the page asks first). Asked
    // for a link to give back (answer: Link a device, in Bridge AI on the page), it goes back to the
    // page that asked instead: once, and only a Bridge AI pairing link, which the page uses as if it
    // had been pasted.
    private var scanAnswer: JavaScriptReplyProxy? = null
    private fun startScan(answer: JavaScriptReplyProxy? = null) {
        scanAnswer?.let { giveScan(it, null) }
        scanAnswer = answer
        IntentIntegrator(this).apply {
            setDesiredBarcodeFormats(IntentIntegrator.QR_CODE)
            setPrompt("Point at the code on your computer")
            setBeepEnabled(false)
            setOrientationLocked(false)
            setCaptureActivity(ScanActivity::class.java)
        }.initiateScan()
    }

    // ...the page that asked hears what was scanned: the link, or null (cancelled, or not a pairing code).
    private fun giveScan(answer: JavaScriptReplyProxy, text: String?) {
        val link = text?.takeIf { isPairingLink(Uri.parse(it)) }
        if (text != null && link == null) AlertDialog.Builder(this).setMessage("That isn't a Bridge AI pairing code.").setPositiveButton("OK", null).show()
        runCatching { answer.postMessage(JSONObject().put("scanned", link ?: JSONObject.NULL).toString()) }
    }

    // A pairing link: https://<your relay>/#pair=<code>. Debug builds also take a relay running on
    // the computer (wrangler dev, via adb reverse), for testing.
    private fun isPairingLink(uri: Uri): Boolean {
        val test = BuildConfig.DEBUG && uri.scheme == "http" && uri.host == "127.0.0.1"
        return (uri.scheme == "https" || test) && uri.host != null && (uri.fragment ?: "").contains("pair=")
    }

    // ...used: the relay is remembered; the page pairs.
    private fun usePairingLink(text: String) {
        val uri = Uri.parse(text)
        if (!isPairingLink(uri)) {
            if (web == null) showStart("That isn't a Bridge AI pairing link.")
            else AlertDialog.Builder(this).setMessage("That isn't a Bridge AI pairing code.").setPositiveButton("OK", null).show()
            return
        }
        relay = RelayPage.originOf(uri)
        openPage(text)
    }

    // ---------- the page ----------
    private fun openPage(url: String) {
        showingBundled = false
        lastBundled = null
        val w = web ?: makeWebView().also { web = it; setContentView(it) }
        offerBridge(w)
        w.loadUrl(url)
    }

    // The page's service worker asks for its own files too (sw.js, link-sw.js): the same answers as
    // the page gets.
    private fun servePageToServiceWorkers() {
        val app = applicationContext
        ServiceWorkerController.getInstance().setServiceWorkerClient(object : ServiceWorkerClient() {
            override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? =
                if (RelayPage.isRelay(app, request.url)) RelayPage.serve(app, request.url, request.method) else null
        })
    }

    private fun makeWebView(): PageView {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        // A new WebView: the channel to the app is offered to it afresh (offerBridge).
        bridgeAt = null
        bridgeScript = null
        pageReply = null
        return PageView(this).apply {
            setBackgroundColor(Color.parseColor("#0B0D11"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mediaPlaybackRequiresUserGesture = false
            // The page tells the app from Chrome by this, and Bridge AI names the phone "Android (app)".
            settings.userAgentString = "${settings.userAgentString} BridgeAIApp/${BuildConfig.VERSION_NAME}"
            // Cloud agents' keys and requests, for the Cloud agents page's address only.
            CloudBridge.attach(this, CloudBridge(this@MainActivity, onKeys = { onCloudKeys() }))
            webViewClient = object : WebViewClient() {
                // A page of its own (another computer's, a bundled UI, the phone page loaded again)
                // starts the WebView's history afresh, so Back goes through the views in it and never
                // into a page from before it: one whose computer and channel aren't the ones set up
                // now, where Bridge AI's frame came back reloaded, or blank.
                private var newPage = false

                override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                    newPage = true
                }

                // The page's renderer ended (Android ends it for memory, or it crashed): the page
                // starts again in a new WebView, rather than the app closing with it, which is what
                // a WebView does when this isn't handled.
                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    if (view === web) {
                        web = null
                        restart()
                    }
                    (view.parent as? ViewGroup)?.removeView(view)
                    view.destroy()
                    return true
                }

                override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
                    // Back can lead from a bundled UI to your computer's page, and the other way.
                    val host = Uri.parse(url ?: "").host
                    showingBundled = host == BUNDLED_HOST || host == CloudBridge.HOST || host == PhoneTools.HOST
                    updateCloudShowing()
                    updateBack()
                }

                override fun onPageFinished(view: WebView, url: String) {
                    if (newPage) {
                        newPage = false
                        view.clearHistory()
                        updateBack()
                    }
                    tellTap()
                    val id = pendingAgent ?: return
                    pendingAgent = null
                    view.evaluateJavascript("window.bridgeOpenAgent && window.bridgeOpenAgent(${JSONObject.quote(id)})", null)
                }

                // The bundled UIs' files, and the phone page's, from the app.
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? = when {
                    // What you shared, for the phone's own tools (bridgeJs gives them the batch): the
                    // app's own addresses alone, never a page on the web, and only while they show.
                    isAppOwn(request.url) && (request.url.path ?: "").startsWith("/_relay/shared/") ->
                        if (lastBundled == TOOLS && (request.method == null || request.method == "GET")) SharedFiles.serve(this@MainActivity, request.url.path!!, request.requestHeaders?.entries?.find { it.key.equals("Range", ignoreCase = true) }?.value)
                        else WebResourceResponse("text/plain", "utf-8", 404, "Not found", mapOf("Cache-Control" to "no-store"), java.io.ByteArrayInputStream(ByteArray(0)))
                    request.url.host == BUNDLED_HOST -> bundled.shouldInterceptRequest(request.url)
                    request.url.host == CloudBridge.HOST -> CloudBridge.serve(cloudPages, request.url)
                    request.url.host == PhoneTools.HOST -> CloudBridge.serve(toolsPages, request.url)
                    RelayPage.isRelay(this@MainActivity, request.url) -> RelayPage.serve(this@MainActivity, request.url, request.method, request.requestHeaders)
                    else -> null
                }

                // Pages other than your relay (links in messages, a server's page) open in the browser.
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    if (!request.isForMainFrame) return false
                    // Your computer's page and the UIs bundled in the app stay here.
                    if (request.url.host in setOf(BUNDLED_HOST, CloudBridge.HOST, PhoneTools.HOST, Uri.parse(relay ?: "").host)) return false
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                    return true
                }
            }
            webChromeClient = object : WebChromeClient() {
                // The page's alerts and questions as the app's own dialogs, without the page's
                // address as a title (Android's default), as on iPhone.
                override fun onJsAlert(view: WebView, url: String?, message: String?, result: JsResult): Boolean {
                    AlertDialog.Builder(this@MainActivity).setMessage(message).setPositiveButton("OK") { _, _ -> result.confirm() }
                        .setOnCancelListener { result.confirm() }.show()
                    return true
                }

                override fun onJsConfirm(view: WebView, url: String?, message: String?, result: JsResult): Boolean {
                    AlertDialog.Builder(this@MainActivity).setMessage(message).setPositiveButton("OK") { _, _ -> result.confirm() }
                        .setNegativeButton("Cancel") { _, _ -> result.cancel() }.setOnCancelListener { result.cancel() }.show()
                    return true
                }

                override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                    fileCallback?.onReceiveValue(null)
                    fileCallback = callback
                    return runCatching { startActivityForResult(params.createIntent(), FILES) }.isSuccess.also { if (!it) fileCallback = null }
                }

                // A video's full-screen button (WebView shows nothing without this). It turns with
                // the phone, as the app does.
                override fun onShowCustomView(view: View, callback: WebChromeClient.CustomViewCallback) = showFull(view, callback)

                override fun onHideCustomView() = leaveFull()

                // The microphone, for dictating messages.
                override fun onPermissionRequest(request: PermissionRequest) {
                    if (Uri.parse(relay ?: "").host != request.origin.host) return request.deny()
                    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) return request.grant(request.resources)
                    pendingPermission = request
                    requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), MIC)
                }
            }
        }
    }

    // ---------- what the page can ask of the app (window.bridgeAndroid) ----------
    // Offered only to the app's own pages: the phone page at the relay showing now, and the UIs
    // bundled in the app. WebView gives a message channel (a WebMessageListener) to those addresses
    // alone, and a small script there (bridgeJs) makes it the calls the page knows (relay/web/shell.js).
    // The app answers the phone page only in its main frame: a frame inside it (Bridge AI from your
    // computer, an agent's page, another computer's) can only say a meeting is recording, and Bridge
    // AI's own, at the relay's address, read the clipboard on a tap (clip) and turn notifications from
    // that computer on or off (push); a page anywhere else gets nothing at all. A bundled UI can only
    // go back to the start screen. Needs a WebView from the last few years; on an older one the page
    // works as it does in Chrome.
    private var bridgeAt: String? = null // the relay the channel is offered to now ("" for none)
    private var bridgeScript: ScriptHandler? = null
    private var pageReply: JavaScriptReplyProxy? = null // the phone page showing now, to tell it of changes
    private val bridgeOn by lazy { WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT) }

    // Before a page loads: the channel for the relay showing now, and the script with what the page
    // reads at once (your computers, the bundled UIs it can open).
    private fun offerBridge(w: WebView) {
        if (!bridgeOn) return
        val own = relay
        val rules = setOfNotNull(own, BUNDLED_ORIGIN, CloudBridge.ORIGIN, PhoneTools.ORIGIN)
        runCatching {
            if (bridgeAt != (own ?: "")) {
                if (bridgeAt != null) { WebViewCompat.removeWebMessageListener(w, PORT); WebViewCompat.removeWebMessageListener(w, PhoneTools.PORT) }
                WebViewCompat.addWebMessageListener(w, PORT, rules, PageBridge())
                // The phone's own tools' channel: for their page, and the phone page showing now
                // (for Bridge AI's frame); PhoneTools answers their main frame alone.
                WebViewCompat.addWebMessageListener(w, PhoneTools.PORT, setOfNotNull(own, PhoneTools.ORIGIN), tools)
                bridgeAt = own ?: ""
            }
            tools.relay = own
            bridgeScript?.remove()
            bridgeScript = WebViewCompat.addDocumentStartJavaScript(w, bridgeJs(own), rules)
        }.onFailure {
            runCatching { WebViewCompat.removeWebMessageListener(w, PORT) }
            runCatching { WebViewCompat.removeWebMessageListener(w, PhoneTools.PORT) }
            bridgeAt = null
            bridgeScript = null
        }
    }

    private fun bridgeJs(own: String?): String {
        val bundledUis = JSONArray().apply { if (CloudBridge.available(this@MainActivity)) put(CLOUD); if (hasBundled(TOOLS)) put(TOOLS) }.toString()
        return """
            (() => {
              const port = window.$PORT
              if (!port || window.bridgeAndroid) return
              const post = (type, more) => port.postMessage(JSON.stringify(Object.assign({ type }, more)))
              const recording = (on) => post('recording', { on: !!on })
              // Bridge AI's frame (the relay's own address): Pass It reads the phone's clipboard on a tap
              // (clip), and hears back what the app read (bridge-clipboard). Settings › Notifications
              // turns them on for this phone (push), and hears how it went (bridge-push).
              if (window !== window.top) {
                if (location.origin !== ${JSONObject.quote(own ?: "")}) { window.bridgeAndroid = { recording }; return }
                port.addEventListener('message', (e) => {
                  try { const m = JSON.parse(e.data); if (m.clip) window.dispatchEvent(new CustomEvent('bridge-clipboard', { detail: m.clip })); if (m.push) window.dispatchEvent(new CustomEvent('bridge-push', { detail: m.push })) } catch (_) {}
                })
                window.bridgeAndroid = { recording, clip: (id) => post('clip', { id: String(id) }), push: (ask) => post('push', { ask: String(ask) }) }
                return
              }
              // The phone's own tools (bundled): home, the name of your computer when one is paired (home
              // goes to it), and what you shared from another app, for one of them (src/share/OnPhone.jsx).
              if (location.origin !== ${JSONObject.quote(own ?: "")} && location.pathname.startsWith('/assets/$TOOLS/')) { const shared = ${SharedFiles.json(this)}; window.bridgeAndroid = { home: () => post('home'), recording, computer: () => ${JSONObject.quote(paired())}, shared: () => JSON.stringify(shared), sharedDone: (id) => post('sharedDone', { id: String(id) }) }; return }
              if (location.origin !== ${JSONObject.quote(own ?: "")}) { window.bridgeAndroid = { home: () => post('home'), recording }; return }
              let list = ${computers}
              let shared = ${SharedFiles.json(this)}
              port.addEventListener('message', (e) => {
                try {
                  const m = JSON.parse(e.data)
                  if (Array.isArray(m.computers)) list = m.computers
                  if ('shared' in m) { shared = m.shared; if (window.bridgeShared) window.bridgeShared(m.shared) }
                  if ('scanned' in m) window.dispatchEvent(new CustomEvent('bridge-scan', { detail: { link: typeof m.scanned === 'string' ? m.scanned : null } }))
                } catch (_) {}
              })
              window.bridgeAndroid = {
                computers: () => JSON.stringify(list),
                bundled: () => ${JSONObject.quote(bundledUis)},
                scan: () => post('scan'),
                // For Link a device: what's scanned comes back to this page (bridge-scan) instead.
                scanLink: () => post('scan', { for: 'link' }),
                paired: () => post('paired'),
                name: (name) => post('name', { name: String(name) }),
                open: (url) => post('open', { url: String(url) }),
                pair: (link) => post('pair', { link: String(link) }),
                forget: (url) => post('forget', { url: String(url) }),
                activity: (state) => post('activity', { state: String(state) }),
                openBundled: (name) => post('openBundled', { name: String(name) }),
                // What you shared from another app (SharedFiles), and that it's sent or let go.
                shared: () => JSON.stringify(shared),
                sharedDone: (id) => post('sharedDone', { id: String(id) }),
                // What came of a notification's answer button (tellTap).
                noteAnswered: (json) => post('noteAnswered', { json: String(json) }),
                recording,
              }
              post('hello')
            })()
        """.trimIndent()
    }

    // The list changed: the page showing now hears it, and the next one gets it from the start.
    private fun tellPage() {
        pageReply?.let { r -> runCatching { r.postMessage(JSONObject().put("computers", computers).toString()) } }
        web?.let { offerBridge(it) }
    }

    private inner class PageBridge : WebViewCompat.WebMessageListener {
        override fun onPostMessage(view: WebView, message: WebMessageCompat, sourceOrigin: Uri, isMainFrame: Boolean, reply: JavaScriptReplyProxy) {
            if (view !== web) return
            val m = runCatching { JSONObject(message.data ?: return) }.getOrNull() ?: return
            val type = m.optString("type")
            val origin = RelayPage.originOf(sourceOrigin)
            // A meeting recording: the screen stays on, since Android stops the mic of an app that isn't in front.
            if (type == "recording") {
                if (m.optBoolean("on")) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                return
            }
            // Pass It, from Bridge AI's frame at the relay showing now: the clipboard, on a tap there.
            if (type == "clip") {
                if (origin != null && origin == relay) runCatching { reply.postMessage(JSONObject().put("clip", readClip(m.optString("id").take(80))).toString()) }
                return
            }
            // Notifications from the computer at the relay showing now, on or off, as Bridge AI's frame
            // there asks. (A page in a sandbox, an agent's or a file's, has no address, so it can't; nor
            // can another site's.)
            if (type == "push") {
                if (origin != null && origin == relay) push.ask(origin, m.optString("ask")) { a -> runCatching { reply.postMessage(JSONObject().put("push", a).toString()) } }
                return
            }
            if (!isMainFrame) return
            // Back to the start screen (or your computer's page), from a bundled UI: the demo's
            // "Pair a computer", Cloud agents' computer button.
            if (origin == BUNDLED_ORIGIN || origin == CloudBridge.ORIGIN || origin == PhoneTools.ORIGIN) {
                // The phone's own tools have what you shared in one of them now, or you let it go.
                if (type == "sharedDone" && showingBundled && lastBundled == TOOLS) SharedFiles.done(this@MainActivity, m.optString("id"))
                if (type == "home" && showingBundled) leaveBundled()
                return
            }
            if (origin == null || origin != relay) return
            when (type) {
                "hello" -> { pageReply = reply; tellPage() }
                "scan" -> startScan(if (m.optString("for") == "link") reply else null)
                // The page showing now is connected to its computer (paired): it's on the list...
                "paired" -> remember(null)
                // ...and says what that computer is called.
                "name" -> remember(m.optString("name").take(60))
                "open" -> m.optString("url").let { url -> if (isKnown(url)) { relay = url; openPage(url) } }
                "pair" -> usePairingLink(m.optString("link"))
                "activity" -> activity(m.optString("state"))
                "forget" -> forget(m.optString("url"))
                "noteAnswered" -> answered(m.optString("json"))
                // The UIs bundled in the app that the phone page can open (Cloud agents and the
                // phone's tools; the demo is on the app's own start screen).
                "openBundled" -> when (m.optString("name")) {
                    CLOUD -> openCloud(null)
                    TOOLS -> if (hasBundled(TOOLS)) openBundled(TOOLS)
                }
                // What you shared went where you picked, or you let it go: deleted.
                "sharedDone" -> { SharedFiles.done(this@MainActivity, m.optString("id")); web?.let { offerBridge(it) } }
            }
        }
    }

    // Pass It: the phone's clipboard, read once on a tap (Android lets an app read it only while it's
    // in front, and says so). A clip marked sensitive (ClipDescription.EXTRA_IS_SENSITIVE, which
    // password managers set) is never read past its description, and nothing of it goes to the page;
    // the description is read first, which Android never tells about. Words and links only (a
    // picture there is a content address of another app's).
    private fun readClip(id: String): JSONObject {
        val out = JSONObject().put("id", id).put("os", "android")
        val cm = getSystemService(ClipboardManager::class.java) ?: return out.put("kind", "empty")
        val desc = cm.primaryClipDescription ?: return out.put("kind", "empty")
        if (isSensitive(desc.extras)) return out.put("withheld", "sensitive").put("sensitive", true)
        val clip = cm.primaryClip ?: return out.put("kind", "empty")
        if (clip.itemCount == 0) return out.put("kind", "empty")
        val text = clip.getItemAt(0).coerceToText(this)?.toString().orEmpty()
        if (text.isBlank()) return out.put("kind", "empty")
        if (text.toByteArray().size > 512 * 1024) return out.put("error", "That's more than 512 KB of text. Send it as a file instead.")
        return out.put("sensitive", false).put("kind", "text").put("text", text)
    }

    // The agents at work, for the lock screen (AgentsService).
    private fun activity(state: String) {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED && !askedNotifications) {
            askedNotifications = true
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), NOTIFY)
        }
        lastActivity = state
        AgentsService.show(applicationContext, state)
        val at = relay
        showsOwn { AgentsService.answered(applicationContext, if (it) at else null, state) }
        // While agents are on the lock screen, the page keeps running so it stays current.
        web?.keepRunning = !runCatching { JSONObject(state).optBoolean("ended") }.getOrDefault(true)
    }

    // Forget a computer: off the list, and its relay's pairing off this phone, with its notifications.
    private fun forget(url: String) {
        computers = without(url)
        Push.letGo(applicationContext, url)
        if (pendingTap?.relay == url) pendingTap = null
        WebStorage.getInstance().deleteOrigin(url)
        if (url != relay) return tellPage()
        AgentsService.forget(this)
        lastActivity = null
        val next = computers.optJSONObject(0)?.optString("relay")
        relay = next
        if (next != null) openPage(next) else showStart(null)
    }

    private var askedNotifications = false
    private var lastActivity: String? = null

    private fun remember(name: String?) {
        val url = relay ?: return
        val list = computers
        val known = (0 until list.length()).map { list.getJSONObject(it) }.find { it.optString("relay") == url }
        val c = known ?: JSONObject().put("relay", url).also { list.put(it) }
        if (name != null) c.put("name", name)
        computers = list
        tellPage()
    }

    private fun isKnown(url: String) = (0 until computers.length()).any { computers.getJSONObject(it).optString("relay") == url }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (tools.onResult(requestCode, resultCode, data)) return
        if (requestCode == FILES) {
            fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
            fileCallback = null
            return
        }
        val scanned = IntentIntegrator.parseActivityResult(requestCode, resultCode, data)
        if (scanned != null) {
            val answer = scanAnswer
            scanAnswer = null
            if (answer != null) giveScan(answer, scanned.contents) else scanned.contents?.let { usePairingLink(it) }
            return
        }
        super.onActivityResult(requestCode, resultCode, data)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, results: IntArray) {
        if (requestCode == MIC) {
            val p = pendingPermission
            pendingPermission = null
            if (results.firstOrNull() == PackageManager.PERMISSION_GRANTED) p?.grant(p.resources) else p?.deny()
        }
        // Allowed: the notification Android held back until now.
        if (requestCode == NOTIFY || requestCode == Push.PERMISSION || requestCode == CLOUD_NOTIFY) push.permissionAnswered(requestCode, results)
        if ((requestCode == NOTIFY || requestCode == Push.PERMISSION) && results.firstOrNull() == PackageManager.PERMISSION_GRANTED) lastActivity?.let { AgentsService.show(applicationContext, it) }
        if (requestCode == CLOUD_NOTIFY) CloudCheck.schedule(this)
    }

    // Back goes back in the page first. From Android 13 the system asks ahead whether the app
    // takes Back (predictive back, the only way from Android 16), so the app takes it only while
    // the page has somewhere to go back to; otherwise it's Android's own. A bundled UI goes back
    // to the start screen last.
    private fun back() {
        if (fullView != null) return leaveFull()
        val w = web
        if (w != null && w.canGoBack()) w.goBack() else if (showingBundled) leaveBundled()
    }

    // A video's full screen, over everything until it's closed.
    private fun showFull(view: View, callback: WebChromeClient.CustomViewCallback) {
        if (fullView != null) return callback.onCustomViewHidden()
        fullView = view
        fullDone = callback
        (window.decorView as ViewGroup).addView(view, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        updateBack()
    }

    // Out of it (Back, or its own button).
    private fun leaveFull() {
        fullView?.let { (window.decorView as ViewGroup).removeView(it) }
        fullView = null
        val done = fullDone
        fullDone = null
        done?.onCustomViewHidden()
        updateBack()
    }
    private val pageBack: Any? = if (Build.VERSION.SDK_INT >= 33) OnBackInvokedCallback { back() } else null
    private var backTaken = false

    private fun updateBack() {
        if (Build.VERSION.SDK_INT < 33) return
        val take = fullView != null || web?.canGoBack() == true || showingBundled
        if (take == backTaken) return
        backTaken = take
        val cb = pageBack as OnBackInvokedCallback
        if (take) onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, cb)
        else onBackInvokedDispatcher.unregisterOnBackInvokedCallback(cb)
    }

    // ...and Android 12 and older, which call this instead.
    @Deprecated("Android 12 and older")
    @SuppressLint("GestureBackNavigation")
    override fun onBackPressed() {
        if (fullView != null || web?.canGoBack() == true || showingBundled) back() else super.onBackPressed()
    }

    // Cloud agents in front: the background check leaves it to the page.
    private var resumed = false
    private fun updateCloudShowing() { cloudShowing = resumed && Uri.parse(web?.url ?: "").host == CloudBridge.HOST }

    override fun onResume() {
        super.onResume()
        resumed = true
        front = this
        updateCloudShowing()
    }

    override fun onPause() {
        resumed = false
        if (front === this) front = null
        updateCloudShowing()
        super.onPause()
    }

    override fun onDestroy() {
        web?.destroy()
        super.onDestroy()
    }

    companion object {
        const val CLOUD_AGENT = "cloudAgent"
        // From ShareActivity: something was shared (SharedFiles holds it).
        const val SHARED = "shared"
        private const val CLOUD_ACTION = "dev.bridgeai.phone.CLOUD"
        private const val CLOUD = "cloud"
        private const val TOOLS = "tools"
        private const val TOOLS_ACTION = "dev.bridgeai.phone.TOOLS"
        @Volatile var cloudShowing = false
        // A notification tapped, on its way here (NoteActivity).
        @Volatile var tapped: NoteActivity.Tap? = null

        // Whether that computer is what you're looking at: the app in front, connected to it. (Asked by
        // BridgeMessages from another thread; the page says, within a second.)
        @Volatile private var front: MainActivity? = null
        fun looking(at: String): Boolean {
            val a = front ?: return false
            val said = CompletableFuture<Boolean>()
            a.runOnUiThread { if (a.relay == at) a.showsOwn(up = true) { said.complete(it) } else said.complete(false) }
            return runCatching { said.get(1, TimeUnit.SECONDS) }.getOrDefault(false)
        }
        private const val FILES = 1
        private const val MIC = 2
        private const val NOTIFY = 3
        private const val CLOUD_NOTIFY = 4
        // The app's own address for what it serves itself (WebViewAssetLoader's default).
        private const val BUNDLED_HOST = "appassets.androidplatform.net"
        private const val BUNDLED_ORIGIN = "https://$BUNDLED_HOST"
        // The channel to the app, as the page sees it before bridgeJs makes it window.bridgeAndroid.
        private const val PORT = "bridgeAndroidPort"
        // Bridge AI's hosted relay (relay/wrangler.hosted.toml HOSTED_DOMAIN): its pairing links
        // open the app (AndroidManifest.xml).
        private const val HOSTED_DOMAIN = "boldbridge.app"
        // ClipDescription.EXTRA_IS_SENSITIVE (Android 13), the key password managers set before it too.
        private const val SENSITIVE = "android.content.extra.IS_SENSITIVE"
        fun isSensitive(extras: PersistableBundle?): Boolean = extras?.getBoolean(SENSITIVE, false) == true
    }
}

// The page's WebView. Once it can't be seen (the app in the background, the phone locked), its
// page is frozen within a minute or so; while keepRunning, it goes on as if it could be seen, so
// the link to your computer and the agents notification stay current.
class PageView(context: Context) : WebView(context) {
    var keepRunning = false
        set(v) {
            field = v
            setRendererPriorityPolicy(RENDERER_PRIORITY_IMPORTANT, !v)
            if (!v) super.onWindowVisibilityChanged(windowVisibility)
        }

    override fun onWindowVisibilityChanged(visibility: Int) {
        super.onWindowVisibilityChanged(if (keepRunning) View.VISIBLE else visibility)
    }
}

// The QR scanner. From Android 15 it draws under the navigation bar (edge-to-edge), which would
// hide its prompt at the bottom; this keeps it clear.
class ScanActivity : CaptureActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 35) findViewById<View>(android.R.id.content).setOnApplyWindowInsetsListener { v, insets ->
            val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            v.setPadding(bars.left, 0, bars.right, bars.bottom)
            insets
        }
    }
}
