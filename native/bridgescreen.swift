// bridgescreen: Bridge AI Screen, the only part of Bridge AI that macOS lets see the screen and use
// the keyboard and mouse (Screen & System Audio Recording, Accessibility, Input Monitoring). It's an
// app of its own inside Bridge AI (Contents/Helpers/Bridge AI Screen.app, bundle id
// dev.bridge-ai.app.screen), so macOS lists it and asks about it apart from Bridge AI, and it runs as
// its own "responsible process": macOS gives a program the permissions of the app responsible for
// it, and every agent Bridge AI starts is Bridge AI's, not this helper's. So an agent (and anything it
// starts: a script, a daemon, osascript) has none of what you allow here; only Bridge AI's own
// features, which come through this helper, do.
//
// What it does: starts Bridge AI's own tools that need those permissions (bridgekeys, callwatch,
// bridgecapture, which are inside this helper's own app, under its seal; and macOS's screencapture for
// a part of the screen you drag out), as its own children, so macOS counts them as Bridge AI Screen's,
// and passes what they read and write to the app over its stdin and stdout. Nothing else: it runs no
// other program, opens no socket, and takes nothing from the command line but --probe and --ask
// (below).
//
// A probe (--probe, which this helper starts of itself when the app asks: probe, diag): this program
// again, a new process that is its own responsible process, which says what macOS lets Bridge AI
// Screen do now and exits; it answers nobody and runs nothing. It's started suspended and checked to be
// this very program (the code hash this helper had as it started, its name, and with a certificate
// this helper's own) before it runs, as the tools are; one that isn't is never asked, and the app is
// told it wasn't taken. macOS gives a running app a permission
// turned on in System Settings after it started only once it's started again (it says so: Quit &
// Reopen), so the running helper can say no while the switch is on; a new process says what's so.
// The app then starts the helper again by itself (desktop/screenhelper.js status).
//
// Asking through LaunchServices (--ask <what>, which this helper starts of itself when the app asks:
// ask): System Settings lists an app under Screen & System Audio Recording, Accessibility and Input
// Monitoring by what LaunchServices knows of it, and this helper is started by the app, not by
// LaunchServices. So for macOS's question it opens itself as an app (NSWorkspace, a new instance of
// Bridge AI Screen.app, which registers it with LaunchServices), and that instance asks macOS once, as
// Bridge AI Screen, and exits within seconds; it answers nobody and runs nothing. Only when that can't
// be opened does the running helper ask itself, as before. Before it opens anything, its app at that
// place is checked to be this very one (strictly, nested code too, against its own code hash): one
// changed or put there since isn't opened, and the ask is refused. Once in 30 seconds for each. Whether
// it has one already is a probe's answer, never the running process's first one. Built for release,
// an --ask instance asks only when LaunchServices started it (its parent launchd), from inside Bridge
// AI (Contents/Helpers), its app still as sealed; anything else is refused and asks nothing. A test
// build with made-up answers never opens anything (BRIDGESCREEN_TEST_LISTED says what it would have
// opened; BRIDGESCREEN_TEST_ASKGATE=1 holds an --ask instance to the release's parent check).
//
// Who it answers: only the Bridge AI app that started it, over the pipes it was started with.
//   - It makes itself its own responsible process as it starts (macOS's
//     responsibility_spawnattrs_setdisclaim, which Chromium, Firefox, LLDB and Qt Creator use for the
//     same reason): run again in place with that set (else as a child of its own). If macOS still
//     doesn't count it as its own, it says {"t":"error","error":"not-own"} and exits, rather than run
//     with Bridge AI's permissions.
//   - Its stdin and stdout must be the two ends of local sockets with one and the same process at the
//     other end (the kernel's LOCAL_PEERTOKEN), as the app's pipes to a program it starts are; a FIFO,
//     a file or anyone else's socket is refused ({"t":"error","error":"parent"}). Built for release
//     (scripts/calltap.js --release), that process must be the Bridge AI app itself, checked by its
//     audit token: its code signature (its bundle id, the same certificate as this helper) and
//     macOS having it running as that app, finished launching. A program running Bridge AI's own
//     executable as Node (ELECTRON_RUN_AS_NODE, which the server needs) never is.
//   - The app's first line names the process it started as this helper ({"t":"hello","pid":…});
//     nothing is said or done before it, and it must come within 10 seconds. The app writes it only to
//     the helper it started, so a program of another kind the app runs can't stand in for it.
//   - Built for release, it runs only from inside Bridge AI (Contents/Helpers), checks its own app
//     against its seal as it starts (its tools too), and pins each tool's code hash then; a tool is
//     started suspended, its running code checked against that (its name, that hash, the helper's own
//     certificate), and only then let go, so a file changed or swapped in between is never run.
//   - It exits when the app goes, or when its stdin closes.
//   A build of your own from a clone (no --release) leaves the check of the app out
//   (BRIDGESCREEN_ANY_PARENT), as native/bridgesign's does, and may take the tools' folder from
//   BRIDGESCREEN_TOOLS (the tests' stand-ins).
//
// Its words, one JSON object a line each way. Binary data is base64 ("b").
//   hello     {"t":"hello","pid":…} first -> {"t":"ready","pid":…,"own":true,"how":"exec"|"child"|"already","version":"…",
//             "responsible":…,"bundle":"…","id":"…","team":"…"} (who macOS counts as responsible, where it runs from, as what)
//   status    -> {"t":"status","screen":…,"accessibility":…,"listen":…,"post":…}  (only looks)
//   probe     -> {"t":"probe","screen":…,"accessibility":…,"listen":…,"post":…,"pid":…,"responsible":…,"how":…}: a new
//             process's answer (--probe, above), or {"t":"probe","error":"…"}
//   diag      -> {"t":"diag", its own ready fields, "status":{…} (its own look), "probe":{…} (a new process's), "errors":[…]
//             (what it couldn't start lately)}, for Settings › Permissions › Diagnose Bridge AI Screen
//   auth      {"t":"auth","reason":"…"} -> {"t":"authed","ok":…,"why":"unavailable"|"cancelled"|"declined"|"no answer"|null}
//             Touch ID or the login password (LocalAuthentication, deviceOwnerAuthentication), asked as
//             Bridge AI Screen: what clicks and keys a program posts can't give. The test build's
//             answer is made up (BRIDGESCREEN_TEST_AUTH=yes|none; anything else no), never asked.
//   ask       {"t":"ask","what":"screen"|"accessibility"|"listen"|"post"} -> {"t":"asked","what":…,"allowed":…}
//             macOS's own question, named Bridge AI Screen (the first time; then its answer)
//   spawn     {"t":"spawn","ch":n,"tool":"bridgekeys"|"callwatch"|"bridgecapture"|"screencapture","args":[…]}
//             -> {"t":"spawned","ch":n,"pid":p} or {"t":"spawn-error","ch":n,"error":"…"}
//             then {"t":"out","ch":n,"b":…}, {"t":"err","ch":n,"b":…} and last {"t":"exit","ch":n,"code":c,"signal":s}
//   in / eof  {"t":"in","ch":n,"b":…} to its stdin; {"t":"eof","ch":n} closes it
//   kill      {"t":"kill","ch":n,"sig":"SIGTERM"|"SIGINT"|"SIGHUP"|"SIGKILL"}
//   ping      {"t":"ping","n":…} -> {"t":"pong","n":…}
//   kept      -> {"t":"kept","v":"…"|null}: what the app last kept here (its sealed state: the hand-over,
//             control from your devices), so a copy of the app's own file put back can't undo it
//   keep      {"t":"keep","v":"…"} (8 KB at most) -> {"t":"stored","ok":true|false}
//             A release build keeps it in the login keychain, an item of Bridge AI Screen's own whose
//             access list names only Bridge AI Screen for every right (helperOnlyAccess): no other
//             program reads, changes or deletes it without macOS asking, and Bridge AI Screen answers
//             only the Bridge AI app. A test build keeps it in a file
//             (BRIDGESCREEN_TEST_KEPT) or for this run only, and never touches a keychain.
// Anything it doesn't take: {"t":"bad","why":"…"}. screencapture is only ever the picker you drag
// on (-i), into one file; the rest of macOS's screencapture (the whole screen, at once) isn't taken.
//   swiftc -O -target arm64-apple-macos14.0 native/bridgescreen.swift -o "Bridge AI Screen"
//   (scripts/calltap.js builds it for both chips and puts it in its app, with native/bridgescreen.plist)
import AppKit
import CryptoKit
import Darwin
import Foundation
import LocalAuthentication
import ScreenCaptureKit
import Security

let VERSION = "2"
let TOOLS = ["bridgekeys", "callwatch", "bridgecapture"]
let SCREENCAPTURE = "/usr/sbin/screencapture"
let MAX_CHILDREN = 32
let MAX_LINE = 4 * 1024 * 1024
let env = ProcessInfo.processInfo.environment
let PROBE = CommandLine.arguments.count == 2 && CommandLine.arguments[1] == "--probe"
let ASKS = ["screen", "accessibility", "listen", "post"]
// --ask <what>: macOS's question for one of them, as Bridge AI Screen opened through LaunchServices.
let ASK: String? = CommandLine.arguments.count == 3 && CommandLine.arguments[1] == "--ask" && ASKS.contains(CommandLine.arguments[2]) ? CommandLine.arguments[2] : nil
// This helper's own code hash and identifier as it started (set below, once it's its own): a probe and
// its own app are held to them.
var selfCdhash: String? = nil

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
  var argv = cStrings(PROBE ? [me, "--probe"] : ASK.map { [me, "--ask", $0] } ?? [me])
  var envp = cStrings(env.filter { $0.key != "BRIDGESCREEN_STAGE" }.map { "\($0.key)=\($0.value)" } + ["BRIDGESCREEN_STAGE=\(stage)"])
  defer { for p in argv { free(p) }; for p in envp { free(p) } }
  var pid: pid_t = 0
  let r = posix_spawn(&pid, me, &acts, &attr, &argv, &envp)
  return r == 0 ? pid : nil
}
// What this helper is held to: its name, the code hash it had as it started, and with a certificate,
// its own (a probe, and its own app before LaunchServices opens it).
func selfRequirement() -> SecRequirement? {
  guard let id = Bundle.main.bundleIdentifier, let h = selfCdhash else { return nil }
  var text = "identifier \"\(id)\" and cdhash H\"\(h)\""
  if let leaf = ownLeaf() { text += " and certificate leaf = H\"\(leaf)\"" }
  return requirement(text)
}
// Whether the process (started suspended) is this very program.
func isMe(_ pid: pid_t) -> Bool {
  guard let req = selfRequirement() else { return false }
  var code: SecCode?
  guard SecCodeCopyGuestWithAttributes(nil, [kSecGuestAttributePid: NSNumber(value: pid)] as CFDictionary, [], &code) == errSecSuccess, let code = code else { return false }
  return SecCodeCheckValidity(code, SecCSFlags(rawValue: kSecCSStrictValidate), req) == errSecSuccess
}
// Whether its app at its place is this very one, as sealed (every file, nested code too): the slice
// that runs here held to the code hash this helper started with (each slice has its own), and every
// slice to the app's seal.
func bundleIsMe() -> Bool {
  guard let req = selfRequirement() else { return false }
  var st: SecStaticCode?
  guard SecStaticCodeCreateWithPath(Bundle.main.bundleURL as CFURL, [], &st) == errSecSuccess, let st = st else { return false }
  guard SecStaticCodeCheckValidity(st, SecCSFlags(rawValue: kSecCSStrictValidate | kSecCSCheckAllArchitectures | kSecCSCheckNestedCode), nil) == errSecSuccess else { return false }
  return SecStaticCodeCheckValidity(st, SecCSFlags(rawValue: kSecCSStrictValidate | kSecCSCheckNestedCode), req) == errSecSuccess
}
// A probe (--probe): this program again as a new process, its own responsible process (disclaimed
// as it's started), its stdout read for its one line, within a few seconds. Its answer, or why not.
func probeNow() -> [String: Any] {
  guard let disclaim = disclaimFn else { return ["error": "macOS has no way here to start it as its own"] }
  var fds: [Int32] = [0, 0]
  guard pipe(&fds) == 0 else { return ["error": "no pipe"] }
  var attr: posix_spawnattr_t?
  posix_spawnattr_init(&attr)
  defer { posix_spawnattr_destroy(&attr) }
  posix_spawnattr_setflags(&attr, Int16(POSIX_SPAWN_CLOEXEC_DEFAULT | POSIX_SPAWN_SETSIGDEF | POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_START_SUSPENDED))
  var none = sigset_t()
  sigemptyset(&none)
  posix_spawnattr_setsigmask(&attr, &none)
  var all = sigset_t()
  sigfillset(&all)
  posix_spawnattr_setsigdefault(&attr, &all)
  if disclaim(&attr, 1) != 0 { close(fds[0]); close(fds[1]); return ["error": "couldn't start it as its own"] }
  var acts: posix_spawn_file_actions_t?
  posix_spawn_file_actions_init(&acts)
  defer { posix_spawn_file_actions_destroy(&acts) }
  posix_spawn_file_actions_addopen(&acts, 0, "/dev/null", O_RDONLY, 0)
  posix_spawn_file_actions_adddup2(&acts, fds[1], 1)
  posix_spawn_file_actions_addopen(&acts, 2, "/dev/null", O_WRONLY, 0)
  let me = Bundle.main.executablePath ?? CommandLine.arguments[0]
  var argv = cStrings([me, "--probe"])
  var envp = cStrings(env.filter { $0.key != "BRIDGESCREEN_STAGE" }.map { "\($0.key)=\($0.value)" })
  defer { for p in argv { free(p) }; for p in envp { free(p) } }
  var pid: pid_t = 0
  let r = posix_spawn(&pid, me, &acts, &attr, &argv, &envp)
  close(fds[1])
  if r != 0 { close(fds[0]); return ["error": "couldn't start (\(r))"] }
  // (Started suspended: let go only once it's this very program.)
  if !isMe(pid) {
    kill(pid, SIGKILL)
    var gone: Int32 = 0
    while waitpid(pid, &gone, 0) < 0 && errno == EINTR {}
    close(fds[0])
    noteError("a probe wasn't Bridge AI Screen's own program, so it wasn't asked")
    return ["error": "changed"]
  }
  kill(pid, SIGCONT)
  var out = Data()
  var buf = [UInt8](repeating: 0, count: 4096)
  let end = Date().addingTimeInterval(4)
  while out.count < 65536 {
    let left = end.timeIntervalSinceNow
    if left <= 0 { break }
    var pfd = pollfd(fd: fds[0], events: Int16(POLLIN), revents: 0)
    if poll(&pfd, 1, Int32(left * 1000)) <= 0 { break }
    let n = read(fds[0], &buf, buf.count)
    if n <= 0 { break }
    out.append(contentsOf: buf[0..<n])
  }
  close(fds[0])
  var st: Int32 = 0
  if waitpid(pid, &st, WNOHANG) == 0 { kill(pid, SIGKILL); while waitpid(pid, &st, 0) < 0 && errno == EINTR {} }
  guard let line = String(data: out, encoding: .utf8)?.split(separator: "\n").last,
        let j = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any] else { return ["error": "it didn't answer"] }
  var o = j
  o.removeValue(forKey: "t")
  return o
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


// ---------- who it answers ----------
// This helper's own bundle id is the app's with ".screen" after it (dev.bridge-ai.app.screen; the
// smoke test's build, dev.bridge-ai.smoke.screen): the app's is what's left.
func appId() -> String? {
  guard let mine = Bundle.main.bundleIdentifier, mine.hasSuffix(".screen") else { return nil }
  return String(mine.dropLast(".screen".count))
}
func ownStatic() -> SecStaticCode? {
  var me: SecCode?
  guard SecCodeCopySelf([], &me) == errSecSuccess, let me = me else { return nil }
  var st: SecStaticCode?
  return SecCodeCopyStaticCode(me, [], &st) == errSecSuccess ? st : nil
}
// The certificate this helper is signed with (its leaf's SHA-1, as a code requirement takes it), or
// nil when it's signed ad hoc (no certificate).
func ownLeaf() -> String? {
  guard let st = ownStatic() else { return nil }
  var info: CFDictionary?
  guard SecCodeCopySigningInformation(st, SecCSFlags(rawValue: kSecCSSigningInformation), &info) == errSecSuccess,
        let d = info as? [String: Any], let certs = d[kSecCodeInfoCertificates as String] as? [SecCertificate], let leaf = certs.first else { return nil }
  return Insecure.SHA1.hash(data: SecCertificateCopyData(leaf) as Data).map { String(format: "%02x", $0) }.joined()
}
// Its team, as its signature says (nil when signed ad hoc).
func ownTeam() -> String? {
  guard let st = ownStatic() else { return nil }
  var info: CFDictionary?
  guard SecCodeCopySigningInformation(st, SecCSFlags(rawValue: kSecCSSigningInformation), &info) == errSecSuccess,
        let d = info as? [String: Any] else { return nil }
  return d[kSecCodeInfoTeamIdentifier as String] as? String
}
// Who it is, as macOS sees it: its pid, who macOS counts as responsible for it (itself, once it's its
// own), how it became so, where it runs from, its bundle id and team.
func identity(_ how: String) -> [String: Any] {
  var o: [String: Any] = ["pid": Int(getpid()), "how": how, "bundle": Bundle.main.bundlePath, "id": Bundle.main.bundleIdentifier ?? "none"]
  if let r = responsibleFor(getpid()) { o["responsible"] = Int(r) }
  if let t = ownTeam() { o["team"] = t }
  return o
}
// What it couldn't start lately (the last ten), for diag.
var recentErrors: [String] = []
func noteError(_ s: String) {
  recentErrors.append("\(ISO8601DateFormatter().string(from: Date())) \(s.prefix(200))")
  if recentErrors.count > 10 { recentErrors.removeFirst(recentErrors.count - 10) }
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
// Who is at the other end of fd, as the kernel says: its audit token (LOCAL_PEERTOKEN), only for a
// local socket (a pipe, a FIFO or a file has no other end that can be asked). The app's pipes to a
// program it starts are such sockets, with the app at the other end.
func peerToken(_ fd: Int32) -> audit_token_t? {
  var st = stat()
  guard fstat(fd, &st) == 0, (st.st_mode & S_IFMT) == S_IFSOCK else { return nil }
  var family = sockaddr_storage()
  var flen = socklen_t(MemoryLayout<sockaddr_storage>.size)
  let local = withUnsafeMutablePointer(to: &family) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(fd, $0, &flen) } }
  guard local == 0, family.ss_family == sa_family_t(AF_UNIX) else { return nil }
  var tok = audit_token_t()
  var len = socklen_t(MemoryLayout<audit_token_t>.size)
  return getsockopt(fd, SOL_LOCAL, LOCAL_PEERTOKEN, &tok, &len) == 0 ? tok : nil
}
func pidOf(_ t: audit_token_t) -> pid_t { pid_t(bitPattern: t.val.5) }
func same(_ a: audit_token_t, _ b: audit_token_t) -> Bool {
  withUnsafeBytes(of: a) { x in withUnsafeBytes(of: b) { y in x.elementsEqual(y) } }
}
// The process holding that audit token, as code: by its token (pid and pid version together), so a
// process that ended and whose pid came round again is never taken for it.
func codeOf(_ t: audit_token_t) -> SecCode? {
  var token = t
  let data = Data(bytes: &token, count: MemoryLayout<audit_token_t>.size)
  var code: SecCode?
  return SecCodeCopyGuestWithAttributes(nil, [kSecGuestAttributeAudit: data] as CFDictionary, [], &code) == errSecSuccess ? code : nil
}
// Whether the process with that token is the Bridge AI app: its code signature holds and is the
// app's (its bundle id, signed with this helper's own certificate; signed ad hoc, the app this helper
// is inside, as signed), and macOS has it as that app, finished launching (a program that only runs
// the app's executable never is).
func isTheApp(_ t: audit_token_t) -> Bool {
  let pid = pidOf(t)
  guard pid > 1, let id = appId(), let code = codeOf(t) else { return false }
  if let leaf = ownLeaf() {
    guard let req = requirement("identifier \"\(id)\" and certificate leaf = H\"\(leaf)\"") else { return false }
    if SecCodeCheckValidity(code, SecCSFlags(rawValue: kSecCSStrictValidate), req) != errSecSuccess { return false }
  } else {
    // Ad hoc: no certificate to hold it to, only the app this helper is inside, as signed (its
    // designated requirement is its own code's hash).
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
// Who it answers: the process at the other end of both its stdin and its stdout, the same one, and
// (built for release) the Bridge AI app. A FIFO, a file, or a socket of anyone else's is refused, so a
// program that starts this helper with ends of its own can't talk to it, even as a child of the app.
func answering() -> audit_token_t? {
  guard let a = peerToken(0), let b = peerToken(1), same(a, b) else { return nil }
  #if BRIDGESCREEN_ANY_PARENT
  return a
  #else
  return isTheApp(a) ? a : nil
  #endif
}
// The app said, first of all, which process it started as this helper (its pid: this one, or, as
// the child this one had to start to be its own, its parent, this same helper). Only the app writes
// to this helper's stdin, and it writes that only to the helper it started: a program of another
// kind the app started (whose stdin the app writes to as well) never gets that line with its own pid.
func helloOk(_ m: [String: Any]) -> Bool {
  guard m["t"] as? String == "hello", let pid = (m["pid"] as? NSNumber)?.int32Value else { return false }
  if pid == getpid() { return true }
  return env["BRIDGESCREEN_STAGE"] == "child" && pid == getppid() && parentIsMe()
}
// (As the child stage: its parent is this helper itself, its code as signed.)
func parentIsMe() -> Bool {
  guard let ms = ownStatic() else { return false }
  var dr: SecRequirement?
  var pcode: SecCode?
  guard SecCodeCopyDesignatedRequirement(ms, [], &dr) == errSecSuccess, let dr = dr,
        SecCodeCopyGuestWithAttributes(nil, [kSecGuestAttributePid: NSNumber(value: getppid())] as CFDictionary, [], &pcode) == errSecSuccess, let pcode = pcode else { return false }
  return SecCodeCheckValidity(pcode, SecCSFlags(rawValue: kSecCSStrictValidate), dr) == errSecSuccess
}

// ---------- the tools ----------
// Bridge AI's own tools are inside this helper's app (Contents/MacOS: bridgekeys, callwatch,
// bridgecapture), under its seal, signed with it (sign.js) and with its entitlements (none). Built for
// release it runs only from inside Bridge AI (Contents/Helpers). The test build may take another
// folder (BRIDGESCREEN_TOOLS: the tests' stand-ins).
func toolsDir() -> URL {
  #if BRIDGESCREEN_ANY_PARENT
  if let d = env["BRIDGESCREEN_TOOLS"], !d.isEmpty { return URL(fileURLWithPath: d) }
  #endif
  return Bundle.main.bundleURL.appendingPathComponent("Contents/MacOS")
}
// Each tool's code hash (cdhash) as this helper found it when it started, after checking its own app
// still matches its seal (every file, the tools in it too): a tool is run only if the program it
// becomes is that code, checked after it's started and before it runs (below). A file changed or put
// in its place since is never run as Bridge AI Screen's. nil: not in this build.
var pinned: [String: String] = [:]
func cdhash(_ st: SecStaticCode) -> String? {
  var info: CFDictionary?
  guard SecCodeCopySigningInformation(st, [], &info) == errSecSuccess, let d = info as? [String: Any], let u = d[kSecCodeInfoUnique as String] as? Data else { return nil }
  return u.map { String(format: "%02x", $0) }.joined()
}
func pinTools() -> String? {
  var checkSeal = true
  #if BRIDGESCREEN_ANY_PARENT
  checkSeal = env["BRIDGESCREEN_TOOLS"] == nil
  if env["BRIDGESCREEN_TOOLS"] != nil && env["BRIDGESCREEN_TEST_PIN"] != "1" { return nil } // (the stand-ins are scripts)
  #else
  if containingApp() == nil { return "not-in-app" }
  #endif
  if checkSeal, let me = ownStatic() {
    let flags = SecCSFlags(rawValue: kSecCSStrictValidate | kSecCSCheckAllArchitectures | kSecCSCheckNestedCode)
    if SecStaticCodeCheckValidity(me, flags, nil) != errSecSuccess { return "changed" }
  }
  for name in TOOLS {
    let url = toolsDir().appendingPathComponent(name)
    var st: SecStaticCode?
    guard FileManager.default.isExecutableFile(atPath: url.path), SecStaticCodeCreateWithPath(url as CFURL, [], &st) == errSecSuccess, let st = st else { continue }
    if let h = cdhash(st) { pinned[name] = h }
  }
  return nil
}
var pinning = true
// The requirement a started tool's code must meet: its name, the code pinned for it (and with a
// certificate, this helper's own). macOS's screencapture: Apple's.
func toolRequirement(_ name: String) -> SecRequirement? {
  if name == "screencapture" { return requirement("anchor apple and identifier \"com.apple.screencapture\"") }
  guard let h = pinned[name] else { return nil }
  var text = "identifier \"\(name)\" and cdhash H\"\(h)\""
  if let leaf = ownLeaf() { text += " and certificate leaf = H\"\(leaf)\"" }
  return requirement(text)
}
// screencapture only as the picker you drag on: -i, with -x (no sound), -o (no window shadow) or -r
// (not scaled) beside it, into one .png named last. Anything else (the whole screen at once, a window
// by id, the clipboard) is refused.
func screencaptureArgsOk(_ args: [String]) -> Bool {
  guard args.count >= 2, args.contains("-i"), let file = args.last, file.hasPrefix("/"), file.lowercased().hasSuffix(".png"), !file.contains("\0"), !file.split(separator: "/").contains("..") else { return false }
  return args.dropLast().allSatisfy { ["-i", "-x", "-o", "-r"].contains($0) }
}
func resolveTool(_ name: String, _ args: [String]) -> (String?, String?) {
  if name == "screencapture" {
    if !screencaptureArgsOk(args) { return (nil, "screencapture is only the picker you drag on (-i), into one .png") }
    return (SCREENCAPTURE, nil)
  }
  guard TOOLS.contains(name) else { return (nil, "not one of Bridge AI's tools") }
  let path = toolsDir().appendingPathComponent(name).path
  var isDir: ObjCBool = false
  guard FileManager.default.fileExists(atPath: path, isDirectory: &isDir), !isDir.boolValue, FileManager.default.isExecutableFile(atPath: path) else { return (nil, "\(name) isn't in this build") }
  if pinning && pinned[name] == nil { return (nil, "\(name) isn't in this build") }
  return (path, nil)
}

// ---------- the children ----------
final class Child {
  let ch: Int
  var pid: pid_t = 0
  var inFd: Int32 = -1, outFd: Int32 = -1, errFd: Int32 = -1
  // Its stdin written on a queue of its own: a tool that's slow to read never holds up the rest
  // (nor its own output, which it may be waiting to write).
  let inQueue = DispatchQueue(label: "bridgescreen.in")
  var outDone = false, errDone = false, exited = false, told = false
  var status: Int32 = 0
  var sources: [DispatchSourceProtocol] = []
  init(ch: Int) { self.ch = ch }
}
let queue = DispatchQueue(label: "bridgescreen")
var children: [Int: Child] = [:]
// What a tool is started with: where you are and the language, nothing else of the app's.
func childEnv() -> [String] {
  var out = ["PATH": "/usr/bin:/bin:/usr/sbin:/sbin"]
  for k in ["HOME", "TMPDIR", "LANG", "USER", "LOGNAME", "__CF_USER_TEXT_ENCODING"] { if let v = env[k] { out[k] = v } }
  for (k, v) in env where k.hasPrefix("LC_") { out[k] = v }
  return out.map { "\($0.key)=\($0.value)" }
}
func closeIn(_ c: Child) {
  c.inQueue.async {
    if c.inFd >= 0 { close(c.inFd); c.inFd = -1 }
  }
}
// Once its output has all been said and it has exited: its exit, then it's forgotten.
func maybeDone(_ c: Child) {
  guard c.outDone && c.errDone && c.exited && !c.told else { return }
  c.told = true
  closeIn(c)
  let sig = c.status & 0x7f
  say(["t": "exit", "ch": c.ch, "code": sig == 0 ? Int((c.status >> 8) & 0xff) : NSNull(), "signal": sig == 0 ? NSNull() : signalName(sig)])
  for s in c.sources { s.cancel() }
  children[c.ch] = nil
}
let SIGNALS: [String: Int32] = ["SIGTERM": SIGTERM, "SIGINT": SIGINT, "SIGHUP": SIGHUP, "SIGKILL": SIGKILL]
func signalName(_ n: Int32) -> String { SIGNALS.first { $0.value == n }?.key ?? "SIG\(n)" }
// Started suspended (it runs nothing of its own yet), its running code checked against the tool's
// requirement (by its pid, which can't be another's: it's this helper's child, not yet waited for),
// then let go; or killed, unrun.
func startChecked(_ file: String, _ tool: String, _ args: [String]) -> (Child?, String?) {
  var inP: [Int32] = [-1, -1], outP: [Int32] = [-1, -1], errP: [Int32] = [-1, -1]
  // (Its stdin a socket pair, not a pipe: bridgekeys checks who's at the other end by the socket's
  // audit token, which is this helper, the program around it.)
  guard socketpair(AF_UNIX, SOCK_STREAM, 0, &inP) == 0, pipe(&outP) == 0, pipe(&errP) == 0 else { return (nil, "no pipes") }
  for fd in [inP[1], outP[0], errP[0]] { _ = fcntl(fd, F_SETFD, FD_CLOEXEC) }
  var attr: posix_spawnattr_t?
  posix_spawnattr_init(&attr)
  defer { posix_spawnattr_destroy(&attr) }
  posix_spawnattr_setflags(&attr, Int16(POSIX_SPAWN_CLOEXEC_DEFAULT | POSIX_SPAWN_SETSIGDEF | POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_START_SUSPENDED))
  var none = sigset_t()
  sigemptyset(&none)
  posix_spawnattr_setsigmask(&attr, &none)
  var all = sigset_t()
  sigfillset(&all)
  posix_spawnattr_setsigdefault(&attr, &all)
  var acts: posix_spawn_file_actions_t?
  posix_spawn_file_actions_init(&acts)
  defer { posix_spawn_file_actions_destroy(&acts) }
  posix_spawn_file_actions_adddup2(&acts, inP[0], 0)
  posix_spawn_file_actions_adddup2(&acts, outP[1], 1)
  posix_spawn_file_actions_adddup2(&acts, errP[1], 2)
  posix_spawn_file_actions_addchdir_np(&acts, "/")
  var argv = cStrings([file] + args)
  var envp = cStrings(childEnv())
  defer { for p in argv { free(p) }; for p in envp { free(p) } }
  var pid: pid_t = 0
  let r = posix_spawn(&pid, file, &acts, &attr, &argv, &envp)
  for fd in [inP[0], outP[1], errP[1]] { close(fd) }
  if r != 0 { for fd in [inP[1], outP[0], errP[0]] { close(fd) }; return (nil, "couldn't start \(tool): \(String(cString: strerror(r)))") }
  var ok = !pinning
  if pinning, let req = toolRequirement(tool) {
    var code: SecCode?
    if SecCodeCopyGuestWithAttributes(nil, [kSecGuestAttributePid: NSNumber(value: pid)] as CFDictionary, [], &code) == errSecSuccess, let code = code {
      ok = SecCodeCheckValidity(code, SecCSFlags(rawValue: kSecCSStrictValidate), req) == errSecSuccess
    }
  }
  if !ok {
    kill(pid, SIGKILL)
    var st: Int32 = 0
    while waitpid(pid, &st, 0) < 0 && errno == EINTR {}
    for fd in [inP[1], outP[0], errP[0]] { close(fd) }
    return (nil, "\(tool) isn't the program built with Bridge AI Screen")
  }
  let c = Child(ch: 0)
  c.pid = pid
  c.inFd = inP[1]
  c.outFd = outP[0]
  c.errFd = errP[0]
  kill(pid, SIGCONT)
  return (c, nil)
}
func spawnTool(_ ch: Int, _ tool: String, _ args: [String]) {
  if children[ch] != nil { return say(["t": "spawn-error", "ch": ch, "error": "that channel is in use"]) }
  if children.count >= MAX_CHILDREN { return say(["t": "spawn-error", "ch": ch, "error": "too many at once"]) }
  if args.count > 64 || args.contains(where: { $0.utf8.count > 4096 || $0.contains("\0") }) { return say(["t": "spawn-error", "ch": ch, "error": "arguments too long"]) }
  let (path, why) = resolveTool(tool, args)
  guard let file = path else { noteError("\(tool): \(why ?? "refused")"); return say(["t": "spawn-error", "ch": ch, "error": why ?? "refused"]) }
  let (started, err) = startChecked(file, tool, args)
  guard let s = started else { noteError("\(tool): \(err ?? "refused")"); return say(["t": "spawn-error", "ch": ch, "error": err ?? "refused"]) }
  let c = Child(ch: ch)
  c.pid = s.pid; c.inFd = s.inFd; c.outFd = s.outFd; c.errFd = s.errFd
  children[ch] = c
  say(["t": "spawned", "ch": ch, "pid": Int(c.pid)])
  for (fd, kind) in [(c.outFd, "out"), (c.errFd, "err")] {
    let src = DispatchSource.makeReadSource(fileDescriptor: fd, queue: queue)
    var buf = [UInt8](repeating: 0, count: 65536)
    src.setEventHandler {
      let n = read(fd, &buf, buf.count)
      if n > 0 { say(["t": kind, "ch": ch, "b": Data(buf[0..<n]).base64EncodedString()]); return }
      if n < 0 && (errno == EINTR || errno == EAGAIN) { return }
      src.cancel()
      if kind == "out" { c.outDone = true } else { c.errDone = true }
      maybeDone(c)
    }
    src.setCancelHandler { close(fd) }
    src.resume()
    c.sources.append(src)
  }
  let exitSrc = DispatchSource.makeProcessSource(identifier: c.pid, eventMask: .exit, queue: queue)
  exitSrc.setEventHandler {
    var st: Int32 = 0
    var r: pid_t = -1
    repeat { r = waitpid(c.pid, &st, WNOHANG) } while r < 0 && errno == EINTR
    if r == 0 { return }
    exitSrc.cancel()
    c.status = st
    c.exited = true
    maybeDone(c)
  }
  exitSrc.resume()
  c.sources.append(exitSrc)
}
// A signal to a tool: only while it hasn't been waited for (its pid is still this helper's child's).
func signalChild(_ c: Child, _ sig: Int32) { if !c.exited && c.pid > 0 { kill(c.pid, sig) } }

// ---------- what it's asked ----------
#if BRIDGESCREEN_ANY_PARENT
// (The tests' answers, so they never look at this Mac's own: BRIDGESCREEN_TEST_STATUS=screen,listen;
// or BRIDGESCREEN_TEST_STATUS_FILE, read once a process, as a running app keeps macOS's first answer.)
var testSeen: Set<String>? = nil
func testStatus() -> Set<String>? {
  if let s = testSeen { return s }
  if let f = env["BRIDGESCREEN_TEST_STATUS_FILE"] {
    let text = (try? String(contentsOfFile: f, encoding: .utf8)) ?? ""
    testSeen = Set(text.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: ",").map(String.init))
    return testSeen
  }
  if let s = env["BRIDGESCREEN_TEST_STATUS"] { return Set(s.split(separator: ",").map(String.init)) }
  return nil
}
#endif
func status() -> [String: Any] {
  #if BRIDGESCREEN_ANY_PARENT
  if let on = testStatus() {
    return ["t": "status", "screen": on.contains("screen"), "accessibility": on.contains("accessibility"), "listen": on.contains("listen"), "post": on.contains("post")]
  }
  #endif
  return ["t": "status", "screen": CGPreflightScreenCaptureAccess(), "accessibility": AXIsProcessTrusted(), "listen": CGPreflightListenEventAccess(), "post": CGPreflightPostEventAccess()]
}
// Asking macOS for Screen Recording as Bridge AI Screen: CoreGraphics's request plus a brief
// ScreenCaptureKit look (what bridgecapture and callwatch actually use), so macOS 14, 15 and later
// prompt and list Bridge AI Screen under Screen & System Audio Recording with a switch.
func askScreen() -> Bool {
  if CGPreflightScreenCaptureAccess() { return true }
  if CGRequestScreenCaptureAccess() { return true }
  let done = DispatchSemaphore(value: 0)
  var ok = false
  Task.detached {
    defer { done.signal() }
    if (try? await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)) != nil { ok = true }
  }
  _ = done.wait(timeout: .now() + 1.5)
  return ok || CGPreflightScreenCaptureAccess()
}
func ask(_ what: String) -> Bool? {
  #if BRIDGESCREEN_ANY_PARENT
  if testStatus() != nil { return (status()[what] as? Bool) ?? false }
  #endif
  return askHere(what)
}
// Opens Bridge AI Screen.app again through LaunchServices, a new instance of it that asks macOS (--ask)
// and exits, so System Settings lists it by its name. true once LaunchServices opened it (or did for
// this one less than 30 seconds ago); false when it couldn't (then it's asked here); nil when its app
// at its place isn't this very one (then nothing is asked).
var listedAt: [String: Date] = [:]
func askListed(_ what: String) -> Bool? {
  guard bundleIsMe() else { queue.async { noteError("Bridge AI Screen's app at its place isn't this one any more, so it wasn't opened to ask macOS") }; return nil }
  if let t = listedAt[what], Date().timeIntervalSince(t) < 30 { return true }
  listedAt[what] = Date()
  #if BRIDGESCREEN_ANY_PARENT
  if testStatus() != nil {
    if let f = env["BRIDGESCREEN_TEST_LISTED"] { try? "\(Bundle.main.bundlePath)\n--ask \(what)\n".write(toFile: f, atomically: true, encoding: .utf8) }
    return true
  }
  #endif
  let cfg = NSWorkspace.OpenConfiguration()
  cfg.arguments = ["--ask", what]
  cfg.createsNewApplicationInstance = true
  cfg.activates = false
  cfg.addsToRecentItems = false
  cfg.promptsUserIfNeeded = false
  let done = DispatchSemaphore(value: 0)
  var opened = false
  // (Checked right before it's opened, above, and what LaunchServices started checked again by its
  // process: one that isn't this very program is stopped at once, and said.)
  guard bundleIsMe() else { queue.async { noteError("Bridge AI Screen's app at its place changed just before it was opened to ask macOS, so it wasn't") }; return nil }
  NSWorkspace.shared.openApplication(at: Bundle.main.bundleURL, configuration: cfg) { app, err in
    if let app = app, !app.isTerminated, !isMe(app.processIdentifier), !app.isTerminated { app.forceTerminate(); queue.async { noteError("what LaunchServices opened to ask macOS wasn't Bridge AI Screen's own program, so it was stopped") } }
    opened = app != nil && err == nil
    if let err = err { queue.async { noteError("opening itself to ask macOS: \(err.localizedDescription)") } }
    done.signal()
  }
  if done.wait(timeout: .now() + 5) == .timedOut { queue.async { noteError("opening itself to ask macOS: no answer from LaunchServices") }; return false }
  return opened
}
func askHere(_ what: String) -> Bool? {
  switch what {
  case "screen": return askScreen()
  case "accessibility": return AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary)
  case "listen": return CGRequestListenEventAccess()
  case "post": return CGRequestPostEventAccess()
  default: return nil
  }
}
// Touch ID or the login password, for reason (finishing "Bridge AI Screen is trying to …").
func authenticate(_ reason: String) -> (Bool, String?) {
  #if BRIDGESCREEN_ANY_PARENT
  if testStatus() != nil || env["BRIDGESCREEN_TEST_AUTH"] != nil {
    switch env["BRIDGESCREEN_TEST_AUTH"] { case "yes": return (true, nil); case "none": return (false, "unavailable"); default: return (false, "declined") }
  }
  #endif
  let ctx = LAContext()
  var err: NSError?
  guard ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &err) else { return (false, "unavailable") }
  let done = DispatchSemaphore(value: 0)
  var ok = false
  var why: String? = nil
  ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason.isEmpty ? "confirm a change to what Bridge AI may do" : reason) { success, e in
    ok = success
    if !success { why = (e as? LAError)?.code == .userCancel || (e as? LAError)?.code == .appCancel ? "cancelled" : "declined" }
    done.signal()
  }
  if done.wait(timeout: .now() + 150) == .timedOut { ctx.invalidate(); return (false, "no answer") }
  return (ok, why)
}
// ---------- the app's kept state ----------
#if BRIDGESCREEN_ANY_PARENT
var keptHere: String? = nil
func keptState() -> String? {
  if let f = env["BRIDGESCREEN_TEST_KEPT"] { return try? String(contentsOfFile: f, encoding: .utf8) }
  return keptHere
}
func keepState(_ v: String) -> Bool {
  if let f = env["BRIDGESCREEN_TEST_KEPT"] { return (try? v.write(toFile: f, atomically: true, encoding: .utf8)) != nil }
  keptHere = v
  return true
}
#else
let keptService = "\(Bundle.main.bundleIdentifier ?? "dev.bridge-ai.app.screen").state"
func keptQuery() -> [String: Any] { [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keptService, kSecAttrAccount as String: "state"] }
func keptState() -> String? {
  var q = keptQuery()
  q[kSecReturnData as String] = true
  q[kSecMatchLimit as String] = kSecMatchLimitOne
  var out: CFTypeRef?
  guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
  return String(data: d, encoding: .utf8)
}
// Who may use the item: Bridge AI Screen alone, for every right (reading it, changing it, deleting it,
// and changing who may), each entry of its access list made this program's only; any other program,
// the `security` tool among them, is refused or has macOS ask you first. Made when the item is.
func helperOnlyAccess() -> SecAccess? {
  var me: SecTrustedApplication?
  guard SecTrustedApplicationCreateFromPath(nil, &me) == errSecSuccess, let me = me else { return nil }
  let mine = [me] as CFArray
  let label = "Bridge AI's own state (Bridge AI Screen)" as CFString
  var made: SecAccess?
  guard SecAccessCreate(label, mine, &made) == errSecSuccess, let access = made else { return nil }
  var list: CFArray?
  guard SecAccessCopyACLList(access, &list) == errSecSuccess, let acls = list as? [SecACL] else { return nil }
  for acl in acls {
    var apps: CFArray?
    var desc: CFString?
    var prompt = SecKeychainPromptSelector()
    guard SecACLCopyContents(acl, &apps, &desc, &prompt) == errSecSuccess else { return nil }
    guard SecACLSetContents(acl, mine, desc ?? label, prompt) == errSecSuccess else { return nil }
  }
  var extra: SecACL?
  guard SecACLCreateWithSimpleContents(access, mine, label, SecKeychainPromptSelector(), &extra) == errSecSuccess, let all = extra else { return nil }
  let rights = [kSecACLAuthorizationDelete, kSecACLAuthorizationChangeACL, kSecACLAuthorizationChangeOwner, kSecACLAuthorizationDecrypt, kSecACLAuthorizationEncrypt] as CFArray
  guard SecACLUpdateAuthorizations(all, rights) == errSecSuccess else { return nil }
  return access
}
func keepState(_ v: String) -> Bool {
  let data = Data(v.utf8)
  if SecItemUpdate(keptQuery() as CFDictionary, [kSecValueData as String: data] as CFDictionary) == errSecSuccess { return true }
  guard let access = helperOnlyAccess() else { return false }
  var add = keptQuery()
  add[kSecValueData as String] = data
  add[kSecAttrLabel as String] = "Bridge AI's own state (Bridge AI Screen)"
  add[kSecAttrAccess as String] = access
  return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
}
#endif

func handle(_ m: [String: Any]) {
  let t = m["t"] as? String ?? ""
  let ch = (m["ch"] as? NSNumber)?.intValue ?? 0
  let chOk = ch > 0 && ch < Int(Int32.max)
  switch t {
  case "ping": say(["t": "pong", "n": m["n"] ?? NSNull()])
  case "status": say(status())
  case "probe":
    DispatchQueue.global().async {
      var o = probeNow()
      o["t"] = "probe"
      queue.async { say(o) }
    }
  case "diag":
    var o = identity(how)
    var own = status()
    own.removeValue(forKey: "t")
    o["status"] = own
    o["errors"] = recentErrors
    o["version"] = VERSION
    DispatchQueue.global().async {
      o["probe"] = probeNow()
      o["t"] = "diag"
      queue.async { say(o) }
    }
  case "kept": say(["t": "kept", "v": keptState() ?? NSNull()])
  case "keep":
    guard let v = m["v"] as? String, v.utf8.count <= 8192 else { return say(["t": "stored", "ok": false]) }
    say(["t": "stored", "ok": keepState(v)])
  case "auth":
    let reason = String((m["reason"] as? String ?? "").prefix(200))
    // (Off the serial queue: the person takes their time.)
    DispatchQueue.global().async {
      let (ok, why) = authenticate(reason)
      queue.async { say(["t": "authed", "ok": ok, "why": why ?? NSNull()]) }
    }
  case "ask":
    let what = m["what"] as? String ?? ""
    guard ["screen", "accessibility", "listen", "post"].contains(what) else { return say(["t": "bad", "why": "ask what?"]) }
    // Run off the serial queue so a ScreenCaptureKit wait never stalls status, probe or spawn. Asked
    // through LaunchServices first (askListed, so System Settings lists Bridge AI Screen), here only
    // when that can't be opened; its answer is what this one may do now (the app's probe sees a switch
    // turned on after).
    DispatchQueue.global().async {
      var o: [String: Any] = ["t": "asked", "what": what]
      // (Whether it has it already: a new process's answer, never this one's first.)
      if (probeNow()[what] as? Bool) == true { o["allowed"] = true }
      else {
        switch askListed(what) {
        case .some(true):
          #if BRIDGESCREEN_ANY_PARENT
          if testStatus() == nil { Thread.sleep(forTimeInterval: 1) }
          #else
          Thread.sleep(forTimeInterval: 1)
          #endif
          o["allowed"] = (probeNow()[what] as? Bool) ?? false
        case .some(false): o["allowed"] = ask(what) ?? false
        case .none: o["allowed"] = false; o["refused"] = "changed"
        }
      }
      queue.async { say(o) }
    }
  case "spawn":
    guard chOk, let tool = m["tool"] as? String else { return say(["t": "bad", "why": "spawn needs ch and tool"]) }
    let args = (m["args"] as? [Any] ?? []).compactMap { $0 as? String }
    if args.count != (m["args"] as? [Any] ?? []).count { return say(["t": "spawn-error", "ch": ch, "error": "arguments are text"]) }
    spawnTool(ch, tool, args)
  case "in":
    guard chOk, let c = children[ch], let b = m["b"] as? String, let d = Data(base64Encoded: b) else { return }
    c.inQueue.async {
      guard c.inFd >= 0 else { return }
      if !writeAll(c.inFd, d) { close(c.inFd); c.inFd = -1 }
    }
  case "eof":
    guard chOk, let c = children[ch] else { return }
    closeIn(c)
  case "kill":
    guard chOk, let c = children[ch], let sig = SIGNALS[m["sig"] as? String ?? "SIGTERM"] else { return }
    signalChild(c, sig)
  case "hello": break
  default: say(["t": "bad", "why": "unknown: \(t.prefix(40))"])
  }
}
func finish(_ code: Int32) -> Never {
  for c in children.values { signalChild(c, SIGTERM) }
  exit(code)
}

// ---------- start ----------
let how = becomeOwn()
if !isOwn() { fail("not-own", 3) }
// (The running code's own hash, the slice that runs: what a new process of it must be.)
selfCdhash = { () -> String? in var me: SecCode?; guard SecCodeCopySelf([], &me) == errSecSuccess, let me = me else { return nil }; return cdhash(unsafeBitCast(me, to: SecStaticCode.self)) }()
// An --ask instance asks only as LaunchServices started it (its parent launchd), from inside Bridge
// AI, its app as sealed; why not, otherwise. (The test build: only with BRIDGESCREEN_TEST_ASKGATE=1,
// and only the parent.)
func askLaunchRefused() -> String? {
  #if BRIDGESCREEN_ANY_PARENT
  if env["BRIDGESCREEN_TEST_ASKGATE"] == "1" && getppid() != 1 { return "parent" }
  return nil
  #else
  if getppid() != 1 { return "parent" }
  if containingApp() == nil { return "not-in-app" }
  guard let me = ownStatic(), SecStaticCodeCheckValidity(me, SecCSFlags(rawValue: kSecCSStrictValidate | kSecCSCheckAllArchitectures | kSecCSCheckNestedCode), nil) == errSecSuccess else { return "changed" }
  return nil
  #endif
}
// A probe: what macOS lets Bridge AI Screen do now, as a new process sees it, and who it is; then gone.
if PROBE {
  var o = status()
  for (k, v) in identity(how) { o[k] = v }
  o["t"] = "probe"
  say(o)
  exit(0)
}
// Opened through LaunchServices to ask macOS (askListed): asks once, as Bridge AI Screen, and goes. It
// stays a few seconds so macOS's question is shown as this app's; it answers nobody and runs nothing.
if let what = ASK {
  if let why = askLaunchRefused() { fail(why, 2) }
  #if BRIDGESCREEN_ANY_PARENT
  if testStatus() != nil { say(["t": "asked", "what": what, "allowed": ask(what) ?? false]); exit(0) }
  #endif
  _ = NSApplication.shared
  NSApp.setActivationPolicy(.accessory)
  let allowed = ask(what) ?? false
  say(["t": "asked", "what": what, "allowed": allowed])
  if !allowed { RunLoop.main.run(until: Date().addingTimeInterval(8)) }
  exit(0)
}
guard let peer = answering() else { fail("parent", 2) }
#if BRIDGESCREEN_ANY_PARENT
pinning = env["BRIDGESCREEN_TOOLS"] == nil || env["BRIDGESCREEN_TEST_PIN"] == "1"
#endif
if pinning, let why = pinTools() { fail(why, 4) }
let app = pidOf(peer)
// Gone with the app: its exit (the process source), and in case that's missed, a look each second.
let appGone = DispatchSource.makeProcessSource(identifier: app, eventMask: .exit, queue: queue)
appGone.setEventHandler { finish(0) }
appGone.resume()
let appWatch = DispatchSource.makeTimerSource(queue: queue)
appWatch.schedule(deadline: .now() + 1, repeating: 1)
appWatch.setEventHandler { if kill(app, 0) != 0 { finish(0) } }
appWatch.resume()
for sig in [SIGTERM, SIGINT, SIGHUP] {
  signal(sig, SIG_IGN)
  let src = DispatchSource.makeSignalSource(signal: sig, queue: queue)
  src.setEventHandler { finish(0) }
  src.resume()
  relayed.append(src)
}
// The app's hello first, within a few seconds; nothing is said or done before it.
var greeted = false
let helloWait = DispatchSource.makeTimerSource(queue: queue)
helloWait.schedule(deadline: .now() + 10)
helloWait.setEventHandler { if !greeted { fail("hello", 5) } }
helloWait.resume()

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
      guard let j = try? JSONSerialization.jsonObject(with: line) as? [String: Any] else {
        if !greeted { fail("hello", 5) }
        say(["t": "bad", "why": "not JSON"]); continue
      }
      if !greeted {
        guard helloOk(j) else { fail("hello", 5) }
        greeted = true
        helloWait.cancel()
        var ready = identity(how)
        ready["t"] = "ready"
        ready["own"] = true
        ready["version"] = VERSION
        say(ready)
        continue
      }
      handle(j)
    }
    if pending.count > MAX_LINE { say(["t": "bad", "why": "line too long"]); pending.removeAll() }
  }
}
dispatchMain()
