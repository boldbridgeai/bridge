// Every window of the app's whole on a screen: inside one screen's work area (the screen less the
// taskbar on Windows, the menu bar and the Dock on a Mac), never bigger than it, as it opens and
// again whenever the screens change. Where a window was left (window.json, a device's window) is
// from the screens it was on then: a laptop since taken off its bigger monitor, a second screen
// unplugged, a screen scaled up (Windows' 125% or 150%, which leaves fewer points), or one to the
// left of or above the main one (negative x or y) no longer there. Opened there as it was, its title
// bar could be off the screen, and with it every way of moving it back: people saw nothing, or a
// window they couldn't reach.
// In Electron's points (DIPs), as its screen module gives them, on every platform.
//   fit(bounds, displays, { primary, slack })  bounds made whole on a screen: the one it's on most;
//                       none (off every screen), the nearest; no x and y, the main one, in its middle
//   minSize(min, displays, primary)            a window's minimum size, no bigger than that screen
//   fitOn(screen, bounds, o)                   fit, on the screens Electron's screen module says (as
//                                              given, if it can't say)
//   keep(win, screen, o)                       an open window made whole again (if it isn't)
//   watch(screen, windows, o)                  every one of windows() kept whole as the screens change

const num = (v) => typeof v === 'number' && Number.isFinite(v)
const area = (d) => d?.workArea || d?.bounds || null
const sizeOk = (a) => !!a && num(a.x) && num(a.y) && num(a.width) && num(a.height) && a.width > 0 && a.height > 0
// How much of rect r is on rect a (0: none).
function overlap(r, a) {
  const w = Math.min(r.x + r.width, a.x + a.width) - Math.max(r.x, a.x)
  const h = Math.min(r.y + r.height, a.y + a.height) - Math.max(r.y, a.y)
  return w > 0 && h > 0 ? w * h : 0
}
// How far point p is from rect a (0: inside).
function distance(p, a) {
  const dx = Math.max(a.x - p.x, 0, p.x - (a.x + a.width))
  const dy = Math.max(a.y - p.y, 0, p.y - (a.y + a.height))
  return Math.hypot(dx, dy)
}

// The screen a window at r belongs on: the one whose work area has most of it, else (off every
// screen) the one nearest its middle; with no position, the main one (primary), else the first.
function displayFor(r, displays, primary) {
  const list = (Array.isArray(displays) ? displays : []).filter((d) => sizeOk(area(d)))
  const main = primary && sizeOk(area(primary)) ? primary : list[0] || null
  if (!list.length) return main
  if (!r || !num(r.x) || !num(r.y)) return main
  const w = num(r.width) && r.width > 0 ? r.width : 1
  const h = num(r.height) && r.height > 0 ? r.height : 1
  const rect = { x: r.x, y: r.y, width: w, height: h }
  let best = null
  let most = 0
  for (const d of list) { const o = overlap(rect, area(d)); if (o > most) { most = o; best = d } }
  if (best) return best
  const mid = { x: r.x + w / 2, y: r.y + h / 2 }
  return list.reduce((a, d) => (distance(mid, area(d)) < distance(mid, area(a)) ? d : a), list[0])
}

// bounds ({ x, y, width, height }, x and y optional) made whole on a screen's work area: no bigger
// than it, and moved onto it as little as needed (or, with no position, in its middle). slack: how
// many points it may go past the work area's edges (the floating card's see-through margin, which
// sits past the edge of the screen when the card is put against it). No screens known: as given.
function fit(bounds, displays, { primary = null, slack = 0 } = {}) {
  const b = bounds || {}
  const d = displayFor(b, displays, primary)
  const a = area(d)
  const width0 = num(b.width) && b.width > 0 ? b.width : 800
  const height0 = num(b.height) && b.height > 0 ? b.height : 600
  if (!sizeOk(a)) return { ...(num(b.x) && num(b.y) ? { x: Math.round(b.x), y: Math.round(b.y) } : {}), width: Math.round(width0), height: Math.round(height0) }
  const s = num(slack) && slack > 0 ? slack : 0
  const width = Math.round(Math.min(width0, a.width + 2 * s))
  const height = Math.round(Math.min(height0, a.height + s))
  const placed = num(b.x) && num(b.y)
  const x = placed ? b.x : a.x + (a.width - width) / 2
  const y = placed ? b.y : a.y + (a.height - height) / 2
  // (Never above the top of the work area, slack or not: that's where a window's title bar is.)
  return {
    x: Math.round(Math.max(a.x - s, Math.min(x, a.x + a.width + s - width))),
    y: Math.round(Math.max(a.y, Math.min(y, a.y + a.height + s - height))),
    width,
    height,
  }
}

// A window's minimum size ({ width, height }) no bigger than the work area of the screen r is on:
// a minimum taller than a small screen (a laptop's at 150%) would push its bottom past the screen.
function minSize(min, displays, primary, r = null) {
  const a = area(displayFor(r, displays, primary))
  if (!sizeOk(a)) return { width: min.width, height: min.height }
  return { width: Math.min(min.width, Math.floor(a.width)), height: Math.min(min.height, Math.floor(a.height)) }
}

function fitOn(screen, bounds, { slack = 0 } = {}) {
  try { return fit(bounds, screen.getAllDisplays(), { primary: screen.getPrimaryDisplay(), slack }) } catch { return bounds }
}

const same = (a, b) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
// An open window made whole on a screen again, unless it's minimized, maximized or full screen
// (the system puts those on a screen itself). screen: Electron's. Whether it moved.
function keep(win, screen, { slack = 0 } = {}) {
  try {
    if (!win || win.isDestroyed() || win.isMinimized?.() || win.isMaximized?.() || win.isFullScreen?.()) return false
    const b = win.getBounds()
    const n = fit(b, screen.getAllDisplays(), { primary: screen.getPrimaryDisplay(), slack: typeof slack === 'function' ? slack(win) : slack })
    if (same(b, n)) return false
    win.setBounds(n)
    return true
  } catch { return false }
}

// windows(): the windows to keep whole (each { win, slack } or a window), looked at a moment after
// a screen is added, taken away or changed (its size, its scaling, the taskbar moved), once the
// system has moved them itself. moved(win): told for each that was moved.
function watch(screen, windows, { wait = 400, moved = null } = {}) {
  let timer = null
  const look = () => {
    timer = null
    for (const x of windows()) {
      const win = x?.win || x
      if (keep(win, screen, { slack: x?.slack || 0 })) moved?.(win)
    }
  }
  const soon = () => { clearTimeout(timer); timer = setTimeout(look, wait) }
  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, soon)
  return { look, stop: () => { clearTimeout(timer); for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.removeListener(ev, soon) } }
}

module.exports = { fit, fitOn, minSize, keep, watch, displayFor, overlap }
