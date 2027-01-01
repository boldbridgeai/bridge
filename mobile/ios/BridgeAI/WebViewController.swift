import UIKit
import WebKit

// The whole app: the relay's phone page (relay/web, bundled in), served from bridge-app://app.
// The page keeps the end-to-end encrypted link to your computer, as it does in Safari. Safari
// gives it a service worker to carry Bridge AI's requests over that link; an app can't have one
// for an address that's different for everyone, so Tunnel does that job here. With no computer,
// the phone page can offer the demo instead, which is bundled in too (BundledUI), Cloud agents:
// agents on Cursor, Copilot, Jules or Claude with your own keys, kept by the app (CloudBridge), and
// the phone's own tools, with what only the app can do for them (PhoneTools).
// What you share to Bridge AI from another app (the share extension, Share/) is held by the app
// (SharedFiles) and given to the phone page, which hands it to Bridge AI to say where it goes; with
// no computer paired, to the phone's own tools instead, when the app has them (bundled: tools/).
final class WebViewController: UIViewController, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate, UIGestureRecognizerDelegate {
    static let scheme = "bridge-app"
    private static let shell = URL(string: "bridge-app://app/_relay/shell")!
    // The launch screen's colour, light or dark as the phone is, until the page draws its own.
    private static let background = UIColor(named: "LaunchBackground") ?? UIColor(red: 11 / 255, green: 13 / 255, blue: 17 / 255, alpha: 1)

    private var web: WKWebView!
    private let tunnel = Tunnel()
    private let bundled = BundledUI()
    private let cloud = CloudBridge()
    private let tools = PhoneTools()
    private var bundledName: String? // the bundled UI showing (BundledUI), or nil for the phone page
    private var showingBundled: Bool { bundledName != nil }
    private let store = OfflineStore() // what the page keeps for when your computer is offline
    private let shared = SharedFiles() // what you shared from another app, until it's sent or let go
    private var givenShared: String? // the one the page showing has (its id)
    private var pageReady = false // the page showing has loaded (it hears more shared at once)
    private var talkWhenReady = false // Talk was asked for (bridgeai://talk) before it had

    // The computer showing now, by its relay (from its pairing link). The others are in the Keychain.
    private var relay: String? {
        get { UserDefaults.standard.string(forKey: "relay") }
        set { UserDefaults.standard.set(newValue, forKey: "relay") }
    }

    override func loadView() {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(tunnel, forURLScheme: Self.scheme)
        config.setURLSchemeHandler(bundled, forURLScheme: BundledUI.scheme)
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1"
        // The page tells the app from Safari by this, and Bridge AI names the phone "iPhone (app)".
        config.applicationNameForUserAgent = "BridgeAIApp/\(version) Mobile/15E148 Safari/604.1"
        config.allowsInlineMediaPlayback = true
        config.userContentController.add(WeakHandler(self), name: "bridge")
        config.userContentController.addScriptMessageHandler(store, contentWorld: .page, name: "store")
        web = WKWebView(frame: .zero, configuration: config)
        web.uiDelegate = self
        web.navigationDelegate = self
        web.isOpaque = false
        web.backgroundColor = Self.background
        web.scrollView.backgroundColor = Self.background
        // The page lays itself out around the notch and the Home indicator (env(safe-area-inset-*)).
        web.scrollView.contentInsetAdjustmentBehavior = .never
        // A swipe from the left edge is Back, the app's own (backSwipe below), not WebKit's.
        web.allowsBackForwardNavigationGestures = false
        #if DEBUG
        if #available(iOS 16.4, *) { web.isInspectable = true }
        #endif
        tunnel.web = web
        tools.host = self
        tunnel.shared = { [weak self] path, range in self?.shared.serve(path, range: range) }
        bundled.shared = { [weak self] path, range in self?.bundledName == "tools" ? self?.shared.serve(path, range: range) : nil }
        view = web
        addBackSwipe()
        // Back from the background with the page's process gone (iOS ends it for memory): it starts again.
        NotificationCenter.default.addObserver(self, selector: #selector(cameBack), name: UIApplication.willEnterForegroundNotification, object: nil)
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        defer { PushCenter.shared.controller = self } // (however it opens: a tapped notification comes here)
        // Shared from another app before the app opened (the extension couldn't open it): it opens with
        // them; with no computer paired, in the phone's own tools.
        if shared.take(nil), relay == nil, BundledUI.has("tools") { return openBundled("tools") }
        #if DEBUG
        // For testing on the simulator, which has no camera: launch with -pair <link>.
        if let link = UserDefaults.standard.string(forKey: "pair"), usePairingLink(link) { return }
        // ...and with -open demo, straight to a bundled UI.
        if let name = UserDefaults.standard.string(forKey: "open"), BundledUI.has(name) { return openBundled(name) }
        #endif
        load(fragment: nil)
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .default }

    private func load(fragment: String?) {
        bundledName = nil
        pageReady = false
        givenShared = shared.current?.id
        UIApplication.shared.isIdleTimerDisabled = false // a meeting recording in the page before ends with it
        let ucc = web.configuration.userContentController
        ucc.removeAllUserScripts()
        ucc.removeScriptMessageHandler(forName: CloudBridge.name, contentWorld: .page)
        ucc.removeScriptMessageHandler(forName: PhoneTools.name, contentWorld: .page)
        // The phone's own tools, for Bridge AI's frame: asked through this page (PhoneTools answers its
        // main frame alone).
        ucc.addScriptMessageHandler(tools, contentWorld: .page, name: PhoneTools.name)
        let pairing = Keychain.computers().first(where: { $0["relay"] as? String == relay })?["pairing"]
        // bundled: the UIs in the app the page can offer (the demo, Cloud agents, the phone's own
        // tools). shared: what you shared from another app, held now (SharedFiles).
        ucc.addUserScript(WKUserScript(source: """
            window.bridgeNative = { platform: 'ios', relay: \(Self.js(relay)), pairing: \(Self.js(pairing)), computers: \(Self.js(listed())), bundled: \(Self.js(["demo", "cloud", "tools"].filter(BundledUI.has))), shared: \(shared.json()), post: (m) => window.webkit.messageHandlers.bridge.postMessage(m) }
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        // Bridge AI itself, from your computer, is a frame in the page. It tells the app from Safari by
        // a bridgeNative of its own, and says through it when a meeting is recording (the only message
        // the app takes from a frame).
        ucc.addUserScript(WKUserScript(source: """
            if (window !== window.top && location.protocol === '\(Self.scheme):' && !window.bridgeNative) window.bridgeNative = { platform: 'ios', push: true, post: (m) => window.webkit.messageHandlers.bridge.postMessage(m) }
            """, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        // Bodies that are Blobs (a photo, a voice note) don't reach an app's own handler, so send
        // their bytes instead.
        ucc.addUserScript(WKUserScript(source: """
            (() => { const f = window.fetch; window.fetch = async function (input, init) { if (init && init.body instanceof Blob) init = { ...init, body: await init.body.arrayBuffer() }; return f.call(this, input, init) } })()
            """, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        logConsole(ucc)
        // An address of its own each time (the page takes it back off), so WebKit loads it as a new
        // page. The same address again (switching computers, say) would load it again in place, and
        // Back to where Bridge AI opened there then took Bridge AI's frame to a blank page.
        loads += 1
        var url = URLComponents(url: Self.shell, resolvingAgainstBaseURL: false)!
        url.queryItems = [URLQueryItem(name: "load", value: String(loads))]
        url.fragment = fragment
        web.load(URLRequest(url: url.url!))
    }
    private var loads = 0

    // A UI bundled in the app (BundledUI), in place of the phone page. It knows nothing of your
    // computers, and can only ask to go back to the start (bridgeNative.post({ type: 'home' })), but
    // for the name of the one showing now, which the phone's own tools alone are given (computer).
    // Cloud agents alone also gets its channel for keys and requests (CloudBridge), and the phone's
    // tools theirs (PhoneTools). The phone's own tools alone are given what you shared from another
    // app (shared, and its files: BundledUI), and can say it's gone to one of them or you let it go
    // (shared-done).
    private func openBundled(_ name: String) {
        guard BundledUI.has(name) else { return }
        bundledName = name
        if name == "tools" { givenShared = shared.current?.id }
        UIApplication.shared.isIdleTimerDisabled = false
        let ucc = web.configuration.userContentController
        ucc.removeAllUserScripts()
        ucc.removeScriptMessageHandler(forName: CloudBridge.name, contentWorld: .page)
        ucc.removeScriptMessageHandler(forName: PhoneTools.name, contentWorld: .page)
        if name == "cloud" { ucc.addScriptMessageHandler(cloud, contentWorld: .page, name: CloudBridge.name) }
        if name == "tools" { ucc.addScriptMessageHandler(tools, contentWorld: .page, name: PhoneTools.name) }
        let given = name == "tools" ? ", computer: \(Self.js(paired())), shared: \(shared.json())" : ""
        ucc.addUserScript(WKUserScript(source: """
            window.bridgeNative = { platform: 'ios'\(given), post: (m) => window.webkit.messageHandlers.bridge.postMessage(m) }
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        logConsole(ucc)
        web.load(URLRequest(url: BundledUI.url(name)))
    }

    // Debug builds pass the page's console to Xcode's.
    private func logConsole(_ ucc: WKUserContentController) {
        #if DEBUG
        ucc.addUserScript(WKUserScript(source: """
            (() => { const send = (k, a) => { try { window.webkit.messageHandlers.bridge.postMessage({ type: 'log', text: k + ' ' + a.map((x) => x && x.stack ? x.name + ': ' + x.message + ' @ ' + x.stack : String(x)).join(' ') }) } catch {} }
            for (const k of ['log', 'warn', 'error']) { const o = console[k]; console[k] = (...a) => { send(k, a); o.apply(console, a) } }
            addEventListener('error', (e) => send('uncaught', [e.message, e.filename + ':' + e.lineno]))
            addEventListener('unhandledrejection', (e) => send('rejection', [e.reason && (e.reason.stack || e.reason)])) })()
            """, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        #endif
    }

    // ---------- messages from the page ----------
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let m = message.body as? [String: Any], let type = m["type"] as? String, message.webView === web else { return }
        // Only the app's own page, not a frame in it (an HTML file shown in Files, say): a frame could
        // otherwise forget the pairing, move the app to another relay or answer the app's requests.
        // Bridge AI's frame can only say a meeting is recording, save one of the computer's files, read the
        // phone's clipboard on a tap in Pass It, and turn that computer's notifications on or off.
        let origin = message.frameInfo.securityOrigin
        let page = message.frameInfo.isMainFrame && [Self.scheme, BundledUI.scheme].contains(origin.protocol)
        guard type == "log" || page || ((type == "recording" || type == "save" || type == "clipboard" || type == "push") && origin.protocol == Self.scheme) else { return }
        // A bundled UI can only go back to the start, and the phone's own tools say what you shared
        // went to one of them, or you let it go.
        let toolsSaid = type == "shared-done" && bundledName == "tools" && origin.protocol == BundledUI.scheme && origin.host == "tools"
        if showingBundled && type != "home" && type != "log" && !toolsSaid { return }
        switch type {
        case "open": if let name = m["name"] as? String { openBundled(name) }
        case "home": load(fragment: nil)
        case "res": tunnel.answer(m)
        case "relay": if let url = m["url"] as? String { relay = url }
        case "scan": scan(link: m["for"] as? String == "link")
        case "keep": keep(m["pairing"].flatMap { $0 is NSNull ? nil : $0 })
        case "name": if let name = m["name"] as? String { change(relay) { $0["name"] = String(name.prefix(60)) } }
        case "switch": if let url = m["url"] as? String { relay = url; load(fragment: nil) }
        case "forget": if let url = m["url"] as? String { forget(url) }
        case "activity": if let state = m["state"] as? [String: Any] { LiveCard.show(state) }
        // A meeting recording: the screen stays on, since a locked iPhone stops the page's microphone.
        case "recording": UIApplication.shared.isIdleTimerDisabled = (m["on"] as? Bool) ?? false
        case "save": save(m, from: message.frameInfo)
        // What you shared went where you picked, or you let it go: deleted.
        case "shared-done": if let id = m["id"] as? String { shared.done(id) }
        case "clipboard": clipboard(m, from: message.frameInfo)
        case "push": if !message.frameInfo.isMainFrame { push(m, from: message.frameInfo) }
        #if DEBUG
        case "log": NSLog("[page] %@", m["text"] as? String ?? "")
        #endif
        default: break
        }
    }

    // Save to Files…: one of your computer's files (only Bridge AI's own: /api/... there, or on
    // another of your devices through it), saved on the iPhone through the link, then the share
    // sheet: Save to Files, AirDrop, another app. How far it's got goes back to the page that asked.
    private var saves: [String: Int] = [:] // the page's id -> the tunnel's
    private func save(_ m: [String: Any], from frame: WKFrameInfo) {
        if let stop = m["cancel"] as? String {
            if let t = saves.removeValue(forKey: stop) { tunnel.cancelSave(t) }
            return
        }
        guard let id = m["id"] as? String, saves[id] == nil, let s = m["url"] as? String, let url = URL(string: s), FileViewer.shows(url) else { return }
        let name = (m["name"] as? String).map { String($0.prefix(200)) } ?? url.lastPathComponent
        let tell: ([String: Any]) -> Void = { [weak self] detail in
            var d = detail
            d["id"] = id
            guard let json = try? JSONSerialization.data(withJSONObject: d), let arg = String(data: json, encoding: .utf8) else { return }
            self?.web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('bridge-save', { detail: \(arg) }))", in: frame, in: .page)
        }
        saves[id] = tunnel.save(url, name: name, progress: { got, total in tell(["got": got, "total": total]) }) { [weak self] result in
            self?.saves[id] = nil
            switch result {
            case .success(let file):
                tell(["done": true])
                self?.share(file)
            case .failure(let error):
                tell(["error": error.localizedDescription])
            }
        }
    }

    // Pass It: the phone's clipboard, read once, on a tap in Pass It (never in the background). A
    // password manager's marks (nspasteboard.org's Concealed, Transient and AutoGenerated types) are
    // looked at first, which iOS never asks about; past one, nothing is read and nothing goes to the
    // page. Then words, a link or a picture (as PNG) are read, which iOS may ask about (Allow Paste),
    // as the answer to that tap. What it says goes back to the frame that asked (bridge-clipboard).
    private static let marks = ["org.nspasteboard.ConcealedType": "concealed", "org.nspasteboard.TransientType": "transient", "org.nspasteboard.AutoGeneratedType": "generated"]
    private func clipboard(_ m: [String: Any], from frame: WKFrameInfo) {
        guard let id = m["id"] as? String, id.count <= 80 else { return }
        let pb = UIPasteboard.general
        var out: [String: Any] = ["id": id, "os": "ios"]
        let types = (pb.types(forItemSet: nil) ?? [pb.types]).flatMap { $0 }
        let marked = types.filter { Self.marks[$0] != nil }
        out["types"] = marked
        if let why = marked.compactMap({ Self.marks[$0] }).first {
            out["withheld"] = why
        } else if pb.hasURLs, let url = pb.url, ["http", "https"].contains(url.scheme?.lowercased() ?? "") {
            out["kind"] = "link"; out["text"] = url.absoluteString
        } else if pb.hasStrings, let text = pb.string {
            if text.utf8.count > 512 * 1024 { out["error"] = "That's more than 512 KB of text. Send it as a file instead." } else { out["kind"] = "text"; out["text"] = text }
        } else if pb.hasImages, let image = pb.image, let png = image.pngData() {
            if png.count > 25 * 1024 * 1024 { out["error"] = "That picture is more than 25 MB." } else { out["kind"] = "image"; out["type"] = "image/png"; out["data"] = png.base64EncodedString() }
        } else {
            out["kind"] = "empty"
        }
        guard let json = try? JSONSerialization.data(withJSONObject: out), let arg = String(data: json, encoding: .utf8) else { return }
        web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('bridge-clipboard', { detail: \(arg) }))", in: frame, in: .page)
    }

    private func share(_ file: URL) {
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        // Saving to Photos would ask for access to them; Save to Files and the rest ask for nothing.
        sheet.excludedActivityTypes = [.saveToCameraRoll]
        sheet.completionWithItemsHandler = { _, _, _, _ in try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        if let pop = sheet.popoverPresentationController {
            pop.sourceView = view
            pop.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 0, height: 0)
            pop.permittedArrowDirections = []
        }
        top.present(sheet, animated: true)
    }

    // Cloud agents, from the Home Screen quick action.
    func openCloud() { if CloudBridge.available() { openBundled("cloud") } }
    // The phone's own tools, from the Home Screen quick action.
    func openTools() { if BundledUI.has("tools") { openBundled("tools") } }

    // A pairing link on Bridge AI's relay that iOS handed the app (a Universal Link, project.yml):
    // it pairs as a scanned code does. iOS opens only links the relay says are the app's
    // (https://<id>.boldbridge.app/ with #pair=…).
    func openLink(_ link: URL) {
        if !usePairingLink(link.absoluteString) { alert("That isn't a Bridge AI pairing code. On your computer, open Settings › Devices & Access › Phone and click Pair a device.") }
    }

    // The lock screen card was tapped (bridgeai://agent?id=<pane>): show that agent. Or a pairing
    // page in Safari handed its link over (bridgeai://pair?link=<the link>: its Open the Bridge AI
    // app), which pairs as a scanned code does, asking first as ever.
    func open(_ url: URL) {
        // From the share extension: what you shared, to say where it goes.
        if url.scheme == SharedItems.scheme, url.host == "shared" {
            return takeShared(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "id" })?.value)
        }
        if url.scheme == "bridgeai", url.host == "pair" {
            let link = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "link" })?.value
            if let link, usePairingLink(link) { return }
            return alert("That isn't a Bridge AI pairing code. On your computer, open Settings › Devices & Access › Phone and click Pair a device.")
        }
        // Talk to Chief of Staff, ready for one tap: any page or app can open this address, so it doesn't
        // start listening by itself (src/voice/talk.js openTalk).
        if url.scheme == "bridgeai", url.host == "talk" { return openTalk() }
        guard url.scheme == "bridgeai", url.host == "agent",
              let id = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "id" })?.value else { return }
        web.evaluateJavaScript("window.bridgeOpenAgent && window.bridgeOpenAgent(\(Self.js(id)))")
    }

    // On the phone page, once it's there: it opens Talk in Bridge AI, now or as it opens.
    func openTalk() {
        guard relay != nil else { return }
        guard !showingBundled, pageReady else {
            talkWhenReady = true
            if showingBundled { load(fragment: nil) }
            return
        }
        web.evaluateJavaScript("window.bridgeOpenTalk && window.bridgeOpenTalk()")
    }

    // What you shared from another app, out of the extension's container (by its id, or the newest
    // there): the phone page hears of it now, or, with another page showing (a bundled UI) or this one
    // still loading, it's loaded again with it.
    // With no computer paired, the phone's own tools open with it instead, when the app has them.
    func takeShared(_ id: String?) {
        shared.take(id)
        guard let batch = shared.current, batch.id != givenShared else { return }
        if relay == nil, BundledUI.has("tools") { return openBundled("tools") }
        guard !showingBundled, pageReady else { return load(fragment: nil) }
        givenShared = batch.id
        web.evaluateJavaScript("window.bridgeShared && window.bridgeShared(\(shared.json()))")
    }

    // ---------- the computers ----------
    // For the page: [{ relay, name }], without the pairings.
    private func listed() -> [[String: Any]] {
        Keychain.computers().compactMap { c in (c["relay"] as? String).map { ["relay": $0, "name": c["name"] ?? NSNull()] } }
    }

    // The one showing now, for the phone's own tools: its name alone ("" with none given), or nil with
    // no computer paired.
    private func paired() -> [String: Any]? {
        guard let relay else { return nil }
        return ["name": Keychain.computers().first(where: { $0["relay"] as? String == relay })?["name"] as? String ?? ""]
    }

    private func change(_ url: String?, _ edit: (inout [String: Any]) -> Void) {
        guard let url else { return }
        var list = Keychain.computers()
        guard let i = list.firstIndex(where: { $0["relay"] as? String == url }) else { return }
        edit(&list[i])
        Keychain.save(list)
        updateList()
    }

    // The page paired with the computer showing now (or forgot it, when it refused this phone).
    private func keep(_ pairing: Any?) {
        guard let url = relay else { return }
        let was = Keychain.computers()
        var list = was
        let i = list.firstIndex(where: { $0["relay"] as? String == url })
        if let pairing {
            if let i { list[i]["pairing"] = pairing } else { list.append(["relay": url, "pairing": pairing]) }
        } else if let i {
            list.remove(at: i)
        }
        Keychain.save(list)
        PushCenter.shared.follow(list, was: was)
        updateList()
    }

    private func forget(_ url: String) {
        let was = Keychain.computers()
        Keychain.save(was.filter { $0["relay"] as? String != url })
        PushCenter.shared.follow(Keychain.computers(), was: was)
        OfflineStore.forget(url)
        guard url == relay else { return updateList() }
        relay = Keychain.computers().first?["relay"] as? String
        load(fragment: nil)
    }

    private func updateList() {
        web.evaluateJavaScript("window.bridgeNative && (window.bridgeNative.computers = \(Self.js(listed())))")
    }

    private static func js(_ value: Any?) -> String {
        guard let value, !(value is NSNull), let data = try? JSONSerialization.data(withJSONObject: value, options: .fragmentsAllowed) else { return "null" }
        return String(data: data, encoding: .utf8) ?? "null"
    }

    // The scanner. What it reads pairs, as an opened pairing link does (the page asks first). Asked
    // for a link to give back (link: Link a device, in Bridge AI on the page), it goes back to the
    // page instead (bridge-scan): once, and only a Bridge AI pairing link, which the page uses as if it
    // had been pasted.
    private func scan(link: Bool = false) {
        // One at a time: a page asking again meanwhile hears nothing was scanned for it.
        guard !(top is ScannerViewController) else {
            if link { giveScan(nil) }
            return
        }
        let scanner = ScannerViewController()
        scanner.onResult = { [weak self] text in
            guard let self else { return }
            let ok = text.map { link ? Self.pairingLink($0) != nil : self.usePairingLink($0) } ?? false
            if link { self.giveScan(ok ? text : nil) }
            if text != nil && !ok { self.alert("That isn't a Bridge AI pairing code. On your computer, open Settings › Devices & Access › Phone and click Pair a device.") }
        }
        top.present(scanner, animated: true)
    }

    // ...the page that asked hears what was scanned: the link, or null (cancelled, or not a pairing code).
    private func giveScan(_ link: String?) {
        guard !showingBundled else { return }
        web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('bridge-scan', { detail: { link: \(Self.js(link)) } }))")
    }

    // A pairing link: https://<your relay>/#pair=<code>, as its relay and code.
    private static func pairingLink(_ text: String) -> (relay: String, code: String)? {
        guard let link = URL(string: text), link.scheme == "https" || testRelay(link), let host = link.host,
              let code = link.fragment.flatMap({ URLComponents(string: "x:?\($0)")?.queryItems?.first(where: { $0.name == "pair" })?.value })
        else { return nil }
        return ("\(link.scheme!)://\(host)\(link.port.map { ":\($0)" } ?? "")", code)
    }

    // ...used: the relay is remembered; the page pairs.
    private func usePairingLink(_ text: String) -> Bool {
        guard let link = Self.pairingLink(text) else { return false }
        relay = link.relay
        load(fragment: "pair=\(link.code)")
        return true
    }

    // Debug builds also take a relay running on this computer (wrangler dev), for testing.
    private static func testRelay(_ link: URL) -> Bool {
        #if DEBUG
        return link.scheme == "http" && link.host == "127.0.0.1"
        #else
        return false
        #endif
    }

    // ---------- links, dialogs, camera and microphone ----------
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        // Back or Forward never loads another page in place of the one showing (what the app showed
        // before it, kept in the web view's history): that page's computer, scripts and channels
        // aren't the ones set up now. (A view in the page going back is within it, and isn't asked.)
        if action.navigationType == .backForward, action.targetFrame?.isMainFrame != false {
            return decisionHandler(.cancel)
        }
        // Web links open in Safari; the app and its frames stay here.
        if let url = action.request.url, ["http", "https", "mailto", "tel"].contains(url.scheme ?? ""), action.targetFrame?.isMainFrame != false {
            UIApplication.shared.open(url)
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    // A new tab or window. A web page opens in Safari. A file from your computer (a picture, a PDF, a
    // meeting's file: "Open in a new tab") opens in a tab of its own in Safari, through the page's link;
    // here it's shown over the app (FileViewer), through the same link.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let url = action.request.url else { return nil }
        if url.scheme == "http" || url.scheme == "https" { UIApplication.shared.open(url) }
        else if webView === web, !showingBundled, FileViewer.shows(url) { top.present(FileViewer.sheet(url, tunnel: tunnel), animated: true) }
        return nil
    }

    // The page's process ended (iOS ends it for memory, most often while the app is in the
    // background): the app starts again as it opens, with a new link to the computer and the
    // computer's pairing as it is now. (Reloading what it showed ran the scripts from when the app
    // last opened the page: after pairing there, with no pairing, so the pairing screen.)
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        UIApplication.shared.isIdleTimerDisabled = false
        restart()
    }

    private func restart() {
        if let name = bundledName { openBundled(name) } else { load(fragment: nil) }
    }

    // (An ended process leaves the web view with no page at all, even when it wasn't told.) And
    // something shared meanwhile that couldn't open the app (the extension says to open it) is taken.
    @objc private func cameBack() {
        if web.url == nil { restart() }
        takeShared(nil)
    }

    // ---------- notifications (PushCenter) ----------
    // On the screen now: that computer's own page, with the app in front.
    func showing(_ relay: String?) -> Bool {
        relay != nil && relay == self.relay && !showingBundled && view.window?.windowScene?.activationState == .foregroundActive
    }

    // One was tapped: its computer, then what it's about, once its page is there (bridgeOpenLink in
    // relay/web/shell.js holds it until Bridge AI is up).
    func openNote(_ from: String, _ url: String) {
        guard PushNote.isPlace(url), Keychain.computers().contains(where: { $0["relay"] as? String == from }) else { return }
        noteWhenReady = (from, url)
        if from != relay || showingBundled { relay = from; load(fragment: nil) } else if pageReady { openWaitingNote() }
    }

    private var noteWhenReady: (relay: String, url: String)?
    private func openWaitingNote() {
        guard let (from, url) = noteWhenReady else { return }
        noteWhenReady = nil
        guard from == relay else { return } // (another computer was chosen since)
        web.evaluateJavaScript("window.bridgeOpenLink && window.bridgeOpenLink(\(Self.js(url)))")
    }

    // Settings › Notifications asks, in Bridge AI's frame: for the computer showing, whatever it says.
    private func push(_ m: [String: Any], from frame: WKFrameInfo) {
        guard let id = m["id"] as? String, id.count <= 80, let what = m["do"] as? String, let key = m["key"] as? String, key.count <= 200, let relay,
              let c = Keychain.computers().first(where: { $0["relay"] as? String == relay }), let host = (c["pairing"] as? [String: Any])?["hostKey"] as? String else { return }
        Task { @MainActor [weak self] in
            var out = await PushCenter.shared.answer(what, key: key, relay: relay, name: c["name"] as? String, host: host)
            out["id"] = id
            guard let self, self.relay == relay, let json = try? JSONSerialization.data(withJSONObject: out), let arg = String(data: json, encoding: .utf8) else { return }
            self.web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('bridge-push', { detail: \(arg) }))", in: frame, in: .page)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView === web, !showingBundled {
            pageReady = true
            if talkWhenReady { talkWhenReady = false; openTalk() }
            openWaitingNote()
        }
    }

    // ---------- Back: a swipe from the left edge ----------
    // The view before in Bridge AI, whose phone layout keeps each of its views a step (src/phoneBack.js),
    // asked of the page itself (bridgeBack in relay/web/shell.js), as Android's Back is. Not WebKit's
    // own swipe, which goes back through everything this web view has shown: Bridge AI from the
    // computer showing before a switch, the demo, the phone page before it loaded again. Back into
    // those left Bridge AI's frame blank, a black screen until the app was closed. From the first
    // view there's nothing before; from the demo's or Cloud agents' first, Back is to the start. A
    // page that's gone (its process ended) starts again.
    private let backArrow = UIImageView(image: UIImage(systemName: "chevron.backward.circle.fill"))
    private var backArmed = false
    private static let backFar: CGFloat = 72 // how far in from the edge a swipe goes back

    private func addBackSwipe() {
        let edge = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(backSwipe(_:)))
        edge.edges = .left
        edge.delegate = self
        web.addGestureRecognizer(edge)
        backArrow.frame = CGRect(x: 0, y: 0, width: 34, height: 34)
        backArrow.tintColor = .secondaryLabel
        backArrow.backgroundColor = .systemBackground
        backArrow.layer.cornerRadius = 17
        backArrow.clipsToBounds = true
        backArrow.alpha = 0
        backArrow.isUserInteractionEnabled = false
        web.addSubview(backArrow)
    }

    // The page keeps its own touches meanwhile: the swipe only adds Back.
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

    @objc private func backSwipe(_ g: UIScreenEdgePanGestureRecognizer) {
        let dx = max(0, g.translation(in: web).x)
        let far = dx >= Self.backFar
        switch g.state {
        case .began:
            backArrow.center = CGPoint(x: -17, y: g.location(in: web).y)
            web.bringSubviewToFront(backArrow)
        case .changed:
            backArrow.center.x = -17 + min(dx, Self.backFar) * 0.6
            backArrow.alpha = min(1, dx / Self.backFar)
            if far != backArmed {
                backArmed = far
                if far { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
            }
        default:
            if g.state == .ended && (far || g.velocity(in: web).x > 800) { goBack() }
            backArmed = false
            UIView.animate(withDuration: 0.15) { self.backArrow.alpha = 0 }
        }
    }

    private func goBack() {
        web.evaluateJavaScript("(window.bridgeBack || window.bridgePhoneBack || (() => false))() === true") { [weak self] went, error in
            guard let self else { return }
            if let e = error as? WKError, e.code == .webContentProcessTerminated || e.code == .webViewInvalidated { return self.restart() }
            if (went as? Bool) != true && self.showingBundled { self.load(fragment: nil) }
        }
    }

    // Dialogs go over whatever is showing (the scanner, a file), or they'd never be answered.
    private var top: UIViewController {
        var c: UIViewController = self
        while let p = c.presentedViewController, !p.isBeingDismissed { c = p }
        return c
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable () -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        top.present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        top.present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable (String?) -> Void) {
        let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText }
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { [weak a] _ in completionHandler(a?.textFields?.first?.text) })
        top.present(a, animated: true)
    }

    // The microphone, for dictation, voice notes and meetings: the phone page and Bridge AI in it, from
    // your computer. iOS asks once itself, the first time one of them is used (Info.plist says why),
    // so WebKit doesn't ask again on top. The bundled UIs never record (the demo stands in for the
    // mic), so they can't start the question.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping @MainActor @Sendable (WKPermissionDecision) -> Void) {
        let ours = webView === web && !showingBundled && origin.protocol == Self.scheme && frame.securityOrigin.protocol == Self.scheme
        decisionHandler(ours ? .grant : .deny)
    }

    private func alert(_ text: String) {
        let a = UIAlertController(title: nil, message: text, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default))
        top.present(a, animated: true)
    }
}

// WKUserContentController holds its handlers strongly; this keeps it from holding the controller.
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { target?.userContentController(c, didReceive: m) }
}
