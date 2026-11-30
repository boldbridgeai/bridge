import { WebglAddon } from '@xterm/addon-webgl'

// A terminal drawn by the GPU (xterm.js's WebGL renderer), not row by row as page elements: an
// agent's screen changes many times a second, and drawn as elements that kept a window's main
// thread busy (14% for one fast terminal, twice that with two windows on it). Where WebGL isn't
// there, the terminal carries on drawn as before. Not for the small previews of many agents at
// once, which would use up the contexts a browser allows. cc-term-dom true in this device's storage
// keeps the old way (the tests read a terminal's rows as text). Call after term.open(); onSwap(),
// if given, is called once the terminal is drawn another way, so its size can be fitted again.
//
// Only a terminal on screen keeps a GPU context: one hidden for HIDDEN_MS (a tab you're not on, an
// agent's Chat in front of its Terminal) gives it back, and gets a new one when it's shown again.
// A browser allows about 16 at once and takes the oldest away past that; a context is given back
// at once when its terminal closes, not whenever the page's memory is next swept.
//
// The GPU draws each glyph from a sheet drawn for one device pixel ratio (2 on a Retina screen),
// into cells sized for one. xterm.js redraws the sheet whenever it needs to (a context the GPU gave
// back after a reset, a new theme or size) at the ratio of that moment, but sizes the cells again
// only when it hears the ratio changed: a sheet redrawn while the ratio was briefly another
// (waking from sleep, a screen plugged in or out) then stays, and every glyph is drawn half or
// twice its size in its cell, letters spread apart with rows far taller than the text, until the
// app restarts. So the ratio the sheet and the cells were made for is checked against the screen's
// when it changes, when the window comes back, every couple of seconds, and whenever xterm.js makes
// a new sheet; when they differ, the terminal is given a new GPU renderer made at the screen's.
// A context lost and not given back (more terminals than the browser allows, the GPU gone): drawn
// as elements meanwhile, and the GPU tried again (once more while on screen, and when next shown).
const HIDDEN_MS = 10000
const RETRIES = 2 // losses in a minute while on screen before it waits to be shown again
const CHECK_MS = 2000

const all = new Set()
let every = null
let media = null
const near = (a, b) => Math.abs(a - b) < 0.01
const checkAll = () => {
  if (document.visibilityState === 'hidden') return
  for (const g of all) g.check()
}
const onRatio = () => { watchRatio(); checkAll() }
function watchRatio() {
  try {
    media?.removeEventListener('change', onRatio)
    media = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
    media.addEventListener('change', onRatio)
  } catch { media = null }
}
function watch(g) {
  all.add(g)
  if (every) return
  every = setInterval(checkAll, CHECK_MS)
  window.addEventListener('resize', checkAll)
  window.addEventListener('focus', checkAll)
  document.addEventListener('visibilitychange', checkAll)
  watchRatio()
}
function unwatch(g) {
  all.delete(g)
  if (all.size || !every) return
  clearInterval(every)
  every = null
  window.removeEventListener('resize', checkAll)
  window.removeEventListener('focus', checkAll)
  document.removeEventListener('visibilitychange', checkAll)
  try { media?.removeEventListener('change', onRatio) } catch { /* gone */ }
  media = null
}

export default function gpu(term, { onSwap } = {}) {
  try { if (localStorage.getItem('cc-term-dom') === 'true') return null } catch { /* no storage: the GPU */ }
  const el = term.element
  if (!el) return null
  const ratio = () => (el.ownerDocument?.defaultView || window).devicePixelRatio || 1
  let addon = null
  let gl = null // its context, given back when it's done with
  let sheetAt = 0 // the ratio its glyph sheet was drawn for
  let shown = el.offsetWidth > 0 && el.offsetHeight > 0
  let stale = false // drawn as elements, and those measured while hidden
  let losses = 0 // contexts lost one soon after another
  let loadedAt = 0
  let failed = false // no WebGL here: tried again when next shown
  let gone = false
  let hideTimer = null
  let soonTimer = null
  const soon = (ms) => { clearTimeout(soonTimer); soonTimer = setTimeout(() => g.check(), ms) }

  const unload = () => {
    if (!addon) return
    const a = addon
    const c = gl
    addon = null
    gl = null
    try { a.dispose() } catch { /* gone */ }
    try { if (c && !c.isContextLost()) c.getExtension('WEBGL_lose_context')?.loseContext() } catch { /* gone */ }
    // xterm.js draws it as elements now; made while hidden, they're measured again once shown.
    if (!shown) stale = true
  }
  const load = () => {
    if (addon || gone) return false
    let a = null
    try {
      a = new WebglAddon()
      a.onContextLoss(() => {
        if (addon !== a) return
        losses = Date.now() - loadedAt > 60000 ? 1 : losses + 1
        unload()
        soon(1000)
      })
      a.onChangeTextureAtlas(() => { if (addon !== a) return; sheetAt = ratio(); soon(0) })
      term.loadAddon(a)
    } catch {
      try { a?.dispose() } catch { /* never loaded */ }
      failed = true
      return false
    }
    addon = a
    sheetAt = ratio()
    loadedAt = Date.now()
    stale = false
    try { gl = el.querySelector('.xterm-screen > canvas:not(.xterm-link-layer)')?.getContext('webgl2') || null } catch { gl = null }
    return true
  }
  // The device pixel ratio the cells were sized for (xterm.js's own measure, as its fit addon reads it).
  const cellRatio = () => {
    try {
      const d = term._core._renderService.dimensions
      return d.css.cell.width > 0 && d.device.cell.width > 0 ? d.device.cell.width / d.css.cell.width : null
    } catch { return null }
  }
  // Rows drawn as elements, measured again now they're on screen (hidden, every glyph measured 0
  // wide, and the space between letters a whole cell).
  const remeasure = () => {
    stale = false
    try { term._core._renderService.handleCharSizeChanged() } catch { /* another xterm.js */ }
    try { term.refresh(0, term.rows - 1) } catch { /* gone */ }
  }

  const g = {
    check() {
      if (gone || !shown) return
      if (!addon) {
        if (!failed && losses < RETRIES && load()) { onSwap?.(); return }
        if (stale) remeasure()
        return
      }
      const now = ratio()
      const cell = cellRatio()
      if (near(sheetAt, now) && (cell == null || near(cell, now))) return
      unload()
      load()
      onSwap?.()
    },
  }
  // On screen or not (display: none is no size at all). Seen before the page's own observers see
  // the size (they're made after this), so they fit the terminal as it's drawn now.
  const ro = new ResizeObserver((entries) => {
    const r = entries[entries.length - 1].contentRect
    const now = r.width > 0 && r.height > 0
    if (now === shown) return
    shown = now
    clearTimeout(hideTimer)
    if (now) { losses = 0; failed = false; g.check(); return }
    hideTimer = setTimeout(() => { if (!shown) unload() }, HIDDEN_MS)
  })
  ro.observe(el)
  term.loadAddon({
    activate() {},
    dispose() {
      gone = true
      ro.disconnect()
      clearTimeout(hideTimer)
      clearTimeout(soonTimer)
      unload()
      unwatch(g)
    },
  })
  watch(g)
  if (shown) load()
  return g
}
