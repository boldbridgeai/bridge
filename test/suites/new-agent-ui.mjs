// Starting an agent from the sidebar, in the browser named by BRIDGE_TEST_BROWSER, on a link where
// what New Agent asks for takes 1.5 s each (its agents, settings, accounts, folders, models). New
// Agent is the sidebar's main button: labelled, in sight however far the sidebar is scrolled and at
// its narrowest, first by Tab; each space has its own, always there and not a +, and New Space says
// so and looks quieter. Either opens a box to type in within 100 ms, with the cursor in it; what's
// typed before the rest has come stays, nothing moves the box as it comes, and Start pressed early
// waits for what it needs, then starts it where it said. On a phone: New Agent by name; its box, and
// the sheet's First message, take what you say and attach as a chat's box does (StartBox.jsx), at 390
// and 320 px and with the keyboard up: +, the mic, listening, a file too big, an upload that fails,
// the mic refused, the speech model not there yet. What's typed, said or attached is there again
// after the sheet is closed (while it listens too) and after a reload, goes with the first message,
// and is each computer's own, its files on that computer.
// Where the order matters those answers are held until the test lets them go (held), so a slow
// computer can't have them come first. GitHub's Macs stall for a second at a time: there the limit
// is 3 s, and that the box opens with every answer still held is what's checked.
//   BRIDGE_TEST_MEASURE=1: only the times, with whichever build this is (for before and after).
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { startKit, checks, until, browser, page, shot, phoneFaults, noServiceWorker, withoutCutOff, TEST } from '../lib/harness.mjs'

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
// Speech to text, by a stand-in: what each recording is answered with (said), and what's asked on the
// way (asked). WebKit has no fake mic: a tone made in the page stands in for one.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64')
const said = []
const listens = async (ctx) => {
  await noServiceWorker(ctx)
  if (which === 'webkit') {
    await ctx.addInitScript(() => {
      const tone = async () => { const ac = new AudioContext(); const o = ac.createOscillator(); const dest = ac.createMediaStreamDestination(); o.connect(dest); o.start(); return dest.stream }
      Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { value: tone, configurable: true, writable: true })
    })
  }
  await ctx.route('**/api/transcribe', (r) => r.fulfill({ json: { text: said.shift() ?? 'hello there' } }))
  await ctx.route('**/api/voice', (r) => r.fulfill({ json: { ready: true, model: true, missing: [] } }))
}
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

    // ---------- Its own branch, only where git can make one ----------
    // A new repository, with no commits: the choice is off and says why, on New Agent and in its
    // sheet; one started there works in the folder. After the first commit, back in the window, it's on.
    {
      const labs = path.join(kit.home, 'code', `labs-${which}`)
      const plain = path.join(kit.home, 'code', 'plain')
      for (const d of [labs, plain]) fs.mkdirSync(d, { recursive: true })
      const git = (...a) => spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'init.defaultBranch=main', ...a], { cwd: labs }).status === 0
      const has = git('init', '-q') && !!(await kit.api(`/repo?dir=${encodeURIComponent(labs)}`)).repo
      if (!has) ok(true, 'no git on the server here: nothing to check about branches')
      else {
        const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky', before: noServiceWorker })
        const why = /labs-\w+ has no commits yet, and a branch starts from one/
        await p.evaluate((d) => window.dispatchEvent(new CustomEvent('bridge-new-agent', { detail: { own: true, cwd: d } })), labs)
        const row = p.locator('.modal.new-agent .na-own')
        const at = async () => ({ text: await row.innerText({ timeout: 300 }).catch(() => ''), off: await row.locator('input[type=checkbox]').first().isDisabled({ timeout: 300 }).catch(() => null), on: await row.locator('input[type=checkbox]').first().isChecked({ timeout: 300 }).catch(() => null) })
        ok(!!(await until(async () => { const r = await at(); return r.off && !r.on && why.test(r.text) }, 8000, 100)), 'a repository with no commits: Own branch is off, and says why', await at())
        await shot(p, `${tag}new-agent-ui-no-commits`)
        // (Answered for the test: its folders are all inside a repository, Bridge AI's.)
        await ctx.route((u) => u.pathname === '/api/repo' && u.searchParams.get('dir').endsWith('/plain'), (r) => r.fulfill({ json: { repo: null, noBranch: 'git' } }))
        await p.locator('.modal.new-agent .na-dir input').first().fill(plain)
        ok(!!(await until(async () => { const r = await at(); return r.off && /isn't a git repository/.test(r.text) }, 8000, 100)), 'opened for an own branch, in a folder that isn\'t a repository: that too', await at())
        await p.keyboard.press('Escape')
        await kit.api('/projects', { path: labs })
        // (What's known of the project before comes late: it's let go.)
        let late = 0
        await ctx.route((u) => u.pathname === '/api/repo' && u.searchParams.get('dir').endsWith('/billing'), async (r) => { await new Promise((x) => setTimeout(x, 2500)); await r.continue().catch(() => {}); late++ })
        await p.reload()
        await p.locator('.rail button', { hasText: 'New Agent' }).click({ timeout: 20000 })
        await p.locator('.home-proj-btn').click()
        await p.locator('.home-pop button', { hasText: 'billing' }).click()
        await p.locator('.home-proj-btn').click()
        await p.locator('.home-pop button', { hasText: `labs-${which}` }).click()
        await p.locator('.home-where').click()
        const mine = p.locator('.home-pop button', { hasText: 'Its own branch' })
        const off = async () => await mine.isDisabled() && why.test(await mine.innerText())
        ok(!!(await until(off, 5000, 50)), 'and in New Agent\'s box', await mine.innerText())
        await until(() => late > 0, 8000, 50)
        await p.waitForTimeout(300)
        ok(late > 0 && await off(), 'still, once the project picked before is answered for', { late, text: await mine.innerText() })
        await shot(p, `${tag}new-agent-ui-no-commits-box`)
        git('commit', '-q', '--allow-empty', '-m', 'start')
        await p.evaluate(() => window.dispatchEvent(new Event('focus')))
        ok(!!(await until(() => mine.isEnabled(), 8000, 100)), 'after its first commit, back in the window: it can be picked', await mine.innerText().catch(() => ''))
        await mine.click()
        ok(/Its own branch/.test(await p.locator('.home-where').innerText()), 'and is', await p.locator('.home-where').innerText())
        ok(withoutCutOff(errors).length === 0, 'no page errors with it', errors)
        await ctx.close()
      }
    }

    // ---------- Talk and attach ----------
    // The sheet, on a phone: from Agents, the space's New agent here.
    const sheet = async (p) => {
      if (await p.locator('.modal.new-agent').count()) return
      await p.locator('.tabbar [role="tab"][data-tab="agents"]').click({ timeout: 20000 })
      const chip = p.locator('.bspace-chip', { hasText: 'Office' })
      if (await chip.getAttribute('aria-selected') !== 'true') await chip.click()
      await p.locator('.bspace-here button', { hasText: 'New agent here' }).click()
      await p.locator('.start-box textarea').waitFor({ timeout: 5000 })
    }
    const talk = async (p, words) => {
      said.push(words)
      await p.locator('.start-box .mic-btn').tap()
      await p.locator('.start-box .rec-stop:enabled').waitFor({ timeout: 15000 })
      await p.waitForTimeout(700)
    }
    const text = (p) => p.locator('.start-box textarea').inputValue({ timeout: 2000 }).catch(() => null)
    const chips = (p) => p.locator('.start-box .attach-name').allInnerTexts()
    for (const [w, h, look] of [[390, 844, { mode: 'light', theme: 'sky' }], [320, 568, { mode: 'dark', theme: 'midnight' }]]) {
      const at = `${w} px, ${look.mode}`
      const { ctx, p, errors } = await page(b, kit.url, { ...look, phone: true, before: listens })
      await p.setViewportSize({ width: w, height: h })
      await sheet(p)
      const row = () => p.evaluate(() => [...document.querySelectorAll('.start-box .comp-tools button')].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return { name: e.getAttribute('aria-label'), w: Math.round(r.width), h: Math.round(r.height) } }))
      const r0 = await row()
      ok(r0.length === 2 && r0[1].name === 'Dictate' && r0.every((x) => x.w >= 40 && x.h >= 40), `${at}: First message has + and the mic, each a whole 40 px`, r0)
      // The same two in New Agent's own page, and where Start is.
      const boxes = p.locator('.start-box')
      await boxes.locator('textarea').fill('Read these.')
      await boxes.locator('input[type=file]').setInputFiles([{ name: 'receipt.png', mimeType: 'image/png', buffer: PNG }, { name: 'totals for March.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\n1,2') }])
      ok(!!(await until(async () => (await chips(p)).length === 2, 8000, 100)) && await p.locator('.start-box .attach-thumb').count() === 1, `${at}: a photo and a file attached, as chips`, await chips(p))
      await talk(p, 'check the totals and tell me what changed')
      const h1 = await boxes.evaluate((e) => ({ h: Math.round(e.getBoundingClientRect().height), rec: e.classList.contains('rec') }))
      const start = p.locator('.modal.new-agent button[type="submit"]')
      ok(h1.rec && await start.isDisabled(), `${at}: listening shows in the box, and Start waits for the words`, h1)
      await shot(p, `${tag}new-agent-ui-talk-${w}`)
      await p.locator('.start-box .rec-stop').tap()
      ok(!!(await until(async () => await text(p) === 'Read these. Check the totals and tell me what changed.', 8000, 100)), `${at}: what was said goes after what was typed`, await text(p))
      const fits = async (what) => { const f = await phoneFaults(p, '.modal.new-agent .start-stack'); ok(!Object.keys(f).filter((k) => k !== 'cut').length, `${at}: ${what} fits the phone, every button a whole 40 px and uncovered`, f) }
      await fits('the box')
      // With the keyboard up: what you write and the mic are in reach.
      await p.setViewportSize({ width: w, height: h - 280 })
      await p.locator('.start-box .mic-btn').scrollIntoViewIfNeeded()
      await p.waitForTimeout(200)
      const up = await p.evaluate(() => { const m = document.querySelector('.start-box .mic-btn').getBoundingClientRect(); return document.elementFromPoint(m.left + m.width / 2, m.top + m.height / 2)?.closest('.mic-btn') != null })
      ok(up, `${at}: with the keyboard up, the mic can be reached`, up)
      await shot(p, `${tag}new-agent-ui-keyboard-${w}`)
      await p.locator('.start-box .comp-more > button').tap()
      await p.locator('.start-box .menu-item', { hasText: 'Attach a photo or file' }).waitFor({ timeout: 3000 })
      await p.keyboard.press('Escape')
      ok(await p.locator('.start-box .menu').count() === 0 && await p.locator('.modal.new-agent').count() === 1, `${at}: Escape closes the + menu, not the sheet`)
      await p.setViewportSize({ width: w, height: h })

      // Closed and opened again, and after a reload: all of it is there.
      const all = async () => await text(p) === 'Read these. Check the totals and tell me what changed.' && (await chips(p)).length === 2
      await p.locator('.modal.new-agent .modal-head button').tap()
      await p.locator('.modal.new-agent').waitFor({ state: 'detached' })
      await sheet(p)
      ok(await all(), `${at}: closed and opened again, what was typed, said and attached is there`, { text: await text(p), chips: await chips(p) })
      await p.reload()
      await sheet(p)
      ok(await all(), `${at}: and after a reload`, { text: await text(p), chips: await chips(p) })
      // Closed while it listens: what was said so far goes in, with a word that it did.
      await talk(p, 'and the VAT')
      await p.locator('.modal.new-agent .modal-head button').tap()
      const kept = await until(async () => /Kept in New Agent/.test(await p.locator('.dict-dock').innerText({ timeout: 500 }).catch(() => '')), 6000, 100)
      await sheet(p)
      ok(!!kept && /what changed\. And the VAT\.?$/.test(await text(p)), `${at}: closed while it listens, the words are kept too, and it says so`, { kept, text: await text(p) })

      // What can't be done is said, and nothing already there goes.
      const note = (re) => until(async () => re.test(await p.locator('.start-stack').innerText()), 6000, 100)
      let sent = 0
      await ctx.route('**/api/upload?**', (r) => { sent++; return r.fulfill({ status: 500, json: { error: 'The disk is full' } }) })
      await p.locator('.start-box input[type=file]').evaluate((i) => { const f = new File([new Uint8Array(10)], 'demo.mov'); Object.defineProperty(f, 'size', { value: 80 * 1048576 }); Object.defineProperty(i, 'files', { value: [f], configurable: true }); i.dispatchEvent(new Event('change', { bubbles: true })); delete i.files })
      ok(!!(await note(/demo\.mov is too big to attach: a file can be up to 50 MB/)) && sent === 0, `${at}: a file too big is said, without sending it`, { sent, said: await p.locator('.start-stack').innerText() })
      await p.locator('.start-box input[type=file]').setInputFiles([{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }])
      ok(!!(await note(/Upload failed: The disk is full/)) && (await chips(p)).length === 2 && await start.isEnabled(), `${at}: an upload that fails is said, and the rest stays`, await p.locator('.start-stack').innerText())
      await ctx.unroute('**/api/upload?**')
      await p.evaluate(() => Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { value: async () => { throw new DOMException('Permission denied', 'NotAllowedError') }, configurable: true, writable: true }))
      await p.locator('.start-box .mic-btn').tap()
      ok(!!(await note(/[Mm]icrophone/)) && await start.isEnabled() && await p.locator('.start-box textarea').isVisible(), `${at}: the mic refused is said, and it can still be typed`, await p.locator('.start-stack').innerText())
      await fits('and what it says')

      // Started: the first message is all of it, its files on the computer, and the box is empty after.
      const go = p.waitForRequest((r) => /\/api\/agents\/launch$/.test(r.url()))
      await start.tap()
      const body = (await go).postDataJSON()
      const files = /\n\nAttached: (.+)$/.exec(body.prompt)?.[1].split(' ') || []
      ok(/^Read these\. Check the totals[^\n]+\n\nAttached: /.test(body.prompt) && files.length === 2 && files.every((f) => fs.existsSync(f)) && fs.readFileSync(files[1], 'utf8') === 'a,b\n1,2', `${at}: started with what was written and its files, which are on the computer`, body.prompt)
      await p.locator('.modal.new-agent').waitFor({ state: 'detached', timeout: 20000 })
      await p.locator('.tabbar [role="tab"][data-tab="agents"]').click()
      await sheet(p)
      ok(await text(p) === '' && (await chips(p)).length === 0, `${at}: and the box is empty for the next one`, { text: await text(p), chips: await chips(p) })
      ok(withoutCutOff(errors).length === 0, `${at}: no page errors`, errors)
      await ctx.close()
    }

    // New Agent's own page on a phone: the mic and + there too, a tap on it landing on nothing else;
    // the same words under More options; the speech model asked for first when there's none.
    {
      const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky', phone: true, before: listens })
      await p.locator('.tabbar [role="tab"][data-tab="agents"]').click({ timeout: 20000 })
      await p.locator('.m-acts button', { hasText: 'New Agent' }).click()
      await p.locator('.home-box textarea').waitFor()
      await p.waitForTimeout(600)
      const h0 = await p.locator('.home-box').evaluate((e) => Math.round(e.getBoundingClientRect().height))
      said.push('plan the next release')
      await p.locator('.home-box .mic-btn').tap()
      await p.locator('.home-box .rec-stop:enabled').waitFor({ timeout: 15000 })
      const h2 = await p.locator('.home-box').evaluate((e) => Math.round(e.getBoundingClientRect().height))
      ok(Math.abs(h0 - h2) <= 1 && await p.locator('.home-pop').count() === 0, 'New Agent on a phone: a tap on the mic listens, the box as tall as it was and nothing else opened', { h0, h2 })
      await p.waitForTimeout(700)
      await p.locator('.home-box .rec-stop').tap()
      ok(!!(await until(async () => await p.locator('.home-box textarea').inputValue() === 'Plan the next release.', 8000, 100)), 'and what was said is in it', await p.locator('.home-box textarea').inputValue())
      await p.locator('.home-more').click()
      await p.locator('.start-box textarea').waitFor()
      ok(await text(p) === 'Plan the next release.', 'More options opens with the same words', await text(p))
      await p.locator('.start-box textarea').fill('')
      await ctx.route('**/api/voice', (r) => r.fulfill({ json: { ready: false, needs: 'model', model: { id: 'parakeet-v3', label: 'Parakeet', mb: 670, have: false }, missing: [], downloading: null, error: null } }))
      await ctx.route('**/api/transcribe', (r) => r.fulfill({ status: 409, json: { error: 'Speech to text needs a one-time download: Parakeet, 670 MB.', code: 'needs-model' } }))
      await talk(p, 'x')
      await p.locator('.start-box .rec-stop').tap()
      const ask = await until(async () => /one-time download: Parakeet, 670 MB/.test(await p.locator('.start-stack .voice-setup').innerText({ timeout: 500 }).catch(() => '')), 8000, 100)
      ok(!!ask && await p.locator('.start-stack .voice-setup button', { hasText: 'Download, then transcribe' }).count() === 1, 'no speech model yet: the sheet offers its download, what was said kept', await p.locator('.start-stack').innerText())
      ok(await p.locator('.voice-setup').count() === 1, 'once: not under it too, in New Agent\'s own page')
      await p.locator('.start-stack .voice-setup button', { hasText: 'Not now' }).click()
      ok(!!(await until(async () => await p.locator('.voice-setup').count() === 0, 3000, 50)) && await p.locator('.modal.new-agent').count() === 1, 'and Not now closes only that')
      ok(errors.length === 0, 'no page errors there', errors)
      await ctx.close()
    }

    // Another of your computers, shown here (/m/<id>/, answered by this one): its own draft, its files
    // and its speech to text.
    {
      const asked = []
      const { ctx, p } = await page(b, 'about:blank', { mode: 'light', theme: 'sky', phone: true, before: async (ctx) => {
        await listens(ctx)
        // (What the page can't be answered with from here: its sound code isn't asked for through the
        // test, so it's this computer's; and the page's own script policy names one place for both.)
        await ctx.addInitScript(() => { if (!window.AudioWorklet) return; const add = AudioWorklet.prototype.addModule; AudioWorklet.prototype.addModule = function (u, o) { return add.call(this, String(u).replace('/m/studio2/', '/'), o) } })
        await ctx.route(/\/m\/studio2\//, async (r) => {
          const u = r.request().url().replace('/m/studio2/', '/')
          if (/\/api\/(upload|transcribe)/.test(u)) asked.push(new URL(r.request().url()).pathname)
          if (/\/api\/voice$/.test(u)) return r.fulfill({ json: { ready: true, model: true, missing: [] } })
          if (/\/api\/transcribe/.test(u)) return r.fulfill({ json: { text: 'from the other one' } })
          if (r.request().isNavigationRequest()) { const res = await r.fetch({ url: u }).catch(() => null); return (res ? r.fulfill({ status: 200, contentType: 'text/html', body: await res.text() }) : r.abort()).catch(() => {}) }
          // The app's own code comes back at the address it was asked for, as the other computer's does:
          // sent on, WebKit took it as this computer's, and a part loaded later started the app twice.
          if (/\/assets\//.test(u)) return r.fetch({ url: u }).then((response) => r.fulfill({ response })).catch(() => r.abort().catch(() => {}))
          return r.continue({ url: u }).catch(() => {})
        })
      } })
      await p.goto(kit.url)
      await sheet(p)
      await p.locator('.start-box textarea').fill('For this computer')
      await p.goto(`${kit.url}/m/studio2/`)
      await sheet(p)
      const empty = await text(p)
      await p.locator('.start-box input[type=file]').setInputFiles([{ name: 'plan.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }])
      await until(async () => (await chips(p)).length === 1, 8000, 100)
      await talk(p, '')
      await p.locator('.start-box .rec-stop').tap()
      await until(async () => /other one/.test(await text(p)), 8000, 100)
      ok(empty === '' && asked.join() === '/m/studio2/api/upload,/m/studio2/api/transcribe' && /^From the other one/.test(await text(p)), 'on another computer: its own draft, and what\'s attached and said goes to that one', { empty, asked, text: await text(p) })
      await p.goto(kit.url)
      await sheet(p)
      ok(await text(p) === 'For this computer' && (await chips(p)).length === 0, 'and back on this one, what was written here', { text: await text(p), chips: await chips(p) })
      await ctx.close()
    }
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
