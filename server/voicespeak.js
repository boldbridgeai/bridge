// Reading an answer aloud on this computer, for the page to play on the device you're using
// (src/voice/speak.js), by a natural voice, once it's downloaded: Phonon for English (it sounds like a person,
// and its sound comes as it's made), Supertonic 3 for the other languages, by the app's language and with no
// question. Both run in a process of their own (tts-worker.js), a sentence at a time, each ready to play after the
// one before (voicesound.js). Or by eSpeak NG where it's installed (most Linux desktops have it, for
// their screen reader), for a device with no voice of its own. The sound goes to this computer or a phone
// through the relay alike. Nothing leaves the computer: a natural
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
import { aloud } from '../shared/talk/ear.js'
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

// ---------- The natural voices: where they can run ----------
// WebAssembly with the instructions Phonon's program is built with (SIMD): every Node and app of the last years has
// it, whatever the computer. (One such instruction, which one without them refuses.)
const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])
const simdHere = () => { try { return WebAssembly.validate(SIMD) } catch { return false } }
// Whether one runs here: { ok, why }: what it runs on (sherpa-onnx: speech.fitRuntime; or WebAssembly), and the memory
// it takes. Pure, so tests can ask about any computer.
export function fitNatural(m, { probe = null, model = speech.NATURAL, simd = simdHere() } = {}) {
  const r = model.runtime === 'wasm' ? (simd ? { ok: true, why: null } : { ok: false, why: `${model.label} needs a newer Node.js on this computer (22 or later)` }) : speech.fitRuntime('sherpa', m, { probe })
  if (!r.ok) return r
  if (m.memGB && m.memGB < model.memGB) return { ok: false, why: `The natural voice needs ${model.memGB} GB of memory; this computer has ${m.memGB} GB` }
  return r
}
let fitted = null // { at, fits: Map(id -> { ok, why }) }
async function fits() {
  if (fitted && Date.now() - fitted.at < 10_000) return fitted.fits
  const m = await machine()
  const probe = speech.fitRuntime('sherpa', m).ok ? await asr.probe() : null
  fitted = { at: Date.now(), fits: new Map(speech.NATURALS.map((n) => [n.id, fitNatural(m, { probe, model: n })])) }
  return fitted.fits
}

// The voice asked for, by its key: the number it has in Supertonic's model (0 to 9, as kept since 3.31), or
// "engine:voice" in another's. → { model, sid }, or null.
const keyFor = (n, v) => (n === speech.NATURAL ? v.sid : `${n.id}:${v.sid}`)
export function naturalOf(key) {
  for (const n of speech.NATURALS) for (const v of n.voices) if (String(keyFor(n, v)) === String(key ?? '')) return { model: n, sid: v.sid }
  return null
}
const codeOf = (lang) => String(lang || 'en').toLowerCase().split('-')[0]
// The voice that reads this language: the one asked for, where it speaks it; else the first here that does (of
// NATURALS), or that could be. → { model, sid }, or null: none speaks it. can: the ones that run here.
export function naturalFor(lang, key = null, { have = speech.have, can = null } = {}) {
  const code = codeOf(lang)
  const mine = naturalOf(key)
  if (mine?.model.languages.includes(code)) return mine
  const speak = speech.NATURALS.filter((n) => n.languages.includes(code) && (!can || can.get(n.id)?.ok))
  const n = speak.find((x) => have(x)) || speak[0]
  return n ? { model: n, sid: n.voices[0].sid } : null
}
const byId = (id) => speech.NATURALS.find((n) => n.id === id) || null

// What this computer can read with: { espeak, naturals } (naturals: those that run here, with what Settings shows of
// each, and whether it's here or downloading; naturalWhy: none does). natural: the one that reads lang, for the
// Tools' Read Aloud.
export async function status({ lang = 'en' } = {}) {
  const can = await fits()
  const naturals = speech.NATURALS.filter((n) => can.get(n.id).ok).map((n) => ({ id: n.id, label: n.label, by: n.by, license: n.license, mb: n.mb, languages: n.languages, ...(n.human ? { human: true } : {}), voices: n.voices.map((v) => ({ key: keyFor(n, v), name: v.name, about: v.about, ...(v.best ? { best: true } : {}) })), have: speech.have(n), downloading: speech.downloading(n.id) }))
  const reads = naturalFor(lang, null, { can })
  return { espeak: !!(await espeak()), naturals, natural: naturals.find((n) => n.id === reads?.model.id) || null, naturalWhy: naturals.length ? null : can.get(speech.NATURALS[0].id).why }
}

// Its download, asked for in Settings or in Talk's card (with the size said first); removing it stops the voice first.
export async function download(id) {
  const n = byId(id)
  if (!n) throw Object.assign(new Error('There\'s no such voice to download'), { status: 400 })
  const f = (await fits()).get(n.id)
  if (!f.ok) throw Object.assign(new Error(f.why || 'The natural voice can\'t run on this computer'), { status: 409 })
  speech.fetchModel(n.id)
  return status()
}
export async function remove(id) {
  const n = byId(id)
  if (!n) throw Object.assign(new Error('There\'s no such voice to remove'), { status: 400 })
  if (child?.engine === n.engine) stop()
  await speech.removeModel(n.id)
  return status()
}

// ---------- Its process, kept while it's used ----------
const WORKER = path.join(ROOT, 'server', 'tts-worker.js')
// How long it stays loaded after the last sentence (it takes about 400 MB): letgo.js, 5 minutes unless
// Settings says otherwise, long enough for the next question's answer (BRIDGE_TTS_IDLE_MS, tests).
const idleMs = () => letGo.ms(process.env.BRIDGE_TTS_IDLE_MS)
let child = null // { proc, engine, pending: Map(id -> { onPiece, resolve, reject, timer }), err, idle, killed, ready, loading }
let ids = 0
const SILENT_MS = 60_000 // nothing from it for this long, with something asked: it's stopped

function start(engine) {
  // (The list of the app's files it's held to on the app's Node there first: paths.js.)
  keepRootList()
  const proc = fork(WORKER, [], { execPath: NODE.bin, env: { ...process.env, ...NODE.env }, serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true })
  const me = { proc, engine, pending: new Map(), err: '', idle: null, killed: null }
  proc.stderr.on('data', (b) => { me.err = grow(me.err, b) })
  proc.on('message', (m) => {
    const p = m?.id != null && me.pending.get(m.id)
    if (!p) return
    if (me.loading) { me.loading = false; me.ready = !m.error; letGo.changed() }
    if (m.pcm) { p.timer.refresh(); p.onPiece(m); return }
    // (It's ending: the next thing asked is for a new one, never put to it.)
    if (m.kind === 'broken' && child === me) child = null
    me.pending.delete(m.id)
    clearTimeout(p.timer)
    if (!me.pending.size) idleLater(me)
    if (m.error) p.reject(Object.assign(new Error(m.error), { status: 502, kind: m.kind || null }))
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
      p.reject(Object.assign(new Error(me.killed === 'timeout' ? 'The natural voice took too long, so it was stopped' : `The natural voice stopped (${signal || code})${last ? `: ${last}` : ''}`), { status: 502, kind: me.killed ? null : 'gone' }))
    }
    me.pending.clear()
  })
  return me
}
// A sentence asked of it: each piece of its sound to onPiece ({ pcm, rate }) as it's made, then { ms, loadMs, seconds }.
// signal: not wanted any more, so no more of it is made.
function send(msg, { onPiece = () => {}, signal = null } = {}) {
  // (Another engine: a process of its own, as this one's memory only goes back with it.)
  if (child && child.engine !== msg.model.engine && !child.pending.size) stop()
  if (!child || child.proc.exitCode !== null) child = start(msg.model.engine)
  const me = child
  me.engine = msg.model.engine
  return new Promise((resolve, reject) => {
    const id = ++ids
    const timer = setTimeout(() => { me.killed = 'timeout'; try { me.proc.kill() } catch { /* gone */ } }, SILENT_MS)
    me.pending.set(id, { onPiece, resolve, reject, timer })
    signal?.addEventListener('abort', () => { if (me.pending.has(id)) try { me.proc.send({ cancel: id }) } catch { /* gone */ } }, { once: true })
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
export async function speak(text, { lang = 'en', engine = 'espeak', voice = null, rate = 1 } = {}) {
  if (engine === 'natural') {
    const got = []
    let hz = 0
    for await (const x of stream(text, { lang, voice, rate })) { got.push(x.pcm); hz = x.rate }
    const pcm = new Int16Array(got.reduce((n, x) => n + x.length, 0))
    let at = 0
    for (const x of got) { pcm.set(x, at); at += x.length }
    return wavOf(pcm, hz)
  }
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
const asked = (n, sid, text, lang, rate = 1) => ({ model: { key: n.id, engine: n.engine, dir: speech.dirOf(n) }, text, lang: codeOf(lang), sid, speed: Math.max(0.6, Math.min(2, n.pace * (Number(rate) || 1))), threads: THREADS })
// Loaded, with a word said to nobody, while you're still talking: the answer's first sentence is
// then made at once.
export async function warm(voice, { lang = 'en', rate = 1 } = {}) {
  const can = await fits()
  const v = naturalFor(lang, voice, { can })
  if (!v || !can.get(v.model.id)?.ok || !speech.have(v.model)) return { ready: false }
  const t0 = Date.now()
  if (!child?.ready || child.engine !== v.model.engine) await timed(v.model, send(asked(v.model, v.sid, 'Yes.', lang, rate)))
  return { ready: true, ms: Date.now() - t0 }
}

// How fast each engine makes its sound here: seconds of it a second, as last seen. Under about 1, one that gives its
// sound as it's made can't be played as it comes, or it would run dry: then so much of it is made first that it won't.
const speeds = new Map()
const timed = async (n, p) => { const r = await p; if (r.seconds > 0.5 && r.ms > 0) speeds.set(n.id, (speeds.get(n.id) || r.seconds / r.ms * 1000) * 0.5 + r.seconds / r.ms * 500); return r }
const PIECE = 0.24 // seconds of sound there before the first of it's sent
const NEXT = 0.08 // and at a time after that
export const headStart = (speed, chars) => (!speed || speed > 1.25 ? PIECE : Math.max(PIECE, chars / 15 * (1 - speed / 1.25)))

// The natural voice reading it: its sound a piece at a time, { pcm (Int16Array), rate }, each as soon as it's made.
// Its process gone halfway (a crash): started again, and gone on with from where the sound had got to, once. signal:
// not wanted any more.
// piece: seconds of it at a time at least.
export async function* stream(text, { lang = 'en', voice = null, rate = 1, signal = null, piece = 0 } = {}) {
  const can = await fits()
  const v = naturalFor(lang, voice, { can })
  if (!v) throw fail('The natural voice doesn\'t speak this language', 400)
  const { model: n, sid } = v
  if (!can.get(n.id).ok) throw fail(`The natural voice can't run on this computer: ${can.get(n.id).why}`, 409)
  if (!speech.have(n)) throw fail(speech.downloading(n.id) && !speech.downloading(n.id).error ? 'The natural voice is still downloading' : `The natural voice isn't downloaded. Download it in ${placeEn('spoken')}.`, 409)
  // A sentence or two at a time comes from the page; a long one is still read whole. (Phonon is given its words
  // written out: ear.js aloud.)
  const said = wordsOf(text, 1500)
  const words = n.engine === 'phonon' ? aloud(said) : said
  let first = headStart(speeds.get(n.id), words.length)
  let sent = 0 // samples given out
  for (let tries = 0; ; tries++) {
    let over = null // { error } once it's all there
    let wake = null
    let got = []
    let count = 0
    let skip = sent
    const go = () => { wake?.(); wake = null }
    timed(n, send(asked(n, sid, words, lang, rate), {
      signal,
      onPiece: ({ pcm, rate: hz }) => {
        const x = pcm.subarray(Math.min(pcm.length, skip))
        skip -= pcm.length - x.length
        if (x.length) { got.push(x); count += x.length; if (count >= hz * first) go() }
        got.rate = hz
      },
    })).then(() => { over = {} }, (e) => { over = { error: e } }).finally(go)
    for (;;) {
      if (!over && count < (got.rate || Infinity) * first) await new Promise((r) => { wake = r })
      if (signal?.aborted) return
      if (count) {
        const pcm = new Int16Array(count)
        let at = 0
        for (const x of got) { pcm.set(x, at); at += x.length }
        const hz = got.rate
        got = Object.assign([], { rate: hz })
        count = 0
        first = Math.max(NEXT, Math.min(2, piece))
        sent += pcm.length
        yield { pcm, rate: hz }
        continue
      }
      if (over) break
    }
    if (!over.error) return
    if ((over.error.kind === 'gone' || over.error.kind === 'broken') && tries < 1 && !signal?.aborted) continue
    throw await readable(over.error, n)
  }
}
// It couldn't be loaded: its files are checked, and any that aren't as they came are put aside, so it's asked for again.
async function readable(e, n) {
  if (e.kind !== 'load') return e
  const bad = await speech.setAsideDamaged(n).catch(() => [])
  if (!bad.length) { console.error(`Spoken answers: ${n.label} couldn't be loaded, its files as downloaded: ${e.message}`); return fail(`${n.label} couldn't be loaded: ${e.message}`, 502) }
  fitted = null
  console.error(`Spoken answers: ${n.label} couldn't be loaded (${e.message}); ${bad.join(', ')} not as downloaded, set aside`)
  return Object.assign(fail(`${n.label}'s files were damaged, so they were put aside. Download it again in ${placeEn('spoken')}.`, 409), { needs: 'model' })
}
