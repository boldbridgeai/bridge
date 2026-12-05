// Ask From Any App in a real desktop app, for ask-window.mjs: desktop/askapp.js itself, started as
// desktop/main.js starts it (its preload, its page at the kit's address), with the Mac's helper
// stood in for (BRIDGE_KEYS: test/stand-ins/bridgekeys.cjs, which presses the key in "TextEdit").
// Kept out of the way of whoever is at the computer: its windows can't be seen, clicks go through
// them and they never take the keyboard (focus is noted, not done); nothing global is registered
// (Esc included), the clipboard isn't touched, no app is brought to the front, nothing is asked of
// macOS, and no picture of the screen is taken (each noted in globalThis.did instead).
// KIT_URL, KIT_DATA: the kit; KIT_WINDOW: its window secret (startKit window: true), which its
// requests carry as the app's own window's do (the tests' form of it, test.<secret>: harness asWindow).
const path = require('node:path')
const electron = require('electron')
const { app, BrowserWindow, ipcMain, screen, session } = electron
const desktop = path.join(__dirname, '..', '..', 'desktop')
const apiToken = require(path.join(desktop, 'apitoken.js'))
const askApp = require(path.join(desktop, 'askapp.js'))
const URL_BASE = process.env.KIT_URL
app.setPath('userData', path.join(process.env.KIT_DATA, 'ask-window'))
globalThis.did = { focus: 0, steal: 0, shortcuts: [], copied: [], brought: [], opened: [], tiles: [], sources: 0 }
globalThis.allow = { ax: false, screen: 'denied' }
// Its windows, as askapp.js makes them, but unseen and never taking the keyboard.
class Quiet extends BrowserWindow {
  constructor(o) { super(o); this.setOpacity(0); globalThis.askWin = this }
  focus() { globalThis.did.focus++ }
  setIgnoreMouseEvents(on, o) { this.through = [on, !!o?.forward]; super.setIgnoreMouseEvents(true) }
}
const parts = {
  app: { focus: () => { globalThis.did.steal++ } },
  BrowserWindow: Quiet,
  globalShortcut: { register: (a) => { globalThis.did.shortcuts.push(a); return true }, unregister: () => {} },
  screen,
  ipcMain,
  clipboard: { writeText: (t) => globalThis.did.copied.push(t), readText: () => '' },
  systemPreferences: { isTrustedAccessibilityClient: () => globalThis.allow.ax, getMediaAccessStatus: () => globalThis.allow.screen },
  shell: { openExternal: async (u) => { globalThis.did.opened.push(u) } },
  desktopCapturer: { getSources: async () => { globalThis.did.sources++; return [{ id: 'window:65711:0', thumbnail: electron.nativeImage.createFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==') }] } },
}
app.whenReady().then(async () => {
  const token = apiToken.read(process.env.KIT_DATA)
  await apiToken.letIn(session.defaultSession, { port: new URL(URL_BASE).port, token })
  const mine = { 'x-bridge-window': `test.${process.env.KIT_WINDOW}` }
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: [`${URL_BASE}/api/*`] }, (d, cb) => cb({ requestHeaders: { ...d.requestHeaders, ...mine } }))
  globalThis.ask = await askApp.start({
    electron: parts, ROOT: path.join(__dirname, '..', '..'), DATA: process.env.KIT_DATA, URL_BASE, preload: path.join(desktop, 'preload.js'),
    trusted: () => true, askAccess: (p) => globalThis.did.tiles.push(p), openAgent: (p) => { globalThis.did.agent = p },
    openApp: async (b) => { globalThis.did.brought.push(b) },
    api: (p, o = {}) => fetch(`${URL_BASE}/api${p}`, { ...o, headers: { ...(o.headers || {}), authorization: `Bearer ${token}`, ...mine } }),
    poll: 500,
  })
})
app.on('window-all-closed', () => {})
