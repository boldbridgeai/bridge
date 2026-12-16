// On This Mac, in the app itself (Settings › You › On This Mac; server/index.js /api/mac): the Tools
// key, the Computer Use key and the menu bar only.
//   The Tools key: off unless you pick one, from a few that macOS and its own apps don't use (TOOLS_KEYS,
//   the server's list too). Pressed in any app, Bridge AI comes forward at Tools. A key another app
//   holds isn't Bridge AI's to take: it says so (said), and you pick another.
//   The Computer Use key: on unless you turn it off, one of PILOT_KEYS (⌃⌥⌘P first: nothing of macOS's
//   or its own apps' uses it; ⌥⌘Space is Finder's search). Pressed in any app, Bridge AI comes forward
//   with the Computer Use box open: it only opens the box, nothing starts until you say what to do.
//   The menu bar only: no Dock icon, Bridge AI in the menu bar alone, with its windows as ever (the
//   menu bar's Open Bridge AI, the show-or-hide key, or opening the app bring them forward). Only
//   while the menu bar has Bridge AI: off, the Dock icon is back, so there's always a way in.
// What's asked comes with the card's look at /api/calls (main.js placeFloat: c.mac and c.menuBar),
// once Bridge AI's server says what it wants, and again whenever that changes; what came of it is
// told back to the server (report), for Settings on the computer and the phone.
//
// create({ app, globalShortcut, platform, openTools, openPilot, report }): Electron's (a test's
// stand-ins); openTools(): the main window in front, at Tools; openPilot(): in front with the Computer
// Use box; report(said): what's on now and what couldn't be. Returns { apply(calls), said(), stop() }.
const TOOLS_KEYS = ['Control+Alt+T', 'Control+Alt+Command+T', 'Shift+Alt+Command+T']
const PILOT_KEYS = ['Control+Alt+Command+P', 'Shift+Alt+Command+P', 'Control+Shift+Command+P']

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
  const pilot = keyed(() => o.openPilot?.())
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

module.exports = { create, TOOLS_KEYS, PILOT_KEYS }
