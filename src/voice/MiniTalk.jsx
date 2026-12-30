import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import TalkFace from './TalkFace.jsx'
import { fromAfar } from './levels.js'
import { t } from '../i18n/index.js'
import './voice.css'

// The Talk card over other apps (?talkcard=1, desktop/talkcard.js), while Bridge AI's window isn't in front: the same card
// as in it (TalkFace.jsx), in a small window of its own. The conversation is the main window's, which says what to show
// (view.js) and is told what was pressed; the window here is moved, sized to the card and remembered by the desktop app,
// as the meetings card's is (meetings/FloatCard.jsx).
const now = () => window.bridgeTalkNow || null
const subscribe = (f) => { window.addEventListener('bridge-talk-now', f); return () => window.removeEventListener('bridge-talk-now', f) }
const tell = (o) => window.bridgeApp?.talkCard?.(o)

// While Talk is started from the menu bar, before that window has a word to say: what the desktop app knows of it (act).
function starting(s) {
  const bad = s.act === 'unready' || s.act === 'silent'
  return {
    ...s, state: bad ? 'lost' : 'opening', label: bad ? t('Not listening') : t('Starting'), error: bad, end: true, pinned: true, main: bad ? 'app' : '',
    line: s.act === 'unready' ? t('Bridge AI is still starting. Try again in a moment.')
      : s.act === 'silent' ? t('Bridge AI\'s window didn\'t answer. Open it, and press Talk there.')
        : s.act === 'slow' ? t('Bridge AI is still opening. It listens as soon as it can.') : t('Getting ready to listen…'),
  }
}

export default function MiniTalk() {
  const s = useSyncExternalStore(subscribe, now)
  const el = useRef(null)
  const afar = useMemo(fromAfar, [])
  useEffect(() => afar.stop, [])
  const up = useRef(null)
  const zoom = window.bridgeApp?.zoom?.() || 1
  // The window is the card's size, and which way it opens goes by where its bar is, kept while it's open.
  const sent = useRef('')
  useLayoutEffect(() => {
    const x = el.current
    if (!x) return undefined
    const fit = () => {
      const h = (n) => (n ? n.getBoundingClientRect().height : 0)
      const more = x.querySelector(':scope > .fc-more')
      if (more) x.style.setProperty('--fc-more-max', `${Math.max(120, Math.floor(((window.screen?.availHeight || 900) - 16) / zoom - 24 - (h(x) - h(more))))}px`)
      const b = x.getBoundingClientRect()
      const size = [Math.ceil(b.width) + 24, Math.ceil(b.height) + 24]
      const key = `${size.join()} ${up.current} ${zoom}`
      if (key !== sent.current) { sent.current = key; tell({ size, low: !!up.current }) }
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(x)
    return () => ro.disconnect()
  })
  // Dragged by anything on it that isn't a button or its words, one move a frame.
  const drag = useRef(null)
  const [dragging, setDragging] = useState(false)
  const down = (e) => {
    if (e.button !== 0 || e.target.closest('button, a, .tkf-said, .talk-sends, .talk-voice')) return
    drag.current = { x: e.screenX, y: e.screenY, wx: window.screenX, wy: window.screenY, moved: false, frame: 0 }
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* a pointer that can't be captured: moves still come while it's over the card */ }
  }
  const move = (e) => {
    const d = drag.current
    if (!d) return
    const dx = e.screenX - d.x, dy = e.screenY - d.y
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 4) return
    if (!d.moved) { d.moved = true; setDragging(true) }
    d.to = [Math.round(d.wx + dx), Math.round(d.wy + dy)]
    if (!d.frame) d.frame = requestAnimationFrame(() => { d.frame = 0; tell({ move: d.to }) })
  }
  const release = () => {
    const d = drag.current
    drag.current = null
    if (d?.frame) { cancelAnimationFrame(d.frame); tell({ move: d.to }) }
    if (d?.moved) { tell({ move: null }); setDragging(false); up.current = null }
  }
  if (!s) return null
  const open = el.current?.dataset.open === 'true'
  if (!open || up.current == null) {
    const head = el.current?.querySelector('.fc-head')?.getBoundingClientRect()
    const bar = window.screenY + (head ? head.top + head.height / 2 : 40) * zoom
    up.current = bar > (window.screen.availTop || 0) + window.screen.availHeight / 2
  }
  return (
    <div className="float-root">
      <TalkFace v={s.kind === 'app' ? starting(s) : s} act={(what, id) => tell({ do: what, id })} sound={afar.now} up={up.current} cardRef={el}
        dragging={dragging} drag={{ onPointerDown: down, onPointerMove: move, onPointerUp: release, onPointerCancel: release }} />
    </div>
  )
}
