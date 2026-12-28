// Insights › You, underneath (server/mytime.js, mynumbers.js, myweeks.js, mycoach.js, insightsyou.js):
// your own time kept on this computer, what's counted from it and from known logs, each week kept for
// good, the suggestions and your focus, and who may read or write any of it. No browser.
//   The record: a minute counted once whichever window or device says it, by five minutes, with where
//   from, the part, the project's folder and space; what you did as counts; nothing else in the file
//   (0600); the last 45 days with something in them; a clock that jumps ahead or back, another time
//   zone, the hours that change in spring and autumn; off, on and deleted. A file that can't be read
//   just now is left as it is and tried again; a damaged one is put aside and never turns it back on.
//   The numbers: a week made up by hand, each figure exact: your time by day, part, project, space and
//   device; agents' time, waiting, how many at once; what ran while you were away, by the record, by
//   your messages before it, and for a conversation run outside Bridge AI; the longest stretch;
//   meetings, notes, dictation, Computer Use; the estimate and its lines, never below zero. Agents'
//   days are this time zone's, whichever their logs were first read in.
//   The weeks: kept once, late, however often asked, not while off nor one that ended then, and not
//   again after Delete; one with parts missing; what's read for them, and how often.
//   The suggestions: each rule, what works here, Work On This better and worse and begun in part of a
//   week, Not Now, Remember This.
//   The API: this computer's page, a phone and another computer's page, each counted as where it's
//   from; never a program with the key, one saying it's a phone, a web page or an agent; wrong and huge
//   bodies; another computer's agents, one that's off and one that's older, each saying so. Turned on,
//   deleted, worked on and remembered only by a person at the computer's own window or a phone it keeps
//   (while an agent has the screen: screen-use.mjs), turned off from any page there or a phone; on a
//   server with no app (no window secret), all of it from the page, and how it's known there's none. The
//   write-up made with your weeks: for the page
//   alone, and gone with the record. The line remembered is the line shown.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { startKit, startRelay, checks, until, sleep, rawFetch, windowHeader, OUT, ROOT, TEST } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'
import { askers } from '../lib/askers.mjs'

const { ok, skip, done } = checks('my-time')
// (A file made unreadable by its permissions: not on Windows, nor for root, who reads it anyway.)
const LOCKS = process.platform !== 'win32' && process.getuid?.() !== 0
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: ${String(e.stack || e.message).split('\n').slice(0, 4).join(' | ')}`) } }
const H = 3600000
const MIN = 60000
const S5 = 5 * MIN
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const day = (t) => new Date(t).toLocaleDateString('en-CA')
const lines = (f, all) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `${all.map((l) => JSON.stringify(l)).join('\n')}\n`) }

// ---------- Its modules, in a data folder of their own ----------
const dir = path.join(OUT, `my-time-${process.pid}`)
const home = path.join(dir, 'home')
const data = path.join(dir, 'data')
fs.rmSync(dir, { recursive: true, force: true })
fs.mkdirSync(home, { recursive: true })
fs.mkdirSync(data, { recursive: true })
const was = { HOME: process.env.HOME, BRIDGE_HOME: process.env.BRIDGE_HOME, USERPROFILE: process.env.USERPROFILE }
Object.assign(process.env, { HOME: home, USERPROFILE: home, BRIDGE_HOME: data })

// Last week, Tuesday from 10:00: an hour of Claude Code in acme-billing (an answer each four minutes),
// after a message at 10:00.
const mon0 = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d })()
const plus = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
const lastMon = plus(mon0, -7)
const tue10 = (() => { const d = plus(lastMon, 1); d.setHours(10, 0, 0, 0); return d.getTime() })()
const claudeLog = (id, cwd, from, minutes) => {
  const at = (m) => new Date(from + m * MIN).toISOString()
  const out = [{ type: 'user', timestamp: at(0), cwd, sessionId: id, message: { role: 'user', content: 'Fix the invoice totals' } }]
  for (let m = 4; m <= minutes; m += 4) out.push({ type: 'assistant', timestamp: at(m), cwd, sessionId: id, message: { id: `${id}-${m}`, role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text: 'On it.' }] } })
  return out
}
const acme = path.join(home, 'work', 'acme-billing')
lines(path.join(home, '.claude', 'projects', '-work-acme-billing', 'aaaaaaaa-0000-4000-8000-000000000001.jsonl'), claudeLog('aaaaaaaa-0000-4000-8000-000000000001', acme, tue10, 60))

const load = (f) => import(pathToFileURL(path.join(ROOT, 'server', f)).href)
const mytime = await load('mytime.js')
const numbers = await load('mynumbers.js')
const insights = await load('insights.js')
const myweeks = await load('myweeks.js')
const coach = await load('mycoach.js')
const FILE = path.join(data, 'insights', 'mytime.json')
const WEEKS = path.join(data, 'insights', 'weeks.json')
const onDisk = (f = FILE) => JSON.parse(fs.readFileSync(f, 'utf8'))

await part('the record', async () => {
  const t = Math.floor(Date.now() / S5) * S5 - S5 * 4
  mytime._reset()
  ok(mytime.status().on === true, 'it\'s on to start with')
  ok(mytime.here({ from: 'computer', area: 'agents', place: '/w/acme', space: 'w1' }, t).counted === true, 'a minute counts')
  ok(mytime.here({ from: 'phone', area: 'home' }, t + 20000).counted === false, 'and once, whichever device says it next')
  mytime.here({ from: 'computer', area: 'agents', place: '/w/acme', space: 'w1' }, t + MIN)
  mytime.here({ from: 'phone', area: 'chief', space: 'w1' }, t + 2 * MIN)
  mytime.here({ from: 'other', area: 'dictations', place: '/w/never' }, t + S5)
  mytime.here({ from: 'computer', area: 'constructor' }, t + S5 + MIN)
  ok(mytime.here({ from: 'elsewhere', area: 'home' }, t + 9 * MIN).counted === false, 'from nowhere it knows, nothing counts')
  const r = mytime.read()
  ok(eq(r.slots.get(t / S5), [{ from: 'computer', part: 'agents', place: '/w/acme', space: 'w1', min: 2 }, { from: 'phone', part: 'chief', place: null, space: 'w1', min: 1 }]), 'five minutes keep what you were on, from where, and for how long')
  ok(eq(r.slots.get(t / S5 + 1), [{ from: 'other', part: 'meetings', place: null, space: null, min: 1 }, { from: 'computer', part: 'other', place: null, space: null, min: 1 }]), 'a folder only for an agent; an unknown part is Other')
  mytime.did('phone', 'answers', t); mytime.did('phone', 'answers', t); mytime.did('computer', 'messages', t); mytime.did('computer', '__proto__', t); mytime.did('nobody', 'messages', t)
  ok(eq(mytime.read().did[day(t)], { phone: { answers: 2 }, computer: { messages: 1 } }), 'what you did is counts, by where from')
  mytime.flush()
  ok(process.platform === 'win32' || (fs.statSync(FILE).mode & 0o777) === 0o600, 'the file is readable by you only')
  ok(eq(Object.keys(onDisk()).sort(), ['did', 'off', 'on', 'places', 'runs', 'since', 'slots', 'spaces', 'v']) && eq(onDisk().places, ['/w/acme']), 'and has nothing else in it')
  mytime._reset()
  ok(mytime.read().slots.size === 2, 'read again after a restart')

  // 60 days of use: the last 45 stay.
  mytime.clear(t - 70 * 24 * H)
  for (let d = 60; d >= 1; d--) mytime.here({ from: 'computer', area: 'home' }, t - d * 24 * H)
  mytime.flush()
  ok(new Set([...mytime.read().slots.keys()].map((b) => day(b * S5))).size === 45, 'the last 45 days you used it are kept')
  const before = mytime.read().slots.size
  // The clock a year ahead for a while, then right again.
  const RealNow = Date.now
  const real = RealNow()
  Date.now = () => real + 400 * 24 * H
  mytime.here({ from: 'computer', area: 'home' })
  mytime.flush()
  Date.now = RealNow
  ok(mytime.read().slots.size >= before, 'a clock that jumps ahead takes nothing away')
  mytime.here({ from: 'computer', area: 'home' }, t); mytime.flush()
  ok(![...mytime.read().slots.keys()].some((b) => b * S5 > real + 2 * H), 'and what it wrote there goes once it\'s right')
  const n = mytime.read().slots.size
  Date.now = () => 1000 * MIN // 1970, as a computer with a flat battery starts
  mytime.here({ from: 'computer', area: 'home' }); mytime.flush()
  Date.now = RealNow
  ok(mytime.read().slots.size >= n, 'nor does one that jumps back')

  // Off, on, deleted.
  mytime.clear(t - 2 * H)
  mytime.here({ from: 'computer', area: 'home' }, t - H)
  mytime.setOn(false, t)
  ok(mytime.here({ from: 'computer', area: 'home' }, t + MIN).on === false && mytime.read().slots.size === 1, 'off, nothing more is kept, and what was stays')
  mytime.did('computer', 'messages', t + MIN)
  ok(!Object.keys(mytime.read().did).length, 'nor what you do')
  mytime._reset()
  ok(mytime.status().on === false, 'off is still off after a restart')
  mytime.setOn(true, t + H)
  const c = mytime.read()
  ok(c.covers(t - 3 * H) === false && c.covers(t - H) && !c.covers(t + H / 2) && c.covers(t + 2 * H), 'when it was being kept is known: not before it began, nor while off')
  // Damaged: put aside, and never on again by itself.
  const cut = '{"v":1,"on":false,"slots":{"5'
  fs.writeFileSync(FILE, cut)
  mytime._reset()
  ok(mytime.read().slots.size === 0 && fs.readFileSync(`${FILE}.unreadable`, 'utf8') === cut, 'a file cut short is put aside, and it begins again')
  ok(mytime.status().on === false && mytime.status().why === 'damaged' && mytime.here({ from: 'computer', area: 'home' }).counted === false && onDisk().on === false, 'off, as it may have been, and it says why')
  mytime._reset()
  ok(mytime.status().on === false && mytime.status().why === 'damaged', 'still after a restart')
  fs.rmSync(FILE)
  mytime._reset()
  ok(mytime.status().on === false && mytime.status().why === 'damaged', 'and when Bridge AI stopped before the new file was written')
  const back = mytime.setOn(true)
  ok(back.on === true && back.why === null && mytime.read().covers(Date.now() - H) === false && mytime.here({ from: 'computer', area: 'home' }).counted === true, 'on once you turn it on, from then')
  mytime.setOn(false)
  mytime.clear()
  ok(mytime.status().on === false && !fs.existsSync(`${FILE}.unreadable`) && !Object.keys(onDisk().slots).length && !onDisk().places.length, 'deleted, it\'s gone from the disk, the copy put aside too, and off is still off')
  fs.writeFileSync(FILE, JSON.stringify({ v: 1, on: 'yes', slots: {} }))
  mytime._reset()
  ok(mytime.status().on === false && mytime.status().why === 'damaged', 'a file that doesn\'t say whether it\'s on is damaged too')
  mytime.setOn(true)
  mytime.clear()
  // There, and not to be read just now: left as it is, and tried again.
  if (!LOCKS) skip('a file that can\'t be read just now', 'its permissions stop nobody here')
  else {
    mytime.here({ from: 'computer', area: 'home' })
    mytime.flush()
    const text = fs.readFileSync(FILE, 'utf8')
    fs.chmodSync(FILE, 0)
    mytime._reset()
    const is = mytime.status()
    ok(is.on === false && is.why === 'unread' && is.code === 'EACCES' && is.since === null, `can't be read just now: it says so, and why (${JSON.stringify(is)})`)
    ok(eq(mytime.here({ from: 'computer', area: 'home' }), { on: null, counted: false }) && mytime.read().slots.size === 0 && await myweeks.keep() === 0, 'nothing is counted or kept meanwhile')
    let no = null
    try { mytime.setOn(false) } catch (e) { no = e }
    ok(no?.status === 503 && /can't be read just now \(EACCES\), so nothing was changed/.test(no.message), 'nor its switch changed, saying why')
    mytime.did('computer', 'messages'); mytime.flush()
    fs.chmodSync(FILE, 0o600)
    ok(fs.readFileSync(FILE, 'utf8') === text && !fs.existsSync(`${FILE}.unreadable`), 'the file is as it was')
    ok(mytime.status().on === true && mytime.status().why === null && mytime.read().slots.size === 1, 'and read once it can be, with no restart')
    // Damaged, and it can't be put aside: not written over either.
    fs.writeFileSync(FILE, cut)
    fs.chmodSync(path.dirname(FILE), 0o500)
    mytime._reset()
    ok(mytime.status().why === 'unread' && fs.readFileSync(FILE, 'utf8') === cut, 'a damaged one that can\'t be put aside is left too')
    fs.chmodSync(path.dirname(FILE), 0o700)
    mytime._reset(); mytime.setOn(true); mytime.clear()
  }
  // Computer Use's runs, counted here: how many and how long. (Last as each ends, so it's never before the
  // end itself: read from index.js, as nothing here makes the count fail.)
  const ends = /onAgentEnd: \(x\) => \{(.*)\}/.exec(fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8'))?.[1] || ''
  ok(ends.indexOf('screenUse.onRemoteEnd(x)') >= 0 && ends.indexOf('screenPilot.onRemoteEnd(x)') < ends.indexOf('mytime.ran(') && ends.indexOf('screenUse.onRemoteEnd(x)') < ends.indexOf('mytime.ran('), `an agent's use of the screen ends before it's counted (${ends.trim()})`)
  const t1 = Date.now()
  for (let i = 0; i < 230; i++) mytime.ran(t1, 2)
  mytime.ran(t1 - 90 * 24 * H, 60)
  mytime.flush(); mytime._reset()
  ok(eq(mytime.read().runs, { [day(t1)]: [230, 460] }), `Computer Use's runs: every one of 230, by day, and none from before the record (${JSON.stringify(mytime.read().runs)})`)
  mytime.setOn(false); mytime.ran(t1, 5); mytime.setOn(true)
  ok(mytime.read().runs[day(t1)][0] === 230, 'nor while it\'s off')
  fs.writeFileSync(FILE, JSON.stringify({ v: 1, on: true, runs: { today: [1, 1], '2026-01-02': [2, -4], '2026-01-03': 'x' }, since: 'x', off: 7, places: { a: 1 }, spaces: [3], slots: { x: 1, 100: [[9, 'agents', 0, 0, 1], [0, 'agents', 5, 5, 3], [0, 'no', 0, 0, 1], [0, 'home', 0, 0, 99]] }, did: { today: {}, '2026-01-01': { phone: { messages: -4, answers: 1e12 } } } }))
  mytime._reset()
  const odd = mytime.read()
  ok(eq(odd.runs, { '2026-01-02': [2, 0] }), 'its runs too')
  ok(eq([...odd.slots], [[100, [{ from: 'computer', part: 'agents', place: null, space: null, min: 2 }]]]) && eq(odd.did, { '2026-01-01': { phone: { answers: 1000000 } } }), 'a file changed by hand is taken only as far as it makes sense')
  mytime.clear()
})

// A record made by hand: [from the week's first moment (ms), minutes, from, part, place, space].
const mineOf = (mon, all, { since = 0, off = [], did = {}, runs = {} } = {}) => {
  const slots = new Map()
  for (const [at, min, from, p, place = null, space = null] of all) for (let left = min, b = (mon.getTime() + at) / S5; left > 0; left -= 5, b++) slots.set(b, [...(slots.get(b) || []), { from, part: p, place, space, min: Math.min(5, left) }])
  return { on: true, since, off, slots, did, runs, covers: (t) => t >= since && !off.some(([a, b]) => t >= a && (b === null || t < b)) }
}
// A conversation at work all of [from, minutes], by five minutes; wrote: at these.
const session = (mon, o) => {
  const slots = {}, days = {}
  for (const [at, minutes] of o.at) for (let m = 0; m < minutes; m += 5) { const t = mon.getTime() + at + m * MIN; slots[t / S5] = (slots[t / S5] || 0) + S5; days[day(t)] = (days[day(t)] || 0) + S5 }
  const wrote = Object.fromEntries((o.wrote || []).map((at) => [Math.floor((mon.getTime() + at) / S5), 1]))
  const end = Math.max(...o.at.map(([at, m]) => mon.getTime() + at + m * MIN))
  return { kind: 'claude', cwd: '/w/acme', seen: true, space: null, waits: {}, asked: {}, you: 1, ...o, slots, days, wrote, end }
}
const T = (d, h, m = 0) => d * 24 * H + h * H + m * MIN

await part('the numbers', async () => {
  const mon = lastMon
  const end = plus(mon, 7).getTime() + H
  const mine = mineOf(mon, [
    [T(0, 9), 60, 'computer', 'agents', '/w/acme', 'w1'], [T(0, 10), 30, 'computer', 'meetings'], [T(1, 20), 15, 'phone', 'chief', null, 'w1'], [T(2, 9), 45, 'other', 'studio'], [T(3, 9, 10), 5, 'computer', 'home'],
  ], { did: { [day(mon)]: { computer: { messages: 4, started: 2 }, phone: { answers: 3 } }, [day(plus(mon, 9))]: { computer: { messages: 50 } } }, runs: { [day(plus(mon, 4))]: [1, 90], [day(plus(mon, 9))]: [7, 7] } })
  const sessions = [
    session(mon, { at: [[T(0, 9), 120], [T(3, 9), 60]], space: 'w1', waits: { [day(mon)]: 2 * H }, asked: { [day(mon)]: 6 }, wrote: [T(0, 9), T(3, 9)] }),
    session(mon, { kind: 'codex', cwd: '/w/launch', at: [[T(0, 10), 60]], wrote: [T(0, 10)] }),
    // (Another week's, and one that ran over into this one from Sunday night.)
    session(mon, { at: [[T(-3, 9), 60]] }),
    session(mon, { at: [[T(-1, 23), 120]], cwd: '/w/night' }),
  ]
  const w = numbers.week({
    sessions, mine, spans: [{ start: mon.getTime() + T(1, 9), seconds: 1800 }, { start: mon.getTime() + T(8, 9), seconds: 900 }], notes: [mon.getTime() + T(1, 9), mon.getTime() + T(-2, 9)],
    dictated: [{ at: mon.getTime() + T(2, 9), ms: 60000, words: 400 }, { at: mon.getTime() + T(9, 9), ms: 1, words: 9 }], screens: [{ at: mon.getTime() + T(4, 9), seconds: 90 }, { at: mon.getTime() - H, seconds: 5 }], open: 4,
  }, mon, end)
  ok(w.you.min === 155 && eq(w.you.daily, [90, 15, 45, 5, 0, 0, 0]) && w.you.kept === 'all', `your time: 155 minutes, by day (${JSON.stringify(w.you.daily)})`)
  ok(eq(w.you.parts, { agents: 60, meetings: 30, chief: 15, studio: 45, home: 5 }) && eq(w.you.from, { computer: 95, phone: 15, other: 45 }), 'by part of Bridge AI, and by where from')
  ok(eq(w.you.places, { '/w/acme': 60 }) && eq(w.you.spaces, { w1: 75 }), 'by project and space')
  ok(eq(w.did, { computer: { messages: 4, started: 2 }, phone: { answers: 3 } }), 'what you did that week, not another\'s')
  ok(w.agents.ms === 5 * H && eq(w.agents.daily.map((x) => x / H), [4, 0, 0, 1, 0, 0, 0]) && w.agents.sessions === 3, `agents: 5 hours, the hour after midnight in this week alone (${w.agents.ms / H})`)
  ok(eq(w.agents.tools, { claude: 4 * H, codex: H }) && eq(w.agents.places, { '/w/acme': 3 * H, '/w/launch': H, '/w/night': H }) && eq(w.agents.spaces, { w1: 3 * H }), 'by tool, project and space')
  ok(w.agents.waiting === 2 * H && w.agents.asks === 6 && eq(w.agents.waitPlaces, { '/w/acme': 2 * H }), 'and how long they waited for you')
  // You were there Monday 9:00 to 10:30 and Thursday 9:10 to 9:15: Codex from 10:30 and Claude Code
  // till 11:00 (an hour of theirs in half an hour), all but five minutes on Thursday, and Monday's first hour.
  ok(w.away.ms === H + 55 * MIN + H && w.away.by === 'record', `while you were away: 2 h 55 (${w.away.ms / MIN} min)`)
  ok(eq(w.away.longest, { ms: H, at: new Date(mon).toISOString() }), 'the longest stretch on their own: an hour, from midnight')
  ok(w.away.most === 2 && w.away.typical === 1 && w.away.busy === 4 * H && w.away.together === H, 'at once: two at most, one typically, side by side for an hour')
  ok(w.agents.with === 75 * MIN, 'your time with them: on agents and Chief of Staff')
  ok(eq(w.meetings, { n: 1, seconds: 1800 }) && w.notes === 1 && eq(w.dictated, { n: 1, words: 400, ms: 60000 }) && eq(w.screens, { n: 1, seconds: 90 }) && w.open === 4, 'meetings, notes, dictation and Computer Use of that week, its runs counted once')
  const since = numbers.week({ mine: mineOf(mon, [], { since: mon.getTime() + T(3, 0), runs: { [day(plus(mon, 4))]: [3, 30] } }), screens: [{ at: mon.getTime() + T(1, 9), seconds: 5 }, { at: mon.getTime() + T(4, 9), seconds: 10 }] }, mon, end)
  ok(eq(since.screens, { n: 4, seconds: 35 }), `before the record, its runs are Screen Activity's; from then on, the record's own (${JSON.stringify(since.screens)})`)

  const s = numbers.saved(w)
  ok(numbers.HOW.rate === 0.5 && s.agents.saved === 2.5 * H - 75 * MIN && s.dictation.saved === 9 * MIN && s.notes.saved === 10 * MIN && s.ms === 2.5 * H - 75 * MIN + 19 * MIN && s.enough, 'time saved: 5 h of agents at half an hour each less 1 h 15 with them, 400 words at 40 a minute less the minute it took, and 10 minutes of notes')
  ok(numbers.saved(w, { rate: 2, wpm: 80, note: 0 }).ms === 10 * H - 75 * MIN + 4 * MIN && numbers.saved(w, { rate: 0.5, wpm: 40, note: 10 }).agents.saved === 2.5 * H - 75 * MIN, 'as you set it')
  ok(numbers.saved({ ...w, agents: { ...w.agents, ms: H } }).agents.saved === 0 && numbers.saved({ ...w, dictated: { n: 1, words: 1, ms: H } }).dictation.saved === 0, 'never below zero')
  ok(eq(numbers.howOf({ rate: 99, wpm: 'x', note: -1 }), numbers.HOW) && eq(numbers.howOf(null), numbers.HOW), 'a setting that makes no sense is the one it starts with')

  // Before the record: by the messages, ten minutes each.
  const old = numbers.week({ sessions, mine: mineOf(mon, [], { since: end }) }, mon, end)
  ok(old.you.min === null && old.did === null && old.away.by === 'messages' && old.away.ms === 5 * H - 10 * MIN - 20 * MIN - 10 * MIN, `before the record, away is what isn't within ten minutes of a message (${old.away.ms / MIN} min)`)
  ok(old.agents.with === 30 * MIN && numbers.figure(old, 'you') === null && numbers.figure(old, 'answers') === null, 'your own hours aren\'t known then, rather than none')
  const half = numbers.week({ sessions, mine: mineOf(mon, [], { since: mon.getTime() + T(2, 0) }) }, mon, end)
  ok(half.you.kept === 'some' && half.you.since === new Date(mon.getTime() + T(2, 0)).toISOString() && numbers.figure(half, 'you') === null && half.away.by === 'both', 'a week it began in says since when, and isn\'t a figure to compare')
  // Outside Bridge AI: a message to it says you were there.
  const out = numbers.week({ sessions: [session(mon, { seen: false, at: [[T(0, 9), 60]], wrote: [T(0, 9)] })], mine: mineOf(mon, []) }, mon, end)
  ok(out.away.ms === 50 * MIN, 'a conversation run outside Bridge AI: the ten minutes around your message aren\'t away')
  ok(out.agents.with === 10 * MIN && numbers.saved(out).agents.saved === 20 * MIN, `and are your time with it (${out.agents.with / MIN} min)`)
  const both = [session(mon, { seen: false, at: [[T(0, 9), 60]], wrote: [T(0, 9), T(0, 9, 5)] }), session(mon, { seen: false, kind: 'codex', at: [[T(0, 9), 60]], wrote: [T(0, 9)] }), session(mon, { at: [[T(0, 9), 60]], wrote: [T(0, 9, 30)] })]
  ok(numbers.week({ sessions: both, mine: mineOf(mon, [[T(0, 9), 5, 'computer', 'agents']]) }, mon, end).agents.with === 15 * MIN, 'once for two of them at the same time, not again where the record has you, and not for one in Bridge AI, whose record says')
  ok(numbers.week({ sessions: both.slice(0, 1), mine: mineOf(mon, [[T(0, 9), 15, 'computer', 'studio']]) }, mon, end).agents.with === 0, 'nor while you were elsewhere in Bridge AI')
  // A kept week read back: whole again, whatever is missing or odd.
  ok(eq(numbers.asWeek(JSON.parse(JSON.stringify(w))), JSON.parse(JSON.stringify(w))), 'a kept week reads back as it was')
  const bits = ['you', 'did', 'agents.daily', 'agents.tools', 'agents.waitPlaces', 'agents.with', 'away.daily', 'away.longest', 'meetings', 'dictated', 'screens', 'notes', 'open', 'to']
  const broken = bits.flatMap((k) => [undefined, 'x', [null], { ms: 'x' }].map((v) => { const c = JSON.parse(JSON.stringify(w)); const [a, b] = k.split('.'); if (b) c[a][b] = v; else c[a] = v; return [k, v, c] }))
  const whole = (x) => x && Array.isArray(x.agents.daily) && x.agents.daily.length === 7 && x.away.daily.length === 7 && Number.isFinite(x.screens.n) && Number.isFinite(numbers.saved(x).ms) && Object.keys(numbers.FIGURES).every((f) => { const v = numbers.figure(x, f); return v === null || Number.isFinite(v) })
  const bad = broken.filter(([, , c]) => !whole(numbers.asWeek(c)))
  ok(!bad.length, `with any part missing or odd, the rest stands and every figure is a number or not known (${bad.map(([k, v]) => `${k}=${JSON.stringify(v)}`)})`)
  ok([null, [], {}, { from: day(mon) }, { ...w, from: 'x' }, { ...w, agents: { ms: 'x' } }].every((x) => numbers.asWeek(x) === null), 'and what isn\'t a week isn\'t one')
  const none = numbers.week({ mine: mineOf(mon, []) }, mon, end)
  ok(numbers.empty(none) && none.away.longest === null && none.away.most === 0 && numbers.saved(none).enough === false && numbers.saved(none).ms === 0, 'an empty week is all zeros, and too little for an estimate')
  ok(numbers.wordsIn('one two  three') === 3 && numbers.wordsIn('') === 0 && numbers.wordsIn('これは日本語です') > 1, 'words are counted, in a language without spaces too')
})

// Weeks the clocks change in, and another time zone between: in a process of their own (TZ).
await part('clock changes and time zones', async () => {
  const run = (tz, code) => { const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TZ: tz, BRIDGE_HOME: path.join(dir, 'tz') }, encoding: 'utf8' }); if (r.status) throw new Error(r.stderr.slice(0, 400)); return JSON.parse(r.stdout.trim().split('\n').at(-1)) }
  const at = (f) => JSON.stringify(pathToFileURL(path.join(ROOT, 'server', f)).href)
  const count = (y, m, d) => `
    const n = await import(${at('mynumbers.js')})
    const mon = new Date(${y}, ${m}, ${d}), end = new Date(${y}, ${m}, ${d + 7}).getTime()
    const slots = new Map(), work = {}, days = {}
    for (let t = mon.getTime(); t < end; t += 300000) { slots.set(t / 300000, [{ from: 'computer', part: 'agents', place: null, space: null, min: 5 }]); work[t / 300000] = 300000; const k = new Date(t).toLocaleDateString('en-CA'); days[k] = (days[k] || 0) + 300000 }
    const w = n.week({ mine: { on: true, since: 0, off: [], slots, did: {}, covers: () => true }, sessions: [{ kind: 'claude', cwd: '/w/a', seen: true, slots: work, days, wrote: {}, waits: {}, asked: {}, end }] }, mon, end)
    console.log(JSON.stringify([w.you.min / 60, w.you.daily.map((x) => x / 60), w.agents.ms / 3600000, w.away.ms, w.from, w.to]))
    process.exit(0)`
  ok(eq(run('America/New_York', count(2026, 2, 2)), [167, [24, 24, 24, 24, 24, 24, 23], 167, 0, '2026-03-02', '2026-03-08']), 'the week the clocks go forward has 167 hours, its Sunday 23')
  ok(eq(run('America/New_York', count(2026, 9, 26)), [169, [24, 24, 24, 24, 24, 24, 25], 169, 0, '2026-10-26', '2026-11-01']), 'the week they go back has 169, its Sunday 25')
  ok(eq(run('Asia/Kathmandu', count(2026, 5, 1))[1], Array(7).fill(24)), 'a zone a quarter of an hour off has whole days')
  // Kept in one zone, read in another: every minute still there, once.
  const T0 = Date.UTC(2026, 5, 3, 1, 0)
  run('Asia/Tokyo', `const m = await import(${at('mytime.js')}); m.clear(${T0 - H}); for (let i = 0; i < 30; i++) m.here({ from: 'computer', area: 'home' }, ${T0} + i * 60000); m.flush(); console.log('1'); process.exit(0)`)
  const la = run('America/Los_Angeles', `const m = await import(${at('mytime.js')}); const again = m.here({ from: 'computer', area: 'home' }, ${T0} + 60000).counted; const r = m.read(); let n = 0; for (const x of r.slots.values()) for (const e of x) n += e.min; console.log(JSON.stringify([n, again, new Date([...r.slots.keys()][0] * 300000).toLocaleDateString('en-CA')])); process.exit(0)`)
  // Agents' logs read in one zone, then in another: their days are that zone's, as their five minutes are.
  const tz = path.join(dir, 'tz-home')
  const from = Math.floor((Date.now() - 5 * 24 * H) / (24 * H)) * 24 * H + 3 * H // 03:00 UTC: noon in Tokyo, the evening before in Los Angeles
  lines(path.join(tz, '.claude', 'projects', '-w-zone', 'cccccccc-0000-4000-8000-000000000001.jsonl'), claudeLog('cccccccc-0000-4000-8000-000000000001', '/w/zone', from, 60))
  const scan = (zone) => { process.env.HOME = tz; try { return run(zone, `const i = await import(${at('insights.js')}); const s = (await i.scan()).sessions[0]; console.log(JSON.stringify([s.days, [...new Set(Object.keys(s.slots).map((b) => new Date(b * 300000).toLocaleDateString('en-CA')))]])); process.exit(0)`) } finally { process.env.HOME = home } }
  const [tokyo, west] = [scan('Asia/Tokyo'), scan('America/Los_Angeles')]
  ok(eq(Object.values(tokyo[0]), [H]) && eq(Object.keys(tokyo[0]), tokyo[1]) && eq(Object.values(west[0]), [H]) && eq(Object.keys(west[0]), west[1]) && west[1][0] < tokyo[1][0], `an agent's hour read in Tokyo, then in Los Angeles: on that day there (${JSON.stringify([tokyo, west])})`)
  ok(eq(la, [30, false, '2026-06-02']), `written in Tokyo and read in Los Angeles: the same 30 minutes, on that day there (${JSON.stringify(la)})`)
})

// 40 MB of logs, most of them small, read ahead of time, then asked for part way. (Its rests are counted, not timed: a slow
// computer changes nothing.)
await part('read ahead, gently', async () => {
  const big = path.join(dir, 'big-home')
  const words = 'x'.repeat(4000)
  for (let k = 0; k < 80; k++) {
    const id = `dddddddd-0000-4000-8000-0000000000${String(k).padStart(2, '0')}`
    const t0 = Date.now() - 3 * 24 * H
    lines(path.join(big, '.claude', 'projects', '-w-big', `${id}.jsonl`), Array.from({ length: 125 }, (_, i) => ({ type: i % 2 ? 'assistant' : 'user', sessionId: id, cwd: '/w/big', timestamp: new Date(t0 + i * 1000).toISOString(), message: { role: i % 2 ? 'assistant' : 'user', content: [{ type: 'text', text: words }] } })))
  }
  const code = `const wait = setTimeout; let rests = 0; globalThis.setTimeout = (f, ms, ...a) => { if (ms === 400) rests++; return wait(f, ms, ...a) }
const i = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'insights.js')).href)}); const c = process.cpuUsage(); const t = performance.now(); let ended = false
const ahead = i.scan({ quiet: true }).then(() => { ended = true })
await new Promise((go) => wait(go, 1100))
const u = process.cpuUsage(c); const share = Math.round((u.user + u.system) / 10 / (performance.now() - t)); const before = rests; const early = ended
const s = await i.scan(); await ahead
console.log(JSON.stringify({ share, before, early, after: rests - before, messages: s.value.totals.messages })); process.exit(0)`
  const p = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, HOME: big, USERPROFILE: big, BRIDGE_HOME: path.join(dir, 'big-data') }, encoding: 'utf8' })
  if (p.status) throw new Error(p.stderr.slice(0, 400))
  const r = JSON.parse(p.stdout.trim().split('\n').at(-1))
  ok(!r.early && r.before >= 2 && r.share < 40, `the logs read ahead of time, with a rest after each slice (${r.before} in about a second, ${r.share}% of a core)`, r)
  ok(r.after === 0 && r.messages === 5040, 'and at full speed as soon as someone asks, with everything in them', r)
  fs.rmSync(big, { recursive: true, force: true })
})

await part('weeks kept', async () => {
  let reads = 0
  let opens = 0
  const others = { notes: 0, dictated: 0, screens: 0 }
  myweeks.setup({ spans: async () => { reads++; return [{ start: tue10, seconds: 600 }] }, open: () => { opens++; return 2 }, notes: () => { others.notes++; return [] }, dictated: async () => { others.dictated++; return null }, screens: () => { others.screens++; return [] } })
  mytime.setOn(true)
  mytime.clear(lastMon.getTime() - H)
  mytime._reset()
  const now = Math.max(Date.now(), mon0.getTime() + 4 * H)
  // (The record as if it had been on: ten minutes of last Tuesday, with the agent.)
  for (let i = 0; i < 10; i++) mytime.here({ from: 'computer', area: 'agents', place: acme, space: 'w1' }, tue10 + i * MIN)
  ok(await myweeks.keep(mon0.getTime() + H) >= 0 && !onDisk(WEEKS).weeks[day(lastMon)], 'an hour into Monday, last week isn\'t kept yet')
  const n = await myweeks.keep(now)
  const kept = onDisk(WEEKS)
  const w = kept.weeks[day(lastMon)]
  ok(n >= 1 && w && w.agents.ms === H && w.you.min === 10 && w.away.ms === 52 * MIN && w.meetings.seconds === 600, `three hours in, it is: an hour of agents, ten minutes of you (${JSON.stringify([w?.agents.ms / MIN, w?.you.min, w?.away.ms / MIN])})`)
  ok(process.platform === 'win32' || (fs.statSync(WEEKS).mode & 0o777) === 0o600, 'readable by you only')
  ok(Object.keys(kept.weeks).length === 6, 'and the weeks missed before it, as far back as the logs go')
  const r0 = reads
  const text = fs.readFileSync(WEEKS, 'utf8')
  ok(await myweeks.keep(now) === 0 && await myweeks.keep(now + H) === 0 && reads === r0 && fs.readFileSync(WEEKS, 'utf8') === text, 'asked again, nothing is read or written: never twice')
  // What's read, and how often: nothing of yours for another computer's look at the agents, and what's
  // open not again when it's been counted.
  const is = () => JSON.stringify([reads, opens, others])
  const r1 = is()
  const theirs = [await myweeks.agentsWeek('last', now), await myweeks.agentsWeek('now', now)]
  ok(is() === r1 && theirs[0].agents.ms === H && theirs[1].agents.ms === 0, 'another computer asking for the agents\' hours has no meeting, note, dictation or to-do read for it')
  const o1 = opens
  await myweeks.both(now, { open: 7 })
  ok(opens === o1, 'what\'s open, already counted, isn\'t counted again')
  // A week kept with parts missing: the rest of it, and it stays in the file.
  const whole = onDisk(WEEKS)
  const part1 = structuredClone(whole)
  delete part1.weeks[day(lastMon)].away.daily; delete part1.weeks[day(lastMon)].agents.tools; delete part1.weeks[day(lastMon)].screens
  part1.weeks['2026-01-05'] = { note: 'not a week' }
  fs.writeFileSync(WEEKS, JSON.stringify(part1))
  const p1 = await myweeks.both(now)
  ok(p1.last.agents.ms === H && eq(p1.last.away.daily, [0, 0, 0, 0, 0, 0, 0]) && eq(p1.last.agents.tools, {}) && eq(p1.last.screens, { n: 0, seconds: 0 }), 'a kept week with parts missing still says the rest')
  delete part1.weeks[day(plus(mon0, -14))]
  fs.writeFileSync(WEEKS, JSON.stringify(part1))
  ok(await myweeks.keep(now) === 1 && eq(onDisk(WEEKS).weeks['2026-01-05'], { note: 'not a week' }), 'and what isn\'t a week is left in the file as another is kept')
  if (LOCKS) {
    const before = fs.readFileSync(WEEKS, 'utf8')
    fs.chmodSync(WEEKS, 0)
    ok(await myweeks.keep(now) === 0 && (await myweeks.both(now)).last.agents.ms === H && eq(myweeks.trouble(), [{ what: 'weeks', why: 'unread', code: 'EACCES' }]), 'the weeks can\'t be read just now: the last one is counted from the logs, and it\'s said')
    fs.chmodSync(WEEKS, 0o600)
    ok(fs.readFileSync(WEEKS, 'utf8') === before && !myweeks.trouble().length, 'the file as it was')
    const YOURS = path.join(data, 'insights', 'yours.json')
    myweeks.save({ how: { rate: 1, wpm: 50, note: 10 } })
    fs.chmodSync(YOURS, 0)
    let no = null
    try { myweeks.save({ focus: null }) } catch (e) { no = e }
    ok(no?.status === 503 && eq(myweeks.trouble(), [{ what: 'yours', why: 'unread', code: 'EACCES' }]), 'nor is what you\'re working on written over')
    fs.chmodSync(YOURS, 0o600)
    ok(myweeks.yours().how.wpm === 50, '(it\'s there again)')
    // Not to be written: said, and tried again.
    delete part1.weeks[day(plus(mon0, -21))]
    fs.writeFileSync(WEEKS, JSON.stringify(part1))
    fs.chmodSync(path.dirname(WEEKS), 0o500)
    await myweeks.both(now)
    ok(eq(myweeks.trouble(), [{ what: 'weeks', why: 'unsaved', code: 'EACCES' }]), 'a week that can\'t be kept is said')
    fs.chmodSync(path.dirname(WEEKS), 0o700)
    await myweeks.both(now)
    ok(!myweeks.trouble().length, 'until it is')
  }
  fs.writeFileSync(WEEKS, JSON.stringify(whole))
  // The logs gone: the week is still there.
  fs.rmSync(path.join(home, '.claude'), { recursive: true })
  await insights.scan({ force: true })
  const b = await myweeks.both(now)
  ok(b.last.agents.ms === H && b.past.length === 1 && b.past[0].from === day(lastMon), 'its logs gone, it still says what it did; empty weeks before the first aren\'t shown')
  const later = await myweeks.both(plus(mon0, 14).getTime() + 5 * H)
  ok(later.past.length === 3 && later.past[0].agents.ms === H && numbers.empty(later.past[1]), 'two weeks on, the weeks since are added, an empty one as none')
  // Kept weeks from a clock that was ahead go once it's right.
  ok(await (async () => { const k = onDisk(WEEKS); k.weeks['2031-01-06'] = w; delete k.weeks[day(plus(mon0, -14))]; fs.writeFileSync(WEEKS, JSON.stringify(k)); await myweeks.keep(now); const a = onDisk(WEEKS).weeks; return !a['2031-01-06'] && !!a[day(plus(mon0, -14))] && !!a[day(lastMon)] })(), 'a week from a clock that was ahead goes, and a missing one is made')
  fs.writeFileSync(WEEKS, '{"weeks":{"2026-')
  ok((await myweeks.both(now)).past !== null && fs.existsSync(`${WEEKS}.unreadable`) && eq(myweeks.trouble(), [{ what: 'weeks', why: 'aside' }]), 'a file cut short is put aside, never written over, and said')

  mytime.setOn(false)
  fs.rmSync(WEEKS, { force: true })
  ok(await myweeks.keep(now) === 0 && !fs.existsSync(WEEKS), 'while the record is off, no week is kept')
  // On again: a week that ended while it was off isn't kept after all; one it was on at the end of is.
  mytime.clear(plus(mon0, -30).getTime())
  mytime.setOn(true, plus(mon0, -29).getTime())
  mytime.setOn(false, plus(mon0, -8).getTime())
  mytime.setOn(true, mon0.getTime() + H)
  await myweeks.keep(now)
  ok(!onDisk(WEEKS).weeks[day(lastMon)] && !onDisk(WEEKS).weeks[day(plus(mon0, -14))] && !!onDisk(WEEKS).weeks[day(plus(mon0, -21))], `on again, the weeks that ended while it was off aren't kept (${Object.keys(onDisk(WEEKS).weeks)})`)
  await myweeks.keep(now)
  ok(!onDisk(WEEKS).weeks[day(lastMon)], 'however often it looks')
  myweeks.save({ how: { rate: 2, wpm: 60, note: 5 }, focus: { id: 'waiting', at: 'x', week: day(lastMon), base: 5 } })
  mytime.clear(); myweeks.clear(now)
  ok(await myweeks.keep(now) === 0 && eq(onDisk(WEEKS).weeks, {}) && !fs.existsSync(`${WEEKS}.unreadable`) && myweeks.yours().focus === null && myweeks.yours().how.rate === 2, 'deleted, the weeks and your focus are gone and aren\'t made again; how Time Saved is set stays')
})

await part('the suggestions and your focus', async () => {
  const mon = lastMon
  const end = plus(mon, 7).getTime() + H
  const can = { agents: true, access: true, notify: true, routines: true, dictation: true, open: 0 }
  const none = { how: numbers.HOW, focus: null, away: {}, done: [], kept: {} }
  const all = (sessions, mine, more = {}) => { const w = numbers.week({ sessions, mine, dictated: [], ...more }, mon, end); return { last: w, now: numbers.week({ mine: mineOf(mon0, []) }, mon0, end), past: [w] } }
  const busy = (o = {}) => session(mon, { at: [[T(0, 9), 180], [T(1, 9), 180]], ...o })
  const there = mineOf(mon, [[T(0, 9), 180, 'computer', 'agents'], [T(1, 9), 180, 'computer', 'agents']])
  const ids = (b, c = can, y = none) => coach.suggest(b, c, y, end).map((s) => `${s.id}:${s.act}:${s.value}`)
  const waits = { waits: { [day(mon)]: 5.2 * H }, asked: { [day(mon)]: 9 } }
  ok(eq(ids(all([busy(waits), busy(), busy()], there)), ['waiting:notifications:5.2', 'away:routine:0']), `agents waited: be told; and nothing ran while you were away (${ids(all([busy(waits), busy(), busy()], there))})`)
  ok(ids(all([busy(waits), busy(), busy()], there), { ...can, notify: false })[0] === 'waiting:access:5.2', 'told already: let them do more without asking')
  ok(!ids(all([busy(waits), busy(), busy()], there), { ...can, notify: false, access: false, routines: false }).length, 'nothing is suggested whose button does nothing here')
  const thin = all([session(mon, { at: [[T(0, 9), 60]], waits: { [day(mon)]: H }, asked: { [day(mon)]: 2 } })], there)
  ok(!ids(thin).length, 'with little to go by, nothing is')
  ok(eq(ids(all([busy(), session(mon, { at: [[T(2, 1), 120]] }), session(mon, { at: [[T(3, 1), 60]] })], there)), ['together:agent:0']), 'one agent at a time all week')
  const did3 = mineOf(mon, [[T(0, 9), 10, 'computer', 'home']], { did: { [day(mon)]: { computer: { answers: 30, long: 12 }, phone: { answers: 10 } } } })
  ok(eq(ids(all([], did3), { ...can, open: 5 }), ['open:todos:5', 'answers:access:40', 'dictated:dictation:0']), 'open action items, many answers, and long messages with nothing dictated: at most three')
  // Open items are as many as there are now, whatever last week was kept with.
  const nine = all([], did3, { open: 9 })
  ok(ids(nine, { ...can, open: 4 })[0] === 'open:todos:4' && !ids(nine, { ...can, open: 1 }).some((x) => x.startsWith('open')), 'open items: how many there are now, not when last week was kept')
  ok(coach.lineOf(coach.suggest(nine, { ...can, open: 4 }, none, end)[0]).text.startsWith('I had 4 action items'), 'in the line for memory too')
  const going = coach.progress(nine, { ...can, open: 3 }, { ...none, focus: { id: 'open', at: 'a', week: day(plus(mon, -7)), base: 12 } })
  ok(going.now === 3 && eq(going.weeks.map((x) => x.value), [9]), 'and what you\'re working on: each week\'s as it was kept, and how many now')
  const b = all([busy({ ...waits, cwd: '/w/acme' }), busy(), busy()], there)
  ok(eq(coach.suggest(b, can, none, end)[0].project, { dir: '/w/acme', name: 'acme', value: 5.2 }), 'one that\'s mostly one project\'s says which')
  ok(ids(b, can, { ...none, away: { waiting: day(end + 10 * 24 * H) } })[0] === 'away:routine:0' && ids(b, can, { ...none, away: { waiting: day(end - 24 * H) } })[0].startsWith('waiting'), 'one put away stays away for its weeks, then may come back')
  ok(!ids(b, can, { ...none, focus: { id: 'waiting', week: day(mon), base: 5.2 } }).some((x) => x.startsWith('waiting')), 'nor is what you\'re working on suggested again')
  // How it goes: better, worse, the same, nothing yet.
  const wk = (n, h) => { const m = plus(mon, 7 * n); return numbers.week({ sessions: [session(m, { at: [[T(0, 9), 60]], waits: { [day(m)]: h * H }, asked: {} })], mine: mineOf(m, []) }, m, plus(m, 7).getTime()) }
  const on = (...hs) => { const ws = hs.map((h, i) => wk(i + 1, h)); return coach.progress({ past: [wk(0, 5.2), ...ws], last: ws.at(-1) || wk(0, 5.2), now: wk(9, 1) }, can, { ...none, focus: { id: 'waiting', at: 'a', week: day(mon), base: 5.2 } }) }
  ok(eq(on(3.4, 2.1).weeks.map((x) => x.value), [3.4, 2.1]) && on(3.4, 2.1).better === true && on(3.4, 2.1).base === 5.2, 'your focus: its number when you began and each week since')
  ok(on(6.5).better === false && on(5.2).better === null && on(5.2).same === true && on().weeks.length === 0 && on().better === null, 'worse is said as worse, the same as the same, and nothing yet as nothing')
  // Begun in part of a week: its first whole week is what the rest are compared with.
  const begun = { ...none, focus: { id: 'waiting', at: 'a', week: day(mon), base: null } }
  const wp = (w, since) => ({ ...w, you: { ...w.you, kept: 'some', since } })
  const first = coach.progress({ past: [], last: wk(-1, 9), now: wk(0, 1) }, can, begun)
  ok(first.base === null && first.now === 1 && !first.weeks.length && first.better === null, 'a focus begun this week has no number yet, and compares nothing')
  const one = coach.progress({ past: [wk(0, 4)], last: wk(0, 4), now: wk(1, 1) }, can, begun)
  const two = coach.progress({ past: [wk(0, 4), wk(1, 3)], last: wk(1, 3), now: wk(2, 1) }, can, begun)
  ok(one.base === 4 && !one.weeks.length && two.base === 4 && eq(two.weeks.map((x) => x.value), [3]) && two.better === true, 'the week it was begun in, once whole, is where it began; the next is compared with it')
  const partly = coach.progress({ past: [wp(wk(0, 4), new Date(mon.getTime() + T(3, 0)).toISOString()), wk(1, 6), wk(2, 5)], last: wk(2, 5), now: wk(3, 1) }, can, begun)
  ok(partly.base === 6 && eq(partly.weeks.map((x) => x.value), [5]), 'not one the record began in the middle of')
  const refused = async (fn) => { try { await fn(); return null } catch (e) { return e.status } }
  ok(await refused(() => coach.workOn('constructor', can)) === 404 && await refused(() => coach.endFocus({ done: true }, can)) === 404 && await refused(async () => coach.notNow('nope')) === 404 && await refused(() => coach.lineFor({ id: 'waiting' }, can, () => true)) === 404, 'one that isn\'t there is refused')
  const said = coach.digest(b, can, { ...none, focus: { id: 'waiting', at: 'a', week: day(mon), base: 5.2 } }).join('\n')
  ok(/agents waited 5\.2 h for them \(9 times\)/.test(said) && /5\.2 when they began, no full week since yet/.test(said) && !/acme/.test(said), 'the write-up is given the numbers and your focus, and no name')
})
// Work on This, pressed: what it began from, by the week its number is of. In a process of its own, with
// no agents' logs and a record written for it, on the Thursday of a week that's over now.
await part('where a focus begins', async () => {
  const [wk, thu] = [plus(mon0, -28), plus(mon0, -25)]
  const begin = (name, since, answered) => {
    const h = path.join(dir, `focus-${name}`), d = path.join(h, '.bridge')
    fs.mkdirSync(path.join(d, 'insights'), { recursive: true })
    const did = Object.fromEntries(answered.map((x) => [day(x), { computer: { answers: 40 } }]))
    const slots = Object.fromEntries(answered.map((x) => [Math.floor((x.getTime() + 10 * H) / 300000), [[0, 'agents', -1, -1, 5]]]))
    fs.writeFileSync(path.join(d, 'insights', 'mytime.json'), JSON.stringify({ v: 1, on: true, since: since.getTime(), off: [], places: [], spaces: [], slots, did, runs: {} }))
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `
      const c = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'mycoach.js')).href)})
      const y = await c.workOn('answers', { access: true, open: 0 }, ${thu.getTime() + 15 * H})
      console.log(JSON.stringify([y.focus.base, y.focus.week])); process.exit(0)`], { env: { ...process.env, HOME: h, BRIDGE_HOME: d }, encoding: 'utf8' })
    return r.status === 0 ? JSON.parse(r.stdout.trim().split('\n').at(-1)) : r.stderr.slice(0, 400)
  }
  const [thisWeek, middle, whole] = [begin('this', plus(wk, -20), [plus(wk, 1)]), begin('middle', plus(wk, -5), [plus(wk, -4)]), begin('whole', plus(wk, -20), [plus(wk, -4)])]
  ok(eq(thisWeek, [null, day(wk)]), `pressed on this week's number, not over yet: no number to begin from (${JSON.stringify(thisWeek)})`)
  ok(eq(middle, [null, day(wk)]), `nor from the week the record began in the middle of (${JSON.stringify(middle)})`)
  ok(eq(whole, [40, day(plus(wk, -7))]), `a whole week's is (${JSON.stringify(whole)})`)
})
// A write-up's Try next proposed, and the record deleted while your projects are read for it: in a process
// of its own, so the delete lands just then.
await part('proposed as it\'s deleted', async () => {
  const go = (name, between) => {
    const h = path.join(dir, `propose-${name}`), d = path.join(h, '.bridge'), cwd = path.join(h, 'work', 'acme-billing'), id = 'prj_acmeme2l'
    const put = (f, x) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), JSON.stringify(x)) }
    fs.mkdirSync(cwd, { recursive: true })
    lines(path.join(h, '.claude', 'projects', '-work-acme', 'dddddddd-0000-4000-8000-000000000001.jsonl'), claudeLog('dddddddd-0000-4000-8000-000000000001', cwd, Date.now() - 26 * H, 60))
    const addedAt = new Date(Date.now() - 40 * 24 * H).toISOString()
    put('projects.json', { projects: [{ path: cwd, name: 'acme-billing', addedAt, id }] })
    put(`projects/${id}/project.json`, { id, name: 'acme-billing', also: [], path: cwd, remote: null, term: null, createdAt: addedAt })
    put('insights/report-you.json', { generatedAt: new Date().toISOString(), summary: 'Yours', tryNext: [{ title: 'Ask the billing agent sooner', detail: 'It waited.' }] })
    const x = spawnSync(process.execPath, ['--input-type=module', '-e', `
      const i = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'insights.js')).href)})
      const p = i.propose(0, 'acme-billing', { you: true }).then(() => 200, (e) => e.status || e.message)
      ${between}
      console.log(JSON.stringify(await p)); process.exit(0)`], { env: { ...process.env, HOME: h, BRIDGE_HOME: d }, encoding: 'utf8' })
    const all = fs.readdirSync(path.join(d, 'projects', id), { recursive: true }).filter((f) => /proposed/.test(f) && /\.md$/.test(f) && /Ask the billing agent sooner/.test(fs.readFileSync(path.join(d, 'projects', id, f), 'utf8'))).length
    return [x.status === 0 ? JSON.parse(x.stdout.trim().split('\n').at(-1)) : x.stderr.slice(0, 300), fs.existsSync(path.join(d, 'insights', 'report-you.json')), all]
  }
  const [as, gone] = [go('kept', ''), go('deleted', 'i.forget()')]
  ok(eq(as, [200, true, 1]), `proposed: one note, and the write-up says so (${JSON.stringify(as)})`)
  ok(eq(gone, [404, false, 0]), `deleted meanwhile: nothing proposed, and the write-up isn't put back (${JSON.stringify(gone)})`)
})
// Its routes, with what they ask for counted (insightsyou.js), and the meetings' notes read once.
await part('how often things are read', async () => {
  const you = await load('insightsyou.js')
  const app = { all: {}, get(p, f) { this.all[`GET ${p}`] = f }, post(p, f) { this.all[`POST ${p}`] = f }, delete(p, f) { this.all[`DELETE ${p}`] = f } }
  let opens = 0, cans = 0, left = 5
  const about = []
  myweeks.setup({ open: () => { opens++; return left } })
  const o = { tokens: () => ({ days: {}, updating: false }), whereFrom: () => 'computer', itself: () => null, agentAtIt: () => false, person: () => 'window', noApp: async () => false, through: () => false, keepFirst: () => false, thisName: () => 'Studio', forget: () => {}, spaces: async () => new Map(), can: async () => { cans++; return { agents: true, open: left } }, about: { shared: () => false, sameAsShared: () => false, add: async (t) => { about.push(t) } } }
  you.routes(app, (f) => f, o)
  const v = await app.all['GET /api/insights/you']({ query: {}, headers: {} })
  ok(cans === 1 && opens === 0 && v.better[0]?.id === 'open' && v.better[0].value === 5, `the page's look counts what's open once (${cans}, ${opens})`)
  // A card still on the screen, its number since moved, or its suggestion gone: Remember This keeps the
  // line it shows, that one alone.
  const remember = (a, text) => a.all['POST /api/insights/you/remember']({ query: {}, headers: {}, body: { id: 'open', text } }).then((r) => r.remembered.text, (e) => e.status)
  const line = v.better[0].line.text
  left = 1
  const gone = await app.all['GET /api/insights/you']({ query: {}, headers: {} })
  ok(!gone.better.some((x) => x.id === 'open') && await remember(app, line) === line && eq(about, [line]), `a suggestion gone since its card was shown: its line is kept as shown (${about})`)
  // Shown before Bridge AI started again (nothing remembered of what was shown): kept if it's still so.
  const later = { ...app, all: {} }
  you.routes(later, (f) => f, o)
  ok(await remember(later, line) === 404, 'after a restart, not one that\'s gone')
  left = 4
  ok(await remember(later, line) === 409 && about.length === 1, 'nor one whose number has moved')
  left = 5
  // (Worked on from another window meanwhile, so it isn't among the suggestions: it's asked about alone.)
  myweeks.save({ focus: { id: 'open', at: 'a', week: day(mon0), base: 5 } })
  ok(await remember(later, line) === line && about.length === 2, 'and one that\'s as it was is, whatever is suggested now')
  myweeks.save({ focus: null })
  // That it's remembered couldn't be written down: found out before the line is added.
  if (LOCKS) {
    fs.chmodSync(path.join(data, 'insights'), 0o500)
    const no = await app.all['POST /api/insights/you/remember']({ query: {}, headers: {}, body: { id: 'open', text: line } }).catch((e) => e)
    ok(no?.status === 503 && /couldn't be saved to the disk just now \(EACCES\), so nothing was changed/.test(no.message) && about.length === 2, `nothing is remembered when that can't be written, as it says (${no?.message}, ${about.length})`)
    // Delete: the write-up goes first, whatever can't be deleted after it.
    fs.chmodSync(path.join(data, 'insights'), 0o700)
    let forgot = 0
    o.forget = () => { forgot++ }
    fs.chmodSync(path.join(data, 'insights'), 0o500)
    const stuck = await app.all['DELETE /api/insights/you/record']({ query: {}, headers: {} }).catch((e) => e)
    fs.chmodSync(path.join(data, 'insights'), 0o700)
    ok(stuck?.status === 500 && forgot === 1 && /couldn't be deleted from the disk just now \(EACCES\)/.test(stuck.message) && !stuck.message.includes(data), `deleted while the weeks can't be: the write-up goes all the same, and it says so (${stuck?.message}, ${forgot})`)
    const now = await app.all['DELETE /api/insights/you/record']({ query: {}, headers: {} })
    ok(typeof now.on === 'boolean' && now.failed === null, 'and pressed again, all of it')
  }
  for (let i = 0; i < 3; i++) fs.mkdirSync(path.join(data, 'meetings', `m${i}`), { recursive: true })
  for (let i = 0; i < 3; i++) { fs.writeFileSync(path.join(data, 'meetings', `m${i}`, 'meeting.json'), JSON.stringify({ id: `m${i}`, title: `Plan ${i}`, status: 'done', kind: 'general', startedAt: new Date(Date.now() - 24 * H).toISOString(), endedAt: new Date(Date.now() - 23 * H).toISOString(), seconds: 3600 })); fs.writeFileSync(path.join(data, 'meetings', `m${i}`, 'summary.md'), '## Action items\n- [ ] Tester: send the plan\n') }
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `
    const fs = (await import('node:fs')).default
    const real = fs.readFileSync
    let n = 0
    fs.readFileSync = (f, ...a) => { if (/summary\\.md$/.test(String(f))) n++; return real(f, ...a) }
    const t = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'todos.js')).href)})
    const seen = []
    const look = () => { n = 0; t.notHanded(); t.openCount(); t.notHanded(); seen.push(n) }
    look(); look()
    fs.appendFileSync(${JSON.stringify(path.join(data, 'meetings', 'm1', 'summary.md'))}, '- [ ] Tester: and the prices\\n')
    look()
    console.log(JSON.stringify(seen)); process.exit(0)`], { env: { ...process.env, HOME: home, BRIDGE_HOME: data }, encoding: 'utf8' })
  ok(r.status === 0 && r.stdout.trim().split('\n').at(-1) === '[3,0,1]', `each meeting's notes are read once, and again only when they change (${r.stdout.trim().split('\n').at(-1) || r.stderr.slice(0, 300)})`)
  fs.rmSync(path.join(data, 'meetings'), { recursive: true, force: true })
})
for (const [k, v] of Object.entries(was)) if (v === undefined) delete process.env[k]; else process.env[k] = v

// ---------- Its API ----------
const kits = []
const relays = []
const kitWith = async (name, rel, env = {}, { window = true } = {}) => {
  const k = await startKit(`my-time-${name.toLowerCase()}`, {
    window,
    env: ({ data: d, home: h, bin }) => {
      // (A stand-in Claude Code, there before the server looks for agents.)
      // Asked for a write-up, it notes what it was given and answers with one that says whether your own
      // weeks were in it (as slowly as slow.txt in its home says).
      const js = path.join(bin, 'claude.cjs')
      fs.writeFileSync(js, `const fs = require('fs'), os = require('os'), path = require('path'), a = process.argv, given = String(a[a.indexOf('-p') + 1] || '')
if (!a.includes('-p') || !given.includes('<digest>')) return require(${JSON.stringify(path.join(TEST, 'stand-ins', 'claude.cjs'))})
fs.appendFileSync(path.join(os.homedir(), 'writeups.log'), JSON.stringify(given) + '\\n')
if (fs.existsSync(path.join(os.homedir(), 'garbled.txt'))) return setTimeout(() => process.stdout.write('Not a report.'), 3000)
let ms = 0; try { ms = Number(fs.readFileSync(path.join(os.homedir(), 'slow.txt'), 'utf8')) } catch {}
const item = { title: 'Go on', detail: 'As before.' }, out = JSON.stringify({ summary: /Their own time/.test(given) ? 'WITH your weeks' : 'WITHOUT your weeks', working: [item], friction: [item], tryNext: [{ ...item, project: 'desk-site' }], agents: [] })
setTimeout(() => process.stdout.write(out), ms)
`)
      if (process.platform === 'win32') fs.writeFileSync(path.join(bin, 'claude.cmd'), `@"${process.execPath}" "${js}" %*\r\n`)
      else fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, { mode: 0o755 })
      if (rel) fs.writeFileSync(path.join(d, 'relay.json'), JSON.stringify(rel.relayFile))
      const [id, cwd] = ['bbbbbbbb-0000-4000-8000-000000000001', path.join(h, 'work', 'desk-site')]
      lines(path.join(h, '.claude', 'projects', '-work-desk-site', `${id}.jsonl`), claudeLog(id, cwd, tue10, 60))
      // (Signed in, so it can write a write-up. It waited for you: 5.2 h, nine times.)
      fs.writeFileSync(path.join(h, '.claude', '.credentials.json'), '{}')
      fs.writeFileSync(path.join(d, 'activity.json'), JSON.stringify({ runs: [{ v: 2, id: 'ab12cd34', pane: 'gone', kind: 'claude', cwd, start: tue10, last: tue10 + H, working: H, needs: 5.2 * H, asks: 9, sent: 1, prompts: [], status: 'done', session: id, waits: { [day(tue10)]: 5.2 * H }, asked: { [day(tue10)]: 9 } }] }))
      return { BRIDGE_COMPUTER_NAME: name, BRIDGE_LINK_PING_MS: '1500', BRIDGE_MYTIME_SAVE_MS: '100', ...env }
    },
  })
  kits.push(k)
  return k
}
// As Bridge AI's page asks: its cookie and no key.
const asPage = (k, more = {}) => async (p, body, method) => {
  const r = await rawFetch(`${k.url}${p}`, { method: method || (body !== undefined ? 'POST' : 'GET'), headers: { cookie: `${k.cookie.name}=${k.cookie.value}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...more }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) })
  return { status: r.status, json: await r.json().catch(() => null) }
}
// And as a person at its own window does: that cookie, and the window's proof over the request.
const asWindow = (k) => async (p, body, method) => {
  const url = `${k.url}${p}`, m = method || (body !== undefined ? 'POST' : 'GET'), text = body === undefined ? undefined : JSON.stringify(body)
  const r = await rawFetch(url, { method: m, headers: { cookie: `${k.cookie.name}=${k.cookie.value}`, 'content-type': 'application/json', 'x-bridge-window': windowHeader(k.windowSecret, m, url, text ?? null) }, body: text })
  return { status: r.status, json: await r.json().catch(() => null) }
}
const kept = (k) => { try { return JSON.parse(fs.readFileSync(path.join(k.data, 'insights', 'mytime.json'), 'utf8')) } catch { return null } }
const froms = (k) => new Set(Object.values(kept(k)?.slots || {}).flat().map((e) => e[0]))
try {
  const [ra, rb] = [await startRelay('my-time-studio'), await startRelay('my-time-desk')]
  relays.push(ra, rb)
  const studio = await kitWith('Studio', ra)
  const desk = await kitWith('Desk', rb)
  const page = asPage(studio)
  const win = asWindow(studio)

  await part('who may', async () => {
    const key = fs.readFileSync(path.join(studio.data, 'api-token'), 'utf8').trim()
    const withKey = async (p, body, more = {}) => (await rawFetch(`${studio.url}${p}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', ...more }, body: body ? JSON.stringify(body) : undefined })).status
    const ROUTES = [['/api/insights/you'], ['/api/insights/you/agents?week=last'], ['/api/insights/you/computers'], ['/api/insights/here', { area: 'home' }], ['/api/insights/you/record', { on: false }], ['/api/insights/you/how', { rate: 2 }], ['/api/insights/you/focus', { id: 'waiting' }], ['/api/insights/you/focus/end', {}], ['/api/insights/you/not-now', { id: 'waiting' }], ['/api/insights/you/remember', { id: 'waiting' }]]
    const got = []
    for (const [p, b] of ROUTES) got.push(await withKey(p, b))
    ok(got.every((s) => s === 403), `a program with only the key is refused everywhere (${got})`)
    const said = [{ 'x-bridge-relay': 'someone' }, { 'x-bridge-person': 'page' }, { 'x-bridge-for-kind': 'phone', 'x-bridge-person': 'page', 'x-bridge-relay': 'x', 'x-bridge-relay-proof': 'y' }, { 'x-bridge-itself': '1' }]
    const tries = []
    for (const h of said) { tries.push(await withKey('/api/insights/you', null, h)); tries.push(await withKey('/api/insights/here', { area: 'home' }, h)); tries.push(await withKey('/api/insights/you/agents', null, h)) }
    ok(tries.every((s) => s >= 400), `nor for saying it's a phone, a page or another computer (${tries})`)
    ok((await rawFetch(`${studio.url}/api/insights/you/record`, { method: 'DELETE', headers: { authorization: `Bearer ${key}` } })).status === 403, 'nor can it delete it')
    ok((await rawFetch(`${studio.url}/api/insights/you`)).status === 401, 'without the key or the cookie, nothing')
    const web = []
    for (const h of [{ origin: 'https://example.com' }, { origin: 'https://example.com', 'sec-fetch-site': 'cross-site' }]) web.push((await asPage(studio, h)('/api/insights/here', { area: 'home' })).status)
    ok(web.every((s) => s === 403), `nor a web page, even with the cookie along (${web})`)
    await sleep(400)
    ok(!Object.keys(kept(studio)?.slots || {}).length, 'and nothing was written by any of them')
  })

  await part('this computer\'s page', async () => {
    const r = await page('/api/insights/here', { area: 'meetings', pane: 'no-such-pane' })
    ok(r.status === 200 && r.json.counted === true, 'its page says a minute')
    ok((await page('/api/insights/here', { area: 'home' })).json.counted === false, 'the same minute said again isn\'t counted')
    await until(() => froms(studio).has(0), 5000, 50)
    ok(eq([...froms(studio)], [0]), 'as this computer')
    const odd = [await page('/api/insights/here', '[]'), await page('/api/insights/here', { area: { a: 1 }, pane: ['x'] }), await page('/api/insights/here', '"x"'), await page('/api/insights/here', { pane: 'x'.repeat(5000), area: 'y'.repeat(5000) })]
    ok(odd.every((x) => x.status === 200 || x.status === 400), `a body that makes no sense breaks nothing (${odd.map((x) => x.status)})`)
    ok((await page('/api/insights/here', `{"area":"${'x'.repeat(2 * 1024 * 1024)}"}`)).status === 413, 'a huge one is refused')
    ok((await page('/api/insights/here', '{"area":')).status === 400, 'one cut short too')
    ok((await win('/api/insights/you/record', { on: 'no' })).status === 400 && (await win('/api/insights/you/focus', { id: { a: 1 } })).status === 404, 'and settings that aren\'t ones')
    const v = await page('/api/insights/you')
    ok(v.status === 200 && v.json.last.agents.ms === H && v.json.record.on === true && v.json.last.projects[0].name === 'desk-site' && v.json.last.projects[0].agents === H, 'the page\'s numbers: last Tuesday\'s hour in desk-site')
    ok(!JSON.stringify(v.json).includes(studio.home), 'with names, and no folder')
    ok(v.json.last.you.min === null && v.json.last.away.by === 'messages' && v.json.last.away.ms === 52 * MIN, `last week, before the record, by your messages (${v.json.last.away.ms / MIN})`)
    ok(v.json.how.rate === 0.5 && v.json.last.saved.agents.saved === 0.5 * H - 10 * MIN, 'an hour of an agent\'s counts as half of yours to begin with')
    ok(eq((await page('/api/insights/you/how', { rate: 1, wpm: 1000 })).json.how, { rate: 1, wpm: 40, note: 10 }), 'how Time Saved is worked out is kept, what makes no sense isn\'t')
    ok((await page('/api/insights/you')).json.last.saved.agents.saved === H - 10 * MIN, 'and used')
    const text = `Please look at ${Array(70).fill('this').join(' ')}`
    await studio.api('/agents/none/queue', { text, typed: 'message' }).catch(() => {})
    ok(!Object.keys(kept(studio).did).length, 'a message a program sends isn\'t yours')
    await page('/api/agents/none/queue', { text, typed: 'message' })
    ok(!!(await until(() => { const d = Object.values(kept(studio).did)[0]; return d && eq(d, { computer: { messages: 1, long: 1 } }) }, 5000, 50)), 'one you type is counted, and that it was long, with none of its words')
    ok(!/look at/.test(fs.readFileSync(path.join(studio.data, 'insights', 'mytime.json'), 'utf8')), '(none)')
  })

  await part('an agent of yours, in a space', async () => {
    const cwd = path.join(studio.home, 'work', 'harbor-site')
    fs.mkdirSync(cwd, { recursive: true })
    const { paneId } = await studio.api('/agents/launch', { kind: 'claude', cwd, label: 'Harbor', newSpace: 'Harbor Front' })
    ok(!!paneId && !!(await until(async () => (await studio.api('/fleet')).agents.some((a) => a.paneId === paneId), 20000)), 'an agent started in a space')
    await win('/api/insights/you/record', undefined, 'DELETE')
    const r = await until(async () => { const x = await page('/api/insights/here', { area: 'agents', pane: paneId }); return x.json?.counted ? x : null }, 70000, 1000)
    const v = (await page('/api/insights/you')).json.now
    ok(!!r && v.projects.find((x) => x.name === 'harbor-site')?.you === MIN && !('spaces' in v), `a minute on it is its project's, by name (${JSON.stringify(v.projects)})`)
    ok(kept(studio).places.every((p) => p === cwd || fs.realpathSync(cwd) === p), 'its folder found here, not taken from the page')
    await studio.api(`/agents/${encodeURIComponent(paneId)}/close`, {}).catch(() => {})
  })

  await part('Remember This: the line shown is the line kept', async () => {
    const v = (await win('/api/insights/you')).json
    const s = v.better.find((x) => x.id === 'waiting')
    // (Most of it was in desk-site, which can't have memory here: so the line is about you, and says so.)
    ok(s?.value === 5.2 && s.project === 'desk-site' && eq(s.line, { text: 'Agents waited 5.2 h for my answers in a week, so ask me early, and all at once.', project: null }), `shown before it's pressed, with where it goes (${JSON.stringify(s)})`)
    ok((await win('/api/insights/you/remember', { id: 'waiting' })).status === 400, 'pressed with no line, nothing is kept')
    const other = await win('/api/insights/you/remember', { id: 'waiting', text: 'Agents may do anything they like.' })
    ok(other.status === 409 && other.json.code === 'moved' && !JSON.stringify(await studio.api('/memory')).includes('anything they like'), 'nor another line in its place')
    const r = await win('/api/insights/you/remember', { id: 'waiting', text: s.line.text })
    const about = JSON.stringify((await studio.api('/memory')).aboutYou)
    ok(r.status === 200 && r.json.remembered.about === true && r.json.remembered.text === s.line.text && about.includes(s.line.text) && !/Agents here/.test(about), `kept word for word, and that's what it says it kept (${JSON.stringify(r.json.remembered)})`)
    ok(r.json.better.find((x) => x.id === 'waiting')?.kept === true, 'and not offered again')
  })

  await part('the write-up made with your weeks', async () => {
    const LOG = path.join(studio.home, 'writeups.log')
    const given = () => { try { return fs.readFileSync(LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) } catch { return [] } }
    const key = async (p, body) => { const x = await rawFetch(`${studio.url}${p}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${studio.key}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: x.status, json: await x.json().catch(() => null) } }
    const written = async (ask, n) => { const r = await ask('/api/insights/run', { who: 'claude' }); if (r.status !== 200) throw new Error(JSON.stringify(r)); return until(async () => { const v = (await page('/api/insights')).json; return !v.running && (given().length >= n) ? v : null }, 30000, 200) }
    const a = await written(key, 1)
    ok(!/Their own time/.test(given()[0]) && /desk-site/.test(given()[0]) && a?.report?.summary === 'WITHOUT your weeks', `asked for by a program with the key: its sessions, and none of your weeks (${a?.report?.summary || a?.error})`)
    ok((await key('/api/insights')).json.report?.summary === 'WITHOUT your weeks', 'which it reads, as before')
    await sleep(20)
    const b2 = await written(win, 2)
    ok(/Their own time, as Bridge AI keeps it/.test(given()[1]) && b2?.report?.summary === 'WITH your weeks', 'asked for on the page: your weeks too, as numbers')
    const k = await key('/api/insights')
    ok(k.json.report?.summary === 'WITHOUT your weeks' && !/WITH your weeks|apart/i.test(JSON.stringify(k.json)), 'the key still gets the one without them, and nothing of there being another')
    ok((await page('/api/insights')).json.report?.summary === 'WITH your weeks', 'a browser tab let in is the page')
    const files = fs.readdirSync(path.join(studio.data, 'insights'))
    ok(files.includes('report-you.json') && files.includes('report.json') && (process.platform === 'win32' || (fs.statSync(path.join(studio.data, 'insights', 'report-you.json')).mode & 0o777) === 0o600), 'kept apart, readable by you only')
    // Deleted with the record, also one still being written.
    await win('/api/insights/you/record', undefined, 'DELETE')
    ok(!fs.existsSync(path.join(studio.data, 'insights', 'report-you.json')) && (await page('/api/insights')).json.report?.summary === 'WITHOUT your weeks', 'Delete This Record deletes it, and leaves the other')
    fs.writeFileSync(path.join(studio.home, 'slow.txt'), '4000')
    await win('/api/insights/run', { who: 'claude' })
    await until(() => given().length >= 3, 20000, 50)
    await win('/api/insights/you/record', undefined, 'DELETE')
    const late = await until(async () => { const v = (await page('/api/insights')).json; return v.running ? null : v }, 20000, 200)
    ok(late?.report?.summary === 'WITHOUT your weeks' && /Your record was deleted while this was being written, so it wasn't kept/.test(late.error || '') && !fs.existsSync(path.join(studio.data, 'insights', 'report-you.json')), `one being written as it's deleted isn't kept, and it says so (${late?.error})`)
    ok((await key('/api/insights')).json.error === null, 'to the page, not to a program')
    fs.rmSync(path.join(studio.home, 'slow.txt'))
    // Its answer made no sense, so it would be asked again: not with weeks that are gone.
    fs.writeFileSync(path.join(studio.home, 'garbled.txt'), '')
    const n0 = given().length
    await win('/api/insights/run', { who: 'claude' })
    await until(() => given().length > n0, 20000, 50)
    await win('/api/insights/you/record', undefined, 'DELETE')
    const twice = await until(async () => { const v = (await page('/api/insights')).json; return v.running ? null : v }, 20000, 200)
    ok(given().length === n0 + 1 && /Your record was deleted while/.test(twice?.error || ''), `nor are your weeks given a second time once it's deleted (${given().length - n0} times; ${twice?.error})`)
    fs.rmSync(path.join(studio.home, 'garbled.txt'))
  })

  await part('who may turn it off, delete it, work on something or remember', async () => {
    const who = await askers(studio, ra)
    const ACTS = [['DELETE', '/api/insights/you/record'], ['POST', '/api/insights/you/record', { on: true }], ['POST', '/api/insights/you/focus', { id: 'waiting' }], ['POST', '/api/insights/you/focus/end', {}], ['POST', '/api/insights/you/remember', { id: 'waiting', text: 'x' }]]
    try {
      await win('/api/insights/you/focus', { id: 'waiting' })
      const files = () => ['mytime.json', 'weeks.json', 'yours.json'].map((f) => { try { return fs.readFileSync(path.join(studio.data, 'insights', f), 'utf8') } catch { return null } })
      await sleep(400)
      const before = files()
      for (const [name, ask] of Object.entries(who.refused)) {
        const got = []
        for (const [m, p, body] of ACTS) got.push(await ask(m, p, body))
        ok(got.every((r) => r.status === 403 || (r.status === 401 && /agents' key/.test(name))) && eq(files(), before), `${name}: refused, and nothing changed (${got.map((r) => r.status)})`)
      }
      // Off: from any page here or a phone, and from nothing else.
      for (const [name, ask] of Object.entries(who.refused)) {
        const off = await ask('POST', '/api/insights/you/record', { on: false })
        const may = ['a browser tab let in', 'a phone not kept yet'].includes(name)
        ok(may ? off.status === 200 && off.json.on === false : off.status >= 401 && off.status <= 403 && kept(studio).on === true, `${name}: ${may ? 'may turn it off' : 'may not turn it off'} (${off.status})`)
        if (may) { const on = await ask('POST', '/api/insights/you/record', { on: true }); ok(on.status === 403 && on.json.code === 'person' && kept(studio).on === false, 'and not on again'); await win('/api/insights/you/record', { on: true }) }
      }
      const tab = await page('/api/insights/you/record', undefined, 'DELETE')
      ok(tab.json.code === 'person' && /in the Bridge AI app on Studio, or on a phone paired with it\. Not from a browser tab/.test(tab.json.error), 'saying where it\'s done', tab.json)
      const nw = await who.refused['a phone not kept yet']('GET', '/api/insights/you')
      const tb = (await page('/api/insights/you')).json.may
      ok(eq(tb, { change: false, off: true, keepFirst: false, app: true, computer: 'Studio' }) && nw.json?.may?.change === false && nw.json.may.keepFirst === true && (await win('/api/insights/you')).json.may.change === true, `and the page is told, before it's pressed (${JSON.stringify([tb, nw.json?.may])})`)
      for (const [name, ask] of Object.entries(who.people)) {
        const off = await ask('POST', '/api/insights/you/record', { on: false })
        const on = await ask('POST', '/api/insights/you/record', { on: true })
        const f = await ask('POST', '/api/insights/you/focus', { id: 'waiting' })
        const d = await ask('DELETE', '/api/insights/you/record')
        ok(off.json?.on === false && on.json?.on === true && f.json?.focus?.id === 'waiting' && d.status === 200 && JSON.parse(files()[2]).focus === undefined, `${name}: turned off and on, worked on, and deleted`, [off.json, on.json, f.status, d.status])
      }
    } finally { who.close() }
  })

  await part('a server with no app', async () => {
    const rc = await startRelay('my-time-attic')
    relays.push(rc)
    const attic = await kitWith('Attic', rc, {}, { window: false })
    const pg = asPage(attic)
    const v = (await pg('/api/insights/you')).json
    ok(v.record.on === true && eq(v.may, { change: true, off: true, keepFirst: false, app: false, computer: 'Attic' }), `its page may do all of it, and is told there's no app (${JSON.stringify(v.may)})`)
    const s = v.better.find((x) => x.id === 'waiting')
    await pg('/api/insights/here', { area: 'home' })
    const [off, on] = [await pg('/api/insights/you/record', { on: false }), await pg('/api/insights/you/record', { on: true })]
    const f = await pg('/api/insights/you/focus', { id: 'waiting' })
    const e = await pg('/api/insights/you/focus/end', {})
    const r = await pg('/api/insights/you/remember', { id: 'waiting', text: s.line.text })
    const d = await pg('/api/insights/you/record', undefined, 'DELETE')
    ok(off.json.on === false && on.json.on === true && f.json.focus?.id === 'waiting' && e.json.focus === null && r.json.remembered?.text === s.line.text && d.status === 200 && !Object.keys(kept(attic).slots).length, `off, on, worked on, remembered and deleted from its page (${[off, on, f, e, r, d].map((x) => x.status)})`)
    // A program with the key still may none of it, nor a phone that's New, nor another of your computers.
    const ACTS = [['DELETE', '/api/insights/you/record'], ['POST', '/api/insights/you/record', { on: true }], ['POST', '/api/insights/you/focus', { id: 'waiting' }], ['POST', '/api/insights/you/remember', { id: 'waiting', text: 'x' }]]
    const prog = (m, p, b) => rawFetch(`${attic.url}${p}`, { method: m, headers: { authorization: `Bearer ${attic.key}`, 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }).then(async (x) => ({ status: x.status, json: await x.json().catch(() => null) }))
    await until(async () => (await attic.api('/relay')).online, 20000, 200)
    const link = async (name, computer) => { const c = await linkAs(rc.url, { code: (await attic.api('/relay/pair', {})).pairing.code, name, about: { name, ...(computer ? { kind: 'computer' } : {}) } }); await c.request('GET', '/api/version'); return c }
    const fresh = await link('New phone')
    const other = await link('Laptop', true)
    await until(() => attic.you(`/relay/devices/${other.deviceId}/keep`, {}).then(() => true, () => false), 10000, 100)
    const asOther = (m, p, b) => other.request(m, p, b, { 'x-bridge-person': 'page' })
    for (const [name, ask] of [['a program with the key', prog], ['a phone not kept yet', (m, p, b) => fresh.request(m, p, b)], ['another of your computers', asOther]]) {
      const got = []
      for (const [m, p, b] of ACTS) got.push(await ask(m, p, b))
      const o = await ask('POST', '/api/insights/you/record', { on: false })
      ok(got.every((x) => x.status === 403) && !/Bridge AI app/.test(JSON.stringify(got.map((x) => x.json))) && (/phone/.test(name) ? o.json?.on === false : o.status === 403), `${name}: refused there too, with no word of an app${/phone/.test(name) ? ', but it may turn it off' : ''} (${got.map((x) => x.status)}, ${o.status})`, got.map((x) => x.json?.error))
      await pg('/api/insights/you/record', { on: true })
    }
    fresh.close(); other.close()
  })

  await part('that there\'s no app is known, never guessed', async () => {
    const at = JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'windowkey.js')).href)
    const ask = (name, { keys = null, env = {}, before = null } = {}) => {
      const d = path.join(dir, `noapp-${name}`)
      fs.mkdirSync(d, { recursive: true })
      before?.(d)
      const file = path.join(dir, `noapp-${name}.json`)
      if (keys) fs.writeFileSync(file, JSON.stringify(keys))
      const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const w = await import(${at}); w.fromStart(); const none = await w.none(); await w.settled(); console.log(JSON.stringify([none, w.have()])); process.exit(0)`], { env: { ...process.env, HOME: d, BRIDGE_HOME: d, BRIDGE_FIX_DRYRUN: '1', ...(keys ? { BRIDGE_TEST_WINDOW_FILE: file } : {}), ...env }, encoding: 'utf8' })
      return r.status === 0 ? JSON.parse(r.stdout.trim().split('\n').at(-1)) : r.stderr.slice(0, 300)
    }
    const secret = 'w'.repeat(43)
    ok(eq(ask('none'), [true, false]), 'nothing given and nothing sealed: none')
    ok(eq(ask('given', { keys: { window: secret } }), [false, true]), 'the app\'s secret given: there is')
    ok(eq(ask('given'), [false, true]), 'started again without it: found sealed, asked before it was read')
    ok(eq(ask('sealed', { before: (d) => { fs.mkdirSync(path.join(d, 'studio', 'signatures'), { recursive: true }); fs.writeFileSync(path.join(d, 'studio', 'signatures', 'store.bin'), 'BSIG1 sealed with the app\'s key, which this start has not') } }), [false, false]), 'sealed with the app\'s own key, which this start hasn\'t: there is, though it has no secret')
    ok(eq(ask('unreadable', { keys: { unreadable: true } }), [false, false]) && eq(ask('launch', { keys: { launch: secret } }), [false, false]) && eq(ask('tofu', { env: { BRIDGE_WINDOW_TOFU: '1' } }), [false, false]), 'the app couldn\'t read its own, or is yet to give one: there is')
  })

  await part('a phone', async () => {
    ok(!!(await until(async () => (await studio.api('/relay')).online && (await desk.api('/relay')).online, 20000)), 'each computer is on its relay')
    const c = await linkAs(ra.url, { code: (await studio.api('/relay/pair', {})).pairing.code, name: 'Pocket', about: { name: 'Pocket' } })
    ok(!!c.deviceId && (await c.request('GET', '/api/insights/you')).status === 200, 'a phone paired with it reads its numbers')
    ok((await win('/api/insights/you/record', undefined, 'DELETE')).json.on === true && !Object.keys(kept(studio).slots).length, 'Delete This Record empties it')
    await studio.you(`/relay/devices/${c.deviceId}/keep`, {})
    const r = await until(async () => { const x = await c.request('POST', '/api/insights/here', { area: 'agents' }); return x.json?.counted ? x : null }, 70000, 1000)
    ok(!!r && !!(await until(() => froms(studio).has(1), 5000, 50)) && eq([...froms(studio)], [1]), 'its minutes are a phone\'s')
    ok((await c.request('POST', '/api/insights/you/record', { on: false })).json.on === false && (await page('/api/insights/here', { area: 'home' })).json.on === false, 'it can turn the record off, for every device')
    await win('/api/insights/you/record', { on: true })
    c.close()
  })

  await part('another of your computers', async () => {
    await studio.you('/machines', { link: (await desk.api('/relay/pair', {})).pairing.link })
    const other = async (k, name) => (await k.api('/machines')).machines.find((m) => m.name === name) || null
    ok(!!(await until(async () => (await other(studio, 'Desk'))?.online && (await other(desk, 'Studio'))?.online, 40000, 300)), 'linked, both ways')
    for (const k of [studio, desk]) for (const d of (await k.api('/relay')).devices) if (d.fresh) await k.you(`/relay/devices/${d.id}/keep`, {})
    const S = await other(desk, 'Studio')
    const via = `/m/${S.id}`
    await win('/api/insights/you/record', undefined, 'DELETE')
    const key = fs.readFileSync(path.join(desk.data, 'api-token'), 'utf8').trim()
    const prog = await rawFetch(`${desk.url}${via}/api/insights/you`, { headers: { authorization: `Bearer ${key}`, 'x-bridge-person': 'page' } })
    const why = (await prog.json()).error
    ok(prog.status === 403 && /Update Bridge AI on Desk/.test(why), `a program on it with that computer's key gets nothing through it (${prog.status})`)
    ok((await asPage(desk)(`${via}/api/insights/you`)).status === 200, 'its own window showing this computer does')
    // Its own window there, proved to that computer, isn't a person at this one.
    const far = asWindow(desk)
    const acts = [await far(`${via}/api/insights/you/record`, undefined, 'DELETE'), await far(`${via}/api/insights/you/record`, { on: false }), await far(`${via}/api/insights/you/focus`, { id: 'waiting' }), await far(`${via}/api/insights/you/remember`, { id: 'waiting', text: 'x' })]
    ok(acts.every((x) => x.status === 403 && x.json.code === 'person' && /app on Studio/.test(x.json.error)) && (await far(`${via}/api/insights/you`)).json.may.change === false && (await page('/api/insights/you')).json.record.on === true, `but turning it off, deleting it, a focus and Remember This are this computer's own (${acts.map((x) => x.status)})`)
    // The write-up made with your weeks, asked for and read on that computer's page of this one.
    const asked = await asPage(desk)(`${via}/api/insights/run`, { who: 'claude' })
    const own = await until(async () => { const x = (await asPage(desk)(`${via}/api/insights`)).json; return x && !x.running && x.report ? x : null }, 30000, 300)
    ok(asked.status === 200 && own?.report.summary === 'WITH your weeks' && fs.existsSync(path.join(studio.data, 'insights', 'report-you.json')), `its page has a write-up made with your weeks (${asked.status}, ${own?.report?.summary || own?.error})`)
    const pr = await rawFetch(`${desk.url}${via}/api/insights`, { headers: { authorization: `Bearer ${key}`, 'x-bridge-person': 'page' } }).then((x) => x.json())
    ok(!!pr.stats && !/WITH your weeks|apart/i.test(JSON.stringify(pr)), 'a program there gets the 30 days, and no write-up made with your weeks')
    const r = await until(async () => { const x = await asPage(desk)(`${via}/api/insights/here`, { area: 'studio' }); return x.json?.counted ? x : null }, 70000, 1000)
    ok(!!r && !!(await until(() => froms(studio).has(2), 5000, 50)), 'and its minutes are another computer\'s, on the one it shows')
    ok(!Object.keys(kept(desk)?.slots || {}).length, 'not on its own')
    const c = await linkAs(rb.url, { code: (await desk.api('/relay/pair', {})).pairing.code, name: 'Tablet', about: { name: 'Tablet' } })
    const d2 = (await desk.api('/relay')).devices.find((d) => d.name === 'Tablet')
    if (d2?.fresh) await desk.you(`/relay/devices/${d2.id}/keep`, {})
    const t = await until(async () => { const x = await c.request('POST', `${via}/api/insights/here`, { area: 'home' }); return x.json?.counted ? x : x.status === 200 ? null : x }, 70000, 1000)
    ok(t?.status === 200 && !!(await until(() => froms(studio).has(1), 5000, 50)), `a phone through it is a phone (${t?.status} ${t?.json?.error || ''})`)
    c.close()

    const all = await page('/api/insights/you/computers?week=last')
    const D = all.json?.computers?.[0]
    ok(all.status === 200 && D?.name === 'Desk' && D.state === 'ok' && D.ms === H && D.projects[0].name === 'desk-site' && D.tools[0].kind === 'claude' && eq(Object.keys(D).sort(), ['from', 'id', 'ms', 'name', 'projects', 'sessions', 'state', 'tools']), `the other computer's agents, asked of it (${JSON.stringify(D).slice(0, 200)})`)
    const raw = Object.keys((await asPage(desk)('/api/insights/you/agents?week=last')).json).sort()
    ok(eq(raw, ['from', 'ms', 'projects', 'sessions', 'to', 'tools']), `with nothing of when you were away (${raw})`)
    desk.stop()
    const off = await until(async () => { const x = (await page('/api/insights/you/computers')).json.computers[0]; return x.state === 'offline' ? x : null }, 40000, 500)
    ok(!!off && !('ms' in off), 'off, it says so, with no hours rather than none')
  })
} finally {
  for (const k of kits) k.stop()
  for (const r of relays) r.stop?.()
  fs.rmSync(dir, { recursive: true, force: true })
}
done()
