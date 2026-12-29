// Insights' findings (server/findings.js, src/components/insights/report.js, Findings.jsx) on whole
// histories made up in test/lib/histories.mjs, in the browser named by BRIDGE_TEST_BROWSER: what each of
// five people is told before any report is written, and the three tabs as they'd see them, light and dark,
// on a computer (1440 and 1280 wide) and a phone (390 and 320).
//   heavy, many: their findings, each in the parts of Overview's report it belongs to, and on Meetings; the
//     numbers under them, and what isn't there. Usage has none: it's the page of usage-page.mjs.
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
  heavy: { seed: people.heavy, meet: people.heavyMeetings, rule: people.heavyRule, overview: { wrong: 'room,clash,long,told', rules: 'told', tries: 'room,long', prompts: 'clash,wall', well: 1, meets: 'yours' }, meetings: 'yours' },
  many: { seed: people.many, meet: people.manyMeetings, rule: people.manyRule, overview: { wrong: 'start,asked,helped', rules: 'asked,helped', tries: 'overnight', prompts: 'start', well: 1, meets: 'again,handed,promised' }, meetings: 'again,handed,promised' },
  first: { seed: people.first, meet: people.firstMeetings, overview: /^Your first findings come after a week or two of work with agents: what you keep having to tell them/, meetings: /^After about 5 meetings with notes, this is where you'll see/ },
  mostly: { seed: people.mostly, meet: people.mostlyMeetings, opens: 'meetings', overview: { wrong: '', rules: '', tries: '', prompts: '', well: 0, meets: 'again,promised' }, meetings: 'again,promised' },
  quiet: { seed: (o) => { people.quiet(o); keepWeeks(o) }, overview: /^A quiet month, with nothing you need to look at\. Once your agents are busy again/, meetings: /^After about 5 meetings with notes/ },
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
      await p.locator(`.ip ${{ overview: '.rp', meetings: '.fds', usage: '.ustats' }[tab]}`).waitFor({ timeout: 60000 })
      await until(async () => !(await p.locator('.ip :is(.skeleton-rows, [data-looking])').count()) && (await p.locator('.ip :is(.nm, .mi[data-none], .us-heat)').count()) > 0, 60000)
      await p.waitForTimeout(250)
    }
    const told = async (p, tab, name) => {
      const want = x[tab]
      const ids = (sel, k) => p.locator(sel).evaluateAll((all, a) => all.map((e) => e.dataset[a]), k)
      if (tab === 'usage') ok(!(await p.locator('.ip :is(.fds, .fd, .rp)').count()), `${name}: no findings here: it's the numbers`)
      else if (want instanceof RegExp) {
        const line = await p.locator(tab === 'overview' ? '.rp-later' : '.fd-none[data-quiet] > p').first().innerText().catch(() => null)
        ok(!(await p.locator('.ip :is(.fd, [data-wrong], [data-rule], [data-try], [data-prompt], .rp-glance)').count()) && want.test(line || ''), `${name}: nothing to tell, and it says what will show`, line)
      } else if (tab === 'overview') {
        const got = { wrong: (await ids('.rp [data-wrong]', 'wrong')).join(), rules: (await ids('.rp [data-rule]', 'rule')).join(), tries: (await ids('.rp [data-try]', 'try')).join(), prompts: (await ids('.rp [data-prompt]', 'prompt')).join(), well: await p.locator('.rp-well > li').count(), meets: (await ids('.rp [data-section="meets"] .fd', 'finding')).sort().join() }
        ok(JSON.stringify(got) === JSON.stringify(want), `${name}: each finding in the parts it belongs to`, got)
        // Said in full once: no title or sentence of a part is on the page a second time.
        const twice = await p.evaluate(() => { const seen = {}; for (const e of document.querySelectorAll('.rp :is(h3, article p, li p)')) { const x = e.innerText.trim(); if (x.length > 30) seen[x] = (seen[x] || 0) + 1 } return Object.entries(seen).filter(([, n]) => n > 1).map(([x]) => x) })
        ok(!twice.length, `${name}: nothing is said in full twice`, twice)
      } else {
        const got = await ids('.fd', 'finding')
        ok(got.slice().sort().join() === want, `${name}: ${want}`, got)
      }
      ok(!(await p.locator('.ip .in-empty').count()), `${name}: no box in place of what isn't there`)
    }
    for (const mode of ['light', 'dark']) {
      const { p, ctx, errors } = await page(b, kit.url, { window: kit.windowSecret, mode, before })
      await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:insights' } })))
      await p.locator('.ip :is(.rp, .fds)').first().waitFor({ timeout: 60000 })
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
          if (tab !== 'usage') ok(dates.every((d) => d === 'Nov 17 – Dec 16') && (dates.length === 1 || !['heavy', 'many'].includes(who)), `${name}: the last 30 days, the same as the other tab's`, dates)
        }
        await whole(p, `findings-${who}-${tab}-${mode}`, 1440)
      }
      ok(!withoutCutOff(errors).length, `${who}, ${mode}: no page errors`, errors)
      await ctx.close()
    }
    // On a phone, the same.
    const { p, ctx, errors } = await page(b, kit.url, { phone: true, window: kit.windowSecret, mode: 'light', before })
    await tapPlace(p, 'insights')
    await p.locator('.ip.phone :is(.rp, .fds)').first().waitFor({ timeout: 60000 })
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
          ...[...document.querySelectorAll('.evi-asks td span')].filter((el) => el.getClientRects().length > 1 || el.offsetHeight > 24).map((el) => el.textContent),
          ...[...document.querySelectorAll('.evi-lanes text.stop')].filter((el) => { const r = el.getBoundingClientRect(); return ![...el.closest('svg').querySelectorAll('.evi-stop')].some((z) => { const q = z.getBoundingClientRect(); return q.left <= r.left && q.right >= r.right }) }).map((el) => el.textContent),
          ...(document.querySelector('.evi-lanes') && !/stopped/.test(document.querySelector('.evi-lanes').textContent) ? ['nothing says stopped'] : []),
        ])
        ok(!odd.length, `${who}, phone ${width} wide, ${tab}: what's written in a chart has room`, odd)
        await whole(p, `findings-${who}-${tab}-phone${width === 320 ? '-320' : ''}`, width)
      }
    }
    await p.emulateMedia({ colorScheme: 'dark' })
    await p.locator(`.ip.phone [data-view="${x.opens || 'overview'}"]`).tap()
    await settled(p, x.opens || 'overview')
    ok(!withoutCutOff(errors).length, `${who}, phone: no page errors`, errors)
    await ctx.close()
  } finally { await kit.stop?.() }
}

// What's under the findings, and what isn't any more.
async function numbersAre(p, who, tab, name) {
  const figs = await p.locator('.nm-figs > div').evaluateAll((all) => all.map((e) => e.dataset.stat))
  const parts = await p.locator('.ip [data-section]').evaluateAll((all) => all.map((e) => e.dataset.section))
  if (tab === 'usage' && who === 'many') {
    const names = await p.locator('[data-section="projects"] .us-row-name').allInnerTexts()
    ok(names.length >= 5 && !names.includes('Codex') && names.includes('web-store'), `${name}: each project by its folder, Codex's work with it`, names)
  }
  if (tab !== 'meetings' && parts.includes('year')) {
    const map = await p.locator('[data-section="year"] svg').first().evaluate((e) => { const all = [...e.querySelectorAll('.us-hm')], r = e.getBoundingClientRect(), box = e.closest('[data-section]').getBoundingClientRect(); return { days: all.length, cols: new Set(all.map((x) => x.getAttribute('x'))).size, wide: r.width / box.width } })
    ok(map.days >= 364 && map.cols >= 52 && map.wide > 0.9, `${name}: a whole year of squares across the page, however little there is`, map)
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
