// What a Mac shows, for Fresh install's first hour on a clean Mac (.github/workflows/fresh-install.yml,
// scripts/firsthour.mjs), as scripts/windesk.ps1 is for Windows: every screen and its work area (the
// screen less the menu bar and the Dock), every window on the screen and where it is, and the app's
// buttons and menu items pressed through Accessibility, as a person clicks them. Built on the machine
// that runs it (swiftc -swift-version 5 -O scripts/macdesk.swift -o macdesk):
//   macdesk desk                                   JSON: { trusted, screens, windows }
//   macdesk press <app> <name>... [--within <name>] [--tries <n>]
//                                                  the first enabled button or link named so (* for
//                                                  any letters), inside the element named --within
//                                                  if given; exit 0 once pressed, 1 if none was
//   macdesk menu <app> <menu> <item>               a menu bar item's menu item (Quit Bridge AI)
// And for the menu bar's card (scripts/realcard.mjs), which goes by where the pointer is and which
// app has the keyboard, neither of which Accessibility's press moves: the mouse and a key, as from the
// Mac's own (only ever on a GitHub Mac: they go to whatever is in front).
//   macdesk click <x> <y> [--right] [--after <ms>]
//                                                  the pointer there at once, pressed <ms> later (0),
//                                                  let go 60 ms after: JSON { moved, down, up }, when
//                                                  each was, in ms since 1970
//   macdesk move <x> <y>                           the pointer there
//   macdesk key <esc|down|up|enter>
//   macdesk window <x> <y> <width> <height> [--full]
//                                                  another app's window, one plain colour, until it's
//                                                  ended (title: Another app); --full: in full screen
// In points, top-left origin, as CGWindowList gives windows (the main screen's top left is 0,0).
import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

func out(_ o: Any) {
  let d = try! JSONSerialization.data(withJSONObject: o, options: [.sortedKeys])
  FileHandle.standardOutput.write(d)
  FileHandle.standardOutput.write("\n".data(using: .utf8)!)
}
func rect(_ r: CGRect) -> [String: Int] { ["x": Int(r.minX.rounded()), "y": Int(r.minY.rounded()), "width": Int(r.width.rounded()), "height": Int(r.height.rounded())] }

// Cocoa's screens have their origin at the main screen's bottom left; windows, at its top left.
func desk() {
  _ = NSApplication.shared // (its screens, from the window server)
  let main = NSScreen.screens.first?.frame.height ?? 0
  let flip = { (r: CGRect) -> CGRect in CGRect(x: r.minX, y: main - r.maxY, width: r.width, height: r.height) }
  let screens: [[String: Any]] = NSScreen.screens.enumerated().map { i, s in
    ["frame": rect(flip(s.frame)), "work": rect(flip(s.visibleFrame)), "scale": Int(s.backingScaleFactor * 100), "primary": i == 0, "name": s.localizedName]
  }
  let list = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]) ?? []
  let windows: [[String: Any]] = list.compactMap { w in
    guard let b = w[kCGWindowBounds as String] as? NSDictionary, let r = CGRect(dictionaryRepresentation: b as CFDictionary) else { return nil }
    return [
      "pid": w[kCGWindowOwnerPID as String] as? Int ?? 0,
      "process": w[kCGWindowOwnerName as String] as? String ?? "",
      "title": w[kCGWindowName as String] as? String ?? "",
      "layer": w[kCGWindowLayer as String] as? Int ?? 0,
      "alpha": w[kCGWindowAlpha as String] as? Double ?? 1,
      "frame": rect(r),
    ]
  }
  let front = NSWorkspace.shared.frontmostApplication
  out(["trusted": AXIsProcessTrusted(), "screens": screens, "windows": windows, "front": ["pid": Int(front?.processIdentifier ?? 0), "name": front?.localizedName ?? ""]])
}

// ---------- Accessibility ----------
func attr(_ e: AXUIElement, _ name: String) -> AnyObject? {
  var v: AnyObject?
  return AXUIElementCopyAttributeValue(e, name as CFString, &v) == .success ? v : nil
}
func str(_ e: AXUIElement, _ name: String) -> String { (attr(e, name) as? String) ?? "" }
func children(_ e: AXUIElement) -> [AXUIElement] { (attr(e, kAXChildrenAttribute) as? [AXUIElement]) ?? [] }
// What a person would call it: its title, else its description, else its value, else the text inside it.
func name(_ e: AXUIElement) -> String {
  for a in [kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute] { let s = str(e, a).trimmingCharacters(in: .whitespacesAndNewlines); if !s.isEmpty { return s } }
  return children(e).prefix(4).map { str($0, kAXValueAttribute) + str($0, kAXTitleAttribute) }.joined().trimmingCharacters(in: .whitespacesAndNewlines)
}
func like(_ s: String, _ pattern: String) -> Bool {
  let re = "^" + NSRegularExpression.escapedPattern(for: pattern).replacingOccurrences(of: "\\*", with: ".*") + "$"
  return s.range(of: re, options: [.regularExpression, .caseInsensitive]) != nil
}
// Every element under e, breadth first, to a depth and a count that a page's tree fits in.
func all(_ e: AXUIElement, depth: Int = 60, limit: Int = 20000) -> [AXUIElement] {
  var found: [AXUIElement] = []
  var level = [e]
  for _ in 0..<depth {
    var next: [AXUIElement] = []
    for x in level { for c in children(x) { found.append(c); next.append(c); if found.count >= limit { return found } } }
    if next.isEmpty { break }
    level = next
  }
  return found
}
func app(_ named: String) -> AXUIElement? {
  guard let a = NSWorkspace.shared.runningApplications.first(where: { $0.localizedName == named && $0.activationPolicy == .regular }) else { return nil }
  let e = AXUIElementCreateApplication(a.processIdentifier)
  // Chromium (Electron) builds its tree only for something that asks for it this way.
  AXUIElementSetAttributeValue(e, "AXManualAccessibility" as CFString, kCFBooleanTrue)
  AXUIElementSetAttributeValue(e, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
  return e
}

func press(_ appName: String, _ names: [String], within: String?, tries: Int) -> Bool {
  for _ in 0..<tries {
    if let a = app(appName) {
      for w in children(a) where str(w, kAXRoleAttribute) == kAXWindowRole {
        var scope = [w]
        if let within = within { scope = all(w).filter { like(name($0), within) } }
        for s in scope {
          let buttons = all(s).filter { [kAXButtonRole as String, "AXLink"].contains(str($0, kAXRoleAttribute)) && (attr($0, kAXEnabledAttribute) as? Bool ?? true) }
          for n in names {
            if let b = buttons.first(where: { like(name($0), n) }) {
              print("Pressing '\(name(b))'")
              if AXUIElementPerformAction(b, kAXPressAction as CFString) == .success { return true }
            }
          }
        }
      }
    }
    Thread.sleep(forTimeInterval: 2)
  }
  return false
}

func menu(_ appName: String, _ top: String, _ item: String) -> Bool {
  guard let a = app(appName), let bar = attr(a, kAXMenuBarAttribute) else { return false }
  let barEl = bar as! AXUIElement
  guard let t = children(barEl).first(where: { like(name($0), top) }) else { return false }
  guard let i = all(t, depth: 3).first(where: { str($0, kAXRoleAttribute) == kAXMenuItemRole && like(name($0), item) }) else { return false }
  print("Choosing \(name(t)) › \(name(i))")
  return AXUIElementPerformAction(i, kAXPressAction as CFString) == .success
}

// ---------- The mouse and the keys ----------
func ms() -> Double { (Date().timeIntervalSince1970 * 10000).rounded() / 10 }
func mouse(_ type: CGEventType, _ p: CGPoint, _ button: CGMouseButton) -> Bool {
  guard let e = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: p, mouseButton: button) else { return false }
  if type != .mouseMoved { e.setIntegerValueField(.mouseEventClickState, value: 1) }
  e.post(tap: .cghidEventTap)
  return true
}
func click(_ p: CGPoint, right: Bool, after: Int) -> Bool {
  let moved = ms()
  guard mouse(.mouseMoved, p, .left) else { return false }
  if after > 0 { usleep(UInt32(after) * 1000) }
  let down = ms()
  guard mouse(right ? .rightMouseDown : .leftMouseDown, p, right ? .right : .left) else { return false }
  usleep(60_000)
  let up = ms()
  guard mouse(right ? .rightMouseUp : .leftMouseUp, p, right ? .right : .left) else { return false }
  out(["moved": moved, "down": down, "up": up])
  usleep(20_000) // (posted, before this process goes)
  return true
}
func key(_ named: String) -> Bool {
  guard let code = ["esc": 53, "down": 125, "up": 126, "enter": 36][named] else { return false }
  for down in [true, false] {
    guard let e = CGEvent(keyboardEventSource: nil, virtualKey: CGKeyCode(code), keyDown: down) else { return false }
    e.post(tap: .cghidEventTap)
    usleep(30_000)
  }
  return true
}
func window(_ r: CGRect, full: Bool) {
  let a = NSApplication.shared
  a.setActivationPolicy(.regular)
  let main = NSScreen.screens.first?.frame.height ?? 0
  let w = NSWindow(contentRect: CGRect(x: r.minX, y: main - r.maxY, width: r.width, height: r.height), styleMask: full ? [.titled, .resizable] : [.titled], backing: .buffered, defer: false)
  w.title = "Another app"
  w.backgroundColor = NSColor(srgbRed: 1, green: 0, blue: 1, alpha: 1)
  w.makeKeyAndOrderFront(nil)
  a.activate(ignoringOtherApps: true)
  if full {
    w.collectionBehavior = [.fullScreenPrimary]
    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { w.toggleFullScreen(nil) }
  }
  a.run()
}

var args = Array(CommandLine.arguments.dropFirst())
func option(_ flag: String) -> String? {
  guard let i = args.firstIndex(of: flag), i + 1 < args.count else { return nil }
  let v = args[i + 1]
  args.removeSubrange(i...(i + 1))
  return v
}
switch args.first ?? "" {
case "desk": desk()
case "press":
  let within = option("--within"), tries = Int(option("--tries") ?? "") ?? 8
  guard args.count >= 3 else { print("press <app> <name>... [--within <name>]"); exit(2) }
  exit(press(args[1], Array(args[2...]), within: within, tries: tries) ? 0 : 1)
case "menu":
  guard args.count == 4 else { print("menu <app> <menu> <item>"); exit(2) }
  exit(menu(args[1], args[2], args[3]) ? 0 : 1)
case "click", "move":
  let after = Int(option("--after") ?? "") ?? 0
  let right = args.contains("--right")
  let n = args.dropFirst().compactMap { Double($0) }
  guard n.count == 2 else { print("click|move <x> <y> [--right] [--after <ms>]"); exit(2) }
  let p = CGPoint(x: n[0], y: n[1])
  exit((args[0] == "move" ? mouse(.mouseMoved, p, .left) : click(p, right: right, after: after)) ? 0 : 1)
case "key":
  guard args.count == 2 else { print("key <esc|down|up|enter>"); exit(2) }
  exit(key(args[1]) ? 0 : 1)
case "window":
  let n = args.dropFirst().compactMap { Double($0) }
  guard n.count == 4 else { print("window <x> <y> <width> <height>"); exit(2) }
  window(CGRect(x: n[0], y: n[1], width: n[2], height: n[3]), full: args.contains("--full"))
default:
  print("macdesk desk | press <app> <name>... [--within <name>] | menu <app> <menu> <item> | click | move | key | window")
  exit(2)
}
