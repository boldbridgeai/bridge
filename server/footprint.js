// What Bridge AI uses of this computer over the day, for Settings › About & Updates › What Bridge AI
// Uses (GET /api/footprint; the page puts it in words: src/components/settings/Uses.jsx): memory and
// processor, now and today, for each of its own processes:
//   this server (process.memoryUsage, process.cpuUsage);
//   the terminal host your agents run in (its own memory, not your agents');
//   the models it runs on this computer while they're loaded (letgo.js): the local model, speech to
//     text, the natural voice, whisper.cpp; and the local model a chat with it started for itself
//     (chatagent.js runs one of its own);
//   a meeting recording's helpers (the call's sound, its encoder) and the small helpers (noticing
//     calls, keeping the computer awake for your phone, the desktop app's dictation key);
//   the desktop app's own processes, as it says (desktop/footprint.js, Electron's getAppMetrics): the
//     app itself, each window, the graphics process, and pages it keeps ready in the background.
// The other processes are measured with ps on a Mac and Linux (/proc where there's no ps) and with
// tasklist on Windows, which says their memory but not their processor time: what can't be measured
// here isn't shown (measured). Your agents (Claude Code and the like) aren't counted: they're the
// programs you run, and Usage says what they cost.
//
// Sampled every 5 minutes (a timer that does nothing else), a few seconds after a model has loaded,
// and when the page looks (at most every 5 seconds). A day's samples are kept in memory with today's
// peak, processor time and time on battery; nothing is written to disk, and nothing leaves the
// computer but the usage stats' ranges (counts.js: the week's peak memory as a range, models let go,
// hours on battery). BRIDGE_FOOTPRINT_EVERY_MS (tests): how often it samples by itself.
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { DATA, ROOT, IS_WIN } from './paths.js'
import * as letGo from './letgo.js'
import * as power from './power.js'
import * as counts from './counts.js'

const EVERY = Number(process.env.BRIDGE_FOOTPRINT_EVERY_MS) || 5 * 60_000
const KEEP_MS = 24 * 3600e3
const MB = 1024 * 1024
const round = (n) => Math.round(n * 10) / 10

// ---------- What others hold ----------
// kind -> () => pid or [pids]: recording (a meeting's helpers) and helpers (the small ones), told by
// index.js from the modules that start them.
const tracked = new Map()
export const track = (kind, fn) => { tracked.set(kind, fn) }

// ---------- The desktop app's own ----------
// Its last word (fromApp): { at, battery: { on }, processes: [{ kind, id, title, mb, pct, cpuS }],
// helpers: [{ kind, pid }] }. Asked afresh when the page looks (asker: the app's feed, index.js).
let app = null
let asker = () => false
let waiting = []
export const setAsker = (fn) => { asker = fn }
const APP_KINDS = new Set(['app', 'window', 'card', 'background', 'gpu', 'utility'])
const num = (v, max) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.min(Number(v), max) : null)
export function fromApp(b = {}) {
  const processes = (Array.isArray(b.processes) ? b.processes : []).slice(0, 200).map((p) => ({
    kind: APP_KINDS.has(p?.kind) ? p.kind : 'utility',
    id: Number.isInteger(p?.id) ? p.id : null,
    what: typeof p?.what === 'string' ? p.what.slice(0, 24) : null,
    title: typeof p?.title === 'string' ? p.title.replace(/[\u0000-\u001f]/g, ' ').slice(0, 80) : null,
    closable: !!p?.closable,
    mb: num(p?.mb, 1e6) ?? 0,
    pct: num(p?.pct, 10000),
    cpuS: num(p?.cpuS, 1e6) ?? 0,
  }))
  const helpers = (Array.isArray(b.helpers) ? b.helpers : []).slice(0, 10).filter((h) => Number.isInteger(h?.pid) && h.pid > 0).map((h) => ({ kind: 'helpers', pid: h.pid }))
  const battery = typeof b.battery?.on === 'boolean' ? b.battery.on : null
  // (Its CPU since its last word: added to today's as it comes, once, as on battery or not as it
  // was meanwhile.)
  for (const p of processes) addCpu(groupOf(p.kind), p.cpuS)
  app = { at: Date.now(), processes, helpers, battery }
  if (battery != null) { power.set(battery); onPower() }
  for (const w of [...waiting]) w()
  return { ok: true }
}
// The app's processes, by what the page calls them: itself and its helpers' services are Bridge AI
// itself, as this server is.
const groupOf = (k) => (k === 'window' || k === 'card' ? 'windows' : k === 'background' ? 'background' : k === 'gpu' ? 'gpu' : 'bridge')
const appFresh = (ms) => !!app && Date.now() - app.at < ms
async function askApp() {
  if (!asker()) return
  await new Promise((resolve) => {
    const done = () => { clearTimeout(t); waiting = waiting.filter((w) => w !== done); resolve() }
    const t = setTimeout(done, 1500)
    waiting.push(done)
  })
}

// ---------- Processes, measured ----------
// pid -> { mb, s } (s: processor seconds since it started; null where it can't be said).
const execOut = (cmd, args) => new Promise((resolve) => execFile(cmd, args, { timeout: 5000, maxBuffer: 8 * MB, windowsHide: true }, (err, out) => resolve(err ? null : String(out))))
const secs = (t) => {
  const [d, rest] = String(t).includes('-') ? String(t).split('-') : [0, String(t)]
  return Number(d) * 86400 + rest.split(':').reduce((a, x) => a * 60 + Number(x), 0)
}
// The local model's program as it came with this copy (llm.js builds; a chat runs it too), by its
// command line (a test's stand-in, BRIDGE_LLAMA_SERVER, is a script Node runs): read only to find it.
const ourLlama = (args) => { const a = String(args || ''); return (a.includes(path.join(ROOT, 'native', 'llama')) && /llama-server/.test(a)) || (!!process.env.BRIDGE_LLAMA_SERVER && a.includes(process.env.BRIDGE_LLAMA_SERVER)) }
// pids: the processes to measure; host: the terminal host's, under which a chat's own local model
// runs (another copy of Bridge AI's isn't counted).
async function measure(pids, host = null) {
  const out = new Map()
  const chats = [] // llama-servers of ours that aren't this server's (a chat's)
  if (IS_WIN) {
    const text = await execOut('tasklist', ['/fo', 'csv', '/nh'])
    for (const line of String(text || '').split(/\r?\n/)) {
      const c = line.match(/"([^"]*)"/g)?.map((x) => x.slice(1, -1))
      if (!c || c.length < 5) continue
      const pid = Number(c[1])
      const mb = Number(c[4].replace(/[^\d]/g, '')) / 1024
      if (pids.has(pid)) out.set(pid, { mb, s: null })
    }
    // (tasklist doesn't say whose a process is, so a chat's own local model isn't told from another
    // copy's here: not counted.)
    return { out, chats }
  }
  const text = await execOut('ps', ['-A', '-ww', '-o', 'pid=,ppid=,rss=,time=,args='])
  if (text != null) {
    const parent = new Map()
    const found = []
    for (const line of text.split('\n')) {
      const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line)
      if (!m) continue
      const pid = Number(m[1])
      parent.set(pid, Number(m[2]))
      const row = { mb: Number(m[3]) / 1024, s: secs(m[4]) }
      if (pids.has(pid)) out.set(pid, row)
      else if (host && ourLlama(m[5])) found.push({ pid, ...row })
    }
    // (Under this server's terminal host: a chat's agent, in a shell or not, and its model.)
    const under = (pid) => { for (let p = parent.get(pid), n = 0; p && n < 6; p = parent.get(p), n++) if (p === host) return true; return false }
    for (const c of found) if (under(c.pid)) chats.push(c)
    return { out, chats }
  }
  // No ps (a slim Linux): /proc, for the ones known.
  const tick = 100
  for (const pid of pids) {
    try {
      const st = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
      const f = st.slice(st.lastIndexOf(')') + 2).split(' ')
      out.set(pid, { mb: (Number(f[21]) * 4096) / MB, s: (Number(f[11]) + Number(f[12])) / tick })
    } catch { /* gone */ }
  }
  return { out, chats }
}

// ---------- Today ----------
const dayOf = (t = Date.now()) => new Date(t).toLocaleDateString('sv')
const STARTED = Date.now()
let today = null // { day, since, cpuS: { group: s }, peak: { mb, at, top }, batteryS, batteryCpuS }
const fresh = () => ({ day: dayOf(), since: Date.now(), cpuS: {}, peak: null, batteryS: 0, batteryCpuS: 0 })
function day() {
  if (!today || today.day !== dayOf()) today = { ...fresh(), since: today ? new Date(new Date().toDateString()).getTime() : STARTED }
  return today
}
function addCpu(group, s) {
  if (!(s > 0)) return
  const d = day()
  d.cpuS[group] = (d.cpuS[group] || 0) + s
  if (power.onBattery()) d.batteryCpuS += s
}

// Time on battery today, from when the app said it went on battery to when it said it was plugged in
// again (or stopped saying), counted in usage stats as it goes (time.battery).
let onSince = null // when it went on battery
let countedTo = 0 // usage stats have the time on battery up to here
function onPower() {
  const now = Date.now()
  const d = day()
  const on = power.onBattery()
  if (on && !onSince) { onSince = now; countedTo = now }
  if (onSince) {
    const from = Math.max(countedTo, d.since)
    if (now > from) counts.amount('time.battery', (now - from) / 60_000).catch(() => {})
    countedTo = now
  }
  if (!on && onSince) { d.batteryS += (now - Math.max(onSince, d.since)) / 1000; onSince = null }
}
const batteryNow = (d) => d.batteryS + (onSince ? (Date.now() - Math.max(onSince, d.since)) / 1000 : 0)

let history = [] // [{ at, mb, cpu, battery }]
let last = null // the last sample: { at, parts, total, rates }
const seen = new Map() // pid -> processor seconds at the last sample
let ownCpu = process.cpuUsage()
let sampling = null

// Each kind's processes: { group -> [{ pid, ... }] }.
function known() {
  const kinds = []
  const hostPid = (() => { try { return Number(JSON.parse(fs.readFileSync(path.join(DATA, 'host', 'host.json'), 'utf8')).pid) || null } catch { return null } })()
  if (hostPid && hostPid !== process.pid) kinds.push(['host', hostPid])
  for (const m of letGo.held()) if (m.pid) kinds.push([m.kind, m.pid])
  for (const [kind, fn] of tracked) {
    let p = []
    try { p = [].concat(fn() || []) } catch { /* not running */ }
    for (const pid of p) if (Number.isInteger(pid) && pid > 0) kinds.push([kind, pid])
  }
  for (const h of app && appFresh(15 * 60_000) ? app.helpers : []) kinds.push([h.kind, h.pid])
  return kinds
}

// One look: each process's memory now and its processor time since the last look.
export function sample() {
  sampling ||= (async () => {
    const at = Date.now()
    const kinds = known()
    const { out, chats } = await measure(new Set(kinds.map(([, pid]) => pid)), kinds.find(([k]) => k === 'host')?.[1] || null)
    const parts = new Map()
    const add = (kind, mb, s, extra) => {
      const p = parts.get(kind) || { kind, mb: 0, cpuS: 0, n: 0, measured: true, ...extra }
      p.mb += mb || 0
      p.n++
      if (s == null) p.measured = false
      else p.cpuS += s
      parts.set(kind, p)
    }
    const cpuOf = (pid, s) => {
      if (s == null) return null
      const before = seen.get(pid)
      seen.set(pid, s)
      if (before == null) return last ? s : 0 // new since the last look: all of it is since then
      return Math.max(0, s - before)
    }
    // This server.
    const own = process.cpuUsage()
    const ownS = (own.user - ownCpu.user + own.system - ownCpu.system) / 1e6
    ownCpu = own
    add('bridge', process.memoryUsage().rss / MB, ownS)
    const names = new Map(letGo.held().map((m) => [m.kind, modelName(m.kind, m.model)]))
    for (const [kind, pid] of kinds) {
      const r = out.get(pid)
      if (r) add(kind, r.mb, cpuOf(pid, r.s), names.has(kind) ? { model: names.get(kind) } : undefined)
    }
    // (Only a chat left open since before 3.31.0: they ask the server's since, localchat.js.)
    for (const c of chats) add('llm-chat', c.mb, cpuOf(c.pid, c.s))
    for (const pid of seen.keys()) if (pid !== process.pid && !out.has(pid) && !chats.some((c) => c.pid === pid)) seen.delete(pid)
    // The app's, as it last said (asked afresh when the page looks).
    if (app && appFresh(15 * 60_000)) {
      for (const p of app.processes) {
        const g = groupOf(p.kind)
        const x = parts.get(g) || { kind: g, mb: 0, cpuS: 0, n: 0, measured: true }
        x.mb += p.mb
        x.n++
        x.fromApp = (x.fromApp || 0) + 1
        x.appPct = (x.appPct || 0) + (p.pct || 0)
        parts.set(g, x)
      }
    }
    for (const p of parts.values()) if (p.kind !== 'windows' && p.kind !== 'background' && p.kind !== 'gpu') addCpu(p.kind, p.cpuS)
    const total = [...parts.values()].reduce((n, p) => n + p.mb, 0)
    const gap = last ? (at - last.at) / 1000 : null
    // Processor now: each part's share of one core since the last look (the app's as it says).
    const rates = {}
    for (const p of parts.values()) {
      const mine = p.n - (p.fromApp || 0) > 0 ? (gap && gap >= 4 && p.measured ? (p.cpuS / gap) * 100 : last?.rates?.[p.kind] ?? null) : null
      rates[p.kind] = mine == null && p.appPct == null ? null : round((mine || 0) + (p.appPct || 0))
    }
    const d = day()
    if (!d.peak || total > d.peak.mb) d.peak = { mb: Math.round(total), at: new Date(at).toISOString(), top: [...parts.values()].sort((a, b) => b.mb - a.mb)[0]?.kind || null }
    onPower()
    counts.peak('memory.peak', Math.round(total)).catch(() => {})
    const cpuNow = Object.values(rates).every((r) => r == null) ? null : round(Object.values(rates).reduce((n, r) => n + (r || 0), 0))
    if (!history.length || at - history.at(-1).at >= 60_000) history.push({ at, mb: Math.round(total), cpu: cpuNow, battery: power.onBattery() })
    history = history.filter((h) => at - h.at < KEEP_MS)
    last = { at, parts: [...parts.values()], total, rates }
    return last
  })().finally(() => { sampling = null })
  return sampling
}

// What the page shows. fresh: measured now, the app asked afresh (at most every 5 seconds).
export async function report({ look = true } = {}) {
  if (look) {
    if (!appFresh(8000)) await askApp()
    if (!last || Date.now() - last.at > 5000 || (app && app.at > last.at) || modelsAt > last.at) await sample()
  }
  const s = last || await sample()
  const d = day()
  const held = new Map(letGo.held().map((m) => [m.kind, m]))
  const parts = s.parts.map((p) => {
    const m = held.get(p.kind)
    return {
      kind: p.kind, mb: Math.round(p.mb), count: p.n,
      cpu: s.rates[p.kind] ?? null,
      ...(m ? { state: m.state, busy: m.busy, model: modelName(p.kind, m.model) } : {}),
    }
  }).filter((p) => p.mb > 0 || p.state).sort((a, b) => b.mb - a.mb)
  // A model loading, not yet measured: said all the same.
  for (const m of held.values()) if (!parts.some((p) => p.kind === m.kind)) parts.push({ kind: m.kind, mb: 0, count: 1, cpu: null, state: m.state, busy: m.busy, model: modelName(m.kind, m.model) })
  const windows = app && appFresh(15 * 60_000) ? app.processes.filter((p) => p.kind === 'window' || p.kind === 'card').map((p) => ({ id: p.id, title: p.title, what: p.what, mb: Math.round(p.mb), closable: p.closable })).sort((a, b) => b.mb - a.mb) : []
  const cpuS = Object.values(d.cpuS).reduce((n, x) => n + x, 0)
  const open = (Date.now() - d.since) / 1000
  return {
    at: new Date(s.at).toISOString(),
    total: Math.round(s.total),
    parts,
    windows,
    peak: d.peak,
    since: new Date(d.since).toISOString(),
    cpu: {
      now: parts.some((p) => p.cpu != null) ? round(parts.reduce((n, p) => n + (p.cpu || 0), 0)) : null,
      today: { minutes: round(cpuS / 60), avg: open > 10 && cpuS > 0 ? round((cpuS / open) * 100) : null },
    },
    battery: { ...power.state(), minutes: Math.round(batteryNow(d) / 60), avg: batteryNow(d) > 60 ? round((d.batteryCpuS / batteryNow(d)) * 100) : null },
    letGo: { ...letGo.setting(), minutesList: letGo.MINUTES },
    // What can be said here: the other processes' processor time (not on Windows), and the app's own
    // (only with the desktop app, which says them).
    measured: { cpu: !IS_WIN, app: appFresh(15 * 60_000), battery: power.known() },
    gone: [...gone.values()].filter((g) => dayOf(Date.parse(g.at)) === d.day && !held.has(g.kind)),
    history: history.map((h) => [h.at, h.mb]),
  }
}
// The name of the model a part holds, where there's one to say: what letgo.js has of it (the local
// model's name; speech's key, which index.js names with speech.js).
let namer = (kind, raw) => raw || null
export const setNamer = (fn) => { namer = fn }
const modelName = (kind, raw) => { try { return namer(kind, raw) || null } catch { return null } }

// A model's memory, a few seconds after it has loaded (its memory has come in by then), and let go.
letGo.onChange((loading) => { if (!loading.length) setTimeout(() => sample().catch(() => {}), 3000).unref?.() })
// What each model held as it last let go today (the page shows it striped, with when).
const gone = new Map() // kind -> { kind, model, mb, at }
let modelsAt = 0 // when a model last loaded or let go: the page's next look measures afresh
letGo.onChange(() => { modelsAt = Date.now() })
letGo.onIdle((kind, how) => {
  modelsAt = Date.now()
  if (how === 'now') counts.add('models.letGoNow').catch(() => {})
  else counts.add('models.letGo').catch(() => {})
  const was = last?.parts.find((p) => p.kind === kind)
  if (was?.mb > 0) gone.set(kind, { kind, mb: Math.round(was.mb), model: was.model || null, at: new Date().toISOString() })
  setTimeout(() => sample().catch(() => {}), 1000).unref?.()
})

// Every 5 minutes, and once a little after starting.
let timer = null
export function start() {
  if (timer) return
  setTimeout(() => sample().catch(() => {}), 20_000).unref?.()
  timer = setInterval(() => sample().catch(() => {}), EVERY)
  timer.unref?.()
}
