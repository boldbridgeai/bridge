// The iPhone app's own code for notifications (mobile/ios/Push), run on this Mac by ios-push.mjs: what
// it's asked comes as JSON lines on stdin, and each is answered with a JSON line.
//   { do: 'open', priv, auth, sealed }            { text } (opened) or { no: true }
//   { do: 'note', text }                          what a notification takes from it, or { no: true }
//   { do: 'ask', relay, pairing, path, json }     over the encrypted link: { status, body } or { error }
import CryptoKit
import Foundation

@main
struct Check {
    static func main() async {
        while let line = readLine() {
            guard let m = (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? [String: Any] else { continue }
            let out = await answer(m)
            print(String(data: try! JSONSerialization.data(withJSONObject: out), encoding: .utf8)!)
            fflush(stdout)
        }
    }

    static func answer(_ m: [String: Any]) async -> [String: Any] {
        switch m["do"] as? String {
        case "open":
            guard let d = Data(base64url: m["priv"] as! String), let key = try? P256.KeyAgreement.PrivateKey(rawRepresentation: d),
                  let sealed = Data(base64url: m["sealed"] as! String), let plain = PushOpen.open(sealed, key: key, secret: Data(base64url: m["auth"] as! String) ?? Data()) else { return ["no": true] }
            return ["text": String(data: plain, encoding: .utf8) ?? ""]
        case "note":
            guard let n = PushNote(Data((m["text"] as! String).utf8)) else { return ["no": true] }
            return ["title": n.title, "body": n.body.count, "url": n.url, "tag": n.tag ?? NSNull(), "silent": n.silent, "buttons": n.buttons.map { ["id": $0.id, "title": $0.title, "safe": $0.safe] as [String: Any] }]
        case "ask":
            do {
                let r = try await ComputerLink.request(relay: m["relay"] as! String, pairing: m["pairing"] as! [String: Any], method: m["m"] as? String ?? "POST", path: m["path"] as! String, json: m["json"], within: m["within"] as? Double ?? 10)
                return ["status": r.status, "body": String(data: r.body, encoding: .utf8) ?? ""]
            } catch { return ["error": "\(error)"] }
        default: return ["no": true]
        }
    }
}
