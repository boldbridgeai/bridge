// Insights › You, underneath (server/mytime.js, mynumbers.js, myweeks.js, mycoach.js, insightsyou.js):
// your own time kept on this computer, what's counted from it and from known logs, each week kept for
// good, the suggestions and your focus, and who may read or write any of it. No browser.
//   The record: a minute counted once whichever window or device says it, by five minutes, with where
//   from, the part, the project's folder and space; what you did as counts; nothing else in the file
//   (0600); the last 45 days with something in them; a clock that jumps ahead or back, another time
//   zone, the hours that change in spring and autumn; a file cut short; off, on and deleted.
//   The numbers: a week made up by hand, each figure exact: your time by day, part, project, space and
//   device; agents' time, waiting, how many at once; what ran while you were away, by the record, by
//   your messages before it, and for a conversation run outside Bridge AI; the longest stretch;
//   meetings, notes, dictation, Computer Use; the estimate and its lines, never below zero.
//   The weeks: kept once, late, however often asked, not while off, and not again after Delete.
//   The suggestions: each rule, what works here, Work On This better and worse, Not Now, Remember This.
//   The API: this computer's page, a phone and another computer's page, each counted as where it's
//   from; never a program with the key, one saying it's a phone, a web page or an agent; wrong and huge
//   bodies; another computer's agents, one that's off and one that's older, each saying so.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { startKit, startRelay, checks, until, sleep, rawFetch, OUT, ROOT, TEST } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'

const { ok, done } = checks('my-time')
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
  ok(eq(Object.keys(onDisk()).sort(), ['did', 'off', 'on', 'places', 'since', 'slots', 'spaces', 'v']) && eq(onDisk().places, ['/w/acme']), 'and has nothing else in it')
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
  fs.writeFileSync(FILE, '{"v":1,"slots":{"5')
  mytime._reset()
  ok(mytime.read().slots.size === 0 && fs.existsSync(`${FILE}.unreadable`), 'a file cut short is put aside, and it begins again')
  mytime.clear()
  ok(!fs.existsSync(`${FILE}.unreadable`) && !Object.keys(onDisk().slots).length && !onDisk().places.length, 'deleted, it\'s gone from the disk, the copy put aside too')
  fs.writeFileSync(FILE, JSON.stringify({ v: 1, on: 'yes', since: 'x', off: 7, places: { a: 1 }, spaces: [3], slots: { x: 1, 100: [[9, 'agents', 0, 0, 1], [0, 'agents', 5, 5, 3], [0, 'no', 0, 0, 1], [0, 'home', 0, 0, 99]] }, did: { today: {}, '2026-01-01': { phone: { messages: -4, answers: 1e12 } } } }))
  mytime._reset()
  const odd = mytime.read()
  ok(eq([...odd.slots], [[100, [{ from: 'computer', part: 'agents', place: null, space: null, min: 2 }]]]) && eq(odd.did, { '2026-01-01': { phone: { answers: 1000000 } } }), 'a file changed by hand is taken only as far as it makes sense')
  mytime.clear()
})

// A record made by hand: [from the week's first moment (ms), minutes, from, part, place, space].
const mineOf = (mon, all, { since = 0, off = [], did = {} } = {}) => {
  const slots = new Map()
  for (const [at, min, from, p, place = null, space = null] of all) for (let left = min, b = (mon.getTime() + at) / S5; left > 0; left -= 5, b++) slots.set(b, [...(slots.get(b) || []), { from, part: p, place, space, min: Math.min(5, left) }])
  return { on: true, since, off, slots, did, covers: (t) => t >= since && !off.some(([a, b]) => t >= a && (b === null || t < b)) }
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
  ], { did: { [day(mon)]: { computer: { messages: 4, started: 2 }, phone: { answers: 3 } }, [day(plus(mon, 9))]: { computer: { messages: 50 } } } })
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
  ok(eq(w.meetings, { n: 1, seconds: 1800 }) && w.notes === 1 && eq(w.dictated, { n: 1, words: 400, ms: 60000 }) && eq(w.screens, { n: 1, seconds: 90 }) && w.open === 4, 'meetings, notes, dictation and Computer Use of that week')

  const s = numbers.saved(w)
  ok(s.agents.saved === 5 * H - 75 * MIN && s.dictation.saved === 9 * MIN && s.notes.saved === 10 * MIN && s.ms === 5 * H - 75 * MIN + 19 * MIN && s.enough, 'time saved: 5 h of agents less 1 h 15 with them, 400 words at 40 a minute less the minute it took, and 10 minutes of notes')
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
  ok(eq(la, [30, false, '2026-06-02']), `written in Tokyo and read in Los Angeles: the same 30 minutes, on that day there (${JSON.stringify(la)})`)
})

await part('weeks kept', async () => {
  let reads = 0
  myweeks.setup({ spans: async () => { reads++; return [{ start: tue10, seconds: 600 }] }, open: () => 2 })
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
  ok((await myweeks.both(now)).past !== null && fs.existsSync(`${WEEKS}.unreadable`), 'a file cut short is put aside, never written over')

  mytime.setOn(false)
  fs.rmSync(WEEKS, { force: true })
  ok(await myweeks.keep(now) === 0 && !fs.existsSync(WEEKS), 'while the record is off, no week is kept')
  mytime.setOn(true)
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
  ok(eq(ids(all([], mineOf(mon, [[T(0, 9), 10, 'computer', 'home']], { did: { [day(mon)]: { computer: { answers: 30, long: 12 }, phone: { answers: 10 } } } })), { ...can, open: 5 }), ['open:todos:5', 'answers:access:40', 'dictated:dictation:0']), 'open action items, many answers, and long messages with nothing dictated: at most three')
  const b = all([busy({ ...waits, cwd: '/w/acme' }), busy(), busy()], there)
  ok(eq(coach.suggest(b, can, none, end)[0].project, { dir: '/w/acme', name: 'acme', value: 5.2 }), 'one that\'s mostly one project\'s says which')
  ok(ids(b, can, { ...none, away: { waiting: day(end + 10 * 24 * H) } })[0] === 'away:routine:0' && ids(b, can, { ...none, away: { waiting: day(end - 24 * H) } })[0].startsWith('waiting'), 'one put away stays away for its weeks, then may come back')
  ok(!ids(b, can, { ...none, focus: { id: 'waiting', week: day(mon), base: 5.2 } }).some((x) => x.startsWith('waiting')), 'nor is what you\'re working on suggested again')
  // How it goes: better, worse, the same, nothing yet.
  const wk = (n, h) => { const m = plus(mon, 7 * n); return numbers.week({ sessions: [session(m, { at: [[T(0, 9), 60]], waits: { [day(m)]: h * H }, asked: {} })], mine: mineOf(m, []) }, m, plus(m, 7).getTime()) }
  const on = (...hs) => { const ws = hs.map((h, i) => wk(i + 1, h)); return coach.progress({ past: [wk(0, 5.2), ...ws], last: ws.at(-1) || wk(0, 5.2), now: wk(9, 1) }, can, { ...none, focus: { id: 'waiting', at: 'a', week: day(mon), base: 5.2 } }) }
  ok(eq(on(3.4, 2.1).weeks.map((x) => x.value), [3.4, 2.1]) && on(3.4, 2.1).better === true && on(3.4, 2.1).base === 5.2, 'your focus: its number when you began and each week since')
  ok(on(6.5).better === false && on(5.2).better === null && on(5.2).same === true && on().weeks.length === 0 && on().better === null, 'worse is said as worse, the same as the same, and nothing yet as nothing')
  const refused = async (fn) => { try { await fn(); return null } catch (e) { return e.status } }
  ok(await refused(() => coach.workOn('constructor', can)) === 404 && await refused(() => coach.endFocus({ done: true }, can)) === 404 && await refused(async () => coach.notNow('nope')) === 404 && await refused(() => coach.lineFor({ id: 'waiting' }, can)) === 404, 'one that isn\'t there is refused')
  const said = coach.digest(b, can, { ...none, focus: { id: 'waiting', at: 'a', week: day(mon), base: 5.2 } }).join('\n')
  ok(/agents waited 5\.2 h for them \(9 times\)/.test(said) && /5\.2 when they began, no full week since yet/.test(said) && !/acme/.test(said), 'the write-up is given the numbers and your focus, and no name')
})
for (const [k, v] of Object.entries(was)) if (v === undefined) delete process.env[k]; else process.env[k] = v

// ---------- Its API ----------
const kits = []
const relays = []
const kitWith = async (name, rel, env = {}) => {
  const k = await startKit(`my-time-${name.toLowerCase()}`, {
    window: true,
    env: ({ data: d, home: h, bin }) => {
      // (A stand-in Claude Code, there before the server looks for agents.)
      const js = path.join(bin, 'claude.cjs')
      fs.copyFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), js)
      if (process.platform === 'win32') fs.writeFileSync(path.join(bin, 'claude.cmd'), `@"${process.execPath}" "${js}" %*\r\n`)
      else fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, { mode: 0o755 })
      if (rel) fs.writeFileSync(path.join(d, 'relay.json'), JSON.stringify(rel.relayFile))
      lines(path.join(h, '.claude', 'projects', '-work-desk-site', 'bbbbbbbb-0000-4000-8000-000000000001.jsonl'), claudeLog('bbbbbbbb-0000-4000-8000-000000000001', path.join(h, 'work', 'desk-site'), tue10, 60))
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
const kept = (k) => { try { return JSON.parse(fs.readFileSync(path.join(k.data, 'insights', 'mytime.json'), 'utf8')) } catch { return null } }
const froms = (k) => new Set(Object.values(kept(k)?.slots || {}).flat().map((e) => e[0]))
try {
  const [ra, rb] = [await startRelay('my-time-studio'), await startRelay('my-time-desk')]
  relays.push(ra, rb)
  const studio = await kitWith('Studio', ra)
  const desk = await kitWith('Desk', rb)
  const page = asPage(studio)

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
    ok((await page('/api/insights/you/record', { on: 'no' })).status === 400 && (await page('/api/insights/you/focus', { id: { a: 1 } })).status === 404, 'and settings that aren\'t ones')
    const v = await page('/api/insights/you')
    ok(v.status === 200 && v.json.last.agents.ms === H && v.json.record.on === true && v.json.last.projects[0].name === 'desk-site' && v.json.last.projects[0].agents === H, 'the page\'s numbers: last Tuesday\'s hour in desk-site')
    ok(!JSON.stringify(v.json).includes(studio.home), 'with names, and no folder')
    ok(v.json.last.you.min === null && v.json.last.away.by === 'messages' && v.json.last.away.ms === 52 * MIN, `last week, before the record, by your messages (${v.json.last.away.ms / MIN})`)
    ok(eq((await page('/api/insights/you/how', { rate: 0.5, wpm: 1000 })).json.how, { rate: 0.5, wpm: 40, note: 10 }), 'how Time Saved is worked out is kept, what makes no sense isn\'t')
    ok((await page('/api/insights/you')).json.last.saved.agents.saved === 0.5 * H - 10 * MIN, 'and used')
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
    await page('/api/insights/you/record', undefined, 'DELETE')
    const r = await until(async () => { const x = await page('/api/insights/here', { area: 'agents', pane: paneId }); return x.json?.counted ? x : null }, 70000, 1000)
    const v = (await page('/api/insights/you')).json.now
    ok(!!r && v.projects.find((x) => x.name === 'harbor-site')?.you === MIN && v.spaces.find((x) => x.name === 'Harbor Front')?.you === MIN, `a minute on it is its project's and its space's, by name (${JSON.stringify([v.projects, v.spaces])})`)
    ok(kept(studio).places.every((p) => p === cwd || fs.realpathSync(cwd) === p), 'its folder found here, not taken from the page')
    await studio.api(`/agents/${encodeURIComponent(paneId)}/close`, {}).catch(() => {})
  })

  await part('a phone', async () => {
    ok(!!(await until(async () => (await studio.api('/relay')).online && (await desk.api('/relay')).online, 20000)), 'each computer is on its relay')
    const c = await linkAs(ra.url, { code: (await studio.api('/relay/pair', {})).pairing.code, name: 'Pocket', about: { name: 'Pocket' } })
    ok(!!c.deviceId && (await c.request('GET', '/api/insights/you')).status === 200, 'a phone paired with it reads its numbers')
    ok((await page('/api/insights/you/record', undefined, 'DELETE')).json.on === true && !Object.keys(kept(studio).slots).length, 'Delete This Record empties it')
    const r = await until(async () => { const x = await c.request('POST', '/api/insights/here', { area: 'agents' }); return x.json?.counted ? x : null }, 70000, 1000)
    ok(!!r && !!(await until(() => froms(studio).has(1), 5000, 50)) && eq([...froms(studio)], [1]), 'its minutes are a phone\'s')
    ok((await c.request('POST', '/api/insights/you/record', { on: false })).json.on === false && (await page('/api/insights/here', { area: 'home' })).json.on === false, 'it can turn the record off, for every device')
    await page('/api/insights/you/record', { on: true })
    c.close()
  })

  await part('another of your computers', async () => {
    await studio.api('/machines', { link: (await desk.api('/relay/pair', {})).pairing.link })
    const other = async (k, name) => (await k.api('/machines')).machines.find((m) => m.name === name) || null
    ok(!!(await until(async () => (await other(studio, 'Desk'))?.online && (await other(desk, 'Studio'))?.online, 40000, 300)), 'linked, both ways')
    for (const k of [studio, desk]) for (const d of (await k.api('/relay')).devices) if (d.fresh) await k.api(`/relay/devices/${d.id}/keep`, {})
    const S = await other(desk, 'Studio')
    const via = `/m/${S.id}`
    await page('/api/insights/you/record', undefined, 'DELETE')
    const key = fs.readFileSync(path.join(desk.data, 'api-token'), 'utf8').trim()
    const prog = await rawFetch(`${desk.url}${via}/api/insights/you`, { headers: { authorization: `Bearer ${key}`, 'x-bridge-person': 'page' } })
    const why = (await prog.json()).error
    ok(prog.status === 403 && /Update Bridge AI on Desk/.test(why), `a program on it with that computer's key gets nothing through it (${prog.status})`)
    ok((await asPage(desk)(`${via}/api/insights/you`)).status === 200, 'its own window showing this computer does')
    const r = await until(async () => { const x = await asPage(desk)(`${via}/api/insights/here`, { area: 'studio' }); return x.json?.counted ? x : null }, 70000, 1000)
    ok(!!r && !!(await until(() => froms(studio).has(2), 5000, 50)), 'and its minutes are another computer\'s, on the one it shows')
    ok(!Object.keys(kept(desk)?.slots || {}).length, 'not on its own')
    const c = await linkAs(rb.url, { code: (await desk.api('/relay/pair', {})).pairing.code, name: 'Tablet', about: { name: 'Tablet' } })
    const d2 = (await desk.api('/relay')).devices.find((d) => d.name === 'Tablet')
    if (d2?.fresh) await desk.api(`/relay/devices/${d2.id}/keep`, {})
    const t = await until(async () => { const x = await c.request('POST', `${via}/api/insights/here`, { area: 'home' }); return x.json?.counted ? x : x.status === 200 ? null : x }, 70000, 1000)
    ok(t?.status === 200 && !!(await until(() => froms(studio).has(1), 5000, 50)), `a phone through it is a phone (${t?.status} ${t?.json?.error || ''})`)
    c.close()

    const all = await page('/api/insights/you/computers?week=last')
    const D = all.json?.computers?.[0]
    ok(all.status === 200 && D?.name === 'Desk' && D.state === 'ok' && D.ms === H && D.projects[0].name === 'desk-site' && D.tools[0].kind === 'claude', `the other computer's agents, asked of it (${JSON.stringify(D).slice(0, 200)})`)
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
