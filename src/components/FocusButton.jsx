import { useState } from 'react'
import Icon from './Icon.jsx'
import { useFocus, focusWords } from '../focusmode.js'
import { t } from '../i18n/index.js'
import './focus.css'

// Focus's switch (src/focusmode.js), one tap: in the top bar, on a computer (while pinned, as it is
// unless taken off in Status; always while Focus is on, which it then says in words) and on a phone;
// as a row of the Status menu (row); or as Home's line while it's on (line). Nothing where the
// computer is from before Focus (known): it couldn't keep it.
// via: where it is, counted when it's switched.
export default function FocusButton({ row = false, line = false, size = 15, via = 'top', phone = false }) {
  const focus = useFocus()
  const [err, setErr] = useState(null)
  if (!focus.known) return null
  const { on } = focus
  const words = focusWords(on)
  const flip = async () => {
    setErr(null)
    try { await focus.set(!on, via) } catch (e) { setErr(e.message || t("Couldn't change Focus")) }
  }
  if (line) return (
    <div className="focus-line" role="note">
      <Icon name="focus" size={14} />
      <span className="focus-line-text">{t('Focus is on: Home shows what needs you and a meeting that\'s on now. Everything else is here when you turn it off.')}</span>
      <button type="button" className="btn small" onClick={flip}>{t('Turn Off Focus')}</button>
      {err && <span className="focus-err" role="alert">{err}</span>}
    </div>
  )
  if (row) return (
    <button type="button" className="status-row focus-row" onClick={flip} role="switch" aria-checked={on} title={words.title}>
      <Icon name="focus" size={14} /><span className="status-row-text">{t('Focus')}{on && <small>{t('Only what needs you')}</small>}</span><span className="status-switch" aria-hidden="true" />
    </button>
  )
  // On: says so, in words on a computer (an icon alone wouldn't say why the bar is quiet).
  if (on && !phone) return (
    <button type="button" className="top-chip focus-chip on" onClick={flip} aria-pressed="true" aria-label={words.label} title={err || words.title}>
      <Icon name="focus" size={14} /><span className="focus-word">{t('Focus')}</span>
    </button>
  )
  return (
    <button type="button" className={`win-btn focus-btn${on ? ' on' : ''}`} onClick={flip} aria-pressed={on} aria-label={words.label} title={err || words.title}>
      <Icon name="focus" size={size} />
    </button>
  )
}
