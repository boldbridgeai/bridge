// This computer's own readings, as tools with screens of their own (src/tools.js screen: true):
// Network Speed, What's Using Space, Battery Health and Disk Speed. Each runs as any tool's job
// does (index.js): how far it's got is in its data as it goes (the screen's dial or bar), and what
// it found once it's done is kept on the computer (the last few runs, tools-kept.json), so a phone
// shows this computer's results, and Test Again has the earlier ones beside it.
//
// Nothing on the computer changes but Disk Speed's own test file, made in the folder you pick and
// deleted after (never on a disk that's nearly full). Nothing is sent anywhere but Network Speed's
// test data: to Apple's servers through the Mac's own networkQuality, or elsewhere to Cloudflare's
// speed test (speed.cloudflare.com's __down and __up, as Cloudflare's own speedtest uses them:
// github.com/cloudflare/speedtest), which its screen says before it starts, and after it a few
// requests to your relay's health check, timed, when you have a relay. What's Using Space only
// reads sizes, and never goes into a folder macOS would ask about first, unless it's the one you
// picked: it says what it left out.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { why } from './why.js'
import { holding } from '../holding.js'

const IS_MAC = process.platform === 'darwin'
const IS_WIN = process.platform === 'win32'
const HOME = os.homedir()
const under = (p, dir) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep)
const tilde = (p) => (under(p, HOME) ? `~${p.slice(HOME.length)}` : p)
// A folder as typed: ~ for home, and one with no / at its start is in the home folder too.
const untilde = (p) => { const s = String(p || '').trim().replace(/^~(?=$|[\\/])/, HOME); return !s || path.isAbsolute(s) ? s : path.join(HOME, s) }

// What the server gives it (index.js): where results are kept (kept), the folders macOS asks about
// (guardOf, mayLook, noteAsked), the cloud drives (cloudOf), the folders Bridge AI keeps out of
// (keptOut), the drives (drives), where a folder is as a root and a path (locate), and this
// computer's name. A test gives its own.
let deps = {}
export function configure(d) { deps = { ...deps, ...d } }

// ---------- Kept results ----------
// The last few of each, newest first: what the screen and the phone show before anything runs.
// (Recommendations' last look, what went to the Trash from it, what's set aside as it goes, and
// what couldn't go to the Trash or back: space.js.)
const KEEP = { 'net-speed': 6, 'disk-speed': 6, battery: 1, space: 1, 'space-recs': 1, 'space-freed': 30, 'space-moving': 1, 'space-aside': 1, 'pq-check': 6 }
let kept = null
function load() {
  if (kept) return kept
  try { kept = JSON.parse(fs.readFileSync(deps.kept(), 'utf8')) || {} } catch { kept = {} }
  return kept
}
export function keptOf(id) { return (deps.kept ? load()[id] : null) || [] }
export function keep(id, result) {
  if (!deps.kept) return
  const k = load()
  k[id] = [result, ...(k[id] || [])].slice(0, KEEP[id] || 1)
  try {
    const file = deps.kept()
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(k))
    fs.renameSync(tmp, file)
  } catch { /* a disk that can't be written: kept for this run only */ }
}
// (A test's fresh start.)
export const forgetKept = () => { kept = null }

// ---------- Sizes, as people read them ----------
export const fmtBytes = (n) => {
  if (n == null || !Number.isFinite(n)) return ''
  const u = ['bytes', 'KB', 'MB', 'GB', 'TB']
  let i = 0, x = n
  while (x >= 1000 && i < u.length - 1) { x /= 1000; i++ }
  return i === 0 ? `${Math.round(x)} bytes` : `${x >= 100 ? Math.round(x) : x >= 10 ? x.toFixed(1).replace(/\.0$/, '') : x.toFixed(2).replace(/\.?0+$/, '')} ${u[i]}`
}
const median = (l) => { const s = l.filter(Number.isFinite).sort((a, b) => a - b); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const pct = (l, p) => { const s = l.filter(Number.isFinite).sort((a, b) => a - b); if (!s.length) return null; return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))] }
const round = (x, d = 0) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d)

// A program a test stands in for may be a Node script (stand-ins/*.cjs): run with Node.
const runProg = (c, bin, args, o) => (/\.[cm]?js$/.test(bin) ? c.run(process.execPath, [bin, ...args], o) : c.run(bin, args, o))

// ---------- A disk ----------
// Its size and free room (statfs), as the folder's disk has them; a test says its own
// (BRIDGE_TOOLS_STATFS: {"total":…,"free":…}).
export async function diskOf(dir) {
  if (process.env.BRIDGE_TOOLS_STATFS) {
    try { const x = JSON.parse(process.env.BRIDGE_TOOLS_STATFS); return { total: x.total, free: x.free, used: x.total - x.free } } catch { /* as it is */ }
  }
  const s = await fsp.statfs(dir)
  const total = Number(s.blocks) * Number(s.bsize)
  const free = Number(s.bavail) * Number(s.bsize)
  return { total, free, used: Math.max(0, total - free) }
}
// The drive a folder is on, from the drives the server knows ({ dir, label, boot }), and its name
// (Macintosh HD).
async function driveOf(dir) {
  const list = await deps.drives?.().catch(() => []) || []
  return list.filter((d) => under(dir, d.dir)).sort((a, b) => b.dir.length - a.dir.length)[0] || null
}
const diskName = async (dir) => (await driveOf(dir))?.label || null
// Nearly full: what would be left after `more` bytes is under 5% of the disk, or under 2 GB.
export const nearlyFull = (disk, more = 0) => disk.free - more < Math.max(disk.total * 0.05, 2e9)

// A folder the form gives (~ for home): there, a folder, not one Bridge AI keeps out of. From
// another device, not one macOS would ask about first (nobody's at the computer to answer).
async function folderOf(raw, { fallback, here }) {
  const typed = String(raw || '').trim()
  const abs = path.resolve(typed ? untilde(typed) : fallback)
  // (From another device, one macOS asks about is refused by its path alone: nothing in it is
  // looked at, so its question never comes up with nobody there.)
  try { deps.notFromAfar?.(abs, { here }) } catch (e) { throw why(e.message, null) }
  let real
  try { real = await fsp.realpath(abs) } catch { throw why(`There's no folder at ${tilde(abs)}.`, 'Pick another folder.') }
  const st = await fsp.stat(real).catch(() => null)
  if (!st?.isDirectory()) throw why(`${tilde(abs)} isn't a folder.`, 'Pick a folder.')
  if ((await holding(real, deps.keptOut?.() || [])).length) throw why('Bridge AI keeps out of that folder: it holds keys.', 'Pick another folder.')
  try { deps.notFromAfar?.(real, { here }) } catch (e) { throw why(e.message, null) }
  return real
}

// ---------- Network Speed ----------
// On a Mac, its own networkQuality (macOS 12 and later): download and upload capacity,
// responsiveness in round trips a minute (RPM) and idle latency, read from its JSON (-c; fields as
// `man networkQuality` lists them). Elsewhere, or a Mac without it, Cloudflare's speed test.
export const nqBin = () => process.env.BRIDGE_NETWORKQUALITY || '/usr/bin/networkQuality'
export const speedBase = () => (process.env.BRIDGE_SPEEDTEST_URL || 'https://speed.cloudflare.com').replace(/\/+$/, '')
// apple, or cloudflare. (A test names a stand-in for networkQuality on any computer, or "none".)
export function netVia() {
  const nq = process.env.BRIDGE_NETWORKQUALITY
  if (nq === 'none') return 'cloudflare'
  return (IS_MAC || nq) && fs.existsSync(nqBin()) ? 'apple' : 'cloudflare'
}
// Responsiveness in words, by the IETF's draft that defines RPM (draft-ietf-ippm-responsiveness):
// 300 RPM or less (200 ms or more under load) poor, from 1000 (60 ms) good, from 6000 (10 ms)
// excellent, fair between.
export const rpmWord = (rpm) => (rpm == null ? null : rpm >= 6000 ? 'Excellent' : rpm >= 1000 ? 'Good' : rpm > 300 ? 'Fair' : 'Poor')
const mbps = (bps) => { const n = Number(bps); return Number.isFinite(n) && n > 0 ? round(n / 1e6, 1) : null }
const num = (x) => { const n = Number(x); return Number.isFinite(n) && n > 0 ? n : null }
// networkQuality -c's JSON: throughput in bits a second, responsiveness in RPM (with -s, one each
// way: their mean), base_rtt in ms. null when it isn't its JSON; { error } when it says it failed.
export function parseNetworkQuality(text) {
  const s = String(text || '')
  const at = s.indexOf('{')
  if (at < 0) return null
  let j
  try { j = JSON.parse(s.slice(at, s.lastIndexOf('}') + 1)) } catch { return null }
  if (!j || typeof j !== 'object') return null
  const down = mbps(j.dl_throughput), up = mbps(j.ul_throughput)
  if (j.error_code != null && down == null) return { error: { code: j.error_code, domain: j.error_domain || null } }
  const both = [num(j.dl_responsiveness), num(j.ul_responsiveness)].filter(Boolean)
  const rpm = num(j.responsiveness) ?? (both.length ? both.reduce((a, b) => a + b, 0) / both.length : null)
  if (down == null && up == null && rpm == null) return null
  return { via: 'apple', down, up, rpm: rpm == null ? null : Math.round(rpm), latency: round(num(j.base_rtt), 1), jitter: jitterOf(j.il_h2_req_resp), iface: typeof j.interface_name === 'string' ? j.interface_name.slice(0, 20) : null }
}
// Jitter: how much the time to answer moves from one request to the next, idle (the mean of the
// differences, as Cloudflare's speed test works it out). null with fewer than three.
export const jitterOf = (l) => { const s = (Array.isArray(l) ? l : []).map(Number).filter(Number.isFinite); if (s.length < 3) return null; let d = 0; for (let i = 1; i < s.length; i++) d += Math.abs(s[i] - s[i - 1]); return round(d / (s.length - 1), 1) }

// ---------- Will calls be smooth? ----------
// A video call in HD sends and takes about 3 Mbps each way (Zoom's, Meet's and Teams' own figures
// are 1.5 to 3.8); under 1.5 even its smaller picture struggles. Delay past 100 ms is heard as
// people talking over each other and past 250 ms makes a call hard (ITU-T G.114's 150 ms one way);
// jitter past 30 ms makes the call's own buffer drop words. Responsiveness that's poor (300 RPM or
// less: 200 ms or more under load) means a call stutters while something else uses the connection.
// level: smooth, may (may stutter) or poor (will struggle); why: what holds it back, worst first.
export function callsOf(r) {
  if (!r || (r.up == null && r.down == null)) return null
  let level = 0
  const why = []
  const one = (bad, x, worse, fair, w) => { if (x == null) return; const n = bad(x, worse) ? 2 : bad(x, fair) ? 1 : 0; if (n) { level = Math.max(level, n); why.push([n, w]) } }
  const less = (x, y) => x < y, more = (x, y) => x > y
  one(less, r.up, 1.5, 3, 'upload')
  one(less, r.down, 1.5, 3, 'download')
  one(more, r.latency, 250, 100, 'latency')
  one(more, r.jitter, 60, 30, 'jitter')
  if (r.rpm != null && r.rpm <= 300) { level = Math.max(level, 1); why.push([1, 'busy']) }
  return { level: ['smooth', 'may', 'poor'][level], why: why.sort((a, b) => b[0] - a[0]).map((x) => x[1]) }
}
const CALL_WORDS = { upload: 'the upload is under what a video call sends', download: 'the download is under what a video call takes', latency: 'answers take long', jitter: 'answers come unevenly', busy: 'it slows down when the connection is busy' }
export const callsLine = (c) => (!c ? '' : c.level === 'smooth' ? 'Calls will be smooth.' : `Calls ${c.level === 'poor' ? 'will struggle' : 'may stutter'}: ${c.why.map((w) => CALL_WORDS[w]).join(', ')}.`)

// ---------- The relay ----------
// How quickly your relay answers (what your phone's requests go through): five requests to its health
// check, the middle one's time. null with no relay; { error } when it didn't answer.
export async function relayTime(c) {
  const url = deps.relay?.()
  if (!url) return null
  const times = []
  for (let i = 0; i < 5 && !c.signal?.aborted; i++) {
    const s = performance.now()
    try {
      const r = await fetch(`${url}/_relay/health`, { signal: AbortSignal.any([AbortSignal.timeout(5000), ...(c.signal ? [c.signal] : [])]), cache: 'no-store' })
      await r.arrayBuffer()
      if (r.ok) times.push(performance.now() - s)
    } catch { /* one lost */ }
  }
  return times.length ? { ms: Math.round(median(times)) } : { error: true }
}
// In a line: "Download 412 Mbps, upload 38 Mbps, responsiveness Good (1,240 RPM), idle latency 21 ms."
export function netLine(r) {
  const n = (x) => Number(x).toLocaleString('en-US')
  return [r.down != null && `Download ${n(r.down)} Mbps`, r.up != null && `upload ${n(r.up)} Mbps`, r.rpm != null && `responsiveness ${rpmWord(r.rpm)} (${n(r.rpm)} RPM)`, r.latency != null && `idle latency ${n(r.latency)} ms`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase()) + '.'
}

async function viaApple(c) {
  const started = Date.now()
  // (Its JSON comes at the end, so how far it's got is by the time it usually takes.)
  const tick = setInterval(() => {
    const s = (Date.now() - started) / 1000
    c.progress(Math.min(0.95, s / 20))
    c.data({ via: 'apple', phase: 'testing', seconds: Math.round(s) })
  }, 500)
  let out
  try {
    // (Any exit code: when it can't finish, its JSON says why.)
    out = await runProg(c, nqBin(), ['-c'], { timeout: 3 * 60_000, okCodes: Array.from({ length: 256 }, (_, i) => i) })
  } finally { clearInterval(tick) }
  const r = parseNetworkQuality(out)
  if (!r) throw why('The Mac\'s network test didn\'t say how it went.', 'Check that this Mac is online, and test again.')
  if (r.error) throw why(`The Mac's network test couldn't finish (${r.error.domain ? `${r.error.domain} ` : ''}${r.error.code}).`, 'Check that this Mac is online, and test again.')
  return r
}

// Cloudflare's speed test, as its own engine measures (github.com/cloudflare/speedtest): latency as
// the time to the first byte of GET __down?bytes=0, less the server's own time (its Server-Timing
// header); download as bytes over the time they took to arrive, from GETs of __down?bytes=N; upload
// from POSTs of N bytes to __up; each the 90th percentile of the runs that took long enough to count;
// responsiveness from the latency measured while the download runs (RPM = 60,000 / ms).
const serverMs = (r) => { const m = /dur=([\d.]+)/.exec(r.headers.get('server-timing') || ''); return m ? Number(m[1]) : 0 }
async function viaCloudflare(c, { now = () => performance.now(), budget = { down: 10_000, up: 8_000 } } = {}) {
  const base = speedBase()
  const signal = c.signal
  const r = { via: 'cloudflare', down: null, up: null, rpm: null, latency: null, jitter: null }
  const say = (phase, frac, extra = {}) => { c.progress(frac); c.data({ via: 'cloudflare', phase, ...r, ...extra }) }
  const get = async (bytes) => {
    const s = now()
    const res = await fetch(`${base}/__down?bytes=${bytes}`, { signal, cache: 'no-store' })
    const h = now()
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status })
    return { res, s, h, server: serverMs(res) }
  }
  const ping = async () => { const { res, s, h, server } = await get(0); await res.arrayBuffer(); return Math.max(0.1, h - s - server) }
  const fail = (e) => {
    if (signal.aborted) throw why('Stopped.', null)
    throw why(`Network Speed couldn't reach Cloudflare's speed test${e?.status ? ` (it answered ${e.status})` : ''}.`, 'Check that this computer is online, and test again.')
  }
  try {
    // Idle latency.
    const idle = []
    for (let i = 0; i < 8; i++) { idle.push(await ping()); say('latency', 0.02 + 0.08 * (i / 8)) }
    r.latency = round(median(idle), 1)
    r.jitter = jitterOf(idle)
    // Download, with latency measured beside it while it loads the connection.
    const loaded = []
    let loading = true
    const pinger = (async () => { while (loading && !signal.aborted) { await new Promise((ok) => setTimeout(ok, 400)); if (!loading) break; try { loaded.push(await ping()) } catch { /* one lost */ } } })()
    const downs = []
    const startedDown = now()
    try {
      for (const [bytes, times] of [[1e5, 2], [1e6, 3], [1e7, 3], [2.5e7, 2], [1e8, 2], [2.5e8, 1]]) {
        let slow = false
        for (let i = 0; i < times; i++) {
          if (now() - startedDown > budget.down) break
          const { res, h } = await get(bytes)
          let got = 0
          const reader = res.body.getReader()
          let last = h
          for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            got += value.length
            const t = now()
            if (t - last > 250 && t > h) { last = t; say('download', 0.1 + 0.5 * Math.min(1, (t - startedDown) / budget.down), { now: round((got * 8) / ((t - h) / 1000) / 1e6, 1) }) }
          }
          const ms = now() - h
          if (ms >= 10) downs.push({ mbps: (got * 8) / (ms / 1000) / 1e6, ms })
          if (ms > 1500) slow = true
          const best = downs.filter((d) => d.ms >= 200)
          r.down = round(pct((best.length ? best : downs).map((d) => d.mbps), 90), 1)
          say('download', 0.1 + 0.5 * Math.min(1, (now() - startedDown) / budget.down), { now: round(downs.at(-1)?.mbps, 1) })
        }
        if (slow || now() - startedDown > budget.down) break
      }
    } finally { loading = false; await pinger }
    const under = median(loaded.length ? loaded : idle)
    r.rpm = under ? Math.round(60000 / under) : null
    // Upload.
    const ups = []
    const startedUp = now()
    for (const [bytes, times] of [[1e5, 2], [1e6, 3], [1e7, 2], [2.5e7, 2], [5e7, 1]]) {
      let slow = false
      for (let i = 0; i < times; i++) {
        if (now() - startedUp > budget.up) break
        const body = Buffer.alloc(bytes, 0x61)
        const s = now()
        const res = await fetch(`${base}/__up`, { method: 'POST', body, signal, cache: 'no-store', headers: { 'content-type': 'text/plain' } })
        const h = now()
        await res.arrayBuffer()
        if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status })
        const ms = Math.max(1, h - s - serverMs(res) - (r.latency || 0))
        if (ms >= 10) ups.push({ mbps: (bytes * 8) / (ms / 1000) / 1e6, ms })
        if (ms > 1500) slow = true
        const best = ups.filter((d) => d.ms >= 200)
        r.up = round(pct((best.length ? best : ups).map((d) => d.mbps), 90), 1)
        say('upload', 0.6 + 0.4 * Math.min(1, (now() - startedUp) / budget.up), { now: round(ups.at(-1)?.mbps, 1) })
      }
      if (slow || now() - startedUp > budget.up) break
    }
  } catch (e) { if (e?.said) throw e; fail(e) }
  if (r.down == null && r.up == null) throw why('Cloudflare\'s speed test didn\'t measure anything.', 'Test again in a moment.')
  return r
}
export async function netSpeed(c, more = {}) {
  const via = netVia()
  c.data({ via, phase: 'starting' })
  const r = via === 'apple' ? await viaApple(c) : await viaCloudflare(c, more)
  c.data({ ...r, phase: 'relay' })
  const relay = await relayTime(c)
  if (c.signal?.aborted) throw why('Stopped.', null)
  const result = { ...r, calls: callsOf(r), relay, at: new Date().toISOString() }
  c.data(result)
  c.text([netLine(result), callsLine(result.calls), relay?.ms != null ? `Your relay answers in ${relay.ms} ms.` : relay?.error ? 'Your relay didn\'t answer.' : ''].filter(Boolean).join(' '))
  keep('net-speed', result)
}

// ---------- Battery Health ----------
// Its condition, charge cycles, how much it holds compared with new (maximum capacity) and its
// charge now. A Mac's from its own report (system_profiler SPPowerDataType, the words System
// Settings uses), with the battery's own registry (ioreg AppleSmartBattery) for what an older Mac's
// report leaves out; Windows' from its battery report (powercfg /batteryreport /xml); Linux's from
// the kernel's /sys/class/power_supply. A computer with no battery doesn't offer it at all. On a Mac,
// with it: the charger's watts, the apps using the most power now (top's energy impact, by app) and
// the batteries of AirPods, keyboards, trackpads and mice (Bluetooth's report, and the registry's
// for what it leaves out), each read as the battery is: no question asked of macOS. From the
// battery's registry too: its temperature, and whether it's draining while plugged in (the charger
// gives less than the computer uses), said with what to do, as a charger too slow to charge it is.
const flag = (x) => x === true || String(x).toUpperCase() === 'TRUE' || x === 'Yes'
const percent = (x) => { const m = /(\d+(?:\.\d+)?)\s*%?/.exec(String(x ?? '')); return m ? Number(m[1]) : null }
// Worked out from what it holds, where the computer doesn't say (as macOS does at 80%).
const conditionOf = (max) => (max == null ? null : max >= 80 ? 'Good' : 'Worn')
export function parseSystemProfiler(json) {
  let j = json
  if (typeof j === 'string') { try { j = JSON.parse(j) } catch { return null } }
  const items = Array.isArray(j?.SPPowerDataType) ? j.SPPowerDataType : []
  const b = items.find((x) => x?.sppower_battery_health_info || x?.sppower_battery_charge_info)
  if (!b) return null
  const h = b.sppower_battery_health_info || {}
  const ch = b.sppower_battery_charge_info || {}
  const ac = items.find((x) => x?._name === 'sppower_ac_charger_information') || {}
  let charge = num(ch.sppower_battery_state_of_charge)
  // (An Intel Mac's says mAh: what it has now and holds when full.)
  if (charge == null && num(ch.sppower_battery_current_capacity) && num(ch.sppower_battery_max_capacity)) charge = Math.round((ch.sppower_battery_current_capacity / ch.sppower_battery_max_capacity) * 100)
  return {
    source: 'mac', cycles: Number.isFinite(Number(h.sppower_battery_cycle_count)) ? Number(h.sppower_battery_cycle_count) : null,
    condition: typeof h.sppower_battery_health === 'string' ? h.sppower_battery_health : null,
    max: percent(h.sppower_battery_health_maximum_capacity), charge: charge == null ? null : Math.round(charge),
    charging: flag(ch.sppower_battery_is_charging ?? ac.sppower_battery_is_charging), plugged: flag(ac.sppower_battery_charger_connected), full: flag(ch.sppower_battery_fully_charged),
    watts: num(ac.sppower_ac_charger_watts), charger: typeof ac.sppower_ac_charger_name === 'string' ? ac.sppower_ac_charger_name.slice(0, 60) : null,
  }
}
// ioreg -rn AppleSmartBattery: its keys at the top ("CycleCount" = 37) and in BatteryData
// (DesignCapacity=4629). What it holds compared with new: its nominal (else raw, else Intel's)
// full charge over its design capacity. Its temperature, in hundredths of a degree (3012: 30.1 °C),
// and the current into it, in mA: under -100 with a charger in, it's draining while plugged in.
// (ioreg prints a negative current as its 64 bits unsigned: 18446744073709550616 is -1000.)
export function parseIoreg(text) {
  const s = String(text || '')
  if (!/AppleSmartBattery|CycleCount|DesignCapacity/.test(s)) return null
  const key = (k) => { const m = new RegExp(`[\\s{,"]${k}"?\\s*=\\s*(-?\\d+)`).exec(s); return m ? Number(m[1]) : null }
  const signed = (k) => { const m = new RegExp(`[\\s{,"]${k}"?\\s*=\\s*(-?\\d{1,20})\\b`).exec(s); if (!m) return null; try { return Number(BigInt.asIntN(64, BigInt(m[1]))) } catch { return null } }
  const yes = (k) => { const m = new RegExp(`"${k}"\\s*=\\s*(Yes|No)`).exec(s); return m ? m[1] === 'Yes' : null }
  const design = key('DesignCapacity')
  const full = key('NominalChargeCapacity') ?? key('AppleRawMaxCapacity') ?? (key('MaxCapacity') > 100 ? key('MaxCapacity') : null)
  const max = design && full ? Math.min(100, Math.round((full / design) * 100)) : null
  const cur = key('CurrentCapacity')
  // (Its charge: a percentage on Apple silicon, where MaxCapacity is 100; mAh of MaxCapacity on Intel.)
  const charge = cur != null && key('MaxCapacity') === 100 ? cur : cur != null && key('MaxCapacity') > 100 ? Math.round((cur / key('MaxCapacity')) * 100) : key('AppleRawCurrentCapacity') && full ? Math.round((key('AppleRawCurrentCapacity') / full) * 100) : null
  // (The charger: its watts and name, in AdapterDetails.)
  const adapter = /"AdapterDetails" = \{([^}]*)\}/.exec(s)?.[1] || ''
  const watts = num(/"Watts"=(\d+)/.exec(adapter)?.[1])
  const charger = /"Name"="([^"]{1,60})"/.exec(adapter)?.[1] || null
  const t = key('Temperature')
  const temperature = t != null && t >= 500 && t <= 9000 ? round(t / 100, 1) : null
  const plugged = !!yes('ExternalConnected')
  const amps = signed('InstantAmperage') ?? signed('Amperage')
  return { source: 'mac', cycles: key('CycleCount'), condition: null, max, charge, charging: !!yes('IsCharging'), plugged, full: !!yes('FullyCharged'), watts, charger, temperature, draining: plugged && amps != null && amps < -100 }
}
// What to do about the charger, or null: draining while plugged in (the charger gives less than the
// computer uses), or a charger under 30 W it isn't charging on, under 80% (not one macOS holds at
// 80% to spare the battery, which isn't charging either).
export function batteryAdvice(r) {
  if (!r?.plugged) return null
  if (r.draining) return { kind: 'draining', watts: r.watts ?? null }
  if (r.watts != null && r.watts < 30 && !r.charging && !r.full && r.charge != null && r.charge < 80) return { kind: 'slow-charger', watts: r.watts }
  return null
}
const ADVICE_SAID = { draining: (a) => `It's draining while plugged in: ${a.watts ? `its ${a.watts} W charger` : 'the charger'} gives less than this computer uses. A charger with more watts keeps up.`, 'slow-charger': (a) => `It isn't charging on its ${a.watts} W charger. A charger with more watts keeps up.` }

// top -l 2 -o power -stats pid,power,command: its second sample (the first has nothing to compare
// with), each process's energy impact. [{ pid, power }].
export function parseTopPower(text) {
  const lines = String(text || '').split('\n')
  const heads = lines.map((l, i) => (/^\s*PID\s+POWER\b/.test(l) ? i : -1)).filter((i) => i >= 0)
  if (!heads.length) return []
  const out = []
  for (const l of lines.slice(heads.at(-1) + 1)) {
    const m = /^\s*(\d+)\s+([\d.]+)\s/.exec(l)
    if (m) out.push({ pid: Number(m[1]), power: Number(m[2]) })
    else if (l.trim()) break
  }
  return out
}
// An app by its program's path: the first .app it's inside ("Google Chrome" for its helpers too),
// or null for what isn't an app of yours (the system's own, a command).
export const appOf = (p) => { const s = String(p || ''); if (/^\/(System|usr|bin|sbin|Library\/Apple)\//.test(s)) return null; const m = /\/([^/]+)\.app\//.exec(s); return m ? m[1] : null }
// A Bluetooth address as both reports say it (AA:BB:… and aa-bb-…): its 12 hex digits, or null.
const addrOf = (a) => { const s = String(a || '').toLowerCase().replace(/[^0-9a-f]/g, ''); return s.length === 12 ? s : null }
// system_profiler SPBluetoothDataType -json: the devices connected now, each with its batteries
// (main, or left, right and case for earbuds). [{ name, kind, main, left, right, case, address }].
export function parseBluetooth(json) {
  let j = json
  if (typeof j === 'string') { try { j = JSON.parse(j) } catch { return [] } }
  const out = []
  for (const ctl of Array.isArray(j?.SPBluetoothDataType) ? j.SPBluetoothDataType : []) {
    for (const entry of Array.isArray(ctl?.device_connected) ? ctl.device_connected : []) {
      for (const [name, d] of Object.entries(entry || {})) {
        const lv = (k) => percent(d?.[`device_batteryLevel${k}`])
        // (Some, Beats' among them, say one level as Combined.)
        const x = { name: String(name).slice(0, 60), kind: String(d?.device_minorType || '').toLowerCase() || null, main: lv('Main') ?? lv('Combined'), left: lv('Left'), right: lv('Right'), case: lv('Case'), address: addrOf(d?.device_address) }
        if ([x.main, x.left, x.right, x.case].some((v) => v != null)) out.push(x)
      }
    }
  }
  return out
}
// ioreg -r -k BatteryPercent -l: a keyboard's, trackpad's or mouse's own (its Product and
// BatteryPercent), for one Bluetooth's report leaves out. [{ name, kind, main, address }].
export function parseHidBatteries(text) {
  const out = []
  for (const block of String(text || '').split(/\n(?=\+-o )/)) {
    const name = /"Product" = "([^"]{1,60})"/.exec(block)?.[1]
    const pc = /"BatteryPercent" = (\d+)/.exec(block)?.[1]
    if (name && pc != null) out.push({ name, kind: /keyboard/i.test(name) ? 'keyboard' : /trackpad/i.test(name) ? 'trackpad' : /mouse/i.test(name) ? 'mouse' : null, main: Math.min(100, Number(pc)), address: addrOf(/"DeviceAddress" = "([^"]{1,40})"/.exec(block)?.[1]) })
  }
  return out
}
// The apps using the most power now, the five biggest, each app's processes added up (yours only:
// not another account's on this computer).
async function powerApps(c) {
  const top = await runProg(c, process.env.BRIDGE_TOP || '/usr/bin/top', ['-l', '2', '-s', '1', '-n', '15', '-o', 'power', '-U', os.userInfo().username, '-stats', 'pid,power,command'], { timeout: 20_000 }).catch(() => '')
  const rows = parseTopPower(top).filter((x) => x.power > 0)
  if (!rows.length) return []
  const ps = await runProg(c, process.env.BRIDGE_PS || '/bin/ps', ['-o', 'pid=,comm=', '-p', rows.map((x) => x.pid).join(',')], { timeout: 10_000, okCodes: [0, 1] }).catch(() => '')
  const paths = new Map(String(ps).split('\n').map((l) => /^\s*(\d+)\s+(.+)$/.exec(l)).filter(Boolean).map((m) => [Number(m[1]), m[2].trim()]))
  const by = new Map()
  for (const x of rows) { const a = appOf(paths.get(x.pid)); if (a) by.set(a, (by.get(a) || 0) + x.power) }
  return [...by].map(([name, power]) => ({ name, power: round(power, 1) })).sort((a, b) => b.power - a.power).slice(0, 5)
}
// One list from both: each accessory once, told by its Bluetooth address where both say it (a
// keyboard you renamed is "Desk Keyboard" to Bluetooth and "Magic Keyboard" to the registry),
// else by its name. Bluetooth's name and levels, the registry's for what it leaves out. The address
// goes no further.
export function mergeAccessories(bt = [], hid = []) {
  const out = bt.map((b) => ({ ...b }))
  for (const h of hid) {
    const same = out.find((b) => (b.address && h.address ? b.address === h.address : b.name === h.name))
    if (same) { same.main ??= h.main; same.kind ??= h.kind } else out.push({ ...h })
  }
  return out.map(({ address, ...a }) => a).slice(0, 8)
}
// The accessories' batteries: Bluetooth's report, then the registry's for the rest.
async function accessories(c) {
  const bt = parseBluetooth(await runProg(c, process.env.BRIDGE_SYSTEM_PROFILER || '/usr/sbin/system_profiler', ['SPBluetoothDataType', '-json'], { timeout: 30_000 }).catch(() => ''))
  const hid = parseHidBatteries(await runProg(c, process.env.BRIDGE_IOREG || '/usr/sbin/ioreg', ['-r', '-k', 'BatteryPercent', '-l'], { timeout: 15_000 }).catch(() => ''))
  return mergeAccessories(bt, hid)
}
// powercfg /batteryreport /xml: each battery's design and full charge capacity (mWh) and cycle
// count; the charge now from the latest of its recent use.
export function parsePowercfg(xml) {
  const s = String(xml || '')
  const bat = /<Battery>([\s\S]*?)<\/Battery>/i.exec(s)?.[1]
  if (!bat) return null
  const tag = (k) => { const m = new RegExp(`<${k}>\\s*(\\d+)\\s*</${k}>`, 'i').exec(bat); return m ? Number(m[1]) : null }
  const design = tag('DesignCapacity'), full = tag('FullChargeCapacity')
  const max = design && full ? Math.min(100, Math.round((full / design) * 100)) : null
  const uses = [...s.matchAll(/<UsageEntry\b([^>]*)\/?>/gi)].map((m) => m[1])
  const last = uses.at(-1) || ''
  const attr = (k) => { const m = new RegExp(`\\b${k}="(\\d+)"`, 'i').exec(last); return m ? Number(m[1]) : null }
  const charge = attr('ChargeCapacity') != null && attr('FullChargeCapacity') ? Math.round((attr('ChargeCapacity') / attr('FullChargeCapacity')) * 100) : null
  const cycles = tag('CycleCount')
  return { source: 'windows', cycles: cycles || cycles === 0 ? cycles : null, condition: conditionOf(max), derived: true, max, charge: charge == null ? null : Math.min(100, charge), charging: null, plugged: /\bAc="1"/i.test(last), full: false }
}
// /sys/class/power_supply/BAT*/uevent: POWER_SUPPLY_* lines, in µWh (ENERGY_) or µAh (CHARGE_).
export function parseSysPower(uevent) {
  const v = Object.fromEntries(String(uevent || '').split('\n').map((l) => /^POWER_SUPPLY_([A-Z_]+)=(.*)$/.exec(l.trim())).filter(Boolean).map((m) => [m[1], m[2]]))
  if (v.TYPE && v.TYPE !== 'Battery') return null
  if (v.PRESENT === '0' || !Object.keys(v).length) return null
  const n = (k) => (v[k] != null && v[k] !== '' && Number.isFinite(Number(v[k])) ? Number(v[k]) : null)
  const design = n('ENERGY_FULL_DESIGN') ?? n('CHARGE_FULL_DESIGN'), full = n('ENERGY_FULL') ?? n('CHARGE_FULL'), now = n('ENERGY_NOW') ?? n('CHARGE_NOW')
  const max = design && full ? Math.min(100, Math.round((full / design) * 100)) : null
  const charge = n('CAPACITY') ?? (now != null && full ? Math.round((now / full) * 100) : null)
  const health = v.HEALTH && v.HEALTH !== 'Unknown' ? v.HEALTH.replace(/_/g, ' ') : null
  const st = v.STATUS || ''
  return { source: 'linux', cycles: n('CYCLE_COUNT') || null, condition: health || conditionOf(max), derived: !health, max, charge, charging: st === 'Charging', plugged: ['Charging', 'Full', 'Not charging'].includes(st), full: st === 'Full' }
}
const powerDir = () => process.env.BRIDGE_POWER_SUPPLY || '/sys/class/power_supply'
const linuxBatteries = () => { try { return fs.readdirSync(powerDir()).filter((d) => /^BAT/i.test(d) || fs.readFileSync(path.join(powerDir(), d, 'type'), 'utf8').trim() === 'Battery') } catch { return [] } }
// Whether there's a battery to read here (index.js asks once; a test says, BRIDGE_TOOLS_BATTERY).
export async function hasBattery(run) {
  if (process.env.BRIDGE_TOOLS_BATTERY) return process.env.BRIDGE_TOOLS_BATTERY === '1'
  if (IS_MAC) return /InternalBattery/.test(await run('/usr/bin/pmset', ['-g', 'batt']).catch(() => ''))
  if (IS_WIN) return /^\s*[1-9]/.test(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance -ClassName Win32_Battery | Measure-Object).Count']).catch(() => '0'))
  return linuxBatteries().length > 0
}
export async function battery(c) {
  let r = null
  if (IS_MAC || process.env.BRIDGE_SYSTEM_PROFILER) {
    const out = await runProg(c, process.env.BRIDGE_SYSTEM_PROFILER || '/usr/sbin/system_profiler', ['SPPowerDataType', '-json'], { timeout: 60_000 }).catch(() => '')
    r = parseSystemProfiler(out)
    // The battery itself: what an older Mac's report leaves out, the charger's watts where the
    // report hasn't them, its temperature and whether it's draining while plugged in.
    const io = parseIoreg(await runProg(c, process.env.BRIDGE_IOREG || '/usr/sbin/ioreg', ['-rn', 'AppleSmartBattery'], { timeout: 30_000 }).catch(() => ''))
    if (io) {
      r = r ? { ...r, max: r.max ?? io.max, cycles: r.cycles ?? io.cycles, charge: r.charge ?? io.charge, temperature: io.temperature, draining: r.plugged && io.draining } : io
      if (r.watts == null && r.plugged && io.watts) { r.watts = io.watts; r.charger = r.charger || io.charger }
    }
    if (r && r.condition == null) { r.condition = conditionOf(r.max); r.derived = true }
    if (r) { const [apps, acc] = await Promise.all([powerApps(c), accessories(c)]); r.apps = apps; r.accessories = acc; r.advice = batteryAdvice(r) }
  } else if (IS_WIN || process.env.BRIDGE_POWERCFG) {
    const file = path.join(await c.tmp(), 'battery.xml')
    await runProg(c, process.env.BRIDGE_POWERCFG || 'powercfg.exe', ['/batteryreport', '/output', file, '/xml'], { timeout: 60_000 }).catch(() => '')
    r = parsePowercfg(await fsp.readFile(file, 'utf8').catch(() => ''))
  } else {
    for (const d of linuxBatteries()) {
      r = parseSysPower(await fsp.readFile(path.join(powerDir(), d, 'uevent'), 'utf8').catch(() => ''))
      if (r) break
    }
  }
  if (!r || (r.max == null && r.cycles == null && r.charge == null)) throw why('This computer didn\'t say how its battery is.', 'Read it again in a moment.')
  const result = { ...r, at: new Date().toISOString() }
  c.data(result)
  const lv = (a) => [a.main != null && `${a.main}%`, a.left != null && `left ${a.left}%`, a.right != null && `right ${a.right}%`, a.case != null && `case ${a.case}%`].filter(Boolean).join(', ')
  c.text([
    [r.max != null && `Maximum capacity ${r.max}% of new`, r.condition && `condition ${r.condition}`, r.cycles != null && `${r.cycles} charge cycles`, r.charge != null && `charged to ${r.charge}%${r.charging ? ' and charging' : ''}`].filter(Boolean).join(', ') + '.',
    r.plugged && r.watts ? `On a ${r.watts} W charger.` : '',
    r.advice ? ADVICE_SAID[r.advice.kind](r.advice) : '',
    r.temperature != null ? `The battery is at ${r.temperature} °C.` : '',
    r.apps?.length ? `Using the most power now: ${r.apps.map((a) => a.name).join(', ')}.` : '',
    r.accessories?.length ? `Accessories: ${r.accessories.map((a) => `${a.name} ${lv(a)}`).join('; ')}.` : '',
  ].filter(Boolean).join(' '))
  keep('battery', result)
}

// ---------- Disk Speed ----------
// A sequential write and read of a test file in the folder you pick (the system's temporary folder
// unless you say), of the size shown, deleted after, whatever happens. dd does the work with the
// disk's cache bypassed (oflag/iflag=direct: F_NOCACHE on a Mac, O_DIRECT on Linux), so the read is
// the disk's and not memory's; where that can't be done (Windows, a disk that won't take it), Node
// writes and reads it, and the screen says the read may be from memory. Never on a disk that's
// nearly full: it says so instead.
export const SIZES = [['512', 512e6], ['1024', 1024e6], ['2048', 2048e6]]
const sizeOf = (v) => Number(process.env.BRIDGE_TOOLS_DISKSPEED_BYTES) || (SIZES.find(([k]) => k === String(v)) || SIZES[1])[1]
const ddBin = () => process.env.BRIDGE_DD || (IS_MAC || fs.existsSync('/bin/dd') ? '/bin/dd' : 'dd')
// dd's last word: bytes over seconds (BSD: "N bytes transferred in S secs"; GNU: "N bytes (…) copied, S s").
export function parseDd(text) {
  const s = String(text || '')
  const all = [...s.matchAll(/(\d+) bytes(?: \([^)]*\))? (?:transferred in|copied,) ([\d.]+) s/g)]
  const m = all.at(-1)
  if (!m) return null
  const bytes = Number(m[1]), secs = Number(m[2])
  return bytes > 0 && secs > 0 ? { bytes, secs, rate: bytes / secs } : null
}
// How far dd has got, from what it prints once a second (status=progress).
const ddSoFar = (text) => { const m = [...String(text).matchAll(/(\d+) bytes/g)].at(-1); return m ? Number(m[1]) : null }
async function ddPass(c, args, { size, phase, from, span, started }) {
  return new Promise((resolve, reject) => {
    c.check()
    const bin = ddBin()
    const p = /\.[cm]?js$/.test(bin) ? spawn(process.execPath, [bin, ...args, 'status=progress'], { stdio: ['ignore', 'ignore', 'pipe'] }) : spawn(bin, [...args, 'status=progress'], { stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    const onAbort = () => { try { p.kill() } catch { /* gone */ } }
    c.signal.addEventListener('abort', onAbort, { once: true })
    p.stderr.on('data', (b) => {
      err = (err + b).slice(-8000)
      const got = ddSoFar(b)
      if (got) { const secs = (performance.now() - started) / 1000; c.progress(from + span * Math.min(1, got / size)); c.data({ phase, now: secs > 0 ? round(got / secs / 1e6) : null }) }
    })
    p.on('error', (e) => { c.signal.removeEventListener('abort', onAbort); reject(e) })
    p.on('close', (code) => {
      c.signal.removeEventListener('abort', onAbort)
      if (c.signal.aborted) return reject(why('Stopped.', null))
      const r = parseDd(err)
      if (code === 0 && r) resolve(r)
      else reject(Object.assign(new Error(err.trim().split('\n').pop() || `dd stopped (${code})`), { dd: true }))
    })
  })
}
// Node, where dd can't bypass the cache: the file written and read in 4 MB steps.
async function nodePass(c, file, { size, phase, from, span, write }) {
  const chunk = Math.min(4 * 1024 * 1024, size)
  const buf = write ? crypto.randomBytes(chunk) : Buffer.allocUnsafe(chunk)
  const fh = await fsp.open(file, write ? 'wx' : 'r')
  const started = performance.now()
  let done = 0, told = started
  try {
    while (done < size) {
      c.check()
      const n = Math.min(chunk, size - done)
      const r = write ? await fh.write(buf, 0, n, done) : await fh.read(buf, 0, n, done)
      const got = write ? r.bytesWritten : r.bytesRead
      if (!got) break
      done += got
      const t = performance.now()
      if (t - told > 250) { told = t; c.progress(from + span * (done / size)); c.data({ phase, now: round(done / ((t - started) / 1000) / 1e6) }) }
    }
    if (write) await fh.sync()
  } finally { await fh.close() }
  const secs = (performance.now() - started) / 1000
  return { bytes: done, secs, rate: done / Math.max(secs, 1e-6) }
}
// Whether a folder's drive is the computer's own (its startup disk) or another (external: a USB or
// Thunderbolt drive), by the drives the server knows; else by where it is (a Mac's /Volumes, Linux's
// /media and /mnt, a Windows drive that isn't the system's).
export function driveClassOf(dir, drive = null) {
  if (drive) return drive.boot ? 'internal' : 'external'
  if (!dir) return 'internal'
  if (IS_MAC) return under(dir, '/Volumes') ? 'external' : 'internal'
  if (IS_WIN) return /^[A-Za-z]:/.test(dir) && dir[0].toUpperCase() !== (process.env.SystemDrive || 'C:')[0].toUpperCase() ? 'external' : 'internal'
  return under(dir, '/media') || under(dir, '/run/media') || under(dir, '/mnt') ? 'external' : 'internal'
}
// How fast that is for its kind of drive, in MB/s: a computer's own SSD writes 1,000 and reads 1,500
// or more when fast (NVMe), and 300 and 400 is healthy (SATA's); an external one at 400 both ways is
// USB-C or Thunderbolt's full speed, 80 a USB drive's usual. Under those, slow. Where the read may be
// from memory (cached), the write alone says. (A disk nearly full is the screen's own: under 10% free.)
export function diskVerdict({ write, read, drive = 'internal', cached = false }) {
  if (!Number.isFinite(write) || (!cached && !Number.isFinite(read))) return null
  const r = cached ? Infinity : read
  if (drive === 'external') return write >= 400 && r >= 400 ? 'fast-external' : write >= 80 && r >= 80 ? 'healthy-external' : 'slow-external'
  return write >= 1000 && r >= 1500 ? 'fast-internal' : write >= 300 && r >= 400 ? 'healthy-internal' : 'slow-internal'
}
const VERDICT_SAID = { 'fast-internal': 'Fast for a computer\'s own disk.', 'healthy-internal': 'Healthy for a computer\'s own disk.', 'slow-internal': 'Slower than a computer\'s own SSD usually is: something else reading or writing a lot slows it.', 'fast-external': 'Fast for an external drive: USB-C or Thunderbolt\'s full speed.', 'healthy-external': 'Usual for an external USB drive.', 'slow-external': 'Slow for an external drive: a faster cable, or plugging it straight into the computer, may help.' }
export async function diskSpeed(c) {
  const dir = await folderOf(c.opts.folder, { fallback: os.tmpdir(), here: c.here })
  const size = sizeOf(c.opts.size)
  const disk = await diskOf(dir)
  const drv = await driveOf(dir)
  const name = drv?.label || null
  if (nearlyFull(disk, size)) {
    throw why(`${name || 'That disk'} is nearly full (${fmtBytes(disk.free)} free of ${fmtBytes(disk.total)}), so Disk Speed doesn't write its test file on it.`, 'Make some room on it, or pick a folder on another disk.')
  }
  const file = path.join(dir, `.bridge-disk-speed-${crypto.randomBytes(4).toString('hex')}.tmp`)
  const bs = Math.min(4 * 1024 * 1024, size)
  const count = Math.max(1, Math.round(size / bs))
  let cached = false
  let write, read
  c.data({ phase: 'write', now: null, size: bs * count })
  try {
    if (!IS_WIN) {
      try {
        write = await ddPass(c, ['if=/dev/zero', `of=${file}`, `bs=${bs}`, `count=${count}`, 'oflag=direct', 'conv=fsync'], { size: bs * count, phase: 'write', from: 0, span: 0.5, started: performance.now() })
        c.data({ phase: 'read', now: null, write: round(write.rate / 1e6), size: bs * count })
        read = await ddPass(c, [`if=${file}`, 'of=/dev/null', `bs=${bs}`, 'iflag=direct'], { size: bs * count, phase: 'read', from: 0.5, span: 0.5, started: performance.now() })
      } catch (e) {
        if (!e.dd) throw e
        await fsp.rm(file, { force: true }).catch(() => {})
        write = read = null
      }
    }
    if (!write || !read) {
      cached = true
      write = await nodePass(c, file, { size: bs * count, phase: 'write', from: 0, span: 0.5, write: true })
      c.data({ phase: 'read', now: null, write: round(write.rate / 1e6), size: bs * count })
      read = await nodePass(c, file, { size: bs * count, phase: 'read', from: 0.5, span: 0.5, write: false })
    }
  } catch (e) {
    if (e?.said) throw e
    throw why(e.code === 'ENOSPC' ? 'The disk filled up during the test.' : e.code === 'EACCES' || e.code === 'EPERM' ? `Bridge AI can't write in ${tilde(dir)}.` : `Disk Speed couldn't finish: ${String(e.message || e).split('\n')[0].slice(0, 120)}.`, 'Pick another folder.')
  } finally {
    await fsp.rm(file, { force: true }).catch(() => {})
  }
  const result = { write: round(write.rate / 1e6), read: round(read.rate / 1e6), size: bs * count, folder: tilde(dir), disk: name, free: disk.free, total: disk.total, cached, drive: driveClassOf(dir, drv), at: new Date().toISOString() }
  result.verdict = diskVerdict({ write: result.write, read: result.read, drive: result.drive, cached })
  c.data(result)
  c.text(`Write ${result.write.toLocaleString('en-US')} MB/s, read ${result.read.toLocaleString('en-US')} MB/s, with a ${fmtBytes(result.size)} test file in ${result.folder} (deleted after).${cached ? ' The read may be from memory: this computer kept the test file cached.' : ''}${result.verdict ? ` ${VERDICT_SAID[result.verdict]}` : ''}`)
  keep('disk-speed', result)
}

// ---------- What's Using Space ----------
// The disk as one bar (what the folder holds by kind, the rest of what's used, and what's free) and
// the biggest folders in the folder you pick (your home folder unless you say), its size measured
// file by file (the room each takes on the disk, a file with several names counted once, links not
// followed). It doesn't go into: a folder macOS asks about first (Desktop, Documents, Downloads,
// iCloud Drive, a removable or network drive) before Bridge AI has been let in, your Library (other
// apps' own files), apps' private data and the Photos library in it, cloud drives, folders that hold
// keys, other disks, and the system's own. Each is named in what it found, and picked as the
// folder, it's measured (on the computer, where macOS can ask).
export const KINDS = ['developer', 'documents', 'pictures', 'media', 'archives', 'apps', 'other']
const EXT = {}
for (const x of 'pdf doc docx xls xlsx ppt pptx pages numbers key txt text md markdown rtf rtfd csv tsv odt ods odp epub tex'.split(' ')) EXT[x] = 'documents'
for (const x of 'jpg jpeg png webp heic heif tif tiff gif avif bmp raw cr2 cr3 nef arw dng raf orf rw2 psd svg ico'.split(' ')) EXT[x] = 'pictures'
for (const x of 'mp3 m4a aac wav aiff aif caf flac ogg opus alac mid midi mp4 m4v mov mkv webm avi wmv mpg mpeg 3gp'.split(' ')) EXT[x] = 'media'
for (const x of 'zip tar gz tgz bz2 tbz xz txz 7z rar dmg iso pkg img sparseimage sparsebundle'.split(' ')) EXT[x] = 'archives'
for (const x of 'js jsx mjs cjs ts tsx py rb go rs java kt swift c h cc cpp hpp cs php o a so dylib dll class jar wasm pyc map'.split(' ')) EXT[x] = 'developer'
const DEV_DIRS = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', '.gradle', '.m2', '.cargo', '.rustup', '.npm', '.pnpm-store', '.nvm', '.yarn', 'DerivedData', 'Pods', '.cocoapods', '.android', '.pub-cache', 'CoreSimulator'])
const kindOf = (name, inDev, inApp) => {
  if (inApp) return 'apps'
  if (inDev) return 'developer'
  const m = /\.([^./\\]+)$/.exec(name)
  return (m && EXT[m[1].toLowerCase()]) || 'other'
}
// Apps' own data in ~/Library that macOS asks about (or keeps from apps without Full Disk Access).
const PRIVATE = ['Containers', 'Group Containers', 'Daemon Containers', 'Mail', 'Messages', 'Safari', 'Calendars', 'Reminders', 'HomeKit', 'Cookies', 'Suggestions', 'Biome', 'IdentityServices', 'Accounts', 'Sharing', 'PersonalizationPortrait', 'Metadata/CoreSpotlight', 'Application Support/AddressBook', 'Application Support/CallHistoryDB', 'Application Support/com.apple.TCC', 'Application Support/MobileSync', 'Application Support/Knowledge', 'Application Support/FileProvider']
const SYSTEM = IS_MAC ? ['/System/Volumes', '/Volumes', '/dev', '/private/var/vm', '/cores', '/Network'] : IS_WIN ? [] : ['/proc', '/sys', '/dev', '/run', '/media', '/mnt', '/snap']
const PACKAGE = /\.(app|key|pages|numbers|bundle|photoslibrary|musiclibrary|tvlibrary|rtfd|framework|plugin|kext|xcodeproj|xcworkspace|playground|band|logicx|fcpbundle|imovielibrary)$/i
// Why a walk from start leaves full alone: a reason the screen names (asks, library, private,
// photos, cloud, keys, disk, system), or null.
export function skipFor(start, { lib = path.join(HOME, 'Library'), mac = IS_MAC } = {}) {
  const priv = PRIVATE.map((p) => path.join(lib, p))
  const startGuard = deps.guardOf?.(start) || null
  return (full) => {
    if (SYSTEM.some((s) => under(full, s) && !under(start, s))) return 'system'
    if ((deps.keptOut?.() || []).some((k) => under(full, k))) return 'keys'
    // (Inside the one picked, a folder macOS asks about is in what you picked.)
    const g = deps.guardOf?.(full)
    if (g && g !== startGuard && !deps.mayLook?.(full)) return g === 'volume' ? 'disk' : 'asks'
    const cl = deps.cloudOf?.(full)
    if (cl && !under(start, cl)) return 'cloud'
    if (mac && full === lib && !under(start, lib)) return 'library'
    if (mac && priv.some((p) => under(full, p) && !under(start, p))) return 'private'
    if (mac && /\.photoslibrary$/i.test(full) && !under(start, full)) return 'photos'
    return null
  }
}
const MOST_ENTRIES = Number(process.env.BRIDGE_SPACE_MOST) || 4_000_000
const MOST_MS = 15 * 60_000
const DEPTH = 3 // the folders kept, below the one measured
// Measures a folder: { size, files, kinds, tree, skipped, partial }. tree: { name, size, files, own
// (its files' own), kids } to DEPTH, each folder's biggest kids kept (the rest summed in rest).
export async function measure(start, { signal, skip = skipFor(start), onProgress = () => {}, now = () => Date.now() } = {}) {
  const rootSt = await fsp.lstat(start)
  const root = { name: path.basename(start) || start, size: 0, files: 0, own: 0, kids: new Map(), path: '' }
  const kinds = Object.fromEntries(KINDS.map((k) => [k, 0]))
  const skipped = new Map() // relative path -> reason
  const seen = new Set() // dev:ino of files with more than one name
  let entries = 0, partial = false, at = ''
  const until = now() + MOST_MS
  let tops = 0, topsDone = 0, told = 0
  const tell = (force) => { const t = now(); if (!force && t - told < 300) return; told = t; onProgress({ files: root.files, size: root.size, at, frac: tops ? topsDone / tops : null }) }
  const rel = (p) => path.relative(start, p).split(path.sep).join('/')
  // One folder, as deep as it goes; chain: its folders from the root's kid down, to DEPTH.
  const walk = async (dir, chain, inDev, inApp) => {
    if (signal?.aborted) return
    if (now() > until || entries > MOST_ENTRIES) { partial = true; return }
    let ents
    try { ents = await fsp.readdir(dir, { withFileTypes: true }) } catch (e) {
      if (dir !== start) skipped.set(rel(dir), e.code === 'EPERM' || e.code === 'EACCES' ? 'denied' : 'unreadable')
      else throw e
      return
    }
    at = rel(dir)
    tell()
    const subs = []
    const files = []
    for (const e of ents) {
      entries++
      const full = path.join(dir, e.name)
      if (e.isSymbolicLink()) continue
      if (e.isDirectory()) {
        const reason = skip(full)
        if (reason) { if (reason !== 'system') skipped.set(rel(full), reason); continue }
        subs.push(e.name)
      } else if (e.isFile()) files.push(e.name)
    }
    // Its files, a few dozen at a time.
    for (let i = 0; i < files.length; i += 64) {
      if (signal?.aborted) return
      const sts = await Promise.all(files.slice(i, i + 64).map((n) => fsp.lstat(path.join(dir, n)).catch(() => null)))
      sts.forEach((st, k) => {
        if (!st) return
        if (st.nlink > 1) { const key = `${st.dev}:${st.ino}`; if (seen.has(key)) return; seen.add(key) }
        // (The room it takes: a cloud drive's stand-in takes none.)
        const bytes = IS_WIN || st.blocks == null ? st.size : st.blocks * 512
        kinds[kindOf(files[i + k], inDev, inApp)] += bytes
        root.size += bytes; root.files++
        for (const n of chain) { n.size += bytes; n.files++ }
        ;(chain.at(-1) || root).own += bytes
      })
    }
    if (dir === start) tops = subs.length
    for (const name of subs) {
      if (dir === start && topsDone) tell()
      const full = path.join(dir, name)
      // (Another disk mounted inside it: not this disk's room. A Mac's startup disk is two volumes
      // that look like one, so there it's /Volumes and the system's own, above.)
      if (!IS_MAC && !IS_WIN) { const st = await fsp.lstat(full).catch(() => null); if (st && st.dev !== rootSt.dev) { skipped.set(rel(full), 'disk'); if (dir === start) topsDone++; continue } }
      let next = chain
      if (chain.length < DEPTH) {
        const parent = chain.at(-1) || root
        let n = parent.kids.get(name)
        if (!n) { n = { name, size: 0, files: 0, own: 0, kids: new Map(), path: rel(full), pkg: PACKAGE.test(name) || undefined }; parent.kids.set(name, n) }
        next = [...chain, n]
      }
      const dev = inDev || DEV_DIRS.has(name) || (IS_MAC && /(^|\/)Library\/Developer$/.test(rel(full)))
      const app = inApp || /\.app$/i.test(name)
      await walk(full, next, dev, app)
      if (dir === start) topsDone++
    }
  }
  await walk(start, [], DEV_DIRS.has(path.basename(start)), /\.app$/i.test(start))
  tell(true)
  if (signal?.aborted) throw why('Stopped.', null)
  // Each folder's biggest kids, the rest summed.
  const cut = (n, depth) => {
    const kids = [...n.kids.values()].sort((a, b) => b.size - a.size)
    const keep = kids.filter((k, i) => i < 5 || (i < 15 && k.size >= Math.max(1e6, root.size * 0.002)))
    const rest = kids.slice(keep.length)
    return { name: n.name, path: n.path, size: n.size, files: n.files, own: n.own, ...(n.pkg ? { pkg: true } : {}), ...(depth < DEPTH ? { kids: keep.map((k) => cut(k, depth + 1)) } : {}), ...(rest.length ? { rest: { n: rest.length, size: rest.reduce((a, k) => a + k.size, 0) } } : {}) }
  }
  return { size: root.size, files: root.files, kinds, tree: cut(root, 0), skipped: [...skipped].slice(0, 60).map(([p, reason]) => ({ path: p, reason })), partial }
}
// The skipped folders in words: "Desktop and Documents (macOS asks first), Library (apps' own files)".
const REASONS = { asks: 'macOS asks first', library: 'apps\' own files', private: 'apps\' private data', photos: 'the Photos library', cloud: 'a cloud drive', keys: 'it holds keys', disk: 'another disk', denied: 'not allowed in', unreadable: 'couldn\'t be read' }
const and = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
export const skippedLine = (list) => {
  const by = new Map()
  for (const s of list) { const l = by.get(s.reason) || []; l.push(s.path.split('/').pop()); by.set(s.reason, l) }
  const parts = [...by].map(([r, l]) => `${and(l.length > 3 ? [...l.slice(0, 3), `${l.length - 3} more`] : l)} (${REASONS[r] || r})`)
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}`
}
export async function space(c) {
  const start = await folderOf(c.opts.folder, { fallback: HOME, here: c.here })
  const disk = await diskOf(start)
  const name = await diskName(start)
  c.data({ phase: 'measuring', folder: tilde(start), disk: { ...disk, name }, files: 0, size: 0 })
  // Picked at the computer, a folder macOS asks about is yours to measure: its question comes up
  // now, with you there to answer it, and the folders in it are measured with it.
  if (deps.guardOf?.(start) && c.here) deps.noteAsked?.(start)
  let m
  try {
    m = await measure(start, {
      signal: c.signal,
      onProgress: (x) => { if (x.frac != null) c.progress(Math.min(0.99, x.frac)); c.data({ phase: 'measuring', folder: tilde(start), disk: { ...disk, name }, ...x }) },
    })
  } catch (e) {
    if (e?.said) throw e
    throw why(e.code === 'EPERM' || e.code === 'EACCES' ? `Bridge AI isn't allowed into ${tilde(start)}.` : `${tilde(start)} couldn't be measured: ${String(e.message || e).split('\n')[0].slice(0, 120)}.`, e.code === 'EPERM' ? 'Allow Bridge AI in System Settings › Privacy & Security › Files and Folders, and measure again.' : 'Pick another folder.')
  }
  // The bar: what it holds by kind, the rest of what's used on the disk, and what's free. (Blocks a
  // clone shares are counted once by the disk but once for each by a walk: never more than used.)
  const shown = Math.min(m.size, disk.used)
  const scale = m.size > 0 ? shown / m.size : 0
  // Each kind scaled to fit and rounded down, then the bytes that leaves given to the kinds it cut
  // most, so together they come to their share exactly (each rounded on its own could come to a byte
  // or so over what's used).
  const exact = Object.entries(m.kinds).map(([k, v]) => [k, v * scale])
  const kinds = Object.fromEntries(exact.map(([k, v]) => [k, Math.floor(v)]))
  let left = Math.min(shown, Math.round(exact.reduce((a, [, v]) => a + v, 0))) - Object.values(kinds).reduce((a, b) => a + b, 0)
  for (const [k] of [...exact].sort((a, b) => (b[1] % 1) - (a[1] % 1))) { if (left-- <= 0) break; kinds[k]++ }
  const loc = await deps.locate?.(start).catch(() => null)
  const result = { folder: tilde(start), root: loc?.root || null, path: loc?.path ?? null, disk: { ...disk, name }, size: m.size, files: m.files, kinds, rest: Math.max(0, disk.used - shown), tree: m.tree, skipped: m.skipped, partial: m.partial, at: new Date().toISOString() }
  c.data(result)
  const top = (m.tree.kids || []).slice(0, 5).map((k) => `${k.name} ${fmtBytes(k.size)}`).join(', ')
  c.text(`${tilde(start)} holds ${fmtBytes(m.size)} in ${m.files.toLocaleString('en-US')} files${name ? ` on ${name}` : ''}, which has ${fmtBytes(disk.free)} free of ${fmtBytes(disk.total)}.${top ? ` The biggest folders: ${top}.` : ''}${m.skipped.length ? ` Not measured: ${skippedLine(m.skipped)}.` : ''}${m.partial ? ' It stopped before the end: there were too many files.' : ''}`)
  keep('space', result)
}

// What a screen shows before anything runs: the disk a folder is on (space, disk-speed), how the
// network is tested (net-speed).
export async function info(id, { folder, here = true } = {}) {
  if (id === 'net-speed') return { via: netVia() }
  if (id === 'space' || id === 'disk-speed') {
    const fallback = id === 'space' ? HOME : os.tmpdir()
    // Typed, a folder macOS asks about isn't looked at before it runs (its question would come up
    // as you type): on the computer, it's said that macOS will ask; from another device, refused.
    const abs = String(folder || '').trim() ? path.resolve(untilde(folder)) : null
    if (abs && deps.guardOf?.(abs) && !deps.mayLook?.(abs)) {
      try { deps.notFromAfar?.(abs, { here }) } catch (e) { return { error: e.message, folder: tilde(abs), home: tilde(fallback) } }
      return { folder: tilde(abs), home: tilde(fallback), disk: null, asks: true, ...(id === 'disk-speed' ? { size: sizeOf(), full: false } : {}) }
    }
    const dir = await folderOf(folder, { fallback, here }).catch((e) => ({ error: e.message }))
    if (dir.error) return { error: dir.error, folder: String(folder || ''), home: tilde(fallback) }
    const disk = await diskOf(dir).catch(() => null)
    const out = { folder: tilde(dir), home: tilde(fallback), disk: disk && { ...disk, name: await diskName(dir) } }
    if (id === 'disk-speed') Object.assign(out, { size: sizeOf(), full: disk ? nearlyFull(disk, sizeOf()) : false })
    return out
  }
  return {}
}
