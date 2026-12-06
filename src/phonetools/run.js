// The phone's own tools, run in the page with nothing sent anywhere: the PDF tools on pdf-lib, with
// the computer's own code for pages (shared/pdfpages.js), the picture tools on a canvas
// (pictures.js), and what only the app can do through it (native.js: the scanner, reading text,
// cutting out). Each takes the files picked on the phone (File or Blob, with a name) and the form's
// options, and gives back what it made, never changing a file it was given:
//   { outputs: [{ name, blob }], notes: [said], text?: what it read }
// step(done, total) says how far it's got; stop: an AbortSignal, looked at between files.
import { PDFDocument } from 'pdf-lib'
import { readPdf, savePdf, pagesOf, splitParts, partName, copied, pictureAsPage, prune } from '../../shared/pdfpages.js'
import { readPicture, drawn, seeThrough, canWrite, stripJpeg, stripPng, extOf, baseOf, KIND, EXT } from './pictures.js'
import * as app from './native.js'

const why = (message, fix = null) => Object.assign(new Error(message), { fix, said: true })
const pdfBlob = (bytes) => new Blob([bytes], { type: 'application/pdf' })
const mb = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)
const plural = (n, one, many) => (n === 1 ? one : many.replace('{n}', n))
const bytesOf = async (f) => new Uint8Array(await f.arrayBuffer())

// ---------- PDFs ----------
async function merge({ files, step }) {
  const out = await PDFDocument.create()
  let pages = 0
  for (const [i, f] of files.entries()) {
    const doc = await readPdf(await bytesOf(f), f.name)
    for (const p of await out.copyPages(doc, doc.getPageIndices())) { out.addPage(p); pages++ }
    step(i + 1, files.length)
  }
  await prune(out)
  return { outputs: [{ name: `${baseOf(files[0].name)} (merged).pdf`, blob: pdfBlob(await savePdf(out)) }], notes: [`${files.length} PDFs, ${pages} pages, in one.`] }
}
async function split({ files, opts, step }) {
  const f = files[0]
  const doc = await readPdf(await bytesOf(f), f.name)
  const parts = splitParts(opts, doc.getPageCount())
  const outputs = []
  for (const [i, p] of parts.entries()) {
    outputs.push({ name: partName(baseOf(f.name), p), blob: pdfBlob(await savePdf(await copied(doc, p))) })
    step(i + 1, parts.length)
  }
  return { outputs, notes: [plural(outputs.length, '1 PDF.', '{n} PDFs.')] }
}
async function extract({ files, opts }) {
  const f = files[0]
  const base = baseOf(f.name)
  const doc = await readPdf(await bytesOf(f), f.name)
  const which = pagesOf(opts.pages, doc.getPageCount())
  if (opts.apart) {
    const outputs = []
    for (const i of which) outputs.push({ name: `${base} p${i + 1}.pdf`, blob: pdfBlob(await savePdf(await copied(doc, [i]))) })
    return { outputs, notes: [plural(outputs.length, '1 PDF.', '{n} PDFs, a page each.')] }
  }
  const label = String(opts.pages).replace(/\s+/g, '').replace(/,/g, ', ').slice(0, 40)
  return { outputs: [{ name: `${base} (pages ${label}).pdf`, blob: pdfBlob(await savePdf(await copied(doc, which))) }], notes: [plural(which.length, '1 page.', '{n} pages.')] }
}
// A picture as a PDF's page: as it shows (turned as the camera says), JPEG unless it has see-through
// parts (then PNG).
async function embedPicture(out, f) {
  const pic = await readPicture(f)
  try {
    const clear = seeThrough(pic)
    const { blob, width, height } = await drawn(pic, { kind: clear ? 'png' : 'jpeg', q: 0.9 })
    const data = await bytesOf(blob)
    return { img: clear ? await out.embedPng(data) : await out.embedJpg(data), width, height }
  } finally { pic.close() }
}
async function fromPictures({ files, opts, step }) {
  const out = await PDFDocument.create()
  for (const [i, f] of files.entries()) {
    const { img, width, height } = await embedPicture(out, f)
    pictureAsPage(out, img, width, height, opts.size)
    step(i + 1, files.length)
  }
  const first = baseOf(files[0].name)
  return { outputs: [{ name: files.length === 1 ? `${first}.pdf` : `${first} (${files.length} pictures).pdf`, blob: pdfBlob(await savePdf(out)) }], notes: [plural(files.length, '1 page.', '{n} pages, a picture each.')] }
}
// Scan Paper: the app's scanner (it finds the page's edges and straightens it), then the pages as one
// PDF, named for when it was scanned.
async function scanPaper({ opts, step }) {
  const pages = await app.scan()
  if (!pages) return { outputs: [], notes: [], cancelled: true }
  if (!pages.length) throw why('No page was scanned.', 'Hold the phone over the page until it finds the edges, then tap the shutter.')
  const out = await PDFDocument.create()
  for (const [i, jpg] of pages.entries()) {
    const img = await out.embedJpg(jpg)
    pictureAsPage(out, img, img.width, img.height, opts.size)
    step(i + 1, pages.length)
  }
  const d = new Date()
  const p2 = (n) => String(n).padStart(2, '0')
  const name = `Scan ${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}.${p2(d.getMinutes())}.pdf`
  return { outputs: [{ name, blob: pdfBlob(await savePdf(out)) }], notes: [plural(pages.length, '1 page.', '{n} pages.')] }
}

// ---------- Pictures ----------
// Each picture in turn; one that can't be read says so, by its name.
async function each(files, step, stop, fn) {
  const outputs = []
  const notes = []
  for (const [i, f] of files.entries()) {
    if (stop?.aborted) break
    const r = await fn(f)
    if (r?.output) outputs.push(r.output)
    if (r?.note) notes.push(r.note)
    step(i + 1, files.length)
  }
  return { outputs, notes }
}
// What a picture is written as here: its own kind when this browser writes it, else JPEG (PNG when
// it has see-through parts).
const writable = (kind) => (kind === 'webp' ? canWrite('webp') : kind === 'jpeg' || kind === 'png')
const fittedNote = (f, r) => (r.fitted ? `${f.name} was bigger than this phone can draw, so it was made ${r.width} × ${r.height}.` : null)
async function convert({ files, opts, step, stop }) {
  const to = writable(opts.to) ? opts.to : 'jpeg'
  return each(files, step, stop, async (f) => {
    const pic = await readPicture(f)
    try {
      const r = await drawn(pic, { kind: to, q: 0.9 })
      const same = KIND[extOf(f.name)] === to
      return { output: { name: `${baseOf(f.name)}${same ? ' (converted)' : ''}.${EXT[to]}`, blob: r.blob }, note: fittedNote(f, r) }
    } finally { pic.close() }
  })
}
const LEVEL = { small: { q: 0.6, side: 2400 }, balanced: { q: 0.74, side: 0 }, quality: { q: 0.86, side: 0 } }
async function compress({ files, opts, step, stop }) {
  const level = LEVEL[opts.level] || LEVEL.balanced
  let saved = 0
  const r = await each(files, step, stop, async (f) => {
    const pic = await readPicture(f)
    try {
      const k = level.side ? Math.min(1, level.side / Math.max(pic.width, pic.height)) : 1
      // PNG with see-through parts stays PNG; everything else is made a JPEG.
      const kind = KIND[extOf(f.name)] === 'png' && seeThrough(pic) ? 'png' : 'jpeg'
      const out = await drawn(pic, { width: pic.width * k, height: pic.height * k, kind, q: level.q })
      if (out.blob.size >= f.size * 0.97) return { note: `${f.name} is already about as small as it gets, so no copy was made.` }
      saved += f.size - out.blob.size
      return { output: { name: `${baseOf(f.name)} (compressed).${EXT[kind]}`, blob: out.blob }, note: `${f.name}: ${mb(f.size)} → ${mb(out.blob.size)}.` }
    } finally { pic.close() }
  })
  if (r.outputs.length > 1) r.notes.push(`${mb(saved)} lighter in all.`)
  return r
}
async function resize({ files, opts, step, stop }) {
  return each(files, step, stop, async (f) => {
    const pic = await readPicture(f)
    try {
      const k = opts.by === 'percent' ? Math.max(1, Math.min(100, Number(opts.percent) || 50)) / 100 : Math.min(1, Math.max(16, Number(opts.side) || 2000) / Math.max(pic.width, pic.height))
      if (k >= 1) return { note: `${f.name} is already ${pic.width} × ${pic.height}, no bigger than that, so no copy was made.` }
      const own = KIND[extOf(f.name)]
      const kind = writable(own) ? own : seeThrough(pic) ? 'png' : 'jpeg'
      const out = await drawn(pic, { width: pic.width * k, height: pic.height * k, kind, q: 0.9 })
      return { output: { name: `${baseOf(f.name)} (resized).${EXT[kind]}`, blob: out.blob }, note: `${f.name}: ${pic.width} × ${pic.height} → ${out.width} × ${out.height}.` }
    } finally { pic.close() }
  })
}
// Remove Location & Details: a JPEG or PNG without its details, the picture itself as it was; any
// other kind drawn again as a JPEG (or PNG), which keeps nothing but the picture.
const hadWords = (had) => {
  const l = [had.location && 'its location', had.camera && 'the camera', had.date && 'the date'].filter(Boolean)
  return l.length ? (l.length === 1 ? l[0] : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`) : null
}
async function strip({ files, step, stop }) {
  return each(files, step, stop, async (f) => {
    const kind = KIND[extOf(f.name)]
    const bytes = await bytesOf(f)
    const r = kind === 'jpeg' ? stripJpeg(bytes) : kind === 'png' ? stripPng(bytes) : null
    if (r) {
      const what = hadWords(r.had)
      return { output: { name: `${baseOf(f.name)} (no details).${extOf(f.name)}`, blob: new Blob([r.bytes], { type: kind === 'png' ? 'image/png' : 'image/jpeg' }) },
        note: what ? `${f.name}: ${what} taken out.` : r.had.other ? `${f.name}: its notes taken out.` : `${f.name} had no location or details in it; the copy has none either.` }
    }
    const pic = await readPicture(f)
    try {
      const k = seeThrough(pic) ? 'png' : 'jpeg'
      const out = await drawn(pic, { kind: k, q: 0.92 })
      return { output: { name: `${baseOf(f.name)} (no details).${EXT[k]}`, blob: out.blob }, note: `${f.name}: made a ${k === 'png' ? 'PNG' : 'JPEG'} with nothing in it but the picture.` }
    } finally { pic.close() }
  })
}
// Remove Background: the app finds what's in front (Vision, ML Kit) and keeps it, see-through
// around it.
async function cutout({ files, step, stop }) {
  return each(files, step, stop, async (f) => {
    const png = await app.cutOut(f).catch((e) => { throw why(`${f.name}: ${e.message}`, null) })
    return { output: { name: `${baseOf(f.name)} (cut out).png`, blob: png } }
  })
}
// Extract Text: the app reads each picture (Vision, ML Kit); what it read is shown, and kept as a
// text file to save.
async function readText({ files, step, stop }) {
  const parts = []
  const r = await each(files, step, stop, async (f) => {
    const text = (await app.readText(f)).trim()
    parts.push({ name: f.name, text })
    return text ? null : { note: `No text was found in ${f.name}.` }
  })
  const text = parts.length === 1 ? parts[0].text : parts.filter((p) => p.text).map((p) => `${p.name}\n\n${p.text}`).join('\n\n\n')
  if (text) r.outputs.push({ name: `${baseOf(files[0].name)}${files.length > 1 ? ` (${files.length} pictures)` : ''}.txt`, blob: new Blob([`${text}\n`], { type: 'text/plain' }) })
  return { ...r, text }
}

export const RUN = {
  'pdf-merge': merge, 'pdf-split': split, 'pdf-extract': extract, 'images-to-pdf': fromPictures, scan: scanPaper,
  'img-convert': convert, 'img-compress': compress, 'img-resize': resize, 'img-strip': strip, 'img-cutout': cutout,
  'text-extract': readText,
}
export async function runOnPhone(id, { files = [], opts = {}, step = () => {}, stop = null } = {}) {
  const fn = RUN[id]
  if (!fn) throw why('That tool doesn\'t run on this phone.', null)
  return fn({ files, opts, step, stop })
}
