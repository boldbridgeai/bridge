// Today › Markets & News in the browser named by BRIDGE_TEST_BROWSER, with a stand-in for every
// source (stand-ins/feeds.mjs), never the real ones:
//   The indices and the watchlist with their prices, asked for once; Rates & Economy, Mortgage and
//   Headlines; the watchlist's headlines. A symbol: its chart in each range (the change over it),
//   its Google Finance and Yahoo links, its headlines. Editing the watchlist: search and add, move
//   up, remove: each edit asks for the list once, and Yahoo Finance for no quote again but the one
//   added. Yahoo answering 429: "Couldn't reach Yahoo Finance; showing" its time, the prices still
//   there, and Try again bringing the new ones. A range that can't load: said, no chart under its
//   name, and Try again draws it. On a 390 px phone: Today › Markets, nothing wider than the screen.
import { startKit, startFeeds, checks, until, browser, page, shot, noServiceWorker, withoutCutOff } from '../lib/harness.mjs'

const { ok, done } = checks('markets-ui')
const NEWS = { sections: [
  { id: 'tech', label: 'Tech', feeds: [{ name: 'Hacker News', url: 'hn:front_page' }, { name: 'Fast Feed', url: 'https://fast.feeds.test/rss.xml' }] },
  { id: 'markets', label: 'Markets', feeds: [{ name: 'Wire', url: 'https://wire.feeds.test/feed/' }] },
] }
const LAYOUT = { railW: 232, railOpen: true, dockW: 380, dockMin: false, boardH: 280, boardMin: false, sideW: 560, max: 'dock', todayOpen: true }

const feeds = await startFeeds()
let kit = null
let b = null
const tag = process.env.BRIDGE_TEST_BROWSER === 'webkit' ? 'webkit-' : ''
// (page() turns these away for every other test; here they reach the kit, and its stand-in sources.)
const letThrough = async (c) => { await noServiceWorker(c); await c.route(/\/api\/(market|macro|news|mortgage)(\/|\?|$)/, (r) => r.continue()) }
const chartsAsked = async () => (await feeds.state()).requests.filter((r) => r.path.startsWith('/v8/finance/chart/')).map((r) => decodeURIComponent(r.path.split('/').pop()))
const prices = (p) => p.locator('.q-row .q-price .num').allInnerTexts()
const pages = []

try {
  kit = await startKit('markets-ui', { env: { BRIDGE_FEEDS_URL: feeds.url }, config: { news: NEWS } })
  ;({ b } = await browser())
  await kit.api('/setup', { name: 'Tester' }) // (past the first-run setup)
  // ---------- everything there, asked for once ----------
  const asked = []
  const { p, errors, ctx } = await page(b, kit.url, { width: 1440, height: 900, store: { 'cc-layout': LAYOUT, 'cc-today-tab': 'markets' }, before: async (c) => { await letThrough(c); c.on('request', (r) => { if (/\/api\/market(\?|$)/.test(new URL(r.url()).pathname + new URL(r.url()).search.slice(0, 1))) asked.push(r.url()) }) } })
  pages.push(ctx)
  const card = p.locator('#card-trend')
  await until(async () => (await card.locator('.q-row .q-price').count()) === 4, 20000)
  ok((await card.locator('.idx').count()) === 3 && (await card.locator('.q-row .q-price').count()) === 4, 'Markets: the 3 indices and the 4 on the watchlist, with prices', await card.innerText())
  ok((await card.locator('.idx-name').allInnerTexts()).join('|') === 'S&P 500|NASDAQ|DOW', 'indices by their names in settings', await card.locator('.idx-name').allInnerTexts())
  ok(asked.length === 1, 'the list asked for once', asked)
  await until(async () => (await p.locator('.rate-tile').count()) >= 5, 15000)
  const rates = await p.locator('.rates').innerText()
  ok((await p.locator('.rate-tile').count()) === 5 && /4\.00–4\.25%/.test(rates) && /Next FOMC/.test(rates) && /New York Fed, U\.S\. Treasury, BLS/.test(rates), 'Rates & Economy: the Fed\'s range, the next FOMC meeting, Treasury, mortgage, inflation and unemployment, from the agencies', rates)
  ok(!!(await until(() => p.locator('#card-home').getByText('30-yr avg').isVisible(), 10000)), 'Mortgage: its card with the 30-year average')
  ok(!!(await until(async () => (await p.locator('.hl-list li').count()) >= 5, 10000)) && /From Hacker News, Fast Feed\./.test(await p.locator('.newsv').innerText()), 'Headlines: Hacker News and the feed, and where they\'re from', await p.locator('.newsv').innerText())
  ok(!!(await until(async () => (await card.locator('.mk-news .news li').count()) > 0, 10000)), 'and headlines for the watchlist')
  ok(!(await p.locator('.feed-note').count()), 'all answered: no note anywhere', await p.locator('.feed-note').allInnerTexts())
  await shot(p, `${tag}markets-1440`)

  // ---------- a symbol: chart in each range, links, headlines ----------
  const btc = card.locator('.q-row', { hasText: 'BTC' })
  await btc.locator('.q-main').click()
  const detail = btc.locator('.q-detail')
  await detail.waitFor({ timeout: 8000 })
  const ranges = ['30D', '60D', '3M', '6M', 'YTD', '1Y', '5Y', 'Max']
  const drawn = []
  for (const r of ranges) {
    await detail.getByRole('tab', { name: r, exact: true }).click()
    const shown = await until(async () => (await detail.locator('.pchart .pline').count()) === 1 && new RegExp(`over ${r}`).test(await detail.locator('.q-range-chg').innerText().catch(() => '')), 8000)
    drawn.push(`${r}:${!!shown}`)
  }
  ok(drawn.every((x) => x.endsWith('true')), 'its chart in each range, with the change over it', drawn)
  const links = await detail.locator('.q-links a').evaluateAll((as) => as.map((a) => a.href))
  ok(links.join(' ') === 'https://www.google.com/finance/quote/BTC-USD https://finance.yahoo.com/quote/BTC-USD', 'its Google Finance and Yahoo links', links)
  ok(!!(await until(async () => (await detail.locator('.news li').count()) === 3, 8000)), 'and its headlines')
  await btc.locator('.q-main').click()

  // ---------- editing the watchlist ----------
  await feeds.reset()
  asked.length = 0
  await card.getByRole('button', { name: 'Edit watchlist' }).click()
  await card.locator('.add-ticker input').fill('apple')
  const pick = card.locator('.add-results button', { hasText: 'AAPL' })
  await pick.waitFor({ timeout: 8000 })
  await pick.click()
  ok(!!(await until(async () => (await card.locator('.q-row').count()) === 5 && /AAPL/.test(await card.locator('.q-row').last().innerText()) && /\d/.test(await card.locator('.q-row').last().locator('.num').innerText().catch(() => '')), 8000)), 'search "apple", pick AAPL: it\'s on the watchlist, with its price', await card.locator('.q-row .q-sym').allInnerTexts())
  await card.locator('.q-row').last().getByRole('button', { name: 'Move up' }).click()
  ok(!!(await until(async () => (await card.locator('.q-row .q-sym').allInnerTexts()).at(-2) === 'AAPL', 5000)), 'move up: one place higher', await card.locator('.q-row .q-sym').allInnerTexts())
  await card.getByRole('button', { name: 'Remove AAPL' }).click()
  ok(!!(await until(async () => (await card.locator('.q-row').count()) === 4 && !(await card.locator('.q-row .q-sym').allInnerTexts()).includes('AAPL'), 5000)), 'remove: gone')
  ok(asked.length === 3 && asked.every((u) => !/refresh=1/.test(u)), 'each edit asked for the list once, from what the server keeps (never a refresh of every quote)', asked)
  ok((await chartsAsked()).join() === 'AAPL', 'and Yahoo Finance was asked for no quote but AAPL\'s', await chartsAsked())
  await card.getByRole('button', { name: 'Edit watchlist' }).click()

  // ---------- Yahoo Finance answering 429 ----------
  const before = await prices(p)
  await feeds.host('*', '429', { retryAfter: 60 })
  await card.locator('.mk-tools').getByRole('button', { name: 'Refresh' }).click()
  const note = card.locator('.feed-note')
  ok(!!(await until(async () => /Couldn't reach Yahoo Finance; showing \d{1,2}:\d{2}/.test(await note.innerText().catch(() => '')), 10000)), 'Yahoo Finance answering 429: "Couldn\'t reach Yahoo Finance; showing" the time of the prices shown', await note.innerText().catch(() => null))
  ok((await prices(p)).join() === before.join() && (await card.locator('.idx').count()) === 3, 'and those prices are still there', await prices(p))
  await shot(p, `${tag}markets-yahoo-429`)
  await feeds.reset()
  await feeds.bump()
  await note.getByRole('button', { name: 'Try again' }).click()
  ok(!!(await until(async () => !(await note.count()) && (await prices(p)).join() !== before.join(), 10000)), 'Try again once it answers: the note gone, the new prices', await prices(p))

  // ---------- a chart range that can't load ----------
  const eth = card.locator('.q-row', { hasText: 'ETH' })
  await eth.locator('.q-main').click()
  const ed = eth.locator('.q-detail')
  await ed.waitFor({ timeout: 8000 })
  await ed.getByRole('tab', { name: '3M', exact: true }).click()
  await feeds.host('*', 'down')
  await ed.getByRole('tab', { name: '5Y', exact: true }).click()
  ok(!!(await until(async () => /Couldn't reach Yahoo Finance\./.test(await ed.locator('.feed-note').innerText().catch(() => '')), 10000)) && !(await ed.locator('.pchart').count()), 'a range that can\'t load: said, and no chart under its name (not the 3 months it had)', await ed.locator('.feed-note').allInnerTexts())
  await feeds.reset()
  await ed.locator('.feed-note').getByRole('button', { name: 'Try again' }).click()
  ok(!!(await until(async () => (await ed.locator('.pchart .pline').count()) === 1 && !(await ed.locator('.feed-note').count()), 10000)), 'Try again: drawn')
  await eth.locator('.q-main').click()
  ok(!withoutCutOff(errors).length, 'no page errors', errors)

  // ---------- a phone ----------
  const ph = await page(b, kit.url, { phone: true, store: { 'cc-today-tab': 'markets' }, before: letThrough })
  pages.push(ph.ctx)
  await ph.p.waitForSelector('.tabbar [role="tab"], .tabbar button', { timeout: 20000 })
  await ph.p.locator('.tabbar button, .tabbar [role="tab"]', { hasText: 'Today' }).first().click().catch(() => {})
  ok(!!(await until(async () => (await ph.p.locator('.m-today .q-row .q-price').count()) === 4 && (await ph.p.locator('.m-today .rate-tile').count()) === 5, 20000)), 'a 390 px phone: Today › Markets, the watchlist and the rates', await ph.p.locator('.m-today').innerText().catch(() => ''))
  const wide = await ph.p.evaluate(() => { const w = window.innerWidth; return [...document.querySelectorAll('.mktv *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > w + 1 }).slice(0, 5).map((e) => `${e.className || e.tagName} ${Math.round(e.getBoundingClientRect().right)}`) })
  ok(!wide.length, 'nothing wider than the screen', wide)
  await shot(ph.p, `${tag}markets-phone-390`)
  ok(!withoutCutOff(ph.errors).length, 'no page errors on the phone', ph.errors)
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  for (const c of pages) await c.close().catch(() => {})
  await b?.close()
  kit?.stop()
  feeds.stop()
}
process.exit(done().fail ? 1 : 0)
