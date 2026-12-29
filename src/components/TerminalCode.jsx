import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import { hostApi } from '../api.js'
import { onCodeAsked } from '../terminalcode.js'
import { t } from '../i18n/index.js'
import './aiconsent.css'

// Where Bridge AI runs with no app (npm start, Docker): the code it shows in its terminal, typed here
// for what only you may do, a bot's tokens, Create or a phone removed (src/terminalcode.js). Then what you
// pressed goes on by itself. (That computer's own, also while this page shows another.)
export default function TerminalCode() {
  const [ask, setAsk] = useState(null)
  const [code, setCode] = useState('')
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => onCodeAsked((a) => { setAsk(a); setCode(''); setErr(null) }), [])
  if (!ask) return null
  const no = () => ask.no(Object.assign(new Error(ask.say), { code: 'terminalCode' }))
  const go = async (e) => {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    try { ask.yes((await hostApi('/terminal-code', { method: 'POST', body: { code, ask: ask.id } })).pass) } catch (x) { setErr(x.message) }
    setBusy(false)
  }
  return (
    <form className="aic-line free" aria-label={t('The code in the terminal')} data-terminal-code onSubmit={go} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); no() } }}>
      <p className="aic-line-say"><Icon name="lock" size={14} /><span>{ask.say}</span></p>
      <input className="tc-code" value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoComplete="one-time-code" autoFocus maxLength={12} aria-label={t('The code in the terminal')} placeholder="XXXX XXXX" />
      {err && <p className="error-text small" role="alert">{err}</p>}
      <div className="aic-line-acts">
        <span className="aic-grow" />
        <button type="button" className="ghost-btn small aic-no" onClick={no}>{t('Not now')}</button>
        <button type="submit" className="btn small primary aic-yes" disabled={busy || code.replace(/[^a-z0-9]/gi, '').length < 8}>{t('Go on')}</button>
      </div>
    </form>
  )
}
