// Insights' report (Insights › Overview): what the last 30 days with agents came to, written to you by the
// model you pick, when you ask. With none written, the page fills the same sections from what the rules
// find on this computer (findings.js; src/components/insights/report.js).
//
// How it's made (go), in the background, so the page can be closed meanwhile:
//   1. A little of each conversation of yours over a minute with two or more messages from you (findread.js
//      talk: one with a key or a password in it left out as the logs were read; never what Bridge AI asked
//      for a bot, a helper, a routine or the Chief of Staff) goes to a small model, several to a request,
//      which notes what you wanted, how it went and where you put the agent right. A note is kept
//      (notes.json) while that conversation is, and only taken again when it has gone on.
//   2. The notes, what the rules found and your meetings' titles go to the model you picked, in one
//      request, and it writes the report.
//   3. What it wrote is held against what it was given (reportcheck.js): what can't be pointed to is left
//      out, and what the rules counted keeps their own words.
//
// Which models (pick): the one you name, or the last report's, and the note taker you were shown with it
// (kept with the report: who, takes). One that isn't there is said, and nothing is sent: no other is asked
// in its place, ever. Only ones that can do nothing but answer (o.ai.can). The page says which, and for
// about how many tokens, before (plan). Opening the page asks none. Bring It Up to Date reads what's new;
// by itself it does that once a week only when you've said so (weekly), and never before you've asked for one.
//
// Whose (sides.js): each side of your work apart, on its own account alone, with its own report, notes and
// each-week choice. A side's files are in insights/, or insights/sides/<id>/ for one a space stays on.
//
// Kept in story.json, with everything it cites (cites: what the page needs to open each) and the findings
// it leans on as they were. The last good one stays while another is written, and when that fails. What
// it's from can go: a meeting deleted, archived or switched off, a conversation whose log is deleted. What
// cites one goes from it at the next look (prune), and it's saved so. It has words of yours in it, so it
// all goes with the record of your time (forget).
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { dataFile, ensureDir, writeFileAtomic } from './paths.js'
import * as insights from './insights.js'
import * as ask from './reportask.js'
import { plain } from './findread.js'
import { checked, note } from './reportcheck.js'
import { namesIn, personal } from './reportabout.js'
import { noFiles } from './findings.js'
import * as sides from './sides.js'

const V = 2
const DAY = 864e5
// at: a side's id.
const dirOf = (at) => (at === sides.MAIN ? dataFile('insights') : dataFile('insights', 'sides', at))
const read = (at, name) => { try { return JSON.parse(fs.readFileSync(path.join(dirOf(at), name), 'utf8')) } catch { return null } }
const write = (at, name, v) => { ensureDir(dirOf(at)); writeFileAtomic(path.join(dirOf(at), name), JSON.stringify(v), { mode: 0o600 }) }
const fail = (message, status = 400, code) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) })
const clip = (s, n) => { const x = String(s || '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x }

// ---------- What's kept ----------
export function kept(at = sides.MAIN) { const r = read(at, 'story.json'); return r?.v === V && r.at ? r : null }
const save = (at, r) => write(at, 'story.json', r)
// { weekly, asked: whether weekly was asked about, tries: { n, at }: how often it began by itself with none
// written since, and when last, going: when one began that hasn't ended, error: { text, at, code } }
const SET = (at) => { const j = read(at, 'writing.json'); return j && typeof j === 'object' && !Array.isArray(j) ? j : {} }
const set = (at, x) => { const j = { ...SET(at), ...x, v: 1 }; for (const k of Object.keys(j)) if (j[k] == null) delete j[k]; try { write(at, 'writing.json', j) } catch (e) { console.log(`Insights: how the report is set couldn't be kept (${e.code || 'failed'})`) } return j }
const notes = (at) => { const j = read(at, 'notes.json'); return j?.v === 1 && j.notes && typeof j.notes === 'object' ? j.notes : {} }
// The write-ups from before (until 3.31): still there to read, from the page's menu, until a report is
// written, and then deleted.
const OLD = ['report-you.json', 'report.json']
export const old = () => OLD.map((f) => read(sides.MAIN, f)).filter((r) => r?.generatedAt).sort((a, b) => (a.generatedAt < b.generatedAt ? 1 : -1))[0] || null
const drop = (names, at = sides.MAIN) => { let bad = null; for (const f of names) try { fs.rmSync(path.join(dirOf(at), f), { force: true }) } catch (e) { bad ||= e } return bad }
// Every side with something kept, one no space stays on any more too.
const keptSides = () => { try { return fs.readdirSync(dataFile('insights', 'sides')).filter((x) => /^[\w.-]+$/.test(x) && !x.startsWith('.')) } catch { return [] } }

// ---------- Set up ----------
// ai (index.js): models({ fresh }) -> [{ id, label, via }]; can(id): it can be asked with nothing it can
// do but answer; first() -> the model a report is written with when none was picked; small(id, { own }) ->
// { id, model } who takes the notes for it (own: never another provider's); provider(id) -> whose it is;
// at(id) -> where one that's listed as local runs, when that isn't this computer, or null;
// reply(id, messages, opts) -> { text, usage }; context(id) -> what a model here reads at a time, or null;
// name(id, model) -> what it's called.
// found(side) -> what the rules found last there; meetings() -> meetinsights.js forFindings, or null;
// met(): Meeting Insights is on; people() -> names Bridge AI knows; there(dir) -> what's written there
// already, as sentences; places(dir) -> whether it's a project of yours (null: can't be); titles(dir) ->
// what's in its memory.
let o = null
export function setup(x) { o = x }

// ---------- Which side ----------
// Asked for by id: one of today's, else the one you use most (where your default account is).
export const sideOf = (id) => { const all = sides.sides(); return all.find((x) => x.id === id) || all.find((x) => x.id === sides.usual(all)) || all[0] }
const isUsual = (side) => sides.usual() === side.id

// ---------- What it's written from ----------
// The conversations worth reading: yours, over a minute, and more than one message from you. (One known
// only by what Bridge AI sent it has no times with its messages: from after the record was last deleted,
// or not at all.)
const readable = (sessions, { on, from } = insights.words()) => sessions.flatMap((s) => {
  if (s.auto) return []
  const notMine = new Set(s.theirs || [])
  const talk = (s.found?.talk?.length ? s.found.talk : on && s.fromBridge && s.start >= from ? (s.prompts || []).map((p) => [s.start, clip(plain(p), 260), '']).filter((x) => x[1]) : []).filter((x) => !(x[3] && notMine.has(x[3])))
  if (!(s.active >= 60000) || !(s.you >= 2) || talk.length < 2) return []
  return [{ s, key: `${s.kind}:${s.sessionId}`, sid: s.sessionId, kind: s.kind, label: insights.labelOf(s.kind), place: s.place || insights.placeName(s.cwd), dir: insights.folderOf(s.cwd), cwd: s.cwd, file: s.file || null, start: s.start, end: s.end, active: s.active, name: clip(plain(s.prompts?.[0]) || s.place, 90), talk, mergedIds: Object.keys(s.made?.m || {}), merged: Object.keys(s.made?.m || {}).length, prs: Object.keys(s.made?.o || {}).length, commits: Object.keys(s.made?.c || {}).length }]
})
const talksOf = (sessions, side) => { const at = insights.whose(); return readable(sessions).filter((c) => at(c.s) === side.id).sort((a, b) => a.end - b.end).map(({ s, ...c }, i) => ({ ...c, id: `c${i + 1}` })) }
// (Your words are read with their times from 3.31 on: a list kept from before has none of them yet.)
const sigOf = (c) => crypto.createHash('sha1').update(JSON.stringify(c.talk.map((x) => [x[1], x[2]]))).digest('hex').slice(0, 16)
const unread = (talks, all) => talks.filter((c) => all[c.key]?.sig !== sigOf(c))

// How the notes are asked for, by who takes them: a model here reads less at a time.
async function pace(takes) {
  if (takes.local) { const ctx = await o.ai.context(takes.id).catch(() => null); return { most: 8, tokens: Math.max(1200, Math.min(6000, (ctx || 8192) - 3200)), at: 1, over: 0 } }
  return { most: 12, tokens: 6000, at: 3, over: takes.id === 'cli:claude' ? 800 : 0 }
}
const LEAST = 12000 // what a model has to read at a time to write it: the notes, and room for the answer
const MOST = 150_000 // what one may take in all, what's sent and what comes back
const ALONE = 45_000 // and one brought up to date by itself
const NOTED = 90, WRITTEN = 1500 // about what a note on a conversation, and a report, come back as
const AT_MOST = 130 // and a note that has a lot to say, for the most there's room for
// Which are read: all of them, or, with more than there's room for, the newest and the longest in turn.
// (Brought up to date: what's new since the last one, and what has gone on.)
function choose(talks, all, { p, most, since = null, alone = false }) {
  const old = talks.filter((c) => all[c.key]), known = new Set(old.map((c) => c.key))
  const todo = unread(talks, all).filter((c) => since === null || known.has(c.key) || c.end > since)
  let left = (alone ? ALONE : MOST) - most - WRITTEN - 1000
  const room = Math.floor((most - ask.WRITER_BASE - 2500) / ask.LEAST_LINE)
  const cost = (c) => ask.tokensOf(ask.talkText(c)) + 2 + AT_MOST + Math.ceil((ask.READ_BASE + p.over + 40) / p.most) + 20
  const newest = [...todo].sort((a, b) => b.end - a.end), longest = [...todo].sort((a, b) => b.active - a.active)
  const read = new Set()
  let n = old.filter((c) => !todo.includes(c)).length
  for (let i = 0; i < todo.length; i++) for (const c of [newest[i], longest[i]]) {
    if (read.has(c)) continue
    const x = cost(c)
    if (x > left || n >= room) continue
    left -= x; n++; read.add(c)
  }
  const kept = new Set(old.filter((c) => !todo.includes(c)))
  return { todo: talks.filter((c) => read.has(c)), used: talks.filter((c) => read.has(c) || kept.has(c)).map((c, i) => ({ ...c, id: `c${i + 1}` })), of: talks.length }
}

// ---------- Which models ----------
const gone = (id, model, what) => {
  const name = o.ai.name(id, model)
  return Object.assign(fail(o.ai.local(id) && !o.ai.at(id) ? `${name} isn't running on this computer, so nothing was sent.` : `${name} can't be used just now, so nothing was sent.`, 409, 'missing'), { data: { model: name, what } })
}
// can: the ones that may (a sign-in that can't be held to answering isn't one, nor Claude Code on a side
// with no account of it); not: those left out, by provider, for the page to say why.
async function modelsFor(side, fresh = false) {
  const all = await o.ai.models({ fresh })
  const may = (m) => o.ai.can(m.id) && (m.id !== 'cli:claude' || !!side.claude)
  return { can: all.filter(may), shut: new Set(all.filter((m) => !may(m)).map((m) => m.id)), not: [...new Set(all.filter((m) => !may(m)).map((m) => o.ai.provider(m.id)))] }
}
// ---------- Which sides it was agreed with ----------
// What's in a report goes by which of your spaces are on which account, as they're set today. So what was
// agreed to is kept with it (sides): the sides there were, where everything else goes, and the spaces that had
// changed sides (what was said in one before is in no report: sides.js). When any of that is another now,
// nothing is sent for it, each week or by one press, until you've been shown it again.
const agreedOn = (all, sessions) => {
  const at = insights.whose(all)
  return { own: all.filter((x) => x.ids).map((x) => [x.id, x.name, [...x.ids].sort().join()]).sort((a, b) => (a[0] < b[0] ? -1 : 1)), usual: sides.usual(all), turned: [...new Set(readable(sessions).flatMap((c) => at.turned(c.s)))].sort() }
}
const keyOf = (x) => crypto.createHash('sha1').update(JSON.stringify([x.own.map(([id, , ids]) => [id, ids]), x.usual, x.turned])).digest('hex').slice(0, 16)
// What's another way than it was agreed, as a sentence, or null. was: a report's sides (none is kept with one
// from before this was: only one that never can have had any is taken as it is).
function turnedFrom(was, now) {
  if (!was) return now.own.length || insights.everKept() ? 'Which of your spaces this report was made from wasn\'t kept with it.' : null
  const has = (list, id) => list.some((x) => x[2].split(',').includes(id))
  const gone = was.own.filter((x) => !has(now.own, x[0])).map((x) => x[1]), come = now.own.filter((x) => !has(was.own, x[0])).map((x) => x[1])
  const put = now.turned.filter((x) => !was.turned.includes(x)).map((x) => `“${x}”`)
  const out = [
    gone.length && `No space is on the account ${ask.listed(gone)} any more, so what was said in its spaces ${now.own.length ? 'counts with everything else' : 'is part of this report'} now.`,
    come.length && `What's said in the spaces on the account ${ask.listed(come)} has a report of its own now.`,
    put.length && `${ask.listed(put)} ${put.length === 1 ? 'is' : 'are'} on another account now. What was said there before is in no report, and what's said there from now on is in that account's.`,
    !gone.length && !come.length && keyOf({ ...was, usual: '', turned: [] }) !== keyOf({ ...now, usual: '', turned: [] }) && 'The accounts your spaces are on have changed, and what\'s in each report with them.',
    !gone.length && was.usual !== now.usual && 'New agents start on another account now, and what\'s said in spaces with no account of their own goes with it.',
  ].filter(Boolean)
  return out.length ? out.join(' ') : null
}
const turnedNow = (text, side) => Object.assign(fail(`${text} Nothing was sent.`, 409, 'moved'), { data: { what: 'sides', side: side.id } })

// Where each runs is part of what's agreed to, and kept with the report (ran): on this computer, at an
// address, or with its provider (and which account of Claude Code's). key: what's compared; at: the address,
// when it's elsewhere than its name says; on: for the page to say it. null: it isn't there to ask.
async function placed(side, id) {
  const p = await o.ai.place(id)
  if (!p) return null
  if (id === 'cli:claude') return { key: `account:${side.claude}`, at: p.at, on: side.several ? { account: side.name } : { through: o.ai.provider(id) } }
  return { key: p.key, at: p.at, on: p.at ? { at: p.at } : o.ai.local(id) ? { here: true } : { through: o.ai.provider(id) } }
}
const called = (on) => (on?.at || (on?.here ? 'this computer' : on?.account ? `your account ${on.account}` : on?.through) || null)
// was: the place it had, when that's known.
const moved = (m, was, { what, more = false } = {}) => {
  const old = was ? called(was) : m.at ? (m.local ? 'this computer' : m.provider) : null
  return Object.assign(fail(`${m.label} now runs on ${called(m.on)}, ${old ? `not on ${old}` : 'not where you were shown'}, so nothing ${more ? 'more ' : ''}was sent.`, 409, 'moved'), { data: { model: m.label, what } })
}
const named = async (side, id, model) => { const p = await placed(side, id); return p && { id, ...(model ? { model } : {}), local: o.ai.local(id), label: o.ai.name(id, model), provider: o.ai.provider(id), ...p } }
// ask: { who, takes, places: { writes, takes } (their keys) } as you've just agreed to, or none for the last
// report's own. -> { id, label, local, key, at, on, takes: the same, before: who took them last, when that's
// another provider's, moved: said when one runs elsewhere than it did }, or why not. propose, look: for the
// page to show; else one that has moved is refused.
async function pick(side, { who = null, takes = null, places = null } = {}, { fresh = false, propose = false, look = propose } = {}) {
  const r = kept(side.id)
  // (Which sides: what you were shown, else the last report's.)
  const on = agreedOn(sides.sides(), (await insights.scan({ last: true })).sessions), other = r ? turnedFrom(r.sides, on) : null
  if (!look && (places?.sides ? places.sides !== keyOf(on) : other)) throw turnedNow(other || 'Which of your spaces are on which account has changed since this was shown.', side)
  const { can, shut, not } = await modelsFor(side, fresh)
  const has = (id) => can.some((m) => m.id === id)
  let id = who || r?.who || null
  if (!id && propose) { const first = await o.ai.first().catch(() => null); id = has(first) ? first : can[0]?.id || null }
  // (The list is up to a minute old. One on this computer may have been stopped since, and one that wasn't
  // there may be running now: looked for again before either is said.)
  if (!fresh && id && !shut.has(id) && (o.ai.local(id) || !has(id))) return pick(side, { who, takes, places }, { fresh: true, propose, look })
  if (!id) throw Object.assign(fail(can.length ? 'Choose which model writes it first.' : not.length ? `${ask.listed(not)} can't be held to reading and answering only, so they aren't used for this. Sign in to Claude Code, run a model on this computer, or add a provider's key in Model Providers.` : 'Nothing can write it yet: sign in to Claude Code, run a model on this computer, or add a provider\'s key in Model Providers.', 409, can.length ? 'who' : 'model'), { data: { not } })
  if (shut.has(id)) throw Object.assign(fail(id === 'cli:claude' ? 'There\'s no Claude Code account for this side of your work, so nothing was sent.' : `${o.ai.name(id)} can't be held to reading and answering only, so nothing was sent to it.`, 409, 'missing'), { data: { model: o.ai.name(id), what: 'writes' }, can: can.map((m) => m.id) })
  if (!has(id)) throw Object.assign(gone(id, null, 'writes'), { can: can.map((m) => m.id) })
  // The note taker: the last report's, while its writer is the same; else the one proposed, which is
  // another provider's only once you've been shown it (takes).
  const was = r?.takes?.id ? r.takes : null
  const mine = !who || who === r?.who ? was : null
  const small = mine || await o.ai.small(id)
  const agreed = !!mine || o.ai.provider(small.id) === o.ai.provider(id) || takes === small.id
  if (takes && takes !== small.id) throw fail('Which model takes the notes has changed since this was shown. Look at it again, then press Write It.', 409, 'changed')
  const use = agreed || propose ? small : await o.ai.small(id, { own: true })
  if (!has(use.id)) throw Object.assign(gone(use.id, use.model, 'takes'), { can: can.map((m) => m.id) })
  const before = was && o.ai.provider(was.id) !== o.ai.provider(use.id) ? o.ai.name(was.id, was.model) : null
  const w = await named(side, id), t = await named(side, use.id, use.model)
  if (!w || !t) throw Object.assign(w ? gone(use.id, use.model, 'takes') : gone(id, null, 'writes'), { can: can.map((m) => m.id) })
  // (Agreed to: what you were shown, else the last report's. With no word of either, one that runs somewhere
  // else than its name says has to be shown first.)
  const last = { writes: r?.who === w.id && r.ran?.writes, takes: r?.takes?.id === t.id && r.ran?.takes }
  const off = (what, m) => { const key = places ? String(places[what] || '') : last[what]?.key; return (key ? key !== m.key : !!m.at) ? moved(m, last[what]?.key !== m.key ? last[what]?.on : null, { what }) : null }
  const away = off('writes', w) || off('takes', t)
  if (away && !look) throw away
  return { ...w, sides: on, takes: t, before, not, can: can.map((m) => m.id), ...(other ? { turned: other } : {}), ...(away && Object.values(last).some(Boolean) ? { moved: away.message } : {}) }
}
// The models one written with this would use: whose words go to, for a phone to be asked about first.
export const goesTo = async (id, { side = null, takes = null } = {}) => { try { const w = await pick(sideOf(side), { who: id, takes }, { look: true }); return [...new Set([w.takes.id, w.id])] } catch { return [] } }
// What writing one now would take, and with which models, for the page to say before: about how many
// tokens go in and come back, from the excerpts themselves. Nothing is sent to work it out.
export async function plan(id = null, { side: at = null } = {}) {
  const side = sideOf(at)
  const { sessions } = await insights.scan({ last: true })
  const talks = talksOf(sessions, side)
  let w
  try { w = await pick(side, { who: id }, { propose: true }) } catch (e) { return { ok: false, why: e.code === 'missing' ? 'missing' : 'model', text: e.message, ...(e.data || {}), ...(e.can ? { can: e.can } : {}), who: id || kept(side.id)?.who || null, reads: talks.length, of: talks.length } }
  const all = notes(side.id), most = await room(w), p = await pace(w.takes)
  const { todo, used, of } = choose(talks, all, { p, most, since: kept(side.id) ? Date.parse(kept(side.id).at) : null })
  const sets = ask.batches(todo, p)
  const reads = sets.reduce((n, b) => n + ask.tokensOf(b.map((c) => ask.talkText(c)).join('\n\n')) + ask.READ_BASE + p.over + 40, 0) + todo.length * NOTED
  const writes = Math.min(most, ask.WRITER_BASE + 900 + used.reduce((n, c) => n + ask.noteSize(c), 0)) + (w.id === 'cli:claude' ? 800 : 0) + WRITTEN
  const small = w.local && most < LEAST - 4000
  return {
    ok: !small, ...(small ? { why: 'small' } : {}), who: w.id, by: w.label, local: [w, w.takes].every((m) => m.local && !m.at), ...(w.at ? { at: w.at } : {}), takes: w.takes.id, can: w.can, reader: w.takes.label === w.label ? null : w.takes.label,
    ...(w.takes.provider !== w.provider || w.before ? { elsewhere: w.takes.provider, here: w.takes.local && !w.takes.at } : {}), ...(w.before ? { before: w.before } : {}), not: w.not,
    ...(side.several && (w.id === 'cli:claude' || w.takes.id === 'cli:claude') ? { account: side.name } : {}),
    places: { writes: w.key, takes: w.takes.key, sides: keyOf(w.sides) }, on: { writes: w.on, takes: w.takes.on }, ...(w.moved ? { moved: w.moved } : {}), ...(w.turned ? { turned: w.turned } : {}), meetings: isUsual(side) && o.met(),
    tokens: reads + writes, new: todo.length, reads: used.length, of,
  }
}
const room = async (w) => { if (!w.local) return 20000; const ctx = await o.ai.context(w.id).catch(() => null); return Math.min(20000, (ctx || 8192) - 4000) }

// ---------- Writing one ----------
const jobs = new Map() // side -> { phase: 'reading' | 'writing', done, of, since, by, stop, gone }
let forgot = 0 // (one more each time the record is deleted: what was being written then isn't kept)
const NOT_KEPT = 'The record of your time is off, so what you asked agents isn\'t kept to write from. Turn it on under More.'
const stopped = () => Object.assign(new Error('Stopped'), { name: 'AbortError' })

export async function begin({ who = null, takes = null, places = null, side: at = null } = {}, { alone = false } = {}) {
  const side = sideOf(at)
  if (jobs.has(side.id)) return state(side.id)
  const upTo = forgot
  if (!insights.words().on) throw fail(NOT_KEPT, 409)
  const w = await pick(side, { who, takes, places }, { fresh: true })
  if (jobs.has(side.id)) return state(side.id)
  if (forgot !== upTo) throw fail('What it would be written from was deleted meanwhile.', 409)
  const now = new Date().toISOString()
  const mine = { phase: 'reading', done: 0, of: 0, since: now, by: w.label, stop: new AbortController(), forgot }
  jobs.set(side.id, mine)
  // (By itself, counted as it begins, so one that ends with Bridge AI counts too.)
  set(side.id, { going: now, error: null, ...(alone ? { tries: { n: (SET(side.id).tries?.n || 0) + 1, at: Date.now() } } : {}) })
  const ended = (error) => {
    if (error) console.log('Insights: the report couldn\'t be written')
    if (jobs.get(side.id) === mine) jobs.delete(side.id)
    if (mine.forgot === forgot) set(side.id, { going: null, error })
  }
  sides.onIt(side, () => go(side, w, mine, alone)).then(() => null, (e) => (mine.stop.signal.aborted ? null : { text: clip(e.message, 400), at: new Date().toISOString(), ...(e.code ? { code: e.code } : {}), ...(e.data?.model ? { model: e.data.model } : {}), ...(alone ? { alone: true } : {}) }))
    .then(ended).catch((e) => { if (jobs.get(side.id) === mine) jobs.delete(side.id); console.log(`Insights: how the report went couldn't be kept: ${e.code || e.name}`) })
  return state(side.id)
}
export function stop(at) { const id = sideOf(at).id; jobs.get(id)?.stop.abort(); return state(id) }
const state = (id) => { const j = jobs.get(id); return j ? { phase: j.phase, done: j.done, of: j.of, since: j.since, by: j.by } : null }

// Asked, and asked once more when what comes back can't be read. (Not when it runs by itself: that would
// be twice what you said yes to.)
async function answer(m, { system, text }, { signal, once, side }, take) {
  for (let i = 0; ; i++) {
    if (signal.aborted) throw stopped()
    // (Where it runs, looked at again each time: an address can be changed while one is being written.)
    const now = await placed(side, m.id)
    if (signal.aborted) throw stopped()
    if (!now) throw gone(m.id, m.model)
    if (now.key !== m.key) throw moved({ ...m, on: now.on }, m.on, { more: true })
    let r
    try { r = await o.ai.reply(m.id, [{ role: 'user', text }], { system, feature: 'insights', signal, small: m.model || null, stays: `This report stays on ${side.name}` }) } catch (e) { if (signal.aborted) throw stopped(); throw e.code === 'missing' ? gone(m.id, m.model) : e }
    if (signal.aborted) throw stopped()
    try { return { r, out: take(ask.jsonIn(r.text)) } } catch (e) { if (i || once) throw fail(`${m.label} didn't answer with something that can be read. Try again, or pick another model.`, 502, 'unreadable') }
  }
}

async function go(side, w, mine, alone) {
  const signal = mine.stop.signal
  // (Asked after every wait, and before anything is written down.)
  const still = () => { if (mine.forgot !== forgot) throw fail('What it was written from was deleted meanwhile, so it wasn\'t kept.'); if (signal.aborted) throw stopped() }
  const { sessions, value } = await insights.scan({ force: true })
  still()
  if (!insights.words().on) throw fail(NOT_KEPT)
  // (A space put on another account since it was begun.)
  const now = agreedOn(sides.sides(), sessions)
  if (keyOf({ ...now, turned: [] }) !== keyOf({ ...w.sides, turned: [] })) throw turnedNow(turnedFrom(w.sides, now), side)
  const every = talksOf(sessions, side)
  if (!every.length) throw fail('There\'s no conversation with an agent long enough to write about yet.')
  const most = await room(w), p = await pace(w.takes)
  still()
  if (most < LEAST - 4000) throw fail(`${w.label} reads too little at a time to write this. Pick another model.`)
  const spent = { reader: { in: 0, out: 0, n: 0 }, writer: { in: 0, out: 0, n: 0 } }
  const count = (k, r) => { spent[k].in += r.usage?.in || 0; spent[k].out += r.usage?.out || 0; spent[k].n++ }
  const last = kept(side.id)
  const people = namesIn([...o.people(), ...((await o.meetings()) || []).flatMap((m) => m.people)])
  still()
  const fine = wordsIn(every.flatMap((x) => [x.place, x.label]))
  const asked = { signal, once: alone, side }

  // The notes on what's new, a few requests at a time, each kept as it comes.
  const all = tidyNotes(notes(side.id), every)
  const { todo, used: talks, of } = choose(every, all, { p, most, since: last ? Date.parse(last.at) : null, alone })
  const sets = ask.batches(todo, p)
  mine.of = todo.length
  let bad = null, missed = 0
  const next = async () => {
    for (let b = sets.shift(); b; b = sets.shift()) {
      let got = []
      try {
        const { r, out } = await answer(w.takes, ask.readAsk(b), asked, (j) => { if (!Array.isArray(j.notes)) throw new Error('no notes'); return j.notes })
        count('reader', r)
        got = out
      } catch (e) { if (e.code !== 'unreadable') { sets.length = 0; throw e } bad = e; missed += b.length }
      still()
      for (const c of b) { const n = note(got.find((x) => x?.id === c.id), c, { people, fine }); if (n) all[c.key] = { sig: sigOf(c), at: Date.now(), note: n } }
      write(side.id, 'notes.json', { v: 1, notes: all })
      mine.done += b.length
    }
  }
  await Promise.all(Array.from({ length: p.at }, next))
  still()
  // (One answer that can't be read isn't the end of it; most of them is.)
  if (missed > todo.length / 3) throw bad
  for (const c of talks) c.note = all[c.key]?.note || null

  // The report, from those.
  mine.phase = 'writing'
  const found = await o.found(side.id)
  still()
  const meets = ((isUsual(side) && await o.meetings()) || []).filter((m) => Date.parse(m.start) >= Date.now() - 30 * DAY).sort((a, b) => Date.parse(a.start) - Date.parse(b.start)).map((m, i) => ({ id: `m${i + 1}`, mid: m.id, title: clip(plain(m.title) || '', 90), start: m.start, people: m.people, items: m.items }))
  const finds = (found?.list || []).filter((f) => f.tab === 'work' && ask.FACT[f.id]).map((f, i) => [`f${i + 1}`, f])
  const places = [...new Map(talks.filter((c) => c.dir).map((c) => [c.dir, c.place]))].map(([dir, name]) => ({ dir, name, known: o.places(dir) })).filter((x) => x.known !== null)
  const written = [...new Set((await Promise.all(places.slice(0, 8).map((x) => o.titles(x.dir)))).flat())]
  still()
  const sent = ask.writeAsk({ from: value.from + 'T12:00', to: value.to + 'T12:00', projects: [...new Set(talks.map((c) => c.place))].slice(0, 12), talks, finds, meets, written, most })
  const { r, out } = await answer(w, sent, asked, (j) => { if (!['areas', 'wrong', 'rules', 'glance'].some((k) => j[k] && typeof j[k] === 'object')) throw new Error('no report'); return j })
  count('writer', r)
  still()
  const of_ = (test) => new Set(finds.filter(([, f]) => test(f)).map(([id]) => id))
  const c = await checked(out, {
    talks: new Map(talks.map((x) => [x.id, x])), meets: new Map(meets.map((x) => [x.id, x])), finds: new Map(finds),
    good: of_((f) => f.id === 'overnight' || (f.id === 'helped' && f.better)), ruled: of_((f) => ['told', 'asked'].includes(f.id) || (f.id === 'helped' && !f.better)),
    tried: of_((f) => ['room', 'overnight', 'long'].includes(f.id)), prompted: of_((f) => ['clash', 'wall', 'start'].includes(f.id)),
    rules: finds.flatMap(([, f]) => (f.id === 'told' ? [f.text] : f.id === 'helped' ? [f.rule] : [])),
    // (An account is only what a finding says of it. One called Work can begin any sentence.)
    names: new Set([...wordsIn(finds.flatMap(([, f]) => (f.id === 'room' ? [f.out.name, f.free.name] : [])))].filter((x) => !['work', 'home', 'team', 'new', 'the', 'my'].includes(x))),
    known: fine, people, fine, places, there: o.there,
  })
  still()
  if (!c.areas.length && !c.wrong.some((x) => !x.finding) && !c.rules.some((x) => !x.finding)) throw fail(`Nothing ${w.label} wrote could be checked against your conversations, so it isn't shown. Try again, or pick another model.`)
  const byId = new Map(finds)
  const key = (id) => { const f = byId.get(id); return `${f.id}:${f.key}` }
  const keyed = (x) => (x.finding ? { ...x, finding: key(x.finding) } : x)
  const examples = (x) => (x.examples ? { ...x, examples: x.examples.map((q) => ({ cite: q.id, quote: q.quote })) } : x)
  const tidy = (xs) => xs.map((x) => examples(keyed(x)))
  const row = (id) => { const t = talks.find((x) => x.id === id); if (t) return { sid: t.sid, kind: t.kind, label: t.label, name: personal(t.name) ? t.place : t.name, place: t.place, cwd: t.cwd, at: new Date(t.end).toISOString(), ...(t.file ? { file: t.file } : {}) }; const m = meets.find((x) => x.id === id); return m && { meeting: m.mid, title: m.title, at: m.start } }
  save(side.id, {
    v: V, at: new Date().toISOString(), by: o.ai.name(w.id, r.usage?.model), reader: w.takes.label, who: w.id, takes: { id: w.takes.id, ...(w.takes.model ? { model: w.takes.model } : {}) }, ran: { writes: { key: w.key, on: w.on }, takes: { key: w.takes.key, on: w.takes.on } }, sides: now, from: value.from, to: value.to,
    n: { sessions: found?.basis?.sessions ?? every.length, meetings: isUsual(side) ? found?.basis?.meetings || 0 : 0, read: talks.length - missed - sent.left, of },
    findings: Object.fromEntries((found?.list || []).filter((f) => f.tab === 'work').map((f) => [`${f.id}:${f.key}`, f])),
    glance: Object.fromEntries(Object.entries(c.glance).map(([k, xs]) => [k, xs.map(keyed)])),
    areas: c.areas, well: tidy(c.well), wrong: tidy(c.wrong), rules: tidy(c.rules), tries: tidy(c.tries), prompts: tidy(c.prompts),
    cites: Object.fromEntries(c.cites.map((id) => [id, row(id)]).filter(([, x]) => x)),
    used: spent, dropped: c.dropped,
  })
  set(side.id, { tries: null })
  if (side.id === sides.MAIN) drop(OLD)
}
const wordsIn = (xs) => new Set(xs.flatMap((x) => String(x || '').toLowerCase().split(/[^\p{L}\p{N}'-]+/u)).filter((x) => x.length > 1))

// ---------- What it's from, gone ----------
// A note goes with its conversation: deleted, or no longer one of this side's last 30 days.
const tidyNotes = (all, talks) => { const here = new Set(talks.map((c) => c.key)); return Object.fromEntries(Object.entries(all).filter(([k]) => here.has(k))) }
// The report without what cites something that's gone, or r itself when nothing is. A conversation is gone
// when its log is. (One that ended over 30 days ago, whose agent tidied its log away as it does, isn't one
// you deleted: its words go, and it can't be opened, but what was written of it stays.)
// other: the conversations that aren't on this side of your work (any more, or for certain): what was written
// of one goes.
export function without(r, { meetings, sids, other = null, now = Date.now(), there = (f) => fs.existsSync(f) }) {
  const cites = {}, lost = new Set(), quiet = new Set()
  for (const [id, x] of Object.entries(r.cites || {})) {
    if (x.meeting) { if (meetings && !meetings.has(x.meeting)) lost.add(id); else cites[id] = x; continue }
    if (other?.has(x.sid)) { lost.add(id); continue }
    if (sids.has(x.sid) || !x.file || there(x.file)) { cites[id] = x; continue }
    if (now - Date.parse(x.at) > 30 * DAY) { quiet.add(id); cites[id] = x.gone ? x : { ...x, name: x.place, gone: true, file: null } } else lost.add(id)
  }
  // (A finding is a count of conversations: with one of them gone it's no longer what was found.)
  const findings = {}, less = new Set()
  for (const [k, f] of Object.entries(r.findings || {})) if ((f.from || []).some((x) => other?.has(x.sid) || (x.sid && x.file && !sids.has(x.sid) && !there(x.file)))) less.add(k); else findings[k] = f
  const words = [...quiet].some((id) => [...(r.wrong || []), ...(r.rules || [])].some((x) => (x.examples || []).some((q) => q.cite === id && q.quote)))
  if (!lost.size && !less.size && !words) return r
  const from = (x) => [...(x.cites || []), ...(x.examples || []).map((q) => q.cite)]
  const hush = (x) => (x.examples ? { ...x, examples: x.examples.map((q) => (quiet.has(q.cite) ? { cite: q.cite } : q)) } : x)
  const left = (xs) => (xs || []).filter((x) => !from(x).some((id) => lost.has(id)) && !(x.finding && less.has(x.finding))).map(hush)
  const out = { ...r, cites, findings, ...Object.fromEntries(['areas', 'well', 'wrong', 'rules', 'tries', 'prompts'].map((k) => [k, left(r[k])])) }
  // (At a glance says what the parts under it do: a line that leans on nothing by name goes too.)
  out.glance = Object.fromEntries(Object.entries(r.glance || {}).map(([k, xs]) => [k, xs.filter((x) => (x.finding ? !less.has(x.finding) : x.cites?.length && !x.cites.some((id) => lost.has(id))))]))
  return ['areas', 'well', 'wrong', 'rules', 'tries', 'prompts'].some((k) => out[k].length) ? out : null
}
// Looked at before it's shown and before it's brought up to date, and saved as it's left.
async function prune(side, scan) {
  if (scan.moved || insights.words().unread) return kept(side.id)
  const r = kept(side.id), all = sides.sides()
  // (Off the disk goes only what's gone: its conversation, its meeting. What isn't on this side today may be again,
  // as a space or an account is put back or has its name again: it stays, and isn't shown.)
  const have = notes(side.id), fits = tidyNotes(have, readable(scan.sessions))
  if (!jobs.has(side.id) && Object.keys(fits).length !== Object.keys(have).length) write(side.id, 'notes.json', { v: 1, notes: fits })
  if (!r) return null
  const list = o.met() ? await o.meetings() : []
  const at = all.length > 1 ? insights.whose() : null, meetings = list && new Set(list.map((m) => m.id))
  const now = without(r, { meetings, sids: new Set() })
  if (now !== r) { if (now) save(side.id, now); else drop(['story.json'], side.id) }
  if (!now || !at) return now
  // (k: which of the kept ones a rule is, as some may not be shown: ruleAt.)
  return without({ ...now, rules: (now.rules || []).map((x, k) => ({ ...x, k })) }, { meetings, sids: new Set(), other: new Set(scan.sessions.filter((s) => at(s) !== side.id).map((s) => s.sessionId)) })
}

// ---------- For the page ----------
// acted: the rules saved from the findings since (findings.js actedOn), so one that's saved says so.
export async function view({ side: at = null, acted = [] } = {}) {
  const all = sides.sides()
  const side = sideOf(at)
  const s = SET(side.id)
  // (Bridge AI closed while it was being written.)
  if (s.going && !jobs.has(side.id)) set(side.id, { going: null, error: { code: 'closed', at: s.going } })
  const scan = await insights.scan({ last: true })
  const mine = talksOf(scan.sessions, side)
  const kept_ = await prune(side, scan)
  // (Said before anything is asked for: what goes in it isn't what it was, so nothing goes till you've looked.)
  const was = kept(side.id), turned = !was || !insights.words().on ? null : turnedFrom(was.sides, agreedOn(all, scan.sessions))
    || (kept_ ? null : 'None of what this report was made from counts here now, so it isn\'t shown. It\'s kept, and is back if that changes back.')
  const r = kept_ && noFiles({ ...kept_, sides: undefined })
  const before = old()
  for (const x of r?.rules || []) if (x.finding && !x.saved) { const a = acted.find((y) => `${y.id}:${y.key}` === x.finding); if (a) x.saved = { text: a.rule || a.text, at: a.at } }
  const is = SET(side.id)
  // Which sides there are to choose between: those with a conversation or a report on them.
  const at_ = insights.whose(all), readsAll = all.length > 1 ? readable(scan.sessions) : []
  const n = new Map()
  let two = 0
  for (const c of readsAll) { const k = at_(c.s); n.set(k, (n.get(k) || 0) + 1); if (k === null && at_.why(c.s) === 'two') two++ }
  const list = all.length > 1 ? all.filter((x) => x.id === side.id || n.get(x.id) || kept(x.id)).map((x) => ({ id: x.id, name: x.name })) : []
  return {
    report: r, job: state(side.id), error: jobs.has(side.id) ? null : is.error || null, weekly: is.weekly === true, asked: is.asked === true, who: r?.who || null, ...(turned ? { turned } : {}),
    ...(is.weekly && (is.tries?.n || 0) > WAITS.length && !jobs.has(side.id) ? { gaveUp: is.tries.at } : {}),
    ...(r ? { with: { who: o.ai.name(r.who), takes: r.takes ? o.ai.name(r.takes.id, r.takes.model) : null, on: { writes: r.ran?.writes.on || null, takes: r.ran?.takes.on || null } } } : {}),
    words: insights.words().on, reads: mine.length, new: r ? mine.filter((c) => c.end > Date.parse(r.at)).length : null, old: side.id === sides.MAIN && before ? { at: before.generatedAt } : null,
    side: side.id, sides: list.length > 1 ? list : [], ...(all.length > 1 && n.get(null) ? { unknown: n.get(null), two } : {}),
  }
}
export function choice({ side = null, weekly, asked } = {}) {
  const { id } = sideOf(side)
  if (weekly === true && !kept(id)) throw fail('Write one first: it\'s brought up to date from then on.', 409)
  set(id, { ...(typeof weekly === 'boolean' ? { weekly: weekly || null, asked: true, tries: null, ...(SET(id).error?.alone ? { error: null } : {}) } : {}), ...(asked === true ? { asked: true } : {}) })
}
// A rule of the report's, saved: said on it from then on.
export const ruleAt = (i, side) => { const r = kept(sideOf(side).id); const x = r?.rules?.[Number(i)]; return x && !x.finding ? { at: r.at, x } : null }
export function ruleSaved(text, at, saved, side) { const { id } = sideOf(side); const r = kept(id), x = r?.at === at && r.rules?.find((y) => !y.finding && y.text === text); if (!x) return; x.saved = saved; save(id, r) }

// Every hour (index.js): each side's brought up to date by itself, a week after the last, when you've said
// so and there's something new. One that fails is tried again after a day, three and a week, and then not
// until you do it (view gaveUp). A model that isn't running, or runs somewhere else than it did, costs no
// try: it's looked for again in an hour. Nor does it when your spaces are on other accounts than they were
// (turnedFrom): nothing is sent then until you've written it again yourself.
const WAITS = [DAY, 3 * DAY, 7 * DAY]
export async function weekly(now = Date.now()) {
  let begun = false
  const all = sides.sides()
  // (A side no space is on any more, nor any account: what's left of it goes with what it's from, 30 days after
  // it was written at the latest: an account put back until then has its report back.)
  const scan = insights.words().on ? await insights.scan({ quiet: true }) : null
  if (!scan) return false
  for (const x of [...all, ...keptSides().filter((id) => !all.some((y) => y.id === id)).map((id) => ({ id }))]) {
    const talks = talksOf(scan.sessions, x)
    // (Kept and nothing of it shown now: it isn't written over by itself either, as it may be back.)
    const shown = await prune(x, scan).catch(() => true)
    const r = kept(x.id)
    const { left } = SET(x.id)
    if (!x.name) { if (!left) set(x.id, { left: now }); if (!talks.length && (!r || (left && now - left > 30 * DAY))) forgetSide(x.id); continue }
    if (left) set(x.id, { left: null })
    const s = SET(x.id), tried = s.tries?.n || 0
    if (s.weekly !== true || !r || !shown || jobs.has(x.id) || now - Date.parse(r.at) < 7 * DAY) continue
    if (tried > WAITS.length || (tried && now - s.tries.at < WAITS[tried - 1])) continue
    if (!talks.some((c) => c.end > Date.parse(r.at))) continue
    try { await begin({ side: x.id }, { alone: true }); begun = true } catch (e) {
      if (!['missing', 'who', 'model', 'moved'].includes(e.code)) throw e
      set(x.id, { error: { text: e.message, at: new Date(now).toISOString(), code: e.code === 'moved' ? 'moved' : 'missing', alone: true, ...(e.data?.model ? { model: e.data.model } : {}) } })
    }
  }
  return begun
}

// Gone with the record of your time, on every side: the report, the notes and the write-ups from before,
// what was chosen for it (each week too: that's asked about again), and one being written now.
const forgetSide = (id) => { let bad = drop(['story.json', 'notes.json', 'writing.json', 'findings.json'], id); if (id !== sides.MAIN && !bad) try { fs.rmdirSync(dirOf(id)) } catch (e) { if (!['ENOENT', 'ENOTEMPTY'].includes(e.code)) bad = e } return bad }
export function forget() {
  forgot++
  for (const j of jobs.values()) j.stop.abort()
  const bad = [drop([...OLD, 'story.json', 'notes.json', 'writing.json']), ...keptSides().map(forgetSide)].find(Boolean)
  if (bad) throw fail(`The report couldn't be deleted from the disk just now (${bad.code || 'failed'}). Try again.`, 500)
}
