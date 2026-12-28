// Insights › Overview's report (server/report.js, src/components/insights/Report.jsx), on histories made up
// in test/lib/histories.mjs, in the browser named by BRIDGE_TEST_BROWSER.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, browser, page, shot, noServiceWorker, testClock, asPerson, withoutCutOff } from '../lib/harness.mjs'
import * as people from '../lib/histories.mjs'

const { ok, done } = checks('insights-report')
let heavyTalks
const clock = testClock(process.env.BRIDGE_TEST_CLOCK || '2026-12-16 15:40')
people.from(+clock.at)
const LOOK = process.env.BRIDGE_TEST_DUMP
const kitFor = async (who, seed, meet, rule) => {
  let kept, talks
  const kit = await startKit(`insights-report-${who}`, { window: true, config: { meetings: { insights: true } }, env: ({ home, data, bin }) => { kept = { home, data }; talks = seed(kept); fs.symlinkSync(process.execPath, path.join(bin, 'node')); return clock.env } })
  const me = asPerson(kit, { testHeader: true })
  await kit.api('/setup', { name: 'Tester' })
  meet?.({ data: kit.data })
  await rule?.(me, kept)
  await until(async () => (await me('/insights/you')).updating === false, 90000)
  await until(async () => { const f = await me('/insights/findings'); return f.list && !f.updating }, 90000)
  if (who === 'heavy') heavyTalks = talks
  return { kit, me, talks }
}
if (LOOK) {
  for (const [who, a] of Object.entries({ heavy: [people.heavy, people.heavyMeetings, people.heavyRule], first: [people.first, people.firstMeetings] })) {
    const { kit, me, talks } = await kitFor(who, ...a)
    fs.writeFileSync(path.join(LOOK, `${who}.json`), JSON.stringify({ talks, findings: await me('/insights/findings'), you: await me('/insights/you') }, null, 1))
    await kit.stop?.()
  }
  ok(true, 'written')
}
// Pictures of a whole tab, however long.
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
// (No agent is signed in here: who could write one, and for how much, is stood in.)
const plan = { by: 'Claude Haiku 4.5', tokens: 104000 }
const before = async (ctx) => {
  await clock.install(ctx); await noServiceWorker(ctx)
  await ctx.route(/\/api\/insights\/report$/, async (r) => { const res = await r.fetch(); const j = await res.json(); await r.fulfill({ response: res, json: { ...j, plan: { ...plan, tokens: plan.tokens } } }) })
}
const whole = async (p, name, width) => {
  await p.setViewportSize({ width, height: width < 500 ? 844 : 900 }); await p.waitForTimeout(350)
  const tall = await p.locator('.ip-body').first().evaluate((e) => e.scrollHeight)
  await p.setViewportSize({ width, height: Math.min(9000, tall + 170) }); await p.waitForTimeout(450)
  await shot(p, `${tag}report-${name}`)
  await p.setViewportSize({ width, height: width < 500 ? 844 : 900 })
}
const settled = async (p, tab) => {
  await p.locator(tab === 'overview' ? '.ip .rp' : tab === 'usage' ? '.ip .us-heat' : '.ip :is(.fds, .in-empty)').first().waitFor({ timeout: 60000 })
  await until(async () => !(await p.locator('.ip :is(.skeleton-rows, [data-looking])').count()), 60000)
  await p.waitForTimeout(400)
}
const openAt = async (kit, { phone = false, mode = 'light', theme = 'bridge' } = {}) => {
  const w = await page(b, kit.url, { window: kit.windowSecret, phone, mode, theme, before })
  await w.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:insights' } })))
  await w.p.locator('.ip-body[data-tab]').waitFor({ timeout: 60000 })
  return { ...w, tab: async (tab) => { await w.p.locator(`.ip [data-view="${tab}"]`).click(); await settled(w.p, tab) } }
}
const look = async (kit, name, { tabs = ['overview'], phones = tabs, ...o } = {}) => {
  for (const phone of [false, true]) {
    const list = phone ? phones : tabs
    if (!list.length) continue
    const w = await openAt(kit, { phone, ...o })
    for (const tab of list) { await w.tab(tab); await whole(w.p, `${name}-${tab}${phone ? '-phone' : ''}`, phone ? 390 : 1440) }
    ok(!withoutCutOff(w.errors).length, `${name}${phone ? ', phone' : ''}: no page errors`, w.errors)
    await w.ctx.close()
  }
}
{
  const { kit, me } = await kitFor('heavy', people.heavy, people.heavyMeetings, people.heavyRule)
  await look(kit, 'heavy-rules', { tabs: ['overview', 'usage'] })
  const found = await me('/insights/findings')
  fs.writeFileSync(path.join(kit.data, 'insights', 'story.json'), JSON.stringify(people.heavyReport({ found, talks: heavyTalks, at: +clock.at })))
  await look(kit, 'heavy-written')
  await look(kit, 'forest', { theme: 'forest', tabs: ['overview', 'usage'], phones: ['overview'] })
  await look(kit, 'berry-dark', { theme: 'berry', mode: 'dark', tabs: ['overview', 'usage'], phones: [] })
  await kit.stop?.()
}
{
  const { kit } = await kitFor('many', people.many, people.manyMeetings, people.manyRule)
  await look(kit, 'many', { tabs: ['overview'], phones: [] })
  await look(kit, 'forest-many', { theme: 'forest', tabs: ['meetings', 'usage'], phones: [] })
  await kit.stop?.()
}
{
  plan.tokens = 9000
  const { kit } = await kitFor('first', people.first, people.firstMeetings)
  await look(kit, 'light', { tabs: ['overview', 'usage'] })
  await kit.stop?.()
}
await b.close()
done()
