// Talk to Chief of Staff over other apps: its card in a small window of its own while another app is in front, as the
// meetings card is, saying whether it's listening, thinking or speaking, what was said, and what's about to be sent.
// So a conversation started from the menu bar, by the Talk key in another app, or gone on with after you switch apps,
// never listens unseen: where the card can't be shown, the page is told, and doesn't (src/voice/talk.js).
// The main window's page says what to show each time it changes; the card (src/voice/MiniTalk.jsx, ?talkcard=1) only
// draws it, in the look it has in that window, and says what was pressed. Dragged, it's remembered there (place).
//
// start(): Talk pressed in the menu bar. The card says so at once, over what you're doing, while the main window's page
// gets ready; what became of it is one line in desktop.log, in codes, never a word anyone said.
const { PANEL, overApps } = require('./overapps.js')
const { fitFloat, snapped, beside } = require('./floatfit.js')

// The meetings card's width (src/components/meetings/meetings.css), with the 12 points round it for its shadow.
const W = 324
const H = 260
const LOAD_MS = 2500
const DRAW_MS = 1500
const SETTLE_MS = 80 // the menu bar's card gives the focus back to the window it was opened over
const SLOW_MS = 1500 // Bridge AI still opening by then: said
const ANSWER_MS = 20_000 // its page hasn't answered by then: said
const FAILED_MS = 30_000 // why it couldn't start stays this long

// What the main window's page may say, and how much of each.
const text = (v, n) => String(v ?? '').slice(0, n)
const TEXTS = { kind: 12, state: 20, label: 60, line: 300, you: 2000, it: 8000, main: 12, act: 12 }
const FLAGS = ['small', 'now', 'mute', 'muted', 'held', 'stop', 'talking', 'again', 'chat', 'end', 'error', 'anyway', 'hidden', 'pinned']
const list = (v, n) => (Array.isArray(v) ? v : []).slice(0, n)
function viewOf(s) {
  if (!s || typeof s !== 'object') return null
  const v = {}
  for (const [k, n] of Object.entries(TEXTS)) v[k] = text(s[k], n)
  for (const k of FLAGS) v[k] = s[k] === true
  v.notes = list(s.notes, 4).map((x) => ({ text: text(x?.text, 400), key: x?.key === true }))
  v.sends = list(s.sends, 6).map((x) => ({ id: text(x?.id, 40), to: text(x?.to, 120), brief: text(x?.brief, 400), waits: x?.waits === true, missed: x?.missed === true }))
  v.refused = s.refused ? { id: text(s.refused.id, 40), why: text(s.refused.why, 300) } : null
  v.offer = s.offer ? { id: text(s.offer.id, 60), mb: Number(s.offer.mb) || 0, name: text(s.offer.name, 60), downloading: s.offer.downloading == null ? null : Number(s.offer.downloading) || 0, error: s.offer.error ? text(s.offer.error, 300) : null, plain: s.offer.plain === true } : null
  v.better = s.better ? { mb: Number(s.better.mb) || 0, name: text(s.better.name, 60), downloading: s.better.downloading == null ? null : Number(s.better.downloading) || 0, error: s.better.error ? text(s.better.error, 300) : null, again: s.better.again === true, playing: s.better.playing === true, done: s.better.done === true } : null
  return v
}
// What its buttons ask of the page (src/voice/card.js press).
const PRESSED = new Set(['end', 'stop', 'stay', 'mute', 'unmute', 'hush', 'talk', 'again', 'mic', 'now', 'close', 'voice', 'plain', 'better', 'hear', 'later', 'small', 'whole', 'pin', 'unpin', 'keep', 'key'])

function makeTalkCard({ BrowserWindow, screen, onscreen, preload, URL_BASE, isMac = process.platform === 'darwin', main, tellPage, log = () => {}, saved = { read: () => null, write: () => {} }, other = () => null, open = () => {}, say = () => {} }) {
  let card = null
  let ready = null // a promise: whether its page loaded
  let drawn = null // and whether it has drawn: it says how big it is as it does
  let drew = () => {}
  let now = null // what it shows: the page's last word (viewOf), the app's own while it starts (kind: 'app'), or null

  // Where you left it, whole on that screen; else at the top right, where the meetings card is the first time, and
  // clear of that card when it's there, on its left (never over it, open or not).
  const place = (size = { width: W, height: H }) => {
    let at = saved.read()
    // (Put low on the screen, it's by its bottom, where its bar is: { x, y } or { x, bottom }.)
    if (Number.isFinite(at?.bottom)) at = { x: at.x, y: at.bottom - size.height }
    if (!Number.isFinite(at?.x) || !Number.isFinite(at?.y)) {
      const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
      at = { x: a.x + a.width - size.width - 12, y: a.y + 12 }
    }
    const b = onscreen.fitOn(screen, { ...at, ...size }, { slack: 12 })
    const o = other()
    return o ? beside(b, o, screen.getDisplayNearestPoint({ x: b.x, y: b.y }).workArea) : b
  }
  const up = () => !!card && !card.isDestroyed()
  function make() {
    if (up()) return ready
    const w = card = new BrowserWindow({
      ...place(), frame: false, transparent: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, hasShadow: false, alwaysOnTop: true, acceptFirstMouse: true, show: false, title: 'Bridge AI Talk',
      // (It never takes the keyboard from the app you're in, even when its buttons are pressed.)
      focusable: false, ...PANEL,
      webPreferences: { preload, contextIsolation: true, sandbox: true, v8CacheOptions: 'none' },
    })
    w.setAlwaysOnTop(true, 'floating')
    overApps(w)
    w.setContentProtection(true) // (not in pictures of the screen, nor on a call that shares it)
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.on('closed', () => { if (card === w) { card = null; ready = null } })
    // (Its page crashed: an empty window says nothing.)
    w.webContents.on('render-process-gone', () => { if (card !== w) return; drew(false); w.destroy(); card = null; ready = null; if (now) tellPage({ type: 'unseen' }) })
    drawn = new Promise((resolve) => { const k = setTimeout(() => resolve(false), LOAD_MS + DRAW_MS); drew = (is) => { clearTimeout(k); resolve(is) } })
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

  // The main window in front, whose page shows all this itself. Not one of the app's other windows (an agent's own,
  // another computer's), which have no such card; nor that window minimised, hidden (⌘H), or covered or on another
  // Space, as its page says (hidden).
  const front = () => { const w = main(); return !!w && !w.isDestroyed() && w.isFocused() && w.isVisible() && !w.isMinimized() && !now?.hidden }
  // (What the app itself says while Talk starts is on this card whatever is in front: no page has it.)
  const elsewhere = () => !!now && (now.kind === 'app' || !front())

  // Whether what's going on can be seen: in the main window, or this card up.
  async function look() {
    if (!elsewhere()) { hide(); return true }
    const no = () => { log('Talk: its card couldn\'t be shown over other apps, so it isn\'t listening there.'); if (up()) card.destroy(); return false }
    const loaded = await make()
    if (!elsewhere()) { hide(); return true }
    if (!loaded || !up()) return no()
    draw()
    if (!card.isVisible()) { const b = card.getBounds(); card.setBounds(place({ width: b.width || W, height: b.height || H })); card.showInactive() }
    const there = await drawn
    if (!elsewhere()) { hide(); return true }
    return there && up() && card.isVisible() ? true : no()
  }

  // ---------- From the menu bar ----------
  // page(): the main window, made if it was closed, with its page there, not brought to the front; null when it can't be
  // yet. One start at a time: pressed again meanwhile, it's the same one. What came of it, in the log and as told.
  let starting = null
  let closed = false // its card closed meanwhile: it isn't to start after all
  let failed = null
  const startsWith = (act = '') => { clearTimeout(failed); now = viewOf({ kind: 'app', act }); return look() }
  const drop = () => { clearTimeout(failed); if (now?.kind === 'app') { now = null; hide() } }
  const start = ({ page }) => {
    if (starting && closed) { closed = false; startsWith() } // (closed, and wanted after all)
    return starting ||= begin(page).finally(() => { starting = null })
  }
  async function begin(page) {
    const at = Date.now()
    closed = false
    await new Promise((r) => setTimeout(r, SETTLE_MS))
    const w0 = main()
    const was = !w0 || w0.isDestroyed() ? 'closed' : front() ? 'front' : w0.isMinimized() ? 'minimised' : !w0.isVisible() ? 'hidden' : 'behind'
    const said = (code) => { log(`Talk from the menu bar: ${code} (window ${was}, ${Date.now() - at} ms).`); return code }
    // (Going on already, over other apps: its card is there, and says so.)
    let seen = was === 'front' || (now && now.kind !== 'app') ? Promise.resolve(true) : startsWith()
    const slow = setTimeout(() => { if (!closed && (!now || now.kind === 'app')) seen = startsWith('slow') }, SLOW_MS)
    const w = await Promise.race([Promise.resolve().then(page).catch(() => null), new Promise((r) => { setTimeout(() => r(null), 40_000) })])
    clearTimeout(slow)
    // Its page says what came of it (src/voice/card.js startFromBar): on, or why not, which its card says.
    const code = !w ? 'window not ready'
      : await Promise.race([
        Promise.resolve(w.webContents.executeJavaScript(`new Promise((done) => window.dispatchEvent(new CustomEvent('bridge-talk-start', { detail: { at: ${at}, away: ${was !== 'front'}, done } })))`, true)).then((r) => text(r, 40) || 'no answer', () => 'page failed'),
        new Promise((r) => { setTimeout(() => r('no answer'), ANSWER_MS) }),
      ])
    if (closed) { if (/^on/.test(code)) tellPage({ type: 'end' }); return said(`${code}, and closed meanwhile`) }
    if (!/^(window not ready|no answer|page failed)$/.test(code)) { drop(); return said(code) }
    seen = await startsWith(w ? 'silent' : 'unready')
    failed = setTimeout(drop, FAILED_MS)
    failed.unref?.()
    // (Not even the card: never a press that says nothing.)
    if (!seen) say(w ? 'Its window didn\'t answer, so it isn\'t listening. Open Bridge AI and press Talk there.' : 'Bridge AI is still starting, so it isn\'t listening. Try again in a moment.')
    return said(`${code}${seen ? '' : ', and no card'}`)
  }
  return {
    front, start,
    // From the main window's page: what to show (null: nothing any more). { seen }, and where the meetings card is
    // on the screen, for the card in that window to stay clear of.
    async show(s) {
      const v = viewOf(s)
      // (A page only just there has nothing to show yet: what the app says of the start stays.)
      if (!v && now?.kind === 'app') return { seen: true }
      now = v
      return { seen: await look(), other: other() }
    },
    // From the card's own page: a button pressed, how big it is, or dragged there (null: let go).
    pressed(what) {
      if (what?.do === 'app') { open(null); drop() }
      else if (what?.do === 'chat') open('chat')
      else if (PRESSED.has(what?.do)) {
        if (now?.kind !== 'app') tellPage({ type: what.do, id: text(what.id, 40) || null })
        else if (what.do === 'end') { closed = true; drop() }
      }
      if (Array.isArray(what?.size) && up()) {
        const [w, h] = what.size.map(Number)
        if (w > 0 && h > 0) { fitFloat(card, screen, w, h, what.low === true); drew(true) }
      }
      if (what?.move !== undefined && up()) {
        const b = card.getBounds()
        const m = what.move
        if (m === null) { const p = snapped(card, screen); if (p.x !== b.x || p.y !== b.y) card.setPosition(p.x, p.y); const a = screen.getDisplayMatching(b).workArea; saved.write(p.y + b.height / 2 > a.y + a.height / 2 ? { x: p.x, bottom: p.y + b.height } : { x: p.x, y: p.y }) }
        else if (Array.isArray(m) && m.every(Number.isFinite)) {
          const a = screen.getDisplayNearestPoint({ x: Math.round(m[0] + b.width / 2), y: Math.round(m[1] + b.height / 2) }).workArea
          card.setPosition(Math.round(Math.max(a.x - 12, Math.min(m[0], a.x + a.width - b.width + 12))), Math.round(Math.max(a.y, Math.min(m[1], a.y + a.height - b.height + 12))))
        }
      }
    },
    // Another window has the focus, or none of ours: shown or hidden for it. The page hears when it can't be.
    async moved() { if (now && !await look() && now?.kind !== 'app') tellPage({ type: 'unseen' }) },
    // The meetings card has come up, or grown, where this one is: beside it, for now (where you put it is kept).
    aside() {
      const o = up() && card.isVisible() ? other() : null
      if (!o) return
      const b = card.getBounds()
      const n = beside(b, o, screen.getDisplayNearestPoint({ x: b.x, y: b.y }).workArea)
      if (n.x !== b.x || n.y !== b.y) card.setBounds(n)
    },
    owns: (wc) => up() && card.webContents === wc,
    close() { now = null; if (up()) card.destroy(); card = null; ready = null },
  }
}
module.exports = { makeTalkCard, viewOf }
