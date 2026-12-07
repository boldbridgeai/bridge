// Comprehensive test suite for BR-008: PDF and Picture tools pack + Detect Fields.
// Exercises every new & upgraded tool on awkward real fixture files:
// - pdf-forms: read/fill/flatten existing AcroForm (text, checkbox, radio, dropdown), Detect Fields
//   on flat non-fillable form PDFs (underlines, vector lines, empty boxes, checkboxes), single-pass
//   detect+fill+flatten, and full bridge_tool MCP invocation.
// - pdf-compress: no-bloat "Already optimised" guardrail on tiny already-optimized PDFs.
// - pdf-to-images: multi-page PDF with rotated 90° page -> folder of PNGs & single-page JPEG at DPI.
// - pdf-crop: auto-trim whitespace, custom margins on rotated 90° page (visual geometry check),
//   mm/in units, page range, and over-crop guardrail.
// - pdf-page-numbers: position, "Page 1 of N", start number, skip first page, rotated 90° page.
// - md-to-pdf: blocks ALL remote URLs by default (verified with local HTTP spy!), preserves local
//   images/tables/code/lists, opt-in remote image fetch, and pasted Markdown without a file.
// - web-to-pdf: local HTML blocks external assets by default, strips scripts, explicit HTTP URL fetch.
// - office-to-pdf: real .docx, real multi-sheet .xlsx (with formulas), .csv, and .pptx to PDF.
// - pdf-translate: layout-preserving PDF translation via stub AI model preserving embedded images.
// - img-rotate: EXIF orientation-6 JPEG rotate 90° & horizontal flip (pixel-verified!), custom 45° PNG.
// - img-crop: EXIF orientation-6 JPEG 1:1 top crop (pixel-verified!), 16:9, custom px clamping & percent.
// - img-redact: pixel-level assertion that redacted boxes are irreversibly (0,0,0), outside intact,
//   EXIF GPS/camera stripped by default, plus pixelate and blur modes.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import zlib from 'node:zlib'
import JSZip from 'jszip'
import sharp from 'sharp'
import ExcelJS from 'exceljs'
import { PDFDocument, PDFName, PDFRawStream, StandardFonts, degrees, rgb } from 'pdf-lib'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { startKit, startModel, checks, TEST, ROOT } from '../lib/harness.mjs'
import { textPdf, ballPng, wordDoc, readPdf, detailsOf, everything } from '../lib/toolfiles.mjs'
import * as webget from '../../server/tools/webget.js'

const { ok, done } = checks('tools-pdf-pack')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }

// Local HTTP spy server to prove remote URL loads are strictly blocked by default and work when opted in.
const spyHits = []
const TINY_PNG = await sharp({ create: { width: 40, height: 30, channels: 4, background: { r: 30, g: 160, b: 90, alpha: 1 } } }).png().toBuffer()
const spyServer = http.createServer((req, res) => {
  spyHits.push(req.url)
  if (req.url === '/article.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(`<!doctype html><html><head><title>Bridge Field Report</title><style>body{color:red}</style><script>window.BAD_SCRIPT_MARKER=1</script></head><body><h1>Field Report</h1><p>Offline-first tools are fast.</p><table><tr><th>Item</th><th>Status</th></tr><tr><td>Forms</td><td>Ready</td></tr></table><img src="/sub-tracker.png" alt="tracker"></body></html>`)
    return
  }
  if (req.url.endsWith('.png')) {
    res.writeHead(200, { 'content-type': 'image/png' })
    res.end(TINY_PNG)
    return
  }
  // A page that sends whoever asks on to another address on this computer (another origin).
  if (req.url === '/to-other') {
    res.writeHead(302, { location: `${otherBase}/inside.html` })
    res.end()
    return
  }
  // 200 MB with no length given, as fast as it's taken: bigSent is how much went before it was dropped.
  if (req.url === '/big') {
    res.writeHead(200, { 'content-type': 'text/html' })
    const chunk = Buffer.alloc(1 << 20, 0x61)
    bigSent = 0
    const more = () => { while (bigSent < 200 * chunk.length) { bigSent += chunk.length; if (!res.write(chunk)) return res.once('drain', more) } res.end() }
    res.on('error', () => {})
    more()
    return
  }
  res.writeHead(404)
  res.end('nope')
})
let bigSent = 0
await new Promise((r) => spyServer.listen(0, '127.0.0.1', r))
const spyPort = spyServer.address().port
const spyBase = `http://127.0.0.1:${spyPort}`
// Another server on this computer: what a page must never send Bridge AI on to.
const otherHits = []
const otherServer = http.createServer((req, res) => { otherHits.push(req.url); res.writeHead(200, { 'content-type': 'text/html' }); res.end('<html><head><title>Inside</title></head><body><h1>INSIDE ONLY</h1></body></html>') })
await new Promise((r) => otherServer.listen(0, '127.0.0.1', r))
const otherBase = `http://127.0.0.1:${otherServer.address().port}`

// A zip written by hand, so a part can say it's smaller than it unpacks to (size: what it says).
function zipOf(parts) {
  const locals = [], cen = []
  let off = 0
  for (const p of parts) {
    const raw = Buffer.isBuffer(p.data) ? p.data : Buffer.from(p.data)
    const packed = zlib.deflateRawSync(raw, { level: 1 })
    const crc = zlib.crc32(raw)
    const name = Buffer.from(p.name)
    const said = p.size ?? raw.length
    const lh = Buffer.alloc(30)
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc >>> 0, 14)
    lh.writeUInt32LE(packed.length, 18); lh.writeUInt32LE(said, 22); lh.writeUInt16LE(name.length, 26)
    const ch = Buffer.alloc(46)
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(crc >>> 0, 16)
    ch.writeUInt32LE(packed.length, 20); ch.writeUInt32LE(said, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42)
    locals.push(lh, name, packed)
    cen.push(ch, name)
    off += 30 + name.length + packed.length
  }
  const cd = Buffer.concat(cen)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(parts.length, 8); end.writeUInt16LE(parts.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16)
  return Buffer.concat([...locals, cd, end])
}

const model = await startModel('tools-pdf-pack')
const kit = await startKit('tools-pdf-pack', {
  env: {
    BRIDGE_TOOLS_HELPER: path.join(TEST, '.out', 'no-such-helper'),
    BRIDGE_NO_SOFFICE: '1',
  },
})

const H = kit.home
const docs = path.join(H, 'Documents')
const placeDir = path.join(H, 'FormPlace')
fs.mkdirSync(docs, { recursive: true })
fs.mkdirSync(placeDir, { recursive: true })
const D = (...p) => path.join(docs, ...p)
const at = (name) => ({ root: 'home', path: `Documents/${name}` })

async function run(tool, inputs, opts = {}, door = 'page') {
  const r = await fetch(`${kit.url}/api/tools/run`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tool, inputs, opts, door, wait: 30000 }),
  })
  let j = await r.json()
  if (!r.ok) return { refused: true, status: r.status, ...j }
  for (let i = 0; j.state === 'running' && i < 60; i++) j = await kit.api(`/tools/jobs/${j.id}?wait=1`)
  return j
}
const mcp = async (args) => {
  const r = await kit.api('/mcp-server/call', { name: 'bridge_tool', args, client: { name: 'Pack Test', version: '1' } })
  return { text: r.result.content.map((c) => c.text).join('\n'), isError: !!r.result.isError }
}

// Helper: build an interactive AcroForm PDF with text, checkbox, radio, and dropdown fields.
async function makeInteractiveFormPdf(file) {
  const doc = await PDFDocument.create()
  const page = doc.addPage([612, 792])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const form = doc.getForm()
  page.drawText('Application Form', { x: 60, y: 740, size: 18, font })
  const name = form.createTextField('applicant_name')
  name.addToPage(page, { x: 60, y: 690, width: 220, height: 22 })
  const agree = form.createCheckBox('agree_terms')
  agree.addToPage(page, { x: 60, y: 640, width: 16, height: 16 })
  const plan = form.createRadioGroup('plan_tier')
  plan.addOptionToPage('Starter', page, { x: 60, y: 590, width: 14, height: 14 })
  plan.addOptionToPage('Pro', page, { x: 140, y: 590, width: 14, height: 14 })
  const country = form.createDropdown('country')
  country.setOptions(['Canada', 'Germany', 'Japan'])
  country.addToPage(page, { x: 60, y: 530, width: 160, height: 22 })
  fs.writeFileSync(file, await doc.save())
  return file
}

// Helper: build a flat NON-FILLABLE form PDF (zero AcroForm fields!) with underlines, vector line,
// bordered multiline box, drawn checkbox square, and colon label.
async function makeFlatFormPdf(file) {
  const doc = await PDFDocument.create()
  const page = doc.addPage([612, 792])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  page.drawText('Vendor Onboarding Form', { x: 60, y: 740, size: 16, font })
  page.drawText('Full Name: ________________________', { x: 60, y: 690, size: 12, font })
  page.drawText('Email:', { x: 60, y: 645, size: 12, font })
  page.drawLine({ start: { x: 112, y: 643 }, end: { x: 340, y: 643 }, thickness: 1, color: rgb(0, 0, 0) })
  page.drawText('Date:', { x: 60, y: 600, size: 12, font })
  page.drawText('Notes:', { x: 60, y: 555, size: 12, font })
  page.drawRectangle({ x: 60, y: 480, width: 320, height: 60, borderColor: rgb(0, 0, 0), borderWidth: 1 })
  page.drawRectangle({ x: 60, y: 440, width: 14, height: 14, borderColor: rgb(0, 0, 0), borderWidth: 1 })
  page.drawText('I agree to the terms', { x: 82, y: 442, size: 12, font })
  page.drawText('Signature: ____________________', { x: 60, y: 390, size: 12, font })
  fs.writeFileSync(file, await doc.save())
  return file
}

// Helper: build a 3-page PDF where page 2 is rotated 90° clockwise.
async function makeRotatedMultiPagePdf(file) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const p1 = doc.addPage([612, 792])
  p1.drawText('Portrait Page One', { x: 140, y: 400, size: 18, font })
  const p2 = doc.addPage([612, 792])
  p2.setRotation(degrees(90))
  p2.drawText('Sideways Page Two', { x: 140, y: 400, size: 18, font })
  const p3 = doc.addPage([612, 792])
  p3.drawText('Portrait Page Three', { x: 140, y: 400, size: 18, font })
  fs.writeFileSync(file, await doc.save())
  return file
}

// Helper: build a minimal valid .pptx with 2 slides & speaker notes.
async function makePptx(file) {
  const zip = new JSZip()
  zip.file('ppt/slides/slide1.xml', '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Q4 Launch Deck</a:t></a:r></a:p><a:p><a:r><a:t>All tools run locally</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>')
  zip.file('ppt/slides/slide2.xml', '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Next Milestones</a:t></a:r></a:p><a:p><a:r><a:t>Zero telemetry leaks</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>')
  zip.file('ppt/notesSlides/notesSlide1.xml', '<p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Mention private Markdown export</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>')
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  return file
}

// Helper: asymmetric 200x100 JPEG saved with EXIF orientation 6 (displayed 100w x 200h portrait):
// Visually: TL=blue, TR=red, BL=white, BR=green; also includes GPS + camera EXIF.
async function makeOrientedPhoto(file) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect x="0" y="0" width="100" height="50" fill="#ff0000"/><rect x="100" y="0" width="100" height="50" fill="#00ff00"/><rect x="0" y="50" width="100" height="50" fill="#0000ff"/><rect x="100" y="50" width="100" height="50" fill="#ffffff"/></svg>'
  await sharp(Buffer.from(svg))
    .jpeg({ quality: 96 })
    .withExif({
      IFD0: { Make: 'Bridge', Model: 'Test Phone 1' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '37/1 46/1 3000/100', GPSLongitudeRef: 'W', GPSLongitude: '122/1 25/1 1000/100' },
    })
    .withMetadata({ orientation: 6 })
    .toFile(file)
  return file
}

const pixelAt = async (file, x, y) => {
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true })
  const off = (y * info.width + x) * info.channels
  return [data[off], data[off + 1], data[off + 2]]
}

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/places', { path: placeDir })
  await kit.api('/settings', { mcpServer: { on: true } }, 'PATCH')

  // ---------- 1. Catalog, Telemetry & MCP Exposure ----------
  await part('catalog, telemetry and MCP exposure', async () => {
    const c = await kit.api('/tools')
    const ids = c.tools.map((t) => t.id)
    const want = ['pdf-forms', 'pdf-to-images', 'pdf-crop', 'pdf-page-numbers', 'md-to-pdf', 'web-to-pdf', 'office-to-pdf', 'pdf-translate', 'img-rotate', 'img-crop', 'img-redact']
    ok(want.every((id) => ids.includes(id)), 'all 11 new PDF and picture tools are offered in the catalog', want.filter((id) => !ids.includes(id)))
    const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared', 'telemetry-schema.json'), 'utf8'))
    ok(want.every((id) => !!schema.counters[`tools.run.${id}`]), 'all 11 new tools are registered in telemetry-schema.json')
    const mcpList = await mcp({ action: 'list' })
    ok(!mcpList.isError && /^pdf-forms: Fill and Detect Fields\./m.test(mcpList.text) && /^pdf-crop:/m.test(mcpList.text) && /^img-redact:/m.test(mcpList.text) && !/^pdf-translate:/m.test(mcpList.text), 'MCP bridge_tool exposes the new local tools including pdf-forms and excludes pdf-translate', mcpList.text.match(/^(pdf-forms|pdf-crop|img-redact|pdf-translate):.*$/gm))
  })

  // ---------- 2. Fill & Flatten Forms + Detect Fields (pdf-forms) ----------
  await part('pdf-forms: existing AcroForm read, fill and flatten', async () => {
    await makeInteractiveFormPdf(D('Application.pdf'))
    const listed = await run('pdf-forms', [at('Application.pdf')], { action: 'list' })
    ok(listed.state === 'done' && !listed.outputs.length && /applicant_name \(text/.test(listed.text) && /agree_terms \(checkbox/.test(listed.text) && /plan_tier \(radio.*Starter \| Pro/.test(listed.text) && /country \(dropdown.*Canada \| Germany \| Japan/.test(listed.text), 'lists text, checkbox, radio and dropdown fields without writing a file', listed.text)

    const filled = await run('pdf-forms', [at('Application.pdf')], {
      action: 'fill',
      values: 'applicant_name = Ada Lovelace\nagree_terms = true\nplan_tier = Pro\ncountry = Japan',
      flatten: false,
    })
    const fDoc = await PDFDocument.load(fs.readFileSync(D('Application (filled).pdf')))
    const form = fDoc.getForm()
    ok(filled.state === 'done'
      && form.getTextField('applicant_name').getText() === 'Ada Lovelace'
      && form.getCheckBox('agree_terms').isChecked()
      && form.getRadioGroup('plan_tier').getSelected() === 'Pro'
      && form.getDropdown('country').getSelected().join() === 'Japan',
      'fills all four AcroForm field types cleanly while keeping fields interactive', filled.notes)

    const flat = await run('pdf-forms', [at('Application.pdf')], {
      action: 'fill',
      values: 'applicant_name = Ada Lovelace\nagree_terms = yes\nplan_tier = Starter\ncountry = Germany',
      flatten: true,
    })
    const flDoc = await PDFDocument.load(fs.readFileSync(D('Application (filled, flattened).pdf')))
    const flRead = await readPdf(D('Application (filled, flattened).pdf'))
    ok(flat.state === 'done' && flDoc.getForm().getFields().length === 0 && /Ada Lovelace/.test(flRead.pages[0].text), 'flatten permanently bakes values into page content and removes editable form fields', { count: flDoc.getForm().getFields().length, text: flRead.pages[0].text })
  })

  await part('pdf-forms: Detect Fields on flat non-fillable PDF + MCP', async () => {
    await makeFlatFormPdf(D('FlatForm.pdf'))
    const beforeDoc = await PDFDocument.load(fs.readFileSync(D('FlatForm.pdf')))
    ok(beforeDoc.getForm().getFields().length === 0, 'fixture starts as a flat PDF with zero AcroForm fields')

    // 1. Detect only -> creates real interactive AcroForm fields with sensible names.
    const det = await run('pdf-forms', [at('FlatForm.pdf')], { action: 'detect' })
    const detDoc = await PDFDocument.load(fs.readFileSync(D('FlatForm (fillable).pdf')))
    const detNames = detDoc.getForm().getFields().map((f) => f.getName())
    ok(det.state === 'done'
      && detNames.includes('name')
      && detNames.includes('email')
      && detNames.includes('date')
      && detNames.includes('notes')
      && detNames.includes('agree')
      && detNames.includes('signature')
      && detDoc.getForm().getCheckBox('agree') != null
      && detDoc.getForm().getTextField('notes').isMultiline(),
      'Detect Fields finds underlines, vector lines, colon labels, bordered multiline boxes and checkbox squares with semantic names', detNames)

    // 2. Single-pass Detect + Fill + Flatten!
    const onePass = await run('pdf-forms', [at('FlatForm.pdf')], {
      action: 'fill',
      detectFields: true,
      values: 'name = Alan Turing\nemail = alan@example.com\ndate = 2026-12-07\nagree = true\nsignature = A. Turing',
      flatten: true,
    })
    const opDoc = await PDFDocument.load(fs.readFileSync(D('FlatForm (filled, flattened).pdf')))
    const opRead = await readPdf(D('FlatForm (filled, flattened).pdf'))
    ok(onePass.state === 'done' && opDoc.getForm().getFields().length === 0 && /Alan Turing/.test(opRead.pages[0].text) && /alan@example\.com/.test(opRead.pages[0].text), 'single-pass detect + fill + flatten works on a flat PDF', { notes: onePass.notes, text: opRead.pages[0].text })

    // 3. Detect Fields + Fill over bridge_tool MCP (passing structured JSON object values!).
    await makeFlatFormPdf(path.join(placeDir, 'Vendor.pdf'))
    const mcpRes = await mcp({
      action: 'run',
      tool: 'pdf-forms',
      files: ['bridge://files/FormPlace/Vendor.pdf'],
      options: { detectFields: true, values: { name: 'Grace Hopper', email: 'grace@example.com', agree: true }, flatten: false },
    })
    const mcpPdf = path.join(placeDir, 'Vendor (filled).pdf')
    const mcpDoc = fs.existsSync(mcpPdf) ? await PDFDocument.load(fs.readFileSync(mcpPdf)) : null
    ok(!mcpRes.isError && /bridge:\/\/files\/FormPlace\/Vendor%20\(filled\)\.pdf/.test(mcpRes.text) && mcpDoc?.getForm().getTextField('name').getText() === 'Grace Hopper' && mcpDoc?.getForm().getCheckBox('agree').isChecked(), 'Detect Fields + Fill works cleanly over bridge_tool MCP with object options', mcpRes.text)
  })

  // ---------- 3. No-bloat PDF Compression Guardrail (pdf-compress) ----------
  await part('pdf-compress: Already optimised no-bloat guardrail', async () => {
    await textPdf(D('Tiny.pdf'), [['Short already-optimized note']])
    const origSize = fs.statSync(D('Tiny.pdf')).size
    const comp = await run('pdf-compress', [at('Tiny.pdf')], { level: 'quality' })
    ok(comp.state === 'done'
      && !comp.outputs.length
      && !fs.existsSync(D('Tiny (compressed).pdf'))
      && /Already optimised/.test(comp.notes.join(' '))
      && /already about as small as it gets, so no copy was made/.test(comp.notes.join(' ')),
      'never saves a bigger or same-size copy on already-optimized PDF, with Already optimised size note', { origSize, notes: comp.notes })
  })

  // ---------- 4. PDF to Pictures (pdf-to-images) ----------
  await part('pdf-to-images: multi-page rotated PDF to PNG folder and single JPEG', async () => {
    await makeRotatedMultiPagePdf(D('Deck3.pdf'))
    const pngs = await run('pdf-to-images', [at('Deck3.pdf')], { format: 'png', dpi: '150' })
    const dir = D('Deck3 (pictures)')
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []
    const m1 = files.length === 3 ? await sharp(path.join(dir, 'Deck3 p1.png')).metadata() : {}
    const m2 = files.length === 3 ? await sharp(path.join(dir, 'Deck3 p2.png')).metadata() : {}
    ok(pngs.state === 'done'
      && files.join() === 'Deck3 p1.png,Deck3 p2.png,Deck3 p3.png'
      && m1.format === 'png' && m1.height > m1.width && Math.abs(m1.width - 1275) <= 2
      && m2.format === 'png' && m2.width > m2.height && Math.abs(m2.width - 1650) <= 2,
      'multi-page PDF renders into a new folder at 150 DPI, respecting 90° page rotation', { files, m1: [m1.width, m1.height], m2: [m2.width, m2.height] })

    const oneJpg = await run('pdf-to-images', [at('Deck3.pdf')], { format: 'jpeg', dpi: '72', quality: 80, pages: '2' })
    const jm = fs.existsSync(D('Deck3 p2.jpg')) ? await sharp(D('Deck3 p2.jpg')).metadata() : {}
    ok(oneJpg.state === 'done' && jm.format === 'jpeg' && Math.abs(jm.width - 792) <= 2 && Math.abs(jm.height - 612) <= 2, 'single selected rotated page saves as landscape JPEG beside the PDF at 72 DPI', { jm: [jm.width, jm.height, jm.format], out: oneJpg.outputs })
  })

  // ---------- 5. Crop PDF (pdf-crop) ----------
  await part('pdf.js tools: a small PDF whose page unpacks to 100 MB is turned away first', async () => {
    // One page whose content stream (zlib) unpacks to 100 MB of spaces: about 100 KB on disk.
    const stream = zlib.deflateSync(Buffer.concat([Buffer.from('BT /F1 12 Tf 72 720 Td (bomb) Tj ET\n'), Buffer.alloc(100 * 1024 * 1024, 0x20)]), { level: 1 })
    const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
    const parts = [Buffer.from('%PDF-1.4\n')], offs = []
    let pos = parts[0].length
    objs.forEach((o, i) => {
      offs.push(pos)
      const b = o ? Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`) : Buffer.concat([Buffer.from(`${i + 1} 0 obj\n<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`), stream, Buffer.from('\nendstream\nendobj\n')])
      parts.push(b); pos += b.length
    })
    parts.push(Buffer.from(`xref\n0 6\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`))
    fs.writeFileSync(D('Bomb.pdf'), Buffer.concat(parts))
    const pics = await run('pdf-to-images', [at('Bomb.pdf')])
    const detect = await run('pdf-forms', [at('Bomb.pdf')], { action: 'detect' })
    ok(fs.statSync(D('Bomb.pdf')).size < 1024 * 1024 && pics.state === 'failed' && /unpacks to too much/.test(pics.error?.why || '') && detect.state === 'failed' && /unpacks to too much/.test(detect.error?.why || ''),
      'PDF to Pictures and Detect Fields turn away a PDF whose page unpacks to 100 MB before pdf.js reads it', { pics: pics.error || pics.state, detect: detect.error || detect.state })
  })

  await part('pdf-crop: auto-trim whitespace and rotated 90° custom margins', async () => {
    await makeRotatedMultiPagePdf(D('ToCrop.pdf'))
    // Auto-trim whitespace on page 1 (text centered around x=140, y=400 with generous margins).
    const auto = await run('pdf-crop', [at('ToCrop.pdf')], { mode: 'auto', padding: 12, pages: '1' })
    const autoTask = pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(D('ToCrop (cropped).pdf'))), verbosity: 0, isEvalSupported: false })
    const autoPdf = await autoTask.promise
    const vp1 = (await autoPdf.getPage(1)).getViewport({ scale: 1 })
    const vp3 = (await autoPdf.getPage(3)).getViewport({ scale: 1 })
    await autoTask.destroy()
    ok(auto.state === 'done' && vp1.width < 450 && vp1.height < 120 && Math.round(vp3.width) === 612 && Math.round(vp3.height) === 792, 'auto-trim removes blank whitespace on selected page while leaving unselected pages untouched', { vp1: [vp1.width, vp1.height], vp3: [vp3.width, vp3.height] })

    // Custom visual margins on rotated 90° page 2 (displayed 792w x 612h): trim left=72, right=72, top=36, bottom=36 -> 648w x 540h!
    const rotCrop = await run('pdf-crop', [at('ToCrop.pdf')], { mode: 'custom', unit: 'pt', left: 72, right: 72, top: 36, bottom: 36, pages: '2' })
    const rotTask = pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(D('ToCrop (cropped) 2.pdf'))), verbosity: 0, isEvalSupported: false })
    const rotPdf = await rotTask.promise
    const rvp2 = (await rotPdf.getPage(2)).getViewport({ scale: 1 })
    await rotTask.destroy()
    ok(rotCrop.state === 'done' && Math.round(rvp2.width) === 648 && Math.round(rvp2.height) === 540, 'custom margins respect 90° page rotation (792×612 visual -> 648×540)', { width: rvp2.width, height: rvp2.height })

    // Custom margins in inches (1 in = 72 pt) on page 3.
    const inCrop = await run('pdf-crop', [at('ToCrop.pdf')], { mode: 'custom', unit: 'in', left: 1, right: 1, top: 1, bottom: 1, pages: '3' })
    const inTask = pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(D('ToCrop (cropped) 3.pdf'))), verbosity: 0, isEvalSupported: false })
    const inPdf = await inTask.promise
    const ivp3 = (await inPdf.getPage(3)).getViewport({ scale: 1 })
    await inTask.destroy()
    ok(inCrop.state === 'done' && Math.round(ivp3.width) === 468 && Math.round(ivp3.height) === 648, 'unit conversion (inches) trims exact 72pt per inch', { width: ivp3.width, height: ivp3.height })

    // Guardrail: margins bigger than page fail cleanly.
    const tooMuch = await run('pdf-crop', [at('ToCrop.pdf')], { mode: 'custom', unit: 'pt', left: 400, right: 400 })
    ok(tooMuch.state === 'failed' && /bigger than the page/.test(tooMuch.error.why), 'margins larger than the page are rejected cleanly', tooMuch.error)
  })

  // ---------- 6. Add Page Numbers (pdf-page-numbers) ----------
  await part('pdf-page-numbers: format, skipFirst and rotated 90° page', async () => {
    const num = await run('pdf-page-numbers', [at('Deck3.pdf')], {
      position: 'bottom-right',
      format: 'page-of',
      start: 1,
      skipFirst: true,
      fontSize: 11,
      margin: 28,
    })
    const r = await readPdf(D('Deck3 (numbered).pdf'))
    // Check page 2 text transform is rotated 90° so number reads upright on the rotated page!
    const t2 = pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(D('Deck3 (numbered).pdf'))), verbosity: 0, isEvalSupported: false })
    const d2 = await t2.promise
    const tc2 = await (await d2.getPage(2)).getTextContent()
    const numItem = tc2.items.find((x) => /Page 2 of 3/.test(x.str))
    await t2.destroy()
    ok(num.state === 'done'
      && !/Page 1 of 3/.test(r.pages[0].text)
      && /Page 2 of 3/.test(r.pages[1].text)
      && /Page 3 of 3/.test(r.pages[2].text)
      && numItem && Math.abs(numItem.transform[1]) > 5 && Math.abs(numItem.transform[0]) < 1,
      'skips first page, stamps "Page 2 of 3" upright on 90° rotated page, and "Page 3 of 3" on page 3',
      { p1: r.pages[0].text, p2: r.pages[1].text, p3: r.pages[2].text, transform: numItem?.transform })
  })

  // ---------- 7. Private Markdown to PDF (md-to-pdf) ----------
  await part('md-to-pdf: blocks external URLs by default, supports local images, opt-in remote, and pasted text', async () => {
    await ballPng(D('chart.png'))
    const md = [
      '# Quarterly Privacy Audit',
      '',
      'All **Markdown** tools block *external* requests by default.',
      '',
      '- Local image preserved',
      '- Remote pixels blocked',
      '',
      '| Metric | Value |',
      '| --- | --- |',
      '| Requests | 0 |',
      '| Local | 100% |',
      '',
      '```js',
      'const privateByDefault = true',
      '```',
      '',
      '![Local Chart](./chart.png)',
      `![Spy Pixel](${spyBase}/md-pixel.png)`,
      '![Evil Tracker](https://evil.example/pixel.png)',
      `<img src="${spyBase}/md-html-pixel.png" alt="html spy">`,
    ].join('\n')
    fs.writeFileSync(D('Audit.md'), md)

    spyHits.length = 0
    const priv = await run('md-to-pdf', [at('Audit.md')])
    const privRead = await readPdf(D('Audit.pdf'))
    const privDoc = await PDFDocument.load(fs.readFileSync(D('Audit.pdf')))
    const privImages = [...privDoc.context.enumerateIndirectObjects()].filter(([, o]) => o instanceof PDFRawStream && o.dict.lookup(PDFName.of('Subtype')) === PDFName.of('Image'))
    ok(priv.state === 'done'
      && spyHits.length === 0
      && /blocked 3 external URLs/i.test(priv.notes.join(' '))
      && privImages.length === 1
      && /Quarterly Privacy Audit/.test(privRead.pages[0].text)
      && /privateByDefault/.test(privRead.pages[0].text)
      && /Metric/.test(privRead.pages[0].text),
      'default Markdown to PDF makes ZERO external requests, blocks all 3 remote URLs, embeds the local image, and preserves tables/code/lists',
      { spyHits, images: privImages.length, notes: priv.notes })

    // Opt-in remote images: pictures on the web would load, but these two are on this computer
    // (127.0.0.1), where a Markdown file's pictures never lead, so they're left out and said so.
    spyHits.length = 0
    const optIn = await run('md-to-pdf', [at('Audit.md')], { allowRemoteImages: true })
    ok(optIn.state === 'done' && spyHits.length === 0 && /2 pictures point at this computer or your local network/.test(optIn.notes.join(' ')),
      'with Allow remote images on, a Markdown file\'s pictures on this computer or the local network are still not fetched, and the note says so', { spyHits, notes: optIn.notes })

    // Nor over MCP, where remote pictures stay off whatever the options say (pasted Markdown, and a
    // run asked as MCP's straight to the tools engine).
    spyHits.length = 0
    const viaMcp = await mcp({ action: 'run', tool: 'md-to-pdf', files: [], options: { markdown: `# Mcp Pixel\n\n![p](${spyBase}/mcp-pixel.png)`, allowRemoteImages: true } })
    const rawMcp = await fetch(`${kit.url}/api/tools/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tool: 'md-to-pdf', inputs: [], door: 'mcp', wait: 30000, opts: { markdown: `# Door Pixel\n\n![p](${spyBase}/door-pixel.png)`, allowRemoteImages: true } }) }).then((r) => r.json())
    ok(!viaMcp.isError && rawMcp.state === 'done' && spyHits.length === 0,
      'over MCP, Markdown to PDF fetches no remote pictures even with allowRemoteImages', { spyHits, mcp: viaMcp.text, raw: rawMcp.state })

    // A picture of more than 100 megapixels (a few hundred KB as a PNG) is left out, not decoded.
    await sharp({ create: { width: 11000, height: 10000, channels: 3, background: { r: 90, g: 90, b: 90 } } }).png({ compressionLevel: 9 }).toFile(D('Huge.png'))
    fs.writeFileSync(D('HugePic.md'), '# Huge\n\n![huge](./Huge.png)\n')
    const hugeMd = await run('md-to-pdf', [at('HugePic.md')])
    const hugeDoc = hugeMd.state === 'done' ? await PDFDocument.load(fs.readFileSync(D('HugePic.pdf'))) : null
    const hugeImages = hugeDoc ? [...hugeDoc.context.enumerateIndirectObjects()].filter(([, o]) => o instanceof PDFRawStream && o.dict.lookup(PDFName.of('Subtype')) === PDFName.of('Image')) : null
    ok(hugeMd.state === 'done' && hugeImages?.length === 0, 'a 110-megapixel picture in Markdown is left out rather than decoded', { state: hugeMd.state, images: hugeImages?.length })

    // Pasted Markdown without any file input -> saved in Downloads!
    const pasted = await run('md-to-pdf', [], { markdown: '# Pasted Memo\n\nTyped directly with no file.' })
    const dlPdf = path.join(H, 'Downloads', 'Pasted Memo.pdf')
    ok(pasted.state === 'done' && fs.existsSync(dlPdf) && /Typed directly with no file/.test((await readPdf(dlPdf)).pages[0].text), 'pasted Markdown converts cleanly without a file', pasted.outputs)
  })

  // ---------- 8. Web Page to PDF (web-to-pdf) ----------
  await part('web-to-pdf: local HTML privacy guardrail and explicit URL fetch', async () => {
    fs.writeFileSync(D('LocalPage.html'), `<!doctype html><html><head><title>Local Spec</title><link rel="stylesheet" href="${spyBase}/style.css"><script>SECRET_SCRIPT_TEXT()</script></head><body><h1>Local Spec</h1><p>Works offline.</p><img src="./chart.png"><img src="${spyBase}/local-html-spy.png"></body></html>`)
    spyHits.length = 0
    const localRun = await run('web-to-pdf', [at('LocalPage.html')])
    const lr = await readPdf(D('LocalPage.pdf'))
    ok(localRun.state === 'done'
      && spyHits.length === 0
      && /Local Spec/.test(lr.pages[0].text)
      && /Works offline/.test(lr.pages[0].text)
      && !/SECRET_SCRIPT_TEXT/.test(lr.pages[0].text)
      && /blocked 2 external resources/i.test(localRun.notes.join(' ')),
      'local HTML blocks external stylesheet & image by default, strips scripts, and converts locally',
      { spyHits, text: lr.pages[0].text, notes: localRun.notes })

    // Explicit URL fetch (blocks embedded remote image unless allowRemoteAssets is enabled).
    spyHits.length = 0
    const urlRun = await run('web-to-pdf', [], { url: `${spyBase}/article.html` })
    const fetchedPdf = path.join(H, 'Downloads', 'Bridge Field Report.pdf')
    const fr = fs.existsSync(fetchedPdf) ? await readPdf(fetchedPdf) : null
    ok(urlRun.state === 'done'
      && spyHits.length === 1 && spyHits[0] === '/article.html'
      && fr && /Field Report/.test(fr.pages[0].text) && /Offline-first tools/.test(fr.pages[0].text) && !/BAD_SCRIPT_MARKER/.test(fr.pages[0].text),
      'explicit URL fetches only that page (blocking third-party subresources by default) and converts to PDF',
      { spyHits, text: fr?.pages?.[0]?.text })

    // Opted in, the typed page's own pictures load (its own address on this computer, typed), but a
    // page that sends Bridge AI on to another address on this computer is refused there.
    spyHits.length = 0
    const withAssets = await run('web-to-pdf', [], { url: `${spyBase}/article.html`, allowRemoteAssets: true })
    ok(withAssets.state === 'done' && spyHits.includes('/sub-tracker.png'), 'with Allow remote images & assets, the typed page\'s own pictures load', { spyHits, notes: withAssets.notes })
    otherHits.length = 0
    const moved = await run('web-to-pdf', [], { url: `${spyBase}/to-other` })
    ok(moved.state === 'failed' && otherHits.length === 0 && /on this computer or your local network/.test(moved.error?.why || ''),
      'a page that redirects to another address on this computer or the local network is not followed', { otherHits, error: moved.error })
    const big = await run('web-to-pdf', [], { url: `${spyBase}/big` })
    await new Promise((r) => setTimeout(r, 300))
    ok(big.state === 'failed' && /too large/.test(big.error?.why || '') && bigSent < 60 * 1024 * 1024,
      'a web page bigger than 10 MB is dropped as it comes in, not read whole first', { error: big.error, sentMB: Math.round(bigSent / 1048576) })
    // A name that leads to this computer (as DNS rebinding would make one) is refused, and an address
    // here typed as one is fetched.
    const rebind = await webget.get(`http://rebind.example:${spyPort}/article.html`, { lookup: (n, o, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]) }).then(() => 'fetched', (e) => e.code)
    const mapped = await webget.get(`http://mapped.example:${spyPort}/article.html`, { lookup: (n, o, cb) => cb(null, [{ address: '::ffff:127.0.0.1', family: 6 }]) }).then(() => 'fetched', (e) => e.code)
    const typedHere = await webget.get(`${spyBase}/article.html`, { nearOk: spyBase }).then((r) => r.status, (e) => e.code)
    const notTyped = await webget.get(`${spyBase}/article.html`).then((r) => r.status, (e) => e.code)
    ok(rebind === 'near' && mapped === 'near' && typedHere === 200 && notTyped === 'near', 'webget: a name resolving to this computer is refused; an address here is fetched only when typed', { rebind, mapped, typedHere, notTyped })
    // Over MCP, a local page's remote pictures stay off whatever the options say.
    fs.writeFileSync(path.join(placeDir, 'McpPage.html'), `<html><body><h1>Mcp Page</h1><img src="${spyBase}/mcp-asset.png"></body></html>`)
    spyHits.length = 0
    const mcpAssets = await mcp({ action: 'run', tool: 'web-to-pdf', files: ['bridge://files/FormPlace/McpPage.html'], options: { allowRemoteAssets: true } })
    ok(!mcpAssets.isError && spyHits.length === 0, 'over MCP, Web Page to PDF fetches no remote assets even with allowRemoteAssets', { spyHits, mcp: mcpAssets.text })

    // Refuses non-http URLs & blocks URL mode over MCP.
    const badScheme = await run('web-to-pdf', [], { url: 'file:///etc/passwd' })
    const mcpUrl = await mcp({ action: 'run', tool: 'web-to-pdf', files: [], options: { url: `${spyBase}/article.html` } })
    ok(badScheme.state === 'failed' && /Only http and https/.test(badScheme.error.why) && mcpUrl.isError && /local HTML files/.test(mcpUrl.text), 'refuses file:// URLs and blocks outbound URL mode over MCP', { badScheme: badScheme.error, mcpUrl: mcpUrl.text })
  })

  // ---------- 9. Office to PDF (office-to-pdf) ----------
  await part('office-to-pdf: real .docx, .xlsx, .csv and .pptx locally', async () => {
    await wordDoc(D('Proposal.docx'), ['Bridge AI Proposal', 'Local conversion with mammoth.', 'Zero cloud uploads.'])
    const dRun = await run('office-to-pdf', [at('Proposal.docx')])
    const dRead = await readPdf(D('Proposal.pdf'))
    ok(dRun.state === 'done' && /Bridge AI Proposal/.test(dRead.pages[0].text) && /Zero cloud uploads/.test(dRead.pages[0].text), '.docx converts locally to readable PDF via mammoth', dRead.pages?.[0]?.text)

    // Real multi-sheet .xlsx via ExcelJS
    const wb = new ExcelJS.Workbook()
    const s1 = wb.addWorksheet('Revenue')
    s1.addRow(['Quarter', 'Amount', 'Margin'])
    s1.addRow(['Q1', 120000, '42%'])
    s1.addRow(['Q2', { formula: 'B2*2', result: 240000 }, '45%'])
    const s2 = wb.addWorksheet('Team')
    s2.addRow(['Role', 'Count'])
    s2.addRow(['Engineering', 12])
    await wb.xlsx.writeFile(D('Budget.xlsx'))
    const xRun = await run('office-to-pdf', [at('Budget.xlsx')])
    const xRead = await readPdf(D('Budget.pdf'))
    ok(xRun.state === 'done'
      && xRead.pages.length >= 2
      && /Revenue/.test(xRead.pages[0].text) && /240000/.test(xRead.pages[0].text)
      && /Team/.test(xRead.pages[1].text) && /Engineering/.test(xRead.pages[1].text),
      '.xlsx with 2 sheets and formulas converts locally via exceljs to multi-page PDF',
      xRead.pages?.map((p) => p.text))

    // CSV & PPTX
    fs.writeFileSync(D('Metrics.csv'), 'Metric,Score\nLatency,12ms\nAccuracy,99%\n')
    await makePptx(D('Slides.pptx'))
    const cRun = await run('office-to-pdf', [at('Metrics.csv'), at('Slides.pptx')])
    const cRead = await readPdf(D('Metrics.pdf'))
    const pRead = await readPdf(D('Slides.pdf'))
    ok(cRun.state === 'done' && /Latency/.test(cRead.pages[0].text) && pRead.pages.length === 2 && /Q4 Launch Deck/.test(pRead.pages[0].text) && /Next Milestones/.test(pRead.pages[1].text), '.csv and .pptx convert cleanly locally', { csv: cRead.pages?.[0]?.text, slides: pRead.pages?.map((p) => p.text) })
  })

  await part('office-to-pdf: a Word or Excel file that unpacks to too much is turned away', async () => {
    const CT = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
    const RELS = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
    const DOC = '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Small letter</w:t></w:r></w:p></w:body></w:document>'
    const zeros = Buffer.alloc(100 * 1024 * 1024)
    // One part that unpacks to 100 MB (from about 100 KB), and one that says it's 1 KB but isn't.
    fs.writeFileSync(D('Bomb.docx'), zipOf([{ name: '[Content_Types].xml', data: CT }, { name: '_rels/.rels', data: RELS }, { name: 'word/document.xml', data: DOC }, { name: 'word/media/blob.bin', data: zeros }]))
    fs.writeFileSync(D('Liar.docx'), zipOf([{ name: '[Content_Types].xml', data: CT }, { name: '_rels/.rels', data: RELS }, { name: 'word/document.xml', data: DOC }, { name: 'docProps/blob.xml', data: zeros, size: 1024 }]))
    const bomb = await run('office-to-pdf', [at('Bomb.docx')])
    const liar = await run('office-to-pdf', [at('Liar.docx')])
    ok(fs.statSync(D('Bomb.docx')).size < 1024 * 1024 && bomb.state === 'failed' && /too big inside/.test(bomb.error?.why || '') && liar.state === 'failed' && /too big inside/.test(liar.error?.why || ''),
      'a small .docx that unpacks to 100 MB is refused before it is unpacked, even when it says it is smaller', { bomb: bomb.error || bomb.state, liar: liar.error || liar.state })
  })

  // ---------- 10. Layout-preserving PDF Translation (pdf-translate) ----------
  await part('pdf-translate: preserves layout and embedded images via AI Assist model', async () => {
    // Without model: blocked with clear guidance.
    const catBefore = await kit.api('/tools')
    const ptBefore = catBefore.tools.find((t) => t.id === 'pdf-translate')
    ok(ptBefore?.note?.blocked && /model/i.test(ptBefore.note.text), 'with no model configured, pdf-translate is clearly marked blocked', ptBefore?.note)

    // Configure stub model provider (same flow as text-translate).
    await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')

    // Build a PDF containing a real embedded PNG logo, drawn table borders, heading and paragraphs.
    const doc = await PDFDocument.create()
    const bold = await doc.embedFont(StandardFonts.HelveticaBold)
    const reg = await doc.embedFont(StandardFonts.Helvetica)
    const logo = await doc.embedPng(TINY_PNG)
    const p = doc.addPage([612, 792])
    p.drawImage(logo, { x: 60, y: 710, width: 60, height: 45 })
    p.drawText('Product Launch Brief', { x: 140, y: 725, size: 18, font: bold })
    p.drawRectangle({ x: 60, y: 580, width: 480, height: 80, borderColor: rgb(0.2, 0.2, 0.2), borderWidth: 1 })
    p.drawText('All documents stay private on your Mac.', { x: 72, y: 630, size: 12, font: reg })
    p.drawText('Images and borders remain untouched.', { x: 72, y: 605, size: 12, font: reg })
    fs.writeFileSync(D('Brief.pdf'), await doc.save())

    const tr = await run('pdf-translate', [at('Brief.pdf')], { to: 'es' })
    const outFile = D('Brief (Spanish).pdf')
    const trRead = await readPdf(outFile)
    const trDoc = await PDFDocument.load(fs.readFileSync(outFile))
    const trImages = [...trDoc.context.enumerateIndirectObjects()].filter(([, o]) => o instanceof PDFRawStream && o.dict.lookup(PDFName.of('Subtype')) === PDFName.of('Image'))
    ok(tr.state === 'done'
      && /\[Spanish\] Product Launch Brief/.test(trRead.pages[0].text)
      && /\[Spanish\] All documents stay private/.test(trRead.pages[0].text)
      && trImages.length === 1
      && /Translated into Spanish by/.test(tr.notes.join(' ')),
      'translates PDF text blocks in place via AI Assist model while preserving embedded images and layout',
      { text: trRead.pages[0].text, images: trImages.length, notes: tr.notes })

    // The original words are taken out from under the translation: read the copy's text, and none
    // of the lines replaced is there as it was (only "[Spanish] …", the translation).
    const originals = ['Product Launch Brief', 'All documents stay private on your Mac.', 'Images and borders remain untouched.']
    const leftOver = trRead.pages[0].items.filter((it) => originals.includes(it.str.trim()))
    ok(!leftOver.length && !/original words are still/.test(tr.notes.join(' ')), 'the translated copy doesn\'t hold the original words under the translation (its text read back)', { leftOver, items: trRead.pages[0].items.map((x) => x.str) })
    const cat = (await kit.api('/tools')).tools.find((t) => t.id === 'pdf-translate')
    ok(/The original words are taken out where the translation replaces them\. Where they can't be, they stay in the file under it, and the result says so\./.test(cat?.note?.text || ''), 'its form says so before it runs, and what happens where they can\'t be', cat?.note)

    // Written by hand: arrays of words (TJ), ' and ", brackets and escapes in a string, a picture in
    // the page's content, the words a reader copies (ActualText), and a date it leaves as it is.
    {
      const d = await PDFDocument.create()
      const page = d.addPage([612, 792])
      page.drawText('x', { x: 1, y: 1, size: 1, font: await d.embedFont(StandardFonts.Helvetica) })
      const F = page.node.Resources().lookup(PDFName.of('Font')).keys()[0].asString()
      const content = `q 1 0 0 1 0 0 cm\nBT ${F} 12 Tf 14 TL 72 700 Td [(Hello \\(there\\) )-250(world)] TJ ( again) Tj T* (Second line of words.) Tj\n0 0 (Third line here.) "\n/Span <</ActualText (Copied words)>> BDC (Fourth line too.) ' EMC ET\nBT ${F} 12 Tf 400 700 Td (2026-12-07) Tj ET\nBI /W 2 /H 1 /BPC 8 /CS /G ID \x00\xff EI\nQ`
      page.node.set(PDFName.of('Contents'), d.context.obj([d.context.register(d.context.flateStream(Buffer.from(content, 'latin1')))]))
      fs.writeFileSync(D('Hand.pdf'), await d.save())
      const before = await readPdf(D('Hand.pdf'))
      const hand = await run('pdf-translate', [at('Hand.pdf')], { to: 'es' })
      const after = await readPdf(D('Hand (Spanish).pdf'))
      const raw = (await everything(D('Hand (Spanish).pdf')))
      const was = ['Hello (there) world again', 'Second line of words.', 'Third line here.', 'Fourth line too.']
      const date = (r) => r.pages[0].items.find((it) => it.str === '2026-12-07')
      ok(before.pages[0].items.length === 5 && hand.state === 'done' && !after.pages[0].items.some((it) => was.includes(it.str.trim()))
        && was.every((w) => after.pages[0].items.some((it) => it.str.trim() === `[Spanish] ${w}`))
        && date(after) && Math.abs(date(after).x - date(before).x) < 0.5 && Math.abs(date(after).y - date(before).y) < 0.5
        && !raw.includes('Copied words') && !raw.includes('Fourth line too') && !/original words are still/.test(hand.notes.join(' ')),
        'TJ, \' and ", escaped brackets, a picture and ActualText: the replaced words are gone from the file, and what it kept is where it was', { before: before.pages[0].items, after: after.pages[0].items, notes: hand.notes })
    }

    // Words inside a form object (here, a page placed in another) can't be taken out: they stay
    // under the translation, and the result says so.
    {
      const src = await PDFDocument.create()
      src.addPage([612, 792]).drawText('Inside a placed page.', { x: 72, y: 700, size: 12, font: await src.embedFont(StandardFonts.Helvetica) })
      const d = await PDFDocument.create()
      const [placed] = await d.embedPdf(await src.save())
      d.addPage([612, 792]).drawPage(placed)
      fs.writeFileSync(D('Placed.pdf'), await d.save())
      const pl = await run('pdf-translate', [at('Placed.pdf')], { to: 'es' })
      const plRead = await readPdf(D('Placed (Spanish).pdf'))
      ok(pl.state === 'done' && pl.notes.includes('The original words are still in the file, under the translation (page 1).') && plRead.pages[0].items.some((it) => it.str === 'Inside a placed page.'),
        'where the original words can\'t be taken out, the result says plainly they\'re still in the file, under the translation', { notes: pl.notes, items: plRead.pages[0].items })
    }
  })

  // ---------- 11. Rotate & Flip Pictures (img-rotate) ----------
  await part('img-rotate: EXIF orientation-6 JPEG, flip and custom angle', async () => {
    await makeOrientedPhoto(D('Oriented.jpg'))
    // Visual image is 100w x 200h (TL=blue, TR=red, BL=white, BR=green).
    // Rotate 90° right -> 200w x 100h, visual TL becomes old BL (WHITE), EXIF orientation normalized to 1!
    const r90 = await run('img-rotate', [at('Oriented.jpg')], { angle: '90', flip: 'none' })
    const d90 = await detailsOf(D('Oriented (rotated).jpg'))
    const tl90 = await pixelAt(D('Oriented (rotated).jpg'), 15, 15)
    ok(r90.state === 'done' && d90.width === 200 && d90.height === 100 && d90.orientation === 1 && d90.camera && tl90[0] > 235 && tl90[1] > 235 && tl90[2] > 235,
      'rotate 90° respects EXIF orientation, normalizes orientation=1, keeps camera metadata, and places pixels accurately', { d90, tl90 })

    // Horizontal flip only -> stays 100w x 200h, visual TL becomes old TR (RED)!
    const fl = await run('img-rotate', [at('Oriented.jpg')], { angle: '0', flip: 'horizontal' })
    const dfl = await detailsOf(D('Oriented (flipped).jpg'))
    const tlfl = await pixelAt(D('Oriented (flipped).jpg'), 15, 15)
    ok(fl.state === 'done' && dfl.width === 100 && dfl.height === 200 && tlfl[0] > 220 && tlfl[1] < 40 && tlfl[2] < 40,
      'horizontal flip on EXIF-rotated photo flips visually (TL becomes red)', { dfl, tlfl })

    // Custom 45° angle on PNG -> preserves alpha and grows bounding box cleanly.
    const r45 = await run('img-rotate', [at('chart.png')], { angle: 'custom', customAngle: 45, flip: 'none' })
    const m45 = await sharp(D('chart (rotated).png')).metadata()
    ok(r45.state === 'done' && m45.width > 800 && m45.height > 600, 'custom 45° rotation works cleanly on PNG', { w: m45.width, h: m45.height })

    // No-op (0° and no flip) rejected cleanly.
    const noop = await run('img-rotate', [at('chart.png')], { angle: '0', flip: 'none' })
    ok(noop.state === 'failed' && /Choose a turn or a flip/.test(noop.error.why), 'no turn and no flip gives a clear error', noop.error)
  })

  // ---------- 12. Crop Pictures (img-crop) ----------
  await part('img-crop: EXIF-aware aspect presets, gravity and custom clamping', async () => {
    // EXIF orientation-6 photo (visually 100w x 200h, top half = blue/red, bottom half = white/green).
    // 1:1 crop with gravity: 'top' -> 100x100 with TL=BLUE and TR=RED!
    const sq = await run('img-crop', [at('Oriented.jpg')], { preset: '1:1', gravity: 'top' })
    const mSq = await sharp(D('Oriented (cropped).jpg')).metadata()
    const tlSq = await pixelAt(D('Oriented (cropped).jpg'), 15, 15)
    const trSq = await pixelAt(D('Oriented (cropped).jpg'), 85, 15)
    ok(sq.state === 'done' && mSq.width === 100 && mSq.height === 100 && tlSq[2] > 220 && trSq[0] > 220,
      '1:1 top crop on EXIF orientation-6 JPEG crops visual top half (100×100, blue/red)', { mSq: [mSq.width, mSq.height], tlSq, trSq })

    // 16:9 preset on 800x600 PNG -> 800x450
    const wide = await run('img-crop', [at('chart.png')], { preset: '16:9', gravity: 'center' })
    const mWide = await sharp(D('chart (cropped).png')).metadata()
    ok(wide.state === 'done' && mWide.width === 800 && mWide.height === 450, '16:9 preset produces exact 800×450', [mWide.width, mWide.height])

    // Custom pixel rectangle extending past bounds -> safely clamped to 100x100!
    const clamped = await run('img-crop', [at('chart.png')], { preset: 'custom', unit: 'px', left: 700, top: 500, width: 500, height: 500 })
    const mCl = await sharp(D('chart (cropped) 2.png')).metadata()
    ok(clamped.state === 'done' && mCl.width === 100 && mCl.height === 100, 'custom pixel crop safely clamps inside image bounds instead of throwing', [mCl.width, mCl.height])

    // Custom percentage rectangle (25%, 25%, 50%, 50%) on 800x600 -> 400x300
    const pct = await run('img-crop', [at('chart.png')], { preset: 'custom', unit: 'percent', left: 25, top: 25, width: 50, height: 50 })
    const mPct = await sharp(D('chart (cropped) 3.png')).metadata()
    ok(pct.state === 'done' && mPct.width === 400 && mPct.height === 300, 'custom percentage crop computes exact 400×300', [mPct.width, mPct.height])
  })

  // ---------- 13. Redact / Black Out Part of a Picture (img-redact) ----------
  await part('img-redact: irreversible pixel-level black-out, metadata strip, pixelate and blur', async () => {
    // Bright vivid PNG (400x300, bright magenta everywhere so ANY surviving pixel is obvious!).
    await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: 240, g: 40, b: 180 } } }).png().toFile(D('SecretScreen.png'))

    // Two boxes in normalized 0..1 coordinates: [0.1, 0.2, 0.3, 0.2] -> (40,60,120,60) and [0.6, 0.5, 0.25, 0.3] -> (240,150,100,90).
    const red = await run('img-redact', [at('SecretScreen.png')], {
      regions: '0.1, 0.2, 0.3, 0.2\n0.6, 0.5, 0.25, 0.3',
      style: 'black',
    })
    const outPng = D('SecretScreen (redacted).png')
    const { data, info } = await sharp(outPng).raw().toBuffer({ resolveWithObject: true })
    let nonZeroInside = 0
    const checkBox = (x0, y0, w, h) => {
      for (let y = y0; y < y0 + h; y++) {
        for (let x = x0; x < x0 + w; x++) {
          const off = (y * info.width + x) * info.channels
          if (data[off] !== 0 || data[off + 1] !== 0 || data[off + 2] !== 0) nonZeroInside++
        }
      }
    }
    checkBox(40, 60, 120, 60)
    checkBox(240, 150, 100, 90)
    const outsidePx = await pixelAt(outPng, 10, 10)
    ok(red.state === 'done' && nonZeroInside === 0 && outsidePx[0] === 240 && outsidePx[1] === 40 && outsidePx[2] === 180,
      'pixel-level verification: every single pixel inside both redacted boxes is irreversibly (0,0,0) while pixels outside stay intact',
      { nonZeroInside, outsidePx })

    // JPEG with GPS + camera metadata + EXIF orientation 6: metadata stripped by default, redaction verified!
    const beforeMeta = await detailsOf(D('Oriented.jpg'))
    const jpgRed = await run('img-redact', [at('Oriented.jpg')], { regions: '10, 10, 40, 40', style: 'black', units: 'px' })
    const afterMeta = await detailsOf(D('Oriented (redacted).jpg'))
    const centerRed = await pixelAt(D('Oriented (redacted).jpg'), 30, 30)
    ok(beforeMeta.gps && beforeMeta.camera
      && jpgRed.state === 'done'
      && !afterMeta.gps && !afterMeta.camera && afterMeta.orientation === 1
      && centerRed[0] <= 10 && centerRed[1] <= 10 && centerRed[2] <= 10,
      'redacted JPEG strips GPS and camera metadata by default and blacks out oriented pixels cleanly',
      { afterMeta, centerRed })

    // A picture of more than 100 megapixels is turned away before its pixels are held in memory.
    const tooBig = await run('img-redact', [at('Huge.png')], { regions: '0.1, 0.1, 0.2, 0.2' })
    ok(tooBig.state === 'failed' && /too big to black out/.test(tooBig.error?.why || ''), 'Black Out Part turns away a 110-megapixel picture instead of decoding it', tooBig.error || tooBig.state)

    // Pixelate and blur modes on colorful checkerboard-like image.
    const pix = await run('img-redact', [at('Oriented.jpg')], { regions: '0, 0, 100, 200', style: 'pixelate', units: 'px' })
    const blr = await run('img-redact', [at('Oriented.jpg')], { regions: '0.2, 0.2, 0.6, 0.6', style: 'blur', units: 'normalized' })
    ok(pix.state === 'done' && blr.state === 'done' && fs.existsSync(D('Oriented (redacted) 2.jpg')) && fs.existsSync(D('Oriented (redacted) 3.jpg')),
      'pixelate and blur redaction modes both complete cleanly', { pix: pix.notes, blr: blr.notes })
    // Only Black is safe for text: Black unless you say, and Pixelate and Blur say so when they're done.
    const plain = await run('img-redact', [at('Oriented.jpg')], { regions: '10, 10, 40, 40', units: 'px' })
    const warn = 'Pixelate and Blur can sometimes be undone on text. Use Black for anything private.'
    ok(/permanently blacked out/.test(plain.notes.join(' ')) && !plain.notes.join(' ').includes(warn) && !red.notes.join(' ').includes(warn)
      && pix.notes.join(' ').includes(warn) && blr.notes.join(' ').includes(warn) && !/permanently (pixelated|blurred)/.test([...pix.notes, ...blr.notes].join(' ')),
      'Black Out Part covers in Black unless told otherwise; Pixelate and Blur say they can sometimes be undone on text', { plain: plain.notes, pix: pix.notes, blr: blr.notes })
    const style = (await kit.api('/tools')).tools.find((t) => t.id === 'img-redact')?.opts.find((o) => o.id === 'style')
    ok(style?.default === 'black' && style.warn?.on.join() === 'pixelate,blur' && style.warn.text === warn, 'its form starts on Black, with the line for Pixelate and Blur', style)
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally {
  spyServer.close()
  otherServer.close()
  model.stop()
  kit.stop()
}

process.exit(done().fail ? 1 : 0)
