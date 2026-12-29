import { useState } from 'react'
import './memory.css'
import Icon from '../Icon.jsx'
import { api, usePoll, refetch } from '../../api.js'
import { did } from '../../undo.js'
import { t } from '../../i18n/index.js'
import { SourceLink, NoteFields, useDone } from './notes.jsx'
import { openProjectMemory } from './open.js'

// Used N memories (BR-299): under an agent's or Chat's replies, a small line once the conversation
// used project memory, the notes Bridge AI put in its prompt (a helper's opening, a Chat's project
// memory) or the memory files the agent read (projmemory.js used). Opened: each note's title and
// source, and Wrong (change it, or drop it) and Past its date (out of what agents read now, with
// Undo). The same on a phone. Nothing shows while nothing was used.
// pane: the agent's pane; thread: a Chat's session, whose given notes it keeps beside its log.
export default function UsedMemories({ pane, thread = null }) {
  const q = thread ? `thread=${encodeURIComponent(thread)}` : `pane=${encodeURIComponent(pane)}`
  const path = `/memory/used?${q}`
  const { data, refresh } = usePoll(pane || thread ? path : null, 20_000, { quiet: 120_000 })
  const [open, setOpen] = useState(false)
  const [wrong, setWrong] = useState(null) // the note being put right
  const [err, setErr] = useState(null)
  const [bar, setDone] = useDone()
  const notes = (data?.notes || []).filter((n) => n.state === 'kept')
  if (!notes.length) return null
  const url = (n) => `/memory/notes/${encodeURIComponent(n.scope)}/${encodeURIComponent(n.id)}`
  const act = async (fn) => { setErr(null); try { await fn() } catch (e) { setErr(e.message) } finally { refresh(); refetch('/memory') } }
  const past = (n) => act(async () => {
    const r = await api(url(n), { method: 'PATCH', body: { past: true } })
    setDone({ text: t('"{title}" is past its date: agents won\'t be given it.', { title: n.title }), undo: () => act(() => api(url(n), { method: 'PATCH', body: { past: false, was: r?.was ?? null } })) })
  })
  const drop = (n) => act(async () => {
    await api(url(n), { method: 'DELETE' })
    setWrong(null)
    const text = t('Dropped "{title}".', { title: n.title })
    setDone({ text, undo: did({ text, back: t('{title} is back.', { title: n.title }), undo: async () => { setDone(null); try { await api(`${url(n)}?undo=1`, { method: 'DELETE' }) } finally { refresh(); refetch('/memory') } } }, { quiet: true }), ms: 15_000 })
  })
  return (
    <div className="mu-used">
      <button type="button" className="ghost-btn mu-line small" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icon name="book" size={12} /> {notes.length === 1 ? t('Used 1 memory') : t('Used {n} memories', { n: notes.length })}
        <Icon name="chevron" size={10} className={open ? 'rot90' : ''} />
      </button>
      {open && (
        <div className="mu-list">
          {err && <p className="error-text small" role="alert">{err}</p>}
          {bar}
          {notes.map((n) => (
            <div key={`${n.scope}/${n.id}`} className={`mu-note${n.past ? ' past' : ''}`} data-id={n.id}>
              {wrong === n.id ? <>
                <NoteFields n={n} saveLabel={t('Save')} onCancel={() => setWrong(null)} onSave={(f) => act(async () => { await api(url(n), { method: 'PATCH', body: f }); setWrong(null) })} />
                <button type="button" className="ghost-btn danger small mu-drop" onClick={() => drop(n)}><Icon name="trash" size={12} /> {t('Drop it instead')}</button>
              </> : <>
                <div className="mu-what">
                  <b>{n.title}</b>
                  <span className="muted small">
                    <SourceLink n={n} />
                    {n.scope?.startsWith('p.') && <> · <button type="button" className="link-btn" onClick={() => openProjectMemory(n.scope.slice(2))}>{t('In project memory')}</button></>}
                    {n.past && <> · {t('past its date')}</>}
                  </span>
                </div>
                {n.type !== 'notepad' && <span className="mu-acts">
                  <button type="button" className="ghost-btn small" onClick={() => setWrong(n.id)}>{t('Wrong')}</button>
                  {!n.past && <button type="button" className="ghost-btn small" onClick={() => past(n)}>{t('Past its date')}</button>}
                </span>}
              </>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
