// Who has the keyboard when a page we didn't write is shown beside words you're typing (an HTML file or
// a PDF in an agent's Files, beside its chat; its app in Preview, under the address): the frame gets it
// only when you click in it or Tab into it. Browsers let a page take it by calling focus(), above all
// one you've clicked in, and what you type next then goes to that page. So, for each such frame
// (components/PageFrame.jsx):
//   - Chromium (and the desktop app) refuses it that (NO_TAKING, on the frame), except for 5 s after
//     your last click in the page: those are ended as you go to a box to type in (useUp);
//   - wherever it's taken all the same, it goes straight back to where you were, with the caret and
//     what was selected as they were.
// So nothing you type goes astray in the desktop app and Chrome. Safari has no way to refuse it, and a
// letter pressed in the moment before the keyboard is back is lost. So there a page that keeps at it
// (MANY) is closed as you type or go to where you would, with a button to open it again; and everywhere an agent's running app isn't shown
// beside its chat but in its place (besideStore.js, isAlone).
export const NO_TAKING = "focus-without-user-activation 'none'"
const RECENT = 6000 // a browser counts a click as recent for 5 s
const MANY = [10, 10_000] // taken this often in this long: it won't stop
const frames = new Map() // iframe -> { own: it has the keyboard, as you gave it; at: when it last did; takes: when it took it; stop }
let box = null // where the keyboard is in Bridge AI's own page: an element, or null (nowhere)
let boxAt = -RECENT // since when
let down = false // a press in Bridge AI's own page, not let go of yet
let tabAt = -RECENT
let typeAt = -MANY[1] // typed here, or gone to a box to type in

const now = () => performance.now()
const TYPES = `textarea, [contenteditable]:not([contenteditable="false"]), input${['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'image', 'color', 'range'].map((x) => `:not([type="${x}"])`).join('')}`

// Your own doing, or the page's? In Safari a press in a page shows on its frame. In the desktop app and
// Chrome, where the page has a process of its own, all that shows here is that something was pressed just
// now, here or there: it's yours then (one the page does by itself they refuse it), unless you've only
// just gone from it to where you are.
const SHOWS = /^Apple/.test(navigator.vendor) && matchMedia('(hover: hover)').matches
function yours(el, left) {
  if (now() - tabAt < 200 || el.matches(':active')) return true
  if (SHOWS || (left < RECENT && (down || now() - boxAt < 50))) return false
  return !navigator.userActivation || navigator.userActivation.isActive
}
function giveBack(el) {
  if (!box?.isConnected) { el.blur(); window.focus(); return }
  let at = null
  try { at = typeof box.selectionStart === 'number' ? [box.selectionStart, box.selectionEnd, box.selectionDirection] : null } catch { /* a box with none (a number) */ }
  const s = getSelection()
  const range = !at && box.isContentEditable && s.rangeCount && box.contains(s.getRangeAt(0).startContainer) ? s.getRangeAt(0).cloneRange() : null
  box.focus({ preventScroll: true })
  if (at && (box.selectionStart !== at[0] || box.selectionEnd !== at[1])) box.setSelectionRange(...at)
  if (range) { s.removeAllRanges(); s.addRange(range) }
}
const stopIt = (f) => { if (SHOWS && f.takes.filter((t) => now() - t < MANY[1]).length >= MANY[0]) f.stop() }
const onBlur = (e) => {
  const el = e.target === window && document.activeElement
  const f = el && frames.get(el)
  if (!f || f.own) return
  const left = now() - f.at
  f.at = now()
  if (yours(el, left)) { f.own = true; return }
  // (In a moment, not now: while the browser is still moving it, giving it back is lost.)
  f.takes = [...f.takes.filter((t) => f.at - t < MANY[1]), f.at]
  setTimeout(() => {
    if (document.activeElement !== el || f.own) return
    if (yours(el, left)) { f.own = true; return }
    if (now() - typeAt < MANY[1]) stopIt(f)
    giveBack(el)
  }, 0)
}
// The keyboard is in Bridge AI's own page: at el, or nowhere (null).
const here = (el) => {
  box = el
  boxAt = now()
  let left = false // the page you were in, for here
  for (const f of frames.values()) if (f.own) { f.own = false; f.at = now(); left = true }
  if (!el?.matches(TYPES)) return
  if (left || down) typeAt = now()
  useUp()
}
// Gone to a box to type in, from a page: its recent click counts no more, so it can't take the keyboard
// with it. (Opening the picker of a box that has none does that and nothing else. Not as you press a
// button, which may need its own press to count.)
const useUp = () => {
  if (![...frames.values()].some((f) => now() - f.at < RECENT)) return
  try { document.createElement('input').showPicker?.() } catch { /* not in this browser */ }
}
const onFocusIn = (e) => { if (e.target instanceof Element && !frames.has(e.target)) here(e.target) }
const onFocus = (e) => { if (e.target === window && !frames.has(document.activeElement)) here(document.activeElement === document.body ? null : document.activeElement) }
const onKey = (e) => {
  tabAt = e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey ? now() : -RECENT
  if (e.metaKey || e.ctrlKey || !e.target.matches?.(TYPES)) return
  typeAt = now()
  for (const f of frames.values()) stopIt(f)
}
const onDown = () => { down = true }
const onUp = () => { down = false }

const heard = { blur: onBlur, focus: onFocus, focusin: onFocusIn, keydown: onKey, pointerdown: onDown, pointerup: onUp, pointercancel: onUp, dragend: onUp }

// Look after a frame, until what's returned is called. stop: take it away, at once: it won't leave the
// keyboard be. own: it has the keyboard from the start, as you asked for it.
export function keepKeys(el, { stop, own = false }) {
  if (!frames.size) {
    for (const [type, on] of Object.entries(heard)) window.addEventListener(type, on, true)
    box = document.activeElement === document.body ? null : document.activeElement
    down = false
  }
  frames.set(el, { own: false, at: -RECENT, takes: [], stop })
  if (own) { frames.get(el).own = true; el.focus() }
  return () => {
    frames.delete(el)
    if (!frames.size) for (const [type, on] of Object.entries(heard)) window.removeEventListener(type, on, true)
  }
}
