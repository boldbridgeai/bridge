// The running Bridge AI's API, for the commands that ask it (cli.js, and mcp.js for `bridge-ai
// mcp`): where it is (BRIDGE_URL, or the port in your settings) and its key, read from the data
// folder each time (server/apitoken.js), so a key made after this started is found.
import { loadConfig } from '../server/paths.js'
import { authHeaders, cookieName, cookieValue, readToken } from '../server/apitoken.js'

export const BASE = process.env.BRIDGE_URL || `http://127.0.0.1:${loadConfig().port || 7420}`
export const DOWN = `Bridge AI isn't running at ${BASE}. Start it with: bridge-ai start`

// The JSON back; a refusal throws with the server's own words and its code (hostedFull, apiKey…),
// for a way on to offer. Not running: says so (down: true).
// page: as Bridge AI's own signed-in page asks (what `bridge-ai open` lets a browser in with), for
// what a program's key alone doesn't do, once you've said yes in the terminal (cli.js mine). pass: what the
// code from Bridge AI's terminal gave (server/terminalcode.js); ask, on a refusal: what to give it with.
export async function api(p, opts = {}) {
  let res
  try {
    res = await fetch(`${BASE}/api${p}`, { method: opts.method || 'GET', headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.pass ? { 'x-bridge-code': opts.pass } : {}), ...(opts.page ? { Cookie: `${cookieName(new URL(BASE).port)}=${cookieValue(readToken())}` } : authHeaders(readToken())) }, body: opts.body ? JSON.stringify(opts.body) : undefined, ...(opts.signal ? { signal: opts.signal } : {}) })
  } catch { throw Object.assign(new Error(DOWN), { down: true }) }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status }, data.code ? { code: data.code } : {}, data.fix ? { fix: data.fix } : {}, data.ask ? { ask: data.ask } : {})
  return data
}
export const wsHeaders = () => authHeaders(readToken())
