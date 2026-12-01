// How hard this computer is pushed, as the desktop app hears it from the system (desktop/strain.js:
// Electron's powerMonitor, macOS's thermal state and the CPU speed limit macOS and Windows set), so a
// meeting recording does less of Bridge AI's own work while the computer is hot or slowed down, and
// says so (meetings.js strained). The sound is always recorded as before: what's lowered is what
// can wait or be done again afterwards.
//
// Strained: macOS says the computer is hot (thermal state serious or critical), or the system has
// limited the CPU's speed (below 90%). It stays so for a minute after that clears, so it doesn't go
// back and forth. A word from the app counts for three minutes: the app tells the server again every
// minute, so one that has closed doesn't leave the server thinking the computer is hot.
// ours: how much of one core Bridge AI is using (the app's own windows, as the app says, and this
// server, as it measures itself), so the page can say when the heat is mostly from something else.

const FORGET_MS = 3 * 60_000
const LINGER_MS = Number(process.env.BRIDGE_STRAIN_LINGER_MS) || 60_000
const THERMAL = ['unknown', 'nominal', 'fair', 'serious', 'critical']
const HOT = new Set(['serious', 'critical'])
const SLOWED = 90

let said = null // { thermal, speedLimit, appCpu, at }
let hotSince = null // when it got hot (or slowed)
let clearedAt = null // when it stopped being so (it still counts for LINGER_MS)
let why = null // 'hot' or 'slowed': the last reason it was

// This server's own CPU, as a share of one core, over the last minute or so: looked at as the app
// says how the computer is (every minute, and as it changes), so nothing here ticks by itself.
const cpu = { samples: [], last: null }
function sample() {
  const now = { at: Date.now(), c: process.cpuUsage() }
  if (cpu.last) {
    const ms = now.at - cpu.last.at
    const used = (now.c.user - cpu.last.c.user + now.c.system - cpu.last.c.system) / 1000
    if (ms > 0) cpu.samples.push(used / ms)
    if (cpu.samples.length > 2) cpu.samples.shift()
  }
  cpu.last = now
}
const own = () => (cpu.samples.length ? (cpu.samples.reduce((a, b) => a + b, 0) / cpu.samples.length) * 100 : null)
sample()

const fresh = () => !!said && Date.now() - said.at < FORGET_MS
const hotNow = () => fresh() && (HOT.has(said.thermal) || (Number.isFinite(said.speedLimit) && said.speedLimit < SLOWED))

// From the desktop app: { thermal, speedLimit, appCpu } (thermal: macOS's word; speedLimit: the
// percent of its speed the CPU may run at; appCpu: the app's own processes, percent of one core).
export function set(x = {}) {
  sample()
  const thermal = THERMAL.includes(x.thermal) ? x.thermal : null
  const limit = Number(x.speedLimit)
  const app = Number(x.appCpu)
  const was = hotNow()
  said = { thermal, speedLimit: Number.isFinite(limit) && limit > 0 && limit <= 100 ? Math.round(limit) : null, appCpu: Number.isFinite(app) && app >= 0 ? Math.round(app) : null, at: Date.now() }
  const is = hotNow()
  if (is) why = HOT.has(thermal) ? 'hot' : 'slowed'
  if (is && !was && !(clearedAt && Date.now() - clearedAt < LINGER_MS)) hotSince = Date.now()
  if (is) clearedAt = null
  else if (was) clearedAt = Date.now()
  return now()
}

// Strained now: hot or slowed, or was a moment ago.
export function strained() {
  if (hotNow()) return true
  if (!hotSince) return false
  if (!clearedAt && !fresh()) clearedAt = Date.now() - LINGER_MS // the app went quiet: over
  if (clearedAt && Date.now() - clearedAt >= LINGER_MS) { hotSince = null; clearedAt = null; return false }
  return true
}

// What's known now, for the page: null when nothing is strained, else { hot, why, thermal,
// speedLimit, since, ours } (why: 'hot' or 'slowed'; ours: Bridge AI's share of one core, when it's
// known).
export function now() {
  if (!strained()) return null
  const s = said || {}
  const mine = own()
  // (Only with the app's own figure: in a browser, what the browser uses isn't known here.)
  const ours = s.appCpu != null && mine != null ? Math.round(s.appCpu + mine) : null
  return { hot: true, why: why || 'hot', thermal: s.thermal || null, speedLimit: s.speedLimit ?? null, since: hotSince ? new Date(hotSince).toISOString() : null, ours }
}

// What the app last said, for Settings and the log.
export const heard = () => (said ? { ...said, at: new Date(said.at).toISOString() } : null)
