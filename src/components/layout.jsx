import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import Icon, { Gi, areaColor } from './Icon.jsx'
import { t } from '../i18n/index.js'
import { machineId } from '../api.js'

// Saved in this browser (or the app), for each device apart: a window showing another of your
// devices (/m/<id>/) keeps its own open tabs and layout, so windows for two devices side by side
// don't overwrite each other's (agents on two devices can even have the same id). Whether you've
// seen the tour, the look you picked, °F or °C and what's pinned to the top bar are the same for all,
// and so is the agent you looked at last (whichever device it's on: dictation/controller.js), and whether you've been told where Today went.
const SHARED = new Set(['cc-toured', 'cc-appearance', 'cc-theme', 'cc-unit', 'cc-pins', 'cc-looked', 'cc-today-moved'])
const keyOf = (k) => (machineId && !SHARED.has(k) ? `${k}@${machineId}` : k)
export const store = {
  get(k, d) { try { const v = localStorage.getItem(keyOf(k)); return v == null ? d : JSON.parse(v) } catch { return d } },
  set(k, v) { try { localStorage.setItem(keyOf(k), JSON.stringify(v)) } catch { /* private mode */ } },
  drop(k) { try { localStorage.removeItem(keyOf(k)) } catch { /* private mode */ } },
}
// The names kept that start so (of the device shown).
export function keysOf(start) {
  const end = keyOf(start).slice(start.length)
  try { return Object.keys(localStorage).filter((k) => k.startsWith(start) && (end ? k.endsWith(end) : !k.includes('@'))).map((k) => (end ? k.slice(0, -end.length) : k)) } catch { return [] }
}

// State that survives reloads (pane sizes, minimized flags, open sections).
export function usePersisted(key, initial) {
  const [v, setV] = useState(() => {
    const saved = store.get(key, null)
    const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
    return isObj(initial) && isObj(saved) ? { ...initial, ...saved } : saved ?? initial
  })
  useEffect(() => { store.set(key, v) }, [key, v])
  return [v, setV]
}

// Drag handle between two panes. `axis` x resizes widths, y resizes heights.
// `invert` when the sized pane sits after the handle (right or bottom). `measure`: its size as it's
// taken hold of, for one the page sizes itself (Beside.jsx).
export function Handle({ axis = 'x', size, measure, min, max, invert = false, onSize, onToggle, label }) {
  const now = () => measure?.() || size
  const start = useRef(null)
  const [dragging, setDragging] = useState(false)

  const onPointerDown = (e) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    start.current = { pos: axis === 'x' ? e.clientX : e.clientY, size: now() }
    setDragging(true)
  }
  const onPointerMove = (e) => {
    if (!start.current) return
    const delta = (axis === 'x' ? e.clientX : e.clientY) - start.current.pos
    const next = start.current.size + (invert ? -delta : delta)
    onSize(Math.round(Math.max(min, Math.min(max, next))))
  }
  const end = () => { start.current = null; setDragging(false) }
  const onKeyDown = (e) => {
    const step = e.shiftKey ? 48 : 16
    const dec = axis === 'x' ? 'ArrowLeft' : 'ArrowUp'
    const inc = axis === 'x' ? 'ArrowRight' : 'ArrowDown'
    if (e.key === dec || e.key === inc) {
      e.preventDefault()
      const dir = (e.key === inc ? 1 : -1) * (invert ? -1 : 1)
      onSize(Math.max(min, Math.min(max, now() + dir * step)))
    }
    if (e.key === 'Enter' && onToggle) onToggle()
  }

  return (
    <div
      className={`handle handle-${axis} ${dragging ? 'dragging' : ''}`}
      role="separator"
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-label={label}
      aria-valuenow={size}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={onToggle}
      onKeyDown={onKeyDown}
    >
      <span className="handle-grip" />
    </div>
  )
}

// Window chrome shared by every pane: title, extras, and min/max/close controls. icon: its place's
// app icon, in that place's colour (color, or Icon.jsx AREA_COLOR's for the icon).
export function PaneHeader({ icon, color, title, subtitle, children, leading, minimized, maximized, onMinimize, onMaximize, onClose }) {
  return (
    <header className="pane-head" onDoubleClick={(e) => { if (e.target === e.currentTarget && onMaximize) onMaximize() }}>
      <div className="pane-title">
        {leading}
        {icon && !leading && <Gi icon={icon} color={color || areaColor(icon)} size={14} className="pane-icon" />}
        <div className="pane-titles">
          <h2>{title}</h2>
          {subtitle && <span className="pane-sub">{typeof subtitle === 'string' ? <span className="sub-words">{subtitle}</span> : subtitle}</span>}
        </div>
      </div>
      <div className="pane-extras">{children}</div>
      <div className="win-controls">
        {onMinimize && (
          <button className="win-btn" onClick={onMinimize} aria-label={minimized ? t('Restore pane') : t('Minimize pane')} title={minimized ? t('Restore') : t('Minimize')}>
            <Icon name={minimized ? 'expand-v' : 'minimize'} size={14} />
          </button>
        )}
        {onMaximize && (
          <button className="win-btn" onClick={onMaximize} aria-label={maximized ? t('Exit full size') : t('Full size')} title={maximized ? t('Exit full size (Esc)') : t('Full size')}>
            <Icon name={maximized ? 'shrink' : 'maximize'} size={14} />
          </button>
        )}
        {onClose && (
          <button className="win-btn" onClick={onClose} aria-label={t('Close pane')} title={t('Close')}>
            <Icon name="x" size={14} />
          </button>
        )}
      </div>
    </header>
  )
}

export function useMedia(q) {
  const [m, setM] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const mq = window.matchMedia(q)
    const on = () => setM(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [q])
  return m
}

export function useHotkey(match, fn) {
  const ref = useRef(fn)
  ref.current = fn
  const stable = useCallback((e) => { if (match(e)) { e.preventDefault(); ref.current(e) } }, [match])
  useEffect(() => {
    window.addEventListener('keydown', stable, true)
    return () => window.removeEventListener('keydown', stable, true)
  }, [stable])
}

// A persisted setting shared live across components (e.g. temperature unit).
const listeners = new Map()
export function useShared(key, initial) {
  const subscribe = useCallback((fn) => {
    if (!listeners.has(key)) listeners.set(key, new Set())
    listeners.get(key).add(fn)
    return () => listeners.get(key).delete(fn)
  }, [key])
  const value = useSyncExternalStore(subscribe, () => store.get(key, initial))
  const set = useCallback((v) => { store.set(key, v); listeners.get(key)?.forEach((fn) => fn()) }, [key])
  return [value, set]
}

// Live width of an element (0 until first measured).
export function useWidth() {
  const [w, setW] = useState(0)
  const ro = useRef(null)
  const ref = useCallback((el) => {
    ro.current?.disconnect()
    if (!el) return
    ro.current = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)))
    ro.current.observe(el)
  }, [])
  return [ref, w]
}

// A row of tabs by the keyboard (its onKeyDown): the arrows go from one to the next, round at the ends,
// Home and End to the first and last. Enter or Space opens the one you're at.
export function tabKeys(e) {
  if (e.altKey || e.metaKey || e.ctrlKey) return
  const list = [...e.currentTarget.querySelectorAll('[role="tab"]')]
  const i = list.indexOf(document.activeElement)
  const j = { ArrowRight: (i + 1) % list.length, ArrowLeft: (i - 1 + list.length) % list.length, Home: 0, End: list.length - 1 }[e.key]
  if (i < 0 || j == null) return
  e.preventDefault()
  list[j].focus()
}

// What an empty place says: what goes here and what to do next (start one, try a sample, ask Chief
// of Staff), under its place's icon, with the buttons that do it (actions). Its words: a line, or
// paragraphs of their own. inline: a row in a list or a card rather than the middle of a pane.
export function NextStep({ icon, color, title, children, actions, inline = false, className = '' }) {
  return (
    <div className={`next${inline ? ' inline' : ''}${className ? ` ${className}` : ''}`}>
      {icon && <Gi icon={icon} color={color || areaColor(icon)} size={inline ? 15 : 22} className={inline ? 'gi-m' : 'gi-l'} />}
      <div className="next-t">
        {title && <h3>{title}</h3>}
        {typeof children === 'string' ? <p>{children}</p> : children}
      </div>
      {actions && <div className="next-acts">{actions}</div>}
    </div>
  )
}
