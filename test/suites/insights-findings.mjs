// Insights' findings (server/findings.js, src/components/insights/Findings.jsx) on whole histories made
// up in test/lib/histories.mjs, in the browser named by BRIDGE_TEST_BROWSER: what each of five people is
// told, and the three tabs as they'd see them, light and dark, on a computer (1440 and 1280 wide) and a
// phone (390 and 320).
//   heavy, many: their findings, each tab's own; the numbers under them, and what isn't there.
//   first, quiet: nothing to tell yet, or this month: a line that says what will show and when, no box,
//     and no praise.
//   mostly: opens on Meetings.
// On a day of its own (BRIDGE_TEST_CLOCK for another), so each month is the same whenever it's run.
// BRIDGE_TEST_PART=heavy (many, first, mostly, quiet) runs one; BRIDGE_TEST_SHOW=1 prints what was found.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { startKit, checks, until, browser, page, shot, phoneFaults, spills, tapPlace, withoutCutOff, noServiceWorker, testClock, asPerson, IS_WIN, ROOT } from '../lib/harness.mjs'
import * as people from '../lib/histories.mjs'

const { ok, done } = checks('insights-findings')
const DAY = 864e5
const clock = testClock(process.env.BRIDGE_TEST_CLOCK || '2026-12-16 15:40')
people.from(+clock.at)
const PART = process.env.BRIDGE_TEST_PART || ''
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const before = async (ctx) => { await clock.install(ctx); await noServiceWorker(ctx) }
// The whole of a tab, however long.
const whole = async (p, name, width) => {
  await p.setViewportSize({ width, height: width < 500 ? 844 : 900 }); await p.waitForTimeout(300)
  const tall = await p.locator('.ip-body').first().evaluate((e) => e.scrollHeight)
  await p.setViewportSize({ width, height: Math.min(9000, tall + 160) }); await p.waitForTimeout(400)
  await shot(p, `${tag}${name}`)
  await p.setViewportSize({ width, height: width < 500 ? 844 : 900 })
}
// The weeks before, kept as they were then: the same code, at those days.
const keepWeeks = ({ home, data }) => {
  for (const back of [58, 31]) {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const m = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'myweeks.js')).href)}); await m.keep(); process.exit(0)`], { env: { ...process.env, HOME: home, USERPROFILE: home, BRIDGE_HOME: data, NODE_OPTIONS: clock.env.NODE_OPTIONS, BRIDGE_TEST_CLOCK_OFFSET: String(clock.offset - back * DAY) }, encoding: 'utf8', timeout: 60000 })
    if (r.status) throw new Error(String(r.stderr).slice(0, 400))
  }
}
const PEOPLE = {
  heavy: { seed: people.heavy, meet: people.heavyMeetings, rule: people.heavyRule, overview: 'clash,helped,told,wall', usage: 'long,room', meetings: 'yours' },
  many: { seed: people.many, meet: people.manyMeetings, rule: people.manyRule, overview: 'asked,helped,overnight', usage: 'start', meetings: 'again,handed,promised' },
  first: { seed: people.first, meet: people.firstMeetings, overview: /^Your first findings come after a week or two of work with agents: what you keep having to tell them/, usage: /^After about 20 conversations, this is where you'll see/, meetings: /^After about 5 meetings with notes, this is where you'll see/ },
  mostly: { seed: people.mostly, meet: people.mostlyMeetings, opens: 'meetings', elsewhere: true, overview: 'again,promised', usage: /^After about 20 conversations/, meetings: 'again,promised' },
  quiet: { seed: (o) => { people.quiet(o); keepWeeks(o) }, overview: /^A quiet month, with nothing you need to look at\. Once your agents are busy again/, usage: /^A quiet month: too little to say anything about your tokens\.$/, meetings: /^After about 5 meetings with notes/ },
}
const TABS = ['overview', 'usage', 'meetings']
for (const [who, x] of Object.entries(PEOPLE)) {
  if (PART && !PART.split(',').includes(who)) continue
  let kept
  const kit = await startKit(`insights-findings-${who}`, {
    window: true, config: { meetings: { insights: true } },
    // (ccusage, which counts the tokens, runs on node, which a kit's PATH doesn't have.)
    env: ({ home, data, bin }) => { kept = { home, data }; x.seed(kept); if (IS_WIN) fs.writeFileSync(path.join(bin, 'node.cmd'), `@"${process.execPath}" %*\r\n`); else fs.symlinkSync(process.execPath, path.join(bin, 'node')); return clock.env },
  })
  try {
    const me = asPerson(kit, { testHeader: true })
    await kit.api('/setup', { name: 'Tester' })
    x.meet?.({ data: kit.data })
    await x.rule?.(me, kept)
    // (Your year fills in from the logs, a while after the rest.)
    await until(async () => (await me('/insights/you')).updating === false, 90000)
    const settled = async (p, tab) => {
      await p.locator('.ip .fds').waitFor({ timeout: 60000 })
      await until(async () => !(await p.locator('.ip :is(.skeleton-rows, [data-looking])').count()) && (await p.locator('.ip .nm').count()) + (await p.locator('.ip .mi[data-none]').count()) > 0, 60000)
      if (tab === 'usage') await until(async () => (await p.locator('.ip .nm-figs').count()) > 0, 20000)
      await p.waitForTimeout(250)
    }
    const told = async (p, tab, name) => {
      const want = x[tab]
      const got = await p.locator('.fd').evaluateAll((all) => all.map((e) => e.dataset.finding))
      if (typeof want === 'string') ok(got.slice().sort().join() === want, `${name}: ${want}`, got)
      else {
        const line = await p.locator('.fd-none[data-quiet] > p').first().innerText().catch(() => null)
        ok(!got.length && want.test(line || ''), `${name}: nothing to tell, and it says what will show`, [got, line])
      }
      ok(!(await p.locator('.ip .in-empty').count()), `${name}: no box in place of what isn't there`)
    }
    for (const mode of ['light', 'dark']) {
      const { p, ctx, errors } = await page(b, kit.url, { window: kit.windowSecret, mode, before })
      await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:insights' } })))
      await p.locator('.ip .fds').waitFor({ timeout: 60000 })
      const at = await p.locator('.ip-body').getAttribute('data-tab')
      ok(at === (x.opens || 'overview'), `${who}, ${mode}: Insights opens on ${x.opens || 'overview'}`, at)
      if (mode === 'light' && process.env.BRIDGE_TEST_SHOW) console.log(JSON.stringify(await p.evaluate(() => fetch('/api/insights/findings').then((r) => r.json()).catch((e) => String(e))), (k, v) => (['bins', 'line', 'nights', 'from', 'marks', 'dots', 'waits'].includes(k) && Array.isArray(v) ? `[${v.length}]` : v), 1))
      for (const tab of TABS) {
        await p.locator(`.ip [data-view="${tab}"]`).click()
        await settled(p, tab)
        const name = `${who}, ${mode}, ${tab}`
        await told(p, tab, name)
        if (mode === 'light') {
          for (const width of [1440, 1280]) { await p.setViewportSize({ width, height: 900 }); await p.waitForTimeout(250); const out = await spills(p, '.ip'); ok(!out.length, `${name}, ${width} wide: nothing cut short or over the edge`, out) }
          await whole(p, `findings-${who}-${tab}-light-1280`, 1280)
          await numbersAre(p, who, tab, name)
          const dates = (await p.locator('.ip .in-range').allInnerTexts()).map((d) => d.replace(/\s/g, ' '))
          ok(dates.every((d) => d === 'Nov 17 – Dec 16') && (dates.length === 1 || !['heavy', 'many'].includes(who)), `${name}: the same 30 days as the other tabs`, dates)
        }
        await whole(p, `findings-${who}-${tab}-${mode}`, 1440)
      }
      ok(!withoutCutOff(errors).length, `${who}, ${mode}: no page errors`, errors)
      await ctx.close()
    }
    // On a phone, the same.
    const { p, ctx, errors } = await page(b, kit.url, { phone: true, window: kit.windowSecret, mode: 'light', before })
    await tapPlace(p, 'insights')
    await p.locator('.ip.phone .fds').waitFor({ timeout: 60000 })
    ok(await p.locator('.ip-body').getAttribute('data-tab') === (x.opens || 'overview'), `${who}, phone: opens on ${x.opens || 'overview'}`)
    for (const tab of TABS) {
      await p.locator(`.ip.phone [data-view="${tab}"]`).tap()
      await settled(p, tab)
      await told(p, tab, `${who}, phone, ${tab}`)
      for (const width of [390, 320]) {
        await p.setViewportSize({ width, height: 844 }); await p.waitForTimeout(300)
        const faults = await phoneFaults(p, '.ip.phone')
        ok(!Object.keys(faults).length, `${who}, phone ${width} wide, ${tab}: nothing too small to tap, cut short or off the screen`, faults)
        // In a chart: a time on one line beside its bar, and the word over a stretch only where it has room.
        const odd = await p.evaluate(() => [
          ...[...document.querySelectorAll('.fx-asks td span')].filter((el) => el.getClientRects().length > 1 || el.offsetHeight > 24).map((el) => el.textContent),
          ...[...document.querySelectorAll('.fx-lanes text.stop')].filter((el) => { const r = el.getBoundingClientRect(); return ![...el.closest('svg').querySelectorAll('.fx-stop')].some((z) => { const q = z.getBoundingClientRect(); return q.left <= r.left && q.right >= r.right }) }).map((el) => el.textContent),
          ...(document.querySelector('.fx-lanes') && !/stopped/.test(document.querySelector('.fx-lanes').textContent) ? ['nothing says stopped'] : []),
        ])
        ok(!odd.length, `${who}, phone ${width} wide, ${tab}: what's written in a chart has room`, odd)
        await whole(p, `findings-${who}-${tab}-phone${width === 320 ? '-320' : ''}`, width)
      }
    }
    await p.emulateMedia({ colorScheme: 'dark' })
    await p.locator(`.ip.phone [data-view="${x.opens || 'overview'}"]`).tap()
    await settled(p, 'overview')
    ok(!withoutCutOff(errors).length, `${who}, phone: no page errors`, errors)
    await ctx.close()
  } finally { await kit.stop?.() }
}

// What's under the findings, and what isn't any more.
async function numbersAre(p, who, tab, name) {
  const figs = await p.locator('.nm-figs > div').evaluateAll((all) => all.map((e) => e.dataset.stat))
  const parts = await p.locator('.ip [data-section]').evaluateAll((all) => all.map((e) => e.dataset.section))
  if (tab === 'usage') {
    ok(!figs.includes('busiest') && !figs.includes('day') && figs.includes('tokens') && figs.includes('cost'), `${name}: tokens and cost, not the busiest day or a day on average`, figs)
    if (who === 'many') {
      const names = await p.locator('[data-section="projects"] .in-name-text b').allInnerTexts()
      ok(names.length >= 5 && !names.includes('Codex') && names.includes('web-store'), `${name}: each project by its folder, Codex's work with it`, names)
    }
  }
  if (tab !== 'meetings') {
    const map = await p.locator('[data-section="year"] .us-hm').evaluateAll((all) => ({ from: all[0]?.dataset.day, cols: new Set(all.map((e) => e.getAttribute('x'))).size, first: all.find((e) => !e.classList.contains('l0'))?.dataset.day }))
    if (parts.includes('year')) ok(map.cols >= 12 && map.cols <= 53 && (map.cols === 12 || map.from?.slice(0, 7) >= new Date(Date.parse(`${map.first?.slice(0, 7)}-01T12:00`) - 7 * DAY).toLocaleDateString('en-CA').slice(0, 7)), `${name}: Your Year begins with the first month there's anything in, twelve weeks at least`, map)
  }
  if (tab === 'meetings' && who === 'heavy') {
    ok(figs.join() === 'meetings,time' && !parts.some((x) => ['weeks', 'people', 'series', 'when', 'more'].includes(x)), `${name}: under five meetings, how many and how long`, [figs, parts])
    const h = await p.locator('.fd h3').first().evaluate((e) => ({ size: parseFloat(getComputedStyle(e).fontSize), lead: !!e.closest('.lead') }))
    ok(!h.lead && h.size <= 20, `${name}: a reminder isn't set as large as a finding`, h)
  }
  if (tab === 'meetings' && who === 'many') {
    const all = await p.locator('[data-section="people"]').evaluate((e) => ({ rows: e.querySelectorAll('.in-rows li').length, link: e.querySelector('.mi-all')?.innerText || null }))
    const n = await p.locator('[data-stat="people"] dd').innerText()
    ok(Number(n) > all.rows ? all.link === `All ${n} people` : all.link === null, `${name}: All people is a link only when there are more than it shows`, [all, n])
    const hit = await p.locator('[data-section="weeks"] .in-chart').evaluate((e) => {
      const box = (x) => x.getBoundingClientRect()
      const avg = e.querySelector('.in-line.avg'), key = e.querySelector('[data-average]')
      const labels = [...e.querySelectorAll('.in-line:not(.avg) i')].map(box)
      const a = avg && box(avg), k = key && box(key), plot = box(e.querySelector('.in-plot'))
      return { avg: !!avg, key: key?.innerText, struck: !!a && labels.some((l) => a.right > l.left && a.top > l.top - 1 && a.top < l.bottom), over: !!k && k.bottom > plot.top - 2 }
    })
    ok(hit.avg && /^average /.test(hit.key || '') && !hit.struck && !hit.over, `${name}: Week by Week's average is named over the chart, and its line goes through no number`, hit)
  }
}
await b.close()
done()
