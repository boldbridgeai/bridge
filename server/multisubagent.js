// Subagents on your other models: an agent you started in Bridge AI (Claude Code, Codex or
// Antigravity CLI, the orchestrator) gives part of its job to another agent CLI signed in here (a
// worker), through Bridge AI's MCP server for it (subagentmcp.js), on that CLI's own sign-in. Each
// worker runs once (claude -p, codex exec) in a copy of the folder of its own, and what
// it changed comes back as a diff for the orchestrator to look at.
//
// What holds it:
//   Who        Only the workers the person picked for that session (its lineup, the Subagents menu),
//              checked here on every call: another kind or model is refused, and with none picked
//              (turned off) everything is. Picking more, starting again with them, and applying over
//              HTTP are a person's to do (index.js personOf), as widening a bot's reach is.
//   The key    Each attachment of the tools has a random key of its own, in a file readable by you
//              only (subagent-tools/<pane>.json, never on a command line), kept in memory here and
//              read back from that file when the server starts again. Turning the session's
//              subagents off takes it away: the file then says off, and its tools list nothing.
//   Approval   Claude Code has list_worker_models and get_subagent allowed in advance; the rest ask
//              as its access level says. Here too, by the pane's access level: on Ask first, applying
//              waits for a person's OK on the Subagents card; a check (verifyCommand) waits for one on
//              Ask first and Edit freely, and runs by itself only on Full access. A result without a
//              passing check, or one that overlaps what changed in the folder since, is applied only
//              by a person choosing to.
//   Workers    Only kinds that can be held to it (WORKERS): read-only with a flag of their own that
//              keeps them to reading, and in a copy only with a mode that keeps their edits in the
//              folder they start in and runs no commands, and in both without the folder's own
//              settings (which a worker's copy has, from your repository). Both run in a fresh
//              worktree, never your checkout, started from your folder's tracked files as they are
//              now (uncommitted changes too), on a branch of its own (bridge-subagent/<id>). Once a
//              worker is done, what it changed is kept as a commit on that branch and its copy goes:
//              its check runs in a fresh checkout of that commit, made once it's OK'd, and that
//              commit is what's applied, so nothing the worker left running changes what's checked.
//   Git        All of it through gitsafe.js, in your repository and in a copy: nothing its own
//              settings name (hooks, hook.<name>.command, clean, smudge and process filters, merge
//              drivers, a file-system monitor, diff programs) is run, since an agent that may write
//              only in its folder can write its .git/config and a .gitattributes. What reads or writes
//              files (your folder as it is, what a worker changed, git apply) uses Bridge AI's own copy
//              of the repository's settings; making a copy is refused, saying why, where gitsafe
//              won't (a filter that writes files as they're checked out, settings that bring in
//              another file). In a copy, only with its git folder as recorded when it was made:
//              nothing a worker writes in its copy (a .git file pointing elsewhere, a config of its
//              own) is run by the server, and a copy whose .git changed is set aside. Applied after a
//              merge check that touches nothing (git merge-tree --write-tree), with plain git apply
//              (all or nothing, never conflict markers); a link that points out of the repository is
//              refused.
//   Held       Changes that add a link out of the project are never applied; ones to settings that
//              tools run commands from (.claude, .mcp.json, .vscode, git hooks and attributes...) only
//              by a person choosing to. At most 5 workers' changes wait in a session at once.
//   Cleanup    A copy and its branch go once it's applied, discarded or stopped (a read-only one
//              once it has answered), and at start any left from before, by records kept beside the
//              copies (never by what's in them). Turning a session's subagents off stops its runs.
//   Processes  Each worker and check in a process group of its own: Stop and a timeout end all of
//              it. At most 3 at once for a session and 6 in all, counted by what's really running.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { ROOT, NODE, IS_WIN, DATA, HOME, dataFile, ensureDir, writeFileAtomic } from './paths.js'
import { installed, adapter, loginPath, writeKeptSettings } from './agents.js'
import { providerEnv, subscriptions, HINTS } from './providers.js'
import { agentEnv } from './runtime/spawn.js'
import { launch as launchCli, isLimit } from './consult.js'
import * as accounts from './accounts.js'
import { copyIncluded } from './worktrees.js'
import { git as gitSafe, withFiles } from './gitsafe.js'
import * as usagelog from './usagelog.js'
import * as aiConsent from './aiconsent.js'

export const SERVER = 'bridge_subagents'
export const DIR = dataFile('subagent-tools')
export const SCRIPT = path.join(ROOT, 'server', 'subagentmcp.js')
const CONFIG_FILE = path.join(DATA, 'subagents-config.json')
// Each run's copy of the folder (<id>/) with its record beside it (<id>.json), and what a run writes
// for a moment (Codex's answer, a git index): Bridge AI's own folders, not the shared temp folder.
const TREES = dataFile('subagent-worktrees')
const TMP = dataFile('subagent-tmp')
const BOT_RUNS = new Set(['read', 'change', 'owner'])
const VALID_MODEL = /^[A-Za-z0-9][\w.:/@[\]-]{0,99}$/
export const MAX_PER_PANE = 3
export const MAX_ALL = 6
// Workers' changes kept for a session at once, waiting to be applied or discarded.
export const MAX_KEPT = 5
// Worker runs a session starts before the next waits for a person's OK to keep going (and each OK
// allows as many more), so an agent can't spend your subscriptions on and on unseen.
export const RUN_BUDGET = 10
// What was waiting on you, kept so a restart can say it was set aside: id, title and time only.
const ASIDE_FILE = dataFile('subagents-waiting.json')
const MAX_HISTORY_PER_PANE = 20
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000
const MAX_TIMEOUT_MS = 10 * 60 * 1000
const VERIFY_TIMEOUT_MS = 2 * 60 * 1000
// (The tests' own, shorter, for a worker's and a check's time running out.)
const testTimeout = () => Number(process.env.BRIDGE_TEST_SUBAGENT_TIMEOUT_MS) || 0
// A check's command, as the person reads it before it runs: one line of printable ASCII (letters,
// digits, spaces and punctuation), so nothing in it hides the rest, turns it around or only looks
// like what it says (no line breaks, tabs, control, invisible, combining or look-alike characters).
const PLAIN = /^[\x20-\x7e]*$/
// What's worth a second look in one, said on its card (codes, worded by the app): text piped into a
// shell or an interpreter, decoded text, eval, ANSI-C quoting, and a download.
const WARNS = [
  ['shell', /\|\s*(?:sudo\s+|env\s+|exec\s+)*(?:\/\S*\/)?(?:sh|bash|zsh|dash|ksh|fish|csh|tcsh|node|deno|bun|python\d*(?:\.\d+)?|perl|ruby|php|lua|osascript|pwsh|powershell|source|\.)(?:\s|$|;|\)|\|)/],
  ['decode', /\bbase64\b[^|;&]*\s(?:-d|-D|--decode)\b|\bxxd\b[^|;&]*\s-r\b|\bopenssl\b[^|;&]*\b(?:base64|enc)\b[^|;&]*\s-d\b/],
  ['eval', /(?:^|[\s;&|(`$])eval(?:\s|$)/],
  ['escape', /\$'/],
  ['fetch', /(?:^|[\s;&|(`$])(?:curl|wget)(?:\s|$)/],
]
export const warningsOf = (cmd) => WARNS.filter(([, re]) => re.test(String(cmd || ''))).map(([code]) => code)
const howLong = (ms) => (ms >= 60_000 ? `${Math.round(ms / 60_000)} minutes` : `${Math.round(ms / 1000)} seconds`)
const MAX_PATCH_BYTES = 256 * 1024
const PREVIEW_PATCH_CHARS = 12_000
// How long get_subagent(wait) waits on a person's answer before it says it's still waiting.
const PERSON_WAIT_MS = 5 * 60 * 1000
// Claude Code's tools allowed without asking: the two that only look.
export const PRE_APPROVED = ['list_worker_models', 'get_subagent']
// Who the commits of a subagent's work and of your folder as it was are by (they stay on this
// computer: never on a branch of yours, gone with the copy).
const IDENT = { GIT_AUTHOR_NAME: 'Bridge AI', GIT_AUTHOR_EMAIL: 'subagent@bridge-ai.invalid', GIT_COMMITTER_NAME: 'Bridge AI', GIT_COMMITTER_EMAIL: 'subagent@bridge-ai.invalid' } // private-ok: a made-up address on a reserved domain, for commits that never leave this computer

// Orchestrator CLIs that take an MCP server for one session without changing their settings.
const MCP_KINDS = { claude: true, agy: true, codex: !IS_WIN }

// Worker CLIs, by what each can be held to, with flags the app already gives these CLIs elsewhere:
//   readonly  reads and answers, nothing else: Claude Code as a bot's answer runs (agents.js
//             access('read'): only Read, Grep and Glob, the rest refused, none of the folder's own
//             settings or MCP servers, Bridge AI's kept settings); Codex's read-only sandbox.
//   worktree  edits held to the folder it starts in, and no commands: Claude Code as a bot's change
//             runs (access('change'): file tools only, edits allowed in its own folder alone, the
//             rest refused, the same settings); Codex's workspace-write sandbox.
//   Codex has none of your MCP servers either, and its sandbox no network, whatever your Codex
//   settings say (-c, as the screen tools' -c is given).
// The others (Antigravity CLI, Gemini CLI, Grok, Cursor Agent, OpenCode, Copilot, Qwen Code) aren't
// offered as workers: there's no flag the app knows for them that keeps them so, or keeps them
// from the folder's own settings and MCP servers.
const withModel = (flag, model) => (model ? [flag, model] : [])
const claudeAs = (lvl) => adapter('claude').access(lvl, { dirs: [] })
const CODEX_HELD = ['-c', 'mcp_servers={}', '-c', 'sandbox_workspace_write.network_access=false']
export const WORKERS = {
  claude: {
    readonly: (prompt, model) => ['-p', prompt, '--output-format', 'json', ...withModel('--model', model), ...claudeAs('read')],
    worktree: (prompt, model) => ['-p', prompt, '--output-format', 'json', ...withModel('--model', model), ...claudeAs('change')],
  },
  codex: {
    readonly: (prompt, model, outFile) => ['exec', '--json', '--skip-git-repo-check', '-s', 'read-only', ...CODEX_HELD, '-o', outFile, ...withModel('-m', model), prompt],
    worktree: (prompt, model, outFile) => ['exec', '--json', '--skip-git-repo-check', '-s', 'workspace-write', ...CODEX_HELD, '-o', outFile, ...withModel('-m', model), prompt],
  },
}
export const modesOf = (kind) => Object.keys(WORKERS[kind] || {})
const MODE_NAME = { readonly: 'read-only', worktree: 'in its own copy of the folder' }

let reach = () => null
let findAgentFn = async () => null
let modelsForFn = async () => ({ models: [], labels: {}, defaultModel: null })
let notifyFleet = () => {}

// (key: Bridge AI's own, no longer used here: each attachment has a key of its own.)
export function configure({ url, findAgent, modelsFor, onUpdate } = {}) {
  if (url) reach = url
  if (findAgent) findAgentFn = findAgent
  if (modelsFor) modelsForFn = modelsFor
  if (onUpdate) notifyFleet = onUpdate
}

// What the pane may do without asking, as it was started: 'full', 'edits' or 'ask' (its level from
// the runtime, index.js; else what the fleet says).
export function levelOf(agent) {
  const l = agent?.level ?? (agent?.free ? 'full' : agent?.access)
  return l === 'full' ? 'full' : l === 'edits' ? 'edits' : 'ask'
}
const plain = (message, code = null, status = null) => Object.assign(new Error(message), code ? { code } : {}, status ? { status } : {})

// ---------- Each session's lineup ----------

let savedConfigs = null
function loadConfigs() {
  if (savedConfigs) return savedConfigs
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'))
    savedConfigs = raw && typeof raw === 'object' ? raw : {}
  } catch {
    savedConfigs = {}
  }
  return savedConfigs
}
function persistConfigs() {
  try {
    ensureDir(DATA)
    const entries = Object.entries(loadConfigs()).slice(-200)
    writeFileAtomic(CONFIG_FILE, `${JSON.stringify(Object.fromEntries(entries), null, 2)}\n`, { mode: 0o600 })
  } catch { /* kept in memory until the next change */ }
}

// A lineup as kept: [{ kind, model?, account? }], only kinds that can be workers.
export function sanitizeWorkers(list) {
  if (!Array.isArray(list)) return []
  const seen = new Set()
  const out = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const kind = typeof item.kind === 'string' ? item.kind.trim().toLowerCase() : ''
    if (!kind || !WORKERS[kind]) continue
    const rawModel = typeof item.model === 'string' ? item.model.trim() : ''
    const model = rawModel && rawModel !== 'default' && VALID_MODEL.test(rawModel) ? rawModel : ''
    const account = typeof item.account === 'string' && item.account.trim() ? item.account.trim().slice(0, 80) : ''
    const dedupe = `${kind}:${model}`
    if (seen.has(dedupe)) continue
    seen.add(dedupe)
    out.push({ kind, ...(model ? { model } : {}), ...(account ? { account } : {}) })
    if (out.length >= 8) break
  }
  return out
}

export function getWorkers(paneId) {
  if (!paneId) return []
  return sanitizeWorkers(loadConfigs()[String(paneId)] || [])
}

// Whether `next` has a worker (kind, model and account) that `prev` hasn't: a person's to add.
const workerKey = (w) => `${w.kind}:${w.model || ''}:${w.account || ''}`
export function widens(prev, next) {
  const had = new Set(sanitizeWorkers(prev).map(workerKey))
  return sanitizeWorkers(next).some((w) => !had.has(workerKey(w)))
}

export function setWorkers(paneId, workers) {
  if (!paneId) return []
  const pane = String(paneId)
  const clean = sanitizeWorkers(workers)
  const all = loadConfigs()
  if (clean.length) all[pane] = clean
  else delete all[pane]
  persistConfigs()
  // Off: its key goes, its tools say so, and what it has running or waiting on you stops. On again
  // with its tools still attached: a new key.
  if (!clean.length) {
    disarm(pane)
    for (const r of runsByPane.get(pane)?.values() || []) if (r.status === 'running' || r.status === 'waiting') cancelSubagent(pane, r.id).catch(() => {})
  } else { off.delete(pane); if (!keys.has(pane) && fs.existsSync(keyFile(pane))) arm(pane) }
  notifyFleet()
  return clean
}

// ---------- Each attachment's key, and the CLI flags ----------

export const canHaveMcp = (kind, access = null) => !!MCP_KINDS[kind] && !BOT_RUNS.has(access)

const keys = new Map() // pane -> its attachment's random key
const off = new Set() // panes whose subagents were turned off: no key until they're on again
const safe = (pane) => String(pane).replace(/[^\w.-]+/g, '-').slice(0, 80)
const keyFile = (pane) => path.join(DIR, `${safe(pane)}.json`)
const mcpConfigFile = (pane) => path.join(DIR, `${safe(pane)}.mcp.json`)
const agySettingsFile = (pane) => path.join(DIR, `${safe(pane)}.agy-settings.json`)
const writeKey = (pane, body) => writeFileAtomic(keyFile(pane), `${JSON.stringify({ url: reach(), pane, ...body })}\n`, { mode: 0o600 })

function arm(pane) {
  const key = crypto.randomBytes(32).toString('base64url')
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 })
  writeKey(pane, { key })
  keys.set(pane, key)
  off.delete(pane)
  return key
}
function disarm(pane) {
  keys.delete(pane)
  off.add(pane)
  try { if (fs.existsSync(keyFile(pane))) writeKey(pane, { off: true }) } catch { /* its key is gone from memory all the same */ }
}
// The pane's key now (made if it has none, unless its subagents were turned off: then none).
export const paneKey = (pane) => (off.has(String(pane)) ? '' : keys.get(String(pane)) || arm(String(pane)))

export function keyOk(pane, key) {
  if (typeof pane !== 'string' || !pane || pane.length > 200) return false
  const want = keys.get(pane)
  if (typeof key !== 'string' || !key || !want) return false
  const a = Buffer.from(key)
  const b = Buffer.from(want)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

// As the server starts: each pane's key from its file, while its subagents are on; the others' files
// say off.
export function resetKeys() {
  let names = []
  try { names = fs.readdirSync(DIR) } catch { return }
  for (const f of names) {
    if (!f.endsWith('.json') || f.endsWith('.mcp.json') || f.endsWith('.agy-settings.json')) continue
    try {
      const j = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'))
      if (typeof j?.pane !== 'string' || keyFile(j.pane) !== path.join(DIR, f)) continue
      if (typeof j.key === 'string' && j.key.length >= 32 && getWorkers(j.pane).length) keys.set(j.pane, j.key)
      else if (!j.off) writeKey(j.pane, { off: true })
    } catch { /* not one of these */ }
  }
}

const serverSpec = (pane) => ({
  type: 'stdio',
  command: NODE.bin,
  args: [SCRIPT, keyFile(pane)],
  env: { ...NODE.env },
})

const toml = (v) => (Array.isArray(v) ? `[${v.map((x) => JSON.stringify(String(x))).join(', ')}]`
  : v && typeof v === 'object' ? `{ ${Object.entries(v).map(([k, x]) => `${/^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(k)} = ${JSON.stringify(String(x))}`).join(', ')} }`
    : JSON.stringify(String(v)))

function writeFiles(pane) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 })
  arm(pane)
  const spec = serverSpec(pane)
  writeFileAtomic(mcpConfigFile(pane), `${JSON.stringify({ mcpServers: { [SERVER]: spec } }, null, 2)}\n`, { mode: 0o600 })
  // agy --settings takes a JSON file of settings.json keys (mcpServers).
  writeFileAtomic(agySettingsFile(pane), `${JSON.stringify({ mcpServers: { [SERVER]: { command: spec.command, args: spec.args, ...(Object.keys(spec.env).length ? { env: spec.env } : {}) } } }, null, 2)}\n`, { mode: 0o600 })
}

// The arguments that attach the subagent tools to one orchestrator's start (a new key each time):
// [] when it has no workers picked or can't have them.
export function flags({ kind, access = null, paneId, workers = null } = {}) {
  const list = sanitizeWorkers(workers || getWorkers(paneId))
  if (!paneId || !list.length || !canHaveMcp(kind, access) || !reach()) return []
  try { writeFiles(String(paneId)) } catch (e) { console.log(`Subagent tools for ${paneId}: ${e.message}`); return [] }
  // (Each as one argument, so nothing reads either as the opening message.)
  if (kind === 'claude') return [`--mcp-config=${mcpConfigFile(paneId)}`, `--allowedTools=${PRE_APPROVED.map((n) => `mcp__${SERVER}__${n}`).join(',')}`]
  if (kind === 'agy') return ['--settings', agySettingsFile(paneId)]
  if (kind === 'codex') {
    const s = serverSpec(paneId)
    return [
      '-c', `mcp_servers.${SERVER}.command=${toml(s.command)}`,
      '-c', `mcp_servers.${SERVER}.args=${toml(s.args)}`,
      ...(Object.keys(s.env).length ? ['-c', `mcp_servers.${SERVER}.env=${toml(s.env)}`] : []),
    ]
  }
  return []
}

// ---------- The CLIs that can be workers, for the picker and list_worker_models ----------

// Each installed agent CLI: whether it can be a worker (modes) and why not, whether it can be the
// main agent with these tools (leads), whether it's signed in (false: not, with how to; null: can't
// tell), and its models.
export async function availableProviders() {
  const have = await installed()
  const subs = await subscriptions().catch(() => [])
  const subByKind = new Map(subs.map((s) => [s.kind, s]))
  return Promise.all(have.filter((a) => a.kind !== 'shell' && a.kind !== 'chat').map(async (a) => {
    const modes = modesOf(a.kind)
    const sub = subByKind.get(a.kind)
    const info = modes.length ? await modelsForFn(a.kind).catch(() => null) : null
    return {
      kind: a.kind,
      label: a.label,
      modes,
      leads: canHaveMcp(a.kind),
      ...(modes.length ? {} : { why: `${a.label} can't be a subagent yet: Bridge AI can't hold it to read-only, or to its own copy of your folder.` }),
      signedIn: sub ? (sub.signedIn === false ? false : sub.signedIn === true ? true : null) : null,
      ...(sub?.signedIn === false ? { signIn: HINTS[a.kind] || null } : {}),
      defaultModel: info?.defaultModel || null,
      models: info?.models || a.models || [],
      labels: info?.labels || {},
    }
  }))
}

// ---------- Runs ----------

const runsByPane = new Map() // paneId -> Map<id, run>
const procs = new Map() // run id -> its worker's or check's process, while it runs
const holding = new Set() // run ids at work (making its copy, a worker or a check running): the limits
const waiters = new Map() // run id -> [resolve], for get_subagent(wait)

const paneRuns = (paneId) => {
  const key = String(paneId)
  if (!runsByPane.has(key)) runsByPane.set(key, new Map())
  return runsByPane.get(key)
}
const findRun = (paneId, id) => {
  const run = paneRuns(paneId).get(String(id || ''))
  if (!run) throw plain(`There's no subagent "${String(id || '').slice(0, 80)}" in this session.`, 'notFound', 404)
  return run
}
function trimHistory(paneId) {
  const m = paneRuns(paneId)
  if (m.size <= MAX_HISTORY_PER_PANE) return
  const old = [...m.values()].filter((r) => ['done', 'failed', 'stopped', 'setAside'].includes(r.status) && !r.tree && !r.kept).sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt))
  while (m.size > MAX_HISTORY_PER_PANE && old.length) m.delete(old.shift().id)
}
const now = () => new Date().toISOString()
// A step in the run's list, and everyone told (the tray, get_subagent waiting on it).
function note(run, step = null) {
  if (step) run.steps.push({ ts: now(), ...step })
  run.updatedAt = now()
  keepAside()
  const w = waiters.get(run.id)
  if (w) { waiters.delete(run.id); for (const r of w) r() }
  notifyFleet()
}
const changed = (run, ms) => new Promise((resolve) => {
  const list = waiters.get(run.id) || []
  list.push(resolve)
  waiters.set(run.id, list)
  if (ms) setTimeout(resolve, ms).unref?.()
})
// Each session's runs so far, and how many it may start before the next waits for a person.
const budgets = new Map() // paneId -> { used, allowed }
const budgetOf = (paneId) => {
  const key = String(paneId)
  if (!budgets.has(key)) budgets.set(key, { used: 0, allowed: RUN_BUDGET })
  return budgets.get(key)
}
// A person's answer to "Keep going?": OK allows RUN_BUDGET more and starts what waited; no stops it.
export async function answerBudget(paneId, { ok }) {
  const waiting = [...paneRuns(paneId).values()].filter((r) => r.needs === 'budget' && r.status === 'waiting')
  if (!waiting.length) throw plain('Nothing is waiting for your OK to keep going.', 'stale', 409)
  if (!ok) {
    for (const r of waiting) {
      r.aborted = true
      r.needs = null
      r.status = 'stopped'
      note(r, { kind: 'text', text: 'You chose not to run more subagents in this session.' })
    }
    return { ok: false, message: 'No more subagent runs for now.' }
  }
  const b = budgetOf(paneId)
  b.allowed = b.used + RUN_BUDGET
  for (const r of waiting) {
    try { hold(paneId, r.id); r.begin() } catch (e) { r.needs = null; await failed(r, e) }
  }
  return { ok: true, message: `OK: ${RUN_BUDGET} more subagent runs in this session.` }
}

// What waits on you (a check, an apply, "Keep going?") or has work kept, in a file of its own, so the
// next start can say it was set aside rather than say nothing: its id, title and time, no paths.
let asideSaid = null
function keepAside() {
  const list = []
  for (const [pane, m] of runsByPane) for (const r of m.values()) if (r.status === 'waiting' || (r.kept && !r.applied)) list.push({ id: r.id, pane, title: r.role, at: r.updatedAt })
  const text = `${JSON.stringify(list)}\n`
  if (text === asideSaid) return
  asideSaid = text
  try { ensureDir(DATA); writeFileAtomic(ASIDE_FILE, text, { mode: 0o600 }) } catch { /* said next time */ }
}
// As the server starts: what was waiting then, shown as set aside (the sweep removes its work).
export function restoreSetAside() {
  let list = []
  try { list = JSON.parse(fs.readFileSync(ASIDE_FILE, 'utf8')) } catch { return 0 }
  let n = 0
  for (const x of Array.isArray(list) ? list : []) {
    if (typeof x?.id !== 'string' || !/^ms-[\w-]+$/.test(x.id) || typeof x.pane !== 'string' || paneRuns(x.pane).has(x.id)) continue
    const at = typeof x.at === 'string' && !Number.isNaN(Date.parse(x.at)) ? x.at : now()
    paneRuns(x.pane).set(x.id, {
      id: x.id, paneId: x.pane, provider: null, providerLabel: 'Subagent', model: null, role: String(x.title || 'Subagent').slice(0, 80), mode: null, brief: null,
      status: 'setAside', needs: null, startedAt: at, updatedAt: at, steps: [{ kind: 'text', text: 'Set aside when Bridge AI restarted.', ts: now() }],
      result: null, usage: null, error: null, quality: null, check: null, blocked: null, applied: null, tree: null, kept: null, commit: null, patch: null, patchPreview: null,
    })
    n++
  }
  asideSaid = null
  keepAside()
  return n
}
const keptIn = (paneId) => [...paneRuns(paneId).values()].filter((r) => r.mode === 'worktree' && !r.applied && (r.tree || r.kept)).length
const busyIn = (paneId) => [...holding].filter((id) => paneRuns(paneId).has(id)).length
function hold(paneId, id) {
  if (busyIn(paneId) >= MAX_PER_PANE) throw plain(`${MAX_PER_PANE} subagents are already at work for this session. Wait for one to finish, or stop one.`, 'limit', 429)
  if (holding.size >= MAX_ALL) throw plain(`${MAX_ALL} subagents are already at work across your sessions. Wait for one to finish, or stop one.`, 'limit', 429)
  holding.add(id)
}

// ---------- git ----------

// Every git run here is gitsafe.js's: nothing a repository's own settings name runs (an agent that
// may write only in its own folder can write those: its .git/config, a .gitattributes), whether in
// your repository or in a subagent's copy. git(dir, args): what git keeps (refs, commits, a worktree
// made or removed), never a file's contents: { ok, out, err, refused }, with refused (and why in err)
// when gitsafe wouldn't run it. What reads or writes the folder's files goes through withFiles, with
// Bridge AI's own copy of the repository's settings, so none of its filters or merge drivers run.
const git = (dir, args, o = {}) => gitSafe(dir, args, o)
// In a repository's own git folder: a subagent's kept work, by its ref.
const inGitDir = (common, args, o = {}) => gitSafe(null, args, { ...o, prefix: [`--git-dir=${common}`] })
// What git keeps of a subagent's copy, by its git folder as recorded when it was made: never by what's
// in it (its .git file).
const gitIn = (t, args, o = {}) => gitSafe(t.folder, [`--git-dir=${t.admin}`, `--work-tree=${t.folder}`, ...args], o)
const realOf = (p) => { try { return fs.realpathSync(p) } catch { return path.resolve(p) } }

// Why gitsafe wouldn't make a copy (git()'s { refused, err }), in a subagent's words: what isn't made.
function refusedCopy(r, what) {
  const filter = /filter "([^"]+)"/.exec(r.err || '')?.[1]
  const why = r.refused === 'filters' ? `This repository's own git settings have a program of their own write its files as they're checked out${filter ? ` (filter "${filter}")` : ''}, which Bridge AI doesn't run`
    : r.refused === 'brings' ? 'This repository\'s own git settings bring in another file of settings, which could have git run a program of theirs'
      : r.refused === 'many' ? 'This repository\'s own git settings name more hooks and filters than Bridge AI turns off'
        : 'Git couldn\'t read this repository\'s settings'
  return plain(`${why}, so ${what}. Change those settings in a terminal to use subagents here.`, 'gitSafe')
}
const ELSEWHERE = 'This repository\'s git settings keep its files in another folder, so a subagent can\'t have its own copy of it.'

const tmpFile = (what) => { fs.mkdirSync(TMP, { recursive: true, mode: 0o700 }); return path.join(TMP, `${what}-${crypto.randomBytes(6).toString('hex')}`) }
const inside = (p, root) => path.resolve(p).startsWith(path.resolve(root) + path.sep)

// Your folder's tracked files as they are now, uncommitted changes too, as a commit (HEAD itself
// when nothing changed), made with an index of its own: your checkout and its index untouched. Its
// files are read with Bridge AI's own copy of the repository's settings (withFiles): none of the
// repository's filters run on them. (No signature on it: it never leaves this computer.)
async function snapshot(top) {
  const idx = tmpFile('index')
  try {
    const r = await withFiles(top, async (run, { gitDir, sha }) => {
      if (!sha) return { noCommit: true }
      try { fs.copyFileSync(path.join(gitDir, 'index'), idx) } catch { /* none yet */ }
      const env = { GIT_INDEX_FILE: idx }
      if (!(await run(['add', '-u'], { write: true, env })).ok) return { head: sha }
      const tree = (await run(['write-tree'], { write: true, env })).out.trim()
      if (!tree || tree === (await run(['rev-parse', `${sha}^{tree}`])).out.trim()) return { head: sha }
      const c = await run(['commit-tree', '--no-gpg-sign', tree, '-p', sha, '-m', 'Your folder as it was (Bridge AI subagent)'], { write: true, env: IDENT })
      return { head: c.ok ? c.out.trim() : sha }
    })
    if (r.noCommit) throw plain("This folder's repository has no commits yet, so a subagent has nothing to start from.", 'noCommit')
    if (r.skipped) throw plain(ELSEWHERE, 'copy')
    if (!r.head) {
      console.log(`Subagent snapshot: ${r.err || 'no answer'}`)
      throw plain("Git couldn't make the subagent its own copy of this folder.", 'copy')
    }
    return r.head
  } finally {
    fs.rmSync(idx, { force: true })
  }
}

// Where the copies are: outside Bridge AI's data folder (its keys and every session's subagent
// tools' files), in your own cache folder, a folder for each session, each 0700: on a Mac
// ~/Library/Caches/Bridge AI/subagents, on Linux $XDG_CACHE_HOME (~/.cache)/bridge-ai/subagents,
// on Windows %LOCALAPPDATA%\Bridge AI\subagents. (A data folder moved with BRIDGE_HOME has them
// beside it instead, <data>-subagents: never the shared temp folder.) Their records stay in the
// data folder (TREES), for the sweep.
function copiesRoot() {
  const base = process.env.BRIDGE_HOME ? `${DATA}-subagents`
    : process.platform === 'darwin' ? path.join(HOME, 'Library', 'Caches', 'Bridge AI', 'subagents')
      : IS_WIN ? path.join(process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local'), 'Bridge AI', 'subagents')
        : path.join(process.env.XDG_CACHE_HOME || path.join(HOME, '.cache'), 'bridge-ai', 'subagents')
  fs.mkdirSync(base, { recursive: true, mode: 0o700 })
  try { fs.chmodSync(base, 0o700) } catch { /* Windows */ }
  return fs.realpathSync(base)
}
const sessionDir = (paneId) => {
  const dir = path.join(copiesRoot(), safe(paneId))
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}
const recordsDir = () => { fs.mkdirSync(TREES, { recursive: true, mode: 0o700 }); return fs.realpathSync(TREES) }
// What a worker's work is kept as until it's applied or discarded: a ref of its own, never a branch
// (git push --all, branch lists and git apps don't show it).
const REF = (id) => `refs/bridge-subagent/${id}`

// A subagent's own copy of the folder: a worktree (no branch) from your folder as it is now, in its
// session's folder (copiesRoot), with its record in the data folder (for the sweep).
async function makeCopy(run, cwd, { includes = false } = {}) {
  const top0 = await git(cwd, ['rev-parse', '--show-toplevel'])
  if (!top0.ok) throw plain('A subagent works in a copy of a git repository, and this folder is not in one.', 'noRepo')
  const top = path.resolve(top0.out.trim())
  const real = realOf
  const common = real((await git(top, ['rev-parse', '--path-format=absolute', '--git-common-dir'])).out.trim())
  const base = await snapshot(top)
  const folder = path.join(sessionDir(run.paneId), run.id)
  const ref = REF(run.id)
  const record = path.join(recordsDir(), `${run.id}.json`)
  // (Written first: a server stopped midway leaves what the sweep needs to tidy it.)
  writeFileAtomic(record, `${JSON.stringify({ top, common, folder, ref, admin: null })}\n`, { mode: 0o600 })
  // (gitsafe: none of the repository's hooks or filters run as it's checked out, or it isn't made.)
  const add = await git(top, ['worktree', 'add', '--detach', folder, base])
  if (!add.ok) {
    console.log(`Subagent ${run.id}: git worktree add: ${add.err}`)
    await removeCopy({ top, common, folder, ref, admin: null, record })
    throw add.refused ? refusedCopy(add, 'a subagent can\'t have its own copy of this folder') : plain("Git couldn't make the subagent its own copy of this folder.", 'copy')
  }
  let dotgit = ''
  try { dotgit = fs.readFileSync(path.join(folder, '.git'), 'utf8') } catch { /* below */ }
  const admin = /^gitdir: (.+)$/m.exec(dotgit)?.[1]?.trim()
  const t = { top, common, folder, ref, base, record, dotgit, admin: admin ? real(path.resolve(folder, admin)) : null }
  writeFileAtomic(record, `${JSON.stringify({ top, common, folder, ref, admin: t.admin })}\n`, { mode: 0o600 })
  if (!t.admin || !inside(t.admin, path.join(common, 'worktrees'))) {
    await removeCopy(t)
    throw plain("Git couldn't make the subagent its own copy of this folder.", 'copy')
  }
  if (includes) await copyIncluded(top, folder).catch(() => 0)
  t.sub = path.relative(top, real(cwd))
  const sub = path.join(folder, t.sub)
  t.cwd = fs.existsSync(sub) && inside(sub, folder) ? sub : folder
  return t
}
// Once the worker is done (its process group gone) and its work is a commit: its copy goes, and its
// ref keeps that commit until it's applied or discarded. Nothing the worker left behind in its
// copy, or left running there, is checked or applied from then on.
async function keepOnly(run) {
  const t = run.tree
  if (inside(t.folder, copiesRoot())) await fs.promises.rm(t.folder, { recursive: true, force: true }).catch(() => {})
  if (t.admin && inside(t.admin, path.join(t.common, 'worktrees'))) await fs.promises.rm(t.admin, { recursive: true, force: true }).catch(() => {})
  const kept = await inGitDir(t.common, ['update-ref', t.ref, run.commit])
  if (!kept.ok) throw kept.refused ? refusedCopy(kept, 'Bridge AI couldn\'t keep what the subagent changed') : plain("Git couldn't keep what the subagent changed.", 'git')
  writeFileAtomic(t.record, `${JSON.stringify({ top: t.top, common: t.common, folder: null, ref: t.ref, admin: null })}\n`, { mode: 0o600 })
  run.kept = { top: t.top, common: t.common, ref: t.ref, base: t.base, record: t.record, sub: t.sub }
  run.tree = null
}
// A fresh checkout of what's kept, for its check: made once it's OK'd, with the files your own
// agents' copies get (.worktreeinclude), and gone once the check has run.
async function makeCheckout(run) {
  const k = run.kept
  const name = `${run.id}-check`
  const folder = path.join(sessionDir(run.paneId), name)
  const record = path.join(recordsDir(), `${name}.json`)
  writeFileAtomic(record, `${JSON.stringify({ top: k.top, common: k.common, folder, ref: null, admin: null })}\n`, { mode: 0o600 })
  const add = await git(k.top, ['worktree', 'add', '--detach', folder, run.commit])
  const real = realOf
  let admin = null
  try { admin = /^gitdir: (.+)$/m.exec(fs.readFileSync(path.join(folder, '.git'), 'utf8'))?.[1]?.trim() } catch { /* below */ }
  const t = { top: k.top, common: k.common, folder, ref: null, record, admin: admin ? real(path.resolve(folder, admin)) : null }
  writeFileAtomic(record, `${JSON.stringify({ top: k.top, common: k.common, folder, ref: null, admin: t.admin })}\n`, { mode: 0o600 })
  if (!add.ok || !t.admin || !inside(t.admin, path.join(k.common, 'worktrees'))) {
    console.log(`Subagent ${run.id}: git worktree add for its check: ${add.err}`)
    await removeCopy(t)
    throw add.refused ? refusedCopy(add, 'its check has no fresh copy of its changes to run in') : plain("Git couldn't make a fresh copy of its changes for the check.", 'copy')
  }
  await copyIncluded(k.top, folder).catch(() => 0)
  const sub = path.join(folder, k.sub || '')
  t.cwd = k.sub && fs.existsSync(sub) && inside(sub, folder) ? sub : folder
  return t
}
// Its .git file as it was made (a worker rewriting it is set aside).
const unchanged = (t) => {
  try { return fs.lstatSync(path.join(t.folder, '.git')).isFile() && fs.readFileSync(path.join(t.folder, '.git'), 'utf8') === t.dotgit } catch { return false }
}
// The copy, its worktree entry and its ref, gone: by its record, never by its .git file. (A record
// from before kept work had a ref of its own names a branch instead: that goes too.)
async function removeCopy(t) {
  if (!t) return
  if (t.folder && inside(t.folder, copiesRoot())) await fs.promises.rm(t.folder, { recursive: true, force: true }).catch(() => {})
  if (t.admin && t.common && inside(t.admin, path.join(t.common, 'worktrees'))) await fs.promises.rm(t.admin, { recursive: true, force: true }).catch(() => {})
  if (t.common && fs.existsSync(t.common)) {
    if (/^refs\/bridge-subagent\/ms-[\w-]+$/.test(t.ref || '')) await inGitDir(t.common, ['update-ref', '-d', t.ref])
    if (/^bridge-subagent\/ms-[\w-]+$/.test(t.branch || '')) await inGitDir(t.common, ['branch', '-D', t.branch])
  }
  if (t.record && inside(t.record, recordsDir())) fs.rmSync(t.record, { force: true })
}
// At start: the copies left from before (a run is kept in memory only, so none is in use), by their
// records; then any folder left in the copies' own folder.
export async function sweep() {
  let names = []
  try { names = await fs.promises.readdir(TREES) } catch { names = [] }
  const records = names.length ? recordsDir() : null
  const root = copiesRoot()
  let n = 0
  for (const f of names.filter((x) => /^ms-[\w-]+\.json$/.test(x))) {
    try {
      const r = JSON.parse(fs.readFileSync(path.join(records, f), 'utf8'))
      const id = f.slice(0, -5)
      // (Only what the record says of itself: its own folder (none once only its commit is kept),
      // entry and ref; a check's checkout has no ref.)
      const check = id.endsWith('-check')
      const folderOk = r.folder === null || (typeof r.folder === 'string' && path.basename(r.folder) === id && inside(r.folder, root))
      const refOk = check ? !r.ref && !r.branch : r.ref === REF(id) || r.branch === `bridge-subagent/${id}`
      if (!folderOk || !refOk) { fs.rmSync(path.join(records, f), { force: true }); continue }
      await removeCopy({ ...r, record: path.join(records, f) })
      n++
    } catch { fs.rmSync(path.join(records, f), { force: true }) }
  }
  for (const s0 of await fs.promises.readdir(root).catch(() => [])) {
    const dir = path.join(root, s0)
    for (const d of await fs.promises.readdir(dir).catch(() => [])) if (/^ms-[\w-]+$/.test(d)) await fs.promises.rm(path.join(dir, d), { recursive: true, force: true }).catch(() => {})
    await fs.promises.rmdir(dir).catch(() => {})
  }
  return n
}

// What the worker made, as a commit from where it started (built with an index of its own, its files
// read with Bridge AI's own copy of the repository's settings: nothing of the copy or the repository
// run); null when it changed nothing. Only with the git folders recorded when the copy was made.
async function commitOf(t, role) {
  const idx = tmpFile('index')
  const READ = "Git couldn't read what the subagent changed."
  const KEEP = "Git couldn't keep what the subagent changed."
  try {
    const r = await withFiles(t.folder, async (run, at) => {
      if (realOf(at.top) !== realOf(t.folder) || realOf(at.gitDir) !== realOf(t.admin) || realOf(at.common) !== realOf(t.common)) return { tampered: true }
      const env = { GIT_INDEX_FILE: idx }
      if (!(await run(['read-tree', t.base], { write: true, env })).ok) return { err: READ }
      if (!(await run(['add', '-A', '--', '.'], { write: true, env, timeout: 120_000 })).ok) return { err: READ }
      const tree = (await run(['write-tree'], { write: true, env })).out.trim()
      if (!tree) return { err: READ }
      if (tree === (await run(['rev-parse', `${t.base}^{tree}`])).out.trim()) return { commit: null }
      const c = await run(['commit-tree', '--no-gpg-sign', tree, '-p', t.base, '-m', `Subagent: ${role}`], { write: true, env: IDENT })
      return c.ok ? { commit: c.out.trim() } : { err: KEEP }
    })
    // (Its git folders not the ones recorded, or kept somewhere else: what's there isn't read.)
    if (r.tampered || r.skipped) throw plain('The subagent changed its copy\'s own git settings, so its work was set aside.', 'tampered')
    if (!('commit' in r)) throw plain(r.err === KEEP ? KEEP : READ, 'git')
    return r.commit
  } finally {
    fs.rmSync(idx, { force: true })
  }
}

// Links it adds or changes that point out of the repository, and repositories put inside it: never
// applied.
async function outsideLinks(t, commit) {
  const raw = await gitIn(t, ['diff', '--raw', '-z', '--no-abbrev', '--no-renames', `${t.base}..${commit}`])
  const parts = raw.out.split('\0')
  const bad = []
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const m = /^:\d+ (\d+) [0-9a-f]+ ([0-9a-f]+) ([A-Z])/.exec(parts[i])
    const file = parts[i + 1]
    if (!m || m[3] === 'D') continue
    if (m[1] === '160000') { bad.push(file); continue }
    if (m[1] !== '120000') continue
    const to = (await gitIn(t, ['cat-file', 'blob', m[2]])).out
    const at = path.posix.normalize(path.posix.join(path.posix.dirname(file), to.replace(/\\/g, '/')))
    if (!to || path.posix.isAbsolute(to) || /^[A-Za-z]:/.test(to) || at === '..' || at.startsWith('../')) bad.push(file)
  }
  return bad
}

// Whether it still fits your folder: git merge-tree against your folder as it is now, from where it
// started (nothing touched; with Bridge AI's own copy of the repository's settings, so no merge
// driver of the repository's runs). { clean, files }; clean with checked false where git can't tell
// (before 2.40), and git apply --check is all there is.
async function overlap(run) {
  const t = run.kept
  const head = await snapshot(t.top).catch(() => null)
  if (!head) return { clean: true, checked: false, files: [] }
  const r = await withFiles(t.top, (g) => g(['-c', 'core.quotePath=false', 'merge-tree', '--write-tree', '--name-only', '--no-messages', `--merge-base=${t.base}`, head, run.commit], { write: true }))
  if (r.ok) return { clean: true, checked: true, files: [] }
  // (A conflict: the tree it would make first, then the files; anything else, git couldn't tell.)
  const lines = String(r.out || '').split('\n')
  if (/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(lines[0].trim())) return { clean: false, checked: true, files: lines.slice(1).map((l) => l.trim()).filter(Boolean).slice(0, 20) }
  return { clean: true, checked: false, files: [] }
}

// ---------- Processes ----------

// A process group's end: Stop, a timeout, the pane closed, and what a finished one left behind.
function killGroup(proc, signal = 'SIGTERM') {
  if (!proc?.pid) return
  if (IS_WIN) {
    if (proc.exitCode === null) execFile('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true }, () => {})
    return
  }
  try { process.kill(-proc.pid, signal) } catch { /* gone */ }
}
function stopProc(id) {
  const proc = procs.get(id)
  if (!proc) return
  killGroup(proc, 'SIGTERM')
  setTimeout(() => killGroup(proc, 'SIGKILL'), 1500).unref?.()
}
// A program in a process group of its own (POSIX; execFile can't start one), its output kept up to
// maxBuffer. Once it has exited, what it left running in its group goes too (a check's background
// job, a worker's shell), which also lets its output end. done(err, stdout, stderr).
function spawnGroup(file, args, { cwd, env, maxBuffer }, done) {
  const proc = spawn(file, args, { cwd, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] })
  const out = []
  const err = []
  let size = 0
  let over = false
  let ended = false
  const take = (into) => (d) => {
    size += d.length
    if (size <= maxBuffer) into.push(d)
    else if (!over) { over = true; killGroup(proc, 'SIGKILL') }
  }
  const finish = (e) => { if (!ended) { ended = true; done(e, Buffer.concat(out).toString(), Buffer.concat(err).toString()) } }
  proc.stdout.on('data', take(out))
  proc.stderr.on('data', take(err))
  proc.on('error', (e) => finish(e))
  proc.on('exit', () => killGroup(proc, 'SIGKILL'))
  proc.on('close', (code, signal) => finish(code === 0 && !over ? null : Object.assign(new Error(over ? 'Its output was too long' : `Exited with ${code ?? signal}`), { code: typeof code === 'number' ? code : null, signal, killed: !!signal })))
  return proc
}
// Run a program in a group of its own: { err, stdout, stderr, timedOut }.
function runGroup(id, file, args, { cwd, env, timeoutMs, maxBuffer = 16 * 1024 * 1024 }) {
  return new Promise((resolve) => {
    let timedOut = false
    let proc = null
    const timer = setTimeout(() => { timedOut = true; stopProc(id) }, timeoutMs)
    const done = (err, stdout, stderr) => {
      clearTimeout(timer)
      procs.delete(id)
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || ''), timedOut })
    }
    try {
      proc = IS_WIN ? launchCli(file, args, { cwd, env, maxBuffer, windowsHide: true }, done) : spawnGroup(file, args, { cwd, env, maxBuffer }, done)
    } catch (e) {
      clearTimeout(timer)
      return resolve({ err: e, stdout: '', stderr: '', timedOut: false })
    }
    procs.set(id, proc)
    proc.stdin?.on('error', () => {})
    proc.stdin?.end()
  })
}
// Bridge AI quitting: no worker or check outlives it.
process.once('exit', () => { for (const p of procs.values()) killGroup(p, 'SIGKILL') })

// ---------- A worker's run ----------

function parseWorkerOutput(kind, stdout, fromFile) {
  const out = String(stdout || '')
  if (kind === 'claude') {
    let j = null
    try { j = JSON.parse(out.trim().split('\n').reverse().find((l) => /^\{.*"type":\s*"result"/.test(l.trim())) || '') } catch { /* plain text */ }
    if (!j || j.type !== 'result') return { text: fromFile ?? out, usage: null, model: null }
    const per = Object.entries(j.modelUsage || {})
    const sum = (k) => per.reduce((s, [, m]) => s + (Number(m[k]) || 0), 0)
    const u = j.usage || {}
    const cached = per.length ? sum('cacheReadInputTokens') : Number(u.cache_read_input_tokens) || 0
    const written = per.length ? sum('cacheCreationInputTokens') : Number(u.cache_creation_input_tokens) || 0
    const topModel = per.sort((a, b) => (b[1].outputTokens || 0) - (a[1].outputTokens || 0))[0]?.[0] || null
    return {
      text: String(j.result ?? ''),
      model: topModel,
      usage: {
        in: (per.length ? sum('inputTokens') : Number(u.input_tokens) || 0) + cached + written,
        out: per.length ? sum('outputTokens') : Number(u.output_tokens) || 0,
        cached,
        written,
        model: topModel,
      },
    }
  }
  if (kind === 'codex') {
    const events = out.split('\n').map((l) => { try { return JSON.parse(l) } catch { return null } }).filter((e) => e && typeof e === 'object')
    const turns = events.filter((e) => e.type === 'turn.completed' && e.usage)
    const said = events.filter((e) => e.type === 'item.completed' && e.item?.type === 'agent_message').map((e) => e.item.text).filter(Boolean)
    const add = (k) => turns.reduce((s, e) => s + (Number(e.usage[k]) || 0), 0)
    const usage = turns.length ? { in: add('input_tokens'), out: add('output_tokens'), cached: add('cached_input_tokens'), written: 0, model: null } : null
    return { text: fromFile ?? (events.length ? said.at(-1) || '' : out), usage, model: null }
  }
  return { text: fromFile ?? out, usage: null, model: null }
}

// git diff --numstat -z --no-renames: "<added>\t<deleted>\t<path>\0" for each file, the path as it
// is (never quoted or escaped, whatever it's called).
function parseDiffNumstat(numstat) {
  let insertions = 0
  let deletions = 0
  const files = []
  for (const rec of String(numstat || '').split('\0')) {
    const m = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(rec.replace(/^\n/, ''))
    if (!m) continue
    files.push(m[3])
    if (/^\d+$/.test(m[1])) insertions += Number(m[1])
    if (/^\d+$/.test(m[2])) deletions += Number(m[2])
  }
  return { files, insertions, deletions }
}

function workerPromptWithGuardrails(prompt, { role, mode, verifyCommand }) {
  const rules = [
    `Role: ${role}`,
    mode === 'readonly'
      ? 'Mode: READ-ONLY. Do not modify files. Return a concise, concrete, high-signal technical response with exact file paths and line numbers.'
      : 'Mode: ISOLATED WORKTREE. Make only the scoped changes required for this subtask. Keep code clean, idiomatic, and well-tested. Do not touch unrelated files or git remotes. You cannot run commands here.',
    verifyCommand ? `After you finish, this check will be run on your changes (once the person allows it): ${verifyCommand}` : null,
    'In your final response, summarize: (1) what you did, (2) files touched or inspected, and (3) any edge cases or follow-ups the orchestrator should review.',
  ].filter(Boolean).join('\n')
  return `${rules}\n\nTask:\n${prompt}`
}

// A worker's message, for the tray: its first line, no paths.
const said = (text) => String(text || '').split('\n').map((l) => l.trim()).find(Boolean)?.replace(/(?:[A-Za-z]:)?(?:[\\/][^\s\\/:'"]+){2,}[\\/]?/g, '…').slice(0, 200) || ''

async function execWorkerOnce(run, { bin, prompt, model, cwd, extraEnv, timeoutMs }) {
  const kind = run.provider
  const outFile = kind === 'codex' ? tmpFile(`codex-${run.id}`) : null
  // (Claude Code's kept settings, in their file: agents.js keptFlags.)
  if (kind === 'claude') writeKeptSettings()
  const args = WORKERS[kind][run.mode](prompt, model || null, outFile)
  const env = agentEnv(await loginPath(), { ...providerEnv(), ...extraEnv })
  const r = await runGroup(run.id, bin, args, { cwd, env, timeoutMs })
  let fromFile = null
  if (outFile) {
    try { fromFile = fs.readFileSync(outFile, 'utf8') } catch { /* not written */ }
    fs.rmSync(outFile, { force: true })
  }
  if (run.aborted) throw plain('Stopped.', 'aborted')
  const parsed = parseWorkerOutput(kind, r.stdout, fromFile)
  const text = String(parsed.text || '').trim()
  if (isLimit(text) || isLimit(r.stderr)) throw Object.assign(plain(`${adapter(kind).label} is at its usage limit.`, 'limit'), { said: (text || r.stderr).slice(0, 200) })
  if (r.timedOut) throw plain(`${adapter(kind).label} took longer than ${howLong(timeoutMs)}, so it was stopped.`, 'timeout')
  if (r.err) {
    const why = said(r.stderr) || said(text)
    throw Object.assign(plain(why ? `${adapter(kind).label} stopped with an error: ${why}` : `${adapter(kind).label} stopped with an error.`, 'exit'), { detail: String(r.stderr || text || '').trim().slice(0, 600) })
  }
  return { text: text || '(no output)', usage: parsed.usage, model: parsed.model }
}

// The pane's own account for a worker of its own kind; else the one new agents start on, then the
// next with room at a limit.
async function runWorker(run, opts) {
  aiConsent.needAgent(run.provider, 'subagent')
  const ids = opts.account ? [opts.account] : accounts.supports(run.provider) ? accounts.forRun(run.provider) : [null]
  let lastErr = null
  for (const acctId of ids) {
    try {
      return await execWorkerOnce(run, { ...opts, extraEnv: acctId ? accounts.envFor(run.provider, acctId) : {} })
    } catch (e) {
      if (e.code !== 'limit') throw e
      lastErr = e
    }
  }
  throw lastErr || plain(`${adapter(run.provider).label} is at its usage limit.`, 'limit')
}

// Which of the person's workers a call means: by kind and model, only from the lineup.
function pickWorker(lineup, input) {
  const names = lineup.map((w) => (w.model ? `${w.kind} (${w.model})` : w.kind)).join(', ')
  const kind = typeof input.kind === 'string' ? input.kind.trim().toLowerCase() : ''
  const ofKind = kind ? lineup.filter((w) => w.kind === kind) : lineup
  if (!ofKind.length) throw plain(`"${kind.slice(0, 40)}" isn't one of the workers the person picked for this session. You can use: ${names}.`, 'notPicked', 403)
  const rawModel = typeof input.model === 'string' ? input.model.trim() : ''
  if (!rawModel || rawModel === 'default') return ofKind[0]
  if (!VALID_MODEL.test(rawModel)) throw plain('That model name isn\'t one a worker takes.', 'badModel', 400)
  const w = ofKind.find((x) => x.model === rawModel)
  if (!w) throw plain(`The person picked ${ofKind.map((x) => `${x.kind} on ${x.model || 'its default model'}`).join(', ')} for this session, not ${rawModel}. You can use: ${names}.`, 'notPicked', 403)
  return w
}

export async function runSubagent(paneId, input = {}) {
  const agent = await findAgentFn(String(paneId)).catch(() => null)
  if (!agent?.cwd) throw plain('This session was not found in Bridge AI.', 'notFound', 404)
  const lineup = getWorkers(paneId)
  if (!lineup.length) throw plain('Subagents are off for this session. The person turns them on in its Subagents menu.', 'off', 403)
  const w = pickWorker(lineup, input || {})
  const kind = w.kind
  const label = adapter(kind).label
  const mode = input.mode === 'worktree' ? 'worktree' : 'readonly'
  if (!WORKERS[kind][mode]) {
    const can = lineup.filter((x) => WORKERS[x.kind][mode]).map((x) => x.kind)
    throw plain(`${label} can't work ${MODE_NAME[mode]}: it has no mode that holds it to that.${can.length ? ` Use ${[...new Set(can)].join(' or ')} for that.` : ''}`, 'mode', 400)
  }
  const found = (await installed()).find((a) => a.kind === kind)
  if (!found) throw plain(`${label} isn't installed on this computer any more.`, 'notInstalled', 400)
  const role = String(input.role || `${label} subtask`).replace(/\s+/g, ' ').trim().slice(0, 80)
  const prompt = String(input.prompt || '').trim().slice(0, 32_000)
  if (!prompt) throw plain('Give the subagent a prompt: what it should do.', 'prompt', 400)
  // (Checked as given, before anything is taken off it: a BOM or a line break at either end too.)
  const givenCommand = mode === 'worktree' && typeof input.verifyCommand === 'string' ? input.verifyCommand : ''
  const verifyCommand = givenCommand.replace(/^ +| +$/g, '')
  // (Shown whole to the person before it runs: one line of plain text, nothing in it that hides the
  // rest or turns it around.)
  if (verifyCommand.length > 500) throw plain('verifyCommand is too long: at most 500 characters.', 'command', 400)
  if (!PLAIN.test(givenCommand)) throw plain('verifyCommand must be one line of plain ASCII text: letters, digits, spaces and punctuation only (no line breaks, tabs, accented letters, or invisible or look-alike characters).', 'command', 400)
  const timeoutMs = testTimeout() || Math.min(MAX_TIMEOUT_MS, Math.max(30_000, Number(input.timeoutSeconds || 0) * 1000 || DEFAULT_TIMEOUT_MS))

  if (mode === 'worktree' && keptIn(paneId) >= MAX_KEPT) throw plain(`${MAX_KEPT} subagents' changes in this session are waiting to be applied or discarded. Apply or discard one (on the Subagents card, or with apply_subagent) before starting another that changes files.`, 'kept', 429)
  const id = `ms-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`
  const map = paneRuns(paneId)
  const budget = budgetOf(paneId)
  // Past this session's runs, it waits for a person's OK to keep going (and holds no place till then).
  const overBudget = budget.used >= budget.allowed
  // (Counted by what's at work, so one stopped but still ending holds its place until it has.)
  if (!overBudget) hold(paneId, id)
  const run = {
    id,
    paneId: String(paneId),
    provider: kind,
    providerLabel: label,
    model: w.model || null,
    role,
    mode,
    brief: prompt.slice(0, 1200),
    verifyCommand: verifyCommand || null,
    status: overBudget ? 'waiting' : 'running',
    needs: overBudget ? 'budget' : null,
    startedAt: now(),
    updatedAt: now(),
    steps: [],
    result: null,
    usage: null,
    error: null,
    detail: null,
    tree: null,
    kept: null,
    checkTree: null,
    held: null,
    runs: null,
    commit: null,
    patch: null,
    patchPreview: null,
    quality: null,
    check: null,
    blocked: null,
    applied: null,
    aborted: false,
  }
  map.set(id, run)
  trimHistory(paneId)
  const starting = mode === 'worktree' ? `Starting ${label}${w.model ? ` (${w.model})` : ''} in its own copy of your folder…` : `Starting ${label}${w.model ? ` (${w.model})` : ''}, read-only…`

  const go = async () => {
    try {
      run.tree = await makeCopy(run, agent.cwd, { includes: mode === 'worktree' })
      if (run.aborted) throw plain('Stopped.', 'aborted')
      note(run, { kind: 'tool', tool: mode === 'worktree' ? 'Copy' : 'Read-only copy', hint: 'Your folder as it is now' })
      const res = await runWorker(run, {
        bin: found.path,
        prompt: workerPromptWithGuardrails(prompt, { role, mode, verifyCommand }),
        model: w.model,
        cwd: run.tree.cwd,
        account: w.account || (kind === agent.kind && agent.accountId ? agent.accountId : null),
        timeoutMs,
      })
      if (run.aborted) throw plain('Stopped.', 'aborted')
      run.result = res.text.slice(0, 16_000)
      run.usage = res.usage || null
      if (res.model) run.model = res.model
      if (res.usage) {
        try { usagelog.record({ id: `${kind}:${res.model || w.model || 'default'}`, feature: 'subagent', usage: res.usage, ms: Date.now() - Date.parse(run.startedAt) }) } catch { /* not counted */ }
      }
      if (mode === 'readonly') {
        await removeCopy(run.tree)
        run.tree = null
        return settle(run, 'done', 'Answered, read-only.')
      }
      await collect(run)
      if (run.aborted) throw plain('Stopped.', 'aborted')
      if (!run.commit) {
        await removeCopy(run.tree)
        run.tree = null
        return settle(run, 'done', 'Finished without changing any files.')
      }
      await keepOnly(run)
      if (run.aborted) throw plain('Stopped.', 'aborted')
      if (!verifyCommand) return settle(run, 'done', `Finished: ${changedLine(run)}. No check was given.`)
      run.check = { command: verifyCommand, state: 'waiting', exitCode: null, output: null, warn: warningsOf(verifyCommand) }
      // (On Full access it runs now, in the place this run holds; else it waits for a person.)
      if (levelOf(await findAgentFn(String(paneId)).catch(() => agent)) === 'full') return await verify(run)
      if (run.aborted) throw plain('Stopped.', 'aborted')
      run.status = 'waiting'
      run.needs = 'verify'
      note(run, { kind: 'text', text: `Finished: ${changedLine(run)}. Its check waits for your OK.` })
      return packet(run)
    } catch (e) {
      return failed(run, e)
    } finally {
      holding.delete(id)
    }
  }
  // Its start: now, or once a person OKs more runs this session (answerBudget; its place held then).
  run.begin = () => {
    budget.used++
    run.status = 'running'
    run.needs = null
    note(run, { kind: 'text', text: starting })
    run.work = go()
    return run.work
  }
  if (overBudget) {
    note(run, { kind: 'text', text: `${budget.used} subagent runs this session: this one waits for your OK to keep going.` })
    return { ...packet(run), message: `This session has run ${budget.used} subagents, so this one waits for the person's OK on the Subagents card ("Keep going?") before it starts. Call get_subagent with id="${id}" and wait=true to hear when they answer.` }
  }
  const work = run.begin()
  if (input.background) {
    return {
      id,
      status: 'running',
      provider: kind,
      providerLabel: label,
      model: run.model,
      role,
      mode,
      message: `Subagent "${role}" started in the background on ${label}${run.model ? ` (${run.model})` : ''}. Call get_subagent with id="${id}" and wait=true for its result.`,
    }
  }
  return work
}

// A run's end, unless it was stopped meanwhile (Stop's word stands).
function settle(run, status, text) {
  if (run.aborted) return failed(run, plain('Stopped.', 'aborted'))
  run.status = status
  note(run, { kind: 'text', text })
  return packet(run)
}
const filesSaid = (n) => `${n} file${n === 1 ? '' : 's'}`
const changedLine = (run) => `${filesSaid(run.quality?.filesChanged?.length || 0)} (+${run.quality?.insertions || 0} -${run.quality?.deletions || 0})`

// What a worker changed, from its copy: the commit, the diff, and whether it can be applied at all.
async function collect(run) {
  const t = run.tree
  if (!unchanged(t)) {
    run.blocked = 'The subagent changed its copy\'s own git settings, so its work was set aside.'
    throw plain(run.blocked, 'tampered')
  }
  run.commit = await commitOf(t, run.role)
  if (!run.commit) { run.quality = { filesChanged: [], insertions: 0, deletions: 0, diffStat: '', warnings: [] }; return }
  const range = [`${t.base}..${run.commit}`]
  const NO_PROG = ['--no-ext-diff', '--no-textconv', '--no-color']
  const [statRes, numRes, diffRes] = await Promise.all([
    gitIn(t, ['-c', 'core.quotePath=false', 'diff', ...NO_PROG, '--stat', ...range]),
    gitIn(t, ['diff', ...NO_PROG, '--numstat', '-z', '--no-renames', ...range]),
    gitIn(t, ['diff', ...NO_PROG, '--binary', ...range]),
  ])
  const { files, insertions, deletions } = parseDiffNumstat(numRes.out)
  const patch = diffRes.ok ? diffRes.out : ''
  const big = Buffer.byteLength(patch, 'utf8') > MAX_PATCH_BYTES
  run.patch = big ? null : patch
  run.patchPreview = patch ? patch.slice(0, PREVIEW_PATCH_CHARS) : null
  const warnings = []
  if (big) warnings.push('Its changes are over 256 KB, too large to apply from here.')
  const links = await outsideLinks(t, run.commit)
  if (links.length) run.blocked = `It adds a link to somewhere outside your project (${links.slice(0, 3).join(', ')}), so it can't be applied.`
  else if (big) run.blocked = 'Its changes are over 256 KB, too large to apply from here.'
  run.quality = { filesChanged: files, insertions, deletions, diffStat: statRes.out.trim().slice(0, 2000), warnings }
  run.held = files.filter(heldFile).slice(0, 20)
  run.runs = files.filter(runnableFile).slice(0, 40)
}
// A path as a disk that ignores case and Unicode's forms would take it: .Claude/settings.json is
// .claude/settings.json on a Mac.
const asFound = (f) => String(f).normalize('NFC').toLowerCase()
// Settings that tools (agents, editors, git) run commands from by themselves: a change to them is
// applied only by a person choosing to.
// (Folders, anywhere in the path: agents' and editors' own (.claude, .cursor, .vscode...), git hooks
// (.husky, .githooks, .lefthook), dev containers and CI (.github, .circleci); files: MCP servers,
// direnv, git attributes and submodules, CI, commit hooks (pre-commit, lefthook, overcommit), and
// package managers' settings (.npmrc's node-options, .yarnrc's yarnPath).)
const TOOL_DIRS = new Set(['.claude', '.gemini', '.codex', '.cursor', '.windsurf', '.zed', '.continue', '.vscode', '.idea', '.devcontainer', '.husky', '.githooks', '.github', '.circleci'])
const TOOL_FILES = /^(?:\.mcp\.json|\.envrc|\.gitattributes|\.gitmodules|\.gitlab-ci\.ya?ml|\.pre-commit-config\.ya?ml|\.overcommit\.ya?ml|lefthook[\w.-]*\.ya?ml|\.lefthook[\w.-]*|\.npmrc|\.yarnrc|\.yarnrc\.ya?ml)$/
export const heldFile = (f) => asFound(f).split('/').some((seg) => TOOL_DIRS.has(seg) || TOOL_FILES.test(seg))
const runnableFile = (f) => { const p = asFound(f); return RUNNABLE.test(p) || RUN_NAMES.test(p) || RUN_DIRS.test(p) }
// Files a check could run (scripts, code, tests, build files): named on its card.
const RUNNABLE = /\.(sh|bash|zsh|fish|command|js|mjs|cjs|ts|mts|cts|jsx|tsx|py|rb|pl|php|go|rs|java|kt|swift|c|cc|cpp|h|hpp|lua|ps1|bat|cmd)$/i
const RUN_NAMES = /(^|\/)(package\.json|makefile|gnumakefile|justfile|rakefile|gemfile|pyproject\.toml|setup\.py|setup\.cfg|tox\.ini|pytest\.ini|cargo\.toml|go\.mod|dockerfile|\.npmrc|\.yarnrc(\.yml)?|[^/]+\.config\.[^/.]+)$/
const RUN_DIRS = /(^|\/)(tests?|spec|__tests__|scripts?|bin)\//i

async function failed(run, e) {
  if (run.aborted || e.code === 'aborted') {
    run.status = 'stopped'
    run.needs = null
    if (!run.steps.some((s) => s.text === 'Stopped.')) run.steps.push({ kind: 'text', text: 'Stopped.', ts: now() })
  } else {
    run.status = 'failed'
    run.needs = null
    run.error = e.message || String(e)
    run.detail = e.detail || null
    if (!['notFound', 'off', 'notPicked', 'mode', 'limit', 'timeout', 'exit', 'tampered', 'noRepo', 'noCommit', 'copy', 'git', 'gitSafe'].includes(e.code)) console.log(`Subagent ${run.id}: ${e.stack || e.message}`)
    run.steps.push({ kind: 'text', text: `Error: ${run.error.slice(0, 240)}`, ts: now() })
  }
  if (run.tree) { await removeCopy(run.tree); run.tree = null }
  if (run.kept && run.status === 'stopped') { await removeCopy(run.kept); run.kept = null }
  note(run)
  return packet(run)
}

// The check: in a fresh checkout of the commit that would be applied (its subfolder as the agent's,
// the agents' environment, a group of its own), after a person's OK or by itself on Full access, and
// that checkout gone after. Its caller holds its place (hold).
async function verify(run) {
  try {
    run.status = 'running'
    run.needs = null
    run.check = { ...run.check, state: 'running' }
    note(run, { kind: 'tool', tool: 'Check', hint: run.check.command })
    run.checkTree = await makeCheckout(run)
    if (run.aborted) throw plain('Stopped.', 'aborted')
    const shell = IS_WIN ? (process.env.ComSpec || 'cmd.exe') : '/bin/sh'
    const args = IS_WIN ? ['/d', '/s', '/c', run.check.command] : ['-c', run.check.command]
    const timeoutMs = testTimeout() || VERIFY_TIMEOUT_MS
    const r = await runGroup(run.id, shell, args, { cwd: run.checkTree.cwd, env: agentEnv(await loginPath(), { CI: '1' }), timeoutMs, maxBuffer: 4 * 1024 * 1024 })
    if (run.aborted) throw plain('Stopped.', 'aborted')
    const exitCode = r.err ? (typeof r.err.code === 'number' ? r.err.code : 1) : 0
    const output = [r.stdout, r.stderr].filter(Boolean).join('\n').trim().slice(-6000)
    run.check = { ...run.check, state: r.timedOut ? 'timeout' : r.err ? 'failed' : 'passed', exitCode, output }
    run.status = r.err ? 'failed' : 'done'
    note(run, { kind: 'text', text: r.timedOut ? `Your check took longer than ${howLong(timeoutMs)}, so it was stopped.` : r.err ? `Your check failed (exit code ${exitCode}).` : 'Your check passed.' })
    return packet(run)
  } catch (e) {
    return failed(run, e)
  } finally {
    if (run.checkTree) { await removeCopy(run.checkTree); run.checkTree = null }
    holding.delete(run.id)
  }
}

// A person's answer on the Subagents card: run the check (ok) or skip it.
export async function answerCheck(paneId, id, { ok }) {
  const run = findRun(paneId, id)
  if (run.needs !== 'verify' || run.status !== 'waiting') throw plain('This check isn\'t waiting for an answer any more.', 'stale', 409)
  if (!ok) {
    run.check = { ...run.check, state: 'skipped' }
    run.needs = null
    run.status = 'done'
    note(run, { kind: 'text', text: 'You skipped its check.' })
    return { id: run.id, check: 'skipped', message: 'Check skipped.' }
  }
  if (!run.kept || procs.has(run.id)) throw plain('Its changes are gone, so the check can\'t run.', 'gone', 409)
  hold(paneId, run.id) // (room for it now, or the person is told why not)
  run.work = verify(run)
  return { id: run.id, check: 'running', message: 'Running its check.' }
}

export async function getSubagent(paneId, id, { wait = false } = {}) {
  const run = findRun(paneId, id)
  if (wait) {
    const until = Date.now() + PERSON_WAIT_MS
    while (run.status === 'running' || (run.status === 'waiting' && Date.now() < until)) {
      await changed(run, run.status === 'waiting' ? Math.max(0, until - Date.now()) : 0)
    }
  }
  return packet(run)
}

// Apply or discard. by: 'agent' (apply_subagent) or 'person' (the card, over HTTP); anyway: the
// person chose to apply one without a passing check, or that overlaps; decline: the person said no.
export async function applySubagent(paneId, id, { discard = false, by = 'agent', anyway = false, decline = false } = {}) {
  const run = findRun(paneId, id)
  if (run.status === 'running') throw plain('Wait for the subagent to finish before applying or discarding its changes.', 'running', 409)
  if (run.status === 'stopped' && !discard) throw plain('This subagent was stopped, so it has nothing to apply.', 'stopped', 409)
  if (run.status === 'setAside') throw plain('This subagent was set aside when Bridge AI restarted, so it has nothing to apply.', 'setAside', 409)
  if (run.needs === 'budget' && !discard) throw plain("It hasn't started: it waits for the person's OK to keep going.", 'budget', 409)
  if (run.mode !== 'worktree') throw plain('A read-only subagent has no changes to apply.', 'readonly', 400)
  if (run.applied) return { id: run.id, applied: run.applied, message: `Already ${run.applied}.` }
  if (discard) {
    if (run.tree) { await removeCopy(run.tree); run.tree = null }
    if (run.kept) { await removeCopy(run.kept); run.kept = null }
    run.applied = 'discarded'
    run.needs = null
    if (run.status === 'waiting') run.status = 'done'
    note(run, { kind: 'text', text: 'Its changes were discarded.' })
    return { id: run.id, applied: 'discarded', message: 'Discarded its changes.' }
  }
  if (decline) {
    if (run.needs !== 'apply') throw plain('Nothing is waiting for your OK here.', 'stale', 409)
    run.needs = null
    run.declined = true
    run.status = ['failed', 'timeout'].includes(run.check?.state) ? 'failed' : 'done'
    note(run, { kind: 'text', text: 'You chose not to apply its changes.' })
    return { id: run.id, applied: null, declined: true, message: 'Not applied.' }
  }
  if (!run.commit || !run.patch?.trim()) throw plain(run.blocked || 'This subagent made no changes to apply.', 'empty', 409)
  if (run.blocked) throw plain(run.blocked, 'blocked', 409)
  if (!run.kept) throw plain('Its changes are gone, so there is nothing to apply.', 'gone', 409)
  const passed = run.check?.state === 'passed'
  const held = run.held?.length ? run.held : null
  if (by === 'agent' && run.needs === 'verify') {
    // (Its check's question stays the question: applying comes after it's answered.)
    return { id: run.id, applied: null, waiting: true, message: "Its check is still waiting for the person's OK. Once it has run (or been skipped), call apply_subagent again." }
  }
  const agent = by === 'agent' ? await findAgentFn(String(paneId)).catch(() => null) : null
  const asks = by === 'agent' && (levelOf(agent) === 'ask' || !passed || held)
  const fit = asks ? { clean: true, files: [] } : await overlap(run)
  if (by === 'agent') {
    const why = levelOf(agent) === 'ask' ? 'ask'
      : held ? 'settings'
        : !passed ? (['failed', 'timeout'].includes(run.check?.state) ? 'check' : 'nocheck')
          : !fit.clean ? 'overlap' : null
    if (why) {
      run.needs = 'apply'
      run.applyWhy = why
      run.status = 'waiting'
      note(run, { kind: 'text', text: 'Applying waits for your OK.' })
      const said = { ask: '', overlap: ': its changes overlap what changed in the folder since it started', check: ': its check did not pass', nocheck: ': it has no passing check', settings: `: it changes settings that tools run commands from (${held?.slice(0, 3).join(', ')})` }
      return { id: run.id, applied: null, waiting: true, message: `Waiting for the person's OK on the Subagents card${said[why]}. Call get_subagent with wait=true to hear when they answer.` }
    }
  } else if ((!passed || !fit.clean || held) && !anyway) {
    throw plain(held ? `It changes settings that tools run commands from (${held.slice(0, 3).join(', ')}). Apply anyway once you've read them.` : !fit.clean ? 'Its changes overlap what changed in your folder since it started. Apply anyway to try.' : 'It has no passing check. Apply anyway to apply it all the same.', 'confirm', 409)
  }
  // (git apply with Bridge AI's own copy of the repository's settings: none of its filters run as your
  // files are read and written.)
  const check = await withFiles(run.kept.top, (g) => g(['apply', '--check'], { input: run.patch }))
  if (!check.ok) {
    console.log(`Subagent ${run.id}: git apply --check: ${check.err}`)
    run.blocked = `Lines it changes were changed in your folder since it started${fit.files.length ? ` (${fit.files.slice(0, 3).join(', ')})` : ''}, so it can't be applied. Discard it, or ask for it again.`
    run.needs = null
    if (run.status === 'waiting') run.status = 'done'
    note(run, { kind: 'text', text: 'It no longer fits your folder.' })
    throw plain(run.blocked, 'conflict', 409)
  }
  const applied = await withFiles(run.kept.top, (g) => g(['apply'], { input: run.patch, write: true }))
  if (!applied.ok) {
    console.log(`Subagent ${run.id}: git apply: ${applied.err}`)
    throw plain("Git couldn't apply its changes, so nothing in your folder changed.", 'apply', 409)
  }
  await removeCopy(run.kept)
  run.kept = null
  run.applied = 'applied'
  run.needs = null
  if (run.status === 'waiting') run.status = ['failed', 'timeout'].includes(run.check?.state) ? 'failed' : 'done'
  note(run, { kind: 'text', text: `Applied ${filesSaid(run.quality?.filesChanged?.length || 0)} to your folder.` })
  return { id: run.id, applied: 'applied', filesChanged: run.quality?.filesChanged || [], message: `Applied ${filesSaid(run.quality?.filesChanged?.length || 0)}.` }
}

export async function cancelSubagent(paneId, id) {
  const run = findRun(paneId, id)
  if (run.status !== 'running' && run.status !== 'waiting') return { id: run.id, status: run.status }
  run.aborted = true
  // Waiting on a person: nothing runs, its copy goes now. Else its process group is ended, and its
  // copy goes once it has (or at its next step, between them); its place is held until then.
  if (run.status === 'waiting') await failed(run, plain('Stopped.', 'aborted'))
  else {
    stopProc(run.id)
    run.status = 'stopped'
    note(run)
  }
  return { id: run.id, status: 'stopped' }
}

function packet(run) {
  if (run.status === 'setAside') return { id: run.id, status: 'setAside', role: run.role, updatedAt: run.updatedAt, message: 'Set aside when Bridge AI restarted: what it was waiting for, and any changes it kept, are gone. Run it again if it\'s still needed.' }
  const q = run.quality
  return {
    id: run.id,
    status: run.status,
    provider: run.provider,
    providerLabel: run.providerLabel,
    model: run.model,
    role: run.role,
    mode: run.mode,
    startedAt: run.startedAt,
    updatedAt: run.updatedAt,
    result: run.result,
    error: run.error,
    ...(run.detail ? { detail: run.detail } : {}),
    usage: run.usage,
    quality: q ? { ...q, check: run.check } : run.check ? { check: run.check } : null,
    patchPreview: run.patchPreview,
    applied: run.applied,
    ...(run.blocked ? { blocked: run.blocked } : {}),
    ...(run.held?.length ? { heldForPerson: `It changes settings that tools run commands from (${run.held.slice(0, 5).join(', ')}): only the person can apply it.` } : {}),
    ...(run.needs ? { waitingFor: run.needs === 'verify' ? `the person's OK to run your check: ${run.check?.command}` : "the person's OK to apply" } : {}),
    ...(run.needs === 'verify' ? { message: 'Its changes are ready. Your check runs once the person OKs it on the Subagents card (it never runs by itself on this access level). Look at its diff meanwhile.' } : {}),
    ...(run.needs === 'budget' ? { waitingFor: "the person's OK to keep going (this session has run its subagents so far)" } : {}),
  }
}

// ---------- For the tray, the fleet and the pane's life ----------

// How a person can apply it: 'apply', 'anyway' (no passing check), or null (they can't: nothing to
// apply, or it can't be).
const applyAs = (r) => (r.mode !== 'worktree' || r.status === 'running' || r.status === 'stopped' || r.applied || r.blocked || !r.kept || !r.commit || !r.patch?.trim() ? null : r.check?.state === 'passed' && !r.held?.length ? 'apply' : 'anyway')

export function listForPane(paneId) {
  const map = runsByPane.get(String(paneId))
  if (!map || !map.size) return []
  const active = (s) => s === 'running' || s === 'waiting'
  return [...map.values()]
    .sort((a, b) => (active(a.status) && !active(b.status) ? -1 : active(b.status) && !active(a.status) ? 1 : Date.parse(b.updatedAt) - Date.parse(a.updatedAt)))
    .map((r) => ({
      id: r.id,
      description: r.role,
      type: r.model ? `${r.providerLabel} · ${r.model}` : r.providerLabel,
      provider: r.provider,
      providerLabel: r.providerLabel,
      model: r.model,
      mode: r.mode,
      crossProvider: true,
      status: r.status,
      needs: r.needs,
      ...(r.needs === 'apply' ? { applyWhy: r.applyWhy || null } : {}),
      ...(r.needs === 'budget' ? { runsSoFar: budgetOf(r.paneId).used, runsMore: RUN_BUDGET } : {}),
      startedAt: r.startedAt,
      updatedAt: r.updatedAt,
      tools: r.quality?.filesChanged?.length || 0,
      brief: r.brief,
      steps: r.steps.slice(-12),
      result: r.result ? r.result.slice(0, 4000) : null,
      error: r.error,
      usage: r.usage,
      quality: r.quality,
      check: r.check,
      blocked: r.blocked,
      held: r.held?.length ? r.held : null,
      runs: r.runs?.length ? r.runs : null,
      canDiscard: r.mode === 'worktree' && !r.applied && !!(r.kept || r.tree) && r.status !== 'running',
      patchPreview: r.patchPreview,
      applied: r.applied,
      applyAs: applyAs(r),
      canApply: !!applyAs(r),
    }))
}

export function summaryFor(paneId) {
  const items = listForPane(paneId)
  if (!items.length) return null
  const at = Date.now()
  const on = items.filter((i) => i.status === 'running' || i.status === 'waiting')
  const just = items.filter((i) => !on.includes(i) && at - Date.parse(i.updatedAt) < 3 * 60 * 1000)
  if (!on.length && !just.length) return null
  return {
    running: on.length,
    waiting: on.filter((i) => i.needs).length,
    items: on.slice(0, 4).map((i) => ({ id: i.id, title: i.description, type: i.type, doing: i.needs ? 'Waiting for your OK' : i.steps.at(-1)?.text || null, since: i.startedAt })),
    done: just.slice(0, 3).map((i) => ({ id: i.id, title: i.description, type: i.type, status: i.status, at: i.updatedAt })),
  }
}

// A pane started again (another model, the tools connected): its runs go with it.
export function movePane(from, to) {
  if (!from || !to || from === to || !runsByPane.has(String(from))) return
  const map = runsByPane.get(String(from))
  runsByPane.delete(String(from))
  for (const r of map.values()) r.paneId = String(to)
  runsByPane.set(String(to), map)
  if (budgets.has(String(from))) { budgets.set(String(to), budgets.get(String(from))); budgets.delete(String(from)) }
  keepAside()
}

// Panes that have closed: their runs stopped and their copies gone, their files and lineups too.
export async function prune(livePaneIds) {
  const keep = new Set([...livePaneIds].map(String))
  const safeKeep = new Set([...livePaneIds].map(safe))
  const names = await fs.promises.readdir(DIR).catch(() => [])
  for (const n of names) {
    const base = n.replace(/\.agy-settings\.json$|\.mcp\.json$|\.json$/, '')
    if (base !== n && !safeKeep.has(base)) await fs.promises.rm(path.join(DIR, n), { force: true }).catch(() => {})
  }
  const all = loadConfigs()
  let gone = false
  for (const pid of Object.keys(all)) {
    if (!keep.has(pid)) { delete all[pid]; gone = true }
  }
  if (gone) persistConfigs()
  for (const pane of [...keys.keys()]) if (!keep.has(pane)) keys.delete(pane)
  await closed([...runsByPane.keys()].filter((pid) => !keep.has(pid)))
}
// ...now (its tab closed): stopped, its copies gone.
export async function closed(paneIds) {
  for (const pid of paneIds.map(String)) {
    const map = runsByPane.get(pid)
    if (!map) continue
    for (const r of map.values()) {
      if (r.status === 'running' || r.status === 'waiting') await cancelSubagent(pid, r.id).catch(() => {})
      if (r.tree && !procs.has(r.id)) { await removeCopy(r.tree); r.tree = null }
      if (r.kept && !procs.has(r.id)) { await removeCopy(r.kept); r.kept = null }
    }
    if (![...map.values()].some((r) => procs.has(r.id))) { runsByPane.delete(pid); budgets.delete(pid) }
    keepAside()
  }
}
