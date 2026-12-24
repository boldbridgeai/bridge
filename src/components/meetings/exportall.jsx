import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, apiUrl, onThisComputer, viaRelay } from '../../api.js'
import { download } from '../../download.js'
import { t, tx, locale } from '../../i18n/index.js'
import { SmartPreview } from './smart.jsx'
import ShareOut from '../../share/ShareOut.jsx'
import { canShareOut, WARN } from '../../share/out.js'
import { whiteboards as studioHere } from '../whiteboard/links.js'
import { Dialog } from './tools.jsx'
import { size } from './video.jsx'
import { length } from './recording.jsx'
import { makeExportMany, keepExportMany, studioExportMany, leftOut, tilde, revealLabel } from './exporting.js'

// Export… (the owner, 14 Dec): one dialog for one meeting, several picked (bulk.jsx's bar, a
// meeting's right-click or ⋯) or a folder's (its tab), on a computer and on a phone.
//   Package: a zip with everything in it (the default for several meetings and a folder), made on the
// computer from the files there (server/meetexport.js), or one document (as Export… made before: the
// page makes it, exporting.js makeExportMany). Format: Word (the default), PDF or Markdown.
//   What goes in, each a tick-box with its size: the combined summary (two meetings or more, with a
// Preview), the summary (the Smart Summary where smart-summary's is here), the transcript with its
// screenshots where they were taken, your notes, and in a zip the screenshots and pictures as files,
// the screen videos (Smaller videos in the zip: Reduce Size's way, on copies) and the sound (off to
// start with). Only what these meetings have is offered. The total, and where it goes, update as they
// change; too big for the room on the disk, it says so and saves nothing.
//   Smart Summaries missing are written first: it says how many and with which model before you
// start, or that none can be and their own summaries go in instead.
//   How it's going by step and meeting ("Writing Smart Summaries 2 of 3", "Adding videos 1.2 of 3.4
// GB"); Cancel stops at once and nothing half-made is left. Then what was saved and where, with Show
// in Finder and Open, and anything left out, and Done in Save's place (until a choice changes).
//   On a phone: the same choices; the zip is made on the computer, then comes to the phone's share
// sheet (ShareOut.jsx) with how far it's got. Over 100 MB it asks first, offering Save on the computer
// instead. One document is made on the phone, as before.

const PARTS = ['combined', 'summary', 'transcript', 'notes', 'pictures', 'videos', 'sound']
const ZIP_ONLY = ['pictures', 'videos', 'sound']
const ICONS = { combined: 'layers', summary: 'sparkle', transcript: 'doc', notes: 'edit', pictures: 'image', videos: 'video', sound: 'volume' }
// The formats by their own names, the same in every language (t('Word') is Dictation's word for a word).
const FORMATS = [{ f: 'docx', icon: 'doc', label: 'Word' }, { f: 'pdf', icon: 'file', label: 'PDF' }, { f: 'md', icon: 'download', label: 'Markdown' }]
const TYPES = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', md: 'text/markdown', zip: 'application/zip' }
const SAVE = { docx: tx('Save as Word'), pdf: tx('Save as PDF'), md: tx('Save as Markdown') }
const sum = (list, f) => list.reduce((a, x) => a + (Number(f(x)) || 0), 0)
const whenOf = (m) => {
  const d = new Date(m.startedAt)
  const on = d.toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined })
  return [on, d.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }), m.seconds ? length(m.seconds) : null].filter(Boolean).join(' · ')
}

export default function ExportDialog({ items = [], folder = null, onClose }) {
  const ids = useMemo(() => items.map((x) => x.id), [items])
  const which = folder ? { folder } : { ids }
  const phone = canShareOut()
  const here = onThisComputer()
  const [plan, setPlan] = useState(null)
  const [err, setErr] = useState(null)
  const [pkg, setPkg] = useState(folder || items.length > 1 ? 'zip' : 'doc')
  const [format, setFormat] = useState('docx')
  const [parts, setParts] = useState({ combined: true, summary: true, transcript: true, notes: true, pictures: true, videos: true, sound: false })
  const [smaller, setSmaller] = useState(false)
  const [preview, setPreview] = useState(null) // null | 'loading' | { markdown, smart, write } | { error }
  const [job, setJob] = useState(null) // { kind: 'zip', ...the computer's } | { kind: 'doc', what, step, done, total }
  const [said, setSaid] = useState(null) // { text, error, acts, notes }
  const [asking, setAsking] = useState(false) // a phone: a zip this big, asked first
  const [share, setShare] = useState(null) // a phone: what goes to its share sheet
  const [made, setMade] = useState(null) // a phone: how far one document's got, in words
  // Saved: Done in Save's place (Show in Finder and Open beside what it says), until a choice changes.
  const [saved, setSaved] = useState(false)
  const live = useRef(true)
  const stop = useRef(null) // one document's
  const poll = useRef(null)
  const zipJob = useRef(null)
  const askRef = useRef(null)
  // What goes in and how big (asked again once a zip is made: the Smart Summaries it wrote are there).
  const look = () => api('/meetings/export/plan', { method: 'POST', body: which }).then((p) => { if (live.current) setPlan(p) }, (e) => live.current && setErr(e.message))
  useEffect(() => { if (asking) askRef.current?.scrollIntoView?.({ block: 'nearest' }) }, [asking])
  useEffect(() => { setSaved(false) }, [pkg, format, parts, smaller])
  useEffect(() => {
    look()
    return () => {
      live.current = false
      clearInterval(poll.current)
      stop.current?.abort()
      if (zipJob.current) api(`/meetings/export/${zipJob.current}/cancel`, { method: 'POST' }).catch(() => {})
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const ms = plan?.meetings || []
  const n = plan ? ms.length : folder ? 0 : items.length
  const has = {
    combined: n > 1, summary: true, transcript: ms.some((m) => m.transcript), notes: ms.some((m) => m.notes),
    pictures: ms.some((m) => m.screenshots.n + m.pictures.n), videos: ms.some((m) => m.videos.n), sound: ms.some((m) => m.sound),
  }
  const shown = PARTS.filter((k) => has[k] && (pkg === 'zip' || !ZIP_ONLY.includes(k)))
  const shrinkable = plan?.smaller && pkg === 'zip' && parts.videos && ms.some((m) => m.videos.shrinkable)
  const bytesOf = (k) => {
    if (!plan) return 0
    if (k === 'combined') return plan.combined?.bytes?.[format] || 0
    if (k === 'pictures') return sum(ms, (m) => m.screenshots.bytes + m.pictures.bytes)
    if (k === 'videos') return sum(ms, (m) => (shrinkable && smaller ? m.videos.smaller : m.videos.bytes))
    if (k === 'sound') return sum(ms, (m) => m.sound?.bytes)
    return sum(ms, (m) => m[k]?.[format])
  }
  const ticked = shown.filter((k) => parts[k])
  const total = sum(ticked, bytesOf)
  const tooMany = pkg === 'doc' && plan && n > plan.oneMany
  const noRoom = pkg === 'zip' && plan?.free != null && total + plan.keep > plan.free
  const busy = !!job
  const ready = !!plan && !busy && ticked.length > 0 && !tooMany && !noRoom
  const smartMissing = plan && parts.summary ? plan.smart.missing : 0
  const across = !!plan?.combined?.write && parts.combined && shown.includes('combined')
  const stem = plan ? plan.name.replace(/\.zip$/i, '') : ''
  const pick = (k, v) => setParts((p) => ({ ...p, [k]: v }))
  const dialogOpts = { ...(folder ? { folder } : {}), parts: { ...parts, pictures: false, videos: false, sound: false } }

  // ---------- The zip, made on the computer ----------
  const startZip = async (to = 'computer') => {
    setSaid(null); setAsking(false)
    let j
    const body = { ...which, format, parts: Object.fromEntries(PARTS.map((k) => [k, shown.includes(k) && parts[k]])), smaller: !!(shrinkable && smaller), to }
    // (One cancelled a moment ago is still tidying away what it wrote: started once it has.)
    for (let tries = 0; !j; tries++) {
      try { j = await api('/meetings/export', { method: 'POST', body }) } catch (e) {
        if (e.status === 409 && e.data?.unwinding && tries < 20 && live.current) { await new Promise((r) => setTimeout(r, 300)); continue }
        setSaid({ error: true, text: e.message })
        return
      }
    }
    if (!live.current) { api(`/meetings/export/${j.id}/cancel`, { method: 'POST' }).catch(() => {}); return }
    zipJob.current = j.id
    setJob({ kind: 'zip', ...j })
    clearInterval(poll.current)
    poll.current = setInterval(async () => {
      let now
      try { now = await api(`/meetings/export/${j.id}`) } catch (e) { if (live.current && zipJob.current === j.id) { clearInterval(poll.current); zipJob.current = null; setJob(null); setSaid({ error: true, text: e.message }) } return }
      if (!live.current || zipJob.current !== j.id) return
      if (now.state === 'running') { setJob({ kind: 'zip', ...now }); return }
      clearInterval(poll.current)
      zipJob.current = null
      setJob(null)
      ended(now)
    }, 400)
  }
  const ended = (j) => {
    if (j.state === 'cancelled') { setSaid({ text: t('Stopped. Nothing was saved.') }); return }
    if (j.state === 'failed') { setSaid({ error: true, text: j.error || t("The zip couldn't be made.") }); return }
    look()
    if (j.to === 'phone') { setShare({ zip: { ...j, notes: [...(j.lost ? [j.lost === 1 ? t("A picture couldn't be added, so it isn't in the documents.") : t("{n} pictures couldn't be added, so they aren't in the documents.", { n: j.lost })] : []), ...(j.notes || [])] } }); return }
    const act = (what) => () => api(`/meetings/export/${j.id}/${what}`, { method: 'POST' }).catch((e) => setSaid((s) => ({ ...s, error: true, text: e.message })))
    const lost = j.lost === 1 ? t("A picture couldn't be added, so it isn't in the documents.") : j.lost > 1 ? t("{n} pictures couldn't be added, so they aren't in the documents.", { n: j.lost }) : null
    setSaid({ text: `${here ? t('Saved to {path}', { path: j.file }) : t('Saved on your computer to {path}', { path: j.file })} · ${size(j.bytes)}`, acts: here ? [{ label: revealLabel(), run: act('reveal') }, { label: t('Open'), run: act('open') }] : [], notes: [...(lost ? [lost] : []), ...(j.notes || [])] })
    setSaved(true)
  }
  // Cancel: it stops on the computer now, and what was written there goes.
  const cancelZip = () => {
    const id = zipJob.current
    clearInterval(poll.current)
    zipJob.current = null
    setJob(null)
    setSaid({ text: t('Stopped. Nothing was saved.') })
    if (id) api(`/meetings/export/${id}/cancel`, { method: 'POST' }).catch(() => {})
  }

  // ---------- One document, made here (as Export… made it before) ----------
  const progress = (p) => { if (live.current) setJob((j) => (j?.kind === 'doc' ? { ...j, ...p } : j)) }
  const docIds = () => ms.map((m) => m.id)
  // The Smart Summaries missing written first, and the one across them (server/meetsmart.js: POST
  // /meetings/:id/smart, or /meetings/many/smart for several, which writes each one's first), as the
  // zip has them: how far it's got, Stop with Cancel, and what couldn't be written, said (its own
  // summary goes in instead). -> what to say about it afterwards.
  const smartFirst = async (signal, onStep) => {
    if (!plan.smart.model || !((parts.summary && smartMissing > 0) || across)) return []
    const one = ms.length === 1
    const q = folder ? { folder } : { ids: docIds() }
    const base = one ? `/meetings/${encodeURIComponent(ms[0].id)}/smart` : '/meetings/many/smart'
    const query = one ? '' : `?${folder ? `folder=${encodeURIComponent(folder)}` : `ids=${docIds().map(encodeURIComponent).join(',')}`}`
    const stopIt = () => api(`${base}/stop`, { method: 'POST', body: one ? {} : q }).catch(() => {})
    onStep({ step: 'smart', i: 1, n: one ? 1 : Math.max(1, smartMissing) })
    await api(base, { method: 'POST', body: one ? {} : q })
    for (let tries = 0; ; tries++) {
      if (signal.aborted) { stopIt(); throw Object.assign(new Error('Stopped'), { name: 'AbortError' }) }
      await new Promise((r) => setTimeout(r, 500))
      try { await api(`${base}${query}`); return [] } catch (e) {
        if (e.status !== 404) return [t("The Smart Summary couldn't be written ({error}), so each meeting's own summary went in.", { error: e.message })]
        const w = e.data?.working
        const failed = e.data?.failed?.message || e.data?.error?.message
        if (w) onStep(w.step === 'writing' ? { step: 'combined' } : { step: 'smart', i: Math.min((w.done || 0) + 1, w.of || 1), n: w.of || 1 })
        else if (failed) return [t("The Smart Summary couldn't be written ({error}), so each meeting's own summary went in.", { error: failed })]
        else if (tries > 6) return []
      }
    }
  }
  const saveDoc = async (what) => {
    const ctl = new AbortController()
    stop.current = ctl
    setSaid(null)
    const list = docIds()
    setJob({ kind: 'doc', what, step: 'reading', done: 0, total: list.length })
    try {
      if (what === 'md') {
        if (viaRelay) {
          const r = await api('/meetings/many/markdown', { method: 'POST', body: { ids: list, dialog: true, ...dialogOpts } })
          download(new TextEncoder().encode(r.text), r.name, TYPES.md)
          setSaid({ text: t('Downloading {name} to this device.', { name: r.name }) })
          setSaved(true)
          return
        }
        progress({ step: 'saving', done: list.length })
        const r = await api('/meetings/many/markdown', { method: 'POST', body: { ids: list, save: true, dialog: true, ...dialogOpts } })
        const at = here ? t('Saved to {path}', { path: tilde(r.file) }) : t('Saved on your computer to {path}', { path: tilde(r.file) })
        setSaid({ text: r.pictures ? `${at} ${r.pictures === 1 ? t('Its picture is in a folder beside it.') : t('Its {n} pictures are in a folder beside it.', { n: r.pictures })}` : at, acts: here ? [reveal('md')] : [] })
        setSaved(true)
        return
      }
      const notes = await smartFirst(ctl.signal, progress)
      if (notes.length) setSaid({ text: notes.join(' ') })
      progress({ step: 'reading' })
      const r = await makeExportMany(list, what === 'studio' ? 'docx' : what, { signal: ctl.signal, onProgress: progress, dialog: dialogOpts })
      if (what === 'studio') {
        progress({ step: 'saving' })
        const o = await studioExportMany(list, r.data)
        window.dispatchEvent(new CustomEvent('bridge-open-studio', { detail: { root: o.root, path: o.path } }))
        onClose()
        return
      }
      if (viaRelay) {
        download(r.data, r.name, r.type)
        setSaid({ text: [leftOut(r), t('Downloading {name} to this device.', { name: r.name })].filter(Boolean).join(' '), error: !!r.lost })
        setSaved(true)
        return
      }
      progress({ step: 'saving' })
      const k = await keepExportMany(list, what, r.data, { dialog: dialogOpts })
      setSaid({ text: [leftOut(r), here ? t('Saved to {path}', { path: tilde(k.file) }) : t('Saved on your computer to {path}', { path: tilde(k.file) })].filter(Boolean).join(' '), error: !!r.lost, acts: here ? [reveal(what)] : [], notes })
      setSaved(true)
    } catch (e) {
      if (!live.current) return
      const pdf = what === 'pdf'
      setSaid(e?.name === 'AbortError' ? { text: t('Stopped. Nothing was saved.') }
        : { error: true, text: e.saving ? (pdf ? t("Couldn't save the PDF: {error}", { error: e.message }) : t("Couldn't save the Word file: {error}", { error: e.message }))
          : what === 'md' ? t("Couldn't save the Markdown: {error}", { error: e.message }) : what === 'studio' ? t("Couldn't make the Studio document: {error}", { error: e.message })
            : pdf ? t("Couldn't make the PDF: {error}", { error: e.message }) : t("Couldn't make the Word file: {error}", { error: e.message }) })
    } finally {
      if (stop.current === ctl) stop.current = null
      if (live.current) setJob((j) => (j?.kind === 'doc' ? null : j))
    }
  }
  const reveal = (fmt) => ({ label: revealLabel(), run: () => api('/meetings/many/reveal', { method: 'POST', body: { format: fmt } }).catch((e) => setSaid((s) => ({ ...s, error: true, text: e.message }))) })
  // A phone: one document made here, then its share sheet; Markdown made on the computer.
  const shareDoc = () => {
    const list = docIds()
    const name = `${stem}.${format}`
    const make = format === 'md'
      ? async () => new TextEncoder().encode((await api('/meetings/many/markdown', { method: 'POST', body: { ids: list, dialog: true, ...dialogOpts } })).text)
      : async (signal) => {
        const said1 = live.current && ((p) => setMade(p.step === 'smart' || p.step === 'combined' ? zipWords(p) : docWords(format, { done: 0, total: list.length, ...p })))
        const notes = await smartFirst(signal, (p) => said1 && said1(p))
        const r = await makeExportMany(list, format, { signal, dialog: dialogOpts, onProgress: (p) => live.current && setMade(docWords(format, p)) })
        return { data: r.data, note: [leftOut(r), ...notes].filter(Boolean).join(' ') || null }
      }
    setShare({ doc: { key: format, icon: FORMATS.find((x) => x.f === format).icon, label: name, sub: t('About {size}', { size: size(total) }), size: 0, item: { what: 'meeting', name, type: TYPES[format], make, ...(format === 'md' ? {} : { keep: async () => (await keepExportMany(list, format, (await makeExportMany(list, format, { dialog: dialogOpts })).data, { dialog: dialogOpts })).url }) } } })
  }

  const go = () => {
    if (!ready) return
    if (pkg === 'zip') { if (phone && total > WARN) { setAsking(true); return } startZip(phone ? 'phone' : 'computer'); return }
    if (phone) shareDoc(); else saveDoc(format)
  }
  const close = () => { if (job?.kind === 'zip') cancelZip(); stop.current?.abort(); onClose() }

  // The combined summary, as it would go in.
  const togglePreview = async () => {
    if (preview) { setPreview(null); return }
    setPreview('loading')
    const q = folder ? `folder=${encodeURIComponent(folder)}` : `ids=${ids.map(encodeURIComponent).join(',')}`
    try { const r = await api(`/meetings/export/combined?${q}`); if (live.current) setPreview(r) } catch (e) { if (live.current) setPreview({ error: e.message }) }
  }

  // How far it's got, in words.
  const docWords = (what, j) => (j.step === 'smart' || j.step === 'combined' ? zipWords(j) : j.step === 'reading' ? (j.total === 1 ? t('Reading the meeting…') : t('Reading {n} meetings…', { n: j.total }))
    : j.step === 'meeting' ? t('Meeting {i} of {n}: {title}', { i: j.done + 1, n: j.total, title: ms[j.done]?.title || '' })
      : j.step === 'writing' ? (what === 'pdf' ? t('Writing the PDF…') : t('Writing the Word file…'))
        : t('Saving…'))
  const zipWords = (j) => (j.step === 'smart' ? t('Writing Smart Summaries {i} of {n}', { i: j.i, n: j.n })
    : j.step === 'combined' ? t('Writing the combined summary…')
      : j.step === 'docs' ? (j.i ? t('Writing documents: meeting {i} of {n}', { i: j.i, n: j.n }) : t('Writing the combined summary…'))
        : j.step === 'pictures' ? t('Adding screenshots and pictures: meeting {i} of {n}', { i: j.i, n: j.n })
          : j.step === 'smaller' ? t('Making videos smaller {i} of {n} · {p}', { i: j.i, n: j.n, p: `${Math.round((j.got || 0) * 100)}%` })
            : j.step === 'videos' ? t('Adding videos {got} of {total}', { got: size(j.got), total: size(j.total) })
              : j.step === 'sound' ? t('Adding sound {i} of {n}', { i: j.i, n: j.n })
                : j.step === 'saving' ? t('Finishing the zip…') : t('Starting…'))
  const pct = (j) => (j.kind === 'zip' ? Math.round((j.p || 0) * 100)
    : j.step === 'smart' || j.step === 'combined' ? 3 : j.step === 'reading' ? 4 : j.step === 'meeting' ? Math.round(((j.done + 0.5) / (j.total + 1)) * 100) : j.step === 'writing' ? Math.round((j.total / (j.total + 1)) * 100) : 100)

  const label = (k) => ({
    combined: [t('Combined summary'), t('Across all {n} meetings, at the top', { n })],
    summary: [t('Smart Summary'), n === 1 ? null : t('One for each meeting')],
    transcript: [t('Transcript'), t('With screenshots where they were taken')],
    notes: [t('Your notes'), null],
    pictures: [t('Screenshots and pictures as files'), (() => { const p = sum(ms, (m) => m.screenshots.n + m.pictures.n); return p === 1 ? t('{n} picture', { n: p }) : t('{n} pictures', { n: p }) })()],
    videos: [t('Screen videos'), (() => { const v = sum(ms, (m) => m.videos.n); return v === 1 ? t('1 video') : t('{n} videos', { n: v }) })()],
    sound: [t('Sound'), t('The recording, as one file for each meeting')],
  }[k])
  const title = folder ? t('Export {folder}', { folder }) : n === 1 ? t('Export {title}', { title: ms[0]?.title || items[0]?.title || t('Meeting') }) : t('Export {n} meetings', { n })
  // The Smart Summaries written first, and with which model; or that none can be, and what goes in.
  const model = plan?.smart.model?.name
  const smartFor = (smartMissing > 0 || across) && (model
    ? [smartMissing === 1 ? t("1 meeting has no Smart Summary yet. It's written first, with {model}.", { model }) : smartMissing > 1 ? t("{n} meetings have no Smart Summary yet. They're written first, with {model}.", { n: smartMissing, model }) : null,
      across ? (smartMissing ? t('Then the combined summary across them.') : t('The combined summary is written first, with {model}.', { model })) : null].filter(Boolean).join(' ')
    : t("No Smart Summary can be written now: there's no model for meeting notes. Each meeting's own summary goes in instead."))
  const where = phone ? t('Made on your computer, then sent to this phone') : here ? tilde(plan?.where) : t('On your computer, in {path}', { path: tilde(plan?.where) })

  if (share?.zip) {
    const z = share.zip
    return <ShareOut title={title} auto onClose={() => { setShare(null); onClose() }} items={[{ key: 'zip', icon: 'archive', label: z.name, sub: size(z.bytes), size: z.bytes, item: { what: 'meeting', name: z.name, type: TYPES.zip, size: z.bytes, url: apiUrl(`/meetings/export/${z.id}/file`) } }]} note={z.notes?.length ? z.notes.join(' ') : null} />
  }
  if (share?.doc) return <ShareOut title={title} items={[share.doc]} auto note={made} onClose={() => { setShare(null); setMade(null) }} />
  return (
    <Dialog title={title} onClose={close}>
      <div className="mt-fix mt-x">
        {err && <p className="error-text small" role="alert">{err}</p>}
        {!plan && !err && <p className="muted small mt-x-wait" role="status"><Icon name="refresh" size={12} className="spin" /> {t('Looking at what goes in…')}</p>}
        {plan && <>
          <div className="mt-x-head">
            <span className="mt-x-dates"><b>{plan.topic}</b> <span className="muted">· {n === 1 ? t('1 meeting') : t('{n} meetings', { n })} · {plan.dates}</span></span>
            {n > 1 && (
              <ol className="mt-x-list" aria-label={t('In this order')}>
                {ms.map((m) => <li key={m.id}><span className="mt-x-mtitle">{m.title}</span><span className="muted small">{whenOf(m)}</span></li>)}
              </ol>
            )}
            {plan.left.map((x) => <p key={x.id} className="muted small">{t('{title} is still recording, so it\'s left out.', { title: x.title })}</p>)}
          </div>
          <div className="mt-x-picks">
            <div className="mt-x-pick">
              <span className="mt-x-pick-label small">{t('Package')}</span>
              <div className="seg mt-x-seg" role="radiogroup" aria-label={t('Package')}>
                <button type="button" role="radio" data-pkg="zip" aria-checked={pkg === 'zip'} className={pkg === 'zip' ? 'on' : ''} disabled={busy} onClick={() => setPkg('zip')}><Icon name="archive" size={12} /> {t('Zip with everything')}</button>
                <button type="button" role="radio" data-pkg="doc" aria-checked={pkg === 'doc'} className={pkg === 'doc' ? 'on' : ''} disabled={busy} onClick={() => setPkg('doc')}><Icon name="doc" size={12} /> {t('One document')}</button>
              </div>
            </div>
            <div className="mt-x-pick">
              <span className="mt-x-pick-label small">{t('Format')}</span>
              <div className="seg mt-x-seg" role="radiogroup" aria-label={t('Format')}>
                {FORMATS.map(({ f, label: l }) => <button key={f} type="button" role="radio" data-format={f} aria-checked={format === f} className={format === f ? 'on' : ''} disabled={busy} onClick={() => setFormat(f)}>{l}</button>)}
              </div>
            </div>
          </div>
          <div className="mt-x-parts" role="group" aria-label={t('What goes in')}>
            {shown.map((k) => {
              const [what, sub] = label(k)
              return [
                <div key={k} className={`mt-x-row${parts[k] ? ' on' : ''}`} data-part={k}>
                  <label className="mt-x-tick">
                    <input type="checkbox" checked={!!parts[k]} disabled={busy} onChange={(e) => pick(k, e.target.checked)} />
                    <Icon name={ICONS[k]} size={14} className="mt-x-icon" />
                    <span className="mt-x-what"><span className="mt-x-name">{what}</span>{sub && <span className="muted small">{sub}</span>}</span>
                  </label>
                  {k === 'combined' && <button type="button" className="link-btn small mt-x-preview-btn" aria-expanded={!!preview} onClick={togglePreview}>{preview ? t('Hide') : t('Preview')}</button>}
                  <span className="mt-x-size muted small">{size(bytesOf(k))}</span>
                </div>,
                // The combined summary, as it would go in, under its row.
                k === 'combined' && preview && (
                  <div key="preview" className="mt-x-preview" aria-label={t('Combined summary')}>
                    {preview === 'loading' ? <p className="muted small">{t('Putting it together…')}</p>
                      : preview.error ? <p className="error-text small">{preview.error}</p>
                        : <>
                          <p className="muted small mt-x-preview-note">{preview.smart ? t('Written by AI across these meetings.') : preview.edited ? t("The combined summary you changed is of other meetings, or they've changed since, so each meeting's summary goes in instead.") : preview.write ? t("Not written yet: AI writes it when you save. Until then, here's each meeting's summary together, as it would go in without it.") : t("Each meeting's summary together.")}</p>
                          <SmartPreview markdown={preview.markdown} className="mt-x-preview-body" />
                        </>}
                  </div>
                ),
                // Smaller videos in the zip, under the videos: Reduce Size's way, on copies.
                k === 'videos' && shrinkable && parts.videos && (
                  <div key="smaller" className="mt-x-row mt-x-sub" data-part="smaller">
                    <label className="mt-x-tick">
                      <input type="checkbox" checked={smaller} disabled={busy} onChange={(e) => setSmaller(e.target.checked)} />
                      <Icon name="shrink" size={14} className="mt-x-icon" />
                      <span className="mt-x-what"><span className="mt-x-name">{t('Smaller videos in the zip')}</span><span className="muted small">{t('About {after} instead of {now}. Made on your computer as copies; the videos you have stay as they are.', { after: size(sum(ms, (m) => m.videos.smaller)), now: size(sum(ms, (m) => m.videos.bytes)) })}</span></span>
                    </label>
                  </div>
                ),
              ]
            })}
          </div>
          {smartFor && <p className={`small mt-x-smart${model ? '' : ' mt-x-warn'}`} role="note"><Icon name="wand" size={12} /> <span>{smartFor}</span></p>}
          {plan.combined?.edited && parts.combined && shown.includes('combined') && <p className="small mt-x-smart mt-x-warn" role="note"><Icon name="layers" size={12} /> <span>{t("The combined summary you changed is of other meetings, or they've changed since, so each meeting's summary goes in instead. Write it again from Combined summary to bring it up to date.")}</span></p>}
          {tooMany && <p className="error-text small" role="alert">{t('Up to {max} meetings go in one document, and {n} are selected. Make a zip instead, or export them in two goes.', { max: plan.oneMany, n })}</p>}
          {noRoom && <p className="error-text small" role="alert">{t("There isn't room on your computer's disk for it: about {size} with 1 GB kept free for recordings, and {free} is free. Leave the videos out, or free some space.", { size: size(total), free: size(plan.free) })}</p>}
          {!ticked.length && <p className="muted small">{t('Tick what goes in.')}</p>}
          <p className="mt-x-total small"><b>{t('About {size}', { size: size(total) })}</b> <span className="muted">· {pkg === 'zip' ? `${stem}.zip` : `${stem}.${format}`}</span></p>
          <p className="muted small mt-x-where"><Icon name={phone ? 'laptop' : 'folder'} size={11} /> <span>{where}</span></p>
        </>}
        {plan && pkg === 'doc' && format === 'docx' && studioHere && (
          <div className="mt-x-studio">
            <button type="button" className="btn small" data-format="studio" disabled={!ready} onClick={() => saveDoc('studio')}><Icon name={job?.what === 'studio' ? 'refresh' : 'layers'} size={12} className={job?.what === 'studio' ? 'spin' : ''} /> {t('Open in Studio')}</button>
            <span className="muted small">{t('As a Word document in Studio, to edit, with every version kept.')}</span>
          </div>
        )}
        {asking && (
          <div className="mt-x-ask" role="alert" ref={askRef}>
            <p className="small"><Icon name="alert" size={13} /> {t('This zip is about {size}: sending it to the phone may take a while.', { size: size(total) })}</p>
            <div className="mt-dialog-acts">
              <button type="button" className="btn small" onClick={() => startZip('computer')}><Icon name="laptop" size={12} /> {t('Save on the computer')}</button>
              <button type="button" className="btn small primary" onClick={() => startZip('phone')}>{t('Send to this phone')}</button>
            </div>
          </div>
        )}
        {job && (
          <div className="mt-many-job mt-x-job" role="status">
            <span className="mt-many-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct(job)} aria-label={t('Making the export')}><i style={{ width: `${Math.max(3, pct(job))}%` }} /></span>
            <span className="mt-many-step">
              <span className="muted small">{job.kind === 'zip' ? zipWords(job) : docWords(job.what, job)}</span>
              <button type="button" className="btn small" onClick={() => (job.kind === 'zip' ? cancelZip() : stop.current?.abort())} disabled={job.kind === 'doc' && job.step === 'saving'}>{t('Cancel')}</button>
            </span>
          </div>
        )}
        {said && (
          <div className={`small mt-many-said mt-x-said${said.error ? ' error-text' : ''}`} role={said.error ? 'alert' : 'status'}>
            <span>{said.text}</span>
            {said.acts?.map((a) => <button key={a.label} type="button" className="link-btn" onClick={a.run}>{a.label}</button>)}
            {said.notes?.length > 0 && <ul className="muted mt-x-notes">{said.notes.map((x) => <li key={x}>{x}</li>)}</ul>}
          </div>
        )}
        <div className="mt-dialog-acts mt-x-acts">
          <span className="mt-grow" />
          {saved && !job
            ? <button type="button" className="btn small primary mt-x-done" onClick={close} autoFocus><Icon name="check" size={12} /> {t('Done')}</button>
            : <>
              <button type="button" className="ghost-btn" onClick={close}>{said && !job ? t('Close') : t('Cancel')}</button>
              <button type="button" className="btn small primary mt-x-go" disabled={!ready || asking} onClick={go}>
                <Icon name={phone ? 'export' : pkg === 'zip' ? 'archive' : 'download'} size={12} /> {phone ? t('Share…') : pkg === 'zip' ? t('Save zip') : t(SAVE[format])}
              </button>
            </>}
        </div>
      </div>
    </Dialog>
  )
}
