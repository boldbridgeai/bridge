// Markets and News' sources for tests (markets-api, markets-ui), never the real ones: Yahoo Finance
// at both its addresses, the New York Fed, the Treasury, BLS, Freddie Mac, federalreserve.gov's
// calendar, Hacker News and a few RSS feeds. The server reaches it as BRIDGE_FEEDS_URL: https://host/path
// is asked as /host/path (server/keptfeed.js), so each host can be made slow, down or busy on its own.
//   node feeds.mjs <port>
// Yahoo: /v8/finance/chart/<symbol> (a quote: price, day and year range, volume, 3 months of closes,
// or the range asked: one close a day, a week for 5y, a month for max), /v1/finance/search (symbols
// for a name, headlines for a ticker). A symbol it doesn't know answers 404, as Yahoo's does.
// Prices move by `bump` (POST /_test/bump): an answer after it shows the new ones.
// /_test/host { host, mode, ms, retryAfter }: how one host answers from now on: ok, slow (after ms),
// hang (never: the request waits out its timeout), down (the connection dropped at once), 429 (Too
// Many Requests, Retry-After) or 500. host '*' is every host. /_test/reset: counts back to none,
// every host ok. GET /_test/state: { counts: { 'host path': n }, requests: [{ host, path, at }] }.
import http from 'node:http'

const PORT = Number(process.argv[2])
const modes = new Map() // host -> { mode, ms, retryAfter }
let requests = []
let bump = 0

const DAY = 864e5
// Symbols it knows: [name, price, type, exchange].
const SYMBOLS = {
  '^GSPC': ['S&P 500', 6000, 'INDEX', 'SNP'], '^IXIC': ['NASDAQ Composite', 19000, 'INDEX', 'NIM'], '^DJI': ['Dow Jones Industrial Average', 44000, 'INDEX', 'DJI'],
  'GC=F': ['Gold Dec 26', 3700, 'FUTURE', 'CMX'], 'SI=F': ['Silver Dec 26', 45, 'FUTURE', 'CMX'],
  'BTC-USD': ['Bitcoin USD', 90000, 'CRYPTOCURRENCY', 'CCC'], 'ETH-USD': ['Ethereum USD', 3200, 'CRYPTOCURRENCY', 'CCC'],
  AAPL: ['Apple Inc.', 250, 'EQUITY', 'NMS'], TSLA: ['Tesla, Inc.', 400, 'EQUITY', 'NMS'], MSFT: ['Microsoft Corporation', 480, 'EQUITY', 'NMS'],
}
const NAMES = { apple: 'AAPL', tesla: 'TSLA', microsoft: 'MSFT', bitcoin: 'BTC-USD' }
const priceOf = (s, i = 0) => +(SYMBOLS[s][1] * (1 + 0.001 * Math.sin(i / 3)) + bump).toFixed(2)

function chart(symbol, range, interval) {
  const known = SYMBOLS[symbol]
  if (!known) return [404, { chart: { result: null, error: { code: 'Not Found', description: 'No data found, symbol may be delisted' } } }]
  const days = { '1mo': 30, '3mo': 92, '6mo': 183, ytd: 350, '1y': 365, '5y': 1826, max: 7300 }[range] || 92
  const step = interval === '1wk' ? 7 : interval === '1mo' ? 30 : 1
  const now = Math.floor(Date.now() / 1000)
  const timestamp = []
  const close = []
  for (let d = days; d >= 0; d -= step) { timestamp.push(now - d * 86400); close.push(priceOf(symbol, days - d)) }
  const price = close.at(-1)
  return [200, { chart: { result: [{
    meta: { symbol, shortName: known[0], instrumentType: known[2], exchangeName: known[3], fullExchangeName: known[3], currency: 'USD', regularMarketPrice: price, previousClose: close.at(-2), regularMarketDayHigh: price * 1.01, regularMarketDayLow: price * 0.99, fiftyTwoWeekHigh: price * 1.2, fiftyTwoWeekLow: price * 0.8, regularMarketVolume: 1234567, regularMarketTime: now },
    timestamp, indicators: { quote: [{ close }] },
  }], error: null } }]
}

function search(q, quotesCount, newsCount) {
  const key = q.toLowerCase()
  const hits = Object.keys(SYMBOLS).filter((s) => s.toLowerCase().startsWith(key) || SYMBOLS[s][0].toLowerCase().includes(key) || NAMES[key] === s)
  const quotes = quotesCount ? hits.slice(0, quotesCount).map((s) => ({ symbol: s, shortname: SYMBOLS[s][0], exchDisp: SYMBOLS[s][3], quoteType: SYMBOLS[s][2] })) : []
  const news = newsCount ? Array.from({ length: Math.min(newsCount, 3) }, (_, i) => ({
    uuid: `${q}-${i}`, title: `${q} headline ${i + 1}`, publisher: 'Stand-in Wire', link: `https://news.example.com/${encodeURIComponent(q)}/${i}`,
    providerPublishTime: Math.floor(Date.now() / 1000) - i * 3600, relatedTickers: [q],
    // (The first one's small picture where Yahoo keeps them, the second's somewhere else.)
    ...(i < 2 ? { thumbnail: { resolutions: [{ url: `https://${i ? 'elsewhere.example' : 's.yimg.com'}/uu/${i}.png`, width: 140, height: 140 }] } } : {}),
  })) : []
  return [200, { quotes, news }]
}

const iso = (ms) => new Date(ms).toISOString().slice(0, 10)
const mdy = (ms) => { const d = new Date(ms); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}` }

function answer(host, p, q, body) {
  if (/finance\.yahoo\.com$/.test(host)) {
    const c = /^\/v8\/finance\/chart\/([^/]+)$/.exec(p)
    if (c) return chart(decodeURIComponent(c[1]), q.get('range'), q.get('interval'))
    if (p === '/v1/finance/search') return search(q.get('q') || '', Number(q.get('quotesCount') || 0), Number(q.get('newsCount') || 0))
  }
  if (host === 'markets.newyorkfed.org' && p === '/api/rates/unsecured/effr/search.json') {
    const refRates = []
    for (let d = 0; d < 400; d += 1) {
      const t = Date.now() - d * DAY
      const before = d > 100 // a cut of 25 bp a hundred days ago
      refRates.push({ effectiveDate: iso(t), type: 'EFFR', percentRate: before ? 4.33 : 4.08, targetRateFrom: before ? 4.25 : 4.0, targetRateTo: before ? 4.5 : 4.25 })
    }
    return [200, { refRates }]
  }
  if (host === 'home.treasury.gov' && /\/daily-treasury-rates\.csv\/\d{4}\/all$/.test(p)) {
    const year = Number(/(\d{4})\/all$/.exec(p)[1])
    const lines = ['Date,"1 Mo","2 Yr","10 Yr","30 Yr"']
    for (let d = 0; d < 366; d++) {
      const t = Date.UTC(year, 0, 1) + d * DAY
      if (t > Date.now() || new Date(t).getUTCFullYear() !== year) continue
      lines.push(`${mdy(t).split('/').map((x, i) => (i < 2 ? x.padStart(2, '0') : x)).join('/')},4.30,3.90,${(4.1 + bump / 100).toFixed(2)},4.70`)
    }
    return [200, [lines[0], ...lines.slice(1).reverse()].join('\n'), 'text/csv']
  }
  if (host === 'api.bls.gov' && p === '/publicAPI/v1/timeseries/data/') {
    const want = JSON.parse(body || '{}')
    const series = (want.seriesid || []).map((id) => {
      const data = []
      const now = new Date()
      for (let m = 0; m < 36; m++) {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1 - m, 1))
        data.push({ year: String(d.getUTCFullYear()), period: `M${String(d.getUTCMonth() + 1).padStart(2, '0')}`, value: String(id === 'LNS14000000' ? 4.1 : (300 * 1.03 ** ((35 - m) / 12)).toFixed(3)) })
      }
      return { seriesID: id, data }
    })
    return [200, { status: 'REQUEST_SUCCEEDED', message: [], Results: { series } }]
  }
  if (host === 'www.freddiemac.com' && p === '/pmms/docs/PMMS_history.csv') {
    const lines = ['date,pmms30,pmms30p,pmms15,pmms15p']
    for (let w = 120; w >= 0; w--) lines.push(`${mdy(Date.now() - w * 7 * DAY)},${(6.2 + (w % 5) / 100).toFixed(2)},,${(5.5).toFixed(2)},`)
    return [200, lines.join('\n'), 'text/csv']
  }
  if (host === 'www.federalreserve.gov' && p === '/monetarypolicy/fomccalendars.htm') {
    const next = new Date(Date.now() + 20 * DAY)
    const month = next.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })
    const html = `<html><body><h4>${next.getUTCFullYear()} FOMC Meetings</h4><div class="fomc-meeting__month col"><strong>${month}</strong></div><div class="fomc-meeting__date col">${next.getUTCDate()}-${next.getUTCDate()}*</div></body></html>`
    return [200, html, 'text/html']
  }
  if (host === 'hn.algolia.com' && p === '/api/v1/search') {
    return [200, { hits: Array.from({ length: 5 }, (_, i) => ({ objectID: String(100 + i), title: `HN story ${i + 1}`, url: `https://news.example.com/hn/${i}`, created_at: new Date(Date.now() - i * 3600e3).toISOString(), points: 100 - i, num_comments: 10 + i })) }]
  }
  // Any other address: an RSS feed of three items, named after its host and path.
  if (/\.xml$|\/feed\/?$|\/rss/.test(p)) {
    const items = Array.from({ length: 3 }, (_, i) => `<item><title>${host}${p} item ${i + 1}</title><link>https://news.example.com${p}/${i}</link><pubDate>${new Date(Date.now() - i * 3600e3).toUTCString()}</pubDate><description>About ${i + 1}</description></item>`).join('')
    return [200, `<?xml version="1.0"?><rss><channel><title>${host}</title>${items}</channel></rss>`, 'application/rss+xml']
  }
  return [404, { error: 'not here' }]
}

const json = (res, status, o) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) }

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x')
  let body = ''
  req.on('data', (c) => { body += c })
  req.on('end', () => {
    if (u.pathname.startsWith('/_test/')) {
      const what = u.pathname.slice(7)
      const o = body ? JSON.parse(body) : {}
      if (what === 'state') return json(res, 200, { counts: requests.reduce((m, r) => ({ ...m, [`${r.host} ${r.path}`]: (m[`${r.host} ${r.path}`] || 0) + 1 }), {}), requests })
      if (what === 'reset') { requests = []; modes.clear(); return json(res, 200, { ok: true }) }
      if (what === 'bump') { bump += 1; return json(res, 200, { bump }) }
      if (what === 'host') { modes.set(o.host, { mode: o.mode || 'ok', ms: o.ms || 0, retryAfter: o.retryAfter }); return json(res, 200, { ok: true }) }
      return json(res, 404, { error: 'no such control' })
    }
    const [, host, ...rest] = u.pathname.split('/')
    const p = `/${rest.join('/')}`
    requests.push({ host, path: p, query: u.search, at: Date.now() })
    const m = modes.get(host) || modes.get('*') || { mode: 'ok' }
    if (m.mode === 'hang') return // never answers: the request waits out its own timeout
    if (m.mode === 'down') return req.socket.destroy()
    if (m.mode === '429') { res.writeHead(429, { 'content-type': 'text/plain', ...(m.retryAfter ? { 'retry-after': String(m.retryAfter) } : {}) }); return res.end('Too Many Requests') }
    if (m.mode === '500') { res.writeHead(500, { 'content-type': 'text/plain' }); return res.end('Internal Server Error') }
    const send = () => {
      const [status, out, type] = answer(host, p, u.searchParams, body)
      res.writeHead(status, { 'content-type': type || 'application/json' })
      res.end(typeof out === 'string' ? out : JSON.stringify(out))
    }
    if (m.mode === 'slow') setTimeout(send, m.ms)
    else send()
  })
}).listen(PORT, '127.0.0.1')
