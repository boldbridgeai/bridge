// A week of use: Bridge AI started as the built app starts its server, then aged as a computer ages
// it over a week, one thing at a time, with what people rely on used after each. Every other test
// starts afresh, so none could see the speech engine stop after the app had been open more than 3
// days (#571: macOS's cleaner of temporary files took the list of the app's files the engine is held
// to). Here it's this checkout's server as the app runs it: on the app's own Node (the desktop app's
// Electron as Node, or this Node with Electron's stood in for), server/lockdown.js first from its
// checked bytes, the list of its files on a pipe of its own and the window's keys on another, only
// the environment the app hands it (desktop/serverflags.js); its own data folder, port, home and
// temporary folder; stand-ins for everything outside it (GitHub's releases, the speech models'
// downloads, a model provider, Claude Code, the screen and its input). Time is moved on, not waited
// for: its clock (stand-ins/clock.mjs) and the times of what's on its disk with it.
//   Monday: an update installed over the data folder an older release left (its settings from
//     before 3.22.0, Parakeet downloaded, whisper.cpp's files from before, a meeting from before
//     3.0.9, the old terminal host gone with the update).
//   A night asleep (every process of the server's stopped, the clock on, macOS's cleaner's run at
//     waking); the network dropping and coming back; a network whose proxy wants its sign-in first;
//     the disk nearly full, then full (stand-ins/disk.mjs), then room again; Parakeet's files cut
//     short, then damaged at their full size; a long weekend asleep, the cleaner taking what wasn't
//     opened for 3 days; Bridge AI opened again after an update; the clock set back a little.
//   Then the data folder moved to a cloud drive, its path too long for the terminal host's socket
//     (so that's in the temporary folder): four days away asleep, a cleaner that takes sockets too,
//     and Bridge AI opened again, its agent's messages taken by the same host.
//   After each: a dictation (stand-in sound into the speech engine), a meeting's notes, a message to
//     an agent (stand-in Claude Code), the Computer Use Key's task starting, and a check for an update.
//     Each works, or says why in plain words (never Node's or a program's own lines), and the server
//     never stopped by itself, its speech engine not started over and over.
//   However it ends, what it started ends with it: a copy of it stopped part way (SIGTERM, as the
//   runner stops one whose time is up) leaves nothing running.
// Not on Windows: its cleaner (Storage Sense) and sleep work otherwise, and a process there can't be
// stopped where it stands.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import crypto from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { checks, until, sleep, freePort, electronBin, startSpeechModels, startModel, windowHeader, rawFetch, ROOT, TEST, OUT, IS_WIN, IS_MAC } from '../lib/harness.mjs'

// (BRIDGE_TEST_WEEK_STOPPED=1: the copy of this test that's stopped part way, below, to see that what
// it started goes with it.)
const STOPPED = process.env.BRIDGE_TEST_WEEK_STOPPED === '1'
const { ok, skip, done } = checks(STOPPED ? 'week-of-use-stopped' : 'week-of-use')
if (IS_WIN) {
  skip('a week of use', 'Windows\' cleaner of temporary files and sleep work otherwise, and a process there can\'t be stopped where it stands (SIGSTOP)')
  process.exit(done().fail ? 1 : 0)
}
const require = createRequire(import.meta.url)
const flags = require(path.join(ROOT, 'desktop', 'serverflags.js'))
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const DIR = path.join(OUT, STOPPED ? 'week-of-use-stopped' : 'week-of-use')
fs.rmSync(DIR, { recursive: true, force: true })
fs.mkdirSync(DIR, { recursive: true })
// Its home and temporary folder at paths as short as a computer's own (~/.bridge-ai, /var/folders/…/T),
// so its terminal host's socket is where it is there (runtime/hostlink.js: in the data folder, else
// the temporary folder, as a Unix socket's path has room for about 100 bytes).
const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-week-'))
const HOME = path.join(BASE, 'home')
let DATA = path.join(HOME, '.bridge-ai')
const TMP = path.join(BASE, 'T') // the computer's temporary folder, this app's own here
const BIN = path.join(DIR, 'bin')
const WORK = path.join(HOME, 'code', 'notes')
const CLOCK = path.join(DIR, 'clock-ahead') // how far the server's clock is ahead (stand-ins/clock.mjs)
const DISK = path.join(DIR, 'disk-free') // the bytes free on its disk (stand-ins/disk.mjs)
const SHERPA_LOG = path.join(DIR, 'sherpa.log') // each start of the stand-in engine (off the disk that fills)
const INPUT = path.join(DIR, 'input.jsonl') // what Computer Use would press
for (const d of [DATA, TMP, BIN, WORK]) fs.mkdirSync(d, { recursive: true })
fs.chmodSync(TMP, 0o700)

// ---------- The clock, and what days passing do to the disk ----------
// The server's clock starts on the Monday at 9:00 before now (ahead, in ms, is how far it's from the
// real one). Days passing: the server's clock moved on, and every file's and folder's times under its
// home and temporary folder moved back by as much (forward, for a clock set back), so what's on the
// disk is as old as it would be; the server reads them by its clock (stand-ins/clock-files.mjs).
let ahead = (() => { const d = new Date(); d.setHours(9, 0, 0, 0); while (d.getDay() !== 1) d.setDate(d.getDate() - 1); return d.getTime() - Date.now() })()
fs.writeFileSync(CLOCK, String(ahead))
const now = () => Date.now() + ahead
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const at = (t = now()) => { const d = new Date(t); return `${DAYS[d.getDay()]} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
// Each file and folder under root, deepest first, as lstat has it (links as themselves).
const each = (root, fn) => {
  const go = (p) => {
    let st
    try { st = fs.lstatSync(p) } catch { return }
    if (st.isDirectory()) { let names = []; try { names = fs.readdirSync(p) } catch { /* gone meanwhile */ } for (const n of names) go(path.join(p, n)) }
    fn(p, st)
  }
  go(root)
}
const shiftTimes = (ms) => {
  for (const root of [HOME, TMP]) each(root, (p, st) => { try { fs.lutimesSync(p, new Date(st.atimeMs - ms), new Date(st.mtimeMs - ms)) } catch { /* gone meanwhile */ } })
}
const pass = (ms) => {
  shiftTimes(ms)
  ahead += ms
  fs.writeFileSync(CLOCK, String(ahead))
}
// The next 03:35 after t.
const next335 = (t) => { const d = new Date(t); d.setHours(3, 35, 0, 0); if (d.getTime() <= t) d.setDate(d.getDate() + 1); return d.getTime() }
// macOS's cleaner of temporary files (com.apple.bsd.dirhelper: each night at 3:35, or as the computer
// wakes when it slept through that, CLEAN_FILES_OLDER_THAN_DAYS=3): each plain file in the temporary
// folder not opened for 3 days (its access time) goes; folders stay, emptied (as on the owner's Mac,
// 20 bridge-root-* folders each emptied at 03:35). Sockets and links stay too (dirhelper as Apple last
// published it; on that Mac, sockets weeks old are still there). any: one that takes those as well
// (tmpwatch's way, a cleaning app's). What it took, by its path there.
const cleaner = ({ any = false } = {}) => {
  const cut = Date.now() - 3 * DAY
  const took = []
  each(TMP, (p, st) => { if ((any ? !st.isDirectory() : st.isFile()) && st.atimeMs < cut) { fs.rmSync(p, { force: true }); took.push(path.relative(TMP, p)) } })
  return took
}

// ---------- The world outside, stood in for, behind a network this test drops ----------
// GitHub's releases (a newer version out), the speech models' downloads and a model provider (one
// that sees pictures, for Computer Use). Between this computer and each: up; down (each connection
// dropped as it's made); or a network whose proxy wants its sign-in first (407, with its page).
const NEWER = VERSION.replace(/^(\d+)\.(\d+)\.(\d+).*$/, (m, a, b, c) => `${a}.${b}.${Number(c) + 1}`)
const feed = http.createServer((req, res) => {
  const release = { tag_name: `v${NEWER}`, name: `v${NEWER}`, html_url: `https://github.com/boldbridgeai/bridge/releases/tag/v${NEWER}`, body: 'Fixes.', draft: false, prerelease: false, published_at: new Date(now() - 2 * DAY).toISOString() }
  const p = new URL(req.url, 'http://x').pathname
  res.writeHead(p.endsWith('/releases/latest') || p.endsWith('/releases') ? 200 : 404, { 'content-type': 'application/json' })
  res.end(JSON.stringify(p.endsWith('/releases/latest') ? release : p.endsWith('/releases') ? [release] : { message: 'Not Found' }))
})
await new Promise((r) => feed.listen(0, '127.0.0.1', r))
const gates = []
let app = null // { pid, child, port, url, log }
let model = null
const served = await startSpeechModels('week-of-use')

// ---------- However the week ends ----------
// What it started goes with it, however the week ends: passed or failed (the finally below), the
// runner's time up (its stopTree ends this process too) or Ctrl-C (a signal: said, and ended the same
// way), and anything else that ends this process (whatever's still there stopped as it goes). That's
// the server and every process under it (found from its pid, as harness.mjs's stopTree finds them),
// its terminal host (which outlives the server that started it: after an update it's under none), and
// the stand-ins. Only processes this test started, by their pids.
const kids = (p) => (spawnSync('pgrep', ['-P', String(p)], { encoding: 'utf8' }).stdout || '').split('\n').filter(Boolean).map(Number)
const treeOf = (pid) => { const all = []; const walk = (p) => { all.push(p); for (const k of kids(p)) walk(k) }; walk(pid); return all }
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
// The terminal host's pid (runtime/hostlink.js host.json).
const hostPid = () => { try { return Number(JSON.parse(fs.readFileSync(path.join(DATA, 'host', 'host.json'), 'utf8')).pid) || null } catch { return null } }
// When a process started, as the system has it (as server/runtime/hostid.js reads it): a host seen here
// is ended only while it's still that process, never a program given its pid since.
const startOf = (pid) => { try { if (process.platform === 'linux') { const st = fs.readFileSync(`/proc/${pid}/stat`, 'utf8'); return st.slice(st.lastIndexOf(')') + 2).split(' ')[19] } return spawnSync('/bin/ps', ['-p', String(pid), '-o', 'lstart='], { encoding: 'utf8', env: { TZ: 'UTC0', LC_ALL: 'C' } }).stdout.trim() || null } catch { return null } }
const hosts = new Map() // each terminal host seen besides host.json's now (the data folder moved, or a second one started): its start
const seen = (pid) => { if (pid) hosts.set(pid, startOf(pid)) }
const hostsNow = () => {
  const i = (() => { try { return JSON.parse(fs.readFileSync(path.join(DATA, 'host', 'host.json'), 'utf8')) } catch { return null } })()
  return [...hosts, ...(i ? [[i.pid, i.started]] : [])].filter(([h, start]) => h > 1 && start && startOf(h) === start).map(([h]) => h)
}
const ours = () => app ? [...new Set([...treeOf(app.pid), ...hostsNow().flatMap((h) => treeOf(h))])] : []
let ending = null
let over = false
const end = () => (ending ||= (async () => {
  const pids = ours()
  // (Woken first, should it be asleep: a stopped process can't end.)
  for (const p of pids) { try { process.kill(p, 'SIGCONT') } catch { /* gone */ } }
  if (app) {
    try { process.kill(app.pid, 'SIGTERM') } catch { /* gone */ }
    await until(() => !alive(app.pid), 10000, 100)
    for (const p of pids.slice(1)) { try { process.kill(p, 'SIGTERM') } catch { /* gone */ } }
    // (Any of them still there a moment later: ended.)
    if (!(await until(() => pids.every((p) => !alive(p)), 5000, 100))) for (const p of pids.filter(alive)) { try { process.kill(p, 'SIGKILL') } catch { /* gone */ } }
  }
  model?.stop()
  served.stop()
  feed.close()
  for (const g of gates) g.close()
  // (Its server's log kept with the test's; its home and temporary folder gone.)
  try { fs.cpSync(path.join(DATA, 'logs'), path.join(DIR, 'logs'), { recursive: true }) } catch { /* none */ }
  fs.rmSync(BASE, { recursive: true, force: true })
  over = true
  return pids
})())
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
  process.once(sig, () => {
    console.log(`FAIL a week of use was stopped (${sig}) at ${at()}: what it started is stopped with it`)
    end().finally(() => process.exit(1))
  })
}
process.once('exit', () => {
  if (over) return
  for (const p of ours()) { try { process.kill(p, 'SIGCONT'); process.kill(p, 'SIGTERM') } catch { /* gone */ } }
  try { model?.stop() } catch { /* gone */ }
})
model = await startModel('week-of-use')
const network = { mode: 'up' }
async function behindNetwork(target) {
  const s = http.createServer((req, res) => {
    if (network.mode === 'down') { req.socket.destroy(); return }
    if (network.mode === 'proxy') {
      res.writeHead(407, { 'content-type': 'text/html', 'proxy-authenticate': 'Basic realm="Hotel Wi-Fi"' })
      res.end('<html><head><title>Sign in</title></head><body><h1>Welcome! Sign in to use the Wi-Fi</h1></body></html>')
      return
    }
    const u = new URL(req.url, target)
    const up = http.request(u, { method: req.method, headers: { ...req.headers, host: u.host } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res) })
    up.on('error', () => res.destroy())
    req.pipe(up)
  })
  await new Promise((r) => s.listen(0, '127.0.0.1', r))
  gates.push(s)
  return `http://127.0.0.1:${s.address().port}`
}
const FEED = `${await behindNetwork(`http://127.0.0.1:${feed.address().port}`)}/repos/boldbridgeai/bridge/releases/latest`
const MODELS = await behindNetwork(served.url)
const PROVIDER = await behindNetwork(model.url)

// ---------- The data folder an older release left ----------
// Bridge AI 3.27 used for weeks, then this version installed over it by its update (as install.sh
// leaves it): settings saved before 3.22.0 (Beta Features switches, Show more models as chinaModels,
// Meeting notes' model as meetings.model), Parakeet downloaded, whisper.cpp's files from 3.22 and
// before, a meeting from before 3.0.9 (lines of only "[END]") whose notes are only a model's limit
// (before 3.9.3), its key, the update's own notes, and the server and terminal host it had, gone with
// the update. Each file's times three weeks back.
const gonePid = () => spawnSync(process.execPath, ['-e', '']).pid
const older = () => {
  const put = (rel, body) => { const f = path.join(DATA, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body) }
  put('config.json', JSON.stringify({ name: 'Sam', chinaModels: false, trials: { home: true, 'dictation-cleanup': false, 'meeting-insights': true }, speech: { model: 'parakeet-v3' }, meetings: { engine: 'local', model: 'claude', autoSummary: false, cleanup: false } }, null, 2))
  put('api-token', crypto.randomBytes(32).toString('base64url'))
  for (const [n, b] of Object.entries(served.files)) put(`models/parakeet-v3/${n}`, b)
  put('models/ggml-base.en-q5_1.bin', served.ggml['ggml-base.en-q5_1.bin'])
  put('models/ggml-silero-v6.2.0.bin', served.ggml['ggml-silero-v6.2.0.bin'])
  const t0 = new Date(now() - 40 * DAY)
  put('meetings/2026-10-02-0930-standup/meeting.json', JSON.stringify({ id: '2026-10-02-0930-standup', title: 'Standup', status: 'done', startedAt: t0.toISOString(), endedAt: new Date(t0.getTime() + 15 * MINUTE).toISOString(), engine: 'local', call: false }, null, 2))
  put('meetings/2026-10-02-0930-standup/transcript.jsonl', `${[{ src: 'you', t0: 1, t1: 4, text: 'Ship the release notes today.', engine: 'Parakeet' }, { src: 'you', t0: 5, t1: 6, text: '[END]', engine: 'Parakeet' }].map((l) => JSON.stringify(l)).join('\n')}\n`)
  put('meetings/2026-10-02-0930-standup/summary.md', 'You\'ve hit your weekly limit · resets Oct 6, 9am\n')
  put('cache/server.pid', String(gonePid()))
  put('host/host.json', JSON.stringify({ pid: gonePid(), sock: path.join(DATA, 'host', 'sock'), token: crypto.randomBytes(16).toString('hex') }))
  put('cache/update/tried.json', JSON.stringify({ version: VERSION, from: '3.27.2', at: now() - 4 * MINUTE, auto: true }))
  put('cache/update/update.log', `Downloading Bridge AI ${VERSION}…\nInstalled Bridge AI ${VERSION}. Opening it…\n`)
  const was = now() - 21 * DAY - ahead
  each(DATA, (p) => fs.lutimesSync(p, new Date(was), new Date(was)))
}
older()

// ---------- The app as it's built ----------
// The copy of Bridge AI the app runs (desktop/stage.js: the server, what it shares with the page, its
// helpers, the packages it uses; here also the stand-ins its processes load), listed as
// desktop/rootlist.js lists it: each file's SHA-256, a program as "bin".
const PROGRAM = new Set(['feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe', 'bebafeca'])
function listOfCopy() {
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8')).packages
  const lines = []
  const add = (rel) => {
    const b = fs.readFileSync(path.join(ROOT, rel))
    const bin = PROGRAM.has(b.subarray(0, 4).toString('hex')) || b.subarray(0, 2).toString('latin1') === 'MZ'
    lines.push(`${bin ? 'bin' : crypto.createHash('sha256').update(b).digest('hex')}\t-\t${rel}`)
  }
  const walk = (rel) => {
    let es
    try { es = fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true }) } catch { return }
    for (const e of es) {
      const r = `${rel}/${e.name}`
      if (e.isDirectory()) { if (!(e.name === 'node_modules' && rel.startsWith('node_modules'))) walk(r) } else if (e.isFile()) add(r)
    }
  }
  // (Each package the server's own installs, not the ones for building and testing: package-lock.json's.)
  const packages = Object.entries(lock).filter(([k, v]) => k.startsWith('node_modules/') && !v.dev).map(([k]) => k)
  for (const d of ['server', 'shared', 'scripts', 'chief', 'relay', 'native', 'test/stand-ins', ...packages]) walk(d)
  // (The files it shares with the UI: the ones the app is built with, desktop/stage.js.)
  const shares = [...fs.readFileSync(path.join(ROOT, 'desktop', 'stage.js'), 'utf8').match(/const COPY = \[([^\]]*)\]/)[1].matchAll(/'(src\/[^']+)'/g)].map((m) => m[1])
  for (const f of ['package.json', 'config.example.json', ...shares]) if (fs.existsSync(path.join(ROOT, f))) add(f)
  return `${lines.sort().join('\n')}\n`
}
const imports = (...names) => names.flatMap((n) => ['--import', pathToFileURL(path.join(TEST, 'stand-ins', n)).href])
// A program on the server's PATH: a Node script, on the computer's clock (the server's), as every
// program on it is.
const program = (name, source) => {
  const js = path.join(BIN, `${name}.cjs`)
  fs.writeFileSync(js, source)
  fs.writeFileSync(path.join(BIN, name), `#!/bin/sh\nBRIDGE_TEST_CLOCK_FILE="${CLOCK}" exec "${process.execPath}" ${imports('clock.mjs', 'clock-files.mjs').map((a) => `"${a}"`).join(' ')} "${js}" "$@"\n`, { mode: 0o755 })
  return path.join(BIN, name)
}
program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const installer = program('installer', fs.readFileSync(path.join(TEST, 'stand-ins', 'installer.cjs'), 'utf8'))
// macOS stood in for, for Computer Use: Bridge AI Screen may record the screen (callwatch), and
// Accessibility is on (no INPUT.noax); the screen is the server's own picture.
const callwatch = IS_MAC ? program('callwatch', `const say = (o) => { process.stdout.write(JSON.stringify(o) + '\\n'); process.exit(0) }
if (process.argv[2] === 'screen' || process.argv[2] === 'screen-ask') say({ allowed: true })
setInterval(() => {}, 1000); process.stdout.write('{"input":[]}\\n')`) : null
const calltap = IS_MAC ? program('calltap', fs.readFileSync(path.join(TEST, 'stand-ins', 'calltap.cjs'), 'utf8')) : null

const ELECTRON = electronBin()
const NODE = ELECTRON || process.execPath
const KEYS = { window: crypto.randomBytes(32).toString('base64url'), key: crypto.randomBytes(32).toString('base64'), launch: crypto.randomBytes(32).toString('base64url') }
async function startApp() {
  const port = await freePort()
  const t0 = Date.now()
  const listText = listOfCopy()
  const listMs = Date.now() - t0
  const lockdown = flags.lockdownOf(ROOT, listText)
  // (The stand-ins its processes load go after lockdown.js, held to the list like the rest.)
  const args = flags.serverArgs(ROOT, { lockdown })
  args.splice(args.length - 1, 0, ...imports('clock.mjs', 'clock-files.mjs', 'no-github.mjs', 'disk.mjs'))
  const PATH = [BIN, '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(path.delimiter)
  const env = {
    ...flags.serverEnv({
      PATH, BRIDGE_PATH: PATH, HOME, USER: 'sam', LOGNAME: 'sam', SHELL: '/bin/sh', LANG: 'en_US.UTF-8', TMPDIR: TMP, ELECTRON_RUN_AS_NODE: '1',
      // (On Linux the terminal host's socket goes in the runtime folder Linux gives you first: this one too.)
      ...(process.platform === 'linux' ? { XDG_RUNTIME_DIR: TMP } : {}),
      BRIDGE_HOME: DATA, BRIDGE_PORT: String(port), BRIDGE_TELEMETRY: '0',
      // (What the tests' servers are given, as a build for the smoke test passes its BRIDGE_ settings on.)
      BRIDGE_FIX_DRYRUN: '1', BRIDGE_TEST_RETIRED_ON: process.env.BRIDGE_TEST_RETIRED_ON, BRIDGE_COMPUTER_NAME: 'Studio',
      BRIDGE_COUNTS_URL: '', BRIDGE_CRASHES_URL: '', BRIDGE_HOSTED_URL: '', BRIDGE_ACCOUNTS_URL: '', BRIDGE_ACCOUNTS_KEY: '', BRIDGE_RELAY_SOURCE: 'http://127.0.0.1:9',
      BRIDGE_RELEASES_API: FEED, BRIDGE_TEST_GITHUB_LOG: path.join(DIR, 'github.log'), BRIDGE_INSTALL_STANDIN: installer, BRIDGE_NODE_DIST: 'http://127.0.0.1:9',
      BRIDGE_PERPLEXITY_URL: 'http://127.0.0.1:9', BRIDGE_SLACK_URL: 'http://127.0.0.1:9', BRIDGE_DISCORD_URL: 'http://127.0.0.1:9', BRIDGE_TEAMS_URL: 'http://127.0.0.1:9', BRIDGE_CLOUDFLARE_URL: 'http://127.0.0.1:9', BRIDGE_GRANOLA_MCP: 'http://127.0.0.1:9/mcp', BRIDGE_FEEDS_URL: 'http://127.0.0.1:9',
      BRIDGE_APPLICATIONS: path.join(DIR, 'Applications'),
      // Speech: the models from the stand-in, the stand-in engine, no Mac speech; the engine let go
      // after 0.8 s unused (as after 5 minutes), so each use starts one, as it does after a while.
      ...served.env({ BRIDGE_MODELS_URL: MODELS, BRIDGE_SHERPA_LOG: SHERPA_LOG, BRIDGE_ASR_IDLE_MS: '800' })({ bin: BIN }), BRIDGE_SHERPA: path.join(TEST, 'stand-ins', 'sherpa.cjs'),
      ...(calltap ? { BRIDGE_CALLTAP: calltap } : {}),
      BRIDGE_TEST_SCREEN: 'fake', BRIDGE_TEST_INPUT: INPUT, ...(callwatch ? { BRIDGE_CALLWATCH: callwatch } : {}),
      BRIDGE_TEST_CLOCK_FILE: CLOCK,
      BRIDGE_TEST_DISK: DISK, BRIDGE_TEST_DISK_ROOTS: [HOME, TMP].join(path.delimiter),
    }, { smoke: true }),
    BRIDGE_WINDOW_FD: '3', BRIDGE_ROOT_FD: String(flags.ROOT_FD), BRIDGE_ROOT_LIST_SHA256: flags.sha256(listText),
    // (No model of this computer's own is asked: a local one on its usual port isn't this test's.)
    OLLAMA_HOST: 'http://127.0.0.1:9', LM_STUDIO_BASE_URL: 'http://127.0.0.1:9/v1',
  }
  // Without the desktop app's Electron here: this Node, made Electron's for each process on the app's Node.
  if (!ELECTRON) env.NODE_OPTIONS = `--import=${pathToFileURL(path.join(TEST, 'stand-ins', 'electron-node.mjs')).href}`
  const log = path.join(DIR, 'server.log')
  const out = fs.openSync(log, 'a')
  const child = spawn(NODE, args, { cwd: ROOT, env, stdio: ['ignore', out, out, 'pipe', 'ignore', 'pipe'] })
  fs.closeSync(out)
  for (const [fd, text] of [[3, JSON.stringify({ ...KEYS, listen: { host: '127.0.0.1', port } })], [flags.ROOT_FD, listText]]) { child.stdio[fd].on('error', () => {}); child.stdio[fd].end(text) }
  const url = `http://127.0.0.1:${port}`
  const up = await until(async () => (await rawFetch(`${url}/api/health`)).ok, 60000, 250)
  app = { pid: child.pid, child, port, url, log: () => fs.readFileSync(log, 'utf8') }
  return { up: !!up, listMs, lines: listText.split('\n').length - 1 }
}

// ---------- Asking it, as the app's page does ----------
const key = () => fs.readFileSync(path.join(DATA, 'api-token'), 'utf8').trim()
async function call(p, { body, method, raw, type, window = false, ms = 60000 } = {}) {
  const url = `${app.url}/api${p}`
  const m = method || (body || raw ? 'POST' : 'GET')
  const data = raw ?? (body ? JSON.stringify(body) : undefined)
  const headers = { authorization: `Bearer ${key()}`, ...(data ? { 'content-type': type || 'application/json' } : {}) }
  // (The app's own window: each request with its MAC, desktop/windowauth.js, at the time on the
  // computer's clock, which the server's is.)
  if (window) {
    const real = Date.now
    Date.now = () => real() + ahead
    try { headers['x-bridge-window'] = windowHeader(KEYS.window, m, url, data ?? null) } finally { Date.now = real }
  }
  try {
    const r = await rawFetch(url, { method: m, headers, body: data, signal: AbortSignal.timeout(ms) })
    const text = await r.text()
    let j
    try { j = JSON.parse(text) } catch { j = { notJson: text.slice(0, 300) } }
    return { ...(Array.isArray(j) ? { list: j } : j), http: r.status }
  } catch (e) { return { http: 0, unreachable: String(e.cause?.code || e.message) } }
}
// What Bridge AI says when something didn't work: words for people, never Node's or a program's own
// line (an error's name and code, a stack, "fetch failed", JSON's parser).
const RAW = /Node\.js v\d|node:internal|^\s*at |\n\s+at |\b(E[A-Z]{3,}|ERR_[A-Z_]+)\b|errno|syscall|fetch failed|socket hang up|Unexpected token|is not valid JSON|JSON\.parse|Cannot read propert|is not a function|undefined|\[object |(Type|Reference|Range|Syntax)Error|^Error:/m
const plain = (s) => typeof s === 'string' && s.trim().length > 3 && !RAW.test(s)
const wav = (seconds) => {
  const n = Math.round(seconds * 16000)
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / 16000) * 8000), 44 + i * 2)
  return b
}
const engines = () => { try { return new Set(fs.readFileSync(SHERPA_LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).pid)).size } catch { return 0 } }

// Each feature, used once: { works, said (what it said when it didn't), got (what came back) }.
// Dictation: a second of speech into the speech engine (the dictation window's /api/transcribe).
async function dictation() {
  const r = await call('/transcribe', { raw: wav(1), type: 'audio/wav' })
  return { works: r.http === 200 && !!r.text, said: r.error || r.unreachable || r.notJson || null, got: r }
}
// A meeting's notes: recorded from the mic (a tone, loud enough to count as speech, between
// silences), stopped, and transcribed on this computer.
let meetings = 0
async function meeting() {
  const m = await call('/meetings', { body: { title: `Sync ${++meetings}`, call: false } })
  if (m.http !== 200 || !m.id) return { works: false, said: m.error || m.unreachable || m.notJson || null, got: m }
  const tone = wav(2.5).subarray(44)
  const quiet = Buffer.alloc(16000 * 2)
  let seq = 0
  const sent = []
  for (const b of [quiet.subarray(0, 16000), tone, quiet, quiet]) {
    for (let o = 0; o < b.length; o += 32000) {
      const r = await call(`/meetings/${m.id}/audio?src=you&seq=${seq++}`, { raw: b.subarray(o, o + 32000), type: 'application/octet-stream' })
      if (r.http !== 200) sent.push(r)
    }
  }
  const stop = await call(`/meetings/${m.id}/stop`, { body: {} })
  // (Done: its words in, or why not, once each stretch has been tried, a failed one twice more.)
  const got = await until(async () => { const x = await call(`/meetings/${m.id}`); return x.http === 200 && !['recording', 'transcribing', 'stopping', 'paused'].includes(x.status) && (x.transcript?.length || x.error) && x }, 30000, 300)
  const x = got || await call(`/meetings/${m.id}`)
  const words = (x.transcript || []).map((l) => l.text).join(' ')
  const why = x.error || x.problem || stop.error || sent.find((r) => r.error)?.error || null
  return { works: !!words && /work tree|worktree/i.test(words), said: why, got: { meeting: { id: m.id, status: x.status, error: x.error, transcript: x.transcript }, stop: stop.error || null, sent: sent.slice(0, 2) } }
}
// A message to an agent (the stand-in Claude Code, started on Monday and talked to all week),
// taken in and in its chat.
let agent = null
const gotLog = () => { try { return fs.readFileSync(path.join(HOME, 'claude-got.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
async function message(text) {
  if (!agent) {
    // (Only ever the stand-in: never a Claude Code of this computer's own.)
    const cat = (await call('/agents/catalog')).list?.find((x) => x.kind === 'claude')
    if (cat?.path !== path.join(BIN, 'claude')) return { works: false, said: null, got: { notTheStandIn: cat?.path || null } }
    const a = await call('/agents/launch', { body: { kind: 'claude', cwd: WORK, label: 'Notes', newSpace: 'Notes', prompt: 'busy 0.3' } })
    if (!a.paneId) return { works: false, said: a.error || a.unreachable || null, got: a }
    agent = { paneId: a.paneId }
    const fleet = await until(async () => { const f = await call('/fleet'); const y = (f.agents || []).find((g) => g.paneId === a.paneId); return y?.sessionId && gotLog().some((g) => g.session === y.sessionId) && y }, 40000, 300)
    if (!fleet) return { works: false, said: null, got: { launched: a, fleet: (await call('/fleet')).agents } }
    agent.sessionId = fleet.sessionId
    await until(async () => ['done', 'idle'].includes((await call('/fleet')).agents?.find((g) => g.paneId === agent.paneId)?.status), 20000, 300)
  }
  const sent = await call(`/agents/${encodeURIComponent(agent.paneId)}/prompt`, { body: { text } })
  const took = await until(() => gotLog().some((g) => g.session === agent.sessionId && g.text === text), 30000, 300)
  const chat = took && await until(async () => { const t = await call(`/agents/${encodeURIComponent(agent.paneId)}/transcript`); return (t.messages || []).some((x) => x.role === 'user' && String(x.text || x.content || '').includes(text)) && t }, 20000, 300)
  return { works: !!took && !!chat, said: sent.error || sent.unreachable || null, got: { sent, took: !!took, chat: chat ? 'has it' : (await call(`/agents/${encodeURIComponent(agent.paneId)}/transcript`)).why || null } }
}
// The Computer Use Key's task: what the box asks as the key goes down (from the app's own window),
// then the words said starting it, in Safe (nothing pressed before Approve), and stopped.
async function computerUse() {
  const m = await call('/screen-pilot/models', { window: true })
  if (m.http !== 200) return { works: false, said: m.error || m.unreachable || null, got: m }
  if (m.here) return { works: false, said: m.here.why || null, got: m.here }
  const s = await call('/screen-pilot/start', { body: { prompt: 'Thank Sam for the notes in the open document', mode: 'safe', model: 'auto', via: 'key' }, window: true })
  if (!s.id) return { works: false, said: s.error || s.unreachable || null, got: s }
  // (Its model's first answer: the steps it asks to take, waiting for Approve, or why it can't.)
  const x = await until(async () => { const y = await call(`/screen-pilot/sessions/${s.id}`, { window: true }); return y.state && !['starting', 'thinking'].includes(y.state) && y }, 20000, 250) || await call(`/screen-pilot/sessions/${s.id}`, { window: true })
  await call(`/screen-pilot/sessions/${s.id}/stop`, { body: {}, window: true })
  return { works: x.state !== 'error' && !x.error, said: x.error || null, got: { state: x.state, error: x.error, steps: (x.steps || []).length } }
}
// Check for Updates (About & Updates' Check now).
async function update() {
  const u = await call('/updates?refresh=1')
  return { works: u.latest === NEWER && u.available === true && !u.error, said: u.error || u.unreachable || null, got: { latest: u.latest, available: u.available, error: u.error } }
}
const FEATURES = { dictation, meeting, message, computerUse, update }
const NAMES = { dictation: 'a dictation', meeting: 'a meeting\'s notes', message: 'a message to an agent', computerUse: 'the Computer Use Key\'s task', update: 'checking for an update' }

// Every feature used, after what happened (when): each must work, or (for those in mayFail) say why
// in plain words. And the server is still the one that started (nothing crashed or started it again).
async function use(when, { mayFail = [] } = {}) {
  const said = {}
  // (The stand-ins read their clock and disk files at most every tenth of a second.)
  await sleep(250)
  const e0 = engines()
  for (const [id, fn] of Object.entries(FEATURES)) {
    let r
    try { r = await (id === 'message' ? fn(`${when}: what's left on the notes?`) : fn()) } catch (e) { r = { works: false, said: null, got: { crashed: String(e.stack || e).slice(0, 400) } } }
    const may = mayFail.includes(id)
    console.log(`${at()}, ${when}: ${NAMES[id]}: ${r.works ? 'works' : `didn't, saying: ${r.said}`}`)
    said[id] = r
    ok(r.works || (may && plain(r.said)), `${at()}, ${when}: ${NAMES[id]} ${may ? 'works, or says why in plain words' : 'works'}`, { said: r.said, got: r.got })
  }
  const started = engines() - e0
  ok(app.child.exitCode == null && alive(app.pid) && started <= 6, `${at()}, ${when}: the server never stopped by itself, and its speech engine started only for what was asked`, { exit: app.child.exitCode, signal: app.child.signalCode, started })
  return said
}

// ---------- The computer's week ----------
// Asleep for ms: the server and everything under it stopped where they stand (SIGSTOP), the clock and
// the disk on by ms, macOS's cleaner run as the computer wakes if a 3:35 went by meanwhile (or one that
// takes sockets too), then all of it on again (SIGCONT).
async function asleep(ms, { any = false } = {}) {
  const pids = treeOf(app.pid)
  for (const p of pids) { try { process.kill(p, 'SIGSTOP') } catch { /* gone */ } }
  const from = now()
  pass(ms)
  const took = next335(from) <= now() ? cleaner({ any }) : []
  for (const p of pids.reverse()) { try { process.kill(p, 'SIGCONT') } catch { /* gone */ } }
  await sleep(500)
  return took
}
// Bridge AI quit and opened again, as an update does: its server asked to stop (SIGTERM: its agents
// kept, in their terminal host), then started again on the same folders.
async function reopen() {
  const was = app.child
  try { process.kill(app.pid, 'SIGTERM') } catch { /* gone */ }
  await until(() => was.exitCode != null || was.signalCode != null, 15000, 100)
  return startApp()
}

try {
  const start = await startApp()
  ok(start.up, `${at()}: the update's done, and Bridge AI's server starts over the data folder 3.27 left, on ${ELECTRON ? 'the desktop app\'s Electron as Node' : 'this Node with Electron\'s stood in for'}, held to the list of its ${start.lines} files (listed in ${start.listMs} ms)`, app?.log().slice(-1500))
  if (!start.up) throw new Error('the server didn\'t start')
  // The copy stopped part way: its agent started (so its terminal host), Bridge AI opened again (so
  // that host is under no server any more), then it waits to be stopped, saying its host's pid.
  if (STOPPED) {
    await message('Monday: what\'s on the notes?')
    await reopen()
    console.log(`READY ${hostPid()}`)
    await new Promise(() => {})
  }
  const locked = fs.readdirSync(TMP).filter((n) => n.startsWith('bridge-root-'))
  ok(locked.length === 1 && fs.existsSync(path.join(TMP, locked[0], 'app-root.list')), 'as the app\'s does, it keeps the list for its own processes in the temporary folder', fs.readdirSync(TMP))
  // What 3.27 left, taken up: its Beta Features switches as their own settings, its meeting without
  // the lines of only "[END]", whisper.cpp's files counted for removal, and the update gone through.
  const cfg = JSON.parse(fs.readFileSync(path.join(DATA, 'config.json'), 'utf8'))
  ok(!cfg.trials && cfg.home?.on === true && cfg.meetings?.insights === true && cfg.dictation?.tidy === false, 'its settings from before 3.22.0: the Beta Features switches made their own settings', cfg)
  const before = await call('/meetings/2026-10-02-0930-standup')
  ok(before.title === 'Standup' && before.transcript?.length === 1 && before.transcript[0].text === 'Ship the release notes today.', 'its meeting from before 3.0.9 opens, without the line of only "[END]"', before)
  ok(fs.existsSync(path.join(DATA, 'meetings', '2026-10-02-0930-standup', 'summary-limit.md')), 'and its notes that were only a model\'s limit (before 3.9.3) are set aside, to write again', fs.readdirSync(path.join(DATA, 'meetings', '2026-10-02-0930-standup')))
  const sp = await call('/speech')
  ok(sp.local?.earlier?.files === 2, 'whisper.cpp\'s files from before: counted, to remove when asked', sp.local?.earlier)
  const u0 = await call('/updates')
  ok(u0.current === VERSION && !u0.failed && !u0.relaunchFailed, 'and the update that brought it here isn\'t said to have failed', { current: u0.current, failed: u0.failed, relaunchFailed: u0.relaunchFailed })
  // Set up before: a model of theirs that sees pictures, at an address set in Settings (the stand-in),
  // allowed for Computer Use in its box, in the app's window.
  await call('/providers/openai', { body: { values: { OPENAI_API_KEY: 'sk-stand-in', OPENAI_BASE_URL: `${PROVIDER}/v1` } }, method: 'PUT' })
  const cu = await call('/screen-pilot/models', { window: true })
  const sees = (cu.models || []).find((x) => x.id === cu.choice?.auto?.id)
  if (sees?.endpoint) await call('/screen-pilot/endpoint', { body: { model: sees.id, host: sees.endpoint.host }, window: true })
  await use('just updated over 3.27\'s data folder')

  // Monday evening: the lid closed for the night.
  pass(9 * HOUR)
  let took = await asleep(15 * HOUR)
  ok(!took.some((f) => f.endsWith('app-root.list')), `${at()}: the cleaner's run as it woke left the list, a day old`, took)
  await use('after a night asleep')

  // The network drops, and comes back.
  pass(2 * HOUR)
  network.mode = 'down'
  let r = await use('the network down', { mayFail: ['computerUse', 'update'] })
  ok(/can't be reached/.test(r.update.said || ''), `${at()}: the update check says GitHub can't be reached, not fetch's own words`, r.update)
  network.mode = 'up'
  await use('the network back')

  // A network whose proxy wants its sign-in first (a hotel's), then signed in.
  pass(3 * HOUR)
  network.mode = 'proxy'
  r = await use('on a network whose proxy wants its sign-in', { mayFail: ['computerUse', 'update'] })
  ok(/sign in/.test(r.update.said || ''), `${at()}: the update check says the network may want a sign-in`, r.update)
  network.mode = 'up'
  await use('signed in to that network')

  // Overnight; then the disk nearly full, full, and room again.
  pass(4 * HOUR)
  await asleep(15 * HOUR)
  fs.writeFileSync(DISK, String(600 * 1024 ** 2))
  await use('the disk nearly full (600 MB free)')
  fs.writeFileSync(DISK, '0')
  await use('the disk full', { mayFail: Object.keys(FEATURES) })
  fs.rmSync(DISK, { force: true })
  await use('room on the disk again')

  // Parakeet's files cut short (as a full disk leaves one), then damaged at their full size: each
  // said in words, and put right.
  pass(4 * HOUR)
  const enc = path.join(DATA, 'models', 'parakeet-v3', 'encoder.int8.onnx')
  fs.truncateSync(enc, 1000)
  r = await use('Parakeet\'s encoder cut short', { mayFail: ['dictation', 'meeting'] })
  ok(r.dictation.works || (r.dictation.got.code === 'needs-model' && /incomplete/.test(r.dictation.said || '')), `${at()}: the dictation says Parakeet's files are incomplete, with Download again`, r.dictation)
  await call('/voice/setup', { body: {} })
  ok(!!(await until(async () => (await call('/voice')).ready, 20000)) && served.sha(fs.readFileSync(enc)) === served.sha(served.files['encoder.int8.onnx']), `${at()}: downloaded again, Parakeet is whole, matching its checksum`)
  await use('Parakeet downloaded again')
  await sleep(1300)
  const fd = fs.openSync(enc, 'r+')
  fs.writeSync(fd, Buffer.from('DAMAGED'), 0, 7, 0)
  fs.closeSync(fd)
  r = await use('Parakeet\'s encoder damaged at its full size', { mayFail: ['dictation', 'meeting'] })
  ok(r.dictation.works || (r.dictation.got.code === 'needs-model' && /damaged/.test(r.dictation.said || '')), `${at()}: the dictation says Parakeet's files are damaged and downloading again`, r.dictation)
  ok(!!(await until(async () => (await call('/voice')).ready, 20000)) && served.sha(fs.readFileSync(enc)) === served.sha(served.files['encoder.int8.onnx']), `${at()}: put right by itself, matching its checksum`)
  await use('Parakeet put right')

  // Wednesday night; Thursday as any day.
  pass(5 * HOUR)
  await asleep(15 * HOUR)
  await use('Thursday, after a night asleep')

  // A long weekend away from Thursday evening, the computer asleep: as it wakes on Monday morning,
  // the cleaner takes what wasn't opened since Friday morning.
  pass(9 * HOUR)
  took = await asleep(3 * DAY + 15 * HOUR)
  ok(took.some((f) => f.endsWith('app-root.list')), `${at()}: the cleaner as the computer woke took what wasn't opened for 3 days, the list kept for the server's processes among it (what people met)`, took)
  await use('after a long weekend asleep, the cleaner having run')
  const kept = fs.readdirSync(TMP).filter((n) => n.startsWith('bridge-root-') && fs.existsSync(path.join(TMP, n, 'app-root.list')))
  ok(kept.length === 1 && !took.includes(path.join(kept[0], 'app-root.list')), `${at()}: the list kept again, in a folder of its own`, { kept, took })

  // An update installed that Monday: Bridge AI quit and opened again, its agent kept and talked to.
  pass(5 * MINUTE)
  ok((await reopen()).up, `${at()}: opened again after an update, on the same folders`, app.log().slice(-800))
  await use('opened again after an update')

  // Stopped part way, as the runner stops a test whose time is up (SIGTERM): what that copy started
  // (its server, the terminal host it left under no server after opening again, its agent, its
  // stand-ins) all ended with it, and it said it was stopped.
  {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, BRIDGE_TEST_WEEK_STOPPED: '1' }, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { out = (out + d).slice(-20000) })
    const host = await until(() => Number(/^READY (\d+)$/m.exec(out)?.[1]) || null, 120000, 200)
    const pids = [...new Set([...treeOf(child.pid).slice(1), ...(host ? treeOf(host) : [])])]
    try { process.kill(child.pid, 'SIGTERM') } catch { /* gone */ }
    const exited = await until(() => child.exitCode != null || child.signalCode != null, 30000, 100)
    const left = (await until(() => pids.every((x) => !alive(x)), 5000, 100)) ? [] : pids.filter(alive)
    // (Whatever it left, ended here: they're this test's too.)
    for (const x of left) { try { process.kill(x, 'SIGKILL') } catch { /* gone */ } }
    if (!exited) child.kill('SIGKILL')
    ok(!!host && pids.length >= 4 && !!exited && !left.length && /FAIL a week of use was stopped \(SIGTERM\)/.test(out), 'stopped part way (SIGTERM, as the runner stops one whose time is up): everything it started ended with it, its terminal host under no server too, and it said so', { host, pids: pids.length, exited: !!exited, left, out: out.slice(-800) })
  }

  // The clock set back a little (the network's time put it right).
  pass(-2 * MINUTE)
  await use('the clock set back 2 minutes')

  // The data folder moved to a cloud drive: Bridge AI quit, the computer restarted (its agent's
  // terminal ended), the folder moved, and Bridge AI opened on it there. Its path is too long for the
  // terminal host's socket (about 100 bytes), so that's in the temporary folder (hostlink.js).
  pass(HOUR)
  const was = app.child
  try { process.kill(app.pid, 'SIGTERM') } catch { /* gone */ }
  await until(() => was.exitCode != null || was.signalCode != null, 15000, 100)
  for (const h0 of hostsNow()) { try { process.kill(h0, 'SIGTERM') } catch { /* gone */ } await until(() => !alive(h0), 10000, 100) }
  const LONG = path.join(HOME, 'Library', 'CloudStorage', 'GoogleDrive-sam@example.com', 'My Drive', 'Work', 'Bridge AI data')
  fs.mkdirSync(path.dirname(LONG), { recursive: true })
  fs.renameSync(DATA, LONG)
  DATA = LONG
  agent = null
  ok((await startApp()).up, `${at()}: opened on its data folder in a cloud drive`, app.log().slice(-800))
  r = await message(`${at()}, its data folder in a cloud drive: what's left on the notes?`)
  const h1 = hostPid()
  seen(h1)
  const sock = (() => { try { return JSON.parse(fs.readFileSync(path.join(DATA, 'host', 'host.json'), 'utf8')).sock } catch { return '' } })()
  ok(r.works && Buffer.byteLength(path.join(DATA, 'host', 'sock')) > 100 && path.dirname(path.dirname(sock)) === TMP, `${at()}: an agent started there takes a message, its terminal host's socket in the temporary folder`, { said: r.said, got: r.got, sock })
  // Four days away, asleep; as it wakes, a cleaner that takes sockets too (macOS's own leaves them).
  pass(9 * HOUR)
  took = await asleep(3 * DAY + 15 * HOUR, { any: true })
  ok(took.includes(path.relative(TMP, sock)) && alive(h1), `${at()}: the cleaner as it woke took the terminal host's socket, the host still running the agent`, { took, sock, host: alive(h1) })
  // An update installed: Bridge AI quit and opened again.
  pass(5 * MINUTE)
  ok((await reopen()).up, `${at()}: opened again after an update`, app.log().slice(-800))
  seen(hostPid())
  r = await message(`${at()}, after the cleaner took the socket: what's left on the notes?`)
  ok(r.works && hostPid() === h1 && alive(h1), `${at()}: the agent started before takes a message, in the same terminal host (not a second one started beside it)`, { said: r.said, got: r.got, was: h1, now: hostPid() })
  ok(/it was asked to listen again, and it's back/.test(app.log()) && /its socket was gone; listening again/.test(fs.readFileSync(path.join(DATA, 'host', 'host.log'), 'utf8')), `${at()}: the server asked it to listen again, at the same path`, app.log().split('\n').filter((l) => /Terminal host/.test(l)).slice(-3))

  const log = app.log()
  const lines = log.split('\n')
  ok(!lines.some((l) => /^Node\.js v\d+\.\d+\.\d+\s*$/.test(l)) && !/Uncaught|unhandledRejection|UnhandledPromiseRejection/.test(log), 'the server\'s log has no crash in it, nor Node\'s last line', lines.filter((l) => /Node\.js v|Uncaught|nhandled/.test(l)).slice(0, 5))
} catch (e) {
  ok(false, `a week of use crashed: ${e.stack}`)
  try { console.log(app?.log().slice(-3000)) } catch { /* none */ }
} finally {
  const pids = await end()
  // (Nothing it started left running: no process under this one, nor any it stopped.)
  const left = await until(() => !kids(process.pid).length && pids.every((p) => !alive(p)), 10000, 200)
  ok(!!left, 'and everything it started has ended with it (its server, terminal host, agent and stand-ins)', { under: kids(process.pid), still: pids.filter(alive) })
}
process.exit(done().fail ? 1 : 0)
