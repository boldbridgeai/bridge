import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { t } from '../i18n/index.js'
import './allof.css'

// What a Yes needs wherever it's given (the one card, the inbox, Home, an agent's Chat, a cloud agent, a
// subagent's check, a bot's change): all of what it's for on show (useShown; Whole), and in the small views
// buttons that have been where they are for a moment too (useStill).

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
// moved them, answers nothing. Until then they don't look ready either (data-wait, over them: allof.css), so
// no press goes nowhere with nothing said. Where they are is looked at whenever they're drawn, and ten
// times a second while the pointer or the page moves (or what's over them grows) and just after; nothing
// runs while neither does.
export const SETTLE = 450
const LOOKS = new Set()
const MOVES = ['pointermove', 'pointerdown', 'touchmove', 'wheel', 'scroll', 'resize', 'animationend', 'transitionend']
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
  const run = useRef({}) // presses one after another here, as a double click's are: { key, at (the first), last, late (one came too soon after it) }
  const soon = useRef(null)
  const look = () => {
    const el = ref.current, r = el?.getBoundingClientRect()
    if (!r) return
    // (On the screen, not only in the window: a card over a taskbar grows upwards.)
    const now = performance.now(), a = was.current, x = r.left + window.screenX, y = r.top + window.screenY
    if (a.key !== key) was.current = { key, x, y, born: now, when: now }
    else if (Math.abs(a.x - x) > 1 || Math.abs(a.y - y) > 1) was.current = { ...a, x, y, when: now }
    const left = SETTLE - (now - Math.max(was.current.when, run.current.late || 0))
    if (el.hasAttribute('data-wait') !== left > 0) el.toggleAttribute('data-wait', left > 0)
    clearTimeout(soon.current)
    if (left > 0) soon.current = setTimeout(() => latest.current(), left + 5)
  }
  const latest = useRef(look)
  latest.current = look
  useLayoutEffect(look)
  useEffect(() => {
    const f = () => latest.current()
    f()
    wake()
    const over = watch(f)
    // (Something over them that grows by itself, with none of this drawn again.)
    const o = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(f)
    for (let e = ref.current?.parentElement; o && e; e = e.parentElement) o.observe(e)
    return () => { over(); o?.disconnect(); clearTimeout(soon.current) }
  }, [])
  // (From the keys, what's pressed is what has the focus, wherever it is by now.)
  // (The second click of a double click isn't for what the first one brought. Pressed again and again here,
  // because the first was too soon, it's taken once these have been pressed for as long.)
  const hold = (fn) => (e) => {
    look()
    const now = performance.now()
    if (e.detail <= 1 || run.current.key !== key || now - run.current.last > 1000) run.current = { key, at: now }
    run.current.last = now
    const first = e.detail <= 1 || now - run.current.at >= SETTLE
    if (first && now - (e.detail ? was.current.when : was.current.born) >= SETTLE) { fn(e); return }
    if (!first) run.current.late = run.current.at
    look()
  }
  // (An answer's button: what it does, and that it waits.)
  const press = (fn) => ({ onClick: hold(fn), 'data-held': '' })
  // (ok(): the same for one whose click comes without its event.)
  const ok = () => { look(); return performance.now() - was.current.when >= SETTLE }
  return { ref, hold, press, ok }
}

// Text as it is, in its own order: words written from right to left keep to themselves, so nothing around
// them changes places (a command would read in another order than it runs). What can't be seen at all
// comes here as its code already (shared/unseen.js).
const RTL = /([\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]+)/
export function Exact({ text }) {
  const parts = String(text ?? '').split(RTL)
  return parts.length < 2 ? text : parts.map((x, i) => (i % 2 ? <bdi key={i}>{x}</bdi> : x))
}

// The same text, but for what ticks in it: a clock, how long it has been, a spinner. Its number (id) is
// another one for another text. Only what's shaped as a time (or a spinner's own signs) may change and
// be the same at once. Any other number, or a |/-\ that turns, is another text to be read (id), until it
// has changed once more at the same place, at the next look or the one after: then it ticks, and it's
// the one it was (old), with what was read of it since (kin). Another command with another number in it
// changes once.
const SPAN = '(?:(?:[01]?\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d)?(?:\\.\\d+)?(?:\\s?[ap]m\\b)?(?![\\w:./-])|\\d+(?:\\.\\d+)?(?:\\s?(?:ms|s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|k?\\s?tokens?)(?![a-z_])|%))'
const TIME = new RegExp(`(^|[\\s([·,;~≈])(?:${SPAN}[\\s·,]*)+|[\\u2800-\\u28ff✻✳✶✽✢◐◓◑◒◴◷◶◵]`, 'gi')
const TURNS = /[\d|/\\*·.…-]+/g
const PARTS = 3 // as many lines as may tick
const LOOKS_ON = 2 // for as many looks more it may still turn out to tick (looked at every second or so)
const TICK = 3000 // or this long, where its looks aren't known
let made = 0
export function follow(was, text) {
  const lines = String(text ?? '').split('\n'), fresh = { text, lines, turned: new Map(), id: ++made, old: null, kin: [], fresh: true }
  if (!was || was.lines.length !== lines.length) return fresh
  const moved = lines.flatMap((l, i) => (l === was.lines[i] ? [] : [i]))
  const timed = (l) => l.replace(TIME, '#')
  const other = moved.filter((i) => timed(lines[i]) !== timed(was.lines[i]))
  if (moved.length > PARTS || other.some((i) => timed(lines[i]).replace(TURNS, '#') !== timed(was.lines[i]).replace(TURNS, '#'))) return fresh
  if (!other.length) return { ...was, text, lines }
  const turned = new Map(was.turned)
  for (const i of other) turned.set(i, (turned.get(i) || 0) + 1)
  const old = was.old ?? was.id, kin = was.old == null ? was.kin : [...was.kin, was.id]
  // (Each that turned has turned again: it ticks.)
  if ([...turned.values()].every((n) => n > 1)) return { text, lines, turned, id: old, old: null, kin }
  return { text, lines, turned, id: ++made, old, kin }
}
// It didn't tick: it's the other text, and what was read of the one before isn't of it.
export const settle = (at) => (at.old == null ? at : { ...at, turned: new Map(), old: null, kin: [], fresh: true })
// look: what comes new with each look at the screen, the same text or not (a poll's answer).
function useSame(text, look) {
  const at = useRef(null), looked = useRef({ look, still: 0 }), [, again] = useState(0)
  const next = looked.current.look !== look
  if (at.current?.text !== text) { at.current = follow(at.current, text); looked.current = { look, still: 0 } }
  else if (next) {
    looked.current = { look, still: looked.current.still + 1 }
    if (looked.current.still >= LOOKS_ON) at.current = settle(at.current)
  }
  const waits = at.current.old != null && look === undefined
  useEffect(() => {
    if (!waits) return undefined
    const timer = setTimeout(() => { at.current = settle(at.current); again((n) => n + 1) }, TICK)
    return () => clearTimeout(timer)
  }, [waits, text])
  return at.current
}

// Whether what's read keeps being another (id, of useShown or of a question): three times in ten seconds.
// It can't be read to its end then, and that's said, with where it can be answered. over(): it was answered.
export function useMoving(id) {
  const at = useRef({ id, times: [] })
  if (id != null && at.current.id !== id) at.current = { id, times: at.current.id == null ? [] : [...at.current.times.filter((x) => Date.now() - x < 10000), Date.now()] }
  return { moving: at.current.times.length > 2, over: () => { at.current = { id: null, times: [] } } }
}

// Whether all of a text a Yes is for has been on show: its first line and its last have both been on the
// screen, past anything that hides them (its own box, the card's or the list's own scrolling, a phone on
// its side). { seen, id (the same for as long as the text is), box (for what scrolls), top and end (its first thing and its last), hint (said under
// it while there's more to see) }. What was read stays read while only what ticks in it changes (useSame).
// onSeen(text): once it has. needs: whether a Yes waits for that. look: useSame's. Its box wraps (gc-exact), so nothing is
// out of sight to the side.
export function useShown(text, { onSeen = null, needs = true, look } = {}) {
  const { ref, edge, onScroll } = useFade(text)
  const first = useRef(null), last = useRef(null)
  const same = useSame(text, look)
  const [seen, setSeen] = useState([]) // the texts that have been (their numbers), the last few
  const got = useRef(new Map()) // which of a text's ends have
  const [late, setLate] = useState(false) // still not seen a moment after it's drawn: say what to do
  const said = useRef(false)
  const done = useRef(null)
  done.current = onSeen
  const has = text != null && text !== ''
  // (Another text in the same box is read from its start, wherever the one before was left.)
  useLayoutEffect(() => { if (needs && same.fresh && !got.current.get(same.id)?.has(first.current) && ref.current?.scrollTop) ref.current.scrollTop = 0 }, [same.id, same.fresh])
  useEffect(() => {
    if (!has || !first.current || !last.current) return undefined
    const on = got.current.get(same.id) || new Set()
    got.current = new Map([...got.current].slice(-5)).set(same.id, on)
    const o = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) on.add(e.target)
      if (on.size < 2) return
      o.disconnect()
      setSeen((l) => [...l.filter((x) => x !== same.id).slice(-5), same.id])
    })
    o.observe(first.current)
    o.observe(last.current)
    const id = setTimeout(() => setLate(true), 300)
    return () => { o.disconnect(); clearTimeout(id) }
  }, [same.id, has])
  const all = !has || seen.includes(same.id) || same.kin.some((x) => same.old == null && seen.includes(x))
  useLayoutEffect(() => { if (has && all) done.current?.(text) }, [text, has, all])
  const say = needs && !all && (late || edge.includes('down'))
  if (say) said.current = true
  return {
    seen: all,
    id: same.old ?? same.id,
    box: { ref, onScroll, tabIndex: edge ? 0 : -1, role: 'region', dir: 'ltr', 'aria-label': t('What it would do') },
    cls: `gc-exact gc-fade${edge}`,
    top: <i ref={first} className="gc-end" />,
    end: <i ref={last} className="gc-end" />,
    // (Its line stays when it's done, so the buttons under it don't move as they come on.)
    hint: said.current && <span className={`gc-hint${say ? '' : ' done'}`} aria-hidden={say ? undefined : true}><Icon name="down" size={11} />{far(text) ? t('More under the empty lines. Scroll to the end to answer Yes') : t('Scroll to the end to answer Yes')}</span>,
  }
}

// Blank lines at either end say nothing: they're neither drawn nor something left to read. Any within it are
// drawn, and so scrolled past, as what's after them has to be seen (far). Only lines that are blank to look
// at: one with a character that doesn't show has that as its code by now (shared/unseen.js).
const BLANK = /^[ \t\r\u00a0\u3000]*$/
export function drawnOf(text) {
  const ls = String(text ?? '').split('\n')
  let a = 0, b = ls.length
  while (a < b && BLANK.test(ls[a])) a++
  while (b > a && BLANK.test(ls[b - 1])) b--
  return ls.slice(a, b).join('\n')
}
// Three blank lines or more within it, which can look like its end.
const far = (text) => { let n = 0; return String(text ?? '').split('\n').some((l) => { n = BLANK.test(l) ? n + 1 : 0; return n > 2 }) }

// All of what a Yes is for, as the one card and the inbox have it: its own box scrolls where it's long.
// (What an answer says was on show is the text as it came, which is what it's checked against: answerIt.)
export function Whole({ text: whole, onSeen, needs = true, className = '' }) {
  const text = drawnOf(whole)
  const all = useShown(text, { onSeen, needs })
  return (
    <div className="gc-whole">
      <div className={`gc-about ${className}`}><code {...all.box} className={all.cls}>{all.top}<Exact text={text} />{all.end}</code></div>
      {all.hint}
    </div>
  )
}
