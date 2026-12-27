// Insights › You, and Insights' four tabs, as you see and press them (src/components/insights/;
// underneath: my-time.mjs), in the browser named by BRIDGE_TEST_BROWSER, on a computer (light and dark)
// and on phones of 390 and 375 px. A made-up record of last week and this one, agents' logs of the last
// five weeks, meetings, and a project with memory. BRIDGE_TEST_PART=computer or phone runs one half.
//   The tabs: You first, then Agents, Meetings, Usage; one asked for by a link, ⌘K, Today's Usage card
//     and a phone's Usage opens there; Today has no Usage tab, and one kept there from before opens its
//     overview.
//   The week: in a sentence and four numbers; where your time went, by project, space and part; while
//     you were away, with your other computers (off, older and not answering each said); where you
//     worked from; time saved, its lines, and a setting changed; last week and this one.
//   What You Can Do Better: every suggestion's button opens what it says, on a computer and a phone; Work on This and what it shows
//     since; Not Now; Remember This to To Keep and to About You.
//   Over Time, and what it says with less than three weeks. The record: off, on, Delete This Record.
//   Share Your Week: none of your own numbers unless ticked, never a space or the estimate by itself.
//   The minute this page says of itself. Empty, not answering, and the phone: nothing too small, cut
//   short or off the screen on any tab.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, browser, page, shot, phoneFaults, spills, tapPlace, withoutCutOff, changeAnswer, noServiceWorker } from '../lib/harness.mjs'

const { ok, skip, done } = checks('insights-you')
const PART = process.env.BRIDGE_TEST_PART || ''
const H = 3600000, MIN = 60000, S5 = 5 * MIN
const day = (t) => new Date(t).toLocaleDateString('en-CA')
const lines = (f, all) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `${all.map((l) => JSON.stringify(l)).join('\n')}\n`) }
const json = (f, x) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(x)) }
const mon0 = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d })()
const at = (week, d, h, m = 0) => { const x = new Date(mon0); x.setDate(x.getDate() + week * 7 + d); x.setHours(h, m, 0, 0); return +x }

// Last week is kept from three hours after it ends: before that on a Monday it isn't one of the weeks
// over time yet, so what counts them waits for it.
const early = Date.now() - mon0 < 3.1 * H

const LONG = 'northwind-warehouse-migration-and-reporting-service'
const PID = 'prj_acmeyou2'
let n = 0
const claudeLog = (home, project, from, minutes, says = [0]) => {
  const id = `aaaaaaaa-0000-4000-8000-${String(++n).padStart(12, '0')}`
  const cwd = path.join(home, 'work', project)
  const iso = (m) => new Date(from + m * MIN).toISOString()
  const out = []
  for (let m = 0; m <= minutes; m += 4) {
    if (says.includes(m)) out.push({ type: 'user', timestamp: iso(m), cwd, sessionId: id, message: { role: 'user', content: 'Fix the invoice totals' } })
    if (m) out.push({ type: 'assistant', timestamp: iso(m), cwd, sessionId: id, requestId: `r${id}${m}`, message: { id: `${id}-${m}`, role: 'assistant', model: 'claude-sonnet-4-5', usage: { input_tokens: 1200, output_tokens: 300 }, content: [{ type: 'text', text: 'On it.' }] } })
  }
  lines(path.join(home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`), out)
  return { id, cwd }
}
// Last week: acme-billing Tuesday 10:00 to 14:00 and through that night, the long-named one Wednesday
// 9:00 for two hours beside it; earlier weeks an hour or more each; agents waited 5.5 h, nine times,
// in acme-billing. You: Tuesday 10:00 for an hour at the computer, that evening 25 minutes on a phone,
// Wednesday 9:00 for 40 in meetings, Thursday 15:00 for 15 from another computer.
const seed = (home, data) => {
  const main = claudeLog(home, 'acme-billing', at(-1, 1, 10), 240, [0, 20, 48])
  claudeLog(home, 'acme-billing', at(-1, 1, 22), 300)
  claudeLog(home, LONG, at(-1, 1, 11), 120)
  claudeLog(home, LONG, at(-1, 2, 9), 120)
  for (const w of [2, 3, 4]) claudeLog(home, 'acme-billing', at(-w, 1, 10), 60 * w)
  const start = at(-1, 1, 10)
  json(path.join(data, 'activity.json'), { runs: [{ v: 2, id: 'ab12cd34', pane: 'gone', kind: 'claude', cwd: main.cwd, start, last: start + 4 * H, working: 4 * H, needs: 5.5 * H, asks: 9, sent: 3, prompts: [], status: 'done', session: main.id, waits: { [day(start)]: 5.5 * H }, asked: { [day(start)]: 9 } }] })
  const places = [main.cwd, path.join(home, 'work', LONG)]
  const slots = {}
  const put = (t, minutes, e) => { for (let m = 0; m < minutes; m += 5) slots[Math.floor((t + m * MIN) / S5)] = [[...e, 31]] }
  put(at(-1, 1, 10), 60, [0, 'agents', 0, 0]); put(at(-1, 1, 19), 25, [1, 'chief', -1, 0]); put(at(-1, 2, 9), 40, [0, 'meetings', -1, -1]); put(at(-1, 3, 15), 15, [2, 'agents', 1, 1])
  json(path.join(data, 'insights', 'mytime.json'), { v: 1, on: true, since: at(-2, 0, 0), off: [], places, spaces: ['closed-1', 'closed-2'], slots, did: { [day(at(-1, 1, 10))]: { computer: { messages: 14, started: 3, long: 11 }, phone: { messages: 4, answers: 27 } }, [day(at(-1, 3, 15))]: { other: { messages: 2 } } } })
  fs.mkdirSync(places[0], { recursive: true })
  json(path.join(data, 'projects.json'), { projects: [{ path: places[0], name: 'acme-billing', addedAt: new Date(at(-5, 0, 9)).toISOString(), id: PID }] })
  json(path.join(data, 'projects', PID, 'project.json'), { id: PID, name: 'acme-billing', also: [], path: places[0], remote: null, term: null, createdAt: new Date(at(-5, 0, 9)).toISOString() })
}
const meetings = (data) => {
  for (const [id, title, when, seconds] of [['m1', 'Pricing review', at(-1, 1, 11), 3600], ['m2', 'Weekly sync', at(-1, 2, 9), 2400]]) {
    json(path.join(data, 'meetings', id, 'meeting.json'), { id, title, status: 'done', kind: 'general', startedAt: new Date(when).toISOString(), endedAt: new Date(when + seconds * 1000).toISOString(), seconds, call: 'on', hasSummary: true })
    fs.writeFileSync(path.join(data, 'meetings', id, 'summary.md'), '# Notes\n\nPrices stay.\n')
  }
}
const SECRET = /acme-billing|northwind|Pricing review|Weekly sync/

// (ccusage, which counts the tokens, runs on node, which a kit's PATH doesn't have.)
const kit = await startKit('insights-you', { window: true, config: { meetings: { insights: true } }, env: ({ home, data, bin }) => { seed(home, data); process.platform === 'win32' ? fs.writeFileSync(path.join(bin, 'node.cmd'), `@"${process.execPath}" %*\r\n`) : fs.symlinkSync(process.execPath, path.join(bin, 'node')); return { BRIDGE_MYTIME_SAVE_MS: '200' } } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const part = async (name, fn) => { if (PART && !name.startsWith(PART)) return; try { await fn() } catch (e) { ok(false, `${name}: ${String(e.stack || e.message).split('\n').slice(0, 5).join(' | ')}`) } }
const text = (l) => l.innerText().then((s) => s.replace(/\s+/g, ' ').trim(), () => '')
const open = async (o = {}, at = '/?insights=you') => { const x = await page(b, `${kit.url}${at}`, { window: kit.windowSecret, ...o, before: async (c) => { await noServiceWorker(c); await o.before?.(c) } }); await x.p.locator('.ip').waitFor({ timeout: 25000 }); return { ...x, ip: x.p.locator('.ip') } }
const lastWeek = async (ip) => { await ip.locator('.ip-week [role="tab"]', { hasText: 'Last week' }).click(); await ip.locator('.ip-week[data-week="last"]').waitFor({ timeout: 8000 }) }
const whole = async (p, name, width = 1440) => {
  const tall = await p.locator('.ip-body, .ip > .ustats').first().evaluate((e) => e.scrollHeight)
  await p.setViewportSize({ width, height: Math.min(9000, tall + 160) }); await p.waitForTimeout(350)
  await shot(p, `${tag}${name}`)
  await p.setViewportSize({ width, height: width < 500 ? 844 : 900 })
}
const linked = (state) => ({ computers: [{ id: 'm1', name: 'Desk in the Studio by the Window, Second Floor', state: 'ok', ms: 6.5 * H, sessions: 4, tools: [{ kind: 'claude', label: 'Claude Code', ms: 5 * H }, { kind: 'codex', label: 'Codex', ms: 1.5 * H }], projects: [{ name: 'harbor-site', ms: 6.5 * H }] }, { id: 'm2', name: 'Laptop', state }, { id: 'm3', name: 'Old Mac', state: 'older' }, { id: 'm4', name: 'Shed', state: 'failed', why: 'It didn\'t answer in time' }] })
const withComputers = async (ctx) => { await noServiceWorker(ctx); await ctx.route(/\/api\/insights\/you\/computers/, (r) => r.fulfill({ json: linked('offline') })) }

try {
  await kit.api('/setup', { name: 'Tester' })
  meetings(kit.data)
  fs.mkdirSync(path.join(kit.data, 'projects', PID), { recursive: true })

  await part('computer: the page', async () => {
    for (const mode of ['light', 'dark']) {
      const { p, ctx, errors, ip } = await open({ mode, before: withComputers })
      await ip.locator('.ip-week').waitFor({ timeout: 25000 })
      const tabs = await ip.locator('.pane-head [role="tab"]').allInnerTexts()
      ok(tabs.map((x) => x.trim()).join() === 'You,Agents,Meetings,Usage' && await ip.locator('[data-view="you"]').getAttribute('aria-selected') === 'true', `${mode}: four tabs, You first`, tabs)
      await lastWeek(ip)
      const order = await ip.locator('.ip-body > .ip-sec').evaluateAll((xs) => xs.map((x) => x.dataset.section))
      ok(order.join() === 'week,year,where,away,from,saved,better,learned,over,record', `${mode}: the week first, and the record at the foot`, order)
      const lead = await text(ip.locator('[data-lead]'))
      ok(/^You spent 2\.3 h in Bridge AI, and your agents worked 13 h\. [\d.]+ h of that was while you were away\. Meetings took 1\.7 h/.test(lead), `${mode}: the week in a sentence or two`, lead)
      const stats = await ip.locator('.ip-stats > div').count()
      ok(stats === 4, `${mode}: and four numbers`, stats)
      const year = ip.locator('[data-section="year"]')
      await year.locator('[data-year="tokens"]').waitFor({ timeout: 20000 })
      const picks = await year.locator('[data-year]').evaluateAll((xs) => xs.map((x) => x.dataset.year))
      ok(picks.join() === 'agents,you,meetings,tokens' && await year.locator('[data-year="agents"]').getAttribute('aria-selected') === 'true', `${mode}: your year, a square a day, your agents' first`, picks)
      const sq = year.locator(`rect[data-day="${day(at(-1, 1, 10))}"]`)
      await sq.hover()
      const full = await year.locator('rect:not(.l0)').count()
      ok(/l4/.test(await sq.getAttribute('class')) && /\d h/.test(await text(year.locator('.us-tip'))) && full >= 4, `${mode}: a day pointed at says how much`, [await sq.getAttribute('class'), await text(year.locator('.us-tip')), full])
      ok(/Busiest day/.test(await text(year)) && /Streak/.test(await text(year)) && /Active days/.test(await text(year)), `${mode}: with active days, the streak and the busiest`, await text(year.locator('.us-tiles')))
      await year.locator('[data-year="meetings"]').click()
      ok(await year.locator('rect:not(.l0)').count() === 2, `${mode}: and of meetings, two days`, await year.locator('rect:not(.l0)').count())
      await year.locator('[data-year="agents"]').click()
      const where = ip.locator('[data-section="where"]')
      ok(/acme-billing 1 h 9 h/.test(await text(where)) && new RegExp(`${LONG} 15 min 4 h`).test(await text(where)), `${mode}: where your time went, by project, yours beside your agents'`, await text(where))
      await where.locator('[data-by="spaces"]').click()
      ok(/Spaces closed since 1\.7 h/.test(await text(where)), `${mode}: by space`, await text(where))
      await where.locator('[data-by="parts"]').click()
      ok(/Agents 1\.3 h.*Meetings & Dictations 40 min.*Chief of Staff 25 min/.test(await text(where)), `${mode}: by part of Bridge AI`, await text(where))
      await where.locator('[data-by="projects"]').click()
      const away = ip.locator('[data-section="away"]')
      ok(/longest stretch alone was 4\.9 h, from Tuesday/.test(await text(away)) && /At most 2 worked at once/.test(await text(away)) && /They waited 5\.5 h for you, asking 9 times/.test(await text(away)) && !(await away.locator('[data-by-messages]').count()), `${mode}: while you were away: the longest stretch, how many at once, and how long they waited`, await text(away))
      await away.locator('.iy-days > span').nth(1).hover()
      ok(/Tue.*You were away [\d.]+ h · You were there/.test(await text(away.locator('.iy-read'))), `${mode}: a day pointed at says its two parts`, await text(away.locator('.iy-read')))
      const comps = await text(away.locator('[data-computers]'))
      ok(/This computer 13 h/.test(comps) && /Second Floor 4 sessions · Claude Code 5 h, Codex 1\.5 h · harbor-site 6\.5 h 6\.5 h/.test(comps) && /Laptop Offline, so its hours aren't here/.test(comps) && /Old Mac Update Bridge AI on it/.test(comps) && /Shed Couldn't be read: It didn't answer in time/.test(comps), `${mode}: your other computers: hours, or why there are none`, comps)
      const from = await text(ip.locator('[data-section="from"]'))
      ok(/This computer 1\.7 h 14 – 3 Your phone 25 min 4 27 – Another computer 15 min 2 – –/.test(from) && /Computer Use didn't run/.test(from), `${mode}: where you worked from`, from)
      const saved = ip.locator('[data-section="saved"]')
      ok(/An estimate/.test(await text(saved)) && /Agents worked 13 h\. You were with them for/.test(await text(saved)) && /About \d/.test(await text(saved)), `${mode}: time saved: what was measured first, then one figure, named an estimate`, await text(saved))
      ok(!/Agents: 13 h of work/.test(await text(saved)), `${mode}: its working closed`)
      await saved.locator('.iy-how').click()
      ok(/Agents: 13 h of work, each hour counted as.*Dictation: 0 words.*Meeting notes: 2 meetings, at.*20 min/.test(await text(saved)), `${mode}: and open, each line of it`, await text(saved))
      ok(!(await spills(p, '.ip')).length, `${mode}: nothing runs out of its box`, await spills(p, '.ip'))
      await whole(p, `insights-you-${mode}`)
      ok(!withoutCutOff(errors).length, `${mode}: no page errors`, errors)
      await ctx.close()
    }
  })

  await part('computer: tabs and what opens them', async () => {
    const { p, ctx, errors, ip } = await open()
    await ip.locator('.ip-week').waitFor({ timeout: 25000 })
    await ip.locator('[data-view="agents"]').click()
    ok(!!(await until(() => ip.locator('.ip-month').isVisible(), 15000)) && !(await ip.locator('.ip-week').count()), 'Agents: the last 30 days')
    await shot(p, `${tag}insights-tab-agents`)
    await ip.locator('[data-view="meetings"]').click()
    ok(!!(await until(() => ip.locator('[data-section="meetings"] .mi-tiles').isVisible(), 15000)), 'Meetings: Meeting Insights')
    await shot(p, `${tag}insights-tab-meetings`)
    await ip.locator('[data-view="usage"]').click()
    ok(!!(await until(() => ip.locator('.ustats').isVisible(), 15000)) && !(await ip.locator('.us-plan').count()), 'Usage: its history, and not what\'s left of your plans')
    await shot(p, `${tag}insights-tab-usage`)
    // Today: no Usage tab; its card's link, and ⌘K.
    await ip.locator('[data-view="you"]').click()
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-card', { detail: { id: 'gauge' } })))
    const card = p.locator('.usage-card').first()
    await card.waitFor({ timeout: 15000 })
    const tabsNow = await p.locator('.today-tabs [role="tab"]').evaluateAll((xs) => xs.map((x) => x.getAttribute('aria-label') || x.title || x.innerText))
    ok(tabsNow.length >= 2 && !tabsNow.some((x) => /Usage/.test(x)), 'Today has no Usage tab', tabsNow)
    ok(await ip.locator('[data-view="agents"] span').isVisible(), 'beside the Today panel the tabs keep their names')
    await until(async () => !(await card.locator('.skeleton-rows').count()), 15000)
    await card.locator('button', { hasText: 'Stats, patterns and history' }).click()
    ok(!!(await until(() => ip.locator('.ustats').isVisible(), 8000)), 'Today\'s Usage card opens Insights at Usage')
    await ip.locator('[data-view="you"]').click()
    await p.keyboard.press('ControlOrMeta+k')
    await p.locator('.palette input').fill('usage stats')
    await p.locator('.pal-item[data-id="a:stats"]').click()
    ok(!!(await until(() => ip.locator('.ustats').isVisible(), 8000)), 'and ⌘K\'s stats do')
    ok(!withoutCutOff(errors).length, 'no page errors', errors)
    await ctx.close()
    const old = await page(b, kit.url, { store: { 'cc-today-tab': 'usage' } })
    await old.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await old.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-card', { detail: { id: 'gauge' } })))
    ok(!!(await until(() => old.p.locator('.usage-card').first().isVisible(), 15000)) && !withoutCutOff(old.errors).length, 'Today last left at Usage opens its overview', old.errors)
    await old.ctx.close()
    for (const [q, sel] of [['usage', '.ip .ustats'], ['agents', '.ip .ip-month'], ['constructor', '.ip .ip-week']]) {
      const x = await page(b, `${kit.url}/?insights=${q}`)
      ok(!!(await x.p.locator(sel).waitFor({ timeout: 20000 }).then(() => true, () => false)), `?insights=${q} opens there`)
      await x.ctx.close()
    }
  })

  await part('computer: what you can do better', async () => {
    const { p, ctx, errors, ip } = await open()
    const better = ip.locator('[data-section="better"]')
    await better.waitFor({ timeout: 25000 })
    const ids = () => better.locator('[data-suggestion]').evaluateAll((xs) => xs.map((x) => x.dataset.suggestion))
    const first = await ids()
    ok(first.includes('waiting') && first.length <= 3 && first.length >= 2, 'suggestions, three at most', first)
    const w = better.locator('[data-suggestion="waiting"]')
    ok(/Agents waited 5\.5 h for you last week They asked 9 times, mostly in acme-billing\./.test(await text(w)), 'one says its number, when, and where', await text(w))
    ok(await w.locator('.btn.primary').count() === 1, 'and has one thing to press first')
    await w.scrollIntoViewIfNeeded()
    await shot(p, `${tag}insights-better`)
    // Remember This, about a project: its line shown first, then proposed, waiting in To Keep.
    const line = (await text(w.locator('[data-keeps]'))).match(/^Remember This proposes to acme-billing's memory: "(.*)"$/)?.[1]
    ok(/^Agents here waited 5\.5 h/.test(line || ''), 'under its buttons, the line Remember This keeps and where, before it\'s pressed', await text(w))
    await w.locator('button', { hasText: 'Remember This' }).click()
    ok(!!(await until(async () => /Proposed to acme-billing: "Agents here waited 5\.5 h.*It waits in To Keep/.test(await text(better.locator('[data-kept]'))), 10000)), 'Remember This proposes a project\'s to its memory, and says so', await text(better))
    const review = await kit.api('/memory/review')
    const it = review.scopes.find((s) => s.name === 'acme-billing')?.groups.flatMap((g) => g.items).find((x) => /Agents here waited 5\.5 h/.test(x.title))
    ok(it?.state === 'proposed' && it.by === 'insights' && it.title === line, 'there, waiting to be kept, word for word', it)
    ok(!(await w.locator('button', { hasText: 'Remember This' }).count()), 'and isn\'t offered twice')
    // The next, about how you work: About You.
    const next = first.find((x) => x !== 'waiting')
    const mine = (await text(better.locator(`[data-suggestion="${next}"] [data-keeps]`))).match(/^Remember This adds to About You: "(.*)"$/)?.[1]
    await better.locator(`[data-suggestion="${next}"] button`, { hasText: 'Remember This' }).click()
    ok(!!mine && !!(await until(async () => (await text(better.locator('[data-kept]'))).includes(`Added to About You: "${mine}"`), 10000)) && JSON.stringify((await kit.api('/memory')).aboutYou).includes(mine), `one about you (${next}) is added to About You, word for word`, { mine, now: await text(better) })
    // Not Now.
    await better.locator(`[data-suggestion="${next}"] button`, { hasText: 'Not Now' }).click()
    ok(!!(await until(async () => !(await ids()).includes(next), 8000)), 'Not Now puts it away')
    // Work on This.
    await w.locator('button', { hasText: 'Work on This' }).click()
    const f = better.locator('[data-focus="waiting"]')
    ok(!!(await until(() => f.isVisible(), 8000)) && /Waiting on you: 5\.5 h a week when you began\./.test(await text(f)) && !(await ids()).includes('waiting'), 'Work on This: what you\'re working on, with its number when you began', await text(f))
    ok(!(await f.locator('button', { hasText: 'Finish' }).count()), 'Finish waits for a full week')
    await f.locator('button', { hasText: 'Turn On Notifications' }).click().catch(() => {})
    ok(!!(await until(() => p.locator('[data-setting^="notify"]').first().isVisible(), 10000)), 'its button opens what it says')
    ok(!withoutCutOff(errors).length, 'no page errors', errors)
    await ctx.close()
    if (early) { skip('a focus weeks on, and Finish', 'last week is kept from 3 on Monday morning'); return }
    // Weeks on: better, then finished and remembered (as if begun three weeks ago).
    const file = path.join(kit.data, 'insights', 'yours.json')
    const y = JSON.parse(fs.readFileSync(file, 'utf8'))
    fs.writeFileSync(file, JSON.stringify({ ...y, focus: { id: 'away', at: new Date(at(-4, 0, 9)).toISOString(), week: day(at(-4, 0, 12)), base: 0.2 } }))
    const again = await open()
    const g = again.ip.locator('[data-focus="away"]')
    await g.waitFor({ timeout: 25000 })
    ok(await g.getAttribute('data-better') === 'true' && /That's better than when you began/.test(await text(g)) && await g.locator('.iy-steps li').count() === 3, 'weeks later: each week since, and that it\'s better', await text(g))
    await g.scrollIntoViewIfNeeded()
    await shot(again.p, `${tag}insights-focus`)
    await g.locator('button', { hasText: 'Finish' }).click()
    const d = again.ip.locator('[data-done="away"]')
    ok(!!(await until(() => d.isVisible(), 8000)) && /0\.2 h a week when you began, [\d.]+ h by the end/.test(await text(d)), 'Finish: how it went', await text(d))
    await d.locator('button', { hasText: 'Remember This' }).click()
    ok(!!(await until(async () => /Added to About You: "I worked on leaving agents work/.test(await text(again.ip.locator('[data-kept]'))), 10000)) && !(await d.count()), 'and remembered, once')
    const persona = JSON.stringify(await kit.api('/memory').catch((e) => ({ error: e.message })))
    ok(/I worked on leaving agents work to do/.test(persona), 'it\'s in About You', persona.slice(0, 300))
    await again.ctx.close()
  })

  await part('computer: over time, time saved, sharing', async () => {
    const { p, ctx, errors, ip } = await open()
    const over = ip.locator('[data-section="over"]')
    if (early) skip('Over Time', 'last week is kept from 3 on Monday morning')
    else {
    await over.locator('.iy-plot').waitFor({ timeout: 25000 })
    ok(await over.locator('.iy-week').count() >= 4, 'Over Time: a bar for each week that\'s over', await over.locator('.iy-week').count())
    ok(/Week of .*: 13 h/.test(await text(over.locator('.iy-read'))), 'the last one read out', await text(over))
    await over.locator('select').selectOption('waiting')
    ok(/: 5\.5 h/.test(await text(over.locator('.iy-read'))), 'another figure picked', await text(over.locator('.iy-read')))
    await over.locator('.iy-week').first().hover()
    ok(!/: 5\.5 h/.test(await text(over.locator('.iy-read'))), 'and a week pointed at')
    }
    await lastWeek(ip)
    const saved = ip.locator('[data-section="saved"]')
    const before = await text(saved.locator('[data-saved]'))
    await saved.locator('.iy-how').click()
    ok(await saved.locator('select').inputValue() === '0.5', 'an hour of an agent\'s is half of yours to begin with')
    await saved.locator('select').selectOption('1')
    ok(!!(await until(async () => (await text(saved.locator('[data-saved]'))) !== before, 8000)), 'an hour counted as a whole one: the estimate follows', { before, after: await text(saved.locator('[data-saved]')) })
    await saved.locator('.iy-num').nth(1).fill('30')
    await saved.locator('.iy-num').nth(1).press('Enter')
    ok(!!(await until(async () => /minutes each 1 h/.test(await text(saved)), 8000)), 'and thirty minutes a meeting', await text(saved))
    await saved.locator('.iy-num').nth(0).fill('9999')
    await saved.locator('.iy-num').nth(0).press('Enter')
    ok(await saved.locator('.iy-num').nth(0).inputValue() === '40', 'a number that makes no sense goes back')
    await ip.locator('.ip-share').click()
    const dlg = p.locator('.ip-modal.ip-share')
    const img = dlg.locator('.ip-card-pic img')
    await img.waitFor({ timeout: 10000 })
    const alt0 = await img.getAttribute('alt')
    ok(!SECRET.test(alt0) && !/my own time|while I was away|estimate/.test(alt0) && !(await dlg.locator('input:checked').count()), 'Share Your Week: none of your own time, projects or the estimate to start with', alt0)
    await dlg.locator('.ip-pick-own label', { hasText: 'an estimate' }).locator('input').check()
    ok(!!(await until(async () => /saved \(estimate\)/.test(await img.getAttribute('alt')), 8000)) && !SECRET.test(await img.getAttribute('alt')), 'the estimate once ticked, and said to be one', await img.getAttribute('alt'))
    await dlg.locator('.ip-pick-own label', { hasText: 'Your time in' }).locator('input').check()
    ok(!!(await until(() => dlg.locator('.ip-pick-own label', { hasText: 'while you were away' }).locator('input').isDisabled(), 5000)), 'and no more than the picture has room for')
    await p.waitForTimeout(400)
    await shot(p, `${tag}insights-share-own`)
    ok(!withoutCutOff(errors).length, 'no page errors', errors)
    await ctx.close()
  })

  await part('computer: when something\'s missing', async () => {
    const few = await open({ before: (ctx) => changeAnswer(ctx, /\/api\/insights\/you$/, (j) => ({ ...j, weeks: j.weeks.slice(-1) })) })
    ok(!!(await until(async () => /After three, they show here side by side \(1 so far\)/.test(await text(few.ip.locator('[data-section="over"]'))), 25000)), 'one week kept: when the weeks will show')
    await few.ctx.close()
    // A browser tab: it's all there to read, and what only you may do says where it's done.
    const tab = await open({ window: undefined, before: (ctx) => changeAnswer(ctx, /\/api\/insights\/you$/, (j) => ({ ...j, better: [{ id: 'answers', value: 39, act: 'access', up: false, week: day(at(-1, 0, 0)), last: true, project: null, kept: false, line: { text: 'I answered 39 questions.', project: null } }], done: [] })) })
    const tb = tab.ip.locator('[data-section="better"]')
    await tb.waitFor({ timeout: 25000 })
    ok(!(await tb.locator('button', { hasText: /Work on This|Remember This|Finish|Work on something else/ }).count()) && !(await tb.locator('[data-keeps]').count()) && await tb.locator('[data-suggestion="answers"] .btn.primary').count() === 1 && /Work on This and Remember This are pressed in the Bridge AI app on .+, or on a phone paired with it\./.test(await text(tb.locator('[data-not-here]'))), 'in a browser tab: the suggestion and its button, and where the rest is pressed', await text(tb))
    const tr = tab.ip.locator('[data-section="record"]')
    ok(!(await tr.locator('input[role="switch"]').isDisabled()) && !(await tr.locator('button', { hasText: 'Delete This Record' }).count()) && /You can turn it off here\. It's turned on again, and deleted, in the Bridge AI app on .+, or on a phone paired with it\./.test(await text(tr)), 'the record can be turned off there, not deleted, and it says where the rest is done', await text(tr))
    ok(/it stays on this computer unless you press Write insights, which gives your weeks as numbers to the agent or key you pick/.test(await text(tr)), 'and when any of it leaves', await text(tr))
    await tr.scrollIntoViewIfNeeded()
    await shot(tab.p, `${tag}insights-tab-browser`)
    const RECORD = path.join(kit.data, 'insights', 'mytime.json')
    await tr.locator('input[role="switch"]').click()
    ok(!!(await until(async () => JSON.parse(fs.readFileSync(RECORD, 'utf8')).on === false && (await tr.locator('input[role="switch"]').isDisabled()) && !(await tr.locator('input[role="switch"]').isChecked()) && !/You can turn it off here/.test(await text(tr)), 10000)), 'turned off from the tab; on again isn\'t offered there', await text(tr))
    await kit.app('/insights/you/record', { on: true })
    ok(!withoutCutOff(tab.errors).length, 'no page errors', tab.errors)
    await tab.ctx.close()
    // A file that can't be read, or was damaged: said, and nothing guessed.
    const bad = async (trouble, more = {}) => { const x = await open({ before: (ctx) => changeAnswer(ctx, /\/api\/insights\/you$/, (j) => ({ ...j, trouble, record: { ...j.record, ...more } })) }); await x.ip.locator('.ip-week').waitFor({ timeout: 25000 }); return x }
    const un = await bad([{ what: 'record', why: 'unread', code: 'EACCES' }, { what: 'weeks', why: 'unsaved', code: 'ENOSPC' }, { what: 'yours', why: 'unread', code: 'EIO' }], { on: false, why: 'unread', code: 'EACCES' })
    const us = await text(un.ip.locator('.iy-trouble'))
    ok(/The record of your time can't be read just now \(EACCES\).*The file is left as it is/.test(us) && /Last week couldn't be kept on this computer's disk \(ENOSPC\)/.test(us) && /What you're working on can't be read just now \(EIO\)/.test(us) && await un.ip.locator('[data-section="record"] input').isDisabled(), 'files that can\'t be read or written: said at the top, with why, and the switch waits', us)
    await shot(un.p, `${tag}insights-trouble`)
    await un.ctx.close()
    const dm = await bad([{ what: 'record', why: 'damaged' }, { what: 'weeks', why: 'aside' }], { on: false, why: 'damaged' })
    ok(/The record of your time was damaged, so it began again and is off\. Turn it on at the foot of this page/.test(await text(dm.ip.locator('.iy-trouble'))) && /weeks kept before were damaged/.test(await text(dm.ip.locator('[data-aside="weeks"]'))) && !(await dm.ip.locator('[data-section="record"] input').isDisabled()) && !(await dm.ip.locator('[data-section="record"] input').isChecked()), 'a damaged record: off, why, and yours to turn on', await text(dm.ip.locator('.iy-trouble')))
    await dm.ctx.close()
    // A focus begun in part of a week.
    const part1 = await open({ before: (ctx) => changeAnswer(ctx, /\/api\/insights\/you$/, (j) => ({ ...j, focus: { id: 'waiting', at: new Date().toISOString(), week: day(at(0, 0, 0)), base: null, now: 2, weeks: [], better: null, act: 'notifications', up: false } })) })
    const pf = part1.ip.locator('[data-focus="waiting"]')
    await pf.waitFor({ timeout: 25000 })
    ok(/2 h this week so far\. Your first whole week is the number to compare with/.test(await text(pf)) && !/null|NaN|undefined|better than/.test(await text(pf)), 'a focus begun in part of a week: its number so far, compared with nothing yet', await text(pf))
    await part1.ctx.close()
    // Write insights says beside it what it gives.
    const gives = await open({ before: (ctx) => changeAnswer(ctx, /\/api\/insights$/, (j) => ({ ...j, writers: [{ id: 'claude', label: 'Claude Code', via: 'cli' }] })) }, '/?insights=agents')
    ok(!!(await until(async () => /Claude Code is given these sessions, with what you asked and the last reply, cut short\. It also gets your meetings and your weeks from You as numbers, and what you're working on\./.test(await text(gives.ip.locator('[data-gives]'))), 15000)), 'beside Write insights: who gets what')
    await gives.ip.locator('[data-gives]').scrollIntoViewIfNeeded()
    await shot(gives.p, `${tag}insights-gives`)
    await gives.ctx.close()
    // The record off, and too little for the estimate.
    const empty = await open({ before: (ctx) => changeAnswer(ctx, /\/api\/insights\/you$/, (j) => {
      const w = (x) => ({ ...x, you: { min: null, kept: 'none' }, did: null, agents: { ...x.agents, waiting: 0, asks: 0 }, away: { ...x.away, longest: null, by: 'messages' }, projects: [], spaces: [], meetings: null, saved: { ...x.saved, enough: false, ms: 0 } })
      return { ...j, last: w(j.last), now: w(j.now), weeks: [], better: [], focus: null, done: [], record: { ...j.record, on: false } }
    }) })
    await empty.ip.locator('.ip-week').waitFor({ timeout: 25000 })
    const said = await text(empty.ip.locator('.ip-body'))
    ok(/record of your time is off, so only your agents' is here/.test(said) && /No time in a project last week/.test(said) && /With the record of your time off, the time you were there is worked out from when you wrote to an agent/.test(said) && !/Where You Worked From/.test(said) && /Too little to go by yet/.test(said) && /Nothing stands out/.test(said) && /Weeks aren't kept while the record of your time is off/.test(said) && !/NaN|undefined|null/.test(said), 'nothing to show: each part says so, and why', said.slice(0, 900))
    await whole(empty.p, 'insights-you-off')
    ok(!withoutCutOff(empty.errors).length, 'no page errors', empty.errors)
    await empty.ctx.close()
    // Your other computers, each week asked for: never the other week's hours while they're asked.
    const asked = await open({ before: async (c) => { await noServiceWorker(c); await c.route(/\/api\/insights\/you\/computers/, async (r) => { const now = /week=now/.test(r.request().url()); if (now) await new Promise((x) => setTimeout(x, 4000)); await r.fulfill({ json: { computers: [{ id: 'm1', name: 'Desk', state: 'ok', ms: (now ? 2 : 7) * H, sessions: 0, tools: [], projects: [] }] } }).catch(() => {}) }) } })
    await lastWeek(asked.ip)
    const comps = asked.ip.locator('[data-computers]')
    ok(!!(await until(async () => /Desk 7 h/.test(await text(comps)), 15000)), 'another computer\'s hours last week')
    await asked.ip.locator('.ip-week [role="tab"]', { hasText: 'This week' }).click()
    ok(!!(await until(async () => /Asking your other computers/.test(await text(asked.ip.locator('[data-section="away"]'))), 3500, 100)) && !/7 h/.test(await text(comps)), 'this week: being asked, said so, and not last week\'s')
    ok(!!(await until(async () => /Desk 2 h/.test(await text(comps)), 8000)), 'then this week\'s')
    await asked.ctx.close()
    // A new install: nothing yet.
    const none = await open({ before: async (ctx) => {
      await changeAnswer(ctx, /\/api\/insights$/, (j) => ({ ...j, week: null, learned: null }))
      await changeAnswer(ctx, /\/api\/insights\/you$/, (j) => {
        const zero = [0, 0, 0, 0, 0, 0, 0]
        const w = (x) => ({ ...x, you: { min: 0, daily: zero, parts: {}, from: {}, kept: 'all', since: null }, did: {}, agents: { ...x.agents, ms: 0, daily: zero, tools: [], sessions: 0, waiting: 0, asks: 0 }, away: { ...x.away, ms: 0, daily: zero, longest: null, most: 0, typical: 0 }, projects: [], spaces: [], meetings: null, saved: { ...x.saved, enough: false, ms: 0 } })
        return { ...j, last: w(j.last), now: w(j.now), weeks: [], year: { agents: {}, you: {}, meetings: {}, tokens: {} }, better: [], focus: null, done: [] }
      })
    } })
    await none.ip.locator('[data-bare]').waitFor({ timeout: 25000 })
    const parts = await none.ip.locator('.ip-body > .ip-sec').evaluateAll((xs) => xs.map((x) => x.dataset.section))
    ok(parts.join() === 'week,away,over,record' && !/NaN|undefined|null/.test(await text(none.ip.locator('.ip-body'))), 'a new install: a line saying what will show here, and none of the parts with nothing in them', parts)
    await shot(none.p, `${tag}insights-you-new`)
    ok(!withoutCutOff(none.errors).length, 'no page errors', none.errors)
    await none.ctx.close()
    let down = true
    const fail = await open({ before: (ctx) => ctx.route(/\/api\/insights\/you$/, (r) => (down ? r.fulfill({ status: 500, json: { error: 'The disk is full' } }) : r.continue())) })
    ok(!!(await until(async () => /The disk is full/.test(await text(fail.ip.locator('.ip-fail'))), 15000)), 'it can\'t be read: said, with Try again')
    down = false
    await fail.ip.locator('.ip-fail button').click()
    ok(!!(await until(() => fail.ip.locator('.ip-week').isVisible(), 15000)), 'which tries again')
    await fail.ctx.close()
    const older = await open({ before: (ctx) => ctx.route(/\/api\/insights\/you$/, (r) => r.fulfill({ status: 404, json: { error: 'Not found' } })) })
    ok(!!(await until(async () => /older and doesn't have this yet\. Update it/.test(await text(older.ip.locator('.ip-fail'))), 15000)), 'a computer with an older Bridge AI: said so, and what to do')
    await older.ctx.close()
  })

  // A server with no app (npm start, Docker): its page does all of it, and no app is mentioned.
  await part('computer: with no app here', async () => {
    const bare = await startKit('insights-you-bare', { config: { meetings: { insights: true } }, env: ({ home, data }) => { seed(home, data); return { BRIDGE_MYTIME_SAVE_MS: '200' } } })
    try {
      await bare.api('/setup', { name: 'Tester' })
      const x = await page(b, `${bare.url}/?insights=you`, { before: noServiceWorker })
      const rec = x.p.locator('.ip [data-section="record"]')
      await rec.waitFor({ timeout: 25000 })
      const better = x.p.locator('.ip [data-section="better"]')
      const card = better.locator('[data-suggestion="waiting"]')
      ok(await card.locator('button', { hasText: 'Work on This' }).count() === 1 && await card.locator('button', { hasText: 'Remember This' }).count() === 1 && await card.locator('[data-keeps]').count() === 1 && !(await x.p.locator('.ip [data-not-here]').count()) && !/Bridge AI app/.test(await text(x.p.locator('.ip-body'))), 'Work on This, Remember This and its line are there, and no word of an app', await text(better))
      const on = () => JSON.parse(fs.readFileSync(path.join(bare.data, 'insights', 'mytime.json'), 'utf8'))
      const sw = rec.locator('input[role="switch"]')
      await sw.click()
      const off = await until(() => on().on === false, 10000)
      await until(async () => !(await sw.isChecked()) && !(await sw.isDisabled()), 10000)
      await sw.click()
      ok(!!off && !!(await until(() => on().on === true, 10000)), 'the record turned off, and on again')
      await card.locator('button', { hasText: 'Work on This' }).click()
      ok(!!(await until(() => better.locator('[data-focus="waiting"]').isVisible(), 10000)), 'worked on')
      await rec.locator('button', { hasText: 'Delete This Record' }).click()
      await x.p.locator('.mt-dialog button.danger').click()
      ok(!!(await until(() => !Object.keys(on().slots).length && !(JSON.parse(fs.readFileSync(path.join(bare.data, 'insights', 'yours.json'), 'utf8')).focus), 10000)), 'and deleted')
      ok(!withoutCutOff(x.errors).length, 'no page errors', x.errors)
      await x.ctx.close()
    } finally { bare.stop() }
  })

  // Every suggestion there is, and what its button opens.
  const OPENS = [
    ['waiting', 'notifications', '[data-setting^="notify"]'], ['open', 'todos', '.mt-view [data-view="todos"][aria-selected="true"], .m-meetings [data-view="todos"][aria-selected="true"]'],
    ['away', 'routine', '.modal:has-text("outine")'], ['together', 'agent', '.modal:has-text("branch")'],
    ['answers', 'access', '.home-title, .modal:has-text("New agent")'], ['dictated', 'dictation', '.modal.settings :text("Dictation")'],
  ]
  const more = { waiting: { asks: 9 }, away: { hours: 9 }, together: { hours: 9 }, dictated: { long: 12 } }
  const everyAct = async (o) => {
    for (const [id, act, sel] of OPENS) {
      const one = { id, value: id === 'dictated' || id === 'together' ? 0 : 5, act, up: false, week: day(at(-1, 0, 0)), last: true, project: null, kept: false, line: { text: 'The line it would keep.', project: null }, ...(more[id] || {}) }
      const x = await page(b, `${kit.url}/?insights=better`, { window: kit.windowSecret, ...o, before: async (c) => { await noServiceWorker(c); await changeAnswer(c, /\/api\/insights\/you$/, (j) => ({ ...j, better: [one], focus: null, done: [] })) } })
      const card = x.p.locator(`[data-suggestion="${id}"]`)
      await card.waitFor({ timeout: 25000 })
      const says = await text(card)
      if (o.phone) { const f = await phoneFaults(x.p, `[data-suggestion="${id}"]`); if (Object.keys(f).length) ok(false, `phone, ${id}: whole on the screen`, f) }
      await card.locator('.btn.primary').click()
      const there = await until(() => x.p.locator(sel).first().isVisible(), 10000)
      ok(!!there && !/NaN|undefined|null/.test(says) && !withoutCutOff(x.errors).length, `${o.phone ? 'phone' : 'computer'}, ${id}: "${says.slice(0, 70)}", and its button opens what it says`, { says, errors: x.errors })
      if (!there) await shot(x.p, `${tag}insights-act-${o.phone ? 'phone' : 'computer'}-${id}`)
      await x.ctx.close()
    }
  }
  await part('computer: every button', () => everyAct({}))
  await part('phone: every button', () => everyAct({ phone: true }))

  await part('phone: every tab', async () => {
    for (const width of [390, 375]) {
      const { p, ctx, errors } = await page(b, kit.url, { phone: true, window: kit.windowSecret, mode: width === 375 ? 'dark' : 'light', before: withComputers })
      await p.setViewportSize({ width, height: 844 })
      await tapPlace(p, 'insights')
      const ip = p.locator('.ip.phone')
      await ip.locator('.ip-week').waitFor({ timeout: 25000 })
      await lastWeek(ip)
      await ip.locator('[data-computers]').waitFor({ timeout: 10000 })
      await ip.locator('.iy-how').click()
      for (const [tab, sel] of [['you', '.ip-week'], ['agents', '.ip-month'], ['meetings', '.mi-tiles'], ['usage', '.ustats']]) {
        await ip.locator(`[data-view="${tab}"]`).tap()
        await ip.locator(sel).first().waitFor({ timeout: 15000 })
        await p.waitForTimeout(300)
        const faults = await phoneFaults(p, '.ip.phone')
        ok(!Object.keys(faults).length, `${width} px, ${tab}: nothing too small to tap, cut short or off the screen`, faults)
        ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width} px, ${tab}: the page is no wider than the screen`)
        await shot(p, `${tag}insights-phone-${width}-${tab}`)
        if (tab === 'you') await whole(p, `insights-phone-${width}-you-page`, width)
      }
      ok(!withoutCutOff(errors).length, `${width} px: no page errors`, errors)
      await ctx.close()
    }
  })

  await part('phone: its Usage, and the record', async () => {
    const { p, ctx, errors } = await page(b, kit.url, { phone: true, window: kit.windowSecret })
    await tapPlace(p, 'usage')
    const link = p.locator('.ustats button', { hasText: 'Stats, patterns and history' })
    await link.waitFor({ timeout: 20000 })
    ok(!(await p.locator('.us-tiles, .us-heat').count()), 'the phone\'s Usage has what\'s left now, and no history')
    const faults = await phoneFaults(p, '.ustats')
    ok(!Object.keys(faults).length, 'nothing too small, cut short or off the screen', faults)
    await shot(p, `${tag}usage-phone-now`)
    await link.tap()
    const ip = p.locator('.ip.phone')
    ok(!!(await until(() => ip.locator('.ustats').isVisible(), 15000)) && await ip.locator('[data-view="usage"]').getAttribute('aria-selected') === 'true', 'and its link opens Insights at Usage')
    await ip.locator('[data-view="you"]').tap()
    const rec = ip.locator('[data-section="record"]')
    await rec.waitFor({ timeout: 20000 })
    await rec.locator('input[role="switch"]').tap()
    ok(!!(await until(async () => (await rec.locator('input').isChecked()) === false && JSON.parse(fs.readFileSync(path.join(kit.data, 'insights', 'mytime.json'), 'utf8')).on === false, 10000)), 'Keep a Record of My Time off, from a phone: off on the computer')
    await rec.locator('input[role="switch"]').tap()
    ok(!!(await until(() => rec.locator('input').isChecked(), 10000)), 'and on again')
    await rec.locator('button', { hasText: 'Delete This Record' }).tap()
    const dlg = p.locator('.mt-dialog')
    ok(/can't be undone/.test(await text(dlg)) && /and a write-up made with them are deleted/.test(await text(dlg)) && /Your agents' own conversations, your meetings and your dictations stay/.test(await text(dlg)), 'Delete This Record asks first, and says what goes and what stays', await text(dlg))
    const df = await phoneFaults(p, '.mt-dialog')
    ok(!Object.keys(df).length, 'nothing in it too small or cut short', df)
    await shot(p, `${tag}insights-phone-delete`)
    await dlg.locator('button', { hasText: 'Cancel' }).tap()
    ok(!(await dlg.count()) && fs.existsSync(path.join(kit.data, 'insights', 'weeks.json')), 'Cancel leaves it')
    await rec.locator('button', { hasText: 'Delete This Record' }).tap()
    await dlg.locator('button.danger').tap()
    ok(!!(await until(() => { const j = JSON.parse(fs.readFileSync(path.join(kit.data, 'insights', 'mytime.json'), 'utf8')); return !Object.keys(j.slots).length && !Object.keys(j.did).length && !Object.keys(JSON.parse(fs.readFileSync(path.join(kit.data, 'insights', 'weeks.json'), 'utf8')).weeks || {}).length }, 10000)), 'Delete: the minutes, the counts and every week are gone from the disk')
    ok(!!(await until(async () => /kept from .* on\. Before that, only your agents' is known/.test(await text(ip.locator('[data-section="where"]'))), 10000)), 'and the page says from when it\'s kept', await text(ip.locator('[data-section="where"]')))
    ok(!withoutCutOff(errors).length, 'no page errors', errors)
    await ctx.close()
  })

  await part('computer: the minute it says of itself', async () => {
    const { p, ctx, errors, ip } = await open({ before: (c) => c.addInitScript(() => { window.__myTimeMs = 400 }) })
    await ip.locator('.ip-week').waitFor({ timeout: 25000 })
    const said = []
    p.on('request', (r) => { if (/\/api\/insights\/here$/.test(r.url())) said.push(r.postDataJSON()) })
    await p.waitForTimeout(1200)
    ok(!said.length, 'nothing is said until you touch the page', said)
    await p.bringToFront()
    await ip.locator('.iy-lead, .ip-week h3').first().click()
    ok(!!(await until(() => said.some((x) => x.area === 'insights'), 8000, 100)), 'then that you\'re in Insights, and no more', said.slice(0, 3))
    ok(said.every((x) => Object.keys(x).sort().join() === 'area,pane'), 'only the part and the agent', said.slice(0, 3))
    ok(!!(await until(() => { const j = JSON.parse(fs.readFileSync(path.join(kit.data, 'insights', 'mytime.json'), 'utf8')); return Object.values(j.slots).flat().some((e) => e[0] === 0 && e[1] === 'insights') }, 15000)), 'and the computer keeps it')
    ok(!withoutCutOff(errors).length, 'no page errors', errors)
    await ctx.close()
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
