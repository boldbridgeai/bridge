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
import { startKit, startRelay, checks, until, browser, sleep, shot, browserNotice, phoneNotes, phoneSaw, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('phone-back')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const relay = await startRelay('phone-back')
const kit = await startKit('phone-back', { env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile)); return { BRIDGE_COMPUTER_NAME: 'Studio' } } })
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
// The link dropping and the page loading again cut off requests, which the page reports.
const real = (errors) => errors.filter((e) => !/^Error: (Your computer|Reconnecting|Connection lost|Studio)|due to access control checks|Load failed|WebSocket|Cannot load \.|Failed to fetch|NetworkError|cancelled/.test(e) && !browserNotice(e))
try {
  await kit.api('/setup', { name: 'Tester' })
  ok(!!(await until(async () => (await kit.api('/relay')).online, 20000)), 'Bridge AI connects to its relay')

  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2 })
  await ctx.addInitScript(() => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); localStorage.setItem('cc-ai-setup', JSON.stringify({ computer: 'asked' })); localStorage.setItem('cc-appearance', JSON.stringify({ mode: 'dark', theme: 'midnight', text: 'm' })) } catch { /* no storage */ } })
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
    await frame().locator('.m-acts button:has-text("New Agent")').click()
    await frame().locator('.m-view-back').waitFor({ timeout: 8000 }); await settle()
    await frame().locator('.m-view-back').click()
    await settle() // (it goes back once the board has stayed a moment)
    const listed = await until(async () => (await shows(500)) && (await frame()?.locator('.m-body .pane.board').count().catch(() => 0)) > 0 && !(await frame()?.locator('.m-view-back').count().catch(() => 1)), 10000, 200)
    const same = !!(await frame()?.evaluate(() => window.__same === true).catch(() => false))
    ok(!!listed && same, `${c.how}: ‹ Agents from a view in the Agents tab, back to where it opened: its board, Bridge AI as it was, the frame never blank`, { home, listed, same, frame: await frameNow() })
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

  // ---------- Back to Agents across every entry path, scroll, views, rapid Back, closed agent ----------
  await kit.api('/settings', { home: { on: true } }, 'PATCH')
  await kit.api('/agents/catalog')
  const dir = path.join(kit.home, 'code', 'demo')
  fs.mkdirSync(dir, { recursive: true })
  const a1 = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Alpha', newSpace: 'Demo', prompt: 'busy 1 history 60' })
  const a2 = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Beta', newSpace: 'Demo', prompt: 'busy 1' })
  const a3 = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Deploy', newSpace: 'Demo', prompt: 'ask npm run deploy' })
  await until(async () => {
    const f = await kit.api('/fleet')
    const ag = f.agents.filter((a) => !a.chief)
    return ag.length >= 3 && ag.some((a) => a.paneId === a3.paneId && a.status === 'blocked')
  }, 30000, 250)

  const agentsVisible = (minTiles = 1) => frame()?.evaluate((min) => {
    const body = document.querySelector('.m-body')
    const board = document.querySelector('.m-body .pane.board')
    const head = board?.querySelector('.pane-head')
    // (A card, or one line once it's idle: which one depends on how long the test has taken.)
    const tiles = [...document.querySelectorAll('.m-body .tile, .m-body .aline')]
    const tab = document.querySelector('.tabbar [role="tab"][aria-selected="true"]')?.dataset?.tab || ''
    const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) } }
    const br = r(board), hr = r(head), tr = r(tiles[0])
    const vh = window.innerHeight
    const inView = (x) => !!x && x.w > 100 && x.h > 20 && x.t >= 0 && x.t < vh && x.b > 0
    return {
      tab,
      board: br,
      head: hr,
      tiles: tiles.length,
      firstTile: tr,
      hasConsole: !!document.querySelector('.m-body .console'),
      mBodyScroll: body?.scrollTop ?? -1,
      winScroll: window.scrollY,
      vis: body ? getComputedStyle(body).visibility : '',
      histAgent: history.state?.bridgePhone?.place?.agent ?? null,
      ok: tab === 'agents' && !document.querySelector('.m-body .console') && inView(br) && inView(hr) && tiles.length >= min && inView(tr) && (body?.scrollTop ?? 0) === 0 && window.scrollY === 0 && getComputedStyle(body).visibility !== 'hidden',
    }
  }, minTiles).catch((e) => ({ ok: false, error: e.message }))
  const waitBoard = (minTiles = 1, ms = 10000) => until(async () => { const v = await agentsVisible(minTiles); return v?.ok ? v : null }, ms, 120)

  // Reload so Home is active and all three agents are present on the board.
  await p.goto(`${relay.url}/?load=10`)
  ok(!!(await opened()), 'Agents checks: Bridge AI opens with agents and Home enabled')
  await sleep(1700)
  await go('Agents')
  ok(!!(await waitBoard(3)), 'Agents board shows all launched agents inside the viewport', await agentsVisible(3))

  // 1. From Agents -> open Alpha -> scroll Chat -> tap ‹ -> board visible, scroll reset.
  await frame().locator('.tile-main, .aline-main', { hasText: 'Alpha' }).click()
  await frame().locator('.console .chat').waitFor({ timeout: 10000 })
  await settle()
  await frame().locator('.console .chat').evaluate((el) => { el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight) }).catch(() => {})
  await frame().locator('.console .back').click()
  await settle()
  ok(!!(await waitBoard(3)), 'Agents -> Alpha (scrolled chat) -> ‹: Agents board visibly rendered with scroll reset', await agentsVisible(3))

  // 2. Open Alpha -> switch to Terminal -> bridgeBack() AND browser p.goBack() -> board visible.
  await frame().locator('.tile-main, .aline-main', { hasText: 'Alpha' }).click()
  await frame().locator('.console').waitFor({ timeout: 10000 })
  await frame().locator('.console .seg button[title="Terminal"]').click()
  await settle()
  ok((await appBack()) === true && !!(await waitBoard(3)), 'Agents -> Alpha (Terminal) -> bridgeBack: Agents board visibly rendered', await agentsVisible(3))
  await frame().locator('.tile-main, .aline-main', { hasText: 'Alpha' }).click()
  await frame().locator('.console').waitFor({ timeout: 10000 })
  await settle()
  await p.goBack({ timeout: 5000 }).catch(() => null)
  ok(!!(await waitBoard(3)), 'Agents -> Alpha -> browser Back: Agents board visibly rendered', await agentsVisible(3))

  // 3. Rapid Back within SETTLE (<200ms): ‹ cancels pending push (no history desync), bridgeBack cancels pending push.
  await frame().locator('.tile-main, .aline-main', { hasText: 'Alpha' }).click()
  await sleep(40)
  await frame().locator('.console .back').click().catch(() => {})
  await sleep(550)
  const fastChevron = await agentsVisible(3)
  ok(!!fastChevron?.ok && fastChevron.histAgent === null, 'rapid open + ‹ (<200ms): stays on Agents board with history synchronized', fastChevron)
  await frame().locator('.tile-main, .aline-main', { hasText: 'Alpha' }).click()
  await sleep(40)
  const fastSwipe = await appBack()
  await sleep(550)
  const fastAfter = await agentsVisible(3)
  ok(fastSwipe === true && !!fastAfter?.ok && fastAfter.histAgent === null, 'rapid open + bridgeBack (<200ms): cancels pending step and stays on Agents board', { fastSwipe, fastAfter })
  // ‹, then another agent tapped while the page's own Back is on its way (held 700 ms here, as a
  // busy phone can take): the one tapped stays open, a step of its own, and Back from it is the
  // board. (The Back getting there showed the board over it.)
  await frame().locator('.tile-main, .aline-main', { hasText: 'Alpha' }).click()
  await frame().locator('.console').waitFor({ timeout: 10000 })
  await settle()
  await frame().evaluate(() => {
    const go = history.back.bind(history)
    window.__back = go
    window.__asked = 0
    window.__landed = false
    history.back = () => { window.__asked++; setTimeout(go, 700) }
    window.addEventListener('popstate', () => { window.__landed = true }, { once: true })
  })
  await frame().locator('.console .back').click()
  await until(() => frame().evaluate(() => window.__asked > 0), 5000, 20)
  await frame().locator('.tile-main, .aline-main', { hasText: 'Beta' }).click()
  await until(() => frame().evaluate(() => window.__landed), 5000, 50)
  const lateStep = await until(() => frame().evaluate((pane) => history.state?.bridgePhone?.place?.agent === pane, a2.paneId), 3000, 50)
  const late = await frame().evaluate(() => ({ open: !!document.querySelector('.m-body .console'), agent: document.querySelector('.m-body .composer textarea')?.placeholder || '', step: history.state?.bridgePhone?.place?.agent ?? null }))
  await frame().evaluate(() => { history.back = window.__back })
  const lateBack = (await appBack()) === true && !!(await waitBoard(3))
  ok(!!lateStep && late.open && /Beta/.test(late.agent) && lateBack, '‹, then another agent tapped before the phone has got back: that one stays open, a step of its own, and Back from it is the Agents board', { late, lateBack })

  // 4. Rapid double bridgeBack from first + 1 (fresh load on Agents -> Alpha) never overshoots into blank.
  await p.goto(`${relay.url}/?load=11`)
  ok(!!(await opened()), 'fresh load on Agents for rapid double Back')
  await sleep(1700)
  await frame().evaluate(() => { window.__same = true })
  await frame().locator('.tile-main, .aline-main', { hasText: 'Alpha' }).click()
  await frame().locator('.console').waitFor({ timeout: 10000 })
  await settle()
  const dbl = await p.evaluate(() => [window.bridgeBack?.(), window.bridgeBack?.()])
  await sleep(700)
  const dblBoard = await waitBoard(3)
  const dblSame = !!(await frame()?.evaluate(() => window.__same === true).catch(() => false))
  ok(dbl[0] === true && dbl[1] === false && !!dblBoard && dblSame, 'rapid double bridgeBack at first + 1: stops at Agents board, never overshoots or blanks frame', { dbl, dblBoard, dblSame })

  // 5. Reload-in-place (location.replace) on Agents -> open Alpha -> ‹ and bridgeBack stay alive (no about:blank).
  await p.evaluate(() => location.replace(location.href))
  ok(!!(await opened()), 'reload-in-place on Agents opens Bridge AI')
  await sleep(1700)
  await frame().evaluate(() => { window.__same = true })
  await frame().locator('.tile-main, .aline-main', { hasText: 'Alpha' }).click()
  await frame().locator('.console').waitFor({ timeout: 10000 })
  await settle()
  await frame().locator('.console .back').click()
  await sleep(700)
  const repChev = await waitBoard(3)
  const repChevSame = !!(await frame()?.evaluate(() => window.__same === true).catch(() => false))
  ok(!!repChev && repChevSame, 'after reload-in-place on Agents -> Alpha -> ‹: Agents board stays live (never about:blank)', { repChev, repChevSame })
  await frame().locator('.tile-main, .aline-main', { hasText: 'Alpha' }).click()
  await frame().locator('.console').waitFor({ timeout: 10000 })
  await settle()
  const repSwipe = await appBack()
  await sleep(700)
  const repSwipeBoard = await waitBoard(3)
  const repSwipeSame = !!(await frame()?.evaluate(() => window.__same === true).catch(() => false))
  ok(repSwipe === true && !!repSwipeBoard && repSwipeSame, 'after reload-in-place on Agents -> Alpha -> bridgeBack: Agents board stays live', { repSwipe, repSwipeBoard, repSwipeSame })

  // 6. Opening an agent from Home, Needs You, Chief, and ?agent=... deep link -> ‹ back to Agents board.
  await go('Home')
  const homeItem = frame().locator('.hm .ny-item', { hasText: 'Deploy' }).first()
  await homeItem.waitFor({ timeout: 15000 })
  await homeItem.locator('.ny-acts button.strong').evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await homeItem.locator('.ny-acts button.strong').click()
  await frame().locator('.console').waitFor({ timeout: 10000 })
  await settle()
  await frame().locator('.console .back').click()
  await settle()
  ok(!!(await waitBoard(3)), 'agent opened from Home -> ‹: Agents board visibly rendered', await agentsVisible(3))

  // (Needs You, with Home on: from Search.)
  await frame().locator('.search-btn').click()
  await frame().locator('.palette input').fill('Needs You')
  await frame().locator('.pal-item[data-id="a:needs"]').click()
  await settle()
  const nyItem = frame().locator('.ny-panel .ny-item', { hasText: 'Deploy' }).first()
  await nyItem.waitFor({ timeout: 15000 })
  await nyItem.locator('.ny-acts button.strong').click()
  await frame().locator('.console').waitFor({ timeout: 10000 })
  await settle()
  await frame().locator('.console .back').click()
  await settle()
  ok(!!(await waitBoard(3)), 'agent opened from Needs You -> ‹: Agents board visibly rendered', await agentsVisible(3))

  await go('Chief')
  await frame().evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })), a1.paneId)
  await frame().locator('.console').waitFor({ timeout: 10000 })
  await settle()
  await frame().locator('.console .back').click()
  await settle()
  ok(!!(await waitBoard(3)), 'agent opened from Chief -> ‹: Agents board visibly rendered', await agentsVisible(3))

  await p.goto(`${relay.url}/?agent=${encodeURIComponent(a1.paneId)}`)
  ok(!!(await opened()), 'deep link ?agent=... opens Bridge AI')
  await frame().locator('.console').waitFor({ timeout: 15000 })
  await sleep(1700)
  await frame().locator('.console .back').click()
  await settle()
  ok(!!(await waitBoard(3)), 'agent opened from ?agent=... deep link -> ‹: Agents board visibly rendered', await agentsVisible(3))

  // 7. Views opened from Agents' ⋯ (Issues, Map) -> back to Agents board.
  await frame().locator('.m-acts .m-acts-more').click()
  await frame().locator('.m-acts .menu-item', { hasText: 'Issues' }).click()
  await frame().locator('.m-view-back').waitFor({ timeout: 10000 })
  await settle()
  await frame().locator('.m-view-back').click()
  await settle()
  ok(!!(await waitBoard(3)), 'Agents -> Issues -> ‹ Agents: Agents board visibly rendered', await agentsVisible(3))
  await frame().locator('.m-acts .m-acts-more').click()
  await frame().locator('.m-acts .menu-item', { hasText: 'Issues' }).click()
  await frame().locator('.m-view-back').waitFor({ timeout: 10000 })
  await settle()
  ok((await appBack()) === true && !!(await waitBoard(3)), 'Agents -> Issues -> bridgeBack: Agents board visibly rendered', await agentsVisible(3))
  await frame().locator('.m-acts .m-acts-more').click()
  await frame().locator('.m-acts .menu-item', { hasText: 'Agent Map' }).click()
  await until(() => frame().evaluate(() => document.querySelector('#m-panel')?.dataset.place === 'map'), 8000, 100)
  await settle()
  ok((await appBack()) === true && !!(await waitBoard(3)), 'Agents -> Map -> bridgeBack: Agents board visibly rendered', await agentsVisible(3))

  // 8. Returning via Back after an agent was closed/removed lands cleanly on the Agents board.
  const betaInfo = (await kit.api('/fleet')).agents.find((a) => a.paneId === a2.paneId)
  await frame().locator('.tile-main, .aline-main', { hasText: 'Beta' }).click()
  await frame().locator('.console').waitFor({ timeout: 10000 })
  await settle()
  await go('Meetings')
  await kit.api(`/tabs/${encodeURIComponent(betaInfo.tabId)}/close`, {})
  await until(async () => !(await kit.api('/fleet')).agents.some((a) => a.paneId === a2.paneId), 15000, 200)
  await sleep(600)
  ok((await appBack()) === true && !!(await waitBoard(2)), 'Back to an agent closed meanwhile: falls back cleanly to visible Agents board', await agentsVisible(2))
  await shot(p, `${tag}phone-back-agents`)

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
