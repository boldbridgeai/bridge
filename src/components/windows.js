// What Bridge AI opens in a window of its own (Solo.jsx): an agent, or a file of Studio's. The
// windows talk over a BroadcastChannel, so this works in the desktop app and in a browser.
import { machineId } from '../api.js'
import { t } from '../i18n/index.js'

// A channel for each device's windows: windows for two devices side by side can have agents with
// the same id.
export const CHANNEL = `bridge-windows@${machineId || 'here'}`
export const tell = (msg) => { const ch = new BroadcastChannel(CHANNEL); ch.postMessage(msg); ch.close() }

// A file in Studio, as its tab and its window are known by.
export const STUDIO = 'view:studio:'
export const studioId = (f) => `${STUDIO}${encodeURIComponent(f.root)}:${encodeURIComponent(f.path)}`
export const studioOf = (id) => { const [r, p] = id.slice(STUDIO.length).split(':'); return { root: decodeURIComponent(r || ''), path: decodeURIComponent(p || '') } }

// id: an agent's pane, or a file's (studioId). In a browser that blocks pop-ups, nothing opens: it
// says so, rather than nothing happening.
export function openWindow(id, title) {
  if (window.bridgeApp?.popOut) return window.bridgeApp.popOut(id, title)
  const w = window.open(`?window=${encodeURIComponent(id)}`, `bridge-${id}`, id.startsWith(STUDIO) ? 'popup,width=1180,height=860' : 'popup,width=960,height=820')
  if (!w) window.alert(t('Your browser blocked the new window. Allow pop-ups for this page, then try again.'))
  return !!w
}
