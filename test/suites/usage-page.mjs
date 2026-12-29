// Insights › Usage as people have had it (src/components/UsageStats.jsx, insights/YearMap.jsx), in the
// browser named by BRIDGE_TEST_BROWSER, on a computer (light and dark, 1440 and 1280 wide) and a phone (390
// and 320), over two months made up in test/lib/histories.mjs. It was taken apart once, and put back:
//   "Activity, past year" first, across the page, a whole year of squares however little there is, with its
//     figure to pick and what a day says when it's pointed at.
//   Then the tiles and the streak, Daily by model, Models, By account, Projects, By weekday and By hour,
//     each there and in that order; the ranges and agents it had; a click on a model or a project filters.
//   A model's colour is its own: the same in every chart, range and filter, and none is another's.
//   No findings on it: those are Overview's.
//   With nothing in the logs: the year, empty, and a line that says what fills it.
//   While it's being worked out again, what was there stays, and it says so.
//   A model whose price isn't known has a dash for its cost, never $0.00.
// The accounts' own sums are usage-accounts.mjs's, Every Provider usage-everywhere.mjs's, and the theme's
// colours insights-theme.mjs's.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, browser, page, shot, phoneFaults, spills, tapPlace, withoutCutOff, noServiceWorker, changeAnswer, testClock, IS_WIN } from '../lib/harness.mjs'
import * as people from '../lib/histories.mjs'

const { ok, done } = checks('usage-page')
const clock = testClock(process.env.BRIDGE_TEST_CLOCK || '2026-12-16 15:40')
people.from(+clock.at)
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
// What Claude Code counts itself (its messages, sessions and hours), as its stats-cache.json has them.
const counts = (home) => {
  const day = (ago) => new Date(+clock.at - ago * 864e5).toLocaleDateString('en-CA')
  fs.writeFileSync(path.join(home, '.claude', 'stats-cache.json'), JSON.stringify({ version: 2, lastComputedDate: day(0), dailyActivity: [40, 21, 9, 3, 2, 1].map((ago) => ({ date: day(ago), messageCount: 40 + ago, sessionCount: 3, toolCallCount: 9 })), dailyModelTokens: [], modelUsage: {}, totalSessions: 18, totalMessages: 316, firstSessionDate: `${day(40)}T09:00:00.000Z`, hourCounts: { 9: 7, 14: 11, 22: 2 } }))
}
const kitFor = (name, seed) => startKit(`usage-page-${name}`, {
  window: true,
  // (ccusage, which counts the tokens, runs on node, which a kit's PATH doesn't have.)
  env: ({ home, data, bin }) => { seed?.({ home, data }); if (IS_WIN) fs.writeFileSync(path.join(bin, 'node.cmd'), `@"${process.execPath}" %*\r\n`); else fs.symlinkSync(process.execPath, path.join(bin, 'node')); return clock.env },
})
const open = async (kit, { phone = false, before, ...o } = {}) => {
  const w = await page(b, phone ? kit.url : `${kit.url}/?insights=usage`, { window: kit.windowSecret, phone, ...o, before: async (c) => { await clock.install(c); await noServiceWorker(c); await before?.(c) } })
  if (phone) { await tapPlace(w.p, 'insights'); await w.p.locator('.ip.phone [data-view="usage"]').tap() }
  const us = w.p.locator('.ip .ustats')
  await us.locator('.us-heat').waitFor({ timeout: 60000 })
  return { ...w, us }
}
const card = (us, id) => us.locator(`[data-section="${id}"]`)
const text = (l) => l.innerText().then((s) => s.replace(/\s+/g, ' ').trim(), () => '')
const PARTS = ['year', 'days', 'models', 'accounts', 'projects', 'weekdays', 'hours', 'counted']
const TILES = ['tokens', 'cost', 'active', 'streak', 'busiest', 'top']
// The year: how many squares and weeks, how much of its card it takes, and whether it's before all the rest.
const yearOf = (us) => us.evaluate((el) => {
  const sec = el.querySelector('[data-section="year"]'), svg = sec.querySelector('svg'), all = [...svg.querySelectorAll('.us-hm')]
  const css = getComputedStyle(sec), inner = sec.getBoundingClientRect().width - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)
  const top = sec.getBoundingClientRect().top - el.closest('.ip-body').getBoundingClientRect().top
  return { days: all.length, from: all[0].dataset.day, to: all.at(-1).dataset.day, filled: all.filter((x) => !x.classList.contains('l0')).length, wide: svg.getBoundingClientRect().width / inner, first: el.querySelector('[data-section], .us-tiles') === sec, top }
})
const whole = async (p, name, width) => {
  const tall = await p.locator('.ip-body').first().evaluate((e) => e.scrollHeight)
  await p.setViewportSize({ width, height: Math.min(9000, tall + 160) }); await p.waitForTimeout(350)
  await shot(p, `${tag}${name}`)
  await p.setViewportSize({ width, height: width < 500 ? 844 : 900 })
}

const kit = await kitFor('many', (k) => { people.many(k); counts(k.home) })
try {
  await kit.api('/setup', { name: 'Tester' })
  for (const mode of ['light', 'dark']) {
    const { p, ctx, errors, us } = await open(kit, { mode })
    await until(async () => (await us.locator('[data-section]').count()) >= PARTS.length, 30000)
    // ---------- Every part it had, in its order ----------
    const y = await yearOf(us)
    ok(y.days >= 365 && y.first && y.top < 120 && y.wide > 0.95 && y.to === '2026-12-16', `${mode}: Activity, past year is first: a whole year of squares, across the page`, y)
    ok(await text(card(us, 'year').locator('h4')) === 'Activity, past year', `${mode}: by the name it had`)
    const there = await us.locator('[data-section]').evaluateAll((all) => all.map((e) => e.dataset.section))
    ok(PARTS.every((x) => there.includes(x)) && PARTS.filter((x) => there.includes(x)).join() === there.filter((x) => PARTS.includes(x)).join(), `${mode}: then ${PARTS.slice(1, -1).join(', ')}`, there)
    const tiles = await us.locator('.us-tiles [data-stat]').evaluateAll((all) => all.map((e) => e.dataset.stat))
    ok(TILES.join() === tiles.join(), `${mode}: with its tiles: ${TILES.join(', ')}`, tiles)
    const order = await us.evaluate((el) => ['[data-section="year"]', '.us-tiles', '[data-section="days"]', '[data-section="models"]', '[data-section="weekdays"]'].map((s) => el.querySelector(s).getBoundingClientRect().top))
    ok(order.every((v, i) => !i || v > order[i - 1]), `${mode}: the year, the tiles, the days, then the lists`, order)
    ok(!(await p.locator('.ip :is(.fd, .fds, .rp, .in-headline)').count()), `${mode}: no findings on it`)
    ok(!/NaN|undefined|null/.test(await text(us)), `${mode}: nothing broken in what it says`, (await text(us)).slice(0, 300))
    for (const width of [1440, 1280]) { await p.setViewportSize({ width, height: 900 }); await p.waitForTimeout(300); const out = await spills(p, '.ip'); ok(!out.length && (await yearOf(us)).wide > 0.95, `${mode}, ${width} wide: nothing cut short, and the year still reaches the edge`, out) }
    await whole(p, `usage-page-${mode}`, 1440)

    if (mode === 'light') {
      // ---------- A day pointed at, and the figure picked ----------
      const sq = card(us, 'year').locator('.us-hm:not(.l0)').last()
      await sq.hover()
      const said = await text(us.locator('.us-tip'))
      ok(/^\w{3}, Dec \d+, 2026 [\d.]+[KMB]? tokens · \$[\d.,]+/.test(said), 'a day pointed at says its date, tokens and cost', said)
      await p.mouse.move(5, 5)
      const pick = async (row, id) => { await row.locator(`[role="tab"][data-year="${id}"], [role="tab"][data-trend="${id}"]`).click() }
      ok((await card(us, 'year').locator('[data-year]').allInnerTexts()).join() === 'Tokens,Cost', 'with both agents: tokens or cost')
      await pick(card(us, 'year'), 'cost')
      ok(/Cost per day/.test(await card(us, 'year').locator('svg').getAttribute('aria-label')), 'Cost: the squares are of cost', await card(us, 'year').locator('svg').getAttribute('aria-label'))
      await pick(card(us, 'year'), 'tokens')
      await us.locator('[data-agent="claude"]').click()
      ok(!!(await until(async () => (await card(us, 'year').locator('[data-year]').allInnerTexts()).join() === 'Tokens,Cost,Messages,Sessions', 30000)), 'Claude alone: messages and sessions too, from its own counts', await card(us, 'year').locator('[data-year]').allInnerTexts())
      await pick(card(us, 'year'), 'messages')
      ok((await yearOf(us)).filled === 6 && (await us.locator('[data-stat="sessions"]').count()) === 1, 'a square for each day it counted, and a tile of its sessions', await yearOf(us))
      await pick(card(us, 'year'), 'tokens')
      const hour = card(us, 'hours').locator('.us-col')
      ok(await hour.count() === 24 && await card(us, 'weekdays').locator('.us-col').count() === 7, 'By hour has 24, By weekday 7')
      await hour.nth(14).hover()
      ok(/2 PM · 11 sessions/.test((await text(card(us, 'hours'))).replace(/\u202f/g, ' ')), 'an hour pointed at says how many began in it', await text(card(us, 'hours')))
      await p.mouse.move(5, 5)
      await us.locator('[data-agent="all"]').click()
      await until(async () => (await card(us, 'models').locator('[data-model]').count()) > 1, 30000)

      // ---------- Ranges ----------
      ok((await us.locator('[data-range]').allInnerTexts()).join() === '7D,30D,90D,6M,All', 'the ranges it had', await us.locator('[data-range]').allInnerTexts())
      const hues = () => card(us, 'models').locator('[data-model]').evaluateAll((all) => Object.fromEntries(all.map((e) => [e.dataset.model, getComputedStyle(e.querySelector('.us-sw')).backgroundColor])))
      const own = await hues()
      ok(Object.keys(own).length >= 2 && new Set(Object.values(own)).size === Object.keys(own).length, 'each model has a colour of its own', own)
      const bars = async () => card(us, 'days').locator('g[data-day]').count()
      const same = []
      for (const [id, n] of [['7', 7], ['90', null], ['all', null], ['30', 30]]) {
        await us.locator(`[data-range="${id}"]`).click()
        await p.waitForTimeout(200)
        if (n) ok(await bars() === n, `${n} days: that many bars, also where the logs have fewer`, await bars())
        const now = await hues(), drawn = await card(us, 'days').locator('rect[data-model]').evaluateAll((all) => Object.fromEntries(all.map((e) => [e.dataset.model, getComputedStyle(e).fill])))
        same.push([id, Object.entries(now).every(([m, c]) => own[m] === undefined || own[m] === c) && Object.entries(drawn).every(([m, c]) => !now[m] || now[m] === c)])
      }
      ok(same.every(([, x]) => x), 'and keeps it over every range, in the list and in the bars alike', same)

      // ---------- Click to filter ----------
      const rows = card(us, 'models').locator('[data-model]')
      const last = await rows.last().getAttribute('data-model'), all = await text(us.locator('[data-stat="tokens"] .us-tile-val'))
      await rows.last().locator('button').click()
      ok(!!(await until(async () => (await rows.count()) === 1 && (await text(us.locator('[data-stat="tokens"] .us-tile-val'))) !== all, 5000)) && (await hues())[last] === own[last], 'a click on a model shows it alone, in its own colour still', await hues())
      ok(await rows.first().locator('button').getAttribute('aria-pressed') === 'true' && !(await us.locator('[data-stat="top"]').count()), 'its row is marked, with no Top model of one')
      await us.locator('button', { hasText: 'Clear filters' }).click()
      ok(await text(us.locator('[data-stat="tokens"] .us-tile-val')) === all && JSON.stringify(await hues()) === JSON.stringify(own), 'Clear filters: all of it again, in the same colours')
      const proj = card(us, 'projects').locator('[data-project]')
      const n = await proj.count()
      await proj.nth(1).locator('button').click()
      ok(!!(await until(async () => (await proj.count()) === 1, 5000)) && Object.entries(await hues()).every(([m, c]) => own[m] === c), 'a click on a project does too', [n, await hues()])
      await proj.first().locator('button').click()
      ok(await proj.count() === n, 'and clicked again, lets go')
      // Accounts by the colours they have in the rest of the app.
      // (Each agent's are told apart among themselves, beside the agent's own mark: usage-accounts.mjs.)
      const acct = await card(us, 'accounts').locator('[data-acct]').evaluateAll((els) => els.map((e) => [e.dataset.acct, e.querySelector('.us-sw') && getComputedStyle(e.querySelector('.us-sw')).backgroundColor, !!e.querySelector('.pv-tile, .agent-mark, svg, img')]))
      const accounts = (await kit.api('/accounts')).flatMap((k) => k.accounts) // (by agent)
      const slot = (id) => accounts.find((a) => a.id === id)?.color || 1
      const want = await us.evaluate((e, ns) => ns.map((n) => { const i = document.createElement('i'); i.style.background = `var(--series-${n})`; e.append(i); const c = getComputedStyle(i).backgroundColor; i.remove(); return c }), acct.map(([id]) => slot(id)))
      ok(acct.length >= 2 && acct.every(([, c, mark], i) => c === want[i] && mark), 'each account by its agent\'s mark and the colour it has everywhere in the app', [acct, want])
      await pick(card(us, 'days'), 'cost')
      ok(/average cost/.test(await text(card(us, 'weekdays'))), 'Daily by model\'s figure is By weekday\'s too', await text(card(us, 'weekdays')))
      await pick(card(us, 'days'), 'tokens')
    }
    ok(!withoutCutOff(errors).length, `${mode}: no page errors`, errors)
    await ctx.close()
  }

  // ---------- Being worked out again ----------
  {
    const { p, ctx, errors, us } = await open(kit, { before: (c) => changeAnswer(c, /\/api\/usage\/all\/stats/, (j) => ({ ...j, updating: true })) })
    ok(/Updating…/.test(await text(us.locator('.us-bar-end'))) && (await yearOf(us)).filled > 5 && await us.locator('.us-tiles').isVisible(), 'while it\'s worked out again: "Updating…", with all of it still there', await text(us.locator('.us-bar-end')))
    ok(!withoutCutOff(errors).length, 'no page errors', errors)
    await p.close(); await ctx.close()
  }

  // ---------- A model with no known price ----------
  for (const all of [false, true]) {
    const { p, ctx, errors, us } = await open(kit, { before: (c) => changeAnswer(c, /\/api\/usage\/all\/stats/, (j) => ({ ...j, days: all ? j.days.map((d) => ({ ...d, cost: 0 })) : j.days, cells: j.cells.map((x) => (all || x[2] === 0 ? [...x.slice(0, 4), 0] : x)) })) })
    const costs = await card(us, 'models').locator('.us-row-num.muted').allInnerTexts(), tile = await text(us.locator('[data-stat="cost"]'))
    ok(costs.length >= 2 && !costs.some((x) => x.trim() === '$0.00') && costs.filter((x) => x.trim() === '–').length === (all ? costs.length : 1), all ? 'none of them with a known price: a dash for each' : 'a model with no known price: a dash for its cost, and the others theirs', costs)
    ok(all ? /–.*no known price/.test(tile) : /\$(?!0\.00)[\d.,]+/.test(tile) && !/no known price/.test(tile), all ? 'and for the total, which says why' : 'the total is what the others cost', tile)
    ok(!withoutCutOff(errors).length, 'no page errors', errors)
    await p.close(); await ctx.close()
  }

  // ---------- A phone ----------
  for (const mode of ['light', 'dark']) {
    const { p, ctx, errors, us } = await open(kit, { phone: true, mode })
    for (const width of [390, 320]) {
      await p.setViewportSize({ width, height: 844 }); await p.waitForTimeout(350)
      const y = await yearOf(us), faults = await phoneFaults(p, '.ip.phone')
      ok(y.days >= 365 && y.first && y.wide > 0.9 && y.wide <= 1, `phone ${width}, ${mode}: the whole year first, in rows that fit`, y)
      ok(!Object.keys(faults).length, `phone ${width}, ${mode}: nothing too small to tap, cut short or off the screen`, faults)
      const there = await us.locator('[data-section]').evaluateAll((all) => all.map((e) => e.dataset.section))
      ok(PARTS.every((x) => there.includes(x)), `phone ${width}, ${mode}: every part there too`, there)
      await whole(p, `usage-page-phone-${width}-${mode}`, width)
    }
    ok(!withoutCutOff(errors).length, `phone, ${mode}: no page errors`, errors)
    await ctx.close()
  }
} catch (e) { ok(false, `crashed: ${String(e.stack).split('\n').slice(0, 6).join(' | ')}`) } finally { await kit.stop?.() }

// ---------- Nothing in the logs ----------
const bare = await kitFor('none')
try {
  await bare.api('/setup', { name: 'Tester' })
  const { p, ctx, errors, us } = await open(bare)
  const y = await yearOf(us)
  ok(y.days >= 365 && !y.filled && y.wide > 0.95 && /Nothing in your agents' logs yet\. Each day they work fills a square\./.test(await text(card(us, 'year'))), 'nothing in the logs: the year is there, and it says what fills it', [y, await text(us)])
  ok(!(await us.locator('.us-tiles, [data-section="days"]').count()) && !/\b0\b/.test(await text(us)), 'with no tiles or charts of nothing', await text(us))
  await shot(p, `${tag}usage-page-none`)
  ok(!withoutCutOff(errors).length, 'no page errors', errors)
  await ctx.close()
} catch (e) { ok(false, `crashed: ${String(e.stack).split('\n').slice(0, 6).join(' | ')}`) } finally { await bare.stop?.() }
await b.close()
process.exit(done().fail ? 1 : 0)
