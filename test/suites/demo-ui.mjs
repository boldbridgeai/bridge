// The demo build (dist-demo: npm run demo:build), served as files with no server behind it, the way
// Try the demo and the website show it: its AI providers asked about as a computer says it, the
// features a new install has on (the server's defaults, so the demo shows what the app does; the
// Studio Mac has Meeting Insights on too, as it turns itself on after five meetings), New, Meetings
// with its made-up meetings, Insights, People and a person's page, Dictations, search, folders and
// the archive (kept in the tab), what needs a
// computer saying so instead of failing, Home with the made-up agent that waits on you, answered
// from its own card, one count of what needs you in every place that says it, at every moment, Tools, and the agent map with the made-up computers: the busy Studio Mac's
// agents by project, and the Linux workstation offline with what it last said. In dark, a narrower
// window: a Home card's line under its title cut short ends in "…"; the agents' replies with their
// lists drawn as lists, and a code block's "- " lines left as code. On a phone: Home is the first of
// its five tabs (This Week's line whole in its tile), and Tools is in More; Agents' spaces leave out
// the chief of staff's own, and Today's Ideas field is 16 px.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, checks, until, browser, page, shot, freePort, tapPlace } from '../lib/harness.mjs'

const { ok, done } = checks('demo-ui')
const DIR = path.join(ROOT, 'dist-demo')
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json' }
if (!fs.existsSync(path.join(DIR, 'index.html'))) { ok(false, 'dist-demo is built (npm run demo:build)'); process.exit(done().fail ? 1 : 0) }
const port = await freePort()
const srv = http.createServer((req, res) => {
  let f = path.join(DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname))
  if (!f.startsWith(DIR) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIR, 'index.html')
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' })
  fs.createReadStream(f).pipe(res)
}).listen(port, '127.0.0.1')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
try {
  const { ctx, p, errors } = await page(b, `http://127.0.0.1:${port}/?clean=1&m=studio`, { mic: false })
  // At its start, the demo asks about the AI providers its made-up agents send to (ai-consent tests
  // the asking), on a computer as a computer would say it: from your computer, not "this phone".
  const card = p.locator('.aic-card')
  await card.waitFor({ timeout: 10000 }).catch(() => {})
  const asked = await card.innerText().catch(() => '')
  ok(/goes on to these companies/.test(asked) && /from your computer to the provider/.test(asked) && !/this phone/.test(asked), 'on a computer, the demo says what goes from your computer, not "this phone"', asked)
  await p.locator('.aic-card button', { hasText: /^Allow$/ }).click({ timeout: 10000 }).catch(() => {})
  ok(!!(await until(async () => !(await p.locator('.aic-card').count()), 4000)), 'the demo asks about its AI providers once, at its start, and Allow closes it')
  // The features a new install has on, as the server's defaults have them (server/index.js
  // FEATURES): read from how it reads each setting, "!== false" on unless turned off, "=== true" off
  // until turned on, Tidy What I Say on where the local model fits (as it does a Studio Mac).
  const src = fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8')
  const from = src.indexOf('const FEATURES = {')
  const remote = /const remoteOn = \(\) => (.+)/.exec(src)?.[1] || ''
  const byDefault = (on) => { const x = on === 'remoteOn' ? remote : on; return /tidyFits/.test(x) ? true : /!== false/.test(x) ? true : /=== true/.test(x) ? false : `unknown: ${x}` }
  const server = Object.fromEntries([...src.slice(from, src.indexOf('\n}\n', from)).matchAll(/^\s+'?([a-z-]+)'?: \{ on: (.+?), label:/gm)].map(([, id, on]) => [id, byDefault(on)]))
  const demo = await p.evaluate(() => fetch('api/config').then((r) => r.json()).then((c) => c.features)).catch((e) => e.message)
  const sorted = (o) => JSON.stringify(Object.keys(o || {}).sort().map((k) => [k, o[k]]))
  ok(Object.keys(server).length >= 10 && server['meeting-insights'] === false && sorted({ ...server, 'meeting-insights': true }) === sorted(demo), "the Studio Mac's features are the server's defaults, with Meeting Insights on (it has more than five meetings)", { server, demo })
  await p.waitForTimeout(2500)
  await p.click('[data-tour="new-agent"]')
  ok(!!(await until(async () => /What should we build in acme-shop\?/.test(await p.innerText('.home-title')), 5000)), 'Home asks about a made-up project')
  await p.click('.rail-nav-btn:has-text("Meetings")')
  await p.waitForSelector('.mt-row', { timeout: 6000 }).catch(() => {})
  const titles = await p.$$eval('.mt-row b', (l) => l.map((x) => x.innerText))
  ok(titles[0] === 'Checkout launch sync' && titles.includes('1:1 with Dana') && titles.length > 50, 'Meetings lists the made-up meetings, the launch sync newest, and the weeks of them before', titles.slice(0, 4))
  // Insights' Meetings: the Studio Mac's meetings added up, the weeks, the series and who you meet most.
  // (The demo has its agents, so the places are under More.)
  if (!(await p.locator('.rail-nav .rail-nav-btn[data-place="insights"]').count())) await p.click('.rail-nav .rail-more')
  await p.click('.rail-nav .rail-nav-btn[data-place="insights"]')
  const yours = await until(async () => { const x = await p.locator('.ip .ip-body').innerText().catch(() => ''); return /Written (\w+day|\w{3} \d+) by Opus 5\.5, from 91 conversations and 33 meetings/.test(x) && /Your Year/.test(x) && x }, 8000)
  const parts = await p.locator('.ip .rp > section').evaluateAll((all) => all.map((e) => e.dataset.section))
  ok(!!yours && parts.join() === 'glance,areas,well,wrong,rules,tries,prompts,meets' && await p.locator('.ip .rp-wrong').count() === 4 && await p.locator('.ip .rp-glance [data-part]').count() === 4 && await p.locator('.ip [data-section="days"] .in-col').count() === 30 && !/NaN|undefined|hour week/.test(yours), 'Insights opens at Overview: a made-up month\'s report in full, then its numbers', [parts, (yours || await p.locator('.ip .ip-body').innerText()).slice(0, 400)])
  await p.locator('.ip [data-rule="own"] [data-does="rule"]').click()
  await p.locator('.ip [data-rule="own"] .fd-rule .btn.primary').click()
  ok(!!(await until(async () => /Saved in acme-shop's memory\./.test(await p.locator('.ip [data-rule="own"][data-saved]').innerText().catch(() => '')), 5000)), 'a rule of the report added there, and said on it', await p.locator('.ip [data-rule="own"]').innerText())
  for (const [id, n] of [['7', 7], ['90', 0], ['365', 0], ['30', 30]]) {
    await p.locator(`.ip [data-period="${id}"]`).click()
    const w = await until(async () => { const x = await p.locator('.ip .nm').innerText(); const k = await p.locator('.ip [data-section="days"] .in-col').count(); return (n ? k === n : /Hours a week/.test(x) && k > 3) && x }, 5000)
    ok(!!w && !/NaN|undefined/.test(w), `its numbers over ${id} days`, (w || await p.locator('.ip .nm').innerText()).slice(0, 300))
  }
  await p.locator('.ip [data-rule="told"] [data-does="rule"]').click()
  await p.locator('.ip [data-rule="told"] .fd-rule .btn.primary').click()
  ok(!!(await until(async () => /Saved in acme-shop's memory\./.test(await p.locator('.ip [data-rule="told"][data-saved]').innerText().catch(() => '')), 5000)), 'and one the rules found', await p.locator('.ip [data-section="rules"]').innerText())
  await p.locator('.ip .in-more-btn').click()
  await p.locator('.ip [data-suggestion="answers"] .mn-more-btn').click()
  await p.locator('.ip [data-suggestion="answers"] .menu button', { hasText: 'Not Now' }).click()
  ok(!!(await until(async () => !(await p.locator('.ip [data-suggestion="answers"]').count()), 4000)), 'and a suggestion put away goes')
  await p.locator('.ip .ip-body').evaluate((e) => { e.scrollTop = 0 })
  await shot(p, `${tag}demo-insights-overview`)
  await p.click('.ip .pane-head [data-view="meetings"]')
  await p.waitForSelector('.ip [data-section="meetings"] .nm-figs', { timeout: 8000 }).catch(() => {})
  ok(/has come up in \d Checkout launch sync meetings in a row/.test(await p.locator('.ip [data-finding="again"]').innerText().catch(() => '')), 'and an action item that keeps coming back')
  await p.click('.mi .in-more-btn').catch(() => {})
  const mi = await p.locator('.mi').innerText().catch(() => '')
  ok(/Worked out on this computer from \d{2,} recorded meetings/.test(mi) && /Team standup/.test(mi) && /Priya Shah/.test(mi) && !(await p.locator('.mi .fd-none').count()), 'Insights adds up the Studio Mac\'s meetings: series, people, nothing still to come', mi.slice(0, 300))
  // Open Models: its list, with what each needs, filtered as on a computer.
  await p.click('.rail-nav .rail-nav-btn[data-place="models"]')
  await p.waitForSelector('.om .om-row', { timeout: 8000 }).catch(() => {})
  const om = await p.locator('.om').innerText().catch(() => '')
  const omRows = await p.locator('.om [data-om-model]').count()
  await p.locator('.om-switch input').uncheck().catch(() => {})
  ok(/\d+ of \d+ run here/.test(om) && /Runs well/.test(om) && /\d+ GB memory/.test(om) && omRows > 3 && (await p.locator('.om [data-om-model]').count()) > omRows && !/NaN|undefined/.test(om), 'Open Models lists its models with what each needs, those that run here first', om.slice(0, 300))
  await shot(p, `${tag}demo-open-models`)
  // People, and a person's page with the meetings together.
  await p.click('.rail-nav-btn:has-text("Meetings")')
  await p.click('.mt-view [role=tab][data-view="people"]')
  await p.locator('.mi-prow', { hasText: 'Dana Kim' }).click({ timeout: 6000 })
  // (Many meetings: their groups folded, the biggest open.)
  ok(!!(await until(async () => /my manager/.test(await p.locator('.mi-phead').innerText().catch(() => '')) && await p.locator('.mi-person .mi-mrow').count() > 5 && /1:1 with Dana/.test(await p.locator('.mi-person').innerText().catch(() => '')), 6000)), "a person's page opens with your meetings together", await p.locator('.mi-person').innerText().catch(() => ''))
  // Settings › Agents & Models › Agents: a row for each, and Set up says it needs your computer.
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'agents' } })))
  const agent = (k) => p.locator(`.modal.settings .as-row[data-agent="${k}"]`)
  ok(!!(await until(async () => (await agent('claude').getAttribute('data-state').catch(() => null)) === 'ready' && /Signed in · Max plan/.test(await agent('claude').innerText()) && /Signed in · Plus plan/.test(await agent('codex').innerText()), 8000)), 'Settings lists the made-up agents, ready, with their plans', await p.locator('.modal.settings .as-list').first().innerText().catch(() => ''))
  await p.locator('.modal.settings summary', { hasText: 'More agents' }).click({ timeout: 6000 }).catch(() => {})
  await agent('cursor').locator('button', { hasText: 'Set up' }).click({ timeout: 6000 }).catch(() => {})
  ok(!!(await until(async () => /Setting up an agent needs Bridge AI on your computer\./.test(await agent('cursor').innerText()), 6000)), 'and Set up says it needs Bridge AI on your computer', await agent('cursor').innerText().catch(() => ''))
  await shot(p, `${tag}demo-agents`)
  await p.keyboard.press('Escape')
  // Dictations: where each went, written for that app.
  await p.click('.mt-view [role=tab][data-view="dictations"]')
  await p.waitForSelector('.dc-row', { timeout: 6000 }).catch(() => {})
  const dc = await p.locator('.dc-home').innerText().catch(() => '')
  ok(/Pasted into Slack/.test(dc) && /Pasted into Mail/.test(dc) && /Pasted into Terminal/.test(dc) && /Sent to Chief of Staff/.test(dc), 'Dictations lists what was said, and where it went', dc.slice(0, 300))
  await p.click('.mt-view [role=tab][data-view="list"]')
  await p.waitForSelector('.mt-row', { timeout: 6000 }).catch(() => {})
  await p.fill('.mt-search', 'redirect')
  ok(!!(await until(async () => (await p.locator('.mt-row').count()) === 1, 4000)), 'search finds the line that was said')
  await p.fill('.mt-search', '')
  // Folders and the archive work in the demo, in this tab.
  await p.locator('.mt-row-open', { hasText: '1:1 with Dana' }).first().click({ button: 'right' })
  await p.locator('.ctx-menu button', { hasText: 'Archive' }).click()
  ok(!!(await until(async () => (await p.locator('.mt-places button', { hasText: 'Archived' }).count()) === 1 && (await p.locator('.mt-row').count()) === titles.length - 1, 5000)), 'archiving one puts it under Archived')
  await p.click('button:has-text("Start recording")')
  ok(!!(await until(async () => /needs Bridge AI on your computer/.test(await p.innerText('.mt-home .error-text')), 4000)), 'Start recording says it needs the computer')
  await p.locator('.rail-nav-row .rail-rec').click()
  ok(!!(await until(async () => /needs Bridge AI on your computer/.test(await p.innerText('.rail-rec-err')), 4000)), 'so does the record button in the sidebar')
  await p.click('.mt-row:has-text("Checkout launch sync")')
  ok(!!(await until(async () => /Ship the new checkout on Thursday/.test(await p.innerText('.mt-summary')), 5000)), 'a meeting shows its summary')
  await shot(p, `${tag}demo-meeting`)
  // Home, from the top bar's chip: the agent waiting on you, on the Studio Mac, with its question's
  // own card, and the chief of staff's task that waits on you.
  await p.locator('.top-right .needs-chip').click()
  const hm = p.locator('.hm')
  const ask = hm.locator('.ny-item.t-question')
  await ask.first().waitFor({ timeout: 5000 }).catch(() => {})
  ok(await ask.count() === 1 && /Studio Mac/.test(await ask.innerText()) && /where should people land/.test(await ask.innerText()), 'Home lists the agent waiting on you, on the Studio Mac', await hm.innerText().catch(() => ''))
  ok(/things need you/.test(await hm.locator('.hm-title').innerText().catch(() => '')) && /Should CSV export be in them/.test(await hm.innerText()), "and the chief of staff's task that waits on you", await hm.innerText().catch(() => ''))
  await ask.locator('button', { hasText: 'Answer here…' }).click()
  ok(!!(await until(async () => (await ask.locator('.qcard .q-opt').count()) > 1, 6000)), 'Answer here… shows its question with the choices it has', { open: await ask.locator('button', { hasText: /Answer here|More answers/ }).getAttribute('aria-expanded').catch(() => 'gone'), text: await ask.innerText().catch(() => '') })
  await shot(p, `${tag}demo-home`)
  // The new Home's tiles, as a computer that's been used has them, and a widget made from a sentence
  // (the demo's own, ready-made), added as a tile.
  const tiles = await p.$$eval('.ht-grid > [data-tile]', (xs) => xs.map((x) => x.dataset.tile))
  ok(tiles[0] === 'now' && ['needs', 'tools'].every((x) => tiles.includes(x)), 'Home is tiles: Now first, Needs You and Tools among them', tiles)
  await p.click('.ht-make')
  await p.fill('.hd-make textarea', 'Pull requests waiting on my review')
  await p.click('.hd-make button[type="submit"]')
  await p.waitForSelector('.hd-how', { timeout: 10000 })
  ok(/Waiting on my review/.test(await p.locator('.hd-make').innerText()) && /pull requests/i.test(await p.locator('.hd-how').innerText()), 'Make a Widget: a sentence makes one, with what it reads said', await p.locator('.hd-how').innerText())
  await p.click('.hd-acts .btn.primary')
  await p.waitForSelector('.ht-grid > [data-tile^="w:"]', { timeout: 10000 })
  ok(/#412 Add tile view to Home/.test(await p.locator('.ht-grid > [data-tile^="w:"]').first().innerText()), 'Add to Home: the widget is a tile, its rows there')
  await shot(p, `${tag}demo-home-widget`)
  // Tools (from its tile on Home: the sidebar has it only when pinned): every group, a tool's form,
  // and what it does with a file saying it needs the computer.
  await hm.locator('[data-tile="tools"] .ht-open').click()
  const tl = p.locator('.tl-page')
  await tl.getByText('Compress PDF', { exact: true }).waitFor({ timeout: 6000 }).catch(() => {})
  const groups = await tl.locator('h3, h4').allInnerTexts().catch(() => [])
  ok(['PDF', 'Pictures', 'Text'].every((g) => groups.some((x) => x.trim().toLowerCase() === g.toLowerCase())) && /Merge PDFs/.test(await tl.innerText()) && /Make a QR Code/.test(await tl.innerText()), 'Tools lists its tools by group', groups)
  await tl.getByText('Compress PDF', { exact: true }).click()
  const form = p.locator('[role=dialog]').last()
  await form.locator('input[type=file]').setInputFiles({ name: 'report.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') })
  await form.locator('button', { hasText: /^Compress PDF$/ }).click()
  ok(!!(await until(async () => /needs Bridge AI on your computer/.test(await form.innerText().catch(() => '')), 6000)), "a tool's form opens, and running it says it needs the computer", await form.innerText().catch(() => ''))
  await shot(p, `${tag}demo-tools`)
  await p.keyboard.press('Escape')
  // The agent map, from ⌘K.
  await p.keyboard.press('ControlOrMeta+K')
  await p.locator('.pal-input input').fill('agent map')
  await p.waitForTimeout(300)
  await p.keyboard.press('Enter')
  const studio = p.locator('.am-lane:not(.cloud)', { hasText: 'Studio Mac' })
  await studio.waitFor({ timeout: 6000 }).catch(() => {})
  ok(/acme-shop/i.test(await studio.innerText().catch(() => '')) && await studio.locator('.am-row').count() >= 5, "the agent map shows the Studio Mac's agents by project", await p.locator('.am').innerText().catch(() => ''))
  const linux = p.locator('.am-lane.off', { hasText: 'Linux workstation' })
  ok(/Offline · as of/.test(await linux.innerText().catch(() => '')) && /Nightly import/.test(await linux.innerText().catch(() => '')), 'and the Linux workstation offline, with what it last said')
  await shot(p, `${tag}demo-agent-map`)
  // The sidebar's devices: a computer's name keeps room beside a long line about it, never cut to
  // its first letters.
  const dev = await p.evaluate(() => {
    const sub = document.querySelector('.rmc-sub')
    if (!sub) return null
    sub.textContent = 'Couldn\'t reach it: its link changed since it was paired'
    const n = sub.parentElement.querySelector('.rmc-name')
    return { name: n.textContent, width: Math.round(n.getBoundingClientRect().width), whole: n.scrollWidth <= n.clientWidth + 1 }
  })
  ok(!!dev && (dev.whole || dev.width >= 68), "a device's name in the sidebar keeps room beside a long line about it", dev)
  ok(errors.length === 0, 'no page errors', errors)
  await ctx.close()

  // Dark, in a narrower window: Home's cards, and the agents' replies.
  {
    const { ctx, p, errors } = await page(b, `http://127.0.0.1:${port}/?clean=1&m=studio`, { mic: false, mode: 'dark', theme: 'midnight', width: 1180, height: 820 })
    await p.locator('.aic-card button', { hasText: /^Allow$/ }).click({ timeout: 10000 }).catch(() => {})
    // A card's line under its title (the agent, its project and branch), cut short, ends in "…":
    // each part a block, whose text can end in one, not a flex box, whose text can't.
    const jules = p.locator('.hm .ny-item', { hasText: 'Jules has a plan' })
    await jules.waitFor({ timeout: 15000 }).catch(() => {})
    const cut = await jules.locator('.ny-meta > *').evaluateAll((l) => l.map((e) => { const s = getComputedStyle(e); return { text: e.innerText, cut: e.scrollWidth > e.clientWidth + 1, ends: s.textOverflow === 'ellipsis' && s.whiteSpace === 'nowrap' && !/flex|grid/.test(s.display) } })).catch((e) => e.message)
    ok(Array.isArray(cut) && cut.some((x) => x.cut && /Stripe SDK/.test(x.text)) && cut.filter((x) => x.cut).every((x) => x.ends), 'a Home card\'s line under its title, cut short, ends in "…"', cut)
    await shot(p, `${tag}demo-home-dark`)
    // The agents' replies: a list of items, a numbered list, and a code block's "- " lines as code.
    const say = p.locator('.msg.assistant .msg-text')
    await p.click('.rail-nav-btn:has-text("Chief of Staff")')
    await say.first().waitFor({ timeout: 6000 }).catch(() => {})
    const items = await until(async () => { const x = await p.locator('.msg.assistant .msg-text ul.md-list > li').allInnerTexts(); return x.some((t) => t === 'Update README in docs-site.') ? x : null }, 8000, 200) || await p.locator('.msg.assistant .msg-text ul.md-list > li').allInnerTexts()
    ok(items.some((x) => x === 'Refactor billing tests in billing-api.') && items.some((x) => x === 'Update README in docs-site.'), "a reply's list is a list (Chief of Staff's)", items)
    ok(!(await say.allInnerTexts()).some((x) => /^- /m.test(x)), 'with no "- " left in the text')
    await p.locator('[title*="Fix login redirect"][title*="~/code/acme-shop"]').first().click()
    // (The open conversation's list: one kept in a pane that isn't showing has no words to read.)
    const numbered = p.locator('.msg.assistant .msg-text ol.md-list:visible > li')
    const said = async () => (await numbered.allTextContents().catch(() => [])).map((x) => x.trim())
    await until(async () => /^afterSignIn\(\) in src\/auth\/redirect\.ts ignores/.test((await said())[0] || ''), 8000, 200)
    const listed = await said()
    ok(listed.length === 2 && /^afterSignIn\(\) in src\/auth\/redirect\.ts ignores/.test(listed[0]), 'a numbered list is numbered (Fix login redirect\'s)', { listed, all: (await p.locator('.msg.assistant .msg-text ol.md-list > li').allTextContents()).map((x) => x.trim().slice(0, 50)) })
    await p.locator('[title*="Refactor billing tests"]').first().click()
    const code = p.locator('.msg.assistant .msg-text pre.code', { hasText: 'ROUND_HALF_UP' })
    await code.waitFor({ timeout: 6000 }).catch(() => {})
    const lines = (await code.innerText().catch(() => '')).split('\n')
    ok(lines.some((l) => l.startsWith('-    return (subtotal(lines) * rate)')) && lines.some((l) => l.startsWith('+    return')), "a code block's lines that start with \"- \" stay in the code", lines)
    ok(!(await p.locator('.md-list li', { hasText: 'return (subtotal' }).count()) && (await p.locator('.md-list li', { hasText: 'A new test covers rounding' }).count()) === 1, 'and none of them is made a list item, while the reply\'s own list is one', await p.locator('.md-list li').allInnerTexts())
    await shot(p, `${tag}demo-reply-lists-dark`)
    ok(errors.length === 0, 'dark: no page errors', errors)
    await ctx.close()
  }

  // One count of what needs you, at every moment: Home's heading, the top bar's chip and the sidebar's
  // Home (on a phone, the Home tab's badge) say the same number from the first answer on, as the
  // Studio Mac's cloud agents come to wait on you in its first seconds (3.28.3: Home said 4 while the
  // chip, the sidebar and the phone's badge said 2 until their own look, up to 12 s later); the
  // window's title, once it has settled, the same.
  for (const phone of [false, true]) {
    const { ctx, p, errors } = await page(b, `http://127.0.0.1:${port}/?clean=1&m=studio`, { mic: false, phone })
    await p.locator('.aic-card button', { hasText: /^Allow$/ }).click({ timeout: 10000 }).catch(() => {})
    if (phone) await p.locator('.tabbar button', { hasText: 'Home' }).tap().catch(() => {})
    const counts = () => p.evaluate((phone) => {
      const num = (sel, re = /^\s*(\d+)/) => { const m = re.exec(document.querySelector(sel)?.textContent || ''); return m ? Number(m[1]) : 0 }
      const head = document.querySelector('.hm-title h2')?.textContent || ''
      // (Home shows one computer's: its heading says so, with every computer's number beside it.)
      return { head: /need/.test(head) ? num('.hm-all') || num('.hm-title h2') : null, chip: num(phone ? '.topbar .card-btn-n' : '.top-right .needs-chip'), side: phone ? null : num('.rail-home .mc-needs'), tab: phone ? num('.tabbar [data-tab="home"] .badge') : null }
    }, phone)
    const same = (x) => x.head === x.chip && (phone ? x.tab === x.head : x.side === x.head)
    await until(async () => (await counts()).head != null, 10000)
    await p.waitForTimeout(500)
    const seen = []
    for (const end = Date.now() + 15000; Date.now() < end; await p.waitForTimeout(200)) seen.push(await counts())
    const off = seen.filter((x) => x.head != null && !same(x))
    ok(seen.some((x) => x.head >= 4) && !off.length, `${phone ? 'phone' : 'computer'}: Home's heading, the chip and ${phone ? "the Home tab's badge" : "the sidebar's Home"} say the same number at every moment, as the cloud agents come in`, { off: off.slice(0, 5), last: seen.at(-1) })
    const end = await counts()
    ok(new RegExp(`^\\(${end.head}\\) Bridge AI`).test(await p.title()), "and the window's title the same", [await p.title(), end])
    ok(errors.length === 0, `${phone ? 'phone' : 'computer'}, one count: no page errors`, errors)
    await ctx.close()
  }

  // On a phone: Home is the first of its tabs, and Tools is in More.
  {
    const { ctx, p, errors } = await page(b, `http://127.0.0.1:${port}/?clean=1&m=studio`, { mic: false, phone: true })
    await p.locator('.aic-card button', { hasText: /^Allow$/ }).tap({ timeout: 10000 }).catch(() => {})
    const tabs = await p.locator('.tabbar [role="tab"] .tab-label').allInnerTexts().catch(() => [])
    ok(tabs.map((x) => x.trim()).join('|') === 'Home|Chief|Agents|Meetings|More', 'on a phone, Home is the first tab, then Chief, Agents, Meetings and More', tabs)
    await p.locator('.tabbar button', { hasText: 'Home' }).tap()
    ok(!!(await until(async () => /things need you/.test(await p.locator('.hm-title').innerText().catch(() => '')), 6000)), 'and shows what needs you', await p.locator('.hm').innerText().catch(() => ''))
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    ok(wide <= 1, "Home fits the phone's width", wide)
    await shot(p, `${tag}demo-phone-home`)
    // This Week, a column wide: its line under the total is inside the tile, not cut at its foot.
    // (The tile fills in after Home does: wait for its line.)
    const week = await until(() => p.evaluate(() => {
      const tile = document.querySelector('[data-tile="usage"]')
      const line = tile?.querySelector('.hw p')
      if (!line) return null
      return { line: Math.round(line.getBoundingClientRect().bottom), foot: Math.round(tile.getBoundingClientRect().bottom - parseFloat(getComputedStyle(tile).paddingBottom)), text: line.innerText }
    }).catch(() => null), 6000)
    ok(!!week && week.line <= week.foot + 1, "This Week's line under its total is whole inside its tile on a phone", week)
    // Agents: the spaces' strip leaves out the chief of staff's own space, as the sidebar does.
    await p.locator('.tabbar [role="tab"][data-tab="agents"]').tap()
    await p.waitForSelector('.board-spaces .bspace-chip', { timeout: 6000 }).catch(() => {})
    const chips = await p.$$eval('.board-spaces .bspace-chip', (xs) => xs.map((x) => x.innerText.replace(/\s+/g, ' ').trim()))
    ok(chips.some((c) => /acme-shop/.test(c)) && !chips.some((c) => /Chief of Staff/.test(c)), "Agents' spaces leave out the chief of staff's own space", chips)
    // Today (Search's Add an idea, with Home on): the Ideas field is 16 px, so iOS doesn't zoom into it.
    await p.locator('.search-btn').tap()
    await p.locator('.palette input').fill('Add an idea')
    await p.locator('.pal-item[data-id="a:ideas"]').tap()
    const idea = p.locator('.idea-add input').first()
    await idea.waitFor({ timeout: 6000 }).catch(() => {})
    const ideaPx = await idea.evaluate((e) => parseFloat(getComputedStyle(e).fontSize)).catch(() => 0)
    ok(ideaPx >= 16, "Today's Ideas field is 16 px on a phone, so iOS doesn't zoom into it", ideaPx)
    // Deleted in the demo, and undone there (kept in this tab).
    const ideas = p.locator('.idea'), had = await until(() => ideas.count(), 6000) || 0
    await ideas.first().locator('button[aria-label="Delete"]').tap().catch(() => {})
    const wentAway = await until(async () => await ideas.count() === had - 1, 4000, 50)
    await p.locator('.undo-note button').tap().catch(() => {})
    ok(had > 0 && !!wentAway && !!(await until(async () => await ideas.count() === had && /is back/.test(await p.locator('.undo-note').innerText().catch(() => '')), 4000, 50)), 'an idea deleted in the demo, and back with Undo', [had, await ideas.count()])
    await tapPlace(p, 'tools')
    const tl = p.locator('.tl-page')
    ok(!!(await until(async () => /Merge PDFs/.test(await tl.innerText().catch(() => '')), 6000)), 'More\'s Tools lists the tools', await tl.innerText().catch(() => ''))
    ok((await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1, "Tools fits the phone's width")
    await shot(p, `${tag}demo-phone-tools`)
    ok(errors.length === 0, 'phone: no page errors', errors)
    await ctx.close()
  }

  // Try the demo in the phone apps (a bridgeNative to post to, as the iPhone app gives it): the
  // strip's Pair a computer, the only way back to the start screen, is whole on the screen of every
  // iPhone the app runs on, from the smallest to the largest; the largest keeps the website's link.
  for (const width of [375, 402, 440]) {
    const app = await page(b, `http://127.0.0.1:${port}/`, { width, height: 874, before: (c) => c.addInitScript(() => { window.bridgeNative = { platform: 'ios', post() {} } }) })
    if (width === 402) {
      // In the phone apps, the AI providers are asked about as a phone says it.
      const said = await app.p.locator('.aic-card').innerText({ timeout: 10000 }).catch(() => '')
      ok(/from this phone/.test(said), 'in the phone apps, the demo says what goes from this phone', said)
      // The new install's features are the server's defaults, all of them.
      const features = await app.p.evaluate(() => fetch('api/config').then((r) => r.json()).then((c) => c.features)).catch((e) => e.message)
      ok(sorted(server) === sorted(features), "a new install's features are the server's defaults", { server, features })
    }
    const pair = app.p.locator('.demo-bar button', { hasText: 'Pair a computer' })
    await pair.waitFor({ timeout: 6000 }).catch(() => {})
    const box = await pair.boundingBox().catch(() => null)
    const link = await app.p.locator('.demo-bar a').isVisible().catch(() => false)
    ok(!!box && box.x >= 0 && box.x + box.width <= width, `in the phone apps, ${width} points wide: the demo strip's Pair a computer is all on the screen`, box)
    if (width === 440) ok(link, 'and on the largest iPhone, the link to get Bridge AI is there too')
    if (width === 402) await shot(app.p, `${tag}demo-strip-iphone`)
    await app.ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  await b.close()
  srv.close()
}
process.exit(done().fail ? 1 : 0)
