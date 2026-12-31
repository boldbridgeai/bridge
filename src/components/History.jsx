// History: every thread of yours, open or closed, on this computer and your linked ones, found by what
// it was about (src/finder.js, as ⌘K finds them: its name, where it was, or anything said in it).
// Nothing typed: the latest by date, each with its computer. A running agent opens where it is; a
// closed or old one resumes there with its full history (in its old space when that's still open).
// One closed before it got as far as a conversation has none to resume: its row says so, and it
// starts fresh under its name. With Scheduled Routines on, a second tab, Commands: what you asked in
// Bridge AI's boxes (CommandHistory.jsx).
import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import AgentMark from './settings/agentMark.jsx'
import CommandHistory from './CommandHistory.jsx'
import { FinderNotes, FoundWhy, Marked, placeOfThread } from './FoundThread.jsx'
import { carryDraft } from './Composer.jsx'
import { useFinder, openThread, forgetThread, askAt, cantResume } from '../finder.js'
import { undoable } from '../undoable.js'
import { locale, t } from '../i18n/index.js'
import { plainOf } from '../../shared/excerpt.js'

// The day a thread belongs under: Today, Yesterday, Earlier This Week, Last Week,
// Earlier This Month, then its month.
export function dayOf(at, now = Date.now()) {
  if (!at) return t('Earlier')
  const back = (n) => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - n); return d.getTime() }
  const mon = (new Date(now).getDay() + 6) % 7
  if (at >= back(0)) return t('Today')
  if (at >= back(1)) return t('Yesterday')
  if (at >= back(mon)) return t('Earlier This Week')
  if (at >= back(mon + 7)) return t('Last Week')
  const d = new Date(at)
  if (d.getMonth() === new Date(now).getMonth() && now - at < 40 * 86400000) return t('Earlier This Month')
  const month = d.toLocaleDateString(locale(), { month: 'long', ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) })
  return month[0].toUpperCase() + month.slice(1)
}

// inline: the body of a phone's History tab (App.jsx), with no close.
// onOpenOn(machine, paneId, …): opens an agent wherever it runs (App.jsx openOn).
export default function History({ onClose, onOpenOn, commands = false, inline = false }) {
  const [tab, setTab] = useState('conversations')
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const finder = useFinder(q, { recent: true, limit: 40 })
  const { results, term, many, asking } = finder
  useEffect(() => {
    if (inline) return undefined
    const k = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose, inline])

  // Resumed in a new pane: what was typed in its message box before it closed goes with it (the
  // server keeps the pane it closed in, oldPaneId, as drafts are kept by pane).
  const open = async (r) => {
    setBusy(r.key); setErr(null)
    try { await openThread(r, { openOn: onOpenOn, carry: carryDraft }); onClose() } catch (e) { setErr(e.message) } finally { setBusy(null) }
  }
  const nameOf = (r) => r.name || t('Conversation')
  const forget = async (r) => { const name = r.name || t('It'); try { await undoable(() => forgetThread(r), { text: t('Took {name} off the list.', { name }), back: t('{title} is back.', { title: name }), changed: () => finder.refresh(), ask: (path, body) => askAt(r.machine, path, body) }) } catch (e) { setErr(e.message) } }
  const row = (r) => (
    <div key={r.key} className="hist-item">
      <AgentMark kind={r.kind} size={18} />
      <div className="hist-body">
        <div className="hist-title">{r.why?.where === 'name' ? <Marked text={nameOf(r)} marks={r.why.marks} /> : nameOf(r)}</div>
        <div className="muted small hist-where">{r.why?.where === 'place' && <Icon name="folder" size={11} />} {placeOfThread(r, { many })}</div>
        {r.never ? <div className="hist-hit hist-never muted">{t('{name} never got as far as a conversation, so it starts fresh.', { name: nameOf(r) })}</div>
          : r.why && r.why.where !== 'name' && r.why.where !== 'place' ? <div className="hist-hit"><FoundWhy r={r} more /></div>
          : r.said ? <div className="hist-hit muted">{plainOf(r.said)}</div> : null}
        {r.cant && <div className="hist-hit hist-never muted">{cantResume(r)}</div>}
        {r.notSent > 0 && <div className="hist-hit hist-never muted">{r.notSent === 1 ? t('1 message was never sent. It\'s in the message box when you open this again.') : t('{n} messages were never sent. They\'re in the message box when you open this again.', { n: r.notSent })}</div>}
      </div>
      {r.paneId ? <button type="button" className="btn small" onClick={() => open(r)}>{t('Open')}</button>
        : !r.cant && <button type="button" className="btn small primary" onClick={() => open(r)} disabled={!!busy}>{busy === r.key ? (r.never ? t('Starting…') : t('Resuming…')) : r.never ? t('Start fresh') : t('Resume')}</button>}
      {!term && r.archiveId && !r.paneId && <button type="button" className="win-btn" onClick={() => forget(r)} title={t('Remove from this list (the conversation stays on disk)')} aria-label={t('Remove from list')}><Icon name="x" size={12} /></button>}
    </div>
  )
  // Nothing typed: under the day each was last used.
  const days = []
  if (!term) for (const r of results) { const day = dayOf(r.last); if (days.at(-1)?.day !== day) days.push({ day, rows: [] }); days.at(-1).rows.push(r) }

  const box = (
    <div className={`modal history${inline ? ' in-tab' : ''}`} role={inline ? undefined : 'dialog'} aria-label={inline ? undefined : t('History')}>
      <header className="modal-head">
        <Icon name="clock" size={16} />
        <h3>{t('History')}</h3>
        {!inline && <button type="button" className="win-btn" onClick={onClose} aria-label={t('Close')}><Icon name="x" size={14} /></button>}
      </header>
      {commands && (
        <nav className="hist-tabs" role="tablist" aria-label={t('History')}>
          <button type="button" role="tab" aria-selected={tab === 'conversations'} className={tab === 'conversations' ? 'on' : ''} onClick={() => setTab('conversations')}><Icon name="chat" size={13} /> {t('Conversations')}</button>
          <button type="button" role="tab" aria-selected={tab === 'commands'} className={tab === 'commands' ? 'on' : ''} onClick={() => setTab('commands')}><Icon name="command" size={13} /> {t('Commands')}</button>
        </nav>
      )}
      {commands && tab === 'commands' ? <CommandHistory onClose={onClose} onSettings={() => { onClose(); window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'commands' } })) }} /> : <>
      <div className="hist-search">
        <Icon name="search" size={14} />
        <input autoFocus={!inline} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('What was it about?')} aria-label={t('Search conversations')} spellCheck="false" autoCapitalize="off" autoCorrect="off" />
        {q && <button type="button" className="win-btn" onClick={() => setQ('')} aria-label={t('Clear')}><Icon name="x" size={12} /></button>}
      </div>
      {err && <p className="error-text small">{err}</p>}
      <div className="hist-list" onPointerMove={finder.hold} onScroll={(e) => { if (e.currentTarget.scrollTop > 0) finder.hold() }}>
        {term ? <p className="muted small hist-sub">{results.length ? (results.length === 1 ? t('1 thread') : t('{n} threads', { n: results.length })) : asking.length ? t('Looking…') : t('Nothing mentions “{q}”.', { q: term })}</p>
          : term == null ? <p className="muted small hist-sub">{t('Type a little more to search.')}</p>
          : !results.length && <p className="muted small hist-sub">{asking.length ? t('Loading…') : t('Your threads show up here, open and closed, to come back to later.')}</p>}
        {term ? results.map(row) : days.map((d, i) => <section key={`${d.day}-${i}`} className="hist-day" aria-label={d.day}><h4>{d.day}</h4>{d.rows.map(row)}</section>)}
        {term != null && <FinderNotes finder={finder} />}
      </div>
      </>}
    </div>
  )
  return inline ? box : <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>{box}</div>
}
