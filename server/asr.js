// sherpa-onnx, the engine that runs Parakeet and Whisper on this computer: in a process of its own
// (asr-worker.js, on the app's own Node), so loading a model and turning speech into text never
// runs on the server's thread, and a crash there leaves the server standing. The model stays loaded
// a while after the last use (about 2 GB of memory for Parakeet; letgo.js: 5 minutes unless Settings
// says otherwise), then the process ends and gives it back. A process that stops is started again with the next request, and the one it
// was working on is tried once more. Takes 16 kHz mono PCM, 16-bit.
import os from 'node:os'
import path from 'node:path'
import { fork } from 'node:child_process'
import { ROOT, NODE } from './paths.js'
import * as letGo from './letgo.js'

const WORKER = path.join(ROOT, 'server', 'asr-worker.js')
// How long it stays loaded after the last use (letgo.js; BRIDGE_ASR_IDLE_MS, tests), or null to keep it.
const idleMs = () => letGo.ms(process.env.BRIDGE_ASR_IDLE_MS)
// Two to four cores: more were slower on an M4 (its efficiency cores), and it leaves the rest free.
export const threads = () => Math.max(2, Math.min(4, Math.floor(os.cpus().length / 2)))

let child = null // { proc, pending: Map(id -> { resolve, reject, msg, tries, timer }), model, last, ready }
let ids = 0
let probed = null

function start() {
  const proc = fork(WORKER, [], { execPath: NODE.bin, env: { ...process.env, ...NODE.env }, serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true })
  const me = { proc, pending: new Map(), model: null, last: Date.now(), err: '' }
  proc.stderr.on('data', (b) => { me.err = (me.err + b).slice(-1000) })
  proc.on('message', (m) => {
    const p = m?.id != null && me.pending.get(m.id)
    if (!p) return
    me.pending.delete(m.id)
    clearTimeout(p.timer)
    me.last = Date.now()
    // Its model in: no longer loading (the first answer after a model starts loading).
    if (me.loading && (m.loadMs != null || m.error || p.msg.type === 'load')) { me.loading = null; if (!m.error) me.ready = me.model; letGo.changed() }
    // Unused for a while from now: the model's memory goes back.
    if (!me.pending.size) idleLater(me)
    if (m.error) p.reject(new Error(m.error))
    else p.resolve(m)
  })
  proc.on('error', () => {})
  proc.on('exit', (code, signal) => {
    clearTimeout(me.idle)
    if (child === me) child = null
    if (me.loading) { me.loading = null; letGo.changed() }
    // Stopped mid-request (a crash in native code, or out of memory): each request it had goes to
    // a new one, once; a second stop means it's the request, and it says so.
    const why = signal || code
    for (const p of me.pending.values()) {
      clearTimeout(p.timer)
      if (p.tries < 2 && !me.killed) send(p.msg, p.tries + 1).then(p.resolve, p.reject)
      else p.reject(Object.assign(new Error(me.killed === 'timeout' ? 'The speech engine took too long, so it was stopped' : `The speech engine stopped (${why})${me.err.trim() ? `: ${me.err.trim().split('\n').pop().slice(0, 200)}` : ''}`), { stopped: true }))
    }
    me.pending.clear()
  })
  return me
}

function send(msg, tries = 1) {
  if (!child || child.proc.exitCode !== null) child = start()
  const me = child
  return new Promise((resolve, reject) => {
    const id = ++ids
    const full = { ...msg, id }
    // Long enough for a long recording on a slow computer: a minute, plus the audio's own length.
    const secs = (msg.pcm?.length || 0) / 16000
    const timer = setTimeout(() => { me.killed = 'timeout'; try { me.proc.kill() } catch { /* gone */ } }, 60_000 + secs * 1000)
    me.pending.set(id, { resolve, reject, msg, tries, timer })
    const want = msg.model?.key || me.model
    // A model it hasn't loaded yet (a new process, or another model): loading, until it answers.
    if (msg.model && want !== me.ready && !me.loading) { me.loading = want; letGo.changed() }
    me.model = want
    me.last = Date.now()
    clearTimeout(me.idle)
    me.proc.send(full)
  })
}

// Speech to text: { text, ms, decodeMs, lang } for 16 kHz mono 16-bit PCM (ms with loading the
// model, decodeMs without; lang: the language Whisper heard). model: { key, dir, files: { encoder,
// decoder, joiner, tokens }, hotwords, whisper: { language } for a Whisper model }. A long
// recording is cut into pieces of a minute or less (Whisper's of 28 seconds: it hears 30 at most),
// each at its quietest moment near the end, so memory stays small and nothing is cut mid-word.
export async function recognize(model, pcm, { hotwords = [] } = {}) {
  const parts = split(pcm, model.whisper ? WHISPER_MAX : MAX)
  const texts = []
  let ms = 0
  let decodeMs = 0
  let lang = null
  for (const p of parts) {
    const r = await send({ model, pcm: p, hotwords, threads: threads() })
    if (r.text) texts.push(r.text)
    lang ||= r.lang || null
    ms += r.ms + (r.loadMs || 0)
    decodeMs += r.ms
  }
  return { text: texts.join(' ').replace(/\s+/g, ' ').trim(), ms, decodeMs, ...(lang ? { lang } : {}) }
}

// How a voice sounds (voices.js): { v: Float32Array, ms } for 16 kHz mono PCM, from the speaker
// model (voice: { key, file }) in the same process as speech to text; v is null when the sound is
// too short to say. Its model is small (30 MB) and stays loaded with the process.
export const embed = (voice, pcm, { threads: n = 1 } = {}) => send({ type: 'embed', voice, pcm, threads: n })

const MAX = 60 * 16000
const WHISPER_MAX = 28 * 16000
export function split(pcm, max = MAX) {
  const out = []
  let at = 0
  while (pcm.length - at > max) {
    // The quietest tenth of a second in the last ten seconds before the limit.
    let best = at + max
    let low = Infinity
    for (let s = at + max - 10 * 16000; s + 1600 <= at + max; s += 800) {
      let e = 0
      for (let i = s; i < s + 1600; i++) e += Math.abs(pcm[i])
      if (e < low) { low = e; best = s + 800 }
    }
    out.push(pcm.slice(at, best))
    at = best
  }
  out.push(at ? pcm.slice(at) : pcm)
  return out
}

// Whether sherpa-onnx's addon loads on this computer: { ok, error }, asked of a process of its own
// once (it's built for newer systems than some Bridge AI runs on, and a library that won't load
// should hide the engine, not break it). Kept for as long as the server runs.
export function probe() {
  return (probed ||= new Promise((resolve) => {
    const proc = fork(WORKER, [], { execPath: NODE.bin, env: { ...process.env, ...NODE.env }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true })
    let err = ''
    proc.stderr.on('data', (b) => { err = (err + b).slice(-600) })
    const done = (r) => { clearTimeout(limit); try { proc.kill() } catch { /* gone */ } resolve(r) }
    const limit = setTimeout(() => done({ ok: false, error: 'It took too long to load' }), 30_000)
    proc.on('message', (m) => { if (m?.type === 'probe') done({ ok: !!m.ok, error: m.error || null }) })
    proc.on('error', (e) => done({ ok: false, error: e.message }))
    proc.on('exit', (code, signal) => done({ ok: false, error: `It stopped as it loaded (${signal || code})${err.trim() ? `: ${err.trim().split('\n').pop().slice(0, 200)}` : ''}` }))
    proc.send({ type: 'probe' })
  }))
}

// Unused for a while from now: the model's memory goes back (letgo.js). Asked to let go while it
// worked: now.
function idleLater(me) {
  clearTimeout(me.idle)
  if (letGo.doneNow('speech')) { if (child === me) { stop(); letGo.idle('speech', 'after') } return }
  const wait = idleMs()
  if (wait == null) return
  me.idle = setTimeout(() => { if (child === me && !me.pending.size) { stop(); letGo.idle('speech') } }, wait)
  me.idle.unref?.()
}

// Loaded ahead of what's on its way (a dictation while you talk), so it doesn't wait for the model
// after: resolves once it's in (at once when it is), { loadMs, was: 'loaded' | 'loading' | null }.
export async function warm(model) {
  const was = child && child.proc.exitCode === null ? (child.ready === model.key && !child.loading ? 'loaded' : child.loading === model.key ? 'loading' : null) : null
  if (was === 'loaded') return { loadMs: 0, was }
  const r = await send({ type: 'load', model, threads: threads() })
  return { loadMs: r.loadMs || 0, was }
}

// The model let go of (removed, or another picked): the process ends, and the next request starts one.
export function stop(key) {
  if (!child || (key && child.model !== key)) return
  child.killed = 'stopped'
  try { child.proc.kill() } catch { /* gone */ }
  child = null
}
export const loaded = () => (child && child.proc.exitCode === null ? child.model : null)
// For What Bridge AI Uses and Let go now (letgo.js). (Its name is the model's, speech.js says which.)
const live = () => child && child.proc.exitCode === null
letGo.register('speech', {
  label: 'Speech to text',
  state: () => (!live() ? null : child.loading ? 'loading' : 'loaded'),
  busy: () => !!(live() && child.pending.size),
  pid: () => (live() ? child.proc.pid : null),
  model: () => (live() ? child.loading || child.ready : null),
  stop: () => stop(),
  rearm: () => { if (live() && !child.pending.size) idleLater(child) },
})

process.on('exit', () => stop())
