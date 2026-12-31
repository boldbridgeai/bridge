// The phone on its own: the tools the phone does itself (src/phonetools), in the page of tools the
// apps bundle (dist-tools: npm run tools:build), served as files with no computer and no server
// behind it, in a phone's screen, with the app's side stood in for (window.bridgeToolsStub: the
// scanner, reading text, cutting out, Save, a password's copy) as the iPhone app answers. Each tool
// runs, and while it does nothing is asked of any address but the page's own files: no request, no
// computer. What it lists: On this iPhone (Works offline), Scan Paper first; what needs a computer
// last, with Pair a Computer, which goes back to the app's start screen. Each tool: Merge PDFs, Split
// PDF, Extract Pages, Delete, Rotate and Reorder Pages, Pictures to PDF and Scan Paper (pages, their
// order and their turn checked in what was saved), Convert (and HEIC, through the iPhone app),
// Compress and Resize Pictures, Remove Location and Details (the location, camera and date gone, which
// way up kept), Watermark, Extract Text (pictures, and PDFs through the iPhone app, saying when a
// long one was read only in part) and Remove Background (through the app), Password
// Generator (characters and words, copied through the app for 90 seconds), Calculate and Convert,
// and the 14 text and developer tools, with a text file read from the phone. What goes wrong says
// so: a file that isn't a PDF, one locked with a password, one page to split. In a phone's browser
// (no app): the app's tools aren't offered, and Save downloads. Then a computer paired, through the
// relay: More's Tools lists the phone's own first and the computer's after (Translate there, Merge
// PDFs not twice), and Merge PDFs runs on the phone with nothing sent to the computer, through the
// phone page to the app for the scanner (bridgeRelay.tools). And the app's start screen offers Tools
// on This iPhone as a card (what it does, Offline), asking No computer to pair yet? once. Pictures in
// light and dark.
// Minimized (390 and 320 px, light and dark): a tool running on the phone, Minimize in its head and
// beside Stop; the form gone, the rest of the page yours (search works), its card at the foot with
// nothing wider than the screen, each button 44 px, the last tile not under it; done, the card says
// what it made and the page says so; Open brings back what it made; one that couldn't finish says
// why; Stop from the tray; Start screen while one runs asks first (it would stop it).
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { PDFDocument } from 'pdf-lib'
import sharp from 'sharp'
import { ROOT, TEST, checks, until, browser, shot, freePort, startKit, startRelay, browserNotice, tapPlace, withoutLinkDrop } from '../lib/harness.mjs'

const { ok, done } = checks('phone-tools')
const DIR = path.join(ROOT, 'dist-tools')
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' }
if (!fs.existsSync(path.join(DIR, 'index.html'))) { ok(false, 'dist-tools is built (npm run tools:build)'); process.exit(done().fail ? 1 : 0) }
const port = await freePort()
const origin = `http://127.0.0.1:${port}`
const srv = http.createServer((req, res) => {
  let f = path.join(DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname))
  if (!f.startsWith(DIR) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIR, 'index.html')
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' })
  fs.createReadStream(f).pipe(res)
}).listen(port, '127.0.0.1')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 BridgeAIApp/3.25.0 Mobile/15E148 Safari/604.1'
const kits = []
const relays = []

// ---------- What the tools are given ----------
const pdfOf = async (sizes) => { const d = await PDFDocument.create(); for (const s of sizes) d.addPage([s, s]); return Buffer.from(await d.save()) }
const pagesIn = async (bytes) => (await PDFDocument.load(bytes)).getPages().map((p) => Math.round(p.getWidth()))
const noise = (w, h, ch = 3, seed = 7) => { const raw = Buffer.alloc(w * h * ch); let x = seed; for (let i = 0; i < raw.length; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; raw[i] = ch === 4 && i % 4 === 3 ? 255 : x & 255 } return raw }
const A = await pdfOf([200, 210])
const B = await pdfOf([300, 310, 320])
const ONE = await pdfOf([400])
// A photo as a phone takes it: big enough to compress, with where it was taken, the camera, the date,
// and turned (orientation 6) the way a camera says.
const PHOTO = await sharp(noise(1600, 1200), { raw: { width: 1600, height: 1200, channels: 3 } }).jpeg({ quality: 95 })
  .withExif({ IFD0: { Make: 'TestCam', Model: 'Pocket 1', DateTime: '2026:12:06 09:41:00' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '51/1 30/1 0/1', GPSLongitudeRef: 'W', GPSLongitude: '0/1 7/1 0/1' } })
  .withMetadata({ orientation: 6 }).toBuffer()
const LOGO = await sharp({ create: { width: 400, height: 300, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: await sharp({ create: { width: 200, height: 100, channels: 4, background: { r: 30, g: 90, b: 200, alpha: 1 } } }).png().toBuffer(), left: 100, top: 100 }]).png().toBuffer()
const SCANNED = await Promise.all([1, 2].map((s) => sharp(noise(850, 1100, 3, s), { raw: { width: 850, height: 1100, channels: 3 } }).jpeg({ quality: 70 }).toBuffer()))
const WHITE = await sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 255, g: 255, b: 255 } } }).jpeg({ quality: 95 }).toBuffer()
const CUT = await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer()
const file = (name, buffer, mimeType) => ({ name, buffer, mimeType })

// The iPhone app's side, as it answers (PhoneTools.swift), and what the page asked of it.
const stubApp = (ctx) => ctx.addInitScript(({ pages, cut }) => {
  if (window !== window.top) return
  window.__asked = []
  window.__saved = []
  window.__posted = []
  window.bridgeNative = { platform: 'ios', post: (m) => window.__posted.push(m) }
  window.bridgeToolsStub = async (op, args) => {
    window.__asked.push(op)
    if (op === 'caps') return { scan: true, ocr: true, pdftext: true, cutout: true, decode: true, heic: true, save: true, share: false, copy: true }
    if (op === 'scan') return { pages }
    // (Slow when window.__ocrWait says, as a big picture is; failing with what window.__ocrFail says.)
    if (op === 'ocr') {
      if (window.__ocrWait) await new Promise((ok) => setTimeout(ok, window.__ocrWait))
      if (window.__ocrFail) throw new Error(window.__ocrFail)
      return { text: 'Receipt\nTotal 12.50' }
    }
    // (A PDF's pages: window.__pdfPages of them, the first 60 read.)
    if (op === 'pdftext') { const n = window.__pdfPages || 2; return { text: 'Invoice 42\n\nPaid in full', pages: n, read: Math.min(n, 60) } }
    if (op === 'heic') return { data: btoa('....ftypheic....'), type: 'image/heic' }
    if (op === 'cutout') return { data: cut }
    if (op === 'save') { window.__saved.push(...args.files); return { done: true } }
    if (op === 'copy') { window.__copied = args.text; return { done: true, clears: 90 } }
    throw new Error('Unknown request')
  }
}, { pages: SCANNED.map((x) => x.toString('base64')), cut: CUT.toString('base64') })

async function phonePage({ mode = 'light', app = true, locale = 'en-GB' } = {}) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2, colorScheme: mode, userAgent: UA, locale, acceptDownloads: true })
  await ctx.addInitScript((m) => { try { localStorage.setItem('cc-appearance', JSON.stringify({ mode: m, theme: 'sky', text: 'm' })) } catch { /* no storage */ } }, mode)
  if (app) await stubApp(ctx)
  // Nothing but the page's own files: anything else is turned away, and written down.
  const net = []
  await ctx.route((u) => !u.href.startsWith(origin) && !/^(blob|data):/.test(u.href), (r) => { net.push({ url: r.request().url(), type: r.request().resourceType(), away: true }); return r.abort() })
  ctx.on('request', (r) => net.push({ url: r.url(), type: r.resourceType() }))
  const p = await ctx.newPage()
  const errors = []
  p.on('pageerror', (e) => { if (!browserNotice(e.message)) errors.push(e.message) })
  await p.goto(`${origin}/`)
  await p.locator('.tl-tile').first().waitFor({ timeout: 15000 })
  return { ctx, p, net, errors }
}
// What was asked of anywhere while fn ran: only the page's own files (its code, loaded as a tool
// first runs), never a request of the page's own making, and never another address.
const OWN_FILE = new RegExp(`^${origin.replace(/[.]/g, '\\.')}/assets/[\\w.-]+\\.(js|css|woff2)$`)
async function quietly(net, label, fn) {
  const from = net.length
  const r = await fn()
  const sent = net.slice(from).filter((x) => !OWN_FILE.test(x.url) && !/^(blob|data):/.test(x.url))
  ok(!sent.length, `${label}: nothing is sent anywhere while it runs`, sent)
  return r
}
const form = (p) => p.locator('.pt-dialog')
async function open(p, id) {
  await p.locator(`.tl-tile[data-tool="${id}"]`).click()
  await form(p).waitFor({ timeout: 5000 })
}
const close = (p) => form(p).locator('.modal-head .win-btn').click()
// Runs the open form's tool on these files: what it made ({ names, notes, text }), or why not.
async function run(p, files = null) {
  const f = form(p)
  if (files) await f.locator('input[type=file]').setInputFiles(files)
  await f.locator('.modal-foot .btn.primary').click()
  await until(async () => (await f.getAttribute('data-state')) === 'done' || (await f.locator('.tl-error').count()) > 0, 20000, 100)
  return {
    names: await f.locator('.tl-out-text b').allInnerTexts(),
    notes: (await f.locator('.tl-done-note').allInnerTexts()).join(' '),
    text: (await f.locator('.tl-text pre').allInnerTexts()).join('\n'),
    error: (await f.locator('.tl-error').allInnerTexts()).join(' '),
  }
}
// Save All (or the one file's Save): what the app was handed, as bytes.
async function saved(p, all = false) {
  await p.evaluate(() => { window.__saved = [] })
  await form(p).locator(all ? '.modal-foot .btn:has-text("Save All")' : '.tl-out .btn').first().click()
  await until(() => p.evaluate(() => window.__saved.length > 0), 8000, 100)
  return (await p.evaluate(() => window.__saved)).map((x) => ({ ...x, bytes: Buffer.from(x.data, 'base64') }))
}

try {
  // ---------- No computer: the page of tools in the app ----------
  const { ctx, p, net, errors } = await phonePage()
  const tiles = await p.$$eval('.tl-tile', (l) => l.map((x) => ({ id: x.dataset.tool, where: x.dataset.where })))
  const mine = tiles.filter((x) => x.where === 'phone').map((x) => x.id)
  const away = tiles.filter((x) => x.where === 'away').map((x) => x.id)
  const LOCAL = ['words', 'case', 'links', 'qr', 'json', 'base64', 'hash', 'uuid', 'timestamp', 'diff', 'regex', 'unicode', 'lorem', 'csv-json']
  const WANT = ['scan', 'pdf-merge', 'pdf-split', 'pdf-extract', 'pdf-delete', 'pdf-rotate', 'pdf-reorder', 'images-to-pdf', 'img-convert', 'img-compress', 'img-resize', 'img-strip', 'img-watermark', 'screenshot', 'img-cutout', 'text-extract', 'password', 'calc', 'qr-vault', ...LOCAL]
  ok(mine[0] === 'scan' && WANT.every((id) => mine.includes(id)) && mine.length === WANT.length, 'on this iPhone: Scan Paper first, the PDF tools (Delete, Rotate and Reorder Pages too) and picture tools (Watermark and Screenshot Studio too), Extract Text, Remove Background, Password Generator, Calculate and Convert, Scan and Save QR and the 14 text and developer tools', mine)
  ok(['text-translate', 'pdf-searchable', 'pdf-redact', 'transcribe', 'text-speak'].every((id) => away.includes(id)) && !away.some((id) => mine.includes(id)) && !away.includes('text-capture'), 'what needs a computer is listed after (Translate, Make Searchable, Black Out Text, Transcribe, Read Aloud), none twice', away)
  const places = await p.$$eval('.tl-place', (l) => l.map((x) => x.innerText.replace(/\s+/g, ' ').trim()))
  ok(places.length === 2 && /^On this iPhone\s*Works offline$/.test(places[0]) && /^On a computer/.test(places[1]), 'two places: On this iPhone (Works offline), then On a computer', places)
  ok(/On this iPhone, with no computer/.test(await p.locator('.pt-title').innerText()) && /nothing is sent anywhere/.test(await p.locator('.tl-hint').innerText()), 'the page says it works on this iPhone with no computer, nothing sent', await p.locator('.pt-top').innerText())
  await shot(p, `${tag}phone-tools-light`)
  // A computer's tool, asked for here: what it does, and Pair a Computer, back to the start screen.
  await p.locator('.tl-tile[data-tool="text-translate"]').click()
  const awayForm = p.locator('[data-away="text-translate"]')
  ok(await awayForm.waitFor({ timeout: 4000 }).then(() => true, () => false) && /runs on your computer/.test(await awayForm.innerText()), 'Translate, here, says it runs on your computer', await awayForm.innerText().catch(() => ''))
  await awayForm.locator('button', { hasText: 'Pair a Computer' }).click()
  ok((await p.evaluate(() => window.__posted)).some((m) => m.type === 'home'), 'and Pair a Computer goes back to the app\'s start screen')
  await p.keyboard.press('Escape')
  // Screenshot Studio, for the phone's own pictures: here with no computer, saying the computer's
  // screen is captured on the computer.
  await p.locator('.tl-tile[data-tool="screenshot"]').click()
  const studio = p.locator('.modal.shot')
  const studioSaid = await studio.locator('.shot-cant').innerText({ timeout: 5000 }).catch(() => '')
  ok(/use Bridge AI on the computer/.test(studioSaid) && (await studio.locator('.shot-open button').count()) === 1 && !(await studio.locator('.shot-kind').count()), 'Screenshot Studio opens on the phone with no computer: a picture from the phone to mark up and frame, the computer\'s screen captured on the computer', studioSaid)
  await p.keyboard.press('Escape')
  // Search finds one.
  await p.fill('.tl-search input', 'scan')
  ok((await p.$$eval('.tl-tile', (l) => l.map((x) => x.dataset.tool))).includes('scan'), 'search finds Scan Paper')
  await p.fill('.tl-search input', '')

  // ---------- PDFs ----------
  await open(p, 'pdf-merge')
  let r = await quietly(net, 'Merge PDFs', () => run(p, [file('Report.pdf', A, 'application/pdf'), file('Appendix.pdf', B, 'application/pdf')]))
  ok(r.names.join() === 'Report (merged).pdf' && /2 PDFs, 5 pages, in one/.test(r.notes), 'Merge PDFs: two PDFs, made one, on the phone', r)
  let out = await saved(p)
  ok(out.length === 1 && out[0].name === 'Report (merged).pdf' && out[0].type === 'application/pdf' && JSON.stringify(await pagesIn(out[0].bytes)) === '[200,210,300,310,320]', 'Save hands the app the PDF, its pages in the order picked', out.map((x) => x.name))
  await shot(p, `${tag}phone-tools-merged`)
  await close(p)

  await open(p, 'pdf-split')
  r = await quietly(net, 'Split PDF', () => run(p, [file('Appendix.pdf', B, 'application/pdf')]))
  ok(r.names.join() === 'Appendix p1.pdf,Appendix p2.pdf,Appendix p3.pdf', 'Split PDF: a PDF a page', r)
  out = await saved(p, true)
  ok(out.length === 3 && (await Promise.all(out.map((x) => pagesIn(x.bytes)))).map((x) => x.join()).join('|') === '300|310|320', 'Save All hands over each, a page in each', out.map((x) => x.name))
  await close(p)
  await open(p, 'pdf-split')
  r = await run(p, [file('One.pdf', ONE, 'application/pdf')])
  ok(/whole PDF in one part, so there's nothing to split/.test(r.error), 'a PDF of one page says there\'s nothing to split', r)
  await close(p)

  await open(p, 'pdf-extract')
  await form(p).locator('input[type=file]').setInputFiles([file('Appendix.pdf', B, 'application/pdf')])
  await form(p).locator('#tl-pages').fill('3, 1')
  r = await quietly(net, 'Extract Pages', () => run(p))
  out = await saved(p)
  ok(r.names.join() === 'Appendix (pages 3, 1).pdf' && JSON.stringify(await pagesIn(out[0].bytes)) === '[320,300]', 'Extract Pages: the pages asked for, in that order', { r, names: out.map((x) => x.name) })
  await close(p)
  await open(p, 'pdf-merge')
  r = await run(p, [file('Notes.pdf', Buffer.from('just some text'), 'application/pdf'), file('Report.pdf', A, 'application/pdf')])
  ok(/Notes\.pdf isn't a PDF inside/.test(r.error), 'a file named .pdf that isn\'t one says so, by name', r)
  await close(p)
  await open(p, 'pdf-split')
  r = await run(p, [file('Locked.pdf', fs.readFileSync(path.join(TEST, 'fixtures', 'locked-rc4.pdf')), 'application/pdf')])
  ok(/locked with a password/.test(r.error), 'one locked with a password says so, and what to do', r)
  await close(p)

  await open(p, 'pdf-delete')
  await form(p).locator('input[type=file]').setInputFiles([file('Appendix.pdf', B, 'application/pdf')])
  await form(p).locator('#tl-pages').fill('2')
  r = await quietly(net, 'Delete Pages', () => run(p))
  out = await saved(p)
  ok(r.names.join() === 'Appendix (pages deleted).pdf' && /1 page left out/.test(r.notes) && JSON.stringify(await pagesIn(out[0].bytes)) === '[300,320]', 'Delete Pages: a copy without the page named', { r, pages: await pagesIn(out[0].bytes) })
  await close(p)
  await open(p, 'pdf-delete')
  await form(p).locator('input[type=file]').setInputFiles([file('Appendix.pdf', B, 'application/pdf')])
  await form(p).locator('#tl-pages').fill('1-3')
  r = await run(p)
  ok(/every page, so there'd be nothing left/.test(r.error), 'and every page named says there\'d be nothing left', r)
  await close(p)

  await open(p, 'pdf-rotate')
  await form(p).locator('input[type=file]').setInputFiles([file('Report.pdf', A, 'application/pdf')])
  await form(p).locator('#tl-pages').fill('2')
  r = await quietly(net, 'Rotate Pages', () => run(p))
  out = await saved(p)
  const turns = (await PDFDocument.load(out[0].bytes)).getPages().map((x) => x.getRotation().angle)
  ok(r.names.join() === 'Report (rotated).pdf' && turns.join() === '0,90', 'Rotate Pages: the page named turned a quarter right, the other as it was', { r, turns })
  await close(p)

  await open(p, 'pdf-reorder')
  await form(p).locator('input[type=file]').setInputFiles([file('Appendix.pdf', B, 'application/pdf')])
  await form(p).locator('#tl-order').fill('3, 1')
  r = await quietly(net, 'Reorder Pages', () => run(p))
  out = await saved(p)
  ok(r.names.join() === 'Appendix (reordered).pdf' && JSON.stringify(await pagesIn(out[0].bytes)) === '[320,300,310]', 'Reorder Pages: the pages named first, in that order, the rest after', { r, pages: await pagesIn(out[0].bytes) })
  await close(p)
  await open(p, 'pdf-reorder')
  await form(p).locator('input[type=file]').setInputFiles([file('Appendix.pdf', B, 'application/pdf')])
  await form(p).locator('#tl-order').fill('1, 1')
  r = await run(p)
  ok(/Page 1 is in the new order twice/.test(r.error), 'and a page named twice says so', r)
  await close(p)

  await open(p, 'images-to-pdf')
  r = await quietly(net, 'Pictures to PDF', () => run(p, [file('Photo.jpg', PHOTO, 'image/jpeg'), file('Logo.png', LOGO, 'image/png')]))
  out = await saved(p)
  const pics = (await PDFDocument.load(out[0].bytes)).getPages().map((x) => [Math.round(x.getWidth()), Math.round(x.getHeight())])
  // (The photo stands up as its camera said: 1200 wide, 1600 high; the page fits it.)
  ok(r.names.join() === 'Photo (2 pictures).pdf' && pics.length === 2 && pics[0][0] < pics[0][1], 'Pictures to PDF: a page each, the photo turned the way its camera said', { r, pics })
  await close(p)

  await open(p, 'scan')
  r = await quietly(net, 'Scan Paper', () => run(p))
  out = await saved(p)
  const scanned = (await PDFDocument.load(out[0].bytes)).getPages().map((x) => [Math.round(x.getWidth()), Math.round(x.getHeight())])
  ok(/^Scan \d{4}-\d\d-\d\d \d\d\.\d\d\.pdf$/.test(r.names[0]) && /2 pages/.test(r.notes) && scanned.length === 2 && scanned.every(([w, h]) => w === 595 && h === 842), 'Scan Paper: the app\'s scanner\'s pages as one PDF on A4 (Letter where people use it), named for when', { r, scanned })
  ok((await p.evaluate(() => window.__asked)).includes('scan'), 'the app\'s scanner did the scanning')
  await close(p)

  // ---------- Pictures ----------
  await open(p, 'img-convert')
  const tos = await form(p).locator('#tl-to option').evaluateAll((l) => l.map((x) => x.value))
  ok(tos.includes('heic') && tos.includes('jpeg') && tos.includes('png'), 'Convert Pictures offers what this browser writes, and HEIC, which the iPhone app writes', tos)
  await form(p).locator('#tl-to').selectOption('jpeg')
  r = await quietly(net, 'Convert Pictures', () => run(p, [file('Logo.png', LOGO, 'image/png')]))
  out = await saved(p)
  const conv = await sharp(out[0].bytes).metadata()
  ok(r.names.join() === 'Logo.jpg' && conv.format === 'jpeg' && conv.width === 400 && conv.height === 300, 'Convert Pictures: a PNG as a JPEG, the same size', { r, conv: [conv.format, conv.width, conv.height] })
  await close(p)
  await open(p, 'img-convert')
  await form(p).locator('#tl-to').selectOption('heic')
  r = await quietly(net, 'Convert Pictures to HEIC', () => run(p, [file('Logo.png', LOGO, 'image/png'), file('Photo.jpg', PHOTO, 'image/jpeg')]))
  // (What the stand-in app gives back isn't a picture: shown as a file, not a broken one.)
  const broken = await until(async () => (await form(p).locator('.tl-out .pt-preview').count()) === 0, 4000, 100)
  out = await saved(p, true)
  ok(r.names.join() === 'Logo.heic,Photo.heic' && out.every((x) => x.type === 'image/heic') && (await p.evaluate(() => window.__asked.filter((x) => x === 'heic').length)) === 2, 'HEIC: each picture written by the iPhone app, saved as .heic', { r, types: out.map((x) => x.type) })
  ok(!!broken, 'and one this page can\'t show is listed as a file, not a broken picture')
  await close(p)

  await open(p, 'img-compress')
  r = await quietly(net, 'Compress Pictures', () => run(p, [file('Photo.jpg', PHOTO, 'image/jpeg')]))
  out = await saved(p)
  ok(r.names.join() === 'Photo (compressed).jpg' && out[0].bytes.length < PHOTO.length && /Photo\.jpg: .* → /.test(r.notes), 'Compress Pictures: a lighter copy, and how much lighter', { r, before: PHOTO.length, after: out[0].bytes.length })
  await close(p)

  await open(p, 'img-resize')
  await form(p).locator('#tl-side').fill('400')
  r = await quietly(net, 'Resize Pictures', () => run(p, [file('Photo.jpg', PHOTO, 'image/jpeg')]))
  out = await saved(p)
  const small = await sharp(out[0].bytes).metadata()
  ok(r.names.join() === 'Photo (resized).jpg' && Math.max(small.width, small.height) === 400 && small.height > small.width, 'Resize Pictures: the longest side as asked, standing up as the camera said', { r, small: [small.width, small.height] })
  await close(p)

  await open(p, 'img-strip')
  r = await quietly(net, 'Remove Location and Details', () => run(p, [file('Photo.jpg', PHOTO, 'image/jpeg'), file('Logo.png', LOGO, 'image/png')]))
  out = await saved(p, true)
  const clean = await sharp(out[0].bytes).metadata()
  const exifText = clean.exif ? clean.exif.toString('latin1') : ''
  ok(r.names.join() === 'Photo (no details).jpg,Logo (no details).png' && /its location, the camera and the date taken out/.test(r.notes) && !/TestCam|Pocket|2026:12:06/.test(exifText) && clean.orientation === 6 && out[0].bytes.length <= PHOTO.length,
    'Remove Location and Details: the photo without where, the camera or the date, still the right way up, the picture itself untouched', { r, orientation: clean.orientation, exif: exifText.length })
  ok(/Logo\.png had no location or details/.test(r.notes), 'and a picture with none says so', r.notes)
  await close(p)

  await open(p, 'img-watermark')
  await form(p).locator('#tl-text').fill('© Bold Bridge')
  r = await quietly(net, 'Watermark', () => run(p, [file('Blank.jpg', WHITE, 'image/jpeg')]))
  out = await saved(p)
  const marked = await sharp(out[0].bytes).metadata()
  // (sharp's stats are of what it's given: the part cut out first.)
  const part = async (left, top) => sharp(await sharp(out[0].bytes).extract({ left, top, width: 260, height: 60 }).toBuffer()).stats()
  const corner = await part(520, 520)
  const clear = await part(20, 20)
  ok(r.names.join() === 'Blank (watermarked).jpg' && marked.width === 800 && marked.height === 600 && corner.channels[0].min < 200 && clear.channels[0].min > 245, 'Watermark: the words in the bottom right corner, the rest of the picture as it was, the same size', { r, corner: corner.channels[0].min, clear: clear.channels[0].min })
  await close(p)

  await open(p, 'img-cutout')
  r = await quietly(net, 'Remove Background', () => run(p, [file('Photo.jpg', PHOTO, 'image/jpeg')]))
  out = await saved(p)
  ok(r.names.join() === 'Photo (cut out).png' && out[0].type === 'image/png' && (await p.evaluate(() => window.__asked)).includes('cutout'), 'Remove Background: the app cuts it out, as a see-through PNG', r)
  await close(p)

  await open(p, 'text-extract')
  r = await quietly(net, 'Extract Text', () => run(p, [file('Receipt.jpg', PHOTO, 'image/jpeg')]))
  out = await saved(p)
  ok(/Total 12\.50/.test(r.text) && r.names.join() === 'Receipt.txt' && out[0].bytes.toString() === 'Receipt\nTotal 12.50\n', 'Extract Text: what the app read, shown and as a text file', r)
  await shot(p, `${tag}phone-tools-text`)
  await close(p)
  // A PDF too, on an iPhone: its text read by the app (PDFKit and Vision).
  await open(p, 'text-extract')
  const takes = await form(p).locator('input[type=file]').getAttribute('accept')
  ok(/image\/\*/.test(takes) && /\.pdf\b/.test(takes), 'Extract Text takes pictures from Photos and PDFs from Files', takes)
  r = await quietly(net, 'Extract Text from a PDF', () => run(p, [file('Invoice.pdf', A, 'application/pdf')]))
  ok(/Invoice 42/.test(r.text) && r.names.join() === 'Invoice.txt' && !r.notes && (await p.evaluate(() => window.__asked)).includes('pdftext'), 'Extract Text: a PDF\'s text, read by the app, shown and as a text file', r)
  await close(p)
  await p.evaluate(() => { window.__pdfPages = 75 })
  await open(p, 'text-extract')
  r = await run(p, [file('Long.pdf', A, 'application/pdf'), file('Receipt.jpg', PHOTO, 'image/jpeg')])
  ok(/Only the first 60 of the 75 pages of Long\.pdf were read/.test(r.notes) && r.names.join() === 'Long (2 files).txt' && /Long\.pdf\s+Invoice 42[\s\S]*Receipt\.jpg\s+Receipt/.test(r.text), 'a long PDF says how much of it was read, and a PDF and a picture are read into one text file', r)
  await p.evaluate(() => { window.__pdfPages = 0 })
  await close(p)

  // ---------- Password Generator ----------
  await open(p, 'password')
  const pw = await quietly(net, 'Password Generator', async () => {
    const text = await form(p).locator('.tl-pw-text').innerText()
    const said = await form(p).locator('.tl-pw .tl-line').first().innerText()
    await form(p).locator('.tl-pw button', { hasText: 'Copy' }).click()
    await until(() => p.evaluate(() => !!window.__copied), 4000, 100)
    return { text, said, copied: await p.evaluate(() => window.__copied), line: await form(p).locator('.tl-pw .tl-line').last().innerText() }
  })
  ok(pw.text.length === 18 && /[0-9]/.test(pw.text) && /[A-Z]/.test(pw.text) && /[a-z]/.test(pw.text) && /^Very strong: 18 characters, about 1\d\d bits$/.test(pw.said), 'Password Generator: 18 characters with numbers and symbols, very strong, said in bits', pw)
  ok(pw.copied === pw.text && /90 seconds and goes to none of your other devices/.test(pw.line), 'Copy puts it on this phone\'s clipboard alone, for 90 seconds, through the app', pw.line)
  await form(p).locator('.tl-pw button', { hasText: 'New' }).click()
  ok((await form(p).locator('.tl-pw-text').innerText()) !== pw.text, 'New makes another')
  await form(p).locator('.tl-seg button', { hasText: 'Words' }).click()
  // Four words in the list have a hyphen of their own.
  const count = (text) => text.replace(/\b(drop-down|felt-tip|t-shirt|yo-yo)\b/g, 'word').split('-').length
  await until(async () => count((await form(p).locator('.tl-pw-text').allInnerTexts()).join('')) === 6, 5000, 100)
  const words = await form(p).locator('.tl-pw-text').innerText()
  ok(count(words) === 6 && /6 words, about 78 bits/.test(await form(p).locator('.tl-pw .tl-line').first().innerText()), 'Words: six from EFF\'s list, about 78 bits', words)
  await shot(p, `${tag}phone-tools-password`)
  ok(!(await p.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).includes(words), 'it\'s kept nowhere in the page')
  await close(p)

  // ---------- Calculate and Convert ----------
  await open(p, 'calc')
  // (The computer's box, shared/calc, drawn by Calculate.jsx: the phone has no engine of its own.)
  const calc = async (line) => { await form(p).locator('#cc-line').fill(line); await p.waitForTimeout(250); return (await form(p).locator('.cc-ans, .tl-error, .cc-need').allInnerTexts()).join(' ').replace(/\s+/g, ' ') }
  const sums = await quietly(net, 'Calculate and Convert', async () => ({ km: await calc('5 km in miles'), pct: await calc('15% of 80'), sum: await calc('(1200 - 150) / 3'), temp: await calc('72 °F to °C'), zero: await calc('1/0'), loan: await calc('loan 300k 6.5% 30y'), money: await calc('100 USD in EUR') }))
  ok(/3\.106856 mi/.test(sums.km) && /15% of 80 = 12/.test(sums.pct) && /^350\b/.test(sums.sum) && /22\.22222 °C/.test(sums.temp) && /Can't divide by nought/.test(sums.zero), 'Calculate and Convert: units, percentages and sums, as you type', sums)
  ok(/1,896\.20 \/ month/.test(sums.loan) && /through your computer/.test(sums.money) && !(await form(p).locator('.cc-need button').count()), 'the same box as the computer\'s: a loan worked out, and currency says it needs a computer, with no button that can\'t work', { loan: sums.loan, money: sums.money })
  ok(/Worked out on this iPhone/.test(await form(p).locator('.tl-where').innerText()), 'and says it\'s worked out on this iPhone')
  await shot(p, `${tag}phone-tools-calc`)
  await close(p)

  // ---------- The 14 text and developer tools ----------
  const local = async (id, fill, want, label) => {
    await open(p, id)
    const got = await quietly(net, label, async () => {
      for (const [sel, v] of Object.entries(fill)) await form(p).locator(sel).fill(v)
      await p.waitForTimeout(300)
      return (await form(p).locator('.tl-result').allInnerTexts()).join(' ').replace(/\s+/g, ' ')
    })
    ok(want.test(got), `${label}, worked out on the phone`, got.slice(0, 300))
    await close(p)
  }
  await local('words', { '#tl-text': 'One two three. Four five.' }, /Words 5\b.*Sentences 2\b/, 'Count Words')
  await local('case', { '#tl-text': 'the quick brown fox' }, /The Quick Brown Fox/, 'Change Case')
  await local('links', { '#tl-text': 'https://example.com/page?utm_source=news&id=7' }, /https:\/\/example\.com\/page\?id=7/, 'Clean Links')
  await local('json', { '#tl-text': '{"b":1,"a":[1,2]}' }, /Valid JSON/, 'Format JSON')
  await local('base64', { '#tl-text': 'hello' }, /aGVsbG8=/, 'Base64')
  await local('hash', { '#tl-text': 'abc' }, /ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad/, 'Hash')
  await local('uuid', {}, /([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}.*){5}/, 'New UUIDs')
  await local('timestamp', { '#tl-when': '1796203800' }, /2026/, 'Convert a Timestamp')
  await local('diff', { '#tl-a': 'one\ntwo', '#tl-b': 'one\nthree' }, /1 line taken out and 1 line put in/, 'Compare Two Texts')
  await local('regex', { '#tl-pattern': '\\d+', '#tl-text': 'a1 b22 c333' }, /3 matches/, 'Test a Regex')
  await local('unicode', { '#tl-text': 'a\u200bb' }, /invisible/i, 'Inspect Characters')
  await local('lorem', {}, /Lorem ipsum dolor sit amet/, 'Placeholder Text')
  await local('csv-json', { '#tl-text': 'name,age\nAda,36' }, /"name": "Ada"/, 'CSV ↔ JSON')
  await open(p, 'qr')
  await form(p).locator('#tl-text').fill('https://example.com')
  ok(await form(p).locator('img.tl-qr').waitFor({ timeout: 5000 }).then(() => true, () => false), 'Make a QR Code, worked out on the phone')
  await close(p)
  // A text file from the phone, read here.
  await open(p, 'words')
  await form(p).locator('input[type=file]').setInputFiles([file('notes.txt', Buffer.from('Alpha beta gamma delta.'), 'text/plain')])
  ok(!!(await until(async () => /Words 4\b/.test((await form(p).locator('.tl-result').allInnerTexts()).join(' ').replace(/\s+/g, ' ')), 4000, 100)), 'Count Words reads a text file from the phone')
  await close(p)

  // (A file of the page's own making, blob:, read back in the page, isn't a request of anywhere.)
  const asked = net.filter((x) => x.away || (['fetch', 'xhr', 'websocket', 'eventsource'].includes(x.type) && !/^(blob|data):/.test(x.url)))
  ok(!asked.length, 'in all, the page asked nothing of anywhere: no request of its own, no other address', asked.slice(0, 5))
  ok(!errors.length, 'no page errors', errors)
  await ctx.close()

  // ---------- Dark ----------
  const dark = await phonePage({ mode: 'dark' })
  await shot(dark.p, `${tag}phone-tools-dark`)
  await open(dark.p, 'password')
  await shot(dark.p, `${tag}phone-tools-password-dark`)
  const fits = await dark.p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  ok(fits <= 1, 'the page fits a phone\'s width, nothing sideways', fits)
  await dark.ctx.close()

  // ---------- Minimized ----------
  for (const [mode, width] of [['light', 390], ['dark', 390], ['light', 320], ['dark', 320]]) {
    const at = `${width}-${mode}`
    const m = await phonePage({ mode })
    const q = m.p
    if (width === 320) await q.setViewportSize({ width: 320, height: 640 })
    await q.evaluate(() => { window.__ocrWait = 2500 })
    const card = (n = 0) => q.locator('.tl-tray .tl-card').nth(n)
    const going = async () => {
      await open(q, 'text-extract')
      await form(q).locator('input[type=file]').setInputFiles([file('Receipt.jpg', PHOTO, 'image/jpeg')])
      await form(q).locator('.modal-foot .btn.primary').click()
      await until(async () => (await form(q).getAttribute('data-state')) === 'running', 5000, 50)
    }
    const state = (n) => card(n).getAttribute('data-state').catch(() => null)
    // (A picture once what's coming in has finished fading in.)
    const pic = async (name) => { await q.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.effect?.getComputedTiming?.().iterations !== Infinity).map((x) => x.finished.catch(() => {})))).catch(() => {}); await shot(q, name) }
    await going()
    const head = form(q).locator('.modal-head button[aria-label="Minimize"]')
    ok(await head.isVisible() && await form(q).locator('.tl-job-line .btn', { hasText: 'Minimize' }).isVisible(), `(${at}) running on the phone: Minimize in its head and beside Stop`)
    await pic(`${tag}phone-tools-min-form-${at}`)
    await head.click()
    ok(!(await form(q).count()) && !(await q.locator('.modal-backdrop').count()) && await state(0) === 'running', `(${at}) minimized: the form gone, nothing over the page, its card at the foot`)
    await q.fill('.tl-search input', 'pdf')
    ok((await q.$$eval('.tl-tile', (l) => l.map((x) => x.dataset.tool))).includes('pdf-merge'), `(${at}) the page is yours meanwhile (search)`)
    await q.fill('.tl-search input', '')
    ok(!!(await until(async () => (await state(0)) === 'done', 8000, 100)), `(${at}) it finishes, minimized`)
    ok(/Extract Text is done\./.test(await q.locator('.tl-toast').innerText().catch(() => '')) && /Receipt\.txt/.test(await card(0).innerText()), `(${at}) the page says so, and the card what it made`, await card(0).innerText())
    await q.evaluate(() => { window.__ocrWait = 9000 })
    await going()
    await form(q).locator('.tl-job-line .btn', { hasText: 'Minimize' }).click()
    await until(async () => (await q.locator('.tl-tray .tl-card').count()) === 2, 3000, 50)
    const fit = await q.evaluate(() => {
      const tray = document.querySelector('.tl-tray').getBoundingClientRect()
      const body = document.querySelector('.tl-body')
      body.scrollTop = body.scrollHeight
      const last = [...document.querySelectorAll('.tl-tile')].at(-1).getBoundingClientRect()
      const small = [...document.querySelectorAll('.tl-tray button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 44 || r.width < 44) }).map((e) => e.textContent || e.getAttribute('aria-label'))
      return { wide: document.documentElement.scrollWidth > window.innerWidth + 1, small, inside: tray.left >= 0 && tray.right <= window.innerWidth && tray.bottom <= window.innerHeight, clear: last.bottom <= tray.top + 1, n: document.querySelectorAll('.tl-tray .tl-card').length }
    })
    ok(fit.n === 2 && !fit.wide && !fit.small.length && fit.inside && fit.clear, `(${at}) two in the tray, one done, one running: nothing wider than the screen, each button 44 px, the last tile clear of it`, fit)
    await pic(`${tag}phone-tools-min-tray-${at}`)
    // Start screen while one runs: asked first (leaving stops it).
    if (width === 390 && mode === 'light') {
      const asked = new Promise((ok) => q.once('dialog', (dl) => { ok(dl.message()); dl.dismiss() }))
      await q.locator('.pt-back').click()
      ok(/still working/.test(await asked) && !(await q.evaluate(() => window.__posted.some((x) => x.type === 'home'))), 'Start screen while it runs: asked first, and staying keeps it going', await asked)
    }
    await card(0).locator('.btn', { hasText: 'Open' }).click()
    await form(q).waitFor({ timeout: 5000 })
    ok(await form(q).getAttribute('data-state') === 'done' && (await form(q).locator('.tl-out-text b').allInnerTexts()).join() === 'Receipt.txt' && /Total 12\.50/.test(await form(q).innerText()), `(${at}) Open: its form again, with what it made, to save`)
    await pic(`${tag}phone-tools-min-restored-${at}`)
    await close(q)
    ok(!!(await until(async () => (await q.locator('.tl-tray .tl-card').count()) === 1, 3000)), `(${at}) closed: out of the tray`)
    await card(0).locator('.btn', { hasText: 'Stop' }).click()
    // (What the app is doing for it ends first: then it stops.)
    ok(!!(await until(async () => ['stopped', 'done'].includes(await state(0)), 15000, 100)), `(${at}) Stop, from the tray`, await state(0))
    await card(0).locator('button[aria-label="Close"]').click()
    if (width === 390 && mode === 'light') {
      await q.evaluate(() => { window.__ocrFail = 'That picture couldn\'t be read.'; window.__ocrWait = 2500 })
      await going()
      await form(q).locator('.modal-head button[aria-label="Minimize"]').click()
      ok(!!(await until(async () => (await state(0)) === 'failed', 8000, 100)) && /That picture couldn't be read\./.test(await card(0).innerText()) && /That picture couldn't be read\./.test(await q.locator('.tl-toast[role="alert"]').innerText().catch(() => '')), 'one that couldn\'t finish, minimized: its card and the page say why', await card(0).innerText())
      await pic(`${tag}phone-tools-min-failed`)
      await card(0).locator('button[aria-label="Close"]').click()
      await q.locator('.pt-back').click()
      ok(await q.evaluate(() => window.__posted.some((x) => x.type === 'home')), 'nothing running: Start screen goes straight there')
    }
    ok(!m.errors.length, `(${at}) no page errors`, m.errors)
    await m.ctx.close()
  }

  // ---------- A phone's browser: no app ----------
  const web = await phonePage({ app: false, locale: 'en-US' })
  const webTools = await web.p.$$eval('.tl-tile[data-where="phone"]', (l) => l.map((x) => x.dataset.tool))
  ok(!['scan', 'text-extract', 'img-cutout'].some((id) => webTools.includes(id)) && webTools.includes('pdf-merge') && webTools.includes('img-watermark') && webTools.includes('password'), 'in a phone\'s browser: what needs the app isn\'t offered; the page\'s own tools are', webTools)
  await open(web.p, 'img-convert')
  const webTos = await form(web.p).locator('#tl-to option').evaluateAll((l) => l.map((x) => x.value))
  ok(!webTos.includes('heic') && webTos.includes('jpeg'), 'and Convert Pictures offers no HEIC there (no app to write it)', webTos)
  await close(web.p)
  await open(web.p, 'pdf-merge')
  await run(web.p, [file('Report.pdf', A, 'application/pdf'), file('Appendix.pdf', B, 'application/pdf')])
  const [dl] = await Promise.all([web.p.waitForEvent('download', { timeout: 8000 }), form(web.p).locator('.tl-out .btn').first().click()])
  ok(dl.suggestedFilename() === 'Report (merged).pdf' && JSON.stringify(await pagesIn(fs.readFileSync(await dl.path()))) === '[200,210,300,310,320]', 'and Save downloads what it made', dl.suggestedFilename())
  await web.ctx.close()

  // ---------- A computer paired, through the relay ----------
  const ra = await startRelay('phone-tools')
  relays.push(ra)

  // ---------- The app's start screen ----------
  // Tools on This iPhone as a card: what it does and Offline; No computer to pair yet? asked once,
  // above it (the demo's own question then not asked again).
  for (const mode of ['light', 'dark']) {
    const sctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2, userAgent: UA, colorScheme: mode })
    await sctx.addInitScript(() => { if (window !== window.top) return; window.__posted = []; window.bridgeNative = { platform: 'ios', bundled: ['tools', 'demo', 'cloud'], post: (m) => window.__posted.push(m) } })
    const sp = await sctx.newPage()
    await sp.goto(`${ra.url}/`)
    const card = sp.locator('#pair .tools-open')
    await card.waitFor({ timeout: 15000 })
    const look = await sp.evaluate(() => {
      const shown = (el) => !!el && !el.closest('[hidden]') && el.getBoundingClientRect().height > 0
      const c = document.querySelector('#pair .tools-open')
      const r = c.getBoundingClientRect()
      return {
        title: c.querySelector('.tools-open-title').textContent, sub: c.querySelector('.tools-open-sub').textContent, tag: c.querySelector('.tools-open-tag').textContent,
        asks: [...document.querySelectorAll('#pair .try .small')].filter(shown).map((x) => x.textContent),
        demo: shown(document.querySelector('#pair .demo-open')), h: r.height, fits: r.left >= 0 && r.right <= window.innerWidth,
        bg: getComputedStyle(c).backgroundColor, ico: getComputedStyle(c.querySelector('.tools-open-ico')).color,
      }
    })
    ok(look.title === 'Tools on This iPhone' && /PDFs, pictures, text and passwords/.test(look.sub) && look.tag === 'Offline' && look.h >= 44 && look.fits, `start screen (${mode}): Tools on This iPhone as a card, what it does and Offline, a whole target on screen`, look)
    ok(look.asks.filter((x) => x === 'No computer to pair yet?').length === 1 && look.demo && /rgba\(0, 0, 0, 0\)|transparent/.test(look.bg), 'No computer to pair yet? asked once, the demo still offered; the card calm, colour on its icon alone', look)
    await shot(sp, `${tag}phone-tools-start-${mode}`)
    await card.click()
    ok((await sp.evaluate(() => window.__posted)).some((m) => m.type === 'open' && m.name === 'tools'), 'the card opens the phone\'s own tools')
    await sctx.close()
  }
  const k = await startKit('phone-tools', { env: (dirs) => { fs.writeFileSync(path.join(dirs.data, 'relay.json'), JSON.stringify(ra.relayFile)); return { BRIDGE_COMPUTER_NAME: 'Studio' } } })
  kits.push(k)
  await k.api('/setup', { name: 'Tester' })
  ok(!!(await until(async () => (await k.api('/relay')).online, 20000)), 'the computer is on its relay')
  const code = (await k.api('/relay/pair', {})).pairing.code
  const pctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2, userAgent: UA.replace(/ BridgeAIApp\/[\d.]+/, '') })
  await pctx.addInitScript(() => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); localStorage.setItem('cc-ai-setup', JSON.stringify({ computer: 'asked' })); localStorage.setItem('cc-appearance', JSON.stringify({ mode: 'light', theme: 'sky', text: 'm' })) } catch { /* no storage */ } })
  // The Android app's channel for the tools, on the phone page alone (PhoneTools.kt answers its main
  // frame): what the frame's tools ask goes through the page (bridgeRelay.tools).
  await pctx.addInitScript(() => {
    if (window !== window.top) return
    window.__asked = []
    const port = { onmessage: null, postMessage(s) { const m = JSON.parse(s); window.__asked.push(m.op); const result = m.op === 'caps' ? { scan: true, ocr: true, cutout: false, save: true, share: true, copy: true } : { done: true }; setTimeout(() => port.onmessage?.({ data: JSON.stringify({ id: m.id, result }) })) } }
    window.bridgeTools = port
  })
  // The link drops while the phone's own tools are on their way to Bridge AI, once, their answer
  // begun (so it isn't asked for again on the next link): as when the computer moves to another
  // relay, or starts again, just as Bridge AI opens (relay-move, on a busy computer).
  await pctx.addInitScript(() => {
    if (window !== window.top) return
    const socks = []
    const Real = window.WebSocket
    window.WebSocket = class extends Real { constructor(...a) { super(...a); socks.push(this) } }
    navigator.serviceWorker?.addEventListener('message', (e) => {
      const port = e.ports[0]
      if (window.__dropped || e.data?.type !== 'fetch' || !/^\/assets\/PhoneHost-/.test(String(e.data.u)) || !port) return
      const post = port.postMessage.bind(port)
      port.postMessage = (x, more) => {
        post(x, more)
        if (!x?.head || window.__dropped) return
        window.__dropped = true
        for (const s of socks) s.close()
      }
    })
  })
  const phone = await pctx.newPage()
  const perrors = []
  phone.on('pageerror', (e) => { if (!browserNotice(e.message)) perrors.push(e.message) })
  await phone.goto(`${ra.url}/#pair=${code}`, { waitUntil: 'commit' })
  await phone.locator('#pair-go').click({ timeout: 15000 })
  // (Safari on an iPhone is asked to add it to the Home Screen first: not now.)
  await phone.locator('#skip').click({ timeout: 15000 }).catch(() => {})
  const frame = () => phone.frames().find((f) => f !== phone.mainFrame() && f.url().startsWith(ra.url))
  ok(!!(await until(() => frame()?.evaluate(() => fetch('/api/version').then((x) => x.ok)), 30000, 200)), 'the phone is paired, Bridge AI open in it')
  const app = frame()
  const carriedOn = await until(async () => await phone.evaluate(() => window.__dropped) && await app.evaluate(() => fetch('/api/version').then((x) => x.ok)) && await app.locator('.tabbar button').first().isVisible(), 20000, 200)
  ok(!!carriedOn && !(await app.locator('.crash-screen').count()), 'its link dropped as the phone\'s own tools were on their way: Bridge AI carries on, back once the link is', await app.locator('.crash-screen').innerText().catch(() => ({ dropped: carriedOn })))
  await tapPlace(app, 'tools', { timeout: 15000 })
  await app.locator('.tl-place').first().waitFor({ timeout: 15000 })
  // (The computer's place says "On your computer" until its name has come: read once it has.)
  const placesNow = () => app.$$eval('.tl-place', (l) => l.map((x) => x.innerText.replace(/\s+/g, ' ').trim()))
  const pl = (await until(async () => { const l = await placesNow(); return /^On Studio$/.test(l[1] || '') ? l : null }, 10000, 200)) || await placesNow()
  const ptiles = await app.$$eval('.tl-tile', (l) => l.map((x) => ({ id: x.dataset.tool || x.dataset.ask, where: x.dataset.where || 'computer' })))
  const onPhone = ptiles.filter((x) => x.where === 'phone').map((x) => x.id)
  const onComputer = ptiles.filter((x) => x.where === 'computer').map((x) => x.id)
  ok(/^On this iPhone\s*Works offline$/.test(pl[0]) && /^On Studio$/.test(pl[1]), 'More\'s Tools: On this iPhone first, then On Studio', pl)
  ok(onPhone.includes('pdf-merge') && onPhone.includes('scan') && !onPhone.includes('img-cutout') && !onComputer.includes('pdf-merge') && !onComputer.includes('password') && onComputer.includes('text-translate'), 'the phone does what it can (with what its app can: Scan Paper, not Remove Background here); the computer the rest, none twice', { onPhone, onComputer })
  ok((await phone.evaluate(() => window.__asked)).includes('caps'), 'the frame asked the app, through the phone page, what it can do')
  await shot(phone, `${tag}phone-tools-paired`)
  // Merge PDFs on the phone: nothing goes to the computer.
  const sent = []
  phone.on('request', (x) => { if (/\/api\/(upload|tools\/run)/.test(x.url()) || (x.postData()?.length || 0) > 2000) sent.push(x.url()) })
  // (The phone's own tools come again a moment after the link is back: tapped until they're there.)
  const pform = app.locator('.pt-dialog')
  const merge = await until(async () => { if (await pform.isVisible()) return true; await app.locator('.tl-tile[data-tool="pdf-merge"][data-where="phone"]').click(); return false }, 20000, 1000)
  ok(!!merge, 'and the phone\'s own tools come once it\'s back: Merge PDFs opens on the phone')
  await pform.locator('input[type=file]').setInputFiles([file('Report.pdf', A, 'application/pdf'), file('Appendix.pdf', B, 'application/pdf')])
  await pform.locator('.modal-foot .btn.primary').click()
  ok(!!(await until(async () => (await pform.getAttribute('data-state')) === 'done', 15000, 100)) && (await pform.locator('.tl-out-text b').allInnerTexts()).join() === 'Report (merged).pdf', 'Merge PDFs runs on the phone, in Bridge AI\'s frame')
  await pform.locator('.tl-out .btn').first().click()
  ok(!!(await until(() => phone.evaluate(() => window.__asked.includes('save')), 5000, 100)), 'and Save asks the app, through the phone page')
  ok(!sent.length, 'nothing went to the computer: no upload, no job there', sent)
  // (WebKit reports what the page was waiting on as its link dropped: withoutLinkDrop.)
  ok(!withoutLinkDrop(perrors).length, 'no page errors on the phone', perrors)
  await pctx.close()
} catch (e) {
  ok(false, `crashed: ${e.stack || e.message}`)
} finally {
  for (const x of [...kits, ...relays]) { try { await x.stop() } catch { /* gone */ } }
  await b.close().catch(() => {})
  srv.close()
}
process.exit(done().fail ? 1 : 0)
