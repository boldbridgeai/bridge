// Which conversation is each agent's: Claude Code's and Codex's logs told apart by facts, never by
// which is the newest. Chat, its tile and a restart's resume all go by the session this settles on,
// so one that isn't the agent's must never be taken: where the facts fit more than one agent, or
// none, it's left open, and Chat says so (index.js chatOf).
//
// An agent needs its conversation looked for when it has none (Codex names its own, once its first
// message goes in; any after /clear or /new: runtime leave), and when what was sent to it isn't in
// the log it has (/clear or /resume typed in its terminal, moved to the background). A log is its when:
//   sent    it has a message Bridge AI sent that agent, word for word, logged after its Enter went in
//   shown   or, for one typed in its terminal, words its terminal shows as yours, logged since
// and the log can be that agent's at all: begun after its last one was last added to, or saying it
// carries that one on (Claude Code's "derived-from"); an older one (picked in its /resume) only once
// a while has gone by with nothing more in the one it has.
// Another agent in the folder the same facts fit is a rival. A log can't have a message before its
// Enter was pressed, so two agents sent the same words are told apart unless both went in before
// either was logged. Then Claude Code's own record of which session each of its processes is in
// (~/.claude/sessions/<pid>.json; stale after a /clear in some versions, so believed only when it
// names one of the logs in question) settles it, else the next message to either does.
// An agent holding a log with nothing of its own in it gives it up to the one whose message it has.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { locate, logsNear, heardIn, linesIn, UNREAD_AFTER, words } from './transcripts.js'
import { startsNew, isCommand } from '../shared/newchat.js'

const OWN = new Set(['claude', 'codex'])
const SLACK = 2000 // between a log's last line and the next one's first
const TAKES = 120000 // for a message to a free agent to be in its log, on a slow computer
const FEW = 12 // messages looked at for each agent
const real = (p) => { const r = path.resolve(String(p || '')); try { return fs.realpathSync.native(r) } catch { return r } }
// eslint-disable-next-line no-control-regex
const bare = (s) => String(s || '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '')
const MINE = /^\s*(?:[│┃|]\s*)?[>›❯]\s+/ // how a terminal marks what you said

// rt: the runtime; sentTo(paneId): what Bridge AI sent it, oldest first ([{ text, in, mid, opening }],
// termchat.js); late: ms a message may take to show in the log an agent has; moved(agent, id, ago)
// told once an agent goes on with another conversation (id null: it gave up one that isn't its).
export function makeWhoseChat({ rt, sentTo, late = 20000, moved = () => {} }) {
  const tried = new Map() // pane -> when it was last looked for
  const unsure = new Set() // panes whose log can't be told from another's
  const odd = new Set() // panes with none, and one begun since that holds nothing Bridge AI can read
  const whence = (a) => rt.whence?.(a.paneId) || {}

  // What's known of an agent: the log it has, what was sent to it that isn't there (open).
  function facts(a) {
    const w = whence(a)
    const lower = w.left?.at ?? (w.startedAt ? w.startedAt - 10000 : 0)
    const notes = sentTo(a.paneId).filter((n) => (n.in >= lower || (n.opening && !w.left)) && (!isCommand(n.text) || startsNew(a.kind, n.text)))
      .slice(-FEW).map((n) => ({ ...n, w: startsNew(a.kind, n.text) ? '/clear' : words(n.text), fresh: startsNew(a.kind, n.text) }))
    const x = { a, w, lower, notes, open: notes, id: a.sessionId || null, file: null, has: null, written: 0 }
    if (!x.id) return x
    try { x.file = locate(a.kind, x.id, a.cwd); if (x.file) x.written = fs.statSync(x.file).mtimeMs } catch { /* gone meanwhile */ }
    if (x.file) x.has = heardIn(a.kind, x.file, notes[0]?.in ?? Date.now())
    // (Looser than a claim is: its log may have it joined with another, or as the agent rewrote it.)
    const there = (n) => !n.w || x.has?.said.some((m) => m.t >= n.in - 50 && (m.w.includes(n.w) || (n.w.length >= 20000 && m.w.startsWith(n.w.slice(0, 15000))) || (m.w.length >= 40 && n.w.startsWith(m.w.slice(0, 40)))))
    // (Its first message went with its start, and with it the id its log has.)
    x.open = notes.slice(notes.findLastIndex(there) + 1).filter((n) => !n.opening)
    return x
  }
  const input = (x) => Math.max(x.notes.at(-1)?.in || 0, x.w.submittedAt || 0, x.w.left?.at || 0)
  // Entered in its terminal, and nothing in its log since.
  const typedOut = (x) => !!x.file && (x.w.submittedAt || 0) > x.written + 1500 && Date.now() - x.w.submittedAt < 30000
  // (Codex's /new makes no log: nothing to look for until something is said.)
  const wants = (x) => !x.id || typedOut(x) || x.open.some((n) => !n.fresh || x.a.kind === 'claude') && (!!x.file || Date.now() - input(x) > 3000)

  const fits = (x, n, m) => !!n.w && m.t >= n.in - 50 && (n.mid || n.opening || m.t <= n.in + TAKES)
    && (m.w === n.w || (n.w.length >= 12 && n.mid && m.w.includes(n.w)) || (n.text.length >= 20000 && m.w.startsWith(n.w)))
  async function shown(x, L) {
    // (Nothing was entered in it: what's after its prompt is Codex's own suggestion, not yours.)
    if (x.id !== L.id && rt.whence && !x.w.submittedAt) return false
    if (x.screen === undefined) { try { x.screen = bare(await rt.read(x.a.paneId, 800)).split('\n').filter((l) => MINE.test(l)).map((l) => words(l.replace(MINE, ''))) } catch { x.screen = [] } }
    const at = x.w.submittedAt || 0
    return L.said.slice(-3).some((m) => m.first && m.t >= x.lower && (!x.id || x.id === L.id || (m.t >= at - 50 && m.t <= at + 10000))
      && x.screen.some((l) => l === m.first || (m.first.length === 48 && l.startsWith(m.first))))
  }
  // Whether a log could be this agent's at all, by when it began. at: the message it was matched by.
  function could(x, L, at = null) {
    if (L.from.has(x.id || x.w.left?.id)) return true
    if (L.began >= (x.has?.last || x.lower) - SLACK) return true
    if (!x.id && L.id === x.w.left?.id) return true // (the /clear wasn't taken: it's still there)
    return at != null && Date.now() - at >= late && x.a.status !== 'working' && x.a.status !== 'blocked' && (!x.id || x.written < at)
  }
  // Why a log is an agent's: { how, at, has (which of its messages were sent to it) }, or null.
  async function grade(x, L) {
    const notes = x.id === L.id ? x.notes : x.open
    const has = new Set(L.said.filter((m) => notes.some((n) => fits(x, n, m))))
    if (has.size) return { how: 'sent', at: notes.findLast((n) => L.said.some((m) => fits(x, n, m))).in, has }
    return await shown(x, L) ? { how: 'shown', at: x.w.submittedAt || L.began, has: new Set() } : null
  }
  // Whether what tells a log is this agent's fits another as well: not when it has a message only
  // this one was sent.
  const asWell = (g, other) => !!other && ![...g.has].some((m) => !other.has.has(m))

  // Which session Claude Code says each of these logs' processes is in, for the agents they run under.
  async function recorded(xs) {
    const out = new Map()
    const dir = path.join(os.homedir(), '.claude', 'sessions')
    let recs = []
    try { recs = fs.readdirSync(dir).filter((n) => /^\d+\.json$/.test(n)).map((n) => { try { return JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')) } catch { return null } }).filter((r) => r?.pid && r.sessionId) } catch { return out }
    if (!recs.length || !rt.pidOf || process.platform === 'win32') return out
    const ps = await new Promise((r) => execFile('/bin/ps', ['-A', '-o', 'pid=,ppid='], { timeout: 3000 }, (e, o) => r(e ? '' : String(o))))
    const parent = new Map(ps.split('\n').map((l) => l.trim().split(/\s+/).map(Number)).filter((c) => c.length === 2))
    const panes = new Map(xs.map((x) => [rt.pidOf(x.a.paneId), x.a.paneId]).filter(([p]) => p))
    for (const r of recs) for (let p = Number(r.pid), i = 0; parent.has(p) && i < 12; p = parent.get(p), i++) if (panes.has(p)) { out.set(panes.get(p), r.sessionId); break }
    return out
  }

  async function settleNow(kind, cwd) {
    const here = real(cwd)
    const xs = ((await rt.fleet().catch(() => null))?.agents || []).filter((a) => a.kind === kind && real(a.cwd) === here).map(facts)
    for (let turn = 0; turn <= xs.length; turn++) {
      const needy = xs.filter(wants)
      if (!needy.length) return
      const since = Math.min(...needy.map((x) => x.id ? x.open[0]?.in ?? x.w.submittedAt ?? Date.now() : x.lower || x.notes[0]?.in || Date.now())) - 50
      const logs = new Map()
      const blank = [] // when each log with nothing readable in it began
      for (const x of needy) {
        for (const l of logsNear(kind, x.a.cwd, since, x.id || x.w.left?.id)) {
          if (logs.has(l.id)) continue
          const h = heardIn(kind, l.file, since)
          if (h?.said.length) logs.set(l.id, { ...l, ...h })
          else if (h && !x.id && linesIn(l.file) >= UNREAD_AFTER) blank.push(h.began)
        }
      }
      let told = false
      let records = null
      for (const x of needy) {
        const mine = []
        const shared = []
        for (const L of logs.values()) {
          if (L.id === x.id) continue
          const g = await grade(x, L)
          if (!g || !could(x, L, g.at)) continue
          let rival = false
          for (const y of xs) {
            if (y === x) continue
            if (y.id === L.id) { if (g.how === 'shown' || y.w.given || asWell(g, await grade(y, L))) { rival = 'has'; break } } else if (wants(y) && could(y, L)) {
              const o = await grade(y, L)
              if (asWell(g, o)) rival ||= 'may'
              if (o && !asWell(o, g)) { rival = 'has'; break }
            }
          }
          if (!rival) mine.push({ L, g })
          else if (rival === 'may') shared.push({ L, g })
        }
        const top = Math.max(...mine.map((c) => c.g.at))
        const best = mine.filter((c) => c.g.at === top)
        let pick = best.length === 1 ? best[0] : null
        if (!pick && (best.length || shared.length) && kind === 'claude') {
          records ||= await recorded(xs)
          pick = [...best, ...shared].find((c) => c.L.id === records.get(x.a.paneId)) || null
          // (Every other agent it could be is in another of them, by the same record.)
          if (!pick) {
            const left = [...best, ...shared].filter((c) => !xs.some((y) => y !== x && records.get(y.a.paneId) === c.L.id))
            if (left.length === 1 && shared.length + best.length > 1) pick = left[0]
          }
        }
        if (!pick && !x.id && x.open.some((n) => !n.fresh) && blank.some((t) => t >= x.lower)) odd.add(x.a.paneId)
        else odd.delete(x.a.paneId)
        if (!pick) { if (shared.length || best.length) unsure.add(x.a.paneId); else unsure.delete(x.a.paneId); continue }
        const { L, g } = pick
        const held = xs.find((y) => y.id === L.id)
        if (held) { await rt.setSession(held.a.paneId, null); moved(held.a, null, 0); held.a = { ...held.a, sessionId: null } }
        // Where the conversation it shows begins, when it isn't the one before going on: what was sent
        // before that isn't on its way to this one.
        const cont = L.from.has(x.id || x.w.left?.id) || L.id === x.w.left?.id
        const born = L.began >= (x.has?.last || x.lower) - SLACK
        await rt.setSession(x.a.paneId, L.id, { since: cont ? null : x.id ? (born ? Math.min(L.began, g.at) : g.at) - 1 : x.w.left?.at ?? null })
        unsure.delete(x.a.paneId)
        moved(x.a, L.id, Date.now() - g.at)
        x.a = { ...x.a, sessionId: L.id }
        for (const y of [x, held].filter(Boolean)) Object.assign(y, facts(y.a))
        told = true
        break
      }
      if (!told) return
    }
  }
  // One at a time: two agents looked for at once would both be free to take the same log.
  let line = Promise.resolve()
  let going = 0
  const settle = (kind, cwd) => { going++; const p = line.then(() => settleNow(kind, cwd)); line = p.catch(() => {}).then(() => { going-- }); return p }
  const asNow = async (a) => { const y = ((await rt.fleet().catch(() => null))?.agents || []).find((z) => z.paneId === a.paneId); return y ? { ...a, sessionId: y.sessionId } : a }

  // The agent with its conversation as it is now: looked for when it has to be, soon after something
  // went in and less often after that. now: whatever was looked for a moment ago.
  async function look(a, { now = false } = {}) {
    if (!OWN.has(a.kind) || !rt.setSession) return a
    const x = facts(a)
    if (!wants(x)) { unsure.delete(a.paneId); return a }
    const at = Date.now()
    if (!now && at - (tried.get(a.paneId) || 0) < (at - input(x) < 60000 ? 700 : 5000)) {
      // (One is under way: what it finds, not what was so before it.)
      if (!going) return a
      await line
      return asNow(a)
    }
    if (tried.size > 500) tried.clear()
    tried.set(a.paneId, at)
    try { await settle(a.kind, a.cwd) } catch { return a } // looked for again
    return asNow(a)
  }
  return {
    look,
    // Its log, once found, isn't told from another agent's yet.
    unsure: (paneId) => unsure.has(paneId),
    // It has none, and the only one it could be is written in a way Bridge AI can't read.
    unreadable: (paneId) => odd.has(paneId),
    // When its conversation began, if one was before it in its terminal (ms), else null.
    since: (paneId) => rt.whence?.(paneId)?.left?.at ?? null,
    // The last thing said to it that its log should have: { at, there }, null when there's none.
    last: (a) => { const x = facts(a); const n = x.notes.findLast((y) => !y.fresh); return n ? { at: n.in, opening: !!n.opening, there: !x.open.includes(n), written: x.written } : null },
  }
}
