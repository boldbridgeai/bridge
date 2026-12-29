// Word, Excel and PowerPoint files open in Studio wherever they're clicked (toStudio, files/fsapi.js).
// A Claude Code agent (stand-ins/claude.cjs) names a deck, a sheet, a Word file, a Markdown file and a
// deck that isn't there. Checked, in both browsers:
//   on a computer: each of the three clicked in its chat opens in Studio, a deck named without its
//   folder too; notes.md still opens beside the agent, with Open in Studio on it; the deck that isn't
//   there says so in Files, with its search; in the agent's Files a click opens Studio, and Preview in
//   the file's menu shows it there instead; a file found with Go to file; the file's tab in Studio
//   is its own, and the agent's stays;
//   on a phone: a deck clicked in the chat opens in Studio, whose Back returns to the chat; Studio's
//   own files still go back to Studio.
// Pictures in test/.out/shots (office-in-studio-*).
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, browser, page, shot, TEST } from '../lib/harness.mjs'
import { richDocx } from '../lib/wordfile.mjs'
import { deckPptx, boardSlides } from '../lib/deckfile.mjs'
import { threadsXlsx } from '../lib/sheetfile.mjs'

const { ok, done } = checks('office-in-studio')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
let kit
const errors = []
try {
  kit = await startKit('office-in-studio')
  await kit.api('/setup', { name: 'Tester' })
  const W = path.join(kit.home, 'code', 'northwind')
  const put = (rel, data) => { const f = path.join(W, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data) }
  put('decks/Review.pptx', await deckPptx({ slides: boardSlides(2) }))
  put('Budget.xlsx', await threadsXlsx())
  put('Plan.docx', await richDocx({ pages: 1 }))
  put('notes.md', '# Notes\n\nWhat we said.\n')

  kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  await kit.api('/agents/catalog')
  const pane = (await kit.api('/agents/launch', { kind: 'claude', cwd: W, label: 'Northwind', newSpace: 'Northwind', prompt: 'idle' })).paneId
  const agent = await until(async () => (await kit.api('/fleet')).agents.find((a) => a.paneId === pane && a.sessionId), 30000)
  const logOf = () => {
    const root = path.join(kit.home, '.claude', 'projects')
    for (const d of fs.existsSync(root) ? fs.readdirSync(root) : []) { const f = path.join(root, d, `${agent.sessionId}.jsonl`); if (fs.existsSync(f)) return f }
    return null
  }
  const log = await until(() => { const f = logOf(); return f && fs.readFileSync(f, 'utf8').includes('Monitor event') && f }, 30000)
  ok(!!log, 'a Claude Code agent is running (the stand-in)')
  const say = (o) => fs.appendFileSync(log, `${JSON.stringify({ sessionId: agent.sessionId, cwd: W, timestamp: new Date().toISOString(), ...o })}\n`)
  say({ type: 'user', message: { role: 'user', content: 'Make the review' } })
  say({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'The review is ready: `Review.pptx`, the sheet `Budget.xlsx`, the plan `Plan.docx` and `notes.md`. `Gone.pptx` was the old one.' }] } })

  const reply = (pg) => pg.locator('.msg.assistant', { hasText: 'The review is ready' }).last()
  const openAgent = (pg) => until(async () => {
    await pg.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })), pane)
    return reply(pg).waitFor({ timeout: 2500 }).then(() => true, () => false)
  }, 30000, 100)
  const link = (pg, name) => reply(pg).locator('.path-link', { hasText: name }).first()
  // The file in Studio in front, by its name in the header, once its editor's there.
  const inStudio = (pg, name) => until(() => pg.evaluate((n) => {
    const f = [...document.querySelectorAll('.sd-file')].find((x) => x.getClientRects().length)
    return !!f && f.querySelector('.pane-head h2 .mid-name')?.getAttribute('title') === n && !f.querySelector('.sd-empty')
  }, name), 20000, 150)
  const inFiles = (pg) => pg.evaluate(() => [...document.querySelectorAll('.viewer-head')].some((x) => x.getClientRects().length))

  // ---------- a computer ----------
  {
    const { ctx, p: pg, errors: errs } = await page(b, kit.url, { mode: 'light', theme: 'sky', height: 1000 })
    await pg.waitForSelector('.tab-main', { timeout: 20000 })
    ok(await openAgent(pg), 'its chat shows the reply, the files in it links')
    for (const [name, what] of [['Review.pptx', 'a deck named without its folder'], ['Budget.xlsx', 'a sheet'], ['Plan.docx', 'a Word file']]) {
      await link(pg, name).click()
      ok(!!(await inStudio(pg, name)), `${what}, clicked in the chat, opens in Studio`, await pg.locator('.sd-file').innerText().catch(() => 'no Studio file'))
      if (name === 'Review.pptx') {
        ok(!!(await until(() => pg.locator('.px-canvas').count(), 15000)), 'on its first slide, ready to edit')
        await shot(pg, `${tag}office-in-studio-deck`)
      }
      ok(!(await inFiles(pg)), 'and not in Files as well')
      ok(await openAgent(pg), 'the agent is still in its own tab, at its chat')
    }
    await link(pg, 'notes.md').click()
    ok(!!(await until(() => inFiles(pg), 10000)) && await pg.locator('.files-view button', { hasText: 'Open in Studio' }).count() > 0, 'notes.md opens beside the agent, with Open in Studio on it')
    await pg.locator('[data-tour=views] [role=tab]', { hasText: 'Chat' }).first().click()
    await link(pg, 'Gone.pptx').click()
    const none = pg.locator('.find-file[role=alert]')
    await none.waitFor({ timeout: 15000 }).catch(() => {})
    ok(/Couldn't find Gone\.pptx/.test(await none.innerText().catch(() => '')), 'a deck that isn\'t there: Files says so', await none.innerText().catch(() => ''))

    // The agent's Files: a click in its list, Preview in the menu, and Go to file.
    // (Beside the chat Files is one column: from the file that's open, back to its list.)
    const row = (name) => pg.locator('.files-view .tree-row', { hasText: name }).first()
    const toList = async () => { const files = pg.locator('[data-beside="files"]:visible').first(); if (await files.getAttribute('aria-expanded') !== 'true') await files.click(); if (!(await row('Plan.docx').isVisible().catch(() => false))) await pg.locator('.beside .narrow-back:visible').first().click({ timeout: 5000 }).catch(() => {}) }
    await toList()
    await row('Plan.docx').click()
    ok(!!(await inStudio(pg, 'Plan.docx')), 'in the agent\'s Files, a click opens Studio')
    await openAgent(pg)
    await toList()
    await row('Plan.docx').click({ button: 'right' })
    const asPreview = pg.locator('[role=menuitem]', { hasText: /^Preview$/ })
    await asPreview.waitFor({ timeout: 8000 })
    await shot(pg, `${tag}office-in-studio-menu`)
    await asPreview.click()
    ok(!!(await until(async () => /Plan\.docx/.test(await pg.locator('.viewer-head .crumbs').first().innerText().catch(() => '')), 10000)), 'Preview in its menu shows it in Files')
    await pg.keyboard.press('ControlOrMeta+p')
    const q = pg.locator('.quick-open input')
    await q.waitFor({ timeout: 5000 }).catch(async () => { await pg.locator('.files-view button[aria-label="Go to file"]').click(); await q.waitFor({ timeout: 5000 }) })
    await q.fill('Budget')
    await shot(pg, `${tag}office-in-studio-goto`)
    await pg.locator('.quick-open', { hasText: 'Budget.xlsx' }).waitFor({ timeout: 8000 })
    await q.press('Enter')
    ok(!!(await inStudio(pg, 'Budget.xlsx')), 'and one found with Go to file opens in Studio')
    errors.push(...errs)
    await ctx.close()
  }

  // ---------- a phone ----------
  {
    const { ctx, p: pg, errors: errs } = await page(b, kit.url, { mode: 'light', theme: 'sky', phone: true })
    await pg.waitForSelector('.tabbar button', { timeout: 15000 })
    ok(await openAgent(pg), 'on a phone: the chat')
    await link(pg, 'Review.pptx').click()
    ok(!!(await inStudio(pg, 'Review.pptx')), 'the deck opens in Studio')
    ok((await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, 'nothing wider than the phone')
    await shot(pg, `${tag}office-in-studio-phone`)
    const back = pg.locator('.sd-file .pane-head .win-btn.back')
    ok(await back.getAttribute('aria-label') === 'Back', 'its way back says Back, not Back to Studio', await back.getAttribute('aria-label').catch(() => null))
    await back.click()
    ok(await reply(pg).waitFor({ timeout: 8000 }).then(() => true, () => false), 'and returns to the chat it came from')
    // Opened again, and from Studio's own tab: back to Studio's files, as before.
    await pg.locator('.tabbar').first().waitFor()
    await pg.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-studio', { detail: {} })))
    await until(() => pg.evaluate(() => !document.querySelector('.sd-file') && !!document.querySelector('.m-place')), 10000)
    ok(!(await pg.locator('.sd-file').count()), 'Studio\'s own tab is at its files, not still in the deck')
    await pg.evaluate((root) => window.dispatchEvent(new CustomEvent('bridge-open-studio', { detail: { root, path: 'Plan.docx' } })), pane)
    await inStudio(pg, 'Plan.docx')
    ok(await back.getAttribute('aria-label') === 'Back to Studio', 'a file opened in Studio goes back to Studio', await back.getAttribute('aria-label').catch(() => null))
    errors.push(...errs)
    await ctx.close()
  }
  ok(!errors.length, 'no page errors', errors.slice(0, 3))
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  await b.close().catch(() => {})
  await kit?.stop()
}
done()
