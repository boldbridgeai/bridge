import CryptoKit
import Foundation
import Security

// This phone's keys for notifications, one for each computer that sends them, and the address it has
// at Bridge AI's notification service. In the Keychain, in the App Group the app shares with the
// extension that opens them (Notify/), readable once the phone has been unlocked, never in a backup.
// Nothing here can pair with a computer, or ask one anything: those keys are the app's alone
// (BridgeAI/Keychain.swift), and the extension can't reach them.
struct PushKey: Codable, Equatable {
    var relay: String // the computer, by its relay
    var name: String? // as the phone calls it
    var server: String // the computer's own public key for these, which the address is for
    var host: String // the computer's own key on the encrypted link: the same one after it moves relay
    var key: Data // this phone's private key for it
    var secret: Data
    var token: String? // Apple's token the address was made with
    var endpoint: String?
    var max: Int?

    static func new(relay: String, name: String?, server: String, host: String) -> PushKey {
        PushKey(relay: relay, name: name, server: server, host: host, key: P256.KeyAgreement.PrivateKey().rawRepresentation,
                secret: SymmetricKey(size: .bits128).withUnsafeBytes { Data($0) })
    }

    var priv: P256.KeyAgreement.PrivateKey? { try? P256.KeyAgreement.PrivateKey(rawRepresentation: key) }
}

enum PushKeys {
    static let group = "group.dev.bridge-ai.phone"
    private static var base: [String: Any] { [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "dev.bridge-ai.phone.push",
        kSecAttrAccount as String: "keys",
        kSecAttrAccessGroup as String: group,
        kSecUseDataProtectionKeychain as String: true,
    ] }

    static func all() -> [PushKey] {
        var query = base
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &out)
        if status == errSecMissingEntitlement { return Unsigned.read() }
        guard status == errSecSuccess, let data = out as? Data else { return [] }
        return (try? JSONDecoder().decode([PushKey].self, from: data)) ?? []
    }

    // Whether they can't be read yet: the phone hasn't been unlocked since it started.
    static var locked: Bool { SecItemCopyMatching(base as CFDictionary, nil) == errSecInteractionNotAllowed }

    @discardableResult
    static func save(_ list: [PushKey]) -> Bool {
        guard !list.isEmpty, let data = try? JSONEncoder().encode(list) else {
            let status = SecItemDelete(base as CFDictionary)
            if status == errSecMissingEntitlement { Unsigned.write([]) }
            return true
        }
        let set = [kSecValueData as String: data, kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly] as [String: Any]
        var status = SecItemUpdate(base as CFDictionary, set as CFDictionary)
        if status == errSecItemNotFound { status = SecItemAdd(base.merging(set) { $1 } as CFDictionary, nil) }
        if status == errSecMissingEntitlement { Unsigned.write(list); return true }
        return status == errSecSuccess
    }

    // One sealed notification, and whose it is: nothing outside it says, so each computer's key is tried.
    static func open(_ sealed: Data, with keys: [PushKey] = all()) -> (note: PushNote, from: PushKey)? {
        for k in keys {
            if let priv = k.priv, let plain = PushOpen.open(sealed, key: priv, secret: k.secret), let note = PushNote(plain) { return (note, k) }
        }
        return nil
    }

    // A Simulator build with no signing has no Keychain, so a debug one keeps them in the App Group's
    // folder there, as the app does its pairings (BridgeAI/Keychain.swift). Never on a phone.
    private enum Unsigned {
        #if DEBUG && targetEnvironment(simulator)
        private static var file: URL? { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?.appendingPathComponent("unsigned-push.json") }
        static func read() -> [PushKey] { file.flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONDecoder().decode([PushKey].self, from: $0) } ?? [] }
        static func write(_ list: [PushKey]) { if let file { try? JSONEncoder().encode(list).write(to: file) } }
        #else
        static func read() -> [PushKey] { [] }
        static func write(_: [PushKey]) {}
        #endif
    }
}
