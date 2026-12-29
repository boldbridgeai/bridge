// Screenshot Studio's captures, the app's part (src/components/tools/ScreenshotStudio.jsx): on a Mac,
// an area you drag out (macOS's own picker, screencapture -i, as Capture Text's), a whole screen, a
// window (even with others over it, and without its shadow: bridgecapture shot), or a whole scrolling
// page, as pictures of its window taken while it scrolls, which the page joins into one
// (shotkit.js). Each is taken by Bridge AI Screen, the helper app that alone holds Screen Recording
// (screenhelper.js), as Remote Screen's and @screen's pictures are: never as Bridge AI itself, which
// agents run as. What's taken goes to the page that asked and nowhere else; nothing is kept here.
//
// Who: the app's own page only (main.js's ipc takes nothing from anything else), and of its windows
// only one that has Screenshot Studio (studio(webContents): main.js's, the main window or this
// computer's own), with a person at it: it's in front when it lists the screens and windows or an
// area is dragged out (a click in it leaves it so). A picture is only ever of a screen or a window
// in the list that window was just shown (for LISTED_MS), so nothing another page asks for, nor one
// it asks for later, is taken; a scrolling capture is that window's alone (its pictures, the wheel,
// its end). Never the server (its pipe never runs bridgecapture: screenhelper.js relayAllows), an
// agent, or another device: a phone's Screenshot Studio says to capture on the computer.
// Screen Recording: macOS is asked about it for Bridge AI Screen the first time someone captures in
// this run, never as the app starts (can() only looks); still not allowed, the page says so, with
// System Settings (allow).
// Bridge AI's own windows stay out of what's taken: the window asking is hidden while an area, a
// screen or a scrolling page is taken (a window is taken by itself, so nothing over it shows), and
// shown again after.
// A scrolling page: the window picked, its picture taken again and again (frame) while it scrolls. It's
// scrolled for you where Bridge AI Screen may press keys (Accessibility): bridgekeys control, only the
// wheel, only over that window, once for each picture taken, and only while Bridge AI Screen can tell
// someone here is using the mouse or keys: stopped for good the moment you move the mouse or press a
// key, or it can't tell any more (you scroll it then). Without Accessibility, you scroll it. A small
// bar over everything (?shot=bar) says how far it's got, with Stop; Esc stops it too.
//
// create({ helper, platform, ipc, BrowserWindow, globalShortcut, screen, nativeTheme, URL_BASE,
// preload, allowScreen, allowControl, studio, tmpdir, fs, wait, now }): helper is Bridge AI Screen
// (screenhelper.js; null where there's none); allowScreen / allowControl: System Settings at Screen
// Recording / Accessibility, with the tile (main.js askFor); studio(webContents): whether that's a
// window with Screenshot Studio. Everything it uses comes in, so the tests can stand in for Electron
// and the helper.
const nodeFs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { PANEL, overApps } = require('./overapps.js')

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
// What a window was shown to pick from is good this long.
const LISTED_MS = 3 * 60_000
const ID = /^(screen|window):\d{1,10}$/
// The bar's own title, left out of the windows offered.
const BAR_TITLE = 'Bridge AI scrolling capture'

function create({ helper = null, platform = process.platform, ipc = null, BrowserWindow = null, globalShortcut = null, screen = null, nativeTheme = null, URL_BASE = '', preload = null, allowScreen = () => {}, allowControl = () => {}, studio = () => true, tmpdir = os.tmpdir, fs = nodeFs, wait = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now } = {}) {
  const MAC = platform === 'darwin'
  let asked = false // macOS asked about Screen Recording in this run
  // The last list, and the window it was for: { by, at, screens: Set of ids, windows: Map of id ->
  // { x, y, w, h, name, app } }.
  let listed = { by: null, at: 0, screens: new Set(), windows: new Map() }
  let scroll = null // the scrolling capture going on

  // ---------- can it, here ----------
  // Without asking anything: { can: true, screen: 'ok' | 'ask' | 'off', control } or { can: false,
  // code, why, fix }. 'ask': macOS hasn't been asked yet this run (the first capture asks); 'off':
  // asked, and it's still not allowed (System Settings).
  async function can() {
    if (!MAC) return { can: false, code: 'platform', why: platform === 'win32' ? 'Capturing the screen is on a Mac for now, not Windows.' : 'Capturing the screen is on a Mac for now, not Linux.', fix: 'Open a picture to mark it up and frame it, or use the system\'s own screenshot and open that.' }
    const st = helper?.state?.() || null
    if (!helper || (st?.error && !st.ready && /missing|not-own|parent|changed|not-in-app|second|unsigned/.test(st.error))) return { can: false, code: 'helper', why: st?.why || 'Bridge AI\'s screen tools aren\'t in this copy of Bridge AI.', fix: 'Install Bridge AI again from boldbridge.ai.' }
    const a = await helper.allowed(['screen']).catch(() => null)
    const control = !!(await helper.allowed(['accessibility', 'post']).catch(() => null))?.any
    return { can: true, screen: a?.any ? 'ok' : asked ? 'off' : 'ask', control }
  }
  const noScreen = () => ({ error: 'screen', why: 'macOS hasn\'t allowed Bridge AI to record the screen.', fix: 'Allow it in System Settings › Privacy & Security › Screen & System Audio Recording, then capture again.' })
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
  // Who's asking: a window with Screenshot Studio (else refused), and, where a person has to be at it
  // (listing, an area), in front. null when it may.
  const windowOf = (e) => { try { return BrowserWindow?.fromWebContents?.(e?.sender) || null } catch { return null } }
  function notHere(e, { front = false } = {}) {
    let ours = false
    try { ours = !!studio(e?.sender) } catch { /* not ours */ }
    if (!ours) return { error: 'refused', why: 'Capturing is only from Screenshot Studio in Bridge AI\'s window.', fix: null }
    if (!front) return null
    const w = windowOf(e)
    let focused = false
    try { focused = !!w && !w.isDestroyed?.() && !!w.isFocused?.() } catch { /* gone */ }
    return focused ? null : { error: 'away', why: 'Bridge AI\'s window wasn\'t in front.', fix: 'Click in it, then capture again.' }
  }
  // A screen or a window from the list e's window was just shown: { ok, place } or a refusal.
  function fromList(e, kind, id) {
    if (!ID.test(id) || !id.startsWith(`${kind}:`) || listed.by !== (e?.sender ?? null) || !(kind === 'screen' ? listed.screens.has(id) : listed.windows.has(id))) return { error: 'bad', why: kind === 'screen' ? 'Pick a screen first.' : 'Pick a window first.', fix: null }
    if (now() - listed.at > LISTED_MS) return { error: 'stale', why: 'That list is from a while ago.', fix: 'Choose what to capture again, to see what\'s there now.' }
    return { ok: true, place: listed.windows.get(id) || null }
  }

  // ---------- what there is ----------
  // The screens and the windows a person would pick, named as macOS names them: { screens: [{ id,
  // name, w, h }], windows: [{ id, name, app, w, h }] }, or { error, why, fix }.
  async function sources(e) {
    const no = await refusal()
    if (no) return no
    const away = notHere(e, { front: true })
    if (away) return away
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
    listed = { by: e?.sender ?? null, at: now(), screens: new Set(screens.map((x) => x.id)), windows: new Map(windows.map((x) => [x.id, { x: num(x.x), y: num(x.y), w: num(x.w), h: num(x.h), name: String(x.name || '').slice(0, 120), app: String(x.app || '').slice(0, 60) }])) }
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
    const kind = String(o?.kind || '')
    const no = await refusal()
    if (no) return no
    const away = notHere(e, { front: kind === 'area' })
    if (away) return away
    if (scroll) return { error: 'busy', why: 'A scrolling capture is going on.', fix: 'Stop it first.' }
    const id = String(o?.id || '')
    if (kind !== 'area') {
      if (kind !== 'screen' && kind !== 'window') return { error: 'bad', why: 'Pick a screen or a window first.', fix: null }
      const l = fromList(e, kind, id)
      if (!l.ok) return l
    }
    if (!(await screenOk())) return noScreen()
    if (kind === 'area') return aside(e, area)
    return kind === 'screen' ? aside(e, () => shot(id)) : shot(id)
  }

  // An area, for the menu bar's card (main.js shotTake), which has had its click and gone: no window of
  // ours is asked for or moved. { png }, { none } or { error, why, fix }.
  async function areaNow() {
    const no = await refusal()
    if (no) return no
    if (scroll) return { error: 'busy', why: 'A scrolling capture is going on.', fix: 'Stop it first.' }
    return (await screenOk()) ? area() : noScreen()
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
      alwaysOnTop: true, show: false, hasShadow: true, title: BAR_TITLE, ...PANEL,
      backgroundColor: nativeTheme?.shouldUseDarkColors ? '#1b1e25' : '#ffffff',
      webPreferences: { preload, contextIsolation: true, sandbox: true, v8CacheOptions: 'none' },
    })
    try { bar.setAlwaysOnTop(true, 'screen-saver') } catch { /* not here */ }
    try { overApps(bar) } catch { /* not here */ }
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
          // (Ready, but unable to watch for someone here: not used, as moving the mouse couldn't
          // hand it back. You scroll it.)
          if (m.ready && m.watch === false) { try { c.stdin.end() } catch { /* gone */ } answer(null) } else if (m.ready) answer(c)
          else if (m.error) answer(null)
          // Someone at this Mac moved the mouse or pressed a key: they're scrolling it now.
          // (Not in its first moment: a hand still on the mouse from choosing Scrolling.)
          else if (m.local && s.auto && Date.now() - s.since > SETTLE_MS) { s.auto = false; s.note = 'You took over: scroll it yourself, then Stop.'; try { c.stdin.end() } catch { /* gone */ } }
          // macOS turned its watch off: it can't tell any more, so it stops.
          else if (m.watch === false && s.auto) { s.auto = false; s.note = 'Bridge AI can\'t tell when you move the mouse now: scroll it yourself, then Stop.'; try { c.stdin.end() } catch { /* gone */ } }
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
    const away = notHere(e)
    if (away) return away
    if (scroll) return { error: 'busy', why: 'A scrolling capture is going on.', fix: 'Stop it first.' }
    const id = String(o?.id || '')
    const l = fromList(e, 'window', id)
    if (!l.ok) return l.error === 'bad' ? { ...l, why: 'Pick the window to scroll first.' } : l
    const w = l.place
    if (!(await screenOk())) return noScreen()
    const s = { id, w, by: e?.sender ?? null, win: windowOf(e), stopped: false, auto: false, keys: null, at: { x: w.x + w.w / 2, y: w.y + w.h / 2 }, pointed: false, frames: 0, fresh: false, px: 0, note: null, since: Date.now() }
    scroll = s
    s.gone = () => { if (scroll === s) scrollEnd() }
    // (Its page gone, crashed or loaded afresh: no one left to ask for its pictures.)
    s.ears = ['destroyed', 'render-process-gone', 'did-navigate']
    try { for (const k of s.ears) s.by?.once?.(k, s.gone) } catch { /* only said */ }
    s.cap = setTimeout(s.gone, SCROLL_MS)
    s.cap.unref?.()
    try { if (s.win && !s.win.isDestroyed?.() && s.win.isVisible?.()) { s.hid = true; s.win.hide() } } catch { /* gone */ }
    s.bar = openBar(s.at)
    try { s.esc = !!globalShortcut?.register?.('Escape', () => halt(s)) } catch { s.esc = false }
    // Scrolled for you only where Bridge AI Screen may press keys already: never asked here.
    if ((await helper.allowed(['accessibility', 'post']).catch(() => null))?.any) {
      const keys = await wheel(s)
      // (Stopped while it started: it goes too.)
      if (scroll !== s) { if (keys) { try { keys.stdin.end() } catch { /* gone */ } try { keys.kill('SIGTERM') } catch { /* gone */ } } } else { s.keys = keys; s.auto = !!keys }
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
    const r = await shot(s.id)
    if (r.png) s.fresh = true
    return r
  }
  // Scrolled on by dy points, over the window, once for each picture taken: { ok } or { manual: true,
  // note } (you scroll it).
  function scrollMove(o = {}) {
    const s = scroll
    if (!s || s.stopped) return { stopped: true }
    if (!s.auto || !s.keys) return { manual: true, note: s.note }
    if (!s.fresh) return { ok: false }
    s.fresh = false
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
    // (The page's own words, when it has any: an empty one leaves what's said here, You took over.)
    if (typeof o?.note === 'string' && o.note) s.note = o.note.slice(0, 160)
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
    try { for (const k of s.ears || []) s.by?.removeListener?.(k, s.gone) } catch { /* gone */ }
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
    ipc.handle('bridge:shot-sources', (e) => sources(e))
    ipc.handle('bridge:shot-take', (e, o) => take(e, o))
    ipc.handle('bridge:shot-scroll', (e, o) => {
      const op = String(o?.op || '')
      if (op === 'begin') return scrollBegin(e, o)
      // (The rest: only from the window that began it.)
      if (scroll && scroll.by !== (e?.sender ?? null)) return null
      if (op === 'frame') return scrollFrame(o)
      if (op === 'move') return scrollMove(o)
      if (op === 'progress') return scrollProgress(o)
      if (op === 'end') return scrollEnd()
      return null
    })
    ipc.handle('bridge:shot-bar', (_e, o) => (o?.op === 'stop' ? barStop() : barState()))
    ipc.handle('bridge:shot-allow', (e, what) => { if (!MAC || notHere(e)) return false; if (what === 'accessibility') allowControl(); else allowScreen(); return true })
  }
  return { can, sources, take, area: areaNow, scrollBegin, scrollFrame, scrollMove, scrollProgress, scrollEnd, barState, barStop, busy: () => !!scroll }
}

module.exports = { create, ID, BAR_TITLE, FRAMES_MAX }
