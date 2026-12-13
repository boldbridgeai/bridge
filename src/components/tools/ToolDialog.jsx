import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../Icon.jsx'
import { api, apiOn, viaRelay, onThisComputer } from '../../api.js'
import { t, currentLang } from '../../i18n/index.js'
import { STUDIO_OPENS } from '../files/fsapi.js'
import { toPhone, download as saveHere, canDownload } from '../../download.js'
import { runTool, stopJob, useJobs, jobOf, forget, outputUrl, extOf, fits, groupName, groupColor, filesLabel, toolsFor, asksFor, askChief, atOnce, keptFor, keepWork, keepNow, clearKept } from './toolsapi.js'
import { ago } from '../Machines.jsx'
import { defaults, shows, starts, PICTURES, TOOLS } from '../../tools.js'
import { Field, FolderField, PathsField, pathsOk } from './fields.jsx'
import Instant, { Found } from './Instant.jsx'
import ShareOut from '../../share/ShareOut.jsx'
import { canShareOut, typeOf } from '../../share/out.js'
import { tildePath } from '../Rail.jsx'

// The one options form every tool has (src/tools.js opts), from wherever it's opened: its files
// (picked where it was opened, added from this device or, for a tool that joins them, from the same
// folder), its options, then Run; how far it's got, with Stop; and what it made, each to open, show
// in Finder or bring to this device, or why it couldn't, with what would fix it. Closed while it
// runs, it carries on, in the tray (JobTray). A local tool with no file is worked out as you type
// (Instant.jsx); with one, it runs as any tool does, and one that only reads it (Hash a File) runs
// as the form opens. A job for Chief of Staff has a form of the same look (AskForm).
// What you leave in it is kept (server/tools/kept.js: its files, options and typed text, never a
// password, 7 days on the computer that runs it), a moment after each change and at once as it or
// the window closes: opened again, from here or the phone, it's as you left it, with Start Afresh.
// On a wide window the form is wider (tools.css), and wider still with its Wider button (kept for
// next time, in this browser), its options then side by side. Files that come back with what was
// kept don't start a tool that only reads them: you give it files, or Run.

const VISION = new Set(['pdf-searchable', 'pdf-redact', 'text-extract', 'text-capture', 'img-cutout', 'img-faces'])
// The local tools that only read their files (Hash a File): Another starts afresh, without them.
const READS = new Set(TOOLS.filter((x) => x.reads).map((x) => x.id))
const pretty = (n) => (n == null ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} B`)
// The languages a document can be put into, named in your language, by name.
const LANGS = ['ar', 'bn', 'cs', 'da', 'de', 'el', 'en', 'es', 'fa', 'fi', 'fr', 'he', 'hi', 'hu', 'id', 'it', 'ja', 'ko', 'ms', 'nl', 'no', 'pl', 'pt', 'pt-BR', 'ro', 'ru', 'sv', 'sw', 'ta', 'th', 'tl', 'tr', 'uk', 'ur', 'vi', 'zh-CN', 'zh-TW']
const langList = () => { let dn; try { dn = new Intl.DisplayNames([currentLang() === 'en' ? 'en' : currentLang()], { type: 'language' }) } catch { dn = null } return LANGS.map((c) => [c, dn?.of(c) || c]).sort((a, b) => a[1].localeCompare(b[1])) }
// A file as the form lists it: its name, and how it's reached (a root and path, this device's own, a path here).
const keyOf = (f) => f.blob ? `b:${f.blob.name}:${f.blob.size}:${f.blob.lastModified}` : f.file ? `f:${f.file}` : f.upload ? `u:${f.upload}` : `r:${f.machine || ''}:${f.root}:${f.path}`
// Wider: the form at its widest, options side by side (remembered in this browser: a look, not work).
const WIDE_KEY = 'bridge-tools-wide'
// An option across the whole form even when they're side by side: one alone, text in lines, a box to
// paste in, a switch, a row of buttons.
const fullWidth = (o, n) => n <= 1 || o.type === 'lines' || o.type === 'paste' || o.type === 'check' || !!o.buttons
const asFile = (blob) => { const p = window.bridgeApp?.pathOf?.(blob); return p ? { file: p, name: blob.name, size: blob.size } : { blob, name: blob.name, size: blob.size } }

// Esc closes a form, wherever the focus is. (Listened for once: a listener put back as the window
// redraws, which Esc itself can make it do, misses the very key that made it.)
function useEscape(onClose) {
  const ref = useRef(onClose)
  ref.current = onClose
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); ref.current() } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [])
}
// Its first empty field to type in, ready as it opens (a local tool's text, a job's folder); not on
// a touch screen, where the keyboard would come up over the form.
function useFirstField(ref, on = true) {
  useEffect(() => {
    if (!on || window.matchMedia?.('(pointer: coarse)').matches) return
    const all = [...(ref.current?.querySelectorAll('textarea, input:not([type=checkbox]):not([type=file]):not([type=number])') || [])]
    ;(all.find((x) => !x.value) || all[0])?.focus()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
}

// What's wrong before it can run, or null.
function problem(tool, files, v) {
  if (tool.files !== 'none' && !files.length && !tool.optionalFiles) return tool.files === 'join' ? t('Add the files to use.') : t('Add a file to use.')
  if (tool.optionalFiles && !files.length) {
    const alt = (tool.opts || []).find((o) => o.orFiles && shows(o, v))
    if (alt && !String(v[alt.id] ?? '').trim()) return t('Add a file or fill in {field}.', { field: t(alt.label) })
  }
  if (tool.files === 'join' && files.length < (tool.min || 1)) return tool.max === tool.min ? t('Add {n} files.', { n: tool.min }) : t('Add at least {n} files.', { n: tool.min })
  if (tool.max && files.length > tool.max) return t('{name} takes {n} files at a time.', { name: t(tool.name), n: tool.max })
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
  const [typed, setTyped] = useState(() => starts(tool)) // a local tool's fields, with no file
  const [kept, setKept] = useState(null) // the work it was left with, once it's back
  const ready = useRef(false) // what was kept has been looked for (so an empty form doesn't write over it)
  const touched = useRef(false) // changed by you (then what was kept doesn't come back over it)
  const opened = useRef({ files, v, typed }) // the form as it opened
  const fromKept = useRef(false) // its files came back with what was kept (not given, nor added)
  const [wide, setWide] = useState(() => { try { return localStorage.getItem(WIDE_KEY) === '1' } catch { return false } })
  const toggleWide = () => setWide((w) => { try { localStorage.setItem(WIDE_KEY, w ? '0' : '1') } catch { /* no storage: this time only */ } return !w })
  const jobs = useJobs()
  const job = jobOf(jobs, jobId)
  // Closed: what it finished in the form has been seen, and doesn't come up again in the tray.
  const close = () => { if (job && job.state !== 'running') forget(job.id); onClose() }
  const pickRef = useRef(null)
  const box = useRef(null)
  const langs = useMemo(() => (tool.opts || []).some((o) => o.type === 'language') ? langList() : [], [tool])
  const here = onThisComputer()
  const blocked = tool.note?.blocked
  const wrong = problem(tool, files, v)

  // Esc closes it (while it runs, it carries on in the tray).
  useEscape(close)

  // As it was left: its options and what was typed, and its files when it was opened with none.
  useEffect(() => {
    let dead = false
    keptFor(tool.id, machine).then((w) => {
      if (dead) return
      if (w && !touched.current) {
        setV({ ...defaults(tool), ...w.opts })
        setTyped({ ...starts(tool), ...w.typed })
        if (!given.length && w.files?.length) { fromKept.current = true; setFiles(w.files.map((f) => ({ ...f, key: keyOf(f) }))) }
        setKept(w)
      }
      ready.current = true
    })
    return () => { dead = true }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // ...and kept as it changes, and at once as it closes (its Close, Cancel or Esc, a click outside it).
  // A change made while what was kept is still being looked for (a slow link) is kept too: it's yours,
  // and what was kept doesn't come back over it.
  useEffect(() => {
    const o = opened.current
    if (!ready.current && (files !== o.files || v !== o.v || typed !== o.typed)) touched.current = true
    if (ready.current || touched.current) keepWork(tool.id, { files, opts: v, typed }, machine)
  }, [files, v, typed]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { keepNow(tool.id) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const afresh = () => {
    clearKept(tool.id, machine).catch(() => {})
    setV(defaults(tool))
    setTyped(starts(tool))
    if (!given.length) { setFiles([]); fromKept.current = false }
    setKept(null)
  }

  // The same folder's other files of a kind it takes, for a tool that makes several into one.
  const first = files.find((f) => f.root != null && f.path != null)
  useEffect(() => {
    if (tool.files !== 'join' || !first) { setNear(null); return }
    const dir = first.path.includes('/') ? first.path.slice(0, first.path.lastIndexOf('/')) : ''
    apiOn(first.machine || null, `/files/list?root=${encodeURIComponent(first.root)}&path=${encodeURIComponent(dir)}`)
      .then((d) => setNear((d.entries || []).filter((e) => !e.dir && fits(tool, [e.name], tool)).map((e) => ({ root: first.root, path: e.path, name: e.name, size: e.size, machine: first.machine || null }))), () => setNear(null))
  }, [tool, first?.root, first?.path]) // eslint-disable-line react-hooks/exhaustive-deps

  const add = (list) => { fromKept.current = false; setFiles((fs) => { const have = new Set(fs.map((f) => f.key)); return [...fs, ...list.map((f) => ({ ...f, key: keyOf(f) })).filter((f) => !have.has(f.key))] }) }
  const move = (i, d) => setFiles((fs) => { const n = [...fs]; const j = i + d; if (j < 0 || j >= n.length) return fs; [n[i], n[j]] = [n[j], n[i]]; return n })
  const accept = (tool.takes || []).includes('*') ? undefined : (tool.takes || []).map((x) => `.${x}`).join(',')
  const run = async () => {
    if (wrong || blocked || busy) return
    setBusy(true); setErr(null)
    try {
      const j = await runTool({ id: tool.id, files, opts: v, door, machine: files.find((f) => f.machine)?.machine || machine })
      setJobId(j.id)
      onJob?.(j.id)
    } catch (e) { setErr({ why: e.message, fix: e.data?.fix || null }) } finally { setBusy(false) }
  }
  const onKey = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !(tool.local && !files.length)) { e.preventDefault(); run() } }
  const uploads = files.some((f) => f.blob || f.upload)
  // A local tool that only reads its files (Hash a File, Count Words, Compare Two Texts) says what it
  // found as the form opens with them, or as you add them; not with files that only came back with
  // what was kept (its button runs it).
  const ran = useRef(false)
  useEffect(() => { if (tool.local && tool.reads && files.length && !fromKept.current && !wrong && !blocked && !ran.current) { ran.current = true; run() } }) // eslint-disable-line react-hooks/exhaustive-deps
  const instant = tool.local && !files.length && !job
  const shownOpts = (tool.opts || []).filter((o) => shows(o, v))
  useFirstField(box, instant)

  return createPortal(
    <div className="modal-backdrop tl-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div ref={box} className={`modal tl-dialog${wide ? ' tl-wide' : ''}`} role="dialog" aria-label={t(tool.name)} onKeyDown={onKey} onInput={() => { touched.current = true }} data-tool={tool.id}>
        <header className="modal-head">
          <span className="tl-head-ico" data-c={tool.color || groupColor(tool.group)}><Icon name={tool.icon} size={16} /></span>
          <h3>{t(tool.name)}</h3>
          <span className="tl-head-group muted small">{groupName(cat, tool.group)}</span>
          <button type="button" className="win-btn tl-wide-btn" onClick={toggleWide} aria-pressed={wide} aria-label={wide ? t('Narrower') : t('Wider')} title={wide ? t('Narrower') : t('Wider')}><Icon name={wide ? 'shrink' : 'maximize'} size={13} /></button>
          <button type="button" className="win-btn" onClick={close} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={14} /></button>
        </header>
        <p className="tl-about muted">{t(tool.about)}</p>
        {kept && !job && <p className="tl-kept-note muted small" role="status"><Icon name="clock" size={12} /><span>{t('As you left it, {when}.', { when: ago(kept.at) })}</span><button type="button" className="link-btn" onClick={afresh}>{t('Start Afresh')}</button></p>}

        {instant && <Instant tool={tool} f={typed} setF={setTyped} v={v} setV={setV} onClose={close} onChoose={tool.files !== 'none' ? () => pickRef.current?.click() : null} />}
        {instant && tool.files !== 'none' && <input ref={pickRef} type="file" hidden multiple={tool.files !== 'one'} accept={accept} onChange={(e) => { const l = [...(e.target.files || [])]; e.target.value = ''; add(l.map(asFile)) }} />}
        {!job && !instant && (
          <>
            {tool.files !== 'none' && (
              <div className="tl-files" aria-label={t('Files')}>
                <span className="na-label">{tool.files === 'join' ? t('Files, in order') : t('Files')}</span>
                {files.length > 0 && (
                  <ul className="tl-file-list">
                    {files.map((f, i) => (
                      <li key={f.key} className="tl-file">
                        <Icon name={PICTURES.includes(extOf(f.name)) ? 'image' : 'file'} size={13} />
                        <span className="tl-file-name" title={f.name}>{f.name}</span>
                        {f.size != null && <span className="muted small">{pretty(f.size)}</span>}
                        {tool.files === 'join' && files.length > 1 && (
                          <span className="tl-file-order">
                            <button type="button" className="win-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label={t('Move {name} up', { name: f.name })} title={t('Move up')}><Icon name="up" size={12} /></button>
                            <button type="button" className="win-btn" disabled={i === files.length - 1} onClick={() => move(i, 1)} aria-label={t('Move {name} down', { name: f.name })} title={t('Move down')}><Icon name="down" size={12} /></button>
                          </span>
                        )}
                        <button type="button" className="win-btn" onClick={() => setFiles((fs) => fs.filter((x) => x.key !== f.key))} aria-label={t('Remove {name}', { name: f.name })} title={t('Remove')}><Icon name="x" size={12} /></button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="tl-add">
                  {(tool.files !== 'one' || !files.length) && (!tool.max || files.length < tool.max) && <button type="button" className="btn small" onClick={() => pickRef.current?.click()}><Icon name="plus" size={12} /> {files.length ? t('Add files…') : tool.files === 'one' ? t('Choose a file…') : t('Choose files…')}</button>}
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
            {shownOpts.length > 0 && (
              <div className="tl-opts">
                {shownOpts.map((o) => <div key={o.id} className={fullWidth(o, shownOpts.length) ? 'tl-opt full' : 'tl-opt'}><Field o={o} v={v[o.id]} set={(x) => setV((s) => ({ ...s, [o.id]: x }))} langs={langs} /></div>)}
              </div>
            )}
            {tool.note && <p className={`tl-note small ${blocked ? 'warn' : 'muted'}`}><Icon name={blocked ? 'alert' : 'info'} size={12} /> <span>{tool.note.text}{tool.note.fix ? ` ${tool.note.fix}` : ''}</span></p>}
            {err && <div className="tl-error" role="alert"><b>{err.why}</b>{err.fix && <span className="muted small">{err.fix}</span>}</div>}
            <footer className="modal-foot">
              <span className="muted small tl-where">{tool.files === 'none' ? '' : tool.reads ? t('It only reads them: nothing is made or changed.') : uploads ? t('New files go in Downloads on the computer ({where}); this device\'s own stay as they are.', { where: cat?.downloads || '~/Downloads' }) : t('New files go beside the originals, never over them.')}</span>
              <button type="button" className="btn small" onClick={close}>{t('Cancel')}</button>
              <button type="button" className="btn small primary" disabled={!!wrong || blocked || busy} title={wrong || undefined} onClick={run}>{busy ? t('Starting…') : t(tool.name)}</button>
            </footer>
          </>
        )}
        {job && <JobView job={job} here={here} onBack={() => { setJobId(null); if (tool.local && tool.reads) { setFiles([]); ran.current = false } }} onClose={close} />}
      </div>
    </div>,
    document.body,
  )
}

// A job, as the form and the tray show it: how far it's got, then what it made or why not.
export function JobView({ job, here, onBack = null, onClose = null, compact = false }) {
  const [said, setSaid] = useState(null)
  const [sharingOut, setSharingOut] = useState(null) // Share, on a phone: one it made, to the phone's share sheet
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
        {slow && <p className="muted small tl-done-note">{t('The first time, this computer gets its reader of words and pictures ready, which can take a minute or two.')}</p>}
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
                {!o.folder && !here && canShareOut() && <button type="button" className="btn small" onClick={() => setSharingOut(o)}><Icon name="export" size={12} /> {t('Share')}</button>}
                {!o.folder && here && <button type="button" className="win-btn" onClick={() => bring(o)} aria-label={t('Download {name}', { name: o.name })} title={t('Download')}><Icon name="download" size={14} /></button>}
              </span>
            </li>
          ))}
          {compact && job.outputs.length > 2 && <li className="muted small">{t('and {n} more', { n: job.outputs.length - 2 })}</li>}
        </ul>
      )}
      {job.data && !compact && <Found job={job} />}
      {job.text && !job.data && !compact && (
        <div className="tl-text">
          <pre>{job.text}</pre>
          <button type="button" className="btn small" onClick={copy}><Icon name="copy" size={12} /> {t('Copy')}</button>
        </div>
      )}
      {job.text && compact && !job.outputs.length && <p className="muted small tl-done-note tl-clip">{job.text.split('\n')[0]}</p>}
      {job.notes.map((n, i) => <p key={i} className="muted small tl-done-note">{n}</p>)}
      {!job.outputs.length && !job.notes.length && !job.text && !job.data && <p className="muted small">{t('Done.')}</p>}
      {said && <p className="small tl-said" role="status">{said}</p>}
      {sharingOut && <ShareOut title={t('Share {name}', { name: sharingOut.name })} auto onClose={() => setSharingOut(null)}
        items={[{ key: 'out', icon: 'file', label: sharingOut.name, sub: pretty(sharingOut.size), size: sharingOut.size, item: { what: 'result', name: sharingOut.name, type: typeOf(sharingOut.name), size: sharingOut.size, url: outputUrl(job, sharingOut) } }]} />}
      {!compact && <footer className="modal-foot">{onBack && <button type="button" className="btn small" onClick={onBack}>{READS.has(job.tool) ? t('Another') : t('Run again')}</button>}<button type="button" className="btn small primary" onClick={onClose}>{t('Done')}</button></footer>}
    </div>
  )
}

// ---------- A job for Chief of Staff ----------
// Its form, as a tool's looks: what Chief of Staff will do, what it needs (a folder, how to name the
// files), filled in from what was picked; and one button that sends Chief of Staff the finished
// words at once and opens it there. Why it couldn't (no Chief of Staff here, a folder that isn't
// there) is said in the form.
function startValues(ask, given) {
  const v = {}
  for (const f of ask.fields || []) {
    if (f.type === 'folder') {
      const d = given.length === 1 && given[0].dir ? given[0] : null
      v[f.id] = !d ? '' : d.full || d.file ? tildePath(d.full || d.file) : d.root === 'home' && d.path ? `~/${d.path}` : ''
    } else if (f.type === 'paths') v[f.id] = { list: given.map((x) => ({ name: x.name, path: x.full || x.file || x.upload || null, root: x.root, rel: x.path, dir: !!x.dir })), typed: '' }
    else v[f.id] = f.default ?? ''
  }
  return v
}
function askProblem(ask, v, folders) {
  for (const f of ask.fields || []) {
    const x = v[f.id]
    if (f.type === 'paths') {
      if (f.required && !x.list.length && !x.typed.trim()) return t('{field} is needed.', { field: t(f.label) })
      if (!pathsOk(f, x)) return t('That isn\'t one of the kinds it opens.')
      continue
    }
    if (f.required && !String(x ?? '').trim()) return t('{field} is needed.', { field: t(f.label) })
    if (f.type === 'folder' && String(x).trim() && folders[f.id] && !folders[f.id].exists && !folders[f.id].denied) return t('There\'s no folder there.')
  }
  return null
}
export function AskForm({ cat, ask, files: given = [], onClose }) {
  const [v, setV] = useState(() => startValues(ask, given))
  const [folders, setFolders] = useState({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const wrong = askProblem(ask, v, folders)
  const set = (id) => (x) => setV((s) => ({ ...s, [id]: x }))
  const box = useRef(null)
  useEscape(onClose)
  useFirstField(box)
  const send = async () => {
    if (wrong || busy) return
    setBusy(true)
    setErr(null)
    try { await askChief(ask, v); onClose() } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return createPortal(
    <div className="modal-backdrop tl-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={box} className="modal tl-dialog" role="dialog" aria-label={t(ask.name)} data-ask={ask.id} onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); send() } }}>
        <header className="modal-head">
          <span className="tl-head-ico ask" data-c={ask.color || groupColor(ask.group)}><Icon name={ask.icon} size={16} /></span>
          <h3>{t(ask.name)}</h3>
          <span className="tl-head-group muted small">{groupName(cat, ask.group)}</span>
          <button type="button" className="win-btn" onClick={onClose} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={14} /></button>
        </header>
        <p className="tl-about muted">{t(ask.about)}</p>
        <form className="tl-ask" onSubmit={(e) => { e.preventDefault(); send() }}>
          {(ask.fields || []).map((f) => (f.type === 'folder' ? <FolderField key={f.id} f={f} value={v[f.id]} set={set(f.id)} onState={(st) => setFolders((m) => ({ ...m, [f.id]: st }))} />
            : f.type === 'paths' ? <PathsField key={f.id} f={f} value={v[f.id]} set={set(f.id)} />
              : <Field key={f.id} o={f} v={v[f.id]} set={set(f.id)} langs={[]} />))}
          {err && <div className="tl-error" role="alert"><b>{err}</b></div>}
          <footer className="modal-foot">
            <span className="muted small tl-where">{t('Chief of Staff does it, in its chat.')}</span>
            <button type="button" className="btn small" onClick={onClose}>{t('Cancel')}</button>
            <button type="submit" className="btn small primary" disabled={!!wrong || busy} title={wrong || undefined}><Icon name="helm" size={12} /> {busy ? t('Sending…') : t('Ask Chief of Staff')}</button>
          </footer>
        </form>
      </div>
    </div>,
    document.body,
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
  const tools = toolsFor(cat, files, { any: true }).filter((x) => !q || `${t(x.name)} ${x.name} ${x.words || ''}`.toLowerCase().includes(q.toLowerCase()))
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
          {asks.map((x) => item({ kind: 'ask', x }, t(x.name), t(x.about), x.icon, true))}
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
