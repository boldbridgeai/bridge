// Back on a phone: each place the phone's layout shows (its tab, and in it the view Studio or Bots
// shows, the agent the Agents tab has open, the meeting Meetings has open, Home or Everything) is an
// entry in the browser's history, so the system's Back (the Android app's, the browser's, an iPhone's
// swipe in the app) shows the place before, and leaves Bridge AI only from the first. A computer's
// layout has its own Back and Forward (backForward.js), which this leaves alone.
//
// App.jsx says what's on screen (seen) and shows a place again (show). A place that stays a moment
// is a step. What the window opens at, and what moves by itself as it opens or as a place is shown
// again (a tab that redirects), with nothing pressed since, is the step it's on, not a new one. The
// page's own ways back (‹ Bots, ‹ Agents) say so first (backward), and going to the place just before
// is then going back to it, as Back would, so Back afterwards doesn't show what was left.
//
// The iPhone app's swipe from the edge asks this page for Back itself (window.bridgePhoneBack,
// through the phone page's bridgeBack in relay/web/shell.js) rather than going through the web
// view's history: that also holds whatever the app showed before this page (another computer, the
// demo, this page before it loaded again), and WebKit going back into those left Bridge AI's frame
// blank, a black screen until the app was closed. So Back here goes no further than the step this
// page opened at (first), and says whether it went.

const KEY = 'bridgePhone'
const OPENING = 1500 // what the window opens at, and what it moves to by itself as it does
const SETTLE = 200 // a place is a step once it has stayed a moment (opening one can take a few renders)
const AFTER = 700 // a place shown again by Back: what it moves to by itself is that step
const BACKWARD = 1500 // how long a way back in the page counts for the change it makes
let on = false
let hooks = {}
let startedAt = 0
let shownAt = 0
let inputAt = 0 // the last press or key: what changes after it is someone's doing, not by itself
let backAt = 0 // the last way back pressed in the page
let timer = 0
let pending = null // { place, key } waiting for SETTLE before pushing
let steps = [] // each step's key, by its place in this page's history (n)
let places = [] // each step's place, by n (for cancelling a pending move or restoring)
let at = 0
let first = 0 // the step this page opened at: Back from it isn't this page's to take
let headed = null // target n while an async history.back() is in flight, so rapid swipes don't overshoot first
let headedAt = 0 // when it went
let headTimer = 0
let guarded = false
const mine = (s) => (s && typeof s === 'object' && s[KEY] && typeof s[KEY].key === 'string' ? s[KEY] : null)
const onInput = () => { inputAt = Date.now() }
// Inside the phone page's frame in WebKit (Safari, the iPhone app), going back into the entry the
// frame opened at after a reload-in-place navigates the frame to about:blank (a black screen).
// Keeping one pushState step ahead of that initial entry ensures Back between in-app views always
// traverses two pushState entries of the live document.
const useGuard = () => {
  try {
    if (window.self === window.top) return false
  } catch { /* cross-origin parent still means framed */ }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  return /AppleWebKit/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|FxiOS|Android/i.test(ua)
}

function clearPending() {
  clearTimeout(timer)
  timer = 0
  pending = null
}

function clearHeaded() {
  clearTimeout(headTimer)
  headTimer = 0
  headed = null
}

function goBackTo(target) {
  headed = target
  headedAt = Date.now()
  clearTimeout(headTimer)
  headTimer = setTimeout(() => { headed = null }, 1000)
  try { window.history.back(); return true } catch { clearHeaded(); return false }
}

function put(how, place, key, extra = null) {
  try {
    const entry = extra ? { place, key, ...extra } : { place, key }
    if (how === 'push') {
      window.history.pushState({ [KEY]: { ...entry, n: at + 1 } }, '')
      at += 1
      steps = steps.slice(0, at)
      places = places.slice(0, at)
    } else {
      const was = window.history.state && typeof window.history.state === 'object' ? window.history.state : {}
      window.history.replaceState({ ...was, [KEY]: { ...entry, n: at } }, '')
    }
    steps[at] = key
    places[at] = place
  } catch { /* history not ours to change */ }
}

function arrive(e) {
  // A place opened by a press after this page's own Back went (a meeting tapped right after
  // ‹ Back, before a busy phone got there): it stays, a step on from the one gone back to, rather
  // than that one shown over it.
  const next = headed != null && pending && inputAt > headedAt ? pending : null
  clearPending()
  clearHeaded()
  const s = mine(e.state)
  if (!s) {
    // Landed on an entry without our state (e.g., an unstamped initial entry): show the last known
    // place rather than leaving the screen stale.
    const fallback = places[at] || places[first]
    if (fallback) { shownAt = Date.now(); hooks.show?.(fallback) }
    return
  }
  at = Number.isInteger(s.n) ? s.n : at
  if (at < first) first = at
  steps[at] = s.key
  places[at] = s.place
  if (next && next.key !== s.key) { put('push', next.place, next.key); return }
  shownAt = Date.now()
  hooks.show?.(s.place)
}

export function start(h) {
  hooks = h
  if (on) return
  on = true
  startedAt = Date.now()
  const s = mine(window.history.state)
  at = s && Number.isInteger(s.n) ? s.n : 0
  first = at
  steps = []
  places = []
  guarded = !!(s && !s.guard && at > 0)
  clearPending()
  clearHeaded()
  if (s) {
    steps[at] = s.key
    places[at] = s.place
  }
  window.addEventListener('popstate', arrive)
  window.addEventListener('pointerdown', onInput, true)
  window.addEventListener('keydown', onInput, true)
  window.bridgePhoneBack = back
}

export function stop() {
  if (!on) return
  on = false
  clearPending()
  clearHeaded()
  window.removeEventListener('popstate', arrive)
  window.removeEventListener('pointerdown', onInput, true)
  window.removeEventListener('keydown', onInput, true)
  if (window.bridgePhoneBack === back) delete window.bridgePhoneBack
}

// Back, as the iPhone app asks it: the step before, and true; false from the step this page opened
// at, where the app does what it does at the first (nothing, or the start from the demo).
export function back() {
  if (!on) return false
  // A place opened moments ago (before SETTLE pushed it): cancel it and show the step we're still on.
  if (pending && pending.key !== steps[at] && places[at]) {
    clearPending()
    shownAt = Date.now()
    hooks.show?.(places[at])
    return true
  }
  const cur = headed ?? at
  if (cur <= first) return false
  clearPending()
  return goBackTo(cur - 1)
}

// A way back in the page pressed (‹ Bots, ‹ Agents): the change it makes goes back to the place
// before, when that's where it leads.
export function backward() { backAt = Date.now() }

// What's on screen now: place (what show is given back), key (it as a string).
export function seen(place, key) {
  if (!on || !key) return
  clearPending()
  // (Pressed while this page's Back is on its way, even the place it's leaving: it waits for that.)
  const meanwhile = headed != null && inputAt > headedAt
  if (key === steps[at] && !meanwhile) { places[at] = place; return }
  const now = Date.now()
  const opening = now - startedAt < OPENING && inputAt < startedAt
  const redirect = now - shownAt < AFTER && inputAt < shownAt
  if (!mine(window.history.state) || opening || redirect) {
    if (!guarded && useGuard()) {
      guarded = true
      put('replace', place, key, { guard: true })
      put('push', place, key)
      first = at
      return
    }
    put('replace', place, key)
    return
  }
  pending = { place, key }
  const settle = () => {
    // (Not while this page's Back is on its way: arrive() takes it up when it gets there.)
    if (headed != null) { timer = setTimeout(settle, SETTLE); return }
    timer = 0
    pending = null
    if (!on || key === steps[at]) return
    if (Date.now() - backAt < BACKWARD && at > first && steps[at - 1] === key) {
      backAt = 0
      if (goBackTo(at - 1)) return
    }
    put('push', place, key)
  }
  timer = setTimeout(settle, SETTLE)
}
