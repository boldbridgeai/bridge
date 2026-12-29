// Home (home.on, on unless you turn it off): what needs you, what's ready to look at and what's coming up on
// this computer, in one list for Home (src/components/NeedsHome.jsx) and for your other devices'
// Home, which ask for it with this device's summary (machines.js). Each item says which of the
// three it belongs to (group), or none: Everything shows those too.
//
// - Needs you: the needs-you inbox's questions, permissions and failed runs (needsyou.js), the
//   Chief of Staff's tasks that wait on you (chieftasks.js), and a meeting part of which wasn't
//   transcribed, or whose notes couldn't be written, once it's not being tried again by itself.
// - Ready to look at: finished work (with its pull request), a meeting's notes and the action items
//   not handed on yet, a whiteboard an agent drew or changed since you last looked at it, a task the
//   Chief of Staff finished with what came of it.
// - Coming up: the Chief of Staff's tasks, with the day each names if it names one (due), and your
//   reminders with a time ("Remind me to…", remindme.js), one that came due under today until
//   it's ticked off. The calendar's part (the next meetings, the brief, the files in an invite)
//   comes from the calendar the page already has; Home puts a task with a day and a reminder among
//   them, and the rest of the tasks on their own list.
//
// One row per thing (tidy): the same task twice on the list (a meeting's action items handed on
// again) or on two of your computers is one row, and so is a cloud agent seen from both.
//
// What needs you says when it or you were last active on it (active), as the needs-you inbox's do
// (needsyou.js): for a task that waits on you, the latest of when it last changed (chieftasks.js) and
// when you last replied to it here (engaged.js). Home puts what needs you now first and folds what
// has been quiet for days (shared/focus.js says how).
//
// Kept in the cache folder (home.json): when you last opened or saved each whiteboard, what you
// pinned to the top of Home (by its id there: its device's and its own), so it stays there on every
// page and phone this computer serves, and how you arranged Home's tiles (Edit Home), one for this
// computer's window and one for each phone (shared/homelayout.js); and whether this computer had been
// used when Home became tiles (start), which picks the Home it starts with: a used computer's, or a
// new one's, which from 3.29 is the simple Home, three tiles for what setup was told it's for (a new
// one set up before setup asked keeps the six tiles it had); and how each Home from before that
// answered its one offer to be made simpler (offers: made, undone, no, or kept once made and OK'd).
import fs from 'node:fs'
import path from 'node:path'
import { cacheFile, writeFileAtomic } from './paths.js'
import { latest } from '../shared/focus.js'
import { whole, simpler, FOR } from '../shared/homelayout.js'

const FILE = cacheFile('home.json')
const DAY = 86400e3
// Cut at a whole word, so a title never ends in half of one.
const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); if (t.length <= n) return t; const c = t.slice(0, n); return `${(c.slice(0, c.lastIndexOf(' ')) || c).replace(/[\s,;:.-]+$/, '')}…` }
// A day alone (a task's added or done) is the start of that day here, not in Greenwich.
const iso = (v) => { const t = typeof v === 'number' ? v : /^\d{4}-\d\d-\d\d$/.test(v || '') ? +new Date(`${v}T00:00:00`) : Date.parse(v || ''); return Number.isFinite(t) && t > 0 ? new Date(t).toISOString() : null }
const within = (v, ms) => { const t = Date.parse(v || ''); return Number.isFinite(t) && Date.now() - t < ms }

// A needs-you item as Home has it: questions, permissions and failed runs need you; finished work
// is ready to look at. Also what a device that sends no Home of its own (an older Bridge AI, or one
// whose list hasn't come yet) is shown with. nid: its own id in the needs-you inbox (Clear takes it).
export const fromNeeds = (i) => ({ ...i, id: `agent:${i.id}`, nid: i.id, kind: 'agent', group: i.type === 'review' ? 'ready' : 'needs', at: i.since || null })

// The day a task names, as YYYY-MM-DD, or null: "by Friday", "tomorrow", "on 12 Nov", "2026-11-12",
// counted from the day it was added. The Chief of Staff's tasks have no due date of their own, and
// a meeting's action items often say when. Only English words; a task in any other words has none.
const WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const MONTH = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'
const monthOf = (m) => ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m.slice(0, 3))
const dayOf = (d) => d.toLocaleDateString('en-CA')
export function dueOf(title, added) {
  const s = String(title || '').toLowerCase()
  const a = /^(\d{4})-(\d\d)-(\d\d)$/.exec(added || '')
  const base = a ? new Date(+a[1], +a[2] - 1, +a[3], 12) : new Date(new Date().setHours(12, 0, 0, 0))
  const plus = (n) => { const d = new Date(base); d.setDate(d.getDate() + n); return dayOf(d) }
  let m = /\b(20\d\d)-(\d\d)-(\d\d)\b/.exec(s)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (${MONTH})\\b`).exec(s)
  const md = m ? [monthOf(m[2]), +m[1]] : (m = new RegExp(`\\b(${MONTH}) (\\d{1,2})(?:st|nd|rd|th)?\\b`).exec(s)) ? [monthOf(m[1]), +m[2]] : null
  if (md && md[1] >= 1 && md[1] <= 31) {
    const d = new Date(base.getFullYear(), md[0], md[1], 12)
    // Two months or more before it was added: next year's.
    if (base - d > 60 * DAY) d.setFullYear(d.getFullYear() + 1)
    return dayOf(d)
  }
  if (/\b(today|tonight|eod|end of (the )?day)\b/.test(s)) return plus(0)
  if (/\btomorrow\b/.test(s)) return plus(1)
  if (/\b(eow|end of (the )?week)\b/.test(s)) return plus((5 - base.getDay() + 7) % 7)
  m = /\b(by|on|before|due|until|till|this|next) (sun|mon|tue|wed|thu|fri|sat)(day|s|sday|nesday|rsday|urday)?\b/.exec(s)
  if (m) { const n = (WEEK.indexOf(m[2]) - base.getDay() + 7) % 7; return plus(n === 0 && m[1] === 'next' ? 7 : n) }
  return null
}

// A meeting with something wrong (trouble), as one that needs you, since it went wrong.
export const needing = (i) => (i.kind === 'meeting' && i.trouble ? { ...i, group: 'needs', since: i.trouble.at || i.at, active: i.trouble.at || i.at } : i)

// One row per thing. Kept of the same ones: what needs you over what's coming up over the rest (a
// task Chief of Staff is on over one it isn't), this computer's over another's, one that's online,
// then the newest. A task is the same task by its words (a meeting's action items handed on twice,
// or on two computers); a cloud agent is the same wherever it's seen from; anything else is itself
// on its own device. Fills in the day a task names when a device too old to say sent it without.
const RANK = { needs: 0, coming: 1, ready: 2 }
const STATUS = { waiting: 0, doing: 1, open: 2, done: 3 }
const words = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const keyOf = (i) => (i.kind === 'task' && i.task ? `task|${words(i.task.title)}`
  : i.kind === 'agent' && i.agent?.cloud ? `cloud|${i.agent.cloud}|${i.paneId}`
    : `${i.kind}|${i.machine || ''}|${i.id}`)
const better = (x, y) => (RANK[x.group] ?? 3) - (RANK[y.group] ?? 3) || (STATUS[x.task?.status] ?? 4) - (STATUS[y.task?.status] ?? 4)
  || !!x.machine - !!y.machine || (y.online !== false) - (x.online !== false)
  || (Date.parse(y.at || 0) || 0) - (Date.parse(x.at || 0) || 0) || (Number(y.task?.id) || 0) - (Number(x.task?.id) || 0)
export function tidy(items) {
  const kept = new Map()
  for (const i of items) {
    const it = i.kind === 'meeting' ? needing(i) : i.kind === 'task' && i.task && i.task.due === undefined ? { ...i, task: { ...i.task, due: i.task.status === 'done' ? null : dueOf(i.task.title, i.task.added) } } : i
    const k = keyOf(it)
    const was = kept.get(k)
    if (!was || better(it, was) < 0) kept.set(k, it)
  }
  // In the order each first came (a Map keeps where a key went in).
  return [...kept.values()]
}

// waiting: needsyou.make's; tasks: chieftasks.makeTasks's; meetings: meetings.js; unsent(id): a
// meeting's action items not handed on (meetwork.js); boards: boards.js; chief(): the Chief of
// Staff's main pane, or null when it isn't running (a reply to a task goes there); engaged:
// engaged.js's, for when you last replied to a task here; reminders: remindme.js's.
// used(): whether this computer has been used (meetings, tasks), asked once, when nothing says yet.
// use(): what setup was told Bridge AI is for here (cfg.use: agents, meetings, both, everything), or
// null when it was set up before setup asked. offer(): whether Make Home simpler is offered at all.
export function make({ waiting, tasks, meetings, unsent, boards, chief, engaged = null, reminders = null, used = () => false, use = () => null, offer = () => true }) {
  let kept = { boards: {}, pins: {}, layouts: {}, offers: {}, start: null }
  let had = false
  try {
    const d = JSON.parse(fs.readFileSync(FILE, 'utf8'))
    had = true
    if (d?.boards && typeof d.boards === 'object') kept.boards = d.boards
    if (d?.pins && typeof d.pins === 'object') kept.pins = d.pins
    if (d?.layouts && typeof d.layouts === 'object') kept.layouts = d.layouts
    if (d?.offers && typeof d.offers === 'object') kept.offers = d.offers
    if (d?.start === 'used' || d?.start === 'new') kept.start = d.start
  } catch { /* none yet */ }
  let timer = null
  const save = () => { clearTimeout(timer); timer = setTimeout(() => { try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); writeFileAtomic(FILE, JSON.stringify(kept)) } catch { /* next change */ } }, 500); timer.unref?.() }
  // You opened, saved, made or renamed it here: what's in it now is yours, not news.
  function looked(kind, id) {
    if (kind !== 'board' || !id) return
    kept.boards[String(id)] = Date.now()
    save()
    forget()
  }

  function taskItems(chiefPane) {
    let list = []
    try { list = tasks.list().items || [] } catch { return [] }
    const out = []
    for (const x of list) {
      const task = { id: x.id, title: x.title, status: x.status, needs: x.needs || null, outcome: x.outcome || null, link: x.link || null, from: x.from || null, added: x.added || null, done: x.done || null, due: x.status === 'done' ? null : dueOf(x.title, x.added) }
      if (x.status === 'done') {
        if (x.done && within(x.done, 2 * DAY)) out.push({ id: `task:${x.id}`, kind: 'task', group: x.outcome || x.link ? 'ready' : null, task, chief: chiefPane, at: iso(x.done) })
        continue
      }
      // Since it last changed (a task written before that was kept: the day it was added).
      const since = iso(x.changed) || iso(x.added)
      const seen = { changed: iso(x.changed), replied: engaged?.taskOf(x.id) || null }
      out.push({ id: `task:${x.id}`, kind: 'task', group: x.status === 'waiting' ? 'needs' : 'coming', task: { ...task, changed: x.changed || null }, chief: chiefPane, at: since, since, seen, active: latest(since, seen.replied) })
    }
    const one = tidy(out)
    return [...one.filter((i) => i.group !== null).slice(0, 24), ...one.filter((i) => i.group === null).slice(0, 8)]
  }

  // The last week's meetings: notes ready (a day) or action items not handed on are worth a look.
  // One whose transcript or notes went wrong, with something for you to do about it, needs you
  // (trouble: meetings.js troubleOf); not while it's still being tried by itself.
  function meetingItems() {
    let list = []
    try { list = meetings.list() } catch { return [] }
    const wrong = new Map()
    let noModel = false
    for (const m of list) {
      const x = !m.parts && !m.archived ? meetings.troubleOf?.(m) || null : null
      if (!x || !(within(m.startedAt, 7 * DAY) || within(x.at, 7 * DAY))) continue
      // (With no model at all, every meeting's: said once, on the newest.)
      if (x.what === 'model') { if (noModel) continue; noModel = true }
      wrong.set(m.id, { what: x.what, why: x.why ? clip(x.why, 300) : null, again: !!x.again, at: iso(x.at) })
    }
    const recent = new Set(list.filter((m) => !m.archived && !m.parts && within(m.startedAt, 7 * DAY)).slice(0, 12).map((m) => m.id))
    return list.filter((m) => recent.has(m.id) || wrong.has(m.id)).slice(0, 24).map((m) => {
      const rec = m.status === 'recording' || m.status === 'paused'
      let left = []
      if (m.hasSummary && !rec) { try { left = unsent(m.id) || [] } catch { left = [] } }
      const fresh = m.hasSummary && within(m.summarizedAt || m.endedAt, DAY)
      return {
        id: `meeting:${m.id}`, kind: 'meeting', group: !rec && m.hasSummary && (left.length > 0 || fresh) ? 'ready' : null,
        meeting: { id: m.id, title: clip(m.title, 120) || 'Meeting', startedAt: m.startedAt || null, status: m.status || null, summarizing: !!m.summarizing, hasSummary: !!m.hasSummary, chief: m.chief || null },
        // (The group stays as it was: another of your computers on an older Bridge AI shows it so.
        // needing() makes it one that needs you.)
        unsent: left.length, at: iso(m.summarizedAt || m.endedAt || m.startedAt), ...(wrong.has(m.id) ? { trouble: wrong.get(m.id) } : {}),
      }
    })
  }

  // The last week's whiteboards: one changed since you last looked at it (an agent drew it or handed
  // it a new version) in the last three days is ready to look at. A second's leeway: a file's time
  // has finer digits than the clock's, and a save you made is noted as it's answered.
  async function boardItems() {
    let list = []
    try { list = (await boards.list()).boards || [] } catch { return [] }
    return list.filter((b) => Date.now() - b.mtime < 7 * DAY).slice(0, 12).map((b) => {
      const seen = kept.boards[b.id] || 0
      return { id: `board:${b.id}`, kind: 'board', group: b.mtime > seen + 1000 && Date.now() - b.mtime < 3 * DAY ? 'ready' : null, board: { id: b.id, title: b.title, mtime: b.mtime, changed: b.mtime > seen + 1000 }, at: iso(b.mtime) }
    })
  }

  // Your reminders with a time, not ticked off yet: coming up, on their day (one that came due, today).
  function reminderItems() {
    let list = []
    try { list = reminders?.all() || [] } catch { return [] }
    return list.filter((r) => r.at && !r.done).slice(0, 24).map((r) => ({ id: `reminder:${r.id}`, kind: 'reminder', group: 'coming', reminder: { id: r.id, text: clip(r.text, 200), at: r.at, fired: r.fired || null }, at: iso(r.at) }))
  }

  async function build() {
    const needs = await waiting.items().catch(() => [])
    const pane = await Promise.resolve().then(chief).catch(() => null)
    return [...needs.map(fromNeeds), ...taskItems(pane), ...reminderItems(), ...meetingItems(), ...await boardItems()]
  }
  // Asked for by Home and your other devices at once: one look serves them for a moment.
  // (A look begun before something in it changed, forget, isn't the one kept.)
  let last = { at: 0, items: null, p: null }
  let turn = 0
  function items() {
    if (last.p) return last.p
    if (last.items && Date.now() - last.at < 3000) return Promise.resolve(last.items)
    const mine = turn
    last.p = build().then((x) => { if (mine === turn) last = { at: Date.now(), items: x, p: null }; return x }, (e) => { if (mine === turn) last.p = null; throw e })
    return last.p
  }
  function forget() { turn++; last = { at: 0, items: null, p: null } }

  // Pinned: what you put at the top of Home, newest first. One that's gone (answered, cleared, a
  // meeting a week old) shows no more; the list keeps the newest 200.
  const pins = () => Object.entries(kept.pins).sort((x, y) => y[1] - x[1]).map(([id, at]) => ({ id, at }))
  function pin(id, on) {
    const k = typeof id === 'string' ? id.trim().slice(0, 300) : ''
    if (!k) throw new Error('Say which one to pin')
    if (on) kept.pins[k] = Date.now()
    else delete kept.pins[k]
    kept.pins = Object.fromEntries(pins().slice(0, 200).map((p) => [p.id, p.at]))
    save()
    return { pins: pins() }
  }

  // How Home's tiles are arranged, for this computer's window and for phones: each whole (the default
  // when it was never arranged, or was put back; one from before tiles carried over). Each phone keeps
  // its own (device: the phone asking, by its id), starting from the one phones shared before. A
  // computer that had been used when Home became tiles starts with the used Home (decided once, and
  // kept); a new one with the simple Home for what setup was told it's for, or, set up before setup
  // asked (3.26 to 3.28), a new install's six tiles. has: the tiles that have something now, each
  // adding itself once (and kept so) but never on a simple Home; widgets: the ones you made, by their
  // Home id.
  function startOf() {
    if (!kept.start) {
      let u = had || Object.keys(kept.layouts).length > 0
      if (!u) { try { u = !!used() } catch { u = false } }
      kept.start = u ? 'used' : 'new'
      save()
    }
    return kept.start
  }
  const useOf = () => { try { return use() || null } catch { return null } }
  const how = () => { const st = startOf(); const u = useOf(); return { fresh: st === 'new', simple: st === 'new' && u ? u : null } }
  const offering = () => { try { return !!offer() } catch { return false } }
  const keyOf = (which, device) => (which === 'phone' && device ? `phone:${String(device).slice(0, 80)}` : which)
  const keptOf = (which, device) => kept.layouts[keyOf(which, device)] || (which === 'phone' ? kept.layouts.phone : null) || null
  const view = (a) => ({ tiles: a.tiles, size: a.size, hidden: a.hidden, sidebar: a.sidebar, ...(a.still ? { still: true } : {}) })
  // Its one offer to be made simpler, on a Home from before 3.29 with more than three tiles, until
  // it's answered (offer); and once made simpler, Undo, until it's put back or said OK to (made).
  const offerOf = (k, a) => {
    const o = kept.offers[k]
    if (o === 'made') return kept.layouts[k]?.before ? 'made' : null
    return !o && offering() && !how().simple && a.tiles.length > 3 ? 'offer' : null
  }
  function layouts({ device = null, has = [], widgets = {} } = {}) {
    const opts = how()
    const out = {}
    for (const which of FOR) {
      const k = keyOf(which, device)
      const was = keptOf(which, device)
      const a = whole(was, { ...opts, has, widgets })
      // One that added itself, or one carried over from before tiles: kept so.
      if (a.added.length || (was && !Array.isArray(was.tiles))) { kept.layouts[k] = { ...view(a), ...(was?.sidebarChosen ? { sidebarChosen: true } : {}), ...(was?.before ? { before: was.before } : {}), at: Date.now() }; save() }
      const simplerNow = offerOf(k, a)
      out[which] = { ...view(a), ...(simplerNow ? { simpler: simplerNow } : {}) }
    }
    return out
  }
  // Arranged on a computer or a phone: the tiles in order, their sizes, the ones hidden and the
  // places pinned to the sidebar, each kept whole. reset: back to the Home it started with.
  // simpler: its offer answered: make (the simple Home, what it had kept to put back), undo (that put
  // back), no (left as it is), ok (made simpler, and that's that: Undo goes).
  function layout(which, { tiles, size, hidden, sidebar, reset, simpler: answer } = {}, { device = null, widgets = {} } = {}) {
    if (!FOR.includes(which)) throw new Error('Say which Home to arrange: computer or phone')
    const k = keyOf(which, device)
    const opts = how()
    const prev = keptOf(which, device)
    const was = whole(prev, { ...opts, widgets })
    if (answer !== undefined) {
      if (!['make', 'undo', 'no', 'ok'].includes(answer)) throw new Error('Say make, undo, no or ok')
      if (answer === 'make') {
        kept.layouts[k] = { ...simpler(was, useOf() || 'both'), ...(prev?.sidebarChosen ? { sidebarChosen: true } : {}), before: { ...view(was), ...(prev?.sidebarChosen ? { sidebarChosen: true } : {}) }, at: Date.now() }
        kept.offers[k] = 'made'
      } else if (answer === 'undo') {
        const before = kept.layouts[k]?.before
        if (!before || kept.offers[k] !== 'made') throw new Error('There\'s no Home from before it was made simpler to put back')
        kept.layouts[k] = { ...before, at: Date.now() }
        kept.offers[k] = 'undone'
      } else if (answer === 'no') {
        kept.offers[k] = 'no'
      } else {
        if (kept.layouts[k]?.before) { const { before, ...rest } = kept.layouts[k]; kept.layouts[k] = rest }
        kept.offers[k] = 'kept'
      }
      save()
      return { layouts: layouts({ device, widgets }) }
    }
    const chosen = (!reset && Array.isArray(sidebar)) || prev?.sidebarChosen === true
    const a = reset ? whole(null, { ...opts, widgets }) : whole({ tiles: Array.isArray(tiles) ? tiles : was.tiles, size: size && typeof size === 'object' ? size : was.size, hidden: Array.isArray(hidden) ? hidden : was.hidden, sidebar: Array.isArray(sidebar) ? sidebar : was.sidebar, sidebarChosen: chosen, still: was.still }, { ...opts, widgets })
    kept.layouts[k] = { ...view(a), ...(reset ? { sidebar: was.sidebar } : {}), ...(chosen ? { sidebarChosen: true } : {}), ...(!reset && prev?.before ? { before: prev.before } : {}), at: Date.now() }
    save()
    return { layouts: layouts({ device, widgets }) }
  }
  // Where a widget is on each Home that has it, to put it back there (backTile): one deleted (dropTile)
  // goes off all of them.
  function tileAt(id) {
    return Object.entries(kept.layouts).map(([k, l]) => ({ k, n: (l?.tiles || []).indexOf?.(id) ?? -1, hidden: !!l?.hidden?.includes?.(id) })).filter((x) => x.n >= 0 || x.hidden)
  }
  function backTile(id, at = []) {
    for (const { k, n, hidden } of at) {
      const l = kept.layouts[k]
      if (!Array.isArray(l?.tiles) || l.tiles.includes(id) || l.hidden?.includes(id)) continue
      const tiles = [...l.tiles]
      if (n >= 0) tiles.splice(Math.min(n, tiles.length), 0, id)
      kept.layouts[k] = { ...l, tiles, ...(hidden ? { hidden: [...(l.hidden || []), id] } : {}) }
    }
    save()
  }
  function dropTile(id) {
    for (const [k, l] of Object.entries(kept.layouts)) {
      if (!Array.isArray(l?.tiles)) continue
      kept.layouts[k] = { ...l, tiles: l.tiles.filter((x) => x !== id), hidden: (l.hidden || []).filter((x) => x !== id) }
    }
    save()
  }
  return { items, looked, forget, pins, pin, layouts, layout, dropTile, tileAt, backTile }
}
