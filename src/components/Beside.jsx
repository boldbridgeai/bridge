// An agent's views as one row of tabs in its header: Chat, Terminal, Files, Changes and Preview, each
// in the chat's place. On a computer's layout Files and Changes can be put beside the chat instead,
// with the button in their top right corner, and their tab opens them there from then on, for that agent.
// There the chat stays where it is, and the same tab (or Escape, or its Close) puts them away; Full size
// puts them back in the chat's place. What's open, where and how wide is kept for each agent
// (besideStore.js); how the window shares its width with the sidebar and Today is in room.js. A terminal
// tab (ShellTab.jsx) has the same with its terminal. The Chief of Staff has no tabs for them: from its ⋯
// they open beside the chat. A phone has no room for beside.
import { createContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import Icon from './Icon.jsx'
import { Handle, tabKeys } from './layout.jsx'
import { besideFits, besideWidth, BESIDE_MIN, CHAT_MIN } from './room.js'
import { setBeside, useBesideOf, useRoomOf, isAlone } from './besideStore.js'
import { t } from '../i18n/index.js'
import './beside.css'

// In what's open beside a chat: the end of its title line, for the view in it to say more there
// (Changes: its branch and how much changed), as { el }. null: not beside a chat, so no title line.
export const BesideHead = createContext(null)

// A header with no room for all the tabs, as icons (a window of its own made narrow; a split is never
// this narrow): Files and Preview are under ⋯, unless you're in them.
const TIGHT = 410

// id: the agent's pane (or the terminal's tab). on: false on a phone, or where there's none of this.
// has(view): whether this agent has that view. tabs: whether they have tabs in the header (not the Chief
// of Staff's, which open beside the chat, or as large as the one that was open).
export function useBeside(id, { on = true, has = null, tabs = true } = {}) {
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
  // To be beside the chat where there was no room, and now there is: no longer in its place.
  useEffect(() => { if (at && kept.over === 'room' && room.fits) setBeside(id, { over: null }) }, [id, at, kept.over, room.fits])
  const over = !!at && (isAlone(at) || kept.over === 'full' || (kept.over === 'room' && !room.fits))
  const beside = !!at && !over && room.fits
  const shown = over || beside ? at : null
  const chosen = (v) => kept.side.includes(v)
  const fits = () => { const w = box.current?.clientWidth; return !w || besideFits(w) || told.could }
  // side: beside the chat, or in its place; not said, as its tab opens it.
  const open = (v, side = tabs ? chosen(v) : !(over && kept.over === 'full')) => setBeside(id, { at: v, over: isAlone(v) ? null : !side ? 'full' : fits() ? null : 'room', t: Date.now() })
  const close = () => setBeside(id, { at: null, over: null })
  return {
    on, id, ref, box, at, shown, over, alone: isAlone(at), beside, tabs, ...room, could: room.fits || told.could, w: kept.w, open, close,
    // Its tab pressed (or its line under ⋯, or in ⌘K): there again, it closes what it has beside the chat.
    pick: (v) => { if (shown !== v || (tabs && beside && !chosen(v))) open(v); else if (beside || !tabs) close() },
    // Put beside the chat, or back in its place: where its tab opens it from now on.
    put: (side) => setBeside(id, { side: side ? [...kept.side.filter((v) => v !== at), at] : kept.side.filter((v) => v !== at), over: !side ? 'full' : fits() ? null : 'room', t: Date.now() }),
    size: (w) => setBeside(id, { w }),
  }
}

// The tabs, in the header: [{ id, icon, label, title, keys }]. view: the one in the chat's place, which
// is the one picked; one that's beside the chat is marked as open. n: how many files changed, on Changes.
export function ViewTabs({ b, views, view, n = 0, tour, onPick }) {
  return (
    <div className="seg" role="tablist" aria-label={t('View')} data-tour={tour} onKeyDown={tabKeys}>
      {views.map(({ id, icon, label, title = label, keys }) => {
        const count = id === 'changes' && n > 0 ? n : 0
        const name = !count ? title : count === 1 ? t('Changes: 1 file') : t('Changes: {n} files', { n: count })
        const side = b.beside && b.shown === id
        return (
          <button key={id} type="button" role="tab" data-tab={id} data-tour={id === 'changes' ? 'changes' : undefined} className={view === id ? 'on' : side ? 'side' : ''}
            aria-selected={view === id} aria-expanded={side || undefined} aria-controls={b.shown === id ? `beside-${b.id}` : undefined} aria-label={count ? name : undefined} title={name} aria-keyshortcuts={keys} onClick={() => onPick(id)}>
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

// The chat (children) and what's open beside it or in its place (view). name: what's open, for its title;
// main: the view the chat's place goes back to (Chat, Terminal). home: where the keyboard goes when it's
// closed with Escape (the message box). As a tab it has no title line, only a button in its corner to put it
// beside the chat, where there's room for both.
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
    if (e?.detail > 1) return // the second press of a double-click on the button that put it here, in the same corner
    const from = b.at
    const inside = e?.detail === 0 // its Close pressed with the keyboard: back to the tab that opened it
    const pane = panel.current?.closest('.pane')
    b.close()
    if (inside) setTimeout(() => (pane?.querySelector(`[data-tab="${from}"]`) || home?.())?.focus(), 0)
  }
  const put = (e, side) => {
    b.put(side)
    // (Pressed with the keyboard: on to the button that puts it back.)
    if (e.detail === 0) setTimeout(() => panel.current?.querySelector('[data-put]')?.focus(), 0)
  }
  const tabbed = b.over && b.tabs // in its tab: Escape isn't its own, and there's nothing to go back from
  const canPut = b.could && !b.alone
  const besideIt = t('Beside {name}', { name: main })
  const onKeyDown = (e) => {
    if (tabbed || e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing) return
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
        <aside key="beside" id={`beside-${b.id}`} ref={panel} tabIndex={-1} className={`beside${b.over ? ' over' : ''}${tabbed ? ' tabbed' : ''}${tabbed && canPut ? ' can-put' : ''}`} data-view={b.shown} aria-label={name} style={{ '--beside-w': b.w ? `${b.w}px` : '47%' }} onKeyDown={onKeyDown}>
          {tabbed && canPut && <button type="button" className="win-btn beside-put" data-put="side" onClick={(e) => put(e, true)} title={besideIt} aria-label={besideIt}><Icon name="panel-right" size={14} /></button>}
          {!tabbed && <div className="beside-head">
            {b.over && <button type="button" className="ghost-btn beside-back" onClick={() => { b.close(); setTimeout(() => home?.()?.focus(), 40) }} title={t('Back to {name}', { name: main })}><Icon name="chevron" size={13} className="flip" /> {main}</button>}
            <b>{name}</b>
            <span className="beside-more" ref={setHead} />
            {b.over
              ? canPut && <button type="button" className="win-btn" data-put="side" onClick={(e) => put(e, true)} title={besideIt} aria-label={besideIt}><Icon name="shrink" size={13} /></button>
              : (
                <>
                  <button type="button" className="win-btn" data-put="full" onClick={(e) => put(e, false)} title={t('Full size')} aria-label={t('{name}: full size', { name })}><Icon name="maximize" size={13} /></button>
                  <button type="button" className="win-btn" onClick={close} title={t('Close (Esc)')} aria-label={t('Close {name}', { name })}><Icon name="x" size={14} /></button>
                </>
              )}
          </div>}
          <div className="beside-body"><BesideHead.Provider value={tabbed ? null : more}>{view}</BesideHead.Provider></div>
        </aside>
      )}
    </div>
  )
}
