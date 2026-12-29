// A part of Bridge AI loaded when it's needed, its code still on its way as the phone's link to the
// computer drops (src/lazyRetry.js), in the browser named by BRIDGE_TEST_BROWSER.
//   Without a browser: every part the app loads when it's needed goes through lazyRetry, none through
//   React's own lazy; code that couldn't come is asked for again until it comes, 1 s and then twice
//   as long each time, at most 5 s apart while the page is on the screen and up to 30 s while it
//   isn't, and at once when the link may be back (online, the page shown or its window brought
//   forward, the relay's link back, the live feed's); the page told after 4 tries and again once it
//   comes; the same error twice is the browser's own answer: code that threw as it ran is said, and
//   a download the browser keeps as failed waits for the page to load again, which the page says
//   (src/fresh.js).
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
//   tries the top bar says a part didn't load, with Reload; asked for on, at most 5 s apart while
//   it's on the screen, it opens within seconds of its code coming (it could be 30 s), and that
//   goes. A page not on the screen asks less often, but at once when the live feed is back.
//   On a phone, what opens over the page (New Agent, search, a sign-in) isn't in its first open:
//   pressed before its code is here, or with the link gone, it says it's opening, with Cancel, and
//   opens by itself once it comes.
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, startKit, startRelay, checks, until, browser, page, shot, tapPlace, noServiceWorker, phoneNotes, phoneSaw, withoutLinkDrop } from '../lib/harness.mjs'

// A page for it to listen on, on the screen or not (taken away before the browser's turn).
const win = new EventTarget()
const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
Object.assign(globalThis, { window: win, document: doc })
const { untilLoaded, partMissing, askAgainNow } = await import('../../src/lazyRetry.js')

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
const schedule = async () => {
  waits.length = 0
  let tries = 0
  const got = await untilLoaded(() => (++tries < 9 ? Promise.reject(new TypeError('Failed to fetch dynamically imported module')) : Promise.resolve('the module')))
  return { got, tries, waits: waits.join() }
}
const onScreen = await schedule()
doc.visibilityState = 'hidden'
const notShown = await schedule()
doc.visibilityState = 'visible'
globalThis.setTimeout = realTimeout
ok(onScreen.got === 'the module' && onScreen.tries === 9 && onScreen.waits === '1000,2000,4000,5000,5000,5000,5000,5000', 'code that couldn\'t come is asked for again until it comes: 1 s, then twice as long each time, at most 5 s apart while the page is on the screen (it went to 30 s: someone looking at it waited that long once the link was back)', onScreen)
ok(notShown.got === 'the module' && notShown.tries === 9 && notShown.waits === '1000,2000,4000,8000,16000,30000,30000,30000', 'and up to 30 s apart while it isn\'t', notShown)
// The link may be back: asked for again at once (a try neither counted towards telling the page nor
// a reason to wait longer). Online again, its window brought forward, the relay's link back (its
// page says so with bridge-settings), the page shown again (not when it's hidden), the live feed's.
{
  const waitsNow = []
  globalThis.setTimeout = (fn, ms) => { waitsNow.push(ms); return {} } // (not before the link is)
  const heardNow = []
  const stopNow = partMissing.subscribe(() => heardNow.push(partMissing.get()))
  let asks = 0
  const loading = untilLoaded(() => (++asks < 6 ? Promise.reject(new TypeError('Failed to fetch dynamically imported module')) : Promise.resolve('the module')))
  const settle = () => new Promise((r) => realTimeout(r, 20))
  const after = {}
  await settle()
  for (const [name, fire] of [['online', () => win.dispatchEvent(new Event('online'))], ['focus', () => win.dispatchEvent(new Event('focus'))], ['bridge-settings', () => win.dispatchEvent(new Event('bridge-settings'))],
    ['hidden', () => { doc.visibilityState = 'hidden'; doc.dispatchEvent(new Event('visibilitychange')) }], ['shown', () => { doc.visibilityState = 'visible'; doc.dispatchEvent(new Event('visibilitychange')) }], ['live feed', () => askAgainNow?.()]]) {
    fire()
    await settle()
    after[name] = asks
  }
  const gotNow = await Promise.race([loading, settle().then(() => 'still waiting')])
  globalThis.setTimeout = realTimeout
  stopNow()
  ok(gotNow === 'the module' && JSON.stringify(after) === JSON.stringify({ online: 2, focus: 3, 'bridge-settings': 4, hidden: 4, shown: 5, 'live feed': 6 }) && waitsNow.join() === '1000,1000,1000,1000,1000' && !heardNow.includes('waiting'),
    'the link may be back: asked for again at once (online, window brought forward, the relay\'s link back, the page shown, the live feed back), not when the page is hidden, and those tries neither tell the page a part didn\'t load nor make it wait longer', { gotNow, after, waitsNow, heardNow })
}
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

delete globalThis.window
delete globalThis.document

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
  // (Its server starting again, say: the code turned away until it's let through.) Tools and Studio,
  // whose code comes only when they're opened (Meetings' is fetched ahead, and asked for again then).
  const fileOf = (name) => new RegExp(`/assets/${fs.readdirSync(path.join(ROOT, 'dist', 'assets')).find((f) => new RegExp(`^${name}-[\\w-]+\\.js$`).test(f))}$`)
  const away = { ToolsPage: { on: true, asked: [] }, Studio: { on: true, asked: [] } }
  const wide = await page(b, kit.url, {
    before: async (c) => {
      await noServiceWorker(c)
      // Stand-ins: the page not on the screen (another window over it, or its tab not the one shown),
      // and the computer's live feed dropping (it connects again by itself).
      await c.addInitScript(() => {
        let hidden = false
        Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') })
        Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => hidden })
        window.__shown = (on) => { hidden = !on; document.dispatchEvent(new Event('visibilitychange')) }
        const feeds = []
        const Real = window.EventSource
        if (Real) window.EventSource = class extends Real { constructor(...a) { super(...a); feeds.push(this) } }
        window.__dropFeed = () => { for (const es of feeds) if (es.readyState !== 2 && String(es.url).includes('/api/events')) es.dispatchEvent(new Event('error')) }
      })
      for (const [name, part] of Object.entries(away)) {
        await c.route(fileOf(name), (r) => {
          if (!part.on) return r.fallback()
          part.asked.push(Date.now())
          // Let through from the first time it's asked for after a set moment: just turned away then.
          if (part.liftAt && Date.now() >= part.liftAt) { part.on = false; part.lifted = Date.now() }
          return r.abort()
        })
      }
    },
  })
  const apart = (part) => part.asked.map((t, i) => (i ? t - part.asked[i - 1] : 0))
  await wide.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
  const tools = away.ToolsPage
  const fetchedAhead = tools.asked.length
  await wide.p.locator('.rail-nav-btn', { hasText: 'Tools' }).first().click()
  const toolsAt = Date.now()
  const chip = wide.p.locator('.fresh-chip, .fresh-row')
  const crash = async () => ((await wide.p.locator('.crash').count()) ? wide.p.locator('.crash').first().innerText() : null)
  const saidWide = await until(async () => /Didn't load/.test(await chip.first().innerText().catch(() => '')), 30000, 300)
  ok(!!saidWide && !(await crash()) && !fetchedAhead, 'a view whose code still hasn\'t come after 4 tries: the top bar says it didn\'t load, with Reload, and nothing is broken', { fetchedAhead, asked: tools.asked.length, chip: await chip.first().innerText().catch(() => null), crash: await crash() })
  if (saidWide) await shot(wide.p, `${tag}lazy-retry-waiting-wide`)
  // Turned away for 20 s and more (by then it waited 16 s, then 30 s), let through just after.
  tools.liftAt = toolsAt + 20000
  const lifted = await until(() => tools.lifted, 45000, 100)
  const toolsWide = await until(async () => await wide.p.locator('.tl-page .tl-tile').first().isVisible() && !(await chip.count()), 20000, 200)
  const tookWide = toolsWide ? Date.now() - tools.lifted : null
  ok(!!lifted && !!toolsWide && tookWide <= 12000 && !(await crash()), 'on the screen it goes on asking at most 5 s apart: once its code comes, the view opens within seconds (it could be 30 s) and that line goes', { tookWide, apart: apart(tools), chip: await chip.count(), crash: await crash() })

  // Not on the screen it asks less often, but at once when the live feed is back.
  const studio = away.Studio
  await wide.p.evaluate(() => window.__shown(false))
  await wide.p.locator('.rail-nav-btn', { hasText: 'Studio' }).first().click()
  // (5 tries: the next is 16 s away.)
  const fifth = await until(() => studio.asked.length >= 5, 30000, 100)
  studio.on = false
  studio.lifted = Date.now()
  await wide.p.evaluate(() => window.__dropFeed())
  const studioWide = await until(() => wide.p.locator('.sd-home').first().isVisible(), 20000, 200)
  const tookHidden = studioWide ? Date.now() - studio.lifted : null
  ok(!!fifth && !!studioWide && tookHidden <= 10000 && !(await crash()), 'a page not on the screen asks less often, but at once when the live feed is back: the view opens then', { tookHidden, apart: apart(studio), crash: await crash() })
  await wide.p.evaluate(() => window.__shown(true))
  ok(!withoutLinkDrop(wide.errors).length, 'no page errors on the computer', wide.errors)
  await wide.ctx.close()

  // ---------- On a phone: what opens over the page, its code not here yet ----------
  // New Agent, search, a sign-in: no part of a phone's first open, fetched once it's at rest. Pressed
  // before then, or with the link gone, each says it's opening, with a way out, and opens when it comes.
  const late = { NewAgent: {}, SignInSheet: {} }
  for (const x of Object.values(late)) { x.asked = 0; x.how = 'hold'; x.held = new Promise((go) => { x.let = go }) }
  const small = await page(b, kit.url, {
    phone: true,
    before: async (c) => {
      await noServiceWorker(c)
      for (const [name, x] of Object.entries(late)) {
        await c.route(fileOf(name), async (r) => { x.asked++; if (x.how === 'away') return r.abort(); await x.held; return x.how === 'away' ? r.abort() : r.fallback() })
      }
    },
  })
  await small.p.waitForSelector('.tabbar button', { timeout: 20000 })
  const fire = (name, detail) => small.p.evaluate(([n, d]) => window.dispatchEvent(new CustomEvent(n, { detail: d })), [name, detail])
  const coming = small.p.locator('.part-coming')
  const broken = () => small.p.locator('.crash, .crash-screen').count()
  // Slow: said, and Cancel puts it away for good (it doesn't come up later by itself).
  await fire('bridge-new-agent', {})
  const slow = await until(async () => /Opening…\s*Cancel/.test(await coming.innerText().catch(() => '')), 5000, 50)
  if (slow) await shot(small.p, `${tag}lazy-retry-opening-phone`)
  await coming.getByRole('button', { name: 'Cancel' }).click({ timeout: 3000 }).catch(() => {})
  const gone = await until(async () => !(await coming.count()), 3000, 50)
  late.NewAgent.let()
  await small.p.waitForTimeout(800)
  const dialog = small.p.locator('.modal', { has: small.p.getByText('New Agent', { exact: true }) }).first()
  ok(!!slow && !!gone && !(await small.p.locator('.modal').count()), "a phone: New Agent pressed before its code is here: it says it's opening, with Cancel, which puts it away for good", { slow, gone, asked: late.NewAgent.asked })
  await fire('bridge-new-agent', {})
  ok(!!(await until(() => small.p.locator('.modal:not(.part-coming)').count(), 8000, 50)) && !(await coming.count()), 'and pressed again, it opens', { dialog: await dialog.count(), late: await coming.count() })
  // Gone: it goes on saying so, nothing is broken, and it opens by itself once its code can come.
  const sheet = late.SignInSheet
  sheet.how = 'away'
  sheet.let()
  await small.p.keyboard.press('Escape')
  await small.p.reload()
  await small.p.waitForSelector('.tabbar button', { timeout: 20000 })
  await fire('bridge-sign-in', { kind: 'claude' })
  const tried = await until(() => sheet.asked >= 3, 15000, 100)
  const waits = /Opening…\s*Cancel/.test(await coming.innerText().catch(() => ''))
  sheet.how = 'let'
  const opens = await until(async () => !(await coming.count()) && await small.p.locator('.modal, .sheet').first().isVisible(), 12000, 100)
  ok(!!tried && waits && !!opens && !(await broken()), "a phone: a sign-in pressed with the link gone: it goes on saying it's opening, and opens by itself once its code can come", { asked: sheet.asked, waits, opens, broken: await broken(), text: (await small.p.locator('body').innerText()).slice(0, 200) })
  ok(!withoutLinkDrop(small.errors).length, 'no page errors there', small.errors)
  await small.ctx.close()
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-2000))
} finally {
  await b.close().catch(() => {})
  kit.stop()
  relay.stop()
}
process.exit(done().fail ? 1 : 0)
