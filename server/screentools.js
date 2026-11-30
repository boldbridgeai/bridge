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
// Only while Remote Screen and Preview is on here (it's that Beta Feature's; an agent started
// before it was turned on is started again to have them: the @ menu offers it), never to a bot's
// runs (access read, change or owner: they're given only what a bot may have), a plain shell, a
// chat or any other agent.
// Each pane's tools speak for that pane alone: they carry a key made for it from Bridge AI's own
// (keyFor), kept with where Bridge AI is in a file readable by you only (screen-use/<pane>.json in
// the data folder), never on a command line, where any program on this computer could read it. The
// key is good for the screen tools' one route, for that pane (apiauth.js), and that route does
// nothing without a grant for that pane (screenuse.js).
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
// The pane's key: the same each time for that pane (it's made, not kept), and no other pane's.
export const keyFor = (pane) => crypto.createHmac('sha256', String(token() || '')).update(`bridge-ai screen use\n${pane}`).digest('base64url')
const safe = (pane) => String(pane).replace(/[^\w.-]+/g, '-').slice(0, 80)
const keyFile = (pane) => path.join(DIR, `${safe(pane)}.json`)
const configFile = (pane) => path.join(DIR, `${safe(pane)}.mcp.json`)

// The files for a pane, written (each time it starts: where Bridge AI is may have changed).
function write(pane) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 })
  writeFileAtomic(keyFile(pane), `${JSON.stringify({ url: reach(), pane, key: keyFor(pane) })}\n`, { mode: 0o600 })
  writeFileAtomic(configFile(pane), `${JSON.stringify({ mcpServers: { [SERVER]: server(pane) } }, null, 2)}\n`, { mode: 0o600 })
}
const server = (pane) => ({ type: 'stdio', command: NODE.bin, args: [SCRIPT, keyFile(pane)], env: { ...NODE.env } })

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
