// The Talk key as it stands on this device (Talk.jsx, Settings' KeyPicker.jsx): which one is set, from
// /api/config's talk, and in the desktop app, how it's heard from other apps (desktop/talkkey.js), told
// to this page each time that changes (bridge-talk-key, type 'status').
import { useSyncExternalStore } from 'react'
import { TALK_KEY, keyLabel } from '../../shared/dictation/keys.js'
import { keysPlatform } from '../dictation/controller.js'
import { desktopApp } from '../permissions.js'

const app = () => (typeof desktopApp()?.talkKey === 'function' ? desktopApp() : null)
// { mode, key, background, active, taken, fallback, error, lost, lone, needs, off, … } (keyhear.js), or
// null where no desktop app says (a browser, a phone, an app from before).
let status = null
const subs = new Set()
const put = (v) => { if (!v || typeof v !== 'object') return status; status = v; for (const f of subs) f(); return v }
if (typeof window !== 'undefined') window.addEventListener('bridge-talk-key', (e) => { if (e.detail?.type === 'status') put(e.detail.status) })
let asked = false
function subscribe(f) {
  subs.add(f)
  if (!asked) { asked = true; keyStatus() }
  return () => subs.delete(f)
}
export const useKeyStatus = () => useSyncExternalStore(subscribe, () => status)
// Asked of the app again: 'look' once it's been changed here, 'retry' to try the key again.
export const keyStatus = (op = 'status') => app()?.talkKey(op).then(put, () => null) ?? Promise.resolve(null)

// The key to press here now, or null while it's off (or another of your keys): the usual one where the
// one picked can't be heard (Fn in a browser, or before Input Monitoring is on).
export function talkKeyNow(conf, st = status) {
  if (!conf?.key || conf.key === 'off' || conf.clash) return null
  if (st?.active && st.fallback) return st.fallback
  if (conf.key === 'Fn' && !(app() && keysPlatform() === 'darwin' && conf.background)) return TALK_KEY
  return st?.loneFallback ? TALK_KEY : conf.key
}
export const talkKeyLabel = (conf, st) => { const k = talkKeyNow(conf, st); return k ? keyLabel(k, keysPlatform()) : null }
// Its listener ended and couldn't be started again: from other apps the key does nothing till it's
// tried again (Settings, the Talk button and the card say so).
export const keyLost = (conf, st = status) => !!talkKeyNow(conf, st) && st?.lost === 'stopped'
