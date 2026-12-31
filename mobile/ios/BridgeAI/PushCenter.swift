import UIKit
import UserNotifications

// Notifications from your computers while the app is closed (push/README.md): turned on for each
// computer in Bridge AI's own Settings › Notifications, which asks the app through the page
// (WebViewController), and what a tap or a button does. The extension (Notify/) opens and shows them.
final class PushCenter: NSObject, UNUserNotificationCenterDelegate {
    static let shared = PushCenter()
    weak var controller: WebViewController? { didSet { if let (relay, url) = waiting { waiting = nil; controller?.openNote(relay, url) } } }
    private var waiting: (String, String)? // a tap that opened the app, until there's a page to show it
    private var token: String?
    private var asked: [(Result<String, Error>) -> Void] = []

    struct Said: LocalizedError {
        let text: String
        init(_ text: String) { self.text = text }
        var errorDescription: String? { text }
    }

    // Before the app has finished opening, so a tap that opened it is heard. A phone that gets them asks
    // Apple for its token each time, as Apple says to: it can change.
    func start() {
        UNUserNotificationCenter.current().delegate = self
        #if DEBUG && targetEnvironment(simulator)
        // (-note <file>, for testing: the sealed bytes in it, shown as the extension would, eight seconds on.)
        if let at = UserDefaults.standard.string(forKey: "note"), let b = try? String(contentsOfFile: at, encoding: .utf8) {
            PushShown.make(b.trimmingCharacters(in: .whitespacesAndNewlines)) { c in
                UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: c, trigger: UNTimeIntervalNotificationTrigger(timeInterval: 8, repeats: false)))
            }
        }
        #endif
        guard !PushKeys.all().isEmpty else { return }
        Task { @MainActor in if await allowed() == .authorized { await refresh() } }
    }

    // ---------- what the page asks ----------
    // relay, name and host are the computer the page is showing, as the app has them; the page says only
    // what to do and the computer's own key for these.
    @MainActor
    func answer(_ what: String, key server: String, relay: String, name: String?, host: String) async -> [String: Any] {
        do {
            switch what {
            case "on":
                if await allowed() == .notDetermined { _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) }
                guard await allowed() == .authorized else { return await state(nil) }
                return await state(try await make(server, relay, name, host))
            case "renew": // (the notification service stopped taking the address: another)
                guard await allowed() == .authorized, PushKeys.all().contains(where: { $0.relay == relay }) else { return await state(nil) }
                return await state(try await make(server, relay, name, host, again: true))
            case "off":
                var keys = PushKeys.all()
                keys.removeAll { $0.relay == relay }
                keep(keys)
                return await state(nil)
            default:
                guard await allowed() == .authorized, let mine = PushKeys.all().first(where: { $0.relay == relay }) else { return await state(nil) }
                // (Its own key changed, or the address is still to be made with Apple's new token: made now.)
                if mine.server == server, mine.endpoint != nil, token == nil || mine.token == token { return await state(mine) }
                return await state(try await make(server, relay, name, host))
            }
        } catch {
            var s = await state(nil)
            s["error"] = error.localizedDescription
            return s
        }
    }

    private func allowed() async -> UNAuthorizationStatus {
        let s = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        return s == .provisional || s == .ephemeral ? .authorized : s
    }

    private func state(_ k: PushKey?) async -> [String: Any] {
        let may = await allowed()
        var out: [String: Any] = ["permission": may == .authorized ? "granted" : may == .denied ? "denied" : "default", "on": false]
        if let k, let endpoint = k.endpoint, let priv = k.priv {
            out["on"] = true
            out["subscription"] = ["endpoint": endpoint, "keys": ["p256dh": priv.publicKey.x963Representation.base64url, "auth": k.secret.base64url], "max": k.max ?? 2700] as [String: Any]
        }
        return out
    }

    // This phone's key for that computer, and an address for it at Bridge AI's notification service.
    @MainActor
    private func make(_ server: String, _ relay: String, _ name: String?, _ host: String, again: Bool = false) async throws -> PushKey {
        guard Data(base64url: server)?.count == 65 else { throw Said("Your computer's key didn't come through. Try again.") }
        let apple = try await appleToken()
        var keys = PushKeys.all()
        var k = keys.first(where: { $0.relay == relay && $0.server == server }) ?? .new(relay: relay, name: name, server: server, host: host)
        if again || k.endpoint == nil || k.token != apple { (k.endpoint, k.max) = try await address(apple, server); k.token = apple }
        k.name = name
        // (Let go of while this waited: no key for it stays behind.)
        guard Keychain.computers().contains(where: { $0["relay"] as? String == relay && ($0["pairing"] as? [String: Any])?["hostKey"] as? String == host }) else { throw Said("This iPhone isn't paired with that computer any more.") }
        keys = PushKeys.all().filter { $0.relay != relay } + [k]
        guard PushKeys.save(keys) else { throw Said("The iPhone's Keychain didn't take the key. Restart the iPhone, then try again.") }
        return k
    }

    private static var service: String {
        #if DEBUG
        if let s = UserDefaults.standard.string(forKey: "push") { return s } // (-push http://127.0.0.1:…, for testing)
        #endif
        return "https://push.boldbridge.ai"
    }

    private func address(_ token: String, _ server: String) async throws -> (String, Int?) {
        guard let url = URL(string: "\(Self.service)/v1/address") else { throw Said("Notifications can't be turned on here.") }
        var body: [String: Any] = ["platform": "ios", "token": token, "key": server]
        #if DEBUG
        body["sandbox"] = true // (run from Xcode: Apple keeps those apart)
        #endif
        var req = URLRequest(url: url, timeoutInterval: 20)
        req.httpMethod = "POST"
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        guard let (data, res) = try? await URLSession(configuration: .ephemeral).data(for: req) else { throw Said("Couldn't reach Bridge AI's notification service. Check the iPhone's connection, then try again.") }
        let m = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        guard (res as? HTTPURLResponse)?.statusCode == 200, let endpoint = m?["endpoint"] as? String, endpoint.hasPrefix("\(Self.service)/v1/send/") else {
            throw Said((res as? HTTPURLResponse)?.statusCode == 503 ? "Notifications in the app aren't switched on yet. They come with an update." : "Bridge AI's notification service couldn't do that just now. Try again in a few minutes.")
        }
        return (endpoint, m?["max"] as? Int)
    }

    // ---------- Apple's token ----------
    @MainActor
    private func appleToken() async throws -> String {
        if let token { return token }
        let t: String = try await withCheckedThrowingContinuation { c in
            var done = false
            let once: (Result<String, Error>) -> Void = { r in if !done { done = true; c.resume(with: r) } }
            asked.append(once)
            UIApplication.shared.registerForRemoteNotifications()
            let standIn = Self.standIn
            DispatchQueue.main.asyncAfter(deadline: .now() + (standIn == nil ? 20 : 3)) { once(standIn.map { .success($0) } ?? .failure(Said("Apple didn't answer. Check the iPhone's connection, then try again."))) }
        }
        token = t
        return t
    }

    // A Simulator build with no signing gets no token, or no answer: a made-up one, with -push only.
    private static var standIn: String? {
        #if DEBUG && targetEnvironment(simulator)
        if UserDefaults.standard.string(forKey: "push") != nil { return String(repeating: "5e", count: 32) }
        #endif
        return nil
    }

    func registered(_ result: Result<Data, Error>) {
        var r = result.map { $0.map { String(format: "%02x", $0) }.joined() }
        if case .failure = r, let s = Self.standIn { r = .success(s) }
        if case .failure = r { r = .failure(Said("Apple didn't give this iPhone an address for notifications. Try again in a few minutes.")) }
        let waiting = asked
        asked = []
        waiting.forEach { $0(r) }
    }

    // Another token since: each computer's address is made again, and its page gives it on as it opens.
    @MainActor
    private func refresh() async {
        guard let apple = try? await appleToken() else { return }
        for k in PushKeys.all() where k.token != apple {
            guard let (endpoint, max) = try? await address(apple, k.server) else { continue }
            var all = PushKeys.all()
            guard let i = all.firstIndex(where: { $0.relay == k.relay && $0.server == k.server }) else { continue }
            all[i].token = apple
            all[i].endpoint = endpoint
            all[i].max = max
            PushKeys.save(all)
        }
    }

    // ---------- the computers changed ----------
    // One let go of takes its key with it; one that moved to another relay (the same computer, by its own
    // key) keeps it there. With none left, Apple is told this phone wants no more. was: the computers
    // before, so one let go of is told to stop, if it's there to hear it.
    func follow(_ computers: [[String: Any]], was: [[String: Any]]) {
        let now = PushKeys.all()
        guard !now.isEmpty else { return }
        let next: [PushKey] = now.compactMap { k in
            let hostOf: ([String: Any]) -> String? = { ($0["pairing"] as? [String: Any])?["hostKey"] as? String }
            guard let c = computers.first(where: { $0["relay"] as? String == k.relay }) ?? computers.first(where: { hostOf($0) == k.host }), let relay = c["relay"] as? String else { return nil }
            var k = k
            k.relay = relay
            k.name = c["name"] as? String ?? k.name
            return k
        }
        if next != now { keep(next) }
        for k in now where !next.contains(where: { $0.server == k.server && $0.host == k.host }) {
            guard let endpoint = k.endpoint, let pairing = was.first(where: { $0["relay"] as? String == k.relay })?["pairing"] as? [String: Any] else { continue }
            let task = UIApplication.shared.beginBackgroundTask()
            Task { @MainActor in
                _ = try? await ComputerLink.request(relay: k.relay, pairing: pairing, method: "POST", path: "/api/push/unsubscribe", json: ["endpoint": endpoint])
                UIApplication.shared.endBackgroundTask(task)
            }
        }
    }

    private func keep(_ keys: [PushKey]) {
        PushKeys.save(keys)
        if keys.isEmpty { token = nil; UIApplication.shared.unregisterForRemoteNotifications() }
    }

    // ---------- shown, tapped, answered ----------
    // What it's about, as the computer sealed it: opened again here, so nothing that came around the seal
    // says where a tap goes. This phone's own (say) are as it made them.
    private struct Told { let relay: String; let url: String; let buttons: [PushNote.Button] }
    private func told(_ n: UNNotification) -> Told? {
        let info = n.request.content.userInfo
        if info["b"] == nil, !(n.request.trigger is UNPushNotificationTrigger) { return (info["relay"] as? String).map { Told(relay: $0, url: info["url"] as? String ?? "/", buttons: []) } }
        guard let sealed = (info["b"] as? String).flatMap({ Data(base64url: $0) }), let (note, from) = PushKeys.open(sealed) else { return nil }
        return Told(relay: from.relay, url: note.url, buttons: note.buttons)
    }

    // Not over the app while it shows that computer: it's on the screen already.
    // Both finish on the main thread: iOS updates the app's snapshot as they do, and ends an app that calls
    // from another (Swift's async forms of these do, and a tap that opened the app crashed it).
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent n: UNNotification, withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
        Task { let how = await presented(n); await MainActor.run { done(how) } }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive r: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
        Task { await pressed(r); await MainActor.run { done() } }
    }

    private func presented(_ n: UNNotification) async -> UNNotificationPresentationOptions {
        let relay = told(n)?.relay
        let here = await MainActor.run { controller?.showing(relay) ?? false }
        return here ? [] : [.banner, .list, .sound]
    }

    private func pressed(_ r: UNNotificationResponse) async {
        guard let t = told(r.notification) else { return }
        if let b = t.buttons.first(where: { $0.id == r.actionIdentifier }) { return await press(b.token, b.title, title: r.notification.request.content.title, relay: t.relay, url: t.url) }
        guard r.actionIdentifier == UNNotificationDefaultActionIdentifier else { return }
        await MainActor.run { if let controller { controller.openNote(t.relay, t.url) } else { waiting = (t.relay, t.url) } }
    }

    // A button, pressed on the iPhone or the Apple Watch: its token goes to the computer over the encrypted
    // link, which types the answer only if the agent still asks that. iOS gives the app about 30 seconds.
    private func press(_ token: String, _ pressed: String, title: String, relay: String, url: String) async {
        let task = await MainActor.run { UIApplication.shared.beginBackgroundTask() }
        defer { Task { @MainActor in UIApplication.shared.endBackgroundTask(task) } }
        guard let pairing = Keychain.computers().first(where: { $0["relay"] as? String == relay })?["pairing"] as? [String: Any] else { return }
        do {
            let (status, body) = try await ComputerLink.request(relay: relay, pairing: pairing, method: "POST", path: "/api/notify/answer", json: ["token": token])
            let m = status == 200 ? (try? JSONSerialization.jsonObject(with: body)) as? [String: Any] : nil
            if m?["ok"] as? Bool == true { return await say(title, (m?["said"] as? String).map { String($0.prefix(200)) } ?? "Answered: \(pressed)", relay, url, brief: true) }
            let why = ["expired": "That was more than 10 minutes ago.", "used": "It was answered already.", "changed": "It isn't asking that any more."][m?["why"] as? String ?? ""]
            let to = (m?["url"] as? String).flatMap { PushNote.isPlace($0) ? $0 : nil } ?? url
            await say(title, "\(why ?? "That didn't go through.") Open Bridge AI to see.", relay, to)
        } catch {
            let said: String
            switch error as? ComputerLink.Failure {
            case .offline: said = "Your computer is offline, so nothing was answered."
            case .unsure: said = "The connection dropped, so it may or may not have been answered. Open Bridge AI to see."
            default: said = "Couldn't reach your computer, so nothing was answered. Open Bridge AI to answer."
            }
            await say(title, said, relay, url)
        }
    }

    private func say(_ title: String, _ body: String, _ relay: String, _ url: String, brief: Bool = false) async {
        let c = UNMutableNotificationContent()
        c.title = title
        c.body = body
        c.userInfo = ["relay": relay, "url": url]
        c.threadIdentifier = relay
        c.interruptionLevel = brief ? .passive : .active
        let id = "answered-\(UUID().uuidString)"
        try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: c, trigger: nil))
        guard brief else { return }
        try? await Task.sleep(nanoseconds: 6_000_000_000)
        UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [id])
    }
}
