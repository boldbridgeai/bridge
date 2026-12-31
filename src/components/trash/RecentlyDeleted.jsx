import { useEffect, useId, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { usePoll, fmtRelative } from '../../api.js'
import { t, tx } from '../../i18n/index.js'
import { Dialog } from '../meetings/tools.jsx'
import { length } from '../meetings/recording.jsx'
import { size } from '../meetings/video.jsx'
import { say } from '../../settled.jsx'
import { restoreKept, deleteKept, botBack, memoryBack } from './kept.js'
import './trash.css'

// Recently Deleted (server/trash.js): what you deleted, newest first, kept 30 days: what it is, when
// it was deleted, how much room it takes and how long it's kept, with Restore, Delete Now and Delete
// All Now. A project's or a role's memory notes, which have a trash of their own, are listed with the rest. At the end of Meetings (kinds: its own) and in Settings › Account & Backup (all of it).
// What was done to memory at once (a Tidy Up, two names merged, the nightly tidy's changes) is one of
// them, to be taken back: several are shown one by one too, each with a Restore of its own.
// Delete Now is pressed twice (DeleteNow), as nothing brings it back; Delete All Now asks.
// Only you see it (the Bridge AI app, or a phone kept there): elsewhere it says where.

const KINDS = {
  meeting: ['meeting', tx('Meeting')],
  video: ['video', tx('Video of the screen')],
  picture: ['image', tx('Picture')],
  file: ['file', tx('File')],
  dictation: ['wave', tx('Dictation')],
  board: ['shapes', tx('Whiteboard')],
  routine: ['repeat', tx('Routine')],
  idea: ['bulb', tx('Idea')],
  prompt: ['quote', tx('Saved prompt')],
  pack: ['palette', tx('Design pack')],
  widget: ['grid', tx('Widget on Home')],
  reminder: ['bell', tx('Reminder')],
  pointer: ['link', tx('Pointer')],
  bot: ['bot', tx('Bot')],
  botmemory: ['book', tx('Remembered by a bot')],
  note: ['book', tx('Memory')],
  name: ['book', tx('Name in Memory')],
  merge: ['split', tx('Memory')],
  tidied: ['book', tx('Nightly tidy')],
}
// What a change of the nightly tidy's did to a note.
const didTo = (x) => (x.act === 'retire' ? t('Retired: past its date') : x.act === 'replace' ? t('Replaced by "{title}"', { title: x.by || '' }) : null)
export const MEETING_KINDS = ['meeting', 'video', 'picture', 'file']
const ago = (iso) => (Date.now() - Date.parse(iso) < 60_000 ? t('just now') : fmtRelative(iso))
// (A merge and a note's change aren't deleted: when they were made.)
const since = (x, o) => (x.kind === 'merge' ? t('Merged {when}, {left}', o) : x.kind === 'tidied' ? t('Changed {when}, {left}', o) : t('Deleted {when}, {left}', o))
const left = (iso) => { const n = Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 864e5)); return n <= 1 ? t('kept 1 more day') : t('kept {n} more days', { n }) }

// Said before a meeting goes for good, as before it's deleted.
const SAVED = () => t('Notes you saved to your notes folder stay.')

// Delete Now, then Delete for Good in its place for a few seconds: the second press does it. Waiting,
// pressing anywhere else, Esc or leaving it puts it back. A double click or a held key is one press.
const SURE_MS = 5000
const TWICE_MS = 500
function DeleteNow({ name, disabled, about, onDelete }) {
  const [sure, setSure] = useState(0) // when it was first pressed
  const btn = useRef(null)
  useEffect(() => {
    if (!sure) return undefined
    const back = () => setSure(0)
    const press = (e) => { if (!btn.current?.contains(e.target)) back() }
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); back() } }
    const tm = setTimeout(back, SURE_MS)
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('keydown', key, true)
    return () => { clearTimeout(tm); window.removeEventListener('pointerdown', press, true); window.removeEventListener('keydown', key, true) }
  }, [sure])
  const click = () => {
    if (!sure) setSure(Date.now())
    else if (Date.now() - sure >= TWICE_MS) { setSure(0); onDelete() }
  }
  return (
    <button ref={btn} type="button" className={`ghost-btn rd-now${sure ? ' sure' : ''}`} disabled={disabled} onClick={click} onBlur={() => setSure(0)}
      onKeyDown={(e) => { if (e.repeat) e.preventDefault() }} aria-describedby={sure ? about : undefined} aria-label={sure ? t('Delete {title} for good', { title: name }) : t('Delete {title} now', { title: name })}>
      <span aria-hidden={!!sure}>{t('Delete Now')}</span><span aria-hidden={!sure}>{t('Delete for Good')}</span>
    </button>
  )
}

// Several done at once: each, once you ask to see them.
function Several({ x, busy, onRestore, onDelete }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="rd-several">
      <button type="button" className="link-btn small" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>{open ? t('Hide them') : t('Show them')}</button>
      {open && (
        <ul id={id} className="rd-list">
          {x.several.map((p) => {
            const one = `${x.id}#${p.id}`
            return (
              <li key={p.id} className="rd-row" data-part={p.id}>
                <span className="rd-what"><b title={p.title}>{p.title}</b>{didTo(p) && <span className="muted small">{didTo(p)}</span>}</span>
                <span className="rd-acts">
                  <button type="button" className="btn small" disabled={!!busy} onClick={() => onRestore(one, p.title)} aria-label={t('Restore {title}', { title: p.title })}><Icon name={busy === one ? 'refresh' : 'undo'} size={12} className={busy === one ? 'spin' : ''} /> {t('Restore')}</button>
                  <DeleteNow name={p.title} disabled={!!busy} onDelete={() => onDelete(one, p.title)} />
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export default function RecentlyDeleted({ kinds = null }) {
  const { data, error } = usePoll('/trash', 10_000)
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const [all, setAll] = useState(false) // Delete All Now, asked
  const rows = useId()
  if (!data) return error ? <p className="error-text small" role="alert">{/^No /.test(error) || /404/.test(error) ? t('Update Bridge AI on that computer to keep what you delete there.') : error}</p> : <div className="skeleton-rows"><div /><div /></div>
  if (data.can === false) {
    return (
      <div className="rd" data-setting="deleted">
        <p className="small mt-delete-where" role="note"><Icon name="lock" size={12} /> <span>{data.keepFirst
          ? t('Keep this phone in Bridge AI on {computer} first: only you can see what was deleted, there or on a phone it keeps.', { computer: data.computer })
          : t('Only you can see what was deleted: in the Bridge AI app on {computer}, or on a phone paired with it.', { computer: data.computer })}</span></p>
      </div>
    )
  }
  const items = data.items.filter((x) => !kinds || kinds.includes(x.kind))
  const bytes = items.reduce((n, x) => n + x.bytes, 0)
  const run = async (id, fn) => { setBusy(id); setErr(null); try { await fn() } catch (e) { setErr(e.message) } finally { setBusy(null) } }
  const nameOf = (x) => (x.several ? (x.kind === 'name' ? t('Tidy Up: {n} names', { n: x.several.length }) : t('Nightly tidy: {n} notes', { n: x.several.length })) : x.kind === 'merge' ? t('"{b}" merged into "{a}"', { a: x.into, b: x.title }) : x.kind === 'video' ? t('Video of {title}', { title: x.of || x.title }) : x.title || t(KINDS[x.kind]?.[1] || tx('Deleted')))
  const restore = (id, name) => run(id, async () => { const r = await restoreKept([id]); say(botBack(r.done[0]) || memoryBack(r.done[0]) || t('{title} is back.', { title: name || r.done[0].title })) })
  const remove = (id, said) => run(id, async () => { await deleteKept({ ids: [id] }); say(said) })
  // (Deleted for good, a merge or a change to a note stays as it is: only the way back goes.)
  const goneFor = (kind, title) => (kind === 'merge' ? t("The names stay merged. That can't be undone any more.") : kind === 'tidied' ? t("The notes stay as they are now. That can't be undone any more.") : t('{title} is deleted for good.', { title }))
  const what = (x) => [
    x.kind === 'meeting' ? (x.parts ? t('Combined meeting') : length(x.seconds)) : x.kind === 'botmemory' ? t('Remembered by {bot}', { bot: x.of }) : x.kind === 'video' ? null : x.kind === 'tidied' ? (x.several ? x.of : [didTo(x), t('Nightly tidy'), x.of].filter(Boolean).join(' · ')) : x.several ? t('Memory') : x.of ? t('{what} in {title}', { what: t(KINDS[x.kind][1]), title: x.of }) : t(KINDS[x.kind]?.[1] || tx('Deleted')),
    x.bytes ? size(x.bytes) : null,
    since(x, { when: ago(x.at), left: left(x.until) }),
  ].filter(Boolean).join(' · ')
  return (
    <div className="rd" data-setting="deleted">
      <div className="rd-head">
        <p className="muted small">{t('What you delete is kept here for {n} days, on this computer only, then goes by itself. It counts nowhere meanwhile: not in search, not for agents, not in a backup.', { n: data.days })}</p>
        {items.length > 0 && <button type="button" className="btn small rd-all" disabled={!!busy} onClick={() => setAll(true)}><Icon name="trash" size={12} /> {t('Delete All Now')}</button>}
      </div>
      {err && <p className="error-text small" role="alert">{err}</p>}
      {!items.length && <p className="muted rd-none">{t('Nothing deleted in the last {n} days.', { n: data.days })}</p>}
      {items.length > 0 && (
        <ul className="rd-list">
          {items.map((x) => (
            <li key={x.id} className="rd-row" data-kind={x.kind}>
              <span className="rd-icon"><Icon name={KINDS[x.kind]?.[0] || 'trash'} size={16} /></span>
              <span className="rd-what">
                <b title={nameOf(x)}>{nameOf(x)}</b>
                {x.kind === 'meeting'
                  ? <span className="muted small rd-line"><span>{what(x)}</span><span id={`${rows}${x.id}`} aria-hidden="true">{SAVED()}</span></span>
                  : <span className="muted small">{what(x)}</span>}
                {x.connect && <span className="muted small">{t('Its tokens are gone: once it\'s back, connect it again in its Settings.')}</span>}
                {x.with?.map((w, i) => <span key={i} className="muted small">{t('Also brings back {title}, the combined meeting it was part of', { title: w.title })}</span>)}
              </span>
              <span className="rd-acts">
                <button type="button" className="btn small" disabled={!!busy} onClick={() => restore(x.id, x.kind === 'meeting' ? null : nameOf(x))} aria-label={t('Restore {title}', { title: nameOf(x) })}><Icon name={busy === x.id ? 'refresh' : 'undo'} size={12} className={busy === x.id ? 'spin' : ''} /> {t('Restore')}</button>
                <DeleteNow name={nameOf(x)} disabled={!!busy} about={x.kind === 'meeting' ? `${rows}${x.id}` : undefined} onDelete={() => remove(x.id, goneFor(x.kind, nameOf(x)))} />
              </span>
              {x.several && <Several x={x} busy={busy} onRestore={restore} onDelete={(id, title) => remove(id, goneFor(x.kind, title))} />}
            </li>
          ))}
        </ul>
      )}
      {all && (
        <Dialog title={items.length === 1 ? t('Delete it for good?') : t('Delete all {n} for good?', { n: items.length })} onClose={() => setAll(false)}>
          <div className="mt-fix mt-confirm rd-ask">
            <p>{t("They go from this computer now, and {size} comes free. This can't be undone.", { size: size(bytes) })}{items.some((x) => x.kind === 'meeting') ? ` ${SAVED()}` : ''}</p>
            <div className="mt-dialog-acts">
              <button type="button" className="ghost-btn" onClick={() => setAll(false)} autoFocus>{t('Cancel')}</button>
              <button type="button" className="btn small danger" onClick={() => { setAll(false); run('all', async () => { await deleteKept({ ids: items.map((x) => x.id) }); say(t('Recently Deleted is empty.')) }) }}><Icon name="trash" size={12} /> {t('Delete All Now')}</button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  )
}
