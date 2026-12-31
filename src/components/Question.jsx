import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { useShown, Exact } from './AllOf.jsx'
import { t } from '../i18n/index.js'

// Turn what a blocked agent shows (Claude's question picker, a permission prompt, any numbered
// menu) into something you can click. Claude only writes the question to its log after it's
// answered, so this reads the screen. Each click sends the same keys you'd press in a terminal.

import { parseScreen, lets, turnsDown } from './questionParse.js'
import { shown as seen } from '../../shared/unseen.js' // (what wouldn't show as it is, as its code)

// A menu's question ("Do you want to make this edit to cart.js?") sits just above it: its last line
// that asks something, without what's in the box above it. A menu without numbers may run on
// past its "?" ("…one you trust? (Like your own code…"): up to the "?".
function asked(q) {
  if (q.kind !== 'menu') return ''
  if (q.shortcuts) return q.line || ''
  const lines = [...(q.ask || [])].reverse()
  return lines.find((l) => /\?\s*$/.test(l)) || (q.arrows && lines.map((l) => /^(.*?\?)\s/.exec(l)?.[1]).find(Boolean)) || ''
}

// The keys for an answer: an explicit shortcut key (e.g. ctrl+k), its number, or in a menu without
// numbers, the arrows to it and Enter.
function pickKeys(q, o) {
  if (o.key) return [{ keys: [o.key] }]
  if (!q.arrows) return [{ keys: [o.n] }]
  const d = o.i - Math.max(0, q.at)
  return [...(d ? [{ keys: Array(Math.abs(d)).fill(d > 0 ? 'down' : 'up') }] : []), { keys: ['enter'] }]
}

export { parseScreen }

// What the question is about, as the agent shows it above the question (the command it'd run, the
// file it'd write, the edit it'd make): the first lines, and the rest on Show all. An edit's
// removed and added lines are coloured as in a diff.
const SHOWN = 14
// full: all of it, always (what you approve as a whole), and onSeen(text) once all of it has been on show.
function Context({ text, full = false, onSeen = null }) {
  const [all, setAll] = useState(false)
  const about = seen(text)
  const show = useShown(about, { onSeen: () => onSeen?.(text), needs: !!onSeen })
  const lines = about.split('\n')
  const kind = (l) => (/^\s*\d+\s+-(\s|$)|^-(\s|$)/.test(l) ? 'del' : /^\s*\d+\s+\+(\s|$)|^\+(\s|$)/.test(l) ? 'add' : '')
  const shown = all || full ? lines : lines.slice(0, SHOWN)
  return (
    <div className="q-context">
      <pre {...show.box} className={show.cls}>{show.top}{shown.map((l, i) => <span key={i} className={kind(l)}><Exact text={l || ' '} />{'\n'}</span>)}{show.end}</pre>
      {show.hint}
      {!full && lines.length > SHOWN && <button type="button" className="link-btn" onClick={() => setAll(!all)}>{all ? t('Show less') : t('Show all {n} lines', { n: lines.length })}</button>}
    </div>
  )
}

// Antigravity CLI's way to say no and what to do instead (questionParse.js roles): the arrows to
// its No, Tab, the words (pasted, however short), Enter. Sent only while its pointer is where the
// card saw it (expectOf).
function amendKeys(q, no, words) {
  const d = q.options.indexOf(no) - Math.max(0, q.options.findIndex((o) => o.selected))
  return [...(d ? [{ keys: Array(Math.abs(d)).fill(d > 0 ? 'down' : 'up') }] : []), { keys: ['tab'] }, { text: words, paste: true }, { keys: ['enter'] }]
}

// Answered with a key, as in the terminal and Codex's app (keysIn: the agent's pane, its Chat): an
// answer's number picks it, and Esc says no, from the empty message box or anywhere in the agent
// but a place to type. Not while you're typing a message, nor on Home (no keysIn).
function useAnswerKeys(keysIn, q, pick, esc) {
  const latest = useRef(null)
  latest.current = { q, pick, esc }
  useEffect(() => {
    if (!keysIn) return undefined
    const on = (e) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return
      const pane = keysIn.current
      const el = e.target
      if (!pane || !el?.closest) return
      const box = el.closest('.composer textarea')
      const typing = el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.closest('.xterm')
      if (box ? box.value !== '' || !pane.contains(box) : typing || !(pane.contains(el) || el === document.body)) return
      const { q, pick, esc } = latest.current
      if (e.key === 'Escape') {
        if (!box || !esc) return
        e.preventDefault(); e.stopPropagation(); esc()
        return
      }
      if (!/^[1-9]$/.test(e.key)) return
      const o = q.options.find((x) => !x.terminal && x.badge == null && String(x.n ?? (x.key ? '' : x.i + 1)) === e.key)
      if (!o) return
      e.preventDefault(); pick(o)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [keysIn])
}

export default function Question({ q, send, busy, keysIn = null }) {
  const [text, setText] = useState('')
  const [instead, setInstead] = useState('')
  // An answer that lets something happen waits until all of what it's about has been on show, however it's
  // given (a click, a number, Enter); one that turns it down never does.
  const [shownAll, setShownAll] = useState(null)
  const yes = lets(q) && q.options.some((o) => !o.terminal && !turnsDown(q, o)) // (one that's given here)
  const waits = lets(q) && !!q.context && shownAll !== q.context
  const held = (o) => waits && !turnsDown(q, o)
  // (Its No with what to do instead, where its prompt takes that: tab Amend.)
  const no = q.amend && q.roles?.deny ? q.options.find((o) => o.n === q.roles.deny) : null
  const escOpt = q.options.find((o) => o.key === 'esc')
  // (A phone or tablet has no keys to press: the card doesn't say so there.)
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  useAnswerKeys(keysIn, q, (o) => { if (!busy && !held(o)) send(pickKeys(q, o), o.label) },
    q.kind === 'review' || no ? null : () => { if (!busy) send(escOpt ? pickKeys(q, escOpt) : [{ keys: ['esc'] }], escOpt?.label) })
  if (q.kind === 'review') {
    return (
      <div className="qcard">
        <Tabs tabs={q.tabs} send={send} />
        <div className="q-title">{t('Review your answers')}</div>
        <ul className="q-review">{q.review.map((r, i) => <li key={i}><span>{r.q}</span><b>{r.a || '—'}</b></li>)}</ul>
        <div className="q-actions">
          {q.options.map((o) => <button key={o.n} className={`btn ${/submit/i.test(o.label) ? 'primary' : ''}`} disabled={busy} onClick={() => send([{ keys: [o.n] }])}>{o.label}</button>)}
          <button className="btn ghost" disabled={busy} onClick={() => send([{ keys: ['left'] }])}>{t('Back')}</button>
        </div>
      </div>
    )
  }
  const useOther = () => {
    if (!text.trim() || !q.other) return
    // Pick "Type something", type the answer, confirm. A checkbox list then waits for Next.
    if (send([{ keys: [q.other.n] }, { text: text.trim() }, ...(q.multi ? [] : [{ keys: ['enter'] }])]) !== false) setText('')
  }
  return (
    <div className="qcard">
      <Tabs tabs={q.tabs} send={send} />
      {q.context && <Context text={q.context} full={!!q.full || lets(q)} onSeen={yes ? setShownAll : null} />}
      {q.step && <div className="muted small">{t('Question {n} of {total}', { n: q.step.at, total: q.step.of })}</div>}
      {(q.title || asked(q)) && <div className="q-title">{seen(q.title || asked(q))}</div>}
      {q.write && (
        <form className="q-other" onSubmit={(e) => { e.preventDefault(); const w = text.trim(); if (w && !busy && send([{ text: w, paste: true }, { keys: ['enter'] }], w) !== false) setText('') }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Type your answer…')} disabled={busy} aria-label={t('Your answer')} />
          <button className="btn primary" disabled={busy || !text.trim()}>{t('Send')}</button>
        </form>
      )}
      {/* (What it asks about couldn't be read for certain from its own prompt: answered there.) */}
      {q.terminal && <p className="q-note muted small" role="note"><Icon name="terminal" size={12} /> {t('Open in Terminal to answer')}</p>}
      <div className={`q-options ${q.multi ? 'multi' : ''}`}>
        {q.options.map((o) => (
          <button key={o.n ?? o.i} className={`q-opt ${o.checked ? 'on' : ''} ${o.terminal ? 'q-term' : ''}`} disabled={busy || o.terminal || held(o)} onClick={() => send(pickKeys(q, o), o.label)}
            title={o.terminal ? t('Choose this in the Terminal') : held(o) ? t('Scroll to the end to answer Yes') : undefined}>
            <span className="q-key">{q.multi ? (o.checked ? <Icon name="check" size={12} /> : '') : o.badge ?? o.n ?? o.i + 1}</span>
            <span className="q-text"><b>{seen(o.label)}</b>{o.desc && o.desc !== o.label && <span>{seen(o.desc)}</span>}{o.terminal && !q.terminal && <span>{t('Choose this in the Terminal')}</span>}</span>
          </button>
        ))}
      </div>
      {keysIn && !touch && !q.multi && !q.terminal && q.options.some((o) => o.badge == null && !o.terminal) && <p className="q-keys muted small">{t('Press a number to answer, or Esc to say no.')}</p>}
      {no && (
        <form className="q-other" onSubmit={(e) => { e.preventDefault(); const w = instead.trim(); if (w && send(amendKeys(q, no, w), t('No: {text}', { text: w })) !== false) setInstead('') }}>
          <input value={instead} onChange={(e) => setInstead(e.target.value)} placeholder={t('Or say what to do instead…')} disabled={busy} aria-label={t('What to do instead')} />
          <button className="btn" disabled={busy || !instead.trim()}>{t('Send')}</button>
        </form>
      )}
      {q.other && (
        <form className="q-other" onSubmit={(e) => { e.preventDefault(); useOther() }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Or type your own answer…')} disabled={busy} />
          <button className="btn" disabled={busy || !text.trim()}>{t('Use this')}</button>
        </form>
      )}
      <div className="q-actions">
        {q.multi && <button className="btn primary" disabled={busy} onClick={() => send([{ keys: [q.tabs.length ? 'right' : 'enter'] }])}>{t('Next')}</button>}
        {q.chat && <button className="btn ghost" disabled={busy} onClick={() => send([{ keys: [q.chat.n] }])}>{t('Chat about this instead')}</button>}
        {!q.options.some((o) => o.key === 'esc') && !no && <button className="btn ghost" disabled={busy} onClick={() => send([{ keys: ['esc'] }])}>{t('Cancel')}</button>}
      </div>
    </div>
  )
}

function Tabs({ tabs, send }) {
  if (!tabs?.length) return null
  const at = tabs.findIndex((t) => t.active)
  return (
    <div className="q-tabs">
      {tabs.map((t, i) => (
        <button key={t.label} className={`q-tab ${t.active ? 'on' : ''} ${t.done ? 'done' : ''}`}
          onClick={() => { if (at >= 0 && i !== at) send([{ keys: Array(Math.abs(i - at)).fill(i > at ? 'right' : 'left') }]) }}>
          {t.submit ? <Icon name="send" size={11} /> : t.done ? <Icon name="check" size={11} /> : <span className="q-tab-dot" />}{t.label}
        </button>
      ))}
    </div>
  )
}
