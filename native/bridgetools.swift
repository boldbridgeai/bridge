// bridgetools: the Mac's own Vision, PDFKit and Core Image for Bridge AI's tools (server/tools/),
// so what needs reading or seeing a page is done on this Mac and nothing leaves it.
//   bridgetools text <file>                        the text of a picture, or of each page of a PDF
//                                                  (its own text, else read off the page): JSON
//                                                  {"pages":["…"]}
//   bridgetools overlay <in.pdf> <out.pdf>         for each page with no text of its own, the words
//                                                  read off it, drawn invisibly where they are (a
//                                                  page of the same size, nothing else on it): JSON
//                                                  {"pages":[{"page":1,"lines":12}],"read":3}
//   bridgetools redact <in.pdf> <out-dir>          what to black out on stdin as JSON {"words":[…],
//                                                  "emails":true,"phones":true}; each page with any
//                                                  of it, drawn as a picture with black boxes over
//                                                  it (<out-dir>/page-<n>.jpg): JSON {"pages":[{"page":
//                                                  1,"boxes":3,"file":"…","width":612,"height":792}]}
//   bridgetools cutout <in> <out.png>              the background taken out (macOS 14 or later)
//   bridgetools faces <in> <out>                   every face blurred: JSON {"faces":2}
//   bridgetools pages <in.pdf> <out-dir>           the pages asked for on stdin as JSON {"pages":[0,
//                                                  2],"dpi":150} (from 0; none: every page), each drawn
//                                                  as the Mac's own apps draw it, as a PNG at dpi (at
//                                                  most 8000 pixels a side) on white: <out-dir>/page-
//                                                  <n>.png; JSON {"pages":[{"page":1,"file":"…",
//                                                  "width":1275,"height":1650}]}
//   bridgetools trim <in.pdf>                      for the pages on stdin ({"pages":[…]}), the white
//                                                  around what's on each, in points on the page as
//                                                  shown, looked for at scale pixels a point (2, less
//                                                  on a huge page): JSON {"pages":[{"page":1,"scale":2,"left":72,"top":
//                                                  60,"right":72,"bottom":90}]}, {"page":2,"blank":
//                                                  true} for one with nothing on it
//   bridgetools viewer get                         the app that opens PDFs here: JSON {"app":"/System
//                                                  /Applications/Preview.app","id":"com.apple.Preview",
//                                                  "name":"Preview"}, or {"app":null}
//   bridgetools viewer set <app>                   that app (its .app, one macOS says opens PDFs) made
//                                                  the one that opens them, then as get (what macOS
//                                                  made the one). Only when the person chose it.
// Exits 1 with one plain sentence on stderr when it can't, which Bridge AI shows as it is.
import AppKit
import CoreImage
import Foundation
import PDFKit
import UniformTypeIdentifiers
import Vision

func fail(_ msg: String) -> Never {
  FileHandle.standardError.write((msg + "\n").data(using: .utf8)!)
  exit(1)
}
func json(_ obj: Any) {
  guard let d = try? JSONSerialization.data(withJSONObject: obj, options: []), let s = String(data: d, encoding: .utf8) else { fail("Couldn't write the answer.") }
  print(s)
}

let args = CommandLine.arguments
let USAGE = "usage: bridgetools text|overlay|redact|cutout|faces|pages|trim <file> [out], or viewer get|set <app>"

// ---------- The app that opens PDFs ----------
// LaunchServices' own answer, never a guess: what Finder opens a PDF with now.
func viewer() -> [String: Any] {
  guard let app = NSWorkspace.shared.urlForApplication(toOpen: UTType.pdf) else { return ["app": NSNull()] }
  let b = Bundle(url: app)
  var name: String = app.deletingPathExtension().lastPathComponent
  if let n = b?.object(forInfoDictionaryKey: "CFBundleName") as? String { name = n }
  if let n = b?.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String { name = n }
  var said: [String: Any] = ["app": app.path, "name": name]
  if let id = b?.bundleIdentifier { said["id"] = id }
  return said
}
if args.count >= 3 && args[1] == "viewer" {
  if args[2] == "set" {
    guard args.count >= 4 else { fail(USAGE) }
    let app = URL(fileURLWithPath: args[3])
    guard app.pathExtension == "app", Bundle(url: app)?.bundleIdentifier != nil else { fail("That isn't an app this Mac can open PDFs with.") }
    // (Only one macOS itself says opens PDFs.)
    let real = app.resolvingSymlinksInPath().standardizedFileURL.path
    guard NSWorkspace.shared.urlsForApplications(toOpen: UTType.pdf).contains(where: { $0.resolvingSymlinksInPath().standardizedFileURL.path == real }) else { fail("That app doesn't open PDFs.") }
    var said: Error? = nil
    let wait = DispatchSemaphore(value: 0)
    NSWorkspace.shared.setDefaultApplication(at: app, toOpen: UTType.pdf) { e in said = e; wait.signal() }
    if wait.wait(timeout: .now() + 20) == .timedOut { fail("macOS didn't answer in time. Try again in a moment.") }
    if let said { fail("macOS didn't change the app that opens PDFs: \(said.localizedDescription)") }
  }
  json(viewer())
  exit(0)
}
guard args.count >= 3 else { fail(USAGE) }
let input = URL(fileURLWithPath: args[2])
let output = args.count > 3 ? URL(fileURLWithPath: args[3]) : nil

// ---------- Reading words ----------
struct Line { let text: String; let box: CGRect; let observation: VNRecognizedTextObservation }
// The lines of text Vision reads in a picture, top to bottom, each with its box in the picture's
// own units (0 to 1, from the bottom left).
func read(_ image: CGImage) -> [Line] {
  let req = VNRecognizeTextRequest()
  req.recognitionLevel = .accurate
  req.usesLanguageCorrection = true
  req.automaticallyDetectsLanguage = true
  let handler = VNImageRequestHandler(cgImage: image, options: [:])
  do { try handler.perform([req]) } catch { return [] }
  return (req.results ?? []).compactMap { o -> Line? in
    guard let t = o.topCandidates(1).first, t.confidence >= 0.3 else { return nil }
    return Line(text: t.string, box: o.boundingBox, observation: o)
  }.sorted { a, b in abs(a.box.midY - b.box.midY) > 0.01 ? a.box.midY > b.box.midY : a.box.minX < b.box.minX }
}
func openPdf(_ url: URL) -> PDFDocument {
  guard let doc = PDFDocument(url: url) else { fail("This PDF couldn't be opened: it may be damaged, or not a PDF.") }
  if doc.isLocked { fail("This PDF is locked with a password. Take the password off first (Remove Password), then try again.") }
  return doc
}
// A page as it's shown (its rotation and crop box), and the transform from the page's own space to
// that picture's, at scale points per pixel.
func shown(_ page: PDFPage) -> CGSize {
  let b = page.bounds(for: .cropBox)
  return page.rotation % 180 == 0 ? b.size : CGSize(width: b.height, height: b.width)
}
// The page as shown, turned a further quarter turns more (0 to 3, clockwise), as a picture at scale
// pixels a point; with turn, from that picture (in points) back to the page as shown.
struct Shot { let image: CGImage; let size: CGSize; let turn: CGAffineTransform }
func render(_ page: PDFPage, scale asked: CGFloat, quarters: Int = 0) -> Shot? {
  guard let cg = page.pageRef else { return nil }
  let s = shown(page)
  let scale = fitted(asked, s)
  let q = ((quarters % 4) + 4) % 4
  let size = q % 2 == 0 ? s : CGSize(width: s.height, height: s.width)
  // From the page as shown to the turned picture's points.
  let turn: CGAffineTransform = [CGAffineTransform.identity, CGAffineTransform(a: 0, b: -1, c: 1, d: 0, tx: 0, ty: s.width),
    CGAffineTransform(a: -1, b: 0, c: 0, d: -1, tx: s.width, ty: s.height), CGAffineTransform(a: 0, b: 1, c: -1, d: 0, tx: s.height, ty: 0)][q]
  let w = max(1, Int(size.width * scale)), h = max(1, Int(size.height * scale))
  guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
  ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
  ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
  ctx.scaleBy(x: scale, y: scale)
  ctx.concatenate(turn)
  ctx.concatenate(cg.getDrawingTransform(.cropBox, rect: CGRect(origin: .zero, size: s), rotate: 0, preserveAspectRatio: true))
  ctx.drawPDFPage(cg)
  guard let image = ctx.makeImage() else { return nil }
  return Shot(image: image, size: size, turn: turn.inverted())
}
// A page read: its picture as shown, or turned a quarter either way when its words run up or down
// the page (a scan saved sideways), whichever reads more.
func readPage(_ page: PDFPage) -> (Shot, [Line])? {
  guard let first = render(page, scale: SCALE) else { return nil }
  let lines = read(first.image)
  let tall = lines.filter { $0.text.count >= 3 && $0.box.height * first.size.height > $0.box.width * first.size.width * 1.5 }.count
  if lines.isEmpty || tall * 2 <= lines.count { return (first, lines) }
  // Which way its lines run (Vision's corners say, from the start of a line to its end): down the
  // page, turned back a quarter; up it, a quarter on.
  let down = lines.map { $0.observation.bottomRight.y - $0.observation.bottomLeft.y }.reduce(0, +) < 0
  guard let shot = render(page, scale: SCALE, quarters: down ? 3 : 1) else { return (first, lines) }
  let got = read(shot.image)
  let turned: Int = got.reduce(0) { $0 + $1.text.count }
  let before: Int = lines.reduce(0) { $0 + $1.text.count }
  return turned * 10 >= before * 8 ? (shot, got) : (first, lines)
}
// From a page as shown back to the page's own space: where its words are in the PDF.
func toPage(_ page: PDFPage) -> CGAffineTransform {
  guard let cg = page.pageRef else { return .identity }
  return cg.getDrawingTransform(.cropBox, rect: CGRect(origin: .zero, size: shown(page)), rotate: 0, preserveAspectRatio: true).inverted()
}
// Text of its own: enough letters that it isn't a scan with a stray word.
func ownText(_ page: PDFPage) -> String? {
  let s = (page.string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
  return s.filter { !$0.isWhitespace }.count >= 12 ? s : nil
}
let SCALE: CGFloat = 2.5
// The most pixels a page is ever drawn with (40 million: 6,300 a side, 160 MB): a page bigger than
// that at the scale asked for is drawn smaller, so no PDF can ask for gigabytes.
let MOST_PIXELS: CGFloat = 40_000_000
func fitted(_ scale: CGFloat, _ size: CGSize) -> CGFloat {
  let px: CGFloat = size.width * scale * size.height * scale
  // (A little under, so whole pixels rounded up stay within it.)
  return px > MOST_PIXELS ? scale * (MOST_PIXELS / px).squareRoot() * 0.999 : scale
}
// A picture as it's meant to be seen (its EXIF orientation applied).
func orientedImage(_ url: URL) -> CGImage? {
  guard let ci = CIImage(contentsOf: url, options: [.applyOrientationProperty: true]) else { return nil }
  return CIContext().createCGImage(ci, from: ci.extent)
}

// ---------- Commands ----------
switch args[1] {
case "text":
  let ext = input.pathExtension.lowercased()
  if ext == "pdf" {
    let doc = openPdf(input)
    var pages: [String] = []
    for i in 0..<doc.pageCount {
      guard let page = doc.page(at: i) else { continue }
      if let own = ownText(page) { pages.append(own); continue }
      pages.append(readPage(page).map { $0.1.map { $0.text }.joined(separator: "\n") } ?? "")
    }
    json(["pages": pages])
  } else {
    guard let img = orientedImage(input) else { fail("This picture couldn't be opened.") }
    json(["pages": [read(img).map { $0.text }.joined(separator: "\n")]])
  }

case "overlay":
  guard let output else { fail("usage: bridgetools overlay <in.pdf> <out.pdf>") }
  let doc = openPdf(input)
  guard let ctx = CGContext(output as CFURL, mediaBox: nil, [kCGPDFContextCreator: "Bridge AI"] as CFDictionary) else { fail("Couldn't write the searchable copy.") }
  var out: [[String: Any]] = []
  var readCount = 0
  for i in 0..<doc.pageCount {
    guard let page = doc.page(at: i) else { continue }
    var media = page.bounds(for: .mediaBox)
    let info: [CFString: Any] = [kCGPDFContextMediaBox: NSData(bytes: &media, length: MemoryLayout<CGRect>.size)]
    ctx.beginPDFPage(info as CFDictionary)
    var lines = 0
    if ownText(page) == nil, let (shot, found) = readPage(page) {
      readCount += 1
      let size = shot.size
      ctx.saveGState()
      // Drawn in the picture's points: from them to the page as shown, then to the page's own space.
      ctx.concatenate(shot.turn.concatenating(toPage(page)))
      ctx.setTextDrawingMode(.invisible)
      // Its size picked so the line is as wide as where it was seen: no stretching and no kerning,
      // so a PDF app reads its words, and the spaces between them, as they are.
      func draw(_ text: String, _ r: CGRect, height: CGFloat) {
        guard r.width > 1, height > 1 else { return }
        let plain: [NSAttributedString.Key: Any] = [NSAttributedString.Key(kCTKernAttributeName as String): 0]
        let probe = CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: plain.merging([NSAttributedString.Key(kCTFontAttributeName as String): CTFontCreateWithName("Helvetica" as CFString, 10, nil)]) { a, _ in a }))
        let w10 = CGFloat(CTLineGetTypographicBounds(probe, nil, nil, nil))
        guard w10 > 0 else { return }
        let size = min(max(1, 10 * r.width / w10), height * 2.5)
        let line = CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: plain.merging([NSAttributedString.Key(kCTFontAttributeName as String): CTFontCreateWithName("Helvetica" as CFString, size, nil)]) { a, _ in a }))
        ctx.textMatrix = .identity
        ctx.textPosition = CGPoint(x: r.minX, y: r.minY + height * 0.18)
        CTLineDraw(line, ctx)
      }
      let px = { (b: CGRect) in CGRect(x: b.minX * size.width, y: b.minY * size.height, width: b.width * size.width, height: b.height * size.height) }
      // A line at a time, its spaces in it, sized to the line as it was seen.
      for l in found {
        let box = px(l.box)
        draw(l.text, box, height: box.height)
        lines += 1
      }
      ctx.restoreGState()
    }
    ctx.endPDFPage()
    out.append(["page": i + 1, "lines": lines])
  }
  ctx.closePDF()
  json(["pages": out, "read": readCount])

case "redact":
  guard let output else { fail("usage: bridgetools redact <in.pdf> <out-dir>") }
  let spec = (try? JSONSerialization.jsonObject(with: FileHandle.standardInput.readDataToEndOfFile())) as? [String: Any] ?? [:]
  let words = ((spec["words"] as? [String]) ?? []).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
  // A name's words with any space between them (a line break too), any case.
  var patterns: [NSRegularExpression] = words.compactMap { w in
    let parts = w.split(whereSeparator: { $0.isWhitespace }).map { NSRegularExpression.escapedPattern(for: String($0)) }
    return try? NSRegularExpression(pattern: parts.joined(separator: "\\s+"), options: [.caseInsensitive])
  }
  if spec["emails"] as? Bool == true, let r = try? NSRegularExpression(pattern: "[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}", options: [.caseInsensitive]) { patterns.append(r) }
  if spec["phones"] as? Bool == true, let r = try? NSRegularExpression(pattern: "(?<![\\w])(\\+?\\d[\\d ().-]{7,}\\d)(?![\\w])", options: []) { patterns.append(r) }
  if patterns.isEmpty { fail("Say what to black out: words, or emails or phone numbers.") }
  let doc = openPdf(input)
  try? FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
  var out: [[String: Any]] = []
  for i in 0..<doc.pageCount {
    guard let page = doc.page(at: i) else { continue }
    let size = shown(page)
    let toShown = toPage(page).inverted()
    var boxes: [CGRect] = [] // in the page as shown, in points
    // Its own text: each match, by where PDFKit drew it.
    let text = page.string ?? ""
    let ns = text as NSString
    for re in patterns {
      for m in re.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
        guard let sel = page.selection(for: m.range) else { continue }
        for line in sel.selectionsByLine() {
          let b = line.bounds(for: page)
          if b.width > 0 && b.height > 0 { boxes.append(b.applying(toShown)) }
        }
      }
    }
    // What's only in a picture of a page (a scan): read off it, each match's own part of its line,
    // and a name that runs from one line onto the next, its part on each.
    guard let (shot, found) = readPage(page) else { continue }
    func box(_ l: Line, _ nr: NSRange) {
      guard nr.length > 0, let r = Range(nr, in: l.text), let cand = l.observation.topCandidates(1).first, let b = try? cand.boundingBox(for: r)?.boundingBox else { return }
      boxes.append(CGRect(x: b.minX * shot.size.width, y: b.minY * shot.size.height, width: b.width * shot.size.width, height: b.height * shot.size.height).applying(shot.turn))
    }
    for (k, l) in found.enumerated() {
      let n = (l.text as NSString).length
      for re in patterns {
        for m in re.matches(in: l.text, range: NSRange(location: 0, length: n)) { box(l, m.range) }
        guard k + 1 < found.count else { continue }
        let next = found[k + 1]
        let joined = l.text + " " + next.text
        for m in re.matches(in: joined, range: NSRange(location: 0, length: (joined as NSString).length)) where m.range.location < n && NSMaxRange(m.range) > n + 1 {
          box(l, NSRange(location: m.range.location, length: n - m.range.location))
          box(next, NSRange(location: 0, length: NSMaxRange(m.range) - n - 1))
        }
      }
    }
    // The same words found twice (its text, and read off the picture of it): one box.
    var kept: [CGRect] = []
    for b in boxes where !kept.contains(where: { k in let i = k.intersection(b); return !i.isNull && i.width * i.height > 0.5 * min(k.width * k.height, b.width * b.height) }) { kept.append(b) }
    boxes = kept
    if boxes.isEmpty { continue }
    // The page as a picture, with a black box (a little bigger than the words) over each.
    guard let img = render(page, scale: SCALE)?.image else { continue }
    let w = img.width, h = img.height
    guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { continue }
    ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
    ctx.setFillColor(CGColor(red: 0, green: 0, blue: 0, alpha: 1))
    let k = CGFloat(w) / size.width
    for b in boxes { ctx.fill(CGRect(x: b.minX * k, y: b.minY * k, width: b.width * k, height: b.height * k).insetBy(dx: -2 * k, dy: -1.5 * k)) }
    guard let done = ctx.makeImage() else { continue }
    let file = output.appendingPathComponent("page-\(i + 1).jpg")
    guard let dest = CGImageDestinationCreateWithURL(file as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else { fail("Couldn't write the blacked-out page.") }
    CGImageDestinationAddImage(dest, done, [kCGImageDestinationLossyCompressionQuality: 0.88] as CFDictionary)
    if !CGImageDestinationFinalize(dest) { fail("Couldn't write the blacked-out page.") }
    out.append(["page": i + 1, "boxes": boxes.count, "file": file.path, "width": size.width, "height": size.height])
  }
  json(["pages": out])

case "cutout":
  guard let output else { fail("usage: bridgetools cutout <in> <out.png>") }
  guard #available(macOS 14.0, *) else { fail("Removing a background needs macOS 14 or later.") }
  guard let ci = CIImage(contentsOf: input, options: [.applyOrientationProperty: true]) else { fail("This picture couldn't be opened.") }
  let req = VNGenerateForegroundInstanceMaskRequest()
  let handler = VNImageRequestHandler(ciImage: ci, options: [:])
  do { try handler.perform([req]) } catch { fail("Couldn't look at the picture: \(error.localizedDescription)") }
  guard let result = req.results?.first, !result.allInstances.isEmpty else { fail("Nothing stands out in front of a background in this picture, so there's nothing to cut out.") }
  guard let buf = try? result.generateMaskedImage(ofInstances: result.allInstances, from: handler, croppedToInstancesExtent: false) else { fail("Couldn't cut it out.") }
  let masked = CIImage(cvPixelBuffer: buf)
  let ctx = CIContext()
  guard let space = CGColorSpace(name: CGColorSpace.sRGB) else { fail("Couldn't write the picture.") }
  do { try ctx.writePNGRepresentation(of: masked, to: output, format: .RGBA8, colorSpace: space) } catch { fail("Couldn't write the picture: \(error.localizedDescription)") }
  json(["ok": true])

case "faces":
  guard let output else { fail("usage: bridgetools faces <in> <out>") }
  guard let ci = CIImage(contentsOf: input, options: [.applyOrientationProperty: true]) else { fail("This picture couldn't be opened.") }
  let ext = ci.extent
  var rects: [CGRect] = []
  // --rect x,y,w,h (0 to 1, from the bottom left): blur that part as a face (the tests' way to check
  // the blur itself).
  if let at = args.firstIndex(of: "--rect"), at + 1 < args.count {
    let v = args[at + 1].split(separator: ",").compactMap { Double($0) }
    if v.count == 4 { rects.append(CGRect(x: v[0] * ext.width, y: v[1] * ext.height, width: v[2] * ext.width, height: v[3] * ext.height)) }
  } else {
    let req = VNDetectFaceRectanglesRequest()
    do { try VNImageRequestHandler(ciImage: ci, options: [:]).perform([req]) } catch { fail("Couldn't look at the picture: \(error.localizedDescription)") }
    rects = (req.results ?? []).map { o in CGRect(x: o.boundingBox.minX * ext.width + ext.minX, y: o.boundingBox.minY * ext.height + ext.minY, width: o.boundingBox.width * ext.width, height: o.boundingBox.height * ext.height) }
  }
  if rects.isEmpty { json(["faces": 0]); exit(0) }
  var outImage = ci
  for r in rects {
    let grow = r.insetBy(dx: -r.width * 0.2, dy: -r.height * 0.25).intersection(ext)
    let sigma = max(8, max(grow.width, grow.height) * 0.12)
    let pixel = ci.clampedToExtent().applyingFilter("CIPixellate", parameters: [kCIInputScaleKey: max(6, grow.width / 10), kCIInputCenterKey: CIVector(x: grow.midX, y: grow.midY)])
    let blurred = pixel.applyingGaussianBlur(sigma: Double(sigma)).cropped(to: grow)
    outImage = blurred.composited(over: outImage)
  }
  let ctx = CIContext()
  guard let cg = ctx.createCGImage(outImage.cropped(to: ext), from: ext) else { fail("Couldn't blur the faces.") }
  let type: UTType = ["png"].contains(output.pathExtension.lowercased()) ? .png : ["heic", "heif"].contains(output.pathExtension.lowercased()) ? .heic : .jpeg
  guard let dest = CGImageDestinationCreateWithURL(output as CFURL, type.identifier as CFString, 1, nil) else { fail("Couldn't write the picture.") }
  CGImageDestinationAddImage(dest, cg, [kCGImageDestinationLossyCompressionQuality: 0.9] as CFDictionary)
  if !CGImageDestinationFinalize(dest) { fail("Couldn't write the picture.") }
  json(["faces": rects.count])

case "pages", "trim":
  let spec = (try? JSONSerialization.jsonObject(with: FileHandle.standardInput.readDataToEndOfFile())) as? [String: Any] ?? [:]
  let doc = openPdf(input)
  let listed: [Any] = (spec["pages"] as? [Any]) ?? []
  let asked: [Int] = listed.compactMap { ($0 as? NSNumber)?.intValue }.filter { $0 >= 0 && $0 < doc.pageCount }
  let which: [Int] = asked.isEmpty ? Array(0..<doc.pageCount) : asked
  let srgb = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
  // A page as shown (its rotation and crop box) at scale pixels a point, on white, as Preview draws it.
  func picture(_ page: PDFPage, _ scale: CGFloat) -> CGImage? {
    guard let cg = page.pageRef else { return nil }
    let s = shown(page)
    // (Whole pixels, up, but not for a float's last digit: 792 points at 150 DPI is 1650, not 1651.)
    let w = max(1, Int((s.width * scale - 1e-6).rounded(.up))), h = max(1, Int((s.height * scale - 1e-6).rounded(.up)))
    guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: srgb, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
    ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
    ctx.interpolationQuality = .high
    ctx.setShouldSmoothFonts(false)
    ctx.scaleBy(x: CGFloat(w) / s.width, y: CGFloat(h) / s.height)
    ctx.concatenate(cg.getDrawingTransform(.cropBox, rect: CGRect(origin: .zero, size: s), rotate: 0, preserveAspectRatio: true))
    ctx.drawPDFPage(cg)
    return ctx.makeImage()
  }
  // The white around what's on a picture of a page: its margins in pixels, or nil for a blank one.
  func margins(_ img: CGImage) -> (Int, Int, Int, Int)? {
    guard let data = img.dataProvider?.data, let p = CFDataGetBytePtr(data) else { return nil }
    let w = img.width, h = img.height, stride = img.bytesPerRow, step = img.bitsPerPixel / 8
    var minX = w, minY = h, maxX = -1, maxY = -1
    for y in 0..<h {
      let r = p + y * stride
      for x in 0..<w {
        let px = r + x * step
        if px[0] < 245 || px[1] < 245 || px[2] < 245 {
          if x < minX { minX = x }
          if x > maxX { maxX = x }
          if y < minY { minY = y }
          if y > maxY { maxY = y }
        }
      }
    }
    return maxX < minX ? nil : (minX, minY, w - 1 - maxX, h - 1 - maxY)
  }
  var out: [Any] = []
  if args[1] == "pages" {
    guard let output else { fail("usage: bridgetools pages <in.pdf> <out-dir>") }
    let asks: Double = (spec["dpi"] as? NSNumber)?.doubleValue ?? 150
    let dpi: Double = max(36, min(600, asks))
    try? FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
    for i in which {
      // (A page's pictures let go of as it's done, not at the end: a long PDF holds one at a time.)
      autoreleasepool {
        guard let page = doc.page(at: i) else { return }
        let s = shown(page)
        // At dpi, but never past 8000 pixels a side (as PDF to Pictures has it on every computer), nor
        // past the pixels a page may have.
        let side: CGFloat = max(1, s.width, s.height)
        let scale: CGFloat = fitted(min(CGFloat(dpi) / 72, 8000 / side), s)
        guard let img = picture(page, scale) else { fail("Page \(i + 1) couldn't be drawn.") }
        let file = output.appendingPathComponent("page-\(i + 1).png")
        guard let dest = CGImageDestinationCreateWithURL(file as CFURL, UTType.png.identifier as CFString, 1, nil) else { fail("Couldn't write the pictures.") }
        CGImageDestinationAddImage(dest, img, nil)
        if !CGImageDestinationFinalize(dest) { fail("Couldn't write the pictures.") }
        let row: [String: Any] = ["page": i + 1, "file": file.path, "width": img.width, "height": img.height]
        out.append(row)
      }
    }
  } else {
    // What's on it: anything darker than near-white, looked for at 2 pixels a point (fewer on a page
    // too big for that: scale, in the answer).
    for i in which {
      autoreleasepool {
        guard let page = doc.page(at: i) else { out.append(["page": i + 1, "blank": true]); return }
        let s = shown(page)
        let scale = fitted(2, s)
        guard let img = picture(page, scale), let m = margins(img) else { out.append(["page": i + 1, "blank": true]); return }
        // (The picture's rows run from the top of the page as shown.)
        let kx: CGFloat = s.width / CGFloat(img.width)
        let ky: CGFloat = s.height / CGFloat(img.height)
        // (A key at a time: GitHub's runners' compiler can't type-check it as one literal in time.)
        var found: [String: Any] = ["page": i + 1, "scale": Double(scale)]
        found["left"] = Double(CGFloat(m.0) * kx)
        found["top"] = Double(CGFloat(m.1) * ky)
        found["right"] = Double(CGFloat(m.2) * kx)
        found["bottom"] = Double(CGFloat(m.3) * ky)
        out.append(found)
      }
    }
  }
  json(["pages": out])

default:
  fail(USAGE)
}
