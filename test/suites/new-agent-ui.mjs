// Starting an agent from the sidebar, in the browser named by BRIDGE_TEST_BROWSER, on a link where
// what New Agent asks for takes 1.5 s each (its agents, settings, accounts, folders, models). New
// Agent is the sidebar's main button: labelled, in sight however far the sidebar is scrolled and at
// its narrowest, first by Tab; each space has its own, always there and not a +, and New Space says
// so and looks quieter. Either opens a box to type in within 100 ms, with the cursor in it; what's
// typed before the rest has come stays, nothing moves the box as it comes, and Start pressed early
// waits for what it needs, then starts it where it said. On a phone: New Agent by name.
// Where the order matters those answers are held until the test lets them go (held), so a slow
// computer can't have them come first. GitHub's Macs stall for a second at a time: there the limit
// is 3 s, and that the box opens with every answer still held is what's checked.
//   BRIDGE_TEST_MEASURE=1: only the times, with whichever build this is (for before and after).
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, browser, page, shot, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('new-agent-ui')
const kit = await startKit('new-agent-ui')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const MEASURE = process.env.BRIDGE_TEST_MEASURE === '1'
const SLOW = 1500
const ASKS = /\/api\/(agent-kinds|config|accounts|dirs|repo|agent-models|projects|subscriptions|chat\/models|quota)(\/|\?|$)/
const LIMIT = process.env.GITHUB_ACTIONS ? 3000 : 100
const slow = (ctx) => ctx.route(ASKS, async (r) => { await new Promise((x) => setTimeout(x, SLOW)); await r.continue().catch(() => {}) })
// The same answers, held till go(); hold() again for what's asked after it.
const held = () => {
  let open, wait
  const hold = () => { wait = new Promise((x) => { open = x }) }
  hold()
  return { hold, go: () => open(), before: (ctx) => ctx.route(ASKS, async (r) => { await wait; await r.continue().catch(() => {}) }) }
}
// From the click to a box that can be typed in (shown, enabled, and the cursor in it when focus is
// asked for), looked at on each frame in the page itself.
const timed = (p, click, box, focus) => p.evaluate(([click, box, focus]) => new Promise((resolve) => {
  const t0 = performance.now()
  const look = () => {
    const el = [...document.querySelectorAll(box)].find((x) => x.offsetParent && !x.disabled)
    if (el && (!focus || document.activeElement === el)) return resolve(Math.round(performance.now() - t0))
    if (performance.now() - t0 > 8000) return resolve(null)
    requestAnimationFrame(look)
  }
  document.querySelector(click).click()
  requestAnimationFrame(look)
}), [click, box, focus])
const median = (l) => [...l].sort((x, y) => (x ?? 1e9) - (y ?? 1e9))[Math.floor(l.length / 2)]
try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const dir = path.join(kit.home, 'code', 'billing')
  fs.mkdirSync(dir, { recursive: true })
  await kit.api('/projects', { path: dir }).catch(() => {})
  await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Invoices', newSpace: 'Office', prompt: 'busy 1' })
  for (let i = 1; i <= 14; i++) await kit.api('/workspaces', { label: `Space ${i}` })
  await until(async () => (await kit.api('/fleet')).agents.some((a) => a.sessionId && a.status !== 'working'), 30000)

  if (MEASURE) {
    const both = { main: [], space: [] }
    for (let i = 0; i < 5; i++) {
      for (const [k, click, box, focus] of [['main', '[data-tour="new-agent"]', '.home-box textarea', true], ['space', '[aria-label="New agent in Office"]', '.modal.new-agent textarea', true]]) {
        const { ctx, p } = await page(b, kit.url, { mode: 'light', theme: 'sky', before: slow })
        await p.locator('[aria-label="New agent in Office"]').waitFor({ state: 'attached', timeout: 20000 })
        both[k].push(await timed(p, click, box, focus))
        if (k === 'space' && both[k].at(-1) == null) both.shown = [...(both.shown || []), await p.evaluate(() => { const l = [...document.querySelectorAll('.modal.new-agent textarea')]; return l.length ? 'box there, cursor not in it' : 'no box' })]
        // How long till a box is there at all, and how far it then moves as the rest comes in.
        if (k === 'space' && i < 2) {
          await p.keyboard.press('Escape')
          await p.reload(); await p.locator(click).waitFor({ state: 'attached', timeout: 20000 })
          const shown = await timed(p, click, box, false)
          const top = () => p.locator(box).last().evaluate((e) => Math.round(e.getBoundingClientRect().top))
          const [a] = [await top()]
          await p.waitForTimeout(SLOW * 2 + 1500)
          both.there = [...(both.there || []), { shown, topAtFirst: a, topAfter: await top() }]
        }
        await ctx.close()
      }
    }
    console.log(`TIMES ${which} ${JSON.stringify({ ...both, medians: { main: median(both.main), space: median(both.space) } })}`)
    for (const [name, o] of [['light', { mode: 'light', theme: 'sky' }], ['dark', { mode: 'dark', theme: 'midnight' }], ['narrow', { mode: 'light', theme: 'sky', store: { 'cc-layout': { railW: 180, railOpen: true, dockW: 380, dockMin: false, boardH: 280, boardMin: false, sideW: 560, max: null } } }], ['folded', { mode: 'light', theme: 'sky', store: { 'cc-layout': { railW: 232, railOpen: false, dockW: 380, dockMin: false, boardH: 280, boardMin: false, sideW: 560, max: null } } }]]) {
      const { ctx, p } = await page(b, kit.url, o)
      await p.waitForTimeout(2500)
      await shot(p, `${tag}new-agent-${name}`, { clip: { x: 0, y: 0, width: 520, height: 900 } })
      if (name === 'light' || name === 'dark') { await p.locator('[aria-label="New agent in Office"]').evaluate((e) => e.click()); await p.locator('.modal.new-agent').waitFor(); await p.waitForTimeout(1200); await shot(p, `${tag}new-agent-dialog-${name}`) }
      await ctx.close()
    }
    const ph = await page(b, kit.url, { phone: true })
    await ph.p.locator('.tabbar [role="tab"][data-tab="agents"]').click({ timeout: 20000 })
    await ph.p.waitForTimeout(1500)
    await ph.p.locator('.bspace-chip', { hasText: 'Office' }).click()
    await ph.p.waitForTimeout(600)
    await shot(ph.p, `${tag}new-agent-phone`)
    await ph.ctx.close()
    ok(true, 'measured')
  } else {
    for (const look of [{ mode: 'light', theme: 'sky' }, { mode: 'dark', theme: 'midnight', narrow: true }]) {
      const n = look.narrow ? 'narrow, dark' : 'light'
      const rest = held()
      const { ctx, p, errors } = await page(b, kit.url, { ...look, before: rest.before, ...(look.narrow ? { store: { 'cc-layout': { railW: 180, railOpen: true, dockW: 380, dockMin: false, boardH: 280, boardMin: false, sideW: 560, max: null } } } : {}) })
      const main = p.locator('.rail button', { hasText: 'New Agent' })
      const mine = p.locator('[aria-label="New agent in Office"]')
      await mine.waitFor({ state: 'attached', timeout: 20000 })
      const box = await main.boundingBox(), rail = await p.locator('.rail').boundingBox()
      const fits = await main.evaluate((e) => { const s = e.querySelector('span'); return s.scrollWidth <= s.clientWidth && getComputedStyle(e).opacity === '1' })
      ok(await main.count() === 1 && box.width > rail.width * 0.8 && fits, `${n}: New Agent is one labelled button across the sidebar`, { box, rail, fits })
      await p.locator('.rail-scroll').evaluate((e) => { e.scrollTop = e.scrollHeight })
      ok((await main.boundingBox()).y === box.y, `${n}: and stays in sight however far it's scrolled`)
      await p.locator('.rail-scroll').evaluate((e) => { e.scrollTop = 0 })
      const row = await mine.evaluate((e) => { const c = getComputedStyle(e); const r = e.getBoundingClientRect(); return { opacity: c.opacity, w: r.width, h: r.height, d: e.querySelector('svg').innerHTML, bg: c.backgroundColor, ink: c.color } })
      const space = p.locator('.rail button', { hasText: 'New Space' })
      const other = await space.evaluate((e) => ({ d: e.querySelector('svg').innerHTML, bg: getComputedStyle(e).backgroundColor }))
      ok(row.opacity === '1' && row.w >= 24 && row.h >= 20 && row.d !== other.d, `${n}: a space's own is there with no pointer on it, and isn't New Space's icon`, { row, other })
      const tool = await p.locator('.rail .rail-tool').first().evaluate((e) => getComputedStyle(e).color)
      const big = await main.evaluate((e) => e.querySelector('svg').innerHTML)
      ok(row.ink === tool && /rgba\(0, 0, 0, 0\)|transparent/.test(row.bg) && row.d === big, `${n}: as quiet as the sidebar's other tools, with New Agent's own icon`, { row, tool })
      await mine.hover()
      const lit = await until(() => mine.evaluate((e, was) => (getComputedStyle(e).color !== was ? getComputedStyle(e).color : null), row.ink), 2000, 50)
      ok(!!lit, `${n}: and in color with the pointer on it`, lit)
      ok(await space.count() === 1 && /rgba\(0, 0, 0, 0\)|transparent/.test(other.bg) && await p.locator('.rail [aria-label="New space"]').count() === 0, `${n}: New Space says so, plainer, and there's one of it`, other)
      await main.focus()
      await p.keyboard.press('Enter')
      ok(await p.locator('.home-box textarea').waitFor({ timeout: 3000 }).then(() => true, () => false), `${n}: Enter on it opens it`)

      // The space's: at once, typed in straight away, and still there once the rest has come.
      const ms = []
      for (let i = 0; i < 3; i++) { ms.push(await timed(p, '[aria-label="New agent in Office"]', '.modal.new-agent textarea', true)); if (i < 2) { await p.keyboard.press('Escape'); await p.locator('.modal.new-agent').waitFor({ state: 'detached' }) } }
      ok(median(ms) != null && median(ms) <= LIMIT, `${n}: a space's opens to a box with the cursor in it within ${LIMIT} ms`, ms)
      const field = p.locator('.modal.new-agent textarea').first()
      const y0 = await field.boundingBox(), f0 = await p.locator('.modal.new-agent .modal-foot').boundingBox()
      await p.keyboard.type('Check the March totals')
      rest.go()
      await p.waitForTimeout(SLOW + 1200)
      const y1 = await field.boundingBox(), f1 = await p.locator('.modal.new-agent .modal-foot').boundingBox()
      ok(await field.inputValue() === 'Check the March totals' && await field.evaluate((e) => document.activeElement === e), `${n}: what's typed first stays, and so does the cursor`, await field.inputValue())
      ok(Math.abs(y0.y - y1.y) < 1 && Math.abs(y0.height - y1.height) < 1 && Math.abs(f0.y - f1.y) < 1, `${n}: neither the box nor Start moves as the rest comes in`, { y0, y1, f0, f1 })
      await shot(p, `${tag}new-agent-ui-${look.narrow ? 'narrow-dark' : 'light'}`)
      await p.keyboard.press('Escape')
      ok(errors.length === 0, `${n}: no page errors`, errors)
      await ctx.close()
    }
    // New Agent, sent before the projects and agents are known: it starts in the project all the same.
    const rest = held()
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky', before: rest.before, store: { 'cc-home': { project: dir, kind: 'claude', model: '', access: 'ask' } } })
    await p.locator('.rail button', { hasText: 'New Agent' }).waitFor({ timeout: 20000 })
    const t = await timed(p, '[data-tour="new-agent"]', '.home-box textarea', true)
    ok(t != null && t <= LIMIT, `New Agent opens to a box with the cursor in it within ${LIMIT} ms`, t)
    const h0 = await p.locator('.home-box textarea').boundingBox()
    await p.keyboard.type('busy 1')
    await p.locator('.home-send').click()
    rest.go()
    const a = await until(async () => (await kit.api('/fleet')).agents.find((x) => x.tab === 'busy 1'), 20000)
    ok(!!a && fs.realpathSync(a.cwd) === fs.realpathSync(dir) && a.kind === 'claude' && !a.plainChat, 'sent before the rest had come, it starts in the project, not as a chat with none', a && { cwd: a.cwd, kind: a.kind })
    // The same from a space's: Start as soon as it's open.
    rest.hold()
    await timed(p, '[aria-label="New agent in Office"]', '.modal.new-agent textarea', true)
    await p.keyboard.type('busy 2')
    await p.locator('.modal.new-agent .na-dir input').fill(dir)
    await p.locator('.modal.new-agent button[type="submit"]').click()
    rest.go()
    const two = await until(async () => (await kit.api('/fleet')).agents.find((x) => x.workspace === 'Office' && x.tab !== 'Invoices' && x.paneId !== a?.paneId), 20000)
    ok(!!two && fs.realpathSync(two.cwd) === fs.realpathSync(dir), 'and Start pressed at once in a space\'s starts it there, once', two && { cwd: two.cwd, space: two.workspace })
    // Start pressed early for an agent that isn't installed after all: nothing starts, and it says so.
    const many = async () => (await kit.api('/fleet')).agents.length
    const had = await many()
    const rest3 = held()
    const { ctx: c3, p: p3 } = await page(b, kit.url, { mode: 'light', theme: 'sky', before: rest3.before, store: { 'cc-new-kind': 'codex', 'cc-home': { project: dir, kind: 'codex', model: '', access: 'ask' } } })
    await p3.locator('[aria-label="New agent in Office"]').waitFor({ state: 'attached', timeout: 20000 })
    await timed(p3, '[aria-label="New agent in Office"]', '.modal.new-agent textarea', true)
    await p3.keyboard.type('Not for another agent')
    await p3.locator('.modal.new-agent button[type="submit"]').click()
    rest3.go()
    const told = await until(async () => /Codex isn't installed on this computer, so nothing was started/.test(await p3.locator('.modal.new-agent').innerText()), 10000)
    await p3.waitForTimeout(1500)
    ok(!!told && await many() === had && await p3.locator('.modal.new-agent textarea').first().inputValue() === 'Not for another agent', 'Start pressed early for an agent that isn\'t installed starts no other, says so, and keeps what you typed', { told, had, now: await many() })
    await p3.keyboard.press('Escape')
    rest3.hold()
    await p3.reload()
    await p3.locator('.rail button', { hasText: 'New Agent' }).waitFor({ timeout: 20000 })
    await timed(p3, '[data-tour="new-agent"]', '.home-box textarea', true)
    await p3.keyboard.type('Nor from Home')
    await p3.locator('.home-send').click()
    rest3.go()
    const told2 = await until(async () => /Codex isn't installed on this computer, so nothing was started/.test(await p3.locator('.home').innerText()), 10000)
    await p3.waitForTimeout(1500)
    ok(!!told2 && await many() === had, 'nor from New Agent\'s page', { told2, had, now: await many() })
    // The same once everything is known, and another agent already shown in its place: said once,
    // nothing started, what you typed kept. Pressed again, it starts the one shown.
    for (const [what, open, box, start, near] of [
      ['a space\'s', '[aria-label="New agent in Office"]', '.modal.new-agent textarea', '.modal.new-agent button[type="submit"]', '.modal.new-agent'],
      ['New Agent\'s page', '[data-tour="new-agent"]', '.home-box textarea', '.home-send', '.home'],
    ]) {
      const { ctx: c4, p: p4 } = await page(b, kit.url, { mode: 'light', theme: 'sky', store: { 'cc-new-kind': 'codex', 'cc-home': { project: dir, kind: 'codex', model: '', access: 'ask' } } })
      await p4.locator(open).first().waitFor({ state: 'attached', timeout: 20000 })
      await timed(p4, open, box, true)
      await p4.keyboard.type('Late one')
      await p4.waitForTimeout(2500)
      const n4 = await many()
      await p4.locator(start).click()
      const told4 = await until(async () => /Codex isn't installed on this computer, so nothing was started/.test(await p4.locator(near).innerText({ timeout: 2000 })), 6000)
      await p4.waitForTimeout(1000)
      const kept = await p4.locator(box).first().inputValue({ timeout: 2000 }).catch(() => null)
      ok(!!told4 && await many() === n4 && kept === 'Late one', `${what}, sent once another agent is shown in its place: nothing starts, and it says so`, { told4, was: n4, now: await many(), kept })
      if (told4) { await p4.locator(start).click(); ok(!!(await until(async () => await many() === n4 + 1, 10000)), `${what}: sent again, it starts the one shown`, await many()) }
      await c4.close()
    }
    await c3.close()
    const { ctx: c2, p: p2 } = await page(b, kit.url, { mode: 'light', theme: 'sky', before: slow })
    await p2.locator('.rail button', { hasText: 'New Agent' }).waitFor({ timeout: 20000 })
    await p2.waitForTimeout(SLOW * 2 + 1000) // (the window itself is in)
    await p2.locator('.rail button', { hasText: 'New Agent' }).click()
    await p2.locator('.home-box textarea').waitFor()
    const h1 = await p2.locator('.home-box textarea').boundingBox()
    await p2.waitForTimeout(SLOW * 2 + 1000)
    const h2 = await p2.locator('.home-box textarea').boundingBox()
    ok(Math.abs(h1.y - h2.y) < 1, 'and its box doesn\'t move as they come', { h0, h1, h2 })
    ok(errors.length === 0, 'no page errors', errors)
    await c2.close(); await ctx.close()

    const ph = await page(b, kit.url, { phone: true, before: slow })
    await ph.p.locator('.tabbar [role="tab"][data-tab="agents"]').click({ timeout: 20000 })
    const big = ph.p.locator('.m-acts button', { hasText: 'New Agent' })
    await big.waitFor({ timeout: 10000 })
    ok(await big.evaluate((e) => e.classList.contains('primary')) && await ph.p.locator('.bspace-add', { hasText: 'New Space' }).count() === 1, 'on a phone, New Agent and New Space say what they are')
    await ph.p.locator('.bspace-chip', { hasText: 'Office' }).click()
    await ph.p.locator('.bspace-here button', { hasText: 'New agent here' }).click()
    const pf = ph.p.locator('.modal.new-agent textarea').first()
    await pf.waitFor({ timeout: 2000 })
    await pf.fill('From the phone')
    ok(await pf.inputValue() === 'From the phone' && !(await ph.p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'and the space\'s opens to a box to type in, and fits')
    await shot(ph.p, `${tag}new-agent-ui-phone`)
    ok(ph.errors.length === 0, 'no page errors on the phone', ph.errors)
    await ph.ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
