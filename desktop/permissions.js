// What the operating system asks Bridge AI about, from the app's own side: the ones only the app can
// ask for and see, because it's the process macOS (or Windows) asks about (the microphone,
// Accessibility, Input Monitoring for a lone dictation key, notifications). main.js hands them to the
// page as bridgeApp.permission (preload.js), and the page shows them all one way
// (src/permissions.js, src/components/PermissionFix.jsx). The rest (Calendars, Full Disk Access, the
// folders, Automation) are the server's: it's the one reading them (server/fixes.js).
// On a Mac, Screen Recording, Accessibility and Input Monitoring are Bridge AI's own, read and asked
// for through its tools run as the app's own (desktop/screenhelper.js, one app), and never reset or
// turned off here: Reset and ask again isn't offered for them (remove Bridge AI with − in System
// Settings, and allow it again, if one shows as on and doesn't take).
//
// For each, in this order:
//   ask     the system's own question when there is one (macOS asks once: askForMediaAccess for the
//           microphone, the Accessibility prompt); when it has already answered, or has no question
//           to ask, its page of System Settings, with the tile beside it (main.js showTile)
//   status  'ok', 'ask' (not asked yet), 'denied', 'restricted' or 'unknown' (nothing says), looked up
//           without asking anything
//   reset   macOS's answer forgotten for this app only (tccutil, no password), then asked again: for
//           an answer that shows as on and doesn't take (one kept from a build signed differently: up
//           to 3.4.2 the app was signed ad hoc)
// Everything it uses comes in (create's options), so the tests stand in for macOS.
const SECURITY = 'x-apple.systempreferences:com.apple.preference.security'
const MAC_PANE = {
  microphone: `${SECURITY}?Privacy_Microphone`,
  screen: `${SECURITY}?Privacy_ScreenCapture`,
  accessibility: `${SECURITY}?Privacy_Accessibility`,
  'input-monitoring': `${SECURITY}?Privacy_ListenEvent`,
  notifications: 'x-apple.systempreferences:com.apple.Notifications-Settings.extension',
}
const WIN_PANE = { microphone: 'ms-settings:privacy-microphone', notifications: 'ms-settings:notifications' }
// What macOS files each under (tccutil's names). Accessibility's ⌘V is also PostEvent, which the
// helper that pastes looks at (native/bridgekeys.swift).
const TCC = { microphone: ['Microphone'], screen: ['ScreenCapture'], accessibility: ['Accessibility', 'PostEvent'], 'input-monitoring': ['ListenEvent'] }

// platform: process.platform. systemPreferences: Electron's. openExternal(url): opens System Settings
// (or Windows Settings). tccutil(args): runs /usr/bin/tccutil, for the microphone only. bundleId():
// this app's, or null (from source it's Electron's, whose answers aren't Bridge AI's to forget).
// showTile(kind): the tile beside System Settings. paste(): whether pasting where you're
// typing can work here (dictation.js), which is what Accessibility is for, with control() (Remote
// Screen and Preview: your other devices may control this computer) and anywhere() (Ask From Any App
// reads what's selected in the app you ask from, and pastes its answer there). lone(): a lone
// dictation key (Fn, the right ⌥) is picked, which is all Input Monitoring is for. helper: Bridge AI's
// tools ({ status(), ask(what) }: screenhelper.js), which read and ask for Bridge AI itself (none:
// they're never on). onChange(): something may have changed (main.js tells the server).
function create({ platform = process.platform, systemPreferences, openExternal, tccutil, bundleId = () => null, showTile = async () => false, paste = () => false, control = () => false, anywhere = () => false, lone = () => false, helper = null, settleMs = 350, onChange = () => {} }) {
  const MAC = platform === 'darwin'
  const WIN = platform === 'win32'
  // macOS shows its Accessibility (and Input Monitoring) question once per run at most; after that, its page.
  let askedScreen = false
  let askedAx = false
  let askedListen = false
  const kinds = () => (MAC ? ['microphone', ...(helper ? ['screen'] : []), ...(paste() || control() || anywhere() ? ['accessibility'] : []), ...(lone() && helper ? ['input-monitoring'] : []), 'notifications'] : WIN ? ['microphone', 'notifications'] : [])
  // What Bridge AI may do now, looked at without asking ({} without its tools).
  const said = async () => (helper ? (await Promise.resolve(helper.status({ fresh: true })).catch(() => null)) || {} : {})
  // Listening to keys is allowed with Input Monitoring, or Accessibility, which covers it.
  const listening = async () => { const s = await said(); return !!(s.accessibility || s.listen) }
  const media = () => {
    const s = systemPreferences.getMediaAccessStatus('microphone')
    return s === 'granted' ? 'ok' : s === 'not-determined' ? 'ask' : s === 'restricted' ? 'restricted' : 'denied'
  }
  // (Accessibility can be looked at and asked for whenever something asks, as Computer Use's
  // first-run list does, though Settings lists it only once something here uses it.)
  const askable = (kind) => kinds().includes(kind) || (MAC && !!helper && kind === 'accessibility')
  function status(kind) {
    if (!askable(kind)) return null
    if (kind === 'microphone') return media()
    // (On, and the running app can't record with it yet: 'restart', said with Restart Bridge AI.)
    if (kind === 'screen') return said().then((s) => (s.screen ? (s.usable === false ? 'restart' : 'ok') : askedScreen ? 'denied' : 'ask'))
    if (kind === 'accessibility') return said().then((s) => (s.accessibility ? 'ok' : askedAx ? 'denied' : 'ask'))
    if (kind === 'input-monitoring') return listening().then((on) => (on ? 'ok' : askedListen ? 'denied' : 'ask'))
    return 'unknown' // notifications: neither system says whether they're on
  }
  // Its page of System Settings (Windows Settings), and on a Mac the tile beside it.
  async function open(kind) {
    let url = (MAC ? MAC_PANE : WIN ? WIN_PANE : {})[kind]
    if (!url) return null
    // Notifications opens on Bridge AI's own page with its bundle id.
    const id = MAC && kind === 'notifications' ? bundleId() : null
    if (id) url = `${url}?id=${encodeURIComponent(id)}`
    await Promise.resolve(openExternal(url)).catch(() => {})
    if (MAC) await showTile(kind)
    return 'opened'
  }
  // 'ok', 'asked' (the system's question is up: it answers there), 'opened' (System Settings),
  // 'restricted' (a profile on this computer decides), or null (nothing to allow here).
  async function ask(kind) {
    const s = await status(kind)
    if (s == null || s === 'ok' || s === 'restricted') return s
    if (kind === 'microphone' && MAC && s === 'ask') {
      await systemPreferences.askForMediaAccess('microphone').catch(() => false)
      onChange()
      // Turned down just now: that's the answer, said so; Allow again goes to System Settings.
      return media()
    }
    if (kind === 'screen') {
      askedScreen = true
      helper?.watch?.(5 * 60_000)
      // Ask macOS as Bridge AI first so it appears in Screen & System Audio Recording with a switch,
      // then open that page if it still needs turning on.
      if (await Promise.resolve(helper?.ask('screen')).catch(() => false)) { onChange(); return 'ok' }
      if (settleMs > 0) await new Promise((r) => setTimeout(r, settleMs))
      if ((await said()).screen) { onChange(); return 'ok' }
      return open(kind)
    }
    if (kind === 'input-monitoring' && !askedListen) {
      askedListen = true
      // macOS lists Bridge AI under Input Monitoring and asks in a window of its own ("would like to
      // receive keystrokes"), whose Open System Settings goes to that list.
      if (await Promise.resolve(helper?.ask('listen')).catch(() => false)) { onChange(); return 'ok' }
      await showTile(kind)
      return 'asked'
    }
    if (kind === 'accessibility' && !askedAx) {
      askedAx = true
      // macOS lists Bridge AI under Accessibility (turned off) and asks in a window of its own, whose
      // Open System Settings goes to that list; the tile says what to do there.
      if (helper) Promise.resolve(helper.ask('accessibility')).catch(() => null)
      await showTile(kind)
      return 'asked'
    }
    return open(kind)
  }
  // Whose answer may be forgotten: Bridge AI's, and never one of the three it uses to see the screen
  // and press keys (SCREEN_KINDS): those are only ever turned off by you, in System Settings.
  const idFor = (kind) => (!MAC || SCREEN_KINDS.has(kind) ? null : bundleId())
  async function reset(kind) {
    const id = idFor(kind)
    if (!id || !TCC[kind]) return null
    // A service an older macOS doesn't know just says so; the rest are still forgotten.
    for (const s of TCC[kind]) await Promise.resolve(tccutil(['reset', s, id])).catch(() => {})
    if (kind === 'screen') askedScreen = false
    if (kind === 'accessibility') askedAx = false
    if (kind === 'input-monitoring') askedListen = false
    onChange()
    return ask(kind)
  }
  const all = async () => Object.fromEntries(await Promise.all(kinds().map(async (k) => [k, await status(k)])))
  return { kinds, askable, status, ask, reset, open, all, canReset: (kind) => MAC && !!idFor(kind) && !!TCC[kind] }
}

// What Bridge AI sees the screen and presses keys with, on a Mac: never reset or taken off by Bridge AI.
const SCREEN_KINDS = new Set(['accessibility', 'input-monitoring', 'screen'])
const SCREEN_SERVICES = ['ScreenCapture', 'Accessibility', 'PostEvent', 'ListenEvent']

module.exports = { create, TCC, SCREEN_KINDS, SCREEN_SERVICES }
