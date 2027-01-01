import AVFoundation

// The microphone, for one thing you say: until you stop talking, tap, or a minute has passed.
@MainActor
final class Ear {
    var level: (Double) -> Void = { _ in }
    private var recorder: AVAudioRecorder?
    private var tapped = false
    struct NotAllowed: LocalizedError { var errorDescription: String? { "Bridge AI can't use the microphone. Allow it on your watch: Settings › Privacy & Security › Microphone." } }

    func done() { tapped = true }
    func cancel() { recorder?.stop(); recorder?.deleteRecording(); recorder = nil }

    // What was said, as AAC; nil when nothing was.
    func listen() async throws -> Data? {
        tapped = false
        #if DEBUG
        // (Tests: the sound in a file, for the microphone.)
        if let at = UserDefaults.standard.string(forKey: "hear"), let d = FileManager.default.contents(atPath: at) {
            for n in 0..<8 where !tapped { level(Double(n % 4) / 4); try await Task.sleep(nanoseconds: 200_000_000) }
            return d
        }
        #endif
        guard await AVAudioApplication.requestRecordPermission() else { throw NotAllowed() }
        try Task.checkCancellation()
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .default)
        try session.setActive(true)
        let at = FileManager.default.temporaryDirectory.appendingPathComponent("said.m4a")
        let r = try AVAudioRecorder(url: at, settings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 16000, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 24000])
        defer { r.stop(); r.deleteRecording(); recorder = nil; level(0); try? session.setActive(false, options: .notifyOthersOnDeactivation) }
        recorder = r
        r.isMeteringEnabled = true
        guard r.record(forDuration: 60) else { throw NotAllowed() }
        var hush = Hush()
        let start = Date()
        while !tapped, Date().timeIntervalSince(start) < 60 {
            try await Task.sleep(nanoseconds: 100_000_000)
            guard recorder != nil else { throw CancellationError() }
            r.updateMeters()
            let db = r.averagePower(forChannel: 0)
            level(Double(max(0, min(1, (db + 50) / 40))))
            if hush.heard(db) { break }
            if !hush.spoke, Date().timeIntervalSince(start) > 10 { return nil }
        }
        r.stop()
        return try Data(contentsOf: at)
    }
}

// The watch's own voice: never one from the internet.
@MainActor
final class Voice: NSObject, AVSpeechSynthesizerDelegate {
    var changed: (Bool) -> Void = { _ in }
    private let speaker = AVSpeechSynthesizer()
    private var ends: [ObjectIdentifier: (Bool) -> Void] = [:]
    private var left = 0

    override init() { super.init(); speaker.delegate = self }

    // ended(true): heard to its end.
    func say(_ text: String, ended: ((Bool) -> Void)? = nil) {
        let u = AVSpeechUtterance(string: text)
        if let ended { ends[ObjectIdentifier(u)] = ended }
        if left == 0 {
            let s = AVAudioSession.sharedInstance()
            try? s.setCategory(.playback, mode: .spokenAudio, options: .duckOthers)
            try? s.setActive(true)
        }
        left += 1
        changed(true)
        speaker.speak(u)
    }
    func stop() { speaker.stopSpeaking(at: .immediate) }

    private func over(_ id: ObjectIdentifier, _ heard: Bool) {
        ends.removeValue(forKey: id)?(heard)
        left = max(0, left - 1)
        if left == 0 { changed(false); try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
    }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) { let id = ObjectIdentifier(u); Task { @MainActor in over(id, true) } }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didCancel u: AVSpeechUtterance) { let id = ObjectIdentifier(u); Task { @MainActor in over(id, false) } }
}
