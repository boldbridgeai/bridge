// Reading an answer aloud on this computer, for the page to play on the device you're using
// (src/voice/speak.js): the natural voice (Supertonic 3, through sherpa-onnx, in a process of its
// own: tts-worker.js), once it's downloaded, a sentence at a time so the first is heard while the
// rest are made, each ready to play after the one before (voicesound.js); or eSpeak NG where it's installed (most Linux desktops have it, for
// their screen reader), for a device with no voice of its own. Each answer is a WAV, so it plays
// the same on this computer or a phone through the relay. Nothing leaves the computer: the natural
// voice is one download from Hugging Face, when you say so in Settings › Meetings & Voice or in Talk's card, never by itself.
import path from 'node:path'
import { execFile, fork } from 'node:child_process'
import { tool } from './fixes.js'
import { NODE, ROOT, keepRootList } from './paths.js'
import { grow, meaning, forLog } from './stderr.js'
import { machine } from './machine.js'
import * as speech from './speech.js'
import * as asr from './asr.js'
import { wavOf } from './voice.js'
import { placeEn } from '../shared/places.js'
import * as letGo from './letgo.js'

// BRIDGE_ESPEAK (tests): a script standing in for eSpeak NG, run on the app's own Node.
let found = null // { at, bin }
async function espeak() {
  if (process.env.BRIDGE_ESPEAK) return process.env.BRIDGE_ESPEAK
  if (found && Date.now() - found.at < 5 * 60_000) return found.bin
  found = { at: Date.now(), bin: (await tool('espeak-ng')) || (await tool('espeak')) || null }
  return found.bin
}

// eSpeak NG's program, where it's installed (Read Aloud's voice on Linux: tools/text.js).
export const espeakBin = () => espeak()

// ---------- The natural voice: where it can run ----------
// Where sherpa-onnx runs (speech.fitRuntime) with the memory it takes: { ok, why }. Pure, so tests
// can ask about any computer.
export function fitNatural(m, { probe = null, model = speech.NATURAL } = {}) {
  const r = speech.fitRuntime('sherpa', m, { probe })
  if (!r.ok) return r
  if (m.memGB && m.memGB < model.memGB) return { ok: false, why: `The natural voice needs ${model.memGB} GB of memory; this computer has ${m.memGB} GB` }
  return r
}
let fitted = null // { at, ok, why }
async function fit() {
  if (fitted && Date.now() - fitted.at < 10_000) return fitted
  const m = await machine()
  const probe = speech.fitRuntime('sherpa', m).ok ? await asr.probe() : null
  fitted = { at: Date.now(), ...fitNatural(m, { probe }) }
  return fitted
}

// The voice asked for, by its key: the number it has in the first engine's model (0 to 9, as kept since
// 3.31), or "engine:number" in another's. → { model, sid }.
const keyFor = (n, v) => (n === speech.NATURALS[0] ? v.sid : `${n.id}:${v.sid}`)
export function naturalOf(key) {
  for (const n of speech.NATURALS) for (const v of n.voices) if (String(keyFor(n, v)) === String(key ?? '')) return { model: n, sid: v.sid }
  return { model: speech.NATURALS[0], sid: speech.NATURALS[0].voices[0].sid }
}
const byId = (id) => speech.NATURALS.find((n) => n.id === id) || speech.NATURALS[0]

// What this computer can read with: { espeak, naturals } (naturals: none where they can't run, with
// naturalWhy; else what Settings shows of each, and whether it's here or downloading).
export async function status() {
  const f = await fit()
  const naturals = f.ok ? speech.NATURALS.map((n) => ({ id: n.id, label: n.label, by: n.by, license: n.license, mb: n.mb, languages: n.languages, voices: n.voices.map((v) => ({ key: keyFor(n, v), name: v.name, about: v.about })), have: speech.have(n), downloading: speech.downloading(n.id) })) : []
  // (natural: the first of them, for the Tools' Read Aloud.)
  return { espeak: !!(await espeak()), naturals, natural: naturals[0] || null, naturalWhy: f.ok ? null : f.why }
}

// Its download, asked for in Settings or in Talk's card (with the size said first); removing it stops the voice first.
export async function download(id) {
  const f = await fit()
  if (!f.ok) throw Object.assign(new Error(f.why || 'The natural voice can\'t run on this computer'), { status: 409 })
  speech.fetchModel(byId(id).id)
  return status()
}
export async function remove(id) {
  stop()
  await speech.removeModel(byId(id).id)
  return status()
}

// ---------- Its process, kept while it's used ----------
const WORKER = path.join(ROOT, 'server', 'tts-worker.js')
// How long it stays loaded after the last sentence (it takes about 400 MB): letgo.js, 5 minutes unless
// Settings says otherwise, long enough for the next question's answer (BRIDGE_TTS_IDLE_MS, tests).
const idleMs = () => letGo.ms(process.env.BRIDGE_TTS_IDLE_MS)
let child = null // { proc, pending: Map(id -> { resolve, reject, timer }), err, idle, killed, ready, loading }
let ids = 0

function start() {
  // (The list of the app's files it's held to on the app's Node there first: paths.js.)
  keepRootList()
  const proc = fork(WORKER, [], { execPath: NODE.bin, env: { ...process.env, ...NODE.env }, serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true })
  const me = { proc, pending: new Map(), err: '', idle: null, killed: null }
  proc.stderr.on('data', (b) => { me.err = grow(me.err, b) })
  proc.on('message', (m) => {
    const p = m?.id != null && me.pending.get(m.id)
    if (!p) return
    me.pending.delete(m.id)
    clearTimeout(p.timer)
    if (me.loading) { me.loading = false; me.ready = !m.error; letGo.changed() }
    if (!me.pending.size) idleLater(me)
    if (m.error) p.reject(Object.assign(new Error(m.error), { status: 502 }))
    else p.resolve(m)
  })
  proc.on('error', () => {})
  proc.on('exit', (code, signal) => {
    clearTimeout(me.idle)
    if (child === me) child = null
    if (me.loading) { me.loading = false; letGo.changed() }
    // Why, from what it wrote (never Node's own last line, its version); in the log, once.
    const last = me.killed ? null : meaning(me.err).line
    if (!me.killed) console.error(`Spoken answers: the natural voice stopped (${signal || code}, pid ${proc.pid}): ${last || 'it wrote nothing'}${me.err.trim() ? `\n${forLog(me.err)}` : ''}`)
    for (const p of me.pending.values()) {
      clearTimeout(p.timer)
      p.reject(Object.assign(new Error(me.killed === 'timeout' ? 'The natural voice took too long, so it was stopped' : `The natural voice stopped (${signal || code})${last ? `: ${last}` : ''}`), { status: 502 }))
    }
    me.pending.clear()
  })
  return me
}
function send(msg) {
  if (!child || child.proc.exitCode !== null) child = start()
  const me = child
  return new Promise((resolve, reject) => {
    const id = ++ids
    const timer = setTimeout(() => { me.killed = 'timeout'; try { me.proc.kill() } catch { /* gone */ } }, 60_000)
    me.pending.set(id, { resolve, reject, timer })
    clearTimeout(me.idle)
    if (!me.ready && !me.loading) { me.loading = true; letGo.changed() }
    me.proc.send({ ...msg, id })
  })
}
export function stop() {
  if (!child) return
  const c = child
  child = null
  c.killed = 'stopped'
  try { c.proc.kill() } catch { /* gone */ }
}
export const loaded = () => !!child
// Unused for a while from now: its memory goes back (letgo.js). Asked to let go while it read: now.
function idleLater(me) {
  clearTimeout(me.idle)
  if (letGo.doneNow('voice')) { if (child === me) { stop(); letGo.idle('voice', 'after') } return }
  const wait = idleMs()
  if (wait == null) return
  me.idle = setTimeout(() => { if (child === me && !me.pending.size) { stop(); letGo.idle('voice') } }, wait)
  me.idle.unref?.()
}
// For What Bridge AI Uses and Let go now (letgo.js).
const live = () => child && child.proc.exitCode === null
letGo.register('voice', {
  label: 'The natural voice',
  state: () => (!live() ? null : child.loading ? 'loading' : 'loaded'),
  busy: () => !!(live() && child.pending.size),
  pid: () => (live() ? child.proc.pid : null),
  stop: () => stop(),
  rearm: () => { if (live() && !child.pending.size) idleLater(child) },
})
process.on('exit', () => stop())

// ---------- Reading it ----------
const fail = (msg, status) => Object.assign(new Error(msg), { status })
const wordsOf = (text, most) => {
  const w = String(text || '').replace(/\s+/g, ' ').trim().slice(0, most)
  if (!w) throw fail('Nothing to read', 400)
  return w
}

// The text as a WAV. engine: 'natural' or 'espeak'. lang: the app's language ('de', 'pt-BR').
// voice: which natural voice (its key: naturalOf); rate: the pace picked (1 is the usual one).
export async function speak(text, { lang = 'en', engine = 'espeak', voice = 0, rate = 1 } = {}) {
  if (engine === 'natural') return natural(text, { lang, voice, rate })
  const bin = await espeak()
  if (!bin) throw fail('Nothing on this computer can read it aloud (eSpeak NG isn\'t installed)', 409)
  const words = wordsOf(text, 4000)
  const v = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(lang) ? lang.toLowerCase() : 'en'
  // The words as an argument after --, so none is ever taken for an option; no shell.
  const args = ['-v', v, '--stdout', '--', words]
  const script = /\.c?js$/.test(bin)
  return new Promise((resolve, reject) => {
    execFile(script ? NODE.bin : bin, script ? [bin, ...args] : args, { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, timeout: 60_000, windowsHide: true, env: { ...process.env, ...(script ? NODE.env : {}) } }, (err, out) => {
      if (err || !out?.length) reject(fail('eSpeak NG couldn\'t read it', 502))
      else resolve(out)
    })
  })
}

const THREADS = 2
// Loaded, with a word said to nobody, while you're still talking: the answer's first sentence is
// then made at once.
export async function warm(voice) {
  const { model: n, sid } = naturalOf(voice)
  if (!(await fit()).ok || !speech.have(n)) return { ready: false }
  const t0 = Date.now()
  if (!child?.ready) await send({ model: { key: n.id, engine: n.engine, dir: speech.dirOf(n) }, text: 'Yes.', lang: 'en', sid, speed: n.pace, threads: THREADS })
  return { ready: true, ms: Date.now() - t0 }
}

async function natural(text, { lang, voice, rate }) {
  const { model: n, sid } = naturalOf(voice)
  const f = await fit()
  if (!f.ok) throw fail(`The natural voice can't run on this computer: ${f.why}`, 409)
  if (!speech.have(n)) throw fail(speech.downloading(n.id) && !speech.downloading(n.id).error ? 'The natural voice is still downloading' : `The natural voice isn't downloaded. Download it in ${placeEn('spoken')}.`, 409)
  const code = String(lang || 'en').toLowerCase().split('-')[0]
  if (!n.languages.includes(code)) throw fail('The natural voice doesn\'t speak this language', 400)
  // A sentence or two at a time comes from the page; a long one is still read whole.
  const words = wordsOf(text, 1500)
  const speed = Math.max(0.6, Math.min(2, n.pace * (Number(rate) || 1)))
  const r = await send({ model: { key: n.id, engine: n.engine, dir: speech.dirOf(n) }, text: words, lang: code, sid, speed, threads: THREADS })
  return wavOf(r.pcm, r.rate)
}
