// The PDF tools (src/tools.js): merge, split, compress, make searchable, add and remove a password,
// black out, rotate, reorder, extract and delete pages, and pictures to a PDF. pdf-lib does the pages
// on every computer; a Mac's own PDFKit and Vision (native/bridgetools) read what's on a page, for
// Make Searchable and Black Out Text. Each takes the job's context (index.js): its files, its
// options, and save(), which writes a new file and never over one.
import fsp from 'node:fs/promises'
import path from 'node:path'
import zlib from 'node:zlib'
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFRawStream, PDFNumber, PDFString, PDFHexString, PDFNull, degrees } from 'pdf-lib'
import { lock, unlock, locked, WrongPassword } from './pdfcrypt.js'
import { why } from './why.js'

// ---------- Reading one ----------
const isPdf = (buf) => buf.subarray(0, 1024).includes('%PDF-')
export async function load(input) {
  const buf = await fsp.readFile(input.abs)
  if (!isPdf(buf)) throw why(`${input.name} isn't a PDF inside: it may be damaged, or another kind of file named .pdf.`, 'Open it in its own app and save or export it as a PDF again.')
  const damaged = () => why(`${input.name} couldn't be read as a PDF: it may be damaged.`, 'Open it in Preview or another PDF app, save it again, and try once more.')
  let doc
  try { doc = await PDFDocument.load(buf, { updateMetadata: false }) } catch (e) {
    if (e?.name === 'EncryptedPDFError' || /encrypt/i.test(e?.message || '')) throw why(`${input.name} is locked with a password.`, 'Take its password off first with Remove Password, then try again.')
    throw damaged()
  }
  // (pdf-lib takes a file with no pages' tree in it, and fails only once it's asked for its pages.)
  try { if (!(doc.catalog instanceof PDFDict) || !doc.getPageCount()) throw new Error('no pages') } catch { throw damaged() }
  return doc
}
const save = (doc, o = {}) => doc.save({ useObjectStreams: true, addDefaultPage: false, ...o })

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
const plural = (n, one, many) => (n === 1 ? one : many.replace('{n}', n))

// ---------- Pages ----------
// The pages picked, in a PDF of their own: with nothing of the pages left behind (a link to one, which
// pdf-lib copies with it, points at nothing).
async function copied(doc, indices) {
  const out = await PDFDocument.create()
  for (const p of await out.copyPages(doc, indices)) out.addPage(p)
  await prune(out)
  return out
}
export async function merge(ctx) {
  const out = await PDFDocument.create()
  let pages = 0
  for (const input of ctx.inputs) {
    const doc = await load(input)
    for (const p of await out.copyPages(doc, doc.getPageIndices())) { out.addPage(p); pages++ }
    ctx.step()
  }
  await prune(out)
  await ctx.save(`${ctx.inputs[0].base} (merged).pdf`, await save(out), { from: ctx.inputs[0] })
  return `${ctx.inputs.length} PDFs, ${pages} pages, in one.`
}

export async function split(ctx) {
  const input = ctx.inputs[0]
  const doc = await load(input)
  const n = doc.getPageCount()
  let parts
  if (ctx.opts.how === 'ranges') parts = pagesOf(ctx.opts.ranges, n, { groups: true })
  else {
    const size = ctx.opts.how === 'every' ? Math.max(1, Math.floor(Number(ctx.opts.every) || 1)) : 1
    parts = []
    for (let i = 0; i < n; i += size) parts.push(Array.from({ length: Math.min(size, n - i) }, (_, k) => i + k))
  }
  if (parts.length === 1 && parts[0].length === n) throw why('That\'s the whole PDF in one part, so there\'s nothing to split.', 'Give more than one part, or fewer pages in each.')
  const dir = await ctx.folder(`${input.base} (split)`, { from: input })
  const name = (p) => (p.length === 1 ? `${input.base} p${p[0] + 1}.pdf` : `${input.base} p${p[0] + 1}-${p.at(-1) + 1}.pdf`)
  for (const p of parts) await ctx.save(name(p), await save(await copied(doc, p)), { dir })
  return `${parts.length} PDFs, in a folder beside it.`
}

export async function rotate(ctx) {
  for (const input of ctx.inputs) {
    const doc = await load(input)
    const which = String(ctx.opts.pages || '').trim() ? pagesOf(ctx.opts.pages, doc.getPageCount()) : doc.getPageIndices()
    const by = Number(ctx.opts.angle) || 90
    for (const i of new Set(which)) { const p = doc.getPage(i); p.setRotation(degrees(((p.getRotation().angle || 0) + by) % 360)) }
    await ctx.save(`${input.base} (rotated).pdf`, await save(doc), { from: input })
    ctx.step()
  }
}

// In the same PDF (its bookmarks, links and form stay), its pages taken out and put back in order.
function arrange(doc, order) {
  const pages = doc.getPages()
  for (let i = pages.length - 1; i >= 0; i--) doc.removePage(i)
  for (const i of order) doc.addPage(pages[i])
}
export async function reorder(ctx) {
  const input = ctx.inputs[0]
  const doc = await load(input)
  const n = doc.getPageCount()
  let order
  if (ctx.opts.reverse) order = doc.getPageIndices().reverse()
  else {
    const given = pagesOf(ctx.opts.order, n)
    const twice = given.find((x, i) => given.indexOf(x) !== i)
    if (twice != null) throw why(`Page ${twice + 1} is in the new order twice.`, 'Name each page once (Extract Pages makes copies of pages).')
    order = [...given, ...doc.getPageIndices().filter((i) => !given.includes(i))]
  }
  arrange(doc, order)
  await ctx.save(`${input.base} (reordered).pdf`, await save(doc), { from: input })
}

export async function extract(ctx) {
  const input = ctx.inputs[0]
  const doc = await load(input)
  const which = pagesOf(ctx.opts.pages, doc.getPageCount())
  if (ctx.opts.apart) {
    const dir = await ctx.folder(`${input.base} (pages)`, { from: input })
    for (const i of which) await ctx.save(`${input.base} p${i + 1}.pdf`, await save(await copied(doc, [i])), { dir })
    return `${which.length} PDFs, in a folder beside it.`
  }
  const label = String(ctx.opts.pages).replace(/\s+/g, '').replace(/,/g, ', ').slice(0, 40)
  await ctx.save(`${input.base} (pages ${label}).pdf`, await save(await copied(doc, which)), { from: input })
}

export async function remove(ctx) {
  const input = ctx.inputs[0]
  const doc = await load(input)
  const n = doc.getPageCount()
  const gone = new Set(pagesOf(ctx.opts.pages, n))
  if (gone.size >= n) throw why('That\'s every page, so there\'d be nothing left.', 'Leave at least one page in.')
  for (const i of [...gone].sort((a, b) => b - a)) doc.removePage(i)
  await prune(doc)
  await ctx.save(`${input.base} (pages deleted).pdf`, await save(doc), { from: input })
  return plural(gone.size, '1 page left out.', '{n} pages left out.')
}

// ---------- Pictures to a PDF ----------
const SIZES = { a4: [595.28, 841.89], letter: [612, 792] }
export async function fromPictures(ctx) {
  const out = await PDFDocument.create()
  for (const input of ctx.inputs) {
    const { data, alpha, width, height } = await ctx.pictures.forPdf(input)
    const img = alpha ? await out.embedPng(data) : await out.embedJpg(data)
    const size = SIZES[ctx.opts.size]
    if (size) {
      const [pw, ph] = width > height && ctx.opts.size !== 'fit' ? [size[1], size[0]] : size
      const k = Math.min((pw - 48) / width, (ph - 48) / height)
      const page = out.addPage([pw, ph])
      page.drawImage(img, { x: (pw - width * k) / 2, y: (ph - height * k) / 2, width: width * k, height: height * k })
    } else {
      // The picture's own size, at 72 to the inch, but no bigger than 20 inches a side.
      const k = Math.min(1, 1440 / Math.max(width, height))
      const page = out.addPage([width * k, height * k])
      page.drawImage(img, { x: 0, y: 0, width: width * k, height: height * k })
    }
    ctx.step()
  }
  const first = ctx.inputs[0]
  await ctx.save(ctx.inputs.length === 1 ? `${first.base}.pdf` : `${first.base} (${ctx.inputs.length} pictures).pdf`, await save(out), { from: first })
}

// ---------- Compress ----------
// Its pictures made lighter (JPEG, no bigger than the level's size), what nothing uses left out, and
// what's left packed into object streams. A copy no smaller than the PDF isn't made.
const LEVEL = { small: { side: 1300, q: 55 }, balanced: { side: 2000, q: 70 }, quality: { side: 3000, q: 82 } }
const lookName = (d, k) => { const v = d.lookup(PDFName.of(k)); return v instanceof PDFName ? v : null }
const filtersOf = (d) => { const f = d.lookup(PDFName.of('Filter')); return f instanceof PDFName ? [f] : f instanceof PDFArray ? f.asArray().map((x) => d.context.lookup(x)) : [] }
function channelsOf(d) {
  const cs = d.lookup(PDFName.of('ColorSpace'))
  if (cs === PDFName.of('DeviceRGB') || cs === PDFName.of('CalRGB')) return 3
  if (cs === PDFName.of('DeviceGray') || cs === PDFName.of('CalGray')) return 1
  if (cs instanceof PDFArray && cs.lookup(0) === PDFName.of('ICCBased')) {
    const n = cs.lookup(1)?.dict?.lookup?.(PDFName.of('N'))
    return n instanceof PDFNumber && [1, 3].includes(n.asNumber()) ? n.asNumber() : 0
  }
  return 0
}
export async function compress(ctx) {
  const level = LEVEL[ctx.opts.level] || LEVEL.balanced
  for (const input of ctx.inputs) {
    const before = (await fsp.stat(input.abs)).size
    const doc = await load(input)
    let pictures = 0
    if (ctx.pictures.ok) {
      for (const [, obj] of doc.context.enumerateIndirectObjects()) {
        if (!(obj instanceof PDFRawStream) || lookName(obj.dict, 'Subtype') !== PDFName.of('Image')) continue
        const d = obj.dict
        if (d.lookup(PDFName.of('ImageMask'))?.asBoolean?.() || d.has(PDFName.of('Decode')) || d.has(PDFName.of('SMaskInData'))) continue
        const w = d.lookup(PDFName.of('Width'))?.asNumber?.() || 0
        const h = d.lookup(PDFName.of('Height'))?.asNumber?.() || 0
        const bpc = d.lookup(PDFName.of('BitsPerComponent'))?.asNumber?.() || 8
        const ch = channelsOf(d)
        const filters = filtersOf(d)
        if (!w || !h || !ch || w * h < 40_000) continue
        let made = null
        try {
          if (filters.length === 1 && filters[0] === PDFName.of('DCTDecode')) made = await ctx.pictures.jpegFrom(Buffer.from(obj.contents), { side: level.side, q: level.q, gray: ch === 1 })
          else if (filters.length === 1 && filters[0] === PDFName.of('FlateDecode') && bpc === 8 && !d.has(PDFName.of('DecodeParms')) && w * h * ch <= 300e6) {
            // (No more than its size says it is: a stream that would inflate past that isn't read.)
            const raw = inflated(obj, w * h * ch)
            if (!raw || raw.length !== w * h * ch) continue
            made = await ctx.pictures.jpegFrom(raw, { raw: { width: w, height: h, channels: ch }, side: level.side, q: level.q, gray: ch === 1 })
          }
        } catch { made = null } // a picture it can't read is left as it is
        if (!made || made.data.length >= obj.contents.length * 0.9) continue
        obj.contents = new Uint8Array(made.data)
        d.set(PDFName.of('Filter'), PDFName.of('DCTDecode'))
        d.delete(PDFName.of('DecodeParms'))
        d.set(PDFName.of('Width'), PDFNumber.of(made.width))
        d.set(PDFName.of('Height'), PDFNumber.of(made.height))
        d.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8))
        pictures++
      }
    }
    for (const p of doc.getPages()) p.node.delete(PDFName.of('Thumb'))
    await gc(doc)
    const bytes = await save(doc)
    ctx.step()
    if (bytes.length >= before || bytes.length >= before * 0.97) {
      ctx.note(`Already optimised (${sizeLabel(before)} vs ${sizeLabel(bytes.length)}): ${input.name} is already about as small as it gets, so no copy was made.`)
      continue
    }
    await ctx.save(`${input.base} (compressed).pdf`, bytes, { from: input })
    ctx.note(`${input.name}: ${mb(before)} → ${mb(bytes.length)}${pictures ? `, ${plural(pictures, '1 picture', '{n} pictures')} made lighter` : ''}.`)
  }
}
const mb = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)
const sizeLabel = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${(n / 1e3).toFixed(n < 10e3 ? 1 : 0)} KB` : `${n} B`)

// A stream's bytes inflated (Flate, or none), at most so many: null for anything else, or more.
export function inflated(obj, most) {
  const f = obj.dict.lookup(PDFName.of('Filter'))
  if (!f) return Buffer.from(obj.contents)
  if (f !== PDFName.of('FlateDecode') || obj.dict.has(PDFName.of('DecodeParms'))) return null
  try { return zlib.inflateSync(Buffer.from(obj.contents), { maxOutputLength: most }) } catch { return null }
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

// ---------- Passwords ----------
export async function protect(ctx) {
  if (String(ctx.opts.password || '') !== String(ctx.opts.again ?? ctx.opts.password)) throw why('The two passwords aren\'t the same.', 'Type the same password in both.')
  if (String(ctx.opts.password || '').length < 4) throw why('That password is too short to keep anyone out.', 'Use at least 4 characters; longer is better.')
  // (macOS's Preview and some other PDF apps can't open one with letters off an English keyboard.)
  if (!/^[\x20-\x7e]+$/.test(String(ctx.opts.password))) throw why('Some PDF apps can\'t open a password with letters like é or ü in it.', 'Use letters, numbers and symbols from an English keyboard.')
  for (const input of ctx.inputs) {
    const buf = await fsp.readFile(input.abs)
    if (isPdf(buf) && await locked(buf).catch(() => false)) throw why(`${input.name} already has a password.`, 'Take it off with Remove Password first to give it a new one.')
    const doc = await load(input)
    await ctx.save(`${input.base} (password).pdf`, await lock(doc, ctx.opts.password), { from: input })
    ctx.step()
  }
  return 'It opens only with the password. Keep it somewhere safe: Bridge AI doesn\'t keep it.'
}
export async function unprotect(ctx) {
  for (const input of ctx.inputs) {
    const buf = await fsp.readFile(input.abs)
    if (!isPdf(buf)) throw why(`${input.name} isn't a PDF inside: it may be damaged.`, null)
    if (!await locked(buf).catch(() => false)) throw why(`${input.name} has no password to take off.`, null)
    let bytes
    try { bytes = await unlock(buf, ctx.opts.password || '') } catch (e) {
      if (e instanceof WrongPassword) throw why(ctx.opts.password ? 'That isn\'t its password.' : `${input.name} needs its password to open.`, ctx.opts.password ? 'Try again with the password it opens with (or its owner\'s).' : 'Type the password it opens with.')
      throw why(`${input.name} couldn't be unlocked: ${e.message}`, null)
    }
    await ctx.save(`${input.base} (unlocked).pdf`, bytes, { from: input })
    ctx.step()
  }
}

// ---------- Make Searchable (a Mac) ----------
// The words read off each page with no text of its own, drawn invisibly over it where they are, so
// the PDF is as it was (its bookmarks, links and form too) with text to search, select and copy.
export async function searchable(ctx) {
  for (const input of ctx.inputs) {
    const doc = await load(input)
    const overlay = path.join(await ctx.tmp(), 'overlay.pdf')
    const r = JSON.parse(await ctx.helper(['overlay', input.abs, overlay]))
    const pages = (r.pages || []).filter((p) => p.lines > 0)
    if (!r.read) { ctx.note(`Every page of ${input.name} already has text to search.`); ctx.step(); continue }
    if (!pages.length) { ctx.note(`No words could be read on the scanned pages of ${input.name}.`); ctx.step(); continue }
    const over = await PDFDocument.load(await fsp.readFile(overlay))
    const emb = await doc.embedPdf(over, pages.map((p) => p.page - 1))
    pages.forEach((p, k) => {
      const page = doc.getPage(p.page - 1)
      const mb = page.getMediaBox()
      page.drawPage(emb[k], { x: mb.x, y: mb.y, width: mb.width, height: mb.height })
    })
    await ctx.save(`${input.base} (searchable).pdf`, await save(doc), { from: input })
    ctx.note(`${input.name}: ${plural(pages.length, '1 page read', '{n} pages read')}.`)
    ctx.step()
  }
}

// ---------- Black Out Text (a Mac) ----------
// What's to be blacked out, as one test: words and names (any spacing between their words, a line
// break too, any case), and every email or phone number when asked.
// (wordsOnly: the words alone, for a stream's raw bytes, where its numbers aren't a phone's.)
function matcher({ words, emails, phones }) {
  const norm = (x) => String(x).toLowerCase().replace(/\s+/g, ' ')
  const want = words.map(norm)
  const has = (s) => { const t = norm(s); const flat = t.replace(/ /g, ''); return want.some((w) => t.includes(w) || flat.includes(w.replace(/ /g, ''))) }
  const test = (s) => has(s) || (emails && /[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(s)) || (phones && /\+?\d[\d ().-]{7,}\d/.test(s))
  test.wordsOnly = has
  return test
}
// Before it's looked through: what a page shows but isn't the page's own text, made its text, and
// what isn't shown at all, left out. A form's fields drawn onto their pages (flattened); comments,
// attached files, scripts, hidden layers made visible (so what's in them is looked at too), the
// tagged structure (which keeps another copy of the words) and links that name any of it.
function bare(doc, matches) {
  const N = (k) => PDFName.of(k)
  try { doc.getForm().flatten() } catch { /* a form pdf-lib can't draw: its fields go below */ }
  for (const page of doc.getPages()) {
    const annots = page.node.lookup(N('Annots'))
    if (annots instanceof PDFArray) {
      const keep = annots.asArray().filter((ref) => {
        const a = doc.context.lookup(ref)
        if (!(a instanceof PDFDict) || a.lookup(N('Subtype')) !== N('Link')) return false
        const act = a.lookup(N('A'))
        const uri = act instanceof PDFDict ? act.lookup(N('URI')) : null
        return !(uri && matches(uri.decodeText ? uri.decodeText() : String(uri)))
      })
      if (keep.length) page.node.set(N('Annots'), doc.context.obj(keep))
      else page.node.delete(N('Annots'))
    }
    for (const k of ['AA', 'PieceInfo', 'Metadata', 'Thumb', 'AF']) page.node.delete(N(k))
  }
  // (AF: files associated with it, another way of attaching one.)
  for (const k of ['AcroForm', 'StructTreeRoot', 'MarkInfo', 'Names', 'Dests', 'OpenAction', 'AA', 'OCProperties', 'Metadata', 'PieceInfo', 'AF', 'Collection']) doc.catalog.delete(N(k))
  doc.context.trailerInfo.Info = undefined
  // Bookmarks, when any of their titles names it.
  const titles = []
  const outlines = doc.catalog.lookup(N('Outlines'))
  const read = (node, depth = 0) => {
    for (let n = node; n instanceof PDFDict && depth < 40 && titles.length < 5000; n = n.lookup(N('Next'))) {
      const t = n.lookup(N('Title'))
      if (t instanceof PDFString || t instanceof PDFHexString) titles.push(t.decodeText())
      read(n.lookup(N('First')), depth + 1)
    }
  }
  if (outlines instanceof PDFDict) read(outlines.lookup(N('First')))
  if (titles.some(matches)) doc.catalog.delete(N('Outlines'))
}
// Every word left in a PDF's own bytes as a program reads them: its strings, and the text in its
// streams (inflated, at most so much), a page's runs of text joined up. For the check after.
function wordsIn(doc) {
  const parts = []
  const raw = []
  const strings = (o) => {
    if (o instanceof PDFString || o instanceof PDFHexString) parts.push(o.decodeText())
    else if (o instanceof PDFDict) for (const [, v] of o.entries()) strings(v)
    else if (o instanceof PDFArray) for (const v of o.asArray()) strings(v)
  }
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      strings(obj.dict)
      if (obj.dict.lookup(PDFName.of('Subtype')) === PDFName.of('Image')) continue
      const bytes = inflated(obj, 64e6)
      if (!bytes) continue
      const text = bytes.toString('latin1')
      raw.push(text)
      parts.push([...text.matchAll(/\(((?:\\.|[^\\)])*)\)/g)].map((m) => m[1]).join(''))
    } else strings(obj)
  }
  return { said: parts.join('\n'), raw: raw.join('\n') }
}

// Each page with any of it becomes a picture of itself with black boxes over it (native/bridgetools
// redact), so nothing under them is in the file: not as text, not in the page's old contents (left
// out: gc), not in a form, a comment, an attachment, a bookmark or the document's details (bare). The
// copy is then read again, as a PDF app reads it and as its bytes are, and if any of it can still be
// read there, no copy is kept.
export async function redact(ctx) {
  const words = String(ctx.opts.words || '').split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean)
  if (!words.length && !ctx.opts.emails && !ctx.opts.phones) throw why('Say what to black out: a word or name on each line, or every email or phone number.', null)
  const matches = matcher({ words, emails: !!ctx.opts.emails, phones: !!ctx.opts.phones })
  for (const input of ctx.inputs) {
    const doc = await load(input)
    bare(doc, matches)
    const ready = path.join(await ctx.tmp(), `ready-${ctx.done}.pdf`)
    await fsp.writeFile(ready, await save(doc, { useObjectStreams: false }))
    const dir = path.join(await ctx.tmp(), `pages-${ctx.done}`)
    const r = JSON.parse(await ctx.helper(['redact', ready, dir], { input: JSON.stringify({ words, emails: !!ctx.opts.emails, phones: !!ctx.opts.phones }) }))
    const hits = r.pages || []
    if (!hits.length) { ctx.note(`Nothing in ${input.name} matched, so nothing was blacked out and no copy was made.`); ctx.step(); continue }
    const was = new Map() // old page ref tag -> new page ref
    for (const h of hits) {
      const i = h.page - 1
      const old = doc.getPage(i)
      doc.removePage(i)
      const page = doc.insertPage(i, [h.width, h.height])
      page.drawImage(await doc.embedJpg(await fsp.readFile(h.file)), { x: 0, y: 0, width: h.width, height: h.height })
      was.set(old.ref.tag, page.ref)
    }
    // What pointed at the old pages (bookmarks, links) points at the new ones.
    const swap = (o) => {
      if (o instanceof PDFDict) { for (const [k, v] of o.entries()) { if (v instanceof PDFRef && was.has(v.tag)) o.set(k, was.get(v.tag)); else swap(v) } }
      else if (o instanceof PDFArray) { for (let k = 0; k < o.size(); k++) { const v = o.get(k); if (v instanceof PDFRef && was.has(v.tag)) o.set(k, was.get(v.tag)); else swap(v) } }
      else if (o instanceof PDFRawStream) swap(o.dict)
    }
    for (const [, obj] of doc.context.enumerateIndirectObjects()) swap(obj)
    await prune(doc)
    const bytes = await save(doc)
    // Read again, as a PDF app reads it and as its bytes are: none of it may be left.
    const check = path.join(await ctx.tmp(), `check-${ctx.done}.pdf`)
    await fsp.writeFile(check, bytes)
    const shown = JSON.parse(await ctx.helper(['text', check])).pages.join('\n')
    const kept = wordsIn(await PDFDocument.load(bytes, { updateMetadata: false }))
    if (matches(shown) || matches(kept.said) || matches.wordsOnly(kept.raw)) throw why(`Some of what was to be blacked out could still be read in the copy of ${input.name}, so it wasn't kept.`, 'The PDF may keep its words in a way Bridge AI can\'t see. Print it to a PDF (File › Print › Save as PDF) and black out that copy.')
    await ctx.save(`${input.base} (blacked out).pdf`, bytes, { from: input })
    const boxes = hits.reduce((n, h) => n + h.boxes, 0)
    ctx.note(`${input.name}: ${plural(boxes, '1 place', '{n} places')} blacked out on ${plural(hits.length, '1 page', '{n} pages')}. Its comments, form, attachments and details were taken out too.`)
    ctx.step()
  }
}
