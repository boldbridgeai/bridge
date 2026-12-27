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
import { usedPaths, callsSince } from './transcripts.js'
import { clean } from './meetitems.js'
import { reviewAdapter } from './botmemory.js'
import { projectAt } from './agentnote.js'

const fail = (message, status = 400, code) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) })
let o = {
  cfg: {}, chiefDir: null, you: () => 'the user', fleet: async () => ({ agents: [] }), agentOf: async () => null, computer: () => true,
  bots: () => [], botMemory: null, botsOn: () => false, skillHomes: () => [], vault: () => null, changed: () => {},
}
export function configure(opts = {}) { o = { ...o, ...opts }; loadKept() }

// ---------- Who's proposing ----------
// The Chief of Staff's turn, from the runtime: the pane of the thread it says it's in (BRIDGE_THREAD,
// bin/bridge), attended only when the last line that went in there came from a person, and no other
// Chief of Staff thread is at work on a turn no person sent (so one can't borrow another's).
async function chiefTurnOf(thread) {
  const f = await o.fleet().catch(() => null)
  const chiefs = (f?.agents || []).filter((a) => a.chief)
  const mate = thread ? chiefs.find((a) => a.thread?.id === String(thread)) : null
  if (!mate) return { attended: false, thread: null }
  const others = chiefs.filter((a) => a !== mate && a.status === 'working' && !origin.attended(a.paneId))
  return { attended: origin.attended(mate.paneId) && !others.length, thread: mate.thread?.id || null, pane: mate.paneId }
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
  app.get('/api/memory/playbook/:id', wrap((req) => playbookProposal(String(req.params.id))))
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
//     (written: transcripts.js callsSince): every line that changed, or its edits made again come to
//     the same text. Being on such a turn isn't enough, since a helper may write at the same time.
//   - on a turn no person sent: put back once no such turn is at work, and proposed.
//   - anything else, which may be yours from an editor: proposed, and the text stays in the file while
//     no Chief is at work (so an editor isn't fought over it); put back when one is, or is about to be.
// Nothing written there is lost: it's in the proposal first, then the file is put back.
//
// A turn no person sent is one whose line wasn't a person's, and one with no line at all (a command
// it left running finished, Bridge AI started again meanwhile). A person's line in a thread at work on
// one makes the rest of it theirs: what changed until then is proposed first.
//
// Keep makes the change (onto what the file is now, where that's elsewhere in it; otherwise it says
// so and shows both); Drop lets it go. A proposal whose text changed again is another one, so what
// you keep is what you were shown.
const GUARDED = { playbook: 'playbook.md', ledger: 'ledger.md' }
const PB_DIR = () => dataFile('agents', 'chief', 'proposed')
const KEPT_FILE = () => dataFile('agents', 'chief', 'kept.json')
const GUARD_MAX = 1024 * 1024
const PB_MOST = 100 // proposals a file may have waiting: past it, the newest takes the next one's text
const SETTLE_MS = Number(process.env.BRIDGE_PLAYBOOK_SETTLE_MS) || 30_000 // a turn never seen at work
const OVER_MS = 4000 // after a turn of yours, for its log to have all of it
const DOUBT_MS = 5000 // on a turn of yours, for its log to show a change
const guardFile = (name) => (o.chiefDir ? path.join(o.chiefDir, 'state', GUARDED[name]) : null)
let kept = null // { playbook, ledger }: each as you last had it
const turns = new Map() // a Chief of Staff's pane -> its turn: { from: 'person' | 'bridge', at, base, seen, asking, over, agent }
const going = new Map() // a pane a line is going in to -> when that began
const doubt = new Map() // a file changed on a turn of yours, not in its log yet -> since when
const seenAs = new Map() // a file -> { sig, text }, so it's read again only when it changed
let inFile = null // a file -> the text of its proposal that's still in it (live)
const chiefPanes = new Set()

// A guarded file's text now: '' when it isn't there, null when it can't be told (not a file, no
// access). One too big to compare is kept whole beside the proposals, and its beginning in its place.
function textOf(name, fresh = false) {
  const f = guardFile(name)
  if (!f) return null
  try {
    const st = fs.statSync(f, { bigint: true })
    if (!st.isFile()) return null
    const sig = `${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`
    const had = seenAs.get(name)
    if (!fresh && had?.sig === sig) return had.text
    if (st.size > GUARD_MAX) {
      fs.mkdirSync(PB_DIR(), { recursive: true, mode: 0o700 })
      const aside = path.join(PB_DIR(), `${name}-${Date.now()}.md`)
      const buf = Buffer.alloc(GUARD_MAX - 1000)
      const fd = fs.openSync(f, 'r')
      try { fs.readSync(fd, buf, 0, buf.length, 0) } finally { fs.closeSync(fd) }
      try { fs.renameSync(f, aside) } catch { fs.copyFileSync(f, aside) } // (its folder on another disk)
      const text = `${buf.toString('utf8').replace(/[^\n]*$/, '')}\n(Too big to show whole: all of it is in ${aside})\n`
      fs.writeFileSync(f, text)
      return text
    }
    const text = fs.readFileSync(f, 'utf8')
    seenAs.set(name, { sig, text })
    return text
  } catch (e) { return e.code === 'ENOENT' ? '' : null }
}
function saveKept() {
  try {
    fs.mkdirSync(path.dirname(KEPT_FILE()), { recursive: true, mode: 0o700 })
    writeFileAtomic(KEPT_FILE(), JSON.stringify({ dir: path.resolve(o.chiefDir), at: new Date().toISOString(), ...kept }), { mode: 0o600 })
  } catch (e) { console.log(`Couldn't keep a copy of Chief of Staff's playbook and ledger: ${e.message}`) }
}
// The copies from last time, for this folder. (The first time there are none: the files as they are.)
function loadKept() {
  if (kept || !o.chiefDir) return !!kept
  let j = null
  try { j = JSON.parse(fs.readFileSync(KEPT_FILE(), 'utf8')) } catch { /* none yet */ }
  if (j?.dir !== path.resolve(o.chiefDir)) j = null
  kept = {}
  for (const name of Object.keys(GUARDED)) if (typeof j?.[name] === 'string') kept[name] = j[name]
  if (Object.keys(kept).length < Object.keys(GUARDED).length) { firstCopies(); saveKept() }
  return true
}
const firstCopies = () => { for (const name of Object.keys(GUARDED)) if (kept[name] == null) { const t = textOf(name); if (t != null) kept[name] = t } }
function accept(name, text) {
  kept[name] = text
  doubt.delete(name)
  saveKept()
}
// A change you made yourself in Bridge AI (its own window or a kept phone: Files, Studio, a backup you
// brought in): yours, so there's nothing to ask. files: what was written, full paths; was: each file
// just before (asIs), so what was in it already, waiting for you, isn't yours because you saved
// something else there: only what you changed is.
export const asIs = () => (loadKept() ? Object.fromEntries(Object.keys(GUARDED).map((name) => [name, textOf(name, true)])) : {})
export function yours(req, files, was = {}) {
  if (!projMemory.canKeep(req) || !loadKept()) return
  const real = (f) => { try { return fs.realpathSync(f) } catch { return path.resolve(f) } }
  const wrote = new Set([].concat(files).map(real))
  for (const name of Object.keys(GUARDED)) {
    if (!wrote.has(real(guardFile(name)))) continue
    const text = textOf(name, true)
    if (text == null || text === kept[name]) continue
    const before = was[name] ?? kept[name]
    const mine = before === kept[name] ? text : text === before ? kept[name] : changeOnto(before, text, kept[name]) ?? text
    if (mine !== kept[name]) accept(name, mine)
    if (mine === text) dropLive(name)
    else look()
  }
}

// What a file says as you last had it: what a backup takes (backup.js), never what still waits for you.
export function asKept(file) {
  const name = Object.keys(GUARDED).find((k) => GUARDED[k] === file)
  if (!name || !loadKept()) return null
  look()
  return kept[name] ?? null
}
// The ones with a change that waits for you, which isn't in what a backup takes: Back Up & Move says so.
export function waiting() {
  if (loadKept()) look()
  const files = new Set(pbList().map((p) => p.file))
  return Object.keys(GUARDED).filter((k) => files.has(k))
}

// ---------- Its turns ----------
// (A Chief of Staff's pane: the fleet says so, or it runs in Chief of Staff's own folder.)
const inChiefs = (cwd) => !!o.chiefDir && !!cwd && path.resolve(cwd) === path.resolve(o.chiefDir)
const isChief = (pane, agent) => !!agent?.chief || chiefPanes.has(pane) || inChiefs(agent?.cwd)
const turnOf = (from, at, agent) => ({ from, at, agent, base: { ...kept }, seen: false, asking: false, over: null })
const atWork = (from) => [...turns.values()].some((t) => t.from === from)
// (Each line says which pane it went to, with that agent, or at a start with its folder: a pane that
// isn't a Chief of Staff's is none of this.)
origin.onBefore((pane, from, agent) => {
  if (!isChief(pane, agent) || !loadKept()) return
  look({ hold: true })
  going.set(pane, Date.now())
})
origin.onStarting((cwd) => { if (inChiefs(cwd) && loadKept()) look({ hold: true }) })
origin.onSubmit((pane, rec, agent) => {
  if (!isChief(pane, agent) || !loadKept()) return
  const was = turns.get(pane)
  const began = going.get(pane)
  going.delete(pane)
  const from = rec.from === 'person' ? 'person' : 'bridge'
  // (Your answer in its terminal to what a turn no person sent asks doesn't make that turn yours.)
  if (from === 'person' && !agent && was?.from === 'bridge' && was.asking) return
  const who = agent?.sessionId ? agent : was?.agent || agent
  // (Another line of yours, or your answer to what it asks, on a turn of yours at work: the same turn.)
  if (from === 'person' && was?.from === 'person' && !was.over) { was.agent = who; return }
  // (From just before it was typed, since what it starts may be in the log by now; but not what a turn
  // no person sent was still doing then.)
  const at = began && was?.from !== 'bridge' && Date.now() - began < 60_000 ? began : rec.at
  turns.set(pane, turnOf(from, at, who))
})
// Whether there's something to look for: index.js looks at the fleet meanwhile, a page open or not.
export const watching = () => turns.size > 0 || doubt.size > 0 || going.size > 0
// Each look at the fleet (index.js): a turn is over once its thread is no longer at work; a thread
// at work on nothing that went in to it is on a turn no person sent.
export function observe(f) {
  if (!loadKept()) return
  const chiefs = (f?.agents || []).filter((a) => a.chief)
  for (const a of chiefs) {
    chiefPanes.add(a.paneId)
    if (a.restarting) continue
    const busy = a.status === 'working' || a.status === 'blocked'
    let t = turns.get(a.paneId)
    if (!t) {
      if (!busy || going.has(a.paneId)) continue
      t = turnOf('bridge', Date.now(), a)
      turns.set(a.paneId, t)
    }
    t.agent = a
    t.asking = a.status === 'blocked'
    if (busy) { t.seen = true; t.over = null } else if (t.seen || Date.now() - t.at > SETTLE_MS) t.over ||= Date.now()
  }
  for (const [pane, at] of going) if (Date.now() - at > 10_000) going.delete(pane) // (it didn't go in: it's queued)
  let ended = false
  for (const [pane, t] of turns) {
    if (!chiefs.some((a) => a.paneId === pane) && Date.now() - t.at > 120_000) t.over ||= Date.now()
    if (!t.over || (t.from === 'person' && Date.now() - t.over < OVER_MS)) continue
    turns.delete(pane)
    if (t.from !== 'person') ended = true
  }
  look({ ended: ended && !atWork('bridge') })
}

// ---------- A change, and whose it is ----------
// hold: a Chief is about to read them (a line, a start) or you're deciding one: what isn't kept is put
// back now. ended: the last turn no person sent has just ended.
export function look({ hold = false, ended = false } = {}) {
  if (!loadKept()) return
  for (const name of Object.keys(GUARDED)) {
    const now = textOf(name, hold)
    if (now == null) continue
    if (kept[name] == null) { accept(name, now); continue }
    if (now === kept[name]) { doubt.delete(name); dropLive(name); continue }
    if (written(name, now)) { accept(name, now); dropLive(name); continue }
    if (!hold && !ended) {
      if (going.size || atWork('bridge')) continue // (settled once it's in, or over)
      if (atWork('person')) {
        if (!doubt.has(name)) doubt.set(name, Date.now())
        if (Date.now() - doubt.get(name) < DOUBT_MS) continue
      }
    }
    doubt.delete(name)
    propose(name, now, { turn: ended || atWork('bridge'), back: hold || ended || turns.size > 0 })
  }
}
// Whether a Chief wrote this itself on a turn of yours: from its own calls that name the file.
function written(name, now) {
  const all = []
  for (const t of turns.values()) {
    if (t.from !== 'person' || !t.agent?.sessionId) continue
    let calls = null
    try { calls = callsSince(t.agent, t.at) } catch { /* its log can't be read: it can't be told */ }
    calls = (calls || []).filter((c) => c.text.includes(GUARDED[name]))
    if (!calls.length) continue
    // (Its edits made again, on the file as it was when your line went in, or as it is kept now.)
    if ([t.base[name], kept[name]].some((from) => from != null && replay(from, calls, GUARDED[name]) === now)) return true
    all.push(...calls)
  }
  if (!all.length) return false
  const changed = diffLines(kept[name], now).filter((d) => d.op !== ' ' && d.text.trim())
  return changed.length > 0 && whole(kept[name], now) && changed.every((d) => all.some((c) => hasLine(c, d.op, d.text.trim())))
}
// Whether a call adds (+) or takes out (-) this line, all of it (part of a longer one isn't it: that
// would let someone else add a rule cut out of one the Chief wrote): a line of what it wrote or
// replaced, or of a patch; in a command, also what's between its quotes, up to a \n there.
const OLD_TEXT = new Set(['old_string', 'old_str', 'Target'])
const NEW_TEXT = new Set(['new_string', 'new_str', 'Replacement'])
function linesOf(c, op) {
  if (/^\*\*\* (?:Begin Patch|Update File|Add File)/m.test(c.text)) return c.text.split(/\r?\n/).filter((l) => l[0] === op).map((l) => l.slice(1).trim())
  const not = op === '+' ? OLD_TEXT : NEW_TEXT
  const all = (v, k) => (typeof v === 'string' ? (not.has(k) ? [] : v.split(/\r?\n/).map((l) => l.trim())) : v && typeof v === 'object' ? Object.entries(v).flatMap(([n, x]) => all(x, n)) : [])
  return all(c.input, '')
}
function hasLine(c, op, line) {
  if ((c[op] ||= new Set(linesOf(c, op))).has(line)) return true
  const cmd = c.input?.command ?? c.input?.cmd ?? (typeof c.input === 'string' ? c.input : null)
  if (!cmd) return false
  const text = typeof cmd === 'string' ? cmd : c.text
  for (let i = text.indexOf(line); i >= 0; i = text.indexOf(line, i + 1)) {
    if (/(?:^|[\n'"`]|\\n)[ \t]*$/.test(text.slice(Math.max(0, i - 20), i)) && /^[ \t]*(?:$|[\n'"`]|\\n)/.test(text.slice(i + line.length, i + line.length + 20))) return true
  }
  return false
}
// (diffLines compares the first 2,000 lines: past that it can't be told line by line.)
const DIFF_LINES = 2000
const whole = (...texts) => texts.every((t) => String(t).split('\n').length <= DIFF_LINES)
// Its edits, made again on a text: the ones that say what they replace (Claude Code, Gemini CLI,
// Copilot CLI, Antigravity CLI each in its own words), and a whole file written.
function replay(from, calls, file) {
  let text = from
  const swap = (e) => {
    const a = e?.old_string ?? e?.old_str ?? e?.Target
    const b = e?.new_string ?? e?.new_str ?? e?.Replacement
    if (typeof a !== 'string' || typeof b !== 'string' || !a || !text.includes(a)) return
    text = e.replace_all === true ? text.split(a).join(b) : text.replace(a, () => b)
  }
  for (const { input: i } of calls) {
    if (!i || typeof i !== 'object') continue
    const p = i.file_path ?? i.path ?? i.Path ?? i.absolute_path
    if (typeof p !== 'string' || path.basename(p.trim()) !== file) continue
    const list = i.edits ?? i.Edits
    const all = i.content ?? i.Content ?? i.file_text
    if (Array.isArray(list)) list.forEach(swap)
    else if (typeof all === 'string') text = all
    else swap(i)
  }
  return text
}

// ---------- What waits for you ----------
const PB_ID = /^pb_[a-f0-9]{12}$/
const pbFile = (id) => path.join(PB_DIR(), `${id}.json`)
const pbList = () => { try { return fs.readdirSync(PB_DIR()).filter((f) => f.endsWith('.json') && PB_ID.test(f.slice(0, -5))).map((f) => { try { const p = JSON.parse(fs.readFileSync(path.join(PB_DIR(), f), 'utf8')); return p && typeof p.before === 'string' && typeof p.after === 'string' ? { ...p, id: f.slice(0, -5), file: GUARDED[p.file] ? p.file : 'playbook' } : null } catch { return null } }).filter(Boolean).sort((a, b) => String(a.at).localeCompare(String(b.at))) } catch { return [] } }
const pbSave = (p) => { fs.mkdirSync(PB_DIR(), { recursive: true, mode: 0o700 }); writeFileAtomic(pbFile(p.id), JSON.stringify(p), { mode: 0o600 }) }
const live = () => (inFile ||= new Map(pbList().filter((p) => p.live).map((p) => [p.file, p.after])))
// (The file is as it was kept again: there's nothing to ask any more.)
function dropLive(name) {
  if (!live().delete(name)) return
  for (const p of pbList()) if (p.file === name && p.live) fs.rmSync(pbFile(p.id), { force: true })
  o.changed('c.playbook')
}
function propose(name, now, { turn = false, back = false }, again = 0) {
  if (!back && live().get(name) === now) return
  const list = pbList().filter((p) => p.file === name)
  const same = list.find((p) => p.before === kept[name] && p.after === now)
  // (Its text changed again since: another one in its place, never the one you were shown.)
  const old = same || list.find((p) => p.live) || (list.length >= PB_MOST ? list.at(-1) : null)
  const p = same ? { ...same, live: !back } : {
    id: `pb_${crypto.randomBytes(6).toString('hex')}`, file: name, at: old?.at || new Date().toISOString(), before: kept[name], after: now,
    why: turn ? 'turn' : 'unknown', live: !back, was: old ? [...(old.was || []), old.id].slice(-20) : [],
  }
  try {
    pbSave(p)
    if (old && old.id !== p.id) fs.rmSync(pbFile(old.id), { force: true })
  } catch (e) { console.log(`Couldn't keep a change to Chief of Staff's ${name} to look over, so it was left in the file: ${e.message}`); return }
  live().set(name, now)
  if (back) {
    // (Changed as this was written: that's looked at first, so nothing is written over unseen.)
    const latest = textOf(name, true)
    if (latest != null && latest !== now && latest !== kept[name] && again < 5) return propose(name, latest, { turn, back }, again + 1)
    try { fs.mkdirSync(path.dirname(guardFile(name)), { recursive: true }); writeFileAtomic(guardFile(name), kept[name]); live().delete(name) } catch (e) {
      console.log(`Couldn't put Chief of Staff's ${name} back: ${e.message}`)
      try { pbSave({ ...p, live: true }) } catch { /* said above */ }
    }
  }
  o.changed('c.playbook')
}
// A line diff: [{ op: ' ' | '-' | '+', text }].
export function diffLines(a, b) {
  const x = String(a).split('\n').slice(0, DIFF_LINES), y = String(b).split('\n').slice(0, DIFF_LINES)
  const m = x.length, n = y.length
  const L = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1))
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out = []
  let i = 0, j = 0
  while (i < m && j < n) { if (x[i] === y[j]) { out.push({ op: ' ', text: x[i] }); i++; j++ } else if (L[i + 1][j] >= L[i][j + 1]) out.push({ op: '-', text: x[i++] }); else out.push({ op: '+', text: y[j++] }) }
  while (i < m) out.push({ op: '-', text: x[i++] })
  while (j < n) out.push({ op: '+', text: y[j++] })
  return out
}
// The change from before to after, made to now: null when now has the same lines changed another way.
export function changeOnto(before, after, now) {
  if (now === before) return after
  if (now === after) return now
  if (!whole(before, after, now)) return null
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
  const all = [...theirs, ...mine].sort((a, b) => a.at - b.at || a.del - b.del)
  let i = 0
  for (const h of all) {
    while (i < h.at) out.push(lines[i++])
    out.push(...h.add)
    i += h.del
  }
  while (i < lines.length) out.push(lines[i++])
  return out.join('\n')
}
const pbItem = (p) => {
  const d = diffLines(p.before, p.after)
  const changed = d.filter((x) => x.op !== ' ')
  const turn = p.why !== 'unknown'
  return {
    scope: 'c.playbook', id: p.id, state: 'proposed', type: p.file === 'ledger' ? null : 'rule', title: `A change to Chief of Staff's ${p.file}`, body: changed.slice(0, 40).map((x) => `${x.op} ${x.text}`).join('\n'),
    by: turn ? 'chief' : 'computer', by_name: turn ? 'Chief of Staff' : 'this computer', created: p.at, flags: [],
    why: turn ? 'made on a turn no person sent, so it waits for you' : 'Bridge AI can\'t tell who made this change: you, in an editor, or an agent or a command on this computer. Chief of Staff gets it once you keep it.',
    diff: d, scopeName: 'Chief of Staff\'s playbook and ledger', sourceLabel: p.file === 'ledger' ? 'Ledger' : 'Playbook', group: 'playbook',
  }
}
// The one you're deciding, with nothing else in the file that isn't kept.
function deciding(id) {
  look()
  let list = pbList()
  if (list.some((p) => p.id !== id && (p.was || []).includes(id))) throw fail('It changed again since: look at the newest change', 409, 'changed')
  if (!list.some((p) => p.id === id)) throw fail('That isn\'t waiting any more', 404)
  look({ hold: true })
  list = pbList()
  const p = list.find((x) => x.id === id)
  if (!p) throw fail('It changed again since: look at the newest change', 409, 'changed')
  return p
}
projMemory.addReviewSource('playbook', {
  list: () => { look(); return pbList().map(pbItem) },
  keep(scope, id, { edits = null } = {}) {
    const p = deciding(id)
    const now = kept[p.file]
    const text = edits && typeof edits.body === 'string' && edits.whole === true ? edits.body : changeOnto(p.before, p.after, now)
    if (text == null) throw Object.assign(fail(`The ${p.file} has changed since this was made: look at both, and change the ${p.file} yourself if you still want this`, 409, 'changed'), { data: { now, proposed: p.after } })
    writeFileAtomic(guardFile(p.file), text)
    accept(p.file, text)
    fs.rmSync(pbFile(p.id), { force: true })
    o.changed('c.playbook')
    return { note: { ...pbItem(p), state: 'kept' } }
  },
  edit() { throw fail('Change the file itself in Chief of Staff\'s folder') },
  drop(scope, id) {
    const p = deciding(id)
    fs.rmSync(pbFile(p.id), { force: true })
    o.changed('c.playbook')
    return { dropped: true }
  },
})

// ---------- Bots' memory in To Keep ----------
let botsAdded = false
export function useBots({ bots, memory, on, you }) {
  if (botsAdded) return
  botsAdded = true
  projMemory.addReviewSource('bot', reviewAdapter({ bots, memory, on, you }))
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
