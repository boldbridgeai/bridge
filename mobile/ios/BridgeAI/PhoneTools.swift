import CoreImage
import ImageIO
import UIKit
import UniformTypeIdentifiers
import Vision
import VisionKit
import WebKit

// The phone's own tools (src/phonetools), what only the app can do for them: Scan Paper (VisionKit's
// document camera, which finds the page's edges and straightens it), reading the text in a picture
// and cutting out what's in front (Vision), reading a picture the page can't, saving or sharing what
// a tool made (the share sheet, with Save to Files), and copying a password to this iPhone's
// clipboard alone (never another device's through Universal Clipboard) for 90 seconds. All of it on
// the phone: nothing here touches the network.
//
// Asked by the page of tools bundled in the app (bridge-ui://tools/) and by the phone page
// (bridge-app://app, its main frame), which asks for Bridge AI's frame (relay/web/shell.js
// bridgeRelay.tools). No frame and no other page is answered.
final class PhoneTools: NSObject, WKScriptMessageHandlerWithReply, VNDocumentCameraViewControllerDelegate {
    static let name = "tools"
    // The screen to show the scanner and the share sheet over.
    weak var host: UIViewController?
    private var scanning: ((Any?, String?) -> Void)?

    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        let origin = message.frameInfo.securityOrigin
        let ours = (origin.protocol == BundledUI.scheme && origin.host == "tools") || origin.protocol == WebViewController.scheme
        guard message.frameInfo.isMainFrame, ours, let m = message.body as? [String: Any], let op = m["op"] as? String else { return replyHandler(nil, "Not allowed") }
        let reply: (Any?, String?) -> Void = { value, error in DispatchQueue.main.async { replyHandler(value, error) } }
        switch op {
        case "caps":
            var cutout = false
            if #available(iOS 17.0, *) { cutout = true }
            reply(["scan": VNDocumentCameraViewController.isSupported, "ocr": true, "cutout": cutout, "decode": true, "save": true, "share": false, "copy": true], nil)
        case "scan": scan(reply)
        case "ocr", "cutout", "decode":
            guard let data = (m["data"] as? String).flatMap({ Data(base64Encoded: $0) }), data.count <= ToolsWork.most else { return reply(nil, "That picture couldn't be read.") }
            DispatchQueue.global(qos: .userInitiated).async {
                do { reply(try ToolsWork.run(op, data), nil) } catch { reply(nil, error.localizedDescription) }
            }
        case "save", "share": hand(m["files"], reply)
        case "copy":
            guard let text = m["text"] as? String, !text.isEmpty, text.count <= 1024 else { return reply(nil, "There's nothing to copy.") }
            UIPasteboard.general.setItems([[UTType.utf8PlainText.identifier: text]], options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(ToolsWork.clears)])
            reply(["done": true, "clears": Int(ToolsWork.clears)], nil)
        default: reply(nil, "Unknown request")
        }
    }

    // ---------- Scan Paper ----------
    // VisionKit's own camera: the person takes the pages, and each comes back straightened, as a JPEG.
    private func scan(_ reply: @escaping (Any?, String?) -> Void) {
        guard VNDocumentCameraViewController.isSupported else { return reply(nil, "This iPhone can't scan documents.") }
        guard scanning == nil, let host = top() else { return reply(nil, "A scan is already open.") }
        scanning = reply
        let camera = VNDocumentCameraViewController()
        camera.delegate = self
        host.present(camera, animated: true)
    }

    func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
        let images = (0..<scan.pageCount).map { scan.imageOfPage(at: $0) }
        controller.dismiss(animated: true)
        let reply = scanning
        scanning = nil
        DispatchQueue.global(qos: .userInitiated).async {
            reply?(["pages": images.compactMap { $0.jpegData(compressionQuality: 0.85)?.base64EncodedString() }], nil)
        }
    }

    func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
        controller.dismiss(animated: true)
        scanning?(["cancelled": true], nil)
        scanning = nil
    }

    func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: Error) {
        controller.dismiss(animated: true)
        scanning?(nil, "The scan stopped: \(error.localizedDescription)")
        scanning = nil
    }

    // ---------- Saving or sharing ----------
    // The files a tool made, to the share sheet: Save to Files, AirDrop, another app, and a picture to
    // Photos. Written to a folder of their own first, and gone once the sheet closes.
    private func hand(_ given: Any?, _ reply: @escaping (Any?, String?) -> Void) {
        guard let list = given as? [[String: Any]], !list.isEmpty, list.count <= 200, let host = top() else { return reply(nil, "There's nothing to save.") }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("tools-\(UUID().uuidString)", isDirectory: true)
        var urls: [URL] = []
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            for f in list {
                guard let name = f["name"] as? String, let data = (f["data"] as? String).flatMap({ Data(base64Encoded: $0) }) else { throw ToolsWork.Problem("A file couldn't be read.") }
                // Its name only, never a path.
                let safe = String(name.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-").prefix(200))
                let url = dir.appendingPathComponent(safe.isEmpty || safe.hasPrefix(".") ? "File" : safe)
                try data.write(to: url)
                urls.append(url)
            }
        } catch {
            try? FileManager.default.removeItem(at: dir)
            return reply(nil, error.localizedDescription)
        }
        let sheet = UIActivityViewController(activityItems: urls, applicationActivities: nil)
        sheet.completionWithItemsHandler = { _, done, _, _ in
            try? FileManager.default.removeItem(at: dir)
            reply(done ? ["done": true] : ["cancelled": true], nil)
        }
        if let pop = sheet.popoverPresentationController {
            pop.sourceView = host.view
            pop.sourceRect = CGRect(x: host.view.bounds.midX, y: host.view.bounds.midY, width: 0, height: 0)
            pop.permittedArrowDirections = []
        }
        host.present(sheet, animated: true)
    }

    private func top() -> UIViewController? {
        var c = host
        while let p = c?.presentedViewController, !p.isBeingDismissed { c = p }
        return c
    }
}

// The work on a picture, off the main thread: Vision's reading of text and its cut-out, and a
// picture made a JPEG the page can read. Each takes the picture's bytes as the page sent them.
enum ToolsWork {
    struct Problem: LocalizedError {
        let message: String
        init(_ message: String) { self.message = message }
        var errorDescription: String? { message }
    }
    static let most = 80 * 1024 * 1024
    static let clears: TimeInterval = 90

    static func run(_ op: String, _ data: Data) throws -> [String: Any] {
        switch op {
        case "ocr": return ["text": try readText(data)]
        case "cutout": return ["data": try cutOut(data).base64EncodedString()]
        default:
            guard let image = UIImage(data: data), let jpeg = image.jpegData(compressionQuality: 0.92) else { throw Problem("That picture couldn't be read.") }
            return ["data": jpeg.base64EncodedString(), "type": "image/jpeg"]
        }
    }

    // Which way up the camera said it goes.
    private static func orientation(_ data: Data) -> CGImagePropertyOrientation {
        guard let src = CGImageSourceCreateWithData(data as CFData, nil),
              let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any],
              let raw = props[kCGImagePropertyOrientation] as? UInt32 else { return .up }
        return CGImagePropertyOrientation(rawValue: raw) ?? .up
    }

    // The text in it, line by line, in whatever language it's in.
    static func readText(_ data: Data) throws -> String {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = true
        if #available(iOS 16.0, *) { request.automaticallyDetectsLanguage = true }
        try VNImageRequestHandler(data: data, orientation: orientation(data), options: [:]).perform([request])
        return (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
    }

    // What's in front kept, the rest see-through, as a PNG the size of the picture (iOS 17 and later).
    static func cutOut(_ data: Data) throws -> Data {
        guard #available(iOS 17.0, *) else { throw Problem("Remove Background needs iOS 17 or later.") }
        guard let image = CIImage(data: data, options: [.applyOrientationProperty: true]) else { throw Problem("That picture couldn't be read.") }
        let handler = VNImageRequestHandler(ciImage: image, options: [:])
        let request = VNGenerateForegroundInstanceMaskRequest()
        try handler.perform([request])
        guard let found = request.results?.first, !found.allInstances.isEmpty else { throw Problem("The phone found nothing in front to keep.") }
        let masked = try found.generateMaskedImage(ofInstances: found.allInstances, from: handler, croppedToInstancesExtent: false)
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let png = CIContext().pngRepresentation(of: CIImage(cvPixelBuffer: masked), format: .RGBA8, colorSpace: space) else { throw Problem("The cut-out couldn't be made.") }
        return png
    }
}
