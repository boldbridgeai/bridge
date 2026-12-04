import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { useAppearance } from '../appearance.js'
import { machineId } from '../api.js'
import { t } from '../i18n/index.js'
import './phonetabs.css'

// The phone's tabs (App.jsx): every place a computer opens from its sidebar and ⌘K, in one row along
// the bottom that scrolls sideways (with momentum, as a phone's own lists do), so nothing waits
// behind a More. Each is a tab of the same size, icon over name, a whole thumb's height.
//
// That it scrolls is plain to see: the tabs are as wide as makes the last one in view cut in half
// (the widest name decides how many fit, so a bigger text size or a longer language has fewer, still
// with one cut), and the edge with more tabs past it fades out. A tab with a count (Needs You, Bots)
// that is scrolled out of view leaves a dot at that edge. The tab on screen is brought into view
// whatever picked it (a tap, a link, ⌘K, a notification, Back, the app opening), and where the row
// was scrolled to is kept for this window (sessionStorage), each computer it shows apart.
//
// It keeps clear of the iPhone app's swipe from the left edge (Back in the app, its own edge swipe):
// the row starts 20 px in from the screen's edge (phonetabs.css), it pans only sideways and its
// overscroll stays its own, and the page itself never scrolls sideways. Arrow keys (and Home, End) move between the tabs;
// Enter or Space opens one, as a tap does.
// tabs: [{ id, icon, label, count, rec, tour }], in order. on: the id of the one showing. onPick(id):
// tapped, again too (a tab tapped again goes to its top). held: kept out of sight until the settings
// say which tabs there are.
const KEY = `bridge-tabbar-at${machineId ? `@${machineId}` : ''}` // where the row is scrolled to, in tabs
// One tab's width as drawn, the row's unit: where it's scrolled to is kept in tabs, so it stays put
// when the tabs come out wider or narrower (the app's font loading, another text size).
const unit = (sc) => sc.querySelector('[role="tab"]')?.getBoundingClientRect().width || 1
// The app's font still on its way: the names' widths, and so the tabs', aren't the ones to go by yet.
const fontsLoading = () => document.fonts?.status === 'loading'
const MIN = 64 // no tab narrower: a thumb's width
const PAD = 16 // room around a tab's name, 8 px each side
const FADE = 24 // the faded edge, as wide as the CSS draws it
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export default function PhoneTabs({ tabs, on, onPick, held = false }) {
  const [look] = useAppearance()
  const row = useRef(null)
  const [w, setW] = useState(0) // each tab's width, once measured
  const [edge, setEdge] = useState({ l: false, r: false, dl: false, dr: false })
  const onRef = useRef(on)
  onRef.current = on
  const showRef = useRef(null)
  const ids = tabs.map((x) => `${x.id}:${x.label}`).join('|')

  // How wide each tab is: as many whole ones as fit, and half of one more.
  const fit = useCallback(() => {
    const sc = row.current
    if (!sc || !sc.clientWidth) return
    const room = sc.clientWidth
    let widest = 0
    for (const n of sc.querySelectorAll('.tab-label')) widest = Math.max(widest, n.scrollWidth)
    const least = Math.max(MIN, Math.ceil(widest + PAD))
    const whole = Math.max(1, Math.floor(room / least - 0.5))
    const each = tabs.length * least <= room ? room / tabs.length : room / (whole + 0.5)
    setW((x) => (Math.abs(x - each) < 0.5 ? x : each))
  }, [tabs.length])

  // Which edges have more past them, and whether a tab with a count is out of view past one.
  const see = useCallback(() => {
    const sc = row.current
    if (!sc) return
    const x = sc.scrollLeft
    const max = sc.scrollWidth - sc.clientWidth
    const box = sc.getBoundingClientRect()
    let dl = false
    let dr = false
    for (const b of sc.querySelectorAll('[role="tab"] .badge:not(.rec)')) {
      const r = b.getBoundingClientRect()
      if (r.right < box.left + FADE) dl = true
      if (r.left > box.right - FADE) dr = true
    }
    const now = { l: x > 2, r: x < max - 2, dl, dr }
    setEdge((e) => (e.l === now.l && e.r === now.r && e.dl === now.dl && e.dr === now.dr ? e : now))
  }, [])

  // Where the row was, for this window: put back before it's first drawn, as soon as it has its size
  // (a page still being laid out has none to scroll), and again as its tabs take their width once
  // the app's font is in. Not once a finger or a tab has moved it since.
  const kept = useRef(null) // { at: in tabs, until }
  const putBack = useCallback(() => {
    const sc = row.current
    const k = kept.current
    if (!k || !sc || sc.scrollWidth <= sc.clientWidth) return false
    if (Date.now() > k.until) { kept.current = null; return false }
    const x = k.at * unit(sc)
    if (Math.abs(sc.scrollLeft - x) <= 1) return false
    sc.scrollLeft = x
    return true
  }, [])
  useLayoutEffect(() => {
    try { const at = Number(sessionStorage.getItem(KEY)); if (at > 0) kept.current = { at, until: Date.now() + 3000 } } catch { /* no storage */ }
    putBack()
  }, [putBack])
  useLayoutEffect(() => { fit() }, [fit, ids, look.text, look.font])
  useEffect(() => {
    const sc = row.current
    if (!sc) return undefined
    let frame = 0
    // (Its size changed: the phone turned, the window resized, the text drawn in its font.)
    const soon = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; fit(); putBack(); showRef.current?.(onRef.current); see() }) }
    const size = new ResizeObserver(soon)
    size.observe(sc)
    document.fonts?.ready?.then(soon)
    document.fonts?.addEventListener?.('loadingdone', soon)
    return () => { cancelAnimationFrame(frame); size.disconnect(); document.fonts?.removeEventListener?.('loadingdone', soon) }
  }, [fit, see, putBack])

  const aim = useRef(null) // where the row is gliding to: { to, at }
  // Once it stops: where it is kept, and a glide that stopped short of where it was going (one glide
  // taking over from another can, in Chromium) put there.
  const saving = useRef(0)
  const onScroll = () => {
    if (!aim.current && putBack()) return
    see()
    clearTimeout(saving.current)
    saving.current = setTimeout(() => {
      const sc = row.current
      if (!sc) return
      const a = aim.current
      if (a && Date.now() - a.at < 3000 && Math.abs(sc.scrollLeft - a.to) >= 0.5) sc.scrollLeft = a.to
      aim.current = null
      try { sessionStorage.setItem(KEY, (sc.scrollLeft / unit(sc)).toFixed(3)) } catch { /* no storage */ }
    }, 150)
  }
  useEffect(() => () => clearTimeout(saving.current), [])

  // A tab brought into view: left alone when it's whole on screen already (out from under the fades),
  // else to the middle, as far as the row goes. While the row is still gliding to another one, where
  // it's going is where it is (aim; a finger on the row ends that).
  const show = useCallback((id, smooth = true) => {
    const sc = row.current
    const el = sc?.querySelector(`[role="tab"][data-tab="${CSS.escape(id)}"]`)
    if (!el || !sc.clientWidth) return
    const x = aim.current && Date.now() - aim.current.at < 1000 ? aim.current.to : sc.scrollLeft
    const left = el.offsetLeft
    const right = left + el.offsetWidth
    const max = sc.scrollWidth - sc.clientWidth
    const inset = (side) => (side ? FADE : 0)
    if (left >= x + inset(x > 2) - 1 && right <= x + sc.clientWidth - inset(x < max - 2) + 1) return
    const to = Math.max(0, Math.min(max, Math.round(left + el.offsetWidth / 2 - sc.clientWidth / 2)))
    const glide = smooth && !calm()
    aim.current = glide ? { to, at: Date.now() } : null
    kept.current = null
    sc.scrollTo({ left: to, behavior: glide ? 'smooth' : 'auto' })
  }, [])
  showRef.current = show
  const hand = () => { aim.current = null; kept.current = null }
  // (Not while the app's font is on its way: it's brought into view once the tabs have their width.)
  useEffect(() => { if (!w) return; putBack(); if (!fontsLoading()) show(on) }, [on, ids, w, held, show, putBack])
  useEffect(() => { see() }, [w, ids, tabs, see])

  // Arrow keys from one tab to the next (round from the last to the first), Home and End.
  const onKey = (e) => {
    const list = [...row.current.querySelectorAll('[role="tab"]')]
    const i = list.indexOf(document.activeElement)
    if (i < 0) return
    const j = { ArrowRight: (i + 1) % list.length, ArrowLeft: (i - 1 + list.length) % list.length, Home: 0, End: list.length - 1 }[e.key]
    if (j == null || e.altKey || e.metaKey || e.ctrlKey) return
    e.preventDefault()
    list[j].focus({ preventScroll: true })
    show(list[j].dataset.tab)
  }

  return (
    <nav className={`tabbar${edge.l ? ' more-l' : ''}${edge.r ? ' more-r' : ''}`} aria-label={t('Sections')} style={held ? { visibility: 'hidden' } : undefined}>
      <div className="tabbar-row" role="tablist" ref={row} onScroll={onScroll} onKeyDown={onKey} onPointerDown={hand} onWheel={hand} style={w ? { '--tab-w': `${w}px` } : undefined}>
        {tabs.map((x) => (
          <button key={x.id} id={`m-tab-${x.id}`} type="button" role="tab" data-tab={x.id} data-tour={x.tour} aria-selected={x.id === on} aria-controls="m-panel" tabIndex={x.id === on ? 0 : -1}
            className={x.id === on ? 'on' : ''} onClick={() => onPick(x.id)}>
            <span className="tab-icon">
              <Icon name={x.icon} size={20} />
              {x.count > 0 && <span className="badge">{x.count}</span>}
              {x.rec && <span className="badge rec" role="img" aria-label={t('Recording')} />}
            </span>
            <span className="tab-label">{x.label}</span>
          </button>
        ))}
      </div>
      {edge.dl && <span className="tabbar-dot l" aria-hidden="true" />}
      {edge.dr && <span className="tabbar-dot r" aria-hidden="true" />}
    </nav>
  )
}
