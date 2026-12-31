import LocalAuthentication
import SwiftUI
import WatchKit

// What the watch shows, and one question to the Chief of Staff at a time.
@MainActor
final class Desk: ObservableObject {
    enum Place: Hashable { case talk, need(String, String?) }
    enum Stage: Equatable { case listening, hearing, asking, answering, answered, failed(String) }

    @Published var path: [Place] = []
    @Published private(set) var needs: [WristTold.Need]?
    @Published private(set) var working: [WristTold.Agent]?
    @Published private(set) var computer: WristTold.Computer?
    @Published private(set) var computers: [WristTold.Computer]?
    @Published private(set) var problem: String?
    @Published var answerProblem: String?
    @Published var aloud: Bool = UserDefaults.standard.object(forKey: "aloud") as? Bool ?? true { didSet { UserDefaults.standard.set(aloud, forKey: "aloud"); if !aloud { voice.stop() } } }

    // Talk.
    @Published private(set) var stage: Stage = .listening
    @Published private(set) var said = ""
    @Published private(set) var answer = ""
    @Published private(set) var doing: String?
    @Published private(set) var sends: [WristTold.Send] = []
    @Published private(set) var note: String?
    @Published private(set) var pressing: [String: String] = [:] // a send's Stop or Send Now, on its way: its id -> which
    @Published private(set) var level: Double = 0
    @Published private(set) var speaking = false

    private let ear = Ear()
    private let voice = Voice()
    private var run: Task<Void, Never>?
    private var told: Set<String> = [] // sends said, or being said
    private var relay: String? = UserDefaults.standard.string(forKey: "relay")
    private var ticking: Task<Void, Never>?

    init() {
        Phone.shared.start()
        voice.changed = { [weak self] on in self?.speaking = on }
        ear.level = { [weak self] l in self?.level = l }
    }

    // ---------- what needs you ----------
    func active(_ on: Bool) {
        ticking?.cancel()
        guard on else { return }
        ticking = Task { while !Task.isCancelled { if path.last != .talk { await lookNow() }; try? await Task.sleep(nanoseconds: 15_000_000_000) } }
    }
    func look() { problem = nil; Task { await lookNow() } }
    func lookNow() async {
        do {
            let t = try await Phone.shared.ask(WristAsk(what: .look, relay: relay))
            if let e = t.error { problem = e; if t.code == "no-computer" { needs = nil; working = nil }; return }
            (needs, working, computer, computers, problem) = (t.needs ?? [], t.working ?? [], t.computer, t.computers, nil)
        } catch { problem = error.localizedDescription }
    }
    func pick(_ to: String) {
        relay = to
        UserDefaults.standard.set(to, forKey: "relay")
        (needs, working) = (nil, nil)
        computer = computers?.first { $0.relay == to }
        look()
    }
    // Whether it's you wearing it: at once, with nothing to do, while the watch has been on your wrist since
    // its passcode was entered; else it asks for that. A watch with no passcode can't tell, so what lets
    // something happen (a Yes, what the Chief of Staff sends) isn't done from it.
    private func wearer(_ why: String) async -> Bool {
        await withCheckedContinuation { c in LAContext().evaluatePolicy(.deviceOwnerAuthenticationWithWristDetection, localizedReason: why) { ok, _ in c.resume(returning: ok) } }
    }
    private static let passcode = "Your watch couldn't tell it's you. Set a passcode on it (Settings, Passcode), or do this on your iPhone."

    // What was answered, or nil (answerProblem says why).
    func answer(_ n: WristTold.Need, _ a: WristTold.Answer) async -> String? {
        answerProblem = nil
        if !a.no, !(await wearer("Answer \(a.title)")) { answerProblem = Self.passcode; return nil }
        do {
            let t = try await Phone.shared.ask(WristAsk(what: .answer, relay: computer?.relay, id: n.id, qid: n.qid, n: a.n))
            if let e = t.error { await lookNow(); answerProblem = e; return nil }
            needs?.removeAll { $0.id == n.id }
            return t.text ?? a.title
        } catch { answerProblem = error.localizedDescription; return nil }
    }

    // ---------- Talk ----------
    func talkNow() {
        path = [.talk]
        listen()
    }
    func listen() {
        run?.cancel()
        voice.stop()
        (stage, said, answer, doing, sends, note) = (.listening, "", "", nil, [], nil)
        run = Task { await talk() }
    }
    func finished() { ear.done() } // (a tap: that's all of it)
    func leave() { run?.cancel(); ear.cancel(); voice.stop(); for s in sends where !s.waits { Task { await act(s, "ask") } }; sends = [] }
    func hush() { voice.stop() }

    private func talk() async {
        do {
            guard let sound = try await ear.listen() else { if !Task.isCancelled { stage = .failed("I didn't hear anything.") }; return }
            try Task.checkCancellation()
            stage = .hearing
            WKInterfaceDevice.current().play(.stop)
            let id = UUID().uuidString
            let pieces = Wrist.pieces(sound)
            var words = ""
            for (n, p) in pieces.enumerated() {
                let t = try await Phone.shared.ask(WristAsk(what: .hear, relay: computer?.relay ?? relay, id: id, part: n, parts: pieces.count), p)
                if let e = t.error { stage = .failed(e); return }
                words = t.text ?? words
            }
            try Task.checkCancellation()
            guard !words.isEmpty else { stage = .failed("I didn't catch that."); return }
            said = words
            stage = .asking
            // (No answer to it: asked once more, as the same words, which the computer takes once.)
            let these = WristAsk(what: .talk, relay: computer?.relay ?? relay, text: words, cid: id)
            let t: WristTold
            do { t = try await Phone.shared.ask(these) } catch is Phone.Quiet { t = try await Phone.shared.ask(these) }
            if let e = t.error { stage = .failed(e); return }
            stage = .answering
            try await follow(t)
        } catch is CancellationError { return } catch { if !Task.isCancelled { stage = .failed(error.localizedDescription) } }
    }

    private func follow(_ asked: WristTold) async throws {
        var f = Following(started: asked.started == true)
        var missed = 0
        let end = Date().addingTimeInterval(600)
        while Date() < end {
            try Task.checkCancellation()
            let t: WristTold
            do {
                t = try await Phone.shared.ask(WristAsk(what: .how, relay: computer?.relay ?? relay, turn: asked.turn))
                if let e = t.error { throw Said(e) }
                missed = 0
            } catch is CancellationError { throw CancellationError() } catch {
                if f.done, sends.isEmpty { return } // (Its answer is here: there's nothing to say went wrong.)
                missed += error is Phone.Quiet ? 3 : 1 // (it was waited for a while already)
                if missed > 5 { throw error }
                try await Task.sleep(nanoseconds: 1_500_000_000)
                continue
            }
            held(t.sends ?? [])
            for s in f.look(t) where aloud { voice.say(s) }
            (answer, doing) = (f.answer, f.doing)
            if f.done, stage == .answering {
                if let p = f.problem { if f.answer.isEmpty { stage = .failed(p) } else { note = p; stage = .answered } } else { stage = .answered; WKInterfaceDevice.current().play(.success) }
            }
            // (After its answer, for as long as something waits to be sent, and a minute in case something will.)
            if f.over, sends.isEmpty { return }
            try await Task.sleep(nanoseconds: sends.contains { !$0.waits } ? 700_000_000 : f.done && sends.isEmpty ? 2_000_000_000 : 1_000_000_000)
        }
    }
    private struct Said: LocalizedError { let errorDescription: String?; init(_ s: String) { errorDescription = s } }

    // What the Chief of Staff is about to send: said first, and it goes three seconds after you've heard it
    // to its end, unless you press Stop. Not read aloud, or cut short: it waits for you to press.
    private func held(_ now: [WristTold.Send]) {
        sends = now
        for s in now where !s.waits && !told.contains(s.id) {
            told.insert(s.id)
            WKInterfaceDevice.current().play(.notification)
            guard aloud else { Task { await act(s, "ask") }; continue }
            voice.say("Sending to \(s.to): \(s.brief)") { [weak self] heard in Task { await self?.act(s, heard ? "said" : "ask") } }
        }
    }
    func act(_ s: WristTold.Send, _ what: String) async {
        var what = what
        if what == "now" || what == "said", !(await wearer("Send to \(s.to)")) { note = Self.passcode; if what == "now" { return }; what = "ask" }
        let pressed = what == "stop" || what == "now"
        if pressed {
            // (Stop goes also while Send Now is on its way.)
            if pressing[s.id] == what { return }
            pressing[s.id] = what
            note = nil
        }
        defer { if pressed, pressing[s.id] == what { pressing[s.id] = nil } }
        do {
            let t = try await Phone.shared.ask(WristAsk(what: .send, relay: computer?.relay ?? relay, id: s.id, act: what))
            if let e = t.error { if pressed { note = e; WKInterfaceDevice.current().play(.failure) }; return }
            if let left = t.sends { sends = left }
            if what == "stop" { note = "Stopped. Nothing was sent to \(s.to)."; WKInterfaceDevice.current().play(.success) }
        } catch {
            // (Not known to have got there: never said to be stopped, or sent.)
            if pressed { note = "It may \(what == "stop" ? "still be" : "not have been") sent. \(error.localizedDescription)"; WKInterfaceDevice.current().play(.failure) }
        }
    }
}
