// Back on a phone through the phone page (relay/web), the page the apps run, in the browser named by
// BRIDGE_TEST_BROWSER: Bridge AI from the computer in its frame, each of its views a step in the
// page's history (src/phoneBack.js). The phone page is the Android app's stood in for (the
// window.bridgeAndroid it gives the page), so it has Add a computer.
//   The apps' own Back (bridgeBack, which the iPhone app's swipe from the edge asks): each view
//   before in turn, then nothing from the first (false), the page and Bridge AI still there.
//   Add a computer, then back to this one: the page's frame changes add no step of their own.
//   The page loaded again, as switching computers does (the iPhone app loads it afresh; a browser
//   or the Android app in place, location.replace), and Bridge AI opened again: Back (the browser's,
//   the Android app's WebView, WebKit's swipe), past its first view into what the page showed before
//   it loaded again, never leaves the frame blank. (WebKit took it back to a blank page there, a
//   black screen until the app was closed; Bridge AI opens in it again now.)
//   The page left and come back to (the browser's back-forward cache, or loaded again): Bridge AI is
//   there, and its link to the computer works.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startRelay, checks, until, browser, sleep, shot, browserNotice, phoneNotes, phoneSaw } from '../lib/harness.mjs'

const { ok, done } = checks('phone-back')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const relay = await startRelay('phone-back')
const kit = await startKit('phone-back', { env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile)); return { BRIDGE_COMPUTER_NAME: 'Studio' } } })
// The link dropping and the page loading again cut off requests, which the page reports.
const real = (errors) => errors.filter((e) => !/^Error: (Your computer|Reconnecting|Connection lost|Studio)|due to access control checks|Load failed|WebSocket|Cannot load \.|Failed to fetch|NetworkError|cancelled/.test(e) && !browserNotice(e))
try {
  await kit.api('/setup', { name: 'Tester' })
  ok(!!(await until(async () => (await kit.api('/relay')).online, 20000)), 'Bridge AI connects to its relay')

  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2 })
  await ctx.addInitScript(() => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); localStorage.setItem('cc-appearance', JSON.stringify({ mode: 'dark', theme: 'midnight', text: 'm' })) } catch { /* no storage */ } })
  if (which === 'webkit') await ctx.addInitScript(() => { if (window.PushManager) PushManager.prototype.getSubscription = async () => null })
  // The Android app, stood in for: its list of computers (this one), and Add a computer.
  await ctx.addInitScript(() => {
    if (window !== window.top) return
    window.__posts = []
    const post = (type, more) => window.__posts.push({ type, ...more })
    window.bridgeAndroid = {
      computers: () => JSON.stringify([{ relay: location.origin, name: 'Studio' }]),
      bundled: () => '[]',
      paired: () => post('paired'),
      name: (name) => post('name', { name }),
      open: (url) => post('open', { url }),
      pair: (link) => post('pair', { link }),
      forget: (url) => post('forget', { url }),
      activity: () => {},
      recording: () => {},
    }
  })
  await phoneNotes(ctx)
  const p = await ctx.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  // Bridge AI's frame (whatever it shows), and what it shows.
  const frame = () => p.frames().find((f) => f.parentFrame() === p.mainFrame())
  const frameNow = () => p.evaluate(() => {
    const f = document.getElementById('app')
    let href = null
    try { href = f.contentWindow.location.href } catch { /* another site */ }
    return { href, hidden: f.hidden, app: !!f.contentDocument?.querySelector('.tabbar') }
  }).catch((e) => ({ error: e.message }))
  const opened = () => until(async () => { const x = await frameNow(); return x.app && !x.hidden && x.href !== 'about:blank' ? x : null }, 30000, 200)
  // Where the phone is: its tab.
  const where = () => frame()?.evaluate(() => document.querySelector('.tabbar [role="tab"][aria-selected="true"] .tab-label')?.textContent?.trim() || '').catch(() => '') ?? ''
  const there = (want, ms = 8000) => until(async () => (await where()) === want, ms, 100)
  const settle = () => sleep(450) // a place is a step once it has stayed a moment
  const go = async (tab) => { await frame().locator('.tabbar [role="tab"]', { has: frame().locator('.tab-label', { hasText: new RegExp(`^${tab}$`) }) }).click(); await there(tab); await settle() }
  const length = () => p.evaluate(() => history.length)
  const appBack = () => p.evaluate(() => window.bridgeBack?.() ?? null)

  await p.goto(`${relay.url}/#pair=${(await kit.api('/relay/pair', {})).pairing.code}`, { waitUntil: 'commit' })
  await p.locator('#pair-go').click({ timeout: 15000 })
  const first = await opened()
  ok(!!first, 'paired: Bridge AI opens in the phone page', first || await phoneSaw(p))
  if (!first) throw new Error('Bridge AI didn\'t open')
  await sleep(1700) // (what it opens at is the first step)
  const start = await where()

  // ---------- the apps' own Back (the iPhone app's swipe asks it) ----------
  for (const tab of ['Agents', 'Meetings', 'Today']) await go(tab)
  const went = []
  for (const want of ['Meetings', 'Agents', start]) {
    const said = await appBack()
    went.push(said === true && await there(want) ? want : `${await where()} (not ${want}, said ${said})`)
    await settle()
  }
  ok(went.join(' | ') === `Meetings | Agents | ${start}`, 'the apps\' Back (bridgeBack): each view before, in turn, back to where it opened', went)
  const atFirst = await appBack()
  await sleep(800)
  const stays = await frameNow()
  ok(atFirst === false && stays.app && stays.href !== 'about:blank' && p.url().startsWith(relay.url) && await where() === start, 'and from the first, nothing before: it says so (the iPhone app does nothing more), and the page and Bridge AI stay', { atFirst, stays, url: p.url() })

  // ---------- the page's own frame changes: no steps of their own ----------
  await go('Agents')
  const before = await length()
  await p.evaluate(() => window.bridgeRelay.computers.add())
  await p.locator('#pair:not([hidden])').waitFor({ timeout: 8000 })
  await sleep(500)
  ok((await length()) === before, 'Add a computer: the frame let go of Bridge AI in place, no step added to the page\'s history', { before, now: await length() })
  // Back to this one ("Or go back to:"): the page loads again, on it.
  await p.locator('#pair .others button', { hasText: 'Studio' }).click()
  ok(!!(await opened()), 'back to this computer from Add a computer: Bridge AI opens again')

  // ---------- the page loaded again, then ‹ and Back ----------
  // The iPhone app opening the page afresh (switching computers, starting again), at an address of
  // its own each time, as a new page; a browser or the Android app switching computers in the page
  // (location.replace); Add a computer, then back to this one (the page loads again in place). Bridge
  // AI opens again where it was (the Agents tab's board); ‹ Agents from a view in it goes back to where it opened;
  // Back goes through the views since, and on into what the page showed before. (WebKit, in a page
  // loaded again in place, took Bridge AI's frame to a blank page going back to where it had opened
  // there, by ‹ as by Back.)
  const agentsBoard = async () => { await go('Agents'); if (await frame().locator('.m-view-back').count()) await go('Agents') }
  const shows = (ms = 10000) => until(async () => { const y = await frameNow(); return y.app && !y.hidden && y.href !== 'about:blank' ? y : null }, ms, 200)
  const cases = [
    { how: 'the iPhone app opening the page afresh (switching computers, starting again)', load: (k) => p.goto(`${relay.url}/?load=${k}`), app: true },
    { how: 'the page loaded again in place (switching computers in a browser, the Android app)', load: () => p.evaluate(() => location.replace(location.href)) },
    { how: 'Add a computer, then back to this one', load: async () => {
      await p.evaluate(() => window.bridgeRelay.computers.add())
      await p.locator('#pair .others button', { hasText: 'Studio' }).click({ timeout: 8000 })
    } },
  ]
  for (const [i, c] of cases.entries()) {
    // (Views before, so there's something from before to go back into; the Agents tab's board last, where it opens again.)
    await go('Meetings')
    await agentsBoard()
    await c.load(i + 1)
    if (!(await opened())) { ok(false, `${c.how}: Bridge AI opens`, await phoneSaw(p)); continue }
    await sleep(1700)
    const home = await where()
    if (c.app) {
      const addr = { page: p.url(), frame: await frameNow() }
      ok(addr.page === `${relay.url}/` && !/load=/.test(addr.frame.href || ''), `${c.how}: the page takes its address of its own back off, and Bridge AI isn't given it`, addr)
    }
    await frame().evaluate(() => { window.__same = true })
    // ‹ Agents, from a view in the Agents tab (New), back to where it opened.
    await frame().locator('.m-acts button[aria-label="Start something new"]').click()
    await frame().locator('.m-view-back').waitFor({ timeout: 8000 }); await settle()
    await frame().locator('.m-view-back').click()
    await settle() // (it goes back once the board has stayed a moment)
    const listed = await until(async () => (await shows(500)) && (await frame()?.locator('.m-body .pane.board').count().catch(() => 0)) > 0 && !(await frame()?.locator('.m-view-back').count().catch(() => 1)), 10000, 200)
    const same = !!(await frame()?.evaluate(() => window.__same === true).catch(() => false))
    ok(!!listed && (!c.app || same), `${c.how}: ‹ Agents from a view in the Agents tab, back to where it opened: its board${c.app ? ', Bridge AI as it was' : ''}, the frame never blank`, { home, listed, same, frame: await frameNow() })
    for (const tab of ['Meetings', 'Agents']) await go(tab)
    const seen = []
    if (c.app) {
      // The iPhone app's swipe: the apps' Back, through the views since, and nothing from the first.
      for (let k = 0; k < 3; k++) { const said = await appBack(); await sleep(700); seen.push(`${said}:${(await shows(3000)) ? await where() : 'blank'}`) }
      const kept = !!(await frame()?.evaluate(() => window.__same === true).catch(() => false))
      ok(seen.join(' | ') === `true:Meetings | true:${home} | false:${home}` && kept, `${c.how}: the swipe's Back to each view since, then nothing from where it opened, Bridge AI as it was`, { seen, kept })
    } else {
      for (let k = 0; k < 3; k++) {
        await p.goBack({ timeout: 5000 }).catch(() => null)
        await sleep(600)
        // (Bridge AI in the frame within a moment: the view before, or opened again where it opens.)
        const x = await shows()
        seen.push(x ? await where() || '?' : JSON.stringify(await frameNow()))
        if (!x) break
      }
      // (Safari, a page loaded again in place: WebKit still takes the frame to a blank page going
      // back to where Bridge AI opened there, and the page opens Bridge AI in it again. Chromium, the
      // Android app's, goes back to the view itself.)
      const views = which === 'chromium' ? seen.slice(0, 2).join(' | ') === `Meetings | ${home}` : seen[0] === 'Meetings'
      ok(seen.length === 3 && views && !seen.some((x) => x.startsWith('{')), `${c.how}: Back to each view since, then past where it opened into what the page showed before: Bridge AI in the frame every time, never left blank`, seen)
    }
    await shot(p, `${tag}phone-back-${i}`)
  }

  // ---------- the page left, and come back to ----------
  await go('Agents')
  await p.goto(`${relay.url}/_relay/health`)
  await sleep(500)
  await p.goBack()
  const cameBack = await opened()
  const link = cameBack && await until(() => frame()?.evaluate(() => fetch('/api/version').then((r) => r.ok)).catch(() => false), 30000, 300)
  ok(!!cameBack && !!link, 'left for another page and come back (from the back-forward cache, or loaded again): Bridge AI is there, and its link to the computer works', { cameBack, link })
  ok(real(errors).length === 0, 'no page errors', real(errors))
  await ctx.close()
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
  relay.stop()
  await sleep(100)
}
process.exit(done().fail ? 1 : 0)
