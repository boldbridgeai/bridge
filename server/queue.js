// Messages typed while an agent is busy. The server holds them (so closing the phone
// doesn't lose them) and delivers each one when its agent next goes idle: in the order they were
// sent, one at a time, each exactly once and as it was written. Until it goes, one can be changed
// or taken back.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { adapter } from './agents.js'
import { cacheFile, writeFileAtomic } from './paths.js'
import { paneKey, inView, paneOfKey, adopt } from './scope.js'
import { current as sentBy, spokenNow, mine, keeps } from './runtime/origin.js'
import { boxUp, readsBox, waitsFor, WAITS } from './promptsafe.js'
import { boxFree, footOf } from './asking.js'
import { promptUp } from '../src/components/questionParse.js'
import { hasScreen } from '../shared/remote.js'
import { mayStartNew } from '../shared/newchat.js'
import { NOTE_DAYS } from '../relay/web/link.js'

const FILE = cacheFile('queue.json')
let q = {}
try { q = JSON.parse(fs.readFileSync(FILE, 'utf8')) } catch { q = {} }
// Being typed in when the server stopped: its agent may have it, or some of it (promptsafe.js typed).
for (const list of Object.values(q)) for (const x of list || []) { if (x.writing) x.typed ||= true; delete x.sending; delete x.writing }
let changed = 0
export const changes = () => changed // how many times what's held has changed
const save = () => { changed++; fs.mkdirSync(path.dirname(FILE), { recursive: true }); writeFileAtomic(FILE, JSON.stringify(q, null, 2)) }
// Filed per herdr session (scope.js): only the session in view's messages show and go out.
const ours = () => { if (adopt(q)) save(); return Object.keys(q).filter(inView) }

// What's waiting, by pane: { id, text, at, now?, cid?, pick?, sending?, editing? } each, first to go
// first (pick: a model menu's, models.js, not a message). (Not what's only for here.)
// writing: being typed in. typed: what a try of it typed in its agent's box and didn't send, or true: not known whether (tried: when).
// again: and you've said since to send it again. past: written for a conversation that's over, it waits for you
// and holds up nothing (from: which one it's for, as of when; its at, unless that moved on).
export const all = () => Object.fromEntries(ours().map((k) => [paneOfKey(k), q[k].map(({ typed, tried, again, from, told, since, writing, ...x }) => x)]))
// Whether one sent now goes behind others there.
export const waits = (paneId) => { ours(); return (q[paneKey(paneId)] || []).some((x) => !x.past) }
export const size = () => ours().reduce((n, k) => n + q[k].length, 0)

// Delivered lately, by pane: the app shows each as sent until the agent's chat has it, so a
// message never drops out of sight between leaving the queue and showing in the chat.
const SENT_MS = 3 * 60 * 1000
// (cleared: what was in the agent's box and made room for it, for the app to give back.)
const sent = new Map() // pane key -> [{ id, cid, text, at, cleared? }]
export function delivered() {
  const now = Date.now()
  const out = {}
  for (const [k, list] of sent) {
    const fresh = list.filter((x) => now - Date.parse(x.at) < SENT_MS)
    if (fresh.length) sent.set(k, fresh)
    else sent.delete(k)
    if (fresh.length && inView(k)) out[paneOfKey(k)] = fresh.map(({ id, cid, text, at, pick, cleared }) => ({ id, ...(cid ? { cid } : {}), text, at, ...(cleared ? { cleared } : {}), ...(pick ? { pick: true } : {}) }))
  }
  return out
}

// What a message here has said that isn't known to be a person's, before each change too (its others):
// with any of that left in it, a person's change isn't theirs alone (edit). Kept a while once it's gone,
// sent or taken back, for a change that came too late (index.js); null: one not known here any more. Those
// that were a person's alone are kept over a restart too, by their ids.
const LEFT_FILE = cacheFile('queue-yours.json')
const LEFT_MAX = 300
const left = new Map() // id -> [words]
try { for (const id of JSON.parse(fs.readFileSync(LEFT_FILE, 'utf8'))) left.set(String(id), []) } catch { /* none kept */ }
export const othersIn = (id) => left.get(id) || null
function noteOthers(x) {
  // (One a person changed already has what was somebody else's in it noted: the rest is theirs.)
  if (mine(x.origin) || x.others?.includes(x.text) || (x.others && x.origin === 'quoted')) return
  x.others = [...(x.others || []), x.text]
}
function leaves(x) {
  noteOthers(x)
  left.set(x.id, x.others || [])
  if (left.size > 1000) left.delete(left.keys().next().value)
  if (x.others?.length) return
  try { fs.mkdirSync(path.dirname(LEFT_FILE), { recursive: true }); writeFileAtomic(LEFT_FILE, JSON.stringify([...left].filter(([, others]) => !others.length).map(([id]) => id).slice(-LEFT_MAX))) } catch { /* known until Bridge AI stops */ }
}

// A new agent's first message, which it was started with: shown as sent in its chat from the moment
// that opens, until its own log has it (a few seconds, for most), rather than "No messages yet"
// right after you wrote one. A very long one waits for the log, as everything here goes to each window.
export function opened(paneId, text) {
  const said = String(text || '').trim()
  if (!paneId || !said || said.length > 20000) return
  const k = paneKey(paneId)
  sent.set(k, [...(sent.get(k) || []), { id: crypto.randomBytes(4).toString('hex'), text: said, at: new Date().toISOString() }])
}

// What the app sent under its own id (cid) and what came of it: a phone whose connection dropped
// before the answer came sends it again, and gets the same answer rather than the message going
// twice. Kept as long as a phone keeps one for a computer it can't reach (relay/web/offline.js), and
// over a restart: whether it went in or is held, never its words.
const ONCE_MS = (NOTE_DAYS + 1) * 24 * 3600 * 1000, ONCE_MAX = 2000
// (A line for each, the last for an id its latest. The file before it was one list: 3.31.3.)
const ONCE_FILE = cacheFile('sent-once.jsonl')
const once = new Map() // cid -> { at, result }
const cutOff = new Map() // cid -> when: one that was being typed in when Bridge AI stopped
let lines = 0
const noted = (l) => { const [cid, at, r] = l; if (r) once.set(String(cid), { at, result: r }); else once.delete(String(cid)) }
try { for (const l of JSON.parse(fs.readFileSync(cacheFile('sent-once.json'), 'utf8'))) noted(l) } catch { /* none kept */ }
try { for (const l of fs.readFileSync(ONCE_FILE, 'utf8').split('\n')) { if (l) lines++; try { noted(JSON.parse(l)) } catch { /* cut short */ } } } catch { /* none kept */ }
for (const [cid, v] of once) if (v.result.going) { cutOff.set(cid, v.at); once.delete(cid) }
function note(cid, result) {
  const at = Date.now()
  if (result) { once.delete(cid); once.set(cid, { at, result }) } else once.delete(cid)
  while (once.size > ONCE_MAX) once.delete(once.keys().next().value)
  try {
    fs.mkdirSync(path.dirname(ONCE_FILE), { recursive: true })
    if (++lines <= 2 * ONCE_MAX) fs.appendFileSync(ONCE_FILE, `\n${JSON.stringify([cid, at, result])}`)
    else { writeFileAtomic(ONCE_FILE, [...once].map(([k, v]) => JSON.stringify([k, v.at, v.result])).join('\n')); lines = once.size }
  } catch { /* known until Bridge AI stops */ }
}
// About to be typed in: noted first, so one sent again after Bridge AI stopped just then isn't typed in twice.
export const typing = (cid) => { if (cid) note(String(cid), { going: true }) }
export const wasGoing = (cid) => !!cid && cutOff.has(String(cid))
// And didn't go: sent again, it's a new one.
export const didNot = (cid) => { if (cid && once.get(String(cid))?.result?.going) note(String(cid), null) }
export function recall(cid) {
  if (!cid) return null
  for (const [k, v] of once) if (Date.now() - v.at > ONCE_MS) once.delete(k)
  const r = once.get(String(cid))?.result
  return r && !r.going ? r : null
}
const brief = (r) => Object.fromEntries(['ok', 'queued', 'reason', 'id', 'at', 'now', 'position'].filter((k) => r?.[k] !== undefined).map((k) => [k, r[k]]))
export function remember(cid, result) {
  if (!cid) return
  note(String(cid), brief(result))
  once.get(String(cid)).result = result
}

// Heard as each one's held (index.js: the agents are looked at soon, to deliver it).
let added = null
export const onAdd = (fn) => { added = fn }
// { now: true } puts it first and sends it as soon as the agent is back at its prompt: "send now",
// after the agent was interrupted. cid: the app's own id for it (see once), so it's held only once.
// why: what holds it, as it was found while it was typed in (promptsafe.js).
// asks: whether an @screen in it is the person's own ask (screenuse.js claim), kept for when it's
// changed or sent again: a program's, or a file's name, doesn't become one by that.
export function add(paneId, text, { now = false, cid = null, pick = false, asks = false, spoken = spokenNow(), why = null, typed = null } = {}) {
  ours()
  const k = paneKey(paneId)
  if (cid) {
    const had = (q[k] || []).find((x) => x.cid === cid) || (sent.get(k) || []).find((x) => x.cid === cid)
    if (had) return had
  }
  // (origin: a person's, when a person's request held it ('page': runtime/origin.js); else Bridge AI's.
  // spoken: said out loud, Talk to Chief of Staff's.)
  const had = q[k], cut = cutOff.get(String(cid))
  if (cut) typed ||= true
  const item = { id: crypto.randomBytes(4).toString('hex'), text, at: new Date().toISOString(), ...(hasScreen(text) ? { asks: !!asks } : {}), ...(why ? { why, since: new Date().toISOString() } : {}), ...(typed ? { typed, tried: new Date(cut || Date.now()).toISOString() } : {}), ...(now ? { now: true } : {}), ...(cid ? { cid: String(cid).slice(0, 80) } : {}), ...(pick ? { pick: true } : {}), ...(sentBy() ? { origin: sentBy() } : {}), ...(spoken ? { spoken: true } : {}) }
  q[k] = now ? [item, ...(q[k] || [])] : [...(q[k] || []), item]
  // (Not kept, a full disk say: refused, so it's back in the message box, and isn't held here as well.)
  try { save() } catch (e) { if (had) q[k] = had; else delete q[k]; throw e }
  try { added?.() } catch { /* the listener's problem */ }
  return item
}

// A new conversation begun in an agent's terminal, where its runtime doesn't say so (deliver's began), by pane: when.
const begun = new Map()
export const begins = (paneId, at = Date.now()) => { begun.set(paneKey(paneId), at) }

// Its agent goes on in another pane (started again on another model or account, or after it had stopped,
// opened again a moment after it was closed, or moved to another space in herdr):
// what's held for it goes with it, before anything sent there since, and what went in lately.
// over: but not its conversation: it begins a new one there.
export function follow(from, to, { over = false } = {}) {
  ours()
  const a = paneKey(from), b = paneKey(to)
  if (a === b) return
  if (sent.has(a)) { sent.set(b, [...sent.get(a), ...(sent.get(b) || [])]); sent.delete(a) }
  readySince.delete(a); missing.delete(a)
  if (!q[a]) return
  if (over) begins(to)
  else for (const x of q[a]) if (!x.past) x.from = new Date().toISOString() // (that's where its conversation went)
  q[b] = [...q[a], ...(q[b] || [])]
  delete q[a]
  save()
}

// Whose line it is: the agent's, in its own herdr session.
export const lineOf = (paneId) => paneKey(paneId)

// Where a held message is in its agent's line (1: it goes next), or null once it's gone.
export function placeOf(paneId, id) {
  const i = (q[paneKey(paneId)] || []).filter((x) => !x.past || x.id === id).findIndex((x) => x.id === id)
  return i < 0 ? null : i + 1
}

const gone = (k, id) => Object.assign(new Error((sent.get(k) || []).some((x) => x.id === id) ? 'Already sent: the agent has it.' : 'That message is no longer waiting.'), { code: 'gone' })
const going = () => Object.assign(new Error("It's going to the agent now."), { code: 'sending' })

// Taken back before it went. Refused once it's being typed in or has gone.
export function remove(paneId, id) {
  ours()
  const k = paneKey(paneId)
  const it = (q[k] || []).find((x) => x.id === id)
  if (!it) throw gone(k, id)
  if (it.sending) throw going()
  const n = q[k].indexOf(it)
  leaves(it)
  q[k] = q[k].filter((x) => x.id !== id)
  if (!q[k].length) delete q[k]
  save()
  return { it, n, k }
}
// Back where it was in the line, as it was (Undo): not in a line that isn't there any more, nor in the one
// of an agent in another herdr session, whose panes have the same names (k: whose line it was).
export function putBack(paneId, { it, n, k: was }) {
  ours()
  const k = paneKey(paneId)
  if (k !== was) throw Object.assign(new Error('That agent is in another herdr session. Go back to that one, then undo.'), { status: 409, code: 'elsewhere' })
  if ((q[k] || []).some((x) => x.id === it.id)) return
  q[k] = [...(q[k] || [])]
  // (Behind one that's going to the agent now.)
  q[k].splice(Math.min(Math.max(n, q[k][0]?.sending ? 1 : 0), q[k].length), 0, { ...it, editing: undefined })
  save()
  try { added?.() } catch { /* the listener's problem */ }
}

// Changed before it went: { text } puts the new words in its place (the same words: sent again, one
// the agent didn't take); { editing: true } holds this agent's messages while you change it (for
// two minutes at most), { editing: false } lets them go. { now: true }: this one goes next, as soon as
// its agent is at its prompt, signed out or not. New words are whoever's put them there, and the same
// words keep whose they were (and whether an @screen in them was the person's ask), whoever sends them
// again: a person's line a program changed isn't the person's any more, and a program's doesn't become
// theirs by Send again. One of a program's the person changed is both (runtime/origin.js 'quoted'), as
// long as any of its words stayed.
const EDIT_MS = 2 * 60 * 1000
// Yours to send again, and you have: for the conversation that's there now.
function afresh(it) {
  if (it.past) it.from = new Date().toISOString()
  for (const x of ['failed', 'past', 'why', 'since', 'told']) delete it[x]
}
export function edit(paneId, id, { text, editing, now, asks = false } = {}) {
  ours()
  const k = paneKey(paneId)
  const it = (q[k] || []).find((x) => x.id === id)
  if (!it) throw gone(k, id)
  if (it.sending) throw going()
  if (typeof text === 'string') {
    if (!text.trim()) throw new Error('Empty message')
    const now = text.trim()
    if (now !== it.text) {
      const by = sentBy()
      noteOthers(it)
      const both = mine(by) && !!it.others?.some((w) => keeps(w, now))
      it.text = now
      if (hasScreen(now)) it.asks = !!asks
      else delete it.asks
      if (by) it.origin = both ? 'quoted' : by
      else { delete it.origin; delete it.spoken }
      delete it.typed // (what's left of the old one: promptsafe.js leftThere)
    } else if (it.failed && it.typed) it.again = true
    delete it.editing
    afresh(it)
  } else if (now) {
    it.now = true
    delete it.editing
    if (it.failed && it.typed) it.again = true
    afresh(it)
    q[k] = [it, ...q[k].filter((x) => x !== it)]
  } else if (editing) it.editing = new Date(Date.now() + EDIT_MS).toISOString()
  else delete it.editing
  save()
  return it
}

// A dialog, menu or question on screen means the agent isn't really at its prompt,
// even when herdr reports it idle/done (e.g. Claude's one-time "Teach auto mode" form).
// eslint-disable-next-line no-control-regex
const plain = (ansi) => String(ansi || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\][^\x07]*\x07/g, '')
const MODAL = /(enter to (continue|confirm|select|submit)|esc to (cancel|go back|exit|close)|do you want to|\(y\/n\)|\[y\/n\]|press enter|❯\s*\d+\.|to change · |allow .* \?|trust this folder)/i
const PANEL = /esc to (cancel|go back|exit|close)|press enter|to change · /i
// text: this one's words, where they're in its box already.
export function looksBusy(screen, kind = null, text = null) {
  // (Its input box showing: those words are its reply's, "Do you want to keep it?", not a dialog's.)
  if (kind && boxUp(kind, screen)) return false
  // (One whose box Bridge AI can't read: as it's looked at before it's typed into, and what only a panel says.)
  if (kind && !readsBox(kind) && adapter(kind).prompt !== 'screen') return waitsFor(kind, screen, text) || PANEL.test(footOf(kind, screen))
  if (kind && adapter(kind).prompt === 'screen') { if (boxFree(kind, screen)) return promptUp(screen); const why = waitsFor(kind, screen, text); if (why) return why }
  const tail = plain(screen).split('\n').filter((l) => l.trim()).slice(-14).join('\n')
  return MODAL.test(tail)
}

// How its agent is signed in from its own terminal: it goes whatever else waits for that.
export const isLogin = (text) => /^\s*\/login\b/.test(String(text || ''))

const readySince = new Map()
// A pane missing from the fleet since when: given a while to come back (the server starting while
// its agents reopen, a terminal starting again) before what waits for it is let go. By how long it's been
// looked for, a few seconds a look at most: a computer that slept meanwhile hasn't looked.
const missing = new Map() // pane key -> { at: the last look, for: how long }
const MISSING_MS = 2 * 60 * 1000

// One held here handed over (prompt: index.js). Taken out by its id once it's in, not by putting back
// what was there before: a message added, changed or taken back while this one was being typed in stays
// as it is now.
async function go(k, next, a, prompt) {
  next.sending = true
  try {
    // (The message itself too, for what it was held with: an @screen in it, screenuse.js.)
    const r = await prompt(paneOfKey(k), next.text, a, next)
    // (A new conversation begun from this line: what was written after it is for that one.)
    if (mayStartNew(a.kind, next.text)) for (const x of q[k] || []) if (x !== next && x.at >= next.at) x.from = new Date(Date.now() + 30_000).toISOString()
    out(k, next, r)
    a.status = 'working'
    delete a.takes
    return true
  } catch (e) {
    // Typed in, but the agent didn't take it (promptsafe.js NotTaken): held with why, not typed in
    // again and again. Anything else (its box covered, say): tried again next pass, and why is kept.
    if (typeof e.typed === 'string') { if (!next.typed) next.tried = new Date().toISOString(); next.typed = e.typed; delete next.again }
    if (['not_taken', 'not_sent', 'agent_gone'].includes(e.code)) next.failed = e.message
    if (e.code === 'not_at_prompt') next.why = e.reason
    if (next.failed || next.why) next.since ||= new Date().toISOString()
    throw e
  } finally {
    delete next.sending
    if (next.writing) { delete next.writing; try { save() } catch { /* the next one's */ } }
  }
}
// One of them is about to be typed in: written down first, so that stopped just then, it isn't typed in again.
export function writing(it) { it.writing = true; try { save() } catch { /* a full disk: it goes all the same */ } }
function out(was, it, r) {
  leaves(it)
  // (In another line by now, if its agent went on in another pane: follow.)
  const k = Object.keys(q).find((x) => q[x].some((y) => y.id === it.id)) || was
  q[k] = (q[k] || []).filter((x) => x.id !== it.id)
  if (!q[k].length) delete q[k]
  sent.set(k, [...(sent.get(k) || []), { id: it.id, cid: it.cid, text: it.text, at: new Date().toISOString(), ...(typeof r?.cleared === 'string' && r.cleared ? { cleared: r.cleared.slice(0, 20000) } : {}), ...(it.pick ? { pick: true } : {}) }])
  readySince.delete(k)
}
export const held = (paneId, id) => (q[paneKey(paneId)] || []).find((x) => x.id === id) || null
// One of them now, whatever its agent waits on (Send Anyway).
export async function send(paneId, id, a, prompt) {
  ours()
  const k = paneKey(paneId), it = held(paneId, id)
  if (!it) throw gone(k, id)
  if (it.sending) throw going()
  try { return await go(k, it, a, prompt) } finally { save() }
}
// One whose words a try left in its agent's box, and that an Enter of yours sends from there: it goes, and
// doesn't go again. { id, typed }, or null; and gone, once it has: the message, or null.
export const inItsBox = (paneId) => { const it = (q[paneKey(paneId)] || []).find((x) => typeof x.typed === 'string' && !x.sending); return it ? { id: it.id, typed: it.typed } : null }
export function went(paneId, id) {
  ours()
  const k = paneKey(paneId), it = held(paneId, id)
  if (!it || it.sending) return null
  out(k, it)
  save()
  return it
}

// The first message of each agent that waits for you to look, not for its turn to end: held for what its
// screen says, or come back, for STUCK_MS by now. (A bot, a routine or Chief of Staff may have sent it, so
// there's nobody at its chat to see it: Needs You and a notification say so.) [{ a, id, text, why, back }]
const STUCK_MS = Number(process.env.BRIDGE_STUCK_MS) || 2 * 60 * 1000
export function stuck(agents) {
  const out = []
  for (const a of agents || []) {
    // (One that asks something, is signed out or didn't come back is said already.)
    if (a.reopening || a.cantReopen || a.signIn || (!a.takes && !['idle', 'done'].includes(a.asking?.status || a.status))) continue
    const it = (q[paneKey(a.paneId)] || []).find((x) => (x.failed || x.why) && x.since && !x.sending && !x.pick && Date.now() - Date.parse(x.since) >= STUCK_MS && !(x.editing && Date.parse(x.editing) > Date.now()))
    if (it) out.push({ a, id: it.id, text: it.text, why: it.failed || it.why, back: !!it.failed })
  }
  return out
}
// Whether it's to be said now: once for each message, over a restart too.
export function tell({ a, id }) {
  const it = held(a.paneId, id)
  if (!it || it.told) return false
  it.told = true
  save()
  return true
}
// Told of what was still held for an agent that has closed for good: [its words].
let lost = null
export const onLost = (fn) => { lost = fn }

// (One whose words are in the box already goes before one put first since: they'd go as one.)
const nextOf = (k) => { const l = (q[k] || []).filter((x) => !x.past); return l.find((x) => typeof x.typed === 'string') || l[0] }
// Send the oldest queued message to each agent that has been ready for a few seconds
// and has no dialog up. One per agent per pass: the agent goes busy again and the next
// one waits its turn. began: when the conversation in its terminal took over from another there (0: it's the first).
export async function deliver(agents, prompt, readScreen, began = () => 0) {
  let changed = false
  const live = new Set(agents.map((a) => a.paneId))
  for (const k of ours()) {
    // (Taken back, or gone on to another pane, while the one before was typed in.)
    if (!q[k]) continue
    const paneId = paneOfKey(k)
    if (!live.has(paneId)) {
      readySince.delete(k)
      const m = missing.get(k) || { at: Date.now(), for: 0 }
      missing.set(k, { at: Date.now(), for: m.for + Math.min(Math.max(0, Date.now() - m.at), 5000) })
      if (m.for > MISSING_MS) {
        console.log(`Agent ${paneId} is gone; dropping the ${q[k].length} message(s) queued for it`)
        try { lost?.(q[k].filter((x) => !x.pick).map((x) => x.text)) } catch { /* only told */ }
        delete q[k]; missing.delete(k); begun.delete(k); changed = true
      }
      continue
    }
    missing.delete(k)
    const a = agents.find((x) => x.paneId === paneId)
    const since = Math.max(began(paneId) || 0, begun.get(k) || 0)
    for (const x of q[k]) {
      if (x.past || x.sending || x.pick || since <= Date.parse(x.from || x.at)) continue
      Object.assign(x, { past: true, failed: `Not sent: ${adapter(a.kind).label} has begun a new conversation since you wrote this. Send it again if it's for this one too.`, since: new Date().toISOString() })
      changed = true
    }
    const next = nextOf(k)
    // A question Codex asked shows it as needing you (asks.js); a message can still go in.
    // (takes: it says it waits, over its free box: promptsafe.js atQuestion.)
    if (!a.takes && !['idle', 'done'].includes(a.asking?.status || a.status)) {
      // (At work again: what held one before is over.)
      if (a.status === 'working' && next?.why) { delete next.why; if (!next.failed) delete next.since; changed = true }
      readySince.delete(k)
      continue
    }
    // Its account is signed out, as its own check says: held until it's signed in again (signins.js),
    // but for Send Now, and /login.
    if (a.signIn?.out && !next?.now && !isLogin(next?.text)) { readySince.delete(k); continue }
    // Being changed: it (and so what's after it) waits until you're done, or two minutes. One the
    // agent didn't take (failed) waits for you too, saying so: changed, or sent again, it goes.
    if (!next || next.sending || next.failed || (next.editing && Date.parse(next.editing) > Date.now())) continue
    if (!readySince.has(k)) readySince.set(k, Date.now())
    if (Date.now() - readySince.get(k) < (next.now ? 400 : 3000)) continue
    // (Why it waits is kept with it: Chat says it, and whether it may be sent anyway: index.js.)
    try {
      const busy = looksBusy(await readScreen(paneId), a.kind, typeof next.typed === 'string' ? next.typed : null)
      if (busy) { if (!next.why) { next.why = typeof busy === 'string' ? busy : readsBox(a.kind) ? 'a menu or dialog is open' : WAITS; next.since ||= new Date().toISOString(); changed = true } continue }
    } catch { continue }
    // (Or while its screen was read: that one doesn't go.)
    if (nextOf(k) !== next || next.sending || (next.editing && Date.parse(next.editing) > Date.now())) continue
    // (Written down as each goes, not after the last: stopped in between, one that went in went again.)
    if (await go(k, next, a, prompt).catch(() => next.failed || next.why)) { changed = true; save() }
  }
  if (changed) save()
  return changed
}
