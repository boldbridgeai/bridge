import Foundation

// Your computer's answers, cut down to what a watch shows (WatchDesk, on the iPhone).
enum Look {
    static let needsMost = 12
    static let workingMost = 20

    static func idOf(_ i: [String: Any]) -> String { "\(i["machine"] as? String ?? "")|\(i["id"] as? String ?? "")" }

    private static func text(_ v: Any?, _ most: Int) -> String? {
        guard let s = (v as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty else { return nil }
        return s.count > most ? String(s.prefix(most - 1)) + "…" : s
    }

    // Its answers: a permission's Yes only with all of what it asks (whole) to show above it, as in
    // Bridge AI's own inbox; without it, a plain No alone.
    static func answers(_ i: [String: Any]) -> [WristTold.Answer] {
        guard i["qid"] is String, i["online"] as? Bool != false else { return [] }
        let all = (i["answers"] as? [[String: Any]] ?? []).compactMap { a -> WristTold.Answer? in
            guard let n = a["n"] as? String ?? (a["n"] as? Int).map(String.init), let title = text(a["title"], 60) else { return nil }
            return .init(n: n, title: title, no: a["no"] as? Bool == true)
        }
        return i["type"] as? String == "permission" && !(i["whole"] is String) ? all.filter(\.no) : all
    }

    static func told(needs: [String: Any], map: [String: Any]) -> WristTold {
        var t = WristTold()
        t.needs = (needs["items"] as? [[String: Any]] ?? []).prefix(needsMost).map { i in
            let agent = i["agent"] as? [String: Any] ?? [:]
            let whole = i["whole"] as? String
            return .init(id: idOf(i), qid: i["qid"] as? String, name: text(agent["title"], 60) ?? "An agent", project: text(agent["project"], 40),
                         device: i["machine"] is String ? text(i["device"], 40) : nil, kind: i["type"] as? String ?? "question",
                         text: text(i["text"], 300) ?? "", about: whole ?? text(i["about"], 600), answers: answers(i))
        }
        t.working = (map["devices"] as? [[String: Any]] ?? []).flatMap { d -> [WristTold.Agent] in
            guard d["online"] as? Bool != false else { return [] }
            let name = d["here"] as? Bool == true ? nil : text(d["name"], 40)
            return (d["agents"] as? [[String: Any]] ?? []).filter { $0["status"] as? String == "working" }.map { a in
                .init(id: "\(d["id"] as? String ?? "")|\(a["paneId"] as? String ?? "")", name: text(a["name"], 60) ?? text(a["title"], 60) ?? "An agent", project: text(a["project"], 40), device: name)
            }
        }.prefix(workingMost).map { $0 }
        return t
    }

    static func how(_ r: [String: Any]) -> WristTold {
        var t = WristTold()
        let chief = r["chief"] as? [String: Any]
        t.status = chief?["status"] as? String
        t.queued = (chief?["queued"] as? Int ?? 0) > 0
        if let a = r["answer"] as? [String: Any] {
            t.found = a["found"] as? Bool
            t.answer = text((a["texts"] as? [String] ?? []).joined(separator: "\n\n"), 6000)
            t.say = a["say"] as? [String]
            t.left = a["left"] as? Bool
            if let d = a["doing"] as? [String: Any] { t.doing = doing(d) }
        }
        t.sends = (r["sends"] as? [[String: Any]] ?? []).filter { $0["missed"] as? Bool != true }.compactMap { s in
            guard let id = s["id"] as? String else { return nil }
            return .init(id: id, to: text(s["to"], 60) ?? "an agent", brief: text(s["brief"], 200) ?? "", waits: s["waits"] as? Bool == true)
        }
        return t
    }

    private static func doing(_ d: [String: Any]) -> String {
        let name = text(d["name"], 40)
        switch d["kind"] as? String {
        case "look": return "Looking at your agents"
        case "read": return "Reading \(name ?? "an agent")"
        case "send": return "Writing to \(name ?? "an agent")"
        case "start": return "Starting an agent"
        case "delegate": return "Handing it to a helper"
        case "wait": return "Waiting for \(name ?? "an agent")"
        case "tasks": return "Updating its tasks"
        default: return "Working on it"
        }
    }
}
