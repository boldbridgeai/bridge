// Where the Talk card is in Bridge AI's window: at the top right, under the top bar, till it's dragged; from then on where
// it was put, on this computer, for every conversation. It's kept by the two edges it's nearest, so it stays there as the
// window is resized, and whole in it. Low in the window it opens upward, its bar where it was, as the meetings card does.
import { useRef, useState } from 'react'

const AT = 'cc-talk-at'
const W = 300 // its width (meetings.css .float-card)
const GAP = 16 // to the window's side
const TOP = 54 // under the top bar, where the desktop app takes the mouse for moving the window
const NEAR = 40 // let go this near an edge: against it
const usual = { right: GAP, top: 58 }
const saved = () => { try { const p = JSON.parse(localStorage.getItem(AT)); return p && ['left', 'right', 'top', 'bottom'].filter((k) => Number.isFinite(p[k])).length === 2 ? p : null } catch { return null } }

// The card's corner x, y (h tall) by its nearest edges: { left or right, top or bottom }.
export function byEdges(x, y, h, win = { w: window.innerWidth, h: window.innerHeight }) {
  const right = win.w - x - W, bottom = win.h - y - h
  const side = x < right ? { left: x < NEAR ? GAP : x } : { right: right < NEAR ? GAP : right }
  return { ...side, ...(y + h / 2 < win.h / 2 ? { top: Math.max(TOP, y) } : { bottom: bottom < NEAR ? GAP : bottom }) }
}
// Clear of the meetings card (o: its place on the screen, as the desktop app has it), which is over this window too:
// on its left, else on its right.
function clearOf(p, o) {
  if (!o) return p
  const z = window.bridgeApp?.zoom?.() || 1
  const at = { left: (o.x - window.screenX) / z, top: (o.y - window.screenY) / z, w: o.width / z, h: o.height / z }
  const x = p.left ?? window.innerWidth - W - p.right
  const row = p.top != null ? p.top < at.top + at.h && at.top < p.top + 340 : window.innerHeight - p.bottom > at.top && window.innerHeight - p.bottom - 340 < at.top + at.h
  if (!row || x >= at.left + at.w || x + W <= at.left) return p
  const { left: _l, right: _r, ...y } = p
  return at.left - W >= 8 ? { ...y, left: at.left - W } : at.left + at.w + W <= window.innerWidth - 8 ? { ...y, left: at.left + at.w } : p
}

// low: a meeting is being recorded in this window, whose Pause and Stop are at the top right: at the bottom, till it's
// dragged. off: a phone's, which has a place of its own (talkface.css).
export function useSpot({ off = false, low = false, beside = null }) {
  const [at, setAt] = useState(saved)
  const [dragging, setDragging] = useState(false)
  const here = useRef(false) // put there while this window's been open: that's where it's wanted
  const el = useRef(null)
  const drag = useRef(null)
  const upward = useRef(false) // as it was, while it's dragged
  if (off) return { ref: el, drag: {}, dragging: false, up: false, low: false }
  const down = (e) => {
    if (e.button !== 0 || e.target.closest('button, a, input, .tkf-said, .talk-sends, .talk-voice')) return
    const r = e.currentTarget.getBoundingClientRect()
    drag.current = { x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, h: r.height, moved: false }
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* a pointer that can't be captured: moves still come while it's over the card */ }
  }
  const move = (e) => {
    const d = drag.current
    if (!d || (!d.moved && Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) < 4)) return
    if (!d.moved) { d.moved = true; setDragging(true) }
    d.to = [Math.max(8, Math.min(window.innerWidth - W - 8, e.clientX - d.dx)), Math.max(TOP, Math.min(window.innerHeight - d.h - 8, e.clientY - d.dy))]
    setAt({ left: d.to[0], top: d.to[1] })
  }
  const up = () => {
    const d = drag.current
    drag.current = null
    if (!d?.moved) return
    const p = byEdges(...d.to, d.h)
    here.current = true
    setDragging(false)
    setAt(p)
    try { localStorage.setItem(AT, JSON.stringify(p)) } catch { /* till this window is loaded again, then */ }
  }
  const wanted = at || (low ? { right: GAP, bottom: 24 } : usual)
  const p = dragging || here.current ? wanted : clearOf(wanted, beside)
  if (!dragging) upward.current = p.bottom != null
  const side = (v, room) => (v == null ? 'auto' : `max(8px, min(${Math.round(v)}px, ${room}))`)
  const x = `calc(100vw - ${W + 8}px)`, y = 'calc(100vh - 64px)'
  return {
    ref: el, dragging, low: !at && low, up: upward.current,
    drag: { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up },
    style: { left: side(p.left, x), right: side(p.right, x), top: side(p.top, y), bottom: side(p.bottom, y) },
  }
}
