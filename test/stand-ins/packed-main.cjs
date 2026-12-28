// The desktop app's main process (desktop/main.js) as the built app starts it, for packed-start.mjs:
// on this Node with Electron stood in for, packaged (app.isPackaged), from a folder that holds only
// what the build puts in the app (desktop/package.json's files), its copy of Bridge AI beside it
// (process.resourcesPath/app-root). Nothing outside this process is used: every program it asks for
// is refused (and noted), and so is every request (fetch); no window, keychain or menu is real.
//   node packed-main.cjs <the folder's main.js>
//   PACKED_OUT       where it writes, as it goes, what it got to (JSON): loaded (its top level ran),
//                    error (what it threw there), ready (Electron's ready came), pages (each window's
//                    page), programs (each program asked for), exit (app.exit or quit), userData
//   PACKED_RES       process.resourcesPath
//   PACKED_PLATFORM  the platform it's started as (default: this one's)
//   PACKED_EVENTS    what happens once it's ready (JSON): [{ after, from: 'app' | 'powerMonitor' |
//                    'webContents' (a page's, made as it's ready) | 'clock' (Date.now moved on by
//                    advance ms), event, args }], each that many ms after the one before; then done
//                    is set, and quitting (app.quit) is only noted, so what the app does after can
//                    be seen
//   PACKED_LIVE      1: its server is really started (the copy's app-root/server/index.js, a stand-in:
//                    kept-server.cjs), its address reached and nothing else, and its windows load what
//                    they're given as Chromium does (live-window below). What happens to them comes on
//                    stdin, a word a line: reload, close, activate, resume, button (Restart, or Try
//                    Again), quit-all (Quit and Stop Agents). page: what the main window shows now
//                    ('app', the words on the app's own page, or 'blank'); blank: how long it showed
//                    nothing at the most, in ms; loads: how often its own page loaded
//                    crash <pid> <file>: the server killed and the app held up (its event loop too)
//                    until the program waiting for the port has it and says so in the file, then
//                    everything at once: requests of the window's page, its reload, and the app's own as
//                    the computer wakes. So what the app does before it can have heard comes too.
//   PACKED_POLL      ms between two requests of the main window's page, all along: its feed, its API, a
//                    terminal's socket, each with the cookie and headers the app gives it
//   PACKED_SEALS     the app keeps its keys (safeStorage), so one opened again has those it had
//   PACKED_CHECK_MS  how much longer looking its copy over takes (a real app's, thousands of files,
//                    takes a second or two)
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const Module = require('node:module')
const { EventEmitter } = require('node:events')

const [main] = process.argv.slice(2)
const OUT = process.env.PACKED_OUT
if (process.env.PACKED_PLATFORM) Object.defineProperty(process, 'platform', { value: process.env.PACKED_PLATFORM })
process.resourcesPath = process.env.PACKED_RES
// (As the built app is started: its own program, no arguments.)
process.argv = [process.execPath]

const got = { loaded: false, error: null, ready: false, pages: [], programs: [], exit: null, userData: null }
const say = () => { try { fs.writeFileSync(OUT, JSON.stringify(got)) } catch { /* the next one */ } }

// Anything not stood in for below: a function that answers with another, so whatever it's asked
// (a menu, a tray, a session's setting) goes along; awaited, it's done at once.
const any = (name) => new Proxy(function () {}, {
  get: (t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => name : k === Symbol.iterator ? function* () {} : any(`${name}.${String(k)}`)),
  apply: () => any(`${name}()`),
  construct: () => any(`new ${name}`),
})
const standIn = (name, own) => new Proxy(own, { get: (t, k) => (k in t ? t[k] : any(`${name}.${String(k)}`)) })

const paths = { userData: path.join(process.env.PACKED_RES, 'default-profile') }
let ready = false
let menu = null // the app's menu, as it was last made
const readyFns = []
const app = standIn('app', Object.assign(new EventEmitter(), {
  isPackaged: true,
  commandLine: standIn('app.commandLine', { appendSwitch: () => {}, hasSwitch: () => false, getSwitchValue: () => '' }),
  getPath: (k) => paths[k] || path.join(process.env.PACKED_RES, `path-${k}`),
  setPath: (k, v) => { paths[k] = v; if (k === 'userData') { got.userData = v; say() } },
  setName: () => {},
  getName: () => 'Bridge AI',
  getVersion: () => '0.0.0',
  getLocale: () => 'en-US',
  getPreferredSystemLanguages: () => ['en-US'],
  isReady: () => ready,
  // (Electron makes the profile's folder as it takes the lock.)
  requestSingleInstanceLock: () => { fs.mkdirSync(paths.userData, { recursive: true }); return true },
  whenReady: () => new Promise((resolve) => (ready ? resolve() : readyFns.push(resolve))),
  exit: (code) => { got.exit = `exit ${code}`; say(); process.exit(0) },
  quit: () => { got.exit = 'quit'; say(); if (!EVENTS) process.exit(0) },
}))
const powerMonitor = standIn('powerMonitor', Object.assign(new EventEmitter(), { getSystemIdleTime: () => 0, getSystemIdleState: () => 'active', isOnBatteryPower: () => false }))
const EVENTS = (() => { try { return JSON.parse(process.env.PACKED_EVENTS || 'null') } catch { return null } })()
class BrowserWindow extends EventEmitter {
  constructor() {
    super()
    this.webContents = standIn('webContents', Object.assign(new EventEmitter(), { id: 1, getURL: () => '', isDestroyed: () => false, session: any('session') }))
  }

  loadURL(url) { got.pages.push(String(url).slice(0, 20000)); say(); return Promise.resolve() }
  loadFile(file) { got.pages.push(`file:${file}`); say(); return Promise.resolve() }
  isDestroyed() { return false }
  static getAllWindows() { return [] }
  static fromWebContents() { return null }
  static getFocusedWindow() { return null }
}
// ---------- Live windows (PACKED_LIVE) ----------
// A window whose page really comes from the app's server, through the session's own say on requests
// (servergate.js wire). A load that another takes over from ends with ERR_ABORTED (-3); one held back
// with ERR_BLOCKED_BY_CLIENT (-20); one with nothing there with ERR_CONNECTION_REFUSED (-102). A load
// that failed leaves an empty page at its address, as Chromium does: blank, until something else comes.
const LIVE = process.env.PACKED_LIVE === '1'
let mayGo = (d, cb) => cb({ cancel: false })
let headersOf = (d, cb) => cb({ requestHeaders: d.requestHeaders })
let cameBack = (d, cb) => cb({})
const jar = new Map()
const liveSession = standIn('session', { cookies: { set: async (c) => { jar.set(c.name, c.value) }, remove: async () => {} }, webRequest: standIn('webRequest', { onBeforeRequest: (_f, fn) => { mayGo = fn || mayGo }, onBeforeSendHeaders: (_f, fn) => { headersOf = fn || headersOf }, onHeadersReceived: (_f, fn) => { cameBack = fn || cameBack } }), clearStorageData: async () => {}, clearCache: async () => {}, clearCodeCaches: async () => {} })
const windows = []
// A request of a page's, as Chromium makes it: let go or held back by the session, given its cookies and
// (to the API) the app's headers, then sent. answer: the response, or null when it was held back.
let asked = 0
function pageAsks(url, type, answer, fail = () => {}) {
  const d = { id: `r${++asked}`, url, method: 'GET', resourceType: type }
  mayGo(d, ({ cancel }) => {
    if (cancel) return void answer(null)
    // (Its answer held back by the session: ended, as Chromium ends it.)
    const got = (r) => { r.on('error', () => {}); cameBack({ ...d, statusCode: r.statusCode }, ({ cancel: no }) => { if (no) { r.destroy(); answer(null) } else answer(r) }) }
    const go = ({ requestHeaders }) => { http.get(url.replace(/^ws:/, 'http:'), { agent: false, headers: requestHeaders }, got).on('error', fail) }
    const requestHeaders = jar.size ? { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } : {}
    if (/^\/(m\/[^/]+\/)?api\//.test(new URL(url).pathname)) headersOf({ ...d, requestHeaders }, go)
    else go({ requestHeaders })
  })
}
const PAGE_ASKS = [['/api/events', 'xhr'], ['/api/fleet', 'xhr'], ['/api/terminal', 'webSocket']]
const pageWants = () => { for (const [p, type] of PAGE_ASKS) pageAsks(`${type === 'webSocket' ? 'ws' : 'http'}://127.0.0.1:${process.env.BRIDGE_PORT}${p}`, type, (r) => { r?.on('error', () => {}).resume(); setTimeout(() => r?.destroy(), 200) }) }
class LiveContents extends EventEmitter {
  constructor() {
    super()
    Object.assign(this, { id: windows.length + 1, session: liveSession, url: '', nav: 0, gone: false, drop: null })
  }

  getURL() { return this.url }
  isDestroyed() { return this.gone }
  executeJavaScript() { return Promise.resolve() }
  reload() { this.go(this.url).catch(() => {}) }
  loadURL(url) { return this.go(url) }
  go(url) {
    this.drop?.()
    const n = ++this.nav
    return new Promise((resolve, reject) => {
      const ev = { preventDefault: () => {} }
      const fail = (code) => {
        if (n !== this.nav && code !== -3) return
        this.drop = null
        if (code !== -3) { this.url = url; this.emit('blank') }
        this.emit('did-fail-load', ev, code, `ERR ${code}`, url, true)
        reject(new Error(`ERR ${code}`))
      }
      this.drop = () => fail(-3)
      const there = () => {
        if (n !== this.nav || this.gone) return
        this.drop = null
        this.url = url
        this.emit('drawn')
        this.emit('did-navigate', ev, url)
        this.emit('did-finish-load')
        resolve()
      }
      if (url.startsWith('data:')) return void setImmediate(there)
      pageAsks(url, 'mainFrame', (res) => {
        if (!res) return void fail(-20)
        res.on('error', () => fail(-102))
        res.resume().on('end', there)
      }, () => fail(-102))
    })
  }
}
class LiveWindow extends EventEmitter {
  constructor() {
    super()
    this.webContents = standIn('webContents', new LiveContents())
    this.gone = false
    const c = this.webContents
    let since = null
    let first = true
    const main = () => windows.find((w) => !w.gone) === this.self
    c.on('blank', () => { since ??= Date.now(); if (main()) { got.page = 'blank'; say() } })
    c.on('drawn', () => {
      if (since != null) { got.blank = Math.max(got.blank || 0, Date.now() - since); since = null }
      if (main()) {
        const u = c.getURL()
        got.page = u.startsWith('data:') ? decodeURIComponent(u.slice(u.indexOf(',') + 1)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : 'app'
        if (got.page === 'app') got.loads = (got.loads || 0) + 1
        got.pages.push(got.page)
        say()
      }
      if (first) { first = false; this.emit('ready-to-show') }
    })
  }

  loadURL(url) { return this.webContents.loadURL(url) }
  isDestroyed() { return this.gone }
  close() { this.gone = true; this.webContents.gone = true; got.page = null; this.emit('closed'); this.webContents.emit('destroyed'); windows.splice(windows.indexOf(this.self), 1); say() }
  destroy() { this.close() }
  static getAllWindows() { return [...windows] }
  static fromWebContents(wc) { return windows.find((w) => w.webContents === wc) || null }
  static getFocusedWindow() { return null }
}

const AppWindow = LIVE ? new Proxy(LiveWindow, { construct: (T, args) => {
  const w = new T(...args)
  const self = new Proxy(w, { get: (t, k) => (k in t ? (typeof t[k] === 'function' ? t[k].bind(t) : t[k]) : any(`win.${String(k)}`)) })
  w.self = self
  windows.push(self)
  app.emit('web-contents-created', {}, w.webContents)
  return self
} }) : new Proxy(BrowserWindow, { construct: (T, args) => new Proxy(new T(...args), { get: (t, k) => (k in t ? (typeof t[k] === 'function' ? t[k].bind(t) : t[k]) : any(`win.${String(k)}`)) }) })
const electron = standIn('electron', { app, BrowserWindow: AppWindow, powerMonitor, ...(LIVE ? { session: standIn('session', { defaultSession: liveSession }), safeStorage: process.env.PACKED_SEALS ? { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString(), getSelectedStorageBackend: () => 'here' } : { isEncryptionAvailable: () => false }, Menu: standIn('Menu', { buildFromTemplate: (t) => { menu = t; return any('menu') } }) } : {}) })

// Programs: none started, each one noted, refused as one that isn't there would be.
const refused = (file, args) => { got.programs.push([file, ...(args || [])].map(String).join(' ').slice(0, 300)); say(); return Object.assign(new Error(`${file}: not started here`), { code: 'ENOENT' }) }
const child = (file, args) => {
  const e = refused(file, Array.isArray(args) ? args : [])
  const c = Object.assign(new EventEmitter(), { pid: undefined, stdin: null, stdout: null, stderr: null, kill: () => false, unref: () => {}, ref: () => {} })
  setImmediate(() => c.emit('error', e))
  return c
}
const childProcess = {
  spawn: child,
  fork: child,
  exec: (cmd, ...rest) => { const cb = rest.find((x) => typeof x === 'function'); const e = refused(cmd); if (cb) setImmediate(() => cb(e, '', '')); return child(cmd) },
  execFile: (file, ...rest) => { const cb = rest.find((x) => typeof x === 'function'); const e = refused(file, Array.isArray(rest[0]) ? rest[0] : []); if (cb) setImmediate(() => cb(e, '', '')); return child(file) },
  spawnSync: (file, args) => ({ pid: 0, status: null, signal: null, stdout: '', stderr: '', output: [], error: refused(file, args) }),
  execFileSync: (file, args) => { throw refused(file, args) },
  execSync: (cmd) => { throw refused(cmd) },
}
// (Live: the server from the app's own copy, and ps, which says what a pid is. Nothing else.)
if (LIVE) {
  const real = require('node:child_process')
  const { spawn, execFileSync } = childProcess
  childProcess.spawn = (file, args, o) => (Array.isArray(args) && args.at(-1) === path.join(process.env.PACKED_RES, 'app-root', 'server', 'index.js') ? real.spawn(file, args, o) : spawn(file, args))
  childProcess.execFileSync = (file, args, o) => (file === '/bin/ps' ? real.execFileSync(file, args, o) : execFileSync(file, args))
}
const load = Module._load
Module._load = function (req, ...rest) {
  if (req === 'electron') return electron
  if (req === 'child_process' || req === 'node:child_process') return childProcess
  if (req === './rootlist.js' && process.env.PACKED_CHECK_MS) {
    const real = load.call(this, req, ...rest)
    return { ...real, verify: async (...a) => { await new Promise((ok) => setTimeout(ok, Number(process.env.PACKED_CHECK_MS))); return real.verify(...a) } }
  }
  return load.call(this, req, ...rest)
}
const realFetch = globalThis.fetch
globalThis.fetch = async (u, o) => { if (LIVE && String(u).startsWith(`http://127.0.0.1:${process.env.BRIDGE_PORT}/`)) return realFetch(u, o); throw new Error(`no requests here (${String(u).slice(0, 80)})`) }

process.on('uncaughtException', (e) => { got.error ||= `uncaught: ${e.stack || e}`.slice(0, 2000); say() })
process.on('unhandledRejection', (e) => { got.error ||= `unhandled: ${e?.stack || e}`.slice(0, 2000); say() })
try {
  require(main)
  got.loaded = true
} catch (e) {
  got.error = String(e.stack || e).slice(0, 2000)
}
say()
// Electron's ready: once the main script has run, as Electron's comes.
if (got.loaded) {
  setImmediate(() => {
    ready = true
    got.ready = true
    say()
    app.emit('ready')
    for (const r of readyFns.splice(0)) r()
    if (LIVE) {
      const main = () => windows[0]
      const does = {
        reload: () => main()?.webContents.reload(),
        close: () => main()?.close(),
        activate: () => app.emit('activate'),
        resume: () => powerMonitor.emit('resume'),
        shutdown: () => powerMonitor.emit('shutdown', { preventDefault: () => {} }),
        button: () => main()?.webContents.emit('page-title-updated', { preventDefault: () => {} }, 'bridge-ai-restart-server'),
        crash: (pid, file) => {
          process.kill(Number(pid), 'SIGKILL')
          const still = new Int32Array(new SharedArrayBuffer(4))
          for (const end = Date.now() + 10_000; Date.now() < end && !/^BOUND/m.test((() => { try { return fs.readFileSync(file, 'utf8') } catch { return '' } })());) Atomics.wait(still, 0, 0, 2)
          pageWants()
          main()?.webContents.reload()
          powerMonitor.emit('resume')
        },
        'quit-all': () => { const find = (l) => { for (const i of l || []) { if (/Quit and Stop Agents/.test(i.label || '')) return i; const x = find(Array.isArray(i.submenu) ? i.submenu : null); if (x) return x } return null }; find(menu)?.click() },
      }
      require('node:readline').createInterface({ input: process.stdin }).on('line', (l) => { const [what, ...with_] = l.trim().split(' '); try { does[what]?.(...with_) } catch (e) { got.error ||= `${l}: ${e.stack}`; say() } })
    }
    if (LIVE && Number(process.env.PACKED_POLL)) setInterval(() => { if (got.page === 'app') pageWants() }, Number(process.env.PACKED_POLL))
    if (Array.isArray(EVENTS)) {
      const page = Object.assign(new EventEmitter(), { id: 2, session: any('session'), getURL: () => '', isDestroyed: () => false })
      app.emit('web-contents-created', { preventDefault: () => {} }, page)
      const realNow = Date.now
      let skew = 0
      Date.now = () => realNow() + skew
      ;(async () => {
        for (const e of EVENTS) {
          await new Promise((r) => setTimeout(r, Number(e.after) || 0))
          const args = (e.args || []).map((a) => (a === 'event' ? { preventDefault: () => {} } : a))
          if (e.from === 'clock') skew += Number(e.advance) || 0
          else (e.from === 'powerMonitor' ? powerMonitor : e.from === 'webContents' ? page : app).emit(e.event, ...args)
          got.emitted = (got.emitted || 0) + 1
          say()
        }
        got.done = true
        say()
      })()
    }
  })
}
