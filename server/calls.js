// Calls on this computer: which apps are using a microphone (native/callwatch, macOS 14 or later),
// so meeting notes can offer to start when a call does and to stop when it ends, like Granola.
// A call app has to keep the mic for a few seconds to count (a quick device check isn't a call),
// and has to let go of it for a few more to count as ended (a blip isn't the end).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { IS_MAC, screenTool } from './paths.js'
import { execTool } from './screenhelper.js'

// The apps calls happen in, by bundle ID. A browser's helper processes carry its ID plus more.
const APPS = [
  ['us.zoom.xos', 'Zoom'], ['com.microsoft.teams2', 'Teams'], ['com.microsoft.teams', 'Teams'], ['com.apple.FaceTime', 'FaceTime'],
  ['com.tinyspeck.slackmacgap', 'Slack'], ['com.cisco.webexmeetingsapp', 'Webex'], ['Cisco-Systems.Spark', 'Webex'], ['com.hnc.Discord', 'Discord'],
  ['com.skype.skype', 'Skype'], ['net.whatsapp.WhatsApp', 'WhatsApp'], ['ru.keepcoder.Telegram', 'Telegram'], ['com.amazon.Amazon-Chime', 'Chime'],
  ['co.around.Around', 'Around'], ['com.gather.Gather', 'Gather'], ['com.loom.desktop', 'Loom'],
  ['com.google.Chrome', 'Chrome'], ['com.microsoft.edgemac', 'Edge'], ['com.apple.Safari', 'Safari'], ['com.apple.WebKit', 'Safari'],
  ['org.mozilla.firefox', 'Firefox'], ['company.thebrowser.Browser', 'Arc'], ['com.brave.Browser', 'Brave'], ['com.vivaldi.Vivaldi', 'Vivaldi'],
  ['com.operasoftware.Opera', 'Opera'], ['com.openai.atlas', 'ChatGPT Atlas'],
]
// Their names, as a meeting has them (callApps): what a line in the log may name a call app by.
export const APP_NAMES = new Set(APPS.map(([, n]) => n))
export const BROWSERS = new Set(['Chrome', 'Edge', 'Safari', 'Firefox', 'Arc', 'Brave', 'Vivaldi', 'Opera', 'ChatGPT Atlas'])
const appOf = (bundle) => APPS.find(([id]) => bundle === id || bundle.startsWith(`${id}.`))?.[1] || null
const START_MS = Number(process.env.BRIDGE_CALL_START_MS || 3000)
const END_MS = Number(process.env.BRIDGE_CALL_END_MS || 8000)

export const watchBin = () => {
  const f = process.env.BRIDGE_CALLWATCH || screenTool('callwatch')
  return (IS_MAC || process.env.BRIDGE_CALLWATCH) && fs.existsSync(f) ? f : null
}

// using: app -> since (has the mic now); calls: app -> since (counted as a call); gone: app -> at.
const using = new Map()
const calls = new Map()
const gone = new Map()
const timers = new Map()
const listeners = new Set()
let proc = null
let wanted = false
export const on = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
const emit = (e) => { for (const fn of listeners) { try { fn(e) } catch { /* a listener's problem */ } } }

function seen(apps) {
  const now = Date.now()
  for (const app of apps) {
    if (!using.has(app)) using.set(app, now)
    gone.delete(app)
    clearTimeout(timers.get(`end:${app}`))
    if (!calls.has(app) && !timers.has(`start:${app}`)) {
      timers.set(`start:${app}`, setTimeout(() => {
        timers.delete(`start:${app}`)
        if (!using.has(app) || calls.has(app)) return
        calls.set(app, using.get(app))
        emit({ type: 'start', app, at: new Date(calls.get(app)).toISOString() })
      }, START_MS))
    }
  }
  for (const app of [...using.keys()]) {
    if (apps.includes(app)) continue
    using.delete(app)
    clearTimeout(timers.get(`start:${app}`)); timers.delete(`start:${app}`)
    if (!calls.has(app)) continue
    gone.set(app, now)
    timers.set(`end:${app}`, setTimeout(() => {
      timers.delete(`end:${app}`)
      if (using.has(app) || !calls.has(app)) return
      calls.delete(app)
      emit({ type: 'end', app, at: new Date(gone.get(app)).toISOString() })
    }, END_MS))
  }
}

export function start() {
  wanted = true
  if (proc) return true
  const bin = watchBin()
  if (!bin) return false
  // Each watcher only speaks for itself: one stopped and replaced (Notice calls off and on again)
  // can't end the new one's calls or clear it when it exits.
  const child = proc = spawn(bin, [], { stdio: ['ignore', 'pipe', 'ignore'] })
  child.unref?.()
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    if (proc !== child) return
    let d
    try { d = JSON.parse(line) } catch { return }
    seen([...new Set((d.input || []).map((p) => appOf(String(p.bundle || ''))).filter(Boolean))])
  })
  child.on('error', () => { if (proc === child) proc = null })
  child.on('exit', () => {
    if (proc !== child) return
    proc = null
    seen([])
    // Gone by itself: back in a while, as long as it's still wanted.
    if (wanted) setTimeout(() => { if (wanted && !proc) start() }, 15000).unref?.()
  })
  return true
}

export function stop() {
  wanted = false
  const p = proc
  proc = null
  if (p) try { p.kill('SIGTERM') } catch { /* gone */ }
  for (const t of timers.values()) clearTimeout(t)
  timers.clear(); using.clear(); calls.clear(); gone.clear()
}
process.once('exit', () => { if (proc) try { proc.kill('SIGTERM') } catch { /* gone */ } })

// The titles of a call app's windows, which say which meeting it is (Teams names the meeting in its
// window's title; a browser, the tab in front): when macOS already lets Bridge AI Screen read them,
// through Accessibility (which dictation's typing uses) or Screen Recording. It never asks. [] when it can't,
// or off a Mac. Kept a few seconds, as each window asks.
const seenTitles = new Map() // app -> { at, titles }
export function windowTitles(app) {
  const bin = watchBin()
  const ids = APPS.filter(([, a]) => a === app).map(([id]) => id)
  if (!bin || !ids.length) return Promise.resolve([])
  const was = seenTitles.get(app)
  if (was && Date.now() - was.at < 5000) return Promise.resolve(was.titles)
  return new Promise((resolve) => {
    execTool('callwatch', ['windows', ...ids], { direct: bin, timeout: 3000, maxBuffer: 256 * 1024 }, (err, out) => {
      let titles = []
      try { titles = (JSON.parse(String(out || '').trim().split('\n')[0]).windows || []).map((w) => String(w.title || '').slice(0, 300)).filter(Boolean).slice(0, 20) } catch { /* an older callwatch, or none */ }
      // (Not kept when it didn't run: in the Mac app, the app lets it only when one of its windows asks.)
      if (!err) seenTitles.set(app, { at: Date.now(), titles })
      resolve(titles)
    })
  })
}

// Screen Recording (Bridge AI Screen's), which lets Bridge AI look at the call's window as people
// talk and read the names it shows (who's talking, captions), to put names on the transcript.
// screen(): whether macOS allows it, never asking (null off a Mac, or with no callwatch), kept for a
// moment as each look asks; fresh: looked at now (you came back to the window, from System
// Settings). Each look is a callwatch of its own, so a switch turned on there counts from the next
// one. screenAsk(): the same, asking macOS the first time (its own window, naming Bridge AI
// Screen), for Allow on a meeting. started: when this server started, so a page can tell
// whether Bridge AI has restarted since it asked for that.
export const started = new Date().toISOString()
// (Each look at a window, and Screen Recording, is Bridge AI Screen's in the Mac app: screenhelper.js.)
const once = (args, ms = 5000, maxBuffer = 64 * 1024) => new Promise((resolve) => {
  const bin = watchBin()
  if (!bin) return resolve(null)
  execTool('callwatch', args, { direct: bin, timeout: ms, maxBuffer }, (err, out) => {
    try { resolve(JSON.parse(String(out || '').trim().split('\n')[0])) } catch { resolve(null) }
  })
})
let screenSaid = { at: 0, allowed: null }
const SCREEN_RECHECK_MS = Number(process.env.BRIDGE_SCREEN_RECHECK_MS || 30_000)
export async function screen({ fresh = false } = {}) {
  if (!fresh && Date.now() - screenSaid.at < SCREEN_RECHECK_MS) return screenSaid.allowed
  const r = await once(['screen'])
  screenSaid = { at: Date.now(), allowed: typeof r?.allowed === 'boolean' ? r.allowed : null }
  return screenSaid.allowed
}
export async function screenAsk() {
  const r = await once(['screen-ask'], 60_000)
  screenSaid = { at: Date.now(), allowed: typeof r?.allowed === 'boolean' ? r.allowed : null }
  return screenSaid.allowed
}
// The words on the call app's window, or null (not allowed, no window on screen): a picture of it
// read on this Mac by callwatch itself, which hands over only the words (no picture is written).
// capturing(): one is being taken, or was a moment ago. macOS counts it as the screen being
// recorded, as a share is, so the desktop app (which moves the floating card out of a share) is told
// it's Bridge AI's own (/api/calls); callwatch sharing's word trails it by a second and a half.
let shooting = 0
let shotAt = 0
const SHOT_TAIL_MS = 3000
export const capturing = () => shooting > 0 || Date.now() - shotAt < SHOT_TAIL_MS
// A call in a browser: which of its windows is the call (callwatch callwindow: the biggest whose tab
// in front names a call service, read inside callwatch, its title never handed out), kept a few
// seconds. Its words and faces come from that window only, never the biggest of the browser's (which
// can be showing any tab); with none, none at all. picked(): the one picked, for the desktop app,
// which lets the server look at a browser only at that window (main.js callLooks).
let picked = null // { app, id, site, at }
const PICK_MS = 10_000
export const pickedWindow = () => (picked && Date.now() - picked.at < 3 * PICK_MS ? { app: picked.app, id: picked.id, site: picked.site } : null)
export async function callWindow(app) {
  if (!BROWSERS.has(app)) return null
  if (picked?.app === app && Date.now() - picked.at < PICK_MS) return picked
  const ids = APPS.filter(([, a]) => a === app).map(([id]) => id)
  if (!ids.length || !watchBin()) return null
  const r = await once(['callwindow', ...ids], 10_000)
  picked = r?.ok && Number.isInteger(r.id) && r.id > 0 ? { app, id: r.id, site: typeof r.site === 'string' ? r.site.slice(0, 20) : null, at: Date.now() } : null
  return picked
}
// (A browser's: its call's window, or nothing.)
const windowOf = async (app) => { if (!BROWSERS.has(app)) return []; const w = await callWindow(app); return w ? ['--window', String(w.id)] : null }
export async function words(app) {
  const ids = APPS.filter(([, a]) => a === app).map(([id]) => id)
  if (!ids.length || !watchBin()) return null
  const win = await windowOf(app)
  if (!win) return null
  shooting++
  let r
  try { r = await once(['words', ...win, ...ids], 10_000, 256 * 1024) } finally { shooting--; shotAt = Date.now() }
  if (r?.error === 'not-allowed') screenSaid = { at: Date.now(), allowed: false }
  return r?.ok && typeof r.text === 'string' ? r.text : null
}

// The faces on the call's video and how each mouth moved, over a burst of pictures of its window
// (sights.js): what callwatch faces says, or null (not allowed, no window). Taken and read in its own
// process, and no picture is written. Counted as capturing, as a picture is.
export async function faces(app, { frames = 6, gap = 160 } = {}) {
  const ids = APPS.filter(([, a]) => a === app).map(([id]) => id)
  if (!ids.length || !watchBin()) return null
  const win = await windowOf(app)
  if (!win) return null
  shooting++
  let r
  try { r = await once(['faces', String(frames), String(gap), ...win, ...ids], 15_000) } finally { shooting--; shotAt = Date.now() }
  if (r?.error === 'not-allowed') screenSaid = { at: Date.now(), allowed: false }
  return r?.ok ? r : null
}

// What's going on now: { watching, calls: [{ app, since, browser }] }.
// The watcher's process, while it runs (What Bridge AI Uses: footprint.js).
export const pid = () => proc?.pid || null
export function now() {
  return { watching: !!proc, calls: [...calls].map(([app, since]) => ({ app, since: new Date(since).toISOString(), browser: BROWSERS.has(app) })) }
}
