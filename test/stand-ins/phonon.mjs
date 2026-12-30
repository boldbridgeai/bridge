// Stands in for phonon-tts/raw in the natural voice's process (server/tts-worker.js), loaded instead of it when a kit
// sets BRIDGE_PHONON to this file: the same Model, with a tone for a voice. For each word a tenth of a second (a voice's
// own pitch, by its name), after a tenth of quiet and with three before the end, in pieces of 80 ms as the real one gives
// them. Its log is the stand-in for sherpa-onnx's (BRIDGE_SHERPA_LOG): { loadTts: 'phonon', pace, pid } and
// { tts: text, sid: name, speed: pace }, where pace is the duration_delta it was loaded with.
// BRIDGE_PHONON_IS: a folder in which a file says how it is: slow (ms before each piece), fail (every request fails),
// broken (its program gives up, after as many pieces as it says), swells (louder and softer, every 1.6 s), dies (its process ends there; once: the file goes).
import fs from 'node:fs'
import path from 'node:path'

const RATE = 24000
const PIECE = 1920
const log = (o) => { const f = process.env.BRIDGE_SHERPA_LOG; if (f) fs.appendFileSync(f, `${JSON.stringify({ ...o, pid: process.pid })}\n`) }
const is = (name) => { try { return fs.readFileSync(path.join(process.env.BRIDGE_PHONON_IS || '/nowhere', name), 'utf8') || '1' } catch { return null } }

export class Model {
  static async load(weights, tokenizer, config, quant, language, rewrites, params, backend) {
    for (const x of [weights, tokenizer, config]) if (!(x instanceof Uint8Array) || !x.length) throw new Error('stand-in: a file is missing')
    if (Buffer.from(weights.subarray(0, 4)).toString() !== 'GGUF') throw new Error('stand-in: not a model')
    const m = new Model()
    m.pace = Number(/duration_delta=(-?[\d.]+)/.exec(params?.[0] || '')?.[1] || 0)
    m.voices = []
    log({ loadTts: 'phonon', pace: m.pace, quant, language, backend })
    return m
  }
  sample_rate() { return RATE }
  add_voice(bytes) { return this.voices.push(Buffer.from(bytes).toString('utf8').split('\n')[0]) - 1 }
  start_generation(voice, text) {
    if (is('fail')) throw new Error('stand-in: the voice failed')
    const name = this.voices[voice]
    log({ tts: text, sid: name, speed: this.pace })
    const words = String(text).split(/\s+/).length * 0.1 * RATE
    const hz = 120 + (name.charCodeAt(0) - 97) * 5
    this.sound = Float32Array.from({ length: Math.round(0.1 * RATE + words + 0.3 * RATE) }, (_, i) => (i < 0.1 * RATE || i > 0.1 * RATE + words ? 0 : 0.14 * Math.sin((2 * Math.PI * hz * i) / RATE)))
    if (is('swells')) this.sound = this.sound.map((v, i) => v * (0.08 + 0.92 * Math.sin((Math.PI * i) / RATE / 1.6) ** 2))
    this.at = 0
    this.given = false
    this.pieces = 0
  }
  next_chunk() { if (!this.sound || this.given) return undefined; this.given = true; return 1 }
  async generation_step() {
    if (!this.sound || this.at >= this.sound.length) return undefined
    const slow = Number(is('slow') || 0)
    if (slow) await new Promise((r) => { setTimeout(r, slow) })
    const n = ++this.pieces
    if (is('broken') && n > Number(is('broken'))) throw new WebAssembly.RuntimeError('unreachable')
    if (is('dies') && n > Number(is('dies'))) { fs.rmSync(path.join(process.env.BRIDGE_PHONON_IS, 'dies')); process.kill(process.pid, 'SIGKILL') }
    const x = this.sound.slice(this.at, this.at + PIECE)
    this.at += PIECE
    return x
  }
  stop_generation() { this.sound = null }
  free() {}
}
