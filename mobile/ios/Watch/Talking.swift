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

    private var listening: some View {
        Button { desk.finished() } label: {
            VStack(spacing: 10) {
                ZStack {
                    Circle().fill(Look1.accent.opacity(0.25)).scaleEffect(1 + desk.level * 0.45).animation(.easeOut(duration: 0.12), value: desk.level)
                    Circle().fill(Look1.accent.gradient)
                    Image(systemName: "waveform").font(.system(size: 34, weight: .semibold)).symbolEffect(.variableColor.iterative)
                }
                .frame(width: 88, height: 88)
                .padding(12)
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
                        HStack {
                            Button("Stop") { Task { await desk.act(s, "stop") } }.tint(.red)
                            Button("Send Now") { Task { await desk.act(s, "now") } }.tint(Look1.accent)
                        }
                        .font(.footnote)
                        .buttonStyle(.bordered)
                    }
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Look1.card, in: RoundedRectangle(cornerRadius: 14))
                }
                if let note = desk.note { Text(note).font(.footnote).foregroundStyle(.secondary) }
                if desk.speaking { Button { desk.hush() } label: { Label("Stop Reading", systemImage: "speaker.slash.fill").frame(maxWidth: .infinity) }.buttonStyle(.bordered) }
                if done { Button { desk.listen() } label: { Label("Talk", systemImage: "waveform").frame(maxWidth: .infinity) }.buttonStyle(.borderedProminent).doubleTaps() }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 4)
        }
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
