// bridgecapture: this Mac's screens and windows for Bridge AI (Remote Screen and Preview, an agent
// given the screen with @screen, Watch a screen on macOS 14, Screenshot Studio), through
// ScreenCaptureKit. Bridge AI runs it only through Bridge AI Screen (native/bridgescreen.swift), so
// macOS counts it as that helper's: it sees the screen when you've allowed Bridge AI Screen under
// Screen & System Audio Recording, and never because of anything allowed to Bridge AI itself, which
// agents run under. It never asks: without that permission it says {"error":"not-allowed"} and exits
// 1 (Bridge AI Screen asks, when you choose to allow it).
//   bridgecapture list
//     {"screens":[{"id":"screen:<display id>","display_id":"…","name":"Built-in Retina Display","w":3024,"h":1964,
//       "scale":2,"primary":true,"bounds":{"x":0,"y":0,"width":1512,"height":982}}],
//      "windows":[{"id":"window:<window id>","name":"…","app":"Safari","bundle":"com.apple.Safari","x":0,"y":25,"w":1200,"h":800,"z":3}]}
//     A screen's w and h in pixels, its bounds in points on the whole desktop, as the system places
//     displays; a window's x, y, w and h in points there (where a scrolling capture scrolls it), and
//     z: its place front to back among the windows on screen (0 in front), as the window server
//     orders them (CGWindowListCopyWindowInfo, which needs no permission for the numbers), or none
//     when it can't be told. The windows are listed front to back.
//   bridgecapture thumbs <px>
//     a small still of each screen, inside px x px: [{"id":"screen:…","data":"data:image/jpeg;base64,…"}]
//   bridgecapture shot <id>
//     one picture of the screen or window (a window even with others over it, without its shadow), at
//     its own pixels, the pointer left out, as PNG on stdout (Screenshot Studio: desktop/screenshot.js).
//     Only a window list offers (never a panel, a menu or another level's).
//     {"error":"gone"} on stderr when there's no such screen or window (closed, minimized), or
//     {"error":"failed","why":…}, then it exits 4.
//   bridgecapture stream <id> <max width> <max height> <fps> <quality 1-100> [h264|jpeg]
//     the screen or window, its shape kept, no bigger than asked, at most fps a second, a picture only
//     when something changed: H.264 from the Mac's own encoder (VideoToolbox, hardware), or JPEG
//     pictures where that can't be had or when asked (below: "a live picture" for what's on stdout).
//     On stderr, a JSON line: {"ready":true,"w":…,"h":…,"codec":"h264"|"jpeg"} once it's started,
//     {"error":"…"} when it can't or stops (the screen locked, the window closed), then it exits 4.
//     Stops when stdin closes, on SIGTERM, or when its parent goes.
//   --exclude <window id,…>, with thumbs, shot and stream: those windows left out of the picture, as if
//     they weren't there (Bridge AI's own companion over the screen and its badge: desktop/remote.js),
//     whatever their level or sharing type. A stream takes a line "exclude <window id,…>" on stdin too
//     (the list now, all of it), and says {"excluded":[…],"matched":[…]} once it's taken (matched: the
//     ones it found, shown yet or not); its ready line says both too.
// --test, with any of them: made-up screens and pictures, without ScreenCaptureKit or any permission
// (the tests' own; it never looks at the screen then). Window 77 is a made-up companion over Test
// Display (a magenta block at 100,100, 200 x 100 points), drawn unless it's excluded.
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
// (--exclude and its list taken out first: what's left is the command and its own arguments.)
func idsOf(_ s: String) -> Set<UInt32> { Set(s.split(separator: ",").compactMap { UInt32($0.trimmingCharacters(in: .whitespaces)) }.prefix(64)) }
var excluded: Set<UInt32> = []
let args: [String] = {
  var a = Array(CommandLine.arguments.dropFirst()).filter { $0 != "--test" }
  if let i = a.firstIndex(of: "--exclude") {
    if i + 1 < a.count { excluded = idsOf(a[i + 1]); a.remove(at: i + 1) }
    a.remove(at: i)
  }
  return a
}()
let test = CommandLine.arguments.contains("--test")
// A screen's picture without the windows asked to be left out: found among every window, on screen
// or not yet (one made but not shown when the stream starts is left out once it shows).
var matched: [UInt32] = []
func leftOut() async -> [SCWindow] {
  if excluded.isEmpty { matched = []; return [] }
  guard let all = try? await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false) else { matched = []; return [] }
  let list = all.windows.filter { excluded.contains($0.windowID) }
  matched = list.map { $0.windowID }.sorted()
  return list
}
func filterFor(_ d: SCDisplay, _ c: SCShareableContent) async -> SCContentFilter {
  SCContentFilter(display: d, excludingWindows: await leftOut())
}
// (The tests' build: window 77, the made-up companion, on screen; 78 made but not shown yet.)
func testMatched() -> [UInt32] { excluded.intersection([FAKE_COMPANION, 78]).sorted() }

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
func png(_ image: CGImage) -> Data? {
  let data = NSMutableData()
  guard let dest = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil) else { return nil }
  CGImageDestinationAddImage(dest, image, nil)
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
// The made-up companion window: on Test Display, at 100,100 (points), 200 x 100.
let FAKE_COMPANION: UInt32 = 77
func fakePicture(_ w: Int, _ h: Int, _ n: Int, screen: String? = nil) -> CGImage? {
  guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue) else { return nil }
  let hue = CGFloat(n % 36) / 36
  ctx.setFillColor(NSColor(hue: hue, saturation: 0.6, brightness: 0.7, alpha: 1).cgColor)
  ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
  ctx.setFillColor(NSColor.white.cgColor)
  ctx.fill(CGRect(x: (n * 7) % max(1, w - 20), y: h / 2, width: 20, height: 20))
  if screen == "screen:1" && !excluded.contains(FAKE_COMPANION) {
    // (Points to this picture's pixels: Test Display is 1280 x 800 points. CG's y goes up.)
    let k = Double(w) / 1280
    ctx.setFillColor(NSColor(red: 1, green: 0, blue: 1, alpha: 1).cgColor)
    ctx.fill(CGRect(x: 100 * k, y: Double(h) - 200 * k, width: 200 * k, height: 100 * k))
  }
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
  // Built a key at a time: one big mixed literal is too slow for some compilers to type-check.
  let scale: Double = b.width > 0 ? Double(pw) / Double(b.width) : 1
  var bounds: [String: Double] = [:]
  bounds["x"] = Double(b.origin.x)
  bounds["y"] = Double(b.origin.y)
  bounds["width"] = Double(b.width)
  bounds["height"] = Double(b.height)
  var info: [String: Any] = [:]
  info["id"] = "screen:\(id)"
  info["display_id"] = "\(id)"
  info["name"] = displayName(id)
  info["w"] = pw
  info["h"] = ph
  info["scale"] = scale
  info["primary"] = CGDisplayIsMain(id) != 0
  info["bounds"] = bounds
  return info
}
// Windows a person would pick: on screen, at the normal level, of an app, not tiny.
func pickable(_ w: SCWindow) -> Bool {
  guard w.isOnScreen, w.windowLayer == 0, w.owningApplication != nil else { return false }
  return w.frame.width >= 40 && w.frame.height >= 40
}
// The windows on screen, front to back (window number -> place), from the window server's own order.
func frontToBack() -> [UInt32: Int] {
  guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return [:] }
  var order: [UInt32: Int] = [:]
  for (i, w) in list.enumerated() {
    if let n = w[kCGWindowNumber as String] as? NSNumber, order[n.uint32Value] == nil { order[n.uint32Value] = i }
  }
  return order
}
func windowInfo(_ w: SCWindow, _ z: Int? = nil) -> [String: Any] {
  var info: [String: Any] = [:]
  info["id"] = "window:\(w.windowID)"
  info["name"] = w.title ?? ""
  info["app"] = w.owningApplication?.applicationName ?? ""
  info["bundle"] = w.owningApplication?.bundleIdentifier ?? ""
  info["x"] = Int(w.frame.origin.x)
  info["y"] = Int(w.frame.origin.y)
  info["w"] = Int(w.frame.width)
  info["h"] = Int(w.frame.height)
  if let z = z { info["z"] = z }
  return info
}
func content() async throws -> SCShareableContent { try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true) }

func list() async {
  if test { return out(["screens": FAKE_SCREENS, "windows": [["id": "window:7", "name": "Test Window", "app": "Test", "bundle": "dev.bridge-ai.test", "x": 100, "y": 80, "w": 1200, "h": 800]]]) }
  do {
    let c = try await content()
    // (Front to back: the window in front first, so the 60 kept are the ones a person sees.)
    let z = frontToBack()
    let sorted = c.windows.filter(pickable).sorted { (z[$0.windowID] ?? Int.max) < (z[$1.windowID] ?? Int.max) }
    let windows: [[String: Any]] = sorted.prefix(60).map { windowInfo($0, z[$0.windowID]) }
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
      guard let img = try? await SCScreenshotManager.captureImage(contentFilter: await filterFor(d, c), configuration: cfg), let data = jpeg(img, 0.7) else { continue }
      list.append(["id": "screen:\(d.displayID)", "data": "data:image/jpeg;base64,\(data.base64EncodedString())"])
    }
    out(list)
  } catch { out(["error": "failed", "why": String(describing: error).prefix(200)]); exit(1) }
}

// ---------- one picture (Screenshot Studio) ----------
// At the screen's or window's own pixels (Retina's twice its points), as ScreenCaptureKit gives it:
// a window by itself, so what's over it isn't in it, nor its shadow.
func shot(_ id: String) async {
  let gone = { () -> Never in note(["error": "gone"]); exit(4) }
  let give = { (img: CGImage?) -> Never in
    guard let img = img, let d = png(img) else { note(["error": "failed", "why": "the picture couldn't be made"]); exit(4) }
    _ = writeAll(1, d)
    exit(0)
  }
  if test {
    if let s = FAKE_SCREENS.first(where: { $0["id"] as? String == id }) { give(fakePicture(s["w"] as! Int, s["h"] as! Int, 1, screen: id)) }
    if id == "window:7" { give(fakePicture(1200, 800, 2)) }
    gone()
  }
  do {
    let c = try await content()
    let filter: SCContentFilter
    let cfg = SCStreamConfiguration()
    if id.hasPrefix("screen:"), let did = UInt32(id.dropFirst(7)), let d = c.displays.first(where: { $0.displayID == did }) {
      filter = await filterFor(d, c)
      let info = screenInfo(d)
      cfg.width = info["w"] as? Int ?? d.width
      cfg.height = info["h"] as? Int ?? d.height
    } else if id.hasPrefix("window:"), let wid = UInt32(id.dropFirst(7)), let w = c.windows.first(where: { $0.windowID == wid && pickable($0) }) {
      filter = SCContentFilter(desktopIndependentWindow: w)
      let k = Double(filter.pointPixelScale)
      cfg.width = max(1, Int((w.frame.width * k).rounded()))
      cfg.height = max(1, Int((w.frame.height * k).rounded()))
      cfg.ignoreShadowsSingleWindow = true
    } else { gone() }
    cfg.showsCursor = false
    cfg.captureResolution = .best
    give(try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: cfg))
  } catch {
    note(["error": "failed", "why": String(describing: error).prefix(200)])
    exit(4)
  }
}

// ---------- a live picture ----------
// Each message on stdout: 4 bytes (big-endian) of length L, then L bytes, the first its kind:
//   1 JPEG     4 bytes of width, 4 of height, the JPEG
//   2 H.264's settings (before the first picture, and again whenever they change): 4 bytes of width,
//              4 of height, 1 byte of the codec's name's length, the name (avc1.PPCCLL, as WebCodecs
//              takes it), then the avcC record (its description)
//   3 H.264    1 byte: 1 for a key frame, 8 bytes of time (microseconds), the frame (AVCC: each NAL
//              unit after 4 bytes of its length)
//   4 epoch    4 bytes: the filter the pictures after it were taken with (1 as it starts, one more
//              each time what's left out changes: "excluded" and "matched" say which), before the
//              first picture of each, so a reader drops any taken before what it left out was
// A line "key" on stdin: the next picture is a key frame (a viewer that dropped some starts again).
func message(_ kind: UInt8, _ body: Data) {
  var head = Data(count: 5)
  head.withUnsafeMutableBytes { p in
    p.storeBytes(of: UInt32(1 + body.count).bigEndian, toByteOffset: 0, as: UInt32.self)
    p.storeBytes(of: kind, toByteOffset: 4, as: UInt8.self)
  }
  if !writeAll(1, head + body) { exit(0) } // nobody reading
}
func be32(_ v: Int) -> Data { var x = UInt32(v).bigEndian; return Data(bytes: &x, count: 4) }
// Which filter a picture was taken with: the one in force since filterFrom (host time) is epoch, and a
// picture taken before that (one still on its way) the one before. Each epoch said (kind 4) before
// its first picture, the two written together.
let epochLock = NSLock()
var epoch: UInt32 = 1
var filterFrom = CMTime.zero
func epochOf(_ pts: CMTime?) -> UInt32 {
  epochLock.lock(); defer { epochLock.unlock() }
  if let pts, pts.isValid, epoch > 1, CMTimeCompare(pts, filterFrom) < 0 { return epoch - 1 }
  return epoch
}
func newEpoch() -> UInt32 {
  epochLock.lock(); defer { epochLock.unlock() }
  epoch += 1
  filterFrom = CMClockGetTime(CMClockGetHostTimeClock())
  return epoch
}
let outLock = NSLock()
var saidEpoch: UInt32 = 0
func tagged(_ e: UInt32, _ write: () -> Void) {
  outLock.lock(); defer { outLock.unlock() }
  if e != saidEpoch { saidEpoch = e; message(4, be32(Int(e))) }
  write()
}
func be64(_ v: UInt64) -> Data { var x = v.bigEndian; return Data(bytes: &x, count: 8) }
func frame(_ img: CGImage, _ quality: Double) {
  guard let data = jpeg(img, quality) else { return }
  message(1, be32(img.width) + be32(img.height) + data)
}
var lastFrame = Data()

// H.264 through VideoToolbox, on the Mac's own (hardware) encoder: for the stream between this Mac's
// helper and the page that sends it on, so as good as the picture is, at up to the rate asked.
final class Encoder {
  let session: VTCompressionSession
  let w: Int, h: Int
  var forceKey = true
  var said: Data? // the avcC last sent
  let start = DispatchTime.now().uptimeNanoseconds
  init?(w: Int, h: Int, fps: Int) {
    var s: VTCompressionSession?
    let spec = [kVTVideoEncoderSpecification_EnableHardwareAcceleratedVideoEncoder: true] as CFDictionary
    guard VTCompressionSessionCreate(allocator: nil, width: Int32(w), height: Int32(h), codecType: kCMVideoCodecType_H264, encoderSpecification: spec, imageBufferAttributes: nil, compressedDataAllocator: nil, outputCallback: nil, refcon: nil, compressionSessionOut: &s) == noErr, let session = s else { return nil }
    self.session = session
    self.w = w
    self.h = h
    let bits = min(40_000_000, max(4_000_000, w * h * 4))
    let props: [CFString: Any] = [
      kVTCompressionPropertyKey_RealTime: true,
      kVTCompressionPropertyKey_ProfileLevel: kVTProfileLevel_H264_High_AutoLevel,
      kVTCompressionPropertyKey_AllowFrameReordering: false,
      kVTCompressionPropertyKey_AverageBitRate: bits,
      kVTCompressionPropertyKey_ExpectedFrameRate: fps,
      kVTCompressionPropertyKey_MaxKeyFrameInterval: fps * 4,
      kVTCompressionPropertyKey_MaxKeyFrameIntervalDuration: 4,
    ]
    for (k, v) in props { VTSessionSetProperty(session, key: k, value: v as CFTypeRef) }
    if VTCompressionSessionPrepareToEncodeFrames(session) != noErr { VTCompressionSessionInvalidate(session); return nil }
  }
  func encode(_ pixels: CVPixelBuffer, _ ep: UInt32) {
    let us = (DispatchTime.now().uptimeNanoseconds - start) / 1000
    let pts = CMTime(value: CMTimeValue(us), timescale: 1_000_000)
    let opts: CFDictionary? = forceKey ? [kVTEncodeFrameOptionKey_ForceKeyFrame: true] as CFDictionary : nil
    forceKey = false
    VTCompressionSessionEncodeFrame(session, imageBuffer: pixels, presentationTimeStamp: pts, duration: .invalid, frameProperties: opts, infoFlagsOut: nil) { [weak self] status, _, sb in
      guard status == noErr, let sb = sb, let self = self else { return }
      tagged(ep) { self.emit(sb, us) }
    }
  }
  func emit(_ sb: CMSampleBuffer, _ us: UInt64) {
    let notSync = ((CMSampleBufferGetSampleAttachmentsArray(sb, createIfNecessary: false) as? [[CFString: Any]])?.first?[kCMSampleAttachmentKey_NotSync] as? Bool) ?? false
    let key = !notSync
    if let fd = CMSampleBufferGetFormatDescription(sb),
       let atoms = CMFormatDescriptionGetExtension(fd, extensionKey: kCMFormatDescriptionExtension_SampleDescriptionExtensionAtoms) as? [String: Any],
       let avcC = atoms["avcC"] as? Data, avcC.count > 4, avcC != said {
      said = avcC
      let codec = String(format: "avc1.%02x%02x%02x", avcC[avcC.startIndex + 1], avcC[avcC.startIndex + 2], avcC[avcC.startIndex + 3])
      let name = Data(codec.utf8)
      message(2, be32(w) + be32(h) + Data([UInt8(name.count)]) + name + avcC)
    }
    guard let block = CMSampleBufferGetDataBuffer(sb) else { return }
    let len = CMBlockBufferGetDataLength(block)
    var data = Data(count: len)
    let ok = data.withUnsafeMutableBytes { p in CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: len, destination: p.baseAddress!) == kCMBlockBufferNoErr }
    if ok { message(3, Data([key ? 1 : 0]) + be64(us) + data) }
  }
}
// The first size this Mac's encoder takes, of what's asked and then smaller (4K-wide, then 1920),
// or nil (then JPEG).
func encoderFor(_ w: Int, _ h: Int, _ fps: Int) -> Encoder? {
  for (mw, mh) in [(w, h), (3840, 2160), (1920, 1200)] {
    let (ew, eh) = fit(w, h, mw, mh)
    if let e = Encoder(w: ew, h: eh, fps: fps) { return e }
  }
  return nil
}
var encoder: Encoder?
var useH264 = true

final class Sink: NSObject, SCStreamOutput, SCStreamDelegate {
  let quality: Double
  init(quality: Double) { self.quality = quality }
  func stream(_ stream: SCStream, didOutputSampleBuffer sb: CMSampleBuffer, of type: SCStreamOutputType) {
    guard type == .screen, sb.isValid,
          let infos = CMSampleBufferGetSampleAttachmentsArray(sb, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
          let raw = infos.first?[.status] as? Int, SCFrameStatus(rawValue: raw) == .complete,
          let pixels = CMSampleBufferGetImageBuffer(sb) else { return }
    let ep = epochOf(CMSampleBufferGetPresentationTimeStamp(sb))
    if let e = encoder { e.encode(pixels, ep); return }
    var img: CGImage?
    VTCreateCGImageFromCVPixelBuffer(pixels, options: nil, imageOut: &img)
    if let img = img { tagged(ep) { frame(img, quality) } }
  }
  func stream(_ stream: SCStream, didStopWithError error: Error) {
    note(["error": "stopped", "why": String(describing: error).prefix(200)])
    exit(4)
  }
}
var running: SCStream?
var sink: Sink?
var streamDisplay: SCDisplay?
// The windows left out, changed while it streams (a line "exclude <ids>"): the screen's filter again,
// without them.
func excludeNow(_ ids: Set<UInt32>) {
  excluded = ids
  if test { note(["excluded": excluded.sorted(), "matched": testMatched(), "epoch": newEpoch()]); return }
  Task {
    guard let d = streamDisplay, let s = running, let c = try? await content() else { note(["excluded": excluded.sorted(), "matched": [UInt32]()]); return }
    do { try await s.updateContentFilter(await filterFor(d, c)); note(["excluded": excluded.sorted(), "matched": matched, "epoch": newEpoch()]) } catch { note(["error": "exclude", "why": String(describing: error).prefix(200)]) }
  }
}
// A made-up screen for the tests (and for measuring): text-like lines that scroll, a box that moves.
func fakePixels(_ w: Int, _ h: Int, _ n: Int) -> CVPixelBuffer? {
  var pb: CVPixelBuffer?
  let attrs = [kCVPixelBufferIOSurfacePropertiesKey: [:], kCVPixelBufferCGImageCompatibilityKey: true, kCVPixelBufferCGBitmapContextCompatibilityKey: true] as CFDictionary
  guard CVPixelBufferCreate(nil, w, h, kCVPixelFormatType_32BGRA, attrs, &pb) == kCVReturnSuccess, let p = pb else { return nil }
  CVPixelBufferLockBaseAddress(p, [])
  defer { CVPixelBufferUnlockBaseAddress(p, []) }
  guard let ctx = CGContext(data: CVPixelBufferGetBaseAddress(p), width: w, height: h, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(p), space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) else { return nil }
  ctx.setFillColor(NSColor(white: 0.97, alpha: 1).cgColor)
  ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
  ctx.setFillColor(NSColor(white: 0.25, alpha: 1).cgColor)
  let line = max(8, h / 60)
  for i in 0..<(h / line) {
    let y = (i * line + n * 2) % h
    let len = (w / 3) + ((i * 97) % (w / 2))
    ctx.fill(CGRect(x: w / 20, y: y, width: len, height: max(2, line / 3)))
  }
  ctx.setFillColor(NSColor(hue: CGFloat(n % 60) / 60, saturation: 0.7, brightness: 0.8, alpha: 1).cgColor)
  ctx.fill(CGRect(x: (n * 13) % max(1, w - 200), y: h / 3, width: 200, height: 120))
  return p
}
func stream(_ id: String, _ maxW: Int, _ maxH: Int, _ fps: Int, _ quality: Double) async {
  if test {
    // (Made up at the size asked, up to a 4K screen's: 3840 x 2400.)
    let (w, h) = fit(3840, 2400, maxW, maxH)
    encoder = useH264 ? encoderFor(w, h, fps) : nil
    note(["ready": true, "w": encoder?.w ?? w, "h": encoder?.h ?? h, "codec": encoder == nil ? "jpeg" : "h264", "excluded": excluded.sorted(), "matched": testMatched(), "epoch": 1])
    var n = 0
    let t = DispatchSource.makeTimerSource(queue: DispatchQueue(label: "bridgecapture.test"))
    t.schedule(deadline: .now(), repeating: 1 / Double(max(1, fps)))
    t.setEventHandler {
      n += 1
      let ep = epochOf(nil)
      if let e = encoder { if let p = fakePixels(e.w, e.h, n) { e.encode(p, ep) } } else if let p = fakePixels(w, h, n) {
        var img: CGImage?
        VTCreateCGImageFromCVPixelBuffer(p, options: nil, imageOut: &img)
        if let img = img { tagged(ep) { frame(img, quality) } }
      }
    }
    t.resume()
    timers.append(t)
    return
  }
  do {
    let c = try await content()
    let filter: SCContentFilter
    var size: (Int, Int)
    if id.hasPrefix("screen:"), let did = UInt32(id.dropFirst(7)), let d = c.displays.first(where: { $0.displayID == did }) {
      filter = await filterFor(d, c)
      streamDisplay = d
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
    var (w, h) = fit(size.0, size.1, maxW, maxH)
    encoder = useH264 ? encoderFor(w, h, fps) : nil
    if let e = encoder { (w, h) = (e.w, e.h) }
    let cfg = SCStreamConfiguration()
    cfg.width = w
    cfg.height = h
    cfg.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(max(1, min(60, fps))))
    // (The encoder's own kind of picture, so nothing is converted on the way; JPEG wants RGB.)
    cfg.pixelFormat = encoder != nil ? kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange : kCVPixelFormatType_32BGRA
    cfg.showsCursor = true
    cfg.queueDepth = 5
    let s = SCStream(filter: filter, configuration: cfg, delegate: nil)
    let k = Sink(quality: quality)
    try s.addStreamOutput(k, type: .screen, sampleHandlerQueue: DispatchQueue(label: "bridgecapture.frames"))
    try await s.startCapture()
    running = s
    sink = k
    note(["ready": true, "w": w, "h": h, "codec": encoder == nil ? "jpeg" : "h264", "excluded": excluded.sorted(), "matched": matched, "epoch": 1])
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
if !["list", "thumbs", "stream", "shot"].contains(cmd) { FileHandle.standardError.write("usage: bridgecapture list | thumbs <px> | stream <id> <w> <h> <fps> <quality> [codec] | shot <id> [--exclude <ids>] [--test]\n".data(using: .utf8)!); exit(2) }
if !allowed() {
  if cmd == "stream" || cmd == "shot" { note(["error": "not-allowed"]) } else { out(["error": "not-allowed"]) }
  exit(1)
}
Task {
  switch cmd {
  case "list": await list(); exit(0)
  case "thumbs": await thumbs(num(1, 320)); exit(0)
  case "shot": await shot(args.count >= 2 ? args[1] : ""); exit(4)
  default:
    guard args.count >= 2 else { exit(2) }
    useH264 = args.count < 7 || args[6] != "jpeg"
    await stream(args[1], max(16, min(num(2, 1920), 7680)), max(16, min(num(3, 1200), 4320)), max(1, min(num(4, 15), 60)), Double(max(10, min(num(5, 70), 100))) / 100)
    // Until stdin closes (the helper lets it go) or it's stopped; "key" asks for a key frame.
    DispatchQueue.global().async {
      var buf = ""
      while true {
        let d = FileHandle.standardInput.availableData
        if d.isEmpty { exit(0) }
        buf += String(decoding: d, as: UTF8.self)
        while let nl = buf.firstIndex(of: "\n") {
          let line = buf[..<nl]
          buf = String(buf[buf.index(after: nl)...])
          if line == "key" { encoder?.forceKey = true }
          else if line.hasPrefix("exclude") { let ids = idsOf(String(line.dropFirst(7))); DispatchQueue.main.async { excludeNow(ids) } }
        }
      }
    }
  }
}
dispatchMain()
