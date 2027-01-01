// Save as Word or PDF: a meeting as one file to share, its pictures in it (the Markdown that Save
// writes keeps them in a folder beside it, which a note sent on its own loses). The server says what
// goes in (meetings.js exportOf: its heading, summary and notes, then the meeting in time order, with
// each picture of the screen and each note you wrote at a time in it where it happened); the page
// makes the file, Word with Studio's docx.js and a PDF with docpdf.js, each picture fetched and sized
// to the page, and the server keeps it beside the meeting's note, named as the note is, never over a
// file you may have changed (keepExport). One older than the meeting (a screenshot since) is made
// again as the meeting opens, or offered (freshen).
// Through the relay (a phone) it's downloaded to the phone instead, by the relay's page itself: one
// started inside its frame doesn't happen in Safari, and a download from the computer's address
// would miss the relay's link. The iPhone app takes it from the computer, kept there first, to its
// share sheet (Save to Files); the Android app can't save a file from a page yet, so there it's kept
// on the computer, as from a computer.
import { api, apiUrl, viaRelay, onThisComputer } from '../../api.js'
import { iosApp, androidApp, download, toIphone, toPhone, canDownload } from '../../download.js'
import { t } from '../../i18n/index.js'
import { plainError } from '../../../shared/failures.js'

const TYPES = { docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pdf: 'application/pdf' }
export const tilde = (p) => String(p || '').replace(/^\/Users\/[^/]+/, '~')
export const revealLabel = () => (/Mac/.test(navigator.userAgent) ? t('Show in Finder') : /Windows/.test(navigator.userAgent) ? t('Show in Explorer') : t('Show in file manager'))

// A picture in the file: a JPEG (as it is, when it is one) no bigger than 2,000 px a side, shown no
// wider than the page (600 px: A4 less Word's margins) nor taller (860 px). wide: a picture of the
// screen in the timeline, as wide as the page (650 px: a PDF's narrower margins), a small one at
// twice its size at most. A JPEG by its bytes, not by what it was sent as: anything else (a PNG, a
// WebP or a HEIC, which Word can't show in line) is drawn again as one, and what's made is checked
// to be one before it goes in.
const MAX = 2000
const dataUrl = (blob) => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => no(f.error); f.readAsDataURL(blob) })
const isJpeg = async (blob) => { const b = new Uint8Array(await blob.slice(0, 3).arrayBuffer()); return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff }
async function decode(blob) {
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob)
  const img = new Image()
  img.src = URL.createObjectURL(blob)
  try { await img.decode(); return img } finally { URL.revokeObjectURL(img.src) }
}
export async function picture(url, wide = false) {
  const r = await fetch(url, { credentials: 'same-origin' })
  if (!r.ok) throw new Error(plainError('', { status: r.status }))
  const blob = await r.blob()
  const img = await decode(blob)
  try {
    const w = img.width, h = img.height
    if (!w || !h) throw new Error('empty')
    const s = Math.min(1, MAX / w, MAX / h)
    let out = blob
    if (!/^image\/jpe?g$/i.test(blob.type) || s < 1 || !(await isJpeg(blob))) {
      const c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(w * s))
      c.height = Math.max(1, Math.round(h * s))
      const x = c.getContext('2d')
      x.fillStyle = '#fff' // under a picture that's see-through in places
      x.fillRect(0, 0, c.width, c.height)
      x.drawImage(img, 0, 0, c.width, c.height)
      out = await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('toBlob'))), 'image/jpeg', 0.9))
      if (!(await isJpeg(out))) throw new Error('not a JPEG')
    }
    const f = wide ? Math.min(2, 650 / w, 860 / h) : Math.min(1, 600 / w, 860 / h)
    return { src: (await dataUrl(out)).replace(/^data:[^;,]*;/, 'data:image/jpeg;'), width: Math.max(1, Math.round(w * f)), height: Math.max(1, Math.round(h * f)) }
  } finally { img.close?.() }
}

// The meeting as a document (shared/meetdoc.js: the nodes Studio's editor keeps, read from its
// Markdown with no page needed, so a zip made on the computer has the same file): its title, when,
// how long and who; its summary, your notes, action items and decisions; then the timeline, each turn
// under who spoke (in bold) and when (quieter), kept on one page; a picture of the screen as wide as
// the page with its time and note under it, never a page apart; a note you wrote then, set apart as
// a quote. Each picture fetched from the computer and sized to the page (picture above). lost:
// pictures that couldn't be read, left out with their caption. shift: its headings that many levels
// down (one of several exported together, under the document's title); newPage: on a page of its
// own; anchor: where a contents list links to; transcript: false for the summary alone.
const shared = () => import('../../../shared/meetdoc.js')
async function filled(nodes, url) {
  const { picturesIn, prune } = await shared()
  const pics = picturesIn(nodes)
  let lost = 0
  for (let i = 0; i < pics.length; i += 4) {
    await Promise.all(pics.slice(i, i + 4).map(async (n) => {
      try {
        const at = url(n.attrs.ref)
        if (!at) throw new Error('not one of the meeting\'s pictures')
        Object.assign(n.attrs, await picture(at, !!n.attrs.wide))
      } catch { n.lost = true; lost++ }
    }))
  }
  return { nodes: prune(nodes), lost }
}
const captureUrl = (id, p) => (p ? apiUrl(`/meetings/${encodeURIComponent(id)}/captures/${encodeURIComponent(p.cid || p.id)}${p.v ? `?v=${p.v}` : ''}`) : null)
async function docOf(id, r, o = {}) {
  const { meetingNodes } = await shared()
  return filled(meetingNodes(r, o), (ref) => captureUrl(id, r.pictures?.[ref]))
}
// A meeting's Smart Summary as a document (server meetsmart.js; shared/meetdoc.js smartNodes): its
// pictures by the ones it placed.
export async function smartDocOf(id, s, o = {}) {
  const { smartNodes } = await shared()
  const byFile = Object.fromEntries((s.pics || []).map((p) => [p.file, p]))
  return filled(smartNodes(s, o), (ref) => captureUrl(id, byFile[ref]))
}
// The file itself, Word (shared/meetdocx.js, on the paper used where you are) or a PDF (docpdf.js).
export async function fileOf(nodes, format, { title = '', date = '' } = {}) {
  if (format === 'docx') {
    const { meetDocx, paperFor } = await import('../../../shared/meetdocx.js')
    return { data: await meetDocx(nodes, { title, date, paper: paperFor(navigator.language) }), pictured: 0 }
  }
  return (await import('../studio/docpdf.js')).pdfOf({ type: 'doc', content: nodes }, { title, date, meeting: true })
}

// Made, here, and kept nowhere yet: { data, name, type, lost, pictured, rev } (Share on a phone
// hands it to the phone's share sheet: src/share/out.js). rev: what it was made from (the server's
// mark of the meeting then), kept with the file so a later change to the meeting can be told.
export async function makeExport(id, format) {
  const r = await api(`/meetings/${encodeURIComponent(id)}/export`)
  const { nodes, lost } = await docOf(id, r)
  const { data, pictured } = await fileOf(nodes, format, { title: r.title, date: r.date })
  return { data, name: `${r.name}.${format}`, type: TYPES[format], lost, pictured, rev: r.rev }
}
// A meeting's Smart Summary alone, as Word or a PDF: named for the meeting, "… Smart Summary.docx".
export async function makeSmartExport(id, s, format, { title, date } = {}) {
  const { nodes, lost } = await smartDocOf(id, s)
  const { data, pictured } = await fileOf(nodes, format, { title, date })
  return { data, name: `${fileName(title)} Smart Summary.${format}`, type: TYPES[format], lost, pictured }
}
const fileName = (s) => String(s || 'Meeting').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Meeting'

// Several meetings as one document (meetings.js exportMany; exportall.jsx asks for it): its title and
// contents, each linked to where its meeting starts; then their Smart Summary across them when
// there's one kept for them and up to date (meetsmart.js); then each meeting in the order they
// happened, on a page of its own, as its own export has it. Made, here, and kept nowhere yet, as
// makeExport's. onProgress({ done, total, step }): 'reading' (asking the computer), 'meeting' (done
// of total made, with their pictures), 'writing' (the file itself); signal stops it at once while
// the computer's answer is on its way, else between meetings. smart: false leaves the summary across
// them out. dialog: { folder, parts } from the export dialog: the parts ticked, each one's Smart
// Summary, and its own top (server meetexport.js oneDocument: the combined summary when it's ticked,
// else the title and contents), named by its topic; one meeting alone is itself, with nothing over
// it (single).
const stopped = () => Object.assign(new Error('Stopped'), { name: 'AbortError' })
export async function makeExportMany(ids, format, { onProgress, signal, smart = true, dialog = null } = {}) {
  const say = (done, step, total = ids.length) => onProgress?.({ done, total, step })
  say(0, 'reading')
  const x = await api('/meetings/many/export', { method: 'POST', body: { ids, ...(dialog ? { dialog: true, ...dialog } : {}) }, signal })
  const across = smart && !dialog ? await api(`/meetings/many/smart?ids=${idsQuery(x.meetings.map((m) => m.id))}`, { signal }).catch(() => null) : null
  const total = x.meetings.length
  const { fromMarkdown, contentsNodes, smartNodes } = await shared()
  const when = (m) => m.when || m.date || ''
  const fresh = !!(across?.markdown && !across.stale)
  const doc = dialog ? (x.single ? [] : smartNodes({ markdown: x.markdown, pics: [] }))
    : fresh ? smartNodes({ markdown: across.markdown, pics: [] })
      : [...fromMarkdown(`# ${x.title.replace(/^#+\s*/, '')}`, { title: true }), ...contentsNodes(x.meetings.map((m, i) => ({ anchor: `m${i + 1}`, title: m.title, when: when(m) })))]
  let lost = 0
  for (const [i, r] of x.meetings.entries()) {
    if (signal?.aborted) throw stopped()
    say(i, 'meeting', total)
    const one = await docOf(r.id, r, x.single ? {} : { shift: 1, newPage: true, anchor: `m${i + 1}` })
    doc.push(...one.nodes)
    lost += one.lost
  }
  if (signal?.aborted) throw stopped()
  say(total, 'writing', total)
  const { data, pictured } = await fileOf(doc, format, { title: x.title })
  if (signal?.aborted) throw stopped()
  return { data, name: `${x.name}.${format}`, type: TYPES[format], lost, pictured, count: total, smart: fresh }
}
// Several meetings' Smart Summary alone (meetsmart.js), as Word or a PDF.
export async function makeSmartManyExport(v, format) {
  const { smartNodes, withoutAnchors } = await shared()
  // (Its contents list's links to each meeting as words: in a file of its own they go nowhere.)
  const nodes = withoutAnchors(smartNodes({ markdown: String(v.markdown || ''), pics: [] }))
  const title = v.title || (nodes[0]?.type === 'heading' ? nodes[0].content.map((r) => r.text || '').join('') : '') || 'Meetings'
  const { data, pictured } = await fileOf(nodes, format, { title })
  return { data, name: `${fileName(title)} Smart Summary.${format}`, type: TYPES[format], lost: 0, pictured }
}
const idsQuery = (ids) => ids.map(encodeURIComponent).join(',')
// Kept on the computer, in the notes folder: { file }, and url, where a phone takes it from. dialog:
// as makeExportMany's (named by its folder or topic, never over a file that's there).
export async function keepExportMany(ids, format, data, { dialog = null } = {}) {
  const more = dialog ? `&dialog=1${dialog.folder ? `&folder=${encodeURIComponent(dialog.folder)}` : ''}` : ''
  const res = await fetch(apiUrl(`/meetings/many/keep?format=${format}&ids=${idsQuery(ids)}${more}`), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: data })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(plainError(out.error || '', { status: res.status })), { saving: true })
  return { file: out.file, url: apiUrl(`/meetings/many/kept/${format}`) }
}
// A Studio document of them, the Word file: { root, path } to open in Studio.
export async function studioExportMany(ids, data) {
  const res = await fetch(apiUrl(`/meetings/many/studio?ids=${idsQuery(ids)}`), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: data })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(plainError(out.error || '', { status: res.status }))
  return out
}

// Make it and keep it: { file, kept } on the computer, or { name, phone } on this phone, with lost
// (pictures left out) and pictured (a PDF's paragraphs in letters its font hasn't, as pictures).
// kept: the file of yours it was written beside instead of over (keepExport).
export async function exportMeeting(id, format) {
  const { data, name, lost, pictured, rev } = await makeExport(id, format)
  if (viaRelay && !iosApp && !androidApp) { download(data, name, TYPES[format]); return { name, phone: true, lost, pictured } }
  const out = await keepExport(id, format, data, { rev })
  if (viaRelay && iosApp) { await toIphone(out.url, name); return { name, phone: true, lost, pictured } }
  return { file: out.file, kept: out.kept, lost, pictured }
}
// Kept beside the meeting's note: { file } there, and url, where a phone takes it from. Never over a
// file that may be yours: one changed since it was written, or made before Bridge AI kept a mark of
// what it wrote, stays as it is, and this is written beside it, "… (updated).docx" (kept: that file).
// auto: made again by itself (freshen), which the server writes only over the file it last wrote,
// unchanged and not open in Word, else refuses (held).
export async function keepExport(id, format, data, { rev, auto = false } = {}) {
  const e = encodeURIComponent(id)
  const q = new URLSearchParams({ format, ...(rev ? { rev } : {}), ...(auto ? { auto: '1' } : {}) })
  const res = await fetch(apiUrl(`/meetings/${e}/export?${q}`), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: data })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(plainError(out.error || '', { status: res.status })), { saving: true, held: out.code === 'held' })
  return { file: out.file, kept: out.kept || null, url: apiUrl(`/meetings/${e}/export/${format}`) }
}
// A Word file or PDF beside the notes that was made before the meeting last changed (a screenshot
// or a note since, a picture cropped, or made by an earlier version: before 3.26 one had them apart
// from the transcript). The server says which (meetings.js exportsNow). Made again by itself, over the same
// file, when it's exactly as it was written, Word hasn't got it open and Keep saved notes up to date
// is on, and only when every picture could be read; said either way. Otherwise offered: Save as Word
// again, which writes beside a file that may be yours (keepExport). One line at a time: the first.
// say({ text, act }); again(format): Save as Word or PDF again, as the page does it. On this computer
// only (where the file is).
export async function freshen(m, say, again = (format) => exportAndSay(m, format, say)) {
  const r = await api(`/meetings/${encodeURIComponent(m.id)}/exports`)
  for (const x of r.stale || []) {
    const pdf = x.format === 'pdf'
    if (x.auto) {
      try {
        const made = await makeExport(m.id, x.format)
        if (!made.lost) {
          await keepExport(m.id, x.format, made.data, { rev: made.rev, auto: true })
          say({ text: pdf ? t('Updated the PDF beside your notes, {name}, with what has changed in the meeting.', { name: x.name }) : t('Updated the Word file beside your notes, {name}, with what has changed in the meeting.', { name: x.name }) })
          continue
        }
      } catch { /* offered instead */ }
    }
    const why = x.older ? t('{name} beside your notes was made by an earlier version of Bridge AI, so it doesn\'t have the newer layout.', { name: x.name })
      : t("{name} beside your notes was made before the meeting last changed, so what's new isn't in it.", { name: x.name })
    const mine = !x.ours ? ` ${t('Yours stays as it is: the new one goes beside it.')}` : x.open ? ` ${t("It's open in Word now, so the new one goes beside it.")}` : ''
    say({ text: `${why}${mine}`, act: { label: pdf ? t('Save as PDF again') : t('Save as Word again'), run: () => again(x.format) } })
    return
  }
}
// What Word or PDF left out, in words ('' when nothing).
export const leftOut = (r) => [r.lost === 1 ? t("A picture couldn't be read, so it isn't in it.") : r.lost ? t("{n} pictures couldn't be read, so they aren't in it.", { n: r.lost }) : '',
  r.pictured ? t("Words the PDF's font has no letters for (Chinese, Hindi, emoji…) are in it as pictures of them; a Word file keeps them as text.") : ''].filter(Boolean).join(' ')

// Written beside a file that may be yours, rather than over it: said, with that file's name.
const besideYours = (kept) => t("{name} may have changed since it was made, so it's kept as it was.", { name: kept.replace(/^.*[\\/]/, '') })

// The transcript alone, as text, Markdown or subtitles (txt, md, srt, vtt; the server writes it:
// meetings.js transcriptFile): saved on the computer beside the meeting's note, with Show in Finder
// there; on another device (a phone, a browser elsewhere), to that device. What happened, as
// { text, act } for the page to say.
export async function saveTranscript(id, format) {
  const e = encodeURIComponent(id)
  if (!onThisComputer() && canDownload) return { text: await toPhone(apiUrl(`/meetings/${e}/transcript/${format}`), `transcript.${format}`) }
  const r = await api(`/meetings/${e}/transcript/${format}`, { method: 'POST' })
  const beside = r.kept ? `${besideYours(r.kept)} ` : ''
  if (!onThisComputer()) return { text: `${beside}${t('Saved on your computer to {path}', { path: tilde(r.file) })}` }
  return { text: `${beside}${t('Saved to {path}', { path: tilde(r.file) })}`, act: { label: revealLabel(), run: () => api(`/meetings/${e}/reveal`, { method: 'POST', body: { format } }).catch(() => {}) } }
}

// Save as Word or PDF from a menu, saying what it's doing, then where it went (with Show in Finder
// when that's this computer) and anything left out; or why it couldn't. say({ text, error, act, busy }).
export async function exportAndSay(m, format, say) {
  const pdf = format === 'pdf'
  say({ text: pdf ? t('Making a PDF of {title}…', { title: m.title }) : t('Making a Word file of {title}…', { title: m.title }), busy: true })
  let r
  try { r = await exportMeeting(m.id, format) } catch (e) {
    say({ error: true, text: e.saving ? (pdf ? t("Couldn't save the PDF: {error}", { error: e.message }) : t("Couldn't save the Word file: {error}", { error: e.message }))
      : pdf ? t("Couldn't make the PDF: {error}", { error: e.message }) : t("Couldn't make the Word file: {error}", { error: e.message }) })
    return
  }
  const done = r.phone ? (iosApp ? t('{name} is ready to save or share.', { name: r.name }) : t('Downloading {name} to this device.', { name: r.name }))
    : androidApp && viaRelay ? t('Saved on your computer to {path}', { path: tilde(r.file) }) : t('Saved to {path}', { path: tilde(r.file) })
  const here = r.file && onThisComputer()
  const beside = r.kept ? besideYours(r.kept) : ''
  // What was left out first (and the file of yours kept), then where it is, beside Show in Finder.
  say({ text: [leftOut(r), beside, done].filter(Boolean).join(' '), error: !!r.lost, act: here ? { label: revealLabel(), run: () => api(`/meetings/${encodeURIComponent(m.id)}/reveal`, { method: 'POST', body: { format } }).catch((e) => say({ error: true, text: e.message })) } : null })
}
