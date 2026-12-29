// Your own to-dos: the action items that are yours in your meetings ("You: …", or no name, as
// meetwork.js reads them from each summary), together across the last two months' meetings, due
// when their words say ("Friday", "tomorrow", "before the board meeting").
//
// On a Mac, in a Reminders list you pick (reminders.js), so they reach your iPhone, Watch and Siri.
// It's asked once, on the meeting page, the first time a meeting has some ("Put your 2 to-dos in
// Reminders?"), never at setup; macOS asks its own question then, the first time. After a yes, each
// meeting's go there by themselves as its notes are first written (Settings › Meetings turns that
// off, or picks another list); after Not now, To Reminders on each one still sends it. Ticked off in
// either place, they're ticked in both (sync: every couple of minutes, and when a page looks). One
// deleted in Reminders says so, and can be added again.
//
// Asked to plan your day (the To-dos tab, the phone, or Chief of Staff's bridge todos plan), the open
// ones are placed in the free time between that day's meetings, in your working hours (Settings ›
// Mail's, as Find a time uses), the ones due soonest first: shown in Bridge AI, and each one in
// Reminders reminds you then (an alarm of Bridge AI's own, taken off again when it's planned anew).
// Nothing is written to the calendar, which stays read-only, as mail does.
//
// What's kept: on each item (meetings.setWork) its reminder ({ id, list, listTitle, at, done, by,
// gone }); in config.json, reminders ({ asked, on, list, listTitle }); in cache/todos.json how adding
// them went for each meeting (runs), the last sync, and the day planned.
import fs from 'node:fs'
import path from 'node:path'
import { cacheFile, writeFileAtomic } from './paths.js'
import * as meetings from './meetings.js'
import * as meetWork from './meetwork.js'
import * as rem from './reminders.js'
import { dueOf as dayNamed } from './home.js'
import { scheduleOf } from './freetimes.js'
import * as counts from './counts.js'
import { undoable } from './undoonce.js'

const FILE = cacheFile('todos.json')
const DAYS = 60
const DAY = 864e5
const MIN = 60e3
let cfg = {}
let saveSettings = async () => {}
// events(from, to): the calendar's events on those days (YYYY-MM-DD, both in), read only, or null
// where there's no calendar; device(): this computer's name, for "allow it on <name>".
let helpers = { events: async () => null, device: () => null }
export const configure = (c, o = {}) => { cfg = c || {}; if (o.save) saveSettings = o.save }
export const setHelpers = (h) => { helpers = { ...helpers, ...h } }

const fail = (message, code, more = {}) => Object.assign(new Error(message), code ? { code } : {}, more)
const readState = () => { try { const v = JSON.parse(fs.readFileSync(FILE, 'utf8')); return v && typeof v === 'object' && !Array.isArray(v) ? v : {} } catch { return {} } }
function writeState(fn) {
  const v = fn(readState())
  fs.mkdirSync(path.dirname(FILE), { recursive: true })
  writeFileAtomic(FILE, JSON.stringify(v, null, 1))
  return v
}
const settings = () => (cfg.reminders && typeof cfg.reminders === 'object' && !Array.isArray(cfg.reminders) ? cfg.reminders : {})
const ymd = (d) => new Date(d).toLocaleDateString('en-CA')
const hm = (d) => { const x = new Date(d); return `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}` }
const plain = (s) => String(s || '').replace(/[*_`~]/g, '').replace(/\s+/g, ' ').trim()

// ---------- When it's due ----------
const WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const WEEKDAY = /\b(sun|mon|tue|wed|thu|fri|sat)(?:day|s|sday|nesday|rsday|urday)?\b/
// On its own, only a whole day's name: "(Friday)", "Friday" ("sun" or "sat" alone are other words).
const WHOLE_DAY = /\b(sun|mon|tues|wednes|thurs|fri|satur)day\b/
// A meeting or event named after "before": "before the board meeting", "before Thursday's demo".
const BEFORE = /\bbefore (?:the |our |my |next |this )?([^,;.()]{3,60}?)(?:\s*$|[,;.()])/
const STOP = new Set(['the', 'our', 'my', 'next', 'this', 'with', 'meeting', 'call', 'sync', 'and'])
const wordsOf = (s) => String(s || '').toLowerCase().replace(/'s\b/g, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !STOP.has(w))
// The day (YYYY-MM-DD) or the day and time (YYYY-MM-DDTHH:MM) an item's words say it's due, and the
// words that said so; null when they don't. base: when the meeting was. events: the calendar's,
// for "before <a meeting>".
export function dueIn(text, { base = new Date(), events = [] } = {}) {
  const s = plain(text).toLowerCase()
  const b = new Date(base)
  const plus = (n) => { const d = new Date(b); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return ymd(d) }
  // Before a meeting on your calendar: its start, the next one after the meeting it came from whose
  // name has the words.
  const before = BEFORE.exec(s)
  if (before && !WEEKDAY.test(before[1]) && !/\b(today|tomorrow|eod|end of)\b/.test(before[1])) {
    const want = wordsOf(before[1])
    const e = want.length ? (events || []).filter((x) => !x.canceled && Date.parse(x.start) > +b).sort((x, y) => String(x.start).localeCompare(String(y.start)))
      .find((x) => { const have = new Set(wordsOf(x.title)); return want.every((w) => have.has(w)) }) : null
    if (e) return { due: e.allDay ? ymd(e.start) : `${ymd(e.start)}T${hm(e.start)}`, why: `before ${plain(e.title)}` }
  }
  const named = dayNamed(s, ymd(b))
  if (named) return { due: named, why: null }
  if (/\bnext week\b/.test(s)) return { due: plus(((1 - b.getDay() + 7) % 7) || 7), why: null }
  if (/\bthis week\b/.test(s)) return { due: plus((5 - b.getDay() + 7) % 7), why: null }
  if (/\b(end of (the )?month|eom)\b/.test(s)) return { due: ymd(new Date(b.getFullYear(), b.getMonth() + 1, 0, 12)), why: null }
  // A day of the week on its own: "(Friday)", "Friday".
  const wd = WHOLE_DAY.exec(s)
  if (wd) return { due: plus((WEEK.indexOf(wd[1].slice(0, 3)) - b.getDay() + 7) % 7), why: null }
  return null
}
// The words for a reminder: what to do, without who (it's yours) and without a day in brackets at
// the end, which is its due date now.
const titleOf = (it, due) => {
  const w = plain(it.what || it.text).replace(/^(you|me|i)\s*:\s*/i, '')
  const t = due ? w.replace(/\s*\((?:by |on |before |due )?[^()]{2,40}\)\s*$/i, '') : w
  return (t.charAt(0).toUpperCase() + t.slice(1)).slice(0, 400) || w
}
const day = (iso) => new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })

// ---------- Yours, across meetings ----------
// The meetings of the last days (not archived, not a combined one, with notes) and their items that
// are yours: [{ meeting, key, text, what, done, doneAt, reminder, handed }].
// A meeting's notes, read again only once the file has changed: how many are open is asked for more
// than once for a page (Home, Insights), each time over every meeting of the last weeks.
const read = new Map() // file -> { as, text }
function notesOf(id) {
  const file = path.join(meetings.fileDir(id), 'summary.md')
  const s = fs.statSync(file)
  const as = `${s.mtimeMs}:${s.ctimeMs}:${s.size}:${s.ino}`
  const hit = read.get(file)
  if (hit?.as === as) return hit.text
  const text = fs.readFileSync(file, 'utf8')
  if (read.size > 1000) read.clear()
  read.set(file, { as, text })
  return text
}
function yours({ days = DAYS } = {}) {
  const since = Date.now() - days * DAY
  const out = []
  for (const m of meetings.list()) {
    if (m.archived || m.parts || !m.hasSummary || !(Date.parse(m.startedAt) >= since)) continue
    let summary = ''
    try { summary = notesOf(m.id) } catch { continue }
    for (const it of meetWork.itemsFor(m, summary)) {
      if (!it.yours) continue
      const w = it.work || {}
      out.push({ meeting: { id: m.id, title: m.title, startedAt: m.startedAt }, key: it.workKey || it.key, text: it.text, what: it.what, done: !!(w.done || it.ticked), doneAt: w.done || null, reminder: w.reminder || null, handed: !!(w.agent || w.chief || w.handed) })
    }
  }
  return out
}
// Events for "before <a meeting>": read only when an item says so, the next month's.
async function eventsFor(items) {
  if (!items.some((x) => /\bbefore\b/i.test(x.text))) return []
  const from = new Date()
  const to = new Date(Date.now() + 31 * DAY)
  return (await helpers.events(ymd(Math.min(...items.map((x) => Date.parse(x.meeting?.startedAt || from)), +from)), ymd(to)).catch(() => null)) || []
}
async function withDue(items) {
  const events = await eventsFor(items)
  return items.map((x) => { const d = dueIn(x.text, { base: x.meeting.startedAt, events }); return { ...x, due: d?.due || null, dueWhy: d?.why || null, title: titleOf(x, d?.due) } })
}
// Open ones in the order they're due: overdue and today's first, then the next days', then the rest,
// the newest meeting's first.
const DUE_LAST = '9999'
const byDue = (a, b) => (a.due || DUE_LAST).localeCompare(b.due || DUE_LAST) || String(b.meeting.startedAt).localeCompare(String(a.meeting.startedAt))

// ---------- Reminders ----------
// The ones of a meeting that could go to Reminders: yours, open, not with an agent or Chief of
// Staff, not there already (or deleted there, only when asked for by key).
const offered = (x, keys) => x.yours && !x.ticked && !x.work?.done && !x.work?.agent && !x.work?.chief && !x.work?.handed && (keys ? keys.includes(x.key) || keys.includes(x.workKey) : !x.work?.reminder)
// What the meeting page shows about Reminders: whether it's here, whether it may (access), whether
// it was asked and what was said, the list, how adding this meeting's went (run), and how many of its
// own could go now (offer). items: the meeting's items as /work describes them.
export async function forMeeting(id, items = []) {
  if (!rem.available()) return { available: false }
  const s = settings()
  const run = readState().runs?.[id] || null
  const offer = items.filter((x) => x.yours && !x.ticked && x.state !== 'done' && !x.reminder && !x.agent && !x.chief && !x.handed).length
  return { available: true, access: await rem.status(), asked: s.asked || null, on: s.on === true, list: s.list ? { id: s.list, title: s.listTitle || '' } : null, run, offer, device: helpers.device() }
}
function noteRun(id, run) { writeState((s) => ({ ...s, runs: Object.fromEntries([...Object.entries(s.runs || {}).filter(([k]) => k !== id).slice(-199), [id, run]]) })) }

// May it add to Reminders now? Asks macOS (its own question) the first time, from this computer only:
// from a phone, or another computer's window, it's said where to allow it.
async function access({ here }) {
  let state = await rem.status({ fresh: true })
  if (state === 'unknown' && here) state = await rem.ask()
  if (state === 'granted') return
  const e = rem.accessError(state)
  if (state === 'unknown') e.message = `The first time, macOS asks on ${helpers.device() || 'the Mac'} whether Bridge AI may add to Reminders. Allow it there.`
  throw e
}
// A meeting's to-dos into Reminders: the ones given by key, else all of yours that aren't there yet.
// list: a list's id (else the one you picked before, else your default list). by: you, or auto (as
// its notes are first written). here: asked on this computer, where macOS can ask its question.
export async function add(id, { keys = null, list = null, by = 'you', here = true } = {}) {
  if (!rem.available()) throw fail('Reminders is on a Mac only.', 'reminders_unavailable')
  const s = settings()
  try {
    await access({ here })
    const { m, items } = meetWork.itemsOf(id)
    const want = items.filter((x) => offered(x, keys ? [].concat(keys).map(String) : null))
    if (!want.length) throw fail(keys ? 'That one isn\'t yours to add, or it\'s done.' : 'None of this meeting\'s to-dos are left to add.', 'nothing')
    const dated = await withDue(want.map((x) => ({ ...x, meeting: { id, startedAt: m.startedAt } })))
    const r = await rem.add(dated.map((x) => ({ title: titleOf(x, x.due), notes: `From "${plain(m.title)}", ${day(m.startedAt)}, in Bridge AI.${x.dueWhy ? ` Due ${x.dueWhy}.` : ''}`, due: x.due })), list || s.list || null)
    const at = new Date().toISOString()
    let added = 0
    const failed = []
    dated.forEach((x, i) => {
      const got = r.items[i]
      if (!got?.id) { failed.push(got?.error || 'Not added'); return }
      added++
      meetings.setWork(id, x.workKey || x.key, { text: x.text, reminder: { id: got.id, list: r.list.id, listTitle: r.list.title, at, done: false, by, due: x.due || null } })
    })
    if (added) counts.add('reminders.added', added)
    // The first yes is the answer to the question asked once: after it, a meeting's go by themselves.
    if (by === 'you' && (!s.asked || s.list !== r.list.id)) await saveSettings({ ...s, asked: s.asked || at, on: s.asked ? s.on === true : true, list: r.list.id, listTitle: r.list.title })
    const run = { at, by, added, list: r.list.title, failed: failed.length, error: failed.length ? failed[0] : null }
    noteRun(id, run)
    return { ...run, listId: r.list.id }
  } catch (e) {
    // (Asked for: the one who asked is told. By itself: the meeting says why, until it goes.)
    if (by === 'auto' && e.code !== 'nothing') noteRun(id, { at: new Date().toISOString(), by, added: 0, error: e.message, code: e.code || null, state: e.state || null })
    throw e
  }
}
// Not now: asked, and nothing goes by itself (To Reminders on each one still sends it).
export async function notNow() {
  await saveSettings({ ...settings(), asked: settings().asked || new Date().toISOString(), on: false })
  return { ok: true }
}
// Settings › Meetings: by themselves or not, and the list.
export async function setChoice({ on, list, listTitle } = {}) {
  const s = settings()
  const next = { ...s, asked: s.asked || new Date().toISOString() }
  if (typeof on === 'boolean') next.on = on
  if (typeof list === 'string' && list) { next.list = list.slice(0, 200); next.listTitle = String(listTitle || '').slice(0, 200) || null }
  await saveSettings(next)
  return next
}
export async function lists() {
  if (!rem.available()) throw fail('Reminders is on a Mac only.', 'reminders_unavailable')
  const state = await rem.status({ fresh: true })
  if (state !== 'granted') throw rem.accessError(state)
  return rem.lists()
}

// As a meeting's notes are first written (meetings.js summarized): with the yes said, its to-dos go
// to Reminders by themselves. Never asks macOS anything: without access, the meeting says why.
export async function summarized(id, { first = false } = {}) {
  if (!first || !rem.available() || settings().on !== true) return null
  try { return await add(id, { by: 'auto', here: false }) } catch (e) { return { error: e.message } }
}

// Ticked or unticked here: the same in Reminders. null when it isn't there; { error } when Reminders
// couldn't be changed (ticked here all the same).
export async function ticked(id, key, on) {
  let it = null
  try { it = meetWork.itemsOf(id).items.find((x) => x.key === key || x.workKey === key) } catch { return null }
  const r = it?.work?.reminder
  if (!r || r.gone || !rem.available()) return null
  const k = it.workKey || it.key
  try {
    await rem.done(r.id, on)
    meetings.setWork(id, k, { reminder: { ...r, done: on } })
    return { ok: true }
  } catch (e) {
    if (/isn't in Reminders any more/.test(e.message)) meetings.setWork(id, k, { reminder: { ...r, gone: new Date().toISOString() } })
    return { error: e.message, code: e.code || null }
  }
}

// Each one in Reminders, as it is there now: ticked or unticked there since Bridge AI last looked,
// it's the same here; ticked here while Reminders couldn't be told, Reminders is told now; deleted
// there, it says so.
let syncing = null
let lastSync = 0
export function sync() {
  if (syncing) return syncing
  lastSync = Date.now()
  syncing = (async () => {
    if (!rem.available()) return null
    const linked = yours({ days: 120 }).filter((x) => x.reminder?.id && !x.reminder.gone)
    if (!linked.length) return { n: 0 }
    if ((await rem.status()) !== 'granted') { writeState((s) => ({ ...s, sync: { at: new Date().toISOString(), error: rem.accessError(settings().asked ? 'denied' : 'unknown').message } })); return null }
    const there = await rem.get(linked.map((x) => x.reminder.id))
    let ticks = 0
    for (const x of linked) {
      const r = there[x.reminder.id]
      if (!r) continue
      if (!r.found) { meetings.setWork(x.meeting.id, x.key, { reminder: { ...x.reminder, gone: new Date().toISOString() } }); continue }
      if (r.done !== !!x.reminder.done) {
        meetings.setWork(x.meeting.id, x.key, { done: r.done ? r.doneAt || new Date().toISOString() : null, reminder: { ...x.reminder, done: r.done } })
        if (r.done) ticks++
      } else if (r.done !== x.done) {
        await rem.done(x.reminder.id, x.done).then(() => meetings.setWork(x.meeting.id, x.key, { reminder: { ...x.reminder, done: x.done } }), () => {})
      }
    }
    if (ticks) counts.add('reminders.ticked', ticks)
    writeState((s) => ({ ...s, sync: { at: new Date().toISOString(), error: null } }))
    return { n: linked.length, ticks }
  })().catch((e) => { writeState((s) => ({ ...s, sync: { at: new Date().toISOString(), error: e.message } })); return null }).finally(() => { syncing = null })
  return syncing
}
// From a page's look: at most every 20 seconds.
export const syncSoon = (ms = 20000) => (Date.now() - lastSync < ms ? Promise.resolve(null) : sync())
let timer = null
export function start(every = Number(process.env.BRIDGE_TODOS_SYNC_MS || 120000)) {
  clearInterval(timer)
  timer = setInterval(() => { sync().catch(() => {}) }, every)
  timer.unref?.()
}

// ---------- Plan your day ----------
// A quick one (send, reply, book…) takes a quarter of an hour; the rest half an hour.
const QUICK = /\b(send|email|e-mail|reply|forward|book|ping|call|share|confirm|remind|schedule|text|post)\b/i
const lengthOf = (x) => (QUICK.test(x.what || x.text) ? 15 : 30) * MIN
const GAP = 5 * MIN
const away = (e) => /\b(out of (?:the )?office|ooo|vacation|holiday|leave|pto|day off)\b/i.test(e.title || '')
// The open to-dos placed in the free time between the day's meetings (today, from now; or tomorrow),
// in your working hours, the ones due soonest first, each with an alarm in Reminders when it's there.
// { day, at, items, left, meetings, calendar, hours, errors }.
export async function plan({ day: which = 'today', now = new Date() } = {}) {
  const base = new Date(now)
  if (which === 'tomorrow') base.setDate(base.getDate() + 1)
  const s = scheduleOf(cfg)
  const at = (mins) => new Date(base.getFullYear(), base.getMonth(), base.getDate(), Math.floor(mins / 60), mins % 60).getTime()
  const start = at(s.start), end = at(s.end)
  const from = which === 'today' ? Math.max(start, Math.ceil((+now + GAP) / (15 * MIN)) * 15 * MIN) : start
  // The day's meetings, from the calendar (read only); none where there's no calendar, and why.
  const cal = { read: false, why: null, code: null }
  let events = []
  try {
    const got = await helpers.events(ymd(base), ymd(base))
    if (got) { events = got; cal.read = true } else cal.why = 'none'
  } catch (e) { cal.why = e.message; cal.code = e.code || null }
  const busy = events.filter((e) => !e.canceled && e.response !== 'declined' && (!e.allDay || away(e))).map((e) => [Date.parse(e.start) - GAP, Date.parse(e.end) + GAP]).sort((a, b) => a[0] - b[0])
  const gaps = []
  let t = from
  for (const [a, b] of busy) { if (b <= t) continue; if (a > t) gaps.push([t, Math.min(a, end)]); t = Math.max(t, b); if (t >= end) break }
  if (t < end) gaps.push([t, end])
  const open = (await withDue(yours().filter((x) => !x.done && (!x.handed || x.reminder)))).sort(byDue)
  const placed = []
  for (const x of open) {
    const len = lengthOf(x)
    const g = gaps.find(([a, b]) => b - a >= len)
    if (!g) continue
    placed.push({ meeting: { id: x.meeting.id, title: x.meeting.title }, key: x.key, text: x.text, what: x.what, title: x.title, due: x.due, start: new Date(g[0]).toISOString(), end: new Date(g[0] + len).toISOString(), reminder: x.reminder && !x.reminder.gone ? x.reminder.id : null, alarm: null })
    g[0] += len + GAP
  }
  placed.sort((a, b) => a.start.localeCompare(b.start))
  // Each one in Reminders reminds you then: the alarm of the day planned before moves, or goes.
  const was = readState().plan
  const before = new Map((was?.day === ymd(base) ? was.items : []).filter((x) => x.reminder && x.alarm).map((x) => [x.reminder, x.alarm]))
  const errors = []
  if (rem.available() && (placed.some((x) => x.reminder) || before.size) && (await rem.status()) === 'granted') {
    for (const x of placed.filter((p) => p.reminder)) {
      try { await rem.alarm(x.reminder, x.start, before.get(x.reminder) || null); x.alarm = x.start } catch (e) { errors.push(e.message) }
      before.delete(x.reminder)
    }
    for (const [id, alarm] of before) await rem.alarm(id, null, alarm).catch(() => {})
  }
  const out = { day: ymd(base), which, at: new Date().toISOString(), items: placed, left: open.length - placed.length, open: open.length, meetings: busy.length, calendar: cal, hours: { start: new Date(start).toISOString(), end: new Date(end).toISOString() }, errors: [...new Set(errors)].slice(0, 3) }
  writeState((st) => ({ ...st, plan: out }))
  counts.add('todos.planned')
  return out
}
// The day planned, while it's today or later.
export function planned() {
  const p = readState().plan
  return p && p.day >= ymd(new Date()) ? p : null
}
// The plan taken away, and with it the alarms it put in Reminders.
export async function clearPlan() {
  const p = readState().plan
  const timed = async (fn) => { if (p && rem.available() && (await rem.status()) === 'granted') for (const x of p.items || []) if (x.reminder && x.alarm) await fn(x).catch(() => {}) }
  await timed((x) => rem.alarm(x.reminder, null, x.alarm))
  writeState((st) => { const { plan: _, ...rest } = st; return rest })
  if (!p) return { ok: true }
  return undoable({ ok: true }, async () => {
    if (readState().plan) throw new Error('There\'s another plan now')
    writeState((st) => ({ ...st, plan: p }))
    await timed((x) => rem.alarm(x.reminder, x.alarm, null))
  })
}

// Settings › Meetings: whether Reminders is here, may be used, was asked, and the list.
export async function reminderState() {
  const available = rem.available()
  if (!available) return { available: false }
  const s = settings()
  return { available, access: await rem.status(), asked: s.asked || null, on: s.on === true, list: s.list ? { id: s.list, title: s.listTitle || '' } : null, device: helpers.device() }
}

// ---------- The To-dos tab, the phone and Chief of Staff ----------
// Everything about your to-dos at once: Reminders (here or not, allowed or not, asked, the list), the
// open ones in the order they're due and the last few ticked off, the day planned and the last sync.
// How many of your to-dos are open, read from the meetings alone (no Reminders, no calendar): for
// Home, whose Your To-dos tile adds itself the first time there's one.
// Yours still open that no agent has (Insights › Worth Trying).
export const notHanded = () => yours().filter((x) => !x.done && !x.handed).length
export const openCount = () => yours().filter((x) => !x.done && (!x.handed || x.reminder)).length
// Every one of yours the To-dos tab has, open and done (⌘K, findmine.js).
export const mine = () => yours().filter((x) => !x.handed || x.reminder)
export async function view() {
  syncSoon().catch(() => {})
  const s = settings()
  const available = rem.available()
  const all = await withDue(yours().filter((x) => !x.handed || x.reminder))
  const open = all.filter((x) => !x.done).sort(byDue)
  const done = all.filter((x) => x.done).sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || ''))).slice(0, 10)
  const st = readState()
  return {
    available, access: available ? await rem.status() : null, asked: s.asked || null, on: s.on === true,
    list: s.list ? { id: s.list, title: s.listTitle || '' } : null, device: helpers.device(),
    open, done, plan: planned(), sync: available ? st.sync || null : null, today: ymd(new Date()),
  }
}
