// Talk to Chief of Staff over other apps: a small card of its own while its microphone is on and another app is in
// front, saying whether it's listening, thinking or speaking, with what's about to be sent (and Stop) and End. So a
// conversation started by the Talk key there, or gone on with after you switch apps, never listens unseen: where the
// card can't be shown, the page is told, and doesn't (src/voice/talk.js).
// The main window's page says what to show each time it changes; the card (src/voice/MiniTalk.jsx, ?talkcard=1) only
// shows it, and says what was pressed.
const W = 340
const H = 60
const LOAD_MS = 2500

function makeTalkCard({ BrowserWindow, screen, onscreen, preload, URL_BASE, isMac = process.platform === 'darwin', inFront, tellPage, log = () => {} }) {
  let card = null
  let ready = null // a promise: whether its page drew
  let now = null // what the page last said: { state, label, line, keep, sends }, or null with nothing to show
  let tall = H

  // At the top in the middle of the screen you're on, under the menu bar, where dictation's is: one of the two
  // listens at a time.
  const place = () => {
    const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    return onscreen.fitOn(screen, { x: Math.round(a.x + (a.width - W) / 2), y: Math.round(a.y + 6), width: W, height: tall })
  }
  const up = () => !!card && !card.isDestroyed()
  function make() {
    if (up()) return ready
    const w = card = new BrowserWindow({
      ...place(), frame: false, transparent: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, hasShadow: false, alwaysOnTop: true, acceptFirstMouse: true, show: false, title: 'Bridge AI Talk',
      // (It never takes the keyboard from the app you're in, even when its buttons are pressed.)
      focusable: false,
      webPreferences: { preload, contextIsolation: true, sandbox: true, v8CacheOptions: 'none' },
    })
    w.setAlwaysOnTop(true, 'floating')
    w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    w.setContentProtection(true) // (not in pictures of the screen, nor on a call that shares it)
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.on('closed', () => { if (card === w) { card = null; ready = null } })
    ready = new Promise((resolve) => {
      const k = setTimeout(() => resolve(false), LOAD_MS)
      w.webContents.once('did-finish-load', () => { clearTimeout(k); resolve(true) })
      w.webContents.once('did-fail-load', () => { clearTimeout(k); resolve(false) })
      Promise.resolve(w.loadURL(`${URL_BASE}/?talkcard=1`)).catch(() => { clearTimeout(k); resolve(false) })
    })
    return ready
  }
  const draw = () => { if (up()) Promise.resolve(card.webContents.executeJavaScript(`window.bridgeTalkNow = ${JSON.stringify(now)}; window.dispatchEvent(new Event('bridge-talk-now'))`)).catch(() => {}) }
  const hide = () => { if (up() && card.isVisible()) card.hide() }

  // Whether what's going on can be seen: Bridge AI in front (its own card shows it), or this one up.
  async function look() {
    if (!now) { hide(); return true }
    if (inFront()) { hide(); return true }
    const drew = await make()
    if (!now) { hide(); return true }
    if (!drew || !up()) { log('Talk: its card couldn\'t be shown over other apps, so it isn\'t listening there.'); if (up()) card.destroy(); return false }
    draw()
    if (inFront()) { hide(); return true }
    if (!card.isVisible()) { card.setBounds(place()); card.showInactive() }
    return card.isVisible()
  }
  const text = (v, n) => String(v ?? '').slice(0, n)
  return {
    // From the main window's page: what to show (null: nothing any more). { seen }.
    async show(s) {
      now = s && typeof s === 'object' ? { state: text(s.state, 20), label: text(s.label, 60), line: text(s.line, 200), keep: s.keep === true, sends: (Array.isArray(s.sends) ? s.sends : []).slice(0, 3).map((x) => ({ id: text(x?.id, 40), what: text(x?.what, 200) })) } : null
      return { seen: await look() }
    },
    // From the card's own page: End, Stop or Keep going pressed, or how tall it is.
    pressed(what) {
      if (['end', 'stop', 'stay'].includes(what?.do)) tellPage({ type: what.do, id: text(what.id, 40) || null })
      const h = Math.round(Number(what?.height))
      if (h >= 40 && h <= 400 && h !== tall) { tall = h; if (up()) card.setBounds({ ...card.getBounds(), height: h }) }
    },
    // Another window has the focus, or none of ours: shown or hidden for it. The page hears when it can't be.
    async moved() { if (now && !await look()) tellPage({ type: 'unseen' }) },
    owns: (wc) => up() && card.webContents === wc,
    close() { now = null; if (up()) card.destroy(); card = null; ready = null },
  }
}
module.exports = { makeTalkCard }
