import { useEffect, useRef } from 'react'
import { shape, moves } from './shape.js'
import { soundNow } from './levels.js'

// The Talk card's shape (shape.js), drawn: as big as size, in the app's accent colour (talkface.css), grey when it
// can't hear you. sound(state): how loud it is now, 0 to 1 (levels.js). Drawn again with the screen while it moves, and
// not at all once it has come to rest, while its window is hidden or while it can't be seen; with less motion asked for,
// each state is one still form. Said by the words beside it, so it's nothing to a screen reader.
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)')
export default function Shape({ state, size, sound = soundNow }) {
  const svg = useRef(null)
  const body = useRef(null)
  const now = useRef(state)
  const hear = useRef(sound)
  const go = useRef(() => {})
  hear.current = sound
  body.current ||= shape(state)
  const put = (f) => {
    const el = svg.current
    if (!el) return
    const [far, near, core, cut, bar] = el.children
    far.setAttribute('d', f.far); near.setAttribute('d', f.near); core.setAttribute('d', f.core)
    far.style.opacity = f.soft * .13; near.style.opacity = f.soft * .2
    for (const [l, k] of [[cut, 1], [bar, f.reach * .94]]) { l.setAttribute('x1', -f.line[0] * k); l.setAttribute('y1', -f.line[1] * k); l.setAttribute('x2', f.line[0] * k); l.setAttribute('y2', f.line[1] * k) }
    cut.style.strokeWidth = f.cut; cut.style.opacity = f.cut > .3 ? 1 : 0
    bar.style.opacity = f.bar
  }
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
    see?.observe(svg.current)
    document.addEventListener('visibilitychange', again)
    less?.addEventListener?.('change', again)
    put(body.current.still())
    go.current()
    return () => { stop(); see?.disconnect(); document.removeEventListener('visibilitychange', again); less?.removeEventListener?.('change', again); go.current = () => {} }
  }, [])
  useEffect(() => { now.current = state; go.current() }, [state])
  return (
    <span className={`tkf-shape s-${state}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg ref={svg} width={size} height={size} viewBox="-50 -50 100 100"><path /><path /><path fillRule="evenodd" /><line className="tkf-cut" /><line className="tkf-bar" /></svg>
    </span>
  )
}
