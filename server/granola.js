// Your Granola history, brought in (Meetings › Bring In From Granola), so moving to Bridge AI keeps
// every meeting you had there. Through Granola's own MCP server (https://mcp.granola.ai/mcp, Streamable
// HTTP: docs.granola.ai/help-center/sharing/integrations/mcp), with your own sign-in: no API key,
// no password here.
//
// Signing in is OAuth as MCP has it (the 2025-06-18 authorization spec): the server's 401 names its
// protected resource's metadata (RFC 9728), that names Granola's sign-in (RFC 8414), Bridge AI
// registers itself there as an app (dynamic client registration, RFC 7591), and your browser on this
// computer opens Granola's sign-in (PKCE, S256, with the MCP server as the resource, RFC 8707). Granola
// sends the browser back to a page Bridge AI listens for on this computer only (127.0.0.1, a port of
// its own, only while it waits, only with the sign-in's own state), which gets the tokens. They're
// kept sealed (AES-256-GCM) with the key the app keeps in the Keychain (signstore.js seal: Electron's
// safeStorage, or a key file of its own for a server started another way), never in plain text,
// never sent to a page, a model or anywhere but Granola. Sign Out forgets them.
//
// Bringing in: Granola's tools list your meetings (list_meetings, or search_meetings where it doesn't
// offer that, a page at a time with its cursor), read ten at a time (get_meetings: your private
// notes, Granola's summary, who was there, a link back) and each one's transcript where your plan has
// them (get_meeting_transcript, in pieces). Each becomes a Bridge AI meeting (meetings.js fromImport),
// kept on this computer only. One brought in before and still here is left as it is, so Bring In
// again only adds what's new, and carries on after one that stopped (a limit, a sign-in that ended,
// Bridge AI closing). Calls are spaced to stay under Granola's limits (2 a second on its free plan);
// a limit reached is waited out when Granola says it's soon, and said otherwise.
//   <data>/granola/sign-in.bin   sealed: the app's registration, the tokens, the account's name
//   <data>/granola/import.json   how the last Bring In went: found, brought in, already here, failed
//
// BRIDGE_GRANOLA_MCP: another MCP server in Granola's place (tests: stand-ins/granola.mjs, never the
// real one). BRIDGE_GRANOLA_PACE_MS: the least time between two calls.
import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { DATA, IS_MAC, IS_WIN, writeFileAtomic } from './paths.js'
import { seal, open as unseal } from './signstore.js'
import * as meetings from './meetings.js'

export const MCP_URL = process.env.BRIDGE_GRANOLA_MCP || 'https://mcp.granola.ai/mcp'
const APP = 'Granola'
const DIR = path.join(DATA, 'granola')
const SIGNIN = path.join(DIR, 'sign-in.bin')
const STATE = path.join(DIR, 'import.json')
const SEAL_AS = 'granola-sign-in'
const PROTOCOL = '2025-06-18'
const CALL_MS = 60_000
const PACE_MS = Number(process.env.BRIDGE_GRANOLA_PACE_MS ?? 550)
const WAIT_MS = 10 * 60_000 // a sign-in left waiting this long is given up
const BATCH = 10 // get_meetings reads ten at a time
const WAIT_LIMIT_S = 60 // a limit Granola says lifts within this is waited out
let cfg = {}
export const configure = (c) => { cfg = c || {} }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }
const err = (message, code, more = {}) => Object.assign(new Error(message), { code, ...more })
const b64url = (b) => Buffer.from(b).toString('base64url')
// An address the sign-in may use: https, or this computer's own (a stand-in in the tests).
const okUrl = (u) => { try { const x = new URL(u); return x.protocol === 'https:' || (x.protocol === 'http:' && /^(127\.0\.0\.1|localhost|\[::1\])$/.test(x.hostname)) } catch { return false } }

// ---------- What's kept ----------
let kept = null // { client, tokens, account } once read
async function readKept() {
  if (kept) return kept
  let raw = null
  try { raw = fs.readFileSync(SIGNIN) } catch { return (kept = {}) }
  try { kept = JSON.parse((await unseal(SEAL_AS, raw)).toString('utf8')) || {} } catch (e) {
    // Sealed with a key this server hasn't (another computer's, or the app's while this one runs on
    // its own): nothing kept here works, so it's as if signed out, and said once.
    console.log(`Granola's sign-in couldn't be opened here (${e.code || e.message}); sign in again.`)
    kept = { unreadable: true }
  }
  return kept
}
async function writeKept(next) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 })
  try { fs.chmodSync(DIR, 0o700) } catch { /* not ours to change */ }
  let sealed
  try { sealed = await seal(SEAL_AS, Buffer.from(JSON.stringify(next))) } catch (e) {
    throw err(e.code === 'keys-unreadable' ? 'Bridge AI couldn\'t read its keychain item this time, so it can\'t keep a Granola sign-in. Quit and reopen Bridge AI, and allow it if macOS asks.' : `Bridge AI couldn't keep the sign-in safely: ${e.message}`, 'seal')
  }
  writeFileAtomic(SIGNIN, sealed, { mode: 0o600 })
  kept = next
}

// ---------- How it's going ----------
const blank = () => ({ state: 'idle', startedAt: null, endedAt: null, found: 0, done: 0, skipped: 0, failed: [], transcripts: { got: 0, none: 0, why: null }, at: null, error: null, why: null })
let st = null
const readState = () => { if (!st) { try { st = { ...blank(), ...JSON.parse(fs.readFileSync(STATE, 'utf8')) } } catch { st = blank() } } return st }
const saveState = () => { try { fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }); writeFileAtomic(STATE, JSON.stringify(st, null, 1)) } catch { /* said next time */ } }
const setState = (p) => { st = { ...readState(), ...p }; saveState(); return st }
let signing = null // the sign-in being waited for: { server, state, verifier, client, as, timer, url, error }
let job = null // the Bring In running: { stop }

// Bridge AI closed in the middle of a Bring In: it says so, and Bring In carries on from there.
export function recover() {
  const s = readState()
  if (s.state === 'listing' || s.state === 'bringing') setState({ state: 'stopped', endedAt: new Date().toISOString(), why: 'closed', error: 'Bridge AI closed before it was done. Bring In carries on from where it stopped.' })
}

// For the page: signed in or not (and as whom), a sign-in waiting, and the last Bring In.
export async function status() {
  const k = await readKept()
  const s = readState()
  return {
    signedIn: !!k.tokens?.access,
    account: k.tokens?.access ? k.account || null : null,
    signingIn: signing ? { url: signing.url, error: signing.error || null } : null,
    signInError: !signing && lastSignInError ? lastSignInError : null,
    running: !!job,
    import: { ...s, failed: s.failed.slice(0, 50), failedCount: s.failed.length },
    here: Object.keys(meetings.importedIds(APP)).length,
  }
}
let lastSignInError = null

// ---------- Signing in ----------
async function getJson(url, init = {}) {
  if (!okUrl(url)) return null
  try {
    const r = await fetch(url, { ...init, headers: { accept: 'application/json', ...(init.headers || {}) }, signal: AbortSignal.timeout(15000) })
    if (!r.ok) return null
    return await r.json()
  } catch { return null }
}
// Where Granola's sign-in is, from its MCP server (cached for the run).
async function discover() {
  const u = new URL(MCP_URL)
  let hint = null
  try {
    const r = await fetch(MCP_URL, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: hello() }), signal: AbortSignal.timeout(15000) })
    hint = /resource_metadata="([^"]+)"/.exec(r.headers.get('www-authenticate') || '')?.[1] || null
    await r.body?.cancel().catch(() => {})
  } catch (e) { throw err(`Granola's MCP server couldn't be reached (${e.cause?.code || e.message}). Check this computer is online, then try again.`, 'network') }
  let resource = null
  for (const at of [hint, `${u.origin}/.well-known/oauth-protected-resource${u.pathname}`, `${u.origin}/.well-known/oauth-protected-resource`].filter(Boolean)) {
    resource = await getJson(at)
    if (resource?.authorization_servers?.length) break
  }
  const issuer = new URL(resource?.authorization_servers?.[0] || u.origin)
  const p = issuer.pathname.replace(/\/$/, '')
  let as = null
  for (const at of [`${issuer.origin}/.well-known/oauth-authorization-server${p}`, `${issuer.origin}/.well-known/openid-configuration${p}`, p ? `${issuer.origin}${p}/.well-known/openid-configuration` : null].filter(Boolean)) {
    as = await getJson(at)
    if (as?.authorization_endpoint && as?.token_endpoint) break
    as = null
  }
  if (!as) throw err('Granola\'s sign-in couldn\'t be found from its MCP server. Try again in a while.', 'discover')
  if (![as.authorization_endpoint, as.token_endpoint, as.registration_endpoint].filter(Boolean).every(okUrl)) throw err('Granola\'s sign-in isn\'t at a secure (https) address, so Bridge AI won\'t use it.', 'discover')
  if (Array.isArray(as.code_challenge_methods_supported) && !as.code_challenge_methods_supported.includes('S256')) throw err('Granola\'s sign-in doesn\'t take the kind of sign-in Bridge AI uses (PKCE with S256).', 'discover')
  return { as, resource: resource?.resource || MCP_URL, scopes: resource?.scopes_supported || null }
}
const hello = () => ({ protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'Bridge AI', version: '1' } })

// The page this computer's browser comes back to, only while a sign-in waits.
function listen(port) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => onBack(req, res).catch(() => { try { res.end() } catch { /* gone */ } }))
    server.on('error', (e) => (e.code === 'EADDRINUSE' && port ? listen(0).then(resolve, reject) : reject(e)))
    server.listen(port || 0, '127.0.0.1', () => resolve(server))
  })
}
const page = (title, text) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="font:16px -apple-system,system-ui,sans-serif;max-width:32em;margin:15vh auto;padding:0 20px;color:#222"><h1 style="font-size:20px">${title}</h1><p>${text}</p></body>`
async function onBack(req, res) {
  const u = new URL(req.url, 'http://127.0.0.1')
  const w = signing
  if (req.method !== 'GET' || u.pathname !== '/callback' || !w) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Not here'); return }
  const said = (code, title, text) => { res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }); res.end(page(title, text)) }
  if (!w.state || u.searchParams.get('state') !== w.state) { said(400, 'This sign-in is out of date', 'Start it again from Bridge AI: Meetings › Bring In From Granola.'); return }
  w.state = null // once only
  if (u.searchParams.get('error')) {
    const why = clip(u.searchParams.get('error_description') || u.searchParams.get('error'), 200)
    finishSignIn(`Granola didn't sign you in: ${why}.`)
    said(200, 'Not signed in', `Granola said: ${why}. You can close this tab and try again from Bridge AI.`)
    return
  }
  try {
    const t = await token(w.as, { grant_type: 'authorization_code', code: u.searchParams.get('code') || '', redirect_uri: w.client.redirect, client_id: w.client.id, code_verifier: w.verifier, resource: w.resource }, w.client)
    await writeKept({ client: w.client, tokens: t, account: null, at: new Date().toISOString() })
    finishSignIn(null)
    said(200, 'Signed in to Granola', 'You can close this tab and go back to Bridge AI, where Bring In is ready.')
    account().catch(() => {})
  } catch (e) {
    finishSignIn(`Granola's sign-in didn't finish: ${e.message}`)
    said(200, 'Not signed in', `${e.message} You can close this tab and try again from Bridge AI.`)
  }
}
function finishSignIn(error) {
  const w = signing
  if (!w) return
  signing = null
  lastSignInError = error
  clearTimeout(w.timer)
  // (No longer listening from now: the page being answered still gets its answer, and the port is
  // free for the next sign-in.)
  w.server.close()
  setTimeout(() => w.server.closeAllConnections?.(), 2000).unref?.()
}
// Tokens from Granola's token endpoint: { access, refresh, expires, scope }.
async function token(as, form, client) {
  const body = new URLSearchParams(Object.entries(form).filter(([, v]) => v != null && v !== ''))
  const headers = { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }
  if (client.secret) headers.authorization = `Basic ${Buffer.from(`${encodeURIComponent(client.id)}:${encodeURIComponent(client.secret)}`).toString('base64')}`
  let r
  try { r = await fetch(as.token_endpoint, { method: 'POST', headers, body, signal: AbortSignal.timeout(20000) }) } catch (e) { throw err(`Granola couldn't be reached (${e.cause?.code || e.message}).`, 'network') }
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.access_token) throw err(clip(j.error_description || j.error || `Granola answered ${r.status}`, 200), r.status === 400 || r.status === 401 ? 'auth' : 'token')
  return { access: j.access_token, refresh: j.refresh_token || form.refresh_token || null, expires: j.expires_in ? Date.now() + Number(j.expires_in) * 1000 : null, scope: j.scope || null }
}
// Bridge AI registered as an app with Granola's sign-in, for this address (registered again when
// the port it comes back to has to change).
async function registered(as, redirect) {
  const k = await readKept()
  if (k.client?.id && k.client.redirect === redirect && k.client.issuer === (as.issuer || as.token_endpoint)) return k.client
  if (!as.registration_endpoint) throw err('Granola\'s sign-in doesn\'t let Bridge AI register itself, so it can\'t sign in this way.', 'register')
  let r
  try {
    r = await fetch(as.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ client_name: 'Bridge AI', redirect_uris: [redirect], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }), signal: AbortSignal.timeout(15000) })
  } catch (e) { throw err(`Granola couldn't be reached (${e.cause?.code || e.message}).`, 'network') }
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.client_id) throw err(`Granola didn't register Bridge AI: ${clip(j.error_description || j.error || r.status, 160)}`, 'register')
  return { id: j.client_id, secret: j.client_secret || null, redirect, port: Number(new URL(redirect).port), issuer: as.issuer || as.token_endpoint }
}
// Sign In: Granola's sign-in opened in the browser on this computer. Resolves with its address
// (the page offers it again, to open or copy, should the browser not have come up).
export async function signIn({ open = true } = {}) {
  if (signing) { if (open) openHere(signing.url); return status() }
  lastSignInError = null
  const { as, resource, scopes } = await discover()
  const k = await readKept()
  const server = await listen(k.client?.port || 0)
  try {
    const redirect = `http://127.0.0.1:${server.address().port}/callback`
    const client = await registered(as, redirect)
    const verifier = b64url(crypto.randomBytes(32))
    const state = b64url(crypto.randomBytes(24))
    const q = new URLSearchParams({ response_type: 'code', client_id: client.id, redirect_uri: redirect, code_challenge: b64url(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256', state, resource, ...(scopes?.length ? { scope: scopes.join(' ') } : {}) })
    const url = `${as.authorization_endpoint}${as.authorization_endpoint.includes('?') ? '&' : '?'}${q}`
    signing = { server, state, verifier, client, as, resource, url, timer: setTimeout(() => finishSignIn('The sign-in waited too long. Start it again.'), WAIT_MS) }
    signing.timer.unref?.()
    if (open) openHere(url)
  } catch (e) { server.close(); throw e }
  return status()
}
export function cancelSignIn() { finishSignIn(null); return status() }
// The browser on this computer (open, explorer.exe, xdg-open), whichever device asked.
function openHere(url) {
  // (Not in a test on Windows, which has no stand-in for it: there the test follows the address.)
  if (IS_WIN && process.env.BRIDGE_FIX_DRYRUN) return
  const [bin, args] = IS_MAC ? ['open', [url]] : IS_WIN ? ['explorer.exe', [url]] : ['xdg-open', [url]]
  execFile(bin, args, { timeout: 15000 }, () => {})
}
export async function signOut() {
  if (job) job.stop = true
  finishSignIn(null)
  lastSignInError = null
  const k = await readKept()
  // (The app's registration is kept, so the next sign-in needn't register again.)
  if (k.client) await writeKept({ client: k.client }); else { fs.rmSync(SIGNIN, { force: true }); kept = {} }
  return status()
}

// ---------- Talking to Granola's MCP server ----------
// A session: initialize, then its tools, with the access token (refreshed once when it's turned down).
async function refresh() {
  const k = await readKept()
  if (!k.tokens?.refresh || !k.client) throw err('Your Granola sign-in has ended. Sign in again, then Bring In carries on from where it stopped.', 'auth')
  const { as, resource } = await discover()
  try {
    const t = await token(as, { grant_type: 'refresh_token', refresh_token: k.tokens.refresh, client_id: k.client.id, resource }, k.client)
    await writeKept({ ...k, tokens: t })
    return t.access
  } catch (e) {
    if (e.code === 'network') throw e
    await writeKept({ client: k.client })
    throw err('Your Granola sign-in has ended. Sign in again, then Bring In carries on from where it stopped.', 'auth')
  }
}
const limitLike = (s) => /rate.?limit|too many requests|limit (was |has been )?reached|quota|try again (later|in)/i.test(String(s || ''))
const planLike = (s) => /paid plan|upgrade|not available on (your|the current) plan|plan (doesn'?t|does not)|requires? .*plan|transcript_unavailable|unavailable on/i.test(String(s || ''))
class Session {
  constructor() { this.n = 0; this.id = null; this.tools = new Map(); this.lastAt = 0 }
  async start() {
    const k = await readKept()
    if (!k.tokens?.access) throw err('Sign in to Granola first.', 'auth')
    this.token = k.tokens.access
    if (k.tokens.expires && k.tokens.expires < Date.now() + 60_000 && k.tokens.refresh) this.token = await refresh()
    let r
    try { r = await this.rpc('initialize', hello()) } catch (e) {
      if (e.code !== 'auth') throw e
      this.token = await refresh()
      this.id = null
      r = await this.rpc('initialize', hello())
    }
    this.version = r?.protocolVersion || PROTOCOL
    await this.rpc('notifications/initialized', null, { notify: true })
    let cursor
    for (let page = 0; page < 10; page++) {
      const t = await this.rpc('tools/list', cursor ? { cursor } : {})
      for (const x of t?.tools || []) if (x?.name) this.tools.set(String(x.name), x)
      cursor = t?.nextCursor
      if (!cursor) break
    }
    return this
  }
  async hello() {
    const r = await this.rpc('initialize', hello())
    this.version = r?.protocolVersion || PROTOCOL
    await this.rpc('notifications/initialized', null, { notify: true })
  }
  has(name) { return this.tools.has(name) }
  // What a tool takes: only the arguments its schema names, when it names them.
  fit(name, args) {
    const props = this.tools.get(name)?.inputSchema?.properties
    if (!props || typeof props !== 'object') return args
    return Object.fromEntries(Object.entries(args).filter(([k, v]) => k in props && v != null))
  }
  async rpc(method, params, { notify = false } = {}) {
    const wait = this.lastAt + PACE_MS - Date.now()
    if (wait > 0) await sleep(wait)
    this.lastAt = Date.now()
    const body = notify ? { jsonrpc: '2.0', method } : { jsonrpc: '2.0', id: ++this.n, method, params: params || {} }
    let r
    try {
      r = await fetch(MCP_URL, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${this.token}`, ...(this.id ? { 'mcp-session-id': this.id } : {}), ...(this.version ? { 'mcp-protocol-version': this.version } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(CALL_MS) })
    } catch (e) { throw err(`Granola couldn't be reached (${e.cause?.code || (e.name === 'TimeoutError' ? 'it didn\'t answer in time' : e.message)}).`, 'network') }
    this.id = r.headers.get('mcp-session-id') || this.id
    if (r.status === 401 || r.status === 403) { await r.body?.cancel().catch(() => {}); throw err('Granola turned the sign-in down.', 'auth') }
    if (r.status === 429) { await r.body?.cancel().catch(() => {}); throw err('Granola asked for fewer requests for now.', 'limit', { retryAfter: Number(r.headers.get('retry-after')) || null }) }
    if (!r.ok && r.status !== 202) { await r.body?.cancel().catch(() => {}); throw err(`Granola answered ${r.status}.`, r.status >= 500 ? 'network' : 'mcp') }
    if (notify) { await r.body?.cancel().catch(() => {}); return null }
    const text = await r.text()
    const msgs = /event-stream/.test(r.headers.get('content-type') || '') ? events(text) : [(() => { try { return JSON.parse(text) } catch { return null } })()]
    const m = msgs.find((x) => x && x.id === body.id)
    if (!m) throw err('Granola sent back nothing Bridge AI could read.', 'mcp')
    if (m.error) throw err(clip(m.error.message || 'Granola said no', 300), limitLike(m.error.message) ? 'limit' : 'mcp')
    return m.result
  }
  async call(name, args) {
    for (let tries = 0; ; tries++) {
      let r
      try { r = await this.rpc('tools/call', { name, arguments: this.fit(name, args) }) } catch (e) {
        // (Turned down: the token refreshed, and a session of its own begun with it.)
        if (e.code === 'auth' && tries === 0) { this.token = await refresh(); this.id = null; await this.hello(); continue }
        // A limit that lifts soon is waited out; a longer one is said.
        if (e.code === 'limit' && tries < 3 && e.retryAfter && e.retryAfter <= WAIT_LIMIT_S) { await sleep(e.retryAfter * 1000); continue }
        throw e
      }
      if (r?.isError) {
        const said = textOf(r)
        throw err(clip(said || `Granola's ${name} said no`, 300), limitLike(said) ? 'limit' : planLike(said) ? 'plan' : 'tool')
      }
      return r
    }
  }
}
// Server-sent events: each event's data lines, as one message.
function events(text) {
  return String(text).split(/\r?\n\r?\n/).map((ev) => ev.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n')).filter(Boolean).map((d) => { try { return JSON.parse(d) } catch { return null } })
}

// ---------- Reading what Granola sends ----------
// Its tools answer in text (and may say the same as structured content): JSON, or tags around
// each meeting (<meeting id="…" title="…" date="…">…</meeting>). Both are read; what can't be read
// is said as that meeting having failed, never guessed at.
const textOf = (r) => (r?.content || []).filter((c) => c?.type === 'text').map((c) => c.text).join('\n')
const unxml = (s) => String(s ?? '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, '\'').replace(/&amp;/g, '&')
const tryJson = (s) => { const t = String(s || '').trim(); if (!/^[[{]/.test(t)) return null; try { return JSON.parse(t) } catch { return null } }
function dataOf(r) {
  if (r?.structuredContent && typeof r.structuredContent === 'object') return r.structuredContent
  return tryJson(textOf(r))
}
const pick = (o, ...ks) => { for (const k of ks) { const v = k.split('.').reduce((x, y) => (x == null ? x : x[y]), o); if (v != null && v !== '') return v } return null }
const attrsOf = (s) => Object.fromEntries([...String(s).matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map((m) => [m[1], unxml(m[2])]))
const inner = (body, ...tags) => { for (const t of tags) { const m = new RegExp(`<${t}\\b[^>]*>([\\s\\S]*?)</${t}>`, 'i').exec(body); if (m) return unxml(m[1]).trim() } return null }
// People, as names: "Dana Whit <dana@example.org>", { name, email }, "Sam (note creator)".
function people(v) {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\n|,(?![^<]*>)|;/) : []
  return [...new Set(list.map((p) => {
    if (p && typeof p === 'object') return clip(p.name || p.display_name || p.full_name || p.email || '', 80)
    const s = String(p).replace(/\((note creator|organi[sz]er|you|host)\)/ig, '').trim()
    const name = s.replace(/<[^>]*>/g, '').replace(/^[-*•]\s*/, '').trim()
    return clip(name || (/<([^>]+)>/.exec(s)?.[1] || ''), 80)
  }).filter(Boolean))].slice(0, 50)
}
const dateOf = (v) => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : null }
// One meeting, from JSON or from a tag's attributes and what's inside it.
function meetingOf(x, body = null) {
  if (body == null) {
    return {
      id: String(pick(x, 'id', 'meeting_id', 'note_id', 'document_id') ?? ''),
      title: clip(pick(x, 'title', 'name') || '', 200),
      date: dateOf(pick(x, 'date', 'start', 'start_time', 'started_at', 'meeting_start', 'calendar_event.start', 'created_at')),
      end: dateOf(pick(x, 'end', 'end_time', 'ended_at', 'meeting_end', 'calendar_event.end')),
      attendees: people(pick(x, 'attendees', 'participants', 'known_participants', 'people') || []),
      notes: String(pick(x, 'private_notes', 'my_notes', 'notes_markdown', 'notes') || ''),
      summary: String(pick(x, 'summary', 'enhanced_notes', 'ai_notes', 'summary_markdown', 'summarized_notes') || ''),
      url: pick(x, 'url', 'note_url', 'link', 'web_url'),
    }
  }
  const a = attrsOf(x)
  return {
    id: String(a.id || a.meeting_id || a.note_id || ''),
    title: clip(a.title || a.name || inner(body, 'title') || '', 200),
    date: dateOf(a.date || a.start || a.start_time || inner(body, 'date', 'start')),
    end: dateOf(a.end || a.end_time || inner(body, 'end')),
    attendees: people(inner(body, 'known_participants', 'participants', 'attendees') || ''),
    notes: inner(body, 'private_notes', 'my_notes', 'notes') || '',
    summary: inner(body, 'summary', 'enhanced_notes', 'ai_notes', 'summarized_notes') || '',
    url: a.url || a.note_url || inner(body, 'url', 'note_url'),
  }
}
// A page of meetings: { meetings, next }.
export function readList(r) {
  const d = dataOf(r)
  if (d) {
    const arr = Array.isArray(d) ? d : pick(d, 'meetings', 'notes', 'documents', 'results', 'items', 'data') || []
    const next = Array.isArray(d) ? null : pick(d, 'next_cursor', 'nextCursor', 'cursor_next', 'pagination.next_cursor')
    return { meetings: (Array.isArray(arr) ? arr : []).map((x) => meetingOf(x)).filter((m) => m.id), next: next ? String(next) : null }
  }
  const text = textOf(r)
  const meetingsIn = [...text.matchAll(/<meeting\b([^>]*?)(?:\/>|>([\s\S]*?)<\/meeting>)/gi)].map((m) => meetingOf(m[1], m[2] || '')).filter((m) => m.id)
  const next = /next_cursor\s*[=:]\s*"?([^"\s<>,}]+)/i.exec(text)?.[1] || inner(text, 'next_cursor') || null
  return { meetings: meetingsIn, next: next && !/^(null|none|undefined)$/i.test(next) ? next : null }
}
// get_meetings' answer: id -> meeting.
export const readMeetings = (r) => new Map(readList(r).meetings.map((m) => [m.id, m]))
// A piece of a transcript: { lines: [{ who, me, t0, text }], next } (next: the offset to ask from).
const clockSecs = (s) => { const p = String(s).split(':').map(Number); return p.some((n) => !Number.isFinite(n)) ? null : p.reduce((a, n) => a * 60 + n, 0) }
export function readTranscript(r, me = '') {
  const d = dataOf(r)
  const mine = (who) => /^(me|you|microphone|mic)$/i.test(String(who || '').trim()) || (!!me && String(who || '').trim().toLowerCase() === me.toLowerCase())
  let lines = []
  let next = null
  if (d && typeof d === 'object') {
    const arr = Array.isArray(d) ? d : pick(d, 'segments', 'utterances', 'entries', 'transcript', 'lines')
    next = Array.isArray(d) ? null : pick(d, 'next_offset', 'nextOffset')
    const more = Array.isArray(d) ? false : pick(d, 'truncated', 'has_more')
    if (more === false) next = null
    if (Array.isArray(arr)) {
      lines = arr.map((x) => {
        const who = clip(pick(x, 'speaker', 'speaker_name', 'who', 'name', 'source') || '', 80)
        const t = pick(x, 'start', 'start_time', 'start_seconds', 't0', 'timestamp')
        return { who, me: mine(who) || x.source === 'microphone', t0: typeof t === 'number' ? t : clockSecs(t) ?? dateSecs(t), text: String(pick(x, 'text', 'content') || '').trim() }
      }).filter((l) => l.text)
      return { lines, next: next != null ? String(next) : null }
    }
    if (typeof arr === 'string') return { lines: linesOf(arr, mine), next: next != null ? String(next) : null }
  }
  const text = textOf(r)
  const a = attrsOf(/<transcript\b([^>]*)>/i.exec(text)?.[1] || '')
  next = a.next_offset || /next_offset\s*[=:]\s*"?(\d+)/i.exec(text)?.[1] || null
  if (/^(false)$/i.test(a.truncated || '')) next = null
  return { lines: linesOf(inner(text, 'transcript') ?? text.replace(/<\/?[\w_]+\b[^>]*>/g, ''), mine), next }
}
let dayZero = null // (a transcript's clock times, as seconds from its first)
const dateSecs = (t) => { const x = Date.parse(t); if (!Number.isFinite(x)) return null; dayZero ??= x; return (x - dayZero) / 1000 }
// "[00:01:23] Dana: …", "Me: …", "**Dana** (01:23): …": each a line.
function linesOf(text, mine) {
  const out = []
  for (const raw of String(text).split(/\r?\n/)) {
    const s = raw.trim().replace(/^[-*•]\s+/, '')
    if (!s || /^(next_offset|truncated|total_chars)\b/i.test(s)) continue
    let t = null
    const s1 = s.replace(/^\[?\(?(\d{1,2}:\d{2}(?::\d{2})?)\)?\]?\s*[-–]?\s*/, (all, c) => { t = clockSecs(c); return '' })
    const m = /^\**([^:*]{1,60}?)\**\s*(?:\((\d{1,2}:\d{2}(?::\d{2})?)\))?\s*:\s+(.+)$/.exec(s1)
    if (m) out.push({ who: clip(m[1], 80), me: mine(m[1]), t0: t ?? (m[2] ? clockSecs(m[2]) : null), text: m[3].trim() })
    else if (out.length) out[out.length - 1].text += ` ${s1}`
    else out.push({ who: '', me: false, t0: t, text: s1 })
  }
  return out
}
// Times for each line: as said, or from the words before it (two and a half a second).
function timed(lines) {
  let at = 0
  return lines.map((l, i) => {
    const t0 = Number.isFinite(l.t0) && l.t0 >= at - 1 ? l.t0 : at
    const words = String(l.text).split(/\s+/).length
    const nextT = lines[i + 1]?.t0
    const t1 = Number.isFinite(nextT) && nextT > t0 ? Math.min(nextT, t0 + words / 1.5 + 2) : t0 + Math.max(1, words / 2.5)
    at = t1
    return { ...l, t0, t1 }
  })
}

// ---------- Bring In ----------
const today = () => new Date(Date.now() + 864e5).toISOString().slice(0, 10)
async function everyMeeting(s) {
  const all = new Map()
  const tool = s.has('list_meetings') ? 'list_meetings' : s.has('search_meetings') ? 'search_meetings' : null
  if (!tool) throw err('Granola\'s MCP server didn\'t offer a way to list your meetings.', 'mcp')
  const custom = (s.tools.get(tool)?.inputSchema?.properties?.time_range?.enum || []).includes('custom')
  let cursor = null
  for (let page = 0; page < 500; page++) {
    if (job?.stop) break
    const r = readList(await s.call(tool, { ...(custom ? { time_range: 'custom' } : {}), from_date: '2000-01-01', to_date: today(), limit: 100, ...(cursor ? { cursor } : {}) }))
    for (const m of r.meetings) if (!all.has(m.id)) all.set(m.id, m)
    setState({ found: all.size })
    if (!r.next || r.next === cursor || !r.meetings.length) break
    cursor = r.next
  }
  return [...all.values()]
}
async function transcriptOf(s, id) {
  const out = []
  let offset = null
  dayZero = null
  for (let page = 0; page < 40; page++) {
    const r = readTranscript(await s.call('get_meeting_transcript', { meeting_id: id, include_timestamps: true, ...(offset != null ? { offset: Number(offset) || offset } : {}) }), String(cfg.name || '').trim())
    out.push(...r.lines)
    if (r.next == null || r.next === offset || !r.lines.length) break
    offset = r.next
  }
  return timed(out)
}
// Bring In: every meeting not here yet, as it goes; a run already going is left to go on.
export async function bringIn() {
  if (job) return status()
  const k = await readKept()
  if (!k.tokens?.access) throw err('Sign in to Granola first.', 'auth', { status: 400 })
  job = { stop: false }
  st = { ...blank(), state: 'listing', startedAt: new Date().toISOString() }
  saveState()
  run(job).catch((e) => {
    const why = e.code === 'auth' ? 'auth' : e.code === 'limit' ? 'limit' : e.code === 'network' ? 'network' : 'error'
    const s = readState()
    const so = s.done ? ` ${s.done} brought in before it stopped; Bring In again carries on from there.` : ' Bring In again carries on from there.'
    const said = why === 'limit' ? `Granola's limit on requests was reached for now (its free plan reads 10 meetings' notes an hour).${so}`
      : why === 'auth' ? `${e.message}` : `${e.message}${so}`
    setState({ state: why === 'limit' ? 'stopped' : 'failed', endedAt: new Date().toISOString(), why, error: said, at: null })
    console.log(`Bring In From Granola stopped (${why}): ${e.message}`)
  }).finally(() => { job = null })
  return status()
}
export function stopBringIn() { if (job) job.stop = true; return status() }
async function run(me) {
  const s = await new Session().start()
  const all = await everyMeeting(s)
  if (me.stop) { setState({ state: 'stopped', endedAt: new Date().toISOString(), why: 'you', error: null }); return }
  const here = meetings.importedIds(APP)
  const todo = all.filter((m) => !here[m.id]).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))
  setState({ state: 'bringing', found: all.length, skipped: all.length - todo.length })
  let transcripts = s.has('get_meeting_transcript')
  for (let i = 0; i < todo.length; i += BATCH) {
    if (me.stop) { setState({ state: 'stopped', endedAt: new Date().toISOString(), why: 'you', error: null, at: null }); return }
    const batch = todo.slice(i, i + BATCH)
    const got = readMeetings(await s.call('get_meetings', { meeting_ids: batch.map((m) => m.id) }))
    for (const x of batch) {
      if (me.stop) break
      const d = got.get(x.id)
      if (!d) { setState({ failed: [...readState().failed, { id: x.id, title: x.title || null, why: 'Granola didn\'t send it.' }] }); continue }
      // (The same meeting twice in Granola's list: once.)
      if (here[x.id]) { setState({ skipped: readState().skipped + 1 }); continue }
      setState({ at: d.title || x.title || null })
      let lines = []
      if (transcripts) {
        try {
          lines = await transcriptOf(s, x.id)
          const t = readState().transcripts
          setState({ transcripts: { ...t, got: t.got + (lines.length ? 1 : 0), none: t.none + (lines.length ? 0 : 1) } })
        } catch (e) {
          if (e.code === 'auth' || e.code === 'limit' || e.code === 'network') throw e
          const t = readState().transcripts
          // Not on this plan: asked no more, and said once.
          if (e.code === 'plan') transcripts = false
          setState({ transcripts: { got: t.got, none: t.none + 1, why: e.code === 'plan' ? 'Granola gives transcripts through MCP on its paid plans, so these came without them.' : t.why || clip(e.message, 200) } })
        }
      } else { const t = readState().transcripts; setState({ transcripts: { ...t, none: t.none + 1, why: t.why || 'Granola\'s MCP server didn\'t offer transcripts.' } }) }
      try {
        here[x.id] = meetings.fromImport({ app: APP, ref: x.id, url: d.url || x.url, title: d.title || x.title, start: d.date || x.date, end: d.end || x.end, attendees: d.attendees.length ? d.attendees : x.attendees, notes: d.notes, summary: d.summary, lines }).id
        setState({ done: readState().done + 1 })
      } catch (e) { setState({ failed: [...readState().failed, { id: x.id, title: d.title || x.title || null, why: clip(e.message, 200) }] }) }
    }
  }
  setState({ state: me.stop ? 'stopped' : 'done', endedAt: new Date().toISOString(), why: me.stop ? 'you' : null, error: null, at: null })
}

// Who's signed in, as Granola says (get_account_info), for the page: { email, workspace }.
async function account() {
  const s = await new Session().start()
  if (!s.has('get_account_info')) return null
  const r = await s.call('get_account_info', {})
  const d = dataOf(r)
  const text = textOf(r)
  const email = clip(pick(d || {}, 'email', 'account.email', 'user.email') || /[\w.+-]+@[\w-]+(\.[\w-]+)+/.exec(text)?.[0] || '', 200) || null
  const workspace = clip(pick(d || {}, 'active_workspace.name', 'workspace.name', 'active_workspace', 'workspace') || /active[_ ]workspace\W+([^\n<"]+)/i.exec(text)?.[1] || '', 120) || null
  const k = await readKept()
  if (k.tokens) await writeKept({ ...k, account: { email, workspace: typeof workspace === 'string' ? workspace : null } })
  return { email, workspace }
}
