// Currency rates for Calculate and Convert (shared/calc): the European Central Bank's reference
// rates, about 30 currencies against the euro, published each working day. Fetched only when someone
// asks (the box's Get Today's Rates, on the computer or a phone), never by itself; kept in memory
// with when they were fetched, which every answer says; fetched again only when asked. No key, and
// nothing of yours goes with the request. BRIDGE_RATES_URL points it elsewhere (the tests' stand-in).
const ECB = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml'

let kept = null // { base, rates, date, fetched, source }
let going = null

const said = (message, status = 502) => Object.assign(new Error(message), { status })

// The rates: what's kept, unless fresh (asked for again), or none kept yet.
export async function rates({ fresh = false } = {}) {
  if (kept && !fresh) return kept
  if (going) return going
  going = (async () => {
    let res
    try {
      res = await fetch(process.env.BRIDGE_RATES_URL || ECB, { signal: AbortSignal.timeout(10000), headers: { Accept: 'application/xml, text/xml' } })
    } catch (e) {
      throw said(e?.name === 'TimeoutError' ? 'The European Central Bank took too long to answer. Try again in a minute.' : 'Couldn\'t reach the European Central Bank for today\'s rates: this computer seems to be offline.')
    }
    if (!res.ok) throw said(`The European Central Bank's rates didn't come (${res.status}). Try again in a minute.`)
    const xml = (await res.text()).slice(0, 200_000)
    const out = {}
    for (const m of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) { const r = Number(m[2]); if (r > 0 && Number.isFinite(r)) out[m[1]] = r }
    const date = (/time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml) || [])[1] || null
    if (Object.keys(out).length < 5) throw said('The European Central Bank\'s rates came back empty. Try again later.')
    kept = { base: 'EUR', rates: out, date, fetched: Date.now(), source: 'European Central Bank' }
    return kept
  })()
  try { return await going } finally { going = null }
}
// What's kept, without fetching anything (a page opened later shows the last ones, and when).
export const last = () => kept
