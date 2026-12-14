// On This Mac, in the app itself (Settings › You › On This Mac; server/index.js /api/mac): the Tools
// key and the menu bar only.
//   The Tools key: off unless you pick one, from a few that macOS and its own apps don't use (TOOLS_KEYS,
//   the server's list too). Pressed in any app, Bridge AI comes forward at Tools. A key another app
//   holds isn't Bridge AI's to take: it says so (said), and you pick another.
//   The menu bar only: no Dock icon, Bridge AI in the menu bar alone, with its windows as ever (the
//   menu bar's Open Bridge AI, the show-or-hide key, or opening the app bring them forward). Only
//   while the menu bar has Bridge AI: off, the Dock icon is back, so there's always a way in.
// What's asked comes with the card's look at /api/calls (main.js placeFloat: c.mac and c.menuBar),
// once Bridge AI's server says what it wants, and again whenever that changes; what came of it is
// told back to the server (report), for Settings on the computer and the phone.
//
// create({ app, globalShortcut, platform, openTools, report }): Electron's (a test's stand-ins);
// openTools(): the main window in front, at Tools; report(said): what's on now and what couldn't be.
// Returns { apply(calls), said(), stop() }.
const TOOLS_KEYS = ['Control+Alt+T', 'Control+Alt+Command+T', 'Shift+Alt+Command+T']

function create(o = {}) {
  const MAC = (o.platform || process.platform) === 'darwin'
  let key = null // registered now
  let keyWanted = null
  let keyOk = null // false: another app holds it
  let hidden = false
  let told = null
  const said = () => ({ toolsKey: keyWanted, toolsKeyOk: keyOk, dockHidden: hidden })
  const tell = () => { const s = JSON.stringify(said()); if (s !== told) { told = s; o.report?.(said()) } }
  function setKey(want) {
    if (want === keyWanted) return
    if (key) { try { o.globalShortcut.unregister(key) } catch { /* gone */ } }
    key = null
    keyWanted = want
    keyOk = null
    if (!want) return
    try { keyOk = !!o.globalShortcut.register(want, () => o.openTools?.()) } catch { keyOk = false }
    if (keyOk) key = want
  }
  function setDock(hide) {
    if (hide === hidden || !o.app?.dock) return
    hidden = hide
    try { if (hide) o.app.dock.hide(); else o.app.dock.show() } catch { /* as it was */ }
  }
  return {
    // What /api/calls says now: { menuBar, mac: { toolsKey, dockHidden } }.
    apply(c) {
      if (!MAC || !c || typeof c !== 'object') return
      const want = TOOLS_KEYS.includes(c.mac?.toolsKey) ? c.mac.toolsKey : null
      setKey(want)
      setDock(c.mac?.dockHidden === true && c.menuBar !== false)
      // (A server that hasn't heard since it started is told again.)
      if (c.mac?.heard === false) told = null
      tell()
    },
    said,
    // Whether the Dock icon is hidden now: a window brought forward has the app come forward with it.
    hidden: () => hidden,
    stop() { if (key) { try { o.globalShortcut.unregister(key) } catch { /* gone */ } } key = null },
  }
}

module.exports = { create, TOOLS_KEYS }
