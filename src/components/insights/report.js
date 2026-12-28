import { t, locale } from '../../i18n/index.js'
import { says, ruleOf, listed, quiet } from './says.js'
import { num, shortDay } from './week.js'

// What Overview's report (Report.jsx) is made of, the same shape whether a model wrote it (server/report.js)
// or there's none yet and it's filled from the rules alone (fromRules): the findings (server/findings.js),
// what was worked on and what got done. A part with nothing true to say is left out.
//   glance: { working, hindering, quick, bigger }: { text, to: the section it leads to }
//   areas: [{ name, text, n, merged, meetings, cites }]    well: [{ title, text, cites }]
//   wrong: [{ title, text, f, examples: [{ cite, quote }], then: where what helps is }]
//   rules: [{ text, why, f }]   tries: [{ title, why, does, f }]   prompts: [{ title, text, dir, project, f }]
//   meets: [f, or { text, cites }]   cites: id -> { sid, kind, label, name, place, cwd, at } or { meeting, title, at }
// f: the finding it leans on, with what shows it.
export const SECTIONS = ['areas', 'well', 'wrong', 'rules', 'tries', 'prompts', 'meets']
const strip = (s) => String(s || '').replace(/[.!]+$/, '')
const GOOD = new Set(['overnight', 'handed'])
const RULED = new Set(['told', 'asked'])
const PROMPTED = { clash: (f) => (f.how === 'code' ? t('Split {file} up', { file: f.file }) : t('End the conflicts in {file}', { file: f.file })), wall: () => t('Put that error right for good'), start: (f) => t('Trim what {project} loads', { project: f.where.name }), long: () => t('Carry on in a new conversation') }
const isGood = (f) => GOOD.has(f.id) || (f.id === 'helped' && f.better)
const isRule = (f) => RULED.has(f.id) || (f.id === 'helped' && !f.better)

// Under a mistake, only what happened: what to do about it has a section of its own.
const what = (f) => (f.id === 'told' ? t('A new agent never hears what you told the last one, so each one has to be told again.') : says(f)?.so || says(f)?.why)
const stop = (s) => (/[.!?]”?$/.test(s) ? s : `${s}.`)
const cite = (r) => ({ [r.sid]: r })
const theirs = (names) => listed(names.map((x) => `“${x}”`))

function areaOf(p, done, earlier) {
  const d = done.find((x) => x.name === p.name)?.done || {}
  const few = p.n <= p.asked.length // (all of it: in the order it happened)
  const names = (few ? [...p.asked].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)) : p.asked).map((r) => strip(r.name))
  const text = few && names.length > 2 && !earlier ? t('You began with {first}, and went on to {list}.', { first: theirs(names.slice(0, 1)), list: theirs(names.slice(1)) })
    : few ? t('You asked for {list}.', { list: theirs(names) })
    : names.length > 1 ? t('What took the longest: {list}.', { list: theirs(names.slice(0, 3)) }) : null
  return { name: p.name, text, n: p.n, merged: d.merged || 0, commits: d.commits || 0, meetings: 0, cites: p.asked.map((r) => r.sid) }
}

// The four at the top, a sentence or two each.
function glanceOf({ areas, well, wrong, rules, tries, prompts }) {
  const merged = areas.filter((a) => a.merged)
  const commits = areas.filter((a) => a.commits)
  const of = (list) => listed(list.slice(0, 3).map((a) => a.name))
  const total = (list, k) => list.reduce((a, x) => a + x[k], 0)
  const did = merged.length ? (total(merged, 'merged') === 1 ? t('A pull request was merged in {projects}.', { projects: of(merged) }) : t('{n} pull requests were merged in {projects}.', { n: num(total(merged, 'merged')), projects: of(merged) }))
    : commits.length ? (total(commits, 'commits') === 1 ? t('There was a commit in {projects}.', { projects: of(commits) }) : t('There were {n} commits in {projects}.', { n: num(total(commits, 'commits')), projects: of(commits) }))
      : areas.length ? (areas[0].n === 1 ? t('You had a conversation with an agent in {project}.', { project: areas[0].name }) : t('You had {n} conversations with agents in {project}.', { n: num(areas[0].n), project: areas[0].name })) : null
  const quick = [
    rules[0] && (rules[0].f.id === 'asked' ? t('Answer “{q}” once as a rule, and no agent has to stop and ask it.', { q: rules[0].f.q }) : t('Save “{text}” as a rule, and every new agent has it from the start.', { text: strip(rules[0].text) })),
    tries.find((x) => x.f.id === 'room') && t('Let Bridge AI move the work over when a limit stops it.'),
  ].filter(Boolean)
  const big = prompts.find((x) => ['clash', 'start'].includes(x.f.id))?.f || tries.find((x) => x.f.id === 'overnight')?.f
  const bigger = !big ? null : big.id === 'clash' ? t('With {file} in smaller files, several agents could work in {project} at once without needing the same one.', { file: big.file, project: big.where.name })
    : big.id === 'start' ? t('Have an agent go through what {project} loads before every conversation, and keep only what\'s used.', { project: big.where.name })
      : t('Work that takes hours finished overnight before. Leave the next big piece running when you stop for the day.')
  const say = (xs, to) => { const text = xs.filter(Boolean).map(stop).join(' '); return text ? { text, to } : null }
  return {
    working: say([did, well[0]?.title], well.length ? 'well' : 'areas'),
    hindering: say(wrong.slice(0, 2).map((x) => x.title), 'wrong'),
    quick: say(quick, rules.length ? 'rules' : 'tries'),
    bigger: say([bigger], big?.id === 'overnight' ? 'tries' : 'prompts'),
  }
}

export function fromRules({ data, you }) {
  const list = (data?.list || []).filter((f) => says(f))
  const work = list.filter((f) => f.tab === 'work')
  const rules = work.filter(isRule).map((f) => ({ text: ruleOf(f), f, why: f.id === 'helped' ? t('It\'s saved already, and you\'ve said it {n} times since. Put another way, it may be easier to follow.', { n: f.after }) : f.id === 'asked' ? t('{n} agents stopped to ask it.', { n: f.n }) : t('You\'ve told {n} agents.', { n: f.n }) }))
  const tries = work.filter((f) => ['room', 'overnight'].includes(f.id)).map((f) => ({ f, title: f.id === 'room' ? t('Hand work over when a limit stops it') : t('Leave a big piece running tonight'), does: says(f).act, why: f.id === 'room' ? t('{free} had room every time {out} was stopped. With the handoff set up, the work goes on there by itself.', { free: f.free.name, out: f.out.name }) : says(f).why }))
  const prompts = work.filter((f) => PROMPTED[f.id]).map((f) => ({ f, title: PROMPTED[f.id](f), text: says(f).act.ask, dir: says(f).act.cwd, project: f.where?.name || f.one?.place || null })).slice(0, 3)
  const wrong = work.filter((f) => !isGood(f)).slice(0, 4).map((f) => ({ f, title: says(f).title, text: what(f), examples: (f.from || []).slice(0, 2).map((r) => ({ cite: r.sid })), then: isRule(f) ? 'rules' : PROMPTED[f.id] ? 'prompts' : 'tries' }))
  const well = work.filter(isGood).slice(0, 3).map((f) => ({ f, title: says(f).title, text: says(f).why, cites: [] }))
  const areas = (data?.work || []).map((p) => areaOf(p, you?.month?.projects || [], data.basis?.earlier))
  const cites = Object.assign({}, ...(data?.work || []).flatMap((p) => p.asked.map(cite)), ...work.flatMap((f) => (f.from || []).map(cite)))
  const out = { areas, well, wrong, rules, tries: tries.slice(0, 3), prompts, meets: list.filter((f) => f.tab === 'meetings').slice(0, 3), cites }
  // (Too little to go by: what will be here, and when.)
  return { ...out, glance: glanceOf(out), later: wrong.length ? null : quiet('work', data?.basis), n: { sessions: data?.basis?.sessions || 0, meetings: data?.basis?.meetings || 0 } }
}

// The findings one a model wrote leans on are kept with it (f, by "id:key"), as they were then.
export function fromModel(r) {
  const f = (x) => ({ ...x, f: r.findings?.[x.finding] || null })
  return { ...r, wrong: r.wrong.map(f), rules: r.rules.map(f), tries: r.tries.map(f), prompts: r.prompts.map(f), well: r.well.map(f), meets: r.meets.map((x) => ({ ...x, f: r.findings?.[x.finding] || null })) }
}

export const counted = (n) => [
  n.sessions === 1 ? t('1 conversation') : t('{n} conversations', { n: num(n.sessions) }),
  n.meetings > 0 && (n.meetings === 1 ? t('1 meeting') : t('{n} meetings', { n: num(n.meetings) })),
].filter(Boolean).join(t(' and '))
export const when = (at) => { const d = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5); return d <= 0 ? t('today') : d === 1 ? t('yesterday') : d < 7 ? new Date(at).toLocaleDateString(locale(), { weekday: 'long' }) : shortDay(at) }
