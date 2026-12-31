// A stand-in for sherpa-onnx's Node addon (sherpa-onnx-node), for server/asr-worker.js in the tests
// (BRIDGE_SHERPA names this file), so no test loads a real model. Same API, as far as Bridge AI
// uses it: OfflineRecognizer.createAsync(config) for Parakeet (a transducer) or Whisper,
// createStream(hotwords), acceptWaveform, decodeAsync. Loading checks the model's files are there,
// as the real one does.
// It hears BRIDGE_SHERPA_SAYS, or "Open the work tree in Claud Code." (two things Parakeet gets
// wrong without help), or with "@words" a word for each half second of sound, and writes a line of
// JSON for each load and each request to BRIDGE_SHERPA_LOG: { load: model folder, pid, decoding }
// and { pid, seconds, hotwords }. A file called crash-once in the model's folder makes the next
// request crash the process (then it's removed); crash-always, every request; slow, each one take
// 90% of the sound's length. BRIDGE_SHERPA_HOLD_MB: memory a recognizer holds once loaded, as a real
// model does (written to, so it's resident); BRIDGE_SHERPA_LOAD_MS: how long loading one takes.
// A model whose encoder starts with DAMAGED doesn't load, in onnxruntime's words.
// BRIDGE_SHERPA_BREAK: a file whose word, while it's there, breaks each process that loads this, as
// it loads it (logged as { broke }): "throw", requiring this throws as a library that won't load does
// (dlopen's words); "start", the process stops as it starts with an error nothing caught, as Node
// writes one (its version last); "list", the same with the error a process on the app's Node stopped
// with when the list of the app's files it's held to was gone (lockdown.js).
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const log = (o) => { if (process.env.BRIDGE_SHERPA_LOG) fs.appendFileSync(process.env.BRIDGE_SHERPA_LOG, `${JSON.stringify({ pid: process.pid, ...o })}\n`) }

const BREAK = (() => { try { return fs.readFileSync(process.env.BRIDGE_SHERPA_BREAK, 'utf8').trim() } catch { return '' } })()
if (BREAK) log({ broke: BREAK })
if (BREAK === 'throw') throw new Error('dlopen(/stand-in/node_modules/sherpa-onnx-darwin-arm64/sherpa-onnx.node, 0x0001): Library not loaded: @rpath/libonnxruntime.1.17.1.dylib')
if (BREAK === 'start' || BREAK === 'list') {
  // (As Node writes an error nothing caught, then stops with 1: the code it points at, the error, where it was, its version.)
  const e = BREAK === 'list' ? Object.assign(new Error(`ENOENT: no such file or directory, open '${path.join(os.tmpdir(), 'bridge-root-Xa4TxM', 'app-root.list')}'`), { code: 'ENOENT' }) : new TypeError("Cannot read properties of undefined (reading 'OfflineRecognizer')")
  fs.writeSync(2, `node:fs:441\n    return binding.readFileUtf8(path, stringToFlags(options.flag));\n                   ^\n\n${e.stack}${e.code ? ` {\n  errno: -2,\n  code: '${e.code}',\n  syscall: 'open'\n}` : ''}\n\nNode.js ${process.version}\n`)
  process.exit(1)
}

const WORDS = 'ship the fix for the payments page then run every test again and tell me what failed and why it did before lunch today please'.split(' ').concat(Array.from({ length: 400 }, (_, i) => `w${i}`))

class OfflineStream {
  constructor(hotwords) { this.hotwords = hotwords; this.samples = 0 }
  acceptWaveform({ samples, sampleRate }) {
    if (sampleRate !== 16000) throw new Error(`stand-in: wants 16 kHz, got ${sampleRate}`)
    this.samples += samples.length
    this.peak = samples.reduce((m, s) => Math.max(m, Math.abs(s)), this.peak || 0)
  }
}

// Whisper (modelConfig.whisper): its encoder, decoder and tokens checked, as the real one does, and
// the language it's set to logged ({ load, whisper: language or 'auto' }). Like the real one it hears
// the first 30 seconds of a longer piece only (logged as { cut: seconds }), and answers with the
// language it heard: the one it's set to, else BRIDGE_SHERPA_LANG or 'en'.
class OfflineRecognizer {
  constructor(config) {
    const w = config.modelConfig.whisper
    const t = config.modelConfig.transducer
    for (const f of w ? [w.encoder, w.decoder, config.modelConfig.tokens] : [t.encoder, t.decoder, t.joiner, config.modelConfig.tokens]) if (!fs.existsSync(f)) throw new Error(`stand-in: no such file ${f}`)
    const enc = w ? w.encoder : t.encoder
    if (fs.readFileSync(enc).subarray(0, 7).toString() === 'DAMAGED') throw new Error(`Load model from ${enc} failed:Protobuf parsing failed.`)
    this.dir = path.dirname(w ? w.encoder : t.encoder)
    this.config = config
    this.whisper = w ? { language: w.language || '' } : null
    log({ load: path.basename(this.dir), decoding: config.decodingMethod, threads: config.modelConfig.numThreads, bpeVocab: !!config.modelConfig.bpeVocab, ...(w ? { whisper: w.language || 'auto' } : {}) })
  }
  static async createAsync(config) {
    if (Number(process.env.BRIDGE_SHERPA_LOAD_MS) > 0) await new Promise((r) => setTimeout(r, Number(process.env.BRIDGE_SHERPA_LOAD_MS)))
    const r = new OfflineRecognizer(config)
    // (Random, as a model's weights are: memory of one value macOS would compress, and not count.)
    // (Touched every quarter of a second, as a model in use is: a Mac short of memory otherwise pages
    // it out, and it stops counting.)
    if (Number(process.env.BRIDGE_SHERPA_HOLD_MB) > 0) {
      const b = r.held = require('node:crypto').randomFillSync(Buffer.allocUnsafe(Number(process.env.BRIDGE_SHERPA_HOLD_MB) * 1024 * 1024))
      setInterval(() => { for (let i = 0; i < b.length; i += 4096) b[i] = (b[i] + 1) & 255 }, 250).unref()
    }
    return r
  }
  createStream(hotwords) { return new OfflineStream(hotwords) }
  async decodeAsync(stream) {
    const once = path.join(this.dir, 'crash-once')
    if (fs.existsSync(once)) { fs.rmSync(once); process.kill(process.pid, 'SIGKILL') }
    if (fs.existsSync(path.join(this.dir, 'crash-always'))) process.kill(process.pid, 'SIGKILL')
    let seconds = Math.round((stream.samples / 16000) * 100) / 100
    if (this.whisper && seconds > 30) { log({ cut: seconds }); seconds = 30 }
    log({ seconds, peak: Math.round(stream.peak * 1000) / 1000, hotwords: stream.hotwords ? stream.hotwords.split('/') : [] })
    // A file called slow in the model's folder: as long to decode as 90% of the sound's length, as on
    // a computer too slow for live words.
    if (fs.existsSync(path.join(this.dir, 'slow'))) await new Promise((r) => setTimeout(r, seconds * 900))
    const lang = this.whisper ? { lang: this.whisper.language || process.env.BRIDGE_SHERPA_LANG || 'en' } : {}
    // "@words": a word for each half second of sound, so what's heard grows as the sound does.
    if (process.env.BRIDGE_SHERPA_SAYS === '@words') return { text: WORDS.slice(0, Math.max(1, Math.round(seconds * 2))).join(' '), tokens: [], timestamps: [], ...lang }
    return { text: process.env.BRIDGE_SHERPA_SAYS || 'Open the work tree in Claud Code.', tokens: [], timestamps: [], ...lang }
  }
}

// The speaker model (voices.js): a voice is how high it is. A tone's pitch, from how often the
// sound crosses zero, as eight numbers peaking at its hundred hertz (220 Hz and 440 Hz come out
// far apart, two tones at 220 Hz the same). Loading checks the model's file is there; each request
// is logged as { embed: seconds, hz }.
class VoiceStream {
  constructor() { this.parts = [] }
  acceptWaveform({ samples, sampleRate }) {
    if (sampleRate !== 16000) throw new Error(`stand-in: wants 16 kHz, got ${sampleRate}`)
    this.parts.push(Float32Array.from(samples))
  }
  inputFinished() { this.finished = true }
}
class SpeakerEmbeddingExtractor {
  constructor(config) {
    if (!fs.existsSync(config.model)) throw new Error(`stand-in: no such file ${config.model}`)
    this.dim = 8
    log({ loadVoices: path.basename(config.model), threads: config.numThreads })
  }
  createStream() { return new VoiceStream() }
  isReady(stream) { return stream.parts.reduce((n, p) => n + p.length, 0) >= 4000 }
  compute(stream) {
    const all = Float32Array.from(stream.parts.flatMap((p) => [...p]))
    let crossings = 0
    for (let i = 1; i < all.length; i++) if ((all[i - 1] < 0) !== (all[i] < 0) && Math.abs(all[i]) + Math.abs(all[i - 1]) > 0.01) crossings++
    const hz = (crossings / 2) / (all.length / 16000)
    log({ embed: Math.round((all.length / 16000) * 100) / 100, hz: Math.round(hz) })
    return Float32Array.from({ length: 8 }, (_, i) => Math.exp(-(((hz - 100 * (i + 1)) / 60) ** 2)) + 0.01)
  }
}

// The natural voice (Supertonic 3, for voicespeak.js): ten voices, and for each word a tenth of a
// second of a quiet tone at 44.1 kHz (each voice its own pitch). Loading checks the model's files are
// there and is logged as { loadTts: folder, threads }; each request as { tts: text, sid, speed,
// lang }. A file called fail in the model's folder makes every request fail; one
// called slow, each take 700 ms.
class GenerationConfig { constructor(o = {}) { Object.assign(this, o) } }
class OfflineTts {
  constructor(config) {
    const s = config.model.supertonic
    for (const f of [s.durationPredictor, s.textEncoder, s.vectorEstimator, s.vocoder, s.ttsJson, s.unicodeIndexer, s.voiceStyle]) if (!fs.existsSync(f)) throw new Error(`stand-in: no such file ${f}`)
    this.dir = path.dirname(s.vocoder)
    this.numSpeakers = 10
    this.sampleRate = 44100
    log({ loadTts: path.basename(this.dir), threads: config.model.numThreads })
  }
  static async createAsync(config) { return new OfflineTts(config) }
  async generateAsync({ text, generationConfig: g = {} }) {
    if (fs.existsSync(path.join(this.dir, 'fail'))) throw new Error('stand-in: the voice failed')
    log({ tts: text, sid: g.sid, speed: Math.round(g.speed * 100) / 100, lang: g.extra?.lang })
    if (fs.existsSync(path.join(this.dir, 'slow'))) await new Promise((r) => setTimeout(r, 700))
    const n = Math.round(String(text).split(/\s+/).length * 0.1 * this.sampleRate)
    const hz = 120 + 20 * (g.sid || 0)
    return { samples: Float32Array.from({ length: n }, (_, i) => 0.1 * Math.sin((2 * Math.PI * hz * i) / this.sampleRate)), sampleRate: this.sampleRate }
  }
}

module.exports = { OfflineRecognizer, SpeakerEmbeddingExtractor, OfflineTts, GenerationConfig }
