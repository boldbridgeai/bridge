import { useEffect, useRef, useState } from 'react'
import Icon, { Gi, areaColor } from './Icon.jsx'
import FocusButton from './FocusButton.jsx'
import SoundButton from './SoundButton.jsx'
import { cloudOnly, usePoll } from '../api.js'
import { t } from '../i18n/index.js'
import './status.css'
import './phonetabs.css'

// The phone's tabs (App.jsx): five slots along the bottom that never scroll, each the same width,
// icon over name, a whole thumb's height. Four places (Home, or Today while Home is turned off;
// Chief; Agents; Meetings) and More, whose sheet holds the rest: Tools, Studio, Devices, Bots,
// Insights, Open Models, Memory, To Keep, Usage and Settings. A fixed set: the one row of every place that scrolled sideways (3.25) went, as
// things got lost in it and it was too long to look along.
//
// More is lit while one of its places is showing, and has a count when one of them does (their
// sum). Its sheet comes up from the bottom over the page: each place a squircle in its own colour
// (as the sidebar and Settings have it) over its name, the one showing marked. A tap outside it, a
// swipe down or Esc closes it, as a place opened (from it or anywhere) does. Under the places, Focus
// and Notification sounds, each a switch: the top bar has no room for theirs while a meeting records,
// or on the smallest phones.
//
// Arrow keys (and Home, End) move between the slots, and in the sheet between its places; Enter or
// Space opens one, as a tap does.
// tabs: [{ id, icon, label, count, rec, tour }], the four, in order. items: More's [{ id, icon,
// color, label, count }], in order (one turned off isn't given). on: the slot lit, a tab's id or
// 'more'; current: the item of More's showing, if one is. onPick(id): a tab or an item tapped, again
// too (one tapped again goes to its top). held: kept out of sight until the settings say which tabs
// there are. onHold: what a tab does held down rather than tapped, by its id ({ down(at), up(at),
// label }): the Chief tab held is Talk to Chief of Staff (voice/talk.js), listening till it's let go,
// and the tap after it doesn't open the tab.
const COLS = 3 // the sheet's places a row
const SWIPE = 56 // how far down the sheet is pulled to close it
const HOLD = 350 // a tab held this long is held, not tapped
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export default function PhoneTabs({ tabs, items = [], on, current = null, onPick, held = false, onHold = null }) {
  const [open, setOpen] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [drag, setDrag] = useState(0) // how far the sheet is pulled down, in px
  const sheet = useRef(null)
  const moreBtn = useRef(null)
  const row = useRef(null)
  const pull = useRef(null) // { y, id, moved }: a finger on the sheet
  const leaveTimer = useRef(0)
  const press = useRef(null) // { id, timer, held }: a finger on a tab that does something held
  const slots = [...tabs.map((x) => ({ ...x, place: true })), { id: 'more', icon: 'more', label: t('More'), count: items.reduce((n, x) => n + (x.count > 0 ? x.count : 0), 0) }]

  const shut = (back = false) => {
    clearTimeout(leaveTimer.current)
    setDrag(0)
    pull.current = null
    const done = () => { setOpen(false); setLeaving(false); if (back) moreBtn.current?.focus({ preventScroll: true }) }
    if (calm()) { done(); return }
    setLeaving(true)
    leaveTimer.current = setTimeout(done, 180)
  }
  useEffect(() => () => clearTimeout(leaveTimer.current), [])
  // A place opened, from the sheet or from anywhere else (a link, a notification, Back): it closes. Not
  // for the place just picked in it, whose tap closed it: that can be a moment opening, and More tapped
  // again meanwhile stays open.
  const picked = useRef(null)
  useEffect(() => {
    const mine = picked.current
    if (mine && (mine.id === current || on === 'more') && Date.now() - mine.at < 5000) {
      if (mine.id === current) picked.current = null // (Devices is Settings first, while it opens)
      return
    }
    picked.current = null
    clearTimeout(leaveTimer.current); setOpen(false); setLeaving(false); setDrag(0)
  }, [on, current])

  // Open: the focus on the place showing, else the first. Esc closes it, and Tab stays inside it.
  useEffect(() => {
    if (!open) return undefined
    const el = sheet.current?.querySelector('.more-item.on') || sheet.current?.querySelector('.more-item')
    el?.focus({ preventScroll: true })
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(true) }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  // A tab with something to do held: after HOLD, that, until let go; the tap that ends it isn't a tap.
  const holdDown = (e, id) => {
    const h = onHold?.[id]
    if (!h || e.button !== 0 || e.isPrimary === false) return
    clearTimeout(press.current?.timer)
    const p = { id, held: false, timer: 0 }
    press.current = p
    const up = (u) => {
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
      clearTimeout(p.timer)
      if (p.held) h.up(Date.now() - Math.max(0, performance.now() - (u?.timeStamp ?? performance.now())))
      setTimeout(() => { if (press.current === p) press.current = null }, 0)
    }
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    p.timer = setTimeout(() => { p.held = true; navigator.vibrate?.(12); h.down(Date.now()) }, HOLD)
  }
  const pick = (id) => {
    if (press.current?.held && press.current.id === id) return
    if (id === 'more') {
      if (open) shut(true)
      else { setLeaving(false); setDrag(0); setOpen(true) }
      return
    }
    onPick(id)
  }
  const pickItem = (id) => {
    if (pull.current?.moved) return
    clearTimeout(leaveTimer.current)
    setOpen(false)
    setLeaving(false)
    picked.current = id === current ? null : { id, at: Date.now() }
    onPick(id)
  }

  // Arrow keys from one slot to the next (round from the last to the first), Home and End.
  const onKey = (e) => {
    const list = [...row.current.querySelectorAll('[role="tab"]')]
    const i = list.indexOf(document.activeElement)
    if (i < 0) return
    const j = { ArrowRight: (i + 1) % list.length, ArrowLeft: (i - 1 + list.length) % list.length, Home: 0, End: list.length - 1 }[e.key]
    if (j == null || e.altKey || e.metaKey || e.ctrlKey) return
    e.preventDefault()
    list[j].focus()
  }
  // In the sheet: arrow keys across and down its rows, Home and End; Tab round its places and switches.
  const onSheetKey = (e) => {
    if (e.key === 'Tab') {
      e.preventDefault()
      const all = [...sheet.current.querySelectorAll('.more-item, .more-switches button')]
      all[(Math.max(0, all.indexOf(document.activeElement)) + (e.shiftKey ? -1 : 1) + all.length) % all.length]?.focus()
      return
    }
    const list = [...sheet.current.querySelectorAll('.more-item')]
    const i = list.indexOf(document.activeElement)
    if (i < 0 || e.altKey || e.metaKey || e.ctrlKey) return
    const j = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + COLS, ArrowUp: i - COLS, Home: 0, End: list.length - 1 }[e.key]
    if (j == null) return
    e.preventDefault()
    list[Math.max(0, Math.min(list.length - 1, j))].focus()
  }

  // A swipe down on the sheet: it follows the finger, and closes once pulled far enough (or flicked).
  // A pull the browser takes back (pointercancel) counts as far as it had got.
  const down = (e) => { if (e.isPrimary !== false) pull.current = { y: e.clientY, at: Date.now(), id: e.pointerId, moved: false, dy: 0 } }
  const move = (e) => {
    const p = pull.current
    if (!p || p.id !== e.pointerId) return
    const dy = e.clientY - p.y
    if (!p.moved && Math.abs(dy) < 8) return
    if (!p.moved) { p.moved = true; try { sheet.current?.setPointerCapture(e.pointerId) } catch { /* not a pointer it can hold */ } }
    p.dy = dy
    setDrag(Math.max(0, dy))
  }
  const up = (e) => {
    const p = pull.current
    if (!p || p.id !== e.pointerId) return
    const dy = e.type === 'pointercancel' ? p.dy : e.clientY - p.y
    const flick = p.moved && dy > 24 && dy / Math.max(1, Date.now() - p.at) > 0.5
    if (p.moved && (dy > SWIPE || flick)) { shut(); return }
    setDrag(0)
    // (Cleared after this pointer's click, so a pull that went nowhere doesn't open a place.)
    setTimeout(() => { if (pull.current === p) pull.current = null }, 0)
  }

  return (
    <>
      <nav className="tabbar" aria-label={t('Sections')} style={held ? { visibility: 'hidden' } : undefined}>
        <div className="tabbar-row" role="tablist" ref={row} onKeyDown={onKey} style={{ '--slots': slots.length }}>
          {slots.map((x) => {
            const lit = x.id === on
            const more = x.id === 'more'
            return (
              <button key={x.id} id={`m-tab-${x.id}`} type="button" role="tab" data-tab={x.id} data-tour={x.tour} aria-selected={lit} aria-controls="m-panel" tabIndex={lit ? 0 : -1}
                aria-haspopup={more ? 'dialog' : undefined} aria-expanded={more ? open : undefined} ref={more ? moreBtn : undefined}
                className={lit ? 'on' : ''} onClick={() => pick(x.id)}
                {...(onHold?.[x.id] ? { onPointerDown: (e) => holdDown(e, x.id), onContextMenu: (e) => e.preventDefault(), title: onHold[x.id].label, 'data-holds': '' } : {})}>
                <span className="tab-icon">
                  <Icon name={x.icon} size={20} />
                  {x.count > 0 && <span className="badge">{x.count > 99 ? '99+' : x.count}</span>}
                  {x.rec && <span className="badge rec" role="img" aria-label={t('Recording')} />}
                </span>
                <span className="tab-label">{x.label}</span>
              </button>
            )
          })}
        </div>
      </nav>
      {open && (
        <div className={`more-back${leaving ? ' out' : ''}`} onClick={(e) => { if (e.target === e.currentTarget) shut(true) }}>
          <div className={`more-sheet${drag ? ' pulled' : ''}`} id="m-more" role="dialog" aria-modal="true" aria-label={t('More')} ref={sheet} style={drag ? { transform: `translateY(${drag}px)` } : undefined}
            onKeyDown={onSheetKey} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
            <span className="more-grip" aria-hidden="true" />
            <ul className="more-grid">
              {items.map((x) => (
                <li key={x.id}>
                  <button type="button" className={`more-item${x.id === current ? ' on' : ''}`} data-more={x.id} aria-current={x.id === current ? 'page' : undefined} onClick={() => pickItem(x.id)}>
                    <Gi icon={x.icon} color={x.color || areaColor(x.icon)} badge={x.count} size={22} className="gi-l" />
                    <span className="more-label">{x.label}</span>
                  </button>
                </li>
              ))}
            </ul>
            {/* (A pull that ends on one doesn't switch it.) */}
            <div className="more-switches" onClickCapture={(e) => { if (pull.current?.moved) { e.preventDefault(); e.stopPropagation() } }}><Switches /></div>
          </div>
        </div>
      )}
    </>
  )
}

// Focus and Notification sounds, under the sheet's places.
function Switches() {
  const conf = usePoll(cloudOnly ? null : '/config', 10 * 60 * 1000).data
  return cloudOnly ? null : <><FocusButton row via="phone" /><SoundButton conf={conf} row /></>
}
