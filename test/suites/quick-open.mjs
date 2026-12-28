// Getting to work quickly, in the browser named by BRIDGE_TEST_BROWSER. An agent started from New
// opens as soon as it's listed, with no fixed wait (its chat on screen well within a second of the
// computer saying it started), in New's own tab, and so does one a page opens by name before the
// list has it. With four agents or more, the sidebar opens with Studio, Tools, Computer Use,
// Insights and Open Models folded under More, so the agents are in sight in a 1280x800 window; More
// opens them, stays as you left it after a reload, never folds by itself while you look, and the
// place you're on keeps its row. With fewer agents they're all there. The Agents board starts as one
// line in any window. In the app, ⌘1 to ⌘9 (Ctrl elsewhere) and Ctrl+Tab go between tabs; in a
// browser those are the browser's, and a dialog or the model picker keeps its own.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, browser, page, shot, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('quick-open')
const kit = await startKit('quick-open')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const NAMES = ['Checkout bug', 'Landing page', 'Release notes', 'Search index', 'Weekly report', 'Mobile menu']
const PLACES = ['Studio', 'Tools', 'Computer Use', 'Insights', 'Open Models']
const start = async (label) => {
  const dir = path.join(kit.home, 'code', label.toLowerCase().replace(/ /g, '-'))
  fs.mkdirSync(dir, { recursive: true })
  return (await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label, newSpace: label, prompt: 'idle' })).paneId
}
const rows = (p) => p.locator('.rail-nav-btn').allInnerTexts().then((l) => l.map((x) => x.trim().split('\n')[0]))
const shownPlaces = async (p) => { const all = await rows(p); return PLACES.filter((x) => all.includes(x)) }
const mainTab = (p) => p.locator('.ws-tab.main').innerText().then((s) => s.trim().split('\n')[0], () => '')
const app = async (ctx) => ctx.addInitScript(() => { window.bridgeApp = { platform: 'darwin' } })
try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')

  await part('three agents', async () => {
    for (const n of NAMES.slice(0, 3)) await start(n)
    const { ctx, p, errors } = await page(b, kit.url, { width: 1280, height: 800 })
    await p.locator('.rail-more').waitFor({ timeout: 30000 })
    await until(async () => (await shownPlaces(p)).length === 5, 8000)
    ok((await shownPlaces(p)).length === 5 && (await p.locator('.rail-more').getAttribute('aria-expanded')) === 'true', 'with three agents, every place is in the sidebar', await rows(p))
    // More agents started while it's open: nothing moves under the pointer.
    for (const n of NAMES.slice(3)) await start(n)
    await until(async () => (await kit.api('/fleet')).agents.length === 6, 20000)
    await p.waitForTimeout(1500)
    ok((await shownPlaces(p)).length === 5, 'and none folds away while you look, however many agents start', await rows(p))
    ok(!errors.length, 'three agents: no page errors', errors)
    await ctx.close()
  })

  await part('the sidebar with six agents', async () => {
    const { ctx, p, errors } = await page(b, kit.url, { width: 1280, height: 800 })
    await p.locator('.rail-more').waitFor({ timeout: 30000 })
    await until(async () => !(await shownPlaces(p)).length, 8000)
    ok(!(await shownPlaces(p)).length && (await p.locator('.rail-more').getAttribute('aria-expanded')) === 'false', 'opened with six agents: those five are under More', await rows(p))
    ok((await rows(p)).join('|').startsWith('Chief of Staff|Meetings|More|Devices'), 'Chief of Staff and Meetings stay, then More', await rows(p))
    const seen = await until(async () => {
      const n = await p.evaluate((names) => names.filter((x) => [...document.querySelectorAll('.rail-spaces *')].some((e) => e.childElementCount === 0 && e.textContent.trim() === x && e.getBoundingClientRect().bottom <= window.innerHeight && e.getBoundingClientRect().height > 0)).length, NAMES)
      return n >= 5 && n
    }, 8000)
    ok(seen >= 5, '1280x800: at least five of the six agents are in sight without scrolling', seen)
    await shot(p, `${tag}quick-open-sidebar`)
    await p.locator('.rail-more').click()
    ok((await shownPlaces(p)).length === 5, 'More opens them')
    await shot(p, `${tag}quick-open-sidebar-more`)
    await p.reload()
    await p.locator('.rail-more').waitFor({ timeout: 30000 })
    await p.waitForTimeout(1000)
    ok((await shownPlaces(p)).length === 5, 'and it stays open after a reload: that was your choice')
    await p.locator('.rail-nav-btn[data-place="insights"]').click()
    await p.locator('.rail-more').click()
    ok((await shownPlaces(p)).join() === 'Insights', "folded, the place you're on keeps its row", await rows(p))
    ok(!errors.length, 'six agents: no page errors', errors)
    await ctx.close()
  })

  await part('an agent opens as soon as it is there', async () => {
    const { ctx, p, errors } = await page(b, kit.url, { width: 1512, height: 945 })
    await p.locator('.rail-new button').click()
    const box = p.locator('.home-box textarea')
    await box.waitFor({ timeout: 20000 })
    const said = p.waitForResponse((r) => /\/api\/(chats|agents\/launch)$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST', { timeout: 30000 })
    await box.fill('Say hello to the team')
    await box.press('Enter')
    const r = await said
    const t0 = Date.now()
    const { paneId } = await r.json()
    await p.locator(`[data-on="${paneId}"] .console`).waitFor({ timeout: 15000 })
    const ms = Date.now() - t0
    console.log(`opened in ${ms} ms`)
    ok(r.ok() && ms < 1000, `started from New: its chat is on screen ${ms} ms after the computer said it started (it used to wait 1,200)`, ms)
    ok((await p.locator('.ws-tab').allInnerTexts()).every((x) => !/^New$/.test(x.trim())), "it took New's tab", await p.locator('.ws-tab').allInnerTexts())
    // Your words are in it from the first look, not "No messages yet", and only once when its log has them.
    const mine = p.locator(`[data-on="${paneId}"] .chat .msg.user`, { hasText: 'Say hello to the team' })
    const none = p.locator(`[data-on="${paneId}"] .chat-empty`)
    let empty = 0
    const there = await until(async () => { if (/No messages yet/.test(await none.innerText({ timeout: 50 }).catch(() => ''))) empty++; return (await mine.count()) === 1 }, 5000, 25)
    ok(!!there && !empty, 'with your message in it at once, never "No messages yet"', { there: !!there, empty })
    await shot(p, `${tag}quick-open-first`)
    ok((await p.locator('.board.is-min').count()) === 1, 'the Agents board under it is one line in a taller window too')
    await shot(p, `${tag}quick-open-chat`)
    await p.locator('.board button[aria-label="Restore pane"]').click()
    ok(!!(await until(async () => (await p.locator('.board.is-min').count()) === 0, 5000)), 'and opens when you open it')
    // (A message the stand-in logs word for word, as the agents do.)
    await p.locator('.rail-new button').click()
    await box.fill('busy 2')
    await box.press('Enter')
    const its = p.locator('[data-on] .chat .msg.user').filter({ hasText: 'busy 2' })
    await its.first().waitFor({ timeout: 10000 })
    let most = 0
    const settled = await until(async () => { most = Math.max(most, await its.count()); return (await p.locator('[data-on] .chat .msg:not(.user)').count()) > 0 && (await p.locator('[data-on] .chat .msg.user.pending').count()) === 0 }, 25000, 60)
    ok(!!settled && most === 1 && (await its.count()) === 1, "once its own log has your message, it's there once, and never twice on the way", { settled: !!settled, most, now: await its.count() })
    // Asked for by name the moment it's started elsewhere, before this page has heard of it.
    const late = await start('Late one')
    await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })), late)
    ok(!!(await until(async () => (await p.locator(`[data-on="${late}"]`).count()) === 1, 5000)), 'one asked for before the list has it opens once it does')
    // One that never comes: nothing opens, and what's in front stays.
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'w9:p99' } })))
    await p.waitForTimeout(700)
    ok((await p.locator(`[data-on="${late}"]`).count()) === 1, "one that isn't there changes nothing")
    ok(!errors.length, 'opening: no page errors', errors)
    await ctx.close()
  })

  await part('number keys', async () => {
    const mod = await b.newContext().then(async (c) => { const q = await c.newPage(); const m = await q.evaluate(() => (/Mac|iPhone|iPad/.test(navigator.platform) ? 'Meta' : 'Control')); await c.close(); return m })
    const list = (await kit.api('/fleet')).agents.filter((a) => !a.chief).slice(0, 4)
    const open = async (p) => { for (const a of list) { await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })), a.paneId); await p.locator(`[data-on="${a.paneId}"]`).waitFor({ timeout: 15000 }) } }
    const d = await page(b, kit.url, { before: app })
    await d.p.locator('.rail-more').waitFor({ timeout: 30000 })
    await open(d.p)
    const names = await d.p.locator('.ws-tab').allInnerTexts().then((l) => l.map((x) => x.trim().split('\n')[0]))
    const press = async (k, want, what) => { await d.p.keyboard.press(k); ok(!!(await until(async () => (await mainTab(d.p)) === want, 3000)), what, { want, got: await mainTab(d.p), names }) }
    await press(`${mod}+Digit1`, names[0], 'in the app, ⌘1 shows the first tab')
    await press(`${mod}+Digit3`, names[2], '⌘3 the third')
    await press(`${mod}+Digit9`, names.at(-1), '⌘9 the last')
    await press('Control+Tab', names[0], 'Ctrl+Tab goes on from the last to the first')
    await press('Control+Shift+Tab', names.at(-1), 'and with Shift, back')
    await d.p.locator('.composer textarea, .cmp-box textarea, textarea').first().focus()
    await press(`${mod}+Digit2`, names[1], 'from inside the message box too')
    await d.p.keyboard.press(`${mod}+k`)
    await d.p.locator('.modal-backdrop').first().waitFor({ timeout: 5000 })
    await d.p.keyboard.press(`${mod}+Digit1`)
    await d.p.waitForTimeout(300)
    ok((await mainTab(d.p)) === names[1], 'not behind a dialog', await mainTab(d.p))
    ok(!d.errors.length, 'number keys: no page errors', d.errors)
    await d.ctx.close()
    const w = await page(b, kit.url, {})
    await w.p.locator('.rail-more').waitFor({ timeout: 30000 })
    await open(w.p)
    const was = await mainTab(w.p)
    await w.p.keyboard.press(`${mod}+Digit1`)
    await w.p.waitForTimeout(300)
    ok((await mainTab(w.p)) === was, "in a browser, ⌘1 stays the browser's", await mainTab(w.p))
    await w.ctx.close()
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
