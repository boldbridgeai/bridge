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
const fs = require('node:fs')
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
const AppWindow = new Proxy(BrowserWindow, { construct: (T, args) => new Proxy(new T(...args), { get: (t, k) => (k in t ? (typeof t[k] === 'function' ? t[k].bind(t) : t[k]) : any(`win.${String(k)}`)) }) })
const electron = standIn('electron', { app, BrowserWindow: AppWindow, powerMonitor })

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
const load = Module._load
Module._load = function (req, ...rest) {
  if (req === 'electron') return electron
  if (req === 'child_process' || req === 'node:child_process') return childProcess
  return load.call(this, req, ...rest)
}
globalThis.fetch = async (u) => { throw new Error(`no requests here (${String(u).slice(0, 80)})`) }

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
