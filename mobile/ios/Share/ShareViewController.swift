import UIKit
import UniformTypeIdentifiers

// Bridge AI in the iPhone's share sheet, from any app: photos, videos, PDFs, any file, links and
// words. It copies them into a folder of its own in the App Group's container (SharedItems), each
// file as it is on disk (never read whole into memory), one file 2 GB at most and 50 things at once,
// then opens Bridge AI, which takes them out of the container at once and asks where they go (to a
// computer's Inbox or a folder there, one of its tools or Chief of Staff, or the phone's own tools).
// What it couldn't take (too big, too many) is said, here and in Bridge AI. If iOS doesn't let it
// open Bridge AI, it says to open it: the app looks for them as it comes to the front. Nothing is
// sent anywhere from here.
final class ShareViewController: UIViewController {
    private let card = UIView()
    private let title_ = UILabel()
    private let detail = UILabel()
    private let spinner = UIActivityIndicatorView(style: .medium)
    private let button = UIButton(type: .system)
    private var finished = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor.black.withAlphaComponent(0.25)
        card.backgroundColor = .secondarySystemBackground
        card.layer.cornerRadius = 16
        card.translatesAutoresizingMaskIntoConstraints = false
        title_.font = .preferredFont(forTextStyle: .headline)
        title_.text = "Bridge AI"
        title_.numberOfLines = 0
        detail.font = .preferredFont(forTextStyle: .subheadline)
        detail.textColor = .secondaryLabel
        detail.numberOfLines = 0
        detail.text = "Getting them ready…"
        spinner.startAnimating()
        button.setTitle("OK", for: .normal)
        button.titleLabel?.font = .preferredFont(forTextStyle: .headline)
        button.isHidden = true
        button.addTarget(self, action: #selector(done), for: .touchUpInside)
        let stack = UIStackView(arrangedSubviews: [title_, detail, spinner, button])
        stack.axis = .vertical
        stack.spacing = 8
        stack.alignment = .leading
        stack.translatesAutoresizingMaskIntoConstraints = false
        card.addSubview(stack)
        view.addSubview(card)
        NSLayoutConstraint.activate([
            card.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            card.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            card.widthAnchor.constraint(equalTo: view.widthAnchor, multiplier: 0.84),
            card.widthAnchor.constraint(lessThanOrEqualToConstant: 380),
            stack.topAnchor.constraint(equalTo: card.topAnchor, constant: 18),
            stack.bottomAnchor.constraint(equalTo: card.bottomAnchor, constant: -16),
            stack.leadingAnchor.constraint(equalTo: card.leadingAnchor, constant: 18),
            stack.trailingAnchor.constraint(equalTo: card.trailingAnchor, constant: -18),
        ])
        Task { await take() }
    }

    // ---------- taking them ----------
    private func take() async {
        guard let root = SharedItems.container() else {
            return say("Bridge AI can't take things from other apps in this build.", "Open Bridge AI and attach them from there instead.")
        }
        let id = UUID().uuidString
        let dir = root.appendingPathComponent(id, isDirectory: true)
        do { try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true) } catch {
            return say("Bridge AI couldn't take them.", "This iPhone may be out of space. \(error.localizedDescription)")
        }
        let providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
        var items: [SharedBatch.Item] = []
        var left: [SharedBatch.Left] = []
        for p in providers {
            if items.count >= SharedItems.most {
                left.append(.init(name: p.suggestedName ?? "file", size: 0, why: "many"))
                continue
            }
            let n = items.count
            if let item = await words(p, n) { items.append(item); continue }
            switch await file(p, n, into: dir) {
            case .taken(let item): items.append(item)
            case .tooBig(let name, let size): left.append(.init(name: name, size: size, why: "big"))
            case .none: continue
            }
        }
        if items.isEmpty {
            try? FileManager.default.removeItem(at: dir)
            if let big = left.first(where: { $0.why == "big" }) { return say("\(big.name) is too big to send from the phone.", "A file can be 2 GB at most.") }
            return say("Nothing here Bridge AI can take.", "Share photos, videos, files, links or words.")
        }
        let batch = SharedBatch(id: id, at: Date().timeIntervalSince1970, items: items, left: left)
        do {
            try JSONEncoder().encode(batch).write(to: dir.appendingPathComponent("batch.json"), options: .atomic)
        } catch {
            try? FileManager.default.removeItem(at: dir)
            return say("Bridge AI couldn't take them.", error.localizedDescription)
        }
        var url = URLComponents()
        url.scheme = SharedItems.scheme
        url.host = "shared"
        url.queryItems = [URLQueryItem(name: "id", value: id)]
        let big = left.filter { $0.why == "big" }.map(\.name)
        if openApp(url.url!) {
            // (What was left out is said in Bridge AI too.)
            return finish()
        }
        let why = big.isEmpty ? "" : " \(big.count == 1 ? "\(big[0]) was" : "\(big.count) files were") too big to take (2 GB at most)."
        say("Ready in Bridge AI", "Open Bridge AI to send them to your computer, or use them in Tools.\(why)")
    }

    // Words or a web link: kept in batch.json.
    private func words(_ p: NSItemProvider, _ n: Int) async -> SharedBatch.Item? {
        if p.hasItemConformingToTypeIdentifier(UTType.url.identifier), !p.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) {
            if let url = try? await p.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL, !url.isFileURL {
                return .init(n: n, kind: "link", name: url.host ?? "Link", type: "text/uri-list", size: Int64(url.absoluteString.utf8.count), text: String(url.absoluteString.prefix(SharedItems.words)))
            }
        }
        // (Words, not a text file: a file shared from Files has a name of its own, and stays a file.)
        let named = !((p.suggestedName ?? "") as NSString).pathExtension.isEmpty
        if !named, p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier), p.registeredTypeIdentifiers.allSatisfy({ UTType($0)?.conforms(to: .text) ?? false }) {
            let v = try? await p.loadItem(forTypeIdentifier: UTType.plainText.identifier)
            let s = (v as? String) ?? (v as? Data).flatMap { String(data: $0, encoding: .utf8) }
            if let s, !s.isEmpty {
                let text = String(s.prefix(SharedItems.words))
                return .init(n: n, kind: "text", name: "Text", type: "text/plain", size: Int64(text.utf8.count), text: text)
            }
        }
        return nil
    }

    private enum Took { case taken(SharedBatch.Item), tooBig(String, Int64), none }

    // A file: copied as it is, under its number in the batch's folder.
    private func file(_ p: NSItemProvider, _ n: Int, into dir: URL) async -> Took {
        // The kind it is most exactly (a JPEG over "an image"), else any data at all.
        let type = p.registeredTypeIdentifiers.compactMap { UTType($0) }.first { $0.conforms(to: .data) || $0.conforms(to: .package) } ?? .data
        let suggested = p.suggestedName
        return await withCheckedContinuation { (done: CheckedContinuation<Took, Never>) in
            _ = p.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in
                // (The file is only there until this returns: copied now.)
                guard let url else { return done.resume(returning: .none) }
                let size = Int64((try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0)
                var name = SharedItems.cleanName(suggested ?? url.deletingPathExtension().lastPathComponent)
                let ext = url.pathExtension.isEmpty ? (type.preferredFilenameExtension ?? "") : url.pathExtension
                if !ext.isEmpty && (name as NSString).pathExtension.lowercased() != ext.lowercased() { name += ".\(ext)" }
                if size > SharedItems.each { return done.resume(returning: .tooBig(name, size)) }
                do {
                    try FileManager.default.copyItem(at: url, to: dir.appendingPathComponent(String(n)))
                } catch { return done.resume(returning: .none) }
                let mime = UTType(filenameExtension: ext)?.preferredMIMEType ?? type.preferredMIMEType ?? "application/octet-stream"
                done.resume(returning: .taken(.init(n: n, kind: "file", name: name, type: mime, size: size, text: nil)))
            }
        }
    }

    // ---------- Bridge AI, and done ----------
    // Bridge AI opened at bridgeai://shared?id=…, through the app the share sheet is over (an
    // extension can't open an app itself). False when iOS didn't let it.
    private func openApp(_ url: URL) -> Bool {
        let selector = NSSelectorFromString("openURL:options:completionHandler:")
        var responder: UIResponder? = self
        while let r = responder {
            if let app = r as? UIApplication, app.responds(to: selector) {
                typealias Open = @convention(c) (NSObject, Selector, NSURL, NSDictionary, (@convention(block) (Bool) -> Void)?) -> Void
                let open = unsafeBitCast(app.method(for: selector), to: Open.self)
                open(app, selector, url as NSURL, NSDictionary(), nil)
                return true
            }
            responder = r.next
        }
        return false
    }

    private func say(_ title: String, _ text: String) {
        spinner.stopAnimating()
        spinner.isHidden = true
        title_.text = title
        detail.text = text
        button.isHidden = false
    }

    @objc private func done() { finish() }

    private func finish() {
        guard !finished else { return }
        finished = true
        extensionContext?.completeRequest(returningItems: nil)
    }
}
