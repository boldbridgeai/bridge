// Bridge AI's tools in the app, in the browser named by BRIDGE_TEST_BROWSER, on real files, with the
// Mac's helper stood in for (stand-ins/bridgetools.cjs) so every tool shows on any computer.
//   The launcher: the sidebar's one Tools row (and the collapsed sidebar's icon); the Tools page, every
//   tool and every job for Chief of Staff as an icon in its group (the jobs marked with its helm), a
//   search, files dropped on it (the tools that don't take them go pale), a tool's form from a tile;
//   a local tool worked out as you type (Format JSON, Change Case, Hash a File, Compare Two Texts,
//   Test a Regex, Inspect Characters, Make a QR Code…), and on a file, beside it, never over it;
//   a job's form (Rename Many Files: the folder, chosen from the ones there, how to name them; its
//   button sends the finished words), one that needs nothing sent at once; Esc closes a form;
//   ⌘K with files picked in Studio (the tools for them first, before anything's typed; Enter runs one
//   that asks nothing at once), and typed (any tool or job by its name).
//   The doors: a right-click on files in Studio (several picked: "Tools for 2 PDFs"), and on a folder
//   (Chief of Staff's jobs for it); an agent's Files; Studio's Tools button on an open file; a file
//   dropped on the window; Chief of Staff's message box, where a file attached and a tool's name runs
//   it with no model; a job picked, opening Chief of Staff with it started or ready to finish.
//   The one form: its files (in order, add more from the same folder), its options, Run; how far
//   it's got; what it made (Open, its folder, Download) or why not (a wrong password), and Back.
//   Tools' switch in Settings › You, turned off and on: no row, no tools in ⌘K, the page says how to turn
//   it on. On a phone, 390 px wide: its Tools tab, nothing wider than the screen, each icon a target
//   big enough, a tool's form from a tile with a file from the phone.
//   Every count of tools the same (src/tools.js offered, no server too): Home's Tools tile, small
//   and bigger, Home's Tools view, and the Tools page's All and each category.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startModel, checks, until, sleep, browser, page, shot as shotNow, TEST, tapPlace } from '../lib/harness.mjs'
import { textPdf, ballPng, wordDoc } from '../lib/toolfiles.mjs'

const { ok, skip, done } = checks('tools-ui')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }

// ---------- what every count of tools counts (no server) ----------
{
  const { offered, TOOLS, ASKS, GROUPS } = await import('../../src/tools.js')
  ok(typeof offered === 'function', 'one list of what the Tools page offers here (src/tools.js offered)')
  const cat = { tools: TOOLS.filter((x) => !x.within), asks: ASKS, groups: GROUPS }
  if (typeof offered === 'function') {
    const all = offered(cat)
    ok(all.length === cat.tools.length + ASKS.length && ['screenshot', 'transcribe', 'text-capture'].every((id) => all.some((r) => r.x.id === id)) && all.filter((r) => r.kind === 'ask').length === ASKS.length && all.findIndex((r) => r.kind === 'ask') === cat.tools.length,
      'what the Tools page offers here, which every count of tools counts: each tool the computer has (Screenshot Studio and Transcribe, which open places of their own, too), then the jobs Chief of Staff does', all.length)
    const afar = offered(cat, { here: false })
    ok(afar.length === all.length - 1 && !afar.some((r) => r.x.id === 'text-capture'), 'away from the computer: not what needs someone at it (Capture Text)', afar.length)
    const scan = { id: 'scan', group: 'pdf', name: 'Scan Paper' }
    const mine = [scan, TOOLS.find((x) => x.id === 'pdf-merge')]
    const phone = offered(cat, { mine, here: false })
    ok(phone.length === afar.length + 1 && phone[0].where === 'phone' && phone.filter((r) => r.x.id === 'pdf-merge').length === 1 && phone.find((r) => r.x.id === 'pdf-merge').where === 'phone', 'on a phone: its own tools first, and the computer\'s same tool not counted again', phone.length)
    const none = offered(null, { mine, away: TOOLS.filter((x) => ['pdf-merge', 'transcribe'].includes(x.id)) })
    ok(none.map((r) => `${r.kind}:${r.x.id}`).join() === 'tool:scan,tool:pdf-merge,away:transcribe', 'with no computer: the phone\'s own, then what needs a computer', none.map((r) => r.x.id))
    ok(offered({ ...cat, tools: [...cat.tools, { id: 'odd', group: 'nowhere' }] }).length === all.length && offered(null).length === 0, 'one in no group the page shows isn\'t counted; nothing in yet, nothing counted')
  }
}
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
  fs.writeFileSync(D('data.json'), '{"b":[1,2],"id":12345678901234567890}')

  const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
  await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })

  await part('the Tools page', async () => {
    const navs = (await p.locator('.rail-nav .rail-nav-btn').allInnerTexts()).map((x) => x.trim())
    ok(navs.filter((x) => x === 'Tools').length === 1 && navs.indexOf('Tools') === navs.indexOf('Studio') + 1, 'one Tools row in the sidebar, under Studio', navs)
    await p.locator('.rail-nav-btn', { hasText: 'Tools' }).click()
    await p.waitForSelector('.tl-page .tl-tile', { timeout: 15000 })
    const groups = await p.locator('.tl-group-name').allInnerTexts()
    ok(groups.map((g) => g.split(' · ')[0].toUpperCase()).join('|') === ['PDF', 'PICTURES', 'TEXT', 'AUDIO & VIDEO', 'FILES', 'THIS COMPUTER', 'DEVELOPER', 'CALCULATE', 'SECURITY'].join('|'), 'the groups, the computer\'s "This Computer" on every one, Calculate, and Security (Password Generator)', groups)
    const tools = await p.locator('.tl-tile[data-tool]').count()
    const jobs = await p.locator('.tl-tile[data-ask]').count()
    const helms = await p.locator('.tl-tile[data-ask] .tl-helm').count()
    ok(tools >= 41 && jobs === 7 && helms === jobs && (await p.locator('.tl-tile[data-tool] .tl-helm').count()) === 0, 'every tool as an icon (the local ones and the screens too), and the 7 jobs Chief of Staff does, each marked with its helm', { tools, jobs, helms })
    ok(await p.locator('.tl-tile[data-tool="pdf-merge"]').getAttribute('title') === 'Join PDFs into one, in the order you pick.' && (await p.locator('.tl-tile[data-tool="pdf-merge"] .tl-name').innerText()) === 'Merge PDFs', 'each with its name under it, and what it does on hover')
    const cats = await p.locator('.tl-cats .tl-cat').evaluateAll((l) => l.map((e) => ({ cat: e.dataset.cat, sel: e.getAttribute('aria-selected'), n: Number(e.querySelector('.tl-cat-n')?.textContent) })))
    ok(cats.map((c) => c.cat).join() === 'all,pdf,pictures,text,media,files,computer,dev,calc,security' && cats[0].sel === 'true' && cats[0].n === tools + jobs && cats.slice(1).reduce((s, c) => s + c.n, 0) === tools + jobs, 'top category bar shows All plus all 9 categories with counts', cats)
    const icos = await p.locator('.tl-tile .tl-ico').evaluateAll((l) => l.map((e) => ({ c: e.dataset.c, bg: getComputedStyle(e).backgroundImage })))
    ok(icos.length === tools + jobs && icos.every((x) => !!x.c && /gradient\(/i.test(x.bg)), 'every tool and job icon renders as a colored gradient squircle', icos.slice(0, 4))
    await shot(p, `${tag}tools-page`)
    await p.locator('.tl-cats .tl-cat[data-cat="pdf"]').click()
    const pdfGroups = await p.locator('.tl-group').evaluateAll((l) => l.map((e) => e.dataset.group))
    const pdfCount = await p.locator('.tl-tile[data-tool]').count()
    ok(pdfGroups.join() === 'pdf' && pdfCount >= 10 && await p.locator('.tl-tile[data-tool="pdf-merge"]').isVisible() && await p.locator('.tl-cats .tl-cat[data-cat="pdf"]').getAttribute('aria-selected') === 'true', 'clicking PDF category pill filters to only PDF tools', { pdfGroups, pdfCount })
    await p.locator('.tl-cats .tl-cat[data-cat="all"]').click()
    ok((await p.locator('.tl-group').count()) === 9 && await p.locator('.tl-cats .tl-cat[data-cat="all"]').getAttribute('aria-selected') === 'true', 'clicking All restores all 9 categories')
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

  await part('a local tool, worked out as you type', async () => {
    const open = async (id) => { await p.locator('.rail-nav-btn', { hasText: 'Tools' }).click(); await p.locator(`.tl-tile[data-tool="${id}"]`).click(); const d = p.locator(`.tl-dialog[data-tool="${id}"]`); await d.waitFor({ timeout: 5000 }); return d }
    const box = (d, n = 0) => d.locator('textarea').nth(n)
    // Format JSON: a long number exact; where it isn't valid, said, the place marked.
    let d = await open('json')
    ok(await d.evaluate((e) => e.contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA'), 'its text box is ready to type in as it opens')
    await box(d).fill('{"id":12345678901234567890,"tags":["ü","😀"]}')
    await d.locator('.tl-out-pre').waitFor({ timeout: 5000 })
    ok((await d.locator('.tl-out-pre').innerText()) === '{\n  "id": 12345678901234567890,\n  "tags": [\n    "ü",\n    "😀"\n  ]\n}' && /Valid JSON: an object with 2 names/.test(await d.innerText()) && !/helm/.test(await d.innerHTML()), 'Format JSON: laid out, the long number exact, said valid; no model, no Chief of Staff', await d.locator('.tl-out-pre').innerText())
    await d.locator('.tl-seg button', { hasText: 'On one line' }).click()
    ok(!!(await until(async () => (await d.locator('.tl-out-pre').innerText()) === '{"id":12345678901234567890,"tags":["ü","😀"]}', 3000)), 'a choice as buttons: on one line at once')
    await box(d).fill('{\n  "a": 1,\n  "b": [1, 2,],\n}')
    await d.locator('.tl-error').waitFor({ timeout: 5000 })
    ok(/at line 3, column 13/.test(await d.locator('.tl-error').innerText()) && /comma before the \]/.test(await d.locator('.tl-error').innerText()) && /\^/.test(await d.locator('.tl-where-pre').innerText()), 'not valid: where and what, the place marked', await d.locator('.tl-error').innerText())
    await shot(p, `${tag}tools-local-json`)
    await box(d).fill('')
    ok(!!(await until(async () => !(await d.locator('.tl-result').count()), 3000)), 'nothing pasted: nothing shown, no error')
    await p.keyboard.press('Escape')
    ok(!!(await until(async () => !(await p.locator('.tl-dialog').count()), 3000)), 'Esc closes it')
    // Change Case, other alphabets and emoji.
    d = await open('case')
    await box(d).fill('the NASA iPhone report über straße 😀')
    await d.locator('.tl-seg button', { hasText: 'snake_case' }).click()
    ok(!!(await until(async () => (await d.locator('.tl-out-pre').innerText()) === 'the_nasa_i_phone_report_über_straße', 3000)), 'Change Case: snake_case, accents kept', await d.locator('.tl-out-pre').innerText().catch(() => ''))
    await d.locator('.tl-seg button', { hasText: 'Title Case' }).click()
    ok(!!(await until(async () => (await d.locator('.tl-out-pre').innerText()) === 'The NASA iPhone Report Über Straße 😀', 3000)), 'Title Case, NASA and iPhone kept as they are', await d.locator('.tl-out-pre').innerText().catch(() => ''))
    await p.keyboard.press('Escape')
    // Hash a File, of text, checked against one given.
    d = await open('hash')
    await box(d).fill('abc')
    await d.locator('.tl-rows').waitFor({ timeout: 5000 })
    ok(/ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad/.test(await d.innerText()) && /900150983cd24fb0d6963f7d28e17f72/.test(await d.innerText()), 'Hash a File of some text: SHA-256, SHA-1, MD5')
    await d.locator('#tl-check').fill('A9993E36 4706816A BA3E2571 7850C26C 9CD0D89D')
    ok(/It matches: it's the SHA-1/.test(await d.innerText()), 'a checksum given: which one it matches')
    await p.keyboard.press('Escape')
    // Compare Two Texts.
    d = await open('diff')
    await box(d, 0).fill('one\ntwo\nthree')
    await box(d, 1).fill('one\n2\nthree\nfour')
    await d.locator('.tl-diff').waitFor({ timeout: 5000 })
    // Worked out as you type: the diff can show the first box's text against an empty second for a
    // moment, so wait for the one both boxes make.
    const diffed = await until(async () => /1 line taken out and 2 lines put in/.test(await d.innerText()) && await d.locator('.tl-dl.del').count() === 1 && await d.locator('.tl-dl.ins').count() === 2, 5000)
    ok(!!diffed, 'Compare Two Texts: what was taken out and put in, line by line', await d.locator('.tl-diff').innerText())
    await shot(p, `${tag}tools-local-diff`)
    await p.keyboard.press('Escape')
    // Test a Regex: matched and marked in the page; a pattern that would run for ever, stopped.
    d = await open('regex')
    await d.locator('#tl-pattern').fill('(\\d+)-(\\w+)')
    await box(d).fill('a 12-ab b 3-c')
    await d.locator('.tl-mark').first().waitFor({ timeout: 5000 })
    ok((await d.locator('.tl-mark').allInnerTexts()).join() === '12-ab,3-c' && /2 matches/.test(await d.innerText()), 'Test a Regex: its matches marked in the text, with their groups', await d.locator('.tl-mark').allInnerTexts())
    await d.locator('#tl-pattern').fill('(a+)+$')
    await box(d).fill(`${'a'.repeat(34)}!`)
    const slow = await until(async () => { const x = await d.innerText(); return /took too long|No match/.test(x) && x }, 6000)
    ok(!!slow && await p.evaluate(() => 1 + 1) === 2, 'a pattern that backtracks for ever: stopped and said, the window still answering (or, where the engine gives up by itself, no match)', (slow || '').slice(0, 200))
    await d.locator('#tl-pattern').fill('(')
    ok(!!(await until(async () => /isn't one JavaScript can read/.test(await d.innerText()), 3000)), 'a pattern that isn\'t one: said')
    await p.keyboard.press('Escape')
    // Inspect Characters: the invisible one and the look-alike.
    d = await open('unicode')
    await box(d).fill('pa\u200Bypal pаypal')
    await d.locator('.tl-chars').waitFor({ timeout: 5000 })
    ok(/1 invisible: Zero width space at 3/.test(await d.innerText()) && /two alphabets that look alike: pаypal/.test(await d.innerText()) && await d.locator('.tl-ch.odd').count() === 1, 'Inspect Characters: the zero width space and the Cyrillic а, said', (await d.innerText()).slice(0, 300))
    await p.keyboard.press('Escape')
    // Make a QR Code: a picture, to save.
    d = await open('qr')
    await box(d).fill('https://example.com/hello')
    await d.locator('img.tl-qr').waitFor({ timeout: 10000 })
    ok(/^data:image\/png;base64,/.test(await d.locator('img.tl-qr').getAttribute('src')) && await d.locator('button', { hasText: 'Save' }).count() === 1, 'Make a QR Code: the code, made here, with Save')
    const dl = p.waitForEvent('download', { timeout: 10000 }).catch(() => null)
    await d.locator('button', { hasText: 'Save' }).click()
    ok((await dl)?.suggestedFilename() === 'QR code.png', 'Save: a picture to this device')
    await box(d).fill('x'.repeat(5000))
    ok(!!(await until(async () => /too long for a QR code/.test(await d.innerText()), 5000)), 'too long for one: said')
    await p.keyboard.press('Escape')
    // Convert a Timestamp, New UUIDs, Placeholder Text, Base64, CSV ↔ JSON, Clean Links, Count Words.
    d = await open('timestamp')
    await d.locator('input').first().fill('1796203800')
    ok(!!(await until(async () => /Read as a Unix timestamp in seconds/.test(await d.innerText()) && /2026-12-02 09:30:00 UTC/.test(await d.innerText()), 3000)), 'Convert a Timestamp: seconds, as a date and time')
    await d.locator('input').first().fill('not a date')
    ok(!!(await until(async () => /isn't a timestamp or a date/.test(await d.innerText()), 3000)), 'words that aren\'t one: said, with an example')
    await p.keyboard.press('Escape')
    d = await open('uuid')
    const ids = (await d.locator('.tl-out-pre').innerText()).split('\n')
    await d.locator('button', { hasText: 'New ones' }).click()
    ok(ids.length === 5 && ids.every((x) => /^[0-9a-f-]{36}$/.test(x)) && (await d.locator('.tl-out-pre').innerText()) !== ids.join('\n'), 'New UUIDs: five as it opens, new ones on asking')
    await p.keyboard.press('Escape')
    d = await open('base64')
    await box(d).fill('héllo 😀')
    ok(!!(await until(async () => (await d.locator('.tl-out-pre').innerText()) === 'aMOpbGxvIPCfmIA=', 3000)), 'Base64 of accents and emoji')
    await box(d).fill('aMOpbGxvIPCfmIA=')
    await d.locator('button', { hasText: 'Make it text again' }).click()
    ok(!!(await until(async () => (await d.locator('.tl-out-pre').innerText()) === 'héllo 😀', 3000)), 'pasted Base64: offered as text again, and turned back')
    await p.keyboard.press('Escape')
    d = await open('csv-json')
    await box(d).fill('name,zip\n"Smith, J",02134\n"two\nlines",5')
    ok(!!(await until(async () => /CSV to JSON: 2 rows, 2 columns/.test(await d.innerText()) && /"zip": "02134"/.test(await d.locator('.tl-out-pre').innerText()), 3000)), 'CSV ↔ JSON: a table as JSON, 02134 kept as it is')
    await box(d).fill('a,"b')
    ok(!!(await until(async () => /A quote opened on line 1 isn't closed/.test(await d.innerText()), 3000)), 'a table that isn\'t valid: said')
    await p.keyboard.press('Escape')
    d = await open('links')
    await box(d).fill('See https://example.com/a?utm_source=x&id=7&fbclid=y.')
    ok(!!(await until(async () => (await d.locator('.tl-out-pre').innerText()) === 'See https://example.com/a?id=7.' && /1 link cleaned/.test(await d.innerText()), 3000)), 'Clean Links: the tracking parts out, the rest as it was')
    await p.keyboard.press('Escape')
    d = await open('words')
    await box(d).fill('Hello world. 日本語のテキストです。')
    ok(!!(await until(async () => /Words\s*\d+/.test(await d.locator('.tl-stats').innerText()) && /Sentences\s*2/.test(await d.locator('.tl-stats').innerText()), 3000)), 'Count Words, Japanese too', await d.locator('.tl-stats').innerText().catch(() => ''))
    await p.keyboard.press('Escape')
  })

  await part('a job for Chief of Staff', async () => {
    await p.locator('.rail-nav-btn', { hasText: 'Tools' }).click()
    const sent = p.waitForRequest((r) => /\/api\/agents\/[^/]+\/prompt$/.test(r.url()) && /start when I log in/.test(r.postData() || ''), { timeout: 30000 }).catch(() => null)
    await p.locator('.tl-tile[data-ask="login-items"]').click()
    const req = await sent
    ok(!!req && JSON.parse(req.postData()).text === 'List the apps and background items that start when I log in to this computer, with what each one is. Don\'t change anything.', 'one that needs nothing: Chief of Staff starts on it at once (started first when it isn\'t running)', req?.postData())
    await p.waitForSelector('.console', { timeout: 20000 })
    // One that needs something: its form, the folder from the ones there, how to name them.
    await p.locator('.rail-nav-btn', { hasText: 'Tools' }).click()
    await p.locator('.tl-tile[data-ask="rename"]').click()
    const d = p.locator('.tl-dialog[data-ask="rename"]')
    await d.waitFor({ timeout: 5000 })
    ok(/shows each file's new name, and renames them once you say OK/.test(await d.innerText()) && await d.locator('.btn.primary').isDisabled() && /Folder is needed/.test(await d.locator('.btn.primary').getAttribute('title')), 'its form says what Chief of Staff will do; its button waits for the folder', await d.innerText())
    await d.locator('#tl-folder').fill('~/Documents/')
    await d.locator('.na-dirs button', { hasText: 'Receipts' }).waitFor({ timeout: 5000 })
    await d.locator('.na-dirs button', { hasText: 'Receipts' }).click()
    ok((await d.locator('#tl-folder').inputValue()) === '~/Documents/Receipts/', 'the folder picked from the ones there (as New Agent has them)', await d.locator('#tl-folder').inputValue())
    await d.locator('#tl-folder').fill('~/Documents/Nope')
    ok(!!(await until(async () => /There's no folder there/.test(await d.innerText()), 4000)), 'one that isn\'t there: said')
    await d.locator('#tl-folder').fill('~/Documents/Receipts')
    await d.locator('#tl-how').fill('Receipt 2026-01, 2026-02… by the date on each')
    await shot(p, `${tag}tools-ask-form`)
    const words = p.waitForRequest((r) => /\/api\/agents\/[^/]+\/prompt$/.test(r.url()) && /Rename the files/.test(r.postData() || ''), { timeout: 30000 }).catch(() => null)
    await d.locator('.btn.primary').click()
    const w = await words
    ok(!!w && JSON.parse(w.postData()).text === 'Rename the files in "~/Documents/Receipts": Receipt 2026-01, 2026-02… by the date on each. First show me each file\'s name now and its new name, and wait for my OK. Once I say OK, rename them (never over a file that\'s there already), and keep a list of the old and new names in your work folder, so you can put them back if I ask.', 'its button: the finished words to Chief of Staff, at once (no blanks left to fill)', w?.postData())
    ok(!!(await until(async () => !(await p.locator('.tl-dialog').count()) && await p.locator('.console').isVisible(), 10000)), 'and Chief of Staff open, the form gone')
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
    ok(typed.some((x) => /^Compress PDF/.test(x)) && typed.some((x) => /^Compress Pictures/.test(x)) && typed.some((x) => /^Zip Files/.test(x)) && groups.some((g) => /Ask Chief of Staff/i.test(g)), 'typed: any tool, and the jobs for Chief of Staff, by what they\'re called', { typed, groups })
    await shot(p, `${tag}tools-palette-typed`)
    await p.locator('.pal-input input').fill('battery')
    ok(/^Battery Health/.test(await p.locator('.pal-item').first().innerText()), 'a tool by its name (Battery Health, a screen of its own, on a computer with a battery)')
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
    ok(!!(await until(async () => !(await p.locator('.ctx-menu').count()), 3000)), 'Esc closes the menu')
    // Picked: its form, with the folder in it, ready for how to name them.
    await p.locator('.fx-row[data-name="Receipts"]').click({ button: 'right' })
    await p.locator('.ctx-menu button', { hasText: 'Rename Many Files…' }).click()
    const rf = p.locator('.tl-dialog[data-ask="rename"]')
    await rf.waitFor({ timeout: 5000 })
    ok(/Documents\/Receipts$/.test(await rf.locator('#tl-folder').inputValue()) && await rf.evaluate((e) => document.activeElement?.id === 'tl-how'), 'Rename Many Files from a folder: its form with the folder in it, how to name them next', await rf.locator('#tl-folder').inputValue())
    await p.keyboard.press('Escape')
    // A local tool on a file: a new file beside it, never over one; one that only reads, as it opens.
    await row(p, 'data.json').waitFor({ timeout: 10000 })
    await row(p, 'data.json').click()
    await row(p, 'data.json').click({ button: 'right' })
    await p.locator('.ctx-menu button', { hasText: 'Format JSON…' }).click()
    const jf = p.locator('.tl-dialog[data-tool="json"]')
    // (Keep Your Work may bring back On one line from the form above, once it's saved: laid out with 2
    // spaces here, whichever. tools-keep-ui checks what comes back.)
    await jf.locator('.tl-seg button', { hasText: '2 spaces' }).click()
    await jf.locator('.btn.primary', { hasText: 'Format JSON' }).click()
    await jf.locator('.tl-out').waitFor({ timeout: 15000 })
    ok(fs.readFileSync(D('data (formatted).json'), 'utf8') === '{\n  "b": [\n    1,\n    2\n  ],\n  "id": 12345678901234567890\n}\n' && /data\.json is valid JSON/.test(await jf.innerText()), 'Format JSON on a file: a formatted copy beside it, what it found shown', await jf.innerText())
    await jf.locator('button', { hasText: 'Run again' }).click()
    await jf.locator('.btn.primary', { hasText: 'Format JSON' }).click()
    await jf.locator('.tl-out').waitFor({ timeout: 15000 })
    ok(fs.existsSync(D('data (formatted) 2.json')) && fs.readFileSync(D('data.json'), 'utf8') === '{"b":[1,2],"id":12345678901234567890}', 'again: a new name, never over the one there, the original as it was')
    await p.keyboard.press('Escape')
    await row(p, 'Appendix.pdf').click()
    await row(p, 'Appendix.pdf').click({ button: 'right' })
    await p.locator('.ctx-menu button', { hasText: 'All tools…' }).click()
    await p.locator('.tl-picker input').fill('hash')
    await p.keyboard.press('Enter')
    const hf = p.locator('.tl-dialog[data-tool="hash"]')
    await hf.locator('.tl-rows').waitFor({ timeout: 15000 })
    const sha = (await import('node:crypto')).createHash('sha256').update(fs.readFileSync(D('Appendix.pdf'))).digest('hex')
    ok((await hf.innerText()).includes(sha) && /It only reads them|Another/.test(await hf.innerText()), 'Hash a File from a right-click: its hashes as the form opens, nothing made', (await hf.innerText()).slice(0, 300))
    await p.keyboard.press('Escape')
    ok(!!(await until(async () => !(await p.locator('.tl-card', { hasText: 'Hash a File' }).count()), 3000)), 'what a form showed doesn\'t come up again in the corner once it\'s closed')
  })

  await part('Studio\'s Tools button, on an open file', async () => {
    await row(p, 'Report.docx').dblclick()
    const btn = p.locator('.sd-tools-btn')
    await btn.waitFor({ timeout: 15000 })
    await btn.click()
    const picker = p.locator('.tl-picker')
    await picker.waitFor({ timeout: 5000 })
    const items = await picker.locator('.pal-item b').allInnerTexts()
    ok(items.includes('Translate') && items.includes('Read Aloud') && items.includes('Count Words') && items.at(-1) === 'Ask Chief of Staff…', 'the tools for it (a Word document: Translate, Read Aloud, Count Words), and anything else asked', items)
    // Anything else: a form with the file in it and what you need, sent with where the file is.
    await picker.locator('.pal-item[data-id="chief"]').click()
    const of = p.locator('.tl-dialog[data-ask="other"]')
    await of.waitFor({ timeout: 5000 })
    ok((await of.locator('.tl-file-name').allInnerTexts()).join() === 'Report.docx', 'Ask Chief of Staff…: its form, with the file in it', await of.innerText())
    await of.locator('textarea').fill('Summarize it in three lines')
    const asked = p.waitForRequest((r) => /\/api\/agents\/[^/]+\/prompt$/.test(r.url()) && /Summarize it/.test(r.postData() || ''), { timeout: 30000 }).catch(() => null)
    await of.locator('.btn.primary').click()
    const ar = await asked
    ok(!!ar && JSON.parse(ar.postData()).text === `About "${fs.realpathSync(D('Report.docx'))}": Summarize it in three lines`, 'sent with the file\'s full path (found for a file Studio names by its folder), and your words', ar?.postData())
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
    await card(p, 'Remove Location and Details').locator('.tl-out').waitFor({ timeout: 15000 })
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

  await part('its switch', async () => {
    // (Your Features went with Home's tiles: Tools' switch is in Settings › You, and its tile's menu.)
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'tools' } })))
    // (Its own switch: Keep Your Work's is under it once it's on.)
    const c = p.locator('.modal.settings [data-setting="tools"] > .st-check input[type="checkbox"]')
    await c.waitFor({ timeout: 10000 })
    ok(await c.isChecked(), 'Tools\' switch in Settings › You: on')
    await c.uncheck()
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
    await tapPlace(ph.p, 'tools', { timeout: 20000 })
    await ph.p.waitForSelector('.tl-page .tl-tile', { timeout: 15000 })
    const wide = await ph.p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    const small = await ph.p.locator('.tl-tile').evaluateAll((l) => l.filter((e) => { const r = e.getBoundingClientRect(); return r.width < 40 || r.height < 40 }).length)
    const smallCats = await ph.p.locator('.tl-cats .tl-cat').evaluateAll((l) => l.filter((e) => e.getBoundingClientRect().height < 40).length)
    ok(!wide && small === 0 && smallCats === 0 && (await ph.p.locator('.tl-cats .tl-cat').count()) === 10, 'its Tools tab: nothing wider than the screen, each icon and category pill a target big enough', { wide, small, smallCats })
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
    await dlg.locator('.btn.primary', { hasText: 'Done' }).tap()
    // A local tool on the phone: worked out there, as on the computer.
    await ph.p.locator('.tl-tile[data-tool="timestamp"]').tap()
    const ts = ph.p.locator('.tl-dialog[data-tool="timestamp"]')
    await ts.locator('input').first().fill('2026-12-02T09:30:00Z')
    ok(!!(await until(async () => /1796203800/.test(await ts.innerText()), 4000)) && await ph.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'Convert a Timestamp on the phone, nothing wider than the screen')
    await shot(ph.p, `${tag}tools-phone-local`)
    await ts.locator('.btn.primary', { hasText: 'Done' }).tap()
    // A job's form on the phone: the folders to pick from as it's typed.
    await ph.p.locator('.tl-tile[data-ask="duplicates"]').tap()
    const df = ph.p.locator('.tl-dialog[data-ask="duplicates"]')
    await df.locator('#tl-folder').fill('~/Doc')
    await df.locator('.na-dirs button', { hasText: 'Documents' }).tap({ timeout: 5000 })
    ok((await df.locator('#tl-folder').inputValue()) === '~/Documents/' && !!(await until(async () => !(await df.locator('.btn.primary').isDisabled()), 4000)), 'a job\'s form on the phone: the folder picked from the ones there', await df.locator('#tl-folder').inputValue())
    await shot(ph.p, `${tag}tools-phone-ask`)
    await df.locator('button', { hasText: 'Cancel' }).tap()
    ok(!ph.errors.length, 'no page errors on the phone', ph.errors)
    await ph.ctx.close()
  })

  // What's safe, said before it runs: Black Out Part starts on Black, and Pixelate or Blur picked says
  // they can sometimes be undone on text; Translate PDF says the original words are taken out, and
  // what happens where they can't be. Light and dark, on a computer and a phone.
  await part('Black Out Part and Translate PDF, before they run', async () => {
    const line = 'Pixelate and Blur can sometimes be undone on text. Use Black for anything private.'
    for (const look of [{ mode: 'light' }, { mode: 'dark' }, { mode: 'light', phone: true }]) {
      const name = `${look.phone ? 'phone' : 'computer'} ${look.mode}`
      // (As someone opening it for the first time: Keep Your Work keeps a form a moment after each
      // change, so it would open as the look before left it, on Pixelate or Blur when Black, picked
      // last, hadn't been kept yet as that window closed.)
      await kit.api('/tools/work/img-redact', null, 'DELETE').catch(() => {})
      await until(async () => !((await kit.api('/tools/work')).items || []).some((w) => w.tool === 'img-redact'), 5000, 100)
      const x = await page(b, kit.url, { ...look, theme: 'sky' })
      if (look.phone) await tapPlace(x.p, 'tools', { timeout: 20000 })
      else { await x.p.waitForSelector('.rail-nav-btn', { timeout: 20000 }); await x.p.locator('.rail-nav-btn', { hasText: 'Tools' }).click() }
      await x.p.locator('.tl-tile[data-tool="img-redact"]').click({ timeout: 15000 })
      const d = x.p.locator('.tl-dialog[data-tool="img-redact"]')
      await d.waitFor({ timeout: 5000 })
      const pick = d.locator('#tl-style')
      const first = await pick.inputValue()
      const none = await d.locator('.tl-field-warn').count()
      await pick.selectOption('pixelate')
      const pix = await d.locator('.tl-field-warn').innerText({ timeout: 3000 }).catch(() => '')
      await shot(x.p, `${tag}tools-redact-pixelate-${name.replace(' ', '-')}`)
      await pick.selectOption('blur')
      const blur = await d.locator('.tl-field-warn').innerText({ timeout: 3000 }).catch(() => '')
      await pick.selectOption('black')
      const back = await d.locator('.tl-field-warn').count()
      const wide = await x.p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
      ok(first === 'black' && none === 0 && pix.trim() === line && blur.trim() === line && back === 0 && !wide,
        `${name}: Black Out Part starts on Black; Pixelate or Blur picked says it can sometimes be undone on text, Black takes it away`, { first, none, pix, blur, back, wide })
      ok(!x.errors.length, `${name}: no page errors`, x.errors)
      await x.ctx.close()
    }
    // Translate PDF, with a model to translate with: its form says what becomes of the original words.
    const model = await startModel('tools-ui')
    try {
      await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
      for (const mode of ['light', 'dark']) {
        const x = await page(b, kit.url, { mode, theme: 'sky' })
        await x.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
        await x.p.locator('.rail-nav-btn', { hasText: 'Tools' }).click()
        await x.p.locator('.tl-tile[data-tool="pdf-translate"]').click({ timeout: 15000 })
        const d = x.p.locator('.tl-dialog[data-tool="pdf-translate"]')
        await d.waitFor({ timeout: 5000 })
        const note = await d.locator('.tl-note').innerText({ timeout: 5000 }).catch(() => '')
        await shot(x.p, `${tag}tools-translate-pdf-${mode}`)
        ok(/to be translated; the file stays here\. The original words are taken out where the translation replaces them\. Where they can't be, they stay in the file under it, and the result says so\./.test(note),
          `${mode}: Translate PDF's form says the original words are taken out, and that the result says so where they can't be`, note)
        await x.ctx.close()
      }
    } finally {
      await kit.api('/providers/openai', { values: { OPENAI_API_KEY: '', OPENAI_BASE_URL: '' } }, 'PUT').catch(() => {})
      model.stop()
    }
  })

  // Every count of tools is the same count: Home's Tools tile (one cell, and bigger with its
  // groups), Home's Tools view, and the Tools page's All and each category.
  await part('every count of tools agrees', async () => {
    await kit.api('/settings', { home: { on: true } }, 'PATCH')
    try {
      for (const mode of ['light', 'dark']) {
        const x = await page(b, kit.url, { mode, theme: 'sky' })
        const home = async (size) => {
          await kit.api('/home-layout', { for: 'computer', tiles: ['tools', 'now', 'start'], size: { tools: size } })
          await x.p.reload()
          await x.p.locator('.rail-nav .rail-home').click({ timeout: 20000 })
          await x.p.waitForSelector('.ht-grid [data-tile="tools"]', { timeout: 20000 })
        }
        await x.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
        await x.p.locator('.rail-nav-btn', { hasText: 'Tools' }).click()
        await x.p.waitForSelector('.tl-page .tl-tile', { timeout: 15000 })
        const counts = Object.fromEntries(await x.p.locator('.tl-cats .tl-cat').evaluateAll((l) => l.map((e) => [e.dataset.cat, Number(e.querySelector('.tl-cat-n')?.textContent)])))
        const tiles = await x.p.locator('.tl-tile').count()
        ok(counts.all === tiles && tiles > 50, `(${mode}) the Tools page: All counts every tile on it, Chief of Staff's jobs too`, { counts, tiles })
        // Home's Tools tile, one cell: the same number.
        await home([1, 1])
        const line = await until(async () => { const s = await x.p.locator('[data-tile="tools"] .ht-line').innerText().catch(() => ''); return /\d/.test(s) && s }, 10000)
        ok(line === `${counts.all} tools · drop a file here`, `(${mode}) Home's Tools tile says as many tools as the Tools page's All`, { line, all: counts.all })
        if (mode === 'light') await shot(x.p, `${tag}tools-count-home-small`)
        // Bigger, with its groups: each as many as the page's.
        await home([2, 2])
        const chips = await until(async () => { const l = await x.p.locator('[data-tile="tools"] .htl-chip').allInnerTexts(); return l.length === 3 && l.every((s) => / · \d+$/.test(s)) && l }, 10000)
        const nums = (chips || []).map((s) => Number(s.split(' · ').pop()))
        ok(nums.join() === ['pdf', 'pictures', 'text'].map((g) => counts[g]).join(), `(${mode}) the bigger Tools tile: PDF, Pictures and Text, each as many as the page's`, { chips, counts })
        await shot(x.p, `${tag}tools-count-home-${mode}`)
        // Home's Tools view: every group, each as many as the page's.
        await x.p.click('.hm-cats [role="tab"][data-cat="tools"]')
        await x.p.waitForSelector('.hm-cat-view .hm-tcat .hm-tcat-n', { timeout: 10000 })
        const view = Object.fromEntries(await x.p.locator('.hm-cat-view .hm-tcat').evaluateAll((l) => l.map((e) => [e.dataset.toolGroup, Number(e.querySelector('.hm-tcat-n')?.textContent.match(/\d+/)?.[0])])))
        const groups = Object.keys(counts).filter((g) => g !== 'all')
        ok(Object.keys(view).join() === groups.join() && groups.every((g) => view[g] === counts[g]), `(${mode}) Home's Tools view: the page's groups, each as many`, { view, counts })
        await shot(x.p, `${tag}tools-count-home-view-${mode}`)
        ok(!x.errors.length, `(${mode}) no page errors`, x.errors)
        await x.ctx.close()
      }
    } finally {
      await kit.api('/settings', { home: { on: false } }, 'PATCH').catch(() => {})
    }
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
