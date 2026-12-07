import Foundation

// What you shared from another app, once the share extension has handed it over (Share/,
// Sharing/SharedItems.swift). Taken out of the App Group's container at once, into a folder of the
// app's own temporary files, so nothing stays where the extension can reach; held there for the
// phone page (relay/web/shell.js bridgeRelay.shared) until it's sent or let go, then deleted. Only
// the newest is held: sharing again lets go of the one before. One nobody sent or let go goes after
// a day. The page reads each file at bridge-app://app/_relay/shared/<id>/<n> (Tunnel asks serve),
// a part at a time: nothing reaches the relay or the computer from here.
final class SharedFiles {
    private(set) var current: SharedBatch?
    private static let keep: TimeInterval = 24 * 3600
    private static var root: URL { FileManager.default.temporaryDirectory.appendingPathComponent("shared", isDirectory: true) }
    private var dir: URL? { current.map { Self.root.appendingPathComponent($0.id, isDirectory: true) } }

    init() {
        // What's left from before (the app stopped while one was held): read back if it's recent,
        // anything else deleted.
        let fm = FileManager.default
        let held = (try? fm.contentsOfDirectory(at: Self.root, includingPropertiesForKeys: nil)) ?? []
        let batches = held.compactMap { d -> SharedBatch? in
            guard let b = Self.read(d), b.id == d.lastPathComponent, Date().timeIntervalSince1970 - b.at < Self.keep else { return nil }
            return b
        }.sorted { $0.at > $1.at }
        current = batches.first
        for d in held where d.lastPathComponent != current?.id { try? fm.removeItem(at: d) }
    }

    private static func read(_ dir: URL) -> SharedBatch? {
        guard let data = try? Data(contentsOf: dir.appendingPathComponent("batch.json")) else { return nil }
        return try? JSONDecoder().decode(SharedBatch.self, from: data)
    }

    // A batch out of the App Group's container: the one the extension opened the app with (id), or,
    // with none, the newest there (it couldn't open the app, and the app was opened afterwards).
    // Everything else there is deleted. True when there's a new one to give the page.
    @discardableResult
    func take(_ id: String?) -> Bool {
        guard let group = SharedItems.container() else { return false }
        let fm = FileManager.default
        let there = (try? fm.contentsOfDirectory(at: group, includingPropertiesForKeys: nil)) ?? []
        let now = Date().timeIntervalSince1970
        let found = there.compactMap { d -> (URL, SharedBatch)? in
            guard SharedItems.validID(d.lastPathComponent), let b = Self.read(d), b.id == d.lastPathComponent, now - b.at < Self.keep else { return nil }
            return (d, b)
        }
        let pick = id.flatMap { want in found.first { $0.1.id == want } } ?? (id == nil ? found.max { $0.1.at < $1.1.at } : nil)
        var took = false
        if let (from, batch) = pick {
            letGo()
            try? fm.createDirectory(at: Self.root, withIntermediateDirectories: true)
            let to = Self.root.appendingPathComponent(batch.id, isDirectory: true)
            if (try? fm.moveItem(at: from, to: to)) != nil || (try? fm.copyItem(at: from, to: to)) != nil {
                current = batch
                took = true
            }
        }
        // Nothing kept in the shared container once the app has it (nor anything older there).
        for d in there { try? fm.removeItem(at: d) }
        return took
    }

    // Sent, or let go (the page says which batch): deleted.
    func done(_ id: String) {
        guard current?.id == id else { return }
        letGo()
    }

    private func letGo() {
        if let dir { try? FileManager.default.removeItem(at: dir) }
        current = nil
    }

    // For the page: the batch, as JSON (bridgeNative.shared, bridgeShared()), or null.
    func json() -> String {
        guard let current, let data = try? JSONEncoder().encode(current) else { return "null" }
        return String(data: data, encoding: .utf8) ?? "null"
    }

    // A file of the batch held now, for the page: /_relay/shared/<id>/<n>, all of it or the part a
    // Range asks for (bytes=a-b). Anything else is a 404: another batch, one let go, a number it hasn't.
    func serve(_ path: String, range: String?) -> (status: Int, headers: [String: String], body: Data) {
        let parts = path.split(separator: "/").map(String.init) // _relay, shared, id, n
        let none = (404, ["Content-Type": "text/plain", "Cache-Control": "no-store"], Data())
        guard parts.count == 4, let current, let dir, parts[2] == current.id, let n = Int(parts[3]),
              let item = current.items.first(where: { $0.n == n && $0.kind == "file" }) else { return none }
        let file = dir.appendingPathComponent(String(n))
        guard let handle = try? FileHandle(forReadingFrom: file) else { return none }
        defer { try? handle.close() }
        let size = Int64((try? file.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0)
        var headers = ["Content-Type": item.type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Accept-Ranges": "bytes"]
        if let range, let (a, b) = Self.span(range, size) {
            try? handle.seek(toOffset: UInt64(a))
            let body = (try? handle.read(upToCount: Int(b - a + 1))) ?? Data()
            headers["Content-Range"] = "bytes \(a)-\(a + Int64(body.count) - 1)/\(size)"
            headers["Content-Length"] = String(body.count)
            return (206, headers, body)
        }
        let body = (try? Data(contentsOf: file, options: .mappedIfSafe)) ?? Data()
        headers["Content-Length"] = String(body.count)
        return (200, headers, body)
    }

    // bytes=a-b (or a-) within a file of size bytes.
    private static func span(_ range: String, _ size: Int64) -> (Int64, Int64)? {
        guard range.hasPrefix("bytes="), size > 0 else { return nil }
        let p = range.dropFirst(6).split(separator: "-", maxSplits: 1, omittingEmptySubsequences: false)
        guard p.count == 2, let a = Int64(p[0]), a >= 0, a < size else { return nil }
        let b = p[1].isEmpty ? size - 1 : min(Int64(p[1]) ?? (size - 1), size - 1)
        return b >= a ? (a, b) : nil
    }
}
