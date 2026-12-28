import { useState } from 'react'
import Icon from '../Icon.jsx'
import { api } from '../../api.js'
import { alwaysFor } from '../../../shared/capture.js'
import { t } from '../../i18n/index.js'

// One choice when a call starts (BR-216, shared/capture.js): Notes and sound, Notes, sound and
// screen, or Not this one, with "Just this call" or Always for its calendar, its app, or people
// outside your company beside it. The same on the call's prompt in the window (recording.jsx
// CallPrompt), the floating card (FloatCard.jsx), the menu bar (desktop/menubar.js, without Always)
// and a phone, which asks the computer to start it. While a meeting records, its card says in words
// what's captured, beside the buttons that change it (CaptureLine). Settings › Meetings lists the
// rules made this way (RuleList).

// The three, in words.
export const choiceName = (c) => (c === 'screen' ? t('Notes, sound and screen') : c === 'skip' ? t('Not this one') : t('Notes and sound'))
// What a rule is for, in words: "Zoom calls", "your Work calendar", "people outside your company".
export const ruleWords = (r) => (!r ? '' : r.by === 'calendar' ? t('your {calendar} calendar', { calendar: r.value }) : r.by === 'outside' ? t('people outside your company') : t('{app} calls', { app: r.value }))
// The choice put to the server: kept as a rule with always ({ by, value }), the call's prompt put
// away with Not this one, and with start, started by the app on the computer (a phone's choice).
export const choose = (choice, { always = null, event = null, start = false } = {}) => api('/calls/choose', { method: 'POST', body: { choice, always, event: event ? { id: event.id, title: event.title, start: event.start, end: event.end, calendar: event.calendar || null, attendees: event.attendees || [] } : null, start } })
// What a meeting a rule or a phone is starting records, said as it starts.
// The choice in the middle of a sentence: words of their own, as German keeps its nouns' capitals.
const choiceMid = (c) => (c === 'screen' ? t('notes, sound and screen') : t('notes and sound'))
export const startWords = (g) => (g.rule ? t('Starting {what}, as you chose for {rule}.', { what: choiceMid(g.choice), rule: ruleWords(g.rule) }) : t('Starting {what}, as chosen on your phone.', { what: choiceMid(g.choice) }))

// The choice: its three buttons and, where it can be kept, which calls it's for from now on.
// app, event: the call's (its calendar and people say what Always can be for). screen: whether the
// screen can be watched where it would record (hidden where it can't). onChoose(choice, always):
// always is { by, value } or null. busy: starting; the buttons wait. compact: the floating card's.
export function CallChoice({ app, event, screen = true, busy = false, onChoose, compact = false, keep = true }) {
  const opts = keep ? alwaysFor({ app, event }) : []
  const [k, setK] = useState('') // which of opts, by its index; '' just this call
  const always = k === '' ? null : opts[Number(k)] || null
  const label = (o) => (o.by === 'calendar' ? t('Always for the {calendar} calendar', { calendar: o.value }) : o.by === 'outside' ? t('Always with people outside your company') : t('Always for {app} calls', { app: o.value }))
  return (
    <div className={`cc-choice${compact ? ' compact' : ''}`} role="group" aria-label={t('What to capture')}>
      <div className="cc-choice-btns">
        <button type="button" className="btn small primary" data-choice="notes" disabled={busy} onClick={() => onChoose('notes', always)} title={t('Your mic and the call, transcribed as you go, with your notes.')}><Icon name="record" size={12} /> {busy === 'notes' ? t('Starting…') : t('Notes and sound')}</button>
        {screen && <button type="button" className="btn small" data-choice="screen" disabled={busy} onClick={() => onChoose('screen', always)} title={t('Your mic and the call, and the screen you pick: a picture is kept each time it changes.')}><Icon name="screen" size={12} /> {busy === 'screen' ? t('Starting…') : t('Notes, sound and screen')}</button>}
        <button type="button" className="btn small cc-skip" data-choice="skip" onClick={() => onChoose('skip', always)} title={t('Nothing is recorded for this call.')}>{t('Not this one')}</button>
      </div>
      {opts.length > 0 && (
        <select className="cc-always" value={k} onChange={(e) => setK(e.target.value)} aria-label={t('Remember this choice')} title={t('Remember this choice. Settings › Meetings lists what you keep.')}>
          <option value="">{t('Just this call')}</option>
          {opts.map((o, i) => <option key={`${o.by}:${o.value}`} value={String(i)}>{label(o)}</option>)}
        </select>
      )}
    </div>
  )
}

// A call a rule said Not this one for: said, quietly, with Take notes anyway, and × to put it away.
export function Skipped({ s, onTake, onClose, busy = false, className = '' }) {
  const what = s.browser ? t('A call in {app}', { app: s.app }) : t('{app} call', { app: s.app })
  return (
    <div className={`call-prompt cc-skipped ${className}`} role="status">
      <Icon name="meeting" size={15} />
      <span className="call-prompt-main"><b>{t('{what}: not taking notes', { what })}</b><small>{t('As you chose for {rule}. Settings › Meetings changes it.', { rule: ruleWords(s.rule) })}</small></span>
      {onTake && <button type="button" className="btn small" disabled={busy} onClick={onTake}><Icon name="record" size={12} /> {busy ? t('Starting…') : t('Take notes')}</button>}
      <button type="button" className="ghost-btn" onClick={onClose} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={13} /></button>
    </div>
  )
}

// What a recording captures, in words. screen: the screen watched ({ label, video }), picking: one
// being picked, call: the call's sound comes in (a call on this meeting), else your mic alone.
export function captureWords({ screen = null, picking = false, call = true }) {
  if (screen) return screen.video ? t('Your mic, the call and {name}, kept as a video too.', { name: screen.label }) : call ? t('Your mic, the call and {name}.', { name: screen.label }) : t('Your mic and {name}.', { name: screen.label })
  if (picking) return t('Picking the screen…')
  return call ? t('Your mic and the call.') : t('Your mic.')
}

// While a meeting records: what's captured, in words, where the card's buttons don't say it by
// themselves: which screen is watched, or a kept choice it started by. Nothing otherwise. (The
// buttons are the card's own: Watch a screen, Record screen and Capture. A two-way switch stood here
// from 3.29.0 to 3.31.0-beta.2, and read as a setting rather than as what to click.)
export function CaptureLine({ screen, call, rule = null, className = '' }) {
  if (!screen && !rule) return null
  // (A window's whole name can be three lines of the card: its start here, all of it on hover.)
  const say = (s) => `${captureWords({ screen: s, call })}${rule ? ` ${t('As you chose for {rule}.', { rule: ruleWords(rule) })}` : ''}`
  const name = screen?.label || ''
  return <p className={`cc-capture-words ${className}`} title={say(screen)}>{say(name.length > 40 ? { ...screen, label: `${name.slice(0, 38).trimEnd()}…` } : screen)}</p>
}
