// Bridge AI's tools in the app, in the browser named by BRIDGE_TEST_BROWSER, on real files, with the
// Mac's helper stood in for (stand-ins/bridgetools.cjs) so every tool shows on any computer.
//   The launcher: the sidebar's one Tools row (and the collapsed sidebar's icon); the Tools page, every
//   tool and every job for Chief of Staff as an icon in its group (the jobs marked with its helm), a
//   search, files dropped on it (the tools that don't take them go pale), a tool's form from a tile;
//   ⌘K with files picked in Studio (the tools for them first, before anything's typed; Enter runs one
//   that asks nothing at once), and typed (any tool or job by its name).
//   The doors: a right-click on files in Studio (several picked: "Tools for 2 PDFs"), and on a folder
//   (Chief of Staff's jobs for it); an agent's Files; Studio's Tools button on an open file; a file
//   dropped on the window; Chief of Staff's message box, where a file attached and a tool's name runs
//   it with no model; a job picked, opening Chief of Staff with it started or ready to finish.
//   The one form: its files (in order, add more from the same folder), its options, Run; how far
//   it's got; what it made (Open, its folder, Download) or why not (a wrong password), and Back.
//   Your Features' Tools card, turned off and on: no row, no tools in ⌘K, the page says how to turn
//   it on. On a phone, 390 px wide: More › Tools, nothing wider than the screen, each icon a target
//   big enough, a tool's form from a tile with a file from the phone.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, shot as shotNow, TEST } from '../lib/harness.mjs'
import { textPdf, ballPng, wordDoc } from '../lib/toolfiles.mjs'

const { ok, skip, done } = checks('tools-ui')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const kit = await startKit('tools-ui', {
  env: ({ bin }) => {
    const h = path.join(bin, 'bridgetools')
    fs.writeFileSync(h, `#!/bin/sh\nexec "${process.execPath}" "${path.join(TEST, 'stand-ins', 'bridgetools.cjs')}" "$@"\n`, { mode: 0o755 })
    return { BRIDGE_TOOLS_HELPER: h, BRIDGE_TOOLS_BATTERY: '1' }
  },
})
// Claude Code stood in for: Chief of Staff, and an agent whose Files are opened.
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
// A screenshot once what's opening has finished fading in (a spinner's endless turning aside).
const shot = async (p, name) => {
  await p.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.effect?.getComputedTiming?.().iterations !== Infinity).map((x) => x.finished.catch(() => {})))).catch(() => {})
  return shotNow(p, name)
}
const docs = path.join(kit.home, 'Documents')
fs.mkdirSync(path.join(docs, 'Receipts'), { recursive: true })
const D = (...p) => path.join(docs, ...p)
const downloads = path.join(kit.home, 'Downloads')
// Studio's home at a folder of your home folder (as Back and Forward opens it).
const studioAt = (p, rel) => p.evaluate((w) => { localStorage.setItem('cc-fx-where:here', JSON.stringify(w)); window.dispatchEvent(new CustomEvent('bridge-open-studio', { detail: {} })); window.dispatchEvent(new CustomEvent('bridge-studio-show', { detail: { where: w } })) }, { machine: null, root: 'home', path: rel })
const row = (p, name) => p.locator(`.fx-row[data-name="${name}"]`).first()
const card = (p, name) => p.locator('.tl-card', { hasText: name }).last()
// A file dropped on what's at sel ('no DataTransfer': this browser can't make one in a test).
const drop = (p, sel, files) => p.evaluate(async ({ sel, files }) => {
  let dt
  try { dt = new DataTransfer(); for (const f of files) dt.items.add(new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: f.type })) } catch { return 'no DataTransfer' }
  const at = document.querySelector(sel) || document.body
  at.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }))
  await new Promise((r) => setTimeout(r, 60))
  const sign = !!document.querySelector('.tl-over')
  at.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  return sign
}, { sel, files: files.map((f) => ({ name: path.basename(f), type: f.endsWith('.pdf') ? 'application/pdf' : 'image/png', data: fs.readFileSync(f).toString('base64') })) })

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog') // (it looks again for Claude Code, stood in for now)
  await textPdf(D('Board deck.pdf'), [['Board deck page one'], ['Board deck page two'], ['Board deck page three']])
  await textPdf(D('Appendix.pdf'), [['Appendix page one'], ['Appendix page two']])
  await ballPng(D('Ball.png'))
  await wordDoc(D('Report.docx'))

  const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
  await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })

  await part('the Tools page', async () => {
    const navs = (await p.locator('.rail-nav .rail-nav-btn').allInnerTexts()).map((x) => x.trim())
    ok(navs.filter((x) => x === 'Tools').length === 1 && navs.indexOf('Tools') === navs.indexOf('Studio') + 1, 'one Tools row in the sidebar, under Studio', navs)
    await p.locator('.rail-nav-btn', { hasText: 'Tools' }).click()
    await p.waitForSelector('.tl-page .tl-tile', { timeout: 15000 })
    const groups = await p.locator('.tl-group-name').allInnerTexts()
    const mine = { darwin: 'THIS MAC', win32: 'THIS PC', linux: 'THIS COMPUTER' }[(await kit.api('/config')).platform]
    ok(groups.map((g) => g.split(' · ')[0].toUpperCase()).join('|') === ['PDF', 'PICTURES', 'TEXT', 'AUDIO & VIDEO', 'FILES', mine, 'DEVELOPER'].join('|'), 'the groups, the computer\'s named for it (This Mac, This PC, This Computer)', groups)
    const tools = await p.locator('.tl-tile[data-tool]').count()
    const jobs = await p.locator('.tl-tile[data-ask]').count()
    const helms = await p.locator('.tl-tile[data-ask] .tl-helm').count()
    ok(tools >= 23 && jobs === 24 && helms === jobs && (await p.locator('.tl-tile[data-tool] .tl-helm').count()) === 0, 'every tool as an icon, and the 24 jobs Chief of Staff does, each marked with its helm', { tools, jobs, helms })
    ok(await p.locator('.tl-tile[data-tool="pdf-merge"]').getAttribute('title') === 'Join PDFs into one, in the order you pick.' && (await p.locator('.tl-tile[data-tool="pdf-merge"] .tl-name').innerText()) === 'Merge PDFs', 'each with its name under it, and what it does on hover')
    await shot(p, `${tag}tools-page`)
    await p.locator('.tl-search input').fill('json')
    const found = await p.locator('.tl-tile .tl-name').allInnerTexts()
    ok(found.join() === 'Format JSON,CSV ↔ JSON', 'typed: only what matches, a job by MacToolbox\'s name for it too', found)
    await p.locator('.tl-search input').fill('')
    // Files dropped on the page: what doesn't take them goes pale.
    const dropped = await drop(p, '.tl-page', [D('Appendix.pdf')])
    if (dropped === 'no DataTransfer') skip('files dropped on the Tools page', 'this browser can\'t make a drop in a test')
    else {
      await p.waitForSelector('.tl-for', { timeout: 5000 })
      ok(/For Appendix\.pdf: pick a tool/.test(await p.locator('.tl-for').innerText()) && await p.locator('.tl-tile[data-tool="img-resize"]').isDisabled() && !(await p.locator('.tl-tile[data-tool="pdf-rotate"]').isDisabled()) && await p.locator('.tl-tile.pale').count() > 10, 'a PDF dropped on it: the tools that take it, the rest pale', await p.locator('.tl-for').innerText())
      await p.locator('.tl-tile[data-tool="pdf-rotate"]').click()
      const dlg = p.locator('.tl-dialog[data-tool="pdf-rotate"]')
      await dlg.waitFor({ timeout: 5000 })
      ok(/Appendix\.pdf/.test(await dlg.locator('.tl-file-list').innerText()) && /New files go in Downloads on the computer/.test(await dlg.innerText()), 'its form, with the file, and where what\'s made goes (a file from this device: Downloads)')
      await dlg.locator('.btn.primary').click()
      await dlg.locator('.tl-out', { hasText: 'Appendix (rotated).pdf' }).waitFor({ timeout: 15000 })
      ok(fs.existsSync(path.join(downloads, 'Appendix (rotated).pdf')) && /~\/Downloads/.test(await dlg.locator('.tl-out').innerText()), 'Run: made in Downloads, said where', await dlg.innerText())
      await dlg.locator('.btn.primary', { hasText: 'Done' }).click()
      await p.locator('.tl-for button').click()
    }
  })

  await part('a job for Chief of Staff', async () => {
    await p.locator('.rail-nav-btn', { hasText: 'Tools' }).click()
    const sent = p.waitForRequest((r) => /\/api\/agents\/[^/]+\/prompt$/.test(r.url()) && /UUIDs/.test(r.postData() || ''), { timeout: 30000 }).catch(() => null)
    await p.locator('.tl-tile[data-ask="uuid"]').click()
    const req = await sent
    ok(!!req && JSON.parse(req.postData()).text === 'Give me five new random UUIDs.', 'one that needs nothing: Chief of Staff starts on it at once (started first when it isn\'t running)', req?.postData())
    await p.waitForSelector('.console', { timeout: 20000 })
    await p.locator('.rail-nav-btn', { hasText: 'Tools' }).click()
    await p.locator('.tl-tile[data-ask="case"]').click()
    const box = p.locator('.composer textarea').first()
    const draft = await until(async () => { const v = await box.inputValue(); return /^Change this text to \{\{Title Case, UPPERCASE, lowercase or camelCase\}\}:/.test(v) && v }, 15000)
    ok(!!draft, 'one that needs your words: its message ready in Chief of Staff\'s box, the blanks to fill', await box.inputValue().catch(() => ''))
    await box.fill('')
  })

  await part('⌘K, with files picked in Studio', async () => {
    await studioAt(p, 'Documents')
    await row(p, 'Appendix.pdf').waitFor({ timeout: 20000 })
    await row(p, 'Appendix.pdf').click()
    await row(p, 'Board deck.pdf').click({ modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] })
    ok(/2 picked/.test(await p.locator('.fx-status, .fx-foot, .fx-main').last().innerText().catch(() => '')) || await p.locator('.fx-row.on').count() === 2, 'two picked, as Finder picks them')
    // (The pointer left where it clicked: the list coming up under it, Safari says it moved.)
    const bb = await row(p, 'Board deck.pdf').boundingBox()
    await p.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k')
    await p.waitForSelector('.palette')
    await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2)
    await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2)
    ok(/^Merge PDFs/.test(await p.locator('.pal-item.on').innerText()), 'the list coming up under a pointer that hasn\'t moved: Enter is still the first one', await p.locator('.pal-item.on').innerText())
    const first = await p.locator('.pal-group').first().innerText()
    const items = await p.locator('.pal-item').allInnerTexts()
    ok(/Tools for 2 PDFs/i.test(first) && /^Merge PDFs/.test(items[0]) && /2 PDFs/.test(items[0]), 'nothing typed: the tools for them first', { first, items: items.slice(0, 4) })
    await shot(p, `${tag}tools-palette-picked`)
    await p.keyboard.press('Enter')
    const c = card(p, 'Merge PDFs')
    await c.locator('.tl-out', { hasText: 'Appendix (merged).pdf' }).waitFor({ timeout: 15000 })
    ok(fs.existsSync(D('Appendix (merged).pdf')), 'Enter: one that asks nothing runs at once (its name said, no model), in the corner, beside them', await c.innerText())
    ok(!!(await until(() => row(p, 'Appendix (merged).pdf').isVisible(), 8000)), 'and the folder shows what it made')
    await p.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k')
    await p.locator('.pal-input input').fill('compress')
    await sleep(300)
    const typed = await p.locator('.pal-item').allInnerTexts()
    const groups = await p.locator('.pal-group').allInnerTexts()
    ok(typed.some((x) => /^Compress PDF/.test(x)) && typed.some((x) => /^Compress Pictures/.test(x)) && typed.some((x) => /^Zip & Unzip/.test(x)) && groups.some((g) => /Ask Chief of Staff/i.test(g)), 'typed: any tool, and the jobs for Chief of Staff, by what they\'re called', { typed, groups })
    await shot(p, `${tag}tools-palette-typed`)
    await p.locator('.pal-input input').fill('battery')
    ok(/^Battery Health/.test(await p.locator('.pal-item').first().innerText()), 'a job by its name (Battery Health, on a computer with a battery)')
    await p.keyboard.press('Escape')
  })

  await part('right-click in Studio', async () => {
    await row(p, 'Board deck.pdf').click({ button: 'right' })
    const menu = p.locator('.ctx-menu')
    await menu.waitFor({ timeout: 5000 })
    const items = await menu.locator('button, .ctx-section').allInnerTexts()
    ok(items.includes('Tools for 2 PDFs') && items.includes('Merge PDFs') && items.includes('Compress PDF') && items.includes('Add Password…') && items.includes('All tools…'), 'a right-click on one of two picked: Tools for 2 PDFs, the few first (… for one that asks), then all of them', items)
    await shot(p, `${tag}tools-right-click`)
    await menu.locator('button', { hasText: 'Add Password…' }).click()
    const dlg = p.locator('.tl-dialog[data-tool="pdf-protect"]')
    await dlg.waitFor({ timeout: 5000 })
    ok((await dlg.locator('.tl-file-name').allInnerTexts()).join() === 'Appendix.pdf,Board deck.pdf' && /beside the originals, never over them/.test(await dlg.innerText()), 'its form: both files, and where what\'s made goes')
    const pw = dlg.locator('input[type=password]')
    await pw.nth(0).fill('tr0ub4dor')
    await pw.nth(1).fill('tr0ub4dX')
    ok(await dlg.locator('.btn.primary').isDisabled() && /aren't the same/.test(await dlg.locator('.btn.primary').getAttribute('title')), 'two passwords not the same: Run waits, saying why')
    await pw.nth(1).fill('tr0ub4dor')
    await shot(p, `${tag}tools-dialog`)
    await dlg.locator('.btn.primary').click()
    await dlg.locator('.tl-out').nth(1).waitFor({ timeout: 15000 })
    const outs = await dlg.locator('.tl-out b').allInnerTexts()
    ok(outs.join() === 'Appendix (password).pdf,Board deck (password).pdf' && await dlg.locator('.tl-out button', { hasText: 'Open' }).count() === 2 && /Bridge AI doesn't keep it/.test(await dlg.innerText()), 'Run: what it made, each to open, show in its folder or download', outs)
    const dl = p.waitForEvent('download', { timeout: 10000 }).catch(() => null)
    await dlg.locator('.tl-out').first().locator('button[aria-label^="Download"]').click()
    ok((await dl)?.suggestedFilename() === 'Appendix (password).pdf', 'Download: the file comes to this device')
    await shot(p, `${tag}tools-dialog-done`)
    await dlg.locator('.btn.primary', { hasText: 'Done' }).click()
    // Why not: a wrong password.
    await row(p, 'Appendix (password).pdf').waitFor({ timeout: 8000 })
    await row(p, 'Appendix (password).pdf').click()
    await row(p, 'Appendix (password).pdf').click({ button: 'right' })
    // (Remove Password isn't one of the few first: All tools…, typed, Enter.)
    await p.locator('.ctx-menu button', { hasText: 'All tools…' }).click()
    await p.locator('.tl-picker input').fill('remove pass')
    await p.keyboard.press('Enter')
    const un = p.locator('.tl-dialog[data-tool="pdf-unlock"]')
    await un.locator('input[type=password]').fill('wrong one')
    await un.locator('.btn.primary').click()
    await un.locator('.tl-job.failed').waitFor({ timeout: 10000 })
    ok(/That isn't its password\./.test(await un.innerText()) && /password it opens with/.test(await un.innerText()), 'why not, and what would fix it', await un.innerText())
    await un.locator('button', { hasText: 'Back' }).click()
    ok(await un.locator('input[type=password]').isVisible(), 'Back: its form again, to try another')
    await un.locator('button[aria-label="Close"]').click()
    // A folder: Chief of Staff's jobs for it.
    await p.locator('.fx-row[data-name="Receipts"]').click({ button: 'right' })
    const fm = await p.locator('.ctx-menu').innerText()
    ok(/Tools for Receipts/.test(fm) && /Rename Many Files…/.test(fm) && /Find Duplicates…/.test(fm), 'a folder: the jobs Chief of Staff does with one', fm)
    await p.keyboard.press('Escape')
    await p.locator('.ctx-menu').waitFor({ state: 'detached', timeout: 3000 }).catch(() => p.locator('.fx-path').first().click())
  })

  await part('Studio\'s Tools button, on an open file', async () => {
    await row(p, 'Report.docx').dblclick()
    const btn = p.locator('.sd-tools-btn')
    await btn.waitFor({ timeout: 15000 })
    await btn.click()
    const picker = p.locator('.tl-picker')
    await picker.waitFor({ timeout: 5000 })
    const items = await picker.locator('.pal-item b').allInnerTexts()
    ok(items.includes('Translate') && items.includes('Read Aloud') && items.includes('Count Words') && items.at(-1) === 'Ask Chief of Staff…', 'the tools for it (a Word document: Translate, Read Aloud), Chief of Staff\'s jobs for it, and anything else asked', items)
    await p.keyboard.press('Escape')
  })

  await part('an agent\'s Files', async () => {
    const ag = await kit.api('/agents/launch', { kind: 'claude', cwd: docs, label: 'docs', newSpace: 'Work', prompt: 'idle' })
    await until(async () => (await kit.api('/fleet')).agents.some((a) => a.paneId === ag.paneId), 20000)
    for (let i = 0; i < 15 && !(await p.locator('.files-view .tree-row', { hasText: 'Ball.png' }).isVisible().catch(() => false)); i++) {
      await p.evaluate((id) => { window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })); window.dispatchEvent(new CustomEvent('cc-set-view', { detail: { paneId: id, view: 'files' } })) }, ag.paneId)
      await sleep(700)
    }
    await p.locator('.files-view .tree-row', { hasText: 'Ball.png' }).first().click({ button: 'right' })
    const items = await p.locator('.ctx-menu').innerText()
    ok(/Tools for Ball\.png/.test(items) && /Convert Pictures/.test(items) && /All tools…/.test(items), 'a right-click there: the tools for it', items)
    await p.locator('.ctx-menu button', { hasText: 'Convert Pictures' }).click()
    await card(p, 'Convert Pictures').locator('.tl-out').waitFor({ timeout: 15000 })
    ok(fs.existsSync(D('Ball.jpg')), 'one that asks nothing runs at once, the new file beside it')
  })

  await part('a file dropped on the window', async () => {
    await p.locator('.rail-nav-btn', { hasText: 'Studio' }).click()
    const r = await drop(p, '.sd-home .pane-head, .app', [D('Ball.png')])
    if (r === 'no DataTransfer') return skip('a file dropped on the window', 'this browser can\'t make a drop in a test')
    ok(r === true, 'a picture over the window: Drop for tools')
    const picker = p.locator('.tl-picker')
    await picker.waitFor({ timeout: 5000 })
    ok(/Tools for Ball\.png/.test(await picker.locator('input').getAttribute('placeholder')), 'dropped: the tools for it')
    await picker.locator('input').fill('location')
    await p.keyboard.press('Enter')
    await card(p, 'Remove Location & Details').locator('.tl-out').waitFor({ timeout: 15000 })
    ok(fs.existsSync(path.join(downloads, 'Ball (details removed).png')), 'picked: one that asks nothing runs at once, made in Downloads')
  })

  await part('Chief of Staff\'s message box', async () => {
    const sent = []
    p.on('request', (r) => { if (/\/api\/agents\/[^/]+\/(prompt|queue|steer)$/.test(r.url())) sent.push(r.postData()) })
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'chief', view: 'chat' } })))
    const box = p.locator('.composer textarea').first()
    await box.waitFor({ timeout: 15000 })
    await p.locator('.composer input[type=file]').first().setInputFiles(D('Board deck.pdf'))
    await p.locator('.composer .attach-chip').first().waitFor({ timeout: 10000 })
    await box.fill('rotate it')
    await box.press('Enter')
    await card(p, 'Rotate Pages').locator('.tl-out').waitFor({ timeout: 15000 })
    ok(fs.existsSync(path.join(downloads, 'Board deck (rotated).pdf')) && !sent.some((x) => /rotate it/.test(x || '')) && (await box.inputValue()) === '' && !(await p.locator('.composer .attach-chip').count()), 'a file attached and a tool\'s name: it runs at once, with no model; nothing goes to Chief of Staff', sent)
    await p.locator('.composer input[type=file]').first().setInputFiles(D('Board deck.pdf'))
    await p.locator('.composer .attach-chip').first().waitFor({ timeout: 10000 })
    await box.fill('rotate it and tell me what changed')
    await box.press('Enter')
    ok(!!(await until(() => sent.some((x) => /rotate it and tell me what changed/.test(x || '')), 8000)), 'anything more than a tool\'s name goes to Chief of Staff as it is', sent)
  })

  await part('Your Features', async () => {
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'features' } })))
    const c = p.locator('.ft-card[data-feature="tools"]')
    await c.waitFor({ timeout: 10000 })
    const line = await until(async () => { const x = await c.locator('.ft-status').innerText(); return /\d+ tools, 24 Chief of Staff jobs/.test(x) && x }, 8000)
    ok(!!line && await c.locator('input[role="switch"]').isChecked(), 'a card for Tools: on, with how many it has here', await c.innerText())
    await c.locator('input[role="switch"]').uncheck()
    ok(!!(await until(async () => (await kit.api('/config')).features.tools === false, 5000)), 'its switch turns Tools off, saved')
    await p.keyboard.press('Escape')
    await p.locator('.modal.settings').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
    ok(!!(await until(async () => !(await p.locator('.rail-nav-btn', { hasText: 'Tools' }).count()), 8000)), 'off: no Tools row')
    await p.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k')
    await p.locator('.pal-input input').fill('merge')
    await sleep(300)
    ok(!(await p.locator('.pal-item', { hasText: 'Merge PDFs' }).count()), 'and no tools in ⌘K')
    await p.keyboard.press('Escape')
    await kit.api('/settings', { tools: { on: true } }, 'PATCH')
    ok(!!(await until(() => p.locator('.rail-nav-btn', { hasText: 'Tools' }).isVisible(), 10000)), 'on again: the row is back')
  })
  ok(!errors.length, 'no page errors', errors)
  await ctx.close()

  await part('dark', async () => {
    const d = await page(b, kit.url, { mode: 'dark', theme: 'sky' })
    await d.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await d.p.locator('.rail-nav-btn', { hasText: 'Tools' }).click()
    await d.p.waitForSelector('.tl-page .tl-tile', { timeout: 15000 })
    await shot(d.p, `${tag}tools-page-dark`)
    const bg = await d.p.locator('.tl-page').evaluate((e) => getComputedStyle(e).backgroundColor)
    ok(!/255, 255, 255/.test(bg), 'in dark mode, dark', bg)
    await d.ctx.close()
  })

  await part('on a phone', async () => {
    const ph = await page(b, kit.url, { phone: true, mode: 'light' })
    await ph.p.locator('.tabbar button', { hasText: 'More' }).click({ timeout: 20000 })
    await ph.p.locator('.m-more-row[data-id="tools"]').click({ timeout: 10000 })
    await ph.p.waitForSelector('.tl-page .tl-tile', { timeout: 15000 })
    const wide = await ph.p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    const small = await ph.p.locator('.tl-tile').evaluateAll((l) => l.filter((e) => { const r = e.getBoundingClientRect(); return r.width < 40 || r.height < 40 }).length)
    ok(!wide && small === 0, 'More › Tools: nothing wider than the screen, each icon a target big enough', { wide, small })
    await shot(ph.p, `${tag}tools-phone`)
    await ph.p.locator('.tl-tile[data-tool="img-convert"]').tap()
    const dlg = ph.p.locator('.tl-dialog[data-tool="img-convert"]')
    await dlg.waitFor({ timeout: 5000 })
    const chooser = ph.p.waitForEvent('filechooser', { timeout: 5000 })
    await dlg.locator('button', { hasText: 'Choose files…' }).tap()
    await (await chooser).setFiles(D('Ball.png'))
    await dlg.locator('select').selectOption('webp')
    await dlg.locator('.btn.primary').tap()
    await dlg.locator('.tl-out').waitFor({ timeout: 15000 })
    ok(/Ball\.webp/.test(await dlg.innerText()) && fs.existsSync(path.join(downloads, 'Ball.webp')), 'a tool\'s form from a tile, with a file from the phone, run', await dlg.innerText())
    await shot(ph.p, `${tag}tools-phone-done`)
    ok(!ph.errors.length, 'no page errors on the phone', ph.errors)
    await ph.ctx.close()
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
