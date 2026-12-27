// Usage that couldn't be read from your agents' logs, said the same way wherever it shows: the daily
// bars (Usage.jsx) and the history (UsageStats.jsx).
import { useState } from 'react'
import Icon from './Icon.jsx'
import { t, tx, locale } from '../i18n/index.js'

// The agents' logs couldn't be read just now (server/ccusage.js): said plainly, with Try again,
// and what happened behind Details, by its code. Never the command it ran or what it wrote.
const UNREAD = {
  usageNoStart: tx("ccusage, the program Bridge AI reads your agents' logs with, couldn't start on this computer."),
  usageSlow: tx("Reading your agents' logs took more than 2 minutes, so ccusage was stopped."),
  usageStopped: tx("ccusage, the program Bridge AI reads your agents' logs with, stopped before it finished."),
  usageUnreadable: tx("What ccusage read from your agents' logs couldn't be understood."),
}
export const isUnread = (code) => !!UNREAD[code]
export function Unread({ error, code, onRetry }) {
  const [more, setMore] = useState(false)
  const [trying, setTrying] = useState(false)
  const why = UNREAD[code]
  const retry = () => { setTrying(true); Promise.resolve(onRetry()).finally(() => setTrying(false)) }
  return (
    <div className="us-unread">
      <p className="error-text" role="alert">
        {why ? t("Couldn't read your agents' usage just now.") : error}
        {why && <> <button type="button" className="link-btn" aria-expanded={more} onClick={() => setMore(!more)}>{t('Details')}</button></>}
      </p>
      {more && why && <p className="muted small">{t(why)}</p>}
      <button type="button" className="ghost-btn small" disabled={trying} onClick={retry}><Icon name="refresh" size={12} /> {trying ? t('Trying again…') : t('Try again')}</button>
    </div>
  )
}

// Read before, and not again just now: what's shown, from when.
export function Behind({ data, onRetry }) {
  if (!data?.behind) return null
  return <p className="muted small us-behind" role="status">{t("These are from {when}: your agents' logs couldn't be read again just now.", { when: new Date(data.fetchedAt).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) })} <button type="button" className="link-btn" onClick={onRetry}>{t('Try again')}</button></p>
}
