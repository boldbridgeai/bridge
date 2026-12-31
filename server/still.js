// Whether an agent that has stopped still has work going on: subagents in the background, or a command
// it left running and is told the end of. Claude Code wakes it for a short turn each time one of them
// ends, so its turn being over isn't its work being finished: until nothing it started runs any more, it
// has `still` ({ agents, commands }: how many of each), every place shows it at work (shared/standing.js),
// and nobody is told it finished. Then it's done, once.
//
// It never waits for good, so finished work is always told:
// - A command that goes on until it's stopped (a dev server, a watcher, a log being followed, a monitor
//   with no time limit: subagents.js lasts) isn't waited for at all: the task is done with it running.
// - Any other command is waited for MOST_MS after the agent stopped, then it's told as finished, saying
//   what still runs (runsOn), and that command isn't waited for again.
// - A subagent counts until it says it's over. Stopped, crashed, or its log never closed: until its row is
//   gone from the terminal's footer (off), or, with no footer to tell by, its log has been quiet for 20
//   minutes (subagents.js). One that only waits for a command of its own, as long as that command is waited
//   for.
// - What's not known is looked at first (a subagent can have been started a moment before the turn ended),
//   for LOOK_MS at most.
// One that ends its turn by asking you something, or with an error, is told at once.
//
// When the last of them ends, the agent is about to be woken for it: WAKE_MS is given for that, so the
// finish is told after that turn and not before it too. Kept in the cache folder (held-finishes.json):
// the finishes being held, so one is still told when Bridge AI starts again meanwhile.
import fs from 'node:fs'
import path from 'node:path'
import { cacheFile, writeFileAtomic } from './paths.js'
import { paneKey, inView } from './scope.js'

const WAKE_MS = Number(process.env.BRIDGE_STILL_WAKE_MS) || 10_000
const MOST_MS = Number(process.env.BRIDGE_STILL_MOST_MS) || 10 * 60_000
const LOOK_MS = 30_000
const QUIET_MS = 20 * 60_000
const AWAY_MS = 2 * 60_000 // not looked at for this long: the computer slept, and so did what it runs

// on(a): what goes on (subagents.js onFor), or null for an agent that can't say; others(a): how many of
// its subagents on other models are at work; asks(a): its last words ask you something, or are an error.
export function make({ on, others = () => 0, asks = () => false, file = cacheFile('held-finishes.json'), now = Date.now, wakeMs = WAKE_MS, mostMs = MOST_MS }) {
  const stops = new Map() // pane key -> this stop: { seq, since, at, first, sure, ran, subs, none, back, over, runsOn }
  const told = new Map() // pane key -> commands that were running when its finish was told
  const met = new Set() // pane keys looked at before
  const born = now()
  let kept = {} // pane key -> the finish held (seq)
  try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); if (d && typeof d === 'object') kept = d } catch { /* none */ }
  const keep = (k, seq) => {
    if (seq == null ? !(k in kept) : kept[k] === seq) return
    if (seq == null) delete kept[k]
    else kept[k] = seq
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); writeFileAtomic(file, JSON.stringify(kept)) } catch { /* told all the same, but for a restart */ }
  }

  function look(a, k, t) {
    const first = !met.has(k)
    met.add(k)
    if (a.status !== 'done' && a.status !== 'idle') {
      if (a.status === 'working' || a.status === 'blocked') { stops.delete(k); keep(k, null) }
      return null
    }
    let s = stops.get(k)
    if (s?.seq !== a.seq) stops.set(k, s = { seq: a.seq, since: t, at: t, first, sure: false, ran: kept[k] === a.seq, subs: 0, none: 0, back: 0, over: false, runsOn: 0 })
    if (s.over) return null
    // (Asleep meanwhile: that time isn't counted, and what was running gets a moment to go on.)
    if (t - s.at > AWAY_MS) { s.since += t - s.at; s.none = 0; if (s.ran) s.back = t }
    s.at = t
    const o = on(a)
    const more = others(a)
    // (Not looked at yet. One that had stopped before Bridge AI first saw it isn't news meanwhile.)
    if (o && !o.looked && !more && t - s.since < LOOK_MS && !asks(a)) return s.first && !s.ran ? null : { agents: 0, commands: 0 }
    // (When it stopped, by its own log: before this look, when Bridge AI has only just started, say.)
    if (o?.looked && !s.sure) { s.sure = true; if (o.at) s.since = Math.min(s.since, o.at) }
    const soon = t - s.since < mostMs
    const open = (o?.tasks || []).filter((x) => !x.lasts && !told.get(k)?.has(x.id))
    const waited = soon ? open : []
    const atWork = (x) => {
      if (x.seen) return soon
      if (!x.waits) return true
      const own = o.tasks.filter((y) => y.by === x.id)
      return own.length ? own.some((y) => waited.includes(y)) : t - x.at < QUIET_MS
    }
    const list = (o?.agents || []).filter(atWork)
    const agents = list.filter((x) => !x.off).length + more
    if ((agents || waited.length) && !asks(a)) {
      Object.assign(s, { ran: true, subs: agents, none: 0 })
      keep(k, a.seq)
      return { agents, commands: waited.length }
    }
    // (Gone from its terminal with nothing said: over, once that has held for as long as a turn for it takes.)
    if (!s.ran && !s.first && list.some((x) => x.off) && !asks(a)) { Object.assign(s, { ran: true, subs: 1 }); keep(k, a.seq) }
    const capped = !agents && !waited.length ? open.length : 0
    // (The last one ended, not only the wait for it: it's about to be woken.)
    if (s.ran && !agents && !waited.length && (!capped || s.subs)) {
      s.none ||= t
      if (t - s.none < wakeMs || (s.back && t - s.back < AWAY_MS)) return { agents: 0, commands: 0 }
    }
    s.over = true
    s.runsOn = capped
    if (capped) told.set(k, new Set([...(told.get(k) || []), ...open.map((x) => x.id)]))
    keep(k, null)
    return null
  }

  return {
    // Each agent of the fleet, once what it has running has been looked at (subagents.js lookedAt).
    decorate(agents, t = now()) {
      const here = new Set()
      for (const a of agents) {
        if (!a.paneId || a.cloud || a.kind === 'shell') continue
        const k = paneKey(a.paneId)
        here.add(k)
        if (a.reopening || a.cantReopen || a.restarting) continue // (not back yet: as it was)
        const still = look(a, k, t)
        if (still) a.still = still
        const n = stops.get(k)?.runsOn
        if (n) a.runsOn = n
      }
      for (const m of [stops, told]) for (const k of m.keys()) if (inView(k) && !here.has(k)) m.delete(k)
      for (const k of met) if (inView(k) && !here.has(k)) met.delete(k)
      if (t - born > AWAY_MS) for (const k of Object.keys(kept)) if (inView(k) && !here.has(k)) keep(k, null) // (all are back by then)
    },
    // Its finish waits for what goes on: looked at every few seconds, as one at work is.
    holds: (a) => { const s = stops.get(paneKey(a.paneId)); return !!s && s.seq === a.seq && !s.over && s.ran },
  }
}
