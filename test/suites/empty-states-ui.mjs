// What an empty place says (layout.jsx NextStep), in the browser named by BRIDGE_TEST_BROWSER: on a
// Bridge AI with nothing in it yet, each place says what goes there and has the button that starts
// it, on a computer and a phone, in a light and a dark theme. Home's Needs You (Start an agent);
// Everything (Start an agent, Open Tools), not said to be empty while only half of what it shows has
// come back; the Needs You inbox; the Agent Map (Start an agent; a search that finds nothing, with
// Show all agents); Issues with no GitHub repositories (Start an agent); Meetings' To-dos (Show
// meetings, which goes to the list) and Memory (Add a name, which opens the form); Tools' search
// that finds nothing (Clear search, Ask Chief of Staff); Studio's Pages with none (New Page, which
// opens New's form); and the phone's Agents filtered to a state no agent is in (Show all).
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, shot, noServiceWorker, TEST, listening } from '../lib/harness.mjs'

const { ok, done } = checks('empty-states-ui')

const kit = await startKit('empty-states-ui', { config: { home: { on: true }, features: { tools: true } } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const text = (l) => l.innerText({ timeout: 2000 }).catch(() => '')
const pages = []

try {
  await kit.api('/setup', { name: 'Tester' })
  // GitHub's CLI, signed in, stood in for (nothing reaches GitHub), and Spotlight finding nothing.
  kit.program('gh', fs.readFileSync(path.join(TEST, 'stand-ins', 'gh.cjs'), 'utf8'))
  kit.program('mdfind', '')

  for (const [mode, theme] of [['light', 'sky'], ['dark', 'midnight']]) {
    for (const phone of [false, true]) {
      const look = `${tag}${phone ? 'phone' : 'desktop'}-${mode}`
      const at = async (view, ready, o = {}) => {
        const pg = await page(b, `${kit.url}/${view ? `?agent=${view}` : ''}`, { mode, theme, phone, ...o })
        pages.push(pg)
        const seen = await pg.p.locator(ready).first().waitFor({ timeout: 20000 }).then(() => true, () => false)
        return { ...pg, seen }
      }
      const checked = mode === 'light' // each check once a page width; the dark pages are pictures

      await part(`${look} Home`, async () => {
        const { p, seen } = await at('', '.hm-empty')
        if (checked) ok(seen && /Nothing waits on you/.test(await text(p.locator('.hm-empty'))) && (await p.locator('.hm-empty .next-acts button', { hasText: 'Start an agent' }).count()) === 1, `${look}: Home's Needs You with nothing in it says so, with Start an agent`)
        await shot(p, `empty-states-${look}-home`)
      })

      await part(`${look} Everything`, async () => {
        // The agent map answering late: until it has, Everything says it's loading, not that it's empty.
        // (No service worker: in WebKit, what a page asks once the app's own has it isn't routed, and
        // the map came at once.)
        const late = await at('view:everything', '.ey', { before: async (ctx) => { await noServiceWorker(ctx); await ctx.route(/\/api\/agent-map/, async (r) => { await sleep(2500); await r.continue().catch(() => {}) }) } })
        await sleep(800)
        if (checked) ok(!(await late.p.locator('.ey-empty').count()) && (await late.p.locator('.ey .skeleton-rows').count()) === 1, `${look}: Everything, with half its answers back, is loading rather than empty`)
        ok(!!(await until(async () => /Nothing running or waiting on you yet/.test(await text(late.p.locator('.ey-empty'))), 15000)), `${look}: Everything with nothing anywhere says so once both have answered`)
        if (checked) ok((await late.p.locator('.ey-empty .next-acts button').allInnerTexts()).map((s) => s.trim()).join(' | ') === 'Start an agent | Open Tools', `${look}: with Start an agent and Open Tools`, await late.p.locator('.ey-empty .next-acts button').allInnerTexts())
        await shot(late.p, `empty-states-${look}-everything`)
      })

      if (!phone) {
        await part(`${look} Needs You inbox`, async () => {
          const { p } = await at('', '.hm')
          await listening(p, 'bridge-needs-you')
          await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-needs-you', { detail: {} })))
          const seen = await p.locator('.ny-empty').waitFor({ timeout: 10000 }).then(() => true, () => false)
          if (checked) ok(seen && /Nothing needs you right now/.test(await text(p.locator('.ny-empty'))) && (await p.locator('.ny-empty .next-acts button', { hasText: 'Start an agent' }).count()) === 1, `${look}: the Needs You inbox with nothing in it says so, with Start an agent`)
          await shot(p, `empty-states-${look}-inbox`)
        })
      }

      await part(`${look} Agent Map`, async () => {
        const { p, seen } = await at('view:map', '.am-empty')
        if (checked) ok(seen && /No agents running yet/.test(await text(p.locator('.am-empty'))) && (await p.locator('.am-empty .next-acts button', { hasText: 'Start an agent' }).count()) === 1, `${look}: the Agent Map with no agents says so, with Start an agent`)
        await shot(p, `empty-states-${look}-map`)
        await p.locator('.am-search').fill('billing')
        const found = await until(async () => /No agents match your search/.test(await text(p.locator('.am-empty'))), 5000, 100)
        if (checked) ok(!!found, `${look}: a search that finds no agent says so`)
        await shot(p, `empty-states-${look}-map-search`)
        await p.locator('.am-empty .next-acts button', { hasText: 'Show all agents' }).click()
        if (checked) ok((await p.locator('.am-search').inputValue()) === '' && !!(await until(async () => /No agents running yet/.test(await text(p.locator('.am-empty'))), 5000, 100)), `${look}: Show all agents clears the search`)
      })

      await part(`${look} Issues`, async () => {
        const { p, seen } = await at('view:issues', '.is-empty')
        if (checked) ok(seen && /No GitHub repositories yet/.test(await text(p.locator('.is-empty'))) && (await p.locator('.is-empty .next-acts button', { hasText: 'Start an agent' }).count()) === 1, `${look}: Issues with no GitHub repositories says so, with Start an agent`)
        await shot(p, `empty-states-${look}-issues`)
      })

      await part(`${look} Meetings`, async () => {
        const { p } = await at('view:meetings', '.mt-view')
        const tab = (v) => p.locator(`.mt-view .pane-head .seg button[data-view="${v}"]`)
        await tab('todos').click()
        const seen = await p.locator('.td-empty').waitFor({ timeout: 10000 }).then(() => true, () => false)
        if (checked) ok(seen && /Nothing of yours is open/.test(await text(p.locator('.td-empty'))), `${look}: To-dos with nothing open says so`)
        await shot(p, `empty-states-${look}-todos`)
        await p.locator('.td-empty .next-acts button', { hasText: 'Show meetings' }).click()
        if (checked) ok(!!(await until(async () => (await tab('list').getAttribute('aria-selected')) === 'true', 5000, 100)), `${look}: Show meetings goes to the list`)
        await tab('memory').click()
        const mem = await p.locator('.mm-empty').waitFor({ timeout: 10000 }).then(() => true, () => false)
        if (checked) ok(mem && /Nothing in memory yet/.test(await text(p.locator('.mm-empty'))), `${look}: Memory with nothing in it says so`)
        await sleep(400)
        await shot(p, `empty-states-${look}-memory`)
        await p.locator('.mm-empty .next-acts button', { hasText: 'Add a name' }).click()
        if (checked) ok((await p.locator('.mm-add-btn').getAttribute('aria-expanded')) === 'true' && !(await p.locator('.mm-empty .next-acts button').count()), `${look}: Add a name opens the form to add one`)
      })

      await part(`${look} Tools`, async () => {
        const { p, seen } = await at('view:tools', '.tl-page input')
        await p.locator('.tl-page input').first().fill('zzqx')
        const none = await until(async () => /Nothing matches “zzqx”/.test(await text(p.locator('.tl-none-wrap'))), 5000, 100)
        if (checked) ok(seen && !!none && (await p.locator('.tl-none-wrap .next-acts button').allInnerTexts()).map((s) => s.trim()).join(' | ') === 'Clear search | Ask Chief of Staff', `${look}: a search in Tools that finds nothing says so, with Clear search and Ask Chief of Staff`, await p.locator('.tl-none-wrap .next-acts button').allInnerTexts())
        await shot(p, `empty-states-${look}-tools`)
        await p.locator('.tl-none-wrap .next-acts button', { hasText: 'Clear search' }).click()
        if (checked) ok((await p.locator('.tl-page input').first().inputValue()) === '' && !(await p.locator('.tl-none-wrap').count()), `${look}: Clear search shows every tool again`)
      })

      await part(`${look} Studio`, async () => {
        const { p, seen } = await at('view:studio', '.sd-home')
        if (phone) await p.locator('.fx-bar button[aria-label="All locations"]').click({ timeout: 10000 })
        await p.locator('.fx-side-row[data-shelf="kind:page"]').click({ timeout: 10000 })
        const none = await until(async () => /No pages found/.test(await text(p.locator('.sd-files-none'))), 10000, 100)
        if (checked) ok(seen && !!none && (await p.locator('.sd-files-none .next-acts button', { hasText: 'New Page' }).count()) === 1, `${look}: Studio's Pages with none says so, with New Page`)
        await shot(p, `empty-states-${look}-studio`)
        await p.locator('.sd-files-none .next-acts button', { hasText: 'New Page' }).click()
        if (checked) ok(await p.locator('.sd-new-form').waitFor({ timeout: 5000 }).then(() => true, () => false), `${look}: New Page opens New's form`)
      })

      if (phone) {
        await part(`${look} Agents filtered`, async () => {
          const { p } = await at('', '.tabbar', { store: { 'cc-board-filter': 'blocked' } })
          await p.locator('.tabbar [role="tab"][data-tab="agents"]').click()
          const seen = await p.locator('.board .empty-note').waitFor({ timeout: 10000 }).then(() => true, () => false)
          if (checked) ok(seen && /Nothing matches this filter/.test(await text(p.locator('.board .empty-note'))), `${look}: the Agents tab filtered to a state no agent is in says so`)
          await shot(p, `empty-states-${look}-agents-filtered`)
          await p.locator('.board .empty-note .next-acts button', { hasText: 'Show all' }).click()
          if (checked) ok(!!(await until(async () => !(await p.locator('.board .empty-note').count()), 5000, 100)), `${look}: Show all shows every agent again`)
        })
      }

      for (const pg of pages.splice(0)) {
        if (checked) ok(!pg.errors.length, `${look}: no errors on the page`, pg.errors)
        await pg.ctx.close()
      }
    }
  }
} finally {
  for (const pg of pages) await pg.ctx.close().catch(() => {})
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
