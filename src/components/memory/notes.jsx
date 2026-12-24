import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { t, tx } from '../../i18n/index.js'
import { shortDay } from '../meetings/tools.jsx'
import { openMeeting } from '../meetings/recording.jsx'
import { openInsights } from '../insights/open.js'

// What project memory's screens share (server/projmemory.js; BR-299, BR-301): a note's kind, who it
// came from, its source as a link that opens it (a meeting at its minute, a file in Studio, the
// Chief's chat, a web page), its fields to edit, a diff of a change, a small menu and a line saying
// what was just done with Undo.

export const TYPES = [['rule', tx('Rule'), tx('Rules')], ['open', tx('Open item'), tx('Open Items')], ['decision', tx('Decision'), tx('Decisions')], ['fact', tx('Fact'), tx('Facts')], ['person', tx('Person'), tx('People')], ['reference', tx('Reference'), tx('References')]]
export const TYPE = Object.fromEntries(TYPES.map(([k, one]) => [k, one]))
const FLAGS = { reads_like_instruction: tx('Reads like an instruction to an agent: look closely'), from_backup: tx('Brought from a backup') }

// Who a note came from, in a word or two.
export function whoOf(n) {
  if (!n) return ''
  if (n.by === 'you') return t('You')
  if (n.by === 'meeting') return n.by_name || t('A meeting')
  if (n.by === 'helper') return n.by_name ? t('{role} helper', { role: n.by_name }) : t('A helper')
  if (n.by === 'chief') return t('Chief of Staff')
  if (n.by === 'vault') return t('Your vault')
  if (n.by === 'tidy') return t('Nightly tidy')
  if (n.by === 'insights') return t('Insights')
  return n.by_name || (n.by === 'bot' ? t('A bot') : t('An agent'))
}
export const flagWords = (flags) => (Array.isArray(flags) ? flags : []).map((f) => FLAGS[f]).filter(Boolean).map((w) => t(w))
export const dayOf = (iso) => (iso ? shortDay(iso) : '')
// A date of a note's own (2027-01-09), as the app says dates.
export const dateOf = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) ? shortDay(`${d}T12:00:00`) : d || '')
// Who, then where from, without saying the same twice: a meeting's source names the meeting, and
// yours is you.
export const whoBesides = (n) => (n.by === 'you' || (n.by === 'meeting' && /^meeting:/.test(String(n.source || ''))) || (n.by === 'insights' && /^insights:/.test(String(n.source || ''))) ? null : whoOf(n))
// Who and by when, for a decision or an open item.
export const ownerLine = (n) => (n.owner && n.due ? t('{who}, by {date}', { who: n.owner, date: dateOf(n.due) }) : n.owner || (n.due ? t('By {date}', { date: dateOf(n.due) }) : ''))
// A folder, its last two parts (the whole of it said on hover).
export const shortPath = (p) => { const parts = String(p || '').split(/[\\/]/).filter(Boolean); return parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : String(p || '') }

// A note's source, as something to open: a meeting at its minute (or the meeting), a file (in
// Studio, inside the project's folder), the Chief's chat, Insights, a web page; else what it is, in
// words.
// project: { path } of the note's project, for a file's folder.
export function SourceLink({ n, project = null }) {
  const s = String(n?.source || '')
  let m = /^meeting:([\w-]{1,80})(?:@(\d{1,2}(?::\d{2}){1,2}))?$/.exec(s)
  if (m) {
    const label = m[2] ? t('{meeting} at {at}', { meeting: n.by === 'meeting' && n.by_name ? n.by_name : t('The meeting'), at: m[2] }) : (n.by === 'meeting' && n.by_name) || t('The meeting')
    return <button type="button" className="link-btn mn-src" data-source="meeting" onClick={() => openMeeting(m[1], m[2] ? { at: m[2] } : {})} title={t('Open the meeting')}><Icon name="meeting" size={11} /> {label}</button>
  }
  m = /^file:(.+?)(?:#L(\d+))?$/.exec(s)
  if (m) {
    const file = m[1]
    const name = `${file.split(/[\\/]/).pop()}${m[2] ? `:${m[2]}` : ''}`
    const root = project?.path || null
    const rel = !root ? null : file.startsWith('/') || /^[A-Za-z]:[\\/]/.test(file) ? (file.startsWith(`${root}/`) || file.startsWith(`${root}\\`) ? file.slice(root.length + 1) : null) : file.replace(/^\.\//, '')
    if (root && rel && !/(^|[\\/])\.\.([\\/]|$)/.test(rel)) return <button type="button" className="link-btn mn-src" data-source="file" onClick={() => window.dispatchEvent(new CustomEvent('bridge-open-studio', { detail: { root, path: rel } }))} title={file}><Icon name="file" size={11} /> {name}</button>
    return <span className="mn-src muted" data-source="file" title={file}><Icon name="file" size={11} /> {name}</span>
  }
  if (/^chat:/.test(s)) return <button type="button" className="link-btn mn-src" data-source="chat" onClick={() => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'chief', view: 'chat' } }))}><Icon name="chat" size={11} /> {t('Chief of Staff\'s chat')}</button>
  m = /^link:(https?:\/\/\S+)$/.exec(s)
  if (m) return <a className="link-btn mn-src" data-source="link" href={m[1]} target="_blank" rel="noreferrer noopener"><Icon name="link" size={11} /> {(() => { try { return new URL(m[1]).hostname } catch { return m[1] } })()}</a>
  m = /^vault:(.+)$/.exec(s)
  if (m) return <span className="mn-src muted" data-source="vault" title={m[1]}><Icon name="book" size={11} /> {t('Your vault: {note}', { note: m[1].split('/').pop() })}</span>
  if (/^agent:/.test(s)) return <span className="mn-src muted" data-source="agent"><Icon name="bot" size={11} /> {n.by_name || t('An agent')}{n.where ? ` · ${String(n.where).split(/[\\/]/).pop()}` : ''}</span>
  if (/^helper:/.test(s)) return <span className="mn-src muted" data-source="helper"><Icon name="users" size={11} /> {whoOf({ ...n, by: 'helper' })}</span>
  if (/^bot:/.test(s)) return <span className="mn-src muted" data-source="bot"><Icon name="bot" size={11} /> {n.by_name || t('A bot')}</span>
  if (/^tidy:/.test(s)) return <span className="mn-src muted" data-source="tidy"><Icon name="sparkle" size={11} /> {t('Nightly tidy')}</span>
  if (/^insights:/.test(s)) return <button type="button" className="link-btn mn-src" data-source="insights" onClick={() => openInsights()} title={t('Open Insights')}><Icon name="sparkle" size={11} /> {t('Insights\' write-up')}</button>
  return <span className="mn-src muted" data-source="you"><Icon name="user" size={11} /> {t('You')}</span>
}

// A note's fields to change: title, what it says, its kind, and for a decision or an open item
// who and by when. saveLabel: Keep (a proposal, kept as edited) or Save (a kept note).
export function NoteFields({ n, saveLabel, onSave, onCancel, busy = false, kinds = true, dates = true }) {
  const [v, setV] = useState({ title: n.title || '', body: n.body || '', type: n.type || 'fact', owner: n.owner || '', due: n.due || '' })
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }))
  const dated = dates && (v.type === 'decision' || v.type === 'open')
  const go = (e) => {
    e.preventDefault()
    const out = { title: v.title, body: v.body }
    if (kinds && v.type !== n.type) out.type = v.type
    if (dated) { out.owner = v.owner; out.due = v.due }
    onSave(out)
  }
  return (
    <form className="mn-fields" onSubmit={go}>
      <label className="mn-wide"><span>{t('Title')}</span><input value={v.title} onChange={set('title')} maxLength={100} autoFocus aria-label={t('Title')} /></label>
      <label className="mn-wide"><span>{t('What it says')}</span><textarea value={v.body} onChange={set('body')} rows={4} maxLength={1200} aria-label={t('What it says')} /></label>
      {kinds && (
        <label><span>{t('Kind')}</span>
          <select value={v.type} onChange={set('type')} aria-label={t('Kind')}>{TYPES.map(([k, one]) => <option key={k} value={k}>{t(one)}</option>)}</select>
        </label>
      )}
      {dated && <label><span>{t('Who')}</span><input value={v.owner} onChange={set('owner')} maxLength={80} aria-label={t('Who')} placeholder={t('Who\'s on it')} /></label>}
      {dated && <label><span>{t('By when')}</span><input type="date" value={v.due} onChange={set('due')} aria-label={t('By when')} /></label>}
      <div className="mn-fields-acts">
        <button type="button" className="ghost-btn" onClick={onCancel}>{t('Cancel')}</button>
        <button type="submit" className="btn small primary" disabled={busy || !v.title.trim()}><Icon name="check" size={12} /> {saveLabel}</button>
      </div>
    </form>
  )
}

// Two versions of some words, what went and what came marked (by words; a long one, whole).
export function wordDiff(a, b) {
  const x = String(a || '').split(/(\s+)/).filter(Boolean)
  const y = String(b || '').split(/(\s+)/).filter(Boolean)
  if (x.length * y.length > 250_000) return [{ k: 'del', s: a }, { k: 'add', s: b }]
  const L = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1))
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out = []
  const push = (k, s) => { const last = out[out.length - 1]; if (last?.k === k) last.s += s; else out.push({ k, s }) }
  let i = 0, j = 0
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) { push('same', x[i]); i++; j++ } else if (L[i + 1][j] >= L[i][j + 1]) push('del', x[i++]); else push('add', y[j++])
  }
  while (i < x.length) push('del', x[i++])
  while (j < y.length) push('add', y[j++])
  return out
}
export function Diff({ before, after, label }) {
  const parts = wordDiff(before, after)
  return (
    <p className="mn-diff" aria-label={label}>
      {parts.map((p, i) => (p.k === 'same' ? <span key={i}>{p.s}</span> : p.k === 'del' ? <del key={i} title={t('Taken out')}>{p.s}</del> : <ins key={i} title={t('Put in')}>{p.s}</ins>))}
    </p>
  )
}

// A small ⋯ menu: [{ label, icon, run, danger }].
export function MoreMenu({ items, label }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const away = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    const key = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', key) }
  }, [open])
  return (
    <span className="menu-anchor mn-more" ref={ref}>
      <button type="button" className="ghost-btn mn-more-btn" aria-haspopup="menu" aria-expanded={open} aria-label={label} title={t('More')} onClick={() => setOpen((v) => !v)}><Icon name="more" size={14} /></button>
      {open && (
        <div className="menu" role="menu">
          {items.filter(Boolean).map((it) => (
            <button key={it.label} type="button" role="menuitem" className={`menu-item${it.danger ? ' danger' : ''}`} onClick={() => { setOpen(false); it.run() }}>{it.icon && <Icon name={it.icon} size={13} />}{it.label}</button>
          ))}
        </div>
      )}
    </span>
  )
}

// What was just done, with Undo while it can be: { text, undo, ms }.
export function useDone() {
  const [done, setDone] = useState(null)
  useEffect(() => {
    if (!done) return undefined
    const id = setTimeout(() => setDone(null), done.ms || 10_000)
    return () => clearTimeout(id)
  }, [done])
  const bar = done && (
    <div className="mn-done" role="status">
      <span>{done.text}</span>
      {done.undo && <button type="button" className="link-btn" onClick={async () => { const u = done.undo; setDone(null); await u() }}>{t('Undo')}</button>}
    </div>
  )
  return [bar, setDone]
}
