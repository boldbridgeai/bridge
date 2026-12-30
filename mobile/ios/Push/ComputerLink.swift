import CryptoKit
import Foundation

// One request to your computer over the encrypted link, without the page: a notification's button is
// answered while the app is closed, when there's no page to ask. The same link as the page's
// (relay/web/link.js, which says how it's made and why), with the same pairing and fresh keys each
// time; the relay passes on bytes it can't read. Only to a computer this phone is paired with: a
// welcome that isn't from its key ends it.
final class ComputerLink {
    // unsure: it was on its way when the link ended, so it may have been done.
    enum Failure: Error, Equatable { case notPaired, offline, refused, unreachable, badAnswer, unsure }

    private enum Kind { static let req: UInt8 = 1, body: UInt8 = 2, end: UInt8 = 3, head: UInt8 = 4, err: UInt8 = 5, gone: UInt8 = 15, move: UInt8 = 16 }
    private static let chunk = 192 * 1024
    private static let most = 8 * 1024 * 1024 // an answer bigger than this isn't one of these

    private let socket: URLSessionWebSocketTask
    private var send: SymmetricKey?
    private var receive: SymmetricKey?
    private var sent: UInt64 = 0
    private var received: UInt64 = 0
    private var stream: UInt32 = 0 // one for each request

    private init(_ socket: URLSessionWebSocketTask) { self.socket = socket }

    // relay: https://<id>.boldbridge.app. pairing: as the page keeps it in the Keychain
    // ({ device: { priv, pub }, hostKey }). onPart: each piece of the answer as it comes.
    static func request(relay: String, pairing: [String: Any], method: String, path: String, json: Any? = nil, body: Data? = nil, type: String = "application/json",
                        within seconds: Double = 20, onPart: ((Data) -> Void)? = nil) async throws -> (status: Int, body: Data) {
        let out = try body ?? json.map { try JSONSerialization.data(withJSONObject: $0, options: .fragmentsAllowed) }
        let link = try make(relay, pairing)
        defer { link.close() }
        do {
            return try await link.within(seconds) {
                try await link.shake()
                return try await link.ask(method, path, out, type, onPart)
            }
        } catch { throw link.ended(error) }
    }

    // How it ended, as far as this phone can tell: only the computer's own word (refused, sealed like the
    // rest) says that something on its way wasn't done. The relay's, or a silence, doesn't.
    private var asked = false
    func ended(_ e: Error) -> Error { asked && (e as? Failure) != .refused ? Failure.unsure : e }

    // One to ask several things of, one after another (ComputerLine).
    static func open(relay: String, pairing: [String: Any], within seconds: Double = 10) async throws -> ComputerLink {
        let link = try make(relay, pairing)
        do { try await link.within(seconds) { try await link.shake() } } catch { link.close(); throw error }
        return link
    }
    func ask(_ method: String, _ path: String, body: Data?, type: String, within seconds: Double) async throws -> (status: Int, body: Data) {
        try await within(seconds) { try await self.ask(method, path, body, type, nil) }
    }
    func close() { socket.cancel(with: .normalClosure, reason: nil); session?.invalidateAndCancel() }

    private var session: URLSession?
    private var keys: (mine: P256.KeyAgreement.PrivateKey, host: Data)?
    private static func make(_ relay: String, _ pairing: [String: Any]) throws -> ComputerLink {
        guard let device = (pairing["device"] as? [String: Any])?["priv"] as? [String: Any], let d = (device["d"] as? String).flatMap({ Data(base64url: $0) }),
              let mine = try? P256.KeyAgreement.PrivateKey(rawRepresentation: d),
              let host = (pairing["hostKey"] as? String).flatMap({ Data(base64url: $0) }),
              var url = URLComponents(string: relay), let scheme = url.scheme, ["https", "http"].contains(scheme) else { throw Failure.notPaired }
        url.scheme = scheme == "https" ? "wss" : "ws"
        url.path = "/_relay/link"
        guard let address = url.url else { throw Failure.notPaired }
        let session = URLSession(configuration: .ephemeral)
        let socket = session.webSocketTask(with: address)
        socket.maximumMessageSize = 1024 * 1024
        socket.resume()
        let link = ComputerLink(socket)
        link.session = session
        link.keys = (mine, host)
        return link
    }

    // Past that long, the link is over.
    private func within<T>(_ seconds: Double, _ work: @escaping () async throws -> T) async throws -> T {
        try await withThrowingTaskGroup(of: T.self) { group in
            group.addTask { try await work() }
            group.addTask {
                try await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
                self.socket.cancel(with: .goingAway, reason: nil)
                throw Failure.unreachable
            }
            defer { group.cancelAll() }
            return try await group.next()!
        }
    }

    private enum Word { case there, sealed(Data) }

    // The next word: from the relay in the clear, that the computer's there (or not, now or in the
    // middle: that ends it), or bytes from the computer. Anything else it says is passed over.
    private func next() async throws -> Word {
        while true {
            let m: URLSessionWebSocketTask.Message
            do { m = try await socket.receive() } catch { throw Failure.unreachable }
            switch m {
            case .data(let b): return .sealed(b)
            case .string(let s):
                guard let there = ((try? JSONSerialization.jsonObject(with: Data(s.utf8))) as? [String: Any])?["host"] as? Bool else { continue }
                if !there { throw Failure.offline }
                return .there
            @unknown default: continue
            }
        }
    }

    private func bytes() async throws -> Data {
        while true { if case .sealed(let b) = try await next() { return b } }
    }

    // ---------- the handshake ----------
    private func shake() async throws {
        guard let (device, host) = keys.map({ ($0.mine, $0.host) }) else { throw Failure.notPaired }
        // The relay says first whether the computer's there.
        guard case .there = try await next() else { throw Failure.badAnswer }
        let eph = P256.KeyAgreement.PrivateKey()
        let e = eph.publicKey.x963Representation
        let d = device.publicKey.x963Representation
        try await plain(["t": "hello", "v": 1, "e": e.base64url, "d": d.base64url, "name": "", "seal": 1])
        let b = try await bytes()
        guard b.first == 0, let m = (try? JSONSerialization.jsonObject(with: b.dropFirst())) as? [String: Any], m["t"] as? String == "welcome" else { throw Failure.refused }
        // The computer this phone was paired with, or nothing.
        guard let eH = (m["e"] as? String).flatMap({ Data(base64url: $0) }), let h = (m["h"] as? String).flatMap({ Data(base64url: $0) }), h == host,
              let eHKey = try? P256.KeyAgreement.PublicKey(x963Representation: eH), let hKey = try? P256.KeyAgreement.PublicKey(x963Representation: h),
              let one = try? eph.sharedSecretFromKeyAgreement(with: eHKey), let two = try? device.sharedSecretFromKeyAgreement(with: eHKey), let three = try? eph.sharedSecretFromKeyAgreement(with: hKey)
        else { throw Failure.refused }
        let salt = Data(SHA256.hash(data: e + d + eH + h))
        let ikm = SymmetricKey(data: [one, two, three].reduce(Data()) { $0 + $1.withUnsafeBytes { Data($0) } })
        send = HKDF<SHA256>.deriveKey(inputKeyMaterial: ikm, salt: salt, info: Data("bridge link v1 phone to computer".utf8), outputByteCount: 32)
        receive = HKDF<SHA256>.deriveKey(inputKeyMaterial: ikm, salt: salt, info: Data("bridge link v1 computer to phone".utf8), outputByteCount: 32)
    }

    private func plain(_ m: [String: Any]) async throws {
        try await put(Data([0]) + (try JSONSerialization.data(withJSONObject: m)))
    }

    private func put(_ b: Data) async throws {
        do { try await socket.send(.data(b)) } catch { throw Failure.unreachable }
    }

    // ---------- sealed records: AES-256-GCM, a key each way, the nonce a counter ----------
    private static func nonce(_ n: UInt64) -> AES.GCM.Nonce {
        try! AES.GCM.Nonce(data: Data(count: 4) + withUnsafeBytes(of: n.bigEndian) { Data($0) })
    }

    private func seal(_ kind: UInt8, _ body: Data) async throws {
        guard let send else { throw Failure.refused }
        let record = Data([kind]) + withUnsafeBytes(of: stream.bigEndian) { Data($0) } + body
        let box = try AES.GCM.seal(record, using: send, nonce: Self.nonce(sent))
        sent += 1
        try await put(Data([1]) + box.ciphertext + box.tag)
    }

    private func open(_ b: Data) throws -> (kind: UInt8, stream: UInt32, body: Data) {
        guard let receive, b.count >= 1 + 5 + 16, b.first == 1,
              let box = try? AES.GCM.SealedBox(nonce: Self.nonce(received), ciphertext: b.dropFirst().dropLast(16), tag: b.suffix(16)),
              let p = (try? AES.GCM.open(box, using: receive)).map({ Data($0) }) else { throw Failure.badAnswer }
        received += 1
        return (p[0], p[1..<5].reduce(0) { $0 << 8 | UInt32($1) }, p.subdata(in: 5..<p.count))
    }

    // ---------- the request ----------
    private func ask(_ method: String, _ path: String, _ body: Data?, _ type: String, _ onPart: ((Data) -> Void)?) async throws -> (status: Int, body: Data) {
        stream += 1
        asked = true
        try await seal(Kind.req, try JSONSerialization.data(withJSONObject: ["m": method, "u": path, "h": body == nil ? [] : [["content-type", type]], "body": body != nil] as [String: Any]))
        if let body {
            var at = 0
            while at < body.count {
                let to = min(at + Self.chunk, body.count)
                try await seal(Kind.body, body.subdata(in: at..<to))
                at = to
            }
            try await seal(Kind.end, Data())
        }
        var status = 0
        var got = Data()
        while true {
            let r = try open(try await bytes())
            if r.kind == Kind.gone { throw Failure.refused } // (unpaired: nothing is done for this phone)
            // (It has moved to another relay, which the page hears too: it still does what it was asked here.)
            if r.kind == Kind.move { continue }
            guard r.stream == stream else { continue }
            switch r.kind {
            case Kind.head: status = ((try? JSONSerialization.jsonObject(with: r.body)) as? [String: Any])?["s"] as? Int ?? 0
            case Kind.body:
                if let onPart { onPart(r.body) } else { got.append(r.body) }
                if got.count > Self.most { throw Failure.badAnswer }
            case Kind.end: return (status, got)
            case Kind.err: throw Failure.badAnswer
            default: break
            }
        }
    }
}

// One link to a computer, kept a little while for asks that follow each other (the Watch's), each in its
// turn. One that dropped meanwhile is made again, and the ask made again on it; for one that mustn't be
// done twice (once), a new link from the start.
actor ComputerLine {
    private var link: ComputerLink?
    private var to = ""
    private var last: Task<Void, Never>?
    private var closing: Task<Void, Never>?

    func request(relay: String, pairing: [String: Any], method: String, path: String, json: Any? = nil, body: Data? = nil, type: String = "application/json", once: Bool = false, within seconds: Double = 20) async throws -> (status: Int, body: Data) {
        let out = try body ?? json.map { try JSONSerialization.data(withJSONObject: $0, options: .fragmentsAllowed) }
        let before = last
        let mine = Task { () throws -> (status: Int, body: Data) in
            await before?.value
            return try await self.turn(relay, pairing, method, path, out, type, once, seconds)
        }
        last = Task { _ = try? await mine.value }
        return try await mine.value
    }

    private func turn(_ relay: String, _ pairing: [String: Any], _ method: String, _ path: String, _ body: Data?, _ type: String, _ once: Bool, _ seconds: Double) async throws -> (status: Int, body: Data) {
        closing?.cancel()
        defer { closing = Task { try? await Task.sleep(nanoseconds: 20_000_000_000); if !Task.isCancelled { self.shut() } } }
        if once || to != relay { shut() }
        if let link {
            do { return try await link.ask(method, path, body: body, type: type, within: seconds) } catch { shut() }
        }
        let fresh = try await ComputerLink.open(relay: relay, pairing: pairing)
        link = fresh
        to = relay
        do { return try await fresh.ask(method, path, body: body, type: type, within: seconds) } catch { shut(); throw once ? fresh.ended(error) : error }
    }

    private func shut() { link?.close(); link = nil }
}
