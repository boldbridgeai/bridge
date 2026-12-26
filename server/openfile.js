// A file Bridge AI shows, opened in the browser (Files' and a picture's Open in your browser, a chat's
// attachment, Studio's Open on its own, Claude Code's /insights report). The app has no tabs, so it
// hands the file to the browser, which it may never have let in (apiauth.js), and which then showed
// {"error":"Bridge AI needs its key for this…"}. So the app asks for a link first (POST
// /api/open-link): /open/<code>/<the file's name>, which shows that one file and nothing else, to
// read only, and lets nobody in: no cookie, no page of Bridge AI's, no other address. It works for
// twelve hours after it was last looked at (a video asks for its file in parts as it plays; a tab is
// reloaded), and until Bridge AI starts again. The name is the browser's title for a PDF, and what
// it's saved as.
//
// And whatever goes wrong with a file or an address of the API opened in a tab is said on a page, in
// words (errorPages): never as the JSON a program gets.
import crypto from 'node:crypto'

const KEEP_MS = 12 * 60 * 60_000
const MOST = 300

// The addresses such a link can be for: ones that show a file, here or on a linked computer (/m/<id>).
const M = String.raw`^(?:\/m\/[A-Za-z0-9_-]{1,20})?\/api`
const FILES = [
  [new RegExp(String.raw`${M}\/agents\/[^/]+\/raw(?:\/[^/]+)?$`), (q) => q.get('path')],
  [new RegExp(String.raw`${M}\/upload\/raw$`), (q) => q.get('path')],
  [new RegExp(String.raw`${M}\/agents\/[^/]+\/image$`), () => 'Picture'],
  [new RegExp(String.raw`${M}\/insights\/report$`), () => 'Claude Code insights'],
  [new RegExp(String.raw`${M}\/meetings\/[^/]+\/links\/[^/]+\/file$`), () => 'File'],
]
// An HTML preview's address has a key of its own (apiauth.js SITE): opened as it is.
const SITE = new RegExp(String.raw`${M}\/agents\/[^/]+\/site\/~[A-Za-z0-9_-]{16,64}\/`)

// An address of this server's, as its path and what follows it, or null.
function partsOf(to) {
  if (typeof to !== 'string' || to.length > 8000 || !/^\/(?![/\\])/.test(to)) return null
  try {
    const u = new URL(to, 'http://127.0.0.1')
    return u.origin === 'http://127.0.0.1' ? u : null
  } catch { return null }
}

export function makeOpenLinks({ now = Date.now } = {}) {
  const links = new Map() // code -> { to, until }
  const LINK = /^\/open\/([A-Za-z0-9_-]{32})\/[^/]*$/
  return {
    // Its address for the browser, or null when it isn't a file's.
    make(to, base) {
      const u = partsOf(to)
      if (!u) return null
      const at = `${u.pathname}${u.search}`
      if (SITE.test(u.pathname)) return `${base}${at}`
      const hit = FILES.find(([re]) => re.test(u.pathname))
      if (!hit) return null
      for (const [c, v] of links) if (v.until < now()) links.delete(c)
      while (links.size >= MOST) links.delete(links.keys().next().value)
      const code = crypto.randomBytes(24).toString('base64url')
      links.set(code, { to: at, until: now() + KEEP_MS })
      const name = String(hit[1](u.searchParams) || '').split(/[\\/]/).filter(Boolean).at(-1) || 'File'
      return `${base}/open/${code}/${encodeURIComponent(name)}`
    },
    is: (p) => /^\/open\//.test(p),
    // What a link asked for shows, or null: ended, never made, or not just being read.
    take(req) {
      const code = (req.method === 'GET' || req.method === 'HEAD') && LINK.exec(req.path)?.[1]
      const v = code && links.get(code)
      if (!v) return null
      links.delete(code)
      if (v.until < now()) return null
      links.set(code, { ...v, until: now() + KEEP_MS }) // (last: the one used longest ago goes first)
      return v.to
    },
  }
}

// ---------- What went wrong, on a page ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
export const PAGE_STYLE = `:root{color-scheme:light dark;--bg:#eef0f3;--pane:#fff;--ink:#1d2330;--muted:#5b6475;--line:#d9dde5;--accent:#3b6fd8}
@media (prefers-color-scheme:dark){:root{--bg:#0f1115;--pane:#171a21;--ink:#e6e8ee;--muted:#a3abba;--line:#2a2f3a;--accent:#7aa2ff}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;padding:16px}
main{max-width:30rem;background:var(--pane);border:1px solid var(--line);border-radius:14px;padding:28px 28px 22px;overflow-wrap:anywhere}
h1{font-size:19px;margin:0 0 10px}p{margin:0 0 12px;color:var(--muted)}ol{margin:0 0 12px;padding-left:20px}li{margin:4px 0}
code{font:13px ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:1px 6px;color:var(--ink)}b{color:var(--ink)}`

// What it says for each: a heading and a line of what to do.
const SAYS = {
  ended: ['This link has ended', 'Open the file again from Bridge AI. A link to a file works for 12 hours after you last used it, and until Bridge AI restarts.'],
  apiKey: ['Open this from Bridge AI', 'This browser can\'t open it by its address. In Bridge AI, open it and click Open in your browser.'],
  gone: ['This file isn\'t there any more', 'It may have been moved, renamed or deleted. Look for it in Bridge AI and open it from there.'],
}
export function pageFor(status, { code = null, error = '' } = {}) {
  const [title, words] = SAYS[code] || (status === 404 ? SAYS.gone : ['Bridge AI couldn\'t open this', `${String(error || '').replace(/\s+$/, '').replace(/([^.!?…])$/, '$1.')} Go back to Bridge AI and try again.`.trim()])
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${PAGE_STYLE}</style></head><body><main><h1>${esc(title)}</h1><p>${esc(words)}</p></main></body></html>`
}
export const PAGE_HEADERS = { 'Cache-Control': 'no-store', 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'", 'X-Content-Type-Options': 'nosniff' }

// A file or an address of the API opened as a tab's page, as only a browser asks (Sec-Fetch-Mode): not
// what a page or a program fetches, nor a frame in a page, which has words of its own for it. (With no
// destination said when the app's service worker passes it on, public/sw.js.)
export const isTab = (req) => req.method === 'GET' && req.headers['sec-fetch-mode'] === 'navigate' && !/^(iframe|frame|embed|object)$/.test(req.headers['sec-fetch-dest'] || '') && /^\/(?:m\/[A-Za-z0-9_-]{1,20}\/)?(?:api|open)\//.test(req.path)

// First of all: an error answered as JSON in such a tab is that page instead. (Before failures.js
// plainAnswers, so what it says is already in plain words here, and counted.)
export function errorPages(req, res, next) {
  if (!isTab(req)) return next()
  req.asTab = true // (machines.js: a linked computer's error, passed on as it comes, is that page too)
  const json = res.json.bind(res)
  res.json = (b) => {
    if (res.statusCode < 400 || !b || typeof b.error !== 'string') return json(b)
    res.removeHeader('Content-Disposition')
    return res.set(PAGE_HEADERS).send(pageFor(res.statusCode, b))
  }
  next()
}
