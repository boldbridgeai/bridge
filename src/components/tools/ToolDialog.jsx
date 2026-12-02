import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../Icon.jsx'
import { api, apiOn, viaRelay, onThisComputer } from '../../api.js'
import { t, currentLang } from '../../i18n/index.js'
import { STUDIO_OPENS } from '../Files.jsx'
import { toPhone, download as saveHere, canDownload } from '../../download.js'
import { runTool, stopJob, useJobs, jobOf, outputUrl, extOf, fits, groupName, filesLabel, toolsFor, asksFor, askChief, atOnce } from './toolsapi.js'
import { defaults, shows } from '../../tools.js'

// The one options form every tool has (src/tools.js opts), from wherever it's opened: its files
// (picked where it was opened, added from this device or, for a tool that joins them, from the same
// folder), its options, then Run; how far it's got, with Stop; and what it made, each to open, show
// in Finder or bring to this device, or why it couldn't, with what would fix it. Closed while it
// runs, it carries on, in the tray (JobTray).

const VISION = new Set(['pdf-searchable', 'pdf-redact', 'text-extract', 'text-capture', 'img-cutout', 'img-faces'])
const pretty = (n) => (n == null ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} B`)
// The languages a document can be put into, named in your language, by name.
const LANGS = ['ar', 'bn', 'cs', 'da', 'de', 'el', 'en', 'es', 'fa', 'fi', 'fr', 'he', 'hi', 'hu', 'id', 'it', 'ja', 'ko', 'ms', 'nl', 'no', 'pl', 'pt', 'pt-BR', 'ro', 'ru', 'sv', 'sw', 'ta', 'th', 'tl', 'tr', 'uk', 'ur', 'vi', 'zh-CN', 'zh-TW']
const langList = () => { let dn; try { dn = new Intl.DisplayNames([currentLang() === 'en' ? 'en' : currentLang()], { type: 'language' }) } catch { dn = null } return LANGS.map((c) => [c, dn?.of(c) || c]).sort((a, b) => a[1].localeCompare(b[1])) }
// A file as the form lists it: its name, and how it's reached (a root and path, this device's own, a path here).
const keyOf = (f) => f.blob ? `b:${f.blob.name}:${f.blob.size}:${f.blob.lastModified}` : f.file ? `f:${f.file}` : f.upload ? `u:${f.upload}` : `r:${f.machine || ''}:${f.root}:${f.path}`
const asFile = (blob) => { const p = window.bridgeApp?.pathOf?.(blob); return p ? { file: p, name: blob.name, size: blob.size } : { blob, name: blob.name, size: blob.size } }

export function Field({ o, v, set, langs }) {
  const id = `tl-${o.id}`
  if (o.type === 'check') return <label className="tl-check"><input type="checkbox" checked={!!v} onChange={(e) => set(e.target.checked)} /> <span>{t(o.label)}</span></label>
  const input = o.type === 'choice' ? <select id={id} value={v} onChange={(e) => set(e.target.value)}>{o.choices.map(([c, l]) => <option key={c} value={c}>{t(l)}</option>)}</select>
    : o.type === 'language' ? <select id={id} value={v} onChange={(e) => set(e.target.value)}><option value="">{t('Pick a language')}</option>{langs.map(([c, l]) => <option key={c} value={c}>{l}</option>)}</select>
      : o.type === 'lines' ? <textarea id={id} rows={3} value={v} placeholder={o.placeholder ? t(o.placeholder) : ''} onChange={(e) => set(e.target.value)} spellCheck="false" />
        : <input id={id} type={o.type === 'password' ? 'password' : o.type === 'number' ? 'number' : 'text'} value={v} min={o.min} max={o.max} placeholder={o.placeholder ? t(o.placeholder) : ''} autoComplete={o.type === 'password' ? 'new-password' : 'off'} spellCheck="false" onChange={(e) => set(o.type === 'number' ? e.target.value : e.target.value)} />
  return (
    <div className="na-field tl-field">
      <label className="na-label" htmlFor={id}>{t(o.label)}</label>
      {input}
      {o.help && <span className="muted small">{t(o.help)}</span>}
    </div>
  )
}

// What's wrong before it can run, or null.
function problem(tool, files, v) {
  if (tool.files !== 'none' && !files.length) return tool.files === 'join' ? t('Add the files to use.') : t('Add a file to use.')
  if (tool.files === 'join' && files.length < (tool.min || 1)) return t('Add at least {n} files.', { n: tool.min })
  if (tool.files === 'one' && files.length > 1) return t('{name} takes one file at a time.', { name: t(tool.name) })
  const odd = files.find((f) => !fits(tool, [f.name], tool))
  if (odd) return t('{name} can\'t take {file}.', { name: t(tool.name), file: odd.name })
  for (const o of tool.opts || []) {
    if (!shows(o, v)) continue
    if (o.required && String(v[o.id] ?? '').trim() === '') return t('{field} is needed.', { field: t(o.label) })
    if (o.same && v[o.id] !== v[o.same]) return t('The two passwords aren\'t the same.')
    if (o.type === 'password' && o.min && String(v[o.id] || '').length < o.min && String(v[o.id] || '') !== '') return t('Use at least {n} characters.', { n: o.min })
    if (o.any && !o.any.some((k) => (typeof v[k] === 'boolean' ? v[k] : String(v[k] || '').trim()))) return t('Say what to black out.')
  }
  return null
}

export default function ToolDialog({ cat, tool, files: given = [], door = 'page', machine = null, onClose, onJob }) {
  const [files, setFiles] = useState(() => given.map((f) => ({ ...f, key: keyOf(f) })))
  const [v, setV] = useState(() => defaults(tool))
  const [jobId, setJobId] = useState(null)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [near, setNear] = useState(null) // the same folder's files, to add (a tool that joins them)
  const jobs = useJobs()
  const job = jobOf(jobs, jobId)
  const pickRef = useRef(null)
  const langs = useMemo(() => (tool.opts || []).some((o) => o.type === 'language') ? langList() : [], [tool])
  const here = onThisComputer()
  const blocked = tool.note?.blocked
  const wrong = problem(tool, files, v)

  // Esc closes it (while it runs, it carries on in the tray).
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [onClose])

  // The same folder's other files of a kind it takes, for a tool that makes several into one.
  const first = files.find((f) => f.root != null && f.path != null)
  useEffect(() => {
    if (tool.files !== 'join' || !first) { setNear(null); return }
    const dir = first.path.includes('/') ? first.path.slice(0, first.path.lastIndexOf('/')) : ''
    apiOn(first.machine || null, `/files/list?root=${encodeURIComponent(first.root)}&path=${encodeURIComponent(dir)}`)
      .then((d) => setNear((d.entries || []).filter((e) => !e.dir && fits(tool, [e.name], tool)).map((e) => ({ root: first.root, path: e.path, name: e.name, size: e.size, machine: first.machine || null }))), () => setNear(null))
  }, [tool, first?.root, first?.path]) // eslint-disable-line react-hooks/exhaustive-deps

  const add = (list) => setFiles((fs) => { const have = new Set(fs.map((f) => f.key)); return [...fs, ...list.map((f) => ({ ...f, key: keyOf(f) })).filter((f) => !have.has(f.key))] })
  const move = (i, d) => setFiles((fs) => { const n = [...fs]; const j = i + d; if (j < 0 || j >= n.length) return fs; [n[i], n[j]] = [n[j], n[i]]; return n })
  const accept = (tool.takes || []).map((x) => `.${x}`).join(',')
  const run = async () => {
    if (wrong || blocked || busy) return
    setBusy(true); setErr(null)
    try {
      const j = await runTool({ id: tool.id, files, opts: v, door, machine: files.find((f) => f.machine)?.machine || machine })
      setJobId(j.id)
      onJob?.(j.id)
    } catch (e) { setErr({ why: e.message, fix: e.data?.fix || null }) } finally { setBusy(false) }
  }
  const onKey = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); run() } }
  const uploads = files.some((f) => f.blob || f.upload)

  return createPortal(
    <div className="modal-backdrop tl-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal tl-dialog" role="dialog" aria-label={t(tool.name)} onKeyDown={onKey} data-tool={tool.id}>
        <header className="modal-head">
          <span className="tl-head-ico"><Icon name={tool.icon} size={16} /></span>
          <h3>{t(tool.name)}</h3>
          <span className="tl-head-group muted small">{groupName(cat, tool.group)}</span>
          <button type="button" className="win-btn" onClick={onClose} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={14} /></button>
        </header>
        <p className="tl-about muted">{t(tool.about)}</p>

        {!job && (
          <>
            {tool.files !== 'none' && (
              <div className="tl-files" aria-label={t('Files')}>
                <span className="na-label">{tool.files === 'join' ? t('Files, in order') : t('Files')}</span>
                {files.length > 0 && (
                  <ul className="tl-file-list">
                    {files.map((f, i) => (
                      <li key={f.key} className="tl-file">
                        <Icon name={extOf(f.name) === 'pdf' ? 'file' : 'image'} size={13} />
                        <span className="tl-file-name" title={f.name}>{f.name}</span>
                        {f.size != null && <span className="muted small">{pretty(f.size)}</span>}
                        {tool.files === 'join' && files.length > 1 && (
                          <span className="tl-file-order">
                            <button type="button" className="win-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label={t('Move {name} up', { name: f.name })} title={t('Earlier')}><Icon name="up" size={12} /></button>
                            <button type="button" className="win-btn" disabled={i === files.length - 1} onClick={() => move(i, 1)} aria-label={t('Move {name} down', { name: f.name })} title={t('Later')}><Icon name="down" size={12} /></button>
                          </span>
                        )}
                        <button type="button" className="win-btn" onClick={() => setFiles((fs) => fs.filter((x) => x.key !== f.key))} aria-label={t('Remove {name}', { name: f.name })} title={t('Remove')}><Icon name="x" size={12} /></button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="tl-add">
                  {(tool.files !== 'one' || !files.length) && <button type="button" className="btn small" onClick={() => pickRef.current?.click()}><Icon name="plus" size={12} /> {files.length ? t('Add files…') : tool.files === 'one' ? t('Choose a file…') : t('Choose files…')}</button>}
                  {near && near.filter((n) => !files.some((f) => f.root === n.root && f.path === n.path)).length > 0 && (
                    <select className="tl-near" value="" onChange={(e) => { const n = near.find((x) => x.path === e.target.value); if (n) add([n]) }} aria-label={t('Add one from the same folder')}>
                      <option value="">{t('Add from the same folder…')}</option>
                      {near.filter((n) => !files.some((f) => f.root === n.root && f.path === n.path)).map((n) => <option key={n.path} value={n.path}>{n.name}</option>)}
                    </select>
                  )}
                  <input ref={pickRef} type="file" hidden multiple={tool.files !== 'one'} accept={accept} onChange={(e) => { const l = [...(e.target.files || [])]; e.target.value = ''; add(l.map(asFile)) }} />
                </div>
              </div>
            )}
            {(tool.opts || []).filter((o) => shows(o, v)).map((o) => <Field key={o.id} o={o} v={v[o.id]} set={(x) => setV((s) => ({ ...s, [o.id]: x }))} langs={langs} />)}
            {tool.note && <p className={`tl-note small ${blocked ? 'warn' : 'muted'}`}><Icon name={blocked ? 'alert' : 'info'} size={12} /> <span>{tool.note.text}{tool.note.fix ? ` ${tool.note.fix}` : ''}</span></p>}
            {err && <div className="tl-error" role="alert"><b>{err.why}</b>{err.fix && <span className="muted small">{err.fix}</span>}</div>}
            <footer className="modal-foot">
              <span className="muted small tl-where">{tool.files === 'none' ? '' : uploads ? t('New files go in Downloads on the computer ({where}); this device\'s own stay as they are.', { where: cat?.downloads || '~/Downloads' }) : t('New files go beside the originals, never over them.')}</span>
              <button type="button" className="btn small" onClick={onClose}>{t('Cancel')}</button>
              <button type="button" className="btn small primary" disabled={!!wrong || blocked || busy} title={wrong || undefined} onClick={run}>{busy ? t('Starting…') : t(tool.name)}</button>
            </footer>
          </>
        )}
        {job && <JobView job={job} here={here} onBack={() => setJobId(null)} onClose={onClose} />}
      </div>
    </div>,
    document.body,
  )
}

// A job, as the form and the tray show it: how far it's got, then what it made or why not.
export function JobView({ job, here, onBack = null, onClose = null, compact = false }) {
  const [said, setSaid] = useState(null)
  const say = (x) => { setSaid(x); setTimeout(() => setSaid((y) => (y === x ? null : y)), 2600) }
  if (job.state === 'running') {
    const frac = job.fraction != null ? job.fraction : job.total > 1 ? job.done / job.total : null
    // A Mac's reader of words and pictures gets itself ready the first time it's used, which takes a
    // minute or two: said once it's been a while, so a wait isn't a mystery.
    const slow = VISION.has(job.tool) && Date.now() - Date.parse(job.at) > 12000
    return (
      <div className="tl-job running" role="status">
        <span className={`tl-bar${frac == null ? ' busy' : ''}`}><i style={frac == null ? undefined : { width: `${Math.round(frac * 100)}%` }} /></span>
        <div className="tl-job-line">
          <span className="muted small">{job.total > 1 ? t('{done} of {n}…', { done: job.done, n: job.total }) : t('Working on it…')}</span>
          <button type="button" className="btn small" onClick={() => stopJob(job)}>{t('Stop')}</button>
        </div>
        {slow && <p className="muted small tl-done-note">{t('The first time, this Mac gets its reader of words and pictures ready, which can take a minute or two.')}</p>}
      </div>
    )
  }
  if (job.state === 'failed' || job.state === 'stopped') {
    return (
      <div className="tl-job failed" role="alert">
        {job.state === 'stopped' ? <b>{t('Stopped. Nothing was made.')}</b> : <><b>{job.error?.why}</b>{job.error?.fix && <span className="muted small">{job.error.fix}</span>}</>}
        {!compact && <footer className="modal-foot">{onBack && <button type="button" className="btn small" onClick={onBack}>{t('Back')}</button>}{onClose && <button type="button" className="btn small primary" onClick={onClose}>{t('Close')}</button>}</footer>}
      </div>
    )
  }
  const open = async (o) => {
    try {
      if (o.root && o.path && STUDIO_OPENS.test(o.name) && !o.folder) { window.dispatchEvent(new CustomEvent('bridge-open-studio', { detail: { root: o.root, path: o.path } })); onClose?.(); return }
      await apiOn(job.machine || null, `/agents/${encodeURIComponent(o.root)}/fileop`, { method: 'POST', body: { op: 'open', path: o.path } })
      say(t('Opened {name} in its app', { name: o.name }))
    } catch (e) { say(e.message) }
  }
  const reveal = (o) => apiOn(job.machine || null, `/agents/${encodeURIComponent(o.root)}/fileop`, { method: 'POST', body: { op: 'reveal', path: o.path } }).catch((e) => say(e.message))
  const bring = async (o) => {
    try {
      if (viaRelay) say(await toPhone(outputUrl(job, o), o.name))
      else { const r = await fetch(outputUrl(job, o)); if (!r.ok) throw new Error(t('That file isn\'t there any more.')); saveHere(await r.arrayBuffer(), o.name, r.headers.get('content-type') || 'application/octet-stream') }
    } catch (e) { say(e.message) }
  }
  const copy = async () => { try { await navigator.clipboard.writeText(job.text); say(t('Copied')) } catch { say(t('Couldn\'t copy it here.')) } }
  return (
    <div className="tl-job done" role="status">
      {job.outputs.length > 0 && (
        <ul className="tl-out-list" aria-label={t('Made')}>
          {(compact ? job.outputs.slice(0, 2) : job.outputs).map((o) => (
            <li key={o.n} className="tl-out">
              <Icon name={o.folder ? 'folder' : 'check'} size={13} className="tl-ok" />
              <span className="tl-out-text"><b title={o.name}>{o.name}</b><span className="muted small">{o.folder ? t('A folder in {where}', { where: o.where }) : `${pretty(o.size)} · ${o.where}`}</span></span>
              <span className="tl-out-acts">
                {o.root && here && <button type="button" className="btn small" onClick={() => open(o)}>{t('Open')}</button>}
                {o.root && here && <button type="button" className="win-btn" onClick={() => reveal(o)} aria-label={t('Show {name} in its folder', { name: o.name })} title={t('Show in its folder')}><Icon name="folder-open" size={14} /></button>}
                {!o.folder && !here && canDownload && <button type="button" className="btn small" onClick={() => bring(o)}><Icon name="download" size={12} /> {t('Save')}</button>}
                {!o.folder && here && <button type="button" className="win-btn" onClick={() => bring(o)} aria-label={t('Download {name}', { name: o.name })} title={t('Download')}><Icon name="download" size={14} /></button>}
              </span>
            </li>
          ))}
          {compact && job.outputs.length > 2 && <li className="muted small">{t('and {n} more', { n: job.outputs.length - 2 })}</li>}
        </ul>
      )}
      {job.text && !compact && (
        <div className="tl-text">
          <pre>{job.text}</pre>
          <button type="button" className="btn small" onClick={copy}><Icon name="copy" size={12} /> {t('Copy')}</button>
        </div>
      )}
      {job.notes.map((n, i) => <p key={i} className="muted small tl-done-note">{n}</p>)}
      {!job.outputs.length && !job.notes.length && !job.text && <p className="muted small">{t('Done.')}</p>}
      {said && <p className="small tl-said" role="status">{said}</p>}
      {!compact && <footer className="modal-foot">{onBack && <button type="button" className="btn small" onClick={onBack}>{t('Run again')}</button>}<button type="button" className="btn small primary" onClick={onClose}>{t('Done')}</button></footer>}
    </div>
  )
}

// The tools that take some files (a drop, a right-click's All Tools, Studio's Tools button), and the
// jobs Chief of Staff does with them: a list to type in and pick from with the keys.
export function ToolPicker({ cat, files, door = 'menu', onPick, onClose }) {
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const ref = useRef(null)
  const listRef = useRef(null)
  const names = files.map((f) => f.name)
  const tools = toolsFor(cat, files).filter((x) => !q || `${t(x.name)} ${x.name} ${x.words || ''}`.toLowerCase().includes(q.toLowerCase()))
  const asks = asksFor(cat, files).filter((x) => !q || `${t(x.name)} ${x.name} ${x.words || ''}`.toLowerCase().includes(q.toLowerCase()))
  const rows = [...tools.map((x) => ({ kind: 'tool', x })), ...asks.map((x) => ({ kind: 'ask', x })), { kind: 'chief' }]
  useEffect(() => { ref.current?.focus() }, [])
  useEffect(() => { setSel(0) }, [q])
  useEffect(() => { listRef.current?.querySelector('.pal-item.on')?.scrollIntoView({ block: 'nearest' }) }, [sel])
  const go = (r) => { if (!r) return; onPick(r); }
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, rows.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); go(rows[sel]) }
    else if (e.key === 'Escape') { e.stopPropagation(); onClose() }
  }
  let i = -1
  const item = (r, label, sub, icon, chief = false) => {
    i++
    const k = i
    return (
      <button key={`${r.kind}-${r.x?.id || 'chief'}`} type="button" role="option" aria-selected={k === sel} className={`pal-item ${k === sel ? 'on' : ''}`} onMouseMove={() => setSel(k)} onClick={() => go(r)} data-id={r.x?.id || 'chief'}>
        <span className="pal-ico"><Icon name={icon} size={13} /></span>
        <span className="pal-text"><b>{label}</b>{sub && <span>{sub}</span>}</span>
        {chief && <span className="tl-chief-mark" title={t('Chief of Staff does it')}><Icon name="helm" size={11} /></span>}
        {r.kind === 'tool' && atOnce(r.x) && <kbd>↵</kbd>}
      </button>
    )
  }
  return createPortal(
    <div className="modal-backdrop pal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="palette tl-picker" role="dialog" aria-label={t('Tools for {what}', { what: filesLabel(files) })}>
        <div className="pal-input">
          <Icon name="toolbox" size={15} />
          <input ref={ref} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder={t('Tools for {what}', { what: filesLabel(files) })} spellCheck="false" autoCapitalize="off" autoCorrect="off" />
          <button className="pal-close" onClick={onClose} aria-label={t('Close')}>Esc</button>
        </div>
        <div className="pal-list" ref={listRef} role="listbox">
          {tools.length > 0 && <div className="pal-group">{t('Tools')}</div>}
          {tools.map((x) => item({ kind: 'tool', x }, t(x.name), `${groupName(cat, x.group)} · ${t(x.about)}`, x.icon))}
          {asks.length > 0 && <div className="pal-group">{t('Ask Chief of Staff')}</div>}
          {asks.map((x) => item({ kind: 'ask', x }, t(x.name), t('Chief of Staff does it, with the computer\'s own commands'), x.icon, true))}
          {!tools.length && !asks.length && q && <p className="muted small pad">{t('No tool for these files matches “{q}”.', { q })}</p>}
          {!tools.length && !asks.length && !q && <p className="muted small pad">{names.length === 1 ? t('No tool takes {name} on this computer yet.', { name: names[0] }) : t('No tool takes these files together on this computer yet.')}</p>}
          <div className="pal-group">{t('Something else')}</div>
          {item({ kind: 'chief' }, t('Ask Chief of Staff…'), files.length === 1 ? t('With {name}, and what you need', { name: files[0].name }) : t('With these files, and what you need'), 'helm')}
        </div>
      </div>
    </div>,
    document.body,
  )
}

// The jobs this window started that aren't in a form now: in a corner, quiet, each with what it made
// (or why not) until you close it; a finished one goes by itself after a while.
export function JobTray({ hidden }) {
  const jobs = useJobs()
  const [gone, setGone] = useState(() => new Set())
  const here = onThisComputer()
  const shown = jobs.filter((j) => !gone.has(j.id) && !hidden.has(j.id)).slice(-3)
  useEffect(() => {
    const done = shown.filter((j) => j.state === 'done' && !j.error)
    if (!done.length) return undefined
    const timer = setTimeout(() => setGone((g) => new Set([...g, ...done.map((j) => j.id)])), 15000)
    return () => clearTimeout(timer)
  }, [shown.map((j) => `${j.id}:${j.state}`).join()]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!shown.length) return null
  return createPortal(
    <div className="tl-tray" aria-label={t('Tools')}>
      {shown.map((j) => (
        <div key={j.id} className={`tl-card s-${j.state}`} data-job={j.id}>
          <div className="tl-card-head">
            <b>{t(j.name)}</b>
            <span className="muted small">{j.state === 'running' ? t('Working…') : j.state === 'done' ? t('Done') : j.state === 'stopped' ? t('Stopped') : t('Couldn\'t finish')}</span>
            <button type="button" className="win-btn" onClick={() => setGone((g) => new Set([...g, j.id]))} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={12} /></button>
          </div>
          <JobView job={j} here={here} compact />
        </div>
      ))}
    </div>,
    document.body,
  )
}

export { askChief }
