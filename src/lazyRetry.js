import { lazy } from 'react'

// A part of the app loaded when it's needed, its code still on its way as the link to the computer
// drops (a phone's link through the relay, the computer starting again or moving to another relay).
// React keeps a lazy part's failure for good, so that broke its view, or all of Bridge AI ("Bridge
// AI hit an error"), with a Try again that brought the same. Now its code is asked for again a moment
// later, 1 s and then twice as long each time, until it comes, and its styles with it: at most 5 s
// apart while the page is on the screen (someone may be looking at it, waiting), up to 30 s while
// it's not. And at once when the link may be back: the browser online again, the page shown again
// or its window brought forward, the relay's link back (relay/web/shell.js says so with
// bridge-settings) or the computer's live feed (src/api.js useFleet). Still not there after 4 tries
// (7 s), the page says a part of Bridge AI didn't load, with Reload, and goes on asking (partMissing:
// 'waiting'; the line goes once it comes). The same error twice is the browser's own answer, which
// it gives back each time:
//   - code that came and threw as it ran: said, as any error in a part is;
//   - a download that failed, which WebKit keeps for as long as the page is open when the code is
//     another part's too (Safari, the iPhone app): only loading the page again brings it. Nothing is
//     broken meanwhile: the part waits, the page says so with Reload, and loads again by itself at
//     the next quiet moment (partMissing: 'kept'; src/fresh.js).
const FAILED = /Importing a module script failed|Failed to fetch dynamically imported module|error loading dynamically imported module|Unable to preload CSS/i
const SAY_AFTER = 4
const waiting = new Map() // a part waiting -> 'waiting' or 'kept'
const subs = new Set()
const mark = (part, how) => { if (waiting.get(part) === how) return; if (how) waiting.set(part, how); else waiting.delete(part); for (const fn of subs) fn() }
// 'kept' when a part waits for the page to load again, 'waiting' when one is still being asked for
// after a while, else null.
export const partMissing = {
  get: () => ([...waiting.values()].includes('kept') ? 'kept' : waiting.size ? 'waiting' : null),
  subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn) },
}
const SHOWN_MS = 5000 // the longest wait while the page is on the screen
const AWAY_MS = 30000 // and while it isn't
const shown = () => typeof document === 'undefined' || document.visibilityState !== 'hidden'
const asleep = new Set() // the waits of parts to be asked for again, each ended by calling it
// Every part waiting for its code is asked for again now (the link may be back).
export function askAgainNow() { for (const wake of [...asleep]) wake(true) }
if (typeof window !== 'undefined') {
  for (const name of ['online', 'focus', 'bridge-settings']) window.addEventListener(name, askAgainNow)
  document.addEventListener('visibilitychange', () => { if (shown()) askAgainNow() })
}
export function untilLoaded(load, wait = 1000) {
  const part = {}
  const tryIt = (ms, was, tries) => restyle().then(load).then((m) => { mark(part, null); return m }, (e) => {
    if (e === was) {
      if (!FAILED.test(String(e?.message || e))) { mark(part, null); throw e }
      mark(part, 'kept')
      return new Promise(() => {}) // until the page loads again
    }
    if (tries >= SAY_AFTER) mark(part, 'waiting')
    return new Promise((resolve) => {
      const wake = (now) => { clearTimeout(timer); asleep.delete(wake); resolve(now) }
      const timer = setTimeout(wake, shown() ? Math.min(ms, SHOWN_MS) : ms)
      asleep.add(wake)
    }).then((now) => (now === true
      ? tryIt(ms, e, tries) // asked for at once: not one of the 4 tries, nor a reason to wait longer
      : tryIt(Math.min(ms * 2, AWAY_MS), e, tries + 1)))
  })
  return tryIt(wait, null, 1)
}
// React's lazy, its code asked for until it comes: every part of the app loaded when it's needed
// goes through this (src/lazy.jsx's views too). No imports but React's, so the page of tools the
// phone apps bundle (src/phonetools) can have it without the app's views.
export const lazyRetry = (load) => lazy(() => untilLoaded(load))

// A part's styles that didn't come: the loader asks for each only once (a <link> that failed stays,
// and it's taken as there), so the part would open without them. They're asked for again before a
// part loads (one that still doesn't come is asked for the next time).
const unstyled = new Set() // the app's own <link rel="stylesheet">s that failed
if (typeof document !== 'undefined') document.addEventListener('error', (e) => { const l = e.target; if (l instanceof HTMLLinkElement && l.rel === 'stylesheet' && /\/assets\/[^/?#]+\.css$/.test(l.href)) unstyled.add(l) }, true)
let restyling = Promise.resolve()
export function restyle() {
  if (!unstyled.size) return restyling
  const again = [...unstyled].map((old) => {
    const link = old.cloneNode()
    const done = new Promise((resolve) => { link.addEventListener('load', resolve); link.addEventListener('error', resolve) })
    old.replaceWith(link)
    return done
  })
  unstyled.clear()
  restyling = Promise.all([restyling, ...again])
  return restyling
}
