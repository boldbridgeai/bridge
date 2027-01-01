// The models Bridge AI runs on this computer let go of their memory once they've been idle a while,
// and load again the next time something needs them (Settings › About & Updates › What Bridge AI
// Uses › Let Models Go When Idle). Each one is a process of its own, ended when it lets go: the
// local model (llm.js, llama-server: 3 to 16 GB), speech to text (asr.js: Parakeet about 2 GB),
// the natural voice (voicespeak.js, about 400 MB) and whisper.cpp where it's what runs Whisper
// (speech.js). Each says here what it holds (register), and this says how long it waits (ms):
//   letGo.on (default true): off keeps a model loaded once it's loaded, until Bridge AI quits;
//   letGo.minutes (default 5, as Ollama keeps a model): 1, 5, 10, 30 or 60.
// Let go now (letGoNow) ends every one that isn't working this moment; one that is lets go as soon
// as it's done. Loading is said as it happens (onChange), so a window waiting on one says "Loading
// the model…" rather than waiting in silence (App.jsx ModelLoading, the dictation pill).
// In a process of its own that runs a model too (a chat with the local model, chatagent.js), the
// setting is read from the settings file, so it lets go as the server's does.
// BRIDGE_LETGO_MINUTE_MS (tests): how long a "minute" of the setting is.
import fs from 'node:fs'
import { dataFile } from './paths.js'

export const MINUTES = [1, 5, 10, 30, 60]
export const DEFAULT_MINUTES = 5
const MINUTE = Number(process.env.BRIDGE_LETGO_MINUTE_MS) || 60_000

let conf = null // the server's settings, as they change (configure); null: read from the file
let read = { at: 0, v: {} }
export const configure = (c) => { conf = c }
const settings = () => {
  if (conf) return conf.letGo || {}
  if (Date.now() - read.at > 30_000) {
    let v = {}
    try { v = JSON.parse(fs.readFileSync(dataFile('config.json'), 'utf8'))?.letGo || {} } catch { /* none yet */ }
    read = { at: Date.now(), v }
  }
  return read.v
}
// The setting as it is: { on, minutes }.
export function setting() {
  const s = settings()
  return { on: s.on !== false, minutes: MINUTES.includes(Number(s.minutes)) ? Number(s.minutes) : DEFAULT_MINUTES }
}
// How long a model waits, idle, before it lets go, in ms; null: it doesn't (switched off). given: a
// test's own for that model (BRIDGE_LLM_IDLE_MS and the like), which wins.
export function ms(given) {
  if (Number(given) > 0) return Number(given)
  const s = setting()
  return s.on ? s.minutes * MINUTE : null
}

// ---------- The models, as each says ----------
// kind: llm, speech, voice or whisper. Each gives: label (in words), state() ('loading', 'loaded'
// or null), busy() (working this moment), pid(), stop() (ends it now: only called when it isn't
// busy) and rearm() (its idle wait started again, after the setting changed).
const models = new Map()
const listeners = new Set()
export function register(kind, m) { models.set(kind, m) }
export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
let last = ''
// A model began or ended loading, or let go: everyone listening hears what's loading now, once.
export function changed() {
  const now = JSON.stringify(loading())
  if (now === last) return
  last = now
  for (const fn of listeners) { try { fn(loading()) } catch { /* a listener's problem */ } }
}
// The ones loading now: [{ kind, label, short, smaller }]. short: it takes more memory than is free now
// (the local model, llm.js), so the computer may slow down, which is said with it; smaller: the name
// of one that's downloaded and takes less.
export const loading = () => [...models].filter(([, m]) => safe(() => m.state()) === 'loading').map(([kind, m]) => ({ kind, label: m.label, ...shortly(safe(() => m.short?.())) }))
const shortly = (s) => (s ? { short: true, ...(s.smaller ? { smaller: s.smaller.label } : {}) } : {})
// The ones loaded (or loading): [{ kind, label, state, busy, pid, model }].
export const held = () => [...models].map(([kind, m]) => ({ kind, label: m.label, state: safe(() => m.state()), busy: !!safe(() => m.busy()), pid: safe(() => m.pid()) || null, model: safe(() => m.model?.()) || null })).filter((x) => x.state)
const safe = (f) => { try { return f() } catch { return null } }

// What's said when one lets go by itself (its idle time up): counted, and heard by footprint.js.
const wentIdle = new Set()
export const onIdle = (fn) => { wentIdle.add(fn); return () => wentIdle.delete(fn) }
// how: 'idle' (its time up), or 'after' (Let go now was asked while it worked, and it's done now).
export function idle(kind, how = 'idle') {
  const m = models.get(kind)
  const n = setting().minutes
  console.log(how === 'idle' ? `${m?.label || kind} let go of its memory after ${n === 1 ? 'a minute' : `${n} minutes`} idle; it loads again when it's next needed.` : `${m?.label || kind} let go of its memory now it's done, as Let go now asked.`)
  for (const fn of wentIdle) { try { fn(kind, how === 'idle' ? 'idle' : 'now') } catch { /* a listener's problem */ } }
  changed()
}

// Let go now: every model that isn't working ends; one that is lets go once it's done (its own
// idle wait set to nothing). only: one kind. [{ kind, label, now: true | false }].
const after = new Set() // kinds to let go as soon as they're done
export const waitingToGo = (kind) => after.has(kind)
export async function letGoNow(only = null) {
  const out = []
  for (const [kind, m] of models) {
    if (only && kind !== only) continue
    if (!safe(() => m.state())) continue
    if (safe(() => m.busy())) { after.add(kind); out.push({ kind, label: m.label, now: false }); continue }
    await Promise.resolve(safe(() => m.stop())).catch(() => {})
    out.push({ kind, label: m.label, now: true })
  }
  for (const x of out) if (x.now) for (const fn of wentIdle) { try { fn(x.kind, 'now') } catch { /* a listener's problem */ } }
  changed()
  return out
}
// One that was asked to let go while it worked, now done: true when it should end now.
export function doneNow(kind) {
  if (!after.has(kind)) return false
  after.delete(kind)
  return true
}
// What will need one again any moment, idle or not: a conversation with the Chief of Staff that's on, say, whose next
// words would wait seconds for the model to load. fn: whether there's such a thing now. It isn't let go of by itself
// meanwhile (Let go now still does it), and its wait starts again.
const needs = new Map()
export const keepWhile = (kind, fn) => { needs.set(kind, fn) }
export const needed = (kind) => !!safe(() => needs.get(kind)?.())
// The setting changed: each model's wait starts again with the new one.
export function rearm() { for (const m of models.values()) safe(() => m.rearm?.()) }
