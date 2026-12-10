// The desktop app's menu bar (desktop/menubar.js), for menu-bar.mjs: made and told as desktop/main.js
// makes and tells it, in real Electron (its Menu and nativeImage), with a stand-in for Electron's
// Tray, so nothing ever shows in the menu bar or the system tray of the computer the test runs on.
// Its page is the kit's own in a main window that's never shown, which its items tell what to do
// (as main.js tellMain does). Several at once, each as a kind of computer would have it
// (globalThis.make: a Mac, Windows, Linux with or without a tray).
const path = require('node:path')
const { EventEmitter } = require('node:events')
const { pathToFileURL } = require('node:url')
const { app, BrowserWindow, Menu, nativeImage, ipcMain, session } = require('electron')

const ROOT = path.join(__dirname, '..', '..')
const desktop = path.join(ROOT, 'desktop')
const apiToken = require(path.join(desktop, 'apitoken.js'))
const { place } = require(path.join(desktop, 'floatshare.js'))
const URL_BASE = process.env.KIT_URL
const KEY = apiToken.read(process.env.KIT_DATA)
const preload = path.join(desktop, 'preload.js')

// The timers menubar.js starts that go again and again, while they run (by where they were made).
globalThis.repeating = new Set()
const setI = global.setInterval
const clearI = global.clearInterval
global.setInterval = function (fn, ms, ...a) { const t = setI(fn, ms, ...a); if (/menubar\.js/.test(new Error().stack || '')) globalThis.repeating.add(t); return t }
global.clearInterval = function (t) { globalThis.repeating.delete(t); return clearI(t) }
const menubar = require(path.join(desktop, 'menubar.js'))

// Electron's Tray, as far as menubar.js uses it: what it was given, and its clicks.
class StandInTray extends EventEmitter {
  constructor(image) { super(); this.image = image; this.title = ''; this.tip = ''; this.menu = null; this.menus = 0; this.titles = 0; this.popped = 0; this.destroyed = false }
  setImage(i) { this.image = i }
  setTitle(t) { this.title = t; this.titles++ }
  setToolTip(t) { this.tip = t }
  setContextMenu(m) { this.menu = m; this.menus++ }
  popUpContextMenu() { this.popped++ }
  destroy() { this.destroyed = true }
}

// What the menu asked of the server ([method, path, body]); /needs-you can be given instead
// (needsFixture: an answer, or 'fail').
globalThis.asked = []
globalThis.needsFixture = null
const api = async (p, { method = 'GET', body } = {}) => {
  globalThis.asked.push([method, p, body ?? null])
  if (p === '/needs-you' && globalThis.needsFixture) {
    if (globalThis.needsFixture === 'fail') throw new Error('The server stopped')
    return globalThis.needsFixture
  }
  const r = await fetch(`${URL_BASE}/api${p}`, { method, headers: { authorization: `Bearer ${KEY}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`)
  return j
}
// What the main window was told, and whether it was to be shown; serverGone: as main.js's tellMain
// when the server hasn't proved itself (null). closed: the main window closed, so the next thing
// told opens one first (opened), as main.js mainReady does.
globalThis.told = []
globalThis.serverGone = false
globalThis.closed = null
const tellMain = async (js, show) => {
  globalThis.told.push({ js, show })
  if (globalThis.serverGone) return null
  if (globalThis.closed) { const o = globalThis.closed; globalThis.closed = null; await opened(o) }
  return (globalThis.openedWin || globalThis.mainWin).webContents.executeJavaScript(js).catch(() => {})
}
// A main window opened again (main.js mainReady: made, loaded, the same wait, then told), slow to
// draw: its language's words (Spanish) held back for holdMs, as a slow computer's are. Its own
// storage and session, so the window the rest uses keeps its own; its microphone a made-up one
// (menubar-opened.cjs), and a real one refused before any is asked for.
async function opened({ holdMs = 0 } = {}) {
  const ses = session.fromPartition(`opened-${Date.now()}`)
  await apiToken.letIn(ses, { port: new URL(URL_BASE).port, token: KEY })
  ses.setPermissionRequestHandler((_wc, perm, ok) => ok(perm !== 'media'))
  ses.setPermissionCheckHandler((_wc, perm) => perm !== 'media')
  ses.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'menubar-opened.cjs') })
  ses.webRequest.onBeforeRequest((d, go) => { if (/\/assets\/es-[^/]*\.js$/.test(d.url)) setTimeout(() => go({}), holdMs); else go({}) })
  globalThis.openedWin = new BrowserWindow({ width: 1200, height: 800, show: false, webPreferences: { preload, contextIsolation: true, sandbox: true, backgroundThrottling: false, session: ses } })
  await globalThis.openedWin.loadURL(URL_BASE)
  await new Promise((r) => setTimeout(r, 1500)) // (main.js: "the page sets itself up")
}
// Its questions and what went wrong, and the answers given (the next of answers, else its Cancel).
globalThis.dialogs = []
globalThis.answers = []
const ask = async (o) => { globalThis.dialogs.push(o); return { response: globalThis.answers.length ? globalThis.answers.shift() : (o.cancelId ?? 0) } }
globalThis.links = []
globalThis.did = []
let focus = null

globalThis.bars = {}
// One menu bar, as on a kind of computer: platform, and on Linux whether the desktop has a tray.
globalThis.make = (id, { platform = 'darwin', host = true } = {}) => {
  const trays = []
  const b = menubar.create({
    Tray: class extends StandInTray { constructor(i) { super(i); trays.push(this) } },
    Menu, nativeImage, platform, appName: 'Bridge AI', api, tellMain, ask,
    openLink: (u) => globalThis.links.push(u),
    quiet: (i) => !!focus?.isQuiet(i),
    showCard: (f) => globalThis.did.push(['showCard', f]),
    showApp: () => globalThis.did.push(['showApp']),
    quit: () => globalThis.did.push(['quit']),
    settingsAt: () => 'Settings › You',
    trayHost: () => host,
  })
  globalThis.bars[id] = { b, trays, mac: platform === 'darwin' }
  return true
}
// Told what /api/calls says, as main.js's placeFloat tells it (floatshare.js place: where the
// meeting goes); or a made-up one (c), and where it goes (o).
globalThis.look = async (id) => {
  const c = await api('/calls')
  const bar = globalThis.bars[id]
  const p = place(c, { mac: bar.mac })
  bar.b.calls(c, { bar: p.bar, instead: p.instead, forShare: p.moved })
  return c
}
globalThis.feed = (id, c, o = {}) => { globalThis.bars[id].b.calls(c, o); return true }
// The tray there now (the last made, unless it's gone), and its menu's items as Electron has them.
globalThis.trayOf = (id) => globalThis.bars[id].trays.filter((t) => !t.destroyed).pop() || null
globalThis.itemsOf = (id) => {
  const t = globalThis.trayOf(id)
  return t?.menu ? t.menu.items.map((i) => ({ type: i.type, label: i.label, enabled: i.enabled })) : null
}
// An item picked, by its label (or the start of it); false when there's none.
globalThis.pick = (id, label) => {
  const items = globalThis.trayOf(id)?.menu?.items || []
  const it = items.find((i) => i.label === label) || items.find((i) => i.label.startsWith(label))
  if (!it) return false
  it.click()
  return true
}

app.on('window-all-closed', () => {})
app.whenReady().then(async () => {
  await apiToken.letIn(session.defaultSession, { port: new URL(URL_BASE).port, token: KEY })
  focus = await import(pathToFileURL(path.join(ROOT, 'shared', 'focus.js')).href)
  // Never shown, as when you've closed it: its page still does what it's told.
  globalThis.mainWin = new BrowserWindow({ width: 1200, height: 800, show: false, webPreferences: { preload, contextIsolation: true, sandbox: true, backgroundThrottling: false } })
  globalThis.mainWin.loadURL(URL_BASE)
  // Settings › You › Menu Bar asks whether it can show here, and says when it's turned on or off.
  globalThis.looks = 0
  ipcMain.handle('bridge:menubar', async (_e, o) => {
    const bar = globalThis.bars.mac
    if (!bar) return null
    if (o?.look === true) { globalThis.looks++; await globalThis.look('mac').catch(() => {}) }
    return bar.b.status()
  })
  // The page says when it's recording (as main.js hears it): when it's let go of the last one.
  // pageRecorded: each meeting it said it was recording, by id.
  globalThis.pageRecording = false
  globalThis.pageRecorded = []
  ipcMain.handle('bridge:recording', (_e, on, o) => { globalThis.pageRecording = !!on; if (on && o?.id && globalThis.pageRecorded.at(-1) !== o.id) globalThis.pageRecorded.push(o.id); return true })
  globalThis.ready = true
})
