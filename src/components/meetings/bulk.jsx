import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, refetch } from '../../api.js'
import { Menu } from '../FileExtras.jsx'
import { TranscribeAgain } from './tools.jsx'
import { ConfirmDelete, FolderPick, foldersOf, chiefSaid } from './actions.jsx'
import { ExportMany, ChiefMany, toChief, chiefPut, AT_MAX } from './several.jsx'
import { SmartMany } from './smart.jsx'
import { t, locale } from '../../i18n/index.js'

// Lists of meetings, in the sidebar and on the Meetings page: grouped by day, and several selected
// at once (⌘ or Ctrl-click, Shift-click for a run, Select in a meeting's right-click menu, the list's
// Select, or on a phone ⋯ › Select and the boxes) for what can be done to all of them together:
// Export… and Send to Chief of Staff (several.jsx), and the rest under ⋯.

export const day = (iso) => {
  const d = new Date(iso)
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const diff = Math.round((today - new Date(d).setHours(0, 0, 0, 0)) / 86400000)
  return diff === 0 ? t('Today') : diff === 1 ? t('Yesterday') : d.toLocaleDateString(locale(), { weekday: diff < 7 ? 'long' : undefined, month: 'short', day: 'numeric', year: d.getFullYear() !== today.getFullYear() ? 'numeric' : undefined })
}
export const timeOf = (iso) => new Date(iso).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
export function byDay(list) {
  const groups = []
  for (const x of list) { const d = day(x.startedAt); if (groups.at(-1)?.d !== d) groups.push({ d, items: [] }); groups.at(-1).items.push(x) }
  return groups
}

// on: selecting (Select, or one picked), so every row shows its box, until Clear selection or Esc.
export function useSelection(list) {
  const [picked, setPicked] = useState(() => new Set())
  const [anchor, setAnchor] = useState(null)
  const [on, setOn] = useState(false)
  const ids = useMemo(() => list.map((x) => x.id), [list])
  // Only ones still in the list (one deleted elsewhere drops out).
  const sel = useMemo(() => new Set([...picked].filter((id) => ids.includes(id))), [picked, ids])
  const toggle = (id, { range = false } = {}) => {
    setOn(true)
    setPicked((s) => {
      const n = new Set([...s].filter((x) => ids.includes(x)))
      if (range && anchor && ids.includes(anchor)) {
        const [a, b] = [ids.indexOf(anchor), ids.indexOf(id)].sort((x, y) => x - y)
        for (const x of ids.slice(a, b + 1)) n.add(x)
      } else if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
    setAnchor(id)
  }
  // Select (a meeting's menu): this one too, whatever's selected already.
  const add = (id) => { setOn(true); setPicked((s) => new Set([...s].filter((x) => ids.includes(x)).concat(id))); setAnchor(id) }
  return { sel, toggle, add, selecting: on || sel.size > 0, start: () => setOn(true), clear: () => { setPicked(new Set()); setOn(false) }, all: () => { setOn(true); setPicked(new Set(ids)) } }
}
// Esc clears what's selected, unless something over the list has it (a menu, a dialog, a sheet) or
// you're typing. (The bar says it has Esc meanwhile, data-esc, so a pane made big stays big: App.jsx.)
function useEscClears(selection) {
  const clear = useRef(selection.clear)
  clear.current = selection.clear
  useEffect(() => {
    if (!selection.selecting) return undefined
    const k = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      if (document.querySelector('.mt-dialog-back, .so-back, .ctx-menu, .menu, .modal-back, [role="dialog"]')) return
      clear.current()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [selection.selecting])
}

function said(action, r) {
  const n = r.done.length
  const ok = {
    delete: n === 1 ? t('Deleted {n} meeting.', { n }) : t('Deleted {n} meetings.', { n }),
    archive: n === 1 ? t('Archived {n} meeting.', { n }) : t('Archived {n} meetings.', { n }),
    unarchive: n === 1 ? t('{n} meeting back in the list.', { n }) : t('{n} meetings back in the list.', { n }),
    save: n === 1 ? t('Saved {n} meeting to your notes folder.', { n }) : t('Saved {n} meetings to your notes folder.', { n }),
    summarize: n === 1 ? t('Writing {n} summary again.', { n }) : t('Writing {n} summaries again.', { n }),
    chief: chiefSaid(r),
  }[action]
  const f = r.failed?.length
  const bad = f ? ` ${f === 1 ? t("{n} meeting couldn't: {error}", { n: f, error: r.failed[0].error }) : t("{n} meetings couldn't: {error}", { n: f, error: r.failed[0].error })}` : ''
  return n ? `${ok}${bad}` : bad.trim()
}

// The bar for the selected meetings, under the list: how many, Export… and Send to Chief of Staff,
// the rest under ⋯ (save, send their action items, summarize again, combine, transcribe again, a
// folder, archive, delete), and Clear selection. list: every meeting (the selected ones, and the folders in
// use). compact: the sidebar's, its buttons by their icons.
export function BulkBar({ selection, compact = false, onDeleted, onOpen, list = [] }) {
  const { sel, clear, selecting } = selection
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(null)
  const [again, setAgain] = useState(false)
  const [dialog, setDialog] = useState(null) // 'delete' | 'folder' | 'export' | 'chief' | 'smart'
  const [more, setMore] = useState(null) // where ⋯'s menu opens: { x, y }
  const moreRef = useRef(null)
  useEscClears(selection)
  if (!selecting && !msg) return null
  const n = sel.size
  const picked = [...sel].map((id) => list.find((x) => x.id === id) || { id, title: t('Meeting') })
  const allArchived = picked.length > 0 && picked.every((x) => x.archived)
  const run = async (action) => {
    const ids = [...sel]
    setBusy(action); setMsg(null)
    try {
      const r = await api('/meetings/bulk', { method: 'POST', body: { ids, action } })
      setMsg({ text: said(action, r), error: !r.done.length })
      refetch('/meetings')
      if (action === 'archive' || action === 'unarchive') clear()
    } catch (e) { setMsg({ text: e.message, error: true }) } finally { setBusy(null) }
  }
  // Combine: the picked meetings as one, with a summary across them. Each stays as it is.
  const combine = async () => {
    const ids = [...sel]
    setBusy('combine'); setMsg(null)
    try {
      const r = await api('/meetings/combine', { method: 'POST', body: { ids } })
      refetch('/meetings')
      clear()
      setMsg({ text: t('Combined {n} meetings into "{title}". Each one stays as it is.', { n: ids.length, title: r.title }) })
      onOpen?.(r.id)
    } catch (e) { setMsg({ text: e.message, error: true }) } finally { setBusy(null) }
  }
  // Into Chief of Staff's message box (several.jsx): more than AT_MAX are said first.
  const chief = async (asOne = false) => {
    if (n > AT_MAX && !asOne) { setDialog('chief'); return }
    setBusy('send'); setMsg(null)
    try { const r = await toChief(picked, { asOne }); clear(); setMsg({ text: chiefPut(r), error: false }) } catch (e) { setMsg({ text: e.message, error: true }) } finally { setBusy(null) }
  }
  const rest = [
    { icon: 'download', label: t('Save as notes'), run: () => run('save') },
    { icon: 'helm', label: t('Send action items to Chief of Staff'), run: () => run('chief') },
    n > 1 && { icon: 'doc', label: t('Smart Summary…'), title: t('One document across them, to send as it is'), run: () => setDialog('smart') },
    { icon: 'wand', label: t('Summarize again'), run: () => run('summarize') },
    n > 1 && { icon: 'layers', label: t('Combine'), title: t('Combine them into one meeting with a summary across them. Each one stays as it is.'), run: combine },
    { icon: 'refresh', label: t('Transcribe again'), run: () => setAgain(true) },
    'sep',
    { icon: 'folder', label: t('Move to a folder'), run: () => setDialog('folder') },
    allArchived ? { icon: 'archive', label: t('Unarchive'), run: () => run('unarchive') } : { icon: 'archive', label: t('Archive'), run: () => run('archive') },
    { icon: 'trash', label: t('Delete'), danger: true, run: () => setDialog('delete') },
  ].filter(Boolean)
  // ⋯ opens its menu above it, the bar being at the foot of the list (a row is 30 px, 44 on a phone).
  const openMore = () => {
    const r = moreRef.current?.getBoundingClientRect()
    if (!r) return
    const row = matchMedia('(max-width: 899px), (pointer: coarse)').matches ? 44 : 30
    const h = rest.filter((x) => x !== 'sep').length * row + rest.filter((x) => x === 'sep').length * 9 + 10
    setMore({ x: r.right - 230, y: r.top - h - 6 })
  }
  const busyIcon = (key, icon) => <Icon name={busy === key ? 'refresh' : icon} size={12} className={busy === key ? 'spin' : ''} />
  const cls = compact ? 'ghost-btn' : 'btn small'
  const label = (s) => !compact && <span className="mt-bulk-word">{s}</span>
  return (
    <div className={`mt-bulk${compact ? ' compact' : ''}`} role="toolbar" aria-label={t('Selected meetings')} data-esc={selecting ? '' : undefined}>
      {selecting && <>
        <b className="mt-bulk-n" aria-live="polite">{n === 0 ? t('Select meetings to export or send') : n === 1 ? t('1 meeting selected') : t('{n} meetings selected', { n })}</b>
        <span className="mt-bulk-acts">
          <button type="button" className={`${cls} mt-bulk-export`} onClick={() => setDialog('export')} disabled={!!busy || !n} title={t('Export…')} aria-label={t('Export…')}>{busyIcon('export', 'export')}{label(t('Export…'))}</button>
          <button type="button" className={`${cls} mt-bulk-chief`} onClick={() => chief()} disabled={!!busy || !n} title={t('Send to Chief of Staff')} aria-label={t('Send to Chief of Staff')}>{busyIcon('send', 'helm')}{label(t('Send to Chief of Staff'))}</button>
          <button type="button" ref={moreRef} className={`${cls} mt-bulk-more`} onClick={openMore} disabled={!!busy || !n} title={t('More')} aria-label={t('More')} aria-haspopup="menu" aria-expanded={!!more}>{busy && !['send', 'export'].includes(busy) ? busyIcon(busy, 'more') : <Icon name="more" size={12} />}</button>
        </span>
        <button type="button" className={`${compact ? 'ghost-btn' : 'ghost-btn small'} mt-bulk-x`} onClick={() => { clear(); setMsg(null) }} title={n ? t('Clear selection') : t('Done')} aria-label={n ? t('Clear selection') : t('Done')}>{compact ? <Icon name="x" size={12} /> : n ? t('Clear selection') : t('Done')}</button>
      </>}
      {more && <Menu x={more.x} y={more.y} className="mt-bulk-menu" items={rest} onClose={() => setMore(null)} />}
      {again && <TranscribeAgain ids={[...sel]} onClose={() => setAgain(false)} onDone={(text) => setMsg({ text })} />}
      {dialog === 'export' && <ExportMany items={picked} onClose={() => setDialog(null)} />}
      {dialog === 'smart' && <SmartMany items={picked} onClose={() => setDialog(null)} />}
      {dialog === 'chief' && <ChiefMany items={picked} onClose={() => setDialog(null)} onSend={() => chief(true)} />}
      {dialog === 'delete' && <ConfirmDelete items={picked} onClose={() => setDialog(null)} onDone={(action, r) => { setMsg({ text: said(action, r), error: !r.done.length }); if (action === 'delete') onDeleted?.(r.done); clear() }} />}
      {dialog === 'folder' && <FolderPick items={picked} folders={foldersOf(list)} onClose={() => setDialog(null)} onDone={(text) => { setMsg({ text }); clear() }} />}
      {msg && <p className={`small mt-bulk-msg ${msg.error ? 'error-text' : 'muted'}`} role="status">{msg.text}{!n && <button type="button" className="link-btn" onClick={() => setMsg(null)}>{` ${t('OK')}`}</button>}</p>}
    </div>
  )
}
