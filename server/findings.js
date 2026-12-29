// Insights' findings: what's worth telling you from your own agents, limits and meetings, worked out here
// by rules, never by a model. A finding is something you didn't already know, says where it comes from (and
// opens it), and has a button that does something about it. Each rule says when there's enough to go by;
// one with too little says nothing, and most days most of them do. None counts your hours, compares you
// with anyone or claims a cause the numbers can't show: what's said is what happened.
//
// They go by the last 30 days, however long the numbers under them are asked for: what the agents' logs
// hold (insights.js, findread.js), and your meetings' notes (meetinsights.js). What you did about one is
// kept in insights/acted.json, so two weeks on it can say whether it made a difference (helped). Not Now
// puts one away for four weeks (myweeks.js away). The words are the page's (insights/says.js).
//
// A rule with nothing to tell says why, in numbers alone (no): kept beside what was found, for
// scripts/insights-why.mjs, so a page with little on it can be looked into without reading a word of yours.
//
// What was found last is in insights/findings.json, which the page opens on, and is worked out again
// behind it (insightsyou.js). It has words of yours in it, so it goes with the record of your time:
// turned off or deleted, this is too (forget).
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { dataFile, ensureDir, writeFileAtomic } from './paths.js'
import { day, placeName, folderOf, labelOf } from './insights.js'
import { attributor, STEP_MS } from './usagesplit.js'
import * as accounts from './accounts.js'
import { plain } from './findread.js'
import { says, answers } from './written.js'
import { MAIN } from './sides.js'
import { leaves, loosens, notToTell } from './reportabout.js'

const H = 3600000
const DAY = 24 * H
const DAYS = 30
const sum = (xs) => xs.reduce((a, b) => a + b, 0)
const most = (xs) => xs.reduce((a, b) => Math.max(a, b), 0)
const mid = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0 }
const clip = (s, n) => { const x = String(s || '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x }
// Nothing to tell, and why: a sentence for whoever looks into it, with numbers and no word of yours.
const no = (why) => ({ no: why })

// ---------- Alike ----------
const STOP = new Set('the a an and or of to in on at for with it is are be this that these those your you i we our us me my please just can could should so then also'.split(' '))
let seenWords = new Map() // (each looked at once, for as long as one look takes: find)
const wordsOf = (s) => {
  let w = seenWords.get(s)
  if (!w) seenWords.set(s, w = new Set(String(s).toLowerCase().replace(/[’]/g, '\'').match(/[\p{L}\p{N}][\p{L}\p{N}'_./-]*/gu)?.map((x) => x.replace(/[._/'-]+$/, '')).filter((x) => x && !STOP.has(x)) || []))
  return w
}
const both = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n }
// One said inside the other: "fix the invoice export", and "fix the invoice export before the audit".
const within = (a, b) => { const small = Math.min(a.size, b.size); return small >= 3 && both(a, b) / small >= 0.8 }
const alike = (a, b) => { if (!a.size || !b.size) return 0; const n = both(a, b); return n / (a.size + b.size - n) }
// Things said alike, each with everything in it.
function groups(list, textOf, least = 0.6) {
  const out = []
  const having = new Map() // word -> the groups with it: only one that shares a word can be alike
  for (const x of list) {
    const w = wordsOf(textOf(x))
    const n = new Map()
    for (const k of w) for (const g of having.get(k) || []) n.set(g, (n.get(g) || 0) + 1)
    let in_ = null
    for (const [g, k] of n) if (k / (g.w.size + w.size - k) >= least && (!in_ || g.at < in_.at)) in_ = g
    if (in_) { in_.items.push(x); continue }
    const g = { w, items: [x], at: out.length }
    out.push(g)
    for (const k of w) { if (!having.has(k)) having.set(k, []); having.get(k).push(g) }
  }
  return out
}
// The way it's said most often, the shortest of them.
function commonest(texts) {
  const n = new Map()
  for (const s of texts) n.set(s, (n.get(s) || 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1] || String(a[0]).length - String(b[0]).length)[0][0]
}
const once = (list, key) => { const seen = new Set(); return list.filter((x) => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true }) }
// What the conversations were about, a project at a time, the busiest first: how many, how long the agents
// worked, the pull requests and the six that took the longest (named by what they began with, for those
// begun since the record of your time was last deleted: from).
function workOf(mine, from = 0) {
  const by = new Map()
  for (const s of mine) { const k = s.dir || s.place; if (!by.has(k)) by.set(k, []); by.get(k).push(s) }
  return [...by.values()].map((list) => {
    const long = [...list].sort((a, b) => (b.active || 0) - (a.active || 0))
    return { name: list[0].place, dir: list[0].dir || null, n: list.length, ms: sum(list.map((s) => s.active || 0)), asked: once(long.filter((s) => s.prompts?.[0] && (s.start || s.end) >= from), (s) => clip(plain(s.prompts[0]), 90).toLowerCase()).slice(0, 6).map((s) => row(s)) }
  }).filter((p) => p.name).sort((a, b) => b.ms - a.ms).slice(0, 6)
}
// What it's known by, for Not Now and the page: a fingerprint, so none of its words are kept with that.
const keyOf = (x) => crypto.createHash('sha1').update(typeof x === 'string' ? x : [...x].sort().join(' ')).digest('hex').slice(0, 12)

// ---------- What they open ----------
// A conversation as a row: what it began with, which agent, where and when.
// (file: its log, never given out: noFiles. Whether it's still there says whether this may be shown.)
const row = (s, t) => ({ ...(s.file ? { file: s.file } : {}), sid: s.sessionId, kind: s.kind, label: labelOf(s.kind), cwd: s.cwd, name: clip(plain(s.prompts[0]) || s.place, 90), place: s.place, at: new Date(t ?? s.end).toISOString() })
export const noFiles = (x) => (Array.isArray(x) ? x.map(noFiles) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([k]) => !(k === 'file' && x.sid)).map(([k, v]) => [k, noFiles(v)])) : x)
const rows = (list) => once([...list].sort((a, b) => b[1] - a[1]), ([s]) => s.sessionId).slice(0, 30).map(([s, t]) => row(s, t))
// Where it's about: the one folder most of them were in, or null.
function mainly(sessions, least = 0.7) {
  const n = new Map()
  for (const s of sessions) { const p = s.dir; if (p) n.set(p, (n.get(p) || 0) + 1) }
  const [[dir, k] = []] = [...n].sort((a, b) => b[1] - a[1])
  return dir && k / sessions.length >= least ? { dir, name: placeName(dir) } : null
}
const between = (s, a, b) => { let n = 0; for (const [k, ms] of Object.entries(s.slots || {})) { const t = Number(k); if (t >= a && t <= b) n += ms } return n }

// ---------- The rules ----------
// Each: (x) -> a finding, or no(why). x: { sessions (the last 30 days', each with found), meetings, now,
// from, who, can, acted, limited, words: whether what was said is kept; reads(dir): what an agent there
// already reads, as sentences (written.js), or null when that can't be looked at; rule(acted): a rule saved
// from here as it stands now, or null once it's gone; project(dir): whether it's one of your projects, or
// null when it can't be one (your home folder, a chat) }.
const OFF = 'the record of your time is off, so what was said isn\'t kept'
// Where a rule would go: the memory of the project it's about; for one said all over, About You when your
// agents are given that (can.shares), else the memory of each project it was said in, six at most. Only
// where it isn't written already. there(sentences): whether they say it. -> { where } or { places }
// (neither: About You), or { no: 'there' | 'unread' | 'nowhere' }.
async function goes(sessions, there, { reads, project, can }) {
  const one = mainly(sessions)
  const at = one ? [one] : once(sessions.map((s) => ({ dir: s.dir, name: placeName(s.dir) })), (x) => x.dir)
  const could = at.filter((x) => x.dir && project(x.dir) !== null)
  if ((!one && can.shares) || !could.length) {
    if (!can.shares) return { no: 'nowhere' }
    const list = await reads(null)
    return there(list || []) ? { no: 'there' } : {}
  }
  const open = []
  let unread = 0
  for (const x of could.slice(0, 6)) {
    const list = await reads(x.dir)
    if (!list) unread++
    else if (!there(list)) open.push({ ...x, known: project(x.dir) === true })
  }
  if (!open.length) return { no: unread ? 'unread' : 'there' }
  return open.length === 1 ? { where: open[0] } : { places: open }
}
const left = (n) => `${n.there} in the project's instructions or memory already, ${n.unread} where those can't be looked at, ${n.nowhere} with no project to keep it in`

// What you've told agent after agent.
async function told(x) {
  const { sessions, now, acted, words } = x
  if (!words) return no(OFF)
  // (None that would let agents do more by themselves, or send something somewhere, however often it was said:
  // that's for you to set.)
  const all = sessions.flatMap((s) => (s.found?.said || []).filter(([, text]) => !notToTell(text)).map(([t, text]) => ({ t, text, s })))
  if (!all.length) return no('0 sentences of yours read as a standing rule')
  const each = groups(all, (x) => x.text).map((g) => {
    const by = once(g.items.sort((a, b) => a.t - b.t), (x) => x.s.sessionId)
    return { ...g, by, days: new Set(by.map((x) => day(x.t))).size }
  })
  const often = each.filter((g) => g.by.length >= 5 && g.days >= 3)
  if (!often.length) return no(`${all.length} sentences read as a rule; the one said most was in ${most(each.map((g) => g.by.length))} conversations (5 on 3 days needed)`)
  const late = often.filter((g) => now - g.by.at(-1).t < 10 * DAY)
  if (!late.length) return no(`${often.length} said in 5 conversations or more, none in the last 10 days`)
  const open = late.filter((g) => !done(acted, 'told', g.w)).sort((a, b) => b.by.length - a.by.length)
  if (!open.length) return no(`${late.length} said often enough, all saved as a rule from here already`)
  const n = { there: 0, unread: 0, nowhere: 0 }
  for (const g of open.slice(0, 12)) {
    const text = commonest(g.items.map((i) => i.text))
    const to = await goes(g.by.map((i) => i.s), (list) => says(list, text), x)
    if (to.no) { n[to.no]++; continue }
    return { id: 'told', key: keyOf(g.w), tab: 'work', weight: 60 + g.by.length, text, n: g.by.length, ...to, marks: g.by.map((i) => i.t), from: rows(g.by.map((i) => [i.s, i.t])) }
  }
  return no(`${open.length} said often enough: ${left(n)}`)
}

// The same question, and the same answer. (Not one asking whether it may: a rule of the answer would have
// it do that without asking. Nor one about sending something somewhere.)
const MAY = /\b(?:push|merge|deploy|publish|release|delete|remove|erase|overwrite|reset|drop|install|approv\w*|allow\w*|permission|permit\w*|access|force|send|trust)\b/i
const YES = /^\W*(?:yes|yep|yeah|y|ok(?:ay)?|sure|allow\w*|approv\w*|accept\w*|always|go ahead|proceed|do it|confirm\w*|continue)\b/i
const letsIt = (q, a) => notToTell(a) || leaves(q) || (YES.test(a) && (MAY.test(q) || loosens(q)))
async function asked(x) {
  const { sessions, acted, words } = x
  if (!words) return no(OFF)
  const all = sessions.flatMap((s) => (s.found?.asked || []).filter(([, q, a]) => !letsIt(q, a)).map(([t, q, a, ms]) => ({ t, q, a, ms: Math.min(ms, 12 * H), s })))
  if (!all.length) return no('0 questions asked and answered in the logs')
  const each = groups(all, (x) => x.q, 0.7).map((g) => {
    const by = once(g.items.sort((a, b) => a.t - b.t), (x) => x.s.sessionId)
    const a = commonest(by.map((x) => x.a))
    return { ...g, by, a, same: by.filter((x) => x.a === a).length, ms: sum(g.items.map((x) => x.ms)) }
  })
  const often = each.filter((g) => g.by.length >= 4)
  if (!often.length) return no(`${all.length} questions; the one asked most was in ${most(each.map((g) => g.by.length))} conversations (4 needed)`)
  const same = often.filter((g) => g.same / g.by.length >= 0.8)
  if (!same.length) return no(`${often.length} asked 4 times or more, the same answer at most ${Math.round(100 * most(often.map((g) => g.same / g.by.length)))}% of the time (80% needed)`)
  const open = same.filter((g) => !done(acted, 'asked', g.w)).sort((a, b) => b.ms - a.ms)
  if (!open.length) return no(`${same.length} answered the same each time, all saved as a rule from here already`)
  const n = { there: 0, unread: 0, nowhere: 0 }
  for (const g of open.slice(0, 12)) {
    const q = commonest(g.items.map((i) => i.q))
    const to = await goes(g.by.map((i) => i.s), (list) => answers(list, q, g.a), x)
    if (to.no) { n[to.no]++; continue }
    return { id: 'asked', key: keyOf(g.w), tab: 'work', weight: 62 + g.by.length, q, a: g.a, n: g.by.length, same: g.same, ms: g.ms, ...to, waits: g.by.map((i) => [i.t, i.ms, i.a === g.a]), from: rows(g.by.map((i) => [i.s, i.t])) }
  }
  return no(`${open.length} answered the same each time: ${left(n)}`)
}

// The file agents keep running into each other in, in one project. how: what would help there: code can be
// split; one a tool makes can be made again; anything else can be kept another way. One that only lists what
// the project needs can't be any of those, so there's nothing to tell of it.
const MADE = /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|composer\.lock|gemfile\.lock|cargo\.lock|poetry\.lock|uv\.lock|pipfile\.lock|podfile\.lock|packages\.lock\.json|go\.sum|flake\.lock)$|\.(?:snap|min\.js|min\.css|map)$/i
const NEEDS = /(?:^|\/)(?:package\.json|cargo\.toml|go\.mod|pyproject\.toml|requirements[^/]*\.txt|gemfile|podfile|pom\.xml|build\.gradle(?:\.kts)?|composer\.json|version(?:\.txt)?|\.gitignore)$/i
const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|py|rb|go|rs|java|kts?|swift|mm?|cc?|cpp|cxx|hh?|hpp|cs|php|scala|ex|exs|erl|hs|lua|dart|sh|sql|css|scss|sass|less|html?|ipynb|tf|proto|graphql)$/i
const helpFor = (file) => (NEEDS.test(file) ? null : MADE.test(file) ? 'made' : CODE.test(file) ? 'code' : 'other')
function clash({ sessions, words }) {
  if (!words) return no(OFF)
  const at = new Map() // (a file's name says which it is only within its project)
  let n = 0
  for (const s of sessions) for (const [t, file] of s.found?.clash || []) { n++; if (s.dir) at.set(s.dir, [...(at.get(s.dir) || []), { t, file, s }]) }
  if (n < 6) return no(`${n} merge conflicts (6 needed)`)
  let best = null, near = [0, 0, 0]
  for (const [dir, all] of at) {
    const by = new Map()
    for (const x of all) by.set(x.file, [...(by.get(x.file) || []), x])
    const files = [...by].map(([file, xs]) => ({ file, n: xs.length, marks: xs.map((x) => x.t).sort((a, b) => a - b), xs })).sort((a, b) => b.n - a.n)
    const top = files.find((f) => helpFor(f.file))
    if (!top) continue
    const agents = new Set(top.xs.map((x) => x.s.sessionId)).size
    if (top.n > near[0]) near = [top.n, all.length, agents]
    if (all.length >= 6 && agents >= 3 && top.n / all.length >= 0.4 && (!best || top.n > best.top.n)) best = { dir, all, files, top, agents }
  }
  if (!best) return no(`${n} merge conflicts in ${at.size} projects; the most in one file that something can be done about: ${near[0]} of its project's ${near[1]}, by ${near[2]} agents (6 in a project, 40% and 3 agents needed)`)
  const { dir, all, files, top, agents } = best
  // How long from each until that agent's next commit, an hour at most: what sorting it out came to.
  const ms = sum(top.xs.map(({ t, s }) => {
    const from = Math.floor(t / STEP_MS)
    const next = Math.min(from + H / STEP_MS, ...Object.values(s.made?.c || {}).filter((b) => b >= from))
    return between(s, from, next)
  }))
  return { id: 'clash', key: keyOf(`${dir}:${top.file}`), tab: 'work', weight: 70 + top.n, file: top.file, how: helpFor(top.file), n: top.n, rest: all.length - top.n, agents, ms, where: { dir, name: placeName(dir) }, files: [top, ...files.filter((f) => f !== top)].slice(0, 4).map(({ file, n: k, marks }) => ({ file, n: k, marks })), from: rows(top.xs.map((x) => [x.s, x.t])) }
}

// The error that keeps stopping them.
function wall({ sessions, now, words }) {
  if (!words) return no(OFF)
  const same = (s) => s.toLowerCase().replace(/(?:\/[\w.@-]+)+/g, '/…').replace(/\d+/g, '#')
  const all = sessions.flatMap((s) => (s.found?.walls || []).map(([t, line]) => ({ t, line, s })))
  if (!all.length) return no('0 errors of the computer\'s or the project\'s')
  const by = new Map()
  for (const x of all) { const k = same(x.line); by.set(k, [...(by.get(k) || []), x]) }
  const each = [...by].map(([k, xs]) => { const one = once(xs.sort((a, b) => a.t - b.t), (x) => x.s.sessionId); return { k, xs, one, days: new Set(one.map((x) => day(x.t))).size } })
  const often = each.filter((g) => g.one.length >= 5 && g.days >= 3)
  if (!often.length) return no(`${all.length} errors; the one met most was in ${most(each.map((g) => g.one.length))} conversations (5 on 3 days needed)`)
  const best = often.filter((g) => now - g.one.at(-1).t < 7 * DAY).sort((a, b) => b.one.length - a.one.length)[0]
  if (!best) return no(`${often.length} met in 5 conversations or more, none in the last 7 days`)
  return { id: 'wall', key: keyOf(best.k), tab: 'work', weight: 50 + best.one.length, line: best.one.at(-1).line, n: best.one.length, days: best.days, times: best.xs.length, where: mainly(best.one.map((x) => x.s)), marks: best.one.map((x) => x.t), from: rows(best.one.map((x) => [x.s, x.t])) }
}

// The conversations that use the most because they're long: every reply reads all of it again. Compacted
// twice or more, and each reply three times what one is elsewhere: one compacted often that stays small (a
// model with little room, or compacted early by hand) costs no more than the rest, so it's one of those.
function long({ sessions, now }) {
  const all = sessions.filter((s) => s.tokens > 0 && s.found && Object.keys(s.found.ctx).length).map((s) => { const replies = sum(Object.values(s.found.ctx).map((c) => c[0])); return { s, replies, tokens: s.tokens, each: s.tokens / replies } })
  if (all.length < 20) return no(`${all.length} conversations with tokens (20 needed)`)
  const often = all.filter((x) => x.s.found.packed.length >= 2)
  const seldom = all.filter((x) => x.s.found.packed.length < 2)
  const per = (l) => sum(l.map((x) => x.tokens)) / sum(l.map((x) => x.replies))
  if (!often.length || !seldom.length) return no(`${often.length} of ${all.length} conversations compacted twice or more`)
  const big = often.filter((x) => x.each >= 3 * per(seldom))
  if (!big.length || big.length > all.length / 3) return no(`${often.length} of ${all.length} conversations compacted twice or more; in ${big.length} a reply read 3 times what one does in the rest (1 to a third of all needed)`)
  const rest = all.filter((x) => !big.includes(x))
  const share = sum(big.map((x) => x.tokens)) / sum(all.map((x) => x.tokens))
  const each = per(big)
  const other = per(rest)
  if (share < 0.4 || each < 3 * other) return no(`${big.length} long conversations used ${Math.round(share * 100)}% of the tokens (40% needed), ${(each / other).toFixed(1)} times as much a reply (3 needed)`)
  const open = big.filter((x) => now - x.s.end < 2 * DAY).sort((a, b) => b.tokens - a.tokens)
  const one = open[0] || [...big].sort((a, b) => b.tokens - a.tokens)[0]
  // The one drawn: what each reply read, in the order they came.
  let n = 0
  const line = Object.entries(one.s.found.ctx).map(([b, c]) => [Number(b), c]).sort((a, b) => a[0] - b[0]).map(([, [r, tokens]]) => { n += r; return [n, Math.round(tokens / r)] })
  const step = Math.max(1, Math.ceil(line.length / 240))
  return { id: 'long', key: 'long', tab: 'work', weight: 60 + share * 40, n: big.length, rest: rest.length, share, each, other, packed: sum(big.map((x) => x.s.found.packed.length)), open: open.length, one: { ...row(one.s), replies: one.replies, packed: one.s.found.packed.length, dir: one.s.dir }, line: line.filter((_, i) => i % step === 0 || i === line.length - 1), from: rows(big.map((x) => [x.s, x.s.end])) }
}

// Stopped by a limit while another account or tool of yours, at work in the same 30 days, never hit one.
function room({ sessions, now, from, who, can }) {
  if (can.moves) return no('the handoff is on, so work moves over by itself')
  const of = (s, t) => (who[s.kind] ? who[s.kind](s.sessionId, Math.floor(t / STEP_MS) * STEP_MS) : null)
  const all = new Map() // account -> { stops, ms, slots }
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
  const long_ = (a) => sum(a.stops.map(([p, q]) => q - p))
  const stopped = [...all.values()].filter((a) => a.stops.length >= 2).sort((a, b) => long_(b) - long_(a))
  const out = stopped[0]
  if (!out) return no(`${all.size} accounts and tools; the most times one hit a limit: ${most([...all.values()].map((a) => a.stops.length))} (2 needed)`)
  const ms = long_(out)
  if (ms < 4 * H) return no(`one was stopped ${out.stops.length} times, ${(ms / H).toFixed(1)} h in all (4 h needed)`)
  const free = [...all.values()].filter((a) => a !== out && a.ms >= H && !a.stops.length).sort((a, b) => (b.kind === out.kind) - (a.kind === out.kind) || b.ms - a.ms)[0]
  if (!free) return no(`one was stopped for ${Math.round(ms / H)} h; ${all.size - 1} others, none with an hour of work that never hit a limit`)
  // What all your agents did while it was stopped, and what they do in the same hours when it isn't, a
  // weekday's held against weekdays and a weekend's against weekends. With fewer than three such hours to
  // go by for one of them it isn't said; with about as much done anyway, there's nothing to tell.
  const inStop = (t) => out.stops.some(([p, q]) => t >= p && t < q)
  const hourOf = (t) => { const d = new Date(t); return d.getHours() + ([0, 6].includes(d.getDay()) ? 24 : 0) }
  const each = Array.from({ length: 48 }, () => ({ ms: 0, n: 0 }))
  const first = Math.min(...[...all.values()].flatMap((a) => [...a.slots.keys()])) * STEP_MS
  let during = 0, usual = 0
  for (const a of all.values()) for (const [b, v] of a.slots) { const t = b * STEP_MS; if (inStop(t)) during += v; else each[hourOf(t)].ms += v }
  for (let t = Math.max(from, first); t < now; t += H) if (!inStop(t)) each[hourOf(t)].n++
  for (const [p, q] of out.stops) for (let t = p; t < q; t += H) { const e = each[hourOf(t)]; if (e.n < 3) usual = NaN; else usual += (e.ms / e.n) * Math.min(1, (q - t) / H) }
  if (during > usual * 0.7) return no(`one was stopped for ${Math.round(ms / H)} h; ${Math.round(during / H)} h of work was done in them, ${Math.round(usual / H)} h in the same hours without (30% less needed)`)
  const name = (a) => (accounts.supports(a.kind) && a.id !== a.kind && [...all.values()].filter((x) => x.kind === a.kind).length > 1 ? accounts.nameOf(a.kind, a.id) : labelOf(a.kind))
  // Six hours at a time, over the days: how long its agents worked.
  const bins = (a) => { const n = Math.ceil((now - from) / (6 * H)); const o = Array(n).fill(0); for (const [b, v] of a.slots) { const i = Math.floor((b * STEP_MS - from) / (6 * H)); if (i >= 0 && i < n) o[i] += v } return o }
  return { id: 'room', key: keyOf(out.id), tab: 'work', weight: 66 + Math.min(30, ms / H / 2), out: { name: name(out), bins: bins(out), stops: out.stops.map(([a, b]) => [a, b]) }, free: { name: name(free), bins: bins(free) }, ms, times: out.stops.length, during, usual: Number.isFinite(usual) ? usual : null, span: [from, now] }
}

// What a project's agents carry from their first reply on. One tool's conversations beside its own only: each
// tool begins with something of its own, whichever project it's in.
function start({ sessions }) {
  const kinds = [...new Set(sessions.map((s) => s.kind))]
  let best = null, near = null
  for (const kind of kinds) {
    const by = new Map()
    for (const s of sessions) {
      const f = s.found
      if (s.kind !== kind || !s.dir || f?.start == null || s.forks) continue
      const p = by.get(s.dir) || { dir: s.dir, name: s.place, starts: [], replies: 0, tokens: 0, list: [] }
      p.starts.push(f.start); p.replies += sum(Object.values(f.ctx).map((c) => c[0])); p.tokens += s.tokens; p.list.push(s)
      by.set(s.dir, p)
    }
    const all = [...by.values()].filter((p) => p.starts.length >= 4 && p.replies).map((p) => ({ ...p, at: mid(p.starts), each: p.tokens / p.replies })).sort((a, b) => b.at - a.at)
    const top = all.find((p) => p.starts.length >= 8)
    const others = all.filter((p) => p !== top)
    const n = sum(others.map((p) => p.starts.length))
    if (!top || n < 8) { near ||= `${by.size} projects; ${top ? `the rest of them have ${n}` : 'none has 8'} conversations with one tool (8 needed)`; continue }
    const other = mid(others.flatMap((p) => p.starts))
    if (top.at < 35000 || top.at < 1.8 * other) { near = `the project that loads most begins at ${Math.round(top.at / 1000)}K tokens, the others at ${Math.round(other / 1000)}K (35K and 1.8 times needed)`; continue }
    if (!best || top.at - other > best.top.at - best.other) best = { kind, all, top, other }
  }
  if (!best) return no(near || 'no conversation with tokens in a project')
  const { kind, all, top, other } = best
  // (More than one tool begins conversations there: it's said which one this is.)
  const which = new Set(sessions.filter((s) => s.dir === top.dir && s.found?.start != null).map((s) => s.kind)).size > 1 ? labelOf(kind) : null
  return { id: 'start', key: keyOf(top.dir), tab: 'work', weight: 72, where: { dir: top.dir, name: top.name }, which, n: top.starts.length, at: top.at, other, share: Math.min(1, top.at / top.each), projects: all.slice(0, 6).map((p) => ({ name: p.name, start: p.at, each: p.each, n: p.starts.length })), from: rows(top.list.map((s) => [s, s.end])) }
}

// The nights an agent worked on after you'd gone, and what was there by morning.
function overnight({ sessions, now, from, limited, can }) {
  if (limited) return no('a weekly limit was hit in the last 30 days, which more work at night would only bring sooner')
  if (!can.routines) return no('Scheduled Routines is off')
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
    const pr = with_.filter(([s]) => Object.values(s.made?.o || {}).some((b) => b > last && b < dawn / STEP_MS + 12)).map(([s]) => s)
    nights.push({ day: day(d.getTime()), last: last * STEP_MS, end: end * STEP_MS, ms, pr: pr.length > 0, by: pr, with: with_ })
  }
  // Overnight: an hour and a half or more of it, and past 11 in the evening.
  const over = (x) => { const d = new Date(`${x.day}T23:00`); return x.ms >= 1.5 * H && x.end >= d.getTime() }
  for (const x of nights) x.over = over(x)
  const nightly = nights.filter((x) => x.over)
  const rest = nights.filter((x) => !x.over)
  const good = nightly.filter((x) => x.pr)
  if (nightly.length < 2 || rest.length < 8 || good.length / nightly.length < 2 / 3 || nightly.length > nights.length / 2) return no(`${nights.length} evenings with a message from you, ${nightly.length} with an agent at work past 11, ${good.length} of those with a pull request by morning (2 nights and two thirds needed, and 8 other evenings)`)
  const by = good.flatMap((x) => x.by)
  const at = good.map((x) => { const d = new Date(x.last); return ((d.getHours() + 24 - 16) % 24) * 60 + d.getMinutes() }) // (minutes since 4 in the afternoon)
  return { id: 'overnight', key: 'overnight', tab: 'work', weight: 64, n: nightly.length, good: good.length, rest: rest.length, usual: mid(rest.map((x) => x.end - x.last)), where: mainly(by, 0.5), begun: (mid(at) + 16 * 60) % (24 * 60), like: [...new Set(by.map((s) => clip(plain(s.prompts[0]), 80)).filter(Boolean))].slice(0, 2), nights: nights.map(({ with: _, by: __, ...x }) => x), from: rows(nightly.flatMap((x) => x.with.filter(([, t]) => t - x.last > H))) }
}

// ---------- Meetings ----------
const DONE_VERB = /^(?:fix|send|write|draft|publish|book|update|add|remove|ship|set up|decide|finish|share|move|call|email|ask|check|review|prepare|schedule|test|merge|clean|build|make|create|get|find|follow|put|turn|reply|look into|sort)/i
const NONE = 'Meeting Insights is off, or there are no meetings'
// (In days on the calendar: yesterday evening is a day ago.)
const midnight = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
const age = (t, now) => Math.round((midnight(now) - midnight(Date.parse(t))) / DAY)
const short = (m) => ({ id: m.id, title: m.title, at: m.start })
const firstName = (p) => String(p).toLowerCase().split(/[\s<@.]+/)[0]
// One of a meeting's people is who the notes name: the first names are the same, and so are the whole names
// when both have one.
const nameOf = (p) => String(p).replace(/<.*$/, '').trim().toLowerCase()
const whole = (n) => /\s/.test(n)
const isWho = (p, who) => { const [a, b] = [nameOf(p), nameOf(who)]; return firstName(p) === firstName(who) && (a === b || !whole(a) || !whole(b)) }
// Two people of that first name in these, and only that name to go by: nobody can say which.
const either = (list, who) => !whole(nameOf(who)) && new Set(list.flatMap((m) => m.people).filter((p) => isWho(p, who)).map(nameOf).filter(whole)).size > 1
// Where to write to them, when an invite of these says and it can only be theirs.
const addressOf = (list, who) => {
  const at = new Map()
  for (const p of list.flatMap((m) => m.people).filter((x) => isWho(x, who))) {
    const to = /<([^<>\s]+@[^<>\s]+)>/.exec(p)?.[1] || (/^[^\s@]+@[^\s@]+$/.test(p) ? p : null)
    if (to) at.set(to.toLowerCase(), [...(at.get(to.toLowerCase()) || []), { to, name: nameOf(p) }])
  }
  const named = [...at.values()].filter((x) => x.some((y) => y.name === nameOf(who)))
  return (named.length === 1 ? named[0] : !named.length && at.size === 1 ? [...at.values()][0] : null)?.[0].to || null
}

// The same thing to do, in one meeting of a series after another.
function again({ meetings, now }) {
  if (!meetings.length) return no(NONE)
  const by = new Map()
  for (const m of meetings) if (m.series) by.set(m.series, [...(by.get(m.series) || []), m])
  let best = null, longest = 0, lately = 0
  for (const list of by.values()) {
    const ms = list.sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
    const last = ms.at(-1)
    if (now - Date.parse(last.start) > 14 * DAY) continue
    lately++
    for (const it of last.items) {
      if (it.done || it.handed) continue
      const w = wordsOf(it.text)
      // Counted back from the latest, one after another.
      const run = []
      for (const m of [...ms].reverse()) { const hit = m.items.find((x) => { const y = wordsOf(x.text); return [w, ...run.map((k) => wordsOf(k.text))].some((k) => alike(y, k) >= 0.5 || within(y, k)) }); if (!hit) break; run.unshift({ ...short(m), text: hit.text, key: hit.key }) }
      longest = Math.max(longest, run.length)
      if (run.length < 3 || !(it.who || DONE_VERB.test(it.text))) continue
      if (!best || run.length > best.run.length) best = { it, run, series: last.title }
    }
  }
  if (!best) return no(`${by.size} series, ${lately} met in the last 14 days; the same open item in at most ${longest} of their meetings in a row (3 needed)`)
  return { id: 'again', key: keyOf(`${best.series}:${best.it.key}`), tab: 'meetings', weight: 78 + best.run.length, text: best.it.text, who: best.it.yours ? null : best.it.who, to: best.it.yours || !best.it.who ? null : addressOf([...meetings].reverse(), best.it.who), yours: best.it.yours, series: best.series, n: best.run.length, run: best.run, item: { id: best.run.at(-1).id, key: best.it.key }, days: age(best.run[0].at, now) }
}
// What you handed to an agent, and what you kept.
function handed({ meetings, now }) {
  if (!meetings.length) return no(NONE)
  const mine = once(meetings.flatMap((m) => m.items.filter((x) => x.yours).map((x) => ({ ...x, m }))), (x) => [...wordsOf(x.text)].sort().join(' ')).filter((x) => age(x.m.start, now) >= 5)
  const took = (x) => (x.doneAt ? Math.max(0, (Date.parse(x.doneAt) - Date.parse(x.m.start)) / DAY) : null)
  const a = mine.filter((x) => x.handed), b = mine.filter((x) => !x.handed)
  if (a.length < 5 || b.length < 5) return no(`${a.length} action items of yours handed on and ${b.length} kept, from 5 days ago or more (5 of each needed)`)
  const share = (l) => l.filter((x) => x.done).length / l.length
  if (share(a) < 0.7 || share(a) - share(b) < 0.3) return no(`${Math.round(share(a) * 100)}% of ${a.length} handed on were done, ${Math.round(share(b) * 100)}% of ${b.length} kept (70%, and 30 points more, needed)`)
  const dots = (l) => l.map((x) => ({ text: x.text, done: x.done, days: x.done ? took(x) : age(x.m.start, now), meeting: short(x.m) })).sort((p, q) => q.done - p.done || p.days - q.days)
  return { id: 'handed', key: 'handed', tab: 'meetings', weight: 74, a: { n: a.length, done: a.filter((x) => x.done).length, typical: mid(a.filter((x) => x.done).map(took)), dots: dots(a) }, b: { n: b.length, done: b.filter((x) => x.done).length, dots: dots(b) } }
}
// What someone said they'd do, that hasn't come up since.
function promised({ meetings, now }) {
  if (!meetings.length) return no(NONE)
  const all = []
  let old = 0, met = 0
  for (const m of meetings) for (const it of m.items) {
    if (it.yours || !it.who || it.done || age(m.start, now) < 10) continue
    old++
    const w = wordsOf(it.text)
    const since = either(meetings, it.who) ? [] : meetings.filter((x) => Date.parse(x.start) > Date.parse(m.start) && x.people.some((p) => isWho(p, it.who)))
    if (since.length < 2) continue
    met++
    if (since.some((x) => x.items.some((y) => alike(wordsOf(y.text), w) >= 0.4) || [...w].filter((k) => k.length > 3).filter((k) => x.words?.includes(k)).length >= 2)) continue
    all.push({ who: it.who, text: it.text, key: it.key, meeting: short(m), days: age(m.start, now), since: since.map(short) })
  }
  if (!all.length) return no(`${old} open items of other people from 10 days ago or more, ${met} with 2 meetings together since, all of them mentioned in one`)
  const n = new Map()
  for (const x of all) n.set(x.who, [...(n.get(x.who) || []), x])
  const [who, list] = [...n].sort((a, b) => b[1].length - a[1].length || b[1][0].days - a[1][0].days)[0]
  return { id: 'promised', key: keyOf(`${who}:${list[0].key}`), tab: 'meetings', weight: 60 + list.length, who, to: addressOf([...meetings].reverse(), who), n: list.length, items: list.sort((a, b) => b.days - a.days).slice(0, 4) }
}
// Yours, said in a meeting, and nobody has it. met: since then, with someone it names, and nothing of it
// in the notes.
function yours({ meetings, now }) {
  if (!meetings.length) return no(NONE)
  const open = meetings.flatMap((m) => m.items.filter((x) => x.yours && !x.done && !x.handed && !x.reminder).map((x) => {
    const w = wordsOf(x.text)
    const met = meetings.filter((y) => Date.parse(y.start) > Date.parse(m.start) && y.people.some((p) => w.has(firstName(p))) && !y.items.some((z) => alike(wordsOf(z.text), w) >= 0.4))
    return { text: x.text, key: x.key, meeting: short(m), days: age(m.start, now), met: met.length ? short(met.sort((a, b) => Date.parse(b.start) - Date.parse(a.start))[0]) : null }
  }))
  const list = open.filter((x) => x.days >= 10).sort((a, b) => !!b.met - !!a.met || b.days - a.days)
  if (!list.length) return no(`${open.length} open action items of yours that nobody has, 0 of them 10 days old`)
  return { id: 'yours', key: list[0].key, tab: 'meetings', weight: 30, n: list.length, item: { id: list[0].meeting.id, key: list[0].key }, items: list.slice(0, 3) }
}

// ---------- Whether it made a difference ----------
const SEEN = {
  told: (s) => (s.found?.said || []).map(([t, x]) => [t, x]), asked: (s) => (s.found?.asked || []).map(([t, q]) => [t, q]),
}
// Two weeks after you saved a rule: for two weeks when it worked, for six when it didn't. A rule you've
// taken out since isn't one to talk about; one you changed counts from then.
function helped({ sessions, now, acted, from, words, rule }) {
  if (!words) return no(OFF)
  let young = 0, gone = 0, few = 0
  for (const a of [...acted].reverse()) {
    const at = Date.parse(a.at)
    const since = now - at
    if (!SEEN[a.id]) continue
    if (since < 14 * DAY) { young++; continue }
    if (since > 42 * DAY) continue
    const is = rule(a)
    if (is === null) { gone++; continue }
    const w = wordsOf(a.text)
    const hits = sessions.flatMap((s) => SEEN[a.id](s).filter(([, x]) => alike(wordsOf(x), w) >= 0.6).slice(0, 1).map(([t]) => [s, t])).sort((x, y) => x[1] - y[1])
    // The 30 days before you saved it: what was counted then (marks) and what the logs still have.
    const marks = [...new Set([...(a.marks || []), ...hits.map(([, t]) => t)])].sort((x, y) => x - y)
    const before = marks.filter((t) => t < at && t >= at - 30 * DAY).length
    const after = hits.filter(([, t]) => t >= at)
    const back = Math.max(from, at - since)
    const talks = (x, y) => sessions.filter((s) => s.start < y && s.end >= x).length
    const better = after.length <= before / 3
    if (before < 5 || (better && (since > 28 * DAY || talks(at, now) < talks(back, at) / 2)) || (!better && after.length < 3)) { few++; continue }
    return { id: 'helped', key: keyOf(`${a.id}:${a.key}:${a.at}`), tab: 'work', weight: better ? 58 : 68, what: a.id, text: a.text, rule: is, at: a.at, days: Math.round(since / DAY), before, after: after.length, better, where: a.where || null, marks: marks.filter((t) => t >= at - 30 * DAY), from: rows(after) }
  }
  return no(`${acted.length} rules saved from here: ${young} in the last 14 days, ${gone} taken out since, ${few} with too little before or after to compare`)
}

// ---------- What you did, and what was found ----------
const ACTED = () => dataFile('insights', 'acted.json')
const FOUND = (side) => (side === MAIN ? dataFile('insights', 'findings.json') : dataFile('insights', 'sides', side, 'findings.json'))
const readJSON = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } }
// (side: which account's side of your work it was found on, sides.js.)
export const actedOn = (side = null) => allActed().filter((x) => side === null || (x.side || MAIN) === side)
function allActed() { const j = readJSON(ACTED()); return Array.isArray(j?.list) ? j.list.filter((x) => x && typeof x.id === 'string' && typeof x.text === 'string') : [] }
export const noteActed = (x, instead = null) => writeFileAtomic(ACTED(), JSON.stringify({ v: 1, list: [...allActed().filter((a) => a.at !== instead), x].slice(-60) }), { mode: 0o600 })
const done = (acted, id, w) => acted.some((a) => a.id === id && alike(wordsOf(a.text), w) >= 0.6)
const V = 2
const held = new Map() // side -> what was found last there, or null
// (One from a conversation whose log is gone since isn't said any more.)
const logGone = (f) => (f.from || []).some((r) => r.file && !fs.existsSync(r.file))
export function kept(side = MAIN) {
  if (!held.has(side)) { const j = readJSON(FOUND(side)); held.set(side, j?.v === V && Array.isArray(j.list) && Number.isFinite(j.at) ? j : null) }
  const k = held.get(side)
  if (k?.list.some(logGone)) keep({ ...k, list: k.list.filter((f) => !logGone(f)) }, side)
  return held.get(side)
}
export function keep(x, side = MAIN) {
  const k = { v: V, ...x }
  held.set(side, k)
  try { ensureDir(path.dirname(FOUND(side))); writeFileAtomic(FOUND(side), JSON.stringify(k), { mode: 0o600 }) } catch (e) { console.log(`Insights: what was found couldn't be kept on the disk (${e.code || 'failed'}), so it's worked out again next time.`) }
  return k
}
// Gone for good, with the record of your time: what was found, and the rules saved from here as they were
// said (the rules themselves are in your projects' memory, and stay). (The other sides': report.js forget.)
export function forget() {
  held.clear()
  for (const f of [FOUND(MAIN), ACTED()]) {
    try { fs.rmSync(f, { force: true }) } catch (e) { throw Object.assign(new Error(`What Insights found couldn't be deleted from the disk just now (${e.code || 'failed'}). Try again.`), { status: 500 }) }
  }
}

// ---------- All of them ----------
const RULES = { told, asked, clash, wall, overnight, helped, long, room, start, again, handed, promised, yours }
const TAB = { again: 'meetings', handed: 'meetings', promised: 'meetings', yours: 'meetings' }
const turn = () => new Promise((go) => setImmediate(go))
// sessions: insights.js scan's; meetings: meetinsights.js forFindings, or null; can: what works here;
// side: whose rules saved from here count (sides.js); away: put away until (myweeks.js); earlier: agents worked before these 30 days; wordsFrom: when what was
// said was last deleted; the rest as the rules have them. -> { list: the best first, why: each
// rule and what came of it, work: what was worked on, basis: what there was to go by }. A rule at a time, so the server answers
// everything else between them.
export async function find({ sessions, meetings = null, can = {}, away = {}, earlier = false, words = true, wordsFrom = 0, reads = async () => [], rule = (a) => a.rule || a.text, project = () => true, side = null, now = Date.now() }) {
  const from = now - DAYS * DAY
  // (As last read: read a while ago, it has conversations from before these days in it.)
  const every = sessions.filter((s) => s.end >= from).map((s) => ({ ...s, dir: folderOf(s.cwd), place: s.place || placeName(s.cwd) }))
  // What's said of you is from your own conversations: not a bot's, a helper's or a routine's, nor what the
  // Chief of Staff said in one of yours (insights.js auto, theirs). Their hours count, as agents' work.
  const mine = every.filter((s) => !s.auto).map((s) => (s.theirs?.length && s.found?.said?.length ? { ...s, found: { ...s.found, said: s.found.said.filter((x) => !s.theirs.includes(x[2])) } } : s))
  const who = Object.fromEntries(['claude', 'codex'].filter((k) => accounts.supports(k)).map((k) => [k, attributor(k)]))
  const limited = every.some((s) => (s.found?.limits || []).some(([t, which]) => t >= from && /week/.test(which || '')))
  const x = { sessions: mine, meetings: (meetings || []).filter((m) => Date.parse(m.start) >= now - 60 * DAY), now, from, who, can, acted: actedOn(side), limited, words, reads, rule, project }
  const today = day(now)
  const list = [], why = []
  seenWords = new Map()
  try {
    for (const [id, look] of Object.entries(RULES)) {
      await turn()
      const tab = TAB[id] || 'work'
      try {
        const f = await look(id === 'room' ? { ...x, sessions: every } : x)
        const put = !f.no && away[`${f.id}:${f.key}`] > today
        why.push({ id, tab, fired: !f.no && !put, why: f.no || (put ? 'found, and put away with Not Now' : null) })
        if (!f.no && !put) list.push(f)
      } catch (e) {
        // (Its kind of error only: a message can have words in it.)
        console.log(`Insights: a finding (${id}) couldn't be worked out: ${e.name}`)
        why.push({ id, tab, fired: false, why: `it couldn't be worked out: ${e.name}` })
      }
    }
  } finally { seenWords = new Map() }
  // (An item that keeps coming back says what yours would, better.)
  if (list.some((f) => f.id === 'again' || f.id === 'handed')) { const i = list.findIndex((f) => f.id === 'yours'); if (i >= 0) { list.splice(i, 1); Object.assign(why.find((w) => w.id === 'yours'), { fired: false, why: 'found, and left out as another says it better' }) } }
  const agents = sum(every.map((s) => s.active || 0))
  const lately = x.meetings.filter((m) => Date.parse(m.start) >= from)
  const met = sum(lately.map((m) => (m.seconds || 0) * 1000))
  return {
    list: list.sort((a, b) => b.weight - a.weight), why, work: words ? workOf(mine, wordsFrom) : [],
    basis: {
      sessions: mine.length, days: new Set(mine.flatMap((s) => Object.keys(s.days || {}))).size, hours: Math.round(agents / H), meetings: meetings ? lately.length : null, met: Math.round(met / H), words, earlier, since: mine.length ? Math.floor((now - Math.min(...mine.map((s) => s.start || s.end))) / DAY) : 0, from: day(from), to: today,
      // Mostly meetings, and hardly an agent: Insights opens on them.
      opens: lately.length >= 5 && agents < met / 3 ? 'meetings' : 'overview',
    },
  }
}
