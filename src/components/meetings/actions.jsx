import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { Menu } from '../FileExtras.jsx'
import { api, refetch, onThisComputer, usePoll } from '../../api.js'
import { Dialog, FixWord, TranscribeAgain, openMemory } from './tools.jsx'
import { exportAndSay } from './exporting.js'
import { canShareOut } from '../../share/out.js'
import { ExportDialog, MergePick, ShareMeeting } from '../../lazy.jsx'
import { didArchive, didDelete, didFolder, didMerge, didRenameFolder } from './undoing.js'
import { t } from '../../i18n/index.js'

// What can be done to a meeting from a list (right-click a meeting in the sidebar or on the
// Meetings page), the same as its own ⋯ menu: Export… (exportall.jsx: it, or the meetings selected
// with it, as a zip with everything or one document), save it (as Markdown, or as one file to share,
// Word or PDF: exporting.js), fix a word, transcribe it again, merge it with another (merge.jsx), put it in a
// folder, archive it, delete it.
// Deleting asks first, and offers the archive instead. What can be taken back (deleted, archived, moved,
// merged) is said in the note with Undo, and ⌘Z takes it back (undoing.js).

const live = (x) => x.status === 'recording' || x.status === 'paused'
const tilde = (p) => String(p || '').replace(/^\/Users\/[^/]+/, '~')
// The folders in use, by name.
export const foldersOf = (list) => [...new Set((list || []).map((x) => x.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b))
// What became of action items sent to the Chief of Staff (the server's answer: added, and sent, or
// queued while it's busy, when it's running), the same wherever they were sent from.
export function chiefSaid({ added: n = 0, sent, queued }) {
  if (!sent) return n === 1 ? t("{n} action item is on Chief of Staff's task list. Start Chief of Staff and it picks it up.", { n }) : t("{n} action items are on Chief of Staff's task list. Start Chief of Staff and it picks them up.", { n })
  if (queued) return n === 1 ? t("{n} action item queued for Chief of Staff, after what it's doing now.", { n }) : t("{n} action items queued for Chief of Staff, after what it's doing now.", { n })
  return n === 1 ? t('{n} action item sent to Chief of Staff.', { n }) : t('{n} action items sent to Chief of Staff.', { n })
}

// Who may delete a meeting or its video (server/index.js deletePerson): only you, in the Bridge AI
// app on the computer or on a phone paired with it and kept there. Anywhere else (a browser tab,
// another computer's page, a phone not kept yet) the list says so (canDelete: false), and Delete
// gives way to where it's done. null where it may.
export function useDeleteWhere() {
  const { data } = usePoll('/meetings', 60_000)
  return data?.canDelete === false ? { computer: data.computer || t('your computer'), keep: !!data.keepFirst } : null
}
// How many days what's deleted is kept in Recently Deleted (server/trash.js). None: a Bridge AI from
// before it (another of your computers, not updated yet), where deleting is for good, and it says so.
export const useKeepDays = () => usePoll('/meetings', 60_000).data?.keepDays || null
// That, said: for what ('meetings', 'separate' or 'video').
export function DeleteWhere({ where, what = 'meetings' }) {
  if (!where) return null
  const { computer } = where
  const said = where.keep
    ? (what === 'video' ? t("Keep this phone in Bridge AI on {computer} first: only you can delete a meeting's video, there or on a phone it keeps.", { computer }) : t('Keep this phone in Bridge AI on {computer} first: only you can delete meetings, there or on a phone it keeps.', { computer }))
    : what === 'video' ? t("Only you can delete a meeting's video: do it in the Bridge AI app on {computer}, or on a phone paired with it.", { computer })
    : what === 'separate' ? t('Only you can separate a combined meeting: do it in the Bridge AI app on {computer}, or on a phone paired with it.', { computer })
    : t('Only you can delete meetings: do it in the Bridge AI app on {computer}, or on a phone paired with it.', { computer })
  return <p className="small mt-delete-where" role="note"><Icon name="lock" size={12} /> <span>{said}</span></p>
}

// Delete one meeting or several, after saying what goes, and that it's kept in Recently Deleted.
// Archive instead keeps them, out of the way.
// Where deleting isn't done (useDeleteWhere), it says where it is instead of a Delete.
export function ConfirmDelete({ items, onClose, onDone }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const where = useDeleteWhere()
  const days = useKeepDays()
  const n = items.length
  const one = n === 1 ? items[0] : null
  // The title in bold, where the language puts it.
  const goes = t('{title} goes, with its recording, transcript, notes and summary.').split('{title}')
  // A combined meeting is separated: only it goes, and the meetings in it stay as they are.
  const whole = one?.parts ? one : null
  const apart = t('{title} goes, with its combined summary and your notes on it. The {n} meetings in it stay as they are, each with its own recording, transcript, notes and summary.', { n: whole?.parts.length || 0 }).split('{title}')
  const wholes = items.filter((x) => x.parts).length
  const go = async (action) => {
    setBusy(true); setErr(null)
    try {
      const r = await api('/meetings/bulk', { method: 'POST', body: { ids: items.map((x) => x.id), action } })
      if (!r.done.length) throw new Error(r.failed[0]?.error || t("Couldn't"))
      refetch('/meetings')
      if (action === 'delete') didDelete(items, r); else didArchive(items, r, true)
      onDone?.(action, r)
      onClose()
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <Dialog title={whole ? t('Separate this combined meeting?') : one ? t('Delete this meeting?') : t('Delete {n} meetings?', { n })} onClose={onClose}>
      <div className="mt-fix mt-confirm">
        <p>{whole ? <>{apart[0]}<b>{whole.title}</b>{apart[1]}</> : one ? <>{goes[0]}<b>{one.title}</b>{goes[1]}</> : t('{n} meetings go, with their recordings, transcripts, notes and summaries.', { n })} {!days ? t("This can't be undone.") : one ? t('It stays in Recently Deleted for {n} days, where you can restore it.', { n: days }) : t('They stay in Recently Deleted for {n} days, where you can restore them.', { n: days })}</p>
        {!one && wholes > 0 && <p className="muted small">{t('A combined meeting among them is separated: the meetings in it stay, unless you picked them too.')}</p>}
        {one?.partOf && <p className="muted small">{t("It's taken out of the combined meeting it's part of.")}</p>}
        <p className="muted small">{t('Notes you saved to your notes folder stay.')} {one ? t('Archiving keeps it instead: out of the list and out of search, and back whenever you like.') : t('Archiving keeps them instead: out of the list and out of search, and back whenever you like.')}</p>
        <DeleteWhere where={where} what={whole ? 'separate' : 'meetings'} />
        {err && <p className="error-text small" role="alert">{err}</p>}
        <div className="mt-dialog-acts">
          <button type="button" className="ghost-btn" onClick={onClose} autoFocus>{t('Cancel')}</button>
          {items.some((x) => !x.archived) && <button type="button" className="btn small" disabled={busy} onClick={() => go('archive')}><Icon name="archive" size={12} /> {t('Archive instead')}</button>}
          {!where && <button type="button" className="btn small danger" disabled={busy} onClick={() => go('delete')}><Icon name={whole ? 'split' : 'trash'} size={12} /> {whole ? t('Separate') : t('Delete')}</button>}
        </div>
      </div>
    </Dialog>
  )
}

// Put meetings in a folder: one already in use, or a new one. None: back to the list by day.
// fresh: New folder from these (the bar's ⋯), its name only (name: a series' own, to start with).
export function FolderPick({ items, folders, onClose, onDone, fresh = false, name: start = '' }) {
  const [name, setName] = useState(start)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const now = items.length === 1 ? items[0].folder || null : null
  const go = async (folder) => {
    setBusy(true); setErr(null)
    try {
      const r = await api('/meetings/bulk', { method: 'POST', body: { ids: items.map((x) => x.id), action: 'folder', folder } })
      if (!r.done.length) throw new Error(r.failed[0]?.error || t("Couldn't"))
      refetch('/meetings')
      didFolder(items, r, folder)
      onDone?.()
      onClose()
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <Dialog title={fresh ? (items.length === 1 ? t('New folder') : t('New folder from {n} meetings', { n: items.length })) : items.length === 1 ? t('Move to a folder') : t('Move {n} meetings to a folder', { n: items.length })} onClose={onClose}>
      <div className="mt-fix mt-folders">
        {!fresh && folders.length > 0 && (
          <div className="mt-folder-list" role="list">
            {folders.map((f) => (
              <button key={f} type="button" role="listitem" className={`mt-folder-opt${f === now ? ' on' : ''}`} disabled={busy || f === now} onClick={() => go(f)}>
                <Icon name="folder" size={13} /> <span>{f}</span>{f === now && <small className="muted">{t('here now')}</small>}
              </button>
            ))}
          </div>
        )}
        <form className="mt-folder-new" onSubmit={(e) => { e.preventDefault(); if (name.trim()) go(name.trim()) }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={folders.length && !fresh ? t('Or a new folder') : t('A name for the folder')} aria-label={t('New folder')} autoFocus maxLength={60} onFocus={(e) => e.target.select()} />
          <button type="submit" className="btn small primary" disabled={busy || !name.trim()}>{fresh ? t('Make the folder') : t('Move')}</button>
        </form>
        {err && <p className="error-text small">{err}</p>}
        <div className="mt-dialog-acts">
          {!fresh && items.some((x) => x.folder) && <button type="button" className="ghost-btn" disabled={busy} onClick={() => go(null)}>{now ? t('Remove from "{folder}"', { folder: now }) : t('Remove from its folder')}</button>}
          <button type="button" className="ghost-btn" onClick={onClose}>{t('Cancel')}</button>
        </div>
      </div>
    </Dialog>
  )
}

// A folder renamed: every meeting in it, archived ones too (meetings.js renameFolder). onDone(name).
// list: every meeting, for Undo.
export function FolderRename({ folder, list, onClose, onDone }) {
  const [name, setName] = useState(folder)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const go = async (e) => {
    e.preventDefault()
    const to = name.trim()
    if (!to || to === folder) { onClose(); return }
    setBusy(true); setErr(null)
    try { await api('/meetings/folders/rename', { method: 'POST', body: { from: folder, to } }); refetch('/meetings'); didRenameFolder(list, folder, to); onDone?.(to); onClose() } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <Dialog title={t('Rename "{folder}"', { folder })} onClose={onClose}>
      <form className="mt-fix mt-folders" onSubmit={go}>
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label={t('Folder name')} autoFocus maxLength={60} onFocus={(e) => e.target.select()} />
        {err && <p className="error-text small" role="alert">{err}</p>}
        <div className="mt-dialog-acts">
          <button type="button" className="ghost-btn" onClick={onClose}>{t('Cancel')}</button>
          <button type="submit" className="btn small primary" disabled={busy || !name.trim()}>{t('Rename')}</button>
        </div>
      </form>
    </Dialog>
  )
}

// The menu for a meeting, opened where you right-click, with its dialogs and what it said.
// list: every meeting (for the folders in use). onOpen(id): open one. onGone(ids): deleted.
// selection: the list's (bulk.jsx useSelection), for Select: this one with any others selected.
export function useMeetingMenu({ list, onOpen, onGone, selection = null }) {
  const [menu, setMenu] = useState(null) // { x, y, m }
  const [dialog, setDialog] = useState(null) // { kind, items }
  const [msg, setMsg] = useState(null)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  // act: a button after it (Show in Finder). busy: it says what's being done, until what came of it.
  const say = (text, error = false, { act = null, busy = false } = {}) => { setMsg({ text, error, act }); clearTimeout(timer.current); if (!busy) timer.current = setTimeout(() => setMsg(null), act ? 12000 : 5000) }
  const run = (fn) => Promise.resolve().then(fn).catch((e) => say(e.message, true))
  const id = (m) => encodeURIComponent(m.id)
  // The combined meeting one is part of, while it's in the list.
  const wholeOf = (m) => (m.partOf ? (list || []).find((x) => x.id === m.partOf && x.parts?.includes(m.id)) : null)
  // Export…: the ones selected, when it's one of them, else it.
  const withSel = (m) => (selection?.sel.has(m.id) && selection.sel.size > 1 ? [...selection.sel].map((id) => (list || []).find((x) => x.id === id)).filter(Boolean) : [m])
  const items = (m) => [
    { icon: 'doc', label: t('Open'), run: () => onOpen(m.id) },
    selection && (selection.sel.has(m.id) ? { icon: 'x', label: t('Deselect'), run: () => selection.toggle(m.id) } : { icon: 'check', label: t('Select'), title: t('Select it, then others, to export them together or send them to Chief of Staff'), run: () => selection.add(m.id) }),
    wholeOf(m) && { icon: 'layers', label: t('Open "{title}", which it\'s part of', { title: wholeOf(m).title }), run: () => onOpen(m.partOf) },
    // Share, on a phone: its notes, sound or video to the phone's share sheet (share.jsx).
    canShareOut() && { icon: 'export', label: t('Share…'), run: () => setDialog({ kind: 'share', items: [m] }) },
    withSel(m).length > 1
      ? { icon: 'export', label: t('Export {n} selected…', { n: withSel(m).length }), run: () => setDialog({ kind: 'export', items: withSel(m) }) }
      : { icon: 'export', label: t('Export…'), title: t('Its summary, transcript, notes, pictures and video, as a zip or one document'), run: () => setDialog({ kind: 'export', items: [m] }) },
    { icon: 'download', label: t('Save as Markdown'), run: () => run(async () => { const r = await api(`/meetings/${id(m)}/save`, { method: 'POST' }); refetch('/meetings'); say(t('Saved to {file}', { file: tilde(r.file) })) }) },
    { icon: 'doc', label: t('Save as Word (.docx)'), title: t('One file with its pictures in it, to share'), run: () => exportAndSay(m, 'docx', (x) => say(x.text, x.error, x)) },
    { icon: 'file', label: t('Save as PDF'), title: t('One file with its pictures in it, to share'), run: () => exportAndSay(m, 'pdf', (x) => say(x.text, x.error, x)) },
    m.saved && onThisComputer() && { icon: 'folder-open', label: t('Show saved notes in Finder'), run: () => run(() => api(`/meetings/${id(m)}/reveal`, { method: 'POST' })) },
    m.hasSummary && { icon: 'helm', label: t('Send action items to Chief of Staff'), run: () => run(async () => { const r = await api(`/meetings/${id(m)}/chief`, { method: 'POST' }); refetch('/meetings'); say(chiefSaid(r)) }) },
    'sep',
    !m.parts && { icon: 'edit', label: t('Fix a word everywhere'), run: () => setDialog({ kind: 'fix', items: [m] }) },
    m.status === 'done' && !m.parts && { icon: 'refresh', label: t('Transcribe again…'), run: () => setDialog({ kind: 'again', items: [m] }) },
    m.status === 'done' && !m.parts && { icon: 'branch', label: t('Merge with…'), run: () => setDialog({ kind: 'merge', items: [m] }) },
    { icon: 'book', label: t('Open Memory'), run: openMemory },
    'sep',
    { icon: 'folder', label: m.folder ? t('Move to another folder…') : t('Move to a folder…'), run: () => setDialog({ kind: 'folder', items: [m] }) },
    !live(m) && (m.archived
      ? { icon: 'archive', label: t('Unarchive'), run: () => run(async () => { await api(`/meetings/${id(m)}`, { method: 'PATCH', body: { archived: false } }); refetch('/meetings'); didArchive([m], { done: [m.id] }, false) }) }
      : { icon: 'archive', label: t('Archive'), run: () => run(async () => { await api(`/meetings/${id(m)}`, { method: 'PATCH', body: { archived: true } }); refetch('/meetings'); didArchive([m], { done: [m.id] }, true) }) }),
    !live(m) && (m.parts
      ? { icon: 'split', label: t('Separate…'), danger: true, run: () => setDialog({ kind: 'delete', items: [m] }) }
      : { icon: 'trash', label: t('Delete meeting…'), danger: true, run: () => setDialog({ kind: 'delete', items: [m] }) }),
  ]
  const open = useCallback((e, m) => { e.preventDefault(); e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY, m }) }, [])
  const close = useCallback(() => setMenu(null), [])
  const shut = () => setDialog(null)
  const node = (
    <>
      {menu && <Menu x={menu.x} y={menu.y} items={items(menu.m)} onClose={close} />}
      {dialog?.kind === 'export' && <ExportDialog items={dialog.items} onClose={shut} />}
      {dialog?.kind === 'share' && <ShareMeeting id={dialog.items[0].id} title={dialog.items[0].title} onClose={shut} />}
      {dialog?.kind === 'fix' && <FixWord id={dialog.items[0].id} onClose={shut} onDone={(text) => { say(text); refetch('/meetings') }} />}
      {dialog?.kind === 'again' && <TranscribeAgain ids={dialog.items.map((x) => x.id)} onClose={shut} onDone={say} />}
      {dialog?.kind === 'folder' && <FolderPick items={dialog.items} folders={foldersOf(list)} onClose={shut} />}
      {dialog?.kind === 'merge' && <MergePick m={dialog.items[0]} list={list} onClose={shut} onDone={(r) => { didMerge(r); onOpen(r.id) }} />}
      {dialog?.kind === 'delete' && <ConfirmDelete items={dialog.items} onClose={shut} onDone={(action, r) => { if (action === 'delete') onGone?.(r.done) }} />}
    </>
  )
  return { open, node, msg, setDialog, clearMsg: () => setMsg(null) }
}
