// Markets and News on the server (server/keptfeed.js, market.js, news.js, macro.js, feeds.js
// Mortgage), with a stand-in for every source (stand-ins/feeds.mjs), never the real ones:
//   Several asking at once while nothing's kept: one load, one request per symbol. Asked again: from
//   what's kept, Yahoo Finance not asked. Yahoo's query2 slow: query1 is asked 1.2 s in and answers,
//   and is asked first after. One not answering at all, and one dropping the connection: the other
//   answers. Both answering 429: the last prices at once, said to be from before (stale, when, why),
//   nothing asked again straight away, the log line with its timings; answering again: fresh.
//   The watchlist: search, add (one quote asked, the list has it at once), move up and down, remove
//   (none asked), a ticker Yahoo doesn't know, and adding while Yahoo can't be reached: said.
//   A symbol's chart in each range, several asking at once (one request), kept. Headlines for the
//   watchlist (futures by their ETF), one symbol's that can't come: the rest, and which didn't.
//   Rates from the New York Fed, the Treasury and BLS, and BLS failing: its figures from before, the
//   rest fresh, said. Mortgage rates from Freddie Mac. News with one feed never answering: still
//   loading, said, then every other feed's headlines and that one named.
//   Nothing kept and Yahoo not answering: the brief doesn't wait for it, Markets says it's still
//   loading, then that it couldn't reach Yahoo, and why. After a restart with what was kept an hour
//   ago: those prices at once with their time, then said to be from before.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startFeeds, checks, until, sleep } from '../lib/harness.mjs'

const { ok, done } = checks('markets-api')
const Y1 = 'query1.finance.yahoo.com'
const Y2 = 'query2.finance.yahoo.com'
const NEWS = { sections: [
  { id: 'tech', label: 'Tech', feeds: [{ name: 'Hacker News', url: 'hn:front_page' }, { name: 'Fast Feed', url: 'https://fast.feeds.test/rss.xml' }, { name: 'Slow Feed', url: 'https://slow.feeds.test/rss.xml' }] },
  { id: 'markets', label: 'Markets', feeds: [{ name: 'Wire', url: 'https://wire.feeds.test/feed/' }] },
] }

const feeds = await startFeeds()
const kits = []
const start = async (name) => { const k = await startKit(name, { env: { BRIDGE_FEEDS_URL: feeds.url }, config: { news: NEWS } }); kits.push(k); return k }
const asker = (kit) => async (p, { method, body } = {}) => {
  const t0 = Date.now()
  const r = await fetch(`${kit.url}/api${p}`, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  return { status: r.status, j: await r.json().catch(() => ({})), ms: Date.now() - t0 }
}
const reqs = async (re = /./) => (await feeds.state()).requests.filter((r) => re.test(`${r.host}${r.path}`))
const charts = () => reqs(/\/v8\/finance\/chart\//)

try {
  const kit = await start('markets-api')
  const ask = asker(kit)

  // ---------- quotes: one load for everyone, then kept ----------
  await feeds.reset()
  const five = await Promise.all(Array.from({ length: 5 }, () => ask('/market')))
  ok(five.every((x) => x.status === 200 && x.j.indices.length === 3 && x.j.watchlist.length === 4 && x.j.watchlist.every((q) => q.price > 0)), 'nothing kept, five asking at once: each gets the 3 indices and the 4 on the watchlist, with prices', five.map((x) => [x.status, x.j.error]))
  ok((await charts()).length === 7, 'and Yahoo Finance was asked once for each of the 7 symbols: one load for all five', (await charts()).length)
  ok(Math.max(...five.map((x) => x.ms)) < 3000, 'in under 3 s', five.map((x) => x.ms))
  ok(five[0].j.source === 'Yahoo Finance' && !!Date.parse(five[0].j.fetchedAt) && five[0].j.stale === false && !five[0].j.error, 'said to be from Yahoo Finance, with when, and not stale', five[0].j)
  ok(five[0].j.indices[0].name === 'S&P 500' && five[0].j.indices[0].links.google === 'https://www.google.com/finance/quote/.INX:INDEXSP' && five[0].j.watchlist.find((q) => q.symbol === 'BTC-USD')?.links.yahoo === 'https://finance.yahoo.com/quote/BTC-USD', 'indices by their names in settings; each with its Google Finance and Yahoo links', five[0].j.indices[0])

  await feeds.reset()
  const warm = await ask('/market')
  ok(warm.status === 200 && warm.ms < 500 && !(await reqs()).length, 'asked again: answered from what\'s kept, Yahoo Finance not asked', warm.ms)

  // ---------- one address slow, down or dropping the connection ----------
  await feeds.reset()
  await feeds.host(Y2, 'slow', { ms: 4000 })
  const slow = await ask('/market?refresh=1')
  ok(slow.status === 200 && !slow.j.stale && slow.ms < 3000, 'query2 slow (4 s): a refresh still comes in under 3 s', slow.ms)
  ok((await charts()).filter((r) => r.host === Y1).length === 7, 'from query1, asked too 1.2 s in', (await charts()).map((r) => r.host))
  await feeds.reset()
  await ask('/market?refresh=1')
  ok((await charts()).every((r) => r.host === Y1), 'and the next refresh asks query1 first, the one that answered last', (await charts()).map((r) => r.host))

  await feeds.reset()
  await feeds.host(Y1, 'hang')
  const dead = await ask('/market?refresh=1')
  ok(dead.status === 200 && !dead.j.stale && dead.ms < 3500, 'query1 not answering at all: a refresh comes in under 3.5 s, from query2', dead.ms)

  await feeds.reset()
  await feeds.host(Y2, 'down')
  const drop = await ask('/market?refresh=1')
  ok(drop.status === 200 && !drop.j.stale && drop.ms < 1500, 'query2 dropping the connection: query1 asked straight away (under 1.5 s)', drop.ms)

  // ---------- Yahoo Finance answering 429: what's kept, said to be from before ----------
  await feeds.reset()
  const was = (await ask('/market')).j.fetchedAt
  await feeds.host('*', '429', { retryAfter: 60 })
  const busy = await ask('/market?refresh=1')
  ok(busy.status === 200 && busy.j.stale === true && /answered 429/.test(busy.j.error || '') && busy.j.fetchedAt === was && busy.j.watchlist.every((q) => q.price > 0), 'Yahoo Finance answering 429 at both addresses: the last prices, said to be from before (stale, its time, why)', busy.j)
  ok(busy.ms < 2000, 'in under 2 s', busy.ms)
  const asked = (await reqs()).length
  const again = await ask('/market')
  ok(again.status === 200 && again.j.stale && (await reqs()).length === asked && again.ms < 300, 'asked again straight away: the same, at once, and Yahoo Finance not asked again yet', [again.ms, (await reqs()).length - asked])
  ok(/^Markets: couldn't refresh market from Yahoo Finance after \d+(\.\d)? m?s: .*answered 429.*; showing \d{4}-/m.test(kit.log()), 'the server log says so: how long it took, why, and what\'s shown', kit.log().split('\n').filter((l) => /^Markets/.test(l)))
  await feeds.reset()
  await feeds.bump()
  const back = await ask('/market?refresh=1')
  ok(back.status === 200 && !back.j.stale && !back.j.error && Date.parse(back.j.fetchedAt) > Date.parse(was) && back.j.indices[0].price !== busy.j.indices[0].price, 'Try again once it answers: the new prices, not stale', back.j.indices[0])
  ok(/^Markets: Yahoo Finance answering again/m.test(kit.log()), 'and the log says it\'s answering again')

  // ---------- the watchlist ----------
  await feeds.reset()
  const found = await ask('/market/search?q=apple')
  ok(found.status === 200 && found.j.results?.[0]?.symbol === 'AAPL' && found.j.results[0].name === 'Apple Inc.', 'search: "apple" finds AAPL', found.j)
  await feeds.reset()
  const add = await ask('/market/watchlist', { body: { symbol: 'aapl' } })
  ok(add.status === 200 && add.j.symbols.at(-1) === 'AAPL' && add.j.added === 'Apple Inc.' && !('quote' in add.j), 'add AAPL: it\'s on the list', add.j)
  const afterAdd = await ask('/market')
  ok(afterAdd.j.watchlist.at(-1)?.symbol === 'AAPL' && afterAdd.j.watchlist.at(-1).price > 0 && afterAdd.j.watchlist.length === 5, 'and Markets shows it, with its price, at once', afterAdd.j.watchlist.map((q) => q.symbol))
  ok((await reqs()).map((r) => r.path).join() === '/v8/finance/chart/AAPL', 'one request to Yahoo Finance for it (its quote): no other quote asked for again', (await reqs()).map((r) => r.path))
  await feeds.reset()
  const up = await ask('/market/watchlist/AAPL/move', { body: { dir: 'up' } })
  const afterUp = await ask('/market')
  const down = await ask('/market/watchlist/ETH-USD/move', { body: { dir: 'down' } })
  const afterDown = await ask('/market')
  ok(up.j.symbols.at(-2) === 'AAPL' && afterUp.j.watchlist.at(-2).symbol === 'AAPL' && afterUp.j.watchlist.at(-2).price > 0 && down.j.symbols.at(-1) === 'ETH-USD' && afterDown.j.watchlist.at(-1).symbol === 'ETH-USD', 'move up and down: the list in its new order, prices and all', afterDown.j.watchlist.map((q) => q.symbol))
  const rm = await ask('/market/watchlist/AAPL', { method: 'DELETE' })
  const afterRm = await ask('/market')
  ok(!rm.j.symbols.includes('AAPL') && !afterRm.j.watchlist.some((q) => q.symbol === 'AAPL') && afterRm.j.watchlist.length === 4, 'remove: gone', afterRm.j.watchlist.map((q) => q.symbol))
  ok(!(await reqs()).length && [up, afterUp, down, afterDown, rm, afterRm].every((x) => x.ms < 500), 'moving and removing ask Yahoo Finance nothing, and each answers at once', [(await reqs()).length, [up, afterUp, down, afterDown, rm, afterRm].map((x) => x.ms)])
  const unknown = await ask('/market/watchlist', { body: { symbol: 'ZZZZ' } })
  ok(unknown.status === 404 && unknown.j.code === 'noSuchSymbol' && !(await ask('/market')).j.watchlist.some((q) => q.symbol === 'ZZZZ'), 'a ticker Yahoo Finance doesn\'t know: said (noSuchSymbol), not added', unknown.j)
  await feeds.host('*', 'down')
  const off = await ask('/market/watchlist', { body: { symbol: 'TSLA' } })
  ok(off.status === 502 && off.j.code === 'feedDown' && off.ms < 2000 && !(await ask('/market')).j.watchlist.some((q) => q.symbol === 'TSLA'), 'adding while Yahoo Finance can\'t be reached: said at once (feedDown), nothing added', [off.status, off.j, off.ms])
  await feeds.reset()
  await ask('/market?refresh=1') // (Try again: both addresses asked again)

  // ---------- a symbol's chart ----------
  await feeds.reset()
  const ranges = ['1mo', '60d', '3mo', '6mo', 'ytd', '1y', '5y', 'max']
  const hist = await Promise.all(ranges.map((r) => ask(`/market/history?symbol=AAPL&range=${r}`)))
  ok(hist.every((h, i) => h.status === 200 && h.j.range === ranges[i] && h.j.points.length > 1 && h.j.points.every((p) => p.t && p.c > 0)), 'a chart in each range: 1mo, 60d, 3mo, 6mo, ytd, 1y, 5y, max', hist.map((h) => [h.status, h.j.points?.length]))
  ok(hist[1].j.points.length < hist[2].j.points.length && hist[1].j.points[0].t >= Date.now() - 61 * 864e5, '60d: the last 60 days of the 3 months', [hist[1].j.points.length, hist[2].j.points.length])
  await feeds.reset()
  const same = await Promise.all(Array.from({ length: 4 }, () => ask('/market/history?symbol=MSFT&range=1y')))
  ok(same.every((h) => h.status === 200 && h.j.points.length > 100) && (await reqs()).length === 1, 'four asking for one chart at once: one request', (await reqs()).length)
  await feeds.reset()
  await ask('/market/history?symbol=MSFT&range=1y')
  ok(!(await reqs()).length, 'asked again: kept, not asked', (await reqs()).length)
  ok((await ask('/market/history?symbol=AAPL&range=2d')).status === 400, 'a range there isn\'t: refused')

  // ---------- headlines for the watchlist ----------
  await feeds.reset()
  const hl = await Promise.all(Array.from({ length: 3 }, () => ask('/market/news?symbols=GC%3DF,BTC-USD')))
  ok(hl.every((x) => x.status === 200 && x.j.items.length >= 6 && x.j.items.every((n) => n.title && n.url && n.symbols.length)), 'headlines for the watchlist, each tagged with its symbols', hl.map((x) => x.j.items?.length))
  const thumbs = hl[0].j.items.map((n) => n.thumb).filter(Boolean)
  ok(thumbs.length === 2 && thumbs.every((x) => x.startsWith('https://s.yimg.com/')), 'a small picture beside one only from where Yahoo Finance keeps them, the one other place the page may load one from', thumbs)
  const searches = await reqs(/\/v1\/finance\/search/)
  ok(searches.length === 2 && searches.some((r) => /q=GLD/.test(r.query)) && searches.some((r) => /q=Bitcoin/.test(r.query)), 'three asking at once: one search per symbol (gold by its ETF, bitcoin by name)', searches.map((r) => r.query))
  await feeds.host('*', 'down')
  const partly = await ask('/market/news?symbols=GC%3DF,TSLA')
  ok(partly.status === 200 && partly.j.items.length >= 3 && partly.j.failed?.join() === 'TSLA', 'one symbol\'s headlines can\'t come: the others\' kept ones, and which didn\'t', partly.j.failed)
  const none = await ask('/market/news?symbols=MSFT')
  ok(none.status === 502 && none.j.code === 'feedDown', 'none can: said (feedDown)', none.j)
  await feeds.reset()
  await ask('/market?refresh=1')

  // ---------- rates and mortgage ----------
  await feeds.reset()
  const mac = await ask('/macro')
  const f = mac.j.fed
  ok(mac.status === 200 && f.upper === 4.25 && f.lower === 4 && f.effective === 4.08 && f.lastMove?.bps === -25 && !!f.next?.label && mac.j.treasury.t10 > 4 && mac.j.treasury.t2 === 3.9 && Math.abs(mac.j.inflation.yoy - 3) < 0.2 && mac.j.jobs.unemployment === 4.1, 'Rates & Economy: the Fed\'s range and its last move, the next FOMC meeting, the 2- and 10-year yields, inflation and unemployment', { fed: { ...f, history: f.history?.length, meetings: undefined }, t: mac.j.treasury.t10, cpi: mac.j.inflation.yoy, jobs: mac.j.jobs.unemployment })
  const agencies = new Set((await reqs()).map((r) => r.host))
  ok(['markets.newyorkfed.org', 'home.treasury.gov', 'api.bls.gov', 'www.federalreserve.gov'].every((h) => agencies.has(h)) && (await reqs(/home\.treasury\.gov/)).length === 2, 'from the New York Fed, the Treasury (this year and last), BLS and federalreserve.gov', [...agencies])
  await feeds.host('api.bls.gov', '500')
  const mac2 = await ask('/macro?refresh=1')
  ok(mac2.status === 200 && mac2.j.failed?.join() === 'BLS' && mac2.j.inflation.yoy === mac.j.inflation.yoy && mac2.j.jobs.unemployment === 4.1 && !mac2.j.stale, 'BLS failing: inflation and unemployment as BLS gave them last, the rest fresh, and it says which', mac2.j.failed)
  ok(/^Rates: 1 of 4 sources didn't answer \(\d+(\.\d)? m?s\): BLS: api\.bls\.gov answered 500/m.test(kit.log()), 'and the log line says which and why', kit.log().split('\n').filter((l) => /^Rates/.test(l)))
  await feeds.reset()
  const mo = await ask('/mortgage')
  ok(mo.status === 200 && mo.j.latest.fixed30 >= 6.2 && mo.j.latest.fixed15 === 5.5 && /^\d{4}-\d{2}-\d{2}$/.test(mo.j.latest.date) && mo.j.history.length > 100 && mo.j.yearAgo && mo.j.source === 'Freddie Mac PMMS', 'Mortgage: Freddie Mac\'s weekly rates, its history and a year ago', mo.j.latest)

  // ---------- news, one feed never answering ----------
  await feeds.reset()
  await feeds.host('slow.feeds.test', 'hang')
  const n1 = await ask('/news')
  ok(n1.status === 503 && n1.j.code === 'feedLoading' && n1.ms < 6000, 'News, one feed not answering: says it\'s still loading (in 5 s), not a long wait', [n1.status, n1.j, n1.ms])
  const n2 = await until(async () => { const x = await ask('/news'); return x.status === 200 ? x : null }, 12000, 1000)
  const tech = n2?.j.sections?.find((s) => s.id === 'tech')
  ok(!!tech && tech.items.some((i) => i.source === 'Hacker News') && tech.items.some((i) => i.source === 'Fast Feed') && tech.failed.join() === 'Slow Feed' && n2.j.sections.find((s) => s.id === 'markets')?.items.length === 3, 'then every other feed\'s headlines, and that one named as unreachable', n2?.j.sections?.map((s) => [s.id, s.items.length, s.failed]))
  ok(/^News: 1 of 4 feeds didn't answer \(8\.\d s\): Slow Feed: slow\.feeds\.test didn't answer in 8\.0 s/m.test(kit.log()), 'and the log line, with its timing', kit.log().split('\n').filter((l) => /^News/.test(l)))
  await feeds.reset()

  // ---------- after a restart: what was kept an hour ago, at once ----------
  await feeds.host(Y1, 'hang')
  await feeds.host(Y2, 'hang')
  const hourAgo = Date.now() - 3600e3
  await kit.restart(() => {
    const file = path.join(kit.data, 'cache', 'feeds', 'market.json')
    const j = JSON.parse(fs.readFileSync(file, 'utf8'))
    fs.writeFileSync(file, JSON.stringify({ ...j, at: hourAgo }))
  })
  const s1 = await ask('/market')
  ok(s1.status === 200 && s1.ms < 1500 && s1.j.watchlist.length === 4 && s1.j.watchlist.every((q) => q.price > 0) && Date.parse(s1.j.fetchedAt) === hourAgo && s1.j.refreshing === true, 'restarted, Yahoo Finance not answering: the prices kept an hour ago, at once, with that time, and a refresh under way', [s1.status, s1.ms, s1.j.fetchedAt, s1.j.refreshing])
  await sleep(7000)
  const s2 = await ask('/market')
  ok(s2.status === 200 && s2.j.stale === true && /didn't answer in 5\.0 s/.test(s2.j.error || '') && Date.parse(s2.j.fetchedAt) === hourAgo && s2.ms < 500, 'once that refresh fails: still those prices, said to be from then, and why', [s2.j.stale, s2.j.error, s2.ms])
  await feeds.reset()

  // ---------- nothing kept and Yahoo not answering ----------
  await feeds.host(Y1, 'hang')
  await feeds.host(Y2, 'hang')
  const fresh = await start('markets-api-cold')
  const ask2 = asker(fresh)
  const brief = await ask2('/brief?unit=f&primary=claude')
  ok(brief.status === 200 && brief.ms < 3500 && !brief.j.lines.some((l) => l.key === 'market'), 'the brief doesn\'t wait for Yahoo Finance: it comes without the market line (under 3.5 s)', [brief.ms, brief.j.lines?.map((l) => l.key)])
  const c1 = await ask2('/market')
  ok(c1.status === 503 && c1.j.code === 'feedLoading' && c1.ms < 5000, 'Markets, nothing kept yet: says it\'s still loading (feedLoading), in under 5 s', [c1.status, c1.j, c1.ms])
  const c2 = await until(async () => { const x = await ask2('/market'); return x.status === 502 ? x : null }, 10000, 500)
  ok(c2?.j.code === 'feedDown' && /didn't answer in 5\.0 s/.test(c2.j.error), 'then that it couldn\'t reach Yahoo Finance (feedDown), and why', c2?.j)
  ok(/^Markets: couldn't refresh market from Yahoo Finance after \d+\.\d s: .*didn't answer in 5\.0 s.*; nothing to show yet/m.test(fresh.log()), 'the log line: how long, why, nothing to show yet', fresh.log().split('\n').filter((l) => /^Markets/.test(l)))
} finally {
  for (const k of kits) k.stop()
  feeds.stop()
}
process.exit(done().fail ? 1 : 0)
