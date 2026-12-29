// Markets: fixed indices from config + an editable watchlist shared by every device.
// Quotes, ranges, symbol search and news all come from Yahoo Finance (no key), at either of its two
// addresses (query2 and query1: the one that answered last first, the other too if it's slow), and
// are kept between asks: each answer comes from what's kept, refreshed in the background
// (keptfeed.js), and a watchlist edit changes what's kept rather than asking for every quote again.
import fs from 'node:fs'
import path from 'node:path'
import { cacheFile, writeFileAtomic } from './paths.js'
import { hosts, kept, say, secs } from './keptfeed.js'
import { NEWS_PICTURES } from './builtpage.js'
import { undoable } from './undoonce.js'

const FILE = cacheFile('watchlist.json')
const UA = 'Mozilla/5.0'
export const SOURCE = 'Yahoo Finance'
const AREA = 'Markets'
const yahoo = hosts(['https://query2.finance.yahoo.com', 'https://query1.finance.yahoo.com'], { timeout: 5000, hedgeMs: 1200, at: 6, headers: { 'User-Agent': UA } })

async function yjson(pathAndQuery, o) {
  const text = await yahoo(pathAndQuery, o)
  try { return JSON.parse(text) } catch { throw new Error(`${SOURCE} answered with something that isn't JSON`) }
}
const down = (e) => Object.assign(new Error(e.message), { code: e.status === 404 ? undefined : 'feedDown', status: 502 })

// ---------- links ----------
const GOOGLE_EXCHANGE = { NMS: 'NASDAQ', NGM: 'NASDAQ', NCM: 'NASDAQ', NAS: 'NASDAQ', NYQ: 'NYSE', ASE: 'NYSEAMERICAN', PCX: 'NYSEARCA', BTS: 'BATS' }
const GOOGLE_INDEX = { '^GSPC': '.INX:INDEXSP', '^IXIC': '.IXIC:INDEXNASDAQ', '^DJI': '.DJI:INDEXDJX', '^RUT': 'RUT:INDEXRUSSELL', '^VIX': 'VIX:INDEXCBOE' }

export function links(symbol, exchange, type) {
  const yahoo = `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}`
  let google = null
  if (GOOGLE_INDEX[symbol]) google = `https://www.google.com/finance/quote/${GOOGLE_INDEX[symbol]}`
  else if (type === 'CRYPTOCURRENCY') google = `https://www.google.com/finance/quote/${symbol}`
  else if (GOOGLE_EXCHANGE[exchange]) google = `https://www.google.com/finance/quote/${symbol}:${GOOGLE_EXCHANGE[exchange]}`
  return { google, yahoo }
}

// ---------- watchlist ----------
function defaults(cfg) {
  const m = cfg.market || {}
  const crypto = (m.crypto || []).map((id) => ({ bitcoin: 'BTC-USD', ethereum: 'ETH-USD', solana: 'SOL-USD' }[id] || id))
  return [...(m.stocks || []).map(([s]) => s), ...(m.metals || []).map(([s]) => s), ...crypto]
}

export function readWatchlist(cfg) {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')).symbols } catch { return defaults(cfg) }
}

function writeWatchlist(symbols) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true })
  writeFileAtomic(FILE, JSON.stringify({ symbols, updatedAt: new Date().toISOString() }, null, 2))
}

// ---------- quotes ----------
async function quote(symbol, o) {
  const d = await yjson(`/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=3mo`, o)
  const r = d.chart?.result?.[0]
  const m = r?.meta
  if (!m || m.regularMarketPrice == null) throw Object.assign(new Error(`${SOURCE} has no data for ${symbol}`), { status: 404 })
  const closes = (r.indicators?.quote?.[0]?.close || []).filter((v) => v != null)
  const times = (r.timestamp || []).filter((_, i) => r.indicators?.quote?.[0]?.close?.[i] != null)
  const price = m.regularMarketPrice
  const prior = closes.length >= 2 ? closes.at(-2) : (m.previousClose ?? price)
  const change = price - prior
  const monthAgo = closes.length > 22 ? closes.at(-23) : closes[0]
  return {
    symbol,
    name: m.shortName || m.longName || symbol,
    type: m.instrumentType,
    exchange: m.exchangeName,
    exchangeName: m.fullExchangeName,
    currency: m.currency,
    price,
    change,
    changePercent: prior ? (change / prior) * 100 : 0,
    monthChangePercent: monthAgo ? ((price - monthAgo) / monthAgo) * 100 : null,
    dayHigh: m.regularMarketDayHigh ?? null,
    dayLow: m.regularMarketDayLow ?? null,
    yearHigh: m.fiftyTwoWeekHigh ?? null,
    yearLow: m.fiftyTwoWeekLow ?? null,
    volume: m.regularMarketVolume ?? null,
    asOf: m.regularMarketTime ? new Date(m.regularMarketTime * 1000).toISOString() : null,
    spark: closes.slice(-22),
    history: closes.map((c, i) => ({ t: times[i] ? times[i] * 1000 : null, c })),
    links: links(symbol, m.exchangeName, m.instrumentType),
  }
}

// The few different reasons among many failures, for one line.
const reasons = (errors) => [...new Set(errors.flatMap((e) => e.message.split('; ')))].slice(0, 3).join('; ')

// Indices and watchlist. What's kept is every quote by symbol (and which didn't refresh last
// time: failed), so the watchlist's order and contents are always today's file, and an edit needs
// no new quotes but the one added.
export function makeMarket(cfg) {
  const symbols = () => [...new Set([...(cfg.market?.indices || []).map(([s]) => s), ...readWatchlist(cfg)])]
  const load = async (prev, { force }) => {
    if (force) yahoo.reset()
    const list = symbols()
    const t0 = Date.now()
    const got = await Promise.all(list.map((s) => quote(s).then((q) => ({ s, q }), (e) => ({ s, e }))))
    const quotes = {}
    const failed = []
    const errors = []
    for (const { s, q, e } of got) {
      if (q) { quotes[s] = q; continue }
      failed.push(s)
      errors.push(e)
      if (prev?.quotes?.[s]) quotes[s] = prev.quotes[s] // the last price it had, until it answers again
    }
    if (list.length && failed.length === list.length) throw new Error(reasons(errors))
    if (failed.length) say(AREA, `${failed.length} of ${list.length} quotes didn't refresh from ${SOURCE} (${secs(Date.now() - t0)}): ${failed.join(', ')}: ${reasons(errors)}`)
    return { quotes, failed }
  }
  const view = (v) => {
    const watch = readWatchlist(cfg)
    const now = new Set(symbols())
    const failed = (v.failed || []).filter((s) => now.has(s))
    const late = new Set(failed)
    const one = (s, name) => {
      const q = v.quotes?.[s]
      if (!q) return null
      return { ...q, ...(name ? { name } : {}), ...(late.has(s) ? { stale: true } : {}) }
    }
    return {
      indices: (cfg.market?.indices || []).map(([s, n]) => one(s, n)).filter(Boolean),
      watchlist: watch.map((s) => one(s) || { symbol: s, error: true }),
      ...(failed.length ? { failed } : {}),
    }
  }
  // Fresh while every symbol shown has a quote (or failed trying): one added elsewhere is asked for.
  const fresh = (v) => symbols().every((s) => v.quotes?.[s] || v.failed?.includes(s))
  const get = kept('market', { ttl: 5 * 60 * 1000, load, view, fresh, source: SOURCE, area: AREA })
  // A quote fetched for a symbol just added: kept with the rest.
  get.add = (q) => get.patch((v) => ({ ...v, quotes: { ...v.quotes, [q.symbol]: q }, failed: (v.failed || []).filter((s) => s !== q.symbol) }))
  return get
}

// Price history for the chart's range picker. 60d is cut from 3 months of daily closes. Each
// symbol and range kept in memory: the long ranges for 6 hours, the rest for 10 minutes.
const RANGES = { '1mo': ['1mo', '1d'], '60d': ['3mo', '1d', 60], '3mo': ['3mo', '1d'], '6mo': ['6mo', '1d'], ytd: ['ytd', '1d'], '1y': ['1y', '1d'], '5y': ['5y', '1wk'], max: ['max', '1mo'] }
const histKept = new Map()
const keep = (map, key, make) => {
  let k = map.get(key)
  if (!k) { k = make(); map.set(key, k); if (map.size > 200) map.delete(map.keys().next().value) }
  return k
}
export async function history(symbol, range = '3mo', { force = false } = {}) {
  const r = RANGES[range]
  if (!r || !/^[\w.^=-]{1,20}$/.test(symbol || '')) throw Object.assign(new Error('Bad symbol or range'), { status: 400 })
  const get = keep(histKept, `${symbol}|${range}`, () => kept(`history ${symbol} ${range}`, {
    disk: false, source: SOURCE, area: AREA, cold: 7000, ttl: ['5y', 'max'].includes(range) ? 6 * 60 * 60 * 1000 : 10 * 60 * 1000,
    load: async (prev, { force }) => {
      if (force) yahoo.reset()
      const d = await yjson(`/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${r[1]}&range=${r[0]}`)
      const res = d.chart?.result?.[0]
      const q = res?.indicators?.quote?.[0]?.close || []
      let points = (res?.timestamp || []).map((t, i) => ({ t: t * 1000, c: q[i] })).filter((p) => p.c != null)
      if (r[2]) points = points.filter((p) => p.t >= Date.now() - r[2] * 864e5)
      return { symbol, range, points }
    },
  }))
  return get(force)
}

// ---------- edit, search, news ----------
// Checked with Yahoo Finance first (the quote it answers is kept: makeMarket's add).
export async function addSymbol(cfg, raw) {
  const symbol = String(raw || '').trim().toUpperCase()
  if (!/^[\^A-Z0-9.=\-]{1,15}$/.test(symbol)) throw Object.assign(new Error('That does not look like a ticker'), { status: 400 })
  const list = readWatchlist(cfg)
  if (list.includes(symbol)) return { symbols: list }
  let q
  try { q = await quote(symbol, { anyway: true }) } catch (e) {
    if (e.status === 404) throw Object.assign(new Error(`${SOURCE} has no ticker ${symbol}`), { status: 404, code: 'noSuchSymbol' })
    throw down(e)
  }
  writeWatchlist([...readWatchlist(cfg).filter((s) => s !== symbol), symbol])
  return { symbols: readWatchlist(cfg), added: q.name, quote: q }
}

export function removeSymbol(cfg, symbol) {
  const sym = String(symbol).toUpperCase()
  const was = readWatchlist(cfg)
  const list = was.filter((s) => s !== sym)
  writeWatchlist(list)
  if (list.length === was.length) return { symbols: list }
  return undoable({ symbols: list }, () => { const now = readWatchlist(cfg); if (!now.includes(sym)) { now.splice(Math.min(was.indexOf(sym), now.length), 0, sym); writeWatchlist(now) } })
}

export function moveSymbol(cfg, symbol, dir) {
  const list = readWatchlist(cfg)
  const i = list.indexOf(String(symbol).toUpperCase())
  const j = i + (dir === 'up' ? -1 : 1)
  if (i < 0 || j < 0 || j >= list.length) return { symbols: list }
  ;[list[i], list[j]] = [list[j], list[i]]
  writeWatchlist(list)
  return { symbols: list }
}

// What you type, kept for 10 minutes (typing it again, or the next letter's answer arriving first).
const searches = new Map()
export async function search(q) {
  const key = String(q || '').trim().toLowerCase()
  if (!key) return []
  const hit = searches.get(key)
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.results
  let d
  try { d = await yjson(`/v1/finance/search?q=${encodeURIComponent(key)}&quotesCount=8&newsCount=0`, { anyway: true }) } catch (e) { throw down(e) }
  const results = (d.quotes || []).filter((x) => x.symbol && x.quoteType !== 'OPTION')
    .map((x) => ({ symbol: x.symbol, name: x.shortname || x.longname || x.symbol, exchange: x.exchDisp || x.exchange, type: x.quoteType }))
  searches.set(key, { at: Date.now(), results })
  if (searches.size > 100) searches.delete(searches.keys().next().value)
  return results
}

// Yahoo's news search matches tickers. Crypto searches well by name (Bitcoin);
// futures have no news of their own, so use the matching ETF's coverage.
const FUTURES_PROXY = { 'GC=F': 'GLD', 'SI=F': 'SLV', 'HG=F': 'CPER', 'PL=F': 'PPLT', 'CL=F': 'USO', 'BZ=F': 'BNO', 'NG=F': 'UNG' }
function newsQuery(symbol, name) {
  if (FUTURES_PROXY[symbol]) return FUTURES_PROXY[symbol]
  if (!/-USD$|=F$|^\^/.test(symbol)) return symbol
  return (name || symbol).replace(/\s+USD$/i, '').replace(/\s+[A-Z][a-z]{2}\s+\d{2}$/, '').trim() || symbol
}

// Each symbol's headlines kept for 15 minutes (2 when it found none: tried again sooner), and a
// symbol that doesn't answer keeps the ones it had. failed: the symbols whose headlines didn't
// come this time (none of theirs, or their last ones). force: Try again, asking Yahoo Finance now.
const newsKept = new Map()
export async function news(symbols, nameOf = () => null, { force = false } = {}) {
  const out = []
  const failed = []
  await Promise.all(symbols.slice(0, 12).map(async (s) => {
    const get = keep(newsKept, s, () => kept(`headlines ${s}`, {
      disk: false, source: SOURCE, area: AREA, cold: 6000, ttl: (v) => (v.items.length ? 15 : 2) * 60 * 1000,
      load: async (prev, { force }) => {
        if (force) yahoo.reset()
        const d = await yjson(`/v1/finance/search?q=${encodeURIComponent(newsQuery(s, nameOf(s)))}&quotesCount=0&newsCount=6`)
        const items = (d?.news || []).map((n) => ({
          id: n.uuid || n.link, title: n.title, publisher: n.publisher, url: n.link,
          time: n.providerPublishTime ? n.providerPublishTime * 1000 : null,
          tickers: n.relatedTickers || [],
          // (Only from where the page may load one: builtpage.js.)
          thumb: n.thumbnail?.resolutions?.find((r) => r.width >= 100 && r.width <= 200 && String(r.url).startsWith(`${NEWS_PICTURES}/`))?.url || null,
        }))
        return items.length || !prev ? { items } : prev // none this time: keep the last ones
      },
    }))
    try {
      const v = await get(force)
      if (v.stale) failed.push(s)
      for (const n of v.items) out.push({ ...n, symbol: s })
    } catch { failed.push(s) }
  }))
  // One entry per article, tagged with every watched symbol it came up for.
  const byId = new Map()
  for (const n of out) {
    const key = (n.title || n.id).toLowerCase().replace(/\W+/g, ' ').trim()
    const cur = byId.get(key)
    if (cur) { if (!cur.symbols.includes(n.symbol)) cur.symbols.push(n.symbol) }
    else byId.set(key, { ...n, symbols: [n.symbol] })
  }
  const items = [...byId.values()].sort((a, b) => (b.time || 0) - (a.time || 0)).slice(0, 40)
  if (failed.length === Math.min(symbols.length, 12) && failed.length && !items.length) throw Object.assign(new Error(`${SOURCE} didn't answer for ${failed.join(', ')}`), { code: 'feedDown', status: 502 })
  return { items, source: SOURCE, ...(failed.length ? { failed } : {}) }
}
