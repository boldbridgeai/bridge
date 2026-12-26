// Insights › You, kept over time: each week that's over, its totals in insights/weeks.json for good
// (numbers by day, project, space, tool, part and device: mynumbers.js week), as the logs they come
// from are only read for the last 30 to 45 days; and in insights/yours.json what you're working on (your
// focus, with its number when you began), the suggestions you put away, and how Time Saved is worked
// out. Both readable by you only, written whole or not at all, never sent anywhere.
//
// A week is kept once, from three hours after it ends (so a night that ran over is in it), however late:
// a computer that was off keeps the ones it missed when it's next on, as far back as the logs go. A
// week that's kept is never worked out again. Not while the record is off (mytime.js), nor a week from
// before you deleted it.
import fs from 'node:fs'
import { dataFile, writeFileAtomic, ensureDir } from './paths.js'
import * as insights from './insights.js'
import * as mytime from './mytime.js'
import * as numbers from './mynumbers.js'

const { day, mondayOf, plusDays } = insights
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

function read(file) {
  let text
  try { text = fs.readFileSync(file, 'utf8') } catch { return {} }
  try { const j = JSON.parse(text); if (plain(j)) return j } catch { /* below */ }
  // Can't be read: put aside, never written over.
  try { fs.renameSync(file, `${file}.unreadable`) } catch { /* next time */ }
  console.log(`Insights: ${file} couldn't be read, so it begins again (the file is kept beside it).`)
  return {}
}
function write(file, v) { ensureDir(dataFile('insights')); writeFileAtomic(file, JSON.stringify(v), { mode: 0o600 }) }

const good = (w) => plain(w) && plain(w.you) && plain(w.agents) && plain(w.away) && Number.isFinite(w.agents.ms) && Number.isFinite(w.away.ms) && plain(w.screens)
function kept() {
  const j = read(WEEKS())
  const weeks = Object.fromEntries(Object.entries(plain(j.weeks) ? j.weeks : {}).filter(([k, w]) => DATE.test(k) && good(w)))
  return { v: 1, begun: DATE.test(j.begun || '') ? j.begun : null, weeks }
}

// What a week is counted from, read once for however many weeks are asked for.
async function material(since) {
  const [sessions, spans, notes, dictated, screens, open] = await Promise.all([
    insights.sessionsFrom(since), from.spans(), from.notes(), from.dictated(since), from.screens(), from.open(),
  ])
  return { sessions, spans, notes, dictated, screens, open, mine: mytime.read() }
}

let keeping = null
// The weeks that are over and not kept yet, kept. -> how many were.
export function keep(now = Date.now()) {
  keeping ||= (async () => {
    if (!mytime.status().on) return 0
    const k = kept()
    const mon = mondayOf(now)
    const want = []
    for (let i = 1; i <= BACK; i++) {
      const m = plusDays(mon, -7 * i)
      if (plusDays(m, 7).getTime() + AFTER > now || k.weeks[day(m)] || (k.begun && day(plusDays(m, 7)) <= k.begun)) continue
      want.push(m)
    }
    if (!want.length) return 0
    const all = await material(want.at(-1).getTime())
    // (Read again: deleted, or turned off, while the logs were read.)
    const k2 = kept()
    if (!mytime.status().on || k2.begun !== k.begun) return 0
    let n = 0
    for (const m of want) if (!k2.weeks[day(m)]) { k2.weeks[day(m)] = numbers.week({ ...all, open: m === want[0] ? all.open : null }, m, now); n++ }
    // Weeks ahead of the clock (it was wrong for a while) go, unless most are: then it's wrong now.
    const keys = Object.keys(k2.weeks).sort()
    const ahead = keys.filter((x) => x > day(mon))
    if (ahead.length <= keys.length - ahead.length) for (const x of ahead) delete k2.weeks[x]
    for (const x of Object.keys(k2.weeks).sort().slice(0, -MOST)) delete k2.weeks[x]
    write(WEEKS(), k2)
    return n
  })().finally(() => { keeping = null })
  return keeping
}

// Last week and this one, and the kept weeks from the first with anything in it, oldest first.
export async function both(now = Date.now()) {
  await keep(now).catch((e) => console.log(`Insights: last week's totals couldn't be kept: ${e.message}`))
  const k = kept()
  const mon = mondayOf(now)
  const before = plusDays(mon, -7)
  const all = await material(before.getTime())
  const last = k.weeks[day(before)] || numbers.week(all, before, now)
  const past = Object.keys(k.weeks).filter((x) => x < day(mon)).sort().map((x) => k.weeks[x])
  const first = past.findIndex((w) => !numbers.empty(w))
  return { last, now: { ...numbers.week(all, mon, now), today: day(now) }, past: first < 0 ? [] : past.slice(first) }
}
// Just this computer's agents in a week, for another of yours to show beside its own (its names of
// projects and spaces, which it already shows of this one).
export const oneWeek = async (which, now = Date.now()) => { const b = await both(now); return which === 'now' ? b.now : b.last }

// Every week's totals, your focus and what you put away: gone, for good. Weeks that ended before now
// aren't worked out again from the logs.
export function clear(now = Date.now()) {
  write(WEEKS(), { v: 1, begun: day(now), weeks: {} })
  const y = yours()
  write(YOURS(), { how: y.how })
  for (const f of [WEEKS(), YOURS()]) fs.rmSync(`${f}.unreadable`, { force: true })
}

// ---------- What you're working on, and how Time Saved is worked out ----------
export function yours() {
  const j = read(YOURS())
  const f = plain(j.focus) && typeof j.focus.id === 'string' && Number.isFinite(j.focus.base) && DATE.test(j.focus.week || '') ? { id: j.focus.id, at: String(j.focus.at || ''), week: j.focus.week, base: j.focus.base } : null
  const until = Object.fromEntries(Object.entries(plain(j.away) ? j.away : {}).filter(([, d]) => DATE.test(d)).slice(-40))
  const done = (Array.isArray(j.done) ? j.done : []).filter((x) => plain(x) && typeof x.id === 'string' && Number.isFinite(x.base)).slice(-20)
  const memory = Object.fromEntries(Object.entries(plain(j.kept) ? j.kept : {}).filter(([, d]) => DATE.test(d)).slice(-40))
  return { how: numbers.howOf(j.how), focus: f, away: until, done, kept: memory }
}
export function save(change) { const y = { ...yours(), ...change }; write(YOURS(), y); return y }
