// Save as Word or PDF: a meeting as one file to share, its pictures in it (src/components/meetings/
// exporting.js, Studio's docx.js and docpdf.js; meetings.js exportOf and saveExport). A meeting with
// people, a summary with action items, your notes with a picture pasted in, 32 pictures of the screen
// (a wide JPEG with a note, a tall PNG, 30 more through it) and a long transcript (2,400 lines, one
// in Japanese). The right-click menu and the open meeting's ⋯ menu offer Markdown, Word and PDF. The
// Word file, beside the meeting's note as the note is named, is a zip whose document has the title,
// the people, the summary, your notes, the action items, then the transcript with each picture of
// the screen between the lines said around when it was taken, a picture in word/media for each, each
// no wider than the page. The PDF reads back with pdf-lib and pdf.js: its pages, the words on the
// first and the last, every picture in it and none drawn wider than the page; the line in Japanese
// is a picture of its words, and it says so. The page keeps going while a long one is made. Show in
// Finder shows the file. In the order it happened: a meeting paused and recorded again (each picture
// at its time in the recording, which a pause doesn't move on, not its time of day), with pictures
// before, between and after its lines, notes written at moments and a section, as a Word file (its
// pictures by their shape among its words) and a PDF (its words in order, each picture on the page
// with its caption); one with no pictures (a speaker's lines as one turn) and one with only pictures. The open meeting's download
// button offers the same as ⋯ (and the transcript as text or subtitles), and saves each as ⋯ does.
// On a phone, paired through the relay (stand-ins/relay.mjs), Save as PDF downloads it to the
// phone, and so do subtitles. In the iPhone app (its bridgeNative and user agent stood in for), Save
// as Word and Save as PDF go to the app's own save instead, which takes the file kept on the
// computer over the link, and nothing downloads in the page. A picture
// that can't be read is left out and said; a folder that can't be written says why; Save as
// Markdown still writes its note with the pictures beside it.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import JSZip from 'jszip'
import { PDFDocument, PDFName, PDFRawStream, PDFArray, decodePDFRawStream } from 'pdf-lib'
import { startKit, startRelay, checks, until, browser, page, reload, shot, browserNotice, phoneNotes, phoneSaw, ROOT } from '../lib/harness.mjs'
import { chartPng } from '../lib/wordfile.mjs'

const { ok, done } = checks('meeting-export')
const relay = await startRelay('meeting-export')
const kit = await startKit('meeting-export', { env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile)); return {} } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const api = kit.api
const LINES = 2400

try {
  const notes = path.join(kit.home, 'Meeting notes')
  await api('/setup', { name: 'Tester' })
  await api('/settings', { meetings: { autoSummary: false, folder: notes } }, 'PATCH')
  const M = await api('/meetings', { title: 'Pricing review', call: false, event: { title: 'Pricing review', attendees: ['Priya Shah', 'Dan Ruiz'] } })
  await api(`/meetings/${M.id}/stop`, {})
  const dir = path.join(kit.data, 'meetings', M.id)
  const said = Array.from({ length: LINES }, (_, i) => ({ src: i % 2 ? 'them' : 'you', t0: 5 + i * 4, t1: 8 + i * 4, text: i === 7 ? '来月の予算について話しましょう。' : i % 2 ? `Line ${i} about the budget for next year, and what each team needs before March.` : `Okay ${i}, I will write that down and send everyone my numbers tomorrow.`, engine: 'test' }))
  fs.appendFileSync(path.join(dir, 'transcript.jsonl'), `${said.map((x) => JSON.stringify(x)).join('\n')}\n`)
  fs.writeFileSync(path.join(dir, 'summary.md'), '## Summary\n- Pricing goes up in March.\n\n## Action items\n- [ ] You: send the deck to Priya\n- [x] Dan Ruiz: book the room\n')
  // The pictures: a wide JPEG of the screen (made in the page), a tall PNG, and one pasted in your notes.
  const pic = async (buf, type, q) => (await fetch(`${kit.url}/api/meetings/${M.id}/captures?${new URLSearchParams(q)}`, { method: 'POST', headers: { 'content-type': type }, body: buf })).json()
  const { p, errors } = await page(b, kit.url, { store: { 'cc-rail-meetings': true } })
  const jpeg = Buffer.from(await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 1600; c.height = 900; const x = c.getContext('2d'); x.fillStyle = '#2b6cde'; x.fillRect(0, 0, 1600, 900); x.fillStyle = '#fff'; x.font = '120px sans-serif'; x.fillText('Q3 pricing', 200, 450); return c.toDataURL('image/jpeg', 0.9).split(',')[1] }), 'base64')
  const wide = await pic(jpeg, 'image/jpeg', { kind: 'screen', t: 12, note: 'Pricing slide' })
  const tall = await pic(chartPng(700, 2100), 'image/png', { kind: 'screen', t: 40 })
  const pasted = await pic(chartPng(500, 300), 'image/png', { kind: 'paste' })
  // 30 more through the meeting, every five minutes from 1:40 (each a little different, so none is
  // taken for another): each between the line said before it and the one after.
  const MORE = 30
  for (let k = 0; k < MORE; k++) await pic(chartPng(1600 + k, 900), 'image/png', { kind: 'screen', t: 100 + k * 300 })
  await api(`/meetings/${M.id}/notes`, { text: `Agenda first.\n\n![whiteboard](${pasted.file})\n\nThen the budget.` }, 'PUT')
  ok(!!(wide.id && tall.id && pasted.id), 'a meeting with three pictures: two of the screen, one pasted in its notes', { wide, tall, pasted })

  // ---------- The right-click menu ----------
  // Reloaded for the pictures and notes, often while the page is still asking for what it first
  // shows: what WebKit reports for those requests then isn't an error in the page.
  await reload(p, errors)
  const row = p.locator('.rail-meetings .rm-row', { hasText: 'Pricing review' }).first()
  await row.waitFor({ timeout: 15000 }).catch(() => {})
  await row.click({ button: 'right' })
  await p.waitForSelector('.ctx-menu', { timeout: 4000 }).catch(() => {})
  const items = await p.locator('.ctx-menu button').allInnerTexts()
  ok(['Save as Markdown', 'Save as Word (.docx)', 'Save as PDF'].every((x) => items.includes(x)), 'right-click a meeting: Save as Markdown, Word (.docx) or PDF', items)
  await shot(p, `${tag}export-menu`)

  // ---------- Word ----------
  // How long the page went without a turn while it worked (a timer every 50 ms).
  const watch = () => p.evaluate(() => { window.__gap = 0; let last = performance.now(); clearInterval(window.__tick); window.__tick = setInterval(() => { const n = performance.now(); window.__gap = Math.max(window.__gap, n - last); last = n }, 50) })
  const gap = () => p.evaluate(() => { clearInterval(window.__tick); return Math.round(window.__gap) })
  await watch()
  const t0 = Date.now()
  await p.locator('.ctx-menu button', { hasText: 'Save as Word (.docx)' }).click()
  const said1 = await until(async () => { const x = await p.locator('.rm-msg').innerText().catch(() => ''); return /Saved to /.test(x) && x }, 60000, 200)
  const wordMs = Date.now() - t0
  const wordGap = await gap()
  const meta1 = await api(`/meetings/${M.id}`)
  const docx = meta1.exported?.docx
  const expect = path.join(notes, ...new Date(meta1.startedAt).toISOString().slice(0, 10).split('-'), 'Pricing review-summary.docx')
  ok(!!said1 && /\.docx/.test(said1) && docx && fs.existsSync(docx), 'Save as Word: made, and it says where it saved it', { said: said1, docx })
  ok(docx === expect || path.basename(docx) === 'Pricing review-summary.docx', 'beside the meeting\'s note, named as the note is (Settings › Voice & Meetings)', { docx, expect })
  console.log(`the Word file of ${LINES} lines: ${wordMs} ms, the page at most ${wordGap} ms without a turn`)
  if (docx && fs.existsSync(docx)) {
    const zip = await JSZip.loadAsync(fs.readFileSync(docx))
    const xml = (await zip.file('word/document.xml')?.async('string')) || ''
    const text = xml.replace(/<w:tab\/>/g, ' ').replace(/<[^>]+>/g, '')
    const media = Object.keys(zip.files).filter((f) => /^word\/media\/.+\.(jpe?g|png)$/.test(f))
    const order = ['Pricing review', 'People: Tester, Priya Shah, Dan Ruiz', 'Pricing goes up in March.', 'Agenda first.', 'Then the budget.', 'You: send the deck to Priya', 'Transcript', 'Tester  0:05', 'Okay 0, I will write', 'Them  0:09', 'Line 1 about the budget', 'Screenshot  0:12  Pricing slide', 'Okay 2, I will write', 'Line 9 about', `Line ${LINES - 1} about the budget`]
    const at = order.map((s) => text.indexOf(s))
    ok(at.every((i, k) => i >= 0 && (k === 0 || i > at[k - 1])), 'the Word file: the title, who was there, the summary, your notes, the action items, then the transcript a turn at a time, who and when, a picture where it was taken', order.map((s, k) => `${s}: ${at[k]}`))
    ok(text.includes('来月の予算について話しましょう。'), 'a line in Japanese is there as words')
    ok(media.length === 3 + MORE, `a picture in word/media for each of the meeting's ${3 + MORE}`, Object.keys(zip.files).filter((f) => f.startsWith('word/media')).length)
    // Sized to the page: 600 px wide at most (A4 less Word's margins), 860 px tall (EMU: 9,525 a pixel).
    const ext = [...xml.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"/g)].map((m) => [Number(m[1]) / 9525, Number(m[2]) / 9525])
    ok(ext.length === 3 + MORE && ext.every(([w, h]) => w <= 600.5 && h <= 860.5) && ext.filter(([w]) => w > 590).length === 1 + MORE, 'each picture of the screen as wide as the page, a tall one no taller than it, and the one pasted in your notes as it is', ext.slice(0, 4))
    // Each picture of the screen between the line said before it and the one after (the lines are 4
    // s apart from 0:05, so one at 1:40 comes after line 23, at 1:37, and before line 24): the
    // drawings in the document's order, each where it was taken.
    const lineAt = (i) => xml.indexOf(i % 2 ? `Line ${i} about the budget` : `Okay ${i}, I will write`)
    const drawn = [...xml.matchAll(/<w:drawing>/g)].map((m) => m.index)
    const between = [[1, 2], [8, 9], ...Array.from({ length: MORE }, (_, k) => [23 + 75 * k, 24 + 75 * k])]
    const misplaced = between.map(([a, b], k) => ({ k, a: lineAt(a), pic: drawn[k + 1], b: lineAt(b) })).filter((x) => !(x.a >= 0 && x.a < x.pic && x.pic < x.b))
    ok(drawn.length === 3 + MORE && drawn[0] < xml.indexOf('Then the budget.') && !misplaced.length, `each of the ${2 + MORE} pictures of the screen where it was taken in the transcript (the one pasted in your notes, in your notes)`, misplaced.slice(0, 4))
    ok(xml.split('</w:p>').filter((x) => x.includes('<w:drawing>')).slice(1).every((x) => x.includes('<w:keepNext/>')), 'each picture kept on the page with its caption')
  }
  ok(wordGap < 1500, 'the page kept going while it was made', wordGap)
  // Show in Finder (BRIDGE_FIX_DRYRUN: what it would run).
  const reveal = p.waitForResponse((r) => /\/reveal$/.test(r.url()), { timeout: 8000 }).catch(() => null)
  await p.locator('.rm-msg .link-btn').click({ timeout: 4000 }).catch(() => {})
  const shown = await (await reveal)?.json().catch(() => null)
  // The file selected (open -R; explorer /select,<file>), or on Linux its folder (xdg-open opens no file selected).
  const dry = shown?.dry || []
  const slash = (s) => String(s || '').replace(/\\/g, '/')
  ok(dry.includes(docx) || dry.some((a) => slash(a) === `/select,${slash(docx)}`) || (dry[0] === 'xdg-open' && slash(dry[1]) === slash(path.dirname(docx || ''))), 'Show in Finder beside it shows the Word file', shown)

  // ---------- PDF, from the open meeting's ⋯ menu ----------
  await row.click()
  await p.waitForSelector('button[aria-label="More actions"]', { timeout: 10000 }).catch(() => {})
  await p.locator('button[aria-label="More actions"]').click()
  const more = await p.locator('.menu .menu-item').allInnerTexts()
  ok(['Save as Markdown', 'Save as Word (.docx)', 'Save as PDF'].every((x) => more.some((y) => y.trim() === x)), 'the open meeting\'s ⋯ menu offers the same', more)
  await watch()
  const t1 = Date.now()
  await p.locator('.menu .menu-item', { hasText: 'Save as PDF' }).click()
  const making = await until(async () => /Making a PDF of Pricing review/.test(await p.locator('.mt-msg').innerText().catch(() => '')), 5000, 50)
  const said2 = await until(async () => { const x = await p.locator('.mt-msg').innerText().catch(() => ''); return /Saved to /.test(x) && x }, 90000, 200)
  const pdfMs = Date.now() - t1
  const pdfGap = await gap()
  console.log(`the PDF of ${LINES} lines: ${pdfMs} ms, the page at most ${pdfGap} ms without a turn`)
  ok(!!making && !!said2 && /\.pdf/.test(said2), 'Save as PDF: it says it\'s making it, then where it saved it', { making, said: said2 })
  ok(/as pictures of them/.test(said2 || ''), 'and that words its font can\'t show (the line in Japanese) are in it as pictures', said2)
  ok(pdfGap < 1500, 'the page kept going while it was made', pdfGap)
  await shot(p, `${tag}export-pdf-saved`)
  const pdfFile = (await api(`/meetings/${M.id}`)).exported?.pdf
  const bytes = pdfFile && fs.existsSync(pdfFile) ? fs.readFileSync(pdfFile) : Buffer.alloc(0)
  ok(bytes.subarray(0, 5).toString('latin1') === '%PDF-' && path.basename(pdfFile) === 'Pricing review-summary.pdf' && path.dirname(pdfFile) === path.dirname(docx || ''), 'a PDF, beside the Word file and the note', pdfFile)
  if (bytes.length) {
    const d = await PDFDocument.load(bytes)
    const pages = d.getPageCount()
    ok(pages >= 60 && pages <= 300, `its pages: ${pages} for ${LINES} lines`, pages)
    // Every picture in it, and where each is drawn (a page's "w 0 0 h x y cm /I Do").
    const images = d.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'))
    ok(images.length >= 3 + MORE + 1, `every picture in it (${3 + MORE}, and the Japanese line's words as one)`, images.length)
    const W = d.getPage(0).getWidth()
    const drawn = []
    for (const pg of d.getPages()) {
      const c = pg.node.Contents()
      const parts = c instanceof PDFArray ? c.asArray().map((r) => d.context.lookup(r)) : [c]
      for (const s of parts) {
        const ops = Buffer.from(s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents()).toString('latin1')
        for (const m of ops.matchAll(/([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.-]+) cm\s*\/I\w* Do/g)) drawn.push([Number(m[1]), Number(m[2]), Number(m[3])])
      }
    }
    ok(drawn.length >= 4 && drawn.every(([w, , x]) => x >= 53 && x + w <= W - 53), 'each picture drawn inside the page\'s margins', { W, drawn: drawn.slice(0, 8) })
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    // Its fonts' folder ending in / (pdf.js insists, on Windows too, where it reads D:/… as well).
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, standardFontDataUrl: `${path.join(ROOT, 'node_modules', 'pdfjs-dist', 'standard_fonts').replace(/\\/g, '/')}/` }).promise
    const words = async (n) => (await (await doc.getPage(n)).getTextContent()).items.map((x) => x.str).join(' ').replace(/\s+/g, ' ')
    const first = await words(1)
    const last = await words(pages)
    ok(['Pricing review', 'People: Tester, Priya Shah, Dan Ruiz', 'Pricing goes up in March.', 'Agenda first.', 'send the deck to Priya'].every((x) => first.includes(x)), 'its first page: the title, who was there, the summary, your notes and the action items, as words', first.slice(0, 500))
    ok(last.includes(`Line ${LINES - 1} about the budget`) && last.includes(`${pages} / ${pages}`), 'its last page: the transcript\'s last line, and its page number', last.slice(-300))
  }
  // The iPhone app takes it from here (its share sheet).
  const got = await fetch(`${kit.url}/api/meetings/${M.id}/export/pdf`)
  ok(got.ok && (await got.arrayBuffer()).byteLength === bytes.length, 'the PDF, for the iPhone app to take to the phone', got.status)

  // ---------- The open meeting's download button: the same three as ⋯, saved the same way ----------
  const dlButton = p.locator('.pane-head .mt-hb > button[aria-label="Save"]')
  const dlMenu = p.locator('.pane-head .mt-hb .menu .menu-item')
  await dlButton.click({ timeout: 10000 })
  const offered = (await dlMenu.allInnerTexts().catch(() => [])).map((x) => x.trim())
  ok(offered.join('|') === 'Save as Markdown|Save as Word (.docx)|Save as PDF|Save the transcript as text (.txt)|Save the transcript as Markdown (.md)|Save as subtitles (.srt)|Save as subtitles (.vtt)', "the open meeting's download button offers Markdown, Word (.docx) and PDF, and the transcript as text or subtitles, as ⋯ does", offered)
  await shot(p, `${tag}export-download-menu`)
  const wordBefore = docx && fs.existsSync(docx) ? fs.statSync(docx).mtimeMs : 0
  const madeWord = p.waitForResponse((r) => r.request().method() === 'POST' && /\/export\?format=docx$/.test(r.url()), { timeout: 60000 }).catch(() => null)
  await dlMenu.filter({ hasText: 'Save as Word (.docx)' }).click()
  const said6 = await until(async () => { const x = await p.locator('.mt-msg').innerText().catch(() => ''); return /Saved to .+\.docx/.test(x) && x }, 60000, 200)
  const word6 = await madeWord
  ok(!!word6?.ok() && !!said6 && !!docx && fs.existsSync(docx) && fs.statSync(docx).mtimeMs > wordBefore, 'its Save as Word makes the Word file again, beside the note, and says where', { said: said6, status: word6?.status() })
  await dlButton.click()
  const savedMd = p.waitForResponse((r) => r.request().method() === 'POST' && /\/meetings\/[^/]+\/save$/.test(r.url()), { timeout: 30000 }).catch(() => null)
  await dlMenu.filter({ hasText: 'Save as Markdown' }).click()
  const said7 = await until(async () => { const x = await p.locator('.mt-msg').innerText().catch(() => ''); return /Saved to .+\.md\b/.test(x) && x }, 30000, 200)
  const md7 = await (await savedMd)?.json().catch(() => null)
  ok(!!said7 && !!md7?.file && fs.existsSync(md7.file), 'and its Save as Markdown writes the note, as the button did before', { said: said7, file: md7?.file })

  // ---------- Save as Markdown, as before ----------
  const md = await api(`/meetings/${M.id}/save`, {})
  const note = fs.readFileSync(md.file, 'utf8')
  ok(note.includes('## My notes\n\nAgenda first.') && note.includes(`![0:12 Pricing slide](attachments/${path.basename(wide.file)})\nPricing slide`) && fs.existsSync(path.join(path.dirname(md.file), 'attachments', path.basename(tall.file))), 'Save as Markdown still writes its note, the pictures beside it in attachments', note.slice(0, 600))

  // ---------- In the order it happened ----------
  // Saved from the right-click menu after a reload (so what it says is about this one): the file.
  const exportVia = async (title, format) => {
    await reload(p, errors)
    const r = p.locator('.rail-meetings .rm-row', { hasText: title }).first()
    await r.waitFor({ timeout: 15000 }).catch(() => {})
    await r.click({ button: 'right' })
    await p.locator('.ctx-menu button', { hasText: format === 'pdf' ? 'Save as PDF' : 'Save as Word (.docx)' }).click({ timeout: 5000 })
    const said = await until(async () => { const x = await p.locator('.rm-msg').innerText().catch(() => ''); return /Saved to /.test(x) && x }, 60000, 200)
    const id = (await api('/meetings')).meetings.find((x) => x.title === title)?.id
    const file = id && (await api(`/meetings/${id}`)).exported?.[format]
    return said && file && fs.existsSync(file) ? file : null
  }
  const docXml = async (file) => (await (await JSZip.loadAsync(fs.readFileSync(file))).file('word/document.xml')?.async('string')) || ''
  // In the order given: words, or a picture by its shape ({ pic: width / height }), each after the
  // one before it. What's missing or out of place, or null.
  const inOrder = (xml, want) => {
    const pics = [...xml.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"/g)].map((m) => ({ at: m.index, r: Number(m[1]) / Number(m[2]) }))
    let at = -1
    for (const w of want) {
      const i = typeof w === 'string' ? xml.indexOf(w, at + 1) : pics.find((x) => x.at > at && Math.abs(x.r / w.pic - 1) < 0.03)?.at ?? -1
      if (i < 0) return { missing: w, after: xml.slice(Math.max(0, at - 80), at + 80).replace(/<[^>]+>/g, ' ') }
      at = i
    }
    return null
  }
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const pdfPages = async (bytes) => {
    const d = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, standardFontDataUrl: `${path.join(ROOT, 'node_modules', 'pdfjs-dist', 'standard_fonts').replace(/\\/g, '/')}/` }).promise
    const out = []
    for (let n = 1; n <= d.numPages; n++) out.push((await (await d.getPage(n)).getTextContent()).items.map((x) => x.str).join(' ').replace(/\s+/g, ' '))
    return out
  }
  const pics = async (id, w, h, q = {}) => (await fetch(`${kit.url}/api/meetings/${id}/captures?${new URLSearchParams({ kind: 'screen', ...q })}`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: chartPng(w, h) })).json()
  const RATE = 16000
  let seq = 0
  // Seconds of quiet from the mic, as a recording sends it (nothing in it to transcribe).
  const sound = async (id, secs) => { for (let i = 0; i < secs; i++) await fetch(`${kit.url}/api/meetings/${id}/audio?src=you&seq=${seq++}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: Buffer.alloc(RATE * 2) }) }

  // A meeting that's paused, stopped and recorded again. A picture's time is where the recording had
  // got to (its sound so far), which stands still while it's paused; its time of day goes on.
  const L = await api('/meetings', { title: 'Launch walkthrough', call: false, event: { title: 'Launch walkthrough', attendees: ['Mina Okafor'] } })
  await api(`/meetings/${L.id}/notes`, { text: 'Goals: agree the launch date.' }, 'PUT')
  await sound(L.id, 10)
  const shotA = await pics(L.id, 1600, 900, { note: 'Launch checklist' })
  await api(`/meetings/${L.id}/pause`, {})
  await new Promise((r) => setTimeout(r, 2500))
  const shotB = await pics(L.id, 900, 900)
  await api(`/meetings/${L.id}/resume`, {})
  await sound(L.id, 2)
  await api(`/meetings/${L.id}/section`, { title: 'Pricing' })
  await api(`/meetings/${L.id}/note`, { text: 'Ask about the **annual** plan' })
  await sound(L.id, 3)
  const shotC = await pics(L.id, 600, 900)
  await api(`/meetings/${L.id}/stop`, {})
  await until(async () => (await api(`/meetings/${L.id}`)).status === 'done', 20000)
  const again = await api(`/meetings/${L.id}/reopen`, {})
  await sound(L.id, 5)
  const shotD = await pics(L.id, 1000, 500)
  await api(`/meetings/${L.id}/stop`, {})
  await until(async () => (await api(`/meetings/${L.id}`)).status === 'done', 20000)
  ok(shotA.t === 10 && shotB.t === 10 && Date.parse(shotB.at) - Date.parse(shotA.at) >= 2400 && shotC.t === 15 && again.resumedFrom === 15 && shotD.t === 20, 'a picture\'s time is where the recording had got to: one taken while paused where it paused (its time of day later), one after Resume recording where it carried on', { A: [shotA.t, shotA.at], B: [shotB.t, shotB.at], C: shotC.t, from: again.resumedFrom, D: shotD.t })
  // Before the first line and after the last; a note on a line (at the line's time); the lines as
  // the transcript keeps them, seconds into the recording; its summary and tags.
  const shotE = await pics(L.id, 1200, 300, { t: 1 })
  const shotF = await pics(L.id, 1500, 250, { t: 60, note: 'Thanks slide' })
  await api(`/meetings/${L.id}/note`, { text: 'Follow up with legal', at: 21 })
  const lines = [['you', 2, 5, 'Alpha: welcome to the launch walkthrough.'], ['them', 8, 9.5, 'Bravo: the checklist is on screen.'], ['them', 11, 11.8, 'Charlie: and that is the whole list.'], ['you', 14, 14.8, 'Delta: now the pricing.'],
    ['you', 17, 18, 'Echo: annual is cheaper.'], ['you', 19, 20.5, 'Foxtrot: by twenty percent.'], ['them', 21, 23, 'Golf: legal has to sign off.'], ['them', 25, 26, 'Hotel: that is all from us.']]
  fs.appendFileSync(path.join(kit.data, 'meetings', L.id, 'transcript.jsonl'), `${lines.map(([src, t0, t1, text]) => JSON.stringify({ src, t0, t1, text, engine: 'test' })).join('\n')}\n`)
  fs.writeFileSync(path.join(kit.data, 'meetings', L.id, 'summary.md'), '## Summary\n- The launch is on 3 March.\n\n## Decisions\n- Annual plan at 20% off.\n\n## Action items\n- [ ] You: send the checklist to legal\n\n## Open questions\n- Who signs for legal?\n')
  await api(`/meetings/${L.id}`, { tags: { add: ['Launch'] } }, 'PATCH')
  const xL = await api(`/meetings/${L.id}/export`)
  const shape = (x) => (x.head != null ? `# ${x.head}` : `${x.kind} ${x.t}${x.kind === 'said' ? ` ${x.label}: ${x.text.split(':')[0]}` : ''}${x.kind === 'pic' ? ` ${x.pic === shotE.file ? 'E' : x.pic === shotA.file ? 'A' : x.pic === shotB.file ? 'B' : x.pic === shotC.file ? 'C' : x.pic === shotD.file ? 'D' : x.pic === shotF.file ? 'F' : '?'}` : ''}`)
  const want = ['# Section 1', 'pic 0:01 E', 'said 0:02 Tester: Alpha', 'said 0:08 Mina Okafor: Bravo', 'pic 0:10 A', 'pic 0:10 B', 'said 0:11 Mina Okafor: Charlie', '# Pricing', 'note 0:12', 'said 0:14 Tester: Delta', 'pic 0:15 C', 'said 0:17 Tester: Echo', 'pic 0:20 D', 'said 0:21 Mina Okafor: Golf', 'note 0:21', 'said 0:25 Mina Okafor: Hotel', 'pic 1:00 F']
  ok(xL.timeline.map(shape).join(' | ') === want.join(' | '), 'the meeting in time order: each picture between the lines around when it was taken (before the first, while paused, after Resume recording, after the last), the notes where they were written (one on a line just after it), a heading where each section starts', xL.timeline.map(shape))
  ok(xL.timeline.find((x) => /^Echo/.test(x.text || ''))?.text === 'Echo: annual is cheaper. Foxtrot: by twenty percent.' && xL.timeline.find((x) => x.kind === 'note')?.text === 'Ask about the annual plan', 'one speaker\'s lines one after another are one turn; a note as written, without its Markdown', xL.timeline.filter((x) => x.kind !== 'pic'))
  ok(/^# Launch walkthrough\n\n\*\*Date:\*\* \w+day,? \d{1,2} \w+ \d{4}, \d\d:\d\d {2}\n\*\*Length:\*\* 26 s {2}\n\*\*People:\*\* Tester, Mina Okafor {2}\n\*\*Tags:\*\* Launch\n/.test(xL.markdown), 'its heading: when, how long, who was there and its tags', xL.markdown.slice(0, 200))
  const docL = await exportVia('Launch walkthrough', 'docx')
  const xmlL = docL ? await docXml(docL) : ''
  const sumOrder = ['Launch walkthrough', 'People:', 'Tester, Mina Okafor', 'The launch is on 3 March.', 'My notes', 'Goals: agree the launch date.', 'Action items', 'send the checklist to legal', 'Decisions', 'Annual plan at 20% off.', 'Open questions', 'Who signs for legal?', 'Transcript']
  const timeOrder = ['Section 1', { pic: 4 }, 'Screenshot', '0:01', 'Tester', '0:02', 'Alpha', 'Mina Okafor', '0:08', 'Bravo', { pic: 16 / 9 }, 'Screenshot', '0:10', 'Launch checklist', { pic: 1 }, 'Screenshot', '0:10', 'Charlie',
    '>Pricing<', 'Note', '0:12', 'Ask about the annual plan', 'Delta', { pic: 2 / 3 }, '0:15', 'Echo: annual is cheaper.', 'Foxtrot', { pic: 2 }, '0:20', 'Golf', 'Note', '0:21', 'Follow up with legal', 'Hotel', { pic: 6 }, '1:00', 'Thanks slide']
  ok(!!docL && !inOrder(xmlL, [...sumOrder, ...timeOrder]), 'the Word file: its heading, summary, your notes, action items and decisions, then the meeting in order, each picture (by its shape) with its time and note where it was taken', inOrder(xmlL, [...sumOrder, ...timeOrder]))
  const echo = xmlL.indexOf('Echo: annual is cheaper.')
  ok(echo > 0 && !xmlL.slice(echo, xmlL.indexOf('Foxtrot', echo)).includes('</w:p>') && xmlL.split('Ask about the annual plan').length === 2 && !/\*\*annual/.test(xmlL), 'a turn is one paragraph, and a note written at a moment is in the meeting where it was written, not twice', echo)
  ok(!!xmlL && ![L.id, 'captures/', kit.home, kit.data].some((x) => xmlL.includes(x)), 'nothing of Bridge AI\'s own in it: no ids, no files\' paths')
  const pdfL = await exportVia('Launch walkthrough', 'pdf')
  const pdfBytes = pdfL ? fs.readFileSync(pdfL) : null
  const pagesL = pdfBytes ? await pdfPages(pdfBytes) : []
  const allL = pagesL.join(' ')
  const pdfWant = ['Launch walkthrough', 'People: Tester, Mina Okafor', 'The launch is on 3 March.', 'Goals: agree the launch date.', 'send the checklist to legal', 'Annual plan at 20% off.', 'Who signs for legal?', 'Transcript', 'Section 1', 'Screenshot 0:01', 'Tester 0:02', 'Alpha', 'Mina Okafor 0:08 Bravo', 'Screenshot 0:10 Launch checklist', 'Screenshot 0:10', 'Mina Okafor 0:11 Charlie', 'Pricing', 'Note 0:12 Ask about the annual plan', 'Tester 0:14 Delta', 'Screenshot 0:15', 'Tester 0:17 Echo: annual is cheaper. Foxtrot', 'Screenshot 0:20', 'Mina Okafor 0:21 Golf', 'Note 0:21 Follow up with legal', 'Mina Okafor 0:25 Hotel', 'Screenshot 1:00 Thanks slide']
  let atL = -1
  const pdfMiss = pdfWant.find((w) => { const i = allL.indexOf(w, atL + 1); if (i < 0) return true; atL = i; return false })
  ok(!!pdfL && !pdfMiss, 'the PDF\'s words in the same order', pdfMiss ? { missing: pdfMiss, text: allL.slice(0, 1500) } : pagesL.length)
  // Each picture on the page with its caption: as many drawn on a page as captions on it.
  if (pdfBytes) {
    const d = await PDFDocument.load(pdfBytes)
    const per = d.getPages().map((pg) => {
      const c = pg.node.Contents()
      const parts = c instanceof PDFArray ? c.asArray().map((r) => d.context.lookup(r)) : [c]
      return parts.map((x) => Buffer.from(x instanceof PDFRawStream ? decodePDFRawStream(x).decode() : x.getContents()).toString('latin1')).join('').match(/cm\s*\/I\w* Do/g)?.length || 0
    })
    const caps = pagesL.map((x) => x.match(/Screenshot \d+:\d\d/g)?.length || 0)
    ok(per.reduce((a, n) => a + n, 0) === 6 && per.every((n, i) => n === caps[i]), 'each picture on the same page as its caption, over the pages they\'re on', { drawn: per, captions: caps })
  }

  // Save as Markdown as one note with everything (Settings › Voice & Meetings): the same order, each
  // picture in its transcript where it was taken.
  await api('/settings', { meetings: { saveWhat: 'one' } }, 'PATCH')
  const mdL = await api(`/meetings/${L.id}/save`, {}).catch((e) => ({ error: e.message }))
  const noteL = mdL.file ? fs.readFileSync(mdL.file, 'utf8') : ''
  await api('/settings', { meetings: { saveWhat: 'both' } }, 'PATCH')
  const base = (c) => path.basename(c.file)
  const mdWant = ['## Summary', 'The launch is on 3 March.', '## My notes', 'Goals: agree the launch date.', '## Action items', '## Decisions', '## Open questions', '## Transcript', '### Section 1', base(shotE), 'Alpha', 'Bravo', base(shotA), 'Launch checklist', base(shotB), 'Charlie', '### Pricing', 'Delta', base(shotC), 'Echo', 'Foxtrot', base(shotD), 'Golf', 'Hotel', base(shotF), 'Thanks slide']
  let atMd = -1
  const mdMiss = mdWant.find((w) => { const i = noteL.indexOf(w, atMd + 1); if (i < 0) return true; atMd = i; return false })
  ok(!!noteL && !mdMiss && !noteL.includes('## From the screen') && fs.existsSync(path.join(path.dirname(mdL.file), 'attachments', base(shotC))), 'Save as Markdown, as one note: the same order, each picture in its transcript where it was taken (beside it in attachments)', mdMiss ? { missing: mdMiss, note: noteL.slice(0, 1500) } : mdL)

  // No pictures: the transcript and the note written at a moment, a turn while one speaker goes on.
  const N = await api('/meetings', { title: 'Standup', call: false })
  await api(`/meetings/${N.id}/stop`, {})
  fs.appendFileSync(path.join(kit.data, 'meetings', N.id, 'transcript.jsonl'), `${[['you', 3, 5, 'Yesterday I shipped the importer.'], ['you', 6, 8, 'Today the exporter.'], ['them', 10, 11, 'Any blockers?'], ['you', 12, 13, 'None.'], ['you', 50, 52, 'One more thing about the release.']].map(([src, t0, t1, text]) => JSON.stringify({ src, t0, t1, text, engine: 'test' })).join('\n')}\n`)
  await api(`/meetings/${N.id}/note`, { text: 'Check the exporter', at: 9 })
  const xN = await api(`/meetings/${N.id}/export`)
  ok(xN.timeline.map((x) => `${x.kind} ${x.t} ${x.text}`).join(' | ') === 'said 0:03 Yesterday I shipped the importer. Today the exporter. | note 0:09 Check the exporter | said 0:10 Any blockers? | said 0:12 None. | said 0:50 One more thing about the release.' && /## Transcript$/.test(xN.markdown) && !/My notes/.test(xN.markdown), 'no pictures: the transcript a turn at a time (a new one after a long pause), the note where it was written', { timeline: xN.timeline, markdown: xN.markdown })
  const docN = await exportVia('Standup', 'docx')
  const zipN = docN ? await JSZip.loadAsync(fs.readFileSync(docN)) : null
  const xmlN = docN ? await docXml(docN) : ''
  ok(!!docN && !inOrder(xmlN, ['Standup', 'Transcript', 'Tester', '0:03', 'Yesterday I shipped the importer. Today the exporter.', 'Note', '0:09', 'Check the exporter', 'Them', '0:10', 'Any blockers?', 'None.', '0:50', 'One more thing']) && !Object.keys(zipN.files).some((f) => f.startsWith('word/media/')), 'and its Word file so, with no pictures in it', inOrder(xmlN, ['Standup', 'Transcript']))

  // Only pictures, taken out of order: the pictures by their time, under From the screen.
  const O = await api('/meetings', { title: 'Design crit', call: false })
  await api(`/meetings/${O.id}/stop`, {})
  await pics(O.id, 800, 400, { t: 30, note: 'Second draft' })
  await pics(O.id, 800, 800, { t: 5, note: 'First draft' })
  await pics(O.id, 400, 800, { t: 50 })
  const xO = await api(`/meetings/${O.id}/export`)
  ok(xO.timeline.map((x) => `${x.kind} ${x.t} ${x.text}`).join(' | ') === 'pic 0:05 First draft | pic 0:30 Second draft | pic 0:50 ' && /## From the screen$/.test(xO.markdown) && !/Transcript/.test(xO.markdown), 'only pictures: by their time, under From the screen', xO)
  const docO = await exportVia('Design crit', 'docx')
  const xmlO = docO ? await docXml(docO) : ''
  ok(!!docO && !inOrder(xmlO, ['Design crit', 'From the screen', { pic: 1 }, '0:05', 'First draft', { pic: 2 }, '0:30', 'Second draft', { pic: 0.5 }, '0:50']) && !xmlO.includes('Transcript'), 'and its Word file so', inOrder(xmlO, ['Design crit', 'From the screen', { pic: 1 }, '0:05', 'First draft', { pic: 2 }, '0:30', 'Second draft', { pic: 0.5 }, '0:50']))
  await shot(p, `${tag}export-in-order`)

  // ---------- On a phone, through the relay: it comes to the phone ----------
  try {
    ok(!!(await until(async () => (await api('/relay')).online, 20000)), 'connected to its relay')
    const code = (await api('/relay/pair', {})).pairing.code
    const pctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2, acceptDownloads: true })
    await pctx.addInitScript(() => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); localStorage.setItem('cc-appearance', JSON.stringify({ mode: 'light', theme: 'sky', text: 'm' })) } catch { /* no storage */ } })
    await phoneNotes(pctx)
    const phone = await pctx.newPage()
    phone.on('pageerror', (e) => { if (!browserNotice(e.message)) errors.push(e.message) })
    await phone.goto(`${relay.url}/#pair=${code}`, { waitUntil: 'commit' })
    await phone.locator('#pair-go').click({ timeout: 15000 }) // a pairing link asks first: one tap
    const app = () => phone.frames().find((f) => f !== phone.mainFrame() && f.url().startsWith(relay.url))
    const opened = await until(() => app()?.evaluate(() => fetch('/api/version').then((x) => x.ok)), 30000, 200)
    ok(!!opened, 'a phone paired through the relay, Bridge AI open in it', opened ? undefined : await phoneSaw(phone))
    if (opened) {
      const f = app()
      await f.locator('.tabbar button', { hasText: 'Meetings' }).click({ timeout: 15000 })
      await f.locator('.mt-row-open', { hasText: 'Pricing review' }).click({ timeout: 15000 })
      await f.locator('.pane-head button[aria-label="More actions"]').click({ timeout: 15000 })
      const dl = phone.waitForEvent('download', { timeout: 90000 }).catch(() => null)
      await f.locator('.menu .menu-item', { hasText: 'Save as PDF' }).click()
      const d = await dl
      const got = d && await d.path().then((x) => fs.readFileSync(x), () => null)
      const said5 = await until(async () => { const x = await f.locator('.mt-msg').innerText().catch(() => ''); return /Downloading /.test(x) && x }, 10000, 200)
      ok(d?.suggestedFilename() === 'Pricing review-summary.pdf' && got?.subarray(0, 5).toString('latin1') === '%PDF-' && (await PDFDocument.load(got)).getPageCount() >= 60, 'on the phone, Save as PDF downloads the whole PDF to the phone', { name: d?.suggestedFilename(), size: got?.length })
      ok(/Downloading Pricing review-summary\.pdf to this device\.$/.test(said5 || ''), 'and says so', said5)
      await shot(phone, `${tag}export-phone`)
      // The transcript as subtitles: to the phone too, made by the computer.
      await f.locator('.pane-head button[aria-label="More actions"]').click({ timeout: 15000 })
      const dl2 = phone.waitForEvent('download', { timeout: 60000 }).catch(() => null)
      await f.locator('.menu .menu-item', { hasText: 'Save as subtitles (.srt)' }).click()
      const d2 = await dl2
      const srt = d2 && await d2.path().then((x) => fs.readFileSync(x, 'utf8'), () => null)
      ok(d2?.suggestedFilename() === 'Pricing review.srt' && /^1\n00:00:\d\d,\d{3} --> /.test(srt || ''), 'on the phone, Save as subtitles downloads the transcript as subtitles to the phone', { name: d2?.suggestedFilename(), head: srt?.slice(0, 80) })
    }
    await pctx.close()
  } catch (e) { ok(false, `the phone: ${String(e.message).split('\n')[0]}`) }

  // ---------- In the iPhone app: the app's own save, not a download ----------
  // The iPhone app (mobile/ios/BridgeAI/WebViewController.swift) gives Bridge AI's frame a
  // bridgeNative of its own, and the page asks it to save the file it kept on the computer: { type:
  // 'save', id, url, name }. The app takes only Bridge AI's own files (/api/..., FileViewer.shows),
  // over the link to the computer (Tunnel.save), says how far it's got and when it's done with
  // bridge-save events in the frame, then shows its share sheet (Save to Files). Stood in for here,
  // with the app's user agent: the frame's bridgeNative, which takes the file over the same link
  // through the relay page (the app reaches it through bridgeTunnel, this through the page's service
  // worker) and answers as the app does. The app's own Swift, which writes the file on the iPhone and
  // shows the share sheet, isn't run here.
  try {
    const code = (await api('/relay/pair', {})).pairing.code
    const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version
    const ictx = await b.newContext({ viewport: { width: 390, height: 844 }, userAgent: `Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) BridgeAIApp/${version} Mobile/15E148 Safari/604.1`, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2, acceptDownloads: true })
    await ictx.addInitScript(() => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); localStorage.setItem('cc-appearance', JSON.stringify({ mode: 'light', theme: 'sky', text: 'm' })) } catch { /* no storage */ } })
    await phoneNotes(ictx)
    await ictx.addInitScript((origin) => {
      if (window === window.top || location.origin !== origin || window.bridgeNative) return
      window.__saves = []
      const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('')
      window.bridgeNative = {
        platform: 'ios',
        post: (m) => {
          if (m?.type !== 'save' || !m.id || m.cancel) return
          const x = { url: m.url, name: m.name }
          window.__saves.push(x)
          const tell = (d) => window.dispatchEvent(new CustomEvent('bridge-save', { detail: { id: m.id, ...d } }))
          // As FileViewer.shows: Bridge AI's own files only, or the app does nothing.
          const u = new URL(m.url)
          if (u.origin !== location.origin || !/^\/(m\/[A-Za-z0-9_-]{1,20}\/)?api\//.test(u.pathname)) { x.refused = true; return }
          ;(async () => {
            try {
              const r = await fetch(u.pathname + u.search, { headers: { Accept: '*/*' } })
              if (!r.ok) { x.status = r.status; tell({ error: r.status === 404 ? "That file isn't there any more" : `Your computer answered ${r.status}` }); return }
              const buf = await r.arrayBuffer()
              Object.assign(x, { size: buf.byteLength, head: String.fromCharCode(...new Uint8Array(buf.slice(0, 5))), sha: hex(await crypto.subtle.digest('SHA-256', buf)) })
              tell({ got: buf.byteLength, total: buf.byteLength })
              tell({ done: true })
            } catch (e) { x.error = String(e?.message || e); tell({ error: x.error }) }
          })()
        },
      }
    }, new URL(relay.url).origin)
    const ip = await ictx.newPage()
    ip.on('pageerror', (e) => { if (!browserNotice(e.message)) errors.push(e.message) })
    const downloads = []
    ip.on('download', (d) => downloads.push(d.suggestedFilename()))
    await ip.goto(`${relay.url}/#pair=${code}`, { waitUntil: 'commit' })
    await ip.locator('#pair-go').click({ timeout: 15000 })
    const app = () => ip.frames().find((f) => f !== ip.mainFrame() && f.url().startsWith(relay.url))
    const opened = await until(() => app()?.evaluate(() => fetch('/api/version').then((x) => x.ok)), 30000, 200)
    ok(!!opened, 'the iPhone app (stood in for), paired through the relay, Bridge AI open in it', opened ? undefined : await phoneSaw(ip))
    if (opened) {
      const f = app()
      ok(await f.evaluate(() => window.bridgeNative?.platform === 'ios'), "Bridge AI's frame has the app's bridgeNative, as the app gives it")
      await f.locator('.tabbar button', { hasText: 'Meetings' }).click({ timeout: 15000 })
      await f.locator('.mt-row-open', { hasText: 'Pricing review' }).click({ timeout: 15000 })
      for (const [format, label, magic] of [['docx', 'Save as Word (.docx)', 'PK\u0003\u0004'], ['pdf', 'Save as PDF', '%PDF-']]) {
        const name = `Pricing review-summary.${format}`
        await f.locator('.pane-head button[aria-label="More actions"]').click({ timeout: 15000 })
        await f.locator('.menu .menu-item', { hasText: label }).click()
        const ready = await until(async () => { const x = await f.locator('.mt-msg').innerText().catch(() => ''); return x.includes(`${name} is ready to save or share.`) && x }, 90000, 200)
        const asked = (await f.evaluate(() => window.__saves || []).catch(() => [])).find((x) => x.name === name)
        const file = (await api(`/meetings/${M.id}`)).exported?.[format]
        const kept = file && fs.existsSync(file) ? fs.readFileSync(file) : null
        const right = !!asked && !asked.refused && new URL(asked.url).pathname === `/api/meetings/${encodeURIComponent(M.id)}/export/${format}`
          && !!kept && asked.size === kept.length && asked.sha === crypto.createHash('sha256').update(kept).digest('hex') && String(asked.head).startsWith(magic)
        ok(right, `in the iPhone app, ${label}: the page asks the app to save it, and what the app takes over the link is the file kept on the computer`, { asked, file, size: kept?.length })
        ok(!!ready, `and says ${name} is ready to save or share`, ready || await f.locator('.mt-msg').innerText().catch(() => ''))
      }
      ok(downloads.length === 0, 'nothing downloads in the page: the app saves it', downloads)
      await shot(ip, `${tag}export-iphone-app`)
    }
    await ictx.close()
  } catch (e) { ok(false, `the iPhone app: ${String(e.message).split('\n')[0]}`) }

  // ---------- When something's wrong, it says so ----------
  // A picture whose file has gone: left out, and said.
  const B = await api('/meetings', { title: 'Vendor call', call: false })
  await api(`/meetings/${B.id}/stop`, {})
  const lostPic = await (await fetch(`${kit.url}/api/meetings/${B.id}/captures?kind=screen&t=3`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: chartPng(300, 200) })).json()
  fs.rmSync(path.join(kit.data, 'meetings', B.id, lostPic.file), { force: true })
  await reload(p, errors)
  const rowB = p.locator('.rail-meetings .rm-row', { hasText: 'Vendor call' }).first()
  await rowB.waitFor({ timeout: 15000 }).catch(() => {})
  await rowB.click({ button: 'right' })
  await p.locator('.ctx-menu button', { hasText: 'Save as Word (.docx)' }).click()
  const said3 = await until(async () => { const x = await p.locator('.rm-msg.error-text').innerText().catch(() => ''); return /Saved to /.test(x) && x }, 30000, 200)
  ok(/A picture couldn't be read, so it isn't in it\./.test(said3 || ''), 'a picture that can\'t be read: the file is made without it, and it says so', said3)
  // A notes folder that can't be written (a file where the folder would be): why.
  fs.writeFileSync(path.join(kit.home, 'not-a-folder'), 'x')
  await api('/settings', { meetings: { folder: path.join(kit.home, 'not-a-folder', 'Meeting notes') } }, 'PATCH')
  await rowB.click({ button: 'right' })
  await p.locator('.ctx-menu button', { hasText: 'Save as PDF' }).click()
  const said4 = await until(async () => { const x = await p.locator('.rm-msg.error-text').innerText().catch(() => ''); return /^Couldn't save the PDF: \S/.test(x) && x }, 30000, 200)
  ok(!!said4, 'a folder it can\'t write to: it says it couldn\'t save the PDF, and why', said4 || await p.locator('.rm-msg').innerText().catch(() => ''))
  await shot(p, `${tag}export-error`)
  ok(errors.length === 0, 'no errors in the page', errors)
} finally {
  await b.close()
  await kit.stop()
  relay.stop()
}
process.exit(done().fail ? 1 : 0)
