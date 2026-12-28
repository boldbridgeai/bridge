import ActivityKit
import Foundation

// The lock screen card (a Live Activity): what needs you on one computer, then what's at work there. The
// order and the words are the one card's (src/card on the computer and in the app). Widgets draws it.
// Nothing starts it today: see mobile/LOCK-SCREEN-CARD.md.
struct AgentsActivity: ActivityAttributes {
    struct Agent: Codable, Hashable {
        var id: String
        var name: String
        var status: String // working, blocked (needs you) or done
        var since: Date // when it started that
        var asks: String? // what it's asking, when it needs you
    }

    struct ContentState: Codable, Hashable {
        var working: Int
        var blocked: Int
        var finished: Int
        var agents: [Agent]
        var ended: Bool
    }

    var computer: String
}

extension AgentsActivity.ContentState {
    // The one that's shown with its question: the first that needs you.
    var need: AgentsActivity.Agent? { agents.first { $0.status == "blocked" } }

    // "Needs You 2", else "Working 3", else how it ended.
    var heading: String {
        if ended { return finished == 1 ? "Finished" : "\(finished) finished" }
        return blocked > 0 ? "Needs You" : "Working"
    }
    var count: Int { ended ? 0 : blocked > 0 ? blocked : working }

    // Where tapping the card goes: the agent that needs you, if one does.
    var link: URL {
        guard let a = need ?? (agents.count == 1 ? agents.first : nil) else { return URL(string: "bridgeai://open")! }
        return a.link
    }
}

extension AgentsActivity.Agent {
    // The agent in the app, at its question if it asks one.
    var link: URL {
        id.addingPercentEncoding(withAllowedCharacters: .alphanumerics).flatMap { URL(string: "bridgeai://agent?id=\($0)") } ?? URL(string: "bridgeai://open")!
    }
}
