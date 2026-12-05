// Where Ask From Any App works, and what of the app in front can come along, from the same facts as
// dictation's key (shared/dictation/platform.js: read when the desktop app starts, desktop/askapp.js).
// The keys are heard the way dictation's are; a box to type in and the answer over the app are a
// window of the desktop app's, which needs nothing more. What comes along:
//   a Mac          the app and its window's title, the file it has open, a browser's page, the
//                  selected text (Accessibility, asked the first time it's needed), Finder's selected
//                  files (macOS asks once to let Bridge AI ask Finder), a picture of the window when
//                  you ask for one (Screen Recording, asked the first time)
//   Windows        the app and its window's title, File Explorer's selected files, a picture of the
//                  window when you ask; no selected text yet (another app's selection needs UI
//                  Automation): paste it into the box instead
//   X11            the app and its window's title, the selected text (X11's own selection, read
//                  without a key pressed), a picture of the window when you ask
//   Wayland        the selected text where the desktop shares its selection; the key tapped (it
//                  can't be heard let go), and no picture of a window
//   elsewhere      nothing: Docker, a browser and the phone have no other apps to ask from
// The answer: { can, mode, via, asks, why, app, title, document, url, text, files, picture, paste }.
// mode and via: the keys' (globalKey's). text, files, picture: how each is read, or null where it
// can't be; asks: what each needs allowed first, by name (accessibility, automation, screen).
import { globalKey, pasteInto } from '../dictation/platform.js'

export function askAnywhere(m = {}) {
  const key = globalKey(m)
  if (!key.mode) return { can: false, why: key.why }
  const paste = pasteInto(m)
  const base = { can: true, mode: key.mode, via: key.via, keyAsks: !!key.asks, paste: paste.can ? paste.via : null }
  if (m.platform === 'darwin') {
    if (!m.helper) return { ...base, app: false, title: false, document: false, url: false, text: null, files: null, picture: null, asks: {}, why: key.why }
    return { ...base, app: true, title: true, document: true, url: true, text: 'ax', files: 'finder', picture: 'window', asks: { text: 'accessibility', files: 'automation', picture: 'screen', paste: 'accessibility' } }
  }
  if (m.platform === 'win32') return { ...base, app: true, title: true, document: false, url: false, text: null, files: 'explorer', picture: 'window', asks: {}, why: 'Reading another app\'s selection needs UI Automation, not built yet' }
  if (m.platform === 'linux') {
    if (m.wayland) return { ...base, app: false, title: false, document: false, url: false, text: 'primary', files: null, picture: null, asks: {} }
    return { ...base, app: true, title: true, document: false, url: false, text: 'primary', files: null, picture: 'window', asks: {} }
  }
  return { can: false, why: 'Not on this system' }
}

// The keys to start with: ⌘⇧J on a Mac, Ctrl+Shift+J elsewhere, tapped for the box and held to
// talk. Dictation's is ⌥Space (Ctrl+Alt+Space), so they don't meet.
export const defaultShortcut = (platform) => (platform === 'darwin' ? 'Command+Shift+J' : 'Control+Shift+J')
// The desktop app's own shortcut (main.js, Alt+CommandOrControl+A), never taken for asking.
export const appShortcut = (platform) => (platform === 'darwin' ? 'Alt+Command+A' : 'Control+Alt+A')
