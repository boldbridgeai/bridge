// Bridge AI's tools that need a Mac's own Vision, PDFKit and Core Image (native/bridgetools.swift),
// built here (scripts/calltap.js) and run for real, through the tools' engine, on files made for the
// test: macOS only.
//   The helper builds for Apple silicon and Intel.
//   Make Searchable: a scan gets text where its words are (pdf.js finds them, on a page turned
//   sideways too), the page itself as it was; one with text of its own already, said, no copy.
//   Extract Text: the words in a picture, and in a scanned PDF.
//   Black Out Text: what's named (words, every email and phone number) is gone for good: not in the
//   text a PDF app reads, not anywhere in the file (its streams inflated), not in its details or
//   its bookmarks, not in a form's field; a page with none of it keeps its own text; a scan's words
//   blacked out too; nothing matching, said, no copy.
//   Remove Background: what's in front kept, its corners see-through. Blur Faces: a picture with no
//   faces, said, no copy; the blur itself, where it's told a face is.
//   A locked PDF: said, with what fixes it.
//   PDF to Pictures and Crop PDF's Auto-trim, drawn by the Mac's own PDFKit (pages, trim): each page
//   at its size as shown (a page turned sideways too), its words on it, as pdf.js draws it; a
//   Japanese PDF that pdf.js draws blank here, drawn; the white around what's on a page, in points,
//   a turned page's turned with it, a blank page said; through the tools as on every computer (the
//   names, a folder for several, a JPEG, the crop box). Each within a time limit.
//   viewer get: the app that opens PDFs here, asked only (a test never changes it).
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import sharp from 'sharp'
import { PDFDocument, rgb, degrees } from 'pdf-lib'
import { startKit, checks, ROOT, OUT, IS_MAC } from '../lib/harness.mjs'
import { textPdf, scanPdf, ballPng, wordsPicture, readPdf, everything, LOCKED_RC4 } from '../lib/toolfiles.mjs'

const { ok, skip, done } = checks('tools-mac')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
if (!IS_MAC) { skip('the Mac\'s tools', 'macOS only'); process.exit(done().fail ? 1 : 0) }
if (spawnSync('swiftc', ['--version']).status !== 0 && !process.env.CI) { skip('the Mac\'s tools', 'no swiftc here (Xcode\'s command line tools)'); process.exit(done().fail ? 1 : 0) }

const bin = path.join(OUT, 'bin-tools')
fs.rmSync(bin, { recursive: true, force: true })
const built = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'calltap.js'), bin, '--only', 'bridgetools', '--strict'], { encoding: 'utf8' })
const helper = path.join(bin, 'bridgetools')
const archs = fs.existsSync(helper) ? spawnSync('lipo', ['-archs', helper], { encoding: 'utf8' }).stdout.trim() : ''
ok(built.status === 0 && /arm64/.test(archs) && /x86_64/.test(archs), 'native/bridgetools builds, for Apple silicon and Intel', `${built.stdout}${built.stderr}${archs}`)
if (!fs.existsSync(helper)) process.exit(done().fail ? 1 : 0)

// Run with this Mac's own home folder, where Vision keeps what it has made ready to read with (in a
// test's own home it makes it all again, which takes minutes, as it does once on a new Mac).
const warm = path.join(bin, 'bridgetools-warm')
fs.writeFileSync(warm, `#!/bin/sh\nHOME="${process.env.HOME}" exec "${helper}" "$@"\n`, { mode: 0o755 })
const kit = await startKit('tools-mac', { env: { BRIDGE_TOOLS_HELPER: warm } })
const docs = path.join(kit.home, 'Documents')
fs.mkdirSync(docs, { recursive: true })
const D = (...p) => path.join(docs, ...p)
const at = (name) => ({ root: 'home', path: `Documents/${name}` })
async function run(tool, inputs, opts = {}) {
  const r = await fetch(`${kit.url}/api/tools/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tool, inputs, opts, wait: 60000 }) })
  let j = await r.json()
  if (!r.ok) return { refused: true, status: r.status, ...j }
  for (let i = 0; j.state === 'running' && i < 10; i++) j = await kit.api(`/tools/jobs/${j.id}?wait=1`)
  return j
}
const words = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9@.+ ]+/g, ' ')

try {
  await kit.api('/setup', { name: 'Tester' })
  const c = await kit.api('/tools')
  ok(['pdf-searchable', 'pdf-redact', 'text-extract', 'text-capture', 'img-cutout', 'img-faces'].every((id) => c.tools.some((t) => t.id === id)), 'with the helper here, the tools that need a Mac\'s Vision are offered', c.tools.map((t) => t.id))

  await part('Make Searchable', async () => {
    await scanPdf(D('Invoice scan.pdf'), [['Invoice for Bluebird Ltd', 'Total due 4,200 dollars'], ['Second page of the invoice', 'Thank you for your business']], { sideways: [1] })
    const before = await readPdf(D('Invoice scan.pdf'))
    const j = await run('pdf-searchable', [at('Invoice scan.pdf')])
    const r = await readPdf(D('Invoice scan (searchable).pdf'))
    const p1 = words(r.pages?.[0]?.text)
    ok(!before.pages[0].text && j.state === 'done' && /invoice/.test(p1) && /bluebird/.test(p1) && /4 200|4.200|4,200/.test(r.pages[0].text.replace(/\s/g, ' ')), 'a scan gets text to search and copy, read off it', { before: before.pages?.[0]?.text, after: r.pages?.[0]?.text, j })
    const top = r.pages?.[0]?.items?.find((x) => /invoice/i.test(x.str))
    ok(top && top.y > 600 && top.y < 700 && top.x > 40 && top.x < 90, 'where the words are on the page (the first line near the top left)', top)
    ok(/second page/.test(words(r.pages?.[1]?.text)) && r.pages[1].rotate === 90, 'a page turned sideways too, still turned', r.pages?.[1])
    ok(/2 pages read/.test(j.notes.join()), 'it says how many pages it read', j.notes)
    await textPdf(D('Typed.pdf'), [['This page has its own text already']])
    const typed = await run('pdf-searchable', [at('Typed.pdf')])
    ok(typed.state === 'done' && !typed.outputs.length && /already has text to search/.test(typed.notes.join()), 'one with text of its own already: said, no copy', typed)
  })

  await part('Extract Text', async () => {
    fs.writeFileSync(D('Receipt.png'), await wordsPicture(['Coffee Roasters', 'Total 12.50']))
    const j = await run('text-extract', [at('Receipt.png'), at('Invoice scan.pdf')])
    const pic = fs.existsSync(D('Receipt (text).txt')) ? fs.readFileSync(D('Receipt (text).txt'), 'utf8') : ''
    const scan = fs.existsSync(D('Invoice scan (text).txt')) ? fs.readFileSync(D('Invoice scan (text).txt'), 'utf8') : ''
    ok(j.state === 'done' && /coffee roasters/.test(words(pic)) && /12.50/.test(pic) && /bluebird/.test(words(scan)) && /thank you/.test(words(scan)), 'the words in a picture, and in each page of a scan', { pic, scan, j })
  })

  await part('Black Out Text', async () => {
    await textPdf(D('Contract.pdf'), [['Contract with Priya Raman', 'Signed in Lisbon'], ['Contact priya@example.com or +1 415 555 0134'], ['Nothing to hide on this page']],
      { outline: true, info: { title: 'Priya Raman deal', author: 'Legal', keywords: ['Priya Raman'] }, field: { name: 'client', value: 'Priya Raman', page: 0 } })
    const j = await run('pdf-redact', [at('Contract.pdf')], { words: 'Priya Raman', emails: true, phones: true })
    const out = D('Contract (blacked out).pdf')
    const r = await readPdf(out)
    const text = r.pages?.map((p) => p.text).join(' | ') || ''
    ok(j.state === 'done' && !/priya|raman/i.test(text) && !/example\.com/.test(text) && !/415/.test(text), 'what was named, every email and every phone number: not in the text a PDF app reads', { text, j })
    ok(r.pages?.[2]?.text === 'Nothing to hide on this page', 'a page with none of it keeps its own text', r.pages?.[2])
    const all = await everything(out)
    ok(!/priya|raman/i.test(all) && !/example\.com/.test(all), 'nor anywhere in the file: every stream inflated and looked through', all.match(/.{40}(priya|raman).{40}/i)?.[0])
    ok(!r.info?.Title && !r.info?.Keywords && !r.outline?.length, 'its details (title, keywords) and its bookmarks, which named it, are gone too', { info: r.info, outline: r.outline })
    ok(/places blacked out on 2 pages/.test(j.notes.join()), 'it says how many places, on how many pages', j.notes)
    // What a page shows that isn't its own text (a form's field), what it doesn't show at all (a
    // comment, an attached file), and a name broken over two lines or spaced out.
    await textPdf(D('Leaky.pdf'), [['Notes for the board'], ['Meeting with John', 'Smith next week'], ['John   Smith, spaced out']],
      { field: { name: 'client', value: 'John Smith', page: 0 }, note: { page: 0, text: 'Call John Smith re salary' }, attach: { name: 'john.txt', text: 'John Smith salary 100k' } })
    const leaky = await run('pdf-redact', [at('Leaky.pdf')], { words: 'John Smith' })
    const lk = await everything(D('Leaky (blacked out).pdf'))
    const lr = await readPdf(D('Leaky (blacked out).pdf'))
    ok(leaky.state === 'done' && !/smith/i.test(lk) && !/smith/i.test(lr.pages?.map((p) => p.text).join(' ')) && /next week/i.test(spawnSync(helper, ['text', D('Leaky (blacked out).pdf')], { encoding: 'utf8' }).stdout), 'a form\'s field, a comment, an attached file, a name over two lines or spaced out: none of it left anywhere in the file (the rest of the page still there)', { leaky, left: lk.match(/.{30}smith.{30}/i)?.[0] })
    await scanPdf(D('Scanned letter.pdf'), [['Dear Bluebird team', 'Your order has shipped']])
    const scan = await run('pdf-redact', [at('Scanned letter.pdf')], { words: 'Bluebird' })
    const left = spawnSync(helper, ['text', D('Scanned letter (blacked out).pdf')], { encoding: 'utf8' }).stdout
    ok(scan.state === 'done' && !/bluebird/i.test(left) && /shipped/i.test(left), 'a scan\'s words, read off it and blacked out there too (the rest still readable)', { left, scan })
    const none = await run('pdf-redact', [at('Contract.pdf')], { words: 'Nonexistent Person' })
    ok(none.state === 'done' && !none.outputs.length && /Nothing in Contract\.pdf matched/.test(none.notes.join()), 'nothing matching: said, no copy', none)
    const nothing = await run('pdf-redact', [at('Contract.pdf')], {})
    ok(nothing.refused || (nothing.state === 'failed' && /Say what to black out/.test(nothing.error.why)), 'nothing said to black out: said', nothing)
  })

  await part('Remove Background and Blur Faces', async () => {
    await ballPng(D('Ball.png'))
    const j = await run('img-cutout', [at('Ball.png')])
    const { data, info } = fs.existsSync(D('Ball (no background).png')) ? await sharp(D('Ball (no background).png')).raw().toBuffer({ resolveWithObject: true }) : { data: null, info: {} }
    const alpha = (x, y) => data[(y * info.width + x) * info.channels + 3]
    ok(j.state === 'done' && info.channels === 4 && alpha(5, 5) === 0 && alpha(400, 300) === 255, 'Remove Background: what\'s in front kept, its corners see-through', { j, info })
    const f = await run('img-faces', [at('Ball.png')])
    ok(f.state === 'done' && !f.outputs.length && /No faces were found in Ball\.png/.test(f.notes.join()), 'Blur Faces with no face in it: said, no copy', f)
    // The blur itself, where it's told there's a face (the helper's --rect).
    fs.writeFileSync(D('Busy.png'), await wordsPicture(['Lots of small detail here', 'and more words below it', 'and more again'], { width: 800, height: 800 }))
    const blurred = path.join(OUT, 'tools-mac-blur.png')
    const r = spawnSync(helper, ['faces', D('Busy.png'), blurred, '--rect', '0,0,1,1'], { encoding: 'utf8' })
    const [a, b] = await Promise.all([D('Busy.png'), blurred].map((x) => sharp(x).greyscale().stats()))
    ok(r.status === 0 && JSON.parse(r.stdout).faces === 1 && b.channels[0].stdev < a.channels[0].stdev / 2, 'where a face is, blurred past knowing (its detail gone)', { a: a.channels[0].stdev, b: b.channels[0].stdev })
  })

  await part('pages and trim: the Mac\'s own PDFKit', async () => {
    // Three pages: words, the same turned a quarter, and a blank one; a black box where it's known.
    const doc = await PDFDocument.create()
    for (const turn of [0, 90, null]) {
      const pg = doc.addPage([612, 792])
      if (turn === null) continue
      pg.drawRectangle({ x: 100, y: 200, width: 200, height: 300, color: rgb(0, 0, 0) })
      if (turn) pg.setRotation(degrees(turn))
    }
    fs.writeFileSync(D('Boxes.pdf'), await doc.save())
    const t0 = Date.now()
    const r = spawnSync(helper, ['pages', D('Boxes.pdf'), path.join(OUT, 'tools-mac-pages')], { input: JSON.stringify({ dpi: 72 }), encoding: 'utf8', timeout: 20000 })
    const said = r.status === 0 ? JSON.parse(r.stdout).pages : []
    ok(r.status === 0 && said.length === 3 && Date.now() - t0 < 20000, 'every page drawn, in time', { r: r.stderr, ms: Date.now() - t0 })
    ok(said[0]?.width === 612 && said[0]?.height === 792 && said[1]?.width === 792 && said[1]?.height === 612, 'each at its size as shown at 72 DPI, the turned one sideways', said)
    const dark = async (f) => { const { data } = await sharp(f).greyscale().raw().toBuffer({ resolveWithObject: true }); let n = 0; for (const v of data) if (v < 128) n++; return n / data.length }
    const d0 = said[0] ? await dark(said[0].file) : 0
    ok(Math.abs(d0 - (200 * 300) / (612 * 792)) < 0.01 && (said[2] ? await dark(said[2].file) : 1) === 0, 'what\'s on a page drawn where it is, a blank page white', d0)
    const t = spawnSync(helper, ['trim', D('Boxes.pdf')], { input: '{}', encoding: 'utf8', timeout: 20000 })
    const m = t.status === 0 ? JSON.parse(t.stdout).pages : []
    const near = (a, b) => Math.abs(a - b) <= 1.5
    ok(near(m[0]?.left, 100) && near(m[0]?.right, 312) && near(m[0]?.top, 292) && near(m[0]?.bottom, 200), 'trim: the white around the box, in points', m[0])
    ok(near(m[1]?.left, 200) && near(m[1]?.top, 100) && near(m[1]?.right, 292) && near(m[1]?.bottom, 312) && m[2]?.blank === true, 'a turned page\'s white turned with it; a blank page said', m.slice(1))
    // A Japanese PDF (macOS's own licence, where this Mac has it), which pdf.js draws blank here.
    const ja = '/Library/Documentation/License.lpdf/Contents/Resources/Japanese.lproj/License.pdf'
    if (fs.existsSync(ja)) {
      const j = spawnSync(helper, ['pages', ja, path.join(OUT, 'tools-mac-ja')], { input: JSON.stringify({ dpi: 72, pages: [0] }), encoding: 'utf8', timeout: 30000 })
      const f = j.status === 0 ? JSON.parse(j.stdout).pages[0]?.file : null
      ok(!!f && (await dark(f)) > 0.005, 'a Japanese PDF\'s words drawn (pdf.js draws its pages blank here)', j.stderr)
    } else skip('a Japanese PDF', 'macOS\'s Japanese licence isn\'t on this Mac')
    // A huge page: never drawn past the pixels a page may have (40 million), for pages and for trim.
    const big = await PDFDocument.create()
    big.addPage([14400, 14400]).drawRectangle({ x: 1000, y: 1000, width: 2000, height: 2000, color: rgb(0, 0, 0) })
    big.addPage([4000, 4000]).drawRectangle({ x: 400, y: 400, width: 200, height: 200, color: rgb(0, 0, 0) })
    fs.writeFileSync(D('Huge.pdf'), await big.save())
    const hp = spawnSync(helper, ['pages', D('Huge.pdf'), path.join(OUT, 'tools-mac-huge')], { input: JSON.stringify({ dpi: 600, pages: [0] }), encoding: 'utf8', timeout: 60000 })
    const hs = hp.status === 0 ? JSON.parse(hp.stdout).pages[0] : null
    ok(hs && hs.width * hs.height <= 40e6 && hs.width >= 6000, 'a huge page at 600 DPI: scaled down to the pixels a page may have', { hs, err: hp.stderr })
    const ht = spawnSync(helper, ['trim', D('Huge.pdf')], { input: JSON.stringify({ pages: [1] }), encoding: 'utf8', timeout: 60000 })
    const hm = ht.status === 0 ? JSON.parse(ht.stdout).pages[0] : null
    ok(hm && hm.scale > 0 && (4000 * hm.scale) ** 2 <= 40e6 && Math.abs(hm.left - 400) <= 3 && Math.abs(hm.bottom - 400) <= 3, 'trim on a big page: looked at within those pixels, what\'s on it still found', hm || ht.stderr)
    const v = spawnSync(helper, ['viewer', 'get'], { encoding: 'utf8', timeout: 10000 })
    const app = v.status === 0 ? JSON.parse(v.stdout) : null
    ok(app && (app.app === null || (/\.app$/.test(app.app) && typeof app.name === 'string')), 'viewer get: the app that opens PDFs here (only asked)', v.stdout + v.stderr)
  })

  await part('PDF to Pictures and Crop PDF, through the tools', async () => {
    await textPdf(D('Deck.pdf'), [['Slide one of the deck'], ['Slide two of the deck'], ['Slide three of the deck']])
    const t0 = Date.now()
    const j = await run('pdf-to-images', [at('Deck.pdf')], { format: 'png', dpi: '150' })
    const dir = D('Deck (pictures)')
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []
    ok(j.state === 'done' && files.join() === 'Deck p1.png,Deck p2.png,Deck p3.png' && Date.now() - t0 < 30000, 'a picture of each page, in a folder beside it, named as on every computer', { files, j })
    const meta = files.length ? await sharp(path.join(dir, files[0])).metadata() : {}
    ok(meta.width === 1275 && meta.height === 1650, 'at 150 DPI', meta)
    const one = await run('pdf-to-images', [at('Deck.pdf')], { format: 'jpeg', dpi: '72', quality: 80, pages: '2' })
    const jpg = D('Deck p2.jpg')
    ok(one.state === 'done' && fs.existsSync(jpg) && (await sharp(jpg).metadata()).format === 'jpeg', 'one page as a JPEG, beside it', one)
    const crop = await run('pdf-crop', [at('Boxes.pdf')], { mode: 'auto', padding: 12 })
    const cropped = fs.existsSync(D('Boxes (cropped).pdf')) ? await PDFDocument.load(fs.readFileSync(D('Boxes (cropped).pdf'))) : null
    const box = cropped?.getPage(0).getCropBox()
    ok(crop.state === 'done' && box && Math.abs(box.x - 88) <= 2 && Math.abs(box.y - 188) <= 2 && Math.abs(box.width - 224) <= 3 && Math.abs(box.height - 324) <= 3 && /cropped 2 pages/.test(crop.notes.join()), 'Auto-trim: each page cut to what\'s on it and the padding kept, the blank one left', { box, notes: crop.notes })
  })

  await part('a locked PDF', async () => {
    fs.copyFileSync(LOCKED_RC4, D('Locked.pdf'))
    const j = await run('pdf-searchable', [at('Locked.pdf')])
    ok(j.state === 'failed' && /locked with a password/.test(j.error.why) && /Remove Password/.test(j.error.fix), 'said, with what fixes it', j.error)
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally { kit.stop() }
process.exit(done().fail ? 1 : 0)
