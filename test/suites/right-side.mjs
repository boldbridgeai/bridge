// The right side of the window (BR-456), in the browser named by BRIDGE_TEST_BROWSER, with a stand-in
// Claude Code in two folders with changes:
//   Sums: how the window is shared (src/components/room.js): the chat never under 440 px beside a
//   panel, the sidebar folds before a panel gives way, and one of two panels waits when both don't fit.
//   Every page: no strip of icons at the right, on Home, an agent or Meetings; Today's button in the
//   same place on each, in both of what Settings called Simple and Everything.
//   An agent: Changes (with its count) and Files open beside its chat, drawn within 100 ms,
//   and the same button closes them; nothing is asked for while they're closed. Dragged, moved with the arrows
//   and put back with a double-click; a notification's link opens its file there, however late the agent's
//   page is; which is open and how wide are kept for each agent and over a
//   reload. Escape closes and goes back to the message box, but not from words being typed. Full size
//   and back. Ctrl+` changes Chat and Terminal with Changes still there. A long line scrolls in the
//   code only; commit and push are in view under it.
//   Narrow: at 1100 and 920 the sidebar folds and both fit; with the sidebar opened again at 920,
//   Changes goes and the chat stays, and pressed there it has the chat's place, with the way back.
//   Today: beside the page or Home, closed by its button; "Today has moved here" once, for someone who
//   had the strip, never for someone new.
//   A phone: its views as they were. Settings has no Layout, nor does its search.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { startKit, checks, until, browser, page, shot, showView, TEST } from '../lib/harness.mjs'
import { besideFits, besideWidth, shareRoom, CHAT_MIN, BESIDE_MIN } from '../../src/components/room.js'

const { ok, done } = checks('right-side')

// ---------- Sums ----------
{
  ok(!besideFits(CHAT_MIN + BESIDE_MIN - 1) && besideFits(CHAT_MIN + BESIDE_MIN), 'a panel fits beside a chat from 800 px')
  const bad = []
  for (let w = 800; w < 2600; w += 7) for (const kept of [null, 100, 500, 5000]) { const b = besideWidth(w, kept); if (b < BESIDE_MIN || w - b < CHAT_MIN) bad.push([w, kept, b]) }
  ok(!bad.length, 'and however wide it was dragged, the chat keeps 440 and the panel 360', bad.slice(0, 3))
  const base = { railW: 232, railOpen: true, railKept: false, todayW: 380 }
  const at = (width, more) => shareRoom({ width, ...base, today: false, beside: false, besideLast: false, ...more })
  ok(at(1416).rail && !at(1416).today, 'nothing open: the sidebar, and no Today')
  ok(at(940).rail && !at(938).rail, 'and the sidebar folds for the page alone in a window under about 960 px, as it always has')
  ok(!at(1076, { beside: true }).rail, 'at 1100, a panel beside a chat folds the sidebar')
  ok(at(1076, { beside: true, railKept: true }).rail, 'but not when you opened it again yourself')
  ok(!at(1076, { beside: true, today: true, todayAsked: true, besideLast: true }).today, 'Changes opened last: Today waits')
  ok(at(1076, { beside: true, today: true, todayAsked: true }).today, 'Today opened last: it shows')
  ok(!at(1156, { today: true }).today && at(1156, { today: true }).rail, 'a Today left open by an older version, with no room beside the sidebar, waits: the sidebar stays')
  const left = at(1416, { today: true, beside: true })
  ok(!left.today && left.rail && left.beside, 'left open by an older version beside an agent left on Files, at 1440: it waits, and the sidebar and the chat have their room', left)
  ok(at(1416, { today: true, beside: true, todayAsked: true }).today, 'and shows there once it\'s asked for')
  ok(at(1716, { today: true, beside: true }).today && at(1716, { today: true, beside: true }).rail, 'where all fit, all show')
  ok(at(1156, { today: true, todayAsked: true }).today && !at(1156, { today: true, todayAsked: true }).rail, 'opened with its button there, it shows and the sidebar folds')
}

const kit = await startKit('right-side', { config: { home: { on: true } } })
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const send = (p, type, detail) => p.evaluate(([type, detail]) => window.dispatchEvent(new CustomEvent(type, { detail })), [type, detail])
const box = (loc) => loc.first().boundingBox()
const wide = async (loc) => Math.round((await box(loc))?.width || 0)
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...a], { cwd, stdio: 'ignore' })
const LONG = 'src/a-folder-with-a-rather-long-name/and-another-one-inside-it/the-page-that-lists-every-order.js'
const project = (name) => {
  const dir = path.join(kit.home, name)
  fs.mkdirSync(path.join(dir, path.dirname(LONG)), { recursive: true })
  fs.writeFileSync(path.join(dir, 'README.md'), '# Orders\n')
  fs.writeFileSync(path.join(dir, LONG), 'export const a = 1\n')
  git(dir, 'init', '-q', '-b', 'main'); git(dir, 'add', '.'); git(dir, 'commit', '-qm', 'Start')
  git(kit.home, 'init', '-q', '--bare', `${name}.git`); git(dir, 'remote', 'add', 'origin', path.join(kit.home, `${name}.git`)); git(dir, 'push', '-qu', 'origin', 'main')
  fs.writeFileSync(path.join(dir, LONG), `export const a = 2 // ${'a very long line '.repeat(30)}\n`)
  fs.writeFileSync(path.join(dir, 'README.md'), `# Orders\n${'\nMore about orders.'.repeat(60)}\n`)
  return dir
}

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const agents = []
  for (const name of ['shop', 'billing']) agents.push(await kit.api('/agents/launch', { kind: 'claude', cwd: project(name), label: name, newSpace: name, prompt: 'idle' }))
  const [shop, billing] = agents.map((a) => a.paneId)
  await until(async () => { const f = await kit.api('/fleet'); return agents.every((x) => f.agents.some((a) => a.paneId === x.paneId && a.sessionId)) }, 30000, 300)
  await kit.api('/meetings', { title: 'Quarterly plan', call: false }).then((m) => kit.api(`/meetings/${m.id}/stop`, {}))
  ok(Object.values((await kit.api(`/folders?of=${shop},${billing}`)).folders).every((x) => x?.branch === 'main' && x.dirty === 2) && Array.isArray((await kit.api('/places')).places), 'the server says each folder\'s branch and changes, and Files\' Places are an answer of their own')
  const openAgent = async (p, id) => { await send(p, 'bridge-open-agent', { paneId: id }); await p.locator(`textarea[data-composer="${id}"]`).waitFor({ state: 'attached', timeout: 20000 }) }
  const btn = (p, v) => p.locator(`[data-beside="${v}"]:visible`).first()
  const beside = (p) => p.locator('aside.beside:visible')
  const main = (p) => p.locator('.console-main:visible')

  await part('every page', async () => {
    for (const simple of [true, false]) {
      await kit.api('/settings', { simple }, 'PATCH')
      const { ctx, p, errors } = await page(b, kit.url)
      const today = p.locator('.topbar .meet-chip')
      const xs = []
      for (const [name, go] of [['Home', () => send(p, 'bridge-open-agent', { paneId: 'view:home' })], ['an agent', () => openAgent(p, shop)], ['Meetings', () => send(p, 'bridge-open-agent', { paneId: 'view:meetings' })]]) {
        await p.waitForSelector('.rail-nav-btn', { timeout: 30000 }); await go(); await p.waitForTimeout(500)
        xs.push(Math.round((await box(today))?.x || -1))
        ok(!(await p.locator('.strip-btn, .dock.is-min').count()), `${simple ? 'Simple' : 'Everything'}, ${name}: no strip of icons at the right`)
      }
      ok(xs[0] > 0 && xs.every((x) => x === xs[0]), `${simple ? 'Simple' : 'Everything'}: Today's button is in the same place on each`, xs)
      if (!simple) { await openAgent(p, shop); ok(await p.locator('#today').isVisible(), 'a window that had Today open by the Layout setting still has it') }
      ok(!errors.length, 'no page errors', errors); await ctx.close()
    }
    await kit.api('/settings', { simple: true }, 'PATCH')
  })

  await part('an agent', async () => {
    const { ctx, p, errors } = await page(b, kit.url)
    const asked = []; p.on('request', (r) => { if (/\/(diff|changes|pr)(\?|$)/.test(r.url())) asked.push(r.url()) })
    await p.waitForSelector('.rail-nav-btn', { timeout: 30000 }); await openAgent(p, shop)
    ok(await until(async () => /2/.test(await btn(p, 'changes').innerText()), 40000, 500), 'Changes says how many files changed', await btn(p, 'changes').innerText())
    ok(await btn(p, 'changes').getAttribute('aria-expanded') === 'false' && !asked.length, 'closed, it asks for nothing', asked)
    await p.locator(`textarea[data-composer="${shop}"]`).fill('half a message')
    // The first time also fetches the view's code; the time is the next one's.
    await btn(p, 'changes').click(); await p.locator('.beside .viewer-body').first().waitFor({ timeout: 15000 })
    ok(await main(p).isVisible() && await wide(main(p)) >= CHAT_MIN, 'Changes opens beside the chat', await wide(main(p)))
    ok(await p.locator(`textarea[data-composer="${shop}"]`).inputValue() === 'half a message', 'with the message being written still there')
    ok(await btn(p, 'changes').getAttribute('aria-expanded') === 'true', 'its button says it\'s open')
    await p.locator('.beside .tree-row', { hasText: 'the-page-that-lists' }).click(); await until(() => p.locator('.beside .viewer-body', { hasText: 'a very long line' }).count(), 8000, 200)
    const fit = await p.evaluate(() => { const a = document.querySelector('.beside'); const r = a.getBoundingClientRect(); const inn = (s) => [...a.querySelectorAll(s)].every((e) => { const x = e.getBoundingClientRect(); return x.left >= r.left - 1 && x.right <= r.right + 1 && x.bottom <= r.bottom + 1 }); return { page: document.documentElement.scrollWidth <= innerWidth, side: a.scrollWidth <= a.clientWidth + 1, code: [...a.querySelectorAll('.viewer-body')].some((e) => e.scrollWidth > e.clientWidth || [...e.querySelectorAll('*')].some((x) => x.scrollWidth > x.clientWidth + 20)), commit: a.querySelectorAll('.commit-box button').length >= 2 && inn('.commit-box button') && inn('.ship-box button'), over: a.querySelector('.commit-box').getBoundingClientRect().top >= a.querySelector('.viewer-body').getBoundingClientRect().bottom - 1 } })
    ok(fit.page && fit.side && fit.code, 'a long line scrolls in the code only', fit)
    ok(fit.commit && fit.over, 'commit and push are in view, and not over the diff', fit)
    await shot(p, `${tag}right-side-changes`)
    await btn(p, 'changes').click(); ok(!(await beside(p).count()), 'its button closes it')
    const ms = await p.evaluate(() => new Promise((res) => { const el = [...document.querySelectorAll('[data-beside="changes"]')].find((x) => x.offsetParent); const t = performance.now(); el.click(); const look = () => (document.querySelector('.beside .beside-body > *') ? requestAnimationFrame(() => res(performance.now() - t)) : requestAnimationFrame(look)); look() }))
    ok(ms < 100, 'opened again, it draws within 100 ms', Math.round(ms))

    // Dragged, by keys, and put back.
    const grip = p.locator('.beside-grip .handle')
    const first = await wide(beside(p))
    const g = await box(grip); await p.mouse.move(g.x + g.width / 2, g.y + 200); await p.mouse.down(); await p.mouse.move(g.x + g.width / 2 + 60, g.y + 200, { steps: 6 }); await p.mouse.up()
    const dragged = await wide(beside(p))
    ok(Math.abs(first - 60 - dragged) <= 4, 'dragged 60 px, it is 60 px narrower', { first, dragged })
    const g2 = await box(grip); await p.mouse.move(g2.x + g2.width / 2, g2.y + 200); await p.mouse.down(); await p.mouse.move(100, g2.y + 200, { steps: 6 }); await p.mouse.up()
    ok(await wide(main(p)) >= CHAT_MIN, 'dragged all the way, the chat keeps its least width', await wide(main(p)))
    await grip.focus(); const was = await wide(beside(p)); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(150)
    const keyed = await wide(beside(p)); ok(keyed < was, 'the arrows size it too', { was, keyed })
    await openAgent(p, billing); await btn(p, 'files').click(); await p.waitForTimeout(300)
    ok(await beside(p).getAttribute('data-view') === 'files' && Math.abs(await wide(beside(p)) - first) <= 3, 'another agent has its own open, at its own width', await wide(beside(p)))
    await openAgent(p, shop); await p.waitForTimeout(300)
    ok(await beside(p).getAttribute('data-view') === 'changes' && await wide(beside(p)) === keyed, 'and the first is as it was left')
    await p.reload(); await p.waitForSelector('.rail-nav-btn', { timeout: 30000 }); await openAgent(p, shop); await beside(p).waitFor({ timeout: 15000 })
    ok(await beside(p).getAttribute('data-view') === 'changes' && await wide(beside(p)) === keyed, 'after a reload too', [await wide(beside(p)), keyed])
    await grip.dblclick(); await p.waitForTimeout(200); ok(Math.abs(await wide(beside(p)) - first) <= 3, 'a double-click puts its width back', [await wide(beside(p)), first])

    // Escape, full size, and the terminal key.
    const commit = p.locator('.beside .commit-box textarea')
    await commit.fill('Say more about orders'); await commit.press('Escape'); ok(await beside(p).isVisible(), 'Escape in words being typed leaves it open')
    await p.locator('.beside .tree-row').first().focus(); await p.keyboard.press('Escape'); await p.waitForTimeout(200)
    ok(!(await beside(p).count()) && await p.evaluate((id) => document.activeElement?.dataset?.composer === id, shop), 'Escape elsewhere in it closes it, and the keyboard is in the message box')
    await btn(p, 'changes').click(); await commit.waitFor({ timeout: 8000 }); ok(await commit.inputValue() === 'Say more about orders', 'a commit message being written is there when it opens again')
    await p.locator('.console .seg [role=tab]:visible', { hasText: 'Chat' }).first().focus(); await p.keyboard.press('Control+Backquote'); await p.waitForTimeout(500)
    ok(await beside(p).isVisible() && await p.locator('.console-main .term-wrap').first().isVisible(), 'Ctrl+` shows the terminal, with Changes still beside it')
    await p.keyboard.press('Control+Backquote'); await p.waitForTimeout(300)
    await p.locator('.beside-head [aria-label="Changes: full size"]').click(); await p.waitForTimeout(300)
    ok(!(await main(p).count()) && await p.locator('.beside-back').isVisible(), 'full size, it has the chat\'s place, with the way back')
    await shot(p, `${tag}right-side-full`)
    await p.locator('.beside-back').click(); await p.waitForTimeout(200); ok(await main(p).isVisible() && !(await beside(p).count()), 'and goes back to the chat')
    ok(await showView(p, shop, 'files', { path: 'README.md' }), 'a link to a file opens it beside the chat'); ok(await main(p).isVisible(), 'with the chat there')
    await btn(p, 'files').click(); asked.length = 0; await p.waitForTimeout(6000); ok(!asked.length, 'closed again, nothing is asked for', asked)
    ok(!errors.length, 'no page errors', errors); await ctx.close()
    // A notification's link to a file, on a computer so busy that the agent's page isn't there yet when
    // its Files is told of it: said before anyone listens.
    const late = await page(b, `${kit.url}/?agent=${encodeURIComponent(billing)}&file=README.md`, { before: (c) => c.addInitScript(() => addEventListener('cc-set-view', (e) => e.stopImmediatePropagation())) })
    ok(await late.p.locator('.beside .viewer .crumbs b', { hasText: 'README.md' }).waitFor({ timeout: 15000 }).then(() => true, () => false), 'a notification\'s link opens its file beside the chat, however late the agent\'s page is')
    await late.ctx.close()
    // And with its Files left at a Place, whose list isn't here yet as the link opens.
    const away = await page(b, `${kit.url}/?agent=${encodeURIComponent(billing)}&file=README.md`, { store: { 'cc-files-where': { [`here\nagent:${billing}`]: { place: 'not-here-yet', at: Date.now() } } } })
    await away.p.locator('.beside .files-view').first().waitFor({ timeout: 15000 })
    ok(await away.p.locator('.beside .viewer .crumbs b', { hasText: 'README.md' }).waitFor({ timeout: 10000 }).then(() => true, () => false), 'and with its Files left at a Place')
    await away.ctx.close()
  })

  await part('narrow', async () => {
    const { ctx, p, errors } = await page(b, kit.url, { width: 1100 })
    await p.waitForSelector('.rail-nav-btn', { timeout: 30000 }); await openAgent(p, shop); await btn(p, 'changes').click(); await p.waitForTimeout(500)
    ok(await wide(main(p)) >= CHAT_MIN && await wide(beside(p)) >= BESIDE_MIN, 'at 1100: the chat and Changes both have room', [await wide(main(p)), await wide(beside(p))])
    await p.setViewportSize({ width: 920, height: 900 }); await p.waitForTimeout(400)
    ok(await main(p).isVisible() && await wide(beside(p)) >= BESIDE_MIN, 'at 920 both still fit, the sidebar folded', [await wide(main(p)), await wide(beside(p))])
    await p.locator('.topbar .rail-btn').click(); await p.waitForTimeout(600)
    ok(await wide(p.locator('.console-split')) < CHAT_MIN + BESIDE_MIN && await main(p).isVisible() && !(await beside(p).count()) && await btn(p, 'changes').getAttribute('aria-expanded') === 'false', 'the sidebar opened there: Changes goes, and the chat is never covered by itself')
    await btn(p, 'changes').click(); await p.waitForTimeout(300)
    ok(!(await main(p).count()) && await p.locator('.beside-back').isVisible(), 'pressed there, Changes has the chat\'s place, with the way back')
    await shot(p, `${tag}right-side-920`)
    await p.locator('.beside-back').click(); await p.waitForTimeout(300); ok(await main(p).isVisible(), 'which goes back to the chat')
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing wider than the window')
    ok(!errors.length, 'no page errors', errors); await ctx.close()
  })

  await part('Today', async () => {
    const { ctx, p, errors } = await page(b, kit.url, { store: { 'cc-layout': { railW: 232, railOpen: true, dockW: 380, dockMin: false, max: null } } })
    const today = p.locator('.topbar .meet-chip')
    await p.waitForSelector('.rail-nav-btn', { timeout: 30000 }); await openAgent(p, shop)
    ok(await p.locator('.today-moved').innerText().catch(() => '') === 'Today has moved here', 'someone who had the strip is told where Today went')
    await shot(p, `${tag}right-side-moved`)
    const said = await p.evaluate(() => { const r = (q) => document.querySelector(q)?.getBoundingClientRect(); const m = r('.today-moved'); const bar = r('.topbar'); const tab = r('.ws-tabs'); return { in: !!m && m.top >= bar.top && m.bottom <= bar.bottom, clear: !!tab && document.elementsFromPoint(m.left + m.width / 2, tab.top + tab.height / 2).every((e) => !e.closest('.topbar')) } })
    ok(said.in && said.clear, 'in its button\'s own words: nothing lies over the tabs under it', said)
    await p.setViewportSize({ width: 920, height: 800 }); await p.waitForTimeout(500)
    ok(await today.evaluate((e) => e.innerText.trim()).then((x) => x === '' || x === 'Today' || x === 'Today has moved here') && await p.evaluate(() => { const b = document.querySelector('.topbar'); return b.scrollWidth <= b.clientWidth }), 'and the bar still fits a narrow window', await today.innerText())
    await shot(p, `${tag}right-side-moved-920`)
    await p.setViewportSize({ width: 1440, height: 900 }); await p.waitForTimeout(500)
    await today.click(); await p.locator('#today').waitFor({ timeout: 5000 })
    ok(await today.getAttribute('aria-expanded') === 'true' && await main(p).isVisible() && !(await p.locator('.today-moved').count()), 'its button opens it beside the chat, and the line is gone')
    await today.click(); await p.waitForTimeout(200); ok(!(await p.locator('#today').count()), 'and closes it')
    await send(p, 'bridge-open-agent', { paneId: 'view:home' }); await p.waitForTimeout(400); await today.click(); await p.waitForTimeout(300)
    ok(await p.locator('#today').isVisible() && await p.locator('.hm-head').isVisible(), 'on Home it opens beside Home')
    await p.locator('#today [aria-label*="lose"]').first().click(); await p.waitForTimeout(200); ok(!(await p.locator('#today').count()) && await p.locator('.hm-head').isVisible(), 'and its Close leaves Home')
    await p.reload(); await p.waitForSelector('.rail-nav-btn', { timeout: 30000 }); await p.waitForTimeout(500); ok(!(await p.locator('.today-moved').count()), 'the line isn\'t said again')
    ok(!errors.length, 'no page errors', errors); await ctx.close()
    const n = await page(b, kit.url); await n.p.waitForSelector('.rail-nav-btn', { timeout: 30000 }); await n.p.waitForTimeout(500)
    ok(!(await n.p.locator('.today-moved').count()), 'someone new is never told'); await n.ctx.close()
  })

  await part('a phone, and Settings', async () => {
    const { ctx, p } = await page(b, kit.url, { phone: true })
    await send(p, 'bridge-open-agent', { paneId: shop }); await p.locator(`textarea[data-composer="${shop}"]`).waitFor({ state: 'attached', timeout: 30000 })
    ok(!(await p.locator('.beside-tabs, aside.beside').count()), 'a phone has no buttons for beside')
    ok(await showView(p, shop, 'changes') && await p.locator('.console [role=tab][aria-selected=true]', { hasText: 'Changes' }).count() === 1, 'its Changes is a view, as before'); await ctx.close()
    const s = await page(b, kit.url); await s.p.waitForSelector('.rail-nav-btn', { timeout: 30000 }); await send(s.p, 'bridge-open-settings', { at: 'you' }); await s.p.waitForTimeout(1200)
    ok(!(await s.p.locator('[data-setting="layout"]').count()), 'Settings has no Layout'); await s.ctx.close()
  })
} catch (e) { ok(false, `crashed: ${e.stack}`) } finally { await b.close(); kit.stop() }
process.exit(done().fail ? 1 : 0)
