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
//   (A message sent while it worked isn't enough by itself: its own log has it only once it's taken in,
//   and meanwhile another conversation may be told the same ("continue"). Only with a link to the log
//   it has, or Claude Code's own record: below. Or once the agent has stopped, when that log is the
//   only one it could be and no other agent's: for an agent that has none, and for a /clear when
//   nothing has been added to the one it has since: only.)
// and the log can be that agent's at all: begun after its last one was last added to, or saying it
// carries that one on (Claude Code's "derived-from"); an older one (picked in its /resume) only once
// a while has gone by with nothing more in the one it has.
// Another agent in the folder the same facts fit is a rival. A log can't have a message before its
// Enter was pressed, so two agents sent the same words are told apart unless both went in before
// either was logged. Then Claude Code's own record of which session each of its processes is in
// (~/.claude/sessions/<pid>.json; stale after a /clear in some versions, so believed only when it
// names one of the logs in question) settles it, else the next message to either does.
// An agent holding a log with nothing of its own in it gives it up to the one whose message it has;
// one it was started in, has a message of, or shows the words of on its screen, it keeps.
// With a runtime that can't say when an agent's conversation began (whence), none is looked for: what
// was sent to that terminal may have been to an agent there before it.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { locate, logsNear, heardIn, heardRoom, startOf, linesIn, UNREAD_AFTER, words } from './transcripts.js'
import { forCommandLine } from './runtime/spawn.js'
import { startsNew, isCommand } from '../shared/newchat.js'
import { homeOf, isLocal } from './localhome.js'

const OWN = new Set(['claude', 'codex'])
const SLACK = 2000 // between a log's last line and the next one's first
const TAKES = 120000 // for a message to a free agent to be in its log, on a slow computer
const CALM = 8000 // since it went in, for one sent while its agent worked to tell its log by itself (only)
const FEW = 12 // messages looked at for each agent
const real = (p) => { const r = path.resolve(String(p || '')); try { return fs.realpathSync.native(r) } catch { return r } }
// eslint-disable-next-line no-control-regex
const bare = (s) => String(s || '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '')
const MINE = /^\s*(?:[│┃|]\s*)?[>›❯]\s+/ // how a terminal marks what you said

// A message as its log may have it: as written, or as it went on a command line (its first).
export const asLogged = (n) => new Set([n.text, ...(n.opening ? [forCommandLine(n.text, false), forCommandLine(n.text, true)] : [])].map(words).filter(Boolean))
// What's attached, of a message that's nothing else.
const attachedIn = (text) => [...String(text).matchAll(/(?:^|\n)[ \t]*Attached:([^\n]*)/gi)].flatMap((m) => m[1].trim().split(/\s+/)).filter(Boolean)
const PICTURE = /\.(?:png|jpe?g|gif|webp)$/i
// Codex puts words of its own in its log for /init; Claude Code's has the command.
const INIT = words('Generate a file named AGENTS.md')

// rt: the runtime; sentTo(paneId): what Bridge AI sent it, oldest first ([{ text, in, mid, opening }],
// termchat.js); late: ms a message may take to show in the log an agent has; moved(agent, id, ago)
// told once an agent goes on with another conversation (id null: it gave up one that isn't its).
export function makeWhoseChat({ rt, sentTo, late = 20000, moved = () => {} }) {
  const tried = new Map() // pane -> when it was last looked for
  const unsure = new Set() // panes whose log can't be told from another's
  const odd = new Set() // panes with none, and one begun since that holds nothing Bridge AI can read
  const whence = (a) => rt.whence?.(a.paneId) || { unknown: true }

  // What's known of an agent: the log it has, what was sent to it that isn't there (open).
  function facts(a) {
    const w = whence(a)
    const lower = w.left?.at ?? (w.startedAt ? w.startedAt - (w.exact ? 0 : 10000) : 0)
    const notes = sentTo(a.paneId).filter((n) => !w.unknown && (n.in >= lower || (n.opening && !w.left)))
      .slice(-FEW).map((n) => {
        const fresh = startsNew(a.kind, n.text)
        const cmd = !fresh && isCommand(n.text)
        const command = String(n.text).trim().split(/\s/)[0].toLowerCase()
        const init = cmd && a.kind === 'codex' && command === '/init'
        const ws = fresh ? new Set(['/clear']) : init ? new Set([INIT]) : cmd ? new Set(a.kind === 'claude' ? [command] : []) : asLogged(n)
        return { ...n, ws, fresh, cmd, init, files: ws.size || cmd ? [] : attachedIn(n.text) }
      })
    const x = { a, w, lower, notes, open: notes, id: a.sessionId || null, file: null, has: null, written: 0 }
    if (!x.id) return x
    try { x.file = locate(a.kind, x.id, a.cwd); if (x.file) x.written = fs.statSync(x.file).mtimeMs } catch { /* gone meanwhile */ }
    if (x.file) x.has = heardIn(a.kind, x.file, notes[0]?.in ?? Date.now())
    // (Looser than a claim is: its log may have it joined with another, or as the agent rewrote it.)
    // (Only attachments: each agent writes those its own way, so anything it has since will do.)
    const there = (n) => (n.files.length ? x.written >= n.in - 50 : !n.ws.size) || x.has?.said.some((m) => m.t >= n.in - 50 && [...n.ws].some((w) => m.w.includes(w) || (w.length >= 20000 && m.w.startsWith(w.slice(0, 15000))) || (m.w.length >= 40 && w.startsWith(m.w.slice(0, 40)))))
    // (Its first message went with its start, and with it the id its log has.)
    x.open = notes.slice(notes.findLastIndex(there) + 1).filter((n) => !n.opening)
    return x
  }
  const input = (x) => Math.max(x.notes.at(-1)?.in || 0, x.w.submittedAt || 0, x.w.left?.at || 0)
  // Entered in its terminal, and nothing in its log since.
  const typedOut = (x) => !!x.file && (x.w.submittedAt || 0) > x.written + 1500 && x.w.submittedAt >= x.lower
  // (Codex's /new makes no log: nothing to look for until something is said.)
  // Nor for one with nothing said to it, by Bridge AI or in its terminal, since it began.
  const spoken = (x) => x.open.some((n) => !n.fresh || x.a.kind === 'claude') || (x.w.submittedAt || 0) > (x.w.left?.at || 0)
  const wants = (x) => (!x.id ? !x.w.unknown && spoken(x) : typedOut(x) || x.open.some((n) => !n.cmd && (!n.fresh || x.a.kind === 'claude')) && (!!x.file || Date.now() - input(x) > 3000))

  const fits = (x, n, m) => {
    if (m.t < n.in - 50 || !(n.mid || n.opening || m.t <= n.in + TAKES)) return false
    if (n.files.length) return !n.mid && !m.w && (n.files.every((f) => (m.raw || '').includes(f)) || (!!m.pic && n.files.some((f) => PICTURE.test(f))))
    if (n.cmd && x.id) return false // (one it has a log for: no command moves it to another)
    return [...n.ws].some((w) => m.w === w || (n.init && m.w.startsWith(w)) || (w.length >= 12 && n.mid && m.w.includes(w)) || (n.text.length >= 20000 && m.w.startsWith(w)))
  }
  // The latest messages in a log that its terminal shows as yours, but for those Bridge AI sent it
  // (when those went in says more: fits).
  async function shown(x, L) {
    // (Nothing was entered in it: what's after its prompt is Codex's own suggestion, not yours.)
    if (x.id !== L.id && !x.w.submittedAt) return new Set()
    if (x.screen === undefined) { try { x.screen = bare(await rt.read(x.a.paneId, 800)).split('\n').filter((l) => MINE.test(l)).map((l) => words(l.replace(MINE, ''))) } catch { x.screen = [] } }
    const at = x.w.submittedAt || 0
    return new Set(L.said.slice(-FEW).filter((m) => m.first && m.t >= x.lower && (!x.id || x.id === L.id || (m.t >= at - 50 && m.t <= at + 10000))
      && !(x.id === L.id ? x.open : x.notes).some((n) => n.ws.has(m.w)) && x.screen.some((l) => l === m.first || (m.first.length === 48 && l.startsWith(m.first)))))
  }
  // Whether a log could be this agent's at all, by when it began. at: the message it was matched by.
  function could(x, L, at = null) {
    if (L.from.has(x.id || x.w.left?.id)) return true
    if (L.began >= (x.has?.last || x.lower) - SLACK) return true
    if (!x.id && L.id === x.w.left?.id) return true // (the /clear wasn't taken: it's still there)
    return at != null && Date.now() - at >= late && x.a.status !== 'working' && x.a.status !== 'blocked' && (!x.id || x.written < at)
  }
  const linked = (x, L) => L.from.has(x.id || x.w.left?.id)
  // Whether a message it was sent says a log is its, by itself. Not one sent while it worked, unless
  // it's a /clear, taken as its turn ended: the log then begins where the one it has stops, and it has
  // finished, or gone on there with the next one sent.
  const sure = (x, L, n) => !n.mid || (n.fresh && !!x.has && L.began >= x.has.last - SLACK && L.began <= x.has.last + 5000 && x.written <= L.began + SLACK
    && (x.a.status !== 'working' || x.open.some((o) => o !== n && !o.fresh && L.said.some((m) => fits(x, o, m)))))
  // Why a log is an agent's: { how, at, has (which of its messages are this agent's), weak (only what
  // was sent to it while it worked) }, or null.
  async function grade(x, L) {
    const notes = x.id === L.id ? x.notes : x.open
    const got = notes.filter((n) => L.said.some((m) => fits(x, n, m)))
    const seen = await shown(x, L)
    if (got.length) return { how: 'sent', at: got.at(-1).in, fresh: got.some((n) => n.fresh), has: new Set([...L.said.filter((m) => got.some((n) => fits(x, n, m))), ...seen]), weak: x.id !== L.id && !seen.size && !linked(x, L) && !got.some((n) => sure(x, L, n)) }
    return seen.size ? { how: 'shown', at: x.w.submittedAt || L.began, has: seen, weak: false } : null
  }
  // Whether a log known only by what was sent to it as it worked is its all the same (above).
  const only = (x, weak) => weak.length === 1 && weak[0].alone && (x.a.status === 'idle' || x.a.status === 'done') && Date.now() - weak[0].g.at >= CALM
    && (!x.id || (weak[0].g.fresh && x.written <= weak[0].L.began + SLACK))
  // Whether what tells a log is this agent's fits another as well: not when it has a message only
  // this one was sent.
  const asWell = (g, other) => !!other && ![...g.has].some((m) => !other.has.has(m))

  // Which session Claude Code says each of these logs' processes is in, for the agents they run under;
  // others: those of its processes running under none of them.
  let recordsAt = 0
  let recordsWere = null
  async function recorded(xs) {
    if (recordsWere && Date.now() - recordsAt < 2000) return recordsWere
    recordsAt = Date.now()
    return (recordsWere = await readRecords(xs))
  }
  async function readRecords(xs) {
    const out = Object.assign(new Map(), { others: new Set() })
    const recs = []
    for (const dir of [path.join(os.homedir(), '.claude', 'sessions'), path.join(homeOf('claude'), 'sessions')]) {
      try { recs.push(...fs.readdirSync(dir).filter((n) => /^\d+\.json$/.test(n)).map((n) => { try { return JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')) } catch { return null } }).filter((r) => r?.pid && r.sessionId)) } catch { /* none */ }
    }
    if (!recs.length || !rt.pidOf || process.platform === 'win32') return out
    const ps = await new Promise((r) => execFile('/bin/ps', ['-A', '-o', 'pid=,ppid='], { timeout: 3000 }, (e, o) => r(e ? '' : String(o))))
    const parent = new Map(ps.split('\n').map((l) => l.trim().split(/\s+/).map(Number)).filter((c) => c.length === 2))
    const panes = new Map(xs.map((x) => [rt.pidOf(x.a.paneId), x.a.paneId]).filter(([p]) => p))
    for (const r of recs) {
      if (!parent.has(Number(r.pid))) continue
      let mine = null
      for (let p = Number(r.pid), i = 0; !mine && parent.has(p) && i < 12; p = parent.get(p), i++) mine = panes.get(p) || null
      if (mine) out.set(mine, r.sessionId); else out.others.add(r.sessionId)
    }
    return out
  }

  async function settleNow(kind, cwd) {
    for (const local of [false, true]) await settleOf(kind, cwd, local)
  }
  async function settleOf(kind, cwd, local) {
    const here = real(cwd)
    // (An agent on a model of this computer's keeps its logs apart: localhome.js.)
    const xs = ((await rt.fleet().catch(() => null))?.agents || []).filter((a) => a.kind === kind && real(a.cwd) === here && isLocal(a.accountId) === local).map(facts)
    for (let turn = 0; turn <= xs.length; turn++) {
      const needy = xs.filter(wants)
      if (!needy.length) return
      const since = Math.min(...needy.map((x) => x.id ? x.open[0]?.in ?? x.w.submittedAt ?? Date.now() : x.lower || x.notes[0]?.in || Date.now())) - 50
      const logs = new Map()
      const passed = new Set() // looked at already
      const near = []
      const blank = [] // when each log with nothing readable in it began
      for (const x of needy) {
        for (const l of logsNear(kind, x.a.cwd, since, x.id || x.w.left?.id, local)) {
          if (passed.has(l.id)) continue
          passed.add(l.id)
          const s = startOf(kind, l.file)
          if (s && needy.some((y) => could(y, { id: l.id, ...s }, input(y)))) near.push({ ...l, x })
        }
      }
      heardRoom(near.length + xs.length)
      for (const { x, ...l } of near) {
        const t = Date.now()
        const h = heardIn(kind, l.file, since)
        if (Date.now() - t > 3) await new Promise((r) => setImmediate(r)) // (many to read the first time: the rest of Bridge AI goes on between)
        if (h?.said.length) logs.set(l.id, { ...l, ...h })
        else if (h && !x.id && linesIn(l.file) >= UNREAD_AFTER) blank.push(h.began)
      }
      let told = false
      let records = null
      for (const x of needy) {
        const mine = []
        const shared = []
        const weak = []
        for (const L of logs.values()) {
          if (L.id === x.id) continue
          const g = await grade(x, L)
          if (!g || !could(x, L, g.at)) continue
          let rival = false
          let also = false // another it could be as weakly
          for (const y of xs) {
            if (y === x) continue
            if (y.id === L.id) { if (y.w.given || asWell(g, await grade(y, L))) { rival = 'has'; break } } else if (wants(y) && could(y, L)) {
              const o = await grade(y, L)
              if (o?.weak && y.id) { also = true; continue }
              if (asWell(g, o)) rival ||= 'may'
              if (o && !asWell(o, g)) { rival = 'has'; break }
            }
          }
          if (g.weak) { if (rival !== 'has') weak.push({ L, g, alone: !rival && !also }) } else if (!rival) mine.push({ L, g })
          else if (rival === 'may') shared.push({ L, g })
        }
        const top = Math.max(...mine.map((c) => c.g.at))
        const best = mine.filter((c) => c.g.at === top)
        let pick = best.length === 1 ? best[0] : null
        if (!pick && (best.length || shared.length || weak.length) && kind === 'claude') {
          records ||= await recorded(xs)
          pick = [...best, ...shared, ...weak].find((c) => c.L.id === records.get(x.a.paneId)) || null
          // (Every other agent it could be is in another of them, by the same record.)
          if (!pick) {
            const left = [...best, ...shared].filter((c) => !xs.some((y) => y !== x && records.get(y.a.paneId) === c.L.id))
            if (left.length === 1 && shared.length + best.length > 1) pick = left[0]
          }
        }
        if (!pick && !best.length && !shared.length && only(x, weak) && !(kind === 'claude' && (records ||= await recorded(xs)).others.has(weak[0].L.id))) pick = weak[0]
        if (!pick && !x.id && x.open.some((n) => !n.fresh) && blank.some((t) => t >= x.lower)) odd.add(x.a.paneId)
        else odd.delete(x.a.paneId)
        if (!pick) { if (shared.length || best.length) unsure.add(x.a.paneId); else unsure.delete(x.a.paneId); continue }
        const { L, g } = pick
        if (whence(x.a).left?.at !== x.w.left?.at) return // (a /clear went in meanwhile: looked for again)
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
    if (!wants(x)) { unsure.delete(a.paneId); odd.delete(a.paneId); return a }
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
    // When the last thing of any kind went in, by Bridge AI (ms).
    lastIn: (a) => facts(a).notes.at(-1)?.in || 0,
    // The last thing said to it that its log should have: { at, there }, null when there's none.
    last: (a) => { const x = facts(a); const n = x.notes.findLast((y) => !y.fresh && (!y.cmd || y.init)); return n ? { at: n.in, opening: !!n.opening, there: !x.open.includes(n) || n.cmd, written: x.written } : null },
    // When the first and the last of the messages its log should have by now, and hasn't, went in
    // (sent while it was free, so not one it takes in at its next step), and when its log was last
    // written to (ms). null: it has them all.
    missing: (a) => { const x = facts(a); const n = x.id && x.file ? x.open.filter((y) => !y.fresh && !y.cmd && !y.mid) : []; return n.length ? { first: n[0].in, last: n.at(-1).in, written: x.written } : null },
  }
}
