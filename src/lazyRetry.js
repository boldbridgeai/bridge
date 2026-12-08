import { lazy } from 'react'

// A part of the app loaded when it's needed, its code still on its way as the link to the computer
// drops (a phone's link through the relay, the computer starting again or moving to another relay).
// React keeps a lazy part's failure for good, so that broke its view, or all of Bridge AI ("Bridge
// AI hit an error"), with a Try again that brought the same. Now its code is asked for again a moment
// later, 1 s and then twice as long each time, up to 30 s, until it comes, and its styles with it.
// The same error twice is the browser's own answer, which it gives back each time:
//   - code that came and threw as it ran: said, as any error in a part is;
//   - a download that failed, which WebKit keeps for as long as the page is open when the code is
//     another part's too (Safari, the iPhone app): only loading the page again brings it. Nothing is
//     broken meanwhile: the part waits, and the page says so with Reload, and loads again by itself
//     at the next quiet moment (partMissing, src/fresh.js).
const FAILED = /Importing a module script failed|Failed to fetch dynamically imported module|error loading dynamically imported module|Unable to preload CSS/i
let missing = false
const subs = new Set()
export const partMissing = { get: () => missing, subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn) } }
export function untilLoaded(load, wait = 1000, was = null) {
  return restyle().then(load).catch((e) => {
    if (e === was) {
      if (!FAILED.test(String(e?.message || e))) throw e
      if (!missing) { missing = true; for (const fn of subs) fn() }
      return new Promise(() => {}) // until the page loads again
    }
    return new Promise((r) => setTimeout(r, wait)).then(() => untilLoaded(load, Math.min(wait * 2, 30000), e))
  })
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
