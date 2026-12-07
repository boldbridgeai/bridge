// Screenshot Studio's captures, the app's part (src/components/tools/ScreenshotStudio.jsx): on a Mac,
// an area you drag out (macOS's own picker, screencapture -i, as Capture Text's), a whole screen, a
// window (even with others over it, and without its shadow: bridgecapture shot), or a whole scrolling
// page, as pictures of its window taken while it scrolls, which the page joins into one
// (shotkit.js). Each is taken by Bridge AI Screen, the helper app that alone holds Screen Recording
// (screenhelper.js), as Remote Screen's and @screen's pictures are: never as Bridge AI itself, which
// agents run as. What's taken goes to the page that asked and nowhere else; nothing is kept here.
//
// Who: the app's own page only (main.js's ipc takes nothing from anything else), so a person at this
// computer. Never the server (its pipe never runs bridgecapture: screenhelper.js relayAllows), an
// agent, or another device: a phone's Screenshot Studio says to capture on the computer.
// Screen Recording: macOS is asked about it for Bridge AI Screen the first time someone captures in
// this run, never as the app starts (can() only looks); still not allowed, the page says so, with
// System Settings (allow).
// Bridge AI's own windows stay out of what's taken: the window asking is hidden while an area, a
// screen or a scrolling page is taken (a window is taken by itself, so nothing over it shows), and
// shown again after.
// A scrolling page: the window picked, its picture taken again and again (frame) while it scrolls. It's
// scrolled for you where Bridge AI Screen may press keys (Accessibility): bridgekeys control, only the
// wheel, only over that window, stopped for good the moment you move the mouse or press a key (you
// scroll it then). Without Accessibility, you scroll it. A small bar over everything (?shot=bar) says
// how far it's got, with Stop; Esc stops it too.
//
// create({ helper, platform, ipc, BrowserWindow, globalShortcut, screen, nativeTheme, URL_BASE,
// preload, allowScreen, allowControl, tmpdir, fs, wait }): helper is Bridge AI Screen
// (screenhelper.js; null where there's none); allowScreen / allowControl: System Settings at Screen
// Recording / Accessibility, with the tile (main.js askFor). Everything it uses comes in, so the tests
// can stand in for Electron and the helper.
const nodeFs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

// The most a scrolling capture takes, and how long a picture may take.
const FRAMES_MAX = 80
const SHOT_MS = 15_000
const PICKER_MS = 5 * 60_000
const LIST_MS = 8000
// A screen's picture waits this long after the window asking hides (macOS draws it away first).
const HIDE_MS = 250
// Someone moving the mouse stops Bridge AI's scrolling, once this long has gone since it began.
const SETTLE_MS = 1500
// A scrolling capture ends by itself after this long, or when the page running it goes, whatever it's
// at (the bar gone, Esc given back, the window back).
const SCROLL_MS = 10 * 60_000
const ID = /^(screen|window):\d{1,10}$/
// The bar's own title, left out of the windows offered.
const BAR_TITLE = 'Bridge AI scrolling capture'

function create({ helper = null, platform = process.platform, ipc = null, BrowserWindow = null, globalShortcut = null, screen = null, nativeTheme = null, URL_BASE = '', preload = null, allowScreen = () => {}, allowControl = () => {}, tmpdir = os.tmpdir, fs = nodeFs, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const MAC = platform === 'darwin'
  let asked = false // macOS asked about Screen Recording in this run
  let listed = new Map() // window id -> { x, y, w, h, name, app } from the last list
  let scroll = null // the scrolling capture going on

  // ---------- can it, here ----------
  // Without asking anything: { can: true, screen: 'ok' | 'ask' | 'off', control } or { can: false,
  // code, why, fix }. 'ask': macOS hasn't been asked yet this run (the first capture asks); 'off':
  // asked, and it's still not allowed (System Settings).
  async function can() {
    if (!MAC) return { can: false, code: 'platform', why: platform === 'win32' ? 'Capturing the screen is on a Mac for now, not Windows.' : 'Capturing the screen is on a Mac for now, not Linux.', fix: 'Open a picture to mark it up and frame it, or use the system\'s own screenshot and open that.' }
    const st = helper?.state?.() || null
    if (!helper || (st?.error && !st.ready && /missing|not-own|parent|changed|not-in-app|second|unsigned/.test(st.error))) return { can: false, code: 'helper', why: st?.why || 'Bridge AI Screen, which takes the screen for Bridge AI, isn\'t in this copy of Bridge AI.', fix: 'Install Bridge AI again from boldbridge.ai.' }
    const a = await helper.allowed(['screen']).catch(() => null)
    const control = !!(await helper.allowed(['accessibility', 'post']).catch(() => null))?.any
    return { can: true, screen: a?.any ? 'ok' : asked ? 'off' : 'ask', control }
  }
  const noScreen = () => ({ error: 'screen', why: 'macOS hasn\'t allowed Bridge AI Screen to record the screen.', fix: 'Allow it in System Settings › Privacy & Security › Screen & System Audio Recording, then capture again.' })
  // Screen Recording, asked for the first time someone captures in this run: true once allowed.
  async function screenOk() {
    const a = await helper.allowed(['screen']).catch(() => null)
    if (a?.any) return true
    if (asked) return false
    asked = true
    return !!(await helper.ask('screen').catch(() => null))
  }
  const refusal = async () => {
    const c = await can()
    return c.can ? null : { error: c.code, why: c.why, fix: c.fix }
  }

  // ---------- what there is ----------
  // The screens and the windows a person would pick, named as macOS names them: { screens: [{ id,
  // name, w, h }], windows: [{ id, name, app, w, h }] }, or { error, why, fix }.
  async function sources() {
    const no = await refusal()
    if (no) return no
    if (!(await screenOk())) return noScreen()
    const r = await helper.run('bridgecapture', ['list'], { timeout: LIST_MS, maxBuffer: 1024 * 1024 })
    let j = null
    try { j = JSON.parse(r.stdout) } catch { /* below */ }
    if (j?.error === 'not-allowed') return noScreen()
    if (!j || j.error) return { error: 'failed', why: 'macOS didn\'t list the screens and windows.', fix: 'Try again in a moment.' }
    const num = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0)
    const screens = (Array.isArray(j.screens) ? j.screens : []).filter((x) => ID.test(String(x?.id)) && String(x.id).startsWith('screen:')).slice(0, 12)
      .map((x, i) => ({ id: x.id, name: String(x.name || `Display ${i + 1}`).slice(0, 80), w: num(x.w), h: num(x.h) }))
    const windows = (Array.isArray(j.windows) ? j.windows : []).filter((x) => ID.test(String(x?.id)) && String(x.id).startsWith('window:') && x.name !== BAR_TITLE).slice(0, 60)
    listed = new Map(windows.map((x) => [x.id, { x: num(x.x), y: num(x.y), w: num(x.w), h: num(x.h), name: String(x.name || '').slice(0, 120), app: String(x.app || '').slice(0, 60) }]))
    return { screens, windows: windows.map((x) => ({ id: x.id, name: String(x.name || x.app || 'Window').slice(0, 120), app: String(x.app || '').slice(0, 60), w: num(x.w), h: num(x.h) })) }
  }

  // ---------- one picture ----------
  // bridgecapture shot: { png } (a Buffer), or { error, why, fix }.
  async function shot(id) {
    const r = await helper.run('bridgecapture', ['shot', id], { timeout: SHOT_MS, maxBuffer: 512 * 1024 * 1024, encoding: 'buffer' })
    const said = String(r.stderr || '')
    if (r.code === 0 && r.stdout?.length > 8 && r.stdout.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { png: r.stdout }
    if (/not-allowed/.test(said)) return noScreen()
    if (/"gone"/.test(said)) return { error: 'gone', why: id.startsWith('window:') ? 'That window has closed, or it\'s minimized.' : 'That screen isn\'t connected now.', fix: 'Pick it again.' }
    return { error: 'failed', why: 'Bridge AI couldn\'t take the picture.', fix: 'Try again in a moment.' }
  }
  // The window asking, out of the way while what's behind it is taken, and back after.
  const windowOf = (e) => { try { return BrowserWindow?.fromWebContents?.(e.sender) || null } catch { return null } }
  async function aside(e, fn) {
    const w = windowOf(e)
    const was = !!w && !w.isDestroyed?.() && w.isVisible?.()
    if (was) { try { w.hide() } catch { /* gone */ } await wait(HIDE_MS) }
    try { return await fn() } finally { if (was && !w.isDestroyed?.()) { try { w.show(); w.focus() } catch { /* gone */ } } }
  }
  // An area dragged out with macOS's own picker (Esc there: { none: true }), into a file of its own,
  // read and removed.
  async function area() {
    let dir = null
    try {
      dir = fs.mkdtempSync(path.join(tmpdir(), 'bridge-shot-'))
      const file = path.join(dir, 'screen.png')
      const r = await helper.run('screencapture', ['-i', '-x', file], { timeout: PICKER_MS })
      if (!fs.existsSync(file)) return r.code === 0 || r.code === 1 ? { none: true } : { error: 'failed', why: 'macOS\'s picker didn\'t start.', fix: 'Try again in a moment.' }
      return { png: fs.readFileSync(file) }
    } finally { if (dir) { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* the system's temporary folder */ } } }
  }
  async function take(e, o = {}) {
    const no = await refusal()
    if (no) return no
    if (scroll) return { error: 'busy', why: 'A scrolling capture is going on.', fix: 'Stop it first.' }
    const kind = String(o?.kind || '')
    if (!(await screenOk())) return noScreen()
    if (kind === 'area') return aside(e, area)
    const id = String(o?.id || '')
    if (!ID.test(id) || !id.startsWith(`${kind}:`)) return { error: 'bad', why: 'Pick a screen or a window first.', fix: null }
    return kind === 'screen' ? aside(e, () => shot(id)) : shot(id)
  }

  // ---------- a scrolling page ----------
  // The bar over everything while it goes: its words, and Stop.
  function openBar(at) {
    if (!BrowserWindow) return null
    const wa = (() => { try { return (at && screen?.getDisplayNearestPoint?.(at)?.workArea) || screen?.getPrimaryDisplay?.().workArea } catch { return null } })() || { x: 0, y: 0, width: 1280, height: 800 }
    const W = 460
    const bar = new BrowserWindow({
      width: W, height: 58, x: Math.round(wa.x + (wa.width - W) / 2), y: wa.y + 10,
      frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
      alwaysOnTop: true, show: false, hasShadow: true, title: BAR_TITLE,
      backgroundColor: nativeTheme?.shouldUseDarkColors ? '#1b1e25' : '#ffffff',
      webPreferences: { preload, contextIsolation: true, sandbox: true, v8CacheOptions: 'none' },
    })
    try { bar.setAlwaysOnTop(true, 'screen-saver') } catch { /* not here */ }
    try { bar.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }) } catch { /* not here */ }
    bar.on?.('page-title-updated', (ev) => ev.preventDefault())
    bar.once?.('ready-to-show', () => { try { bar.showInactive() } catch { /* gone */ } })
    bar.loadURL?.(`${URL_BASE}/?shot=bar`)?.catch?.(() => {})
    return bar
  }
  // Bridge AI Screen's wheel over that window (bridgekeys control): ready, or null where it can't.
  function wheel(s) {
    return new Promise((resolve) => {
      const c = helper.spawn('bridgekeys', ['control'])
      let buf = ''
      let done = false
      const answer = (v) => { if (!done) { done = true; clearTimeout(t); resolve(v) } }
      const t = setTimeout(() => { try { c.kill('SIGTERM') } catch { /* gone */ } answer(null) }, 8000)
      c.stdout.on('data', (d) => {
        buf += d
        for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
          const line = buf.slice(0, i)
          buf = buf.slice(i + 1)
          let m = null
          try { m = JSON.parse(line) } catch { continue }
          if (m.ready) answer(c)
          else if (m.error) answer(null)
          // Someone at this Mac moved the mouse or pressed a key: they're scrolling it now.
          // (Not in its first moment: a hand still on the mouse from choosing Scrolling.)
          else if (m.local && s.auto && Date.now() - s.since > SETTLE_MS) { s.auto = false; s.note = 'You took over: scroll it yourself, then Stop.'; try { c.stdin.end() } catch { /* gone */ } }
        }
      })
      c.on('error', () => answer(null))
      c.on('close', () => { answer(null); if (s.keys === c) s.keys = null })
    })
  }
  // Stop (the bar, Esc): the page asking for its next picture hears it and ends it; a page that no
  // longer asks (reloaded) can't, so it's ended here a moment later all the same.
  const halt = (s) => { s.stopped = true; clearTimeout(s.after); s.after = setTimeout(() => s.gone?.(), 5000); s.after.unref?.() }
  const send = (c, m) => { try { c.stdin.write(`${JSON.stringify(m)}\n`) } catch { /* gone */ } }
  async function scrollBegin(e, o = {}) {
    const no = await refusal()
    if (no) return no
    if (scroll) return { error: 'busy', why: 'A scrolling capture is going on.', fix: 'Stop it first.' }
    const id = String(o?.id || '')
    const w = listed.get(id)
    if (!ID.test(id) || !id.startsWith('window:') || !w) return { error: 'bad', why: 'Pick the window to scroll first.', fix: null }
    if (!(await screenOk())) return noScreen()
    const s = { id, w, win: windowOf(e), stopped: false, auto: false, keys: null, at: { x: w.x + w.w / 2, y: w.y + w.h / 2 }, pointed: false, frames: 0, px: 0, note: null, since: Date.now() }
    scroll = s
    s.gone = () => { if (scroll === s) scrollEnd() }
    try { e.sender?.once?.('destroyed', s.gone); e.sender?.once?.('render-process-gone', s.gone) } catch { /* only said */ }
    s.cap = setTimeout(s.gone, SCROLL_MS)
    s.cap.unref?.()
    try { if (s.win && !s.win.isDestroyed?.() && s.win.isVisible?.()) { s.hid = true; s.win.hide() } } catch { /* gone */ }
    s.bar = openBar(s.at)
    try { s.esc = !!globalShortcut?.register?.('Escape', () => halt(s)) } catch { s.esc = false }
    // Scrolled for you only where Bridge AI Screen may press keys already: never asked here.
    if ((await helper.allowed(['accessibility', 'post']).catch(() => null))?.any) {
      s.keys = await wheel(s)
      s.auto = !!s.keys
    }
    if (scroll !== s) return { error: 'stopped', why: 'It was stopped.', fix: null }
    return { ok: true, auto: s.auto, name: w.name, app: w.app }
  }
  // Its next picture, after ms (the page settling): { png }, { stopped: true }, or { error, why }.
  async function scrollFrame(o = {}) {
    const s = scroll
    if (!s) return { stopped: true }
    const ms = Math.max(0, Math.min(2000, Number(o?.after) || 0))
    for (let left = ms; left > 0 && !s.stopped; left -= 50) await wait(Math.min(50, left))
    if (s.stopped || scroll !== s) return { stopped: true }
    if (++s.frames > FRAMES_MAX) return { stopped: true, full: true }
    return shot(s.id)
  }
  // Scrolled on by dy points, over the window: { ok } or { manual: true, note } (you scroll it).
  function scrollMove(o = {}) {
    const s = scroll
    if (!s || s.stopped) return { stopped: true }
    if (!s.auto || !s.keys) return { manual: true, note: s.note }
    const dy = Math.max(-4000, Math.min(4000, Math.round(Number(o?.dy) || 0)))
    if (!s.pointed) { send(s.keys, { t: 'move', x: Math.round(s.at.x), y: Math.round(s.at.y) }); s.pointed = true }
    send(s.keys, { t: 'wheel', dx: 0, dy })
    return { ok: true }
  }
  // How far it's got, for the bar: { px, note }.
  function scrollProgress(o = {}) {
    const s = scroll
    if (!s) return false
    s.px = Math.max(0, Math.round(Number(o?.px) || 0))
    if (typeof o?.note === 'string') s.note = o.note.slice(0, 160) || null
    return true
  }
  function scrollEnd() {
    const s = scroll
    if (!s) return true
    scroll = null
    s.stopped = true
    clearTimeout(s.cap)
    clearTimeout(s.after)
    if (s.keys) { try { s.keys.stdin.end() } catch { /* gone */ } try { s.keys.kill('SIGTERM') } catch { /* gone */ } }
    if (s.esc) { try { globalShortcut.unregister('Escape') } catch { /* gone */ } }
    if (s.bar) { try { if (!s.bar.isDestroyed?.()) s.bar.destroy() } catch { /* gone */ } }
    if (s.hid && s.win && !s.win.isDestroyed?.()) { try { s.win.show(); s.win.focus() } catch { /* gone */ } }
    return true
  }
  // The bar's own words: what it shows, and Stop.
  const barState = () => (scroll ? { on: true, name: scroll.w.name, app: scroll.w.app, px: scroll.px, auto: scroll.auto, note: scroll.note, stopped: scroll.stopped } : { on: false })
  function barStop() { if (scroll) halt(scroll); return true }

  if (ipc) {
    ipc.handle('bridge:shot-can', () => can())
    ipc.handle('bridge:shot-sources', () => sources())
    ipc.handle('bridge:shot-take', (e, o) => take(e, o))
    ipc.handle('bridge:shot-scroll', (e, o) => {
      const op = String(o?.op || '')
      if (op === 'begin') return scrollBegin(e, o)
      if (op === 'frame') return scrollFrame(o)
      if (op === 'move') return scrollMove(o)
      if (op === 'progress') return scrollProgress(o)
      if (op === 'end') return scrollEnd()
      return null
    })
    ipc.handle('bridge:shot-bar', (_e, o) => (o?.op === 'stop' ? barStop() : barState()))
    ipc.handle('bridge:shot-allow', (_e, what) => { if (!MAC) return false; if (what === 'accessibility') allowControl(); else allowScreen(); return true })
  }
  return { can, sources, take, scrollBegin, scrollFrame, scrollMove, scrollProgress, scrollEnd, barState, barStop, busy: () => !!scroll }
}

module.exports = { create, ID, BAR_TITLE, FRAMES_MAX }
