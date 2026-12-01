import { useEffect, useMemo, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, usePoll, refetch } from '../../api.js'
import { t, tx, locale } from '../../i18n/index.js'
import { Dialog } from './tools.jsx'
import './meetings.css'
import './mynotes.css'

// Your notes, the parts of Granola that were left (server/meetnotes.js): your own templates, picked
// for a meeting or by its calendar title (TemplatePick, and Templates to change them); your notes
// filled in once the meeting's notes are written, each line as you typed it with what the meeting
// said about it under it, set apart and marked as AI Assist's, with the time it was said
// (FilledNotes); and History, the notes, summary and filled-in notes as they were before each
// change, to put back (HistoryDialog).

const clock = (s) => { const x = Math.max(0, Math.round(s)); const h = Math.floor(x / 3600); const m = Math.floor((x % 3600) / 60); const ss = String(x % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}` }
export const useTemplates = () => usePoll('/meetings/templates', 5 * 60 * 1000)
// The ones you start with, by their names in your language while they're as they came (server
// meetnotes.js STARTERS: your own, once seeded, so a name you gave one is shown as you wrote it).
const STARTERS = { 'one-on-one': ['One-on-one', tx('One-on-one')], standup: ['Standup', tx('Standup')], interview: ['Interview', tx('Interview')], 'sales-call': ['Sales call', tx('Sales call')] }
export const templateName = (x) => (STARTERS[x?.id] && STARTERS[x.id][0] === x.name ? t(STARTERS[x.id][1]) : x?.name || '')

// ---------- Templates ----------
// Picked for a meeting or a calendar event's notes: none, one of yours, or Templates… to change them.
// suggested: the one its name would pick (shown as a hint while none is picked).
export function TemplatePick({ value, suggested = null, onPick, disabled = false, className = '' }) {
  const { data } = useTemplates()
  const [editing, setEditing] = useState(false)
  const list = data?.templates || []
  const pick = (v) => { if (v === ':edit') { setEditing(true); return } onPick(v || null) }
  return (
    <>
      <label className={`mt-tool mn-tpl ${className}`} title={t('An outline your notes start with, and what the summary looks for')}>
        <small>{t('Template')}</small>
        <select value={value?.id || ''} onChange={(e) => pick(e.target.value)} disabled={disabled} aria-label={t('Template')}>
          <option value="">{suggested ? t('No template ({name} fits its name)', { name: templateName(suggested) }) : t('No template')}</option>
          {list.map((x) => <option key={x.id} value={x.id}>{templateName(x)}</option>)}
          {value && !list.some((x) => x.id === value.id) && <option value={value.id}>{templateName(value)}</option>}
          <option value=":edit">{t('Edit templates…')}</option>
        </select>
      </label>
      {editing && <TemplatesDialog onClose={() => setEditing(false)} />}
    </>
  )
}

// Your templates, each with its name, the words in a calendar title that pick it by itself, the
// outline your notes start with and what the summary looks for. Saved as a whole.
const blank = () => ({ id: null, name: '', match: '', outline: '## Agenda\n\n## Notes\n\n## Next steps\n', ask: '' })
export function TemplatesDialog({ onClose }) {
  const { data, refresh } = useTemplates()
  const [list, setList] = useState(null)
  const [at, setAt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [saved, setSaved] = useState(false)
  useEffect(() => { if (data?.templates && !list) setList(data.templates.map((x) => ({ ...x }))) }, [data, list])
  if (!list) return <Dialog title={t('Your Templates')} onClose={onClose}><p className="muted small">{t('Loading…')}</p></Dialog>
  const cur = list[at] || null
  const set = (patch) => { setSaved(false); setList(list.map((x, i) => (i === at ? { ...x, ...patch } : x))) }
  const add = () => { setSaved(false); setList([...list, blank()]); setAt(list.length) }
  const remove = () => { setSaved(false); const next = list.filter((_, i) => i !== at); setList(next); setAt(Math.max(0, at - 1)) }
  const save = async () => {
    setBusy(true); setErr(null)
    try {
      const r = await api('/meetings/templates', { method: 'PUT', body: { templates: list } })
      setList(r.templates.map((x) => ({ ...x })))
      setSaved(true)
      refresh(); refetch('/meetings/templates')
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <Dialog title={t('Your Templates')} onClose={onClose}>
      <div className="mn-tpls">
        <p className="muted small">{t('A template gives your notes an outline to write under, and tells the summary what to look for. One picks itself for a meeting whose calendar title has its words.')}</p>
        <div className="mn-tpl-list" role="tablist" aria-label={t('Your Templates')}>
          {list.map((x, i) => <button key={x.id || `new-${i}`} type="button" role="tab" aria-selected={i === at} className={i === at ? 'on' : ''} onClick={() => setAt(i)}>{templateName(x) || t('New template')}</button>)}
          <button type="button" className="ghost-btn" onClick={add}><Icon name="plus" size={12} /> {t('New template')}</button>
        </div>
        {cur ? (
          <div className="mn-tpl-edit">
            <label><span>{t('Name')}</span><input value={cur.name} onChange={(e) => set({ name: e.target.value })} maxLength={80} aria-label={t('Name')} placeholder={t('Customer call')} /></label>
            <label><span>{t('Picked by itself for meetings called')}</span><input value={cur.match} onChange={(e) => set({ match: e.target.value })} maxLength={300} aria-label={t('Picked by itself for meetings called')} placeholder={t('demo, renewal, discovery')} /></label>
            <label><span>{t('Your notes start with')}</span><textarea value={cur.outline} onChange={(e) => set({ outline: e.target.value })} rows={6} aria-label={t('Your notes start with')} /></label>
            <label><span>{t('What the summary looks for')}</span><textarea value={cur.ask} onChange={(e) => set({ ask: e.target.value })} rows={3} aria-label={t('What the summary looks for')} placeholder={t('Their goals, what is in the way, who decides and the next steps.')} /></label>
            <div className="mn-tpl-acts"><button type="button" className="ghost-btn" onClick={remove}><Icon name="trash" size={12} /> {t('Delete this template')}</button></div>
          </div>
        ) : <p className="muted small">{t('No templates. New template makes one.')}</p>}
        {err && <p className="error-text small" role="alert">{err}</p>}
        {saved && <p className="muted small" role="status">{t('Saved.')}</p>}
        <div className="mt-dialog-acts">
          <button type="button" className="ghost-btn" onClick={onClose}>{t('Close')}</button>
          <button type="button" className="btn small primary" disabled={busy} onClick={save}>{busy ? t('Saving…') : t('Save')}</button>
        </div>
      </div>
    </Dialog>
  )
}

// ---------- Your notes, filled in ----------
// Each line as you typed it, and under it what the meeting said about it, set apart, with the time it
// was said (onTime: plays the meeting's video from there, when it has one). A template's heading with
// nothing typed under it is filled in too.
const bulletOf = (s) => /^\s*[-*]\s+/.test(s)
const plainOf = (s) => String(s || '').replace(/^\s*#{1,6}\s*/, '').replace(/^\s*[-*]\s+/, '')
export function FilledNotes({ f, onTime }) {
  const lines = f?.lines || []
  return (
    <div className="mn-filled" aria-label={t('Your notes, filled in')}>
      {lines.map((l, i) => (l.blank ? <div key={i} className="mn-gap" aria-hidden="true" /> : l.pic ? null : (
        <div key={i} className={`mn-line${l.head ? ' head' : ''}${bulletOf(l.text) ? ' bullet' : ''}`}>
          <div className="mn-mine">{plainOf(l.text)}</div>
          {l.add?.length > 0 && (
            <ul className="mn-fill" aria-label={t('Filled in by AI Assist')}>
              {l.add.map((a, j) => (
                <li key={j}>
                  <span>{a.text}</span>
                  {a.t != null && (onTime
                    ? <button type="button" className="mn-t" onClick={() => onTime(a.t)} title={t('Play the video from {time}', { time: clock(a.t) })}>{clock(a.t)}</button>
                    : <span className="mn-t">{clock(a.t)}</span>)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )))}
      <p className="mn-legend small"><span><i className="sw-mine" aria-hidden="true" />{t('What you typed')}</span><span><i className="sw-fill" aria-hidden="true" /><Icon name="wand" size={11} className="mn-wand" /> {t('Filled in from the transcript by AI Assist')}</span></p>
    </div>
  )
}
// How filling them in went, over them: being filled in, out of date, couldn't be, read in part.
export function FilledState({ f, modelName, onFill, busy }) {
  if (!f) return null
  if (f.working || busy) return <p className="mt-working muted small"><span className="aa-spin" /> {t('Filling in your notes from the transcript…')}</p>
  if (f.error && (!f.at || Date.parse(f.errorAt || 0) > Date.parse(f.at))) {
    return <p className="mt-stale small" role="status"><Icon name="alert" size={12} /> <span>{t("Your notes couldn't be filled in: {error}", { error: f.error })}</span> <button type="button" className="link-btn" onClick={onFill}>{t('Try again')}</button></p>
  }
  return (
    <>
      {f.stale && <p className="mt-stale small" role="status"><Icon name="alert" size={12} /> <span>{t('You changed your notes since they were filled in.')}</span> <button type="button" className="link-btn" onClick={onFill}>{t('Fill in again')}</button></p>}
      {f.cut && <p className="muted small">{t('The meeting is longer than {model} reads at once, so only its first part filled your notes in.', { model: modelName(f.model) })}</p>}
    </>
  )
}

// ---------- History ----------
const WHAT = { notes: tx('Your notes'), summary: tx('Summary'), filled: tx('Your notes, filled in') }
const WHY = { changed: tx('Before you changed them'), 'written again': tx('Before it was written again'), 'filled in again': tx('Before they were filled in again'), 'before putting back an older one': tx('Before an older one was put back') }
const when = (iso) => new Date(iso).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
// The versions kept, newest first; one opened shows what it said, and Put this back.
export function HistoryDialog({ id, onClose, onRestored }) {
  const [list, setList] = useState(null)
  const [open, setOpen] = useState(null) // a version, whole
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  useEffect(() => { api(`/meetings/${encodeURIComponent(id)}/versions`).then((r) => setList(r.versions || []), (e) => { setList([]); setErr(e.message) }) }, [id])
  const show = async (v) => { setErr(null); try { setOpen(await api(`/meetings/${encodeURIComponent(id)}/versions/${encodeURIComponent(v.id)}`)) } catch (e) { setErr(e.message) } }
  const put = async () => {
    setBusy(true); setErr(null)
    try { const r = await api(`/meetings/${encodeURIComponent(id)}/versions/${encodeURIComponent(open.id)}/restore`, { method: 'POST' }); onRestored?.(r.what); onClose() } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const groups = useMemo(() => (list || []).reduce((m, v) => { (m[v.what] ||= []).push(v); return m }, {}), [list])
  return (
    <Dialog title={t('History')} onClose={onClose}>
      <div className="mn-history">
        {!list && <p className="muted small">{t('Loading…')}</p>}
        {list && !list.length && !err && <p className="muted small">{t('No earlier versions yet. Your notes are kept as they were before you change them, and the summary before it is written again.')}</p>}
        {open ? (
          <div className="mn-version">
            <p className="small"><b>{t(WHAT[open.what] || open.what)}</b> · <span className="muted">{when(open.at)}{open.why && WHY[open.why] ? ` · ${t(WHY[open.why])}` : ''}</span></p>
            <pre className="mn-version-text">{open.text}</pre>
            <div className="mt-dialog-acts">
              <button type="button" className="ghost-btn" onClick={() => setOpen(null)}>{t('Back')}</button>
              <button type="button" className="btn small primary" disabled={busy} onClick={put}><Icon name="undo" size={12} /> {busy ? t('Putting it back…') : t('Put this back')}</button>
            </div>
            <p className="muted small">{t('What is there now is kept in History first.')}</p>
          </div>
        ) : Object.entries(groups).map(([what, vs]) => (
          <section key={what} className="mn-history-group">
            <b className="small">{t(WHAT[what] || what)}</b>
            <ul>{vs.map((v) => <li key={v.id}><button type="button" className="mn-history-row" onClick={() => show(v)}><span>{when(v.at)}</span><span className="muted small">{v.why && WHY[v.why] ? t(WHY[v.why]) : ''}{v.words ? ` · ${v.words === 1 ? t('{n} word', { n: v.words }) : t('{n} words', { n: v.words })}` : ''}</span></button></li>)}</ul>
          </section>
        ))}
        {err && <p className="error-text small" role="alert">{err}</p>}
      </div>
    </Dialog>
  )
}
