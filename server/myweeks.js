// Insights › Overview, kept over time: each week that's over, its totals in insights/weeks.json for good
// (numbers by day, project, space, tool, part and device: mynumbers.js week), as the logs they come
// from are only read for the last 30 to 45 days; and in insights/yours.json what you're working on (your
// focus, with its number when you began), the suggestions you put away, and how Time Saved is worked
// out. Both readable by you only, written whole or not at all, never sent anywhere.
//
// A week is kept once, from three hours after it ends (so a night that ran over is in it), however late:
// a computer that was off keeps the ones it missed when it's next on, as far back as the logs go. A
// week that's kept is never worked out again. Not while the record is off (mytime.js), nor, once it's on
// again, a week that ended while it was off; nor a week from before you deleted it.
//
// Neither file is written over when it can't be read: one that's damaged is put beside it
// (.unreadable), and one that can't be read just now is left as it is, with nothing kept or changed
// meanwhile (trouble() says so on the page).
import fs from 'node:fs'
import { dataFile, writeFileAtomic, ensureDir } from './paths.js'
import * as insights from './insights.js'
import * as mytime from './mytime.js'
import * as numbers from './mynumbers.js'
import { doneIn } from './made.js'

const { day, mondayOf, plusDays, startsOf, folderOf } = insights
const WEEKS = () => dataFile('insights', 'weeks.json')
const YOURS = () => dataFile('insights', 'yours.json')
const AFTER = 3 * 3600000
const BACK = 6 // weeks: 45 days
const MOST = 520
const DATE = /^\d{4}-\d\d-\d\d$/
const plain = (x) => !!x && typeof x === 'object' && !Array.isArray(x)

let from = { spans: async () => null, notes: () => [], dictated: async () => null, screens: () => [], open: () => null }
// spans, notes, dictated, screens, open: as mynumbers.js week takes them (index.js).
export const setup = (o) => { from = { ...from, ...o } }

// -> { j, why }: what's in it ({} when there's none yet); why: it's there and can't be read just now.
function read(file) {
  let text
  try { text = fs.readFileSync(file, 'utf8') } catch (e) { return { j: {}, why: e.code === 'ENOENT' ? null : e.code || 'failed' } }
  try { const j = JSON.parse(text); if (plain(j)) return { j, why: null } } catch { /* damaged */ }
  try { fs.renameSync(file, `${file}.unreadable`) } catch (e) { return { j: {}, why: e.code || 'failed' } }
  console.log(`Insights: ${file} was damaged, so it begins again (the file is kept beside it).`)
  return { j: {}, why: null }
}
function write(file, v) { ensureDir(dataFile('insights')); writeFileAtomic(file, JSON.stringify(v), { mode: 0o600 }) }

// The weeks kept, each made whole (mynumbers.js asWeek); odd: what's under a week's date and isn't one,
// left in the file as it is until that week is worked out again.
function kept() {
  const { j, why } = read(WEEKS())
  const weeks = {}, odd = {}
  for (const [k, w] of Object.entries(plain(j.weeks) ? j.weeks : {})) { const x = DATE.test(k) ? numbers.asWeek(w, k) : null; if (x) weeks[k] = x; else odd[k] = w }
  return { v: 1, begun: DATE.test(j.begun || '') ? j.begun : null, weeks, odd, why }
}
let unsaved = null // why the last weeks couldn't be kept
// What's wrong with either, for the page: { what: 'weeks' | 'yours', why: 'unread' (it can't be read just
// now) | 'unsaved' (nor kept) | 'aside' (a damaged one is kept beside it, until Delete This Record), code }.
export function trouble() {
  const out = []
  for (const [what, file] of [['weeks', WEEKS()], ['yours', YOURS()]]) {
    const { why } = read(file)
    if (why) out.push({ what, why: 'unread', code: why })
    else if (what === 'weeks' && unsaved) out.push({ what, why: 'unsaved', code: unsaved })
    else if (fs.existsSync(`${file}.unreadable`)) out.push({ what, why: 'aside' })
  }
  return out
}

// What a week is counted from, read once for however many weeks are asked for. open: how many action
// items no agent has, when that's been counted already (each count reads the meetings' notes).
async function material(since, { open, quiet, last } = {}) {
  const [sessions, spans, notes, dictated, screens, count] = await Promise.all([
    insights.sessionsFrom(since, { quiet, last }), from.spans(), from.notes(), from.dictated(since), from.screens(), open === undefined ? from.open() : open,
  ])
  return { sessions, spans, notes, dictated, screens, open: count, mine: mytime.read() }
}

let keeping = null
// The weeks that are over and not kept yet, kept. -> how many were. quiet: ahead of time, with nobody
// waiting for them (insights.js reading); one who then asks waits for the same, at full speed.
export const keep = (now = Date.now(), { open, quiet = false } = {}) => insights.reading(quiet, () => keepOnce(now, { open, quiet }))
function keepOnce(now, { open, quiet }) {
  keeping ||= (async () => {
    if (!mytime.status().on) return 0
    const k = kept()
    if (k.why) return 0
    const mon = mondayOf(now)
    // (It ended while the record was off: not kept then, nor now that it's on.)
    const { off } = mytime.read()
    const wasOff = (m) => { const end = plusDays(m, 7).getTime(); return off.some(([a, b]) => a <= end + AFTER && (b === null || b > end)) }
    const want = []
    for (let i = 1; i <= BACK; i++) {
      const m = plusDays(mon, -7 * i)
      if (plusDays(m, 7).getTime() + AFTER > now || k.weeks[day(m)] || (k.begun && day(plusDays(m, 7)) <= k.begun) || wasOff(m)) continue
      want.push(m)
    }
    if (!want.length) return 0
    const all = await material(want.at(-1).getTime(), { open, quiet })
    // (Read again: deleted, or turned off, while the logs were read.)
    const k2 = kept()
    if (!mytime.status().on || k2.why || k2.begun !== k.begun) return 0
    let n = 0
    for (const m of want) if (!k2.weeks[day(m)]) { k2.weeks[day(m)] = numbers.week({ ...all, open: m === want[0] ? all.open : null }, m, now); n++ }
    // Weeks ahead of the clock (it was wrong for a while) go, unless most are: then it's wrong now.
    const keys = Object.keys(k2.weeks).sort()
    const ahead = keys.filter((x) => x > day(mon))
    if (ahead.length <= keys.length - ahead.length) for (const x of ahead) delete k2.weeks[x]
    for (const x of Object.keys(k2.weeks).sort().slice(0, -MOST)) delete k2.weeks[x]
    try { write(WEEKS(), { v: 1, begun: k2.begun, weeks: { ...k2.odd, ...k2.weeks } }); unsaved = null } catch (e) { unsaved = e.code || 'failed'; throw e }
    return n
  })().finally(() => { keeping = null })
  return keeping
}

// Last week and this one, and the kept weeks from the first with anything in it, oldest first. open:
// your open action items no agent has, as just counted. soon: for the page: the numbers as they were
// last worked out, with the weeks not kept yet read behind it (updating), never waited for.
export const updating = () => !!keeping || insights.updating()
export async function both(now = Date.now(), { open, soon = false } = {}) {
  const keepNow = keep(now, { open, quiet: soon && 'soon' }).catch((e) => console.log(`Insights: last week's totals couldn't be kept: ${e.message}`))
  if (!soon) await keepNow
  const k = kept()
  const mon = mondayOf(now)
  const before = plusDays(mon, -7)
  const all = await material(before.getTime(), { open, last: soon })
  // (What's open is what's open now: last week's own count is known only from its kept week.)
  const kept1 = k.weeks[day(before)]
  const last = kept1 ? { ...kept1, done: kept1.done || doneIn(all.sessions, startsOf(before, 7), folderOf) } : numbers.week({ ...all, open: null }, before, now)
  const past = Object.keys(k.weeks).filter((x) => x < day(mon)).sort().map((x) => k.weeks[x])
  const first = past.findIndex((w) => !numbers.empty(w))
  const was = { last: numbers.before(all.sessions, plusDays(before, -7), 7), now: numbers.before(all.sessions, before, 7, sameTime(now)) }
  return { last: { ...last, before: was.last }, now: { ...numbers.week(all, mon, now), today: day(now), before: was.now }, all, past: first < 0 ? [] : past.slice(first), met: all.spans && byDay(all.spans, now) }
}
// Of what both() read, only some conversations (is), and the meetings or not: one side of your work (sides.js).
export const only = (b, is, { met = true } = {}) => ({ ...b, all: { ...b.all, sessions: b.all.sessions.filter(is), ...(met ? {} : { spans: null }) } })
// Whether a week that's kept and was over by then had agents at work: there was more before a quiet month.
export const earlier = (t) => Object.values(kept().weeks).some((w) => w.to < day(t) && w.agents?.ms > 0)
// The same day and time a week ago, by the clock.
const sameTime = (now) => { const d = new Date(now); d.setDate(d.getDate() - 7); return d.getTime() }
// The last 30 days, today with them, from what both() read. (The days before them are further back than
// the logs are read, so there's nothing to compare them with.)
export const DAYS = 30
export function month(b, now = Date.now()) {
  const first = new Date(now)
  first.setHours(0, 0, 0, 0)
  return { ...numbers.week({ ...b.all, open: null }, plusDays(first, 1 - DAYS), now, DAYS), today: day(now), before: null }
}
// Every week there's anything to say of, oldest first: the ones kept, the last four from the logs where
// they weren't (the record is off, or they're not kept yet), last week and this one.
function weeksOf(b, now) {
  const by = new Map(b.past.map((w) => [w.from, w]))
  const mon = mondayOf(now)
  for (let i = 4; i > 1; i--) {
    const m = plusDays(mon, -7 * i)
    if (by.has(day(m)) || now - m.getTime() > DAYS * 864e5) continue
    const w = numbers.week({ ...b.all, open: null }, m, now)
    if (!numbers.empty(w)) by.set(w.from, w)
  }
  for (const w of [b.last, b.now]) by.set(w.from, w)
  return [...by.values()].sort((x, y) => (x.from < y.from ? -1 : 1))
}
// The numbers under the findings, for the days asked for: the last 7 and 30 from the logs, a column a
// day; 90 and a year from the weeks kept, a column a week (weekly), as far back as they go.
// (short: the first two alone, as the weeks kept are every account's.)
export function over(b, now = Date.now(), { short = false } = {}) {
  const first = new Date(now)
  first.setHours(0, 0, 0, 0)
  const days = (n) => ({ ...numbers.week({ ...b.all, open: null }, plusDays(first, 1 - n), now, n), today: day(now) })
  const long = (n) => {
    const from = day(plusDays(first, 1 - n))
    const weeks = weeksOf(b, now).filter((w) => w.to >= from)
    const total = (f) => weeks.reduce((a, w) => a + (f(w) || 0), 0)
    const each = (f) => weeks.map((w) => f(w) || 0)
    const all = (f) => { const o = {}; for (const w of weeks) for (const [k, v] of Object.entries(f(w) || {})) o[k] = Array.isArray(v) ? v.map((x, i) => x + (o[k]?.[i] || 0)) : (o[k] || 0) + v; return o }
    const done = (k) => each((w) => (w.done?.[k] || []).reduce((x, y) => x + y, 0))
    return {
      v: 1, from: weeks[0]?.from || from, to: day(now), weekly: weeks.map((w) => w.from), today: day(now), you: { min: null, kept: 'none' }, did: null,
      agents: { ms: total((w) => w.agents.ms), daily: each((w) => w.agents.ms), tools: all((w) => w.agents.tools), places: all((w) => w.agents.places), waitPlaces: all((w) => w.agents.waitPlaces), sessions: total((w) => w.agents.sessions), waiting: total((w) => w.agents.waiting), asks: total((w) => w.agents.asks) },
      away: { ms: total((w) => w.away.ms), daily: each((w) => w.away.ms) }, meetings: b.met ? { n: total((w) => w.meetings?.n), seconds: total((w) => w.meetings?.seconds) } : null,
      done: { opened: done('opened'), merged: done('merged'), commits: done('commits'), stopped: done('stopped'), files: total((w) => w.done?.files), places: all((w) => w.done?.places) },
    }
  }
  return { 7: days(7), 30: days(30), ...(short ? {} : { 90: long(90), 365: long(365) }) }
}
// Your year, a day at a time, from the weeks (both's): your agents' time and yours (ms), and meetings'
// (met: each day's, or null with Meeting Insights off). Only the days with something in them.
const YEAR = 372 * 864e5
function byDay(spans, now) {
  const out = {}
  for (const m of spans) if (m.start > now - YEAR && m.start <= now && m.seconds > 0) { const d = day(m.start); out[d] = (out[d] || 0) + Math.round(m.seconds * 1000) }
  return out
}
export function year(b, now = Date.now()) {
  const agents = {}, you = {}
  const from = day(now - YEAR)
  for (const w of weeksOf(b, now)) {
    const mon = new Date(`${w.from}T00:00`)
    for (let i = 0; i < 7; i++) {
      const d = day(plusDays(mon, i))
      if (d < from) continue
      if (w.agents?.daily?.[i] > 0) agents[d] = w.agents.daily[i]
      if (w.you?.daily?.[i] > 0) you[d] = w.you.daily[i] * 60000
    }
  }
  return { agents, you, meetings: b.met }
}
// Just this computer's agents in a week, for another of yours to show beside its own: nothing of your
// own time, your meetings or their notes is read for it.
export async function agentsWeek(which, now = Date.now()) {
  const m = plusDays(mondayOf(now), which === 'now' ? 0 : -7)
  return (which === 'now' ? null : kept().weeks[day(m)]) || numbers.week({ sessions: await insights.sessionsFrom(m.getTime()), mine: mytime.nobody() }, m, now)
}

// Every week's totals, your focus and what you put away: gone, for good. Weeks that ended before now
// aren't worked out again from the logs.
export function clear(now = Date.now()) {
  try {
    write(WEEKS(), { v: 1, begun: day(now), weeks: {} })
    write(YOURS(), { how: yours().how })
    for (const f of [WEEKS(), YOURS()]) fs.rmSync(`${f}.unreadable`, { force: true })
  } catch (e) { throw Object.assign(new Error(`The weeks kept couldn't be deleted from the disk just now (${e.code || e.message}). Try again.`), { status: 500 }) }
  unsaved = null
}

// ---------- What you're working on, and how Time Saved is worked out ----------
// (focus.base null: begun in a week that wasn't whole, so its first whole week is the one to compare
// with: mycoach.js.)
export function yours() {
  const { j, why } = read(YOURS())
  const f = plain(j.focus) && typeof j.focus.id === 'string' && (j.focus.base === null || Number.isFinite(j.focus.base)) && DATE.test(j.focus.week || '') ? { id: j.focus.id, at: String(j.focus.at || ''), week: j.focus.week, base: j.focus.base } : null
  const until = Object.fromEntries(Object.entries(plain(j.away) ? j.away : {}).filter(([, d]) => DATE.test(d)).slice(-40))
  const done = (Array.isArray(j.done) ? j.done : []).filter((x) => plain(x) && typeof x.id === 'string' && Number.isFinite(x.base)).slice(-20)
  const memory = Object.fromEntries(Object.entries(plain(j.kept) ? j.kept : {}).filter(([, d]) => DATE.test(d)).slice(-40))
  return { how: numbers.howOf(j.how), focus: f, away: until, done, kept: memory, why }
}
export function save(change) {
  const { why, ...is } = yours()
  if (why) throw Object.assign(new Error(`What you're working on can't be read just now (${why}), so nothing was changed. Try again in a moment.`), { status: 503 })
  const y = { ...is, ...change }
  try { write(YOURS(), y) } catch (e) { throw Object.assign(new Error(`What you're working on couldn't be saved to the disk just now (${e.code || e.message}), so nothing was changed. Try again in a moment.`), { status: 503 }) }
  return y
}
