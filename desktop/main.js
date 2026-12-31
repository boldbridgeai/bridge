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
const meetHoldDesk = require('./meethold.js')
const footprintDesk = require('./footprint.js')
const menuBarDesk = require('./menubar.js')
const cardDesk = require('./card.js')
const macModeDesk = require('./macmode.js')
const talkKeyDesk = require('./talkkey.js')
const { makeTalkCard } = require('./talkcard.js')
const { PANEL, overApps } = require('./overapps.js')
const cuKeyDesk = require('./cukey.js')
const toolProgressDesk = require('./toolprogress.js')
const inboxNoteDesk = require('./inboxnote.js')
const senders = require('./senders.js')
const screenpick = require('./screenpick.js')
const callShotDesk = require('./callshot.js')
const look = require('./look.js')
const { execFile } = require('node:child_process')
const fs = require('node:fs')
const crypto = require('node:crypto')
const os = require('node:os')
const path = require('node:path')
const crashes = require('./crashes.js')
const apiToken = require('./apitoken.js')
const screenHelper = require('./screenhelper.js')
const { floatWindow, snapped, zoomOf, floatResizer, fitWhileResizing } = require('./floatfit.js')
// The pages the app shows itself (splash.js).
const splashPages = require('./splash.js')
// Its server, one at a time, and the main window's page back once it's there (serverkeep.js).
const serverKeep = require('./serverkeep.js')
// Every window whole on a screen, as it opens and as the screens change (onscreen.js).
const onscreen = require('./onscreen.js')
const displays = () => ({ list: screen.getAllDisplays(), primary: screen.getPrimaryDisplay() })
// bounds made whole on a screen; min: its minimum size, no bigger than that screen. If the screens
// can't be read, its size only (Electron then centres it on the main screen, and fits it there).
function onScreen(bounds, min = null) {
  try {
    const d = displays()
    const b = onscreen.fit(bounds, d.list, { primary: d.primary })
    return min ? { ...b, ...(({ width, height }) => ({ minWidth: width, minHeight: height }))(onscreen.minSize(min, d.list, d.primary, b)) } : b
  } catch (e) {
    desktopLog(`Where to open a window couldn't be worked out (${e.message}): in the middle of the main screen instead.`)
    const size = (v, or) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : or)
    return { width: size(bounds?.width, 1000), height: size(bounds?.height, 700), ...(min ? { minWidth: min.width, minHeight: min.height } : {}) }
  }
}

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
const caCerts = require('./cacerts.js')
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
// server there has proved it's the one the app started, below); and a cookie, given to the app's
// windows (letInWindows), so each one's page is let in without ever holding either.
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
  if (!hasWin && rootOk && (BUNDLED || serverProven()) && API_PATH.test(new URL(String(u)).pathname)) {
    const sha = bodySha(o.body)
    if (sha != null) {
      const mac = windowAuth.windowHeader(appKeys().window, o.method || 'GET', String(u), { at: `127.0.0.1:${SERVER_PORT}`, body: sha })
      if (mac) headers['X-Bridge-Window'] = mac
    }
  }
  return headers
}
// Every request of the app's own to its server, wherever in the app it's made. In a built app its key
// goes only on a connection the server proved itself on (ownline.js), so nothing here has to know
// whether the server has gone since. (/api/health takes no key and is asked without one: health.)
const ownLine = require('./ownline.js').create({ port: SERVER_PORT, launch: () => appKeys().launch, proof: (o) => windowAuth.proof(o) })
const fetch = (u, o = {}) => {
  if (!ownServer(u)) return globalThis.fetch(u, o)
  return BUNDLED ? ownLine.ask(u, o, () => ownHeaders(u, o)) : globalThis.fetch(u, { ...o, headers: ownHeaders(u, o) })
}
const health = () => globalThis.fetch(`${URL_BASE}/api/health`, { signal: AbortSignal.timeout(1500) })
// What's at the app's address (servergate.js): its server's ports and each linked computer's
// (machines.json, below), by any way a window reaches them, and another name for this computer at one.
const servergate = require('./servergate.js')
const { isServer: atServer, isAlias: atAlias } = servergate.addresses(() => [PORT, SERVER_PORT, ...Object.values(machinePorts())])
// The cookie the app's windows are let in with, given before any of them asks anything: in the built app
// each time a server proves itself (gate, below), one for that start of it alone (apitoken.js
// startCookie), so there's nothing in it once that server has gone; the one made from the key for a
// server from before that doesn't know it. false when the server didn't say which it takes.
let letInFor = null
async function letInWindows(launch = null) {
  if (launch && letInFor === launch) return true
  let value
  if (launch) {
    value = apiToken.startCookie(launch)
    try {
      const r = await ownLine.ask(`http://127.0.0.1:${SERVER_PORT}/api/health`, { headers: { cookie: `${apiToken.cookieName(SERVER_PORT)}=${value}` }, signal: AbortSignal.timeout(3000) })
      if (!r.ok) return false
      if ((await r.json()).in !== true) value = undefined
    } catch { return false }
  }
  try { await apiToken.letIn(session.defaultSession, { port: SERVER_PORT, token: apiKey(), value }) } catch (e) { console.warn(`Couldn't give the windows Bridge AI's key: ${e.message}`) }
  letInFor = launch
  return true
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
// Each of Bridge AI's own tools (bridgekeys, callwatch, bridgecapture) checked against the app's own
// signature, under its own identifier, before it runs (screenhelper.js verifyTool, owngrants.js
// ownAccess check): one that isn't the one built with this app is refused and said in the log, once
// for each. Kept while the file is what was checked (its device, inode, times and size), and only when
// it was still that after the check. From source, or signed ad hoc, there's nothing to hold them to.
const toolChecked = new Map() // file -> what it was on disk when it held
const toolRefusedSaid = new Set()
const fileMark = (file) => { try { const x = fs.statSync(file); return `${x.dev}:${x.ino}:${x.mtimeMs}:${x.ctimeMs}:${x.size}` } catch { return null } }
async function checkTool({ tool, file }) {
  if (!BUNDLED) return true
  if (IS_MAC_APP && !(await bundleIdReady())) return false
  const req = screenReq(tool)
  if (!req) return true
  const before = fileMark(file)
  if (!before) return false
  if (toolChecked.get(file) === before) return true
  const ok = await codesig.holds(file, req, { waits: [15000, 30000] }).catch(() => false)
  if (ok && fileMark(file) === before) { toolChecked.set(file, before); return true }
  toolChecked.delete(file)
  if (!toolRefusedSaid.has(tool)) { toolRefusedSaid.add(tool); desktopLog(`${tool} wasn't run: it isn't the one built with this Bridge AI (its signature doesn't match, or it changed while it was checked). Install Bridge AI again.`) }
  return false
}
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
  // One app: every tool is run as the app's own (macOS counts it as Bridge AI's), what may be done is
  // what macOS says for Bridge AI now (ownStatus), and macOS's question is asked as Bridge AI.
  oneApp: IS_MAC_APP,
  toolsHere: () => !SECOND_COPY,
  verifyTool: (x) => checkTool(x),
  ownStatus: (o) => (SECOND_COPY ? null : ownStatus(o)),
  askOwn: (what) => askOwn(what),
  toolFile: screenTool,
  verify: verifyScreen,
  onTrouble: (st) => screenTrouble(st),
  // (The helper keeps only the app's sealed state now, so its troubles are said in the log, not as
  // notifications: nothing you use stops with it. None in this build, a second copy, or its stopping
  // as the app closes (an update's installer stops both; the computer shutting down) isn't trouble;
  // a stop is weighed a few seconds on (settleMs), once the app has heard it's closing, if it lives.)
  settleMs: 4000,
  quiet: (why) => why === 'second' || why === 'missing' || (['stopped', 'crashed'].includes(why) && appClosing()),
  // Each start on record: who macOS counts as responsible for it, and as what it runs.
  onStart: (x) => { if (BUNDLED) desktopLog(`Bridge AI's helper started (it keeps the app's own state; it doesn't see the screen or press keys): pid ${x.pid}, ${x.id || 'no bundle id'}${x.team ? `, team ${x.team}` : ', signed ad hoc'}.`) },
})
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
  prove: async () => {
    const launch = appKeys().launch
    const is = await windowAuth.proof({ port: SERVER_PORT, launch })
    return is === 'ok' && !(await letInWindows(launch)) ? 'slow' : is
  },
  which: () => appKeys().launch, // (new with each start)
})
let devProven = false
const serverProven = () => (BUNDLED ? gate.proven : devProven)
async function proveServer() {
  if (BUNDLED) return gate.check()
  devProven = await windowAuth.hello(fetch, `http://127.0.0.1:${SERVER_PORT}`, appKeys().window, { tofu: true })
  return devProven
}
// The server gone (its process ended, or its feed went): nothing goes to its address until it proves
// itself again.
function serverGone() { gate.set(false); devProven = false }
// Every request the windows make to the server's address (servergate.js): held back while it isn't
// proven (a page waits for it to prove itself again). And each window request's MAC is over its body
// too: its SHA-256 from what Electron will send, then the header added (onBeforeSendHeaders), by the
// request's id. One whose body the app can't read (a file, a blob) goes without, and isn't taken as
// the window's.
const bodies = new Map() // request id -> its body's SHA-256
// Windows whose page was held back (other than the main one, which serverkeep.js looks after): opened
// again once the server has proved itself. webContents -> the address it was opening.
const held = new Map()
function windowsSendSecret() {
  // (And another computer's API through this one, at any of its ports here: no port named is any.)
  const urls = [...[...new Set([PORT, SERVER_PORT])].map((p) => `http://127.0.0.1:${p}/api/*`), 'http://127.0.0.1/m/*']
  // Every request any window makes (any address, any port, a WebSocket too), decided by the gate.
  // A page held back (ERR_BLOCKED_BY_CLIENT): the main window says why (another program's answer),
  // or that Bridge AI is starting (no answer yet), and serverkeep.js goes on from there; any other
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
      if (w === win) { if (gate.wrong()) notStarted('notOurs'); showInMain(gate.wrong() ? 'notOurs' : 'starting') }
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
// This start, counted (crashes.js starting): for a crash report, how long the app has been up, how
// often it started in the last ten minutes and how the run before ended.
const STARTED_AT = Date.now()
const startedAs = crashes.starting(DATA, STARTED_AT)

let win = null
let mainPage = null // what the main window has now (serverkeep.js page): 'app', 'loading', or the app's own words
let startedServer = false
// A meeting recording in the window: closing it hides it instead, so the recording goes on.
let recording = false
let recorder = null // the webContents of the window recording a meeting (bridge:recording)
let recorderMeeting = null // the meeting it says it records (its id), as the server confirms it
let recorderTitle = '' // and its name, for the app's own question before it's cut short (meetHold)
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

// Something answers at the app's address (whatever it is: it's asked without the key).
async function serverUp() {
  try { return (await health()).ok } catch { return false }
}
// Something holds the server's port, whatever it answers.
const portTaken = () => new Promise((resolve) => {
  const s = require('node:net').connect({ host: '127.0.0.1', port: SERVER_PORT })
  const is = (v) => { s.destroy(); resolve(v) }
  s.setTimeout(1500, () => is(false))
  s.once('connect', () => is(true)).once('error', () => is(false))
})

// From source the server needs your shell's PATH to find node, so look it up while the app is
// still launching. The built app runs on its own Node and starts right away; the server looks up
// your PATH itself, in the background, for the agents.
const PATH_READY = app.isPackaged ? null : loginPath()

// On a Mac the server runs on the app's Helper, and so does everything it runs as Node (the
// terminal host, the `node` it gives agents). A Node process that names itself (process.title)
// checks in with macOS as the app its executable belongs to: on Bridge AI's own executable, macOS
// then takes the terminal host for Bridge AI still open after a restart and won't open the app
// ("can't be opened", -600). The Helper is a background-only app of its own. (Bridge AI's
// own executable doesn't run as Node at all: native/bridgelauncher.c.)
const NODE_BIN = (() => {
  if (!IS_MAC || !BUNDLED) return process.execPath
  const name = path.basename(process.execPath)
  const helper = path.join(path.dirname(process.execPath), '..', 'Frameworks', `${name} Helper.app`, 'Contents', 'MacOS', `${name} Helper`)
  return fs.existsSync(helper) ? path.resolve(helper) : process.execPath
})()

// Its server's process, or null: not started, as the app's own copy isn't as built (checkRoot, checked
// again for each start), or its list or lockdown.js can't be handed over as built, and the main window
// says so. Only serverkeep.js starts one (keep, below), one at a time. ok(): asked last thing before
// it's made, false when the app is on its way out by then.
async function startServer(ok = () => true) {
  if (BUNDLED && !(await checkRoot())) {
    notStarted('changed')
    showInMain('changed')
    return null
  }
  // (Once a crash left settling from the last run is kept or let go: whenReady.)
  await leftOverDone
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
      notStarted('changed')
      showInMain('changed')
      return null
    }
  }
  // Your network's certificates (NODE_EXTRA_CA_CERTS), kept for the app's own restart too.
  let certsWhy = null
  if (BUNDLED) {
    const set = await caCerts.given().catch(() => null)
    const certs = caCerts.usable(set)
    if (certs.file) env[caCerts.NAME] = process.env[caCerts.NAME] = certs.file
    else if (certs.why) {
      certsWhy = { file: String(set), why: certs.code } // (Settings says it: server/netcerts.js state)
      desktopLog(`${caCerts.WANT} isn't used: ${String(set).slice(0, 300)}: ${certs.why}. Behind a proxy that looks inside HTTPS, Bridge AI can't reach anything until it is.`)
    }
  }
  const [cmd, args] = BUNDLED
    ? [NODE_BIN, serverFlags.serverArgs(ROOT, { lockdown })]
    : [process.platform === 'win32' ? 'node.exe' : 'node', ['scripts/start.js', ...(DEV ? ['dev'] : [])]]
  if (BUNDLED) env.ELECTRON_RUN_AS_NODE = '1'
  if (!ok()) return null
  // The app's keys (above), on the server's fd 3, with a secret for this start only. From source (npm
  // run desktop:dev) the server runs under npm and node --watch, which don't pass a pipe on: there it
  // takes the first window secret the app gives (BRIDGE_WINDOW_TOFU), once, and then only that.
  const given = BUNDLED ? appKeys().forStart({ code: codeReq(), certs: certsWhy }) : null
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
  setTimeout(() => lookAtGrants({ full: true }), 2000)
  if (typeof log === 'number') try { fs.closeSync(log) } catch { /* the server has its own copy */ }
  // Same pid file as `npm start`, so `npm run stop` and "Quit and Stop Agents" both find it.
  if (BUNDLED) try { fs.mkdirSync(path.dirname(PID), { recursive: true }); fs.writeFileSync(PID, String(child.pid)) } catch { /* not fatal */ }
  // Gone: nothing goes to its address until one proves itself again (before anything else hears it).
  // Ended without being asked to, while this app runs: written down, to offer a report once it's back
  // (and started again: serverkeep.js).
  child.on('exit', (code, signal) => {
    serverGone()
    if (stoppingServer || keep.ending(child)) return
    const gone = crashes.fromServerExit(code, signal)
    crashes.note(gone && { ...gone, context: crashContext() }, { base: URL_BASE, data: DATA, version: app.getVersion(), fetch }).catch(() => {})
  })
  child.unref()
  startedServer = true
  return child
}
let stoppingServer = false
let everProven = false // whether a server has proved itself in this run (its feed heard)
function desktopLog(line) { try { fs.mkdirSync(path.join(DATA, 'logs'), { recursive: true }); fs.appendFileSync(path.join(DATA, 'logs', 'desktop.log'), `${new Date().toISOString()} ${line}\n`) } catch { /* not this time */ } }
// Its server, kept (serverkeep.js): the one place it's started, found gone, ended and waited for,
// whichever asks (the main window opening, a reload that failed, its process ending, the computer
// waking, Restart), one at a time, with the main window's page back once it proves itself. One that
// ended by itself (a crash, an error, killed outright) is started again while the app runs, three
// times in five minutes at most; not one asked to stop (an update, `npm run stop`, the computer
// shutting down), nor one that ended without an error. What it gives up on is said in the main window
// with a button, and tried again by itself later: a computer you reach from your phone or another
// computer often has no one at it to click Restart, and one that gave up for good stays out of reach
// until someone does. Each time is written in logs/desktop.log.
const keep = serverKeep.create({
  // (The app's own copy as built, before anything else: checkRoot.)
  ready: async () => {
    if (!BUNDLED || rootOk || await checkRoot()) return true
    notStarted('changed')
    showInMain('changed')
    return false
  },
  spawn: startServer,
  leftover: leftoverServer,
  off: () => !pidFile(), // (npm run stop takes it away, and a server asked to end its own)
  up: serverUp,
  taken: portTaken,
  // (From source, whatever answers is shown: its windows just can't sign as the app's.)
  prove: async () => (await proveServer(), !BUNDLED || gate.proven ? 'ok' : gate.last),
  stale: async (asked) => BUNDLED && (await olderServer(asked) || await unprovenServer(asked) || await pipelessServer()),
  show: showInMain,
  page: () => (win && !win.isDestroyed() ? mainPage : null),
  leaving: () => quitting || relaunching || stoppingServer || systemNow(),
  mayStart: () => BUNDLED || !startedServer,
  again: BUNDLED,
  log: desktopLog,
  failed: notStarted,
})
// What kept it from starting, for the server to count once it's up (crashes.js failed).
const startFailed = (cause, line) => crashes.failed(DATA, cause, line)
function notStarted(what) {
  if (what === 'changed') startFailed('fail.start.changed', 'Its own files didn\'t check out')
  else if (what === 'notOurs') startFailed('fail.start.notOurs', `Another program answered on port ${PORT}`)
  else if (what === 'stopped') startFailed('fail.start.stopped', 'The server stopped and didn\'t come back')
  else if (what === 'unanswering' || what === 'never') startFailed('fail.start.unreachable', `The server on port ${PORT} didn't answer for a minute`)
  else if (what === 'port') startFailed(BUNDLED ? 'fail.start.port' : 'fail.start.unreachable', `The server didn't start on port ${PORT} within a minute`)
}
// The main window's page: the app's own, or its words while that isn't there.
const RESTART_BUTTON = () => splashPages.restartButton()
const AGAIN_BUTTON = () => splashPages.restartButton('Try Again')
const NOT_BACK = () => `Bridge AI's server stopped and didn't come back.<br>${RESTART_BUTTON()}`
const WORDS = {
  starting: () => STARTING,
  changed: () => CHANGED(),
  stopped: () => NOT_BACK(),
  unanswering: () => `Bridge AI's server on port ${PORT} isn't answering.<br>${RESTART_BUTTON()}`,
  never: () => `Bridge AI's server was started ${serverKeep.LIMITS.never} times and never answered, so it won't be started again by itself. What it last said is in ~/.bridge-ai/logs/server.log.<br>${AGAIN_BUTTON()}`,
  left: () => `Bridge AI's server from an earlier start is still running, and may be recording a meeting or have agents at work, so it wasn't ended.<br>Bridge AI opens by itself once that's done. Or restart it now: the meeting is kept up to here, and those agents stop.<br>${RESTART_BUTTON()}`,
  notOurs: () => `${NOT_OURS}<br>${AGAIN_BUTTON()}`,
  port: () => (BUNDLED
    ? `Couldn't start Bridge AI on port ${PORT}.<br>Another program is using it: quit that program, and Bridge AI opens by itself. Or set <code>"port"</code> in ~/.bridge-ai/config.json and reopen Bridge AI.<br>${AGAIN_BUTTON()}`
    : `Couldn't reach the server on port ${PORT}.<br>Run <code>npm start</code> in ${ROOT.replace(os.homedir(), '~')}.<br>${AGAIN_BUTTON()}`),
}
function showInMain(what) {
  if (!win || win.isDestroyed()) return undefined
  if (what === 'app') { mainPage = 'loading'; return win.loadURL(URL_BASE) }
  mainPage = what
  return win.loadURL(splash(WORDS[what]())).catch(() => {})
}
// The button on those pages: the page's title set to this, only from the main window's own page of
// that (a data: page of the app's), never from a page of the server's address.
const RESTART = splashPages.RESTART
function restartAsked(title) {
  if (title !== RESTART || !win || win.isDestroyed() || !win.webContents.getURL().startsWith('data:')) return
  showInMain('starting')
  connect({ restart: true }).catch(() => {})
}

// Where the main window was left (window.json), or 1500 by 960 the first time: either made whole on
// a screen as it opens (onScreen), in the middle of the main one the first time.
function loadBounds() {
  try { const b = JSON.parse(fs.readFileSync(STATE, 'utf8')); if (b && typeof b === 'object') return b } catch { /* the first time */ }
  return { width: 1500, height: 960 }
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
// the app's. w: the window it's for. A browser this computer's Bridge AI hasn't let in is turned away
// at such a file's address, so it's given a link to that one file (server/openfile.js).
const openLink = (w) => ({ url }) => {
  const how = pages.opens(url, w.webContents.getURL())
  if (how === 'browser') openFile(url)
  else if (how) shell.openExternal(url)
  return { action: 'deny' }
}
// (With no link to be had, its address: the browser then says how to open it.)
async function openFile(url) {
  const { pathname, search } = new URL(url)
  const r = await local('/open-link', { to: `${pathname}${search}` }).catch(() => null)
  shell.openExternal(r?.url || url)
}
// Back and Forward from the mouse's side buttons, which Windows hands the app as commands, and from
// a swipe on a Mac's trackpad (with Swipe between pages set to two or three fingers): to the page, as
// its own ‹ and › (src/backForward.js; the page takes the buttons themselves on a Mac and Linux).
function backForward(w) {
  const go = (dir) => { if (!w.isDestroyed()) w.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent('bridge-nav', { detail: '${dir}' }))`).catch(() => {}) }
  w.on('app-command', (_e, cmd) => { if (cmd === 'browser-backward') go('back'); else if (cmd === 'browser-forward') go('forward') })
  w.on('swipe', (_e, dir) => { if (dir === 'right') go('back'); else if (dir === 'left') go('forward') })
}

// Shown for the second or so while the server starts: the logo and a line of text (splash.js: the
// logo is embedded in the app, never read from app-root, which these pages can show before its check
// or after it failed; nothing else loads, and only Restart's one line runs).
function splash(text) { return splashPages.page(text, { dark: nativeTheme.shouldUseDarkColors }) }

// quiet: made, and not shown (Talk from the menu bar with it closed): the Dock, the menu bar and everything
// that brings it forward show it, as one that records behind a closed window is.
async function createWindow({ quiet = false } = {}) {
  const saved = loadBounds()
  const b = onScreen(saved, { width: 420, height: 500 })
  win = new BrowserWindow({
    width: b.width, height: b.height, x: b.x, y: b.y, minWidth: b.minWidth, minHeight: b.minHeight,
    title: 'Bridge AI',
    ...(IS_MAC ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 17 } } : { autoHideMenuBar: true }),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f1115' : '#eef0f3',
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, v8CacheOptions: 'none' },
  })
  mainPage = null
  if (saved.maximized) win.maximize()
  win.once('ready-to-show', () => { if (!quiet) win.show(); closeOpening() })
  for (const ev of ['resize', 'move', 'close']) win.on(ev, saveBounds)
  for (const ev of ['minimize', 'restore', 'hide', 'show']) win.on(ev, () => cardMoved())
  // (Its page gone, so is the conversation.)
  win.on('closed', () => talkCard?.close())
  win.webContents.on('render-process-gone', () => talkCard?.close())
  win.on('close', (e) => { if (recording && !quitting) { e.preventDefault(); win.hide() } })
  // With an agent open in its own window, closing this one doesn't end the app; forget it so the
  // Dock icon, the shortcut or Bring back opens a new one.
  const self = win
  win.on('closed', () => { if (win === self) { win = null; mainPage = null } closeOpening() })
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
  // Its page there; or it didn't come (its server went, or was starting): words at once, never a blank
  // window, and the page again once the server is there. (A frame in it that doesn't load, a
  // project's app in Preview, is that frame's alone.)
  win.webContents.on('did-navigate', (_e, url) => { if (win === self && isLocal(url)) mainPage = 'app' })
  win.webContents.on('did-fail-load', (_e, code, _desc, _url, isMain) => {
    if (!isMain || code === -3 || win !== self) return
    if (!gate.blocked(code, _url)) showInMain('starting') // (held back: said already, windowsSendSecret)
    setTimeout(() => { connect().catch(() => {}) }, 1500)
  })
  // The page went away (a crash, out of memory): written down, and opened again, which then offers
  // to report it. Ended from outside, it's opened again without a report. At most once a minute,
  // so a page that can't stay up doesn't go round and round.
  win.webContents.on('render-process-gone', (_e, d) => {
    if (win === self) mainPage = null
    if (appEnding() || d?.reason === 'clean-exit') return
    const c = crashes.fromWindowGone(d)
    if (c) noteSettled(c, d, self.webContents)
    if (Date.now() - reopened > 60000) { reopened = Date.now(); setTimeout(() => { if (self && !self.isDestroyed()) self.webContents.reload() }, 1000) }
  })

  await connect()
}

// What answers at the app's address, when it's a server of the app's own that has to be started again
// before its page is shown (serverkeep.js stale, which stops it, waits for it to end and starts this
// app's): an older build's, one without this app's secret, or one without the screen tools' pipe.
// Only ever the one this app's data folder says it last started (its pid file), and only if it's the
// app's own bundled one: never a pid that whatever answers names (it could name another copy's).

// The server outlives the window, so the one on the port can be left over from an older build or
// another copy of the app (an update that couldn't stop it, a copy run from elsewhere). Its code is
// the old one, so it's replaced with this app's own. Agents carry on (in the terminal host, or in
// herdr); with Keep agents running off (Settings › General), built-in ones resume.
// A server you run from source (npm start) is left alone.
// Never on a guess: one that doesn't say in time what it is isn't an older one, only slow, and one
// that is older is asked what it's running first (cutByEnding): while a meeting records, say, or when
// it can't say, it's left, that's written in logs/desktop.log, and it's looked at again every minute.
// (asked: you did, with Restart.)
let olderAgain = null
async function olderServer(asked) {
  const mine = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) } catch { return {} } })()
  const theirs = await whoAnswers()
  if (!theirs || theirs.bundled === false || (theirs.bundled && theirs.version === app.getVersion() && theirs.build === (mine.bridgeBuild || null))) return false
  const pid = pidFile()
  if (!bundledServer(pid)) return false
  const cut = asked ? null : await cutByEnding()
  if (!cut) return true
  if (!olderAgain) desktopLog(`An older Bridge AI's server (pid ${pid}) is still running: left as it is for now (${cut}), and looked at again every minute.`)
  clearTimeout(olderAgain)
  olderAgain = setTimeout(() => { if (!quitting) connect().catch(() => {}) }, 60_000)
  olderAgain.unref?.()
  return false
}
// What ending the server there would cut, in words, or null when nothing would (your agents carry on,
// or resume). Asked with the key, so only once it has proved itself; one that can't (it was started
// without this app's keys), or that has no such answer (before 3.28.0), is judged by its meetings on disk.
async function cutByEnding() {
  if (await proveServer()) {
    const r = await fetch(`${URL_BASE}/api/system/busy`, { signal: AbortSignal.timeout(3000) }).catch(() => null)
    const now = r?.ok ? await r.json().catch(() => null) : null
    if (r?.status !== 404) {
      if (!now?.jobs || typeof now.jobs !== 'object') return 'it didn\'t say in time what it\'s running'
      return [...Object.entries(now.jobs).filter(([, n]) => !(Number(n) === 0)).map(([k, n]) => `${k} ${n}`), now.meeting ? 'a meeting recording' : null, now.dictation ? 'dictation' : null].filter(Boolean).join(', ') || null
    }
  } else if (!gate.wrong()) return 'it didn\'t answer in time'
  if (recordingOnDisk()) return 'a meeting recording'
  return agentsEndWithIt(pidFile()) ? 'agents may be at work in it, with Keep agents running off' : null
}
// Whether agents that end with their server (Keep agents running off, by the config on disk) may be at
// work in it: a terminal is open in it or in its terminal host. (Windows can't say: they may be.)
function agentsEndWithIt(pid) {
  const read = (...p) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, ...p), 'utf8')) } catch { return {} } }
  if (read('config.json').keepAgents !== false) return false
  const in_ = [pid, read('host', 'host.json').pid].map(String)
  try { return require('node:child_process').execFileSync('/bin/ps', ['-axo', 'ppid=,tty='], { encoding: 'utf8' }).split('\n').some((l) => { const [ppid, tty] = l.trim().split(/\s+/); return in_.includes(ppid) && !/^[?-]/.test(tty) }) } catch { return true }
}
// Whether a meeting in the data folder is being recorded, as its server last wrote it.
function recordingOnDisk() {
  const dir = path.join(DATA, 'meetings')
  let ids = []
  try { ids = fs.readdirSync(dir) } catch { return false }
  return ids.some((id) => { try { return ['recording', 'paused'].includes(JSON.parse(fs.readFileSync(path.join(dir, id, 'meeting.json'), 'utf8')).status) } catch { return false } })
}
// Who answers at the app's address, as it says itself (its version, whether it's a built app's):
// /api/health, asked without the key.
async function whoAnswers() {
  try { const r = await health(); return r.ok ? await r.json() : null } catch { return null }
}
const pidFile = () => { try { return Number(fs.readFileSync(PID, 'utf8')) || null } catch { return null } }
const pidAlive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
// Whether pid (the pid file's) is a bundled server of the app's own (its command line:
// app-root/server/index.js; Windows can't be asked here), and never the one this app is running now.
function bundledServer(pid) {
  if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid || pid === keep.child?.pid) return false
  if (process.platform === 'win32') return true // (the pid file's, written as the app started it)
  try { return /app-root[\\/]server[\\/]index\.js/.test(require('node:child_process').execFileSync('/bin/ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' })) } catch { return false }
}
// The app's own server from an earlier run of it (quitting leaves it running), by its pid file, while
// it runs: waited for as it starts or ends, never another started beside it. sure: one of the app's
// own is known to answer; without that Windows can't tell it from another program that has its pid
// since, so there it's none.
let leftoverIs = null // the last pid looked at, and whether it was one
function leftoverServer(sure = false) {
  const pid = BUNDLED && (sure || process.platform !== 'win32') ? pidFile() : null
  if (!pid || !pidAlive(pid)) return null
  if (leftoverIs?.pid !== pid || Date.now() - leftoverIs.at > 3000) leftoverIs = { pid, at: Date.now(), is: bundledServer(pid) }
  // (Looked at again before it's ended outright: its pid could be another program's by then.)
  return leftoverIs.is && pid !== keep.child?.pid ? { pid, alive: () => pidAlive(pid), kill: (sig) => { if (bundledServer(pid)) process.kill(pid, sig) } } : null
}
// A server of the app's own (Bridge AI's bundled one, by its command line) that answers the proof
// without this start's secret (started by an older run, by hand, or not handed the app's keys):
// stopped, so the app starts its own. Never one that only answered slowly (a busy start, a Mac
// waking up: servergate.js), nor the one this app started; anything else on the port is left alone,
// and gets nothing from the app's windows. It can't be asked what it's running (the key goes only to
// one that proves itself), so while a meeting is being recorded, or agents that would end with it may be
// at work, it's left and the window says so ('left'), until you ask with Restart (asked).
let leftSaid = null
async function unprovenServer(asked) {
  const pid = pidFile()
  if (await proveServer() || !gate.wrong() || !bundledServer(pid)) return false
  const cut = asked ? null : await cutByEnding()
  if (!cut) return true
  if (leftSaid !== pid) desktopLog(`Bridge AI's server (pid ${pid}), started without this app's keys, is still running: left as it is for now (${cut}).`)
  leftSaid = pid
  return 'left'
}

// A server of the app's own found running that this run didn't start (macOS's Quit & Reopen, or the
// app quit and opened again: quitting leaves the server running) has no pipe to the screen tools: only
// the server the app starts gets one (fd 4). Computer Use, Remote Screen's control, a call's names and
// Extract Text's picker can't run through it then, and its setup says Restart Bridge AI to finish. So
// it's started again, with the pipe, only when nothing it runs would be cut (/api/system/busy: agents
// working or waiting on you, bots' runs too, a meeting recording, dictation, the server's long jobs),
// or when your agents carry on through it (Keep agents running, herdr) and nothing else runs.
// Anything not answered in time counts as busy. Left, it's said, and the setup's Restart Bridge AI
// does it.
async function pipelessServer() {
  if (!IS_MAC || SECOND_COPY || keep.child || !serverProven()) return false
  if (!bundledServer(pidFile())) return false
  const get = (p) => fetch(`${URL_BASE}${p}`, { signal: AbortSignal.timeout(3000) }).then((r) => (r.ok ? r.json() : null), () => null)
  // (Fails closed: what isn't answered in time, or answered wrong, counts as busy, and the server is
  // left. The setup's Restart Bridge AI still does it, saying first what it cuts.)
  const [conf, now] = await Promise.all([get('/api/config'), get('/api/system/busy')])
  const left = (why) => { desktopLog(`Bridge AI's server was running from before this start, without the pipe to its screen tools: left as it is (${why}). Computer Use's setup says Restart Bridge AI to finish.`); return false }
  if (!conf || !now || typeof now !== 'object' || !now.jobs || typeof now.jobs !== 'object') return left('it didn\'t say in time what it\'s running, so it counts as busy')
  const kept = conf.runtime?.keep === true || conf.runtime?.name === 'herdr'
  const jobs = Object.entries(now.jobs).filter(([, n]) => !(Number(n) === 0)).map(([k, n]) => `${k} ${n}`)
  const agents = Number.isInteger(now.agents) ? now.agents : null
  // Started again only when nothing at all would be cut, or when your agents carry on through it
  // (Keep agents running, herdr) and nothing else is running: no long job, meeting or dictation.
  if (jobs.length || now.meeting || now.dictation) return left(`running now: ${[...jobs, now.meeting ? 'a meeting recording' : null, now.dictation ? 'dictation' : null].filter(Boolean).join(', ')}`)
  if (agents === null || (agents > 0 && !kept)) return left(agents === null ? 'it couldn\'t say whether agents are working, so it counts as busy' : `${agents} agent${agents === 1 ? ' is' : 's are'} working or waiting on you, with Keep agents running off`)
  desktopLog(`Bridge AI's server was running from before this start, without the pipe to its screen tools: started again with it, so Computer Use, Remote Screen and a call's names can use the screen and keys (${agents ? 'your agents carry on' : 'nothing was running'}).`)
  return true
}

// An agent, or one of Studio's files (its id FILE_WINDOW and its folder and path), in a window of its
// own (the ⧉ button in its header), one window each. Only the app's own pages can ask, and only for
// the app's own page.
const pops = new Map() // paneId -> BrowserWindow
const FILE_WINDOW = 'view:studio:'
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
    if (appEnding() || d?.reason === 'clean-exit' || Date.now() - at < 60000) return
    at = Date.now()
    setTimeout(() => { if (!w.isDestroyed()) w.webContents.reload() }, 1000)
  })
}
ipc.handle('bridge:popout', (e, { paneId, title, machine } = {}) => {
  if (!fromAny(e) || typeof paneId !== 'string' || !paneId) return false
  const file = paneId.startsWith(FILE_WINDOW)
  if (paneId.length > (file ? 8000 : 200)) return false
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
    ...onScreen({ ...(file ? { width: 1180, height: 880 } : { width: 980, height: 840 }), ...(at ? { x: at.x + 60 + n * 28, y: at.y + 50 + n * 28 } : {}) }, { width: 420, height: 400 }),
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
    ...onScreen({ width: was?.width || at?.width || 1280, height: was?.height || at?.height || 820, ...(was ? { x: was.x, y: was.y } : at ? { x: at.x + 40, y: at.y + 40 } : {}) }, { width: 420, height: 400 }),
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
// Studio's Focus and Full Screen: the window the page is in made full screen, or back (on: true or false), or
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
// by: who asked (crashes.js ending: permissions, device).
const relaunchApp = (by) => { relaunching = true; endAs('relaunch', by); app.relaunch(BUNDLED ? { args: [] } : undefined) }
// Restart Bridge AI, server too: what you allow in System Settings (Full Disk Access, say) only
// reaches processes started after, and the screen tools' pipe (fd 4) only ever reaches a server the
// app starts, so a relaunch of the app alone can't keep the server for Screen Recording either (macOS's
// own Quit & Reopen keeps it, and pipelessServer has it started again then). The relaunched app starts
// the server again. Agents keep running in the terminal host meanwhile, unless Keep agents running is
// off (the buttons that ask for this say so first, as RestartChip does).
// With a meeting recording, asked first (meetHold), unless the page has (sure).
ipc.handle('bridge:restart', (e, o) => {
  if (!fromApp(e)) return false
  const go = () => {
    permsAt(permsFlow?.kind, 'restart')
    relaunchApp('permissions')
    // (Ended before the app is: the app opened again finds none that's on its way out.)
    const was = keep.running(true)
    stopServer()
    ;(async () => { for (let i = 0; i < 60 && was?.alive(); i++) await new Promise((r) => setTimeout(r, 50)) })().finally(() => app.quit())
  }
  if (o?.sure === true) { go(); return true }
  return meetHold.first('restart', go)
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
  if (pane === 'screen') { const on = !!(await bridgeScreen.status({ fresh: true }))?.screen; if (on) { reportPerms(); lookAtGrants({ full: true }) } return on }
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
  permsAt(pane, 'tile')
  // Bridge AI's own app, by its name: the one entry macOS lists for each.
  const which = BUNDLE
  const name = APP_NAME
  if (!which || !fs.existsSync(which)) return false
  const file = (() => { try { return fs.realpathSync(which) } catch { return which } })()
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
    ...PANEL, frame: false, transparent: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, hasShadow: false, alwaysOnTop: true, acceptFirstMouse: true, show: false, title: `${APP_NAME}: allow access`,
    webPreferences: { preload: path.join(__dirname, 'tile-preload.js'), contextIsolation: true, sandbox: true, v8CacheOptions: 'none' },
  })
  w.setAlwaysOnTop(true, 'floating')
  overApps(w)
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  const html = tileLib.html({ name, step, iconDataUrl: icon.resize({ width: 112, height: 112 }).toDataURL() })
  w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
  w.once('ready-to-show', () => w.showInactive())
  const small = icon.resize({ width: 64, height: 64 })
  const t = { win: w, pane, file, icon: small && !small.isEmpty() ? small : icon }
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
ipc.on('bridge:tile-drag', (e) => {
  if (!tile || e.sender !== tile.win.webContents) return
  const step = TILE_STEPS[tile.pane]
  if (!step?.drag && !step?.dragFallback) return
  const file = tile.file || BUNDLE
  if (!file || !fs.existsSync(file) || !tile.icon || tile.icon.isEmpty()) return
  try { e.sender.startDrag({ file, icon: tile.icon }) } catch (err) { desktopLog(`Allow access drag failed: ${err.message}`) }
})
ipc.on('bridge:tile-reveal', (e) => {
  if (!tile || e.sender !== tile.win.webContents) return
  const step = TILE_STEPS[tile.pane]
  if (!step?.drag && !step?.dragFallback) return
  const file = tile.file || BUNDLE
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
  // Screen Recording, Accessibility and Input Monitoring: Bridge AI's own, read and asked for as
  // Bridge AI through its tools (screenhelper.js, one app); never reset or turned off here.
  helper: IS_MAC ? bridgeScreen : null,
  showTile: (kind) => showTile(kind),
  paste: () => canPaste,
  // ...or for "Let my other devices control this computer" (Remote Screen and Preview, remote.js),
  // or for what's selected in the app you ask from (Ask From Any App, askapp.js).
  control: () => !!remote?.controlOn(),
  anywhere: () => askOn,
  lone: () => loneKey || talkLone,
  onChange: () => reportPerms(),
})
let canPaste = false // pasting where you're typing can work here (dictation.js says, each time the key is set)
let askOn = false // Ask From Any App is on here, with what's selected read through Accessibility (askapp.js)
let askPanel = null // ...and its window, once it's started (askapp.js)
let loneKey = false // a lone key (Fn, the right ⌥) is the dictation key, so Input Monitoring is asked about
let talkLone = false // ...or the Talk key (talkkey.js)
ipc.handle('bridge:perm', async (e, { op, kind } = {}) => {
  if (!fromApp(e)) return null
  if (op === 'kinds') return perms.kinds()
  if (typeof kind !== 'string' || !perms.askable(kind)) return null
  const r = op === 'status' ? await perms.status(kind)
    : op === 'ask' ? await perms.ask(kind)
      : op === 'reset' ? await perms.reset(kind)
        : op === 'open' ? await perms.open(kind)
          : op === 'can-reset' ? perms.canReset(kind) : null
  if (['ask', 'open', 'reset'].includes(op)) permsAt(kind, op)
  // (What's done about the screen and the keys, said: asked of macOS as Bridge AI, or System Settings
  // opened at the pane; a reset of them is never done.)
  if (IS_MAC && ['ask', 'open', 'reset'].includes(op) && permissions.SCREEN_KINDS.has(kind)) desktopLog(`${kind === 'screen' ? 'Screen Recording' : kind === 'accessibility' ? 'Accessibility' : 'Input Monitoring'} for Bridge AI: ${op === 'ask' ? 'asked of macOS as Bridge AI' : op === 'open' ? 'System Settings opened at it' : 'Reset asked for, and not done (Bridge AI never resets this)'} from the app's own window (${r ?? 'no answer'}). Nothing was turned off.`)
  if (op === 'ask' || op === 'open') setTimeout(() => lookAtGrants({ full: true }), 1500)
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
// ---------- Screen Recording, Accessibility and Input Monitoring: Bridge AI's own (a Mac) ----------
// One app in macOS's lists: Bridge AI. Every tool that sees the screen or presses keys runs as the
// app's own (screenhelper.js, oneApp), so the switch you turn on for Bridge AI is the one that counts,
// and Bridge AI never turns one off (owngrants.js: there's no tccutil for these anywhere in the app).
// Agents you run in Bridge AI are Bridge AI's too, as commands in Terminal are Terminal's, so they can
// use what's on: said in the Permissions panel's rows and SECURITY.md. Looked at every 15 seconds
// (posting and listening to keys, which only a program run as the app can say, each minute), as
// each server starts, and whenever you come back to a window; each change of what's read is one
// line in logs/desktop.log, with what was read and that nothing was changed.
const ownGrants = require('./owngrants.js')
const appStateLib = require('./appstate.js')
let appStateIs = null
// The app's own state (appstate.js), sealed, and checked with the copy the helper inside Bridge AI
// keeps: the built Mac app's usual copy only, once its copy is as built. A second copy never makes or
// writes one.
const appState = () => {
  if (appStateIs || !BUNDLED || !IS_MAC || SECOND_COPY || !rootOk) return appStateIs
  const profile = (() => { try { return fs.realpathSync(DATA) } catch { return path.resolve(DATA) } })()
  appStateIs = appStateLib.stateAt(path.join(app.getPath('userData'), 'app-state'), electron.safeStorage, { profile, userData: app.getPath('userData') })
  return appStateIs
}
const APP_STARTED = Date.now()
const stateKeeper = { kept: () => bridgeScreen.kept(), keep: (v) => bridgeScreen.keep(v) }
// Checked with the helper's copy; out of reach for two minutes from the start with nothing checked
// yet, it's taken as damaged (control from your devices off). Nothing about the screen or the keys
// changes with it.
async function confirmState() {
  const st = appState()
  if (!st) return null
  const was = st.damaged
  const r = await st.confirm(stateKeeper)
  if (r === 'unknown' && !st.trusted && Date.now() - APP_STARTED > 2 * 60_000 && !st.damaged) { st.damage(); desktopLog('Bridge AI\'s helper was out of reach for two minutes, so the app\'s own state couldn\'t be checked: control from your devices is off until turned on here again. Screen Recording, Accessibility and Input Monitoring are left as they are.') }
  if (r === 'damaged' && !was) desktopLog(`The app's own state wasn't as Bridge AI's helper kept it (${st.why || 'taken away, or another copy put back'}): control from your devices is off until turned on here again. Screen Recording, Accessibility and Input Monitoring are left as they are.`)
  if (st.trusted && st.get('control') === undefined && (remote?.serverSaysControl?.() === true || st.get('controlAsk'))) askControl()
  return r
}
// What an earlier version handed to its helper (and took off Bridge AI): read only, to say once that
// Bridge AI's own is the one to turn on now. Never written.
const handedBefore = () => {
  if (!IS_MAC || !BUNDLED || SECOND_COPY || !rootOk) return {}
  const st = appState()
  const h = st && !st.damaged ? st.get('handed') : null
  return h && typeof h === 'object' && !Array.isArray(h) ? { ...h } : {}
}
// What was already said about that, once for good (kept sealed, as a profile's notice was): never
// said again on a later launch, so someone who leaves one off isn't asked at every start.
const toldBefore = () => { const st = appState(); const v = st && !st.damaged ? st.get('movedSaid') : null; return Array.isArray(v) ? v.filter((g) => typeof g === 'string') : [] }
const tellOnce = (gs) => { const st = appState(); if (st && !st.damaged) st.set('movedSaid', [...new Set([...toldBefore(), ...gs])]) }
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
// What macOS lets Bridge AI itself do now (looked at without asking): Screen Recording and
// Accessibility from Electron as the app started, and from bridgekeys own-access (a new process run as
// the app's own, so macOS answers for Bridge AI as it is now) whenever it's read in full.
const ownSaid = { v: null, at: 0 }
let ownLooking = false
let ownFullAt = 0
// bridgekeys own-access, run as the app's own, checked by its process before it's told to answer
// (owngrants.js ownAccess): what macOS lets Bridge AI do now, or null.
// (Its file checked before it starts, its process again before it answers; one at a time: what's
// asked while one is under way waits for that one.)
let ownAccessing = null
const ownAccess = () => (ownAccessing ||= ownGrants.ownAccess({ file: screenTool('bridgekeys'), check: (f) => checkTool({ tool: 'bridgekeys', file: f }), verify: BUNDLED ? (pid) => { const req = screenReq('bridgekeys'); return req ? codesig.holds(String(pid), req, { waits: [8000] }) : true } : null }).finally(() => { ownAccessing = null }))
let ownAccessSaid = false
async function ownNow({ full = false } = {}) {
  const v = { screen: systemPreferences.getMediaAccessStatus('screen') === 'granted', accessibility: !!systemPreferences.isTrustedAccessibilityClient(false), post: ownSaid.v ? ownSaid.v.post : null, listen: ownSaid.v ? ownSaid.v.listen : null }
  if (full || Date.now() - ownFullAt > 60000) {
    ownFullAt = Date.now()
    const j = await ownAccess()
    if (j) { v.post = !!j.post; v.listen = !!j.listen; v.fresh = { screen: !!j.screen, accessibility: !!j.accessibility, post: !!j.post, listen: !!j.listen } } else { v.post = null; v.listen = null }
    if (!j && !ownAccessSaid) { ownAccessSaid = true; desktopLog('What Bridge AI itself may do couldn\'t be read by a new process (own-access gave no answer): Bridge AI goes by what it read as it started. Nothing was turned off or on.') }
  } else if (ownSaid.v?.fresh) v.fresh = ownSaid.v.fresh
  ownSaid.v = v
  ownSaid.at = Date.now()
  return v
}
// What the tools may do now, for screenhelper.js (oneApp): a new process's reading when fresh (or the
// last one a moment old), else the app's own view; null when there's none.
async function ownStatus({ fresh = false } = {}) {
  const v = fresh || !ownSaid.v || Date.now() - ownSaid.at > 1500 ? await ownNow({ full: fresh }) : ownSaid.v
  const out = v ? { ...(v.fresh || { screen: v.screen, accessibility: v.accessibility, post: v.post ?? v.accessibility, listen: v.listen }) } : null
  // Screen Recording on: whether the running app can record with it yet (a capture test, below).
  if (out?.screen === true) { const u = await screenUsable(); if (typeof u === 'boolean') out.usable = u } else screenUsableIs = { v: null, at: 0, testing: null }
  return out
}
// Whether the running app can record the screen yet, once Screen Recording is on: a real capture test
// as Bridge AI's own (bridgecapture list: ScreenCaptureKit's list of screens and windows, the gate a
// recording goes through; nothing is captured, shown or kept), under a second. macOS lets an app
// record only once it restarts after the switch is turned on, so on but not usable is said as
// "Restart Bridge AI to finish". true is kept until Screen Recording reads off; false is tried again
// at most every second and a half; null: couldn't say (no answer in time), which says nothing.
let screenUsableIs = { v: null, at: 0, testing: null }
let screenUsableSaid = null
let screenUsableOther = null
function screenUsable() {
  const u = screenUsableIs
  if (u.v === true) return Promise.resolve(true)
  if (u.testing) return u.testing
  if (u.v === false && Date.now() - u.at < 1500) return Promise.resolve(false)
  u.testing = (async () => {
    const r = await bridgeScreen.run('bridgecapture', ['list'], { timeout: 1000, maxBuffer: 2 * 1024 * 1024 }).catch(() => null)
    let j = null
    try { j = JSON.parse(String(r?.stdout || '').trim().split('\n').pop()) } catch { /* below */ }
    // (Only macOS's refusal reads as not yet (owngrants.js captureVerdict). Any other failure says
    // nothing, so it can't send anyone round a restart that won't help; its reason is said in the log,
    // never a window's name: bridgecapture's why is ScreenCaptureKit's.)
    const { v, why } = ownGrants.captureVerdict(j)
    if (screenUsableIs === u) { u.v = v; u.at = Date.now() }
    if (v === null && j?.error && `x${why}` !== screenUsableOther) { screenUsableOther = `x${why}`; desktopLog(`Screen Recording for Bridge AI: on, and a capture test as Bridge AI's own failed for another reason (${j.error}${why ? `: ${why}` : ''}): the setup goes by what macOS says, and doesn't ask for a restart. Nothing was turned off.`) }
    if (v !== null && v !== screenUsableSaid) { screenUsableSaid = v; desktopLog(v ? 'Screen Recording for Bridge AI: on, and a capture test as Bridge AI\'s own can record. Nothing was turned off.' : `Screen Recording for Bridge AI: on, and a capture test as Bridge AI's own can't record yet (macOS refused: ${j.error}${why ? `, ${why}` : ''}): macOS lets it record once Bridge AI restarts, so the setup says Restart Bridge AI to finish. Nothing was turned off.`) }
    return v
  })().finally(() => { u.testing = null })
  return u.testing
}
// macOS's own question for Accessibility (and posting keys), asked as Bridge AI itself.
const askOwn = async (what) => (what === 'accessibility' || what === 'post' ? !!systemPreferences.isTrustedAccessibilityClient(true) : null)
// Said in a notification (and the log), which opens Settings › Permissions.
function sayGrants(x) {
  desktopLog(x.log)
  if (!x.title || !Notification.isSupported()) return
  const n = new Notification({ title: x.title, body: x.body })
  n.on('click', () => tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'permissions' } }))`, true).catch(() => {}))
  n.show()
}
// The helper inside Bridge AI (it keeps the app's sealed state) stopped or couldn't start: said in
// the log, with what it means. Seeing the screen and pressing keys don't need it.
function screenTrouble(st) {
  if (!IS_MAC || !BUNDLED || SECOND_COPY) return
  const t = st?.trouble
  if (!t) return
  desktopLog(`Bridge AI's helper: ${t.said} (${t.n} time${t.n === 1 ? '' : 's'} in ten minutes). It keeps the app's own state (control from your devices); seeing the screen and pressing keys don't need it.`)
}
// (A step of a look that can wait on the helper: given up after ms, as no answer.)
const inTime = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), new Promise((r) => { const t = setTimeout(() => r(null), Math.max(1000, ms)); t.unref?.() })])
const grantsSeen = ownGrants.newSeen()
let grantsNow = null
const tellGrants = () => { for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send('bridge:screen-handover', grantsNow) } catch { /* gone */ } } }
// A look: what macOS says for Bridge AI now, said in the log when it changes. Nothing is turned off
// or on here.
async function lookAtGrants({ full = false } = {}) {
  if (!IS_MAC || !BUNDLED || SECOND_COPY || ownLooking) return
  ownLooking = true
  try {
    await inTime(confirmState(), 10_000)
    await inTime(bundleIdReady(), 35_000)
    const r = await ownGrants.look({ id: bundleId(), own: (o) => ownNow(o || {}), handed: handedBefore, told: toldBefore, tell: tellOnce, seen: grantsSeen, full })
    const was = JSON.stringify(grantsNow)
    grantsNow = { oneApp: true, own: r.now, at: Date.now() }
    for (const x of r.said) sayGrants(x)
    if (was !== JSON.stringify(grantsNow)) { tellGrants(); reportPerms() }
  } catch (e) { desktopLog(`Couldn't look at what Bridge AI itself is allowed: ${e.message}. Nothing was turned off or on.`) } finally { ownLooking = false }
}
// The page's: what Bridge AI itself may do now (the rows read their own; this is for what's left of
// the older card's place).
ipc.handle('bridge:screen-handover', (e) => (fromApp(e) && IS_MAC ? grantsNow : null))
// Open System Settings at one, from Computer Use's rows: macOS's own question as Bridge AI first (so
// it's in the list by name), then System Settings at that pane.
ipc.handle('bridge:screen-handover-ask', async (e, kind) => {
  const PANE = { screen: 'screen', accessibility: 'accessibility', listen: 'input-monitoring' }
  const pane = typeof kind === 'string' && Object.hasOwn(PANE, kind) ? PANE[kind] : null
  if (!fromApp(e) || !IS_MAC || !pane) return null
  permsAt(pane, 'ask')
  const r = await perms.ask(pane).catch(() => null)
  desktopLog(`${ownGrants.GROUPS[kind].name} for Bridge AI: asked from the app (${r || 'no answer'}). Nothing was turned off.`)
  setTimeout(() => lookAtGrants({ full: true }), 1500)
  return r === 'ok' ? 'ok' : 'asked'
})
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
  permsAt('accessibility', 'ask')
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

const NOT_OURS = `Another program is answering on port ${PORT}, where Bridge AI's server should be, and it isn't the one this app started, so Bridge AI won't show it.<br>Quit that program, and Bridge AI opens by itself. Or set <code>"port"</code> in ~/.bridge-ai/config.json and reopen Bridge AI.`
const STARTING = 'Starting Bridge AI…'
// The server there, and the main window's page with it (serverkeep.js): the app's page once what
// answers proves it's the server this app started (from source, the page), and until then the app's
// own words. Whatever asks joins the one attempt going. how: serverkeep.js bringUp.
async function connect(how) {
  // Dev mode needs both ports; a normal server already on the API port would block it.
  if (DEV && !startedServer && !(await serverUp())) {
    const api = await fetch(`http://127.0.0.1:${PORT - 1}/api/config`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false)
    if (api) return win.loadURL(splash('Bridge AI is already running without hot reload.<br>Run <code>npm run stop</code>, then <code>npm run desktop:dev</code> again.'))
  }
  return keep.bringUp(how)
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

// Your week, on Monday (server/insights.js weekNote): said once, quietly; a click opens Insights.
let weekLive = null // (kept so macOS doesn't drop the click handler)
function notifyWeek(x) {
  if (!Notification.isSupported() || typeof x?.title !== 'string') return
  const n = new Notification({ title: x.title.slice(0, 120), body: String(x.body || '').slice(0, 200), silent: true })
  n.on('click', () => { tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:insights' } }))`, true).catch(() => {}); weekLive = null })
  n.on('close', () => { weekLive = null })
  weekLive = n
  n.show()
}

// Agent notifications come from Bridge AI itself: watch the server's live fleet feed and post one
// when an agent starts waiting on you (with what it's asking) or finishes. Clicking it opens that
// agent, at its question.
const seen = new Map() // paneId -> { status, seq } last seen
const live = new Map() // paneId -> Notification (kept so macOS doesn't drop the click handler)
// (As shared/standing.js has it: at work until what it started is over too, though its own turn is.)
const standing = (a) => (a.still && (a.status === 'done' || a.status === 'idle') ? 'working' : a.status)
async function notifyFor(a) {
  const label = a.chief ? 'Chief of Staff' : await rootImport(path.join('shared', 'agentname.js')).then((m) => m.agentName(a), () => a.title || a.tab || a.kindLabel || 'Agent')
  const blocked = a.status === 'blocked'
  const q = blocked ? await fetch(`${URL_BASE}/api/agents/${encodeURIComponent(a.paneId)}/question`).then((r) => r.json(), () => null).catch(() => null) : null
  // Bridge AI's sounds off (the speaker in the top bar): it still shows, quietly.
  const quiet = await fetch(`${URL_BASE}/api/config`).then((r) => r.json()).then((c) => c.alertSounds === false, () => false).catch(() => false)
  const n = new Notification({
    title: blocked ? (q?.text ? `${label} needs you` : 'Needs You') : 'Finished',
    subtitle: `${a.workspace}${a.tab && a.tab !== label ? ` › ${a.tab}` : ''}`,
    body: q?.text || (a.runsOn ? `${label} · ${a.runsOn} command${a.runsOn === 1 ? '' : 's'} still running` : label),
    silent: !blocked || quiet,
  })
  n.on('click', () => {
    if (!win) return
    tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: ${JSON.stringify(a.paneId)}, view: ${JSON.stringify(blocked ? 'chat' : undefined)} } }))`, true).catch(() => {})
    live.delete(a.paneId)
  })
  n.on('close', () => { if (live.get(a.paneId) === n) live.delete(a.paneId) })
  // (Answered while that was being read: nothing to say any more.)
  if (blocked && seen.get(a.paneId)?.status !== 'blocked') return
  live.get(a.paneId)?.close()
  live.set(a.paneId, n)
  n.asks = blocked
  n.show()
}
// Answered, wherever: what said it needs you goes from Notification Center too.
const answered = (paneId) => { const n = live.get(paneId); if (n?.asks) { live.delete(paneId); n.close() } }
let primed = false
let shownSession
function onFleet(f) {
  // Another herdr session in view: its agents are new here, not news, and the last session's only
  // left the view (they didn't finish). The same pane ids name other agents there.
  if ((f.session ?? null) !== shownSession) { if (shownSession !== undefined) { seen.clear(); primed = false; for (const n of live.values()) n.asks = false } shownSession = f.session ?? null }
  // (The menu bar looks at what needs you when an agent starts or stops waiting on you.)
  menuBar?.fleet(f)
  if (f.down) return
  const there = new Set((f.agents || []).filter((a) => a.status === 'blocked').map((a) => a.paneId))
  for (const id of [...live.keys()]) if (!there.has(id)) answered(id)
  for (const a of f.agents || []) {
    const before = seen.get(a.paneId)
    // A change to "needs you" or "finished", or a new agent that shows up already there. The
    // state counter catches quick tasks that start and finish between two updates.
    const status = standing(a)
    const changed = before ? before.status !== status || before.seq !== a.seq : primed
    if (changed && (status === 'blocked' || status === 'done') && !a.muted) {
      // Skip it if you're already looking at Bridge AI.
      if (!(win && win.isFocused() && win.isVisible())) notifyFor(a).catch(() => {})
    }
    seen.set(a.paneId, { status, seq: a.seq })
  }
  primed = true
}
async function watchFleet() {
  for (;;) {
    try {
      // (A server found running, or one that restarted: checked again before the app or its windows
      // send it anything, its key included; one that isn't proven is tried again in a moment.)
      if (!(await proveServer()) && BUNDLED) throw new Error('not proven')
      everProven = true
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
          const weekSaid = /^event: week$/m.test(block)
          const showSaid = /^event: show$/m.test(block)
          const needsSaid = /^event: needs$/m.test(block)
          if (!fleet && !needsSaid && !rem && !sign && !over && !foot && !callsSaid && !toolsSaid && !passed && !inboxSaid && !finderSaid && !weekSaid && !showSaid && !/^event: fix-ask$/m.test(block)) continue
          const data = block.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('\n')
          // (Only from the server the app proved it started: servergate.js.)
          if (!gate.feed()) continue
          // The card's calls changed (or, as it connects, that it says so): looked at now (watchCalls).
          if (callsSaid) { callsPushed = true; floatLook?.(); continue }
          // What needs you changed on another of your computers, or something but an agent asks here.
          if (needsSaid) { menuBar?.refresh(); continue }
          // A tool's job moved, started or ended (server/tools/index.js active()).
          if (toolsSaid) { try { const st = JSON.parse(data); toolProgress.update(st); menuBar?.jobs(st) } catch { /* partial frame */ } continue }
          // Something passed to this computer from another of your devices (server/passit.js).
          if (passed) { try { notifyPassed(JSON.parse(data)) } catch { /* partial frame */ } continue }
          // Files from one of your devices landed in Bridge AI Inbox (server/transfers.js).
          if (inboxSaid) { try { inboxNote.say(JSON.parse(data)) } catch { /* partial frame */ } continue }
          // A Quick Action in Finder: its form, or why it couldn't start (onFinder).
          if (finderSaid) { try { onFinder(JSON.parse(data)) } catch { /* partial frame */ } continue }
          // Monday: last week in a line (server/insights.js weekNote).
          if (weekSaid) { try { notifyWeek(JSON.parse(data)) } catch { /* partial frame */ } continue }
          // Open in Bridge AI, pressed in a browser tab: that place, in the main window (shared/appplaces.js).
          if (showSaid) { try { const { place } = JSON.parse(data); rootImport(path.join('shared', 'appplaces.js')).then((m) => { const js = m.openJs(place); return js && tellMain(js, true) }).catch(() => {}) } catch { /* partial frame */ } continue }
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
    // One an earlier run of the app started isn't this app's child, so nothing says as it ends: gone
    // with its pid file still naming it, it wasn't stopped on purpose (npm run stop takes that away).
    if (BUNDLED && everProven && pidFile() && !updateInProgress()) keep.look().then((gone) => { if (gone) desktopLog('Bridge AI\'s server, running from before this start, ended; starting it again.') }, () => {})
    // The feed gone: nobody is known to be viewing this screen until it says so again (it does as it
    // connects), so the display may sleep, and the badge goes.
    remote?.onEvent({ t: 'sessions', list: [], asks: [] })
    await new Promise((r) => setTimeout(r, 3000))
  }
}

// Start Over (server/signing.js, after Touch ID or the Mac's password): the app has kept its keys that
// wouldn't open and made new ones (windowauth.js startOver); the server is started again with them,
// checked, and the window shows it again.
async function startOverServer() { await connect({ end: true, reload: true }) }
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
  // (Still starting: the window saying so, never the main one before its check: showOpening.)
  if (!mainMade) return showOpening()
  if (!win || win.isDestroyed()) return createWindow()
  if (win.isFocused()) win.hide()
  else { forward(); onscreen.keep(win, screen); win.show(); win.focus() }
}
// With no Dock icon (the menu bar only: macmode.js), the app itself comes forward with its window,
// as it doesn't by itself then.
const forward = () => { if (IS_MAC && macMode.hidden()) app.focus({ steal: true }) }
// The Computer Use Key, press by press (cukey.js): one line in desktop.log for each, from the key
// going down to what came of it, and the companion's tile by the pointer meanwhile (remote.js keyTile).
const showMain = () => { forward(); if (!win || win.isDestroyed()) { createWindow(); return } if (win.isMinimized()) win.restore(); onscreen.keep(win, screen); win.show(); win.focus() }
const cuPresses = cuKeyDesk.create({ log: desktopLog, tile: (o) => remote?.keyTile?.(o), show: showMain })
// One of the app's own windows in front: the key goes to the box there, shown, as dictation's goes to
// the page in front.
const oursInFront = () => { const w = BrowserWindow.getFocusedWindow(); return !!w && !w.isDestroyed() && (w === win || [...pops.values(), ...machineWins.values()].includes(w)) }
// On This Mac in the app (macmode.js): the Tools key (Bridge AI forward at Tools, from any app) and
// the menu bar only, as /api/calls says (placeFloat), and what came of them told back for Settings.
const macMode = macModeDesk.create({
  app, globalShortcut, log: desktopLog, leaving: appEnding,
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
// The Talk key from any app (talkkey.js, started with dictation's once the app is ready): down and let
// go, told to the main window's page (src/voice/Talk.jsx TalkKeys), which talks to Chief of Staff
// without coming forward, so the app you're in stays in front. Its status goes to that page each time
// it changes, for the Talk button and Settings.
let talkKey = null
const toTalk = (detail, gesture) => tellMain(`window.dispatchEvent(new CustomEvent('bridge-talk-key', { detail: ${JSON.stringify(detail)} }))`, false, gesture)
function startTalkKey() {
  // (The right Alt in the main window: its page hears it itself, dictation's too.)
  const pages = (key) => key === 'RightAlt' && !!win && !win.isDestroyed() && win.isFocused()
  let here = false
  talkKey = talkKeyDesk.start({
    ROOT, importShared: BUNDLED ? rootImport : null, globalShortcut, tool: screenTool, screen: IS_MAC ? bridgeScreen : null, log: desktopLog, leaving: appEnding,
    down: (at, key) => {
      here = pages(key)
      if (here) return
      const away = !cardOver().front()
      desktopLog(`Talk key: down${away ? '' : ' in Bridge AI'}.`)
      toTalk({ type: 'down', at, away }, true).then((r) => { if (r === null) desktopLog('Talk key: Bridge AI\'s window wasn\'t up to hear it.') }, () => {})
    },
    up: (at, { gone = false }) => { if (gone) desktopLog('Talk key: put away while it was held.'); if (!here) toTalk({ type: 'up', at }).catch(() => {}) },
    cancel: () => { if (!here) toTalk({ type: 'cancel' }).catch(() => {}) },
    onStatus: (v) => {
      talkLone = !v.off && !!v.lone && /^(Fn|RightAlt)$/.test(v.key || '')
      reportPerms()
      toTalk({ type: 'status', status: v }).catch(() => {})
    },
  })
  talkKey.ready.catch((e) => console.error('talk key:', e.message))
  floatLook?.()
}
// Its card over other apps, while the main window isn't in front (talkcard.js), where you last left it.
const TALK_STATE = path.join(app.getPath('userData'), 'talk.json')
let talkCard = null
const cardOver = () => (talkCard ||= makeTalkCard({
  BrowserWindow, screen, onscreen, preload: path.join(__dirname, 'preload.js'), URL_BASE, main: () => win, tellPage: (d) => toTalk(d).catch(() => {}), log: desktopLog,
  saved: { read: () => { try { return JSON.parse(fs.readFileSync(TALK_STATE, 'utf8')) } catch { return null } }, write: (at) => { try { fs.writeFileSync(TALK_STATE, JSON.stringify(at)) } catch { /* read-only */ } } },
  other: () => (float && !float.isDestroyed() && float.isVisible() ? float.getBounds() : null),
  // (Open Bridge AI, on the card, and its chat: brought forward, as from the menu bar.)
  open: (what) => { showMain(); if (what === 'chat') tellMain("window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'chief', view: 'chat' } }))", true).catch(() => {}) },
  say: (line) => notifyMenu('Talk couldn\'t start', line, showMain),
}))
ipc.handle('bridge:talk-card', async (e, o) => {
  if (!fromApp(e)) return null
  if (talkCard?.owns(e.sender)) { talkCard.pressed(o); return null }
  if (!win || win.isDestroyed() || e.sender !== win.webContents) return null
  return o || talkCard ? cardOver().show(o) : { seen: true }
})
const cardMoved = () => setTimeout(() => talkCard?.moved().catch(() => {}), 150)
for (const ev of ['browser-window-focus', 'browser-window-blur']) app.on(ev, cardMoved)
// From Settings and the Talk button, in the app's own pages: how the key stands; look: it was just
// changed, so what the server says now is taken first; retry: Try Again, or Input Monitoring allowed.
ipc.handle('bridge:talk-key', async (e, { op } = {}) => {
  if (!fromApp(e) || !talkKey) return null
  if (op === 'look') { const c = await fetch(`${URL_BASE}/api/calls`, { signal: AbortSignal.timeout(3000) }).then((r) => (r.ok ? r.json() : null), () => null); if (c) await talkKey.apply(c) }
  if (op === 'retry') return talkKey.retry()
  return talkKey.status()
})
// A new key being recorded in Settings (src/components/settings/KeyPicker.jsx): none of Bridge AI's
// own keys is heard meanwhile, so the keys pressed reach the page, whichever they are, instead of
// starting what they do. Until it says it's done, its window loses the focus or goes, or half a minute.
let keysResting = null
function restKeys(on, wc = null) {
  if (!!keysResting === on) return
  clearTimeout(keysResting?.timer)
  keysResting?.done()
  keysResting = null
  if (on) {
    const w = BrowserWindow.fromWebContents(wc)
    const end = () => restKeys(false)
    w?.once('blur', end)
    w?.once('closed', end)
    keysResting = { timer: setTimeout(end, 30_000), done: () => { if (w && !w.isDestroyed()) { w.off('blur', end); w.off('closed', end) } } }
  }
  for (const k of [macMode, dictKey, talkKey, askPanel]) Promise.resolve(k?.rest?.(on)).catch(() => {})
}
let dictKey = null
ipc.handle('bridge:keys-rest', (e, on) => { if (!fromApp(e)) return false; restKeys(on === true, e.sender); return true })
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
  try { u = await fetch(`${URL_BASE}/api/updates?refresh=1`, { signal: AbortSignal.timeout(20000) }).then((r) => r.json()) } catch (e) { return say({ type: 'warning', message: 'Couldn\'t check for an update', detail: `${APP_NAME} isn't answering yet. Try again in a minute.` }) }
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
  // (The server's answer is in words already; a request that didn't get one says so, not as itself.)
  const install = (o) => fetch(`${URL_BASE}/api/updates/install`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ app: forApp, ...o }), signal: AbortSignal.timeout(30000) }).then((x) => x.json(), () => ({ error: `${APP_NAME} didn't answer. Try again in a minute.` }))
  let r = await install()
  // A meeting recording to this computer, from here or a phone: until it ends, or now (meetHold).
  if (r?.code === 'recording') {
    const how = await meetHold.ask('update', r.meeting)
    if (how === 'keep') return
    r = await install({ meeting: how === 'now' ? 'now' : 'wait' })
    if (r?.waiting) { tellMain(`window.dispatchEvent(new CustomEvent('bridge-updates-changed'))`, false).catch(() => {}); return say({ message: `${APP_NAME} updates when the meeting ends`, detail: 'It goes in once its notes are written. Settings › About & Updates has Update now, and a way not to.' }) }
  }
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
  // (What it said is the log's; the notification says only what happened, and where to look.)
  try { fs.writeFileSync(file, JSON.stringify({ ...m, notified: Date.now() })) } catch { /* not fatal */ }
  if (!Notification.isSupported()) return
  const n = new Notification({
    title: 'Bridge AI didn\'t reopen after updating',
    body: `${APP_NAME} ${ver} is installed, but couldn't reopen by itself. Click for details.`,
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
// said so, is started again, unless the app is quitting, stopping it, or trying it again already), then
// asked to check its relay and its links to your other computers now and start again any that have
// gone (POST /api/system/wake). A few seconds after waking, as the network comes up.
const WAKE_EVERY = 5 * 60_000
let pinging = false
async function wakePing(why) {
  if (pinging || quitting || stoppingServer || relaunching) return
  pinging = true
  try {
    if (!(await serverUp())) {
      if (BUNDLED && (startedServer || everProven) && await keep.look()) desktopLog(`Bridge AI's server wasn't answering (${why}); starting it again.`)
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

// ---------- A meeting recording, asked about first ----------
// What the menu, a quit, a restart or closing its window would cut short (meethold.js): a meeting one
// of the app's windows records, and for what stops the server too (Restart, Quit and Stop Agents), one
// recorded to this computer from anywhere, a phone say.
const recordingHere = () => (recorder && !recorder.isDestroyed() ? { title: recorderTitle, id: recorderMeeting, wc: recorder } : null)
const STOPS_SERVER = ['restart', 'quit-all']
const meetHold = meetHoldDesk.create({
  box: (o) => { const w = BrowserWindow.getFocusedWindow() || win; return dialog.showMessageBox(...(w && !w.isDestroyed() && w.isVisible() ? [w] : []), o) },
  look: async (what) => {
    const mine = recordingHere()
    if (what === 'reload') return mine && mine.wc === win?.webContents ? mine : null
    if (mine || !STOPS_SERVER.includes(what)) return mine
    const r = (await local('/calls').catch(() => null))?.recording
    return r?.id && ['recording', 'paused'].includes(r.status) ? { title: r.title, id: r.id } : null
  },
  // The window recording stops it, its last sound sent; one from elsewhere, the server does.
  stop: async (m) => {
    if (m.wc && !m.wc.isDestroyed()) return m.wc.executeJavaScript(`window.dispatchEvent(new CustomEvent('bridge-meeting-op', { detail: { op: 'stop', id: ${JSON.stringify(m.id)} } }))`).catch(() => {})
    return local(`/meetings/${encodeURIComponent(m.id)}/stop`, {}).catch(() => {})
  },
})
// A window of its own closed while it records (one showing another of your computers). The main window
// hides instead, and the recording goes on.
app.on('browser-window-created', (_e, w) => {
  let sure = false
  w.on('close', (e) => {
    if (sure || quitting || w === win || recordingHere()?.wc !== w.webContents) return
    e.preventDefault()
    meetHold.first('close', () => { sure = true; if (!w.isDestroyed()) w.close() }).catch(() => {})
  })
})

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
      // (The app's own Quit, not the role's, so a crash report can tell your quitting from the system
      // asking: System Settings' Quit & Reopen, the Dock.)
      // (As the role has it on each: no key on Windows, where Exit quits fully, not to the tray.)
      { label: process.platform === 'win32' ? 'Exit' : IS_MAC ? `Quit ${app.getName()}` : 'Quit', ...(process.platform === 'win32' ? {} : { accelerator: 'CmdOrCtrl+Q' }), click: () => quitAs('you') },
      { label: 'Quit and Stop Agents', click: () => { meetHold.first('quit-all', () => { quitSure = true; endAs('quit', 'you'); return stopAllAndQuit().catch(() => app.quit()) }).catch(() => {}) } },
    ] },
    contextMenu.editMenu({ mac: IS_MAC }),
    { label: 'View', submenu: [
      // ⌘R: Reload, unless a sheet with focus takes it as Fill Right (contextmenu.js pageFirst).
      contextMenu.pageFirst({ label: 'Reload', accelerator: 'CmdOrCtrl+R' }, () => { meetHold.first('reload', () => win?.webContents.reload()).catch(() => {}) }),
      { label: 'Reset This Window\'s Layout', click: () => { meetHold.first('reload', resetLayout).catch(() => {}) } },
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
  onChange: () => { if (float && !float.isDestroyed()) float.setContentProtection(floatShare.hidden()); card?.sharing(); floatLook?.() },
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
  if (float && !float.isDestroyed()) { if (!float.isVisible()) { float.showInactive(); talkCard?.aside() } return }
  if (!gate.proven) return // (a server the app can't prove it started: servergate.js)
  const W = 324, H = 150
  const at = floatAt(W, H)
  float = new BrowserWindow(floatWindow({ width: W, height: H, x: at.x, y: at.y, title: `${APP_NAME} card`, preload: path.join(__dirname, 'preload.js') }))
  float.setAlwaysOnTop(true, 'floating')
  overApps(float)
  float.setContentProtection(floatShare.hidden())
  // Join and an invite's files, from a meeting's prep: in their own apps, as from the main window.
  float.webContents.setWindowOpenHandler(openLink(float))
  float.webContents.on('will-navigate', (e) => e.preventDefault())
  float.on('moved', () => { try { const b = float.getBounds(); fs.writeFileSync(FLOAT_STATE, JSON.stringify({ x: b.x, y: b.y })) } catch { /* read-only */ } })
  floatResize = floatResizer(float, screen)
  float.on('closed', () => { floatResize?.stop(); float = null })
  float.once('ready-to-show', () => { float?.showInactive(); talkCard?.aside() })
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
  talkKey?.apply(c).catch(() => {})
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
let card = null // the one card's window, under the icon (card.js)
let shotDesk = null // Screenshot Studio's captures (screenshot.js)
// The menu bar's item while the meeting's time or Take notes? is up there (menubar.js live), else
// null: something's going on, as the card's looks at /api/calls go by.
let tray = null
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
  rootImport(path.join('shared', 'places.js')).then((m) => { placeNames = m }, () => {})
  card = cardDesk.create({
    BrowserWindow, screen, preload: path.join(__dirname, 'preload.js'), URL_BASE, title: APP_NAME,
    // (Ready for a click all day, which costs its page's memory: not where there's 8 GB in all.)
    keep: os.totalmem() >= 12 * 2 ** 30,
    ready: () => gate.proven, data: () => menuBar.snapshot(), fail: () => menuBar.fail(),
    // (Asked to be left out of pictures of the screen, and closed as you start to share it.)
    hidden: () => floatShare.hidden(), shared: () => floatShare.sharing(),
  })
  card.listen(ipc, { from: fromApp, act: (what, arg) => menuBar.do(what, arg) })
  menuBar = menuBarDesk.create({
    Tray, Menu, nativeImage, appName: APP_NAME, card,
    // Talk to Chief of Staff: a conversation, over what you're doing (talkcard.js start); the main window
    // stays where it is.
    talk: () => cardOver().start({ page: () => mainReady({ quiet: true }) }),
    shot: IS_MAC ? { check: shotCheck, take: shotTake, allow: () => perms.ask('screen').catch(() => null) } : null,
    api: ownApi,
    tellMain,
    openLink: (u) => openOutside(u),
    // (A Mac: the app comes forward for it, as its menu was picked from another app.)
    ask: (o) => { if (IS_MAC) app.focus({ steal: true }); return dialog.showMessageBox(o) },
    // What needs you, counted as the window's title counts it.
    focus: () => rootImport(path.join('shared', 'focus.js')),
    showCard: (forShare) => { floatHiddenFor = null; if (forShare) floatKeep = floatKey; floatMoved = false; showFloat() },
    showApp: () => { forward(); if (!win || win.isDestroyed()) createWindow(); else { if (win.isMinimized()) win.restore(); win.show(); win.focus() } },
    look: () => floatLook?.(),
    quit: () => quitAs('you'),
    settingsAt: () => placeNames?.placeEn('you') || 'Settings › You',
    notify: (title, body, open) => notifyMenu(title, body, open),
  })
}
// Something the menu bar says once its menu or card has closed; a click does what it's about (open).
const menuLive = new Set() // (kept so macOS doesn't drop the click handler)
function notifyMenu(title, body, open = null) {
  if (!Notification.isSupported()) return
  const n = new Notification({ title: String(title).slice(0, 120), body: String(body || '').slice(0, 300), silent: true })
  if (open) { menuLive.add(n); n.on('click', () => { menuLive.delete(n); open() }); n.on('close', () => menuLive.delete(n)) }
  n.show()
}
// Settings › You › Menu Bar (System Tray on Windows and Linux): whether it can show on this computer
// (Linux: where the desktop has a tray), and when it's turned on or off there, looked at now rather
// than at the next look at /api/calls.
ipc.handle('bridge:menubar', async (e, o) => {
  if (!fromApp(e) || !menuBar) return null
  if (o?.look === true) floatLook?.()
  return menuBar.status()
})
// Screenshot, from the card: an area dragged out with macOS's own picker, the card gone by then and the
// main window left where it is, and the picture opened in Screenshot Studio. check: what's in the way
// first, or null: this copy's screen tools, or Screen Recording not allowed yet (allow: the card offers
// it).
async function shotCheck() {
  const c = await shotDesk?.can()
  if (!c?.can) return { why: c?.why || 'Bridge AI\'s screen tools aren\'t ready yet.', fix: c?.fix || 'Try again in a moment.' }
  return c.screen === 'ok' ? null : { allow: true }
}
async function shotTake() {
  const wrong = (r) => { if (IS_MAC) app.focus({ steal: true }); dialog.showMessageBox({ type: 'warning', message: 'Couldn\'t take the picture', detail: [r?.why, r?.fix].filter(Boolean).join(' '), buttons: ['OK'] }) }
  try {
    const r = await shotDesk.area()
    if (r?.none) return
    if (!r?.png) { wrong(r); return }
    const js = `window.dispatchEvent(new CustomEvent('bridge-tool', { detail: { id: 'screenshot', door: 'page', files: [new File([Uint8Array.from(atob('${r.png.toString('base64')}'), (c) => c.charCodeAt(0))], 'Screenshot.png', { type: 'image/png' })] } }))`
    if (await tellMain(js, true) === null) wrong({ why: `${APP_NAME}'s window isn't ready, so the picture couldn't be opened.`, fix: 'Try again in a moment.' })
  } catch (e) { wrong({ why: e?.message }) }
}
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
    const n = snapped(float, screen)
    if (n.x !== b.x || n.y !== b.y) float.setPosition(n.x, n.y)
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
// quiet: one made for it isn't shown.
async function mainReady({ quiet = false } = {}) {
  // (Its page only from the server the app proved it started: servergate.js.)
  if (BUNDLED && !(await proveServer())) return null
  if (!win || win.isDestroyed()) {
    await createWindow({ quiet })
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
// Capture on a call with no screen watched (callshot.js): one picture of the call's own window, for
// the window recording the meeting only, and only while the server says that meeting records with
// that call app (callLooks.recording, as for the words and faces it reads there; a browser only at
// the call's window its detection picked). app: the call app's name as the server has it. The
// picture goes back to that page; what was found and how it went is the page's line in the log.
// Only while the call app is on a call now, as the server hears it (serverSaid.calls; a meeting goes
// on recording after its call ends, and its call app keeps its other windows: chats); a browser's
// call by its window as the server picked it. One at a time: a click while one is being taken is
// told so (busy), not run beside it.
let callShot = null
let callShotBusy = false
ipc.handle('bridge:call-shot', async (e, o) => {
  if (!fromApp(e)) return null
  const name = typeof o?.app === 'string' && o.app.length < 40 ? o.app : null
  if (!IS_MAC) return { error: 'mac', why: 'Capture finds a call\'s window only on a Mac.' }
  if (!name || e.sender !== recorder) return { error: 'not-recording', why: 'This window isn\'t the one recording the meeting.' }
  const bundles = [...screenHelper.CALL_APPS].filter(([, n]) => n === name).map(([id]) => id)
  const browser = bundles.some(isBrowser)
  const window = browser && Number.isInteger(o?.window) ? o.window : null
  if (!bundles.length || !callLooks.recording(bundles, { window })) return browser && window == null ? { error: 'no-call-window', why: `Bridge AI hasn't found which ${name} window has the call yet.` } : { error: 'not-recording', why: `The meeting isn't recording with ${name} on it now.` }
  if (!browser && !serverSaid.calls.includes(name)) return { error: 'no-call', why: `${name} isn't on a call now.` }
  if (callShotBusy) return { error: 'busy', why: 'Capture is already taking a picture.' }
  callShotBusy = true
  try {
    callShot ||= callShotDesk.create({ helper: bridgeScreen })
    const r = await callShot.take({ app: name, bundles, window }).catch((x) => ({ error: 'failed', why: String(x?.message || x).slice(0, 200) }))
    return r.png ? { png: new Uint8Array(r.png), app: r.app, w: r.w, h: r.h } : r
  } finally { callShotBusy = false }
})
// Take notes for the call: the recording runs in the main window (it has the mic), shown or not.
// event: the calendar event picked on the card, with more than one on (else the main window's pick).
// resume: the meeting that stopped when Bridge AI closed, carried on instead (Resume recording on
// the card); fresh: a new meeting, picked over carrying that one on. capture: what the card's
// choice was, 'notes' (Notes and sound) or 'screen' (Notes, sound and screen: the screen picked as
// it starts).
ipc.handle('bridge:float-start', async (e, { app: callApp, event, resume, fresh, capture } = {}) => {
  if (!fromFloat(e) || typeof callApp !== 'string' || callApp.length > 60) return false
  const ev = event && typeof event === 'object' && typeof event.title === 'string' ? JSON.stringify(event) : null
  const more = (typeof resume === 'string' && /^[\w-]{1,80}$/.test(resume) ? `, resume: ${JSON.stringify(resume)}` : fresh === true ? ', fresh: true' : '') + (['notes', 'screen'].includes(capture) ? `, capture: ${JSON.stringify(capture)}` : '')
  await tellMain(`window.dispatchEvent(new CustomEvent('bridge-meeting-start', { detail: { app: ${JSON.stringify(callApp)}, event: ${ev && ev.length < 60_000 ? ev : 'null'}${more} } }))`, false)
  return true
})
// event: a calendar event's day and id, to open it in Today › Calendar with its prep. board: a
// meeting's live board, by its name (sent with the meeting, which an older app opens instead).
// machine: the agent is on another of your computers, answered in Needs You.
ipc.handle('bridge:float-open', async (e, { meeting, meetings, paneId, machine, event, board } = {}) => {
  if (!fromFloat(e)) return false
  if (typeof board === 'string' && board && board.length <= 120 && !/[\\/]/.test(board)) await tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-board', { detail: { id: ${JSON.stringify(board)} } }))`, true)
  else if (event && typeof event.date === 'string' && /^\d{4}-\d\d-\d\d$/.test(event.date) && typeof event.id === 'string' && event.id.length < 400) await tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-event', { detail: ${JSON.stringify({ date: event.date, id: event.id })} }))`, true)
  else if (meetings === true) await tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } }))`, true)
  else if (typeof meeting === 'string' && /^[\w-]{1,80}$/.test(meeting)) await tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id: ${JSON.stringify(meeting)} } }))`, true)
  else if (typeof paneId === 'string' && paneId.length < 200 && typeof machine === 'string' && /^[\w-]{1,80}$/.test(machine)) await tellMain(`window.dispatchEvent(new CustomEvent('bridge-needs-you', { detail: { paneId: ${JSON.stringify(paneId)}, machine: ${JSON.stringify(machine)} } }))`, true)
  else if (typeof paneId === 'string' && paneId.length < 200) await tellMain(`window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: ${JSON.stringify(paneId)}, view: 'chat' } }))`, true)
  return true
})
// Which window records: closing the main one mid-meeting hides it instead (recording), and the
// floating card's Watch screen goes to the one recording (recorder), whichever that is.
// With it, the meeting it records (its id): what the app then asks the server about (serverSaid).
ipc.handle('bridge:recording', (e, on, o) => {
  if (!fromApp(e)) return true
  if (on) { recorder = e.sender; recorderTitle = typeof o?.title === 'string' ? o.title.slice(0, 300) : ''; recorderMeeting = typeof o?.id === 'string' && o.id.length < 100 ? o.id : null; askServerCalls().catch(() => {}) } else if (recorder === e.sender) { recorder = null; recorderMeeting = null }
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
let systemGoingAt = 0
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
// A shutdown, restart or logout heard of (shuttingDown) that hasn't ended the app in a minute was
// called off (another app said no to it): the app carries on as before, and its run isn't ending.
const SYSTEM_MS = 60_000
function systemNow() {
  if (systemGoing && !quitting && Date.now() - systemGoingAt >= SYSTEM_MS) { systemGoing = false; if (endingAs?.by === 'system') notEnding() }
  return systemGoing
}
// ...or relaunching: a renderer or the graphics process going away then is part of it, not a crash
// (crashes.js settle). (An update's installer stops the app with a signal, which is a quit.)
function appEnding() { return quitting || relaunching || systemNow() }
// How this run ends, once it does (crashes.js ending), for a crash report from now and the next
// start's: quit or relaunch, and who started it (you: the app's own Quit; permissions: Restart
// Bridge AI, to finish or apply; device: another of your devices; update: its installer; system: the
// computer shutting down, restarting or logging out; os: the system or another program asking it to
// quit, as System Settings' Quit & Reopen, the Dock's Quit or a signal do).
let endingAs = null
function endAs(how, by) { if (endingAs) return; endingAs = { how, by }; crashes.ending(DATA, how, by) }
function quitAs(by) { endAs('quit', by); app.quit() }
// Not ending after all: written down so (ended: null), so the next start doesn't take a crash of
// the app for a quit.
function notEnding() { endingAs = null; crashes.ending(DATA, null) }
// A quit that didn't happen: a window kept its page (Studio, Whiteboard or Files with unsaved
// changes say no to leaving, and Electron then calls the whole quit off: will-prevent-unload), or
// the app still running a while after (QUIT_MS) without having closed its windows (will-quit). The
// app carries on as before: not quitting or relaunching, its next quit told to your devices again.
const QUIT_MS = 15_000
let quitWatch = null
function quitCalledOff() {
  clearTimeout(quitWatch)
  if (!quitting) return
  quitting = false
  quitTold = false
  quitSure = false
  relaunching = false
  notEnding()
  // (Restart, or Quit and Stop Agents, had stopped its server already: there again.)
  if (stoppingServer) { stoppingServer = false; connect().catch(() => {}) }
}
// A meeting one of the app's windows records ends as it quits: asked first (meetHold), but not as an
// update goes in, the computer shuts down or the app restarts (each asked already, or can't be).
let quitSure = false
app.on('before-quit', (e) => {
  if (!quitting && !quitSure && recordingHere() && !relaunching && !systemNow() && !updateInProgress()) {
    e.preventDefault()
    const by = endingAs?.by || 'os'
    meetHold.first('quit', () => { quitSure = true; quitAs(by) }).then((r) => { if (r !== true) notEnding() }, () => {})
    return
  }
  quitting = true
  endAs('quit', updateInProgress() ? 'update' : systemNow() ? 'system' : 'os')
  clearTimeout(quitWatch)
  quitWatch = setTimeout(quitCalledOff, QUIT_MS)
  quitWatch.unref?.()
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
// The graphics process went away (Chromium starts it again): written down, to offer a report, once
// it's settled and wasn't part of the app ending (noteSettled).
let gpuGone = 0 // times in this run
app.on('child-process-gone', (_e, d) => {
  if (d?.type === 'GPU' && d.reason !== 'clean-exit') gpuGone++
  const c = crashes.fromChildGone(d)
  if (c) noteSettled(c, d)
})
// What the app knew as it went, for a crash report, as codes (shared/crashcontext.js lists them).
let gpuDevice = null // the graphics chip in use: { vendorId, deviceId } (app.getGPUInfo, as it starts)
let permsFlow = null // what was last asked of macOS: { kind, step, at } (permsAt)
const permsAt = (kind, step) => { if (kind) permsFlow = { kind, step, at: Date.now() } }
const gpuFeatures = () => { try { return app.getGPUFeatureStatus() } catch { return null } }
function crashContext() {
  const now = Date.now()
  const wins = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed())
  return {
    ending: endingAs,
    started: startedAs.started,
    up: (now - STARTED_AT) / 1000,
    starts: startedAs.at.filter((t) => now - t < 10 * 60_000).length,
    features: gpuFeatures(),
    device: gpuDevice,
    gone: gpuGone,
    window: wins.length ? { visible: wins.some((w) => w.isVisible()), focused: !!BrowserWindow.getFocusedWindow() } : null,
    permissions: permsFlow && now - permsFlow.at < 10 * 60_000 ? { kind: permsFlow.kind, step: permsFlow.step, ago: (now - permsFlow.at) / 1000 } : null,
  }
}
// Whether the app's own window in front draws a frame within a few seconds (its compositor, which the
// graphics process runs, is back): null with none in front, or the screen locked or asleep.
function drewNow(ms = 4000) {
  const w = BrowserWindow.getFocusedWindow()
  if (!w || w.isDestroyed() || !w.isVisible() || screenAway.now || pages.of(w.webContents.getURL())?.kind !== 'own') return Promise.resolve(null)
  const drew = w.webContents.executeJavaScript('new Promise((r) => requestAnimationFrame(() => r(true)))').then((v) => v === true, () => null)
  return Promise.race([drew, new Promise((r) => setTimeout(() => r(false), ms))])
}
// A renderer or the graphics process went away: written down at once, as settling, so it isn't lost
// if the app goes too (a graphics process that can't stay up takes the app with it); then, after a
// few seconds, made sure of, with whether it came back, or taken back when the app was ending
// (crashes.js settle, drop). Came back: for the graphics process, the window in front drew again;
// for a window's renderer (wc), its own page loaded again. Its graphics features as they are by
// then: after three in a few minutes Chromium carries on without the GPU (software), and they say so.
let settlingN = 0
let leftOverDone = Promise.resolve()
async function noteSettled(c, d, wc = null) {
  if (appEnding()) return
  const at = Date.now()
  const id = `${at.toString(36)}-${++settlingN}`
  const opts = { base: URL_BASE, data: DATA, version: app.getVersion(), fetch }
  const context = { ...crashContext(), exit: crashes.exitOf(d?.exitCode) }
  await crashes.note({ ...c, id, context, settling: true }, opts).catch(() => {})
  const s = await crashes.settle({ closing: appEnding, loaded: wc ? () => loadedSince(wc, at) : undefined, drew: c.kind === 'gpu' ? () => drewNow() : undefined })
  if (!s) return crashes.drop(id, opts).catch(() => {})
  crashes.note({ ...c, id, context: { ...context, features: gpuFeatures() || context.features, recovered: s.recovered } }, opts).catch(() => {})
}
// Each page's last load since: finished (true), failed (false), or none (null).
const loads = new WeakMap()
const loadedSince = (wc, at) => { const l = loads.get(wc); return l && l.at > at ? l.ok : null }
app.on('web-contents-created', (_e, wc) => {
  wc.on('did-finish-load', () => { loads.set(wc, { at: Date.now(), ok: true }) })
  wc.on('did-fail-load', (_e2, code, _d, _u, main) => { if (main && code !== -3) loads.set(wc, { at: Date.now(), ok: false }) })
  // (A page saying no to leaving while the app quits calls the quit off: quitCalledOff.)
  wc.on('will-prevent-unload', () => { if (quitting) setImmediate(quitCalledOff) })
})
// Opened again while it's running (the Start menu, a shortcut, the taskbar, the app's own icon): its
// window in front, or a new one if it was closed (Windows and Linux keep the app running in the
// system tray then, and opening it again showed nothing at all).
// (Before the app has made its first window as it starts: the window saying it's starting. Not while
// it quits: Quit and Stop Agents would start the server again.)
let mainMade = false
app.on('second-instance', () => { if (quitting) return; if (mainMade) showMain(); else if (app.isReady()) showOpening() })

// As it starts, the app's own copy is checked (checkRoot) before any window of its own opens: on a
// Windows PC whose antivirus looks at each of its files the first time, that can take a while after
// the installer's window has gone, and with nothing on the screen people took it for a crash. If it
// takes more than a moment, a small window says Bridge AI is starting, until the main window shows
// (or is closed, or couldn't be made, or half a minute after it was made, whichever is first).
// Its page is the app's own words and logo, both built into the app (splash.js), and nothing else:
// no script, no preload, no frame may go anywhere, a profile of its own in memory (none of the app's,
// nothing from disk), and a policy that lets the page load nothing.
let opening = null
let openingTimer = null
let openingEnd = null
function showOpening() {
  if (mainMade) return
  if (opening && !opening.isDestroyed()) { opening.show(); opening.focus(); return }
  opening = new BrowserWindow({
    ...onScreen({ width: 380, height: 240 }), frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    title: 'Bridge AI', show: false, backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f1115' : '#eef0f3',
    webPreferences: { partition: 'bridge-opening', sandbox: true, contextIsolation: true, javascript: false, spellcheck: false, v8CacheOptions: 'none' },
  })
  opening.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  opening.webContents.on('will-navigate', (e) => e.preventDefault())
  opening.webContents.on('will-frame-navigate', (e) => e.preventDefault())
  opening.once('ready-to-show', () => opening?.show())
  opening.on('closed', () => { opening = null })
  opening.loadURL(splash(STARTING)).catch(() => {})
}
// The main window as the app starts, not made at all: the window saying it's starting goes, and
// you're told why. Made, but its page didn't load: it shows when it does, or says why itself.
function openFailed(e) {
  if (win && !win.isDestroyed()) { console.warn(`The window's page: ${e?.message || e}`); return }
  closeOpening()
  desktopLog(`Bridge AI's window didn't open: ${e?.message || e}`)
  dialog.showErrorBox('Bridge AI couldn\'t open its window', 'Open Bridge AI again. If this keeps happening, install it again from boldbridge.ai.') // (why, in its own words, is in the log)
  startFailed('fail.start.window', String(e?.message || e))
}
function closeOpening() {
  clearTimeout(openingTimer)
  clearTimeout(openingEnd)
  if (opening && !opening.isDestroyed()) opening.destroy()
  opening = null
}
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
app.on('activate', () => { forward(); if (!mainMade) showOpening(); else if (!win || win.isDestroyed()) createWindow(); else { onscreen.keep(win, screen); win.show() } })
app.on('window-all-closed', () => { win = null })
app.on('will-quit', () => { clearTimeout(quitWatch); talkKey?.stop(); globalShortcut.unregisterAll(); floatShare.stop(); menuBar?.stop(); card?.stop(); bridgeScreen.stop() })

// The computer is shutting down or restarting: the server keeps the open agents, and which were in
// the middle of something, to reopen afterwards, before their terminals end (Windows warns Bridge
// AI's background processes of nothing; on a Mac this is earlier than they hear).
// Its run is ending then (as macOS's quit that follows says; Windows sends none): written down at
// once, and let go if the app is still running a minute later (systemNow).
function shuttingDown() {
  systemGoing = true
  systemGoingAt = Date.now()
  endAs('quit', 'system')
  setTimeout(() => { if (!systemNow() && win && !win.isDestroyed() && mainPage && mainPage !== 'app') connect().catch(() => {}) }, SYSTEM_MS + 1000).unref?.()
  fetch(`${URL_BASE}/api/system/stopping`, { method: 'POST', signal: AbortSignal.timeout(2000) }).catch(() => {})
}

app.whenReady().then(async () => {
  if (BUNDLED) { session.defaultSession.clearCache().catch(() => {}); session.defaultSession.clearCodeCaches({}).catch(() => {}) }
  powerMonitor.on('shutdown', shuttingDown) // macOS, Linux
  // The graphics chip in use, for a crash report: its vendor and device ids only.
  Promise.resolve().then(() => app.getGPUInfo('basic')).then((i) => {
    const g = Array.isArray(i?.gpuDevice) ? i.gpuDevice.find((x) => x?.active) || i.gpuDevice[0] : null
    if (g) gpuDevice = { vendorId: g.vendorId, deviceId: g.deviceId }
  }).catch(() => {})
  // Voice notes need the mic; allow it for the app's own page only, asked by the page itself and not
  // by a frame in it (a project's app in Preview, another device's agent) nor a window showing another
  // device (senders.js permits). Copying works in those too. Reading the clipboard too, for Paste and
  // Paste Special in Studio's menus (⌘V works without it): what's read stays in the page, on this
  // computer.
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, d = {}) => {
    cb(pages.permits(perm, { url: d.requestingUrl || wc.getURL(), mainFrame: d.isMainFrame !== false, mediaTypes: Array.isArray(d.mediaTypes) ? d.mediaTypes : null }))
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
  openingTimer = setTimeout(showOpening, 1500)
  if (!BUNDLED) await letInWindows() // (built: as its server proves itself, gate)
  // The app's page has no service worker (src/pwa.js: that's for a phone or a browser): any one an
  // older version left in the app's windows goes, so nothing answers for the server but the server.
  await session.defaultSession.clearStorageData({ storages: ['serviceworkers'] }).catch(() => {})
  // The app's own copy checked before any window opens (checkRoot): its keys and a server only after.
  // (Checked later, once the window is loading, a service worker in it never started.) Only the
  // window saying it's starting may show meanwhile, if this takes a while: showOpening.
  // A crash still settling from the last run, kept or let go (crashes.js leftOver): kept when that run
  // ended without a word. Before the app starts a server, which waits for it (startServer).
  leftOverDone = crashes.leftOver(typeof startedAs.started !== 'object', { base: URL_BASE, data: DATA, fetch }).catch(() => null)
  await checkRoot()
  windowsSendSecret()
  createWindow().catch(openFailed)
  mainMade = true
  // (The window saying it's starting covers the check alone: once the main window is made, it says so.
  // At most half a minute more, should that window never show.)
  clearTimeout(openingTimer)
  if (opening) openingEnd = setTimeout(closeOpening, 30_000)
  // Remote Screen and Preview's windows: the capture page, the badge, a project's app drawn off screen.
  try { remoteShared = await rootImport(path.join('shared', 'remote.js')) } catch (e) { console.error('remote:', e.message) }
  // Reopened from a device (Screen Recording takes effect once the app reopens): the app only, as
  // macOS's own Quit & Reopen does; the server goes on, and so does the device's session there.
  // Allow Screen Recording from a device: its page of System Settings here, with the tile.
  remote = remoteDesk.create({
    BrowserWindow, desktopCapturer, screen, systemPreferences, session, nativeTheme, URL_BASE, preload: path.join(__dirname, 'preload.js'), fetch, keyFor: (c, os) => remoteShared?.keyFor(c, os) ?? null, sizes: viewSizes,
    // On a Mac the screen is taken by Bridge AI's own tool (bridgecapture), never Chromium's in this app.
    helper: IS_MAC ? bridgeScreen : null, ipc,
    // (Watch a screen on macOS 14, which has no picker of macOS's own: the main screen, from the
    // window recording a meeting, while it records.)
    mayStream: (wc, o) => IS_MAC && wc === recorder && recordingConfirmed() && /^screen:\d+$/.test(String(o.id)) && Number(o.fps || 0) <= 15,
    restart: () => { relaunchApp('device'); app.quit() },
    allowScreen: () => { perms.ask('screen').catch(() => {}) },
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
  // A screen added, taken away or changed (its size, its scaling, the taskbar moved): every window
  // made whole on a screen again (onscreen.js), but the companion (which covers a whole screen on
  // purpose, remote.js) and pages drawn off screen. The floating card, and Talk's, may sit its see-through
  // margin past the edge, as it does when put against one.
  // Remote Screen's own windows are left where it put them (the badge's place is told to the server,
  // which refuses an agent's click there, and Windows doesn't say when a window is moved for it), but
  // for a screen in a window of its own, which is yours to move.
  onscreen.watch(screen, () => BrowserWindow.getAllWindows()
    .filter((w) => !w.isDestroyed() && w !== card?.window() && !w.webContents.isOffscreen?.() && !remote?.companions?.().includes(w) && !(remote?.windows?.().includes(w) && !remote?.isView?.(w)))
    .map((w) => (w === float || talkCard?.owns(w.webContents) ? { win: w, slack: Math.round(12 * zoomOf(w)) } : w)))
  // Screenshot Studio's captures (screenshot.js): Bridge AI's own tools' pictures on a Mac, for the app's
  // own page only, in a window that has Screenshot Studio (the main window, or this computer in a
  // window of its own: not the floating card, an agent popped out, Remote Screen's or dictation's
  // windows); macOS asked about Screen Recording the first time someone captures, never before.
  shotDesk = screenshotDesk.create({
    helper: IS_MAC ? bridgeScreen : null, ipc, BrowserWindow, globalShortcut, screen, nativeTheme, URL_BASE, preload: path.join(__dirname, 'preload.js'),
    allowScreen: () => perms.ask('screen').catch(() => null), allowControl: () => perms.ask('accessibility').catch(() => null),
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
    kindOf: (w) => (w === win ? 'main' : [...pops.values()].includes(w) ? 'agent' : [...machineWins.values()].includes(w) ? 'computer' : w === float || w === card?.window() ? 'card' : w === tile?.win ? 'tile' : null),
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
    dictation.start({ electron: parts, ROOT, importShared: BUNDLED ? rootImport : null, DATA, URL_BASE, preload: path.join(__dirname, 'preload.js'), isOurs: ours, askAccess: showTile, trusted: fromApp, pageOf: pages.of, sentFrom: pages.from, perms, onStatus, screen: IS_MAC ? bridgeScreen : null, tool: screenTool, log: desktopLog, leaving: appEnding })
      .then((k) => { dictKey = k })
      .catch((e) => console.error('dictation:', e.message))
    startTalkKey()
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
  // What Bridge AI itself is allowed (owngrants.js): looked at now, every 15 seconds and whenever you
  // come back to a window; each change said in the log. Nothing is ever turned off.
  lookAtGrants({ full: true })
  setInterval(() => lookAtGrants(), 15000)
  app.on('browser-window-focus', () => lookAtGrants({ full: true }))
})
