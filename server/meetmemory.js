// Meeting memory: the names and terms that come up in your meetings (people, companies, products,
// jargon), how speech to text mishears them, and a note on each ("my company", "LAM's buyer").
// It's yours to edit (on Memory's page) and it grows by itself: a word you fix in a transcript
// with Remember on is kept, and each summary adds the names it found and the mishearings it spotted.
//
// It's used three ways: the speech engine is told how to spell them; transcripts show them fixed
// (transcript.jsonl keeps what was heard, so a fix can be undone); and the model writing notes or
// answering questions is told who and what they are.
// A meeting's tags (the organizations and projects it's with or about, meetings.js) narrow all
// three: with any, another organization's or project's mishearings aren't written as it in that
// meeting's transcript, and it isn't brought up from a word that only sounds like it (scope).
//
// Its page (memoryview.js) gives each name a kind (a person, an organization, a project or product, a
// term) and the dictations it came up in as well as the meetings, and an "About you" made from it
// goes with what the models are told.
//
// Kept in <data>/meetings/memory.json: { terms: [{ id, term, kind, heard: [], also: [], note,
// source: you | learned, seen, meetings: [ids], dictations: [ids], keep, updatedAt }], apart:
// [[id, id]], aboutYou: { text, draft, names, at, off }, dictationsAt }. also: other ways it's written
// ("Priya" for "Priya Shah"), not mishearings, so a transcript never has them changed. keep: you
// said to keep it when the tidy-up offered to take it out. apart: two you said aren't the same.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { DATA, writeFileAtomic } from './paths.js'
import { undoable } from './undoonce.js'
import * as trash from './trash.js'

const FILE = path.join(DATA, 'meetings', 'memory.json')
const MAX = 2000
let terms = null
let rest = { apart: [], aboutYou: null, dictationsAt: null } // the rest of the file
let version = 0 // goes up with every change, so cached transcripts know to look again
let matchers = new Map() // a scope's key ('' for none) -> its matcher
let namer = null

function load() {
  if (terms) return terms
  try {
    const j = JSON.parse(fs.readFileSync(FILE, 'utf8'))
    terms = j.terms || []
    rest = { apart: Array.isArray(j.apart) ? j.apart : [], aboutYou: j.aboutYou || null, dictationsAt: j.dictationsAt || null }
  } catch { terms = [] }
  return terms
}
// quiet: nothing a transcript shows changed (a dictation noted, About you, one kept or kept apart),
// so cached transcripts and the names looked for stay as they are.
function store({ quiet = false } = {}) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true })
  writeFileAtomic(FILE, JSON.stringify({ terms, ...rest }, null, 2))
  if (quiet) return
  version++
  matchers = new Map()
  namer = null
}
const clean = (s, n = 80) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n)
const low = (s) => clean(s).toLowerCase().replace(/[\s-]+/g, ' ')
// By its name, or another way it's written (a name merged into it).
const find = (term) => load().find((t) => low(t.term) === low(term)) || load().find((t) => (t.also || []).some((a) => low(a) === low(term)))
const variants = (list, but) => [...new Set([].concat(list || []).map((h) => clean(h, 60)).filter((h) => h.length >= 2 && low(h) !== low(but)))]

// What kind of name it is, from what a summary or the page calls it.
export const KINDS = ['person', 'org', 'project', 'term']
const KIND = { person: 'person', people: 'person', org: 'org', organization: 'org', organizations: 'org', organisation: 'org', organisations: 'org', company: 'org', project: 'project', projects: 'project', product: 'project', products: 'project', term: 'term', terms: 'term' }
export const kindOf = (k) => KIND[String(k || '').toLowerCase()] || null

export const changed = () => version
// Read again from the disk when next asked: after a restore (backupfolder.js) added names to it.
export function reload() { terms = null; version++; matchers = new Map(); namer = null }
export function list() {
  return [...load()].sort((a, b) => (a.source === b.source ? 0 : a.source === 'you' ? -1 : 1) || (b.seen || 0) - (a.seen || 0) || a.term.localeCompare(b.term))
}

// A term, or more about one already here: how it's misheard, a note, its kind, another way it's
// written, a meeting or a dictation it came up in. A misheard version belongs to one term only, so
// giving it to this one takes it from another. A kind you gave stays; a learned one fills an empty one.
export function add({ term, heard = [], note = '', kind = null, also = [] } = {}, { source = 'you', meeting = null, dictation = null } = {}) {
  const name = clean(term, 60)
  if (name.length < 2) throw new Error('A name or term, please')
  const vs = variants(heard, name)
  for (const t of load()) if (low(t.term) !== low(name)) t.heard = t.heard.filter((h) => !vs.some((v) => low(v) === low(h)))
  let t = find(name)
  if (!t) {
    if (load().length >= MAX) throw new Error('Memory is full; remove some names first')
    t = { id: crypto.randomBytes(4).toString('hex'), term: name, heard: [], note: '', source, seen: 0, meetings: [], updatedAt: null }
    terms.push(t)
  }
  for (const v of vs) if (!t.heard.some((h) => low(h) === low(v))) t.heard.push(v)
  for (const a of variants(also, t.term)) if (!(t.also || []).some((x) => low(x) === low(a))) t.also = [...(t.also || []), a]
  // A note learned from a meeting fills an empty one, or replaces an older learned one: never yours.
  if (note && (source === 'you' || !t.note || (t.source === 'learned' && t.noteBy !== 'you'))) { t.note = clean(note, 200); t.noteBy = source }
  const k = kindOf(kind)
  if (k && (source === 'you' || !t.kind)) { t.kind = k; if (source === 'you') t.kindBy = 'you' }
  if (source === 'you') t.source = 'you'
  if (meeting && !t.meetings.includes(meeting)) { t.meetings = [...t.meetings, meeting].slice(-50); t.seen = (t.seen || 0) + 1 }
  if (dictation && !(t.dictations || []).includes(dictation)) t.dictations = [...(t.dictations || []), dictation].slice(-50)
  t.updatedAt = new Date().toISOString()
  store()
  return t
}

// Your edit of one: its spelling, how it's misheard, its note, its kind. Edited by you, it's yours.
export function update(id, { term, heard, note, kind } = {}) {
  const t = load().find((x) => x.id === id)
  if (!t) throw new Error('No such name in memory')
  if (term != null) {
    const name = clean(term, 60)
    if (name.length < 2) throw new Error('A name or term, please')
    const other = find(name)
    if (other && other !== t) throw new Error(`"${other.term}" is in memory already`)
    t.term = name
  }
  if (heard != null) {
    const vs = variants(heard, t.term)
    for (const x of load()) if (x !== t) x.heard = x.heard.filter((h) => !vs.some((v) => low(v) === low(h)))
    t.heard = vs
  }
  if (note != null) { t.note = clean(note, 200); t.noteBy = 'you' }
  if (kind != null) {
    if (kind && !kindOf(kind)) throw new Error('A person, an organization, a project or a term, please')
    if (kindOf(kind)) { t.kind = kindOf(kind); t.kindBy = 'you' } else { delete t.kind; delete t.kindBy }
  }
  t.source = 'you'
  t.updatedAt = new Date().toISOString()
  store()
  return t
}

// ---------- Taken out, tidied up, merged: kept 30 days ----------
// To Recently Deleted (trash.js), one or a whole Tidy Up at once, and back as they were, one at a time
// too: where each was, under its own id, so what points at it (a project, its notes, their pages in a
// vault) finds it again. A name learned again meanwhile is the one that stays; the one taken out waits.
// Nothing of them is kept anywhere else, so deleted for good there, they're gone.
const takeOut = (ids) => {
  const gone = new Set(ids)
  if (!load().some((t) => gone.has(t.id))) return
  const [ts, ps] = [terms, rest.apart]
  terms = ts.filter((t) => !gone.has(t.id))
  rest.apart = ps.filter((p) => !p.some((x) => gone.has(x)))
  try { store() } catch (e) { terms = ts; rest.apart = ps; throw e }
}
const byTerm = (s) => load().find((t) => low(t.term) === low(s))
const sameTwo = (p, q) => p.every((x) => q.includes(x))
const holds = (id) => (e) => (e.kind === 'name' ? e.data.items.some((x) => x.id === id) : e.kind === 'merge' && e.data.from.id === id)
// The one it was said not to be waits in Recently Deleted too: that brings the pair when it's back.
function handOn(p, gone) {
  const e = [...trash.waiting('name'), ...trash.waiting('merge')].find(holds(gone))
  const add = (x) => (x.id !== gone || x.apart.some((q) => sameTwo(p, q)) ? x : { ...x, apart: [...x.apart, p] })
  if (e) trash.note(e.id, e.kind === 'name' ? { items: e.data.items.map(add) } : { from: add(e.data.from) })
}
// Put in where it was, with the ones it was said not to be; a mishearing another has by now stays there.
function putIn({ t, n, apart }) {
  const theirs = new Set(load().flatMap((x) => x.heard).map(low))
  const back = { ...t, heard: t.heard.filter((h) => !theirs.has(low(h))) }
  terms = trash.putBackIn(terms, back, n)
  for (const p of apart) {
    const gone = p.find((id) => !terms.some((x) => x.id === id))
    if (gone) handOn(p, gone)
    else if (!rest.apart.some((q) => sameTwo(p, q))) rest.apart = [...rest.apart, p]
  }
  return back.heard.length !== t.heard.length
}
// (Not all of it written: read again from the disk, so the next try starts from what's there.)
const orAsItWas = (fn) => (...a) => { try { return fn(...a) } catch (e) { reload(); throw e } }
const keepNames = trash.records('name', {
  out: ({ items, kept = [] }) => { takeOut(items.map((x) => x.id)); if (kept.length) flagKept(kept, true) },
  back: orAsItWas(({ items, kept = [], all }) => {
    const names = [], there = [], stays = []
    let since = false, put = false
    for (const x of [...items].sort((a, b) => a.n - b.n)) {
      if (load().some((t) => t.id === x.id)) { names.push(x.t.term); continue }
      const now = byTerm(x.t.term)
      if (now) { there.push(now.term); stays.push(x.id); continue }
      if (putIn(x)) since = true
      put = true
      names.push(x.t.term)
    }
    if (!names.length) throw Object.assign(new Error(there.length === 1 ? `"${there[0]}" is in memory already` : 'Those names are all in memory already'), { status: 409, code: 'there' })
    // (All of a Tidy Up taken back: what it kept is offered again.)
    if (kept.length && items.length === all) flagKept(kept, false)
    if (put) store()
    return { title: names[0], names, there, stays, ...(since ? { since } : {}) }
  }),
  view: (e) => (e.data.items.length > 1 ? { several: e.data.items.map((x) => ({ id: x.id, title: x.t.term })) } : { title: e.data.items[0].t.term }),
  // One deleted for good takes with it the ones merged into it before: they're that one too.
  owns: (e, y) => y.kind === 'merge' && e.data.items.some((x) => x.id === y.data.into),
})
const flagKept = (ids, on) => {
  const these = new Set(ids)
  for (const t of load()) if (these.has(t.id)) { if (on) t.keep = true; else delete t.keep }
  store({ quiet: true })
}
const asKept = (t) => ({ id: t.id, t: { ...t }, n: terms.indexOf(t), apart: rest.apart.filter((p) => p.includes(t.id)) })
export async function remove(id) {
  const t = load().find((x) => x.id === id)
  if (!t) throw new Error('No such name in memory')
  return { ok: true, kept: await keepNames(t.term, { items: [asKept(t)], all: 1 }) }
}
// The tidy-up as you looked it over: these taken out, those kept as they are and not offered again.
// -> { removed, kept: its id in Recently Deleted, or with none taken out undo, the key that offers them again }
export async function tidy(out = [], stay = []) {
  const gone = new Set([].concat(out || []).map(String)), these = new Set([].concat(stay || []).map(String))
  const items = load().filter((t) => gone.has(t.id)).map(asKept)
  const kept = load().filter((t) => these.has(t.id) && !gone.has(t.id) && !t.keep).map((t) => t.id)
  if (items.length) return { removed: items.length, stayed: kept.length, kept: await keepNames(items.length === 1 ? items[0].t.term : 'Tidy Up', { items, kept, all: items.length }) }
  if (!kept.length) return { removed: 0, stayed: 0 }
  flagKept(kept, true)
  return undoable({ removed: 0, stayed: kept.length }, () => flagKept(kept, false))
}

// What points at a name elsewhere (projmemory.js: a project's link, and notes about someone), to follow
// when two become one: points(id) -> what does, move(from, into), back(what, from, into).
let pointing = null
export const whenMerged = (o) => { pointing = o }
// What a merge changes in the one that stays, as it was before.
const FOLDED = ['also', 'heard', 'note', 'noteBy', 'kind', 'kindBy', 'meetings', 'seen', 'dictations', 'source', 'keep', 'updatedAt']
const pick = (t) => Object.fromEntries(FOLDED.filter((k) => t[k] !== undefined).map((k) => [k, t[k]]))
const setAll = (t, o) => { for (const k of FOLDED) if (o[k] === undefined) delete t[k]; else t[k] = o[k] }
function folded(a, b) {
  const x = pick(a)
  x.also = variants([...(a.also || []), b.term, ...(b.also || [])], a.term)
  x.heard = variants([...a.heard, ...b.heard], a.term)
  if (!a.note && b.note) { x.note = b.note; x.noteBy = b.noteBy }
  if (!a.kind && b.kind) { x.kind = b.kind; if (b.kindBy) x.kindBy = b.kindBy }
  x.meetings = [...new Set([...a.meetings, ...b.meetings])].slice(-50)
  x.seen = x.meetings.length
  const ds = [...new Set([...(a.dictations || []), ...(b.dictations || [])])].slice(-50)
  if (ds.length) x.dictations = ds
  if (b.source === 'you') x.source = 'you'
  if (b.keep) x.keep = true
  x.updatedAt = new Date().toISOString()
  return x
}
// And taken back: what the merge gave it goes, what it had comes back, and what changed on it since stays.
function unfolded(now, was, after) {
  const x = pick(now)
  let since = false
  for (const k of ['also', 'heard', 'meetings', 'dictations']) {
    const [n, w, a] = [now[k] || [], was[k] || [], after[k] || []]
    const list = [...w.filter((y) => n.includes(y) || !a.includes(y)), ...n.filter((y) => !a.includes(y) && !w.includes(y))]
    if (list.length || was[k]) x[k] = list; else delete x[k]
  }
  // (Yours by the merge, and touched since: it stays yours.)
  const touched = now.updatedAt !== after.updatedAt
  for (const ks of [['note', 'noteBy'], ['kind', 'kindBy'], ['source'], ['keep']]) {
    if (ks.every((k) => was[k] === after[k]) || (touched && ks[0] === 'source')) continue
    if (ks.some((k) => now[k] !== after[k])) { since = true; continue }
    for (const k of ks) x[k] = was[k]
  }
  x.seen = Math.max(0, (was.seen || 0) + (now.seen || 0) - (after.seen || 0))
  if (!touched) x.updatedAt = was.updatedAt
  return { x, since }
}
const keepMerge = trash.records('merge', {
  out: ({ from, into, after }) => {
    const a = load().find((x) => x.id === into)
    if (a && terms.some((x) => x.id === from.id)) {
      const had = pick(a)
      setAll(a, after)
      try { takeOut([from.id]) } catch (e) { setAll(a, had); throw e }
    }
    pointing?.move(from.id, into)
  },
  // (An older merge is taken back before what was done to the one it went into: that one first.)
  back: orAsItWas(({ from, into, name, was, after, points }) => {
    const a = load().find((x) => x.id === into)
    if (!a && trash.find(holds(into))) throw Object.assign(new Error(`"${name}" isn't in memory now: it was taken out or merged since. Restore that first.`), { status: 409, code: 'first' })
    let since = false
    if (!load().some((x) => x.id === from.id)) {
      const now = byTerm(from.t.term)
      if (now) throw Object.assign(new Error(`"${now.term}" is in memory already`), { status: 409, code: 'there' })
      if (a) { const un = unfolded(a, was, after); setAll(a, un.x); since = un.since }
      if (putIn(from)) since = true
      store()
    }
    if (a && points && pointing?.back(points, from.id, into).since) since = true
    return { title: from.t.term, into: a?.term || null, ...(since ? { since } : {}) }
  }),
  view: (e) => ({ into: load().find((x) => x.id === e.data.into)?.term || e.data.name }),
  owns: (e, y) => y.kind === 'merge' && y.data.into === e.data.from.id,
})
// Two that are the same: the second goes into the first, its spelling kept as another way it's
// written (not a mishearing), with its mishearings, note (when the first has none), kind, meetings
// and dictations. Kept 30 days, to be two again. -> the one that stays, and kept
export async function merge(into, from) {
  const a = load().find((x) => x.id === into), b = load().find((x) => x.id === from)
  if (!a || !b) throw new Error('No such name in memory')
  if (a === b) throw new Error('That\'s the same one')
  const kept = await keepMerge(b.term, { from: asKept(b), into: a.id, name: a.term, was: pick(a), after: folded(a, b), points: pointing?.points(b.id) || null })
  return { ...a, kept }
}
// Two that look alike but aren't the same: never offered as the same again (until that's undone).
export function apart(a, b) {
  if (!load().some((x) => x.id === a) || !load().some((x) => x.id === b)) throw new Error('No such name in memory')
  const is = (p) => p.includes(a) && p.includes(b)
  if (rest.apart.some(is)) return { ok: true }
  rest.apart.push([a, b])
  store({ quiet: true })
  return undoable({ ok: true }, () => { load(); rest.apart = rest.apart.filter((p) => !is(p)); store({ quiet: true }) })
}
export function aparts() { load(); return rest.apart }

// Text with every misheard version (whole words, any case, spaces or hyphens between its words)
// written the way it should be.
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const words = (keys) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${keys.sort((a, b) => b.length - a.length).map((h) => h.split(' ').map(esc).join('[\\s-]+')).join('|')})(?![\\p{L}\\p{N}])`, 'giu')
function build(skip) {
  const map = new Map()
  for (const t of load()) if (!skip?.has(t.id)) for (const h of t.heard) map.set(low(h), t.term)
  if (!map.size) return { re: null, map }
  return { re: words([...map.keys()]), map }
}
// scope: a meeting's (scope below), whose other organizations and projects aren't written in.
export function fix(text, scope = null) {
  if (!text) return text
  const k = scope?.key || ''
  let matcher = matchers.get(k)
  if (!matcher) { matcher = build(scope?.skip); matchers.set(k, matcher); if (matchers.size > 50) matchers.delete(matchers.keys().next().value) }
  if (!matcher.re) return text
  return String(text).replace(matcher.re, (m) => matcher.map.get(low(m)) ?? m)
}

// ---------- A meeting's tags ----------
// An organization or a project (or product), by its kind: what a meeting's tags are.
const TAGGED = new Set(['org', 'project'])
const named = (t, names) => names.some((n) => low(n) === low(t.term) || (t.also || []).some((a) => low(a) === low(n)))
// What a meeting's tags (names) leave out: with any, every organization and project memory has that
// isn't one of them (skip, their ids), so their mishearings aren't written as them; null with none,
// for everything as before. key: the same for the same tags, while memory doesn't change.
export function scope(names = []) {
  const ns = [...new Set([].concat(names || []).map((n) => clean(n, 60)).filter(Boolean))]
  if (!ns.length) return null
  const skip = new Set(load().filter((t) => TAGGED.has(t.kind) && !named(t, ns)).map((t) => t.id))
  return { key: `${version}:${ns.map(low).sort().join('|')}`, skip, names: ns }
}
// The term memory has for a name (by its spelling or another way it's written), or null.
export function termOf(name) { const t = find(clean(name, 60)); return t ? { id: t.id, term: t.term, kind: t.kind || null } : null }
// The organizations and projects memory has, the ones in most meetings first: what a tag is
// offered from.
export const tagTerms = () => list().filter((t) => TAGGED.has(t.kind)).sort((a, b) => (b.meetings?.length || 0) - (a.meetings?.length || 0)).map((t) => ({ term: t.term, kind: t.kind }))
// The organization an address's domain is (northwind.com, mail.northwind-traders.co.uk: Northwind
// Traders), when memory has one by that name; else null.
const squash = (s) => low(s).replace(/[^\p{L}\p{N}]/gu, '')
export function orgOfDomain(domain) {
  const parts = String(domain || '').toLowerCase().split('.').filter(Boolean)
  if (parts.length < 2) return null
  // The name before its ending: northwind of northwind.com, of mail.northwind.co.uk too.
  const at = parts.length >= 3 && parts.at(-1).length === 2 && parts.at(-2).length <= 3 ? parts.length - 3 : parts.length - 2
  const label = squash(parts[at])
  if (label.length < 3) return null
  const hit = (n) => { const x = squash(n); return x === label || (label.length >= 4 && x.startsWith(label)) || (x.length >= 4 && label.startsWith(x)) }
  const t = list().find((x) => x.kind === 'org' && [x.term, ...(x.also || [])].some(hit))
  return t ? t.term : null
}

// For the speech engine: the names to listen for, yours first, then the ones that come up most,
// up to about `room` characters. first: a meeting's tags, before them all.
export function hint(room = 300, first = []) {
  const out = []
  let used = 0
  const all = [...[].concat(first || []).map((n) => clean(n, 60)).filter(Boolean), ...list().map((t) => t.term)]
  for (const n of all) {
    if (out.some((x) => low(x) === low(n))) continue
    if (used + n.length + 2 > room) break
    out.push(n)
    used += n.length + 2
  }
  return out.join(', ')
}

// For the model: About you (when it's on), then the names from memory that this text mentions
// (or mishears, or writes another way), with their notes, and every one of yours that has a note.
// tags: the meeting's, which come first, each with its note. An organization or a project that
// isn't one of them is there only when it's said by name: not from a word that sounds like it, nor
// for a note of yours alone.
export function about(text, max = 40, { tags = [] } = {}) {
  const s = String(text || '').toLowerCase()
  const said = (w) => w && s.includes(low(w))
  const ts = [].concat(tags || []).filter(Boolean)
  const mine = (t) => ts.length > 0 && named(t, ts)
  const away = (t) => TAGGED.has(t.kind) && !mine(t)
  const pick = list().filter((t) => mine(t) || said(t.term) || (t.also || []).some(said) || (!away(t) && (t.heard.some(said) || (t.source === 'you' && t.note))))
    .sort((a, b) => Number(mine(b)) - Number(mine(a))).slice(0, max)
  const me = persona()
  const names = pick.length ? `Names and terms from my meeting memory (spell them this way, and they may have been misheard as shown):\n${pick.map((t) => `- ${t.term}${t.note ? `: ${t.note}` : ''}${t.heard.length ? ` (heard as ${t.heard.slice(0, 4).map((h) => `"${h}"`).join(', ')})` : ''}`).join('\n')}` : ''
  // With tags: what the meeting is with or about, and that the rest of the background isn't, so an
  // organization About you names isn't taken for part of it.
  const keep = ts.length ? `This meeting is with or about ${ts.join(', ')}. Another organization, customer or project named in this background isn't part of it unless the meeting itself names it.` : ''
  return [me && `About me, from my memory in Bridge AI:\n${me}`, names, keep].filter(Boolean).join('\n\n')
}

// ---------- About you ----------
// A few lines on who you are, what you work on and who you deal with most, made from memory on this
// computer (memoryview.js writes the draft) or written by you, and used unless it's switched off:
// with what the models writing notes and tidying dictation are told, and in Chief of Staff's folder.
export function aboutYou() {
  load()
  const a = rest.aboutYou || {}
  return { text: a.text ?? made(a), draft: made(a), yours: a.text != null, on: !a.off, at: a.at || null }
}
// The one made from memory: the draft, and under it the lines you had Bridge AI remember about how you
// work (Insights' Remember This), which a fresh draft keeps.
const made = (a) => {
  const mine = Array.isArray(a?.added) ? a.added.join('\n') : ''
  return mine ? [String(a.draft || '').slice(0, 1999 - mine.length).trim(), mine].filter(Boolean).join('\n') : a?.draft || ''
}
export function persona() {
  load()
  return !rest.aboutYou?.off ? String(rest.aboutYou?.text ?? made(rest.aboutYou)).trim().slice(0, 2000) : ''
}
// Yours: text (empty, or the draft as it is, goes back to the one made from memory) and on.
export function setAboutYou({ text, on } = {}) {
  load()
  const a = { ...(rest.aboutYou || {}) }
  if (text != null) {
    const s = String(text).replace(/\r\n/g, '\n').trim().slice(0, 2000)
    // (Emptied: the draft again, without what was remembered. Written by you: those lines are in it,
    // as you left them.)
    if (!s) { delete a.text; delete a.added } else if (s === made(a).trim()) delete a.text
    else { a.text = s; delete a.added }
  }
  if (on != null) { if (on) delete a.off; else a.off = true }
  rest.aboutYou = a
  store({ quiet: true })
  return aboutYou()
}
// A line about how you work, that you pressed Remember This for (Insights › Worth Trying):
// at the end of what you wrote, or under the draft. Never added by itself. -> { added } or { already }.
const ADDED_MOST = 8
export function addAboutYou(line) {
  load()
  const t = clean(line, 220)
  if (!t) throw Object.assign(new Error('Nothing to remember'), { status: 400 })
  const a = { ...(rest.aboutYou || {}) }
  if ((a.text ?? made(a)).split('\n').some((l) => l.trim() === t)) return { already: true }
  const full = () => Object.assign(new Error('About You is full. Shorten it in Memory › About You first.'), { status: 409, code: 'full' })
  if (a.text != null) {
    if (a.text.length + t.length + 1 > 2000) throw full()
    a.text = `${a.text.trim()}\n${t}`
  } else {
    if ((a.added || []).length >= ADDED_MOST) throw full()
    a.added = [...(a.added || []), t]
  }
  rest.aboutYou = a
  store({ quiet: true })
  return { added: true }
}
// The draft, and the names in it (for tidying dictation, which only needs how they're spelled).
export function setDraft(text, names = []) {
  load()
  const s = String(text || '').trim().slice(0, 2000)
  const ns = [...new Set([].concat(names || []).map((n) => clean(n, 60)).filter(Boolean))].slice(0, 30)
  if ((rest.aboutYou?.draft || '') === s && JSON.stringify(rest.aboutYou?.names || []) === JSON.stringify(ns)) return false
  rest.aboutYou = { ...(rest.aboutYou || {}), draft: s, names: ns, at: new Date().toISOString() }
  store({ quiet: true })
  return true
}
export const personaNames = () => (persona() ? rest.aboutYou?.names || [] : [])

// ---------- Dictations ----------
// The names you said in dictations: each one's dictations, as the meetings it came up in are kept.
// Only names memory has already; a dictation is what speech to text heard, with no model to say
// what's a name, so nothing new is learned from one but a word you fix in it (add, with dictation).
function names() {
  const map = new Map()
  for (const t of load()) for (const w of [t.term, ...(t.also || [])]) if (low(w).length >= 2) map.set(low(w), [...(map.get(low(w)) || []), t])
  return map.size ? { re: words([...map.keys()]), map } : { re: null, map }
}
export function mentions(dictations = []) {
  namer ||= names()
  let n = 0, latest = rest.dictationsAt
  for (const d of dictations) {
    if (!d?.id) continue
    if (d.at && (!latest || d.at > latest)) latest = d.at
    if (!namer.re) continue
    for (const m of new Set(String(d.text || '').match(namer.re) || [])) {
      for (const t of namer.map.get(low(m)) || []) if (!(t.dictations || []).includes(d.id)) { t.dictations = [...(t.dictations || []), d.id].slice(-50); n++ }
    }
  }
  const moved = latest !== rest.dictationsAt
  rest.dictationsAt = latest
  if (n || moved) store({ quiet: true })
  return n
}
export function dictationsAt() { load(); return rest.dictationsAt }
// A dictation that's gone (deleted, or older than they're kept): out of every name's list.
export function forgetDictations(ids) {
  const gone = new Set([].concat(ids || []))
  let n = 0
  for (const t of load()) if (t.dictations?.some((d) => gone.has(d))) { t.dictations = t.dictations.filter((d) => !gone.has(d)); n++ }
  if (n) store({ quiet: true })
  return n
}

// ---------- What isn't worth keeping ----------
// Why a name adds nothing to memory, or null: speech to text spells it right by itself and it says
// nothing about your work. A country, region or continent; a language or nationality; a day, a
// month, a quarter or a year; an everyday acronym, title or word. Places, languages, days and
// months in English and the languages Bridge AI writes notes in, from the system's own lists (Intl).
const LANGS = ['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'hi', 'ja', 'zh', 'ko', 'ar']
const M49 = ['001', '002', '005', '009', '011', '013', '014', '015', '017', '018', '019', '021', '029', '030', '034', '035', '039', '053', '054', '057', '061', '142', '143', '145', '150', '151', '154', '155', '202', '419']
const PLACES = 'US, USA, UK, UAE, Britain, Great Britain, England, Scotland, Wales, Northern Ireland, America, EMEA, APAC, LATAM, Americas, Middle East'
const PEOPLES = 'American, British, European, Canadian, Australian, Asian, African, Mexican, Brazilian, Indian, Israeli, Irish, Scottish, Welsh, Swiss, Belgian, Austrian, Pakistani, Nigerian, Kenyan, Egyptian, Saudi, Emirati, Singaporean, Argentine, Argentinian, Chilean, Colombian, Peruvian, Cuban, New Zealander, South African, Latin American'
const COMMON = new Set(('ai api apis app apps ceo cto cfo coo cpo cmo cio ciso cro vp svp evp avp gm md hr pr qa ui ux saas paas iaas b2b b2c d2c kpi kpis okr okrs roi mvp pdf pdfs url urls faq faqs eta eod eow eom asap fyi tbd tba pm pms po sow nda ndas rfp rfps rfi poc pocs sla slas it id ids ok okay usd eur gbp inr jpy cny aud cad q&a ama agm sme smes smb smbs crm erp sdk sdks cli gpu gpus cpu cpus ram ssd llm llms ml nlp vr iot gdpr hipaa ipo m&a gtm arr mrr cac ltv nps csat dau mau p&l capex opex '
  + 'mr mrs ms dr prof sir madam team teams product products engineering marketing sales finance legal design operations ops support roadmap strategy board budget launch beta alpha demo sprint standup retro review meeting meetings call email agenda deck slides doc docs spreadsheet dashboard report update plan morning afternoon evening today tomorrow yesterday weekend').split(' '))
const TIME = /^(q[1-4]|h[12]|fy\s?'?\d{2,4}|cy\s?\d{2,4}|q[1-4]\s?'?\d{2,4}|\d{4}s?|'\d{2}|\d{1,2}\s?(am|pm)|ytd|qtd|mtd|yoy|mom|qoq|wow)$/
const AMOUNT = /^[\d\s.,:%$€£¥₹+-]+[kmb]?$/
const fold = (s) => low(s).replace(/[.'’]/g, '').normalize('NFKD').replace(/\p{M}/gu, '')
let plainSets = null
function sets() {
  if (plainSets) return plainSets
  const place = new Set(PLACES.split(', ').map(fold)), lang = new Set(PEOPLES.split(', ').map(fold)), time = new Set()
  const AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const pairs = [...AZ].flatMap((a) => [...AZ].map((b) => a + b))
  for (const l of LANGS) {
    try {
      for (const style of ['long', 'short']) {
        const r = new Intl.DisplayNames([l], { type: 'region', fallback: 'none', style })
        for (const c of [...pairs, ...M49]) { const n = r.of(c); if (n && c !== 'ZZ') place.add(fold(n)) }
      }
      const g = new Intl.DisplayNames([l], { type: 'language', fallback: 'none' })
      for (const c of pairs) { let n; try { n = g.of(c.toLowerCase()) } catch { /* not a code here */ } if (n) lang.add(fold(n)) }
      for (const month of ['long', 'short']) for (let m = 0; m < 12; m++) time.add(fold(new Intl.DateTimeFormat(l, { month, timeZone: 'UTC' }).format(Date.UTC(2024, m, 15))))
      for (const weekday of ['long', 'short']) for (let d = 0; d < 7; d++) time.add(fold(new Intl.DateTimeFormat(l, { weekday, timeZone: 'UTC' }).format(Date.UTC(2024, 0, 1 + d))))
    } catch { /* a system without that language: the others */ }
  }
  plainSets = { place, lang, time }
  return plainSets
}
export function plain(name) {
  const k = fold(name)
  const s = sets()
  if (TIME.test(k) || s.time.has(k)) return 'time'
  if (k.length < 2 || AMOUNT.test(k)) return 'common'
  if (s.place.has(k)) return 'place'
  if (s.lang.has(k)) return 'language'
  if (COMMON.has(k)) return 'common'
  return null
}
// The same for a name of a kind: a person can be called what a place or a language is (Jordan,
// Georgia), so for one of those only a time or an everyday word counts.
export function plainFor(name, kind) {
  const why = plain(name)
  return kind === 'person' && (why === 'place' || why === 'language') ? null : why
}

// What a summary found: names by kind (people, organizations, projects and products, terms; or
// names, as older notes and the tests' model have it), kept as learned for the speech engine and
// later notes; clear mishearings ({ "Ack me": "Acme" }), taken only when the right spelling is one
// memory or the meeting already knows (`known`: its title, people and your notes) and the wrong one
// was heard; and who or what a name is ({ "Priya Shah": "Northwind's head of data" }), as a note on
// it for the meetings after: only for a name the meeting knows, and never over a note of yours.
//
// A name memory doesn't have yet is kept only when it adds something (fresh): not a place, a
// language, a time or an everyday word (plain); and a person's whole name (a first name alone could
// be anyone), or for anything else one the meeting's title, invite or your notes have, or one speech
// to text didn't write that way by itself in this meeting. One spelled right with no help and
// nothing more known about it adds nothing, and it's taken once a meeting says who or what it is
// (about). A name memory has already gets the meeting.
export function learn(found = {}, { meeting, known = '', heard = '' } = {}) {
  const { names = [], misheard = {}, about: whats = {} } = found && typeof found === 'object' ? found : {}
  let added = 0
  const k = String(known).toLowerCase(), h = String(heard).toLowerCase()
  const kinds = new Map()
  const named = []
  for (const key of ['people', 'organizations', 'organisations', 'projects', 'terms']) {
    for (const n of [].concat(found?.[key] || []).slice(0, 30)) { named.push([n, kindOf(key)]); kinds.set(low(clean(n, 60)), kindOf(key)) }
  }
  for (const n of [].concat(names || []).slice(0, 30)) named.push([n, kinds.get(low(clean(n, 60))) || null])
  const spelled = (name) => new RegExp(`(?<![\\p{L}\\p{N}])${esc(name)}(?![\\p{L}\\p{N}])`, 'u').test(String(heard))
  const fresh = (name, kind) => !plainFor(name, kind) && (kind === 'person' ? /\s/.test(name) : k.includes(low(name)) || !spelled(name))
  for (const [wrong, right] of Object.entries(misheard && typeof misheard === 'object' ? misheard : {}).slice(0, 20)) {
    const w = clean(wrong, 60), r = clean(right, 60)
    if (w.length < 3 || r.length < 2 || low(w) === low(r) || !h.includes(low(w))) continue
    if (!find(r) && !k.includes(low(r))) continue
    try { add({ term: r, heard: [w], kind: kinds.get(low(r)) }, { source: find(r)?.source || 'learned', meeting }); added++ } catch { /* full */ }
  }
  for (const [n, kind] of named) {
    const name = clean(n, 60)
    // Proper nouns only: something capitalized or with a digit, not a sentence.
    if (name.length < 2 || name.split(' ').length > 5 || !/[\p{Lu}\p{N}]/u.test(name)) continue
    if (!find(name) && !fresh(name, kind)) continue
    try { add({ term: name, kind }, { source: find(name)?.source || 'learned', meeting }); added++ } catch { /* full */ }
  }
  for (const [n, note] of Object.entries(whats && typeof whats === 'object' ? whats : {}).slice(0, 20)) {
    const name = clean(n, 60), what = clean(note, 160)
    if (name.length < 2 || what.length < 3 || !/[\p{Lu}\p{N}]/u.test(name) || !(find(name) || k.includes(low(name)) || h.includes(low(name)))) continue
    if (!find(name) && plainFor(name, kinds.get(low(name)))) continue
    try { add({ term: name, note: what, kind: kinds.get(low(name)) }, { source: find(name)?.source || 'learned', meeting }) } catch { /* full */ }
  }
  return added
}
