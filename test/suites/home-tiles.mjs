// Home's tiles (shared/homelayout.js, src/components/tiles/Grid.jsx, server/home.js), in the browser named
// by BRIDGE_TEST_BROWSER.
//   Without a server: a used computer's Home and a new install's; a kept arrangement made whole (only
//   known tiles, each once, sizes within each tile's limits, a widget deleted since left out); one
//   kept before tiles carried over whole (its order and hidden sections the five tiles', the new
//   tiles in their default places); a tile adding itself once, the first time it has something, and
//   never one you hid; moved among tiles not shown here; the grid's columns at five widths, in
//   Comfortable and Compact and on a phone. Kept: one for the computer's window and one for each phone
//   (a phone's starting from the one phones shared), after Bridge AI starts again, Reset back to how
//   it started.
//   In the app (a computer, 1440 px): a new install's Home; Edit Home with the cells showing; a tile
//   dragged to a new place, and its corner dragged to resize it, showing its size, never past its
//   limits; packed densely, so a small tile fills the hole a wide one leaves; arrows move the tile in
//   focus, Shift and arrows resize it, Delete takes it off, each said for a screen reader; Add puts it
//   back; all of it kept on the computer after a reload, and a phone's apart from it; with Reduce
//   Motion nothing springs. The columns at 1920, 1440, 1100, 800 and 375 px, no tile narrower than
//   190 px in Comfortable. A computer's arrangement from before tiles, carried over. The sidebar with
//   Home on: Home, Chief of Staff, Meetings and spaces, Tools pinned back from its tile and unpinned;
//   with Home off, every place has its row. This Week adding itself only once something this week has a
//   cost (an answer through an API key at a known price), not for an agent on a plan.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, shot, OUT, TEST } from '../lib/harness.mjs'
import { whole, gridOf, looksOf, moveTo, simpler, USED, FRESH, DEFAULT_SIDEBAR, TILE, isDefault, clampSize } from '../../shared/homelayout.js'
import { BUNDLED_CATALOG } from '../../shared/model-catalog.js'

const { ok, done } = checks('home-tiles')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }

// ---------- the layout (no server) ----------
ok(whole(null).tiles.join() === USED.join() && whole(null, { fresh: true }).tiles.join() === 'now,needs,start,tools,studio,meetings', 'a used computer\'s Home, and a new install\'s: Now, Needs You, Start an Agent, Tools, Studio and Meetings (Make a Widget is the dashed tile after them)', [whole(null).tiles, whole(null, { fresh: true }).tiles])
ok(whole(null).sidebar.join() === DEFAULT_SIDEBAR.join() && whole(null, { fresh: true }).sidebar.join() === 'studio,tools,away', 'the sidebar defaults to Studio, Tools and Devices pinned', [whole(null).sidebar, whole(null, { fresh: true }).sidebar])
const made = whole({ tiles: ['now', 'needs', 'now', 'bogus', 'w:gone', 'w:kept', 'tools'], size: { needs: [9, 0], tools: [3, 3], pdf: [4, 4], 'w:kept': [1, 1] }, hidden: ['issues', 'now', 'nope'], sidebar: ['tools', 'meetings'] }, { widgets: { 'w:kept': { view: 'list', size: [2, 2] } } })
ok(made.tiles.join() === 'now,needs,w:kept,tools' && made.hidden.join() === 'issues' && made.sidebar.join() === 'tools', 'a kept one made whole: known tiles once each, a widget deleted since left out, only places that can be pinned', made)
ok(made.size.needs.join() === '4,1' && made.size.tools.join() === '3,3' && made.size['w:kept'].join() === '2,1' && clampSize('pdf', [4, 4]).join() === '1,1', 'each size within its tile\'s limits (a list widget at least two wide; PDF one cell)', made.size)
const old = whole({ order: ['coming', 'waiting', 'away', 'ready', 'chief'], hidden: ['chief'] })
ok(old.tiles.slice(0, 5).join() === 'now,coming,needs,away,ready' && old.hidden.join() === 'chief' && ['todos', 'issues', 'meetings', 'tools'].every((x) => old.tiles.includes(x)), 'one kept before tiles: its order and hidden sections are the five tiles\' order and hidden ones, the new tiles in their default places', old)
const grew = whole({ tiles: ['now', 'needs', 'start', 'tools'], hidden: ['ready'] }, { has: ['ready', 'issues', 'meetings'] })
ok(grew.tiles.join() === 'now,needs,issues,start,tools,meetings' && grew.added.join() === 'issues,meetings', 'a tile adds itself once, in its default place, the first time it has something; one you hid never comes back by itself', grew)
ok(whole({ tiles: grew.tiles, hidden: [] }, { has: ['issues'] }).added.length === 0, 'and once there, it isn\'t added again')
ok(moveTo(['now', 'pdf', 'needs', 'tools'], 'tools', 0, ['now', 'needs', 'tools']).join() === 'tools,now,pdf,needs', 'moved among the tiles shown, one not shown here (PDF) stays after the one it followed')
const widths = [[1920, 6], [1440, 6], [1100, 5], [800, 3], [400, 2]]
const cols = widths.map(([w]) => gridOf(w).cols)
ok(cols.join() === widths.map(([, c]) => c).join() && widths.every(([w]) => gridOf(w).colW >= 190 || gridOf(w).cols === 2), 'columns: as many as fit at 190 px each, up to six, more as the window grows and never smaller tiles', cols)
ok(gridOf(1100, { compact: true }).cols === 6 && gridOf(375, { phone: true }).cols === 2 && gridOf(375, { phone: true }).gap === 12 && gridOf(1440).gap === 18, 'Compact fits more (140 px each), a phone two across; gaps 18 px, 12 in Compact and on a phone')
ok(widths.every(([w]) => { const g = gridOf(w); return g.rh >= 116 && g.rh <= 150 }) && [600, 1400].every((w) => { const g = gridOf(w, { compact: true }); return g.rh >= 92 && g.rh <= 116 }), 'rows 0.66 of a column, from 116 to 150 px (Compact 92 to 116)')
const lk = looksOf([4, 2], gridOf(800))
ok(lk.w === 3 && lk.roomy && looksOf([2, 1], gridOf(1440)).roomy && !looksOf([1, 1], gridOf(1440)).roomy, 'a tile wider than the grid is drawn at its width; roomy from 370 px', lk)
// Narrow: under 170 px on a computer (a column of 190 to 210 px isn't), and a phone's column under 210.
ok([1100, 1250, 820].every((w) => !looksOf([1, 1], gridOf(w)).narrow) && looksOf([1, 1], gridOf(1000, { compact: true })).narrow === gridOf(1000, { compact: true }).colW < 170 && [358, 398, 288].every((w) => looksOf([1, 1], gridOf(w, { phone: true })).narrow) && !looksOf([2, 1], gridOf(358, { phone: true })).narrow, "narrow under 170 px on a computer, and a phone's one column under 210", [1100, 1250, 820].map((w) => gridOf(w).colW))

// Simple by default (3.29): a new install set up since setup asks what it's for starts with three
// tiles for that, each at its own size, and nothing adds itself; Make Home simpler gives a Home from
// before the same three, every other tile taken off.
{
  const of = (use) => whole(null, { fresh: true, simple: use }).tiles.join()
  ok(of('both') === 'needs,agents,now' && of('everything') === 'needs,agents,now' && of('agents') === 'needs,agents,start' && of('meetings') === 'needs,now,meetings' && of('nonsense') === 'needs,agents,now', 'a new install set up since setup asks: Needs You, your agents and your next meeting (Now); Start an Agent for agents alone, Meetings for meetings alone', ['both', 'everything', 'agents', 'meetings'].map(of))
  const s0 = whole(null, { fresh: true, simple: 'both' })
  ok(!Object.keys(s0.size).length && isDefault(s0, true, 'both') && !isDefault(s0, true) && s0.still === true, 'each at its own size; that is its default (Reset has nothing to do)', s0)
  const kept = whole({ tiles: ['needs', 'agents'], hidden: [] }, { fresh: true, simple: 'both', has: ['ready', 'issues', 'meetings', 'usage', 'agents', 'coming'] })
  ok(kept.tiles.join() === 'needs,agents' && !kept.added.length, 'nothing adds itself to a simple Home, arranged or not: the rest is in Add', kept)
  const made = simpler(whole(null), 'both')
  ok(made.tiles.join() === 'needs,agents,now' && USED.filter((x) => !made.tiles.includes(x)).every((x) => made.hidden.includes(x)) && made.still && whole(made, { has: ['issues', 'ready'] }).added.length === 0 && whole(made).still, 'Make Home simpler: the three, every other tile it had taken off, and nothing adds itself after (kept still)', made)
  ok(simpler(whole(null, { fresh: true }), 'agents').tiles.join() === 'needs,agents,start', 'made simpler for agents alone: Start an Agent in place of Now')
}

// The computer keeps it: one for its window, one for each phone.
const scratch = path.join(OUT, 'kits', `home-tiles-unit-${process.pid}`)
fs.rmSync(scratch, { recursive: true, force: true })
fs.mkdirSync(path.join(scratch, 'data', 'cache'), { recursive: true })
fs.writeFileSync(path.join(scratch, 'data', 'cache', 'home.json'), JSON.stringify({ pins: {}, layouts: { phone: { order: ['ready', 'waiting'], hidden: ['away'] } } }))
const was = process.env.BRIDGE_HOME
process.env.BRIDGE_HOME = path.join(scratch, 'data')
const homeJs = await import('../../server/home.js')
if (was === undefined) delete process.env.BRIDGE_HOME; else process.env.BRIDGE_HOME = was
{
  const list = { items: async () => [] }
  const mk = () => homeJs.make({ waiting: list, tasks: { list: () => ({ items: [] }) }, meetings: { list: () => [] }, unsent: () => [], boards: { list: async () => ({ boards: [] }) }, chief: async () => null })
  const h = mk()
  const l0 = h.layouts()
  ok(l0.computer.tiles.join() === USED.join() && l0.phone.tiles.slice(0, 5).join() === 'now,ready,coming,chief,needs' && l0.phone.hidden.join() === 'away', 'a computer that had a kept arrangement starts with the used Home; the phones\' one from before tiles carried over', l0)
  h.layout('phone', { tiles: ['tools', 'now'], size: { now: [2, 1] } }, { device: 'iphone-1' })
  const mine = h.layouts({ device: 'iphone-1' }).phone
  const other = h.layouts({ device: 'iphone-2' }).phone
  ok(mine.tiles.join() === 'tools,now' && mine.size.now.join() === '2,1' && other.tiles.slice(0, 5).join() === 'now,ready,coming,chief,needs', 'each phone keeps its own: another phone still has the one phones shared', { mine, other })
  h.layout('computer', { tiles: ['needs', 'now'], hidden: ['tools'], sidebar: ['studio'] })
  await sleep(700)
  const again = mk().layouts({ device: 'iphone-1' })
  ok(again.computer.tiles.join() === 'needs,now' && again.computer.sidebar.join() === 'studio' && again.phone.tiles.join() === 'tools,now', 'kept when Bridge AI starts again', again)
  h.layout('computer', { reset: true })
  const reset = h.layouts().computer
  ok(isDefault(reset) && reset.sidebar.join() === 'studio', 'Reset: back to the Home it started with (what\'s pinned to the sidebar stays)', reset)
  // Make Home simpler: offered once to each Home from before 3.29 with more than three tiles.
  const offers = h.layouts({ device: 'iphone-2' })
  ok(offers.computer.simpler === 'offer' && offers.phone.simpler === 'offer' && !h.layouts({ device: 'iphone-1' }).phone.simpler, 'Make Home simpler is offered on a Home from before 3.29 with more than three tiles (not one with two)', offers)
  const made = h.layout('computer', { simpler: 'make' }).layouts.computer
  ok(made.tiles.join() === 'needs,agents,now' && made.simpler === 'made' && made.still && made.sidebar.join() === 'studio' && made.hidden.includes('tools'), 'made simpler: the three tiles, the rest taken off, the sidebar as it was, and Undo offered', made)
  h.layout('computer', { tiles: ['agents', 'needs', 'now'] })
  ok(h.layouts().computer.simpler === 'made' && h.layouts().computer.still, 'arranged after: still undoable, and still nothing adds itself', h.layouts().computer)
  const back = h.layout('computer', { simpler: 'undo' }).layouts.computer
  ok(back.tiles.join() === USED.join() && !back.still && !back.simpler && back.sidebar.join() === 'studio', 'Undo: the Home it had, as it had it, and no offer again', back)
  let threw = null
  try { h.layout('computer', { simpler: 'undo' }) } catch (e) { threw = e.message }
  ok(/no Home from before/.test(threw || ''), 'Undo twice says there\'s nothing to put back', threw)
  h.layout('phone', { simpler: 'no' }, { device: 'iphone-2' })
  ok(!h.layouts({ device: 'iphone-2' }).phone.simpler && h.layouts({ device: 'iphone-3' }).phone.simpler === 'offer', 'No Thanks on one phone: that one isn\'t asked again; another phone still is', h.layouts({ device: 'iphone-3' }).phone)
  h.layout('phone', { simpler: 'make' }, { device: 'iphone-3' })
  h.layout('phone', { simpler: 'ok' }, { device: 'iphone-3' })
  const okd = h.layouts({ device: 'iphone-3' }).phone
  ok(okd.tiles.join() === 'needs,agents,now' && !okd.simpler, 'made simpler and OK\'d: Undo goes, the simple Home stays', okd)
  await sleep(700)
  // A new computer: set up since setup asks, the simple Home for it, and nothing offered; set up
  // before it asked (3.26 to 3.28), the six tiles it had, and the offer.
  fs.rmSync(path.join(scratch, 'data', 'cache', 'home.json'), { force: true })
  const asked = homeJs.make({ waiting: list, tasks: { list: () => ({ items: [] }) }, meetings: { list: () => [] }, unsent: () => [], boards: { list: async () => ({ boards: [] }) }, chief: async () => null, use: () => 'agents' }).layouts({ has: ['issues', 'usage'] })
  ok(asked.computer.tiles.join() === 'needs,agents,start' && asked.phone.tiles.join() === 'needs,agents,start' && !asked.computer.simpler, 'a new computer set up for agents: Needs You, Agents and Start an Agent on the computer and the phone, nothing added by itself, nothing offered', asked)
  await sleep(700)
  fs.rmSync(path.join(scratch, 'data', 'cache', 'home.json'), { force: true })
  const before = homeJs.make({ waiting: list, tasks: { list: () => ({ items: [] }) }, meetings: { list: () => [] }, unsent: () => [], boards: { list: async () => ({ boards: [] }) }, chief: async () => null, offer: () => false }).layouts()
  ok(before.computer.tiles.join() === FRESH.join() && !before.computer.simpler, 'one set up before setup asked keeps the six tiles it had (and with the offer turned off, as in the tests, none)', before)
  await sleep(700)
}

// ---------- in the app ----------
const kit = await startKit('home-tiles', { config: { home: { on: true } } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const tilesOf = (p) => p.$$eval('.ht-grid > [data-tile]', (xs) => xs.map((x) => x.dataset.tile))
const rectOf = (p, id) => p.$eval(`[data-tile="${id}"]`, (x) => { const r = x.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } })
const layout = async (which = 'computer') => (await kit.api('/home')).layouts[which]
try {
  await kit.api('/setup', { name: 'Tester' })
  await part('a computer', async () => {
    const { ctx, p, errors } = await page(b, kit.url, { width: 1440, height: 1000 })
    await p.waitForSelector('.ht-grid [data-tile]', { timeout: 20000 })
    ok((await tilesOf(p)).join() === 'now,needs,start,tools,studio,meetings' && (await p.$('.ht-make')), 'a new install\'s Home, set up before setup asked what it\'s for (3.26 to 3.28): Now, Needs You, Start an Agent, Tools, Studio and Meetings, and Make a Widget after them', await tilesOf(p))
    const sizes = await p.$$eval('.ht-grid > [data-tile]', (xs) => xs.map((x) => `${x.dataset.tile}:${x.style.gridColumn}/${x.style.gridRow}`))
    ok(sizes.join() === 'now:span 2/span 2,needs:span 2/span 2,start:span 2/span 1,tools:span 1/span 1,studio:span 1/span 1,meetings:span 1/span 1', 'each at its default size', sizes)
    await shot(p, `${tag}home-tiles-new`)
    // Edit Home: the cells show, each tile gets − and a corner.
    await p.click('.hm-menu-btn'); await p.click('.hm-acts .menu-item:has-text("Edit Home")')
    await p.waitForSelector('.ht-wrap.editing .ht-cells i')
    ok((await p.$$('.ht-x')).length === 6 && (await p.$$('.ht-rz')).length === 6, 'Edit Home: each tile gets − to take it off and a corner to resize it, and the grid\'s cells show')
    // Drag Tools onto Now's left half: it goes first, the others make room.
    const now = await rectOf(p, 'now')
    const tools = await rectOf(p, 'tools')
    await p.mouse.move(tools.x + tools.w / 2, tools.y + tools.h / 2)
    await p.mouse.down()
    await p.mouse.move(tools.x + tools.w / 2 - 30, tools.y + tools.h / 2, { steps: 4 })
    ok(!!(await p.$('.ht-float')), 'dragged, the tile follows the pointer')
    await p.mouse.move(now.x + 20, now.y + 30, { steps: 12 })
    await sleep(250)
    await p.mouse.up()
    await until(async () => (await tilesOf(p))[0] === 'tools', 5000)
    ok((await tilesOf(p)).join() === 'tools,now,needs,start,studio,meetings', 'dropped on Now\'s left half: Tools goes before it', await tilesOf(p))
    ok(!!(await until(async () => (await layout()).tiles.join() === 'tools,now,needs,start,studio,meetings', 8000)), 'kept on the computer', (await layout()).tiles)
    // Its corner: Needs You from 2 × 2 to 3 × 2, showing its size as it goes; never under its smallest.
    const settled = () => until(() => p.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.closest?.('.ht-grid')).length === 0), 3000, 40)
    const rzOf = (id) => p.$eval(`[data-tile="${id}"] .ht-rz`, (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
    await settled()
    const nd = await rectOf(p, 'needs')
    const rz1 = await rzOf('needs')
    const g = await p.$eval('.ht-wrap', (x) => ({ cols: +getComputedStyle(x).getPropertyValue('--cols'), gap: parseFloat(getComputedStyle(x).getPropertyValue('--gap')), rh: parseFloat(getComputedStyle(x).getPropertyValue('--rh')) }))
    const cw = (nd.w - g.gap) / 2
    await p.mouse.move(rz1.x, rz1.y)
    await p.mouse.down()
    await p.mouse.move(nd.x + nd.w + cw * 0.6, rz1.y, { steps: 10 })
    const showing = await p.$eval('[data-tile="needs"] .ht-sz', (x) => ({ text: x.textContent, shown: getComputedStyle(x).opacity }))
    ok(!!(await p.$('.ht-band')) && showing.text === '3 × 2', 'resizing: an outline follows the pointer and the tile snaps to whole cells, saying 3 × 2', showing)
    await p.mouse.up()
    ok(!!(await until(async () => (await layout()).size.needs?.join() === '3,2', 8000)), 'kept at 3 × 2', (await layout()).size)
    await settled()
    const nd2 = await rectOf(p, 'needs')
    const rz2 = await rzOf('needs')
    await p.mouse.move(rz2.x, rz2.y)
    await p.mouse.down()
    await p.mouse.move(nd2.x + 40, nd2.y + 30, { steps: 10 })
    await p.mouse.up()
    ok(!!(await until(async () => (await layout()).size.needs?.join() === '2,1', 8000)), 'dragged smaller than it goes: its smallest, 2 × 1', (await layout()).size)
    // The keyboard: Start an Agent in focus; arrows move it, Shift and arrows resize it, each said.
    await p.focus('[data-tile="start"]')
    await p.keyboard.press('ArrowLeft')
    await until(async () => (await tilesOf(p)).indexOf('start') === 2, 4000)
    await until(async () => !!(await p.textContent('.ht-said')), 3000, 50)
    const said = await p.textContent('.ht-said')
    ok((await tilesOf(p)).join() === 'tools,now,start,needs,studio,meetings' && /Start an Agent: place 3 of 6/.test(said), 'ArrowLeft moves it a place earlier, said for a screen reader', { tiles: await tilesOf(p), said })
    ok(await p.evaluate(() => document.activeElement?.dataset?.tile === 'start'), 'and the focus stays on it')
    await p.keyboard.press('Shift+ArrowRight')
    await until(async () => (await layout()).size.start?.join() === '3,1', 6000)
    await p.keyboard.press('Shift+ArrowDown')
    await until(async () => (await layout()).size.start?.join() === '3,2', 6000)
    await p.keyboard.press('Shift+ArrowDown')
    await until(async () => /as far as it goes/.test(await p.textContent('.ht-said')), 3000, 50)
    ok((await layout()).size.start.join() === '3,2' && /as far as it goes/.test(await p.textContent('.ht-said')), 'Shift and arrows resize it, but never past its largest (Start an Agent: 2 rows), saying so', [(await layout()).size.start, await p.textContent('.ht-said')])
    // Packed densely: a one-cell tile fills the hole a wide one leaves.
    await kit.api('/home-layout', { for: 'computer', tiles: ['now', 'needs', 'start', 'tools'], size: { now: [2, 2], needs: [g.cols - 2, 1], start: [g.cols > 4 ? 4 : g.cols, 1], tools: [1, 1] } })
    await p.reload()
    await p.waitForSelector('[data-tile="tools"]')
    const [n1, t1, s1] = [await rectOf(p, 'needs'), await rectOf(p, 'tools'), await rectOf(p, 'start')]
    ok(Math.abs(t1.y - (n1.y + n1.h + g.gap)) < 3 && t1.x >= n1.x - 1 && s1.y > t1.y, 'packed densely: Tools fills the place under Needs You that the wide Start an Agent couldn\'t, so nothing leaves a hole', { needs: n1, tools: t1, start: s1 })
    // Delete takes it off, and Add puts it back.
    await p.click('.hm-menu-btn'); await p.click('.hm-acts .menu-item:has-text("Edit Home")')
    await p.focus('[data-tile="tools"]')
    await p.keyboard.press('Delete')
    await until(async () => !(await tilesOf(p)).includes('tools'), 4000)
    await until(async () => /off Home/.test(await p.textContent('.ht-said')), 3000, 50)
    // (Kept on the computer once its save is in: under load that's a moment after the page shows it.)
    ok(/Tools is off Home\. It's under Add\./.test(await p.textContent('.ht-said')) && !!(await until(async () => (await layout()).hidden.includes('tools'), 5000)), 'Delete takes it off Home, saying where it went', await p.textContent('.ht-said'))
    await p.click('.hm-done')
    await p.click('.hm-add')
    await p.click('.hd [aria-label="Add Tools to Home"]')
    ok(!!(await until(async () => (await tilesOf(p)).includes('tools') && !(await layout()).hidden.includes('tools'), 6000)), 'Add puts it back')
    await p.reload()
    await p.waitForSelector('[data-tile="tools"]')
    ok((await tilesOf(p)).join() === 'now,needs,start,tools', 'all of it kept after a reload', await tilesOf(p))
    ok(!errors.filter((e) => !/access control checks/.test(e)).length, 'no page errors', errors)
    await ctx.close()
  })

  await part('reduce motion', async () => {
    const { ctx, p } = await page(b, kit.url, { width: 1440, height: 1000, before: (c) => c.addInitScript(() => { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => (/prefers-reduced-motion: reduce/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q)) }) })
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await p.waitForSelector('[data-tile="start"]')
    await p.click('.hm-menu-btn'); await p.click('.hm-acts .menu-item:has-text("Edit Home")')
    await p.focus('[data-tile="start"]')
    await p.keyboard.press('ArrowRight')
    await sleep(60)
    const moving = await p.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.closest?.('.ht-grid')).length)
    ok(moving === 0, 'with Reduce Motion, nothing springs', moving)
    await kit.api('/home-layout', { for: 'computer', tiles: ['now', 'needs', 'start', 'tools', 'studio', 'meetings'] })
    await ctx.close()
  })

  await part('widths', async () => {
    for (const [w, h] of [[1920, 1080], [1440, 900], [1100, 800], [800, 900], [375, 800]]) {
      const phone = w < 900
      const { ctx, p } = await page(b, kit.url, { width: w, height: h, ...(w === 375 ? { phone: true } : {}) })
      if (phone) { await p.waitForSelector('[role="tab"]', { timeout: 20000 }).catch(() => {}); await p.click('[role="tab"]:has-text("Home")').catch(() => {}) }
      await p.waitForSelector('.ht-grid [data-tile]', { timeout: 20000 })
      const m = await p.$eval('.ht-wrap', (x) => ({ width: x.clientWidth, cols: +x.style.getPropertyValue('--cols'), tool: document.querySelector('[data-tile="tools"]').getBoundingClientRect().width, scroll: document.documentElement.scrollWidth > window.innerWidth }))
      const want = gridOf(m.width, { phone }).cols
      ok(m.cols === want && (phone || m.tool >= 190) && !m.scroll, `${w} px: ${want} columns as fit, a one-cell tile ${Math.round(m.tool)} px (190 or more on a computer), nothing wider than the window`, m)
      if (w === 1920 || w === 375) await shot(p, `${tag}home-tiles-${w}`)
      await ctx.close()
    }
  })

  await part('a phone keeps its own', async () => {
    const { ctx, p } = await page(b, kit.url, { phone: true })
    await p.waitForSelector('.ht-grid [data-tile]', { timeout: 20000 })
    await p.click('.hm-menu-btn'); await p.click('.hm-acts .menu-item:has-text("Edit Home")')
    await p.click('[data-tile="start"] .ht-x')
    ok(!!(await until(async () => !(await layout('phone')).tiles.includes('start'), 6000)) && (await layout('computer')).tiles.includes('start'), 'taken off the phone\'s Home, still on the computer\'s', [(await layout('phone')).tiles, (await layout('computer')).tiles])
    await ctx.close()
  })

  await part('the sidebar', async () => {
    const { ctx, p } = await page(b, kit.url, { width: 1440, height: 900 })
    await p.waitForSelector('[data-tile="tools"]')
    const rows = await p.$$eval('.rail-nav .rail-nav-btn', (xs) => xs.map((x) => x.textContent.trim()))
    const side = (await layout()).sidebar
    ok(rows.some((x) => /^Home/.test(x)) && rows.some((x) => /Meetings/.test(x)) && rows.includes('Studio') && rows.includes('Tools') && ['studio', 'tools', 'away'].every((x) => side.includes(x)), 'with Home on, Studio, Tools and Devices are pinned to the sidebar by default alongside Home, New, Chief of Staff and Meetings', { rows, side })
    await p.click('[data-tile="tools"] .ht-more')
    await p.click('[data-tile="tools"] [role="menuitem"]:has-text("Unpin From the Sidebar")')
    await p.waitForSelector('.rail-nav .rail-nav-btn:has-text("Tools")', { state: 'detached', timeout: 15000 })
    ok(true, 'Tools unpinned from the sidebar from its tile\'s menu')
    await p.click('[data-tile="tools"] .ht-more')
    await p.click('[data-tile="tools"] [role="menuitem"]:has-text("Pin to the Sidebar")')
    await p.waitForSelector('.rail-nav .rail-nav-btn:has-text("Tools")', { timeout: 15000 })
    ok(true, 'and pinned back')
    await ctx.close()
    const offKit = await startKit('home-tiles-off')
    try {
      await offKit.api('/setup', { name: 'Tester' })
      const v = await page(b, offKit.url, { width: 1440, height: 900 })
      await v.p.waitForSelector('.rail-nav')
      await sleep(800)
      const all = await v.p.$$eval('.rail-nav .rail-nav-btn', (xs) => xs.map((x) => x.textContent.trim()))
      ok(all.includes('Studio') && all.includes('Tools'), 'with Home off, every place has its row', all)
      await v.ctx.close()
    } finally { offKit.stop() }
  })

  await part('clicking tiles and categories', async () => {
    const { ctx, p, errors } = await page(b, kit.url, { width: 1440, height: 900 })
    await p.waitForSelector('[data-tile="tools"]', { timeout: 20000 })
    // Share Links tile: clicking its icon or its subtitle body opens Settings › Devices & Access › Share Links.
    await p.click('.hm-add')
    await p.click('.hd [aria-label="Add Share Links to Home"]')
    await p.waitForSelector('[data-tile="links"]', { timeout: 10000 })
    await p.click('[data-tile="links"] .gi')
    await p.waitForSelector('.modal.settings', { timeout: 10000 })
    const head1 = (await p.textContent('.modal.settings .st-head h3')).trim()
    const tab1 = (await p.textContent('.modal.settings .st-tabs [role="tab"][aria-selected="true"]')).trim()
    ok(head1 === 'Devices & Access' && tab1 === 'Share Links', 'clicking Share Links tile icon opens Settings › Devices & Access › Share Links', { head1, tab1 })
    await p.keyboard.press('Escape')
    await p.waitForSelector('.modal.settings', { state: 'detached', timeout: 10000 })
    await p.click('[data-tile="links"] .ht-line')
    await p.waitForSelector('.modal.settings', { timeout: 10000 })
    const head2 = (await p.textContent('.modal.settings .st-head h3')).trim()
    const tab2 = (await p.textContent('.modal.settings .st-tabs [role="tab"][aria-selected="true"]')).trim()
    ok(head2 === 'Devices & Access' && tab2 === 'Share Links', 'clicking Share Links tile body opens Settings › Devices & Access › Share Links', { head2, tab2 })
    await p.keyboard.press('Escape')
    await p.waitForSelector('.modal.settings', { state: 'detached', timeout: 10000 })
    // Tools tile: clicking its icon opens Tools.
    await p.click('[data-tile="tools"] .gi')
    await p.waitForSelector('.tl-page', { timeout: 15000 })
    ok(true, 'clicking Tools tile icon opens Tools')
    // Top category bar: Tools and Studio category tabs render and navigate cleanly.
    await p.click('.rail-nav .rail-home')
    await p.waitForSelector('.hm-cats [role="tab"][data-cat="tools"]', { timeout: 10000 })
    await p.click('.hm-cats [role="tab"][data-cat="tools"]')
    await p.waitForSelector('.hm-cat-view .hm-tool-cats .hm-tcat', { timeout: 10000 })
    const toolCats = await p.$$eval('.hm-cat-view .hm-tcat', (xs) => xs.map((x) => x.dataset.toolGroup))
    ok(['pdf', 'pictures', 'text'].every((g) => toolCats.includes(g)), 'Home Tools category tab shows Tools category cards', toolCats)
    await p.click('.hm-cat-view .hm-tcat[data-tool-group="pictures"]')
    await p.waitForSelector('.tl-page', { timeout: 15000 })
    ok(true, 'clicking a Tools category card opens Tools')
    await p.click('.rail-nav .rail-home')
    await p.waitForSelector('.hm-cats [role="tab"][data-cat="studio"]', { timeout: 10000 })
    await p.click('.hm-cats [role="tab"][data-cat="studio"]')
    await p.waitForSelector('.hm-cat-view .hm-qcard', { timeout: 10000 })
    const quick = await p.$$eval('.hm-cat-view .hm-qcard b', (xs) => xs.map((x) => x.textContent.trim()))
    ok(quick.includes('Open Studio') && quick.includes('Whiteboards') && quick.includes('Share Links'), 'Home Studio category tab shows Studio quick actions', quick)
    await p.click('.hm-cat-view .hm-qcard[data-quick="share-links"]')
    await p.waitForSelector('.modal.settings', { timeout: 10000 })
    const tab3 = (await p.textContent('.modal.settings .st-tabs [role="tab"][aria-selected="true"]')).trim()
    ok(tab3 === 'Share Links', 'Studio category Share Links quick action opens Share Links settings', tab3)
    await p.keyboard.press('Escape')
    await p.waitForSelector('.modal.settings', { state: 'detached', timeout: 10000 })
    await p.click('.hm-cat-view .hm-qcard[data-quick="open-studio"]')
    await p.waitForSelector('[data-area="studio"]', { timeout: 15000 })
    ok(true, 'Studio category Open Studio quick action opens Studio')
    ok(!errors.filter((e) => !/access control checks/.test(e)).length, 'no page errors while clicking tiles and categories', errors)
    await ctx.close()
  })

  await part('carried over', async () => {
    const k2 = await startKit('home-tiles-before', { config: { home: { on: true } }, env: ({ data }) => { fs.mkdirSync(path.join(data, 'cache'), { recursive: true }); fs.writeFileSync(path.join(data, 'cache', 'home.json'), JSON.stringify({ pins: {}, layouts: { computer: { order: ['chief', 'waiting', 'ready', 'coming', 'away'], hidden: ['ready'] } } })); return {} } })
    try {
      await k2.api('/setup', { name: 'Tester' })
      const v = await page(b, k2.url, { width: 1440, height: 1000 })
      await v.p.waitForSelector('.ht-grid [data-tile]', { timeout: 20000 })
      const ids = await tilesOf(v.p)
      ok(ids.slice(0, 5).join() === 'now,chief,needs,coming,away' && !ids.includes('ready') && ids.includes('todos') && ids.includes('meetings'), 'a computer\'s arrangement from before tiles: Chief of Staff, Needs You, Coming Up and Your Other Computers in its order, Ready to Look At still hidden, the rest of the used Home after them', ids)
      await v.ctx.close()
    } finally { k2.stop() }
  })
  // Simple by default: a new install set up since setup asks what it's for. Only that is turned on,
  // Home is three tiles filling one row, and the top bar has none of its extras (weather, clock,
  // usage), on a computer and a phone, light and dark.
  await part('simple by default', async () => {
    const k3 = await startKit('home-tiles-simple', { config: { home: { on: true } } })
    const k4 = await startKit('home-tiles-agents', { config: { home: { on: true } } })
    try {
      await k3.api('/setup', { name: 'Tester', use: 'both' })
      const c = await k3.api('/config')
      ok(c.use === 'both' && c.features.tools === false && c.features.bots === false && c.features.routines === false && c.features.home === true, 'Agents and meetings: Tools, Bots and Scheduled Routines off until turned on', { use: c.use, f: c.features })
      await k3.api('/setup', { name: 'Tester', use: 'everything' })
      ok((await k3.api('/config')).use === 'both' && (await k3.api('/config')).features.tools === false, 'asked once: a second setup changes none of it')
      await k4.api('/setup', { name: 'Tester', use: 'agents' })
      const s4 = await k4.api('/settings')
      const m4 = s4.effective?.meetings || {}
      ok((await k4.api('/config')).use === 'agents' && m4.detect === false && m4.prep === false, 'Agents alone: no Take notes? when a call starts, and no meeting prep', m4)
      ok((await k4.api('/home')).layouts.computer.tiles.join() === 'needs,agents,start', 'and its Home: Needs You, Agents and Start an Agent', (await k4.api('/home')).layouts.computer)
      for (const [mode, theme] of [['light', 'sky'], ['dark', 'midnight']]) {
        for (const phone of [false, true]) {
          const t = `${phone ? 'phone' : 'computer'} ${mode}`
          const { ctx, p, errors } = await page(b, k3.url, { mode, theme, phone, width: 1440, height: 900 })
          await p.waitForSelector('.ht-grid [data-tile]', { timeout: 20000 })
          await sleep(800)
          const ids = await tilesOf(p)
          ok(ids.join() === 'needs,agents,now' && !!(await p.$('.ht-make')), `${t}: Home is three tiles, Needs You, Agents and Now (your next meeting), and Add after them`, ids)
          if (!phone) {
            const rs = await Promise.all(ids.map((id) => rectOf(p, id)))
            ok(rs.every((r) => Math.abs(r.y - rs[0].y) < 2), `${t}: the three side by side, in the first row`, rs)
            const extras = await p.$$eval('.top-x.x-weather, .top-x.x-clock, .top-x.x-usage', (l) => l.length)
            ok(extras === 0, `${t}: the top bar has none of its extras (weather, clock, usage)`, extras)
          }
          ok(!(await p.$('.hm-simpler')), `${t}: nothing offered: it's simple already`)
          ok(!(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${t}: nothing wider than the screen`)
          await shot(p, `${tag}home-tiles-simple-${phone ? 'phone' : 'computer'}-${mode}`)
          ok(!errors.filter((e) => !/access control checks/.test(e)).length, `${t}: no page errors`, errors)
          await ctx.close()
        }
      }
      // The rest is one tap away: Add puts Tools on, and it says it's off, with its switch.
      const { ctx, p } = await page(b, k3.url, { width: 1440, height: 900 })
      await p.waitForSelector('.ht-grid [data-tile]', { timeout: 20000 })
      await p.click('.hm-cats [role="tab"][data-cat="tools"]')
      ok(!!(await p.waitForSelector('.hm-cat-view button:has-text("Turn On Tools")', { timeout: 10000 }).catch(() => null)), 'Tools, off: its place on Home says so, with Turn On Tools')
      await ctx.close()
    } finally { k3.stop(); k4.stop() }
  })

  // Make Home simpler: a Home from before 3.29 is offered it once, on the computer and on each phone.
  // Taken on the computer, the top bar's extras go too and Today goes behind its button; Undo puts
  // back all of it. No Thanks isn't asked again.
  await part('make home simpler', async () => {
    const k5 = await startKit('home-tiles-simpler', { config: { home: { on: true } }, env: { BRIDGE_TEST_NO_SIMPLER: '' } })
    try {
      await k5.api('/setup', { name: 'Tester' })
      await k5.api('/settings', { simple: false }, 'PATCH')
      const { ctx, p, errors } = await page(b, k5.url, { width: 1440, height: 900 })
      await p.waitForSelector('.hm-simpler [data-simpler="offer"]', { timeout: 20000 })
      const said = await p.innerText('.hm-simpler')
      ok(/Make Home simpler\? Needs You, Agents and Now, with the rest in Add, and the top bar without the weather, clock and usage\. You can undo it\./.test(said) && (await tilesOf(p)).length === 6, 'a Home from before 3.29: one quiet offer, saying what it does', said)
      ok(!!(await p.$('.top-x.x-clock')), 'its top bar has the clock (and its other extras) before')
      await shot(p, `${tag}home-tiles-simpler-offer`)
      await p.click('.hm-simpler button:has-text("Make Home Simpler")')
      await p.waitForSelector('.hm-simpler [data-simpler="made"]', { timeout: 10000 })
      ok((await until(async () => (await tilesOf(p)).join() === 'needs,agents,now', 8000)) && !(await p.$('.top-x.x-clock')) && !(await p.$('.top-x.x-weather')) && await p.evaluate(() => JSON.parse(localStorage.getItem('cc-layout') || '{}').today) === false, 'made simpler: three tiles, no weather, clock or usage in the top bar, Today behind its button', await tilesOf(p))
      await shot(p, `${tag}home-tiles-simpler-made`)
      await p.click('.hm-simpler button:has-text("Undo")')
      ok(!!(await until(async () => (await tilesOf(p)).join() === FRESH.join() && !(await p.$('.hm-simpler')), 8000)) && !!(await p.$('.top-x.x-clock')) && await p.evaluate(() => JSON.parse(localStorage.getItem('cc-layout') || '{}').today) === true, 'Undo: the six tiles, the top bar and Today as they were, and no offer again', await tilesOf(p))
      await p.reload()
      await p.waitForSelector('.ht-grid [data-tile]', { timeout: 20000 })
      await sleep(800)
      ok(!(await p.$('.hm-simpler')), 'not offered again after a reload')
      ok(!errors.filter((e) => !/access control checks/.test(e)).length, 'no page errors', errors)
      await ctx.close()
      // A phone's Home is its own: offered there too; No Thanks, and it's gone for good.
      const ph = await page(b, k5.url, { phone: true })
      await ph.p.waitForSelector('.hm-simpler [data-simpler="offer"]', { timeout: 20000 })
      ok(/Make Home simpler\? Needs You, Agents and Now, with the rest in Add\. You can undo it\./.test(await ph.p.innerText('.hm-simpler')) && !(await ph.p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'a phone: offered for its own Home, fitting the screen', await ph.p.innerText('.hm-simpler'))
      await shot(ph.p, `${tag}home-tiles-simpler-phone`)
      await ph.p.click('.hm-simpler button:has-text("No Thanks")')
      ok(!!(await until(async () => !(await ph.p.$('.hm-simpler')), 8000)) && (await tilesOf(ph.p)).length === 6, 'No Thanks: gone, Home as it was')
      await ph.p.reload()
      await ph.p.waitForSelector('.ht-grid [data-tile]', { timeout: 20000 })
      await sleep(800)
      ok(!(await ph.p.$('.hm-simpler')), 'and not asked again')
      await ph.ctx.close()
    } finally { k5.stop() }
  })
  // This Week adds itself once something this week has a cost: an answer through an API key at a
  // known price. An agent at work on a plan, and an answer through a sign-in, have none, so it could
  // only say no price is known (3.28.1 added it for any agent, saying just that).
  await part('This Week, once something has a cost', async () => {
    const usedThisWeek = (line) => ({ data }) => {
      fs.mkdirSync(path.join(data, 'usage'), { recursive: true })
      fs.writeFileSync(path.join(data, 'usage', `answers-${new Date().toLocaleDateString('en-CA').slice(0, 7)}.jsonl`), `${JSON.stringify({ t: new Date().toISOString(), feature: 'chat', in: 1200, out: 300, s: 1, ...line })}\n`)
      return {}
    }
    // (Home asked again a moment after it last was: what this week cost is looked at as it's asked.)
    const tilesNow = async (k) => { await k.api('/home'); await sleep(1500); return (await k.api('/home')).layouts.computer.tiles }
    const plan = await startKit('home-tiles-week-plan', { config: { home: { on: true } }, env: usedThisWeek({ route: 'cli', model: 'claude' }) })
    try {
      plan.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
      await plan.api('/setup', { name: 'Tester' })
      await plan.api('/agents/catalog')
      fs.mkdirSync(path.join(plan.home, 'shop'), { recursive: true })
      await plan.api('/agents/launch', { kind: 'claude', cwd: path.join(plan.home, 'shop'), label: 'Shop', newSpace: 'Shop' })
      const got = await until(async () => { const t = await tilesNow(plan); return t.includes('agents') && t }, 20000)
      ok(!!got && !got.includes('usage'), 'an agent at work on a plan and an answer through a sign-in, nothing with a price: Agents adds itself, This Week doesn\'t', got)
    } finally { plan.stop() }
    const [route, prices] = Object.entries(BUNDLED_CATALOG.prices)[0]
    const key = await startKit('home-tiles-week-key', { config: { home: { on: true } }, env: usedThisWeek({ route, model: Object.keys(prices)[0] }) })
    try {
      await key.api('/setup', { name: 'Tester' })
      const got = await until(async () => { const t = await tilesNow(key); return t.includes('usage') && t }, 15000)
      ok(!!got, `an answer through an API key at a known price this week (${route}): This Week adds itself`, got || (await key.api('/home')).layouts.computer.tiles)
    } finally { key.stop() }
  })
  void TILE
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
