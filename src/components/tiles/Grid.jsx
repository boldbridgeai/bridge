import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { gridOf, looksOf } from '../../../shared/homelayout.js'
import { t } from '../../i18n/index.js'

// Home's grid: tiles in your order, packed densely (CSS grid's dense flow, so resizing one never leaves
// a hole), as many columns as fit (shared/homelayout.js gridOf). In Edit Home each tile gets × to hide
// it and a corner to resize it, and the grid's cells show faintly:
//   - drag a tile to move it: it follows the pointer (or finger) and the others make room with a
//     short spring;
//   - drag its corner to resize it: an outline follows the pointer and the tile snaps to whole cells,
//     showing "3 × 2", within its own limits;
//   - with the keyboard: arrows move the tile in focus (Up and Down to the place of the tile above or
//     below it), Shift and arrows resize it, Delete hides it; each change is said for a screen reader.
// On a phone, press and hold a tile to start arranging. With Reduce Motion, nothing springs.
// ids: the tiles in order; sizeOf(id), limitsOf(id): its size and its { min, max }; nameOf(id);
// tile(id, looks): its inside ({ head, body, cls, label, app }); onOrder(ids), onSize(id, [w, h]),
// onHide(id): kept by the caller; end: what goes after the last tile (Make a Widget).
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const SPRING = 'cubic-bezier(.22, 1.2, .36, 1)'
const HOLD = 500

export default function Grid({ ids, sizeOf, limitsOf, nameOf, tile, editing, onEdit, onOrder, onSize, onHide, compact = false, phone = false, end = null, label }) {
  const wrap = useRef(null)
  const grid = useRef(null)
  const [width, setWidth] = useState(0)
  const [order, setOrder] = useState(null) // while a tile is being dragged: the order shown
  const [live, setLive] = useState(null) // while a corner is dragged: { id, size }
  const [said, setSaid] = useState('')
  const drag = useRef(null)
  const firstRects = useRef(null)
  const focusAfter = useRef(null)

  useLayoutEffect(() => {
    const el = wrap.current
    if (!el) return undefined
    const measure = () => setWidth(el.clientWidth)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const g = gridOf(width || 800, { compact, phone })
  const shown = order || ids
  const sizeNow = (id) => (live?.id === id ? live.size : sizeOf(id))
  const say = (text) => { setSaid(''); requestAnimationFrame(() => setSaid(text)) }

  // The others make room with a short spring: where each was, then where it is, eased between.
  const snap = () => {
    if (calm() || !grid.current) return
    firstRects.current = new Map([...grid.current.querySelectorAll(':scope > [data-tile]')].map((e) => [e.dataset.tile, e.getBoundingClientRect()]))
  }
  useLayoutEffect(() => {
    const first = firstRects.current
    if (!first || !grid.current) return
    firstRects.current = null
    for (const e of grid.current.querySelectorAll(':scope > [data-tile]')) {
      const a = first.get(e.dataset.tile)
      if (!a || e.classList.contains('dragging')) continue
      const b = e.getBoundingClientRect()
      const dx = a.left - b.left
      const dy = a.top - b.top
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1) continue
      e.animate([{ transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scale(${b.width ? a.width / b.width : 1}, ${b.height ? a.height / b.height : 1})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: 380, easing: SPRING })
    }
  })
  // After a move by the keyboard, the focus stays on the tile that moved.
  useEffect(() => {
    const id = focusAfter.current
    if (!id) return
    focusAfter.current = null
    grid.current?.querySelector(`[data-tile="${CSS.escape(id)}"]`)?.focus()
  })

  const move = (id, to) => {
    const from = ids.indexOf(id)
    if (from < 0 || to === from || to < 0 || to >= ids.length) return
    const next = [...ids]
    next.splice(from, 1)
    next.splice(to, 0, id)
    snap()
    focusAfter.current = id
    onOrder(next)
    say(t('{name}: place {n} of {m}', { name: nameOf(id), n: to + 1, m: next.length }))
  }
  const resize = (id, dw, dh) => {
    const l = limitsOf(id)
    const [w, h] = sizeOf(id)
    const cw = Math.min(w, g.cols)
    const nw = Math.max(l.min[0], Math.min(l.max[0], g.cols, cw + dw))
    const nh = Math.max(l.min[1], Math.min(l.max[1], h + dh))
    if (nw === cw && nh === h) { say(t('{name} is already {w} by {h}, as far as it goes', { name: nameOf(id), w: cw, h })); return }
    snap()
    focusAfter.current = id
    onSize(id, [nw, nh])
    say(t('{name}: {w} by {h}', { name: nameOf(id), w: nw, h: nh }))
  }
  const hide = (id) => {
    const i = ids.indexOf(id)
    const next = ids[i + 1] || ids[i - 1]
    snap()
    if (next) focusAfter.current = next
    onHide(id)
    say(t("{name} is off Home. It's under Add.", { name: nameOf(id) }))
  }
  // Up and Down: the place of the tile above or below, by where they are on the screen.
  const vertical = (id, dir) => {
    const els = [...grid.current.querySelectorAll(':scope > [data-tile]')]
    const me = els.find((e) => e.dataset.tile === id)?.getBoundingClientRect()
    if (!me) return
    const cx = me.left + me.width / 2
    const cands = els.filter((e) => e.dataset.tile !== id).map((e) => ({ id: e.dataset.tile, r: e.getBoundingClientRect() }))
      .filter((x) => (dir < 0 ? x.r.bottom <= me.top + 2 : x.r.top >= me.bottom - 2))
      .sort((a, b) => (dir < 0 ? b.r.bottom - a.r.bottom : a.r.top - b.r.top) || Math.abs(a.r.left + a.r.width / 2 - cx) - Math.abs(b.r.left + b.r.width / 2 - cx))
    const row = cands.filter((x) => Math.abs((dir < 0 ? x.r.bottom : x.r.top) - (dir < 0 ? cands[0]?.r.bottom : cands[0]?.r.top)) < 4)
    const best = row.sort((a, b) => Math.abs(a.r.left + a.r.width / 2 - cx) - Math.abs(b.r.left + b.r.width / 2 - cx))[0]
    if (best) move(id, ids.indexOf(best.id))
    else say(dir < 0 ? t('{name} is at the top', { name: nameOf(id) }) : t('{name} is at the bottom', { name: nameOf(id) }))
  }
  const onKey = (e, id) => {
    if (!editing || e.target !== e.currentTarget) return
    const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (k) {
      e.preventDefault()
      if (e.shiftKey) resize(id, k[0], k[1])
      else if (k[0]) move(id, ids.indexOf(id) + k[0])
      else vertical(id, k[1])
    } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); hide(id) }
  }

  // Dragging: a tile (to move it), or its corner (to resize it). A finger that moves before the hold
  // is a scroll; one held still starts arranging (on a phone).
  const hold = useRef(null)
  const held = useRef(false) // a long press just started arranging: the click that ends it is swallowed
  const cancelHold = useCallback(() => {
    const h = hold.current
    if (!h) return
    clearTimeout(h.t)
    h.off?.()
    hold.current = null
  }, [])
  const cellW = () => (grid.current ? (grid.current.clientWidth - g.gap * (g.cols - 1)) / g.cols : g.colW)
  const down = (e, id) => {
    if (e.button > 0) return
    held.current = false
    if (!editing) {
      // A long press with a finger or a pen, anywhere on a tile but in a field: Edit Home, as on a
      // phone's home screen (the tap that ends it doesn't press what it was on). Any scroll, second
      // finger, release outside the grid or small drag cancels it so scrolling never trips Edit Home.
      if (e.pointerType === 'mouse' || e.isPrimary === false || e.target.closest('input, textarea, select, [contenteditable="true"]')) {
        cancelHold()
        return
      }
      if (hold.current) { cancelHold(); return }
      const from = { x: e.clientX, y: e.clientY }
      const pid = e.pointerId
      const onMove = (ev) => {
        if (ev.pointerId !== pid) return
        if (Math.abs(ev.clientY - from.y) > 6 || Math.hypot(ev.clientX - from.x, ev.clientY - from.y) > 8) cancelHold()
      }
      const onTouchMove = (ev) => {
        if (ev.touches.length > 1) { cancelHold(); return }
        const pt = ev.touches[0]
        if (pt && (Math.abs(pt.clientY - from.y) > 6 || Math.hypot(pt.clientX - from.x, pt.clientY - from.y) > 8)) cancelHold()
      }
      const onEnd = (ev) => { if (ev.pointerId === pid) cancelHold() }
      const onOther = (ev) => { if (ev.pointerId !== pid) cancelHold() }
      const off = () => {
        window.removeEventListener('pointermove', onMove, true)
        window.removeEventListener('pointerup', onEnd, true)
        window.removeEventListener('pointercancel', onEnd, true)
        window.removeEventListener('pointerdown', onOther, true)
        window.removeEventListener('touchmove', onTouchMove, true)
        window.removeEventListener('touchcancel', cancelHold, true)
        window.removeEventListener('scroll', cancelHold, true)
      }
      window.addEventListener('pointermove', onMove, { capture: true, passive: true })
      window.addEventListener('pointerup', onEnd, { capture: true, passive: true })
      window.addEventListener('pointercancel', onEnd, { capture: true, passive: true })
      window.addEventListener('pointerdown', onOther, { capture: true, passive: true })
      window.addEventListener('touchmove', onTouchMove, { capture: true, passive: true })
      window.addEventListener('touchcancel', cancelHold, { capture: true, passive: true })
      window.addEventListener('scroll', cancelHold, { capture: true, passive: true })
      hold.current = {
        pid, from, off,
        t: setTimeout(() => {
          off()
          hold.current = null
          held.current = true
          onEdit(true, { press: true })
          say(t('Arranging Home. Drag a tile to move it, or its corner to resize it.'))
        }, HOLD),
      }
      return
    }
    if (e.target.closest('.ht-x')) return
    const el = e.currentTarget
    const r = el.getBoundingClientRect()
    const l = limitsOf(id)
    drag.current = { id, el, pid: e.pointerId, x: e.clientX, y: e.clientY, r, started: false, resize: !!e.target.closest('.ht-rz'), size: [Math.min(sizeOf(id)[0], g.cols), sizeOf(id)[1]], min: l.min, max: l.max, order: [...ids], cool: 0 }
    try { el.setPointerCapture(e.pointerId) } catch { /* gone */ }
    if (e.pointerType !== 'mouse') e.preventDefault()
  }
  const moveP = (e) => {
    const h = hold.current
    if (h && e.pointerId === h.pid && (Math.abs(e.clientY - h.from.y) > 6 || Math.hypot(e.clientX - h.from.x, e.clientY - h.from.y) > 8)) cancelHold()
    const d = drag.current
    if (!d || e.pointerId !== d.pid) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.started) {
      if (Math.hypot(dx, dy) < 4) return
      d.started = true
      if (d.resize) {
        d.el.classList.add('resizing')
        d.band = document.createElement('div')
        d.band.className = 'ht-band'
        grid.current.append(d.band)
      } else {
        d.float = d.el.cloneNode(true)
        d.float.classList.add('ht-float')
        d.float.removeAttribute('data-tile')
        d.float.removeAttribute('role')
        d.float.setAttribute('aria-hidden', 'true')
        Object.assign(d.float.style, { width: `${d.r.width}px`, height: `${d.r.height}px`, left: `${d.r.left}px`, top: `${d.r.top}px`, gridColumn: '', gridRow: '' })
        document.body.append(d.float)
        d.el.classList.add('dragging')
        setOrder([...ids])
      }
    }
    e.preventDefault()
    if (d.resize) {
      const cw = cellW()
      const pw = Math.max(cw * 0.6, d.r.width + dx)
      const ph = Math.max(g.rh * 0.6, d.r.height + dy)
      Object.assign(d.band.style, { left: `${d.el.offsetLeft}px`, top: `${d.el.offsetTop}px`, width: `${pw}px`, height: `${ph}px` })
      const w = Math.min(g.cols, d.max[0], Math.max(d.min[0], Math.round((pw + g.gap) / (cw + g.gap))))
      const hh = Math.min(d.max[1], Math.max(d.min[1], Math.round((ph + g.gap) / (g.rh + g.gap))))
      if (w !== d.size[0] || hh !== d.size[1]) { d.size = [w, hh]; snap(); setLive({ id: d.id, size: d.size }) }
      return
    }
    d.float.style.left = `${e.clientX - (d.x - d.r.left)}px`
    d.float.style.top = `${e.clientY - (d.y - d.r.top)}px`
    d.at = { x: e.clientX, y: e.clientY }
    const wait = d.cool - performance.now()
    // Moved again too soon after the tiles last moved: where the finger is then is still where it
    // goes, once they've settled (a finger that stops right there moves nothing more).
    if (wait > 0) { clearTimeout(d.later); d.later = setTimeout(() => { if (drag.current === d) place(d) }, wait); return }
    place(d)
  }
  // Where a dragged tile goes, from where the pointer is: before or after the tile it's over.
  const place = (d) => {
    const { x: px, y: py } = d.at
    const over = [...grid.current.querySelectorAll(':scope > [data-tile]')].find((x) => {
      if (x.dataset.tile === d.id) return false
      const r = x.getBoundingClientRect()
      return px >= r.left && px <= r.right && py >= r.top && py <= r.bottom
    })
    if (!over) return
    const r = over.getBoundingClientRect()
    const before = px < r.left + r.width / 2
    const key = `${over.dataset.tile}${before ? '<' : '>'}`
    if (key === d.key) return
    d.key = key
    d.cool = performance.now() + 160
    const next = d.order.filter((x) => x !== d.id)
    const at = next.indexOf(over.dataset.tile)
    next.splice(before ? at : at + 1, 0, d.id)
    d.order = next
    snap()
    setOrder(next)
  }
  const up = (e, cancel = false) => {
    cancelHold()
    const d = drag.current
    if (!d || e.pointerId !== d.pid) return
    drag.current = null
    clearTimeout(d.later)
    if (!d.started) return
    // Let go before the tiles settled from the last move: it goes where the finger let go.
    if (!cancel && !d.resize && d.at && d.cool > performance.now()) { d.cool = 0; place(d) }
    if (d.resize) {
      d.el.classList.remove('resizing')
      d.band?.remove()
      setLive(null)
      if (!cancel) { onSize(d.id, d.size); say(t('{name}: {w} by {h}', { name: nameOf(d.id), w: d.size[0], h: d.size[1] })) }
      return
    }
    const done = () => { d.float?.remove(); d.el.classList.remove('dragging') }
    const to = d.el.getBoundingClientRect()
    if (calm() || cancel) done()
    else d.float.animate([{ left: d.float.style.left, top: d.float.style.top }, { left: `${to.left}px`, top: `${to.top}px`, transform: 'none' }], { duration: 220, easing: SPRING, fill: 'forwards' }).finished.then(done, done)
    setOrder(null)
    if (!cancel && d.order.join() !== ids.join()) { onOrder(d.order); say(t('{name}: place {n} of {m}', { name: nameOf(d.id), n: d.order.indexOf(d.id) + 1, m: d.order.length })) }
  }
  // Escape while dragging: put back.
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape' && drag.current?.started) { e.preventDefault(); e.stopPropagation(); up({ pointerId: drag.current.pid }, true) } }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })
  useEffect(() => { if (editing) cancelHold(); else held.current = false }, [editing, cancelHold])
  useEffect(() => () => { cancelHold(); drag.current?.float?.remove() }, [cancelHold])

  // The faint cells while arranging: enough rows for what's there, and one more to grow into.
  const cells = useCallback(() => {
    if (!editing) return 0
    const el = grid.current
    const rows = el ? Math.max(1, Math.ceil((el.offsetHeight + g.gap) / (g.rh + g.gap))) + 1 : 4
    return rows * g.cols
  }, [editing, g.cols, g.gap, g.rh])

  return (
    <div ref={wrap} className={`ht-wrap${editing ? ' editing' : ''}${phone ? ' phone' : ''}`} style={{ '--cols': g.cols, '--rh': `${g.rh}px`, '--gap': `${g.gap}px` }}>
      {editing && <div className="ht-cells" aria-hidden="true">{Array.from({ length: cells() }, (_, i) => <i key={i} />)}</div>}
      <div ref={grid} className="ht-grid" role="list" aria-label={label || t('Home')} onPointerMove={moveP} onPointerUp={(e) => up(e)} onPointerCancel={(e) => up(e, true)}>
        {shown.map((id) => {
          const size = sizeNow(id)
          const lk = looksOf(size, g)
          const x = tile(id, lk)
          if (!x) return null
          const compactEmpty = !editing && phone && !!x.empty && lk.h > 1
          const rowSpan = compactEmpty ? 1 : lk.h
          const clickable = !editing && !!x.onClick
          const cls = ['ht', rowSpan >= 2 && 'h2', rowSpan >= 3 && 'h3', lk.roomy && 'roomy', lk.wide && 'wide', lk.narrow && 'narrow', compactEmpty && 'ht-empty-compact', x.app && lk.w === 1 && rowSpan === 1 && 'ht-app', clickable && 'ht-click', x.cls].filter(Boolean).join(' ')
          return (
            <div key={id} data-tile={id} data-empty-compact={compactEmpty ? '1' : undefined} role="listitem" className={cls} style={{ gridColumn: `span ${lk.w}`, gridRow: `span ${rowSpan}` }}
              tabIndex={editing ? 0 : undefined} aria-label={editing ? t('{name}, {w} by {h}', { name: nameOf(id), w: lk.w, h: lk.h }) : undefined}
              aria-roledescription={editing ? t('movable tile') : undefined}
              onKeyDown={(e) => onKey(e, id)} onPointerDown={(e) => down(e, id)}
              onClick={clickable ? (e) => {
                if (held.current) return
                if (e.target.closest('button, a, input, textarea, select, [role="menu"], .ht-menu, .ht-x, .ht-rz')) return
                x.onClick()
              } : undefined}
              onClickCapture={(e) => { if (held.current) { held.current = false; e.preventDefault(); e.stopPropagation() } }}
              onContextMenu={(e) => { if (hold.current || held.current || (editing && e.pointerType !== 'mouse')) e.preventDefault() }}>
              {x.head}
              <div className="ht-b">{x.body}</div>
              {editing && (
                <>
                  <button type="button" className="ht-x" onClick={(e) => { e.stopPropagation(); hide(id) }} aria-label={t('Take {name} off Home', { name: nameOf(id) })} title={t('Take it off Home')}><Icon name="minus" size={12} /></button>
                  <span className="ht-rz" title={t('Drag to resize')} aria-hidden="true" />
                  <span className="ht-sz" aria-hidden="true">{lk.w} × {lk.h}</span>
                </>
              )}
            </div>
          )
        })}
        {end}
      </div>
      <p className="ht-said" aria-live="polite">{said}</p>
    </div>
  )
}
