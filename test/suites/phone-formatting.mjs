// How things are drawn on a phone, in the browser named by BRIDGE_TEST_BROWSER, with long content from
// a stand-in Claude Code (stand-ins/claude.cjs "formatting"): a reply in Markdown (a table, a heading,
// a list, bold, code, a link) after a long failed notice with an address in it, and what it runs in
// the background, ten finished ones before it.
// - Every excerpt of a reply is plain words (shared/excerpt.js): the rule itself, on the iPhone's own
//   case (a table run into one line by an older Bridge AI), lists, headings, code, links, and plain
//   words given back as they came; and each place that shows one: the computer's previews and Needs
//   You's items, Home's Ready to Look At (the row, and the row opened), Needs You, the agents' tiles
//   and the Agent Map. No table pipes or dashes, **, #, backticks or a link's address; the
//   table said as "Table: Roadmap, Feature, Aim."
// - Home's order menu shows its words at the size of the row around it, though the select itself is
//   16 px (iOS zooms into a smaller field), its own words not drawn under them.
// - Nothing in any place is under the tabs (the four, More's six, and those reached from them): each
//   scrolled to its end, at 320 and 390 px and with the largest text.
// - In Chat, the long failed notice is a rounded box, not an oval (its radius under half its
//   height), with nothing past its edges and its time on one line, at 320 and 390 px.
// - In Chat, the reply's web link is its words, a link opened outside the app, not its Markdown.
// - The tray of what runs in the background says what's in it whole at 320 px, with Show 10
//   finished on a line of its own under it.
// Pictures of each at 320 and 390 px, light and dark.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { ROOT, TEST, startKit, checks, until, sleep, browser, page, shot, noServiceWorker, reachPlace } from '../lib/harness.mjs'

const { ok, done } = checks('phone-formatting')

// ---------- The rule ----------
const { plainOf, excerpt, gist } = await import(pathToFileURL(path.join(ROOT, 'shared', 'excerpt.js')).href)
const MARKS = /\||\*\*|`|\]\(|(^|\s)#{1,6}\s|-{3,}/
const owners = 'Six helpers are working, each in its own clone on its own branch, and each will come back with a tested PR. Nothing merges until 3.25.0 is out. | Roadmap | Feature | Aim | |---|---|---| | 1 | Any agent CLI by name: add y'
ok(plainOf(owners) === 'Six helpers are working, each in its own clone on its own branch, and each will come back with a tested PR. Nothing merges until 3.25.0 is out. Table: Roadmap, Feature, Aim.', "the iPhone's case: a table an older Bridge AI ran into one line is its header's words, its cut row left out", plainOf(owners))
const md = 'Started four agents:\n\n| Task | Space |\n|:--|--:|\n| Fix the login | acme-shop |\n\n## What changed\n\n- **Fix login redirect** in `acme-shop`, see [the PR](https://github.com/acme/app/pull/3)\n- Refactor billing tests\n1. Then the docs\n\n> A quote with *emphasis*\n\n```bash\nnpm ci\nnpm test\n```\n\n---\n\nAll done.'
const said = plainOf(md)
ok(said === 'Started four agents: Table: Task, Space. What changed: Fix login redirect in acme-shop, see the PR; Refactor billing tests; Then the docs. A quote with emphasis. Code (bash, 2 lines). All done.', 'Markdown as plain words: a table, a heading, a list (bullets and numbers), bold, code, a link, a quote, a code block, a rule', said)
for (const plain of ['Done: 5 * 3 = 15, #1 on the list, snake_case_name and a | b stay as they are.', 'Fixed it in billing/invoices.py (2024. A year.)', said]) ok(plainOf(plain) === plain, `plain words come back as they went in: "${plain.slice(0, 40)}…"`, plainOf(plain))
ok(excerpt(md, 60) === 'Started four agents: Table: Task, Space. What changed: Fix…' && excerpt('short', 60) === 'short', 'an excerpt is cut at a whole word with "…"', excerpt(md, 60))
ok(gist(owners, 140) === 'Six helpers are working, each in its own clone on its own branch, and each will come back with a tested PR.', 'its gist is its first sentences', gist(owners, 140))

const kit = await startKit('phone-formatting')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const SAID = /Six helpers are working/
// Each place's words, read for Markdown's marks.
// table: long enough to reach it, so it's said as its header's words.
const plainIn = (name, text, { table = false } = {}) => ok(SAID.test(text) && !MARKS.test(text) && (!table || /3\.25\.0 is out\. Table: Roadmap, Feature, Aim\. Next: phone-formatting: the excerpt fix;/.test(text)), `${name}: the reply's excerpt is plain words${table ? ', its table said in a few' : ''}`, text.slice(0, 400))
// Everything in the tab's body scrolled to its end: where each scrolling part ends, and anything
// drawn (not cut away by what it's in) lower than the top of the tabs.
const underTabs = (p) => p.evaluate(() => {
  const bar = document.querySelector('nav.tabbar')?.getBoundingClientRect()
  const body = document.querySelector('#m-panel')
  if (!bar || !body) return ['no tabs or no body']
  const name = (e) => `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(' ').filter(Boolean).slice(0, 2).join('.')} "${(e.innerText || '').trim().slice(0, 30)}"`
  const out = []
  const scrollers = [body, ...body.querySelectorAll('*')].filter((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1)
  for (const s of scrollers) s.scrollTop = s.scrollHeight
  for (const s of scrollers) { const r = s.getBoundingClientRect(); if (r.height > 0 && r.bottom > bar.top + 1) out.push(`${name(s)} runs ${Math.round(r.bottom - bar.top)} px under the tabs`) }
  for (const e of body.querySelectorAll('*')) {
    const c = getComputedStyle(e)
    if (c.visibility !== 'visible' || c.position === 'fixed' || e.closest('[style*="position: fixed"]')) continue
    const r = e.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) continue
    let top = r.top
    let bottom = r.bottom
    for (let x = e.parentElement; x && x !== document.documentElement; x = x.parentElement) {
      const cx = getComputedStyle(x)
      if (cx.position === 'fixed') { bottom = -1; break }
      if (cx.overflowX !== 'visible' || cx.overflowY !== 'visible') { const q = x.getBoundingClientRect(); top = Math.max(top, q.top); bottom = Math.min(bottom, q.bottom) }
    }
    if (bottom - top >= 1 && bottom > bar.top + 1) out.push(`${name(e)} is ${Math.round(bottom - bar.top)} px under the tabs`)
  }
  return out.slice(0, 6)
})
// The failed notice in Chat: its box, its radius, its time, and anything in it past its edges.
const bubble = (p) => p.locator('.chat-event.ev-failed', { hasText: 'deploy check failed' }).first().evaluate((e) => {
  const r = e.getBoundingClientRect()
  const c = getComputedStyle(e)
  const t = e.querySelector('time')
  const line = parseFloat(getComputedStyle(t).lineHeight) || 18
  const past = [...e.querySelectorAll('*')].filter((x) => { const q = x.getBoundingClientRect(); return q.width && (q.left < r.left - 0.5 || q.right > r.right + 0.5 || q.top < r.top - 0.5 || q.bottom > r.bottom + 0.5) }).map((x) => x.tagName)
  return { h: r.height, radius: parseFloat(c.borderTopLeftRadius), time: t.getBoundingClientRect().height, line, past, wide: e.scrollWidth - e.clientWidth, text: e.innerText.slice(0, 60) }
})

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/settings', { home: { on: true } }, 'PATCH')
  ok((await kit.api('/agents/catalog')).some((a) => a.kind === 'claude' && a.installed), 'the stand-in Claude Code is found')
  const work = path.join(kit.home, 'roadmap')
  fs.mkdirSync(work, { recursive: true })
  const a = await kit.api('/agents/launch', { kind: 'claude', cwd: work, label: 'Roadmap helpers', newSpace: 'Roadmap', prompt: 'formatting' })
  ok(!!a.paneId, 'a Claude Code agent starts (the stand-in)', a)
  // Done, with its reply: as the computer says it.
  const item = await until(async () => (await kit.api('/needs-you')).items?.find((i) => i.paneId === a.paneId && i.type === 'review' && i.text), 60000, 1000)
  plainIn('Needs You on the computer (/api/needs-you)', item?.text || JSON.stringify(await kit.api('/needs-you').catch((e) => e.message)), { table: true })
  const pv = await until(async () => (await kit.api('/previews'))[a.paneId]?.text, 20000, 500)
  plainIn('the previews (/api/previews)', pv || '', { table: true })

  // What runs in the background, with ten finished an hour ago (folded under Show 10 finished). (No
  // service worker: WebKit doesn't route what one fetches.)
  const before = async (ctx) => { await noServiceWorker(ctx); await aged(ctx) }
  // (Its subagent is over, or it wouldn't be finished work: for the tray it's shown at work.)
  const aged = (ctx) => ctx.route(/\/api\/agents\/[^/]+\/subagents(\?|$)/, async (r) => {
    const res = await r.fetch()
    const j = await res.json().catch(() => ({}))
    const long = new Date(Date.now() - 3600e3).toISOString()
    const old = Array.from({ length: 10 }, (_, i) => ({ id: `old${i}`, description: `Finished helper ${i + 1}`, status: 'done', tools: 2, startedAt: long, updatedAt: long, steps: [], result: 'Done.' }))
    await r.fulfill({ json: { ...j, items: [...(j.items || []).map((x) => (x.description === 'Look for rounding' ? { ...x, status: 'running' } : { ...x, updatedAt: long })), ...old], tasks: (j.tasks || []).map((x) => (x.status === 'running' ? x : { ...x, updatedAt: long })) } })
  })
  for (const look of [{ mode: 'light', theme: 'sky' }, { mode: 'dark', theme: 'midnight' }]) {
    const t = look.mode
    const { ctx, p, errors } = await page(b, kit.url, { ...look, phone: true })
    await p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
    const tab = async (id) => { await reachPlace(p, id); await sleep(900) }

    // ---------- Home: Ready to Look At, and its order menu ----------
    await p.setViewportSize({ width: 375, height: 760 })
    await tab('home')
    const row = p.locator('.hm-item', { hasText: 'Roadmap helpers' }).first()
    ok(!!(await until(() => row.isVisible(), 15000)), `${t}: Home lists the finished agent under Ready to Look At`)
    plainIn(`${t}: Home's row`, await row.locator('.hm-item-sub').innerText().catch(() => ''))
    await row.locator('.hm-item-main').click()
    await sleep(300)
    plainIn(`${t}: Home's row opened`, await row.innerText().catch(() => ''))
    const pick = await p.locator('.hm-pick').first().evaluate((l) => {
      const size = (e) => e && parseFloat(getComputedStyle(e).fontSize)
      const s = l.querySelector('select')
      const face = l.querySelector('.pick-face')
      const row = l.closest('.hm-bar')?.querySelector('.hm-cat')
      return { select: size(s), color: getComputedStyle(s).color, face: size(face), faceText: face?.textContent, shown: face && getComputedStyle(face).display !== 'none', row: size(row), picked: s.options[s.selectedIndex]?.text }
    }).catch((e) => ({ error: e.message }))
    ok(pick.select >= 16, `${t}: Home's order menu is 16 px, so iOS doesn't zoom in as it's tapped`, pick)
    ok(pick.shown && pick.faceText === pick.picked && Math.abs(pick.face - pick.row) <= 1 && /rgba\(0, 0, 0, 0\)|transparent/.test(pick.color), `${t}: and its words show at the row's size (${pick.face} px beside ${pick.row} px), the select's own not drawn under them`, pick)
    await shot(p, `${tag}phone-formatting-home-${t}`)

    // ---------- The reply's excerpt everywhere else ----------
    await tab('needs')
    const ny = p.locator('.ny-item', { hasText: 'Roadmap helpers' }).first()
    ok(!!(await until(() => ny.isVisible(), 10000)), `${t}: Needs You lists it`)
    plainIn(`${t}: Needs You`, await ny.locator('.ny-text').innerText().catch(() => ''))
    await tab('agents')
    const tile = p.locator('.tile', { hasText: 'Roadmap helpers' }).first()
    ok(!!(await until(async () => SAID.test(await tile.locator('.tile-preview').innerText().catch(() => '')), 15000)), `${t}: the agents' tile shows its last words`)
    plainIn(`${t}: the agents' tile`, await tile.locator('.tile-preview').innerText().catch(() => ''))
    await tab('map')
    const am = p.locator('.am-row', { hasText: 'Roadmap helpers' }).first()
    ok(!!(await until(async () => SAID.test(await am.innerText().catch(() => '')), 15000)), `${t}: the Agent Map's line shows its last words`, await p.locator('.am').innerText().catch(() => ''))
    plainIn(`${t}: the Agent Map`, await am.innerText().catch(() => ''))
    ok(errors.length === 0, `${t}: no page errors`, errors)
    await ctx.close()
  }

  // (Opened, it's seen: off Home's list. So Chat comes after the excerpts, in each look.)
  for (const look of [{ mode: 'light', theme: 'sky' }, { mode: 'dark', theme: 'midnight' }]) {
    const t = look.mode
    const { ctx, p, errors } = await page(b, kit.url, { ...look, phone: true, before })
    await p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
    const tab = async (id) => { await reachPlace(p, id); await sleep(900) }

    // ---------- Chat: the long failed notice, and what runs in the background ----------
    for (const width of [390, 320]) {
      await p.setViewportSize({ width, height: 760 })
      await tab('agents')
      await p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), a.paneId)
      const ev = p.locator('.chat-event.ev-failed', { hasText: 'deploy check failed' }).first()
      ok(!!(await until(() => ev.isVisible(), 20000)), `${t} ${width}: Chat shows the failed notice`)
      await ev.scrollIntoViewIfNeeded().catch(() => {})
      const box = await bubble(p).catch((e) => ({ error: e.message }))
      ok(box.h > 2 * box.line && box.radius < box.h / 2 && box.radius <= 16, `${t} ${width}: the long notice is a rounded box, not an oval (radius ${box.radius} px, ${Math.round(box.h)} px high)`, box)
      ok(box.past?.length === 0 && box.wide <= 1, `${t} ${width}: nothing in it runs past its edges, its address broken to fit`, box)
      ok(box.time <= box.line + 1, `${t} ${width}: its time is on one line`, box)
      // The reply's web link: its words, a link that opens outside the app, never its Markdown.
      const web = await p.locator('.msg-text').evaluateAll((l) => {
        const a = l.flatMap((x) => [...x.querySelectorAll('a.web-link')]).find((x) => x.textContent === 'excerpt')
        return { href: a?.getAttribute('href'), target: a?.getAttribute('target'), rel: a?.getAttribute('rel'), raw: l.some((x) => x.textContent.includes('[excerpt](')) }
      }).catch((e) => ({ error: e.message }))
      ok(web.href === 'https://github.com/acme/app/pull/1' && web.target === '_blank' && /noopener/.test(web.rel || '') && !web.raw, `${t} ${width}: the reply's web link is a link, its Markdown not shown`, web)
      await shot(p, `${tag}phone-formatting-chat-${t}-${width}`)
      const tray = p.locator('.sa-tray:not(.quiet)').first()
      ok(!!(await until(() => tray.isVisible(), 20000)), `${t} ${width}: the tray of what runs in the background is there`)
      const head = await tray.evaluate((x) => {
        const r = (e) => e && e.getBoundingClientRect()
        const sub = x.querySelector('.sa-sub')
        const link = [...x.querySelectorAll('.sa-head > .sa-link')].find((l) => /finished/.test(l.textContent))
        const over = (p, q) => p && q && p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom
        return { sub: sub?.textContent, cut: sub ? sub.scrollWidth - sub.clientWidth : null, link: link?.textContent, overlaps: over(r(link), r(sub)) || over(r(link), r(x.querySelector('.sa-title'))), inside: r(sub) && r(sub).right <= r(x).right }
      })
      ok(head.cut !== null && head.cut <= 1 && head.inside && /running/.test(head.sub), `${t} ${width}: the tray says what's in it whole ("${head.sub}")`, head)
      ok(/^Show 1\d finished$/.test(head.link || '') && !head.overlaps, `${t} ${width}: and Show finished doesn't take its room`, head)
      await tray.scrollIntoViewIfNeeded().catch(() => {})
      await shot(p, `${tag}phone-formatting-tray-${t}-${width}`)
    }
    ok(errors.length === 0, `${t}: no page errors`, errors)
    await ctx.close()
  }

  // ---------- Every place, scrolled to its end, clear of the tabs ----------
  for (const [width, text] of [[320, 'm'], [390, 'm'], [320, 'xl']]) {
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', phone: true, store: { 'cc-appearance': { mode: 'light', theme: 'sky', text } } })
    await p.setViewportSize({ width, height: 640 })
    await p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
    await sleep(1200)
    const tabs = (await p.$$eval('.tabbar [role="tab"]', (l) => l.map((x) => x.dataset.tab))).filter((x) => x !== 'more')
    await p.locator('.tabbar [role="tab"][data-tab="more"]').click()
    // (Computer Use opens its box over the page, not a place of its own.)
    const more = (await p.$$eval('.more-sheet .more-item', (l) => l.map((x) => x.dataset.more))).filter((x) => x !== 'computer-use')
    await p.keyboard.press('Escape')
    const places = [...tabs, ...more, 'needs', 'map', 'terminals', 'history', 'help', ...(tabs.includes('today') ? [] : ['today'])]
    ok(tabs.length === 4 && more.length >= 5, `${width} px, ${text}: the phone's tabs and More's places are there`, { tabs, more })
    const bad = []
    for (const id of places) {
      await reachPlace(p, id)
      await sleep(900)
      const u = await underTabs(p)
      if (u.length) bad.push(`${id}: ${u.join('; ')}`)
    }
    ok(bad.length === 0, `${width} px, ${text}: nothing in any place is under the tabs at the end of its scrolling (${places.length} places)`, bad)
    ok(errors.length === 0, `${width} px, ${text}: no page errors`, errors)
    await ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
