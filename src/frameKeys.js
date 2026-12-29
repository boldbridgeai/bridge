// Who has the keyboard when a page we didn't write is shown beside words you're typing (an HTML file or
// a PDF in an agent's Files, beside its chat; its app in Preview, under the address): the frame gets it
// only when you click in it or Tab into it. Browsers let a page take it by calling focus(), above all
// one you've clicked in, and what you type next then goes to that page. So, for each such frame
// (components/PageFrame.jsx):
//   - Chromium (and the desktop app) refuses it that (NO_TAKING, on the frame), except for 5 s after
//     your last click in the page: those are ended as you go to a box to type in (leave);
//   - wherever it's taken all the same, it goes straight back to where you were, with the caret and
//     what was selected as they were.
// That's enough for a page that puts the keyboard in a field as it redraws. One that keeps at it every
// few milliseconds can still make Safari drop a letter, which is why an agent's running app isn't
// shown beside its chat but in its place (Beside.jsx, ALONE).
export const NO_TAKING = "focus-without-user-activation 'none'"
const RECENT = 6000 // a browser counts a click as recent for 5 s
const frames = new Map() // iframe -> { own: it has the keyboard, as you gave it; left: when it last did }
let box = null // where the keyboard is in Bridge AI's own page: an element, or null (nowhere)
let over = null // the frame the pointer is over
let tabAt = -RECENT
let sees = false // this browser shows a press in a frame on the frame itself (one in this page's process)

const now = () => performance.now()
const TYPES = 'textarea, input, [contenteditable]:not([contenteditable="false"])'

// Your own doing, or the page's? Unsure (a finger, which no pointer shows beforehand), it's yours.
function yours(el) {
  if (now() - tabAt < 200) return true
  if (el.matches(':active')) { sees = true; return true }
  if (sees) return false
  if (navigator.userActivation && !navigator.userActivation.isActive) return false // (a click in it counts here too)
  return over === el || el.matches(':hover') || !matchMedia('(hover: hover)').matches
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
const onBlur = (e) => {
  const el = e.target === window && document.activeElement
  const f = el && frames.get(el)
  if (!f || f.own) return
  if (yours(el)) { f.own = true; return }
  // (In a moment, not now: while the browser is still moving it, giving it back is lost.)
  setTimeout(() => { if (document.activeElement !== el || f.own) return; if (yours(el)) f.own = true; else giveBack(el) }, 0)
}
// The keyboard is in Bridge AI's own page: at el, or nowhere (null).
const here = (el) => {
  box = el
  for (const f of frames.values()) if (f.own) { f.own = false; f.left = now() }
}
const onFocusIn = (e) => { if (e.target instanceof Element && !frames.has(e.target)) here(e.target) }
const onFocus = (e) => { if (e.target === window && !frames.has(document.activeElement)) here(document.activeElement === document.body ? null : document.activeElement) }
const onOver = (e) => { over = frames.has(e.target) ? e.target : null }
// Going to a box to type in, from a page: its recent click is used up. (Opening the picker of a box that
// has none does that and nothing else; a press on a button isn't touched, as it may need its own.)
const leave = (e) => {
  if (!e.target?.closest?.(TYPES) || ![...frames.values()].some((f) => now() - f.left < RECENT)) return
  for (const f of frames.values()) f.left = -RECENT
  try { document.createElement('input').showPicker?.() } catch { /* not in this browser */ }
}
const onKey = (e) => { if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey) tabAt = now(); else { tabAt = -RECENT; if (!e.metaKey && !e.ctrlKey) leave(e) } }

const heard = { blur: onBlur, focus: onFocus, focusin: onFocusIn, pointerover: onOver, keydown: onKey, click: leave }

// Look after a frame, until what's returned is called.
export function keepKeys(el) {
  if (!frames.size) {
    for (const [type, on] of Object.entries(heard)) window.addEventListener(type, on, true)
    box = document.activeElement === document.body ? null : document.activeElement
  }
  frames.set(el, { own: false, left: -RECENT })
  return () => {
    frames.delete(el)
    if (over === el) over = null
    if (!frames.size) for (const [type, on] of Object.entries(heard)) window.removeEventListener(type, on, true)
  }
}
