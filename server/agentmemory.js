// Project memory as your agents, the Chief of Staff's helpers and bots meet it (3.30.0, lane B:
// BR-298, BR-300, BR-305). The store is projmemory.js; this is who may propose to it and how they're
// told apart, what each agent is shown, and the parts of To Keep that aren't project or role notes.
//
//   - Who's proposing (projmemory.js setCaller): an agent with the agents' key, only to the project
//     of the folder it's in, as unattended work; a chief's helper with its own key (req.byHelper,
//     apiauth.js), only to its role's memory (--to role) or its project's, while it's at work; the
//     Chief of Staff (bin/bridge, Bridge AI's key), a rule only on a turn a person sent, as the
//     runtime saw it (runtime/origin.js), never as the request says; the page, yours.
//   - memory show (GET /api/memory/find?show=1): the project's MEMORY.md, for the folder an agent is
//     in or a helper's project or role. A helper's find answers for its own project or role only.
//   - What a conversation used (GET /api/memory/used?pane=): the notes a helper's opening carried
//     (delegate.js) and the note files the agent itself read, from its own log (transcripts.js
//     usedPaths), as Insights reads those logs.
//   - What each agent already keeps (GET /api/memory/projects/:pid/harness, the page at this computer
//     only): CLAUDE.md, AGENTS.md, GEMINI.md and .kiro/steering/*.md in the project's folder, and
//     Claude Code's own memory for that folder, each file's lines, read-only. Keep in project memory
//     there is the project's Add a note (projmemory.js add), citing the file and line.
//   - Told: the project's view says which agents are told of its memory when they start.
//   - To Keep's other parts: each bot's proposed memory items (botmemory.js reviewAdapter), and the
//     changes to the Chief of Staff's playbook and ledger that you didn't make (the guard, below).
//   - Let your agents use Obsidian (BR-305): Obsidian's own agent skills, from Bridge AI's bundle
//     (server/skills/obsidian, pinned to a commit), copied into Claude Code's and Codex's skills
//     folders only when you press it, shown before they're written, removable from the same place.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { DATA, dataFile, writeFileAtomic, IS_WIN } from './paths.js'
import * as projMemory from './projmemory.js'
import * as origin from './runtime/origin.js'
import { usedPaths, callsSince, turnIn } from './transcripts.js'
import { madeAgain, commandOf } from './madeagain.js'
import { clean } from './meetitems.js'
import { reviewAdapter } from './botmemory.js'
import { plainText, unpaste } from '../shared/plaintext.js'
import { withoutTold } from '../shared/chieftold.js'
import { projectAt } from './agentnote.js'
import { asidesOf } from './chief.js'

const fail = (message, status = 400, code) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) })
let o = {
  cfg: {}, chiefDir: null, you: () => 'the user', fleet: async () => ({ agents: [] }), agentOf: async () => null, computer: () => true,
  bots: () => [], botMemory: null, botsOn: () => false, skillHomes: () => [], vault: () => null, changed: () => {}, startedSince: () => false,
}
export function configure(opts = {}) {
  o = { ...o, ...opts }
  if (loadKept()) origin.useStrays(loadYours().stray, (panes) => { loadYours().stray = panes; saveYours() })
}

// ---------- Who's proposing ----------
// The Chief of Staff's turn, as the guard below has it (turns): the pane of the thread it says it's in
// (BRIDGE_THREAD, bin/bridge), attended only while that's a turn of yours, and no other Chief of Staff
// thread is at work on a turn no person sent (so one can't borrow another's).
async function chiefTurnOf(thread) {
  const f = await o.fleet().catch(() => null)
  const chiefs = (f?.agents || []).filter((a) => a.chief)
  const mate = thread ? chiefs.find((a) => a.thread?.id === String(thread)) : null
  if (!mate) return { attended: false, thread: null }
  // (A line of yours still going in there: whose turn this is, is known once it has.)
  for (let i = 0; i < 40 && going.get(mate.paneId)?.yours; i++) await new Promise((r) => setTimeout(r, 100))
  const others = chiefs.filter((a) => a !== mate && ((a.status === 'working' && !yourTurn(a.paneId)) || othersOn(a.paneId, a)))
  return { attended: yourTurn(mate.paneId) && !others.length, thread: mate.thread?.id || null, pane: mate.paneId }
}
// A helper's scope: its role's memory (to: role) or its project's; never another's.
function helperCaller(h, b) {
  const scope = b.to === 'role' ? (h.role ? `r.${h.role}` : null) : h.project ? `p.${h.project}` : null
  if (!scope) return { refused: b.to === 'role' ? 'This helper\'s role has no memory of its own' : 'This helper isn\'t working on a project, so there\'s no project memory to propose to. Propose how this role\'s work is done with --to role.' }
  if (b.scope && b.scope !== scope) return { refused: 'A helper proposes only to its own role\'s memory or its project\'s' }
  return { scope, by: { kind: 'helper', name: h.role || 'helper', where: h.id, scopes: [scope] }, attended: false }
}
projMemory.setCaller((req, b, was) => {
  if (req.byHelper) return helperCaller(req.byHelper, b)
  if (b?.to === 'role') return { refused: 'Only a Chief of Staff\'s helper has a role\'s memory to propose to' }
  if (req.byAgent) {
    // (The project of the folder it says it's in, found as agentnote.js finds it for what it's told.)
    const where = String(b?.where || '')
    const p = where ? projectAt(where, { make: true }) : null
    if (!p) return { refused: 'This folder isn\'t one of your projects, so there\'s no project memory to propose to' }
    if (b.scope && b.scope !== `p.${p.id}`) return { refused: 'An agent proposes only to the project of the folder it works in' }
    return { scope: `p.${p.id}`, by: { kind: 'agent', name: clean(b?.agent || 'An agent', 40), where, session: clean(b?.session || '', 80) || null, scopes: [`p.${p.id}`] }, attended: false }
  }
  if (projMemory.canKeep(req)) return was(req, b)
  // (Bridge AI's key without the page: the Chief of Staff's bin/bridge. Its turn as the runtime saw it.)
  const r = was(req, b)
  if (r.refused) return r
  return { ...r, by: { ...r.by, thread: req.chiefTurn?.thread || null }, attended: req.chiefTurn?.attended === true }
})

// ---------- Routes (registered before projmemory.js's, which they hand on to) ----------
const KEPT = (scope) => { try { return projMemory.notes(scope).length } catch { return 0 } }
export function routes(app, wrap) {
  // The Chief of Staff's turn, looked up before projmemory.js's route asks for it (callerOf is quick).
  app.post('/api/memory/propose', (req, res, next) => {
    if (req.viaPage || req.byAgent || req.byHelper) return next()
    chiefTurnOf(req.body?.thread).then((t) => { req.chiefTurn = t; next() }, () => { req.chiefTurn = { attended: false }; next() })
  })
  // memory show, for anyone who may find; a helper's find, held to its own project or role.
  app.get('/api/memory/find', (req, res, next) => {
    const show = req.query.show != null
    if (!show && !req.byHelper && !req.byAgent) return next()
    let scope = null
    if (req.byHelper) scope = req.query.to === 'role' ? (req.byHelper.role ? `r.${req.byHelper.role}` : null) : req.byHelper.project ? `p.${req.byHelper.project}` : null
    else if (req.byAgent || req.query.cwd) { const p = projectAt(String(req.query.cwd || '')); scope = p ? `p.${p.id}` : null } else if (req.query.project) {
      const n = String(req.query.project)
      const p = (/^prj_[a-z2-7]{8}$/.test(n) ? projMemory.projectFor({ id: n }) : null) || projMemory.projectFor({ tag: n })
      scope = p ? `p.${p.id}` : null
    }
    if (!show) {
      // (An agent's or a helper's: that one scope, nothing else, each note a line of data.)
      if (!scope) return res.json({ items: [], lines: [], why: 'No project memory here' })
      try {
        const items = projMemory.find(scope, String(req.query.q || ''), Math.min(30, Number(req.query.n) || 10))
        return res.json({ items, lines: items.map(lineOf) })
      } catch (e) { return next(e) }
    }
    if (!scope) return res.json({ index: '', why: 'This folder isn\'t one of the user\'s projects, so there\'s no project memory here.' })
    if (!KEPT(scope)) return res.json({ index: '', why: 'Nothing has been kept in this memory yet.' })
    try { res.json({ index: projMemory.index(scope), scope }) } catch (e) { next(e) }
  })
  // What a conversation used: the note files its agent read, from its own log, noted first.
  app.get('/api/memory/used', (req, res, next) => {
    if (!req.query.pane) return next()
    readUsed(String(req.query.pane)).catch(() => {}).finally(() => next())
  })
  // (Only a person at this computer's own window: projmemory.js personAt, not the cookie alone.)
  const here = (req) => { if (projMemory.personAt(req) !== 'computer' || !o.computer(req)) throw fail('Do this in Bridge AI on your computer', 403, 'window') }
  app.get('/api/memory/projects/:pid/harness', wrap(async (req) => {
    here(req)
    return harness(String(req.params.pid))
  }))
  // Let your agents use Obsidian (BR-305): what would be written, then written, or taken away.
  app.get('/api/memory/obsidian-skills', wrap(() => skillsView()))
  app.post('/api/memory/obsidian-skills', wrap((req) => {
    here(req)
    return installSkills()
  }))
  app.delete('/api/memory/obsidian-skills', wrap((req) => {
    // (Taking them away: from the window here or your phone.)
    projMemory.personAt(req)
    return removeSkills()
  }))
}

// A kept note as one line of data: its type, its title and words quoted, when and where from.
const oneLine = (s, n) => { const a = Array.from(String(s || '').replace(/\s+/g, ' ').trim()); return a.length > n ? `${a.slice(0, n - 1).join('').trimEnd()}…` : a.join('') }
const FROM = { you: 'yours', meeting: 'a meeting', chief: 'Chief of Staff', helper: 'a helper', agent: 'an agent', vault: 'your vault', tidy: 'the nightly tidy', bot: 'a bot' }
const lineOf = (n) => `- [${n.type}] ${JSON.stringify(n.title)}: ${JSON.stringify(oneLine(n.body, 200))} (${String(n.created || '').slice(0, 10)}, ${n.by === 'helper' || n.by === 'agent' || n.by === 'meeting' ? n.by_name || FROM[n.by] : FROM[n.by] || n.by})`

// ---------- What a conversation used ----------
const MEM_FILE = new RegExp(`^${DATA.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\\\/](projects|agents)[\\\\/]([\\w-]{1,40})[\\\\/]memory[\\\\/]([^\\\\/]+\\.md)$`)
async function readUsed(pane) {
  const a = await o.agentOf(pane).catch(() => null)
  if (!a?.sessionId) return
  const { named } = usedPaths({ kind: a.kind, sessionId: a.sessionId, cwd: a.cwd })
  const refs = []
  const byScope = new Map()
  for (const p of named) {
    const m = MEM_FILE.exec(path.resolve(p))
    if (!m || m[3] === 'MEMORY.md') continue
    const scope = `${m[1] === 'projects' ? 'p' : 'r'}.${m[2]}`
    if (!projMemory.parseScope(scope)) continue
    if (!byScope.has(scope)) { try { byScope.set(scope, projMemory.notes(scope)) } catch { byScope.set(scope, []) } }
    const n = byScope.get(scope).find((x) => x.file === m[3])
    if (n) refs.push({ scope, id: n.id })
  }
  if (refs.length) projMemory.noteUsed({ pane }, refs)
}

// ---------- Told when they start ----------
projMemory.addViewPart('told', (project) => {
  if (!KEPT(`p.${project.id}`)) return null
  return { agents: ['Claude Code'], line: 'Told when they start: Claude Code. Others get it in a helper\'s brief.' }
})

// ---------- What each agent already keeps (read-only) ----------
const H_LINES = 200
const H_BYTES = 64 * 1024
const H_FILES = 40
// A file inside a folder, read whole as lines (at most 200 lines and 64 KB), never through a link out.
function readIn(root, file) {
  try {
    const st = fs.lstatSync(file)
    if (!st.isFile() || st.isSymbolicLink()) return null
    const real = fs.realpathSync(file)
    const r = fs.realpathSync(root)
    if (real !== r && !real.startsWith(r + path.sep)) return null
    const fd = fs.openSync(real, 'r')
    const buf = Buffer.alloc(Math.min(st.size, H_BYTES))
    try { fs.readSync(fd, buf, 0, buf.length, 0) } finally { fs.closeSync(fd) }
    const text = buf.toString('utf8').replace(/\r\n?/g, '\n')
    const all = text.split('\n')
    const lines = all.slice(0, H_LINES).map((t, i) => ({ n: i + 1, text: t.slice(0, 2000) }))
    return { lines, cut: all.length > H_LINES || st.size > H_BYTES }
  } catch { return null }
}
const mdIn = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && /\.md$/i.test(e.name)).map((e) => e.name).sort().slice(0, H_FILES) } catch { return [] } }
// Claude Code's own memory folder for a project folder: <config dir>/projects/<the path, / and . as ->/memory.
const ccNames = (dir) => [...new Set([dir.replace(/[\\/.]/g, '-'), dir.replace(/[^a-zA-Z0-9]/g, '-')])]
export function harness(pid) {
  const p = projMemory.projectFor({ id: pid })
  if (!p) throw fail('No such project', 404)
  if (!p.path) return { folder: null, files: [], why: 'This project has no folder yet: link one to see what your agents keep there.' }
  let root
  try { root = fs.realpathSync(p.path) } catch { return { folder: p.path, files: [], why: 'Its folder isn\'t there.' } }
  const files = []
  const add = (base, rel, kind) => { const f = path.join(base, rel); const r = readIn(base, f); if (r) files.push({ path: f, name: rel.split(path.sep).join('/'), kind, ...r }) }
  for (const n of ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md']) add(root, n, n === 'CLAUDE.md' ? 'Claude Code' : n === 'GEMINI.md' ? 'Gemini CLI' : 'Codex and others')
  const steering = path.join(root, '.kiro', 'steering')
  try { if (!fs.lstatSync(path.join(root, '.kiro')).isSymbolicLink() && !fs.lstatSync(steering).isSymbolicLink()) for (const n of mdIn(steering)) add(root, path.join('.kiro', 'steering', n), 'Kiro') } catch { /* none */ }
  // (A folder on the way there that's a link is left alone: nothing is read through a link out.)
  const linkFree = (...dirs) => dirs.every((d) => { try { return !fs.lstatSync(d).isSymbolicLink() } catch { return false } })
  for (const home of o.skillHomes('claude')) {
    for (const name of ccNames(root)) {
      const mem = path.join(home, 'projects', name, 'memory')
      if (!linkFree(path.join(home, 'projects', name), mem)) continue
      for (const n of mdIn(mem)) { const f = path.join(mem, n); const r = readIn(mem, f); if (r && !files.some((x) => x.path === f)) files.push({ path: f, name: `Claude Code's memory/${n}`, kind: 'Claude Code', ...r }) }
    }
  }
  return { folder: root, files: files.slice(0, H_FILES) }
}

// ---------- The Chief of Staff's playbook and ledger ----------
// What a Chief of Staff reads as its own rules (state/playbook.md) and as the work it handed out
// (state/ledger.md) changes only by you, or by it on a turn you sent. Anything else that writes there
// (a turn no person sent, a command it left running, a helper, another agent, a program) becomes a
// proposal in To Keep, shown as a diff, and the Chief doesn't get it until you keep it.
//
// Bridge AI keeps a copy of each file as you last had it (kept.json; in memory while it runs, so a
// change to that file then does nothing) and holds the file against it: at each look at the fleet
// while a Chief is at work or a page is open, whenever To Keep is read, just before any line goes in
// to a Chief, and just before one is started (Claude Code reads the playbook as it starts). A
// difference is:
//   - kept, when it's in the Chief's own calls on a turn a person sent, as its log has them
//     (written: transcripts.js callsSince): its edits made again come to the same text, or every line
//     that's new is one it wrote. Being on such a turn isn't enough, since a helper may write at the
//     same time.
//   - kept, when it's what you did in Bridge AI (yours: saved, restored, renamed or put in the Trash
//     from its own window or a kept phone; a reply undone, back to a text you'd had: undoing).
//   - anything else, which may be yours from an editor: proposed. The text stays in the file while no
//     Chief is at work (so an editor isn't fought over it), and is put back when one is, or is about
//     to be.
// Nothing written there is lost: it's in the proposal first, then the file is put back, moved aside and
// read again as it goes (swap). One that waits is replaced by a later one only when that has all of it,
// each line it added and each it took out; else both wait.
//
// The Chief ticks off a line of the ledger it wrote itself, or adds how it went in one short line, whoever's
// turn it is (ticked): that's kept too. A line of yours it doesn't change, and the playbook is as above.
//
// With no app on this computer (a server started from a terminal, or in Docker) there's no window to
// tell you from a program by. There nothing is put back: what isn't known to be the Chief's or yours
// from Bridge AI's page is listed, and stays in the file until you say.
//
// A turn no person sent is one whose line wasn't a person's, one with no line at all (a command it left
// running finished, Bridge AI started again meanwhile), and what's left of one of yours once its agent is
// told, in the middle of it, that a command from before it is over (transcripts.js turnIn). A turn is over
// when its thread is at rest on its screen and, where its log says when a reply is done (Claude Code's and
// Codex's), in its log too: a terminal made small doesn't show it at work. A person's line in a thread at work on
// one (Send Now, or typed in its terminal) goes in at once and is answered, and doesn't make the rest of
// it theirs: until that Chief is next at rest, what it was sent before may be what it's doing (othersOn).
// It's told so with the line (shared/chieftold.js). Project memory's rules go by the same turns
// (chiefTurnOf).
//
// Keep makes the change you were shown (a proposal is named by what it says, so another text is
// another proposal) onto what the file is now, where that's elsewhere in it; otherwise it says so and
// shows both. Drop lets it go.
const GUARDED = { playbook: 'playbook.md', ledger: 'ledger.md' }
const NAMES = Object.keys(GUARDED)
const PB_DIR = () => dataFile('agents', 'chief', 'proposed')
const KEPT_FILE = () => dataFile('agents', 'chief', 'kept.json')
const WAS_FILE = () => path.join(PB_DIR(), 'kept-before.txt')
const GUARD_MAX = 1024 * 1024
const PB_SHOWN = 100 // of a file's proposals, the oldest this many are listed; the others wait their turn
const SETTLE_MS = Number(process.env.BRIDGE_PLAYBOOK_SETTLE_MS) || 30_000 // a turn never seen at work
const OVER_MS = 4000 // after a turn of yours, for its log to have all of it
const DOUBT_MS = 3000 // on a turn of yours, for its log to show a change
const QUIET_MS = 5000 // a file still being saved, with no Chief at work
const ASIDE_MS = 10_000 // one moved aside, for what had it open to be done saving to it
const EMPTY_MS = 1500 // a file with nothing in it: as one is while it's being saved
const guardFile = (name) => (o.chiefDir ? path.join(o.chiefDir, 'state', GUARDED[name]) : null)
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex')
const lineSha = (l) => sha(String(l).trim())
let kept = null // { playbook, ledger }: each as you last had it
const lost = new Set() // files whose copy is gone (kept.json deleted while Bridge AI was closed)
const own = new Set() // the ledger's lines the Chief wrote itself, by their hashes
const past = Object.fromEntries(NAMES.map((n) => [n, []])) // each text you had, by its hash, the last 50
const turns = new Map() // a Chief of Staff's pane -> its turn: { from: 'person' | 'bridge', page, at, base, seen, over, agent }
const ended = new Map() // the same -> whether its last turn, over now, was yours to its end
const going = new Map() // a pane a line is going in to -> { at: when that began, yours: it's yours, at a Chief of Staff at rest }
const doubt = new Map() // a file changed on a turn of yours, not in its log yet -> since when
const empty = new Map() // a file with nothing in it all at once -> since when
const telling = new Map() // a change put back while a Chief works -> when: said once it's clear it's not the Chief's
const quiet = new Map() // a file changed with no Chief at work -> { text, at }: listed once it stays so
const seenAs = new Map() // a file -> { sig, text }, so it's read again only when it changed
const chiefPanes = new Set()
let undoes = 0 // replies being undone, by you
// No app here to tell you from a program by: only once that's known.
const noApp = () => { try { return o.noApp?.() === true } catch { return false } }
const personHere = (req) => { try { return !!(o.person ? o.person(req) : projMemory.canKeep(req)) } catch { return false } }

// A guarded file's text now: '' when it isn't there, null when it can't be told (not a file, no
// access). One too big to look over is { big: its size }.
function textOf(name, fresh = false) {
  const f = guardFile(name)
  if (!f) return null
  try {
    const st = fs.statSync(f, { bigint: true })
    if (!st.isFile()) return null
    const sig = `${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`
    const had = seenAs.get(name)
    if (!fresh && had?.sig === sig) return had.text
    if (st.size > GUARD_MAX) return { big: Number(st.size) }
    const text = fs.readFileSync(f, 'utf8')
    seenAs.set(name, { sig, text })
    if (text === kept?.[name]) places[name] = realOf(f)
    return text
  } catch (e) { return e.code === 'ENOENT' ? '' : null }
}
// Where each file really was as you last had it: one you keep somewhere else, linked here, is written
// there. A link made since, by whatever changed it, isn't followed: it goes, and what it leads to is
// left alone.
const places = {}
function placeFor(name) {
  const f = guardFile(name)
  if (places[name] && realOf(f) !== places[name]) for (const p of [path.dirname(f), f]) { try { if (fs.lstatSync(p).isSymbolicLink()) fs.unlinkSync(p) } catch { /* not there */ } }
  fs.mkdirSync(path.dirname(f), { recursive: true })
  return realOf(f)
}
// A file made where there's none: false when there's one by now, saved by somebody else.
let puts = 0
function makeFile(at, text, mode = 0o644) {
  const tmp = path.join(path.dirname(at), `.${path.basename(at)}.${process.pid}-${++puts}.tmp`)
  try {
    fs.writeFileSync(tmp, text, { mode, flag: 'wx' })
    try { fs.linkSync(tmp, at); return true } catch (e) {
      if (e.code === 'EEXIST') return false
      try { fs.writeFileSync(at, text, { mode, flag: 'wx' }); return true } catch (e2) { if (e2.code === 'EEXIST') return false; throw e2 } // (a disk with no links)
    }
  } finally { fs.rmSync(tmp, { force: true }) }
}
// A guarded file from what it says (expected) to text, and nothing saved meanwhile lost: it's moved
// aside, what was moved is read, and text goes in its place only if nobody has saved there since. false:
// it said something else, and does again, to be looked at first. What was moved aside is looked at a
// while longer (asides), since what had it open may still be saving to it.
const asides = []
function swap(name, expected, text) {
  const at = placeFor(name)
  const aside = path.join(path.dirname(at), `.${GUARDED[name]}.${process.pid}-${++puts}-${sha(expected).slice(0, 16)}.aside`)
  let st = null
  try { fs.renameSync(at, aside); st = fs.statSync(aside) } catch (e) {
    if (e.code !== 'ENOENT') { // (one that can't be moved, as a file that's open on Windows)
      if (textOf(name, true) !== expected) return false
      writeFileAtomic(at, text)
      return true
    }
  }
  const had = !st ? '' : st.size > GUARD_MAX ? null : fs.readFileSync(aside, 'utf8')
  if (had !== expected) {
    if (!st) return false
    let back = true
    try { fs.linkSync(aside, at) } catch (e) { if (e.code === 'EEXIST') back = false; else if (fs.existsSync(at)) back = false; else { fs.renameSync(aside, at); return false } }
    // (Another saved there since: that's in the file, and this one is offered beside it.)
    if (!back) offer(name, had, aside)
    fs.rmSync(aside, { force: true })
    return false
  }
  const done = makeFile(at, text, st ? st.mode & 0o777 : undefined)
  if (st) {
    asides.push({ name, at: aside, text: had, until: Date.now() + ASIDE_MS })
    for (const ms of [300, 1500, ASIDE_MS + 50]) setTimeout(checkAsides, ms).unref?.()
  }
  return done
}
// What was saved to one that was moved aside, by what still had it open: it waits for you.
function checkAsides() {
  for (const a of [...asides]) {
    const text = bySize(a.at)
    const over = Date.now() >= a.until
    if (typeof text === 'string' ? text.trim() && text !== a.text : text && over) { a.text = text; offer(a.name, text, a.at) }
    if (!over) continue
    asides.splice(asides.indexOf(a), 1)
    try { fs.rmSync(a.at, { force: true }) } catch { /* the next start's */ }
  }
}
// What a file says, null when it's too big to look over ('' when there's none).
const bySize = (at) => { try { return fs.statSync(at).size > GUARD_MAX ? null : fs.readFileSync(at, 'utf8') } catch { return '' } }
// Text saved to a file that isn't the guarded one any more: it waits for you, beside what's in the file.
// text null: too big, so all of it is put aside whole (from).
function offer(name, text, from) {
  if (text === null) {
    const aside = path.join(PB_DIR(), `${name}-${Date.now()}.md`)
    let size = 0
    try { fs.mkdirSync(PB_DIR(), { recursive: true, mode: 0o700 }); fs.copyFileSync(from, aside); size = fs.statSync(aside).size } catch (e) { console.log(`Couldn't put aside a copy of Chief of Staff's ${name}: ${e.message}`); return }
    return tooBigOne(name, size, aside)
  }
  if (text === kept[name] || text === textOf(name, true) || inOrder(name).some((p) => !p.big && p.after === text)) return
  const made = { file: name, before: kept[name], after: text, ...(lost.has(name) ? { gone: true } : {}) }
  const p = { id: idOf(made), at: new Date().toISOString(), ...made, why: 'unknown', live: false, was: [] }
  const had = inOrder(name).filter((q) => !q.live && !q.big && hasAll(q, text))
  p.was = [...new Set(had.flatMap((q) => [...q.was, q.id]))].slice(-200)
  try { pbSave(p) } catch { /* it's held here */ }
  all().set(p.id, p)
  for (const q of had) forgetOne(q)
  if (!noApp()) telling.set(p.id, Date.now())
  o.changed('c.playbook')
}
// One left there as Bridge AI stopped: put back where the file's gone, else what's only in it is offered.
// (Its name says what it said when it was moved, which was looked at then.)
function leftAside() {
  for (const name of NAMES) {
    const at = places[name] || guardFile(name)
    for (const aside of asidesOf(at, GUARDED[name])) {
      if (asides.some((a) => a.at === aside)) continue
      try {
        if (!fs.existsSync(at)) { fs.renameSync(aside, at); continue }
        const text = bySize(aside)
        if (text === null || (text.trim() && !path.basename(aside).includes(sha(text).slice(0, 16)))) offer(name, text, aside)
        fs.rmSync(aside, { force: true })
      } catch (e) { console.log(`Couldn't put away a copy of Chief of Staff's ${name}: ${e.message}`) }
    }
  }
}
const asMade = (name, text) => (o.template?.(name) || []).includes(text) // just as Bridge AI makes it (chief.js)
let keptSig = null // kept.json as it was written here
const sigOf = (f) => { try { const st = fs.statSync(f, { bigint: true }); return `${st.ino}:${st.size}:${st.mtimeNs}` } catch { return null } }
function saveKept() {
  try {
    // (Beside what waits, that there was a copy, should it go: loadKept.)
    fs.mkdirSync(PB_DIR(), { recursive: true, mode: 0o700 })
    writeFileAtomic(KEPT_FILE(), JSON.stringify({ dir: path.resolve(o.chiefDir), at: new Date().toISOString(), ...kept, ...(lost.size ? { lost: [...lost] } : {}), past, places, own: [...own] }), { mode: 0o600 })
    if (!fs.existsSync(WAS_FILE())) fs.writeFileSync(WAS_FILE(), 'Bridge AI has a copy of these files in kept.json, in the folder above.\n', { mode: 0o600 })
    keptSig = sigOf(KEPT_FILE())
  } catch (e) { console.log(`Couldn't keep a copy of Chief of Staff's playbook and ledger: ${e.message}`) }
}
// The copies from last time, for this folder. The first time there are none, and the files are taken as
// they are, as yours: the first start after an update from before there were copies too (3.29 and 3.30's
// betas left the folder of what waits, and no copy). Gone or unreadable since (WAS_FILE says there were
// some): each file is listed whole, to keep, unless it's just as Bridge AI makes it.
function loadKept() {
  if (kept || !o.chiefDir) return !!kept
  let j = null
  let had = fs.existsSync(WAS_FILE())
  try { j = JSON.parse(fs.readFileSync(KEPT_FILE(), 'utf8')); had = true } catch (e) { if (e.code !== 'ENOENT') had = true }
  if (j && typeof j.dir === 'string' && j.dir !== path.resolve(o.chiefDir)) { j = null; had = false } // (another folder, picked by you)
  kept = {}
  for (const name of NAMES) {
    places[name] = typeof j?.places?.[name] === 'string' ? j.places[name] : path.join(realOf(o.chiefDir), 'state', GUARDED[name])
    if (typeof j?.[name] === 'string') {
      kept[name] = j[name]
      if (Array.isArray(j.lost) && j.lost.includes(name)) lost.add(name)
    } else if (had) {
      const now = textOf(name, true)
      if (typeof now === 'string' && (!now.trim() || asMade(name, now))) kept[name] = now
      else { kept[name] = ''; lost.add(name) }
    }
    if (Array.isArray(j?.past?.[name])) past[name] = j.past[name].filter((h) => /^[a-f0-9]{64}$/.test(h)).slice(-50)
  }
  if (Array.isArray(j?.own)) for (const h of j.own.filter((x) => /^[a-f0-9]{64}$/.test(x)).slice(-1000)) own.add(h)
  // (From before that was noted: a hand-off, which names the agent it's with, is the Chief's to write.)
  else for (const l of String(kept.ledger ?? textOf('ledger') ?? '').split('\n')) if (/^\s*[-*+] .*\bw[\w-]*:p\w+/.test(l)) own.add(lineSha(l))
  firstCopies()
  saveKept()
  leftAside()
  return true
}
const firstCopies = () => { for (const name of NAMES) if (kept[name] == null) { const t = textOf(name); if (typeof t === 'string') { kept[name] = t; remember(name) } } }
const remember = (name) => { const h = sha(kept[name]); past[name] = [...past[name].filter((x) => x !== h), h].slice(-50) }
// by: 'chief', what it wrote itself, so which of the ledger's lines are its own; 'tick', what it did to
// those on a turn no person sent (ticked): one of them changed still is, a line set under it isn't.
function accept(name, text, by = null) {
  if (name === 'ledger') {
    if (by) {
      const d = diffLines(kept[name], text).filter((x) => x.text.trim())
      const gone = d.filter((x) => x.op === '-' && own.has(lineSha(x.text))).map((x) => x.text.trim())
      for (const x of d) if (x.op === '+' && (by === 'chief' || gone.some((l) => grows(l, x.text.trim())))) own.add(lineSha(x.text))
    }
    const there = new Set(text.split('\n').map(lineSha))
    for (const h of own) if (!there.has(h)) own.delete(h)
  }
  kept[name] = text
  lost.delete(name)
  doubt.delete(name)
  quiet.delete(name)
  remember(name)
  saveKept()
  // (What waited and is in it now, word for word, isn't a question any more.)
  for (const p of [...all().values()]) if (p.file === name && !p.live && !p.big && inIt(p, text)) forgetOne(p)
}
// A change you made yourself in Bridge AI (personHere): yours, so there's nothing to ask. files: what was
// written, full paths (a folder moved or put in the Trash with one in it, too); was: each file just
// before (asIs), so what was in it already, waiting for you, isn't yours because you saved something
// else there: only what you changed is. text: what you saved, when that's known, so nothing else
// written there in the same moment is taken for yours.
export const asIs = () => (loadKept() ? Object.fromEntries(NAMES.map((name) => [name, textOf(name, true)])) : {})
const realOf = (f) => { try { return fs.realpathSync(f) } catch { const up = path.dirname(path.resolve(f)); return up === path.resolve(f) ? up : path.join(realOf(up), path.basename(f)) } }
const holds = (at, f) => at === f || f.startsWith(at.endsWith(path.sep) ? at : at + path.sep)
const within = (files) => { const at = [].concat(files).filter(Boolean).map(realOf); return NAMES.filter((name) => at.some((a) => holds(a, realOf(guardFile(name))) || holds(a, guardFile(name)))) }
export function yours(req, files, was = {}, { text = null } = {}) {
  if (!personHere(req) || !loadKept()) return
  for (const name of within(files)) {
    const now = textOf(name, true)
    const saved = (typeof text === 'function' ? text() : text) ?? now
    if (typeof saved !== 'string') continue
    const before = typeof was[name] === 'string' ? was[name] : kept[name]
    if (saved === before) continue
    const mine = lost.has(name) ? saved : saidBy(kept[name], before, saved)
    accept(name, mine)
    settle(name, { all: true })
  }
}
// Something done to your files for you, in Bridge AI: fn does it; paths, what it's done to, full paths
// (or what tells them from its answer).
export async function doing(req, paths, fn) {
  const mine = personHere(req) && loadKept()
  const was = mine ? asIs() : {}
  const at = typeof paths === 'function' ? [] : [].concat(paths)
  const names = mine ? within(at) : []
  const r = await fn()
  if (mine) { const after = typeof paths === 'function' ? paths(r) : at; if (names.length || within(after).length) yours(req, [...after, ...names.map(guardFile)], was) }
  return r
}
// A reply undone, or a message sent again in its place, by you: its agent puts its files back as they
// were, which is a text you'd had.
export async function undoing(req, agent, fn) {
  if (!personHere(req) || !isChief(agent?.paneId, agent) || !loadKept()) return fn()
  undoes++
  try { return await fn() } finally { look({ all: true }); undoes-- }
}
// Saved from somewhere Bridge AI can't tell you from a program (a browser tab beside the app): the
// file has it, and it waits. What to say with it, or null.
export function saysWaits(req, files) {
  if (personHere(req) || !req.viaPage || !loadKept()) return null
  const names = within(files)
  if (!names.length) return null
  look({ all: true })
  const w = names.filter((name) => liveOf(name) || [...all().values()].some((p) => p.file === name && Date.now() - Date.parse(p.at) < 5000))
  return w.length ? `Saved, and waiting for you in To Keep: Chief of Staff gets this change to its ${w.join(' and ')} once you keep it, in Bridge AI's own window on ${o.thisName?.() || 'this computer'} or on your phone. From a browser tab, Bridge AI can't tell it was you.` : null
}
// before -> after, made to a file that said at when you had it, line by line: what was in before
// already and not in it (waiting for you) stays out, what you took out goes, what you added is in.
export function saidBy(at, before, after) {
  if (before === at) return after
  const inBefore = [] // each line of before: whether it was in it, and what had been taken out before it
  let gone = []
  for (const d of diffLines(at, before)) { if (d.op === '-') gone.push(d.text); else { inBefore.push({ yours: d.op === ' ', gone }); gone = [] } }
  const out = []
  let i = 0
  for (const d of diffLines(before, after)) {
    if (d.op === '+') { out.push(d.text); continue }
    const b = inBefore[i++]
    out.push(...b.gone)
    if (d.op === ' ' && b.yours) out.push(d.text)
  }
  out.push(...gone)
  return out.join('\n')
}

// What a file says as you last had it: what a backup takes (backup.js), never what still waits for you.
export function asKept(file) {
  const name = NAMES.find((k) => GUARDED[k] === file)
  if (!name || !loadKept()) return null
  look({ all: true })
  return lost.has(name) ? null : kept[name] ?? null
}
// The ones with a change that waits for you, which isn't in what a backup takes: Back Up & Move says so.
export function waiting() {
  if (loadKept()) look({ all: true })
  const files = new Set([...all().values()].map((p) => p.file))
  return NAMES.filter((k) => files.has(k))
}

// ---------- Words of yours, known again ----------
// What goes in to Chief of Staff with your words may be a program's by then, or somebody's that Chief of
// Staff copied, so what's yours is kept (yours.json: hashes, none of it readable there but what came back
// to your message box), and a line is yours alone only while its words are known to be (index.js, origin.js
// withOthers). Held in memory while Bridge AI runs, as the copies above are.
//   wrote: a task's title and what it waits on you for, and an idea, by what it is: as you last wrote it.
//   said: each line that went in to a Chief of Staff as yours. One changed and sent again in its place
//     (Edit in Chat) is yours alone when it's one of these, or went in before Bridge AI kept them (since),
//     when nothing says whose it was. Any other's may be anybody's.
//   back: what came back to your message box and isn't known to be yours (a reply undone, whose message is
//     offered to edit and send again; a program's waiting message changed as it went; words a program had
//     left in Chief of Staff's box): your next line with any of it isn't yours alone, for a day.
//   stray: the panes a program typed in and whose box isn't known to be empty since (origin.js stray).
const YOURS_FILE = () => dataFile('agents', 'chief', 'yours.json')
const WROTE_MAX = 2000
const SAID_MAX = 4000
const BACK_MS = 24 * 60 * 60_000
let ours = null // { wrote: Map (what -> hash), said: Set (hashes), back: [{ pane, text, at }], stray: [pane], since }
function loadYours() {
  if (ours) return ours
  let j = null
  try { j = JSON.parse(fs.readFileSync(YOURS_FILE(), 'utf8')) } catch { /* none yet */ }
  const list = (v) => (Array.isArray(v) ? v : [])
  ours = {
    wrote: new Map(list(j?.wrote).filter((x) => typeof x?.[0] === 'string' && /^[a-f0-9]{64}$/.test(x[1]))),
    said: new Set(list(j?.said).filter((h) => /^[a-f0-9]{32}$/.test(h))),
    back: list(j?.back).filter((x) => typeof x?.text === 'string' && x.at > 0),
    stray: list(j?.stray).filter((p) => typeof p === 'string'),
    since: j?.since > 0 ? j.since : 0,
  }
  if (!ours.since) { ours.since = Date.now(); saveYours() }
  return ours
}
function saveYours() {
  const { wrote, said, back, stray, since } = ours
  while (wrote.size > WROTE_MAX) wrote.delete(wrote.keys().next().value)
  while (said.size > SAID_MAX) said.delete(said.values().next().value)
  try { fs.mkdirSync(path.dirname(YOURS_FILE()), { recursive: true, mode: 0o700 }); writeFileAtomic(YOURS_FILE(), JSON.stringify({ since, wrote: [...wrote], said: [...said], back, stray }), { mode: 0o600 }) } catch (e) { console.log(`Couldn't note which words of Chief of Staff's are yours: ${e.message}`) }
}
// was: what it said before, when it was there: left as it was, it's still whoever's it was, and with any
// of another's words left in it, it isn't yours alone (as a waiting message changed: queue.js edit).
export function youWrote(req, what, text, was = null) {
  if (!origin.mine(origin.whose(req)) || typeof text !== 'string' || text === was) return
  if (was && !isYours(what, was) && origin.keeps(was, text)) return
  const m = loadYours().wrote
  if (m.get(what) === sha(text)) return
  m.delete(what); m.set(what, sha(text))
  saveYours()
}
export const isYours = (what, text) => loadYours().wrote.get(what) === sha(text)
// A line as its agent's log has it and as it went in, alike: without what Chief of Staff is told with it,
// the tags of a paste, its spaces, or its files, which each agent writes its own way. files: what's
// said to be one, which may be any words at all, so it's yours only as one you attached or named. (Characters
// nobody sees are part of it, as an agent reads them.)
const hash = (s) => sha(s).slice(0, 32)
const PICTURE = /\[Image: source: ([^\]\n]+)\]|(?<=\s|^)((?:~|\.{0,2})\/\S+\.(?:png|jpe?g|gif|webp))(?=\s|$)/gi
function lineOfYours(text) {
  const files = []
  const words = withoutTold(unpaste(text)).replace(/<image name=\[Image #\d+\]>|<\/image>|\[Image #\d+\]/g, ' ')
    .replace(/(^|\n)[ \t]*Attached:([^\n]*)/g, (_, pre, list) => { files.push(...list.split(/\s+/)); return pre })
    .replace(PICTURE, (_, source, file) => { files.push(...(source || file).split(/\s+/)); return '' })
  return [hash(words.replace(/\s+/g, '')), ...files.filter(Boolean).map((f) => hash(`file ${f}`))]
}
export const sameLine = (a, b) => lineOfYours(a).join() === lineOfYours(b).join()
// A line that went in to a Chief of Staff, by who it's from, in the ways its log may have it: with the
// characters nobody sees taken out too, as from the start of an agent (shared/plaintext.js).
export function wentIn(pane, from, ...texts) {
  const m = loadYours()
  const n = m.back.length
  if (from === 'quoted') m.back = m.back.filter((x) => x.pane !== String(pane) || !texts.some((t) => origin.keeps(x.text, t)))
  let more = m.back.length !== n
  if (origin.mine(from)) for (const h of texts.filter(Boolean).flatMap((t) => [...new Set([t, plainText(t)])]).flatMap(lineOfYours)) { more ||= !m.said.has(h); m.said.delete(h); m.said.add(h) }
  if (more) saveYours()
}
// at: when it went in, by its log (ms; asked for only when its words don't say).
const isSaid = (text, at) => { const m = loadYours(); if (lineOfYours(text).every((h) => m.said.has(h))) return true; const t = at(); return t > 0 && t < m.since }
// Whether words that aren't known to be yours are in a line of yours: from the message it takes the place of...
export const hasOthers = (was, at, text) => !isSaid(was, at) && origin.keeps(withoutTold(was), text)
// ...from any in its log, taken up again from there (↑ in the message box, one being edited as the page was
// closed, copied): 40 characters of it in a row, or all of one of 20 or more, that no line of yours there
// says too (what Bridge AI puts with a task or an idea is in both). What an address or a path says is
// left out: naming a file it was told of is yours.
const PLACES = /(?:\b[a-z][a-z0-9+.-]*:\/\/|(?<![^\s"'(<`])(?:~|\.{0,2})\/|\b[a-z]:\\)\S+/gi
const wordsOf = (text) => withoutTold(unpaste(plainText(text))).replace(PLACES, ' ').toLowerCase().replace(/\s+/g, ' ').trim()
export function fromLog(messages, text) {
  const now = wordsOf(text)
  if (now.length < 20) return false
  const runs = new Set()
  for (let i = 0; i + 40 <= now.length; i++) runs.add(now.slice(i, i + 40))
  const theirs = new Set(), mine = []
  for (const m of messages) {
    if (m.role !== 'user' || !m.text) continue
    const was = wordsOf(m.text)
    if (isSaid(m.text, () => Date.parse(m.ts) || 0)) mine.push(was)
    else if (was.length >= 20 && was.length < 40) { if (now.includes(was)) theirs.add(was) }
    else for (let i = 0; i + 40 <= was.length; i++) { const run = was.slice(i, i + 40); if (runs.has(run)) theirs.add(run) }
  }
  const yours = theirs.size ? mine.join('\n') : ''
  return [...theirs].some((run) => !yours.includes(run))
}
// ...or from what came back to your message box.
export const cameBack = (pane, text) => loadYours().back.some((x) => x.pane === String(pane) && Date.now() - x.at < BACK_MS && origin.keeps(x.text, text))
export function givenBack(pane, text, at = () => 0) {
  if (!String(text || '').trim() || isSaid(text, at)) return
  const m = loadYours()
  m.back = [...m.back.filter((x) => Date.now() - x.at < BACK_MS), { pane: String(pane), text: withoutTold(text).slice(0, 50_000), at: Date.now() }].slice(-20)
  saveYours()
}

// ---------- Its turns ----------
// (A Chief of Staff's pane: the fleet says so, or it runs in Chief of Staff's own folder.)
const inChiefs = (cwd) => !!o.chiefDir && !!cwd && path.resolve(cwd) === path.resolve(o.chiefDir)
export const isChief = (pane, agent) => !!agent?.chief || chiefPanes.has(pane) || inChiefs(agent?.cwd)
// (Known from then on: what's typed there next says only which pane, and no look at the fleet may have
// come between.)
// (started: just started, by index.js.)
export function seen(pane, agent, { started = false } = {}) { const is = isChief(pane, agent); if (is) started ? chiefPanes.add(String(pane)) : know(String(pane)); return is }
// First seen since Bridge AI started: one started again with it has a box of its own, with nothing in it
// of what a program had typed in the one before (origin.js stray, kept).
function know(pane) {
  if (chiefPanes.has(pane)) return
  chiefPanes.add(pane)
  if (o.startedSince(pane)) origin.unstray(pane, origin.strayed(pane))
}
// (page: your line came from Bridge AI's own page where there's no app, which project memory doesn't
// take as you: origin.js.)
const turnOf = (from, at, agent, page = false) => ({ from, page, at, agent, base: { ...kept }, seen: false, over: null })
const atWork = (from) => [...turns.values()].some((t) => (isYour(t) ? 'person' : 'bridge') === from)
// Whether what's going in now, if anything, is yours alone; and whether a Chief of Staff is on a turn that
// isn't, but for one that was over as your line began to go in.
const goingYours = () => [...going.values()].every((g) => g.yours)
const atOthers = () => [...turns].some(([pane, t]) => !isYour(t) && !(t.over && going.get(pane)?.yours))
// How a turn stands by its agent's own log (transcripts.js turnIn), and whose what it's doing now is: one
// of yours is, until it's told something from before it, or a line no person sent begins to go in (until).
const inLog = (a, at) => { try { return turnIn(a || {}, at, { started: o.startedAt?.(a?.paneId) || 0 }) } catch { return { state: null, others: false } } }
const isYour = (t, a = t.agent) => t.from === 'person' && !t.until && !inLog(a, t.at).others
const yourTurn = (pane) => { const t = turns.get(String(pane)); return !!t && !t.page && isYour(t) }
const isBusy = (a) => a?.status === 'working' || a?.status === 'blocked'
// Whether an agent is still on a turn: at work on its screen, or by its log. Where its log doesn't say, its
// screen does: a turn never seen at work is given SETTLE_MS to begin, and one no person sent isn't over by
// a screen too small to show it at work (short: runtime/builtin.js). (line: when another line of yours
// went in on a turn of yours, which is to begin on that one.)
function stillOn(t, a) {
  if (a?.gone) return false
  if (isBusy(a)) return true
  const since = t.line || t.at
  const { state } = inLog(a, since)
  if (state === 'work' || state === 'end') return state === 'work'
  return (t.from === 'bridge' && !!a?.short) || (!t.seen && Date.now() - since <= SETTLE_MS)
}
// Whether what a Chief of Staff was last at isn't known to be yours, which "Continue" goes on with. With
// nothing seen of that since Bridge AI started, by the last line in its log: last() is { text, at }.
export function wasOthers(pane, last = () => null) {
  const t = turns.get(String(pane))
  const was = t ? isYour(t) : ended.get(String(pane))
  if (was != null) return !was
  const l = last()
  return !!l && (withoutTold(l.text) !== l.text || !isSaid(l.text, () => l.at))
}
// ...and on one that nothing went in for, so far as it's known.
const onItsOwn = (a) => isBusy(a) || (!a?.gone && inLog(a, Infinity).state === 'work')
// Whether a Chief of Staff is still at work on something no person sent, as a line of yours is about to
// go in: on such a turn, or on nothing that went in to it.
function othersOn(pane, agent) {
  if (!isChief(pane, agent)) return false
  const t = turns.get(pane)
  // (On nothing that went in to it: by its terminal, not by a question of Codex's still open, asks.js.)
  if (!t) return onItsOwn({ ...agent, status: agent?.asking?.status || agent?.status })
  const a = agent?.status && agent.sessionId ? agent : { ...t.agent, ...agent, sessionId: agent?.sessionId || t.agent?.sessionId, kind: agent?.kind || t.agent?.kind, cwd: agent?.cwd || t.agent?.cwd }
  return !isYour(t, a) && stillOn(t, a)
}
origin.useTurns((pane, agent) => { try { return !!loadKept() && othersOn(pane, agent) } catch { return false } })
// (Each line says which pane it went to, with that agent, or at a start with its folder: a pane that
// isn't a Chief of Staff's is none of this.)
origin.onBefore((pane, from, agent) => {
  if (!seen(pane, agent) || !loadKept()) return
  look({ hold: true })
  // (Yours, and not 'mid': it's at rest (othersOn, asked just now), so what somebody else sent it is over,
  // whether or not a look at the fleet has seen that yet. What it does from here on is on your line.)
  const yours = origin.mine(from), t = turns.get(pane)
  if (yours && t && !isYour(t, agent?.sessionId ? agent : t.agent)) t.over ||= Date.now()
  // (Not yours: what it does from here on may be on that line, a while before this computer sees that it went.)
  if (!yours && t?.from === 'person') t.until ||= Date.now()
  going.set(pane, { at: Date.now(), yours })
})
// (Before it's known whether there's an app here, a moment after a server starts, that's waited for.)
origin.onStarting(async (cwd) => {
  if (!inChiefs(cwd)) return
  await o.appKnown?.()
  if (loadKept()) look({ hold: true })
})
origin.onSubmit((pane, rec, agent) => {
  if (!seen(pane, agent) || !loadKept()) return
  const was = turns.get(pane)
  const began = going.get(pane)?.at
  going.delete(pane)
  // ('page': yours, as near as can be told where there's no app: origin.js.)
  const from = origin.mine(rec.from) ? 'person' : 'bridge'
  const who = agent?.sessionId ? agent : was?.agent || agent
  // (Yours while it's at work on something no person sent, your answer to what that asks too: the same
  // turn, still not yours.)
  if (rec.from === 'mid' && was?.from === 'bridge') { was.agent = who; was.over = null; return }
  // (Another line of yours, or your answer to what it asks, on a turn of yours at work: the same turn.)
  if (from === 'person' && was && isYour(was, who) && !was.over) { Object.assign(was, { agent: who, page: was.page || rec.from === 'page', line: began || rec.at, seen: false }); return }
  // (From just before it was typed, since what it starts may be in the log by now; but not what a turn
  // no person sent was still doing then, if that one wasn't over.)
  const at = began && (was?.from !== 'bridge' || was.over) && Date.now() - began < 60_000 ? began : rec.at
  turns.set(pane, turnOf(from, at, who, rec.from === 'page'))
})
// Whether there's something to look for: index.js looks at the fleet meanwhile, a page open or not.
export const watching = () => telling.size > 0 || empty.size > 0 || turns.size > 0 || doubt.size > 0 || going.size > 0 || quiet.size > 0
// Each look at the fleet (index.js): a turn is over once its thread is no longer at work (stillOn); a
// thread at work on nothing that went in to it is on a turn no person sent.
export function observe(f) {
  if (!loadKept()) return
  if (keptSig !== sigOf(KEPT_FILE())) saveKept() // (changed or deleted while it runs: written again)
  const chiefs = (f?.agents || []).filter((a) => a.chief)
  for (const a of chiefs) {
    know(a.paneId)
    if (a.restarting) continue
    let t = turns.get(a.paneId)
    if (!t) {
      if (going.has(a.paneId) || !onItsOwn(a)) continue
      t = turnOf('bridge', Date.now(), a)
      turns.set(a.paneId, t)
    }
    t.agent = a
    if (isBusy(a)) t.seen = true
    // (A line of yours is going in, to a Chief of Staff that was done with this one: at work now, it's on
    // yours. Its Enter may be pressed well before this computer sees that it went.)
    // (And with a line that isn't yours tried since, it's not on yours any more.)
    if (t.over && (t.until || (going.get(a.paneId)?.yours && !isYour(t)))) continue
    if (stillOn(t, a)) t.over = null
    else t.over ||= Date.now()
  }
  for (const [pane, g] of going) if (Date.now() - g.at > 10_000) going.delete(pane) // (it didn't go in: it's queued)
  // (Before a turn that's over is let go, so what it was still writing is told by it.)
  look()
  tell()
  for (const [pane, t] of turns) {
    if (!chiefs.some((a) => a.paneId === pane) && Date.now() - t.at > 120_000) t.over ||= Date.now()
    if (t.over && Date.now() - t.over >= OVER_MS) { ended.set(pane, isYour(t)); turns.delete(pane) }
  }
}

// ---------- A change, and whose it is ----------
// hold: a Chief is about to read them (a line, a start): what isn't kept is put back now, and nothing
// is waited for. all: nothing is waited for (To Keep is being read, a backup made).
// ('list': To Keep; a change that may be the Chief's own still gets its moment.)
export function look({ hold = false, all: now = false } = {}) {
  if (!loadKept()) return
  for (const name of NAMES) settle(name, { hold, all: now })
}
function settle(name, { hold = false, all: atOnce = false } = {}, again = 0) {
  const now = textOf(name, hold || atOnce)
  if (now == null) return
  if (kept[name] == null) { if (typeof now === 'string') accept(name, now); return }
  if (typeof now !== 'string') { tooBig(name, now.big, hold); return }
  const live = liveOf(name)
  const from = live ? live.after : kept[name]
  // (Nothing in it at all is how a file is for a moment while it's being saved.)
  if (now.trim() || now === from || !kept[name].trim()) empty.delete(name)
  else {
    if (!empty.has(name)) empty.set(name, Date.now())
    if (!hold && Date.now() - empty.get(name) < EMPTY_MS) return
  }
  const working = hold || going.size > 0 || turns.size > 0
  const back = working && !noApp() && !lost.has(name)
  const tick = name === 'ledger' && !lost.has(name) && atWork('bridge') && now !== from && ticked(from, now)
  let by = null
  if (now === from) {
    doubt.delete(name); quiet.delete(name)
    if (!live || !back) return
  } else if (undoes && past[name].includes(sha(now)) && !lost.has(name)) {
    accept(name, now); letGo(live); return
  } else if (now === kept[name]) {
    // (The change isn't in it any more: whoever took it out, words it added are still yours to say about.)
    doubt.delete(name); quiet.delete(name)
    if (live && hasAll(live, now)) forgetOne(live)
    else letGo(live)
    return
  } else if (!kept[name].trim() && asMade(name, now)) {
    accept(name, now); return // (made again as Bridge AI makes it: chief.js)
  } else if (!lost.has(name) && (by = written(name, from, now) ? 'chief' : tick && written(name, from, now, 'bridge') ? 'tick' : null)) {
    const mine = saidBy(kept[name], from, now)
    accept(name, mine, by)
    if (mine === now) { letGo(live); return }
  } else if (!hold && (!atOnce || atOnce === 'list')) {
    // On a turn of yours (or for a line it ticks off), its log is given a moment to show it, and so is a
    // line of yours still going in, for its turn to be known as yours; with no Chief at work, whoever is
    // saving it is given one to finish.
    if (working && goingYours() && (tick || !atOthers())) {
      if (!doubt.has(name)) doubt.set(name, Date.now())
      if (Date.now() - doubt.get(name) < DOUBT_MS) return
    } else if (!working && !atOnce) {
      if (quiet.get(name)?.text !== now) quiet.set(name, { text: now, at: Date.now() })
      if (Date.now() - quiet.get(name).at < QUIET_MS) return
    }
  }
  doubt.delete(name); quiet.delete(name)
  const p = propose(name, now, live, { back })
  if (!p || !back) return
  // (Changed as this was written: that's looked at first, so nothing is written over unseen.)
  try {
    if (!swap(name, p.after, kept[name])) { if (again < 5) settle(name, { hold, all: atOnce }, again + 1); return }
  } catch (e) {
    console.log(`Couldn't put Chief of Staff's ${name} back: ${e.message}`)
    return
  }
  p.live = false
  if (p.why === 'unknown' && !p.told) telling.set(p.id, Date.now())
  pbSave(p)
}
// An edit put back while a Chief works, said once (index.js tells you, and opens it in To Keep): not one
// the Chief made itself, which its log may show only a moment later, nor another for a file you've been
// told of and haven't looked at yet.
function tell() {
  for (const [id, at] of telling) {
    if (Date.now() - at < DOUBT_MS) continue
    telling.delete(id)
    const p = all().get(id) || [...all().values()].find((x) => x.was.includes(id))
    if (!p || p.told || p.live || p.why !== 'unknown') continue
    if (written(p.file, p.before, p.after, 'bridge')) p.why = 'chief'
    else {
      if (!inOrder(p.file).some((x) => x.told)) try { o.waits?.(p.file) } catch { /* it's in To Keep all the same */ }
      p.told = true
    }
    try { pbSave(p) } catch { /* it's held here */ }
    o.changed('c.playbook')
  }
}
// The Chief's own ledger lines, ticked off or with how it went: each line that's gone is one it wrote
// itself, and is there again with its status (the few words it ends with) changed, or its box ticked, or
// a few words more after it; and under each, one short line of how it went, if it has none yet. (No
// more than that: it's read again as what the Chief handed out. What can't be seen in it is none of this.)
const TICK_MAX = 160 // what's added to a line, or one under it
const LINE_MAX = 400 // a line of the ledger, with all that was added to it
const depth = (s) => /^[ \t]*/.exec(s)[0].replace(/\t/g, '    ').length
function ticked(from, now) {
  const d = diffLines(from, now).filter((x) => x.text.trim())
  const gone = d.filter((x) => x.op === '-').map((x) => x.text.trim())
  const came = d.filter((x) => x.op === '+')
  if (!came.length || came.length > 12 || came.some((x) => seenLine(x.text) !== x.text) || !gone.every((l) => own.has(lineSha(l)))) return false
  const grown = new Set()
  for (const l of gone) {
    const x = came.find((c) => !grown.has(c) && grows(l, c.text.trim()))
    if (!x) return false
    grown.add(x)
  }
  const is = d.filter((x) => x.op !== '-')
  const itsOwn = (x) => grown.has(x) || (x.op === ' ' && own.has(lineSha(x.text)))
  return is.every((x, i) => {
    if (x.op === ' ' || grown.has(x)) return true
    if (x.text.length > TICK_MAX || /^\s*(#|```|~~~)/.test(x.text)) return false
    // (The line it's set in under, the Chief's own, and what else is under that one: nothing but its own.)
    let up = i - 1
    while (up >= 0 && depth(is[up].text) >= depth(x.text)) up--
    if (up < 0 || !itsOwn(is[up])) return false
    for (let k = up + 1; k < is.length && depth(is[k].text) > depth(is[up].text); k++) if (k !== i && !itsOwn(is[k])) return false
    return true
  })
}
function grows(was, is) {
  if (is.length > was.length + TICK_MAX || is.length > Math.max(LINE_MAX, was.length)) return false
  const box = was.replace(/^([-*+] )\[ \]/, '$1[x]')
  if ([was, box].some((w) => is.replace(/^([-*+] )\[X\]/, '$1[x]').startsWith(w))) return true
  const status = /^(.*(?: · |, | \| | [-–—] |: | \())[^·|]{1,40}$/.exec(was)
  return !!status && is.startsWith(status[1])
}
// Whether a Chief wrote this itself, on a turn of yours (or, whose: 'bridge', on one no person sent, what's
// left of one of yours too): from its own calls that name the file.
function written(name, from, now, whose = 'person') {
  for (const t of turns.values()) {
    if (!t.agent?.sessionId || (whose === 'person' ? t.from !== whose : isYour(t))) continue
    let calls = null
    try { calls = callsSince(t.agent, t.at, { all: whose === 'bridge', until: whose === 'person' ? t.until : undefined }) } catch { /* its log can't be read: it can't be told */ }
    calls = (calls || []).filter((c) => c.text.includes(GUARDED[name]))
    if (!calls.length) continue
    // Its changes made again, on the file as it was when your line went in, or as it was last seen. Then
    // what's still different, if anything: each line that's new, one it wrote; each that went, one it
    // said to take out.
    for (const start of new Set([from, t.base[name], kept[name]])) {
      if (start == null) continue
      const made = madeAgain(start, calls, GUARDED[name])
      if (made === now) return true
      if (made != null && saysAll(calls, made, now)) return true
    }
    if (saysAll(calls, from, now)) return true
  }
  return false
}
const saysAll = (calls, from, now) => diffLines(from, now).every((d) => d.op === ' ' || !d.text.trim() || calls.some((c) => hasLine(c, d.op, d.text.trim())))
// Whether a call adds (+) or takes out (-) this line, all of it (part of a longer one isn't it: that
// would let someone else add a rule cut out of one the Chief wrote): a line of what it wrote or
// replaced, or of a patch; in a command, what's between its quotes, up to a \n there, is added.
const OLD_TEXT = new Set(['old_string', 'old_str', 'Target'])
function linesOf(c, op) {
  if (/^\*\*\* (?:Begin Patch|Update File|Add File)/m.test(c.text)) return c.text.split(/\r?\n/).filter((l) => l[0] === op).map((l) => l.slice(1).trim())
  // (What it took out is only what an edit says it replaces: a line it wrote, or one a command names,
  // isn't one it took out.)
  const all = (v, k, old = false) => (typeof v === 'string' ? ((op === '-' ? old : !old) ? v.split(/\r?\n/).map((l) => l.trim()) : []) : v && typeof v === 'object' ? Object.entries(v).flatMap(([n, x]) => all(x, n, old || OLD_TEXT.has(n))) : [])
  return all(c.input, '')
}
function hasLine(c, op, line) {
  if ((c[op] ||= new Set(linesOf(c, op))).has(line)) return true
  const text = op === '+' ? commandOf(c) : null
  if (!text) return false
  for (let i = text.indexOf(line); i >= 0; i = text.indexOf(line, i + 1)) {
    if (/(?:^|[\n'"`]|\\n)[ \t]*$/.test(text.slice(Math.max(0, i - 20), i)) && /^[ \t]*(?:$|[\n'"`]|\\n)/.test(text.slice(i + line.length, i + line.length + 20))) return true
  }
  return false
}

// ---------- What waits for you ----------
// A proposal: { id, file, at, before, after, why, live, was, gone }. Its id is made of what it says
// (idOf), and it's held here while Bridge AI runs, so what you keep is what you were shown whatever
// happens to its file (proposed/<id>.json) meanwhile. live: its text is in the file now. was: the ones
// it took the place of. gone: Bridge AI's copy was gone, so all of the file is asked about.
const PB_ID = /^pb_[a-f0-9]{12,32}$/
const idOf = (p) => `pb_${sha(JSON.stringify([p.file, p.before, p.after, p.big || null, !!p.gone])).slice(0, 32)}`
const pbFile = (id) => path.join(PB_DIR(), `${id}.json`)
const pbSave = (p) => { fs.mkdirSync(PB_DIR(), { recursive: true, mode: 0o700 }); writeFileAtomic(pbFile(p.id), JSON.stringify(p), { mode: 0o600 }) }
function readOne(f) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(PB_DIR(), f), 'utf8'))
    if (!j || typeof j.before !== 'string' || typeof j.after !== 'string') return null
    const p = { file: GUARDED[j.file] ? j.file : 'playbook', at: Number.isNaN(Date.parse(j.at)) ? new Date().toISOString() : j.at, before: j.before, after: j.after, why: j.why === 'chief' || j.why === 'turn' ? 'chief' : 'unknown', live: j.live === true, ...(j.told === true ? { told: true } : {}), was: (Array.isArray(j.was) ? j.was : []).filter((x) => PB_ID.test(x)).slice(-200), ...(j.gone === true ? { gone: true } : {}), ...(j.big > 0 ? { big: Number(j.big), aside: typeof j.aside === 'string' ? j.aside : null } : {}) }
    return { id: idOf(p), ...p }
  } catch { return null }
}
let waits = null // id -> proposal
function all() {
  if (waits) return waits
  waits = new Map()
  let files = []
  try { files = fs.readdirSync(PB_DIR()).filter((f) => f.endsWith('.json') && PB_ID.test(f.slice(0, -5))) } catch { /* none yet */ }
  for (const f of files) {
    const p = readOne(f)
    if (!p) continue
    waits.set(p.id, p)
    // (One from before ids said what's in them, or whose file says something else now: that's what it is.)
    if (`${p.id}.json` !== f) { try { pbSave({ ...p, was: [...p.was, f.slice(0, -5)] }); fs.rmSync(path.join(PB_DIR(), f), { force: true }) } catch { /* as it is */ } }
  }
  return waits
}
const liveOf = (name) => [...all().values()].find((p) => p.file === name && p.live) || null
const inOrder = (name) => [...all().values()].filter((p) => p.file === name).sort((a, b) => String(a.at).localeCompare(String(b.at)))
function forgetOne(p) {
  all().delete(p.id)
  try { fs.rmSync(pbFile(p.id), { force: true }) } catch (e) { console.log(`Couldn't put away a change to Chief of Staff's ${p.file}: ${e.message}`) }
  o.changed('c.playbook')
}
// Its text isn't in the file any more. What it changed still waits for you; with nothing, there's nothing to ask.
function letGo(p) {
  if (!p) return
  if (!diffLines(p.before, p.after).some((d) => d.op !== ' ' && d.text.trim())) return forgetOne(p)
  p.live = false
  try { pbSave(p) } catch { /* it's held here */ }
  o.changed('c.playbook')
}
const inIt = (p, text) => (p.gone ? hasAll(p, text) : changeOnto(p.before, p.after, text) === text)
// Whether a later text has all of this change: each line it added there, whole and as often, each it took
// out gone as far; one that puts the same lines in another order, only when that's the order they're in.
const tally = (text) => { const m = new Map(); for (const l of String(text).split('\n')) if (l.trim()) m.set(l, (m.get(l) || 0) + 1); return m }
function hasAll(p, now) {
  const before = tally(p.before), after = tally(p.after), n = tally(now)
  let same = true
  for (const l of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(l) || 0, b = after.get(l) || 0, c = n.get(l) || 0
    if (a !== b) same = false
    if (b > a ? c < b : b < a && c > b) return false
  }
  const d = diffLines(p.before, p.after).filter((x) => x.op !== ' ' && x.text.trim())
  const moved = d.some((x) => x.op === '-' && d.some((y) => y.op === '+' && y.text === x.text))
  return !same && !moved ? true : inOne(p, now)
}
const inOne = (p, now) => p.before === p.after || changeOnto(p.before, p.after, now) === now
function propose(name, now, live, { back }) {
  const before = kept[name]
  const made = { file: name, before, after: now, ...(lost.has(name) ? { gone: true } : {}) }
  const id = idOf(made)
  const had = all().get(id)
  if (had?.live && !back) return had
  // (Its text changed again since: this one in its place, never the one you were shown. Unless some of
  // what that one added isn't in this: then both wait.)
  const old = live && live.id !== id && hasAll(live, now) ? live : null
  const p = had || { id, at: old?.at || new Date().toISOString(), ...made, why: 'unknown', was: [] }
  if (p.why === 'unknown' && atWork('bridge') && written(name, live?.after ?? before, now, 'bridge')) p.why = 'chief'
  if (old) p.was = [...new Set([...p.was, ...old.was, old.id])].slice(-200)
  if (old?.told) p.told = true
  const waslive = p.live
  p.live = true
  try { pbSave(p) } catch (e) {
    if (waslive == null) delete p.live; else p.live = waslive
    console.log(`Couldn't keep a change to Chief of Staff's ${name} to look over, so it was left in the file: ${e.message}`)
    return null
  }
  all().set(p.id, p)
  if (old) forgetOne(old)
  else if (live && live.id !== p.id) { live.live = false; try { pbSave(live) } catch { /* it's held here */ } }
  o.changed('c.playbook')
  return p
}
// One too big to show: with a Chief about to read it, put aside whole beside the proposals, and the file
// put back; else left where it is. Never kept from here, since it can't be looked over.
function tooBig(name, size, hold) {
  const back = (hold || going.size > 0 || turns.size > 0) && !noApp() && !lost.has(name)
  if (!back && [...all().values()].some((p) => p.file === name && p.big === size && !p.aside)) return
  let aside = null
  if (back) {
    aside = path.join(PB_DIR(), `${name}-${Date.now()}.md`)
    try {
      fs.mkdirSync(PB_DIR(), { recursive: true, mode: 0o700 })
      try { fs.renameSync(guardFile(name), aside) } catch { fs.copyFileSync(guardFile(name), aside) } // (its folder on another disk)
      makeFile(placeFor(name), kept[name])
    } catch (e) { console.log(`Couldn't put Chief of Staff's ${name} back: ${e.message}`); return }
    for (const p of inOrder(name)) if (p.big && !p.aside) forgetOne(p)
  }
  tooBigOne(name, size, aside)
}
function tooBigOne(name, size, aside) {
  const made = { file: name, before: kept[name], after: `${size} ${aside || ''}`, big: size, aside }
  const p = { id: idOf(made), at: new Date().toISOString(), ...made, why: 'unknown', live: false, was: [] }
  try { pbSave(p) } catch { /* it's held here */ }
  all().set(p.id, p)
  o.changed('c.playbook')
}
// A line diff: [{ op: ' ' | '-' | '+', text }], all of it. (What's the same at each end is set aside
// first; a middle too long to compare line by line is all of the old, then all of the new.)
export function diffLines(a, b) {
  const x = String(a).split('\n'), y = String(b).split('\n')
  let s = 0
  while (s < x.length && s < y.length && x[s] === y[s]) s++
  let e = 0
  while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++
  const out = x.slice(0, s).map((text) => ({ op: ' ', text }))
  const p = x.slice(s, x.length - e), q = y.slice(s, y.length - e)
  const m = p.length, n = q.length
  let i = 0, j = 0
  if (m && n && m <= 5000 && n <= 5000 && m * n <= 4_000_000) {
    const L = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1))
    for (let k = m - 1; k >= 0; k--) for (let l = n - 1; l >= 0; l--) L[k][l] = p[k] === q[l] ? L[k + 1][l + 1] + 1 : Math.max(L[k + 1][l], L[k][l + 1])
    while (i < m && j < n) { if (p[i] === q[j]) { out.push({ op: ' ', text: p[i] }); i++; j++ } else if (L[i + 1][j] >= L[i][j + 1]) out.push({ op: '-', text: p[i++] }); else out.push({ op: '+', text: q[j++] }) }
  }
  while (i < m) out.push({ op: '-', text: p[i++] })
  while (j < n) out.push({ op: '+', text: q[j++] })
  for (let k = x.length - e; k < x.length; k++) out.push({ op: ' ', text: x[k] })
  return out
}
// The change from before to after, made to now: null when now has the same lines changed another way.
export function changeOnto(before, after, now) {
  if (now === before) return after
  if (now === after) return now
  const hunks = (to) => {
    const out = []
    let at = 0, h = null
    for (const d of diffLines(before, to)) {
      if (d.op === ' ') { at++; h = null; continue }
      if (!h) out.push(h = { at, del: 0, add: [] })
      if (d.op === '-') { h.del++; at++ } else h.add.push(d.text)
    }
    return out
  }
  const theirs = hunks(now)
  const mine = hunks(after).filter((m) => !theirs.some((t) => t.at === m.at && t.del === m.del && t.add.join('\n') === m.add.join('\n')))
  // (Two additions at the same place are both kept; anything else that meets is a clash.)
  const meets = (a, b) => (a.del && b.del ? a.at < b.at + b.del && b.at < a.at + a.del : a.del ? b.at > a.at && b.at < a.at + a.del : b.del ? a.at > b.at && a.at < b.at + b.del : false)
  if (mine.some((m) => theirs.some((t) => meets(m, t)))) return null
  const lines = before.split('\n')
  const out = []
  const both = [...theirs, ...mine].sort((a, b) => a.at - b.at || a.del - b.del)
  let i = 0
  for (const h of both) {
    while (i < h.at) out.push(lines[i++])
    out.push(...h.add)
    i += h.del
  }
  while (i < lines.length) out.push(lines[i++])
  return out.join('\n')
}
// A line as it's shown: what can't be seen in it, or turns the words around it about, written out.
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0e\ufeff\uffa0\ufff0-\ufffb\u{e0000}-\u{e0fff}]/gu
export const seenLine = (s) => String(s).replace(/\r$/, '').replace(HIDDEN, (c, at, whole) => (c === '\u200d' && /\p{Extended_Pictographic}\ufe0f?$/u.test(whole.slice(0, at)) ? c : `⟨U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}⟩`))
const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`
const pbItem = (p, earlier = []) => {
  const base = {
    scope: 'c.playbook', id: p.id, state: 'proposed', type: p.file === 'ledger' ? null : 'rule', created: p.at, flags: [],
    by: p.why === 'chief' ? 'chief' : 'computer', by_name: p.why === 'chief' ? 'Chief of Staff' : 'this computer',
    scopeName: 'Chief of Staff\'s playbook and ledger', sourceLabel: p.file === 'ledger' ? 'Ledger' : 'Playbook', group: 'playbook',
  }
  if (p.big) return { ...base, big: true, title: `Chief of Staff's ${p.file} was replaced with one too big to show`, body: '', why: `It's ${mb(p.big)}, so it can't be looked over or kept here.${p.aside ? ` Chief of Staff has its ${p.file} as you last had it, and all of this one is in ${p.aside}.` : ''} Put what you want of it in the ${p.file} yourself, then drop this.`, diff: null }
  const d = diffLines(p.before, p.after).map((x) => ({ op: x.op, text: seenLine(x.text) }))
  const changed = d.filter((x) => x.op !== ' ')
  const stays = p.live && noApp()
  return {
    ...base, title: p.gone ? `Chief of Staff's ${p.file}, to look over` : `A change to Chief of Staff's ${p.file}`, body: changed.slice(0, 40).map((x) => `${x.op} ${x.text}`).join('\n'),
    why: p.gone ? `Bridge AI's own copy of the ${p.file} was deleted or damaged while Bridge AI was closed, so it can't tell what changed in it: this is all of it. Chief of Staff works by it as it is. Keep it if it's as you want it, or change it in Bridge AI.`
      : p.why === 'chief' ? 'Chief of Staff wrote it on a turn Bridge AI can\'t tell you sent: a routine, a helper\'s report, a command that finished, a program or a browser tab. ' + (stays ? 'It\'s in the file until you drop it.' : 'It gets it once you keep it.')
        : stays ? 'Bridge AI can\'t tell who made this change: you, in an editor, or an agent or a command on this computer. It\'s in the file, so Chief of Staff works by it unless you drop it.'
          : 'Bridge AI can\'t tell who made this change: you, in an editor, or an agent or a command on this computer. Chief of Staff gets it once you keep it.',
    diff: d,
    // (Each line as it was: one that's another earlier save's too, written on, only once.)
    ...(earlier.length ? { earlier: earlierLines(p, earlier) } : {}),
  }
}
const earlierLines = (p, earlier) => {
  const now = new Set(p.after.split('\n'))
  const all = [...new Set(earlier.flatMap((q) => diffLines(q.before, q.after).filter((x) => x.op === '+' && x.text.trim() && !now.has(x.text)).map((x) => x.text)))]
  return all.filter((l) => !all.some((x) => x !== l && x.startsWith(l))).map(seenLine)
}
// The one you're deciding, as you were shown it.
function deciding(id) {
  look({ all: 'list' })
  const p = all().get(id)
  if (p) return p
  if ([...all().values()].some((x) => x.was.includes(id))) throw fail('It changed again since: look at the newest change', 409, 'changed')
  throw fail('That isn\'t waiting any more', 404)
}
// The file, once you've said: text is what it's to say as you have it; what else is in it and still
// waits stays in it. p: the one decided.
function put(p, text) {
  const name = p.file
  const other = p.live ? null : liveOf(name)
  const file = other ? changeOnto(kept[name], other.after, text) ?? text : text
  const now = textOf(name, true)
  const expected = p.live ? p.after : other ? other.after : kept[name]
  if (now !== expected) throw fail(`The ${name} changed as you pressed that: look at it again`, 409, 'changed')
  if (file !== now && !swap(name, now, file)) throw fail(`The ${name} changed as you pressed that: look at it again`, 409, 'changed')
  forgetOne(p)
  accept(name, text, text !== kept[name] && p.why === 'chief' ? 'chief' : null)
  settle(name, { all: true })
}
// An earlier save of a change that waits, as an editor makes while you type: the later one has all of it,
// or that with a line written on. Both are shown on the later one's card and kept there; dropped there,
// an earlier one that's all whole lines of it is a card of its own again, so a line of yours isn't let
// go with one somebody else added after it (forgetEarlier).
function earlierOf(q) {
  if (q.big || q.gone) return []
  const has = tally(q.after)
  const lines = [...has.keys()]
  return inOrder(q.file).filter((p) => {
    if (p === q || p.big || p.gone || p.live || p.why !== q.why || p.at > q.at) return false
    const d = diffLines(p.before, p.after).filter((x) => x.op !== ' ' && x.text.trim())
    return d.length > 0 && d.every((x) => (x.op === '-' ? !has.has(x.text) : lines.some((l) => l.startsWith(x.text)))) && !(p.after === q.after)
  })
}
const shown = new Map() // a change's id -> the earlier saves that were on its card
// A file's cards, oldest first: [{ p, earlier }].
function cards(name) {
  const ps = inOrder(name)
  const on = new Map() // an earlier save -> the newest that has it
  for (const q of ps) for (const p of earlierOf(q)) on.set(p.id, q.id)
  const top = (id) => { for (let i = 0; i < ps.length && on.has(id); i++) id = on.get(id); return id }
  return ps.filter((p) => !on.has(p.id)).map((p) => ({ p, earlier: ps.filter((x) => x !== p && top(x.id) === p.id) }))
}
function listed() {
  shown.clear()
  return NAMES.flatMap((name) => cards(name).slice(0, PB_SHOWN)).map(({ p, earlier }) => {
    if (earlier.length) shown.set(p.id, earlier.map((x) => x.id))
    return pbItem(p, earlier)
  })
}
function forgetEarlier(q, dropped = false) {
  const now = tally(q.after)
  for (const id of shown.get(q.id) || []) {
    const p = all().get(id)
    if (p && !(dropped && diffLines(p.before, p.after).every((x) => x.op !== '+' || !x.text.trim() || now.has(x.text)))) forgetOne(p)
  }
  shown.delete(q.id)
}
// Who may say yes or no to one (projmemory.js's own rule for memory, or with no app here, its page).
export const mayDecide = (req) => personHere(req)
projMemory.addReviewSource('playbook', {
  may: mayDecide,
  list: () => { look({ all: 'list' }); return listed() },
  more: () => NAMES.reduce((n, name) => n + Math.max(0, cards(name).length - PB_SHOWN), 0),
  keep(scope, id) {
    const p = deciding(id)
    if (p.big) throw fail(`It's too big to look over here, so it can't be kept from here. Put what you want of it in the ${p.file} yourself, then drop this.`, 409, 'big')
    const text = p.gone ? p.after : changeOnto(p.before, p.after, kept[p.file])
    if (text == null) throw Object.assign(fail(`The ${p.file} has changed since this was made: look at both, and change the ${p.file} yourself if you still want this`, 409, 'changed'), { data: { now: kept[p.file], proposed: p.after } })
    const said = pbItem(p)
    put(p, text)
    forgetEarlier(p)
    return { note: { ...said, state: 'kept' } }
  },
  edit() { throw fail('Change the file itself in Chief of Staff\'s folder') },
  drop(scope, id) {
    const p = deciding(id)
    if (p.gone) throw fail(`There's no earlier copy of the ${p.file} to go back to. Keep it as it is, or change it in Bridge AI: Files, in Chief of Staff's folder.`, 409, 'gone')
    if (p.live) put(p, kept[p.file])
    else forgetOne(p)
    forgetEarlier(p, true)
    return { dropped: true }
  },
})

// ---------- Bots' memory in To Keep ----------
let botsAdded = false
export function useBots({ bots, memory, on, you, drop, may }) {
  if (botsAdded) return
  botsAdded = true
  projMemory.addReviewSource('bot', { ...reviewAdapter({ bots, memory, on, you, drop }), ...(may ? { may } : {}) })
}

// ---------- Let your agents use Obsidian (BR-305) ----------
const BUNDLE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'skills', 'obsidian')
const SKILLS_FILE = () => dataFile('obsidian-skills.json')
const gitSha = (buf) => crypto.createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${buf.length}\0`), buf])).digest('hex')
// The bundle as pinned: { commit, date, repo, skills: [{ name, files: [rel] }] }, or null when it
// doesn't match its pin (a file changed, gone or added).
export function bundle() {
  let pin
  try { pin = JSON.parse(fs.readFileSync(path.join(BUNDLE, 'PIN.json'), 'utf8')) } catch { return null }
  const files = Object.keys(pin.files || {})
  for (const rel of files) { try { if (gitSha(fs.readFileSync(path.join(BUNDLE, rel))) !== pin.files[rel]) return null } catch { return null } }
  const skills = new Map()
  for (const rel of files) { const m = /^skills\/([a-z0-9-]+)\/(.+)$/.exec(rel); if (!m) continue; if (!skills.has(m[1])) skills.set(m[1], []); skills.get(m[1]).push(m[2]) }
  return { commit: pin.commit, date: pin.date, repo: pin.repo, skills: [...skills].map(([name, list]) => ({ name, files: list.sort() })) }
}
const LABEL = { claude: 'Claude Code', codex: 'Codex' }
// Where each agent reads skills: its usual config folder's skills/ (added accounts share it).
const targets = () => ['claude', 'codex'].flatMap((kind) => o.skillHomes(kind).slice(0, 1).map((home) => ({ kind, label: LABEL[kind], dir: path.join(home, 'skills') })))
const readRecord = () => { try { return JSON.parse(fs.readFileSync(SKILLS_FILE(), 'utf8')) } catch { return { installed: [] } } }
const sameFile = (f, sha) => { try { return gitSha(fs.readFileSync(f)) === sha } catch { return false } }
export function skillsView() {
  const v = o.vault()
  const b = bundle()
  const rec = readRecord()
  const pin = (() => { try { return JSON.parse(fs.readFileSync(path.join(BUNDLE, 'PIN.json'), 'utf8')) } catch { return { files: {} } } })()
  const where = targets().map((t) => {
    const mine = (rec.installed || []).find((x) => x.dir === t.dir)
    const skills = (b?.skills || []).map((s) => {
      const d = path.join(t.dir, s.name)
      const ours = !!mine?.skills?.includes(s.name)
      const there = fs.existsSync(d)
      return { name: s.name, path: d, files: s.files.map((f) => path.join(d, f)), state: ours ? 'installed' : there ? 'yours' : 'new', current: ours && s.files.every((f) => sameFile(path.join(d, f), pin.files[`skills/${s.name}/${f}`])) }
    })
    return { kind: t.kind, label: t.label, dir: t.dir, skills }
  })
  return {
    vault: v?.vault || null, offered: !!v?.vault, bundle: b ? { commit: b.commit, date: b.date, repo: b.repo } : null,
    problem: b ? null : 'Bridge AI\'s copy of Obsidian\'s skills doesn\'t match what it was made from, so it isn\'t offered. Reinstall Bridge AI.',
    installed: where.some((t) => t.skills.some((s) => s.state === 'installed')), where,
  }
}
function installSkills() {
  if (!o.vault()?.vault) throw fail('Link your Obsidian vault first: Bridge AI Sync for Obsidian, in Settings')
  const b = bundle()
  if (!b) throw fail('Bridge AI\'s copy of Obsidian\'s skills doesn\'t match what it was made from. Reinstall Bridge AI.', 409)
  const rec = readRecord()
  const out = []
  for (const t of targets()) {
    const had = (rec.installed || []).find((x) => x.dir === t.dir) || { kind: t.kind, dir: t.dir, skills: [] }
    const wrote = [], left = []
    for (const s of b.skills) {
      const d = path.join(t.dir, s.name)
      // (One of yours by that name is left as it is; so is one that's become a link.)
      let link = false
      try { link = fs.lstatSync(d).isSymbolicLink() } catch { /* not there */ }
      if (link || (fs.existsSync(d) && !had.skills.includes(s.name))) { left.push(s.name); continue }
      try { if (fs.lstatSync(t.dir).isSymbolicLink() && !fs.existsSync(t.dir)) throw new Error('its skills folder leads nowhere') } catch (e) { if (e.code !== 'ENOENT') throw e }
      for (const f of s.files) {
        const to = path.join(d, f)
        fs.mkdirSync(path.dirname(to), { recursive: true })
        fs.copyFileSync(path.join(BUNDLE, 'skills', s.name, f), to)
      }
      wrote.push(s.name)
    }
    had.skills = [...new Set([...had.skills, ...wrote])]
    rec.installed = [...(rec.installed || []).filter((x) => x.dir !== t.dir), had]
    out.push({ kind: t.kind, label: t.label, dir: t.dir, wrote, left })
  }
  rec.commit = b.commit
  rec.at = new Date().toISOString()
  writeFileAtomic(SKILLS_FILE(), JSON.stringify(rec, null, 2), { mode: 0o600 })
  return { ...skillsView(), done: out }
}
// Taken away: only what Bridge AI wrote, as it wrote it; a skill changed since is left, and said.
function removeSkills() {
  const rec = readRecord()
  let pin = { files: {} }
  try { pin = JSON.parse(fs.readFileSync(path.join(BUNDLE, 'PIN.json'), 'utf8')) } catch { /* none */ }
  const out = []
  for (const t of rec.installed || []) {
    const removed = [], left = []
    for (const name of t.skills || []) {
      if (!/^[a-z0-9-]+$/.test(name)) continue
      const d = path.join(t.dir, name)
      const ours = Object.keys(pin.files).filter((k) => k.startsWith(`skills/${name}/`))
      let extra = []
      try { extra = listAll(d).filter((f) => !ours.includes(`skills/${name}/${f}`)) } catch { /* gone */ }
      if (!fs.existsSync(d)) { removed.push(name); continue }
      if (extra.length || !ours.every((k) => sameFile(path.join(d, k.slice(`skills/${name}/`.length)), pin.files[k]))) { left.push(name); continue }
      fs.rmSync(d, { recursive: true, force: true })
      removed.push(name)
    }
    out.push({ kind: t.kind, dir: t.dir, removed, left })
  }
  writeFileAtomic(SKILLS_FILE(), JSON.stringify({ installed: out.filter((x) => x.left.length).map((x) => ({ kind: x.kind, dir: x.dir, skills: x.left })) }, null, 2), { mode: 0o600 })
  return { ...skillsView(), removed: out }
}
function listAll(dir, base = '') {
  const out = []
  for (const e of fs.readdirSync(path.join(dir, base), { withFileTypes: true })) {
    const rel = base ? `${base}/${e.name}` : e.name
    if (e.isDirectory()) out.push(...listAll(dir, rel)); else out.push(rel)
  }
  return out
}
export const _test = { chiefTurnOf, IS_WIN }

// ---------- About You, as shared with your agents (BR-326, the security review's 5b) ----------
// While Share with your agents is on (memory.shareAboutYou), agents get only what you approved: About
// You as it was the moment sharing was turned on (your own words if you saved some, else the draft
// Bridge AI made from your meetings and dictations), or what you saved since in Bridge AI's own
// window or from your phone. When the draft changes after that (a meeting adds to it), the change
// waits in To Keep (c.about) as a diff, and agents keep the copy you approved until you keep it.
// Dropped, that same change isn't asked again; a later one is. Turned off, the copy goes; turned on
// again, a fresh one is taken. Kept in about-you-shared.json, readable by you only.
// o.shareAbout(): sharing is on; o.persona(): About You's text as it is now.
const ABOUT_FILE = () => dataFile('about-you-shared.json')
const hashOf = (t) => crypto.createHash('sha256').update(String(t)).digest('hex').slice(0, 16)
const readAbout = () => { try { const j = JSON.parse(fs.readFileSync(ABOUT_FILE(), 'utf8')); return j && typeof j.text === 'string' ? j : null } catch { return null } }
const saveAbout = (j) => writeFileAtomic(ABOUT_FILE(), JSON.stringify(j, null, 2), { mode: 0o600 })
const persona = () => { try { return String(o.persona?.() || '').trim() } catch { return '' } }
const shareOn = () => { try { return o.shareAbout?.() === true } catch { return false } }
// The copy agents get, taken when sharing is on and there's none; gone when it's off.
function aboutSync() {
  // (Not yet told how to tell: nothing shared, nothing changed. A copy from before a restart stays.)
  if (typeof o.shareAbout !== 'function' || typeof o.persona !== 'function') return null
  let j = readAbout()
  if (!shareOn()) { if (j) { try { fs.rmSync(ABOUT_FILE(), { force: true }) } catch { /* gone */ } o.changed('c.about') } return null }
  if (!j) { j = { text: persona(), at: new Date().toISOString(), by: 'on', proposal: null, declined: null }; saveAbout(j) }
  return j
}
// A change to About You since the copy was approved: one proposal, the newest; none when it's the same
// again, or the one you dropped.
function aboutCheck() {
  const j = aboutSync()
  if (!j) return null
  const now = persona()
  const want = now === j.text || hashOf(now) === j.declined ? null : now
  if ((j.proposal?.after ?? null) !== want) {
    j.proposal = want == null ? null : { id: `ay_${crypto.randomBytes(6).toString('hex')}`, at: new Date().toISOString(), after: want }
    saveAbout(j)
    o.changed('c.about')
  }
  return j
}
// What agents are given (agentnote.js about()): the approved copy, or nothing while sharing is off.
export function aboutShared() { const j = aboutCheck(); return j ? j.text : '' }
// You changed About You in Bridge AI's own window or from your phone (index.js, POST /api/memory/about,
// which takes words while shared only from there): that's what's shared now.
export function aboutApprove(by = 'you') {
  const j = aboutSync()
  if (!j) return
  saveAbout({ ...j, text: persona(), at: new Date().toISOString(), by, proposal: null, declined: null })
  o.changed('c.about')
  o.agentFiles?.()
}
const aboutItem = (j) => ({
  scope: 'c.about', id: j.proposal.id, state: 'proposed', type: null, title: 'About You changed since you shared it',
  body: j.proposal.after, diff: diffLines(j.text, j.proposal.after), by: 'meeting', by_name: 'About You', created: j.proposal.at, flags: [],
  why: 'Bridge AI\'s draft of About You changed after you shared it with your agents. They keep getting what you approved until you keep this.',
  scopeName: 'About You', sourceLabel: 'Shared with your agents', group: 'about',
})
projMemory.addReviewSource('about', {
  list: () => { const j = aboutCheck(); return j?.proposal ? [aboutItem(j)] : [] },
  keep(scope, id) {
    const j = aboutCheck()
    if (!j?.proposal) throw fail('That isn\'t waiting any more', 404)
    if (j.proposal.id !== id) throw Object.assign(fail('About You has changed again since: look at the newest change', 409, 'changed'), { data: { now: j.proposal.after } })
    const kept = aboutItem(j)
    saveAbout({ ...j, text: j.proposal.after, at: new Date().toISOString(), by: 'kept', proposal: null, declined: null })
    o.changed('c.about')
    o.agentFiles?.()
    return { note: { ...kept, state: 'kept' } }
  },
  edit() { throw fail('Change About You itself, in Memory › About You') },
  drop(scope, id) {
    const j = aboutCheck()
    if (!j?.proposal || j.proposal.id !== id) throw fail('That isn\'t waiting any more', 404)
    saveAbout({ ...j, proposal: null, declined: hashOf(j.proposal.after) })
    o.changed('c.about')
    return { dropped: true }
  },
})
