// bridgescreen: Bridge AI Screen, the only part of Bridge AI that macOS lets see the screen and use
// the keyboard and mouse (Screen & System Audio Recording, Accessibility, Input Monitoring). It's an
// app of its own inside Bridge AI (Contents/Helpers/Bridge AI Screen.app, bundle id
// dev.bridge-ai.app.screen), so macOS lists it and asks about it apart from Bridge AI, and it runs as
// its own "responsible process": macOS gives a program the permissions of the app responsible for
// it, and every agent Bridge AI starts is Bridge AI's, not this helper's. So an agent (and anything it
// starts: a script, a daemon, osascript) has none of what you allow here; only Bridge AI's own
// features, which come through this helper, do.
//
// What it does: starts Bridge AI's own tools that need those permissions (native/bridgekeys,
// native/callwatch, native/bridgecapture, and macOS's screencapture for a part of the screen you drag
// out), as its own children, so macOS counts them as Bridge AI Screen's, and passes what they read and
// write to the app over its stdin and stdout. Nothing else: it runs no other program, opens no
// socket, and takes nothing from the command line.
//
// Who it answers: only the Bridge AI app that started it, over the pipes it was started with.
//   - It makes itself its own responsible process as it starts (macOS's
//     responsibility_spawnattrs_setdisclaim, which Chromium, LLDB and Qt Creator use for the same
//     reason): run again in place with that set. If that can't be done on this macOS, it says
//     {"t":"error","error":"not-own"} and exits, rather than run with Bridge AI's permissions.
//   - Built for release (scripts/calltap.js --release), it then checks the process that started it:
//     the Bridge AI app itself (its bundle id, the same certificate as this helper, by its code
//     signature, not its name), and one macOS has as an app that finished launching. A program
//     running Bridge AI's own executable as Node (ELECTRON_RUN_AS_NODE, which the server needs) is
//     never that: it never starts as an app. Anything else gets {"t":"error","error":"parent"}.
//   - It exits when that process goes, or when its stdin closes.
//   A build of your own from a clone (no --release) leaves the parent check out
//   (BRIDGESCREEN_ANY_PARENT), as native/bridgesign's does, and takes the tools' folder from
//   BRIDGESCREEN_TOOLS (the tests' stand-ins).
//
// Its words, one JSON object a line each way. Binary data is base64 ("b").
//   it says   {"t":"ready","pid":…,"own":true,"how":"exec"|"child"|"already","version":"…"}
//   status    -> {"t":"status","screen":…,"accessibility":…,"listen":…,"post":…}  (only looks)
//   ask       {"t":"ask","what":"screen"|"accessibility"|"listen"|"post"} -> {"t":"asked","what":…,"allowed":…}
//             macOS's own question, named Bridge AI Screen (the first time; then its answer)
//   spawn     {"t":"spawn","ch":n,"tool":"bridgekeys"|"callwatch"|"bridgecapture"|"screencapture","args":[…]}
//             -> {"t":"spawned","ch":n,"pid":p} or {"t":"spawn-error","ch":n,"error":"…"}
//             then {"t":"out","ch":n,"b":…}, {"t":"err","ch":n,"b":…} and last {"t":"exit","ch":n,"code":c,"signal":s}
//   in / eof  {"t":"in","ch":n,"b":…} to its stdin; {"t":"eof","ch":n} closes it
//   kill      {"t":"kill","ch":n,"sig":"SIGTERM"|"SIGINT"|"SIGHUP"|"SIGKILL"}
//   ping      {"t":"ping","n":…} -> {"t":"pong","n":…}
// Anything it doesn't take: {"t":"bad","why":"…"}. screencapture is only ever the picker you drag
// on (-i), into one file; the rest of macOS's screencapture (the whole screen, at once) isn't taken.
//   swiftc -O -target arm64-apple-macos14.0 native/bridgescreen.swift -o "Bridge AI Screen"
//   (scripts/calltap.js builds it for both chips and puts it in its app, with native/bridgescreen.plist)
import AppKit
import CryptoKit
import Darwin
import Foundation
import Security

let VERSION = "1"
let TOOLS = ["bridgekeys", "callwatch", "bridgecapture"]
let SCREENCAPTURE = "/usr/sbin/screencapture"
let MAX_CHILDREN = 32
let MAX_LINE = 4 * 1024 * 1024
let env = ProcessInfo.processInfo.environment

signal(SIGPIPE, SIG_IGN)

// ---------- saying things ----------
let outLock = NSLock()
func writeAll(_ fd: Int32, _ data: Data) -> Bool {
  data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) -> Bool in
    guard var p = raw.baseAddress else { return true }
    var left = raw.count
    while left > 0 {
      let n = write(fd, p, left)
      if n < 0 { if errno == EINTR { continue }; return false }
      p += n
      left -= n
    }
    return true
  }
}
func say(_ obj: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: obj, options: [.withoutEscapingSlashes, .sortedKeys]) else { return }
  outLock.lock()
  let ok = writeAll(1, data + Data([0x0a]))
  outLock.unlock()
  // Nobody reading: the app is gone.
  if !ok { finish(0) }
}
func fail(_ error: String, _ code: Int32) -> Never {
  say(["t": "error", "error": error])
  exit(code)
}

// ---------- its own responsible process ----------
// libquarantine's responsibility calls, looked up as the program runs (they're in every macOS since
// 10.14, with no header in the SDK): who macOS counts as responsible for a process, and the spawn
// setting that makes a new program its own.
typealias Disclaim = @convention(c) (UnsafeMutablePointer<posix_spawnattr_t?>, Int32) -> Int32
typealias Responsible = @convention(c) (pid_t) -> pid_t
let libquarantine = dlopen("/usr/lib/system/libquarantine.dylib", RTLD_NOW)
let disclaimFn: Disclaim? = dlsym(libquarantine ?? dlopen(nil, RTLD_NOW), "responsibility_spawnattrs_setdisclaim").map { unsafeBitCast($0, to: Disclaim.self) }
let responsibleFn: Responsible? = dlsym(libquarantine ?? dlopen(nil, RTLD_NOW), "responsibility_get_pid_responsible_for_pid").map { unsafeBitCast($0, to: Responsible.self) }
func responsibleFor(_ pid: pid_t) -> pid_t? {
  guard let f = responsibleFn else { return nil }
  let r = f(pid)
  return r > 0 ? r : nil
}
func isOwn() -> Bool {
  #if BRIDGESCREEN_ANY_PARENT
  // (The tests' macOS, where it counts as its own only once run again in place (exec), only as a
  // child of its own (child), or never: BRIDGESCREEN_TEST_OWN.)
  let stage = env["BRIDGESCREEN_STAGE"] ?? ""
  switch env["BRIDGESCREEN_TEST_OWN"] {
  case "never": return false
  case "exec": return stage == "exec" || stage == "child"
  case "child": return stage == "child"
  default: break
  }
  #endif
  return responsibleFor(getpid()) == getpid()
}
func cStrings(_ list: [String]) -> [UnsafeMutablePointer<CChar>?] { list.map { strdup($0) } + [nil] }
// This program again, with what it was given (stdin, stdout and stderr; nothing else), its own
// responsible process. exec: in place (the same process, so the app's pipes and its parent stay as
// they are); otherwise a child, which this one waits for. Returns only when it couldn't.
func respawn(exec inPlace: Bool, stage: String) -> pid_t? {
  guard let disclaim = disclaimFn else { return nil }
  var attr: posix_spawnattr_t?
  posix_spawnattr_init(&attr)
  defer { posix_spawnattr_destroy(&attr) }
  var flags = Int32(POSIX_SPAWN_CLOEXEC_DEFAULT | POSIX_SPAWN_SETSIGDEF | POSIX_SPAWN_SETSIGMASK)
  if inPlace { flags |= Int32(POSIX_SPAWN_SETEXEC) }
  posix_spawnattr_setflags(&attr, Int16(flags))
  var none = sigset_t()
  sigemptyset(&none)
  posix_spawnattr_setsigmask(&attr, &none)
  var all = sigset_t()
  sigfillset(&all)
  posix_spawnattr_setsigdefault(&attr, &all)
  if disclaim(&attr, 1) != 0 { return nil }
  var acts: posix_spawn_file_actions_t?
  posix_spawn_file_actions_init(&acts)
  defer { posix_spawn_file_actions_destroy(&acts) }
  for fd: Int32 in [0, 1, 2] { posix_spawn_file_actions_addinherit_np(&acts, fd) }
  let me = Bundle.main.executablePath ?? CommandLine.arguments[0]
  var argv = cStrings([me])
  var envp = cStrings(env.filter { $0.key != "BRIDGESCREEN_STAGE" }.map { "\($0.key)=\($0.value)" } + ["BRIDGESCREEN_STAGE=\(stage)"])
  defer { for p in argv { free(p) }; for p in envp { free(p) } }
  var pid: pid_t = 0
  let r = posix_spawn(&pid, me, &acts, &attr, &argv, &envp)
  return r == 0 ? pid : nil
}
// As it starts: "already" (macOS counts it as its own already), "exec" (run again in place), "child"
// (a child of its own, its own, with this one passing on its exit). Never runs on as Bridge AI's.
func becomeOwn() -> String {
  let stage = env["BRIDGESCREEN_STAGE"] ?? ""
  if isOwn() { return stage == "exec" ? "exec" : stage == "child" ? "child" : "already" }
  if stage == "child" { fail("not-own", 3) }
  if stage == "" { _ = respawn(exec: true, stage: "exec") } // returns only when it couldn't
  // In place didn't make it its own here: a child that is, and this one waits for it, passing on
  // what stops it and its exit.
  guard let child = respawn(exec: false, stage: "child") else { fail("not-own", 3) }
  for sig in [SIGTERM, SIGINT, SIGHUP] {
    signal(sig, SIG_IGN)
    let src = DispatchSource.makeSignalSource(signal: sig, queue: .main)
    src.setEventHandler { kill(child, sig) }
    src.resume()
    relayed.append(src)
  }
  // (The parent's own watch: it goes when the app does, and the child, which watches this one, too.)
  let parent = getppid()
  let watch = DispatchSource.makeTimerSource(queue: .main)
  watch.schedule(deadline: .now() + 1, repeating: 1)
  watch.setEventHandler { if getppid() != parent { kill(child, SIGTERM) } }
  watch.resume()
  relayed.append(watch)
  DispatchQueue.global().async {
    var status: Int32 = 0
    while waitpid(child, &status, 0) < 0 && errno == EINTR {}
    let sig = status & 0x7f
    exit(sig == 0 ? (status >> 8) & 0xff : 128 + sig)
  }
  dispatchMain()
}
var relayed: [DispatchSourceProtocol] = []

// ---------- who started it ----------
// This helper's own bundle id is the app's with ".screen" after it (dev.bridge-ai.app.screen; the
// smoke test's build, dev.bridge-ai.smoke.screen): the app's is what's left.
func appId() -> String? {
  guard let mine = Bundle.main.bundleIdentifier, mine.hasSuffix(".screen") else { return nil }
  return String(mine.dropLast(".screen".count))
}
// The certificate this helper is signed with (its leaf's SHA-1, as a code requirement takes it), or
// nil when it's signed ad hoc (no certificate).
func ownLeaf() -> String? {
  var me: SecCode?
  guard SecCodeCopySelf([], &me) == errSecSuccess, let me = me else { return nil }
  var st: SecStaticCode?
  guard SecCodeCopyStaticCode(me, [], &st) == errSecSuccess, let st = st else { return nil }
  var info: CFDictionary?
  guard SecCodeCopySigningInformation(st, SecCSFlags(rawValue: kSecCSSigningInformation), &info) == errSecSuccess,
        let d = info as? [String: Any], let certs = d[kSecCodeInfoCertificates as String] as? [SecCertificate], let leaf = certs.first else { return nil }
  return Insecure.SHA1.hash(data: SecCertificateCopyData(leaf) as Data).map { String(format: "%02x", $0) }.joined()
}
// The app this helper is inside (…/Bridge AI.app for …/Bridge AI.app/Contents/Helpers/Bridge AI Screen.app).
func containingApp() -> URL? {
  let b = Bundle.main.bundleURL.standardizedFileURL
  let helpers = b.deletingLastPathComponent()
  guard helpers.lastPathComponent == "Helpers", helpers.deletingLastPathComponent().lastPathComponent == "Contents" else { return nil }
  return helpers.deletingLastPathComponent().deletingLastPathComponent()
}
func requirement(_ text: String) -> SecRequirement? {
  var r: SecRequirement?
  return SecRequirementCreateWithString(text as CFString, [], &r) == errSecSuccess ? r : nil
}
// Whether pid is the Bridge AI app: its code signature holds and is the app's (its bundle id, signed
// with this helper's own certificate; signed ad hoc, the app this helper is inside, as it is on disk),
// and macOS has it as that app, finished launching (a program that only runs the app's executable
// never is).
func isTheApp(_ pid: pid_t) -> Bool {
  guard pid > 1, let id = appId() else { return false }
  var code: SecCode?
  guard SecCodeCopyGuestWithAttributes(nil, [kSecGuestAttributePid: NSNumber(value: pid)] as CFDictionary, [], &code) == errSecSuccess, let code = code else { return false }
  if let leaf = ownLeaf() {
    guard let req = requirement("identifier \"\(id)\" and certificate leaf = H\"\(leaf)\"") else { return false }
    if SecCodeCheckValidity(code, SecCSFlags(rawValue: kSecCSStrictValidate), req) != errSecSuccess { return false }
  } else {
    // Ad hoc (a build of your own, from a clone): no certificate to hold it to, only the app this
    // helper is inside, as signed (its designated requirement is its own code's hash).
    guard let app = containingApp() else { return false }
    var st: SecStaticCode?
    guard SecStaticCodeCreateWithPath(app as CFURL, [], &st) == errSecSuccess, let st = st else { return false }
    var dr: SecRequirement?
    guard SecCodeCopyDesignatedRequirement(st, [], &dr) == errSecSuccess, let dr = dr else { return false }
    if SecCodeCheckValidity(code, SecCSFlags(rawValue: kSecCSStrictValidate), dr) != errSecSuccess { return false }
    guard let idReq = requirement("identifier \"\(id)\""), SecCodeCheckValidity(code, [], idReq) == errSecSuccess else { return false }
  }
  guard let running = NSRunningApplication(processIdentifier: pid) else { return false }
  return running.bundleIdentifier == id && running.isFinishedLaunching
}
// The app that started it: its parent, or (as the child it had to start to be its own) its
// grandparent, the child's parent being this same helper. nil when it isn't the app.
func startedBy() -> pid_t? {
  let parent = getppid()
  #if BRIDGESCREEN_ANY_PARENT
  return parent
  #else
  if env["BRIDGESCREEN_STAGE"] == "child" {
    // The parent must be this helper itself (its code, as signed), and its parent the app.
    var me: SecCode?
    var meStatic: SecStaticCode?
    var pcode: SecCode?
    guard SecCodeCopySelf([], &me) == errSecSuccess, let me = me, SecCodeCopyStaticCode(me, [], &meStatic) == errSecSuccess, let ms = meStatic,
          SecCodeCopyGuestWithAttributes(nil, [kSecGuestAttributePid: NSNumber(value: parent)] as CFDictionary, [], &pcode) == errSecSuccess, let pcode = pcode else { return nil }
    var dr: SecRequirement?
    guard SecCodeCopyDesignatedRequirement(ms, [], &dr) == errSecSuccess, let dr = dr, SecCodeCheckValidity(pcode, SecCSFlags(rawValue: kSecCSStrictValidate), dr) == errSecSuccess else { return nil }
    var info = kinfo_proc()
    var size = MemoryLayout<kinfo_proc>.stride
    var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, parent]
    guard sysctl(&mib, 4, &info, &size, nil, 0) == 0 else { return nil }
    let grand = info.kp_eproc.e_ppid
    return isTheApp(grand) ? grand : nil
  }
  return isTheApp(parent) ? parent : nil
  #endif
}

// ---------- the tools ----------
// Where Bridge AI's own tools are: in the app, its copy's native/bin (Contents/Resources/app-root/
// native/bin); built from a clone, beside this helper's app (native/bin).
func toolsDir() -> URL {
  #if BRIDGESCREEN_ANY_PARENT
  if let d = env["BRIDGESCREEN_TOOLS"], !d.isEmpty { return URL(fileURLWithPath: d) }
  #endif
  if let app = containingApp() { return app.appendingPathComponent("Contents/Resources/app-root/native/bin") }
  return Bundle.main.bundleURL.deletingLastPathComponent()
}
// A tool's file, signed as this helper is (the same certificate) when this helper has one: a file
// changed in the app since it was built (or put there in its place) is never run as Bridge AI Screen.
// macOS's own screencapture: Apple's.
func signedRight(_ path: String, apple: Bool) -> Bool {
  #if BRIDGESCREEN_ANY_PARENT
  return true
  #else
  var st: SecStaticCode?
  guard SecStaticCodeCreateWithPath(URL(fileURLWithPath: path) as CFURL, [], &st) == errSecSuccess, let st = st else { return false }
  let text: String
  if apple { text = "anchor apple" } else if let leaf = ownLeaf() { text = "certificate leaf = H\"\(leaf)\"" } else { return true }
  guard let req = requirement(text) else { return false }
  return SecStaticCodeCheckValidity(st, SecCSFlags(rawValue: kSecCSStrictValidate | kSecCSCheckAllArchitectures), req) == errSecSuccess
  #endif
}
// screencapture only as the picker you drag on: -i, with -x (no sound), -o (no window shadow) or -r
// (not scaled) beside it, into one .png named last. Anything else (the whole screen at once, a window
// by id, the clipboard) is refused.
func screencaptureArgsOk(_ args: [String]) -> Bool {
  guard args.count >= 2, args.contains("-i"), let file = args.last, file.hasPrefix("/"), file.lowercased().hasSuffix(".png"), !file.contains("\0") else { return false }
  return args.dropLast().allSatisfy { ["-i", "-x", "-o", "-r"].contains($0) }
}
func resolveTool(_ name: String, _ args: [String]) -> (String?, String?) {
  if name == "screencapture" {
    if !screencaptureArgsOk(args) { return (nil, "screencapture is only the picker you drag on (-i), into one .png") }
    if !signedRight(SCREENCAPTURE, apple: true) { return (nil, "macOS's screencapture isn't Apple's") }
    return (SCREENCAPTURE, nil)
  }
  guard TOOLS.contains(name) else { return (nil, "not one of Bridge AI's tools") }
  let path = toolsDir().appendingPathComponent(name).path
  var isDir: ObjCBool = false
  guard FileManager.default.fileExists(atPath: path, isDirectory: &isDir), !isDir.boolValue, FileManager.default.isExecutableFile(atPath: path) else { return (nil, "\(name) isn't in this build") }
  if !signedRight(path, apple: false) { return (nil, "\(name) isn't signed as Bridge AI") }
  return (path, nil)
}

// ---------- the children ----------
final class Child {
  let ch: Int
  let proc = Process()
  let stdin = Pipe(), stdout = Pipe(), stderr = Pipe()
  // Its stdin written on a queue of its own: a tool that's slow to read never holds up the rest
  // (nor its own output, which it may be waiting to write).
  let inQueue = DispatchQueue(label: "bridgescreen.in")
  var outDone = false, errDone = false, exited = false, told = false
  init(ch: Int) { self.ch = ch }
}
let queue = DispatchQueue(label: "bridgescreen")
var children: [Int: Child] = [:]
// What a tool is started with: where you are and the language, nothing else of the app's.
func childEnv() -> [String: String] {
  var out = ["PATH": "/usr/bin:/bin:/usr/sbin:/sbin"]
  for k in ["HOME", "TMPDIR", "LANG", "USER", "LOGNAME", "__CF_USER_TEXT_ENCODING"] { if let v = env[k] { out[k] = v } }
  for (k, v) in env where k.hasPrefix("LC_") { out[k] = v }
  return out
}
// Once its output has all been said and it has exited: its exit, then it's forgotten.
func maybeDone(_ c: Child) {
  guard c.outDone && c.errDone && c.exited && !c.told else { return }
  c.told = true
  let reason = c.proc.terminationReason
  let status = c.proc.terminationStatus
  say(["t": "exit", "ch": c.ch, "code": reason == .exit ? Int(status) : NSNull(), "signal": reason == .uncaughtSignal ? signalName(status) : NSNull()])
  children[c.ch] = nil
}
let SIGNALS: [String: Int32] = ["SIGTERM": SIGTERM, "SIGINT": SIGINT, "SIGHUP": SIGHUP, "SIGKILL": SIGKILL]
func signalName(_ n: Int32) -> String { SIGNALS.first { $0.value == n }?.key ?? "SIG\(n)" }
func spawnTool(_ ch: Int, _ tool: String, _ args: [String]) {
  if children[ch] != nil { return say(["t": "spawn-error", "ch": ch, "error": "that channel is in use"]) }
  if children.count >= MAX_CHILDREN { return say(["t": "spawn-error", "ch": ch, "error": "too many at once"]) }
  if args.count > 64 || args.contains(where: { $0.utf8.count > 4096 || $0.contains("\0") }) { return say(["t": "spawn-error", "ch": ch, "error": "arguments too long"]) }
  let (path, why) = resolveTool(tool, args)
  guard let file = path else { return say(["t": "spawn-error", "ch": ch, "error": why ?? "refused"]) }
  let c = Child(ch: ch)
  c.proc.executableURL = URL(fileURLWithPath: file)
  c.proc.arguments = args
  c.proc.environment = childEnv()
  c.proc.currentDirectoryURL = URL(fileURLWithPath: "/")
  c.proc.standardInput = c.stdin
  c.proc.standardOutput = c.stdout
  c.proc.standardError = c.stderr
  let pass = { (h: FileHandle, kind: String, done: @escaping () -> Void) in
    h.readabilityHandler = { fh in
      let d = fh.availableData
      if d.isEmpty { fh.readabilityHandler = nil }
      queue.async {
        if d.isEmpty { done(); maybeDone(c); return }
        say(["t": kind, "ch": ch, "b": d.base64EncodedString()])
      }
    }
  }
  pass(c.stdout.fileHandleForReading, "out") { c.outDone = true }
  pass(c.stderr.fileHandleForReading, "err") { c.errDone = true }
  c.proc.terminationHandler = { _ in queue.async { c.exited = true; maybeDone(c) } }
  do { try c.proc.run() } catch {
    c.stdout.fileHandleForReading.readabilityHandler = nil
    c.stderr.fileHandleForReading.readabilityHandler = nil
    return say(["t": "spawn-error", "ch": ch, "error": "couldn't start \(tool): \(error.localizedDescription)"])
  }
  // (The ends that are the child's now, closed here, so its end of each is the only one.)
  try? c.stdin.fileHandleForReading.close()
  try? c.stdout.fileHandleForWriting.close()
  try? c.stderr.fileHandleForWriting.close()
  children[ch] = c
  say(["t": "spawned", "ch": ch, "pid": Int(c.proc.processIdentifier)])
}

// ---------- what it's asked ----------
func status() -> [String: Any] {
  #if BRIDGESCREEN_ANY_PARENT
  // (The tests' answers, so they never look at this Mac's own: BRIDGESCREEN_TEST_STATUS=screen,listen.)
  if let s = env["BRIDGESCREEN_TEST_STATUS"] {
    let on = Set(s.split(separator: ",").map(String.init))
    return ["t": "status", "screen": on.contains("screen"), "accessibility": on.contains("accessibility"), "listen": on.contains("listen"), "post": on.contains("post")]
  }
  #endif
  return ["t": "status", "screen": CGPreflightScreenCaptureAccess(), "accessibility": AXIsProcessTrusted(), "listen": CGPreflightListenEventAccess(), "post": CGPreflightPostEventAccess()]
}
func ask(_ what: String) -> Bool? {
  #if BRIDGESCREEN_ANY_PARENT
  if env["BRIDGESCREEN_TEST_STATUS"] != nil { return (status()[what] as? Bool) ?? false }
  #endif
  switch what {
  case "screen": return CGRequestScreenCaptureAccess()
  case "accessibility": return AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary)
  case "listen": return CGRequestListenEventAccess()
  case "post": return CGRequestPostEventAccess()
  default: return nil
  }
}
func handle(_ m: [String: Any]) {
  let t = m["t"] as? String ?? ""
  let ch = (m["ch"] as? NSNumber)?.intValue ?? 0
  let chOk = ch > 0 && ch < Int(Int32.max)
  switch t {
  case "ping": say(["t": "pong", "n": m["n"] ?? NSNull()])
  case "status": say(status())
  case "ask":
    let what = m["what"] as? String ?? ""
    guard let allowed = ask(what) else { return say(["t": "bad", "why": "ask what?"]) }
    say(["t": "asked", "what": what, "allowed": allowed])
  case "spawn":
    guard chOk, let tool = m["tool"] as? String else { return say(["t": "bad", "why": "spawn needs ch and tool"]) }
    let args = (m["args"] as? [Any] ?? []).compactMap { $0 as? String }
    if args.count != (m["args"] as? [Any] ?? []).count { return say(["t": "spawn-error", "ch": ch, "error": "arguments are text"]) }
    spawnTool(ch, tool, args)
  case "in":
    guard chOk, let c = children[ch], let b = m["b"] as? String, let d = Data(base64Encoded: b) else { return }
    let fh = c.stdin.fileHandleForWriting
    c.inQueue.async { if !writeAll(fh.fileDescriptor, d) { try? fh.close() } }
  case "eof":
    guard chOk, let c = children[ch] else { return }
    c.inQueue.async { try? c.stdin.fileHandleForWriting.close() }
  case "kill":
    guard chOk, let c = children[ch], let sig = SIGNALS[m["sig"] as? String ?? "SIGTERM"] else { return }
    kill(c.proc.processIdentifier, sig)
  default: say(["t": "bad", "why": "unknown: \(t.prefix(40))"])
  }
}
func finish(_ code: Int32) -> Never {
  for c in children.values where c.proc.isRunning { kill(c.proc.processIdentifier, SIGTERM) }
  exit(code)
}

// ---------- start ----------
let how = becomeOwn()
if !isOwn() { fail("not-own", 3) }
guard let app = startedBy() else { fail("parent", 2) }
// Gone with the app: its exit (the process source), and in case that's missed, a look each second.
let appGone = DispatchSource.makeProcessSource(identifier: app, eventMask: .exit, queue: queue)
appGone.setEventHandler { finish(0) }
appGone.resume()
let appWatch = DispatchSource.makeTimerSource(queue: queue)
let firstParent = getppid()
appWatch.schedule(deadline: .now() + 1, repeating: 1)
appWatch.setEventHandler { if getppid() != firstParent || kill(app, 0) != 0 { finish(0) } }
appWatch.resume()
for sig in [SIGTERM, SIGINT, SIGHUP] {
  signal(sig, SIG_IGN)
  let src = DispatchSource.makeSignalSource(signal: sig, queue: queue)
  src.setEventHandler { finish(0) }
  src.resume()
  relayed.append(src)
}

say(["t": "ready", "pid": Int(getpid()), "own": true, "how": how, "version": VERSION])
var pending = Data()
FileHandle.standardInput.readabilityHandler = { fh in
  let d = fh.availableData
  if d.isEmpty { fh.readabilityHandler = nil }
  queue.async {
    if d.isEmpty { finish(0) }
    pending.append(d)
    while let nl = pending.firstIndex(of: 0x0a) {
      let line = pending.subdata(in: pending.startIndex..<nl)
      pending.removeSubrange(pending.startIndex...nl)
      if line.isEmpty { continue }
      guard let j = try? JSONSerialization.jsonObject(with: line) as? [String: Any] else { say(["t": "bad", "why": "not JSON"]); continue }
      handle(j)
    }
    if pending.count > MAX_LINE { say(["t": "bad", "why": "line too long"]); pending.removeAll() }
  }
}
dispatchMain()
