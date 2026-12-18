// Bridge AI as a desktop app (macOS, Windows, Linux). The window shows the same app the server
// serves (http://127.0.0.1:7420). If the server isn't running, the app starts it:
//   built app (npm run desktop:dist)  the copy of Bridge AI inside the app, on the app's own Node,
//                                     so the person using it needs nothing else installed
//   from source (npm run desktop)     your clone, with `node scripts/start.js`
const electron = require('electron')
const { app, BrowserWindow, Menu, Tray, shell, globalShortcut, Notification, session, nativeTheme, ipcMain, powerMonitor, powerSaveBlocker, screen, nativeImage, systemPreferences, dialog, desktopCapturer } = electron
// First of all: a built app given any switch (or Electron's logging in the environment) doesn't
// start (startgate.js), before any window, profile or key.
require('./startgate.js').check({
  app,
  data: process.env.BRIDGE_HOME || require('node:path').join(require('node:os').homedir(), '.bridge-ai'),
})
// The built Mac app runs every program of its own by its full path, and with only macOS's own folders
// as its PATH, so nothing it starts is a program of the same name somewhere else on yours (a program
// it started could otherwise be anything, and run as this app's child). The server it starts still
// gets your PATH (USER_PATH), for the agents.
const USER_PATH = process.env.PATH
if (electron.app.isPackaged && process.platform === 'darwin') process.env.PATH = '/usr/bin:/bin:/usr/sbin:/sbin'
const dictation = require('./dictation.js')
const askApp = require('./askapp.js')
const contextMenu = require('./contextmenu.js')
const permissions = require('./permissions.js')
const remoteDesk = require('./remote.js')
const screenshotDesk = require('./screenshot.js')
const strainDesk = require('./strain.js')
const meetPowerDesk = require('./meetpower.js')
const footprintDesk = require('./footprint.js')
const menuBarDesk = require('./menubar.js')
const macModeDesk = require('./macmode.js')
const cuKeyDesk = require('./cukey.js')
const toolProgressDesk = require('./toolprogress.js')
const inboxNoteDesk = require('./inboxnote.js')
const senders = require('./senders.js')
const screenpick = require('./screenpick.js')
const look = require('./look.js')
const { execFile } = require('node:child_process')
const fs = require('node:fs')
const crypto = require('node:crypto')
const os = require('node:os')
const path = require('node:path')
const crashes = require('./crashes.js')
const apiToken = require('./apitoken.js')
const screenHelper = require('./screenhelper.js')
const { floatWindow, zoomOf, floatResizer, fitWhileResizing } = require('./floatfit.js')

// Where Bridge AI's code is: inside the app when built, the repo next to this folder from source
// (BRIDGE_ROOT: another clone, from source only). A built app is always its own copy: nothing in the
// environment changes that (startgate.js refuses BRIDGE_ settings but a few).
const BUNDLED = app.isPackaged
const ROOT = app.isPackaged ? path.join(process.resourcesPath, 'app-root') : (process.env.BRIDGE_ROOT || path.resolve(__dirname, '..'))
const DATA = process.env.BRIDGE_HOME || path.join(os.homedir(), '.bridge-ai')
const CONFIG = (() => {
  const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return {} } }
  return { ...read(path.join(ROOT, 'config.example.json')), ...read(path.join(DATA, 'config.json')), ...read(path.join(ROOT, 'config.local.json')) }
})()
// Dev mode (npm run desktop:dev): the window shows the hot-reloading UI on the next port, so your
// edits appear without restarting or rebuilding the app.
const DEV = !app.isPackaged && process.env.BRIDGE_DEV === '1'
const PID = path.join(DATA, 'cache', 'server.pid')
const serverFlags = require('./serverflags.js')
// The smoke test's own Mac build (startgate.js, by its bundle id): its server gets its BRIDGE_ settings.
const SMOKE_BUILD = app.isPackaged && require('./startgate.js').smokeBuild(require('./startgate.js').bundleId())
// The built app's windows never run a script from a cache on disk (Chromium's HTTP cache and V8's code
// cache are in its profile, which any program running as you can write): no HTTP cache at all, and
// each window made with no code cache (v8CacheOptions), each emptied as the app starts. The page comes
// from its server as the build listed it each time (server/builtpage.js).
if (app.isPackaged) app.commandLine.appendSwitch('disable-http-cache')
// The app's own code-signing requirement (codesig.js), once: what each program in its copy is held
// to, and what the server holds its signing helper to (on the pipe, with the keys). Read from the app
// as it runs (its pid), not from its files on disk, which could be changed under it.
const codesig = require('./codesig.js')
let codeReqIs
const codeReq = () => (codeReqIs === undefined ? (codeReqIs = BUNDLED && IS_MAC_APP ? codesig.requirementOf(String(process.pid)) : null) : codeReqIs)
const IS_MAC_APP = process.platform === 'darwin'
const PORT = (Number(process.env.BRIDGE_PORT) || CONFIG.port || 7420) + (DEV ? 1 : 0)
const URL_BASE = `http://127.0.0.1:${PORT}`
// The server's own port (in dev the window shows the next one, whose hot-reloading UI passes its
// requests on to this).
const SERVER_PORT = PORT - (DEV ? 1 : 0)
// Bridge AI's key for its API (apitoken.js): sent with the app's own requests to its server, at this
// computer's address and the server's ports only, never another program's (built app: only once the
// server there has proved it's the one the app started, below); and its cookie, given to the app's
// windows before any of them opens (whenReady below), so each one's page is let in without ever
// holding either.
const apiKey = () => apiToken.read(DATA) || apiToken.ensure(DATA)
const ownServer = (u) => { try { const x = new URL(String(u)); return x.protocol === 'http:' && x.hostname === '127.0.0.1' && [PORT, SERVER_PORT].includes(Number(x.port)) } catch { return false } }
// Another of your computers' page, at its port here (served by this app's server: machinepages.js).
const machinePage = (u) => { try { const x = new URL(String(u)); return x.protocol === 'http:' && x.hostname === '127.0.0.1' && Object.values(machinePorts()).includes(Number(x.port)) } catch { return false } }
// This server's API, or another computer's through it (/m/<id>/api/: @screen takes the window's proof
// from there, server/machines.js personOf).
const API_PATH = /^(\/m\/[A-Za-z0-9_-]{1,20})?\/api\//
const bodySha = (b) => {
  if (b == null || b === '') return ''
  if (typeof b === 'string') return crypto.createHash('sha256').update(b, 'utf8').digest('hex')
  if (Buffer.isBuffer(b) || b instanceof Uint8Array) return b.byteLength ? crypto.createHash('sha256').update(b).digest('hex') : ''
  return null
}
const ownHeaders = (u, o) => {
  const headers = { ...(o.headers || {}), authorization: `Bearer ${apiKey()}` }
  const hasWin = Object.keys(headers).some((k) => k.toLowerCase() === 'x-bridge-window')
  if (!hasWin && rootOk && serverProven() && API_PATH.test(new URL(String(u)).pathname)) {
    const sha = bodySha(o.body)
    if (sha != null) {
      const mac = windowAuth.windowHeader(appKeys().window, o.method || 'GET', String(u), { at: `127.0.0.1:${SERVER_PORT}`, body: sha })
      if (mac) headers['X-Bridge-Window'] = mac
    }
  }
  return headers
}
const fetch = (u, o = {}) => globalThis.fetch(u, ownServer(u) && (!BUNDLED || gate.proven) ? { ...o, headers: ownHeaders(u, o) } : o)
// What's at the app's address (servergate.js): its server's ports and each linked computer's
// (machines.json, below), by any way a window reaches them, and another name for this computer at one.
const servergate = require('./servergate.js')
const { isServer: atServer, isAlias: atAlias } = servergate.addresses(() => [PORT, SERVER_PORT, ...Object.values(machinePorts())])
async function letInWindows() {
  try { await apiToken.letIn(session.defaultSession, { port: SERVER_PORT, token: apiKey() }) } catch (e) { console.warn(`Couldn't give the windows Bridge AI's key: ${e.message}`) }
}
// The app's own windows, told apart from any other program with the key (server/windowkey.js), and
// the key your saved signatures are sealed with (server/signstore.js), both made here and kept in the
// Keychain (safeStorage: macOS asks any other program before it can read it; a process running the
// app's code as plain Node has no safeStorage at all), handed to the server this app starts on a pipe
// of its own (fd 3: server/appkeys.js), never the environment, a file in the open or a page. Before
// it sends anything, the app checks the server is the one it started (it proves it has that start's
// own secret); one that isn't is started again by the app when it's the app's own, and otherwise gets
// nothing. Then each of its windows' requests to the server's /api carries a MAC of the window secret
// (added outside the page, so no page script ever has it), never the secret itself. windowauth.js.
const windowAuth = require('./windowauth.js')
let keys = null
// The app's own copy of Bridge AI (app-root) as it was built (rootlist.js, the list inside the app's
// archive): checked before the app starts a server or opens its keys, which it does neither of while
// the copy isn't as built (built app only: from source there's no list).
const rootList = require('./rootlist.js')
let rootOk = !BUNDLED
let rootAt = 0
let rootWhy = null
async function checkRoot() {
  if (!BUNDLED) return true
  let list = null
  try { list = fs.readFileSync(path.join(__dirname, 'app-root.list'), 'utf8') } catch { /* said below */ }
  // (Each program in it held to the app's own signature, where it has one: codesig.js.)
  const req = codeReq()
  const programs = req ? (rels) => codesig.failing(rels.map((r) => path.join(ROOT, r)), req).then((bad) => bad.map((f) => path.relative(ROOT, f).split(path.sep).join('/'))) : null
  const r = list ? await rootList.verify(ROOT, list, { programs }).catch((e) => ({ ok: false, error: e.message })) : { ok: false, missing: ['app-root.list'] }
  rootOk = r.ok
  rootAt = Date.now()
  rootWhy = r.ok ? null : r
  if (!r.ok) {
    const what = [...(r.changed || []), ...(r.added || []), ...(r.missing || [])]
    const line = `Bridge AI's own files aren't as they were built (${r.error || `${what.slice(0, 3).join(', ')}${what.length > 3 ? `, and ${what.length - 3} more` : ''}`}): it won't start its server or open its keys.`
    console.error(line)
    try { fs.mkdirSync(path.join(DATA, 'logs'), { recursive: true }); fs.appendFileSync(path.join(DATA, 'logs', 'desktop.log'), `${new Date().toISOString()} ${line}\n`) } catch { /* not this time */ }
  }
  return r.ok
}
// Bridge AI Screen (screenhelper.js, native/bridgescreen.swift): on a Mac, the helper app that alone
// holds Screen Recording, Accessibility and Input Monitoring, so the agents Bridge AI starts (which
// run as Bridge AI's, as a Terminal's programs run as Terminal's) never have them. Everything here
// that sees the screen or presses keys goes through it; the server reaches it through this app (fd 4,
// relay). Inside the built app (Contents/Helpers/Bridge AI Screen.app); from source, the one
// scripts/calltap.js built into native/bin. Started only once the app's copy is as built: the tools
// it runs are the copy's.
const SCREEN_HELPER = IS_MAC_APP ? (app.isPackaged
  ? path.join(path.dirname(process.execPath), '..', 'Helpers', 'Bridge AI Screen.app', 'Contents', 'MacOS', 'Bridge AI Screen')
  : path.join(ROOT, 'native', 'bin', 'Bridge AI Screen.app', 'Contents', 'MacOS', 'Bridge AI Screen')) : null
// A second copy never starts it: only your usual one sees the screen or presses keys. A second copy
// is one with a data folder or port of its own (BRIDGE_HOME, BRIDGE_PORT: startgate.js), or one
// whose home isn't your account's own (HOME or CFFIXED_USER_HOME set to another folder, which gives
// it another data folder and Electron profile): your home as macOS's user database says
// (os.userInfo, never the environment).
const ACCOUNT_HOME = (() => { try { return os.userInfo().homedir || null } catch { return null } })()
const SECOND_COPY = app.isPackaged && IS_MAC_APP && screenHelper.secondCopy({ env: process.env, home: ACCOUNT_HOME, userData: (() => { try { return app.getPath('userData') } catch { return '' } })() })
// A tool of Bridge AI Screen's, by its file (inside its app when built).
const screenTool = (name) => screenHelper.toolFile(name, { packaged: app.isPackaged, root: ROOT })
// Bridge AI Screen and its tools as built with this app: signed as the app is (its Developer ID team,
// or its own certificate's leaf), each under its own identifier. Checked before it's started (its
// app, and its seal) and again by its process once it's running, before it's told anything; and
// bridgekeys own-access by its process before it answers. A build signed ad hoc, or from source, has
// nothing to hold them to (codeReq null).
const screenReq = (ident) => { const r = codeReq(); return r && ident ? `identifier "${ident}" and ${r}` : null }
async function verifyScreen({ file, pid }) {
  if (!BUNDLED) return true
  // (Held to the app's own id: read first, never skipped for want of it.)
  if (IS_MAC && !(await bundleIdReady())) return false
  const req = screenReq(screenHelperId())
  if (!req) return true
  return codesig.holds(file ? SCREEN_APP : String(pid), req, { waits: file ? [20000, 60000] : [8000] })
}
const bridgeScreen = screenHelper.create({
  bin: () => {
    if (SECOND_COPY) throw Object.assign(new Error('second copy'), { code: 'second' })
    return SCREEN_HELPER && rootOk && fs.existsSync(SCREEN_HELPER) ? path.resolve(SCREEN_HELPER) : null
  },
  // Handing over (owngrants.js): what macOS lets Bridge AI itself do still and may be used meanwhile
  // (never one already handed over), and the tool's file to run as the app's own until then.
  own: () => (SECOND_COPY ? null : ownUsable()),
  toolFile: screenTool,
  verify: verifyScreen,
  onTrouble: (st) => screenTrouble(st),
  // (None in this build is trouble only once something's been handed to it; a second copy never is;
  // nor macOS stopping it once while you allow one (its Quit & Reopen): it's started again by itself;
  // a second stop in that step is said. Nor
  // its stopping as the app closes: an update's installer stops the app and Bridge AI Screen together
  // (install.sh), and the computer shutting down stops every app, often before the app hears. So a
  // stop is weighed a few seconds on (settleMs), once the app has heard it's closing, if it lives.)
  settleMs: 4000,
  quiet: (why) => why === 'second' || (why === 'missing' && !anyHanded()) || (['stopped', 'crashed'].includes(why) && (appClosing() || guideStop())),
  // Each start on record: who macOS counts as responsible for it (itself, once it's its own), how
  // it became so, and as what it runs (Diagnose Bridge AI Screen says the same, and more).
  onStart: (x) => { if (BUNDLED) desktopLog(`Bridge AI Screen started: pid ${x.pid}, responsible pid ${x.responsible ?? 'unknown'} (${x.responsible === x.pid ? 'its own' : 'not its own'}, ${x.how || 'unknown'}), ${x.id || 'no bundle id'}${x.team ? `, team ${x.team}` : ', signed ad hoc'}, ${x.bundle || 'unknown place'}.`) },
  // macOS gave it something since it started, which a running app gets only once it's started again.
  onRestart: (what) => { if (BUNDLED) desktopLog(`Bridge AI Screen started again by itself: macOS gives it ${what.join(', ')} now, which it couldn't use until it started again.`) },
})
// What macOS lets Bridge AI itself do now (looked at without asking): Screen Recording and
// Accessibility from Electron, posting and listening to keys from bridgekeys run as the app's own
// (own-access). Kept, looked at again with each look at the hand-over (keepOwnGrantsOff).
const ownSaid = { v: null, at: 0 }
// Its bundle id: the app's own with .screen after it (native/bridgescreen.plist, desktop/after-pack.js).
const screenHelperId = () => { const id = BUNDLE ? bundleId() : null; return id ? `${id}.screen` : null }
const SCREEN_APP = SCREEN_HELPER ? path.resolve(SCREEN_HELPER, '..', '..', '..') : null
// Code from the app's copy (app-root, outside its archive): only once the copy is as built.
// Built app: held as it loads to the list in the app's own archive (heldroot.js: each file's
// SHA-256, checked against the bytes Node loads, and every file those import too), so a file written
// into app-root after the copy was checked never runs as the app. With no such check on this Node,
// nothing of app-root is loaded.
const heldRoot = require('./heldroot.js')
const rootHeld = () => {
  if (!BUNDLED) return true
  if (heldRoot.isHeld()) return true
  try { return heldRoot.hold(ROOT, fs.readFileSync(path.join(__dirname, 'app-root.list'), 'utf8'), { also: [path.join(process.resourcesPath, 'app.asar'), path.join(process.resourcesPath, 'app.asar.unpacked')] }) } catch { return false }
}
const rootImport = (rel) => (rootOk && rootHeld() ? import(require('node:url').pathToFileURL(path.join(ROOT, rel)).href) : Promise.reject(new Error('Bridge AI\'s own files aren\'t as built')))
// The smoke test's own build only (scripts/smoke.js; startgate.js lets its BRIDGE_ settings in, no
// release's): the check above inside Electron's own main process, with shared/autoupdate.js's listed
// hash made wrong, as if the file had changed since: it must be refused, and another file loaded.
if (SMOKE_BUILD && process.env.BRIDGE_SMOKE_HELD) {
  const out = {}
  try {
    const list = fs.readFileSync(path.join(__dirname, 'app-root.list'), 'utf8').split('\n').map((l) => (l.split('\t')[2] === 'shared/autoupdate.js' ? l.replace(/^[0-9a-f]{64}/, '0'.repeat(64)) : l)).join('\n')
    out.held = heldRoot.hold(ROOT, list, { also: [path.join(process.resourcesPath, 'app.asar'), path.join(process.resourcesPath, 'app.asar.unpacked')] })
  } catch (e) { out.error = e.message }
  app.once('ready', async () => {
    // (Straight from the copy, not rootImport: this runs before the app has checked it.)
    const imp = (rel) => { const u = require('node:url').pathToFileURL(path.join(ROOT, rel)).href; return import(u).then(() => 'loaded', (e) => e.code || e.message) }
    out.changed = await imp(path.join('shared', 'autoupdate.js'))
    out.other = await imp(path.join('shared', 'places.js'))
    try { fs.writeFileSync(process.env.BRIDGE_SMOKE_HELD, JSON.stringify(out)) } catch { /* said by its absence */ }
    app.exit(0)
  })
}
const CHANGED = () => {
  const what = [...(rootWhy?.changed || []), ...(rootWhy?.added || []), ...(rootWhy?.missing || [])]
  return `Bridge AI's own files have changed since it was built${what.length ? ` (${what.slice(0, 2).map((f) => `<code>${f.replace(/[<>&]/g, '')}</code>`).join(', ')}${what.length > 2 ? `, and ${what.length - 2} more` : ''})` : ''}, so it won't start its server or open your keys.<br>Install Bridge AI again, then open it.`
}
// (The server listens where the app talks to it, 127.0.0.1:<its port>, and nowhere else: listen.)
// (And never opened while the app's own copy isn't as built: checkRoot.)
const appKeys = () => {
  if (!rootOk) throw new Error('Bridge AI\'s own files aren\'t as built')
  // (Sealed for this data folder only: profile.)
  const profile = (() => { try { return fs.realpathSync(DATA) } catch { return path.resolve(DATA) } })()
  return (keys ||= windowAuth.keysAt(path.join(app.getPath('userData'), 'signing-keys'), electron.safeStorage, { listen: { host: '127.0.0.1', port: SERVER_PORT }, profile }))
}
// Checked now: the server the app started, over the connection the app itself makes to it (built
// app: servergate.js holds everything back until it has, and checks again before each page loads),
// or, from source (no pipe: npm and node --watch don't pass it on), one that has the app's window
// secret (given once, the first time).
// (A proof that isn't answered in time is tried again for a while, and never taken for another
// program's: windowauth.js proof, servergate.js.)
const gate = servergate.create({
  bundled: BUNDLED,
  isServer: atServer,
  isAlias: atAlias,
  prove: () => windowAuth.proof({ port: SERVER_PORT, launch: appKeys().launch }),
})
let devProven = false
const serverProven = () => (BUNDLED ? gate.proven : devProven)
async function proveServer() {
  if (BUNDLED) return gate.check()
  devProven = await windowAuth.hello(fetch, `http://127.0.0.1:${SERVER_PORT}`, appKeys().window, { tofu: true })
  return devProven
}
// The server checked lost (its feed went): nothing goes to its address until it proves itself again.
function serverGone() { gate.set(false); devProven = false }
// Every request the windows make to the server's address (servergate.js): held back while it isn't
// proven (a page waits for it to prove itself again). And each window request's MAC is over its body
// too: its SHA-256 from what Electron will send, then the header added (onBeforeSendHeaders), by the
// request's id. One whose body the app can't read (a file, a blob) goes without, and isn't taken as
// the window's.
const bodies = new Map() // request id -> its body's SHA-256
// Windows whose page was held back (other than the main one, which connect() looks after): opened
// again once the server has proved itself. webContents -> the address it was opening.
const held = new Map()
function windowsSendSecret() {
  // (And another computer's API through this one, at any of its ports here: no port named is any.)
  const urls = [...[...new Set([PORT, SERVER_PORT])].map((p) => `http://127.0.0.1:${p}/api/*`), 'http://127.0.0.1/m/*']
  // Every request any window makes (any address, any port, a WebSocket too), decided by the gate.
  // A page held back (ERR_BLOCKED_BY_CLIENT): the main window says why (another program's answer),
  // or that Bridge AI is starting (no answer yet), and connect() goes on from there; any other
  // window opens it again once the server has proved itself (one with retries of its own, a
  // device's window or Remote Screen's, carries on with them too).
  servergate.wire(gate, {
    session: session.defaultSession,
    app,
    after: (d, r) => {
      if (r.cancel || !(ownServer(d.url) || machinePage(d.url)) || !API_PATH.test(new URL(d.url).pathname)) return
      if (bodies.size > 500) bodies.clear()
      bodies.set(d.id, windowAuth.bodyHash(d.uploadData))
    },
    blocked: (wc, url) => {
      const w = BrowserWindow.fromWebContents(wc)
      if (!w || w.isDestroyed()) return
      if (w === win) w.loadURL(splash(gate.wrong() ? NOT_OURS : STARTING)).catch(() => {})
      else if (atServer(url)) held.set(wc, url)
    },
  })
  gate.onProven(() => {
    for (const [wc, url] of held) { held.delete(wc); if (!wc.isDestroyed()) wc.loadURL(url).catch(() => {}) }
  })
  app.on('web-contents-created', (_e, wc) => { wc.on('destroyed', () => held.delete(wc)) })
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls }, (d, cb) => {
    const h = d.requestHeaders
    for (const k of Object.keys(h)) if (k.toLowerCase() === 'x-bridge-window') delete h[k]
    const body = bodies.has(d.id) ? bodies.get(d.id) : ''
    bodies.delete(d.id)
    // (At another computer's port here, over that port: the server checks it as it came in.)
    const own = ownServer(d.url)
    const at = own ? `127.0.0.1:${SERVER_PORT}` : machinePage(d.url) ? new URL(d.url).host : null
    const mac = serverProven() && at && API_PATH.test(new URL(d.url).pathname) && body != null ? windowAuth.windowHeader(appKeys().window, d.method, d.url, { at, body }) : null
    if (mac) h['X-Bridge-Window'] = mac
    cb({ requestHeaders: h })
  })
}
const SHORTCUT = CONFIG.desktop?.shortcut || 'Alt+CommandOrControl+A'
const IS_MAC = process.platform === 'darwin'

// Dev gets its own name, and with it its own profile, so the dev window can run next to the
// installed app instead of focusing it.
app.setName(DEV ? 'Bridge AI Dev' : 'Bridge AI')
// A separate data folder (BRIDGE_HOME) is a separate Bridge AI: give it its own window profile so it
// can run next to your usual one.
if (process.env.BRIDGE_HOME) app.setPath('userData', path.join(DATA, 'desktop'))
if (!app.requestSingleInstanceLock()) { app.quit(); return }
const STATE = path.join(app.getPath('userData'), 'window.json')

let win = null
let startedServer = false
// A meeting recording in the window: closing it hides it instead, so the recording goes on.
let recording = false
let recorder = null // the webContents of the window recording a meeting (bridge:recording)
let recorderMeeting = null // the meeting it says it records (its id), as the server confirms it
let callLookAt = { at: 0, app: null } // the app's own window asked which meeting a call is (bridge:call-look)
// What the server says now (its own code, checked as it loads: lockdown.js) of the meeting
// recording, with the call apps it found on it (calls.js, its own detection), and the calls on now:
// asked at most every 2 seconds, and only while one of the app's windows says it records or just
// asked about a call. Never what a page says.
let serverSaid = { at: 0, recording: null, calls: [] }
let serverAsking = null
function askServerCalls() {
  if (serverAsking) return serverAsking
  serverAsking = (async () => {
    try {
      const r = await fetch(`${URL_BASE}/api/calls`)
      const j = r.ok ? await r.json() : null
      const rec = j?.recording
      const cw = rec?.callWindow
      serverSaid = { at: Date.now(), recording: rec && rec.status === 'recording' && typeof rec.id === 'string' ? { id: rec.id, callApps: Array.isArray(rec.callApps) ? rec.callApps.filter((x) => typeof x === 'string') : [], callWindow: cw && typeof cw.app === 'string' && Number.isInteger(cw.id) ? { app: cw.app, id: cw.id } : null } : null, calls: Array.isArray(j?.calls) ? j.calls.filter((c) => c && !c.browser && typeof c.app === 'string').map((c) => c.app) : [] }
    } catch { serverSaid = { at: Date.now(), recording: null, calls: [] } } finally { serverAsking = null }
  })()
  return serverAsking
}
setInterval(() => { if ((recorder && !recorder.isDestroyed()) || Date.now() - callLookAt.at < 20_000) askServerCalls().catch(() => {}) }, 2000).unref?.()
const serverFresh = () => Date.now() - serverSaid.at < 6000
// The meeting one of the app's own windows records, as the server says it's recording now.
const recordingConfirmed = () => !!recorder && !recorder.isDestroyed() && !!recorderMeeting && serverFresh() && serverSaid.recording?.id === recorderMeeting
// What the server may look at on a call app's window, through Bridge AI Screen (screenhelper.js
// relayAllows): the words on it and its faces only while that meeting records with that app as the
// server found it (never with no call app: a meeting in a room); a browser (whose biggest window can
// be any tab) only at its call's window, as the server's own detection picked it (calls.js
// callWindow, which this app lets run only then too). Its windows' titles while it records too, or for
// 20 seconds after one of the app's windows asked which meeting a call is, for a call app the server
// found on a call now; never a browser's.
const nameOf = (id) => (screenHelper.CALL_APPS.has(id) ? screenHelper.CALL_APPS.get(id) : null)
const isBrowser = (id) => screenHelper.BROWSER_IDS.has(id)
const callLooks = {
  recording: (ids, { window = null } = {}) => {
    if (!recordingConfirmed() || !ids.length) return false
    const { callApps, callWindow } = serverSaid.recording
    if (!callApps.length || !ids.every((id) => !!nameOf(id) && callApps.includes(nameOf(id)))) return false
    if (!ids.some(isBrowser)) return true
    return window != null && !!callWindow && window === callWindow.id && ids.every((id) => nameOf(id) === callWindow.app)
  },
  pick: (ids) => recordingConfirmed() && ids.length > 0 && serverSaid.recording.callApps.length > 0 && ids.every((id) => isBrowser(id) && serverSaid.recording.callApps.includes(nameOf(id))),
  titles: (ids) => ids.length > 0 && !ids.some(isBrowser) && (callLooks.recording(ids) || (Date.now() - callLookAt.at < 20_000 && serverFresh() && ids.every((id) => !!nameOf(id) && serverSaid.calls.includes(nameOf(id)) && (!callLookAt.app || nameOf(id) === callLookAt.app)))),
}
let screenPick = null // what the app answers a page asking for a screen (screenpick.js)
// Watch a screen on macOS 15 and later: macOS's own picker, until a screen has been taken here
// another way (screenWay: screenpick.js install, which gives it up for the rest of this run).
const MAC_PICKER = IS_MAC && Number(String(process.getSystemVersion?.() || '0').split('.')[0]) >= 15
let screenWay = null
let quitting = false
let reopened = 0 // when the window was last opened again after its page went away

// Apps opened from the Dock or a launcher get a bare PATH; ask a login shell for the user's real
// one (node and the agent CLIs live there). Windows apps get the full PATH already.
function loginPath() {
  if (process.platform === 'win32') return Promise.resolve(process.env.PATH)
  return new Promise((resolve) => {
    execFile(process.env.SHELL || '/bin/sh', ['-lic', 'printf "%s" "$PATH"'], { timeout: 8000 }, (err, out) => resolve(err ? process.env.PATH : out.trim().split('\n').pop()))
  })
}

// Something answers at the app's address (/api/health needs no key: none goes there before the server
// proves itself).
async function serverUp() {
  try { const r = await fetch(`${URL_BASE}/api/health`, { signal: AbortSignal.timeout(1500) }); return r.ok } catch { return false }
}

// From source the server needs your shell's PATH to find node, so look it up while the app is
// still launching. The built app runs on its own Node and starts right away; the server looks up
// your PATH itself, in the background, for the agents.
const PATH_READY = app.isPackaged ? null : loginPath()

// On a Mac the server runs on the app's Helper, and so does everything it runs as Node (the
// terminal host, the `node` it gives agents). A Node process that names itself (process.title)
// checks in with macOS as the app its executable belongs to: on Bridge AI's own executable, macOS
// then takes the terminal host for Bridge AI still open after a restart and won't open the app
// ("can't be opened", -600). The Helper is a background-only app of its own.
const NODE_BIN = (() => {
  if (!IS_MAC || !BUNDLED) return process.execPath
  const name = path.basename(process.execPath)
  const helper = path.join(path.dirname(process.execPath), '..', 'Frameworks', `${name} Helper.app`, 'Contents', 'MacOS', `${name} Helper`)
  return fs.existsSync(helper) ? path.resolve(helper) : process.execPath
})()

// false: not started, as the app's own copy isn't as built (checkRoot, checked again for each start),
// or its list or lockdown.js can't be handed over as built, and the main window says so.
async function startServer() {
  if (BUNDLED && !(await checkRoot())) {
    if (win && !win.isDestroyed()) win.loadURL(splash(CHANGED())).catch(() => {})
    tryLater('wasn\'t started: its own files didn\'t check out')
    return false
  }
  // (Built app: only what the server and what it starts need of the environment: serverflags.js.)
  const env = BUNDLED ? serverFlags.serverEnv({ ...process.env, PATH: USER_PATH }, { smoke: SMOKE_BUILD }) : { ...process.env, PATH: PATH_READY ? await PATH_READY : process.env.PATH }
  // Built app: run the bundled server on Electron's Node. It keeps running when the window
  // closes, like `npm start`, so agents carry on; quit it from the Bridge AI menu.
  // (With SIGUSR1 kept from opening Node's inspector: serverflags.js.)
  // (The copy's list, from the app's own archive, and lockdown.js from its bytes as checked against
  // it: serverflags.js. Either not as built, and no server starts.)
  let listText = null
  let lockdown = null
  if (BUNDLED) {
    try {
      listText = fs.readFileSync(path.join(__dirname, 'app-root.list'), 'utf8')
      lockdown = serverFlags.lockdownOf(ROOT, listText)
    } catch (e) {
      desktopLog(`The server wasn't started: ${e.message}`)
      if (win && !win.isDestroyed()) win.loadURL(splash(CHANGED())).catch(() => {})
      tryLater('wasn\'t started: its list of its own files, or lockdown.js, didn\'t check out')
      return false
    }
  }
  const [cmd, args] = BUNDLED
    ? [NODE_BIN, serverFlags.serverArgs(ROOT, { lockdown })]
    : [process.platform === 'win32' ? 'node.exe' : 'node', ['scripts/start.js', ...(DEV ? ['dev'] : [])]]
  if (BUNDLED) env.ELECTRON_RUN_AS_NODE = '1'
  // The app's keys (above), on the server's fd 3, with a secret for this start only. From source (npm
  // run desktop:dev) the server runs under npm and node --watch, which don't pass a pipe on: there it
  // takes the first window secret the app gives (BRIDGE_WINDOW_TOFU), once, and then only that.
  const given = BUNDLED ? appKeys().forStart({ code: codeReq() }) : null
  delete env.BRIDGE_WINDOW_FD
  delete env.BRIDGE_WINDOW_TOFU
  delete env.BRIDGE_SCREEN_FD
  if (BUNDLED) env.BRIDGE_WINDOW_FD = '3'
  else env.BRIDGE_WINDOW_TOFU = '1'
  // Bridge AI Screen, for the tools the server runs that see the screen or press keys (a call's
  // window, control from your devices, Extract Text's picker): its own pipe, fd 4, which this app
  // passes on (screenhelper.js relay). Only the server this app started has it.
  const screenPipe = BUNDLED && IS_MAC
  if (screenPipe) env.BRIDGE_SCREEN_FD = '4'
  // The copy's list, for the server to hold each file of its own code to as it loads it
  // (server/lockdown.js): on a pipe of its own (fd 5), never a file, with its SHA-256 in the server's
  // environment. A Mac app's server without it doesn't run.
  delete env.BRIDGE_ROOT_LIST
  delete env.BRIDGE_ROOT_FD
  delete env.BRIDGE_ROOT_LIST_SHA256
  delete env.BRIDGE_CODE_REQ
  if (BUNDLED) {
    env.BRIDGE_ROOT_FD = String(serverFlags.ROOT_FD)
    env.BRIDGE_ROOT_LIST_SHA256 = serverFlags.sha256(listText)
    // (The app's own code-signing requirement, which the native addons it loads are held to as they
    // load: lockdown.js. Not a secret: it's in the app's signature.)
    if (codeReq()) env.BRIDGE_CODE_REQ = codeReq()
  }
  // What it prints goes in logs/server.log, for a crash report's last lines.
  const log = crashes.serverLog(DATA)
  const child = require('node:child_process').spawn(cmd, args, { cwd: ROOT, env, detached: true, stdio: ['ignore', log, log, ...(BUNDLED ? ['pipe', screenPipe ? 'pipe' : 'ignore', 'pipe'] : [])], windowsHide: true })
  if (BUNDLED) { try { child.stdio[3].on('error', () => {}); child.stdio[3].end(given) } catch { /* it reads none, and the windows can't sign */ } }
  if (BUNDLED) { try { child.stdio[serverFlags.ROOT_FD].on('error', () => {}); child.stdio[serverFlags.ROOT_FD].end(listText) } catch { /* it reads none, and doesn't run */ } }
  if (screenPipe && child.stdio[4]) { child.stdio[4].on('error', () => {}); bridgeScreen.relay(child.stdio[4], { controlOn: () => !!remote?.controlOn(), looks: callLooks }) }
  // (What Bridge AI itself is allowed, looked at again as each server starts: owngrants.js.)
  setTimeout(() => keepOwnGrantsOff({ full: true }), 2000)
  if (typeof log === 'number') try { fs.closeSync(log) } catch { /* the server has its own copy */ }
  // Same pid file as `npm start`, so `npm run stop` and "Quit and Stop Agents" both find it.
  if (BUNDLED) try { fs.mkdirSync(path.dirname(PID), { recursive: true }); fs.writeFileSync(PID, String(child.pid)) } catch { /* not fatal */ }
  serverChild = child
  // Ended without being asked to, while this app runs: written down, to offer a report once it's back,
  // and started again (restartServer).
  child.on('exit', (code, signal) => {
    if (serverChild === child) serverChild = null
    if (stoppingServer) return
    crashes.note(crashes.fromServerExit(code, signal), { base: URL_BASE, data: DATA, version: app.getVersion(), fetch }).catch(() => {})
    if (BUNDLED && !quitting && !relaunching && (signal ? !STOPS.includes(signal) : code !== 0)) restartServer().catch(() => {})
  })
  child.unref()
  startedServer = true
  return true
}
let stoppingServer = false
// The server this app started, while it runs (null once it has ended).
let serverChild = null
// What asks the server to stop (an update, `npm run stop`, the computer shutting down): it isn't
// started again for those, nor when it ends by itself without an error.
const STOPS = ['SIGTERM', 'SIGINT', 'SIGHUP']
// The server ended by itself (a crash, an error, killed outright): started again while the app runs,
// three times in five minutes at most, and checked as at the start: the main window shows its page
// again once it proves itself (its other windows reconnect by themselves: servergate.js), another
// program's answer said as such, one that doesn't answer said too (showServer). One that doesn't come
// back, or a fourth time in five minutes, is said in the main window, with Restart (RESTART), and
// tried again by itself later (LATER_MS, longer each time up to an hour): a computer you reach from
// your phone or another computer often has no one at it to click Restart, and one that gave up for
// good stays out of reach until someone does. Each time is written in logs/desktop.log.
const restarts = []
const LATER_MS = [5, 15, 30, 60].map((m) => m * 60_000)
let later = null // the try after giving up for now
let laterN = 0
function desktopLog(line) { try { fs.mkdirSync(path.join(DATA, 'logs'), { recursive: true }); fs.appendFileSync(path.join(DATA, 'logs', 'desktop.log'), `${new Date().toISOString()} ${line}\n`) } catch { /* not this time */ } }
function tryLater(why) {
  desktopLog(`Bridge AI's server ${why}; trying again in ${Math.round(LATER_MS[Math.min(laterN, LATER_MS.length - 1)] / 60_000)} minutes.`)
  clearTimeout(later)
  later = setTimeout(() => { later = null; restarts.length = 0; connect().catch(() => {}) }, LATER_MS[Math.min(laterN++, LATER_MS.length - 1)])
  later.unref?.()
}
const RESTART_BUTTON = () => `<button onclick="document.title='${RESTART}'" style="-webkit-app-region:no-drag;margin-top:14px;padding:8px 18px;border:0;border-radius:8px;background:#3b6df5;color:#fff;font:inherit;cursor:pointer">Restart</button>`
const NOT_BACK = () => `Bridge AI's server stopped and didn't come back.<br>${RESTART_BUTTON()}`
function notBack() { if (win && !win.isDestroyed()) win.loadURL(splash(NOT_BACK())).catch(() => {}) }
async function restartServer() {
  const now = Date.now()
  while (restarts.length && now - restarts[0] > 5 * 60_000) restarts.shift()
  if (restarts.length >= 3) { tryLater('stopped 3 times in 5 minutes'); return notBack() }
  restarts.push(now)
  await new Promise((r) => setTimeout(r, 500))
  if (quitting || stoppingServer || serverChild || await serverUp() || serverChild) return
  if (!(await startServer())) return
  for (let i = 0; i < 300 && !(await serverUp()); i++) await new Promise((r) => setTimeout(r, 100))
  if (!(await serverUp())) { tryLater('didn\'t come back'); return notBack() }
  laterN = 0
  if (win && !win.isDestroyed() && (!(await proveServer()) || !isLocal(win.webContents.getURL()))) await showServer()
}
// The Restart on that page (and on the one saying the server isn't answering): the page's title set
// to this, only from the main window's own page of that (a data: page of the app's), never from a
// page of the server's address.
const RESTART = 'bridge-ai-restart-server'
function restartAsked(title) {
  if (title !== RESTART || !win || win.isDestroyed() || !win.webContents.getURL().startsWith('data:')) return
  restarts.length = 0
  win.loadURL(splash(STARTING)).catch(() => {})
  connect().catch(() => {})
}

function loadBounds() {
  try { return JSON.parse(fs.readFileSync(STATE, 'utf8')) } catch { return { width: 1500, height: 960 } }
}
function saveBounds() {
  if (!win || win.isMinimized()) return
  try { fs.writeFileSync(STATE, JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })) } catch { /* ignore */ }
}

// The app's own pages, and another computer's at its own port (senders.js), which the server keeps
// in machines.json (server/machinepages.js): read again whenever it changes. isLocal: anything this
// app's server serves, at either.
const MACHINES = path.join(DATA, 'machines.json')
let ports = { at: 0, map: {} }
const machinePorts = () => {
  try {
    const at = fs.statSync(MACHINES).mtimeMs
    if (at !== ports.at) ports = { at, map: Object.fromEntries((JSON.parse(fs.readFileSync(MACHINES, 'utf8')).machines || []).filter((m) => m.state === 'linked' && Number.isInteger(m.port)).map((m) => [m.id, m.port])) }
  } catch { /* none linked yet */ }
  return ports.map
}
const pages = senders.create(PORT, { ports: machinePorts, proven: () => gate.proven })
const isLocal = pages.local
// A frame in a window (a project's app in Preview, another computer's page in a tab) never moves the
// window: only the window's own page does (initiator: the frame that asked; a frame has a parent).
// One it sends out of the app opens in its own app, as before. No initiator (that frame gone since)
// counts as a frame's.
const byFrame = (e) => { try { return !e?.initiator || !!e.initiator.parent } catch { return true } }
// A redirect while a window's page loads: one out of the app refused and opened in its own app, as a
// link is; one a frame in it asked for refused (senders.js redirect).
const redirects = (e, url) => pages.redirect(e, url, (to) => openOutside(to))
// Every message from a page is checked first: only this computer's own page, but for what a window
// showing another computer needs too, and the Allow access tile's own (senders.js MACHINE, SELF).
const ipc = pages.guard(ipcMain, { refused: (ch, e) => console.warn(`Refused ${ch} from ${e?.senderFrame?.url || 'a frame that has gone'}: not this computer's own page`) })
// A picture of part of the window (the Preview tab's app), for sending to an agent. Only this
// window, only a rectangle of it, only when the page asks.
ipc.handle('bridge:capture', async (e, r) => {
  if (!fromApp(e)) return null
  const w = BrowserWindow.fromWebContents(e.sender)
  if (!w || !r) return null
  const rect = { x: Math.max(0, Math.round(r.x)), y: Math.max(0, Math.round(r.y)), width: Math.max(1, Math.round(r.width)), height: Math.max(1, Math.round(r.height)) }
  return (await w.webContents.capturePage(rect)).toPNG().toString('base64')
})
// Links out of the app open in their own apps, but only web, mail and Mail's message links: file:,
// smb: and other schemes can mount a network share or start a program (senders.js OUTSIDE).
const openOutside = (u) => { try { if (senders.OUTSIDE.has(new URL(u).protocol)) shell.openExternal(u) } catch { /* not a link */ } }
// A link a page opens in a new window: out of the app as above, and a file the app's server serves
// (Files' and a picture's Open in a new tab, a chat's attachment) in the browser, which shows it as
// a tab would; it did nothing here, as only the app's own pages were kept from going out
// (senders.js opens: from another computer's window, only that computer's). Never in a window of
// the app's. w: the window it's for.
const openLink = (w) => ({ url }) => { if (pages.opens(url, w.webContents.getURL())) shell.openExternal(url); return { action: 'deny' } }
// Back and Forward from the mouse's side buttons, which Windows hands the app as commands, and from
// a swipe on a Mac's trackpad (with Swipe between pages set to two or three fingers): to the page, as
// its own ‹ and › (src/backForward.js; the page takes the buttons themselves on a Mac and Linux).
function backForward(w) {
  const go = (dir) => { if (!w.isDestroyed()) w.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent('bridge-nav', { detail: '${dir}' }))`).catch(() => {}) }
  w.on('app-command', (_e, cmd) => { if (cmd === 'browser-backward') go('back'); else if (cmd === 'browser-forward') go('forward') })
  w.on('swipe', (_e, dir) => { if (dir === 'right') go('back'); else if (dir === 'left') go('forward') })
}

// Shown for the second or so while the server starts: the logo and a line of text.
const LOGO = (() => { for (const f of ['dist/mark.svg', 'public/mark.svg']) { try { return fs.readFileSync(path.join(ROOT, f), 'utf8') } catch { /* next */ } } return '' })()
function splash(text) {
  const bg = nativeTheme.shouldUseDarkColors ? '#0f1115' : '#eef0f3'
  const fg = nativeTheme.shouldUseDarkColors ? '#a9b0bf' : '#4a5263'
  const logo = LOGO ? `<div style="width:64px;height:64px;margin:0 auto 16px;border-radius:15px;overflow:hidden;box-shadow:0 10px 30px rgb(0 0 0 / .25)">${LOGO.replace('<svg ', '<svg width="64" height="64" ')}</div>` : ''
  return `data:text/html;charset=utf-8,${encodeURIComponent(`<html><body style="margin:0;height:100vh;display:grid;place-items:center;background:${bg};color:${fg};font:14px -apple-system,system-ui,sans-serif;-webkit-app-region:drag"><div style="text-align:center">${logo}${text}</div></body></html>`)}`
}

async function createWindow() {
  const b = loadBounds()
  win = new BrowserWindow({
    width: b.width, height: b.height, x: b.x, y: b.y, minWidth: 420, minHeight: 500,
    title: 'Bridge AI',
    ...(IS_MAC ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 17 } } : { autoHideMenuBar: true }),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f1115' : '#eef0f3',
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, v8CacheOptions: 'none' },
  })
  if (b.maximized) win.maximize()
  win.once('ready-to-show', () => win.show())
  for (const ev of ['resize', 'move', 'close']) win.on(ev, saveBounds)
  win.on('close', (e) => { if (recording && !quitting) { e.preventDefault(); win.hide() } })
  // With an agent open in its own window, closing this one doesn't end the app; forget it so the
  // Dock icon, the shortcut or Bring back opens a new one.
  const self = win
  win.on('closed', () => { if (win === self) win = null })
  win.on('session-end', shuttingDown) // Windows: shutting down, restarting or signing out

  // Links to anything but the app open in their own apps (Teams, Outlook, Mail, the browser), and a
  // file the app shows, opened in a new tab, in the browser.
  win.webContents.setWindowOpenHandler(openLink(win))
  backForward(win)
  win.webContents.on('will-navigate', (e, url) => { if (!isLocal(url) && !url.startsWith('data:')) { e.preventDefault(); openOutside(url) } else if (byFrame(e)) e.preventDefault() })
  win.webContents.on('will-redirect', redirects)
  // Its title as the page says it (what waits on you, and which computer it is, for the Dock's and
  // the Window menu's list of windows); the count also goes on the Dock's badge.
  win.webContents.on('page-title-updated', (e, title) => { e.preventDefault(); win?.setTitle(title); updateBadge(title) })
  // (Restart, from the main window's own page saying its server didn't come back: RESTART.)
  win.webContents.on('page-title-updated', (_e, title) => restartAsked(title))
  win.webContents.on('did-fail-load', (_e, code) => { if (code !== -3) setTimeout(connect, 1500) })
  // The page went away (a crash, out of memory): written down, and opened again, which then offers
  // to report it. Ended from outside, it's opened again without a report. At most once a minute,
  // so a page that can't stay up doesn't go round and round.
  win.webContents.on('render-process-gone', (_e, d) => {
    if (quitting || d?.reason === 'clean-exit') return
    const c = crashes.fromWindowGone(d)
    if (c) crashes.note(c, { base: URL_BASE, data: DATA, version: app.getVersion(), fetch }).catch(() => {})
    if (Date.now() - reopened > 60000) { reopened = Date.now(); setTimeout(() => { if (self && !self.isDestroyed()) self.webContents.reload() }, 1000) }
  })

  await connect()
}

// The server outlives the window, so the one on the port can be left over from an older build or
// another copy of the app (an update that couldn't stop it, a copy run from elsewhere). Its code is
// the old one, so stop it and start this app's own. Agents carry on (in the terminal host, or in
// herdr); with Keep agents running off (Settings › General), built-in ones resume.
// A server you run from source (npm start) is left alone.
async function replaceStale() {
  if (!BUNDLED) return
  const mine = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) } catch { return {} } })()
  const theirs = await whoAnswers()
  if (theirs?.bundled === false || (theirs?.bundled && theirs.version === app.getVersion() && theirs.build === (mine.bridgeBuild || null))) return
  // Only the server this app's data folder says it last started (its pid file), and only if it's the
  // app's own bundled one: never a pid that whatever answers names (it could name another copy's).
  const pid = pidFile()
  if (!bundledServer(pid)) return
  try { process.kill(pid, 'SIGTERM') } catch { return }
  for (let i = 0; i < 50 && await serverUp(); i++) await new Promise((r) => setTimeout(r, 100))
}
// Who answers at the app's address, as it says itself (its version, whether it's a built app's):
// /api/health, which needs no key (none goes there before the server proves itself).
async function whoAnswers() {
  try { const r = await fetch(`${URL_BASE}/api/health`, { signal: AbortSignal.timeout(1500) }); return r.ok ? await r.json() : null } catch { return null }
}
const pidFile = () => { try { return Number(fs.readFileSync(PID, 'utf8')) || null } catch { return null } }
// Whether pid (the pid file's) is a bundled server of the app's own (its command line:
// app-root/server/index.js; Windows can't be asked here), and never the one this app is running now.
function bundledServer(pid) {
  if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid || pid === serverChild?.pid) return false
  if (process.platform === 'win32') return true // (the pid file's, written as the app started it)
  try { return /app-root[\\/]server[\\/]index\.js/.test(require('node:child_process').execFileSync('/bin/ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' })) } catch { return false }
}
// A server of the app's own (Bridge AI's bundled one, by its command line) that answers the proof
// without this start's secret (started by an older run, by hand, or not handed the app's keys):
// stopped, so the app starts its own. Never one that only answered slowly (a busy start, a Mac
// waking up: servergate.js), nor the one this app started; anything else on the port is left alone,
// and gets nothing from the app's windows.
async function replaceUnproven() {
  if (!gate.wrong()) return
  const pid = pidFile() // (never what the answer says: replaceStale)
  if (!bundledServer(pid)) return
  try { process.kill(pid, 'SIGTERM') } catch { return }
  for (let i = 0; i < 50 && await serverUp(); i++) await new Promise((r) => setTimeout(r, 100))
  if (await serverUp()) return
  if (!(await startServer())) return
  for (let i = 0; i < 300 && !(await serverUp()); i++) await new Promise((r) => setTimeout(r, 100))
  await proveServer()
}

// An agent in a window of its own (the ⧉ button in its header), one window per agent. Only the
// app's own pages can ask, and only for the app's own page.
const pops = new Map() // paneId -> BrowserWindow
const machineWins = new Map() // machine id ('' for this one) -> BrowserWindow
// Where each device's window was, to open it there again (the main window's is in window.json).
const DEVICE_STATE = path.join(app.getPath('userData'), 'device-windows.json')
const deviceBounds = () => { try { return JSON.parse(fs.readFileSync(DEVICE_STATE, 'utf8')) } catch { return {} } }
function saveDeviceBounds(key, w) {
  if (w.isDestroyed() || w.isMinimized()) return
  try { fs.writeFileSync(DEVICE_STATE, JSON.stringify({ ...deviceBounds(), [key]: { ...w.getNormalBounds(), maximized: w.isMaximized() } })) } catch { /* ignore */ }
}
// The app's own pages. Another device's pages (at their own port: senders.js) only get windows
// (fromAny), and a page an agent made (/api/...) gets nothing.
const fromApp = (e) => pages.own(e)
const fromAny = (e) => !!pages.from(e)
// A window of its own (an agent popped out, another of your computers) whose page went away (a crash,
// out of memory, ended while the window was in the background): opened again, as the main window's
// is, at most once a minute. It was left blank or frozen until it was closed.
function comesBack(w) {
  let at = 0
  w.webContents.on('render-process-gone', (_e, d) => {
    if (quitting || d?.reason === 'clean-exit' || Date.now() - at < 60000) return
    at = Date.now()
    setTimeout(() => { if (!w.isDestroyed()) w.webContents.reload() }, 1000)
  })
}
ipc.handle('bridge:popout', (e, { paneId, title, machine } = {}) => {
  if (!fromAny(e) || typeof paneId !== 'string' || !paneId || paneId.length > 200) return false
  // An agent on another of your devices (machines.js) opens through it too, at its own port. A
  // window showing that device pops out only its own.
  const sent = pages.from(e)
  if (sent.kind === 'machine') machine = sent.machine
  const on = machine && /^[A-Za-z0-9_-]{1,20}$/.test(machine) ? machine : null
  if (on) paneId = `${on}:${paneId}`
  const have = pops.get(paneId)
  if (have && !have.isDestroyed()) { have.show(); have.focus(); return true }
  const at = win && !win.isDestroyed() ? win.getBounds() : null
  const n = pops.size
  const w = new BrowserWindow({
    width: 980, height: 840, minWidth: 420, minHeight: 400,
    ...(at ? { x: at.x + 60 + n * 28, y: at.y + 50 + n * 28 } : {}),
    title: `${String(title || 'Agent').slice(0, 80)} · Bridge AI`,
    ...(IS_MAC ? {} : { autoHideMenuBar: true }),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f1115' : '#eef0f3',
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, v8CacheOptions: 'none' },
  })
  w.once('ready-to-show', () => w.show())
  w.webContents.setWindowOpenHandler(openLink(w))
  w.webContents.on('will-navigate', (ev, url) => { if (!isLocal(url)) { ev.preventDefault(); openOutside(url) } else if (byFrame(ev)) ev.preventDefault() })
  w.webContents.on('will-redirect', redirects)
  comesBack(w)
  w.loadURL(on ? pages.machineUrl(on, `/?window=${encodeURIComponent(paneId.slice(on.length + 1))}`) : `${URL_BASE}/?window=${encodeURIComponent(paneId)}`)
  pops.set(paneId, w)
  w.on('closed', () => { if (pops.get(paneId) === w) pops.delete(paneId) })
  return true
})
ipc.handle('bridge:focus-main', (e) => {
  if (!fromAny(e)) return false
  if (!win || win.isDestroyed()) createWindow()
  else { win.show(); win.focus() }
  return true
})
// One of your other devices (server/machines.js) in a window of its own, beside this one's, at its
// own port (asked of this computer's address, which sends it there). pass: what the page asking
// passes to it, after the # (src/passed.js).
// screen: the agent opens with @screen in its message box (Remote Screen's Hand to an agent).
ipc.handle('bridge:open-machine', (e, { id = null, agent = null, pass = '', screen = false, nonce = null } = {}) => {
  if (!fromAny(e) || (id != null && !/^[A-Za-z0-9_-]{1,20}$/.test(String(id))) || (agent != null && (typeof agent !== 'string' || agent.length > 200))) return false
  const key = id || ''
  const rest = `/${agent ? `?agent=${encodeURIComponent(agent)}${screen === true ? '&screen=1' : ''}${screen === true && typeof nonce === 'string' && /^[\w-]{10,100}$/.test(nonce) ? `&nonce=${nonce}` : ''}` : ''}${typeof pass === 'string' && /^[\w%.~*'()!=&+-]{1,8000}$/.test(pass) ? `#${pass}` : ''}`
  const page = id ? pages.machineUrl(id, rest) : `${URL_BASE}${rest}`
  const have = machineWins.get(key)
  // Open already: brought to the front, and opened again if what it shows is an error (its device
  // wasn't reachable then), rather than left on it.
  if (have && !have.isDestroyed()) { if (agent || have.bridgeFailed) have.loadURL(page); have.show(); have.focus(); return true }
  const at = win && !win.isDestroyed() ? win.getBounds() : null
  const was = deviceBounds()[key]
  const w = new BrowserWindow({
    width: was?.width || at?.width || 1280, height: was?.height || at?.height || 820, minWidth: 420, minHeight: 400,
    ...(was ? { x: was.x, y: was.y } : at ? { x: at.x + 40, y: at.y + 40 } : {}),
    title: 'Bridge AI',
    ...(IS_MAC ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 17 } } : { autoHideMenuBar: true }),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f1115' : '#eef0f3',
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, v8CacheOptions: 'none' },
  })
  w.once('ready-to-show', () => w.show())
  w.webContents.setWindowOpenHandler(openLink(w))
  w.webContents.on('will-navigate', (ev, url) => { if (!isLocal(url)) { ev.preventDefault(); openOutside(url) } else if (byFrame(ev)) ev.preventDefault() })
  w.webContents.on('will-redirect', redirects)
  backForward(w)
  if (was?.maximized) w.maximize()
  for (const ev of ['resize', 'move', 'close']) w.on(ev, () => saveDeviceBounds(key, w))
  // Whether it shows an error: an answer that isn't the page (that device wasn't reachable), or one
  // that didn't load at all, which is tried again in a moment, as the main window does.
  w.webContents.on('did-navigate', (_e, _url, code) => { w.bridgeFailed = code >= 400 })
  w.webContents.on('did-fail-load', (_e, code, _d, _u, main) => { if (!main || code === -3) return; w.bridgeFailed = true; setTimeout(() => { if (!w.isDestroyed()) w.loadURL(page) }, 2000) })
  comesBack(w)
  w.loadURL(page)
  machineWins.set(key, w)
  w.on('closed', () => { if (machineWins.get(key) === w) machineWins.delete(key) })
  return true
})
// A folder for a new agent, or one to add to Files' Places, picked in Finder rather than typed: on
// a Mac, picking it there is what lets Bridge AI into it, so macOS usually asks nothing more. Its
// path, or null if you cancel.
ipc.handle('bridge:pick-folder', async (e, start, o) => {
  if (!fromApp(e)) return null
  const owner = BrowserWindow.fromWebContents(e.sender) || win
  const place = !!o?.place
  const r = await dialog.showOpenDialog(owner, { title: place ? 'Add a place to Files' : 'Choose a folder for the agent', buttonLabel: place ? 'Add' : 'Choose', properties: ['openDirectory', ...(place ? [] : ['createDirectory'])], ...(typeof start === 'string' && start.length < 4096 ? { defaultPath: start } : {}) })
  return r.canceled ? null : r.filePaths[0] || null
})
// Settings › You › Appearance (look.js): the Mac's desktop picture for the wallpaper (known: the one the
// page has, not made again if it hasn't changed), and the monospace fonts installed, for the terminal.
ipc.handle('bridge:desktop-picture', (e, o) => (fromApp(e) && IS_MAC ? look.desktopPicture({ known: typeof o?.known === 'string' && o.known.length <= 64 ? o.known : null }) : { error: 'The desktop picture is only in the Bridge AI app on a Mac.' }))
ipc.handle('bridge:mono-fonts', (e) => (fromApp(e) ? look.monoFonts() : []))
// Files to link to a meeting, where they are (meetings read them when they write the notes).
ipc.handle('bridge:pick-files', async (e) => {
  if (!fromApp(e)) return null
  const owner = BrowserWindow.fromWebContents(e.sender) || win
  const r = await dialog.showOpenDialog(owner, { title: 'Files for this meeting', buttonLabel: 'Link', properties: ['openFile', 'multiSelections'] })
  return r.canceled ? [] : r.filePaths.slice(0, 30)
})
// While a meeting watches a shared screen, the window keeps its timers on time even when it's
// hidden behind the call, so a new slide is noticed.
// To macOS, watching a screen is recording it, as a share is: the floating card, which goes to the
// menu bar while the screen is shared, is told it's Bridge AI's own (floatshare.js place), until a
// moment after it stops, as callwatch's word trails it by a second and a half.
let screenWatched = false
let watchedUntil = 0
ipc.handle('bridge:watching', (e, on) => {
  if (!fromApp(e) || e.sender !== win?.webContents) return true
  win.webContents.setBackgroundThrottling(!on)
  screenWatched = !!on
  if (!on) { watchedUntil = Date.now() + 3000; setTimeout(() => floatLook?.(), 3100) }
  floatLook?.()
  return true
})
// Studio's Focus: the window the page is in made full screen, or back (on: true or false), or
// whether it is (no on). The app's own pages only, and only their own window.
ipc.handle('bridge:full-screen', (e, on) => {
  const w = fromApp(e) ? BrowserWindow.fromWebContents(e.sender) : null
  if (!w || w.isDestroyed()) return null
  if (typeof on !== 'boolean') return w.isFullScreen()
  if (w.isFullScreenable()) w.setFullScreen(on)
  return on
})
// Seconds since you last touched the computer, so a window left in front while you're away
// doesn't keep your phone quiet.
ipc.handle('bridge:idle', (e) => (fromApp(e) ? powerMonitor.getSystemIdleTime() : null))
// Built app: relaunch with no arguments so macOS's -psn_ or any stale switch isn't carried over.
const relaunchApp = () => { relaunching = true; app.relaunch(BUNDLED ? { args: [] } : undefined) }
// Restart Bridge AI, server too: what you allow in System Settings (Full Disk Access, say) only
// reaches processes started after. The relaunched app starts the server again. Agents keep
// running in the terminal host meanwhile, unless Keep agents running is off.
ipc.handle('bridge:restart', (e) => {
  if (!fromApp(e)) return false
  relaunchApp()
  stopServer()
  app.quit()
  return true
})
// ---------- Allow access: a tile next to System Settings ----------
// After Allow access opens a page of System Settings, a small tile floats at the bottom of the
// screen, above it: the app's icon, which you drag into the list (a real file drag of the app),
// and what to do there. It closes when access is detected, when you close it, or after 5 minutes.
const BUNDLE = IS_MAC ? /^(.*?\.app)\//.exec(process.execPath)?.[1] || null : null
// This app's bundle ID, as macOS files its permissions under (from its own Info.plist).
// Its bundle id, once a run: in the built Mac app the identifier its running code is signed with
// (codesign of its own pid, run off the main thread with a time limit, tried twice), else the id built
// into this copy (its package.json, in its archive), never the Info.plist alone, which an agent could
// have written before it started; said when they disagree. From source: Electron's Info.plist. Until
// it's known (bundleIdReady), bundleId() is null: nothing is reset or trusted by it meanwhile.
const BUILT_ID = (() => { try { return require('./package.json').build?.appId || null } catch { return null } })()
const plistId = () => { try { return /<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/.exec(fs.readFileSync(path.join(BUNDLE, 'Contents', 'Info.plist'), 'utf8'))?.[1] || null } catch { return null } }
let bundleIdIs = !BUNDLED || !IS_MAC ? (BUNDLE ? plistId() : null) : null
let bundleIdLooking = null
const bundleId = () => bundleIdIs
function bundleIdReady() {
  if (bundleIdIs || !BUNDLED || !IS_MAC) return Promise.resolve(bundleIdIs)
  bundleIdLooking ||= (async () => {
    let signed = null
    for (let i = 0; i < 2 && !signed; i++) signed = await codesig.identifierOfAsync(String(process.pid), { timeout: 15000 }).catch(() => null)
    const plist = plistId()
    bundleIdIs = signed || BUILT_ID
    if (!signed) desktopLog(`Bridge AI couldn't read its own signature, so it goes by the bundle id built into it (${BUILT_ID || 'none'}), not its Info.plist${plist && plist !== BUILT_ID ? ` (which says ${plist})` : ''}.`)
    else if (plist !== signed) desktopLog(`Bridge AI's Info.plist says its bundle id is ${plist || 'nothing'}, but it runs signed as ${signed}: ${signed} is used (the app may have been changed since it was installed; install it again).`)
    return bundleIdIs
  })()
  return bundleIdLooking
}
bundleIdReady()
const APP_NAME = BUNDLE ? path.basename(BUNDLE, '.app') : 'Bridge AI'
const tileLib = require('./tile.js')
const TILE_STEPS = tileLib.steps(APP_NAME)
let tile = null // { win, pane, file, timer, poll, icon }
let tileSeq = 0
function closeTile() {
  tileSeq++
  if (!tile) return
  clearTimeout(tile.timer); clearInterval(tile.poll)
  if (!tile.win.isDestroyed()) tile.win.close()
  tile = null
}
// Access on yet? The server answers for the folders it reads; the app asks macOS for the mic and
// Accessibility (without asking you).
async function tileDone(pane) {
  if (pane === 'screen') { const on = !!(await bridgeScreen.status({ fresh: true }))?.screen; if (on) reportPerms(); return on }
  if (perms.kinds().includes(pane)) { const s = await perms.status(pane); if (s === 'ok') reportPerms(); return s === 'ok' }
  try {
    const r = await fetch(`${URL_BASE}/api/fix/check?pane=${encodeURIComponent(pane)}`, { signal: AbortSignal.timeout(20000) })
    const d = r.ok ? await r.json() : null
    return d?.state === 'ok' || d?.state === 'restart'
  } catch { return false }
}
async function tileIcon(file) {
  let icon = null
  try { icon = await nativeImage.createThumbnailFromPath(file, { width: 128, height: 128 }) } catch { /* below */ }
  if (!icon || icon.isEmpty()) icon = await app.getFileIcon(file, { size: 'large' }).catch(() => null)
  if (!icon || icon.isEmpty()) icon = await app.getFileIcon(file, { size: 'normal' }).catch(() => null)
  for (const base of [file, BUNDLE]) {
    if (icon && !icon.isEmpty()) break
    if (!base) continue
    const icns = path.join(base, 'Contents', 'Resources', 'icon.icns')
    if (fs.existsSync(icns)) { try { icon = nativeImage.createFromPath(icns) } catch { /* below */ } }
  }
  return icon && !icon.isEmpty() ? icon : null
}
async function showTile(pane) {
  const step = TILE_STEPS[pane]
  if (!IS_MAC || !BUNDLE || !step) return false
  // Bridge AI Screen's own (its app, its name), for what it holds; Bridge AI's for the rest.
  const which = step.screen ? SCREEN_APP : BUNDLE
  const name = step.screen ? 'Bridge AI Screen' : APP_NAME
  if (!which || !fs.existsSync(which)) return false
  const file = (() => { try { return fs.realpathSync(which) } catch { return which } })()
  // (Bridge AI Screen offered to drag into the list only once its app, where it really is, is checked
  // as built with this app; what it was then is kept, and looked at again as the drag starts.)
  // (What it is on disk taken first, then checked, then taken again: the same both times, or refused;
  // one that can't be taken is refused too.)
  const seenAs = step.screen ? bundleMark(file) : null
  if (step.screen && (!seenAs || (() => { try { return fs.lstatSync(which).isSymbolicLink() } catch { return true } })() || !(await screenAppChecked({ now: true })) || bundleMark(file) !== seenAs)) { desktopLog('The Allow access tile for Bridge AI Screen wasn\'t shown: its app isn\'t the one built with this Bridge AI (its signature doesn\'t match, or it isn\'t where it should be, or it changed while it was checked).'); return false }
  closeTile()
  const seq = tileSeq
  const icon = await tileIcon(file)
  if (seq !== tileSeq || !icon) return false
  const W = tileLib.WIDTH, H = tileLib.initialHeight(step)
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  // Non-activating panel so clicking or dragging the tile never pulls Bridge AI's main window over
  // System Settings.
  const w = new BrowserWindow({
    width: W, height: H, x: Math.round(area.x + (area.width - W) / 2), y: Math.round(area.y + area.height - H - 28),
    type: 'panel', frame: false, transparent: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, hasShadow: false, alwaysOnTop: true, acceptFirstMouse: true, show: false, title: `${APP_NAME}: allow access`,
    webPreferences: { preload: path.join(__dirname, 'tile-preload.js'), contextIsolation: true, sandbox: true, v8CacheOptions: 'none' },
  })
  w.setAlwaysOnTop(true, 'floating')
  w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  const html = tileLib.html({ name, step, iconDataUrl: icon.resize({ width: 112, height: 112 }).toDataURL() })
  w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
  w.once('ready-to-show', () => w.showInactive())
  const small = icon.resize({ width: 64, height: 64 })
  const t = { win: w, pane, file, seenAs, screen: !!step.screen, icon: small && !small.isEmpty() ? small : icon }
  t.timer = setTimeout(closeTile, 5 * 60 * 1000)
  // Gently, only while the tile is up.
  t.poll = setInterval(async () => { if (tile === t && await tileDone(pane) && tile === t) closeTile() }, 2500)
  w.on('closed', () => { if (tile === t) { clearTimeout(t.timer); clearInterval(t.poll); tile = null } })
  tile = t
  return true
}
ipc.handle('bridge:fix-tile', (e, pane) => (fromApp(e) && typeof pane === 'string' ? showTile(pane) : false))
ipc.handle('bridge:fix-tile-close', (e) => { if (fromApp(e)) closeTile(); return true })
// Only the tile may start the drag, reveal its app in Finder, resize its fallback, or close itself.
// What Bridge AI Screen's app is on disk (each file macOS checks it by: its program, Info.plist, its
// seal), to tell, as a drag starts, that it's still the one checked when the tile was shown.
function bundleMark(dir) {
  try {
    return ['', 'Contents/Info.plist', 'Contents/MacOS/Bridge AI Screen', 'Contents/_CodeSignature/CodeResources'].map((p) => { const x = fs.lstatSync(path.join(dir, p)); return `${x.dev}:${x.ino}:${x.mtimeMs}:${x.ctimeMs}:${x.size}` }).join('|')
  } catch { return null }
}
const stillAsChecked = (t) => !t.screen || (!!t.seenAs && t.seenAs === bundleMark(t.file) && (() => { try { return fs.realpathSync(SCREEN_APP) === t.file } catch { return false } })())
ipc.on('bridge:tile-drag', (e) => {
  if (!tile || e.sender !== tile.win.webContents) return
  const step = TILE_STEPS[tile.pane]
  if (!step?.drag && !step?.dragFallback) return
  const file = tile.file || BUNDLE
  if (!file || !fs.existsSync(file) || !tile.icon || tile.icon.isEmpty()) return
  if (!stillAsChecked(tile)) { desktopLog('Bridge AI Screen\'s app changed after its tile was shown, so it wasn\'t offered to drag. Install Bridge AI again.'); closeTile(); return }
  try { e.sender.startDrag({ file, icon: tile.icon }) } catch (err) { desktopLog(`Allow access drag failed: ${err.message}`) }
})
ipc.on('bridge:tile-reveal', (e) => {
  if (!tile || e.sender !== tile.win.webContents) return
  const step = TILE_STEPS[tile.pane]
  if (!step?.drag && !step?.dragFallback) return
  const file = tile.file || BUNDLE
  if (!stillAsChecked(tile)) { desktopLog('Bridge AI Screen\'s app changed after its tile was shown, so it wasn\'t shown in Finder. Install Bridge AI again.'); closeTile(); return }
  if (file && fs.existsSync(file)) shell.showItemInFolder(file)
})
ipc.on('bridge:tile-resize', (e, h) => {
  if (!tile || e.sender !== tile.win.webContents || tile.win.isDestroyed()) return
  const b = tile.win.getBounds()
  const area = screen.getDisplayMatching(b).workArea
  const next = tileLib.resizedBounds(b, h, area)
  if (next.height !== b.height || next.y !== b.y) tile.win.setBounds(next)
})
ipc.on('bridge:tile-close', (e) => { if (tile && e.sender === tile.win.webContents) closeTile() })
// ---------- Permissions the app itself asks for (permissions.js) ----------
// The microphone, Accessibility (pasting where you're typing) and notifications: macOS's own question
// first, System Settings and the tile when it has none to ask, and Reset and ask again for an answer
// that shows as on and doesn't take. The page decides when (src/permissions.js); only the app's own
// pages may ask, never another device's shown here (its permissions are that computer's).
const perms = permissions.create({
  systemPreferences,
  openExternal: (u) => shell.openExternal(u),
  tccutil: (args) => new Promise((resolve) => execFile('/usr/bin/tccutil', args, { timeout: 10000 }, () => resolve())),
  bundleId: () => (BUNDLE ? bundleId() : null),
  // Accessibility and Input Monitoring: Bridge AI Screen's (asked for, looked at and reset for it).
  helperId: () => screenHelperId(),
  helper: IS_MAC ? bridgeScreen : null,
  showTile: (kind) => showTile(kind),
  paste: () => canPaste,
  // ...or for "Let my other devices control this computer" (Remote Screen and Preview, remote.js),
  // or for what's selected in the app you ask from (Ask From Any App, askapp.js).
  control: () => !!remote?.controlOn(),
  anywhere: () => askOn,
  lone: () => loneKey,
  onChange: () => reportPerms(),
})
let canPaste = false // pasting where you're typing can work here (dictation.js says, each time the key is set)
let askOn = false // Ask From Any App is on here, with what's selected read through Accessibility (askapp.js)
let askPanel = null // ...and its window, once it's started (askapp.js)
let loneKey = false // a lone key (Fn, the right ⌥) is the dictation key, so Input Monitoring is asked about
ipc.handle('bridge:perm', async (e, { op, kind } = {}) => {
  if (!fromApp(e)) return null
  if (op === 'kinds') return perms.kinds()
  if (typeof kind !== 'string' || !perms.askable(kind)) return null
  const r = op === 'status' ? await perms.status(kind)
    : op === 'ask' ? await perms.ask(kind)
      : op === 'reset' ? await perms.reset(kind)
        : op === 'open' ? await perms.open(kind)
          : op === 'can-reset' ? perms.canReset(kind) : null
  reportPerms()
  return r
})
// What the app is allowed, told to the server now and then and when it may have changed, so your
// phone and your other devices can see it (server/fixes.js appReport) and the server knows this app
// listens for "allow it here" from them.
let reported = { body: '', at: 0 }
async function reportPerms() {
  let body
  try { body = JSON.stringify({ version: app.getVersion(), states: await perms.all() }) } catch { return }
  if (body === reported.body && Date.now() - reported.at < 60000) return
  reported = { body, at: Date.now() }
  fetch(`${URL_BASE}/api/fix/desktop`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(5000) }).catch(() => { reported.at = 0 })
}
// Another of your devices (or your phone) asked this computer to allow something (server/fixes.js
// askHere): the main window comes forward at Settings › General › Permissions, which asks.
function onFixAsk(a) {
  if (!a || typeof a.pane !== 'string') return
  const ask = { pane: a.pane, folder: typeof a.folder === 'string' ? a.folder : null, from: typeof a.from === 'string' ? a.from : null, at: Date.now() }
  tellMain(`window.__bridgePermAsk = ${JSON.stringify(ask)}; window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'permissions' } })); window.dispatchEvent(new CustomEvent('bridge-permission-ask'))`, true).catch(() => {})
}
// ---------- Handing Screen Recording, Accessibility and Input Monitoring to Bridge AI Screen (a Mac) ----------
// Every program an agent starts runs as Bridge AI's (as one started in Terminal runs as Terminal's),
// so whatever Bridge AI itself has, the agent has. Bridge AI Screen holds them for Bridge AI's own
// features (screenhelper.js). Every version before this one asked for them as Bridge AI, so a Mac that
// allowed them keeps each on Bridge AI until Bridge AI Screen has it, and its features keep working
// meanwhile on a Mac nobody is at; a card (Settings › Permissions) and a notification ask for Bridge AI
// Screen (Allow Bridge AI Screen: one step that goes through each). Once Bridge AI Screen has been seen
// holding one and able to use it (started again by itself when macOS gave it one after it started:
// screenhelper.js status), it's handed for good, kept sealed (appstate.js, which no other program can
// write). From then on Bridge AI's own is taken off (tccutil, by its own bundle id: no password) at
// every look but two: Bridge AI Screen answers without it while it's on for Bridge AI (left on, its
// features use it meanwhile: ownUsable, and the card says calmly that agents could use it too, with
// Allow Bridge AI Screen), or the person chose at the computer to keep it on Bridge AI (tied:
// bridge:screen-tied, asked only after a reset seemed twice to take it off Bridge AI Screen too).
// Everything else fails closed: Bridge AI Screen not answering after the first 30 seconds of a run
// (GRACE_MS: Quit & Reopen), a probe of it that doesn't answer or isn't its own program, a reading of
// Bridge AI's own that can't be made; one not answering is said plainly. Looked at every 15
// seconds (posting and listening to keys, which only a program run as the app can say, each minute),
// every two seconds while you're allowing one, as each server starts, and whenever you come back to a
// window. owngrants.js has the steps; nothing is ever turned on. Each change is said (a notification,
// logs/desktop.log); a profile's (MDM) that can't be taken off, once, and only on a Mac a management
// service enrolled.
// Said too, plainly: something keeps stopping Bridge AI Screen (screenTrouble), and a hand-over still
// waiting for you a day on.
const ownGrants = require('./owngrants.js')
const appStateLib = require('./appstate.js')
let appStateIs = null
// The app's own state (appstate.js), sealed, and checked with Bridge AI Screen's copy: the built Mac
// app's usual copy only, once its copy is as built. A second copy never makes or writes one.
const appState = () => {
  if (appStateIs || !BUNDLED || !IS_MAC || SECOND_COPY || !rootOk) return appStateIs
  const profile = (() => { try { return fs.realpathSync(DATA) } catch { return path.resolve(DATA) } })()
  appStateIs = appStateLib.stateAt(path.join(app.getPath('userData'), 'app-state'), electron.safeStorage, { profile, userData: app.getPath('userData') })
  return appStateIs
}
const APP_STARTED = Date.now()
const stateKeeper = { kept: () => bridgeScreen.kept(), keep: (v) => bridgeScreen.keep(v) }
// Checked with Bridge AI Screen's copy; out of reach for two minutes from the start with nothing
// checked yet, it's taken as damaged (every one handed, control off).
async function confirmState() {
  const st = appState()
  if (!st) return null
  const was = st.damaged
  const r = await st.confirm(stateKeeper)
  if (r === 'unknown' && !st.trusted && Date.now() - APP_STARTED > 2 * 60_000 && !st.damaged) { st.damage(); desktopLog('Bridge AI Screen was out of reach for two minutes, so the app\'s own state couldn\'t be checked: Screen Recording, Accessibility and Input Monitoring are taken off Bridge AI itself, and control from your devices is off until turned on here again.') }
  if (r === 'damaged' && !was) desktopLog(`The app's own state wasn't as Bridge AI Screen kept it (${st.why || 'taken away, or another copy put back'}): Screen Recording, Accessibility and Input Monitoring are taken off Bridge AI itself, and control from your devices is off until turned on here again.`)
  if (st.trusted && st.get('control') === undefined && (remote?.serverSaysControl?.() === true || st.get('controlAsk'))) askControl()
  return r
}
const GROUP_KINDS = { screen: ['screen'], accessibility: ['accessibility', 'post'], listen: ['listen'] }
// What's been handed for good: 'all' wherever it can't be said (a second copy, its copy not as built,
// no state, a damaged one); for where a run goes, 'all' too until it's been checked this run.
const handedNow = ({ forRoute = false } = {}) => {
  if (!IS_MAC || !BUNDLED) return {}
  if (SECOND_COPY || !rootOk) return 'all'
  const st = appState()
  if (!st || st.damaged || (forRoute && !st.trusted)) return 'all'
  const h = st.get('handed')
  return h && typeof h === 'object' ? { ...h } : {}
}
// What of Bridge AI's own its features may use meanwhile: what macOS says it has, for one not handed
// yet, or one handed that's on for Bridge AI while Bridge AI Screen answered without it at the last
// look (instead: what you turned on keeps working; agents could use it anyway). Never one Bridge AI
// Screen holds, nor one while it can't be reached.
function ownUsable() {
  const v = ownSaid.v || {}
  const h = handedNow({ forRoute: true })
  const instead = handover.helperDown ? [] : handover.instead || []
  const out = {}
  for (const [g, kinds] of Object.entries(GROUP_KINDS)) for (const k of kinds) out[k] = ((h !== 'all' && !h[g]) || instead.includes(g)) && v[k] === true
  return out
}
// Control from your devices, when it was on before the app kept it itself: asked once
// (controlask.js), in the app's own dialog (Turn It Off unless you choose otherwise), in its own window
// (Settings, bridge:control-answer) or on a phone paired with this Mac before it asked (the server
// passes that phone's answer on, proven through the relay; taken only from a phone kept, sealed, with
// the question). Until it's answered, control stays off: your devices can still see this screen.
const controlAskLib = require('./controlask.js')
let controlDialog = null // the dialog while it's up (an AbortController that closes it)
async function askControl() {
  if (SECOND_COPY || !remote) return
  const st = appState()
  if (!st?.trusted || st.get('control') !== undefined) return
  let ask = st.get('controlAsk')
  // Opened here, as the app asks: the phones paired with this computer now (only they may answer).
  const r = await fetch(`${URL_BASE}/api/remote/control-question`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ open: true, since: ask?.since || Date.now() }) }).then((x) => (x.ok ? x.json() : null), () => null)
  if (!ask) {
    if (!r) return
    ask = { since: r.since, phones: controlAskLib.keepPhones(r.phones) }
    st.set('controlAsk', ask)
  }
  if (controlDialog || st.get('control') !== undefined) return
  controlDialog = new AbortController()
  const Q = controlAskLib.QUESTION
  const said = await dialog.showMessageBox({ type: 'question', message: Q.message, detail: Q.detail, buttons: Q.buttons, defaultId: 0, cancelId: 0, signal: controlDialog.signal }).catch(() => null)
  controlDialog = null
  if (said && appState()?.get('control') === undefined) answerControl(said.response === 1, 'here')
}
// The answer, from here or a phone: kept, sealed; the question closed here and on the server; off,
// the server told so too.
function answerControl(on, how) {
  const st = appState()
  if (!st || st.get('control') !== undefined) return
  st.set('controlAsk', undefined)
  remote?.setControl(!!on)
  controlDialog?.abort()
  desktopLog(`Control from your devices: ${on ? 'allowed' : 'turned off'} (answered ${how}).`)
  fetch(`${URL_BASE}/api/remote/control-question`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ open: false }) }).catch(() => {})
  if (!on) fetch(`${URL_BASE}/api/remote/control`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: false }) }).catch(() => {})
  for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send('bridge:control-question', false) } catch { /* gone */ } }
}
// A phone's answer the server passed on (remote.js): only from one of the phones kept as it asked.
function phoneAnsweredControl(ev) {
  const st = appState()
  if (!st?.trusted || st.get('control') !== undefined) return
  if (!controlAskLib.accepts(st.get('controlAsk'), ev)) { desktopLog('An answer about control from your devices was refused: it wasn\'t from a phone paired with this Mac before Bridge AI asked.'); return }
  answerControl(ev.on, 'on a paired phone')
}
ipc.handle('bridge:control-asked', (e) => (fromApp(e) ? appState()?.get('control') === undefined && !!appState()?.get('controlAsk') : false))
ipc.handle('bridge:control-answer', (e, on) => { if (!fromApp(e) || typeof on !== 'boolean') return false; answerControl(on, 'in the app'); return true })
let ownLooking = false
let ownFullAt = 0
let handover = { pending: [], managed: [], lost: [], instead: [], taken: [], stale: [], tied: [], ask: [], down: false, helperDown: false, stuck: false, since: null, at: 0, guide: null }
const handoverKey = () => [handover.pending, handover.managed, handover.lost, handover.instead, handover.taken, handover.stale, handover.tied, handover.ask, handover.down, handover.helperDown, handover.stuck, handover.guide]
// As the app starts (Quit & Reopen brings it back here), a Bridge AI Screen that hasn't answered yet
// is waited for, and looked at again every two seconds; after that, one that doesn't answer is taken
// as down (owngrants.js: Bridge AI's own taken off, and said).
const GRACE_MS = 30_000
let graceLook = null
let lessAt = 0
let probeSaid = null
// One of the app's sealed records as an object (none in a damaged state, or with no state).
// tied (keeping one on Bridge AI) only once the state is checked with Bridge AI Screen this run (a
// put-back file's never counts before).
const sealedObj = (k) => { const st = appState(); const v = st && !st.damaged && (k !== 'tied' || st.trusted) ? st.get(k) : null; return v && typeof v === 'object' && !Array.isArray(v) ? v : {} }
const ownSeen = ownGrants.newSeen()
// bridgekeys own-access, run as the app's own, checked by its process before it's told to answer
// (owngrants.js ownAccess): what macOS lets Bridge AI post and listen to, or null (taken as maybe on).
const ownAccess = () => ownGrants.ownAccess({ file: screenTool('bridgekeys'), verify: BUNDLED ? (pid) => { const req = screenReq('bridgekeys'); return req ? codesig.holds(String(pid), req, { waits: [8000] }) : true } : null })
let ownAccessSaid = false
async function ownNow({ full = false } = {}) {
  const v = { screen: systemPreferences.getMediaAccessStatus('screen') === 'granted', accessibility: !!systemPreferences.isTrustedAccessibilityClient(false), post: ownSaid.v ? ownSaid.v.post : null, listen: ownSaid.v ? ownSaid.v.listen : null }
  if (full || Date.now() - ownFullAt > 60000) {
    ownFullAt = Date.now()
    const j = await ownAccess()
    // (Either reading on counts as on, for what's taken off; own-access's alone, a new process's, is
    // what's said by: this app's own view of itself stays as it started until it starts again.)
    if (j) { v.post = !!j.post; v.listen = !!j.listen; v.screen ||= !!j.screen; v.accessibility ||= !!j.accessibility; v.fresh = { screen: !!j.screen, accessibility: !!j.accessibility, post: !!j.post, listen: !!j.listen } } else { v.post = null; v.listen = null }
    // (No answer: what Bridge AI may post and listen to can't be said, which counts as on: taken off
    // once handed over, and said in the log once a run.)
    if (!j && !ownAccessSaid) { ownAccessSaid = true; desktopLog('What Bridge AI itself may post and listen to couldn\'t be read (own-access gave no answer): it counts as on, so once Bridge AI Screen has it, it\'s taken off Bridge AI.') }
  }
  ownSaid.v = v
  ownSaid.at = Date.now()
  return v
}
// Said in a notification (and the log), which opens Settings › Permissions, where the card is.
function sayHandover(x) {
  desktopLog(x.log)
  if (!x.title || !Notification.isSupported()) return
  const n = new Notification({ title: x.title, body: x.body })
  n.on('click', () => tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'permissions' } }))`, true).catch(() => {}))
  n.show()
}
const tellHandover = () => { for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send('bridge:screen-handover', handoverNow()) } catch { /* gone */ } } }
// (helperPath: where Bridge AI Screen is, for when System Settings doesn't list it: only once its app
// is checked as the one built with this app; helperBad when it isn't.)
const handoverNow = () => ({ ...handover, behind: !!appState()?.behind, trouble: IS_MAC ? bridgeScreen.state().trouble : null, helper: IS_MAC ? bridgeScreen.state() : null, helperPath: IS_MAC && BUNDLED && screenAppIs.ok === true ? SCREEN_APP : null, helperBad: IS_MAC && BUNDLED && screenAppIs.ok === false })
// Whether Bridge AI Screen's app is the one built with this app (its signature: verifyScreen), kept
// five minutes; now: looked at again first.
const screenAppIs = { ok: null, at: 0, looking: null }
async function screenAppChecked({ now = false } = {}) {
  if (!IS_MAC || !SCREEN_APP) return false
  if (!now && screenAppIs.ok !== null && Date.now() - screenAppIs.at < 5 * 60_000) return screenAppIs.ok
  screenAppIs.looking ||= Promise.resolve(verifyScreen({ file: SCREEN_APP })).catch(() => false).then((ok) => { const was = screenAppIs.ok; screenAppIs.ok = !!ok; screenAppIs.at = Date.now(); screenAppIs.looking = null; if (was !== screenAppIs.ok) tellHandover(); return screenAppIs.ok })
  return screenAppIs.looking
}
// Something other than the app stopped Bridge AI Screen, or it couldn't start: said, never passed
// over (the card says it too, with what happened lately: Show Details). A notification for each cause
// the first time, then at most once an hour for that cause.
const troubleSaidAt = new Map() // why -> when it was last said
const anyHanded = () => { const st = appState(); const h = st?.get('handed'); return !!(st?.damaged || (h && typeof h === 'object' && Object.keys(h).length)) }
function screenTrouble(st) {
  if (!IS_MAC || !BUNDLED || SECOND_COPY) return
  const t = st?.trouble
  if (!t) return
  desktopLog(`Bridge AI Screen: ${t.said} (${t.n} time${t.n === 1 ? '' : 's'} in ten minutes)`)
  tellHandover()
  if (Date.now() - (troubleSaidAt.get(t.why) || 0) < 60 * 60_000) return
  troubleSaidAt.set(t.why, Date.now())
  sayHandover({ title: t.n > 1 ? 'Bridge AI Screen keeps stopping' : 'Bridge AI Screen stopped', body: `${t.said} Meeting capture, dictation paste and Remote Screen need it.`, log: `Said: ${t.said}` })
}
// (A step of a look that can wait on Bridge AI Screen: given up after ms, as no answer, so a program
// that keeps it or codesign waiting can't hold the hand-over back past the start's grace.)
const inTime = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), new Promise((r) => { const t = setTimeout(() => r(null), Math.max(1000, ms)); t.unref?.() })])
async function keepOwnGrantsOff({ full = false } = {}) {
  if (!IS_MAC || !BUNDLED || SECOND_COPY || ownLooking) return
  ownLooking = true
  try {
    const left = () => Math.max(0, GRACE_MS - (Date.now() - APP_STARTED))
    await inTime(confirmState(), left() || 10_000)
    await ownNow({ full })
    const st = appState()
    const seenManaged = st?.get('managedSaid')
    if (Array.isArray(seenManaged)) for (const g of seenManaged) ownSeen.managed.add(g)
    if (full && BUNDLED) screenAppChecked().catch(() => {})
    await inTime(bundleIdReady(), 35_000)
    const grace = Date.now() - APP_STARTED < GRACE_MS
    const r = await ownGrants.check({
      id: bundleId(),
      own: (o) => ownNow(o || {}),
      helper: () => inTime(bridgeScreen.status({ fresh: true }), left() || 15_000),
      // (A new process of Bridge AI Screen's, checked to be its own program before it runs: before a
      // reset, this look's; right after one, a new one.)
      probe: ({ again = false } = {}) => bridgeScreen.probe({ maxAge: again ? 0 : 3000 }),
      tccutil: (args) => new Promise((resolve) => execFile('/usr/bin/tccutil', args, { timeout: 10000 }, (err) => resolve(!err))),
      handed: handedNow,
      hand: (g) => { const h = handedNow(); if (h !== 'all' && !h[g]) st?.set('handed', { ...h, [g]: Date.now() }) },
      // (What the person chose to keep on Bridge AI, at the computer: bridge:screen-tied. Sealed; a
      // damaged state keeps none.)
      tied: () => sealedObj('tied'),
      // (A reset that seemed to take it off Bridge AI Screen too: sealed, the last few in 30 days.)
      suspects: () => sealedObj('suspects'),
      suspect: (g, at) => { if (!st || st.damaged) return; const all = sealedObj('suspects'); st.set('suspects', { ...all, [g]: [...(Array.isArray(all[g]) ? all[g] : []), at].slice(-5) }) },
      managed: managedMac,
      grace,
      seen: ownSeen,
    })
    // As the app starts, a Bridge AI Screen that hasn't answered yet is looked at again in a moment.
    if (r.waiting.length && grace && !graceLook) { graceLook = setTimeout(() => { graceLook = null; keepOwnGrantsOff({ full: true }) }, 2000); graceLook.unref?.() }
    // Its running answer says yes where a new process says no: taken away since it started. Started
    // again (once in 30 seconds), so what it says and does is what macOS gives it now.
    if (r.less.length && Date.now() - lessAt > 30_000) { lessAt = Date.now(); desktopLog(`Bridge AI Screen started again: a new process of it no longer has ${r.less.join(', ')}, which its running one still said it had.`); bridgeScreen.restart().catch(() => {}) }
    const probeErr = bridgeScreen.state().probeError
    if (probeErr && probeErr.error !== probeSaid) { probeSaid = probeErr.error; desktopLog(`Bridge AI Screen's probe wasn't taken: ${probeErr.error}. Bridge AI goes by its running answer instead, and takes its own off as usual.`) }
    // Waiting for you: since when (sealed), and a day on, said once a run.
    let since = st?.get('pendingSince') || null
    if (r.pending.length && !since) { since = Date.now(); st?.set('pendingSince', since) } else if (!r.pending.length && since) { since = null; st?.set('pendingSince', undefined) }
    const stuck = !!since && Date.now() - since > 24 * 60 * 60_000
    const was = JSON.stringify(handoverKey())
    // (Bridge AI Screen not answering: down after the start, what it lacked then cleared, since what's
    // on for Bridge AI was taken off; while it starts, what it lacked at the last look is kept.)
    const kept = r.helperDown && grace ? { lost: handover.lost, instead: handover.instead, taken: handover.taken, tied: handover.tied } : { lost: r.lost, instead: r.instead, taken: r.taken, tied: r.tied }
    handover = { ...handover, pending: r.pending, managed: r.managed, ...kept, stale: r.stale, ask: r.ask, down: r.down.length > 0, helperDown: r.helperDown, stuck, since, at: Date.now() }
    guideOn(r)
    for (const x of r.said) sayHandover(x)
    if (stuck && !ownSeen.stuck) { ownSeen.stuck = true; sayHandover({ title: 'Finish setting up Bridge AI Screen', body: 'Turn on Bridge AI Screen so meeting slide capture, speaker names, dictation paste and Remote Screen keep running through it.', log: `The hand-over to Bridge AI Screen has waited since ${new Date(since).toISOString()} (${r.pending.join(', ')}).` }) }
    if (r.said.some((x) => x.kind === 'managed')) st?.set('managedSaid', [...ownSeen.managed])
    if (was !== JSON.stringify(handoverKey())) tellHandover()
  } catch (e) { desktopLog(`Couldn't look at what Bridge AI itself is allowed: ${e.message}`) } finally { ownLooking = false }
}
// The card's: what's still Bridge AI's (pending), what a profile keeps on it (managed), what Bridge AI
// Screen lost (lost), what's on for Bridge AI instead of Bridge AI Screen (instead), something stopping
// it (trouble), and waiting a day on (stuck); and Allow Bridge AI Screen, one step for all of them
// (guide): for each in turn, macOS's own question as Bridge AI Screen (which puts it in System
// Settings' list), then System Settings at it with the tile; looked at every two seconds meanwhile,
// Bridge AI Screen started again by itself once macOS gives it one (screenhelper.js status), and on
// to the next once it holds it. Only then is Bridge AI's own taken off (owngrants.js), and Bridge AI
// Screen is never asked for one it holds.
ipc.handle('bridge:screen-handover', (e) => (fromApp(e) && IS_MAC ? handoverNow() : null))
const PANES = { screen: 'Privacy_ScreenCapture', accessibility: 'Privacy_Accessibility', listen: 'Privacy_ListenEvent' }
const GUIDE_MS = 5 * 60_000
let guide = null // { kinds: [...], at, since, timer, stopped }
// A stop of Bridge AI Screen while you allow one: macOS's Quit & Reopen, once a step; not again.
function guideStop() { if (!guide || guide.stopped === guide.at) return false; guide.stopped = guide.at; return true }
async function askFor(kind) {
  bridgeScreen.watch(GUIDE_MS)
  // (Only the Bridge AI Screen built with this app is asked for, opened or offered: its app checked
  // against the app's signature first. One that isn't is refused, and said.)
  if (!(await screenAppChecked({ now: true }))) { desktopLog('Allow Bridge AI Screen: refused, as the Bridge AI Screen in this app isn\'t the one built with it (its signature doesn\'t match). Install Bridge AI again.'); tellHandover(); return false }
  const allowed = await bridgeScreen.ask(kind).catch(() => null)
  // (Whether it has it now: a new process of it, never the running one's first answer.)
  if (allowed && (await bridgeScreen.probe({ maxAge: 0 }).catch(() => null))?.[kind]) return true
  // Give macOS a moment to register Bridge AI Screen in System Settings' list before opening it.
  await new Promise((r) => setTimeout(r, 350))
  const now = await bridgeScreen.probe({ maxAge: 0 }).catch(() => null)
  if (now?.[kind]) return true
  shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${PANES[kind]}`).catch(() => {})
  showTile(kind === 'listen' ? 'input-monitoring' : kind).catch(() => {})
  return allowed
}
// The step on: the first of the ones asked for that's still to be turned on for Bridge AI Screen.
function guideOn(r) {
  if (!guide) return
  // (As the card has it: while Bridge AI Screen starts again, what it lacked at the last look it answered.)
  const left = guide.kinds.filter((k) => [...(handover.pending || []), ...(handover.lost || []), ...(handover.instead || [])].includes(k))
  if (!left.length || Date.now() - guide.since > GUIDE_MS) { clearInterval(guide.timer); guide = null; handover = { ...handover, guide: null }; return }
  if (left[0] !== guide.at) { guide.at = left[0]; askFor(guide.at) }
  handover = { ...handover, guide: { at: guide.at, left } }
}
ipc.handle('bridge:screen-handover-ask', async (e, kind) => {
  const all = ['screen', 'accessibility', 'listen']
  if (!fromApp(e) || !IS_MAC || !(kind === 'all' || all.includes(kind))) return null
  const h = handover
  const want = (kind === 'all' ? all : [kind]).filter((k) => [...(h.pending || []), ...(h.lost || []), ...(h.instead || [])].includes(k))
  const kinds = want.length ? want : kind === 'all' ? [] : [kind]
  if (!kinds.length) return 'ok'
  if (guide) clearInterval(guide.timer)
  guide = { kinds, at: kinds[0], since: Date.now(), timer: setInterval(() => keepOwnGrantsOff({ full: true }), 2000) }
  guide.timer.unref?.()
  handover = { ...handover, guide: { at: guide.at, left: kinds } }
  tellHandover()
  const allowed = await askFor(guide.at)
  setTimeout(() => keepOwnGrantsOff({ full: true }), 1500)
  return allowed ? 'ok' : 'asked'
})
// A reset of Bridge AI's own that seemed to take it off Bridge AI Screen too, seen twice (owngrants.js
// ask): only the person decides, at the computer, in Settings › Permissions. keep: Bridge AI leaves it
// on for itself (agents could use it), sealed; never while an agent has this screen with nobody at it
// (the server's someone-here, as every widening there), and never from anything but the app's own
// window. again: try again (the suspects forgotten; resets go on). clear: undo keep. Narrowing never
// waits.
const keepCooldown = { until: 0 } // (Touch ID or the password not given: Keep waits a while: owngrants.choose)
ipc.handle('bridge:screen-tied', async (e, kind, choice) => {
  const kinds = Array.isArray(kind) ? kind : [kind]
  if (!fromApp(e) || !IS_MAC || !kinds.length || kinds.length > 3 || !kinds.every((k) => typeof k === 'string') || typeof choice !== 'string') return { ok: false }
  const r = await ownGrants.choose({
    kind: kinds, choice, state: appState(), ask: handover.ask || [], cooldown: keepCooldown,
    // (The answer from the server this app started and proved, never whatever is at its port.)
    proven: () => !!serverProven(),
    // Bridge AI's own Accessibility and posting keys, read now (a new process too): with either on, or
    // unknown, a program an agent runs could press Keep.
    accessibility: async () => { const o = await ownNow({ full: true }); return ownGrants.GROUPS.accessibility.own(o) },
    someoneHere: async () => {
      if (!serverProven()) return { ok: false, why: 'Bridge AI hasn\'t checked its own server yet. Try again in a moment.' }
      const x = await fetch(`${URL_BASE}/api/remote/someone-here`, { method: 'POST', signal: AbortSignal.timeout(5000) }).catch(() => null)
      if (x?.ok) return { ok: true }
      const j = await x?.json().catch(() => null)
      return { ok: false, why: j?.error || null }
    },
    // Touch ID or the login password, asked by Bridge AI Screen (LocalAuthentication), never the page's word.
    authenticate: (reason) => bridgeScreen.auth(reason).catch(() => ({ ok: false })),
  })
  if (r.ok) {
    const name = kinds.map((k) => ownGrants.GROUPS[k].name).join(', ')
    desktopLog(choice === 'keep' ? `${name}: kept on for Bridge AI itself, as chosen at this computer with Touch ID or the login password (agents can use it).` : choice === 'clear' ? `${name}: no longer kept on for Bridge AI itself (chosen at this computer): it's taken off again once Bridge AI Screen has it.` : `${name}: trying again (chosen at this computer): Bridge AI takes its own off once Bridge AI Screen has it.`)
    setTimeout(() => keepOwnGrantsOff({ full: true }), 300)
  } else if (r.why) desktopLog(`Keep on Bridge AI (${kinds.join(',').slice(0, 40)}, ${String(choice).slice(0, 10)}) not done: ${r.why}`)
  tellHandover()
  return r
})
// Diagnose Bridge AI Screen (Settings › Permissions › Show Details): who macOS counts as responsible
// for it, where it runs from and as what, what it says it may do and what a new process says, what it
// couldn't start lately, and the app's own side; each line in logs/desktop.log too. Asks nothing.
const FOUR = { screen: 'Screen Recording', accessibility: 'Accessibility', listen: 'Input Monitoring', post: 'posting keys' }
const fourSaid = (x) => (x ? Object.entries(FOUR).map(([k, name]) => `${name} ${x[k] === true ? 'on' : x[k] === false ? 'off' : 'unknown'}`).join(', ') : 'no answer')
async function diagnoseScreen() {
  const d = await bridgeScreen.diag().catch(() => null)
  const st = bridgeScreen.state()
  const own = await ownNow({ full: true }).catch(() => null)
  const h = handedNow()
  const lines = [
    `Bridge AI ${app.getVersion()}${BUNDLED ? '' : ' (from source)'}, pid ${process.pid}, ${bundleId() || 'no bundle id'}${SECOND_COPY ? ', a second copy (it never starts Bridge AI Screen)' : ''}.`,
    d ? `Bridge AI Screen: pid ${d.pid}, responsible pid ${d.responsible ?? 'unknown'} (${d.responsible === d.pid ? 'its own' : 'not its own'}, ${d.how || 'unknown'}), ${d.id || 'no bundle id'}${d.team ? `, team ${d.team}` : ', signed ad hoc'}.` : `Bridge AI Screen: not running (${st.why || 'not started yet'}).`,
    d ? `Its place: ${d.bundle || 'unknown'}.` : null,
    d ? `What it may do, as it says: ${fourSaid(d.status)}.` : null,
    d ? (d.probe && !d.probe.error ? `What a new process of it may do now: ${fourSaid(d.probe)} (pid ${d.probe.pid}, responsible pid ${d.probe.responsible ?? 'unknown'}).` : `A new process of it: ${d.probe?.error || 'no answer'}.`) : null,
    d && Array.isArray(d.errors) && d.errors.length ? `What it couldn't start lately: ${d.errors.slice(-5).join('; ')}.` : null,
    `What Bridge AI itself may do, as it reads it: ${fourSaid(own)}.`,
    `Handed to Bridge AI Screen: ${h === 'all' ? 'all (the app\'s state can\'t be read)' : Object.keys(h).join(', ') || 'none yet'}. Waiting: ${handover.pending?.join(', ') || 'none'}; lost: ${handover.lost?.join(', ') || 'none'}; on for Bridge AI instead: ${handover.instead?.join(', ') || 'none'}.`,
    ...(st.trouble?.history || []).slice(0, 5).map((x) => `Stopped ${new Date(x.at).toISOString()}: ${x.said}`),
  ].filter(Boolean)
  for (const l of lines) desktopLog(`Diagnose: ${l}`)
  return { at: Date.now(), lines }
}
ipc.handle('bridge:screen-diagnose', async (e) => (fromApp(e) && IS_MAC ? diagnoseScreen() : null))
// Whether a management service enrolled this Mac (profiles status): only then can a profile keep a
// permission on Bridge AI after it's reset. Asked once a run; it asks nothing of you.
let managedIs = null
function managedMac() {
  if (managedIs) return managedIs
  managedIs = new Promise((resolve) => execFile('/usr/bin/profiles', ['status', '-type', 'enrollment'], { timeout: 10000 }, (err, out) => resolve(!err && ownGrants.enrolled(out))))
  return managedIs
}
// Try again, from the card when something stopped Bridge AI Screen.
ipc.handle('bridge:screen-restart', async (e) => (fromApp(e) && IS_MAC ? bridgeScreen.restart().then((ok) => { tellHandover(); return ok }) : null))
// ---------- Remote Screen and Preview (remote.js) ----------
// The capture page's screens and windows (macOS asks about Screen Recording the first time, when
// someone looks), and "Let my other devices control this computer" turned on here: on a Mac, macOS's
// Accessibility question then, as for pasting where you're typing.
let remote = null
let remoteShared = null
ipc.handle('bridge:remote-sources', async (e) => (fromApp(e) && remote ? remote.sources() : null))
ipc.handle('bridge:remote-thumbs', async (e) => (fromApp(e) && remote && remote.isCapture(e.sender) ? remote.thumbs() : null))
ipc.handle('bridge:remote-control-ask', async (e) => {
  if (!fromApp(e) || !remote) return null
  if (!IS_MAC) return 'ok'
  remote.setControl(true)
  const r = await perms.ask('accessibility')
  reportPerms()
  return r
})
ipc.handle('bridge:remote-control-access', async (e) => (fromApp(e) ? (!IS_MAC || !!(await bridgeScreen.status({ fresh: true }))?.accessibility) : null))
// Another computer's screen in a window of its own, on the display the asking window is on, and
// fitted to that screen's shape once the page knows it (remote.js view, fit).
ipc.handle('bridge:remote-view', (e, o) => {
  if (!fromApp(e) || !remote || !o || (o.machine != null && !/^[A-Za-z0-9_-]{1,20}$/.test(String(o.machine)))) return false
  const from = BrowserWindow.fromWebContents(e.sender)
  remote.view({ machine: o.machine || null, name: typeof o.name === 'string' ? o.name.slice(0, 80) : '', near: from && !from.isDestroyed() ? from.getBounds() : null })
  return true
})
ipc.handle('bridge:remote-fit', (e, o) => {
  const w = fromApp(e) && remote ? BrowserWindow.fromWebContents(e.sender) : null
  if (!w || !remote.isView(w) || !o) return false
  return remote.fit(w, { w: Number(o.w), h: Number(o.h), chrome: Number(o.chrome) })
})
// Where each computer's screen window was left (remote.js view), in the app's own folder.
const VIEW_STATE = path.join(app.getPath('userData'), 'screen-windows.json')
const viewSizes = {
  get: (key) => { try { return JSON.parse(fs.readFileSync(VIEW_STATE, 'utf8'))[key] || null } catch { return null } },
  set: (key, b) => { try { const all = (() => { try { return JSON.parse(fs.readFileSync(VIEW_STATE, 'utf8')) } catch { return {} } })(); all[key] = { x: b.x, y: b.y, width: b.width, height: b.height }; fs.writeFileSync(VIEW_STATE, JSON.stringify(all)) } catch { /* ignore */ } },
}
// Whether macOS lets the app use the mic: granted, denied, restricted or not-determined.
ipc.handle('bridge:media-access', (e, kind) => (fromApp(e) && kind === 'microphone' && IS_MAC ? systemPreferences.getMediaAccessStatus('microphone') : null))
// The mic, asked of macOS before the page opens it (src/audio/pcm.js askMic): the first time, macOS
// asks its own question, where opening the mic alone can be turned down with no question at all.
ipc.handle('bridge:media-ask', async (e, kind) => {
  if (!fromApp(e) || kind !== 'microphone' || !IS_MAC) return null
  if (systemPreferences.getMediaAccessStatus('microphone') === 'not-determined') await systemPreferences.askForMediaAccess('microphone').catch(() => false)
  reportPerms()
  return systemPreferences.getMediaAccessStatus('microphone')
})
// macOS's answer about the mic forgotten (tccutil, for this app only), then asked again. For an
// answer kept from a version signed differently (up to 3.4.2), which can show as allowed in System
// Settings and still block the mic.
ipc.handle('bridge:media-reset', async (e, kind) => {
  if (!fromApp(e) || kind !== 'microphone' || !IS_MAC) return null
  const id = await bundleIdReady()
  if (id) await new Promise((resolve) => execFile('/usr/bin/tccutil', ['reset', 'Microphone', id], { timeout: 10000 }, () => resolve()))
  await systemPreferences.askForMediaAccess('microphone').catch(() => false)
  reportPerms()
  return systemPreferences.getMediaAccessStatus('microphone')
})
// A notification to see whether macOS shows them (it doesn't say when they're turned off).
ipc.handle('bridge:notify-test', (e) => {
  if (!fromApp(e) || !Notification.isSupported()) return false
  new Notification({ title: 'Bridge AI', body: 'Notifications are on. You\'ll see one when an agent needs you or finishes.' }).show()
  return true
})
ipc.handle('bridge:focus-popout', (e, paneId) => {
  const w = fromAny(e) && pops.get(paneId)
  if (!w || w.isDestroyed()) return false
  w.show(); w.focus()
  return true
})

const NOT_OURS = `Another program is answering on port ${PORT}, where Bridge AI's server should be, and it isn't the one this app started, so Bridge AI won't show it.<br>Quit that program (or set <code>"port"</code> in ~/.bridge-ai/config.json), then reopen Bridge AI.`
const STARTING = 'Starting Bridge AI…'
// Once something answers at the app's address: the app's page when it proves it's the server this app
// started; another program's answer (a wrong proof: servergate.js) said as such, and its page never
// shown here; a server that doesn't answer the proof in time (a busy start, a Mac waking up) waited
// for, as starting, for up to a minute. From source, the page.
async function showServer() {
  if (!BUNDLED) { await proveServer(); return win.loadURL(URL_BASE) }
  const until = Date.now() + 60_000
  let said = false
  while (Date.now() < until) {
    if (await proveServer()) return win.loadURL(URL_BASE)
    if (gate.wrong()) return win.loadURL(splash(NOT_OURS))
    if (!said) { said = true; win.loadURL(splash(STARTING)).catch(() => {}) }
    await new Promise((r) => setTimeout(r, 1000))
  }
  return win.loadURL(splash(`Bridge AI's server on port ${PORT} isn't answering.<br>${RESTART_BUTTON()}`))
}
async function connect() {
  // (The app's own copy as built, before anything else: checkRoot.)
  if (BUNDLED && !rootOk && !(await checkRoot())) { tryLater('wasn\'t started: its own files didn\'t check out'); return win.loadURL(splash(CHANGED())) }
  // Never in the way of opening: if the check fails, use whatever server is there.
  if (await serverUp()) await replaceStale().catch(() => {})
  if (await serverUp() && BUNDLED && !(await proveServer())) await replaceUnproven().catch(() => {})
  // (A server this app can't prove it started, on the address it uses: its page isn't shown here.)
  if (await serverUp()) return showServer()
  win.loadURL(splash(STARTING))
  // Dev mode needs both ports; a normal server already on the API port would block it.
  if (DEV && !startedServer) {
    const api = await fetch(`http://127.0.0.1:${PORT - 1}/api/config`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false)
    if (api) return win.loadURL(splash(`Bridge AI is already running without hot reload.<br>Run <code>npm run stop</code>, then <code>npm run desktop:dev</code> again.`))
  }
  // (And again when the one it started has ended since: stopped with `npm run stop`, say.)
  if ((!startedServer || (BUNDLED && !serverChild)) && await startServer().catch(() => true) === false) return
  // The server is usually up in under half a second, so check often (for up to a minute; the dev
  // server can take longer the first time).
  for (let i = 0; i < 600; i++) {
    await new Promise((r) => setTimeout(r, 100))
    if (await serverUp()) return showServer()
  }
  win.loadURL(splash(BUNDLED
    ? `Couldn't start Bridge AI on port ${PORT}.<br>Another program may be using it: set <code>"port"</code> in ~/.bridge-ai/config.json and reopen.`
    : `Couldn't reach the server on port ${PORT}.<br>Run <code>npm start</code> in ${ROOT.replace(os.homedir(), '~')} and reopen Bridge AI.`))
}

// The page title carries the "needs you" count: "(2) Bridge AI". Mirror it on the Dock icon (macOS)
// or the taskbar (Windows, Linux).
// While a tool's long job runs and nothing needs you, the badge says how far it's got (a Mac:
// toolprogress.js), with the window closed too.
let lastCount = 0
function updateBadge(title) {
  const n = Number(/^\((\d+)\)/.exec(title || '')?.[1] || 0)
  paintBadge(n)
  if (n > lastCount && !win?.isFocused()) app.dock?.bounce('informational')
  lastCount = n
}
function paintBadge(n = lastCount) {
  if (app.dock) app.dock.setBadge(n ? String(n) : toolProgress?.badge() || '')
  else app.setBadgeCount?.(n)
}
// A tool's long job (server/tools/): the Dock's progress bar and badge, and a notification as it
// ends (toolprogress.js), from the app's feed (event: tools); the menu bar shows it too.
const toolProgress = toolProgressDesk.create({
  app, BrowserWindow, Notification,
  repaint: () => paintBadge(),
  focused: () => !!(win && !win.isDestroyed() && win.isFocused() && win.isVisible()),
  // (The job's form as it was, ToolHost.jsx bridge-tool-job; Tools where the window doesn't have it.)
  open: (j) => {
    const id = /^[\w-]{1,40}$/.test(j?.id || '') ? j.id : null
    tellMain(id ? `window.dispatchEvent(new CustomEvent('bridge-tool-job', { detail: { id: ${JSON.stringify(id)} } }))` : `window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:tools' } }))`, true).catch(() => {})
  },
  // (What a Quick Action made, from the app's own server: shown in Finder, where it was picked.)
  reveal: (p) => { if (typeof p === 'string' && path.isAbsolute(p) && fs.existsSync(p)) shell.showItemInFolder(p) },
})
// A tool's form as a window left it, kept at once as that window closes (and each window's before
// the app quits: before-quit), not a moment after its last change (toolprogress.js keepForms).
app.on('browser-window-created', (_e, w) => w.on('close', () => { toolProgressDesk.keepForms([w]) }))
// A Quick Action in Finder (server/quickactions.js, event: finder): the tool's form with the files
// picked there (Add Password…, or a merge of files from more than one folder), waiting unseen in the
// main window, with a notification that brings it forward (a note any program could leave never
// takes the screen); or why it couldn't start, said in a notification (a click opens Tools). What it
// ran says itself as it ends (toolProgress).
const finderNotes = new Set()
function onFinder(x) {
  if (typeof x?.tool === 'string' && Array.isArray(x.files)) {
    const files = x.files.filter((f) => typeof f?.file === 'string' && path.isAbsolute(f.file)).map((f) => ({ file: f.file, name: path.basename(f.file) }))
    tellMain(`window.dispatchEvent(new CustomEvent('bridge-tool', { detail: ${JSON.stringify({ id: x.tool, files, door: 'finder' })} }))`, false).catch(() => {})
    if (!Notification.isSupported()) return
    const what = files.length === 1 ? files[0].name : `${files.length} files`
    let n
    try { n = new Notification({ title: String(x.name || APP_NAME).slice(0, 120), body: `Its form for ${what} is ready in Bridge AI. Click to fill it in.`.slice(0, 240) }) } catch { return }
    n.on('click', () => { finderNotes.delete(n); if (!win || win.isDestroyed()) createWindow(); else { if (win.isMinimized()) win.restore(); win.show(); win.focus() } })
    n.on('close', () => finderNotes.delete(n))
    finderNotes.add(n)
    n.show()
    return
  }
  if (!x?.said || !Notification.isSupported()) return
  let n
  try { n = new Notification({ title: String(x.said.title || APP_NAME).slice(0, 120), body: String(x.said.body || '').slice(0, 240) }) } catch { return }
  n.on('click', () => { finderNotes.delete(n); tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:tools' } }))`, true).catch(() => {}) })
  n.on('close', () => finderNotes.delete(n))
  finderNotes.add(n)
  n.show()
}

// Files from one of your devices landed in Bridge AI Inbox (server/transfers.js): said once for each
// batch, quietly; a click shows the file in Finder, where it landed (inboxnote.js).
const inboxNote = inboxNoteDesk.create({
  Notification,
  reveal: (id) => fetch(`${URL_BASE}/api/transfers/${encodeURIComponent(id)}/reveal`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }),
})

// Pass It: something passed to this computer from another of your devices (server/passit.js),
// said once, quietly; a click opens Settings › Devices & Access › Pass It, where it's listed.
const passedLive = new Map() // id -> Notification (kept so macOS doesn't drop the click handler)
function notifyPassed(x) {
  if (!Notification.isSupported() || typeof x?.title !== 'string') return
  const n = new Notification({ title: x.title.slice(0, 120), body: String(x.body || '').slice(0, 200), silent: true })
  n.on('click', () => { tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'passit' } }))`, true).catch(() => {}); passedLive.delete(x.id) })
  n.on('close', () => passedLive.delete(x.id))
  passedLive.set(x.id, n)
  if (passedLive.size > 20) passedLive.delete(passedLive.keys().next().value)
  n.show()
}

// Agent notifications come from Bridge AI itself: watch the server's live fleet feed and post one
// when an agent starts waiting on you (with what it's asking) or finishes. Clicking it opens that
// agent, at its question.
const seen = new Map() // paneId -> { status, seq } last seen
const live = new Map() // paneId -> Notification (kept so macOS doesn't drop the click handler)
async function notifyFor(a) {
  const label = a.chief ? 'Chief of Staff' : a.title || a.tab || a.workspace
  const blocked = a.status === 'blocked'
  const q = blocked ? await fetch(`${URL_BASE}/api/agents/${encodeURIComponent(a.paneId)}/question`).then((r) => r.json(), () => null).catch(() => null) : null
  // Bridge AI's sounds off (the speaker in the top bar): it still shows, quietly.
  const quiet = await fetch(`${URL_BASE}/api/config`).then((r) => r.json()).then((c) => c.alertSounds === false, () => false).catch(() => false)
  const n = new Notification({
    title: blocked ? (q?.text ? `${label} needs you` : 'Needs you') : 'Finished',
    subtitle: `${a.workspace}${a.tab && a.tab !== label ? ` › ${a.tab}` : ''}`,
    body: q?.text || label,
    silent: !blocked || quiet,
  })
  n.on('click', () => {
    if (!win) return
    tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: ${JSON.stringify(a.paneId)}, view: ${JSON.stringify(blocked ? 'chat' : undefined)} } }))`, true).catch(() => {})
    live.delete(a.paneId)
  })
  n.on('close', () => live.delete(a.paneId))
  live.get(a.paneId)?.close()
  live.set(a.paneId, n)
  n.show()
}
let primed = false
let shownSession
function onFleet(f) {
  // Another herdr session in view: its agents are new here, not news, and the last session's only
  // left the view (they didn't finish). The same pane ids name other agents there.
  if ((f.session ?? null) !== shownSession) { if (shownSession !== undefined) { seen.clear(); primed = false } shownSession = f.session ?? null }
  // (The menu bar looks at what needs you when an agent starts or stops waiting on you.)
  menuBar?.fleet(f)
  if (f.down) return
  for (const a of f.agents || []) {
    const before = seen.get(a.paneId)
    // A change to "needs you" or "finished", or a new agent that shows up already there. The
    // state counter catches quick tasks that start and finish between two updates.
    const changed = before ? before.status !== a.status || before.seq !== a.seq : primed
    if (changed && (a.status === 'blocked' || a.status === 'done') && !a.muted) {
      // Skip it if you're already looking at Bridge AI.
      if (!(win && win.isFocused() && win.isVisible())) notifyFor(a).catch(() => {})
    }
    seen.set(a.paneId, { status: a.status, seq: a.seq })
  }
  primed = true
}
async function watchFleet() {
  for (;;) {
    try {
      // (A server found running, or one that restarted: checked again before the app or its windows
      // send it anything, its key included; one that isn't proven is tried again in a moment.)
      if (!(await proveServer()) && BUNDLED) throw new Error('not proven')
      // x-bridge-desktop: this is the app's own feed, which also hears "allow it here" (onFixAsk).
      const res = await fetch(`${URL_BASE}/api/events`, { headers: { Accept: 'text/event-stream', 'x-bridge-desktop': app.getVersion() } })
      reportPerms()
      if (!res.ok || !res.body) throw new Error(String(res.status))
      const dec = new TextDecoder()
      let buf = ''
      for await (const chunk of res.body) {
        buf += dec.decode(chunk, { stream: true })
        let i
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i)
          buf = buf.slice(i + 2)
          const fleet = /^event: fleet$/m.test(block)
          const rem = /^event: remote$/m.test(block)
          const sign = /^event: sign-state$/m.test(block)
          const over = /^event: sign-start-over$/m.test(block)
          const foot = /^event: footprint$/m.test(block)
          const callsSaid = /^event: calls$/m.test(block)
          const toolsSaid = /^event: tools$/m.test(block)
          const passed = /^event: passed$/m.test(block)
          const inboxSaid = /^event: inbox$/m.test(block)
          const finderSaid = /^event: finder$/m.test(block)
          if (!fleet && !rem && !sign && !over && !foot && !callsSaid && !toolsSaid && !passed && !inboxSaid && !finderSaid && !/^event: fix-ask$/m.test(block)) continue
          const data = block.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('\n')
          // (Only from the server the app proved it started: servergate.js.)
          if (!gate.feed()) continue
          // The card's calls changed (or, as it connects, that it says so): looked at now (watchCalls).
          if (callsSaid) { callsPushed = true; floatLook?.(); continue }
          // A tool's job moved, started or ended (server/tools/index.js active()).
          if (toolsSaid) { try { const st = JSON.parse(data); toolProgress.update(st); menuBar?.jobs(st) } catch { /* partial frame */ } continue }
          // Something passed to this computer from another of your devices (server/passit.js).
          if (passed) { try { notifyPassed(JSON.parse(data)) } catch { /* partial frame */ } continue }
          // Files from one of your devices landed in Bridge AI Inbox (server/transfers.js).
          if (inboxSaid) { try { inboxNote.say(JSON.parse(data)) } catch { /* partial frame */ } continue }
          // A Quick Action in Finder: its form, or why it couldn't start (onFinder).
          if (finderSaid) { try { onFinder(JSON.parse(data)) } catch { /* partial frame */ } continue }
          // What Bridge AI Uses: the page is looking (the app says its processes now), or Close that window.
          if (foot) { try { const f = JSON.parse(data); if (f.close) footprint?.close(f.close); else footprint?.ask() } catch { /* partial frame */ } continue }
          if (over) { if (BUNDLED && appKeys().startOver()) startOverServer().catch(() => {}); continue }
          try { if (fleet) onFleet(JSON.parse(data)); else if (rem) remote?.onEvent(JSON.parse(data)); else if (sign) { if (BUNDLED) appKeys().heard(JSON.parse(data)) } else onFixAsk(JSON.parse(data)) } catch { /* partial or bad frame */ }
        }
      }
    } catch { /* server down or restarting; retry */ }
    callsPushed = false // (a server that comes back says so again)
    // (And its tools' jobs: none shown running while it's gone; it says them again as it comes back.)
    toolProgress.update({ running: [], ended: [] }); menuBar?.jobs({ running: [] })
    // (Checked again before the windows send it anything, once the feed is back.)
    serverGone()
    // The feed gone: nobody is known to be viewing this screen until it says so again (it does as it
    // connects), so the display may sleep, and the badge goes.
    remote?.onEvent({ t: 'sessions', list: [], asks: [] })
    await new Promise((r) => setTimeout(r, 3000))
  }
}

// Start Over (server/signing.js, after Touch ID or the Mac's password): the app has kept its keys that
// wouldn't open and made new ones (windowauth.js startOver); the server is started again with them,
// checked, and the window shows it again.
async function startOverServer() {
  stopServer()
  for (let i = 0; i < 50 && await serverUp(); i++) await new Promise((r) => setTimeout(r, 100))
  stoppingServer = false
  if (!(await startServer())) return
  for (let i = 0; i < 300 && !(await serverUp()); i++) await new Promise((r) => setTimeout(r, 100))
  if (win && !win.isDestroyed()) await showServer().catch(() => {})
}
// Quitting leaves the server (and your agents) running. This stops the server; agents keep
// running in the terminal host unless Keep agents running is off (Settings › General).
function stopServer() {
  stoppingServer = true
  try { const pid = Number(fs.readFileSync(PID, 'utf8')); if (pid) process.kill(pid, 'SIGTERM') } catch { /* not running */ }
  try { fs.rmSync(PID) } catch { /* fine */ }
}
// Ask the terminal host to end its agents and exit, with the two messages every version of it
// understands (server/runtime/ptyhost.js). Its socket and token are in the data folder.
function stopAgents() {
  return new Promise((resolve) => {
    let info
    try { info = JSON.parse(fs.readFileSync(path.join(DATA, 'host', 'host.json'), 'utf8')) } catch { return resolve() }
    const s = require('node:net').connect(info.sock)
    const done = () => { s.destroy(); resolve() }
    s.on('connect', () => s.write(`${JSON.stringify({ t: 'hello', token: info.token, protocol: info.protocol })}\n${JSON.stringify({ t: 'quit' })}\n`))
    s.on('error', done)
    s.on('close', done)
    setTimeout(done, 3000)
  })
}
// Quit and Stop Agents: the server first (it saves your agents, to resume them next time), then
// them. Not from under a server that's still running (one this app didn't start).
async function stopAllAndQuit() {
  stopServer()
  for (let i = 0; i < 30 && await serverUp(); i++) await new Promise((r) => setTimeout(r, 100))
  if (!(await serverUp())) await stopAgents()
  app.quit()
}

function toggleWindow() {
  if (!win) return createWindow()
  if (win.isFocused()) win.hide()
  else { forward(); win.show(); win.focus() }
}
// With no Dock icon (the menu bar only: macmode.js), the app itself comes forward with its window,
// as it doesn't by itself then.
const forward = () => { if (IS_MAC && macMode.hidden()) app.focus({ steal: true }) }
// The Computer Use Key, press by press (cukey.js): one line in desktop.log for each, from the key
// going down to what came of it, and the companion's tile by the pointer meanwhile (remote.js keyTile).
const showMain = () => { forward(); if (!win || win.isDestroyed()) { createWindow(); return } if (win.isMinimized()) win.restore(); win.show(); win.focus() }
const cuPresses = cuKeyDesk.create({ log: desktopLog, tile: (o) => remote?.keyTile?.(o), show: showMain })
// One of the app's own windows in front: the key goes to the box there, shown, as dictation's goes to
// the page in front.
const oursInFront = () => { const w = BrowserWindow.getFocusedWindow(); return !!w && !w.isDestroyed() && (w === win || [...pops.values(), ...machineWins.values()].includes(w)) }
// On This Mac in the app (macmode.js): the Tools key (Bridge AI forward at Tools, from any app) and
// the menu bar only, as /api/calls says (placeFloat), and what came of them told back for Settings.
const macMode = macModeDesk.create({
  app, globalShortcut, log: desktopLog,
  openTools: () => { forward(); tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:tools' } }))`, true).catch(() => {}) },
  // The Computer Use Key (macmode.js), as dictation's key: down, the tile by the pointer at once
  // (Listening…) and the box listening for the task (src/components/ScreenPilot.jsx takeKey) in the
  // main window without it coming forward, so the app you're in stays in front for the task; let go,
  // the words are the task, which starts (the box comes forward only for what's missing, an error or
  // an Approve: bridge:cu-key). Tapped, the box to type in. In one of the app's own windows, the box
  // there, shown. Heard as dictation's key is (bridgekeys' hotkey: no permission), once the app's
  // copy is as built (rootOk).
  openPilot: () => { forward(); tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-screen-pilot', { detail: { key: 'tap' } }))`, true).catch(() => {}) },
  pilotDown: (at, info, key) => {
    const front = oursInFront()
    cuPresses.down(at, info, key, { tile: !front })
    tellMain(`window.dispatchEvent(new CustomEvent('bridge-computer-use-key', { detail: { type: 'down', at: ${Number(at) || 0}${front ? '' : ', quiet: true'} } }))`, front, true)
      .then((r) => { if (r === null) cuPresses.unheard('its page isn\'t up yet') }, (e) => cuPresses.unheard(e.message))
  },
  pilotUp: (at, { tap = false, gone = false } = {}) => {
    cuPresses.up(at, { tap, gone })
    // (gone: its listener ended, or the key changed, while it was held: the page drops what it heard.)
    tellMain(`window.dispatchEvent(new CustomEvent('bridge-computer-use-key', { detail: { type: 'up', at: ${Number(at) || 0}${tap ? ', tap: true' : ''}${gone ? ', gone: true' : ''} } }))`, false).catch(() => {})
    if (tap) { forward(); tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-screen-pilot', { detail: { key: 'tap' } }))`, true).catch(() => {}) }
  },
  listen: IS_MAC ? (o) => (rootOk ? dictation.helperSource({ bin: process.env.BRIDGE_KEYS || screenTool('bridgekeys'), ...o }) : null) : null,
  report: (said) => { ownApi('/mac/app', { method: 'POST', body: said }).catch(() => {}) },
})
// What the box made of a press of the key (src/components/ScreenPilot.jsx): written in the log with
// it, and the box brought forward when it needs you. From the main window's own page only.
ipc.handle('bridge:cu-key', (e, r) => {
  if (!fromApp(e) || !win || win.isDestroyed() || e.sender !== win.webContents || !r || typeof r !== 'object') return null
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : null)
  return cuPresses.said({ phase: str(r.phase, 20), n: Number.isFinite(r.n) ? r.n : undefined, what: str(r.what, 40), id: str(r.id, 40), mode: str(r.mode, 20), model: str(r.model, 120), code: str(r.code, 40), error: str(r.error, 300), kept: r.kept === true, words: typeof r.words === 'string' ? (r.words.length > 200 ? `${r.words.slice(0, 199)}…` : r.words) : null })
})

// From the menu, so it works when the window can't: an update the page trips over leaves no way to
// its own Update button. Asks the server, which checks GitHub and installs as Settings › About does.
async function checkForUpdates() {
  const say = (o) => dialog.showMessageBox(win && !win.isDestroyed() ? win : undefined, { type: 'info', ...o })
  let u
  try { u = await fetch(`${URL_BASE}/api/updates?refresh=1`, { signal: AbortSignal.timeout(20000) }).then((r) => r.json()) } catch (e) { return say({ type: 'warning', message: 'Couldn\'t check for an update', detail: `${APP_NAME} isn't answering yet (${e.message}). Try again in a minute.` }) }
  if (u.error) return say({ type: 'warning', message: 'Couldn\'t check for an update', detail: u.error })
  if (u.disabled) {
    // (Where Settings says it, from the one table: shared/places.js.)
    const at = await rootImport(path.join('shared', 'places.js')).then((m) => m.placeEn('about'), () => 'Settings › About & Updates')
    return say({ message: 'Checking for updates is turned off', detail: `Turn on Check for new versions in ${at}.` })
  }
  // This app can be behind the server it shows: one run from your clone (npm start) is as new as the
  // clone, and the app around it only updates when asked. The app's own version counts too, and so
  // does the newest release's macOS minimum: a Mac that can't open it isn't offered it.
  const mine = app.getVersion()
  const appBehind = !!u.latest && newer(u.latest, mine)
  const held = u.held || (appBehind ? u.below : null)
  if (held) return say({ message: `${APP_NAME} ${held.latest} needs macOS ${held.macos} or later`, detail: `This Mac has macOS ${held.have}, so ${APP_NAME} stays on ${u.held ? u.current : mine}, which keeps working. Update macOS in System Settings › General › Software Update to get newer versions.` })
  if (!u.available && !appBehind) return say({ message: `You're on the latest version (${u.current})` })
  const forApp = !u.available && appBehind
  if (u.how !== 'app' && !(forApp && u.appUpdate)) return say({ message: `${APP_NAME} ${u.latest} is out`, detail: u.command ? `Update from a terminal:\n${u.command}` : '' })
  const { response } = await say({ message: `${APP_NAME} ${u.latest} is out`, detail: `You have ${forApp ? mine : u.current}. ${APP_NAME} restarts when the update is in.`, buttons: ['Update now', 'Later'], defaultId: 0, cancelId: 1 })
  if (response !== 0) return
  const r = await fetch(`${URL_BASE}/api/updates/install`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ app: forApp }), signal: AbortSignal.timeout(30000) }).then((x) => x.json(), (e) => ({ error: e.message }))
  if (r?.error) return say({ type: 'warning', message: 'Couldn\'t update', detail: r.error })
  if (r?.started) watchUpdateInstall(say)
}
// If the installer fails before closing the app (download or checksum error, say), surface it
// instead of leaving Check for Updates… silent after returning.
function watchUpdateInstall(say) {
  let tries = 0
  const tick = setInterval(async () => {
    if (quitting || relaunching || ++tries > 15) return clearInterval(tick)
    try {
      const st = await fetch(`${URL_BASE}/api/updates`, { signal: AbortSignal.timeout(5000) }).then((x) => (x.ok ? x.json() : null))
      if (st?.failed) {
        clearInterval(tick)
        say({ type: 'warning', message: 'Couldn\'t update', detail: st.failed.line || 'The installer stopped before finishing.' }).catch(() => {})
      }
    } catch { /* server stopped for the update, or restarting */ }
  }, 2000)
  tick.unref?.()
}
// If the last update installed the new version but couldn't reopen Bridge AI (install.sh /
// install.ps1 wrote relaunch-failed.json), log it once and show a notification pointing to About &
// Updates (which keeps the notice until dismissed).
function noteRelaunchFailure() {
  const file = path.join(DATA, 'cache', 'update', 'relaunch-failed.json')
  let m = null
  try { m = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) } catch { return }
  if (!m || typeof m !== 'object' || m.notified) return
  if (m.at && Date.now() - Number(m.at) >= 7 * 24 * 60 * 60 * 1000) return
  const ver = typeof m.version === 'string' && m.version ? m.version : app.getVersion()
  const why = typeof m.line === 'string' && m.line ? m.line.slice(0, 300) : ''
  desktopLog(`Bridge AI ${ver} didn't reopen by itself after updating${why ? `: ${why}` : ''}.`)
  try { fs.writeFileSync(file, JSON.stringify({ ...m, notified: Date.now() })) } catch { /* not fatal */ }
  if (!Notification.isSupported()) return
  const n = new Notification({
    title: 'Bridge AI didn\'t reopen after updating',
    body: `${APP_NAME} ${ver} is installed, but couldn't reopen by itself${why ? ` (${why})` : ''}. Click for details.`,
  })
  n.on('click', () => tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'about' } }))`, true).catch(() => {}))
  n.show()
}
// 1.24.0 < 1.24.1 < 2.0.0, and a pre-release before its version (3.13.0-beta.1 < 3.13.0), as
// shared/version.js compares them (a copy: this file can't import it before it's needed).
const parts = (v) => { const [core, pre = ''] = String(v).replace(/^v/, '').split('+')[0].split(/-(.*)/s); return [...core.split('.').map((n) => Number(n) || 0), pre] }
const newer = (a, b) => {
  const x = parts(a)
  const y = parts(b)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  if (!x[3] || !y[3]) return !x[3] && !!y[3]
  const p = x[3].split('.')
  const q = y[3].split('.')
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === q[i]) continue
    if (p[i] === undefined || q[i] === undefined) return q[i] === undefined
    const pn = /^\d+$/.test(p[i])
    const qn = /^\d+$/.test(q[i])
    if (pn && qn) return Number(p[i]) > Number(q[i])
    return pn !== qn ? qn : p[i] > q[i]
  }
  return false
}

// ---------- Updating by itself while you're away ----------
// Settings › About & Updates › Update by itself while you're away (on unless turned off), in the
// built app on a Mac or Windows: from source it's your clone (git pull), and on Linux the package
// asks for a password. Once a minute the server says whether there's a release to update to and
// anything of its own running (/api/updates/auto: agents, a meeting, dictation). While there is
// one, this app says what it waits for itself: you using the computer, battery power, and what each
// of its windows holds (src/busy.js, asked through preload.js; a window that doesn't answer in 3
// seconds counts as busy). When neither waits it's all asked again, and then the same install as
// Update now runs (the server asks GitHub once more first). Nothing is shown meanwhile, or after.
// shared/autoupdate.js decides.
let rules = null
let locked = false
let wokeAt = 0
let asked = 0
const asking = new Map() // id -> { wc, done }
ipc.on('bridge:busy-said', (e, id, answer) => { const a = asking.get(id); if (a && e.sender === a.wc) a.done(Array.isArray(answer) ? answer.slice(0, 20) : null) })
function askWindow(w) {
  return new Promise((resolve) => {
    const id = ++asked
    const done = (a) => { clearTimeout(timer); asking.delete(id); resolve(a) }
    const timer = setTimeout(() => done(null), 3000)
    asking.set(id, { wc: w.webContents, done })
    try { w.webContents.send('bridge:busy-ask', id) } catch { done(null) }
  })
}
async function whileAway() {
  return rules.desktopWhy({
    idle: powerMonitor.getSystemIdleTime(),
    locked: locked || powerMonitor.getSystemIdleState(1) === 'locked',
    woke: wokeAt ? (Date.now() - wokeAt) / 1000 : null,
    battery: !!powerMonitor.isOnBatteryPower?.(),
    windows: await Promise.all(BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed()).map(askWindow)),
  })
}
const local = (p, body) => fetch(`${URL_BASE}/api${p}`, { ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30000) }).then((r) => (r.ok ? r.json() : null))
// This computer's Bridge AI in your browser, let in by a one-time link (server/apiauth.js): a browser
// it hasn't let in yet would otherwise say how to get in.
async function openInBrowser() {
  const r = await local('/browser-link', {}).catch(() => null)
  shell.openExternal(r?.url || URL_BASE)
}
let updating = false
async function updateWhileAway() {
  if (updating) return
  updating = true
  try {
    rules ||= await rootImport(path.join('shared', 'autoupdate.js'))
    if (!(await local('/updates/auto'))?.release) return
    // Said, and when both say it's the time, said again right before.
    const ready = async () => !!(await local('/updates/auto', { why: await whileAway() }))?.ready
    if (!(await ready()) || !(await ready())) return
    await local('/updates/install', { auto: true })
  } finally { updating = false }
}
function startUpdatingWhileAway() {
  if (!BUNDLED || !(IS_MAC || process.platform === 'win32')) return
  powerMonitor.on('lock-screen', () => { locked = true })
  powerMonitor.on('unlock-screen', () => { locked = false })
  powerMonitor.on('resume', () => { wokeAt = Date.now() })
  setInterval(() => { updateWhileAway().catch(() => {}) }, 60 * 1000)
}

// The wake-up ping: a computer you reach from your phone or another computer finds its way back by
// itself, with no one at it. As this Mac wakes, its screen unlocks, or Electron sees the network come
// back, and every WAKE_EVERY besides: the server is checked first (one that's gone, though nothing
// said so, is started again, unless the app is quitting, stopping it, or waiting out tryLater), then
// asked to check its relay and its links to your other computers now and start again any that have
// gone (POST /api/system/wake). A few seconds after waking, as the network comes up.
const WAKE_EVERY = 5 * 60_000
let pinging = false
async function wakePing(why) {
  if (pinging || quitting || stoppingServer || relaunching) return
  pinging = true
  try {
    if (!(await serverUp())) {
      if (BUNDLED && !serverChild && !later && startedServer) { desktopLog(`Bridge AI's server wasn't answering (${why}); starting it again.`); await connect().catch(() => {}) }
      return
    }
    if (BUNDLED && !gate.proven) return // (nothing goes to a server that hasn't proved itself)
    await local('/system/wake', {}).catch(() => null)
  } finally { pinging = false }
}
function startWakePing() {
  const soon = (why) => setTimeout(() => { wakePing(why).catch(() => {}) }, 4000)
  powerMonitor.on('resume', () => soon('woke'))
  powerMonitor.on('unlock-screen', () => soon('unlocked'))
  // (Electron says whether the network is up, but not when it changes: looked at every 20 s.)
  let was = true
  setInterval(() => { let on = true; try { on = require('electron').net.isOnline() } catch { /* can't tell */ } if (on && !was) soon('back online'); was = on }, 20_000).unref?.()
  setInterval(() => { wakePing('every few minutes').catch(() => {}) }, WAKE_EVERY).unref?.()
}

// What the window remembers about its layout (open tabs, panel sizes, what's expanded), forgotten,
// as the crash screen's Reset this window's layout does: for a window that can't show that screen.
const resetLayout = () => win?.webContents.executeJavaScript(`(() => { const keep = new Set(['cc-appearance', 'cc-theme', 'cc-toured', 'cc-lang']); try { for (const k of Object.keys(localStorage)) if (k.startsWith('cc-') && !keep.has(k)) localStorage.removeItem(k) } catch {} location.reload() })()`).catch(() => {})

function buildMenu() {
  const login = app.getLoginItemSettings().openAtLogin
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Bridge AI', submenu: [
      { role: 'about' },
      { label: 'Check for Updates…', click: () => { checkForUpdates().catch(() => {}) } },
      { type: 'separator' },
      { label: 'Open at Login', type: 'checkbox', checked: login, click: (m) => app.setLoginItemSettings({ openAtLogin: m.checked }) },
      { label: 'Show or Hide Bridge AI', accelerator: SHORTCUT, registerAccelerator: false, click: toggleWindow },
      { type: 'separator' },
      ...(IS_MAC ? [{ role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }] : []),
      { role: 'quit' },
      { label: 'Quit and Stop Agents', click: () => { stopAllAndQuit().catch(() => app.quit()) } },
    ] },
    { role: 'editMenu' },
    { label: 'View', submenu: [
      // ⌘R: Reload, unless a sheet with focus takes it as Fill Right (contextmenu.js pageFirst).
      contextMenu.pageFirst({ label: 'Reload', accelerator: 'CmdOrCtrl+R' }, () => win?.webContents.reload()),
      { label: 'Reset This Window\'s Layout', click: resetLayout },
      { label: 'Open in Browser', click: () => { openInBrowser().catch(() => shell.openExternal(URL_BASE)) } },
      { type: 'separator' },
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
      { type: 'separator' },
      { role: 'togglefullscreen' },
      // (DevTools only from source: a built app's windows aren't opened to them.)
      ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }]),
    ] },
    { role: 'windowMenu' },
  ]))
}

// ---------- The floating card (Settings › Voice & Meetings) ----------
// A small window over the others, on every desktop and over full-screen apps: the meeting being
// recorded, Take notes when a call starts, Stop when it ends, a meeting's prep shortly before it
// starts, or what needs you. It's the app's own
// page (?float=1); this decides when it shows, from the server's /api/calls, every two seconds
// (at once when the card asks: a reminder put off or turned off), and from whether the screen is
// shared.
const FLOAT_STATE = path.join(app.getPath('userData'), 'float.json')
let float = null
let floatResize = null // resizing it by an edge (desktop/floatfit.js)
let floatHiddenFor = null // what was on the card when you hid it: it stays hidden until that changes
let floatKey = null
let floatMoved = false // the meeting's card went to the menu bar for a share
let floatKeep = null // what was on the card when you asked for it back from the menu bar during a share
// Not there while you share or record your screen: the meeting being recorded's card goes to the
// menu bar and comes back after, any other waits, and it's asked to be left out of pictures of the
// screen meanwhile (desktop/floatshare.js). Sharing starting or stopping: looked at again at once,
// with whether Bridge AI is looking at the screen itself (/api/calls capturing) as it is now.
const { make: watchSharing, place: placeOf } = require('./floatshare.js')
const floatShare = watchSharing({
  // (Asked each time it starts, so it's run only once the app's copy is as built: checkRoot.)
  bin: () => (!rootOk ? null : process.env.BRIDGE_CALLWATCH || (fs.existsSync(screenTool('callwatch')) ? screenTool('callwatch') : null)),
  mac: IS_MAC,
  onChange: () => { if (float && !float.isDestroyed()) float.setContentProtection(floatShare.hidden()); floatLook?.() },
})
function floatAt(w, h) {
  try {
    // Where you left it, kept whole on that screen (it was moved while small, say).
    const p = JSON.parse(fs.readFileSync(FLOAT_STATE, 'utf8'))
    const d = screen.getAllDisplays().find((x) => p.x >= x.bounds.x && p.x < x.bounds.x + x.bounds.width && p.y >= x.bounds.y && p.y < x.bounds.y + x.bounds.height)
    if (d) return { x: Math.max(d.workArea.x, Math.min(p.x, d.workArea.x + d.workArea.width - w)), y: Math.max(d.workArea.y, Math.min(p.y, d.workArea.y + d.workArea.height - h)) }
  } catch { /* first time */ }
  const a = screen.getPrimaryDisplay().workArea
  return { x: a.x + a.width - w - 12, y: a.y + 12 }
}
function showFloat() {
  if (float && !float.isDestroyed()) { if (!float.isVisible()) float.showInactive(); return }
  if (!gate.proven) return // (a server the app can't prove it started: servergate.js)
  const W = 324, H = 150
  const at = floatAt(W, H)
  float = new BrowserWindow(floatWindow({ width: W, height: H, x: at.x, y: at.y, title: `${APP_NAME} card`, preload: path.join(__dirname, 'preload.js') }))
  float.setAlwaysOnTop(true, 'floating')
  float.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  float.setContentProtection(floatShare.hidden())
  // Join and an invite's files, from a meeting's prep: in their own apps, as from the main window.
  float.webContents.setWindowOpenHandler(openLink(float))
  float.webContents.on('will-navigate', (e) => e.preventDefault())
  float.on('moved', () => { try { const b = float.getBounds(); fs.writeFileSync(FLOAT_STATE, JSON.stringify({ x: b.x, y: b.y })) } catch { /* read-only */ } })
  floatResize = floatResizer(float, screen)
  float.on('closed', () => { floatResize?.stop(); float = null })
  float.once('ready-to-show', () => float?.showInactive())
  float.loadURL(`${URL_BASE}/?float=1`)
}
// (The helper that says whether the screen is shared keeps running while a card waits for it.)
const hideFloat = () => { floatResize?.stop(); if (float && !float.isDestroyed() && float.isVisible()) float.hide() }
// The card, the menu bar, or neither, for what /api/calls says now (floatshare.js place).
function placeFloat(c) {
  if (!floatShare.sharing()) floatKeep = null
  const p = placeOf(c, { hiddenFor: floatHiddenFor, mac: IS_MAC, share: floatShare, watching: screenWatched || Date.now() < watchedUntil, capturing: !!c.capturing, moved: floatMoved, keep: floatKeep })
  floatKey = p.key
  floatMoved = p.moved
  if (p.show) showFloat()
  else hideFloat()
  menuBar?.calls(c, { bar: p.bar, instead: p.instead, forShare: p.moved })
  tray = menuBar?.live() ? menuBar.tray() : null
  macMode.apply(c)
}
let floatLook = null // looks again now, rather than in two seconds
let footprint = null // footprint.js, once the app is ready
// Every 2 seconds while something's going on (a call, a recording, Take notes asked, a meeting about
// to start, the card or the menu bar showing it); otherwise only when the server says what the card
// shows has changed (event: calls, over the app's feed) and every 30 seconds besides, so an idle app
// doesn't ask all day. A server from before, which doesn't say, every 2 seconds as ever.
let callsPushed = false
let meetPower = null
async function watchCalls() {
  for (;;) {
    let c = null
    try {
      c = await fetch(`${URL_BASE}/api/calls`, { signal: AbortSignal.timeout(3000) }).then((r) => (r.ok ? r.json() : null))
      if (c) placeFloat(c)
      // The computer kept awake while a meeting records (meetpower.js).
      if (c) meetPower?.recording(c.recording?.status === 'recording')
    } catch { /* server down or restarting */ }
    const going = !c || !!(c.recording || c.prompt || c.soon || c.capturing || c.calls?.length) || !!tray || !!(float && !float.isDestroyed() && float.isVisible()) || screenWatched || Date.now() < watchedUntil
    await new Promise((r) => { floatLook = r; setTimeout(r, going || !callsPushed ? 2000 : 30_000) })
    floatLook = null
  }
}

// ---------- In the menu bar all day (menubar.js) ----------
// Bridge AI's glyph in the menu bar (the system tray on Windows, and Linux where the desktop has
// one), with the next meeting, what needs you, Ask Chief of Staff and the quick actions in its menu;
// and, as before, the meeting's time up there with Pause, Stop and the way back to it, or Take notes
// when a call starts: instead of the card (Settings › Meetings & Voice), or for one meeting when you
// move its card up here. Made as the app is ready; told what /api/calls says (placeFloat, which asks
// for the card anyway) and when agents start or stop waiting on you (onFleet), never on a timer.
let menuBar = null
// The menu bar's item while the meeting's time or Take notes? is up there (menubar.js live), else
// null: something's going on, as the card's looks at /api/calls go by.
let tray = null
let focusRules = null // shared/focus.js: a wait gone quiet for days isn't counted, as in the title
let placeNames = null // shared/places.js: where Settings says it
// The app's own server, for the menu: the answer's JSON, or the server's own words when it says no.
async function ownApi(p, { method = 'GET', body } = {}) {
  const r = await fetch(`${URL_BASE}/api${p}`, { method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000) })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new Error(j?.error || `${APP_NAME} answered ${r.status}`)
  return j
}
function startMenuBar() {
  // (The app's own copy, once it's as built: rootImport.)
  rootImport(path.join('shared', 'focus.js')).then((m) => { focusRules = m }, () => {})
  rootImport(path.join('shared', 'places.js')).then((m) => { placeNames = m }, () => {})
  menuBar = menuBarDesk.create({
    Tray, Menu, nativeImage, appName: APP_NAME,
    api: ownApi,
    tellMain,
    openLink: (u) => openOutside(u),
    // (A Mac: the app comes forward for it, as its menu was picked from another app.)
    ask: (o) => { if (IS_MAC) app.focus({ steal: true }); return dialog.showMessageBox(o) },
    quiet: (i) => !!focusRules?.isQuiet(i),
    showCard: (forShare) => { floatHiddenFor = null; if (forShare) floatKeep = floatKey; floatMoved = false; showFloat() },
    showApp: () => { forward(); if (!win || win.isDestroyed()) createWindow(); else { if (win.isMinimized()) win.restore(); win.show(); win.focus() } },
    look: () => floatLook?.(),
    quit: () => app.quit(),
    settingsAt: () => placeNames?.placeEn('you') || 'Settings › You',
    notify: (title, body) => { if (Notification.isSupported()) new Notification({ title, body, silent: true }).show() },
  })
}
// Settings › You › Menu Bar (System Tray on Windows and Linux): whether it can show on this computer
// (Linux: where the desktop has a tray), and when it's turned on or off there, looked at now rather
// than at the next look at /api/calls.
ipc.handle('bridge:menubar', async (e, o) => {
  if (!fromApp(e) || !menuBar) return null
  if (o?.look === true) floatLook?.()
  return menuBar.status()
})
const fromFloat = (e) => !!float && !float.isDestroyed() && e.sender === float.webContents
// As big as the card at its zoom, up to the screen's size (opened, with AI Assist's suggestion, it's
// taller than a fixed 420 was, and was cut off; the card scrolls what's under its bar past that),
// from its bar's side (desktop/floatfit.js).
ipc.on('bridge:float-size', (e, w, h, low) => { if (fromFloat(e)) fitWhileResizing(float, screen, floatResize, w, h, low) })
// Resized by an edge or a corner: which one the pointer took, or null when it's let go.
ipc.on('bridge:float-resize', (e, edge) => { if (fromFloat(e)) floatResize.set(edge) })
ipc.handle('bridge:float-hide', (e) => { if (!fromFloat(e)) return false; floatHiddenFor = floatKey; floatShare.stop(); hideFloat(); return true })
// What the card shows changed on the server (a reminder put off, or turned off): looked at now.
ipc.handle('bridge:float-look', (e) => { if (!fromFloat(e)) return false; floatLook?.(); return true })
// Dragged from anywhere on it: kept whole on the screen it's over. (null, null): let go, so it's
// remembered there.
ipc.on('bridge:float-move', (e, x, y) => {
  if (!fromFloat(e)) return
  const b = float.getBounds()
  if (x == null || y == null) {
    // Let go near an edge of the screen (within 24 points of the card): against it, as a widget.
    // The card sits 12 of its pixels inside its window (more points when it's zoomed), so the
    // window goes that far past the edge's line.
    const a = screen.getDisplayMatching(b).workArea
    const m = Math.round(12 * zoomOf(float))
    const near = (v, edge) => Math.abs(v - edge) <= 24
    let { x: nx, y: ny } = b
    if (near(b.x + m, a.x)) nx = a.x - m + 8
    else if (near(b.x + b.width - m, a.x + a.width)) nx = a.x + a.width - b.width + m - 8
    if (near(b.y + m, a.y)) ny = a.y - m + 8
    else if (near(b.y + b.height - m, a.y + a.height)) ny = a.y + a.height - b.height + m - 8
    nx = Math.max(a.x - m, Math.min(nx, a.x + a.width - b.width + m))
    ny = Math.max(a.y, Math.min(ny, a.y + a.height - b.height + m))
    if (nx !== b.x || ny !== b.y) float.setPosition(Math.round(nx), Math.round(ny))
    try { const n = float.getBounds(); fs.writeFileSync(FLOAT_STATE, JSON.stringify({ x: n.x, y: n.y })) } catch { /* read-only */ }
    return
  }
  if (!Number.isFinite(x) || !Number.isFinite(y)) return
  const a = screen.getDisplayNearestPoint({ x: Math.round(x + b.width / 2), y: Math.round(y + b.height / 2) }).workArea
  float.setPosition(Math.round(Math.max(a.x, Math.min(x, a.x + a.width - b.width))), Math.round(Math.max(a.y, Math.min(y, a.y + a.height - b.height))))
})
// The main window, made if it was closed and loaded, for something the card asks of it.
// Switched to another of your computers, it's that one's page: what's for this computer (a meeting,
// an ask to allow something, an agent's notification) brings this computer's back first, rather
// than telling the other's.
async function mainReady() {
  // (Its page only from the server the app proved it started: servergate.js.)
  if (BUNDLED && !(await proveServer())) return null
  if (!win || win.isDestroyed()) {
    await createWindow()
    await new Promise((r) => setTimeout(r, 1500)) // the page sets itself up
  } else if (pages.of(win.webContents.getURL())?.kind === 'machine') {
    await win.loadURL(URL_BASE).catch(() => {})
    await new Promise((r) => setTimeout(r, 1500))
  }
  // Still opening (nothing loaded yet, or the splash while the server starts): told once its page is
  // there, which keeps what it's told until it listens (src/windowEvents.js), never the splash, where
  // nothing would hear it. Not there in a while: null, which the menu bar says as not ready yet.
  const own = () => !!win && !win.isDestroyed() && pages.of(win.webContents.getURL())?.kind === 'own'
  for (let i = 0; i < 120 && win && !win.isDestroyed() && !own(); i++) await new Promise((r) => setTimeout(r, 250))
  return own() ? win : null
}
// gesture: as if you'd clicked in the main window (watching a screen asks for one).
const tellMain = async (js, show, gesture = false) => {
  const w = await mainReady()
  if (!w) return null
  if (show) { if (w.isMinimized()) w.restore(); w.show(); w.focus() }
  return w.webContents.executeJavaScript(js, gesture).catch(() => {})
}
// Watch a screen, from the card: the window recording the meeting asks which screen (the main one,
// or this computer in a window of its own), as if you'd clicked there. It says how that went once
// it has (the page, recording.jsx): focus, the picker wants a click in that window itself, which is
// brought to the front to say so. Not waited on for ever: a picker can stay open a while. video:
// Record screen, the screen watched and recorded as a video too.
const WATCH_JS = (video) => `new Promise((done) => window.dispatchEvent(new CustomEvent('bridge-watch-screen', { detail: { done${video ? ', video: true' : ''} } })))`
ipc.handle('bridge:float-watch', async (e, o) => {
  if (!fromFloat(e)) return false
  const w = recorder && !recorder.isDestroyed() ? BrowserWindow.fromWebContents(recorder) : await mainReady()
  if (!w || w.isDestroyed()) return false
  const said = await Promise.race([w.webContents.executeJavaScript(WATCH_JS(o?.video === true), true).catch(() => null), new Promise((r) => setTimeout(() => r(null), 120_000))])
  if (said?.focus && !w.isDestroyed()) { if (w.isMinimized()) w.restore(); w.show(); w.focus() }
  return true
})
// Take notes for the call: the recording runs in the main window (it has the mic), shown or not.
// event: the calendar event picked on the card, with more than one on (else the main window's pick).
// resume: the meeting that stopped when Bridge AI closed, carried on instead (Resume recording on
// the card); fresh: a new meeting, picked over carrying that one on.
ipc.handle('bridge:float-start', async (e, { app: callApp, event, resume, fresh } = {}) => {
  if (!fromFloat(e) || typeof callApp !== 'string' || callApp.length > 60) return false
  const ev = event && typeof event === 'object' && typeof event.title === 'string' ? JSON.stringify(event) : null
  const more = typeof resume === 'string' && /^[\w-]{1,80}$/.test(resume) ? `, resume: ${JSON.stringify(resume)}` : fresh === true ? ', fresh: true' : ''
  await tellMain(`window.dispatchEvent(new CustomEvent('bridge-meeting-start', { detail: { app: ${JSON.stringify(callApp)}, event: ${ev && ev.length < 60_000 ? ev : 'null'}${more} } }))`, false)
  return true
})
// event: a calendar event's day and id, to open it in Today › Calendar with its prep. board: a
// meeting's live board, by its name (sent with the meeting, which an older app opens instead).
ipc.handle('bridge:float-open', async (e, { meeting, meetings, paneId, event, board } = {}) => {
  if (!fromFloat(e)) return false
  if (typeof board === 'string' && board && board.length <= 120 && !/[\\/]/.test(board)) await tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-board', { detail: { id: ${JSON.stringify(board)} } }))`, true)
  else if (event && typeof event.date === 'string' && /^\d{4}-\d\d-\d\d$/.test(event.date) && typeof event.id === 'string' && event.id.length < 400) await tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-event', { detail: ${JSON.stringify({ date: event.date, id: event.id })} }))`, true)
  else if (meetings === true) await tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } }))`, true)
  else if (typeof meeting === 'string' && /^[\w-]{1,80}$/.test(meeting)) await tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id: ${JSON.stringify(meeting)} } }))`, true)
  else if (typeof paneId === 'string' && paneId.length < 200) await tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: ${JSON.stringify(paneId)}, view: 'chat' } }))`, true)
  return true
})
// Which window records: closing the main one mid-meeting hides it instead (recording), and the
// floating card's Watch screen goes to the one recording (recorder), whichever that is.
// With it, the meeting it records (its id): what the app then asks the server about (serverSaid).
ipc.handle('bridge:recording', (e, on, o) => {
  if (!fromApp(e)) return true
  if (on) { recorder = e.sender; recorderMeeting = typeof o?.id === 'string' && o.id.length < 100 ? o.id : null; askServerCalls().catch(() => {}) } else if (recorder === e.sender) { recorder = null; recorderMeeting = null }
  if (e.sender === win?.webContents) recording = !!on
  return true
})
// Which meeting a call is (the call's prompt, Meetings): the app's own window asks the server, which
// reads the call app's window titles; the app lets it for 20 seconds after its own window says so.
ipc.handle('bridge:call-look', async (e, appName) => {
  if (!fromApp(e)) return false
  callLookAt = { at: Date.now(), app: typeof appName === 'string' && appName.length < 40 ? appName : null }
  await askServerCalls().catch(() => {})
  return true
})
// Why the app just said no to a screen this page asked for (screenpick.js), for it to say. since:
// when the page's ask began (a no for one it had let go before isn't this one's).
ipc.handle('bridge:screen-why', (e, since) => (fromApp(e) && screenPick ? screenPick.why(e.sender.id, Number.isFinite(since) ? since : 0) : null))
// The page let its ask go (Cancel): one the app is still answering is answered no now, so the page's
// next ask isn't held behind it (screenpick.js). Whether there was one.
ipc.handle('bridge:screen-cancel', (e) => (fromApp(e) && screenPick ? screenPick.cancel(e.sender.id) : false))
// How a screen this page asks for is answered, for what it says and its line in the log: macOS's own
// picker, or the app's own answer (off: why macOS's picker isn't used for the rest of this run); and
// whether the screen can be taken now (away, n: screenAway).
ipc.handle('bridge:screen-how', (e) => { if (!fromApp(e) || !screenWay) return null; screenAwayLook(); return { ...screenWay.how(), away: screenAway.now, n: screenAway.n } })
// The screen locked, or the computer asleep: no app may take the screen then (macOS and Windows say
// when: Electron's powerMonitor), and macOS's picker can't be used. now: 'asleep', 'locked' or null;
// n: how many times it has gone away in this run, so a page that waited through one can tell. Each
// change goes to the app's own pages (bridgeApp.onScreenAway), which don't open a picker into it nor
// ask again while it's away, and say so when none came (recording.jsx); an ask the app is answering
// itself is answered no at once (screenpick.js wentAway).
const screenAway = { locked: false, asleep: false, now: null, n: 0, heard: 0 }
function screenAwayIs(what, on, heard = true) {
  if (heard) screenAway.heard = Date.now()
  screenAway[what] = on
  const now = screenAway.asleep ? 'asleep' : screenAway.locked ? 'locked' : null
  if (now === screenAway.now) return
  if (now && !screenAway.now) screenAway.n++
  screenAway.now = now
  if (now) screenPick?.wentAway()
  for (const w of BrowserWindow.getAllWindows()) {
    try { if (!w.isDestroyed() && pages.of(w.webContents.getURL())?.kind === 'own') w.webContents.send('bridge:screen-away', { away: now, n: screenAway.n }) } catch { /* gone */ }
  }
}
// Looked at again as a page asks how (a lock or a wake not heard of): a page asking is awake, and
// the system says whether the screen is locked, unless a change was heard a moment ago (it may not
// have caught up yet: remote.js does the same).
function screenAwayLook() {
  if (Date.now() - screenAway.heard < 5000) return
  if (screenAway.asleep) screenAwayIs('asleep', false, false)
  let s = null
  try { s = powerMonitor.getSystemIdleState(1) } catch { return }
  if (s === 'locked' || s === 'active' || s === 'idle') screenAwayIs('locked', s === 'locked', false)
}
// macOS's picker given up until Bridge AI restarts (why: 'remote'), from the next screen asked for.
function noPicker(why) {
  if (screenWay?.off(why)) console.log(`Watch a screen: macOS's picker isn't used until Bridge AI restarts (${why}): the app gives the whole main screen instead`)
}

// Quit because you quit it (the menu, ⌘Q, the Dock), not to reopen nor as the computer shuts down:
// the server is told first (a moment at most), so none of your devices opens Bridge AI here again
// until it's opened here (server/remote.js appQuit). An update stops the app another way.
let relaunching = false
let systemGoing = false
let quitTold = false
// An update started recently (server/updates.js tried.json): the installer sends SIGTERM to close
// the app and server together, so before-quit shouldn't stall 800 ms or write remote-quit.json.
function updateInProgress() {
  try {
    const t = JSON.parse(fs.readFileSync(path.join(DATA, 'cache', 'update', 'tried.json'), 'utf8'))
    return !!t && !t.failed && t.from === app.getVersion() && Date.now() - Number(t.at || 0) < 10 * 60_000
  } catch { return false }
}
// The app on its way out, as it knows itself: quitting (you, or a signal: an update's installer stops
// the app and Bridge AI Screen together, and the app hears it a moment after Bridge AI Screen goes:
// screenhelper.js settleMs), or the computer shutting down. Never from a file a program could write.
function appClosing() { return quitting || systemGoing }
app.on('before-quit', (e) => {
  quitting = true
  if (quitTold || relaunching || systemGoing || updateInProgress()) return
  quitTold = true
  e.preventDefault()
  // (Not said, the server down or slow: a mark in the data folder it takes as it starts.) In the
  // same moment, each window's tool forms kept as they were left (toolprogress.js keepForms).
  const said = fetch(`${URL_BASE}/api/remote/app-quit`, { method: 'POST', signal: AbortSignal.timeout(800) })
    .then((r) => { if (!r.ok) throw new Error(String(r.status)) })
    .catch(() => { try { fs.writeFileSync(path.join(DATA, 'remote-quit.json'), JSON.stringify({ at: new Date().toISOString() })) } catch { /* not this time */ } })
  Promise.all([said, toolProgressDesk.keepForms(BrowserWindow.getAllWindows())]).finally(() => app.quit())
})
// The graphics process went away (Chromium starts it again): written down, to offer a report.
app.on('child-process-gone', (_e, d) => { if (!quitting) crashes.note(crashes.fromChildGone(d), { base: URL_BASE, data: DATA, version: app.getVersion(), fetch }).catch(() => {}) })
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus() } })
// Audio or video dropped on the Dock icon, or opened with Bridge AI from Finder (Open With; a
// folder's files too): transcribed (server/meetfiles.js), each as a meeting of its own, with the
// speech model and language picked in Settings, and Meetings shows how far each has got. The app
// sends them to its server, in pieces as the page does a file it's given (macOS lets the app read
// what you dropped on it; the server never reads your folders). Before the app is ready they wait.
const MEDIA = /\.(mp3|m4a|m4b|m4r|aac|wav|wave|aif|aiff|aifc|caf|flac|ogg|oga|opus|wma|amr|mp4|m4v|mov|qt|mkv|webm|avi|wmv|3gp|3g2|mpg|mpeg|mts|m2ts|ts|ac3)$/i
const toTranscribe = []
let transcribing = null
// A PDF or a picture (anything else that isn't a folder) goes to Bridge AI's tools: the window shows
// the tools for it (tools/ToolHost.jsx), and what a tool makes goes beside it. A PDF on its own
// (Open With, or Bridge AI as the app that opens PDFs: Settings › You › On This Mac) opens in Studio.
const toTools = []
let toolsTimer = null
app.on('open-file', (e, file) => {
  e.preventDefault()
  if (typeof file !== 'string' || !path.isAbsolute(file)) return
  if (!MEDIA.test(file) && !fs.statSync(file, { throwIfNoEntry: false })?.isDirectory()) {
    toTools.push(file)
    // (Several dropped at once come one by one: they're shown together.)
    clearTimeout(toolsTimer)
    if (app.isReady()) toolsTimer = setTimeout(toolsOpened, 300)
    return
  }
  toTranscribe.push(file)
  if (app.isReady()) transcribeOpened()
})
async function toolsOpened() {
  for (let i = 0; i < 90 && !(await serverUp()); i++) await new Promise((r) => setTimeout(r, 1000))
  const files = toTools.splice(0).map((p) => ({ file: p, name: path.basename(p) }))
  if (files.length) tellMain(`window.dispatchEvent(new CustomEvent('bridge-tool', { detail: { files: ${JSON.stringify(files)}, door: 'drop', opened: true } }))`, true).catch(() => {})
}
// The files a path stands for: itself, or a folder's audio and video, and its folders' (to 500).
async function mediaIn(p, depth = 0, out = []) {
  if (out.length >= 500) return out
  const st = await fs.promises.stat(p).catch(() => null)
  if (st?.isFile()) out.push({ path: p, name: path.basename(p), size: st.size, modified: st.mtimeMs })
  else if (st?.isDirectory() && depth < 6) {
    for (const d of (await fs.promises.readdir(p, { withFileTypes: true }).catch(() => [])).sort((a, b) => a.name.localeCompare(b.name))) {
      if (d.name.startsWith('.')) continue
      if (d.isDirectory()) await mediaIn(path.join(p, d.name), depth + 1, out)
      else if (d.isFile() && MEDIA.test(d.name)) await mediaIn(path.join(p, d.name), depth + 1, out)
    }
  }
  return out
}
function transcribeOpened() {
  if (transcribing) return
  transcribing = (async () => {
    for (let i = 0; i < 90 && !(await serverUp()); i++) await new Promise((r) => setTimeout(r, 1000))
    while (toTranscribe.length) {
      const files = []
      for (const p of toTranscribe.splice(0)) await mediaIn(p, 0, files)
      tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } }))`, true).catch(() => {})
      if (!files.length) continue
      const api = (p, o = {}) => fetch(`${URL_BASE}/api${p}`, { ...o, headers: { ...(o.body && !Buffer.isBuffer(o.body) ? { 'content-type': 'application/json' } : {}), ...(o.headers || {}) } }).then(async (r) => ({ ok: r.ok, j: await r.json().catch(() => ({})) }))
      const added = await api('/meetings/files', { method: 'POST', body: JSON.stringify({ files: files.map((f) => ({ name: f.name, size: f.size, modified: f.modified })), by: 'app' }) }).catch(() => null)
      if (!added?.ok) continue
      const piece = added.j.piece || 2 * 1024 * 1024
      for (const [i, x] of (added.j.items || []).entries()) {
        if (x.state === 'failed' || !files[i]) continue
        const h = await fs.promises.open(files[i].path, 'r').catch(() => null)
        if (!h) { await api(`/meetings/files/${encodeURIComponent(x.id)}`, { method: 'DELETE' }).catch(() => {}); continue }
        try {
          for (let at = 0, tries = 0; at < files[i].size;) {
            const buf = Buffer.alloc(Math.min(piece, files[i].size - at))
            const { bytesRead } = await h.read(buf, 0, buf.length, at)
            const body = buf.subarray(0, bytesRead)
            const r = await api(`/meetings/files/${encodeURIComponent(x.id)}?at=${at}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream', 'x-sha256': crypto.createHash('sha256').update(body).digest('hex') }, body }).catch(() => null)
            if (r?.ok) { at = r.j.have; tries = 0 } else if (!r || r.j?.code === 'damaged') { if (++tries > 5) break; await new Promise((ok) => setTimeout(ok, 1000 * tries)) } else break
          }
          await api(`/meetings/files/${encodeURIComponent(x.id)}/done`, { method: 'POST' }).catch(() => {})
        } finally { await h.close().catch(() => {}) }
      }
    }
  })().catch((e) => console.error('transcribe:', e.message)).finally(() => { transcribing = null; if (toTranscribe.length) transcribeOpened() })
}
// (With no Dock icon, opening Bridge AI again brings it forward with its window: forward.)
app.on('activate', () => { forward(); if (!win) createWindow(); else win.show() })
app.on('window-all-closed', () => { win = null })
app.on('will-quit', () => { globalShortcut.unregisterAll(); floatShare.stop(); menuBar?.stop(); bridgeScreen.stop() })

// The computer is shutting down or restarting: the server keeps the open agents, and which were in
// the middle of something, to reopen afterwards, before their terminals end (Windows warns Bridge
// AI's background processes of nothing; on a Mac this is earlier than they hear).
function shuttingDown() {
  systemGoing = true
  fetch(`${URL_BASE}/api/system/stopping`, { method: 'POST', signal: AbortSignal.timeout(2000) }).catch(() => {})
}

app.whenReady().then(async () => {
  if (BUNDLED) { session.defaultSession.clearCache().catch(() => {}); session.defaultSession.clearCodeCaches({}).catch(() => {}) }
  powerMonitor.on('shutdown', shuttingDown) // macOS, Linux
  // Voice notes need the mic; allow it for the app's own page only, asked by the page itself and not
  // by a frame in it (a project's app in Preview, another device's agent) nor a window showing another
  // device (senders.js permits). Copying works in those too. Reading the clipboard too, for Paste and
  // Paste Special in Studio's menus (⌘V works without it): what's read stays in the page, on this
  // computer.
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, d = {}) => {
    cb(pages.permits(perm, { url: d.requestingUrl || wc.getURL(), mainFrame: d.isMainFrame !== false }))
  })
  // Watching a screen in a meeting: macOS's own picker (macOS 15 and later), where you pick the
  // window or screen being shared, and which needs no Screen Recording. Electron 45 shows it itself
  // and doesn't ask the handler then (lib/browser/api/session.ts answers with the picker's own
  // source), so the page hears only getDisplayMedia's answer: the screen, or Chromium's timeout
  // while the picker is still up, when it asks again (src/components/meetings/recording.jsx).
  // Before macOS 15: the whole main screen, which macOS asks to allow (Screen Recording) the first
  // time. Recording the screen too, on Windows: with what the computer plays (the call's sound),
  // which the page asks for there (src/components/meetings/recording.jsx). A no says why to the
  // page that asked (screenpick.js, bridge:screen-why).
  // Electron 45's picker is a patch of its own to Chromium (feat_allow_usage_of_sccontentsharingpicker_
  // on_supported_platforms.patch) that counts the screens taken in the whole app, and every
  // ScreenCaptureKit capture there joins it: each one's end counts one down and leaves it listening
  // to the picker, while only a picker's start counts one up. So once a screen has been taken here
  // another way (Remote Screen's capture page: chromeMediaSource 'desktop'), macOS's picker can take
  // a pick and start nothing, or stop a screen it gave (electron/electron#45306 and #51571, and the
  // repro of #51243, which replaced the patch in Electron 46 and later). From then until Bridge AI
  // restarts, a screen asked for is the app's own answer (screenpick.js: the whole main screen, with
  // Screen Recording, which Remote Screen needed already): remote.js says when (taken).
  // Neither while the screen is locked or the computer asleep (screenAway): the app says no then, and
  // the page doesn't open macOS's picker into it, nor ask again until it's back (recording.jsx).
  screenPick = screenpick.create({ desktopCapturer, systemPreferences, permits: pages.permits, away: () => screenAway.now, helper: IS_MAC ? bridgeScreen : null })
  const askedBy = (f) => { try { return f ? electron.webContents.fromFrame(f)?.id ?? null : null } catch { return null } }
  screenWay = screenpick.install({ session: session.defaultSession, handler: (req, cb) => screenPick.handler(req, cb, askedBy(req.frame)), picker: MAC_PICKER })
  powerMonitor.on('lock-screen', () => screenAwayIs('locked', true))
  powerMonitor.on('unlock-screen', () => screenAwayIs('locked', false))
  powerMonitor.on('suspend', () => screenAwayIs('asleep', true))
  powerMonitor.on('resume', () => screenAwayIs('asleep', false))
  screenAwayLook()
  // Right-click: spelling suggestions, Cut, Copy and Paste, in every window from here on.
  contextMenu.attach({ app, Menu, clipboard: electron.clipboard, session })
  buildMenu()
  globalShortcut.register(SHORTCUT, toggleWindow)
  await letInWindows()
  // The app's page has no service worker (src/pwa.js: that's for a phone or a browser): any one an
  // older version left in the app's windows goes, so nothing answers for the server but the server.
  await session.defaultSession.clearStorageData({ storages: ['serviceworkers'] }).catch(() => {})
  // The app's own copy checked before any window opens (checkRoot): its keys and a server only after.
  // (Checked later, once the window is loading, a service worker in it never started.)
  await checkRoot()
  windowsSendSecret()
  createWindow()
  // Remote Screen and Preview's windows: the capture page, the badge, a project's app drawn off screen.
  try { remoteShared = await rootImport(path.join('shared', 'remote.js')) } catch (e) { console.error('remote:', e.message) }
  // Reopened from a device (Screen Recording takes effect once the app reopens): the app only, as
  // macOS's own Quit & Reopen does; the server goes on, and so does the device's session there.
  // Allow Screen Recording from a device: its page of System Settings here, with the tile.
  remote = remoteDesk.create({
    BrowserWindow, desktopCapturer, screen, systemPreferences, session, nativeTheme, URL_BASE, preload: path.join(__dirname, 'preload.js'), fetch, keyFor: (c, os) => remoteShared?.keyFor(c, os) ?? null, sizes: viewSizes,
    // On a Mac the screen is Bridge AI Screen's to take (bridgecapture), never Chromium's in this app.
    helper: IS_MAC ? bridgeScreen : null, ipc,
    // (Watch a screen on macOS 14, which has no picker of macOS's own: the main screen, from the
    // window recording a meeting, while it records.)
    mayStream: (wc, o) => IS_MAC && wc === recorder && recordingConfirmed() && /^screen:\d+$/.test(String(o.id)) && Number(o.fps || 0) <= 15,
    restart: () => { relaunchApp(); app.quit() },
    allowScreen: () => { bridgeScreen.watch(GUIDE_MS); askFor('screen') },
    power: powerSaveBlocker,
    wake: () => { if (IS_MAC) execFile('/usr/bin/caffeinate', ['-u', '-t', '2'], { timeout: 5000 }, () => {}) },
    // (Chromium's capture, which macOS's picker trips over: off a Mac only, where there's no picker.)
    taken: () => { if (!IS_MAC) noPicker('remote') },
    // Whether the screen is locked (a device waits for it to be unlocked: no app may take it then).
    powerMonitor,
    // Control from your devices as this app keeps it, sealed (appstate.js): turned on only from its
    // own window, so nothing else can turn on the keys the server may press. (Built Mac app.)
    controlKept: IS_MAC && BUNDLED && !SECOND_COPY ? { get: () => { const st = appState(); return !st || st.damaged ? false : !st.trusted ? false : st.get('control') }, set: (on) => appState()?.set('control', !!on) } : null,
    onControlAsk: () => askControl(),
    onControlAnswer: (ev) => phoneAnsweredControl(ev),
    // (The Stop key, while an agent has this screen; the app's windows the companion keeps clear of.)
    globalShortcut,
    appWindows: () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && w.isVisible() && !remote?.companions().includes(w) && w.getTitle() !== 'Bridge AI screen sharing'),
    notify: (title, body) => { try { new Notification({ title, body }).show() } catch { /* none */ } },
  })
  // (An app window shown, moved or sized: the companion keeps clear of it where it is now. The ones
  // made before this, the main window with Computer Use's box and its Approve card among them, too.)
  const keepClearOf = (w) => { for (const ev of ['show', 'move', 'resize']) w.on(ev, () => remote?.windowsChanged?.()) }
  for (const w of BrowserWindow.getAllWindows()) keepClearOf(w)
  app.on('browser-window-created', (_e, w) => keepClearOf(w))
  // Screenshot Studio's captures (screenshot.js): Bridge AI Screen's pictures on a Mac, for the app's
  // own page only, in a window that has Screenshot Studio (the main window, or this computer in a
  // window of its own: not the floating card, an agent popped out, Remote Screen's or dictation's
  // windows); macOS asked about Screen Recording the first time someone captures, never before.
  screenshotDesk.create({
    helper: IS_MAC ? bridgeScreen : null, ipc, BrowserWindow, globalShortcut, screen, nativeTheme, URL_BASE, preload: path.join(__dirname, 'preload.js'),
    allowScreen: () => askFor('screen'), allowControl: () => askFor('accessibility'),
    studio: (wc) => !!wc && (wc === win?.webContents || wc === machineWins.get('')?.webContents),
  })
  // How hard the computer is pushed (strain.js: macOS's thermal state, the CPU speed limit), told to
  // the server, so a meeting recording does less of its own work while it's hot, and says so.
  strainDesk.create({ powerMonitor, app, fetch, URL_BASE })
  // A meeting recording keeps the computer awake, and pauses as it sleeps anyway, carrying on as it
  // wakes (meetpower.js, server/meetings.js power).
  meetPower = meetPowerDesk.create({ powerMonitor, powerSaveBlocker, fetch, URL_BASE })
  // What the app's own processes use, and on battery or not (footprint.js), told to the server for
  // Settings › About & Updates › What Bridge AI Uses, and so it does less in the background on battery.
  footprint = footprintDesk.create({
    app, powerMonitor, BrowserWindow, webContents: electron.webContents, fetch, URL_BASE,
    kindOf: (w) => (w === win ? 'main' : [...pops.values()].includes(w) ? 'agent' : [...machineWins.values()].includes(w) ? 'computer' : w === float ? 'card' : w === tile?.win ? 'tile' : null),
  })
  // Bridge AI in the menu bar all day (menubar.js), there once /api/calls first answers.
  startMenuBar()
  watchFleet()
  watchCalls()
  startUpdatingWhileAway()
  startWakePing()
  noteRelaunchFailure()
  // Files dropped on the Dock icon as the app opened: transcribed now it's up.
  if (toTranscribe.length) transcribeOpened()
  if (toTools.length) toolsOpened()
  // The dictation key from any app (dictation.js): the main window, an agent's own window and
  // another device's window take it as their own when they're in front.
  // (Ask From Any App's window too: the key held while you type in it fills its box.)
  const ours = (w) => w === win || [...pops.values(), ...machineWins.values()].includes(w) || !!askPanel?.isPanel(w)
  // Each time the key is set: whether pasting can work and whether a lone key is picked, which is
  // what Accessibility and Input Monitoring are asked for.
  const onStatus = (v) => { canPaste = !!v?.paste?.can; loneKey = !!v?.lone && /^(Fn|RightAlt)$/.test(v.key || ''); reportPerms() }
  // Its messages from pages are checked as the rest are (ipc).
  const parts = { app, BrowserWindow, globalShortcut, screen, ipcMain: ipc, clipboard: electron.clipboard, systemPreferences, shell, nativeImage }
  // (Its helper is the copy's: only once the copy is as built, checkRoot.)
  if (rootOk) {
    dictation.start({ electron: parts, ROOT, importShared: BUNDLED ? rootImport : null, DATA, URL_BASE, preload: path.join(__dirname, 'preload.js'), isOurs: ours, askAccess: showTile, trusted: fromApp, pageOf: pages.of, sentFrom: pages.from, perms, onStatus, screen: IS_MAC ? bridgeScreen : null, tool: screenTool })
      .catch((e) => console.error('dictation:', e.message))
    // Ask From Any App (askapp.js, a Beta Feature): its keys and window. Its answer's Open shows the
    // agent that answered in the main window.
    askApp.start({
      electron: { ...parts, desktopCapturer }, ROOT, DATA, URL_BASE, preload: path.join(__dirname, 'preload.js'), trusted: fromApp, perms, askAccess: showTile,
      // (On a Mac what reads another app, presses keys or takes a window's picture: Bridge AI Screen's.)
      helper: IS_MAC ? bridgeScreen : null, tool: screenTool,
      openAgent: (paneId) => tellMain(paneId ? `window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: ${JSON.stringify(paneId)} } }))` : '0', true).catch(() => {}),
      // (The app's own asks, with its windows' MAC: the server takes the reminders due from it alone.)
      api: (p, o = {}) => {
        const u = `${URL_BASE}/api${p}`
        const mac = serverProven() ? windowAuth.windowHeader(appKeys().window, o.method || 'GET', u, { at: `127.0.0.1:${SERVER_PORT}`, body: '' }) : null
        return fetch(u, { ...o, headers: { ...(o.headers || {}), ...(mac ? { 'X-Bridge-Window': mac } : {}) }, signal: AbortSignal.timeout(10000) })
      },
      onStatus: (v) => { askOn = !!v?.on && !!v?.cap?.text; reportPerms() },
    }).then((a) => { askPanel = a }, (e) => console.error('ask:', e.message))
  }
  // What the app is allowed: told once a minute (the server forgets it after three), and whenever you
  // come back to one of its windows (System Settings is where it changes).
  setInterval(reportPerms, 60000)
  app.on('browser-window-focus', () => reportPerms())
  // Bridge AI itself holds none of what Bridge AI Screen does (ownGrants): looked at now, and again
  // each minute and whenever you come back to a window.
  keepOwnGrantsOff({ full: true })
  setInterval(() => keepOwnGrantsOff(), 15000)
  app.on('browser-window-focus', () => keepOwnGrantsOff({ full: true }))
})
