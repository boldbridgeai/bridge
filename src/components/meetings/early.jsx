import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { api } from '../../api.js'
import { t } from '../../i18n/index.js'
import { TemplatePick } from './mynotes.jsx'
import './mynotes.css'

// Your notes on a calendar event, written before it starts (server/meetnotes.js early): kept by the
// event until it's recorded, then they're the notes the meeting opens with; one that's never recorded
// keeps them here. With a template (an outline to write under), or the one its name picks shown as a
// hint. Saved as you type, from a phone too. On the calendar's event panel and on Meetings' next
// meeting. onOpen(id): the meeting recorded from it.
const sent = (e) => ({ id: e.id, uid: e.uid, title: e.title, start: e.start, end: e.end, attendees: e.attendees, emails: e.emails })
export function EarlyNotes({ event, onOpen, heading = true, autoFocus = false }) {
  const [st, setSt] = useState(null) // what the server keeps for it
  const [text, setText] = useState(null)
  const [err, setErr] = useState(null)
  const [saving, setSaving] = useState(false)
  const known = useRef(null) // the notes as the server last had them
  const timer = useRef(null)
  const key = event ? `${event.uid || event.id}` : null
  useEffect(() => {
    if (!key) return
    let on = true
    setSt(null); setText(null); setErr(null); known.current = null
    api('/meetings/early', { method: 'POST', body: { event: sent(event) } }).then((r) => { if (!on) return; setSt(r); setText(r.notes); known.current = r.notes }, (e) => on && setErr(e.message))
    return () => { on = false; clearTimeout(timer.current) }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const put = async (body) => {
    setSaving(true)
    try {
      const r = await api('/meetings/early', { method: 'PUT', body: { event: sent(event), ...body } })
      setSt(r); known.current = r.notes
      setText((cur) => (body.text === undefined || cur === body.text ? r.notes : cur))
      setErr(null)
    } catch (e) { setErr(e.message) } finally { setSaving(false) }
  }
  const edit = (v) => {
    setText(v)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => put({ text: v, base: known.current }), 600)
  }
  if (!event) return null
  if (err && !st) return <div className="mn-early"><p className="error-text small">{err}</p></div>
  if (!st) return <div className="mn-early"><div className="skeleton-rows"><div /></div></div>
  return (
    <div className="mn-early" data-early={st.key}>
      <div className="mn-early-head">
        {heading && <h5><Icon name="edit" size={11} /> {t('Your Notes')}</h5>}
        <span className="mt-grow" />
        <TemplatePick value={st.template} suggested={st.suggested} onPick={(id) => put({ template: id })} />
      </div>
      <textarea value={text ?? ''} onChange={(e) => edit(e.target.value)} autoFocus={autoFocus} placeholder={t('Write before it starts: what you want to ask, cover or come away with. A word or two is enough.')} aria-label={t('Your notes for {title}', { title: event.title })} />
      <p className="muted small">
        {st.meeting ? <>{t('Recorded: these went into its notes.')} {onOpen && <button type="button" className="link-btn" onClick={() => onOpen(st.meeting)}>{t('Open the notes')}</button>}</>
          : saving ? t('Saving…') : t('Kept with this event. When it starts recording, they\'re the notes it opens with.')}
      </p>
      {err && <p className="error-text small" role="alert">{err}</p>}
    </div>
  )
}
