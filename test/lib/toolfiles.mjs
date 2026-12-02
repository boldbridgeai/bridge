// Real files for the tools' tests (tools, tools-text, tools-mac, tools-doors, tools-ui), made here so
// each test has its own: PDFs with words on each page (pdf-lib), one with a big picture in it, a scan
// (a picture of a page, and one turned sideways), pictures with a photo's details in them (where it
// was taken, the camera, a turn), a Word document, Markdown and subtitles. Plus what reads them back:
// a PDF's words on each page (pdf.js, as a browser would), with a password or without.
// test/fixtures/locked-rc4.pdf: a PDF locked by macOS's own PDFKit (RC4, 128 bits), password
// secret-pw, its owner's owner-pw: a lock made by something other than Bridge AI.
import fs from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'
import sharp from 'sharp'
import { PDFDocument, StandardFonts, PDFName, PDFString } from 'pdf-lib'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { TEST } from './harness.mjs'

export const LOCKED_RC4 = path.join(TEST, 'fixtures', 'locked-rc4.pdf')

// A PDF of these pages, each a few lines of words ([['line', 'line'], ...]); with outline: a bookmark
// to each page, titled with its first line; info: its Title, Author, Keywords; field: a form's text
// field filled in ({ name, value, page }); link: a link on one page to another ({ from, to }); note: a
// comment on a page ({ page, text }); attach: a file attached to it ({ name, text }).
export async function textPdf(file, pages, { outline = false, info = null, field = null, link = null, note = null, attach = null } = {}) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  pages.forEach((lines) => {
    const p = doc.addPage([612, 792])
    lines.forEach((l, i) => p.drawText(l, { x: 60, y: 700 - i * 30, size: 14, font }))
  })
  if (info) { if (info.title) doc.setTitle(info.title); if (info.author) doc.setAuthor(info.author); if (info.keywords) doc.setKeywords(info.keywords) }
  if (field) {
    const form = doc.getForm()
    const tf = form.createTextField(field.name)
    tf.setText(field.value)
    tf.addToPage(doc.getPage(field.page || 0), { x: 60, y: 400, width: 300, height: 24 })
  }
  if (link) {
    const from = doc.getPage(link.from)
    from.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [60, 60, 200, 80], Border: [0, 0, 0], Dest: [doc.getPage(link.to).ref, 'Fit'] }))]))
  }
  if (note) {
    const p = doc.getPage(note.page || 0)
    const a = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [400, 700, 420, 720], Contents: PDFString.of(note.text), Open: false }))
    const had = p.node.lookup(PDFName.of('Annots'))
    if (had) had.push(a); else p.node.set(PDFName.of('Annots'), doc.context.obj([a]))
  }
  if (attach) await doc.attach(Buffer.from(attach.text), attach.name, { mimeType: 'text/plain' })
  if (outline) {
    const ctx = doc.context
    const refs = doc.getPages().map(() => ctx.nextRef())
    const root = ctx.nextRef()
    doc.getPages().forEach((p, i) => {
      ctx.assign(refs[i], ctx.obj({ Title: PDFString.of(pages[i][0]), Parent: root, Dest: [p.ref, 'Fit'], ...(i ? { Prev: refs[i - 1] } : {}), ...(i < refs.length - 1 ? { Next: refs[i + 1] } : {}) }))
    })
    ctx.assign(root, ctx.obj({ Type: 'Outlines', First: refs[0], Last: refs.at(-1), Count: refs.length }))
    doc.catalog.set(PDFName.of('Outlines'), root)
  }
  fs.writeFileSync(file, await doc.save())
  return file
}

// A picture of words, as a scanner makes one (white, black words): PNG or JPEG bytes.
export async function wordsPicture(lines, { width = 1275, height = 1650, jpeg = false } = {}) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="white"/>${lines.map((l, i) => `<text x="120" y="${300 + i * 130}" font-family="Helvetica, Arial, sans-serif" font-size="${i ? 44 : 56}" fill="black">${l.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`).join('')}</svg>`
  const img = sharp(Buffer.from(svg))
  return jpeg ? img.jpeg({ quality: 82 }).toBuffer() : img.png().toBuffer()
}
// A scanned PDF: each page a picture of its lines, no words of its own; sideways: those pages turned
// a quarter (/Rotate 90) with the picture upright in the page.
export async function scanPdf(file, pages, { sideways = [] } = {}) {
  const doc = await PDFDocument.create()
  for (const [i, lines] of pages.entries()) {
    const img = await doc.embedJpg(await wordsPicture(lines, { jpeg: true }))
    const p = doc.addPage([612, 792])
    p.drawImage(img, { x: 0, y: 0, width: 612, height: 792 })
    if (sideways.includes(i)) p.setRotation({ type: 'degrees', angle: 90 })
  }
  fs.writeFileSync(file, await doc.save())
  return file
}
// A PDF with a big photo-like picture in it (noise, so it doesn't pack away by itself), stored
// uncompressed-ish: what Compress PDF makes much smaller.
export async function photoPdf(file, { width = 1400, height = 1050 } = {}) {
  const raw = Buffer.alloc(width * height * 3)
  for (let i = 0; i < raw.length; i += 3) { const v = (i / 3) % width; raw[i] = v % 256; raw[i + 1] = (Math.sin(i / 997) * 127 + 128) | 0; raw[i + 2] = (i * 7919) % 251 }
  const png = await sharp(raw, { raw: { width, height, channels: 3 } }).png({ compressionLevel: 1 }).toBuffer()
  const doc = await PDFDocument.create()
  const img = await doc.embedPng(png)
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const p = doc.addPage([612, 792])
  p.drawImage(img, { x: 36, y: 200, width: 540, height: 405 })
  p.drawText('Site survey, north wall', { x: 60, y: 700, size: 16, font })
  fs.writeFileSync(file, await doc.save())
  return file
}
// A photo as a phone takes one: a JPEG with where it was taken, the camera and a turn (orientation 6:
// it's shown turned a quarter right, so its pixels are wider than it's shown).
export async function phonePhoto(file, { width = 1600, height = 1200 } = {}) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#7ab"/><circle cx="${width / 2}" cy="${height / 2}" r="${height / 4}" fill="#d43"/></svg>`
  await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).withExif({ IFD0: { Make: 'Bridge', Model: 'Test Phone 1' }, IFD2: { DateTimeOriginal: '2026:11:30 10:00:00' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '37/1 46/1 3000/100', GPSLongitudeRef: 'W', GPSLongitude: '122/1 25/1 1000/100' } }).withMetadata({ orientation: 6 }).toFile(file)
  return file
}
// What a picture's details say: its camera, whether it says where it was taken (EXIF's GPS part),
// and its turn.
export async function detailsOf(file) {
  const m = await sharp(file).metadata()
  const x = m.exif || Buffer.alloc(0)
  const tiff = x.indexOf('MM\u0000*') >= 0 ? x.indexOf('MM\u0000*') : x.indexOf('II*\u0000')
  let gps = false
  if (tiff >= 0) {
    const be = x[tiff] === 0x4d
    const u16 = (o) => (be ? x.readUInt16BE(o) : x.readUInt16LE(o))
    const u32 = (o) => (be ? x.readUInt32BE(o) : x.readUInt32LE(o))
    const ifd = tiff + u32(tiff + 4)
    for (let i = 0, n = u16(ifd); i < n; i++) if (u16(ifd + 2 + i * 12) === 0x8825) gps = true
  }
  return { width: m.width, height: m.height, format: m.format, orientation: m.orientation || 1, camera: x.toString('latin1').includes('Test Phone'), gps, alpha: !!m.hasAlpha }
}
export async function ballPng(file) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="100%" height="100%" fill="#e8eef5"/><circle cx="400" cy="300" r="160" fill="#d33"/></svg>'
  await sharp(Buffer.from(svg)).png().toFile(file)
  return file
}
// A Word document: a heading, two paragraphs (one in two runs, bold then not), a table's cell.
export async function wordDoc(file, paras = ['Quarterly report', 'The team shipped the new onboarding.', 'Revenue grew by twelve percent.']) {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  const [h, a, b] = paras
  const half = Math.floor(a.length / 2)
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${h}</w:t></w:r></w:p><w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${a.slice(0, half)}</w:t></w:r><w:r><w:t xml:space="preserve">${a.slice(half)}</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>${b}</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p><w:r><w:t>2026</w:t></w:r></w:p></w:body></w:document>`)
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  return file
}
// A Word document's paragraphs (their words) and its styles, from document.xml.
export async function wordParts(file) {
  const xml = await (await JSZip.loadAsync(fs.readFileSync(file))).file('word/document.xml').async('string')
  const paras = [...xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)].map((m) => [...m[1].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((x) => x[1]).join(''))
  return { paras, styles: [...xml.matchAll(/<w:pStyle w:val="([^"]+)"/g)].map((m) => m[1]), bold: (xml.match(/<w:b\/>/g) || []).length, table: xml.includes('<w:tbl>') }
}

// What pdf.js reads in a PDF: each page's words (and its turn), or the error it gave (a password asked).
export async function readPdf(file, password) {
  try {
    const task = pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), password, verbosity: 0, isEvalSupported: false })
    const d = await task.promise
    const pages = []
    for (let i = 1; i <= d.numPages; i++) {
      const p = await d.getPage(i)
      const tc = await p.getTextContent()
      const said = tc.items.filter((x) => typeof x.str === 'string')
      pages.push({ text: said.map((x) => x.str).join(' ').replace(/\s+/g, ' ').trim(), rotate: p.rotate, items: said.filter((x) => x.str.trim()).map((x) => ({ str: x.str, x: x.transform[4], y: x.transform[5] })) })
    }
    const meta = await d.getMetadata().catch(() => null)
    const outline = await d.getOutline().catch(() => null)
    await task.destroy()
    return { pages, info: meta?.info || {}, outline: outline || [] }
  } catch (e) { if (process.env.TOOLFILES_DEBUG) console.log(e.stack); return { error: e.name || e.message } }
}
// Every stream in a PDF, inflated where it's compressed, with the rest of the file: for looking for
// words that shouldn't be anywhere in it.
export async function everything(file) {
  const doc = await PDFDocument.load(fs.readFileSync(file), { ignoreEncryption: true, updateMetadata: false })
  const { decodePDFRawStream, PDFRawStream } = await import('pdf-lib')
  const parts = [fs.readFileSync(file).toString('latin1')]
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) { try { parts.push(Buffer.from(decodePDFRawStream(obj).decode()).toString('latin1')) } catch { /* a picture's own coding */ } }
    else parts.push(obj.toString())
  }
  return parts.join('\n')
}

// A PDF locked with AES-256 (revision 6) whose objects are mostly in an object stream (as Acrobat
// writes them), made here byte by byte with a second, separate making of the standard's own steps,
// so Remove Password is tried on a lock it didn't make. Its title (in the object stream) and its
// page's words (a stream of its own) are what's checked after.
export async function objStmLocked(file, password, { title = 'Quarterly plan', words = 'Locked words in a stream' } = {}) {
  const crypto = await import('node:crypto')
  const zlib = await import('node:zlib')
  const sha = (alg, ...b) => crypto.createHash(alg).update(Buffer.concat(b)).digest()
  const hash6 = (pw, salt, u = Buffer.alloc(0)) => {
    let k = sha('sha256', pw, salt, u)
    let e = Buffer.from([0])
    for (let i = 0; i < 64 || e[e.length - 1] > i - 32; i++) {
      const c = crypto.createCipheriv('aes-128-cbc', k.subarray(0, 16), k.subarray(16, 32)); c.setAutoPadding(false)
      e = Buffer.concat([c.update(Buffer.concat(Array(64).fill(Buffer.concat([pw, k, u])))), c.final()])
      k = sha(['sha256', 'sha384', 'sha512'][[...e.subarray(0, 16)].reduce((a, b) => a + b, 0) % 3], e)
    }
    return k.subarray(0, 32)
  }
  const raw = (key, data) => { const c = crypto.createCipheriv('aes-256-cbc', key, Buffer.alloc(16)); c.setAutoPadding(false); return Buffer.concat([c.update(data), c.final()]) }
  const seal = (key, data) => { const iv = crypto.randomBytes(16); const c = crypto.createCipheriv('aes-256-cbc', key, iv); return Buffer.concat([iv, c.update(data), c.final()]) }
  const pw = Buffer.from(password, 'utf8')
  const fk = crypto.randomBytes(32)
  const [uv, uk, ov, ok2] = [8, 8, 8, 8].map((n) => crypto.randomBytes(n))
  const U = Buffer.concat([hash6(pw, uv), uv, uk])
  const O = Buffer.concat([hash6(pw, ov, U), ov, ok2])
  const perms = Buffer.alloc(16); perms.writeInt32LE(-4); perms.writeUInt32LE(0xffffffff, 4); perms.write('Tadb', 8, 'latin1')
  const ecb = crypto.createCipheriv('aes-256-ecb', fk, null); ecb.setAutoPadding(false)
  const Perms = Buffer.concat([ecb.update(perms), ecb.final()])
  const hex = (b) => `<${b.toString('hex')}>`
  // 1 catalog, 2 pages, 3 page, 5 font, 6 info: in the object stream (7); 4 the page's words.
  const inStm = {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    5: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    6: `<< /Title (${title}) >>`,
  }
  let head = ''
  let body = ''
  for (const [n, o] of Object.entries(inStm)) { head += `${n} ${body.length} `; body += `${o}\n` }
  const stm = Buffer.from(head + body)
  const stmSealed = seal(fk, zlib.deflateSync(stm))
  const page = seal(fk, zlib.deflateSync(Buffer.from(`BT /F1 18 Tf 72 700 Td (${words}) Tj ET`)))
  const parts = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')]
  const at = {}
  const add = (n, b) => { at[n] = parts.reduce((s, p) => s + p.length, 0); parts.push(Buffer.from(`${n} 0 obj\n`), b, Buffer.from('\nendobj\n')) }
  add(4, Buffer.concat([Buffer.from(`<< /Length ${page.length} /Filter /FlateDecode >>\nstream\n`), page, Buffer.from('\nendstream')]))
  add(7, Buffer.concat([Buffer.from(`<< /Type /ObjStm /N ${Object.keys(inStm).length} /First ${head.length} /Length ${stmSealed.length} /Filter /FlateDecode >>\nstream\n`), stmSealed, Buffer.from('\nendstream')]))
  add(8, Buffer.from(`<< /Filter /Standard /V 5 /R 6 /Length 256 /P -4 /CF << /StdCF << /AuthEvent /DocOpen /CFM /AESV3 /Length 32 >> >> /StmF /StdCF /StrF /StdCF /O ${hex(O)} /U ${hex(U)} /OE ${hex(raw(hash6(pw, ok2, U), fk))} /UE ${hex(raw(hash6(pw, uk), fk))} /Perms ${hex(Perms)} >>`))
  const id = crypto.randomBytes(16).toString('hex')
  // The cross-reference stream (never encrypted): 0 free, 1-3 and 5-6 in 7, 4, 7, 8 and itself (9) in the file.
  const xrefAt = parts.reduce((s, p) => s + p.length, 0)
  const row = (t, a, b) => Buffer.from([t, (a >> 24) & 255, (a >> 16) & 255, (a >> 8) & 255, a & 255, b])
  const inIdx = Object.keys(inStm).map(Number)
  const rows = Buffer.concat([row(0, 0, 255), ...[1, 2, 3].map((n) => row(2, 7, inIdx.indexOf(n))), row(1, at[4], 0), ...[5, 6].map((n) => row(2, 7, inIdx.indexOf(n))), row(1, at[7], 0), row(1, at[8], 0), row(1, xrefAt, 0)])
  parts.push(Buffer.from(`9 0 obj\n<< /Type /XRef /Size 10 /W [1 4 1] /Root 1 0 R /Info 6 0 R /Encrypt 8 0 R /ID [<${id}> <${id}>] /Length ${rows.length} >>\nstream\n`), rows, Buffer.from(`\nendstream\nendobj\nstartxref\n${xrefAt}\n%%EOF\n`))
  fs.writeFileSync(file, Buffer.concat(parts))
  return file
}
