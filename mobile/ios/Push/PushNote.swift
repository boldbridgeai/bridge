import Foundation

// A notification as your computer wrote it (push/README.md): opened, then only as much of it as a
// notification needs, whatever it says.
struct PushNote {
    struct Button { let id: String; let title: String; let token: String; let safe: Bool }

    let title: String
    let body: String
    let url: String
    let tag: String?
    let silent: Bool
    let buttons: [Button]

    init?(_ data: Data) {
        guard let m = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], let title = m["title"] as? String, !title.isEmpty else { return nil }
        self.title = String(title.prefix(200))
        body = String((m["body"] as? String ?? "").prefix(3000))
        // Only a place in Bridge AI: its own page's address, never another site's.
        let u = m["url"] as? String ?? "/"
        url = Self.isPlace(u) ? u : "/"
        tag = (m["tag"] as? String).flatMap { $0.isEmpty ? nil : String($0.prefix(200)) }
        silent = m["silent"] as? Bool ?? false
        buttons = (m["actions"] as? [[String: Any]] ?? []).prefix(4).compactMap { a in
            guard let id = a["action"] as? String, let title = a["title"] as? String, !title.isEmpty, let token = a["token"] as? String, token.count <= 1000 else { return nil }
            return Button(id: String(id.prefix(20)), title: String(title.prefix(60)), token: token, safe: a["safe"] as? Bool ?? false)
        }
    }

    static func isPlace(_ url: String) -> Bool { url.count <= 2000 && url.range(of: #"\A/(\?[^#\s]*)?\z"#, options: .regularExpression) != nil }
}
