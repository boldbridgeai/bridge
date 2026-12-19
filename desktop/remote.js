// Remote Screen and Preview (a Beta Feature; server/remote.js): the desktop app's part, on the
// computer being seen. The server says what it needs on the app's own live feed (main.js watchFleet,
// event: remote):
//   need-capture / capture-idle  the capture page (src/components/remote/Capture.jsx, ?remote=capture,
//                                with the token the server gave for it: its only way in) in a
//                                window that never shows: it takes the screen and sends it
//                                peer-to-peer, or as pictures over the link. On a Mac the screen is
//                                Bridge AI Screen's to take (native/bridgecapture, run by the helper
//                                app that alone holds Screen Recording: screenhelper.js), its
//                                pictures handed to the page (stream, below), and macOS is asked
//                                about it the first time someone looks, never before; Bridge AI
//                                itself, which agents run as, never records the screen. Elsewhere,
//                                desktopCapturer's sources, as before.
//   sessions                     the badge: a small window over everything, while anyone sees this
//                                screen, saying who, with Stop (?remote=badge); for an agent, what
//                                it's doing, its words, and Cancel during a countdown
//   companion                    an agent at this screen (@screen, Screen Pilot): a click-through
//                                window over each display (?remote=companion) with a tile where its
//                                pointer is, its state and words, the drawings it made for you and a
//                                countdown before a step you can cancel. The companion's windows and
//                                the badge are left out of every picture of the screen (bridgecapture
//                                --exclude, and "exclude" to a stream already going), so an agent
//                                never sees them; the badge's place is told to the server, where an
//                                agent's click is refused. While an agent has the screen, the Stop key
//                                (STOP_KEY) ends it from any app.
//   page-start/-input/-stop      a project's app for a phone, drawn in a window off screen, its pictures
//                                sent to the server; taps and typing go to that page only (no
//                                permission: it's this app's own window, not the computer)
//   control                      "Let my other devices control this computer" is on or off here: the
//                                Accessibility question is then about it too (permissions.js)
//   reopen / allow-screen        chosen by a device that can't see this screen: the app reopens (as
//                                macOS's Quit & Reopen does), or System Settings opens at Screen &
//                                System Audio Recording, with the tile, for someone here
//   lock?                        whether this screen is locked (macOS and Windows let no app take a
//                                locked screen): said then, and each time it changes, so a device
//                                waits for it to be unlocked
// And on the computer looking: another computer's screen in a window of its own (view, ?remote=view),
// opened inside the work area of the display it opens on, in that screen's shape (fit, once the page
// knows it), at the size you left it for that computer when you've sized it yourself.
// Everything it uses comes in (create's options), so the tests can stand in for Electron.
const onscreen = require('./onscreen.js')
const MAX_FRAME = 180 * 1024
// macOS listing the screens (or the windows) for the capture page: given this long, so a list that
// never comes can't keep the page from saying it has none (and why).
const LIST_MS = 8000
// The page's own window titles, left out of the windows it can show.
const OWN_TITLES = /^Bridge AI (screen sharing|is being viewed)$/
// A lock or unlock heard from the system: what it says when asked is taken over it only this long
// after (it may not have caught up yet).
const LOCK_HEARD_MS = 5000
// Every agent's use of this screen ends with this, from any app, while one has it.
const STOP_KEY = 'Control+Alt+Command+.'
// An agent that finished: its companion says Done this long before it goes.
const DONE_LINGER_MS = 2600
// A window's id as macOS's window server has it (getMediaSourceId: "window:<id>:0").
const windowId = (w) => { try { const m = /^window:(\d+):/.exec(w.getMediaSourceId()); return m ? Number(m[1]) : null } catch { return null } }

// A window for a picture w x h, with chrome (the toolbar, a frame) around it, as big as fits in
// most of area (a display's work area, { x, y, width, height }), its shape kept, centred there.
function fitWindow(area, w, h, chrome = { w: 0, h: 0 }, { margin = 0.9, min = { width: 520, height: 360 } } = {}) {
  const room = { w: Math.floor(area.width * margin) - chrome.w, h: Math.floor(area.height * margin) - chrome.h }
  const s = w > 0 && h > 0 ? Math.min(room.w / w, room.h / h) : 0
  const width = Math.min(area.width, Math.max(min.width, Math.round(w * s + chrome.w)))
  const height = Math.min(area.height, Math.max(min.height, Math.round(h * s + chrome.h)))
  return { x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2), width, height }
}
const meets = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

// Which display each of desktopCapturer's screens is, and its name. The display: by display_id (a
// Mac, Windows, X11), else in the same order as the displays when there are as many, else by the
// number in its id (a Mac's CGDirectDisplayID), else the main one when it's the only screen (Wayland's
// one portal stream). Its name: the system's (Electron's label: "Built-in Retina Display", "LG
// UltraFine" on a Mac, the monitor's own on Windows, often none on Linux), else "Built-in Display"
// for a laptop's own, else desktopCapturer's when it isn't "Screen 1" or "Entire Screen", else
// "Display 2" by its place. Two of the same model are numbered, as macOS does: "LG UltraFine (1)".
const GENERIC = /^(entire screen|screen(\s*\d+)?)$/i
function displayFor(screens, displays, primary) {
  const out = new Map()
  const used = new Set()
  const free = (d) => (d && !used.has(d) ? d : null)
  const byId = (v) => free(displays.find((x) => v != null && v !== '' && String(x.id) === String(v)))
  screens.forEach((s, i) => {
    const d = byId(s.display_id) || (screens.length === displays.length ? free(displays[i]) : null) || byId(String(s.id).split(':')[1]) || (screens.length === 1 ? free(primary) : null)
    if (d) used.add(d)
    const label = String(d?.label || '').trim()
    const own = String(s.name || '').trim()
    out.set(s, { d, name: (label || (d?.internal ? 'Built-in Display' : own && !GENERIC.test(own) ? own : `Display ${i + 1}`)).slice(0, 80) })
  })
  const count = {}
  for (const x of out.values()) count[x.name] = (count[x.name] || 0) + 1
  const nth = {}
  for (const x of out.values()) if (count[x.name] > 1) { nth[x.name] = (nth[x.name] || 0) + 1; x.name = `${x.name} (${nth[x.name]})` }
  return out
}

// restart(): reopen this app (main.js), asked for by a device that found no screens to share.
// allowScreen(): System Settings at Screen & System Audio Recording, with the tile beside it, asked for
// by a device macOS doesn't let see this screen. power: Electron's powerSaveBlocker (none in tests);
// wake(): the display woken if it's asleep (main.js), as someone starts viewing it. taken(): someone
// views this screen, so the capture page takes it (main.js: macOS's picker for Watch a screen isn't
// used after that, until the app restarts). powerMonitor: Electron's, for whether the screen is
// locked (none in tests: then it isn't known, as on Linux).
// appWindows(): the app's own windows on screen (the companion draws nothing over them); notify(title,
// body): a notification of the system's (the Stop key's request failing).
function create({ BrowserWindow, desktopCapturer, screen, systemPreferences, session, nativeTheme, URL_BASE, preload, fetch, platform = process.platform, keyFor, sizes = null, restart = () => {}, allowScreen = () => {}, power = null, wake = () => {}, taken = () => {}, powerMonitor = null, listMs = LIST_MS, helper = null, ipc = null, mayStream = () => false, controlKept = null, onControlAsk = () => {}, onControlAnswer = () => {}, globalShortcut = null, lingerMs = DONE_LINGER_MS, appWindows = () => [], notify = () => {} }) {
  const MAC = platform === 'darwin'
  // A Mac's screen, through Bridge AI Screen (screenhelper.js): never Chromium's capture in this app.
  const H = MAC && helper ? helper : null
  let capture = null
  let badge = null
  // "Let my other devices control this computer", as this app keeps it (controlKept: main.js, sealed),
  // which is what it lets the server press keys for (screenhelper.js relayAllows): turned on only from
  // the app itself (setControl: its own window, or its own dialog), off from there or when the server
  // says it's off. The server saying it's on never turns it on: with nothing kept yet (the first run
  // that keeps it), the app asks you once (onControlAsk), and until then it's off.
  let control = false
  let serverWord = null
  const keep = (on) => { control = !!on; try { controlKept?.set(!!on) } catch { /* this run */ } }
  const controlNow = () => (controlKept ? controlKept.get() === true : control)
  const pages = new Map() // session -> { win, w, h, timer, latest, sent }
  const views = new Map() // another computer's screen: machine ('' for this one's own) -> BrowserWindow

  // ---------- a locked screen ----------
  // macOS and Windows say when the screen is locked (powerMonitor), and neither lets an app take it
  // then (a capture asked for fails, or stops). The server is told when it asks (lock?) and each time
  // it changes, and the capture page says so with its list of screens: { locked, id, n }, n counting
  // each change in this run of the app (id), so a word that comes in late can't undo a newer one.
  // Linux, or a system that doesn't say ('unknown'): nothing is said, and nothing waits on it.
  const LOCKS = MAC || platform === 'win32'
  const lockNow = () => {
    if (!LOCKS || typeof powerMonitor?.getSystemIdleState !== 'function') return null
    try { const s = powerMonitor.getSystemIdleState(1); return s === 'locked' ? true : s === 'unknown' ? null : false } catch { return null }
  }
  const lock = { locked: lockNow(), id: Math.random().toString(36).slice(2, 10), n: 0 }
  const lockWord = () => (LOCKS && (lock.locked != null || lock.n > 0) ? { ...lock } : null)
  const tellLock = () => {
    const word = lockWord()
    if (!word) return
    try { Promise.resolve(fetch(`${URL_BASE}/api/remote/screen-lock`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(word) })).catch(() => {}) } catch { /* said next time */ }
  }
  const lockIs = (v) => {
    if (v === lock.locked) return
    lock.locked = v
    lock.n++
    if (v === true) {
      for (const st of [...streams.values()]) {
        if (capture && !capture.isDestroyed() && st.wc === capture.webContents) st.end('locked')
      }
    }
    displayAwake()
    tellLock()
  }
  // Looked at again (a lock or unlock not heard of): only a while after the last one heard, which the
  // system may not have caught up with yet.
  let heardAt = 0
  const lookAgain = () => { if (Date.now() - heardAt > LOCK_HEARD_MS) lockIs(lockNow()) }
  const heard = (v) => { heardAt = Date.now(); lockIs(v) }
  if (LOCKS && typeof powerMonitor?.on === 'function') { powerMonitor.on('lock-screen', () => heard(true)); powerMonitor.on('unlock-screen', () => heard(false)) }

  // ---------- what can be seen ----------
  // macOS's word on Screen Recording, without asking: 'ok', 'ask' or 'denied'. (macOS says denied
  // until it's been asked, so only an answer after a look counts as no.)
  // On a Mac, Bridge AI Screen's: as it said last (looked at again with each list of screens), 'ask'
  // until macOS has been asked in this run.
  let helperScreen = null
  let askedHelper = false
  // (Handing over, Bridge AI's own Screen Recording counts until Bridge AI Screen has it: its
  // bridgecapture runs as the app's own then, screenhelper.js.)
  const lookHelper = async () => {
    const st = await H.status({ fresh: true }).catch(() => null)
    const a = await H.allowed(['screen']).catch(() => null)
    helperScreen = a?.any ? true : st ? false : null
    return helperScreen
  }
  const permission = () => {
    if (!MAC) return 'ok'
    if (H) return helperScreen ? 'ok' : askedHelper ? 'denied' : 'ask'
    const s = systemPreferences.getMediaAccessStatus('screen')
    return s === 'granted' ? 'ok' : s === 'restricted' ? 'restricted' : s === 'not-determined' ? 'ask' : 'denied'
  }
  // macOS's word when this app started: Screen Recording turned on after that takes effect only once
  // the app is reopened (macOS says so when it's turned on), and until then there are no screens.
  const startedWith = permission()
  // Where a display is in the pixels the system presses at: on a Mac, points (as its bounds are);
  // Windows and Linux (X11) move the pointer in pixels, so a display scaled up is told in those.
  const pixelsOf = (d) => {
    if (MAC || !d || d.scaleFactor === 1) return null
    if (screen.dipToScreenRect) { try { return screen.dipToScreenRect(null, d.bounds) } catch { /* not here */ } }
    const k = d.scaleFactor
    return { x: Math.round(d.bounds.x * k), y: Math.round(d.bounds.y * k), width: Math.round(d.bounds.width * k), height: Math.round(d.bounds.height * k) }
  }
  // The screens and windows, for the capture page. The first time, macOS asks about Screen Recording
  // here (someone looked: first use). Each screen by its display's own name and size (displayFor).
  // Screens apart from windows, so a window that can't be listed never hides them, and again a moment
  // later when there are none at first. None at all: why, as far as can be told (none: 'reopen' when
  // Screen Recording was turned on since this app started), and what getSources said.
  async function sources() {
    if (H) return helperSources()
    const get = async (type) => (await Promise.race([
      desktopCapturer.getSources({ types: [type], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false }),
      new Promise((_, no) => setTimeout(() => no(new Error(`${MAC ? 'macOS' : 'The system'} didn't list the ${type === 'screen' ? 'screens' : 'windows'} within ${Math.round(listMs / 1000)} seconds`)), listMs)),
    ])).filter((s) => String(s.id).startsWith(`${type}:`))
    let screens = []
    let problem = null
    for (const wait of [0, 400, 1200]) {
      if (wait) await new Promise((r) => setTimeout(r, wait))
      try { screens = await get('screen'); problem = null } catch (e) { screens = []; problem = String(e?.message || e).slice(0, 200) }
      if (screens.length) break
    }
    let windows = []
    try { windows = await get('window') } catch { windows = [] }
    const list = [...screens, ...windows]
    const displays = screen.getAllDisplays()
    const primary = screen.getPrimaryDisplay()
    const shown = displayFor(list.filter((s) => s.id.startsWith('screen:')), displays, primary)
    const out = []
    for (const s of list) {
      const kind = s.id.startsWith('screen:') ? 'screen' : 'window'
      if (kind === 'window' && OWN_TITLES.test(s.name || '')) continue
      const { d = null, name = '' } = kind === 'screen' ? shown.get(s) || {} : {}
      out.push({
        id: s.id, name: kind === 'screen' ? name || 'Screen' : (s.name || 'Window').slice(0, 80), kind,
        w: d ? Math.round(d.size.width * d.scaleFactor) : 0, h: d ? Math.round(d.size.height * d.scaleFactor) : 0,
        primary: !!d && d.id === primary.id, scale: d ? d.scaleFactor : null,
        bounds: d ? { ...d.bounds, ...(pixelsOf(d) ? { px: pixelsOf(d) } : {}) } : null,
      })
    }
    const now = permission()
    const none = screens.length ? null : MAC && now === 'ok' && startedWith !== 'ok' ? 'reopen' : 'none'
    // (Whether it's locked, looked at again now: a capture that fails or stops is told apart by it.)
    lookAgain()
    const word = lockWord()
    return { sources: out.slice(0, 40), permission: now, ...(none ? { none, ...(problem ? { problem } : {}) } : {}), ...(word ? { lock: word } : {}) }
  }
  // A Mac's, from Bridge AI Screen (bridgecapture list): the same shape, each screen named and placed
  // by its display, as above. macOS is asked about Screen Recording (for Bridge AI Screen, in a window
  // of its own) the first time someone looks in this run, as it was before; nothing waits on the answer.
  async function helperSources() {
    const allowed = await lookHelper()
    if (allowed === false && !askedHelper) { askedHelper = true; H.ask('screen').then((v) => { if (v) helperScreen = true }, () => {}) }
    lookAgain()
    const word = lockWord()
    const lockOf = word ? { lock: word } : {}
    // No helper to ask (a build without it, or it couldn't start as its own): said, with why.
    if (allowed === null) return { sources: [], permission: 'denied', none: 'none', problem: (H.state().why || 'Bridge AI\'s screen tools aren\'t in this build').slice(0, 200), ...lockOf }
    if (!allowed) return { sources: [], permission: permission(), none: 'none', ...lockOf }
    let list = null
    let problem = null
    for (const wait of [0, 400, 1200]) {
      if (wait) await new Promise((r) => setTimeout(r, wait))
      const r = await H.run('bridgecapture', ['list'], { timeout: listMs, maxBuffer: 1024 * 1024 })
      try { list = JSON.parse(r.stdout) } catch { list = null }
      if (list?.error === 'not-allowed') { helperScreen = false; return { sources: [], permission: permission(), none: 'none', ...lockOf } }
      problem = list?.error ? String(list.why || list.error) : r.error ? r.error.message : r.code ? `bridgecapture exited ${r.code}` : null
      if (list?.screens?.length) break
    }
    const screens = (list?.screens || []).filter((x) => /^screen:\d+$/.test(String(x.id)))
    const windows = (list?.windows || []).filter((x) => /^window:\d+$/.test(String(x.id)) && !OWN_TITLES.test(x.name || ''))
    const displays = screen.getAllDisplays()
    const primary = screen.getPrimaryDisplay()
    const shown = displayFor(screens, displays, primary)
    const out = screens.map((x) => {
      const { d = null, name = '' } = shown.get(x) || {}
      return { id: x.id, name: name || 'Screen', kind: 'screen', w: Math.round(Number(x.w)) || 0, h: Math.round(Number(x.h)) || 0, primary: d ? d.id === primary.id : !!x.primary, scale: d ? d.scaleFactor : Number(x.scale) || null, bounds: d ? { ...d.bounds } : x.bounds || null }
    })
    // (Whose each window is and where, for Computer Use's apps set to Never: server/remote.js agentWindows.)
    for (const x of windows) out.push({ id: x.id, name: String(x.name || x.app || 'Window').slice(0, 80), kind: 'window', w: 0, h: 0, primary: false, scale: null, bounds: null, app: String(x.app || '').slice(0, 80), bundle: String(x.bundle || '').slice(0, 120), frame: { x: Number(x.x) || 0, y: Number(x.y) || 0, width: Number(x.w) || 0, height: Number(x.h) || 0 } })
    return { sources: out.slice(0, 80), permission: 'ok', ...(screens.length ? {} : { none: 'none', ...(problem ? { problem: problem.slice(0, 200) } : {}) }), ...lockOf }
  }
  // A small still of each screen, for the viewer's Which screen? (asked only during a session, once
  // the guardrails let it in: server/remote.js): JPEG, inside 320 x 320, its shape kept.
  async function thumbs() {
    lookAgain()
    if (lock.locked === true) return []
    if (H) {
      const r = await H.run('bridgecapture', ['thumbs', '320'], { timeout: listMs, maxBuffer: 8 * 1024 * 1024 })
      let list = []
      try { list = JSON.parse(r.stdout) } catch { return [] }
      return Array.isArray(list) ? list.filter((x) => /^screen:\d+$/.test(String(x?.id)) && /^data:image\/jpeg;base64,/.test(String(x?.data))).slice(0, 12) : []
    }
    let list = []
    try { list = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 320, height: 320 }, fetchWindowIcons: false }) } catch { return [] }
    return list.map((s) => {
      const img = s.thumbnail
      if (!img || img.isEmpty?.()) return null
      return { id: s.id, data: `data:image/jpeg;base64,${img.toJPEG(70).toString('base64')}` }
    }).filter(Boolean).slice(0, 12)
  }

  // ---------- a Mac's screen, as video from Bridge AI Screen ----------
  // The capture page asks for a screen or window (bridge:remote-stream, with the size and rate it wants,
  // and whether it can decode H.264); bridgecapture stream takes it, as Bridge AI Screen's (or, handing
  // over, as the app's own: screenhelper.js), and what it sends goes to that page (bridge:remote-frame):
  // H.264 from the Mac's own encoder (its settings, then its frames, which the page decodes with
  // WebCodecs), or JPEG pictures where that can't be had. Only the capture window, and only while a
  // session needs it (need-capture, a session going on), may ask; or a page main.js lets
  // (mayStream: Watch a screen on macOS 14, in the window recording a meeting). A page that falls
  // behind: a JPEG is replaced by the newest; H.264's frames wait (up to 30), past that the ones until the
  // next key frame are dropped and one asked for. It stops when the page lets it go
  // (bridge:remote-stream-stop), when that page goes or loads afresh, or when it ends (the screen
  // locked, the window closed: bridge:remote-frame-end, with why).
  const streams = new Map() // sid -> { child, wc, inflight, latest, skipping }
  const FRAME_MAX = 32 * 1024 * 1024
  const MAX_WAITING = 30
  let neededAt = 0 // the server's last need-capture
  const liveCapture = (wc) => !!capture && !capture.isDestroyed() && wc === capture.webContents && (seen || Date.now() - neededAt < 120_000)
  function streamStart(wc, o = {}) {
    if (!H) return Promise.resolve({ error: 'unavailable' })
    lookAgain()
    if (lock.locked === true) return Promise.resolve({ error: 'locked', why: 'The screen is locked.' })
    if (streams.size >= 8) return Promise.resolve({ error: 'busy', why: 'Too many screen streams open at once.' })
    const id = String(o.id || '')
    if (!/^(screen|window):\d+$/.test(id)) return Promise.resolve({ error: 'bad' })
    const n = (v, lo, hi, d) => Math.max(lo, Math.min(hi, Math.round(Number(v)) || d))
    const codec = o.codec === 'jpeg' ? 'jpeg' : 'h264'
    const sid = `s${Math.random().toString(36).slice(2, 10)}`
    const out = leftOut()
    const child = H.spawn('bridgecapture', ['stream', id, String(n(o.w, 16, 7680, 1920)), String(n(o.h, 16, 4320, 1200)), String(n(o.fps, 1, 60, 30)), String(n(o.quality, 10, 100, 75)), codec, ...(out.length ? ['--exclude', out.join(',')] : [])])
    // (A whole display's stream, whose pictures could show the companion and badge: its pictures go
    // to the page only once the helper has said it left them out, or the server knows it couldn't.
    // One window's stream shows that window alone.)
    // (epoch: the helper's filter the pictures arriving now were taken with, as it says before each
    // one's first; okFrom: the first that leaves out all it was asked to. A picture from before it is
    // never sent, a held one included.)
    const display = id.startsWith('screen:')
    const st = { child, wc, inflight: 0, latest: null, skipping: false, ended: false, out: out.join(','), display, cleared: !display || !out.length, failed: false, epoch: 1, okFrom: 0 }
    streams.set(sid, st)
    const send = (m) => { st.inflight++; try { wc.send('bridge:remote-frame', { sid, ...m }) } catch { stop(sid) } }
    const askKey = () => { try { child.stdin.write('key\n') } catch { /* gone */ } }
    // (After the filter changed: a key frame asked for again and again until one taken with the new
    // filter comes, rather than waiting for the encoder's own, up to 4 s away.)
    const wantKey = () => {
      if (st.keyTimer) return
      askKey()
      st.keyTimer = setInterval(() => { if (st.ended || !st.skipping) { clearInterval(st.keyTimer); st.keyTimer = null } else askKey() }, 250)
      st.keyTimer.unref?.()
    }
    st.flush = () => {
      if (st.config) { const f = st.config; st.config = null; send(f) }
      // (A JPEG picture from before the filter is just dropped: each one stands alone, so there's no
      // key frame to wait for, and nothing is asked again.)
      if (st.held) { const f = st.held; st.held = null; if (f.epoch >= st.okFrom) { if (st.inflight < 2) send(f); else st.latest = f } }
      if (st.skipping) wantKey()
    }
    const stale = (e) => st.cleared && e < st.okFrom
    if (!st.cleared) holdFor(st)
    const gone = () => end(null)
    const end = (why) => {
      if (st.ended) return
      st.ended = true
      clearTimeout(st.waitTimer)
      clearInterval(st.keyTimer)
      streams.delete(sid)
      if (st.failed) sayOverlay()
      try { wc.removeListener?.('destroyed', gone); wc.removeListener?.('did-navigate', gone) } catch { /* gone */ }
      try { child.kill('SIGTERM') } catch { /* gone */ }
      try { if (!wc.isDestroyed()) wc.send('bridge:remote-frame-end', { sid, why: why || null }) } catch { /* gone */ }
    }
    st.end = end
    st.next = () => {
      if (st.latest && st.inflight < 2) { const f = st.latest; st.latest = null; send(f) }
    }
    const take = (kind, b) => {
      if (kind === 4 && b.length >= 4) st.epoch = b.readUInt32BE(0)
      else if (kind === 1 && b.length >= 8) {
        const f = { kind: 'jpeg', w: b.readUInt32BE(0), h: b.readUInt32BE(4), data: Buffer.from(b.subarray(8)) }
        Object.defineProperty(f, 'epoch', { value: st.epoch })
        if (!st.cleared) st.held = f
        else if (stale(st.epoch)) return
        else if (st.inflight < 2) send(f); else st.latest = f
      } else if (kind === 2 && b.length >= 9) {
        const len = b[8]
        const f = { kind: 'config', w: b.readUInt32BE(0), h: b.readUInt32BE(4), codec: b.subarray(9, 9 + len).toString('latin1'), description: Buffer.from(b.subarray(9 + len)) }
        if (!st.cleared) st.config = f; else send(f)
      } else if (kind === 3 && b.length >= 9) {
        const key = b[0] === 1
        if (!st.cleared || stale(st.epoch)) { st.skipping = true; if (st.cleared) wantKey(); return }
        if (st.skipping && !key) return
        if (!key && st.inflight > MAX_WAITING) { st.skipping = true; askKey(); return }
        st.skipping = false
        send({ kind: 'chunk', key, ts: Number(b.readBigUInt64BE(1)), data: Buffer.from(b.subarray(9)) })
      }
    }
    let buf = Buffer.alloc(0)
    child.stdout.on('data', (d) => {
      buf = buf.length ? Buffer.concat([buf, d]) : d
      while (buf.length >= 5) {
        const len = buf.readUInt32BE(0)
        if (len < 1 || len > FRAME_MAX) return end('a picture that made no sense')
        if (buf.length < 4 + len) break
        take(buf[4], buf.subarray(5, 4 + len))
        buf = buf.subarray(4 + len)
      }
    })
    let said = ''
    return new Promise((resolve) => {
      let answered = false
      const answer = (v) => { if (!answered) { answered = true; resolve(v) } }
      const t = setTimeout(() => { answer({ error: 'slow', why: `${MAC ? 'macOS' : 'The system'} didn't start the screen within ${Math.round(listMs / 1000)} seconds` }); end('slow') }, listMs)
      child.stderr.on('data', (d) => {
        said += d
        for (let i = said.indexOf('\n'); i >= 0; i = said.indexOf('\n')) {
          const line = said.slice(0, i)
          said = said.slice(i + 1)
          let j = null
          try { j = JSON.parse(line) } catch { continue }
          // (What it left out, and found: one not found yet, told again a moment later.)
          if (Array.isArray(j.matched)) heardMatched(st, j)
          if (j.ready) { clearTimeout(t); answer({ sid, w: Number(j.w) || 0, h: Number(j.h) || 0, codec: j.codec === 'h264' ? 'h264' : 'jpeg' }) } else if (j.error) {
            if (j.error === 'not-allowed') helperScreen = false
            clearTimeout(t)
            answer({ error: j.error, why: String(j.why || '').slice(0, 200) || null })
            end(j.error)
          }
        }
      })
      child.on('error', (e) => { clearTimeout(t); answer({ error: 'failed', why: String(e?.message || e).slice(0, 200) }); end('failed') })
      child.on('close', () => { clearTimeout(t); answer({ error: 'failed', why: 'bridgecapture stopped' }); end(null) })
      // (Its page gone or loaded afresh: no one to draw it.)
      wc.on?.('destroyed', gone)
      wc.on?.('did-navigate', gone)
    })
  }
  // The page took one: the newest waiting goes next.
  function frameDone(sid) {
    const st = streams.get(sid)
    if (!st) return
    st.inflight = Math.max(0, st.inflight - 1)
    st.next()
  }
  function stop(sid) { streams.get(sid)?.end?.(null) }
  if (H && ipc) {
    ipc.handle('bridge:remote-stream', (e, o) => {
      const opts = o && typeof o === 'object' ? o : {}
      if (!liveCapture(e.sender) && !mayStream(e.sender, opts)) return { error: 'refused', why: 'Only the capture window takes the screen, while someone looks.' }
      return streamStart(e.sender, opts)
    })
    ipc.handle('bridge:remote-stream-stop', (e, sid) => { const st = streams.get(String(sid)); if (st && st.wc === e.sender) stop(String(sid)); return true })
    ipc.on('bridge:remote-frame-done', (e, sid) => { const st = streams.get(String(sid)); if (st && st.wc === e.sender) frameDone(String(sid)) })
  }

  // ---------- the capture page ----------
  // fresh: the server's page didn't connect (or say its screens) in time, so this one is closed and
  // another opened. A page that doesn't load (the server restarting just then) is loaded again a few
  // times, then closed; one that crashes or hangs is closed, and the next ask opens another. While
  // it's open, macOS doesn't put the app to sleep (App Nap) with its windows hidden.
  let napless = null
  const keepUp = (on) => {
    if (!power) return
    if (on && napless == null) napless = power.start('prevent-app-suspension')
    else if (!on && napless != null) { try { power.stop(napless) } catch { /* stopped */ } napless = null }
  }
  // A new token for a window that's open (its own spent: the server restarted, say): its page loads
  // again with it, and connects straight away.
  const pageAt = (token) => `${URL_BASE}/?${new URLSearchParams({ remote: 'capture', token: String(token || '').slice(0, 80) })}`
  function needCapture({ fresh = false, token = '' } = {}) {
    if (capture && !capture.isDestroyed()) {
      if (!fresh) { if (token && token !== capture.token) { capture.token = token; capture.loadURL(pageAt(token)).catch(() => {}) } return }
      try { capture.destroy() } catch { /* gone */ }
    }
    const w = new BrowserWindow({ show: false, width: 480, height: 320, title: 'Bridge AI screen sharing', skipTaskbar: true, webPreferences: { preload, contextIsolation: true, sandbox: true, backgroundThrottling: false, v8CacheOptions: 'none' } })
    capture = w
    w.token = token
    keepUp(true)
    const url = () => pageAt(w.token)
    const gone = () => { try { if (!w.isDestroyed()) w.destroy() } catch { /* gone */ } }
    let tries = 0
    w.on('page-title-updated', (e) => e.preventDefault())
    w.on('closed', () => { if (capture === w) { capture = null; keepUp(false) } })
    w.on('unresponsive', gone)
    w.webContents.on('render-process-gone', gone)
    w.webContents.on('did-fail-load', (_e, code, _desc, _url, main) => {
      if (main === false || code === -3) return // a frame's, or a load that was replaced
      if (++tries > 3) return gone()
      setTimeout(() => { if (!w.isDestroyed()) w.loadURL(url()).catch(() => {}) }, 1000 * tries)
    })
    w.loadURL(url()).catch(() => {})
  }
  function captureIdle() { if (capture && !capture.isDestroyed()) capture.destroy(); capture = null; keepUp(false) }

  // ---------- the badge ----------
  // Someone viewing: the display woken when it's asleep (they'd see nothing), and kept awake while
  // they do. Not while the screen is locked (that would only light the lock screen): once it's
  // unlocked, if they still are.
  let awake = null
  let seen = false
  function displayAwake() {
    const want = seen && lock.locked !== true
    if (want && awake == null) { try { wake() } catch { /* not here */ } awake = power ? power.start('prevent-display-sleep') : -1 }
    else if (!want && awake != null) { if (awake >= 0) try { power.stop(awake) } catch { /* stopped */ } awake = null }
  }
  function viewing(on) {
    if (on) { try { taken() } catch { /* only said */ } }
    seen = on
    displayAwake()
  }
  // While anyone sees this screen, or asks to (Ask Here First, answered on it).
  // While an agent has this screen the badge stays where it is (it can't be dragged over what the
  // agent clicks, nor away from where the server refuses clicks).
  const pin = () => { try { badge?.setMovable?.(!agentLive) } catch { /* gone */ } }
  let agentLive = false
  function sessions(list, asks) {
    viewing(Array.isArray(list) && list.length > 0)
    agentLive = Array.isArray(list) && list.some((x) => x?.kind === 'agent')
    const any = (Array.isArray(list) && list.length > 0) || (Array.isArray(asks) && asks.length > 0)
    if (!any) { if (badge && !badge.isDestroyed()) badge.destroy(); badge = null; return }
    if (badge && !badge.isDestroyed()) { pin(); if (asks?.length) badge.showInactive?.(); return }
    const wa = screen.getPrimaryDisplay().workArea
    const W = 520
    badge = new BrowserWindow({
      width: W, height: 58, x: Math.round(wa.x + (wa.width - W) / 2), y: wa.y + 10,
      frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
      alwaysOnTop: true, show: false, hasShadow: true, title: 'Bridge AI is being viewed',
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b1e25' : '#ffffff',
      webPreferences: { preload, contextIsolation: true, sandbox: true, v8CacheOptions: 'none' },
    })
    // (Above the companion, always: nothing an agent draws covers it.)
    badge.setAlwaysOnTop(true, 'screen-saver', 1)
    try { badge.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }) } catch { /* not here */ }
    // (Out of every picture of the screen: Windows' capture too.)
    try { badge.setContentProtection(true) } catch { /* not here */ }
    badge.on('page-title-updated', (e) => e.preventDefault())
    badge.on('closed', () => { badge = null; badgePlace(null); excludeNow() })
    badge.on('moved', () => badgePlace(badge))
    badge.once('ready-to-show', () => { badge?.showInactive(); pin(); badgePlace(badge); excludeNow(true) })
    badge.loadURL(`${URL_BASE}/?remote=badge`).catch(() => {})
  }
  // Where it is, for the server: an agent's click there is refused (the badge isn't in its screenshot).
  let badgeSaid = false
  function badgePlace(w) {
    const at = w && !w.isDestroyed() ? w.getBounds() : null
    // (Gone: said only when its place was.)
    if (!at && !badgeSaid) return
    badgeSaid = !!at
    try { Promise.resolve(fetch(`${URL_BASE}/api/remote/badge-at`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ at }) })).catch(() => {}) } catch { /* said next time */ }
  }

  // ---------- the companion ----------
  // One window over each display while an agent has this screen: see-through, never focused, every
  // click going through it. What it draws comes from the server's companion list, sent to each page
  // with that display's place (bridge:companion).
  const companions = new Map() // display id -> BrowserWindow
  let companionList = []
  let lingerTimer = null
  let stopKey = false
  const companionPage = () => `${URL_BASE}/?remote=companion`
  // Where the companion draws nothing: the badge and the app's own windows (the Pilot box, its
  // Approve), so nothing an agent draws covers what you read there.
  function avoidRects() {
    const list = []
    for (const w of [badge, ...(() => { try { return appWindows() || [] } catch { return [] } })()]) {
      try { if (w && !w.isDestroyed() && (w.isVisible?.() ?? true)) list.push(w.getBounds()) } catch { /* gone */ }
    }
    return list.slice(0, 20)
  }
  function tellCompanions() {
    for (const [id, w] of companions) {
      if (w.isDestroyed()) continue
      const d = screen.getAllDisplays().find((x) => String(x.id) === id)
      try { w.webContents.send('bridge:companion', { list: companionList, display: d ? d.bounds : null, avoid: avoidRects() }) } catch { /* loading */ }
    }
  }
  function companionWindow(d) {
    const b = d.bounds
    const w = new BrowserWindow({
      x: b.x, y: b.y, width: b.width, height: b.height, frame: false, transparent: true, hasShadow: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      focusable: false, skipTaskbar: true, alwaysOnTop: true, show: false, title: 'Bridge AI companion', backgroundColor: '#00000000', enableLargerThanScreen: true,
      ...(MAC ? { type: 'panel' } : {}),
      webPreferences: { preload, contextIsolation: true, sandbox: true, v8CacheOptions: 'none' },
    })
    // (Over other apps, below the badge.)
    w.setAlwaysOnTop(true, 'pop-up-menu')
    try { w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }) } catch { /* not here */ }
    w.setIgnoreMouseEvents(true)
    try { w.setContentProtection(true) } catch { /* not here */ }
    w.on('page-title-updated', (e) => e.preventDefault())
    w.on('closed', () => { if (companions.get(String(d.id)) === w) companions.delete(String(d.id)); excludeNow() })
    w.webContents.on('did-finish-load', () => tellCompanions())
    w.once('ready-to-show', () => { excludeNow(true); w.showInactive(); excludeNow(true) })
    w.loadURL(companionPage()).catch(() => {})
    return w
  }
  // The Computer Use Key's own tile (main.js, cukey.js): where the pointer is as the key goes down,
  // before any task has the screen (Listening…, then Getting your words…, or a moment of Bridge AI's
  // note: nothing heard), drawn by these same windows, as dictation's pill shows at once; gone once a
  // task has the screen (its own tile then) or the box comes up. o: { state, note, words, key } or
  // null (words: in Drive, what was heard, a moment before it starts; key: the key, to tap to cancel). The
  // windows stay a couple of minutes after, so the next press shows at once too.
  let keyEntry = null
  let serverList = []
  let warmUntil = 0
  let warmTimer = null
  function keyTile(o) {
    if (!MAC) return
    if (o && typeof o === 'object') {
      let at = null
      let display = null
      try { at = screen.getCursorScreenPoint(); display = screen.getDisplayNearestPoint(at).bounds } catch { /* no pointer: the top of the screen */ }
      keyEntry = { id: 'cu-key', key: true, name: 'Computer Use', state: typeof o.state === 'string' ? o.state : 'listening', keyNote: typeof o.note === 'string' ? o.note : null, words: typeof o.words === 'string' ? (o.words.length > 160 ? `${o.words.slice(0, 159)}…` : o.words) : null, keyMark: typeof o.key === 'string' ? o.key.slice(0, 20) : null, note: null, caption: null, at, display, ink: [], countdown: null, before: keyEntry?.before || serverList.map((x) => x.id) }
      warmUntil = Date.now() + 120_000
      clearTimeout(warmTimer)
      warmTimer = setTimeout(() => companion(serverList), 121_000)
      warmTimer.unref?.()
    } else keyEntry = null
    companion(serverList)
  }
  function companion(list) {
    const live = (Array.isArray(list) ? list : []).filter((x) => x && typeof x.id === 'string')
    serverList = live
    const was = companionList.filter((x) => !x.key)
    clearTimeout(lingerTimer)
    // (One that finished says Done, or why it stopped (Bridge AI's note), a moment before it goes.)
    const done = was.filter((x) => (x.state === 'done' || x.note) && !x.leaving && !live.some((y) => y.id === x.id)).map((x) => ({ ...x, countdown: null, leaving: true }))
    // (A task has the screen now, one that wasn't there as the key went down: its own tile, not the key's.)
    if (keyEntry && live.some((x) => !keyEntry.before.includes(x.id))) keyEntry = null
    companionList = [...live, ...done, ...(keyEntry ? [keyEntry] : [])]
    if (done.length) { lingerTimer = setTimeout(() => companion(live), lingerMs); lingerTimer.unref?.() }
    setStopKey(live.length > 0)
    keepUpShown(live.length > 0)
    // (Kept, drawing nothing, a while after the key's tile went: the next press shows at once.)
    if (!companionList.length && MAC && companions.size && Date.now() < warmUntil) { tellCompanions(); return }
    // (Only where its window can be left out of the screen's pictures, a Mac's: on Windows and Linux
    // nothing is drawn over the screen, and the Pilot box, the phone and the cards show each step.)
    if (!companionList.length || !MAC) {
      for (const w of companions.values()) if (!w.isDestroyed()) w.destroy()
      companions.clear()
      excludeNow()
      return
    }
    const ds = screen.getAllDisplays()
    let made = false
    for (const d of ds) if (!companions.has(String(d.id)) || companions.get(String(d.id)).isDestroyed()) { companions.set(String(d.id), companionWindow(d)); made = true }
    // (Left out of the stream as they're made, before anything shows in them; again once shown.)
    if (made) excludeNow()
    for (const [id, w] of companions) {
      const d = ds.find((x) => String(x.id) === id)
      if (!d) { if (!w.isDestroyed()) w.destroy(); companions.delete(id) } else if (!w.isDestroyed()) { const b = w.getBounds(); if (b.x !== d.bounds.x || b.y !== d.bounds.y || b.width !== d.bounds.width || b.height !== d.bounds.height) w.setBounds(d.bounds) }
    }
    tellCompanions()
  }
  // The windows left out of every picture of the screen: the companion's and the badge.
  function leftOut() { return [...companions.values(), badge].filter((w) => w && !w.isDestroyed()).map(windowId).filter((n) => Number.isInteger(n) && n > 0).sort((a, b) => a - b) }
  // Told to every stream going, each time (shown since, or not found by the helper yet: again). A
  // display's stream asked to leave out one it wasn't: its pictures wait until the helper says.
  function excludeNow(again = false) {
    const ids = leftOut().join(',')
    for (const st of streams.values()) {
      if (st.out === ids && !again) continue
      const added = ids.split(',').filter(Boolean).some((x) => !String(st.out || '').split(',').includes(x))
      st.out = ids
      st.tries = 0
      if (added && st.display && !st.failed) { st.cleared = false; holdFor(st) }
      try { st.child.stdin.write(`exclude ${ids}\n`) } catch { /* gone */ }
    }
  }
  // A stream said what it found of what it was asked to leave out: one it didn't find yet (the
  // window not on the system's list yet) is asked for again, a few times, a moment apart.
  // Still not found after those (or nothing said within 2 s): the server is told, and shows agents no
  // picture of the screen until it is (never a picture they could read the badge or the drawings
  // in); found, told so. The server hears it on every report, as the app starts and whenever it
  // asks (overlay?), so it can't stick either way; one window's stream doesn't count.
  const overlayNow = () => ![...streams.values()].some((st) => st.display && !st.ended && st.failed)
  const sayOverlay = () => post('/api/remote/overlay-hidden', { ok: overlayNow() }).catch(() => {})
  function holdFor(st) {
    clearTimeout(st.waitTimer)
    st.waitTimer = setTimeout(() => { if (!st.ended && !st.cleared) failed(st) }, 2000)
    st.waitTimer.unref?.()
  }
  // (Pictures again only once the server knows: it shows agents none from then.)
  function failed(st) {
    st.failed = true
    clearTimeout(st.waitTimer)
    Promise.resolve(sayOverlay()).finally(() => { if (!st.ended && !st.cleared) { st.okFrom = 0; st.cleared = true; st.flush?.() } })
  }
  function heardMatched(st, j) {
    if (!st.display) return
    const want = String(st.out || '').split(',').filter(Boolean).map(Number)
    const found = new Set(j.matched.map(Number))
    st.matched = [...found]
    if (!want.length || want.every((x) => found.has(x))) {
      st.tries = 0
      st.failed = false
      clearTimeout(st.waitTimer)
      // (The helper's filter from then on leaves them out: pictures from before it never go.)
      st.okFrom = Number.isInteger(j.epoch) ? j.epoch : st.epoch
      sayOverlay()
      if (!st.cleared) { st.cleared = true; st.flush?.() }
      return
    }
    if (st.ended) return
    if ((st.tries || 0) >= 4) { failed(st); return }
    st.tries = (st.tries || 0) + 1
    holdFor(st)
    setTimeout(() => { if (!st.ended) { try { st.child.stdin.write(`exclude ${st.out}\n`) } catch { /* gone */ } } }, 250).unref?.()
  }
  // An app window shown, moved or sized while an agent has the screen: the companion keeps clear of
  // where it is now.
  function windowsChanged() { if (companions.size) tellCompanions() }
  // While an agent has the screen, the badge and the companion stay shown (hidden, by ⌘H or anything
  // else: shown again).
  let keepShown = null
  function keepUpShown(on) {
    if (!on) { clearInterval(keepShown); keepShown = null; return }
    if (keepShown) return
    keepShown = setInterval(() => {
      for (const w of [badge, ...companions.values()]) { try { if (w && !w.isDestroyed() && w.isVisible?.() === false) w.showInactive() } catch { /* gone */ } }
    }, 1000)
    keepShown.unref?.()
  }
  // The Stop key: while an agent has this screen only.
  // (Whether it took is told to the server, so Screen Pilot and Settings say Esc twice alone when
  // another app holds it; a stop that doesn't reach the server is tried again, then said.)
  function post(pathname, body) { try { return Promise.resolve(fetch(`${URL_BASE}${pathname}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })) } catch (e) { return Promise.reject(e) } }
  async function stopNow() {
    for (let i = 0; i < 2; i++) {
      try { const r = await post('/api/remote/stop-agents', {}); if (!r || r.status < 400) return } catch { /* again */ }
    }
    try { notify('Bridge AI couldn\'t stop the agent', 'Press Esc twice, or Stop on the bar at the top of the screen.') } catch { /* none */ }
  }
  function setStopKey(on) {
    if (!globalShortcut || on === stopKey) return
    stopKey = on
    let ok = null
    try {
      if (on) { ok = !!globalShortcut.register(STOP_KEY, () => { stopNow() }); if (!ok) stopKey = false } else globalShortcut.unregister(STOP_KEY)
    } catch { stopKey = false; ok = false }
    if (on) post('/api/remote/stop-key', { ok }).catch(() => {})
  }

  // ---------- a project's app, drawn off screen ----------
  function pageStart({ session: sid, port, w, h, rate }) {
    if (pages.has(sid) || !(port > 1023 && port < 65536)) return
    const origin = `http://localhost:${port}`
    const ses = session.fromPartition('persist:bridge-preview')
    // It asks for nothing (no mic, no camera, no notifications): it's shown on a phone.
    ses.setPermissionRequestHandler((_wc, _p, cb) => cb(false))
    const win = new BrowserWindow({ show: false, width: w, height: h, useContentSize: true, webPreferences: { offscreen: true, session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, v8CacheOptions: 'none' } })
    const p = { win, port, w, h, latest: null, sent: 0, timer: null, busy: false, rate: Math.max(1, Math.min(10, Number(rate) || 2)) }
    pages.set(sid, p)
    const wc = win.webContents
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    // It stays on its own app: a link elsewhere isn't followed, nor a redirect; and nothing in it (a
    // frame) goes to anything else on this computer (Bridge AI's own page, another local server).
    const own = (url) => { try { const o = new URL(url).origin; return o === origin || o === `http://127.0.0.1:${port}` } catch { return false } }
    const local = (url) => {
      try {
        const h = new URL(url).hostname.toLowerCase().replace(/\.$/, '')
        return /^(localhost|.*\.localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0|\[::\]|\[::ffff:(?:7f[0-9a-f]{2}:[0-9a-f]{1,4}|0:0|127\.\d+\.\d+\.\d+|0\.0\.0\.0)\])$/i.test(h)
      } catch { return true }
    }
    const SAFE_SUB = new Set(['http:', 'https:', 'about:', 'blob:', 'data:'])
    const away = (url, main) => {
      if (main) return !own(url)
      try { if (!SAFE_SUB.has(new URL(url).protocol)) return true } catch { return true }
      return local(url) && !own(url)
    }
    wc.on('will-navigate', (e, url) => { if (!own(e.url || url)) e.preventDefault() })
    wc.on('will-redirect', (e, url, _inPlace, main) => { if (away(e.url || url, e.isMainFrame ?? main)) e.preventDefault() })
    wc.on('will-frame-navigate', (e) => { if (away(e.url, e.isMainFrame)) e.preventDefault() })
    wc.setFrameRate(Math.min(30, p.rate * 4))
    const flush = () => {
      p.timer = null
      if (!p.latest || p.busy || !pages.has(sid)) return
      const wait = 1000 / p.rate - (Date.now() - p.sent)
      if (wait > 0) { p.timer = setTimeout(flush, wait); return }
      const image = p.latest
      p.latest = null
      let q = 84
      let jpg = image.toJPEG(q)
      while (jpg.length > MAX_FRAME && q > 30) { q -= 12; jpg = image.toJPEG(q) }
      const { width, height } = image.getSize()
      p.busy = true
      p.sent = Date.now()
      fetch(`${URL_BASE}/api/remote/sessions/${encodeURIComponent(sid)}/frame`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg', 'x-frame-w': String(width), 'x-frame-h': String(height) }, body: jpg })
        .then((r) => { if (r.status === 404) pageStop({ session: sid }) }, () => {})
        .finally(() => { p.busy = false; if (p.latest && !p.timer) p.timer = setTimeout(flush, 1000 / p.rate) })
    }
    wc.on('paint', (_e, _dirty, image) => { p.latest = image; if (!p.timer) p.timer = setTimeout(flush, 0) })
    win.loadURL(`${origin}/`).catch(() => {})
  }
  // Another address of the same app (the Preview tab's address bar).
  function pageGo({ session: sid, path }) {
    const p = pages.get(sid)
    if (!p || typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return
    p.win.loadURL(`http://localhost:${p.port}${path}`).catch(() => {})
  }
  function pageResize({ session: sid, w, h }) { const p = pages.get(sid); if (!p) return; p.w = w; p.h = h; p.win.setContentSize(w, h) }
  function pageStop({ session: sid }) { const p = pages.get(sid); if (!p) return; pages.delete(sid); clearTimeout(p.timer); try { p.win.destroy() } catch { /* gone */ } }
  const BUTTON = ['left', 'middle', 'right']
  function pageInput({ session: sid, evs }) {
    const p = pages.get(sid)
    if (!p || !Array.isArray(evs)) return
    const wc = p.win.webContents
    for (const ev of evs) {
      const x = Math.round((ev.x ?? 0.5) * p.w)
      const y = Math.round((ev.y ?? 0.5) * p.h)
      if (ev.t === 'move') wc.sendInputEvent({ type: 'mouseMove', x, y })
      else if (ev.t === 'down' || ev.t === 'up') wc.sendInputEvent({ type: ev.t === 'down' ? 'mouseDown' : 'mouseUp', x, y, button: BUTTON[ev.b] || 'left', clickCount: 1 })
      else if (ev.t === 'wheel') wc.sendInputEvent({ type: 'mouseWheel', x, y, deltaX: -ev.dx, deltaY: -ev.dy, canScroll: true })
      else if (ev.t === 'key') { const k = keyFor(ev.code, 'electron'); if (k) wc.sendInputEvent({ type: ev.down ? 'keyDown' : 'keyUp', keyCode: k }) }
      else if (ev.t === 'text') for (const ch of String(ev.s)) wc.sendInputEvent({ type: 'char', keyCode: ch })
    }
  }

  // ---------- another computer's screen, in a window of its own ----------
  // sizes: where each was left ({ get(key), set(key, bounds) }, kept in the app's own folder).
  function view({ machine = null, name = '', near = null } = {}) {
    const key = machine || ''
    const have = views.get(key)
    if (have && !have.isDestroyed()) { have.show(); have.focus(); return have }
    const display = near ? screen.getDisplayMatching(near) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const was = sizes?.get(key)
    // Left somewhere that's still on a display: there again, as you sized it.
    const kept = was && Number.isFinite(was.width) && screen.getAllDisplays().some((d) => meets(d.workArea, was)) ? was : null
    // (Whole on that screen, never bigger than it: onscreen.js.)
    const at = onscreen.fitOn(screen, kept || fitWindow(display.workArea, 16, 10, { w: 0, h: 52 }))
    const w = new BrowserWindow({
      x: at.x, y: at.y, width: at.width, height: at.height, minWidth: 480, minHeight: 320,
      title: `${String(name || 'Screen').slice(0, 60)}'s Screen · Bridge AI`,
      ...(MAC ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 17 } } : { autoHideMenuBar: true }),
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f1115' : '#eef0f3',
      show: false,
      webPreferences: { preload, contextIsolation: true, sandbox: true, v8CacheOptions: 'none' },
    })
    w.userSized = !!kept
    // A resize of your own (not the fit below): kept, and the window isn't fitted again.
    w.on('will-resize', () => { w.userSized = true })
    const keep = () => { if (!w.isDestroyed() && !w.isMinimized() && !w.isFullScreen?.()) sizes?.set(key, w.getNormalBounds ? w.getNormalBounds() : w.getBounds()) }
    w.on('resized', () => { if (w.userSized) keep() })
    w.on('moved', () => { if (w.userSized) keep() })
    w.on('close', keep)
    w.once('ready-to-show', () => w.show())
    w.on('closed', () => { if (views.get(key) === w) views.delete(key) })
    w.loadURL(`${URL_BASE}/?remote=view&${new URLSearchParams({ ...(machine ? { machine } : {}), name: String(name || '').slice(0, 80) })}`).catch(() => {})
    views.set(key, w)
    return w
  }
  // The page knows that screen's shape (w x h, its toolbar chrome px tall): the window takes it, on
  // the display it's on, unless you've sized it yourself.
  function fit(win, { w, h, chrome = 52 } = {}) {
    if (!win || win.isDestroyed() || win.userSized || win.isFullScreen?.() || win.isMaximized?.() || !(w > 0) || !(h > 0)) return false
    const outer = win.getBounds()
    const inner = win.getContentBounds ? win.getContentBounds() : outer
    const frame = { w: outer.width - inner.width, h: outer.height - inner.height }
    const area = screen.getDisplayMatching(outer).workArea
    win.setBounds(fitWindow(area, w, h, { w: frame.w, h: frame.h + Math.max(0, Math.min(200, Number(chrome) || 0)) }))
    return true
  }

  function onEvent(ev) {
    if (!ev || typeof ev.t !== 'string') return
    if (ev.t === 'need-capture') { neededAt = Date.now(); needCapture({ fresh: ev.fresh === true, token: typeof ev.token === 'string' ? ev.token : '' }) }
    else if (ev.t === 'reopen') setTimeout(restart, 500) // (the server tells the device first)
    else if (ev.t === 'allow-screen') { if (MAC) allowScreen() }
    else if (ev.t === 'capture-idle') captureIdle()
    else if (ev.t === 'sessions') sessions(ev.list, ev.asks)
    else if (ev.t === 'companion') companion(ev.list)
    // (The server saying it's off turns it off here, nothing kept: never an answer to the app's question.)
    else if (ev.t === 'control') { serverWord = !!ev.on; if (!ev.on) { control = false; if (controlKept && controlKept.get() === true) keep(false) } else if (!controlKept) control = true; else if (controlKept.get() === undefined) onControlAsk() }
    // A phone's answer to the app's question, passed on by the server (main.js takes it only from a
    // phone it kept as it asked: controlask.js).
    else if (ev.t === 'control-answer') onControlAnswer(ev)
    else if (ev.t === 'page-start') pageStart(ev)
    else if (ev.t === 'page-input') pageInput(ev)
    else if (ev.t === 'page-resize') pageResize(ev)
    else if (ev.t === 'page-go') pageGo(ev)
    else if (ev.t === 'page-stop') pageStop(ev)
    else if (ev.t === 'lock?') { const n = lock.n; lookAgain(); if (lock.n === n) tellLock() }
    else if (ev.t === 'overlay?') sayOverlay()
  }
  // (As the app starts: whether what it shows over the screen is left out of its pictures, said.)
  sayOverlay()
  return { onEvent, keyTile, sources, thumbs, permission, view, fit, isView: (w) => [...views.values()].includes(w), isCapture: (wc) => liveCapture(wc), controlOn: controlNow, serverSaysControl: () => serverWord, setControl: (on) => keep(on), windows: () => [capture, badge, ...views.values(), ...companions.values()].filter(Boolean), locked: () => lock.locked, streamStart, frameDone, streams: () => streams.size, leftOut, companions: () => [...companions.values()], windowsChanged, STOP_KEY }
}

module.exports = { create, fitWindow, displayFor, STOP_KEY }
