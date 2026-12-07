// Bridge AI's tools (server/tools/, src/tools.js), with no browser: each PDF and picture tool's one
// function, run as every way in runs it (POST /api/tools/run, a job), on real files made for the test
// (lib/toolfiles.mjs), and read back as a browser or a PDF app reads them (pdf.js, sharp).
//   What this computer offers: the tools that need a Mac's Vision only with its helper there, HEIC
//   only where a Mac reads it; every tool and every job for Chief of Staff with its usage counter on
//   the public list.
//   PDFs: Merge in the order given; Split by every page, every few and the parts given, in a folder;
//   Compress (its picture lighter, the words still there; a PDF already small said so, no copy);
//   Add Password (pdf.js asks for it, opens with it) and Remove Password (Bridge AI's own lock, and
//   one macOS's PDFKit made, by its password or its owner's); Rotate, Reorder, Extract (one or each
//   on its own) and Delete Pages, with their bookmarks kept; Pictures to PDF, a photo the right way up.
//   Pictures: Convert, Compress, Resize, Remove Location and Details (no GPS, no camera after) and
//   Watermark, many at once.
//   Never over a file: the same run twice makes "name 2"; a file sent from a device goes in Downloads.
//   Failures that say why, and what would fix it: a damaged PDF, a locked one, a wrong password, a
//   page that isn't there, a file of the wrong kind, a file that's gone, Bridge AI's own folder, a
//   path out of its folder, a tool that doesn't exist, the two passwords not the same; and Stop,
//   which leaves nothing made. Tools turned off: none offered or run, saying where to turn them on.
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { startKit, checks, until, TEST, ROOT } from '../lib/harness.mjs'
import { textPdf, scanPdf, photoPdf, phonePhoto, ballPng, readPdf, detailsOf, everything, objStmLocked, LOCKED_RC4 } from '../lib/toolfiles.mjs'

const { ok, done } = checks('tools')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared', 'telemetry-schema.json'), 'utf8'))
const { TOOLS, ASKS } = await import('../../src/tools.js')

// No helper for a Mac's Vision here (BRIDGE_TOOLS_HELPER names one that isn't there), so what needs
// it isn't offered; the rest runs on every computer.
const kit = await startKit('tools', { env: { BRIDGE_TOOLS_HELPER: path.join(TEST, '.out', 'no-such-helper') } })
const H = kit.home
const docs = path.join(H, 'Documents')
fs.mkdirSync(docs, { recursive: true })
const at = (name) => ({ root: 'home', path: `Documents/${name}` })
const D = (...p) => path.join(docs, ...p)
// A run, waited for: the job as it ended, or the refusal ({ error, fix, status }).
async function run(tool, inputs, opts = {}, door = 'page') {
  const r = await fetch(`${kit.url}/api/tools/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tool, inputs, opts, door, wait: 30000 }) })
  let j = await r.json()
  if (!r.ok) return { refused: true, status: r.status, ...j }
  for (let i = 0; j.state === 'running' && i < 60; i++) j = await kit.api(`/tools/jobs/${j.id}?wait=1`)
  return j
}
const made = (j) => (j.outputs || []).map((o) => o.name)

try {
  await kit.api('/setup', { name: 'Tester' })

  await part('what this computer offers', async () => {
    const c = await kit.api('/tools')
    const ids = c.tools.map((t) => t.id)
    ok(['pdf-merge', 'pdf-split', 'pdf-compress', 'pdf-protect', 'pdf-unlock', 'pdf-rotate', 'pdf-reorder', 'pdf-extract', 'pdf-delete', 'images-to-pdf', 'img-convert', 'img-compress', 'img-resize', 'img-strip', 'img-watermark', 'text-translate', 'transcribe'].every((id) => ids.includes(id)), 'the PDF and picture tools, Translate and Transcribe are offered on every computer', ids)
    ok(!['pdf-searchable', 'pdf-redact', 'img-cutout', 'img-faces', 'text-capture', 'text-extract'].some((id) => ids.includes(id)), 'the ones that need a Mac\'s Vision aren\'t, with no helper here: hidden, not shown broken', ids)
    const conv = c.tools.find((t) => t.id === 'img-convert')
    const heic = conv.opts[0].choices.some(([v]) => v === 'heic')
    ok(process.platform === 'darwin' ? heic && conv.takes.includes('heic') : !heic && !conv.takes.includes('heic'), 'HEIC, in and out, only where a Mac reads and writes it (sips)', conv.takes)
    ok(c.asks.length >= 7 && c.asks.every((a) => a.name && a.icon && a.about && a.prompt) && c.groups.map((g) => g.id).join() === 'pdf,pictures,text,media,files,computer,dev,calc,security', 'the jobs Chief of Staff does are listed beside them, each with what it will do and its words, in the groups', c.asks.length)
    // (And Calculate and Convert, a box of Bridge AI's own, in Calculate: calc and calc-ui; Password
    // Generator, a fixed rule of Bridge AI's own, in Security; and Scan and Save QR, in Text: qr-vault.)
    ok(ASKS.length === 7 && TOOLS.filter((t) => t.local && !['calc', 'password', 'qr-vault'].includes(t.id)).length === 14 && TOOLS.filter((t) => t.screen && !t.within && t.group === 'computer').length === 4, 'MacToolbox\'s 25 jobs: the 14 that are fixed rules and the 4 readings of this computer (with screens of their own) as tools of Bridge AI\'s own, the 7 that need the computer\'s own commands done by Chief of Staff', { asks: ASKS.map((a) => a.name), local: TOOLS.filter((t) => t.local).map((t) => t.name) })
    const pw = c.tools.find((t) => t.id === 'password')
    ok(!!pw && pw.local && pw.files === 'none' && pw.group === 'security', 'Password Generator is offered on every computer, worked out in the window, taking no file (so never a job for an agent or the MCP server)', pw)
    const missing = [...TOOLS.filter((t) => !t.link).map((t) => `tools.run.${t.id}`), ...ASKS.map((a) => `tools.ask.${a.id}`), 'tools.run.other', 'fail.tool', 'tools.phone', 'ai.tools', ...['menu', 'drop', 'palette', 'page', 'chief', 'mcp', 'say', 'other'].map((d) => `tools.from.${d}`)].filter((n) => !SCHEMA.counters[n])
    ok(!missing.length && SCHEMA.features.tools?.values.join() === 'on,off', 'each tool, each way in and each job has its usage counter on the public list (counts only, never a file or its name), and Tools on or off', missing)
    const raw = fs.readFileSync(path.join(ROOT, 'shared', 'telemetry-schema.json'), 'utf8')
    ok(raw === `${JSON.stringify(SCHEMA, null, 2)}\n`, 'the public list is still written as it was (2 spaces, a newline at its end)')
  })

  // ---------- PDFs ----------
  await textPdf(D('Board deck.pdf'), [['Board deck page one'], ['Board deck page two'], ['Board deck page three']], { outline: true })
  await textPdf(D('Appendix.pdf'), [['Appendix page one'], ['Appendix page two']])
  await part('Merge PDFs', async () => {
    const j = await run('pdf-merge', [at('Board deck.pdf'), at('Appendix.pdf')], {}, 'menu')
    const r = await readPdf(D('Board deck (merged).pdf'))
    ok(j.state === 'done' && made(j).join() === 'Board deck (merged).pdf' && r.pages?.length === 5 && r.pages[0].text === 'Board deck page one' && r.pages[3].text === 'Appendix page one', 'two PDFs made one, in the order given, beside the first, named for it', { j, pages: r.pages?.map((p) => p.text) })
    ok(/2 PDFs, 5 pages, in one\./.test(j.notes.join(' ')) && j.outputs[0].where === '~/Documents' && j.outputs[0].root === 'home' && j.outputs[0].path === 'Documents/Board deck (merged).pdf', 'it says what it did, and where the new file is (to open, show in Finder, download)', j)
    const again = await run('pdf-merge', [at('Board deck.pdf'), at('Appendix.pdf')])
    ok(made(again).join() === 'Board deck (merged) 2.pdf' && fs.existsSync(D('Board deck (merged).pdf')), 'run again: a new name, never over the one it made before', made(again))
    const swapped = await run('pdf-merge', [at('Appendix.pdf'), at('Board deck.pdf')])
    ok((await readPdf(D('Appendix (merged).pdf'))).pages[0].text === 'Appendix page one', 'the order given is the order in it', made(swapped))
  })
  await part('Split PDF', async () => {
    const j = await run('pdf-split', [at('Board deck.pdf')])
    const dir = D('Board deck (split)')
    ok(j.state === 'done' && fs.existsSync(dir) && fs.readdirSync(dir).sort().join() === 'Board deck p1.pdf,Board deck p2.pdf,Board deck p3.pdf' && (await readPdf(path.join(dir, 'Board deck p2.pdf'))).pages[0].text === 'Board deck page two', 'every page on its own, in a folder beside it', fs.existsSync(dir) ? fs.readdirSync(dir) : j)
    const parts = await run('pdf-split', [at('Board deck.pdf')], { how: 'ranges', ranges: '1-2, 3' })
    const dir2 = D('Board deck (split) 2')
    ok(parts.state === 'done' && fs.readdirSync(dir2).sort().join() === 'Board deck p1-2.pdf,Board deck p3.pdf' && (await readPdf(path.join(dir2, 'Board deck p1-2.pdf'))).pages.length === 2, 'into the parts given, in a folder of its own (not the first one\'s)', fs.existsSync(dir2) ? fs.readdirSync(dir2) : parts)
    const every = await run('pdf-split', [at('Board deck.pdf')], { how: 'every', every: 2 })
    ok(every.state === 'done' && every.outputs.filter((o) => !o.folder).length === 2, 'every two pages', made(every))
    const whole = await run('pdf-split', [at('Board deck.pdf')], { how: 'ranges', ranges: '1-3' })
    ok(whole.state === 'failed' && /whole PDF in one part/.test(whole.error.why) && whole.error.fix, 'the whole PDF as one part: nothing to split, said so, with what to do', whole.error)
  })
  await part('Pages: rotate, reorder, extract, delete', async () => {
    const rot = await run('pdf-rotate', [at('Board deck.pdf')], { angle: '90', pages: '2' })
    const r = await readPdf(D('Board deck (rotated).pdf'))
    ok(rot.state === 'done' && r.pages.map((p) => p.rotate).join() === '0,90,0', 'Rotate Pages: only the page given, a quarter right', r.pages?.map((p) => p.rotate))
    const ord = await run('pdf-reorder', [at('Board deck.pdf')], { order: '3, 1' })
    const o = await readPdf(D('Board deck (reordered).pdf'))
    ok(ord.state === 'done' && o.pages.map((p) => p.text.split(' ').at(-1)).join() === 'three,one,two' && o.outline.length === 3, 'Reorder Pages: the pages named first, the rest after in their order, its bookmarks kept', { pages: o.pages?.map((p) => p.text), outline: o.outline?.length })
    const rev = await run('pdf-reorder', [at('Board deck.pdf')], { reverse: true })
    ok((await readPdf(D('Board deck (reordered) 2.pdf'))).pages.map((p) => p.text.split(' ').at(-1)).join() === 'three,two,one', 'or back to front', made(rev))
    const twice = await run('pdf-reorder', [at('Board deck.pdf')], { order: '2, 2' })
    ok(twice.state === 'failed' && /Page 2 is in the new order twice/.test(twice.error.why), 'a page named twice is said', twice.error)
    // A link from one page to another, and a bookmark: what's left out isn't kept through them.
    await textPdf(D('Linked.pdf'), [['Contents page'], ['Middle page'], ['Secret appendix ZEBRA']], { outline: true, link: { from: 0, to: 2 } })
    const one = await run('pdf-extract', [at('Linked.pdf')], { pages: '1' })
    const gone = await run('pdf-delete', [at('Linked.pdf')], { pages: '3' })
    const [a1, a2] = await Promise.all([everything(D('Linked (pages 1).pdf')), everything(D('Linked (pages deleted).pdf'))])
    ok(one.state === 'done' && gone.state === 'done' && !/ZEBRA/.test(a1) && !/ZEBRA/.test(a2) && (await readPdf(D('Linked (pages deleted).pdf'))).pages.length === 2, 'a page left out (extracted around, or deleted) isn\'t kept in the file through a link or a bookmark to it', { one: /ZEBRA/.test(a1), gone: /ZEBRA/.test(a2) })
    const ex = await run('pdf-extract', [at('Board deck.pdf')], { pages: '2-3' })
    ok(ex.state === 'done' && made(ex).join() === 'Board deck (pages 2-3).pdf' && (await readPdf(D('Board deck (pages 2-3).pdf'))).pages.length === 2, 'Extract Pages: those pages, named for them', made(ex))
    const apart = await run('pdf-extract', [at('Board deck.pdf')], { pages: '1, 3', apart: true })
    ok(apart.state === 'done' && fs.readdirSync(D('Board deck (pages)')).sort().join() === 'Board deck p1.pdf,Board deck p3.pdf', 'or each its own PDF, in a folder', made(apart))
    const del = await run('pdf-delete', [at('Board deck.pdf')], { pages: '1' })
    const d = await readPdf(D('Board deck (pages deleted).pdf'))
    ok(del.state === 'done' && d.pages.map((p) => p.text.split(' ').at(-1)).join() === 'two,three' && /1 page left out/.test(del.notes.join()), 'Delete Pages: a copy without them', d.pages?.map((p) => p.text))
    const far = await run('pdf-delete', [at('Board deck.pdf')], { pages: '9' })
    ok(far.state === 'failed' && far.error.why === 'It has 3 pages, so there\'s no page 9.' && far.error.fix === 'Use pages from 1 to 3.', 'a page that isn\'t there: said, with the pages there are', far.error)
    const all = await run('pdf-delete', [at('Board deck.pdf')], { pages: '1-3' })
    ok(all.state === 'failed' && /every page/.test(all.error.why), 'every page deleted: said, nothing made', all.error)
    const bad = await run('pdf-extract', [at('Board deck.pdf')], { pages: 'two' })
    ok(bad.state === 'failed' && /isn't a page or pages/.test(bad.error.why), 'pages written in a way it can\'t read: said, with how', bad.error)
    const need = await run('pdf-extract', [at('Board deck.pdf')], {})
    ok(need.refused && need.status === 400 && /Pages is needed/.test(need.error), 'a field it needs left empty: refused before it starts', need)
  })
  await part('Compress PDF', async () => {
    await photoPdf(D('Survey.pdf'))
    const before = fs.statSync(D('Survey.pdf')).size
    const j = await run('pdf-compress', [at('Survey.pdf')], { level: 'small' })
    const after = fs.existsSync(D('Survey (compressed).pdf')) ? fs.statSync(D('Survey (compressed).pdf')).size : 0
    ok(j.state === 'done' && after > 0 && after < before / 3 && (await readPdf(D('Survey (compressed).pdf'))).pages[0].text === 'Site survey, north wall', 'its picture made lighter: a third of the size or less, the words still there', { before, after, notes: j.notes })
    ok(/Survey\.pdf: [\d.]+ MB → [\d.]+ (KB|MB), 1 picture made lighter\./.test(j.notes.join(' ')), 'and says how much smaller', j.notes)
    const small = await run('pdf-compress', [at('Appendix.pdf')])
    ok(small.state === 'done' && !small.outputs.length && /already about as small as it gets, so no copy was made/.test(small.notes.join()), 'a PDF already small: no copy, and it says so', small)
  })
  await part('Add Password and Remove Password', async () => {
    const mismatch = await run('pdf-protect', [at('Appendix.pdf')], { password: 'tr0ub4dor', again: 'tr0ub4d0r' })
    ok(mismatch.state === 'failed' && /aren't the same/.test(mismatch.error.why), 'the two passwords not the same: said', mismatch.error)
    const j = await run('pdf-protect', [at('Appendix.pdf')], { password: 'tr0ub4dor & 3', again: 'tr0ub4dor & 3' })
    const without = await readPdf(D('Appendix (password).pdf'))
    const withIt = await readPdf(D('Appendix (password).pdf'), 'tr0ub4dor & 3')
    const wrong = await readPdf(D('Appendix (password).pdf'), 'nope')
    ok(j.state === 'done' && without.error === 'PasswordException' && wrong.error === 'PasswordException' && withIt.pages?.[0]?.text === 'Appendix page one' && withIt.info?.EncryptFilterName === 'Standard', 'a copy that asks for the password (as pdf.js reads it), and opens with it only', { without, wrong: wrong.error, withIt: withIt.pages })
    ok(/AES|V 5|R 6|\/R 6/.test(fs.readFileSync(D('Appendix (password).pdf'), 'latin1')) && /Bridge AI doesn't keep it/.test(j.notes.join()), 'locked with AES-256 (revision 6), and it says the password isn\'t kept', j.notes)
    const twice = await run('pdf-protect', [at('Appendix (password).pdf')], { password: 'abcd1234', again: 'abcd1234' })
    ok(twice.state === 'failed' && /already has a password/.test(twice.error.why) && /Remove Password/.test(twice.error.fix), 'one that has a password already: said, with what to do', twice.error)
    const locked = await run('pdf-compress', [at('Appendix (password).pdf')])
    ok(locked.state === 'failed' && /is locked with a password/.test(locked.error.why) && /Remove Password/.test(locked.error.fix), 'another tool on a locked PDF: said why, and what fixes it', locked.error)
    const off = await run('pdf-unlock', [at('Appendix (password).pdf')], { password: 'tr0ub4dor & 3' })
    const back = await readPdf(D('Appendix (password) (unlocked).pdf'))
    ok(off.state === 'done' && back.pages?.[0]?.text === 'Appendix page one' && !back.info?.EncryptFilterName, 'Remove Password: a copy that opens with none', back)
    const bad = await run('pdf-unlock', [at('Appendix (password).pdf')], { password: 'nope' })
    ok(bad.state === 'failed' && bad.error.why === 'That isn\'t its password.' && /password it opens with/.test(bad.error.fix), 'a wrong password: said, with what to do', bad.error)
    const none = await run('pdf-unlock', [at('Appendix (password).pdf')], {})
    ok(none.state === 'failed' && /needs its password to open/.test(none.error.why), 'no password given for one that needs it: said', none.error)
    const plain = await run('pdf-unlock', [at('Appendix.pdf')], { password: 'x' })
    ok(plain.state === 'failed' && /has no password to take off/.test(plain.error.why), 'one with no password: said', plain.error)
    // A lock made by macOS's own PDFKit (RC4, 128 bits): its password, and its owner's.
    fs.copyFileSync(LOCKED_RC4, D('Locked by PDFKit.pdf'))
    // One locked as Acrobat writes them (AES-256, its objects in an object stream), with a password
    // in letters off an English keyboard.
    await objStmLocked(D('Acrobat style.pdf'), 'pässwort-1')
    const st = await run('pdf-unlock', [at('Acrobat style.pdf')], { password: 'pässwort-1' })
    const sr = await readPdf(D('Acrobat style (unlocked).pdf'))
    ok(st.state === 'done' && sr.pages?.[0]?.text === 'Locked words in a stream' && sr.info?.Title === 'Quarterly plan' && !sr.info?.EncryptFilterName, 'one locked with AES-256 and its objects in an object stream (as Acrobat writes them) opens too, its details read right', sr)
    const umlaut = await run('pdf-protect', [at('Appendix.pdf')], { password: 'pässwort-1', again: 'pässwort-1' })
    ok(umlaut.state === 'failed' && /letters like é or ü/.test(umlaut.error.why), 'a new password with letters some PDF apps can\'t open: said, with what to use', umlaut.error)
    const kitUser = await run('pdf-unlock', [at('Locked by PDFKit.pdf')], { password: 'secret-pw' })
    const kitOwner = await run('pdf-unlock', [at('Locked by PDFKit.pdf')], { password: 'owner-pw' })
    const u = await readPdf(D('Locked by PDFKit (unlocked).pdf'))
    const o = await readPdf(D('Locked by PDFKit (unlocked) 2.pdf'))
    ok(kitUser.state === 'done' && kitOwner.state === 'done' && /Contract between Acme/.test(u.pages?.[0]?.text || '') && /Contract between Acme/.test(o.pages?.[0]?.text || '') && !u.info?.EncryptFilterName, 'one macOS locked (RC4) opens too, by its password or its owner\'s', { u: u.pages?.[0], o: o.pages?.[0] })
  })
  await part('Pictures to PDF', async () => {
    await phonePhoto(D('Whiteboard.jpg'))
    await ballPng(D('Ball.png'))
    const j = await run('images-to-pdf', [at('Whiteboard.jpg'), at('Ball.png')])
    const { PDFDocument } = await import('pdf-lib')
    const doc = await PDFDocument.load(fs.readFileSync(D('Whiteboard (2 pictures).pdf')))
    const [p1, p2] = doc.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())])
    ok(j.state === 'done' && doc.getPageCount() === 2 && p1[1] > p1[0] && p2[0] > p2[1], 'a page each, in order, each its picture\'s size: the phone\'s photo the right way up (taller than wide, as it\'s shown)', { p1, p2 })
    const a4 = await run('images-to-pdf', [at('Ball.png')], { size: 'a4' })
    const one = await PDFDocument.load(fs.readFileSync(D('Ball.pdf')))
    ok(a4.state === 'done' && made(a4).join() === 'Ball.pdf' && Math.round(one.getPage(0).getWidth()) === 842, 'one picture: named as it is, and on A4 when asked (turned to fit)', made(a4))
  })

  // ---------- Pictures ----------
  await part('Picture tools', async () => {
    await phonePhoto(D('Beach.jpg'))
    const conv = await run('img-convert', [at('Beach.jpg'), at('Ball.png')], { to: 'webp' })
    const webp = await detailsOf(D('Beach.webp'))
    ok(conv.state === 'done' && made(conv).sort().join() === 'Ball.webp,Beach.webp' && webp.format === 'webp' && webp.width === 1200 && webp.height === 1600, 'Convert Pictures: many at once, each as WebP, the right way up', { made: made(conv), webp })
    const png = await run('img-convert', [at('Ball.png')], { to: 'png' })
    ok(made(png).join() === 'Ball (converted).png', 'a picture made the kind it is already gets a name of its own', made(png))
    if (process.platform === 'darwin') {
      const h = await run('img-convert', [at('Ball.png')], { to: 'heic' })
      ok(h.state === 'done' && fs.readFileSync(D('Ball.heic')).subarray(4, 12).toString('latin1').includes('ftyp'), 'HEIC on a Mac (sips)', made(h))
    }
    const comp = await run('img-compress', [at('Beach.jpg')], { level: 'small' })
    ok(comp.state === 'done' && fs.statSync(D('Beach (compressed).jpg')).size < fs.statSync(D('Beach.jpg')).size, 'Compress Pictures: lighter', made(comp))
    const res = await run('img-resize', [at('Beach.jpg')], { by: 'side', side: 800 })
    const r = await detailsOf(D('Beach (resized).jpg'))
    ok(res.state === 'done' && Math.max(r.width, r.height) === 800 && r.height > r.width, 'Resize Pictures: its longest side 800, its shape and turn kept', r)
    const pct = await run('img-resize', [at('Ball.png')], { by: 'percent', percent: 25 })
    const rp = await detailsOf(D('Ball (resized).png'))
    ok(pct.state === 'done' && rp.width === 200 && rp.height === 150, 'or by a percent', rp)
    const big = await run('img-resize', [at('Ball.png')], { by: 'side', side: 4000 })
    ok(big.state === 'done' && !big.outputs.length && /no bigger than that/.test(big.notes.join()), 'never made bigger: said, no copy', big.notes)
    const before = await detailsOf(D('Beach.jpg'))
    const strip = await run('img-strip', [at('Beach.jpg')])
    const after = await detailsOf(D('Beach (details removed).jpg'))
    ok(before.gps && before.camera && strip.state === 'done' && !after.gps && !after.camera && after.height > after.width && after.orientation === 1, 'Remove Location and Details: where it was taken and the camera gone, still the right way up', { before, after })
    const wm = await run('img-watermark', [at('Ball.png')], { text: '© Bridge Test', where: 'corner', strength: 'strong' })
    const [a, b] = await Promise.all([D('Ball.png'), D('Ball (watermarked).png')].map((f) => sharp(f).extract({ left: 560, top: 540, width: 220, height: 50 }).raw().toBuffer()))
    let diff = 0
    for (let i = 0; i < a.length; i++) diff += Math.abs(a[i] - b[i])
    ok(wm.state === 'done' && diff > 10000, 'Watermark: its words in the bottom right corner', diff)
    const words = await run('img-watermark', [at('Ball.png')], {})
    ok(words.refused && /Words is needed/.test(words.error), 'Watermark with no words: refused before it starts', words)
  })

  // ---------- Files sent from a device ----------
  await part('a file sent from a device', async () => {
    const r = await fetch(`${kit.url}/api/upload?name=${encodeURIComponent('Scan from phone.png')}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: fs.readFileSync(D('Ball.png')) })
    const up = await r.json()
    const j = await run('img-resize', [{ upload: up.path, name: 'Scan from phone.png' }], { by: 'percent', percent: 50 }, 'drop')
    ok(j.state === 'done' && made(j).join() === 'Scan from phone (resized).png' && fs.existsSync(path.join(H, 'Downloads', 'Scan from phone (resized).png')) && j.outputs[0].where === '~/Downloads', 'made in Downloads, named as it was on the device', j.outputs)
    const got = await fetch(`${kit.url}${j.outputs[0].url}`)
    ok(got.ok && /attachment/.test(got.headers.get('content-disposition') || '') && (await got.arrayBuffer()).byteLength === fs.statSync(path.join(H, 'Downloads', 'Scan from phone (resized).png')).size, 'and comes back to the device that asked (its Save)', got.status)
    const elsewhere = await run('img-resize', [{ upload: path.join(H, 'Documents', 'Ball.png'), name: 'x.png' }], {})
    ok(elsewhere.refused && /wasn't sent to this computer/.test(elsewhere.error), 'a "sent" file that\'s anywhere else is refused', elsewhere)
    const notMade = await fetch(`${kit.url}/api/tools/jobs/${j.id}/out/9`)
    ok(notMade.status === 404, 'only what a job made can be fetched', notMade.status)
  })

  // ---------- Failures, said ----------
  await part('failures that say why', async () => {
    fs.writeFileSync(D('Broken.pdf'), '%PDF-1.7\nthis is not really a pdf')
    const broken = await run('pdf-compress', [at('Broken.pdf')])
    ok(broken.state === 'failed' && /couldn't be read as a PDF/.test(broken.error.why) && /save it again/.test(broken.error.fix), 'a damaged PDF: said, with what to do', broken.error)
    fs.writeFileSync(D('Notes.pdf'), 'just words')
    const fake = await run('pdf-rotate', [at('Notes.pdf')])
    ok(fake.state === 'failed' && /isn't a PDF inside/.test(fake.error.why), 'a file named .pdf that isn\'t one: said', fake.error)
    const kind = await run('pdf-merge', [at('Board deck.pdf'), at('Ball.png')])
    ok(kind.refused && /can't take Ball\.png: it takes PDF/.test(kind.error), 'a file of a kind the tool doesn\'t take: refused, saying which and what it takes', kind)
    const gone = await run('pdf-rotate', [at('Nothing here.pdf')])
    ok(gone.refused && /isn't there any more/.test(gone.error), 'a file that\'s gone: said', gone)
    const outside = await run('pdf-rotate', [{ root: 'home', path: '../../outside.pdf' }])
    ok(outside.refused && /outside the folder|isn't there/.test(outside.error), 'a path out of its folder: refused', outside)
    fs.writeFileSync(path.join(kit.data, 'Secret.pdf'), fs.readFileSync(D('Appendix.pdf')))
    const own = await run('pdf-rotate', [{ file: path.join(kit.data, 'Secret.pdf') }])
    ok(own.refused && /keeps out of that folder/.test(own.error), 'Bridge AI\'s own folder (its keys): refused', own)
    const asList = await fetch(`${kit.url}/api/tools/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tool: ['pdf-rotate'], inputs: [at('Appendix.pdf')] }) })
    ok(asList.status === 400, 'a tool named any way but as its id: refused', asList.status)
    const nope = await run('pdf-wizardry', [at('Appendix.pdf')])
    ok(nope.refused && /no tool by that name/.test(nope.error), 'a tool that doesn\'t exist: said', nope)
    const none = await run('pdf-merge', [at('Appendix.pdf')])
    ok(none.refused && /needs at least 2 files/.test(none.error) && none.fix === 'Add another.', 'Merge with one file: needs another, said with the fix', none)
    const mac = await run('pdf-redact', [at('Appendix.pdf')], { words: 'x' })
    ok(mac.refused && /can't run on this computer/.test(mac.error), 'a tool this computer can\'t run (no Vision here): refused, as it isn\'t offered', mac)
  })

  await part('Stop', async () => {
    // A job that takes a while (many big pictures), stopped: nothing it made is left.
    const many = [...Array(12).keys()]
    for (const i of many) await phonePhoto(D(`Many ${i}.jpg`), { width: 5000, height: 3750 })
    const r = await fetch(`${kit.url}/api/tools/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tool: 'img-convert', inputs: many.map((i) => at(`Many ${i}.jpg`)), opts: { to: 'png' }, wait: 0 }) })
    const j = await r.json()
    await kit.api(`/tools/jobs/${j.id}/stop`, {})
    const end = await until(async () => { const x = await kit.api(`/tools/jobs/${j.id}`); return x.state !== 'running' && x }, 20000)
    ok(end?.state === 'stopped' && !end.outputs.length && !many.some((i) => fs.existsSync(D(`Many ${i}.png`))), 'stopped: said so, and nothing it made is left', end)
  })

  await part('turned off', async () => {
    await kit.api('/settings', { tools: { on: false } }, 'PATCH')
    const c = await fetch(`${kit.url}/api/tools`)
    const j = await c.json()
    const r = await run('pdf-rotate', [at('Appendix.pdf')])
    ok(c.status === 404 && /Tools is turned off\. Turn it on in Settings › You › Tools\./.test(j.error) && r.refused && r.status === 404 && (await kit.api('/config')).features.tools === false, 'Tools off: none offered or run, saying where to turn it on', { j, r })
    await kit.api('/settings', { tools: { on: true } }, 'PATCH')
    ok((await kit.api('/config')).features.tools === true, 'and on again (its default)')
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally { kit.stop() }

process.exit(done().fail ? 1 : 0)
