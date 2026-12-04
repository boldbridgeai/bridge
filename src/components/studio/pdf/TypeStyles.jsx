import { useEffect, useRef, useState } from 'react'
import { t } from '../../../i18n/index.js'
import { TYPE_MAX, cleanTyped } from '../../../../shared/signtype.js'
import { STYLES, loadStyle, typeset, drawInto } from './typed.js'

// Type, on the pad here and on your phone's (PhoneSign.jsx): your name or initials, typed, and the
// styles to pick from, each a preview of just what you typed, in the ink picked, on paper white
// whatever the theme. What's kept is that preview set larger (typed.js).

// The styles' fonts, loaded once on is true: { [id]: 'ok' | 'error' }, missing while it loads.
export function useStyleFonts(on) {
  const [fonts, setFonts] = useState({})
  useEffect(() => {
    if (!on) return undefined
    let live = true
    for (const s of STYLES) loadStyle(s.id).then(() => { if (live) setFonts((f) => ({ ...f, [s.id]: 'ok' })) }, () => { if (live) setFonts((f) => ({ ...f, [s.id]: 'error' })) })
    return () => { live = false }
  }, [on])
  return fonts
}

// One style: what you typed in it, as large as fits its tile.
function Style({ id, name, text, ink, state, on, onPick, busy, tabIndex, size }) {
  const canvas = useRef(null)
  useEffect(() => {
    const c = canvas.current
    if (!c) return undefined
    const draw = () => {
      const r = c.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      c.width = Math.max(1, Math.round(r.width * dpr))
      c.height = Math.max(1, Math.round(r.height * dpr))
      const ctx = c.getContext('2d')
      ctx.clearRect(0, 0, c.width, c.height)
      const set = state === 'ok' && text ? typeset(text, id, ink, Math.round(size * dpr)) : null
      if (set) drawInto(ctx, set, c.width, c.height, 0.1)
    }
    draw()
    const ro = new ResizeObserver(draw)
    ro.observe(c)
    return () => ro.disconnect()
  }, [id, text, ink, state, size])
  return (
    <button type="button" role="radio" aria-checked={on} className={`sd-type-style${on ? ' on' : ''}`} data-style={id} onClick={onPick} disabled={busy} tabIndex={tabIndex} title={name} aria-label={name}>
      <canvas ref={canvas} aria-hidden="true" />
      {state === 'error' ? <small className="sd-type-note">{t('Couldn\'t load')}</small> : !state ? <small className="sd-type-note">{t('Loading…')}</small> : null}
    </button>
  )
}

// The name or initials, and the styles. words: what's in the field (as typed); style: the one
// picked; ink: its colour; fonts: useStyleFonts's.
export default function TypeStyles({ what, words, setWords, style, setStyle, ink, fonts, busy = false, big = false }) {
  const text = cleanTyped(words, what)
  const group = useRef(null)
  const move = (e) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!by) return
    e.preventDefault()
    const i = (STYLES.findIndex((s) => s.id === style) + by + STYLES.length) % STYLES.length
    setStyle(STYLES[i].id)
    group.current?.querySelectorAll('[role="radio"]')[i]?.focus()
  }
  return (
    <div className={`sd-type ${what}${big ? ' big' : ''}`}>
      <input className="sd-type-words" value={words} onChange={(e) => setWords(Array.from(e.target.value).slice(0, TYPE_MAX[what]).join(''))} disabled={busy}
        placeholder={what === 'initials' ? t('Your initials') : t('Your name')} aria-label={what === 'initials' ? t('Your initials, as you write them') : t('Your name, as you sign it')}
        autoComplete={what === 'initials' ? 'off' : 'name'} autoCapitalize="words" spellCheck={false} enterKeyHint="done" />
      <div className="sd-type-styles" role="radiogroup" aria-label={t('Style')} ref={group} onKeyDown={move}>
        {STYLES.map((s) => <Style key={s.id} id={s.id} name={s.name} text={text} ink={ink} state={fonts[s.id]} on={style === s.id} onPick={() => setStyle(s.id)} busy={busy} tabIndex={style === s.id ? 0 : -1} size={what === 'initials' ? 34 : 30} />)}
      </div>
    </div>
  )
}
