// The Computer Use Key held (desktop/macmode.js: the app tells the main window bridge-computer-use-key
// as it's held and as it's let go), kept here until the box takes it (ScreenPilot.jsx), since the box
// is loaded as it opens: { down, up } (when, on Date.now()'s clock), up null while it's still held. A
// tap opens the box alone (bridge-open-screen-pilot), and nothing is kept.
let held = null
const subs = new Set()
export function heard(d) {
  if (d?.type === 'down' && Number.isFinite(d.at)) held = { down: d.at, up: null, n: (held?.n || 0) + 1 }
  else if (d?.type === 'up' && held && held.up == null) held.up = Number.isFinite(d.at) ? d.at : Date.now()
  else return
  for (const fn of subs) fn()
}
export const keyNow = () => held
export const keyTaken = () => { held = null }
export function onKey(fn) { subs.add(fn); return () => subs.delete(fn) }
