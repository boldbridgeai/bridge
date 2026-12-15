// Cross-provider multi-model subagents: lets an orchestrator session (e.g. Antigravity CLI on
// Google Neon) delegate subtasks to other installed subscription CLIs (e.g. Claude Code, Codex,
// Gemini CLI) using the user's existing sign-ins, with isolated git worktrees and a built-in
// quality verification gate (diff summary, changed files, optional test/check command, and
// orchestrator review before applying changes).
//
// Security model matches screentools.js:
// - Each parent pane gets a per-pane HMAC key written to <data>/subagent-tools/<pane>.json (0o600).
// - Only /api/subagents/mcp/* accepts that key (apiauth.js sets req.subagentPane).
// - Spawned worker CLIs never inherit parent subagent MCP configs (preventing recursive loops).
// - Code-writing workers run in isolated git worktrees (worktrees.js) and never mutate the parent
//   checkout until explicitly applied after quality review.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { ROOT, NODE, IS_WIN, DATA, dataFile, ensureDir, writeFileAtomic } from './paths.js'
import { installed, adapter } from './agents.js'
import { providerEnv, subscriptions } from './providers.js'
import { agentEnv } from './runtime/spawn.js'
import { launch as launchCli, isLimit } from './consult.js'
import * as accounts from './accounts.js'
import * as worktrees from './worktrees.js'
import * as usagelog from './usagelog.js'
import * as aiConsent from './aiconsent.js'

export const SERVER = 'bridge_subagents'
export const DIR = dataFile('subagent-tools')
export const SCRIPT = path.join(ROOT, 'server', 'subagentmcp.js')
const CONFIG_FILE = path.join(DATA, 'subagents-config.json')
const BOT_RUNS = new Set(['read', 'change', 'owner'])
const VALID_MODEL = /^[A-Za-z0-9][\w.:/@[\]-]{0,99}$/
const MAX_CONCURRENT = 3
const MAX_HISTORY_PER_PANE = 20
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000
const MAX_TIMEOUT_MS = 10 * 60 * 1000
const VERIFY_TIMEOUT_MS = 2 * 60 * 1000
const MAX_PATCH_BYTES = 256 * 1024
const PREVIEW_PATCH_CHARS = 12_000

// Orchestrator CLIs that accept a session-scoped MCP server flag without modifying global settings.
const MCP_KINDS = { claude: true, agy: true, codex: !IS_WIN }

// Worker CLIs that can execute subtasks one-shot using the user's existing subscription sign-in.
export const WORKER_CLI = {
  claude: (prompt, model, mode) => [
    '-p', prompt,
    '--output-format', 'json',
    ...(model ? ['--model', model] : []),
    ...(mode === 'readonly'
      ? ['--tools', 'Read,Grep,Glob', '--permission-mode', 'dontAsk']
      : ['--permission-mode', 'acceptEdits']),
  ],
  codex: (prompt, model, mode, outFile) => [
    'exec', '--json', '--skip-git-repo-check',
    '-s', mode === 'readonly' ? 'read-only' : 'workspace-write',
    ...(outFile ? ['-o', outFile] : []),
    ...(model ? ['-m', model] : []),
    prompt,
  ],
  agy: (prompt, model, mode) => [
    '-p', prompt,
    '--output-format', 'json',
    ...(model ? ['--model', model] : []),
    '--mode', mode === 'readonly' ? 'plan' : 'accept-edits',
  ],
  gemini: (prompt, model, mode) => [
    '-p', prompt,
    ...(model ? ['-m', model] : []),
    ...(mode === 'readonly' ? [] : ['--approval-mode', 'auto_edit']),
  ],
  grok: (prompt, model) => ['-p', prompt, ...(model ? ['-m', model] : [])],
  cursor: (prompt, model) => ['-p', prompt, '--output-format', 'text', ...(model ? ['--model', model] : [])],
  opencode: (prompt, model) => ['run', ...(model ? ['-m', model] : []), prompt],
  copilot: (prompt) => ['-p', prompt],
  qwen: (prompt) => ['-p', prompt],
}

let token = () => null
let reach = () => null
let findAgentFn = async () => null
let modelsForFn = async () => ({ models: [], labels: {}, defaultModel: null })
let notifyFleet = () => {}

export function configure({ key, url, findAgent, modelsFor, onUpdate } = {}) {
  if (key) token = key
  if (url) reach = url
  if (findAgent) findAgentFn = findAgent
  if (modelsFor) modelsForFn = modelsFor
  if (onUpdate) notifyFleet = onUpdate
}

// ---------- Per-pane worker lineup persistence ----------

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
  } catch { /* non-fatal */ }
}

// Normalize a worker lineup: [{ kind, model?, account? }]
export function sanitizeWorkers(list) {
  if (!Array.isArray(list)) return []
  const seen = new Set()
  const out = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const kind = typeof item.kind === 'string' ? item.kind.trim().toLowerCase() : ''
    if (!kind || !WORKER_CLI[kind]) continue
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

export function setWorkers(paneId, workers) {
  if (!paneId) return []
  const clean = sanitizeWorkers(workers)
  const all = loadConfigs()
  if (clean.length) all[String(paneId)] = clean
  else delete all[String(paneId)]
  persistConfigs()
  notifyFleet()
  return clean
}

export function copyWorkers(fromPane, toPane) {
  if (!fromPane || !toPane) return []
  const w = getWorkers(fromPane)
  if (w.length) return setWorkers(toPane, w)
  return []
}

// ---------- Per-pane MCP auth & CLI flags ----------

export const canHaveMcp = (kind, access = null) => !!MCP_KINDS[kind] && !BOT_RUNS.has(access)
export const paneKey = (pane) => crypto.createHmac('sha256', String(token() || '')).update(`bridge-ai subagents\n${pane}`).digest('base64url')

export function keyOk(pane, key) {
  if (typeof pane !== 'string' || !pane || pane.length > 200) return false
  if (typeof key !== 'string' || !key || !token()) return false
  const expected = paneKey(pane)
  const a = Buffer.from(key)
  const b = Buffer.from(expected)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

const safe = (pane) => String(pane).replace(/[^\w.-]+/g, '-').slice(0, 80)
const keyFile = (pane) => path.join(DIR, `${safe(pane)}.json`)
const mcpConfigFile = (pane) => path.join(DIR, `${safe(pane)}.mcp.json`)
const agySettingsFile = (pane) => path.join(DIR, `${safe(pane)}.agy-settings.json`)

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
  writeFileAtomic(keyFile(pane), `${JSON.stringify({ url: reach(), pane, key: paneKey(pane) })}\n`, { mode: 0o600 })
  const spec = serverSpec(pane)
  writeFileAtomic(mcpConfigFile(pane), `${JSON.stringify({ mcpServers: { [SERVER]: spec } }, null, 2)}\n`, { mode: 0o600 })
  // agy --settings accepts a JSON file of settings.json keys (mcpServers).
  writeFileAtomic(agySettingsFile(pane), `${JSON.stringify({ mcpServers: { [SERVER]: { command: spec.command, args: spec.args, ...(Object.keys(spec.env).length ? { env: spec.env } : {}) } } }, null, 2)}\n`, { mode: 0o600 })
}

// Arguments to attach the subagent MCP server for one orchestrator pane.
// Attached whenever the user selected subagent worker models for this session (or force=true).
export function flags({ kind, access = null, paneId, workers = null } = {}) {
  const list = sanitizeWorkers(workers || getWorkers(paneId))
  if (!paneId || !list.length || !canHaveMcp(kind, access) || !token() || !reach()) return []
  try { writeFiles(paneId) } catch (e) { console.log(`Subagent tools for ${paneId}: ${e.message}`); return [] }
  if (kind === 'claude') return [`--mcp-config=${mcpConfigFile(paneId)}`, `--allowedTools=mcp__${SERVER}`]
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

// Concise orchestrator guidance prepended to the opening prompt when subagent models are selected.
export function orchestratorPrompt(prompt, workers) {
  const list = sanitizeWorkers(workers)
  if (!list.length) return prompt
  const names = list.map((w) => {
    const lbl = adapter(w.kind)?.label || w.kind
    return w.model ? `${lbl} (${w.model})` : lbl
  }).join(', ')
  const guide = [
    `[Multi-model subagents enabled: ${names}]`,
    `You are the main orchestrator for this job. You have the "${SERVER}" MCP tools (list_worker_models, run_subagent, get_subagent, apply_subagent, cancel_subagent) to delegate well-scoped subtasks to the user's other model subscriptions above.`,
    `Quality standard: give each worker clear scope and acceptance criteria; use mode="worktree" with a verifyCommand for code edits so changes run in an isolated git branch; inspect the returned diff and verification output carefully before calling apply_subagent; never accept low-quality or unverified changes.`,
  ].join('\n')
  const trimmed = String(prompt || '').trim()
  return trimmed ? `${guide}\n\n${trimmed}` : guide
}

// ---------- Available subscription providers for UI & MCP ----------

export async function availableProviders() {
  const have = await installed()
  const subs = await subscriptions().catch(() => [])
  const subByKind = new Map(subs.map((s) => [s.kind, s]))
  const eligible = have.filter((a) => !!WORKER_CLI[a.kind])
  const out = await Promise.all(eligible.map(async (a) => {
    const sub = subByKind.get(a.kind)
    const info = await modelsForFn(a.kind).catch(() => ({ models: a.models || [], labels: {}, defaultModel: null }))
    return {
      kind: a.kind,
      label: a.label,
      signedIn: sub ? sub.signedIn !== false : true,
      defaultModel: info?.defaultModel || null,
      models: info?.models || a.models || [],
      labels: info?.labels || {},
    }
  }))
  return out
}

// ---------- Subagent Run Store ----------

const runsByPane = new Map() // paneId -> Map<id, runRecord>
const activeProcs = new Map() // id -> { proc, aborted, promise }

const paneRuns = (paneId) => {
  const key = String(paneId)
  if (!runsByPane.has(key)) runsByPane.set(key, new Map())
  return runsByPane.get(key)
}

function trimHistory(paneId) {
  const m = paneRuns(paneId)
  if (m.size <= MAX_HISTORY_PER_PANE) return
  const done = [...m.values()].filter((r) => r.status !== 'running').sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt))
  while (m.size > MAX_HISTORY_PER_PANE && done.length) m.delete(done.shift().id)
}

// ---------- Git & Verification Helpers ----------

const gitExec = (cwd, args, input = '') => new Promise((resolve) => {
  const p = execFile('git', ['-C', cwd, ...args], { timeout: 60_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
    resolve({ ok: !err, out: String(stdout || ''), err: String(stderr || err?.message || '').trim() })
  })
  p.stdin.on('error', () => {})
  if (input) p.stdin.end(input)
  else p.stdin.end()
})

const runVerifyCommand = (cwd, command) => new Promise((resolve) => {
  const shell = IS_WIN ? (process.env.ComSpec || 'cmd.exe') : '/bin/sh'
  const args = IS_WIN ? ['/d', '/s', '/c', command] : ['-lc', command]
  execFile(shell, args, { cwd, timeout: VERIFY_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, windowsHide: true, env: { ...process.env, CI: '1' } }, (err, stdout, stderr) => {
    const combined = [stdout, stderr].filter(Boolean).join('\n').trim()
    const exitCode = err ? (typeof err.code === 'number' ? err.code : 1) : 0
    resolve({
      command,
      ok: !err,
      exitCode,
      output: combined.slice(-6000),
    })
  })
})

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
  if (kind === 'agy') {
    let j = null
    try {
      const start = out.indexOf('{'), end = out.lastIndexOf('}')
      if (start >= 0 && end > start) j = JSON.parse(out.slice(start, end + 1))
    } catch { /* plain text */ }
    if (!j || typeof j.response !== 'string') return { text: fromFile ?? out, usage: null, model: null }
    const u = j.usage || {}
    const cached = Number(u.cache_read_tokens) || 0
    const hasUsage = u.input_tokens != null || u.output_tokens != null || u.total_tokens != null
    const usage = hasUsage ? {
      in: (Number(u.input_tokens) || 0) + cached,
      out: (Number(u.output_tokens) || 0) + (Number(u.thinking_tokens) || 0),
      cached,
      written: 0,
      model: null,
    } : null
    return { text: j.response, usage, model: j.model || null }
  }
  return { text: fromFile ?? out, usage: null, model: null }
}

function parseDiffNumstat(numstat) {
  let insertions = 0
  let deletions = 0
  const files = []
  for (const line of String(numstat || '').split('\n')) {
    if (!line.trim()) continue
    const [ins, del, ...rest] = line.split('\t')
    const file = rest.join('\t').trim()
    if (!file) continue
    files.push(file)
    if (/^\d+$/.test(ins)) insertions += Number(ins)
    if (/^\d+$/.test(del)) deletions += Number(del)
  }
  return { files, insertions, deletions }
}

function workerPromptWithGuardrails(prompt, { role, mode, verifyCommand }) {
  const rules = [
    `Role: ${role}`,
    mode === 'readonly'
      ? 'Mode: READ-ONLY. Do not modify files. Return a concise, concrete, high-signal technical response with exact file paths and line numbers.'
      : 'Mode: ISOLATED WORKTREE. Make only the scoped changes required for this subtask. Keep code clean, idiomatic, and well-tested. Do not touch unrelated files or git remotes.',
    verifyCommand ? `Verification check to pass: ${verifyCommand}` : null,
    'In your final response, summarize: (1) what you did, (2) files touched or inspected, and (3) any edge cases or follow-ups the orchestrator should review.',
  ].filter(Boolean).join('\n')
  return `${rules}\n\nTask:\n${prompt}`
}

async function execWorkerOnce({ id, kind, bin, prompt, model, mode, cwd, extraEnv, timeoutMs }) {
  const outFile = kind === 'codex' ? path.join(os.tmpdir(), `bridge-sub-${id}.txt`) : null
  const args = WORKER_CLI[kind](prompt, model || null, mode, outFile)
  const cleanEnv = agentEnv(undefined, { ...providerEnv(), ...extraEnv })
  // Strip parent subagent env so workers never recursively spawn subagents.
  delete cleanEnv.BRIDGE_SUBAGENT_CONFIG
  delete cleanEnv.BRIDGE_PANE

  return new Promise((resolve, reject) => {
    const proc = launchCli(bin, args, { cwd, env: cleanEnv, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      const state = activeProcs.get(id)
      if (state) state.proc = null
      let fromFile = null
      if (outFile) {
        try { fromFile = fs.readFileSync(outFile, 'utf8') } catch { /* not written */ }
        fs.rmSync(outFile, { force: true })
      }
      if (state?.aborted) {
        return reject(Object.assign(new Error('Subagent stopped'), { code: 'aborted' }))
      }
      const parsed = parseWorkerOutput(kind, stdout, fromFile)
      const text = String(parsed.text || '').trim()
      if (isLimit(text) || isLimit(stderr)) {
        return reject(Object.assign(new Error(`${adapter(kind).label} hit its usage limit`), { code: 'limit', said: (text || String(stderr || '')).slice(0, 200) }))
      }
      if (err) {
        const detail = String(stderr || text || err.message || 'Worker failed').trim().slice(0, 600)
        return reject(Object.assign(new Error(detail), { code: err.killed ? 'timeout' : 'exit' }))
      }
      resolve({ text: text || '(no output)', usage: parsed.usage, model: parsed.model })
    })
    const state = activeProcs.get(id)
    if (state) state.proc = proc
    proc.stdin?.end()
  })
}

async function runWorkerWithFailover(opts) {
  const { kind, account } = opts
  aiConsent.needAgent(kind, 'subagents')
  const ids = account
    ? [account]
    : accounts.supports(kind)
      ? accounts.forRun(kind)
      : [null]
  let lastErr = null
  for (const acctId of ids) {
    try {
      return await execWorkerOnce({ ...opts, extraEnv: acctId ? accounts.envFor(kind, acctId) : {} })
    } catch (e) {
      if (e.code !== 'limit') throw e
      lastErr = e
    }
  }
  throw lastErr || new Error(`${adapter(kind).label} is at its usage limit`)
}

// ---------- Core Actions ----------

export async function runSubagent(paneId, input = {}, { cwdOverride = null } = {}) {
  const agent = cwdOverride ? { paneId, cwd: cwdOverride } : await findAgentFn(String(paneId)).catch(() => null)
  if (!agent?.cwd) throw new Error('Parent agent session was not found.')

  const configured = getWorkers(paneId)
  const rawKind = typeof input.kind === 'string' ? input.kind.trim().toLowerCase() : ''
  const pickedCfg = rawKind
    ? configured.find((w) => w.kind === rawKind)
    : configured[0] || null
  const kind = rawKind || pickedCfg?.kind || ''
  if (!kind || !WORKER_CLI[kind]) {
    const names = configured.map((w) => w.kind).join(', ')
    throw new Error(names ? `Unknown worker provider "${rawKind}". Enabled providers: ${names}.` : 'Specify a valid worker provider (e.g. claude, codex, agy, gemini).')
  }

  const have = await installed()
  const found = have.find((a) => a.kind === kind)
  if (!found) throw new Error(`${adapter(kind).label} is not installed on this computer.`)

  const rawModel = typeof input.model === 'string' ? input.model.trim() : ''
  const model = rawModel && rawModel !== 'default'
    ? (VALID_MODEL.test(rawModel) ? rawModel : (() => { throw new Error('Invalid model name.') })())
    : (pickedCfg?.model || '')
  const role = String(input.role || `${adapter(kind).label} subtask`).trim().slice(0, 80)
  const prompt = String(input.prompt || '').trim().slice(0, 32_000)
  if (!prompt) throw new Error('Subagent prompt is required.')

  const mode = input.mode === 'worktree' ? 'worktree' : 'readonly'
  const verifyCommand = typeof input.verifyCommand === 'string' ? input.verifyCommand.trim().slice(0, 500) : ''
  const timeoutMs = Math.min(MAX_TIMEOUT_MS, Math.max(30_000, Number(input.timeoutSeconds || 0) * 1000 || DEFAULT_TIMEOUT_MS))
  const background = !!input.background

  const map = paneRuns(paneId)
  const activeCount = [...map.values()].filter((r) => r.status === 'running').length
  if (activeCount >= MAX_CONCURRENT) {
    throw new Error(`Already running ${MAX_CONCURRENT} subagents for this session. Wait for one to finish before starting another.`)
  }

  const id = `ms-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`
  const nowIso = new Date().toISOString()
  const run = {
    id,
    paneId: String(paneId),
    parentCwd: agent.cwd,
    provider: kind,
    providerLabel: adapter(kind).label,
    model: model || null,
    role,
    mode,
    brief: prompt.slice(0, 1200),
    verifyCommand: verifyCommand || null,
    status: 'running',
    startedAt: nowIso,
    updatedAt: nowIso,
    steps: [{ kind: 'text', text: mode === 'worktree' ? `Starting ${adapter(kind).label}${model ? ` (${model})` : ''} in an isolated git branch…` : `Starting ${adapter(kind).label}${model ? ` (${model})` : ''} (read-only)…`, ts: nowIso }],
    result: null,
    usage: null,
    error: null,
    worktree: null,
    baseSha: null,
    patch: null,
    patchPreview: null,
    quality: null,
    applied: null,
  }
  map.set(id, run)
  trimHistory(paneId)
  notifyFleet()

  const execPromise = (async () => {
    let workCwd = agent.cwd
    try {
      if (mode === 'worktree') {
        const tree = await worktrees.create(agent.cwd, { label: `sub-${kind}-${role.slice(0, 24)}`, noTrack: true })
        run.worktree = { folder: tree.folder, branch: tree.branch, base: tree.base, cwd: tree.cwd }
        const head = await gitExec(tree.folder, ['rev-parse', 'HEAD'])
        run.baseSha = head.ok ? head.out.trim() : null
        workCwd = tree.cwd
        run.steps.push({ kind: 'tool', tool: 'Worktree', hint: tree.branch, ts: new Date().toISOString() })
        run.updatedAt = new Date().toISOString()
        notifyFleet()
      }

      const fullPrompt = workerPromptWithGuardrails(prompt, { role, mode, verifyCommand })
      const res = await runWorkerWithFailover({
        id,
        kind,
        bin: found.path,
        prompt: fullPrompt,
        model,
        mode,
        cwd: workCwd,
        account: pickedCfg?.account || null,
        timeoutMs,
      })

      run.result = res.text.slice(0, 16_000)
      run.usage = res.usage || null
      if (res.model) run.model = res.model
      if (res.usage) {
        try { usagelog.record({ id: `${kind}:${res.model || model || 'default'}`, feature: 'consult', usage: res.usage, ms: Date.now() - Date.parse(run.startedAt) }) } catch { /* non-fatal */ }
      }

      // Quality verification gate for isolated worktree runs.
      if (mode === 'worktree' && run.worktree) {
        const folder = run.worktree.folder
        // Include untracked files in git diff without losing them.
        await gitExec(folder, ['add', '-N', '.'])
        const baseRef = run.baseSha || 'HEAD'
        const [statRes, numRes, diffRes] = await Promise.all([
          gitExec(folder, ['diff', '--stat', baseRef]),
          gitExec(folder, ['diff', '--numstat', baseRef]),
          gitExec(folder, ['diff', '--binary', baseRef]),
        ])
        const { files, insertions, deletions } = parseDiffNumstat(numRes.out)
        const patch = diffRes.ok ? diffRes.out : ''
        const patchTruncated = Buffer.byteLength(patch, 'utf8') > MAX_PATCH_BYTES
        run.patch = patchTruncated ? null : patch
        run.patchPreview = patch ? patch.slice(0, PREVIEW_PATCH_CHARS) : null

        let verify = null
        if (verifyCommand) {
          run.steps.push({ kind: 'tool', tool: 'Verify', hint: verifyCommand.slice(0, 120), ts: new Date().toISOString() })
          run.updatedAt = new Date().toISOString()
          notifyFleet()
          verify = await runVerifyCommand(workCwd, verifyCommand)
        }

        const warnings = []
        if (files.length === 0) warnings.push('Worker completed without changing any files.')
        if (patchTruncated) warnings.push('Diff exceeded 256 KB; inspect the worktree branch directly before merging.')
        if (verify && !verify.ok) warnings.push(`Verification command failed with exit code ${verify.exitCode}.`)

        run.quality = {
          status: verify && !verify.ok ? 'failed' : files.length === 0 ? 'empty' : verify?.ok ? 'verified' : 'ready',
          filesChanged: files,
          insertions,
          deletions,
          diffStat: statRes.out.trim().slice(0, 2000),
          verifyCommand: verify?.command || null,
          verifyOk: verify ? verify.ok : null,
          verifyExitCode: verify ? verify.exitCode : null,
          verifyOutput: verify ? verify.output : null,
          warnings,
        }
        // If no files changed, clean up empty worktree right away.
        if (files.length === 0) {
          await worktrees.tidy(folder).catch(() => {})
          run.worktree = null
        }
      } else {
        run.quality = {
          status: 'verified',
          filesChanged: [],
          insertions: 0,
          deletions: 0,
          diffStat: '',
          verifyCommand: null,
          verifyOk: true,
          verifyExitCode: 0,
          verifyOutput: null,
          warnings: [],
        }
      }

      run.status = run.quality?.status === 'failed' ? 'failed' : 'done'
      run.steps.push({
        kind: 'text',
        text: run.quality?.status === 'failed'
          ? `Finished with verification failure (${run.quality.filesChanged.length} files changed).`
          : mode === 'worktree'
            ? `Finished: ${run.quality.filesChanged.length} files (+${run.quality.insertions} -${run.quality.deletions})${run.quality.verifyOk === true ? ' · verified' : ''}.`
            : 'Completed read-only review.',
        ts: new Date().toISOString(),
      })
      run.updatedAt = new Date().toISOString()
      notifyFleet()
      return formatPacket(run)
    } catch (e) {
      run.status = e.code === 'aborted' ? 'stopped' : 'failed'
      run.error = e.message || String(e)
      run.steps.push({ kind: 'text', text: `Error: ${run.error.slice(0, 240)}`, ts: new Date().toISOString() })
      run.updatedAt = new Date().toISOString()
      if (run.worktree?.folder) {
        await worktrees.tidy(run.worktree.folder).catch(() => {})
        run.worktree = null
      }
      notifyFleet()
      return formatPacket(run)
    } finally {
      activeProcs.delete(id)
    }
  })()

  activeProcs.set(id, { proc: null, aborted: false, promise: execPromise })

  if (background) {
    return {
      id,
      status: 'running',
      provider: kind,
      providerLabel: run.providerLabel,
      model: run.model,
      role,
      mode,
      message: `Subagent "${role}" started in background on ${run.providerLabel}${run.model ? ` (${run.model})` : ''}. Call get_subagent with id="${id}" and wait=true to review its output.`,
    }
  }
  return execPromise
}

export async function getSubagent(paneId, id, { wait = false } = {}) {
  const run = paneRuns(paneId).get(String(id || ''))
  if (!run) throw new Error(`Subagent "${id}" not found for this session.`)
  if (wait && run.status === 'running') {
    const active = activeProcs.get(run.id)
    if (active?.promise) await active.promise
  }
  return formatPacket(run)
}

export async function applySubagent(paneId, id, { discard = false } = {}) {
  const run = paneRuns(paneId).get(String(id || ''))
  if (!run) throw new Error(`Subagent "${id}" not found for this session.`)
  if (run.status === 'running') throw new Error('Wait for the subagent to finish before applying or discarding its changes.')
  if (run.mode !== 'worktree') throw new Error('Read-only subagents have no file changes to apply.')
  if (run.applied) return { id: run.id, applied: run.applied, message: `Already ${run.applied}.` }

  if (discard) {
    if (run.worktree?.folder) {
      await worktrees.tidy(run.worktree.folder).catch(() => {})
      run.worktree = null
    }
    run.applied = 'discarded'
    run.updatedAt = new Date().toISOString()
    notifyFleet()
    return { id: run.id, applied: 'discarded', message: 'Discarded subagent worktree changes.' }
  }

  if (!run.patch || !run.patch.trim()) {
    throw new Error(run.worktree?.folder
      ? `No patch available to auto-apply (worktree kept at ${run.worktree.folder} on branch ${run.worktree.branch}).`
      : 'This subagent made no file changes to apply.')
  }

  // Verify the patch applies cleanly before mutating the parent working directory.
  const check = await gitExec(run.parentCwd, ['apply', '--check', '--3way'], run.patch)
  if (!check.ok) {
    throw new Error(`Patch does not apply cleanly to ${run.parentCwd}: ${check.err || 'merge conflict'}. Inspect worktree at ${run.worktree?.folder || 'branch'}.`)
  }
  const applied = await gitExec(run.parentCwd, ['apply', '--3way'], run.patch)
  if (!applied.ok) {
    throw new Error(`Failed to apply patch: ${applied.err}`)
  }
  if (run.worktree?.folder) {
    await worktrees.tidy(run.worktree.folder).catch(() => {})
    run.worktree = null
  }
  run.applied = 'applied'
  run.steps.push({ kind: 'text', text: `Applied ${run.quality?.filesChanged?.length || 0} changed file(s) to workspace.`, ts: new Date().toISOString() })
  run.updatedAt = new Date().toISOString()
  notifyFleet()
  return {
    id: run.id,
    applied: 'applied',
    filesChanged: run.quality?.filesChanged || [],
    message: `Applied ${run.quality?.filesChanged?.length || 0} file(s) cleanly and cleaned up temporary worktree.`,
  }
}

export async function cancelSubagent(paneId, id) {
  const run = paneRuns(paneId).get(String(id || ''))
  if (!run) throw new Error(`Subagent "${id}" not found for this session.`)
  const active = activeProcs.get(run.id)
  if (active) {
    active.aborted = true
    try { active.proc?.kill('SIGTERM') } catch { /* already exited */ }
    setTimeout(() => { try { active.proc?.kill('SIGKILL') } catch { /* gone */ } }, 1500).unref?.()
  }
  if (run.status === 'running') {
    run.status = 'stopped'
    run.updatedAt = new Date().toISOString()
    if (run.worktree?.folder) {
      await worktrees.tidy(run.worktree.folder).catch(() => {})
      run.worktree = null
    }
    notifyFleet()
  }
  return { id: run.id, status: run.status }
}

function formatPacket(run) {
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
    usage: run.usage,
    quality: run.quality,
    patchPreview: run.patchPreview,
    applied: run.applied,
    worktreeBranch: run.worktree?.branch || null,
  }
}

// ---------- UI / Fleet Projections ----------

export function listForPane(paneId) {
  const map = runsByPane.get(String(paneId))
  if (!map || !map.size) return []
  return [...map.values()]
    .sort((a, b) => (a.status === 'running' ? -1 : b.status === 'running' ? 1 : Date.parse(b.updatedAt) - Date.parse(a.updatedAt)))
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
      startedAt: r.startedAt,
      updatedAt: r.updatedAt,
      tools: r.quality?.filesChanged?.length || 0,
      brief: r.brief,
      steps: r.steps.slice(-12),
      result: r.result ? r.result.slice(0, 4000) : null,
      error: r.error,
      usage: r.usage,
      quality: r.quality,
      patchPreview: r.patchPreview,
      applied: r.applied,
      canApply: r.mode === 'worktree' && r.status !== 'running' && !r.applied && !!(r.patch && r.patch.trim()),
    }))
}

export function summaryFor(paneId) {
  const items = listForPane(paneId)
  if (!items.length) return null
  const now = Date.now()
  const on = items.filter((i) => i.status === 'running')
  const just = items.filter((i) => i.status !== 'running' && now - Date.parse(i.updatedAt) < 3 * 60 * 1000)
  if (!on.length && !just.length) return null
  return {
    running: on.length,
    items: on.slice(0, 4).map((i) => ({ id: i.id, title: i.description, type: i.type, doing: i.steps.at(-1)?.text || null, since: i.startedAt })),
    done: just.slice(0, 3).map((i) => ({ id: i.id, title: i.description, type: i.type, status: i.status, at: i.updatedAt })),
  }
}

export async function prune(livePaneIds) {
  const keep = new Set([...livePaneIds].map(String))
  const safeKeep = new Set([...livePaneIds].map(safe))
  // Clean up stale MCP files
  const names = await fs.promises.readdir(DIR).catch(() => [])
  for (const n of names) {
    const base = n.replace(/\.agy-settings\.json$|\.mcp\.json$|\.json$/, '')
    if (base !== n && !safeKeep.has(base)) await fs.promises.rm(path.join(DIR, n), { force: true }).catch(() => {})
  }
  // Clean up closed panes' configs and any leftover temporary worktrees
  const all = loadConfigs()
  let changed = false
  for (const pid of Object.keys(all)) {
    if (!keep.has(pid)) { delete all[pid]; changed = true }
  }
  if (changed) persistConfigs()
  for (const [pid, map] of runsByPane) {
    if (keep.has(pid)) continue
    for (const r of map.values()) {
      if (r.worktree?.folder) await worktrees.tidy(r.worktree.folder).catch(() => {})
    }
    runsByPane.delete(pid)
  }
}
