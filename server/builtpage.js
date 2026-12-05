// The page the server serves (dist), as built (index.js). Every response that's the page carries a
// script policy: only its own built scripts, no inline script and no eval, workers from them or from
// blobs they make, WebAssembly they load; no plugins, no other base; and it can't be framed by another
// site (except through the relay, whose phone page frames it). In the built app each file is read,
// held to the build's list the app handed the server (lockdown.js listed: its SHA-256), and those very
// bytes sent, so a file changed in app-root since is never what a window loads: it says to install
// Bridge AI again instead. From source (no list), the files as they are.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const PAGE_CSP = "script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'"
export const pageHeaders = (res) => { res.set({ 'Content-Security-Policy': res.req?.headers['x-bridge-relay'] ? PAGE_CSP : `${PAGE_CSP}; frame-ancestors 'self'`, 'X-Content-Type-Options': 'nosniff' }) }
// Built files carry a content hash in their name, so a browser keeps them for good and a reopen
// loads them from its cache without asking. index.html is always checked, so an update shows up on
// the next load. Never kept by the desktop app's own windows (Electron's user agent says BridgeAI/):
// a cache on disk is one any program running as you can write, so they load each from here every time.
export const appWindow = (req) => /\bBridgeAI\//.test(String(req?.headers?.['user-agent'] || ''))
export const cacheFor = (file, req = null) => (appWindow(req) ? 'no-store' : file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache')

// A file of the page as built: { bytes } (the bytes just checked), or { refused: its path in the copy }.
export function builtBytes(list, file) {
  let real
  try { real = fs.realpathSync(file) } catch { return { refused: path.basename(file) } }
  const rel = path.relative(list.root, real).split(path.sep).join('/')
  const want = list.hashOf(rel)
  if (!want || want === 'bin') return { refused: rel }
  const bytes = fs.readFileSync(real)
  return crypto.createHash('sha256').update(bytes).digest('hex') === want ? { bytes } : { refused: rel }
}
const notAsBuilt = (res, rel) => res.status(500).set({ 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' }).send(`Bridge AI's page has changed since it was built (${rel}), so it isn't shown. Install Bridge AI again.`)
function sendBuilt(res, file, r) {
  if (!r?.bytes) return notAsBuilt(res, r?.refused || path.basename(file))
  res.setHeader('Cache-Control', cacheFor(file, res.req))
  if (file.endsWith('.html')) pageHeaders(res)
  res.type(path.extname(file) || 'application/octet-stream')
  return res.send(r.bytes)
}

// The page's routes on app (express), last: its files, and index.html for any other path that isn't
// /api/. list: lockdown.js listed() (null from source). serveStatic: express.static.
export function servePage(app, { dist, list = null, serveStatic }) {
  if (list) {
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next()
      let p
      try { p = decodeURIComponent(req.path) } catch { return next() }
      if (p.startsWith('/api/') || p.includes('\0')) return next()
      const file = path.join(dist, p)
      if (file !== dist && !file.startsWith(dist + path.sep)) return next()
      let st = null
      try { st = fs.statSync(file) } catch { return next() }
      if (!st.isFile() || path.basename(file) === 'index.html') return next()
      sendBuilt(res, file, builtBytes(list, file))
    })
  } else {
    app.use(serveStatic(dist, {
      index: false,
      setHeaders: (res, file) => {
        res.setHeader('Cache-Control', cacheFor(file, res.req))
        if (file.endsWith('.html')) pageHeaders(res)
      },
    }))
  }
  app.get('/{*splat}', (req, res) => {
    if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found' })
    res.setHeader('Cache-Control', appWindow(req) ? 'no-store' : 'no-cache')
    pageHeaders(res)
    if (list) return sendBuilt(res, path.join(dist, 'index.html'), builtBytes(list, path.join(dist, 'index.html')))
    // From its folder (root): sendFile refuses a path with a dot folder in it, like the AppImage's
    // /tmp/.mount_… or ~/.local, and the page was a 404 there.
    res.sendFile('index.html', { root: dist })
  })
}
