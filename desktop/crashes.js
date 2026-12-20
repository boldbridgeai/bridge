// What the desktop app sees go wrong underneath the page, written down so the window can offer to
// report it on GitHub once it's back (server/crashes.js keeps it, shared/crashreport.js writes the
// report): its window's renderer going away (it's opened again), its graphics process going away,
// and the server it started ending without being asked to, with what the server printed last
// (logs/server.log). Nothing is sent anywhere.
// And what kept Bridge AI from starting or showing its window (a port taken, its own files changed,
// a server that doesn't answer), by cause (server/failures.js), for the server to count once it's up.
// With each crash, what the app knew as it went, as codes (shared/crashcontext.js lists them): how
// this run started and whether it was ending, how long it had been up and how often it started in
// the last ten minutes (starts), the graphics chip and its features, how often the graphics process
// went this run, whether a window was showing and in front, whether it came back (settle), and what
// was last asked of the system. A renderer or graphics process going away is written down at once,
// as settling, and made sure of a few seconds later, or taken back when the app was ending (drop);
// one still settling when the app starts again is kept if the last run ended without a word (the app
// itself went: a graphics process that can't stay up takes the app with it), else let go (leftOver).
const fs = require('node:fs')
const path = require('node:path')

// The window's page went away. A clean exit is the window closing, and killed is something outside
// ending it (an update's installer stops the old app's processes, as does Force Quit): neither is
// worth reporting. Anything else (a crash, out of memory) is.
function fromWindowGone(d) {
  if (!d || d.reason === 'clean-exit' || d.reason === 'killed') return null
  return { kind: 'window', reason: d.reason || 'gone', exitCode: Number.isFinite(d.exitCode) ? d.exitCode : null }
}
// Another process of the app went away: only the graphics process (GPU) counts, and not when it
// was ended on purpose (Chromium restarts it, and so does quitting).
function fromChildGone(d) {
  if (!d || d.type !== 'GPU' || d.reason === 'clean-exit' || d.reason === 'killed') return null
  return { kind: 'gpu', reason: d.reason || 'gone', exitCode: Number.isFinite(d.exitCode) ? d.exitCode : null }
}
// The server ended by itself: an exit code other than 0, or a signal it didn't get from Bridge AI,
// an update or the system shutting down (those are SIGTERM, SIGINT or SIGHUP, and SIGKILL is
// someone forcing it to quit).
function fromServerExit(code, signal) {
  if (signal ? ['SIGTERM', 'SIGINT', 'SIGHUP', 'SIGKILL'].includes(signal) : !code) return null
  return { kind: 'server', reason: signal ? `ended by ${signal}` : `exited with code ${code}`, exitCode: signal ? null : code }
}

// An exit code as Chromium gives it on macOS and Linux: the process's wait status (waitpid), so 8704
// (0x2200) is exited with 34 (the graphics process restarting itself after its GPU context was lost:
// Chromium's RESULT_CODE_GPU_EXIT_ON_CONTEXT_LOST). { code } or { signal }, or null. On Windows it's
// the code itself (one of a crash's, 0xC0000005 and the like, isn't a number this says).
function exitOf(status, platform = process.platform) {
  if (!Number.isInteger(status)) return null
  if (platform === 'win32') return status >= 0 && status <= 255 ? { code: status } : null
  if (status < 0 || status > 0xffff) return null
  return (status & 0x7f) === 0 ? { code: (status >> 8) & 0xff } : (status & 0x7f) !== 0x7f ? { signal: status & 0x7f } : null
}

// ---------- Starts ----------
// The app's own count of its starts (cache/starts.json): when it started in the last ten minutes, and
// how the run before ended, as that run wrote it down (ended), or that it's running (no word yet).
const STARTS_MS = 10 * 60_000
function startsFile(data) { return path.join(data, 'cache', 'starts.json') }
// As the app starts: { starts, at, started } for its crash reports (at: when it started in the last
// ten minutes, this time too; started: 'first', 'unknown', or the last run's { how, by, after }, with
// the seconds between its end and this start).
function starting(data, now = Date.now()) {
  let was = null
  try { was = JSON.parse(fs.readFileSync(startsFile(data), 'utf8')) } catch { /* the first here */ }
  const at = (Array.isArray(was?.at) ? was.at : []).filter((t) => Number.isFinite(t) && t <= now && now - t < STARTS_MS)
  at.push(now)
  const e = was?.ended
  const started = !was ? 'first' : e && ['quit', 'relaunch'].includes(e.how) && typeof e.by === 'string' && Number.isFinite(e.at) ? { how: e.how, by: e.by, after: Math.max(0, (now - e.at) / 1000) } : 'unknown'
  try {
    fs.mkdirSync(path.dirname(startsFile(data)), { recursive: true })
    fs.writeFileSync(startsFile(data), JSON.stringify({ at: at.slice(-50), ended: null }))
  } catch { /* counted from what's there next time */ }
  return { starts: at.length, at, started }
}
// On its way out: how (quit or relaunch) and who started it, for the next start to say; how null,
// not after all (a quit that was called off). Synchronous: it can be the last thing the app does.
function ending(data, how, by, now = Date.now()) {
  try {
    const was = JSON.parse(fs.readFileSync(startsFile(data), 'utf8'))
    fs.writeFileSync(startsFile(data), JSON.stringify({ at: Array.isArray(was?.at) ? was.at : [], ended: how ? { how, by, at: now } : null }))
    return true
  } catch { return false }
}

// ---------- Settling ----------
// A window's renderer or the graphics process went away: before it's written down, a few seconds
// (ms) to see whether it was part of the app ending, and whether it came back. Ending (closing():
// quitting, relaunching, the computer shutting down, an update's installer) as it went or in those
// seconds: it was part of that, and nothing is written down (macOS can end the graphics process a
// moment before the app hears it's to quit, and the app hears of each on a different thread).
// Otherwise recovered: whether the window in front drew a frame (drew(): a promise of true, false,
// or null with no window in front to tell by), else whether a window finished loading since
// (loaded(): true, false for a load that failed, null for none), else null. { recovered }, or null.
async function settle({ closing, loaded = () => null, drew = async () => null, ms = 5000, step = 250, sleep = (t) => new Promise((r) => setTimeout(r, t)) }) {
  if (closing()) return null
  let drawn = null
  Promise.resolve().then(drew).then((v) => { drawn = typeof v === 'boolean' ? v : null }, () => { drawn = null })
  for (let t = 0; t < ms; t += step) {
    await sleep(step)
    if (closing()) return null
  }
  const l = loaded()
  return { recovered: typeof drawn === 'boolean' ? drawn : typeof l === 'boolean' ? l : null }
}

// A crash written down as settling (note, with settling: true) taken back: the app was ending as it
// went. By the server, which keeps it; when it isn't answering, from cache/crash.json here.
async function drop(id, { base, data, fetch = globalThis.fetch }) {
  try {
    const r = await fetch(`${base}/api/crashes/drop`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }), signal: AbortSignal.timeout(3000) })
    if (r.ok) return true
  } catch { /* the server isn't answering: here */ }
  const file = path.join(data, 'cache', 'crash.json')
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (c?.settling && c.id === id) fs.rmSync(file, { force: true })
    return true
  } catch { return false }
}
// As the app starts: a crash still settling from the last run (it ended before the crash was made
// sure of) kept, with no telling whether it came back, when that run ended without a word (keep);
// let go when it said it was quitting or relaunching. Asked of the server when cache/crash.json has
// one; when the server isn't answering, done to the file here, before the app starts a server.
// 'kept', 'dropped' or null (none).
async function leftOver(keep, { base, data, fetch = globalThis.fetch }) {
  const file = path.join(data, 'cache', 'crash.json')
  let c = null
  try { c = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null }
  if (!c?.settling) return null
  try {
    const r = await fetch(`${base}/api/crashes/left`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ keep: !!keep }), signal: AbortSignal.timeout(1500) })
    if (r.ok) return keep ? 'kept' : 'dropped'
  } catch { /* the server isn't answering: here */ }
  try {
    if (!keep) { fs.rmSync(file, { force: true }); return 'dropped' }
    const kept = { ...c, context: { ...(c.context || {}), recovered: null } }
    delete kept.settling
    fs.writeFileSync(file, JSON.stringify(kept))
    return 'kept'
  } catch { return null }
}

// Where the server's output goes: logs/server.log, its last 256 KB kept from before. An open file
// for the server's stdout and stderr, or 'ignore' when it can't be opened.
function serverLog(data) {
  const file = path.join(data, 'logs', 'server.log')
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const size = fs.statSync(file, { throwIfNoEntry: false })?.size || 0
    if (size > 1024 * 1024) fs.writeFileSync(file, fs.readFileSync(file).subarray(-256 * 1024))
    const fd = fs.openSync(file, 'a')
    fs.writeSync(fd, `\n---- ${new Date().toISOString()} Bridge AI's server started\n`)
    return fd
  } catch { return 'ignore' }
}

// A crash, kept for the server to offer when the window is back. The server takes it when it's up
// (POST /api/crashes); when it isn't, it's written where the server looks, unless the server just
// wrote down a crash of its own (an error nothing caught: its own words say more).
async function note(crash, { base, data, version, fetch = globalThis.fetch }) {
  if (!crash) return false
  if (crash.kind !== 'server') {
    try {
      const r = await fetch(`${base}/api/crashes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(crash), signal: AbortSignal.timeout(3000) })
      if (r.ok) return true
    } catch { /* the server isn't answering: write it down here */ }
  }
  const file = path.join(data, 'cache', 'crash.json')
  try {
    const was = fs.statSync(file, { throwIfNoEntry: false })
    if (crash.kind === 'server' && was && Date.now() - was.mtimeMs < 15000) return false
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify({ ...crash, at: new Date().toISOString(), version }))
    if (crash.kind === 'server') fs.appendFileSync(path.join(data, 'logs', 'server.log'), `---- ${new Date().toISOString()} Bridge AI's server ${crash.reason}\n`)
    return true
  } catch { return false }
}

// A failure before the server was there to count it: written down (cache/failures.json, its cause and
// a line, the last 20), once a run for each cause; the server counts each as it starts (failures.js
// fromDesktop) and keeps its line for Report this.
const noted = new Set()
function failed(data, cause, line = '') {
  if (!/^fail\.start\.[a-z][a-zA-Z]+$/.test(cause) || noted.has(cause)) return false
  noted.add(cause)
  const file = path.join(data, 'cache', 'failures.json')
  try {
    let list = []
    try { list = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { /* none yet */ }
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify([...(Array.isArray(list) ? list : []), { cause, line: String(line).slice(0, 300), at: new Date().toISOString() }].slice(-20)))
    return true
  } catch { return false }
}

module.exports = { fromWindowGone, fromChildGone, fromServerExit, exitOf, starting, ending, settle, drop, leftOver, serverLog, note, failed }
