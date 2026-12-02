import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from '../../Icon.jsx'
import { api, BASE, onThisComputer } from '../../../api.js'
import { t, tx, currentLang } from '../../../i18n/index.js'
import { stroke, drawStroke, strokesToPng, unpackStrokes, settle } from './ink.js'
import { TYPE_STYLES, TYPE_IDS, cleanTyped, initialsOf } from '../../../../shared/signtype.js'
import { loadStyle, lacks, typeset, typedToPng, drawInto } from './typed.js'
import TypeStyles, { useStyleFonts } from './TypeStyles.jsx'
import './pdf.css'

// A pad to sign on, four ways, as Preview and DocuSign have them:
//   Draw       a mouse (the click held down), a finger or a pen: every point the pointer sends
//              (coalesced), a pen's pressure, smoothed as it's drawn (ink.js).
//   Type       your name (or initials), from the name Bridge AI knows you by, in one of a few
//              styles shown as previews of what you typed (TypeStyles.jsx, typed.js).
//   Trackpad   a Mac's trackpad as the pad itself (Preview's Trackpad tab): the finger's place on it,
//              not the pointer's moves, streamed from native/bridgesign while you draw; one finger
//              draws, lifting it ends a stroke, any key finishes, Esc starts again. Only in Bridge AI
//              on a Mac with a trackpad (setup.trackpad).
//   Phone      Sign on Phone: your phone shows a pad over its whole screen (PhoneSign.jsx), and what
//              you draw or type there comes back here (server/signphone.js). Only when one of your
//              phones can be asked now (setup.phones).
// Whichever way, the ink is drawn here (dark blue unless you pick black), Undo takes the last stroke
// back, Clear starts again, and Keep it keeps a PNG of just the ink, three times the size drawn or
// set, so it stays sharp on a page. A stroke a finger or a mouse drew is settled as it ends (ink.js).
// Nothing is ever over the ink: what to press to start is over an empty pad only, and Draw more on
// the trackpad is beside Undo and Clear.
// Only the ways that work for the device in your hand: on a phone or a tablet (a touch screen first)
// it's Draw, with your finger or a pen, and Type; the Trackpad only in the Mac's own window.
const handheld = () => typeof matchMedia === 'function' && (matchMedia('(pointer: coarse)').matches || matchMedia('(hover: none)').matches || (navigator.maxTouchPoints > 0 && matchMedia('(max-width: 700px)').matches))
const INKS = { blue: '#1d3f9a', black: '#15171c' }
const INK_NAMES = { blue: tx('Dark blue'), black: tx('Black') }
const MODES = [['draw', tx('Draw')], ['type', tx('Type')], ['trackpad', tx('Trackpad')], ['phone', tx('Phone')]]
const MODE_ICON = { draw: 'edit', type: 'keyboard', trackpad: 'trackpad', phone: 'phone' }
const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }

// what: 'signature' or 'initials' (a shorter pad). onSave({ png, width, height, typed }) keeps it;
// onCancel. setup: what Sign this knows ({ trackpad, phones, name }); doc: the document's name, for
// the phone. onMode(mode): told which way it's being signed.
export default function SignPad({ what = 'signature', busy = false, onSave, onCancel, setup = null, doc = '', onMode }) {
  const canvas = useRef(null)
  const [strokes, setStrokes] = useState([])
  const [ink, setInk] = useState('blue')
  const [mode, setMode] = useState('draw')
  const live = useRef(null) // the stroke being drawn: { s: stroke(), id }
  const [inking, setInking] = useState(false) // a stroke being drawn (what the pad says goes)
  const size = useRef({ w: 0, h: 0 })
  const [shape, setShape] = useState(null) // the trackpad's width / height, once it's said
  const phones = setup?.phones || []
  const [inHand] = useState(handheld)
  const [pen, setPen] = useState(false) // a pen was seen here: said so
  const modes = MODES.filter(([m]) => m === 'draw' || m === 'type' || (!inHand && m === 'trackpad' && setup?.trackpad && onThisComputer()) || (!inHand && m === 'phone' && phones.length))
  // Typed (Type): the words as they are in the field, from your name until you change them, and
  // the style picked. And one typed on your phone (Sign on Phone): { text, style }.
  const [words, setWords] = useState(null)
  const [style, setStyle] = useState(TYPE_STYLES[0].id)
  const [fromPhone, setFromPhone] = useState(null)
  const fonts = useStyleFonts(mode === 'type' || !!fromPhone)
  useEffect(() => { if (mode === 'type' && words == null && setup) setWords(what === 'initials' ? initialsOf(setup.name || '') : cleanTyped(setup.name || '', what)) }, [mode, words, setup, what])
  const text = cleanTyped(words, what)

  const paint = useCallback(() => {
    const c = canvas.current
    if (!c) return
    const ctx = c.getContext('2d')
    const dpr = window.devicePixelRatio || 1
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size.current.w, size.current.h)
    // Typed on your phone: set here in the style it picked, in this pad's ink.
    if (fromPhone) {
      const set = fonts[fromPhone.style] === 'ok' ? typeset(fromPhone.text, fromPhone.style, INKS[ink], Math.round(40 * dpr)) : null
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      if (set) drawInto(ctx, set, c.width, c.height, 0.14)
      return
    }
    for (const s of [...strokes, ...(live.current ? [live.current.s.points] : [])]) drawStroke(ctx, s, INKS[ink])
  }, [strokes, ink, fromPhone, fonts])
  const painter = useRef(paint)
  painter.current = paint
  // Sharp at the screen's own resolution, and redrawn when the pad changes size.
  useEffect(() => {
    const c = canvas.current
    if (!c) return undefined
    const fit = () => {
      const r = c.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      size.current = { w: r.width, h: r.height }
      c.width = Math.round(r.width * dpr)
      c.height = Math.round(r.height * dpr)
      painter.current()
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(c)
    return () => ro.disconnect()
  }, [])
  useEffect(paint, [paint])
  const end = () => {
    if (!live.current) return
    const pts = live.current.pen ? live.current.s.points : settle(live.current.s.points)
    live.current = null
    setInking(false)
    if (pts.length) setStrokes((x) => [...x, pts])
    else painter.current()
  }

  // ---------- Draw: the pointer ----------
  const at = (e) => {
    const r = canvas.current.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top, t: e.timeStamp, p: e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : null }
  }
  const down = (e) => {
    if (e.pointerType === 'pen' && !pen) setPen(true)
    if (busy || mode !== 'draw' || (e.pointerType === 'mouse' && e.button !== 0)) return
    e.preventDefault()
    canvas.current.setPointerCapture?.(e.pointerId)
    // (A pen as drawn; a mouse, a trackpad held down or a finger, steadier: ink.js.)
    const s = stroke({ smooth: e.pointerType === 'pen' ? 'pen' : 'mouse' })
    s.add(at(e))
    live.current = { s, id: e.pointerId, pen: e.pointerType === 'pen' }
    setInking(true)
    paint()
  }
  const move = (e) => {
    if (!live.current || live.current.id !== e.pointerId) return
    e.preventDefault()
    for (const ev of e.nativeEvent.getCoalescedEvents?.() || [e.nativeEvent]) live.current.s.add(at(ev))
    paint()
  }

  // ---------- Trackpad: native/bridgesign's finger ----------
  const [pad, setPad] = useState(null) // null | 'starting' | 'on' | { error } | { ended: why }
  const source = useRef(null)
  const before = useRef(0) // strokes kept before this session, for Esc
  const stopPad = useCallback(() => { source.current?.abort(); source.current = null }, [])
  useEffect(() => stopPad, [stopPad])
  // Read as a stream (not EventSource), so a start turned down says why: started too often (and
  // how long to wait), or no trackpad here.
  const startPad = async () => {
    stopPad()
    before.current = strokes.length
    setPad('starting')
    const ctl = new AbortController()
    source.current = ctl
    const mine = () => source.current === ctl
    const lost = () => { if (!mine()) return; end(); source.current = null; setPad((p) => (p === 'starting' ? { error: t('The trackpad couldn\'t be used just now.') } : { ended: 'stop' })) }
    const place = ([x, y, p], ms) => ({ x: x * size.current.w, y: y * size.current.h, t: ms, p: p > 0 ? p : null })
    const said = (ev, data) => {
      let j
      try { j = JSON.parse(data) } catch { j = {} }
      if (ev === 'end') {
        end()
        source.current = null
        if (j.cancel === 'escape') setStrokes((x) => x.slice(0, before.current))
        setPad(j.done ? null : { ended: j.cancel || 'stop' })
        return
      }
      if (j.ready) { setPad('on'); if (j.w > 0 && j.h > 0) setShape(j.w / j.h); return }
      if (j.d) { end(); const s = stroke({ smooth: 'trackpad' }); s.add(place(j.d, j.ms)); live.current = { s, id: 'pad' }; setInking(true); painter.current() } else if (j.m && live.current) { live.current.s.add(place(j.m, j.ms)); painter.current() } else if (j.u) end()
    }
    let r
    // (What macOS's card says is the server's own, in this page's language.)
    try { r = await fetch(`${BASE}/api/studio/sign/trackpad?lang=${encodeURIComponent(currentLang())}`, { headers: { Accept: 'text/event-stream' }, signal: ctl.signal }) } catch { lost(); return }
    if (!r.ok) {
      const j = await r.json().catch(() => ({}))
      if (!mine()) return
      source.current = null
      setPad({ error: j.code === 'too-often' ? t('Started too often just now: try again in {n} seconds.', { n: j.retryIn || 60 }) : j.code === 'no-trackpad' ? t('This Mac has no trackpad to sign on.') : j.error || t('The trackpad couldn\'t be used just now.') })
      return
    }
    const reader = r.body.getReader()
    const dec = new TextDecoder()
    let buf = ''
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ done: true }))
      if (done || !mine()) break
      buf += dec.decode(value, { stream: true })
      for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
        const block = buf.slice(0, i)
        buf = buf.slice(i + 2)
        let ev = 'message'
        const data = []
        for (const line of block.split('\n')) { if (line.startsWith('event:')) ev = line.slice(6).trim(); else if (line.startsWith('data:')) data.push(line.slice(5).trim()) }
        if (data.length) said(ev, data.join('\n'))
        if (!mine()) break
      }
    }
    lost()
  }

  // ---------- Phone: Sign on Phone ----------
  const [to, setTo] = useState(null)
  const phone = phones.find((p) => p.id === to) || phones[0] || null
  const [asked, setAsked] = useState(null) // { id, until, name, code } | { ended, name } | { error }
  const [now, setNow] = useState(Date.now())
  const askId = useRef(null)
  useEffect(() => {
    if (!asked?.id) return undefined
    const tick = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(tick)
  }, [asked?.id])
  // The request is this pad's: its key (pad) follows it, cancels it and gets the ink; no one else's.
  const padKey = useRef(null)
  useEffect(() => () => { if (askId.current) api(`/studio/sign/phone/${askId.current}/cancel`, { method: 'POST', body: { pad: padKey.current } }).catch(() => {}) }, [])
  const askPhone = async () => {
    if (!phone) return
    setAsked(null)
    try {
      const r = await api('/studio/sign/phone', { method: 'POST', body: { what, doc, to: phone.id } })
      askId.current = r.id
      padKey.current = r.pad
      setAsked({ id: r.id, until: r.until, name: phone.name, code: r.code })
      for (;;) {
        const s = await api(`/studio/sign/phone/${r.id}/state?wait=1&pad=${encodeURIComponent(r.pad)}`)
        if (askId.current !== r.id) return
        if (s.state === 'waiting') continue
        askId.current = null
        if (s.state === 'answered' && s.ink?.typed) {
          // Typed there: its words and style, set here once its font is ready.
          const tp = s.ink.typed
          if (TYPE_IDS.includes(tp.style)) { loadStyle(tp.style).catch(() => {}); setFromPhone({ text: cleanTyped(tp.text, what), style: tp.style }) }
          setAsked({ ended: 'answered', name: s.by || phone.name })
        } else if (s.state === 'answered' && s.ink) {
          const got = unpackStrokes(s.ink, size.current.w, size.current.h)
          if (got) setStrokes(got)
          setAsked({ ended: 'answered', name: s.by || phone.name })
        } else setAsked({ ended: s.state, by: s.cancelledBy, name: phone.name })
        return
      }
    } catch (e) { askId.current = null; setAsked({ error: e.message }) }
  }
  const cancelPhone = () => {
    const id = askId.current
    askId.current = null
    setAsked(null)
    if (id) api(`/studio/sign/phone/${id}/cancel`, { method: 'POST', body: { pad: padKey.current } }).catch(() => {})
  }

  const pick = (m) => {
    if (m === mode) return
    stopPad()
    setPad(null)
    if (askId.current) cancelPhone()
    live.current = null
    setStrokes([])
    setFromPhone(null)
    setMode(m)
    onMode?.(m)
  }
  const clear = () => { setStrokes([]); setFromPhone(null) }
  // Typed, here or on your phone: kept as a drawn one is, a PNG of just the ink.
  const typedNow = mode === 'type' ? (text && fonts[style] === 'ok' ? { text, style } : null) : fromPhone && fonts[fromPhone.style] === 'ok' ? fromPhone : null
  const inked = strokes.length > 0 || !!fromPhone // (what Clear takes away)
  const keepable = mode === 'type' ? !!typedNow : strokes.length > 0 || !!typedNow
  const [unkept, setUnkept] = useState(null)
  const save = () => {
    setUnkept(null)
    const r = typedNow ? typedToPng(typedNow.text, typedNow.style, INKS[ink]) : strokesToPng(strokes, INKS[ink])
    if (r) onSave(typedNow ? { ...r, typed: true } : r)
    else setUnkept(t('There\'s nothing to keep yet.'))
  }
  const label = what === 'initials' ? t('Draw your initials') : t('Draw your signature')
  const waiting = !!asked?.id
  const missing = mode === 'type' && text && fonts[style] === 'ok' ? lacks(text, style) : ''
  const how = mode === 'type'
    ? fonts[style] === 'error' ? t('This style couldn\'t be loaded just now. Pick another, or pick it again to try again.')
      : !fonts[style] ? t('Loading the styles…')
        : !text ? (what === 'initials' ? t('Type your initials, then pick a style.') : t('Type your name as you sign it, then pick a style.'))
          : missing ? t('This style has no {letters}, so they\'re written in a plain font. Pick another style, or draw it.', { letters: missing })
            : (what === 'initials' ? t('Pick a style for your initials.') : t('Pick a style for your signature.'))
    : mode === 'trackpad'
    ? pad === 'on' ? t('Draw on the trackpad with one finger; press any key when done. Esc starts again.')
      : pad === 'starting' ? t('Starting…')
        : pad?.error ? pad.error
          : pad?.ended === 'away' ? t('Stopped: another app came in front. Start again to go on.')
            : pad?.ended === 'time' ? t('Stopped after 2 minutes. Start again to go on.')
              : pad?.ended === 'focus' ? t('macOS kept another app in front, so the trackpad couldn\'t be used. Start again.')
              : pad?.ended === 'none' ? t('The trackpad couldn\'t be used just now.')
              : t('Use the trackpad as the pad: one finger draws, lifting it ends a stroke, any key finishes. The pointer stays still while you sign.')
    : mode === 'phone'
      ? waiting ? t('Waiting for {phone}: check it shows {code}, then sign on it and press Use. {left} left.', { phone: asked.name, code: asked.code, left: mmss(asked.until - now) })
        : asked?.ended === 'answered' && fromPhone && fonts[fromPhone.style] === 'error' ? t('Typed on {phone}, but its style couldn\'t be loaded here. Clear to ask again.', { phone: asked.name })
          : asked?.ended === 'answered' ? t('From {phone}. Keep it, or Clear to ask again.', { phone: asked.name })
          : asked?.ended === 'expired' ? t('{phone} didn\'t answer in 2 minutes. Ask again when it\'s at hand.', { phone: asked.name })
            : asked?.ended === 'cancelled' ? (asked.by === 'phone' ? t('Cancelled on {phone}.', { phone: asked.name }) : t('Cancelled.'))
              : asked?.error ? t('Couldn\'t ask your phone: {error}', { error: asked.error })
                : t('Your phone shows a pad over its whole screen: sign there with your finger, and it comes back here.')
      : inHand ? (pen ? t('Draw with your pen.') : t('Draw with your finger.'))
        : t('With a mouse or trackpad (hold the click down as you draw), a finger or a pen.')
  const box = mode === 'trackpad' ? { aspectRatio: String(shape || 1.6), height: 'auto' } : undefined
  const tabs = modes.length > 1 && (
    <div className="sd-pad-modes" role="tablist" aria-label={t('How to sign')}>
      {modes.map(([m, l]) => <button key={m} type="button" role="tab" aria-selected={mode === m} className={mode === m ? 'on' : ''} onClick={() => pick(m)} disabled={busy}><Icon name={MODE_ICON[m]} size={12} /> {t(l)}</button>)}
    </div>
  )
  const inks = (
    <span className="sd-pad-inks" role="radiogroup" aria-label={t('Ink')}>
      <span className="sd-pad-ink-name muted small">{t(INK_NAMES[ink])}</span>
      {Object.entries(INKS).map(([k, v]) => <button key={k} type="button" role="radio" aria-checked={ink === k} className={ink === k ? 'on' : ''} onClick={() => setInk(k)} title={k === 'black' ? t('Black ink') : t('Dark blue ink')} aria-label={k === 'black' ? t('Black ink') : t('Dark blue ink')}><i style={{ background: v }} /></button>)}
    </span>
  )
  return (
    <div className={`sd-pad ${what} m-${mode}`}>
      {/* (On a phone the ink is beside Draw and Type, so the pad and all its buttons fit in view.) */}
      {inHand ? <div className="sd-pad-top">{tabs}{inks}</div> : tabs}
      {mode === 'type' && <TypeStyles what={what} words={words ?? ''} setWords={setWords} style={style} setStyle={(id) => { if (fonts[id] === 'error') loadStyle(id).catch(() => {}); setStyle(id) }} ink={INKS[ink]} fonts={fonts} busy={busy} />}
      {/* (Kept while typing, hidden, so the pad's canvas is the same one when you come back to it.) The
          line to sign on is under the ink, and what's over the pad is only ever over an empty one. */}
      <div className={`sd-pad-box${pad === 'on' ? ' listening' : ''}${waiting ? ' waiting' : ''}`} style={box} hidden={mode === 'type'}>
        <span className="sd-pad-line" aria-hidden="true"><Icon name="x" size={12} /></span>
        <canvas ref={canvas} className="sd-pad-canvas" aria-label={label} role="img"
          onPointerOver={(e) => { if (e.pointerType === 'pen' && !pen) setPen(true) }} onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} />
        {!strokes.length && !inking && !fromPhone && (
          <span className="sd-pad-hint" aria-hidden="true">
            {mode === 'trackpad' && pad !== 'on' ? null : mode === 'phone' && !waiting ? null : waiting ? t('Sign on your phone') : pad === 'on' ? t('Draw on the trackpad') : label}
          </span>
        )}
        {mode === 'trackpad' && pad !== 'on' && pad !== 'starting' && !strokes.length && (
          <span className="sd-pad-over"><button type="button" className="btn small primary" onClick={startPad} disabled={busy}><Icon name="trackpad" size={12} /> {t('Start on the trackpad')}</button></span>
        )}
        {mode === 'phone' && !waiting && !strokes.length && !fromPhone && (
          <span className="sd-pad-over">
            <button type="button" className="btn small primary" onClick={askPhone} disabled={busy || !phone}><Icon name="phone" size={12} /> {t('Sign on Phone')}</button>
            {phones.length > 1
              ? <select className="sd-pad-to" value={phone?.id || ''} onChange={(e) => setTo(e.target.value)} aria-label={t('Which phone')}>{phones.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              : phone && <small className="muted">{t('On {phone}', { phone: phone.name })}</small>}
          </span>
        )}
      </div>
      <p className="muted small sd-pad-how" aria-live="polite">{how}</p>
      {unkept && <p className="error-text small" role="alert">{unkept}</p>}
      <div className="sd-pad-acts">
        <span className="sd-pad-tools">
          {!inHand && inks}
          {mode !== 'type' && <button type="button" className="ghost-btn" onClick={() => setStrokes((x) => x.slice(0, -1))} disabled={!strokes.length || busy || pad === 'on'} title={t('Undo the last stroke')}><Icon name="undo" size={12} /> {t('Undo')}</button>}
          {mode !== 'type' && <button type="button" className="ghost-btn" onClick={clear} disabled={!inked || busy || pad === 'on'}>{t('Clear')}</button>}
          {mode === 'trackpad' && !!strokes.length && pad !== 'on' && pad !== 'starting' && <button type="button" className="ghost-btn sd-pad-more" onClick={startPad} disabled={busy} title={t('Draw more on the trackpad')} aria-label={t('Draw more on the trackpad')}><Icon name="trackpad" size={12} /> {t('Draw more')}</button>}
        </span>
        <span className="sd-pad-done">
          {waiting && <button type="button" className="ghost-btn" onClick={cancelPhone}>{t('Stop asking')}</button>}
          {pad === 'on' && <button type="button" className="ghost-btn" onClick={() => { stopPad(); setPad(null) }}>{t('Stop')}</button>}
          {onCancel && <button type="button" className="ghost-btn" onClick={() => { stopPad(); if (askId.current) cancelPhone(); onCancel() }} disabled={busy}>{t('Cancel')}</button>}
          <button type="button" className="btn small primary" onClick={save} disabled={!keepable || busy || pad === 'on'}><Icon name="check" size={12} /> {busy ? t('Keeping it…') : t('Keep it')}</button>
        </span>
      </div>
    </div>
  )
}
export { strokesToPng }
