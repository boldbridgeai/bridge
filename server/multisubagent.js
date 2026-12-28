// Subagents on your other models: an agent you started in Bridge AI (Claude Code, Codex or
// Antigravity CLI, the orchestrator) gives part of its job to another agent CLI signed in here (a
// worker), through Bridge AI's MCP server for it (subagentmcp.js), on that CLI's own sign-in. Each
// worker runs once (claude -p, codex exec) in a copy of the folder of its own, and what it changed
// comes back as a diff for the orchestrator to look at.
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
//              waits for a person's OK on the Subagents card. A check (verifyCommand) always waits for
//              one, whatever the access level: it's a command, run with your rights over what a worker
//              wrote. A result without a passing check is applied only by a person choosing to. One
//              that overlaps what changed in the folder since is never applied, by anyone: it's asked
//              for again, on the files as they are now.
//   Workers    Only kinds that can be held to it (WORKERS), and only as far as the agent that asked
//              may go itself: they read their copy of its folder and nothing else of yours, change
//              nothing but that copy, have no web, no MCP servers, none of your hooks or plugins, and
//              no way to start agents of their own. A read-only one can't change its copy either.
//              What each is started with is beside WORKERS below.
//   Limits     agentlimits.js: what the person's own settings keep the agent that asks, or the one that
//              works, from, holds whichever of them works. Files they may not read are never in the
//              copy, and a change to ones they may not edit is applied only by the person.
//   The copy   agentcopy.js: a repository Bridge AI makes itself, with none of the project's git
//              settings, hooks, attributes or worktrees in it, from the agent's folder as it is on the
//              disk now (uncommitted changes too). Nothing is written in the project until a change
//              is applied. Once a worker is over, what it left is taken out of its copy and kept
//              there; its check runs in a fresh checkout of that, and that is what's applied.
//   Account    One: the one its space has for that agent; else the main agent's own, for a worker of
//              the same kind; else your default. Never another by itself, at a usage limit neither:
//              it stops and says so. Its tokens count in Usage, under that account.
//   Held       Changes that add a link out of the project are never applied; ones to settings that
//              tools run commands from (.claude, .mcp.json, .vscode, CLAUDE.md, git hooks and
//              attributes...: agentcopy.js heldFile) only by a person choosing to, who is told which
//              they are whatever else is asked. All of a change can be read before it's applied (diffOf),
//              and one longer than its first part isn't applied until that's been offered. At most 5
//              workers' changes wait in a session at once.
//   Applying   On a Mac for now, where a sandbox holds it (agentcopy.js applyTo). Elsewhere the changes
//              can be read and copied.
//   Cleanup    A run's folder goes once it's applied, discarded or stopped (a read-only one once it
//              has answered), and at start any left from before. Turning a session's subagents off
//              stops its runs.
//   Processes  Each worker and check in a process group of its own: Stop and a timeout end all of
//              it. At most 3 at once for a session and 6 in all, counted by what's really running.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { ROOT, NODE, IS_MAC, IS_WIN, DATA, HOME, SUBAGENTS, dataFile, ensureDir, writeFileAtomic } from './paths.js'
import { installed, adapter, loginPath, KEPT_SETTINGS } from './agents.js'
import { providerEnv, subscriptions, HINTS } from './providers.js'
import { agentEnv } from './runtime/spawn.js'
import { launch as launchCli, isLimit } from './consult.js'
import * as accounts from './accounts.js'
import * as copy from './agentcopy.js'
import { limitsOf, ownPermissions, settingsJson, settingsText, settingsToml } from './agentlimits.js'
import * as localHome from './localhome.js'
import * as usagelog from './usagelog.js'
import * as aiConsent from './aiconsent.js'

export const SERVER = 'bridge_subagents'
export const DIR = dataFile('subagent-tools')
export const SCRIPT = path.join(ROOT, 'server', 'subagentmcp.js')
const CONFIG_FILE = path.join(DATA, 'subagents-config.json')
const BOT_RUNS = new Set(['read', 'change', 'owner'])
const VALID_MODEL = /^[A-Za-z0-9][\w.:/@[\]-]{0,99}$/
export const MAX_PER_PANE = 3
export const MAX_ALL = 6
// Workers' changes kept for a session at once, waiting to be applied or discarded.
export const MAX_KEPT = 5
// Worker runs a session starts before the next waits for a person's OK to keep going (and each OK
// allows as many more), so an agent can't spend your subscriptions on and on unseen.
export const RUN_BUDGET = 10
// Each session's runs so far and how many it may start, kept over a restart (allBudgets).
const BUDGET_FILE = dataFile('subagents-runs.json')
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
// A change is read in parts this long: by the main agent, and by a person on the card.
export const AGENT_PART = 12_000
export const PERSON_PART = 60_000
// (Of a change too large to apply, no more than this is kept to read.)
const MAX_READ = 4 * 1024 * 1024
// How long get_subagent(wait) waits on a person's answer before it says it's still waiting.
const PERSON_WAIT_MS = 5 * 60 * 1000
// Claude Code's tools allowed without asking: the two that only look.
export const PRE_APPROVED = ['list_worker_models', 'get_subagent']
// Orchestrator CLIs that take an MCP server for one session without changing their settings.
const MCP_KINDS = { claude: true, agy: true, codex: !IS_WIN }

// Worker CLIs, by what each can be held to. o: { dir (the run's own folder, Bridge AI's), out (where
// Codex writes its answer), session, codex (what codexHeld says) }.
//   Claude Code  Its file tools alone (Read, Grep, Glob; Edit and Write in a copy), so no commands, web
//                or agents of its own, and what isn't allowed refused rather than asked (dontAsk).
//                --restricted: kept to the folder it starts in, reads and writes both, whatever your
//                settings allow (they aren't loaded), no plugin's language server started, and no
//                change to files tools take settings from. --safe-mode: none of your hooks, plugins,
//                skills or CLAUDE.md, whose programs would run in a folder an agent wrote (a formatter
//                hook reading the project's own config, say), nor their words, paid for each time.
//                --strict-mcp-config: no MCP servers. Your deny rules and how you sign in come along in
//                its settings file (claudeSettings). code.claude.com/docs/en/cli-reference. One too old
//                for a flag refuses it and never starts.
//   Codex        A permission profile of Bridge AI's (developers.openai.com/codex/permissions): its
//                commands read its copy and what programs need (:minimal), write its copy and a
//                temporary folder of its own (read-only: only that folder), and have no network. Not its
//                older sandbox modes, which read the whole disk. Held to it before every run
//                (codexHolds). Your config.toml isn't loaded (--ignore-user-config: your MCP servers,
//                hooks and trusted folders), nor any rules; its apps, plugins, web search, browser,
//                computer use and agents are off. Not on Windows yet, where that can't be checked.
// The others (Antigravity CLI, Gemini CLI, Grok, Cursor Agent, OpenCode, Copilot, Qwen Code) aren't
// offered as workers: there's no flag the app knows for them that keeps them so, or keeps them
// from the folder's own settings and MCP servers.
const withModel = (flag, model) => (model ? [flag, model] : [])
const claudeRun = (lvl) => (prompt, model, o) => {
  const args = adapter('claude').access(lvl, { dirs: [] })
  // (As a bot's run is kept to its folder, but for the settings: the run's own file, and none of yours.)
  const drop = new Set([args.indexOf('--setting-sources'), args.indexOf('--settings')].filter((i) => i >= 0).flatMap((i) => [i, i + 1]))
  return ['-p', prompt, '--output-format', 'json', '--session-id', o.session, ...withModel('--model', model), ...args.filter((_, i) => !drop.has(i)), '--restricted', '--safe-mode', '--settings', path.join(o.dir, 'claude-settings.json')]
}
const PROFILE = 'bridge_subagent'
const CODEX_OFF = ['apps', 'plugins', 'multi_agent', 'hooks', 'browser_use', 'browser_use_external', 'computer_use', 'in_app_browser', 'image_generation', 'goals', 'tool_suggest', 'sleep_tool', 'skill_mcp_dependency_install']
const codexProfile = (mode, reads) => {
  const own = mode === 'readonly' ? 'read' : 'write'
  const files = { ':root': 'deny', ':minimal': 'read', ':workspace_roots': `{"."="${own}"}`, ':tmpdir': 'write', ':slash_tmp': 'deny', ...Object.fromEntries(reads.map((p) => [p, 'read'])) }
  return `permissions.${PROFILE}={extends=":read-only",filesystem={${Object.entries(files).map(([k, v]) => `${JSON.stringify(k)}=${v.startsWith('{') ? v : JSON.stringify(v)}`).join(',')}},network={enabled=false}}`
}
const codexHeld = (mode, o) => ['-c', codexProfile(mode, o.codex.reads), '-c', `default_permissions="${PROFILE}"`]
const codexRun = (mode) => (prompt, model, o) => ['exec', '--json', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules', ...codexHeld(mode, o),
  '-c', 'approval_policy="never"', '-c', 'web_search="disabled"', '-c', 'agents.enabled=false', '-c', 'shell_environment_policy.inherit="core"', '-c', 'skills.include_instructions=false', '-c', 'skills.bundled.enabled=false',
  ...CODEX_OFF.flatMap((f) => ['-c', `features.${f}=false`]), ...o.codex.keep.flatMap(([k, v]) => ['-c', `${k}=${JSON.stringify(v)}`]),
  '-o', o.out, ...withModel('-m', model || o.codex.model), prompt]
export const WORKERS = {
  claude: { readonly: claudeRun('read'), worktree: claudeRun('change') },
  ...(IS_WIN ? {} : { codex: { readonly: codexRun('readonly'), worktree: codexRun('worktree') } }),
}
export const modesOf = (kind) => Object.keys(WORKERS[kind] || {})
const MODE_NAME = { readonly: 'read-only', worktree: 'in its own copy of the folder' }

let reach = () => null
let findAgentFn = async () => null
let modelsForFn = async () => ({ models: [], labels: {}, defaultModel: null })
let notifyFleet = () => {}
let accountsOfFn = async () => null
// Whether changes can be applied here (a Mac: agentcopy.js applyTo).
let appliesHere = IS_MAC
const NOT_HERE = "Bridge AI applies a subagent's changes only on a Mac for now"

// (key: Bridge AI's own, no longer used here: each attachment has a key of its own.)
// (accountsOf: a session's space's own accounts, { claude: { id, label, problem } } or null: index.js.)
// (applies: false, for the tests: as on a computer that isn't a Mac. It can't be turned on there.)
export function configure({ url, findAgent, modelsFor, onUpdate, accountsOf, applies } = {}) {
  if (applies !== undefined) appliesHere = IS_MAC && applies
  if (url) reach = url
  if (findAgent) findAgentFn = findAgent
  if (modelsFor) modelsForFn = modelsFor
  if (onUpdate) notifyFleet = onUpdate
  if (accountsOf) accountsOfFn = accountsOf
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

// A lineup as kept: [{ kind, model? }], only kinds that can be workers. (Which account is its space's to
// say, never the lineup's: accountFor.)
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
    const dedupe = `${kind}:${model}`
    if (seen.has(dedupe)) continue
    seen.add(dedupe)
    out.push({ kind, ...(model ? { model } : {}) })
    if (out.length >= 8) break
  }
  return out
}

export function getWorkers(paneId) {
  if (!paneId) return []
  return sanitizeWorkers(loadConfigs()[String(paneId)] || [])
}

// Whether `next` has a worker (kind and model) that `prev` hasn't: a person's to add.
const workerKey = (w) => `${w.kind}:${w.model || ''}`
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
    for (const r of runsByPane.get(pane)?.values() || []) stopWhenFree(pane, r)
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
// The folder each session was started in, as it really is on the disk then: its subagents are only ever
// given that one, whatever another agent has put in its place since (a link, say).
const folders = new Map() // pane -> its realpath
const writeKey = (pane, body) => writeFileAtomic(keyFile(pane), `${JSON.stringify({ url: reach(), pane, folder: folders.get(pane) || null, ...body })}\n`, { mode: 0o600 })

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
      if (typeof j.folder === 'string' && path.isAbsolute(j.folder)) folders.set(j.pane, j.folder)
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
export function flags({ kind, access = null, paneId, workers = null, cwd = null } = {}) {
  const list = sanitizeWorkers(workers || getWorkers(paneId))
  if (!paneId || !list.length || !canHaveMcp(kind, access) || !reach()) return []
  if (cwd) folders.set(String(paneId), realOf(cwd))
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
      stands: info?.stands || null, // (what each short name is now: one row a model, as in every list of them)
      cloud: !!info?.cloud,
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
  const old = [...m.values()].filter((r) => ['done', 'failed', 'stopped', 'setAside'].includes(r.status) && !r.copy).sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt))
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
// Each session's runs so far, and how many it may start before the next waits for a person. One count
// for an agent, by its pane and by its conversation: closed and opened again in another, it goes on.
let budgets = null // a pane, or 's:' and a conversation's id -> { used, allowed }, one object for both
const MAX_COUNTS = 500
const isCount = (n) => Number.isInteger(n) && n >= 0
const spent = () => ({ used: RUN_BUDGET, allowed: RUN_BUDGET })
function allBudgets() {
  if (budgets) return budgets
  budgets = new Map()
  let text = null
  try { text = fs.readFileSync(BUDGET_FILE, 'utf8') } catch (e) { if (e.code === 'ENOENT') return budgets }
  // (A count that can't be read, or that no OK of yours could have given, is a used-up one; and with none
  // of them readable, that's every session with subagents on: the next run asks you.)
  try {
    const list = JSON.parse(text)
    if (!Array.isArray(list)) throw new Error('not a list of counts')
    for (const x of list) {
      const b = isCount(x?.used) && isCount(x.allowed) && x.allowed <= x.used + RUN_BUDGET ? { used: x.used, allowed: x.allowed } : spent()
      for (const key of x.of) if (typeof key === 'string') budgets.set(key, b)
    }
  } catch {
    budgets = new Map(Object.keys(loadConfigs()).map((pane) => [pane, spent()]))
    console.log('Subagents: the count of each session\'s runs couldn\'t be read, so each asks before its next one.')
  }
  return budgets
}
const budgetOf = (paneId, conversation = null) => {
  const all = allBudgets()
  const pane = String(paneId)
  const talk = conversation ? `s:${conversation}` : null
  const had = talk ? all.get(talk) : null
  let b = all.get(pane)
  // (The same agent, from another pane: its count, and what this one had come to meanwhile.)
  if (had && b !== had) { if (b) had.used += b.used; b = had }
  b ||= { used: 0, allowed: RUN_BUDGET }
  // (Last, as the one used last: the oldest are what's let go of once there are too many.)
  for (const key of [pane, talk]) if (key) { all.delete(key); all.set(key, b) }
  return b
}
function keepBudgets() {
  const of = new Map()
  for (const [key, b] of allBudgets()) if (b.used) of.set(b, [...(of.get(b) || []), key])
  try { ensureDir(DATA); writeFileAtomic(BUDGET_FILE, `${JSON.stringify([...of].slice(-MAX_COUNTS).map(([b, keys]) => ({ used: b.used, allowed: b.allowed, of: keys })))}\n`, { mode: 0o600 }) } catch { /* kept in memory until the next run */ }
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
  keepBudgets()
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
  for (const [pane, m] of runsByPane) for (const r of m.values()) if (r.status === 'waiting' || (r.work && !r.applied)) list.push({ id: r.id, pane, title: r.role, at: r.updatedAt })
  const text = `${JSON.stringify(list)}\n`
  if (text === asideSaid) return
  asideSaid = text
  try { ensureDir(DATA); writeFileAtomic(ASIDE_FILE, text, { mode: 0o600 }) } catch { /* said next time */ }
}
// How many a restart of the server would end or lose: at work, waiting on you, or done with changes that
// aren't applied yet (kept: false, only those at work or waiting: index.js updates.useQuiet).
export const goingNow = ({ kept = true } = {}) => {
  let n = 0
  for (const m of runsByPane.values()) for (const r of m.values()) if (holding.has(r.id) || r.status === 'running' || r.status === 'waiting' || (kept && r.work && !r.applied)) n++
  return n
}
// As the server starts: what was waiting then, shown as set aside (the sweep removes its work).
const RUN_ID = /^ms-[0-9a-z]{6,12}-[0-9a-f]{6}$/ // (as runSubagent makes them)
export function restoreSetAside() {
  let list = []
  try { list = JSON.parse(fs.readFileSync(ASIDE_FILE, 'utf8')) } catch { return 0 }
  let n = 0
  for (const x of Array.isArray(list) ? list : []) {
    if (typeof x?.id !== 'string' || !RUN_ID.test(x.id) || typeof x.pane !== 'string' || paneRuns(x.pane).has(x.id)) continue
    const at = typeof x.at === 'string' && !Number.isNaN(Date.parse(x.at)) ? x.at : now()
    paneRuns(x.pane).set(x.id, {
      id: x.id, paneId: x.pane, provider: null, providerLabel: 'Subagent', model: null, role: asLine(x.title || 'Subagent', 800), mode: null, brief: null,
      status: 'setAside', needs: null, startedAt: at, updatedAt: at, steps: [{ kind: 'text', text: 'Set aside when Bridge AI restarted.', ts: now() }],
      result: null, usage: null, error: null, quality: null, check: null, blocked: null, applied: null, copy: null, work: null, diff: null, lines: 0, each: [],
    })
    n++
  }
  asideSaid = null
  keepAside()
  return n
}
const keptIn = (paneId) => [...paneRuns(paneId).values()].filter((r) => r.mode === 'worktree' && !r.applied && r.copy).length
const busyIn = (paneId) => [...holding].filter((id) => paneRuns(paneId).has(id)).length
function hold(paneId, id) {
  if (busyIn(paneId) >= MAX_PER_PANE) throw plain(`${MAX_PER_PANE} subagents are already at work for this session. Wait for one to finish, or stop one.`, 'limit', 429)
  if (holding.size >= MAX_ALL) throw plain(`${MAX_ALL} subagents are already at work across your sessions. Wait for one to finish, or stop one.`, 'limit', 429)
  holding.add(id)
}

// ---------- Where the copies are ----------

// Outside Bridge AI's data folder (paths.js SUBAGENTS), a folder for each session and each run in it
// (agentcopy.js), 0700.
function copiesRoot() {
  const base = SUBAGENTS
  fs.mkdirSync(base, { recursive: true, mode: 0o700 })
  try { fs.chmodSync(base, 0o700) } catch { /* Windows */ }
  return fs.realpathSync(base)
}
const runDir = (run) => {
  const dir = path.join(copiesRoot(), safe(run.paneId))
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  return path.join(dir, run.id)
}
async function dropCopy(run) {
  const c = run.copy
  run.copy = null
  run.work = null
  if (!(await copy.dropCopy(c))) run.steps.push({ kind: 'text', text: "Its copy of your folder couldn't be removed from this computer yet. Bridge AI tries again when it starts.", ts: now() })
}
// At start: the copies left from before (a run is kept in memory only, so none is in use).
export async function sweep() {
  const root = copiesRoot()
  let n = 0
  for (const s0 of await fs.promises.readdir(root).catch(() => [])) {
    const dir = path.join(root, s0)
    for (const d of await fs.promises.readdir(dir).catch(() => [])) {
      if (!/^ms-[\w-]+$/.test(d)) continue
      await copy.remove(path.join(dir, d))
      n++
    }
    await fs.promises.rmdir(dir).catch(() => {})
  }
  return n
}
// Stopped as its session's subagents are turned off or its pane closes: after what's being applied.
async function stopWhenFree(paneId, run) {
  await run.applying?.catch(() => {})
  if (run.status === 'running' || run.status === 'waiting') await cancelSubagent(paneId, run.id).catch(() => {})
}
const few = (list, n = 3) => `${list.slice(0, n).map(copy.nameRead).join(', ')}${list.length > n ? ` and ${list.length - n} more` : ''}`
// ...and ones to be looked at before a change is applied: all of them, or that the card has all of them.
const allOf = (list) => (list.length <= 3 ? few(list) : `${list.length.toLocaleString('en-US')} files, all of them listed on the Subagents card: ${list.slice(0, 3).map(copy.nameRead).join(', ')}…`)
// An agent's own words, for a person to read: on one line, so long, with what can't be seen written out.
const asLine = (text, most = 80) => copy.nameRead([...String(text).replace(/\s+/g, ' ').trim()].slice(0, most).join(''))
// What of the folder isn't in a worker's copy, in a line, or null.
const leftOut = (left) => {
  const said = [
    left?.outside.length ? `links that lead outside the folder (${few(left.outside)})` : null,
    left?.inner.length ? `repositories inside it (${few(left.inner)})` : null,
    left?.kept?.length ? `files your settings keep your agents from reading (${few(left.kept)})` : null,
    left?.missed.length ? `files that couldn't be read (${few(left.missed)})` : null,
  ].filter(Boolean)
  return said.length ? `Not in its copy: ${said.join('; ')}.` : null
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
  // (Over then, whoever still holds its output: a program that left its group, say.)
  setTimeout(() => proc.letGo?.(), 3000).unref?.()
}
// A program in a process group of its own (POSIX; execFile can't start one), its output kept up to
// maxBuffer. Once it has exited, what it left running in its group goes too (a check's background
// job, a worker's shell), which also lets its output end; one that left the group and holds the output
// open isn't waited on (GRACE). done(err, stdout, stderr, left: something of it still runs).
const GRACE = 1000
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
  const finish = (e, left = false) => {
    if (ended) return
    ended = true
    proc.stdout.destroy()
    proc.stderr.destroy()
    done(e, Buffer.concat(out).toString(), Buffer.concat(err).toString(), left)
  }
  const byExit = (code, signal) => (code === 0 && !over ? null : Object.assign(new Error(over ? 'Its output was too long' : `Exited with ${code ?? signal}`), { code: typeof code === 'number' ? code : null, signal, killed: !!signal }))
  proc.stdout.on('data', take(out))
  proc.stderr.on('data', take(err))
  proc.on('error', (e) => finish(e))
  proc.on('exit', (code, signal) => { killGroup(proc, 'SIGKILL'); setTimeout(() => finish(byExit(code, signal), true), GRACE) })
  proc.on('close', (code, signal) => finish(byExit(code, signal)))
  proc.letGo = () => finish(byExit(proc.exitCode, proc.signalCode || 'SIGKILL'), true)
  return proc
}
// ...and on Windows, where a program's own tree is ended (killGroup), the same.
function launchTree(file, args, o, done) {
  let ended = false
  const finish = (e, stdout, stderr, left = false) => { if (!ended) { ended = true; done(e, stdout, stderr, left) } }
  const proc = launchCli(file, args, o, (e, stdout, stderr) => finish(e, stdout, stderr))
  proc.letGo = () => { proc.stdout?.destroy(); proc.stderr?.destroy(); finish(Object.assign(new Error('Stopped'), { code: null, killed: true }), '', '', true) }
  proc.on?.('exit', () => setTimeout(() => proc.letGo(), GRACE))
  return proc
}
// Run a program in a group of its own: { err, stdout, stderr, timedOut, left }.
function runGroup(id, file, args, { cwd, env, timeoutMs, maxBuffer = 16 * 1024 * 1024 }) {
  return new Promise((resolve) => {
    let timedOut = false
    let proc = null
    const timer = setTimeout(() => { timedOut = true; stopProc(id) }, timeoutMs)
    const done = (err, stdout, stderr, left = false) => {
      clearTimeout(timer)
      procs.delete(id)
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || ''), timedOut, left })
    }
    try {
      proc = IS_WIN ? launchTree(file, args, { cwd, env, maxBuffer, windowsHide: true }, done) : spawnGroup(file, args, { cwd, env, maxBuffer }, done)
    } catch (e) {
      clearTimeout(timer)
      return resolve({ err: e, stdout: '', stderr: '', timedOut: false, left: false })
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
    return { text: fromFile ?? (events.length ? said.at(-1) || '' : out), usage, model: null, session: events.find((e) => e.type === 'thread.started')?.thread_id || null }
  }
  return { text: fromFile ?? out, usage: null, model: null }
}

// What a worker is told: its part, and how it works here. Short, since each run pays for it.
function workerPrompt(prompt, { role, mode, verifyCommand }) {
  const rules = [
    `Role: ${role}`,
    mode === 'readonly'
      ? 'Read only: change no files. Answer briefly and concretely, with exact file paths and line numbers.'
      : 'You are in a copy of the folder made for this task. Change only what the task needs. Don\'t use git: there is no repository here.',
    verifyCommand ? `This check runs on your changes afterwards, once the person allows it: ${verifyCommand}` : null,
    `End with a short summary: what you ${mode === 'readonly' ? 'found and which files you read' : 'did, which files you changed'}, and anything left to look at.`,
  ].filter(Boolean).join('\n')
  return `${rules}\n\nTask:\n${prompt}`
}

// A worker's message, for the tray: its first line, no paths.
const said = (text) => copy.asRead(String(text || '').split('\n').map((l) => l.trim()).find(Boolean)?.slice(0, 2000).replace(/(?:[A-Za-z]:)?(?:[\\/][^\s\\/:'"]+){2,}[\\/]?/g, '…').slice(0, 200) || '')

// Claude Code's settings for one worker: Bridge AI's, and of the person's own only what limits it
// (their deny and ask rules: nobody is asked here, so an ask is a no) and how it signs in and which
// models it may use. No MCP tool, whatever brought one, and no page published. Never what widens it
// (allow rules, other folders) or runs something (hooks).
const SIGN_IN = ['env', 'apiKeyHelper', 'awsAuthRefresh', 'awsCredentialExport', 'gcpAuthRefresh', 'forceLoginMethod', 'forceLoginOrgUUID', 'availableModels', 'modelOverrides', 'model']
function claudeSettings(env) {
  const mine = settingsJson(path.join(env.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude'), 'settings.json'), "Claude Code's own")
  const rules = (k) => (Array.isArray(mine.permissions?.[k]) ? mine.permissions[k].filter((r) => typeof r === 'string') : [])
  return {
    ...Object.fromEntries(SIGN_IN.filter((k) => mine[k] !== undefined).map((k) => [k, mine[k]])),
    permissions: { ...KEPT_SETTINGS.permissions, blockWritesOutsideWorkingDirectories: true, disableBypassPermissionsMode: 'disable', deny: ['mcp__*', ...rules('deny'), ...rules('ask')] },
    disableAllHooks: true, disableClaudeAiConnectors: true, autoMemoryEnabled: false, enableArtifact: false,
  }
}

// What Codex needs and says for one worker: { bin (its own program), reads (where that is, which its
// sandbox starts again inside it), model, keep (settings of the person's that say how it signs in,
// carried over, their config.toml not being loaded) }. Refused, saying why, where that would leave
// out something of theirs that matters: another provider for its models, or a permission profile of
// their own. (An organization's settings that set Codex's sandbox, which would replace this one:
// agentlimits.js, before anything is copied.)
function codexHere(found, env, mode) {
  const home = env.CODEX_HOME || path.join(HOME, '.codex')
  const mine = settingsToml(settingsText(path.join(home, 'config.toml'), "Codex's own"), "Codex's own")
  if ((mine.model_provider !== undefined && mine.model_provider !== 'openai') || mine.openai_base_url !== undefined || mine.chatgpt_base_url !== undefined || mine.oss_provider !== undefined || mine.profile !== undefined) {
    throw plain('Your Codex settings send its work through a provider or profile of your own, which a subagent can\'t use yet. Pick Claude Code for this session\'s subagents instead.', 'settings')
  }
  if (ownPermissions(mine)) {
    throw plain('Your Codex settings have permissions of your own, which a subagent can\'t be held to yet. Pick Claude Code for this session\'s subagents instead.', 'settings')
  }
  if (mode === 'worktree' && mine.sandbox_mode === 'read-only') throw plain('Your Codex settings keep it read-only, so it can\'t change files as a subagent either. Ask it for a read-only answer, or change that in Codex.', 'settings')
  const bin = realOf(found)
  // (npm's: a script beside the program it starts, in a package of its own.)
  const pkg = /^(.*[\\/]node_modules[\\/]@openai)[\\/]/.exec(bin)?.[1]
  const beside = path.dirname(bin)
  return {
    bin,
    reads: [pkg || (HOME === beside || HOME.startsWith(beside + path.sep) ? bin : beside)],
    model: VALID_MODEL.test(mine.model || '') ? mine.model : null,
    keep: ['cli_auth_credentials_store', 'forced_login_method', 'forced_chatgpt_workspace_id', 'model_reasoning_effort'].filter((k) => typeof mine[k] === 'string' && mine[k]).map((k) => [k, mine[k]]),
  }
}
const realOf = (p) => { try { return fs.realpathSync(p) } catch { return path.resolve(p) } }
// Whether Codex really holds commands to what a worker is given, asked of Codex itself before each
// run (codex sandbox: no model, nothing spent): a file just outside the copy can't be read or
// written, and one in it can be read. A Codex too old for the profile, or one whose settings
// put another in its place, doesn't pass, and isn't started.
async function codexHolds(run, mode, o, env) {
  const canary = path.join(o.dir, 'canary')
  const home = path.join(o.dir, 'codex-home')
  const inside = path.join(run.copy.work, `.bridge-${crypto.randomBytes(6).toString('hex')}`)
  fs.mkdirSync(home, { recursive: true, mode: 0o700 })
  fs.writeFileSync(canary, 'outside\n', { mode: 0o600 })
  fs.writeFileSync(inside, 'inside\n', { mode: 0o600 })
  try {
    const look = 'cat "$1" >/dev/null 2>&1 && exit 21; (echo x > "$1") 2>/dev/null && exit 22; cat "$2" >/dev/null || exit 23; [ "$3" = worktree ] || { (echo x > "$2") 2>/dev/null && exit 24; }; exit 0'
    const r = await runGroup(run.id, o.codex.bin, ['sandbox', ...codexHeld(mode, o), '-P', PROFILE, '-C', run.copy.work, '--', '/bin/sh', '-c', look, 'sh', canary, inside, mode], { cwd: run.copy.work, env: { ...env, CODEX_HOME: home }, timeoutMs: 30_000 })
    if (run.aborted) throw plain('Stopped.', 'aborted')
    if (!r.err && fs.readFileSync(canary, 'utf8') === 'outside\n') return
    console.log(`Subagent ${run.id}: Codex isn't held to its copy: ${r.err?.code ?? ''} ${String(r.stderr).trim().split('\n')[0].slice(0, 300)}`)
    throw plain('Codex on this computer can\'t be held to its own copy of your folder, so it wasn\'t started. Update Codex, or pick Claude Code for this session\'s subagents.', 'held')
  } finally {
    fs.rmSync(inside, { force: true })
    fs.rmSync(home, { recursive: true, force: true })
  }
}

// The one account a worker runs on: { id, label, space } (space: it's the space's own). Its space's
// for that agent; else the main agent's, for a worker of its own kind; else your default. (null: an
// agent Bridge AI keeps no accounts for.)
// What the person's own settings keep these two agents from: the one that asked, on its account, and
// the worker, on its own (acct), in the agent's folder as it's named and as it really is.
function limitsHere(agent, kind, acct) {
  const envOf = (k, id) => (id && accounts.supports(k) && !localHome.isLocal(id) ? accounts.envFor(k, id) : {})
  return limitsOf([{ kind: agent.kind, env: envOf(agent.kind, agent.accountId) }, { kind, env: envOf(kind, acct.id) }], [...new Set([path.resolve(agent.cwd), realOf(agent.cwd)])])
}
async function accountFor(agent, kind) {
  if (!accounts.supports(kind)) return { id: null, label: null, space: false }
  const own = (await accountsOfFn(agent.paneId))?.[kind]
  if (own?.problem) throw plain(own.problem, 'spaceAccount')
  const id = own?.id || (kind === agent.kind && agent.accountId && !localHome.isLocal(agent.accountId) ? agent.accountId : accounts.activeId(kind))
  if (id && !accounts.there(kind, id)) throw plain(`The ${adapter(kind).label} account for this session was removed. Choose another in the space's menu.`, 'spaceAccount')
  return { id, label: accounts.nameOf(kind, id), space: !!own?.id }
}

// A worker, run once, on that account and no other: { text, usage, model }.
async function runWorker(run, acct, { bin, prompt, model, timeoutMs }) {
  const kind = run.provider
  const label = adapter(kind).label
  const c = run.copy
  const tmp = path.join(c.dir, 'tmp')
  fs.mkdirSync(tmp, { recursive: true, mode: 0o700 })
  const env = agentEnv(await loginPath(), { ...providerEnv(), ...(acct.id ? accounts.envFor(kind, acct.id) : {}), TMPDIR: tmp, ...(kind === 'claude' ? { ENABLE_CLAUDEAI_MCP_SERVERS: 'false' } : {}) })
  const o = { dir: c.dir, out: path.join(c.dir, 'answer.txt'), session: crypto.randomUUID(), codex: null }
  if (kind === 'claude') writeFileAtomic(path.join(c.dir, 'claude-settings.json'), `${JSON.stringify(claudeSettings(env))}\n`, { mode: 0o600 })
  if (kind === 'codex') {
    o.codex = codexHere(bin, env, run.mode)
    await codexHolds(run, run.mode, o, env)
  }
  const on = accounts.supports(kind) ? accounts.idOfEnv(kind, env) : null
  // (Not while a renewal of its sign-in runs, and none starts while this does: accounts.js.)
  const over = await accounts.starting([on])
  const started = Date.now()
  let r
  try {
    if (run.aborted) throw plain('Stopped.', 'aborted')
    r = await runGroup(run.id, o.codex?.bin || bin, WORKERS[kind][run.mode](prompt, model || null, o), { cwd: c.work, env, timeoutMs })
  } finally {
    over()
    fs.rmSync(path.join(c.dir, 'claude-settings.json'), { force: true }) // (your own env may be in it)
  }
  let fromFile = null
  try { fromFile = fs.readFileSync(o.out, 'utf8') } catch { /* not written */ }
  const parsed = parseWorkerOutput(kind, r.stdout, fromFile)
  // What it took, under the account it ran on, also when it was stopped or failed on the way.
  const session = kind === 'claude' ? o.session : parsed.session
  if (session && on) accounts.ranOn(session, on, started)
  if (parsed.usage) {
    run.usage = parsed.usage
    usagelog.record({ id: `cli:${kind}`, feature: 'subagent', usage: { ...parsed.usage, model: parsed.model || model || null }, ms: Date.now() - started })
  }
  if (run.aborted) throw plain('Stopped.', 'aborted')
  const text = String(parsed.text || '').trim()
  if (isLimit(text) || isLimit(r.stderr)) {
    throw plain(`${label} is at its usage limit${acct.label ? ` on ${acct.label}` : ''}. ${acct.space ? 'This space stays on that account' : 'Bridge AI doesn\'t move a subagent to another of your accounts by itself'}, so this one stopped.`, 'limit')
  }
  if (r.timedOut) throw plain(`${label} took longer than ${howLong(timeoutMs)}, so it was stopped.`, 'timeout')
  if (r.err) {
    if (/unknown option|unexpected argument|unrecognized/i.test(r.stderr)) throw plain(`${label} on this computer is too old to be a subagent: it can't be held to its own copy of your folder. Update it, then ask again.`, 'held')
    const why = said(r.stderr) || said(text)
    throw Object.assign(plain(why ? `${label} stopped with an error: ${why}` : `${label} stopped with an error.`, 'exit'), { detail: String(r.stderr || text || '').trim().slice(0, 600) })
  }
  return { text: text || '(no output)', model: parsed.model }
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
  const folder = folders.get(String(paneId))
  if (folder && realOf(agent.cwd) !== folder) throw plain("This session's folder has been moved, or something else is in its place, since it was started, so a subagent isn't given it. Start the session again.", 'copy', 409)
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
  const role = asLine(input.role || `${label} subtask`)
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
  const budget = budgetOf(paneId, agent.sessionId)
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
    brief: copy.asRead(prompt.slice(0, 1200)),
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
    account: null,
    copy: null, // its copy of the folder and Bridge AI's repository for it (agentcopy.js makeCopy)
    work: null, // what it changed, once it's over (agentcopy.js takeWork)
    left: null, // what of the folder wasn't in its copy
    limits: null, // what the person's own settings keep its agents from (agentlimits.js)
    held: null,
    denied: null, // files it changed that those settings keep agents from changing
    runs: null,
    diff: null, // what it changed, as a person reads it (diffOf), its lines, and each file's own
    lines: 0,
    each: [],
    overlap: null, // files changed in the folder since, which its changes no longer fit
    merged: null, // files changed in the folder since too, which applying puts together
    quality: null,
    check: null,
    blocked: null,
    applied: null,
    aborted: false,
  }
  map.set(id, run)
  trimHistory(paneId)
  const starting = mode === 'worktree' ? `Starting ${label}${w.model ? ` (${w.model})` : ''} in its own copy of your folder…` : `Starting ${label}${w.model ? ` (${w.model})` : ''}, read-only…`

  const stopped = () => run.aborted
  const go = async () => {
    try {
      // (Who it runs as, and what your settings keep from it, before anything of the folder is copied.)
      aiConsent.needAgent(kind, 'subagent')
      const acct = await accountFor({ ...agent, paneId: String(run.paneId) }, kind)
      run.account = acct.id ? { id: acct.id, label: acct.label } : null
      run.limits = await limitsHere(agent, kind, acct)
      run.copy = await copy.makeCopy(agent.cwd, runDir(run), { stopped, limits: run.limits, changes: mode === 'worktree' })
      if (run.aborted) throw plain('Stopped.', 'aborted')
      run.left = leftOut(run.copy.left)
      note(run, { kind: 'tool', tool: mode === 'worktree' ? 'Copy' : 'Read-only copy', hint: 'Your folder as it is now' })
      const res = await runWorker(run, acct, { bin: found.path, prompt: workerPrompt(prompt, { role, mode, verifyCommand }), model: w.model, timeoutMs })
      if (run.aborted) throw plain('Stopped.', 'aborted')
      run.result = res.text.slice(0, 16_000)
      if (res.model) run.model = res.model
      if (mode === 'readonly') {
        await dropCopy(run)
        return settle(run, 'done', 'Answered, read-only.')
      }
      await collect(run)
      if (run.aborted) throw plain('Stopped.', 'aborted')
      if (!run.work) {
        await dropCopy(run)
        return settle(run, 'done', 'Finished without changing any files.')
      }
      if (run.blocked || !verifyCommand) return settle(run, 'done', `Finished: ${changedLine(run)}. ${run.blocked || 'No check was given.'}`)
      run.check = { command: verifyCommand, state: 'waiting', exitCode: null, output: null, warn: warningsOf(verifyCommand) }
      // (Always a person's to run, on Full access too.)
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
    keepBudgets()
    run.status = 'running'
    run.needs = null
    note(run, { kind: 'text', text: starting })
    return go()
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

// What a worker changed, taken out of its copy: the diff, and whether it can be applied at all.
async function collect(run) {
  const w = await copy.takeWork(run.copy, { stopped: () => run.aborted })
  const warnings = []
  if (w.git.length || w.inner.length) warnings.push(`It made a git repository of its own in its copy (${few([...w.git, ...w.inner])}), which isn't part of its changes.`)
  if (w.missed.length) warnings.push(`Bridge AI couldn't read some files it left (${few(w.missed)}), so they aren't part of its changes.`)
  if (w.kept.length) warnings.push(`It only wrote these names another way (${w.kept.slice(0, 3).map((x) => x.map(copy.nameRead).join(' to ')).join(', ')}${w.kept.length > 3 ? ` and ${w.kept.length - 3} more` : ''}), which Bridge AI doesn't do in your folder: each file keeps its name.`)
  if (w.ignored.length) warnings.push(`It made new files that git ignores in this folder (${few(w.ignored)}), so they aren't part of its changes.`)
  const big = Buffer.byteLength(w.patch, 'utf8') > MAX_PATCH_BYTES
  // (A new file where one the settings keep from them is counts too: it isn't theirs to know of.)
  run.denied = asListed(await copy.matching(run.copy, [...run.limits.unwritten, ...run.limits.unread], w.files))
  if (w.outside.length) run.blocked = `It adds a link to somewhere outside your project (${few(w.outside)}), so it can't be applied.`
  else if (w.lost.length) run.blocked = `Bridge AI couldn't read ${few(w.lost)} as the subagent left ${w.lost.length === 1 ? 'it' : 'them'}, so its changes can't be applied.`
  else if (big) run.blocked = 'Its changes are over 256 KB, too large to apply from here.'
  if (big) warnings.push('Its changes are over 256 KB, too large to apply from here.')
  run.quality = { filesChanged: w.files.map(copy.nameRead), insertions: w.insertions, deletions: w.deletions, diffStat: w.each.slice(0, 40).map((f) => `${copy.nameRead(f.path)} | ${f.text ? `+${f.ins} -${f.del}` : 'not text'}`).join('\n') + (w.each.length > 40 ? `\nand ${w.each.length - 40} more files` : ''), warnings }
  for (const text of warnings) run.steps.push({ kind: 'text', text, ts: now() })
  if (!w.commit && !run.blocked) return
  run.work = w
  run.diff = w.diff.slice(0, MAX_READ)
  if (run.diff.length < w.diff.length) run.diff += `\nThe rest (${(w.diff.length - run.diff.length).toLocaleString('en-US')} characters) isn't kept.\n`
  run.lines = lineCount(run.diff)
  run.each = w.each
  run.held = asListed(copy.heldIn(run.copy, w.files))
  run.runs = w.files.filter(runnableFile).map(copy.nameRead)
}
// Files a person looks over before a change is applied: those something is run from first, as read.
// (What an agent or an editor only reads as words comes after what it takes commands from.)
const WORDS = /\.(?:md|mdc|markdown|txt|rst)$|(?:rules|hints|guidelines)$/i
const canRun = (f) => runnableFile(f) || !WORDS.test(f)
const asListed = (list) => [...list.filter(canRun), ...list.filter((f) => !canRun(f))].map(copy.nameRead)
const lineCount = (text) => { let n = 0; for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) n++; return n }
export const heldFile = copy.heldFile
const asFound = (f) => String(f).normalize('NFC').toLowerCase()
const runnableFile = (f) => { const p = asFound(f); return RUNNABLE.test(p) || RUN_NAMES.test(p) || RUN_DIRS.test(p) }
// Files a check could run (scripts, code, tests, build files): named on its card.
const RUNNABLE = /\.(sh|bash|zsh|fish|command|js|mjs|cjs|ts|mts|cts|jsx|tsx|py|rb|pl|php|go|rs|java|kt|swift|c|cc|cpp|h|hpp|lua|ps1|bat|cmd)$/i
const RUN_NAMES = /(^|\/)(package\.json|makefile|gnumakefile|justfile|rakefile|gemfile|pyproject\.toml|setup\.py|setup\.cfg|tox\.ini|pytest\.ini|cargo\.toml|go\.mod|dockerfile|\.npmrc|\.yarnrc(\.yml)?|[^/]+\.config\.[^/.]+)$/
const RUN_DIRS = /(^|\/)(tests?|spec|__tests__|scripts?|bin)\//i

// A run's changes to read, a part at a time from a place in them: { text, from, next (null at the end),
// total, lines }; or whole, as a patch to copy (patch).
export function diffOf(paneId, id, { from = 0, part = PERSON_PART, whole = false } = {}) {
  const run = findRun(paneId, id)
  if (!run.diff) throw plain('Its changes aren\'t kept any more.', 'gone', 404)
  if (whole) {
    if (!run.work || run.work.patch.length > MAX_READ) throw plain(run.work ? 'Its changes are too large to copy from here.' : 'Its changes aren\'t kept any more.', 'gone', 409)
    return { patch: run.work.patch, hidden: copy.asRead(run.work.patch) !== run.work.patch }
  }
  const text = run.diff
  const at = Math.min(Math.max(0, Math.trunc(Number(from)) || 0), text.length)
  let to = Math.min(text.length, at + part)
  if (to < text.length) {
    const line = text.lastIndexOf('\n', to - 1) + 1
    if (line > at + part / 2) to = line
    else if (/[\ud800-\udbff]/.test(text[to - 1])) to--
  }
  return { text: text.slice(at, to), from: at, next: to < text.length ? to : null, total: text.length, lines: run.lines }
}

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
    if (!['notFound', 'off', 'notPicked', 'mode', 'limit', 'timeout', 'exit', 'held', 'settings', 'spaceAccount', 'noRepo', 'noFiles', 'tooMuch', 'copy', 'git'].includes(e.code)) console.log(`Subagent ${run.id}: ${e.stack || e.message}`)
    run.steps.push({ kind: 'text', text: `Error: ${run.error.slice(0, 240)}`, ts: now() })
  }
  // (Its work kept only when there is some: a check that couldn't run leaves it to look at.)
  if (run.copy && (run.status === 'stopped' || !run.work)) await dropCopy(run)
  note(run)
  return packet(run)
}

// The check: in a fresh checkout of what would be applied (the agents' environment, a group of its
// own), after a person's OK, and that checkout gone after. Its caller holds its place (hold).
async function verify(run) {
  try {
    run.status = 'running'
    run.needs = null
    run.check = { ...run.check, state: 'running' }
    note(run, { kind: 'tool', tool: 'Check', hint: run.check.command })
    const folder = await copy.checkout(run.copy, run.work.commit, { stopped: () => run.aborted })
    if (run.aborted) throw plain('Stopped.', 'aborted')
    const shell = IS_WIN ? (process.env.ComSpec || 'cmd.exe') : '/bin/sh'
    const args = IS_WIN ? ['/d', '/s', '/c', run.check.command] : ['-c', run.check.command]
    const timeoutMs = testTimeout() || VERIFY_TIMEOUT_MS
    const r = await runGroup(run.id, shell, args, { cwd: folder, env: agentEnv(await loginPath(), { CI: '1' }), timeoutMs, maxBuffer: 4 * 1024 * 1024 })
    await copy.remove(folder) // (gone before it's said to be over)
    if (run.aborted) throw plain('Stopped.', 'aborted')
    const exitCode = r.err ? (typeof r.err.code === 'number' ? r.err.code : 1) : 0
    const output = [r.stdout, r.stderr].filter(Boolean).join('\n').trim().slice(-6000)
    if (r.left && !IS_WIN) run.steps.push({ kind: 'text', text: 'Your check left a program running on this computer, which Bridge AI couldn\'t stop.', ts: now() })
    run.check = { ...run.check, state: r.timedOut ? 'timeout' : r.err ? 'failed' : 'passed', exitCode, output }
    run.status = r.err ? 'failed' : 'done'
    note(run, { kind: 'text', text: r.timedOut ? `Your check took longer than ${howLong(timeoutMs)}, so it was stopped.` : r.err ? `Your check failed (exit code ${exitCode}).` : 'Your check passed.' })
    return packet(run)
  } catch (e) {
    return failed(run, e)
  } finally {
    if (run.copy) await copy.remove(path.join(run.copy.dir, 'check'))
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
  if (!run.work || procs.has(run.id)) throw plain('Its changes are gone, so the check can\'t run.', 'gone', 409)
  if (run.applying) throw plain(APPLYING, 'applying', 409)
  hold(paneId, run.id) // (room for it now, or the person is told why not)
  verify(run)
  return { id: run.id, check: 'running', message: 'Running its check.' }
}

export async function getSubagent(paneId, id, { wait = false, diffFrom = 0 } = {}) {
  const run = findRun(paneId, id)
  if (wait) {
    const until = Date.now() + PERSON_WAIT_MS
    while (run.status === 'running' || (run.status === 'waiting' && Date.now() < until)) {
      await changed(run, run.status === 'waiting' ? Math.max(0, until - Date.now()) : 0)
    }
  }
  return packet(run, diffFrom)
}

// Apply or discard. by: 'agent' (apply_subagent) or 'person' (the card, over HTTP); anyway: the
// person chose to apply one without a passing check, or that changes held or denied files; all: ...and one longer than the
// part of it they were shown (PERSON_PART), knowing so; decline: the person said no.
const APPLYING = 'Its changes are being put in your folder now. It takes a moment.'
export async function applySubagent(paneId, id, { discard = false, by = 'agent', anyway = false, decline = false, all = false } = {}) {
  const run = findRun(paneId, id)
  if (run.status === 'running') throw plain('Wait for the subagent to finish before applying or discarding its changes.', 'running', 409)
  if (run.status === 'stopped' && !discard) throw plain('This subagent was stopped, so it has nothing to apply.', 'stopped', 409)
  if (run.status === 'setAside') throw plain('This subagent was set aside when Bridge AI restarted, so it has nothing to apply.', 'setAside', 409)
  if (run.needs === 'budget' && !discard) throw plain("It hasn't started: it waits for the person's OK to keep going.", 'budget', 409)
  if (run.mode !== 'worktree') throw plain('A read-only subagent has no changes to apply.', 'readonly', 400)
  if (run.applied) return { id: run.id, applied: run.applied, message: `Already ${run.applied}.` }
  if (discard) {
    if (run.applying) throw plain(APPLYING, 'applying', 409)
    await dropCopy(run)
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
  if (run.blocked) throw plain(run.blocked, 'blocked', 409)
  if (!run.work) throw plain('This subagent made no changes to apply.', 'empty', 409)
  if (run.applying) throw plain(APPLYING, 'applying', 409)
  if (!appliesHere) {
    if (by === 'agent') return { id: run.id, applied: null, message: `${NOT_HERE}, so these aren't. If you should make them, make them yourself from its diff (get_subagent gives all of it), as your own access allows; or the person copies them from the Subagents card.` }
    throw plain(`${NOT_HERE}. You can read these and copy them from the card.`, 'notHere', 409)
  }
  if (by === 'person' && !all && run.diff.length > PERSON_PART) throw plain(`Its changes are ${run.lines.toLocaleString('en-US')} lines, more than you've been shown. Look at the rest, or say to apply all of them.`, 'unseen', 409)
  run.applying = applyNow(run, { by, anyway })
  try { return await run.applying } finally { run.applying = null }
}
// One that overlaps what changed in the folder since it started: nobody applies it. Its card has the files
// and its changes to copy, the agent is told to ask for it again; looked at anew if it's asked to be applied
// again (your change may be gone by then).
const overlaps = (run) => `${run.overlap.length ? `${few(run.overlap, 5)} ${run.overlap.length === 1 ? 'has' : 'have'} changed in the folder since it started` : 'The folder has changed since it started'}, so its changes no longer fit and can't be applied`
function setOverlap(run, files) {
  run.overlap = asListed(files)
  run.merged = null
  run.needs = null
  if (run.status === 'waiting') run.status = ['failed', 'timeout'].includes(run.check?.state) ? 'failed' : 'done'
  note(run, { kind: 'text', text: `${overlaps(run)}.` })
}
const AGAIN = 'Nobody can apply these, the person neither. If that part is still needed, run it again with run_subagent, on the files as they are now, then discard this one.'
async function applyNow(run, { by, anyway }) {
  const passed = run.check?.state === 'passed'
  const held = run.held?.length ? run.held : null
  const denied = run.denied?.length ? run.denied : null
  if (by === 'agent' && run.needs === 'verify') {
    // (Its check's question stays the question: applying comes after it's answered.)
    return { id: run.id, applied: null, waiting: true, message: "Its check is still waiting for the person's OK. Once it has run (or been skipped), call apply_subagent again." }
  }
  const agent = by === 'agent' ? await findAgentFn(run.paneId).catch(() => null) : null
  const fit = await copy.fits(run.copy, run.work)
  const badCheck = ['failed', 'timeout'].includes(run.check?.state)
  if (!fit.clean) {
    setOverlap(run, fit.files)
    if (by === 'agent') return { id: run.id, applied: null, overlap: run.overlap.slice(0, 200), message: `${overlaps(run)}. ${AGAIN}` }
    throw plain(`${overlaps(run)}. Nothing was applied.`, 'conflict', 409)
  }
  run.overlap = null
  // (Files changed in the folder since, on lines of their own: they come out with both, and that's said.)
  run.merged = fit.merged.length ? fit.merged.map(copy.nameRead) : null
  if (by === 'agent') {
    // All of what the person should know of it, each said on the card whatever else is asked.
    const whys = [
      denied && ['denied', `it changes files the person's settings keep agents from changing (${allOf(denied)})`],
      held && ['settings', `it changes settings or instructions that tools follow by themselves (${allOf(held)})`],
      !passed && (badCheck ? ['check', 'its check did not pass'] : ['nocheck', 'it has no passing check']),
      levelOf(agent) === 'ask' && ['ask', null],
    ].filter(Boolean)
    if (whys.length) {
      run.needs = 'apply'
      run.applyWhy = whys[0][0]
      run.status = 'waiting'
      note(run, { kind: 'text', text: 'Applying waits for your OK.' })
      const words = whys.map(([, w]) => w).filter(Boolean)
      return { id: run.id, applied: null, waiting: true, message: `Waiting for the person's OK on the Subagents card${words.length ? `: ${words.join('; ')}` : ''}. Call get_subagent with wait=true to hear when they answer.` }
    }
  } else if ((!passed || held || denied) && !anyway) {
    throw plain(denied ? `It changes files your settings keep your agents from changing (${allOf(denied)}). Apply anyway once you've read them.` : held ? `It changes settings or instructions that tools follow by themselves (${allOf(held)}). Apply anyway once you've read them.` : 'It has no passing check. Apply anyway to apply it all the same.', 'confirm', 409)
  }
  // (What fits is applied as the two merged: the difference from your folder as it is now.)
  const applied = await copy.applyTo(run.copy, fit.patch)
  if (!applied.ok) {
    console.log(`Subagent ${run.id}: git apply: ${String(applied.err || '').split('\n')[0].slice(0, 300)}`)
    if (applied.fits) throw plain("Git couldn't apply its changes. Look at your folder's changes before trying again.", 'apply', 409)
    setOverlap(run, applied.files) // (changed since it was compared, a moment ago)
    if (by === 'agent') return { id: run.id, applied: null, overlap: run.overlap.slice(0, 200), message: `${overlaps(run)}. ${AGAIN}` }
    throw plain(`${overlaps(run)}. Nothing was applied.`, 'conflict', 409)
  }
  await dropCopy(run)
  run.applied = 'applied'
  run.needs = null
  if (run.status === 'waiting') run.status = ['failed', 'timeout'].includes(run.check?.state) ? 'failed' : 'done'
  const both = run.merged ? ` ${run.merged.length === 1 ? `${few(run.merged)} had` : `${few(run.merged, 5)} had`} been changed in the folder since it started, so ${run.merged.length === 1 ? 'it has' : 'they have'} both changes now.` : ''
  note(run, { kind: 'text', text: `Applied ${filesSaid(run.quality?.filesChanged?.length || 0)} to your folder.${both}` })
  return { id: run.id, applied: 'applied', filesChanged: (run.quality?.filesChanged || []).slice(0, 200), ...(run.merged ? { merged: run.merged.slice(0, 200) } : {}), message: `Applied ${filesSaid(run.quality?.filesChanged?.length || 0)}.${both}` }
}

export async function cancelSubagent(paneId, id) {
  const run = findRun(paneId, id)
  if (run.applying) throw plain(`${APPLYING} It can't be stopped halfway: look at your folder's changes once it's done.`, 'applying', 409)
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

// from: where in its changes the part given starts.
function packet(run, from = 0) {
  if (run.status === 'setAside') return { id: run.id, status: 'setAside', role: run.role, updatedAt: run.updatedAt, message: 'Set aside when Bridge AI restarted: what it was waiting for, and any changes it kept, are gone. Run it again if it\'s still needed.' }
  const q = run.quality
  const d = run.diff ? diffOf(run.paneId, run.id, { from, part: AGENT_PART }) : null
  const forPerson = [run.denied?.length ? `files the person's settings keep agents from changing (${allOf(run.denied)})` : null, run.held?.length ? `settings or instructions that tools follow by themselves (${allOf(run.held)})` : null].filter(Boolean)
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
    ...(run.account ? { account: run.account.label } : {}),
    ...(run.left ? { leftOut: run.left } : {}),
    quality: q ? { ...q, filesChanged: q.filesChanged.slice(0, 200), files: q.filesChanged.length, check: run.check } : run.check ? { check: run.check } : null,
    ...(d ? { diff: d.text, ...(d.from || d.next ? { diffShown: `characters ${d.from} to ${d.from + d.text.length} of ${d.total}${d.next ? `: call get_subagent with diffFrom=${d.next} for more` : ''}` } : {}) } : {}),
    applied: run.applied,
    ...(run.blocked ? { blocked: run.blocked } : {}),
    ...(run.overlap && !run.applied ? { overlap: run.overlap.slice(0, 200), message: `${overlaps(run)}. ${AGAIN}` } : {}),
    ...(forPerson.length ? { heldForPerson: `It changes ${forPerson.join(' and ')}: only the person can apply it.` } : {}),
    ...(run.needs ? { waitingFor: run.needs === 'verify' ? `the person's OK to run your check: ${run.check?.command}` : "the person's OK to apply" } : {}),
    ...(run.needs === 'verify' ? { message: 'Its changes are ready. Your check runs once the person OKs it on the Subagents card. Look at its diff meanwhile.' } : {}),
    ...(run.needs === 'budget' ? { waitingFor: "the person's OK to keep going (this session has run its subagents so far)" } : {}),
  }
}

// ---------- For the tray, the fleet and the pane's life ----------

// How a person can apply it: 'apply', 'anyway' (no passing check), or null (they can't: nothing to
// apply, or it can't be).
const applyAs = (r) => (!appliesHere || r.mode !== 'worktree' || r.status === 'running' || r.status === 'stopped' || r.applied || r.blocked || r.overlap || !r.work ? null : r.check?.state === 'passed' && !r.held?.length && !r.denied?.length ? 'apply' : 'anyway')

// A run's lists of files: the first of each with the rest of what's said of it, all of them once asked for.
const LISTED = 20
const MAX_LISTED = 20_000
const notText = (r) => r.each.filter((f) => !f.text).map((f) => copy.nameRead(f.path))
const listsOf = (r) => ({ held: r.held || [], denied: r.denied || [], runs: r.runs || [], merged: r.merged || [], overlap: r.overlap || [], files: r.quality?.filesChanged || [], notText: notText(r) })
const longLists = (r) => { const l = Object.entries(listsOf(r)).filter(([, x]) => x.length > LISTED).map(([k, x]) => [k, x.length]); return l.length ? Object.fromEntries(l) : null }
export const filesOf = (paneId, id) => Object.fromEntries(Object.entries(listsOf(findRun(paneId, id))).map(([k, x]) => [k, x.slice(0, MAX_LISTED)]))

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
      account: r.account,
      leftOut: r.left,
      quality: r.quality && { filesChanged: r.quality.filesChanged.slice(0, LISTED), files: r.quality.filesChanged.length, insertions: r.quality.insertions, deletions: r.quality.deletions, warnings: r.quality.warnings },
      check: r.check,
      blocked: r.blocked,
      held: r.held?.length ? r.held.slice(0, LISTED) : null,
      denied: r.denied?.length ? r.denied.slice(0, LISTED) : null,
      // (Files changed in the folder since, so it can't be applied. [] when it's the folder itself.)
      overlap: r.overlap && !r.applied ? r.overlap.slice(0, LISTED) : null,
      merged: r.needs === 'apply' && r.merged ? r.merged.slice(0, LISTED) : null,
      // (Longer lists than that aren't sent again and again: how long each is, and the card asks once, filesOf.)
      long: longLists(r),
      // (Its changes to read: how many lines, whether the first part is all of them, and what's in them
      // that isn't text. Applying is off where nothing holds it: said on the card.)
      diff: r.diff ? { lines: r.lines, long: r.diff.length > PERSON_PART, notText: notText(r).slice(0, LISTED), copies: !!r.work } : null,
      applyOff: !appliesHere && !!r.work && !r.applied && !r.blocked && r.status !== 'running',
      runs: r.runs?.length ? r.runs.slice(0, LISTED) : null,
      canDiscard: r.mode === 'worktree' && !r.applied && !!r.work && r.status !== 'running',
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
  folders.delete(String(from)) // (the new one has its own, from its start: flags)
  if (allBudgets().has(String(from))) { budgets.set(String(to), budgets.get(String(from))); budgets.delete(String(from)); keepBudgets() }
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
  // (Its conversation's count stays: opened again, it goes on from there.)
  const over = [...allBudgets().keys()].filter((pid) => !pid.startsWith('s:') && !keep.has(pid) && !runsByPane.has(pid))
  if (over.length) { for (const pid of over) budgets.delete(pid); keepBudgets() }
  for (const m of [keys, folders]) for (const pane of [...m.keys()]) if (!keep.has(pane)) m.delete(pane)
  await closed([...runsByPane.keys()].filter((pid) => !keep.has(pid)))
}
// ...now (its tab closed): stopped, its copies gone.
export async function closed(paneIds) {
  for (const pid of paneIds.map(String)) {
    const map = runsByPane.get(pid)
    if (!map) continue
    for (const r of map.values()) {
      await stopWhenFree(pid, r)
      if (r.copy && !holding.has(r.id)) await dropCopy(r)
    }
    if (![...map.values()].some((r) => procs.has(r.id))) { runsByPane.delete(pid); if (allBudgets().delete(pid)) keepBudgets() }
    keepAside()
  }
}
