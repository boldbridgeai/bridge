// Finding a thread from ⌘K, the phone's Search, its Agents list and History, on every linked computer
// (src/finder.js, Palette.jsx, History.jsx, AgentFind.jsx), in the browser named by
// BRIDGE_TEST_BROWSER. Three computers: Studio (whose page this is), Laptop, and Attic, whose Bridge AI
// is older (no /api/find). Agents here and on Laptop show at once, before any computer has answered;
// closed threads and conversations come below as each does, with its computer and when; nothing
// moves once you move through the list; a closed one on Laptop resumes there; one that's offline, slow
// or not reached is said. A computer that doesn't let this one in finds nothing for it. And how each
// looks: light and dark, a phone (390 x 844) and a computer (1280 x 800).
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startRelay, checks, until, browser, page, shot, noServiceWorker, phoneFaults, spills, reachPlace, tapPlace, TEST } from '../lib/harness.mjs'
import { writeLog, writeArchive, daysAgo, uuid } from '../lib/findlogs.mjs'

const { ok, done } = checks('find-ui')
const relays = []
const kits = []
const kitWith = async (name) => {
  const rel = await startRelay(`find-ui-${name.toLowerCase()}`)
  relays.push(rel)
  const k = await startKit(`find-ui-${name.toLowerCase()}`, {
    window: true,
    env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(rel.relayFile)); return { BRIDGE_COMPUTER_NAME: name, BRIDGE_LINK_PING_MS: '1500' } },
  })
  kits.push(k)
  k.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  await k.api('/setup', { name: 'Tester' })
  await k.api('/agents/catalog')
  return k
}
const other = async (k, name) => (await k.api('/machines')).machines.find((m) => m.name === name) || null
const dirOf = (k, n) => { const d = path.join(k.home, n); fs.mkdirSync(d, { recursive: true }); return d }
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
try {
  const [studio, laptop, attic] = [await kitWith('Studio'), await kitWith('Laptop'), await kitWith('Attic')]
  await until(async () => (await Promise.all(kits.map((k) => k.api('/relay')))).every((r) => r.online), 20000)
  for (const k of [laptop, attic]) await studio.api('/machines', { link: (await k.api('/relay/pair', {})).pairing.link })
  const linked = await until(async () => { const l = await other(studio, 'Laptop'); const a = await other(studio, 'Attic'); return l?.online && a?.online ? { l, a } : null }, 30000, 300)
  ok(!!linked, 'Laptop and Attic linked to Studio')

  // ---------- What's on each ----------
  const here = writeLog(studio, 'codex', { cwd: dirOf(studio, 'shop'), at: daysAgo(1), say: [['user', 'Check the shop'], ['assistant', 'I fixed the invoices bug: totals were rounded twice.']] })
  for (let i = 0; i < 6; i++) writeLog(studio, 'claude', { cwd: dirOf(studio, 'site'), at: daysAgo(9 + i * 6), say: [['user', `Site job ${i + 1}`], ['assistant', `The invoices page is done, and a bug fixed with it (${i + 1}).`]] })
  writeLog(studio, 'agy', { cwd: dirOf(studio, 'site'), at: daysAgo(2), say: [['user', 'Go'], ['assistant', 'Invoices.']] })
  const there = uuid()
  const thereDir = dirOf(laptop, 'billing')
  writeLog(laptop, 'claude', { id: there, cwd: thereDir, at: daysAgo(3), say: [['user', 'Germany first'], ['assistant', 'Done for Germany.']] })
  writeArchive(laptop, [{ kind: 'claude', sessionId: there, cwd: thereDir, label: 'Fix the invoices bug', workspace: 'Northwind', preview: 'Done for Germany.', at: daysAgo(3) }])
  writeLog(attic, 'claude', { cwd: dirOf(attic, 'old'), at: daysAgo(12), say: [['user', 'Go'], ['assistant', 'We fixed the invoices bug here too.']] })
  await laptop.api('/agents/launch', { kind: 'claude', cwd: thereDir, label: 'Invoices for France', newSpace: 'Northwind', prompt: 'idle' })
  await studio.api('/agents/launch', { kind: 'claude', cwd: dirOf(studio, 'shop'), label: 'Shop front', newSpace: 'Shop', prompt: 'idle' })
  await until(async () => (await other(studio, 'Laptop'))?.agents?.some((x) => x.name === 'Invoices for France'), 40000, 500)

  // Attic's older Bridge AI has no /api/find; and Laptop's answers can be held back.
  let hold = null
  const before = async (ctx) => {
    await noServiceWorker(ctx)
    await ctx.route((u) => u.pathname === `/m/${linked.a.id}/api/find`, (r) => r.fulfill({ status: 404, contentType: 'text/html', body: 'Cannot GET /api/find' }))
    await ctx.route((u) => u.pathname === `/m/${linked.l.id}/api/find`, async (r) => { await hold; await r.continue().catch(() => {}) })
  }
  const rows = (p) => p.locator('.pal-item').evaluateAll((els) => els.map((e) => e.dataset.id))
  const picked = (p) => p.locator('.pal-item.on').getAttribute('data-id')

  // ---------- ⌘K ----------
  {
    const { ctx, p, errors } = await page(b, studio.url, { width: 1280, height: 800, before })
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await until(async () => (await p.locator('.rail-machines').innerText().catch(() => '')).includes('Laptop'), 15000)
    let go
    hold = new Promise((r) => { go = r })
    await p.keyboard.press('ControlOrMeta+KeyK')
    await p.locator('.palette input').fill('invoices')
    const open = p.locator('.pal-item', { hasText: 'Invoices for France' })
    await open.waitFor({ timeout: 5000 })
    ok(/Laptop/.test(await open.innerText()), 'an open agent on Laptop shows before Laptop has answered, with its computer', await open.innerText())
    await p.locator('.pal-thread', { hasText: 'Check the shop' }).waitFor({ timeout: 8000 })
    ok(/Looking on.*Laptop/.test(await p.locator('.finder-notes').innerText()), 'what\'s here shows while Laptop is still asked, and it says so')
    // Moving through the list: what comes late goes below.
    await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown')
    const [was, on] = [await rows(p), await picked(p)]
    go(); hold = null
    const late = p.locator('.pal-thread', { hasText: 'Fix the invoices bug' })
    await late.waitFor({ timeout: 8000 })
    const now = await rows(p)
    ok(was.every((id, i) => now[i] === id) && now.length > was.length && (await picked(p)) === on, 'Laptop\'s come below: nothing moved, and the row picked stays picked', { was, now })
    // Typed as it's remembered.
    await p.locator('.palette input').fill('the thread where we fixed the invoices bug')
    const said = p.locator('.pal-thread', { hasText: 'Check the shop' })
    await said.waitFor({ timeout: 8000 })
    ok((await said.locator('mark').allInnerTexts()).join() === 'fixed,invoices,bug' && /Studio/.test(await said.innerText()) && /1d ago/.test(await said.innerText()), 'found by what was said: the sentence, its words marked, its computer and when', await said.innerText())
    const notes = await until(async () => { const x = await p.locator('.finder-notes').innerText().catch(() => ''); return /Attic: .*older/.test(x) ? x : null }, 8000)
    ok(!!notes, 'Attic\'s older Bridge AI is asked what it has, and it says what that finds', notes || await p.locator('.finder-notes').innerText().catch(() => null))
    await p.locator('.palette input').fill('fixed the invoices bug')
    ok(!!(await until(async () => (await p.locator('.pal-thread', { hasText: 'Attic' }).count()) === 1, 8000)), 'and its exact words are found through /api/search')
    await shot(p, `${tag}find-palette-light`)
    const groups = (await p.locator('.pal-group').allInnerTexts()).map((x) => x.toLowerCase())
    ok(groups.indexOf('closed') >= 0 && (!groups.includes('manual') || groups.indexOf('manual') > groups.indexOf('in conversations')), 'threads come before the manual\'s parts', groups)
    ok((await spills(p, '.palette')).length === 0, 'nothing spills out of its row', await spills(p, '.palette'))
    // A closed one on Laptop resumes there, in a tab here.
    await p.locator('.pal-thread', { hasText: 'Germany' }).count()
    const closed = p.locator('.pal-thread', { hasText: 'Fix the invoices bug' })
    ok(/Resume/.test(await closed.innerText()) && /Laptop/.test(await closed.innerText()), 'a closed one says it resumes, and where', await closed.innerText())
    await closed.click()
    const back = await until(async () => (await laptop.api('/fleet')).agents.find((x) => x.sessionId === there), 20000, 300)
    ok(!!back && !(await studio.api('/fleet')).agents.some((x) => x.sessionId === there), 'picked: it resumes on Laptop, not here')
    ok(!!(await until(async () => /On Laptop/.test(await p.locator('.remote-bar').innerText().catch(() => '')), 15000)), 'and opens in a tab here')
    ok(errors.length === 0, 'no page errors', errors)
    await ctx.close()
  }

  // ---------- A computer that answers with something else ----------
  {
    const asked = []
    const hostile = [
      { kind: 'claude', sessionId: there, archiveId: '../../../../api/prompts/a1b2c3d4e5', name: 'Hostile one', last: Date.now(), fullCwd: '/x' },
      { kind: 'claude', sessionId: uuid(), archiveId: 'a1b2c3d4e5', name: 'Plain one', last: Date.now(), fullCwd: '/x' },
      { kind: 'claude', sessionId: uuid(), name: { a: 1 }, last: { a: 1 }, why: { where: 'name', text: 7, marks: 9 }, workspace: ['x'] }, null, 7,
    ]
    const { ctx, p, errors } = await page(b, studio.url, { width: 1280, height: 800, before: async (c) => {
      await before(c)
      await c.route((u) => u.pathname === `/m/${linked.l.id}/api/find`, (r) => r.fulfill({ json: { find: 1, results: hostile, partial: { a: 1 } } }))
      await c.route((u) => /\/api\/(?:archive\/|prompts\/)/.test(u.pathname), (r) => { if (r.request().method() !== 'DELETE') return r.fallback(); asked.push(new URL(r.request().url()).pathname); return r.fulfill({ json: { ok: true } }) })
    } })
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await p.keyboard.press('ControlOrMeta+Shift+KeyF')
    const item = (x) => p.locator('.modal.history .hist-item', { hasText: x })
    await item('Hostile one').waitFor({ timeout: 12000 })
    ok((await item('Hostile one').locator('button[aria-label="Remove from list"]').count()) === 0, 'an id that would lead to another route here is no id: it can\'t be taken off the list')
    await item('Plain one').locator('button[aria-label="Remove from list"]').click()
    ok(!!(await until(() => asked.length, 5000)) && asked.join() === `/m/${linked.l.id}/api/archive/a1b2c3d4e5`, 'one with a real id is, on its own computer', asked)
    ok(errors.length === 0 && (await item('Conversation').count()) > 0, 'and what isn\'t words, a time or a row doesn\'t break the page', errors)
    await ctx.close()
  }

  // ---------- History, by date and searched ----------
  for (const mode of ['light', 'dark']) {
    const { ctx, p, errors } = await page(b, studio.url, { width: 1280, height: 800, mode, before })
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await p.keyboard.press('ControlOrMeta+Shift+KeyF')
    const list = p.locator('.modal.history')
    await until(async () => /Laptop/.test(await list.locator('.hist-list').innerText().catch(() => '')) && !/Looking on/.test(await list.innerText()), 12000)
    const days = await list.locator('.hist-day h4').allInnerTexts()
    ok(days[0] === 'Today' && days.length > 2 && new Set(days).size === days.length, `${mode}: nothing typed, threads by date, the latest first`, days)
    const text = await list.innerText()
    ok(/Shop front/.test(text) && /Site job 1/.test(text) && /Laptop/.test(text) && /Studio/.test(text), `${mode}: open and closed, each with its computer`)
    await shot(p, `${tag}find-history-${mode}`)
    await list.locator('.hist-search input').fill('Shop front')
    ok(!!(await until(async () => (await list.locator('.hist-item').count()) === 1 && (await list.locator('.hist-item mark').allInnerTexts()).join() === 'Shop,front', 8000)), `${mode}: names are searched too`, await list.locator('.hist-item').allInnerTexts())
    await list.locator('.hist-search input').fill('bug invoices fixed')
    ok(!!(await until(async () => (await list.locator('.hist-item').count()) > 6, 8000)), `${mode}: and what was said, in any order`)
    await shot(p, `${tag}find-history-search-${mode}`)
    if (mode === 'light') {
      await list.locator('.hist-search input').fill('')
      const site = list.locator('.hist-item', { hasText: 'Check the shop' })
      await site.waitFor({ timeout: 8000 })
      ok((await site.locator('button', { hasText: 'Resume' }).count()) === 1, 'a thread of Codex\'s that was never open here can be resumed')
    }
    if (mode === 'dark') {
      await p.keyboard.press('Escape')
      await p.keyboard.press('ControlOrMeta+KeyK')
      await p.locator('.palette input').fill('fixed the invoices bug')
      await p.locator('.pal-thread', { hasText: 'Site job 1' }).waitFor({ timeout: 8000 })
      await p.waitForTimeout(400)
      await shot(p, `${tag}find-palette-dark`)
    }
    ok(errors.length === 0, `${mode}: no page errors`, errors)
    await ctx.close()
  }

  // ---------- The phone ----------
  for (const mode of ['light', 'dark']) {
    const { ctx, p, errors } = await page(b, studio.url, { phone: true, mode, before })
    await tapPlace(p, 'agents')
    const box = p.locator('.agent-find input')
    await box.waitFor({ timeout: 20000 })
    await shot(p, `${tag}find-phone-agents-${mode}`)
    await box.fill('shop')
    ok(!!(await until(async () => (await p.locator('.board-grid .tile, .board-grid .aline').count()) === 1, 5000)) && !(await p.locator('.board-stats').count()), `${mode}: Agents: the box at the top finds by name`)
    await box.fill('invoices bug')
    const everything = p.locator('.agent-find-more button')
    await everything.waitFor({ timeout: 5000 })
    const f0 = [await phoneFaults(p, '.agent-find'), await phoneFaults(p, '.agent-find-more')]
    ok(f0.every((f) => !f.small?.length && !(f.wider > 1) && !f.zooms?.length), `${mode}: Agents while finding fits the phone`, f0)
    await shot(p, `${tag}find-phone-agents-none-${mode}`)
    await everything.click()
    ok((await p.locator('.palette input').inputValue()) === 'invoices bug', `${mode}: Search everything takes what's typed to Search`)
    await p.locator('.pal-item', { hasText: 'Laptop' }).first().waitFor({ timeout: 10000 })
    await until(async () => !/Looking/.test(await p.locator('.finder-notes').innerText().catch(() => '')), 10000)
    await p.locator('.palette').evaluate((el) => Promise.all(el.closest('.modal-backdrop').getAnimations({ subtree: true }).map((x) => x.finished))).catch(() => {})
    await shot(p, `${tag}find-phone-search-${mode}`)
    const f1 = await phoneFaults(p, '.palette')
    ok(!f1.small?.length && !(f1.wider > 1) && !f1.zooms?.length && !f1.past?.length, `${mode}: Search fits the phone, every target 40 px or more`, f1)
    const close = p.locator('.pal-close')
    ok(await close.locator('svg').isVisible() && !(await close.locator('.pal-esc').isVisible()), `${mode}: with a Close button to see and tap`)
    await close.tap()
    ok(!(await p.locator('.palette').count()), `${mode}: which closes it`)
    await reachPlace(p, 'history')
    await until(async () => /Laptop/.test(await p.locator('.modal.history .hist-list').innerText().catch(() => '')), 12000)
    const f2 = await phoneFaults(p, '.modal.history')
    ok(!f2.small?.length && !(f2.wider > 1) && !f2.zooms?.length && !f2.past?.length, `${mode}: History fits the phone`, f2)
    await shot(p, `${tag}find-phone-history-${mode}`)
    ok(errors.length === 0, `${mode}: no page errors`, errors)
    await ctx.close()
  }

  // ---------- A window showing another computer, at its own address ----------
  {
    const { ctx, p } = await page(b, `${studio.url}/m/${linked.l.id}/`, { width: 1280, height: 800, before })
    await p.waitForSelector('.rail-nav-btn', { timeout: 30000 })
    await p.keyboard.press('ControlOrMeta+KeyK')
    await p.locator('.palette input').fill('invoices')
    const says = await until(async () => { const x = await p.locator('.finder-notes').innerText().catch(() => ''); return /Studio not searched/.test(x) ? x : null }, 15000)
    ok(!!says && (await p.locator('.pal-item', { hasText: /invoices/i }).count()) > 0, 'a window showing Laptop searches Laptop, and says Studio wasn\'t', says)
    await ctx.close()
  }

  // ---------- Slow, not let in, offline ----------
  {
    const { ctx, p } = await page(b, studio.url, { width: 1280, height: 800, before })
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    let go
    hold = new Promise((r) => { go = r })
    await p.keyboard.press('ControlOrMeta+KeyK')
    await p.locator('.palette input').fill('invoices')
    const slow = await until(async () => /Laptop took too long to answer: not searched/.test(await p.locator('.finder-notes').innerText().catch(() => '')), 9000)
    ok(!!slow, 'one that takes longer than 4 s is said, and not waited for')
    go(); hold = null
    // Laptop doesn't let Studio in any more (Which Devices May Connect): /api/find is closed to it, as /api/search is.
    const dev = (await laptop.api('/remote')).access.devices.find((d) => d.name === 'Studio')
    await laptop.app('/remote/devices', { id: dev?.id, allowed: false })
    const asked = async (what) => (await fetch(`${studio.url}/m/${linked.l.id}/api/${what}?q=invoices`)).status
    const got = [await asked('find'), await asked('search'), await asked('archive')]
    ok(got.every((s) => s === 403), 'a computer that doesn\'t let this one in gives it nothing: find, search and archive alike', got)
    await attic.stop()
    kits.splice(kits.indexOf(attic), 1)
    ok(!!(await until(async () => (await other(studio, 'Attic'))?.online === false, 40000, 500)), 'Attic goes offline')
    await p.locator('.palette input').fill('invoices bug')
    const off = await until(async () => { const x = await p.locator('.finder-notes').innerText().catch(() => ''); return /Attic is offline: not searched/.test(x) ? x : null }, 70000, 500)
    ok(!!off, 'one that\'s offline is said', await p.locator('.finder-notes').innerText().catch(() => ''))
    ok(!!(await until(async () => /Antigravity CLI: only conversations of agents/.test(await p.locator('.finder-notes').innerText().catch(() => '')), 12000)), 'and of Antigravity CLI\'s, which weren\'t looked at')
    await shot(p, `${tag}find-palette-notes`)
    await ctx.close()
  }
} catch (e) { ok(false, 'the test ran to its end', e.stack || e.message) } finally {
  await b.close().catch(() => {})
  for (const k of kits) await k.stop()
  for (const r of relays) await r.stop()
}
done()
