// Focus (BR-215; src/focusmode.js), in the browser named by BRIDGE_TEST_BROWSER: one switch that
// quiets Home, the top bar and the counts to what needs you and a meeting that's on now.
//   The menu bar's menu (desktop/menubar.js template, no app): a Focus switch, and while it's on, a
//   meeting on now but not the next, no Pass to Your Devices and no "to review".
//   The server: off to start with; /api/focus on keeps it on the computer (its settings, with when),
//   says so in /config and /calls, and off takes it out.
//   In the app, a computer (1440) and a phone (390) open at once on the same computer: the top bar's
//   Focus button (there from the start) turns it on with one tap; Home then shows Needs You (and Now
//   only once a meeting is on now) and a line saying so, the bar its Focus chip and no extras, Status
//   its switch on; the phone shows the same without being touched (the live feed), and Focus
//   in its card (the Bridge AI icon) turns it off again everywhere. ⌘K and Home's line switch it too; unpinned from the bar,
//   the button is gone while it's off and the chip still says when it's on.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { startKit, checks, until, sleep, browser, page, shot, IS_MAC } from '../lib/harness.mjs'

const { ok, done } = checks('focus-mode')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }

// ---------- the menu bar's menu ----------
await part('menu bar', async () => {
  const { template } = createRequire(import.meta.url)('../../desktop/menubar.js')
  const act = new Proxy({}, { get: () => () => {} })
  const now = Date.now()
  const iso = (ms) => new Date(now + ms).toISOString()
  const calls = { calendar: 'ok', next: [{ id: 'a', title: 'Standup', start: iso(-6e5), end: iso(6e5), now: true }, { id: 'b', title: 'Design review', start: iso(36e5), end: iso(72e5) }] }
  const st = (c) => ({ calls: c, allDay: true, needs: { count: 1, asks: [], more: 0, other: 1, review: 2 }, pass: { can: true, targets: [{ id: 'p', name: 'Phone' }], recent: [] }, jobs: [], word: 'menu bar' })
  const labels = (items) => items.filter((i) => i.label).map((i) => i.label)
  const off = template(st({ ...calls, focus: false }), act, now)
  const on = template(st({ ...calls, focus: true }), act, now)
  const sw = (items) => items.find((i) => i.label === 'Focus')
  ok(sw(off)?.type === 'checkbox' && sw(off).checked === false && sw(on)?.checked === true, 'the menu has Focus as a switch, ticked while it\'s on', labels(on))
  ok(labels(off).some((l) => /^Next: Design review/.test(l)) && labels(off).includes('2 to review') && labels(off).includes('Pass to Your Devices'), 'off, it has the next meeting, what\'s to review and Pass to Your Devices', labels(off))
  ok(labels(on).some((l) => /^Now: Standup/.test(l)) && !labels(on).some((l) => /^Next:/.test(l)) && !labels(on).includes('2 to review') && !labels(on).includes('Pass to Your Devices') && labels(on).includes('1 needs you'), 'on, the meeting on now and what needs you stay; the next meeting, what\'s to review and Pass to Your Devices go quiet', labels(on))
  const none = template(st({ calendar: 'ok', next: [calls.next[1]], focus: true }), act, now)
  ok(!labels(none).some((l) => /meeting|Next:/i.test(l)), 'on, with no meeting on now, nothing is said of meetings', labels(none))
})

// ---------- the server, and the app on a computer and a phone ----------
const kit = await startKit('focus-mode', { window: true, config: { home: { on: true } } })
const { api } = kit
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
try {
  await api('/setup', { name: 'Tester' })
  await part('server', async () => {
    ok((await api('/config')).focus?.on === false && (await api('/calls')).focus === false, 'Focus is off to start with', (await api('/config')).focus)
    const r = await api('/focus', { on: true, via: 'top' })
    const kept = JSON.parse(fs.readFileSync(path.join(kit.data, 'config.json'), 'utf8')).focus
    ok(r.on === true && !Number.isNaN(Date.parse(r.at)) && kept?.on === true && (await api('/config')).focus?.on === true && (await api('/calls')).focus === true, 'turned on, it\'s kept on the computer with when, and /config and /calls say so', { r, kept })
    const o = await api('/focus', { on: false })
    ok(o.on === false && !('focus' in JSON.parse(fs.readFileSync(path.join(kit.data, 'config.json'), 'utf8'))) && (await api('/config')).focus?.on === false, 'turned off, it\'s taken out', o)
  })

  // A task Chief of Staff waits on you for: something that needs you.
  const it = (await api('/chief/tasks', { title: 'Send Priya the revised quote' })).item
  await api(`/chief/tasks/${it.id}`, { status: 'waiting', needs: 'Which of Priya or Tom gets it?' }, 'PATCH')
  const tilesOf = (p) => p.$$eval('.ht-grid > [data-tile]', (xs) => xs.map((x) => x.dataset.tile))
  const cfgOn = async () => (await api('/config')).focus?.on === true

  const pc = await page(b, kit.url, { width: 1440, height: 900, window: kit.windowSecret })
  const ph = await page(b, kit.url, { phone: true, width: 390, height: 844, window: kit.windowSecret })
  const errors = []
  for (const x of [pc, ph]) x.p.on('pageerror', (e) => errors.push(e.message))
  await pc.p.waitForSelector('.ht-grid [data-tile]', { timeout: 30000 })
  await ph.p.waitForSelector('.ht-grid [data-tile]', { timeout: 30000 })

  await part('one tap on the computer', async () => {
    const btn = pc.p.locator('.topbar .focus-btn')
    ok(await btn.isVisible() && (await btn.getAttribute('aria-pressed')) === 'false', 'the top bar has Focus from the start, off')
    const before = await tilesOf(pc.p)
    ok(before.length > 2 && await pc.p.locator('.top-extras').count() === 1, 'Home has its tiles and the bar its extras', before)
    await btn.click()
    ok(!!(await until(async () => await pc.p.locator('.topbar .focus-chip.on').isVisible() && await cfgOn(), 8000)), 'one tap turns it on: the bar says Focus, and the computer keeps it')
    ok(!!(await until(async () => (await tilesOf(pc.p)).join() === 'needs', 8000)), 'Home shows only Needs You (no meeting is on)', await tilesOf(pc.p))
    ok(await pc.p.locator('.focus-line').isVisible() && /Focus is on/.test(await pc.p.locator('.focus-line').innerText()), 'and says Focus is on, and what it shows')
    ok(await pc.p.locator('.top-extras').count() === 0 && await pc.p.locator('.hm-add, .hm-cats').count() === 0, 'the bar\'s extras, Add and the categories are quiet')
    await pc.p.locator('.status-btn').click()
    ok((await pc.p.locator('.status-pop .focus-row').getAttribute('aria-checked')) === 'true', 'Status has Focus, switched on')
    await pc.p.keyboard.press('Escape')
    await shot(pc.p, `${tag}focus-computer-on`)
  })

  await part('the same on the phone', async () => {
    ok(!!(await until(async () => (await tilesOf(ph.p)).join() === 'needs' && await ph.p.locator('.focus-line').isVisible(), 8000)), 'and its Home the same: Needs You, and the line', await tilesOf(ph.p))
    await shot(ph.p, `${tag}focus-phone-on`)
    // (In the card under Bridge AI's icon, src/card/Phone.jsx; More's sheet has it too.)
    await ph.p.locator('.topbar .card-btn').click()
    const sw = ph.p.locator('.gcard').getByRole('switch', { name: 'Focus is on' })
    ok(!!(await until(async () => (await sw.getAttribute('aria-checked').catch(() => null)) === 'true', 8000)), 'the card under its icon has Focus switched on')
    await sw.click()
    ok(!!(await until(async () => !(await cfgOn()) && (await tilesOf(ph.p)).length > 2, 8000)), 'a tap there turns it off, and its Home is whole again')
    ok(!!(await until(async () => await pc.p.locator('.topbar .focus-chip').count() === 0 && (await tilesOf(pc.p)).length > 2 && await pc.p.locator('.top-extras').count() === 1, 10000)), 'and on the computer too, without being touched')
  })

  await part('⌘K and Home\'s line', async () => {
    await pc.p.keyboard.press('ControlOrMeta+K')
    await pc.p.locator('.palette input').fill('focus')
    const item = pc.p.locator('.pal-item[data-id="a:focus"]')
    await item.waitFor({ timeout: 5000 })
    ok(/Turn On Focus/.test(await item.innerText()), '⌘K offers Turn On Focus', await item.innerText())
    await item.click()
    ok(!!(await until(cfgOn, 8000)), 'and turns it on')
    await pc.p.locator('.focus-line .btn').waitFor({ timeout: 8000 })
    await pc.p.locator('.focus-line .btn').click()
    ok(!!(await until(async () => !(await cfgOn()) && (await tilesOf(pc.p)).length > 2, 8000)), 'Home\'s Turn Off Focus turns it off')
  })

  if (IS_MAC) await part('a meeting on now', async () => {
    // (The calendar's stand-in: a meeting that began 5 minutes ago, kept within today: near
    // midnight its end would read as before its start.)
    const d = new Date(), p2 = (n) => String(n).padStart(2, '0')
    const hm = (x) => `${p2(x.getHours())}:${p2(x.getMinutes())}`
    const day = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
    kit.program('icalBuddy', `process.stdout.write(${JSON.stringify(`@@EV@@Weekly sync (Work)¦${day} at ${hm(new Date(Math.max(+d - 5 * 6e4, new Date(d).setHours(0, 0))))} - ${hm(new Date(Math.min(+d + 25 * 6e4, new Date(d).setHours(23, 59))))}¦attendees: Priya Shah, Tester\n`)})`)
    await api('/calendar?refresh=1').catch(() => {})
    await api('/focus', { on: true })
    // (The bar looks at the calendar every 3 minutes: now, as a change would have it.)
    await pc.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-refetch', { detail: '/calendar' })))
    ok(!!(await until(async () => { const ts = await tilesOf(pc.p); return ts.length === 2 && ts.includes('needs') && ts.includes('now') }, 20000)), 'with a meeting on now, Home keeps Now beside Needs You', await tilesOf(pc.p))
    ok(!!(await until(async () => /Weekly sync/.test(await pc.p.locator('.topbar .meet-chip').innerText().catch(() => '')), 10000)), 'and the bar keeps the meeting that\'s on')
    await api('/focus', { on: false })
  })

  await part('unpinned', async () => {
    await until(async () => await pc.p.locator('.topbar .focus-btn').count() === 1, 8000)
    await pc.p.locator('.status-btn').click()
    await pc.p.locator('.status-pop .status-item:has(.focus-row) .pin-btn').click()
    await pc.p.keyboard.press('Escape')
    ok(!!(await until(async () => await pc.p.locator('.topbar .focus-btn').count() === 0, 5000)), 'unpinned, the bar has no Focus button while it\'s off')
    await api('/focus', { on: true })
    ok(!!(await until(async () => await pc.p.locator('.topbar .focus-chip.on').isVisible(), 10000)), 'but on (from another device), the bar still says Focus')
    await api('/focus', { on: false })
  })

  ok(!errors.length, 'no errors on either page', errors)
  await pc.ctx.close()
  await ph.ctx.close()
} catch (e) { ok(false, `crashed: ${e.stack}`) } finally { await b.close(); kit.stop() }
done()
