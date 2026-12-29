// Undo: what you did here that can be taken back (a meeting deleted, archived, moved to a folder,
// combined, merged or separated, a picture taken out), the last ten, newest first. did() says what
// happened in the quiet note (settled.jsx) with Undo for ten seconds, and keeps it as a step: ⌘Z
// (Ctrl+Z) with nothing being typed takes back the last one, and again the one before, saying each
// time what came back; ⇧⌘Z (Ctrl+Shift+Z, Ctrl+Y) does it again. In a text field, a whiteboard, a
// document, a terminal and Mail the keys stay theirs. The desktop app's Edit › Undo and Redo ask here
// first (bridgeMenuUndo; desktop/contextmenu.js).
//
// A step: { text, back, undo, redo }: what's said now, what's said once it's taken back (or undo's own
// answer, a string), and the two ways. Without undo it's only said. What can't be taken back (a
// message sent, an agent's work, a thing deleted for good) isn't one. Kept while this window is open;
// what was deleted is in Recently Deleted for longer (trash/RecentlyDeleted.jsx).
import { say } from './settled.jsx'
import { t } from './i18n/index.js'

const MOST = 10
const NOTE_MS = 10_000
let done = [] // oldest first
let undone = []
let busy = Promise.resolve() // one at a time, in the order asked for

const tell = (step) => say(step.text, step.undo ? () => undoStep(step) : null, { ms: NOTE_MS })
// quiet: kept as a step, and said by whoever did it. -> the way back, for an Undo of its own there (once,
// whichever way it's asked for).
export function did(step, { quiet = false } = {}) {
  if (step.undo) { done = [...done, step].slice(-MOST); undone = [] }
  if (!quiet) tell(step)
  return () => undoStep(step)
}
const turn = (fn) => { const p = busy.then(fn); busy = p.catch(() => {}); return p }
const undoStep = (step) => turn(async () => {
  const s = step ? done.find((x) => x === step) : done.at(-1)
  if (!s) return
  done = done.filter((x) => x !== s)
  try {
    const said = await s.undo()
    if (s.redo) undone = [...undone, s].slice(-MOST)
    say(typeof said === 'string' ? said : s.back, null, { ms: 5000 })
  } catch (e) {
    if (e.noAnswer || e.code === 'elsewhere') done = [...done, s] // (not heard, or not from here: still there to try again)
    say(t("Couldn't undo it: {why}", { why: e.message }))
  }
})
const redoStep = () => turn(async () => {
  const s = undone.at(-1)
  if (!s) return
  undone = undone.slice(0, -1)
  try {
    await s.redo()
    done = [...done, s].slice(-MOST)
    tell(s)
  } catch (e) {
    if (e.noAnswer) undone = [...undone, s]
    say(t("Couldn't do it again: {why}", { why: e.message }))
  }
})

// ---------- The keys ----------
const TYPING = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="range"]):not([type="color"]):not([type="file"]), textarea, [contenteditable]:not([contenteditable="false"]), [role="textbox"]'
// Screens with an undo of their own (or whose keys go on to a program: a terminal).
const OWN = '.xterm, .wb-canvas, .excalidraw, .sd-file, .mailv, .shot-ed, iframe'
let pressedIn = null // the last press was in one of them: its keys then come to the page itself
const theirs = (el) => !!el?.closest?.(`${TYPING}, ${OWN}`) || ((!el || el === document.body || el === document.documentElement) && !!pressedIn?.isConnected)
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
// Which one a key asks for: 'undo', 'redo' or null.
function asked(e) {
  if (e.altKey || !(MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)) return null
  const k = String(e.key || '').toLowerCase()
  if (k === 'z') return e.shiftKey ? 'redo' : 'undo'
  return !MAC && k === 'y' && !e.shiftKey ? 'redo' : null
}
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => { pressedIn = e.target?.closest?.(OWN) || null }, true)
  window.addEventListener('keydown', (e) => {
    const what = asked(e)
    if (!what || e.defaultPrevented || e.isComposing || theirs(e.target)) return
    if (!(what === 'undo' ? done : undone).length) return
    e.preventDefault()
    if (!e.repeat) (what === 'undo' ? undoStep(null) : redoStep())
  })
  // Edit › Undo or Redo picked in the menu bar: true when it was taken here, so the window's own
  // (what's typed) isn't. Nothing to take back is said, as nothing else would.
  window.bridgeMenuUndo = (what) => {
    if (theirs(document.activeElement)) return false
    if (what === 'redo') { if (undone.length) redoStep(); else say(t('Nothing to redo.')) } else if (done.length) undoStep(null); else say(t('Nothing to undo.'))
    return true
  }
}
