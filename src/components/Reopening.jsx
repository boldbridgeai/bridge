// An agent (or terminal) of yours that Bridge AI is still opening again after it restarted, or that
// it couldn't (runtime/builtin.js: reopening, cantReopen). Its tab, its place in the sidebar and what
// you'd begun writing stay as they were meanwhile; this says which it is, in one line, with a way on.
import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import { api } from '../api.js'
import { t } from '../i18n/index.js'

export const isAway = (a) => !!(a?.reopening || a?.cantReopen)
// In place of its status, wherever that's said in words (null: it's neither).
export const awayWord = (a) => (a?.cantReopen ? t('Couldn\'t be reopened') : a?.reopening ? t('Reopening…') : a?.signIn ? (a.signIn.out ? t('Signed out of {name}', { name: a.signIn.label }) : t('Sign in to {name}', { name: a.signIn.label })) : null)

const LONG_MS = 20000

export default function AwayNote({ pane, tabId, name, shell = false, canClose = true }) {
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [long, setLong] = useState(false)
  const failed = !!pane.cantReopen
  useEffect(() => { setLong(false); if (failed) return undefined; const tm = setTimeout(() => setLong(true), LONG_MS); return () => clearTimeout(tm) }, [pane.paneId, failed])
  const go = (what, path) => async () => {
    setBusy(what); setError(null)
    try { await api(path, { method: 'POST', body: {} }) } catch (e) { setError(e.message) }
    setBusy(null)
  }
  const close = canClose && tabId && <button type="button" className="btn small" onClick={go('close', `/tabs/${encodeURIComponent(tabId)}/close`)} disabled={!!busy}>{t('Close')}</button>
  if (failed) {
    return (
      <div className="chat-term-note away-note problem" role="status">
        <Icon name="alert" size={13} />
        <span>{error || t('{name} couldn\'t be reopened after Bridge AI restarted. {why}', { name, why: pane.cantReopen })}</span>
        <button type="button" className="btn small primary" onClick={go('again', `/agents/${encodeURIComponent(pane.paneId)}/restart`)} disabled={!!busy}>{busy === 'again' ? t('Trying…') : t('Try Again')}</button>
        {close}
      </div>
    )
  }
  return (
    <div className="chat-term-note away-note" role="status">
      <Icon name="refresh" size={13} className="spin" />
      <span>{error || (long ? t('Still reopening {name}. If your computer is asking whether Bridge AI may use its folder, answer that first.', { name })
        : shell ? t('Reopening {name}…', { name }) : t('Reopening {name}. What you send goes in once it\'s back.', { name }))}</span>
      {long && close}
    </div>
  )
}
