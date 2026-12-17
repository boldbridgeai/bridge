// Markets and News' sources (Yahoo Finance, the rates agencies, the news feeds): each answer comes at once from
// the last good data, kept on disk so it's there after a restart too, with its time; a refresh runs
// in the background, one at a time for everyone asking (Today, Markets, the phone), and one that
// fails says so (stale, error) and keeps what was there. Nothing waits on a slow source for long:
// every request has a short timeout, and what fails is written to the log with its timings.
import fs from 'node:fs'
import path from 'node:path'
import { cacheFile, writeFileAtomic } from './paths.js'

// p settled, or ms gone by, whichever comes first.
const within = (p, ms) => new Promise((resolve) => { const t = setTimeout(resolve, ms); p.finally(() => { clearTimeout(t); resolve() }) })
export const secs = (ms) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`)
export const say = (area, text) => console.log(`${area}: ${text}`)

// Tests give one stand-in for every source (BRIDGE_FEEDS_URL): https://host/path is asked of it as
// <stand-in>/host/path, so no test reaches the internet, and each host can be slow, down or busy.
const STANDIN = (process.env.BRIDGE_FEEDS_URL || '').replace(/\/$/, '')
const standIn = (u) => (STANDIN ? `${STANDIN}/${u.host}${u.pathname}${u.search}` : u.href)

// One request: its body as text, or an error whose message says what happened in a few words
// ("didn't answer in 5 s", "answered 429", "couldn't be reached (ECONNREFUSED)"), with how long it
// took. limited: the source asked us to slow down (429), for retryAfter ms.
export async function fetchText(url, { timeout = 8000, headers = {}, signal, method, body } = {}) {
  const t0 = Date.now()
  const u = new URL(url)
  const host = u.host
  const timer = AbortSignal.timeout(timeout)
  const sig = signal ? AbortSignal.any([signal, timer]) : timer
  const fail = (why, more = {}) => Object.assign(new Error(`${host} ${why}`), { host, why, ms: Date.now() - t0, ...more })
  try {
    const res = await fetch(standIn(u), { method, body, headers, signal: sig })
    if (!res.ok) {
      res.body?.cancel().catch(() => {})
      const after = Number(res.headers.get('retry-after'))
      throw fail(`answered ${res.status}`, { status: res.status, limited: res.status === 429, retryAfter: Number.isFinite(after) && after > 0 ? Math.min(after, 600) * 1000 : null })
    }
    return await res.text()
  } catch (e) {
    if (e.host) throw e
    if (signal?.aborted) throw fail('was let go', { cancelled: true })
    if (timer.aborted) throw fail(`didn't answer in ${secs(timeout)}`, { timedOut: true })
    const code = e.cause?.code || e.code
    throw fail(`couldn't be reached${code ? ` (${code})` : ''}`, { network: true })
  }
}

// At most n at once; the rest wait their turn.
export function gate(n) {
  let busy = 0
  const queue = []
  const next = () => { if (busy < n && queue.length) { busy++; queue.shift()() } }
  return (fn) => new Promise((resolve, reject) => {
    queue.push(() => Promise.resolve().then(fn).then(resolve, reject).finally(() => { busy--; next() }))
    next()
  })
}

// The same source at more than one address (Yahoo's query1 and query2): the one that answered last
// is asked first; if it hasn't answered in hedgeMs, or fails, the next is asked too, and the first
// good answer wins (the other is let go). An address that timed out, couldn't be reached or asked
// us to slow down is asked last for a while (down), and while every address is down a request fails
// at once rather than waiting out each timeout again (until reset(), which a refresh you ask for does;
// anyway: something you're doing yourself, a search or an add, which is always tried).
export function hosts(bases, { timeout = 5000, hedgeMs = 1200, downMs = 30000, at = 6, headers = {} } = {}) {
  const state = new Map(bases.map((b, i) => [b, { okAt: 0, downUntil: 0, i }]))
  const lastErr = new Map()
  const queue = gate(at)
  const order = () => [...state.entries()].sort(([, a], [, b]) => (a.downUntil > Date.now()) - (b.downUntil > Date.now()) || b.okAt - a.okAt || a.i - b.i).map(([b]) => b)
  const allDown = () => [...state.values()].every((s) => s.downUntil > Date.now())
  const get = (pathAndQuery, { anyway = false } = {}) => queue(() => new Promise((resolve, reject) => {
    // (Its words are the last failures', so a line about many requests says them once.)
    if (!anyway && allDown()) return reject(Object.assign(new Error(order().map((b) => lastErr.get(b)?.message).filter(Boolean).join('; ')), { down: true, errors: [...lastErr.values()] }))
    const list = order()
    const stops = list.map(() => new AbortController())
    const errors = []
    let started = 0
    let settled = 0
    let done = false
    let hedge = null
    const start = () => {
      if (done || started >= list.length) return
      const i = started++
      const base = list[i]
      fetchText(base + pathAndQuery, { timeout, headers, signal: stops[i].signal }).then((text) => {
        settled++
        if (done) return
        done = true
        clearTimeout(hedge)
        const s = state.get(base)
        s.okAt = Date.now(); s.downUntil = 0
        lastErr.delete(base)
        stops.forEach((c, j) => { if (j !== i) c.abort() })
        resolve(text)
      }, (e) => {
        settled++
        if (done || e.cancelled) return
        errors.push(e)
        // A request the source turned down for what it asked (404: no such symbol) is the same at
        // every address: that's the answer.
        if (e.status >= 400 && e.status < 500 && ![401, 403, 408, 429].includes(e.status)) {
          done = true
          clearTimeout(hedge)
          stops.forEach((c, j) => { if (j !== i) c.abort() })
          return reject(Object.assign(new Error(e.message), { errors, status: e.status }))
        }
        lastErr.set(base, e)
        if (e.timedOut || e.network || e.limited || e.status >= 500) state.get(base).downUntil = Date.now() + (e.retryAfter || downMs)
        if (started < list.length) start()
        else if (settled >= started) { clearTimeout(hedge); reject(Object.assign(new Error(errors.map((x) => x.message).join('; ')), { errors, limited: errors.some((x) => x.limited) })) }
      })
    }
    start()
    hedge = setTimeout(start, hedgeMs)
  }))
  get.reset = () => { for (const s of state.values()) s.downUntil = 0 }
  return get
}

// A feed kept between asks (and restarts). load(prev, { force }) makes a new value from its source
// (prev: the last good one, for what a refresh can't get to keep); view(value) is what's answered.
// ttl: how long a value is fresh. fresh(value): whether it still covers what's asked (Markets: every
// symbol on the watchlist). source: the source's name, said with a failure.
// get(force, { cold }) answers with { ...view(value), source, fetchedAt, stale, error, refreshing }:
// - fresh: at once;
// - older: a refresh starts, and the answer waits up to warm ms for it, then comes with what was
//   there (refreshing: true, so the app asks again in a moment);
// - nothing yet: waits up to cold ms (its own, or the one asked with), then fails with code
//   feedLoading (the app says it's still loading and asks again), or feedDown once a refresh failed;
// - force (Refresh, Try again): waits for the refresh (up to forced ms), and asks a source that
//   failed straight away again.
// After a refresh fails, the next is tried no sooner than 20 s, then 40 s... up to 10 minutes,
// unless forced: a source that's down isn't asked again on every look.
// disk: false keeps it in memory only (a symbol's chart or headlines). ttl may be a function of the
// value (headlines: a lookup that found none is tried again sooner).
export function kept(name, { ttl, load, view = (v) => v, fresh = () => true, source, area, cold = 4000, warm = 800, forced = 12000, slowMs = 3000, disk = true }) {
  const file = disk ? cacheFile('feeds', `${name}.json`) : null
  let good = null // { value, at }
  if (file) try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (j && j.at && j.value) good = { value: j.value, at: j.at } } catch { /* none kept yet */ }
  let failed = null // { message, at, n }
  let inflight = null
  const save = () => { if (file) try { fs.mkdirSync(path.dirname(file), { recursive: true }); writeFileAtomic(file, JSON.stringify(good)) } catch (e) { say(area, `couldn't keep ${name} on disk: ${e.message}`) } }
  const ttlOf = (v) => (typeof ttl === 'function' ? ttl(v) : ttl)
  const refresh = (force) => {
    if (inflight) return inflight
    const t0 = Date.now()
    inflight = Promise.resolve().then(() => load(good?.value ?? null, { force }))
      .then((value) => {
        const ms = Date.now() - t0
        if (failed) say(area, `${source} answering again (${name} in ${secs(ms)})`)
        else if (ms > slowMs) say(area, `slow refresh: ${name} took ${secs(ms)}`)
        good = { value, at: Date.now() }
        failed = null
        save()
      }, (e) => {
        const n = (failed?.n || 0) + 1
        failed = { message: e.message, at: Date.now(), n }
        say(area, `couldn't refresh ${name} from ${source} after ${secs(Date.now() - t0)}: ${e.message}${good ? `; showing ${new Date(good.at).toISOString()}` : '; nothing to show yet'}`)
      })
      .finally(() => { inflight = null })
    return inflight
  }
  const answer = () => ({
    source, // (the view's own, when it names it more fully)
    ...view(good.value),
    fetchedAt: new Date(good.at).toISOString(),
    stale: !!failed && failed.at >= good.at,
    ...(failed && failed.at >= good.at ? { error: failed.message } : {}),
    ...(inflight ? { refreshing: true } : {}),
  })
  const backoff = () => (failed ? Math.min(10 * 60000, 20000 * 2 ** (failed.n - 1)) : 0)
  const get = async (force = false, { cold: coldNow } = {}) => {
    const isFresh = good && Date.now() - good.at < ttlOf(good.value) && fresh(good.value)
    if (!force && isFresh) return answer()
    if (!force && failed && Date.now() - failed.at < backoff() && !inflight) {
      if (good) return answer()
      throw Object.assign(new Error(failed.message), { code: 'feedDown', status: 502 })
    }
    const p = refresh(force)
    await within(p, force ? forced : good ? warm : coldNow ?? cold)
    if (good) return answer()
    if (inflight) throw Object.assign(new Error(`still loading from ${source}`), { code: 'feedLoading', status: 503 })
    throw Object.assign(new Error(failed?.message || `nothing from ${source}`), { code: 'feedDown', status: 502 })
  }
  // What's there now, without asking the source (null when nothing is).
  get.peek = () => (good ? answer() : null)
  // Changes what's kept (a watchlist edit), without asking the source.
  get.patch = (fn) => { if (good) { good = { value: fn(good.value), at: good.at }; save() } }
  return get
}
