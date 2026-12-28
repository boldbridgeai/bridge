// Who may use this server, after guard.js has checked where a request comes from. guard.js keeps
// out web pages (the Host, the Origin, Sec-Fetch-Site) and, through Tailscale, anyone but you; this
// keeps out the other programs on this computer, which guard.js can't tell from Bridge AI's own
// (none of them sends an Origin). Every request needs one of:
//   - the key (apitoken.js) as Authorization: Bearer <key>: the CLI, the Chief of Staff's
//     bin/bridge, `bridge-ai mcp`, the desktop app's main process, and the relay, which runs a
//     paired phone's or another of your computers' requests here (relay.js, inbox.js) once that
//     device has shown its own key: pairing and linking are as they were;
//   - the agents' key, made from the key (apitoken.js agentKeyOf), for five routes only: an agent
//     you start adding a pointer to what you meant, finding pointers, searching Bridge AI's manual,
//     proposing a note to its folder's project memory and finding that project's kept notes
//     (agentcli.mjs; projmemory.js and agentmemory.js hold it to that folder's project);
//   - a helper's own key (apitoken.js helperKeyOf, in BRIDGE_MEMORY_KEY), for the two memory routes
//     only, and only while that helper is at work: the request marked as that helper's
//     (req.byHelper: { id, role, project }), which bounds it to its role's and its project's memory;
//   - an agent's screen tools' key, for that agent's pane alone (screentools.js keyLevel: its live
//     grant's own random key, or with no grant one made from the key that only gets the reason it
//     has no screen), for one route only, the one that does what those tools ask (POST
//     /api/screen-use/act, screenuse.js, which does nothing without that grant's key), and that route
//     takes no other key, not even this server's own;
//   - Bridge AI Sync's key (obsidian.js), for the Obsidian plugin on this computer: only reading your
//     meetings' notes, their pictures and a day's dictations, and saying how a sync went (GET
//     /api/sync/meetings…, GET /api/sync/dictations/<day>, POST /api/sync/status), and with Memory
//     in Your Vault reading kept memory and proposing changes to it (GET /api/sync/memory…, POST
//     /api/sync/proposals), the request marked as the plugin's (req.bySync);
//   - the cookie made from the key: a browser tab let in by a one-time link (below), your phone's
//     through Tailscale too (Use on your phone: the code Settings shows holds one). Or a window of the
//     desktop app's, whose cookie is made from the secret of this start (launch: the app sets it once
//     this server has proved itself), and is nothing to any other start.
// Tailscale saying who's asking never lets anyone in: it passes requests on to 127.0.0.1, where any
// program on this computer can send the same headers (guard.js only turns away someone else).
// Public on purpose, with no key: the app's built files (its code, styles and pictures, the same for
// everyone with this version, so a page can load to say how to get in), /api/health (that Bridge AI
// is here, and its version), the server's proof to the desktop app that it's the one the app started
// (index.js: only at this computer, and nothing in it is a secret; the app sends its key to no server
// before that), and the one-time link itself. The relay's pages and the demo aren't
// served here at all: Cloudflare and the website serve them.
//
// An HTML preview's own files load from its sandbox, which carries no cookie (it's no site at all
// to the browser), so their address carries a key of its own instead, for that agent's folder (or
// that place) only, and only to read: /api/agents/<pane>/site/~<key>/<path> (Files.jsx asks for it).
// It's checked here and taken off before the routes see the address. Another computer's, through
// /m/<id>/, goes on to that computer, which checks its own.
//
// A browser tab opened without the cookie gets a page saying how to get in. The one-time link
// (/?open=<code>, made by POST /api/browser-link, which needs the key: View › Open in Browser,
// `bridge-ai open`) works once, for two minutes, and leaves the cookie: HttpOnly (no page script
// can read it), SameSite=Strict (no other site's page or link carries it), for every path here.
// A file the app hands to a browser has a link of its own (openfile.js): that one file, to read, and
// nobody let in. It's checked here, and the routes see the file's own address.
// Strict also leaves it off a link to Bridge AI followed from another site (an email, a chat):
// that tab is sent on to the same address once from here, where it has it again.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { cookieName, cookieValue, startCookie, agentKeyOf, same } from './apitoken.js'
import { placeEn } from '../shared/places.js'
import { makeOpenLinks, PAGE_STYLE } from './openfile.js'

const SITE = /^(\/m\/[A-Za-z0-9_-]{1,20})?\/api\/agents\/([^/]+)\/site\/~([A-Za-z0-9_-]{16,64})\//
// HTML a page hands over to show in a sandbox (frames.js): read by its address, with a key of its own.
const FRAME = /^\/api\/frames\/~([A-Za-z0-9_-]{16,64})\/([A-Za-z0-9_-]{16,64})$/
const CODE_MS = 2 * 60_000
const COOKIE_DAYS = 400 // as long as browsers keep one
const PUBLIC_API = new Set(['/api/health', '/api/window/proof'])
const SCREEN_ACT = '/api/screen-use/act'
const SUBAGENT_MCP = /^\/api\/subagents\/mcp\/([a-z_]+)$/

// A file of the built UI in the folder ui (not its page, nor anything else here): public, and the
// same for everyone with this version (letin.js lets a device not let in have these too). Only as
// it's named there: nothing encoded, no folder climbed, and never under /api/ or /m/ in any
// capitals (the routes take those in any).
export function builtFile(ui, p) {
  try {
    const low = String(p).toLowerCase()
    if (p === '/' || low.endsWith('.html') || low.startsWith('/api/') || low.startsWith('/m/') || /[%\\]|\/\.\.?(\/|$)/.test(p)) return false
    const file = path.resolve(ui, `.${p}`)
    if (!file.startsWith(path.resolve(ui) + path.sep)) return false
    return fs.statSync(file).isFile()
  } catch { return false }
}

// port: this server's own (the cookie is named for it); token(): the key; ui: the built UI's folder;
// viaTailnet(req): it came through Tailscale (guard.js), for what the page saying how to get in says.
// screenKey(pane, key): that key's level for that pane's screen tools (screentools.js keyLevel).
// syncKey(key): whether it's Bridge AI Sync's (obsidian.js keyOk).
// pageDevice(req): a paired phone's own session, as the relay runs it here with its proof
// (relayproof.js), for req.viaPage.
// launch(): the secret of this start, when the desktop app started it (appkeys.js), or null.
// helperKey(key): the live helper that key is (delegate.js byKey): { id, role, project } or null.
//
// req.viaPage: the request comes from Bridge AI's own page, as only a person uses it: a window or a
// browser tab let in (its cookie, with no key beside it) or a paired phone (pageDevice). Never a
// program with a key: the Chief of Staff's bin/bridge, the agents' key, a helper's, Bridge AI Sync's,
// MCP, the CLI. What only you may do (keeping, editing or dropping memory: projmemory.js) asks for it.
export function makeAuth({ port, token, ui, viaTailnet = () => false, screenKey = null, subagentKey = null, syncKey = null, pageDevice = () => false, helperKey = null, launch = () => null }) {
  const NAME = cookieName(port)
  const codes = new Map() // code -> { until, to }
  const files = makeOpenLinks()
  const bearer = (req) => { const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || '')); return m ? m[1] : null }
  const cookieOf = (req) => {
    for (const part of String(req.headers.cookie || '').split(';')) {
      const i = part.indexOf('=')
      if (i > 0 && part.slice(0, i).trim() === NAME) { try { return decodeURIComponent(part.slice(i + 1).trim()) } catch { return null } }
    }
    return null
  }
  const cookied = (req) => { const c = cookieOf(req); return same(c, cookieValue(token())) || (!!launch() && same(c, startCookie(launch()))) }
  const keyed = (req) => same(bearer(req), token()) || cookied(req)
  const allowed = (req) => keyed(req)
  // The agents' key (agentnote.js): only adding a pointer, finding pointers, searching the manual,
  // proposing to project memory and finding its kept notes, the request marked as an agent's
  // (req.byAgent), whatever it says it is.
  const AGENTS = { 'POST /api/pointers/learn': true, 'GET /api/pointers/find': true, 'GET /api/manual/search': true, 'POST /api/memory/propose': true, 'GET /api/memory/find': true }
  const agents = (req) => AGENTS[`${req.method} ${req.path}`] === true && same(bearer(req), agentKeyOf(token()))
  // A helper's key: the two memory routes only, for a helper still at work (delegate.js).
  const HELPERS = { 'POST /api/memory/propose': true, 'GET /api/memory/find': true }
  const helper = (req) => { if (!helperKey || HELPERS[`${req.method} ${req.path}`] !== true) return null; const k = bearer(req); return k ? helperKey(k) : null }
  // Bridge AI Sync's key (obsidian.js): reading meetings' notes and a day's dictations, and saying how a sync went.
  // (And with Memory in your vault, BR-304: reading kept memory notes and pages, and proposing your
  // changes to them from the vault: never keeping, and no other memory route.)
  const SYNC_READ = /^\/api\/sync\/(meetings(\/[\w-]+(\/pictures\/[^/]+)?)?|dictations\/\d{4}-\d{2}-\d{2}|memory(\/(people|orgs)\/[\w-]{1,80}|\/projects\/[\w-]{1,40}\/page|\/p\.[\w-]{1,40}\/n_[a-z2-7]{10})?)$/
  const SYNC_POST = new Set(['/api/sync/status', '/api/sync/proposals'])
  const sync = (req) => !!syncKey && ((req.method === 'GET' && SYNC_READ.test(req.path)) || (req.method === 'POST' && SYNC_POST.has(req.path))) && syncKey(bearer(req))
  const siteKey = (pane) => crypto.createHmac('sha256', token()).update(`site\n${pane}`).digest('base64url').slice(0, 32)
  const frameKey = () => crypto.createHmac('sha256', token()).update('frames').digest('base64url').slice(0, 32)

  const isPublic = (req) => (req.method === 'GET' || req.method === 'HEAD') && (PUBLIC_API.has(req.path) || builtFile(ui(), req.path))
  // A page to show, not something a page fetches (as machinepages.js reads it).
  const h = (req, k) => String(req.headers[`sec-fetch-${k}`] || '')
  const page = (req) => req.method === 'GET' && !req.path.startsWith('/api/') && (h(req, 'mode') === 'navigate' || /^(document|iframe|frame)$/.test(h(req, 'dest')) || (!h(req, 'mode') && /text\/html/.test(req.headers.accept || '')))

  const setCookie = (res) => res.append('Set-Cookie', `${NAME}=${cookieValue(token())}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${COOKIE_DAYS * 86400}`)

  // A one-time link: the code, kept until it's used or two minutes are up. to: where it lands, a
  // path of this server's ("/?window=w1"), "/" if not.
  // ms: how long it works (two minutes; the one `npm start` prints, longer).
  function link({ to = '/', base, ms = CODE_MS } = {}) {
    const now = Date.now()
    for (const [c, v] of codes) if (v.until < now) codes.delete(c)
    if (codes.size > 50) codes.delete(codes.keys().next().value)
    const code = crypto.randomBytes(24).toString('base64url')
    const where = typeof to === 'string' && /^\/(?![/\\])/.test(to) ? to : '/'
    codes.set(code, { until: now + ms, to: where })
    return { url: `${base}/?open=${code}`, expires: new Date(now + ms).toISOString() }
  }
  // The code, or the whole link pasted on the page saying how to get in.
  const take = (said) => {
    const code = /[?&]open=([\w-]+)/.exec(String(said || ''))?.[1] || String(said || '').trim()
    const v = codes.get(code)
    if (!v) return null
    codes.delete(code)
    return v.until >= Date.now() ? v : null
  }

  const http = (req, res, next) => {
    // An agent's screen tools (screenmcp.js): its pane's key, for that pane, and the request marked as
    // that pane's (req.screenPane), whatever else it says. Nothing else asks this route.
    if (req.path === SCREEN_ACT) {
      const pane = req.headers['x-bridge-screen-pane']
      const level = req.method === 'POST' && typeof pane === 'string' && pane.length > 0 && pane.length <= 200 && screenKey ? screenKey(pane, bearer(req)) : null
      if (level) { req.screenPane = pane; req.screenGrant = level === 'grant'; return next() }
      return res.status(403).json({ error: 'Only an agent\'s own screen tools ask this, with their own key.', code: 'screenTools' })
    }
    if (SUBAGENT_MCP.test(req.path)) {
      const pane = req.headers['x-bridge-subagent-pane']
      const ok = req.method === 'POST' && typeof pane === 'string' && pane.length > 0 && pane.length <= 200 && subagentKey ? subagentKey(pane, bearer(req)) : false
      if (ok) { req.subagentPane = pane; return next() }
      return res.status(403).json({ error: 'Only an agent\'s own subagent tools ask this, with their own key.', code: 'subagentTools' })
    }
    if (req.method === 'GET' && req.path === '/' && typeof req.query.open === 'string') {
      const v = take(req.query.open)
      if (v) { setCookie(res); res.set('Cache-Control', 'no-store'); return res.redirect(303, v.to) }
      if (!allowed(req)) return howTo(res, 'used', viaTailnet(req))
      const q = new URLSearchParams(req.query)
      q.delete('open')
      return res.redirect(303, `/${q.size ? `?${q}` : ''}`)
    }
    if (files.is(req.path)) {
      // (Only asked as a path: with a whole address in the request line, Express cuts as much as its host
      // from the file's own address too, which was then another one.)
      const to = req.url.startsWith('/') ? files.take(req) : null
      if (!to) return res.status(404).json({ error: 'This link has ended. Open the file again from Bridge AI.', code: 'ended' })
      // (openAt: its own address, for a linked computer's file, which is shown from that computer's port: machinepages.js.)
      res.set('Referrer-Policy', 'no-referrer')
      req.openAt = req.originalUrl
      req.originalUrl = to
      req.url = to
      return next()
    }
    const site = (req.method === 'GET' || req.method === 'HEAD') && SITE.exec(req.path)
    if (site) {
      if (site[1]) return next()
      let pane = null
      try { pane = decodeURIComponent(site[2]) } catch { /* not an address */ }
      if (!pane || !same(site[3], siteKey(pane))) return res.status(404).json({ error: 'Not found' })
      req.url = req.url.replace(`/site/~${site[3]}/`, '/site/')
      return next()
    }
    const frame = (req.method === 'GET' || req.method === 'HEAD') && FRAME.exec(req.path)
    if (frame) {
      if (!same(frame[1], frameKey())) return res.status(404).json({ error: 'Not found' })
      req.url = req.url.replace(`/frames/~${frame[1]}/`, '/frames/')
      return next()
    }
    if (allowed(req)) {
      // (Worked out only when a route asks: most never do.)
      let page
      Object.defineProperty(req, 'viaPage', { configurable: true, get: () => { if (page === undefined) { const key = bearer(req); page = key == null ? cookied(req) : same(key, token()) && !!pageDevice(req) } return page } })
      return next()
    }
    if (isPublic(req)) return next()
    if (agents(req)) { req.byAgent = true; return next() }
    const mine = helper(req)
    if (mine) { req.byHelper = { id: mine.id, role: mine.role, project: mine.project || null }; return next() }
    if (sync(req)) { req.bySync = true; return next() }
    if (page(req)) {
      // Followed from another site, where the cookie stays behind: sent on from here, once.
      if (/^(cross-site|same-site)$/i.test(h(req, 'site'))) return again(res)
      return howTo(res, null, viaTailnet(req))
    }
    res.status(401).json({ error: 'Bridge AI needs its key for this. Programs on this computer read it from api-token in Bridge AI\'s data folder; a browser tab gets in with View › Open in Browser in the app, or `bridge-ai open`.', code: 'apiKey' })
  }
  // A WebSocket: a page's carries the cookie; a program's (bridge-ai attach) the key.
  const upgrade = (req) => allowed(req)
  return { http, upgrade, link, fileLink: files.make, allowed, siteKey, frameKey, NAME }
}

// It looks every two seconds whether this browser has been let in meanwhile (the link opens in a tab
// of its own), and then opens what was asked for here, its address as it was (a tester's ?early=…).
const WATCH = "setInterval(()=>fetch('/api/health',{cache:'no-store'}).then((r)=>r.json()).then((j)=>{if(j.in)location.reload()},()=>{}),2000)"
const WATCH_SHA = crypto.createHash('sha256').update(WATCH).digest('base64')
// tailnet: a phone through Tailscale, let in by the code on the computer (or its link, pasted here).
function howTo(res, why, tailnet = false) {
  res.status(401).set({ 'Cache-Control': 'no-store', 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${WATCH_SHA}'; connect-src 'self'; form-action 'self'; frame-ancestors 'self'`, 'X-Content-Type-Options': 'nosniff' })
  const steps = tailnet
    ? `<ol><li>On your computer, open Bridge AI's <b>${placeEn('phone').replace(/&/g, '&amp;')}</b>.</li><li>Scan the code there with this phone's camera.</li></ol>
<form method="get" action="/"><p>Or copy its link there and paste it here:</p><input name="open" autocomplete="off" aria-label="The link from your computer" style="width:100%;font:inherit;padding:8px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink)"> <button style="margin-top:8px;font:inherit;padding:6px 14px">Open</button></form>`
    : '<ol><li>In the Bridge AI app, choose <b>View › Open in Browser</b>.</li><li>Or, in a terminal on this computer, run <code>bridge-ai open</code>.</li></ol>'
  res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Open Bridge AI</title><style>${PAGE_STYLE}</style></head><body><main>
<h1>${why === 'used' ? 'That link has been used' : 'Open Bridge AI from the app'}</h1>
<p>${why === 'used' ? `Each link to open Bridge AI in a browser works once, for two minutes. ${tailnet ? 'Get a new one:' : 'Ask for a new one:'}` : `Bridge AI opens only in a browser you let in, so other programs and websites can't use it. To let this ${tailnet ? 'phone' : 'browser'} in:`}</p>
${steps}
<p>This ${tailnet ? 'phone' : 'browser'} then stays let in, and this page opens by itself.</p>
</main><script>${WATCH}</script></body></html>`)
}

// Sent on to the same address from this page, so the tab asks with its cookie (a link from another
// site leaves a SameSite=Strict cookie behind). The hash rides along. Once: that request comes from here.
function again(res) {
  const script = 'location.replace(location.href)'
  const sha = crypto.createHash('sha256').update(script).digest('base64')
  res.status(401).set({ 'Cache-Control': 'no-store', 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': `default-src 'none'; script-src 'sha256-${sha}'; frame-ancestors 'self'`, 'X-Content-Type-Options': 'nosniff' })
  res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Bridge AI</title><script>${script}</script></head><body></body></html>`)
}
