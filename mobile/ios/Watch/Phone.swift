import Foundation
import WatchConnectivity

// Asks go to the iPhone app, which iOS wakes for them.
final class Phone: NSObject, WCSessionDelegate, @unchecked Sendable { // (ready: only on the main queue)
    static let shared = Phone()
    struct Away: LocalizedError { var errorDescription: String? { "Your iPhone isn't in reach. Bring it closer, or turn on its Bluetooth." } }

    private var ready: [CheckedContinuation<Void, Never>] = []

    func start() { if WCSession.default.delegate == nil { WCSession.default.delegate = self; WCSession.default.activate() } }

    func ask(_ ask: WristAsk, _ sound: Data? = nil) async throws -> WristTold {
        start()
        if WCSession.default.activationState != .activated { await withCheckedContinuation { c in DispatchQueue.main.async { if WCSession.default.activationState == .activated { c.resume() } else { self.ready.append(c) } } } }
        // (In reach a moment after the app opens, as the two find each other.)
        for _ in 0..<20 where !WCSession.default.isReachable { try await Task.sleep(nanoseconds: 150_000_000) }
        guard WCSession.default.isReachable else { throw Away() }
        let d: Data = try await withCheckedThrowingContinuation { c in
            WCSession.default.sendMessageData(Wrist.pack(ask, sound), replyHandler: { c.resume(returning: $0) }, errorHandler: { c.resume(throwing: (($0 as? WCError)?.code == .notReachable) ? Away() : $0) })
        }
        return (try? JSONDecoder().decode(WristTold.self, from: d)) ?? WristTold(error: "Update Bridge AI on your iPhone and your watch.")
    }

    func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        DispatchQueue.main.async { let all = self.ready; self.ready = []; for c in all { c.resume() } }
    }
}
