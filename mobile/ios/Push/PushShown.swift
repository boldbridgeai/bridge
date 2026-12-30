import CryptoKit
import Foundation
import UserNotifications

// What a notification says once it's opened (PushKeys), and its buttons. The extension's (Notify/), and a
// debug build's in the Simulator, where a push that's made up never reaches the extension (PushCenter).
enum PushShown {
    // b: the sealed bytes, as they came. soFar: what there is before its buttons are in place.
    static func make(_ b: String?, soFar: @escaping (UNNotificationContent) -> Void = { _ in }, done: @escaping (UNNotificationContent) -> Void) {
        let keys = PushKeys.all()
        guard let b, let sealed = Data(base64url: b), let (note, from) = PushKeys.open(sealed, with: keys) else { return done(unread()) }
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
        guard !note.buttons.isEmpty else { return done(c) }
        soFar(c)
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
                    done(c)
                }
            }
        }
    }

    // One no key here opens: from a computer this phone has let go of, or not from one at all. Never the
    // words it came with, and quietly; but as it should be on a phone that hasn't been unlocked since it
    // started, which can't read any yet.
    static func unread() -> UNNotificationContent {
        let c = UNMutableNotificationContent()
        c.title = "Bridge AI"
        c.body = "Open Bridge AI to see what's new"
        c.interruptionLevel = PushKeys.locked ? .active : .passive
        c.sound = PushKeys.locked ? .default : nil
        return c
    }
}
