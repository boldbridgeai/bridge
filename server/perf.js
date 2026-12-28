// How Bridge AI itself is doing, so it never feels slow without our knowing why: how long its
// event loop was held up (a long hold is every window waiting), its CPU, and which requests took
// the most time, since it started or since the last look. GET /api/perf and the perf tests read it.
// Nothing leaves the computer.
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'

// The event loop's delays are sampled every 20 ms, which on its own was most of what an idle server
// cost (0.13% of a core, all day): so only from the first look on, and until ten minutes after the
// last one.
const loop = monitorEventLoopDelay({ resolution: 20 })
let looking = null
function look() {
  if (!looking) loop.enable()
  clearTimeout(looking)
  looking = setTimeout(() => { loop.disable(); looking = null }, 10 * 60_000)
  looking.unref?.()
}
let since = { at: performance.now(), cpu: process.cpuUsage() }
const routes = new Map() // route -> { n, ms, max }
// What was done that grows with what's open, by what it is: the bytes of agents' logs read
// (transcripts.js), so a look that reads a long log again each time it's asked shows here.
const tallies = new Map() // what -> n
export const tally = (what, n = 1) => { tallies.set(what, (tallies.get(what) || 0) + n) }
// The most of something at once (gits looking at your repositories, places.js).
export const peak = (what, n) => { tallies.set(what, Math.max(tallies.get(what) || 0, n)) }

// Times each request, by its route ("/api/agents/:pane/subagents", not each pane's). One asked
// before the last reset isn't in the figures since: its time was mostly before them (a window's
// first look at a repo, still waiting on git as a reset came, was 7 s of a 15 s look in the perf test).
export function timing(req, res, next) {
  const start = performance.now()
  res.on('finish', () => {
    if (start < since.at) return
    const k = `${req.method} ${req.route?.path || req.path.replace(/\/[0-9a-f-]{8,}(?=\/|$)/gi, '/:id')}`.slice(0, 120)
    const ms = performance.now() - start
    const r = routes.get(k) || { n: 0, ms: 0, max: 0 }
    r.n++; r.ms += ms; r.max = Math.max(r.max, ms)
    routes.set(k, r)
    if (routes.size > 400) routes.delete(routes.keys().next().value)
  })
  next()
}

// The figures since the last reset: CPU as a share of one core, the event loop's delays in ms,
// memory, the requests that took the most time in all, and the tallies. reset: start counting afresh.
// Memory: what the system gives the server (memMB), and of it, in MB to a tenth, the JavaScript
// heap in use (heapMB) and what lives outside it (externalMB: Buffers, a recording's sound). gc: a
// full collection first, for a server started with --expose-gc (a test's; never the app's), so
// those two are what it still holds rather than garbage not yet collected. (Two: the Buffers one
// finds are let go of in the background after it, and the next waits for that.)
export function snapshot({ reset = false, gc = false } = {}) {
  look()
  const wall = performance.now() - since.at
  const cpu = process.cpuUsage(since.cpu)
  const ms = (ns) => Math.round(ns / 1e5) / 10
  if (gc && typeof globalThis.gc === 'function') { globalThis.gc(); globalThis.gc() }
  const mem = process.memoryUsage()
  const out = {
    seconds: Math.round(wall / 100) / 10,
    cpu: Math.round(((cpu.user + cpu.system) / 1000 / wall) * 1000) / 10, // % of one core
    loop: { p50: ms(loop.percentile(50)), p99: ms(loop.percentile(99)), max: ms(loop.max) },
    memMB: Math.round(mem.rss / 1e6),
    heapMB: Math.round(mem.heapUsed / 1e5) / 10,
    externalMB: Math.round(mem.external / 1e5) / 10,
    collected: !!(gc && typeof globalThis.gc === 'function'),
    requests: [...routes].map(([route, r]) => ({ route, n: r.n, ms: Math.round(r.ms), avg: Math.round((r.ms / r.n) * 10) / 10, max: Math.round(r.max) })).sort((a, b) => b.ms - a.ms).slice(0, 25),
    tallies: Object.fromEntries(tallies),
  }
  if (reset) { loop.reset(); routes.clear(); tallies.clear(); since = { at: performance.now(), cpu: process.cpuUsage() } }
  return out
}
