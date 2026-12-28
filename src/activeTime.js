import { api, viaRelay, cloudOnly } from './api.js'
import { currentLang } from './i18n/index.js'
import { load } from './appearance.js'

// Usage counts' time in use (server/counts.js, activity()): once a minute, while this window is in
// front and someone typed, clicked, scrolled or touched it in the last two minutes, it tells its
// server. The server counts a minute only while Share anonymous usage counts is on, and once
// however many windows say so. Only this computer's own windows: not a phone through the relay
// (the phone apps send nothing of the kind), and nothing in the demo. With it, the part of Bridge
// AI last typed, clicked or scrolled in (the nearest data-area: meetings, studio, an agent…); a
// click outside every part (the sidebar, the top bar) leaves it where it was.
const RECENT = 2 * 60 * 1000
const TOUCHES = ['keydown', 'pointerdown', 'wheel', 'touchstart']

// Your own time, for Insights › Overview (server/mytime.js): the same minute, said to the computer this
// window shows, which keeps it for you there and nowhere else. It's apart from the usage counts below
// (kept whether or not those are shared, and never part of them), and a paired phone and a window
// showing another of your computers say it too, over the same encrypted link. It says the part of
// Bridge AI and which agent (its pane: the computer looks up its folder and space), never a word.
// Off in Insights: the computer keeps nothing, and is asked again only every ten minutes.
export function keepMyTime() {
  if (import.meta.env.MODE === 'demo' || cloudOnly) return
  let last = 0
  let on = null // the part of the page last touched
  let quiet = 0
  const touched = (e) => { last = Date.now(); on = e.target?.closest?.('[data-area]') || on }
  for (const ev of TOUCHES) window.addEventListener(ev, touched, { capture: true, passive: true })
  setInterval(() => {
    if (document.hidden || !document.hasFocus() || Date.now() - last > RECENT || Date.now() < quiet) return
    const area = on?.isConnected ? on : null
    api('/insights/here', { method: 'POST', body: { area: area?.dataset.area || '', pane: area?.closest('[data-on]')?.dataset.on || '' } })
      .then((r) => { quiet = r?.on === false ? Date.now() + 10 * 60 * 1000 : 0 }, () => {})
  }, Number(window.__myTimeMs) || 60 * 1000)
}

export function countActiveTime() {
  if (import.meta.env.MODE === 'demo' || viaRelay) return
  // Once, as it opens: its language and its look (usage stats' features; ignored while they're off).
  setTimeout(() => { const a = load(); api('/counts/window', { method: 'POST', body: { language: currentLang(), appearance: a.mode, theme: a.theme } }).catch(() => {}) }, 3000)
  let last = 0
  let area = ''
  const touched = (e) => { last = Date.now(); area = e.target?.closest?.('[data-area]')?.dataset.area || area }
  for (const ev of TOUCHES) window.addEventListener(ev, touched, { capture: true, passive: true })
  setInterval(() => {
    if (document.hidden || !document.hasFocus() || Date.now() - last > RECENT) return
    api('/counts/active', { method: 'POST', body: { area } }).catch(() => {})
  }, 60 * 1000)
}
