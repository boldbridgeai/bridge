// Claude Code, Codex and OpenCode on an open model that runs on this computer (llm.js), like any
// other agent: same terminal, same Chat, same choices of what it may do. No account and no sign-in.
//
// Each is its maker's own command line as you have it installed, started for that one process with
// what it needs to ask the local model instead of its maker's service (the gate, localgate.js), and
// a config folder of its own (localhome.js), so nothing in your ~/.claude, ~/.codex or OpenCode's
// config is changed, and no other agent's account is.
//
// What you've set for these agents goes on applying where it can: your instructions (CLAUDE.md,
// AGENTS.md), commands, subagents, output styles, hooks, and what you've allowed or refused. What
// would send it somewhere else, or as someone, doesn't: a base URL, a key or a model, in your shell's
// profile, your settings or the project's own, are each overruled (envLines, argsOf). MCP servers and
// plugins aren't given to it: what they say about themselves alone can be more than a small model
// reads at a time.
//
// Each is told how much the model really reads at a time (sizeFor), so it makes room before it's full.
// What each still contacts, as watched with its version named (24 December 2026): the manual and
// docs say no more than this.
//   Claude Code 2.1.354  nothing.
//   Codex 0.174.0        raw.githubusercontent.com, for its maker's announcements, as it starts: a
//                        file read, nothing sent. No setting turns it off.
//   OpenCode 1.19.6      nothing. (With no ripgrep here it gets one from github.com the first time it
//                        searches files. Left to its own folders it also asks npm for a package.)
// The commands an agent runs, and a hook of yours, can use the network, as for any agent.
import fs from 'node:fs'
import path from 'node:path'
import { parse as parseToml } from 'smol-toml'
import { HOME, IS_WIN, ensureDir, writeFileAtomic } from './paths.js'
import { DIR, KINDS, accountId, homeOf, isLocal, isLocalLog } from './localhome.js'
import { placeEn } from '../shared/places.js'
import { locate } from './transcripts.js'
import * as accounts from './accounts.js'
import * as llm from './llm.js'
import * as gate from './localgate.js'
import { stripJsonComments } from './mcp.js'

export { KINDS, accountId, isLocal }
export const can = (kind) => KINDS.includes(kind)
const NAMES = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' }
const real = (p) => { try { return fs.realpathSync(p) } catch { return path.resolve(p) } }
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } }

// ---------- How much it reads at a time ----------
// The most of these that fits this computer well and the memory that's free now (what's loaded gives
// its own back): one that doesn't would push other apps out to the disk, and be slow itself. Never
// under 32K tokens, which an agent's own instructions and one file fill: with too little free for that
// too, it's said before it starts (check: short). One another agent is on goes on as it is: loading it
// again to read more would put out what that one has read.
// { ctx, tight } or { no, code }.
const SIZES = [65536, 49152, 32768]
const LEAST = SIZES.at(-1)
export async function sizeFor(id) {
  const m = llm.findModel(id)
  if (!m) return { no: 'That model isn\'t on this computer any more. Choose another.', code: 'not_downloaded' }
  if (m.context < LEAST) return { no: `${m.label} reads too little at a time for a coding agent. Choose another model.`, code: 'small' }
  const now = gate.isOn(llm.idOf(m.id)) ? SIZES.find((c) => c === llm.readsNow(id)) : null
  let last = null
  let least = null
  for (const ctx of now ? [now] : SIZES) {
    if (ctx > m.context) continue
    last = await llm.fitsAt(id, ctx)
    if (!last.ok || last.level !== 'good') continue
    least = { ctx, tight: false, need: last.need }
    if (!await llm.shortFor(id, ctx)) return least
  }
  if (least) return least
  if (last?.ok) return { ctx: LEAST, tight: true, need: last.need }
  return { no: last?.code === 'memory' ? `${m.label} needs more memory than this computer has to read as much at a time as a coding agent does.` : last?.why || 'It can\'t run on this computer', code: last?.code || 'not_here' }
}
// (herdr is handed an agent's environment on its own command line, where any program could read the key.)
const NO_HERDR = () => 'Agents run in herdr here, which can\'t start one on a model on this computer. Turn herdr off (runtime in config.json) to use one.'
// Whether this kind of agent can start on this model now: { ok, ctx, pages, tight, short, waits } or
// { ok: false, why, code }. short: the memory it takes against what's free (llm.js), asked about before
// it starts, with a smaller one marked for this kind of agent if there is one; waits: another
// agent is working on another model, which it would wait for.
export async function check(kind, id, { runtime = 'builtin' } = {}) {
  const m = llm.findModel(id)
  if (!can(kind)) return { ok: false, code: 'kind', why: 'Only Claude Code, Codex and OpenCode can run on a model on this computer' }
  if (runtime !== 'builtin') return { ok: false, code: 'runtime', why: NO_HERDR() }
  if (!m) return { ok: false, code: 'not_downloaded', why: 'That model isn\'t on this computer any more. Choose another.' }
  if (!llm.have(id)) return { ok: false, code: 'not_downloaded', why: `${m.label} isn't downloaded. Download it in ${placeEn('openModels')}.` }
  // (BRIDGE_LOCAL_AGENTS_ANY=1, which Bridge AI never sets: for trying one that isn't marked.)
  if (!m.agents?.includes(kind) && process.env.BRIDGE_LOCAL_AGENTS_ANY !== '1') return { ok: false, code: 'unmarked', why: `${m.label} hasn't shown it can work in ${NAMES[kind]}. Choose a model that's offered for it.` }
  const size = await sizeFor(id)
  if (size.no) return { ok: false, code: size.code, why: size.no }
  return { ok: true, model: llm.idOf(m.id), label: m.label, ctx: size.ctx, pages: llm.pagesFor(size.ctx), tight: size.tight, short: await llm.shortFor(id, size.ctx, { kind, ctx: LEAST }), waits: gate.inWayOf(id) }
}

// Whether a conversation is one of these agents': its log is in their own folder, or it was last seen
// on one.
export function isHere(kind, sessionId, cwd) {
  if (!can(kind) || !sessionId) return false
  if (isLocal(accounts.runs().sessions[sessionId])) return true
  try { return isLocalLog(locate(kind, sessionId, cwd || '')) } catch { return false }
}
// Which model of this computer's an agent about to start runs on ("bridge:<id>"), or null: the one
// picked; for a conversation that's been on one, the one it was on; else your default for that agent,
// when that's one of these. A conversation never moves by itself between here and an account: what was
// said on one would go to the other, so that's Hand Off's, which you choose.
// o: launchAgent's (index.js). dflt: your default model for that agent. last: the one it was last on.
export function modelFor(kind, o, { dflt = null, last = null, runtime = 'builtin' } = {}) {
  const asked = o.model && o.model !== 'default' ? String(o.model) : null
  const ours = llm.isOurs(asked)
  if (kind === 'chat' || kind === 'shell') return null
  if (ours && !can(kind)) throw new Error('Only Claude Code, Codex and OpenCode can run on a model on this computer. Choose another model.')
  if (!can(kind)) return null
  if (['read', 'change', 'owner'].includes(o.access)) { if (ours) throw new Error('A bot\'s agent can\'t run on a model on this computer yet. Choose another model for it.'); return null }
  const goesOn = o.resume || o.fork
  const here = goesOn && isHere(kind, goesOn, o.cwd)
  if (here && asked && !ours) throw Object.assign(new Error(`This conversation is on a model on this computer. To go on with ${NAMES[kind]} on an account, hand it off: it starts there from a summary.`), { code: 'handOff', status: 409 })
  if (goesOn && !here && ours) throw Object.assign(new Error('This conversation is on an account. To go on with a model on this computer, hand it off: it starts here from a summary.'), { code: 'handOff', status: 409 })
  const model = ours ? asked : here ? (llm.isOurs(last) ? last : null) : !goesOn && !asked && o.model !== 'default' && !o.account && llm.isOurs(dflt) ? dflt : null
  if (here && !model) throw new Error('Bridge AI doesn\'t know which model on this computer this conversation was on. Hand it off, or start a new agent.')
  if (model && runtime !== 'builtin') throw new Error(NO_HERDR())
  return model
}

// One of these agents as it's shown: its model, how much it reads at a time, and what it's doing with
// it. phase: 'waiting' (for another agent's turn on another model: waits), 'loading', 'reading' (with
// percent and seconds left, once there's enough to go by), 'writing', or null. problem: what went
// wrong with the last thing it asked, until it asks again; or 'restart': it has no way to the model
// any more (its key is gone), so it has to be started again, and nothing's sent to it meanwhile.
export const cutOff = (a) => isLocal(a.accountId) && !a.gone && !a.reopening && !a.cantReopen && !gate.stateOf(a.paneId)
export function view(a) {
  const s = gate.stateOf(a.paneId)
  return {
    model: a.model || s?.model || null, label: llm.labelOf(a.model || s?.model) || null, ...(s?.ctx ? { pages: llm.pagesFor(s.ctx) } : {}),
    phase: s?.phase || null, ...(s?.phase ? { since: s.since } : {}), ...(s?.read ? { percent: s.read.percent, seconds: s.read.seconds } : {}), ...(s?.waits ? { waits: s.waits } : {}),
    size: s?.size || 0,
    problem: cutOff(a) ? { code: 'restart', why: null, at: null } : s?.problem ? { code: s.problem.code, why: s.problem.why || null, at: s.problem.at } : null,
  }
}

// ---------- Its own config folder ----------
const link = (from, to) => {
  if (!fs.existsSync(from)) return
  try { if (fs.readlinkSync(to) === from) return; return } catch { /* no link there */ }
  if (fs.existsSync(to)) return
  try { fs.symlinkSync(from, to, fs.statSync(from).isDirectory() ? (IS_WIN ? 'junction' : 'dir') : 'file') } catch { /* Windows without the right to link: it does without */ }
}
const folder = (kind) => { const d = ensureDir(homeOf(kind)); try { fs.chmodSync(path.dirname(d), 0o700); fs.chmodSync(d, 0o700) } catch { /* Windows */ } return d }

// A variable that would send an agent elsewhere, or as someone, or change what it's told here.
const STEERS = /^(ANTHROPIC|CLAUDE|CODEX|OPENAI|OPENCODE|AWS|GOOGLE|AZURE|VERTEX|BRIDGE)_|^(DISABLE_(AUTO_)?COMPACT|MAX_THINKING_TOKENS|API_TIMEOUT_MS|MAX_MCP_OUTPUT_TOKENS|BASH_MAX_OUTPUT_LENGTH)$|_PROXY$|_proxy$/
// What of yours was copied into its folder (the folders you trust), so what you've taken back since is
// taken out again, and what you've answered in one of these agents themselves stays.
const COPIED = path.join(DIR, 'copied.json')
const copied = (kind) => { const c = readJson(COPIED)?.[kind]; return Array.isArray(c) ? c.filter((p) => typeof p === 'string') : [] }
const noteCopied = (kind, list) => writeFileAtomic(COPIED, `${JSON.stringify({ ...readJson(COPIED), [kind]: list }, null, 2)}\n`, { mode: 0o600 })
// A folder and all it's in, itself first.
const upFrom = (dir) => { const out = []; for (let d = dir; ; d = path.dirname(d)) { out.push(d); if (path.dirname(d) === d) return out } }
// Your Claude Code settings it goes by too: what's allowed and refused, its sandbox, your hooks, how
// it talks.
const KEEP = ['sandbox', 'disableSkillShellExecution', 'hooks', 'disableAllHooks', 'outputStyle', 'language', 'attribution', 'includeCoAuthoredBy', 'includeGitInstructions', 'respectGitignore', 'cleanupPeriodDays', 'editorMode', 'theme', 'spinnerTipsEnabled', 'syntaxHighlightingDisabled', 'prefersReducedMotion', 'defaultShell', 'plansDirectory']
const claudeSettings = () => { const s = readJson(path.join(process.env.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude'), 'settings.json')); return s && typeof s === 'object' ? s : {} }
function claudeFolder(cwd) {
  const dir = folder('claude')
  const yours = process.env.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude')
  for (const n of ['CLAUDE.md', 'rules', 'agents', 'commands', 'skills', 'hooks', 'output-styles', 'keybindings.json']) link(path.join(yours, n), path.join(dir, n))
  const s = claudeSettings()
  const { defaultMode: _mode, ...permissions } = s.permissions && typeof s.permissions === 'object' ? s.permissions : {}
  const env = Object.fromEntries(Object.entries(s.env && typeof s.env === 'object' ? s.env : {}).filter(([k, v]) => !STEERS.test(k) && ['string', 'number', 'boolean'].includes(typeof v)))
  // (Not its auto mode, which asks the model itself whether a command is safe to run.)
  const mine = { ...Object.fromEntries(KEEP.filter((k) => s[k] !== undefined).map((k) => [k, s[k]])), permissions: { ...permissions, disableAutoMode: 'disable' }, ...(Object.keys(env).length ? { env } : {}), autoCompactEnabled: true }
  writeFileAtomic(path.join(dir, 'settings.json'), `${JSON.stringify(mine, null, 2)}\n`, { mode: 0o600 })
  // Its first-run questions are answered (you've had them). The folders you've told Claude Code you
  // trust are trusted here too, each under its own path: whether that's enough for this one (a
  // repository cloned into one of them isn't) is Claude Code's to say, and it asks as it would have.
  const at = path.join(dir, '.claude.json')
  const was = readJson(at) || {}
  const you = readJson(process.env.CLAUDE_CONFIG_DIR ? path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json') : path.join(HOME, '.claude.json')) || {}
  const trusts = (x, d) => x.projects?.[d]?.hasTrustDialogAccepted === true
  const projects = { ...was.projects }
  const mine0 = copied('claude')
  const kept = mine0.filter((d) => trusts(you, d))
  for (const d of mine0) if (!kept.includes(d) && projects[d]) projects[d] = { ...projects[d], hasTrustDialogAccepted: false }
  for (const d of upFrom(real(cwd))) if (trusts(you, d) && !trusts({ projects }, d)) { projects[d] = { ...projects[d], hasTrustDialogAccepted: true }; if (!kept.includes(d)) kept.push(d) }
  if (JSON.stringify(kept) !== JSON.stringify(mine0)) noteCopied('claude', kept)
  const next = { ...was, hasCompletedOnboarding: true, ...(was.theme || !you.theme ? {} : { theme: you.theme }), ...(Object.keys(projects).length ? { projects } : {}) }
  if (!next.theme) next.theme = 'dark'
  if (JSON.stringify(next) !== JSON.stringify(was)) writeFileAtomic(at, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
  return dir
}
function codexFolder(cwd) {
  const dir = folder('codex')
  const yours = process.env.CODEX_HOME || path.join(HOME, '.codex')
  for (const n of ['AGENTS.md', 'AGENTS.override.md', 'prompts']) link(path.join(yours, n), path.join(dir, n))
  // What you've allowed it to run, beside what you allow here (default.rules, which Codex writes): as
  // it is now, so a rule you've taken away is gone here too.
  const rules = path.join(dir, 'rules')
  try { for (const n of fs.readdirSync(rules)) if (n.startsWith('yours-')) fs.rmSync(path.join(rules, n), { force: true }) } catch { /* none */ }
  try {
    const from = path.join(yours, 'rules')
    for (const n of fs.readdirSync(from).filter((x) => x.endsWith('.rules'))) { ensureDir(rules); fs.copyFileSync(path.join(from, n), path.join(rules, `yours-${n}`)) }
  } catch { /* none */ }
  // The folders you've told Codex you trust, or don't, and nothing else of your config.toml.
  const at = path.join(dir, 'config.toml')
  let text = ''
  try { text = fs.readFileSync(at, 'utf8') } catch { /* none yet */ }
  const level = (c, d) => { const l = c.projects?.[d]?.trust_level; return l === 'trusted' || l === 'untrusted' ? l : null }
  const theirs = codexConf()
  const had = copied('codex')
  const kept = had.filter((d) => level(theirs, d))
  const lines = (t) => t.split('\n')
  // (A folder's own part of it: its heading, to the next one.)
  const without = (t, d) => {
    const out = []
    let skip = false
    for (const l of lines(t)) {
      if (/^\s*\[/.test(l)) { let p = null; try { p = parseToml(l).projects } catch { /* not one */ } skip = !!p && Object.keys(p)[0] === d }
      if (!skip) out.push(l)
    }
    return out.join('\n')
  }
  let next = text
  for (const d of had) if (!kept.includes(d)) next = without(next, d)
  for (const d of upFrom(real(cwd))) {
    const l = level(theirs, d)
    let mine = {}
    try { mine = parseToml(next) } catch { /* none that can be read */ }
    if (!l || level(mine, d) === l || (level(mine, d) === 'untrusted' && !kept.includes(d))) continue
    next = `${without(next, d).trimEnd()}\n\n[projects.${JSON.stringify(d)}]\ntrust_level = "${l}"\n`.replace(/^\n+/, '')
    if (!kept.includes(d)) kept.push(d)
  }
  if (next !== text) writeFileAtomic(at, next, { mode: 0o600 })
  if (JSON.stringify(kept) !== JSON.stringify(had)) noteCopied('codex', kept)
  return dir
}
// Your Codex settings, as its config.toml has them, with the profile it's set to.
function codexConf() {
  try {
    const c = parseToml(fs.readFileSync(path.join(process.env.CODEX_HOME || path.join(HOME, '.codex'), 'config.toml'), 'utf8'))
    return { ...c, ...(typeof c.profile === 'string' ? c.profiles?.[c.profile] : null) }
  } catch { return {} }
}
// Whether yours let it change nothing without asking ("untrusted": what older ones called asking first).
const codexReads = () => { const c = codexConf(); return c.sandbox_mode === 'read-only' || c.approval_policy === 'untrusted' }

// OpenCode takes its folders from the XDG ones, so it's given those, each with its own opencode folder
// and links to all that's in yours beside it: git, gh and whatever else it runs find their settings.
// (It also installs a package into every folder it has a config in, from npm, and looks for a sign-in
// that can send it to another config: neither is in here.)
function opencodeFolder(cwd) {
  const root = folder('opencode')
  const dir = { home: ensureDir(path.join(root, 'home')), instructions: [], rules: {}, project: [] }
  const yours = {}
  for (const [name, env, at] of [['config', 'XDG_CONFIG_HOME', ['.config']], ['data', 'XDG_DATA_HOME', ['.local', 'share']], ['state', 'XDG_STATE_HOME', ['.local', 'state']]]) {
    const from = yours[name] = path.isAbsolute(process.env[env] || '') ? process.env[env] : path.join(HOME, ...at)
    const to = dir[name] = path.join(root, name)
    ensureDir(path.join(to, 'opencode'))
    let has = []
    try { has = fs.readdirSync(from).filter((n) => n !== 'opencode') } catch { /* none */ }
    for (const n of fs.readdirSync(to)) { const f = path.join(to, n); try { if (fs.lstatSync(f).isSymbolicLink() && !fs.existsSync(f)) fs.unlinkSync(f) } catch { /* it stays */ } }
    for (const n of has) link(path.join(from, n), path.join(to, n))
  }
  // Its package, for plugins written in a config folder: said to be here, as there are none.
  const own = path.join(dir.config, 'opencode')
  ensureDir(path.join(own, 'node_modules'))
  if (!fs.existsSync(path.join(own, 'package-lock.json'))) writeFileAtomic(path.join(own, 'package-lock.json'), '{"lockfileVersion":3,"packages":{"":{"dependencies":{"@opencode-ai/plugin":"*"}}}}\n')
  // Your instructions and the project's, as it finds them itself: the first of these names there is.
  const mine = [path.join(yours.config, 'opencode', 'AGENTS.md'), path.join(HOME, '.claude', 'CLAUDE.md')].find((f) => fs.existsSync(f))
  const up = []
  for (let d = real(cwd); ; d = path.dirname(d)) { up.push(d); if (fs.existsSync(path.join(d, '.git'))) break; if (path.dirname(d) === d) { up.length = 1; break } }
  const name = ['AGENTS.md', 'CLAUDE.md', 'CONTEXT.md'].find((n) => up.some((d) => fs.existsSync(path.join(d, n))))
  dir.instructions = [mine, ...(name ? up.map((d) => path.join(d, name)).filter((f) => fs.existsSync(f)) : [])].filter(Boolean)
  const ruled = (f) => { try { const p = JSON.parse(stripJsonComments(fs.readFileSync(f, 'utf8'))).permission; return typeof p === 'string' ? { '*': p } : p && typeof p === 'object' ? p : {} } catch { return {} /* none, or not one it could read either */ } }
  for (const n of ['config.json', 'opencode.json', 'opencode.jsonc']) dir.rules = { ...dir.rules, ...ruled(path.join(yours.config, 'opencode', n)) }
  // (The project's own config isn't read by it here. What that refuses or asks about still counts.)
  dir.project = [...up].reverse().flatMap((d) => [path.join(d, 'opencode.json'), path.join(d, 'opencode.jsonc'), path.join(d, '.opencode', 'opencode.json'), path.join(d, '.opencode', 'opencode.jsonc')]).map(ruled)
  return dir
}

// ---------- What each is started with ----------
// Its environment, on top of yours with every variable that would steer it elsewhere taken out
// (envLines). The key is only ever here, never in an argument.
const NO_PROXY = '127.0.0.1,localhost,::1'
const HOUR = 3_600_000
function claudeStart({ url, key, model, ctx, dir }) {
  const out = ctx > 32768 ? 8192 : 4096
  return {
    env: {
      CLAUDE_CONFIG_DIR: dir, ANTHROPIC_BASE_URL: url, ANTHROPIC_AUTH_TOKEN: key, ANTHROPIC_MODEL: model,
      ...Object.fromEntries(['OPUS', 'SONNET', 'HAIKU', 'FABLE'].map((k) => [`ANTHROPIC_DEFAULT_${k}_MODEL`, model])), CLAUDE_CODE_SUBAGENT_MODEL: model,
      // The settings above win over the ones in its folder and the project's.
      CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST: '1',
      CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(ctx), CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(out),
      BASH_MAX_OUTPUT_LENGTH: String(Math.round(ctx / 3)), CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS: String(Math.round(ctx / 4)),
      // Nothing is sent anywhere else: no usage, no error reports, no update checks.
      DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL: '1',
      // No questions to the model but yours: a title, a suggestion and a recap would each put out
      // what it has read. And a shorter prompt, the same every time, without notes of its own to keep
      // (a small model went through those instead of the task).
      CLAUDE_CODE_DISABLE_TERMINAL_TITLE: '1', CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION: 'false', CLAUDE_CODE_ENABLE_AWAY_SUMMARY: '0', CLAUDE_CODE_ATTRIBUTION_HEADER: '0', CLAUDE_CODE_SIMPLE_SYSTEM_PROMPT: '1', CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
      // It may be a while before the first word: the model loads, and reads.
      API_TIMEOUT_MS: String(HOUR), CLAUDE_STREAM_IDLE_TIMEOUT_MS: String(HOUR), CLAUDE_STREAM_FIRST_BYTE_TIMEOUT_MS: String(HOUR),
    },
    // (--strict-mcp-config last: --tools takes a list, and what's after it is read as one of it.)
    // --effort: to think a little, not a lot, which is minutes at a small model's speed (/effort changes it).
    args: ['--model', model, '--effort', 'low', '--tools', 'Bash,Read,Edit,Write,Grep,Glob', '--strict-mcp-config'],
  }
}
// Codex's own extras that need its service, or that a small model reads for nothing; and its copy of
// your shell's environment, a file that would have the key in it.
const CODEX_OFF = ['shell_snapshot', 'apps', 'plugins', 'multi_agent', 'goals', 'image_generation', 'view_image', 'browser_use', 'browser_use_external', 'computer_use', 'in_app_browser', 'tool_suggest', 'remote_plugin', 'plugin_sharing', 'skill_mcp_dependency_install', 'workspace_dependencies', 'mentions_v2', 'daemon_auto_start', 'daemon_updates', 'memories', 'tui_workspace', 'guardian_approval']
function codexStart({ url, key, model, ctx, dir }) {
  const set = {
    model_provider: 'bridge_local',
    'model_providers.bridge_local.name': 'On this computer', 'model_providers.bridge_local.base_url': `${url}/v1`, 'model_providers.bridge_local.wire_api': 'responses', 'model_providers.bridge_local.env_key': 'BRIDGE_LOCAL_KEY',
    'model_providers.bridge_local.stream_idle_timeout_ms': HOUR, 'model_providers.bridge_local.request_max_retries': 1, 'model_providers.bridge_local.stream_max_retries': 2,
    // (It makes room as an answer begins, from what the last one took: well before it's full, so a
    // long file read in between still fits.)
    model_context_window: ctx, model_auto_compact_token_limit: Math.round(ctx * 0.66), tool_output_token_limit: Math.round(ctx / 8),
    web_search: 'disabled', 'analytics.enabled': false, 'feedback.enabled': false, check_for_update_on_startup: false, 'tui.show_tooltips': false, 'tui.auto_recap': false,
    'skills.include_instructions': false, 'skills.bundled.enabled': false,
    // A project's own config.toml, once the folder's trusted, could give its sandbox the network and
    // more folders to write in: not here.
    'sandbox_workspace_write.network_access': false, 'sandbox_workspace_write.writable_roots': [],
    // The key is Codex's, not the commands' it runs.
    'shell_environment_policy.exclude': ['BRIDGE_LOCAL_KEY'],
    // (Set, not --disable: a name an older or newer Codex doesn't know stops neither.)
    ...Object.fromEntries(CODEX_OFF.map((f) => [`features.${f}`, false])),
  }
  return { env: { CODEX_HOME: dir, BRIDGE_LOCAL_KEY: key }, args: ['--model', model, ...Object.entries(set).flatMap(([k, v]) => ['-c', `${k}=${JSON.stringify(v)}`])] }
}
// OpenCode's config, handed over whole in its environment, which counts over the others it reads
// (opencode.ai/docs/config, Precedence order; checked with 1.19.6). Only this one provider, so a model
// named anywhere else isn't there to be used. Version 2 runs in a server shared by every OpenCode:
// --standalone gives it one of its own.
function opencodeStart({ url, key, model, ctx, dir, access, version }) {
  const id = model.replace(/^bridge:/, '')
  const at = `bridge/${id}`
  const out = ctx > 32768 ? 8192 : 4096
  const permission = opencodeRules(access, dir.rules, dir.project)
  const conf = {
    $schema: 'https://opencode.ai/config.json', model: at, small_model: at, enabled_providers: ['bridge'], autoupdate: false, share: 'disabled', lsp: false, permission, instructions: dir.instructions,
    // (No title: it would be a question to the model, and put out what it has read. And low effort, as
    // Claude Code's: Ctrl+T in it changes that.)
    agent: { build: { model: at }, plan: { model: at }, title: { disable: true } },
    // It makes room once an answer has gone past what's left of input less reserved. Without input,
    // reserved counts for nothing and it waits until it's nearly full.
    compaction: { auto: true, prune: false, reserved: Math.round(ctx * 0.34) }, tool_output: { max_bytes: Math.round(ctx / 3) },
    provider: { bridge: { npm: '@ai-sdk/openai-compatible', name: 'On this computer', options: { baseURL: `${url}/v1`, apiKey: '{env:BRIDGE_LOCAL_KEY}', timeout: false }, models: { [id]: { name: llm.labelOf(model) || id, tool_call: true, ...(llm.thinksAs(model) ? { reasoning: true, options: { reasoningEffort: 'low' } } : {}), limit: { context: ctx, input: ctx, output: out } } } } },
  }
  return {
    env: {
      XDG_CONFIG_HOME: dir.config, XDG_DATA_HOME: dir.data, XDG_STATE_HOME: dir.state,
      // (Its name for the folder it looks for a .opencode of yours in, which it also installs into.)
      OPENCODE_TEST_HOME: dir.home,
      OPENCODE_CONFIG_CONTENT: JSON.stringify(conf), OPENCODE_DISABLE_PROJECT_CONFIG: '1', OPENCODE_DISABLE_DEFAULT_PLUGINS: '1', OPENCODE_DISABLE_EXTERNAL_SKILLS: '1', OPENCODE_DISABLE_LSP_DOWNLOAD: '1', OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_DISABLE_MODELS_FETCH: '1',
      BRIDGE_LOCAL_KEY: key,
    },
    args: ['--model', at, ...(Number.parseInt(version, 10) >= 2 ? ['--standalone'] : [])],
  }
}
// What OpenCode may do: it goes by the last rule that fits, and a tool's name can be a pattern too.
// Yours count after what you chose here, but one that allows everything. Then what the project's own
// refuses or asks about, never what it allows, and never so that something you refuse is only asked
// about: where one list can't say both exactly, it's the stricter. Full access asks nothing, and edits
// chosen aren't asked about; what's refused stays so. What yours or the project's says of every tool
// ("*") goes for each it doesn't name. No tools that need the network, or that a small model reads
// about for nothing.
const STRICT = ['allow', 'ask', 'deny']
const like = (pattern, name) => pattern === name || (/[*?]/.test(pattern) && new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\?/g, '.')}$`, 's').test(name))
export function opencodeRules(access, yours, project = []) {
  const how = access === 'full' ? { edit: 'allow', bash: 'allow', external_directory: 'allow', doom_loop: 'allow' } : { edit: access === 'edits' ? 'allow' : 'ask', bash: 'ask' }
  const list = (r) => (typeof r === 'string' ? [['*', r]] : r && typeof r === 'object' ? Object.entries(r) : []).filter(([, a]) => STRICT.includes(a))
  const whole = (x, tool) => list(x[tool]).filter(([p]) => p === '*').at(-1)?.[1] || null
  const counts = (tool, p, a) => a === 'deny' || (a === 'ask' && access !== 'full' && !(tool === 'edit' && p === '*' && access === 'edits'))
  const every = (x) => { const a = whole(x, '*'); return a && counts('*', '*', a) ? a : null }
  const strictest = (l) => l.filter(Boolean).sort((x, y) => STRICT.indexOf(y) - STRICT.indexOf(x))[0]
  const ours = ['edit', 'bash', 'external_directory', 'doom_loop']
  const rules = new Map() // tool -> Map(pattern -> what), each in the order it's gone by
  // (Put last, whatever was said of it before.)
  const last = (tool, p, a) => { if (!rules.has(tool)) rules.set(tool, new Map()); const r = rules.get(tool); r.delete(p); r.set(p, a) }

  // What you chose, and yours.
  const all = every(yours)
  for (const [tool, a] of Object.entries(how)) last(tool, '*', strictest([a, !whole(yours, tool) && all && counts(tool, '*', all) && all]))
  for (const [tool, r] of Object.entries(yours)) if (tool !== '*') for (const [p, a] of list(r)) if (counts(tool, p, a) || (a === 'allow' && (ours.includes(tool) ? p !== '*' && access !== 'full' : true))) last(tool, p, a)

  // The project's: each tool it names has a rule of its own here first, which says what held so far.
  const star = strictest([all, ...project.map(every)])
  // (So that each tool's own rule says all that holds for it: with what an earlier one that fits it
  // says first, or yours of every tool, and what a later one does last. That one goes before it.)
  const under = (tool, before) => before.filter(([k]) => like(k, tool)).at(-1)?.[1] || new Map(all ? [['*', all]] : [])
  const add = (r, more) => { for (const [p, a] of more) { r.delete(p); r.set(p, a) } return r }
  if (project.length) {
    const own = []
    for (const [tool, r] of rules) {
      const full = r.has('*') ? r : add(new Map(under(tool, own)), r)
      const fits = own.findIndex(([k]) => like(tool, k))
      for (const [k, o] of own) if (like(tool, k)) add(o, r)
      own.splice(fits < 0 ? own.length : fits, 0, [tool, full])
    }
    rules.clear()
    for (const [tool, r] of own) rules.set(tool, r)
  }
  const named = [...new Set(project.flatMap((x) => Object.keys(x).filter((t) => t !== '*' && list(x[t]).some(([p, a]) => counts(t, p, a)))))]
  for (const t of named) {
    if (rules.has(t)) continue
    const mine = new Map(under(t, [...rules]))
    // (A pattern before those it fits, which keep their own.)
    if (/[*?]/.test(t)) { const rest = [...rules]; rules.clear(); rules.set(t, mine); for (const [k, r] of rest) rules.set(k, r) } else rules.set(t, mine)
  }
  const theirs = []
  for (const x of project) for (const tool of rules.keys()) {
    const e = every(x)
    if (e && !whole(x, tool) && counts(tool, '*', e)) theirs.push([tool, '*', e])
    for (const t of Object.keys(x)) if (t !== '*' && (like(t, tool) || like(tool, t))) for (const [p, a] of list(x[t])) if (counts(tool, p, a)) theirs.push([tool, p, a])
  }
  for (const [tool, p, a] of theirs) {
    if (a !== 'ask') continue
    const r = rules.get(tool)
    if (r.get('*') === 'deny') { for (const [q, was] of r) if (was === 'allow') r.set(q, 'ask'); continue }
    const refused = [...r].filter(([, was]) => was === 'deny')
    last(tool, p, 'ask')
    for (const [q] of refused) last(tool, q, 'deny')
  }
  for (const [tool, p, a] of theirs) if (a === 'deny') last(tool, p, 'deny')

  // (One rule for all of a tool, said last, is all there is to say of it.)
  const said = [...rules].filter(([, r]) => r.size).map(([tool, r]) => { const e = [...r]; return [tool, e.at(-1)[0] === '*' ? e.at(-1)[1] : Object.fromEntries(e)] })
  return { ...(star && { '*': star }), ...Object.fromEntries(said), ...Object.fromEntries(['webfetch', 'websearch', 'task', 'skill', 'todowrite'].map((t) => [t, 'deny'])) }
}

// What it may do without asking, said outright each time: with nothing said Claude Code (2.1.354)
// starts in its auto mode, and Codex goes by the project's own settings, which could ask nothing. Ask
// first is what each does in a folder you trust with nothing changed: Codex's edits files there, and
// asks before anything beyond it, or that needs the network. (What Home says of each: Home.jsx NOTES.)
// Yours, when they're stricter than that, count while you've chosen nothing more for this one: Claude
// Code's plan mode, or refusing what isn't allowed; Codex changing nothing without asking.
function accessArgs(kind, access) {
  const more = access === 'full' || access === 'edits'
  if (kind === 'claude') {
    const m = more ? null : claudeSettings().permissions?.defaultMode
    return ['--permission-mode', access === 'full' ? 'bypassPermissions' : access === 'edits' ? 'acceptEdits' : m === 'plan' || m === 'dontAsk' ? m : 'default']
  }
  if (kind === 'codex') return access === 'full' ? ['--dangerously-bypass-approvals-and-sandbox'] : ['--sandbox', !more && codexReads() ? 'read-only' : 'workspace-write', '--ask-for-approval', 'on-request']
  return []
}

// Everything for one start in this pane: { args, env, ctx }. A new key each time (the last one stops
// working). Throws, with why and what to do, when it can't run.
export async function prepare({ kind, pane, model, cwd, access, version }) {
  const ok = await check(kind, model)
  if (!ok.ok) throw Object.assign(new Error(ok.why), { code: ok.code, status: 409 })
  await gate.open()
  const url = gate.address()
  if (!url) throw new Error(`${NAMES[kind]} couldn't be given a way to the model: no address on this computer was free. Try again.`)
  const dir = kind === 'claude' ? claudeFolder(cwd) : kind === 'codex' ? codexFolder(cwd) : opencodeFolder(cwd)
  const key = gate.give({ pane, kind, model: ok.model, ctx: ok.ctx })
  const how = { claude: claudeStart, codex: codexStart, opencode: opencodeStart }[kind]({ url, key, model: ok.model, ctx: ok.ctx, dir, access, version })
  return { args: [...how.args, ...accessArgs(kind, access)], env: how.env, ctx: ok.ctx, model: ok.model }
}
// The lines run just before it, in a shell of its own that ends with it, so the terminal it leaves
// behind is yours as it was. After your profile has run, which may set any of these: first every
// variable that would steer it is taken out, then its own are set. (On Windows, spawn.js sets them as
// the terminal starts, with your profile not run.)
const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`
export const envLines = (env) => [
  'unset $(env | sed -nE \'s/^((ANTHROPIC|CLAUDE|CODEX|OPENAI|OPENCODE)_[A-Za-z0-9_]*)=.*/\\1/p\') DISABLE_COMPACT DISABLE_AUTO_COMPACT MAX_THINKING_TOKENS MAX_MCP_OUTPUT_TOKENS',
  `export NO_PROXY="${NO_PROXY}\${NO_PROXY:+,$NO_PROXY}" no_proxy="${NO_PROXY}\${no_proxy:+,$no_proxy}"`,
  ...Object.entries(env).map(([k, v]) => `export ${k}=${q(v)}`),
].join('; ')
export const cleanEnv = (base, env) => ({ ...Object.fromEntries(Object.entries(base).filter(([k]) => !/^(ANTHROPIC|CLAUDE|CODEX|OPENAI|OPENCODE)_|^(DISABLE_(AUTO_)?COMPACT|MAX_THINKING_TOKENS|MAX_MCP_OUTPUT_TOKENS)$/.test(k))), NO_PROXY: [NO_PROXY, base.NO_PROXY || base.no_proxy].filter(Boolean).join(','), ...env })
