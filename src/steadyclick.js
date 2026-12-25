// What you press is what's clicked, though the page moved it while you pressed. Parts of the page
// arrive as their answers do, and a list pushed down between the press and the release had the click
// land beside what was pressed (an agent clicked in the sidebar didn't open), or, by touch, on what
// had come into its place. Only when what was pressed is still there and itself moved, and the
// pointer didn't: a press dragged off a button still does nothing, and what opens under the pointer
// from a press is left alone.
const CLICKS = 'button, a[href], [role="button"], [role="tab"], [role="menuitem"], [role="option"], label, summary, .tab-main'
const STILL = 8 // px the pointer may wander
const LONG = 1500 // ms: longer is a hold

export function steadyClicks(win = window) {
  let press = null
  const down = (e) => {
    press = null
    if (!e.isTrusted || !e.isPrimary || e.button) return
    const el = e.target?.closest?.(CLICKS)
    if (el) { const r = el.getBoundingClientRect(); press = { el, x: e.clientX, y: e.clientY, left: r.left, top: r.top, at: e.timeStamp } }
  }
  const click = (e) => {
    const was = press
    if (!e.isTrusted || !e.detail) return // (a key's, or ours)
    press = null
    if (!was || was.el.contains(e.target) || !was.el.isConnected || was.el.disabled) return
    if (e.timeStamp - was.at > LONG || Math.hypot(e.clientX - was.x, e.clientY - was.y) > STILL) return
    const r = was.el.getBoundingClientRect()
    if (!r.width || Math.hypot(r.left - was.left, r.top - was.top) < 2) return
    e.preventDefault()
    e.stopImmediatePropagation()
    was.el.click()
  }
  win.addEventListener('pointerdown', down, true)
  win.addEventListener('click', click, true)
  return () => { win.removeEventListener('pointerdown', down, true); win.removeEventListener('click', click, true) }
}
