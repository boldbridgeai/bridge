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
// what's captured, with one control to change it (CaptureSwitch). Settings › Meetings lists the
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

// While a meeting records: what's captured in words, and one control to change it: Notes and sound,
// or Notes, sound and screen (the screen picked then, and watched; back to Notes and sound stops
// watching it, and what was kept stays). canScreen: the screen can be watched from here.
// onScreen(true or false). rule: the rule it started by, said once.
// quiet: its line of words only when it says more than the half chosen does (which screen, a kept
// choice, your mic alone), the whole of it on hover either way: the floating card, short of room.
// short: the screen's half named Screen (its whole name, Notes, sound and screen, said to a screen
// reader and on hover), so it shares a row with the card's chips.
export function CaptureSwitch({ screen, picking, call, canScreen, onScreen, rule = null, quiet = false, short = false, className = '' }) {
  const on = !!screen || !!picking
  const words = `${captureWords({ screen, picking, call })}${rule ? ` ${t('As you chose for {rule}.', { rule: ruleWords(rule) })}` : ''}`
  const say = !quiet || !canScreen || on || !!rule || !call
  return (
    <div className={`cc-capture${short ? ' short' : ''} ${className}`} data-state={screen ? 'screen' : picking ? 'picking' : 'notes'} title={say ? undefined : words}>
      {canScreen
        ? (
          <div className="cc-capture-seg" role="radiogroup" aria-label={t('What this meeting captures')}>
            <button type="button" role="radio" data-choice="notes" aria-checked={!on} className={!on ? 'on' : ''} onClick={() => on && onScreen(false)}><Icon name="meeting" size={11} /> {t('Notes and sound')}</button>
            <button type="button" role="radio" data-choice="screen" aria-checked={on} className={on ? 'on' : ''} onClick={() => !on && onScreen(true)} {...(short ? { 'aria-label': t('Notes, sound and screen'), title: t('Notes, sound and screen') } : {})}><Icon name="screen" size={11} /> {short ? t('Screen') : t('Notes, sound and screen')}</button>
          </div>
        )
        : <b className="cc-capture-name">{choiceName(on ? 'screen' : 'notes')}</b>}
      {say && <span className="cc-capture-words" title={words}>{words}</span>}
    </div>
  )
}
