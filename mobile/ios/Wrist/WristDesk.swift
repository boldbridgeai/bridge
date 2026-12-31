import AVFoundation
import Foundation

// Each thing the Watch may ask, done on the iPhone over its own link to your computer: only these few,
// each at its own address there, never one the Watch names.
final class WristDesk {
    private let computers: () -> [[String: Any]] // paired, as Keychain has them
    private let last: () -> String? // the one the iPhone showed last
    private let line = ComputerLine()
    private let sounds = Sounds()
    private let shown = Shown()

    init(computers: @escaping () -> [[String: Any]], last: @escaping () -> String?) { (self.computers, self.last) = (computers, last) }

    // ---------- each ask ----------
    func told(_ ask: WristAsk, _ sound: Data) async -> WristTold {
        let paired = computers().filter { $0["relay"] is String && $0["pairing"] is [String: Any] }
        let last = last()
        // (One the phone has let go of since: only a look falls to another, never what was said or pressed.)
        if let to = ask.relay, ask.what != .look, !paired.contains(where: { $0["relay"] as? String == to }) {
            return WristTold(error: "Your iPhone isn't paired with that computer any more. Open Bridge AI on it.", code: "no-computer")
        }
        guard let c = paired.first(where: { $0["relay"] as? String == ask.relay }) ?? paired.first(where: { $0["relay"] as? String == last }) ?? paired.first,
              let relay = c["relay"] as? String, let pairing = c["pairing"] as? [String: Any] else {
            return WristTold(error: "Open Bridge AI on your iPhone and pair it with your computer first.", code: "no-computer")
        }
        let here = WristTold.Computer(relay: relay, name: c["name"] as? String ?? "Your computer")
        func at(_ method: String, _ path: String, _ json: Any? = nil, body: Data? = nil, type: String = "application/json", once: Bool = false, within: Double = 20) async throws -> [String: Any] {
            let r = try await line.request(relay: relay, pairing: pairing, method: method, path: path, json: json, body: body, type: type, once: once, within: within)
            let j = (try? JSONSerialization.jsonObject(with: r.body)) as? [String: Any] ?? [:]
            guard r.status == 200 else { throw Refused(status: r.status, code: j["code"] as? String, said: j["error"] as? String) }
            return j
        }
        do {
            switch ask.what {
            case .there: return WristTold()
            case .look:
                let needs = try await at("GET", "/api/needs-you")
                let map = try await at("GET", "/api/agent-map")
                var t = Look.told(needs: needs, map: map)
                t.computer = here
                t.computers = paired.count > 1 ? paired.compactMap { c in (c["relay"] as? String).map { .init(relay: $0, name: c["name"] as? String ?? "A computer") } } : nil
                await shown.keep(relay, needs["items"] as? [[String: Any]] ?? [])
                return t
            case .hear:
                guard let id = ask.id, let part = ask.part, let parts = ask.parts, let all = await sounds.add(id, part, parts, sound) else { return WristTold() }
                let r = try await at("POST", "/api/transcribe", body: try Sounds.wav(all), type: "audio/wav", within: 60)
                return WristTold(text: (r["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines))
            case .talk:
                let r = try await at("POST", "/api/talk", ["text": String((ask.text ?? "").prefix(4000)), "cid": ask.cid ?? UUID().uuidString, "page": "watch"], within: 30)
                return WristTold(turn: r["turn"] as? String, queued: r["queued"] as? Bool, started: r["started"] as? Bool)
            case .how:
                var q = URLComponents()
                q.queryItems = [.init(name: "open", value: "1"), .init(name: "page", value: "watch"), .init(name: "ear", value: "en")] + (ask.turn.map { [.init(name: "turn", value: $0)] } ?? [])
                return Look.how(try await at("GET", "/api/talk?\(q.percentEncodedQuery ?? "")"))
            case .send:
                guard let id = ask.id?.addingPercentEncoding(withAllowedCharacters: .alphanumerics), let act = ask.act, ["stop", "now", "wait", "said", "ask"].contains(act) else { return WristTold(error: "That one has gone already") }
                return Look.how(try await at("POST", "/api/talk/sends/\(id)", ["do": act]))
            case .answer:
                var item = await shown.item(relay, ask.id)
                if item == nil { let needs = try await at("GET", "/api/needs-you"); await shown.keep(relay, needs["items"] as? [[String: Any]] ?? []); item = await shown.item(relay, ask.id) }
                // (Only an answer to the question the watch had on show: qid.)
                guard let i = item, let qid = i["qid"] as? String, qid == ask.qid, let a = Look.answers(i).first(where: { $0.n == ask.n }) else { return WristTold(error: "That has moved on. Here's how it is now.", code: "changed") }
                let on = (i["machine"] as? String).flatMap { $0.addingPercentEncoding(withAllowedCharacters: .alphanumerics) }.map { "/m/\($0)" } ?? ""
                var body: [String: Any] = ["paneId": i["paneId"] ?? "", "qid": qid, "n": a.n]
                if let seq = i["seq"] as? Int { body["seq"] = seq }
                if let whole = i["whole"] as? String { body["shown"] = whole }
                let r = try await at("POST", "\(on)/api/needs-you/answer", body, once: true)
                guard r["ok"] as? Bool == true else { return WristTold(error: "That has moved on. Here's how it is now.", code: "changed") }
                return WristTold(text: r["answered"] as? String ?? a.title)
            }
        } catch let r as Refused {
            if r.code == "consent" { return WristTold(error: "Open Bridge AI on your iPhone and talk to the Chief of Staff there once. It asks you about its AI provider first.", code: "consent") }
            if r.status == 404, r.code == nil, ask.what != .send { return WristTold(error: "Update Bridge AI on \(here.name) to use it from your watch.", code: "old") }
            return WristTold(error: r.said ?? "\(here.name) couldn't do that.", code: r.code)
        } catch let f as ComputerLink.Failure {
            switch f {
            case .unsure: return WristTold(error: "The connection dropped, so it may or may not have been answered.", code: "unsure")
            case .offline: return WristTold(error: "\(here.name) is offline.", code: "offline")
            case .refused, .notPaired: return WristTold(error: "Your iPhone isn't paired with \(here.name) any more. Open Bridge AI on it.", code: "no-computer")
            default: return WristTold(error: "Couldn't reach \(here.name). Try again.", code: "offline")
            }
        } catch {
            return WristTold(error: error.localizedDescription)
        }
    }

    private struct Refused: Error { let status: Int; let code: String?; let said: String? }

    // What the watch was last shown, by computer: an answer is for one of these.
    private actor Shown {
        private var items: [String: [[String: Any]]] = [:]
        func keep(_ relay: String, _ list: [[String: Any]]) { items[relay] = list }
        func item(_ relay: String, _ id: String?) -> [String: Any]? { items[relay]?.first { Look.idOf($0) == id } }
    }
}

// What you said, in the pieces it came in, and as the sound your computer takes: 16 kHz, one channel.
actor Sounds {
    private var id = ""
    private var parts: [Int: Data] = [:]

    // All of it, with the last piece.
    func add(_ id: String, _ part: Int, _ of: Int, _ d: Data) -> Data? {
        guard of > 0, of <= 40, part >= 0, part < of else { return nil }
        if id != self.id { self.id = id; parts = [:] }
        parts[part] = d
        guard parts.count == of else { return nil }
        defer { self.id = ""; parts = [:] }
        return (0..<of).reduce(Data()) { $0 + (parts[$1] ?? Data()) }
    }

    static func wav(_ recorded: Data) throws -> Data {
        let at = FileManager.default.temporaryDirectory.appendingPathComponent("wrist-\(UUID().uuidString).m4a")
        defer { try? FileManager.default.removeItem(at: at) }
        try recorded.write(to: at, options: .completeFileProtectionUntilFirstUserAuthentication)
        let file = try AVAudioFile(forReading: at)
        guard let to = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true),
              let turn = AVAudioConverter(from: file.processingFormat, to: to),
              let input = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(min(file.length, AVAudioFramePosition(file.processingFormat.sampleRate * 120)))) else { throw ComputerLink.Failure.badAnswer }
        try file.read(into: input)
        guard let out = AVAudioPCMBuffer(pcmFormat: to, frameCapacity: AVAudioFrameCount(Double(input.frameLength) * 16000 / file.processingFormat.sampleRate) + 4096) else { throw ComputerLink.Failure.badAnswer }
        // The input block is @Sendable on Xcode 26+, so wrap the single buffer instead of capturing it directly.
        final class OnceBuffer: @unchecked Sendable {
            var buffer: AVAudioPCMBuffer?
            init(_ buffer: AVAudioPCMBuffer) { self.buffer = buffer }
        }
        let once = OnceBuffer(input)
        var wrong: NSError?
        turn.convert(to: out, error: &wrong) { _, status in
            guard let buffer = once.buffer else { status.pointee = .endOfStream; return nil }
            once.buffer = nil
            status.pointee = .haveData
            return buffer
        }
        if let wrong { throw wrong }
        let pcm = Data(bytes: out.int16ChannelData![0], count: Int(out.frameLength) * 2)
        func le(_ n: UInt32, _ bytes: Int = 4) -> Data { withUnsafeBytes(of: n.littleEndian) { Data($0.prefix(bytes)) } }
        var wav = Data("RIFF".utf8)
        wav.append(le(UInt32(36 + pcm.count)))
        wav.append(Data("WAVEfmt ".utf8))
        for (n, bytes) in [(16, 4), (1, 2), (1, 2), (16000, 4), (32000, 4), (2, 2), (16, 2)] as [(UInt32, Int)] { wav.append(le(n, bytes)) }
        wav.append(Data("data".utf8))
        wav.append(le(UInt32(pcm.count)))
        wav.append(pcm)
        return wav
    }
}
