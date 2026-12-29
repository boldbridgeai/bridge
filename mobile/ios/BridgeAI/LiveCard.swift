import ActivityKit
import Foundation

// Starts, updates and ends the lock screen card from what the page says ({ type: 'activity' }).
// The app can only update it while it runs, and iOS stops it within seconds of being left, so the card
// goes when the app does (end) rather than stay with what was true then. Bridge AI's page doesn't start
// one on an iPhone now (one from before may, on a computer not updated yet); keeping it current with the
// app closed is mobile/LOCK-SCREEN-CARD.md. All of it on the main thread, where the page's messages and
// the scene's changes come.
@MainActor
enum LiveCard {
    static func show(_ m: [String: Any]) {
        guard ActivityAuthorizationInfo().areActivitiesEnabled, let state = parse(m) else { return }
        let computer = m["computer"] as? String ?? "Your computer"
        let current = Activity<AgentsActivity>.activities.first { $0.activityState == .active }
        let content = ActivityContent(state: state, staleDate: Date().addingTimeInterval(stale))

        if let current, current.attributes.computer == computer, !current.content.state.ended {
            let before = current.content.state
            Task {
                if state.ended {
                    // Stays on the lock screen a while, then goes.
                    await current.end(content, dismissalPolicy: .after(Date().addingTimeInterval(15 * 60)))
                } else if state.blocked > before.blocked, let a = state.agents.first(where: { $0.status == "blocked" }) {
                    // Something new needs you: light up the screen.
                    await current.update(content, alertConfiguration: AlertConfiguration(title: "\(a.name) needs you", body: "\(computer)", sound: .default))
                } else {
                    await current.update(content)
                }
            }
            return
        }
        // A new run (or another computer): the old card goes, a new one starts.
        for a in Activity<AgentsActivity>.activities { Task { await a.end(nil, dismissalPolicy: .immediate) } }
        if state.ended { return }
        _ = try? Activity.request(attributes: AgentsActivity(computer: computer), content: content, pushType: nil)
    }

    // The app was left, or it opens with one still up from before: every card goes, at once.
    static func end() async {
        for a in Activity<AgentsActivity>.activities { await a.end(nil, dismissalPolicy: .immediate) }
    }

    // While the app runs, the card is current; this is a backstop if it stops without saying.
    private static let stale: TimeInterval = 120

    private static func parse(_ m: [String: Any]) -> AgentsActivity.ContentState? {
        guard let list = m["agents"] as? [[String: Any]] else { return nil }
        let agents = list.compactMap { a -> AgentsActivity.Agent? in
            guard let id = a["id"] as? String, let status = a["status"] as? String else { return nil }
            let since = (a["since"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) } ?? Date()
            return AgentsActivity.Agent(id: id, name: a["name"] as? String ?? "Agent", status: status, since: since, asks: a["asks"] as? String)
        }
        let n = { (k: String) in m[k] as? Int ?? 0 }
        return AgentsActivity.ContentState(working: n("working"), blocked: n("blocked"), finished: n("finished"), agents: agents, ended: m["ended"] as? Bool ?? false)
    }
}
