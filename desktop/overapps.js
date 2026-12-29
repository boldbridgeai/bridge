// The app's small windows over other apps: dictation's, Ask From Any App's, the meeting card, the menu bar's card,
// Talk's, the badge and the companion of Computer Use, the bar of a scrolling screenshot and the permission tile.
// On every desktop, and over an app in full screen.
//
// On a Mac, Electron does that for an ordinary window by making the whole app one with no Dock icon and no menus,
// and it stays so until the app is opened again. A panel is over full-screen apps as it is, so these are panels
// (PANEL, for the window's options), and Electron is told to leave the app alone (overApps, once it's made).
const MAC = process.platform === 'darwin'
const PANEL = MAC ? { type: 'panel' } : {}
const overApps = (w) => w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: MAC })

module.exports = { PANEL, overApps }
