// A stand-in for native/bridgetools (a Mac's Vision and PDFKit for Bridge AI's tools), so a test
// can show and run the tools that need it anywhere, and at once: what it "reads" in a file is the
// words in <file>.words beside it (else "Words in <name>"), a page at a time between lines of ---.
//   text <file>, overlay <in.pdf> <out.pdf>, redact <in.pdf> <dir> (nothing matches), cutout <in>
//   <out.png> (a copy), faces <in> <out> (one face, a copy), pages <in.pdf> <dir> (each page white,
//   at its size as shown), trim <in.pdf> (36 points of white all round, or what <file>.trim says);
//   each answers as the real one does.
//   viewer get|set <app>: the app that opens PDFs, kept in the file BRIDGE_TEST_VIEWER names (never
//   this computer's own), Preview until a test sets another; while the file BRIDGE_TEST_VIEWER_REFUSE
//   names is there, a change is refused as macOS might refuse it; an app whose Info.plist doesn't take
//   PDFs (com.adobe.pdf) is refused as macOS would.
const fs = require('node:fs')
const path = require('node:path')
const [cmd, input, output] = process.argv.slice(2)
const fail = (m) => { process.stderr.write(`${m}\n`); process.exit(1) }
const pagesOf = (file) => {
  const side = `${file}.words`
  return fs.existsSync(side) ? fs.readFileSync(side, 'utf8').split(/\n---\n/) : [`Words in ${path.basename(file)}`]
}
const PREVIEW = { app: '/System/Applications/Preview.app', id: 'com.apple.Preview', name: 'Preview' }
function viewer() {
  const file = process.env.BRIDGE_TEST_VIEWER
  if (!file) fail('BRIDGE_TEST_VIEWER isn\'t set: the stand-in never reads this computer\'s own.')
  const said = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return PREVIEW } }
  if (input === 'set') {
    const app = output
    const plist = (() => { try { return fs.readFileSync(path.join(app, 'Contents', 'Info.plist'), 'utf8') } catch { return '' } })()
    const id = plist.match(/<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/)?.[1]
    if (!/\.app$/.test(app || '') || !id) fail('That isn\'t an app this Mac can open PDFs with.')
    if (!plist.includes('com.adobe.pdf')) fail('That app doesn\'t open PDFs.')
    if (process.env.BRIDGE_TEST_VIEWER_REFUSE && fs.existsSync(process.env.BRIDGE_TEST_VIEWER_REFUSE)) fail('macOS didn\'t change the app that opens PDFs: The operation couldn\'t be completed.')
    // (Slow, as macOS can be: the ms in BRIDGE_TEST_VIEWER_SLOW's file. Or saying yes and changing
    // nothing, while BRIDGE_TEST_VIEWER_IGNORE's file is there.)
    const slow = Number((() => { try { return fs.readFileSync(process.env.BRIDGE_TEST_VIEWER_SLOW || '', 'utf8') } catch { return 0 } })()) || 0
    if (slow) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, slow)
    if (!(process.env.BRIDGE_TEST_VIEWER_IGNORE && fs.existsSync(process.env.BRIDGE_TEST_VIEWER_IGNORE))) fs.writeFileSync(file, JSON.stringify({ app, id, name: path.basename(app, '.app') }))
  }
  console.log(JSON.stringify(said()))
}
const spec = () => { try { return JSON.parse(fs.readFileSync(0, 'utf8') || '{}') } catch { return {} } }
;(async () => {
  if (cmd === 'viewer') return viewer()
  if (!input || !fs.existsSync(input)) fail('This file couldn\'t be opened.')
  if (cmd === 'pages' || cmd === 'trim') {
    const { PDFDocument } = require('pdf-lib')
    const doc = await PDFDocument.load(fs.readFileSync(input))
    const want = spec()
    const which = Array.isArray(want.pages) && want.pages.length ? want.pages : doc.getPages().map((_, i) => i)
    if (cmd === 'trim') {
      const side = `${input}.trim`
      const t = fs.existsSync(side) ? JSON.parse(fs.readFileSync(side, 'utf8')) : { left: 36, top: 36, right: 36, bottom: 36 }
      const { blank = [], ...m } = t
      return console.log(JSON.stringify({ pages: which.map((i) => (blank.includes(i + 1) ? { page: i + 1, blank: true } : { page: i + 1, ...m })) }))
    }
    const sharp = require('sharp')
    const dpi = Math.max(36, Math.min(600, Number(want.dpi) || 150))
    fs.mkdirSync(output, { recursive: true })
    const out = []
    for (const i of which) {
      const p = doc.getPage(i)
      const turned = (p.getRotation().angle / 90) % 2 === 1
      const [w, h] = turned ? [p.getHeight(), p.getWidth()] : [p.getWidth(), p.getHeight()]
      const scale = Math.min(dpi / 72, 8000 / Math.max(1, w, h))
      const width = Math.max(1, Math.ceil(w * scale - 1e-6)), height = Math.max(1, Math.ceil(h * scale - 1e-6))
      const file = path.join(output, `page-${i + 1}.png`)
      await sharp({ create: { width, height, channels: 3, background: '#ffffff' } }).png().toFile(file)
      out.push({ page: i + 1, file, width, height })
    }
    return console.log(JSON.stringify({ pages: out }))
  }
  if (cmd === 'text') return console.log(JSON.stringify({ pages: pagesOf(input) }))
  if (cmd === 'overlay') {
    const { PDFDocument } = require('pdf-lib')
    const doc = await PDFDocument.load(fs.readFileSync(input))
    const out = await PDFDocument.create()
    for (const p of doc.getPages()) out.addPage([p.getWidth(), p.getHeight()])
    fs.writeFileSync(output, await out.save())
    return console.log(JSON.stringify({ pages: doc.getPages().map((_, i) => ({ page: i + 1, lines: 1 })), read: doc.getPageCount() }))
  }
  if (cmd === 'redact') { fs.readFileSync(0); return console.log(JSON.stringify({ pages: [] })) }
  if (cmd === 'cutout') { fs.copyFileSync(input, output); return console.log('{"ok":true}') }
  if (cmd === 'faces') { fs.copyFileSync(input, output); return console.log('{"faces":1}') }
  fail('usage: bridgetools text|overlay|redact|cutout|faces|pages|trim <file> [out], or viewer get|set <app>')
})().catch((e) => fail(e.message))
