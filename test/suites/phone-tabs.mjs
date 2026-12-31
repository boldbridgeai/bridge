// The phone's tabs (src/components/PhoneTabs.jsx), in the browser named by BRIDGE_TEST_BROWSER: five
// slots along the bottom that never scroll (Home, or Today with Home turned off; Chief; Agents;
// Meetings; More), More's sheet holding Tools, Computer Use, Studio, Devices, Bots, Insights, Usage and Settings
// (Computer Use opens its box over the page: no place of its own).
//
// The five are real tabs (role tab, icon and name, 44 px or more, the body their tab panel), each the
// same width, at 320, 375, 390 and 430 px and with Appearance's largest text, no name cut short and
// nothing scrolling sideways; on a wider screen in the phone's layout (a tablet), they keep together in
// the middle. More opens its sheet from the bottom (a dialog): its places in order, each a squircle in
// its place's own colour over its name, a whole target, nothing cut short; one turned off (Tools,
// Bots) isn't there. Each opens its place in the page, More lit, and is marked in the sheet the next
// time it opens; Devices is Settings at Devices & Access (Computers), marked as Devices, and Settings
// from there its list. More counts what its places have waiting (Bots'). The sheet closes on a tap
// outside it, a swipe down (a short pull springs back) and Esc (the focus back on More), and when a
// place is opened from anywhere. A place reached from another (Needs You from a notification, Help
// from a link, the agent map from ⌘K, History by its keys, Terminals from Search, Settings from the
// top bar, Studio from a link) shows in the page and lights the tab it's reached from; Back goes
// through each in turn, More's places too, Settings where it was left. The phone's More of 3.24 and
// before, kept in a window (its tab, the view it showed, a step in its history), opens at that place
// now. Arrow keys, Home and End move between the tabs, round from the last to the first, the focus
// shown; Enter opens one, More's sheet with the focus in it, its arrow keys across and down, Tab kept
// inside it. The names are whole above an Android phone's own bar along the bottom (swipe or buttons), and
// where they were on an iPhone. Pictures of the bar and the sheet in a light and a dark theme at 390 and 320 px.
import { startKit, checks, until, sleep, browser, page, shot, phoneFaults, tapPlace } from '../lib/harness.mjs'

const { ok, done } = checks('phone-tabs')
const kit = await startKit('phone-tabs')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const NAMES = { home: 'Home', today: 'Today', mate: 'Chief', agents: 'Agents', meetings: 'Meetings', more: 'More' }
const BAR = ['today', 'mate', 'agents', 'meetings', 'more']
const MORE = ['tools', 'studio', 'devices', 'bots', 'insights', 'models', 'usage', 'settings']
// The sheet: More's places, and Computer Use (its box over the page) after Tools.
const SHEET = ['tools', 'computer-use', ...MORE.slice(1)].flatMap((x) => (x === 'usage' ? ['memory', 'to-keep', x] : [x])) // (Memory and To Keep open in Meetings.)
const MORE_NAMES = { tools: 'Tools', 'computer-use': 'Computer Use', studio: 'Studio', devices: 'Devices', bots: 'Bots', insights: 'Insights', models: 'Open Models', usage: 'Usage', settings: 'Settings' }
// Each place's colour, as the sidebar and Settings have it.
const COLORS = { tools: 'teal', 'computer-use': 'indigo', studio: 'orange', devices: 'green', bots: 'purple', insights: 'purple', models: 'orange', usage: 'indigo', settings: 'gray' }
Object.assign(MORE_NAMES, { memory: 'Memory', 'to-keep': 'To Keep' })
Object.assign(COLORS, { memory: 'orange', 'to-keep': 'green' })
// What each place shows in the page.
const SHOWS = {
  home: '.m-body .hm', mate: '.m-body :is(.mate-hero, .console)', agents: '.m-body .pane.board', meetings: '.m-body .m-meetings', today: '.m-body .m-today',
  needs: '.m-body > .ny-panel.in-tab', studio: '.m-body .m-place .sd-home', tools: '.m-body .m-place .tl-page', terminals: '.m-body .m-place .terms', map: '.m-body .m-place .am',
  bots: '.m-body .m-place .bh', insights: '.m-body .m-place .ip .ip-body', models: '.m-body .m-place .om .om-body', usage: '.m-body .m-place .ustats', history: '.m-body > .modal.history.in-tab', settings: '.m-body > .modal.settings.in-tab .st-list', help: '.m-body > .modal.manual.in-tab',
  devices: '.m-body > .modal.settings.in-tab .st-tabs [role="tab"][data-tab="machines"][aria-selected="true"]',
}
// Another computer's two waits, and a bot with three answers waiting.
const since = new Date().toISOString()
const wait = (id, about) => ({ id: `${id}@1`, paneId: id, seq: 1, type: 'permission', text: 'Do you want to proceed?', about, whole: about, qid: `q-${id}`, answers: [{ n: '1', title: 'Yes' }, { n: '3', title: 'No' }], machine: 'm-desk', device: 'Desk', online: true, since, agent: { title: about, kind: 'claude', kindLabel: 'Claude Code', project: 'docs', chief: false } })
const NEEDS = { items: [wait('w1:p1', 'npm run release'), wait('w1:p2', 'git push --tags')], devices: [{ id: null, name: 'Here', online: true }, { id: 'm-desk', name: 'Desk', online: true }] }
const counted = (c) => c.route(/\/api\/needs-you(\?|$)/, (r) => r.fulfill({ json: NEEDS }))

// The bar as it is: each tab's box, what's lit, the row's scroll, the panel.
const bar = (p) => p.evaluate(() => {
  const nav = document.querySelector('.tabbar')
  const row = nav?.querySelector('[role="tablist"]')
  if (!row) return null
  const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height } }
  return {
    box: box(row), scrolls: row.scrollWidth > row.clientWidth + 1,
    tabs: [...row.querySelectorAll('[role="tab"]')].map((e) => ({ id: e.dataset.tab, name: e.querySelector('.tab-label')?.textContent.trim(), icon: !!e.querySelector('.tab-icon svg'), on: e.getAttribute('aria-selected') === 'true', tabindex: e.tabIndex, controls: e.getAttribute('aria-controls'), popup: e.getAttribute('aria-haspopup'), expanded: e.getAttribute('aria-expanded'), cut: (() => { const l = e.querySelector('.tab-label'); return l.scrollWidth > l.clientWidth + 1 })(), badge: e.querySelector('.badge:not(.rec)')?.textContent.trim() || null, ...box(e) })),
    page: { wide: document.documentElement.scrollWidth - innerWidth, x: scrollX, y: scrollY },
    panel: document.querySelector('.m-body')?.getAttribute('role'), labelled: document.querySelector('.m-body')?.getAttribute('aria-labelledby'), place: document.querySelector('#m-panel')?.dataset.place,
  }
})
// More's sheet as it is, open.
const sheet = (p) => p.evaluate(() => {
  const s = document.querySelector('.more-sheet')
  if (!s) return null
  const box = (e) => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) } }
  return {
    role: s.getAttribute('role'), modal: s.getAttribute('aria-modal'), label: s.getAttribute('aria-label'), box: box(s),
    items: [...s.querySelectorAll('.more-item')].map((e) => ({ id: e.dataset.more, name: e.querySelector('.more-label')?.textContent.trim(), color: e.querySelector('.gi')?.dataset.c, glyph: !!e.querySelector('.gi svg'), current: e.getAttribute('aria-current') === 'page', badge: e.querySelector('.gi-b')?.textContent.trim() || null, cut: (() => { const l = e.querySelector('.more-label'); return l.scrollWidth > l.clientWidth + 1 })(), ...box(e) })),
    focus: document.activeElement?.dataset?.more || null,
  }
})
const lit = async (p) => (await bar(p))?.tabs.find((x) => x.on)?.id
// A place showing: its body there (sel, or as SHOWS has it), its tab lit (and the panel labelled by
// it), the sheet closed.
const showing = (p, place, slot, ms = 8000, sel = SHOWS[place]) => until(async () => {
  const g = await bar(p)
  return !!g && g.place === place && g.tabs.find((x) => x.on)?.id === slot && g.labelled === `m-tab-${slot}` && !(await p.locator('.more-sheet').count()) && await p.locator(sel).first().isVisible().catch(() => false)
}, ms, 100)
const closed = (p, ms = 3000) => until(async () => !(await p.locator('.more-back').count()), ms, 50)
// (A sheet some step left open is closed first, so one that didn't close fails only its own check.)
const openMore = async (p) => {
  if (await p.locator('.more-back').count()) { await p.keyboard.press('Escape'); await closed(p) }
  await p.locator('.tabbar [role="tab"][data-tab="more"]').click()
  await p.locator('.more-sheet').waitFor({ timeout: 5000 })
  await sleep(350)
}
// A finger on the sheet's grip, as a touch screen sends it (home-phone's finger): down, dy px further
// down over a quarter of a second, then let go.
const pullDown = (p, dy) => p.evaluate(async (dy) => {
  const el = document.querySelector('.more-grip')
  const r = el.getBoundingClientRect()
  const x = r.left + r.width / 2
  const y = r.top + r.height / 2
  const fire = (type, at) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 9, pointerType: 'touch', isPrimary: true, clientX: x, clientY: at, button: 0, buttons: type === 'pointerup' ? 0 : 1 }))
  fire('pointerdown', y)
  for (let i = 1; i <= 8; i++) { fire('pointermove', y + (dy * i) / 8); await new Promise((ok) => setTimeout(ok, 30)) }
  fire('pointerup', y + dy)
}, dy)
const send = (p, type, detail) => p.evaluate(([type, detail]) => window.dispatchEvent(new CustomEvent(type, { detail })), [type, detail])
const ready = async (p) => { await p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 }); await sleep(1700) }

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/settings', { trials: { 'slack-bot': true } }, 'PATCH')
  const bot = (await kit.api('/bots', { name: 'Hiring', description: 'Answers hiring questions' })).id
  // (The bot with three answers waiting: as /bots says it, over the one made.)
  const withBots = async (c) => c.route(/\/api\/bots(\?|$)/, async (r) => {
    const res = await r.fetch()
    const j = await res.json().catch(() => ({}))
    await r.fulfill({ json: { ...j, bots: (j.bots || []).map((x) => (x.id === bot ? { ...x, draft: false, waiting: 3, state: 'connected' } : x)) } })
  })

  // ---------- the five tabs, More's places, and each place in the page ----------
  {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true, before: async (c) => { await counted(c); await withBots(c) } })
    await ready(p)
    let g = await bar(p)
    ok(g.tabs.map((x) => x.id).join() === BAR.join() && g.tabs.every((x) => x.name === NAMES[x.id] && x.icon), 'five tabs: Today (Home turned off), Chief, Agents, Meetings and More, each an icon and its name', g.tabs.map((x) => `${x.id}:${x.name}`))
    ok(g.tabs.every((x) => x.h >= 44 && x.w >= 44 && x.controls === 'm-panel') && g.panel === 'tabpanel', 'each a real tab, 44 px or more each way, of the tab panel the body is', g.tabs.map((x) => [x.id, Math.round(x.w), Math.round(x.h)]))
    ok(g.tabs.every((x) => Math.abs(x.w - g.tabs[0].w) < 1) && Math.abs(g.tabs.at(-1).r - g.box.r) < 1 && Math.abs(g.tabs[0].l - g.box.l) < 1 && !g.scrolls, 'the five the same width, across the whole row, nothing to scroll', g.tabs.map((x) => Math.round(x.w)))
    ok(g.tabs.filter((x) => x.tabindex === 0).length === 1 && g.tabs.find((x) => x.tabindex === 0)?.on, 'the one lit is the one Tab reaches (the others by the arrow keys)')
    const more = g.tabs.find((x) => x.id === 'more')
    ok(more.popup === 'dialog' && more.expanded === 'false', 'More says it opens a sheet, closed', more)
    ok(!!(await until(async () => (await bar(p)).tabs.find((x) => x.id === 'more')?.badge === '3', 15000)), 'More counts what its places have waiting: Bots\' three answers', (await bar(p)).tabs.map((x) => [x.id, x.badge]))

    // The sheet: its places in order, each a squircle in its own colour over its name.
    await openMore(p)
    let s = await sheet(p)
    ok(s.role === 'dialog' && s.modal === 'true' && s.label === 'More' && (await bar(p)).tabs.find((x) => x.id === 'more').expanded === 'true', 'More opens its sheet, a dialog named More', s)
    ok(s.items.map((x) => x.id).join() === SHEET.join() && s.items.every((x) => x.name === MORE_NAMES[x.id] && x.glyph && x.color === COLORS[x.id]), 'its places in order: Tools, Computer Use, Studio, Devices, Bots, Insights, Memory, To Keep, Usage and Settings, each a squircle in its place\'s own colour (as the sidebar and Settings have it) over its name', s.items.map((x) => `${x.id}:${x.name}:${x.color}`))
    ok(s.items.find((x) => x.id === 'bots')?.badge === '3' && s.items.filter((x) => x.badge).length === 1, 'Bots\' count on its squircle', s.items.map((x) => [x.id, x.badge]))
    ok(s.items.every((x) => x.h >= 44 && x.w >= 44 && !x.cut) && s.box.b <= 844 + 1 && s.box.t > 844 / 3, 'each a whole target with its name whole, the sheet from the bottom (four rows of them, a third of the screen left above)', s)
    ok(s.focus === 'tools', 'the focus on its first place', s.focus)
    await p.keyboard.press('Escape')
    await closed(p)

    // Each of the four tabs, and each of More's places: in the page, its tab lit, marked in the sheet.
    const missing = []
    for (const id of ['today', 'mate', 'agents', 'meetings']) {
      await p.locator(`.tabbar [role="tab"][data-tab="${id}"]`).click()
      if (!(await showing(p, id, id))) missing.push({ id, g: await bar(p) })
    }
    for (const id of MORE) {
      await tapPlace(p, id)
      const place = id === 'devices' ? 'settings' : id
      const shown = await until(async () => (await bar(p)).place === place && (await lit(p)) === 'more' && !(await p.locator('.more-sheet').count()) && await p.locator(SHOWS[id]).first().isVisible().catch(() => false), 10000, 100)
      const h = await bar(p)
      const over = await p.locator('.modal-backdrop, .m-body [role="dialog"]').count()
      await openMore(p)
      const marked = (await sheet(p)).items.filter((x) => x.current).map((x) => x.id)
      await p.keyboard.press('Escape')
      await closed(p)
      if (!shown || h.labelled !== 'm-tab-more' || over || h.page.wide > 1 || marked.join() !== id) missing.push({ id, shown, place: h.place, on: h.tabs.find((x) => x.on)?.id, labelled: h.labelled, over, marked })
    }
    ok(!missing.length, 'each tab shows its place in the page, and each of More\'s too (More lit, the place marked in the sheet next time, the sheet closed), nothing wider than the phone', missing)
    // Computer Use: its box over the page (no place of its own), the sheet closed; its × closes it.
    await openMore(p)
    await p.locator('.more-item[data-more="computer-use"]').click()
    const box = await until(async () => !(await p.locator('.more-sheet').count()) && await p.locator('.sp-panel.standalone').isVisible().catch(() => false) && (await p.locator('.sp-title-wrap b').innerText().catch(() => '')) === 'Computer Use', 8000, 100)
    ok(!!box, 'Computer Use from More: its box over the page, named Computer Use, the sheet closed')
    await p.locator('.sp-close').click()
    ok(!!(await until(async () => !(await p.locator('.sp-panel').count()), 5000, 100)), 'and its × closes it')
    ok(await p.locator('.m-body .st-bar h3').innerText() === 'Settings', 'Settings from More, after Devices: Settings\' list', await p.locator('.m-body .st-bar h3').innerText().catch(() => ''))
    // Memory and To Keep: each at its page, in Meetings, whichever of the two was open before.
    for (const [id, at] of [['to-keep', '.m-meetings .mk-view'], ['memory', '.m-meetings .mm-page:not(.mm-focus)'], ['to-keep', '.m-meetings .mk-view']]) {
      await tapPlace(p, id)
      ok(!!(await until(async () => (await p.locator(at).isVisible().catch(() => false)) && (await lit(p)) === 'meetings' && !(await p.locator('.more-sheet').count()), 10000)), `More › ${MORE_NAMES[id]} opens it`, await bar(p))
    }
    // Devices: Settings at Devices & Access, at Computers, ‹ Settings beside it.
    await tapPlace(p, 'devices')
    await until(() => p.locator(SHOWS.devices).isVisible(), 5000)
    ok(await p.locator('.m-body .st-bar h3').innerText() === 'Devices & Access' && await p.locator('.m-body .st-bar .st-back').isVisible(), 'Devices: Settings at Devices & Access, its Computers, with ‹ Settings')
    await p.locator('.m-body .st-bar .st-back').click()
    await openMore(p)
    ok((await sheet(p)).items.filter((x) => x.current).map((x) => x.id).join() === 'settings', '‹ Settings from there: Settings\' list, Settings marked in the sheet')
    await p.keyboard.press('Escape')
    await closed(p)
    // A place tapped again: its top (Settings' list; Agents' board).
    await p.locator('.m-body .st-list-row', { hasText: 'You' }).first().click()
    await p.locator('.m-body .st-bar .st-back').waitFor({ timeout: 5000 })
    await tapPlace(p, 'settings')
    ok(!!(await until(() => p.locator('.m-body .st-list').isVisible(), 5000)), 'Settings tapped again in More: its list of sections')
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  }

  // ---------- closing the sheet ----------
  {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true })
    await ready(p)
    const before = await bar(p)
    const wrong = []
    // A tap outside it.
    await openMore(p)
    await p.mouse.click(195, 120)
    if (!(await closed(p))) wrong.push('a tap outside it')
    // Esc, the focus back on More.
    await openMore(p)
    await p.keyboard.press('Escape')
    if (!(await closed(p)) || (await p.evaluate(() => document.activeElement?.dataset?.tab)) !== 'more') wrong.push({ esc: await p.evaluate(() => document.activeElement?.dataset?.tab) })
    // A short pull springs back; a swipe down closes it.
    await openMore(p)
    await pullDown(p, 20)
    await sleep(500)
    const stayed = await sheet(p)
    if (!stayed || stayed.box.b > 845 || stayed.box.b < 843) wrong.push({ shortPull: stayed?.box })
    await pullDown(p, 160)
    if (!(await closed(p))) wrong.push('a swipe down')
    ok(!wrong.length, 'the sheet closes on a tap outside it, Esc (the focus back on More) and a swipe down; a short pull springs back', wrong)
    if (await p.locator('.more-back').count()) { await p.keyboard.press('Escape'); await closed(p) }
    ok((await bar(p)).place === before.place && (await lit(p)) === before.tabs.find((x) => x.on)?.id, 'and closing it changes nothing: the place it was over still showing', { before: before.place, now: (await bar(p)).place })
    // Opened, then a place opened from elsewhere (a link): it closes, and the place shows.
    await openMore(p)
    await send(p, 'bridge-open-agent', { paneId: 'view:studio' })
    ok(!!(await showing(p, 'studio', 'more')), 'a place opened from anywhere while it\'s open: it closes, and the place shows', await bar(p))
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  }

  // ---------- at every width, and the largest text ----------
  const fits = []
  for (const [width, text] of [[320, 'm'], [375, 'm'], [390, 'm'], [430, 'm'], [390, 'xl'], [320, 'xl']]) {
    const store = text === 'm' ? {} : { 'cc-appearance': { mode: 'light', theme: 'sky', text } }
    const { ctx, p, errors } = await page(b, kit.url, { phone: true, store })
    await p.setViewportSize({ width, height: 844 })
    await ready(p)
    const g = await bar(p)
    const say = `${width} px${text === 'm' ? '' : ', the largest text'}`
    if (g.tabs.length !== 5 || g.scrolls || g.page.wide > 1 || g.tabs.some((x) => x.cut || x.h < 44 || x.w < 44 || Math.abs(x.w - g.tabs[0].w) > 1)) fits.push({ say, tabs: g.tabs.map((x) => ({ id: x.id, w: Math.round(x.w), h: Math.round(x.h), cut: x.cut })), scrolls: g.scrolls, wide: g.page.wide })
    await openMore(p)
    const s = await sheet(p)
    const f = await phoneFaults(p, '.more-sheet')
    if (s.items.some((x) => x.cut || x.l < 0 || x.r > width) || Object.keys(f).length) fits.push({ say, sheet: s.items.map((x) => ({ id: x.id, cut: x.cut, l: x.l, r: x.r })), faults: f })
    if (width === 320 && text === 'xl') { await shot(p, `${tag}phone-tabs-more-largest-text`); await p.keyboard.press('Escape'); await closed(p); await shot(p, `${tag}phone-tabs-largest-text`) }
    if (errors.length) fits.push({ say, errors })
    await ctx.close()
  }
  ok(!fits.length, 'at 320, 375, 390 and 430 px, and with the largest text: five tabs the same width, each a whole target with its name whole, nothing scrolling sideways; More\'s sheet fits, its names whole (nothing wider, cut off, too small or covered)', fits)
  {
    // A tablet in the phone's layout: the five together in the middle, the sheet no wider than a phone's.
    const { ctx, p, errors } = await page(b, kit.url, { phone: true })
    await p.setViewportSize({ width: 820, height: 1180 })
    await ready(p)
    const g = await bar(p)
    await openMore(p)
    const s = await sheet(p)
    ok(g.tabs.length === 5 && g.box.w <= 600 && Math.abs(g.box.l - (820 - g.box.r)) <= 1 && s.box.w <= 560 && Math.abs(s.box.l - (820 - s.box.r)) <= 1, 'a tablet in the phone\'s layout: the five tabs together in the middle, the sheet in the middle no wider than a phone\'s', { bar: g.box, sheet: s.box })
    ok(!errors.length, 'no page errors there', errors)
    await ctx.close()
  }

  // ---------- places reached from another, each lighting the tab it's reached from; Back ----------
  {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true, before: counted })
    await ready(p)
    const missed = []
    const look = async (what, place, slot) => { if (!(await showing(p, place, slot))) missed.push({ what, place, slot, now: await bar(p).then((g) => ({ place: g.place, on: g.tabs.find((x) => x.on)?.id })) }); await sleep(400) }
    await send(p, 'bridge-open-manual', {})
    await look('a link to Help', 'help', 'more')
    await send(p, 'bridge-open-agent', { paneId: 'chief' })
    await look('Chief of Staff, from a link', 'mate', 'mate')
    await p.locator('.search-btn').click()
    await p.locator('.palette input').fill('Agent Map')
    await p.locator('.pal-item[data-id="a:map"]').click()
    await look('⌘K\'s Agent Map', 'map', 'agents')
    await p.locator('.topbar .settings-btn').click()
    await look('the top bar\'s Settings', 'settings', 'more')
    await send(p, 'bridge-open-agent', { paneId: 'view:studio' })
    await look('Studio, from a link', 'studio', 'more')
    await p.keyboard.press('ControlOrMeta+Shift+KeyF')
    await look('History, by its keys', 'history', 'agents')
    await p.locator('.search-btn').click()
    await p.locator('.palette input').fill('Terminals')
    await p.locator('.pal-item[data-id="a:terminals"]').click()
    await look('Search\'s Terminals', 'terminals', 'agents')
    ok(!missed.length, 'a place reached from another shows in the page, lighting the tab it\'s reached from (Help More, the agent map, History and Terminals Agents, Settings and Studio More)', missed)
    const back = []
    for (const [place, slot] of [['history', 'agents'], ['studio', 'more'], ['settings', 'more'], ['map', 'agents'], ['mate', 'mate'], ['help', 'more']]) {
      await p.goBack()
      back.push((await showing(p, place, slot)) ? place : `${(await bar(p)).place} (not ${place})`)
    }
    ok(back.join(' | ') === 'history | studio | settings | map | mate | help', 'Back goes to each place before, in turn, the tab it\'s reached from lit', back)
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
    // A notification about an agent that needs you: the app opens at Needs You, Agents lit (it
    // has the count with Home turned off).
    const n = await page(b, `${kit.url}?agent=w1:p1&inbox=1`, { phone: true, before: counted })
    await n.p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
    ok(!!(await showing(n.p, 'needs', 'agents', 10000)), 'a notification\'s link: Needs You, Agents lit', await bar(n.p))
    ok(!n.errors.length, 'no page errors there', n.errors)
    await n.ctx.close()
  }

  // ---------- Back through More's places; Settings where it was left ----------
  {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true })
    await ready(p)
    const tap = async (id, place, slot) => { await tapPlace(p, id); await showing(p, place, slot); await sleep(400) }
    await tap('mate', 'mate', 'mate')
    await tap('tools', 'tools', 'more')
    await tap('settings', 'settings', 'more')
    await p.locator('.m-body .st-list-row', { hasText: 'Notifications' }).first().click()
    await until(async () => (await p.locator('.m-body .st-bar h3').innerText().catch(() => '')) === 'Notifications', 5000)
    await sleep(400)
    await tap('agents', 'agents', 'agents')
    const went = []
    for (const [place, slot] of [['settings', 'more'], ['tools', 'more'], ['mate', 'mate']]) {
      await p.goBack()
      went.push((await showing(p, place, slot, 8000, place === 'settings' ? '.m-body > .modal.settings.in-tab' : SHOWS[place])) ? place : `${(await bar(p)).place} (not ${place})`)
      if (place === 'settings') went.push(await p.locator('.m-body .st-bar h3').innerText().catch(() => '?'))
    }
    ok(went.join(' | ') === 'settings | Notifications | tools | mate', 'Back from a place opened from More goes to the one before, each in turn, Settings where it was left', went)
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  }

  // ---------- the keyboard ----------
  {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true })
    await ready(p)
    await p.locator('.tabbar [role="tab"][data-tab="mate"]').click()
    await showing(p, 'mate', 'mate')
    const focused = () => p.evaluate(() => ({ id: document.activeElement?.dataset?.tab || document.activeElement?.dataset?.more || (document.activeElement?.matches('.more-switches .focus-row') ? 'focus' : document.activeElement?.matches('.more-switches .sound-btn') ? 'sounds' : null), ring: document.activeElement ? getComputedStyle(document.activeElement).outlineStyle : null }))
    await p.locator('.tabbar [role="tab"][aria-selected="true"]').focus()
    const steps = []
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'End', 'ArrowRight', 'ArrowLeft', 'Home']) { await p.keyboard.press(key); steps.push(await focused()) }
    ok(steps.map((x) => x.id).join() === 'agents,meetings,agents,more,today,more,today', 'arrow keys move between the tabs, round from the last to the first; End and Home to either end', steps)
    ok(steps.every((x) => x.ring === 'solid'), 'the focus shown on each', steps)
    ok(await lit(p) === 'mate', 'moving the focus opens nothing')
    await p.keyboard.press('End')
    await p.keyboard.press('Enter')
    await p.locator('.more-sheet').waitFor({ timeout: 5000 })
    await sleep(350)
    const inSheet = []
    inSheet.push(await focused())
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'End', 'Home', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) { await p.keyboard.press(key); inSheet.push(await focused()) }
    ok(inSheet.map((x) => x.id).join() === 'tools,computer-use,bots,devices,settings,tools,computer-use,tools,sounds,focus,settings', 'Enter on More opens its sheet, the focus on its first place; arrow keys across and down, Home and End, and Tab kept inside it, round by Focus and Sounds', inSheet)
    ok(inSheet.every((x) => x.ring === 'solid'), 'the focus shown there too', inSheet)
    await p.keyboard.press('ArrowLeft')
    await p.keyboard.press('Enter')
    ok(!!(await showing(p, 'usage', 'more')), 'Enter opens the place focused in it', await bar(p))
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  }

  // ---------- the phone's More of 3.24, kept in a window ----------
  {
    const cases = [
      [{ 'cc-mtab': 'more', 'cc-more-view': 'usage' }, 'usage', 'more'],
      [{ 'cc-mtab': 'more', 'cc-more-view': 'today' }, 'today', 'today'],
      [{ 'cc-mtab': 'more', 'cc-more-view': 'view:studio' }, 'studio', 'more'],
      [{ 'cc-mtab': 'more', 'cc-more-view': 'view:whiteboards' }, 'studio', 'more'],
      [{ 'cc-mtab': 'more', 'cc-more-view': 'view:tools' }, 'tools', 'more'],
      [{ 'cc-mtab': 'more', 'cc-more-view': 'view:map' }, 'map', 'agents'],
      [{ 'cc-mtab': 'more', 'cc-more-view': 'terminals' }, 'terminals', 'agents'],
      [{ 'cc-mtab': 'more', 'cc-more-view': 'view:bots:sessions' }, 'bots', 'more'],
      [{ 'cc-mtab': 'more', 'cc-more-view': null }, 'mate', 'mate'],
      [{ 'cc-mtab': 'herdr' }, 'terminals', 'agents'],
      [{ 'cc-mtab': 'agents', 'cc-more-view': 'view:tools' }, 'agents', 'agents'],
    ]
    const wrong = []
    for (const [store, want, slot] of cases) {
      const { ctx, p, errors } = await page(b, kit.url, { phone: true, store })
      await p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
      const there = await showing(p, want, slot, 10000)
      const kept = await p.evaluate(() => ({ tab: JSON.parse(localStorage.getItem('cc-mtab')), more: localStorage.getItem('cc-more-view'), in: JSON.parse(localStorage.getItem('cc-mtab-in') || '{}') }))
      const sub = want === 'bots' ? await p.locator('.bh').getAttribute('data-tab').catch(() => null) : null
      if (!there || kept.tab !== want || (kept.more && kept.more !== 'null') || (want === 'bots' && sub !== 'sessions') || errors.length) wrong.push({ store, want, g: await bar(p), kept, sub, errors })
      await ctx.close()
    }
    ok(!wrong.length, 'a window left at the phone\'s More of 3.24 opens at the place it showed (Bots at the tab it showed; More\'s list, as a first open; the Terminals tab of 3.8.3, Terminals), its tab lit, and keeps nothing of More', wrong)
    // A step of its history from then: Back to it shows where that is now.
    const { ctx, p, errors } = await page(b, kit.url, { phone: true })
    await ready(p)
    await p.evaluate(() => {
      history.pushState({ bridgePhone: { place: { tab: 'more', more: 'usage' }, key: 'then', n: 1 } }, '')
      history.pushState({ bridgePhone: { place: { tab: 'mate' }, key: 'now', n: 2 } }, '')
    })
    await p.goBack()
    ok(!!(await showing(p, 'usage', 'more')), 'a step in its history from then, gone Back to: Usage, More lit', await bar(p))
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  }

  // ---------- Home on: Home first, Today and Needs You under it ----------
  await kit.api('/settings', { home: { on: true } }, 'PATCH')
  {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true, store: { 'cc-mtab': 'agents', 'cc-home-on': true }, before: counted })
    await ready(p)
    const g = await bar(p)
    ok(g.tabs.map((x) => x.id).join() === ['home', ...BAR.slice(1)].join(), 'with Home on: Home first, then Chief, Agents, Meetings and More', g.tabs.map((x) => x.id))
    await send(p, 'bridge-open-card', { id: 'bulb' })
    ok(!!(await showing(p, 'today', 'home')), 'Today (Search\'s Add an idea, Home\'s Calendar, a link): in the page, Home lit', await bar(p))
    await send(p, 'bridge-needs-you', {})
    ok(!!(await showing(p, 'needs', 'home')), 'Needs You: in the page, Home lit', await bar(p))
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  }
  await kit.api('/settings', { home: { on: false } }, 'PATCH')

  // ---------- a place turned off isn't in More ----------
  await kit.api('/settings', { tools: { on: false }, trials: { 'slack-bot': false } }, 'PATCH')
  {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true })
    await ready(p)
    await until(async () => { await openMore(p); const s = await sheet(p); await p.keyboard.press('Escape'); await closed(p); return !s.items.some((x) => x.id === 'bots' || x.id === 'tools') }, 10000, 300)
    await openMore(p)
    const s = await sheet(p)
    ok(s.items.map((x) => x.id).join() === 'computer-use,studio,devices,insights,models,memory,to-keep,usage,settings', 'Tools and Bots turned off: not in More, the rest in order', s.items.map((x) => x.id))
    await shot(p, `${tag}phone-tabs-more-fewer`)
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  }
  await kit.you('/settings', { tools: { on: true }, trials: { 'slack-bot': true } }, 'PATCH')

  // ---------- clear of the phone's own bar along the bottom ----------
  // (The room a phone says to leave there, as Android's WebView gives it to the page: 16 or 24 px where you
  // swipe, 48 with the three buttons. An iPhone's 34 is mostly air around its thin line, so its names go lower.
  // Chromium alone can be told one.)
  if (which === 'chromium') {
    for (const [width, look] of [[390, { mode: 'light', theme: 'sky' }], [320, { mode: 'dark', theme: 'midnight' }]]) {
      const { ctx, p, errors } = await page(b, kit.url, { ...look, phone: true })
      await p.setViewportSize({ width, height: 844 })
      await ready(p)
      const cdp = await ctx.newCDPSession(p)
      const at = async (bottom) => {
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: bottom === 34 ? 47 : 24, topMax: 47, bottom, bottomMax: bottom, left: 0, right: 0 } })
        await sleep(200)
        return p.evaluate(() => Math.min(...[...document.querySelectorAll('.tabbar .tab-label')].map((e) => innerHeight - e.getBoundingClientRect().bottom)))
      }
      for (const [inset, what] of [[24, 'a bar you swipe along'], [16, 'a thinner one'], [48, 'three buttons']]) {
        const clear = await at(inset)
        ok(clear >= inset && clear <= inset + 8, `${width}: an Android phone with ${what} (${inset} px): every name whole above it, and no higher than that takes`, clear)
        if (inset !== 16) await shot(p, `${tag}phone-tabs-android-${inset}-${look.mode}-${width}`, { clip: { x: 0, y: 844 - 120, width, height: 120 } })
      }
      const iphone = await at(34), none = await at(0)
      ok(Math.abs(iphone - 24) < 1.5 && Math.abs(none - 8) < 1.5, `${width}: an iPhone's, and a phone with none, as they were`, { iphone, none })
      ok(!errors.length, `${width}: no page errors`, errors)
      await ctx.close()
    }
  }

  // ---------- as it looks ----------
  for (const width of [390, 320]) {
    for (const look of [{ mode: 'light', theme: 'sky' }, { mode: 'dark', theme: 'midnight' }]) {
      const { ctx, p, errors } = await page(b, kit.url, { ...look, phone: true, before: async (c) => { await counted(c); await withBots(c) } })
      await p.setViewportSize({ width, height: 844 })
      await ready(p)
      await shot(p, `${tag}phone-tabs-${look.mode}-${width}`)
      await shot(p, `${tag}phone-tabs-bar-${look.mode}-${width}`, { clip: { x: 0, y: 844 - 80, width, height: 80 } })
      await openMore(p)
      await shot(p, `${tag}phone-tabs-more-${look.mode}-${width}`)
      await p.locator('.more-item[data-more="tools"]').click()
      await showing(p, 'tools', 'more')
      await sleep(600)
      await shot(p, `${tag}phone-tabs-tools-${look.mode}-${width}`)
      ok(!errors.length, `${look.mode} ${width}: no page errors`, errors)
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
