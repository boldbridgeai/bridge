// On This Mac, in the app itself (Settings › You › On This Mac; server/index.js /api/mac): the Tools
// key, the Computer Use key and the menu bar only.
//   The Tools key: off unless you pick one, from a few that macOS and its own apps don't use (TOOLS_KEYS,
//   the server's list too). Pressed in any app, Bridge AI comes forward at Tools. A key another app
//   holds isn't Bridge AI's to take: it says so (said), and you pick another.
//   The Computer Use Key: on unless you turn it off, one of PILOT_KEYS (⌥⇧Space first, by dictation's
//   ⌥Space; nothing of macOS's or its own apps' uses any of them: server/index.js). Heard as
//   dictation's key is (o.listen: native/bridgekeys' hotkey, pressed and let go, no permission), and
//   told apart the same way (HOLD_MS): held, Bridge AI comes forward with the Computer Use box
//   listening (pilotDown), and as it's let go (pilotUp) what you said is the task, which starts
//   (the box first lists what's missing, if anything is, and carries on once it's done); tapped, the
//   box opens to type in (openPilot). Where it can't be heard let go (o.listen missing or failing to
//   start), Electron's globalShortcut: a press is a tap.
//   The menu bar only: no Dock icon, Bridge AI in the menu bar alone, with its windows as ever (the
//   menu bar's Open Bridge AI, the show-or-hide key, or opening the app bring them forward). Only
//   while the menu bar has Bridge AI: off, the Dock icon is back, so there's always a way in.
// What's asked comes with the card's look at /api/calls (main.js placeFloat: c.mac and c.menuBar),
// once Bridge AI's server says what it wants, and again whenever that changes; what came of it is
// told back to the server (report), for Settings on the computer and the phone.
//
// create({ app, globalShortcut, platform, openTools, openPilot, pilotDown, pilotUp, listen, now,
// report }): Electron's (a test's stand-ins); openTools(): the main window in front, at Tools;
// openPilot(): in front with the Computer Use box; pilotDown(at), pilotUp(at): the Computer Use Key held
// (from at, when it went down) and let go; listen({ code, mods, onDown, onUp, onState }): a key heard
// down and up (dictation.js helperSource: { stop() }), or null; report(said): what's on now and what
// couldn't be. Returns { apply(calls), said(), stop() }.
const TOOLS_KEYS = ['Control+Alt+T', 'Control+Alt+Command+T', 'Shift+Alt+Command+T']
const PILOT_KEYS = ['Alt+Shift+Space', 'Control+Alt+Command+Space', 'Control+Alt+Command+P']
// Each as native/bridgekeys takes it: macOS's key code and Carbon's modifiers (shared/dictation/keys.js
// macKey, which the tests check these against).
const PILOT_CODES = { 'Alt+Shift+Space': { code: 49, mods: 2048 | 512 }, 'Control+Alt+Command+Space': { code: 49, mods: 4096 | 2048 | 256 }, 'Control+Alt+Command+P': { code: 35, mods: 4096 | 2048 | 256 } }
// Held this long, it's a hold (the task said); let go sooner, a tap (the box). Dictation's own
// (src/dictation/controller.js HOLD_MS).
const HOLD_MS = 300

function create(o = {}) {
  const MAC = (o.platform || process.platform) === 'darwin'
  // A key of the app's, from any app: registered now (key), wanted, and false when another app holds it.
  const keyed = (run) => {
    const k = { key: null, wanted: null, ok: null }
    k.set = (want) => {
      if (want === k.wanted) return
      if (k.key) { try { o.globalShortcut.unregister(k.key) } catch { /* gone */ } }
      k.key = null
      k.wanted = want
      k.ok = null
      if (!want) return
      try { k.ok = !!o.globalShortcut.register(want, () => run()) } catch { k.ok = false }
      if (k.ok) k.key = want
    }
    k.stop = () => { if (k.key) { try { o.globalShortcut.unregister(k.key) } catch { /* gone */ } } k.key = null }
    return k
  }
  const tools = keyed(() => o.openTools?.())
  // The Computer Use Key, heard down and up where it can be (held), else as a press (keyed).
  const now = o.now || Date.now
  const held = () => {
    const k = { wanted: null, ok: null, src: null, timer: null, holding: false, fallback: null }
    const down = (at) => {
      if (k.timer || k.holding) return // (held down, it repeats)
      const t = typeof at === 'number' ? at : now()
      k.timer = setTimeout(() => { k.timer = null; k.holding = true; o.pilotDown?.(t) }, HOLD_MS)
    }
    const up = (at) => {
      if (k.timer) { clearTimeout(k.timer); k.timer = null; o.openPilot?.(); return }
      if (k.holding) { k.holding = false; o.pilotUp?.(typeof at === 'number' ? at : now()) }
    }
    const halt = () => {
      clearTimeout(k.timer)
      k.timer = null
      if (k.holding) { k.holding = false; o.pilotUp?.(now()) }
      if (k.src) { try { k.src.stop() } catch { /* gone */ } }
      k.src = null
      k.fallback?.stop()
      k.fallback = null
    }
    k.set = (want) => {
      if (want === k.wanted) return
      halt()
      k.wanted = want
      k.ok = null
      if (!want) return
      const c = PILOT_CODES[want]
      // (Pressed only: a tap.)
      const pressOnly = () => { k.fallback = keyed(() => o.openPilot?.()); k.fallback.set(want); k.ok = k.fallback.ok }
      if (!c || typeof o.listen !== 'function') { pressOnly(); return }
      try {
        k.src = o.listen({ code: c.code, mods: c.mods, onDown: down, onUp: up,
          onState: (st) => {
            if (k.wanted !== want) return
            if (st?.ready) k.ok = true
            else if (st?.error) { k.ok = false; if (st.error !== 'taken' && !st.by) { if (k.src) { try { k.src.stop() } catch { /* gone */ } } k.src = null; pressOnly() } }
            tell()
          } })
        if (!k.src) pressOnly()
      } catch { k.src = null; pressOnly() }
    }
    k.stop = halt
    return k
  }
  const pilot = held()
  let hidden = false
  let told = null
  const said = () => ({ toolsKey: tools.wanted, toolsKeyOk: tools.ok, pilotKey: pilot.wanted, pilotKeyOk: pilot.ok, dockHidden: hidden })
  const tell = () => { const s = JSON.stringify(said()); if (s !== told) { told = s; o.report?.(said()) } }
  function setDock(hide) {
    if (hide === hidden || !o.app?.dock) return
    hidden = hide
    try { if (hide) o.app.dock.hide(); else o.app.dock.show() } catch { /* as it was */ }
  }
  return {
    // What /api/calls says now: { menuBar, mac: { toolsKey, dockHidden } }.
    apply(c) {
      if (!MAC || !c || typeof c !== 'object') return
      tools.set(TOOLS_KEYS.includes(c.mac?.toolsKey) ? c.mac.toolsKey : null)
      pilot.set(PILOT_KEYS.includes(c.mac?.pilotKey) ? c.mac.pilotKey : null)
      setDock(c.mac?.dockHidden === true && c.menuBar !== false)
      // (A server that hasn't heard since it started is told again.)
      if (c.mac?.heard === false) told = null
      tell()
    },
    said,
    // Whether the Dock icon is hidden now: a window brought forward has the app come forward with it.
    hidden: () => hidden,
    stop() { tools.stop(); pilot.stop() },
  }
}

module.exports = { create, TOOLS_KEYS, PILOT_KEYS, PILOT_CODES, HOLD_MS }
