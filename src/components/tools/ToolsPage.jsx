import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { PaneHeader } from '../layout.jsx'
import { onThisComputer } from '../../api.js'
import { t } from '../../i18n/index.js'
import { useTools, groupName, openTool, openAsk, fits, filesLabel } from './toolsapi.js'
import './tools.css'

// The Tools page (the sidebar's Tools, ⌘K's Tools, the phone's Tools tab): everything Bridge AI
// does to files and text, and the jobs Chief of Staff does for you, as icons in their groups, quiet:
// a name under each, what it does on hover. A tool opens its form; a job marked with Chief of
// Staff's helm opens its own (what it will do, what it needs), or Chief of Staff with it started
// when it needs nothing. Type to find one; drop files on the page to see which fit them (the rest go
// pale), then pick one. A tool this computer can't run isn't here.
const ASK_GROUPS = new Set(['files', 'computer', 'dev'])
const asFile = (blob) => { const p = window.bridgeApp?.pathOf?.(blob); return p ? { file: p, name: blob.name, size: blob.size } : { blob, name: blob.name, size: blob.size } }

export default function ToolsPage({ phone = false }) {
  const cat = useTools()
  const [q, setQ] = useState('')
  const [files, setFiles] = useState([])
  const [over, setOver] = useState(false)
  const searchRef = useRef(null)
  const here = onThisComputer()

  // "/" or ⌘F looks for one.
  useEffect(() => {
    const k = (e) => {
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return
      if (e.key === '/' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f')) { e.preventDefault(); searchRef.current?.focus() }
    }
    const el = searchRef.current?.closest('.tl-page')
    el?.addEventListener('keydown', k)
    return () => el?.removeEventListener('keydown', k)
  }, [cat])

  const groups = useMemo(() => {
    if (!cat) return []
    const ql = q.trim().toLowerCase()
    const hit = (x) => !ql || `${t(x.name)} ${x.name} ${x.words || ''} ${t(x.about || '')} ${groupName(cat, x.group)}`.toLowerCase().includes(ql)
    const tools = cat.tools.filter((x) => !(x.needs || []).includes('here') || here).filter(hit).map((x) => ({ kind: 'tool', x }))
    const asks = cat.asks.filter(hit).map((x) => ({ kind: 'ask', x }))
    return cat.groups.map((g) => ({ g, items: [...tools.filter((r) => r.x.group === g.id), ...asks.filter((r) => r.x.group === g.id)] })).filter((x) => x.items.length)
  }, [cat, q, here])

  // Opened from Home's PDF, Pictures or Text tile: at that group.
  useEffect(() => {
    if (!cat) return
    let g = null
    try { g = sessionStorage.getItem('bridge-tools-at'); sessionStorage.removeItem('bridge-tools-at') } catch { /* no storage */ }
    if (g) requestAnimationFrame(() => document.querySelector(`.tl-group[data-group="${CSS.escape(g)}"]`)?.scrollIntoView({ block: 'start' }))
  }, [cat])
  if (!cat) return <section className="tl-page"><div className="skeleton-rows"><div /><div /><div /></div></section>
  const names = files.map((f) => f.name)
  const fitsNow = (r) => !files.length || (r.kind === 'tool' && r.x.files !== 'none' && fits(r.x, names, r.x))
  const pick = (r) => {
    if (r.kind === 'tool') {
      if (files.length && !fitsNow(r)) return
      openTool(r.x.id, files, 'page')
      return
    }
    openAsk(r.x.id, [], 'page')
  }
  const onDrop = (e) => {
    if (!e.dataTransfer?.files?.length) return
    e.preventDefault()
    e.stopPropagation()
    setOver(false)
    setFiles([...e.dataTransfer.files].map(asFile))
  }
  const shown = groups.reduce((n, x) => n + x.items.length, 0)

  return (
    <section className={`tl-page${over ? ' over' : ''}`} data-area="tools"
      onDragOver={(e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); e.stopPropagation(); setOver(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false) }} onDrop={onDrop}>
      {!phone && <PaneHeader icon="toolbox" title={t('Tools')} subtitle={t('Everyday jobs on your files, done on this computer')} />}
      <div className="tl-body">
        <div className="tl-top">
          <label className="tl-search">
            <Icon name="search" size={14} />
            <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Find a tool or a job…')} aria-label={t('Find a tool or a job')} spellCheck="false" autoCapitalize="off" autoCorrect="off" />
            {q && <button type="button" className="win-btn" onClick={() => setQ('')} aria-label={t('Clear')}><Icon name="x" size={12} /></button>}
          </label>
          {files.length > 0
            ? <div className="tl-for" role="status"><Icon name="file" size={13} /><span>{t('For {what}: pick a tool', { what: filesLabel(files) })}</span><button type="button" className="win-btn" onClick={() => setFiles([])} aria-label={t('Forget these files')} title={t('Forget these files')}><Icon name="x" size={12} /></button></div>
            : <p className="muted small tl-hint">{phone ? t('Pick a tool. One for files takes them from this phone; jobs with a helm are done by Chief of Staff.') : t('Drop files here to see the tools for them. Jobs with a helm are done by Chief of Staff.')}</p>}
        </div>
        {!shown && <p className="muted small tl-none">{t('Nothing matches “{q}”.', { q })}</p>}
        {groups.map(({ g, items }) => (
          <section key={g.id} className="tl-group" data-group={g.id} aria-label={groupName(cat, g.id)}>
            <h3 className="tl-group-name">{groupName(cat, g.id)}{ASK_GROUPS.has(g.id) && !items.some((r) => r.kind === 'tool') && <span className="muted"> · {t('Chief of Staff does these')}</span>}</h3>
            <div className="tl-grid">
              {items.map((r) => {
                const ok = fitsNow(r)
                return (
                  <button key={`${r.kind}:${r.x.id}`} type="button" className={`tl-tile${r.kind === 'ask' ? ' ask' : ''}${ok ? '' : ' pale'}`} data-tool={r.kind === 'tool' ? r.x.id : undefined} data-ask={r.kind === 'ask' ? r.x.id : undefined}
                    title={r.kind === 'tool' ? t(r.x.about) : `${t(r.x.about)} ${t('(Chief of Staff does it, with the computer\'s own commands.)')}`} disabled={!ok} onClick={() => pick(r)}>
                    <span className="tl-ico"><Icon name={r.x.icon} size={18} />{r.kind === 'ask' && <span className="tl-helm" aria-hidden="true"><Icon name="helm" size={9} /></span>}</span>
                    <span className="tl-name">{t(r.x.name)}</span>
                    {r.kind === 'ask' && <span className="tl-sr">{t('Ask Chief of Staff')}</span>}
                  </button>
                )
              })}
            </div>
          </section>
        ))}
        <p className="muted small tl-foot">{t('A tool makes a new file beside yours and never changes it. Nothing is sent anywhere, but what you translate, which goes to your AI Assist model. Chief of Staff asks before it changes anything.')}</p>
      </div>
    </section>
  )
}

