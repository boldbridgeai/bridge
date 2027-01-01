// sherpa-onnx, the engine that runs Parakeet and Whisper on this computer: in a process of its own
// (asr-worker.js, on the app's own Node), so loading a model and turning speech into text never
// runs on the server's thread, and a crash there leaves the server standing. The model stays loaded
// a while after the last use (about 2 GB of memory for Parakeet; letgo.js: 5 minutes unless Settings
// says otherwise), then the process ends and gives it back. A process that stops is started again with the next request, and the one it
// was working on is tried once more. Takes 16 kHz mono PCM, 16-bit.
// One that stops as it starts (before it says it's up) isn't started again at once: it would stop
// the same way, so for a little while each request is told why without starting another. Why is what
// it wrote as it stopped, made into words (stopped below), and the server's log has what it wrote,
// once for each stop.
import os from 'node:os'
import path from 'node:path'
import { fork } from 'node:child_process'
import { ROOT, NODE, keepRootList } from './paths.js'
import * as letGo from './letgo.js'
import { grow, meaning, forLog } from './stderr.js'
import { rawIn, meaningOf } from '../shared/failures.js'

const WORKER = path.join(ROOT, 'server', 'asr-worker.js')
// How long it stays loaded after the last use (letgo.js; BRIDGE_ASR_IDLE_MS, tests), or null to keep it.
const idleMs = () => letGo.ms(process.env.BRIDGE_ASR_IDLE_MS)
// Two to four cores: more were slower on an M4 (its efficiency cores), and it leaves the rest free.
export const threads = () => Math.max(2, Math.min(4, Math.floor(os.cpus().length / 2)))

let child = null // { proc, pending: Map(id -> { resolve, reject, msg, tries, timer }), model, last, ready, up }
let ids = 0
let probed = null // { at, ok, p }
// It stopped as it started a moment ago ({ at, said }): asked within BROKEN_MS, said again, nothing started.
let broken = null
const BROKEN_MS = Number(process.env.BRIDGE_ASR_RETRY_MS) || 30_000 // (BRIDGE_ASR_RETRY_MS: tests)

// On the app's own Node, as the server is: the list of the app's files it's held to there made again
// first, when a cleaner of temporary files took it (paths.js keepRootList).
function spawnWorker(o = {}) {
  keepRootList()
  return fork(WORKER, [], { execPath: NODE.bin, env: { ...process.env, ...NODE.env }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true, ...o })
}

// Why it stopped, from what it wrote (stderr.js), as { kind, line, message }: kind 'app' (Bridge AI
// couldn't check its own files for it: the list of them), 'changed' (a file of its own isn't as built,
// so lockdown.js refused it: never said as something this computer can't do), 'addon' (sherpa-onnx's library didn't load), 'model' (the
// model's files), 'memory', or 'crash' (anything else); message, words to show as they are, never
// Node's own last line. at: 'start' (it stopped before it was up) or 'working'.
const KINDS = [
  ['app', /app-root\.list/],
  ['changed', /ERR_BRIDGE_|loads only its own code/],
  ['addon', /sherpa-onnx|dlopen|Library not loaded|image not found|specified module could not be found|not a valid Win32|wrong ELF class|incompatible architecture|GLIBC_|ERR_DLOPEN|\.node\b/i],
  ['model', /does not exist|No such file|Load model|Protobuf|INVALID_PROTOBUF|NO_SUCHFILE|INVALID_GRAPH|check your config/i],
  ['memory', /bad_alloc|out of memory|ENOMEM|Allocation failed|heap limit/i],
]
// Why sherpa-onnx's library doesn't load here, in a few words (from what loading it said).
export function addonWhy(said) {
  const t = String(said || '').replace(/^sherpa-onnx doesn't load here:\s*/, '')
  const lib = /Library not loaded:\s*(\S+)/.exec(t)?.[1]
  if (lib) return `a library it needs isn't there: ${path.basename(lib)}`
  if (/incompatible architecture|wrong ELF class|not a valid Win32|bad CPU type/i.test(t)) return 'it\'s built for another kind of processor'
  const glibc = /GLIBC_[\d.]+/.exec(t)?.[0]
  if (glibc) return `it needs ${glibc.replace('_', ' ')} or later`
  const mac = /built for (?:macOS|Mac OS X) ([\d.]+)/i.exec(t)?.[1]
  if (mac) return `it needs macOS ${mac} or later`
  if (/specified module could not be found|cannot open shared object|image not found/i.test(t)) return 'a library it needs isn\'t there'
  if (/Could not find|Cannot find module/i.test(t)) return 'its library isn\'t in this copy of Bridge AI'
  // Else what it said, each path as its file's name; when that's an error's own words, only that it didn't load (they're the log's).
  const short = t.replace(/(?:[A-Za-z]:)?[\\/][^\s,;:'")]*[\\/]([^\s\\/,;:'")]+)/g, '$1').slice(0, 160)
  return short && !rawIn(short) ? short : 'its library didn\'t load'
}
// A file of Bridge AI's own refused as it loaded (lockdown.js: changed since it was built, not on its
// list, not signed as the app is, or from outside it), its path as lockdown.js said it.
export function changedFiles(said) {
  const t = String(said || '')
  const rel = /as it was built: (\S+)/.exec(t)?.[1] || /"([^"]+)" would come from/.exec(t)?.[1] || null
  return `Bridge AI's own files changed${rel ? ` (${rel})` : ''}, so it won't run them. Install Bridge AI again.`
}
const refused = (said) => /ERR_BRIDGE_|loads only its own code/.test(String(said || '')) && !/app-root\.list/.test(String(said || ''))
export const cantRunHere = (said) => (refused(said) ? changedFiles(said) : `This computer can't run the on-device speech engine (${addonWhy(said)}).`)
export function stopped(stderr, { code = null, signal = null, at = 'working' } = {}) {
  const { line, frames } = meaning(stderr)
  const kind = (line && KINDS.find(([, re]) => re.test(line))?.[0]) || 'crash'
  const message = kind === 'app' ? 'The speech engine couldn\'t start: Bridge AI couldn\'t check its own files for it. Quit Bridge AI and open it again.'
    : kind === 'changed' ? changedFiles(line)
    : kind === 'addon' ? cantRunHere(line)
      : kind === 'model' ? 'The speech model\'s files are incomplete or damaged.'
        : kind === 'memory' ? 'The speech engine ran out of memory. Close some apps, or pick a smaller speech model in Settings › Voice & Meetings, and try again.'
          // (What it wrote is the log's, once: logStop. Here, what happened and what to do.)
          : at === 'start' ? 'The speech engine couldn\'t start. Try again; if it keeps happening, report it.'
            : 'The speech engine stopped unexpectedly. Try again; if it keeps happening, report it.'
  return { kind, line, frames, message, code, signal, at }
}
// What failed, as a cause (failures.js), by why the engine stopped or couldn't do it.
const CAUSE = { app: 'fail.speech.listGone', changed: 'fail.speech.changed', addon: 'fail.speech.libMissing', model: 'fail.speech.modelDamaged', load: 'fail.speech.modelLoad', memory: 'fail.speech.memory', slow: 'fail.speech.slow' }
export const causeOf = (kind) => CAUSE[kind] || 'fail.speech.engine'
const errorOf = (s, more = {}) => Object.assign(new Error(s.message), { stopped: true, engine: true, kind: s.kind, detail: s.line, failure: causeOf(s.kind), ...more })
// Once for each stop, in the server's log: why, and what it wrote (stderr.js forLog).
function logStop(s, err, pid, what = 'the speech engine') {
  const why = s.signal || s.code
  console.error(`Speech to text: ${what} ${s.at === 'start' ? 'stopped as it started' : 'stopped'} (${why}, pid ${pid}, ${s.kind}): ${s.line || 'it wrote nothing'}${err.trim() ? `\n${forLog(err)}` : ''}`)
}

function start() {
  const proc = spawnWorker({ serialization: 'advanced' })
  const me = { proc, pending: new Map(), model: null, last: Date.now(), err: '', up: false }
  proc.stderr.on('data', (b) => { me.err = grow(me.err, b) })
  proc.on('message', (m) => {
    if (m?.type === 'up') { me.up = true; return }
    const p = m?.id != null && me.pending.get(m.id)
    if (!p) return
    me.pending.delete(m.id)
    clearTimeout(p.timer)
    me.last = Date.now()
    // Its model in: no longer loading (the first answer after a model starts loading).
    if (me.loading && (m.loadMs != null || m.error || p.msg.type === 'load')) { me.loading = null; if (!m.error) me.ready = me.model; letGo.changed() }
    // Unused for a while from now: the model's memory goes back.
    if (!me.pending.size) idleLater(me)
    // (A model that didn't load says why in the engine's own words: those are the log's, engineFailed.)
    if (m.error) { const kind = m.code === 'addon' && refused(m.error) ? 'changed' : m.code || null; p.reject(Object.assign(new Error(m.code === 'addon' ? cantRunHere(m.error) : rawIn(m.error) ? 'The speech engine couldn\'t do it. Try again; if it keeps happening, report it.' : m.error), { engine: true, kind, detail: m.error, failure: causeOf(kind) })) }
    else p.resolve(m)
  })
  proc.on('error', () => {})
  proc.on('exit', (code, signal) => {
    clearTimeout(me.idle)
    if (child === me) child = null
    me.wasLoading = !!me.loading
    if (me.loading) { me.loading = null; letGo.changed() }
    // (What it wrote is read to its end first: that comes after it exits.)
    setTimeout(() => ended(me, code, signal), 1000).unref?.()
  })
  proc.on('close', (code, signal) => ended(me, code, signal))
  return me
}

// Gone. Stopped mid-request (a crash in native code, or out of memory): each request it had goes to
// a new one, once; a second stop means it's the request, and it says so. Stopped as it started:
// another would stop the same way, so none is started for BROKEN_MS, and every request says why.
function ended(me, code, signal) {
  if (me.ended) return
  me.ended = true
  const s = me.killed ? null : stopped(me.err, { code, signal, at: me.up ? 'working' : 'start' })
  if (s) logStop(s, me.err, me.proc.pid)
  if (s && !me.up) broken = { at: Date.now(), said: s }
  for (const p of me.pending.values()) {
    clearTimeout(p.timer)
    if (me.up && p.tries < 2 && !me.killed) send(p.msg, p.tries + 1).then(p.resolve, p.reject)
    else if (me.killed) p.reject(Object.assign(new Error(me.killed === 'timeout' ? 'The speech engine took too long, so it was stopped' : 'The speech engine was stopped'), { stopped: true, engine: true, kind: me.killed === 'timeout' ? 'slow' : 'stopped', failure: causeOf(me.killed === 'timeout' ? 'slow' : 'stopped') }))
    else p.reject(errorOf(s, { loading: me.wasLoading }))
  }
  me.pending.clear()
}

function send(msg, tries = 1) {
  if (broken && Date.now() - broken.at < BROKEN_MS) return Promise.reject(errorOf(broken.said))
  broken = null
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
// (it's built for newer systems than some Bridge AI runs on, and a library that won't load should
// hide the engine, not break it). Loaded: kept for as long as the server runs. Not: asked again after
// 10 minutes, as what stopped it may have been passing.
export function probe() {
  if (probed && (probed.ok !== false || Date.now() - probed.at < 10 * 60_000)) return probed.p
  const was = { at: Date.now(), ok: null, p: null }
  was.p = new Promise((resolve) => {
    const proc = spawnWorker()
    let err = ''
    let answered = false
    proc.stderr.on('data', (b) => { err = grow(err, b) })
    const done = (r) => { if (answered) return; answered = true; clearTimeout(limit); try { proc.kill() } catch { /* gone */ } was.ok = r.ok; resolve(r) }
    const limit = setTimeout(() => done({ ok: false, error: 'It took too long to load' }), 30_000)
    // (What loading it said is the log's, once each check: Settings says what it means, addonWhy.)
    proc.on('message', (m) => { if (m?.type !== 'probe') return; if (!m.ok && m.error) console.error(`Speech to text: sherpa-onnx doesn't load here (${rawIn(m.error) || 'no code'}: ${meaningOf(m.error, { fixed: true })[0]})`); done({ ok: !!m.ok, error: m.error || null }) })
    proc.on('error', (e) => done({ ok: false, error: e.message }))
    // (Stopped before it answered: why, once what it wrote is read to its end.)
    let gone = null
    const stoppedHere = (code, signal) => {
      if (answered || gone) return
      gone = stopped(err, { code, signal, at: 'start' })
      logStop(gone, err, proc.pid, 'the speech engine\'s check')
      done({ ok: false, error: gone.line || `it stopped as it loaded (${signal || code})` })
    }
    proc.on('exit', (code, signal) => { setTimeout(() => stoppedHere(code, signal), 1000).unref?.() })
    proc.on('close', stoppedHere)
    proc.send({ type: 'probe' })
  })
  probed = was
  return was.p
}

// Unused for a while from now: the model's memory goes back (letgo.js). Asked to let go while it
// worked: now.
function idleLater(me) {
  clearTimeout(me.idle)
  if (letGo.doneNow('speech')) { if (child === me) { stop(); letGo.idle('speech', 'after') } return }
  const wait = idleMs()
  if (wait == null) return
  me.idle = setTimeout(() => { if (child !== me || me.pending.size) return; if (letGo.needed('speech')) { idleLater(me); return } stop(); letGo.idle('speech') }, wait)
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
  broken = null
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
