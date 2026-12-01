// On battery or plugged in, as the desktop app hears it from the system (desktop/footprint.js:
// Electron's powerMonitor, on macOS, Windows and Linux), so the background work Bridge AI chooses to
// do does less while the computer runs on its battery, and says so (Settings › About & Updates ›
// What Bridge AI Uses). On unless turned off there (battery.lighter: false).
//
// What does less: each of these waits three times as long between looks (every(), repeat()):
//   your other computers, looked at every 45 seconds instead of 15 (machines.js);
//   meetings coming up, for their suggestions to prepare with, every 3 minutes instead of every
//     minute (meetprep.js);
//   long sessions, for tidying while they're idle, every 3 minutes instead of every minute
//     (compact.js);
//   what your agents do, noted for Insights while no window is open, every 90 seconds instead of
//     30, and the agents themselves every 45 seconds instead of 15 while none is working and no
//     window is open (index.js);
//   About You, made again from what's new at most every 45 minutes instead of 15 (memoryview.js);
//   each provider's list of models, asked for every 18 hours instead of 6 (livemodels.js).
// Your agents, meetings, dictation, routines and anything you ask for go on as usual.
//
// A word from the app counts for 12 minutes: it says so as the power changes and every 5 minutes,
// so one that has closed doesn't leave the server thinking it's on battery. With no desktop app (a
// browser, Docker), it isn't known, and nothing changes.

const FORGET_MS = 12 * 60_000
export const SLOWER = 3
let conf = {}
export const configure = (c) => { conf = c || {} }
let said = null // { on, at }

const fresh = () => !!said && Date.now() - said.at < FORGET_MS
// What the app said: on battery (true) or plugged in (false), said in the log as it changes.
export function set(on) {
  const before = onBattery()
  said = { on: !!on, at: Date.now() }
  if (onBattery() && !before) since = Date.now()
  if (onBattery() !== before) console.log(onBattery() ? `On battery: Bridge AI does less in the background${lighter() ? '' : ' (not: Do Less on Battery is off)'} until it's plugged in.` : 'Plugged in: background work as usual.')
  return state()
}
// Known: the desktop app has said, lately.
export const known = () => fresh()
export const onBattery = () => fresh() && said.on
// Doing less now: on battery, with Do Less on Battery on.
export const lighter = () => onBattery() && conf.battery?.lighter !== false
// { known, on, lighter, since }: since, when it went on battery.
let since = null
export function state() {
  const on = onBattery()
  if (!on) since = null
  return { known: known(), on, lighter: lighter(), since: on && since ? new Date(since).toISOString() : null }
}
// How long background work waits: ms, or SLOWER times it while doing less.
export const every = (ms) => (lighter() ? ms * SLOWER : ms)
// fn every ms (every(ms) on battery), each wait worked out as the last one ends, so going on battery
// or off takes effect at the next. { stop }.
export function repeat(fn, ms, { unref = true } = {}) {
  let t = null
  let stopped = false
  const go = () => {
    if (stopped) return
    t = setTimeout(async () => {
      try { await fn() } catch { /* the next one */ }
      go()
    }, every(typeof ms === 'function' ? ms() : ms))
    if (unref) t.unref?.()
  }
  go()
  return { stop() { stopped = true; clearTimeout(t) } }
}
