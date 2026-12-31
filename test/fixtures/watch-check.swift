// The Watch app's own code (mobile/ios/Wrist), and the iPhone's side of it, run on this Mac by
// ios-watch.mjs: what it's asked comes as JSON lines on stdin, and each is answered with a JSON line.
//   { do: 'hush', levels }          how many it heard before it took that as the end, or null
//   { do: 'follow', looks, started } the answer followed: what's said at each look, and how it ended
//   { do: 'pack', told }            one message to the watch: { bytes, needs, answer }
//   { do: 'desk', computers, last }  the iPhone's paired computers from here on
//   { do: 'ask', ask, sound }       one of the watch's asks, done as the iPhone does it (sound: a file)
import Foundation

@main
struct Check {
    static func main() async {
        var computers: [[String: Any]] = []
        var last: String?
        let desk = WristDesk(computers: { computers }, last: { last })
        while let line = readLine() {
            guard let m = (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? [String: Any] else { continue }
            var out: Any = [:]
            switch m["do"] as? String {
            case "hush":
                var h = Hush()
                out = ["at": (m["levels"] as! [Double]).firstIndex { h.heard(Float($0)) }.map { $0 + 1 } as Any? ?? NSNull(), "spoke": h.spoke]
            case "follow":
                var f = Following(started: m["started"] as? Bool ?? false)
                var now = Date()
                out = ["said": (m["looks"] as! [[String: Any]]).map { l -> [String] in now += l["after"] as? Double ?? 1; return f.look(told(l), now: now) }, "done": f.done, "over": f.over, "answer": f.answer, "problem": f.problem ?? NSNull(), "doing": f.doing ?? NSNull()] as [String: Any]
            case "pack":
                let d = Wrist.pack(told(m["told"] as! [String: Any]))
                let t = try! JSONDecoder().decode(WristTold.self, from: d)
                out = ["bytes": d.count, "needs": t.needs?.count ?? 0, "answer": t.answer?.count ?? 0]
            case "desk": computers = m["computers"] as! [[String: Any]]; last = m["last"] as? String
            case "ask":
                let ask = try! JSONDecoder().decode(WristAsk.self, from: JSONSerialization.data(withJSONObject: m["ask"]!))
                var t = WristTold()
                if let at = m["sound"] as? String {
                    // As the watch sends it: in pieces, each its own message.
                    let pieces = Wrist.pieces(FileManager.default.contents(atPath: at)!)
                    for (n, p) in pieces.enumerated() {
                        var a = ask; (a.part, a.parts) = (n, pieces.count)
                        let (b, s) = Wrist.unpack(Wrist.pack(a, p))!
                        t = await desk.told(b, s)
                    }
                } else { t = await desk.told(ask, Data()) }
                out = try! JSONSerialization.jsonObject(with: Wrist.pack(t))
            default: break
            }
            print(String(data: try! JSONSerialization.data(withJSONObject: out), encoding: .utf8)!)
            fflush(stdout)
        }
    }
    static func told(_ o: [String: Any]) -> WristTold { try! JSONDecoder().decode(WristTold.self, from: JSONSerialization.data(withJSONObject: o.filter { $0.key != "after" })) }
}
