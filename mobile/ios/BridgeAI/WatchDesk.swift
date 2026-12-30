import UIKit
import WatchConnectivity

// What the Watch app asks, done here: the iPhone has the pairing, and a watch app may not hold an
// encrypted link of its own (watchOS allows WebSockets only to calls and playing audio). iOS wakes the
// app for each ask, on screen or not. What each one is: Wrist/WristDesk.swift.
final class WatchDesk: NSObject, WCSessionDelegate {
    static let shared = WatchDesk()
    private let desk = WristDesk(computers: Keychain.computers, last: { UserDefaults.standard.string(forKey: "relay") })

    func start() {
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {}
    func sessionDidBecomeInactive(_ session: WCSession) {}
    func sessionDidDeactivate(_ session: WCSession) { session.activate() } // (another watch)

    func session(_ session: WCSession, didReceiveMessageData data: Data, replyHandler: @escaping (Data) -> Void) {
        guard let (ask, sound) = Wrist.unpack(data) else { return replyHandler(Wrist.pack(WristTold(error: "Update Bridge AI on your iPhone and your watch."))) }
        let time = UIApplication.shared.beginBackgroundTask(withName: "Apple Watch")
        Task {
            replyHandler(Wrist.pack(await desk.told(ask, sound)))
            await MainActor.run { UIApplication.shared.endBackgroundTask(time) }
        }
    }
}
