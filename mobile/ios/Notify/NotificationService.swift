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
        best = PushShown.unread()
        PushShown.make(request.content.userInfo["b"] as? String, soFar: { self.best = $0 }) { c in
            self.best = c
            self.finish()
        }
    }

    // iOS gives it about 30 seconds: what there is by then.
    override func serviceExtensionTimeWillExpire() { finish() }

    private func finish() {
        guard let g = give, let c = best else { return }
        give = nil
        g(c)
    }
}
