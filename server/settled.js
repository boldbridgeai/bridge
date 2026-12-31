// Quiet agents, out of the way until they matter: the sidebar, the Agents board, the phone and your
// other computers list them folded under Earlier. Nothing is ever stopped, closed or deleted by it:
// a settled agent is the same agent, still open, and opens and answers as before.
//
// Settled when you say so (Settle). By itself only once there are many: with more than MANY agents
// open here, the quietest go first, until LEAVE are in sight. With fewer a list is quicker to look
// down than to open, so none goes by itself, and those that had are back once LEAVE or fewer are open.
// One may go once its last work is seen and nothing has happened on it for some days (settleAfter in
// config.json: 1, 3 or 7 days, 0 for never; 7 to begin with), neither from it nor from you; or once
// the pull request of its branch is merged and it has been idle a while (pr.js: asked of gh now and
// then, only for quiet agents with a branch, and nothing waits for the answer). Snoozed: until a time
// you pick.
//
// Never while it needs or does something (holdsOf): working, asking, a message held for it, a subagent
// or a shell of its own running, a routine's run or a Chief of Staff's task still on it, being
// reopened. Chief of Staff and the bots' agents never do. By itself it also never does, however long
// ago it was, while it waits on you: it ended by asking you something, or with an error, something
// typed for it was never sent, its sign-in ended or it hit a limit; nor while it's open in front of
// someone or its tab is pinned.
//
// It comes back by itself with anything new: a message to or from it, a question, work, something held
// for it, an error; or when its snooze is over. Only opening it to read doesn't bring it back. Once
// back, the days are counted again from then, and the same merged pull request doesn't settle it twice.
//
// Kept in the data folder (settled.json) by its conversation's id, as its pane's changes when it's
// resumed; by its pane until it has one:
//   settled  key -> { at, by: 'you' | 'quiet' | 'merged', until? (snoozed), from? (quiet since), pr?,
//            errors, pane, kind, cwd }
//   notes    key -> { at, back? (when it last came back), pr? (the merged one it settled for),
//            began?, last? (an agent with no log to read: when it began here and last did something) }
//   pinned   window -> { at, panes }: the tabs pinned in each window
import fs from 'node:fs'
import { dataFile, ensureDir, DATA, writeFileAtomic } from './paths.js'
import { paneKey } from './scope.js'

export const FILE = dataFile('settled.json')
export const DAYS = [1, 3, 7, 0]
export const daysOf = (cfg) => (DAYS.includes(cfg?.settleAfter) ? cfg.settleAfter : 7)
const count = (v, dflt) => (/^\d+$/.test(v || '') ? Number(v) : dflt)
export const MANY = count(process.env.BRIDGE_SETTLE_MANY, 20)
export const LEAVE = Math.min(MANY, count(process.env.BRIDGE_SETTLE_LEAVE, 15))
const DAY = 864e5
const KEEP = 120 * DAY // what's kept of a conversation that isn't open any more
const LOOK_MS = 5000 // an agent's log is asked for its time at most this often while it's as it was
const MERGED_QUIET = Number(process.env.BRIDGE_SETTLE_MERGED_MS) || 15 * 60_000
const PR_EVERY = Number(process.env.BRIDGE_SETTLE_PR_MS) || 30 * 60_000
const PR_ROUND = 6 // pull requests asked for in one look
const FAR = 366 * DAY
const ms = (v) => { const t = typeof v === 'number' ? v : Date.parse(v || ''); return Number.isFinite(t) && t > 0 ? t : 0 }
const iso = (t) => new Date(t).toISOString()
const fail = (message, code, status = 409) => Object.assign(new Error(message), { code, status })

const WHY = {
  chief: 'Chief of Staff always stays in sight.',
  bot: 'A bot\'s agent is kept on its bot\'s page.',
  working: 'It\'s working. It can go to Earlier once it\'s done.',
  asking: 'It\'s waiting on you. Answer it first.',
  queued: 'A message is waiting to go to it. It can go to Earlier once it has answered.',
  background: 'Something it started is still running in the background. It can go to Earlier once that\'s done.',
  routine: 'A routine\'s run is still on it. It can go to Earlier once that\'s done.',
  task: 'It\'s still on a task for Chief of Staff. It can go to Earlier once that\'s done.',
  away: 'Bridge AI is still reopening it. Try again in a moment.',
}

// ctx: what index.js knows of an agent (a, as the fleet has it):
//   days(): the setting. said(a): when its conversation last had something in it (its log's own time).
//   you(a): when you were last on it. sent(a): when something was last sent to it here. started(a):
//   when its terminal began. queued(a), routine(a), task(a), front(a), needs(a), quiet(a: its session is
//   being tidied, which isn't news), waits(a: it ended by asking you something, or with an error, or
//   what's typed for it wasn't sent): whether. pr(a): { number, state, mergedAt } or null. began(a): when
//   its conversation began, from its log.
export function make(ctx, { file = FILE, now = Date.now, many = MANY, leave = LEAVE } = {}) {
  let kept = { settled: {}, notes: {}, pinned: {} }
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'))
    for (const k of Object.keys(kept)) if (d?.[k] && typeof d[k] === 'object' && !Array.isArray(d[k])) kept[k] = d[k]
  } catch { /* none yet */ }
  let dirty = false
  function save() {
    if (!dirty) return
    dirty = false
    const old = now() - KEEP
    for (const m of [kept.notes, kept.pinned]) for (const [k, v] of Object.entries(m)) if (!(v?.at > old)) delete m[k]
    for (const [k, v] of Object.entries(kept.settled)) if (!(Math.max(v?.at || 0, v?.until || 0) > old) && !kept.notes[k]) delete kept.settled[k]
    try { ensureDir(DATA); writeFileAtomic(file, `${JSON.stringify(kept, null, 2)}\n`, { mode: 0o600 }) } catch (e) { dirty = true; console.log(`Earlier couldn't be kept: ${e.code || 'no code'}`) }
  }
  const paneOnly = (a) => `pane:${paneKey(a.paneId)}`
  const keyOf = (a) => (!a.cloud && a.sessionId ? String(a.sessionId) : paneOnly(a))
  // What's kept of it: moved to its conversation's id once it has one, and not another agent's that had
  // the same pane before.
  function entry(a) {
    const k = keyOf(a), p = paneOnly(a)
    if (k !== p) {
      for (const m of [kept.settled, kept.notes]) {
        const e = m[p]
        if (!e) continue
        if (!m[k] && e.kind === a.kind && e.cwd === (a.cwd || null)) m[k] = e
        delete m[p]
        dirty = true
      }
    } else {
      for (const m of [kept.settled, kept.notes]) if (m[k] && (m[k].kind !== a.kind || m[k].cwd !== (a.cwd || null))) { delete m[k]; dirty = true }
    }
    return kept.settled[k] || null
  }
  // (at: kept fresh by the day while it's open, so what's kept of it outlives nothing but itself.)
  function note(a, patch) {
    const k = keyOf(a)
    const n = kept.notes[k]
    if (!patch && n && now() - n.at < DAY) return n
    kept.notes[k] = { ...n, kind: a.kind, cwd: a.cwd || null, ...patch, at: now() }
    dirty = true
    return kept.notes[k]
  }

  // When something last happened on it: its conversation's own time, from its log. One with no log
  // Bridge AI can read, or nothing said yet: when it was last seen at work here, else when it began.
  // Never when its state last changed, which a restart changes too. Its log is asked at most every few
  // seconds (transcripts.js reads it only once it has changed).
  const said = new Map() // pane -> { key, at, t }
  function activityOf(a, { fresh = false } = {}) {
    const key = `${a.sessionId || ''}|${a.status}|${a.seq}`
    let hit = said.get(a.paneId)
    if (fresh || !hit || hit.key !== key || now() - hit.at > LOOK_MS) {
      let t = 0
      try { t = Math.min(ms(ctx.said(a)), now()) } catch { /* its log can't be read now */ }
      // (Not readable for a moment: as it was for the same conversation.)
      if (!t && hit?.t && hit.key.split('|')[0] === (a.sessionId || '')) t = hit.t
      said.set(a.paneId, (hit = { key, at: now(), t }))
    }
    if (hit.t) return hit.t
    let n = note(a)
    if (!n.began) n = note(a, { began: Math.min(ms(ctx.started(a)) || now(), now()) })
    if ((a.status === 'working' || a.status === 'blocked') && now() - (n.last || 0) > 60_000) n = note(a, { last: now() })
    return Math.max(n.last || 0, n.began)
  }

  const errorsOf = (a) => [a.gone && 'gone', a.cantReopen && 'reopen', a.signIn && `signin:${a.signIn.account}`, a.cloud?.failed && 'failed'].filter(Boolean)
  const away = (a) => !!(a.reopening || a.restarting)
  // Why it can't be out of the way now, or null.
  function holdsOf(a) {
    if (a.chief) return 'chief'
    if (a.helper?.list) return 'bot'
    if (away(a)) return 'away'
    if (a.status === 'working') return 'working'
    if (a.status === 'blocked' || a.asking) return 'asking'
    if (ctx.queued(a)) return 'queued'
    if (a.subagents?.running > 0 || a.still) return 'background'
    if (ctx.routine(a)) return 'routine'
    if (ctx.task(a)) return 'task'
    return null
  }
  const pinnedTab = (a) => Object.values(kept.pinned).some((w) => w.panes?.includes(a.paneId))
  function put(a, e) {
    kept.settled[keyOf(a)] = { at: now(), ...e, errors: errorsOf(a), pane: a.paneId, kind: a.kind, cwd: a.cwd || null }
    dirty = true
  }
  function back(a, { counted = true } = {}) {
    delete kept.settled[keyOf(a)]
    dirty = true
    if (counted) note(a, { back: now() })
  }

  // Whether something brought it back. (Its snooze over: from then on it's in sight like any other.)
  function woken(a, e, activity) {
    const h = holdsOf(a)
    if (h) return h
    if (a.status === 'done') return 'done'
    if (activity > e.at || ms(ctx.sent(a)) > e.at) return 'new'
    if (errorsOf(a).some((x) => !e.errors?.includes(x))) return 'error'
    if (e.until && now() >= e.until) return 'time'
    return null
  }
  const quietSince = (a, activity) => Math.max(activity, ms(ctx.you(a)), kept.notes[keyOf(a)]?.back || 0)
  // By itself: only with its last work seen, nobody at it, and nothing of it needing you.
  const needsYou = (a) => errorsOf(a).some((x) => x !== 'gone') || !!ctx.needs(a) || !!ctx.waits(a)
  const mayRest = (a) => a.status === 'idle' && !holdsOf(a) && !ctx.front(a) && !pinnedTab(a) && !needsYou(a)
  // Those that count towards many: yours, open here. Not Chief of Staff, the bots' or a plain terminal.
  const counts = (a) => !!a?.paneId && a.kind !== 'shell' && !a.chief && !a.helper?.list
  const byItself = (e) => !!e && e.by !== 'you'

  const say = (a, e) => {
    if (e.until) a.snoozed = { at: iso(e.at), until: iso(e.until) }
    else a.settled = { at: iso(e.at), by: e.by, ...(e.pr ? { pr: e.pr } : {}) }
  }
  const inSight = (mine) => mine.filter((a) => !entry(a)).length

  // Each agent of the fleet: when something last happened on it (activity), and whether it's settled
  // ({ at, by, pr }) or snoozed ({ at, until }); deciding as it goes. Cheap: it's asked for often.
  function decorate(agents) {
    const days = ctx.days()
    const live = new Set()
    const mine = (agents || []).filter(counts)
    const few = mine.length <= leave
    const rest = [] // those that may go by themselves: { a, from }
    for (const a of agents || []) {
      if (!a?.paneId || a.kind === 'shell') continue
      live.add(a.paneId)
      const activity = activityOf(a)
      a.activity = iso(activity)
      let e = entry(a)
      const known = !away(a) && (a.status !== 'unknown' || a.cantReopen)
      if (e && known) {
        // (Its session tidied meanwhile, by Bridge AI: nothing new of it.)
        if (ctx.quiet(a)) { if (now() - e.at > 1000) { e.at = now(); dirty = true } } else if (woken(a, e, activity)) { back(a); e = null }
        // (Few are open now, or it waits on you, as one settled before that was looked at may: back.)
        else if (byItself(e) && (few || needsYou(a))) { back(a, { counted: false }); e = null }
        // (The setting made longer, or never, since: one it wouldn't have settled yet is back.)
        else if ((e.by === 'quiet' && (!days || now() - (e.from || 0) < days * DAY)) || (e.by === 'merged' && !days)) { back(a, { counted: false }); e = null }
      } else if (!e && known && days && a.status === 'idle') {
        const from = quietSince(a, activity)
        if (mine.length > many && counts(a) && now() - from >= days * DAY) rest.push({ a, from })
      }
      if (e) say(a, e)
    }
    // Too many in sight: the quietest go, until as many as fit are left.
    if (rest.length) {
      let over = inSight(mine) - leave
      for (const { a, from } of rest.sort((x, y) => x.from - y.from)) {
        if (over <= 0) break
        if (!mayRest(a)) continue
        put(a, { by: 'quiet', from })
        say(a, entry(a))
        over--
      }
    }
    for (const k of said.keys()) if (!live.has(k)) said.delete(k)
    save()
  }

  // You settled it, or snoozed it until a time. Refused, saying why, while it needs or does something.
  function check(a) {
    const h = holdsOf(a)
    if (h) throw fail(WHY[h], h)
  }
  function settle(a) {
    check(a)
    put(a, { by: 'you' })
    save()
    return { ok: true, settled: true }
  }
  function snooze(a, until) {
    const t = ms(until)
    if (!t) throw fail('Pick a time to snooze it until.', 'time', 400)
    if (t <= now()) throw fail('That time has passed. Pick a later one.', 'time', 400)
    if (t > now() + FAR) throw fail('Pick a time within a year.', 'time', 400)
    check(a)
    put(a, { by: 'you', until: t })
    save()
    return { ok: true, snoozed: iso(t) }
  }
  // Brought back by you (Bring back, Undo), or resumed (by its conversation's id).
  function wake(a) {
    if (entry(a)) { back(a); save() }
    return { ok: true, settled: false }
  }
  function wakeSession(id) {
    if (!id || !kept.settled[id]) return
    const { kind, cwd } = kept.settled[id]
    delete kept.settled[id]
    kept.notes[id] = { ...kept.notes[id], kind, cwd, back: now(), at: now() }
    dirty = true
    save()
  }
  // The tabs pinned in one of your windows, as it says when they change.
  function pin(window, panes) {
    const id = String(window || '').slice(0, 60)
    if (!id) return { ok: false }
    const list = (Array.isArray(panes) ? panes : []).map(String).filter((x) => x.length < 160).slice(0, 60)
    if (list.length) kept.pinned[id] = { at: now(), panes: list }
    else delete kept.pinned[id]
    dirty = true
    save()
    return { ok: true }
  }

  // Now and then: the pull request of each quiet agent with a branch. The same as its conversation's
  // only when it was merged after that began. Returns whether any settled.
  const asked = new Map() // key -> when its pull request was last asked for
  let looking = false
  async function lookMerged(agents) {
    const mine = (agents || []).filter(counts)
    let over = inSight(mine) - leave
    if (looking || !ctx.days() || mine.length <= many || over <= 0) return false
    looking = true
    let any = false
    try {
      const alone = (a) => a.worktree || !(agents || []).some((x) => x !== a && !x.cloud && x.cwd === a.cwd)
      const due = (agents || []).filter((a) => a?.paneId && !entry(a) && mayRest(a) && !a.plainChat && (a.cloud ? a.cloud.prUrl : a.cwd && alone(a))
        && now() - quietSince(a, activityOf(a)) >= MERGED_QUIET && now() - (asked.get(keyOf(a)) || 0) >= PR_EVERY).slice(0, PR_ROUND)
      for (const a of due) {
        if (over <= 0) break
        asked.set(keyOf(a), now())
        const pr = await Promise.resolve().then(() => ctx.pr(a)).catch(() => null)
        const at = ms(pr?.mergedAt)
        if (pr?.state !== 'MERGED' || !at || kept.notes[keyOf(a)]?.pr === pr.number) continue
        if (at < (ms(ctx.began(a)) || ms(ctx.started(a)) || Infinity)) continue
        // (As it is now: it may have started again while gh answered.)
        const cur = await ctx.agent(a.paneId)
        if (!cur || entry(cur) || !mayRest(cur) || now() - quietSince(cur, activityOf(cur, { fresh: true })) < MERGED_QUIET) continue
        note(cur, { pr: pr.number })
        put(cur, { by: 'merged', pr: pr.number })
        any = true
        over--
      }
      if (asked.size > 500) asked.clear()
    } finally { looking = false; save() }
    return any
  }

  return { decorate, settle, snooze, wake, wakeSession, pin, lookMerged, activityOf, holdsOf }
}
// Listed under Earlier.
export const tucked = (a) => !!(a?.settled || a?.snoozed)
