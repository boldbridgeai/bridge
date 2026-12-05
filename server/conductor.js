// Conductor's setup, as it is: a repository set up for Conductor (conductor.build, which runs coding
// agents in git worktrees it calls workspaces) works the same for an agent on its own branch here.
// Only what Conductor documents is read, by the names it documents:
//   Files (conductor.build/docs/reference/settings, "Settings files", and its schema,
//   conductor.build/schemas/settings.repo.schema.json): .conductor/settings.toml, the team's, merged
//   with .conductor/settings.local.toml, whose values win; their .json equivalents, of the same shape;
//   and the older conductor.json at the top of the repository, which only fills in what the others
//   don't set, and only where there's no .conductor/settings.toml. (Conductor 0.95 keeps settings in
//   the app and imports these once, so a repository's committed files are what's here to read, never
//   Conductor's own data.)
//   Keys: [scripts] setup, archive, run (one command, or named actions, [scripts.run.<id>] with
//   command, default, icon, available_in and options.cwd) and run_mode ("concurrent", the default, or
//   "nonconcurrent": starting an action stops the repository's other workspaces' actions); in
//   conductor.json, scripts.setup, scripts.run, scripts.archive and runScriptMode.
//   Variables (docs/reference/environment-variables): CONDUCTOR_WORKSPACE_NAME (its folder's name, as a
//   local workspace's falls back to), CONDUCTOR_WORKSPACE_PATH, CONDUCTOR_ROOT_PATH (the main checkout),
//   CONDUCTOR_DEFAULT_BRANCH, CONDUCTOR_PORT (the first of ten ports of its own: CONDUCTOR_PORT to
//   CONDUCTOR_PORT+9) and CONDUCTOR_IS_LOCAL=1. Not the cloud's, nor its API's.
//   Scripts run from the workspace's folder (docs/reference/scripts), with zsh as Conductor runs them
//   (docs/reference/shells), else bash, else sh; on Windows with Git Bash, or not at all, which is said.
//   Worktrees: Conductor makes them under ~/conductor/workspaces/<repo>/<name> (docs/concepts/
//   git-worktrees), and made them in a .conductor folder in the repository before 0.25 (changelog
//   0.25.0, docs/troubleshooting/issues): those of a repository Bridge AI knows are offered as spaces,
//   left where they are, as they are.
// A script from a cloned repository is code. Nothing of a repository's runs until a person has OK'd
// what would (in the app's window or on a paired phone, never an agent or a program with the key),
// and again whenever it changes: the OK is for these very scripts (a digest of them). Each runs as
// your own command, with none of Bridge AI's keys or settings in its environment: only the usual
// variables (PATH, HOME, the language...) and CONDUCTOR_*, through your login shell as a terminal
// would. And nothing in the files reaches a shell but the scripts themselves: each is one argument
// to the shell (runtime/spawn.js scriptCommand), an action is looked up by its id, and its folder
// (options.cwd) has to be inside the worktree.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import net from 'node:net'
import { spawn, execFile } from 'node:child_process'
import { parse as parseToml } from 'smol-toml'
import { DATA, IS_WIN, dataFile, ensureDir, writeFileAtomic } from './paths.js'
import { gitReady } from './gitready.js'
import { keptEnv } from './botenv.js'
import { loginPath, which } from './agents.js'
import { scriptCommand } from './runtime/spawn.js'
import { plainText } from '../shared/plaintext.js'

// ---------- what Bridge AI keeps: OKs, ports, last runs ----------
// <data>/conductor-scripts.json: { ok: { <main checkout>: { digest, digests, at, by } }, ports: { <folder>:
// first }, last: { <folder>: { setup, archive } } }. digests: the last few versions OK'd (a branch's
// scripts can differ from another's), the newest first.
const FILE = dataFile('conductor-scripts.json')
let memo = null
const load = () => {
  if (memo) return memo
  try { const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); memo = { ok: d.ok || {}, ports: d.ports || {}, last: d.last || {} } } catch { memo = { ok: {}, ports: {}, last: {} } }
  return memo
}
const save = () => { ensureDir(DATA); writeFileAtomic(FILE, JSON.stringify(load(), null, 2) + '\n', { mode: 0o600 }) }

const git = async (cwd, args) => (!(await gitReady()) ? { ok: false, out: '' } : new Promise((resolve) => {
  execFile('git', ['-C', cwd, ...args], { timeout: 20000, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (err, out, errOut) => resolve({ ok: !err, out: err ? String(errOut || err.message) : String(out) }))
}))
const inside = (p, dir) => !!dir && (p === dir || p.startsWith(dir + path.sep))
const realOr = (p) => fs.promises.realpath(p).catch(() => path.resolve(p))

// The checkout a folder is in: its top (a worktree's own folder) and the main checkout every worktree
// of the repository shares (CONDUCTOR_ROOT_PATH). null outside git.
export async function checkoutOf(dir) {
  const r = await git(dir, ['rev-parse', '--show-toplevel', '--path-format=absolute', '--git-common-dir'])
  if (!r.ok) return null
  const [top, common] = r.out.trim().split('\n').map((p) => path.resolve(p))
  if (!top || !common) return null
  return { top, root: path.basename(common) === '.git' ? path.dirname(common) : common }
}

// ---------- the files ----------
// Read from the worktree (what its branch has), the local overrides from it or else from the main
// checkout (they're usually git-ignored, so only there).
export const FILES = { repo: ['.conductor/settings.toml', '.conductor/settings.json'], local: ['.conductor/settings.local.toml', '.conductor/settings.local.json'], legacy: ['conductor.json'] }
const MAX_BYTES = 256 * 1024
const isTable = (x) => !!x && typeof x === 'object' && !Array.isArray(x)

async function readOne(dirs, rel) {
  for (const d of dirs) {
    const p = path.join(d, rel)
    let st
    try { st = await fs.promises.stat(p) } catch { continue }
    if (!st.isFile()) continue
    if (st.size > MAX_BYTES) return { rel, error: `is ${Math.round(st.size / 1024)} KB, more than a settings file is (256 KB): not read` }
    try { return { rel, text: await fs.promises.readFile(p, 'utf8') } } catch (e) { return { rel, error: `couldn't be read (${e.code || e.message})` } }
  }
  return null
}

function parse(rel, text) {
  if (rel.endsWith('.toml')) {
    try { return { data: parseToml(text) } } catch (e) {
      const what = String(e.message || e).split('\n')[0].replace(/^Invalid TOML document:\s*/i, '')
      return { error: `isn't valid TOML${e.line ? ` (line ${e.line})` : ''}: ${what}` }
    }
  }
  try { return { data: JSON.parse(text) } } catch (e) { return { error: `isn't valid JSON: ${String(e.message).split('\n')[0]}` } }
}

// One action of [scripts.run]: { id, name, command, default, icon, cwd }, null when it's only for
// Conductor's cloud, or a problem.
function actionOf(id, a, said) {
  if (!isTable(a)) { said(`scripts.run.${id} should be a table with a command`); return null }
  if (typeof a.command !== 'string' || !a.command.trim()) { said(`scripts.run.${id} has no command`); return null }
  const where = a.available_in === undefined ? ['local'] : [].concat(a.available_in)
  if (!where.includes('local')) return null
  const cwd = a.options === undefined ? null : isTable(a.options) && (a.options.cwd === undefined || typeof a.options.cwd === 'string') ? a.options.cwd || null : (said(`scripts.run.${id}.options.cwd should be a folder's path`), null)
  if (Array.isArray(a.args) && a.args.length) said(`scripts.run.${id}.args isn't used: Conductor's docs don't say how it's passed`)
  return { id: String(id), name: String(id), command: a.command, default: a.default === true, icon: typeof a.icon === 'string' ? a.icon : null, cwd }
}

// The scripts of one file, in the names its schema uses: { setup, archive, run, runMode }.
function scriptsOf(raw, rel, problems, legacy) {
  const said = (error) => problems.push({ file: rel, error })
  const out = {}
  if (!isTable(raw)) { said('should be a table of settings'); return out }
  const s = raw.scripts
  if (s !== undefined && !isTable(s)) said('scripts should be a table')
  else if (s) {
    for (const k of ['setup', 'archive']) {
      if (s[k] === undefined) continue
      if (typeof s[k] === 'string') out[k] = s[k]
      else said(`scripts.${k} should be text: the script to run`)
    }
    if (typeof s.run === 'string') out.run = s.run
    else if (isTable(s.run)) {
      out.run = Object.create(null) // (an action's id is whatever the file says, __proto__ too)
      for (const [id, a] of Object.entries(s.run)) { const x = actionOf(id, a, said); if (x) out.run[id] = x }
    } else if (s.run !== undefined) said('scripts.run should be a command, or a table of named actions')
    if (!legacy && s.run_mode !== undefined) { if (typeof s.run_mode === 'string') out.runMode = s.run_mode; else said('scripts.run_mode should be "concurrent" or "nonconcurrent"') }
  }
  if (legacy && raw.runScriptMode !== undefined) { if (typeof raw.runScriptMode === 'string') out.runMode = raw.runScriptMode; else said('runScriptMode should be "concurrent" or "nonconcurrent"') }
  return out
}

// What would run, as one digest: the OK is for exactly these.
const digestOf = (c) => crypto.createHash('sha256').update(JSON.stringify([c.setup || '', c.archive || '', c.actions.map((a) => [a.id, a.command, a.cwd || ''])])).digest('hex').slice(0, 32)

// A checkout's Conductor settings: { found, files, problems, setup, archive, actions, runMode, digest,
// scripts (whether there's anything to run) }. top: the worktree (or checkout); root: the main checkout.
export async function readConfig(top, root = top) {
  const problems = []
  const read = async (names, dirs) => {
    for (const rel of names) { const f = await readOne(dirs, rel); if (f) return f }
    return null
  }
  const both = async (names, dirs) => (await Promise.all(names.map((rel) => readOne(dirs, rel)))).filter(Boolean)
  const repoFiles = await both(FILES.repo, [top])
  const localFiles = await both(FILES.local, [...new Set([top, root])])
  const legacyFile = await read(FILES.legacy, [top])
  // A .toml and its .json side by side: the .toml is read, and that's said.
  const pick = (list) => {
    if (list.length > 1) problems.push({ file: list[1].rel, error: `not read: ${list[0].rel} is, and they'd set the same things` })
    return list[0] || null
  }
  const repoF = pick(repoFiles)
  const localF = pick(localFiles)
  const files = []
  const layer = (f, legacy = false) => {
    if (!f) return null
    files.push(f.rel)
    if (f.error) { problems.push({ file: f.rel, error: f.error }); return {} }
    const p = parse(f.rel, f.text)
    if (p.error) { problems.push({ file: f.rel, error: p.error }); return {} }
    return { ...scriptsOf(p.data, f.rel, problems, legacy), file: f.rel }
  }
  // conductor.json only where there's no .conductor/settings.toml (nor its .json), and below the rest.
  const layers = [repoF ? null : layer(legacyFile, true), layer(repoF), layer(localF)].filter(Boolean)
  if (repoF && legacyFile) problems.push({ file: legacyFile.rel, error: `not read: ${repoF.rel} is, and Conductor reads conductor.json only where there's none` })
  const merged = {}
  for (const l of layers) {
    for (const k of ['setup', 'archive', 'runMode']) if (l[k] !== undefined) merged[k] = l[k]
    if (l.runMode !== undefined) merged.modeFrom = l.file
    if (l.run !== undefined) merged.run = isTable(merged.run) && isTable(l.run) ? { ...merged.run, ...l.run } : l.run
  }
  const actions = typeof merged.run === 'string'
    ? (merged.run.trim() ? [{ id: 'run', name: 'Run', command: merged.run, default: true, icon: null, cwd: null }] : [])
    : Object.values(merged.run || {})
  if (actions.length && !actions.some((a) => a.default)) actions[0] = { ...actions[0], default: true }
  for (const a of actions.filter((x) => x.default).slice(1)) a.default = false
  let runMode = 'concurrent'
  if (merged.runMode === 'nonconcurrent') runMode = 'nonconcurrent'
  else if (merged.runMode !== undefined && merged.runMode !== 'concurrent') problems.push({ file: merged.modeFrom, error: `run mode "${String(merged.runMode).slice(0, 40)}" isn't one Conductor documents (concurrent or nonconcurrent): actions here run concurrently` })
  const c = { found: files.length > 0, files, problems, setup: merged.setup?.trim() ? merged.setup : null, archive: merged.archive?.trim() ? merged.archive : null, actions, runMode }
  c.scripts = !!(c.setup || c.archive || c.actions.length)
  c.digest = c.scripts ? digestOf(c) : null
  return c
}

// ---------- OK ----------
const okOf = (root, digest) => { const o = load().ok[root]; return !!digest && !!o && (o.digests || [o.digest]).includes(digest) }
// What the New agent dialog shows for a folder: the repository's scripts and whether they're OK'd.
export async function summary(dir) {
  const co = await checkoutOf(dir)
  if (!co) return null
  const c = await readConfig(co.top, co.root)
  if (!c.found) return null
  const ok = okOf(co.root, c.digest)
  const shell = c.scripts ? await shellFor() : {}
  return { ...shown(c), ok, changed: !!load().ok[co.root] && !!c.digest && !ok, canRun: !shell.why, why: shell.why || null }
}
const shown = (c) => ({ files: c.files, problems: c.problems, setup: c.setup, archive: c.archive, actions: c.actions.map(({ id, name, command, default: d, cwd }) => ({ id, name, command, default: d, cwd })), runMode: c.runMode, digest: c.digest, scripts: c.scripts })
// A person OK'd the scripts they were shown (digest): kept for this repository until they change.
export async function approve(dir, digest, by) {
  const co = await checkoutOf(dir)
  if (!co) throw new Error("That folder isn't in a git repository")
  const c = await readConfig(co.top, co.root)
  if (!c.scripts) throw new Error('This repository has no Conductor scripts to run')
  if (String(digest || '') !== c.digest) throw Object.assign(new Error('Its Conductor scripts changed since they were shown: look at them again'), { code: 'changed', status: 409 })
  const was = load().ok[co.root]
  load().ok[co.root] = { digest: c.digest, digests: [c.digest, ...(was?.digests || (was ? [was.digest] : [])).filter((d) => d !== c.digest)].slice(0, 5), at: new Date().toISOString(), by }
  save()
  return { ok: true, repo: co.root, digest: c.digest }
}

// ---------- ports ----------
// Ten ports for each worktree, CONDUCTOR_PORT to CONDUCTOR_PORT+9, kept for it while it's there: a
// block no other worktree has and nothing was listening on when it was given. Blocks are in 20000–
// 29999 (below the ports systems hand out for outgoing connections), starting at one of this data
// folder's own, so two installs (and tests side by side) don't start at the same one.
export const PORTS = { first: 20000, last: 29990, block: 10 }
const SKIP = [[27010, 27029]] // MongoDB's
const freeOn = (port, host) => new Promise((resolve) => {
  const s = net.createServer()
  s.unref()
  s.once('error', (e) => resolve(e.code === 'EADDRNOTAVAIL' || e.code === 'EAFNOSUPPORT'))
  s.listen({ port, host, exclusive: true }, () => s.close(() => resolve(true)))
})
const blockFree = async (first) => {
  for (let p = first; p < first + PORTS.block; p++) for (const h of ['127.0.0.1', '::1']) if (!(await freeOn(p, h))) return false
  return true
}
let giving = Promise.resolve()
export function portsFor(folder) {
  const go = giving.then(async () => {
    const d = load()
    if (d.ports[folder]) return d.ports[folder]
    const taken = new Set(Object.values(d.ports))
    const n = (PORTS.last - PORTS.first) / PORTS.block + 1
    const start = parseInt(crypto.createHash('sha1').update(DATA).digest('hex').slice(0, 6), 16) % n
    for (let i = 0; i < n; i++) {
      const first = PORTS.first + ((start + i) % n) * PORTS.block
      if (taken.has(first) || SKIP.some(([a, b]) => first + PORTS.block - 1 >= a && first <= b)) continue
      if (!(await blockFree(first))) continue
      d.ports[folder] = first
      save()
      return first
    }
    throw new Error('No block of ten free ports is left for this worktree (20000–29999)')
  })
  giving = go.catch(() => {})
  return go
}

// ---------- the environment ----------
const states = new Map() // folder -> { root, base, vars, ok, digest, needsOk, setup: run, ... } for the fleet
async function defaultBranch(root, base) {
  const r = await git(root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'])
  if (r.ok && r.out.trim()) return r.out.trim().replace(/^origin\//, '')
  const b = String(base || '').trim()
  if (!b || /\s/.test(b) || /^[0-9a-f]{40}$/.test(b)) return null
  return (await git(root, ['show-ref', '--verify', '--quiet', `refs/remotes/${b}`])).ok ? b.replace(/^[^/]+\//, '') : b
}
export async function varsFor(folder, root, { base } = {}) {
  const port = await portsFor(folder)
  const branch = await defaultBranch(root, base)
  return {
    CONDUCTOR_WORKSPACE_NAME: path.basename(folder), CONDUCTOR_WORKSPACE_PATH: folder, CONDUCTOR_ROOT_PATH: root,
    ...(branch ? { CONDUCTOR_DEFAULT_BRANCH: branch } : {}), CONDUCTOR_PORT: String(port), CONDUCTOR_IS_LOCAL: '1',
  }
}

// The shell scripts run in: { file, login, PATH }, or { why } it can't run them here.
const GIT_BASH = () => [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')].filter(Boolean).map((d) => path.join(d, 'Git', 'bin', 'bash.exe'))
export async function shellFor() {
  const PATH = await loginPath()
  if (IS_WIN) {
    // Git Bash: by Git for Windows' own folder, never System32's bash.exe (WSL's, in another system).
    const git = await which('git', PATH)
    const near = git ? [path.join(path.dirname(path.dirname(git)), 'bin', 'bash.exe')] : []
    for (const p of [...near, ...GIT_BASH()]) if (fs.existsSync(p)) return { file: p, login: true, PATH }
    return { why: "Conductor's scripts are shell scripts (Conductor runs them with zsh on a Mac). On Windows they run with Git Bash, which isn't on this computer: install Git for Windows (git-scm.com) and they run." }
  }
  for (const s of ['zsh', 'bash']) { const p = await which(s, PATH); if (p) return { file: p, login: true, PATH } }
  return { file: '/bin/sh', login: false, PATH }
}
// A script's environment: the usual variables (botenv.js keeps, for no agent: PATH, HOME, the
// language, the terminal, a proxy...) and your SSH agent, as a terminal of yours has them; none of
// Bridge AI's own (its keys, BRIDGE_*, Model Providers' keys) whatever the server has; then CONDUCTOR_*.
// (On Windows, where botenv.js keeps what isn't a key, Bridge AI's own settings are taken out by name.)
const OWN = /^(BRIDGE_|HERDR_|ELECTRON_|npm_|NODE_OPTIONS$|CONDUCTOR_)/i
export function scriptEnv(vars, shell) {
  const env = Object.fromEntries(Object.entries(keptEnv('script', process.env)).filter(([k]) => !OWN.test(k)))
  if (process.env.SSH_AUTH_SOCK) env.SSH_AUTH_SOCK = process.env.SSH_AUTH_SOCK
  // (Who you are, as a terminal says it: a process in a session of its own isn't told by the system.)
  const me = (() => { try { return os.userInfo().username } catch { return null } })()
  if (me && !IS_WIN) { env.USER ||= me; env.LOGNAME ||= me }
  return { ...env, PATH: shell.PATH || env.PATH || '', ...vars }
}

// ---------- running them ----------
const runs = new Map() // `${folder}\n${id}` -> run (the latest of each)
const KEEP = 200 * 1024
const keyOf = (folder, id) => `${folder}\n${id}`
// Its output as text to show: colours and other terminal codes out.
const clean = (s) => plainText(String(s).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '').replace(/\r(?!\n)/g, '\n'))
const brief = (r) => r && { id: r.id, kind: r.kind, name: r.name, command: r.command, status: r.status, code: r.code, signal: r.signal, error: r.error || null, startedAt: r.startedAt, endedAt: r.endedAt, pid: r.status === 'running' ? r.pid : null, log: clean(r.log).slice(-24 * 1024) }

// Its whole process group (it was started as one: detached), as Conductor stops an action: SIGTERM,
// then SIGKILL five seconds on. Only ever a group Bridge AI started itself.
function killGroup(pid, signal) {
  if (!pid) return
  if (IS_WIN) { execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => {}); return }
  try { process.kill(-pid, signal) } catch { try { process.kill(pid, signal) } catch { /* gone */ } }
}
function stopRun(r) {
  if (!r || r.status !== 'running') return false
  r.stopping = true
  killGroup(r.pid, 'SIGTERM')
  setTimeout(() => killGroup(r.pid, 'SIGKILL'), 5000).unref()
  return true
}
// Bridge AI stopping: what it started stops too.
process.once('exit', () => { for (const r of runs.values()) if (r.status === 'running') killGroup(r.pid, 'SIGTERM') })

async function begin({ folder, root, id, kind, name, script, cwd, vars }) {
  const shell = await shellFor()
  if (shell.why) throw Object.assign(new Error(shell.why), { code: 'noShell' })
  const [file, args] = scriptCommand(shell, script)
  const r = { folder, root, id, kind, name, command: script, cwd, pid: null, status: 'running', code: null, signal: null, startedAt: Date.now(), endedAt: null, log: '' }
  const prev = runs.get(keyOf(folder, id))
  if (prev?.status === 'running') throw new Error(`${name} is running already`)
  runs.set(keyOf(folder, id), r)
  r.done = new Promise((resolve) => {
    let child
    try {
      child = spawn(file, args, { cwd, env: scriptEnv(vars, shell), detached: !IS_WIN, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (e) { Object.assign(r, { status: 'failed', error: e.message, endedAt: Date.now() }); resolve(r); return }
    r.pid = child.pid
    const add = (b) => { r.log = (r.log + b.toString('utf8')).slice(-KEEP) }
    child.stdout.on('data', add)
    child.stderr.on('data', add)
    child.on('error', (e) => { if (r.status === 'running') Object.assign(r, { status: 'failed', error: e.message, endedAt: Date.now() }); resolve(r) })
    child.on('exit', (code, signal) => {
      // (What it printed last, before it's said how it ended.)
      setTimeout(() => {
        Object.assign(r, { code, signal, endedAt: Date.now(), status: r.stopping ? 'stopped' : code === 0 ? 'done' : 'failed' })
        resolve(r)
      }, 50)
    })
  })
  return r
}
const lastOf = (r) => ({ status: r.status, code: r.code, signal: r.signal, error: r.error || null, at: new Date(r.endedAt || Date.now()).toISOString(), tail: clean(r.log).slice(-4000) })
const remember = (folder, what, r) => { const d = load(); d.last[folder] = { ...d.last[folder], [what]: lastOf(r) }; save() }

// ---------- a worktree ----------
// Its settings, ports and variables, ready for its agent: { found, ok, needsOk, vars, config }. base:
// the branch it was made from. Never throws: a worktree without Conductor's settings has none.
export async function prepare(folder, { base } = {}) {
  const co = await checkoutOf(folder)
  if (!co) return { found: false }
  const c = await readConfig(co.top, co.root)
  if (!c.found) return { found: false }
  const b = base ?? states.get(co.top)?.base
  const vars = await varsFor(co.top, co.root, { base: b })
  const ok = okOf(co.root, c.digest)
  const st = { ...(states.get(co.top) || {}), folder: co.top, root: co.root, base: b, vars, ok, digest: c.digest, needsOk: c.scripts && !ok }
  states.set(co.top, st)
  return { found: true, folder: co.top, root: co.root, config: c, vars, ok, needsOk: c.scripts && !ok }
}
// The new worktree's setup script, once it's OK'd: its run (its output, how it ended), or null when
// there's none to run. Kept as its last setup when it ends.
export async function setup(folder) {
  const p = await prepare(folder)
  if (!p.found || !p.config.setup) return null
  if (p.folder === p.root) throw Object.assign(new Error('A setup script runs in a new worktree, not in the repository\'s own checkout'), { status: 400 })
  if (!p.ok) throw Object.assign(new Error('OK this repository\'s Conductor scripts first'), { code: 'needsOk', status: 403 })
  const r = await begin({ folder: p.folder, root: p.root, id: 'setup', kind: 'setup', name: 'Setup', script: p.config.setup, cwd: p.folder, vars: p.vars })
  const st = states.get(p.folder)
  if (st) st.setupWaiting = false
  r.done.then((x) => remember(p.folder, 'setup', x))
  return r
}
// One of its actions (by its id, from its settings, never a command from anywhere else), from the
// Run button. Nonconcurrent: the repository's other worktrees' actions stop first.
export async function act(folder, id) {
  const p = await prepare(folder)
  if (!p.found) throw new Error('This folder has no Conductor settings')
  const a = p.config.actions.find((x) => x.id === String(id))
  if (!a) throw Object.assign(new Error(`"${String(id).slice(0, 60)}" isn't one of this repository's Conductor actions`), { status: 400 })
  if (!p.ok) throw Object.assign(new Error('OK this repository\'s Conductor scripts first'), { code: 'needsOk', status: 403 })
  let cwd = p.folder
  if (a.cwd) {
    cwd = path.resolve(p.folder, a.cwd)
    const real = await realOr(cwd)
    if (!inside(real, await realOr(p.folder))) throw Object.assign(new Error(`${a.name}'s folder (${a.cwd.slice(0, 80)}) is outside its worktree: not run`), { status: 400 })
    if (!fs.existsSync(cwd)) throw Object.assign(new Error(`${a.name}'s folder (${a.cwd.slice(0, 80)}) isn't there`), { status: 400 })
  }
  if (p.config.runMode === 'nonconcurrent') for (const r of runs.values()) if (r.kind === 'run' && r.root === p.root && r.folder !== p.folder) stopRun(r)
  return begin({ folder: p.folder, root: p.root, id: `run:${a.id}`, kind: 'run', name: a.name, script: a.command, cwd, vars: p.vars })
}
export async function stop(dir, id) {
  const co = await checkoutOf(dir)
  const r = co && runs.get(keyOf(co.top, String(id)))
  if (!r || r.status !== 'running') throw Object.assign(new Error('That isn\'t running'), { status: 400 })
  stopRun(r)
  return { ok: true }
}
// The archive script, before its worktree goes: what's running there stopped first. Resolves how it
// went ({ status, code, tail }), { skipped } when it couldn't run, or null when there's none.
export async function archive(folder, { base } = {}) {
  for (const r of runs.values()) if (r.folder === folder) stopRun(r)
  const p = await prepare(folder, { base })
  if (!p.found || !p.config.archive) return null
  if (!p.ok) return { skipped: 'its Conductor scripts aren\'t OK\'d' }
  let r
  try { r = await begin({ folder: p.folder, root: p.root, id: 'archive', kind: 'archive', name: 'Archive', script: p.config.archive, cwd: p.folder, vars: p.vars }) } catch (e) { return { skipped: e.message } }
  const timer = setTimeout(() => stopRun(r), 10 * 60000)
  const x = await r.done
  clearTimeout(timer)
  remember(p.folder, 'archive', x)
  return { status: x.status, code: x.code, tail: clean(x.log).slice(-2000) }
}
// Its worktree is gone: its ports go back, and what's kept of it.
export function released(folder) {
  const d = load()
  delete d.ports[folder]
  delete d.last[folder]
  save()
  states.delete(folder)
  for (const [k, r] of runs) if (r.folder === folder && r.status !== 'running') runs.delete(k)
}

// For the Preview tab: the folder's Conductor settings, what's run there and how it went. null without.
export async function status(dir) {
  const co = await checkoutOf(dir)
  if (!co) return null
  const c = await readConfig(co.top, co.root)
  if (!c.found) return null
  const folder = co.top
  const shell = await shellFor()
  const ok = okOf(co.root, c.digest)
  const vars = c.scripts ? await varsFor(folder, co.root, { base: states.get(folder)?.base }).catch(() => null) : null
  const runOf = (id) => brief(runs.get(keyOf(folder, id)))
  const last = load().last[folder] || {}
  return {
    ...shown(c), folder, root: co.root, ok, changed: !!load().ok[co.root] && !!c.digest && !ok, needsOk: c.scripts && !ok,
    worktree: folder !== co.root, vars, ports: vars ? { first: Number(vars.CONDUCTOR_PORT), last: Number(vars.CONDUCTOR_PORT) + 9 } : null,
    canRun: !shell.why, why: shell.why || null, shell: shell.file ? path.basename(shell.file) : null,
    setupRun: runOf('setup') || (last.setup ? { kind: 'setup', name: 'Setup', ...last.setup, log: last.setup.tail } : null), setupWaiting: !!states.get(folder)?.setupWaiting,
    archiveRun: last.archive || null,
    runs: c.actions.map((a) => runOf(`run:${a.id}`)).filter(Boolean),
  }
}
// For the agent's header: whether its setup is running or failed, or hasn't run, waiting for an OK.
export function badge(cwd) {
  if (!cwd || !states.size) return null
  const p = path.resolve(cwd)
  const st = [...states.values()].find((s) => inside(p, s.folder))
  if (!st) return null
  const r = runs.get(keyOf(st.folder, 'setup'))
  return { folder: st.folder, setup: r ? r.status : null, waiting: !!st.setupWaiting && !r, needsOk: !!st.needsOk && !okOf(st.root, st.digest), port: Number(st.vars?.CONDUCTOR_PORT) || null }
}
// A new worktree whose setup script didn't run (not OK'd yet) when its agent started.
export const markSetupWaiting = (folder) => { const st = states.get(path.resolve(folder)); if (st) st.setupWaiting = true }
export const tailOf = (r, n = 2500) => clean(r?.log || '').trim().slice(-n)
// What's running from them now, for Preview from your other devices (a server one started is one of
// an agent's): [{ pid, cwd }].
export const processes = () => [...runs.values()].filter((r) => r.status === 'running' && r.pid).map((r) => ({ pid: r.pid, cwd: r.cwd }))

// ---------- Conductor's own worktrees ----------
// Those of the repositories given (your projects, the folders your agents work in): a worktree under
// ~/conductor/workspaces, or in the repository's own .conductor folder (before Conductor 0.25), that's
// still there. Read from git's list of the repository's worktrees; nothing in them is read or changed.
export async function conductorTrees(dirs) {
  const base = await realOr(path.join(os.homedir(), 'conductor', 'workspaces'))
  const roots = new Set()
  const out = []
  for (const dir of dirs) {
    const co = await checkoutOf(dir).catch(() => null)
    if (!co || roots.has(co.root)) continue
    roots.add(co.root)
    const list = await git(co.root, ['worktree', 'list', '--porcelain'])
    if (!list.ok) continue
    const nested = path.join(co.root, '.conductor')
    for (const block of list.out.split(/\n\s*\n/)) {
      const at = /^worktree (.+)$/m.exec(block)?.[1]
      if (!at || /^(prunable|bare)\b/m.test(block)) continue
      const folder = path.resolve(at)
      if (folder === co.root || !(inside(folder, base) || inside(folder, nested))) continue
      if (!fs.existsSync(folder)) continue
      out.push({ repo: co.root, repoName: path.basename(co.root), folder, name: path.basename(folder), branch: /^branch refs\/heads\/(.+)$/m.exec(block)?.[1] || null, older: inside(folder, nested) })
    }
  }
  return out
}
