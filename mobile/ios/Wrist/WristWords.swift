import Foundation

// What the Watch app (Watch/) and the iPhone app (BridgeAI/WatchDesk.swift) say to each other. The
// Watch has no pairing and no way to your computer: it asks the iPhone, which does these few things and
// nothing else over its own encrypted link. A piece of what you said has its sound after the words.
struct WristAsk: Codable, Equatable {
    enum What: String, Codable {
        case look // what needs you, and who's working
        case hear // a piece of what you said (id, part, parts); after the last, your words come back
        case talk // your words, to the Chief of Staff (text, cid: the same if it's asked again)
        case how // how its answer's going (turn)
        case send // what it's about to send: Stop, Send now, or that you heard it (id, act)
        case answer // one of the answers to what needs you (id, qid, n)
        case there // nothing: only that the iPhone answers, while it's busy with one of the others
    }
    var what: What
    var relay: String? // which computer; none: the one the iPhone showed last
    var id: String?
    var part: Int?
    var parts: Int?
    var text: String?
    var cid: String?
    var turn: String?
    var act: String?
    var qid: String?
    var n: String?
}

struct WristTold: Codable, Equatable {
    struct Computer: Codable, Equatable, Identifiable { var relay: String; var name: String; var id: String { relay } }
    struct Agent: Codable, Equatable, Identifiable { var id: String; var name: String; var project: String?; var device: String? }
    struct Answer: Codable, Equatable { var n: String; var title: String; var no: Bool }
    struct Need: Codable, Equatable, Identifiable {
        var id: String
        var qid: String?
        var name: String
        var project: String?
        var device: String? // another of your computers, when it's there
        var kind: String // permission, question, failed, review, limit…
        var text: String
        var about: String? // all of what it's for: its answers go under it
        var answers: [Answer]
    }
    struct Send: Codable, Equatable, Identifiable { var id: String; var to: String; var brief: String; var waits: Bool }

    var error: String?
    var code: String?
    var computer: Computer?
    var computers: [Computer]?
    var needs: [Need]?
    var working: [Agent]?
    var text: String? // what you said; or what came of an answer
    var turn: String?
    var queued: Bool?
    var started: Bool? // the Chief of Staff wasn't running: it takes a while
    var found: Bool? // it has your words
    var answer: String?
    var say: [String]? // its finished sentences, for the ear (shared/talk/ear.js, on the computer)
    var left: Bool? // there's something in it that isn't read out
    var doing: String?
    var status: String? // the Chief of Staff's: working, blocked, idle…
    var sends: [Send]?
}

enum Wrist {
    // What one message may hold: WatchConnectivity refuses more than about 64 KB.
    static let most = 60_000
    static let piece = 48_000
    // How long the watch waits for the iPhone, in seconds: a little more than the iPhone gives your computer, so
    // it's the iPhone that says what's wrong when it can.
    static func patience(_ what: WristAsk.What) -> Double {
        switch what {
        case .hear: return 100
        case .talk: return 60
        case .look, .answer: return 40
        case .how, .send: return 32
        case .there: return wakes
        }
    }
    static let gone = 4.0 // ...and how long once it's out of reach, as it can be for a moment
    // watchOS can go on saying it's in reach when it isn't: with no answer yet, it's asked this often whether
    // it's there, and given this long to say so, as iOS may have to open the app first.
    static let asks = 4.0, wakes = 8.0

    static func pack(_ ask: WristAsk, _ sound: Data? = nil) -> Data {
        var d = (try? JSONEncoder().encode(ask)) ?? Data()
        if let sound { d.append(0x0A); d.append(sound) } // (JSON has no line break of its own here)
        return d
    }

    static func unpack(_ d: Data) -> (ask: WristAsk, sound: Data)? {
        let at = d.firstIndex(of: 0x0A)
        guard let ask = try? JSONDecoder().decode(WristAsk.self, from: at.map { Data(d[..<$0]) } ?? d) else { return nil }
        return (ask, at.map { Data(d[d.index(after: $0)...]) } ?? Data())
    }

    // As one message: what doesn't fit goes, the last of what needs you first.
    static func pack(_ told: WristTold) -> Data {
        var t = told
        while true {
            let d = (try? JSONEncoder().encode(t)) ?? Data()
            if d.count <= most { return d }
            if t.needs?.isEmpty == false { t.needs?.removeLast() } else if t.working?.isEmpty == false { t.working?.removeLast() } else if let a = t.answer, a.count > 500 { t.answer = String(a.prefix(a.count / 2)) + "…"; t.left = true } else { return (try? JSONEncoder().encode(WristTold(error: "That's too long for the watch. It's on your iPhone."))) ?? Data() }
        }
    }

    // Sound in as many messages as it takes.
    static func pieces(_ d: Data) -> [Data] { stride(from: 0, to: d.count, by: piece).map { d.subdata(in: $0..<min($0 + piece, d.count)) } }
}

// When someone has finished talking, from how loud it is ten times a second: once they've said
// something, a second and a half of quiet. Quiet is the room's own: the lowest it has been in the last
// three seconds, which talking always dips to and a steady noise never leaves.
struct Hush {
    private var levels: [Float] = []
    private(set) var spoke = false

    // level: decibels, 0 the loudest. True: that's the end of it.
    mutating func heard(_ level: Float) -> Bool {
        levels.append(max(-80, min(0, level)))
        let lately = levels.suffix(30).min() ?? -80
        let loud = max((levels.count < 30 ? min(lately, -50) : lately) + 12, -42)
        spoke = levels.filter { $0 > loud }.count >= 3
        return spoke && levels.count >= 15 && levels.suffix(15).allSatisfy { $0 <= loud }
    }
}

// The Chief of Staff's answer, followed from one look to the next (as src/voice/talk.js does): what's
// new to say aloud, and whether that's all of it.
struct Following {
    static let sayMost = 700 // letters read aloud; the rest is on the screen and in its chat
    private(set) var answer = ""
    private(set) var doing: String?
    private(set) var done = false
    private(set) var over = false // nothing more to look for: a minute after its answer, as it can hand out work just after it
    private(set) var problem: String?
    private var ended: Date?
    private var said = 0
    private var letters = 0
    private var hushed = false
    private var idle = 0
    private var quietSince: Date?
    private let started: Bool

    init(started: Bool) { self.started = started }

    // → the sentences to say now.
    mutating func look(_ t: WristTold, now: Date = Date()) -> [String] {
        guard !done else { over = problem != nil || now.timeIntervalSince(ended ?? now) > 60; return [] }
        defer { if done { ended = now } }
        let working = t.status == "working"
        let texts = t.answer ?? ""
        if t.found != true || texts.isEmpty {
            // Nothing of it, and nothing on its way: said, never waited for on and on.
            if working || t.queued == true { quietSince = nil } else if quietSince == nil { quietSince = now }
            let asks = t.status == "blocked" && (t.found == true || t.queued == true)
            if asks { problem = t.found == true ? "The Chief of Staff needs an answer from you in its chat." : "The Chief of Staff needs an answer from you in its chat first. What you said goes to it after that." } else if let q = quietSince, now.timeIntervalSince(q) > (started ? 90 : 20) {
                problem = t.found == true ? "The Chief of Staff stopped before it answered. Its chat says why." : "Its answer couldn't be read here. It's in its chat."
            }
            if problem != nil { done = true }
            doing = working ? t.doing : nil
            return []
        }
        answer = texts
        doing = working ? t.doing : nil
        var out: [String] = []
        let say = t.say ?? []
        if !hushed, say.count > said {
            for s in say[said...] {
                if letters > 0, letters + s.count > Self.sayMost { hushed = true; out.append("There's more on your watch."); break }
                letters += s.count
                out.append(s)
            }
        }
        said = max(said, say.count)
        // (Done once it isn't working on two looks in a row: between two steps can look like the end.)
        idle = working ? 0 : idle + 1
        if idle >= 2 {
            done = true
            if t.left == true, !hushed { out.append(letters > 0 ? "There's more on your watch." : "The answer is on your watch.") }
            if t.status == "blocked" { problem = "The Chief of Staff needs an answer from you in its chat." }
        }
        return out
    }
}
