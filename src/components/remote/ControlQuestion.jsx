import { useState } from 'react'
import { t } from '../../i18n/index.js'
import { onThisComputer } from '../../api.js'
import { remoteDo } from './remote.js'
import './remote.css'

// "Allow your other devices to control this Mac?": asked once by the desktop app, when control from
// your devices was on before it kept that itself (desktop/main.js askControl, controlask.js). Answered
// at the Mac (in the app's own window: its own IPC, never a request a page could make elsewhere) or on
// a phone paired with it before it asked (through the relay, proven there: server control-answer). Turn
// It Off is what Return does. Until it's answered, control stays off; seeing the screen works.
// open: the computer's word that it's asking (GET /api/remote controlQuestion); base: its address
// here ('' or /m/<id>); name: its name; done: after an answer.
export default function ControlQuestion({ open, base = '', name, done, compact = false }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [answered, setAnswered] = useState(false)
  if (!open || answered) return null
  const app = onThisComputer() && !base ? window.bridgeApp?.remote : null
  const answer = async (on) => {
    setBusy(true)
    setErr(null)
    try {
      if (app?.controlAnswer) await app.controlAnswer(on)
      else await remoteDo(base, '/control-answer', { on })
      setAnswered(true)
      done?.(on)
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <section className={`rs-question${compact ? ' compact' : ''}`} data-setting="control-question" role="group" aria-label={t('Allow your other devices to control {name}?', { name })}>
      <b>{t('Allow your other devices to control {name}?', { name })}</b>
      <p>{t("Bridge AI keeps this setting itself now, and asks once: on {name}, or on a phone paired with it. Until it's answered, your devices can see this screen but can't click or type.", { name })}</p>
      <div className="rs-question-acts">
        {/* (Turn It Off first, and what Return does.) */}
        <button type="button" className="btn small primary" autoFocus disabled={busy} onClick={() => answer(false)}>{t('Turn It Off')}</button>
        <button type="button" className="btn small" disabled={busy} onClick={() => answer(true)}>{t('Allow Control')}</button>
      </div>
      {err && <p className="error-text small" role="alert">{err}</p>}
    </section>
  )
}
