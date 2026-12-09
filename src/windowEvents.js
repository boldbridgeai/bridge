// What's sent to this window while it starts, before anything in it listens: kept, and handed over
// once something does. The app listens for bridge-open-settings, bridge-open-agent,
// bridge-meeting-start and the rest once it's first drawn (App.jsx's effects, recording.jsx's), and
// what came in between was lost: the desktop app telling the window it just opened (desktop/main.js
// tellMain: the menu bar's Start recording, a notification, a file dropped on the Dock), the phone
// apps' lock screen card (relay/web/shell.js bridgeOpenAgent), a part of the page that says
// something as it's drawn. main.jsx imports this before anything else, so it's in place first.
//
// Only a bridge-* event sent to the window while nothing listens for it is kept: one something
// listens for goes at once, as it always did, so nothing is handled twice. Once the window is drawn
// (started(), from main.jsx), each kept one goes to what listens for it then, once, in the order
// sent; for ten seconds more, so does one for a part that what was kept opens (the desktop app's
// ask to allow something: Settings opens at Permissions, which then hears bridge-permission-ask).
// After that (or a minute on, for a window never drawn: a crash screen, a device not let in),
// anything nothing listens for is let go, as before.
const BRIDGE = /^bridge-/
// Never kept: answered through its detail as it's sent (desktop/dictation.js reads detail.put back),
// so kept and handed over later it would be said as not taken, then taken too; and the dictation
// key, a press that means nothing later.
const AT_ONCE = new Set(['bridge-dictated', 'bridge-dictate-key'])
const MORE_MS = 10_000 // after the window's drawn (a phone's link can be slow)
const AT_MOST_MS = 60_000 // never drawn
const MOST = 50

const add = window.addEventListener
const remove = window.removeEventListener
const send = window.dispatchEvent
const on = new Map() // type -> [listeners, capturing listeners] on the window now
const kept = [] // what nothing listened for yet, as sent
let keeping = true
let drawn = false

const capturing = (o) => (typeof o === 'boolean' ? o : !!o?.capture)
const heard = (type) => { const l = on.get(type); return !!l && l[0].size + l[1].size > 0 }
function handOver() {
  for (const e of kept.filter((x) => heard(x.type))) {
    kept.splice(kept.indexOf(e), 1)
    try { send.call(window, e) } catch { /* not an event after all: dropped, as the browser would */ }
  }
}
function letGo() { keeping = false; kept.length = 0 }

window.addEventListener = function (type, fn, o) {
  if (fn && BRIDGE.test(type)) {
    let l = on.get(type)
    if (!l) on.set(type, (l = [new Set(), new Set()]))
    l[capturing(o) ? 1 : 0].add(fn)
    // Drawn since: once it's listening (the rest of what's drawn with it too).
    if (drawn && kept.some((e) => e.type === type)) setTimeout(handOver, 0)
  }
  return add.call(this ?? window, type, fn, o)
}
window.removeEventListener = function (type, fn, o) {
  if (fn && BRIDGE.test(type)) on.get(type)?.[capturing(o) ? 1 : 0].delete(fn)
  return remove.call(this ?? window, type, fn, o)
}
window.dispatchEvent = function (e) {
  if (keeping && BRIDGE.test(e?.type) && !AT_ONCE.has(e.type) && !heard(e.type)) {
    kept.push(e)
    if (kept.length > MOST) kept.shift()
    return true
  }
  return send.call(this ?? window, e)
}
setTimeout(() => { if (!drawn) letGo() }, AT_MOST_MS)

// The window's first draw is done, with everything it drew listening (main.jsx's outermost part,
// whose effect runs after all of theirs): what came before, now.
export function started() {
  if (drawn) return
  drawn = true
  handOver()
  setTimeout(letGo, MORE_MS)
}
