// Insights' findings (server/findings.js, src/components/insights/Findings.jsx) on whole histories made
// up in test/lib/histories.mjs, in the browser named by BRIDGE_TEST_BROWSER: what each person is told, and
// the three tabs as they'd see them. BRIDGE_TEST_PART=heavy or many runs one.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, browser, page, shot, phoneFaults, tapPlace, withoutCutOff, noServiceWorker, IS_WIN } from '../lib/harness.mjs'
import { heavy, heavyMeetings, many, manyMeetings } from '../lib/histories.mjs'

const { ok, done } = checks('insights-findings')
const PART = process.env.BRIDGE_TEST_PART || ''
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
// A whole tab, however long.
const whole = async (p, name, width = 1440) => {
  await p.setViewportSize({ width, height: width < 500 ? 844 : 900 }); await p.waitForTimeout(300)
  const tall = await p.locator('.ip-body').first().evaluate((e) => e.scrollHeight)
  await p.setViewportSize({ width, height: Math.min(9000, tall + 160) }); await p.waitForTimeout(400)
  await shot(p, `${tag}${name}`)
  await p.setViewportSize({ width, height: 900 })
}
const PEOPLE = {
  heavy: { seed: heavy, meet: heavyMeetings, work: 'clash,told,wall,helped', usage: 'room,long', meetings: 'yours' },
  many: { seed: many, meet: manyMeetings, work: 'asked,overnight', usage: 'start', meetings: 'again,handed,promised' },
}
for (const [who, x] of Object.entries(PEOPLE)) {
  if (PART && !PART.split(',').includes(who)) continue
  const kit = await startKit(`insights-findings-${who}`, {
    window: true, config: { meetings: { insights: true } },
    // (ccusage, which counts the tokens, runs on node, which a kit's PATH doesn't have.)
    env: ({ home, data, bin }) => { x.seed({ home, data }); if (IS_WIN) fs.writeFileSync(path.join(bin, 'node.cmd'), `@"${process.execPath}" %*\r\n`); else fs.symlinkSync(process.execPath, path.join(bin, 'node')); return {} },
  })
  try {
    await kit.api('/setup', { name: 'Tester' })
    x.meet({ data: kit.data })
    // (Your year fills in from the logs, a while after the rest.)
    await until(async () => (await kit.api('/insights/you')).updating === false, 60000)
    const open = async (o = {}) => { const g = await page(b, `${kit.url}/?insights=overview`, { window: kit.windowSecret, before: noServiceWorker, ...o }); await g.p.locator('.ip .fds').waitFor({ timeout: 60000 }); return g }
    for (const mode of ['light', 'dark']) {
      const { p, ctx, errors } = await open({ mode })
      const found = await p.evaluate(() => fetch('/api/insights/findings').then((r) => r.json()).catch(() => null))
      if (mode === 'light' && process.env.BRIDGE_TEST_SHOW) console.log(JSON.stringify(found, (k, v) => (['bins', 'line', 'nights', 'from', 'marks', 'dots', 'waits'].includes(k) && Array.isArray(v) ? `[${v.length}]` : v), 1))
      for (const tab of ['overview', 'usage', 'meetings']) {
        await p.locator(`[data-view="${tab}"]`).click()
        await p.locator('.ip .fds').waitFor({ timeout: 60000 })
        await until(() => p.locator('.ip .nm').isVisible(), 60000)
        await until(async () => !(await p.locator('.ip .skeleton-rows').count()), 20000)
        const want = x[tab === 'overview' ? 'work' : tab]
        const got = await p.locator('.fd').evaluateAll((all) => all.map((e) => e.dataset.finding))
        ok(got.slice().sort().join() === want.split(',').sort().join(), `${who}, ${mode}, ${tab}: ${want}`, got)
        await whole(p, `findings-${who}-${tab}-${mode}`)
      }
      ok(!withoutCutOff(errors).length, `${who}, ${mode}: no page errors`, errors)
      await ctx.close()
    }
    // What the buttons do: a rule saved where it says, and gone from the page; a new agent with its first
    // message written.
    if (who === 'heavy') {
      const { p, ctx } = await open({ mode: 'light' })
      await p.locator('[data-finding="clash"] .btn').first().click()
      const box = p.locator('.start-box textarea')
      await box.waitFor({ timeout: 10000 })
      ok(/^Split server\/index\.js into smaller files/.test(await box.inputValue()), 'Ask an Agent to Split It: New Agent, its message written', await box.inputValue())
      await p.keyboard.press('Escape')
      await p.locator('.start-box textarea').waitFor({ state: 'detached', timeout: 10000 })
      await p.locator('[data-finding="told"] .btn').first().click()
      await shot(p, `${tag}findings-heavy-rule`)
      await p.locator('.fd-rule .btn.primary').click()
      const kept = p.locator('.fds [data-kept]')
      await kept.waitFor({ timeout: 10000 }).catch(() => {})
      ok(/Saved as a rule in harbor: .Run the tests before you commit/.test(await kept.innerText().catch(async () => p.locator('[data-finding="told"]').innerText())) && !(await p.locator('[data-finding="told"]').count()), 'Save as a Rule: kept in the project\'s memory, and not told again', await p.locator('.fds').innerText().then((x) => x.slice(0, 300)))
      await ctx.close()
    }
    // On a phone, the same.
    const { p, ctx, errors } = await page(b, kit.url, { phone: true, window: kit.windowSecret, mode: 'light', before: noServiceWorker })
    await p.setViewportSize({ width: 390, height: 844 })
    await tapPlace(p, 'insights')
    await p.locator('.ip.phone .fds').waitFor({ timeout: 60000 })
    for (const tab of ['overview', 'usage', 'meetings']) {
      await p.locator(`.ip.phone [data-view="${tab}"]`).tap()
      await p.locator('.ip.phone .nm').waitFor({ timeout: 60000 })
      await until(async () => !(await p.locator('.ip .skeleton-rows').count()), 20000)
      await p.waitForTimeout(300)
      const faults = await phoneFaults(p, '.ip.phone')
      ok(!Object.keys(faults).length, `${who}, phone, ${tab}: nothing too small to tap, cut short or off the screen`, faults)
      await whole(p, `findings-${who}-${tab}-phone`, 390)
    }
    ok(!withoutCutOff(errors).length, `${who}, phone: no page errors`, errors)
    await ctx.close()
  } finally { await kit.stop?.() }
}
await b.close()
done()
