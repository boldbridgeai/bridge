// What's asked of this window while it starts, before the app listens: kept, and done once it does.
// The app listens for bridge-open-settings, bridge-open-agent, bridge-meeting-start and the rest
// once it's first drawn (App.jsx's effects, recording.jsx's), and an ask that came in between was
// lost: the desktop app telling the window it just opened (desktop/main.js tellMain: the menu bar's
// Start recording, a notification, the floating card), the phone apps' lock screen card
// (relay/web/shell.js bridgeOpenAgent), a notification tapped as the page loads.
//
// Only those asks (ASKS), only until the window's first draw is done (started(), from main.jsx), and
// only while nothing listens for one yet: one something listens for goes at once, as always, so
// nothing is done twice. At started() each kept one goes, once, in the order asked. After that it's
// as before. Never the window's other events: a signal that something changed (bridge-settings,
// bridge-machines...) goes at once to what listens, and one that's answered as it's sent
// (bridge-dictated, whose sender reads detail.put straight back) would be answered wrong if kept.
// (Listeners added before this ran, in a part of the app's code loaded ahead of it, aren't seen
// here: an ask with only such a listener waits for started(), and goes to it then.)
const ASKS = new Set([
  'bridge-open-agent', 'bridge-open-meeting', 'bridge-open-bot', 'bridge-open-bots', 'bridge-open-issues',
  'bridge-open-dictations', 'bridge-open-board', 'bridge-open-studio', 'bridge-open-settings', 'bridge-open-manual',
  'bridge-open-filemap', 'bridge-open-card', 'bridge-open-event', 'bridge-needs-you', 'bridge-view-screen',
  'bridge-add-account', 'bridge-sign-in', 'bridge-new-routine', 'bridge-new-agent', 'bridge-meeting-start', 'bridge-meeting-op', 'bridge-watch-screen', 'bridge-tool',
  'bridge-ask-chief', 'bridge-open-talk', 'bridge-talk-start',
])
const AT_MOST_MS = 60_000 // never drawn (a crash screen, a device not let in): let go then
const MOST = 50

const add = window.addEventListener
const remove = window.removeEventListener
const send = window.dispatchEvent
const on = new Map() // ask -> [listeners, capturing listeners] on the window now
const kept = [] // asks nothing listened for yet, as sent
let keeping = true

const capturing = (o) => (typeof o === 'boolean' ? o : !!o?.capture)
const heard = (type) => { const l = on.get(type); return !!l && l[0].size + l[1].size > 0 }

window.addEventListener = function (type, fn, o) {
  if (keeping && fn && ASKS.has(type)) {
    let l = on.get(type)
    if (!l) on.set(type, (l = [new Set(), new Set()]))
    l[capturing(o) ? 1 : 0].add(fn)
  }
  return add.call(this ?? window, type, fn, o)
}
window.removeEventListener = function (type, fn, o) {
  if (keeping && fn && ASKS.has(type)) on.get(type)?.[capturing(o) ? 1 : 0].delete(fn)
  return remove.call(this ?? window, type, fn, o)
}
window.dispatchEvent = function (e) {
  if (keeping && ASKS.has(e?.type) && !heard(e.type)) { if (kept.length < MOST) kept.push(e); return true }
  return send.call(this ?? window, e)
}
setTimeout(() => { if (keeping) { keeping = false; kept.length = 0 } }, AT_MOST_MS)

// The window's first draw is done, with everything it drew listening (main.jsx's last part, whose
// effect runs after all of theirs): what was asked meanwhile, now, once each.
export function started() {
  if (!keeping) return
  keeping = false
  on.clear()
  for (const e of kept.splice(0)) {
    try { send.call(window, e) } catch { /* not an event after all: dropped, as the browser would */ }
  }
}
