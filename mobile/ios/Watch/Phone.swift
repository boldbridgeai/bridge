import Foundation
import WatchConnectivity

// Asks go to the iPhone app, which iOS wakes for them.
final class Phone: NSObject, WCSessionDelegate, @unchecked Sendable {
    static let shared = Phone()
    struct Away: LocalizedError { var errorDescription: String? { "Your iPhone isn't in reach. Bring it closer, or turn on its Bluetooth." } }

    // Asked, and no answer came: whether it was done isn't known.
    struct Quiet: LocalizedError { var errorDescription: String? { "Your iPhone hasn't answered. Bring it closer, then try again." } }

    // watchOS hasn't joined the two yet, as just after they're paired. Nothing was asked.
    struct Joining: LocalizedError { var errorDescription: String? { "Your watch is still connecting to your iPhone. Try again in a minute." } }

    func start() {
        if WCSession.default.delegate == nil { WCSession.default.delegate = self }
        if WCSession.default.activationState != .activated { WCSession.default.activate() }
    }

    func ask(_ ask: WristAsk, _ sound: Data? = nil) async throws -> WristTold {
        start()
        for _ in 0..<50 where WCSession.default.activationState != .activated { try await Task.sleep(nanoseconds: 200_000_000) }
        guard WCSession.default.activationState == .activated else { throw Joining() }
        // (In reach a moment after the app opens, as the two find each other.)
        for _ in 0..<20 where !WCSession.default.isReachable { try await Task.sleep(nanoseconds: 150_000_000) }
        guard WCSession.default.isReachable else { throw Away() }
        let d: Data = try await withCheckedThrowingContinuation { c in
            let once = Once(c)
            WCSession.default.sendMessageData(Wrist.pack(ask, sound), replyHandler: { once.end(.success($0)) }, errorHandler: { once.end(.failure(($0 as? WCError)?.code == .notReachable ? Away() : Quiet())) })
            // (An iPhone that goes away in the middle of it: nothing is said of that for minutes, so it's asked
            // now and then whether it's there.)
            Task {
                var waited = 0.0, away = 0.0, heard = 0.0
                var there: There?
                while !once.over {
                    try? await Task.sleep(nanoseconds: 500_000_000)
                    waited += 0.5
                    away = WCSession.default.isReachable ? 0 : away + 0.5
                    if there?.said == true { (there, heard) = (nil, waited) }
                    if there == nil, waited - heard >= Wrist.asks { there = There(at: waited) }
                    if waited >= Wrist.patience(ask.what) || away >= Wrist.gone || there.map({ waited - $0.at >= Wrist.wakes }) == true { once.end(.failure(Quiet())) }
                }
            }
        }
        return (try? JSONDecoder().decode(WristTold.self, from: d)) ?? WristTold(error: "Update Bridge AI on your iPhone and your watch.")
    }

    func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {}
}

// Whether the iPhone is there, asked once.
private final class There: @unchecked Sendable {
    let at: Double
    private let lock = NSLock()
    private var yes = false
    var said: Bool { lock.withLock { yes } }
    init(at: Double) {
        self.at = at
        WCSession.default.sendMessageData(Wrist.pack(WristAsk(what: .there)), replyHandler: { _ in self.lock.withLock { self.yes = true } }, errorHandler: { _ in })
    }
}

// One answer, whichever comes first.
private final class Once: @unchecked Sendable {
    private let lock = NSLock()
    private var c: CheckedContinuation<Data, Error>?
    init(_ c: CheckedContinuation<Data, Error>) { self.c = c }
    var over: Bool { lock.withLock { c == nil } }
    func end(_ r: Result<Data, Error>) { lock.withLock { defer { c = nil }; return c }?.resume(with: r) }
}
