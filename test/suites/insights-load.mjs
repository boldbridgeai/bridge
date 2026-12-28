// Insights with a year of logs and twenty agents at work, in the browser named by BRIDGE_TEST_BROWSER,
// alone as it measures (BRIDGE_LOAD_SECONDS each, 20 to start with). Opened just after Bridge AI starts,
// it shows what was found last at once, while the logs are read again behind it; with twenty agents
// writing their logs and it open on each tab, looking again for what's worth telling, the server stays
// under perf-load's 30% of a core; and while the logs are read again whole, it still answers.
// Made-up months (lib/histories.mjs year) on a day of their own (BRIDGE_TEST_CLOCK for another).
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, noServiceWorker, testClock, asPerson, TEST } from '../lib/harness.mjs'
import * as people from '../lib/histories.mjs'

const { ok, done } = checks('insights-load')
const T = Number(process.env.BRIDGE_LOAD_SECONDS) || 20
const clock = testClock(process.env.BRIDGE_TEST_CLOCK || '2026-12-16 15:40')
people.from(+clock.at)
const { b, which } = await browser()
const before = async (ctx) => { await clock.install(ctx); await noServiceWorker(ctx) }
let home
const kit = await startKit('insights-load', {
  window: true, config: { meetings: { insights: true }, aiConsent: { anthropic: { name: 'Anthropic', at: new Date().toISOString(), device: 'Phone', via: 'Claude Code' } } },
  env: (k) => { home = k.home; people.year(k); return clock.env },
})
const size = (d) => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith('.jsonl')).map((e) => fs.statSync(path.join(e.parentPath, e.name)).size)
const loadIs = (o) => fs.writeFileSync(path.join(kit.home, 'load.json'), JSON.stringify({ mb: 3.5, ...o }))
try {
  const logs = [...size(path.join(home, '.claude')), ...size(path.join(home, '.codex'))]
  console.log(`  ${logs.length} conversations over a year, ${Math.round(logs.reduce((a, x) => a + x, 0) / 1e6)} MB`)
  ok(logs.length > 800, 'a year of logs')
  kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'load.cjs'), 'utf8'))
  fs.copyFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), path.join(kit.bin, 'claude-stand-in.cjs'))
  const me = asPerson(kit, { testHeader: true })
  await kit.api('/setup', { name: 'Tester' })
  people.manyMeetings({ data: kit.data })
  await until(async () => (await me('/insights/you')).updating === false, 240000, 1000)
  const first = await until(async () => { const x = await me('/insights/findings'); return x.list?.length && !x.updating && x }, 120000, 500)
  ok(first?.list?.length >= 3, 'there is something to tell', first?.list?.map((f) => f.id))

  // How long until the first of them is on the page, from the press that opens it.
  const open = async () => {
    const w = await page(b, kit.url, { window: kit.windowSecret, before })
    await w.p.locator('.rail, .phone').first().waitFor({ timeout: 30000 })
    const t0 = performance.now()
    await w.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:insights' } })))
    await w.p.locator('.ip .rp-wrong').first().waitFor({ timeout: 30000 })
    return { ...w, ms: Math.round(performance.now() - t0) }
  }
  await kit.restart()
  const w0 = await open()
  console.log(`  what was found last, on the page: ${w0.ms} ms just after starting`)
  ok(w0.ms < 2500, `just after Bridge AI starts, with a year of logs: what was found last in ${w0.ms} ms (limit 2,500)`)
  await w0.ctx.close()

  loadIs({ stream: 0 })
  await kit.api('/agents/catalog')
  for (let i = 0; i < 20; i++) {
    const d = path.join(kit.home, 'code', `p${i}`)
    fs.mkdirSync(d, { recursive: true })
    await kit.api('/agents/launch', { kind: 'claude', cwd: d, label: `Project ${i}`, newSpace: i % 2 ? 'Side' : 'Work', prompt: 'load' })
  }
  await until(async () => (await kit.api('/fleet')).agents.filter((a) => a.sessionId).length >= 20, 90000)
  await sleep(10000) // (the server's first look at their logs)
  const measure = async (name, during) => {
    await kit.api('/perf?reset=1')
    const t0 = Date.now()
    await during?.()
    await sleep(Math.max(0, T * 1000 - (Date.now() - t0)))
    const r = await kit.api('/perf')
    const out = { server: r.cpu, loop: r.loop.max, top: r.requests.slice(0, 5).map((x) => `${x.route} ${x.n}× ${x.avg} ms`) }
    console.log(`  ${name.padEnd(52)} server ${String(out.server).padStart(5)}%  longest wait ${String(out.loop).padStart(5)} ms  ${out.top.slice(0, 3).join(', ')}`)
    return out
  }
  loadIs({ stream: 20 })
  await until(async () => (await kit.api('/fleet')).counts?.working >= 20, 60000)
  await sleep(4000)
  const without = await measure('20 at work, no window')
  const w = await open()
  console.log(`  and ${w.ms} ms with twenty at work`)
  ok(w.ms < 2500, `with twenty agents at work: what was found last in ${w.ms} ms (limit 2,500)`)
  await sleep(4000)
  for (const tab of ['overview', 'usage', 'meetings']) {
    await w.p.locator(`.ip [data-view="${tab}"]`).click()
    await sleep(3000)
    const x = await measure(`20 at work, Insights open on ${tab}, looked for again`, () => me('/insights/findings/again', {}))
    ok(x.server < 30, `twenty at work, Insights on ${tab}, and what's worth telling worked out again: under 30% of a core (${x.server}%; ${without.server}% with no window)`, x)
  }
  // The logs read again, as every ten minutes while it's open: those that changed, and no others.
  const again = await measure('20 at work, the logs read again', () => kit.api('/insights?refresh=1'))
  ok(again.server < 30, `and with the logs read again: under 30% of a core (${again.server}%)`, again)
  ok(again.loop < 400, `and nothing else waits long for it (${again.loop} ms at most; limit 400)`, again)
  ok((await w.p.locator('.ip :is(.rp, .fds)').count()) > 0 && !w.errors.length, 'with nothing wrong on the page', w.errors)
  loadIs({ stream: 0 })
  await w.ctx.close()
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
