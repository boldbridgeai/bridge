// bridgecapture: this Mac's screens and windows for Bridge AI (Remote Screen and Preview, an agent
// given the screen with @screen, Watch a screen on macOS 14), through ScreenCaptureKit. Bridge AI runs
// it only through Bridge AI Screen (native/bridgescreen.swift), so macOS counts it as that helper's:
// it sees the screen when you've allowed Bridge AI Screen under Screen & System Audio Recording, and
// never because of anything allowed to Bridge AI itself, which agents run under. It never asks:
// without that permission it says {"error":"not-allowed"} and exits 1 (Bridge AI Screen asks, when
// you choose to allow it).
//   bridgecapture list
//     {"screens":[{"id":"screen:<display id>","display_id":"…","name":"Built-in Retina Display","w":3024,"h":1964,
//       "scale":2,"primary":true,"bounds":{"x":0,"y":0,"width":1512,"height":982}}],
//      "windows":[{"id":"window:<window id>","name":"…","app":"Safari","bundle":"com.apple.Safari","w":1200,"h":800}]}
//     w and h in pixels; bounds in points on the whole desktop, as the system places displays.
//   bridgecapture thumbs <px>
//     a small still of each screen, inside px x px: [{"id":"screen:…","data":"data:image/jpeg;base64,…"}]
//   bridgecapture stream <id> <max width> <max height> <fps> <quality 1-100>
//     the screen or window, its shape kept, no bigger than asked, at most fps a second, each picture a
//     JPEG only when something changed. On stdout, one after another: 4 bytes (big-endian) of length L,
//     then L bytes: 4 bytes of width, 4 of height, the JPEG. On stderr, a JSON line: {"ready":true,
//     "w":…,"h":…} once it's started, {"error":"…"} when it can't or stops (the screen locked, the
//     window closed), then it exits 4. Stops when stdin closes, on SIGTERM, or when its parent goes.
// --test, with any of them: made-up screens and pictures, without ScreenCaptureKit or any permission
// (the tests' own; it never looks at the screen then).
//   swiftc -O -target arm64-apple-macos14.0 native/bridgecapture.swift -o native/bin/bridgecapture
import AppKit
import CoreMedia
import CoreVideo
import Foundation
import ImageIO
import ScreenCaptureKit
import UniformTypeIdentifiers
import VideoToolbox

signal(SIGPIPE, SIG_IGN)
let args = Array(CommandLine.arguments.dropFirst()).filter { $0 != "--test" }
let test = CommandLine.arguments.contains("--test")

func json(_ obj: Any) -> String {
  guard let d = try? JSONSerialization.data(withJSONObject: obj, options: [.withoutEscapingSlashes]) else { return "{}" }
  return String(decoding: d, as: UTF8.self)
}
func out(_ obj: Any) { print(json(obj)); fflush(stdout) }
func note(_ obj: Any) { FileHandle.standardError.write((json(obj) + "\n").data(using: .utf8)!) }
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
func jpeg(_ image: CGImage, _ quality: Double) -> Data? {
  let data = NSMutableData()
  guard let dest = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
  CGImageDestinationAddImage(dest, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
  return CGImageDestinationFinalize(dest) ? data as Data : nil
}
// Inside w x h, its shape kept, in even pixels (a video encoder's liking).
func fit(_ w: Int, _ h: Int, _ maxW: Int, _ maxH: Int) -> (Int, Int) {
  guard w > 0, h > 0 else { return (max(2, maxW), max(2, maxH)) }
  let k = min(1, min(Double(maxW) / Double(w), Double(maxH) / Double(h)))
  return (max(2, Int(Double(w) * k) & ~1), max(2, Int(Double(h) * k) & ~1))
}
func allowed() -> Bool { test || CGPreflightScreenCaptureAccess() }

// ---------- made-up screens, for the tests ----------
let FAKE_SCREENS: [[String: Any]] = [
  ["id": "screen:1", "display_id": "1", "name": "Test Display", "w": 2560, "h": 1600, "scale": 2, "primary": true, "bounds": ["x": 0, "y": 0, "width": 1280, "height": 800]],
  ["id": "screen:2", "display_id": "2", "name": "Test Monitor", "w": 1920, "h": 1080, "scale": 1, "primary": false, "bounds": ["x": 1280, "y": 0, "width": 1920, "height": 1080]],
]
func fakePicture(_ w: Int, _ h: Int, _ n: Int) -> CGImage? {
  guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue) else { return nil }
  let hue = CGFloat(n % 36) / 36
  ctx.setFillColor(NSColor(hue: hue, saturation: 0.6, brightness: 0.7, alpha: 1).cgColor)
  ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
  ctx.setFillColor(NSColor.white.cgColor)
  ctx.fill(CGRect(x: (n * 7) % max(1, w - 20), y: h / 2, width: 20, height: 20))
  return ctx.makeImage()
}

// ---------- what's there ----------
func displayName(_ id: CGDirectDisplayID) -> String {
  NSScreen.screens.first { ($0.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value == id }?.localizedName ?? ""
}
func screenInfo(_ d: SCDisplay) -> [String: Any] {
  let id = d.displayID
  let b = CGDisplayBounds(id)
  let mode = CGDisplayCopyDisplayMode(id)
  let pw = mode?.pixelWidth ?? d.width
  let ph = mode?.pixelHeight ?? d.height
  return ["id": "screen:\(id)", "display_id": "\(id)", "name": displayName(id), "w": pw, "h": ph, "scale": b.width > 0 ? Double(pw) / Double(b.width) : 1,
          "primary": CGDisplayIsMain(id) != 0, "bounds": ["x": Double(b.origin.x), "y": Double(b.origin.y), "width": Double(b.width), "height": Double(b.height)]]
}
// Windows a person would pick: on screen, at the normal level, of an app, not tiny.
func pickable(_ w: SCWindow) -> Bool { w.isOnScreen && w.windowLayer == 0 && w.owningApplication != nil && w.frame.width >= 40 && w.frame.height >= 40 }
func content() async throws -> SCShareableContent { try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true) }

func list() async {
  if test { return out(["screens": FAKE_SCREENS, "windows": [["id": "window:7", "name": "Test Window", "app": "Test", "bundle": "dev.bridge-ai.test", "w": 1200, "h": 800]]]) }
  do {
    let c = try await content()
    let windows: [[String: Any]] = c.windows.filter(pickable).prefix(60).map { w in
      ["id": "window:\(w.windowID)", "name": w.title ?? "", "app": w.owningApplication?.applicationName ?? "", "bundle": w.owningApplication?.bundleIdentifier ?? "", "w": Int(w.frame.width), "h": Int(w.frame.height)]
    }
    out(["screens": c.displays.map(screenInfo), "windows": windows])
  } catch { out(["error": "failed", "why": String(describing: error).prefix(200)]); exit(1) }
}

func thumbs(_ px: Int) async {
  let most = max(32, min(px, 640))
  if test {
    let list: [[String: Any]] = FAKE_SCREENS.enumerated().compactMap { i, s in
      let (w, h) = fit(s["w"] as! Int, s["h"] as! Int, most, most)
      guard let img = fakePicture(w, h, i), let d = jpeg(img, 0.7) else { return nil }
      return ["id": s["id"]!, "data": "data:image/jpeg;base64,\(d.base64EncodedString())"]
    }
    return out(list)
  }
  do {
    let c = try await content()
    var list: [[String: Any]] = []
    for d in c.displays.prefix(12) {
      let info = screenInfo(d)
      let (w, h) = fit(info["w"] as? Int ?? d.width, info["h"] as? Int ?? d.height, most, most)
      let cfg = SCStreamConfiguration()
      cfg.width = w
      cfg.height = h
      cfg.showsCursor = false
      guard let img = try? await SCScreenshotManager.captureImage(contentFilter: SCContentFilter(display: d, excludingWindows: []), configuration: cfg), let data = jpeg(img, 0.7) else { continue }
      list.append(["id": "screen:\(d.displayID)", "data": "data:image/jpeg;base64,\(data.base64EncodedString())"])
    }
    out(list)
  } catch { out(["error": "failed", "why": String(describing: error).prefix(200)]); exit(1) }
}

// ---------- a live picture ----------
var lastFrame = Data()
func frame(_ img: CGImage, _ quality: Double) {
  guard let data = jpeg(img, quality) else { return }
  var head = Data(count: 12)
  head.withUnsafeMutableBytes { p in
    p.storeBytes(of: UInt32(8 + data.count).bigEndian, toByteOffset: 0, as: UInt32.self)
    p.storeBytes(of: UInt32(img.width).bigEndian, toByteOffset: 4, as: UInt32.self)
    p.storeBytes(of: UInt32(img.height).bigEndian, toByteOffset: 8, as: UInt32.self)
  }
  if !writeAll(1, head + data) { exit(0) } // nobody reading
}
final class Sink: NSObject, SCStreamOutput, SCStreamDelegate {
  let quality: Double
  init(quality: Double) { self.quality = quality }
  func stream(_ stream: SCStream, didOutputSampleBuffer sb: CMSampleBuffer, of type: SCStreamOutputType) {
    guard type == .screen, sb.isValid,
          let infos = CMSampleBufferGetSampleAttachmentsArray(sb, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
          let raw = infos.first?[.status] as? Int, SCFrameStatus(rawValue: raw) == .complete,
          let pixels = CMSampleBufferGetImageBuffer(sb) else { return }
    var img: CGImage?
    VTCreateCGImageFromCVPixelBuffer(pixels, options: nil, imageOut: &img)
    if let img = img { frame(img, quality) }
  }
  func stream(_ stream: SCStream, didStopWithError error: Error) {
    note(["error": "stopped", "why": String(describing: error).prefix(200)])
    exit(4)
  }
}
var running: SCStream?
var sink: Sink?
func stream(_ id: String, _ maxW: Int, _ maxH: Int, _ fps: Int, _ quality: Double) async {
  if test {
    let (w, h) = fit(1280, 800, min(maxW, 640), min(maxH, 640))
    note(["ready": true, "w": w, "h": h])
    var n = 0
    let t = DispatchSource.makeTimerSource(queue: .global())
    t.schedule(deadline: .now(), repeating: 1 / Double(max(1, fps)))
    t.setEventHandler { n += 1; if let img = fakePicture(w, h, n) { frame(img, quality) } }
    t.resume()
    timers.append(t)
    return
  }
  do {
    let c = try await content()
    let filter: SCContentFilter
    var size: (Int, Int)
    if id.hasPrefix("screen:"), let did = UInt32(id.dropFirst(7)), let d = c.displays.first(where: { $0.displayID == did }) {
      filter = SCContentFilter(display: d, excludingWindows: [])
      let info = screenInfo(d)
      size = (info["w"] as? Int ?? d.width, info["h"] as? Int ?? d.height)
    } else if id.hasPrefix("window:"), let wid = UInt32(id.dropFirst(7)), let w = c.windows.first(where: { $0.windowID == wid }) {
      filter = SCContentFilter(desktopIndependentWindow: w)
      let k = Double(filter.pointPixelScale)
      size = (Int(w.frame.width * k), Int(w.frame.height * k))
    } else {
      note(["error": "gone", "why": "no such screen or window"])
      exit(4)
    }
    let (w, h) = fit(size.0, size.1, maxW, maxH)
    let cfg = SCStreamConfiguration()
    cfg.width = w
    cfg.height = h
    cfg.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(max(1, min(60, fps))))
    cfg.pixelFormat = kCVPixelFormatType_32BGRA
    cfg.showsCursor = true
    cfg.queueDepth = 4
    let s = SCStream(filter: filter, configuration: cfg, delegate: nil)
    let k = Sink(quality: quality)
    try s.addStreamOutput(k, type: .screen, sampleHandlerQueue: DispatchQueue(label: "bridgecapture.frames"))
    try await s.startCapture()
    running = s
    sink = k
    note(["ready": true, "w": w, "h": h])
  } catch {
    note(["error": "failed", "why": String(describing: error).prefix(200)])
    exit(4)
  }
}
var timers: [DispatchSourceTimer] = []

// ---------- start ----------
// Gone with whatever started it (Bridge AI Screen), or once nobody reads or writes to it.
let parent = getppid()
let watch = DispatchSource.makeTimerSource(queue: .main)
watch.schedule(deadline: .now() + 1, repeating: 1)
watch.setEventHandler { if getppid() != parent { exit(0) } }
watch.resume()
signal(SIGTERM, SIG_IGN)
let term = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
term.setEventHandler { exit(0) }
term.resume()

let cmd = args.first ?? ""
let num = { (i: Int, d: Int) -> Int in args.count > i ? Int(args[i]) ?? d : d }
if !["list", "thumbs", "stream"].contains(cmd) { FileHandle.standardError.write("usage: bridgecapture list | thumbs <px> | stream <id> <w> <h> <fps> <quality> [--test]\n".data(using: .utf8)!); exit(2) }
if !allowed() {
  if cmd == "stream" { note(["error": "not-allowed"]) } else { out(["error": "not-allowed"]) }
  exit(1)
}
Task {
  switch cmd {
  case "list": await list(); exit(0)
  case "thumbs": await thumbs(num(1, 320)); exit(0)
  default:
    guard args.count >= 2 else { exit(2) }
    await stream(args[1], max(16, min(num(2, 1920), 7680)), max(16, min(num(3, 1200), 4320)), max(1, min(num(4, 15), 60)), Double(max(10, min(num(5, 70), 100))) / 100)
    // Until stdin closes (the helper lets it go) or it's stopped.
    DispatchQueue.global().async {
      while true {
        let d = FileHandle.standardInput.availableData
        if d.isEmpty { exit(0) }
      }
    }
  }
}
dispatchMain()
