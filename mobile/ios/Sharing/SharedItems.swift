import Foundation

// What you share to Bridge AI from another app, as the share extension (Share/) and the app
// (BridgeAI/SharedFiles.swift) both see it. The extension copies what you shared into a folder of
// its own in the App Group's container (the one place both can reach), with batch.json beside it,
// and opens the app; the app moves it out at once into its own temporary files, so nothing is kept
// in the shared container once the app has it, and deletes it once it's sent or let go.
enum SharedItems {
    // The App Group the extension and the app share (both targets' entitlements: project.yml).
    static let group = "group.dev.bridge-ai.phone"
    // The most one file can be (the computer takes no more from a phone: server/transfers.js), and
    // the most things at once, and words.
    static let each: Int64 = 2 * 1024 * 1024 * 1024
    static let most = 50
    static let words = 100_000
    // The app's own address for a batch: bridgeai://shared?id=<id>.
    static let scheme = "bridgeai"

    // The folder for what's shared, in the App Group's container (nil without the App Group: a
    // build that isn't signed with it).
    static func container() -> URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?.appendingPathComponent("Shared", isDirectory: true)
    }

    // A batch's id: what the extension made (a UUID), and nothing else, so it never names another folder.
    static func validID(_ id: String) -> Bool {
        (8...64).contains(id.count) && id.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-") }
    }

    // A file's name as it's kept here: one part of a path, nothing hidden. (The computer makes it
    // safe again for itself: server/transfers.js phoneName.)
    static func cleanName(_ name: String) -> String {
        let bad = CharacterSet(charactersIn: "/\\:*?\"<>|").union(.controlCharacters).union(CharacterSet(charactersIn: "\u{200E}\u{200F}\u{202A}\u{202B}\u{202C}\u{202D}\u{202E}\u{2066}\u{2067}\u{2068}\u{2069}"))
        var s = name.components(separatedBy: bad).joined(separator: "-").trimmingCharacters(in: .whitespacesAndNewlines)
        while s.hasPrefix(".") { s.removeFirst() }
        if s.count > 200 { s = String(s.prefix(200)) }
        return s.isEmpty ? "file" : s
    }
}

// batch.json: what was shared, in order. Each file is <n> in the batch's folder; words and links
// are kept here (text). left: what wasn't taken (too big, too many), to say so.
struct SharedBatch: Codable {
    struct Item: Codable {
        var n: Int
        var kind: String // file, text or link
        var name: String
        var type: String
        var size: Int64
        var text: String?
    }
    struct Left: Codable {
        var name: String
        var size: Int64
        var why: String // big or many
    }
    var id: String
    var at: Double
    var items: [Item]
    var left: [Left]
}
