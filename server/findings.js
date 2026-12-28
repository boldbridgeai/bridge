// Insights' findings: what's worth telling you from your own agents, limits and meetings, worked out here
// by rules, never by a model. A finding is something you didn't already know, says where it comes from (and
// opens it), and has a button that does something about it. Each rule says when there's enough to go by;
// one with too little says nothing, and most days most of them do. None counts your hours, compares you
// with anyone or claims a cause the numbers can't show: what's said is what happened.
//
// They go by the last 30 days, however long the numbers under them are asked for: what the agents' logs
// hold (insights.js, findread.js), and your meetings' notes (meetinsights.js). What you did about one is
// kept in insights/acted.json, so two weeks on it can say whether it made a difference (helped). Not Now
// puts one away for four weeks (myweeks.js away). The words are the page's (insights/findings.jsx).
import { dataFile } from './paths.js'
import fs from 'node:fs'
import { day, placeName, folderOf, labelOf } from './insights.js'
import { attributor, STEP_MS } from './usagesplit.js'
import * as accounts from './accounts.js'
import { writeFileAtomic } from './paths.js'

const H = 3600000
const DAY = 24 * H
const DAYS = 30
const sum = (xs) => xs.reduce((a, b) => a + b, 0)
const mid = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0 }
const clip = (s, n) => { const x = String(s || '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x }

// ---------- Alike ----------
const STOP = new Set('the a an and or of to in on at for with it is are be this that these those your you i we our us me my please just can could should so then also'.split(' '))
const wordsOf = (s) => new Set(String(s).toLowerCase().replace(/[’]/g, '\'').match(/[\p{L}\p{N}][\p{L}\p{N}'_./-]*/gu)?.map((w) => w.replace(/[._/'-]+$/, '')).filter((w) => w && !STOP.has(w)) || [])
// One said inside the other: "fix the invoice export", and "fix the invoice export before the audit".
const within = (a, b) => { const small = Math.min(a.size, b.size); if (small < 3) return false; let n = 0; for (const w of a) if (b.has(w)) n++; return n / small >= 0.8 }
const alike = (a, b) => { if (!a.size || !b.size) return 0; let n = 0; for (const w of a) if (b.has(w)) n++; return n / (a.size + b.size - n) }
// Things said alike, each with everything in it. at(x): its words.
function groups(list, textOf, least = 0.6) {
  const out = []
  for (const x of list) {
    const w = wordsOf(textOf(x))
    const g = out.find((k) => alike(k.w, w) >= least)
    if (g) g.items.push(x); else out.push({ w, items: [x] })
  }
  return out
}
// The way it's said most often, the shortest of them.
function commonest(texts) {
  const n = new Map()
  for (const s of texts) n.set(s, (n.get(s) || 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0]
}
const once = (list, key) => { const seen = new Set(); return list.filter((x) => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true }) }

// ---------- What they open ----------
// A conversation as a row: what it began with, which agent, where and when.
const row = (s, t) => ({ sid: s.sessionId, kind: s.kind, label: labelOf(s.kind), cwd: s.cwd, name: clip(s.prompts[0] || s.place, 90), place: s.place, at: new Date(t ?? s.end).toISOString() })
const rows = (list) => once([...list].sort((a, b) => b[1] - a[1]), ([s]) => s.sessionId).slice(0, 30).map(([s, t]) => row(s, t))
// Where it's about: the one folder most of them were in, or null.
function mainly(sessions) {
  const n = new Map()
  for (const s of sessions) { const p = s.dir; if (p) n.set(p, (n.get(p) || 0) + 1) }
  const [[dir, k] = []] = [...n].sort((a, b) => b[1] - a[1])
  return dir && k / sessions.length >= 0.7 ? { dir, name: placeName(dir) } : null
}
const between = (s, a, b) => { let n = 0; for (const [k, ms] of Object.entries(s.slots || {})) { const t = Number(k); if (t >= a && t <= b) n += ms } return n }

// ---------- The rules ----------
// Each: (x) -> a finding, or null. x: { sessions (the last 30 days', each with found), now, from, who, can, acted, rules }.

// What you've told agent after agent.
function told({ sessions, now, acted, rules }) {
  const all = sessions.flatMap((s) => (s.found?.said || []).map(([t, text]) => ({ t, text, s })))
  const best = groups(all, (x) => x.text).map((g) => {
    const by = once(g.items.sort((a, b) => a.t - b.t), (x) => x.s.sessionId)
    return { ...g, by, days: new Set(by.map((x) => day(x.t))).size, text: commonest(g.items.map((x) => x.text)) }
  }).filter((g) => g.by.length >= 5 && g.days >= 3 && now - g.by.at(-1).t < 10 * DAY && !known(acted, 'told', g.w) && !rules.some((r) => alike(wordsOf(r), g.w) >= 0.5))
    .sort((a, b) => b.by.length - a.by.length)[0]
  if (!best) return null
  const where = mainly(best.by.map((x) => x.s))
  return { id: 'told', key: keyOf(best.w), tab: 'work', weight: 60 + best.by.length, text: best.text, n: best.by.length, where, marks: best.by.map((x) => x.t), from: rows(best.by.map((x) => [x.s, x.t])) }
}

// The same question, and the same answer.
function asked({ sessions, acted }) {
  const all = sessions.flatMap((s) => (s.found?.asked || []).map(([t, q, a, ms]) => ({ t, q, a, ms: Math.min(ms, 12 * H), s })))
  const best = groups(all, (x) => x.q, 0.7).map((g) => {
    const by = once(g.items.sort((a, b) => a.t - b.t), (x) => x.s.sessionId)
    const a = commonest(by.map((x) => x.a))
    return { ...g, by, a, same: by.filter((x) => x.a === a).length, ms: sum(g.items.map((x) => x.ms)), q: commonest(g.items.map((x) => x.q)) }
  }).filter((g) => g.by.length >= 4 && g.same / g.by.length >= 0.8 && !known(acted, 'asked', g.w)).sort((a, b) => b.ms - a.ms)[0]
  if (!best) return null
  return { id: 'asked', key: keyOf(best.w), tab: 'work', weight: 62 + best.by.length, q: best.q, a: best.a, n: best.by.length, same: best.same, ms: best.ms, where: mainly(best.by.map((x) => x.s)), waits: best.by.map((x) => [x.t, x.ms, x.a === best.a]), from: rows(best.by.map((x) => [x.s, x.t])) }
}

// The file agents keep running into each other in.
function clash({ sessions }) {
  const all = sessions.flatMap((s) => (s.found?.clash || []).map(([t, file]) => ({ t, file, s })))
  if (all.length < 6) return null
  const by = new Map()
  for (const x of all) by.set(x.file, [...(by.get(x.file) || []), x])
  const files = [...by].map(([file, xs]) => ({ file, n: xs.length, marks: xs.map((x) => x.t).sort((a, b) => a - b), xs })).sort((a, b) => b.n - a.n)
  const top = files[0]
  const agents = new Set(top.xs.map((x) => x.s.sessionId)).size
  if (agents < 3 || top.n / all.length < 0.4) return null
  // How long from each until that agent's next commit, an hour at most: what sorting it out came to.
  const ms = sum(top.xs.map(({ t, s }) => {
    const at = Math.floor(t / STEP_MS)
    const next = Math.min(at + H / STEP_MS, ...Object.values(s.made?.c || {}).filter((b) => b >= at))
    return between(s, at, next)
  }))
  return { id: 'clash', key: top.file, tab: 'work', weight: 70 + top.n, file: top.file, n: top.n, rest: all.length - top.n, agents, ms, where: mainly(top.xs.map((x) => x.s)), files: files.slice(0, 4).map(({ file, n, marks }) => ({ file, n, marks })), from: rows(top.xs.map((x) => [x.s, x.t])) }
}

// The error that keeps stopping them.
function wall({ sessions, now, acted }) {
  const plain = (s) => s.toLowerCase().replace(/(?:\/[\w.@-]+)+/g, '/…').replace(/\d+/g, '#')
  const all = sessions.flatMap((s) => (s.found?.walls || []).map(([t, line]) => ({ t, line, s })))
  const by = new Map()
  for (const x of all) { const k = plain(x.line); by.set(k, [...(by.get(k) || []), x]) }
  const best = [...by].map(([k, xs]) => { const one = once(xs.sort((a, b) => a.t - b.t), (x) => x.s.sessionId); return { k, xs, one, days: new Set(one.map((x) => day(x.t))).size } })
    .filter((g) => g.one.length >= 5 && g.days >= 3 && now - g.one.at(-1).t < 7 * DAY && !known(acted, 'wall', wordsOf(g.k))).sort((a, b) => b.one.length - a.one.length)[0]
  if (!best) return null
  return { id: 'wall', key: best.k.slice(0, 80), tab: 'work', weight: 50 + best.one.length, line: best.one.at(-1).line, n: best.one.length, days: best.days, times: best.xs.length, where: mainly(best.one.map((x) => x.s)), marks: best.one.map((x) => x.t), from: rows(best.one.map((x) => [x.s, x.t])) }
}

// The conversations that use the most because they're long: every reply reads all of it again.
function long({ sessions, now }) {
  const all = sessions.filter((s) => s.tokens > 0 && s.found && Object.keys(s.found.ctx).length).map((s) => ({ s, replies: sum(Object.values(s.found.ctx).map((c) => c[0])), tokens: s.tokens }))
  if (all.length < 20) return null
  const big = all.filter((x) => x.s.found.packed.length >= 2)
  const rest = all.filter((x) => x.s.found.packed.length < 2)
  const total = sum(all.map((x) => x.tokens))
  if (!big.length || !rest.length || big.length > all.length / 3) return null
  const share = sum(big.map((x) => x.tokens)) / total
  const each = sum(big.map((x) => x.tokens)) / sum(big.map((x) => x.replies))
  const other = sum(rest.map((x) => x.tokens)) / sum(rest.map((x) => x.replies))
  if (share < 0.4 || each < 3 * other) return null
  const open = big.filter((x) => now - x.s.end < 2 * DAY).sort((a, b) => b.tokens - a.tokens)
  const one = (open[0] || big.sort((a, b) => b.tokens - a.tokens)[0])
  // The one drawn: what each reply read, in the order they came.
  let n = 0
  const line = Object.entries(one.s.found.ctx).map(([b, c]) => [Number(b), c]).sort((a, b) => a[0] - b[0]).map(([, [r, tokens]]) => { n += r; return [n, Math.round(tokens / r)] })
  const step = Math.max(1, Math.ceil(line.length / 240))
  return { id: 'long', key: 'long', tab: 'usage', weight: 60 + share * 40, n: big.length, rest: rest.length, share, each, other, packed: sum(big.map((x) => x.s.found.packed.length)), open: open.length, one: { ...row(one.s), replies: one.replies, packed: one.s.found.packed.length, dir: one.s.dir }, line: line.filter((_, i) => i % step === 0 || i === line.length - 1), from: rows(big.map((x) => [x.s, x.s.end])) }
}

// Stopped by a limit while another account or tool of yours had said nothing of one.
function room({ sessions, now, from, who, can }) {
  if (can.moves) return null // (it carries on by itself already)
  const of = (s, t) => (who[s.kind] ? who[s.kind](s.sessionId, Math.floor(t / STEP_MS) * STEP_MS) : null)
  const all = new Map() // account -> { stops, ms, days }
  const put = (id, kind) => { if (!all.has(id)) all.set(id, { id, kind, stops: [], ms: 0, slots: new Map() }); return all.get(id) }
  for (const s of sessions) {
    for (const [b, ms] of Object.entries(s.slots || {})) {
      const t = Number(b) * STEP_MS
      if (t < from) continue
      const id = who[s.kind] ? of(s, t) : s.kind
      if (!id || id === '?') continue
      const a = put(id, s.kind)
      a.ms += ms
      a.slots.set(Number(b), (a.slots.get(Number(b)) || 0) + ms)
    }
    for (const [t, which, until] of s.found?.limits || []) {
      const id = of(s, t)
      if (!id || id === '?' || t < from) continue
      put(id, s.kind).stops.push([t, Math.min(until || t + H, now), which])
    }
  }
  for (const a of all.values()) a.stops = a.stops.sort((x, y) => x[0] - y[0]).reduce((out, x) => { const l = out.at(-1); if (l && x[0] <= l[1]) l[1] = Math.max(l[1], x[1]); else out.push([...x]); return out }, [])
  const out = [...all.values()].filter((a) => a.stops.length >= 2).sort((a, b) => sum(b.stops.map((x) => x[1] - x[0])) - sum(a.stops.map((x) => x[1] - x[0])))[0]
  if (!out) return null
  const ms = sum(out.stops.map(([a, b]) => b - a))
  if (ms < 4 * H) return null
  const free = [...all.values()].filter((a) => a !== out && a.ms >= H && !a.stops.some(([x, y]) => out.stops.some(([p, q]) => x < q && y > p)))
    .sort((a, b) => (b.kind === out.kind) - (a.kind === out.kind) || b.ms - a.ms)[0]
  if (!free) return null
  // What all your agents did while it was stopped, and what they do in the same hours of the day when
  // it isn't: with as much done anyway, there's nothing to tell.
  const inStop = (t) => out.stops.some(([p, q]) => t >= p && t < q)
  const hourOf = (t) => new Date(t).getHours()
  const each = Array.from({ length: 24 }, () => ({ ms: 0, n: 0 }))
  let during = 0, usual = 0
  for (const a of all.values()) for (const [b, v] of a.slots) { const t = b * STEP_MS; if (inStop(t)) during += v; else each[hourOf(t)].ms += v }
  for (let t = from; t < now; t += H) if (!inStop(t)) each[hourOf(t)].n++
  for (const [p, q] of out.stops) for (let t = p; t < q; t += H) { const e = each[hourOf(t)]; usual += e.n ? (e.ms / e.n) * Math.min(1, (q - t) / H) : 0 }
  if (during > usual * 0.7) return null
  const name = (a) => (accounts.supports(a.kind) && a.id !== a.kind && [...all.values()].filter((x) => x.kind === a.kind).length > 1 ? accounts.nameOf(a.kind, a.id) : labelOf(a.kind))
  // Six hours at a time, over the days: how long its agents worked.
  const bins = (a) => { const n = Math.ceil((now - from) / (6 * H)); const o = Array(n).fill(0); for (const [b, v] of a.slots) { const i = Math.floor((b * STEP_MS - from) / (6 * H)); if (i >= 0 && i < n) o[i] += v } return o }
  const which = commonest(out.stops.map((x) => x[2] || ''))
  return { id: 'room', key: out.id, tab: 'usage', weight: 66 + Math.min(30, ms / H / 2), out: { name: name(out), bins: bins(out), stops: out.stops.map(([a, b]) => [a, b]) }, free: { name: name(free), bins: bins(free), never: !free.stops.length }, which: which || null, ms, times: out.stops.length, during, usual, span: [from, now] }
}

// What a project's agents carry from their first reply on.
function start({ sessions }) {
  const by = new Map()
  for (const s of sessions) {
    const f = s.found
    if (!s.dir || f?.start == null || s.forks) continue
    const p = by.get(s.dir) || { dir: s.dir, name: s.place, starts: [], replies: 0, tokens: 0, list: [] }
    p.starts.push(f.start); p.replies += sum(Object.values(f.ctx).map((c) => c[0])); p.tokens += s.tokens; p.list.push(s)
    by.set(s.dir, p)
  }
  const all = [...by.values()].filter((p) => p.starts.length >= 4 && p.replies).map((p) => ({ ...p, at: mid(p.starts), each: p.tokens / p.replies }))
  const top = all.filter((p) => p.starts.length >= 8).sort((a, b) => b.at - a.at)[0]
  const others = all.filter((p) => p !== top)
  if (!top || sum(others.map((p) => p.starts.length)) < 8) return null
  const other = mid(others.flatMap((p) => p.starts))
  if (top.at < 35000 || top.at < 1.8 * other) return null
  return { id: 'start', key: top.dir, tab: 'usage', weight: 72, where: { dir: top.dir, name: top.name }, n: top.starts.length, at: top.at, other, share: Math.min(1, top.at / top.each), projects: all.sort((a, b) => b.at - a.at).slice(0, 6).map((p) => ({ name: p.name, start: p.at, each: p.each, n: p.starts.length })), from: rows(top.list.map((s) => [s, s.end])) }
}

// The nights an agent worked on after you'd gone, and what was there by morning.
function overnight({ sessions, now, from, limited }) {
  if (limited) return null // (more of it would only bring a weekly limit sooner)
  const wrote = [...new Set(sessions.flatMap((s) => Object.keys(s.wrote || {}).map(Number)))].sort((a, b) => a - b)
  const nights = []
  for (let d = new Date(from); d.getTime() < now - DAY; d.setDate(d.getDate() + 1)) {
    const at = (h, plus = 0) => { const x = new Date(d); x.setDate(x.getDate() + plus); x.setHours(h, 0, 0, 0); return x.getTime() }
    const [dusk, late, dawn] = [at(16), at(4, 1), at(8, 1)]
    const last = wrote.filter((b) => b * STEP_MS >= dusk && b * STEP_MS < late).at(-1)
    if (last == null) continue
    const next = Math.min(dawn / STEP_MS, wrote.find((b) => b > last) ?? Infinity)
    let ms = 0, end = last
    const with_ = []
    for (const s of sessions) {
      let own = 0, to = last
      for (const [k, v] of Object.entries(s.slots || {})) { const b = Number(k); if (b > last && b < next) { own += v; if (b > to) to = b } }
      if (!own) continue
      with_.push([s, to * STEP_MS])
      if (own > ms) ms = own
      if (to > end) end = to
    }
    const pr = with_.some(([s]) => Object.values(s.made?.o || {}).some((b) => b > last && b < dawn / STEP_MS + 12))
    nights.push({ day: day(d.getTime()), last: last * STEP_MS, end: end * STEP_MS, ms, pr, with: with_ })
  }
  // Overnight: an hour and a half or more of it, and past 11 in the evening.
  const over = (x) => { const d = new Date(`${x.day}T23:00`); return x.ms >= 1.5 * H && x.end >= d.getTime() }
  for (const x of nights) x.over = over(x)
  const longOnes = nights.filter((x) => x.over)
  const rest = nights.filter((x) => !x.over)
  const good = longOnes.filter((x) => x.pr)
  if (longOnes.length < 2 || rest.length < 8 || good.length / longOnes.length < 2 / 3 || longOnes.length > nights.length / 2) return null
  return { id: 'overnight', key: 'overnight', tab: 'work', weight: 64, n: longOnes.length, good: good.length, rest: rest.length, usual: mid(rest.map((x) => x.end - x.last)), nights: nights.map(({ with: _, ...x }) => x), from: rows(longOnes.flatMap((x) => x.with.filter(([, t]) => t - x.last > H))) }
}

// ---------- Meetings ----------
const DONE_VERB = /^(?:fix|send|write|draft|publish|book|update|add|remove|ship|set up|decide|finish|share|move|call|email|ask|check|review|prepare|schedule|test|merge|clean|build|make|create|get|find|follow|put|turn|reply|look into|sort)/i
// (In days on the calendar: yesterday evening is a day ago.)
const midnight = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
const age = (t, now) => Math.round((midnight(now) - midnight(Date.parse(t))) / DAY)
const short = (m) => ({ id: m.id, title: m.title, at: m.start })
// The same thing to do, in one meeting of a series after another.
function again({ meetings, now }) {
  const by = new Map()
  for (const m of meetings) if (m.series) by.set(m.series, [...(by.get(m.series) || []), m])
  let best = null
  for (const list of by.values()) {
    const ms = list.sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
    const last = ms.at(-1)
    if (now - Date.parse(last.start) > 14 * DAY) continue
    for (const it of last.items) {
      if (it.done || it.handed) continue
      const w = wordsOf(it.text)
      // Counted back from the latest, one after another.
      const run = []
      for (const m of [...ms].reverse()) { const hit = m.items.find((x) => { const y = wordsOf(x.text); return [w, ...run.map((k) => wordsOf(k.text))].some((k) => alike(y, k) >= 0.5 || within(y, k)) }); if (!hit) break; run.unshift({ ...short(m), text: hit.text, key: hit.key }) }
      if (run.length < 3 || !(it.who || DONE_VERB.test(it.text))) continue
      if (!best || run.length > best.run.length) best = { it, run, series: last.title }
    }
  }
  return best && { id: 'again', key: `${best.series}:${best.it.key}`, tab: 'meetings', weight: 78 + best.run.length, text: best.it.text, who: best.it.who, yours: best.it.yours, series: best.series, n: best.run.length, run: best.run, days: age(best.run[0].at, now) }
}
// What you handed to an agent, and what you kept.
function handed({ meetings, now }) {
  const mine = once(meetings.flatMap((m) => m.items.filter((x) => x.yours).map((x) => ({ ...x, m }))), (x) => [...wordsOf(x.text)].sort().join(' ')).filter((x) => age(x.m.start, now) >= 5)
  const took = (x) => (x.doneAt ? Math.max(0, (Date.parse(x.doneAt) - Date.parse(x.m.start)) / DAY) : null)
  const a = mine.filter((x) => x.handed), b = mine.filter((x) => !x.handed)
  if (a.length < 5 || b.length < 5) return null
  const share = (l) => l.filter((x) => x.done).length / l.length
  if (share(a) - share(b) < 0.3) return null
  const dots = (l) => l.map((x) => ({ text: x.text, done: x.done, days: x.done ? took(x) : age(x.m.start, now), meeting: short(x.m) })).sort((p, q) => q.done - p.done || p.days - q.days)
  return { id: 'handed', key: 'handed', tab: 'meetings', weight: 74, a: { n: a.length, done: a.filter((x) => x.done).length, typical: mid(a.filter((x) => x.done).map(took)), dots: dots(a) }, b: { n: b.length, done: b.filter((x) => x.done).length, dots: dots(b) } }
}
// What someone said they'd do, that hasn't come up since.
function promised({ meetings, now }) {
  const all = []
  for (const m of meetings) for (const it of m.items) {
    if (it.yours || !it.who || it.done || age(m.start, now) < 10) continue
    const first = String(it.who).toLowerCase().split(/\s+/)[0]
    const w = wordsOf(it.text)
    const since = meetings.filter((x) => Date.parse(x.start) > Date.parse(m.start) && x.people.some((p) => p.toLowerCase().split(/[\s<@.]+/)[0] === first))
    if (since.length < 2 || since.some((x) => x.items.some((y) => alike(wordsOf(y.text), w) >= 0.4) || [...w].filter((k) => k.length > 3).filter((k) => x.words?.includes(k)).length >= 2)) continue
    all.push({ who: it.who, text: it.text, key: it.key, meeting: short(m), days: age(m.start, now), since: since.map(short) })
  }
  if (!all.length) return null
  const n = new Map()
  for (const x of all) n.set(x.who, [...(n.get(x.who) || []), x])
  const [who, list] = [...n].sort((a, b) => b[1].length - a[1].length || b[1][0].days - a[1][0].days)[0]
  return { id: 'promised', key: `${who}:${list[0].key}`, tab: 'meetings', weight: 60 + list.length, who, n: list.length, items: list.sort((a, b) => b.days - a.days).slice(0, 4) }
}
// Yours, said in a meeting, and nobody has it. met: since then, with someone it names, and nothing of it
// in the notes.
function yours({ meetings, now }) {
  const list = meetings.flatMap((m) => m.items.filter((x) => x.yours && !x.done && !x.handed && !x.reminder).map((x) => {
    const w = wordsOf(x.text)
    const met = meetings.filter((y) => Date.parse(y.start) > Date.parse(m.start) && y.people.some((p) => w.has(p.toLowerCase().split(/[\s<@.]+/)[0])) && !y.items.some((z) => alike(wordsOf(z.text), w) >= 0.4))
    return { text: x.text, key: x.key, meeting: short(m), days: age(m.start, now), met: met.length ? short(met.sort((a, b) => Date.parse(b.start) - Date.parse(a.start))[0]) : null }
  })).filter((x) => x.days >= 10).sort((a, b) => !!b.met - !!a.met || b.days - a.days)
  return list.length ? { id: 'yours', key: list[0].key, tab: 'meetings', weight: 30, n: list.length, items: list.slice(0, 3) } : null
}

// ---------- Whether it made a difference ----------
const SEEN = {
  told: (s) => (s.found?.said || []).map(([t, x]) => [t, x]), asked: (s) => (s.found?.asked || []).map(([t, q]) => [t, q]), wall: (s) => (s.found?.walls || []).map(([t, l]) => [t, l]),
}
function helped({ sessions, now, acted, from }) {
  for (const a of [...acted].reverse()) {
    const at = Date.parse(a.at)
    const since = now - at
    if (!SEEN[a.id] || since < 14 * DAY || since > 28 * DAY) continue
    const w = wordsOf(a.text)
    const hits = sessions.flatMap((s) => SEEN[a.id](s).filter(([, x]) => alike(wordsOf(x), w) >= 0.6).slice(0, 1).map(([t]) => [s, t])).sort((x, y) => x[1] - y[1])
    // The 30 days before you saved it: what was counted then (marks) and what the logs still have.
    const marks = [...new Set([...(a.marks || []), ...hits.map(([, t]) => t)])].sort((x, y) => x - y)
    const before = marks.filter((t) => t < at && t >= at - 30 * DAY).length
    const after = hits.filter(([, t]) => t >= at)
    const back = Math.max(from, at - since)
    const talks = (x, y) => sessions.filter((s) => s.start < y && s.end >= x).length
    if (before < 5 || talks(at, now) < talks(back, at) / 2) continue
    return { id: 'helped', key: `${a.id}:${a.key}`, tab: 'work', weight: 68, what: a.id, text: a.text, at: a.at, days: Math.round(since / DAY), before, after: after.length, better: after.length <= before / 3, where: a.where || null, marks: marks.filter((t) => t >= at - 30 * DAY), from: rows(after) }
  }
  return null
}

// ---------- All of them ----------
const ACTED = () => dataFile('insights', 'acted.json')
export function actedOn() { try { const j = JSON.parse(fs.readFileSync(ACTED(), 'utf8')); return Array.isArray(j?.list) ? j.list.filter((x) => x && typeof x.id === 'string' && typeof x.text === 'string') : [] } catch { return [] } }
export function noteActed(x) { writeFileAtomic(ACTED(), JSON.stringify({ v: 1, list: [...actedOn(), x].slice(-60) }), { mode: 0o600 }) }
const known = (acted, id, w) => acted.some((a) => a.id === id && alike(wordsOf(a.text), w) >= 0.6)
const keyOf = (w) => [...w].sort().join(' ').slice(0, 120)

const RULES = [told, asked, clash, wall, overnight, helped, long, room, start, again, handed, promised, yours]
// sessions: insights.js scan's; meetings: meetinsights.js forFindings, or null; can: what works here;
// rules: what your projects' memory has as rules, in words; away: put away until (myweeks.js).
export function find({ sessions, meetings = null, can = {}, rules = [], away = {}, now = Date.now() }) {
  const from = now - DAYS * DAY
  const mine = sessions.map((s) => ({ ...s, dir: folderOf(s.cwd), place: s.place || placeName(s.cwd) }))
  const who = Object.fromEntries(['claude', 'codex'].filter((k) => accounts.supports(k)).map((k) => [k, attributor(k)]))
  const limited = mine.some((s) => (s.found?.limits || []).some(([t, which]) => t >= from && /week/.test(which || '')))
  const x = { sessions: mine, meetings: (meetings || []).filter((m) => Date.parse(m.start) >= now - 60 * DAY), now, from, who, can, rules, acted: actedOn(), limited }
  const today = day(now)
  const list = []
  for (const rule of RULES) {
    try {
      const f = rule(x)
      if (f && !(away[`${f.id}:${f.key}`] > today)) list.push(f)
    } catch (e) { console.log(`Insights: a finding (${rule.name}) couldn't be worked out: ${e.message}`) }
  }
  // (An item that keeps coming back says what yours would, better.)
  const some = list.some((f) => f.id === 'again' || f.id === 'handed')
  return {
    list: list.filter((f) => !(f.id === 'yours' && some)).sort((a, b) => b.weight - a.weight),
    basis: { sessions: mine.length, days: new Set(mine.flatMap((s) => Object.keys(s.days || {}))).size, meetings: meetings ? x.meetings.length : null, from: day(from), to: today },
  }
}
