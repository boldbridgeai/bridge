// The desktop app itself (desktop/main.js from this checkout) for scripts/realcard.mjs, on one of
// GitHub's own Macs: its real icon in the menu bar, its real windows, shown. Only this is stood in for:
//   - what needs you, what's at work and the calendar: made up (the script's REALCARD_ANSWERS), for the
//     menu bar and for the card's page (realcard-page.cjs), at no cost in time;
//   - a screenshot's permission and the drag of macOS's own picker (globalThis.shooting): the picture is
//     macOS's own, of the part of the real screen the script says, taken when the picker would have opened;
//   - how much memory the computer has: a GitHub Mac has 7 GB, where the card's window isn't kept ready;
//   - being left out of pictures of the screen, so the card is in this run's own.
// What happened, and when (globalThis.seen), is kept for the script to ask. It opens windows and goes in
// the menu bar, so it never runs on a computer someone uses.
const { EventEmitter } = require('node:events')
const { execFile } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { app, Tray, ipcMain, session } = require('electron')

if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') { console.error("realcard-app.cjs runs only on GitHub's own Macs"); process.exit(2) }

const desktop = path.join(__dirname, '..', '..', 'desktop')
const answers = JSON.parse(fs.readFileSync(process.env.REALCARD_ANSWERS, 'utf8'))
const seen = (globalThis.seen = { startedAt: Date.now(), tray: null, clicked: 0, entered: 0, painted: 0, shown: 0, menus: [], shots: [] })
globalThis.shooting = null // { x, y, width, height, to }: the part of the screen a screenshot is of, and where a copy goes

os.totalmem = () => 16 * 2 ** 30

// The app's own icon, and what reaches it, before the app hears it.
const on = EventEmitter.prototype.on
EventEmitter.prototype.on = function (...a) {
  if (this instanceof Tray && seen.tray !== this) {
    seen.tray = this
    on.call(this, 'click', () => { seen.clicked = Date.now() })
    on.call(this, 'mouse-enter', () => { seen.entered = Date.now() })
    const pop = this.popUpContextMenu
    this.popUpContextMenu = (m, ...r) => { seen.menus.push({ at: Date.now(), labels: m?.items.map((i) => i.label).filter(Boolean) || [] }); return pop.call(this, m, ...r) }
  }
  return on.apply(this, a)
}
// The card is let be seen once its page is painted (desktop/card.js drawn): no other window of the app's does so.
app.on('browser-window-created', (_e, w) => {
  const { setOpacity } = w
  w.setOpacity = (v) => { setOpacity.call(w, v); if (v === 1) seen.painted = Date.now(); else seen.shown = Date.now() }
  w.createdAt = Date.now()
  // Asked to be left out of pictures of the screen while it can't tell whether you share it (no helper
  // here): not here, so it's in this run's pictures, and one it takes is without it only as it steps aside.
  if (w.setContentProtection) w.setContentProtection = (v) => { w.leftOut = !!v }
})

const pathOf = (u) => { try { const x = new URL(String(u?.url || u)); return x.port === process.env.BRIDGE_PORT ? x.pathname.replace(/^\/api/, '') : null } catch { return null } }
const real = globalThis.fetch
globalThis.fetch = (u, o = {}) => {
  const p = pathOf(u)
  return (o.method || 'GET') === 'GET' && p && Object.hasOwn(answers, p) ? Promise.resolve(new Response(JSON.stringify(answers[p]), { headers: { 'content-type': 'application/json' } })) : real(u, o)
}
ipcMain.on('realcard:answers', (e) => { e.returnValue = answers })
app.whenReady().then(() => { session.defaultSession.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'realcard-page.cjs') }) })

// What the app makes its small windows over other apps with, for the script to make some the same way.
globalThis.own = { ...require(path.join(desktop, 'overapps.js')), ...require(path.join(desktop, 'floatfit.js')) }

const helperDesk = require(path.join(desktop, 'screenhelper.js'))
const create = helperDesk.create
helperDesk.create = (o) => {
  const h = create(o)
  const { state, allowed, run } = h
  h.state = () => (globalThis.shooting ? { ready: true, error: null } : state())
  h.allowed = (kinds) => (globalThis.shooting ? Promise.resolve({ helper: false, own: true, any: true }) : allowed(kinds))
  h.run = (tool, args, opts) => {
    const s = globalThis.shooting
    if (!s || tool !== 'screencapture') return run(tool, args, opts)
    const file = args.at(-1), at = Date.now()
    return new Promise((done) => execFile('/usr/sbin/screencapture', ['-x', '-R', [s.x, s.y, s.width, s.height].join(','), file], { timeout: 20_000 }, (e) => {
      try { fs.copyFileSync(file, s.to) } catch { /* said by the script */ }
      seen.shots.push({ at, args: args.slice(0, -1), error: e?.message || null })
      done({ code: e ? 1 : 0, signal: null, stdout: '', stderr: '', error: null })
    }))
  }
  return h
}

app.setVersion?.(require(path.join(desktop, 'package.json')).version)
require(path.join(desktop, 'main.js'))
