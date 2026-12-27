// A sign-in that ended: an agent that says "Please run /login" (Claude Code), or to sign in again
// (Codex), in its own error, never in a reply that mentions it (transcripts.js signIn). Every agent
// on an account has the same sign-in, so it's said once for the account: one note, one button.
//
// What an agent said may be over by now (mended elsewhere, or a refusal that passed), so it only
// says so, and a message to it goes in as the next try. Only while the account's own check says it's
// signed out (out) is one held, and asked about often. Never by what was said before the agent was
// started here, or went on with that conversation: an old one resumed has had no try yet.
//
// The note goes when any agent on that account has had an answer since (another session of the agent's
// renewed it), when you've signed in from here since, when it's asked again, or when the check, having
// said it was signed out, says it's signed in. Then what was held for its agents goes in.
//
// Nothing here reads a token or a sign-in file: only what the agents say in their logs, and what
// their own status command answers (accounts.check).
import * as defaultAccounts from './accounts.js'
import { transcript as defaultTranscript } from './transcripts.js'
import { isLocal } from './localhome.js'

const AGAIN_MS = 10_000 // how often an agent that's not moved on is looked at again, while one is out
const CHECK_MS = 60_000
const OUT_MS = 20_000 // while it's known to be signed out, and messages wait
export function make({ accounts = defaultAccounts, transcript = defaultTranscript, now = () => Date.now(), began = () => null, changed = null } = {}) {
  const seen = new Map() // paneId -> { key, at, session, from, ended: { at, text } | null, ok: ms }
  const out = new Map() // account id -> { since, checked, state: null | 'out' | 'in' }
  const okAt = new Map() // account id -> when it last answered
  const idOf = (a) => a.accountId || `${a.kind}-default`
  const over = (id, at) => Math.max(okAt.get(id) || 0, accounts.signedInAt(id)) > at

  function look(a) {
    if (!a.sessionId || a.cloud) return null
    const id = idOf(a)
    // (One at work is read only while its account is out: an answer of its says it's back.)
    const working = a.status === 'working'
    if (working && !out.has(id)) return seen.get(a.paneId) || null
    const key = `${id}|${a.sessionId}|${a.seq ?? 0}|${a.status}`
    const had = seen.get(a.paneId)
    if (had?.key === key && (!out.has(id) || now() - had.at < AGAIN_MS)) return had
    // From when what it says counts: its start here; or, on another conversation since (/clear,
    // /resume in its terminal), the last look before that.
    const start = Number(began(a)) || 0
    const from = !had ? start || now() : Math.max(start, had.session === a.sessionId ? had.from : had.at)
    let s = null
    try { s = transcript(a, 1).signIn || null } catch { /* no log yet */ }
    const r = { key, at: now(), session: a.sessionId, from, ended: s?.ended && s.ended.at >= from ? s.ended : null, ok: s?.ok || 0 }
    seen.set(a.paneId, r)
    if (r.ok > (okAt.get(id) || 0)) okAt.set(id, r.ok)
    return r
  }

  // Each agent whose account's sign-in ended says so: signIn, { account, label, color, since, others,
  // out } (others: how many more agents said the same; out: its own check says so too, and messages
  // wait); one whose account is back since, and that hasn't been asked anything since it stopped,
  // signInBack.
  function decorate(agents) {
    // (Not one on a model of this computer's: it has no account to sign in to, localagents.js view.)
    const mine = agents.filter((a) => accounts.supports(a.kind) && !a.cloud && !isLocal(a.accountId))
    const live = new Set(mine.map((a) => a.paneId))
    for (const k of seen.keys()) if (!live.has(k)) seen.delete(k)
    for (const a of mine) look(a)
    const on = new Map()
    for (const a of mine) {
      const e = seen.get(a.paneId)?.ended
      if (!e || a.status === 'working' || a.reopening || a.gone) continue
      const id = idOf(a)
      if (over(id, e.at)) { a.signInBack = true; continue }
      on.set(id, [...(on.get(id) || []), { a, e }])
    }
    // (One asked again keeps what its check said till there's an answer: turned away again, what else
    // waits isn't sent after it.)
    const trying = (id) => mine.some((a) => a.status === 'working' && idOf(a) === id) && !over(id, out.get(id).since)
    for (const id of [...out.keys()]) if (!on.has(id) && !trying(id)) out.delete(id)
    for (const [id, list] of on) {
      const since = Math.min(...list.map((x) => x.e.at))
      if (!out.has(id)) out.set(id, { since, checked: 0, state: null })
      check(id)
      for (const { a } of list) a.signIn = { account: id, label: accounts.nameOf(a.kind, id), color: accounts.colorOf(a.kind, id), since: new Date(since).toISOString(), others: list.length - 1, out: out.get(id)?.state === 'out' }
    }
  }
  // Signed out: only by a check that says so for sure. In: only one that said out before clears the
  // note (a sign-in that's turned away still counts as signed in to it), but nothing waits for it.
  function check(id) {
    const o = out.get(id)
    if (!o || o.running || now() - o.checked < (o.state === 'out' ? OUT_MS : CHECK_MS)) return
    o.running = true
    o.checked = now()
    const say = (state) => {
      if (state === 'in' && o.state === 'out') return back(id)
      if (o.state !== state) { o.state = state; changed?.() }
    }
    Promise.resolve().then(() => accounts.check(id)).then((s) => say(s.sure === false || s.signedIn == null ? null : s.signedIn ? 'in' : 'out'), () => say(null)).finally(() => { o.running = false })
  }
  function back(id) {
    accounts.noteSignedIn(id, now())
    out.delete(id)
    changed?.()
  }
  // The agent's in that pane: its account while that's known to be signed out, for a message to it
  // (held, never typed in).
  const of = (paneId) => {
    const s = seen.get(paneId)
    if (!s?.ended) return null
    const id = s.key.slice(0, s.key.indexOf('|'))
    return over(id, s.ended.at) || out.get(id)?.state !== 'out' ? null : id
  }
  return { decorate, of, ended: (id) => out.has(id), back }
}
