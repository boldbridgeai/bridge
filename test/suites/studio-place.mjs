// A file in Studio opens where you left it (src/components/studio/place.js), and in a window of its
// own (src/components/Solo.jsx SoloFile), so it never takes over the app's.
//   Each kind left part-way, another tab opened and the first gone back to: a PDF at its page, how
//   far down it and its zoom (one whose pages are of different sizes too, and one an agent wrote
//   again meanwhile, a page shorter); a Markdown deck and a PowerPoint at their slide; a Word file, a
//   Markdown file and a page's code scrolled as they were; a spreadsheet at its sheet, its cell
//   picked. After a reload as well.
//   Open in a new window: the file there where it was, the app's tab saying so; paged on there and
//   brought back, the app has it where the window left it. An edit not saved yet saved before either
//   window shows it. Closed instead: the app's tab has the file again. Full Screen there: the page
//   alone with Exit Full Screen in words at the top, and Esc.
//   The desktop app (its preload stood in for): asked for its own window, by the file and its name; a
//   window closed with changes that aren't saved saves them, then closes.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { startKit, checks, until, sleep, browser, page, shot, browserNotice, withoutCutOff, ROOT } from '../lib/harness.mjs'
import { deckPptx } from '../lib/deckfile.mjs'
import { richDocx } from '../lib/wordfile.mjs'

const require = createRequire(path.join(ROOT, 'package.json'))
const { PDFDocument, StandardFonts } = require('pdf-lib')
const ExcelJS = require('exceljs')
const { ok, skip, done } = checks('studio-place')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${String(e.stack || e.message).split('\n').slice(0, 4).join(' | ')}`) } }
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

async function pdf(sizes) {
  const d = await PDFDocument.create()
  const font = await d.embedFont(StandardFonts.Helvetica)
  sizes.forEach((s, i) => d.addPage(s).drawText(`Slide ${i + 1}`, { x: 60, y: s[1] - 120, size: 40, font }))
  return Buffer.from(await d.save())
}
const WIDE = [960, 540]
const kit = await startKit('studio-place')
const dir = path.join(kit.home, 'Talks')
fs.mkdirSync(dir, { recursive: true })
const put = (name, bytes) => fs.writeFileSync(path.join(dir, name), bytes)
put('talk.pdf', await pdf(Array(20).fill(WIDE)))
put('mixed.pdf', await pdf(Array.from({ length: 16 }, (_, i) => (i % 3 ? [612, 792] : WIDE))))
put('pitch.md', `---\nmarp: true\n---\n\n${Array.from({ length: 9 }, (_, i) => `# Slide ${i + 1}\n\nPoint ${i + 1}`).join('\n\n---\n\n')}\n`)
put('board.pptx', await deckPptx())
put('report.docx', await richDocx({ pages: 12 }))
put('notes.md', `# Notes\n\n${Array.from({ length: 160 }, (_, i) => `Paragraph ${i + 1} of the notes, with enough words in it to read as one.`).join('\n\n')}\n`)
put('dash.html', `<!doctype html>\n<title>Dash</title>\n${Array.from({ length: 400 }, (_, i) => `<p>Row ${i + 1}</p>`).join('\n')}\n`)
{
  const wb = new ExcelJS.Workbook()
  for (const n of ['Costs', 'Income', 'Totals']) { const s = wb.addWorksheet(n); for (let r = 1; r <= 200; r++) s.addRow([`${n} ${r}`, r, r * 2]) }
  put('budget.xlsx', Buffer.from(await wb.xlsx.writeBuffer()))
}
const pages = []
try {
  await kit.api('/setup', { name: 'Tester' })
  const w = await page(b, kit.url, { width: 1440, height: 900, mic: false })
  pages.push(w)
  const { p } = w
  await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
  const F = (name) => ({ root: 'home', path: `Talks/${name}` })
  const open = async (name, ready, pg = p) => {
    await pg.evaluate((d) => window.dispatchEvent(new CustomEvent('bridge-open-studio', { detail: d })), F(name))
    if (!(await until(async () => (await pg.locator('.sd-file .pane-head h2 .mid-name').getAttribute('title').catch(() => '')) === name && (await pg.locator(ready).count()) > 0, 40000, 150))) throw new Error(`${name} didn't open: ${(await pg.locator('.sd-file, .pane').first().innerText().catch(() => '')).slice(0, 300)}`)
  }
  // Away to another file's tab, and back.
  const away = async () => { await open('small.txt', '.sd-file'); await sleep(300) }
  put('small.txt', 'Something else.\n')
  // Scrolled by so much and left in the same moment, before the page has been told of the scroll (a
  // busy computer takes a while to).
  const scrollAndGo = async (sel, by) => {
    await p.evaluate(([q, n]) => { window.__hush = (e) => e.stopImmediatePropagation(); window.addEventListener('scroll', window.__hush, true); document.querySelector(q).scrollTop += n }, [sel, by])
    await away()
    await p.evaluate(() => window.removeEventListener('scroll', window.__hush, true))
  }
  const PDF = '.sd-pdf .pdfViewer .page canvas'
  const pdfAt = (pg = p) => pg.evaluate(() => { const s = document.querySelector('.sd-pdf-scroll'); const n = Number(document.querySelector('.sd-pdf-page')?.value); const el = document.querySelector(`.pdfViewer .page[data-page-number="${n}"]`); return { page: n, into: el ? Math.round(s.getBoundingClientRect().top - el.getBoundingClientRect().top) : null, zoom: document.querySelector('.sd-pdf-zoomsel')?.value } })
  const goPage = async (n, pg = p) => { await pg.locator('.sd-pdf-page').fill(String(n)); await pg.locator('.sd-pdf-page').press('Enter'); await until(async () => (await pdfAt(pg)).page === n, 5000, 100) }

  await part('a PDF', async () => {
    await open('talk.pdf', PDF)
    ok((await pdfAt()).page === 1, 'a PDF opened for the first time: its first page')
    await goPage(12)
    await p.locator('.sd-pdf-scroll').evaluate((e) => { e.scrollTop += 90 })
    await sleep(500)
    const was = await pdfAt()
    await away()
    await open('talk.pdf', PDF)
    const at = await until(async () => { const x = await pdfAt(); return x.page === was.page && Math.abs(x.into - was.into) < 4 && x }, 8000, 150)
    ok(was.page === 12 && !!at, 'another tab and back: at page 12, as far down it as it was', { was, now: await pdfAt() })
    await scrollAndGo('.sd-pdf-scroll', 60)
    await open('talk.pdf', PDF)
    ok(!!(await until(async () => { const x = await pdfAt(); return x.page === 12 && Math.abs(x.into - was.into - 60) < 4 }, 8000, 150)), 'left in the same moment as a scroll: where that left it', { was, now: await pdfAt() })
    ok(!!(await until(async () => (await p.locator('.sd-pdf-thumbs button.on').innerText().catch(() => '')) === '12', 5000, 100)), 'and its thumbnail marked')
    await shot(p, `${tag}studio-place-pdf`)
    await p.locator('.sd-pdf-zoomsel').selectOption('1.5')
    await sleep(500)
    await goPage(7)
    await sleep(400)
    await away()
    await open('talk.pdf', PDF)
    ok(!!(await until(async () => { const x = await pdfAt(); return x.page === 7 && x.zoom === '1.5' }, 8000, 150)), 'its zoom as well', await pdfAt())
    await p.reload()
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await open('talk.pdf', PDF)
    ok(!!(await until(async () => { const x = await pdfAt(); return x.page === 7 && x.zoom === '1.5' }, 8000, 150)), 'the app opened again: still there', await pdfAt())
    await p.locator('.sd-pdf-zoomsel').selectOption('page-width')
  })
  await part('a PDF with pages of different sizes', async () => {
    await open('mixed.pdf', PDF)
    await sleep(600)
    await goPage(13)
    await p.locator('.sd-pdf-scroll').evaluate((e) => { e.scrollTop += 60 })
    await sleep(500)
    const was = await pdfAt()
    await away()
    await open('mixed.pdf', PDF)
    await sleep(1200)
    const now = await pdfAt()
    ok(was.page === 13 && now.page === was.page && Math.abs(now.into - was.into) < 4, 'pages of different sizes: where it was, all the same', { was, now })
  })
  await part('a PDF written again', async () => {
    await open('talk.pdf', PDF)
    await goPage(20)
    await sleep(400)
    await away()
    put('talk.pdf', await pdf(Array(15).fill(WIDE)))
    await open('talk.pdf', PDF)
    ok(!!(await until(async () => (await pdfAt()).page === 15, 8000, 150)), 'written again with fewer pages: its last one, not its first', await pdfAt())
    put('talk.pdf', await pdf(Array(20).fill(WIDE)))
  })
  await part('decks', async () => {
    const slide = () => p.locator('.sd-strip .sd-thumb').evaluateAll((l) => l.findIndex((x) => x.classList.contains('on') || x.closest('.on') || x.querySelector('.on')) + 1)
    for (const [name, n] of [['pitch.md', 6], ['board.pptx', 5]]) {
      await open(name, '.sd-strip .sd-thumb')
      await until(async () => (await p.locator('.sd-strip .sd-thumb').count()) >= n, 20000, 150)
      await p.locator('.sd-strip .sd-thumb').nth(n - 1).click()
      await until(async () => (await slide()) === n, 5000, 100)
      await sleep(400)
      await away()
      await open(name, '.sd-strip .sd-thumb')
      ok(!!(await until(async () => (await slide()) === n, 8000, 150)), `${name}: at slide ${n}, as it was`, await slide())
    }
  })
  await part('documents and code', async () => {
    for (const [name, ready, sel] of [['report.docx', '.sd-w', '.sd-desk'], ['notes.md', '.sd-page .ProseMirror', '.sd-desk'], ['dash.html', '.sd-code', '.sd-code']]) {
      await open(name, ready)
      const top = () => p.locator(sel).evaluate((e) => ({ top: Math.round(e.scrollTop), height: e.scrollHeight }))
      await sleep(2500) // its pages laid out, and left alone since
      await p.locator(sel).evaluate((e) => { e.scrollTop = e.scrollHeight * 0.6 })
      await sleep(600)
      const was = await top()
      await away()
      await open(name, ready)
      const now = await until(async () => { const x = await top(); return Math.abs(x.top - was.top) < 12 && x }, 8000, 150)
      ok(was.top > 400 && !!now, `${name}: scrolled as it was`, { was, now: await top() })
      if (name !== 'notes.md') continue
      await sleep(2500)
      await scrollAndGo(sel, -300)
      await open(name, ready)
      ok(!!(await until(async () => Math.abs((await top()).top - was.top + 300) < 12, 8000, 150)), `${name}: left in the same moment as a scroll, where that left it`, { was, now: await top() })
    }
  })
  await part('a spreadsheet', async () => {
    const READY = '.sd-univer canvas'
    const tab = (n) => p.locator('.sd-univer [data-u-comp="slide-tab-item"]', { hasText: n })
    const on = () => p.evaluate(() => { const x = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('cc-studio-places'))) || '[]').find((y) => /budget/.test(y.id))?.at; const box = [...document.querySelectorAll('.sd-univer input')].find((i) => /^[A-Z]+[0-9]+$/.test(i.value)); return { cell: box?.value || null, kept: x || null, tab: document.querySelector('.sd-univer [data-u-comp="slide-tab-active"]')?.innerText?.trim() || null } })
    await open('budget.xlsx', READY)
    if (!(await until(() => tab('Income').count(), 20000, 200))) { skip('a spreadsheet: its sheets\' tabs aren\'t found in this build'); return }
    await sleep(800)
    await tab('Income').first().click()
    await sleep(500)
    const c = await p.locator(READY).evaluateAll((cs) => cs.map((x) => { const r = x.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } }).sort((a, z) => z.w * z.h - a.w * a.h)[0])
    await p.mouse.move(c.x + 250, c.y + 200)
    await p.mouse.wheel(0, 1500)
    await sleep(500)
    await p.mouse.click(c.x + 250, c.y + 160)
    await sleep(700)
    const was = await on()
    await away()
    await open('budget.xlsx', READY)
    const now = await until(async () => { const x = await on(); return x.cell === was.cell && x.kept?.sheet === 'Income' && x }, 10000, 200)
    await sleep(900)
    const later = await on()
    ok(was.kept?.sheet === 'Income' && was.kept.row > 5 && !!now && Math.abs((later.kept?.row || 0) - was.kept.row) <= 1, 'a spreadsheet: its sheet, its cell and how far down, as they were', { was, later })
    ok((await p.locator('.sd-status .sd-state').innerText()) === 'Saved', 'and none of that taken for a change to the file', await p.locator('.sd-status .sd-state').innerText())
    await shot(p, `${tag}studio-place-sheet`)
  })

  // ---------- In a window of its own ----------
  const popOut = async (name, ready) => {
    const [n] = await Promise.all([w.ctx.waitForEvent('page', { timeout: 15000 }), p.locator('.sd-file .pane-head .sd-window-btn').click()])
    const errs = []
    n.on('pageerror', (e) => { if (!browserNotice(e.message)) errs.push(e.message) })
    await n.waitForSelector(ready, { timeout: 40000 })
    return { n, errs }
  }
  const said = () => p.locator('.popped-pane').innerText().catch(() => '')
  await part('a PDF in a window of its own', async () => {
    await open('talk.pdf', PDF)
    await goPage(9)
    const { n, errs } = await popOut('talk.pdf', PDF)
    ok(!!(await until(async () => (await pdfAt(n)).page === 9, 8000, 150)), 'Open in a new window: the PDF there, at the page it was on', await pdfAt(n))
    ok(!!(await until(async () => /talk\.pdf is open in its own window/.test(await said()), 5000, 100)) && await p.locator('.rail-nav-btn').first().isVisible(), 'the app says so in its tab, and is as it was', await said())
    ok((await n.title()) === 'talk.pdf · Bridge AI' && await n.locator('.rail-nav-btn').count() === 0, 'the window has the file alone, named for it', await n.title())
    ok(await n.locator('.sd-window-btn, .sd-focus-btn, .sd-tools-btn').count() === 0 && await n.locator('.sd-back-btn').isVisible(), 'with Bring back, and nothing there that only the app has')
    await shot(n, `${tag}studio-place-window`)
    if (await n.locator('.sd-full-btn').count()) {
      // Playwright's WebKit leaves full screen by itself in a second window, so there the page is
      // refused it, as a browser may: still the page alone. (Its full screen is in studio.mjs.)
      if (which === 'webkit') await n.evaluate(() => { document.documentElement.requestFullscreen = document.documentElement.webkitRequestFullscreen = () => Promise.reject(new Error('refused')) })
      await n.locator('.sd-full-btn').click()
      const exit = n.locator('.sd-focus-title .sd-focus-leave')
      ok(!!(await until(async () => (await n.locator('.sd-file.focus').count()) === 1 && /^Exit (Full Screen|Focus)/.test(await exit.innerText().catch(() => '')), 4000, 100)), 'Full Screen: the page alone, with the way out in words at the top', await exit.innerText().catch(() => ''))
      ok((await pdfAt(n)).page === 9, 'still at its page', await pdfAt(n))
      await shot(n, `${tag}studio-place-full`)
      await exit.click()
      ok(!!(await until(async () => (await n.locator('.sd-file.focus').count()) === 0 && await n.locator('.sd-file .pane-head').isVisible() && !(await n.evaluate(() => !!document.fullscreenElement)), 4000, 100)), 'its button: out of it, the header back')
      await n.keyboard.press(`${MOD}+Alt+f`)
      await until(async () => (await n.locator('.sd-file.focus').count()) === 1, 3000, 100)
      await n.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : null)).catch(() => {})
      await n.keyboard.press('Escape')
      ok(!!(await until(async () => (await n.locator('.sd-file.focus').count()) === 0, 4000, 100)), 'Esc: out of it too')
    } else skip('Full Screen: this browser has none')
    await goPage(14, n)
    await Promise.all([n.waitForEvent('close', { timeout: 10000 }), n.locator('.sd-back-btn').click()])
    ok(!!(await until(async () => (await p.locator(PDF).count()) > 0 && (await pdfAt()).page === 14, 15000, 150)), 'Bring back: the window closes, and the app has it where the window left it', await pdfAt().catch(() => null))
    ok(withoutCutOff(errs).length === 0, 'no page errors in the window', errs)
  })
  await part('what isn\'t saved yet', async () => {
    const disk = () => fs.readFileSync(path.join(dir, 'dash.html'), 'utf8')
    await open('dash.html', '.sd-code')
    await p.locator('.sd-code').evaluate((e) => { e.focus(); e.setSelectionRange(0, 0) })
    await p.keyboard.type('<!-- app -->')
    const { n } = await popOut('dash.html', '.sd-code')
    ok(/<!-- app -->/.test(disk()) && /<!-- app -->/.test(await n.locator('.sd-code').inputValue()), 'changed and not saved, then opened in a window: saved first, so the window has it')
    await n.locator('.sd-code').evaluate((e) => { e.focus(); e.setSelectionRange(0, 0) })
    await n.keyboard.type('<!-- window -->')
    await Promise.all([n.waitForEvent('close', { timeout: 10000 }), p.locator('.popped-acts button', { hasText: 'Bring back here' }).click()])
    ok(!!(await until(async () => /<!-- window -->/.test(await p.locator('.sd-code').inputValue().catch(() => '')), 15000, 150)) && /<!-- window -->/.test(disk()), 'changed there, then brought back from the app: saved first, and here')
    ok(!(await p.locator('.sd-conflict').count()), 'with no conflict between the two')
    const { n: n2 } = await popOut('dash.html', '.sd-code')
    await n2.close({ runBeforeUnload: true })
    ok(!!(await until(async () => (await p.locator('.sd-code').count()) > 0 && !(await said()), 10000, 150)), 'the window closed: the app\'s tab has the file again', await said())
  })
  ok(withoutCutOff(w.errors).length === 0, 'no page errors', w.errors)

  // ---------- The desktop app ----------
  await part('the desktop app', async () => {
    const stub = (ctx) => ctx.addInitScript(() => {
      window.__asked = []
      window.__closed = 0
      window.close = () => { window.__closed++ }
      window.bridgeApp = { desktop: true, platform: 'darwin', fullScreen: async (on) => (typeof on === 'boolean' ? on : false), popOut: async (...a) => { window.__asked.push(a); return true }, focusPopout: async () => true, focusMain: async () => true }
    })
    const app = await page(b, kit.url, { width: 1400, height: 900, mic: false, before: stub })
    pages.push(app)
    await app.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await open('talk.pdf', PDF, app.p)
    await app.p.locator('.sd-window-btn').click()
    const id = 'view:studio:home:Talks%2Ftalk.pdf'
    ok(!!(await until(async () => JSON.stringify(await app.p.evaluate(() => window.__asked)) === JSON.stringify([[id, 'talk.pdf']]), 3000, 100)), 'it asks the app for the window, by the file and its name', await app.p.evaluate(() => window.__asked))
    const win = await page(b, `${kit.url}/?window=${encodeURIComponent('view:studio:home:Talks%2Fdash.html')}`, { width: 1180, height: 860, mic: false, before: stub })
    pages.push(win)
    await win.p.waitForSelector('.sd-code', { timeout: 30000 })
    await win.p.locator('.sd-code').evaluate((e) => { e.focus(); e.setSelectionRange(0, 0) })
    await win.p.keyboard.type('<!-- closed -->')
    // Closed, as Electron closes it: asked first (beforeunload), and kept open as the page says no.
    const stopped = await win.p.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
    ok(stopped && !!(await until(async () => (await win.p.evaluate(() => window.__closed)) === 1, 8000, 100)) && /<!-- closed -->/.test(fs.readFileSync(path.join(dir, 'dash.html'), 'utf8')), 'closed with changes that aren\'t saved: saved, and then it closes', { stopped, closed: await win.p.evaluate(() => window.__closed) })
    ok(!app.errors.length && !win.errors.length, 'the desktop app: no page errors', [...app.errors, ...win.errors])
  })
} catch (e) { ok(false, `crashed: ${e.stack}`) } finally {
  for (const x of pages) await x.ctx.close().catch(() => {})
  await b.close()
  kit.stop()
}
done()
