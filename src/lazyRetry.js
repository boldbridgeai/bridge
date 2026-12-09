import { lazy } from 'react'

// A part of the app loaded when it's needed, its code still on its way as the link to the computer
// drops (a phone's link through the relay, the computer starting again or moving to another relay).
// React keeps a lazy part's failure for good, so that broke its view, or all of Bridge AI ("Bridge
// AI hit an error"), with a Try again that brought the same. Now its code is asked for again a moment
// later, 1 s and then twice as long each time, up to 30 s, until it comes, and its styles with it;
// still not there after 4 tries (15 s), the page says a part of Bridge AI didn't load, with Reload,
// and goes on asking (partMissing: 'waiting'; the line goes once it comes). The same error twice is
// the browser's own answer, which it gives back each time:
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
export function untilLoaded(load, wait = 1000) {
  const part = {}
  const tryIt = (ms, was, tries) => restyle().then(load).then((m) => { mark(part, null); return m }, (e) => {
    if (e === was) {
      if (!FAILED.test(String(e?.message || e))) { mark(part, null); throw e }
      mark(part, 'kept')
      return new Promise(() => {}) // until the page loads again
    }
    if (tries >= SAY_AFTER) mark(part, 'waiting')
    return new Promise((r) => setTimeout(r, ms)).then(() => tryIt(Math.min(ms * 2, 30000), e, tries + 1))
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
