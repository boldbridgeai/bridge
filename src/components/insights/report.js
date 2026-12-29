import { t, locale } from '../../i18n/index.js'
import { says, ruleOf, listed, quiet } from './says.js'
import { num, shortDay } from './week.js'

// What Overview's report (Report.jsx) is made of, the same shape whether a model wrote it (server/report.js)
// or there's none yet and it's filled from the rules alone (fromRules): the findings (server/findings.js),
// what was worked on and what got done. A part with nothing true to say is left out.
//   glance: { working, hindering, quick, bigger }: { text, to: the section it leads to }
//   areas: [{ name, text, n, merged, meetings, cites }]    well: [{ title, text, cites }]
//   wrong: [{ title, text, more, f, examples: [{ cite, quote }], then: where what helps is }]
//   rules: [{ text, why, f, where, saved, i }]   tries: [{ title, why, does, f }]
//   prompts: [{ title, text, dir, project, f }]   (on those three, see: the point above that says why)
//   meets: [f]   cites: id -> { sid, kind, label, name, place, cwd, at } or { meeting, title, at }
// f: the finding it leans on, with what shows it. Wherever there's one, its own sentence and figures stand
// (says.js), whoever wrote the rest: a model adds an example (more), and no more.
// A point is made in full once, under Where Things Go Wrong or What Went Well. At a Glance has a line of it
// at most, and what to do about it only says what that does, with a way back to why.
export const SECTIONS = ['areas', 'well', 'wrong', 'rules', 'tries', 'prompts', 'meets']
const strip = (s) => String(s || '').replace(/[.!]+$/, '')
const GOOD = new Set(['overnight', 'handed'])
const RULED = new Set(['told', 'asked'])
const TRIED = {
  room: () => [t('Hand work over when a limit stops it'), t('The conversation goes on by itself in the next account or tool in line, with what it knew.')],
  overnight: (f) => [t('Leave a big piece running tonight'), f.where ? t('New Routine opens set for tonight, in {project}. You write what it should do.', { project: f.where.name }) : t('New Routine opens set for tonight. You write what it should do.')],
  long: (f) => [t('Carry on in a new conversation'), t('A new agent finds out where “{name}” got to and tells you what\'s left, without reading all of it again for every reply.', { name: strip(f.one.name) })],
}
const PROMPTED = {
  clash: (f) => (f.how === 'code' ? t('Split {file} up', { file: f.file }) : t('End the conflicts in {file}', { file: f.file })),
  wall: () => t('Put that error right for good'), start: (f) => t('Trim what {project} loads', { project: f.where.name }),
}
const isGood = (f) => GOOD.has(f.id) || (f.id === 'helped' && f.better)
const isRule = (f) => RULED.has(f.id) || (f.id === 'helped' && !f.better)

// ---------- What each finding is, in each part ----------
// Under a mistake, only what happened: what to do about it has a section of its own.
const what = (f) => (f.id === 'told' ? t('A new agent never hears what you told the last one, so each one has to be told again.') : says(f)?.so || says(f)?.why)
const wrongOf = (f) => ({ f, title: says(f).title, text: what(f), then: isRule(f) ? 'rules' : PROMPTED[f.id] ? 'prompts' : 'tries' })
const wellOf = (f) => ({ f, title: says(f).title, text: says(f).why, cites: [] })
const ruleFrom = (f) => ({ f, text: ruleOf(f), why: f.id === 'helped' ? t('It\'s saved already. Put another way, it may be easier to follow.') : f.id === 'asked' ? t('{n} agents stopped to ask it.', { n: f.n }) : t('You\'ve told {n} agents.', { n: f.n }) })
const tryOf = (f) => { const [title, why] = TRIED[f.id](f); return { f, title, why, does: says(f).act } }
const promptOf = (f) => ({ f, title: PROMPTED[f.id](f), text: says(f).act.ask, dir: says(f).act.cwd, project: f.where?.name || null })
// What helps leads back to the point it's for, where that's on the page.
const linked = (r) => {
  const see = (x) => { const w = r.wrong.find((y) => (x.f ? y.f && y.f.key === x.f.key && y.f.id === x.f.id : !y.f && y.examples.some((e) => (x.cites || []).includes(e.cite) || x.examples?.some((q) => q.cite === e.cite)))); return w ? { ...x, see: w.id } : x }
  const out = { ...r, rules: r.rules.map(see), tries: r.tries.map(see), prompts: r.prompts.map(see) }
  // (And one a model wrote, to what it says helps.)
  out.wrong = r.wrong.map((w) => (w.then ? w : { ...w, then: ['rules', 'prompts'].find((k) => out[k].some((x) => x.see === w.id)) || null }))
  return out
}

// ---------- At a glance ----------
const stop = (s) => (/[.!?]”?$/.test(s) ? s : `${s}.`)
const cite = (r) => ({ [r.sid]: r })
const theirs = (names) => listed(names.map((x) => `“${x}”`))
const QUICK = {
  asked: (f) => t('Answer “{q}” once as a rule, and no agent has to stop and ask it.', { q: f.q }),
  told: (f) => t('Save “{text}” as a rule, and every new agent has it from the start.', { text: strip(ruleOf(f)) }),
  helped: (f) => t('Put “{text}” another way: it\'s a rule already, and you still say it.', { text: strip(f.rule) }),
  room: () => t('Let Bridge AI move the work over when a limit stops it.'),
}
const BIGGER = {
  clash: (f) => t('With {file} in smaller files, several agents could work in {project} at once without needing the same one.', { file: f.file, project: f.where.name }),
  start: (f) => t('Have an agent go through what {project} loads before every conversation, and keep only what\'s used.', { project: f.where.name }),
  overnight: () => t('Work that takes hours finished overnight before. Leave the next big piece running when you stop for the day.'),
}
const idOf = (f) => `${f.id}:${f.key}`
function didIn(areas) {
  const merged = areas.filter((a) => a.merged)
  const commits = areas.filter((a) => a.commits)
  const of = (list) => listed(list.slice(0, 3).map((a) => a.name))
  const total = (list, k) => list.reduce((a, x) => a + x[k], 0)
  return merged.length ? (total(merged, 'merged') === 1 ? t('A pull request was merged in {projects}.', { projects: of(merged) }) : t('{n} pull requests were merged in {projects}.', { n: num(total(merged, 'merged')), projects: of(merged) }))
    : commits.length ? (total(commits, 'commits') === 1 ? t('There was a commit in {projects}.', { projects: of(commits) }) : t('There were {n} commits in {projects}.', { n: num(total(commits, 'commits')), projects: of(commits) }))
      : areas.length ? (areas[0].n === 1 ? t('You had a conversation with an agent in {project}.', { project: areas[0].name }) : t('You had {n} conversations with agents in {project}.', { n: num(areas[0].n), project: areas[0].name })) : null
}
// The four at the top, a sentence or two each, and a finding in one of them only. given: a model's, part by
// part, as sentences; what it has nothing for is filled in. did: what got done, where that isn't said.
function glanceOf(r, did, given = {}) {
  const used = new Set()
  const take = (f) => { if (!f || used.has(idOf(f))) return null; used.add(idOf(f)); return f }
  const lines = {}
  for (const k of ['hindering', 'working', 'quick', 'bigger']) {
    const own = { quick: QUICK, bigger: BIGGER }[k] || {}
    lines[k] = (given[k] || []).map((x) => { if (x.text) return x.text; const f = take(x.f); return f && (own[f.id] ? own[f.id](f) : says(f).title) }).filter(Boolean)
  }
  const all = [...r.wrong, ...r.tries, ...r.prompts, ...r.rules].map((x) => x.f).filter(Boolean)
  if (!lines.bigger.length) { const f = all.find((x) => BIGGER[x.id] && !used.has(idOf(x)) && (r.wrong.length > 1 || x.id === 'overnight')); if (f) { take(f); lines.bigger = [BIGGER[f.id](f)] } }
  if (!lines.quick.length) lines.quick = [r.rules.find((x) => x.f)?.f, r.tries.find((x) => x.f?.id === 'room')?.f].filter((f) => f && QUICK[f.id] && !used.has(idOf(f)) && r.wrong.some((w) => !w.f || (idOf(w.f) !== idOf(f) && !used.has(idOf(w.f))))).map((f) => { take(f); return QUICK[f.id](f) })
  if (!lines.hindering.length) lines.hindering = r.wrong.filter((w) => !w.f || !used.has(idOf(w.f))).slice(0, 2).map((w) => w.title)
  if (!lines.working.length) lines.working = [did, r.well.find((w) => !w.f || !used.has(idOf(w.f)))?.title].filter(Boolean)
  const say = (xs, to) => (xs.length ? { text: xs.map(stop).join(' '), to } : null)
  return {
    working: say(lines.working, r.well.length ? 'well' : 'areas'), hindering: say(lines.hindering, 'wrong'),
    quick: say(lines.quick, r.rules.length ? 'rules' : 'tries'), bigger: say(lines.bigger, r.prompts.length ? 'prompts' : r.tries.length ? 'tries' : 'wrong'),
  }
}

// ---------- From the rules alone ----------
function areaOf(p, done, earlier) {
  const d = done.find((x) => x.name === p.name)?.done || {}
  const few = p.n <= p.asked.length // (all of it: in the order it happened)
  const names = (few ? [...p.asked].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)) : p.asked).map((r) => strip(r.name))
  const text = few && names.length > 2 && !earlier ? t('You began with {first}, and went on to {list}.', { first: theirs(names.slice(0, 1)), list: theirs(names.slice(1)) })
    : few ? t('You asked for {list}.', { list: theirs(names) })
    : names.length > 1 ? t('What took the longest: {list}.', { list: theirs(names.slice(0, 3)) }) : null
  return { name: p.name, text, n: p.n, merged: d.merged || 0, commits: d.commits || 0, meetings: 0, cites: p.asked.map((r) => r.sid) }
}
// (The most conversations first, as their bars say.)
const areasOf = (data, you) => (data?.work || []).map((p) => areaOf(p, you?.month?.projects || [], data.basis?.earlier)).sort((x, y) => y.n - x.n)
const citesOf = (data) => Object.assign({}, ...(data?.work || []).flatMap((p) => p.asked.map(cite)))
// (Always as they are now: a to-do heard of since isn't one still waited for.)
const meetsOf = (data) => (data?.list || []).filter((f) => f.tab === 'meetings' && says(f)).slice(0, 3)
const withIds = (r) => ({ ...r, wrong: r.wrong.map((w, i) => ({ ...w, id: `wrong-${i + 1}` })) })

export function fromRules({ data, you }) {
  const list = (data?.list || []).filter((f) => says(f))
  const work = list.filter((f) => f.tab === 'work')
  const areas = areasOf(data, you)
  const r = linked(withIds({
    areas, well: work.filter(isGood).slice(0, 3).map(wellOf),
    wrong: work.filter((f) => !isGood(f)).slice(0, 4).map((f) => ({ ...wrongOf(f), examples: (f.from || []).slice(0, 2).map((x) => ({ cite: x.sid })) })),
    rules: work.filter(isRule).map(ruleFrom), tries: work.filter((f) => TRIED[f.id]).slice(0, 3).map(tryOf), prompts: work.filter((f) => PROMPTED[f.id]).slice(0, 3).map(promptOf),
    meets: meetsOf(data), cites: { ...citesOf(data), ...Object.assign({}, ...work.flatMap((f) => (f.from || []).map(cite))) },
  }))
  // (Too little to go by: what will be here, and when.)
  return { ...r, glance: glanceOf(r, didIn(areas)), later: r.wrong.length ? null : quiet('work', data?.basis), n: { sessions: data?.basis?.sessions || 0, meetings: data?.basis?.meetings || 0 } }
}

// ---------- As a model wrote it ----------
// The findings it leans on are kept with it (by "id:key"), as they were then.
export function fromModel(s, { data, you }) {
  const of = (x) => { const f = s.findings?.[x.finding]; return f && says(f) && !data?.away?.includes(x.finding) ? f : null }
  const each = (xs, make, mine = (x) => x) => (xs || []).flatMap((x) => { if (!x.finding) return [mine(x)]; const f = of(x); return f ? [make(f, x)] : [] })
  const areas = s.areas.length ? s.areas : areasOf(data, you)
  const r = linked(withIds({
    areas, well: each(s.well, wellOf),
    wrong: each(s.wrong, (f, x) => ({ ...wrongOf(f), more: x.text || null, examples: x.examples?.length ? x.examples : [] }), (x) => ({ ...x, examples: x.examples || [] })),
    rules: (s.rules || []).flatMap((x, i) => { const y = { i: x.k ?? i, saved: x.saved || null }; if (!x.finding) return [{ ...x, ...y }]; const f = of(x); return f ? [{ ...ruleFrom(f), ...y }] : [] }),
    tries: each(s.tries, (f) => tryOf(f)), prompts: each(s.prompts, (f, x) => (x.text ? { ...x, f } : promptOf(f))),
    meets: meetsOf(data), cites: { ...(s.areas.length ? {} : citesOf(data)), ...s.cites },
  }))
  const given = Object.fromEntries(Object.entries(s.glance || {}).map(([k, xs]) => [k, (xs || []).map((x) => (x.finding ? { f: of(x) } : x)).filter((x) => x.text || x.f)]))
  return { ...r, at: s.at, by: s.by, from: s.from, to: s.to, n: s.n, glance: glanceOf(r, didIn(s.areas.length ? [] : areas), given), later: null }
}

// (A model's: how many conversations it read, and of how many when there wasn't room for them all.)
const talked = (n) => (n === 1 ? t('1 conversation') : t('{n} conversations', { n: num(n) }))
export const counted = (n) => [
  n.of > 0 ? n.read > 0 && (n.read < n.of ? t('{read} of {n} conversations', { read: num(n.read), n: num(n.of) }) : talked(n.read)) : n.sessions > 0 && talked(n.sessions),
  n.meetings > 0 && (n.meetings === 1 ? t('1 meeting') : t('{n} meetings', { n: num(n.meetings) })),
].filter(Boolean).join(t(' and '))
export const when = (at) => { const d = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5); return d <= 0 ? t('today') : d === 1 ? t('yesterday') : d < 7 ? new Date(at).toLocaleDateString(locale(), { weekday: 'long' }) : shortDay(at) }
