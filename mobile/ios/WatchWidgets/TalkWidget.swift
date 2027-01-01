import SwiftUI
import WidgetKit

// Talk, on the watch face and in the Smart Stack: a tap opens Bridge AI already listening. It says
// nothing about your agents: a watch face shows what it was last told, and that would be old news.
@main
struct TalkWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "talk", provider: Once()) { _ in Face() }
            .configurationDisplayName("Talk to Chief of Staff")
            .description("Opens Bridge AI, listening.")
            .supportedFamilies([.accessoryCircular, .accessoryCorner, .accessoryInline, .accessoryRectangular])
    }
}

struct Now: TimelineEntry { let date = Date() }
struct Once: TimelineProvider {
    func placeholder(in context: Context) -> Now { Now() }
    func getSnapshot(in context: Context, completion: @escaping (Now) -> Void) { completion(Now()) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Now>) -> Void) { completion(Timeline(entries: [Now()], policy: .never)) }
}

struct Face: View {
    @Environment(\.widgetFamily) private var family
    var body: some View {
        Group {
            switch family {
            case .accessoryInline: Label("Talk to Bridge AI", systemImage: "waveform")
            case .accessoryCorner: Image(systemName: "waveform").font(.title2).widgetLabel("Talk")
            case .accessoryRectangular:
                HStack(spacing: 8) {
                    Image(systemName: "waveform").font(.title2)
                    VStack(alignment: .leading) { Text("Bridge AI").font(.headline); Text("Talk to Chief of Staff").font(.caption2).foregroundStyle(.secondary) }
                    Spacer(minLength: 0)
                }
            default: ZStack { AccessoryWidgetBackground(); Image(systemName: "waveform").font(.title2) }
            }
        }
        .widgetAccentable()
        .containerBackground(.clear, for: .widget)
        .widgetURL(URL(string: "bridgeai-watch://talk"))
    }
}
