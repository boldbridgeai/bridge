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
//   - Whose words something has is told by the record (trail): what they wrote, whose agent read it or
//     was given what was learned from it, and what the bot made of it for someone else.
//   - What it learned from someone else's question goes only where most of its words were theirs alone.
//     One that only may repeat them, and anything you wrote, isn't deleted for it: you're asked to look
//     (doubt), and they're told so. Your corrections of what it answered them wait in Recently Deleted
//     for you, without what they had asked.
//   - It's in the record as it begins (forget.started, history.deleting), so one cut off part way is
//     carried on when Bridge AI starts again (resume).
// Their agent's own log of a conversation (~/.claude, ~/.codex) is that agent's: it stays, and whoever
// asked is told so.
import fs from 'node:fs'
import path from 'node:path'
import * as botfiles from './botfiles.js'
import * as botmcp from './botmcp.js'
import * as pointers from './pointers.js'
import { forgetDeleted, idsOf, replyOf, yourReplies } from './botmemory.js'
import { laterTs } from './connector.js'
import { paneOfKey } from './scope.js'

const END_MS = 90000 // how long theirs may take to end (one starting waits for its agent to be there)
const LAND_MS = 15000 // and someone else's, just starting, to have read what it reads
const OVER = Object.assign(new Error('It was stopped'), { over: true })
const DAY = (at) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const squash = (s) => String(s || '').normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase()
// Its words, whole: the longer ones, as short ones are anyone's (or any that aren't plain letters). In a
// script written without spaces, as a dictionary parts them.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
let parts = null
const wordsOf = (s) => {
  const t = squash(s)
  const l = UNSPACED.test(t) ? [...(parts ||= new Intl.Segmenter(undefined, { granularity: 'word' })).segment(t)].filter((x) => x.isWordLike).map((x) => x.segment) : t.split(' ')
  return [...new Set(l.filter((w) => w.length > (/^[a-z]+$/.test(w) ? 3 : 1)))]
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

  // What the record has of someone's, to when they asked (f: { at, ts, items }), read through in order:
  //   asked, joined  the questions they asked, and those of others they joined
  //   read           those whose agent read what they'd said: around the question, in something remembered
  //                  from them, or in what a Chief made of a conversation they spoke in
  //   items, points  what it remembered from them and what they call something, by id. From a question of
  //                  someone else's (learned: with that question), where most of its words are ones that,
  //                  in that conversation, only they had said (or its words went already: one that
  //                  couldn't be deleted then)
  //   maybe          those that may repeat them, with that question: with a longer word nobody else has said
  //                  to it anywhere, or from a post that had read what they said, whose words it doesn't keep
  //   posts          a scheduled post from a version before, that didn't say whose messages it read
  //   cuts           what else has their words, or may, by the event's place in the chain: what it passed
  //                  on from a conversation they'd spoken in, and that as the bot it went to has it
  function trail(id, pid, f = bots.get(id).st.forgot.get(pid)) {
    const b = bots.get(id)
    const out = { asked: new Set(), joined: new Set(), read: new Set(), items: new Set(f.items), learned: new Map(), maybe: new Map(f.maybe), points: new Set(), cuts: new Map(), posts: false }
    const convs = new Map()
    const before = (e) => e.at <= f.at || (e.type !== 'received' && !!e.q && String(b.st.questions.get(e.q)?.heardAt) <= f.at)
    const evs = b.trace.events()
    const perhaps = [] // { id, q, only: the words of it that only they had said there }
    const posts = new Map() // a scheduled post it ran -> whether it says whose messages it read
    for (const e of evs) {
      if (e.type === 'run.started' && (e.memory || []).some((x) => out.items.has(x))) out.read.add(e.q)
      if (!before(e)) continue
      const about = e.type === 'memory.proposed' && e.item?.kind === 'person' && e.item.of === pid
      if (about) out.items.add(e.item.id) // (one you added yourself is in no conversation)
      if (!e.conv) continue
      if (!convs.has(e.conv)) convs.set(e.conv, { heard: false, blind: false, said: [], theirs: new Set(), others: new Set() })
      const c = convs.get(e.conv)
      const theirs = (text) => { c.heard = true; c.said.push(['theirs', text]) }
      const others = (text) => { c.said.push(['others', text]) }
      // (What the bot said, or you for it: its own words, but for those it repeats after them.)
      const its = (text) => { if (text) c.said.push(['its', text]) }
      // What of a text only they had said here: 'theirs' (most of it), 'maybe' (some), or nothing.
      const whose = (text, x = null) => {
        if (!c.heard) return null
        for (const [who, said] of c.said.splice(0)) for (const w of wordsOf(said)) { if (who === 'theirs') c.theirs.add(w); else if (who === 'others' || !c.theirs.has(w)) c.others.add(w) }
        const all = wordsOf(text)
        const only = all.filter((w) => c.theirs.has(w) && !c.others.has(w))
        if (x && (only.length || c.blind)) perhaps.push({ ...x, only, blind: c.blind })
        return only.length * 2 > all.length ? 'theirs' : null
      }
      if (e.type === 'received') {
        if (e.person?.id === pid) { (e.joined ? out.joined : out.asked).add(e.q); theirs(e.text) } else if ((e.consult || e.handed)?.people?.some((p) => p?.id === pid)) {
          const rest = e.consult ? null : withoutNote(e.text, e.handed.name)
          out.read.add(e.q)
          others(rest)
          theirs(String(e.text || '').slice(rest?.length || 0))
          if (rest !== e.text) out.cuts.set(e.prev, [['text', rest]])
        } else others(e.text)
      }
      for (const m of [...(e.messages || []), ...(e.pins || [])]) {
        if (m?.person?.id === pid && !laterTs(m.ts, f.ts)) { theirs(m.text); out.read.add(e.q) } else if (m?.you) its(m.text); else if (m) others(m.text)
      }
      // (A scheduled post: whose messages it read, none of their words.)
      if (e.type === 'run.started' && b.st.questions.get(e.q)?.how === 'scheduled') posts.set(e.q, posts.get(e.q) || false)
      if (e.type === 'context' && e.people) posts.set(e.q, true)
      if (e.type === 'context' && e.people?.includes(pid)) { c.heard = c.blind = true; out.read.add(e.q) }
      if (e.type === 'draft' || e.type === 'sent') its(e.text)
      if (e.type === 'draft.edited') its(e.after)
      if ((e.type === 'handed' || e.type === 'consult.asked') && c.heard) out.cuts.set(e.prev, ['note', 'question'])
      if (e.type === 'memory.proposed' && e.item && !about) {
        // (Your correction: none of it is theirs, though it may repeat them.)
        const yours = e.item.source === 'edit' ? replyOf(e.item.text) : null
        if (out.asked.has(e.q)) out.items.add(e.item.id)
        else if (yours != null) whose(yours, { id: e.item.id, q: e.q })
        else if (e.blanked?.['item.text'] || whose(e.item.text, { id: e.item.id, q: e.q })) { out.items.add(e.item.id); out.learned.set(e.item.id, e.q) }
      }
      if ((e.type === 'pointer.learned' || e.type === 'pointer.refused') && (out.asked.has(e.q) || whose(e.words))) { out.cuts.set(e.prev, ['words']); if (e.pointer) out.points.add(e.pointer) }
      else if (e.type === 'pointer.learned' && e.blanked?.words && e.pointer) out.points.add(e.pointer)
    }
    out.posts = [...posts.values()].includes(false)
    // (A short word, or one somebody else has said to it too, anywhere, is no sign of them.)
    const left = perhaps.filter((x) => !out.learned.has(x.id))
    if (left.some((x) => !x.blind)) {
      const said = new Set()
      const wanted = new Set(left.flatMap((x) => x.only))
      const add = (text) => { for (const w of wordsOf(text)) if (wanted.has(w)) said.add(w) }
      for (const e of evs) {
        if (e.type === 'received' && e.person?.id !== pid) add(e.text)
        for (const m of [...(e.messages || []), ...(e.pins || [])]) if (m?.person?.id !== pid && !m?.you) add(m?.text)
      }
      for (const x of left) if (x.blind || x.only.some((w) => !said.has(w) && !/^[a-z]{1,4}$/.test(w))) out.maybe.set(x.id, x.q)
    } else for (const x of left) out.maybe.set(x.id, x.q)
    return out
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
    // (What it remembered from them, by id: kept with it, as what was given it is found by that after it's gone.)
    // And what only may be theirs, the last time's too: once their words are blanked, nothing tells it.
    const its = trail(id, pid, { at: new Date().toISOString(), ts: cmd.ts, items: idsOf(id, b.memory, pid), maybe: b.st.forgot.get(pid)?.maybe })
    record(id, 'forget.started', at(cmd, { person: { id: pid, name: who.name || null }, by, items: [...its.items], ...(its.maybe.size ? { maybe: [...its.maybe] } : {}) }))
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
    const items = goes(() => b.memory.forgetPerson(pid, its.learned), [])
    // (Your corrections of what it answered them, for you, without what they'd asked.)
    let yours = 0
    for (const { item, n } of yourReplies(items)) { try { await d.keepMemory(id, item, n); yours++ } catch (e) { console.log(`A bot's answer you had corrected couldn't be kept in Recently Deleted (${e.code || e.message})`) } }
    const doubts = goes(() => b.memory.doubt(pid, new Map([...its.maybe, ...its.learned])), 0)
    const waited = await forgetDeleted(id, pid, its.learned) // (and of what you had deleted: trash.js)
    const ctx = goes(() => b.people.forget(pid), { kept: 0, proposed: 0 })
    // (A Chief's note went with someone else's words into their running context, before it was left out.)
    goes(() => b.people.trim((x, who) => {
      const q = its.read.has(x.q) ? b.st.questions.get(x.q) : null
      if (!q?.handedAs || !String(x.asked).includes(noteStart(q.handedAs))) return x.asked
      return [withoutNote(q.text, q.handedAs), ...q.more.filter((y) => y.person?.id === who).map((y) => y.text)].filter(Boolean).join(' ')
    }), 0)
    const points = await pointers.forgetBot({ bot: id, person: pid, also: its.points }).catch(() => ({ gone: 0, left: 1, yours: 0 }))
    const memory = items.length + waited.gone
    left += waited.left + points.left

    const { sids, theirs } = reach(id, pid)
    const busy = others().filter((x) => (theirs.includes(x) && (flights.has(x) || ['answering', 'starting', 'consulting'].includes(x.state))) || (x.state !== 'answering' && flights.has(x)))
    const went = await clean(id, pid, theirs.filter((x) => !busy.includes(x)), sids, busy, { why, by })
    const agent = theirs.some((x) => x.runs.some((r) => r.agent && r.agent !== 'model'))
    const waits = busy.map((x) => x.id)
    const not = { ...(left ? { left } : {}), ...went.not, ...(stuck.length ? { copies: (went.not.copies || 0) + stuck.length } : {}) }
    const r = { ...not, memory: resumed ? null : memory, waits: waits.length > 0, logs: agent, yours: points.yours, also: elsewhere(id, pid), doubts, posts: its.posts }
    const says = said(id, r)
    record(id, 'forgotten', { person: { id: pid, name: f.name }, says, memory, ...(yours ? { yours } : {}), ...(doubts ? { doubts } : {}), ...(its.posts ? { posts: true } : {}), ...not, context: ctx.kept + ctx.proposed, pointers: points.gone, events: went.events, transcripts: went.transcripts, by, convs: [...new Set(theirs.map((x) => x.conv))], ...(waits.length ? { waits } : {}), ...(r.also.length ? { also: r.also.map((x) => ({ id: x.id, name: x.name })) } : {}) })
    tell(id, f.cmd, says)
    d.next(id)
    d.changed()
  })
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
    const { asked, joined, items, cuts } = trail(id, pid)
    const sent = new Set(own.flatMap((e) => [...(e.files || []).map((x) => x?.name), ...(e.notRead || [])]).filter(Boolean).flatMap((n) => [n, d.safeName(n)]))
    // (A file of theirs, where its agent read it: by its name, in the folder made for a question they
    // asked or joined. Somebody else's may have the same name.)
    const folders = qsOf(id).filter((q) => asked.has(q.id) || joined.has(q.id)).flatMap((q) => [[dirs.FILES, q.id], ...q.runs.filter((r) => r.sid).map((r) => [dirs.SESSIONS, r.sid, 'files', `turn-${r.turn}`])])
      .map(([dir, ...l]) => path.join(path.basename(path.dirname(dir)), path.basename(dir), ...l) + path.sep)
    const theirFile = (p) => sent.has(String(p || '').split(/[\\/]/).at(-1)) && folders.some((x) => String(p).includes(x))
    const n = b.trace.forget((e) => {
      if (!before(e)) return []
      const out = []
      const each = (k, is, tail = '') => (Array.isArray(e[k]) ? e[k] : []).forEach((x, i) => { if (is(x)) out.push(`${k}.${i}${tail}`) })
      if (e.person?.id === pid) { out.push('text', 'before', 'after'); each('files', () => e.type === 'received', '.name'); each('notRead', () => e.type === 'received') }
      for (const k of ['messages', 'pins']) each(k, (x) => x?.person?.id === pid && !laterTs(x.ts, f.ts), '.text')
      if (e.item && items.has(e.item.id)) out.push('item.text', 'before')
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
      not.length ? `Not all of it: I couldn't delete ${listed(not)} just now. Say !forget me again in a while. The rest is deleted${count}${blanked}.` : r.waits || r.unsure || r.doubts || r.posts ? did : `Done: ${did}`,
      r.waits && 'I\'m still writing an answer for someone else that has read some of what you said. Its copies go once it\'s finished.',
      r.unsure && `Copies of older conversations may still be on ${who}'s computer: I can't tell which were ours.`,
      r.posts && `Posts I was scheduled to write before may have read what you said in their channel. I can't tell, so their copies are still on ${who}'s computer.`,
      r.doubts && `${things(r.doubts)} I remember from somebody else, or from ${who}, may repeat what you said: I've asked ${who} to look, and to delete ${r.doubts > 1 ? 'any that do' : 'it if it does'}.`,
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
    if (waits.some((q) => flights.has(q) || ['answering', 'starting', 'consulting'].includes(q.state)) || d.going().some((s) => sids.has(s.id) && d.sessionBusy(s))) return
    f.going = true
    const p = (line.get(id) || Promise.resolve()).then(async () => {
      const b = bots.get(id)
      if (b?.st.forgot.get(pid) !== f) return
      const went = await clean(id, pid, qsOf(id).filter((x) => waits.includes(x) || sidsOf(x).some((s) => sids.has(s))), sids, [], { why: '!forget me', by: f.by })
      const who = d.ownerName(d.botOf(id))
      const says = went.not.copies || went.not.unblanked ? `The answer I was still writing is finished, but I couldn't delete all its copies of what you said on ${who}'s computer just now. Say !forget me again in a while.`
        : `The answer I was still writing is finished, and its copies of what you said are deleted.${went.not.unsure ? ` Some may still be on ${who}'s computer: I can't tell which were ours.` : ''}`
      record(id, 'forgotten', { person: { id: pid, name: f.name || null }, says, rest: true, memory: 0, ...went.not, events: went.events, transcripts: went.transcripts, by: f.by, convs: [...new Set(waits.map((x) => x.conv))] })
      tell(id, f.cmd, says)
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
    const open = [...st.forgot].filter(([, f]) => f.open)
    const clearing = st.clearing && !d.botOf(id)
    if (!open.length && !clearing) return
    line.set(id, new Promise((r) => { setTimeout(r, 2000) }))
    if (clearing) all(id, { ...st.clearing, resumed: true }).catch(() => {}) // (said in its record, and on its page)
    for (const [pid] of open) again(id, pid, { resumed: true }).catch((e) => console.log(`Someone's words couldn't all be deleted (${e.code || e.message})`))
  }

  return { held, over, look, fly, sooner, gone, unsaid, heardThem, leaving, person, all, tick, resume, isOver: (e) => e?.over === true }
}
