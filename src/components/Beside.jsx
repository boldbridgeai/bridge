// What an agent is working on, open beside its chat: its Changes, Files or Preview, from their
// buttons in its header, on a computer's layout. The chat stays where it is, and the same button (or
// Escape, or its Close) puts it away. Full size, or opened where both don't fit, it has the chat's
// place, with the way back at its start. What's open, how wide and whether it's full size are kept
// for each agent (besideStore.js); how the window shares its width with the sidebar and Today is in
// room.js. A terminal tab (ShellTab.jsx) has the same beside its terminal. A phone has neither the
// room nor this: there each is a view of its own, as Chat is.
import { createContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import Icon from './Icon.jsx'
import { Handle } from './layout.jsx'
import { besideFits, besideWidth, BESIDE_MIN, CHAT_MIN } from './room.js'
import { setBeside, useBesideOf, useRoomOf, isAlone } from './besideStore.js'
import { t } from '../i18n/index.js'
import './beside.css'

// In what's open beside a chat: the end of its title line, for the view in it to say more there
// (Changes: its branch and how much changed), as { el }. null: not beside a chat.
export const BesideHead = createContext(null)

const TIGHT = 560 // a header with no room for all of them: Files and Preview are under ⋯

// id: the agent's pane (or the terminal's tab). on: false on a phone, or where there's none of this.
// has(view): whether this agent has that view.
export function useBeside(id, { on = true, has = null } = {}) {
  const kept = useBesideOf(on ? id : null)
  const at = on && kept.at && (!has || has(kept.at)) ? kept.at : null
  const box = useRef(null)
  const ro = useRef(null)
  const told = useRoomOf(on ? id : null)
  const [seen, setRoom] = useState({ fits: true, tight: false })
  const room = { fits: seen.fits || told.now, tight: seen.tight }
  const now = useRef(seen)
  now.current = seen
  const measure = useCallback((soon) => {
    const w = box.current?.clientWidth
    if (!w) return
    const next = { fits: besideFits(w), tight: w < TIGHT }
    if (next.fits === now.current.fits && next.tight === now.current.tight) return
    now.current = next
    // (Seen as the page is laid out: drawn in the same frame, never a moment the old way.)
    if (soon) flushSync(() => setRoom(next)); else setRoom(next)
  }, [])
  const ref = useCallback((el) => {
    ro.current?.disconnect()
    box.current = el
    if (!el || typeof ResizeObserver !== 'function') return
    ro.current = new ResizeObserver(() => measure(true))
    ro.current.observe(el)
  }, [measure])
  useLayoutEffect(() => { if (on) measure(false) }, [on, id, at, kept.over, kept.t, measure])
  // Opened where there was no room, and now there is: beside the chat, and no longer in its place.
  useEffect(() => { if (at && kept.over === 'room' && room.fits) setBeside(id, { over: null }) }, [id, at, kept.over, room.fits])
  const over = !!at && (isAlone(at) || kept.over === 'full' || (kept.over === 'room' && !room.fits))
  const beside = !!at && !over && room.fits
  const shown = over || beside ? at : null
  const open = (v) => {
    const w = box.current?.clientWidth
    setBeside(id, { at: v, over: over && kept.over === 'full' ? 'full' : isAlone(v) || !w || besideFits(w) || told.could ? null : 'room', t: Date.now() })
  }
  const close = () => setBeside(id, { at: null, over: null })
  return {
    on, id, ref, box, at, shown, over, whole: over && kept.over === 'full', alone: isAlone(at), beside, ...room, w: kept.w, open, close,
    toggle: (v) => (shown === v ? close() : open(v)),
    full: (yes) => setBeside(id, { over: yes ? 'full' : besideFits(box.current?.clientWidth || 0) ? null : 'room', t: Date.now() }),
    size: (w) => setBeside(id, { w }),
  }
}

// Their buttons, in the header: [[id, icon, label]]. Changes always has its count (n). all: no ⋯ here
// for the others to go under (a terminal tab), so they stay.
export function BesideButtons({ b, views, n = 0, all = false }) {
  const shown = b.tight && !all ? views.filter(([id]) => id === 'changes') : views
  if (!shown.length) return null
  return (
    <div className="beside-tabs" role="group" aria-label={t('Open beside')}>
      {shown.map(([id, icon, label]) => {
        const count = id === 'changes' && n > 0 ? n : 0
        const name = !count ? label : count === 1 ? t('Changes: 1 file') : t('Changes: {n} files', { n: count })
        return (
          <button key={id} type="button" data-beside={id} data-tour={id === 'changes' ? 'changes' : undefined} className={b.shown === id ? 'on' : ''}
            aria-expanded={b.shown === id} aria-controls={b.shown === id ? `beside-${b.id}` : undefined} aria-label={name} title={name} onClick={() => b.toggle(id)}>
            <Icon name={icon} size={14} /><span>{label}</span>{count > 0 && <b aria-hidden="true">{count > 99 ? '99+' : count}</b>}
          </button>
        )
      })}
    </div>
  )
}

// Where Escape is something else's: a find bar, a menu or a dialog in it, a comment being written on
// a line, a terminal, or words you've typed in a box.
const ESC_ELSEWHERE = '.xterm, .find-bar, .menu, .modal, .rv-box, [role="dialog"], [role="menu"], [data-esc]'
const typed = (el) => (/^(TEXTAREA|SELECT)$/.test(el.tagName) || (el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit)$/i.test(el.type)) ? !!el.value : !!el.isContentEditable)

// The chat (children) and what's open beside it (view). name: what's open, for its title; main: the
// view the chat's place goes back to (Chat, Terminal), and onMain. home: where the keyboard goes when
// it's closed with Escape (the message box).
export function BesideSplit({ b, name, main, view, home, children }) {
  const [head, setHead] = useState(null)
  const panel = useRef(null)
  const drag = useRef(null) // the width under the pointer, until it's let go
  const more = useMemo(() => ({ el: head }), [head])
  const wide = () => b.box.current?.clientWidth || 0
  const size = () => panel.current?.offsetWidth || besideWidth(wide(), b.w)
  const onSize = (v) => {
    if (drag.current == null) { b.size(v); return }
    // (While it's dragged only the page moves: the chat isn't drawn again at each step.)
    drag.current = v
    panel.current?.style.setProperty('--beside-w', `${v}px`)
  }
  const dropped = () => { const v = drag.current; drag.current = null; if (v > 0) b.size(v) }
  const close = (e) => {
    const from = b.at
    const inside = e?.detail === 0 // its Close pressed with the keyboard: back to the button that opened it
    const pane = panel.current?.closest('.pane')
    b.close()
    if (inside) setTimeout(() => (pane?.querySelector(`[data-beside="${from}"]`) || home?.())?.focus(), 0)
  }
  const onKeyDown = (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing) return
    if (e.target.closest?.(ESC_ELSEWHERE) || typed(e.target) || panel.current?.querySelector('.menu, [data-esc]')) return
    e.preventDefault()
    b.close()
    setTimeout(() => home?.()?.focus(), 40)
  }
  return (
    <div className="console-split" ref={b.ref}>
      <div className="console-main" hidden={b.over}>{children}</div>
      {b.beside && (
        <div key="grip" className="beside-grip" title={t('Drag to resize; double-click to reset')} onPointerDownCapture={() => { drag.current = 0 }} onPointerUp={dropped} onPointerCancel={dropped}>
          <Handle axis="x" size={size()} measure={size} min={BESIDE_MIN} max={Math.max(BESIDE_MIN, wide() - CHAT_MIN)} invert onSize={onSize} onToggle={() => b.size(null)} label={t('Resize {name}', { name })} />
        </div>
      )}
      {b.shown && (
        <aside key="beside" id={`beside-${b.id}`} ref={panel} tabIndex={-1} className={`beside ${b.over ? 'over' : ''}`} data-view={b.shown} aria-label={name} style={{ '--beside-w': b.w ? `${b.w}px` : '47%' }} onKeyDown={onKeyDown}>
          <div className="beside-head">
            {b.over && <button type="button" className="ghost-btn beside-back" onClick={() => { b.close(); setTimeout(() => home?.()?.focus(), 40) }} title={t('Back to {name}', { name: main })}><Icon name="chevron" size={13} className="flip" /> {main}</button>}
            <b>{name}</b>
            <span className="beside-more" ref={setHead} />
            {b.over
              ? b.fits && !b.alone && <button type="button" className="win-btn" onClick={() => b.full(false)} title={t('Beside {name}', { name: main })} aria-label={t('Beside {name}', { name: main })}><Icon name="shrink" size={13} /></button>
              : (
                <>
                  <button type="button" className="win-btn" onClick={() => b.full(true)} title={t('Full size')} aria-label={t('{name}: full size', { name })}><Icon name="maximize" size={13} /></button>
                  <button type="button" className="win-btn" onClick={close} title={t('Close (Esc)')} aria-label={t('Close {name}', { name })}><Icon name="x" size={14} /></button>
                </>
              )}
          </div>
          <div className="beside-body"><BesideHead.Provider value={more}>{view}</BesideHead.Provider></div>
        </aside>
      )}
    </div>
  )
}
