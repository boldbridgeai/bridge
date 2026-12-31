// Whose what a bot has is (botforget.js, where the rule is): its record read through in order, for one
// person, to tell what's theirs, what may be and what isn't. It's told by who said what and what each
// answer's agent was given, never by what words two things share.
//
// An answer is clean of someone while nothing its agent was given was theirs, or may be. Each way there is
// for that to happen is followed (take, below):
//   - what's said in its conversation, in the question, joined to it, read around it or in a scheduled
//     post's channel;
//   - what a Chief passed on with a question, and what a bot it asked answered: by that bot's own record;
//   - what it remembered, and what somebody calls something (pointers);
//   - its own earlier answers: the conversation's, its session's, the asker's (their running context), and
//     its own posts that it read there.
// One that isn't clean is so for sure (SURE: given something of theirs) or may be (MAY: given something
// that may be). What its agent wrote then isn't clean either, and so on from there. One given something the
// record doesn't have any more can't be told, nor what came of it.
// (Not followed: a file it wrote in one answer and read in another.)
//
// Read a little at a time (trace.js walk), as a record can be years long; what's added meanwhile, and until
// it's shut, is taken in as it comes (hear).
import * as pointers from './pointers.js'
import { finder } from './botnames.js'
import { idsOf, tellers, wrote } from './botmemory.js'
import { bare, idOf, isThem, laterTs, timeOfTs } from './connector.js'
import { easing } from './trace.js'

const SURE = 2
const MAY = 1
const UNTOLD = -1 // can't be told: what it was given isn't in the record any more
const MADE = ['memory.proposed', 'memory.again'] // something remembered, or known already and said again
const READS = new Set(['received', 'context', 'run.started', 'run.read', 'run.finished', 'draft', 'sent', 'handed', 'consult.asked', 'consult.answered', 'pointer.learned', 'pointer.refused', ...MADE])
const ENDS = new Set(['sent', 'stopped', 'discarded', 'handed', 'consult.answered'])
const OWN = ['asked', 'owner', 'program'] // said in so many words ("remember that…"), or put there by you
export const squash = (s) => String(s || '').normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase()
// A Chief's note to a bot it hands a question to, at the end of that question's words there (handTo in
// frontdesk.js), and those words without it.
export const noteStart = (name) => `(${name} handed this to you: `
export const withoutNote = (text, name) => { const s = String(text || ''); const i = name ? s.lastIndexOf(noteStart(name)) : -1; return i < 0 ? s : s.slice(0, i).trimEnd() }

// Which of its posts in a channel (l: [ts, what it goes by], as they went) one is: a part of a long one, which
// the record doesn't have, goes by the one before it. (None: it isn't in the record.)
function postAt(l, ts) {
  let [a, b] = [0, l?.length || 0]
  while (a < b) { const i = (a + b) >> 1; if (laterTs(l[i][0], ts)) b = i; else a = i + 1 }
  return l?.[a - 1]?.[1] || null
}
// What a bot has posted, as its record is read through (take): its answers and replies, and its cards asking
// you about something, which may repeat that and are never a part of the answer before them. of(channel, ts,
// text): what it goes by, or null: q, the question it answered or asks you about; notes, what it remembered
// that it asks you about, or that it told someone it remembers about them ('?': which, a version before didn't
// say; nor, on Discord, which post it was, where it told them privately: known by how it starts). A card's, or
// one with notes, says it word for word. at: only that very post, for one that isn't known to be this bot's.
// (A card's channel is as its platform gave it: the desk's own id for it is idOf's.)
const TOLD = /^Here's what I remember about you:/
export function postsOf() {
  const answers = new Map() // by channel: [ts, what it goes by], in order
  const each = new Map() // by channel and ts
  const at = (channel, ts, text = '') => each.get(`${channel}:${ts}`) || (TOLD.test(text) ? { notes: ['?'] } : null)
  return {
    take(e) {
      if (e.type === 'approval.asked' && e.ts) each.set(`${idOf(e.via, e.channel)}:${e.ts}`, { card: true, ...(e.memory ? { notes: [e.memory] } : { q: e.q }) })
      if (e.type !== 'sent' || !e.posted) return
      const notes = e.notes || (e.kind === 'command' && TOLD.test(e.text) ? ['?'] : null)
      const x = { q: e.q, ...(notes ? { notes } : {}) }
      each.set(`${e.channel}:${e.posted}`, x)
      answers.set(e.channel, answers.get(e.channel) || [])
      answers.get(e.channel).push([e.posted, x])
    },
    of: (channel, ts, text) => at(channel, ts, text) || postAt(answers.get(channel), ts),
    at,
  }
}

// gone(st, pid, when): whether what someone said then was before they were forgotten. nameOf(id): a bot's.
export function makeWhose({ bots, gone, nameOf }) {
  const readers = new Set() // those going on now
  const hear = (id, e) => { for (const r of readers) if (r.id === id) r.hear(e) }

  // One bot's record, for one person. f: { at, ts (when they asked), items (what it remembered from them, by
  // id), edits (until when, one you've changed since) }. passed: what went from bot to bot, and how clean:
  // shared by the readers of them all.
  function reader(id, pid, f, passed) {
    const b = bots.get(id)
    const st = b.st
    const kept = new Map(b.memory.list().map((x) => [x.id, x]))
    const looked = new Set([...kept.values()].filter((x) => x.looked?.includes(pid)).map((x) => x.id)) // (you've looked at it, for them)
    const called = pointers.idsOf(pid) // (what they call things, whichever bot they said it to)
    const items = new Set(f.items)
    const edits = new Map(f.edits)
    const out = {
      id, items, edits,
      asked: new Set(), joined: new Set(), // the questions they asked, and those of others they joined
      read: new Set(), // those whose agent was given what they'd said, or what it remembered from them
      given: new Set(), // of those, the ones given something it remembered
      levels: new Map(), // each question whose answer isn't clean, and session: SURE or MAY
      points: new Set(), maybePoints: new Set(), // what they call something, by id, and what may be theirs
      names: new Set([f.name].filter(Boolean)), files: new Set(), // what they've been called, and the names of their files
      cuts: new Map(), // what else has their words, by the event's place in the chain: what it passed on
      with: new Map(), // the bots it passed some of that on to, or had it from -> when it last did
    }
    const notes = new Map() // something remembered -> { about, theirs, else, may, untold } (who said it, so far)
    const said = new Map() // `${note}|${question}` -> how clean the answer it's from was (UNTOLD: can't be told)
    const askers = new Map() // a question -> who asked it
    const unclean = new Map() // who asked one that isn't clean -> how
    const untold = new Set() // the questions whose answers can't be told, and sessions
    const convs = new Map()
    const sids = new Map() // a question -> the sessions it's been a turn of
    const posts = new Map() // a scheduled post it ran -> whether it says what it read
    const own = postsOf() // what it posted
    let first = null // when its record begins
    const consults = new Map() // a question a Chief asked it -> that Chief's own
    const asking = new Set() // a Chief's questions that have asked another bot
    const ended = new Set() // those that are over
    const asks = new Map() // what it looked up in passed, and how clean it was then
    const quoted = new Map() // what it read, by the event's place in the chain: [where in it, a post of its own that repeats something]
    const quoting = new Map() // a question that read one repeating them, not started yet -> whether that's a note of theirs
    const level = (k) => out.levels.get(k) || 0
    const up = (k, l) => { if (l > level(k)) out.levels.set(k, l) }
    const pass = (k, l) => { if (l > (passed.get(k)?.l || 0)) passed.set(k, { l, bot: id }) }
    const passedOn = (k, when) => { const l = passed.get(k)?.l || 0; asks.set(k, Math.max(l, asks.get(k) || 0)); if (l) out.with.set(passed.get(k).bot, when); return l }
    const noteOf = (x) => { if (!notes.has(x)) notes.set(x, {}); return notes.get(x) }
    const levelOfNote = (x, when) => {
      if (looked.has(x)) return 0
      if (items.has(x) || when <= edits.get(x)) return SURE
      // (One the record doesn't have: by who it says it's from, while it's still remembered.)
      const n = notes.get(x) || { [kept.has(x) ? from(kept.get(x)) : 'older']: true }
      return n.about ? SURE : n.else ? 0 : n.theirs ? SURE : n.may ? MAY : n.older || n.untold ? UNTOLD : 0
    }
    const byNote = (q, x, when) => { const l = levelOfNote(x, when); up(q, l); if (l === UNTOLD) untold.add(q); if (l === SURE) { out.read.add(q); out.given.add(q) } }
    // An answer given another, by its question; and one of its own posts (as: the name it went under, where
    // the bots share a connection: another bot's isn't given to it). A card asking you about something is
    // that something's, and what it told someone it remembers is those notes' too. One the record doesn't
    // have, and that's no older than it, says nothing anybody said: its hello, or what it says to your
    // "approve 1".
    const byAnswer = (q, x) => { up(q, level(x)); if (!askers.has(x) || untold.has(x)) untold.add(q) }
    // (One that says their words again was read once its agent starts: none is given it with Full Access.)
    // (What it told somebody and the record can't place was told whoever asks where it's read: privately.)
    const quotes = (x, q) => { const of = x.q || (x.card ? null : q); return (x.card || !!x.notes) && (out.asked.has(of) || out.joined.has(of)) }
    const byWhat = (q, x, when) => {
      if (x.q) byAnswer(q, x.q)
      const l = (x.notes || []).map((n) => levelOfNote(n, when))
      up(q, Math.max(0, ...l.filter((y) => y !== UNTOLD)))
      if (l.includes(UNTOLD)) untold.add(q)
      if (l.includes(SURE) || quotes(x, q)) quoting.set(q, quoting.get(q) || l.includes(SURE))
    }
    const byPost = (q, channel, { ts, as = null }, when, x = own.of(channel, ts)) => {
      if (x) byWhat(q, x, when)
      else if ((!as || as === nameOf(id)) && !(timeOfTs(ts) > first)) untold.add(q)
    }
    const before = (e) => e.at <= f.at || (e.type !== 'received' && !!e.q && String(st.questions.get(e.q)?.heardAt) <= f.at)

    function take(e) {
      first ??= Date.parse(e.at)
      // (Forgotten once already: from there on it's given nothing of what wasn't clean till then, but where
      // an answer was still going.)
      if (e.type === 'forgotten' && e.person?.id === pid && e.heard && !e.agreed && !e.rest) {
        const on = [...out.levels.keys()].filter((q) => askers.has(q) && !ended.has(q)).flatMap((q) => [q, ...(sids.get(q) || [])]).map((k) => [k, level(k)])
        for (const c of convs.values()) c.heard = 0
        out.levels.clear()
        unclean.clear()
        for (const [k, l] of on) if (l) up(k, l)
      }
      const about = MADE.includes(e.type) && e.item?.kind === 'person' && e.item.of === pid
      if (about) noteOf(e.item.id).about = true // (one you added yourself is in no conversation)
      own.take(e)
      if (!e.conv) { if (MADE.includes(e.type) && e.item && e.item.source === 'owner') noteOf(e.item.id).else = true; return }
      if (!convs.has(e.conv)) convs.set(e.conv, { heard: 0, theirs: [], others: [] })
      const c = convs.get(e.conv)
      const theirs = (text) => { c.heard = SURE; c.theirs.push(` ${squash(text)} `) }
      const other = (text) => { c.others.push(` ${squash(text)} `) }
      if (e.type === 'received') {
        if (!e.joined) askers.set(e.q, e.person?.id)
        if (e.consult?.q) consults.set(e.q, String(e.consult.q))
        const chief = e.consult || e.handed
        const key = e.consult ? `asked:${e.consult.q}` : e.handed ? `handed:${e.channel}:${e.ts}` : null
        const l = key ? passedOn(key, e.at) : 0
        if (chief?.by && !(bots.get(chief.by) && (!e.consult || bots.get(chief.by).st.questions.has(e.consult.q)))) untold.add(e.q)
        if (e.person?.id === pid) {
          if (before(e)) {
            (e.joined ? out.joined : out.asked).add(e.q)
            if (e.person.name) out.names.add(e.person.name)
            for (const x of [...(e.files || []).map((y) => y?.name), ...(e.notRead || [])]) if (x) out.files.add(x)
            theirs(e.text)
          }
        } else if (l === SURE || chief?.people?.some((p) => isThem(p?.id, pid))) {
          const rest = e.consult ? null : withoutNote(e.text, e.handed.name)
          out.read.add(e.q)
          other(rest)
          theirs(String(e.text || '').slice(rest?.length || 0))
          if (rest !== e.text) out.cuts.set(e.prev, [['text', rest]])
        } else other(e.text)
        c.heard = Math.max(c.heard, l)
      }
      for (const [k, i, m] of ['messages', 'pins'].flatMap((k) => (e[k] || []).map((m, i) => [k, i, m]))) {
        // (app: a card, or another bot's, on a shared app; or from a version before, that took it for something
        // a person said, with only as, or on Teams an app's id.)
        const app = !!m && !m.you && (m.shared || m.as !== undefined || /^28:/.test(m.person?.id))
        const x = !m ? null : m.you ? own.of(e.channel, m.ts, m.text) : own.at(e.channel, m.ts, app ? m.text : '')
        if (x?.card || x?.notes) quoted.set(e.prev, [...(quoted.get(e.prev) || []), [`${k}.${i}.text`, x]])
        if (m?.you) byPost(e.q, e.channel, m, e.at, x)
        else if (isThem(m?.person?.id, pid)) { if (!laterTs(m.ts, f.ts)) { theirs(m.text); if (m.person.name) out.names.add(m.person.name); out.read.add(e.q) } } else if (m) {
          // (Of these, a shared one is given only when it's what's asked about. What another bot's goes by isn't
          // in this record.)
          if (!x) other(m.text)
          if (m.shared ? m.subject : app) { if (x) byWhat(e.q, x, e.at); else if (m.subject) up(e.q, MAY); else untold.add(e.q) }
        }
      }
      // (A scheduled post's: whose messages it read, and which of its own, none of their words.)
      if (e.type === 'context' && e.people) { posts.set(e.q, !!e.own); for (const ts of e.own || []) byPost(e.q, e.channel, { ts }, e.at) }
      if (e.type === 'context' && e.people?.some((x) => isThem(x, pid)) && before(e)) { c.heard = SURE; out.read.add(e.q) }
      if (e.type === 'run.started') {
        if (e.sid && !sids.get(e.q)?.includes(e.sid)) sids.set(e.q, [...(sids.get(e.q) || []), e.sid])
        for (const x of e.memory || []) byNote(e.q, x, e.at)
        if (quoting.has(e.q) && !e.full) { up(e.q, SURE); out.read.add(e.q); if (quoting.get(e.q)) out.given.add(e.q) }
        for (const x of e.pointers || []) { const l = called.has(x) || out.points.has(x) ? SURE : out.maybePoints.has(x) ? MAY : 0; up(e.q, l); if (l === SURE) out.read.add(e.q) }
        // (Its earlier answers: which ones; or in a version before, that didn't say, any it may have been.)
        if (e.earlier?.of) for (const x of e.earlier.of) byAnswer(e.q, x)
        else if (e.earlier) up(e.q, unclean.get(askers.get(e.q)) || 0)
        if (asking.has(e.q)) up(e.q, passedOn(`answered:${e.q}`, e.at))
        // (A scheduled post from a version before, that doesn't say what it read.)
        if (st.questions.get(e.q)?.how === 'scheduled') posts.set(e.q, posts.get(e.q) || false)
        if (posts.get(e.q) === false) untold.add(e.q)
      }
      const mine = [e.q, ...(sids.get(e.q) || [])]
      if (mine.length > 1 && mine.some((x) => untold.has(x))) for (const x of mine) untold.add(x)
      const l = Math.max(c.heard, out.read.has(e.q) ? SURE : 0, ...mine.map(level))
      if (l && e.q && READS.has(e.type)) {
        for (const x of mine) up(x, l)
        c.heard = Math.max(c.heard, l)
        const who = askers.get(e.q)
        if (who) unclean.set(who, Math.max(l, unclean.get(who) || 0))
      }
      if (ENDS.has(e.type) && (e.type !== 'sent' || e.kind === 'answer')) ended.add(e.q)
      else if (e.type === 'run.started') ended.delete(e.q)
      if (e.type === 'consult.asked') asking.add(e.q)
      if ((e.type === 'handed' || e.type === 'consult.asked') && l && !e.refused) {
        if (l === SURE) out.cuts.set(e.prev, ['note', 'question'])
        if (e.to?.id) out.with.set(e.to.id, e.at)
        pass(e.type === 'handed' ? `handed:${e.channel}:${e.ts}` : `asked:${e.q}`, l)
      }
      if (e.type === 'consult.answered' && l && consults.has(e.q)) pass(`answered:${consults.get(e.q)}`, l)
      if (MADE.includes(e.type) && e.item && !about) {
        const n = noteOf(e.item.id)
        const who = askers.get(e.q)
        const k = `${e.item.id}|${e.q}`
        if (who === pid) { if (out.asked.has(e.q)) n.theirs = true } else if (OWN.includes(e.item.source)) { if (!gone(st, who, e.at)) n.else = true } else if (l) { n.may = true; said.set(k, l) } else if (untold.has(e.q)) { n.untold = true; said.set(k, UNTOLD) }
        else { if (!gone(st, who, e.at)) n.else = true; said.set(k, 0) }
      }
      if (e.type === 'pointer.learned' || e.type === 'pointer.refused') {
        const w = ` ${squash(e.words)} `
        const by = (x) => w.trim() && x.some((y) => y.includes(w))
        if (out.asked.has(e.q) || e.blanked?.words || f.points?.includes(e.pointer) || (by(c.theirs) && !by(c.others))) { out.cuts.set(e.prev, ['words']); if (e.pointer) out.points.add(e.pointer) } else if (l && e.pointer && !by(c.others)) out.maybePoints.add(e.pointer)
      }
    }

    // ---------- Something it remembers ----------
    // Who it's from, by the rule: 'theirs'; 'else', somebody else's whatever they said; 'may', it may be
    // theirs; or nobody can tell: 'older', it goes back to before the record; 'untold', it's from an answer
    // that can't be told.
    const from = (x) => {
      if (x.kind === 'person' && x.of === pid) return 'theirs'
      const l = tellers(x).map((y) => {
        if (String(y.from?.person?.id ?? '') === pid) return 'theirs'
        if (OWN.includes(y.source)) return 'else'
        // (Your correction of an answer to one of those forgotten, whose question went with them.)
        if (y.source === 'edit' && !y.from?.q) return x.doubt?.includes(pid) ? 'may' : 'else'
        const s = y.from?.q ? said.get(`${x.id}|${y.from.q}`) : undefined
        return s === undefined ? 'older' : s === UNTOLD ? 'untold' : s ? 'may' : 'else'
      })
      return ['else', 'theirs', 'may', 'older', 'untold'].find((k) => l.includes(k))
    }
    // (One by id, as the record has it.)
    out.theirs = (x, when) => { const n = notes.get(x); return items.has(x) || when <= edits.get(x) || !!n?.about || !!(n?.theirs && !n.else) }
    // Where in something it read there's a post of its own that repeats them word for word.
    out.quotes = (e) => (quoted.get(e.prev) || []).filter(([, x]) => quotes(x, e.q) || x.notes?.some((n) => out.theirs(n, e.at))).map(([k]) => k)
    // (Your own words, said by somebody else's question too, are never deleted by themselves.)
    out.goes = (x) => from(x) === 'theirs' && !(wrote(x) && tellers(x).length > 1)
    let named = null
    const names = () => { if (named?.n !== out.names.size) named = { n: out.names.size, f: finder(out.names, bare(pid)) }; return named.f }
    // What's looked for: the name they asked with (now), and whether they've had others.
    out.named = () => { const now = finder([f.name], pid).looks; return { now, more: names().looks.some((x) => !now.includes(x)) } }
    // One to set aside for you: by the rule, or with their id on the platform (sure); or with their name.
    out.sure = (x) => ['theirs', 'may'].includes(from(x)) || names().idIn(x.text)
    out.may = (x) => out.sure(x) || names().nameIn(x.text)
    // One nobody can tell: which of the two, or null.
    out.untold = (x) => { const k = from(x); return ['older', 'untold'].includes(k) && !names().idIn(x.text) ? k : null }
    out.level = level
    // Whether there's a scheduled post from a version before, that didn't say what it read.
    out.posts = () => [...posts.values()].includes(false)
    // The questions whose answers aren't clean.
    out.heard = () => [...out.levels.keys()].filter((k) => askers.has(k))

    let queue = null
    out.hear = (e) => { if (queue) queue.push(e); else take(e) }
    out.run = async () => { queue = []; await b.trace.walk(take); for (const e of queue) take(e); queue = null }
    // (Another bot's record has said since that something it went by wasn't clean.)
    out.stale = () => [...asks].some(([k, l]) => (passed.get(k)?.l || 0) > l)
    return out
  }

  // The bots a bot's questions went to and came from, and theirs, by what the desk knows.
  async function linked(id) {
    const after = easing()
    const next = new Map()
    const link = (a, b) => { if (!a || !b || a === b) return; for (const [x, y] of [[a, b], [b, a]]) next.set(x, (next.get(x) || new Set()).add(y)) }
    for (const [x, b] of bots) {
      for (const q of b.st.questions.values()) {
        link(x, q.consult?.by || q.handedBy)
        link(x, q.handed?.id || q.consulting?.to?.id)
        const p = after()
        if (p) await p
      }
    }
    const all = new Set([id])
    for (const x of all) for (const y of next.get(x) || []) if (bots.has(y)) all.add(y)
    return [...all].reverse()
  }

  // What's someone's in a bot's record, and in those of the bots it passes questions to and from. It goes
  // on hearing what's added until it's shut.
  async function read(id, pid, f) {
    const passed = new Map()
    const all = new Map()
    const go = async (x) => {
      readers.delete(all.get(x))
      const its = x === id ? f : bots.get(x).st.forgot.get(pid)
      const r = reader(x, pid, x === id ? f : { ...its, at: f.at, ts: f.ts, name: f.name, items: [...(its?.items || []), ...idsOf(x, bots.get(x).memory, pid)], edits: its?.edits }, passed)
      all.set(x, r)
      readers.add(r)
      await r.run()
    }
    const shut = () => { for (const r of all.values()) readers.delete(r) }
    try {
      for (const x of await linked(id)) if (bots.has(x)) await go(x)
      for (let l; (l = [...all.values()].filter((r) => r.stale())).length;) for (const r of l) if (bots.has(r.id)) await go(r.id); else r.stale = () => false
    } catch (e) { shut(); throw e }
    return Object.assign(all.get(id), { shut })
  }
  return { read, hear }
}
