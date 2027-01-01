// What a bot forgets (frontdesk.js): someone, when they say !forget me, and all of it, when a deleted
// bot's activity history is deleted.
//
// THE RULE for whether something it remembers stays in use after someone's !forget me. It stays, unasked,
// only when somebody else said it in so many words ("remember that…"), you wrote it, or it was noted in an
// answer that's clean of them: one whose agent was given nothing that's theirs, or may be, by any way there
// is (botwhose.js has them all). Said by them, and by nobody else like that, it's theirs, and deleted,
// whoever's question an answer has said it again to. Everything else waits for you (doubt in botmemory.js),
// given to no agent; your own words stay in use, for you to look at. What nobody can tell, as its question
// isn't in the record any more, is said.
//
// And for both:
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
//   - What's theirs is told by the record (botwhose.js), never by the words something shares with theirs.
//   - The rule goes for its own old answers too: one that isn't clean stays in the record, and is given to no
//     agent again (unsaid), as an earlier turn, in anyone's running context or as its own post, whatever
//     you keep: what you're shown is the note, never the answer, which may repeat them. One you haven't sent
//     yet says so, and waits until you've looked at it (toLook).
//   - One that has their name, or their id on the platform, waits for you too, whoever it's from. People
//     choose their names, so a name counts only when it is one (botnames.js), what came of such a note isn't
//     followed, and they're told what's looked for, not whether there was any.
//   - "Done" is said only when nothing waits by the rule and nothing can't be told. Once you delete one, or
//     change it, its other copies go too (agreed). Your corrections of what it answered them wait in
//     Recently Deleted for you, without what they had asked.
//   - The other bots that were told some of it are named, for them to say it to: whom it asked, or handed a
//     question to, in an answer that wasn't clean, and who told it (elsewhere).
//   - A record can be years long: it's gone through a little at a time, so nothing else waits for it, and
//     they can't ask again while it's going on.
//   - It's in the record as it begins (forget.started, history.deleting), so one cut off part way is
//     carried on when Bridge AI starts again (resume).
// Their agent's own log of a conversation (~/.claude, ~/.codex) is that agent's: it stays, and whoever
// asked is told so.
import fs from 'node:fs'
import path from 'node:path'
import * as botfiles from './botfiles.js'
import * as botmcp from './botmcp.js'
import * as pointers from './pointers.js'
import { filed, forgetDeleted, idsOf, wrote, yourReplies } from './botmemory.js'
import { makeWhose, noteStart, postsOf, squash, withoutNote } from './botwhose.js'
import { isThem, laterTs, timeOfTs } from './connector.js'
import { DATA } from './paths.js'
import { paneOfKey } from './scope.js'
import { easing } from './trace.js'
export { noteStart, postsOf, withoutNote }

const END_MS = 90000 // how long theirs may take to end (one starting waits for its agent to be there)
const LAND_MS = 15000 // and someone else's, just starting, to have read what it reads
const OVER = Object.assign(new Error('It was stopped'), { over: true })
const DAY = (at) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const things = (n) => `${n} ${n === 1 ? 'thing' : 'things'}`
const listed = (l, and = 'and') => (l.length > 1 ? `${l.slice(0, -1).join(', ')} ${and} ${l.at(-1)}` : l[0])
const within = (p, ms) => { let t; return Promise.race([Promise.resolve(p).then(() => true, () => true), new Promise((r) => { t = setTimeout(() => r(false), ms) })]).finally(() => clearTimeout(t)) }

// d: what it's done with, frontdesk.js's own (see there). kept: { sent(is), closed() }, what went into
// the terminals and the closed agents, to find a run whose terminal the record doesn't say.
export function makeForget(d) {
  const { bots, sessions, delegate, record, at, apply, fresh, dirs, space } = d
  const marks = new Map() // bot id -> [{ pid ('*': everyone), done }], from when it's asked
  const line = new Map() // bot id -> the last one asked for: one at a time
  const flights = new Map() // a question -> what's under way for it: [{ p, run }]
  const qsOf = (id) => [...(bots.get(id)?.st.questions.values() || [])]
  // A list gone through a little at a time.
  async function each(l, does, after = easing()) { for (const x of l) { await does(x); const p = after(); if (p) await p } }
  const turn = () => new Promise((r) => { setImmediate(r) }) // (between two pieces of work: whatever else there is goes on)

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
  // noted or learned from again. unsaid: a conversation as the platform has it, without it, and without the
  // bot's own posts that weren't clean of it (postWhose), or that its record doesn't have any more. (Another
  // bot's on a shared app, or a card there: shared, this one's record can't say either.)
  const gone = (st, pid, when) => { const f = pid != null ? st.forgot.get(String(pid)) : null; return !!f && String(when) <= f.at }
  const theirWords = (st, m) => [...st.forgot].find(([pid, f]) => isThem(m.person?.id, pid) && !laterTs(m.ts, f.ts))?.[0] || null // (who)
  // Whether a post went after they said so, there or on another platform (whose ids can't be compared).
  const since = (ts, f) => timeOfTs(ts) > (timeOfTs(f.ts) || Date.parse(f.at))
  // Whose of theirs one of the bot's own posts may repeat: an answer, by q.unsaid; a card, by the question or
  // the note it asks you about; what it told someone it remembers about them, by those notes. (null: its record
  // doesn't have it, or not what it's about; or a note of it says something else since, and what the post says
  // nobody has looked at.)
  function postWhose(id, channel, { ts, text }) {
    const { st, memory } = bots.get(id)
    const x = st.own.of(channel, ts, text)
    if (!x) return null
    const ofNote = (note) => {
      const y = memory.get(note)
      const l = [...st.forgot].filter(([pid, f]) => f.edits.has(note) || (y ? y.doubt?.includes(pid) : f.items.includes(note))).map(([pid]) => pid)
      return l.length ? l : y && !y.editedAt ? [] : null
    }
    const l = [...(x.q ? [st.questions.has(x.q) ? [...(st.questions.get(x.q).unsaid || [])] : null] : []), ...(x.notes || []).map(ofNote)]
    const all = l.flatMap((y) => y || [])
    return all.length || !l.includes(null) ? all : null
  }
  function unsaid(id, ctx, channel = null) {
    const st = bots.get(id)?.st
    if (!ctx || !st?.forgot.size) return ctx
    const newer = (ts) => [...st.forgot.values()].every((f) => since(ts, f))
    const clean = (m) => { const l = postWhose(id, channel, m); return l ? !l.length : newer(m.ts) }
    const stays = (m) => (m.you ? clean(m) : m.shared ? newer(m.ts) : !theirWords(st, m))
    return { ...ctx, messages: (ctx.messages || []).filter(stays), pins: (ctx.pins || []).filter(stays) }
  }
  // An answer starting just after someone's !forget me was over, its brief made before: whose, where it was
  // given something that's left out by now (turns, notes: by id; ctx: what it read there). It's left out too,
  // and its copies go once it's finished.
  function late(id, { turns = [], notes = [], ctx = null, channel = null } = {}) {
    const { st, memory } = bots.get(id)
    const out = new Set()
    const add = (pid) => { if (st.forgot.get(pid)?.open === false) out.add(pid) }
    const all = (l) => { for (const x of l || []) add(x) }
    for (const x of turns) all(st.questions.get(x)?.unsaid)
    for (const x of notes) { const y = memory.get(x); for (const [pid, f] of st.forgot) if (y ? y.state !== 'kept' && y.doubt?.includes(pid) : f.items.includes(x)) add(pid) }
    for (const m of [...(ctx?.messages || []), ...(ctx?.pins || [])]) {
      if (m.you) all(postWhose(id, channel, m))
      else if (m.shared && !m.masked) all([...st.forgot].filter(([, f]) => !since(m.ts, f)).map(([pid]) => pid))
      else if (!m.masked) add(theirWords(st, m))
    }
    return out.size ? { unsaid: [...out] } : {}
  }
  // What to look at in an answer you haven't sent yet, before it goes. (null: nothing, or you have.)
  function toLook(q) {
    if (!q.unsaid || q.looked || q.state !== 'draft' || !String(q.draft || '').trim()) return null
    const who = [...q.unsaid].map((x) => d.nameSafe(bots.get(q.bot)?.st.forgot.get(x)?.name, 80) || 'Someone')
    return `${listed(who)} ${who.length > 1 ? 'have' : 'has'} asked to be forgotten since, and this may repeat what they said.`
  }

  // ---------- What's theirs ----------
  // Whose what it has is (botwhose.js), told from its record: for each request under way, from when it
  // begins until it's over (open: its reader, once it's been through the record).
  const whose = makeWhose({ bots, gone, nameOf: (id) => d.keptOf(id)?.name })
  const open = new Map() // `${bot}/${person}` -> { its, ready }
  function opened(id, pid, f, when = null) {
    const one = `${id}/${pid}`
    const x = { its: null }
    x.shut = () => { x.over = true; x.its?.shut(); if (open.get(one) === x) open.delete(one) }
    x.ready = Promise.resolve(when).then(() => whose.read(id, pid, f)).then((its) => {
      if (x.over) { its.shut(); return its }
      x.its = its
      // (What may be about them is given to no answer from now.)
      try { bots.get(id).memory.doubt(pid, its.may) } catch { /* below, and said */ }
      return its
    })
    x.ready.catch(() => {})
    open.set(one, x)
    return x
  }
  // The questions what they said has reached: theirs, the rest of the conversations they were in, those
  // whose agent was given some of it, and every turn of the sessions that were; and those sessions (sids).
  function reach(id, pid, its) {
    const all = qsOf(id)
    const convs = new Set()
    for (const x of all) if (x.from?.id === pid || x.more.some((y) => y.person?.id === pid)) convs.add(x.conv)
    const sids = new Set(sessions.all().filter((s) => s.bot === id && (s.people || []).some((p) => isThem(p.id, pid))).map((s) => s.id))
    const is = (x) => convs.has(x.conv) || its.read.has(x.id)
    const had = all.filter((x) => x.session || x.runs.some((r) => r.sid))
    for (const x of had) if (is(x)) for (const s of sidsOf(x)) sids.add(s)
    const turns = new Set(had.filter((x) => sidsOf(x).some((s) => sids.has(s))))
    return { sids, theirs: all.filter((x) => is(x) || turns.has(x)) }
  }
  // Every session a question was a turn of: one it's gone on with in a new session had another before.
  const sidsOf = (q) => [...new Set([q.session, ...q.runs.map((r) => r.sid)])].filter(Boolean)
  // An answer that isn't clean of someone being forgotten, or that was going on as they were: nothing's
  // learned from it, and it isn't gone on from (answer(), propose() in frontdesk.js). unsure: while a record
  // is still being gone through nobody can tell: what to wait for, or null.
  const heardThem = (id, q) => [...(bots.get(id)?.st.forgot || [])].some(([pid, f]) => q.unsaid || f.waits.includes(q.id) || (f.open && (open.get(`${id}/${pid}`)?.its?.level(q.id) ?? 1) > 0))
  const unsure = (id) => { const l = [...(bots.get(id)?.st.forgot || [])].map(([pid, f]) => f.open && open.get(`${id}/${pid}`)).filter((x) => x && !x.its); return l.length ? Promise.allSettled(l.map((x) => x.ready)) : null }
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
    // (The files sent to one that's over, now or before, that couldn't be deleted as it ended: tried again.)
    const over = new Set([...ss.map((s) => s.id), ...qs.flatMap(sidsOf)])
    if (d.sweepFolders().some((sid) => over.has(sid))) left.add('files')
    await turn()
    const runs = qs.flatMap((q) => q.runs.map((r) => ({ q, r }))).filter(({ r }) => !but.has(r.helper))
    const ids = [...new Set([...runs.map(({ r }) => r.helper), ...ss.map((s) => s.helper)].filter(Boolean))]
    // (The record has each run's terminal too, as the helpers kept are only the latest. One begun as a copy
    // of a conversation of yours: never that one, whatever its agent was taken to be on.)
    // (One of Bridge AI's own terminals has its number for good, so all that went in is its agent's
    // (lasting), but only while those are what runs agents: herdr may have given it to another since.)
    const theirs = []
    const lasts = (term, how) => term === 'builtin' && how !== 'unseen'
    const how = new Map() // a run's helper, or its terminal -> what came of closing it
    await each(runs, async ({ q, r }) => {
      if (!r.pane || delegate.get(r.helper)) return
      how.set(r.pane, await d.close({ paneId: paneOfKey(r.pane), session: /^@(.*)\/[^/]*$/.exec(r.pane)?.[1] || '', term: r.term, sessionId: r.cli === r.from ? null : r.cli, label: delegate.tabOf(titled(id, q, r)[0]) }, { archived: false }).catch(() => 'unsure'))
      not(how.get(r.pane))
    })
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
    const old = await older(id, runs.filter(({ r }) => r.agent !== 'model' && !r.pane && !delegate.get(r.helper)))
    for (const x of [...delegate.scrub(ids), ...old.left, ...d.forgetRuns([...theirs, ...old.runs], old.closed)]) left.add(x)
    const { trace } = bots.get(id)
    // (An answer still waiting for you, or on its way, keeps the files it goes with.)
    const mine = new Map(qs.map((q) => [q.id, q]))
    const its = (n) => [...n.matchAll(/-q\d+(?=-|$)/g)].map((m) => mine.get(n.slice(0, m.index + m[0].length))).find(Boolean)
    await each(trace.named('runs', (n) => !!its(n)), (f) => { try { f() } catch { left.add('transcripts') } })
    const files = filesOf((n, dir) => { const q = its(n); return !!q && !q.runs.some((r) => but.has(r.helper)) && !(dir === dirs.OUT && (q.state === 'draft' || d.sending(q))) })
    await each(files, (f) => { if (!f()) left.add('files') })
    return { left: [...left], unsure: unsure || old.unsure }
  }
  // What's in the bots' own folders by some names, each as what deletes it (false when it can't).
  const filesOf = (named) => [dirs.FILES, dirs.OUT, dirs.BRIEFS, dirs.WRITES, botfiles.OUTBOX, botmcp.RUNS].flatMap((dir) => {
    let l = []
    try { l = fs.readdirSync(dir) } catch { /* none yet */ }
    return l.filter((n) => named(n, dir)).map((n) => () => { try { fs.rmSync(path.join(dir, n), { recursive: true, force: true }); return true } catch { return false } })
  })
  // A run's helper as it was named on the bots' list (answer() in frontdesk.js), by each name its bot has had.
  async function namesOf(id) {
    const l = [d.keptOf(id)?.name]
    await bots.get(id).trace.walk((e) => { if (e.type === 'settings.changed' && e.setting === 'name') l.push(e.old, e.new) }, { having: '"settings.changed"' })
    return [...new Set(l.filter((x) => typeof x === 'string' && x))]
  }
  const titled = (id, q, r, names = [d.keptOf(id)?.name || '']) => names.map((n) => ({ role: 'answer', title: `${n}: ${r.sid ? `session ${String(r.sid).slice(1)}` : `question ${q.id.replace(/^.*q/, '')}`}` }))
  // Runs from a version before, whose terminal the record doesn't say, their helpers off the list since:
  // found by their conversation among the closed agents, by their own words with who said them in what
  // went into the terminals at the time, and by their name among the tasks. One from then that reads
  // like a bot's and can't be told whose it was is left: unsure.
  async function older(id, runs) {
    const out = { runs: [], closed: [], left: [], unsure: false }
    if (!runs.length) return out
    const after = easing()
    const rest = async () => { const p = after(); if (p) await p }
    const names = await namesOf(id)
    let only = true
    for (const x of [...bots.keys()]) if (x !== id && only && bots.has(x)) only = !(await namesOf(x)).some((n) => names.includes(n))
    const asked = (q) => [{ person: q.from, text: q.text }, ...q.more].filter((x) => squash(x.text)).map((x) => squash(`question from ${d.nameSafe(x.person?.name) || 'someone'} ----- ${x.text}`).slice(0, 180).trim())
    const asks = /----- (question from |conversation -----)/
    const sent = []
    for (const x of d.kept.sent((t) => asks.test(t) || /^Your (brief|next message) is in /m.test(t))) { sent.push({ ...x, words: squash(x.text) }); await rest() }
    const closed = d.kept.closed().filter((x) => x.workspace === space && /^Answer: /.test(x.label || ''))
    const tasks = d.tasks.list().items.filter((x) => x.outcome || x.needs)
    const every = []
    if (sent.length) for (const x of [...bots.keys()]) for (const q of qsOf(x)) { every.push(...asked(q)); await rest() }
    // (Whether anyone asked it, as each is only looked at once.)
    const known = new Map()
    const anyones = async (t) => {
      if (!known.has(t)) { let is = false; for (let i = 0; i < every.length && !is; i += 200) { is = every.slice(i, i + 200).some((w) => t.words.includes(w)); await rest() } known.set(t, is) }
      return known.get(t)
    }
    for (const { q, r } of runs) {
      await rest()
      const from = Date.parse(r.at)
      const to = Date.parse(r.endedAt) || Date.now()
      const mine = asked(q)
      const paths = [`${path.sep}${q.id}-`, ...(r.sid ? [`${path.sep}${r.sid}${path.sep}`] : [])]
      for (const t of sent) {
        if (t.at < from - 60000 || t.at > to + 1000) continue
        if (mine.some((w) => t.words.includes(w)) || paths.some((p) => t.text.includes(p))) out.runs.push({ pane: t.pane, sessionId: null, from, to })
        else if (!out.unsure && asks.test(t.text) && !await anyones(t)) out.unsure = true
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
    record(id, 'forget.started', at(cmd, { person: { id: pid, name: who.name || null }, by, items: [...new Set([...(was?.items || []), ...idsOf(id, b.memory, pid)])], ...(was?.agreed.length ? { agreed: was.agreed } : {}), ...(was?.edits.size ? { edits: [...was.edits] } : {}) }))
    for (const q of qsOf(id)) if (q.attachMore) q.attachMore = q.attachMore.filter((x) => x.by !== pid)
    return again(id, pid)
  }
  // (Its record is gone through from now, whatever is waited for before it.)
  const again = (id, pid, { resumed = false } = {}) => {
    const reading = opened(id, pid, bots.get(id).st.forgot.get(pid), resumed ? line.get(id) : null)
    return hold(id, pid, () => theirsGo(id, pid, reading, resumed).finally(reading.shut))
  }
  async function theirsGo(id, pid, reading, resumed) {
    const its = await reading.ready
    await turn()
    const b = bots.get(id)
    const f = b?.st.forgot.get(pid)
    if (!f) return // (its whole history deleted meanwhile)
    const by = f.by
    const why = '!forget me'
    const own = () => qsOf(id).filter((q) => q.from?.id === pid)
    const others = () => qsOf(id).filter((q) => q.from?.id !== pid)
    // (A conversation of theirs isn't gone on with by anyone, from now, nor a session that isn't clean.)
    const { sids: had } = reach(id, pid, its)
    for (const s of d.going()) if (had.has(s.id) || (s.bot === id && its.level(s.id))) sessions.patch(s.id, { forget: true })
    for (const q of own()) if ((answering(q) || toStart(q)) && q.more.some((x) => x.person?.id && x.person.id !== pid)) d.queue(id, q, 'stopped', 'I\'ve stopped the answer I was writing here: a conversation it had read is being deleted. Ask me again and I\'ll start afresh.')
    const stuck = await endAll(id, own, { why, by })
    await landed(others(), LAND_MS, { runs: false })

    // What it remembered of them, and learned from what they said.
    let left = 0
    const goes = (does, none) => { try { return does() } catch { left++; return none } }
    // (Your corrections of what it answered them first, to Recently Deleted for you, without what they'd
    // asked. One there's no room for there stays where it is, as it'd be there.)
    const stay = []
    let yours = 0
    for (const { item, n } of yourReplies(b.memory.from(pid), pid)) { try { if (!filed(id, item)) await d.keepMemory(id, item, n); yours++ } catch (e) { stay.push(item.id); console.log(`A bot's answer you had corrected couldn't be kept in Recently Deleted: it stays in its memory (${e.code || e.message})`) } }
    const { gone: took, shared } = goes(() => b.memory.forgetPerson(pid, { stay, goes: its.goes }), { gone: [], shared: 0 })
    await turn()
    try { b.memory.doubt(pid, its.may) } catch { /* below, and said */ }
    const bin = await forgetDeleted(id, pid, { agreed: f.agreed, goes: its.goes, may: its.may, sure: its.sure }) // (and of what you had deleted: trash.js)
    const ctx = goes(() => b.people.forget(pid), { kept: 0, proposed: 0 })
    // (A Chief's note went with someone else's words into their running context, before it was left out.)
    goes(() => b.people.trim((x, who) => {
      const q = its.read.has(x.q) ? b.st.questions.get(x.q) : null
      if (!q?.handedAs || !String(x.asked).includes(noteStart(q.handedAs))) return x.asked
      return [withoutNote(q.text, q.handedAs), ...q.more.filter((y) => y.person?.id === who).map((y) => y.text)].filter(Boolean).join(' ')
    }), 0)
    // (One that only may be theirs, and you've deleted: it was, and goes from its record.)
    f.points = pointers.missing(its.maybePoints)
    for (const x of f.points) its.points.add(x)
    const points = await pointers.forgetBot({ bot: id, person: pid, also: its.points, may: its.maybePoints }).catch(() => ({ gone: 0, left: 1, yours: 0, wait: 0, bin: 0 }))
    const memory = Math.max(0, took.length - yours) + bin.gone
    left += bin.left + points.left

    await turn()
    const { sids, theirs } = reach(id, pid, its)
    const reached = new Set(theirs)
    const busy = others().filter((x) => (reached.has(x) && underWay(x)) || (x.state !== 'answering' && flights.has(x)))
    const going = new Set(busy)
    const went = await clean(id, pid, its, theirs.filter((x) => !going.has(x)), sids, busy, { why, by })
    const agent = theirs.some((x) => x.runs.some((r) => r.agent && r.agent !== 'model'))
    const waits = busy.map((x) => x.id)
    await turn()
    const also = elsewhere(id, pid, its)
    await turn()
    const convs = convsOf(id, theirs, its.heard())
    await turn()
    // (What was noted since, before anything else is.)
    const doubts = goes(() => b.memory.doubt(pid, its.may), [])
    const sure = doubts.filter(its.sure)
    const [older, since] = ['older', 'untold'].map((k) => b.memory.list().filter((x) => its.untold(x) === k && !x.looked?.includes(pid)).length)
    const not = { ...(left ? { left } : {}), ...went.not, ...(stuck.length ? { copies: (went.not.copies || 0) + stuck.length } : {}) }
    const wait = { noted: sure.filter((x) => !wrote(x)).length + points.wait, own: sure.filter(wrote).length, bin: bin.wait + points.bin, older, since, broken: unread(b) }
    const posts = its.posts()
    const drafts = qsOf(id).filter((x) => x.state === 'draft' && String(x.draft || '').trim() && !d.sending(x) && (its.level(x.id) || x.unsaid?.has(pid))).length
    const r = { ...not, ...wait, memory: resumed ? null : memory, waits: waits.length > 0, logs: agent, yours: points.yours, also, shared, posts, drafts, named: its.named() }
    const says = said(id, r)
    record(id, 'forgotten', { person: { id: pid, name: f.name }, says, memory, ...(yours ? { yours } : {}), ...(doubts.length + points.wait ? { doubts: doubts.length + points.wait } : {}), ...(wait.bin > yours ? { bin: wait.bin - yours } : {}), ...(shared ? { shared } : {}), ...(older ? { older } : {}), ...(since ? { since } : {}), ...(wait.broken.length ? { broken: wait.broken } : {}), ...(posts ? { posts: true } : {}), ...not, context: ctx.kept + ctx.proposed, pointers: points.gone, events: went.events, transcripts: went.transcripts, by, convs, heard: heardIn(b, pid, its), ...(waits.length ? { waits } : {}), ...(due.has(`${id}/${pid}`) ? { more: true } : {}), ...(r.also.length ? { also: r.also.map((x) => ({ id: x.id, name: x.name })) } : {}) })
    await turn()
    tell(id, f.cmd, says)
    d.next(id)
    d.changed()
  }
  // The answers that weren't clean of them, but for those already said to be.
  const heardIn = (b, pid, its) => its.heard().filter((x) => !b.st.questions.get(x)?.unsaid?.has(pid))
  const convsOf = (id, qs, heard = []) => [...new Set([...qs, ...heard.map((x) => bots.get(id).st.questions.get(x)).filter(Boolean)].map((x) => x.conv))]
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
      const its = await whose.read(id, pid, f)
      try {
        try { b.memory.doubt(pid, its.may) } catch { /* the next time */ }
        const sids = new Set(qsOf(id).filter((q) => its.given.has(q.id)).flatMap(sidsOf))
        const qs = qsOf(id).filter((q) => its.given.has(q.id) || sidsOf(q).some((s) => sids.has(s)))
        const busy = qs.filter(underWay)
        const went = await clean(id, pid, its, qs.filter((q) => !busy.includes(q)), sids, busy, { why: '!forget me', by: f.by })
        try { b.memory.doubt(pid, its.may) } catch { /* the next time */ }
        const heard = heardIn(b, pid, its)
        record(id, 'forgotten', { person: { id: pid, name: f.name || null }, agreed: true, memory: 0, ...went.not, events: went.events, transcripts: went.transcripts, by: f.by, convs: convsOf(id, qs, heard), heard, waits: [...new Set([...f.waits, ...busy.map((q) => q.id)])], ...(due.has(one) ? { more: true } : {}) })
      } finally { its.shut() }
      d.changed()
    }).catch((e) => console.log(`What was agreed to be someone's couldn't all be deleted (${e.code || e.message})`))
    line.set(id, p)
  }
  const underWay = (q) => flights.has(q) || ['answering', 'starting', 'consulting'].includes(q.state)
  // The copies of some questions' runs, then their words in the record: { not: what couldn't go, events, transcripts }.
  async function clean(id, pid, its, qs, sids, busy, { why, by }) {
    const b = bots.get(id)
    const going = d.going().filter((s) => s.bot === id && sids.has(s.id))
    const kept = going.filter((s) => busy.some((q) => sidsOf(q).includes(s.id)) || d.sessionBusy(s))
    for (const s of kept) sessions.patch(s.id, { forget: true })
    const had = qs.flatMap((q) => q.runs).filter((r) => r.transcript?.file).length
    const c = await copies(id, qs, going.filter((s) => !kept.includes(s)), { why, by, but: new Set([...kept.map((s) => s.helper), ...busy.map((q) => q.helper)].filter(Boolean)) })
    let events = 0
    let unblanked = false
    try { events = await blank(id, pid, its) } catch (e) { unblanked = true; console.log(`Someone's words in a bot's record couldn't all be blanked (${e.code || e.message})`) }
    for (const q of qs) if (q.from?.id === pid) { delete q.attach; delete q.attachMore; delete q.pendingHeld }
    return { not: { ...(unblanked ? { unblanked } : {}), ...(c.left.length ? { copies: c.left.length } : {}), ...(c.unsure ? { unsure: true } : {}) }, events, transcripts: had }
  }
  // Their words in the record: what they wrote, the names of the files they sent, and what the bot made of
  // it for something else (what it asked another bot for them, its note to one it handed it to, what it
  // noted they call something, what it learned). How many of its events had any.
  async function blank(id, pid, its) {
    const b = bots.get(id)
    // (Up to when they said so: what they've said since stays.)
    const f = b.st.forgot.get(pid)
    const before = (e) => e.at <= f.at || (e.type !== 'received' && !!e.q && String(b.st.questions.get(e.q)?.heardAt) <= f.at)
    const { asked, joined, cuts } = its
    const sent = new Set([...its.files].flatMap((n) => [n, d.safeName(n)]))
    // (A file of theirs, where its agent read it: by its name, in the folder made for a question they
    // asked or joined. Somebody else's may have the same name.)
    const folders = [...asked, ...joined].map((x) => b.st.questions.get(x)).filter(Boolean).flatMap((q) => [[dirs.FILES, q.id], ...q.runs.filter((r) => r.sid).map((r) => [dirs.SESSIONS, r.sid, 'files', `turn-${r.turn}`])])
      .map(([dir, ...l]) => path.join(path.basename(path.dirname(dir)), path.basename(dir), ...l) + path.sep)
    const theirFile = (p) => sent.has(String(p || '').split(/[\\/]/).at(-1)) && folders.some((x) => String(p).includes(x))
    // (What the desk knows of them too: the same, read back from the record as it's gone through, for the
    // questions that have any, and those there now.)
    const st = fresh()
    const had = new Set([...asked, ...joined, ...its.read, ...its.heard()])
    return b.trace.forget((e) => {
      const out = []
      if (e.item && (its.theirs(e.item.id, e.at) || asked.has(e.q))) out.push('item.text', 'before')
      if (!before(e)) return out
      const each = (k, is, tail = '') => (Array.isArray(e[k]) ? e[k] : []).forEach((x, i) => { if (is(x)) out.push(`${k}.${i}${tail}`) })
      if (e.person?.id === pid) { out.push('text', 'before', 'after'); each('files', () => e.type === 'received', '.name'); each('notRead', () => e.type === 'received') }
      for (const k of ['messages', 'pins']) each(k, (x) => isThem(x?.person?.id, pid) && !laterTs(x.ts, f.ts), '.text')
      out.push(...(cuts.get(e.prev) || []), ...its.quotes(e)) // (and what it repeated of them, in what it read: a card that asked you about it)
      if (e.type === 'pointer.learned' && its.points.has(e.pointer)) out.push('words') // (one you've deleted since, too)
      if (asked.has(e.q) && e.type === 'sent' && e.kind === 'command' && e.q !== f.cmd) out.push('text') // (what it said it remembers of them)
      if (asked.has(e.q) || joined.has(e.q)) {
        each('attached', (x) => sent.has(x?.name), '.name')
        each('problems', (x) => [...sent].some((y) => String(x).startsWith(`${y}: `)))
      }
      if (e.type === 'run.read') each('files', (x) => theirFile(x?.what), '.what')
      if (e.type === 'draft') each('sources', theirFile)
      return out
    }, {
      kept: (e) => { if (e.conv ? had.has(e.q) : e.type !== 'forgotten') apply(st, e) },
      done: () => {
        for (const [qid, x] of st.questions) { const q = b.st.questions.get(qid); if (q) { Object.assign(q, { text: x.text, files: x.files, more: x.more, consulting: q.consulting && x.consulting ? { ...q.consulting, question: x.consulting.question } : q.consulting, sources: x.sources }); q.runs.forEach((r, i) => { if (x.runs[i]) r.reads = x.runs[i].reads }) } }
        for (const e of b.st.changes) { const x = st.changes.find((y) => y.prev === e.prev && y.at === e.at); if (x) Object.assign(e, x) }
      },
    })
  }
  // The other bots with a record of their own of what this person said here: in a question they asked or
  // joined or that a Chief put together from it, one it asked or handed it to, or that handed it here; and
  // those that may have some of it (may), from an answer that wasn't clean, or that told it here. Theirs to
  // say it to (its record isn't this bot's to change), where that bot answers them (not: no).
  function elsewhere(id, pid, its) {
    const from = (q) => q.consult?.by || q.handedBy || null
    const spoke = (q) => (q.chiefPeople || []).some((p) => isThem(p?.id, pid))
    const has = (q) => (q.from?.id === pid && !!q.text) || q.more.some((x) => x.person?.id === pid && x.text) || (spoke(q) && (q.consult ? !!q.text : withoutNote(q.text, q.handedAs) !== q.text))
    const here = new Set(qsOf(id).filter((q) => q.from?.id === pid || q.more.some((x) => x.person?.id === pid) || spoke(q)).map(from))
    const sure = (x) => qsOf(x).some((q) => from(q) === id && has(q)) || (here.has(x) && qsOf(x).some(has))
    // (One they've said it to since is clear of it.)
    const may = (x) => its.with.has(x) && !(bots.get(x).st.forgot.get(pid)?.at > its.with.get(x))
    return [...bots.keys()].filter((x) => x !== id && (sure(x) || may(x)))
      .map((x) => ({ id: x, name: d.keptOf(x)?.name || x, deleted: !d.botOf(x), no: !!d.botOf(x) && d.refuses(x, pid), ...(sure(x) ? {} : { may: true }) }))
  }
  function said(id, r) {
    const who = d.ownerName(d.botOf(id))
    const blanked = r.unblanked ? '' : ', and your words in my record are blanked'
    const count = r.memory == null ? '' : ` (${things(r.memory)})`
    const not = [r.left && `${things(r.left)} I remembered about you`, r.unblanked && 'your words in my record', r.copies && `the copies of our conversations on ${who}'s computer`].filter(Boolean)
    const did = `I've deleted what I remembered about you${count}${blanked}.`
    const also = (is) => [false, true].map((may) => r.also.filter((x) => is(x) && !!x.may === may).map((x) => x.name))
    const [[here, hereMay], [closed, closedMay], [past, pastMay]] = [(x) => !x.deleted && !x.no, (x) => x.no, (x) => x.deleted].map(also)
    const looks = [...r.named.now.map((x) => `“${d.nameSafe(x, 120)}”`), ...(r.named.more ? [`${r.named.now.length ? 'another' : 'a'} name you've had here`] : [])]
    return [
      not.length ? `Not all of it: I couldn't delete ${listed(not)} just now. Say !forget me again in a while. The rest is deleted${count}${blanked}.` : r.waits || r.unsure || r.noted || r.own || r.bin || r.older || r.since || r.broken.length || r.posts || r.drafts || !looks.length ? did : `Done: ${did}`,
      r.waits && 'I\'m still writing an answer for someone else that has read some of what you said. Its copies go once it\'s finished.',
      r.unsure && `Copies of older conversations may still be on ${who}'s computer: I can't tell which were ours.`,
      r.posts && `Posts I was scheduled to write before may have read what you said in their channel. I can't tell, so their copies are still on ${who}'s computer.`,
      r.drafts && `${r.drafts} ${r.drafts > 1 ? 'answers I haven\'t sent yet' : 'answer I haven\'t sent yet'} may repeat what you said: ${who} is told so, and has to look at ${r.drafts > 1 ? 'each' : 'it'} before it goes.`,
      r.noted && `${things(r.noted)} I noted may be about you, or repeat what you said: I've stopped using ${r.noted > 1 ? 'them' : 'it'}, and asked ${who} to look and to delete ${r.noted > 1 ? 'any that are' : 'it if it is'}.`,
      r.own && `${things(r.own)} ${who} wrote for me may be about you, or repeat what you said: I've asked them to look.`,
      r.bin && `${things(r.bin)} that may be about you, or repeat what you said, ${r.bin > 1 ? 'are' : 'is'} in ${who}'s Recently Deleted: I don't use ${r.bin > 1 ? 'them, and they go' : 'it, and it goes'} from there within 30 days.`,
      (r.older || r.since) && `${[r.older && `${things(r.older)} I remember ${r.older > 1 ? 'go' : 'goes'} back to before my record begins`, r.since && `${r.older ? `${r.since} I noted since` : `${things(r.since)} I noted`} had something to go by that isn't in my record`].filter(Boolean).join(', and ')}, so I can't tell whether ${r.older + r.since > 1 ? 'they' : 'it'} came from what you said: ask ${who} to look.`,
      r.broken.length > 0 && `${r.broken.length > 1 ? `${r.broken.length} files` : 'A file'} of what I remembered can't be read, so I can't tell whether you're in ${r.broken.length > 1 ? 'them' : 'it'}: ask ${who} to delete ${r.broken.length > 1 ? 'them' : 'it'}.`,
      r.shared && `${things(r.shared)} I also know from somebody else ${r.shared > 1 ? 'stay' : 'stays'}, as theirs.`,
      here.length && `${listed(here)} ${here.length > 1 ? 'have what you said too, in their own records' : 'has what you said too, in its own record'}. I can't pass this on for you: say !forget me to ${here.length > 1 ? 'each of them' : 'it'} yourself.`,
      closed.length && `${listed(closed)} ${closed.length > 1 ? 'have what you said too, in their own records, and don\'t' : 'has what you said too, in its own record, and doesn\'t'} answer you: ask ${who} about it.`,
      past.length && `${listed(past)}, deleted since, had what you said too: ask ${who} to delete ${past.length > 1 ? 'their' : 'its'} activity history.`,
      hereMay.length && `${listed(hereMay)} may have some of what you said too, in ${hereMay.length > 1 ? 'their own records. Say !forget me to each of them' : 'its own record. Say !forget me to it'} yourself.`,
      closedMay.length && `${listed(closedMay)} may have some of what you said too, and ${closedMay.length > 1 ? 'don\'t' : 'doesn\'t'} answer you: ask ${who} about it.`,
      pastMay.length && `${listed(pastMay)}, deleted since, may have had some of what you said too: ask ${who} to delete ${pastMay.length > 1 ? 'their' : 'its'} activity history.`,
      r.yours && `${who} has kept ${r.yours === 1 ? 'a name you gave something' : `${r.yours} names you gave things`} in their own Pointers: ask ${who} to delete ${r.yours === 1 ? 'it' : 'them'}.`,
      // (The same whether there's any or not: a name can be any word they'd like to try.)
      looks.length ? `If anything else I remember has ${listed(looks, 'or')} in it, I've asked ${who} to look at it. I don't look for your name written any other way.` : `I can't look for your name in the rest of what I remember, as what you're called here could be any word: ask ${who} to look.`,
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
      const its = await whose.read(id, pid, f)
      const went = await clean(id, pid, its, qsOf(id).filter((x) => waits.includes(x) || sidsOf(x).some((s) => sids.has(s))), sids, [], { why: '!forget me', by: f.by }).finally(its.shut)
      try { b.memory.doubt(pid, its.may) } catch { /* the next time */ }
      const heard = heardIn(b, pid, its)
      const who = d.ownerName(d.botOf(id))
      const says = f.quiet ? null : went.not.copies || went.not.unblanked ? `The answer I was still writing is finished, but I couldn't delete all its copies of what you said on ${who}'s computer just now. Say !forget me again in a while.`
        : `The answer I was still writing is finished, and its copies of what you said are deleted.${went.not.unsure ? ` Some may still be on ${who}'s computer: I can't tell which were ours.` : ''}`
      record(id, 'forgotten', { person: { id: pid, name: f.name || null }, ...(says ? { says } : { agreed: true }), rest: true, memory: 0, ...went.not, events: went.events, transcripts: went.transcripts, by: f.by, convs: convsOf(id, waits, heard), heard })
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
  // evs: its record, read as it's added.
  function resume(id, evs) {
    const { st } = bots.get(id)
    // (Stopped as it was done, before they were told: told now.)
    for (const f of st.forgot.values()) if (!f.open && f.says && !d.told(f.cmd, evs.filter((e) => e.q === f.cmd && e.at >= f.done))) tell(id, f.cmd, f.says)
    for (const [pid, f] of st.forgot) if (!f.open && f.owes) finish(id, pid)
    const going = [...st.forgot].filter(([, f]) => f.open)
    const clearing = st.clearing && !d.botOf(id)
    if (!going.length && !clearing) return
    line.set(id, new Promise((r) => { setTimeout(r, 2000) }))
    if (clearing) all(id, { ...st.clearing, resumed: true }).catch(() => {}) // (said in its record, and on its page)
    for (const [pid] of going) again(id, pid, { resumed: true }).catch((e) => console.log(`Someone's words couldn't all be deleted (${e.code || e.message})`))
  }

  return { held, over, look, fly, sooner, gone, unsaid, late, toLook, heardThem, unsure, hear: whose.hear, leaving, person, agreed, all, tick, resume, isOver: (e) => e?.over === true }
}
