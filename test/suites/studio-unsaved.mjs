// What you typed in Studio is never lost, when the save of it can't be made or never gets the chance
// (src/components/studio/Studio.jsx FilePage, kept.js; server/studio.js keepDraft, keepUnsaved), in the
// browser named by BRIDGE_TEST_BROWSER. The saves are held up, refused and cut off here (Playwright's
// routes), not only made.
// A file left (another opened) with a change made elsewhere still to pick from; left with its save
// refused; left with the computer not answering at all, sent again by itself once it does, and after a
// reload too; a cell, words on a slide and a Markdown deck's left before they were put in; ⌘S in a cell;
// typed while a new version from outside is on its way; the window reloaded, or gone without a word (a
// crash), a sheet too; Show theirs keeping yours in Versions; a document whose save fails, trying again
// by itself; the desktop app's window asked to close. Files: typed while a save is on its way, and kept
// edits asked about as the window closes, their file not on screen. On a phone: the app put away, and the bar.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { startKit, checks, until, sleep, browser, page, shot, phoneFaults, noServiceWorker, withoutCutOff, showView, ROOT, TEST } from '../lib/harness.mjs'

const require = createRequire(path.join(ROOT, 'package.json'))
const JSZip = require('jszip')
const ExcelJS = require('exceljs')
const { ok, done } = checks('studio-unsaved')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
const kit = await startKit('studio-unsaved')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const contexts = []
try {
  await kit.api('/setup', { name: 'Tester' })
  const dir = path.join(kit.home, 'Notes')
  fs.mkdirSync(dir, { recursive: true })
  const at = (n) => path.join(dir, n)
  const read = (n) => { try { return fs.readFileSync(at(n), 'utf8') } catch { return '' } }
  const page1 = (w) => `<!doctype html><title>${w}</title><h1>${w}</h1>`
  for (const n of ['clash', 'refused', 'away', 'reload', 'crash', 'race', 'app', 'phone', 'emptied']) fs.writeFileSync(at(`${n}.html`), page1('As it was'))
  fs.writeFileSync(at('other.md'), '# Other\n\nNothing here.\n')
  fs.writeFileSync(at('diary.md'), '# Diary\n\nMonday.\n')
  fs.writeFileSync(at('talk.md'), '---\nmarp: true\n---\n\n# Spring plan\n\n- First point\n')
  const book = async (n) => { const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Costs'); ws.addRow(['Item', 'Cost']); ws.addRow(['Paint', 120]); await wb.xlsx.writeFile(at(n)) }
  await book('costs.xlsx'); await book('keys.xlsx'); await book('left.xlsx')
  const P = await import(pathToFileURL(path.join(ROOT, 'src/components/studio/pptx.js')).href)
  fs.writeFileSync(at('slides.pptx'), Buffer.from(await P.pptxOf(P.slidesOf('---\nmarp: true\n---\n\n# Garden fair\n\n---\n\n# Stalls\n'), null, {})))
  const draftDir = path.join(kit.data, 'studio', 'drafts')
  const drafts = () => { try { return fs.readdirSync(draftDir).filter((n) => n.endsWith('.json')).map((n) => JSON.parse(fs.readFileSync(path.join(draftDir, n), 'utf8')).name) } catch { return [] } }
  const cell = async (n, a1) => { try { const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(at(n)); return wb.worksheets[0].getCell(a1).value } catch { return null } }

  // A window, what its boxes said (each accepted), and its files.
  const open = async (o = {}) => {
    const w = await page(b, kit.url, { width: 1440, height: 900, ...o, before: async (ctx) => { await noServiceWorker(ctx); await o.before?.(ctx) } })
    contexts.push(w.ctx)
    w.said = []
    w.p.on('dialog', (d) => { w.said.push(d.message() || d.type()); d.accept().catch(() => {}) })
    w.show = (n) => w.p.evaluate((detail) => window.dispatchEvent(new CustomEvent('bridge-open-studio', { detail })), { root: 'home', path: `Notes/${n}` })
    w.file = (n) => until(async () => {
      if (await w.p.evaluate((name) => document.querySelector('.sd-file .pane-head h2 .mid-name')?.getAttribute('title') === name, n)) return true
      await w.show(n)
      return false
    }, 20000, 700)
    w.code = w.p.locator('.sd-code')
    w.page = async (n) => { await w.file(n); await w.code.waitFor({ timeout: 15000 }) }
    w.bar = w.p.locator('.sd-conflict')
    w.other = async () => { await w.show('other.md'); await w.p.locator('.sd-page .ProseMirror', { hasText: 'Nothing here' }).waitFor({ timeout: 15000 }) }
    return w
  }
  const looked = (p) => p.evaluate(() => window.dispatchEvent(new Event('focus'))) // as coming back to the window does
  const saves = (url) => /\/api\/studio\/file\?/.test(url.href ?? url)
  const w = await open()
  const { p } = w

  // ---------- A change made elsewhere, still to pick from, and the file left ----------
  await w.page('clash.html')
  await w.code.fill(page1('Mine'))
  await sleep(200)
  fs.writeFileSync(at('clash.html'), page1('Theirs'))
  await looked(p)
  ok(await w.bar.waitFor({ timeout: 15000 }).then(() => true, () => false), 'a page changed elsewhere while yours is unsaved: asked which')
  await w.other()
  const told = await until(() => w.said.find((x) => /clash\.html/.test(x)), 8000, 100)
  ok(/They're kept/.test(told || '') && /Theirs/.test(read('clash.html')), 'left without picking: said that yours is kept, and theirs not saved over', { told, said: w.said, disk: read('clash.html') })
  await w.page('clash.html')
  ok(!!(await until(async () => /Mine/.test(await w.code.inputValue()) && /changed this file/.test(await w.bar.innerText().catch(() => '')), 10000, 150)), 'opened again: yours is there, and the same question', { code: await w.code.inputValue().catch(() => ''), bar: await w.bar.innerText().catch(() => '') })
  await shot(p, `${tag}studio-unsaved-clash`)
  // Show theirs: yours in Versions, and back from there.
  await w.bar.locator('button', { hasText: 'Show theirs' }).click()
  ok(!!(await until(async () => /Theirs/.test(await w.code.inputValue()), 10000, 150)) && /Yours is kept in Versions/.test(await p.locator('.sd-note-bar').innerText().catch(() => '')), 'Show theirs: theirs shown, and yours said to be in Versions', await p.locator('.sd-note-bar').innerText().catch(() => ''))
  await p.locator('.pane-head button[aria-label="Versions"]').click()
  const mine = p.locator('.sd-versions li', { hasText: 'Not saved' })
  ok(await mine.count() === 1 && /^You/.test(await mine.innerText()), 'Versions has it: You, not saved', await p.locator('.sd-versions').innerText().catch(() => ''))
  await shot(p, `${tag}studio-unsaved-versions`)
  if (await mine.count()) await mine.locator('button', { hasText: 'Restore' }).click()
  ok(!!(await until(async () => /Mine/.test(await w.code.inputValue()) && /Mine/.test(read('clash.html')), 10000, 150)) && !drafts().includes('clash.html'), 'Restore puts yours back, in the file too; no draft left over', { disk: read('clash.html'), drafts: drafts() })
  await p.locator('.pane-head button[aria-label="Versions"]').click()

  // ---------- Its save refused as it's left ----------
  await p.route(saves, (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'the disk is full. Free up some space and try again.' }) }) : r.fallback()))
  await w.page('refused.html')
  await w.code.fill(page1('Typed and refused'))
  await w.other()
  const refused = await until(() => w.said.find((x) => /refused\.html/.test(x)), 8000, 100)
  ok(/the disk is full/.test(refused || '') && /They're kept: open it again/.test(refused || ''), 'left with its save refused: said why, and that it\'s kept', w.said)
  await p.unroute(saves)
  await w.page('refused.html')
  ok(!!(await until(async () => /Typed and refused/.test(await w.code.inputValue()), 10000, 150)) && /weren't saved/.test(await w.bar.innerText().catch(() => '')) && /As it was/.test(read('refused.html')), 'opened again: what was typed is back, and said not to be saved', { code: await w.code.inputValue().catch(() => ''), bar: await w.bar.innerText().catch(() => '') })
  await shot(p, `${tag}studio-unsaved-back`)
  await w.bar.locator('button', { hasText: 'Save' }).first().click()
  ok(!!(await until(() => /Typed and refused/.test(read('refused.html')) && !drafts().includes('refused.html'), 8000, 100)) && !!(await until(async () => !(await w.bar.count()), 5000, 100)), 'Save there: in the file, its draft gone, the bar too', { disk: read('refused.html'), drafts: drafts(), bar: await w.bar.count() })

  // ---------- Its computer not answering as it's left ----------
  const noAnswer = async (pg) => { await pg.route(/\/api\/studio\/(file|draft)\?/, (r) => (r.request().method() === 'PUT' ? r.abort() : r.fallback())); return () => pg.unroute(/\/api\/studio\/(file|draft)\?/) }
  let answer = await noAnswer(p)
  await w.page('away.html')
  await w.code.fill(page1('Typed offline'))
  await w.other()
  const away = await until(() => w.said.find((x) => /away\.html/.test(x)), 8000, 100)
  ok(/isn't answering/.test(away || '') && /They're kept on this device and saved as soon as possible/.test(away || ''), 'left with its computer not answering: said, and kept on this device', w.said)
  await sleep(1500)
  ok(/As it was/.test(read('away.html')), '(nothing reached the file)')
  await answer()
  ok(!!(await until(() => /Typed offline/.test(read('away.html')), 20000, 200)), 'it answers again: saved by itself, the file not even open', read('away.html'))
  // The same, and the window reloaded before it answers.
  answer = await noAnswer(p)
  await w.page('away.html')
  await w.code.fill(page1('Typed offline, then reloaded'))
  await w.other()
  await until(() => w.said.filter((x) => /away\.html/.test(x)).length >= 2, 8000, 100)
  await sleep(300)
  await p.reload()
  await answer()
  await w.page('away.html')
  ok(!!(await until(async () => /then reloaded/.test(await w.code.inputValue()), 10000, 150)), 'reloaded before it answered: opened again, what was typed is there', { code: await w.code.inputValue().catch(() => ''), disk: read('away.html') })

  // ---------- Left before what's typed was put in ----------
  const grid = async (n) => { await w.file(n); return until(async () => (await p.locator('.sd-univer canvas').count()) > 0 && /Costs/.test(await p.locator('.sd-univer').innerText().catch(() => '')), 45000) }
  const pick = async (row) => { const c = await p.locator('.sd-univer canvas').evaluateAll((cs) => cs.map((c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } }).sort((a, b) => b.w * b.h - a.w * a.h)[0]); await p.mouse.click(c.x + 90, c.y + 20 + row * 24 - 12); await sleep(300) }
  await grid('costs.xlsx')
  await sleep(1200)
  await pick(4)
  await p.keyboard.type('Brushes')
  await sleep(300)
  await w.other()
  const typedCell = await until(async () => { const wb = new ExcelJS.Workbook(); try { await wb.xlsx.readFile(at('costs.xlsx')) } catch { return null } let hit = null; wb.worksheets[0].eachRow((r) => r.eachCell((c) => { if (c.value === 'Brushes') hit = c.address })); return hit }, 10000, 300)
  ok(!!typedCell, 'a sheet left while a cell was typed in, no Enter: what was typed is in the file', typedCell)
  await grid('keys.xlsx')
  await sleep(1200)
  await pick(4)
  await p.keyboard.type('Rollers')
  await p.keyboard.press(`${MOD}+s`)
  const keyed = await until(async () => { const wb = new ExcelJS.Workbook(); try { await wb.xlsx.readFile(at('keys.xlsx')) } catch { return null } let hit = null; wb.worksheets[0].eachRow((r) => r.eachCell((c) => { if (c.value === 'Rollers') hit = c.address })); return hit }, 8000, 300)
  ok(!!keyed, '⌘S in a cell being typed in: saved with it', keyed)
  // A Markdown deck, then a PowerPoint: words typed and the file left at once.
  await w.file('talk.md')
  const head = p.locator('.sd-canvas .sd-ed', { hasText: 'Spring plan' }).first()
  await head.waitFor({ timeout: 20000 })
  await head.click()
  await p.keyboard.press('End')
  await p.keyboard.type(' for two')
  await w.other()
  ok(!!(await until(() => /# Spring plan for two/.test(read('talk.md')), 8000, 150)), 'a Markdown deck left the moment its words were typed: in the file', read('talk.md'))
  await w.file('slides.pptx')
  await until(async () => /Garden fair/.test(await p.locator('.px-canvas').innerText().catch(() => '')), 30000)
  const box = await p.locator('.px-canvas .px-draw > .px-slide > [data-o]', { hasText: 'Garden fair' }).first().boundingBox()
  await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await p.locator('.px-edit-body').waitFor({ timeout: 5000 })
  await p.locator('.px-edit-body').evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r) })
  await p.keyboard.type(' today')
  await w.other()
  const slide = await until(async () => { const z = await JSZip.loadAsync(fs.readFileSync(at('slides.pptx'))).catch(() => null); const x = await z?.file('ppt/slides/slide1.xml')?.async('string'); return /today/.test(x || '') }, 10000, 300)
  ok(!!slide, 'a PowerPoint left the moment its words were typed: in the file')

  // ---------- Typed while a new version from outside is on its way ----------
  await w.page('race.html')
  await sleep(300)
  let held = null
  await p.route(/\/api\/studio\/open\?/, async (r) => { held = true; await sleep(1500); await r.fallback() })
  fs.writeFileSync(at('race.html'), page1('From outside'))
  await looked(p)
  await until(() => held, 15000, 50)
  await w.code.fill(page1('Typed meanwhile'))
  await sleep(2500)
  await p.unroute(/\/api\/studio\/open\?/)
  ok(/Typed meanwhile/.test(await w.code.inputValue()) && await w.bar.count() === 1 && /From outside/.test(read('race.html')), 'typed while the file\'s new version was coming: yours stays, and it asks which', { code: await w.code.inputValue(), bar: await w.bar.innerText().catch(() => '') })
  await w.bar.locator('button', { hasText: 'Save mine over it' }).click()
  ok(!!(await until(() => /Typed meanwhile/.test(read('race.html')) && !drafts().includes('race.html'), 8000, 100)), 'Save mine over it: saved, its draft gone', { disk: read('race.html'), drafts: drafts() })

  // ---------- The window reloaded, or gone ----------
  await w.page('reload.html')
  await w.code.fill(page1('Typed, then reloaded'))
  await p.reload()
  await w.page('reload.html')
  ok(!!(await until(async () => /then reloaded/.test(await w.code.inputValue()), 10000, 150)), 'a page reloaded with unsaved changes (Leave picked): opened again, they\'re back', await w.code.inputValue().catch(() => ''))
  ok(/As it was/.test(read('reload.html')), '(not saved without you saying)', read('reload.html'))
  // Not kept after all: the saved file, yours in Versions.
  await w.bar.locator('button', { hasText: 'Show the saved file' }).click()
  ok(!!(await until(async () => /As it was/.test(await w.code.inputValue()), 10000, 150)) && !drafts().includes('reload.html') && (await kit.api('/studio/versions?root=home&path=Notes%2Freload.html')).versions.some((v) => v.unsaved), 'Show the saved file: it is, yours in its versions, its draft gone', { code: await w.code.inputValue(), drafts: drafts() })
  // Emptied, and gone without a word: empty again, not as it was.
  const lost = await open()
  await lost.page('crash.html')
  await lost.code.fill(page1('Typed, then a crash'))
  await until(() => drafts().includes('crash.html'), 12000, 150)
  await lost.page('left.xlsx').catch(() => {})
  await lost.ctx.close()
  ok(/Typed, then a crash/.test(read('crash.html')), '(a page left for another file is saved, as ever)', read('crash.html'))
  const gone = await open()
  await gone.page('emptied.html')
  await gone.code.fill('')
  ok(!!(await until(() => drafts().includes('emptied.html'), 12000, 150)), 'unsaved changes are kept as a draft by themselves, a moment after typing', drafts())
  await gone.ctx.close()
  await w.page('emptied.html')
  ok(!!(await until(async () => (await w.code.inputValue()) === '' && /weren't saved/.test(await w.bar.innerText().catch(() => '')), 10000, 150)) && /As it was/.test(read('emptied.html')), 'the window gone without a word: opened again, the page is as you left it, emptied', { code: await w.code.inputValue(), bar: await w.bar.innerText().catch(() => '') })
  await w.bar.locator('button', { hasText: 'Show the saved file' }).click()
  await until(async () => /As it was/.test(await w.code.inputValue()), 10000, 150)
  // A sheet, the same.
  const sheet = await open()
  await sheet.file('left.xlsx')
  await until(async () => (await sheet.p.locator('.sd-univer canvas').count()) > 0 && /Costs/.test(await sheet.p.locator('.sd-univer').innerText().catch(() => '')), 45000)
  await sleep(1200)
  { const c = await sheet.p.locator('.sd-univer canvas').evaluateAll((cs) => cs.map((c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } }).sort((a, b) => b.w * b.h - a.w * a.h)[0]); await sheet.p.mouse.click(c.x + 90, c.y + 20 + 4 * 24 - 12); await sleep(300) }
  await sheet.p.keyboard.type('Ladder')
  await sheet.p.keyboard.press('Enter')
  await until(() => drafts().includes('left.xlsx'), 15000, 150)
  await sheet.ctx.close()
  await w.file('left.xlsx')
  ok(await w.bar.waitFor({ timeout: 30000 }).then(() => true, () => false) && (await cell('left.xlsx', 'A2')) === 'Paint', 'a sheet, its window gone: opened again with its changes', await p.locator('.sd-file').innerText().then((x) => x.slice(0, 200), () => ''))
  await until(async () => (await p.locator('.sd-univer canvas').count()) > 0, 30000)
  await w.bar.locator('button', { hasText: 'Save' }).first().click()
  ok(!!(await until(async () => { const wb = new ExcelJS.Workbook(); try { await wb.xlsx.readFile(at('left.xlsx')) } catch { return false } let hit = false; wb.worksheets[0].eachRow((r) => r.eachCell((c) => { if (c.value === 'Ladder') hit = true })); return hit }, 10000, 300)), 'and saved from there: its cell is in the file')

  // ---------- A document, which saves itself ----------
  await w.file('diary.md')
  await p.locator('.sd-page .ProseMirror', { hasText: 'Monday' }).waitFor({ timeout: 15000 })
  let turned = 0
  await p.route(saves, (r) => (r.request().method() === 'PUT' && turned < 2 ? (turned++, r.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'Bridge AI had a problem doing that. Try again.' }) })) : r.fallback()))
  await p.locator('.sd-page .ProseMirror').click()
  await p.keyboard.press(`${MOD}+End`)
  await p.keyboard.type(' Rain all day.')
  ok(!!(await until(async () => turned && /Couldn't save it/.test(await p.locator('.sd-note-bar').innerText().catch(() => '')), 8000, 100)), 'a document whose save fails: said')
  ok(!!(await until(() => /Rain all day/.test(read('diary.md')), 40000, 200)) && turned === 2, 'and tried again by itself until it\'s saved, nothing pressed', { turned, disk: read('diary.md') })
  await p.unroute(saves)
  ok(withoutCutOff(w.errors).length === 0, 'no page errors', w.errors.slice(0, 3))

  // ---------- A whiteboard ----------
  // Drawn on, changed elsewhere meanwhile, and left before the save (or turned down): yours is a board
  // of its own, and theirs as they left it.
  const { id: wall } = await kit.api('/boards', { title: 'Wall plan' })
  const boardFile = (n) => { const find = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) { if (!e.name.startsWith('.')) { const x = find(f); if (x) return x } } else if (e.name === `${n}.excalidraw`) return f } return null }; try { return find(kit.data) || find(kit.home) } catch { return null } }
  const drawnIn = (n) => { try { return JSON.parse(fs.readFileSync(boardFile(n), 'utf8')).elements.filter((e) => !e.isDeleted).map((e) => e.type) } catch { return null } }
  await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-board', { detail: { id } })), wall)
  await p.waitForSelector('.excalidraw canvas', { timeout: 60000 })
  await sleep(1500)
  const draw = async (name, x, y) => {
    const frame = () => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
    await p.locator(`[data-testid="toolbar-${name}"]`).click({ force: true })
    await until(() => p.locator(`input[data-testid="toolbar-${name}"]:checked`).count(), 5000)
    await p.mouse.move(x, y); await frame(); await p.mouse.down(); await frame()
    for (let i = 1; i <= 6; i++) { await p.mouse.move(x + i * 20, y + i * 14); await frame() }
    await p.mouse.up(); await frame()
  }
  await p.route(/\/api\/boards\/Wall%20plan$/, (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'This whiteboard was changed somewhere else since you opened it', conflict: true }) }) : r.fallback()))
  await draw('rectangle', 700, 450)
  await w.other()
  const copied = await until(() => drawnIn('Wall plan, your version')?.includes('rectangle'), 10000, 150)
  ok(!!copied && !drawnIn('Wall plan')?.length && w.said.some((x) => /yours is kept as a whiteboard of its own: Wall plan, your version/.test(x)), 'a whiteboard changed elsewhere and left: yours kept as a board of its own, and said', { yours: drawnIn('Wall plan, your version'), theirs: drawnIn('Wall plan'), said: w.said.slice(-2) })
  await p.unroute(/\/api\/boards\/Wall%20plan$/)

  // ---------- Files' own editor ----------
  fs.writeFileSync(at('list.txt'), 'One\n')
  const pane = (await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Notes', newSpace: 'Notes', prompt: 'idle' })).paneId
  await until(async () => { if (await p.locator(`textarea[data-composer="${pane}"]`).count()) return true; await p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), pane); return false }, 20000, 700)
  await showView(p, pane, 'files', { path: 'list.txt', ms: 20000 })
  await p.locator('.viewer button', { hasText: /^Edit$/ }).click()
  const box2 = p.locator('.viewer .file-editor')
  await box2.fill('One\nTwo\n')
  let slow = 0
  await p.route(/\/api\/agents\/[^/]+\/file$/, async (r) => { if (r.request().method() === 'PUT') { slow++; await sleep(1200) } await r.fallback() })
  await p.locator('.viewer button', { hasText: /^Save$/ }).click()
  await until(() => slow, 5000, 20)
  await box2.fill('One\nTwo\nThree, typed while it saved\n')
  await until(() => /Two/.test(read('list.txt')), 8000, 50)
  await sleep(600)
  ok((await box2.inputValue().catch(() => '')) === 'One\nTwo\nThree, typed while it saved\n', 'Files: typed while a save was on its way, still there after it', await box2.inputValue().catch(() => 'the editor is gone'))
  await p.unroute(/\/api\/agents\/[^/]+\/file$/)
  await showView(p, pane, 'chat')
  await until(async () => !(await p.locator('.viewer').count()), 5000, 100)
  ok(await p.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))), 'and, its file not on screen, closing the window asks first')
  await showView(p, pane, 'files', { path: 'list.txt', ms: 20000 })
  await p.locator('.viewer button', { hasText: /^Save$/ }).click()
  await until(() => /Three/.test(read('list.txt')), 8000, 50)
  await sleep(300)
  ok(await p.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))), 'saved, it doesn\'t')

  // ---------- The desktop app's window asked to close ----------
  const app = await open({ before: (ctx) => ctx.addInitScript(() => { window.bridgeApp = { desktop: true, platform: 'darwin', fullScreen: async () => false, popOut: async () => true, focusPopout: async () => true, focusMain: async () => true } }) })
  await app.page('app.html')
  await app.code.fill(page1('Typed, then Quit'))
  const stopped = await app.p.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
  const stayed = await until(async () => { const x = await app.p.locator('.sd-note-bar').innerText().catch(() => ''); return /stayed open/.test(x) ? x : null }, 8000, 100)
  ok(stopped && /They're saved: close or quit again/.test(stayed || '') && /then Quit/.test(read('app.html')), 'the app quit or closed with unsaved changes: they\'re saved, and it says why it stayed', { stopped, stayed, disk: read('app.html') })
  ok(await app.p.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))), 'and the next time it goes')
  await app.ctx.close()

  // ---------- On a phone ----------
  const ph = await open({ phone: true, store: { 'cc-mtab': 'studio' } })
  await ph.page('phone.html').catch(() => {})
  if (!(await ph.code.count())) await ph.p.locator('.sd-page-ed [role=tab]', { hasText: 'Code' }).click()
  await ph.code.fill(page1('Typed on the phone'))
  await ph.p.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) })
  ok(!!(await until(() => drafts().includes('phone.html'), 1500, 50)), 'on a phone, the app put away with unsaved changes: kept at once', drafts())
  await ph.ctx.close()
  for (const [width, mode] of [[390, 'light'], [320, 'dark']]) {
    const again = await open({ phone: true, mode, store: { 'cc-mtab': 'studio' } })
    await again.p.setViewportSize({ width, height: 844 })
    await again.file('phone.html')
    ok(await again.bar.waitFor({ timeout: 15000 }).then(() => true, () => false) && /weren't saved/.test(await again.bar.innerText()), `opened again at ${width} px: said to be back`, await again.bar.innerText().catch(() => ''))
    const f = await phoneFaults(again.p, '.sd-back')
    ok(!Object.keys(f).length, `the bar fits a ${width} px phone, its buttons whole 40 px targets`, f)
    const tops = await again.p.locator('.sd-back .btn').evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().top)))
    ok(tops.length === 2 && tops[0] === tops[1], `${width} px: Save and Show the saved file side by side, under the words`, tops)
    await shot(again.p, `${tag}studio-unsaved-phone-${width}-${mode}`)
    await again.ctx.close()
  }
} catch (err) {
  ok(false, `crashed: ${err.stack}`)
  console.log(kit.log().slice(-2000))
} finally {
  for (const c of contexts) await c.close().catch(() => {})
  kit.stop()
  await b.close().catch(() => {})
}
process.exit(done().fail ? 1 : 0)
