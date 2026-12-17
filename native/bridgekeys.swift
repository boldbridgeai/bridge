// bridgekeys: the dictation key held down in any app, for Bridge AI's "talk to your agents". It
// registers the key with Carbon's RegisterEventHotKey, which hears it pressed and let go while
// another app is in front and needs no permission: macOS asks nothing (an event tap or a global key
// monitor would need Input Monitoring or Accessibility). The key goes to Bridge AI only, not also to
// the app in front.
//
//   bridgekeys hotkey <keycode> <modifiers>   the key (a virtual key code; 49 is Space) and Carbon's
//                                             modifier bits (cmd 256, shift 512, option 2048,
//                                             control 4096). Prints one line when it's set:
//     {"ready":true}                          or {"error":"taken","by":"macOS"} (one of macOS's own
//                                             shortcuts, turned on in System Settings › Keyboard), or
//     {"error":"failed","status":n}           and then, each time the key goes down and up:
//     {"down":<ms since 1970>,"app":"Safari","bundle":"com.apple.Safari","path":"/Applications/Safari.app","pid":123,"secure":false}
//     {"up":<ms>}
//   bridgekeys modifier fn|ralt               one key on its own held to talk instead: Fn (🌐) or the
//                                             right ⌥. A listen-only event tap, which macOS allows with
//                                             Input Monitoring (or Accessibility, which covers
//                                             listening too); it never asks, it only looks
//                                             (CGPreflightListenEventAccess), so it's never what makes
//                                             macOS ask. One line when it's set: {"ready":true} or
//                                             {"error":"input-monitoring"}, then {"down":…} and {"up":…}
//                                             as for hotkey, and {"cancel":<ms>} when another key is
//                                             pressed while it's held (Fn+F5, ⌥ typing a character):
//                                             not dictation after all. The key still does what it does
//                                             in the app in front (a listen-only tap can't keep it), so
//                                             for Fn, "Press 🌐 key to" is best set to Do Nothing.
//   bridgekeys own-access                     {"screen":…,"accessibility":…,"post":…,"listen":…}: what
//                                             macOS lets the app that started it do, only looked at
//                                             (never asked), once "go" comes on its stdin
//   bridgekeys listen-access                  whether macOS lets this app listen to keys (Input
//                                             Monitoring or Accessibility), without asking:
//     {"allowed":true}
//   bridgekeys listen-ask                     the same, asking macOS the first time ("Bridge AI would
//                                             like to receive keystrokes from any application")
//   bridgekeys selection [--pid <pid>]        the text selected in the app in front (edit by voice),
//                                             asked of the app through Accessibility; ⌘C only for an
//                                             app that can't say (then the clipboard is put back). One
//                                             line, then exits: {"text":"…","via":"ax"|"copy"} ("" when
//                                             nothing's selected), or {"error":"secure"},
//                                             {"error":"accessibility"}, {"error":"moved"}. With --test,
//                                             --text <t> is the answer and --as as for paste
//   bridgekeys context [--pid <pid>] [--no-copy]  what's in front, for Ask From Any App: the app, its
//                                             focused window's title, the file it has open, a
//                                             browser's page, the selected text (as selection reads
//                                             it; with --no-copy, never ⌘C: "via":"none" when the
//                                             app can't say) and the window's number, for a picture of it. One
//                                             line, then exits:
//     {"app":"Safari","bundle":"com.apple.Safari","pid":123,"window":456,"title":"…","document":null,"url":"https://…","text":"…","via":"ax","secure":false}
//                                             or, with no Accessibility yet, the app and the window's
//                                             number with {"error":"accessibility"}; Messages and
//                                             password managers: the app with {"never":true}, nothing
//                                             more; {"error":"moved"} when --pid isn't in front now.
//                                             With --test, --title, --text, --url and --document are
//                                             the answer, and --as untrusted, secure or moved acts so
//   bridgekeys front                          the app in front (its name, bundle ID and where it is,
//                                             for its icon in the list of dictations) and whether
//                                             Secure Input is on (a password field has the keyboard),
//                                             then exits:
//     {"app":"Safari","bundle":"com.apple.Safari","path":"/Applications/Safari.app","pid":123,"secure":false}
//   bridgekeys paste [--pid <pid>]            the text on stdin, pasted where you're typing in the
//                                             app in front (Settings › Voice & Meetings › "Where I'm typing"):
//                                             put on the clipboard, ⌘V pressed, and what was on the
//                                             clipboard put back once that app has read it. --pid: the
//                                             app that was in front when the key was pressed; if
//                                             another is now, nothing's pasted. One line, then exits:
//     {"pasted":true,"read":true,"restored":true}   read: the app took it; restored: what you had
//                                             copied is back (not when something else was copied
//                                             meanwhile, or when nothing read it: then the text stays
//                                             on the clipboard, to paste by hand), or
//     {"error":"secure"}                      Secure Input is on (a password field): nothing done
//     {"error":"accessibility"}               Bridge AI isn't allowed to press keys (Accessibility)
//     {"error":"moved","app":…}               another app is in front now
//
// Pressing ⌘V needs Accessibility. macOS counts it to the app that started this helper (Bridge AI,
// whose helper this is: the "responsible" process), so that's the app the person turns on in System
// Settings; this never asks, it only looks (CGPreflightPostEventAccess), and refuses without it.
//
// Another app's own hotkey on the same key isn't something macOS tells anyone. A held key doesn't
// repeat here. With hotkey, a line "press" or "release" on stdin goes through the same handler as the
// key itself (how the tests check it without a real key press). It exits when stdin closes or the
// process that started it goes.
//
// For the tests, which never press a key or touch your clipboard: paste --test --board <name> uses a
// pasteboard of its own (named dev.bridge-ai.test.…) and, instead of pressing ⌘V, prints
// {"posted":true,"key":9} (the key it would press) and waits for something to read it; --as secure,
// untrusted or moved acts as if that were so. bridgekeys board read|write|free --board <name> reads
// that pasteboard as an app pasting would, writes text to it (two items, one with a second type, to
// check every item and type comes back) and lets it go. Only a build of your own has these (built with
// BRIDGEKEYS_TEST), and only there do paste, selection and context answer any program that runs them
// (BRIDGEKEYS_ANY_PARENT); a release answers Bridge AI alone (onlyTheApp, below).
//   swiftc -O -D BRIDGEKEYS_TEST -D BRIDGEKEYS_ANY_PARENT -target arm64-apple-macos14.0 native/bridgekeys.swift -o native/bin/bridgekeys
import AppKit
import Carbon
import Security
import CryptoKit

func quote(_ s: String) -> String {
  let data = try? JSONSerialization.data(withJSONObject: [s])
  let arr = data.flatMap { String(data: $0, encoding: .utf8) } ?? "[\"\"]"
  return String(arr.dropFirst().dropLast())
}
// (One line at a time, from any thread: the input queue and the watch both say things.)
let sayLock = NSLock()
func say(_ line: String) {
  sayLock.lock()
  print(line)
  fflush(stdout)
  sayLock.unlock()
}
func now() -> Int64 { Int64(Date().timeIntervalSince1970 * 1000) }
func front() -> String {
  let a = NSWorkspace.shared.frontmostApplication
  return "\"app\":\(quote(a?.localizedName ?? "")),\"bundle\":\(quote(a?.bundleIdentifier ?? "")),\"path\":\(quote(a?.bundleURL?.path ?? "")),\"pid\":\(a?.processIdentifier ?? -1),\"secure\":\(IsSecureEventInputEnabled())"
}
// One of macOS's own shortcuts that's turned on (Spotlight's ⌘Space, the input sources' ⌃Space…).
let MODS: UInt32 = 0x1F00 // cmd, shift, caps lock, option, control
func macOSHas(_ code: UInt32, _ mods: UInt32) -> Bool {
  var list: Unmanaged<CFArray>?
  guard CopySymbolicHotKeys(&list) == noErr, let all = list?.takeRetainedValue() as? [[String: Any]] else { return false }
  return all.contains { d in
    (d[kHISymbolicHotKeyEnabled as String] as? Bool) == true &&
      (d[kHISymbolicHotKeyCode as String] as? NSNumber)?.uint32Value == code &&
      ((d[kHISymbolicHotKeyModifiers as String] as? NSNumber)?.uint32Value ?? 0) & MODS == mods & MODS
  }
}

let args = CommandLine.arguments
func option(_ name: String) -> String? {
  guard let i = args.firstIndex(of: name), i + 1 < args.count else { return nil }
  return args[i + 1]
}

// ---------- Only for Bridge AI itself, and the tests only in a test build ----------
// paste, selection and context press keys in another app or read what's open and selected there,
// and control works the mouse and keyboard, all with what macOS lets Bridge AI do (Accessibility).
// A release build answers them only to Bridge AI: the program at the other end of this helper's
// stdin (the pipe the app made as it started it, Node's socket pair, not the parent's
// pid looked up later), checked by its code signature through that socket's audit token (signed
// with this helper's own certificate, by the app's bundle ID), and also this helper's parent;
// never one started as plain Node (ELECTRON_RUN_AS_NODE anywhere in what it was started with, or
// that unreadable); and while the app runs, only the app's running instance itself (the pid in its
// single-instance lock), not another copy started a moment ago. control may also be the app's
// server (its Helper, run as Node: the pid the app wrote in its pid file). Anything else gets
// {"error":"parent"} and nothing is read or pressed.
// This keeps another program from simply running the helper. It isn't a boundary: a program
// running as you can use what you've allowed Bridge AI in other ways, and agents Bridge AI starts
// inherit what you've allowed it (SECURITY.md).
// A build of your own from a clone (scripts/calltap.js without --release) is built with
// BRIDGEKEYS_ANY_PARENT and BRIDGEKEYS_TEST, and only such a build has the tests' --test, --as and
// board; a release refuses them.
#if BRIDGEKEYS_TEST
let testBuild = true
#else
let testBuild = false
#endif
if !testBuild && (args.contains("--test") || args.contains("--as") || (args.count >= 2 && args[1] == "board")) { say("{\"error\":\"test\"}"); exit(2) }
// The apps this helper is inside, nearest first: in the Mac app, Bridge AI Screen (Contents/Helpers/
// Bridge AI Screen.app/Contents/MacOS/bridgekeys), which runs it, then Bridge AI itself; from a
// clone's build, the one around native/bin, if any.
func appBundles() -> [Bundle] {
  guard var url = Bundle.main.executableURL?.resolvingSymlinksInPath() else { return [] }
  var out: [Bundle] = []
  while url.path != "/" {
    url.deleteLastPathComponent()
    if url.pathExtension == "app", let b = Bundle(url: url) { out.append(b) }
  }
  return out
}
// Every string a process was started with, its arguments and its environment (KERN_PROCARGS2, after
// its own path), as macOS lets a process of the same user read them; nil when they can't be read.
// All of them, empty ones and all, so none can hide another.
func startStrings(_ pid: pid_t) -> [String]? {
  var mib: [Int32] = [CTL_KERN, KERN_PROCARGS2, pid]
  var size = 0
  guard sysctl(&mib, 3, nil, &size, nil, 0) == 0, size > 4 else { return nil }
  var buf = [UInt8](repeating: 0, count: size)
  guard sysctl(&mib, 3, &buf, &size, nil, 0) == 0, size > 4 else { return nil }
  var i = 4
  while i < size && buf[i] != 0 { i += 1 } // its path
  return buf[min(i, size)..<size].split(separator: 0, omittingEmptySubsequences: true).map { String(decoding: $0, as: UTF8.self) }
}
func startedAsNode(_ pid: pid_t) -> Bool? { startStrings(pid).map { $0.contains { $0.hasPrefix("ELECTRON_RUN_AS_NODE=") } } }
// The process at the other end of stdin: its pid and audit token, from the socket itself.
func stdioPeer() -> (pid: pid_t, token: audit_token_t)? {
  var pid: pid_t = 0
  var plen = socklen_t(MemoryLayout<pid_t>.size)
  var token = audit_token_t()
  var tlen = socklen_t(MemoryLayout<audit_token_t>.size)
  guard getsockopt(0, 0 /* SOL_LOCAL */, 0x002 /* LOCAL_PEERPID */, &pid, &plen) == 0, getsockopt(0, 0, 0x006 /* LOCAL_PEERTOKEN */, &token, &tlen) == 0, pid > 0 else { return nil }
  return (pid, token)
}
func leafHash() -> String? {
  var me: SecCode?
  guard SecCodeCopySelf([], &me) == errSecSuccess, let me = me else { return nil }
  var meStatic: SecStaticCode?
  guard SecCodeCopyStaticCode(me, [], &meStatic) == errSecSuccess, let ms = meStatic else { return nil }
  var info: CFDictionary?
  guard SecCodeCopySigningInformation(ms, SecCSFlags(rawValue: kSecCSSigningInformation), &info) == errSecSuccess,
        let d = info as? [String: Any], let certs = d[kSecCodeInfoCertificates as String] as? [SecCertificate], let leaf = certs.first else { return nil }
  return Insecure.SHA1.hash(data: SecCertificateCopyData(leaf) as Data).map { String(format: "%02x", $0) }.joined()
}
func satisfies(_ attrs: [CFString: Any], _ id: String, _ leaf: String) -> Bool {
  var req: SecRequirement?
  guard SecRequirementCreateWithString("identifier \"\(id)\" and certificate leaf = H\"\(leaf)\"" as CFString, [], &req) == errSecSuccess, let req = req else { return false }
  var code: SecCode?
  guard SecCodeCopyGuestWithAttributes(nil, attrs as CFDictionary, [], &code) == errSecSuccess, let c = code else { return false }
  return SecCodeCheckValidity(c, [], req) == errSecSuccess
}
// The pid a symlink or file names (Electron's SingletonLock: "host-pid"; the server's pid file).
func pidIn(_ path: String) -> pid_t? {
  let text = (try? FileManager.default.destinationOfSymbolicLink(atPath: path)) ?? (try? String(contentsOfFile: path, encoding: .utf8)) ?? ""
  return text.split(whereSeparator: { !$0.isNumber }).last.flatMap { pid_t($0) }.flatMap { $0 > 0 ? $0 : nil }
}
func parentIsApp() -> Bool {
  #if BRIDGEKEYS_ANY_PARENT
  return true
  #else
  // Bridge AI Screen, the app around it that runs it (screenhelper.js, native/bridgescreen.swift: it
  // started this one suspended, checked it by its code, and answers only the Bridge AI app), or else
  // Bridge AI itself (while a permission is still being handed over, the app runs it as its own).
  return appBundles().contains { parentIs($0) }
  #endif
}
func parentIs(_ app: Bundle) -> Bool {
  guard let id = app.bundleIdentifier, id.range(of: "^[A-Za-z0-9.-]+$", options: .regularExpression) != nil,
        let leaf = leafHash(), let peer = stdioPeer(), peer.pid == getppid() else { return false }
  let token = withUnsafeBytes(of: peer.token) { Data($0) }
  let home = FileManager.default.homeDirectoryForCurrentUser.path
  // The app itself (Bridge AI Screen, or Bridge AI during permission handover); never Helper as Node.
  if satisfies([kSecGuestAttributeAudit: token], id, leaf) {
    guard startedAsNode(peer.pid) == false else { return false }
    // While the app runs, its running instance: the pid in its single-instance lock, when that's a
    // live copy of the app (a lock left by one that's gone, or another data folder's, doesn't count).
    let name = (app.object(forInfoDictionaryKey: "CFBundleName") as? String) ?? ""
    if !name.isEmpty, !name.contains("/"), let held = pidIn("\(home)/Library/Application Support/\(name)/SingletonLock"), held != peer.pid,
       kill(held, 0) == 0, satisfies([kSecGuestAttributePid: NSNumber(value: held)], id, leaf) { return false }
    return satisfies([kSecGuestAttributeAudit: token], id, leaf)
  }
  return false
}
func onlyTheApp() { if !parentIsApp() { say("{\"error\":\"parent\"}"); exit(1) } }
#if BRIDGEKEYS_TEST
// What the release check sees of whoever started this helper (the tests: gate).
if args.count >= 2 && args[1] == "gate" {
  let peer = stdioPeer()
  say("{\"peer\":\(peer.map { String($0.pid) } ?? "null"),\"parent\":\(getppid()),\"node\":\(peer.flatMap { startedAsNode($0.pid) }.map { String($0) } ?? "null")}")
  exit(0)
}
#endif
// A password field: Secure Input on, or the focused field a secure one (AXSecureTextField).
func secureField(_ el: AXUIElement?) -> Bool {
  guard let el else { return false }
  var v: CFTypeRef?
  return AXUIElementCopyAttributeValue(el, kAXSubroleAttribute as CFString, &v) == .success && (v as? String) == "AXSecureTextField"
}

// ---------- Paste where you're typing ----------
// The clipboard (or, for the tests, a pasteboard of their own: never another name).
func board() -> NSPasteboard? {
  guard let name = option("--board") else { return .general }
  return name.hasPrefix("dev.bridge-ai.test.") ? NSPasteboard(name: NSPasteboard.Name(name)) : nil
}
// Clipboard managers leave alone what's marked this way (nspasteboard.org): the text is there for a
// moment, not something you copied.
let TRANSIENT = NSPasteboard.PasteboardType("org.nspasteboard.TransientType")

// The text, handed over only when an app asks for it: that's how we know the app in front has read it.
final class Promised: NSObject, NSPasteboardItemDataProvider {
  let text: String
  var reads = 0
  init(_ text: String) { self.text = text }
  func pasteboard(_ pasteboard: NSPasteboard?, item: NSPasteboardItem, provideDataForType type: NSPasteboard.PasteboardType) {
    reads += 1
    item.setString(text, forType: type)
  }
}

// The key that types "v" with ⌘ held, in the keyboard layout in use: apps match ⌘V by the letter, and
// on Dvorak, say, the letter isn't where it is on QWERTY. 9 (QWERTY's, and AZERTY's and QWERTZ's) when
// no key types it (a Russian or Greek layout, where apps take ⌘V at QWERTY's place).
func keyForV() -> CGKeyCode {
  guard let source = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue(),
        let raw = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData) else { return 9 }
  let data = Unmanaged<CFData>.fromOpaque(raw).takeUnretainedValue() as Data
  return data.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) -> CGKeyCode in
    guard let layout = bytes.baseAddress?.assumingMemoryBound(to: UCKeyboardLayout.self) else { return 9 }
    let cmd = UInt32((cmdKey >> 8) & 0xFF)
    for code in 0..<128 {
      var dead: UInt32 = 0
      var len = 0
      var chars = [UniChar](repeating: 0, count: 4)
      let r = UCKeyTranslate(layout, UInt16(code), UInt16(kUCKeyActionDown), cmd, UInt32(LMGetKbdType()), OptionBits(kUCKeyTranslateNoDeadKeysBit), &dead, 4, &len, &chars)
      if r == noErr && len == 1 && chars[0] == UniChar(UInt8(ascii: "v")) { return CGKeyCode(code) }
    }
    return 9
  }
}

// ⌘ down, V down and up, ⌘ up, as a keyboard would: some apps only take ⌘V with the ⌘ key's own events.
func pressPaste(_ v: CGKeyCode) {
  let source = CGEventSource(stateID: .hidSystemState)
  let cmd: CGKeyCode = 0x37
  for (key, down) in [(cmd, true), (v, true), (v, false), (cmd, false)] {
    let e = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: down)
    e?.flags = key == cmd && !down ? [] : .maskCommand
    e?.post(tap: .cghidEventTap)
  }
}

// Answer apps asking for the text (the promise above) for up to `seconds`, or until `done`.
func pump(_ seconds: Double, until done: () -> Bool = { false }) {
  let end = Date().addingTimeInterval(seconds)
  while !done() && Date() < end { RunLoop.current.run(mode: .default, before: min(end, Date().addingTimeInterval(0.02))) }
}

func paste() -> Never {
  onlyTheApp()
  let test = args.contains("--test")
  let pretend = option("--as")
  guard let pb = board(), !test || option("--board") != nil else { say("{\"error\":\"board\"}"); exit(2) }
  let text = String(decoding: FileHandle.standardInput.readDataToEndOfFile(), as: UTF8.self)
  if text.isEmpty { say("{\"error\":\"empty\"}"); exit(1) }
  // A password field has the keyboard: pasting there is never what you meant.
  if pretend == "secure" || (!test && IsSecureEventInputEnabled()) { say("{\"error\":\"secure\"}"); exit(1) }
  // Only looks: pressing a key without Accessibility would make macOS ask.
  if pretend == "untrusted" || (!test && !CGPreflightPostEventAccess()) { say("{\"error\":\"accessibility\"}"); exit(1) }
  if pretend == "moved" { say("{\"error\":\"moved\",\(front())}"); exit(1) }
  // Still the app it's for, and not a password field (Secure Input off, but the focused field a secure
  // one, AXSecureTextField): looked at first, and again just before ⌘V.
  func stillThere() -> String? {
    if test { return nil }
    if let want = option("--pid").flatMap({ Int32($0) }), NSWorkspace.shared.frontmostApplication?.processIdentifier != want { return "moved" }
    if IsSecureEventInputEnabled() { return "secure" }
    var f: CFTypeRef?
    if AXUIElementCopyAttributeValue(AXUIElementCreateSystemWide(), kAXFocusedUIElementAttribute as CFString, &f) == .success, let f, CFGetTypeID(f) == AXUIElementGetTypeID(), secureField((f as! AXUIElement)) { return "secure" }
    return nil
  }
  if let why = stillThere() { say(why == "moved" ? "{\"error\":\"moved\",\(front())}" : "{\"error\":\"\(why)\"}"); exit(1) }
  // What's there now, every item and every type of each, to put back.
  let saved = (pb.pasteboardItems ?? []).map { item in item.types.compactMap { t in item.data(forType: t).map { (t, $0) } } }
  let promised = Promised(text)
  let item = NSPasteboardItem()
  item.setDataProvider(promised, forTypes: [.string])
  item.setData(Data(), forType: TRANSIENT)
  pb.clearContents()
  pb.writeObjects([item])
  let ours = pb.changeCount
  let v = keyForV()
  if let why = stillThere() {
    if pb.changeCount == ours {
      pb.clearContents()
      pb.writeObjects(saved.map { types in let it = NSPasteboardItem(); for (t, d) in types { it.setData(d, forType: t) }; return it })
    }
    say(why == "moved" ? "{\"error\":\"moved\",\(front())}" : "{\"error\":\"\(why)\"}")
    exit(1)
  }
  if test { say("{\"posted\":true,\"key\":\(v)}") } else { pressPaste(v) }
  pump((Double(option("--wait") ?? "") ?? 2000) / 1000, until: { promised.reads > 0 })
  let read = promised.reads > 0
  // It may ask again (for another type, or a second look) a moment later.
  if read { pump((Double(option("--settle") ?? "") ?? 250) / 1000) }
  var restored = false
  // Only while the clipboard is still ours: something copied meanwhile stays.
  if pb.changeCount == ours {
    pb.clearContents()
    if read {
      pb.writeObjects(saved.map { types in
        let it = NSPasteboardItem()
        for (t, d) in types { it.setData(d, forType: t) }
        return it
      })
      restored = true
    } else {
      // Nothing read it (no text field there, or an app slow to answer): the text stays, to paste by
      // hand. Put back now, what you had copied would be what a slow app pastes.
      pb.setString(text, forType: .string)
    }
  }
  say("{\"pasted\":true,\"read\":\(read),\"restored\":\(restored)}")
  exit(0)
}

// ---------- The selection (edit by voice) ----------
// The text selected in the app in front, asked of the app itself through Accessibility (its focused
// element's selected text), which touches nothing. An app that doesn't say (some web views) gets ⌘C
// pressed, the copy read off the clipboard and what was there put back. An app that answers that
// nothing is selected is taken at its word: ⌘C there could copy a whole line (an editor's way with
// nothing selected).
func keyFor(_ letter: UInt8) -> CGKeyCode {
  guard let source = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue(),
        let raw = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData) else { return letter == UInt8(ascii: "c") ? 8 : 9 }
  let data = Unmanaged<CFData>.fromOpaque(raw).takeUnretainedValue() as Data
  return data.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) -> CGKeyCode in
    guard let layout = bytes.baseAddress?.assumingMemoryBound(to: UCKeyboardLayout.self) else { return letter == UInt8(ascii: "c") ? 8 : 9 }
    let cmd = UInt32((cmdKey >> 8) & 0xFF)
    for code in 0..<128 {
      var dead: UInt32 = 0
      var len = 0
      var chars = [UniChar](repeating: 0, count: 4)
      let r = UCKeyTranslate(layout, UInt16(code), UInt16(kUCKeyActionDown), cmd, UInt32(LMGetKbdType()), OptionBits(kUCKeyTranslateNoDeadKeysBit), &dead, 4, &len, &chars)
      if r == noErr && len == 1 && chars[0] == UniChar(letter) { return CGKeyCode(code) }
    }
    return letter == UInt8(ascii: "c") ? 8 : 9
  }
}
func selection() -> Never {
  onlyTheApp()
  let test = args.contains("--test")
  let pretend = option("--as")
  // Nothing from an app that's never read (Messages, a password manager), whoever asks.
  if pretend == "never" || (!test && isNeverRead(NSWorkspace.shared.frontmostApplication?.bundleIdentifier ?? "")) { say("{\"error\":\"never\"}"); exit(1) }
  if pretend == "secure" || (!test && IsSecureEventInputEnabled()) { say("{\"error\":\"secure\"}"); exit(1) }
  if pretend == "untrusted" || (!test && !AXIsProcessTrusted()) { say("{\"error\":\"accessibility\"}"); exit(1) }
  if !test, let want = option("--pid").flatMap({ Int32($0) }), let now = NSWorkspace.shared.frontmostApplication, now.processIdentifier != want {
    say("{\"error\":\"moved\"}")
    exit(1)
  }
  if test { say("{\"text\":\(quote(option("--text") ?? "")),\"via\":\"test\"}"); exit(0) }
  let system = AXUIElementCreateSystemWide()
  var focused: CFTypeRef?
  if AXUIElementCopyAttributeValue(system, kAXFocusedUIElementAttribute as CFString, &focused) == .success, let f = focused, CFGetTypeID(f) == AXUIElementGetTypeID() {
    if secureField((f as! AXUIElement)) { say("{\"error\":\"secure\"}"); exit(1) }
    var value: CFTypeRef?
    let got = AXUIElementCopyAttributeValue(f as! AXUIElement, kAXSelectedTextAttribute as CFString, &value)
    if got == .success { say("{\"text\":\(quote((value as? String) ?? "")),\"via\":\"ax\"}"); exit(0) }
  }
  say("{\"text\":\(quote(copySelection())),\"via\":\"copy\"}")
  exit(0)
}
// ⌘C, the copy read off the clipboard, then the clipboard as it was.
func copySelection() -> String {
  let pb = NSPasteboard.general
  let saved = (pb.pasteboardItems ?? []).map { item in item.types.compactMap { t in item.data(forType: t).map { (t, $0) } } }
  let before = pb.changeCount
  let source = CGEventSource(stateID: .hidSystemState)
  let c = keyFor(UInt8(ascii: "c"))
  for (key, down) in [(CGKeyCode(0x37), true), (c, true), (c, false), (CGKeyCode(0x37), false)] {
    let e = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: down)
    e?.flags = key == 0x37 && !down ? [] : .maskCommand
    e?.post(tap: .cghidEventTap)
  }
  pump(0.5, until: { pb.changeCount != before })
  var text = ""
  if pb.changeCount != before {
    text = pb.string(forType: .string) ?? ""
    pb.clearContents()
    pb.writeObjects(saved.map { types in
      let it = NSPasteboardItem()
      for (t, d) in types { it.setData(d, forType: t) }
      return it
    })
  }
  return text
}

// ---------- What's in front, for Ask From Any App ----------
// The app in front and, through Accessibility, what's open and selected in it: its focused window's
// title, the file it has open (AXDocument: Preview, TextEdit, Pages…), a browser's page (its web
// area's AXURL), and the selected text, asked of the app as selection does (⌘C only for an app that
// can't say). The window's number (CGWindowList, which needs nothing allowed), for a picture of it.
// Never anything from Messages or a password manager (shared/ask/apps.js has the same list), and no
// text while a password field has the keyboard (Secure Input on, or the focused field a secure one).
let neverRead = [
  "com.apple.MobileSMS", "com.apple.iChat", "com.apple.keychainaccess", "com.apple.Passwords", "com.apple.systempreferences", "com.apple.Settings", "com.apple.ScreenContinuity",
  "com.1password.", "com.agilebits.", "com.bitwarden.", "com.lastpass.", "com.dashlane.", "org.keepassxc.", "com.enpass.", "me.proton.pass.", "com.nordsec.", "com.nordpass.",
  "com.keepersecurity.", "com.callpod.", "com.siber.", "com.markmcguill.", "com.hicknhacksoftware.", "com.authy.", "com.twilio.authy",
]
// An entry ending in "." is the start of a bundle ID (every app of that maker), else the whole of one.
func isNeverRead(_ b: String) -> Bool { !b.isEmpty && neverRead.contains { $0.hasSuffix(".") ? b.hasPrefix($0) : b == $0 } }
func axValue(_ el: AXUIElement, _ attr: String) -> CFTypeRef? {
  var v: CFTypeRef?
  return AXUIElementCopyAttributeValue(el, attr as CFString, &v) == .success ? v : nil
}
func axString(_ el: AXUIElement, _ attr: String) -> String? { axValue(el, attr) as? String }
func axElement(_ el: AXUIElement, _ attr: String) -> AXUIElement? {
  guard let v = axValue(el, attr), CFGetTypeID(v) == AXUIElementGetTypeID() else { return nil }
  return (v as! AXUIElement)
}
func axLink(_ el: AXUIElement, _ attr: String) -> String? {
  guard let v = axValue(el, attr) else { return nil }
  if let u = v as? URL { return u.absoluteString }
  return v as? String
}
// The web area a browser shows its page in: up from what has the focus, else down from the window
// (a few hundred elements at most).
func webArea(from start: AXUIElement?, window: AXUIElement?) -> AXUIElement? {
  var el = start
  var up = 0
  while let e = el, up < 40 {
    if axString(e, kAXRoleAttribute) == "AXWebArea" { return e }
    el = axElement(e, kAXParentAttribute)
    up += 1
  }
  guard let w = window else { return nil }
  var queue: [(AXUIElement, Int)] = [(w, 0)]
  var seen = 0
  while !queue.isEmpty && seen < 400 {
    let (e, depth) = queue.removeFirst()
    seen += 1
    if axString(e, kAXRoleAttribute) == "AXWebArea" { return e }
    if depth < 14, let kids = axValue(e, kAXChildrenAttribute) as? [AXUIElement] { queue.append(contentsOf: kids.map { ($0, depth + 1) }) }
  }
  return nil
}
// The front window of an app, by its number in the window list (its first on screen, at the normal level).
func windowNumber(_ pid: Int32) -> Int? {
  guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return nil }
  for w in list where (w[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == pid && (w[kCGWindowLayer as String] as? NSNumber)?.intValue == 0 {
    return (w[kCGWindowNumber as String] as? NSNumber)?.intValue
  }
  return nil
}
func context() -> Never {
  onlyTheApp()
  let test = args.contains("--test")
  let pretend = option("--as")
  let front = NSWorkspace.shared.frontmostApplication
  let pid = front?.processIdentifier ?? -1
  let bundle = front?.bundleIdentifier ?? ""
  let who = "\"app\":\(quote(front?.localizedName ?? "")),\"bundle\":\(quote(bundle)),\"pid\":\(pid)"
  if pretend == "moved" || (!test && option("--pid").flatMap({ Int32($0) }).map({ $0 != pid }) == true) { say("{\"error\":\"moved\",\(who)}"); exit(1) }
  if isNeverRead(bundle) { say("{\(who),\"never\":true}"); exit(0) }
  let number = windowNumber(pid).map { String($0) } ?? "null"
  if pretend == "untrusted" || (!test && !AXIsProcessTrusted()) { say("{\(who),\"window\":\(number),\"error\":\"accessibility\"}"); exit(0) }
  var secure = pretend == "secure" || (!test && IsSecureEventInputEnabled())
  if test {
    let text = secure ? "null" : quote(option("--text") ?? "")
    say("{\(who),\"window\":\(number),\"title\":\(quote(option("--title") ?? "")),\"document\":\(option("--document").map(quote) ?? "null"),\"url\":\(option("--url").map(quote) ?? "null"),\"text\":\(text),\"via\":\"test\",\"secure\":\(secure)}")
    exit(0)
  }
  let app = AXUIElementCreateApplication(pid)
  AXUIElementSetMessagingTimeout(app, 1.0)
  let window = axElement(app, kAXFocusedWindowAttribute) ?? axElement(app, kAXMainWindowAttribute)
  let title = window.flatMap { axString($0, kAXTitleAttribute) } ?? ""
  var document: String? = nil
  if let w = window, let d = axLink(w, kAXDocumentAttribute), let u = URL(string: d) { document = u.isFileURL ? u.path : d }
  let focused = axElement(app, kAXFocusedUIElementAttribute)
  if secureField(focused) { secure = true }
  let url = webArea(from: focused, window: window).flatMap { axLink($0, "AXURL") }
  var text: String? = nil
  var via = "null"
  if !secure {
    // What the app says is selected ("" for nothing, taken at its word); ⌘C only when it can't say,
    // and not with --no-copy (the key that asked may still be held: selection, once it's let go).
    if let f = focused, let v = axValue(f, kAXSelectedTextAttribute) { text = (v as? String) ?? ""; via = "\"ax\"" }
    else if args.contains("--no-copy") { via = "\"none\"" }
    else { text = copySelection(); via = "\"copy\"" }
  }
  say("{\(who),\"window\":\(number),\"title\":\(quote(title)),\"document\":\(document.map(quote) ?? "null"),\"url\":\(url.map(quote) ?? "null"),\"text\":\(text.map(quote) ?? "null"),\"via\":\(via),\"secure\":\(secure)}")
  exit(0)
}

// The tests' pasteboard: read as an app pasting would, written, let go.
func boardTool() -> Never {
  guard args.count >= 3, option("--board") != nil, let pb = board() else { say("{\"error\":\"board\"}"); exit(2) }
  switch args[2] {
  case "read":
    let text = pb.string(forType: .string) ?? ""
    let types = (pb.pasteboardItems ?? []).flatMap { $0.types.map { $0.rawValue } }
    let list = types.map { quote($0) }.joined(separator: ",")
    say("{\"text\":\(quote(text)),\"items\":\(pb.pasteboardItems?.count ?? 0),\"types\":[\(list)],\"change\":\(pb.changeCount)}")
  case "write":
    let text = String(decoding: FileHandle.standardInput.readDataToEndOfFile(), as: UTF8.self)
    let first = NSPasteboardItem()
    first.setString(text, forType: .string)
    first.setData(Data("extra".utf8), forType: NSPasteboard.PasteboardType("dev.bridge-ai.test.extra"))
    let second = NSPasteboardItem()
    second.setString("second item", forType: .string)
    pb.clearContents()
    pb.writeObjects([first, second])
    say("{\"change\":\(pb.changeCount)}")
  case "free":
    pb.releaseGlobally()
    say("{\"ok\":true}")
  default:
    exit(2)
  }
  exit(0)
}

if args.count >= 2 && args[1] == "front" {
  say("{\(front())}")
  exit(0)
}
if args.count >= 2 && args[1] == "paste" { paste() }
if args.count >= 2 && args[1] == "selection" { selection() }
if args.count >= 2 && args[1] == "context" { context() }
if args.count >= 2 && args[1] == "board" { boardTool() }
// Listening to keys: Input Monitoring, or Accessibility (which covers it).
func mayListen() -> Bool { CGPreflightListenEventAccess() || AXIsProcessTrusted() }
if args.count >= 2 && args[1] == "listen-access" { say("{\"allowed\":\(mayListen())}"); exit(0) }
if args.count >= 2 && args[1] == "listen-ask" { say("{\"allowed\":\(CGRequestListenEventAccess() || mayListen())}"); exit(0) }
signal(SIGPIPE, SIG_DFL) // stdout closed: Bridge AI has gone, so do we

// ---------- One key on its own: Fn or the right ⌥ ----------
let kFn: Int64 = 63 // kVK_Function
let kRightOption: Int64 = 61 // kVK_RightOption
var loneCode: Int64 = kFn
var loneHeld = false
var loneTap: CFMachPort?
// Is it down? Fn has a flag of its own; the right ⌥ is the device bit for that side (NX_DEVICERALTKEYMASK).
func loneDown(_ flags: CGEventFlags) -> Bool { loneCode == kFn ? flags.contains(.maskSecondaryFn) : flags.rawValue & 0x40 != 0 }
func loneEvent(_ what: String) {
  if what == "down" {
    if loneHeld { return }
    loneHeld = true
    say("{\"down\":\(now()),\(front())}")
  } else if what == "up" {
    if !loneHeld { return }
    loneHeld = false
    say("{\"up\":\(now())}")
  } else if loneHeld {
    loneHeld = false
    say("{\"cancel\":\(now())}")
  }
}
func loneKey(_ which: String) -> Never {
  loneCode = which == "ralt" ? kRightOption : kFn
  let app = NSApplication.shared
  app.setActivationPolicy(.prohibited)
  if !mayListen() { say("{\"error\":\"input-monitoring\"}"); exit(1) }
  let mask = (1 << CGEventType.flagsChanged.rawValue) | (1 << CGEventType.keyDown.rawValue)
  let tap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly, eventsOfInterest: CGEventMask(mask), callback: { _, type, event, _ in
    if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
      if let t = loneTap { CGEvent.tapEnable(tap: t, enable: true) }
      return Unmanaged.passUnretained(event)
    }
    if type == .flagsChanged {
      let code = event.getIntegerValueField(.keyboardEventKeycode)
      if code == loneCode {
        // On its own: with ⌘, ⌃, ⇧ or the other of the two held, it's a shortcut, not this.
        let others: CGEventFlags = loneCode == kFn ? [.maskCommand, .maskControl, .maskShift, .maskAlternate] : [.maskCommand, .maskControl, .maskShift, .maskSecondaryFn]
        if loneDown(event.flags) { if event.flags.intersection(others).isEmpty { loneEvent("down") } } else { loneEvent("up") }
      } else if loneHeld { loneEvent("cancel") }
    } else if type == .keyDown && loneHeld {
      loneEvent("cancel")
    }
    return Unmanaged.passUnretained(event)
  }, userInfo: nil)
  guard let tap else { say("{\"error\":\"input-monitoring\"}"); exit(1) }
  loneTap = tap
  CFRunLoopAddSource(CFRunLoopGetMain(), CFMachPortCreateRunLoopSource(nil, tap, 0), .commonModes)
  CGEvent.tapEnable(tap: tap, enable: true)
  say("{\"ready\":true}")
  // "press", "release" and "other" on stdin, as the key itself (the tests' way in).
  Thread {
    while let line = readLine() {
      let cmd = line.trimmingCharacters(in: .whitespaces)
      DispatchQueue.main.async { loneEvent(cmd == "press" ? "down" : cmd == "release" ? "up" : "cancel") }
    }
    exit(0) // stdin closed
  }.start()
  let parent = getppid()
  let watch = DispatchSource.makeTimerSource(queue: .main)
  watch.schedule(deadline: .now() + 1, repeating: 1)
  watch.setEventHandler { if getppid() != parent { exit(0) } }
  watch.resume()
  app.run()
  exit(0)
}
if args.count >= 3 && args[1] == "modifier" { loneKey(args[2]) }

// ---------- Control from your other devices (Remote Screen and Preview) ----------
//   bridgekeys control-access                 whether macOS lets Bridge AI press keys and move the
//                                             pointer (Accessibility), without asking: {"allowed":true}
//   bridgekeys control                        one action a line on stdin (server/remoteinput.js):
//     {"t":"move","x":…,"y":…}                the pointer to that point of the whole desktop (points)
//     {"t":"down"|"up","b":0|1|2,"x":…,"y":…} a button (left, middle, right) there
//     {"t":"wheel","dx":…,"dy":…}             scrolled, in pixels
//     {"t":"key","k":<virtual key code>,"down":true|false}
//     {"t":"text","s":"…"}                    typed as it is (a phone's keyboard)
//     "agent":true on text or a key           an agent's (Screen Pilot, @screen): never typed, nor ⌘V
//                                             pressed, while macOS's Secure Input is on or a password
//                                             field has focus; said {"refused":"secure"} instead
//     {"t":"click","b":…,"n":1-3,"x":…,"y":…} an agent's click, n times, whole: moved there, down, up
//     {"t":"drag","b":…,"x":…,"y":…,"x2":…,"y2":…}  an agent's drag, whole: down at x,y, moved to
//                                             x2,y2 in a third of a second, up there (an agent never
//                                             holds a button between actions, so nothing is left down)
//     {"t":"ax","id":n,"x":…,"y":…}           the control at that point (Accessibility): says
//                                             {"axid":n,"title":"…","role":"AXButton",
//                                             "toolbar":true (in a toolbar),"app":"<bundle id>","appName":"…",
//                                             "identifier":"…"} (title "" when it has none), within a
//                                             quarter of a second, the deadline checked before each
//                                             Accessibility call: out of time, "timeout":true
//     {"t":"chars","id":n}                    what each key types in the keyboard layout in use:
//                                             {"axid":n,"chars":{"<key code>":[plain, with shift]}}
//     {"t":"elements","id":n}                 the front window's controls (Computer Use's list):
//                                             {"axid":n,"app","appName","window":{title,frame},
//                                             "elements":[{role,name,value,frame,…}]}, within four
//                                             tenths of a second ("timeout":true when cut short); and
//                                             "ax" says the frame and chain (what holds it) too
//     {"t":"focus","id":n}                    the focused control: {"axid":n,"focus":{role, subrole,
//                                             identifier, description, title, value (up to 4000
//                                             characters, none for a secure field), sel: [start,
//                                             length], secure, toolbar, front: the app in front's
//                                             bundle id, timeout}}
//   All of it on an input queue of its own, never the main one, where the watch for someone here
//   runs: a slow app's Accessibility can't hold up Esc twice. ⌘V is known by the character the key
//   types in the keyboard layout in use, not by its key code.
//   And {"secure":true|false} as it starts and whenever macOS's Secure Input turns on or off (a
//   password field, Terminal's Secure Keyboard Entry), when the watch can't hear keys: the server
//   holds an agent's input then.
//   It says {"ready":true} ({"ready":true,"watch":false} when its watch couldn't start; later,
//   {"watch":false} when macOS turned it off and it wouldn't come back on), or
//   {"error":"accessibility"} and exits, then {"local":<ms>} whenever someone at this Mac moves the
//   mouse, clicks, scrolls or presses a key (a listen-only event tap, which Accessibility allows), so
//   the server holds remote input back a moment ({"local":<ms>,"esc":true} for the Esc key itself, each
//   press, so Esc twice stops an agent: no other key is ever named). Only the hardware's own events count: one a program
//   posted (this helper's, marked; or another's, an agent's osascript, say: its source has a
//   process) isn't someone here. It exits when stdin closes or the process that started it goes.
let MARK: Int64 = 0x4252_4944 // "BRID": an event posted here
var lastLocalAt: Int64 = 0
// The watch for someone here. macOS turns a tap off when it's slow, or by user input: turned on again
// at once, and where that doesn't take, {"watch":false}, so the server presses nothing more for an
// agent, as it can't see someone here.
var controlTap: CFMachPort?
func mayControl() -> Bool { AXIsProcessTrusted() || CGPreflightPostEventAccess() }
if args.count >= 2 && args[1] == "control-access" { say("{\"allowed\":\(mayControl())}"); exit(0) }
// What macOS lets whoever started this do, without asking anything: Bridge AI runs this itself, so
// the answer is Bridge AI's own (desktop/owngrants.js keeps all four off it once Bridge AI Screen
// holds them).
// (Only once the app that started it has checked this very process is bridgekeys as built, and says
// go on stdin: what it says decides what Bridge AI takes off itself.)
if args.count >= 2 && args[1] == "own-access" {
  guard readLine() == "go" else { exit(2) }
  say("{\"screen\":\(CGPreflightScreenCaptureAccess()),\"accessibility\":\(AXIsProcessTrusted()),\"post\":\(CGPreflightPostEventAccess()),\"listen\":\(CGPreflightListenEventAccess())}")
  exit(0)
}
func control() -> Never {
  onlyTheApp()
  if !mayControl() { say("{\"error\":\"accessibility\"}"); exit(1) }
  // (Every action, and every Accessibility look, in order on a queue of its own: never the main one,
  // where the watch for someone here and Esc twice run.)
  let work = DispatchQueue(label: "bridgekeys.input")
  let source = CGEventSource(stateID: .privateState)
  var buttons = Set<Int>() // held, so a move drags and exit can release them
  var heldKeys = Set<Int>() // held virtual keys, so exit releases them and dual modifiers stay accurate
  var flags = CGEventFlags() // held modifiers, so ⌘C is ⌘C
  var lastPos = CGPoint.zero
  var lastClick: (at: Double, b: Int, x: Double, y: Double, n: Int64) = (0, -1, 0, 0, 0)
  func post(_ e: CGEvent?) {
    guard let e = e else { return }
    e.setIntegerValueField(.eventSourceUserData, value: MARK)
    e.post(tap: .cghidEventTap)
  }
  func num(_ d: [String: Any], _ k: String) -> Double { (d[k] as? NSNumber)?.doubleValue ?? 0 }
  func clamp32(_ v: Double) -> Int32 { Int32(max(-10000.0, min(10000.0, v.isFinite ? v : 0))) }
  let downs: [CGEventType] = [.leftMouseDown, .otherMouseDown, .rightMouseDown]
  let ups: [CGEventType] = [.leftMouseUp, .otherMouseUp, .rightMouseUp]
  let drags: [CGEventType] = [.leftMouseDragged, .otherMouseDragged, .rightMouseDragged]
  let cgButton: [CGMouseButton] = [.left, .center, .right]
  let modBits: [Int: CGEventFlags] = [56: .maskShift, 60: .maskShift, 59: .maskControl, 62: .maskControl, 58: .maskAlternate, 61: .maskAlternate, 55: .maskCommand, 54: .maskCommand, 57: .maskAlphaShift]
  func recomputeFlags() {
    var f = CGEventFlags()
    for k in heldKeys { if let bit = modBits[k] { f.insert(bit) } }
    flags = f
  }
  // Release every key, modifier and mouse button this helper pressed before exiting so nothing
  // stays stuck down if the server closes stdin, crashes or signals us.
  func releaseAll() {
    for k in heldKeys where modBits[k] == nil {
      let e = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(k), keyDown: false)
      e?.flags = flags
      post(e)
    }
    heldKeys = heldKeys.filter { modBits[$0] != nil }
    for k in Array(heldKeys) {
      heldKeys.remove(k)
      recomputeFlags()
      let e = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(k), keyDown: false)
      e?.flags = flags
      post(e)
    }
    flags = CGEventFlags()
    for b in Array(buttons) {
      buttons.remove(b)
      let e = CGEvent(mouseEventSource: source, mouseType: ups[b], mouseCursorPosition: lastPos, mouseButton: cgButton[b])
      e?.flags = flags
      post(e)
    }
  }
  // A password being typed: macOS's Secure Input on, or a secure text field with focus. Every
  // Accessibility look has a quarter of a second, all told.
  let system = AXUIElementCreateSystemWide()
  AXUIElementSetMessagingTimeout(system, 0.1)
  let lookMs = 0.25
  func attr(_ e: AXUIElement, _ name: String) -> String? {
    var v: CFTypeRef?
    guard AXUIElementCopyAttributeValue(e, name as CFString, &v) == .success, let s = v as? String else { return nil }
    return s
  }
  func secureNow() -> Bool {
    if IsSecureEventInputEnabled() { return true }
    var v: CFTypeRef?
    guard AXUIElementCopyAttributeValue(system, kAXFocusedUIElementAttribute as CFString, &v) == .success, let f = v, CFGetTypeID(f) == AXUIElementGetTypeID() else { return false }
    return attr(f as! AXUIElement, kAXSubroleAttribute) == "AXSecureTextField"
  }
  // A look's deadline: checked before every Accessibility call; past it, the look says so.
  final class Deadline {
    let start = Date()
    let ms: Double
    var over = false
    init(_ ms: Double) { self.ms = ms }
    func ok() -> Bool { if !over && Date().timeIntervalSince(start) > ms { over = true }; return !over }
  }
  // A text field in a toolbar (a browser's address bar, known by where it is, not by its words, which
  // are translated): up to eight levels out.
  func inToolbar(_ e: AXUIElement, _ dl: Deadline) -> Bool {
    var cur = e
    for _ in 0..<8 {
      var parent: CFTypeRef?
      guard dl.ok(), AXUIElementCopyAttributeValue(cur, kAXParentAttribute as CFString, &parent) == .success, let up = parent, CFGetTypeID(up) == AXUIElementGetTypeID() else { return false }
      cur = up as! AXUIElement
      guard dl.ok() else { return false }
      if attr(cur, kAXRoleAttribute) == "AXToolbar" { return true }
    }
    return false
  }
  let TEXTISH: Set<String> = ["AXTextField", "AXComboBox", "AXSearchField", "AXTextArea"]
  // The control at a point: its title, or what it says, up to two levels out (a label inside a button),
  // whether it's a text field in a toolbar, the app it's in and its identifier; and, for Computer Use's
  // check of a control by number, what's there and what holds it (chain: role, name and frame each).
  // (Out of time, it says so: set on what's returned, as a defer runs after the value is taken.)
  func control(at p: CGPoint) -> [String: Any] {
    let dl = Deadline(lookMs)
    var out = controlLook(at: p, dl)
    if dl.over { out["timeout"] = true }
    return out
  }
  func controlLook(at p: CGPoint, _ dl: Deadline) -> [String: Any] {
    var out: [String: Any] = ["title": "", "role": ""]
    var el: AXUIElement?
    guard dl.ok(), AXUIElementCopyElementAtPosition(system, Float(p.x), Float(p.y), &el) == .success, var e = el else { return out }
    let start = e
    var pid: pid_t = 0
    if AXUIElementGetPid(e, &pid) == .success, let running = NSRunningApplication(processIdentifier: pid) {
      if let app = running.bundleIdentifier { out["app"] = String(app.prefix(120)) }
      if let name = running.localizedName { out["appName"] = String(name.prefix(80)) }
    }
    var hit: AXUIElement? = nil
    for _ in 0..<3 {
      guard dl.ok() else { return out }
      let role0 = attr(e, kAXRoleAttribute) ?? ""
      // (A password field is a text field whose subrole says so: said as one, and its value never read.)
      guard dl.ok() else { return out }
      let secure = role0 == "AXSecureTextField" || (TEXTISH.contains(role0) && attr(e, kAXSubroleAttribute) == "AXSecureTextField")
      let role = secure ? "AXSecureTextField" : role0
      var title = ""
      for a in (secure ? [kAXTitleAttribute, kAXDescriptionAttribute] : [kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute]) {
        guard dl.ok() else { return out }
        if let s = attr(e, a), !s.trimmingCharacters(in: .whitespaces).isEmpty { title = s; break }
      }
      if !title.isEmpty && role != "AXStaticText" || ["AXButton", "AXLink", "AXMenuItem", "AXMenuButton", "AXCheckBox", "AXRadioButton", "AXPopUpButton"].contains(role) { out["title"] = String(title.prefix(80)); out["role"] = role; hit = e; break }
      var parent: CFTypeRef?
      guard dl.ok(), AXUIElementCopyAttributeValue(e, kAXParentAttribute as CFString, &parent) == .success, let up = parent, CFGetTypeID(up) == AXUIElementGetTypeID() else { out["title"] = String(title.prefix(80)); out["role"] = role; hit = e; break }
      e = up as! AXUIElement
    }
    if let h = hit, TEXTISH.contains(out["role"] as? String ?? "") {
      if dl.ok(), let id = attr(h, "AXIdentifier") ?? (dl.ok() ? attr(h, "AXDOMIdentifier") : nil), !id.isEmpty { out["identifier"] = String(id.prefix(120)) }
      if inToolbar(h, dl) { out["toolbar"] = true }
    }
    // (The chain with what's left: only when the look itself was quick, so the answer still comes
    // within the server's wait for it.)
    if dl.ok() && Date().timeIntervalSince(dl.start) < 0.12 { out["chain"] = chainAt(start) }
    return out
  }
  // What's at a point and what holds it, up to eight levels out: role, name and frame each, within a
  // tenth of a second of its own (a chain cut short only means a control by number isn't confirmed,
  // so it isn't pressed).
  func chainAt(_ start: AXUIElement) -> [[String: Any]] {
    let dl = Deadline(0.1)
    var chain: [[String: Any]] = []
    var cur = start
    for _ in 0..<8 {
      guard dl.ok() else { break }
      let role = attr(cur, kAXRoleAttribute) ?? ""
      var item: [String: Any] = ["role": role, "name": nameOf(cur, role, dl)]
      if let f = frameOf(cur, dl) { item["frame"] = f }
      chain.append(item)
      var parent: CFTypeRef?
      guard dl.ok(), AXUIElementCopyAttributeValue(cur, kAXParentAttribute as CFString, &parent) == .success, let up = parent, CFGetTypeID(up) == AXUIElementGetTypeID() else { break }
      cur = up as! AXUIElement
      if role == "AXWindow" { break }
    }
    return chain
  }
  // The name a control goes by, the same in the list and in the check: its title, what it describes
  // itself as, a text field's placeholder (never its value, which typing changes), another control's
  // value, else (a row, a cell) the first text inside it, two levels down at most.
  func nameOf(_ e: AXUIElement, _ role: String, _ dl: Deadline) -> String {
    for a in [kAXTitleAttribute, kAXDescriptionAttribute] {
      guard dl.ok() else { return "" }
      if let s = attr(e, a), !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return String(s.prefix(120)) }
    }
    if TEXTISH.contains(role) || role == "AXSecureTextField" {
      guard dl.ok() else { return "" }
      return String((attr(e, "AXPlaceholderValue") ?? "").prefix(120))
    }
    guard dl.ok() else { return "" }
    if let v = attr(e, kAXValueAttribute), !v.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return String(v.prefix(120)) }
    guard ["AXRow", "AXCell", "AXOutlineRow"].contains(role) else { return "" }
    var level = [e]
    for _ in 0..<2 {
      var next: [AXUIElement] = []
      for x in level.prefix(8) {
        var kids: CFTypeRef?
        guard dl.ok(), AXUIElementCopyAttributeValue(x, kAXChildrenAttribute as CFString, &kids) == .success, let list = kids as? [AXUIElement] else { continue }
        for k in list.prefix(8) {
          guard dl.ok() else { return "" }
          if attr(k, kAXRoleAttribute) == "AXStaticText" {
            guard dl.ok() else { return "" }
            if let v = attr(k, kAXValueAttribute), !v.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return String(v.prefix(120)) }
          }
          next.append(k)
        }
      }
      level = next
    }
    return ""
  }
  // A control's frame, in the desktop's points.
  func frameOf(_ e: AXUIElement, _ dl: Deadline) -> [String: Double]? {
    var p: CFTypeRef?
    var z: CFTypeRef?
    guard dl.ok(), AXUIElementCopyAttributeValue(e, kAXPositionAttribute as CFString, &p) == .success, let pv = p, CFGetTypeID(pv) == AXValueGetTypeID() else { return nil }
    guard dl.ok(), AXUIElementCopyAttributeValue(e, kAXSizeAttribute as CFString, &z) == .success, let zv = z, CFGetTypeID(zv) == AXValueGetTypeID() else { return nil }
    var pt = CGPoint.zero
    var sz = CGSize.zero
    guard AXValueGetValue(pv as! AXValue, .cgPoint, &pt), AXValueGetValue(zv as! AXValue, .cgSize, &sz) else { return nil }
    return ["x": Double(pt.x), "y": Double(pt.y), "width": Double(sz.width), "height": Double(sz.height)]
  }
  // The focused control: what it is, what's in it and where the cursor is (the secret check runs on
  // the field's contents, not only what was typed), whether it's in a toolbar, and the app in front.
  func focusInfo() -> [String: Any] {
    let dl = Deadline(lookMs)
    var out = focusLook(dl)
    if dl.over { out["timeout"] = true }
    return out
  }
  func focusLook(_ dl: Deadline) -> [String: Any] {
    var out: [String: Any] = ["front": NSWorkspace.shared.frontmostApplication?.bundleIdentifier ?? ""]
    var v: CFTypeRef?
    guard dl.ok(), AXUIElementCopyAttributeValue(system, kAXFocusedUIElementAttribute as CFString, &v) == .success, let f = v, CFGetTypeID(f) == AXUIElementGetTypeID() else { return out }
    let e = f as! AXUIElement
    guard dl.ok() else { return out }
    out["role"] = attr(e, kAXRoleAttribute) ?? ""
    guard dl.ok() else { return out }
    out["subrole"] = attr(e, kAXSubroleAttribute) ?? ""
    if out["subrole"] as? String == "AXSecureTextField" { out["secure"] = true; return out }
    for (k, a) in [("identifier", "AXIdentifier"), ("description", kAXDescriptionAttribute), ("title", kAXTitleAttribute), ("placeholder", "AXPlaceholderValue")] {
      guard dl.ok() else { return out }
      out[k] = String((attr(e, a) ?? "").prefix(120))
    }
    if (out["identifier"] as? String ?? "").isEmpty { guard dl.ok() else { return out }; out["identifier"] = String((attr(e, "AXDOMIdentifier") ?? "").prefix(120)) }
    if TEXTISH.contains(out["role"] as? String ?? ""), inToolbar(e, dl) { out["toolbar"] = true }
    guard dl.ok() else { return out }
    if let val = attr(e, kAXValueAttribute), val.utf16.count <= 4000 {
      out["value"] = val
      var r: CFTypeRef?
      if dl.ok(), AXUIElementCopyAttributeValue(e, kAXSelectedTextRangeAttribute as CFString, &r) == .success, let rv = r, CFGetTypeID(rv) == AXValueGetTypeID() {
        var range = CFRange()
        if AXValueGetValue(rv as! AXValue, .cfRange, &range) { out["sel"] = [range.location, range.length] }
      }
    }
    return out
  }
  // The front window's controls, for Computer Use's list ({"t":"elements"}): the app in front's
  // focused window, walked breadth first, what's on it and acted on or read (buttons, links, fields,
  // rows, text), each with its role, name, a short value (never a password field's), its state and
  // frame; at most 120, within four tenths of a second (cut short, it says so: timeout). Never Bridge
  // AI's own windows (the server lists none of them either).
  let listMs = 0.4
  let LISTED: Set<String> = ["AXButton", "AXLink", "AXTextField", "AXTextArea", "AXSearchField", "AXComboBox", "AXSecureTextField", "AXCheckBox", "AXRadioButton", "AXPopUpButton", "AXMenuButton", "AXMenuItem", "AXTab", "AXRow", "AXCell", "AXSlider", "AXIncrementor", "AXDisclosureTriangle", "AXSwitch", "AXDateField", "AXColorWell", "AXOutline", "AXList", "AXTable", "AXScrollArea", "AXStaticText", "AXHeading", "AXImage"]
  func elementsInfo() -> [String: Any] {
    let dl = Deadline(listMs)
    var out = elementsLook(dl)
    if dl.over { out["timeout"] = true }
    return out
  }
  func elementsLook(_ dl: Deadline) -> [String: Any] {
    var out: [String: Any] = ["elements": [[String: Any]]()]
    guard let front = NSWorkspace.shared.frontmostApplication else { return out }
    let bundle = front.bundleIdentifier ?? ""
    out["app"] = String(bundle.prefix(120))
    out["appName"] = String((front.localizedName ?? "").prefix(80))
    if bundle.hasPrefix("dev.bridge-ai.app") { return out }
    let app = AXUIElementCreateApplication(front.processIdentifier)
    AXUIElementSetMessagingTimeout(app, 0.1)
    var w: CFTypeRef?
    guard dl.ok(), AXUIElementCopyAttributeValue(app, kAXFocusedWindowAttribute as CFString, &w) == .success, let wv = w, CFGetTypeID(wv) == AXUIElementGetTypeID() else { return out }
    let win = wv as! AXUIElement
    var wi: [String: Any] = [:]
    guard dl.ok() else { return out }
    wi["title"] = String((attr(win, kAXTitleAttribute) ?? "").prefix(120))
    if let f = frameOf(win, dl) { wi["frame"] = f }
    out["window"] = wi
    var items: [[String: Any]] = []
    var queue: [AXUIElement] = [win]
    var seen = 0
    while !queue.isEmpty && items.count < 120 && seen < 2500 {
      guard dl.ok() else { break }
      let e = queue.removeFirst()
      seen += 1
      var kids: CFTypeRef?
      if dl.ok(), AXUIElementCopyAttributeValue(e, kAXChildrenAttribute as CFString, &kids) == .success, let list = kids as? [AXUIElement] { queue.append(contentsOf: list.prefix(200)) }
      if seen == 1 { continue }
      guard dl.ok() else { break }
      let role0 = attr(e, kAXRoleAttribute) ?? ""
      guard LISTED.contains(role0) else { continue }
      // (A password field is a text field whose subrole says so: listed as one, its value never read.)
      guard dl.ok() else { break }
      let secure = role0 == "AXSecureTextField" || (TEXTISH.contains(role0) && attr(e, kAXSubroleAttribute) == "AXSecureTextField")
      let role = secure ? "AXSecureTextField" : role0
      guard let f = frameOf(e, dl), f["width"] ?? 0 > 1, f["height"] ?? 0 > 1 else { continue }
      let name = nameOf(e, role, dl)
      // (Text, a heading or a picture with nothing to say: not worth a line.)
      if ["AXStaticText", "AXHeading", "AXImage", "AXCell"].contains(role) && name.isEmpty { continue }
      var item: [String: Any] = ["role": role, "name": name, "frame": f]
      if TEXTISH.contains(role) || secure {
        guard dl.ok() else { break }
        if !secure, let v = attr(e, kAXValueAttribute) { item["value"] = String(v.prefix(200)) }
        guard dl.ok() else { break }
        if let id = attr(e, "AXIdentifier"), !id.isEmpty { item["identifier"] = String(id.prefix(120)) }
        if inToolbar(e, dl) { item["toolbar"] = true }
      } else if ["AXCheckBox", "AXRadioButton", "AXSwitch"].contains(role) {
        var cv: CFTypeRef?
        if dl.ok(), AXUIElementCopyAttributeValue(e, kAXValueAttribute as CFString, &cv) == .success, let n = cv as? NSNumber { item["checked"] = n.intValue != 0 }
      } else if ["AXPopUpButton", "AXSlider", "AXComboBox"].contains(role) {
        guard dl.ok() else { break }
        if let v = attr(e, kAXValueAttribute) { item["value"] = String(v.prefix(200)) }
      }
      var b: CFTypeRef?
      if dl.ok(), AXUIElementCopyAttributeValue(e, kAXEnabledAttribute as CFString, &b) == .success, let on = b as? Bool, !on { item["enabled"] = false }
      var fo: CFTypeRef?
      if dl.ok(), AXUIElementCopyAttributeValue(e, kAXFocusedAttribute as CFString, &fo) == .success, let yes = fo as? Bool, yes { item["focused"] = true }
      var se: CFTypeRef?
      if dl.ok(), AXUIElementCopyAttributeValue(e, kAXSelectedAttribute as CFString, &se) == .success, let yes = se as? Bool, yes { item["selected"] = true }
      items.append(item)
    }
    out["elements"] = items
    return out
  }
  // The character a key types in the keyboard layout in use (no modifiers): ⌘ with the key that
  // types "v" is paste, wherever that key is.
  func charOf(_ code: Int, shift: Bool = false) -> String {
    guard let src = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue(), let raw = TISGetInputSourceProperty(src, kTISPropertyUnicodeKeyLayoutData) else { return code == 9 ? (shift ? "V" : "v") : "" }
    let data = Unmanaged<CFData>.fromOpaque(raw).takeUnretainedValue() as Data
    var dead: UInt32 = 0
    var chars = [UniChar](repeating: 0, count: 4)
    var n = 0
    let ok = data.withUnsafeBytes { (p: UnsafeRawBufferPointer) -> Bool in
      guard let layout = p.baseAddress?.assumingMemoryBound(to: UCKeyboardLayout.self) else { return false }
      return UCKeyTranslate(layout, UInt16(code), UInt16(kUCKeyActionDown), shift ? 2 : 0, UInt32(LMGetKbdType()), OptionBits(kUCKeyTranslateNoDeadKeysBit), &dead, 4, &n, &chars) == noErr
    }
    return ok && n > 0 ? String(utf16CodeUnits: chars, count: n) : ""
  }
  // (The keys that type "v", worked out on the main queue, where the keyboard layout may be read, as
  // it starts and each time the layout changes.)
  // And what each key types, unshifted and with shift, for an agent's key that types a character:
  // the server checks it as typing ({"t":"chars"}).
  var vKeys = Set<Int>([9])
  var keyChars: [String: [String]] = [:]
  let vLock = NSLock()
  func refreshV() {
    var keys = Set<Int>()
    var table: [String: [String]] = [:]
    for code in 0..<128 {
      let plain = charOf(code)
      if plain.lowercased() == "v" { keys.insert(code) }
      let shifted = charOf(code, shift: true)
      if plain.count == 1 || shifted.count == 1 { table[String(code)] = [plain, shifted] }
    }
    vLock.lock(); vKeys = keys.isEmpty ? [9] : keys; keyChars = table; vLock.unlock()
  }
  DispatchQueue.main.async { refreshV() }
  let layoutWatch = DistributedNotificationCenter.default().addObserver(forName: NSNotification.Name(kTISNotifySelectedKeyboardInputSourceChanged as String), object: nil, queue: .main) { _ in refreshV() }
  func act(_ d: [String: Any]) {
    let t = d["t"] as? String ?? ""
    let x = num(d, "x"), y = num(d, "y")
    let agent = (d["agent"] as? Bool) == true
    // (An agent's text, or its ⌘V, where a password goes: never. ⌘V: ⌘ with whichever key types "v"
    // in the layout in use; its code checked as the number it came as before it's an Int.)
    let rawKey = num(d, "k")
    let paste = t == "key" && (d["down"] as? Bool) == true && flags.contains(.maskCommand) && rawKey.isFinite && rawKey >= 0 && rawKey <= 127 && { vLock.lock(); defer { vLock.unlock() }; return vKeys.contains(Int(rawKey)) }()
    if agent && (t == "text" || paste) && secureNow() {
      say("{\"refused\":\"secure\"}")
      return
    }
    switch t {
    case "chars":
      let rawId = num(d, "id")
      let id = rawId.isFinite && rawId >= 0 && rawId < 1e9 ? Int(rawId) : 0
      vLock.lock(); let table = keyChars; vLock.unlock()
      let body = JSONSerialization.isValidJSONObject(["axid": id, "chars": table]) ? String(data: (try? JSONSerialization.data(withJSONObject: ["axid": id, "chars": table])) ?? Data(), encoding: .utf8) : nil
      say(body ?? "{\"axid\":\(id),\"chars\":null}")
    case "focus":
      let rawId = num(d, "id")
      let id = rawId.isFinite && rawId >= 0 && rawId < 1e9 ? Int(rawId) : 0
      let info = focusInfo()
      let body = String(data: (try? JSONSerialization.data(withJSONObject: info)) ?? Data("{}".utf8), encoding: .utf8) ?? "{}"
      say("{\"axid\":\(id),\"focus\":\(body)}")
    case "elements":
      let rawId = num(d, "id")
      let id = rawId.isFinite && rawId >= 0 && rawId < 1e9 ? Int(rawId) : 0
      var info = elementsInfo()
      info["axid"] = id
      let body = JSONSerialization.isValidJSONObject(info) ? String(data: (try? JSONSerialization.data(withJSONObject: info)) ?? Data(), encoding: .utf8) : nil
      say(body ?? "{\"axid\":\(id),\"elements\":[]}")
    case "ax":
      let rawId = num(d, "id")
      let id = rawId.isFinite && rawId >= 0 && rawId < 1e9 ? Int(rawId) : 0
      guard x.isFinite && y.isFinite else { say("{\"axid\":\(id),\"title\":\"\",\"role\":\"\"}"); break }
      var info = control(at: CGPoint(x: x, y: y))
      info["axid"] = id
      let body = JSONSerialization.isValidJSONObject(info) ? String(data: (try? JSONSerialization.data(withJSONObject: info)) ?? Data(), encoding: .utf8) : nil
      say(body ?? "{\"axid\":\(id),\"title\":\"\",\"role\":\"\"}")
    case "move":
      guard x.isFinite && y.isFinite else { break }
      let p = CGPoint(x: x, y: y)
      lastPos = p
      let b = buttons.min() ?? -1
      post(CGEvent(mouseEventSource: source, mouseType: b >= 0 ? drags[b] : .mouseMoved, mouseCursorPosition: p, mouseButton: b >= 0 ? cgButton[b] : .left))
    case "click", "drag":
      // (An agent's, whole, on this queue: nothing else comes between its down and its up.)
      let rawB = num(d, "b")
      let x2 = num(d, "x2"), y2 = num(d, "y2")
      guard x.isFinite && y.isFinite && rawB.isFinite, t == "click" || (x2.isFinite && y2.isFinite) else { break }
      let b = Int(max(0, min(2, rawB)))
      let a = CGPoint(x: x, y: y)
      let mouse = { (type: CGEventType, at: CGPoint, n: Int64) in
        let e = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: at, mouseButton: cgButton[b])
        e?.setIntegerValueField(.mouseEventClickState, value: n)
        e?.flags = flags
        post(e)
      }
      mouse(.mouseMoved, a, 0)
      usleep(30_000)
      if t == "click" {
        let rawN = num(d, "n")
        let n = rawN.isFinite ? Int(max(1, min(3, rawN))) : 1
        for i in 1...n {
          mouse(downs[b], a, Int64(i))
          usleep(40_000)
          mouse(ups[b], a, Int64(i))
          if i < n { usleep(70_000) }
        }
        lastPos = a
      } else {
        let z = CGPoint(x: x2, y: y2)
        mouse(downs[b], a, 1)
        usleep(80_000)
        for i in 1...10 {
          mouse(drags[b], CGPoint(x: a.x + (z.x - a.x) * CGFloat(i) / 10, y: a.y + (z.y - a.y) * CGFloat(i) / 10), 1)
          usleep(25_000)
        }
        mouse(ups[b], z, 1)
        lastPos = z
      }
    case "down", "up":
      guard x.isFinite && y.isFinite else { break }
      let rawB = num(d, "b")
      guard rawB.isFinite else { break }
      let b = Int(max(0, min(2, rawB)))
      let p = CGPoint(x: x, y: y)
      lastPos = p
      let e = CGEvent(mouseEventSource: source, mouseType: t == "down" ? downs[b] : ups[b], mouseCursorPosition: p, mouseButton: cgButton[b])
      if t == "down" {
        let at = Date().timeIntervalSince1970
        let again = lastClick.b == b && at - lastClick.at < NSEvent.doubleClickInterval && abs(lastClick.x - p.x) < 5 && abs(lastClick.y - p.y) < 5
        lastClick = (at, b, p.x, p.y, again ? lastClick.n + 1 : 1)
        buttons.insert(b)
      } else { buttons.remove(b) }
      e?.setIntegerValueField(.mouseEventClickState, value: lastClick.n)
      e?.flags = flags
      post(e)
    case "wheel":
      post(CGEvent(scrollWheelEvent2Source: source, units: .pixel, wheelCount: 2, wheel1: clamp32(-num(d, "dy")), wheel2: clamp32(-num(d, "dx")), wheel3: 0))
    case "key":
      let rawK = num(d, "k")
      guard rawK.isFinite, rawK >= 0, rawK <= 127 else { break }
      let k = Int(rawK)
      let down = (d["down"] as? Bool) ?? false
      if down { heldKeys.insert(k) } else { heldKeys.remove(k) }
      if modBits[k] != nil { recomputeFlags() }
      let e = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(k), keyDown: down)
      e?.flags = flags
      post(e)
    case "text":
      let units = Array((d["s"] as? String ?? "").replacingOccurrences(of: "\0", with: "").utf16)
      var i = 0
      while i < units.count {
        let chunk = Array(units[i..<min(units.count, i + 16)])
        for down in [true, false] {
          let e = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: down)
          e?.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: chunk)
          post(e)
        }
        i += 16
      }
    default: break
    }
  }
  // Someone at this Mac: anything not posted here.
  let kinds: [CGEventType] = [.mouseMoved, .leftMouseDown, .rightMouseDown, .otherMouseDown, .leftMouseDragged, .scrollWheel, .keyDown]
  let mask = kinds.reduce(CGEventMask(0)) { $0 | (CGEventMask(1) << CGEventMask($1.rawValue)) }
  let tap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly, eventsOfInterest: mask, callback: { _, type, event, _ in
    if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
      if let t = controlTap { CGEvent.tapEnable(tap: t, enable: true); if !CGEvent.tapIsEnabled(tap: t) { say("{\"watch\":false}") } }
      return Unmanaged.passUnretained(event)
    }
    if event.getIntegerValueField(.eventSourceUserData) != MARK && event.getIntegerValueField(.eventSourceUnixProcessID) == 0 {
      let t = now()
      // (Esc, from the keyboard itself: said each time, for Esc twice stopping an agent. Its code
      // only; no other key is ever named.)
      if type == .keyDown && event.getIntegerValueField(.keyboardEventKeycode) == 53 && event.getIntegerValueField(.keyboardEventAutorepeat) == 0 { lastLocalAt = t; say("{\"local\":\(t),\"esc\":true}") }
      else if t - lastLocalAt > 250 { lastLocalAt = t; say("{\"local\":\(t)}") }
    }
    return Unmanaged.passUnretained(event)
  }, userInfo: nil)
  controlTap = tap
  if let tap = tap {
    let loop = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
    CFRunLoopAddSource(CFRunLoopGetMain(), loop, .commonModes)
    CGEvent.tapEnable(tap: tap, enable: true)
  }
  var sigSources: [DispatchSourceSignal] = []
  for sig in [SIGTERM, SIGINT, SIGHUP] {
    signal(sig, SIG_IGN)
    let s = DispatchSource.makeSignalSource(signal: sig, queue: .main)
    s.setEventHandler { work.sync { releaseAll() }; exit(0) }
    s.resume()
    sigSources.append(s)
  }
  say(tap == nil ? "{\"ready\":true,\"watch\":false}" : "{\"ready\":true}")
  // Secure Input: said as it starts and as it changes (the watch hears no keys while it's on).
  var secureSaid: Bool? = nil
  let secureWatch = DispatchSource.makeTimerSource(queue: .main)
  secureWatch.schedule(deadline: .now(), repeating: 0.5)
  secureWatch.setEventHandler {
    let on = IsSecureEventInputEnabled()
    if on != secureSaid { secureSaid = on; say("{\"secure\":\(on)}") }
  }
  secureWatch.resume()
  Thread {
    while let line = readLine() {
      guard let data = line.data(using: .utf8), let d = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { continue }
      work.async { act(d) }
    }
    // Drain all queued actions and release any held keys/buttons on the main queue before exiting.
    work.sync {
      releaseAll()
      exit(0)
    }
  }.start()
  let parent = getppid()
  let watch = DispatchSource.makeTimerSource(queue: .main)
  watch.schedule(deadline: .now() + 1, repeating: 1)
  watch.setEventHandler { if getppid() != parent { work.sync { releaseAll() }; exit(0) } }
  watch.resume()
  _ = sigSources
  _ = secureWatch
  _ = layoutWatch
  NSApplication.shared.setActivationPolicy(.prohibited)
  NSApplication.shared.run()
  exit(0)
}
if args.count >= 2 && args[1] == "control" { control() }

guard args.count >= 4, args[1] == "hotkey", let code = UInt32(args[2]), let mods = UInt32(args[3]) else {
  FileHandle.standardError.write("usage: bridgekeys hotkey <keycode> <modifiers> | bridgekeys modifier fn|ralt | bridgekeys listen-access | bridgekeys listen-ask | bridgekeys front | bridgekeys context [--pid <pid>] | bridgekeys paste [--pid <pid>] | bridgekeys control-access | bridgekeys own-access | bridgekeys control\n".data(using: .utf8)!)
  exit(2)
}
// An app with no Dock icon or menu, so the key's events reach it.
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let signature: OSType = 0x4252_4b59 // "BRKY"
var held = false

func handle(_ kind: UInt32) {
  if kind == UInt32(kEventHotKeyPressed) {
    if held { return } // a repeat, or a press already told
    held = true
    say("{\"down\":\(now()),\(front())}")
  } else if kind == UInt32(kEventHotKeyReleased) {
    if !held { return }
    held = false
    say("{\"up\":\(now())}")
  }
}

var specs = [
  EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed)),
  EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyReleased)),
]
InstallEventHandler(GetApplicationEventTarget(), { _, event, _ -> OSStatus in
  guard let event = event else { return OSStatus(eventNotHandledErr) }
  var id = EventHotKeyID()
  let got = GetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil, MemoryLayout<EventHotKeyID>.size, nil, &id)
  if got != noErr || id.signature != signature { return OSStatus(eventNotHandledErr) }
  handle(GetEventKind(event))
  return noErr
}, specs.count, &specs, nil, nil)

if macOSHas(code, mods) { say("{\"error\":\"taken\",\"by\":\"macOS\"}"); exit(1) }
var ref: EventHotKeyRef?
let status = RegisterEventHotKey(code, mods, EventHotKeyID(signature: signature, id: 1), GetApplicationEventTarget(), 0, &ref)
if status == OSStatus(eventHotKeyExistsErr) { say("{\"error\":\"taken\"}"); exit(1) }
if status != noErr { say("{\"error\":\"failed\",\"status\":\(status)}"); exit(1) }
say("{\"ready\":true}")

// The event the key makes, for "press" and "release" on stdin.
func inject(_ kind: Int) {
  var event: EventRef?
  guard CreateEvent(nil, OSType(kEventClassKeyboard), UInt32(kind), 0, EventAttributes(kEventAttributeNone), &event) == noErr, let e = event else { return }
  var id = EventHotKeyID(signature: signature, id: 1)
  SetEventParameter(e, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), MemoryLayout<EventHotKeyID>.size, &id)
  SendEventToEventTarget(e, GetApplicationEventTarget())
  ReleaseEvent(e)
}
Thread {
  while let line = readLine() {
    let cmd = line.trimmingCharacters(in: .whitespaces)
    DispatchQueue.main.async {
      if cmd == "press" { inject(kEventHotKeyPressed) } else if cmd == "release" { inject(kEventHotKeyReleased) }
    }
  }
  exit(0) // stdin closed
}.start()

let parent = getppid()
let watch = DispatchSource.makeTimerSource(queue: .main)
watch.schedule(deadline: .now() + 1, repeating: 1)
watch.setEventHandler { if getppid() != parent { exit(0) } }
watch.resume()
app.run()
