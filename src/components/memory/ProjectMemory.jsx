import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, usePoll, refetch } from '../../api.js'
import { did } from '../../undo.js'
import { t } from '../../i18n/index.js'
import Harness from './Harness.jsx'
import ObsidianSkills from './ObsidianSkills.jsx'
import { TYPES, TYPE, whoBesides, ownerLine, shortPath, flagWords, dayOf, SourceLink, NoteFields, MoreMenu, useDone } from './notes.jsx'

// A project's memory (BR-299; read-only on a phone, BR-301): its kept notes by kind (Rules, Open
// Items, Decisions, Facts, People, References), each with its source to open, who it came from and
// when; your Notepad at the end, edited in place; Add a note (yours, kept at once); each note's ⋯:
// Edit, Past its date and Drop (to the trash, with Undo). What's waiting for it, one tap from To
// Keep. A project with no folder (one your meetings talk about) can be linked to one, on this
// computer. Its MEMORY.md changed by hand is said once; notes that couldn't be read are said.
// keep: 'computer' (all of it), 'phone' (to read), or null (a browser tab: to read, saying where to
// change it). note: a note's id to go to and mark once it's shown (Insights' Kept in
// Memory). add: a kind of note to begin at once (Insights' Give It a Rule).
export default function ProjectMemory({ id, note = null, add = null, keep, onToKeep }) {
  const path = `/memory/projects/${encodeURIComponent(id)}`
  const { data, error, refresh } = usePoll(path, 60_000)
  const [err, setErr] = useState(null)
  const [bar, setDone] = useDone()
  const [adding, setAdding] = useState(!!add)
  useEffect(() => { if (add) setAdding(true) }, [add])
  const [linking, setLinking] = useState(false)
  const [tidy, setTidy] = useState(null) // the last Tidy now, said
  const edit = keep === 'computer'
  const after = () => { refresh(); refetch('/memory'); refetch('/memory/projects') }
  const act = async (fn) => { setErr(null); try { return await fn() } catch (e) { setErr(e.message); return null } finally { after() } }
  const scope = `p.${id}`
  const view = useRef(null)
  const [lit, setLit] = useState(note)
  useEffect(() => { setLit(note) }, [note])
  const noteUrl = (n) => `/memory/notes/${encodeURIComponent(scope)}/${encodeURIComponent(n.id)}`
  const ops = {
    save: (n, fields) => act(() => api(noteUrl(n), { method: 'PATCH', body: fields })),
    past: (n) => act(async () => {
      const r = await api(noteUrl(n), { method: 'PATCH', body: { past: true } })
      setDone({ text: t('"{title}" is past its date: out of what agents read.', { title: n.title }), undo: () => act(() => api(noteUrl(n), { method: 'PATCH', body: { past: false, was: r?.was ?? null } })) })
    }),
    drop: (n) => act(async () => {
      await api(noteUrl(n), { method: 'DELETE' })
      const text = t('Dropped "{title}".', { title: n.title })
      setDone({ text, undo: did({ text, back: t('{title} is back.', { title: n.title }), undo: async () => { setDone(null); try { await api(`${noteUrl(n)}?undo=1`, { method: 'DELETE' }) } finally { after() } } }, { quiet: true }), ms: 15_000 })
    }),
  }
  const p = data?.project
  const notes = data?.notes || {}
  const all = TYPES.flatMap(([k]) => notes[k] || [])
  const live = (n) => !n.replaced_by && !n.retired
  const old = all.filter((n) => !live(n))
  const told = typeof data?.told === 'string' ? data.told : data?.told?.line || null
  // MEMORY.md changed by hand: said once for that change.
  const handKey = data?.handEdited ? `cc-mem-hand-${id}-${data.handEdited}` : null
  const [handSeen, setHandSeen] = useState(false)
  useEffect(() => { try { setHandSeen(!!handKey && localStorage.getItem(handKey) === '1') } catch { setHandSeen(false) } }, [handKey])
  // The note asked for: brought into view and marked a moment, once its notes are in.
  useEffect(() => {
    if (!lit || !data) return
    const el = view.current?.querySelector(`[data-id="${CSS.escape(lit)}"]`)
    setLit(null)
    if (!el) return
    el.scrollIntoView({ block: 'center' })
    el.classList.add('lit')
    setTimeout(() => el.classList.remove('lit'), 2400)
  }, [lit, data])
  const tidyNow = () => act(async () => {
    setTidy({ busy: true })
    const r = await api('/memory/tidy/run', { method: 'POST', body: { scope } })
    const l = r?.last || {}
    setTidy({ text: l.why || l.result || t('Tidied: nothing to propose.') })
  }).finally(() => setTidy((x) => (x?.busy ? null : x)))
  return (
    <section className="mp-view" ref={view} data-project={id} aria-label={p ? t('{name}\'s memory', { name: p.name }) : t('Project Memory')}>
      <div className="mp-head">
        <h2><Icon name="shapes" size={16} /> {p?.name || t('Project Memory')}</h2>
        {edit && p && (
          <span className="mp-head-acts">
            <button type="button" className="btn small" onClick={() => setAdding((v) => !v)} aria-expanded={adding}><Icon name="plus" size={12} /> {t('Add a note')}</button>
            <MoreMenu label={t('{name} actions', { name: p.name })} items={[
              { label: t('Tidy now'), icon: 'sparkle', run: tidyNow },
              !p.folder && { label: t('Link a folder'), icon: 'folder', run: () => setLinking(true) },
            ]} />
          </span>
        )}
      </div>
      {p && (
        <p className="muted small mp-where">
          {p.folder ? <><Icon name="folder" size={12} /> <span className="mp-path" title={p.path}>{shortPath(p.path)}</span></> : t('No folder: a project your meetings talk about.')}
          {data.waiting > 0 && <> · <button type="button" className="link-btn" onClick={() => onToKeep?.(scope)}>{data.waiting === 1 ? t('1 to keep') : t('{n} to keep', { n: data.waiting })}</button></>}
        </p>
      )}
      {told && <p className="muted small mp-told">{told}</p>}
      {!keep && p && <p className="mm-note muted small" role="status"><Icon name="lock" size={13} /> {t('Change these in Bridge AI\'s own window on this computer. Here you can read them.')}</p>}
      {err && <p className="error-text small" role="alert">{err}</p>}
      {bar}
      {tidy?.busy && <p className="muted small" role="status">{t('Tidying…')}</p>}
      {tidy?.text && <p className="mm-note muted small" role="status"><Icon name="sparkle" size={13} /> {tidy.text}</p>}
      {handKey && !handSeen && (
        <p className="mm-note muted small mp-hand" role="status"><Icon name="info" size={13} />
          <span>{t('MEMORY.md was changed outside Bridge AI and written again; change a note instead.')}</span>
          <button type="button" className="link-btn" onClick={() => { try { localStorage.setItem(handKey, '1') } catch { /* no storage */ } setHandSeen(true) }}>{t('OK')}</button>
        </p>
      )}
      {(data?.problems || []).map((x) => <p key={`${x.at}${x.what}`} className="mm-note muted small" role="alert"><Icon name="alert" size={13} /> {x.what}</p>)}
      {linking && edit && <LinkFolder id={id} onDone={() => { setLinking(false); after() }} onCancel={() => setLinking(false)} />}
      {adding && edit && <AddNote id={id} type={add || 'decision'} onDone={(n) => { setAdding(false); after(); if (n) setDone({ text: t('Kept: {title}', { title: n.title }) }) }} onCancel={() => setAdding(false)} />}
      {error && !data && <p className="mm-note muted small" role="alert"><Icon name="alert" size={13} /> {t('This project\'s memory can\'t be shown right now ({error}).', { error })}</p>}
      {!data && !error && <div className="skeleton-rows"><div /><div /><div /></div>}
      {data && !all.length && !data.notepad && <p className="muted mp-none">{edit ? t('Nothing kept here yet. Keep what\'s proposed to it in To Keep, or add a note.') : t('Nothing kept here yet.')}</p>}
      {TYPES.map(([k, , many]) => {
        const list = (notes[k] || []).filter(live)
        if (!list.length) return null
        return (
          <div key={k} className="mp-type" data-type={k}>
            <h3>{t(many)}<span className="muted num">{list.length}</span></h3>
            {list.map((n) => <Note key={n.id} n={n} project={p} edit={edit} ops={ops} />)}
          </div>
        )
      })}
      {data && (data.notepad || edit) && <Notepad id={id} note={data.notepad} edit={edit} onSaved={after} />}
      {old.length > 0 && <PastAndReplaced list={old} project={p} openAt={old.some((n) => n.id === note)} />}
      {/* What your agents already keep for it, and Obsidian's skills for them (lane B's): on this computer. */}
      {edit && p?.folder && <Harness pid={id} />}
      {edit && <ObsidianSkills />}
    </section>
  )
}

// One kept note: kind (in its section), title, what it says, the quote folded, its source, who and
// when; who and by when for a decision or an open item; past its date, said.
function Note({ n, project, edit, ops }) {
  const [editing, setEditing] = useState(false)
  const [quote, setQuote] = useState(false)
  const flags = flagWords(n.flags)
  if (editing) {
    return (
      <div className="mp-note editing" data-id={n.id}>
        <NoteFields n={n} saveLabel={t('Save')} onCancel={() => setEditing(false)} onSave={async (f) => { await ops.save(n, f); setEditing(false) }} />
      </div>
    )
  }
  return (
    <article className={`mp-note${n.past ? ' past' : ''}`} data-id={n.id} aria-label={n.title}>
      <div className="mp-note-line">
        <h4>{n.title}</h4>
        {n.past && <span className="mm-kind mp-past">{t('past its date')}</span>}
        {edit && <MoreMenu label={t('{name} actions', { name: n.title })} items={[
          { label: t('Edit'), icon: 'edit', run: () => setEditing(true) },
          !n.past && { label: t('Past its date'), icon: 'clock', run: () => ops.past(n) },
          { label: t('Drop'), icon: 'trash', danger: true, run: () => ops.drop(n) },
        ]} />}
      </div>
      {n.body && n.body !== n.title && <p className="mp-body">{n.body}</p>}
      {(n.owner || n.due) && <p className="small mp-owner">{ownerLine(n)}</p>}
      {n.quote && (
        <div className="mk-quote">
          <button type="button" className="link-btn small" aria-expanded={quote} onClick={() => setQuote((v) => !v)}><Icon name="quote" size={11} /> {quote ? t('Hide what was said') : t('What was said')}</button>
          {quote && <blockquote>“{n.quote}”{n.quote_from ? <span className="muted"> ({n.quote_from})</span> : null}</blockquote>}
        </div>
      )}
      <p className="muted small mp-meta"><SourceLink n={n} project={project} />{whoBesides(n) && ` · ${whoBesides(n)}`} · {dayOf(n.created)}{n.edited === 'you' && n.by !== 'you' ? ` · ${t('edited by you')}` : ''}</p>
      {flags.map((f) => <p key={f} className="mk-flag small" role="note"><Icon name="alert" size={12} /> {f}</p>)}
    </article>
  )
}

// Your notepad: one per project, yours, read by agents with the rest. Edited in place, saved as you
// leave it (and with Save).
function Notepad({ id, note, edit, onSaved }) {
  const [text, setText] = useState(note?.body || '')
  const [err, setErr] = useState(null)
  const [saved, setSaved] = useState(null)
  useEffect(() => { setText(note?.body || '') }, [note?.modified]) // eslint-disable-line react-hooks/exhaustive-deps
  const changed = text !== (note?.body || '')
  const save = async () => {
    if (!changed) return
    setErr(null)
    try { await api(`/memory/projects/${encodeURIComponent(id)}/notes`, { method: 'POST', body: { notepad: text } }); setSaved(Date.now()); onSaved() } catch (e) { setErr(e.message) }
  }
  return (
    <div className="mp-type mp-notepad">
      <h3>{t('Notepad')}</h3>
      {edit ? <>
        <textarea value={text} onChange={(e) => setText(e.target.value)} onBlur={save} rows={5} maxLength={8000} aria-label={t('Notepad')} placeholder={t('Anything your agents should know about this project, in your words.')} />
        <div className="mm-acts">
          <button type="button" className="btn small" disabled={!changed} onClick={save}>{t('Save')}</button>
          {saved && !changed && <span className="muted small">{t('Saved. Your agents read it with the rest.')}</span>}
        </div>
      </> : <p className="mp-body mp-notepad-text">{note?.body}</p>}
      {err && <p className="error-text small" role="alert">{err}</p>}
    </div>
  )
}

// A note of yours, kept at once.
function AddNote({ id, type, onDone, onCancel }) {
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  return (
    <div className="mm-card mp-add">
      <b className="small">{t('Add a note')}</b>
      {err && <p className="error-text small" role="alert">{err}</p>}
      <NoteFields n={{ type }} saveLabel={t('Add')} busy={busy} onCancel={onCancel} onSave={async (f) => {
        setBusy(true); setErr(null)
        try { const r = await api(`/memory/projects/${encodeURIComponent(id)}/notes`, { method: 'POST', body: { type, ...f } }); onDone(r?.note) } catch (e) { setErr(e.message) } finally { setBusy(false) }
      }} />
    </div>
  )
}

// A folder for a project that has none (or whose folder moved): its path.
function LinkFolder({ id, onDone, onCancel }) {
  const [dir, setDir] = useState('')
  const [err, setErr] = useState(null)
  const go = async (e) => {
    e.preventDefault()
    setErr(null)
    try { await api(`/memory/projects/${encodeURIComponent(id)}/link`, { method: 'POST', body: { path: dir } }); onDone() } catch (x) { setErr(x.message) }
  }
  return (
    <form className="mm-card mp-link" onSubmit={go}>
      <b className="small">{t('Link a folder')}</b>
      <p className="muted small">{t('The folder this project\'s work is in. Agents started there are then told about its memory.')}</p>
      <input value={dir} onChange={(e) => setDir(e.target.value)} placeholder="~/code/atlas" aria-label={t('Folder')} autoFocus />
      {err && <p className="error-text small" role="alert">{err}</p>}
      <div className="mm-acts">
        <button type="button" className="ghost-btn" onClick={onCancel}>{t('Cancel')}</button>
        <button type="submit" className="btn small primary" disabled={!dir.trim()}>{t('Link')}</button>
      </div>
    </form>
  )
}

// Notes past their date and replaced ones: kept, out of what agents read, folded at the end.
function PastAndReplaced({ list, project, openAt = false }) {
  const [open, setOpen] = useState(openAt)
  return (
    <div className="mp-type mp-old">
      <button type="button" className="ghost-btn mp-old-head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icon name="chevron" size={11} className={open ? 'rot90' : ''} /> {t('Retired and replaced')} <span className="muted num">{list.length}</span>
      </button>
      {open && list.map((n) => (
        <article key={n.id} className="mp-note past" data-id={n.id}>
          <div className="mp-note-line"><h4>{n.title}</h4><span className="mm-kind">{t(TYPE[n.type] || TYPE.fact)}</span></div>
          <p className="muted small mp-meta"><SourceLink n={n} project={project} />{whoBesides(n) && ` · ${whoBesides(n)}`} · {dayOf(n.created)} · {n.replaced_by ? t('replaced') : t('retired {date}', { date: n.retired })}</p>
        </article>
      ))}
    </div>
  )
}
