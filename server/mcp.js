// MCP servers across agents: one list of the servers each agent CLI can call, and add/remove at
// user scope. Every CLI keeps its own config, so this module knows where each one lives:
//
//   claude    ~/.claude.json            mcpServers (user), projects[path].mcpServers (local),
//                                       <project>/.mcp.json (project)      write: `claude mcp add/remove --scope user`
//   codex     ~/.codex/config.toml      [mcp_servers.<name>]               write: `codex mcp add/remove`
//   grok      ~/.grok/config.toml       [mcp_servers.<name>]               write: `grok mcp add/remove --scope user`
//   gemini    ~/.gemini/settings.json   mcpServers (httpUrl = http, url = sse)       write: file edit
//   qwen      ~/.qwen/settings.json     mcpServers (same shape as Gemini)            write: file edit
//   cursor    ~/.cursor/mcp.json        mcpServers                                   write: file edit
//   copilot   ~/.copilot/mcp-config.json  mcpServers (type local|http|sse)           write: file edit
//   opencode  ~/.config/opencode/opencode.json(c)  mcp (type local|remote)          write: file edit
//   amp       ~/.config/amp/settings.json  "amp.mcpServers"                         write: file edit
//
// CLIs are used only where their `mcp add/remove` flags were checked against `--help`; otherwise
// the JSON file is edited safely (backup once to <file>.bridge-ai.bak, write a temp file, rename).
// Env values and header values are never returned or logged: only their names.
//
// Testing: BRIDGE_MCP_HOME=/some/folder replaces your home folder for every config path here, and
// CLIs are run with HOME (and CODEX_HOME) pointed at it, so nothing touches your real configs.
// BRIDGE_MCP_NO_CLI=1 forces the file-editing path even where a CLI exists.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parse as parseToml, stringify as stringifyToml } from 'smol-toml'
import { loginPath, adapter } from './agents.js'
import { writeFileAtomic, DATA, ROOT, NODE } from './paths.js'
import { MCP_CATALOG } from '../src/components/settings/mcpCatalog.js'
import { placeEn } from '../shared/places.js'
import { KNOWN, HOOK } from './secrets.js'

const TEST_HOME = process.env.BRIDGE_MCP_HOME ? path.resolve(process.env.BRIDGE_MCP_HOME) : null
const HOME = TEST_HOME || os.homedir()
const NO_CLI = process.env.BRIDGE_MCP_NO_CLI === '1'
const envDir = (name, fallback) => (!TEST_HOME && process.env[name]) || fallback
const XDG = () => envDir('XDG_CONFIG_HOME', path.join(HOME, '.config'))

const NAME_RE = /^[A-Za-z0-9_.-]{1,64}$/
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/

// ---------- Redaction ----------

const SECRET_FLAG = /^--?[A-Za-z0-9-]*(token|secret|password|passwd|api-?key|apikey|auth|credential)[A-Za-z0-9-]*$/i
const KNOWNS = new RegExp(KNOWN.source, 'g'), HOOKS = new RegExp(HOOK.source, 'gi')
// (Each rule's time goes with how long the text is: every repeat has an end, or can begin in one place only.)
export function redactText(s) {
  return String(s)
    // (A password in an address, one with a slash in it too; a port and what's after it isn't one.)
    .replace(/\b([a-z][a-z0-9+.-]{0,20}:\/\/)([^/\s:@]{0,400}):(?!\d{2,5}(?:[/?#]|$))([^@\s"'<>]{1,1000})@/gi, '$1$2:***@')
    .replace(/\b([a-z][a-z0-9+.-]{0,20}:\/\/)(?=[^/\s:@.]*\d)([^/\s:@.]{12,})@/gi, '$1***@')
    .replace(HOOKS, '***')
    .replace(/([?&#;](?=[^=&\s#?;]*?(?:key|token|secret|password|auth|sig|signature|code|session))[^=&\s#?;]*=)[^&\s#]+/gi, '$1***')
    .replace(/\b(Bearer|Basic|token)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '$1 ***')
    .replace(KNOWNS, '***')
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}|sk-[A-Za-z0-9_-]{10,}|xox[abprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}|glpat-[A-Za-z0-9_-]{10,}|sntrys_[A-Za-z0-9_]{10,}|lin_api_[A-Za-z0-9]{10,})/g, '***')
    .replace(/(\b(?=[A-Za-z_][A-Za-z0-9_]*?(?:TOKEN|SECRET|PASSWORD|PASSWD|PASS|KEY|AUTH|CREDENTIALS?))[A-Za-z_][A-Za-z0-9_]*\s{0,40}=\s{0,40})("[^"]*"|'[^']*'|[^\s;&|]+)/gi, '$1***')
    .replace(/((?<![A-Za-z0-9-])(?=[A-Za-z0-9]*-[A-Za-z0-9-]*?(?:token|secret|password|api-?key|apikey|auth))[A-Za-z0-9-]+=)\S+/gi, '$1***')
    .replace(/(?<![A-Za-z0-9_-])(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}(?![A-Za-z0-9_-])/g, '***')
}
function redactArgs(args) {
  return args.map((a, i) => (i > 0 && SECRET_FLAG.test(args[i - 1]) ? '***' : redactText(a)))
}
// Scrub a CLI's message of any env value we passed it, then of anything token-shaped.
function scrub(msg, secrets) {
  let s = String(msg || '')
  for (const v of secrets) if (v && v.length >= 3) s = s.split(v).join('***')
  return redactText(s).trim().slice(0, 600)
}

// ---------- Config files ----------

const fileLocks = new Map()
function withLock(file, fn) {
  const prev = fileLocks.get(file) || Promise.resolve()
  const next = prev.then(fn, fn)
  fileLocks.set(file, next.catch(() => {}))
  return next
}

// JSON with comments (OpenCode allows .jsonc): strip // and /* */ outside strings, then trailing commas.
export function stripJsonComments(text) {
  let out = ''
  let inStr = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inStr) { out += c; if (c === '\\') { out += text[++i] ?? '' } else if (c === '"') inStr = false; continue }
    if (c === '"') { inStr = true; out += c; continue }
    if (c === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i++; out += '\n'; continue }
    if (c === '/' && text[i + 1] === '*') { i += 2; while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++; i++; continue }
    out += c
  }
  return out.replace(/,(\s*[}\]])/g, '$1')
}

function readText(file) {
  try { return fs.readFileSync(file, 'utf8') } catch (e) { if (e.code === 'ENOENT') return null; throw e }
}
function readConfig(file, format) {
  const text = readText(file)
  if (text == null || !text.trim()) return { text, data: {} }
  if (format === 'toml') return { text, data: parseToml(text) }
  return { text, data: JSON.parse(format === 'jsonc' ? stripJsonComments(text) : text) }
}

// Write next to the file, then rename over it, so a crash never leaves half a config. Keep the
// original once as <file>.bridge-ai.bak, and the original permissions (these files hold tokens).
function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  let mode = 0o600
  if (fs.existsSync(file)) {
    mode = fs.statSync(file).mode & 0o777
    const bak = `${file}.bridge-ai.bak`
    if (!fs.existsSync(bak)) fs.copyFileSync(file, bak)
  }
  writeFileAtomic(file, text, { mode })
}

function jsonIndent(text) {
  const m = text && text.match(/^[{[]\s*\n([ \t]+)\S/)
  return m ? m[1] : 2
}

// Edit one map of servers in a JSON file (read, change, write), keeping every other key as it was.
function editJson(file, format, key, fn) {
  return withLock(file, () => {
    const { text, data } = readConfig(file, format)
    if (format === 'jsonc' && text && stripJsonComments(text) !== text) throw new Error(`${short(file)} has comments; edit it by hand so they aren't lost`)
    const root = data && typeof data === 'object' && !Array.isArray(data) ? data : {}
    const map = root[key] && typeof root[key] === 'object' ? root[key] : {}
    const changed = fn(map, root)
    if (changed === false) return
    root[key] = map
    const out = JSON.stringify(root, null, jsonIndent(text)) + (text == null || text.endsWith('\n') ? '\n' : '')
    writeAtomic(file, out)
  })
}

// TOML (Codex, Grok) when the CLI can't be used: append a section, or cut one out by its header
// lines. The result is parsed again before it's written, so a bad edit never lands.
function editToml(file, fn) {
  return withLock(file, () => {
    const text = readText(file) ?? ''
    const next = fn(text, text.trim() ? parseToml(text) : {})
    if (next == null || next === text) return
    parseToml(next)
    writeAtomic(file, next)
  })
}
function tomlRemoveServer(text, name) {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const mine = new RegExp(`^\\s*\\[\\s*mcp_servers\\s*\\.\\s*(?:${esc}|"${esc}"|'${esc}')\\s*(?:\\]|\\.)`)
  const out = []
  let skipping = false
  for (const line of text.split('\n')) {
    if (/^\s*\[/.test(line)) skipping = mine.test(line)
    if (!skipping) out.push(line)
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n')
}

const short = (file) => (file.startsWith(HOME + path.sep) ? '~' + file.slice(HOME.length) : file)

// ---------- Per-agent formats ----------

const urlTransport = (url, fallback = 'http') => (/\/sse\/?(\?|$)/.test(url || '') ? 'sse' : fallback)
const keys = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.keys(o) : [])

// Standard `mcpServers` entries (Claude, Cursor, Copilot, Amp).
function readStd(e) {
  const t = String(e.type || e.transport || '').toLowerCase()
  const url = e.httpUrl || e.url || e.serverUrl
  const transport = e.command ? 'stdio' : t === 'sse' ? 'sse' : t === 'http' || t === 'streamable-http' || e.httpUrl ? 'http' : url ? urlTransport(url) : 'stdio'
  return { transport, command: e.command, args: e.args, url, envKeys: keys(e.env), headerKeys: keys(e.headers), disabled: e.disabled === true || e.enabled === false }
}
// Gemini and Qwen: httpUrl is streamable HTTP, url is SSE.
function readGemini(e) {
  const r = readStd(e)
  if (!e.command && !e.type) r.transport = e.httpUrl ? 'http' : 'sse'
  return r
}
function readToml(e) {
  const envKeys = [...keys(e.env), ...(Array.isArray(e.env_vars) ? e.env_vars.filter((v) => typeof v === 'string') : []), ...(e.bearer_token_env_var ? [e.bearer_token_env_var] : [])]
  const t = String(e.transport || e.type || '').toLowerCase()
  return { transport: e.command ? 'stdio' : t === 'sse' ? 'sse' : 'http', command: e.command, args: e.args, url: e.url, envKeys, headerKeys: [...keys(e.http_headers), ...keys(e.headers), ...keys(e.env_http_headers)], disabled: e.enabled === false }
}
function readOpencode(e) {
  const cmd = Array.isArray(e.command) ? e.command : e.command ? [e.command] : []
  return e.type === 'remote' || e.url
    ? { transport: urlTransport(e.url), url: e.url, envKeys: [], headerKeys: keys(e.headers), disabled: e.enabled === false }
    : { transport: 'stdio', command: cmd[0], args: cmd.slice(1), envKeys: keys(e.environment), disabled: e.enabled === false }
}

const withEnv = (s) => (Object.keys(s.env).length ? { env: s.env } : {})
const stdEntry = (s, { typed = true, localType = 'stdio' } = {}) => s.transport === 'stdio'
  ? { ...(typed ? { type: localType } : {}), command: s.command, args: s.args, ...withEnv(s) }
  : { ...(typed ? { type: s.transport } : {}), url: s.url }
const tomlEntry = (s) => (s.transport === 'stdio' ? { command: s.command, args: s.args, ...withEnv(s) } : { url: s.url })
const geminiEntry = (s) => (s.transport === 'stdio' ? stdEntry(s, { typed: false }) : s.transport === 'http' ? { httpUrl: s.url } : { url: s.url })
const envFlags = (s) => Object.entries(s.env).map(([k, v]) => `--env=${k}=${v}`)
const ALL = ['stdio', 'http', 'sse']

// The agents Bridge manages MCP servers for. `cli` builds the argv for the agent's own command
// (spawned without a shell). Env goes as --env=K=V: Claude's -e takes several values and would
// swallow the server name if written "-e K=V name".
const SPECS = {
  claude: {
    file: () => path.join(envDir('CLAUDE_CONFIG_DIR', HOME), '.claude.json'), format: 'json', key: 'mcpServers', read: readStd,
    transports: ALL, entry: (s) => stdEntry(s),
    // claude mcp add --scope user --transport <t> [--env=K=V...] <name> -- <command> [args...] | <name> <url>
    cli: {
      add: (s) => ['mcp', 'add', '--scope', 'user', '--transport', s.transport, ...envFlags(s), s.name, ...(s.transport === 'stdio' ? ['--', s.command, ...s.args] : [s.url])],
      remove: (name) => ['mcp', 'remove', '--scope', 'user', name],
    },
  },
  codex: {
    file: () => path.join(envDir('CODEX_HOME', path.join(HOME, '.codex')), 'config.toml'), format: 'toml', key: 'mcp_servers', read: readToml,
    transports: ['stdio', 'http'], entry: tomlEntry,
    // codex mcp add [--env=K=V...] <name> -- <command> [args...] | codex mcp add <name> --url <url>
    cli: {
      add: (s) => ['mcp', 'add', ...(s.transport === 'stdio' ? envFlags(s) : []), s.name, ...(s.transport === 'stdio' ? ['--', s.command, ...s.args] : ['--url', s.url])],
      remove: (name) => ['mcp', 'remove', name],
    },
    // `codex mcp add --url` starts an OAuth sign-in right away and waits for a browser, so HTTP
    // servers are appended to config.toml instead and signed in later with `codex mcp login`.
    cliAdds: (s) => s.transport === 'stdio',
    loginHint: (name) => `Added. Sign in with: codex mcp login ${name}`,
  },
  grok: {
    file: () => path.join(HOME, '.grok', 'config.toml'), format: 'toml', key: 'mcp_servers', read: readToml,
    transports: ALL, entry: (s) => (s.transport === 'sse' ? { url: s.url, type: 'sse' } : tomlEntry(s)),
    // grok mcp add --scope user --transport <t> [--env=K=V...] <name> -- <command> [args...] | <name> <url>
    cli: {
      add: (s) => ['mcp', 'add', '--scope', 'user', '--transport', s.transport, ...envFlags(s), s.name, ...(s.transport === 'stdio' ? ['--', s.command, ...s.args] : [s.url])],
      remove: (name) => ['mcp', 'remove', '--scope', 'user', name],
    },
  },
  gemini: { file: () => path.join(HOME, '.gemini', 'settings.json'), format: 'json', key: 'mcpServers', read: readGemini, transports: ALL, entry: geminiEntry },
  qwen: { file: () => path.join(HOME, '.qwen', 'settings.json'), format: 'json', key: 'mcpServers', read: readGemini, transports: ALL, entry: geminiEntry },
  cursor: {
    file: () => path.join(HOME, '.cursor', 'mcp.json'), format: 'json', key: 'mcpServers', read: readStd,
    transports: ALL, entry: (s) => (s.transport === 'stdio' ? stdEntry(s) : { url: s.url }),
  },
  copilot: {
    file: () => path.join(envDir('COPILOT_HOME', path.join(HOME, '.copilot')), 'mcp-config.json'), format: 'json', key: 'mcpServers', read: readStd,
    transports: ALL, entry: (s) => ({ ...stdEntry(s, { localType: 'local' }), tools: ['*'] }),
  },
  opencode: {
    file: () => {
      const dir = path.join(XDG(), 'opencode')
      const json = path.join(dir, 'opencode.json')
      const jsonc = path.join(dir, 'opencode.jsonc')
      return !fs.existsSync(json) && fs.existsSync(jsonc) ? jsonc : json
    },
    format: 'jsonc', key: 'mcp', read: readOpencode, transports: ALL,
    entry: (s) => (s.transport === 'stdio'
      ? { type: 'local', command: [s.command, ...s.args], enabled: true, ...(Object.keys(s.env).length ? { environment: s.env } : {}) }
      : { type: 'remote', url: s.url, enabled: true }),
    newFile: { $schema: 'https://opencode.ai/config.json' },
  },
  amp: {
    file: () => path.join(XDG(), 'amp', 'settings.json'), format: 'json', key: 'amp.mcpServers', read: readStd,
    transports: ALL, entry: (s) => (s.transport === 'stdio' ? stdEntry(s, { typed: false }) : { url: s.url }),
  },
}

// ---------- Reading ----------

function serverView(name, raw, read) {
  const n = read(raw && typeof raw === 'object' ? raw : {})
  const args = Array.isArray(n.args) ? n.args.map(String) : []
  const shownArgs = redactArgs(args)
  const url = n.url ? redactText(n.url) : undefined
  const command = n.command ? redactText(n.command) : undefined
  return {
    name, transport: n.transport, command, args: n.transport === 'stdio' ? shownArgs : [], url,
    envKeys: [...new Set(n.envKeys || [])], headerKeys: [...new Set(n.headerKeys || [])],
    disabled: !!n.disabled,
    redacted: shownArgs.some((a, i) => a !== args[i]) || url !== n.url || command !== n.command,
  }
}
const signature = (v) => JSON.stringify([v.transport, v.command || '', v.args, v.url || ''])

async function readAgent(kind, label) {
  const spec = SPECS[kind]
  const file = spec.file()
  const found = []
  let error = null
  try {
    const { data } = readConfig(file, spec.format)
    const map = data?.[spec.key]
    for (const [name, raw] of Object.entries(map && typeof map === 'object' ? map : {})) found.push({ view: serverView(name, raw, spec.read), scope: 'user', source: short(file) })
    // Claude also keeps per-project servers: "local" scope in ~/.claude.json, "project" in .mcp.json.
    // Projects are in your folders (Desktop, Documents), which macOS can hold a look into until you
    // answer its permission prompt, so their .mcp.json is read without blocking.
    if (kind === 'claude' && data?.projects && typeof data.projects === 'object') {
      const projects = Object.entries(data.projects)
      const shared = await Promise.all(projects.map(([proj]) => fs.promises.readFile(path.join(proj, '.mcp.json'), 'utf8').catch(() => null)))
      for (const [i, [proj, p]] of projects.entries()) {
        for (const [name, raw] of Object.entries(p?.mcpServers || {})) found.push({ view: serverView(name, raw, readStd), scope: 'local', project: proj, source: short(file) })
        const mcpJson = path.join(proj, '.mcp.json')
        try {
          const servers = JSON.parse(shared[i])?.mcpServers || {}
          for (const [name, raw] of Object.entries(servers)) found.push({ view: serverView(name, raw, readStd), scope: 'project', project: proj, source: short(mcpJson) })
        } catch { /* no .mcp.json there */ }
      }
    }
  } catch (e) {
    error = `Couldn't read ${short(file)}: ${redactText(e.message).slice(0, 200)}`
  }
  return { kind, label, file: short(file), found, error }
}

// Claude Code's own servers (user scope), each as its config has it, env values and headers too:
// for a bot's runs only (botmcp.js), which get the ones picked for it in a file of their own.
// Never sent to the app. {} when there's no config, or it can't be read.
export function claudeServers() {
  try {
    const map = readConfig(SPECS.claude.file(), 'json').data?.mcpServers
    return Object.fromEntries(Object.entries(map && typeof map === 'object' ? map : {}).filter(([name, raw]) => NAME_RE.test(name) && raw && typeof raw === 'object' && raw.disabled !== true))
  } catch { return {} }
}
// One as Settings › MCP Servers shows it: how it's reached, with no value of a secret.
export const claudeServerView = (name, raw) => serverView(name, raw, readStd)

async function agentsWithMcp(installed) {
  const list = await installed()
  const have = new Map(list.map((a) => [a.kind, a]))
  // In test mode, an agent with a config file in the test home counts as present (file edits only).
  if (TEST_HOME) for (const kind of Object.keys(SPECS)) if (!have.has(kind) && fs.existsSync(SPECS[kind].file())) have.set(kind, { kind, label: adapter(kind).label, path: null })
  return [...have.values()].filter((a) => SPECS[a.kind])
}
const usesCli = (agent) => !!(SPECS[agent.kind].cli && agent.path && !NO_CLI)

async function listAll(installed) {
  const agents = await agentsWithMcp(installed)
  const reads = await Promise.all(agents.map((a) => readAgent(a.kind, a.label)))
  const byName = new Map()
  for (const r of reads) {
    for (const f of r.found) {
      let s = byName.get(f.view.name)
      if (!s) { s = { ...f.view, agents: [] }; byName.set(f.view.name, s) }
      s.agents.push({
        kind: r.kind, label: r.label, scope: f.scope, source: f.source,
        ...(f.project ? { project: f.project } : {}), ...(f.view.disabled ? { disabled: true } : {}),
        ...(signature(f.view) !== signature(s) ? { differs: true } : {}),
      })
      s.envKeys = [...new Set([...s.envKeys, ...f.view.envKeys])]
      s.headerKeys = [...new Set([...s.headerKeys, ...f.view.headerKeys])]
      s.redacted = s.redacted || f.view.redacted
    }
  }
  for (const s of byName.values()) delete s.disabled
  return {
    servers: [...byName.values()].sort((a, b) => a.name.localeCompare(b.name)),
    agents: agents.map((a) => {
      const r = reads.find((x) => x.kind === a.kind)
      return { kind: a.kind, label: a.label, file: r.file, transports: SPECS[a.kind].transports, method: usesCli(a) ? 'cli' : 'file', ...(r.error ? { error: r.error } : {}) }
    }),
    unsupported: (await installed()).filter((a) => !SPECS[a.kind]).map((a) => ({ kind: a.kind, label: a.label })),
    ...(TEST_HOME ? { testHome: true } : {}),
  }
}

// ---------- Writing ----------

async function runCli(bin, args, secrets) {
  const env = { ...process.env, PATH: await loginPath() }
  if (TEST_HOME) {
    env.HOME = TEST_HOME
    env.CODEX_HOME = path.join(TEST_HOME, '.codex')
    delete env.CLAUDE_CONFIG_DIR; delete env.COPILOT_HOME; delete env.XDG_CONFIG_HOME
  }
  return new Promise((resolve, reject) => {
    execFile(bin, args, { env, cwd: HOME, timeout: 60_000, maxBuffer: 1 << 20 }, (err, stdout, stderr) => {
      if (err) reject(new Error(scrub(stderr || stdout || err.message, secrets) || 'The command failed'))
      else resolve(scrub(stdout, secrets))
    })
  })
}

function hasUserServer(kind, name) {
  const spec = SPECS[kind]
  const { data } = readConfig(spec.file(), spec.format)
  const map = data?.[spec.key]
  return !!(map && typeof map === 'object' && Object.hasOwn(map, name))
}

// (fileOnly: by a file edit even where the agent's command line could add it: Back Up & Move.)
async function addTo(agent, s, { fileOnly = false } = {}) {
  const spec = SPECS[agent.kind]
  if (!spec.transports.includes(s.transport)) throw new Error(`${agent.label} doesn't support ${s.transport.toUpperCase()} servers`)
  if (hasUserServer(agent.kind, s.name)) throw new Error(`Already has a server named ${s.name}`)
  if (!fileOnly && usesCli(agent) && (!spec.cliAdds || spec.cliAdds(s))) {
    try { await runCli(agent.path, spec.cli.add(s), Object.values(s.env)) } catch (e) {
      // Codex adds an HTTP server, then tries to sign in and exits non-zero without a browser.
      if (hasUserServer(agent.kind, s.name)) return { via: 'cli', note: spec.loginHint?.(s.name) || 'Added; sign in from the agent' }
      throw e
    }
    return { via: 'cli' }
  }
  const file = spec.file()
  if (spec.format === 'toml') {
    await editToml(file, (text, data) => {
      if (data?.mcp_servers?.[s.name]) throw new Error(`Already has a server named ${s.name}`)
      const block = stringifyToml({ mcp_servers: { [s.name]: spec.entry(s) } })
      return (text.trim() ? text.replace(/\s*$/, '\n\n') : '') + block.trimEnd() + '\n'
    })
    return { via: 'file', ...(s.transport !== 'stdio' && spec.loginHint ? { note: spec.loginHint(s.name) } : {}) }
  }
  await editJson(file, spec.format, spec.key, (map, root) => {
    if (Object.hasOwn(map, s.name)) throw new Error(`Already has a server named ${s.name}`)
    if (spec.newFile && !Object.keys(root).length) Object.assign(root, spec.newFile)
    map[s.name] = spec.entry(s)
  })
  return { via: 'file' }
}

async function removeFrom(agent, name) {
  const spec = SPECS[agent.kind]
  if (!hasUserServer(agent.kind, name)) throw new Error(`No user-level server named ${name}`)
  if (usesCli(agent)) { await runCli(agent.path, spec.cli.remove(name), []); return { via: 'cli' } }
  const file = spec.file()
  if (spec.format === 'toml') {
    await editToml(file, (text) => {
      const next = tomlRemoveServer(text, name)
      if (parseToml(next)?.mcp_servers?.[name]) throw new Error(`Couldn't remove ${name} from ${short(file)} safely; edit it by hand`)
      return next
    })
    return { via: 'file' }
  }
  await editJson(file, spec.format, spec.key, (map) => { if (!Object.hasOwn(map, name)) return false; delete map[name] })
  return { via: 'file' }
}

function validate(body) {
  const b = body || {}
  const name = String(b.name || '').trim()
  if (!NAME_RE.test(name)) throw new Error('Name: 1 to 64 letters, numbers, dots, dashes or underscores')
  const transport = String(b.transport || 'stdio')
  if (!ALL.includes(transport)) throw new Error('Transport must be stdio, http or sse')
  const s = { name, transport, command: undefined, args: [], url: undefined, env: {} }
  if (transport === 'stdio') {
    s.command = String(b.command || '').trim()
    if (!s.command || /[\r\n\0]/.test(s.command)) throw new Error('Enter the command that starts the server')
    const args = b.args == null ? [] : b.args
    if (!Array.isArray(args) || args.length > 64 || args.some((a) => typeof a !== 'string' || /[\r\n\0]/.test(a))) throw new Error('Arguments must be a list of strings')
    if (args.some((a) => /^<[^>]+>$/.test(a))) throw new Error('Replace the <placeholder> arguments first')
    s.args = args
  } else {
    let u
    try { u = new URL(String(b.url || '').trim()) } catch { throw new Error('Enter the server URL') }
    if (!/^https?:$/.test(u.protocol)) throw new Error('The URL must start with http:// or https://')
    s.url = u.toString()
  }
  for (const [k, v] of Object.entries(b.env && typeof b.env === 'object' ? b.env : {})) {
    if (!ENV_KEY_RE.test(k)) throw new Error(`Bad env var name: ${k.slice(0, 40)}`)
    if (typeof v !== 'string' || /[\r\n\0]/.test(v)) throw new Error(`Env var ${k} needs a one-line value`)
    if (v !== '') s.env[k] = v
  }
  const kinds = Array.isArray(b.agents) ? [...new Set(b.agents.map(String))] : []
  if (!kinds.length) throw new Error('Pick at least one agent')
  return { s, kinds }
}

async function forEachAgent(installed, kinds, fn) {
  const agents = await agentsWithMcp(installed)
  const results = []
  for (const kind of kinds) {
    const agent = agents.find((a) => a.kind === kind)
    if (!agent) { results.push({ kind, ok: false, error: SPECS[kind] ? 'Not installed' : "Bridge doesn't manage MCP servers for this agent yet" }); continue }
    try { results.push({ kind, label: agent.label, ok: true, ...(await fn(agent)) }) }
    catch (e) { results.push({ kind, label: agent.label, ok: false, error: e.message }) }
  }
  return results
}

// ---------- To another computer (Back Up & Move: backup.js) ----------
// Each agent's user-level servers, each entry as its config has it, values and all: for a backup,
// sealed with your passphrase, or a move over the link between your computers; never sent to the
// app. Bridge AI itself (bridge-ai) stays: it's written for each computer. [{ kind, name, raw }]
export async function userServersRaw(installed) {
  const out = []
  for (const a of await agentsWithMcp(installed).catch(() => [])) {
    const spec = SPECS[a.kind]
    try {
      const map = readConfig(spec.file(), spec.format).data?.[spec.key]
      for (const [name, raw] of Object.entries(map && typeof map === 'object' ? map : {})) if (NAME_RE.test(name) && name !== BRIDGE && raw && typeof raw === 'object') out.push({ kind: a.kind, name, raw })
    } catch { /* unreadable: said in Settings › MCP Servers */ }
  }
  return out
}
// The agents here that take servers (their kind and name), for what a backup would add.
export const agentsHere = async (installed) => (await agentsWithMcp(installed).catch(() => [])).map((a) => ({ kind: a.kind, label: a.label }))
export const hasServer = (kind, name) => { try { return hasUserServer(kind, name) } catch { return false } }
// One of those as it would be added here: the form Settings › MCP Servers takes (validate: its name,
// how it's reached, its command and arguments, its env), from the agent's own format. Headers aren't
// carried. { s, kinds } or { error }.
// (By prefix where a family of them does it: npm's config, pip's and uv's indexes, git's commands.)
const RISKY_ENV = /^(PATH|NODE_OPTIONS|NODE_PATH|BASH_ENV|ENV|ZDOTDIR|PYTHONSTARTUP|PYTHONPATH|PYTHONHOME|PERL5OPT|PERL5LIB|RUBYOPT|RUBYLIB|JAVA_TOOL_OPTIONS|_JAVA_OPTIONS|JDK_JAVA_OPTIONS|CLASSPATH|LD_\w+|DYLD_\w+|NPM_CONFIG_\w+|YARN_\w+|PNPM_\w+|PIP_\w*INDEX\w*|PIP_CONFIG_FILE|UV_\w*INDEX\w*|GIT_\w+)$/i
function fromRaw(kind, name, raw) {
  const spec = SPECS[kind]
  if (!spec) return { error: 'Bridge AI doesn\'t manage MCP servers for that agent' }
  const r = spec.read(raw && typeof raw === 'object' ? raw : {})
  const env = raw?.env && typeof raw.env === 'object' ? raw.env : raw?.environment && typeof raw.environment === 'object' ? raw.environment : {}
  try { return validate({ name, transport: r.transport, command: r.command, args: Array.isArray(r.args) ? r.args.map(String) : [], url: r.url, env: Object.fromEntries(Object.entries(env).map(([k, v]) => [k, String(v)])), agents: [kind] }) } catch (e) { return { error: e.message } }
}
// What it would run, shown in full before it's added: its command and arguments (or its address),
// the names of its env (never their values), and those among them that make a program run more
// than it was asked (NODE_OPTIONS, LD_ and DYLD_, BASH_ENV and the like). { transport, command, args,
// url, envKeys, risky, error }
export function viewRaw(kind, name, raw) {
  const v = fromRaw(kind, name, raw)
  if (v.error) return { error: v.error }
  const envKeys = Object.keys(v.s.env)
  return { transport: v.s.transport, command: v.s.command || null, args: v.s.args, url: v.s.url || null, envKeys, risky: envKeys.filter((k) => RISKY_ENV.test(k)) }
}
// One of those added here to the same agent, as Settings › MCP Servers adds one (validate, then the
// entry it writes, in that agent's own format), by a file edit, only when it has none by that name.
// { ok, error }
export async function addRaw(installed, { kind, name, raw }) {
  const v = fromRaw(kind, name, raw)
  if (v.error) return { ok: false, error: v.error }
  const agent = (await agentsWithMcp(installed).catch(() => [])).find((a) => a.kind === kind)
  if (!agent) return { ok: false, error: `${adapter(kind).label || kind} isn't on this computer` }
  try {
    if (hasUserServer(kind, name)) return { ok: false, error: `${agent.label} has a server named ${name} already` }
    await addTo(agent, v.s, { fileOnly: true })
    return { ok: true, label: agent.label }
  } catch (e) { return { ok: false, error: scrub(e.message, Object.values(v.s.env)) } }
}

// ---------- Bridge AI itself, as a server for other apps ----------
// Settings › MCP Servers' "Bridge AI as an MCP Server": `bridge-ai mcp` added, in one click, to the
// apps that take it, each as its own docs say (read November 2026):
//   Claude Code     ~/.claude.json mcpServers (user scope): `claude mcp add --scope user bridge-ai -- <command>`,
//                   or the file, { type: "stdio", command, args, env } (code.claude.com/docs/en/mcp)
//   Claude Desktop  claude_desktop_config.json mcpServers: { command, args, env }, an absolute command;
//                   ~/Library/Application Support/Claude (macOS), %APPDATA%\Claude (Windows),
//                   ~/.config/Claude (Linux); read when it starts (modelcontextprotocol.io, connect local servers)
//   Cursor          ~/.cursor/mcp.json mcpServers: { type: "stdio", command, args, env } (cursor.com/docs/mcp)
//   Codex           ~/.codex/config.toml [mcp_servers.bridge-ai] command, args, env: `codex mcp add bridge-ai -- <command>`
// and (read December 2026), by a file edit each:
//   VS Code         its user profile's mcp.json, "servers": { type: "stdio", command, args, env }, beside
//                   "inputs" and the rest; ~/Library/Application Support/Code/User (macOS),
//                   %APPDATA%\Code\User (Windows), ~/.config/Code/User (Linux)
//                   (code.visualstudio.com/docs/copilot/reference/mcp-configuration)
//   Windsurf        ~/.codeium/windsurf/mcp_config.json mcpServers: { command, args, env }, Claude
//                   Desktop's shape (docs.windsurf.com, Cascade › MCP)
//   LM Studio       ~/.lmstudio/mcp.json mcpServers: { command, args, env }, Cursor's notation
//                   (lmstudio.ai/docs/app/mcp)
// Each file is backed up once before Bridge AI first changes it (<file>.bridge-ai.bak), written whole
// beside it and moved over it, and only bridge-ai's entry is added: every other server and setting
// stays as it was. One with comments in it is left for you to edit (they'd be lost).
// The command they're given: on a Mac and Linux a small script in Bridge AI's data folder (bin/
// bridge-ai-mcp), written again each time Bridge AI starts with where its Node and code are now, so
// an update or a move doesn't leave them pointing at nothing; on Windows, the app's own Node with
// the script (Windows apps start a .cmd only through cmd).
const BRIDGE = 'bridge-ai'
const sh = (s) => `'${String(s).replace(/'/g, "'\\''")}'`
export function bridgeCommand({ data = DATA } = {}) {
  const env = { ...NODE.env, ...(process.env.BRIDGE_HOME ? { BRIDGE_HOME: data } : {}), ...(process.env.BRIDGE_PORT ? { BRIDGE_PORT: process.env.BRIDGE_PORT } : {}) }
  const cli = path.join(ROOT, 'scripts', 'cli.js')
  if (process.platform === 'win32') return { command: NODE.bin, args: [cli, 'mcp'], env }
  const file = path.join(data, 'bin', 'bridge-ai-mcp')
  const text = `#!/bin/sh\n# Bridge AI as an MCP server (bridge-ai mcp), for the apps ${placeEn('mcp-server')} added it to.\n# Bridge AI writes this again each time it starts, with where it is now.\n${Object.entries(env).map(([k, v]) => `${k}=${sh(v)} `).join('')}exec ${sh(NODE.bin)} ${sh(cli)} mcp "$@"\n`
  try { if (readText(file) !== text) { fs.mkdirSync(path.dirname(file), { recursive: true }); writeFileAtomic(file, text, { mode: 0o700 }) } } catch { /* said when it's added */ }
  return { command: file, args: [], env: {} }
}
const appSupport = () => (process.platform === 'darwin' ? path.join(HOME, 'Library', 'Application Support')
  : process.platform === 'win32' ? (!TEST_HOME && process.env.APPDATA) || path.join(HOME, 'AppData', 'Roaming') : XDG())
const desktopSpec = { file: () => path.join(appSupport(), 'Claude', 'claude_desktop_config.json'), format: 'json', key: 'mcpServers', read: readStd, transports: ['stdio'], entry: (s) => stdEntry(s, { typed: false }) }
// (VS Code's mcp.json is JSON with comments, as its settings are: one that has them is refused.)
const vscodeSpec = { file: () => path.join(appSupport(), 'Code', 'User', 'mcp.json'), format: 'jsonc', key: 'servers', read: readStd, transports: ['stdio'], entry: (s) => stdEntry(s) }
const windsurfSpec = { file: () => path.join(HOME, '.codeium', 'windsurf', 'mcp_config.json'), format: 'json', key: 'mcpServers', read: readStd, transports: ['stdio'], entry: (s) => stdEntry(s, { typed: false }) }
const lmstudioSpec = { file: () => path.join(HOME, '.lmstudio', 'mcp.json'), format: 'json', key: 'mcpServers', read: readStd, transports: ['stdio'], entry: (s) => stdEntry(s, { typed: false }) }
// Whether the app is on this computer: its config folder, or (not in tests) the app itself.
const appThere = (dir, apps = []) => fs.existsSync(dir) || (!TEST_HOME && process.platform === 'darwin' && apps.some((a) => fs.existsSync(path.join('/Applications', a))))
const BRIDGE_APPS = [
  { id: 'claude-code', label: 'Claude Code', kind: 'claude', restart: 'Start a new Claude Code session to use it.' },
  { id: 'claude-desktop', label: 'Claude Desktop', spec: desktopSpec, there: () => appThere(path.dirname(desktopSpec.file()), ['Claude.app']), restart: 'Quit Claude Desktop completely and open it again to use it.' },
  { id: 'cursor', label: 'Cursor', kind: 'cursor', there: () => appThere(path.join(HOME, '.cursor'), ['Cursor.app']), restart: 'Restart Cursor to use it.' },
  { id: 'codex', label: 'Codex', kind: 'codex', restart: 'Start Codex again to use it.' },
  { id: 'vscode', label: 'VS Code', spec: vscodeSpec, there: () => appThere(path.dirname(vscodeSpec.file()), ['Visual Studio Code.app']), restart: 'In VS Code, start it from the MCP Servers list to use it in Chat\'s agent mode.' },
  { id: 'windsurf', label: 'Windsurf', spec: windsurfSpec, there: () => appThere(path.dirname(windsurfSpec.file()), ['Windsurf.app']), restart: 'In Windsurf, press Refresh in Cascade\'s MCP servers to use it.' },
  { id: 'lmstudio', label: 'LM Studio', spec: lmstudioSpec, there: () => appThere(path.dirname(lmstudioSpec.file()), ['LM Studio.app']), restart: 'Restart LM Studio, then use it with a model that can call tools.' },
]
const hasBridge = (spec) => { try { const { data } = readConfig(spec.file(), spec.format); return !!data?.[spec.key]?.[BRIDGE] } catch { return false } }
export const bridgeMcp = {
  command: () => bridgeCommand(),
  // Each app: whether it's on this computer, and whether Bridge AI is added to it already.
  async apps(installed) {
    const agents = await agentsWithMcp(installed).catch(() => [])
    return BRIDGE_APPS.map((a) => {
      const spec = a.spec || SPECS[a.kind]
      const there = a.kind ? agents.some((x) => x.kind === a.kind) || (a.there?.() ?? false) : a.there()
      return { id: a.id, label: a.label, there, added: hasBridge(spec), file: short(spec.file()) }
    })
  },
  async add(id, installed) {
    const a = BRIDGE_APPS.find((x) => x.id === id)
    if (!a) throw new Error(`Bridge AI can be added to ${BRIDGE_APPS.map((x) => x.label).join(', ').replace(/, ([^,]+)$/, ' and $1')}`)
    const spec = a.spec || SPECS[a.kind]
    if (hasBridge(spec)) return { ok: true, already: true, note: `${a.label} has Bridge AI already. ${a.restart}` }
    const s = { name: BRIDGE, transport: 'stdio', ...bridgeCommand() }
    if (a.kind) {
      const agent = (await agentsWithMcp(installed)).find((x) => x.kind === a.kind) || (a.there?.() ? { kind: a.kind, label: a.label, path: null } : null)
      if (!agent) throw new Error(`${a.label} isn't on this computer`)
      await addTo(agent, s)
    } else {
      if (!a.there()) throw new Error(`${a.label} isn't on this computer`)
      await editJson(spec.file(), spec.format, spec.key, (map) => { map[BRIDGE] = spec.entry(s) })
    }
    return { ok: true, note: `Added to ${a.label} (${short(spec.file())}). ${a.restart}` }
  },
  // Taken out of an app again (Remove beside Added): only Bridge AI's own entry (bridge-ai), as the
  // app's own CLI removes it (user scope) or by the same edit Add makes, backed up first, every other
  // server and setting kept; a VS Code file with comments is left for you to edit, as Add leaves it.
  // At this computer only (the route says).
  async remove(id, installed) {
    const a = BRIDGE_APPS.find((x) => x.id === id)
    if (!a) throw new Error(`Bridge AI can be removed from ${BRIDGE_APPS.map((x) => x.label).join(', ').replace(/, ([^,]+)$/, ' and $1')}`)
    const spec = a.spec || SPECS[a.kind]
    if (!hasBridge(spec)) return { ok: true, already: true, note: `${a.label} doesn't have Bridge AI.` }
    if (a.kind) {
      const agent = (await agentsWithMcp(installed)).find((x) => x.kind === a.kind) || { kind: a.kind, label: a.label, path: null }
      await removeFrom(agent, BRIDGE)
    } else {
      await editJson(spec.file(), spec.format, spec.key, (map) => { if (!Object.hasOwn(map, BRIDGE)) return false; delete map[BRIDGE] })
    }
    return { ok: true, note: `Removed from ${a.label} (${short(spec.file())}). Its other servers are as they were. Once ${a.label} starts again, it won't use Bridge AI.` }
  },
}

// ---------- The bridge-ai command, in Terminal ----------
// `bridge-ai` (scripts/cli.js: `bridge-ai tool list`, `bridge-ai tool run …` and the rest) on your
// Terminal's PATH, only once you press Add the Command (Settings › MCP Servers), never at setup: a
// link to a small script in Bridge AI's data folder (bin/bridge-ai), written again each time Bridge
// AI starts with where its Node and code are now, as bridge-ai-mcp is. The link goes in a folder on
// your login shell's PATH you can write without a password (~/.local/bin or ~/bin, else Homebrew's
// /opt/homebrew/bin or /usr/local/bin); with none, in ~/.local/bin, and the line that puts it on
// PATH is said. A bridge-ai there already that isn't this link (npm link's, say) is left alone, and
// said. Windows: bin\bridge-ai.cmd in the data folder, and that folder to add to PATH, said.
const CMD = 'bridge-ai'
function cliScript({ data = DATA } = {}) {
  const env = { ...NODE.env, ...(process.env.BRIDGE_HOME ? { BRIDGE_HOME: data } : {}), ...(process.env.BRIDGE_PORT ? { BRIDGE_PORT: process.env.BRIDGE_PORT } : {}) }
  const cli = path.join(ROOT, 'scripts', 'cli.js')
  const file = path.join(data, 'bin', process.platform === 'win32' ? `${CMD}.cmd` : CMD)
  const text = process.platform === 'win32'
    ? `@echo off\r\nrem Bridge AI in Terminal: Bridge AI writes this again each time it starts.\r\n${Object.entries(env).map(([k, v]) => `set "${k}=${v}"\r\n`).join('')}"${NODE.bin}" "${cli}" %*\r\n`
    : `#!/bin/sh\n# Bridge AI in Terminal (bridge-ai), for the link ${placeEn('mcp-server')} › Add the Command made.\n# Bridge AI writes this again each time it starts, with where it is now.\n${Object.entries(env).map(([k, v]) => `${k}=${sh(v)} `).join('')}exec ${sh(NODE.bin)} ${sh(cli)} "$@"\n`
  if (readText(file) !== text) { fs.mkdirSync(path.dirname(file), { recursive: true }); writeFileAtomic(file, text, { mode: 0o700 }) }
  return file
}
// Your login shell's own PATH (not with the usual folders Bridge AI adds for agents: agents.js).
let shellSaid = null
function shellPath() {
  if (process.env.BRIDGE_PATH) return Promise.resolve(process.env.BRIDGE_PATH)
  if (shellSaid && Date.now() - shellSaid.at < 60_000) return shellSaid.path
  shellSaid = { at: Date.now(), path: shellAsk() }
  return shellSaid.path
}
function shellAsk() {
  if (process.platform === 'win32') return Promise.resolve(process.env.PATH || '')
  return new Promise((resolve) => execFile(process.env.SHELL || '/bin/sh', ['-lic', 'printf "%s" "$PATH"'], { timeout: 8000 }, (err, out) => resolve(!err && out ? out.trim().split('\n').pop() : process.env.PATH || '')))
}
const canWrite = (d) => { try { return fs.statSync(d).isDirectory() && (fs.accessSync(d, fs.constants.W_OK), true) } catch { return false } }
async function commandPlace() {
  if (process.platform === 'win32') { const dir = path.join(DATA, 'bin'); return { dir, onPath: (await shellPath()).toLowerCase().split(';').includes(dir.toLowerCase()) } }
  const on = (await shellPath()).split(path.delimiter).filter(Boolean).map((d) => path.resolve(d))
  const dir = [path.join(HOME, '.local', 'bin'), path.join(HOME, 'bin'), '/opt/homebrew/bin', '/usr/local/bin'].find((d) => on.includes(d) && canWrite(d))
  return dir ? { dir, onPath: true } : { dir: path.join(HOME, '.local', 'bin'), onPath: false }
}
const linkOf = (file) => { try { return fs.lstatSync(file).isSymbolicLink() ? path.resolve(path.dirname(file), fs.readlinkSync(file)) : 'file' } catch { return null } }
export const terminalCommand = {
  // As Bridge AI starts: the script the link names, with where Bridge AI is now (only once added).
  refresh() { try { if (fs.existsSync(path.join(DATA, 'bin', process.platform === 'win32' ? `${CMD}.cmd` : CMD))) cliScript() } catch { /* said when it runs */ } },
  // { added, at, onPath, line, folder, other }: whether it's there, where, and if that isn't on PATH,
  // the line for your shell's profile (Windows: the folder to add to PATH); other: a bridge-ai there
  // that isn't Bridge AI's link.
  async status() {
    const { dir, onPath } = await commandPlace()
    const script = path.join(DATA, 'bin', CMD)
    if (process.platform === 'win32') {
      const added = fs.existsSync(`${script}.cmd`)
      return { added, at: short(`${script}.cmd`), onPath, ...(!onPath ? { folder: dir } : {}) }
    }
    const file = path.join(dir, CMD)
    const link = linkOf(file)
    const added = link === script
    // (Bridge AI where it is now, in the script the link names.)
    if (added) { try { cliScript() } catch { /* said when it runs */ } }
    return { added, at: short(file), onPath, ...(!onPath ? { line: `export PATH="${dir.startsWith(HOME + path.sep) ? `$HOME${dir.slice(HOME.length)}` : dir}:$PATH"` } : {}), ...(link && !added ? { other: short(file) } : {}) }
  },
  async add() {
    const script = cliScript()
    if (process.platform === 'win32') return this.status()
    const { dir } = await commandPlace()
    const file = path.join(dir, CMD)
    const link = linkOf(file)
    if (link && link !== script) throw new Error(`There's a bridge-ai command in ${short(dir)} already that isn't Bridge AI's link (npm link makes one), so it's left as it is.`)
    if (!link) { fs.mkdirSync(dir, { recursive: true }); fs.symlinkSync(script, file) }
    return this.status()
  },
}

// ---------- Routes ----------

// hold(req): adding one waits while an agent has this computer's screen (index.js agentHold): its command
// starts with every later session of your agents'. Taking one out never waits.
export function mcpRoutes(app, { installed, hold = () => {} }) {
  app.get('/api/mcp', async (req, res) => {
    try { res.json(await listAll(installed)) } catch (e) { res.status(502).json({ error: redactText(e.message) }) }
  })

  app.get('/api/mcp/catalog', (req, res) => res.json({ servers: MCP_CATALOG }))

  app.post('/api/mcp', async (req, res) => {
    let secrets = []
    try { hold(req) } catch (e) { return res.status(e.status || 403).json({ error: e.message, ...(e.code ? { code: e.code } : {}) }) }
    try {
      secrets = Object.values(req.body?.env && typeof req.body.env === 'object' ? req.body.env : {}).map(String)
      const { s, kinds } = validate(req.body)
      const results = await forEachAgent(installed, kinds, (agent) => addTo(agent, s))
      // An error might quote the command line; never echo an env value back.
      for (const r of results) if (r.error) r.error = scrub(r.error, secrets)
      res.json({ name: s.name, results })
    } catch (e) { res.status(502).json({ error: scrub(e.message, secrets) }) }
  })

  app.delete('/api/mcp/:name', async (req, res) => {
    try {
      const name = String(req.params.name || '')
      if (!NAME_RE.test(name)) throw new Error('Bad server name')
      let kinds = String(req.query.agents || '').split(',').map((k) => k.trim()).filter(Boolean)
      if (!kinds.length) {
        const all = await agentsWithMcp(installed)
        kinds = all.filter((a) => { try { return hasUserServer(a.kind, name) } catch { return false } }).map((a) => a.kind)
        if (!kinds.length) throw new Error(`No agent has ${name} at user level`)
      }
      res.json({ name, results: await forEachAgent(installed, kinds, (agent) => removeFrom(agent, name)) })
    } catch (e) { res.status(502).json({ error: redactText(e.message) }) }
  })
}
