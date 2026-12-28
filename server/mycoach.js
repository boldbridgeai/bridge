// Insights › Overview, Worth Trying: at most three suggestions from the week's numbers (mynumbers.js),
// by rules, no model: each has the number behind it and one thing that does something about it here. A
// rule with too little to go by, or whose button would do nothing on this computer, says nothing. They're
// about how the agents are set to work; none counts your hours or says how you did.
//
// Keep an Eye on This makes one your focus: its number when you began, and each week's since, whichever
// way it went. Only whole weeks are compared: begun in one that isn't (a new install's first), its first
// whole week is the number to go by. Not Now puts one away for four weeks. Remember This writes a
// pattern, or a focus you finished, down as one line, the one shown beside it: to a project's memory
// through To Keep, or to About You; one at a time, when you press it (insightsyou.js). (The page says
// all of this in its own words: Insights' coach.js.)
import * as insights from './insights.js'
import { figure } from './mynumbers.js'
import * as myweeks from './myweeks.js'

const { day, plusDays, placeName } = insights
const H = 3600000
const fail = (message, status = 400) => Object.assign(new Error(message), { status })
const AWAY_WEEKS = 4

// up: whether more of it is better. when(w, can): the week's numbers behind it, or null. act: the one
// thing its button does (can.*: whether it works here). Most worth doing first.
const answers = (w) => figure(w, 'answers') || 0
const full = (w) => w.you.kept === 'all'
export const RULES = [
  { id: 'waiting', up: false, act: (can) => (can.notify ? 'notifications' : can.access ? 'access' : null),
    when: (w) => (w.agents.waiting >= 2 * H && w.agents.asks >= 5 ? { asks: w.agents.asks } : null) },
  // (Told the same thing again and again in one project: a rule in its memory is given to every agent.)
  { id: 'stopped', up: false, act: (can, p) => (p && can.memoryOf?.(p.dir) ? 'rule' : null),
    when: (w) => (figure(w, 'stopped') >= 5 ? {} : null) },
  { id: 'open', up: false, act: (can) => (can.agents ? 'todos' : null),
    when: (w, can) => (can.open >= 3 ? {} : null) },
  { id: 'away', up: true, act: (can) => (can.routines ? 'routine' : null),
    when: (w) => (full(w) && w.you.min >= 120 && w.agents.ms >= 3 * H && w.away.ms < H ? { hours: figure(w, 'agents') } : null) },
  { id: 'together', up: true, act: (can) => (can.agents ? 'agent' : null),
    when: (w) => (w.agents.ms >= 5 * H && w.agents.sessions >= 3 && w.away.most === 1 ? { hours: figure(w, 'agents') } : null) },
  { id: 'answers', up: false, act: (can) => (can.access ? 'access' : null),
    when: (w) => (full(w) && answers(w) >= 25 ? {} : null) },
  { id: 'dictated', up: true, act: (can) => (can.dictation ? 'dictation' : null),
    when: (w) => { const long = Object.values(w.did || {}).reduce((n, x) => n + (x.long || 0), 0); return full(w) && w.dictated && !w.dictated.n && long >= 10 ? { long } : null } },
]
const ruleOf = (id) => RULES.find((r) => r.id === id) || null
// The number of a rule in a week; for open items, how many there are now (can.open) unless it's one of
// the weeks that are over that's asked for.
const valueOf = (r, w, can = null) => (r.id === 'open' && can ? can.open ?? null : figure(w, r.id))
// Whether a week is a whole one to compare with others: not the one the record began in.
const whole = (r, w) => r.id === 'open' || !w.you.since

// The week the suggestions go by: last week, unless nothing was in it.
export const basis = (b) => (b.last.agents.sessions || b.last.you.min ? b.last : b.now)

export function suggest(b, can, y, now = Date.now()) {
  const w = basis(b)
  const today = day(now)
  const out = []
  const acts = new Set()
  for (const r of RULES) {
    if (y.focus?.id === r.id || (y.away[r.id] && y.away[r.id] > today)) continue
    const s = candidate(r, b, w, can)
    // (Two with the same button are one thing to do.)
    if (!s || acts.has(s.act)) continue
    acts.add(s.act)
    out.push(s)
  }
  return out.slice(0, 3)
}
function candidate(r, b, w, can) {
  const why = r.when(w, can)
  const project = why && projectOf(r, w)
  const act = why && r.act(can, project)
  const value = why && valueOf(r, w, can)
  return act && value != null ? { id: r.id, value, act, up: r.up, ...why, week: w.from, last: w === b.last, project } : null
}
// The one project it's about, when most of it was there (its folder), else null: then it's about how
// you work.
function projectOf(r, w) {
  if (r.id === 'stopped') {
    const all = figure(w, 'stopped')
    const [[dir, n] = []] = Object.entries(w.done.places).filter(([k]) => k).map(([k, v]) => [k, v[4]]).sort((a, b) => b[1] - a[1])
    return dir && n >= 5 && n / all >= 0.6 ? { dir, name: placeName(dir), value: n } : null
  }
  if (r.id !== 'waiting' || !(w.agents.waiting > 0)) return null
  const [[dir, ms] = []] = Object.entries(w.agents.waitPlaces).filter(([k]) => k).sort((a, b) => b[1] - a[1])
  return dir && ms / w.agents.waiting >= 0.7 ? { dir, name: placeName(dir), value: Math.round((ms / H) * 10) / 10 } : null
}

// What you're working on: its number when you began, each week's since that's over, and this week's so
// far. better: the last of them against the first; null: nothing since yet, or the same. base null:
// it began in a week that wasn't whole, and no whole one is over yet.
export function progress(b, can, y) {
  const f = y.focus
  const r = f && ruleOf(f.id)
  if (!r) return null
  const over = b.past.some((w) => w.from === b.last.from) ? b.past : [...b.past, b.last]
  const all = over.filter((w) => (f.base == null ? w.from >= f.week : w.from > f.week) && whole(r, w)).map((w) => ({ from: w.from, value: valueOf(r, w) })).filter((x) => x.value != null)
  const first = f.base == null ? all.shift() : null
  const base = f.base ?? first?.value ?? null
  const weeks = all.slice(-12)
  const end = weeks.at(-1)
  const better = !end || end.value === base ? null : (end.value > base) === r.up
  return { id: f.id, at: f.at, base, up: r.up, act: r.id === 'stopped' ? null : r.act(can), weeks, now: valueOf(r, b.now, can), better, same: !!end && end.value === base, ...(first ? { began: first.from } : {}) }
}
// The first whole week of a focus begun in one that wasn't, once it's over: kept as its number.
export function settle(b, can, y) {
  const p = y.focus && y.focus.base == null && !y.why ? progress(b, can, y) : null
  if (!p?.began) return y
  try { return { ...y, ...myweeks.save({ focus: { ...y.focus, week: p.began, base: p.base } }) } } catch { return y }
}

// ---------- Yours to press ----------
export async function workOn(id, can, now = Date.now()) {
  const r = ruleOf(id)
  if (!r) throw fail('That suggestion isn\'t there any more', 404)
  const b = await myweeks.both(now, { open: can.open })
  const w = basis(b)
  const at = new Date(now).toISOString()
  // (This week so far, or the one the record began in, isn't a week to compare whole ones with.)
  if (r.id !== 'open' && (w === b.now || !whole(r, w))) return myweeks.save({ focus: { id: r.id, at, week: b.now.from, base: null } })
  const base = valueOf(r, w, can)
  if (base == null) throw fail('There\'s no number to begin from yet')
  return myweeks.save({ focus: { id: r.id, at, week: w.from, base } })
}
// Finished (kept, so it can be remembered) or stopped.
export async function endFocus({ done }, can, now = Date.now()) {
  const y = myweeks.yours()
  if (!y.focus) throw fail('You aren\'t working on anything here now', 404)
  if (!done) return myweeks.save({ focus: null })
  const p = progress(await myweeks.both(now, { open: can.open }), can, y)
  const last = p?.weeks.at(-1)?.value
  // (Nothing to say how it went by yet: put away, and nothing kept as finished.)
  const done2 = last == null ? y.done : [...y.done, { id: y.focus.id, at: y.focus.at, ended: new Date(now).toISOString(), base: p.base, last }].slice(-20)
  return myweeks.save({ focus: null, away: put(y, y.focus.id, now), done: done2 })
}
const put = (y, id, now) => ({ ...y.away, [id]: day(plusDays(new Date(now), AWAY_WEEKS * 7)) })
export function notNow(id, now = Date.now()) {
  if (!ruleOf(id)) throw fail('That suggestion isn\'t there any more', 404)
  return myweeks.save({ away: put(myweeks.yours(), id, now) })
}

// The line Remember This keeps, in English as memory is: only these words and the week's numbers.
export const LINES = {
  waiting: (v) => `Agents waited ${v} h for my answers in a week, so ask me early, and all at once.`,
  stopped: (v) => `I stopped agents or turned down what they asked ${v} times in a week: say what you're about to change before you do.`,
  open: (v) => `I had ${v} action items from meetings that no agent had: offer to take them on.`,
  away: (v) => `Agents did ${v} h of work in a week while I was away: suggest longer tasks to leave running.`,
  together: () => 'I mostly run one agent at a time: say when a task could be split between two.',
  answers: (v) => `I answered ${v} questions from agents in a week: ask only when it matters.`,
  dictated: () => 'I type long messages rather than dictate them.',
}
const FINISHED = {
  waiting: (a, b) => `I worked on answering agents sooner: they waited ${a} h a week for me when I began, and ${b} h by the end.`,
  stopped: (a, b) => `I worked on giving agents clearer rules: I stopped or turned them down ${a} times a week when I began, and ${b} by the end.`,
  open: (a, b) => `I worked on handing action items to agents: ${a} had no agent when I began, and ${b} by the end.`,
  away: (a, b) => `I worked on leaving agents work to do while I'm away: ${a} h a week when I began, and ${b} h by the end.`,
  together: (a, b) => `I worked on running agents side by side: ${a} h a week when I began, and ${b} h by the end.`,
  answers: (a, b) => `I worked on being asked less by agents: ${a} answers a week when I began, and ${b} by the end.`,
  dictated: (a, b) => `I worked on dictating instead of typing: ${a} words a week when I began, and ${b} by the end.`,
}
// A suggestion's line and where it goes: a project's memory when it's mostly that project's and it can
// have one (keepable(dir)), else About You. The one place it's worked out: shown beside Remember This, and
// what's kept is what was shown. -> { text, project } (project: { dir, name }, or null).
export function lineOf(s, keepable = () => true) {
  const p = s.project && keepable(s.project.dir) ? s.project : null
  if (p && s.id === 'stopped') return { text: `Agents here were stopped or turned down ${p.value} times in the week of ${s.week}: say what you're about to change before you do.`, project: { dir: p.dir, name: p.name } }
  return p ? { text: `Agents here waited ${p.value} h for answers in the week of ${s.week}: ask early, and all at once.`, project: { dir: p.dir, name: p.name } } : { text: LINES[s.id](s.value), project: null }
}
export const doneLine = (d) => ({ text: FINISHED[d.id](d.base, d.last), project: null })
// The line as it would be now, for one the page was shown before Bridge AI started again. done: the
// finished focus begun at that time; else that one suggestion, whichever others are shown beside it.
export async function lineFor({ id, done }, can, keepable, now = Date.now()) {
  const r = ruleOf(id)
  if (!r) throw fail('That isn\'t there any more', 404)
  if (done) {
    const d = myweeks.yours().done.find((x) => x.id === id && x.at === String(done))
    if (!d || d.last == null) throw fail('That isn\'t there any more', 404)
    return doneLine(d)
  }
  const b = await myweeks.both(now, { open: can.open })
  const s = candidate(r, b, basis(b), can)
  if (!s) throw fail('That isn\'t there any more', 404)
  return lineOf(s, keepable)
}
// A suggestion or finished focus that's in memory now, so it isn't offered twice.
export function remembered({ id, done }, now = Date.now()) {
  const y = myweeks.yours()
  if (done) return myweeks.save({ done: y.done.map((x) => (x.id === id && x.at === String(done) ? { ...x, kept: true } : x)) })
  return myweeks.save({ kept: { ...(y.kept || {}), [id]: day(now) } })
}

// For the write-up (insights.js digest): the last whole week and this one in numbers, and your focus.
export function digest(b, can, y) {
  const n = (w, name) => {
    const f = (k) => figure(w, k)
    const parts = [
      f('merged') && `${f('merged')} pull requests merged`, f('opened') && `${f('opened')} pull requests opened`, f('commits') && `${f('commits')} commits`,
      f('stopped') && `agents stopped or turned down ${f('stopped')} times`,
      f('you') != null && `${f('you')} h of theirs in Bridge AI`, `${f('agents')} agent hours, ${f('away')} h of them while they were away${w.away.longest ? ` (longest stretch ${Math.round((w.away.longest.ms / H) * 10) / 10} h)` : ''}`,
      `agents waited ${f('waiting')} h for them (${w.agents.asks} times)`, w.away.most && `${w.away.most} agents at once at most, ${w.away.typical} typically`,
      f('remote') != null && `${f('remote')} h from a phone or another computer`, f('answers') != null && `${f('answers')} questions answered`,
      w.dictated && `${w.dictated.words} words dictated`, w.meetings && `${f('meetings')} h of meetings`,
    ].filter(Boolean)
    return `${name} (${w.from} to ${w.to}): ${parts.join('; ')}.`
  }
  const p = progress(b, can, y)
  const FOCUS = { waiting: 'agents waiting less for their answers (hours a week)', stopped: 'agents needing to be stopped less (times a week)', open: 'action items from meetings with no agent (how many)', away: 'agents working while they\'re away (hours a week)', together: 'running agents side by side (hours a week)', answers: 'being asked less by agents (answers a week)', dictated: 'dictating instead of typing (words a week)' }
  return [
    'Their own time, as Bridge AI keeps it on their computer (numbers only):', n(b.last, 'Last week'), n(b.now, 'This week so far'),
    p && `What they're working on: ${FOCUS[p.id]}. ${p.base == null ? 'They began this week, so there\'s no whole week to go by yet' : `${p.base} when they began${p.weeks.length ? `, then ${p.weeks.map((x) => x.value).join(', ')}` : ', no full week since yet'}`}. Say how that's going, and don't suggest dropping it for something else.`,
  ].filter(Boolean)
}
