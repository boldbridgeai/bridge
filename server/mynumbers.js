// Insights › Overview: a week of yours in numbers, or the last 30 days. What your agents finished
// (made.js) and their time, what of it ran while you were away (insights.js sessionsFrom), your own time
// in Bridge AI (mytime.js), what you did from your phone or
// another computer, Computer Use's runs (remote.js's Screen Activity), meetings and their notes, and what
// you dictated. week() is all counting, nothing read or kept here; myweeks.js keeps each week that's
// over for good, and saved() works out the estimate from any of them.
//
// Raw numbers: milliseconds (ms), minutes (min) and counts, by day (a week's seven, Monday first), project folder,
// space id, tool and part. Never a title, a name or a word.
//
// While you were away: an agent's time in a five minutes with none of you in it. Where your time was
// being recorded, that's what the record says (and, for a conversation run outside Bridge AI, the ten
// minutes around each message to it, as nothing else says you were there). Before that, the ten
// minutes around each message to any agent: the logs have those.
//
// Your time with them (Time Saved takes it off): what's recorded on agents and Chief of Staff, and the
// same ten minutes wherever the record has nothing of yours to say so.
import { day, folderOf, plusDays, startsOf } from './insights.js'
import { doneIn, totals } from './made.js'
import { DID, FROM, STEP } from './mytime.js'

const H = 3600000
const MOST = 40 // projects, and spaces, kept for a week: the rest go together
const AT_ONCE = STEP / 2 // an agent at work for this much of a five minutes was one of those at once
const add = (o, k, by) => { if (by) o[k] = (o[k] || 0) + by }
const total = (o) => Object.values(o).reduce((a, b) => a + b, 0)
// The most first; past MOST, the rest under ''.
const top = (o) => {
  const all = Object.entries(o).map(([k, v]) => [k, Math.round(v)]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])
  const out = Object.fromEntries(all.slice(0, MOST))
  for (const [, v] of all.slice(MOST)) add(out, '', v)
  return out
}
let split = null
try { split = new Intl.Segmenter(undefined, { granularity: 'word' }) } catch { /* by spaces, then */ }
// How many words, in a language without spaces between them too.
export function wordsIn(text) {
  const s = String(text || '')
  if (!split || !/[\u0e00-\u0eff\u3040-\u30ff\u3400-\u9fff]/.test(s)) return (s.match(/\S+/g) || []).length
  let n = 0
  for (const x of split.segment(s)) if (x.isWordLike) n++
  return n
}

// sessions: insights.sessionsFrom; mine: mytime.read(); spans: each meeting's { start, seconds }, or null
// with Meeting Insights off; notes: when each meeting with written notes started (ms); dictated: each
// { at, ms, words }, or null with their history off; screens: Computer Use's runs { at, seconds } as
// Screen Activity has them, for the days before the record counted them itself (mine.runs);
// open: your open action items no agent has, now. monday: the week's first moment here. n: how many days
// (30 for the last 30 days, from the first of them).
export function week({ sessions = [], mine, spans = null, notes = [], dictated = null, screens = [], open = null }, monday, now = Date.now(), n = 7) {
  const t0 = monday.getTime()
  const end = plusDays(monday, n).getTime()
  const t1 = Math.min(end, now)
  const dates = Array.from({ length: n }, (_, i) => day(plusDays(monday, i)))
  const none = () => Array(n).fill(0)
  const at = new Map(dates.map((d, i) => [d, i]))
  const starts = startsOf(monday, n)
  const inWeek = (b) => b >= starts[0] && b < starts[n]
  const dayAt = (b) => { let i = n - 1; while (i > 0 && b < starts[i]) i--; return i }

  // ---- You ----
  const you = { min: 0, daily: none(), parts: {}, places: {}, spaces: {}, from: {} }
  let withAgents = 0
  for (const [b, all] of mine.slots) {
    if (!inWeek(b)) continue
    for (const e of all) {
      you.min += e.min
      you.daily[dayAt(b)] += e.min
      add(you.parts, e.part, e.min)
      add(you.from, e.from, e.min)
      if (e.place) add(you.places, e.place, e.min)
      if (e.space) add(you.spaces, e.space, e.min)
      if (e.part === 'agents' || e.part === 'chief') withAgents += e.min
    }
  }
  you.places = top(you.places)
  you.spaces = top(you.spaces)
  // How much of the week so far was being recorded: all of it, some, or none.
  let covered = 0, steps = 0
  for (let t = t0; t < t1; t += H / 4) { steps++; if (mine.covers(t)) covered++ }
  // (Begun a few minutes ago: known from then.)
  you.kept = !covered && !mine.covers(t1 - 1) ? 'none' : covered >= steps - 1 ? 'all' : 'some'
  you.since = you.kept === 'some' && mine.since > t0 ? new Date(mine.since).toISOString() : null
  const did = {}
  for (const d of dates) for (const [f, x] of Object.entries(mine.did[d] || {})) if (FROM.includes(f)) for (const [k, v] of Object.entries(x)) { did[f] ||= {}; add(did[f], k, v) }

  // ---- Your agents ----
  const a = { ms: 0, daily: none(), tools: {}, places: {}, spaces: {}, sessions: 0, messages: 0, waiting: 0, asks: 0, waitDaily: none(), waitPlaces: {} }
  const wrote = new Set() // the five minutes around a message to any agent
  const outside = new Set() // and around one to a conversation run outside Bridge AI
  for (const s of sessions) for (const k of Object.keys(s.wrote || {})) for (const b of [Number(k), Number(k) + 1]) { wrote.add(b); if (!s.seen) outside.add(b) }
  const slot = new Map() // five minutes -> { ms, away, n }
  for (const s of sessions) {
    const place = folderOf(s.cwd) || ''
    let ms = 0
    for (const [d, v] of Object.entries(s.days || {})) if (at.has(d)) { ms += v; a.daily[at.get(d)] += v }
    // (One of Bridge AI's own record from before its days were noted: on the day it was last seen.)
    if (s.fromBridge && !Object.keys(s.days || {}).length && at.has(day(s.end))) { ms = s.active; a.daily[at.get(day(s.end))] += ms }
    if (ms || at.has(day(s.end))) a.sessions++
    a.ms += ms
    add(a.tools, s.kind, ms)
    add(a.places, place, ms)
    if (s.space) add(a.spaces, s.space, ms)
    const near = new Set()
    for (const [b, k] of Object.entries(s.wrote || {})) { near.add(Number(b)); near.add(Number(b) + 1); if (inWeek(Number(b))) a.messages += k }
    if (s.fromBridge && at.has(day(s.end))) a.messages += s.you || 0
    for (const [d, v] of Object.entries(s.waits || {})) if (at.has(d)) { a.waiting += v; a.waitDaily[at.get(d)] += v; add(a.waitPlaces, place, v) }
    for (const [d, v] of Object.entries(s.asked || {})) if (at.has(d)) a.asks += v
    for (const [k, v] of Object.entries(s.slots || {})) {
      const b = Number(k)
      if (!inWeek(b) || !(v > 0)) continue
      const there = mine.covers(b * STEP) ? mine.slots.has(b) || (!s.seen && near.has(b)) : wrote.has(b)
      const x = slot.get(b) || { ms: 0, away: 0, n: 0 }
      x.ms += v
      if (!there) x.away += v
      if (v >= AT_ONCE) x.n++
      slot.set(b, x)
    }
  }
  a.places = top(a.places)
  a.spaces = top(a.spaces)
  a.waitPlaces = top(a.waitPlaces)
  a.tools = top(a.tools)

  // ---- While you were away ----
  const away = { ms: 0, daily: none(), longest: null, most: 0, typical: 0, busy: 0, together: 0 }
  const counts = []
  let run = null
  for (const b of [...slot.keys()].sort((x, y) => x - y)) {
    const x = slot.get(b)
    away.ms += x.away
    away.daily[dayAt(b)] += x.away
    counts.push(Math.max(1, x.n))
    away.busy += STEP
    if (x.n > 1) away.together += STEP
    // On their own, one five minutes after another (one with nothing in between is still the same
    // stretch); one with you in it ends it.
    const alone = x.away > 0 && x.away === x.ms
    const you2 = run && b - run.to === 2 && mine.slots.has(b - 1) && mine.covers((b - 1) * STEP)
    if (!alone) run = null
    else if (run && b - run.to <= 2 && !you2) run.to = b
    else run = { from: b, to: b }
    if (run && (!away.longest || run.to - run.from + 1 > away.longest.ms / STEP)) away.longest = { ms: (run.to - run.from + 1) * STEP, at: run.from * STEP }
  }
  if (away.longest) away.longest.at = new Date(away.longest.at).toISOString()
  counts.sort((x, y) => x - y)
  away.most = counts.at(-1) || 0
  away.typical = counts.length ? counts[Math.floor((counts.length - 1) / 2)] : 0
  // Your time with them: on agents and Chief of Staff, as recorded; for what wasn't, the ten minutes
  // around each message, and with the record on, around each to a conversation run outside Bridge AI
  // when you weren't in Bridge AI then.
  let guess = 0
  for (const b of wrote) if (inWeek(b) && b * STEP < t1 && (mine.covers(b * STEP) ? outside.has(b) && !mine.slots.has(b) : true)) guess++
  const withMs = withAgents * 60000 + guess * STEP

  // ---- Meetings, what you said, Computer Use ----
  const within = (t) => t >= t0 && t < end
  const met = spans ? spans.filter((m) => within(m.start)) : null
  const said = dictated ? dictated.filter((x) => within(x.at)) : null
  const seen = screens.filter((x) => within(x.at) && !mine.covers(x.at))
  const runs = Object.entries(mine.runs || {}).filter(([d]) => at.has(d)).map(([, r]) => r)
  return {
    v: 1, from: dates[0], to: dates[n - 1],
    you: you.kept === 'none' ? { min: null, kept: 'none' } : you,
    did: you.kept === 'none' ? null : did,
    agents: { ...a, ms: Math.round(a.ms), daily: a.daily.map(Math.round), with: Math.min(withMs, n * 24 * H) },
    done: doneIn(sessions, starts, folderOf),
    away: { ...away, ms: Math.round(away.ms), daily: away.daily.map(Math.round), by: you.kept === 'all' ? 'record' : you.kept === 'some' ? 'both' : 'messages' },
    meetings: met && { n: met.length, seconds: Math.round(met.reduce((x, m) => x + (m.seconds || 0), 0)) },
    notes: notes.filter(within).length,
    dictated: said && { n: said.length, words: said.reduce((x, d) => x + d.words, 0), ms: said.reduce((x, d) => x + d.ms, 0) },
    screens: { n: seen.length + runs.reduce((x, r) => x + r[0], 0), seconds: Math.round(seen.reduce((x, r) => x + (r.seconds || 0), 0) + runs.reduce((x, r) => x + r[1], 0)) },
    open,
  }
}
// The period before, to compare with: what was finished in it, and how long agents worked. until: only as
// far into it as this one has got (this week against last week by the same day and time); then no
// waiting, which is known by day only.
export function before(sessions, first, n, until = null) {
  const starts = startsOf(first, n)
  const dates = new Set(starts.slice(0, n).map((_, i) => day(plusDays(first, i))))
  const cut = until == null ? starts[n] : Math.min(starts[n], Math.ceil(until / STEP))
  let ms = 0, waiting = 0
  for (const s of sessions) {
    if (until != null) { for (const [b, v] of Object.entries(s.slots || {})) if (b >= starts[0] && b < cut) ms += v; continue }
    if (s.fromBridge && !Object.keys(s.days || {}).length && dates.has(day(s.end))) ms += s.active
    for (const [d, v] of Object.entries(s.days || {})) if (dates.has(d)) ms += v
    for (const [d, v] of Object.entries(s.waits || {})) if (dates.has(d)) waiting += v
  }
  const upTo = until == null ? starts : [starts[0], Math.max(starts[0], cut)]
  return { ms: Math.round(ms), waiting: until == null ? waiting : null, done: totals(doneIn(sessions, upTo, folderOf)) }
}
// A kept week as it's read back, whole: each part there and of its kind, what's missing none or not
// known, so a file changed by hand or by another version never breaks the page. null: not a week.
const plain = (x) => !!x && typeof x === 'object' && !Array.isArray(x)
const DATE = /^\d{4}-\d\d-\d\d$/
export function asWeek(j, from = j?.from) {
  if (!plain(j) || !DATE.test(from || '') || !plain(j.agents) || !Number.isFinite(j.agents.ms) || !plain(j.away) || !Number.isFinite(j.away.ms)) return null
  const n = (x) => (Number.isFinite(x) && x > 0 ? x : 0)
  const seven = (x) => Array.from({ length: 7 }, (_, i) => n(Array.isArray(x) ? x[i] : 0))
  const each = (o) => Object.fromEntries(Object.entries(plain(o) ? o : {}).filter(([, v]) => n(v)))
  const both = (o, ...ks) => (plain(o) && ks.every((k) => Number.isFinite(o[k])) ? Object.fromEntries(ks.map((k) => [k, n(o[k])])) : null)
  const time = (x) => (typeof x === 'string' && Number.isFinite(Date.parse(x)) ? x : null)
  const y = plain(j.you) ? j.you : {}
  const known = ['all', 'some'].includes(y.kept) && Number.isFinite(y.min)
  const a = j.agents, w = j.away
  const longest = both(w.longest, 'ms')
  const d = plain(j.done) ? j.done : null
  return {
    v: 1, from, to: day(plusDays(new Date(`${from}T00:00`), 6)),
    you: known ? { min: n(y.min), daily: seven(y.daily), parts: each(y.parts), places: each(y.places), spaces: each(y.spaces), from: each(y.from), kept: y.kept, since: time(y.since) } : { min: null, kept: 'none' },
    did: known && plain(j.did) ? Object.fromEntries(FROM.filter((f) => plain(j.did[f])).map((f) => [f, Object.fromEntries(DID.map((k) => [k, n(j.did[f][k])]).filter(([, v]) => v))])) : null,
    agents: { ms: n(a.ms), daily: seven(a.daily), tools: each(a.tools), places: each(a.places), spaces: each(a.spaces), sessions: n(a.sessions), messages: n(a.messages), waiting: n(a.waiting), asks: n(a.asks), waitDaily: seven(a.waitDaily), waitPlaces: each(a.waitPlaces), with: n(a.with) },
    // (A week kept before these were read has none.)
    done: d && { opened: seven(d.opened), merged: seven(d.merged), commits: seven(d.commits), stopped: seven(d.stopped), files: n(d.files), places: Object.fromEntries(Object.entries(plain(d.places) ? d.places : {}).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, Array.from({ length: 5 }, (_, i) => n(v[i]))])) },
    away: { ms: n(w.ms), daily: seven(w.daily), longest: longest && time(w.longest.at) ? { ...longest, at: w.longest.at } : null, most: n(w.most), typical: n(w.typical), busy: n(w.busy), together: n(w.together), by: ['record', 'both', 'messages'].includes(w.by) ? w.by : 'messages' },
    meetings: both(j.meetings, 'n', 'seconds'), notes: n(j.notes), dictated: both(j.dictated, 'n', 'words', 'ms'), screens: both(j.screens, 'n', 'seconds') || { n: 0, seconds: 0 },
    open: Number.isFinite(j.open) ? n(j.open) : null,
  }
}
// Whether anything at all was in it.
export const empty = (w) => !w || !(w.you?.min || w.agents?.ms || w.agents?.sessions || w.meetings?.n || w.dictated?.n || w.screens?.n || w.notes)

// ---------- Time saved, an estimate ----------
// How it's worked out, changeable by you: what an hour an agent worked counts for (half an hour of
// yours, the same, or twice), how fast you type, and the minutes notes written for a meeting save.
// (Half to begin with: agents working side by side each count, so a whole hour of yours for each of
// theirs would say more than the week had in it.)
export const RATES = [0.5, 1, 2]
export const HOW = { rate: 0.5, wpm: 40, note: 10 }
export const howOf = (x) => ({
  rate: RATES.includes(x?.rate) ? x.rate : HOW.rate,
  wpm: Number.isInteger(x?.wpm) && x.wpm >= 10 && x.wpm <= 150 ? x.wpm : HOW.wpm,
  note: Number.isInteger(x?.note) && x.note >= 0 && x.note <= 120 ? x.note : HOW.note,
})
// Each line on its own, never below zero, then added up. enough: whether there's anything like enough to
// say a figure at all (an hour of agents, 200 words or one meeting's notes).
export function saved(w, how = HOW) {
  const h = howOf(how)
  const agents = { ms: w.agents.ms, rate: h.rate, with: w.agents.with, saved: Math.max(0, w.agents.ms * h.rate - w.agents.with) }
  const words = w.dictated?.words || 0
  const spoke = w.dictated?.ms || 0
  const dictation = { words, wpm: h.wpm, ms: spoke, saved: Math.max(0, (words / h.wpm) * 60000 - spoke) }
  const notes = { n: w.notes, each: h.note, saved: w.notes * h.note * 60000 }
  return { enough: w.agents.ms >= H || words >= 200 || w.notes > 0, ms: Math.round(agents.saved + dictation.saved + notes.saved), agents, dictation, notes }
}
// One number of a week, for Over time and a focus: hours (ms and minutes), counts; null: not known.
export const FIGURES = {
  opened: (w) => (w.done ? w.done.opened.reduce((x, y) => x + y, 0) : null),
  merged: (w) => (w.done ? w.done.merged.reduce((x, y) => x + y, 0) : null),
  commits: (w) => (w.done ? w.done.commits.reduce((x, y) => x + y, 0) : null),
  stopped: (w) => (w.done ? w.done.stopped.reduce((x, y) => x + y, 0) : null),
  agents: (w) => w.agents.ms / H,
  you: (w) => (w.you.min == null || w.you.kept !== 'all' ? null : w.you.min / 60),
  away: (w) => w.away.ms / H,
  waiting: (w) => w.agents.waiting / H,
  together: (w) => w.away.together / H,
  remote: (w) => (w.you.min == null || w.you.kept !== 'all' ? null : ((w.you.from.phone || 0) + (w.you.from.other || 0)) / 60),
  answers: (w) => (w.did && w.you.kept === 'all' ? total(Object.fromEntries(Object.entries(w.did).map(([f, x]) => [f, x.answers || 0]))) : null),
  meetings: (w) => (w.meetings ? w.meetings.seconds / 3600 : null),
  dictated: (w) => (w.dictated ? w.dictated.words : null),
  open: (w) => w.open ?? null,
}
export const figure = (w, k, how) => {
  const v = k === 'saved' ? (saved(w, how).enough ? saved(w, how).ms / H : null) : FIGURES[k]?.(w)
  return v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10
}
