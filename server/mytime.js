// Your own time in Bridge AI, kept on this computer for you (Insights › Overview): which five minutes you
// were at it, from where (this computer, a phone, another of your computers), and what you were on
// (the part of Bridge AI, and for an agent its project folder and space); and how many messages you
// sent, questions you answered and agents you started, by where from; and how many times Computer Use
// ran, and for how long. Numbers, a part's name, folder paths and space ids only: never a word you
// wrote, a title, a file's name or an address.
//
// It isn't the usage stats' minutes in use (counts.js activity): that one is a total for the project,
// counted only while sharing is on, and this never goes into it. This goes nowhere by itself: Insights
// here reads it, and your own paired devices as they show this computer (insightsyou.js, for Bridge AI's
// own page only). A write-up you ask for on that page is given the weeks' totals (insights.js run).
//
// How a minute is told: a window in front that someone typed, clicked or scrolled in within the last
// two minutes says so once a minute (src/activeTime.js), to the computer it shows. A minute counts
// once, whichever window or device said it first.
//
// Kept in the data folder's insights/mytime.json, readable by you only, written whole or not at all:
// the last 45 days you used it. By days with something in them, never by the clock alone, so a clock
// that jumps ahead or back takes nothing away. Each week's totals go on in insights/weeks.json
// (myweeks.js). Slots are five minutes of the world's clock (UTC), so another time zone or the hour that
// changes in spring moves nothing.
//   { v, on, since, off: [[from, to]], places, spaces, slots: { <five minutes>: [[from, part, place, space, minutes]] }, did: { <day>: { <from>: { messages, long, answers, started } } }, runs: { <day>: [how many, seconds] } }
//
// No file is none yet, and only that: one that can't be read just now (its folder's permissions, a disk
// that isn't answering) is never written over, nothing is kept meanwhile, and it's tried again each
// time. One that's damaged is put beside it (.unreadable) and the record begins again off, as it may
// have been: only you turn it on. Insights says which (status().why).
import fs from 'node:fs'
import path from 'node:path'
import { dataFile, ensureDir, writeFileAtomic } from './paths.js'

export const STEP = 5 * 60 * 1000
const MIN = 60 * 1000
const DAYS = 45
const V = 1
export const FROM = ['computer', 'phone', 'other']
export const DID = ['messages', 'long', 'answers', 'started']
// The parts of Bridge AI, by the nearest data-area on its page.
const PART = {
  home: 'home', today: 'home', agents: 'agents', chief: 'chief', meetings: 'meetings', dictations: 'meetings', studio: 'studio', tools: 'tools', bots: 'bots',
  mail: 'mail', calendar: 'mail', insights: 'insights', usage: 'insights', settings: 'settings',
  'conductor-changes': 'agents', 'conductor-scripts': 'agents', 'conductor-spaces': 'agents',
}
export const PARTS = [...new Set(Object.values(PART)), 'other']
export const partOf = (area) => (typeof area === 'string' && Object.hasOwn(PART, area) ? PART[area] : 'other')
const MOST_PLACES = 400 // folders, and spaces, named in what's kept
const MOST_HERE = 12 // different things in one five minutes
const FILE = () => dataFile('insights', 'mytime.json')
const dayOf = (t) => new Date(t).toLocaleDateString('en-CA')
const int = (n, max = 1e6) => (Number.isFinite(n) && n > 0 ? Math.min(max, Math.floor(n)) : 0)

let st = null
let dirty = false
let timer = null
let unread = null // the file is there and can't be read just now: why (a code)
const fresh = (now, on = true) => ({ v: V, on, since: now, off: on ? [] : [[now, null]], places: [], spaces: [], slots: {}, did: {}, runs: {} })
// Begun again after a file that couldn't be made out: off, and as if off all along, so no week from
// before is taken for one it was on in.
const afterDamage = (now) => ({ ...fresh(now, false), off: [[0, null]], why: 'damaged' })
const ASIDE = () => `${FILE()}.unreadable`

// What's in the file, each part checked: a file changed by hand or cut short breaks nothing.
function checked(j, now) {
  const out = fresh(now, j.on)
  if (!j.on && j.why === 'damaged') out.why = 'damaged'
  if (Number.isFinite(j.since) && j.since > 0) out.since = j.since
  if (Array.isArray(j.off)) out.off = j.off.filter((x) => Array.isArray(x) && Number.isFinite(x[0]) && (x[1] === null || Number.isFinite(x[1]))).slice(-100).map(([a, b]) => [a, b])
  // (Off with nothing saying since when, or on with a stretch never ended: since now.)
  if (!out.on && !out.off.some(([, b]) => b === null)) out.off.push([now, null])
  if (out.on) for (const x of out.off) if (x[1] === null) x[1] = now
  const list = (x) => (Array.isArray(x) ? x.slice(0, MOST_PLACES).map((p) => (typeof p === 'string' ? p.slice(0, 1000) : '')) : [])
  out.places = list(j.places)
  out.spaces = list(j.spaces)
  const at = (i, all) => (Number.isInteger(i) && i >= 0 && i < all.length ? i : -1)
  for (const [b, all] of Object.entries(j.slots && typeof j.slots === 'object' ? j.slots : {})) {
    if (!/^\d{1,9}$/.test(b) || !Array.isArray(all)) continue
    const good = all.filter((e) => Array.isArray(e) && FROM[e[0]] && PARTS.includes(e[1]) && Number.isInteger(e[4]) && e[4] > 0 && e[4] < 32).slice(0, MOST_HERE).map((e) => [e[0], e[1], at(e[2], out.places), at(e[3], out.spaces), e[4]])
    if (good.length) out.slots[b] = good
  }
  for (const [d, by] of Object.entries(j.did && typeof j.did === 'object' ? j.did : {})) {
    if (!/^\d{4}-\d\d-\d\d$/.test(d) || !by || typeof by !== 'object') continue
    const o = {}
    for (const f of FROM) { const x = by[f]; if (!x || typeof x !== 'object') continue; const n = Object.fromEntries(DID.map((k) => [k, int(x[k])]).filter(([, v]) => v)); if (Object.keys(n).length) o[f] = n }
    if (Object.keys(o).length) out.did[d] = o
  }
  for (const [d, r] of Object.entries(j.runs && typeof j.runs === 'object' ? j.runs : {})) {
    if (/^\d{4}-\d\d-\d\d$/.test(d) && Array.isArray(r) && int(r[0])) out.runs[d] = [int(r[0]), int(r[1], 1e8)]
  }
  return out
}
// The record, or null while its file is there and can't be read (unread says why).
function load(now = Date.now()) {
  if (st) return st
  let text = null
  try { text = fs.readFileSync(FILE(), 'utf8') } catch (e) {
    if (e.code !== 'ENOENT') {
      if (!unread) console.log(`Insights: the record of your time can't be read just now (${e.code || e.message}). It's left as it is, and tried again.`)
      unread = e.code || 'failed'
      return null
    }
  }
  if (text != null) {
    let j = null
    try { j = JSON.parse(text) } catch { /* damaged */ }
    // (Whether it's on is the one thing never guessed: a file that doesn't say is damaged.)
    if (j && typeof j === 'object' && !Array.isArray(j) && typeof j.on === 'boolean') { unread = null; st = checked(j, now); return st }
    try { fs.renameSync(FILE(), ASIDE()) } catch (e) { unread = e.code || 'failed'; return null }
    console.log('Insights: the record of your time was damaged, so it begins again, off until you turn it on (the file is kept beside it).')
  }
  unread = null
  // (None, and a damaged one beside it: Bridge AI stopped before the new one was written.)
  const damaged = text != null || fs.existsSync(ASIDE())
  st = damaged ? afterDamage(now) : fresh(now)
  dirty = true
  if (damaged) flush(); else later()
  return st
}

// Let go: all but the last 45 days with something in them, what's ahead of the clock when it's the
// smaller part (the clock was wrong for a while; when most is ahead, it's the clock that's wrong now,
// and nothing goes); and the folders and spaces nothing names any more.
function tidy(now = Date.now()) {
  const s = st
  const ahead = Math.floor((now + 60 * MIN) / STEP)
  const all = Object.keys(s.slots).map(Number)
  const past = all.filter((b) => b <= ahead).length
  const right = past >= all.length - past
  if (right && s.since > now) s.since = now
  const days = new Set()
  const dayBy = new Map()
  for (const b of Object.keys(s.slots)) { if (right && Number(b) > ahead) { delete s.slots[b]; continue } const d = dayOf(Number(b) * STEP); dayBy.set(b, d); days.add(d) }
  const today = dayOf(now)
  for (const k of ['did', 'runs']) for (const d of Object.keys(s[k])) { if (right && d > today) delete s[k][d]; else days.add(d) }
  const keep = new Set([...days].sort().slice(-DAYS))
  for (const [b, d] of dayBy) if (!keep.has(d)) delete s.slots[b]
  for (const k of ['did', 'runs']) for (const d of Object.keys(s[k])) if (!keep.has(d)) delete s[k][d]
  const again = (i, all, next, seen) => { if (i < 0) return -1; if (!seen.has(i)) { seen.set(i, next.length); next.push(all[i]) } return seen.get(i) }
  const places = [], spaces = [], p = new Map(), w = new Map()
  for (const all of Object.values(s.slots)) for (const e of all) { e[2] = again(e[2], s.places, places, p); e[3] = again(e[3], s.spaces, spaces, w) }
  s.places = places
  s.spaces = spaces
}
let failed = null
export function flush() {
  clearTimeout(timer)
  timer = null
  if (!dirty || !st) return
  tidy()
  try { ensureDir(path.dirname(FILE())); writeFileAtomic(FILE(), JSON.stringify(st), { mode: 0o600 }); dirty = false; failed = null } catch (e) { failed = e.code || 'failed' }
}
function later() {
  if (timer) return
  timer = setTimeout(flush, Number(process.env.BRIDGE_MYTIME_SAVE_MS) || 15_000)
  timer.unref?.()
}
process.on('exit', flush)

const indexOf = (list, x, max) => {
  if (typeof x !== 'string' || !x || x.length > max) return -1
  const i = list.indexOf(x)
  if (i >= 0) return i
  return list.length < MOST_PLACES ? list.push(x) - 1 : -1
}
// A minute of you: from one of FROM, area the page's part, place the project's folder and space its id
// (index.js finds them from the agent you were on; the page never says a folder).
export function here({ from, area, place = null, space = null }, now = Date.now()) {
  const s = load(now)
  if (!s) return { on: null, counted: false }
  const f = FROM.indexOf(from)
  if (!s.on || f < 0) return { on: s.on, counted: false }
  const b = String(Math.floor(now / STEP))
  const bit = 1 << (Math.floor(now / MIN) % 5)
  const all = s.slots[b] || []
  if (all.some((e) => e[4] & bit)) return { on: true, counted: false }
  const part = partOf(area)
  const p = part === 'agents' ? indexOf(s.places, place, 1000) : -1
  const w = part === 'agents' || part === 'chief' ? indexOf(s.spaces, space == null ? null : String(space), 200) : -1
  const e = all.find((x) => x[0] === f && x[1] === part && x[2] === p && x[3] === w)
  if (e) e[4] |= bit
  else if (all.length < MOST_HERE) all.push([f, part, p, w, bit])
  s.slots[b] = all
  dirty = true
  later()
  return { on: true, counted: true }
}
// Something you did: DID, once. (long: a message of 60 words or more you typed, besides messages.)
export function did(from, what, now = Date.now()) {
  const s = load(now)
  if (!s?.on || !FROM.includes(from) || !DID.includes(what)) return
  const day = (s.did[dayOf(now)] ||= {})
  const by = (day[from] ||= {})
  by[what] = int((by[what] || 0) + 1)
  dirty = true
  later()
}

const covering = (s) => (t) => t >= s.since && !s.off.some(([a, b]) => t >= a && (b === null || t < b))
// Computer Use ran here (remote.js, as each run ends): one more, on the day it began, and how long.
// Counted here as Screen Activity keeps only its latest 200, Computer Use's and your devices' together.
export function ran(started, seconds, now = Date.now()) {
  const s = load(now)
  if (!s?.on || !Number.isFinite(started) || !covering(s)(started)) return
  const [n, all] = s.runs[dayOf(started)] || [0, 0]
  s.runs[dayOf(started)] = [int(n + 1), int(all + (Number(seconds) || 0), 1e8)]
  dirty = true
  later()
}

const cant = () => Object.assign(new Error(`The record of your time can't be read just now (${unread}), so nothing was changed. Try again in a moment.`), { status: 503 })
// Turned off: nothing is kept from now, and what's kept stays until it's deleted.
export function setOn(on, now = Date.now()) {
  const s = load(now)
  if (!s) throw cant()
  if (on !== s.on) {
    s.on = on
    delete s.why
    if (on) { const last = s.off.at(-1); if (last && last[1] === null) last[1] = now } else s.off = [...s.off, [now, null]].slice(-100)
    dirty = true
    flush()
  }
  return status()
}
// Deleted, for good: the record, and a damaged one kept beside it. The switch stays as it is; one
// that can't be read to know is off.
export function clear(now = Date.now()) {
  const sure = (fn) => { try { fn() } catch (e) { throw Object.assign(new Error(`The record couldn't be deleted from the disk just now (${e.code || e.message}). Try again.`), { status: 500 }) } }
  const s = load(now)
  if (!s) { sure(() => fs.rmSync(FILE(), { force: true })); unread = null }
  sure(() => fs.rmSync(ASIDE(), { force: true }))
  st = fresh(now, s ? s.on : false)
  dirty = true
  flush()
  if (failed) sure(() => { throw Object.assign(new Error(failed), { code: failed }) })
  return status()
}
// since: the first moment it has; failed: why it couldn't be saved last, or null. why: null, or
// 'unread' (code: it can't be read just now, so nothing is kept) or 'damaged' (off since it was).
export function status() {
  const s = load()
  if (!s) return { on: false, since: null, failed: null, why: 'unread', code: unread }
  return { on: s.on, since: new Date(s.since).toISOString(), failed, why: s.why || null }
}

// For the numbers (mynumbers.js): slots, each with its minutes and what they went to; did and runs, by
// day; and covers(t), whether that moment was being recorded.
const bits = (n) => { let k = 0; for (let x = n; x; x &= x - 1) k++; return k }
export function read() {
  const s = load()
  if (!s) return nobody()
  const slots = new Map()
  for (const [b, all] of Object.entries(s.slots)) slots.set(Number(b), all.map(([f, part, p, w, m]) => ({ from: FROM[f], part, place: s.places[p] || null, space: s.spaces[w] || null, min: bits(m) })))
  const { since } = s
  const off = s.off.map(([a, b]) => [a, b])
  return { on: s.on, since, off, slots, did: structuredClone(s.did), runs: structuredClone(s.runs), covers: covering({ since, off }) }
}
// A record with nothing in it that never was on: for agents' hours alone.
export const nobody = () => ({ on: false, since: Infinity, off: [], slots: new Map(), did: {}, runs: {}, covers: () => false })
// (Tests.)
export const _reset = () => { clearTimeout(timer); timer = null; st = null; dirty = false; unread = null; failed = null }
