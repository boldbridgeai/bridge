// What a bot forgets (frontdesk.js): someone, when they say !forget me, and all of it, when a deleted
// bot's activity history is deleted. One rule for both:
//   - From when it's asked until it's over, theirs ends and nothing of theirs starts (over): a question
//     of theirs waiting its turn, being started or being answered ends first, and whatever is under way
//     for it is waited for (fly) before anything is deleted, so nothing writes their words down after.
//     What they say meanwhile waits until it's over, and is heard then as anything new is (held).
//   - Someone else's isn't harmed. Their answer under way that has read some of it goes on, and what it
//     kept of it goes once it's finished (waits, tick); its session is not gone on with. An answer
//     waiting for you keeps its files.
//   - A terminal is closed, and what went into one deleted, only where it's known to be the bot's: by
//     its conversation, its tab's name and when, never by its number alone, as herdr gives a closed
//     one's to the next. What can't be told is left, and whoever asked is told so, never "Done".
//   - What's theirs is told by the record (trail), never by the words something shares with theirs: what
//     they wrote or asked, and the copies of an answer whose agent read it or was given what was learned
//     from it. Only that is deleted.
//   - What may be about them isn't: what it noted for someone else, or you corrected, in an answer that
//     had read them or was given something from them, and whatever has their name. It's set aside, given
//     to no agent, for you to look at (doubt in botmemory.js; your own words stay in use), and "Done" is
//     said only when nothing waits for that and nothing can't be told. Once you delete one, or change it,
//     its other copies go too (agreed). Your corrections of what it answered them wait in Recently
//     Deleted for you, without what they had asked.
//   - It's in the record as it begins (forget.started, history.deleting), so one cut off part way is
//     carried on when Bridge AI starts again (resume).
// Their agent's own log of a conversation (~/.claude, ~/.codex) is that agent's: it stays, and whoever
// asked is told so.
import fs from 'node:fs'
import path from 'node:path'
import * as botfiles from './botfiles.js'
import * as botmcp from './botmcp.js'
import * as pointers from './pointers.js'
import { filed, forgetDeleted, idsOf, tellers, wrote, yourReplies } from './botmemory.js'
import { laterTs } from './connector.js'
import { DATA } from './paths.js'
import { paneOfKey } from './scope.js'

const END_MS = 90000 // how long theirs may take to end (one starting waits for its agent to be there)
const LAND_MS = 15000 // and someone else's, just starting, to have read what it reads
const OVER = Object.assign(new Error('It was stopped'), { over: true })
const DAY = (at) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const squash = (s) => String(s || '').normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase()
// Whether a text has someone's name in it: any part of it, as a whole word, or their id there. A short one
// (Al, May, de) only as it's written, with its capital; in a script that has none, anywhere in it.
const CASED = /[\p{Lu}\p{Ll}]/u
function nameIn(names, pid) {
  const l = [...new Set(names.flatMap((x) => String(x).normalize('NFKC').split(/[^\p{L}\p{M}\p{N}]+/u)).filter((w) => [...w].length > 1 && !/^\d+$/.test(w)))]
  return (text) => {
    const t = String(text || '').normalize('NFKC')
    if (pid.length > 5 && t.includes(pid)) return true
    const words = new Set(t.split(/[^\p{L}\p{M}\p{N}]+/u))
    const low = new Set([...words].map((w) => w.toLowerCase()))
    return l.some((w) => (!CASED.test(w) ? t.includes(w) : [...w].length > 3 ? low.has(w.toLowerCase()) : /^\p{Lu}/u.test(w) && words.has(w)))
  }
}
const things = (n) => `${n} ${n === 1 ? 'thing' : 'things'}`
const listed = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0])
// A Chief's note to a bot it hands a question to, at the end of that question's words there (handTo in
// frontdesk.js), and those words without it.
export const noteStart = (name) => `(${name} handed this to you: `
export const withoutNote = (text, name) => { const s = String(text || ''); const i = name ? s.lastIndexOf(noteStart(name)) : -1; return i < 0 ? s : s.slice(0, i).trimEnd() }
const within = (p, ms) => { let t; return Promise.race([Promise.resolve(p).then(() => true, () => true), new Promise((r) => { t = setTimeout(() => r(false), ms) })]).finally(() => clearTimeout(t)) }

// d: what it's done with, frontdesk.js's own (see there). kept: { sent(is), closed() }, what went into
// the terminals and the closed agents, to find a run whose terminal the record doesn't say.
export function makeForget(d) {
  const { bots, sessions, delegate, record, at, apply, fresh, dirs, space } = d
  const MADE = ['memory.proposed', 'memory.again'] // something remembered, or known already and said again
  const marks = new Map() // bot id -> [{ pid ('*': everyone), done }], from when it's asked
  const line = new Map() // bot id -> the last one asked for: one at a time
  const flights = new Map() // a question -> what's under way for it: [{ p, run }]
  const qsOf = (id) => [...(bots.get(id)?.st.questions.values() || [])]

  // ---------- Nothing of theirs starts ----------
  const held = (id, pid) => (marks.get(id) || []).find((x) => x.pid === '*' || (pid != null && x.pid === String(pid))) || null
  // A question that isn't to go any further: stopped or discarded, its bot deleted, or its asker being
  // forgotten. look: the same, given up there and then (answer() in frontdesk.js, caught).
  const over = (id, q) => !d.botOf(id) || bots.get(id)?.st.questions.get(q.id) !== q || ['stopped', 'discarded'].includes(q.state) || !!held(id, q.from?.id)
  const look = (id, q) => { if (over(id, q)) throw OVER }
  // Something under way for a question. run: a model's answer, its whole run (else a moment's work).
  function fly(q, p, { run = false } = {}) {
    const x = { p: Promise.resolve(p).catch(() => {}), run }
    flights.set(q, [...(flights.get(q) || []), x])
    x.p.then(() => { const l = (flights.get(q) || []).filter((y) => y !== x); if (l.length) flights.set(q, l); else flights.delete(q) })
    return p
  }
  // A wait that ends early when the question's over.
  const sooner = (id, q, p) => new Promise((done) => { const end = () => { clearInterval(t); done() }; const t = setInterval(() => { if (over(id, q)) end() }, 250); Promise.resolve(p).then(end, end) })
  const landed = (qs, ms, { runs = true } = {}) => within(Promise.all(qs.flatMap((q) => (flights.get(q) || []).filter((x) => runs || !x.run).map((x) => x.p))), ms)

  // What someone said before they were forgotten (when: as the record has it): never given to an agent,
  // noted or learned from again. unsaid: a conversation as the platform has it, without it.
  const gone = (st, pid, when) => { const f = pid != null ? st.forgot.get(String(pid)) : null; return !!f && String(when) <= f.at }
  const unsaid = (id, ctx) => {
    const forgot = bots.get(id)?.st.forgot
    if (!ctx || !forgot?.size) return ctx
    const stays = (m) => { const f = m.you ? null : forgot.get(String(m.person?.id ?? '')); return !f || laterTs(m.ts, f.ts) }
    return { ...ctx, messages: (ctx.messages || []).filter(stays), pins: (ctx.pins || []).filter(stays) }
  }

  // What the record has of someone's, to when they asked (f: { at, ts, items, edits }), read through in
  // order. Told by who said what and what each answer's agent was given, never by what words it shares:
  //   asked, joined  the questions they asked, and those of others they joined
  //   read           those whose agent read what they'd said: around the question, in something remembered
  //                  from them, or in what a Chief made of a conversation they spoke in
  //   items, points  what it remembered from them and what they call something, by id (edits: until when,
  //                  one you've changed since)
  //   maybe          what may be: noted, or corrected by you, in an answer that had read them, or was given
  //                  something from them (with its question; maybePoints: for somebody else's words)
  //   seen           what else it remembers whose question is there, by id and question: not theirs
  //   names          what they've been called
  //   posts          a scheduled post from a version before, that didn't say whose messages it read
  //   cuts           what else has their words, or may, by the event's place in the chain: what it passed
  //                  on from an answer that had read them, and that as the bot it went to has it
  function trail(id, pid, f = bots.get(id).st.forgot.get(pid)) {
    const b = bots.get(id)
    const out = { asked: new Set(), joined: new Set(), read: new Set(), items: new Set(f.items), edits: new Map(f.edits), maybe: new Set(), points: new Set(), maybePoints: new Set(), seen: new Set(), names: new Set([f.name].filter(Boolean)), cuts: new Map(), posts: false }
    const evs = b.trace.events()
    const before = (e) => e.at <= f.at || (e.type !== 'received' && !!e.q && String(b.st.questions.get(e.q)?.heardAt) <= f.at)
    const has = (x, at) => out.items.has(x) || at <= out.edits.get(x)
    // (What somebody else said too, or was noted answering them, or you added, is theirs, or yours.)
    const askers = new Map(evs.filter((e) => e.type === 'received' && !e.joined).map((e) => [e.q, e.person?.id]))
    const others = new Set(evs.filter((e) => MADE.includes(e.type) && e.item && (e.q ? askers.get(e.q) !== pid && !gone(b.st, askers.get(e.q), e.at) : e.item.source === 'owner')).map((e) => e.item.id))
    const convs = new Map()
    const sids = new Map() // a question -> the sessions it's been a turn of
    const heard = new Set() // the sessions that have read them, and the questions whose answer has
    const posts = new Map() // a scheduled post it ran -> whether it says whose messages it read
    for (const e of evs) {
      if (e.type === 'run.started' && (e.memory || []).some((x) => has(x, e.at))) out.read.add(e.q)
      if (!before(e)) { if (MADE.includes(e.type) && e.item) (out.read.has(e.q) ? out.maybe : out.seen).add(`${e.item.id}|${e.q}`); continue }
      const about = e.type === 'memory.proposed' && e.item?.kind === 'person' && e.item.of === pid
      if (about) out.items.add(e.item.id) // (one you added yourself is in no conversation)
      if (!e.conv) continue
      if (!convs.has(e.conv)) convs.set(e.conv, { heard: false, theirs: [], others: [] })
      const c = convs.get(e.conv)
      const theirs = (text) => { c.heard = true; c.theirs.push(` ${squash(text)} `) }
      const other = (text) => { c.others.push(` ${squash(text)} `) }
      if (e.type === 'received') {
        if (e.person?.id === pid) { (e.joined ? out.joined : out.asked).add(e.q); if (e.person.name) out.names.add(e.person.name); theirs(e.text) } else if ((e.consult || e.handed)?.people?.some((p) => p?.id === pid)) {
          const rest = e.consult ? null : withoutNote(e.text, e.handed.name)
          out.read.add(e.q)
          other(rest)
          theirs(String(e.text || '').slice(rest?.length || 0))
          if (rest !== e.text) out.cuts.set(e.prev, [['text', rest]])
        } else other(e.text)
      }
      for (const m of [...(e.messages || []), ...(e.pins || [])]) {
        if (m?.person?.id === pid && !laterTs(m.ts, f.ts)) { theirs(m.text); if (m.person.name) out.names.add(m.person.name); out.read.add(e.q) } else if (m && !m.you) other(m.text)
      }
      if (e.type === 'run.started') {
        if (e.sid) sids.set(e.q, [...(sids.get(e.q) || []), e.sid])
        // (Given earlier answers to its asker, one of which had: which ones, or any, in a version before.)
        if (e.earlier && (e.earlier.of || [...askers].filter(([, who]) => who && who === askers.get(e.q)).map(([q]) => q)).some((q) => heard.has(q))) heard.add(e.q)
        // (A scheduled post: whose messages it read, none of their words.)
        if (b.st.questions.get(e.q)?.how === 'scheduled') posts.set(e.q, posts.get(e.q) || false)
      }
      if (e.type === 'context' && e.people) posts.set(e.q, true)
      if (e.type === 'context' && e.people?.includes(pid)) { c.heard = true; out.read.add(e.q) }
      // Whether its answer had read them by now: in its conversation, in another its session was on, or in
      // what it was given.
      const mine = [e.q, ...(sids.get(e.q) || [])]
      const had = c.heard || out.read.has(e.q) || mine.some((x) => heard.has(x))
      if (had) for (const x of mine) heard.add(x)
      if ((e.type === 'handed' || e.type === 'consult.asked') && had) out.cuts.set(e.prev, ['note', 'question'])
      if (MADE.includes(e.type) && e.item && !about) {
        const it = `${e.item.id}|${e.q}`
        if (out.asked.has(e.q)) { if (!others.has(e.item.id)) out.items.add(e.item.id) } else if (had && e.item.source !== 'asked') out.maybe.add(it)
        else if (posts.get(e.q) !== false) out.seen.add(it)
      }
      if (e.type === 'pointer.learned' || e.type === 'pointer.refused') {
        const w = ` ${squash(e.words)} `
        const by = (l) => w.trim() && l.some((x) => x.includes(w))
        if (out.asked.has(e.q) || e.blanked?.words || f.points?.includes(e.pointer) || (by(c.theirs) && !by(c.others))) { out.cuts.set(e.prev, ['words']); if (e.pointer) out.points.add(e.pointer) } else if (had && e.pointer && !by(c.others)) out.maybePoints.add(e.pointer)
      }
    }
    out.posts = [...posts.values()].includes(false)
    return out
  }
  // Whether something remembered may be about them (item): all who said it did so in answers that had read
  // them, or it has their name. old: a note of its own whose question isn't in the record, so nobody can tell.
  function mayBe(its, pid) {
    const q = (x, y) => `${x.id}|${y.from?.q}`
    const names = nameIn([...its.names], pid)
    const may = (x) => tellers(x).every((y) => its.maybe.has(q(x, y))) || names(x.text)
    const old = (x) => tellers(x).every((y) => y.source === 'import' || (['remember', 'edit'].includes(y.source) && y.from?.q && !its.maybe.has(q(x, y)) && !its.seen.has(q(x, y))))
    return { may, old }
  }
  // The questions that has reached: theirs, the rest of the conversations they were in, those whose agent
  // read them, and every turn of the sessions that did; and those sessions (sids).
  function reach(id, pid) {
    const { read } = trail(id, pid)
    const all = qsOf(id)
    const convs = new Set(all.filter((x) => x.from?.id === pid || x.more.some((y) => y.person?.id === pid)).map((x) => x.conv))
    const sids = new Set(sessions.all().filter((s) => s.bot === id && (s.people || []).some((p) => p.id === pid)).map((s) => s.id))
    for (const x of all) if (convs.has(x.conv) || read.has(x.id)) for (const s of sidsOf(x)) sids.add(s)
    return { sids, theirs: all.filter((x) => convs.has(x.conv) || read.has(x.id) || sidsOf(x).some((s) => sids.has(s))) }
  }
  // Every session a question was a turn of: one it's gone on with in a new session had another before.
  const sidsOf = (q) => [...new Set([q.session, ...q.runs.map((r) => r.sid)])].filter(Boolean)
  // An answer under way whose agent has read some of what someone being forgotten said, or did before they
  // were: nothing's learned from it, and it isn't gone on from (answer(), propose() in frontdesk.js).
  const heardThem = (id, q) => [...(bots.get(id)?.st.forgot || [])].some(([pid, f]) => f.waits.includes(q.id) || (f.open && q.state === 'answering' && reach(id, pid).theirs.includes(q)))
  // Something remembered that's on its way out: given to no one meanwhile.
  const leaving = (id, item) => [...(bots.get(id)?.st.forgot.values() || [])].some((f) => f.open && f.items.includes(item))

  function hold(id, pid, work) {
    let end
    const mark = { pid, done: new Promise((r) => { end = r }) }
    marks.set(id, [...(marks.get(id) || []), mark])
    const p = (line.get(id) || Promise.resolve()).then(work).finally(() => { marks.set(id, marks.get(id).filter((x) => x !== mark)); end() })
    line.set(id, p.catch(() => {}))
    return p
  }

  // ---------- Theirs ends ----------
  const answering = (q) => q.state === 'answering' && !(q.closing && flights.has(q))
  const toStart = (q) => ['queued', 'starting', 'consulting', 'screened'].includes(q.state) || (q.state === 'received' && flights.has(q))
  // Each of them (theirs(): a list) ended, and nothing under way for any: the ones that wouldn't, in time.
  async function endAll(id, theirs, { why, by }) {
    const till = Date.now() + END_MS
    for (;;) {
      for (const q of theirs()) {
        d.abort(q)
        const was = q.state
        if (toStart(q)) { record(id, 'stopped', at(q, { by, why })); d.unwait(id, q) } else if (answering(q)) await within(d.stopRun(id, q, { why: '!forget me', by }), Math.max(1000, till - Date.now()))
        // (Asked by a Chief: it hears there's no answer coming, and goes on without it.)
        if (q.consult && was !== q.state && q.state === 'stopped') d.consultOver(id, q)
      }
      await landed(theirs(), Math.max(1000, till - Date.now()))
      await new Promise((r) => setImmediate(r))
      const left = theirs().filter((q) => flights.has(q) || toStart(q) || answering(q))
      if (!left.length || Date.now() >= till) return left
      await new Promise((r) => setTimeout(r, 50))
    }
  }

  // ---------- Every copy of some questions' runs ----------
  // What Bridge AI keeps of them beside the bot's record. What's still at work on them is stopped and
  // their terminals closed first: one that's open is written down again as it closes. Then what each
  // helper was asked and said, its task's outcome (delegate.js scrub), what went into its terminal and
  // its place among the closed agents (d.forgetRuns), their transcripts and files. but: helpers of a
  // session still answering someone. { left: what couldn't be deleted, by name; unsure: some may be
  // left that can't be told from somebody else's }.
  async function copies(id, qs, ss, { why, by, but = new Set() }) {
    const left = new Set()
    let unsure = false
    const not = (how) => { if (how === 'unsure' || how === 'unseen') unsure = true }
    for (const s of ss) not(await d.endSession(s, { why, by, archived: false }).catch(() => 'unsure'))
    const runs = qs.flatMap((q) => q.runs.map((r) => ({ q, r }))).filter(({ r }) => !but.has(r.helper))
    const ids = [...new Set([...runs.map(({ r }) => r.helper), ...ss.map((s) => s.helper)].filter(Boolean))]
    // (The record has each run's terminal too, as the helpers kept are only the latest. One begun as a copy
    // of a conversation of yours: never that one, whatever its agent was taken to be on.)
    // (One of Bridge AI's own terminals has its number for good, so all that went in is its agent's
    // (lasting), but only while those are what runs agents: herdr may have given it to another since.)
    const theirs = []
    const lasts = (term, how) => term === 'builtin' && how !== 'unseen'
    const how = new Map() // a run's helper, or its terminal -> what came of closing it
    for (const { q, r } of runs) {
      if (!r.pane || delegate.get(r.helper)) continue
      how.set(r.pane, await d.close({ paneId: paneOfKey(r.pane), session: /^@(.*)\/[^/]*$/.exec(r.pane)?.[1] || '', term: r.term, sessionId: r.cli === r.from ? null : r.cli, label: delegate.tabOf(titled(id, q, r)[0]) }, { archived: false }).catch(() => 'unsure'))
      not(how.get(r.pane))
    }
    for (const hid of ids) {
      if (!delegate.get(hid)) continue
      if (!await within(delegate.launched(hid), END_MS)) { left.add('agents'); continue }
      const h = delegate.get(hid)
      const was = h.paneId ? await d.closeOwn(h, { archived: false }).catch(() => 'unsure') : 'gone'
      how.set(hid, was)
      not(was)
      if (h.state !== 'ended') await delegate.drop(h.id).catch(() => {})
      if (h.paneId) theirs.push({ pane: d.keyOfPane(h), sessionId: h.sessionId === h.fork ? null : h.sessionId, from: Date.parse(h.startedAt), to: was === 'closed' || h.state !== 'ended' ? Date.now() : Date.parse(h.endedAt), lasting: lasts(h.term, was) })
    }
    for (const { r } of runs) if (r.pane) theirs.push({ pane: r.pane, sessionId: r.cli === r.from ? null : r.cli, from: Date.parse(r.at), to: Date.parse(r.endedAt) || Date.now(), lasting: lasts(r.term, how.get(r.helper) || how.get(r.pane)) })
    const old = older(id, runs.filter(({ r }) => r.agent !== 'model' && !r.pane && !delegate.get(r.helper)))
    for (const x of [...delegate.scrub(ids), ...old.left, ...d.forgetRuns([...theirs, ...old.runs], old.closed)]) left.add(x)
    const { trace } = bots.get(id)
    for (const q of qs) {
      try { trace.dropNamed('runs', `${q.id}-`) } catch { left.add('transcripts') }
      // (An answer still waiting for you, or on its way, keeps the files it goes with.)
      const waits = q.state === 'draft' || d.sending(q)
      for (const f of filesOf((n) => (n === q.id || n.startsWith(`${q.id}-`)) && !q.runs.some((r) => but.has(r.helper)), waits ? [dirs.OUT] : [])) if (!f()) left.add('files')
    }
    return { left: [...left], unsure: unsure || old.unsure }
  }
  // What's in the bots' own folders by some names, each as what deletes it (false when it can't).
  const filesOf = (named, not = []) => [dirs.FILES, dirs.OUT, dirs.BRIEFS, dirs.WRITES, botfiles.OUTBOX, botmcp.RUNS].filter((x) => !not.includes(x)).flatMap((dir) => {
    let l = []
    try { l = fs.readdirSync(dir) } catch { /* none yet */ }
    return l.filter(named).map((n) => () => { try { fs.rmSync(path.join(dir, n), { recursive: true, force: true }); return true } catch { return false } })
  })
  // A run's helper as it was named on the bots' list (answer() in frontdesk.js), by each name its bot has had.
  const namesOf = (id) => [...new Set([d.keptOf(id)?.name, ...bots.get(id).trace.events().filter((e) => e.type === 'settings.changed' && e.setting === 'name').flatMap((e) => [e.old, e.new])].filter((x) => typeof x === 'string' && x))]
  const titled = (id, q, r, names = [d.keptOf(id)?.name || '']) => names.map((n) => ({ role: 'answer', title: `${n}: ${r.sid ? `session ${String(r.sid).slice(1)}` : `question ${q.id.replace(/^.*q/, '')}`}` }))
  // Runs from a version before, whose terminal the record doesn't say, their helpers off the list since:
  // found by their conversation among the closed agents, by their own words with who said them in what
  // went into the terminals at the time, and by their name among the tasks. One from then that reads
  // like a bot's and can't be told whose it was is left: unsure.
  function older(id, runs) {
    const out = { runs: [], closed: [], left: [], unsure: false }
    if (!runs.length) return out
    const names = namesOf(id)
    const only = names.every((n) => ![...bots.keys()].some((x) => x !== id && namesOf(x).includes(n)))
    const asked = (q) => [{ person: q.from, text: q.text }, ...q.more].filter((x) => squash(x.text)).map((x) => squash(`question from ${d.nameSafe(x.person?.name) || 'someone'} ----- ${x.text}`).slice(0, 180).trim())
    const every = [...bots.keys()].flatMap((x) => qsOf(x).flatMap(asked))
    const asks = /----- (question from |conversation -----)/
    const sent = d.kept.sent((t) => asks.test(t) || /^Your (brief|next message) is in /m.test(t))
    const closed = d.kept.closed().filter((x) => x.workspace === space && /^Answer: /.test(x.label || ''))
    const tasks = d.tasks.list().items.filter((x) => x.outcome || x.needs)
    const has = (text, words) => { const t = squash(text); return words.some((w) => t.includes(w)) }
    for (const { q, r } of runs) {
      const from = Date.parse(r.at)
      const to = Date.parse(r.endedAt) || Date.now()
      const mine = asked(q)
      const paths = [`${path.sep}${q.id}-`, ...(r.sid ? [`${path.sep}${r.sid}${path.sep}`] : [])]
      for (const t of sent.filter((x) => x.at >= from - 60000 && x.at <= to + 1000)) {
        if (has(t.text, mine) || paths.some((p) => t.text.includes(p))) out.runs.push({ pane: t.pane, sessionId: null, from, to })
        else if (asks.test(t.text) && !has(t.text, every)) out.unsure = true
      }
      const labels = titled(id, q, r, names).map((x) => `Answer: ${x.title}`)
      const cli = r.cli === r.from ? null : r.cli
      for (const x of closed) {
        // (A long name was cut, and may be another's.)
        const [start, end] = String(x.label).split('…')
        const cut = end !== undefined
        const named = labels.some((l) => (cut ? l.startsWith(start) && l.endsWith(end) : l === x.label))
        if (cli && x.sessionId ? x.sessionId === cli : named && !cut && only && Date.parse(x.closedAt) >= from) { out.closed.push(x.id); out.runs.push({ pane: x.oldPaneId, sessionId: null, from, to }) } else if (named && (cut || !only) && Date.parse(x.closedAt) >= from && !(cli && x.sessionId)) out.unsure = true
      }
      for (const x of tasks.filter((y) => y.added === DAY(from) && titled(id, q, r, names).some((z) => z.title === y.title))) {
        if (!only) { out.unsure = true; continue }
        try { d.tasks.update(x.id, { outcome: null, needs: null }) } catch { out.left.push('tasks') }
      }
    }
    return out
  }

  // ---------- Someone forgotten ----------
  // Their memory deleted, their words in the record blanked (the record that an exchange happened stays,
  // and the chain still holds), and what's kept of the conversations they were in deleted (copies). What
  // it did is itself in the record, and they're told in the thread they asked in: cmd, their question.
  function person(id, who, { by, cmd }) {
    const b = bots.get(id)
    if (!b || !who?.id) return Promise.resolve()
    const pid = String(who.id)
    // (What it remembered from them, by id, the last time's too: kept with it, as what was given it is
    // found by that after it's gone.)
    const was = b.st.forgot.get(pid)
    const its = trail(id, pid, { at: new Date().toISOString(), ts: cmd.ts, items: [...(was?.items || []), ...idsOf(id, b.memory, pid)], edits: was?.edits })
    record(id, 'forget.started', at(cmd, { person: { id: pid, name: who.name || null }, by, items: [...its.items], ...(was?.agreed.length ? { agreed: was.agreed } : {}), ...(its.edits.size ? { edits: [...its.edits] } : {}) }))
    for (const q of qsOf(id)) if (q.attachMore) q.attachMore = q.attachMore.filter((x) => x.by !== pid)
    return again(id, pid)
  }
  const again = (id, pid, { resumed = false } = {}) => hold(id, pid, async () => {
    const b = bots.get(id)
    const f = b?.st.forgot.get(pid)
    if (!f) return // (its whole history deleted meanwhile)
    const by = f.by
    const why = '!forget me'
    const own = () => qsOf(id).filter((q) => q.from?.id === pid)
    const others = () => qsOf(id).filter((q) => q.from?.id !== pid)
    // (What may be about them is given to no answer from now.)
    try { b.memory.doubt(pid, mayBe(trail(id, pid), pid).may) } catch { /* below, and said */ }
    // (A conversation of theirs isn't gone on with by anyone, from now.)
    const { sids: had } = reach(id, pid)
    for (const s of d.going()) if (had.has(s.id)) sessions.patch(s.id, { forget: true })
    for (const q of own()) if ((answering(q) || toStart(q)) && q.more.some((x) => x.person?.id && x.person.id !== pid)) d.queue(id, q, 'stopped', 'I\'ve stopped the answer I was writing here: a conversation it had read is being deleted. Ask me again and I\'ll start afresh.')
    const stuck = await endAll(id, own, { why, by })
    await landed(others(), LAND_MS, { runs: false })

    // What it remembered of them, and learned from what they said.
    let left = 0
    const goes = (does, none) => { try { return does() } catch { left++; return none } }
    const its = trail(id, pid)
    const { may, old } = mayBe(its, pid)
    // (Your corrections of what it answered them first, to Recently Deleted for you, without what they'd
    // asked. One there's no room for there stays where it is, as it'd be there.)
    const stay = []
    let yours = 0
    for (const { item, n } of yourReplies(b.memory.from(pid), pid)) { try { if (!filed(id, item)) await d.keepMemory(id, item, n); yours++ } catch (e) { stay.push(item.id); console.log(`A bot's answer you had corrected couldn't be kept in Recently Deleted: it stays in its memory (${e.code || e.message})`) } }
    const { gone: took, shared } = goes(() => b.memory.forgetPerson(pid, stay), { gone: [], shared: 0 })
    const doubts = goes(() => b.memory.doubt(pid, may), [])
    const bin = await forgetDeleted(id, pid, { agreed: f.agreed, may }) // (and of what you had deleted: trash.js)
    const older = b.memory.list().filter((x) => old(x) && !x.doubt?.includes(pid) && !x.looked?.includes(pid)).length
    const ctx = goes(() => b.people.forget(pid), { kept: 0, proposed: 0 })
    // (A Chief's note went with someone else's words into their running context, before it was left out.)
    goes(() => b.people.trim((x, who) => {
      const q = its.read.has(x.q) ? b.st.questions.get(x.q) : null
      if (!q?.handedAs || !String(x.asked).includes(noteStart(q.handedAs))) return x.asked
      return [withoutNote(q.text, q.handedAs), ...q.more.filter((y) => y.person?.id === who).map((y) => y.text)].filter(Boolean).join(' ')
    }), 0)
    // (One that only may be theirs, and you've deleted: it was, and goes from its record.)
    f.points = pointers.missing(its.maybePoints)
    const points = await pointers.forgetBot({ bot: id, person: pid, also: its.points, may: its.maybePoints }).catch(() => ({ gone: 0, left: 1, yours: 0, wait: 0, bin: 0 }))
    const memory = Math.max(0, took.length - yours) + bin.gone
    left += bin.left + points.left

    const { sids, theirs } = reach(id, pid)
    const busy = others().filter((x) => (theirs.includes(x) && (underWay(x))) || (x.state !== 'answering' && flights.has(x)))
    const went = await clean(id, pid, theirs.filter((x) => !busy.includes(x)), sids, busy, { why, by })
    const agent = theirs.some((x) => x.runs.some((r) => r.agent && r.agent !== 'model'))
    const waits = busy.map((x) => x.id)
    const not = { ...(left ? { left } : {}), ...went.not, ...(stuck.length ? { copies: (went.not.copies || 0) + stuck.length } : {}) }
    const wait = { noted: doubts.filter((x) => !wrote(x)).length + points.wait, own: doubts.filter(wrote).length, bin: bin.wait + points.bin, older, broken: unread(b) }
    const r = { ...not, ...wait, memory: resumed ? null : memory, waits: waits.length > 0, logs: agent, yours: points.yours, also: elsewhere(id, pid), shared, posts: its.posts }
    const says = said(id, r)
    record(id, 'forgotten', { person: { id: pid, name: f.name }, says, memory, ...(yours ? { yours } : {}), ...(wait.noted + wait.own ? { doubts: wait.noted + wait.own } : {}), ...(wait.bin > yours ? { bin: wait.bin - yours } : {}), ...(shared ? { shared } : {}), ...(older ? { older } : {}), ...(wait.broken.length ? { broken: wait.broken } : {}), ...(its.posts ? { posts: true } : {}), ...not, context: ctx.kept + ctx.proposed, pointers: points.gone, events: went.events, transcripts: went.transcripts, by, convs: [...new Set(theirs.map((x) => x.conv))], ...(waits.length ? { waits } : {}), ...(r.also.length ? { also: r.also.map((x) => ({ id: x.id, name: x.name })) } : {}) })
    tell(id, f.cmd, says)
    d.next(id)
    d.changed()
  })
  // What it remembered, in a file that couldn't be read: it's still there, and nobody can tell who's in it.
  function unread(b) {
    const dir = path.dirname(b.memory.file)
    const in_ = (at, is) => { try { return fs.readdirSync(at).filter((n) => is.test(n)).map((n) => path.relative(DATA, path.join(at, n))) } catch { return [] } }
    return [...[b.memory, b.people].filter((x) => x.problem()).map((x) => path.relative(DATA, x.file)), ...in_(dir, /^(memory|people)\.broken-\d+\.json$/), ...in_(DATA, /^pointers\.broken-\d+\.json$/)]
  }
  // You've deleted one that may have been about them, or changed it: it was. Its other copies go now: its
  // lines in the record (before you changed it), and the copies of the answers it was given to. What was
  // noted in one of those is yours to look at next.
  function agreed(id, item, { edited = false } = {}) {
    for (const pid of item.doubt || []) {
      const f = bots.get(id)?.st.forgot.get(pid)
      if (!f) continue
      record(id, 'forget.agreed', { person: { id: pid, name: f.name || null }, memory: item.id, ...(edited ? { edited: true } : {}) })
      finish(id, pid)
    }
  }
  // (Many deleted at once are gone through once: what's deleted before it starts is all seen to, and
  // what's deleted meanwhile is still to do (more), if Bridge AI stops before it.)
  const due = new Set()
  function finish(id, pid) {
    const one = `${id}/${pid}`
    if (due.has(one)) return
    due.add(one)
    const p = (line.get(id) || Promise.resolve()).then(async () => {
      due.delete(one)
      const b = bots.get(id)
      const f = b?.st.forgot.get(pid)
      if (!f || f.open) return
      try { b.memory.doubt(pid, mayBe(trail(id, pid), pid).may) } catch { /* the next time */ }
      const given = new Set(b.trace.events().filter((e) => e.type === 'run.started' && (e.memory || []).some((x) => f.items.includes(x) || e.at <= f.edits.get(x))).map((e) => e.q))
      const sids = new Set(qsOf(id).filter((q) => given.has(q.id)).flatMap(sidsOf))
      const qs = qsOf(id).filter((q) => given.has(q.id) || sidsOf(q).some((s) => sids.has(s)))
      const busy = qs.filter(underWay)
      const went = await clean(id, pid, qs.filter((q) => !busy.includes(q)), sids, busy, { why: '!forget me', by: f.by })
      record(id, 'forgotten', { person: { id: pid, name: f.name || null }, agreed: true, memory: 0, ...went.not, events: went.events, transcripts: went.transcripts, by: f.by, convs: [...new Set(qs.map((x) => x.conv))], waits: [...new Set([...f.waits, ...busy.map((q) => q.id)])], ...(due.has(one) ? { more: true } : {}) })
      d.changed()
    }).catch((e) => console.log(`What was agreed to be someone's couldn't all be deleted (${e.code || e.message})`))
    line.set(id, p)
  }
  const underWay = (q) => flights.has(q) || ['answering', 'starting', 'consulting'].includes(q.state)
  // The copies of some questions' runs, then their words in the record: { not: what couldn't go, events, transcripts }.
  async function clean(id, pid, qs, sids, busy, { why, by }) {
    const b = bots.get(id)
    const going = d.going().filter((s) => s.bot === id && sids.has(s.id))
    const kept = going.filter((s) => busy.some((q) => sidsOf(q).includes(s.id)) || d.sessionBusy(s))
    for (const s of kept) sessions.patch(s.id, { forget: true })
    const had = qs.flatMap((q) => q.runs).filter((r) => r.transcript?.file).length
    const c = await copies(id, qs, going.filter((s) => !kept.includes(s)), { why, by, but: new Set([...kept.map((s) => s.helper), ...busy.map((q) => q.helper)].filter(Boolean)) })
    let events = 0
    let unblanked = false
    try { events = blank(id, pid) } catch { unblanked = true }
    for (const q of qs) if (q.from?.id === pid) { delete q.attach; delete q.attachMore; delete q.pendingHeld }
    return { not: { ...(unblanked ? { unblanked } : {}), ...(c.left.length ? { copies: c.left.length } : {}), ...(c.unsure ? { unsure: true } : {}) }, events, transcripts: had }
  }
  // Their words in the record: what they wrote, the names of the files they sent, and what the bot made of
  // it for something else (what it asked another bot for them, its note to one it handed it to, what it
  // noted they call something, what it learned). How many of its events had any.
  function blank(id, pid) {
    const b = bots.get(id)
    const evs = b.trace.events()
    // (Up to when they said so: what they've said since stays.)
    const f = b.st.forgot.get(pid)
    const own = evs.filter((e) => e.type === 'received' && e.person?.id === pid && e.at <= f.at)
    const before = (e) => e.at <= f.at || (e.type !== 'received' && !!e.q && String(b.st.questions.get(e.q)?.heardAt) <= f.at)
    const { asked, joined, items, edits, cuts } = trail(id, pid)
    const sent = new Set(own.flatMap((e) => [...(e.files || []).map((x) => x?.name), ...(e.notRead || [])]).filter(Boolean).flatMap((n) => [n, d.safeName(n)]))
    // (A file of theirs, where its agent read it: by its name, in the folder made for a question they
    // asked or joined. Somebody else's may have the same name.)
    const folders = qsOf(id).filter((q) => asked.has(q.id) || joined.has(q.id)).flatMap((q) => [[dirs.FILES, q.id], ...q.runs.filter((r) => r.sid).map((r) => [dirs.SESSIONS, r.sid, 'files', `turn-${r.turn}`])])
      .map(([dir, ...l]) => path.join(path.basename(path.dirname(dir)), path.basename(dir), ...l) + path.sep)
    const theirFile = (p) => sent.has(String(p || '').split(/[\\/]/).at(-1)) && folders.some((x) => String(p).includes(x))
    const n = b.trace.forget((e) => {
      const out = []
      if (e.item && (items.has(e.item.id) || e.at <= edits.get(e.item.id) || asked.has(e.q))) out.push('item.text', 'before')
      if (!before(e)) return out
      const each = (k, is, tail = '') => (Array.isArray(e[k]) ? e[k] : []).forEach((x, i) => { if (is(x)) out.push(`${k}.${i}${tail}`) })
      if (e.person?.id === pid) { out.push('text', 'before', 'after'); each('files', () => e.type === 'received', '.name'); each('notRead', () => e.type === 'received') }
      for (const k of ['messages', 'pins']) each(k, (x) => x?.person?.id === pid && !laterTs(x.ts, f.ts), '.text')
      out.push(...(cuts.get(e.prev) || []))
      if (asked.has(e.q) && e.type === 'sent' && e.kind === 'command' && e.q !== f.cmd) out.push('text') // (what it said it remembers of them)
      if (asked.has(e.q) || joined.has(e.q)) {
        each('attached', (x) => sent.has(x?.name), '.name')
        each('problems', (x) => [...sent].some((y) => String(x).startsWith(`${y}: `)))
      }
      if (e.type === 'run.read') each('files', (x) => theirFile(x?.what), '.what')
      if (e.type === 'draft') each('sources', theirFile)
      return out
    })
    // (What the desk knows of them too: the same, read back from the record, for those there now.)
    const st = fresh()
    for (const e of b.trace.events()) apply(st, e)
    for (const [qid, q] of b.st.questions) { const x = st.questions.get(qid); if (x) { Object.assign(q, { text: x.text, files: x.files, more: x.more, consulting: q.consulting && x.consulting ? { ...q.consulting, question: x.consulting.question } : q.consulting, sources: x.sources }); q.runs.forEach((r, i) => { if (x.runs[i]) r.reads = x.runs[i].reads }) } }
    b.st.changes = st.changes
    return n
  }
  // The other bots with a record of their own of what this person said here, in a question they asked or
  // joined or that a Chief put together from it: one it asked or handed it to, or that handed it here.
  // Theirs to say it to (its record isn't this bot's to change), where that bot answers them (not: no).
  function elsewhere(id, pid) {
    const from = (q) => q.consult?.by || q.handedBy || null
    const spoke = (q) => (q.chiefPeople || []).some((p) => p?.id === pid)
    const has = (q) => (q.from?.id === pid && !!q.text) || q.more.some((x) => x.person?.id === pid && x.text) || (spoke(q) && (q.consult ? !!q.text : withoutNote(q.text, q.handedAs) !== q.text))
    const here = new Set(qsOf(id).filter((q) => q.from?.id === pid || q.more.some((x) => x.person?.id === pid) || spoke(q)).map(from))
    return [...bots.keys()].filter((x) => x !== id && (qsOf(x).some((q) => from(q) === id && has(q)) || (here.has(x) && qsOf(x).some(has))))
      .map((x) => ({ id: x, name: d.keptOf(x)?.name || x, deleted: !d.botOf(x), no: !!d.botOf(x) && d.refuses(x, pid) }))
  }
  function said(id, r) {
    const who = d.ownerName(d.botOf(id))
    const blanked = r.unblanked ? '' : ', and your words in my record are blanked'
    const count = r.memory == null ? '' : ` (${things(r.memory)})`
    const not = [r.left && `${things(r.left)} I remembered about you`, r.unblanked && 'your words in my record', r.copies && `the copies of our conversations on ${who}'s computer`].filter(Boolean)
    const did = `I've deleted what I remembered about you${count}${blanked}.`
    const here = r.also.filter((x) => !x.deleted && !x.no).map((x) => x.name)
    const closed = r.also.filter((x) => x.no).map((x) => x.name)
    const past = r.also.filter((x) => x.deleted).map((x) => x.name)
    return [
      not.length ? `Not all of it: I couldn't delete ${listed(not)} just now. Say !forget me again in a while. The rest is deleted${count}${blanked}.` : r.waits || r.unsure || r.noted || r.own || r.bin || r.older || r.broken.length || r.posts ? did : `Done: ${did}`,
      r.waits && 'I\'m still writing an answer for someone else that has read some of what you said. Its copies go once it\'s finished.',
      r.unsure && `Copies of older conversations may still be on ${who}'s computer: I can't tell which were ours.`,
      r.posts && `Posts I was scheduled to write before may have read what you said in their channel. I can't tell, so their copies are still on ${who}'s computer.`,
      r.noted && `${things(r.noted)} I noted may be about you, or repeat what you said: I've stopped using ${r.noted > 1 ? 'them' : 'it'}, and asked ${who} to look and to delete ${r.noted > 1 ? 'any that are' : 'it if it is'}.`,
      r.own && `${things(r.own)} ${who} wrote for me may be about you, or repeat what you said: I've asked them to look.`,
      r.bin && `${things(r.bin)} that may be about you, or repeat what you said, ${r.bin > 1 ? 'are' : 'is'} in ${who}'s Recently Deleted: I don't use ${r.bin > 1 ? 'them, and they go' : 'it, and it goes'} from there within 30 days.`,
      r.older && `${things(r.older)} I remember ${r.older > 1 ? 'are' : 'is'} from before my record begins, so I can't tell whether ${r.older > 1 ? 'they' : 'it'} came from what you said: ask ${who} to look.`,
      r.broken.length > 0 && `${r.broken.length > 1 ? `${r.broken.length} files` : 'A file'} of what I remembered can't be read, so I can't tell whether you're in ${r.broken.length > 1 ? 'them' : 'it'}: ask ${who} to delete ${r.broken.length > 1 ? 'them' : 'it'}.`,
      r.shared && `${things(r.shared)} I also know from somebody else ${r.shared > 1 ? 'stay' : 'stays'}, as theirs.`,
      here.length && `${listed(here)} ${here.length > 1 ? 'have what you said too, in their own records' : 'has what you said too, in its own record'}. I can't pass this on for you: say !forget me to ${here.length > 1 ? 'each of them' : 'it'} yourself.`,
      closed.length && `${listed(closed)} ${closed.length > 1 ? 'have what you said too, in their own records, and don\'t' : 'has what you said too, in its own record, and doesn\'t'} answer you: ask ${who} about it.`,
      past.length && `${listed(past)}, deleted since, had what you said too: ask ${who} to delete ${past.length > 1 ? 'their' : 'its'} activity history.`,
      r.yours && `${who} has kept ${r.yours === 1 ? 'a name you gave something' : `${r.yours} names you gave things`} in their own Pointers: ask ${who} to delete ${r.yours === 1 ? 'it' : 'them'}.`,
      `That we talked stays in my record, with my answers and any files I made.${r.logs ? ` The agent I answer with also keeps its own log of our conversations on ${who}'s computer, and I can't delete that.` : ''}`,
    ].filter(Boolean).join(' ')
  }
  function tell(id, cmd, text) { const q = bots.get(id)?.st.questions.get(cmd); if (q) d.queue(id, q, 'command', text) }

  // Someone else's answer that had read what they said, finished since: what it kept of it goes now, and
  // they're told. (Its session's other turns with it.)
  const rest = (id, pid, f) => {
    if (f.going) return
    const waits = f.waits.map((x) => bots.get(id).st.questions.get(x)).filter(Boolean)
    const sids = new Set(waits.flatMap(sidsOf))
    for (const s of d.going()) if (!s.forget && sids.has(s.id)) sessions.patch(s.id, { forget: true })
    if (waits.some(underWay) || d.going().some((s) => sids.has(s.id) && d.sessionBusy(s))) return
    f.going = true
    const p = (line.get(id) || Promise.resolve()).then(async () => {
      const b = bots.get(id)
      if (b?.st.forgot.get(pid) !== f) return
      const went = await clean(id, pid, qsOf(id).filter((x) => waits.includes(x) || sidsOf(x).some((s) => sids.has(s))), sids, [], { why: '!forget me', by: f.by })
      const who = d.ownerName(d.botOf(id))
      const says = f.quiet ? null : went.not.copies || went.not.unblanked ? `The answer I was still writing is finished, but I couldn't delete all its copies of what you said on ${who}'s computer just now. Say !forget me again in a while.`
        : `The answer I was still writing is finished, and its copies of what you said are deleted.${went.not.unsure ? ` Some may still be on ${who}'s computer: I can't tell which were ours.` : ''}`
      record(id, 'forgotten', { person: { id: pid, name: f.name || null }, ...(says ? { says } : { agreed: true }), rest: true, memory: 0, ...went.not, events: went.events, transcripts: went.transcripts, by: f.by, convs: [...new Set(waits.map((x) => x.conv))] })
      if (says) tell(id, f.cmd, says)
      d.changed()
    }).catch((e) => console.log(`A bot's copies of what someone said couldn't be deleted (${e.code || e.message})`)).finally(() => { f.going = false })
    line.set(id, p)
  }
  const tick = () => { for (const [id, b] of bots) for (const [pid, f] of b.st.forgot) if (!f.open && f.waits?.length) rest(id, pid, f) }

  // ---------- All of it ----------
  // A deleted bot's activity history: every month of its record goes, and a trace.deleted line takes their
  // place, as when months go for their age, so that it was deleted, when and by whom stays in the record
  // (until the time it's kept for runs out). With it goes every other copy of its conversations, first:
  // when one of them can't, the record stays, which is what finds them again, and it says so. older:
  // copies from a version before may be left, that can't be told from somebody else's.
  function all(id, { why = 'Its activity history was deleted', device = null, by = d.doer(), resumed = false } = {}) {
    if (!bots.has(id)) return Promise.resolve({})
    if (!resumed) record(id, 'history.deleting', { by, ...(device ? { device } : {}), why })
    return hold(id, '*', async () => {
      const b = bots.get(id)
      if (!b) return {}
      const no = (e) => { record(id, 'history.kept', { why: e }); d.changed(); throw Object.assign(new Error('Its activity history is still here: Bridge AI couldn\'t delete every copy of its conversations just now. Try again in a while.'), { status: 500 }) }
      const stuck = await endAll(id, () => qsOf(id), { why, by })
      if (stuck.length) no('An answer of its wouldn\'t stop')
      const c = await copies(id, qsOf(id), d.going().filter((s) => s.bot === id), { why, by })
      for (const f of filesOf((n) => n.startsWith(`${id}-q`))) if (!f()) c.left.push('files')
      const points = await pointers.forgetBot({ bot: id }).catch(() => ({ left: 1 }))
      if (points.left) c.left.push('pointers')
      if (c.left.length) no(`Couldn't delete: ${[...new Set(c.left)].join(', ')}`)
      d.dropChanges(id)
      d.dropOutbox(id)
      const e = b.trace.clear('trace.deleted', { all: true, by, ...(device ? { device } : {}), why, ...(c.unsure ? { older: true } : {}) })
      b.st = fresh()
      apply(b.st, e)
      d.changed()
      return { older: c.unsure }
    })
  }

  // One cut off part way, as Bridge AI starts: nothing of theirs starts from now, and it's carried on once
  // the agents that were open are back.
  function resume(id) {
    const { st, trace } = bots.get(id)
    // (Stopped as it was done, before they were told: told now.)
    for (const f of st.forgot.values()) if (!f.open && f.says && !d.told(f.cmd, trace.events().filter((e) => e.q === f.cmd && e.at >= f.done))) tell(id, f.cmd, f.says)
    for (const [pid, f] of st.forgot) if (!f.open && f.owes) finish(id, pid)
    const open = [...st.forgot].filter(([, f]) => f.open)
    const clearing = st.clearing && !d.botOf(id)
    if (!open.length && !clearing) return
    line.set(id, new Promise((r) => { setTimeout(r, 2000) }))
    if (clearing) all(id, { ...st.clearing, resumed: true }).catch(() => {}) // (said in its record, and on its page)
    for (const [pid] of open) again(id, pid, { resumed: true }).catch((e) => console.log(`Someone's words couldn't all be deleted (${e.code || e.message})`))
  }

  return { held, over, look, fly, sooner, gone, unsaid, heardThem, leaving, person, agreed, all, tick, resume, isOver: (e) => e?.over === true }
}
