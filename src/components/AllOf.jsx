import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { t } from '../i18n/index.js'
import './allof.css'

// What a Yes needs wherever it's given from a small view (the one card, the inbox, Home): all of what
// it's for on show (Whole), and buttons that have been where they are for a moment (useStill).

// What scrolls (what's going on, a long command) fades where there's more, above or below, so a line
// cut there reads as more to come. Returns its ref and which edges have more.
export function useFade(dep) {
  const ref = useRef(null)
  const [edge, setEdge] = useState('')
  const look = () => {
    const el = ref.current
    if (!el) return
    const up = el.scrollTop > 2, down = el.scrollHeight - el.clientHeight - el.scrollTop > 2
    setEdge(`${up ? ' up' : ''}${down ? ' down' : ''}`)
  }
  useLayoutEffect(look)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const o = new ResizeObserver(look)
    o.observe(el)
    return () => o.disconnect()
  }, [dep])
  return { ref, edge, onScroll: look }
}

// An answer's buttons take a click only once they've been where they are for SETTLE ms, on the same
// question (key): the second click of a double click, or one meant for what was there before something
// moved them, answers nothing. Where they are is looked at whenever they're drawn, and ten times a
// second while the pointer or the page moves and just after; nothing runs while neither does.
export const SETTLE = 450
const LOOKS = new Set()
const MOVES = ['pointermove', 'pointerdown', 'touchmove', 'wheel', 'scroll', 'resize']
let timer = null
let until = 0
const tick = () => { for (const f of LOOKS) f(); if (performance.now() > until) { clearInterval(timer); timer = null } }
const wake = () => { until = performance.now() + 2000; if (!timer) timer = setInterval(tick, 100) }
function watch(look) {
  if (!LOOKS.size) for (const m of MOVES) window.addEventListener(m, wake, { capture: true, passive: true })
  LOOKS.add(look)
  return () => {
    LOOKS.delete(look)
    if (LOOKS.size) return
    for (const m of MOVES) window.removeEventListener(m, wake, { capture: true })
    clearInterval(timer)
    timer = null
  }
}
export function useStill(key) {
  const ref = useRef(null)
  const was = useRef({})
  const look = () => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    // (On the screen, not only in the window: a card over a taskbar grows upwards.)
    const now = performance.now(), a = was.current, x = r.left + window.screenX, y = r.top + window.screenY
    if (a.key !== key) was.current = { key, x, y, born: now, when: now }
    else if (Math.abs(a.x - x) > 1 || Math.abs(a.y - y) > 1) was.current = { ...a, x, y, when: now }
  }
  const latest = useRef(look)
  latest.current = look
  useLayoutEffect(look)
  useEffect(() => { const f = () => latest.current(); f(); return watch(f) }, [])
  // (From the keys, what's pressed is what has the focus, wherever it is by now.)
  const hold = (fn) => (e) => {
    if (e.detail > 1) return
    look()
    if (performance.now() - (e.detail ? was.current.when : was.current.born) >= SETTLE) fn(e)
  }
  // (ok(): the same for one whose click comes without its event.)
  const ok = () => { look(); return performance.now() - was.current.when >= SETTLE }
  return { ref, hold, ok }
}

// All of what a Yes is for: its own box scrolls where it's long. onSeen: its first line and its last
// have both been on the screen, past anything that hides them (its box, the card's or the list's own
// scrolling, a phone on its side), so its Yes may be pressed (needs: whether one waits for that).
export function Whole({ text, onSeen, needs = true, className = '' }) {
  const { ref, edge, onScroll } = useFade(text)
  const first = useRef(null), last = useRef(null)
  const [seen, setSeen] = useState(false)
  const [late, setLate] = useState(false) // still not seen a moment after it's drawn: say what to do
  const said = useRef(false)
  const done = useRef(null)
  done.current = onSeen
  useEffect(() => {
    setSeen(false)
    const on = new Set()
    const o = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) on.add(e.target)
      if (on.size < 2) return
      o.disconnect()
      setSeen(true)
      done.current?.()
    })
    o.observe(first.current)
    o.observe(last.current)
    const id = setTimeout(() => setLate(true), 300)
    return () => { o.disconnect(); clearTimeout(id) }
  }, [text])
  const say = needs && !seen && (late || edge.includes('down'))
  if (say) said.current = true
  return (
    <div className="gc-whole">
      <div className={`gc-about ${className}`}><code ref={ref} className={`gc-fade${edge}`} onScroll={onScroll} tabIndex={edge ? 0 : -1} role="region" aria-label={t('What it would do')}><i ref={first} />{text}<i ref={last} /></code></div>
      {/* (Its line stays when it's done, so the buttons under it don't move as they come on.) */}
      {said.current && <span className={`gc-hint${say ? '' : ' done'}`} aria-hidden={say ? undefined : true}><Icon name="down" size={11} />{t('Scroll to the end to answer Yes')}</span>}
    </div>
  )
}
