import SwiftUI

// Talk to Chief of Staff, on the wrist: it listens, shows your words, then its answer as it's written.
struct Talking: View {
    @EnvironmentObject private var desk: Desk

    var body: some View {
        Group {
            switch desk.stage {
            case .listening: listening
            default: conversation
            }
        }
        .navigationTitle("Chief of Staff")
        .navigationBarTitleDisplayMode(.inline)
        .onDisappear { desk.leave() }
    }

    private static let dot: CGFloat = WKInterfaceDevice.current().screenBounds.height > 220 ? 76 : 58
    private var listening: some View {
        Button { desk.finished() } label: {
            VStack(spacing: 4) {
                // (Its ring at its widest stays within its own space, clear of the title.)
                ZStack {
                    Circle().fill(Look1.accent.opacity(0.25)).frame(width: Self.dot, height: Self.dot).scaleEffect(1 + min(1, desk.level) * 0.35).animation(.easeOut(duration: 0.12), value: desk.level)
                    Circle().fill(Look1.fill.gradient).frame(width: Self.dot, height: Self.dot)
                    Image(systemName: "waveform").font(.system(size: Self.dot * 0.4, weight: .semibold)).symbolEffect(.variableColor.iterative)
                }
                .frame(width: Self.dot * 1.35, height: Self.dot * 1.35)
                Text("Listening").font(.headline)
                Text("Tap when you're done").font(.footnote).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .doubleTaps()
        .accessibilityLabel("Listening. Double tap when you're done.")
    }

    private var conversation: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                if !desk.said.isEmpty { Text(desk.said).font(.footnote).foregroundStyle(.secondary) }
                switch desk.stage {
                case .hearing: Wait(text: "Hearing you")
                case .asking: Wait(text: "Asking")
                case .answering where desk.answer.isEmpty: Wait(text: desk.doing ?? "Thinking")
                case .failed(let why): Text(why).font(.body)
                default: EmptyView()
                }
                if !desk.answer.isEmpty {
                    Text(Self.plain(desk.answer)).font(.body)
                    if desk.stage == .answering { Wait(text: desk.doing ?? "Still going") }
                }
                ForEach(desk.sends) { s in
                    VStack(alignment: .leading, spacing: 8) {
                        Text(s.waits ? "Send to \(s.to)?" : "Sending to \(s.to)").font(.footnote.weight(.semibold))
                        Text(s.brief).font(.footnote).foregroundStyle(.secondary)
                        // (One under the other where the two don't fit, as in larger text.)
                        ViewThatFits(in: .horizontal) {
                            HStack { choices(s) }
                            VStack(spacing: 6) { choices(s) }
                        }
                        .font(.footnote)
                        .buttonStyle(.bordered)
                        if let p = desk.pressing[s.id] { Wait(text: p == "stop" ? "Stopping" : "Sending") }
                    }
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Look1.card, in: RoundedRectangle(cornerRadius: 14))
                }
                if let note = desk.note { Text(note).font(.footnote).foregroundStyle(.secondary) }
                if desk.speaking { Button { desk.hush() } label: { Label("Stop Reading", systemImage: "speaker.slash.fill") }.buttonStyle(Wide(fill: Color.white.opacity(0.22))) }
                if done { Button { desk.listen() } label: { Label("Talk", systemImage: "waveform") }.buttonStyle(Wide()).doubleTaps() }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 4)
        }
    }
    @ViewBuilder private func choices(_ s: WristTold.Send) -> some View {
        Button { Task { await desk.act(s, "stop") } } label: { Text("Stop").lineLimit(1).fixedSize().frame(maxWidth: .infinity) }.tint(.red)
        Button { Task { await desk.act(s, "now") } } label: { Text("Send Now").lineLimit(1).fixedSize().frame(maxWidth: .infinity) }.tint(Look1.accent)
    }
    // Its bold and code as they read, and no link to tap: an agent may have written it.
    private static func plain(_ s: String) -> AttributedString {
        guard var a = try? AttributedString(markdown: s, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)) else { return AttributedString(s) }
        for r in a.runs.filter({ $0.link != nil }).map(\.range) { a[r].link = nil }
        return a
    }
    private var done: Bool { if case .failed = desk.stage { return true }; return desk.stage == .answered }
}

struct Wait: View {
    let text: String
    var body: some View { HStack(spacing: 8) { ProgressView().frame(width: 18, height: 18); Text(text).font(.footnote).foregroundStyle(.secondary) } }
}

extension View {
    // Two taps of your finger and thumb press it (watchOS 11 or later, on watches that have the gesture).
    @ViewBuilder func doubleTaps() -> some View {
        if #available(watchOS 11.0, *) { handGestureShortcut(.primaryAction) } else { self }
    }
}
