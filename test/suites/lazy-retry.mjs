// A part of Bridge AI loaded when it's needed, its code still on its way as the phone's link to the
// computer drops (src/lazyRetry.js), in the browser named by BRIDGE_TEST_BROWSER.
//   Without a browser: every part the app loads when it's needed goes through lazyRetry, none through
//   React's own lazy; code that couldn't come is asked for again until it comes, 1 s and then twice
//   as long each time, up to 30 s, the page told after 4 tries and again once it comes; the same
//   error twice is the browser's own answer: code that threw as it ran is said, and a download the
//   browser keeps as failed waits for the page to load again, which the page says (src/fresh.js).
//   On a phone paired through the relay stand-in (relay/web's own page, 390 px), the link drops while
//   code is coming, its answer begun (so the page doesn't ask for it again on the next link, as it
//   does a request whose answer hadn't begun), as when the computer starts again or moves to another
//   relay just then. As Bridge AI opens, Calculate's code, which the phone's own tools need: that took
//   all of Bridge AI down ("Bridge AI hit an error", Try again bringing the same). Now it carries on,
//   and Calculate opens: in Chromium as soon as the link is back; WebKit keeps a failed download of
//   code another part needs too until the page loads again, so there the page says a part didn't
//   load, with Reload, and after it Calculate opens. Then the Tools page's own code, which said "This
//   view hit an error" with a Try again that brought the same: it opens once the link is back. And the
//   computer's list of tools cut off as it comes again (src/api.js): taken as an empty answer, the
//   page broke on it; now the page goes on with the list it had.
//   On the computer, a view whose code is turned away a while (its server starting again): after 4
//   tries the top bar says a part didn't load, with Reload; asked for on, it opens once it comes,
//   and that goes.
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, startKit, startRelay, checks, until, browser, page, shot, tapPlace, noServiceWorker, phoneNotes, phoneSaw, withoutLinkDrop } from '../lib/harness.mjs'
import { untilLoaded, partMissing } from '../../src/lazyRetry.js'

const { ok, done } = checks('lazy-retry')

// ---------- Without a browser ----------
const sources = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(path.join(dir, e.name)) : /\.(js|jsx)$/.test(e.name) ? [path.join(dir, e.name)] : []))
const raw = []
for (const f of sources(path.join(ROOT, 'src'))) {
  if (f.endsWith(`${path.sep}lazyRetry.js`)) continue
  const text = fs.readFileSync(f, 'utf8')
  // (src/lazy.jsx's views make their own lazy, made anew when it fails, over untilLoaded.)
  for (const m of text.matchAll(/(?<![\w$])(?:React\.)?lazy\s*\((?!\(\) => untilLoaded\()/g)) raw.push(`${path.relative(ROOT, f)}: ${text.slice(m.index, m.index + 60)}`)
}
ok(raw.length === 0, 'every part the app loads when it\'s needed goes through lazyRetry, none through React\'s own lazy', raw)

// The waits between tries, as they're asked for (each at once here).
const realTimeout = globalThis.setTimeout
const waits = []
globalThis.setTimeout = (fn, ms) => { waits.push(ms); return realTimeout(fn, 0) }
let tries = 0
const got = await untilLoaded(() => (++tries < 9 ? Promise.reject(new TypeError('Failed to fetch dynamically imported module')) : Promise.resolve('the module')))
globalThis.setTimeout = realTimeout
ok(got === 'the module' && tries === 9 && waits.join() === '1000,2000,4000,8000,16000,30000,30000,30000', 'code that couldn\'t come is asked for again until it comes: 1 s, then twice as long each time, up to 30 s', { got, tries, waits })
const thrown = new TypeError('Cannot read properties of undefined (reading \'x\')')
let asked = 0
const said = await untilLoaded(() => { asked++; return Promise.reject(thrown) }, 5).then(() => null, (e) => e)
ok(said === thrown && asked === 2, 'code that came and threw as it ran: said the second time (the very same error), not asked for again and again', { asked, said: String(said) })
// Still not there after 4 tries: the page is told, and told again once it comes.
const heard = []
const stop = partMissing.subscribe(() => heard.push(partMissing.get()))
globalThis.setTimeout = (fn) => realTimeout(fn, 0)
let slowTries = 0
await untilLoaded(() => (++slowTries < 7 ? Promise.reject(new TypeError('Load failed')) : Promise.resolve('the module')))
globalThis.setTimeout = realTimeout
stop()
ok(heard.join() === 'waiting,' && partMissing.get() === null, 'still not there after 4 tries: the page is told a part didn\'t load, and once it comes, that it did', { heard, now: partMissing.get() })
const kept = new TypeError('Importing a module script failed.')
let told = 0
const unsubscribe = partMissing.subscribe(() => told++)
let keptAsked = 0
const waiting = await Promise.race([untilLoaded(() => { keptAsked++; return Promise.reject(kept) }, 5).then(() => 'loaded', () => 'said'), new Promise((r) => setTimeout(() => r('waiting'), 300))])
unsubscribe()
ok(waiting === 'waiting' && keptAsked === 2 && partMissing.get() === 'kept' && told === 1, 'a download the browser keeps as failed (the same error twice): the part waits, nothing broken, and the page is told it didn\'t load', { waiting, keptAsked, missing: partMissing.get(), told })

// ---------- On a phone, through the relay ----------
const relay = await startRelay('lazy-retry')
const kit = await startKit('lazy-retry', { env: (dirs) => { fs.writeFileSync(path.join(dirs.data, 'relay.json'), JSON.stringify(relay.relayFile)); return { BRIDGE_COMPUTER_NAME: 'Studio' } } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
try {
  await kit.api('/setup', { name: 'Tester' })
  ok(!!(await until(async () => (await kit.api('/relay')).online, 20000)), 'the computer is on its relay')
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ...(which === 'chromium' ? { isMobile: true } : {}), hasTouch: true, deviceScaleFactor: 2 })
  await ctx.addInitScript(() => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })) } catch { /* no storage */ } })
  await phoneNotes(ctx)
  // The link drops while a part's code is coming, once for the part the test names
  // (window.__dropOn: its file's name, or an API's path), as soon as an answer for it has begun.
  await ctx.addInitScript(() => {
    if (window !== window.top) return
    const socks = []
    const Real = window.WebSocket
    window.WebSocket = class extends Real { constructor(...a) { super(...a); socks.push(this) } }
    window.__dropped = []
    // (As Bridge AI opens: Calculate's code, which the phone's own tools need.)
    window.__dropOn = 'Calculate'
    navigator.serviceWorker?.addEventListener('message', (e) => {
      const part = window.__dropOn
      const port = e.ports[0]
      const u = String(e.data?.u || '')
      if (!part || e.data?.type !== 'fetch' || !port || !(part.startsWith('/') ? u.split('?')[0] === part : new RegExp(`^/assets/${part}-[\\w-]+\\.js$`).test(u))) return
      const post = port.postMessage.bind(port)
      port.postMessage = (x, more) => {
        post(x, more)
        if (!x?.head || window.__dropOn !== part) return
        window.__dropOn = null
        window.__dropped.push(part)
        for (const s of socks) s.close()
      }
    })
  })
  const phone = await ctx.newPage()
  const errors = []
  phone.on('pageerror', (e) => errors.push(e.message))
  await phone.goto(`${relay.url}/#pair=${(await kit.api('/relay/pair', {})).pairing.code}`)
  await phone.locator('#pair-go').click({ timeout: 15000 })
  const frame = () => phone.frames().find((f) => f !== phone.mainFrame() && f.url().startsWith(relay.url))
  const opened = await until(() => frame()?.locator('.tabbar button').count(), 40000)
  ok(!!opened, 'a phone paired through the relay, Bridge AI open in it', opened ? undefined : await phoneSaw(phone))
  const app = frame()
  // Bridge AI, or a view in it, broken: what it says.
  const broke = async () => ((await app.locator('.crash-screen, .crash').count()) ? (await app.locator('.crash-screen, .crash').first().innerText()).replace(/\s+/g, ' ').slice(0, 240) : null)
  const dropped = (part) => phone.evaluate((x) => window.__dropped.includes(x), part)

  // As Bridge AI opened, the link dropped while Calculate's code was coming, for the phone's own tools.
  const back = () => until(async () => (await app.evaluate(() => fetch('/api/version').then((x) => x.ok)).catch(() => false)) && await app.locator('.tabbar button').first().isVisible(), 20000, 200)
  // (Its tab bar can show before that code is asked for: once the link has dropped.)
  const atOpen = await until(() => dropped('Calculate'), 15000, 100)
  ok(!!atOpen && !!(await back()) && !(await broke()), 'the link drops as Bridge AI opens, Calculate\'s code coming for the phone\'s own tools: Bridge AI carries on (it was all taken down: "Bridge AI hit an error")', { dropped: await dropped('Calculate'), broke: await broke() })
  const calc = app.locator('[role="dialog"][data-tool="calc"]')
  const askCalc = () => app.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-tool', { detail: { id: 'calc' } })))
  const line = app.locator('.top-note.fresh-note')
  if (which === 'webkit') {
    // WebKit keeps the failed download of code another part needs too until the page loads again.
    const said = await until(async () => /^Part of Bridge AI didn't load\s*Reload$/.test((await line.innerText().catch(() => '')).trim()), 15000, 200)
    ok(!!said && !(await broke()), 'WebKit keeps that download as failed: the page says a part of Bridge AI didn\'t load, with Reload (and nothing broken)', { line: await line.innerText().catch(() => null), broke: await broke() })
    if (said) await shot(phone, `${tag}lazy-retry-didnt-load`)
    // (Unless it has already loaded again by itself, at a quiet moment.)
    await line.click({ timeout: 3000 }).catch(() => {})
    const again = await until(async () => await back() && !(await line.count()), 20000, 300)
    ok(!!again, 'Reload: Bridge AI loads again, the line gone', { line: await line.innerText().catch(() => null), broke: await broke() })
  }
  await askCalc()
  const calcOpen = await until(async () => await calc.isVisible(), 20000, 200)
  ok(!!calcOpen && !(await broke()), which === 'webkit' ? 'and then Calculate opens' : 'and Calculate opens, its code having come once the link was back', { broke: await broke(), line: await line.innerText().catch(() => null) })
  if (calcOpen) await shot(phone, `${tag}lazy-retry-calc`)
  await calc.locator('.win-btn').click().catch(() => {})

  // The Tools page, a view (App.jsx).
  await phone.evaluate(() => { window.__dropOn = 'ToolsPage' })
  await tapPlace(app, 'tools', { timeout: 15000 })
  const toolsOpen = await until(async () => await dropped('ToolsPage') && await app.locator('.tl-page .tl-tile').first().isVisible(), 30000, 200)
  ok(!!toolsOpen && !(await broke()), 'the link drops while the Tools page\'s code is coming: it opens once the link is back (it said "This view hit an error", and Try again brought the same)', { dropped: await dropped('ToolsPage'), broke: await broke() })
  if (toolsOpen) await shot(phone, `${tag}lazy-retry-tools`)
  // And the computer's list of tools cut off as it comes again (asked for as after a change: a space
  // freed, an account switched): taken as an empty answer ({}), the page broke on it ("Cannot read
  // properties of undefined (reading 'filter')"); now it's a request that failed, and the page goes
  // on with the list it had.
  await phone.evaluate(() => { window.__dropOn = '/api/tools' })
  // (Asked for again until it is: one already on its way is shared, not asked for twice.)
  const listCut = await until(async () => { if (await dropped('/api/tools')) return true; await app.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-refetch', { detail: '/tools' }))); return false }, 20000, 1000)
  const still = listCut && await until(async () => !!(await back()) && await app.locator('.tl-page .tl-tile:not([data-where])').first().isVisible(), 15000, 200)
  ok(!!listCut && !!still && !(await broke()), 'the link drops while the computer\'s list of tools comes again: the Tools page carries on with the list it had (it broke: "This view hit an error")', { dropped: listCut, broke: await broke() })
  // (WebKit reports what the page was waiting on as its link dropped: withoutLinkDrop.)
  ok(!withoutLinkDrop(errors).length, 'no page errors', errors)
  await ctx.close()

  // ---------- On the computer: a view whose code doesn't come for a while ----------
  // (Its server starting again, say: Meetings' code turned away until it's let through.)
  const meetingsFile = new RegExp(`/assets/${fs.readdirSync(path.join(ROOT, 'dist', 'assets')).find((f) => /^Meetings-[\w-]+\.js$/.test(f))}$`)
  const away = { on: true, asked: 0 }
  const wide = await page(b, kit.url, { before: async (c) => { await noServiceWorker(c); await c.route(meetingsFile, (r) => { if (!away.on) return r.fallback(); away.asked++; return r.abort() }) } })
  await wide.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
  await wide.p.locator('.rail-nav-btn', { hasText: 'Meetings' }).first().click()
  const chip = wide.p.locator('.fresh-chip, .fresh-row')
  const saidWide = await until(async () => /Didn't load/.test(await chip.first().innerText().catch(() => '')), 30000, 300)
  ok(!!saidWide && !(await wide.p.locator('.crash').count()), 'a view whose code still hasn\'t come after 4 tries: the top bar says it didn\'t load, with Reload, and nothing is broken', { asked: away.asked, chip: await chip.first().innerText().catch(() => null), crash: await wide.p.locator('.crash').innerText().catch(() => null) })
  if (saidWide) await shot(wide.p, `${tag}lazy-retry-waiting-wide`)
  away.on = false
  const openedWide = await until(async () => await wide.p.locator('.mt-view .pane-head').first().isVisible() && !(await chip.count()), 40000, 300)
  ok(!!openedWide, 'it goes on asking, and once its code comes the view opens and that goes', { asked: away.asked, chip: await chip.count() })
  ok(!withoutLinkDrop(wide.errors).length, 'no page errors on the computer', wide.errors)
  await wide.ctx.close()
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-2000))
} finally {
  await b.close().catch(() => {})
  kit.stop()
  relay.stop()
}
process.exit(done().fail ? 1 : 0)
