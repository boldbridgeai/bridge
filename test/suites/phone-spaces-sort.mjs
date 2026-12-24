// Mobile Agents: Spaces bar, grouping (Status / Space / None), sorting (Needs you / Recent / Name / Space),
// and visible device switcher affordance (.mc-chip caret + menu) on phone widths (390 and 320 px).
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, shot, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('phone-spaces-sort')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const kit = await startKit('phone-spaces-sort')
const { b } = await browser()

try {
  await kit.api('/setup', { name: 'Tester' })
  kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  await kit.api('/agents/catalog')
  const dirA = path.join(kit.home, 'code', 'alpha')
  const dirB = path.join(kit.home, 'code', 'beta')
  fs.mkdirSync(dirA, { recursive: true })
  fs.mkdirSync(dirB, { recursive: true })

  await kit.api('/agents/launch', { kind: 'claude', cwd: dirA, label: 'Zebra', newSpace: 'Alpha', prompt: 'ask approve release' })
  await kit.api('/agents/launch', { kind: 'claude', cwd: dirB, label: 'Apple', newSpace: 'Beta', prompt: 'say hello' })
  await until(async () => (await kit.api('/fleet')).agents.filter((a) => !a.chief).length >= 2, 40000)

  await part('device switcher caret and menu on mobile', async () => {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true })
    await p.waitForSelector('.topbar .mc-chip', { timeout: 15000 })
    const caretVis = await p.locator('.topbar .mc-chip .mc-caret').isVisible()
    ok(caretVis, '390px: device switcher shows visible dropdown caret')
    await p.locator('.topbar .mc-chip').click()
    await p.waitForSelector('.mc-menu', { timeout: 5000 })
    const menuText = await p.locator('.mc-menu').innerText()
    ok(/Your Devices/i.test(menuText) && /Link a device/i.test(menuText), '390px: tapping device switcher opens Your Devices menu', menuText)
    await p.keyboard.press('Escape')

    // At 320px, caret & name collapse cleanly so the top bar never overflows horizontally.
    await p.setViewportSize({ width: 320, height: 700 })
    await sleep(150)
    const overflow320 = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    ok(overflow320 <= 1, '320px: top bar stays within viewport with no horizontal overflow', overflow320)
    ok(!errors.length, 'no page errors on device switcher check', errors)
    await ctx.close()
  })

  await part('mobile Agents: Spaces, grouping, and sort', async () => {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true })
    await p.locator('.tabbar button', { hasText: 'Agents' }).click()
    await p.waitForSelector('.board-spaces .bspace-chip', { timeout: 15000 })
    await sleep(250)

    const spaceChips = await p.$$eval('.board-spaces .bspace-chip', (xs) => xs.map((x) => x.innerText.replace(/\s+/g, ' ').trim()))
    ok(spaceChips.some((x) => /All spaces/.test(x)) && spaceChips.some((x) => /Alpha/.test(x)) && spaceChips.some((x) => /Beta/.test(x)),
      'mobile Agents shows All spaces plus each workspace chip', spaceChips)

    // Group and Sort are under the page's ⋯.
    const arrange = async (on) => {
      if (on) { await p.locator('.m-acts-more').click(); await p.locator('.menu .menu-item', { hasText: 'Group and sort' }).click(); await p.waitForSelector('.board-controls') } else await p.locator('.mt-dialog .btn', { hasText: 'Done' }).click()
    }
    ok((await p.locator('.board-controls').count()) === 0, 'Group and Sort take no room over the agents')
    await arrange(true)
    // 16px+ font size on mobile Group & Sort selects (prevents iOS auto-zoom)
    const selectSizes = await p.$$eval('.board-controls select', (xs) => xs.map((x) => parseFloat(getComputedStyle(x).fontSize)))
    ok(selectSizes.length === 2 && selectSizes.every((sz) => sz >= 16), 'Group and Sort selects are >= 16px on phone', selectSizes)

    // Group by Space
    await p.selectOption('.board-group-select', 'space')
    await sleep(150)
    const spaceGroups = await p.$$eval('.board-group[data-space-group] .bgroup-head', (xs) => xs.map((x) => x.innerText.replace(/\s+/g, ' ').trim()))
    ok(spaceGroups.some((x) => /Alpha/.test(x)) && spaceGroups.some((x) => /Beta/.test(x)), 'Group by Space renders workspace section headers', spaceGroups)
    await shot(p, 'phone-agents-spaces-grouped')

    // Sort by Name (A-Z) with Group = None
    await p.selectOption('.board-group-select', 'none')
    await p.selectOption('.board-sort-select', 'name')
    await sleep(150)
    const titlesAZ = await p.$$eval('.board-grid .tile-title', (xs) => xs.map((x) => x.innerText.trim()))
    ok(titlesAZ.length >= 2 && titlesAZ[0].localeCompare(titlesAZ[1]) <= 0, 'Sort by Name orders agents A-Z', titlesAZ)

    await arrange(false)
    // Filter by Space (Beta)
    await p.locator('.board-spaces .bspace-chip', { hasText: 'Beta' }).click()
    await sleep(150)
    const betaTitles = await p.$$eval('.board-grid .tile-title', (xs) => xs.map((x) => x.innerText.trim()))
    ok(betaTitles.length === 1 && /Apple/.test(betaTitles[0]), 'tapping Beta space chip filters to Beta agents only', betaTitles)

    // Create a new Space directly from mobile
    await p.locator('.board-spaces .bspace-add').click()
    await p.fill('.bspace-new input', 'Gamma')
    await p.click('.bspace-new button[type="submit"]')
    await until(async () => (await p.$$eval('.board-spaces .bspace-chip', (xs) => xs.map((x) => x.innerText))).some((x) => /Gamma/.test(x)), 10000)
    const afterAdd = await p.$$eval('.board-spaces .bspace-chip', (xs) => xs.map((x) => x.innerText.replace(/\s+/g, ' ').trim()))
    ok(afterAdd.some((x) => /Gamma/.test(x)), 'creating a new Space from mobile adds it to the Spaces strip', afterAdd)

    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    ok(overflow <= 1, '390px: Agents screen with Spaces/Group/Sort has zero horizontal overflow', overflow)
    await arrange(true)
    // At 320px, Group/Sort labels collapse to icons so the 16px selects fit without clipping or overflow.
    await p.setViewportSize({ width: 320, height: 700 })
    await sleep(150)
    const narrow = await p.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      labelsHidden: [...document.querySelectorAll('.board-ctrl-label')].every((e) => getComputedStyle(e).display === 'none'),
      selectSizes: [...document.querySelectorAll('.board-controls select')].map((e) => parseFloat(getComputedStyle(e).fontSize)),
    }))
    ok(narrow.overflow <= 1 && narrow.labelsHidden && narrow.selectSizes.every((s) => s >= 16), '320px: Group/Sort controls hide redundant labels and keep >= 16px selects with zero overflow', narrow)
    ok(!errors.length, 'no page errors on mobile Spaces/Group/Sort', errors)
    await ctx.close()
  })
} finally {
  await b.close()
  await kit.stop()
}

process.exit(done().fail ? 1 : 0)
