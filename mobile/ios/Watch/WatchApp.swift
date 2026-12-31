import SwiftUI

// Bridge AI on Apple Watch: raise your wrist, say it, and hear what your Chief of Staff answers; see
// what needs you, and who's working. Everything goes through your iPhone (Phone.swift), which is paired
// with your computer.
@main
struct WatchApp: App {
    @StateObject private var desk = Desk()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            Home().environmentObject(desk)
                .onOpenURL { if $0.host == "talk" { desk.talkNow() } } // (the watch face: WatchWidgets)
        }
        .onChange(of: phase) { _, now in desk.active(now == .active) }
    }
}

enum Look1 {
    static let accent = Color(red: 0.42, green: 0.64, blue: 1)
    static let fill = Color(red: 0.16, green: 0.42, blue: 0.92) // (under white words)
    static let card = Color.white.opacity(0.12)
}

// A button as wide as the cards beside it.
struct Wide: ButtonStyle {
    var fill = Look1.fill
    @Environment(\.isEnabled) private var on
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold)).foregroundStyle(.white).multilineTextAlignment(.center)
            .padding(.horizontal, 12).padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 46)
            .background(fill, in: RoundedRectangle(cornerRadius: 23))
            .opacity(configuration.isPressed ? 0.6 : on ? 1 : 0.5)
    }
}

struct Home: View {
    @EnvironmentObject private var desk: Desk

    var body: some View {
        NavigationStack(path: $desk.path) {
            List {
                Section {
                    Button { desk.talkNow() } label: {
                        VStack(spacing: 6) {
                            Image(systemName: "waveform").font(.system(size: 30, weight: .semibold)).accessibilityHidden(true)
                            Text("Talk").font(.headline)
                        }
                        .frame(maxWidth: .infinity, minHeight: 84)
                    }
                    .foregroundStyle(.white)
                    .listRowBackground(RoundedRectangle(cornerRadius: 22).fill(Look1.fill.gradient))
                    .doubleTaps()
                    .accessibilityLabel("Talk to Chief of Staff")
                }
                if let p = desk.problem { Problem(text: p) { desk.look() } } else if desk.needs == nil { Wait(text: "Connecting").listRowBackground(Color.clear) }
                if let needs = desk.needs, !needs.isEmpty {
                    Section("Needs You") {
                        ForEach(needs) { n in
                            NavigationLink(value: Desk.Place.need(n.id, n.qid)) { Row(name: n.name, line: n.text.isEmpty ? Self.kind(n) : n.text, where: [n.project, n.device]) }
                        }
                    }
                }
                if let working = desk.working, !working.isEmpty {
                    Section("Working") {
                        ForEach(working) { a in Row(name: a.name, line: nil, where: [a.project, a.device]) }
                    }
                }
                if desk.problem == nil, desk.needs?.isEmpty == true, desk.working?.isEmpty == true {
                    Text("Nothing needs you, and no agents are working.").font(.footnote).foregroundStyle(.secondary).listRowBackground(Color.clear)
                }
                Section {
                    if let all = desk.computers, all.count > 1 {
                        Picker("Computer", selection: Binding(get: { desk.computer?.relay ?? "" }, set: { desk.pick($0) })) { ForEach(all) { Text($0.name).tag($0.relay) } }
                    } else if let c = desk.computer {
                        // (One above the other where the two don't fit, as in larger text.)
                        ViewThatFits(in: .horizontal) {
                            HStack { Text("Computer"); Spacer(minLength: 12); Text(c.name) }
                            VStack(alignment: .leading) { Text("Computer").lineLimit(1).minimumScaleFactor(0.6); Text(c.name) }
                        }
                        .foregroundStyle(.secondary)
                    }
                    Toggle("Read Answers Aloud", isOn: $desk.aloud)
                }
            }
            .navigationTitle("Bridge AI")
            .refreshable { await desk.lookNow() }
            .navigationDestination(for: Desk.Place.self) { place in
                switch place {
                case .talk: Talking()
                case .need(let id, let qid): NeedPage(id: id, qid: qid)
                }
            }
        }
        .tint(Look1.accent)
    }

    static func kind(_ n: WristTold.Need) -> String {
        switch n.kind {
        case "review": return "Finished"
        case "failed": return "Stopped with a problem"
        case "limit": return "Reached its usage limit"
        default: return "Waiting for you"
        }
    }
}

struct Row: View {
    let name: String
    let line: String?
    let `where`: [String?]
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(name).font(.body.weight(.semibold)).lineLimit(2)
            if let line { Text(line).font(.footnote).foregroundStyle(.secondary).lineLimit(2) }
            let w = `where`.compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
            if !w.isEmpty { Text(w).font(.caption2).foregroundStyle(.tertiary).lineLimit(1) }
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .combine)
    }
}

struct Problem: View {
    let text: String
    let again: () -> Void
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(text).font(.footnote)
            Button("Try Again", action: again).buttonStyle(.bordered)
        }
        .padding(.vertical, 4)
    }
}

// One thing that needs you: all of what it asks, then its answers, so a Yes is only ever under all of it.
// It stays on the question it was opened at: another in its place is never swapped in under your finger.
struct NeedPage: View {
    @EnvironmentObject private var desk: Desk
    let id: String
    let qid: String?
    @State private var busy: String?
    @State private var over: String?

    var body: some View {
        ScrollView {
            if let over {
                VStack(spacing: 8) { Image(systemName: "checkmark.circle.fill").font(.title2).foregroundStyle(.green); Text(over).font(.headline).multilineTextAlignment(.center) }.padding(.top, 24)
            } else if let n = desk.needs?.first(where: { $0.id == id }), n.qid != qid {
                VStack(spacing: 10) {
                    Text("\(n.name) is asking something else now.").font(.headline).multilineTextAlignment(.center)
                    Button("See It") { desk.path = [.need(n.id, n.qid)] }.buttonStyle(Wide())
                }
                .padding(.top, 16)
            } else if let n = desk.needs?.first(where: { $0.id == id }) {
                VStack(alignment: .leading, spacing: 10) {
                    Row(name: n.name, line: nil, where: [n.project, n.device])
                    if !n.text.isEmpty { Text(n.text).font(.body) }
                    if let about = n.about, about != n.text {
                        Text(about).font(.system(.footnote, design: .monospaced)).frame(maxWidth: .infinity, alignment: .leading).padding(10).background(Look1.card, in: RoundedRectangle(cornerRadius: 12))
                    }
                    if let p = desk.answerProblem { Text(p).font(.footnote).foregroundStyle(.orange) }
                    ForEach(n.answers, id: \.n) { a in
                        Button { press(n, a) } label: { if busy == a.n { ProgressView() } else { Text(a.title) } }
                            .buttonStyle(Wide(fill: a.no ? Color.white.opacity(0.22) : Look1.fill)).disabled(busy != nil)
                    }
                    if n.answers.isEmpty || (n.kind == "permission" && n.answers.allSatisfy(\.no)) {
                        Text("Open Bridge AI on your iPhone to \(n.kind == "review" ? "read" : "answer") this.").font(.footnote).foregroundStyle(.secondary)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 4)
            } else {
                Text("That's been taken care of.").font(.headline).multilineTextAlignment(.center).padding(.top, 24)
            }
        }
        .navigationTitle("Needs You")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { desk.answerProblem = nil }
    }

    private func press(_ n: WristTold.Need, _ a: WristTold.Answer) {
        busy = a.n
        Task {
            if let said = await desk.answer(n, a) { WKInterfaceDevice.current().play(.success); over = "Answered: \(said)" } else { WKInterfaceDevice.current().play(.failure) }
            busy = nil
        }
    }
}
