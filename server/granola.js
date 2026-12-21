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
// its own, only while it waits, only with the sign-in's own state, and Granola's own iss where it says
// it sends one, RFC 9207), which gets the tokens. They're kept sealed (AES-256-GCM) with the key the
// app keeps in the Keychain (signstore.js seal: Electron's safeStorage, or a key file of its own for a
// server started another way), never in plain text, never sent to a page, a model or anywhere but
// Granola. Sign Out revokes them at Granola (RFC 7009) and forgets them.
// What's found is checked before it's used: every address is https on Granola's own domain
// (granola.ai and what's under it), the protected resource is the MCP server itself (RFC 9728 §3.3),
// and the sign-in's metadata is its issuer's own (RFC 8414 §3.3). It's kept with the app's
// registration as it was then, and a refresh, a revoke and the next sign-in use only that: a 401's
// hint is never followed again, so a server answering in Granola's place later can't send a refresh
// token anywhere else. Nothing that carries a token or a code follows a redirect.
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
// real one); only then may its addresses be another host's, or this computer's own over http.
// BRIDGE_GRANOLA_PACE_MS: the least time between two calls.
import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { DATA, IS_MAC, IS_WIN, writeFileAtomic } from './paths.js'
import { seal, open as unseal } from './signstore.js'
import * as meetings from './meetings.js'
import * as failures from './failures.js'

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
// Another MCP server in Granola's place (the tests' stand-in): only then is another host allowed.
const STAND_IN = !!process.env.BRIDGE_GRANOLA_MCP
const GRANOLA = /(^|\.)granola\.ai$/i
// An address the sign-in may use: https on Granola's own domain; with a stand-in, any https host, or
// this computer's own over http. Never one with a name and password in it.
export function okUrl(u) {
  let x
  try { x = new URL(u) } catch { return false }
  if (x.username || x.password) return false
  if (x.protocol === 'https:') return STAND_IN || GRANOLA.test(x.hostname)
  return STAND_IN && x.protocol === 'http:' && /^(127\.0\.0\.1|localhost|\[::1\])$/.test(x.hostname)
}
const sameUrl = (a, b) => String(a || '').replace(/\/+$/, '') === String(b || '').replace(/\/+$/, '')
// A response's body, read only up to n bytes: past that it's refused (code 'big'), not read on.
const MAX_BODY = 8 * 1024 * 1024
async function readCapped(r, n = MAX_BODY) {
  const reader = r.body?.getReader()
  if (!reader) return ''
  const parts = []
  let got = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    got += value.byteLength
    if (got > n) { await reader.cancel().catch(() => {}); throw err(`Granola sent back more than Bridge AI reads at once (${Math.round(n / 1024 / 1024)} MB).`, 'big') }
    parts.push(value)
  }
  return Buffer.concat(parts.map((x) => Buffer.from(x.buffer, x.byteOffset, x.byteLength))).toString('utf8')
}
const jsonOf = async (r, n = 1024 * 1024) => { try { return JSON.parse(await readCapped(r, n)) } catch { return null } }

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
const blank = () => ({ state: 'idle', startedAt: null, endedAt: null, found: 0, done: 0, skipped: 0, failed: [], failedN: 0, transcripts: { got: 0, none: 0, why: null }, at: null, error: null, why: null })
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
    import: { ...s, failed: s.failed.slice(0, 50), failedCount: s.failedN ?? s.failed.length },
    here: Object.keys(meetings.importedIds(APP)).length,
  }
}
let lastSignInError = null

// ---------- Signing in ----------
// Metadata (RFC 9728, RFC 8414): JSON from an address the sign-in may use, with no redirect.
async function getJson(url) {
  if (!okUrl(url)) return null
  try {
    const r = await fetch(url, { headers: { accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15000) })
    if (!r.ok) { await r.body?.cancel().catch(() => {}); return null }
    return await jsonOf(r)
  } catch { return null }
}
const pickAs = (as) => ({ issuer: as.issuer, authorization_endpoint: as.authorization_endpoint, token_endpoint: as.token_endpoint, registration_endpoint: as.registration_endpoint || null, revocation_endpoint: as.revocation_endpoint || null, iss: as.authorization_response_iss_parameter_supported === true, scopes: Array.isArray(as.scopes_supported) ? as.scopes_supported.map(String).slice(0, 20) : null })
// Where Granola's sign-in is, found from its MCP server, for a sign-in only (a refresh uses what was
// kept: kept.client.as). The 401's hint is taken only on the MCP server's own origin; the protected
// resource must be the MCP server itself and the sign-in's metadata its issuer's own.
async function discover() {
  const u = new URL(MCP_URL)
  if (!okUrl(MCP_URL)) throw err('Granola\'s MCP server isn\'t at Granola\'s own secure address, so Bridge AI won\'t sign in there.', 'discover')
  let hint = null
  try {
    const r = await fetch(MCP_URL, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: hello() }), redirect: 'error', signal: AbortSignal.timeout(15000) })
    hint = /resource_metadata="([^"]+)"/.exec(r.headers.get('www-authenticate') || '')?.[1] || null
    await r.body?.cancel().catch(() => {})
  } catch (e) { throw err(`Granola's MCP server couldn't be reached (${e.cause?.code || e.message}). Check this computer is online, then try again.`, 'network') }
  try { if (hint && new URL(hint).origin !== u.origin) hint = null } catch { hint = null }
  let resource = null
  for (const at of [hint, `${u.origin}/.well-known/oauth-protected-resource${u.pathname}`, `${u.origin}/.well-known/oauth-protected-resource`].filter(Boolean)) {
    const j = await getJson(at)
    if (j?.authorization_servers?.length && sameUrl(j.resource, MCP_URL)) { resource = j; break }
  }
  if (!resource) throw err('Granola\'s MCP server didn\'t say where its sign-in is, for itself. Try again in a while.', 'discover')
  const issuer = String(resource.authorization_servers[0] || '')
  if (!okUrl(issuer)) throw err('Granola\'s sign-in isn\'t at Granola\'s own secure address, so Bridge AI won\'t use it.', 'discover')
  const iu = new URL(issuer)
  const p = iu.pathname.replace(/\/$/, '')
  let as = null
  for (const at of [`${iu.origin}/.well-known/oauth-authorization-server${p}`, `${iu.origin}/.well-known/openid-configuration${p}`, p ? `${iu.origin}${p}/.well-known/openid-configuration` : null].filter(Boolean)) {
    const j = await getJson(at)
    // (Its own: the issuer it says is the one it was asked for, RFC 8414 §3.3.)
    if (j?.authorization_endpoint && j?.token_endpoint && sameUrl(j.issuer, issuer)) { as = j; break }
  }
  if (!as) throw err('Granola\'s sign-in couldn\'t be found from its MCP server. Try again in a while.', 'discover')
  if (![as.authorization_endpoint, as.token_endpoint, as.registration_endpoint, as.revocation_endpoint].filter(Boolean).every(okUrl)) throw err('Granola\'s sign-in isn\'t at Granola\'s own secure address, so Bridge AI won\'t use it.', 'discover')
  if (Array.isArray(as.code_challenge_methods_supported) && !as.code_challenge_methods_supported.includes('S256')) throw err('Granola\'s sign-in doesn\'t take the kind of sign-in Bridge AI uses (PKCE with S256).', 'discover')
  return { as: pickAs(as), resource: MCP_URL.replace(/\/+$/, ''), scopes: Array.isArray(resource.scopes_supported) ? resource.scopes_supported.map(String).slice(0, 20) : null }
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
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[c])
// Its words escaped, and the page allowed nothing but its own style (no script, no picture, no form).
const page = (title, text) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><body style="font:16px -apple-system,system-ui,sans-serif;max-width:32em;margin:15vh auto;padding:0 20px;color:#222"><h1 style="font-size:20px">${esc(title)}</h1><p>${esc(text)}</p></body>`
const PAGE_HEADERS = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", 'x-content-type-options': 'nosniff' }
async function onBack(req, res) {
  const u = new URL(req.url, 'http://127.0.0.1')
  const w = signing
  if (req.method !== 'GET' || u.pathname !== '/callback' || !w) { res.writeHead(404, { 'content-type': 'text/plain', 'x-content-type-options': 'nosniff' }); res.end('Not here'); return }
  const said = (code, title, text) => { res.writeHead(code, PAGE_HEADERS); res.end(page(title, text)) }
  if (!w.state || u.searchParams.get('state') !== w.state) { said(400, 'This sign-in is out of date', 'Start it again from Bridge AI: Meetings › Bring In From Granola.'); return }
  // From Granola's own sign-in: its iss, where it says it sends one, is its issuer (RFC 9207).
  const iss = u.searchParams.get('iss')
  if ((iss != null || w.as.iss) && !sameUrl(iss, w.as.issuer)) {
    w.state = null
    finishSignIn('The sign-in came back from somewhere other than Granola, so it was refused. Start it again.')
    said(400, 'Not signed in', 'The sign-in came back from somewhere other than Granola, so Bridge AI refused it. You can close this tab and try again from Bridge AI.')
    return
  }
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
// A form posted to one of the sign-in's endpoints, with no redirect followed: [response, its JSON].
async function post(url, body, headers = {}) {
  if (!okUrl(url)) throw err('Granola\'s sign-in isn\'t at Granola\'s own secure address, so Bridge AI won\'t use it.', 'discover')
  let r
  try { r = await fetch(url, { method: 'POST', headers: { accept: 'application/json', ...headers }, body, redirect: 'error', signal: AbortSignal.timeout(20000) }) } catch (e) { throw err(`Granola couldn't be reached (${e.cause?.code || e.message}).`, 'network') }
  return [r, (await jsonOf(r)) || {}]
}
const clientAuth = (client) => (client.secret ? { authorization: `Basic ${Buffer.from(`${encodeURIComponent(client.id)}:${encodeURIComponent(client.secret)}`).toString('base64')}` } : {})
const formOf = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== ''))
// Tokens from Granola's token endpoint: { access, refresh, expires, scope }.
async function token(as, form, client) {
  const [r, j] = await post(as.token_endpoint, formOf(form), { 'content-type': 'application/x-www-form-urlencoded', ...clientAuth(client) })
  if (!r.ok || typeof j.access_token !== 'string' || !j.access_token) throw err(clip(j.error_description || j.error || `Granola answered ${r.status}`, 200), r.status === 400 || r.status === 401 ? 'auth' : 'token')
  return { access: j.access_token, refresh: typeof j.refresh_token === 'string' ? j.refresh_token : form.refresh_token || null, expires: Number(j.expires_in) > 0 ? Date.now() + Number(j.expires_in) * 1000 : null, scope: typeof j.scope === 'string' ? j.scope.slice(0, 500) : null }
}
// Bridge AI registered as an app with Granola's sign-in, for this address (registered again when
// the port it comes back to has to change, or the sign-in is another's). Kept with it: the sign-in's
// metadata and the resource, as found then (client.as, client.resource).
async function registered(as, resource, redirect) {
  const k = await readKept()
  if (k.client?.id && k.client.redirect === redirect && k.client.as && sameUrl(k.client.as.issuer, as.issuer)) return { ...k.client, as, resource }
  if (!as.registration_endpoint) throw err('Granola\'s sign-in doesn\'t let Bridge AI register itself, so it can\'t sign in this way.', 'register')
  const [r, j] = await post(as.registration_endpoint, JSON.stringify({ client_name: 'Bridge AI', redirect_uris: [redirect], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }), { 'content-type': 'application/json' })
  if (!r.ok || typeof j.client_id !== 'string' || !j.client_id) throw err(`Granola didn't register Bridge AI: ${clip(j.error_description || j.error || r.status, 160)}`, 'register')
  return { id: j.client_id.slice(0, 500), secret: typeof j.client_secret === 'string' ? j.client_secret : null, redirect, port: Number(new URL(redirect).port), as, resource }
}
// Sign In: Granola's sign-in opened in the browser on this computer. Resolves with how it stands
// (the page offers it again, should the browser not have come up). Two at once share one: one page
// listened on, never one left over.
let starting = null
export function signIn({ open = true } = {}) {
  if (signing) { if (open) openHere(signing.url); return status() }
  starting ||= begin({ open }).finally(() => { starting = null })
  return starting
}
async function begin({ open }) {
  lastSignInError = null
  const { as, resource, scopes } = await discover()
  const k = await readKept()
  const server = await listen(k.client?.port || 0)
  try {
    const redirect = `http://127.0.0.1:${server.address().port}/callback`
    const client = await registered(as, resource, redirect)
    const verifier = b64url(crypto.randomBytes(32))
    const state = b64url(crypto.randomBytes(24))
    // The MCP server's scopes, and offline_access where the sign-in has it, for a refresh token.
    const scope = [...new Set([...(scopes || []), ...(as.scopes?.includes('offline_access') ? ['offline_access'] : [])])].join(' ')
    const q = new URLSearchParams({ response_type: 'code', client_id: client.id, redirect_uri: redirect, code_challenge: b64url(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256', state, resource, ...(scope ? { scope } : {}) })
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
// Sign Out: the tokens revoked at Granola where its sign-in has a way to (RFC 7009), and forgotten
// here either way (the app's registration is kept, so the next sign-in needn't register again).
export async function signOut() {
  if (job) job.stop = true
  finishSignIn(null)
  lastSignInError = null
  const k = await readKept()
  const at = k.client?.as?.revocation_endpoint
  if (at && k.tokens) {
    for (const [tok, hint] of [[k.tokens.refresh, 'refresh_token'], [k.tokens.access, 'access_token']]) {
      if (tok) await post(at, formOf({ token: tok, token_type_hint: hint, client_id: k.client.id }), { 'content-type': 'application/x-www-form-urlencoded', ...clientAuth(k.client) }).catch(() => null)
    }
  }
  if (k.client) await writeKept({ client: k.client }); else { fs.rmSync(SIGNIN, { force: true }); kept = {} }
  return status()
}

// ---------- Talking to Granola's MCP server ----------
// A session: initialize, then its tools, with the access token (refreshed once when it's turned down,
// at the token endpoint kept from the sign-in: nothing is looked up again for it).
const ENDED = 'Your Granola sign-in has ended. Sign in again, then Bring In carries on from where it stopped.'
async function refresh() {
  const k = await readKept()
  if (!k.tokens?.refresh || !k.client?.as?.token_endpoint) { if (k.client) await writeKept({ client: k.client }); throw err(ENDED, 'auth') }
  try {
    const t = await token(k.client.as, { grant_type: 'refresh_token', refresh_token: k.tokens.refresh, client_id: k.client.id, resource: k.client.resource || MCP_URL }, k.client)
    await writeKept({ ...k, tokens: t })
    return t.access
  } catch (e) {
    if (e.code === 'network') throw e
    await writeKept({ client: k.client })
    throw err(ENDED, 'auth')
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
      r = await fetch(MCP_URL, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${this.token}`, ...(this.id ? { 'mcp-session-id': this.id } : {}), ...(this.version ? { 'mcp-protocol-version': this.version } : {}) }, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(CALL_MS) })
    } catch (e) { throw err(`Granola couldn't be reached (${e.cause?.code || (e.name === 'TimeoutError' ? 'it didn\'t answer in time' : e.message)}).`, 'network') }
    this.id = r.headers.get('mcp-session-id') || this.id
    if (r.status === 401 || r.status === 403) { await r.body?.cancel().catch(() => {}); throw err('Granola turned the sign-in down. Sign in again, then Bring In carries on from where it stopped.', 'auth') }
    if (r.status === 429) { await r.body?.cancel().catch(() => {}); throw err('Granola asked for fewer requests for now.', 'limit', { retryAfter: Number(r.headers.get('retry-after')) || null }) }
    if (!r.ok && r.status !== 202) { await r.body?.cancel().catch(() => {}); throw err(`Granola answered ${r.status}.`, r.status >= 500 ? 'network' : 'mcp') }
    if (notify) { await r.body?.cancel().catch(() => {}); return null }
    const text = await readCapped(r)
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
// What's read of what Granola sends is bounded, so nothing it sends can hold Bridge AI up: a response
// at most MAX_BODY (readCapped), the people on one meeting from their first PEOPLE_CHARS, your notes and
// Granola's at most NOTE_CHARS each, a list at most MAX_MEETINGS meetings, a transcript MAX_LINES lines.
const PEOPLE_CHARS = 20_000
const NOTE_CHARS = 1_500_000
const MAX_MEETINGS = 20_000
const MAX_LINES = 20_000
const MAX_FAILED = 500 // the failures named (all are counted)
const tryJson = (s) => { const t = String(s || '').trim(); if (!/^[[{]/.test(t)) return null; try { return JSON.parse(t) } catch { return null } }
function dataOf(r) {
  if (r?.structuredContent && typeof r.structuredContent === 'object') return r.structuredContent
  return tryJson(textOf(r))
}
const pick = (o, ...ks) => { for (const k of ks) { const v = k.split('.').reduce((x, y) => (x == null ? x : x[y]), o); if (v != null && v !== '') return v } return null }
// (A name is at most 64 characters, and only a tag's first 4,000 are read: unbounded, a long run of letters made the search
// take the square of its length. Granola's own tags are far shorter.)
const attrsOf = (s) => Object.fromEntries([...String(s).slice(0, 4000).matchAll(/([\w:-]{1,64})\s*=\s*"([^"]*)"/g)].map((m) => [m[1], unxml(m[2])]))
// What's inside the first <tag …>…</tag> of these tags (searched on, never back: a tag never closed
// ends the search for it).
function inner(body, ...tags) {
  for (const t of tags) {
    let i = 0
    for (;;) {
      const s = body.indexOf(`<${t}`, i)
      if (s < 0) break
      const c = body[s + t.length + 1]
      if (c !== undefined && !/[\s/>]/.test(c)) { i = s + 1; continue }
      const gt = body.indexOf('>', s)
      if (gt < 0) break
      const e = body.indexOf(`</${t}>`, gt)
      if (e < 0) break
      return unxml(body.slice(gt + 1, e)).trim()
    }
  }
  return null
}
// People, as names: "Dana Whit <dana@example.org>", { name, email }, "Sam (note creator)".
function people(v) {
  const list = (Array.isArray(v) ? v.slice(0, 200) : typeof v === 'string' ? v.slice(0, PEOPLE_CHARS).split(/[\n,;]/) : []).slice(0, 500)
  return [...new Set(list.map((p) => {
    if (p && typeof p === 'object') return clip(p.name || p.display_name || p.full_name || p.email || '', 80)
    const s = String(p).slice(0, 400).replace(/\((note creator|organi[sz]er|you|host)\)/ig, '').trim()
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
      notes: String(pick(x, 'private_notes', 'my_notes', 'notes_markdown', 'notes') || '').slice(0, NOTE_CHARS),
      summary: String(pick(x, 'summary', 'enhanced_notes', 'ai_notes', 'summary_markdown', 'summarized_notes') || '').slice(0, NOTE_CHARS),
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
    notes: (inner(body, 'private_notes', 'my_notes', 'notes') || '').slice(0, NOTE_CHARS),
    summary: (inner(body, 'summary', 'enhanced_notes', 'ai_notes', 'summarized_notes') || '').slice(0, NOTE_CHARS),
    url: a.url || a.note_url || inner(body, 'url', 'note_url'),
  }
}
// Each <meeting …>…</meeting> (or <meeting …/>) in Granola's text: [its attributes, what's inside].
// In one pass, each search going on from where the last left off, so a text of tags never closed
// takes as long to read as one that's well made. One not closed ends where the next begins.
function meetingTags(text) {
  const out = []
  let i = 0
  let close = -2 // where the next </meeting> is (-1: none after here)
  while (out.length < MAX_MEETINGS) {
    const s = text.indexOf('<meeting', i)
    if (s < 0) break
    const c = text[s + 8]
    if (c !== undefined && !/[\s/>]/.test(c)) { i = s + 8; continue } // (<meetings_data, say)
    const gt = text.indexOf('>', s + 8)
    if (gt < 0) break
    const head = text.slice(s + 8, Math.min(gt, s + 8 + 20_000))
    if (head.endsWith('/')) { out.push([head.slice(0, -1), '']); i = gt + 1; continue }
    if (close !== -1 && close < gt) close = text.indexOf('</meeting>', gt)
    let nx = text.indexOf('<meeting', gt + 1)
    while (nx >= 0 && text[nx + 8] !== undefined && !/[\s/>]/.test(text[nx + 8])) nx = text.indexOf('<meeting', nx + 8)
    const end = close >= 0 && (nx < 0 || close < nx) ? close : nx >= 0 ? nx : text.length
    out.push([head, text.slice(gt + 1, end)])
    i = end === close ? close + 10 : end
  }
  return out
}
// A page of meetings: { meetings, next }.
export function readList(r) {
  const d = dataOf(r)
  if (d) {
    const arr = Array.isArray(d) ? d : pick(d, 'meetings', 'notes', 'documents', 'results', 'items', 'data') || []
    const next = Array.isArray(d) ? null : pick(d, 'next_cursor', 'nextCursor', 'cursor_next', 'pagination.next_cursor')
    return { meetings: (Array.isArray(arr) ? arr.slice(0, MAX_MEETINGS) : []).map((x) => meetingOf(x)).filter((m) => m.id), next: next ? String(next).slice(0, 1000) : null }
  }
  const text = textOf(r)
  const meetingsIn = meetingTags(text).map(([head, body]) => meetingOf(head, body)).filter((m) => m.id)
  const next = /next_cursor\s*[=:]\s*"?([^"\s<>,}]{1,1000})/i.exec(text)?.[1] || null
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
      lines = arr.slice(0, MAX_LINES).map((x) => {
        const who = clip(pick(x, 'speaker', 'speaker_name', 'who', 'name', 'source') || '', 80)
        const t = pick(x, 'start', 'start_time', 'start_seconds', 't0', 'timestamp')
        return { who, me: mine(who) || x.source === 'microphone', t0: typeof t === 'number' ? t : clockSecs(t) ?? dateSecs(t), text: String(pick(x, 'text', 'content') || '').trim() }
      }).filter((l) => l.text)
      return { lines, next: next != null ? String(next) : null }
    }
    if (typeof arr === 'string') return { lines: linesOf(arr, mine), next: next != null ? String(next) : null }
  }
  const text = textOf(r)
  const a = attrsOf(/<transcript\b([^<>]{0,20000})>/i.exec(text)?.[1] || '')
  next = a.next_offset || /next_offset\s*[=:]\s*"?(\d+)/i.exec(text)?.[1] || null
  if (/^(false)$/i.test(a.truncated || '')) next = null
  return { lines: linesOf(inner(text, 'transcript') ?? text.replace(/<\/?[\w_]+\b[^<>]*>/g, ''), mine), next }
}
let dayZero = null // (a transcript's clock times, as seconds from its first)
const dateSecs = (t) => { const x = Date.parse(t); if (!Number.isFinite(x)) return null; dayZero ??= x; return (x - dayZero) / 1000 }
// "[00:01:23] Dana: …", "Me: …", "**Dana** (01:23): …": each a line.
// (Who said it is looked for in a line's first 160 characters only; a line is kept to 20,000.)
function linesOf(text, mine) {
  const out = []
  for (const raw of String(text).split(/\r?\n/)) {
    if (out.length >= MAX_LINES) break
    const s = raw.trim().slice(0, 20_000).replace(/^[-*•][ \t]+/, '')
    if (!s || /^(next_offset|truncated|total_chars)\b/i.test(s)) continue
    let t = null
    const s1 = s.replace(/^\[?\(?(\d{1,2}:\d{2}(?::\d{2})?)\)?\]?[ \t]*[-–]?[ \t]*/, (all, c) => { t = clockSecs(c); return '' })
    const m = /^\**([^:*\n]{1,60}?)\**[ \t]*(?:\((\d{1,2}:\d{2}(?::\d{2})?)\))?[ \t]*:[ \t]+/.exec(s1.slice(0, 160))
    if (m && s1.length > m[0].length) out.push({ who: clip(m[1], 80), me: mine(m[1]), t0: t ?? (m[2] ? clockSecs(m[2]) : null), text: s1.slice(m[0].length).trim() })
    else if (out.length) { const l = out[out.length - 1]; if (l.text.length < 20_000) l.text = `${l.text} ${s1}`.slice(0, 20_000) }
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
    for (const m of r.meetings) if (!all.has(m.id) && all.size < MAX_MEETINGS) all.set(m.id, m)
    setState({ found: all.size })
    if (!r.next || r.next === cursor || !r.meetings.length || all.size >= MAX_MEETINGS) break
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
    out.push(...r.lines.slice(0, MAX_LINES - out.length))
    if (r.next == null || r.next === offset || !r.lines.length || out.length >= MAX_LINES) break
    offset = r.next
  }
  return timed(out)
}
// Bring In: every meeting not here yet, as it goes; a run already going is left to go on.
export async function bringIn() {
  if (job) return status()
  // (Taken before anything is waited for: a second Bring In meanwhile finds this one going.)
  const me = (job = { stop: false })
  let k
  try { k = await readKept() } catch (e) { job = null; throw e }
  if (!k.tokens?.access) { job = null; throw err('Sign in to Granola first.', 'auth', { status: 400 }) }
  st = { ...blank(), state: 'listing', startedAt: new Date().toISOString() }
  saveState()
  run(me).catch((e) => {
    const why = e.code === 'auth' ? 'auth' : e.code === 'limit' ? 'limit' : e.code === 'network' ? 'network' : 'error'
    const s = readState()
    const so = s.done ? ` ${s.done} brought in before it stopped; Bring In again carries on from there.` : ' Bring In again carries on from there.'
    const said = why === 'limit' ? `Granola's limit on requests was reached for now (its free plan reads 10 meetings' notes an hour).${so}`
      : why === 'auth' ? `${e.message}` : `${e.message}${so}`
    setState({ state: why === 'limit' ? 'stopped' : 'failed', endedAt: new Date().toISOString(), why, error: said, at: null })
    console.log(`Bring In From Granola stopped (${why}; ${failures.codesLine(failures.codes(e)) || 'no code'})`)
  }).finally(() => { if (job === me) job = null })
  return status()
}
// One that couldn't come: named (the first MAX_FAILED), and counted.
function failed(id, title, why) {
  const s = readState()
  setState({ failed: s.failed.length < MAX_FAILED ? [...s.failed, { id: clip(id, 200), title: title ? clip(title, 200) : null, why }] : s.failed, failedN: (s.failedN ?? s.failed.length) + 1 })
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
      if (!d) { failed(x.id, x.title, 'Granola didn\'t send it.'); continue }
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
      } catch (e) { failed(x.id, d.title || x.title, clip(e.message, 200)) }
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
