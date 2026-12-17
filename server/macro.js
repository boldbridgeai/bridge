// Rates that move money decisions: Fed target range and effective rate, 2y/10y Treasuries,
// CPI inflation, unemployment, plus the Fed's meeting calendar (and mortgage rates: Freddie Mac's
// survey, for the Mortgage card). No keys: the New York Fed's rates
// (markets.newyorkfed.org), the Treasury's daily yields (home.treasury.gov), the Bureau of Labor
// Statistics (api.bls.gov) and federalreserve.gov's calendar. FRED, which had all of them, stopped
// answering programs (its CSVs never come), so each figure comes from the agency that publishes it.
// Kept between asks and restarts (keptfeed.js): a source that doesn't answer keeps the figures it
// gave last, and the rest are shown.
import { fetchText, kept, say, secs } from './keptfeed.js'

const AGENCY = { 'User-Agent': 'bridge-ai' }
const TIMEOUT = 10000
export const SOURCES = 'New York Fed, U.S. Treasury, BLS, federalreserve.gov'

const iso = (mdy) => { const [m, d, y] = String(mdy || '').split('/'); return y ? `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : '' }
// A CSV line's cells (quoted or not: the Treasury quotes its column names).
const cells = (line) => line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''))

// Mortgage rates: Freddie Mac's weekly survey (PMMS), every week since 1971.
export async function pmms() {
  const [head, ...lines] = (await fetchText('https://www.freddiemac.com/pmms/docs/PMMS_history.csv', { timeout: TIMEOUT, headers: AGENCY })).trim().split(/\r?\n/)
  const cols = cells(head)
  const at = { date: cols.indexOf('date'), f30: cols.indexOf('pmms30'), f15: cols.indexOf('pmms15') }
  if (at.date < 0 || at.f30 < 0) throw new Error("freddiemac.com's CSV has no pmms30 column")
  const rows = lines.map(cells).map((c) => ({ date: iso(c[at.date]), fixed30: parseFloat(c[at.f30]), fixed15: parseFloat(c[at.f15]) })).filter((r) => r.date && Number.isFinite(r.fixed30))
  if (!rows.length) throw new Error('freddiemac.com sent no mortgage rates')
  return rows.sort((a, b) => (a.date < b.date ? -1 : 1))
}

// Fed funds: the effective rate and the target range, each business day.
async function nyfed(since) {
  const d = JSON.parse(await fetchText(`https://markets.newyorkfed.org/api/rates/unsecured/effr/search.json?startDate=${since}&endDate=${ago(0)}`, { timeout: TIMEOUT, headers: AGENCY }))
  const rows = (d.refRates || []).filter((r) => r.effectiveDate && Number.isFinite(r.percentRate)).sort((a, b) => (a.effectiveDate < b.effectiveDate ? -1 : 1))
  if (!rows.length) throw new Error('markets.newyorkfed.org sent no rates')
  const of = (k) => rows.filter((r) => Number.isFinite(r[k])).map((r) => ({ date: r.effectiveDate, v: r[k] }))
  // (The target range's three years for its moves; the effective rate's chart is the last 400 days.)
  return { DFF: of('percentRate').filter((r) => r.date >= ago(400)), DFEDTARU: of('targetRateTo'), DFEDTARL: of('targetRateFrom') }
}

// 2- and 10-year Treasury yields, a year's CSV at a time (this year's and last year's).
async function treasury(since) {
  const year = new Date().getFullYear()
  const years = await Promise.all([year - 1, year].map((y) => fetchText(`https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${y}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${y}&page&_format=csv`, { timeout: TIMEOUT, headers: AGENCY })))
  const out = { DGS2: [], DGS10: [] }
  for (const text of years) {
    const [head, ...lines] = text.trim().split(/\r?\n/)
    const cols = cells(head)
    const at = { date: cols.indexOf('Date'), DGS2: cols.indexOf('2 Yr'), DGS10: cols.indexOf('10 Yr') }
    if (at.date < 0 || at.DGS2 < 0 || at.DGS10 < 0) throw new Error("home.treasury.gov's CSV has no 2 Yr or 10 Yr column")
    for (const l of lines) {
      const c = cells(l)
      const date = iso(c[at.date])
      if (!date || date < since) continue
      for (const k of ['DGS2', 'DGS10']) { const v = parseFloat(c[at[k]]); if (Number.isFinite(v)) out[k].push({ date, v }) }
    }
  }
  for (const k of ['DGS2', 'DGS10']) out[k].sort((a, b) => (a.date < b.date ? -1 : 1))
  if (!out.DGS10.length) throw new Error('home.treasury.gov sent no yields')
  return out
}

// CPI (all items, seasonally adjusted) and the unemployment rate, monthly. BLS's keyless API takes
// 25 requests a day from one address: both series come in one, at most every 3 hours.
async function bls(since) {
  const year = new Date().getFullYear()
  const d = JSON.parse(await fetchText('https://api.bls.gov/publicAPI/v1/timeseries/data/', {
    method: 'POST', timeout: TIMEOUT, headers: { ...AGENCY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ seriesid: ['CUSR0000SA0', 'LNS14000000'], startyear: String(year - 3), endyear: String(year) }),
  }))
  if (d.status !== 'REQUEST_SUCCEEDED') throw new Error(`api.bls.gov: ${[d.status, ...(d.message || [])].filter(Boolean).join(' ').slice(0, 160)}`)
  const of = (id) => (d.Results?.series || []).find((x) => x.seriesID === id)?.data || []
  const rows = (id) => of(id).filter((r) => /^M(0[1-9]|1[0-2])$/.test(r.period)).map((r) => ({ date: `${r.year}-${r.period.slice(1)}-01`, v: parseFloat(r.value) }))
    .filter((r) => Number.isFinite(r.v) && r.date >= since).sort((a, b) => (a.date < b.date ? -1 : 1))
  const out = { CPIAUCSL: rows('CUSR0000SA0'), UNRATE: rows('LNS14000000') }
  if (!out.CPIAUCSL.length || !out.UNRATE.length) throw new Error('api.bls.gov sent no CPI or unemployment figures')
  return out
}

const ago = (days) => new Date(Date.now() - days * 864e5).toISOString().slice(0, 10)
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

// "2026 FOMC Meetings" panels list month + "27-28" (or "30-1" across months, "*" = projections).
async function fomcMeetings() {
  const html = await fetchText('https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', { timeout: TIMEOUT, headers: AGENCY })
  const out = []
  const re = /(\d{4}) FOMC Meetings([\s\S]*?)(?=\d{4} FOMC Meetings|$)/g
  let m
  while ((m = re.exec(html))) {
    const year = Number(m[1])
    const it = /fomc-meeting__month[^>]*>\s*<strong>([^<]+)<\/strong>[\s\S]*?fomc-meeting__date[^>]*>([^<]+)</g
    let x
    while ((x = it.exec(m[2]))) {
      const months = x[1].trim().split('/')
      const mi = MONTHS.indexOf(months.at(-1).trim())
      const d = /(\d+)(?:\s*-\s*(\d+))?(\*)?/.exec(x[2])
      if (mi < 0 || !d) continue
      const lastDay = Number(d[2] || d[1])
      const end = new Date(year, mi, lastDay)
      out.push({ date: end.toISOString().slice(0, 10), label: `${x[1].trim()} ${x[2].replace('*', '').trim()}`, projections: !!d[3] })
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1))
}

// Each source, and how far back: the series it gives (by FRED's names, which the view uses).
const SOURCES_BY = [
  ['New York Fed', () => nyfed(ago(1100)), ['DFEDTARU', 'DFEDTARL', 'DFF']],
  ['U.S. Treasury', () => treasury(ago(400)), ['DGS2', 'DGS10']],
  ['BLS', () => bls(ago(800)), ['CPIAUCSL', 'UNRATE']],
]

function view({ series = {}, meetings = [] }) {
  const s = (id) => series[id] || []
  const upper = s('DFEDTARU'), lower = s('DFEDTARL'), eff = s('DFF'), t2 = s('DGS2'), t10 = s('DGS10'), cpi = s('CPIAUCSL'), unrate = s('UNRATE')
  // Rate decisions: days the upper bound changed.
  const moves = []
  for (let i = 1; i < upper.length; i++) if (upper[i].v !== upper[i - 1].v) moves.push({ date: upper[i].date, bps: Math.round((upper[i].v - upper[i - 1].v) * 100) })
  // Each month against the same month a year before (by date: a month BLS didn't publish, as in
  // October 2025, leaves a gap rather than shifting every month after it).
  const cpiAt = new Map(cpi.map((r) => [r.date, r.v]))
  const yearBefore = (d) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`
  const cpiYoY = cpi.filter((r) => cpiAt.has(yearBefore(r.date))).map((r) => ({ date: r.date, v: +((r.v / cpiAt.get(yearBefore(r.date)) - 1) * 100).toFixed(2) }))
  const today = new Date().toISOString().slice(0, 10)
  const weekly = (rows) => rows.filter((_, i) => i % 5 === 0 || i === rows.length - 1)
  const pick = (rows, back) => rows.at(-1 - back) || rows[0]
  return {
    fed: {
      upper: upper.at(-1)?.v, lower: lower.at(-1)?.v, effective: eff.at(-1)?.v, asOf: eff.at(-1)?.date,
      lastMove: moves.at(-1) || null, moves: moves.slice(-8),
      next: meetings.find((x) => x.date >= today) || null,
      meetings: meetings.filter((x) => x.date >= ago(200)).slice(0, 12),
      history: weekly(eff),
    },
    treasury: {
      t2: t2.at(-1)?.v, t10: t10.at(-1)?.v, asOf: t10.at(-1)?.date,
      spread: t2.length && t10.length ? +(t10.at(-1).v - t2.at(-1).v).toFixed(2) : null,
      t10WeekAgo: pick(t10, 5)?.v, t10YearAgo: t10[0]?.v,
      history10: weekly(t10), history2: weekly(t2),
    },
    inflation: { yoy: cpiYoY.at(-1)?.v, asOf: cpiYoY.at(-1)?.date, prior: cpiYoY.at(-2)?.v, history: cpiYoY },
    jobs: { unemployment: unrate.at(-1)?.v, asOf: unrate.at(-1)?.date, prior: unrate.at(-2)?.v, history: unrate.slice(-24) },
  }
}

export function makeMacro() {
  const load = async (prev) => {
    const t0 = Date.now()
    const got = await Promise.allSettled([...SOURCES_BY.map(([, get]) => get()), fomcMeetings()])
    const series = {}
    const failed = []
    const problems = []
    SOURCES_BY.forEach(([name, , ids], i) => {
      const r = got[i]
      if (r.status === 'fulfilled') { Object.assign(series, r.value); return }
      failed.push(name)
      problems.push(`${name}: ${r.reason?.message || r.reason}`)
      for (const id of ids) if (prev?.series?.[id]) series[id] = prev.series[id] // the figures it gave last
    })
    const m = got.at(-1)
    if (m.status === 'rejected') problems.push(`the FOMC calendar: ${m.reason?.message}`)
    const meetings = m.status === 'fulfilled' && m.value.length ? m.value : prev?.meetings || []
    if (failed.length === SOURCES_BY.length) throw new Error(problems.slice(0, 3).join('; '))
    if (problems.length) say('Rates', `${problems.length} of ${SOURCES_BY.length + 1} sources didn't answer (${secs(Date.now() - t0)}): ${problems.join('; ')}`)
    return { series, meetings, failed }
  }
  return kept('macro', { ttl: 3 * 60 * 60 * 1000, load, view: (v) => ({ ...view(v), source: SOURCES, ...(v.failed?.length ? { failed: v.failed } : {}) }), source: SOURCES, area: 'Rates' })
}
