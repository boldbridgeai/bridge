// The phone's tabs (src/components/PhoneTabs.jsx), in the browser named by BRIDGE_TEST_BROWSER: one
// row along the bottom that scrolls sideways, every place in it, nothing behind a More.
//
// Every tab is there, in order (Home first when it's on; Tools and Bots when they are), each a real
// tab (role tab, icon and name, 44 px or more), and each shows its place in the tab's body: Needs You,
// History, Settings and Help too, in the page rather than over it. That it scrolls is plain to see at
// 320, 375, 390 and 430 px, and with Appearance's largest text: the last tab in view is cut part way,
// the edge with more past it fades, no name is cut short; the row starts 20 px or more in from the
// left edge (the iPhone app's own swipe back starts there), pans only sideways, keeps its overscroll to
// itself, and the page never scrolls sideways. A count on Needs You and on Bots shows on its tab, and
// a dot at the edge a tab with a count is scrolled out past. The tab showing is brought into view
// whatever picked it (a link, ⌘K, a notification, the top bar's Settings, Back, the app opening at
// it), without the page moving; where the row was scrolled to is kept for the window across a reload
// and not for another window. Back goes to the tab before, and Settings where it was left. The
// phone's More of 3.24 and before, kept in a window (its tab, the view it showed, a step in its
// history), opens at the tab that place is now. Arrow keys, Home and End move between the tabs (round
// from the last to the first), the focus shown; Enter opens one. Pictures of the row in a light and a
// dark theme at 390 px.
import { startKit, checks, until, sleep, browser, page, shot } from '../lib/harness.mjs'

const { ok, done } = checks('phone-tabs')
const kit = await startKit('phone-tabs')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const NAMES = { home: 'Home', mate: 'Chief', agents: 'Agents', meetings: 'Meetings', today: 'Today', needs: 'Needs You', studio: 'Studio', tools: 'Tools', terminals: 'Terminals', map: 'Agent Map', bots: 'Bots', usage: 'Usage', history: 'History', settings: 'Settings', help: 'Help' }
// What each tab shows in its body.
const SHOWS = {
  home: '.m-body .hm', mate: '.m-body :is(.mate-hero, .console)', agents: '.m-body .pane.board', meetings: '.m-body .m-meetings', today: '.m-body .m-today',
  needs: '.m-body > .ny-panel.in-tab', studio: '.m-body .m-place .sd-home', tools: '.m-body .m-place .tl-page', terminals: '.m-body .m-place .terms', map: '.m-body .m-place .am',
  bots: '.m-body .m-place .bh', usage: '.m-body .m-place .ustats', history: '.m-body > .modal.history.in-tab', settings: '.m-body > .modal.settings.in-tab .st-list', help: '.m-body > .modal.manual.in-tab',
}
const ORDER = ['mate', 'agents', 'meetings', 'today', 'needs', 'studio', 'tools', 'terminals', 'map', 'bots', 'usage', 'history', 'settings', 'help']
// Another computer's two waits, and a bot with an answer waiting: counts on Needs You and Bots.
const since = new Date().toISOString()
const wait = (id, about) => ({ id: `${id}@1`, paneId: id, seq: 1, type: 'permission', text: 'Do you want to proceed?', about, qid: `q-${id}`, answers: [{ n: '1', title: 'Yes' }, { n: '3', title: 'No' }], machine: 'm-desk', device: 'Desk', online: true, since, agent: { title: about, kind: 'claude', kindLabel: 'Claude Code', project: 'docs', chief: false } })
const NEEDS = { items: [wait('w1:p1', 'npm run release'), wait('w1:p2', 'git push --tags')], devices: [{ id: null, name: 'Here', online: true }, { id: 'm-desk', name: 'Desk', online: true }] }
const counted = async (c) => {
  await c.route(/\/api\/needs-you(\?|$)/, (r) => r.fulfill({ json: NEEDS }))
}

// The row as it is: each tab's box, the row's, how far it's scrolled, its classes, the dots.
const bar = (p) => p.evaluate(() => {
  const nav = document.querySelector('.tabbar')
  const row = nav?.querySelector('[role="tablist"]')
  if (!row) return null
  const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height } }
  const cs = getComputedStyle(row)
  return {
    box: box(row), x: row.scrollLeft, max: row.scrollWidth - row.clientWidth, cls: nav.className,
    touch: cs.touchAction, over: cs.overscrollBehaviorX, mask: cs.maskImage || cs.webkitMaskImage || 'none',
    tabs: [...row.querySelectorAll('[role="tab"]')].map((e) => ({ id: e.dataset.tab, name: e.querySelector('.tab-label')?.textContent.trim(), icon: !!e.querySelector('.tab-icon svg'), on: e.getAttribute('aria-selected') === 'true', tabindex: e.tabIndex, controls: e.getAttribute('aria-controls'), cut: (() => { const l = e.querySelector('.tab-label'); return l.scrollWidth > l.clientWidth + 1 })(), badge: e.querySelector('.badge:not(.rec)')?.textContent.trim() || null, badgeBox: e.querySelector('.badge:not(.rec)') ? box(e.querySelector('.badge:not(.rec)')) : null, ...box(e) })),
    dots: [...nav.querySelectorAll('.tabbar-dot')].map((d) => ({ side: d.classList.contains('l') ? 'l' : 'r', ...box(d) })),
    page: { wide: document.documentElement.scrollWidth - innerWidth, x: scrollX, y: scrollY, top: document.querySelector('.app')?.getBoundingClientRect().top },
    panel: document.querySelector('.m-body')?.getAttribute('role'), labelled: document.querySelector('.m-body')?.getAttribute('aria-labelledby'),
  }
})
const onTab = async (p) => (await bar(p))?.tabs.find((x) => x.on)?.id
// Whole in view: inside the row and out from under a fade on a side with more past it.
const whole = (g, id) => {
  const x = g.tabs.find((t) => t.id === id)
  if (!x) return false
  const fl = g.x > 2 ? 24 : 0
  const fr = g.x < g.max - 2 ? 24 : 0
  return x.l >= g.box.l + fl - 1 && x.r <= g.box.r - fr + 1
}
const settled = async (p, id, ms = 6000) => until(async () => { const g = await bar(p); if (!g || !whole(g, id) || !g.tabs.find((x) => x.id === id)?.on) return false; await sleep(150); const h = await bar(p); return Math.abs(h.x - g.x) < 1 && h }, ms, 150)
const send = (p, type, detail) => p.evaluate(([type, detail]) => window.dispatchEvent(new CustomEvent(type, { detail })), [type, detail])
const ready = async (p) => { await p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 }); await sleep(1700) }

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/settings', { trials: { 'slack-bot': true } }, 'PATCH')
  const bot = (await kit.api('/bots', { name: 'Hiring', description: 'Answers hiring questions' })).id
  // (The bot with an answer waiting: as /bots says it, over the one made.)
  const withBots = async (c) => c.route(/\/api\/bots(\?|$)/, async (r) => {
    const res = await r.fetch()
    const j = await res.json().catch(() => ({}))
    await r.fulfill({ json: { ...j, bots: (j.bots || []).map((x) => (x.id === bot ? { ...x, draft: false, waiting: 3, state: 'connected' } : x)) } })
  })

  // ---------- every tab, and its place in its body ----------
  {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true, before: async (c) => { await counted(c); await withBots(c) } })
    await ready(p)
    let g = await bar(p)
    ok(g.tabs.map((x) => x.id).join() === ORDER.join() && g.tabs.every((x) => x.name === NAMES[x.id] && x.icon), 'one row of tabs, every place in it in order, each an icon and its name, and no More', g.tabs.map((x) => `${x.id}:${x.name}`))
    ok(g.tabs.every((x) => x.h >= 44 && x.w >= 44 && x.controls === 'm-panel') && g.panel === 'tabpanel', 'each a real tab, 44 px or more each way, of the tab panel the body is', g.tabs.map((x) => [x.id, Math.round(x.w), Math.round(x.h)]))
    ok(g.tabs.filter((x) => x.tabindex === 0).length === 1 && g.tabs.find((x) => x.tabindex === 0)?.on, 'the one showing is the one Tab reaches (the others by the arrow keys)')
    ok(!!(await until(async () => { const h = await bar(p); return h.tabs.find((x) => x.id === 'needs')?.badge === '2' && h.tabs.find((x) => x.id === 'bots')?.badge === '3' }, 15000)), 'Needs You counts what waits on you, and Bots what its bots have waiting, on their tabs', (await bar(p)).tabs.map((x) => [x.id, x.badge]))
    const missing = []
    const closes = []
    for (const id of ORDER) {
      await p.locator(`.tabbar [role="tab"][data-tab="${id}"]`).click()
      const shown = await p.locator(SHOWS[id]).first().waitFor({ timeout: 10000 }).then(() => true, () => false)
      const h = await bar(p)
      const over = await p.locator('.modal-backdrop, .m-body [role="dialog"]').count()
      if (!shown || !h.tabs.find((x) => x.id === id)?.on || h.labelled !== `m-tab-${id}` || over || h.page.wide > 1) missing.push({ id, shown, on: await onTab(p), labelled: h.labelled, over, wide: h.page.wide })
      if (await p.locator('.m-body :is([aria-label="Close settings"], [aria-label="Close Help"], .modal.history .modal-head .win-btn, .ny-head .win-btn)').count()) closes.push(id)
    }
    ok(!missing.length, 'each tab shows its place in its body (Needs You, History, Settings and Help too, not over the page), and nothing is wider than the phone', missing)
    ok(!closes.length, 'none of them has a close or a Back of its own: each is a place, as the other tabs are', closes)
    // A tab tapped again: its top (Settings' list).
    await p.locator('.tabbar [role="tab"][data-tab="settings"]').click()
    await p.locator('.m-body .st-list-row', { hasText: 'You' }).first().click()
    await p.locator('.m-body .st-bar .st-back').waitFor({ timeout: 5000 })
    await p.locator('.tabbar [role="tab"][data-tab="settings"]').click()
    ok(!!(await until(() => p.locator('.m-body .st-list').isVisible(), 5000)), 'Settings tapped again: its list of sections')
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  }

  // ---------- that it scrolls: plain to see, at every width ----------
  const fits = []
  for (const [width, text] of [[320, 'm'], [375, 'm'], [390, 'm'], [430, 'm'], [390, 'xl'], [320, 'xl']]) {
    const store = text === 'm' ? {} : { 'cc-appearance': { mode: 'light', theme: 'sky', text } }
    const { ctx, p, errors } = await page(b, kit.url, { phone: true, store })
    await p.setViewportSize({ width, height: 844 })
    await ready(p)
    const g = await settled(p, 'mate') || await bar(p)
    // The tab the row's right edge goes through, and how much of it shows.
    const edge = g.tabs.find((x) => x.l < g.box.r - 1 && x.r > g.box.r + 1)
    const part = edge ? (g.box.r - edge.l) / edge.w : 0
    const say = `${width} px${text === 'm' ? '' : ', the largest text'}`
    if (!(g.x === 0 && part > 0.25 && part < 0.75 && /more-r/.test(g.cls) && !/more-l/.test(g.cls) && /gradient/.test(g.mask))) fits.push({ say, x: g.x, edge: edge?.id, part, cls: g.cls, mask: g.mask })
    if (g.tabs.some((x) => x.cut)) fits.push({ say, cut: g.tabs.filter((x) => x.cut).map((x) => x.id) })
    if (!(g.box.l >= 20 && g.touch === 'pan-x' && g.over === 'contain')) fits.push({ say, left: g.box.l, touch: g.touch, over: g.over })
    // At the far end: the other edge fades, the last tab whole, and the page still doesn't scroll sideways.
    await p.evaluate(() => { const r = document.querySelector('.tabbar [role="tablist"]'); r.scrollLeft = r.scrollWidth })
    await sleep(300)
    const e = await bar(p)
    if (!(/more-l/.test(e.cls) && !/more-r/.test(e.cls) && e.tabs.at(-1).r <= e.box.r + 1 && e.page.wide <= 1 && e.page.x === 0)) fits.push({ say, end: e.cls, last: e.tabs.at(-1), page: e.page })
    if (width === 390 && text === 'xl') await shot(p, `${tag}phone-tabs-largest-text`)
    if (errors.length) fits.push({ say, errors })
    await ctx.close()
  }
  ok(!fits.length, 'at 320, 375, 390 and 430 px, and with the largest text: the last tab in view cut part way, the edge with more past it faded (the other way at the end), no name cut short, the row 20 px or more in from the left edge, panning only sideways with its overscroll its own, and the page never scrolling sideways', fits)

  // ---------- a count out of view: a dot at that edge ----------
  {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true, before: async (c) => { await counted(c); await withBots(c) } })
    await ready(p)
    await until(async () => (await bar(p)).tabs.find((x) => x.id === 'bots')?.badge === '3', 15000)
    const wrong = []
    // Where each badge is, and so which dots there should be, at the start, along the way and at the end.
    for (const to of [0, 0.25, 0.5, 0.75, 1]) {
      await p.evaluate((to) => { const r = document.querySelector('.tabbar [role="tablist"]'); r.scrollLeft = Math.round((r.scrollWidth - r.clientWidth) * to) }, to)
      await sleep(250)
      const g = await bar(p)
      const want = { l: false, r: false }
      for (const x of g.tabs.filter((t) => t.badgeBox)) {
        if (x.badgeBox.r < g.box.l + 24) want.l = true
        if (x.badgeBox.l > g.box.r - 24) want.r = true
      }
      const got = { l: g.dots.some((d) => d.side === 'l'), r: g.dots.some((d) => d.side === 'r') }
      const inBar = g.dots.every((d) => d.t >= g.box.t - 2 && d.b <= g.box.b && (d.side === 'l' ? d.l < g.box.l + 24 : d.r > g.box.r - 24))
      if (got.l !== want.l || got.r !== want.r || !inBar) wrong.push({ to, want, got, dots: g.dots })
      if (to === 0 && !got.r) wrong.push({ to, says: 'at the start, Needs You and Bots are past the right edge' })
      if (to === 1 && !got.l) wrong.push({ to, says: 'at the end, they are past the left edge' })
    }
    ok(!wrong.length, 'a tab with a count scrolled out of view leaves a dot at that edge, inside the row\'s bar, and none when every count is in view', wrong)
    await p.evaluate(() => { const r = document.querySelector('.tabbar [role="tablist"]'); r.scrollLeft = 0 })
    await sleep(250)
    await shot(p, `${tag}phone-tabs-dot`, { clip: { x: 0, y: 844 - 80, width: 390, height: 80 } })
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  }

  // ---------- the tab showing, brought into view ----------
  {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true, before: counted })
    await ready(p)
    const missed = []
    const look = async (what, id) => {
      const g = await settled(p, id)
      if (!g) { const h = await bar(p); missed.push({ what, id, on: await onTab(p), x: h.x, inView: whole(h, id) }); return }
      if (g.page.x !== 0 || g.page.y !== 0 || Math.abs(g.page.top) > 1) missed.push({ what, page: g.page })
    }
    await send(p, 'bridge-open-manual', {})
    await look('a link to Help', 'help')
    await send(p, 'bridge-open-agent', { paneId: 'chief' })
    await look('Chief of Staff, from a link', 'mate')
    await p.locator('.search-btn').click()
    await p.locator('.palette input').fill('Agent Map')
    await p.locator('.pal-item[data-id="a:map"]').click()
    await look('⌘K\'s Agent Map', 'map')
    await p.locator('.topbar .settings-btn').click()
    await look('the top bar\'s Settings', 'settings')
    await send(p, 'bridge-open-agent', { paneId: 'view:studio' })
    await look('Studio, from a link', 'studio')
    await p.goBack()
    await look('Back, to Settings', 'settings')
    await p.goBack()
    await look('Back, to the agent map', 'map')
    await p.goBack()
    await look('Back, to Chief of Staff', 'mate')
    await p.goBack()
    await look('Back, to Help', 'help')
    ok(!missed.length, 'the tab showing is brought into view, whatever picked it (a link, ⌘K, the top bar, Back), and the page doesn\'t move', missed)
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
    // A notification about an agent that needs you: the app opens at Needs You, in view.
    const n = await page(b, `${kit.url}?agent=w1:p1&inbox=1`, { phone: true, before: counted })
    await n.p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
    ok(!!(await settled(n.p, 'needs', 10000)) && await n.p.locator(SHOWS.needs).isVisible(), 'a notification\'s link: Needs You, in view', await bar(n.p))
    ok(!n.errors.length, 'no page errors there', n.errors)
    await n.ctx.close()
  }

  // ---------- Back, from tab to tab; Settings where it was left ----------
  {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true })
    await ready(p)
    const tap = async (id) => { await p.locator(`.tabbar [role="tab"][data-tab="${id}"]`).click(); await settled(p, id); await sleep(400) }
    await tap('needs')
    await tap('settings')
    await p.locator('.m-body .st-list-row', { hasText: 'Notifications' }).first().click()
    await until(async () => (await p.locator('.m-body .st-bar h3').innerText().catch(() => '')) === 'Notifications', 5000)
    await sleep(400)
    await tap('help')
    const went = []
    for (const want of ['settings', 'needs', 'mate']) {
      await p.goBack()
      went.push((await settled(p, want)) ? want : `${await onTab(p)} (not ${want})`)
      if (want === 'settings') went.push(await p.locator('.m-body .st-bar h3').innerText().catch(() => '?'))
    }
    ok(went.join(' | ') === 'settings | Notifications | needs | mate', 'Back goes to the tab before, each in turn, and Settings is where it was left', went)
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  }

  // ---------- where the row was, kept for the window ----------
  {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true })
    await ready(p)
    await p.locator('.tabbar [role="tab"][data-tab="meetings"]').click()
    await settled(p, 'meetings')
    await p.evaluate(() => { document.querySelector('.tabbar [role="tablist"]').scrollLeft = 120 })
    await sleep(500)
    await p.reload()
    await ready(p)
    const again = await bar(p)
    ok(Math.abs(again.x - 120) <= 2 && again.tabs.find((x) => x.on)?.id === 'meetings', 'reloaded: the row where it was scrolled to, with its tab', { x: again.x, on: await onTab(p), kept: await p.evaluate(() => JSON.stringify(Object.entries(sessionStorage))) })
    const other = await ctx.newPage()
    await other.goto(kit.url)
    await ready(other)
    const g = await bar(other)
    ok(g.x === 0, 'another window of its own: the row from its start (its tab in view)', { x: g.x })
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  }

  // ---------- the keyboard ----------
  {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true })
    await ready(p)
    const focused = () => p.evaluate(() => ({ id: document.activeElement?.dataset?.tab || null, ring: document.activeElement ? getComputedStyle(document.activeElement).outlineStyle : null }))
    await p.locator('.tabbar [role="tab"][aria-selected="true"]').focus()
    const steps = []
    await p.keyboard.press('ArrowRight'); steps.push(await focused())
    await p.keyboard.press('ArrowRight'); steps.push(await focused())
    await p.keyboard.press('ArrowLeft'); steps.push(await focused())
    await p.keyboard.press('End'); await sleep(600); steps.push(await focused())
    const end = await bar(p)
    await p.keyboard.press('ArrowRight'); steps.push(await focused())
    await p.keyboard.press('ArrowLeft'); steps.push(await focused())
    await p.keyboard.press('Home'); steps.push(await focused())
    ok(steps.map((x) => x.id).join() === 'agents,meetings,agents,help,mate,help,mate', 'arrow keys move between the tabs, round from the last to the first; End and Home to either end', steps)
    ok(steps.every((x) => x.ring === 'solid'), 'the focus shown on each', steps)
    ok(whole(end, 'help'), 'a tab the focus moves to comes into view', end.x)
    ok(await onTab(p) === 'mate', 'moving the focus opens nothing')
    await p.keyboard.press('End')
    await p.keyboard.press('Enter')
    const opened = await settled(p, 'help')
    ok(!!opened && await p.locator(SHOWS.help).isVisible(), 'Enter opens the one focused', { on: await onTab(p), x: (await bar(p)).x, focused: await focused() })
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  }

  // ---------- the phone's More of 3.24, kept in a window ----------
  {
    const cases = [
      [{ 'cc-mtab': 'more', 'cc-more-view': 'usage' }, 'usage'],
      [{ 'cc-mtab': 'more', 'cc-more-view': 'today' }, 'today'],
      [{ 'cc-mtab': 'more', 'cc-more-view': 'view:studio' }, 'studio'],
      [{ 'cc-mtab': 'more', 'cc-more-view': 'view:whiteboards' }, 'studio'],
      [{ 'cc-mtab': 'more', 'cc-more-view': 'view:tools' }, 'tools'],
      [{ 'cc-mtab': 'more', 'cc-more-view': 'view:map' }, 'map'],
      [{ 'cc-mtab': 'more', 'cc-more-view': 'terminals' }, 'terminals'],
      [{ 'cc-mtab': 'more', 'cc-more-view': 'view:bots:sessions' }, 'bots'],
      [{ 'cc-mtab': 'more', 'cc-more-view': null }, 'mate'],
      [{ 'cc-mtab': 'herdr' }, 'terminals'],
      [{ 'cc-mtab': 'agents', 'cc-more-view': 'view:tools' }, 'agents'],
    ]
    const wrong = []
    for (const [store, want] of cases) {
      const { ctx, p, errors } = await page(b, kit.url, { phone: true, store })
      await p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
      const there = await settled(p, want, 10000) && await p.locator(SHOWS[want]).first().waitFor({ timeout: 10000 }).then(() => true, () => false)
      const kept = await p.evaluate(() => ({ tab: JSON.parse(localStorage.getItem('cc-mtab')), more: localStorage.getItem('cc-more-view'), in: JSON.parse(localStorage.getItem('cc-mtab-in') || '{}') }))
      const sub = want === 'bots' ? await p.locator('.bh').getAttribute('data-tab').catch(() => null) : null
      if (!there || kept.tab !== want || (kept.more && kept.more !== 'null') || (want === 'bots' && sub !== 'sessions') || errors.length) wrong.push({ store, want, on: await onTab(p), kept, sub, errors })
      await ctx.close()
    }
    ok(!wrong.length, 'a window left at the phone\'s More of 3.24 opens at the tab its place is now (Bots at the tab it showed; More\'s list, as a first open; the Terminals tab of 3.8.3, Terminals), in view, and keeps nothing of More', wrong)
    // A step of its history from then: Back to it shows where that is now.
    const { ctx, p, errors } = await page(b, kit.url, { phone: true })
    await ready(p)
    await p.evaluate(() => {
      history.pushState({ bridgePhone: { place: { tab: 'more', more: 'usage' }, key: 'then', n: 1 } }, '')
      history.pushState({ bridgePhone: { place: { tab: 'mate' }, key: 'now', n: 2 } }, '')
    })
    await p.goBack()
    ok(!!(await settled(p, 'usage')) && await p.locator(SHOWS.usage).isVisible(), 'a step in its history from then, gone Back to: Usage, its tab now', await onTab(p))
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  }

  // ---------- Home on: first, and Today a tab still ----------
  await kit.api('/settings', { home: { on: true } }, 'PATCH')
  {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true, store: { 'cc-mtab': 'agents', 'cc-home-on': true } })
    await ready(p)
    const g = await bar(p)
    ok(g.tabs.map((x) => x.id).join() === ['home', ...ORDER].join(), 'with Home on: Home first, then the rest (Today one of them)', g.tabs.map((x) => x.id))
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  }
  await kit.api('/settings', { home: { on: false } }, 'PATCH')

  // ---------- as it looks ----------
  for (const look of [{ mode: 'light', theme: 'sky' }, { mode: 'dark', theme: 'midnight' }]) {
    const { ctx, p, errors } = await page(b, kit.url, { ...look, phone: true, before: counted })
    await ready(p)
    await shot(p, `${tag}phone-tabs-${look.mode}`)
    await shot(p, `${tag}phone-tabs-bar-${look.mode}`, { clip: { x: 0, y: 844 - 80, width: 390, height: 80 } })
    await send(p, 'bridge-open-manual', {})
    await settled(p, 'help')
    await shot(p, `${tag}phone-tabs-help-${look.mode}`)
    ok(!errors.length, `${look.mode}: no page errors`, errors)
    await ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
