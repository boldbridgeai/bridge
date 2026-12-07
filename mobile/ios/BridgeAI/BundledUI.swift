import Foundation
import WebKit

// Bridge AI's own UI bundled in the app, to run with no computer behind it: the demo. Each is a
// folder in the app (built by project.yml's pre-build script) served from bridge-ui://<name>/, so
// each has an address, and storage, of its own, apart from your computers.
//
// The phone's own tools (tools/, when the app has them) are also given what you shared from another
// app, a file at a time, as the phone page is (SharedFiles.serve): bridge-ui://tools/_relay/shared/<id>/<n>.
final class BundledUI: NSObject, WKURLSchemeHandler {
    static let scheme = "bridge-ui"
    var shared: ((String, String?) -> (status: Int, headers: [String: String], body: Data)?)?
    static func url(_ name: String) -> URL { URL(string: "\(scheme)://\(name)/index.html")! }
    static func has(_ name: String) -> Bool { Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: name) != nil }

    private static let types = [
        "html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8",
        "svg": "image/svg+xml", "png": "image/png", "json": "application/json",
    ]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, let name = url.host else { return }
        if name == "tools", url.path.hasPrefix("/_relay/shared/"), task.request.httpMethod ?? "GET" == "GET",
           let (status, headers, body) = shared?(url.path, task.request.value(forHTTPHeaderField: "Range")) {
            task.didReceive(HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!)
            task.didReceive(body)
            return task.didFinish()
        }
        // Only files inside that UI's own folder.
        let root = Bundle.main.bundleURL.appendingPathComponent(name, isDirectory: true).standardizedFileURL
        let file = root.appendingPathComponent(url.path.isEmpty || url.path == "/" ? "index.html" : String(url.path.dropFirst())).standardizedFileURL
        let data = file.path.hasPrefix(root.path + "/") ? try? Data(contentsOf: file) : nil
        let type = data == nil ? "text/plain" : Self.types[file.pathExtension.lowercased()] ?? "application/octet-stream"
        task.didReceive(HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": type, "Cache-Control": "no-cache"])!)
        task.didReceive(data ?? Data())
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
