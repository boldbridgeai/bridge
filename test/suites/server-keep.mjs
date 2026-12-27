// The desktop app and its server when that goes: one server at a time, started again, and the window's
// page back, never a blank one (desktop/serverkeep.js, main.js). Once in one of two runs on a built app
// (scripts/smokewindows.js) a reload as the server was killed left the window saying another program
// answers, and a server nobody knew beside the one that couldn't have the port: its ending and the
// page's failed load each started one. No Electron and no window here:
//   - the keeper alone (desktop/serverkeep.js), with real servers (stand-ins/kept-server.cjs), the
//     app's own proof and gate, and its waits made short: reloads, server deaths, wakings, windows
//     closed and opened and Restart in many orders (each from its number, so one can be run again:
//     KEEP_ONLY=<n>); at every start none other runs, at the end one does, with the page. Then each
//     thing that can go wrong by itself: one that never answers, one that won't end, one that always
//     crashes, another program on the port, one from an earlier run, the app quitting as it starts one;
//   - main.js itself as the built app starts it, on this Node with Electron stood in for
//     (stand-ins/packed-main.cjs, PACKED_LIVE), its own waits as they are;
//   - what the app sends when its server goes and another program (stand-ins/squat.cjs) has the port at
//     once: nothing with its key, its windows' cookie or their MAC, over many crashes, its feed connected
//     or not, at the worst moment too (before the app can have heard).
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import crypto from 'node:crypto'
import { EventEmitter } from 'node:events'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { checks, until, sleep, ROOT, TEST, OUT, IS_WIN, freePort } from '../lib/harness.mjs'

const { ok, skip, done } = checks('server-keep')
const require = createRequire(import.meta.url)
const desktop = path.join(ROOT, 'desktop')
const serverKeep = require(path.join(desktop, 'serverkeep.js'))
const servergate = require(path.join(desktop, 'servergate.js'))
const windowAuth = require(path.join(desktop, 'windowauth.js'))
const rootList = require(path.join(desktop, 'rootlist.js'))
const SERVER = path.join(TEST, 'stand-ins', 'kept-server.cjs')
const DIR = path.join(OUT, 'server-keep')
fs.rmSync(DIR, { recursive: true, force: true })
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
const signal = (pid, sig) => { try { process.kill(pid, sig) } catch { /* gone */ } }

// ---------- The keeper alone ----------
const SHORT = { tick: 15, slow: 60, patience: 1500, hung: 1500, step: 1000, term: 500, kill: 1000, port: 400, pause: 30, later: [400], load: 1500 }
let worlds = 0
// The app around it, as main.js has it: its page, a proof of its server (the app's own gate), a reload.
async function world({ limits = {}, port = null } = {}) {
  const home = path.join(DIR, `w${++worlds}`)
  fs.mkdirSync(home, { recursive: true })
  const PORT = port || await freePort()
  const w = { home, port: PORT, started: [], beside: 0, page: null, said: [], blank: 0, leaving: false, old: null, logs: [], failed: [], loads: 0, startMs: () => 0, ready: true }
  let launch = null
  let nav = 0
  let since = null
  const has = (what) => { if (what != null) { if (since != null) w.blank = Math.max(w.blank, Date.now() - since); since = null } else since ??= Date.now(); w.page = what }
  const get = (p, ms = 300) => new Promise((resolve) => {
    const q = http.get({ host: '127.0.0.1', port: PORT, path: p, agent: false, timeout: ms }, (r) => { let b = ''; r.on('data', (c) => { b += c }).on('end', () => resolve(r.statusCode === 200 ? b : null)).on('error', () => resolve(null)) })
    q.on('timeout', () => q.destroy()).on('error', () => resolve(null))
  })
  const gate = servergate.create({ bundled: true, isServer: () => true, prove: () => windowAuth.proof({ port: PORT, launch, timeout: 250 }), patience: [30, 60] })
  // The window's page: asked for, held by the gate until the server proves itself, then its server's.
  const load = async () => {
    const n = ++nav
    const let_ = !(await gate.request({ url: `http://127.0.0.1:${PORT}/`, resourceType: 'mainFrame' })).cancel
    const got = let_ && await get('/', 5000)
    if (n !== nav) return // another took over
    if (got) { has('app'); w.loads++; return }
    has(null)
    w.show(gate.wrong() ? 'notOurs' : 'starting')
    setTimeout(() => w.keep.bringUp().catch(() => {}), 60)
  }
  w.how = (o) => fs.writeFileSync(path.join(home, 'kept.json'), JSON.stringify(o))
  w.make = (secret) => spawn(process.execPath, [SERVER], { env: { ...process.env, BRIDGE_HOME: home, BRIDGE_PORT: String(PORT), KEPT_LAUNCH: secret }, stdio: 'ignore' })
  w.show = (what) => {
    if (what === 'app') { has(w.page === null ? null : 'loading'); return load() }
    nav++
    if (w.said.at(-1) !== what) w.said.push(what)
    has(what)
    return Promise.resolve()
  }
  w.reload = () => load()
  w.running = () => w.started.filter((c) => c.exitCode == null && c.signalCode == null)
  w.keep = serverKeep.create({
    ready: async () => w.ready,
    // (Its own files are looked at first, which takes a while: two asked for together each got this far.)
    spawn: async (sure) => {
      await sleep(w.startMs())
      if (w.wontStart) throw new Error('no room for another process')
      if (!sure()) return null
      launch = crypto.randomBytes(16).toString('hex')
      if (w.running().length || w.old && alive(w.old.pid)) w.beside++
      const c = w.make(launch)
      w.started.push(c)
      return c
    },
    leftover: () => (w.old && alive(w.old.pid) ? { pid: w.old.pid, alive: () => alive(w.old.pid), kill: (s) => signal(w.old.pid, s) } : null),
    up: async () => !!(await get('/api/health')),
    taken: () => new Promise((resolve) => { const s = net.connect(PORT, '127.0.0.1'); s.once('connect', () => { s.destroy(); resolve(true) }).once('error', () => resolve(false)) }),
    prove: async () => { await gate.check(); return gate.proven ? 'ok' : gate.last },
    show: w.show,
    page: () => w.page,
    leaving: () => w.leaving,
    stale: async (asked) => (w.stale ? w.stale(asked) : false),
    log: (l) => w.logs.push(l),
    failed: (f) => w.failed.push(f),
    limits: { ...SHORT, ...limits },
  })
  // (One an earlier run of the app started, with the secret that run kept.)
  w.leftover = async () => { launch = 'kept-from-before'; w.old = w.make(launch); await until(() => get('/api/health'), 5000, 20) }
  w.is = async (what, ms = 8000) => !!(await until(() => w.page === what, ms, 10))
  w.answers = async () => { const b = await get('/api/health', 1000); return b ? JSON.parse(b).pid : null }
  w.end = async () => { w.leaving = true; for (const c of [...w.started, ...(w.old ? [w.old] : [])]) c.kill('SIGKILL'); await until(() => !w.running().length, 3000, 20) }
  return w
}

// Many orders. What happens and when comes from the number, so a failure can be run again by itself.
const DOES = {
  reload: (w) => { w.reload() },
  kill: (w) => w.running().at(-1)?.kill('SIGKILL'),
  stop: (w) => w.running().at(-1)?.kill('SIGTERM'),
  held: (w, r) => { const c = w.running().at(-1); if (c && !IS_WIN) { c.kill('SIGSTOP'); setTimeout(() => c.kill('SIGCONT'), 40 + r() * 500) } },
  woke: (w) => { w.keep.look() },
  again: (w) => { w.keep.bringUp().catch(() => {}) },
  window: (w) => { w.page = null; w.keep.bringUp().catch(() => {}) },
  restart: (w) => { w.show('starting'); w.keep.bringUp({ restart: true }).catch(() => {}) },
}
async function order(n) {
  let x = n * 2654435761 >>> 0
  const r = () => { x = (x + 0x6d2b79f5) >>> 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const w = await world({ limits: { crashes: 100 } })
  const did = []
  try {
    w.startMs = () => r() * 80
    w.how({ delay: r() < 0.5 ? 0 : r() * 200, slowEnd: r() < 0.7 ? 0 : r() * 200, deaf: r() < 0.15 })
    w.keep.bringUp().catch(() => {})
    if (r() < 0.7) await w.is('app')
    const names = Object.keys(DOES)
    for (let i = 0; i < 10; i++) {
      // (Half of all: a server killed, which is what started this.)
      const what = r() < 0.4 ? 'kill' : names[Math.floor(r() * names.length)]
      did.push(what)
      DOES[what](w, r)
      const gap = r()
      if (gap > 0.3) await sleep(gap > 0.85 ? 500 : gap * 90)
    }
    // (One stopped on purpose is left so until someone looks: the page asked for again.)
    await sleep(700)
    await w.reload()
    const back = await until(async () => w.page === 'app' && !w.keep.going && await w.answers() === w.keep.child?.pid && w.running().length === 1, 12000, 30)
    const bad = [!back && `not back: page ${w.page}, ${w.running().length} running, answering ${await w.answers()}, its own ${w.keep.child?.pid}`, w.beside && `${w.beside} started beside another`, w.blank > 60 && `blank for ${w.blank} ms`, w.said.includes('notOurs') && 'took its own for another program\'s'].filter(Boolean)
    return bad.length ? `${n} (${did.join(' ')}): ${bad.join('; ')}` : null
  } finally { await w.end() }
}
try {
  const only = Number(process.env.KEEP_ONLY) || 0
  const list = only ? [only] : Array.from({ length: 60 }, (_, i) => i + 1)
  const bad = []
  await Promise.all(Array.from({ length: 6 }, async () => { while (list.length) { const b = await order(list.shift()); if (b) bad.push(b) } }))
  ok(!bad.length, 'reloads, server deaths, wakings, new windows and Restart in 60 orders: never two servers at once, one at the end, and the page back without a blank window', bad.slice(0, 5))
} catch (e) { ok(false, `the orders crashed: ${e.stack}`) }

async function one(what, fn, o) {
  const w = await world(o)
  try { await fn(w) } catch (e) { ok(false, `${what}: ${e.stack}`) } finally { await w.end() }
}
if (IS_WIN) skip('a server held up (SIGSTOP)', 'Windows has no such signal')
else {
  await one('never answers', async (w) => {
    await w.keep.bringUp()
    const [c] = w.running()
    c.kill('SIGSTOP')
    w.reload()
    ok(await w.is('unanswering') && w.running().length === 1 && w.failed.includes('unanswering'), 'a server that runs and doesn\'t answer: said, with Restart, and no other started beside it', { page: w.page, n: w.running().length })
    w.show('starting')
    w.keep.bringUp({ restart: true }).catch(() => {})
    ok(await w.is('app') && w.running().length === 1 && w.running()[0] !== c && !w.beside, 'Restart ends it outright, waits for that, and starts another', { page: w.page, beside: w.beside, logs: w.logs })
    const again = w.running()[0]
    again.kill('SIGSTOP')
    w.reload()
    await w.is('unanswering')
    again.kill('SIGCONT')
    ok(await w.is('app') && w.running()[0] === again, 'one that answers after all: its page, with nobody clicking', w.page)
    // (It answered before, so it may have a meeting or agents: only slow, for all anyone knows.)
    again.kill('SIGSTOP')
    w.reload()
    await w.is('unanswering')
    await sleep(SHORT.patience + SHORT.hung + 1500)
    const left = w.page === 'unanswering' && w.running()[0] === again && w.started.length === 2
    again.kill('SIGCONT')
    ok(left && await w.is('app') && w.running()[0] === again, 'however long it takes: one that has answered is never ended by itself', { left, page: w.page, logs: w.logs })
  })
  // An older one, asked to end, and slow about it.
  await one('slow to end', async (w) => {
    w.how({ deaf: true })
    await w.leftover()
    w.stale = () => w.old && alive(w.old.pid)
    w.keep.bringUp().catch(() => {})
    ok(await w.is('unanswering') && alive(w.old.pid) && !w.started.length, 'one asked to end that hasn\'t: waited for and said, never ended outright by itself', { page: w.page, logs: w.logs })
    w.how({})
    w.show('starting')
    w.keep.bringUp({ restart: true }).catch(() => {})
    ok(await w.is('app') && !alive(w.old.pid) && w.started.length === 1 && !w.beside, '...and is once you ask with Restart', { page: w.page, beside: w.beside })
  })
}
await one('never answered once', async (w) => {
  w.how({ never: true })
  w.keep.bringUp().catch(() => {})
  const said = await w.is('never', 20000)
  await sleep(1000)
  const looked = await w.keep.look()
  await w.keep.bringUp().catch(() => {})
  ok(said && w.page === 'never' && !looked && w.started.length === 3 && !w.running().length && !w.beside && w.failed.includes('unanswering') && w.logs.some((l) => /3 in a row never answered/.test(l)), 'one that never answers is ended and another started, three times, then no more by itself, and said', { page: w.page, n: w.started.length, logs: w.logs })
  w.how({})
  w.show('starting')
  w.keep.bringUp({ restart: true }).catch(() => {})
  ok(await w.is('app') && w.started.length === 4, '...and again as Try Again is clicked', w.page)
}, { limits: { patience: 500, hung: 600 } })
{
}
await one('won\'t end', async (w) => {
  w.how({ deaf: true })
  await w.keep.bringUp()
  const [c] = w.running()
  await w.keep.bringUp({ end: true, reload: true })
  ok(await until(() => w.page === 'app' && !w.keep.going && w.loads === 2, 5000, 20) && w.running().length === 1 && w.running()[0] !== c && !w.beside && !w.logs.some((l) => /stopped/.test(l)), 'Start Over with a server that won\'t end when asked: ended outright first, the page shown anew, and not counted as a crash', { page: w.page, loads: w.loads, beside: w.beside, logs: w.logs })
})
// Restart or Start Over, asked just as a held-up server answers again: done then (Start Over) or not
// needed any more (Restart), and never left for a later reload to end a healthy server with.
for (const [what, how, ends] of [['nothing', null, 0], ['Restart', { restart: true }, 0], ['Start Over', { end: true, reload: true }, 1]]) {
  const ended = []
  let page = null
  let up = true
  let proving = false
  const keep = serverKeep.create({
    spawn: async () => { const c = new EventEmitter(); return Object.assign(c, { pid: 1, exitCode: null, signalCode: null, kill: (s) => { ended.push(s); c.signalCode = s; setImmediate(() => c.emit('exit', null, s)) } }) },
    up: async () => up, prove: async () => { proving = true; await sleep(60); proving = false; return 'ok' }, show: async (x) => { page = x === 'app' ? 'loading' : x; if (x === 'app') setImmediate(() => { page = 'app' }) }, page: () => page, limits: SHORT,
  })
  const settled = () => until(() => !keep.going && page === 'app', 5000, 5)
  // (A reload while it's busy for a moment.)
  const busy = async () => { up = false; page = null; keep.bringUp().catch(() => {}); await sleep(80); up = true }
  up = false
  keep.bringUp().catch(() => {})
  await until(() => keep.child, 2000, 2)
  up = true
  await settled()
  await busy()
  await until(() => proving, 2000, 1)
  if (how) keep.bringUp(how).catch(() => {})
  await settled()
  const then = ended.length
  await busy()
  await settled()
  ok(then === ends && ended.length === ends && page === 'app', `${what} asked as a server proves itself again: ${ends ? 'done then' : 'it\'s left as it is'}, and nothing of it's left for a later reload`, { then, ended, page })
}
await one('always crashes', async (w) => {
  w.how({ crash: true })
  w.keep.bringUp().catch(() => {})
  ok(await w.is('stopped') && w.started.length === 4 && w.failed.includes('stopped') && w.logs.some((l) => /stopped 4 times in 5 minutes; trying again in/.test(l)), 'one that always crashes: started again three times, then said, with Restart', { page: w.page, n: w.started.length, logs: w.logs })
  w.page = null
  w.keep.bringUp().catch(() => {})
  ok(w.page === 'stopped', 'a window opened meanwhile says so too, not that it\'s starting', w.page)
  w.how({})
  ok(await w.is('app') && w.running().length === 1, 'and tried again by itself later: back, with nobody clicking', w.page)
}, { limits: { later: [900] } })
await one('Restart while given up', async (w) => {
  w.how({ crash: true })
  w.keep.bringUp().catch(() => {})
  await w.is('stopped')
  w.how({})
  const t = Date.now()
  w.show('starting')
  w.keep.bringUp({ restart: true }).catch(() => {})
  ok(await w.is('app') && Date.now() - t < 5000, 'Restart tries again at once', Date.now() - t)
}, { limits: { later: [60_000] } })
await one('another program', async (w) => {
  const other = http.createServer((q, s) => { s.writeHead(200, { 'content-type': 'application/json' }); s.end('{}') })
  await new Promise((r) => other.listen(w.port, '127.0.0.1', r))
  w.keep.bringUp().catch(() => {})
  ok(await w.is('notOurs') && !w.started.length, 'another program answering at the app\'s address: said, and nothing started', w.page)
  other.closeAllConnections()
  await new Promise((r) => other.close(r))
  ok(await w.is('app') && w.running().length === 1, 'and once that program is gone, Bridge AI opens by itself', w.page)
})
await one('the port held', async (w) => {
  const open = new Set()
  const other = net.createServer((s) => { open.add(s); s.on('error', () => {}).on('close', () => open.delete(s)); s.end('hello\r\n') })
  await new Promise((r) => other.listen(w.port, '127.0.0.1', r))
  w.keep.bringUp().catch(() => {})
  ok(await w.is('port') && w.started.length <= 2 && !w.running().length, 'a program on the port that isn\'t a web server: said as such, not started over and over', { page: w.page, n: w.started.length })
  other.close()
  for (const x of open) x.destroy()
  ok(await w.is('app') && w.running().length === 1, 'and Bridge AI opens once it\'s gone', w.page)
})
await one('an earlier run\'s', async (w) => {
  await w.leftover()
  await w.keep.bringUp()
  ok(w.page === 'app' && !w.started.length, 'a server an earlier run of the app left running: its page, and no other started', { page: w.page, n: w.started.length })
  ok(await w.keep.look() === false && !w.started.length, 'looked at while it answers: nothing done')
  w.old.kill('SIGKILL')
  await until(() => !alive(w.old.pid), 3000, 10)
  ok(await w.keep.look() === true && await until(() => w.running().length === 1 && !w.keep.going, 5000, 20) && w.page === 'app' && w.loads === 1, 'once it\'s gone it\'s started again, and the page that was up stays as it was', { page: w.page, n: w.running().length, loads: w.loads })
})
if (!IS_WIN) await one('an earlier run\'s, on its way out', async (w) => {
  await w.leftover()
  signal(w.old.pid, 'SIGSTOP') // (it no longer answers, and hasn't ended)
  w.old.kill('SIGTERM')
  w.keep.bringUp().catch(() => {})
  await sleep(400)
  const beside = w.started.length
  signal(w.old.pid, 'SIGCONT')
  ok(!beside && await w.is('app') && w.running().length === 1 && !w.beside, 'one still on its way out is waited for, never another beside it', { beside, page: w.page })
})
await one('leaving', async (w) => {
  w.startMs = () => 200
  w.keep.bringUp().catch(() => {})
  await sleep(60)
  w.leaving = true
  await sleep(500)
  ok(!w.started.length && !w.keep.going, 'the app quitting as it starts one: none is started after it', w.started.length)
})
await one('stopped on purpose', async (w) => {
  await w.keep.bringUp()
  w.running()[0].kill('SIGTERM')
  await sleep(400)
  ok(!w.running().length && w.page === 'app' && w.started.length === 1, 'one asked to stop (npm run stop, an update) isn\'t started again by itself', { n: w.started.length })
  w.reload()
  ok(await until(() => w.running().length === 1 && w.page === 'app' && !w.keep.going, 5000, 20), 'and is once its page is asked for', w.page)
})
await one('no room', async (w) => {
  w.wontStart = true
  w.keep.bringUp().catch(() => {})
  const said = await w.is('stopped')
  w.wontStart = false
  ok(said && await w.is('app'), 'a process that can\'t be made (or its program is missing): said, and tried again', { said, logs: w.logs.slice(0, 2) })
})
await one('not as built', async (w) => {
  w.ready = false
  await w.keep.bringUp()
  ok(!w.started.length && w.logs.some((l) => /its own files didn't check out; trying again in/.test(l)), 'its own files not as built: none started, and looked at again later', w.logs)
  w.ready = true
  ok(await w.is('app'), 'and opened once they are', w.page)
})

// ---------- main.js itself ----------
// The app's resources as the build makes them (as packed-start.mjs), its server the stand-in, and the
// app started with a window that loads what it's given. KEEP_DESKTOP: another folder's main.js, to see
// what an older one did.
const from = process.env.KEEP_DESKTOP || desktop
async function app(label, { how = {}, check = 1200, poll = 0, seals = false } = {}) {
  const dir = path.join(DIR, label)
  const res = path.join(dir, 'Resources')
  const data = path.join(dir, 'data')
  const root = path.join(res, 'app-root')
  const files = path.join(res, 'app')
  fs.mkdirSync(path.join(root, 'server'), { recursive: true })
  fs.mkdirSync(files, { recursive: true })
  fs.mkdirSync(path.join(data, 'cache'), { recursive: true })
  for (const f of fs.readdirSync(from)) if (/\.(js|json)$/.test(f) && f !== 'package-lock.json') fs.copyFileSync(path.join(from, f), path.join(files, f))
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"kept","version":"0.0.0","type":"commonjs"}')
  fs.writeFileSync(path.join(root, 'server', 'lockdown.js'), '// nothing here\n')
  fs.copyFileSync(SERVER, path.join(root, 'server', 'index.js'))
  fs.writeFileSync(path.join(files, 'app-root.list'), await rootList.make(root))
  fs.writeFileSync(path.join(data, 'kept.json'), JSON.stringify(how))
  const port = await freePort()
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(BRIDGE_|ELECTRON_|NODE_OPTIONS$|NODE_USE_ENV_PROXY$)/.test(k) && !/^(http|https|all|no)_proxy$/i.test(k)))
  Object.assign(env, { BRIDGE_HOME: data, BRIDGE_PORT: String(port), BRIDGE_TELEMETRY: '0', PACKED_OUT: path.join(dir, 'got.json'), PACKED_RES: res, PACKED_PLATFORM: 'linux', PACKED_LIVE: '1', PACKED_CHECK_MS: String(check), ...(poll ? { PACKED_POLL: String(poll) } : {}), ...(seals ? { PACKED_SEALS: '1' } : {}) })
  let err = ''
  let child = null
  const open = () => {
    child = spawn(process.execPath, [path.join(TEST, 'stand-ins', 'packed-main.cjs'), path.join(files, 'main.js')], { env, stdio: ['pipe', 'ignore', 'pipe'] })
    child.stderr.on('data', (d) => { err = (err + d).slice(-3000) })
  }
  open()
  const a = {
    // The app gone and opened again, its server left running, as quitting leaves it. before(): between the two.
    async again(before = () => {}) { child.kill('SIGKILL'); await until(() => child.signalCode, 3000, 10); fs.rmSync(env.PACKED_OUT, { force: true }); await before(); open() },
    // Which servers were asked to end.
    asked: () => { try { return fs.readFileSync(path.join(data, 'term.log'), 'utf8').trim().split('\n').map(Number) } catch { return [] } },
    port,
    data,
    got: () => { try { return JSON.parse(fs.readFileSync(env.PACKED_OUT, 'utf8')) } catch { return {} } },
    does: (x) => child.stdin.write(`${x}\n`),
    pids: () => { try { return fs.readFileSync(path.join(data, 'kept.log'), 'utf8').trim().split('\n').map(Number) } catch { return [] } },
    alive: () => a.pids().filter(alive),
    now: () => ({ page: a.got().page, blank: a.got().blank, started: a.pids().length, alive: a.alive().length, error: a.got().error, log: (() => { try { return fs.readFileSync(path.join(data, 'logs', 'desktop.log'), 'utf8').slice(-500) } catch { return '' } })(), err: err.slice(-300) }),
    // Its page up, one server running, and it the one that answers.
    back: (ms = 15000, not = null) => until(async () => {
      if (a.got().page !== 'app' || a.alive().length !== 1 || a.alive()[0] === not) return false
      const h = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) }).then((r) => r.json())
      return h.pid === a.alive()[0]
    }, ms, 50),
    end: async () => { for (const p of a.alive()) signal(p, 'SIGKILL'); child.kill('SIGKILL'); await until(() => child.signalCode || child.exitCode != null, 3000, 20); for (const p of a.alive()) signal(p, 'SIGKILL') },
  }
  return a
}
const LEFT = /server from an earlier start is still running/ // (the words of that page)
async function live(label, fn, o) {
  const a = await app(label, o)
  try {
    if (!(await a.back())) return ok(false, `${label}: the app opened, on its one server`, a.now())
    await fn(a)
  } catch (e) { ok(false, `${label}: ${e.stack}`) } finally { await a.end() }
}
if (IS_WIN) skip('main.js itself, its server killed and its window reloaded', 'on a Mac and Linux')
else {
  await Promise.all([
    // As the smoke test does it, at a few moments. (Its own files are looked over before each start,
    // which takes a built app a second or two: the other start came in the middle of that.)
    ...[[0, 1200], [50, 1200], [50, 0], [700, 2500], [1400, 1200]].map(([ms, check]) => live(`killed-${ms}-${check}`, async (a) => {
      const was = a.alive()[0]
      signal(was, 'SIGKILL')
      await sleep(ms)
      a.does('reload')
      const back = await a.back(20000, was)
      await sleep(2500) // (what a load that failed asks for, 1.5 s on, comes too)
      const n = a.now()
      ok(back && n.alive === 1 && n.started === 2 && n.page === 'app' && !(n.blank > 100), `main.js: a reload ${ms} ms after its server is killed (its files looked over in ${check} ms): one server started, the page back, never a blank window`, n)
    }, { check })),
    live('killed-often', async (a) => {
      for (const ms of [30, 600, 1600]) {
        const was = a.alive()[0]
        signal(was, 'SIGKILL')
        a.does('reload')
        a.does('resume')
        await sleep(ms)
        a.does('reload')
        if (ms > 1000) { a.does('close'); a.does('activate') }
        await a.back(20000, was)
      }
      const back = await a.back()
      const n = a.now()
      ok(back && n.alive === 1 && n.started === 4 && !(n.blank > 100), 'main.js: killed three times with reloads, a waking computer and a window closed and opened between: three started again, one at a time', n)
    }),
    live('held', async (a) => {
      const was = a.alive()[0]
      signal(was, 'SIGSTOP')
      a.does('reload')
      await sleep(5000)
      signal(was, 'SIGCONT')
      ok(await a.back(20000) && a.pids().length === 1, 'main.js: a server held up for 5 s during a reload is waited for: the same one, and its page', a.now())
    }, {}),
    live('stopped', async (a) => {
      const was = a.alive()[0]
      await sleep(2500) // (its feed connected)
      signal(was, 'SIGTERM')
      await sleep(8000)
      a.does('resume')
      await sleep(6000)
      const left = a.pids().length
      a.does('reload')
      ok(left === 1 && await a.back(15000, was) && a.pids().length === 2, 'main.js: one stopped on purpose, its pid file left there, stays stopped (its feed gone, the computer waking), and starts as its page is asked for', { left, ...a.now() })
    }),
    live('shutdown', async (a) => {
      const was = a.alive()[0]
      a.does('shutdown')
      await sleep(200)
      signal(was, 'SIGKILL') // (however macOS ends it)
      a.does('reload')
      await sleep(5000)
      ok(a.pids().length === 1 && !a.alive().length, 'main.js: the computer shutting down: its server gone, and none started in its place', a.now())
    }),
    // The app opened again, with the server its last run left running.
    live('again-slow', async (a) => {
      const was = a.alive()[0]
      await a.again(() => { signal(was, 'SIGUSR2'); return sleep(100) })
      const back = await a.back()
      await sleep(3000)
      ok(back && a.pids().length === 1 && !a.asked().length && a.alive()[0] === was, 'main.js: opened again while its server is slow to say what it is: that server is left running, never taken for an older one', a.now())
    }, { check: 0, seals: true }),
    live('again-older', async (a) => {
      const was = a.alive()[0]
      const meeting = path.join(a.data, 'meetings', 'm1', 'meeting.json')
      fs.mkdirSync(path.dirname(meeting), { recursive: true })
      const is = (status) => fs.writeFileSync(meeting, JSON.stringify({ id: 'm1', status }))
      // (Its keys gone with that run, as with no keychain: it can't prove itself, so it can't be asked.)
      is('recording')
      await a.again()
      await until(() => LEFT.test(a.got().page), 10000, 50)
      await sleep(1500)
      const left = { page: a.got().page, asked: a.asked().length, n: a.pids().length }
      is('done')
      ok(LEFT.test(left.page) && !left.asked && left.n === 1 && await a.back(20000, was) && a.pids().length === 2 && a.asked().join() === String(was), 'main.js: a server that can\'t be asked what it runs, with a meeting recording: left and said, and ended once the meeting is over', { left, ...a.now() })
    }, { check: 0 }),
    live('again-agents', async (a) => {
      const was = a.alive()[0]
      fs.writeFileSync(path.join(a.data, 'config.json'), JSON.stringify({ keepAgents: false }))
      await a.again()
      await until(() => LEFT.test(a.got().page), 10000, 50)
      const left = { page: a.got().page, asked: a.asked().length, n: a.pids().length }
      a.does('button')
      ok(LEFT.test(left.page) && !left.asked && left.n === 1 && await a.back(20000, was) && a.pids().length === 2, 'main.js: ...with agents that would end with it: left and said, until Restart is clicked', { left, ...a.now() })
    }, { check: 0, how: { terminal: path.join(ROOT, 'node_modules', 'node-pty') } }),
  ])
}

// ---------- Its server gone, and another program on its port ----------
const { cookieValue, startCookie } = require(path.join(desktop, 'apitoken.js'))
const ownline = require(path.join(desktop, 'ownline.js'))
if (IS_WIN) skip('what the app sends another program that takes its server\'s port', 'on a Mac and Linux')
else {
  // What that program heard, in one crash.
  const crash = async (label, { worst = false, ...o }) => {
    const a = await app(label, { check: 0, ...o })
    try {
      if (!(await a.back())) return { bad: [`the app didn't open: ${JSON.stringify(a.now())}`], n: 0 }
      await sleep(300 + Math.random() * 900)
      const file = path.join(a.data, 'squat.txt')
      const heard = () => { try { return fs.readFileSync(file, 'utf8') } catch { return '' } }
      const other = spawn(process.execPath, [path.join(TEST, 'stand-ins', 'squat.cjs'), String(a.port), file, '2500'], { stdio: 'ignore' })
      await sleep(400) // (trying for the port by now)
      const was = a.alive()[0]
      if (worst) a.does(`crash ${was} ${file}`)
      else signal(was, 'SIGKILL')
      await until(() => /^LEFT/m.test(heard()), 15000, 50)
      other.kill('SIGKILL')
      const got = heard().split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l))
      const key = fs.readFileSync(path.join(a.data, 'api-token'), 'utf8').trim()
      const back = await a.back(30000, was)
      const bad = []
      const cookies = []
      for (const q of got) {
        const open = ['/api/health', '/api/window/proof'].includes(q.u.split('?')[0]) && q.m === 'GET' && !q.body
        const page = !worst && ['/api/events', '/api/fleet', '/api/terminal'].includes(q.u) && !q.h['x-bridge-desktop']
        const text = JSON.stringify(q)
        if (text.includes(key) || q.h.authorization) bad.push(`the key: ${q.m} ${q.u}`)
        if (text.includes(cookieValue(key))) bad.push(`the cookie made from the key: ${q.u}`)
        if (open ? q.h.cookie || q.h['x-bridge-window'] : !page) bad.push(`${q.m} ${q.u}${q.h.cookie ? ', a cookie' : ''}${q.h['x-bridge-window'] ? ', a MAC' : ''}`)
        if (page && q.h.cookie) cookies.push(q.h.cookie)
      }
      // (What the page asked in the moment between the server's proof and its end: its cookie was that
      // start's, so it's nothing to the next one.)
      for (const cookie of cookies) if ((await (await fetch(`http://127.0.0.1:${a.port}/api/health`, { headers: { cookie } })).json()).in !== false) bad.push('a cookie that lets it in')
      if (!got.length) bad.push('that program heard nothing at all')
      if (!back) bad.push(`not back: ${JSON.stringify(a.now())}`)
      return { bad, n: got.length }
    } finally { await a.end() }
  }
  const many = async (n, label, o) => {
    const all = await Promise.all(Array.from({ length: n }, (_, i) => crash(`${label}-${i}`, o).catch((e) => ({ bad: [e.stack] }))))
    return { all, bad: all.flatMap((x) => x.bad), heard: all.map((x) => x.n) }
  }
  for (const [what, how] of [['connected', {}], ['not connected', { noFeed: true }]]) {
    const w = await many(4, `worst-${what[0]}`, { worst: true, how })
    ok(!w.bad.length, `main.js: its server crashes and another program has the port before the app can hear of it, its feed ${what}: asked what it is, and given no key, no cookie, no MAC and nothing else, 4 of 4`, { bad: [...new Set(w.bad)].slice(0, 8), heard: w.heard })
    const r = await many(6, `any-${what[0]}`, { how, poll: 25 })
    ok(!r.bad.length, `main.js: ...and in 6 crashes at any moment, the page asking all along, its feed ${what}: never the key nor a cookie that lets anything in`, { bad: [...new Set(r.bad)].slice(0, 8), heard: r.heard })
  }
  // The windows' cookie: this start's, or the key's for a server from before that doesn't know it.
  const cookieOf = async (label, how) => {
    const a = await app(label, { check: 0, how })
    try {
      await a.back()
      const key = fs.readFileSync(path.join(a.data, 'api-token'), 'utf8').trim()
      const all = fs.readFileSync(path.join(a.data, 'cookies.log'), 'utf8').trim().split('\n')
      return { all, key: all.every((c) => c === cookieValue(key)) }
    } finally { await a.end() }
  }
  const now = await cookieOf('cookie', {})
  const before = await cookieOf('cookie-before', { before: true })
  ok(now.all.length && !now.key && now.all.every((c) => /^[\w-]{43}$/.test(c)) && before.all.length && before.key, 'main.js: its windows have a cookie for that start of the server alone; for a server from before that doesn\'t take one, the usual one', { now: now.all, before: before.all })
}
// The app's own requests, as fetch has them.
{
  const LAUNCH = 'a-secret-for-one-start'
  const seen = []
  let proves = true
  const conns = new Set()
  const s = http.createServer((q, r) => {
    conns.add(q.socket.remotePort)
    const u = new URL(q.url, 'http://x')
    if (u.pathname === '/api/window/proof') return r.end(JSON.stringify({ mac: crypto.createHmac('sha256', proves ? LAUNCH : 'another').update(`bridge-ai server 2\n${u.searchParams.get('n')}\n127.0.0.1:${q.socket.localPort}\n${q.socket.remotePort}`).digest('base64url') }))
    let body = ''
    q.on('data', (d) => { body += d }).on('error', () => {}).on('end', () => {
      seen.push({ m: q.method, u: q.url, key: q.headers.authorization || null, body, from: q.socket.remotePort })
      if (u.pathname === '/none') { r.writeHead(204); return r.end() }
      if (u.pathname === '/feed') { r.writeHead(200, { 'content-type': 'text/event-stream' }); r.write('one\n'); return void setTimeout(() => r.write('two\n'), 50) }
      r.writeHead(u.pathname === '/no' ? 418 : 200, { 'content-type': 'application/json' })
      r.end(JSON.stringify({ ok: true }))
    })
  })
  const port = await new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)))
  let launch = LAUNCH
  const line = ownline.create({ port, launch: () => launch, proof: windowAuth.proof })
  const at = (p, o) => line.ask(`http://127.0.0.1:${port}${p}`, o, () => ({ authorization: 'Bearer it' }))
  const got = { json: await (await at('/a?b=1', { method: 'POST', body: '{"x":"é"}', headers: { 'content-type': 'application/json' } })).json(), bytes: (await at('/b', { method: 'PUT', body: Buffer.from([1, 2, 3]) })).ok, no: (await at('/no')).status, none: await at('/none', { method: 'DELETE' }).then(async (r) => [r.status, await r.text()]) }
  const feed = await at('/feed')
  let heard = ''
  for await (const c of feed.body) { heard += new TextDecoder().decode(c); if (/two/.test(heard)) break }
  const cut = await at('/feed', { signal: AbortSignal.timeout(120) }).then((r) => r.text()).then(() => null, (e) => e)
  ok(got.json.ok && got.bytes && got.no === 418 && got.none.join() === '204,' && heard === 'one\ntwo\n' && cut && seen[0].body === '{"x":"é"}' && seen[0].u === '/a?b=1' && seen.every((x) => x.key === 'Bearer it') && conns.size === seen.length, 'the app\'s own requests: each on a connection of its own, proved first, with the key; their bodies, answers, streams and time limits as fetch has them', { got, heard, cut: cut?.name, seen: seen.length, conns: conns.size })
  const n = seen.length
  proves = false
  const wrong = await at('/c', { method: 'POST', body: 'words' }).then(() => null, (e) => e.code)
  launch = null
  const none = await at('/c').then(() => null, (e) => e.code)
  ok(wrong === 'NOT_PROVED' && none === 'NOT_PROVED' && seen.length === n, '...and to a server that doesn\'t prove itself, or before one was ever started: refused, nothing sent', { wrong, none, sent: seen.slice(n) })
  s.closeAllConnections()
  s.close()
}
fs.rmSync(DIR, { recursive: true, force: true })
process.exit(done().fail ? 1 : 0)
