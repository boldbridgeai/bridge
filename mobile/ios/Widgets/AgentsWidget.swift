import ActivityKit
import SwiftUI
import WidgetKit

// Draws the lock screen card and the Dynamic Island for AgentsActivity.
@main
struct Widgets: WidgetBundle {
    var body: some Widget { AgentsWidget() }
}

struct AgentsWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: AgentsActivity.self) { context in
            LockCard(computer: context.attributes.computer, state: context.state)
                .activityBackgroundTint(Palette.back)
                .activitySystemActionForegroundColor(.white)
                .widgetURL(context.state.link)
        } dynamicIsland: { context in
            let s = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label { Text(s.heading).lineLimit(1) } icon: { Mark() }
                        .font(.caption.weight(.semibold))
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(context.attributes.computer).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
                DynamicIslandExpandedRegion(.bottom) { CardBody(state: s) }
            } compactLeading: {
                Mark()
            } compactTrailing: {
                Glance(state: s)
            } minimal: {
                Glance(state: s)
            }
            .widgetURL(s.link)
            .keylineTint(s.blocked > 0 ? Palette.need : .white.opacity(0.5))
        }
    }
}

enum Palette {
    static let back = Color(red: 11 / 255, green: 13 / 255, blue: 17 / 255).opacity(0.85)
    static let need = Color(red: 0.42, green: 0.64, blue: 1)
    static let done = Color(red: 0.3, green: 0.82, blue: 0.5)
}

struct Mark: View {
    var body: some View {
        if let image = UIImage(named: "apple-touch-icon.png") {
            Image(uiImage: image).resizable().frame(width: 18, height: 18).clipShape(RoundedRectangle(cornerRadius: 5))
        } else {
            Image(systemName: "sparkles")
        }
    }
}

// The Dynamic Island when it's small, as the menu bar's icon says it: a number only when something needs
// you, a small dot while agents work.
struct Glance: View {
    let state: AgentsActivity.ContentState
    var body: some View {
        if state.ended {
            Image(systemName: "checkmark").foregroundStyle(Palette.done).font(.caption.weight(.semibold)).accessibilityLabel(state.heading)
        } else if state.blocked > 0 {
            Text("\(state.blocked)").foregroundStyle(Palette.need).font(.caption.weight(.bold)).monospacedDigit().accessibilityLabel("\(state.blocked) need you")
        } else {
            Circle().fill(.white.opacity(0.75)).frame(width: 7, height: 7).accessibilityLabel("\(state.working) working")
        }
    }
}

struct LockCard: View {
    let computer: String
    let state: AgentsActivity.ContentState

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            HStack(spacing: 8) {
                Mark()
                Text(state.heading).font(.subheadline.weight(.semibold))
                if state.count > 0 { Text("\(state.count)").font(.subheadline).foregroundStyle(.secondary).monospacedDigit() }
                Spacer(minLength: 8)
                Text(computer).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
            }
            CardBody(state: state)
        }
        .foregroundStyle(.white)
        .padding(14)
    }
}

// What needs you, with its question and where to answer it; what's at work under it.
struct CardBody: View {
    let state: AgentsActivity.ContentState

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            if let a = state.need, !state.ended {
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 7) {
                        Circle().fill(Palette.need).frame(width: 7, height: 7)
                        Text(a.name).font(.subheadline.weight(.semibold)).lineLimit(1)
                    }
                    if let asks = a.asks, !asks.isEmpty { Text(asks).font(.footnote).foregroundStyle(.white.opacity(0.85)).lineLimit(2) }
                }
                // Both open the app: a question is answered where the whole of it can be read.
                HStack(spacing: 8) {
                    Link(destination: a.link) { Pill(text: "Answer", main: true) }
                    Link(destination: URL(string: "bridgeai://talk")!) { Pill(text: "Talk", main: false) }
                }
            } else {
                ForEach(state.agents.prefix(3), id: \.id) { a in
                    HStack(spacing: 8) {
                        Text(a.name).font(.footnote).lineLimit(1)
                        Spacer(minLength: 8)
                        if a.status == "done" {
                            Text("Finished \(a.since, style: .time)").font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                        } else {
                            Text(a.since, style: .timer).font(.footnote).foregroundStyle(.secondary).monospacedDigit().multilineTextAlignment(.trailing).frame(maxWidth: 64, alignment: .trailing)
                        }
                    }
                }
            }
        }
    }
}

struct Pill: View {
    let text: String
    let main: Bool
    var body: some View {
        Text(text).font(.subheadline.weight(.semibold)).frame(maxWidth: .infinity, minHeight: 34)
            .foregroundStyle(main ? Color.black : Color.white)
            .background(main ? Color.white : Color.white.opacity(0.16), in: RoundedRectangle(cornerRadius: 10))
    }
}
