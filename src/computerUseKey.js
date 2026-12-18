// The Computer Use Key (desktop/macmode.js: the app tells the main window bridge-computer-use-key as
// it goes down and as it's let go), kept here until the box takes it (ScreenPilot.jsx), since the box
// is loaded as it opens: { down, up, tap, quiet } (when, on Date.now()'s clock), up null while it's
// still held. tap: let go within a moment (the box to type in, the listening dropped); gone: the key
// stopped being heard while it was held (its listener ended, or it changed), so what was heard is
// dropped, never started; quiet: pressed in another app, so the box listens without coming forward
// (the app says when it should: tell).
let held = null // { down, up, tap, gone, quiet, n }
const subs = new Set()
export function heard(d) {
  if (d?.type === 'down' && Number.isFinite(d.at)) held = { down: d.at, up: null, tap: false, quiet: d.quiet === true, n: (held?.n || 0) + 1 }
  else if (d?.type === 'up' && held && held.up == null) { held.up = Number.isFinite(d.at) ? d.at : Date.now(); held.tap = d.tap === true; held.gone = d.gone === true }
  else return
  for (const fn of subs) fn()
}
export const keyNow = () => held
export const keyTaken = () => { held = null }
export function onKey(fn) { subs.add(fn); return () => subs.delete(fn) }
// What the box made of a press, to the desktop app (desktop/cukey.js: its log line, and the box brought
// forward when it needs you): { phase, n, what, id, mode, model, code, error, kept }. Never the words.
export function tell(o) {
  try { return Promise.resolve(window.bridgeApp?.computerUseKey?.(o)).catch(() => null) } catch { return Promise.resolve(null) }
}
