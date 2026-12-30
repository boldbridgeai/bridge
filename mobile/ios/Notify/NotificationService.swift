import CryptoKit
import UserNotifications

// What an iPhone does with a notification before it shows it: opens what your computer sealed (Push/),
// with this phone's key, and says that instead of "Open Bridge AI to see what's new". Apple and Bridge
// AI's notification service passed on only the sealed bytes (push/README.md). It asks nothing of anyone:
// no network, no pairing. An Apple Watch shows the same, buttons and all.
final class NotificationService: UNNotificationServiceExtension {
    private var give: ((UNNotificationContent) -> Void)?
    private var best: UNNotificationContent?

    override func didReceive(_ request: UNNotificationRequest, withContentHandler handler: @escaping (UNNotificationContent) -> Void) {
        give = handler
        best = Self.unread()
        let keys = PushKeys.all()
        guard let b = request.content.userInfo["b"] as? String, let sealed = Data(base64url: b), let (note, from) = PushKeys.open(sealed, with: keys) else { return finish() }
        let c = UNMutableNotificationContent()
        c.title = note.title
        c.body = note.body
        // Which computer, when more than one tells this phone.
        if keys.count > 1, let name = from.name { c.subtitle = name }
        c.sound = note.silent ? nil : .default
        c.threadIdentifier = from.relay
        // (Still sealed: what a tap or a button does is read from that again, by the app, never from words
        // someone else could have put here.)
        c.userInfo = ["b": b]
        best = c
        guard !note.buttons.isEmpty else { return finish() }
        // iOS shows a notification's buttons by its category, registered with their words: one for each
        // set of words. A button that lets something happen needs the phone unlocked; a plain No doesn't.
        let actions = note.buttons.map { UNNotificationAction(identifier: $0.id, title: $0.title, options: $0.safe ? [] : [.authenticationRequired]) }
        let words = (try? JSONSerialization.data(withJSONObject: [from.host] + note.buttons.map { [$0.id, $0.title, $0.safe] as [Any] } as [Any])) ?? Data()
        let id = "buttons:" + Data(SHA256.hash(data: words)).base64url
        let center = UNUserNotificationCenter.current()
        center.getDeliveredNotifications { shown in
            center.getNotificationCategories { all in
                // (Those nothing on the screen uses go, so they don't pile up.)
                let used = Set(shown.map { $0.request.content.categoryIdentifier })
                let kept = all.filter { !$0.identifier.hasPrefix("buttons:") || used.contains($0.identifier) }
                center.setNotificationCategories(kept.filter { $0.identifier != id }.union([UNNotificationCategory(identifier: id, actions: actions, intentIdentifiers: [], options: [])]))
                // Asked back, so it's in place before the notification that needs it.
                center.getNotificationCategories { _ in
                    c.categoryIdentifier = id
                    self.finish()
                }
            }
        }
    }

    // One no key here opens: from a computer this phone has let go of, or not from one at all. Never the
    // words it came with, and quietly; but as it should be on a phone that hasn't been unlocked since it
    // started, which can't read any yet.
    private static func unread() -> UNNotificationContent {
        let c = UNMutableNotificationContent()
        c.title = "Bridge AI"
        c.body = "Open Bridge AI to see what's new"
        c.interruptionLevel = PushKeys.locked ? .active : .passive
        c.sound = PushKeys.locked ? .default : nil
        return c
    }

    // iOS gives it about 30 seconds: what there is by then.
    override func serviceExtensionTimeWillExpire() { finish() }

    private func finish() {
        guard let g = give, let c = best else { return }
        give = nil
        g(c)
    }
}
