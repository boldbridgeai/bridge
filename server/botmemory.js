// What a bot remembers (Bots, a beta feature: frontdesk.js), in bots/<id>/memory.json, readable by
// you only. Three kinds: the bot's own (anything), each channel's, and each person's (their role,
// what they prefer, what they asked before). Learnings come from its answers (a REMEMBER: line its
// agent adds), from your edits to its drafts, and from someone saying "remember that…"; each is
// proposed, and kept only once you keep it (unless you said they're kept straight away). You see,
// edit and delete every item in Settings › Bots › Memory; only kept ones are given with a question,
// and only the bot's, that channel's and that person's. Someone's !forget me deletes theirs.
// One that holds what was said in a direct message or a private channel (your edit to a draft
// there) is that place's (private, with where it came from: place), never kept but by you, and used
// there only until you say it may be used everywhere (widen).
//
// An item: { id, kind: 'bot' | 'channel' | 'person', of (the channel's or person's Slack id), ofName,
//   text, source: 'remember' | 'edit' | 'asked' | 'owner' | 'import' | 'program', from: { q, conv, person },
//   private, place: { kind: 'dm' | 'channel', name }, state: 'proposed' | 'kept', at, keptAt, by,
//   also: [{ source, from }] (whoever else said the same, or an answer to them did),
//   doubt: [id] (it may be about them, since forgotten: yours to look at), looked: [id] (you did, for them) }
import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from './paths.js'
import { putBackIn, waiting, purge, uncleared, sweep, note } from './trash.js'

export const TEXT_MAX = 500
const MAX_ITEMS = 2000
const KINDS = ['bot', 'channel', 'person']
const SOURCES = ['remember', 'edit', 'asked', 'owner', 'import', 'program']
const clean = (s, n) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n)

// Your correction of an answer, as it's remembered; and without what they had asked.
const REPLY = '”, the answer is: “'
export const corrected = (question, reply) => `Asked “${question}${REPLY}${reply}”`
export const replyOf = (text) => { const s = String(text || ''); const i = s.startsWith('Asked “') ? s.lastIndexOf(REPLY) : -1; return i < 0 ? null : s.slice(i + REPLY.length).replace(/”$/, '') }
const unasked = (x) => ({ ...x, text: corrected('…', replyOf(x.text)), from: null, ...(x.place?.kind === 'dm' ? { place: { ...x.place, name: null } } : {}) })
// Words of yours: your correction, what you added, or one you've changed.
export const wrote = (x) => ['edit', 'owner', 'import'].includes(x?.source) || !!x?.editedAt
// Everyone something it remembers is from: who said it, or whose question it answered.
export const tellers = (x) => [{ source: x.source, from: x.from || null }, ...(x.also || [])]
const whoOf = (y) => String(y.from?.person?.id ?? '')
// Something it remembers without someone: as it was when it has nothing of theirs, the others' alone when
// they said the same, or nothing (null) when it's about them, or from them alone.
export function without(x, person) {
  const who = String(person)
  if (x?.kind === 'person' && x.of === who) return null
  const all = tellers(x)
  const rest = all.filter((y) => whoOf(y) !== who)
  if (rest.length === all.length) return x
  if (!rest.length) return null
  const { also, ...was } = x
  return { ...was, ...rest[0], ...(rest.length > 1 ? { also: rest.slice(1) } : {}) }
}
const theirs = (x, person) => without(x, person) === null
// One that may be about someone who asked to be forgotten, set aside for you to look at: any but your own
// words is given to no agent until you keep it.
const aside = (x, person) => ({ ...x, doubt: [...new Set([...(x.doubt || []), String(person)])], ...(wrote(x) ? {} : { state: 'proposed' }) })
const lookedFor = (x, person) => (x.looked || []).includes(String(person))

export function makeMemory(dir) {
  const FILE = path.join(dir, 'memory.json')
  let data = null
  let problem = null
  // (A file that's there but can't be read is said, in the record of each run it would have been
  // given to, and set aside before anything is written over it.)
  const load = () => {
    if (data) return data
    try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); data = { next: Number(j.next) || 1, items: Array.isArray(j.items) ? j.items : [] }; for (const x of data.items) if (x?.looked && !Array.isArray(x.looked)) delete x.looked; problem = null } catch (e) { data = { next: 1, items: [] }; problem = e.code === 'ENOENT' ? null : `memory.json couldn't be read (${e.code || e.message})` }
    return data
  }
  const save = () => {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    if (problem) { try { fs.renameSync(FILE, path.join(dir, `memory.broken-${Date.now()}.json`)) } catch { /* gone already */ } problem = null }
    writeFileAtomic(FILE, JSON.stringify(load(), null, 2), { mode: 0o600 })
  }
  const find = (id) => load().items.find((x) => x.id === String(id)) || null

  // A new item: proposed, or kept at once (keep). One with the same words about the same one, kept
  // or waiting, isn't added twice: that one back, with whoever says it now beside who had (more).
  function add({ kind = 'bot', of = null, ofName = null, text, source = 'owner', from = null, keep = false, by = null, private: priv = false, place = null } = {}) {
    const k = KINDS.includes(kind) ? kind : 'bot'
    const t = clean(text, TEXT_MAX)
    if (!t) throw new Error('Say what to remember')
    if (k !== 'bot' && !of) throw new Error(k === 'channel' ? 'Say which channel it\'s about' : 'Say who it\'s about')
    const d = load()
    const same = d.items.find((x) => x.kind === k && (x.of || null) === (k === 'bot' ? null : String(of)) && x.text.toLowerCase() === t.toLowerCase())
    if (same) {
      const y = { source: SOURCES.includes(source) ? source : 'owner', from: from || null }
      if (source === 'program' || tellers(same).some((z) => z.source === y.source && whoOf(z) === whoOf(y))) return { item: same, added: false }
      const was = same.also
      same.also = [...(was || []), y]
      try { save() } catch (e) { if (was) same.also = was; else delete same.also; throw e }
      return { item: same, added: false, more: true }
    }
    if (d.items.length >= MAX_ITEMS) throw new Error(`It remembers ${MAX_ITEMS} things already: delete some first`)
    const now = new Date().toISOString()
    const item = {
      id: `m${d.next++}`, kind: k, of: k === 'bot' ? null : String(of), ofName: k === 'bot' ? null : clean(ofName, 80) || null, text: t, source: SOURCES.includes(source) ? source : 'owner', from: from || null,
      ...(priv && k === 'channel' ? { private: true, place: { kind: place?.kind === 'dm' ? 'dm' : 'channel', name: clean(place?.name, 80) || null } } : {}),
      state: keep ? 'kept' : 'proposed', at: now, ...(keep ? { keptAt: now, by } : {}),
    }
    d.items.push(item)
    save()
    return { item, added: true }
  }
  function keep(id, by = null) {
    const x = find(id)
    if (!x) throw Object.assign(new Error('That isn\'t in its memory any more'), { status: 404 })
    if (x.state === 'kept' && !x.doubt) return { item: x, changed: false }
    if (x.doubt) { x.looked = [...new Set([...(x.looked || []), ...x.doubt])]; delete x.doubt }
    Object.assign(x, { state: 'kept', keptAt: new Date().toISOString(), by })
    save()
    return { item: x, changed: true }
  }
  // Those that may be about someone who asked to be forgotten (may(item)), set aside for you to look at,
  // unless you have for them. -> all that wait for that, those from before too
  function doubt(personId, may) {
    const who = String(personId)
    const d = load()
    const was = d.items
    d.items = was.map((x) => (theirs(x, who) || lookedFor(x, who) || x.doubt?.includes(who) || !may(x) ? x : aside(x, who)))
    if (d.items.some((x, i) => x !== was[i])) { try { save() } catch (e) { d.items = was; throw e } } else d.items = was
    return d.items.filter((x) => x.doubt?.includes(who))
  }
  function edit(id, text, by = null) {
    const x = find(id)
    if (!x) throw Object.assign(new Error('That isn\'t in its memory any more'), { status: 404 })
    const t = clean(text, TEXT_MAX)
    if (!t) throw new Error('Say what to remember, or delete it')
    const before = x.text
    if (t === before) return { item: x, before, changed: false }
    Object.assign(x, { text: t, editedAt: new Date().toISOString(), by })
    save()
    return { item: x, before, changed: true }
  }
  // A place's own item, let be used everywhere (you said so): the bot's now.
  function widen(id, by = null) {
    const x = find(id)
    if (!x) throw Object.assign(new Error('That isn\'t in its memory any more'), { status: 404 })
    if (!x.private) return { item: x, changed: false }
    Object.assign(x, { kind: 'bot', of: null, ofName: null, widenedAt: new Date().toISOString(), by })
    delete x.private
    delete x.place
    save()
    return { item: x, changed: true }
  }
  function remove(id) {
    const d = load()
    const x = find(id)
    if (!x) throw Object.assign(new Error('That isn\'t in its memory any more'), { status: 404 })
    const was = d.items
    d.items = was.filter((y) => y !== x)
    try { save() } catch (e) { d.items = was; throw e }
    return x
  }
  // One deleted, back where it was (trash.js).
  function putBack(x, n) { const d = load(); d.items = putBackIn(d.items, x, n); save() }
  // A person's, and where each is: those about them, and what they said or was learned answering them.
  const from = (personId) => load().items.map((x, n) => ({ x, n })).filter(({ x }) => theirs(x, personId))
  // All of them gone (their !forget me), but what somebody else said too, which is theirs from now. goes(x):
  // one that goes whoever's question an answer said it again to. stay: your corrections there's no room to
  // keep in Recently Deleted: here, as they'd be there. -> { gone, shared }: what went, and how many are
  // somebody else's now
  function forgetPerson(personId, { stay = [], goes = () => false } = {}) {
    const d = load()
    const was = d.items
    const now = was.map((x) => (stay.includes(x.id) ? forYou(x, personId) : goes(x) ? null : without(x, personId)))
    const gone = was.filter((x, i) => !now[i])
    const shared = was.filter((x, i) => now[i] && now[i] !== x && !stay.includes(x.id)).length
    if (now.some((x, i) => x !== was[i])) { d.items = now.filter(Boolean); try { save() } catch (e) { d.items = was; throw e } }
    return { gone, shared }
  }
  // What's given with a question: kept items only, the bot's, this channel's and this person's.
  const given = ({ channel = null, person = null } = {}) => load().items.filter((x) => x.state === 'kept' && (x.kind === 'bot' || (x.kind === 'channel' && x.of === channel) || (x.kind === 'person' && x.of === person)))
  const ofPerson = (personId, { kept = true } = {}) => load().items.filter((x) => x.kind === 'person' && x.of === String(personId) && (!kept || x.state === 'kept'))
  return { list: () => [...load().items], get: find, add, keep, edit, widen, remove, putBack, from, forgetPerson, doubt, given, ofPerson, problem: () => { load(); return problem }, file: FILE, reset: () => { data = null } }
}

// Of someone's, your corrections of what it answered them: your own words, to keep for you without what
// they'd asked, and to look at before it uses them again.
const forYou = (x, person) => aside(unasked(x), person)
export const yourReplies = (those, person) => those.filter(({ x }) => x.kind !== 'person' && x.source === 'edit' && !x.editedAt && replyOf(x.text)).map(({ x, n }) => ({ item: forYou(x, person), n }))

export const filed = (bot, item) => waiting('botmemory').some((e) => e.data.bot === bot && e.data.item.id === item.id && e.data.item.text === item.text)

// Which ones those are, by id: what it remembers, and what you had deleted.
export const idsOf = (bot, memory, person) => [...memory.list(), ...waiting('botmemory').filter((e) => e.data.bot === bot).map((e) => e.data.item)].filter((x) => theirs(x, person)).map((x) => x.id)

// And out of Recently Deleted: what a bot remembered of them that you had deleted, and what you did as it
// may have been about them (agreed: its ids). What may be, and you haven't looked at, waits there with that
// mark, to look at if you restore it. -> how many went, how many are still on this computer (left): not
// deleted, or deleted before with their files still here; and how many wait there with it (wait: those
// that are sure(x) alone)
export async function forgetDeleted(bot, person, { agreed = [], goes = () => false, may = () => false, sure = may } = {}) {
  const who = String(person)
  const its = (e) => e.data.bot === bot && (theirs(e.data.item, who) || goes(e.data.item) || (agreed.includes(e.data.item.id) && !!e.data.item.doubt?.includes(who)))
  const here = () => waiting('botmemory').filter(its).length + uncleared('botmemory', its)
  const was = here()
  for (const e of waiting('botmemory').filter(its)) { try { await purge(e.id) } catch { /* counted below */ } }
  if (here()) await sweep()
  let left = here()
  const gone = Math.max(0, was - left)
  let wait = 0
  for (const e of waiting('botmemory').filter((x) => x.data.bot === bot && !its(x))) {
    const x = without(e.data.item, who)
    const y = x.doubt?.includes(who) || lookedFor(x, who) || !may(x) ? x : aside(x, who)
    if (y.doubt?.includes(who) && sure(x)) wait++
    if (y !== e.data.item) { try { note(e.id, { item: y }) } catch { left++ } }
  }
  return { gone, left, wait }
}

// ---------- In To Keep (3.30.0, BR-300) ----------
// A bot's proposed items listed in Memory's To Keep beside project and role memory (projmemory.js
// addReviewSource('bot', …)), each in its bot's scope (b.<bot id>). Keep, Edit and Drop there are
// that bot's own keep, edit and remove (frontdesk.js memory: the same record, the same Slack card
// settled), so keeping in To Keep is keeping in Settings › Bots › Memory. A private place's item
// keeps its rules: kept, it's still used only there, and letting it be used everywhere (widen) stays
// in Settings › Bots › Memory. Bots neither read nor propose to project or role memory in 3.30.0.
// Those waiting because someone asked to be forgotten are a group of their own for whoever asked (asked),
// to settle at once (index.js memory/settle); yours: your own words, in use meanwhile.
// bots(): the live bots ({ id, name }); memory: frontdesk.js's memory ({ list, keep, edit, remove });
// drop(bot, id, from): one deleted as in Settings › Bots › Memory (index.js dropBotMemory);
// on(): Bots is on; you(): your name, said as who kept it.
export function reviewAdapter({ bots, memory, on = () => true, you = () => 'the owner', drop = null }) {
  const askers = (b, x) => memory.whoAsked?.(b.id, x) || []
  const names = (b, x) => { const l = askers(b, x); return l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] || 'someone' }
  const idOf = (scope) => { const m = /^b\.([\w-]{1,80})$/.exec(String(scope || '')); return m ? m[1] : null }
  const botOf = (scope) => { const id = idOf(scope); const b = id && bots().find((x) => x.id === id); if (!b) throw Object.assign(new Error('No such bot'), { status: 404 }); return b }
  const placeOf = (x) => (x.private ? `Used only in ${x.place?.kind === 'dm' ? 'a direct message' : `#${x.place?.name || x.ofName || 'a channel'}`}` : x.kind === 'person' ? `About ${x.ofName || 'someone'}` : x.kind === 'channel' ? `For #${x.ofName || x.of}` : null)
  const viaOf = (from) => (from === 'phone' ? 'phone' : 'app')
  const clip = (s, n) => { const a = Array.from(String(s || '')); return a.length > n ? `${a.slice(0, n - 1).join('').trimEnd()}…` : a.join('') }
  const item = (b, x) => ({
    scope: `b.${b.id}`, id: x.id, state: 'proposed', type: 'fact', title: clip(x.text, 100), body: x.text, by: 'bot', by_name: b.name,
    created: x.at, source: `bot:${b.id}:${x.from?.conv || 'memory'}`.slice(0, 200), flags: [], private: !!x.private, where: placeOf(x),
    why: x.doubt ? `${names(b, x)} asked ${b.name} to forget them, and it may be about them, or repeat what they said` : x.source === 'edit' ? 'from your edit to its draft' : x.source === 'asked' ? 'someone asked it to remember' : x.source === 'remember' ? 'it noted it from an answer' : x.source === 'program' ? 'a program on this computer added it' : null,
    scopeName: b.name, sourceLabel: 'Bot memory', group: 'bot',
    ...(x.doubt ? { asked: { ids: [...x.doubt].sort(), names: askers(b, x) }, yours: x.state === 'kept' } : {}),
  })
  return {
    list() {
      if (!on()) return []
      return bots().flatMap((b) => { try { return (memory.list(b.id) || []).filter((x) => x.state === 'proposed' || x.doubt).map((x) => item(b, x)) } catch { return [] } })
    },
    // Kept (with your edit first, when there is one), as Settings › Bots › Memory keeps it.
    keep(scope, id, { edits = null, from } = {}) {
      const b = botOf(scope)
      const text = edits && typeof edits.body === 'string' ? edits.body : edits && typeof edits.title === 'string' ? edits.title : null
      if (text != null) memory.edit(b.id, id, text, { by: you(), via: viaOf(from) })
      const kept = memory.keep(b.id, id, { by: you(), via: viaOf(from) })
      return { note: { ...item(b, kept), state: 'kept' } }
    },
    edit(scope, id, fields = {}, { from } = {}) {
      const b = botOf(scope)
      const text = typeof fields.body === 'string' ? fields.body : typeof fields.title === 'string' ? fields.title : null
      if (text == null) throw new Error('Say what it should remember')
      const x = memory.edit(b.id, id, text, { by: you(), via: viaOf(from) })
      return { note: { ...item(b, x), state: x.state } }
    },
    // (One you'd kept waits in Recently Deleted, as it does from there.)
    async drop(scope, id, { from } = {}) {
      const b = botOf(scope)
      const o = { by: you(), via: viaOf(from) }
      if (drop && (memory.list(b.id) || []).find((x) => x.id === String(id))?.state === 'kept') return { dropped: true, ...(await drop(b, String(id), o)) }
      memory.remove(b.id, id, o)
      return { dropped: true }
    },
  }
}
