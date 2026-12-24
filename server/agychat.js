// Which of Antigravity CLI's conversations an agent is in, once it has moved on from the one it had:
// its /clear and /new begin another in the same terminal, and /resume (or /fork, or a conversation
// picked there) goes to one of its others. It says none of that, and its conversations are all in one
// folder whatever folder it runs in, so it's told by your messages: the one conversation, of those no
// other agent has, whose latest message from you is the latest one that went in, at that moment. More
// than one (the same words to two agents at once): neither, until the next message tells them apart.
// Claude Code's and Codex's are told by whosechat.js.
//   look(a)            the agent, with the conversation it's in now
//   behind(a, late)    whether the latest message sent to it is in none that could be found, `late` ms on
//   signIns(agents)    says on each that it's signed out (signIn), when it is
//   stopped(a)         what it stopped on, when its last turn ended in an error: { text, ts }, or null
//                      (its log has nothing of it: its terminal says so, OSC 7501's error state)
import { OTHER, agySince } from './otherlogs.js'
import { screenEnd, plain } from './termchat.js'
import { startsNew, isCommand } from '../shared/newchat.js'

const EVERY = 1500
const words = (s) => String(s || '').replace(/\s+/g, ' ').trim()
// What an Enter in its terminal sent, as its screen shows it ("> fix the header").
const MINE = /^\s*(?:[│┃|]\s*)?[>›❯]\s+(\S.*)$/

export function makeAgyChat({ rt, sentTo, moved = () => {}, signedIn = async () => null, changed = () => {} }) {
  const tried = new Map() // pane -> { at, in }
  const errors = new Map() // pane -> { at, read, text }
  // The latest message to it that its log should have, by Bridge AI ({ text, in }) or typed there
  // ({ in } alone): null when what went in last is a command, or nothing has since its /clear.
  function latest(a) {
    const w = rt.whence?.(a.paneId)
    if (!w || w.unknown) return null
    const from = w.left?.at || 0
    const n = sentTo(a.paneId).filter((x) => x.in > from && !startsNew('agy', x.text)).at(-1)
    // (Past the Enter of the /clear itself, or of what Bridge AI sent.)
    const typed = (w.submittedAt || 0) > Math.max(from + 500, (n?.in || 0) + 1500) ? w.submittedAt : 0
    if (typed) return { in: typed, from }
    return n && !isCommand(n.text) ? { text: n.text, in: n.in, mid: n.mid, opening: n.opening, from } : null
  }
  const has = (list, n) => list.some((m) => m.t >= n.in - 2000 && (!n.text || same(m.text, n.text)))
  const same = (theirs, ours) => { const [x, y] = [words(theirs), words(ours)]; return !!y && (x === y || (y.length >= 12 && x.includes(y))) }
  // Your messages in a conversation, from its end.
  const saidIn = (id) => { try { return OTHER.agy.read(OTHER.agy.locate(id)).filter((m) => m.role === 'user').slice(-12).map((m) => ({ text: m.text, t: Date.parse(m.ts || '') || 0 })) } catch { return [] } }
  async function look(a) {
    if (a.kind !== 'agy' || !rt.setSession) return a
    const n = latest(a)
    if (!n || n.opening) return a // (its first message: found as it started, runtime tryDiscover)
    const was = tried.get(a.paneId)
    if (was && Date.now() - was.at < EVERY) return a
    if (tried.size > 500) tried.clear()
    tried.set(a.paneId, { at: Date.now() })
    if (a.sessionId && has(saidIn(a.sessionId), n)) return a
    const others = ((await rt.fleet().catch(() => null))?.agents || []).filter((x) => x.kind === 'agy' && x.paneId !== a.paneId)
    const taken = new Set([a.sessionId, ...others.map((x) => x.sessionId)].filter(Boolean))
    let shown = null
    if (!n.text) { try { shown = plain(await rt.read(a.paneId, 400)).split('\n').map((l) => words(MINE.exec(l)?.[1])).filter(Boolean) } catch { return a } }
    const found = agySince(n.in - 2000).filter((id) => !taken.has(id)).filter((id) => {
      const last = saidIn(id).at(-1)
      if (!last || last.t < n.in - 2000) return false
      if (n.text) return same(last.text, n.text)
      const first = words(last.text.split('\n').find((l) => l.trim()))
      return shown.some((l) => l === first || (l.length >= 24 && first.startsWith(l)))
    })
    if (found.length !== 1) return a
    // (Another waiting for its own was sent the same: not told apart yet.)
    if (n.text && others.some((x) => { const o = latest(x); return o?.text && words(o.text) === words(n.text) && Math.abs(o.in - n.in) < 5000 && !(x.sessionId && has(saidIn(x.sessionId), o)) })) return a
    await rt.setSession(a.paneId, found[0], { since: a.sessionId ? n.in - 1 : n.from || null })
    moved(a, found[0], Date.now() - n.in)
    return { ...a, sessionId: found[0] }
  }
  function behind(a, late) {
    const n = latest(a)
    return !!n?.text && !n.opening && !!a.sessionId && Date.now() - n.in >= late && a.status !== 'working' && a.status !== 'blocked' && !has(saidIn(a.sessionId), n)
  }
  async function stopped(a) {
    const at = rt.failedAt?.(a.paneId)
    if (!at) { errors.delete(a.paneId); return null }
    let e = errors.get(a.paneId)
    // (Read again for a while: the state can come before the words are drawn.)
    if (e?.at !== at || (Date.now() - at < 6000 && Date.now() - e.read > 700)) {
      let text = ''
      try { text = screenEnd(await rt.read(a.paneId, 200), 'agy') } catch { /* gone */ }
      const last = text.split(/\n\s*\n/).at(-1) || ''
      const lines = last.split('\n').map((l) => l.trim()).filter(Boolean)
      const i = lines.findIndex((l) => /error|fail|limit|quota|denied|expired|sign|log ?in/i.test(l))
      e = { at, read: Date.now(), text: i < 0 ? '' : lines.slice(i, i + 4).join(' ').slice(0, 300) }
      errors.set(a.paneId, e)
      if (errors.size > 200) errors.delete(errors.keys().next().value)
    }
    return { text: e.text ? `Antigravity CLI stopped with an error: ${e.text.replace(/^\W*error\s*:\s*/i, '')}` : 'Antigravity CLI stopped with an error. Its terminal shows what happened.', ts: new Date(at).toISOString() }
  }
  // Signed out, by its own `agy login --status`: asked only of one that has nothing to show yet or
  // stopped on an error, once a minute (sooner while it's out, to see it's back). As signins.js says
  // it of Claude Code and Codex: signIn, on each of its agents that stopped for it.
  const state = { at: 0, out: false, since: 0, asking: false }
  function signIns(agents) {
    const stuck = agents.filter((a) => a.kind === 'agy' && !a.cloud && !a.gone && !a.reopening && a.status !== 'working' && (!a.sessionId || rt.failedAt?.(a.paneId)))
    if (!stuck.length) return
    if (!state.asking && Date.now() - state.at > (state.out ? 10000 : 60000)) {
      state.asking = true
      signedIn().then((r) => { const out = r === false; if (out !== state.out) { state.out = out; state.since = Date.now(); changed() } }, () => { state.out = false }).finally(() => { state.at = Date.now(); state.asking = false })
    }
    if (state.out) for (const a of stuck) a.signIn = { account: 'agy', kind: 'agy', label: 'Antigravity CLI', color: null, since: new Date(state.since).toISOString(), others: stuck.length - 1, out: false, own: true }
  }
  return { look, behind, stopped, signIns }
}
