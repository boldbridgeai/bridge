// Insights as you see and press it: Overview in full, its three tabs made of the same parts, and what opens
// each (src/components/insights/; underneath: my-time.mjs, insights-ready.mjs), in the browser named by
// BRIDGE_TEST_BROWSER, on a computer (light and dark) and on phones of 390 and 320 px. A made-up record
// of last week and this one, agents' logs of the last five weeks with commits and pull requests in them,
// meetings, and a project with memory. BRIDGE_TEST_PART=computer or phone runs one half.
//   Overview: what's worth knowing first (here a line, as there's too little to say anything of; five
//     whole months of findings are insights-findings.mjs's, and their buttons insights-do.mjs's), the
//     numbers of the last 30 days or 7, 90 or a year, agents' hours by day, projects and the year; and
//     the rest in More, closed. No work week, hours left or score anywhere.
//   The tabs: Overview, Meetings, Usage, each with the same period, figures, headings, rows and More;
//     links to the old ones (you, agents, week, learned, writeup), \u2318K, Today's Usage card and a phone's
//     Usage land where those are now.
//   Worth Trying: three at most, one button each that opens what it says; Keep an Eye on This and what it
//     shows since; Not Now; Remember This to To Keep and to About You.
//   More: time saved and its lines, where you worked from, by agent and computer (off, older and not
//     answering said in a line), what was kept in memory, each week, the record: off, on, deleted.
//   Share Your Week: none of your own numbers unless ticked, never the estimate by itself.
//   Someone new: what will be here and one thing to do. Files that can't be read, no answer, and the
//   phone: nothing too small, cut short or off the screen on any tab.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, browser, page as openPage, shot, phoneFaults, spills, tapPlace, withoutCutOff, changeAnswer, noServiceWorker, testClock } from '../lib/harness.mjs'

const { ok, done } = checks('insights-you')
const PART = process.env.BRIDGE_TEST_PART || ''
const H = 3600000, MIN = 60000, S5 = 5 * MIN
// A Monday afternoon, for the server and the pages both, so last week is the last seven days.
// (BRIDGE_TEST_CLOCK="YYYY-MM-DD HH:MM": another Monday.)
const clock = testClock(process.env.BRIDGE_TEST_CLOCK || '2026-12-14 15:40')
clock.here()
const page = (b, url, o = {}) => openPage(b, url, { ...o, before: async (ctx) => { await clock.install(ctx); await o.before?.(ctx) } })
const day = (t) => new Date(t).toLocaleDateString('en-CA')
const lines = (f, all) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `${all.map((l) => JSON.stringify(l)).join('\n')}\n`) }
const json = (f, x) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(x)) }
const mon0 = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d })()
const at = (week, d, h, m = 0) => { const x = new Date(mon0); x.setDate(x.getDate() + week * 7 + d); x.setHours(h, m, 0, 0); return +x }

const LONG = 'northwind-warehouse-migration-and-reporting-service'
const PID = 'prj_acmeyou2'
let n = 0
// ran: [minute, command, what it printed]; edits: how many files, one every four minutes.
const claudeLog = (home, project, from, minutes, says = [0], { ran = [], edits = 0 } = {}) => {
  const id = `aaaaaaaa-0000-4000-8000-${String(++n).padStart(12, '0')}`
  const cwd = path.join(home, 'work', project)
  const iso = (m) => new Date(from + m * MIN).toISOString()
  const out = []
  for (let m = 0; m <= minutes; m += 4) {
    if (says.includes(m)) out.push({ type: 'user', timestamp: iso(m), cwd, sessionId: id, message: { role: 'user', content: 'Fix the invoice totals' } })
    if (m) out.push({ type: 'assistant', timestamp: iso(m), cwd, sessionId: id, requestId: `r${id}${m}`, message: { id: `${id}-${m}`, role: 'assistant', model: 'claude-sonnet-4-5', usage: { input_tokens: 1200, output_tokens: 300 }, content: [{ type: 'text', text: 'On it.' }] } })
  }
  const step = (m, k, name, input, result) => {
    out.push({ type: 'assistant', timestamp: iso(m), cwd, sessionId: id, requestId: `r${id}${m}`, message: { id: `${id}-${k}`, role: 'assistant', model: 'claude-sonnet-4-5', usage: { input_tokens: 0, output_tokens: 0 }, content: [{ type: 'tool_use', id: `toolu_${id}${k}`, name, input }] } })
    out.push({ type: 'user', timestamp: iso(m), cwd, sessionId: id, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `toolu_${id}${k}`, content: result }] }, toolUseResult: { stdout: result } })
  }
  ran.forEach(([m, command, printed], i) => step(m, `run${i}`, 'Bash', { command }, printed))
  for (let i = 0; i < edits; i++) step(4 * (i + 1), `edit${i}`, 'Edit', { file_path: path.join(cwd, 'src', `part-${i}.js`), old_string: 'a', new_string: 'b' }, 'The file has been updated.')
  out.sort((a, b) => a.timestamp.localeCompare(b.timestamp))
  lines(path.join(home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`), out)
  return { id, cwd }
}
const commit = (m, sha) => [m, 'git commit -m "Fix the totals"', `[main ${sha}] Fix the totals\n 2 files changed, 9 insertions(+)`]
const opened = (m, k) => [m, 'gh pr create --title "Totals" --body "Fixed"', `https://github.com/acme/billing/pull/${k}`]
const merged = (m, k) => [m, `gh pr merge ${k} --squash`, `Merged pull request acme/billing#${k} (Totals)`]
// What they finished last week: acme-billing 5 commits, 3 pull requests opened and merged, 11 files; the
// long-named one 2 commits, a pull request opened, 5 files. The week before: 2 merged, 3 commits.
// Last week: acme-billing Tuesday 10:00 to 14:00 and through that night, the long-named one Wednesday
// 9:00 for two hours beside it; earlier weeks an hour or more each; agents waited 5.5 h, nine times,
// in acme-billing. You: Tuesday 10:00 for an hour at the computer, that evening 25 minutes on a phone,
// Wednesday 9:00 for 40 in meetings, Thursday 15:00 for 15 from another computer.
const seed = (home, data) => {
  const main = claudeLog(home, 'acme-billing', at(-1, 1, 10), 240, [0, 20, 48], { edits: 11, ran: [commit(60, 'a1b2c31'), commit(90, 'a1b2c32'), opened(95, 41), merged(120, 41), commit(150, 'a1b2c33'), opened(155, 42), merged(170, 42), commit(200, 'a1b2c34'), commit(210, 'a1b2c35'), opened(212, 43), merged(230, 43)] })
  claudeLog(home, 'acme-billing', at(-1, 1, 22), 300)
  claudeLog(home, LONG, at(-1, 1, 11), 120)
  claudeLog(home, LONG, at(-1, 2, 9), 120, [0], { edits: 5, ran: [commit(40, 'b1b2c31'), commit(80, 'b1b2c32'), opened(90, 7)] })
  for (const w of [2, 3, 4, 5]) claudeLog(home, 'acme-billing', at(-w, 1, 10), 60 * w, [0], w === 2 ? { ran: [commit(20, 'c1b2c31'), commit(40, 'c1b2c32'), merged(50, 31), commit(60, 'c1b2c33'), merged(70, 32)] } : {})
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
const kit = await startKit('insights-you', { window: true, config: { meetings: { insights: true } }, env: ({ home, data, bin }) => { seed(home, data); process.platform === 'win32' ? fs.writeFileSync(path.join(bin, 'node.cmd'), `@"${process.execPath}" %*\r\n`) : fs.symlinkSync(process.execPath, path.join(bin, 'node')); return { ...clock.env, BRIDGE_MYTIME_SAVE_MS: '200' } } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const part = async (name, fn) => { if (PART && !name.startsWith(PART)) return; try { await fn() } catch (e) { ok(false, `${name}: ${String(e.stack || e.message).split('\n').slice(0, 5).join(' | ')}`) } }
const text = (l) => l.innerText().then((s) => s.replace(/\s+/g, ' ').trim(), () => '')
const open = async (o = {}, at = '/?insights=overview') => { const x = await page(b, `${kit.url}${at}`, { window: kit.windowSecret, ...o, before: async (c) => { await noServiceWorker(c); await o.before?.(c) } }); await x.p.locator('.ip').waitFor({ timeout: 25000 }); return { ...x, ip: x.p.locator('.ip') } }
// The page once its numbers are in, and what's worth knowing has been looked for; the last 7 days of it.
const ready = async (ip) => { await ip.locator('.nm').waitFor({ timeout: 25000 }); await until(async () => !(await ip.locator('[data-looking]').count()) && (await ip.locator('.fd, .fd-none').count()) > 0, 30000) }
const span = async (ip, id) => { await ip.locator(`[data-period="${id}"]`).click(); await until(async () => (await ip.locator(`[data-period="${id}"]`).getAttribute('aria-selected')) === 'true', 8000) }
const figures = (ip) => ip.locator('.nm-figs > div').allInnerTexts().then((xs) => xs.map((x) => x.replace(/\s+/g, ' ').trim()))
const openMore = async (ip) => { const m = ip.locator('.in-more-btn'); await m.waitFor({ timeout: 25000 }); if (await m.getAttribute('aria-expanded') !== 'true') await m.click(); await ip.locator('.in-more-body').waitFor({ timeout: 8000 }) }
// What a page of this kind never says: a working week, what's left of it, or how you did.
const BOSS = /work(?:ing)?[ -]?week|40[ -]hour|hours? (?:left|remaining)|\bleaves\b|\bscore\b|streak|active days|do better|better than|worse than|productiv/i
const whole = async (p, name, width = 1440) => {
  const tall = await p.locator('.ip-body').first().evaluate((e) => e.scrollHeight)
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
      await ready(ip)
      const tabs = await ip.locator('.pane-head [role="tab"]').allInnerTexts()
      ok(tabs.map((x) => x.trim()).join() === 'Overview,Meetings,Usage' && await ip.locator('[data-view="overview"]').getAttribute('aria-selected') === 'true', `${mode}: three tabs, Overview first`, tabs)
      await until(() => ip.locator('[data-section="year"] [data-year="tokens"]').isVisible(), 20000)
      const order = await ip.locator('.in-page > section').evaluateAll((xs) => xs.map((x) => x.dataset.section))
      const inside0 = await ip.locator('.nm > section').evaluateAll((xs) => xs.map((x) => x.dataset.section))
      ok(order.join() === 'findings,numbers,more' && inside0.join() === 'days,projects,year', `${mode}: what's worth knowing, the numbers (the days, projects, the year), and More`, [order, inside0])
      ok(await text(ip.locator('.fd-none')) === "7 conversations with agents in the last 30 days: too few to find a pattern in. With more, this is where you'll see what they keep getting stuck on.", `${mode}: seven conversations in five weeks: too few to say anything of, and it says that`, await text(ip.locator('.fds')))
      const all30 = await figures(ip)
      ok(all30.join('|').replace(/away [\d.]+ h/, 'away') === 'Pull requests merged 5|Commits 10|Agents worked 22 h 7 sessions|While you were away|Meetings 2 1.7 h', `${mode}: the figures, of the last 30 days, with nothing beside them to beat`, all30)
      const chart = ip.locator('[data-section="days"] .in-chart')
      ok(await chart.locator('.in-col').count() === 30 && /While you were away.*With you there/.test(await text(chart.locator('.in-keys'))), `${mode}: agents' hours by day, with you there or not`, await text(chart))
      // The first screen, 1440 by 900 with nothing scrolled: down to the end of the chart.
      const foot = await ip.locator('[data-section="days"]').boundingBox()
      ok(foot.y + foot.height <= 900 && await ip.locator('.ip-body').evaluate((e) => e.scrollTop) === 0, `${mode}: all of that on the first screen`, foot)
      await shot(p, `${tag}insights-overview-${mode}`)
      await span(ip, '7')
      ok(!!(await until(async () => (await chart.locator('.in-col').count()) === 7 && (await figures(ip)).join('|') === 'Pull requests merged 3|Commits 7|Agents worked 13 h 4 sessions|While you were away 11.2 h|Meetings 2 1.7 h', 8000)), `${mode}: 7 days: theirs alone`, await figures(ip))
      await chart.locator('.in-col').first().hover()
      ok(/^Tue.*While you were away [\d.]+ h · With you there/.test(await text(chart.locator('.in-read'))), `${mode}: a day pointed at says its two parts`, await text(chart.locator('.in-read')))
      await p.mouse.move(5, 5)
      const proj = await text(ip.locator('[data-section="projects"]'))
      ok(/acme-billing 3 pull requests merged · 5 commits 9 h/.test(proj) && new RegExp(`${LONG} 1 pull request opened · 2 commits 4 h`).test(proj), `${mode}: each project: what was finished in it, and your agents' hours`, proj)
      const year = ip.locator('[data-section="year"]')
      const picks = await year.locator('[data-year]').evaluateAll((xs) => xs.map((x) => x.dataset.year))
      ok(picks.join() === 'agents,tokens' && await year.locator('[data-year="agents"]').getAttribute('aria-selected') === 'true', `${mode}: your year, a square a day, once it goes back four weeks: what there's five days or more of`, picks)
      const sq = year.locator(`rect[data-day="${day(at(-1, 1, 10))}"]`)
      await sq.scrollIntoViewIfNeeded()
      await sq.hover()
      ok(/l4/.test(await sq.getAttribute('class')) && /\d h/.test(await text(year.locator('.us-tip'))), `${mode}: a day pointed at says how much`, [await sq.getAttribute('class'), await text(year.locator('.us-tip'))])
      await p.mouse.move(5, 5)
      // More: closed, and what's in it.
      ok(await ip.locator('.in-more-btn').getAttribute('aria-expanded') === 'false' && !(await ip.locator('[data-section="record"], [data-section="saved"]').count()), `${mode}: the rest is in More, closed`)
      await openMore(ip)
      await ip.locator('[data-computers]').waitFor({ timeout: 10000 })
      const inside = await ip.locator('.in-more-body > section').evaluateAll((xs) => xs.map((x) => x.dataset.section))
      ok(inside.join() === 'better,saved,from,computers,over,writeup,record', `${mode}: More: only what there's something to say of`, inside)
      const tries = ip.locator('[data-section="better"] [data-suggestion]')
      const one = await tries.evaluateAll((xs) => xs.map((x) => [x.querySelectorAll('.btn').length, x.querySelectorAll('.mn-more-btn').length].join()))
      ok(one.length >= 2 && one.length <= 3 && one.every((x) => x === '1,1'), `${mode}: worth trying: three at most, one button each`, one)
      const comps = await text(ip.locator('[data-computers]'))
      ok(/On Your Computers last week/.test(await text(ip.locator('[data-section="computers"]'))), `${mode}: your other computers' are last week's, and say so`, await text(ip.locator('[data-section="computers"]')))
      ok(/This computer 13 h/.test(comps) && /Second Floor Claude Code, Codex · harbor-site 6\.5 h/.test(comps) && /Offline, so not counted: Laptop/.test(comps) && /Update Bridge AI on these to count them: Old Mac/.test(comps) && /Shed couldn't be read: It didn't answer in time/.test(comps), `${mode}: your other computers: hours, and in a line each why one isn't counted`, comps)
      const from = await text(ip.locator('[data-section="from"]'))
      ok(/This computer 14 messages · 3 agents started 1\.7 h Your phone 4 messages · 27 answers 25 min Another computer 2 messages 15 min/.test(from) && !/Computer Use/.test(from), `${mode}: where you worked from, with nothing of what didn't run`, from)
      const saved = ip.locator('[data-section="saved"]')
      ok(/An estimate, last 30 days/.test(await text(saved)) && /About \d/.test(await text(saved)) && !/Agents: 22 h of work/.test(await text(saved)), `${mode}: time saved: one figure, named an estimate, its working closed`, await text(saved))
      await saved.locator('.iy-how').click()
      ok(/Agents: 22 h of work, each hour counted as.*Meeting notes: 2 meetings, at.*20 min/.test(await text(saved)) && !/Dictation/.test(await text(saved)), `${mode}: and open, each line of it`, await text(saved))
      const all = await text(ip)
      ok(!BOSS.test(all), `${mode}: no work week, hours left, streak or score anywhere on it`, all.match(BOSS))
      ok(!(await spills(p, '.ip')).length, `${mode}: nothing runs out of its box`, await spills(p, '.ip'))
      await whole(p, `insights-overview-${mode}-page`)
      // Ninety days and a year are by week.
      await span(ip, '90')
      ok(!!(await until(async () => /Hours a week/.test(await text(chart)) && (await figures(ip))[2] === 'Agents worked 27 h 8 sessions', 8000)) && !BOSS.test(await text(ip)), `${mode}: ninety days, a column a week`, await figures(ip))
      ok(!withoutCutOff(errors).length, `${mode}: no page errors`, errors)
      await ctx.close()
    }
  })

  // The three tabs are one page: the same parts, at the same width and place.
  await part('computer: one design', async () => {
    for (const mode of ['light', 'dark']) {
      const { p, ctx, errors, ip } = await open({ mode })
      // (Scroll bars that take room, as with a mouse: a tab too short for one is as wide as the others.)
      await p.addStyleTag({ content: ':root, :root * { scrollbar-width: auto !important; scrollbar-color: auto !important } .ip-body::-webkit-scrollbar { width: 10px }' })
      const seen = {}
      for (const tab of ['overview', 'meetings', 'usage']) {
        await ip.locator(`[data-view="${tab}"]`).click()
        await ip.locator('.nm-figs').first().waitFor({ timeout: 25000 })
        await until(async () => !(await ip.locator('[data-looking]').count()), 20000)
        await p.waitForTimeout(250)
        await p.mouse.move(5, 5)
        seen[tab] = await ip.evaluate((el) => {
          const q = (sel) => el.querySelector(sel)
          const box = (sel) => { const b = q(sel)?.getBoundingClientRect(); return b && [Math.round(b.x), Math.round(b.y)].join() }
          const css = (sel, ...ks) => { const e = q(sel); const c = e && getComputedStyle(e); return c && ks.map((k) => c[k]).join(' ') }
          return {
            place: box('.in-period')?.split(',')[0], width: q('.nm').getBoundingClientRect().width, says: css('.fd-none', 'fontSize', 'color', 'maxWidth'), numbers: css('.nm-head h3', 'fontSize', 'fontWeight'), one: [el.querySelectorAll('.fds').length, el.querySelectorAll('.nm').length].join(),
            value: css('.nm-figs dd', 'fontSize', 'fontWeight', 'backgroundColor'), label: css('.nm-figs dt', 'fontSize', 'textTransform', 'color'), period: q('.in-period [aria-selected="true"]').dataset.period,
            heading: css('.in-head h3', 'fontSize', 'fontWeight'), upper: [...el.querySelectorAll('.ip-body *')].filter((x) => x.childElementCount === 0 && x.textContent.trim() && getComputedStyle(x).textTransform === 'uppercase').length,
            more: q('.in-more-btn')?.getAttribute('aria-expanded'), old: el.querySelectorAll('.us-card, .us-tile, .ins-stats, .ins-split, .ip-sec, .in-bar, .in-headline, .in-empty').length, figs: el.querySelectorAll('.nm-figs')[0].childElementCount,
          }
        })
        ok(!BOSS.test(await text(ip)), `${mode}, ${tab}: nothing said as a boss would`, (await text(ip)).match(BOSS))
        if (tab !== 'overview') await shot(p, `${tag}insights-${tab}-${mode}`)
        if (tab !== 'meetings') await openMore(ip)
        await p.waitForTimeout(400)
        ok(!(await spills(p, '.ip')).length, `${mode}, ${tab}: nothing runs out of its box, More open`, await spills(p, '.ip'))
        if (tab !== 'overview') await whole(p, `insights-${tab}-${mode}-page`)
      }
      // (With two meetings, Meetings has how many and how long and no headings or More under them.)
      const but = { heading: 'meetings', more: 'meetings' }
      const off = ['place', 'width', 'says', 'numbers', 'one', 'value', 'label', 'period', 'heading', 'upper', 'more', 'old'].filter((k) => new Set(Object.entries(seen).filter(([tab]) => tab !== but[k]).map(([, x]) => JSON.stringify(x[k]))).size !== 1)
      ok(!off.length && seen.overview.one === '1,1' && seen.overview.upper === 0 && seen.overview.old === 0 && seen.overview.more === 'false' && seen.meetings.more === undefined && Object.values(seen).every((x) => x.figs >= 2 && x.figs <= 6), `${mode}: what's worth knowing, one period, figures, headings and More, the same on all three, at the same place and width, none of the old ones`, { off, seen })
      ok(!withoutCutOff(errors).length, `${mode}: no page errors`, errors)
      await ctx.close()
    }
  })

  await part('computer: what opens each tab', async () => {
    const { p, ctx, errors, ip } = await open()
    await ready(ip)
    // Today: no Usage tab; its card's link, and \u2318K.
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-card', { detail: { id: 'gauge' } })))
    const card = p.locator('.usage-card').first()
    await card.waitFor({ timeout: 15000 })
    const tabsNow = await p.locator('.today-tabs [role="tab"]').evaluateAll((xs) => xs.map((x) => x.getAttribute('aria-label') || x.title || x.innerText))
    ok(tabsNow.length >= 2 && !tabsNow.some((x) => /Usage/.test(x)), 'Today has no Usage tab', tabsNow)
    ok(await ip.locator('[data-view="overview"] span').isVisible(), 'beside the Today panel the tabs keep their names')
    await until(async () => !(await card.locator('.skeleton-rows').count()), 15000)
    await card.locator('button', { hasText: 'Stats, patterns and history' }).click()
    ok(!!(await until(() => ip.locator('.ustats .nm-figs').isVisible(), 15000)) && !(await ip.locator('.us-plan').count()), 'Today\'s Usage card opens Insights at Usage: its history, and not what\'s left of your plans')
    await ip.locator('[data-view="overview"]').click()
    await p.keyboard.press('ControlOrMeta+k')
    await p.locator('.palette input').fill('usage stats')
    await p.locator('.pal-item[data-id="a:stats"]').click()
    ok(!!(await until(() => ip.locator('.ustats').isVisible(), 8000)), 'and \u2318K\'s stats do')
    ok(!withoutCutOff(errors).length, 'no page errors', errors)
    await ctx.close()
    const old = await page(b, kit.url, { store: { 'cc-today-tab': 'usage' } })
    await old.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await old.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-card', { detail: { id: 'gauge' } })))
    ok(!!(await until(() => old.p.locator('.usage-card').first().isVisible(), 15000)) && !withoutCutOff(old.errors).length, 'Today last left at Usage opens its overview', old.errors)
    await old.ctx.close()
    // Links from before: you and agents were tabs, week is Monday's notification, the rest were parts of them.
    const OVER = '[data-view="overview"][aria-selected="true"]'
    for (const [q, sel, what] of [['usage', '.ustats .nm-figs', 'Usage'], ['meetings', '.mi .nm-figs', 'Meetings'], ['you', `${OVER}`, 'Overview'], ['agents', `${OVER}`, 'Overview'], ['week', '[data-period="7"][aria-selected="true"]', 'Overview, at the last 7 days'],
      ['better', '.in-more-body [data-section="better"]', 'Worth Trying, More opened for it'], ['learned', '.in-more-btn[aria-expanded="true"]', 'Overview\'s More'], ['writeup', '.in-more-body [data-section="writeup"]', 'the write-up, More opened for it'], ['record', '.in-more-body [data-section="record"]', 'the record, More opened for it'], ['constructor', `${OVER}`, 'Overview (a name that means nothing)']]) {
      const x = await page(b, `${kit.url}/?insights=${q}`)
      const el = x.p.locator(`.ip ${sel}`).first()
      const there = await until(async () => { const bx = await el.boundingBox().catch(() => null); return bx && bx.y >= 0 && bx.y < 880 }, 25000)
      ok(!!there && !withoutCutOff(x.errors).length, `?insights=${q} opens ${what}`, { box: await el.boundingBox().catch(() => null), errors: x.errors })
      await x.ctx.close()
    }
  })

  await part('computer: worth trying', async () => {
    const { p, ctx, errors, ip } = await open({}, '/?insights=better')
    const better = ip.locator('[data-section="better"]')
    await better.waitFor({ timeout: 25000 })
    const ids = () => better.locator('[data-suggestion]').evaluateAll((xs) => xs.map((x) => x.dataset.suggestion))
    const first = await ids()
    const w = better.locator('[data-suggestion="waiting"]')
    const pick = async (row, item) => { await row.locator('.mn-more-btn').click(); await row.locator('.menu button', { hasText: item }).click() }
    ok(await text(w.locator('.in-try-text')) === 'Hear about it when an agent needs you Agents waited 5.5 h for answers last week, mostly in acme-billing.', 'what to try, and the numbers behind it', await text(w))
    // Remember This, about a project: its line shown first, then proposed, waiting in To Keep.
    ok(!(await better.locator('[data-keeps]').count()), 'what Remember This would keep isn\'t shown until it\'s asked for')
    await pick(w, 'Remember This')
    const line = (await text(w.locator('[data-keeps]'))).match(/^This goes to To Keep, for acme-billing's memory: "(.*?)"/)?.[1]
    ok(/^Agents here waited 5\.5 h/.test(line || ''), 'then the line and where it goes, before it\'s pressed', await text(w))
    await shot(p, `${tag}insights-worth-keep`)
    await w.locator('[data-keeps] button', { hasText: 'Remember This' }).click()
    ok(!!(await until(async () => /Waiting in To Keep, for acme-billing: "Agents here waited 5\.5 h/.test(await text(better.locator('[data-kept]'))), 10000)), 'proposed to the project\'s memory, and said so', await text(better))
    const review = await kit.api('/memory/review')
    const it = review.scopes.find((s) => s.name === 'acme-billing')?.groups.flatMap((g) => g.items).find((x) => /Agents here waited 5\.5 h/.test(x.title))
    ok(it?.state === 'proposed' && it.by === 'insights' && it.title === line, 'there, waiting to be kept, word for word', it)
    await w.locator('.mn-more-btn').click()
    ok(!(await w.locator('.menu button', { hasText: 'Remember This' }).count()), 'and isn\'t offered twice')
    await p.keyboard.press('Escape')
    // The next, about how you work: About You.
    const next = first.find((x) => x !== 'waiting')
    const n2 = better.locator(`[data-suggestion="${next}"]`)
    await pick(n2, 'Remember This')
    const mine = (await text(n2.locator('[data-keeps]'))).match(/^This goes in About You: "(.*?)"/)?.[1]
    await n2.locator('[data-keeps] button', { hasText: 'Remember This' }).click()
    ok(!!mine && !!(await until(async () => (await text(better.locator('[data-kept]'))).includes(`Added to About You: "${mine}"`), 10000)) && JSON.stringify((await kit.api('/memory')).aboutYou).includes(mine), `one about you (${next}) is added to About You, word for word`, { mine, now: await text(better) })
    await pick(n2, 'Not Now')
    ok(!!(await until(async () => !(await ids()).includes(next), 8000)), 'Not Now puts it away')
    // Keep an Eye on This.
    await pick(w, 'Keep an Eye on This')
    const f = better.locator('[data-focus="waiting"]')
    ok(!!(await until(() => f.isVisible(), 8000)) && /Agents waiting for answers 5\.5 h when you began/.test(await text(f)) && !(await ids()).includes('waiting'), 'Keep an Eye on This: its number when you began, first in the list', await text(f))
    await f.locator('.mn-more-btn').click()
    ok(!(await f.locator('.menu button', { hasText: 'Finish' }).count()), 'Finish waits for a whole week')
    await p.keyboard.press('Escape')
    await f.locator('button', { hasText: 'Turn On Notifications' }).click()
    ok(!!(await until(() => p.locator('[data-setting^="notify"]').first().isVisible(), 10000)), 'its button opens what it says')
    ok(!withoutCutOff(errors).length, 'no page errors', errors)
    await ctx.close()
    // Weeks on, then finished and remembered (as if begun three weeks ago).
    const file = path.join(kit.data, 'insights', 'yours.json')
    const y = JSON.parse(fs.readFileSync(file, 'utf8'))
    fs.writeFileSync(file, JSON.stringify({ ...y, focus: { id: 'away', at: new Date(at(-4, 0, 9)).toISOString(), week: day(at(-4, 0, 12)), base: 0.2 } }))
    const again = await open({}, '/?insights=better')
    const g = again.ip.locator('[data-focus="away"]')
    await g.waitFor({ timeout: 25000 })
    ok(/Agents working while you're away 0\.2 h when you began, [\d.]+ h last week\./.test(await text(g)) && !BOSS.test(await text(g)), 'weeks later: where it began and where it is, and no verdict', await text(g))
    await g.scrollIntoViewIfNeeded()
    await shot(again.p, `${tag}insights-eye`)
    await pick(g, 'Finish')
    const d = again.ip.locator('[data-done="away"]')
    ok(!!(await until(() => d.isVisible(), 8000)) && /0\.2 h when you began, [\d.]+ h by the end/.test(await text(d)), 'Finish: how it went', await text(d))
    await d.locator('button', { hasText: 'Remember This' }).click()
    await d.locator('[data-keeps] button', { hasText: 'Remember This' }).click()
    ok(!!(await until(async () => /Added to About You: "/.test(await text(again.ip.locator('[data-kept]'))), 10000)) && !(await d.count()), 'and remembered, once', await text(again.ip.locator('[data-kept]')))
    const kept = (await text(again.ip.locator('[data-kept]'))).match(/"(.*)"/)?.[1]
    ok(!!kept && JSON.stringify(await kit.api('/memory').catch((e) => ({ error: e.message }))).includes(kept), 'it\'s in About You', kept)
    await again.ctx.close()
  })

  await part('computer: week by week, time saved, sharing', async () => {
    const { p, ctx, errors, ip } = await open()
    await openMore(ip)
    const over = ip.locator('[data-section="over"]')
    await over.locator('.in-plot').waitFor({ timeout: 25000 })
    ok(await over.locator('.in-col').count() >= 4, 'Week by Week: a column for each week that\'s over', await over.locator('.in-col').count())
    ok(/Week of .*: 13 h/.test(await text(over.locator('.in-read'))), 'the last one read out', await text(over))
    await over.locator('.ch-btn').click()
    const figs = (await over.locator('[role="menuitemradio"]').allInnerTexts()).map((x) => x.trim())
    ok(figs.includes('Pull requests merged') && figs.includes('Waited for answers') && !figs.some((x) => /dictat/i.test(x)), 'only figures there\'s something of', figs)
    await over.locator('[role="menuitemradio"]', { hasText: 'Waited for answers' }).click()
    ok(/: 5\.5 h/.test(await text(over.locator('.in-read'))), 'another figure picked', await text(over.locator('.in-read')))
    await over.locator('.in-col').first().hover()
    ok(!/: 5\.5 h/.test(await text(over.locator('.in-read'))), 'and a week pointed at')
    const saved = ip.locator('[data-section="saved"]')
    const before = await text(saved.locator('[data-saved]'))
    await saved.locator('.iy-how').click()
    ok(await saved.locator('select').inputValue() === '0.5', 'an hour of an agent\'s is half of yours to begin with')
    await saved.locator('select').selectOption('1')
    ok(!!(await until(async () => (await text(saved.locator('[data-saved]'))) !== before, 8000)), 'an hour counted as a whole one: the estimate follows', { before, after: await text(saved.locator('[data-saved]')) })
    await saved.locator('.iy-num').fill('30')
    await saved.locator('.iy-num').press('Enter')
    ok(!!(await until(async () => /minutes each 1 h/.test(await text(saved)), 8000)), 'and thirty minutes a meeting', await text(saved))
    await saved.locator('.iy-num').fill('9999')
    await saved.locator('.iy-num').press('Enter')
    ok(await saved.locator('.iy-num').inputValue() === '30', 'a number that makes no sense goes back')
    ok(await saved.locator('[data-line]').count() === 2, 'nothing dictated: no line for it', await text(saved))
    await ip.locator('.in-share-btn').click()
    const dlg = p.locator('.ip-modal.ip-share')
    const img = dlg.locator('.ip-card-pic img')
    await img.waitFor({ timeout: 10000 })
    const alt0 = await img.getAttribute('alt')
    ok(!SECRET.test(alt0) && !/my own time|while I was away|estimate|week left/.test(alt0) && !(await dlg.locator('input:checked').count()), 'Share Your Week: none of your own time, projects or the estimate to start with', alt0)
    await dlg.locator('.ip-pick-own label', { hasText: 'an estimate' }).locator('input').check()
    ok(!!(await until(async () => /saved \(estimate\)/.test(await img.getAttribute('alt')), 8000)) && !SECRET.test(await img.getAttribute('alt')), 'the estimate once ticked, and said to be one', await img.getAttribute('alt'))
    await dlg.locator('.ip-pick-own label', { hasText: 'Pull requests merged' }).locator('input').check()
    ok(!!(await until(async () => /3 PRs merged/.test(await img.getAttribute('alt')), 8000)), 'and what got finished', await img.getAttribute('alt'))
    ok(!!(await until(() => dlg.locator('.ip-pick-own label', { hasText: 'while you were away' }).locator('input').isDisabled(), 5000)), 'and no more than the picture has room for')
    await p.waitForTimeout(400)
    await shot(p, `${tag}insights-share-own`)
    ok(!withoutCutOff(errors).length, 'no page errors', errors)
    await ctx.close()
  })

  // Someone new: nothing yet, then a first day.
  await part('computer: someone new', async () => {
    for (const [name, sow] of [['none', () => {}], ['few', (home) => claudeLog(home, 'acme-billing', Date.now() - 50 * MIN, 48, [0], { ran: [commit(20, 'd1b2c31')], edits: 3 })]]) {
      const fresh = await startKit(`insights-you-${name}`, { window: true, env: ({ home }) => { sow(home); return { ...clock.env, BRIDGE_MYTIME_SAVE_MS: '200' } } })
      try {
        await fresh.api('/setup', { name: 'Tester' })
        for (const phone of [false, true]) {
          const x = await page(b, `${fresh.url}/?insights=overview`, { window: fresh.windowSecret, phone, before: noServiceWorker })
          const ip = x.p.locator('.ip')
          await ip.locator('.fd-none[data-quiet] [data-start]').waitFor({ timeout: 30000 })
          if (name === 'few') await ready(ip)
          const says = await text(ip.locator('.ip-body'))
          ok(/^Your first findings come after a week or two of work with agents: what you keep having to tell them, /.test(says) && !(await ip.locator('.us-heat, .in-empty, .in-headline').count()), `${phone ? 'phone' : 'computer'}, ${name === 'none' ? 'nothing yet' : 'a first day'}: what will be here and when, in a line`, says)
          if (name === 'none') ok(await ip.locator('.ip-body .btn').count() === 1 && !/\b0\b/.test(says) && !(await ip.locator('.nm, .in-chart').count()), 'one thing to do, and not a zero in sight', says)
          else ok(/Commits 1 Files changed 3 Agents worked \d+ min 1 session/.test(says), 'and what there is so far', says)
          ok(!BOSS.test(says), 'and nothing said as a boss would', says.match(BOSS))
          await shot(x.p, `${tag}insights-new-${name}${phone ? '-phone' : ''}`)
          if (phone) { const f = await phoneFaults(x.p, '.ip.phone'); ok(!Object.keys(f).length, 'phone: nothing too small, cut short or off the screen', f) }
          if (name === 'none') {
            await ip.locator('.ip-body .btn', { hasText: 'Start an Agent' }).click()
            ok(!!(await until(() => x.p.locator('.home-title, .modal:has-text("New agent")').first().isVisible(), 10000)), 'and it does it')
          }
          ok(!withoutCutOff(x.errors).length, 'no page errors', x.errors)
          await x.ctx.close()
        }
      } finally { fresh.stop() }
    }
  })

  await part('computer: when something\'s missing', async () => {
    // A browser tab: it's all there to read, and what only you may do says where it's done.
    const tab = await open({ window: undefined, before: (ctx) => changeAnswer(ctx, /\/api\/insights\/you$/, (j) => ({ ...j, better: [{ id: 'answers', value: 39, act: 'access', up: false, week: day(at(-1, 0, 0)), last: true, project: null, kept: false, line: { text: 'I answered 39 questions.', project: null } }], done: [] })) }, '/?insights=better')
    const tb = tab.ip.locator('[data-section="better"]')
    await tb.waitFor({ timeout: 25000 })
    await tb.locator('[data-suggestion="answers"] .mn-more-btn').click()
    ok((await tb.locator('.menu button').allInnerTexts()).map((x) => x.trim()).join() === 'Not Now' && await tb.locator('[data-suggestion="answers"] .btn').count() === 1, 'in a browser tab: the suggestion and its button, and nothing offered that would be refused', await text(tb))
    await tab.p.keyboard.press('Escape')
    await openMore(tab.ip)
    const tr = tab.ip.locator('[data-section="record"]')
    ok(!(await tr.locator('input[role="switch"]').isDisabled()) && !(await tr.locator('button', { hasText: 'Delete This Record' }).count()) && /You can turn it off here\. It's turned on again, and deleted, in the Bridge AI app on .+, or on a phone paired with it\./.test(await text(tr)), 'the record can be turned off there, not deleted, and it says where the rest is done', await text(tr))
    ok(/it stays on this computer unless you press Write Insights, which gives your weeks as numbers to the agent or key you pick/.test(await text(tr)), 'and when any of it leaves', await text(tr))
    await tr.scrollIntoViewIfNeeded()
    await shot(tab.p, `${tag}insights-tab-browser`)
    const RECORD = path.join(kit.data, 'insights', 'mytime.json')
    await tr.locator('input[role="switch"]').click()
    ok(!!(await until(async () => JSON.parse(fs.readFileSync(RECORD, 'utf8')).on === false && (await tr.locator('input[role="switch"]').isDisabled()) && !(await tr.locator('input[role="switch"]').isChecked()) && !/You can turn it off here/.test(await text(tr)), 10000)), 'turned off from the tab; on again isn\'t offered there', await text(tr))
    await kit.app('/insights/you/record', { on: true })
    ok(!withoutCutOff(tab.errors).length, 'no page errors', tab.errors)
    await tab.ctx.close()
    // A file that can't be read, or was damaged: said, and nothing guessed.
    const bad = async (trouble, more = {}) => { const x = await open({ before: (ctx) => changeAnswer(ctx, /\/api\/insights\/you$/, (j) => ({ ...j, trouble, record: { ...j.record, ...more } })) }); await openMore(x.ip); return x }
    const un = await bad([{ what: 'record', why: 'unread', code: 'EACCES' }, { what: 'weeks', why: 'unsaved', code: 'ENOSPC' }, { what: 'yours', why: 'unread', code: 'EIO' }], { on: false, why: 'unread', code: 'EACCES' })
    const us = await text(un.ip.locator('.iy-trouble'))
    ok(/The record of your time can't be read just now \(EACCES\).*The file is left as it is/.test(us) && /Last week couldn't be kept on this computer's disk \(ENOSPC\)/.test(us) && /What you keep an eye on can't be read just now \(EIO\)/.test(us) && await un.ip.locator('[data-section="record"] input').isDisabled(), 'files that can\'t be read or written: said at the top, with why, and the switch waits', us)
    await un.ip.locator('.fds').scrollIntoViewIfNeeded()
    await shot(un.p, `${tag}insights-trouble`)
    await un.ctx.close()
    const dm = await bad([{ what: 'record', why: 'damaged' }, { what: 'weeks', why: 'aside' }], { on: false, why: 'damaged' })
    ok(/The record of your time was damaged, so it began again and is off\. Turn it on under More/.test(await text(dm.ip.locator('.iy-trouble'))) && /weeks kept before were damaged/.test(await text(dm.ip.locator('[data-aside="weeks"]'))) && !(await dm.ip.locator('[data-section="record"] input').isDisabled()) && !(await dm.ip.locator('[data-section="record"] input').isChecked()), 'a damaged record: off, why, and yours to turn on', await text(dm.ip.locator('.iy-trouble')))
    await dm.ctx.close()
    // A focus begun in part of a week.
    const part1 = await open({ before: (ctx) => changeAnswer(ctx, /\/api\/insights\/you$/, (j) => ({ ...j, focus: { id: 'waiting', at: new Date().toISOString(), week: day(at(0, 0, 0)), base: null, now: 2, weeks: [], better: null, act: 'notifications', up: false } })) }, '/?insights=better')
    const pf = part1.ip.locator('[data-focus="waiting"]')
    await pf.waitFor({ timeout: 25000 })
    ok(/2 h so far this week\. Your first whole week shows here on the Monday after it\./.test(await text(pf)) && !/null|NaN|undefined/.test(await text(pf)), 'a focus begun in part of a week: its number so far, compared with nothing yet', await text(pf))
    await part1.ctx.close()
    // Write insights says beside it what it gives.
    const gives = await open({ before: (ctx) => changeAnswer(ctx, /\/api\/insights$/, (j) => ({ ...j, writers: [{ id: 'claude', label: 'Claude Code', via: 'cli' }] })) }, '/?insights=writeup')
    ok(!!(await until(async () => /Claude Code is given these sessions, with what you asked and the last reply, cut short\. It also gets your meetings and your weeks as numbers, and what you keep an eye on\./.test(await text(gives.ip.locator('[data-gives]'))), 15000)), 'beside Write Insights: who gets what')
    await gives.ip.locator('[data-gives]').scrollIntoViewIfNeeded()
    await shot(gives.p, `${tag}insights-gives`)
    await gives.ctx.close()
    // The record off, and too little for the estimate.
    const empty = await open({ before: (ctx) => changeAnswer(ctx, /\/api\/insights\/you$/, (j) => {
      const w = (x) => ({ ...x, you: { min: null, kept: 'none' }, did: null, agents: { ...x.agents, waiting: 0, asks: 0 }, away: { ...x.away, longest: null, by: 'messages' }, projects: [], meetings: null, saved: { ...x.saved, enough: false, ms: 0 } })
      return { ...j, last: w(j.last), now: w(j.now), month: w(j.month), spans: Object.fromEntries(Object.entries(j.spans).map(([k, x]) => [k, w(x)])), weeks: [], better: [], focus: null, done: [], record: { ...j.record, on: false } }
    }) })
    await ready(empty.ip)
    await openMore(empty.ip)
    const said = await text(empty.ip.locator('.ip-body'))
    const parts = await empty.ip.locator('.ip-body [data-section]').evaluateAll((xs) => xs.map((x) => x.dataset.section))
    ok(parts.join() === 'findings,numbers,days,year,more,writeup,record' && /While it's off, whether you were there is worked out from when you wrote to an agent, and Insights keeps nothing you or your agents said\./.test(said) && !/NaN|undefined|null|Nothing stands out|didn't run/.test(said), 'parts with nothing to say aren\'t there, and the switch says what its being off means', { parts, said: said.slice(0, 900) })
    await whole(empty.p, 'insights-overview-off')
    ok(!withoutCutOff(empty.errors).length, 'no page errors', empty.errors)
    await empty.ctx.close()
    // Your other computers, asked for last week, on a Monday; slow to answer, it says it's asking.
    const urls = []
    const asked = await open({ before: async (c) => { await noServiceWorker(c); await c.route(/\/api\/insights\/you\/computers/, async (r) => { urls.push(r.request().url()); await new Promise((x) => setTimeout(x, 4000)); await r.fulfill({ json: { computers: [{ id: 'm1', name: 'Desk', state: 'ok', ms: 7 * H, sessions: 0, tools: [], projects: [] }] } }).catch(() => {}) }) } })
    await openMore(asked.ip)
    ok(!!(await until(async () => /Asking your other computers/.test(await text(asked.ip.locator('.in-more-body'))), 3500, 100)), 'your other computers slow to answer: it says they\'re being asked')
    ok(!!(await until(async () => /This computer 13 h Desk 7 h/.test(await text(asked.ip.locator('[data-computers]'))), 15000)) && urls.length && urls.every((u) => /week=last$/.test(u)), 'then their hours last week, beside this one\'s', [await text(asked.ip.locator('[data-computers]')), urls])
    await asked.ctx.close()
    let down = true
    const fail = await open({ before: (ctx) => ctx.route(/\/api\/insights\/you$/, (r) => (down ? r.fulfill({ status: 500, json: { error: 'The disk is full' } }) : r.continue())) })
    ok(!!(await until(async () => /The disk is full/.test(await text(fail.ip.locator('.ip-fail'))), 15000)), 'it can\'t be read: said, with Try again')
    down = false
    await fail.ip.locator('.ip-fail button').click()
    ok(!!(await until(() => fail.ip.locator('.nm-figs').isVisible(), 15000)), 'which tries again')
    await fail.ctx.close()
    const older = await open({ before: (ctx) => ctx.route(/\/api\/insights\/you$/, (r) => r.fulfill({ status: 404, json: { error: 'Not found' } })) })
    ok(!!(await until(async () => /older and doesn't have this yet\. Update it/.test(await text(older.ip.locator('.ip-fail'))), 15000)), 'a computer with an older Bridge AI: said so, and what to do')
    await older.ctx.close()
  })

  // A server with no app (npm start, Docker): its page does all of it, and no app is mentioned.
  await part('computer: with no app here', async () => {
    const bare = await startKit('insights-you-bare', { config: { meetings: { insights: true } }, env: ({ home, data }) => { seed(home, data); return { ...clock.env, BRIDGE_MYTIME_SAVE_MS: '200' } } })
    try {
      await bare.api('/setup', { name: 'Tester' })
      const x = await page(b, `${bare.url}/?insights=record`, { before: noServiceWorker })
      const rec = x.p.locator('.ip [data-section="record"]')
      await rec.waitFor({ timeout: 25000 })
      const better = x.p.locator('.ip [data-section="better"]')
      const card = better.locator('[data-suggestion="waiting"]')
      await card.locator('.mn-more-btn').click()
      ok((await card.locator('.menu button').allInnerTexts()).map((q) => q.trim()).join() === 'Keep an Eye on This,Remember This…,Not Now' && !(await x.p.locator('.ip [data-not-here]').count()) && !/Bridge AI app/.test(await text(x.p.locator('.ip-body'))), 'Keep an Eye on This and Remember This are there, and no word of an app', await text(better))
      await x.p.keyboard.press('Escape')
      const on = () => JSON.parse(fs.readFileSync(path.join(bare.data, 'insights', 'mytime.json'), 'utf8'))
      const sw = rec.locator('input[role="switch"]')
      await sw.click()
      const off = await until(() => on().on === false, 10000)
      await until(async () => !(await sw.isChecked()) && !(await sw.isDisabled()), 10000)
      await sw.click()
      ok(!!off && !!(await until(() => on().on === true, 10000)), 'the record turned off, and on again')
      await card.locator('.mn-more-btn').click()
      await card.locator('.menu button', { hasText: 'Keep an Eye on This' }).click()
      ok(!!(await until(() => better.locator('[data-focus="waiting"]').isVisible(), 10000)), 'kept an eye on')
      await rec.locator('button', { hasText: 'Delete This Record' }).click()
      await x.p.locator('.mt-dialog button.danger').click()
      ok(!!(await until(() => !Object.keys(on().slots).length && !(JSON.parse(fs.readFileSync(path.join(bare.data, 'insights', 'yours.json'), 'utf8')).focus), 10000)), 'and deleted')
      ok(!withoutCutOff(x.errors).length, 'no page errors', x.errors)
      await x.ctx.close()
    } finally { bare.stop() }
  })

  // Every suggestion there is, and what its button opens.
  const OPENS = [
    ['waiting', 'notifications', '[data-setting^="notify"]'], ['stopped', 'rule', '.mp-view .mp-add select, .mp-view .mp-add'], ['open', 'todos', '.mt-view [data-view="todos"][aria-selected="true"], .m-meetings [data-view="todos"][aria-selected="true"]'],
    ['away', 'routine', '.modal:has-text("outine")'], ['together', 'agent', '.modal:has-text("branch")'],
    ['answers', 'access', '.home-title, .modal:has-text("New agent")'], ['dictated', 'dictation', '.modal.settings :text("Dictation")'],
  ]
  const more = { waiting: { asks: 9 }, stopped: { project: 'acme-billing', n: 6, memory: PID }, away: { hours: 9 }, together: { hours: 9 }, dictated: { long: 12 } }
  const everyAct = async (o) => {
    for (const [id, act, sel] of OPENS) {
      const one = { id, value: id === 'dictated' || id === 'together' ? 0 : 5, act, up: false, week: day(at(-1, 0, 0)), last: true, project: null, kept: false, line: { text: 'The line it would keep.', project: null }, ...(more[id] || {}) }
      const x = await page(b, `${kit.url}/?insights=better`, { window: kit.windowSecret, ...o, before: async (c) => { await noServiceWorker(c); await changeAnswer(c, /\/api\/insights\/you$/, (j) => ({ ...j, better: [one], focus: null, done: [] })) } })
      const card = x.p.locator(`[data-suggestion="${id}"]`)
      await card.waitFor({ timeout: 25000 })
      const says = await text(card)
      if (o.phone) { const f = await phoneFaults(x.p, `[data-suggestion="${id}"]`); if (Object.keys(f).length) ok(false, `phone, ${id}: whole on the screen`, f) }
      await card.locator('.btn').click()
      const there = await until(() => x.p.locator(sel).first().isVisible(), 10000)
      ok(!!there && !/NaN|undefined|null/.test(says) && !withoutCutOff(x.errors).length, `${o.phone ? 'phone' : 'computer'}, ${id}: "${says.slice(0, 70)}", and its button opens what it says`, { says, errors: x.errors })
      if (!there) await shot(x.p, `${tag}insights-act-${o.phone ? 'phone' : 'computer'}-${id}`)
      await x.ctx.close()
    }
  }
  await part('computer: every button', () => everyAct({}))
  await part('phone: every button', () => everyAct({ phone: true }))

  await part('phone: every tab', async () => {
    for (const width of [390, 320]) {
      const { p, ctx, errors } = await page(b, kit.url, { phone: true, window: kit.windowSecret, mode: width === 320 ? 'dark' : 'light', before: withComputers })
      await p.setViewportSize({ width, height: 844 })
      await tapPlace(p, 'insights')
      const ip = p.locator('.ip.phone')
      await ready(ip)
      for (const tab of ['overview', 'meetings', 'usage']) {
        await ip.locator(`[data-view="${tab}"]`).tap()
        await ip.locator('.nm-figs').first().waitFor({ timeout: 15000 })
        await p.waitForTimeout(300)
        await shot(p, `${tag}insights-phone-${width}-${tab}`)
        const closed = await phoneFaults(p, '.ip.phone')
        ok(!Object.keys(closed).length, `${width} px, ${tab}: nothing too small to tap, cut short or off the screen`, closed)
        if (tab !== 'meetings') await openMore(ip)
        if (tab === 'overview') { await ip.locator('[data-computers]').waitFor({ timeout: 10000 }); await ip.locator('.iy-how').tap() }
        await p.waitForTimeout(400)
        const faults = await phoneFaults(p, '.ip.phone')
        ok(!Object.keys(faults).length, `${width} px, ${tab}, More open: nor in that`, faults)
        ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width} px, ${tab}: the page is no wider than the screen`)
        await whole(p, `insights-phone-${width}-${tab}-page`, width)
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
    ok(!(await p.locator('.nm, .us-tiles, .us-heat').count()), 'the phone\'s Usage has what\'s left now, and no history')
    const faults = await phoneFaults(p, '.ustats')
    ok(!Object.keys(faults).length, 'nothing too small, cut short or off the screen', faults)
    await shot(p, `${tag}usage-phone-now`)
    await link.tap()
    const ip = p.locator('.ip.phone')
    ok(!!(await until(() => ip.locator('.ustats').isVisible(), 15000)) && await ip.locator('[data-view="usage"]').getAttribute('aria-selected') === 'true', 'and its link opens Insights at Usage')
    await ip.locator('[data-view="overview"]').tap()
    await openMore(ip)
    const rec = ip.locator('[data-section="record"]')
    await rec.waitFor({ timeout: 20000 })
    await rec.locator('input[role="switch"]').tap()
    ok(!!(await until(async () => (await rec.locator('input').isChecked()) === false && JSON.parse(fs.readFileSync(path.join(kit.data, 'insights', 'mytime.json'), 'utf8')).on === false, 10000)), 'Keep a Record of My Time off, from a phone: off on the computer')
    await rec.locator('input[role="switch"]').tap()
    ok(!!(await until(() => rec.locator('input').isChecked(), 10000)), 'and on again')
    await rec.locator('button', { hasText: 'Delete This Record' }).tap()
    const dlg = p.locator('.mt-dialog')
    ok(/can't be undone/.test(await text(dlg)) && /what Insights found and the words it kept for that, and a write-up made with them are deleted/.test(await text(dlg)) && /Your agents' own conversations, your meetings and your dictations stay/.test(await text(dlg)), 'Delete This Record asks first, and says what goes and what stays', await text(dlg))
    const df = await phoneFaults(p, '.mt-dialog')
    ok(!Object.keys(df).length, 'nothing in it too small or cut short', df)
    await shot(p, `${tag}insights-phone-delete`)
    await dlg.locator('button', { hasText: 'Cancel' }).tap()
    ok(!(await dlg.count()) && fs.existsSync(path.join(kit.data, 'insights', 'weeks.json')), 'Cancel leaves it')
    await rec.locator('button', { hasText: 'Delete This Record' }).tap()
    await dlg.locator('button.danger').tap()
    ok(!!(await until(() => { const j = JSON.parse(fs.readFileSync(path.join(kit.data, 'insights', 'mytime.json'), 'utf8')); return !Object.keys(j.slots).length && !Object.keys(j.did).length && !Object.keys(JSON.parse(fs.readFileSync(path.join(kit.data, 'insights', 'weeks.json'), 'utf8')).weeks || {}).length }, 10000)), 'Delete: the minutes, the counts and every week are gone from the disk')
    ok(!!(await until(async () => /Kept since .*\. Before that, whether you were there is worked out from when you wrote to an agent/.test(await text(rec.locator('[data-kept-since]'))), 10000)), 'and the switch says from when it\'s kept', await text(rec))
    ok(!withoutCutOff(errors).length, 'no page errors', errors)
    await ctx.close()
  })

  await part('computer: the minute it says of itself', async () => {
    const { p, ctx, errors, ip } = await open({ before: (c) => c.addInitScript(() => { window.__myTimeMs = 400 }) })
    await ready(ip)
    const said = []
    p.on('request', (r) => { if (/\/api\/insights\/here$/.test(r.url())) said.push(r.postDataJSON()) })
    await p.waitForTimeout(1200)
    ok(!said.length, 'nothing is said until you touch the page', said)
    await p.bringToFront()
    await ip.locator('.fd-none').click()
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
