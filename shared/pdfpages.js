// The PDF tools' work on pages, shared by the computer's tools (server/tools/pdf.js) and the phone's
// own (src/phonetools/run.js), which run the same code on the same pdf-lib: a PDF read from its
// bytes, pages as people write them, the pages picked as a PDF of their own with nothing of the rest
// left in it, pages turned, put in a new order or left out, and a picture as a page. No Node and no
// page: bytes in, bytes out.
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFRawStream, PDFNumber, PDFNull, degrees } from 'pdf-lib'

// A failure said for the person: one plain sentence, and what would fix it (or null). Shown as it is
// (server/tools/why.js makes the same).
const why = (message, fix = null) => Object.assign(new Error(message), { fix, said: true })

// ---------- Reading one ----------
const isPdf = (bytes) => { const head = bytes.subarray(0, 1024); for (let i = 0; i + 5 <= head.length; i++) if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46 && head[i + 4] === 0x2d) return true; return false }
// name: the file's, for what's said. A PDF locked with a password, or one that isn't a PDF inside,
// says so, with what to do.
export async function readPdf(bytes, name) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (!isPdf(b)) throw why(`${name} isn't a PDF inside: it may be damaged, or another kind of file named .pdf.`, 'Open it in its own app and save or export it as a PDF again.')
  const damaged = () => why(`${name} couldn't be read as a PDF: it may be damaged.`, 'Open it in Preview or another PDF app, save it again, and try once more.')
  let doc
  try { doc = await PDFDocument.load(b, { updateMetadata: false }) } catch (e) {
    if (e?.name === 'EncryptedPDFError' || /encrypt/i.test(e?.message || '')) throw why(`${name} is locked with a password.`, 'Take its password off first with Remove Password, then try again.')
    throw damaged()
  }
  // (pdf-lib takes a file with no pages' tree in it, and fails only once it's asked for its pages.)
  try { if (!(doc.catalog instanceof PDFDict) || !doc.getPageCount()) throw new Error('no pages') } catch { throw damaged() }
  return doc
}
export const savePdf = (doc, o = {}) => doc.save({ useObjectStreams: true, addDefaultPage: false, ...o })

// Pages as people write them ("1-3, 5, 8-"), for a PDF of count pages: 0-based, in the order given.
// groups: each part on its own ("1-3, 4-10" as two), for Split.
export function pagesOf(spec, count, { groups = false } = {}) {
  const parts = String(spec || '').split(/[,;]+/).map((s) => s.trim()).filter(Boolean)
  if (!parts.length) throw why('Say which pages: like 1-3, 5.', null)
  const out = []
  for (const p of parts) {
    const m = /^(\d+|last)?\s*(?:(-|–|to)\s*(\d+|last|end)?)?$/i.exec(p)
    if (!m || (!m[1] && !m[3])) throw why(`"${p}" isn't a page or pages: write them like 2, or 4-7.`, null)
    const num = (x, d) => (x == null ? d : /^(last|end)$/i.test(x) ? count : Number(x))
    const a = num(m[1], 1)
    const b = m[2] ? num(m[3], count) : a
    for (const n of [a, b]) if (n < 1 || n > count) throw why(count === 1 ? `It has 1 page, so there's no page ${n}.` : `It has ${count} pages, so there's no page ${n}.`, count === 1 ? null : `Use pages from 1 to ${count}.`)
    const run = []
    for (let i = a; a <= b ? i <= b : i >= b; i += a <= b ? 1 : -1) run.push(i - 1)
    out.push(run)
  }
  return groups ? out : out.flat()
}

// The parts Split makes ({ how: each | every | ranges, every, ranges }): each a list of 0-based pages.
export function splitParts(opts, count) {
  let parts
  if (opts.how === 'ranges') parts = pagesOf(opts.ranges, count, { groups: true })
  else {
    const size = opts.how === 'every' ? Math.max(1, Math.floor(Number(opts.every) || 1)) : 1
    parts = []
    for (let i = 0; i < count; i += size) parts.push(Array.from({ length: Math.min(size, count - i) }, (_, k) => i + k))
  }
  if (parts.length === 1 && parts[0].length === count) throw why('That\'s the whole PDF in one part, so there\'s nothing to split.', 'Give more than one part, or fewer pages in each.')
  return parts
}
// What a part of a PDF is called: "Report p3.pdf", "Report p1-4.pdf".
export const partName = (base, p) => (p.length === 1 ? `${base} p${p[0] + 1}.pdf` : `${base} p${p[0] + 1}-${p.at(-1) + 1}.pdf`)

// ---------- Pages ----------
// The pages picked, in a PDF of their own: with nothing of the pages left behind (a link to one, which
// pdf-lib copies with it, points at nothing).
export async function copied(doc, indices) {
  const out = await PDFDocument.create()
  for (const p of await out.copyPages(doc, indices)) out.addPage(p)
  await prune(out)
  return out
}

// Rotate Pages ({ angle: 90 | 180 | 270, pages: which, or every page when empty }): turned from the
// way each is now.
export function turnPages(doc, opts) {
  const which = String(opts.pages || '').trim() ? pagesOf(opts.pages, doc.getPageCount()) : doc.getPageIndices()
  const by = Number(opts.angle) || 90
  for (const i of new Set(which)) { const p = doc.getPage(i); p.setRotation(degrees(((p.getRotation().angle || 0) + by) % 360)) }
}

// Reorder Pages ({ reverse, order }): in the same PDF (its bookmarks, links and form stay), its pages
// taken out and put back in the order given, the pages not named after them as they were.
export function putInOrder(doc, opts) {
  let order
  if (opts.reverse) order = doc.getPageIndices().reverse()
  else {
    const given = pagesOf(opts.order, doc.getPageCount())
    const twice = given.find((x, i) => given.indexOf(x) !== i)
    if (twice != null) throw why(`Page ${twice + 1} is in the new order twice.`, 'Name each page once (Extract Pages makes copies of pages).')
    order = [...given, ...doc.getPageIndices().filter((i) => !given.includes(i))]
  }
  const pages = doc.getPages()
  for (let i = pages.length - 1; i >= 0; i--) doc.removePage(i)
  for (const i of order) doc.addPage(pages[i])
}

// Delete Pages: the pages named taken out, and with them what pointed at them. -> how many
export async function leaveOut(doc, spec) {
  const n = doc.getPageCount()
  const gone = new Set(pagesOf(spec, n))
  if (gone.size >= n) throw why('That\'s every page, so there\'d be nothing left.', 'Leave at least one page in.')
  for (const i of [...gone].sort((a, b) => b - a)) doc.removePage(i)
  await prune(doc)
  return gone.size
}

// Pictures to a PDF: one as a page, its own size (at 72 to the inch, no bigger than 20 inches a side)
// or on A4 or Letter, turned to fit and with a margin. img: pdf-lib's embedded picture.
const SIZES = { a4: [595.28, 841.89], letter: [612, 792] }
export function pictureAsPage(out, img, width, height, size = 'fit') {
  const paper = SIZES[size]
  if (paper) {
    const [pw, ph] = width > height ? [paper[1], paper[0]] : paper
    const k = Math.min((pw - 48) / width, (ph - 48) / height)
    const page = out.addPage([pw, ph])
    page.drawImage(img, { x: (pw - width * k) / 2, y: (ph - height * k) / 2, width: width * k, height: height * k })
    return page
  }
  const k = Math.min(1, 1440 / Math.max(width, height))
  const page = out.addPage([width * k, height * k])
  page.drawImage(img, { x: 0, y: 0, width: width * k, height: height * k })
  return page
}

// The pages a copy no longer has (taken out, or not picked): what still points at one (a link, a
// bookmark, a form's widget, the tagged structure) points at nothing, and then they're left out.
export async function prune(doc) {
  // (The pages as the page tree has them now: pdf-lib's own list can still have one just taken out.)
  const keep = new Set()
  doc.catalog.Pages().traverse((node, ref) => { if (node.lookup(PDFName.of('Type')) === PDFName.of('Page')) keep.add(ref.tag) })
  const gone = (v) => { if (!(v instanceof PDFRef) || keep.has(v.tag)) return false; const o = doc.context.lookup(v); return o instanceof PDFDict && o.lookup(PDFName.of('Type')) === PDFName.of('Page') }
  const fix = (o) => {
    if (o instanceof PDFDict) { for (const [k, v] of o.entries()) { if (k === PDFName.of('Parent')) continue; if (gone(v)) o.set(k, PDFNull); else if (!(v instanceof PDFRef)) fix(v) } }
    else if (o instanceof PDFArray) { for (let i = 0; i < o.size(); i++) { const v = o.get(i); if (gone(v)) o.set(i, PDFNull); else if (!(v instanceof PDFRef)) fix(v) } }
    else if (o instanceof PDFRawStream || o?.dict instanceof PDFDict) fix(o.dict)
  }
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) if (!gone(ref)) fix(obj)
  trimOutlines(doc)
  await gc(doc)
}
// Bookmarks to a page that's gone (their place now nothing) are taken out, and the rest linked up
// again; one with bookmarks of its own still there stays.
function trimOutlines(doc) {
  const N = (k) => PDFName.of(k)
  const root = doc.catalog.lookup(N('Outlines'))
  if (!(root instanceof PDFDict)) return
  const dead = (it) => {
    const act = it.lookup(N('A'))
    const d = it.lookup(N('Dest')) ?? (act instanceof PDFDict ? act.lookup(N('D')) : null)
    return d instanceof PDFArray && d.get(0) === PDFNull
  }
  const walk = (parent, depth) => {
    const kids = []
    for (let r = parent.get(N('First')), n = 0; r instanceof PDFRef && n < 5000; n++) {
      const it = doc.context.lookup(r)
      if (!(it instanceof PDFDict)) break
      kids.push([r, it])
      r = it.get(N('Next'))
    }
    const keep = kids.filter(([, it]) => { if (depth < 40) walk(it, depth + 1); return !dead(it) || it.get(N('First')) })
    keep.forEach(([, it], i) => {
      if (i) it.set(N('Prev'), keep[i - 1][0]); else it.delete(N('Prev'))
      if (i < keep.length - 1) it.set(N('Next'), keep[i + 1][0]); else it.delete(N('Next'))
    })
    if (keep.length) { parent.set(N('First'), keep[0][0]); parent.set(N('Last'), keep.at(-1)[0]); if (parent.has(N('Count'))) parent.set(N('Count'), PDFNumber.of(keep.length)) }
    else { for (const k of ['First', 'Last', 'Count']) parent.delete(N(k)) }
  }
  walk(root, 0)
  if (!root.get(N('First'))) doc.catalog.delete(N('Outlines'))
}

// What nothing in the PDF uses any more (pages taken out, pictures replaced): left out of the copy,
// so what was on them isn't in the file at all.
export async function gc(doc) {
  const ctx = doc.context
  const seen = new Set()
  const walk = (o) => {
    if (o instanceof PDFRef) { const k = o.tag; if (seen.has(k)) return; seen.add(k); walk(ctx.lookup(o)); return }
    if (o instanceof PDFDict) for (const [, v] of o.entries()) walk(v)
    else if (o instanceof PDFArray) for (const v of o.asArray()) walk(v)
    else if (o instanceof PDFRawStream || o?.dict instanceof PDFDict) walk(o.dict)
  }
  for (const k of ['Root', 'Info', 'Encrypt']) if (ctx.trailerInfo[k]) walk(ctx.trailerInfo[k])
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.tag)) ctx.delete(ref)
}
