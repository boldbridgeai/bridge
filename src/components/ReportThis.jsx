import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { api } from '../api.js'
import { t } from '../i18n/index.js'
import { plainError, isCause } from '../../shared/failures.js'
import './crashReport.css'

// An error people can act on, said in words (shared/failures.js: what reaches the window is never an
// exception's own words, a status or a stack), with Report this when it has a cause. error: an Error
// (its failure: the cause the server said) or text; cause: one known here instead.
export function Failure({ error, cause = null }) {
  if (!error) return null
  const c = cause || (typeof error === 'object' ? error.failure : null)
  return <>{plainError(error)}{isCause(c) && <> <ReportThis cause={c} /></>}</>
}

// Whether reports can go anywhere from here (a crash server, and no DO_NOT_TRACK): asked once a window.
let can = null
const canReport = () => (can ||= api('/crashes/sending').then((x) => !!x?.available, () => { can = null; return false }))

// Report this, beside an error: a small link. Clicked, what would go to Bold Bridge shows right there,
// all of it, as the server builds it (server/crashes.js problemReport: the cause, the version, the
// system and chip, and codes for each time it happened in the last ten minutes; never an error's own
// words, which can hold names, titles and what was said), with Send and Cancel. Nothing goes until Send, which sends exactly what's shown. It's the person's click, so it
// goes with usage stats off too (as Send to Bold Bridge on a crash); with nowhere to send it, or
// DO_NOT_TRACK, it isn't offered. Spans only, so it can sit inside the line of an error.
export default function ReportThis({ cause }) {
  const [ok, setOk] = useState(false)
  const [open, setOpen] = useState(false)
  const [p, setP] = useState(null) // { id, to, report } | { error }
  const [sent, setSent] = useState(null) // null | 'sending' | 'sent' | an error
  const box = useRef(null)
  useEffect(() => { if (isCause(cause) && import.meta.env.MODE !== 'demo') canReport().then(setOk) }, [cause])
  // (Opened at the foot of a dialog or a card that scrolls: brought into view, all of it, clear of a
  // footer that stays over it (crashReport.css scroll-margin), and again in its first moments, as
  // what's around it settles.)
  useEffect(() => {
    if (!open || !p) return
    const show = () => box.current?.scrollIntoView?.({ block: 'nearest' })
    const later = [0, 150, 450, 900].map((ms) => setTimeout(show, ms))
    return () => later.forEach(clearTimeout)
  }, [open, p])
  if (!isCause(cause) || !ok) return null
  const show = () => {
    setOpen(true)
    setP(null)
    setSent(null)
    api('/problems/preview', { method: 'POST', body: { cause } }).then((x) => setP(x?.available ? x : { error: t('Reports can\'t be sent from this computer.') }), (e) => setP({ error: e.message }))
  }
  const send = () => {
    setSent('sending')
    api('/problems/send', { method: 'POST', body: { id: p.id } }).then(() => setSent('sent'), (e) => setSent(e.message || t('Couldn\'t send it')))
  }
  if (!open) return <button type="button" className="link-btn small rt-open" onClick={show}><Icon name="flag" size={11} /> {t('Report this')}</button>
  return (
    <span className="rt" role="group" aria-label={t('Report this')} ref={box}>
      {sent === 'sent'
        ? <span className="rt-head rt-sent" role="status"><Icon name="check" size={12} /> {t('Sent to Bold Bridge. Thank you.')}</span>
        : <span className="rt-head">{p?.to ? t('This is everything that goes to Bold Bridge ({host}), and only when you click Send. The error\'s own words stay on this computer.', { host: p.to }) : t('Report this')}</span>}
      {!p ? <span className="rt-text rt-wait">{t('Getting it ready…')}</span>
        : p.error ? <span className="rt-text rt-bad" role="alert">{p.error}</span>
          : sent !== 'sent' && <span className="rt-text">{p.report.details}</span>}
      {sent && sent !== 'sent' && sent !== 'sending' && <span className="rt-bad" role="alert">{sent}</span>}
      <span className="rt-acts">
        <button type="button" className="ghost-btn small" onClick={() => setOpen(false)}>{sent === 'sent' ? t('Close') : t('Cancel')}</button>
        {p?.id && sent !== 'sent' && <button type="button" className="btn small primary rt-send" disabled={sent === 'sending'} onClick={send}><Icon name="send" size={12} /> {sent === 'sending' ? t('Sending…') : t('Send')}</button>}
      </span>
    </span>
  )
}
