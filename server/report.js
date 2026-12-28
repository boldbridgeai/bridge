// Insights' report (Insights › Overview): what the last 30 days with agents came to, written to you by the
// model you pick, when you ask. With none written, the page fills the same sections from what the rules
// find on this computer (findings.js; src/components/insights/report.js).
//
// How it's made (go), in the background, so the page can be closed meanwhile:
//   1. A little of each conversation over a minute with two or more messages from you (findread.js talk:
//      keys and passwords taken out as the logs were read) goes to a small model, several to a request,
//      which notes what you wanted, how it went and where you put the agent right. A note is kept
//      (insights/notes.json) and only taken again when that conversation has gone on.
//   2. The notes, what the rules found and your meetings' titles go to the model you picked, in one
//      request, and it writes the report.
//   3. What it wrote is held against what it was given (reportcheck.js): what can't be pointed to is left
//      out, and what the rules counted keeps their own words.
// Both models are the one you picked's provider's, or your own for short work when you've set one; on this
// computer when that's where the one you picked is. The page says which, and for about how many tokens,
// before (plan). Opening the page uses none. Bring It Up to Date reads what's new; by itself it does that
// once a week only when you've said so (weekly), and never before you've asked for one.
//
// Kept in insights/story.json, with everything it cites (cites: what the page needs to open each) and the
// findings it leans on as they were. The last good one stays while another is written, and when that fails.
// It has words of yours in it, so it goes with the record of your time, the notes too (forget).
import crypto from 'node:crypto'
import fs from 'node:fs'
import { dataFile, ensureDir, writeFileAtomic } from './paths.js'
import * as insights from './insights.js'
import * as ask from './reportask.js'
import { plain } from './findread.js'
import { checked, note } from './reportcheck.js'

const V = 2
const DAY = 864e5
const file = (name) => dataFile('insights', name)
const read = (name) => { try { return JSON.parse(fs.readFileSync(file(name), 'utf8')) } catch { return null } }
const write = (name, v) => { ensureDir(dataFile('insights')); writeFileAtomic(file(name), JSON.stringify(v), { mode: 0o600 }) }
const fail = (message, status = 400, code) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) })
const clip = (s, n) => { const x = String(s || '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x }

// ---------- What's kept ----------
export function kept() { const r = read('story.json'); return r?.v === V && r.at ? r : null }
const save = (r) => write('story.json', r)
// { who: the model picked, weekly, asked: whether weekly was asked about, tried: when it last began by
// itself, going: when one began that hasn't ended, error: { text, at } }
const SET = () => { const j = read('writing.json'); return j && typeof j === 'object' && !Array.isArray(j) ? j : {} }
const set = (x) => { const j = { ...SET(), ...x, v: 1 }; for (const k of Object.keys(j)) if (j[k] == null) delete j[k]; try { write('writing.json', j) } catch (e) { console.log(`Insights: how the report is set couldn't be kept (${e.code || 'failed'})`) } return j }
const notes = () => { const j = read('notes.json'); return j?.v === 1 && j.notes && typeof j.notes === 'object' ? j.notes : {} }
// The write-ups from before (until 3.31): still there to read, from the page's menu, until a report is
// written, and then deleted.
const OLD = ['report-you.json', 'report.json']
export const old = () => OLD.map(read).filter((r) => r?.generatedAt).sort((a, b) => (a.generatedAt < b.generatedAt ? 1 : -1))[0] || null
const drop = (names) => { let bad = null; for (const f of names) try { fs.rmSync(file(f), { force: true }) } catch (e) { bad ||= e } return bad }

// ---------- Set up ----------
// ai (index.js): models() -> [{ id, label, via }]; first() -> the model a report is written with when none
// was picked; small(id) -> { id, model } who takes the notes for it; reply(id, messages, opts) -> { text,
// usage }; context(id) -> what a model here reads at a time, or null; name(id, model) -> what it's called.
// found() -> what the rules found last; meetings() -> meetinsights.js forFindings, or null; there(dir) ->
// what's written there already, as sentences; places(dir) -> whether it's a project of yours (null: can't
// be); titles(dir) -> what's in its memory.
let o = null
export function setup(x) { o = x }

// ---------- What it's written from ----------
// The conversations worth reading: over a minute, and more than one message from you. (One known only by
// what Bridge AI sent it has no times with its messages: from after the record was last deleted, or not
// at all.)
const talksOf = (sessions, { on, from } = insights.words()) => sessions.flatMap((s) => {
  const talk = s.found?.talk?.length ? s.found.talk : on && s.fromBridge && s.start >= from ? (s.prompts || []).map((p) => [s.start, clip(plain(p), 260), '']).filter((x) => x[1]) : []
  if (!(s.active >= 60000) || !(s.you >= 2) || talk.length < 2) return []
  return [{ key: `${s.kind}:${s.sessionId}`, sid: s.sessionId, kind: s.kind, label: insights.labelOf(s.kind), place: s.place || insights.placeName(s.cwd), dir: insights.folderOf(s.cwd), cwd: s.cwd, start: s.start, end: s.end, active: s.active, name: clip(plain(s.prompts?.[0]) || s.place, 90), talk, mergedIds: Object.keys(s.made?.m || {}), merged: Object.keys(s.made?.m || {}).length, prs: Object.keys(s.made?.o || {}).length, commits: Object.keys(s.made?.c || {}).length }]
}).sort((a, b) => a.end - b.end).map((c, i) => ({ ...c, id: `c${i + 1}` }))
const sigOf = (c) => crypto.createHash('sha1').update(JSON.stringify(c.talk.map((x) => [x[1], x[2]]))).digest('hex').slice(0, 16)
const unread = (talks, all) => talks.filter((c) => all[c.key]?.sig !== sigOf(c))

// How the notes are asked for, by who takes them: an agent's own sign-in brings its instructions to every
// request, so it's given more at once; a model here reads less at a time.
async function pace(small) {
  if (small.local) { const ctx = await o.ai.context(small.id).catch(() => null); return { most: 8, tokens: Math.max(1200, Math.min(6000, (ctx || 8192) - 3200)), at: 1, over: 0 } }
  if (/^cli:/.test(small.id) && small.id !== 'cli:claude') return { most: 24, tokens: 12000, at: 2, over: 12000 }
  return { most: 12, tokens: 6000, at: 3, over: small.id === 'cli:claude' ? 800 : 0 }
}
const LEAST = 12000 // what a model has to read at a time to write it: the notes, and room for the answer
// The models one written with this would use: whose words go to, for a phone to be asked about first.
export const goesTo = async (id) => { const w = await who(id); return w ? [...new Set([w.small.id, w.id])] : [] }
async function who(id) {
  const models = await o.ai.models()
  const pick = [id, SET().who, await o.ai.first().catch(() => null)].find((x) => x && models.some((m) => m.id === x)) || models[0]?.id
  if (!pick) return null
  const small = await o.ai.small(pick)
  return { id: pick, label: o.ai.name(pick), local: o.ai.local(pick), small: { ...small, local: o.ai.local(small.id), label: o.ai.name(small.id, small.model) } }
}
// What writing one now would take, and with which models, for the page to say before: about how many
// tokens go in, from the excerpts themselves. Nothing is sent to work it out.
export async function plan(id = null) {
  const [w, { sessions }] = await Promise.all([who(id), insights.scan({ last: true })])
  const talks = talksOf(sessions)
  if (!w) return { ok: false, why: 'model', reads: talks.length }
  const todo = unread(talks, notes())
  const p = await pace(w.small)
  const fit = ask.fitOf(todo)
  const sets = ask.batches(todo, p, fit)
  const reads = sets.reduce((n, b) => n + ask.tokensOf(b.map((c) => ask.talkText(c, fit)).join('\n\n')) + ask.READ_BASE + p.over + 40, 0)
  const most = await room(w)
  const writes = Math.min(most, ask.WRITER_BASE + 1500 + talks.length * ask.NOTE) + (w.id === 'cli:claude' ? 800 : /^cli:/.test(w.id) ? 12000 : 0)
  const small = w.local && most < LEAST - 4000
  return { ok: !small, ...(small ? { why: 'small' } : {}), who: w.id, by: w.label, local: w.local, reader: w.small.label === w.label ? null : w.small.label, tokens: reads + writes, new: todo.length, reads: talks.length }
}
const room = async (w) => { if (!w.local) return 20000; const ctx = await o.ai.context(w.id).catch(() => null); return Math.min(20000, (ctx || 8192) - 4000) }

// ---------- Writing one ----------
let job = null // { phase: 'reading' | 'writing', done, of, since, by, stop }
let gone = 0 // (one more each time the record is deleted: what was being written then isn't kept)
const stopped = () => Object.assign(new Error('Stopped'), { name: 'AbortError' })

export async function begin(id, { alone = false } = {}) {
  if (job) return state()
  const w = await who(id)
  if (!w) throw fail('Nothing can write it yet: sign in to an agent, or add a model in Model Providers.', 409, 'model')
  if (job) return state()
  const now = new Date().toISOString()
  job = { phase: 'reading', done: 0, of: 0, since: now, by: w.label, stop: new AbortController() }
  set({ going: now, error: null, ...(alone ? { tried: Date.now() } : { who: w.id }) })
  const mine = job
  go(w, mine).then(() => null, (e) => (mine.stop.signal.aborted ? null : { text: clip(e.message, 400), at: new Date().toISOString() }))
    .then((error) => { if (error) console.log('Insights: the report couldn\'t be written'); job = null; set({ going: null, error }) }).catch((e) => { job = null; console.log(`Insights: how the report went couldn't be kept: ${e.code || e.name}`) })
  return state()
}
export function stop() { job?.stop.abort(); return state() }
const state = () => (job ? { phase: job.phase, done: job.done, of: job.of, since: job.since, by: job.by } : null)

// Asked, and asked once more when what comes back can't be read.
async function answer(id, small, { system, text }, signal, take) {
  for (let i = 0; ; i++) {
    if (signal.aborted) throw stopped()
    const r = await o.ai.reply(id, [{ role: 'user', text }], { system, feature: 'insights', signal, small })
    if (signal.aborted) throw stopped()
    try { return { r, out: take(ask.jsonIn(r.text)) } } catch (e) { if (i) throw fail(`${o.ai.name(id, small)} didn't answer with something that can be read. Try again, or pick another model.`, 502, 'unreadable') }
  }
}

async function go(w, mine) {
  const signal = mine.stop.signal
  const upTo = gone
  const still = () => { if (gone !== upTo) throw fail('What it was written from was deleted meanwhile, so it wasn\'t kept.'); if (signal.aborted) throw stopped() }
  const { sessions, value } = await insights.scan({ force: true })
  still()
  if (!insights.words().on) throw fail('The record of your time is off, so what you asked agents isn\'t kept to write from. Turn it on under More.')
  const talks = talksOf(sessions)
  if (!talks.length) throw fail('There\'s no conversation with an agent long enough to write about yet.')
  if (await room(w) < LEAST - 4000) throw fail(`${w.label} reads too little at a time to write this. Pick another model.`)
  const used = { reader: { in: 0, out: 0, n: 0 }, writer: { in: 0, out: 0, n: 0 } }
  const count = (k, r) => { used[k].in += r.usage?.in || 0; used[k].out += r.usage?.out || 0; used[k].n++ }

  // The notes on what's new, a few requests at a time, each kept as it comes.
  const all = notes()
  const todo = unread(talks, all)
  const p = await pace(w.small)
  const fit = ask.fitOf(todo)
  const sets = ask.batches(todo, p, fit)
  mine.of = todo.length
  let bad = null, missed = 0
  const next = async () => {
    for (let b = sets.shift(); b; b = sets.shift()) {
      let got = []
      try {
        const { r, out } = await answer(w.small.id, w.small.model, ask.readAsk(b, fit), signal, (j) => { if (!Array.isArray(j.notes)) throw new Error('no notes'); return j.notes })
        count('reader', r)
        got = out
      } catch (e) { if (e.code !== 'unreadable') { sets.length = 0; throw e } bad = e; missed += b.length }
      still()
      for (const c of b) { const n = note(got.find((x) => x?.id === c.id), c); if (n) all[c.key] = { sig: sigOf(c), at: Date.now(), note: n } }
      write('notes.json', { v: 1, notes: all })
      mine.done += b.length
    }
  }
  await Promise.all(Array.from({ length: p.at }, next))
  // (One answer that can't be read isn't the end of it; most of them is.)
  if (missed > todo.length / 3) throw bad
  const here = new Set(talks.map((c) => c.key))
  for (const [k, x] of Object.entries(all)) if (!here.has(k) && Date.now() - x.at > 45 * DAY) delete all[k]
  write('notes.json', { v: 1, notes: all })
  for (const c of talks) c.note = all[c.key]?.note || null

  // The report, from those.
  mine.phase = 'writing'
  const found = await o.found()
  const meets = ((await o.meetings()) || []).filter((m) => Date.parse(m.start) >= Date.now() - 30 * DAY).sort((a, b) => Date.parse(a.start) - Date.parse(b.start)).map((m, i) => ({ id: `m${i + 1}`, mid: m.id, title: clip(plain(m.title) || '', 90), start: m.start, people: m.people.map((x) => String(x).replace(/<.*$/, '').trim()).filter(Boolean), items: m.items }))
  const finds = (found?.list || []).filter((f) => f.tab === 'work' && ask.FACT[f.id]).map((f, i) => [`f${i + 1}`, f])
  const places = [...new Map(talks.filter((c) => c.dir).map((c) => [c.dir, c.place]))].map(([dir, name]) => ({ dir, name, known: o.places(dir) })).filter((x) => x.known !== null)
  const written = [...new Set((await Promise.all(places.slice(0, 8).map((x) => o.titles(x.dir)))).flat())]
  const sent = ask.writeAsk({ from: value.from + 'T12:00', to: value.to + 'T12:00', projects: [...new Set(talks.map((c) => c.place))].slice(0, 12), talks, finds, meets, written, most: await room(w) })
  const { r, out } = await answer(w.id, w.model, sent, signal, (j) => { if (!['areas', 'wrong', 'rules', 'glance'].some((k) => j[k] && typeof j[k] === 'object')) throw new Error('no report'); return j })
  count('writer', r)
  still()
  const of = (test) => new Set(finds.filter(([, f]) => test(f)).map(([id]) => id))
  const words = (xs) => new Set(xs.flatMap((x) => String(x || '').toLowerCase().split(/[^\p{L}\p{N}'-]+/u)).filter((x) => x.length > 1))
  const c = await checked(out, {
    talks: new Map(talks.map((x) => [x.id, x])), meets: new Map(meets.map((x) => [x.id, x])), finds: new Map(finds),
    good: of((f) => f.id === 'overnight' || (f.id === 'helped' && f.better)), ruled: of((f) => ['told', 'asked'].includes(f.id) || (f.id === 'helped' && !f.better)),
    tried: of((f) => ['room', 'overnight', 'long'].includes(f.id)), prompted: of((f) => ['clash', 'wall', 'start'].includes(f.id)),
    rules: finds.flatMap(([, f]) => (f.id === 'told' ? [f.text] : f.id === 'helped' ? [f.rule] : [])),
    // (An account is only what a finding says of it. One called Work can begin any sentence.)
    names: new Set([...words(meets.flatMap((m) => m.people)), ...[...words(finds.flatMap(([, f]) => (f.id === 'room' ? [f.out.name, f.free.name] : [])))].filter((x) => !['work', 'home', 'team', 'new', 'the', 'my'].includes(x))]),
    known: words(talks.flatMap((x) => [x.place, x.label])),
    places, there: o.there,
  })
  if (!c.areas.length && !c.wrong.some((x) => !x.finding) && !c.rules.some((x) => !x.finding)) throw fail(`Nothing ${w.label} wrote could be checked against your conversations, so it isn't shown. Try again, or pick another model.`)
  const at = new Date().toISOString()
  const byId = new Map(finds)
  const key = (id) => { const f = byId.get(id); return `${f.id}:${f.key}` }
  const named = (x) => (x.finding ? { ...x, finding: key(x.finding) } : x)
  const examples = (x) => (x.examples ? { ...x, examples: x.examples.map((q) => ({ cite: q.id, quote: q.quote })) } : x)
  const tidy = (xs) => xs.map((x) => examples(named(x)))
  const row = (id) => { const t = talks.find((x) => x.id === id); if (t) return { sid: t.sid, kind: t.kind, label: t.label, name: t.name, place: t.place, cwd: t.cwd, at: new Date(t.end).toISOString() }; const m = meets.find((x) => x.id === id); return m && { meeting: m.mid, title: m.title, at: m.start } }
  still()
  save({
    v: V, at, by: o.ai.name(w.id, r.usage?.model || w.model), reader: w.small.label, who: w.id, from: value.from, to: value.to,
    n: { sessions: found?.basis?.sessions ?? sessions.length, meetings: found?.basis?.meetings || 0, read: talks.length - missed, left: sent.left },
    findings: Object.fromEntries((found?.list || []).filter((f) => f.tab === 'work').map((f) => [`${f.id}:${f.key}`, f])),
    glance: Object.fromEntries(Object.entries(c.glance).map(([k, xs]) => [k, xs.map(named)])),
    areas: c.areas, well: tidy(c.well), wrong: tidy(c.wrong), rules: tidy(c.rules), tries: tidy(c.tries), prompts: tidy(c.prompts),
    cites: Object.fromEntries(c.cites.map((id) => [id, row(id)]).filter(([, x]) => x)),
    used, dropped: c.dropped,
  })
  drop(OLD)
}

// ---------- For the page ----------
// acted: the rules saved from the findings since (findings.js actedOn), so one that's saved says so.
export async function view({ acted = [] } = {}) {
  const s = SET()
  // (Bridge AI closed while it was being written.)
  if (s.going && !job) set({ going: null, error: { code: 'closed', at: s.going } })
  const r = kept()
  const { sessions } = await insights.scan({ last: true })
  const talks = talksOf(sessions)
  const before = old()
  for (const x of r?.rules || []) if (x.finding && !x.saved) { const a = acted.find((y) => `${y.id}:${y.key}` === x.finding); if (a) x.saved = { text: a.rule || a.text, at: a.at } }
  return {
    report: r, job: state(), error: job ? null : SET().error || null, weekly: s.weekly === true, asked: s.asked === true, who: s.who || null,
    words: insights.words().on, reads: talks.length, new: r ? talks.filter((c) => c.end > Date.parse(r.at)).length : null, old: before && { at: before.generatedAt },
  }
}
export function choose({ weekly, asked } = {}) {
  if (weekly === true && !kept()) throw fail('Write one first: it\'s brought up to date from then on.', 409)
  set({ ...(typeof weekly === 'boolean' ? { weekly: weekly || null, asked: true } : {}), ...(asked === true ? { asked: true } : {}) })
}
// A rule of the report's, saved: said on it from then on.
export const ruleAt = (i) => { const r = kept(); const x = r?.rules?.[Number(i)]; return x && !x.finding ? { at: r.at, x } : null }
export function ruleSaved(i, at, saved) { const r = kept(); if (r?.at !== at || !r.rules?.[Number(i)]) return; r.rules[Number(i)].saved = saved; save(r) }

// Every hour (index.js): brought up to date by itself, a week after the last, when you've said so and
// there's something new. Tried once a day at most, so a limit isn't met again and again.
export async function weekly(now = Date.now()) {
  const s = SET(), r = kept()
  if (s.weekly !== true || !r || job || now - Date.parse(r.at) < 7 * DAY || (s.tried && now - s.tried < DAY) || !insights.words().on) return false
  const { sessions } = await insights.scan({ quiet: true })
  if (!talksOf(sessions).some((c) => c.end > Date.parse(r.at))) return false
  await begin(r.who, { alone: true })
  return true
}

// Gone with the record of your time: the report, the notes and the write-ups from before, and one being
// written now.
export function forget() {
  gone++
  job?.stop.abort()
  const bad = drop(['story.json', 'notes.json', ...OLD])
  const s = SET()
  if (s.error) set({ error: null })
  if (bad) throw fail(`The report couldn't be deleted from the disk just now (${bad.code || 'failed'}). Try again.`, 500)
}
