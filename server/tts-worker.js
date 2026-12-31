// The natural voices' own process, started by server/voicespeak.js on the app's own Node, with one voice
// loaded, making the sound of a sentence at a time, ready to play (voicesound.js). Apart from the server, as
// speech to text is (asr-worker.js), so loading it, a crash in it or its memory never holds up or takes down the
// rest of Bridge AI. One request at a time.
//   { id, model: { key, engine, dir }, text, lang, sid, speed, threads }
//     -> { id, pcm: Int16Array, rate }, as many as it takes, as each is made
//     -> then { id, done: true, ms, loadMs, seconds, cancelled } or { id, error, kind }
//   { cancel: id }: no more of it is made (one that's made whole is finished first, and dropped).
// kind: 'load' (the voice couldn't be loaded, so its files are looked at), 'broken' (this process is no use any
// more, and ends).
// BRIDGE_SHERPA, BRIDGE_PHONON (tests): a module to load instead of sherpa-onnx-node, or phonon-tts, with the same API.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { listed } from './lockdown.js'
import { ready, flowing } from './voicesound.js'

const require = createRequire(import.meta.url)
const why = (e) => String(e?.message || e).split('\n').find((l) => l.trim())?.trim().slice(0, 300) || 'it didn\'t load'

// ---------- Supertonic, through sherpa-onnx's Node addon: a sentence whole ----------
let sherpa = null
function addon() {
  try { sherpa ||= process.env.BRIDGE_SHERPA ? require(process.env.BRIDGE_SHERPA) : require('sherpa-onnx-node') } catch (e) { throw new Error(`sherpa-onnx doesn't load here: ${why(e)}`) }
  return sherpa
}
const supertonic = {
  key: (model) => model.key,
  async load(model, { threads }) {
    const f = (n) => path.join(model.dir, n)
    return addon().OfflineTts.createAsync({
      model: { supertonic: { durationPredictor: f('duration_predictor.int8.onnx'), textEncoder: f('text_encoder.int8.onnx'), vectorEstimator: f('vector_estimator.int8.onnx'), vocoder: f('vocoder.int8.onnx'), ttsJson: f('tts.json'), unicodeIndexer: f('unicode_indexer.bin'), voiceStyle: f('voice.bin') }, numThreads: threads, provider: 'cpu', debug: 0 },
      maxNumSentences: 1,
    })
  },
  async *say(tts, { text, lang, sid, speed }) {
    const a = await tts.generateAsync({ text, enableExternalBuffer: false, generationConfig: new sherpa.GenerationConfig({ sid: Math.max(0, Math.min(tts.numSpeakers - 1, sid | 0)), speed, extra: { lang } }) })
    if (!a?.samples?.length) return
    // Its 44.1 kHz as half that (each sample with half of each one beside it, so nothing above the
    // new limit folds back): a voice needs no more, and it's half as much to send to a phone.
    const x = ready(a.samples, a.sampleRate)
    if (a.sampleRate < 32000) { yield { samples: x, rate: a.sampleRate }; return }
    const y = new Float32Array(Math.floor(x.length / 2))
    for (let i = 0; i < y.length; i++) y[i] = (x[Math.max(0, 2 * i - 1)] + 2 * x[2 * i] + x[2 * i + 1]) / 4
    yield { samples: y, rate: a.sampleRate / 2 }
  },
  free() {},
}

// ---------- Phonon, as WebAssembly: 80 ms at a time ----------
// Its pace is set as it's loaded (duration_delta: seconds longer or shorter, as its makers call it), so another
// pace is another load, a tenth of a second or so. Measured: 0.2 is 0.9 of the usual pace, -0.13 is 1.15, -0.28 is 1.3.
export const deltaOf = (speed) => { const x = speed < 1 ? (1 - speed) * 2 : (1 - speed) * 0.92; return Math.max(-0.5, Math.min(0.5, Math.round(x * 100) / 100)) || 0 }
const HEAT = 0.3 // its makers' own two: the same words in the same voice always sound the same,
const SEED = 4242424242424242n // so a sentence cut short can be gone on with where it stopped
// A program read from the app's own copy, held to the copy's list as every other file of its code is as it loads
// (lockdown.js: from source there's none).
function ownFile(file) {
  const bytes = fs.readFileSync(file)
  const list = listed()
  if (list && crypto.createHash('sha256').update(bytes).digest('hex') !== list.hashOf(path.relative(list.root, fs.realpathSync(file)).split(path.sep).join('/'))) throw new Error('the voice\'s program isn\'t the one Bridge AI came with, so it wasn\'t started')
  return bytes
}
let phononTts = null
async function wasm() {
  if (phononTts) return phononTts
  if (process.env.BRIDGE_PHONON) { phononTts = await import(pathToFileURL(process.env.BRIDGE_PHONON).href); return phononTts }
  const m = await import('phonon-tts/raw')
  // (Two builds: with Relaxed SIMD, faster, where this Node has it (22 and later, and the app's own), and without.)
  let module
  try { module = new WebAssembly.Module(ownFile(require.resolve('phonon-tts/wasm/phonon_tts_bg.wasm'))) } catch (e) {
    if (!(e instanceof WebAssembly.CompileError)) throw e
    module = new WebAssembly.Module(ownFile(require.resolve('phonon-tts/wasm/phonon_tts_simd_bg.wasm')))
  }
  m.initSync({ module })
  phononTts = m
  return m
}
const phonon = {
  key: (model, { speed }) => `${model.key} ${deltaOf(speed)}`,
  async load(model, { speed }) {
    const { Model } = await wasm()
    const f = (n) => fs.readFileSync(path.join(model.dir, n))
    const m = await Model.load(f('model.q8.gguf'), f('tokenizer.json'), f('config.json'), 'q8', 'en', null, [`duration_delta=${deltaOf(speed)}`], 'cpu')
    return { m, dir: model.dir, voices: new Map(), levels: new Map() }
  },
  async *say(it, { text, sid, wanted }) {
    if (!it.voices.has(sid)) it.voices.set(sid, it.m.add_voice(fs.readFileSync(path.join(it.dir, `${path.basename(String(sid))}.safetensors`))))
    const rate = it.m.sample_rate()
    const sound = flowing(rate, { was: it.levels.get(sid) })
    it.m.start_generation(it.voices.get(sid), text, HEAT, SEED)
    try {
      while (wanted() && it.m.next_chunk() !== undefined) {
        for (;;) {
          const x = await it.m.generation_step()
          if (x === undefined) break
          const samples = sound.push(x)
          if (samples.length) yield { samples, rate }
          // (What's come in meanwhile is heard: that this one isn't wanted any more, say.)
          await new Promise((r) => { setImmediate(r) })
          if (!wanted()) return
        }
      }
      const samples = sound.end()
      if (samples.length) yield { samples, rate }
      it.levels.set(sid, sound.level())
    } finally { try { it.m.stop_generation() } catch { /* it broke: said already */ } }
  },
  free(it) { it.m.free() },
}

const ENGINES = { supertonic, phonon }
let loaded = null // { key, engine, it }
const cancelled = new Set()

async function speak(msg) {
  const engine = ENGINES[msg.model.engine]
  if (!engine) throw new Error(`no engine called ${msg.model.engine}`)
  const key = engine.key(msg.model, msg)
  let loadMs = 0
  if (loaded?.key !== key) {
    const t = Date.now()
    if (loaded) { const was = loaded; loaded = null; was.engine.free(was.it) }
    try { loaded = { key, engine, it: await engine.load(msg.model, { threads: msg.threads || 2, speed: msg.speed }) } } catch (e) { throw Object.assign(e instanceof Error ? e : new Error(String(e)), { load: true }) }
    loadMs = Date.now() - t
  }
  const t0 = Date.now()
  let seconds = 0
  for await (const { samples, rate } of engine.say(loaded.it, { ...msg, wanted: () => !cancelled.has(msg.id) })) {
    const pcm = new Int16Array(samples.length)
    for (let i = 0; i < pcm.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767)))
    seconds += pcm.length / rate
    if (!cancelled.has(msg.id)) process.send({ id: msg.id, pcm, rate })
  }
  if (!seconds && !cancelled.has(msg.id)) throw new Error('The natural voice made no sound')
  return { ms: Date.now() - t0, loadMs, seconds, cancelled: cancelled.has(msg.id) }
}

// What a WebAssembly program that gave up says is only "unreachable": nearly always it asked for memory and got none.
const broken = (e) => e instanceof WebAssembly.RuntimeError || e instanceof RangeError
let chain = Promise.resolve()
process.on('message', (msg) => {
  if (msg.cancel != null) { cancelled.add(msg.cancel); return }
  chain = chain.then(async () => {
    try {
      if (cancelled.has(msg.id)) process.send({ id: msg.id, done: true, cancelled: true })
      else process.send({ id: msg.id, done: true, ...await speak(msg) })
    } catch (e) {
      if (broken(e)) { console.error(e); process.send({ id: msg.id, error: 'its program gave up, most often because the computer is short of memory', kind: 'broken' }, () => process.exit(1)); return new Promise(() => {}) }
      process.send({ id: msg.id, error: why(e), ...(e?.load ? { kind: 'load' } : {}) })
    } finally { cancelled.delete(msg.id) }
    return undefined
  })
})
// The server gone (it quit or crashed): so is this.
process.on('disconnect', () => process.exit(0))
