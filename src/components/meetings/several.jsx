import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, refetch, onThisComputer, viaRelay } from '../../api.js'
import { download } from '../../download.js'
import { t, locale } from '../../i18n/index.js'
import ShareOut from '../../share/ShareOut.jsx'
import { canShareOut } from '../../share/out.js'
import { whiteboards as studioHere } from '../whiteboard/links.js'
import { Dialog } from './tools.jsx'
import { length } from './recording.jsx'
import { makeExportMany, keepExportMany, studioExportMany, leftOut, tilde, revealLabel } from './exporting.js'

// Several meetings selected in a list (bulk.jsx), together:
//   Export… one document of them, in the order they happened (exporting.js makeExportMany, the
//     server's meetings.js exportMany): a contents list, then each meeting with its summary, notes,
//     action items, decisions and full transcript, its screenshots where they were taken. As PDF,
//     Word or Markdown, as one meeting's export is, kept on the computer beside your notes; on a
//     phone, to its share sheet (share/ShareOut.jsx); or a Studio document of it to edit. It says how
//     far it's got, and Cancel stops it, at once, until the computer is writing the file (Saving…),
//     which can't be taken back: then there's no Cancel, and what it wrote is said.
//   Send to Chief of Staff: into its message box as mentions, as @ puts several there (Composer.jsx),
//     for a question of yours, and nothing is sent until you send it. More than AT_MAX are one
//     document attached instead (meetings.js forAgentsMany), which the agent reads as it needs
//     rather than taking every meeting in whole.
// Up to MANY at once, either way, and it says so past that.

export const MANY = 20 // meetings.js MANY
export const AT_MAX = 10 // the meetings @ mentions at once (Composer.jsx TICK_MAX)
export const inOrder = (items) => [...items].sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt))
const pad = (n) => String(n).padStart(2, '0')
const ymd = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
// The file's name, as the computer names it (meetings.js manyName; a file's name stays English).
const nameOf = (list) => { const a = ymd(list[0].startedAt); const z = ymd(list.at(-1).startedAt); return `Meetings ${a}${a === z ? '' : ` to ${z}`} (${list.length})` }
const whenOf = (m) => {
  const d = new Date(m.startedAt)
  const on = d.toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined })
  return [on, d.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }), m.seconds ? length(m.seconds) : null].filter(Boolean).join(' · ')
}
const TYPES = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', md: 'text/markdown' }

// ---------- Export… ----------
export function ExportMany({ items, onClose }) {
  const list = inOrder(items)
  const ids = list.map((x) => x.id)
  const n = list.length
  const over = n > MANY
  const phone = canShareOut()
  const here = onThisComputer()
  const [job, setJob] = useState(null) // { what, step, done, total }
  const [said, setSaid] = useState(null) // { text, error, act }
  const [share, setShare] = useState(null) // a format, to the phone's share sheet
  const [made, setMade] = useState(null) // how far that one's got, in words
  const stop = useRef(null)
  const live = useRef(true)
  useEffect(() => () => { live.current = false; stop.current?.abort() }, [])
  const progress = (p) => { if (live.current) setJob((j) => (j ? { ...j, ...p } : j)) }

  // Saved on the computer (the notes folder), or on a browser elsewhere downloaded to it; Open in
  // Studio makes a Word file into Studio's own folder and opens it there.
  const go = async (what) => {
    if (job || over) return
    const ctl = new AbortController()
    stop.current = ctl
    setSaid(null)
    setJob({ what, step: 'reading', done: 0, total: n })
    try {
      if (what === 'md') {
        if (viaRelay) {
          const r = await api('/meetings/many/markdown', { method: 'POST', body: { ids } })
          download(new TextEncoder().encode(r.text), r.name, TYPES.md)
          setSaid({ text: t('Downloading {name} to this device.', { name: r.name }) })
          return
        }
        progress({ step: 'saving', done: n })
        const r = await api('/meetings/many/markdown', { method: 'POST', body: { ids, save: true } })
        const at = here ? t('Saved to {path}', { path: tilde(r.file) }) : t('Saved on your computer to {path}', { path: tilde(r.file) })
        setSaid({ text: r.pictures ? `${at} ${r.pictures === 1 ? t('Its picture is in a folder beside it.') : t('Its {n} pictures are in a folder beside it.', { n: r.pictures })}` : at, act: here ? reveal('md') : null })
        return
      }
      const r = await makeExportMany(ids, what === 'studio' ? 'docx' : what, { signal: ctl.signal, onProgress: progress })
      if (what === 'studio') {
        progress({ step: 'saving' })
        const o = await studioExportMany(ids, r.data)
        window.dispatchEvent(new CustomEvent('bridge-open-studio', { detail: { root: o.root, path: o.path } }))
        onClose()
        return
      }
      if (viaRelay) {
        download(r.data, r.name, r.type)
        setSaid({ text: [leftOut(r), t('Downloading {name} to this device.', { name: r.name })].filter(Boolean).join(' '), error: !!r.lost })
        return
      }
      progress({ step: 'saving' })
      const k = await keepExportMany(ids, what, r.data)
      setSaid({ text: [leftOut(r), here ? t('Saved to {path}', { path: tilde(k.file) }) : t('Saved on your computer to {path}', { path: tilde(k.file) })].filter(Boolean).join(' '), error: !!r.lost, act: here ? reveal(what) : null })
    } catch (e) {
      if (!live.current) return
      const pdf = what === 'pdf'
      setSaid(e?.name === 'AbortError' ? { text: t('Stopped. Nothing was saved.') }
        : { error: true, text: e.saving ? (pdf ? t("Couldn't save the PDF: {error}", { error: e.message }) : t("Couldn't save the Word file: {error}", { error: e.message }))
          : what === 'md' ? t("Couldn't save the Markdown: {error}", { error: e.message }) : what === 'studio' ? t("Couldn't make the Studio document: {error}", { error: e.message })
            : pdf ? t("Couldn't make the PDF: {error}", { error: e.message }) : t("Couldn't make the Word file: {error}", { error: e.message }) })
    } finally {
      if (stop.current === ctl) stop.current = null
      if (live.current) setJob(null)
    }
  }
  const reveal = (format) => ({ label: revealLabel(), run: () => api('/meetings/many/reveal', { method: 'POST', body: { format } }).catch((e) => setSaid({ error: true, text: e.message })) })

  // On a phone: made here (Markdown on the computer), then the phone's share sheet.
  const shareItem = (format) => {
    const name = `${nameOf(list)}.${format}`
    const make = format === 'md'
      ? async () => new TextEncoder().encode((await api('/meetings/many/markdown', { method: 'POST', body: { ids } })).text)
      : async (signal) => {
        const r = await makeExportMany(ids, format, { signal, onProgress: (p) => live.current && setMade(stepWords(format, p)) })
        return { data: r.data, note: leftOut(r) || null }
      }
    return {
      key: format, icon: format === 'pdf' ? 'file' : format === 'docx' ? 'doc' : 'download',
      label: format === 'pdf' ? t('As PDF') : format === 'docx' ? t('As Word') : t('As Markdown'),
      sub: n === 1 ? t('1 meeting, in one document') : t('{n} meetings, in one document', { n }), size: 0,
      item: { what: 'meeting', name, type: TYPES[format], make, ...(format === 'md' ? {} : { keep: async () => (await keepExportMany(ids, format, (await makeExportMany(ids, format)).data)).url }) },
    }
  }
  const stepWords = (what, j) => (j.step === 'reading' ? (n === 1 ? t('Reading the meeting…') : t('Reading {n} meetings…', { n }))
    : j.step === 'meeting' ? t('Meeting {i} of {n}: {title}', { i: j.done + 1, n: j.total, title: list[j.done]?.title || '' })
      : j.step === 'writing' ? (what === 'pdf' ? t('Writing the PDF…') : t('Writing the Word file…'))
        : t('Saving…'))
  const pct = (j) => (j.step === 'reading' ? 4 : j.step === 'meeting' ? Math.round(((j.done + 0.5) / (j.total + 1)) * 100) : j.step === 'writing' ? Math.round((j.total / (j.total + 1)) * 100) : 100)

  if (share) return <ShareOut title={n === 1 ? t('Share 1 meeting') : t('Share {n} meetings', { n })} items={[shareItem(share)]} auto note={made} onClose={() => { setShare(null); setMade(null) }} />
  // The formats by their own names, the same in every language (t('Word') is Dictation's word for a word).
  const FORMATS = [{ f: 'pdf', icon: 'file', label: 'PDF' }, { f: 'docx', icon: 'doc', label: 'Word' }, { f: 'md', icon: 'download', label: 'Markdown' }]
  return (
    <Dialog title={n === 1 ? t('Export 1 meeting') : t('Export {n} meetings', { n })} onClose={() => { stop.current?.abort(); onClose() }}>
      <div className="mt-fix mt-many">
        <p className="muted small">{t('One document, in the order they happened: a contents list, then each meeting with its summary, notes, action items, decisions and full transcript, and its screenshots where they were taken.')}</p>
        {over
          ? <p className="error-text small" role="alert">{t('Up to {max} meetings go in one document, and {n} are selected. Clear a few, or export them in two goes.', { max: MANY, n })}</p>
          : (
            <ol className="mt-many-list" aria-label={t('In this order')}>
              {list.map((m) => <li key={m.id}><b>{m.title}</b><span className="muted small">{whenOf(m)}</span></li>)}
            </ol>
          )}
        <div className="mt-many-acts" role="group" aria-label={phone ? t('Share as') : viaRelay ? t('Download as') : t('Save as')}>
          <span className="muted small mt-many-as" aria-hidden="true">{phone ? t('Share as') : viaRelay ? t('Download as') : t('Save as')}</span>
          {FORMATS.map(({ f, icon, label }) => (
            <button key={f} type="button" className="btn small" data-format={f} disabled={!!job || over} onClick={() => (phone ? (setSaid(null), setShare(f)) : go(f))}>
              <Icon name={job?.what === f ? 'refresh' : icon} size={12} className={job?.what === f ? 'spin' : ''} /> {label}
            </button>
          ))}
        </div>
        {studioHere && (
          <div className="mt-many-studio">
            <button type="button" className="btn small" data-format="studio" disabled={!!job || over} onClick={() => go('studio')}>
              <Icon name={job?.what === 'studio' ? 'refresh' : 'layers'} size={12} className={job?.what === 'studio' ? 'spin' : ''} /> {t('Open in Studio')}
            </button>
            <span className="muted small">{t('As a Word document in Studio, to edit, with every version kept.')}</span>
          </div>
        )}
        {job && (
          <div className="mt-many-job" role="status">
            <span className="mt-many-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct(job)} aria-label={t('Making the document')}><i style={{ width: `${pct(job)}%` }} /></span>
            <span className="mt-many-step">
              <span className="muted small">{stepWords(job.what, job)}</span>
              <button type="button" className="btn small" onClick={() => stop.current?.abort()} disabled={job.step === 'saving'}>{t('Cancel')}</button>
            </span>
          </div>
        )}
        {said && <p className={`small mt-many-said${said.error ? ' error-text' : ' muted'}`} role={said.error ? 'alert' : 'status'}>{said.text}{said.act && <> <button type="button" className="link-btn" onClick={said.act.run}>{said.act.label}</button></>}</p>}
        <div className="mt-dialog-acts">
          <button type="button" className="ghost-btn" onClick={() => { stop.current?.abort(); onClose() }}>{t('Close')}</button>
        </div>
      </div>
    </Dialog>
  )
}

// ---------- Send to Chief of Staff ----------
// Chief of Staff's main thread, started first if it isn't running (as Tools' Ask Chief of Staff
// does: tools/toolsapi.js askChief): its pane.
async function chiefPane() {
  const f = await api('/fleet')
  let pane = (f.agents.find((a) => a.chief && a.thread?.main) || f.agents.find((a) => a.chief))?.paneId || null
  if (!pane) pane = (await api('/chief/launch', { method: 'POST' })).paneId
  if (!pane) throw new Error(t("Chief of Staff couldn't start."))
  return pane
}
// A file as the message box mentions it (Composer.jsx mentionText): quoted when it has a space.
const atPath = (p) => (/\s/.test(p) ? `@"${p}"` : `@${p}`)
// Into Chief of Staff's message box (its draft, kept in this browser, which an open one takes at once:
// Composer.jsx listens for bridge-draft), after what's there, then Chief of Staff opens at its Chat.
// Each meeting as the file @ gives an agent, in the order they happened (one already there isn't put
// in twice); asOne: the one file of them all, attached. Nothing is sent. -> { n, asOne, missed }.
export async function toChief(items, { asOne = false } = {}) {
  const list = inOrder(items)
  if (list.length > MANY) throw new Error(t('Up to {max} meetings go to Chief of Staff at once, and {n} are selected. Clear a few first.', { max: MANY, n: list.length }))
  const pane = await chiefPane()
  const paths = []
  const files = []
  const missed = []
  if (asOne) {
    const r = await api('/meetings/many/for-agents', { method: 'POST', body: { ids: list.map((x) => x.id) } })
    files.push({ name: r.name, path: r.path, image: false, size: r.size })
  } else {
    for (const m of list) {
      try { paths.push((await api(`/meetings/${encodeURIComponent(m.id)}/for-agents`, { method: 'POST' })).path) } catch (e) { missed.push(t('{title}: {error}', { title: m.title, error: e.message })) }
    }
    if (!paths.length) throw new Error(missed.join(' · '))
  }
  const key = `cc-draft-${pane}`
  let d = { text: '', files: [] }
  try { d = { ...d, ...JSON.parse(localStorage.getItem(key) || 'null') } } catch { /* none kept */ }
  const words = [...new Set(paths)].map(atPath).filter((w) => !` ${d.text} `.includes(` ${w} `))
  if (words.length) d.text = `${d.text.trim() ? d.text.replace(/\s*$/, ' ') : ''}${words.join(' ')} `
  d.files = [...(d.files || []), ...files.filter((f) => !(d.files || []).some((x) => x.path === f.path))]
  try { localStorage.setItem(key, JSON.stringify(d)) } catch { throw new Error(t("This browser won't keep a message for Chief of Staff, so the meetings couldn't go in its message box.")) }
  window.dispatchEvent(new CustomEvent('bridge-draft', { detail: { pane } }))
  window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: pane, view: 'chat' } }))
  refetch('/fleet')
  // Its box, once it's there, with the caret after them, for the question.
  const end = Date.now() + 4000
  const caret = () => {
    const box = document.querySelector(`textarea[data-composer="${CSS.escape(pane)}"]`)
    if (box && box.value.length >= d.text.trimEnd().length) { box.focus({ preventScroll: true }); box.setSelectionRange(box.value.length, box.value.length); return }
    if (Date.now() < end) setTimeout(caret, 100)
  }
  setTimeout(caret, 50)
  return { n: asOne ? list.length : paths.length, asOne, missed }
}
// What it did, in words.
export function chiefPut({ n, asOne, missed = [] }) {
  const ok = asOne ? t("{n} meetings are attached to your message to Chief of Staff, as one document. Ask your question and send it.", { n })
    : n === 1 ? t("The meeting is in Chief of Staff's message box. Ask your question and send it.") : t("{n} meetings are in Chief of Staff's message box. Ask your question and send it.", { n })
  return missed.length ? `${ok} ${missed.length === 1 ? t("One couldn't go in: {why}", { why: missed[0] }) : t("{n} couldn't go in: {why}", { n: missed.length, why: missed.join(' · ') })}` : ok
}

// More than AT_MAX: one document attached instead, said first. Past MANY, it says to clear a few.
export function ChiefMany({ items, onClose, onSend }) {
  const n = items.length
  const over = n > MANY
  return (
    <Dialog title={t('Send {n} meetings to Chief of Staff', { n })} onClose={onClose}>
      <div className="mt-fix mt-confirm">
        {over
          ? <p className="error-text small" role="alert">{t('Up to {max} meetings go to Chief of Staff at once, and {n} are selected. Clear a few first.', { max: MANY, n })}</p>
          : <p>{t("That's more than Chief of Staff takes one by one ({max} at most), so they go in as one document attached to your message: a contents list, then each meeting's summary, notes and transcript. It reads the parts it needs.", { max: AT_MAX })}</p>}
        <p className="muted small">{t('Nothing is sent until you ask your question and send it.')}</p>
        <div className="mt-dialog-acts">
          <button type="button" className="ghost-btn" onClick={onClose} autoFocus>{t('Cancel')}</button>
          {!over && <button type="button" className="btn small primary" onClick={() => { onClose(); onSend() }}><Icon name="paperclip" size={12} /> {t('Attach as one document')}</button>}
        </div>
      </div>
    </Dialog>
  )
}
