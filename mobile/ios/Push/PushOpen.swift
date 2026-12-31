import CryptoKit
import Foundation

// Opens a notification your computer sealed for this phone (Web Push's encryption, RFC 8291 and 8188:
// server/webpush.js seals it). Apple and Bridge AI's notification service (push/) pass on these bytes and
// can't read them. Used by the extension that shows it (Notify/).
enum PushOpen {
    static func open(_ sealed: Data, key: P256.KeyAgreement.PrivateKey, secret: Data) -> Data? {
        // [salt 16][record size 4][key length 1][the computer's key for this message 65][one record]
        let b = Data(sealed)
        guard secret.count == 16, b.count > 86 + 17, b[20] == 65 else { return nil }
        let salt = b.subdata(in: 0..<16)
        let size = b.subdata(in: 16..<20).reduce(0) { $0 << 8 | Int($1) }
        let theirs = b.subdata(in: 21..<86)
        let record = b.subdata(in: 86..<b.count)
        guard record.count <= size, // (one record: these are never longer)
              let from = try? P256.KeyAgreement.PublicKey(x963Representation: theirs),
              let shared = try? key.sharedSecretFromKeyAgreement(with: from) else { return nil }
        let mine = key.publicKey.x963Representation
        let ikm = shared.hkdfDerivedSymmetricKey(using: SHA256.self, salt: secret, sharedInfo: Data("WebPush: info\0".utf8) + mine + theirs, outputByteCount: 32)
        let cek = HKDF<SHA256>.deriveKey(inputKeyMaterial: ikm, salt: salt, info: Data("Content-Encoding: aes128gcm\0".utf8), outputByteCount: 16)
        let nonce = HKDF<SHA256>.deriveKey(inputKeyMaterial: ikm, salt: salt, info: Data("Content-Encoding: nonce\0".utf8), outputByteCount: 12).withUnsafeBytes { Data($0) }
        guard let iv = try? AES.GCM.Nonce(data: nonce),
              let box = try? AES.GCM.SealedBox(nonce: iv, ciphertext: record.dropLast(16), tag: record.suffix(16)),
              let plain = try? AES.GCM.open(box, using: cek),
              // What follows the words is a 2 (the last record) and nothing but zeros.
              let end = plain.lastIndex(where: { $0 != 0 }), plain[end] == 2 else { return nil }
        return plain.prefix(upTo: end)
    }
}

// Base64url, as everything between the phone and the computer is written.
extension Data {
    init?(base64url s: String) {
        let t = s.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        self.init(base64Encoded: t + String(repeating: "=", count: (4 - t.count % 4) % 4))
    }

    var base64url: String {
        base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
}
