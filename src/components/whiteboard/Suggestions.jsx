import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { t } from '../../i18n/index.js'
import { suggestions, boundsOf, keep, discard } from './suggest.js'
import { showOne } from './layout.js'
import { assistKept } from '../../counts.js'

// AI Assist's suggestions on a board (suggest.js), over the drawing: a dashed outline around each;
// and at the foot of the board how many there are, with Keep all and Discard all, and, with more
// than one, the way from each to the next. Each kept or discarded is one step that ⌘Z takes back.
//   Its own Keep and Discard, with the wand and the model that made it, are above it. A few
// suggestions all have them, where there's room; of many (a long meeting's board), and of those too
// close together, only the one you point at, select or have stepped to, so they never lie on top
// of each other. board: { X, api }. bar: the foot's bar, which AI Assist's panel has in its place
// while it's open (it would be under it).
const FEW = 6
const TAG_H = 30
// About how wide a tag is, a little roomy: who made it, Keep and Discard; and with only the two.
const wordsWide = (s) => [...String(s)].reduce((w, c) => w + (/[⺀-鿿가-힯]/.test(c) ? 12 : 7), 0)
const over = (a, b) => a.left < b.left + b.wide && b.left < a.left + a.wide && a.top < b.top + TAG_H && b.top < a.top + TAG_H

export default function Suggestions({ board, bar = true }) {
  const { X, api: ex } = board
  const host = useRef(null)
  const [view, setView] = useState({ list: [], sig: '', picked: null })
  const [point, setOver] = useState(null) // the one pointed at
  const [step, setStep] = useState(null) // the one stepped to, from the foot of the board
  const shown = useRef([])
  useEffect(() => {
    if (!ex || !X) return undefined
    let raf = 0
    const look = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const box = host.current?.getBoundingClientRect()
        const st = ex.getAppState()
        if (!box) return
        const z = st.zoom?.value || 1
        const pad = Math.max(3, Math.min(8, 8 * z))
        // From the board's own coordinates to where they are in this layer.
        const at = (x, y) => ({ x: (x + st.scrollX) * z + (st.offsetLeft || 0) - box.left, y: (y + st.scrollY) * z + (st.offsetTop || 0) - box.top })
        // The bar at the foot, which no tag lies on.
        const foot = (host.current.querySelector('.wb-sug-bar')?.getBoundingClientRect().top ?? box.bottom - 50) - box.top
        const both = 60 + wordsWide(t('Keep')) + wordsWide(t('Discard'))
        const list = suggestions(ex.getSceneElements()).map((s) => {
          const b = boundsOf(X, s)
          if (!b) return null
          const p = at(b.x1, b.y1), q = at(b.x2, b.y2)
          const o = { id: s.id, by: s.by, ids: s.ids, x: b.x1, y: b.y1, left: p.x - pad, top: p.y - pad, width: q.x - p.x + pad * 2, height: q.y - p.y + pad * 2 }
          const seen = o.left < box.width && o.left + o.width > 0 && o.top < box.height && o.top + o.height > 0
          // Its tag above it, kept inside the board (below its tools) where the outline runs past
          // an edge; none for one out of sight (the foot of the board still has it).
          const put = (wide) => ({ wide, left: Math.max(8, Math.min(o.left, box.width - wide - 8)), top: Math.max(60, Math.min(o.top - TAG_H, foot - TAG_H - 6)) })
          const whole = Math.min(360, both + 14 + wordsWide(o.by ? t('Suggested by {name}', { name: o.by }) : t('Suggested')))
          return { ...o, whole: seen ? put(whole) : null, small: seen ? put(both) : null, tag: null }
        }).filter(Boolean).sort((a, b) => a.x - b.x || a.y - b.y)
        // A few of them: each one's buttons first, where they're clear of the others', then who made
        // it too where that still leaves the others theirs. One with no room has its when it's
        // pointed at.
        if (list.length <= FEW) {
          const placed = []
          const clear = (r, me) => !placed.some((o) => o !== me && over(r, o.tag))
          for (const s of list) if (s.small && clear(s.small)) { s.tag = { ...s.small, small: true }; placed.push(s) }
          for (const s of placed) if (clear(s.whole, s)) s.tag = { ...s.whole, small: false }
          for (const s of placed) if (s.tag.small && s.width < 90) s.tag = null
        }
        const sel = Object.entries(st.selectedElementIds || {}).filter(([, on]) => on).map(([id]) => id)
        const picked = sel.length ? list.find((s) => sel.every((id) => s.ids.includes(id)))?.id || null : null
        shown.current = list
        const sig = `${picked}|${list.map((s) => `${s.id}:${[s.left, s.top, s.width, s.height, s.whole?.left, s.whole?.top, s.tag?.left, s.tag?.top].map((v) => (v == null ? '' : Math.round(v))).join(',')}${s.tag?.small ? 's' : ''}`).join('|')}`
        setView((v) => (v.sig === sig ? v : { list, sig, picked }))
      })
    }
    look()
    const off = ex.onChange(look)
    // Scrolled and zoomed without a change to what's drawn, too.
    const offScroll = ex.onScrollChange?.(look)
    window.addEventListener('resize', look)
    return () => { off?.(); offScroll?.(); window.removeEventListener('resize', look); cancelAnimationFrame(raf) }
  }, [ex, X])

  // The one the pointer is on. The layer lets the board have the pointer, so it's looked up where
  // it is; over a tag it stays the one it was, on the way to its buttons.
  useEffect(() => {
    const stage = host.current?.parentElement
    if (!stage) return undefined
    const move = (e) => {
      if (e.pointerType === 'touch' || e.target?.closest?.('.wb-sug-tag')) return
      const box = host.current?.getBoundingClientRect()
      if (!box || e.buttons) return
      const x = e.clientX - box.left, y = e.clientY - box.top
      const on = e.target?.closest?.('canvas') ? shown.current.find((s) => x >= s.left && x <= s.left + s.width && y >= Math.min(s.top, s.whole?.top ?? s.top) - 4 && y <= s.top + s.height) : null
      setOver(on?.id || null)
    }
    const leave = () => setOver(null)
    // A click on the board is on to something else than the one stepped to.
    const down = (e) => { if (e.target?.closest?.('canvas')) setStep(null) }
    stage.addEventListener('pointermove', move)
    stage.addEventListener('pointerleave', leave)
    stage.addEventListener('pointerdown', down)
    return () => { stage.removeEventListener('pointermove', move); stage.removeEventListener('pointerleave', leave); stage.removeEventListener('pointerdown', down) }
  }, [ex])

  const show = useCallback((id) => {
    setStep(id)
    const s = id && suggestions(ex.getSceneElements()).find((x) => x.id === id)
    if (s) showOne(X, ex, s.elements)
  }, [X, ex])
  const settle = (fn, id = null) => {
    // Going through them one by one: the next comes up where this one was.
    const i = id ? view.list.findIndex((s) => s.id === id) : -1
    const next = id && id === step ? (view.list[i + 1] || view.list[i - 1])?.id || null : null
    assistKept('board', fn === keep)
    ex.updateScene({ elements: fn(X, ex.getSceneElementsIncludingDeleted(), id), captureUpdate: X.CaptureUpdateAction.IMMEDIATELY })
    if (!id) setStep(null)
    else if (id === step) show(next)
    setOver(null)
  }
  const n = view.list.length
  const at = view.list.findIndex((s) => s.id === step)
  const go = (d) => show(view.list[at < 0 ? (d > 0 ? 0 : n - 1) : (at + d + n) % n].id)
  const front = new Set([step, point, point || at >= 0 ? null : view.picked].filter(Boolean))
  const tags = view.list.map((s) => (front.has(s.id) && s.whole ? { ...s, tag: { ...s.whole, front: true } } : s)).filter((s) => s.tag)
  return (
    <div className="wb-sugs" ref={host} aria-label={t('Suggestions')}>
      {view.list.map((s) => <div key={s.id} className={`wb-sug${front.has(s.id) ? ' on' : ''}`} style={{ left: s.left, top: s.top, width: Math.max(0, s.width), height: Math.max(0, s.height) }} />)}
      {tags.map((s) => (
        <div key={`${s.id}-tag`} className={`wb-sug-tag${s.tag.front ? ' front' : ''}`} style={{ left: s.tag.left, top: s.tag.top }} role="group" aria-label={t('Suggested by {name}', { name: s.by || t('AI Assist') })} title={s.tag.small ? t('Suggested by {name}', { name: s.by || t('AI Assist') }) : undefined}>
          <Icon name="wand" size={11} />
          {!s.tag.small && <span className="wb-sug-by">{s.by ? t('Suggested by {name}', { name: s.by }) : t('Suggested')}</span>}
          <button type="button" className="wb-sug-btn keep" onClick={() => settle(keep, s.id)}>{t('Keep')}</button>
          <button type="button" className="wb-sug-btn" onClick={() => settle(discard, s.id)}>{t('Discard')}</button>
        </div>
      ))}
      {n > 0 && bar && (
        <div className="wb-sug-bar" role="status">
          <Icon name="wand" size={12} />
          {at >= 0 && n > 1 ? <span className="wb-sug-at">{t('{n} of {total}', { n: at + 1, total: n })}</span>
            : n === 1 ? <span>{t('A suggestion from AI Assist')}</span>
              : <><span className="wb-sug-long">{t('{n} suggestions from AI Assist', { n })}</span><span className="wb-sug-short">{t('{n} suggestions', { n })}</span></>}
          {n > 1 && <span className="wb-sug-steps">
            <button type="button" className="ghost-btn" onClick={() => go(-1)} aria-label={t('Previous suggestion')} title={t('Previous suggestion')}><Icon name="back" size={13} /></button>
            <button type="button" className="ghost-btn" onClick={() => go(1)} aria-label={t('Next suggestion')} title={t('Next suggestion')}><Icon name="chevron" size={13} /></button>
          </span>}
          <button type="button" className="btn small primary" onClick={() => settle(keep)}><Icon name="check" size={12} className="wb-sug-check" /> {n === 1 ? t('Keep') : t('Keep all')}</button>
          <button type="button" className="btn small" onClick={() => settle(discard)}>{n === 1 ? t('Discard') : t('Discard all')}</button>
        </div>
      )}
    </div>
  )
}
