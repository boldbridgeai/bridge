// The one card's window (src/card/): what a click on Bridge AI's icon in the menu bar opens (the
// system tray on Windows), under the icon, over whatever you're in, in the app's own look. Its page is
// the app's own (?card=1); menubar.js says when to open it and does what it asks, main.js gives both
// what they use. A right-click opens the menu, as ever, and so does a click when the card can't come
// (the server starting or not answering): never a click that does nothing.
//
// Quick, and nothing while it's closed:
//   - made a little after the app has started and settled, and kept hidden from then on (keep), so
//     every click shows it at once; or, on a computer with little memory, as the pointer comes over the
//     icon (warm), so it's loaded by the click;
//   - closed, its page shows nothing, asks nothing and runs no timer (src/card/window.jsx);
//   - without keep, its window, and the memory it holds, let go once it has been closed for KEEP_MS;
//     with it, only when the icon goes. Both looked at (tidy) as /api/calls is read for the floating card
//     anyway, so there's no timer here for either.
// Shown only once the page says the card is drawn and how big it is, so it never flashes empty, small
// or with what it said the last time.
//
// It takes the keyboard without bringing Bridge AI's main window forward (a Mac: a panel, as
// Spotlight's), and closes with Esc, a click anywhere else, a click on the icon, or what you picked.
//
// create({ BrowserWindow, screen, platform, preload, URL_BASE, title, keep, ready, data, fail, hidden, now }):
//   keep       whether its window stays ready while the app runs (main.js: by the computer's memory)
//   ready()    whether the server at URL_BASE is the one the app started (servergate.js)
//   data()     what the card shows first, as the app has it now (menubar.js snapshot)
//   fail()     it couldn't come: the menu instead
//   hidden()   whether to ask to be left out of pictures of the screen (floatshare.js)
//   shared()   whether the screen is being shared now (floatshare.js)
// Returns { warm, toggle, close, aside, sharing, isOpen, listen, loaded, size, drawn, tidy, stop, window }.
const { zoomOf } = require('./floatfit.js')

// Room round the card in its window, for its shadow, as src/card/window.css has it: the card itself
// sits TOP under the window's top. EDGE: how near the card comes to the screen's side.
const SIDE = 18, TOP = 6, BOTTOM = 28, EDGE = 8
const WIDTH = 348 + 2 * SIDE
const KEEP_MS = 10 * 60_000
const SETTLE_MS = 20_000 // the app's own start first, then this window's
const LOAD_MS = 4000 // no card in this long: the menu
const DRAWN_MS = 250 // shown anyway, if the page doesn't say it has been drawn

// Where the window goes for a card window of w by h: centred on the icon (at: its bounds), kept on
// the screen, under it; over it when the icon is at the foot of the screen (Windows' taskbar). area:
// the screen's work area.
function placeCard({ at, area, w, h }) {
  const mid = at.x + at.width / 2
  const left = area.x + EDGE - SIDE, right = area.x + area.width - EDGE + SIDE - w
  const low = at.y + at.height / 2 > area.y + area.height / 2
  return {
    x: Math.round(Math.max(left, Math.min(mid - w / 2, right))),
    y: Math.round(low ? area.y + area.height - h + BOTTOM - EDGE : area.y),
    low,
  }
}
// The tallest the card may be on that screen, in the screen's points.
const roomFor = (area) => Math.max(240, area.height - TOP - 2 * EDGE)

function create(o = {}) {
  const { BrowserWindow, screen } = o
  const MAC = (o.platform || process.platform) === 'darwin'
  const now = o.now || Date.now
  let win = null
  let up = false // its page is loaded and listening
  let n = 0 // which opening this is: an answer about an earlier one is dropped
  let opening = null // { n, at, area, timer, wait }
  let shown = false
  let closedAt = 0
  let madeAt = 0
  const startedAt = now()
  let drawnTimer = null
  const alive = () => !!win && !win.isDestroyed()
  const send = (m) => { try { win.webContents.send('bridge:card', m) } catch { /* gone */ } }

  function make() {
    up = false
    madeAt = now()
    win = new BrowserWindow({
      width: WIDTH, height: 320, show: false, frame: false, transparent: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, movable: false,
      skipTaskbar: true, hasShadow: false, alwaysOnTop: true, acceptFirstMouse: true, title: o.title || 'Bridge AI', ...(MAC ? { type: 'panel' } : {}),
      webPreferences: { preload: o.preload, contextIsolation: true, sandbox: true, v8CacheOptions: 'none', ...(o.web || {}) },
    })
    const w = win
    w.setAlwaysOnTop(true, 'pop-up-menu')
    // (A panel shows over full-screen apps as it is. Without skip…, Electron makes the whole app one with no
    // Dock icon and no menus for it, and this window is made by itself, soon after every start.)
    w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: MAC })
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    for (const to of ['will-navigate', 'will-redirect']) w.webContents.on(to, (e) => e.preventDefault())
    w.webContents.on('render-process-gone', () => gone(w))
    w.on('closed', () => { if (win === w) { win = null; up = false; shown = false } })
    // A click anywhere else closes it. One on the icon does through its click (toggle), which comes
    // after this: closed here, that click would open it again.
    // (Pressed on the icon and let go somewhere else: no click comes, so looked at again.)
    w.on('blur', () => {
      if (!shown) return
      if (!overIcon()) { close(); return }
      const k = n
      setTimeout(() => { if (shown && k === n && alive() && !win.isFocused()) close() }, 1500).unref?.()
    })
    // (Not there: the page's own words for a server that isn't are never shown in a card.)
    w.webContents.on('did-fail-load', (_e, code, _d, _u, main) => { if (main !== false && code !== -3) gone(w) })
    Promise.resolve(w.loadURL(`${o.URL_BASE}/?card=1`)).catch(() => {})
  }
  // Its page failed or crashed: the menu, if it was opening, and a new window the next time.
  function gone(w) {
    if (win !== w) return
    const was = opening
    letGo()
    madeAt = now() // (not made again by itself for a while: tidy)
    if (was) o.fail?.()
  }
  // Asked to be left out of pictures of the screen, as it opens and whenever that changes. macOS 15 and
  // later may show it in a shared screen all the same (floatshare.js), so it also closes as you start to
  // share; opened again by you while you share, it can be seen.
  const leaveOut = () => { try { win.setContentProtection(!!o.hidden?.()) } catch { /* not here */ } }
  let wasShared = false
  function sharing() {
    if (alive()) leaveOut()
    const is = !!o.shared?.()
    if (is && !wasShared && (shown || opening)) close()
    wasShared = is
  }
  // A Mac gives the keyboard, as a panel that has it goes, to another of the app's windows, and brings that
  // one forward, over the app you're in: Esc in the card put Bridge AI's main window in front of your work.
  // So for that moment none of them can take it. Not where you were in one of them as it opened (from):
  // that one has it again.
  let from = null
  function hide() {
    let rest = []
    try { if (MAC && !from && win.isFocused()) rest = BrowserWindow.getAllWindows().filter((w) => w !== win && !w.isDestroyed() && w.isVisible() && w.isFocusable()) } catch { /* not here */ }
    for (const w of rest) w.setFocusable(false)
    try { win.hide() } catch { /* gone */ }
    for (const w of rest) try { w.setFocusable(true) } catch { /* gone meanwhile */ }
  }
  let icon = null // the icon's bounds, as last opened from
  const overIcon = () => { try { const p = screen.getCursorScreenPoint(); return !!icon && p.x >= icon.x && p.x < icon.x + icon.width && p.y >= icon.y && p.y < icon.y + icon.height } catch { return false } }

  // Made ready before the click. False when there's no server to show it from.
  function warm() {
    if (!o.ready()) return false
    if (!alive()) make()
    return true
  }
  function open(at) {
    if (!warm()) { o.fail?.(); return false }
    const spot = at && at.width > 0 ? at : (() => { const p = screen.getCursorScreenPoint(); return { x: p.x, y: p.y, width: 1, height: 1 } })()
    icon = spot
    try { const w = BrowserWindow.getFocusedWindow(); from = w && w !== win ? w : null } catch { from = null }
    n++
    leaveOut()
    const area = screen.getDisplayNearestPoint({ x: Math.round(spot.x + spot.width / 2), y: Math.round(spot.y + spot.height / 2) }).workArea
    clearTimeout(opening?.timer)
    const mine = { n, at: spot, area, timer: setTimeout(() => { if (opening === mine) { letGo(); o.fail?.() } }, LOAD_MS) }
    opening = mine
    if (up) tell()
    return true
  }
  const tell = () => send({ open: opening.n, data: o.data(), room: Math.floor(roomFor(opening.area) / zoomOf(win)) })
  // The page is there (each time it loads): told what it's opening for, if it is.
  function loaded() { up = true; if (opening) tell() }
  // The card's own size (w by h, its shadow's room included), in its page's pixels.
  function size(k, w, h) {
    if (k !== n || !alive() || !Number.isFinite(w) || !Number.isFinite(h)) return
    const s = opening || last
    if (!s) return
    const z = zoomOf(win)
    const W = Math.max(60, Math.min(s.area.width, Math.ceil(w * z))), H = Math.max(40, Math.min(s.area.height + BOTTOM, Math.ceil(h * z)))
    const p = placeCard({ at: s.at, area: s.area, w: W, h: H })
    win.setBounds({ x: p.x, y: p.y, width: W, height: H })
    if (opening) show()
  }
  let last = null
  // Shown clear until the page says this card is painted: a window that was hidden shows what it had
  // last for a moment.
  function show() {
    clearTimeout(opening.timer)
    last = opening
    opening = null
    shown = true
    try { win.setOpacity(0) } catch { /* not here */ }
    win.show()
    send({ shown: n })
    clearTimeout(drawnTimer)
    drawnTimer = setTimeout(() => drawn(n), DRAWN_MS)
  }
  function drawn(k) {
    if (k !== n || !shown || !alive()) return
    clearTimeout(drawnTimer)
    try { win.setOpacity(1) } catch { /* not here */ }
  }
  function close() {
    clearTimeout(opening?.timer)
    clearTimeout(drawnTimer)
    opening = null
    if (!shown && !up) return
    const was = shown
    shown = false
    last = null
    if (was) closedAt = now()
    n++
    if (alive()) { send({ open: 0 }); hide() }
  }
  const toggle = (at) => { if (shown || opening) { close(); return false } return open(at) }
  function letGo() {
    clearTimeout(opening?.timer)
    clearTimeout(drawnTimer)
    opening = null; shown = false; last = null; up = false
    const w = win
    win = null
    if (w && !w.isDestroyed()) { try { w.destroy() } catch { /* gone */ } }
  }
  return {
    warm, toggle, close, sharing, loaded, size, drawn,
    // What its page says (preload.js card), from its own window only, and only as the app's own page
    // (from: main.js fromApp). What it asks for is a name, looked up and checked by act (menubar.js do).
    listen(ipc, { from, act }) {
      const mine = (e) => alive() && e.sender === win.webContents && from(e)
      ipc.on('bridge:card-loaded', (e) => { if (mine(e)) loaded() })
      ipc.on('bridge:card-size', (e, k, w, h) => { if (mine(e)) size(k, w, h) })
      ipc.on('bridge:card-drawn', (e, k) => { if (mine(e)) drawn(k) })
      ipc.on('bridge:card-close', (e) => { if (mine(e)) close() })
      ipc.handle('bridge:card-do', (e, what, arg) => (mine(e) ? act(String(what), arg) : null))
    },
    isOpen: () => shown,
    // Out of the way of a picture of the screen: hidden, and drawn away.
    aside: async (ms = 250) => { const was = shown; close(); if (was) await new Promise((r) => setTimeout(r, ms)) },
    // icon: whether it's up there now. Kept ready: made once the app has settled, and one whose page
    // failed not again by itself for KEEP_MS (a pointer over the icon makes it at once). Else: closed a
    // while, or made for a click that never came, its window is let go, with its memory.
    tidy(icon = true) {
      if (shown || opening) return
      if (!icon) letGo()
      else if (o.keep) { if (!alive() && now() - (madeAt || startedAt) > (madeAt ? KEEP_MS : SETTLE_MS)) warm() } else if (alive() && now() - Math.max(closedAt, madeAt) > KEEP_MS) letGo()
    },
    stop: letGo,
    window: () => (alive() ? win : null),
  }
}

module.exports = { create, placeCard, roomFor, WIDTH, SIDE, TOP, BOTTOM, KEEP_MS, SETTLE_MS }
