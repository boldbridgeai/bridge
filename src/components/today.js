import { keysOf, store } from './layout.jsx'

// Jump to a Today tab from anywhere: openToday('mail', { mailId }) or openToday('calendar', { date }).
// Today takes it at once if it's open, else as it opens: a phone's Today, shown for an event, can
// open after the jump was said (on a busy phone, the event's sheet didn't open).
let pendingToday = null
export function openToday(tab, detail = {}) {
  pendingToday = { tab, ...detail }
  window.dispatchEvent(new CustomEvent('cc-today', { detail: pendingToday }))
}
export const takeToday = () => { const d = pendingToday; pendingToday = null; return d }

// A mail action from ⌘K (done, later, reply, keys): Mail opens, and does it on the open message
// once it's there (MailView takes it when it mounts, or at once if it's open).
let pendingMail = null
export function mailDo(what) {
  pendingMail = what
  openToday('mail')
  window.dispatchEvent(new CustomEvent('bridge-mail-do', { detail: { what } }))
}
export const takeMailDo = () => { const w = pendingMail; pendingMail = null; return w }

// Through 3.30 a strip of icons at the right of the window opened Today and its cards; now its button
// in the top bar does (Agenda.jsx TodayButton). Someone who had the strip is told where it went, once,
// by the button's own words (not while Today is open), for half a minute each time Bridge AI opens: gone
// when it's clicked, or after a day. Anyone new never sees it.
const MOVED = 'cc-today-moved' // when it was first said (0: said, or nothing to say)
const DAY = 864e5
if (store.get(MOVED, null) == null) store.set(MOVED, keysOf('cc-layout').length || store.get('cc-ws', null) ? Date.now() : 0)
export const todayMoved = () => { const at = store.get(MOVED, 0); return at > 0 && Date.now() - at < DAY }
export const todayMovedSeen = () => store.set(MOVED, 0)
