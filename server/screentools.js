// The screen tools an agent Bridge AI starts is given, for @screen (screenuse.js): Bridge AI's own
// MCP server for them (screenmcp.js), which does nothing at all until the person includes that agent
// with @screen in a message, and then only for that task.
//   Claude Code   the server added for that session only (--mcp-config=<file>, beside your own
//                 servers, never written to your settings), and its tools allowed without asking
//                 (--allowedTools=mcp__bridge_screen): a permission prompt would be Needs You, which
//                 ends the task's use of the screen. Each as one argument (--flag=value), so nothing
//                 reads either as the opening message.
//   Codex         the same server in its config for that session only (-c mcp_servers.bridge_screen…),
//                 on macOS and Linux: Windows' command line, through PowerShell, takes the quotes out
//                 of the TOML those values are written in.
//   Antigravity   none: it takes MCP servers only from its own mcp_config.json, a project's
//                 .agents/mcp_config.json or a plugin (antigravity.google/docs/mcp, 1.6), all of them
//                 yours, and --settings takes settings.json's keys alone. (A folder of Bridge AI's
//                 with one, added with --add-dir, puts the whole project in its Restricted Mode until
//                 that folder is trusted too: docs/workspace-trust.) @screen says so (screenuse.js).
// Only while Remote Screen and Preview is on here (they're part of it; an agent started
// before it was turned on is started again to have them: the @ menu offers it), never to a bot's
// runs (access read, change or owner: they're given only what a bot may have), a plain shell, a
// chat or any other agent.
// Each pane's tools speak for that pane alone, with the key in a file readable by you only
// (screen-use/<pane>.json in the data folder, with where Bridge AI is), never on a command line,
// where any program on this computer could read it. Two kinds, for the screen tools' one route only
// (apiauth.js): while the pane has a grant, a random key of that grant's own, kept in memory here and
// written to the file as the grant begins, and gone (the file back to the other) as it ends, so a
// key read during one grant is no use after it; else a key made from Bridge AI's own for that pane
// (idleKey), which only ever gets the reason it has no screen. What's left: a program running as
// you can read the file during a grant, as it can Bridge AI's own key at any time.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { ROOT, NODE, IS_WIN, dataFile, writeFileAtomic } from './paths.js'

export const SERVER = 'bridge_screen'
export const DIR = dataFile('screen-use')
export const SCRIPT = path.join(ROOT, 'server', 'screenmcp.js')
const BOT_RUNS = new Set(['read', 'change', 'owner'])
// The agents that take an MCP server for one session from Bridge AI.
const KINDS = { claude: true, codex: !IS_WIN }

let token = () => null // Bridge AI's key (apitoken.js)
let reach = () => null // where Bridge AI is: http://127.0.0.1:<port>
let on = () => false // Remote Screen and Preview, here
export const configure = ({ key, url, trialOn } = {}) => { if (key) token = key; if (url) reach = url; if (trialOn) on = trialOn }

// Whether an agent of this kind, started so, can have them at all.
export const canHave = (kind, access = null) => !!KINDS[kind] && !BOT_RUNS.has(access)
// The pane's key with no grant: the same each time for that pane (it's made, not kept), no other's.
export const idleKey = (pane) => crypto.createHmac('sha256', String(token() || '')).update(`bridge-ai screen use\n${pane}`).digest('base64url')
const live = new Map() // pane -> its grant's key
// A key as the route takes it (apiauth.js): 'grant' (that pane's live grant's), 'idle' (no grant:
// told why only), or null.
export function keyLevel(pane, key) {
  const same = (a, b) => {
    if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false
    const ba = Buffer.from(a)
    const bb = Buffer.from(b)
    return ba.length === bb.length && crypto.timingSafeEqual(ba, bb)
  }
  if (live.has(pane) && same(key, live.get(pane))) return 'grant'
  return same(key, idleKey(pane)) ? 'idle' : null
}
// A grant begins (screenuse.js begin): a key of its own, in the pane's file. False when it has no file
// (it was started without the tools).
export function grant(pane) {
  if (!fs.existsSync(keyFile(pane))) return false
  const key = crypto.randomBytes(32).toString('base64url')
  live.set(pane, key)
  try { writeKey(pane, key) } catch (e) { live.delete(pane); console.log(`Screen tools for ${pane}: ${e.message}`); return false }
  return true
}
// ...and ends: that key is no use from now, and the file has the other again.
export function drop(pane) {
  if (!live.delete(pane)) return
  try { if (fs.existsSync(keyFile(pane))) writeKey(pane, idleKey(pane)) } catch { /* its key is gone from memory all the same */ }
}
const safe = (pane) => String(pane).replace(/[^\w.-]+/g, '-').slice(0, 80)
const keyFile = (pane) => path.join(DIR, `${safe(pane)}.json`)
const configFile = (pane) => path.join(DIR, `${safe(pane)}.mcp.json`)

// The files for a pane, written (each time it starts: where Bridge AI is may have changed).
const writeKey = (pane, key) => writeFileAtomic(keyFile(pane), `${JSON.stringify({ url: reach(), pane, key })}\n`, { mode: 0o600 })
function write(pane) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 })
  writeKey(pane, live.get(pane) || idleKey(pane))
  writeFileAtomic(configFile(pane), `${JSON.stringify({ mcpServers: { [SERVER]: server(pane) } }, null, 2)}\n`, { mode: 0o600 })
}
const server = (pane) => ({ type: 'stdio', command: NODE.bin, args: [SCRIPT, keyFile(pane)], env: { ...NODE.env } })
// As this server starts: no grant outlives the one before (its keys were in its memory), so each
// pane's file has its key without one again, and its tools are told why they have no screen.
export function resetKeys() {
  let names = []
  try { names = fs.readdirSync(DIR) } catch { return }
  for (const f of names) {
    if (!f.endsWith('.json') || f.endsWith('.mcp.json')) continue
    try {
      const j = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'))
      if (typeof j?.pane === 'string' && keyFile(j.pane) === path.join(DIR, f) && !live.has(j.pane) && j.key !== idleKey(j.pane)) writeKey(j.pane, idleKey(j.pane))
    } catch { /* not one of these */ }
  }
}

// A TOML value from JSON's: a string or a list of strings (a path's backslashes escaped as TOML's
// basic strings have them, the same as JSON's), or a table of strings.
const toml = (v) => (Array.isArray(v) ? `[${v.map((x) => JSON.stringify(String(x))).join(', ')}]`
  : v && typeof v === 'object' ? `{ ${Object.entries(v).map(([k, x]) => `${/^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(k)} = ${JSON.stringify(String(x))}`).join(', ')} }`
    : JSON.stringify(String(v)))

// The arguments for one agent's start: [] when it isn't given them.
export function flags({ kind, access = null, paneId } = {}) {
  if (!paneId || !canHave(kind, access) || !on() || !token() || !reach()) return []
  try { write(paneId) } catch (e) { console.log(`Screen tools for ${paneId}: ${e.message}`); return [] }
  if (kind === 'claude') return [`--mcp-config=${configFile(paneId)}`, `--allowedTools=mcp__${SERVER}`]
  const s = server(paneId)
  return [
    '-c', `mcp_servers.${SERVER}.command=${toml(s.command)}`,
    '-c', `mcp_servers.${SERVER}.args=${toml(s.args)}`,
    ...(Object.keys(s.env).length ? ['-c', `mcp_servers.${SERVER}.env=${toml(s.env)}`] : []),
  ]
}

// Computer Use run through your own agent (screenpilot.js, cuagent.js): the same server, its computer
// tool alone, for one task's run. Its files in that run's own folder (dir, readable by you only), never
// beside the panes' ones, which prune clears: the key (a random one of the run's own, live from now
// until pilotDrop, never written anywhere else) and the server as Claude Code and Gemini CLI take it.
// pane: the run's screen session's (pilot:<id>), which the route answers for (screenpilot.js act).
// { config, keyFile, server }.
export function pilotRun(pane, dir) {
  if (!token() || !reach()) throw new Error('Bridge AI\'s screen tool isn\'t ready yet.')
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const key = crypto.randomBytes(32).toString('base64url')
  const keyFile = path.join(dir, 'screen-key.json')
  writeFileAtomic(keyFile, `${JSON.stringify({ url: reach(), pane, key, kind: 'pilot' })}\n`, { mode: 0o600 })
  const s = { type: 'stdio', command: NODE.bin, args: [SCRIPT, keyFile], env: { ...NODE.env } }
  const config = path.join(dir, 'screen-mcp.json')
  writeFileAtomic(config, `${JSON.stringify({ mcpServers: { [SERVER]: s } }, null, 2)}\n`, { mode: 0o600 })
  live.set(pane, key)
  return { config, keyFile, server: s }
}
// ...over: its key is no use from now, and its file goes.
export function pilotDrop(pane, dir = null) {
  live.delete(pane)
  if (dir) { try { fs.rmSync(path.join(dir, 'screen-key.json'), { force: true }) } catch { /* its key is gone from memory all the same */ } }
}
// Codex's -c values for a Computer Use run's server (TOML): its computer tool alone, called without
// Codex asking (Computer Use's own executor asks what's asked: approve, codex-rs AppToolApproval),
// and how long a call (an Approve can take minutes) and its start may take.
export const codexServer = (s, { toolSec = 600, startSec = 30 } = {}) => [
  '-c', `mcp_servers.${SERVER}.command=${toml(s.command)}`,
  '-c', `mcp_servers.${SERVER}.args=${toml(s.args)}`,
  ...(Object.keys(s.env || {}).length ? ['-c', `mcp_servers.${SERVER}.env=${toml(s.env)}`] : []),
  '-c', `mcp_servers.${SERVER}.enabled_tools=${toml(['computer'])}`,
  '-c', `mcp_servers.${SERVER}.default_tools_approval_mode="approve"`,
  '-c', `mcp_servers.${SERVER}.tool_timeout_sec=${toolSec}`,
  '-c', `mcp_servers.${SERVER}.startup_timeout_sec=${startSec}`,
]

// The panes that are gone: their files go too (index.js, now and then). Their keys would be no use,
// as there's no pane to give the screen to.
export async function prune(live) {
  const keep = new Set([...live].map(safe))
  const names = await fs.promises.readdir(DIR).catch(() => [])
  for (const n of names) {
    const pane = n.replace(/\.mcp\.json$|\.json$/, '')
    if (pane !== n && !keep.has(pane)) await fs.promises.rm(path.join(DIR, n), { force: true }).catch(() => {})
  }
}
