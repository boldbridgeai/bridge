// bridgereminders: your own to-dos in Apple Reminders, through macOS's own store (EventKit), so they
// reach your iPhone, Watch and Siri by way of your own iCloud. The one thing Bridge AI writes outside
// itself: only reminders, only in the list you pick, and only the ones it added (it changes nothing
// else, and never the calendar). macOS 14 or later.
//   bridgereminders          asks for access the way an app has to now ("Bridge AI would like full
//                            access to your reminders"), which also puts Bridge AI in System Settings ›
//                            Privacy & Security › Reminders. Prints one word: granted, denied (said
//                            no, now or before: turn it on in System Settings) or restricted (a
//                            profile on this Mac doesn't allow it). Waits up to two minutes for an
//                            answer, then says denied. Only ever run the first time you add one.
//   bridgereminders status   the same word without asking, or unknown when it hasn't asked yet.
//   bridgereminders lists    your lists as JSON: [{ id, title, color, default, account, writable }].
//   bridgereminders add      reads { "list": id or null (the default list), "items": [{ "title",
//                            "notes", "due": "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM" (this Mac's time) or
//                            null }] } on stdin, adds each to that list, and prints { "list": { id,
//                            title }, "items": [{ "id" } or { "error" }] }.
//   bridgereminders get      reads a JSON list of ids on stdin and prints each as it is now: [{ id,
//                            found, done, doneAt, title, due, list, listTitle }]. found false: it was
//                            deleted (or its list was).
//   bridgereminders done <id> yes|no
//                            ticks it off, or not: { "ok": true, "done": bool }.
//   bridgereminders alarm <id> <when>|none [<was>]
//                            the time it reminds you, for a day planned (ISO 8601): the alarm Bridge
//                            AI added at <was> goes, and one at <when> comes; none leaves only the
//                            first part. Alarms of your own stay as they are.
// Without full access, every command but the first two prints the status word instead and exits 3.
// A problem with what it was given prints { "error": "..." } and exits 2.
//   swiftc -O -target arm64-apple-macos14.0 native/bridgereminders.swift -o native/bin/bridgereminders
import EventKit
import Foundation

func done(_ word: String, _ code: Int32 = 0) -> Never {
  print(word)
  fflush(stdout)
  exit(code)
}
func json(_ o: Any, _ code: Int32 = 0) -> Never {
  let data = (try? JSONSerialization.data(withJSONObject: o)) ?? Data("{}".utf8)
  FileHandle.standardOutput.write(data)
  FileHandle.standardOutput.write(Data("\n".utf8))
  exit(code)
}
func fail(_ why: String) -> Never { json(["error": why], 2) }

// notDetermined 0, restricted 1, denied 2, authorized or fullAccess 3, writeOnly 4 (events only).
func status() -> String {
  switch EKEventStore.authorizationStatus(for: .reminder).rawValue {
  case 3: return "granted"
  case 2, 4: return "denied"
  case 1: return "restricted"
  default: return "unknown"
  }
}

// A list's colour as #rrggbb, in sRGB: what Reminders shows for it.
func hex(_ c: CGColor?) -> String? {
  guard let c = c, let srgb = CGColorSpace(name: CGColorSpace.sRGB), let x = c.converted(to: srgb, intent: .defaultIntent, options: nil), let p = x.components, p.count >= 3 else { return nil }
  let n = p.prefix(3).map { Int((max(0, min(1, $0)) * 255).rounded()) }
  return String(format: "#%02x%02x%02x", n[0], n[1], n[2])
}

func stdinJSON() -> Any? {
  let data = FileHandle.standardInput.readDataToEndOfFile()
  return try? JSONSerialization.jsonObject(with: data)
}

let iso = ISO8601DateFormatter()
// A day, or a day and a time, in this Mac's time zone, as Reminders keeps a due date.
func dueParts(_ s: String) -> DateComponents? {
  let day = DateFormatter()
  day.locale = Locale(identifier: "en_US_POSIX")
  day.timeZone = .current
  let cal = Calendar.current
  day.dateFormat = "yyyy-MM-dd'T'HH:mm"
  if let d = day.date(from: String(s.prefix(16))), s.count >= 16 {
    var c = cal.dateComponents([.year, .month, .day, .hour, .minute], from: d)
    c.calendar = cal
    c.timeZone = .current
    return c
  }
  day.dateFormat = "yyyy-MM-dd"
  if let d = day.date(from: String(s.prefix(10))) {
    var c = cal.dateComponents([.year, .month, .day], from: d)
    c.calendar = cal
    return c
  }
  return nil
}
// A due date as the app reads it back: "YYYY-MM-DD", or with its time "YYYY-MM-DDTHH:MM".
func dueText(_ c: DateComponents?) -> String? {
  guard let c = c, let y = c.year, let m = c.month, let d = c.day else { return nil }
  if let h = c.hour, let mi = c.minute { return String(format: "%04d-%02d-%02dT%02d:%02d", y, m, d, h, mi) }
  return String(format: "%04d-%02d-%02d", y, m, d)
}

let args = Array(CommandLine.arguments.dropFirst())
let cmd = args.first ?? ""

if cmd == "status" { done(status()) }

if cmd.isEmpty {
  switch status() {
  case "granted": done("granted")
  case "denied": done("denied")
  case "restricted": done("restricted")
  default: break // not asked yet: ask for full access
  }
  let store = EKEventStore()
  let answered = DispatchSemaphore(value: 0)
  var granted = false
  store.requestFullAccessToReminders { ok, _ in granted = ok; answered.signal() }
  _ = answered.wait(timeout: .now() + 120)
  done(granted ? "granted" : "denied")
}

guard ["lists", "add", "get", "done", "alarm"].contains(cmd) else {
  FileHandle.standardError.write(Data("usage: bridgereminders [status|lists|add|get|done <id> yes|no|alarm <id> <when>|none [<was>]]\n".utf8))
  exit(2)
}
// Nothing is looked at, and the store isn't opened, without full access.
let now = status()
if now != "granted" { done(now, 3) }
let store = EKEventStore()

func listOf(_ c: EKCalendar, _ def: String?) -> [String: Any] {
  return [
    "id": c.calendarIdentifier,
    "title": c.title,
    "color": hex(c.cgColor) ?? "",
    "default": c.calendarIdentifier == def,
    "account": c.source?.title ?? "",
    "writable": c.allowsContentModifications,
  ]
}

switch cmd {
case "lists":
  let def = store.defaultCalendarForNewReminders()?.calendarIdentifier
  json(store.calendars(for: .reminder).map { listOf($0, def) })

case "add":
  guard let o = stdinJSON() as? [String: Any], let items = o["items"] as? [[String: Any]] else { fail("Send {\"list\": id or null, \"items\": [...]} on stdin.") }
  let picked = (o["list"] as? String).flatMap { id in store.calendars(for: .reminder).first { $0.calendarIdentifier == id } }
  if o["list"] is String && picked == nil { fail("That list isn't in Reminders any more.") }
  guard let list = picked ?? store.defaultCalendarForNewReminders() else { fail("Reminders has no list to add to. Make one in Reminders first.") }
  if !list.allowsContentModifications { fail("The list \(list.title) can't be added to.") }
  var out: [[String: Any]] = []
  var made: [EKReminder] = []
  for it in items {
    let title = (it["title"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    if title.isEmpty { out.append(["error": "No words for it."]); continue }
    let r = EKReminder(eventStore: store)
    r.title = String(title.prefix(400))
    if let n = it["notes"] as? String, !n.isEmpty { r.notes = String(n.prefix(4000)) }
    if let d = it["due"] as? String, let c = dueParts(d) { r.dueDateComponents = c }
    r.calendar = list
    do {
      try store.save(r, commit: false)
      made.append(r)
      out.append(["id": r.calendarItemIdentifier])
    } catch {
      out.append(["error": error.localizedDescription])
    }
  }
  do { try store.commit() } catch { fail("Reminders didn't take them: \(error.localizedDescription)") }
  json(["list": ["id": list.calendarIdentifier, "title": list.title], "items": out])

case "get":
  guard let ids = stdinJSON() as? [String] else { fail("Send a JSON list of ids on stdin.") }
  var out: [[String: Any]] = []
  for id in ids.prefix(500) {
    guard let r = store.calendarItem(withIdentifier: id) as? EKReminder else { out.append(["id": id, "found": false]); continue }
    var it: [String: Any] = [
      "id": id, "found": true, "done": r.isCompleted, "title": r.title ?? "",
      "list": r.calendar?.calendarIdentifier ?? "", "listTitle": r.calendar?.title ?? "",
    ]
    if let at = r.completionDate { it["doneAt"] = iso.string(from: at) }
    if let due = dueText(r.dueDateComponents) { it["due"] = due }
    out.append(it)
  }
  json(out)

case "done":
  guard args.count >= 3, let r = store.calendarItem(withIdentifier: args[1]) as? EKReminder else { fail("That reminder isn't in Reminders any more.") }
  let on = args[2] == "yes"
  if r.isCompleted != on {
    r.isCompleted = on
    do { try store.save(r, commit: true) } catch { fail("Reminders didn't take it: \(error.localizedDescription)") }
  }
  json(["ok": true, "done": r.isCompleted])

case "alarm":
  guard args.count >= 3, let r = store.calendarItem(withIdentifier: args[1]) as? EKReminder else { fail("That reminder isn't in Reminders any more.") }
  // Only the alarm Bridge AI added (at the time it was set for), never one of your own.
  if args.count >= 4, let was = iso.date(from: args[3]) {
    for a in r.alarms ?? [] where a.absoluteDate.map({ abs($0.timeIntervalSince(was)) < 61 }) == true { r.removeAlarm(a) }
  }
  if args[2] != "none" {
    guard let at = iso.date(from: args[2]) else { fail("Not a time: \(args[2])") }
    r.addAlarm(EKAlarm(absoluteDate: at))
  }
  do { try store.save(r, commit: true) } catch { fail("Reminders didn't take it: \(error.localizedDescription)") }
  json(["ok": true])

default:
  exit(2)
}
