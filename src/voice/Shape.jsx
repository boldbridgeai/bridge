import { useEffect, useRef } from 'react'
import { shape, moves } from './shape.js'
import { soundNow } from './levels.js'

// The Talk card's wave (shape.js), drawn: in a box of its own size, its bars past its sides where there's room (span: how
// many, tall: at most, in px), in the words' colour while it listens and in the app's accent colour while it speaks
// (talkface.css), grey when it can't hear you. sound(state): how loud it is now, 0 to 1 (levels.js). Drawn again with the
// screen while it moves, and not at all once it has come to rest, while its window is hidden or while it can't be seen;
// with less motion asked for, each state is one still form. Said by the words beside it, so it's nothing to a screen reader.
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)')
export default function Shape({ state, size, span, tall, wide = 3, gap = 5.5, sound = soundNow }) {
  const path = useRef(null)
  const body = useRef(null)
  const now = useRef(state)
  const hear = useRef(sound)
  const go = useRef(() => {})
  hear.current = sound
  body.current ||= shape(state, { span, tall, wide, gap })
  const put = (f) => path.current?.setAttribute('d', f.d)
  useEffect(() => {
    let id = 0
    let last = 0
    let seen = true
    const less = calm()
    const frame = (at) => {
      id = 0
      if (last && at - last < 12) { next(); return } // (a screen that draws more often than 60 times a second: every other one)
      const f = body.current.step(last ? (at - last) / 1000 : 1 / 60, hear.current(now.current))
      last = at
      put(f)
      if (moves(now.current) || !body.current.rest()) next()
    }
    const next = () => { if (!id && seen && !document.hidden) id = requestAnimationFrame(frame) }
    const stop = () => { cancelAnimationFrame(id); id = 0; last = 0 }
    go.current = () => { body.current.set(now.current); if (less?.matches) { stop(); put(body.current.still()) } else next() }
    const again = () => { if (document.hidden) stop(); else go.current() }
    const see = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((l) => { seen = l.at(-1).isIntersecting; if (seen) go.current(); else stop() })
    see?.observe(path.current.parentNode)
    document.addEventListener('visibilitychange', again)
    less?.addEventListener?.('change', again)
    put(body.current.still())
    go.current()
    return () => { stop(); see?.disconnect(); document.removeEventListener('visibilitychange', again); less?.removeEventListener?.('change', again); go.current = () => {} }
  }, [])
  useEffect(() => { now.current = state; body.current.size(span, tall); go.current() }, [state, span, tall])
  return (
    <span className={`tkf-shape s-${state}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg width={size} height={size} viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`}><path ref={path} /></svg>
    </span>
  )
}
