// The speech for talk-hears.mjs, made by three voice models and written to files; nothing is played.
//
//   node test/bench/talk-hears-speech.mjs <voices> <speech> --python <a Python with ptts>
//
// <voices> has phonon/, phonon-voices/, supertonic/ and pocket/, as downloaded. Those made already are left.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { RATE, fileOf, stretches } from './talk-hears-clips.mjs'

const [V, OUT] = process.argv.slice(2)
const python = process.argv[process.argv.indexOf('--python') + 1]
fs.mkdirSync(OUT, { recursive: true })
const wavOf = (f) => { const b = fs.readFileSync(f); return { rate: b.readUInt32LE(24), x: Float32Array.from(new Int16Array(b.buffer.slice(b.byteOffset + 44, b.byteOffset + b.length)), (v) => v / 32768) } }
function to16k({ rate, x }) {
  const h = []
  for (let k = -40; k <= 40; k++) h.push((k ? Math.sin(2 * Math.PI * 7400 / rate * k) / (Math.PI * k) : 2 * 7400 / rate) * (0.54 + 0.46 * Math.cos(Math.PI * k / 40)))
  const at = (i) => { let v = 0; for (let k = 0; k <= 80; k++) v += (x[i + k - 40] || 0) * h[k]; return v }
  return Float32Array.from({ length: Math.floor(x.length * RATE / rate) }, (_, i) => { const p = i * rate / RATE; const j = Math.floor(p); return at(j) * (1 - p + j) + at(j + 1) * (p - j) })
}
// The quiet around it off, and each as loud as the others.
function save(file, sound) {
  const x = to16k(sound)
  const e = Array.from({ length: Math.floor(x.length / 160) }, (_, i) => Math.sqrt(x.subarray(i * 160, i * 160 + 160).reduce((a, v) => a + v * v, 0) / 160))
  const least = Math.max(...e) * 0.012
  const from = Math.max(0, e.findIndex((v) => v > least) - 1) * 160
  const cut = x.subarray(from, (e.findLastIndex((v) => v > least) + 2) * 160)
  const k = 0.09 / Math.sqrt(cut.reduce((a, v) => a + v * v, 0) / cut.length)
  const b = Buffer.alloc(44 + cut.length * 2)
  b.write('RIFF', 0); b.writeUInt32LE(36 + cut.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(cut.length * 2, 40)
  cut.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v * k)) * 32767), 44 + i * 2))
  fs.writeFileSync(file, b)
}

const todo = stretches.map((s) => ({ ...s, file: fileOf(OUT, s.voice, s.speed, s.text), engine: s.voice.split(':')[0], name: s.voice.split(':')[1] })).filter((s) => !fs.existsSync(s.file))
const phonon = todo.filter((s) => s.engine === 'phonon')
if (phonon.length) {
  const raw = (s) => `${s.file}.raw`
  const r = spawnSync(python, ['-I', fileURLToPath(new URL('./talk-hears-speech.py', import.meta.url)), V], { input: JSON.stringify(phonon.map((s) => ({ file: raw(s), voice: s.name, text: s.text }))), stdio: ['pipe', 'inherit', 'inherit'] })
  if (r.status) throw new Error('Phonon stopped')
  for (const s of phonon) { save(s.file, wavOf(raw(s))); fs.rmSync(raw(s)) }
}
const sherpa = createRequire(import.meta.url)('sherpa-onnx-node')
const at = (dir) => (f) => path.join(V, dir, f)
const [s, p] = [at('supertonic'), at('pocket')]
const engines = {
  supertonic: { supertonic: { durationPredictor: s('duration_predictor.int8.onnx'), textEncoder: s('text_encoder.int8.onnx'), vectorEstimator: s('vector_estimator.int8.onnx'), vocoder: s('vocoder.int8.onnx'), ttsJson: s('tts.json'), unicodeIndexer: s('unicode_indexer.bin'), voiceStyle: s('voice.bin') } },
  pocket: { pocket: { lmFlow: p('lm_flow.int8.onnx'), lmMain: p('lm_main.int8.onnx'), encoder: p('encoder.onnx'), decoder: p('decoder.int8.onnx'), textConditioner: p('text_conditioner.onnx'), vocabJson: p('vocab.json'), tokenScoresJson: p('token_scores.json') } },
}
for (const [engine, model] of Object.entries(engines)) {
  const list = todo.filter((x) => x.engine === engine)
  if (!list.length) continue
  const tts = await sherpa.OfflineTts.createAsync({ model: { ...model, numThreads: 2, provider: 'cpu', debug: 0 }, maxNumSentences: 1 })
  for (const x of list) {
    const how = engine === 'supertonic' ? { sid: Number(x.name), speed: x.speed, extra: { lang: 'en' } } : (() => { const w = sherpa.readWave(p(`test_wavs/${x.name}.wav`), false); return { speed: x.speed, referenceAudio: w.samples.slice(0, w.sampleRate * 12), referenceSampleRate: w.sampleRate, numSteps: 4, extra: { max_reference_audio_len: 12 } } })()
    const a = await tts.generateAsync({ text: x.text, enableExternalBuffer: false, generationConfig: new sherpa.GenerationConfig(how) })
    save(x.file, { rate: a.sampleRate, x: a.samples })
  }
}
console.log(`${todo.length} made, ${stretches.length} in all`)
