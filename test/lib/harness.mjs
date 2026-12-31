// What every test here shares: a Bridge AI server of its own (its own data folder and home, only
// the stand-ins and the system's own folders on PATH, so no real agent, model or account is ever
// reached), the stand-in model, a browser, and small helpers for checks.
//
// A suite is a script that exports run({ ok, kit, browser, ... }); test/run.mjs starts it with a
// port and collects what it says. Nothing here is Mac-only unless it says so.
import { spawn as start, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import crypto from 'node:crypto'
import { shiftedDate } from '../stand-ins/clock.mjs'
import { watchStuck } from './stuck.mjs'
import { watchSuite } from './leftovers.mjs'

// Whatever this suite starts is ended with it, however it ends (leftovers.mjs): written down as it's
// started here, and each second for what the suite, or a server, starts itself.
// (test/run.mjs, which loads this too, does it for the suites it runs.)
const started = fs.realpathSync(process.argv[1] || '.') === fileURLToPath(new URL('../run.mjs', import.meta.url)) ? () => {} : watchSuite()
const spawn = (...a) => { const p = start(...a); started(p); return p }

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const TEST = path.join(ROOT, 'test')
export const OUT = path.join(TEST, '.out')
export const IS_WIN = process.platform === 'win32'
export const IS_MAC = process.platform === 'darwin'
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// The day the suites' servers (and the server's modules they load here) count model retirements
// from (server/livemodels.js retired): fixed, so a model a stand-in serves (the stand-in OpenAI's
// gpt-5, which its provider retired on 11 December 2026) doesn't retire under a suite when a
// catalog date passes. The suites that check retirement say their own day: model-lists runs a
// server on 11 December 2026, and provider-contracts walks the catalog a day past each date. Set
// BRIDGE_TEST_RETIRED_ON to run the suites as on another day (one a retirement is coming on).
export const RETIRED_ON = '2026-12-10'
process.env.BRIDGE_TEST_RETIRED_ON ||= RETIRED_ON

// Windows: PowerShell's module cache that every kit shares (startKit), made once as a suite starts,
// so a kit's first process list doesn't build it while a test waits.
if (IS_WIN) {
  const warm = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Import-Module CimCmdlets; Get-CimInstance Win32_Process -Property ProcessId | Out-Null'], { env: { ...process.env, PSModuleAnalysisCachePath: path.join(os.tmpdir(), 'bridge-tests-ModuleAnalysisCache') }, stdio: 'ignore', windowsHide: true })
  warm.on('error', () => {})
  warm.unref()
}

// Each kit's server needs its key (server/apiauth.js), which it makes in its data folder as it starts.
// Every test gets it without asking: fetch to a kit's address sends it (unless the call gives an
// Authorization of its own), and each browser context has each kit's cookie, as the desktop app's
// windows and a browser let in do. rawFetch: fetch with nothing added, to try a call without it.
const KITS = new Map() // port -> { data, key }
const keyOf = (port) => {
  const k = KITS.get(Number(port))
  if (!k) return null
  if (!k.key) { try { k.key = fs.readFileSync(path.join(k.data, 'api-token'), 'utf8').trim() || null } catch { /* not made yet */ } }
  return k.key
}
export const kitKey = keyOf
// The cookie a browser let in keeps for a kit (server/apitoken.js makes the same).
export const kitCookie = (port) => { const k = keyOf(port); return k ? { name: `bridge-ai-${port}`, value: crypto.createHmac('sha256', k).update('bridge-ai browser').digest('base64url') } : null }
export const rawFetch = globalThis.fetch.bind(globalThis)
globalThis.fetch = (input, init = {}) => {
  try {
    const u = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url)
    const key = /^(127\.0\.0\.1|localhost|\[::1\])$/.test(u.hostname) && keyOf(u.port)
    if (key) {
      const h = new Headers(init.headers || (input instanceof Request ? input.headers : undefined))
      if (!h.has('authorization')) { h.set('authorization', `Bearer ${key}`); init = { ...init, headers: h } }
    }
  } catch { /* not an address */ }
  return rawFetch(input, init)
}
const contexts = new Set()
async function letIn(ctx) {
  const all = []
  for (const port of KITS.keys()) { const c = kitCookie(port); if (c) for (const domain of ['127.0.0.1', 'localhost']) all.push({ ...c, domain, path: '/', httpOnly: true, sameSite: 'Strict' }) }
  if (all.length) await ctx.addCookies(all).catch(() => {})
}
// fn's value once it's truthy, or null after ms.
export async function until(fn, ms = 15000, step = 300) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const v = await Promise.resolve().then(fn).catch(() => null)
    if (v) return v
    await sleep(step)
  }
  return null
}

// Checks: ok(condition, what it means, what was there instead). skip(what, why) for a check that
// doesn't apply on this platform, so the report says what wasn't tried.
export function checks(name) {
  const st = { pass: 0, fail: 0, skip: 0, failed: [] }
  const ok = (c, what, got) => {
    if (c) { st.pass++; return true }
    st.fail++
    const g = got === undefined ? '' : ` ${typeof got === 'string' ? got : JSON.stringify(got)}`.slice(0, 900)
    st.failed.push(what)
    console.log(`FAIL ${what}${g}`)
    return false
  }
  const skip = (what, why) => { st.skip++; console.log(`SKIP ${what}: ${why}`) }
  const done = () => {
    for (const { kit, host, from } of reachedGitHub()) ok(false, `no test's server reaches GitHub: ${host}, asked by ${from || 'a program'} in test/.out/kits/${kit} (give it a stand-in)`)
    console.log(`${name}: ${st.pass} passed, ${st.fail} failed${st.skip ? `, ${st.skip} skipped` : ''}`)
    if (st.fail) process.exitCode = 1 // (also where a suite ends on done() alone)
    return st
  }
  return { ok, skip, done, st }
}
// What a kit's server, or a program it started, asked of GitHub (stand-ins/no-github.mjs turned each
// away and wrote it down): each once.
const githubLogs = new Map() // kit name -> its log
const githubSeen = new Set()
function reachedGitHub() {
  const out = []
  for (const [kit, log] of githubLogs) {
    let lines = []
    try { lines = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) } catch { /* none asked */ }
    for (const line of lines) {
      const [host, from] = line.split('\t')
      const said = `${kit} ${host}`
      if (githubSeen.has(said)) continue
      githubSeen.add(said)
      out.push({ kit, host, from: from ? path.relative(ROOT, from) : '' })
    }
  }
  return out
}

// GitHub's releases, stood in for: server/updates.js asks them for a newer version, and here this
// version is the newest, so a test's Bridge AI is up to date unless its test gives a stand-in of its
// own (BRIDGE_RELEASES_API). Answered at once on every system: the real GitHub took up to the check's
// 8 s (perf in WebKit, 20 Nov), and a closed port takes Windows two seconds to refuse.
let releases = null
function releasesStandIn() {
  releases ||= new Promise((resolve, reject) => {
    const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version
    const release = { tag_name: `v${version}`, name: `v${version}`, html_url: `https://github.com/boldbridgeai/bridge/releases/tag/v${version}`, body: '', draft: false, prerelease: false }
    const s = http.createServer((req, res) => {
      const p = new URL(req.url, 'http://x').pathname
      const json = p.endsWith('/releases/latest') ? release : p.endsWith('/releases') ? [release] : null
      res.writeHead(json ? 200 : 404, { 'content-type': 'application/json' })
      res.end(JSON.stringify(json || { message: 'Not Found' }))
    })
    s.on('error', reject)
    s.listen(0, '127.0.0.1', () => { s.unref(); resolve(`http://127.0.0.1:${s.address().port}/repos/boldbridgeai/bridge/releases/latest`) })
  })
  return releases
}

// The folders a test's server may find programs in: the stand-ins first, then the system's own.
// Never Homebrew, nvm or the user's own folders, where real agents live.
function systemPath() {
  if (IS_WIN) {
    const sr = process.env.SystemRoot || 'C:\\Windows'
    return [path.join(sr, 'System32'), sr, path.join(sr, 'System32', 'Wbem'), path.join(sr, 'System32', 'WindowsPowerShell', 'v1.0')]
  }
  return ['/usr/bin', '/bin', '/usr/sbin', '/sbin']
}

// The desktop app's Electron, which the app runs its server on (as Node, ELECTRON_RUN_AS_NODE):
// BRIDGE_TEST_ELECTRON, or the one in desktop/node_modules. null when neither is there.
export function electronBin() {
  if (process.env.BRIDGE_TEST_ELECTRON) return process.env.BRIDGE_TEST_ELECTRON
  try { const p = createRequire(path.join(ROOT, 'desktop', 'package.json'))('electron'); return typeof p === 'string' && fs.existsSync(p) ? p : null } catch { return null }
}

// A free port: asked of the system, so lanes running at once never collide.
export function freePort() {
  return new Promise((resolve, reject) => {
    const s = http.createServer()
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)) })
    s.on('error', reject)
  })
}

// Windows: every process under pid, by the parent each was started by. A process keeps its
// parent's number after that parent ends, and Windows soon hands the number to another process, so
// one started before the process it names as its parent isn't that one's: it's left out.
function startedBy(pid) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $(if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() } else { 0 })" }'], { encoding: 'utf8', windowsHide: true })
  const kids = new Map()
  const made = new Map()
  for (const line of (r.stdout || '').split(/\r?\n/)) {
    const [p, parent, at] = line.trim().split(/\s+/).map(Number)
    if (!p) continue
    made.set(p, at || 0)
    if (p !== parent) kids.set(parent, [...(kids.get(parent) || []), p])
  }
  const before = (k, p) => made.get(k) > 0 && made.get(p) > 0 && made.get(k) < made.get(p)
  const all = new Set()
  const walk = (p) => { for (const k of kids.get(p) || []) if (!all.has(k) && !before(k, p)) { all.add(k); walk(k) } }
  walk(pid)
  return [...all]
}

// Stops a process a test started (its ChildProcess) and everything it started. One that has ended
// already is left alone: its number can belong to another process by now (Windows hands numbers out
// again at once), and taskkill /T would stop that one and all it started, another test's lane among
// them, which then ends with no word of why. itselfFirst: the process, then what it started, as a
// server quitting goes before its agents; stopped together, a server could see an agent's terminal
// end before it hears it's stopping, and take the agent off its list to reopen. Windows: the server
// at once (taskkill /F), then the rest. macOS and Linux: only the server's SIGTERM here (it saves
// its list, then ends its terminals); what it started is handed back, to stop once it's gone.
export function stopTree(child, { itselfFirst = false } = {}) {
  const pid = child?.pid
  if (!pid || child.exitCode !== null || child.signalCode !== null) return []
  if (IS_WIN && itselfFirst) {
    const rest = startedBy(pid)
    spawnSync('taskkill', ['/pid', String(pid), '/F'], { stdio: 'ignore' })
    if (rest.length) spawnSync('taskkill', ['/F', ...rest.flatMap((p) => ['/pid', String(p)])], { stdio: 'ignore' })
    return []
  }
  if (IS_WIN) { spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' }); return [] }
  const kids = (p) => { const r = spawnSync('pgrep', ['-P', String(p)], { encoding: 'utf8' }); return (r.stdout || '').split('\n').filter(Boolean).map(Number) }
  const all = []
  const walk = (p) => { all.push(p); for (const k of kids(p)) walk(k) }
  walk(pid)
  if (itselfFirst) { try { process.kill(pid, 'SIGTERM') } catch { /* gone */ } return all.slice(1) }
  for (const p of all.reverse()) { try { process.kill(p, 'SIGTERM') } catch { /* gone */ } }
  return []
}

// A server of its own. name: for its folder under test/.out. env: more settings for the server, or
// a function of the kit's folders ({ bin, data, home, PATH }) giving them. config: written to its
// config.json before it starts, over a test's own defaults: agents that stop with it, and Home off,
// so a page opens where it did before Home was on for everyone (3.22.0) and a test of something else
// isn't taken to Home first. Home's own tests, and those about where the app opens, set home
// themselves; home: undefined leaves it as Bridge AI starts (on). node: what runs it, when not this
// Node.js (the app itself, as Node: electronBin()).
// window: the server takes the desktop app's window keys (appKeysFor), so kit.app(...) asks as the
// app's own window does (what only it may: the Remote Access Password, control on, a device let in),
// and kit.windowSecret lets a page in as that window (asWindow).
export async function startKit(name, { env = {}, config = {}, node = process.execPath, window = false } = {}) {
  const port = await freePort()
  const dir = path.join(OUT, 'kits', `${name}-${port}`)
  fs.rmSync(dir, { recursive: true, force: true })
  const home = path.join(dir, 'home')
  const data = path.join(dir, '.bridge-ai') // a dot folder, as ~/.bridge-ai is
  const bin = path.join(dir, 'bin')
  for (const d of [home, data, bin]) fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ keepAgents: false, home: { on: false }, ...config }))
  // A program on the server's PATH: a Node script, with a .cmd beside it on Windows. Its path.
  const program = (n, source) => {
    const js = path.join(bin, `${n}.cjs`)
    fs.writeFileSync(js, source)
    if (IS_WIN) { fs.writeFileSync(path.join(bin, `${n}.cmd`), `@"${process.execPath}" "${js}" %*\r\n`); return path.join(bin, `${n}.cmd`) }
    fs.writeFileSync(path.join(bin, n), `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, { mode: 0o755 })
    return path.join(bin, n)
  }
  const PATH = [bin, ...systemPath()].join(path.delimiter)
  const base = {
    PATH, BRIDGE_PATH: PATH, HOME: home, BRIDGE_HOME: data, BRIDGE_PORT: String(port), BRIDGE_RUNTIME: 'builtin', BRIDGE_TEST_RETIRED_ON: process.env.BRIDGE_TEST_RETIRED_ON,
    // No usage stats or crash server unless a test gives one, so no test can reach the project's
    // (both are on unless turned off). Nor Bridge AI's hosted relay, nor Bold Bridge's accounts: a
    // test gives a stand-in in its config.json (relay.hostedUrl, account.url), or there's none.
    BRIDGE_COUNTS_URL: '', BRIDGE_CRASHES_URL: '', BRIDGE_HOSTED_URL: '', BRIDGE_ACCOUNTS_URL: '', BRIDGE_ACCOUNTS_KEY: '',
    // Nor an organization's settings for the agents on this computer (agentlimits.js): a folder that
    // isn't there, unless a test makes one in it.
    BRIDGE_ORG_ROOT: path.join(dir, 'org'),
    // Nor GitHub for a release's phone page (relaycheck.js): a test gives a stand-in, or there's none.
    BRIDGE_RELAY_SOURCE: 'http://127.0.0.1:9',
    // Nor for the update check: GitHub's releases stood in for, with this version the newest. And
    // whatever else would reach GitHub is turned away and fails the suite (stand-ins/no-github.mjs,
    // loaded below; reachedGitHub).
    BRIDGE_RELEASES_API: await releasesStandIn(),
    BRIDGE_TEST_GITHUB_LOG: path.join(dir, 'github.log'),
    BRIDGE_FIX_DRYRUN: '1', LANG: 'en_US.UTF-8', TMPDIR: os.tmpdir(), USER: os.userInfo().username,
    // A new bot starts with When You Ask: Full Access off here (on for everyone else: bots.js), so
    // a test of what your own asks may do as anyone's are tests that; a test of Full Access turns it
    // on (its settings, or this '0').
    BRIDGE_TEST_BOT_FULL_OFF: '1',
    // And with Replies in Threads at Every Reply (Only When Mentioned for everyone else: bots.js
    // REPLIES), so a test of what a thread's replies do needn't mention the bot in each; a test of
    // that setting sets it (its settings, or this '').
    BRIDGE_TEST_BOT_REPLIES: 'thread',
    // And with no offer to Make Home simpler on a Home from before 3.29 (home.js), which every kit
    // set up without setup's first question would be; a test of the offer gives this ''.
    BRIDGE_TEST_NO_SIMPLER: '1',
    // Started where somebody sees what it prints, so with no app it shows its codes (server/terminalcode.js),
    // in its log here, which you() reads them from. '' in a kit's env: started where nobody does.
    BRIDGE_TEST_TERMINAL: '1',
    BRIDGE_SUMMARY_RETRY_MS: '4000', BRIDGE_MODEL_RETRY_MS: '200',
    // No test ever runs a real installer or downloads Node.js: a stand-in installer runs instead
    // (stand-ins/installer.cjs, its commands in bin/installs.log), and nodejs.org is nowhere unless
    // a test gives a stand-in of its own.
    BRIDGE_INSTALL_STANDIN: program('installer', fs.readFileSync(path.join(TEST, 'stand-ins', 'installer.cjs'), 'utf8')),
    BRIDGE_NODE_DIST: 'http://127.0.0.1:9',
    // Nor a speech model (huggingface.co): downloads go nowhere, and fail at once. And what runs
    // Parakeet is a stand-in for sherpa-onnx's addon (stand-ins/sherpa.cjs), so no test loads one.
    BRIDGE_MODELS_URL: 'http://127.0.0.1:9',
    // Nor Perplexity's API, which AI Assist's answers look things up with: a test gives a stand-in
    // (stand-ins/model.mjs answers as Sonar does), or a key saved in a test reaches nothing.
    BRIDGE_PERPLEXITY_URL: 'http://127.0.0.1:9',
    // Nor Slack, for Bots: a test gives a stand-in (stand-ins/slack.mjs, startSlack), or
    // tokens saved in a test reach nothing.
    BRIDGE_SLACK_URL: 'http://127.0.0.1:9',
    // Nor Discord, nor Microsoft's sign-in, keys and Bot Connector for Teams: a test gives stand-ins
    // (stand-ins/discord.mjs and teams.mjs, startDiscord and startTeams), or what's saved reaches nothing.
    BRIDGE_DISCORD_URL: 'http://127.0.0.1:9',
    BRIDGE_TEAMS_URL: 'http://127.0.0.1:9',
    // Nor Cloudflare, for a relay of your own: a test gives a stand-in (stand-ins/cloudflare.mjs,
    // startCloudflare), or an API token saved in a test reaches nothing.
    BRIDGE_CLOUDFLARE_URL: 'http://127.0.0.1:9',
    // Nor Granola, for Bring In From Granola: a test gives a stand-in (stand-ins/granola.mjs,
    // startGranola), or its sign-in reaches nothing.
    BRIDGE_GRANOLA_MCP: 'http://127.0.0.1:9/mcp',
    // Nor Markets and News' sources (Yahoo Finance, the rates agencies, the news feeds): a test
    // gives a stand-in (stand-ins/feeds.mjs, startFeeds), or each answers that it can't be reached.
    BRIDGE_FEEDS_URL: 'http://127.0.0.1:9',
    // Nor the web for a picture a file names (server/webpics.js): web-pictures gives a stand-in.
    BRIDGE_PICTURES_URL: 'http://127.0.0.1:9',
    BRIDGE_SHERPA: path.join(TEST, 'stand-ins', 'sherpa.cjs'),
    // Nor the computer's own apps, which Studio offers to open a file in (server/studioapps.js): a
    // Mac's Applications folder is one of the kit's, and Windows' registry a stand-in that knows
    // none (a test writes its own bin/reg.cjs to give some).
    BRIDGE_APPLICATIONS: path.join(dir, 'Applications'),
    BRIDGE_REG: path.join(bin, 'reg.cjs'),
  }
  program('reg', '')
  const winKeys = window ? appKeysFor(bin) : null
  if (winKeys) base.BRIDGE_TEST_WINDOW_FILE = winKeys.file
  // Nor the Mac's own call's-sound recorder (native/calltap, in a checkout that built it): a
  // stand-in instead (stand-ins/calltap.cjs, its loudness in bin/calltap.json). Only on a Mac, as
  // in the app: elsewhere a meeting records the mic only.
  if (process.platform === 'darwin') base.BRIDGE_CALLTAP = program('calltap', fs.readFileSync(path.join(TEST, 'stand-ins', 'calltap.cjs'), 'utf8'))
  // (PowerShell's module cache, which lives in LOCALAPPDATA, shared by every kit: built from scratch in
  // each kit's own home it made the process list Preview and Share Links ask for take 15 s and more,
  // where a computer's own, kept from earlier, takes a moment.)
  if (IS_WIN) Object.assign(base, { USERPROFILE: home, APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local'), SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec, PATHEXT: process.env.PATHEXT, TEMP: os.tmpdir(), TMP: os.tmpdir(), PSModuleAnalysisCachePath: path.join(os.tmpdir(), 'bridge-tests-ModuleAnalysisCache') })
  else base.BRIDGE_SHELL = base.SHELL = '/bin/sh'
  const log = fs.openSync(path.join(dir, 'server.log'), 'w')
  const more = typeof env === 'function' ? env({ bin, data, home, PATH, port }) : env
  // Nor this computer's own agents, from a terminal: it's a login shell, and /etc/profile puts folders
  // like /opt/homebrew/bin first, so a stand-in that isn't there (or is taken away) would leave the
  // real claude to run. The kit's own profile puts its PATH back, with nothing else on it.
  if (!IS_WIN) for (const f of ['.profile', '.zprofile']) fs.writeFileSync(path.join(home, f), `export PATH='${String(more.PATH || PATH).replaceAll("'", "'\\''")}'\n`)
  // GitHub turned away (stand-ins/no-github.mjs), before what the test loads itself.
  const NODE_OPTIONS = [`--import=${pathToFileURL(path.join(TEST, 'stand-ins', 'no-github.mjs')).href}`, more.NODE_OPTIONS].filter(Boolean).join(' ')
  githubLogs.set(`${name}-${port}`, more.BRIDGE_TEST_GITHUB_LOG || base.BRIDGE_TEST_GITHUB_LOG)
  const url = `http://127.0.0.1:${port}`
  KITS.set(port, { data: more.BRIDGE_HOME || data, key: null })
  let server = null
  const run = async () => {
    server = spawn(node, [path.join(ROOT, 'server', 'index.js')], { cwd: ROOT, env: { ...base, ...more, NODE_OPTIONS }, stdio: ['ignore', log, log] })
    const up = await until(async () => (await fetch(`${url}/api/config`)).ok, 60000, 250)
    if (!up) { stopTree(server); throw new Error(`the server didn't start on ${port}: ${fs.readFileSync(path.join(dir, 'server.log'), 'utf8').slice(-1500)}`) }
    for (const ctx of contexts) await letIn(ctx)
  }
  await run()
  // Bridge AI quit and opened again, on the same folders (what it kept, it keeps). between(): what
  // changes while it's closed, so nothing it was still doing (a summary tried again) changes it too.
  // keep: its agents run on meanwhile, in their terminals' own program (with keepAgents in its config).
  const restart = async (between, { keep = false } = {}) => {
    const was = server
    const gone = new Promise((r) => (was.exitCode != null ? r() : was.once('exit', r)))
    const rest = stopTree(was, { itselfFirst: true })
    await gone
    if (!keep) for (const p of rest) { try { process.kill(p, 'SIGTERM') } catch { /* gone */ } }
    await until(async () => !(await fetch(`${url}/api/config`).then(() => true, () => false)), 10000, 100)
    await between?.()
    await run()
  }
  // Bridge AI killed where it stands (a crash, a force-quit), then opened again on the same folders:
  // its server, the test's own child, gets SIGKILL with no chance to save anything; what it had
  // started (found from that pid alone, as stopTree does) is stopped after. between(): as restart's.
  // keep: but for its agents' terminals' own program, which a real crash leaves running; 'all': none
  // of it, as a real crash.
  const crash = async (between, { keep = false } = {}) => {
    const was = server
    const gone = new Promise((r) => (was.exitCode != null || was.signalCode != null ? r() : was.once('exit', r)))
    const kids = IS_WIN ? [] : (spawnSync('pgrep', ['-P', String(was.pid)], { encoding: 'utf8' }).stdout || '').split('\n').filter(Boolean).map(Number)
    try { process.kill(was.pid, 'SIGKILL') } catch { /* gone */ }
    await gone
    const host = (p) => keep === 'all' || keep && /terminal host|ptyhost\.js/.test(spawnSync('ps', ['-ww', '-o', 'args=', '-p', String(p)], { encoding: 'utf8' }).stdout || '')
    for (const p of kids) if (!host(p)) { try { process.kill(p, 'SIGTERM') } catch { /* gone */ } }
    await until(async () => !(await fetch(`${url}/api/config`).then(() => true, () => false)), 10000, 100)
    await between?.()
    await run()
  }
  // api(path, body, method): the JSON back; a refusal throws with the server's own words.
  const api = async (p, body, method) => {
    const r = await fetch(`${url}/api${p}`, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status, j })
    return j
  }
  // app(path, body, method): as api, from the app's own window (window: true).
  const app = async (p, body, method) => {
    if (!winKeys) throw new Error(`${name} wasn't started with window: true`)
    const r = await windowFetch(winKeys.window)(`${url}/api${p}`, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status, j })
    return j
  }
  // you(path, body, method): as you, for what only you may do (keep a device, allow one, link one): the
  // app's own window (window: true, or the keys its env gives the server: appKeysFor), or, on a server
  // with no app, its own signed-in page, with the code its terminal shows where it asks for one.
  const you = async (p, body, method) => {
    const f = more?.BRIDGE_TEST_WINDOW_FILE || base.BRIDGE_TEST_WINDOW_FILE
    const secret = f ? JSON.parse(fs.readFileSync(f, 'utf8')).window : null
    const as = (code) => asPerson({ url, cookie: kitCookie(port), windowSecret: secret }, { cookieOnly: !secret, code })
    try { return await as()(p, body, method) } catch (e) {
      if (e.code !== 'terminalCode') throw e
      // (The one shown for this: a code still good is shown to whoever asks again.)
      const what = /^Only you can (.*?)\. Type the code/.exec(e.message)?.[1] || ''
      const code = await until(() => [...fs.readFileSync(path.join(dir, 'server.log'), 'utf8').matchAll(/ in a terminal, to (.*)\.\nIf that's you, type this code there: (\w{4} \w{4})/g)].filter((m) => m[1].startsWith(what)).at(-1)?.[2], 5000, 50)
      return as((await as()('/terminal-code', { code, ask: e.j.ask })).pass)(p, body, method)
    }
  }
  return { port, url, dir, home, data, bin, api, app, you, windowSecret: winKeys?.window || null, program, restart, crash, get pid() { return server?.pid || null }, stop: () => stopTree(server), log: () => fs.readFileSync(path.join(dir, 'server.log'), 'utf8'), get key() { return keyOf(port) }, get cookie() { return kitCookie(port) } }
}

// A Mac with or without Apple's command line developer tools, whatever this one has: a stand-in
// xcode-select (stand-ins/xcode-select.cjs) in a kit's bin folder, put there before its server
// starts (startKit's env function), as the server asks it once and keeps a yes. installDevTools: they
// arrive (a folder with a git, where the stand-in says they are).
export function installDevTools(bin) {
  const dev = path.join(bin, 'devtools')
  fs.mkdirSync(path.join(dev, 'usr', 'bin'), { recursive: true })
  fs.writeFileSync(path.join(dev, 'usr', 'bin', 'git'), '#!/bin/sh\n', { mode: 0o755 })
  fs.writeFileSync(path.join(bin, 'devtools.txt'), dev)
}
export function devToolsStandIn(bin, { tools = false } = {}) {
  const js = path.join(bin, 'xcode-select.cjs')
  fs.copyFileSync(path.join(TEST, 'stand-ins', 'xcode-select.cjs'), js)
  fs.writeFileSync(path.join(bin, 'xcode-select'), `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, { mode: 0o755 })
  if (tools) installDevTools(bin)
}

// A relay on this computer (stand-ins/relay.mjs: the real relay, run in Node), for pairing and
// linking devices with nothing leaving the machine. relayFile: what a kit's relay.json needs to use
// it. freeze/thaw/drop: what a sleeping Mac or a changed network does to its connections. shareUrl:
// the address its Share Links open at (the Worker beside a relay of your own), on a port of its own.
// coop: false sends the phone page without its Cross-Origin-Opener-Policy (relay-move says why).
export async function startRelay(name, { coop = true } = {}) {
  const port = await freePort()
  const sharePort = await freePort()
  const token = `test-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`
  const log = path.join(OUT, 'kits', `${name}-relay-${port}.log`)
  fs.mkdirSync(path.dirname(log), { recursive: true })
  const out = fs.openSync(log, 'w')
  const p = spawn(process.execPath, [path.join(TEST, 'stand-ins', 'relay.mjs'), String(port), token, String(sharePort)], { stdio: ['ignore', out, out], env: { ...process.env, BRIDGE_TEST_NO_COOP: coop ? '' : '1' } })
  const url = `http://127.0.0.1:${port}`
  const shareUrl = `http://127.0.0.1:${sharePort}`
  if (!await until(async () => (await fetch(`${url}/_relay/health`)).ok && (await fetch(`${shareUrl}/_relay/health`)).ok, 15000, 150)) throw new Error(`the relay stand-in didn't start: ${fs.readFileSync(log, 'utf8').slice(-800)}`)
  const ctl = (what) => fetch(`${url}/_test/${what}`, { method: what === 'state' ? 'GET' : 'POST' }).then((r) => r.json())
  return {
    url, port, token, shareUrl,
    relayFile: { url, token, shareUrl },
    freeze: () => ctl('freeze'), thaw: () => ctl('thaw'), drop: () => ctl('drop'), state: () => ctl('state'),
    stop: () => stopTree(p),
  }
}

// Bold Bridge's accounts service, stood in for (stand-ins/accounts.mjs: account/worker.js itself,
// with SQLite and a mailbox), signed with a key made for this run. A kit uses it with
// accountConfig(), in its config ("account": { url, publicKey }). code(email): the last code
// emailed there; admin(method, path, body): a call through the service binding, as the admin view
// makes it; clock(ms): its clock that far ahead; mailFails(code): sending fails ('' stops it).
export async function startAccounts(name, { relayMax } = {}) {
  const port = await freePort()
  const { privateKey } = crypto.generateKeyPairSync('ed25519')
  const publicKey = privateKey.export({ format: 'jwk' }).x
  const log = path.join(OUT, 'kits', `${name}-accounts-${port}.log`)
  const mailLog = path.join(OUT, 'kits', `${name}-accounts-${port}-mail.jsonl`)
  fs.mkdirSync(path.dirname(log), { recursive: true })
  const out = fs.openSync(log, 'w')
  const p = spawn(process.execPath, ['--no-warnings', path.join(TEST, 'stand-ins', 'accounts.mjs'), String(port), mailLog], { stdio: ['ignore', out, out], env: { ...process.env, BRIDGE_TEST_SIGNING_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }), ...(relayMax != null ? { BRIDGE_TEST_RELAY_MAX: String(relayMax) } : {}) } })
  const url = `http://127.0.0.1:${port}`
  if (!await until(async () => (await fetch(`${url}/_test/mail`)).ok, 15000, 150)) throw new Error(`the accounts stand-in didn't start: ${fs.readFileSync(log, 'utf8').slice(-800)}`)
  const json = (r) => r.json().then((j) => ({ status: r.status, ...j }))
  const mail = () => fetch(`${url}/_test/mail`).then((r) => r.json())
  return {
    url, port, publicKey, privateKey,
    accountConfig: { url, publicKey },
    mail,
    code: async (email) => { const m = (await mail()).filter((x) => x.to === email).at(-1); return /\b(\d{6})\b/.exec(m?.text || '')?.[1] || null },
    admin: (method, p2, body) => fetch(`${url}/_test/bound${p2}`, { method, headers: { 'content-type': 'application/json', 'x-admin-email': 'admin@example.com' }, body: body ? JSON.stringify(body) : undefined }).then(json),
    call: (method, p2, body, token) => fetch(`${url}${p2}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(json),
    clock: (ms) => fetch(`${url}/_test/clock`, { method: 'POST', body: JSON.stringify({ shift: ms }) }).then((r) => r.json()),
    mailFails: (code) => fetch(`${url}/_test/mail-fails`, { method: 'POST', body: JSON.stringify({ code }) }).then((r) => r.json()),
    stop: () => stopTree(p),
  }
}

// Bridge AI's hosted relay, stood in for (stand-ins/hosted-relay.mjs: the real Worker with HOSTED
// on, at localhost), with these settings, and an accounts stand-in (startAccounts) to check relay
// tokens with and ask. A kit uses it with "relay": { "hostedUrl": url } in its config. vars() changes
// its settings from then on; register(token) registers a computer, as the app does (with an
// account's relay token); use(a, n) counts n messages to an account; clock(ms) moves its clock;
// down() makes computers' addresses unreachable, up() reachable again; page() changes the phone page.
export async function startHostedRelay(name, settings = {}, accounts = null) {
  if (accounts) settings = { ACCOUNTS_URL: accounts.url, ACCOUNTS_PUBLIC_KEY: accounts.publicKey, ...settings }
  const port = await freePort()
  const log = path.join(OUT, 'kits', `${name}-hosted-relay-${port}.log`)
  fs.mkdirSync(path.dirname(log), { recursive: true })
  const out = fs.openSync(log, 'w')
  const p = spawn(process.execPath, [path.join(TEST, 'stand-ins', 'hosted-relay.mjs'), String(port), JSON.stringify(settings)], { stdio: ['ignore', out, out] })
  const at = `http://127.0.0.1:${port}` // (which it takes as localhost)
  if (!await until(async () => (await fetch(`${at}/_relay/health`)).ok, 15000, 150)) throw new Error(`the hosted relay stand-in didn't start: ${fs.readFileSync(log, 'utf8').slice(-800)}`)
  const post = (p2, body) => fetch(`${at}${p2}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return {
    url: `http://localhost:${port}`, port,
    vars: (v) => post('/_test/vars', v).then((r) => r.json()),
    down: () => post('/_test/down', {}).then((r) => r.json()),
    up: () => post('/_test/up', {}).then((r) => r.json()),
    register: (token) => fetch(`${at}/_relay/register`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ version: '3.9.2' }) }).then(async (r) => ({ status: r.status, ...(await r.json()) })),
    stats: (token) => fetch(`${at}/_relay/stats`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json()),
    use: (a, n) => post('/_test/use', { a, n }).then((r) => r.json()),
    clock: (ms) => post('/_test/clock', { shift: ms }).then((r) => r.json()),
    state: () => post('/_test/state', {}).then((r) => r.json()),
    // A phone page file served as text instead ({ name, text }), and the version it says ({ version }).
    page: (change) => post('/_test/page', change).then((r) => r.json()),
    stop: () => stopTree(p),
  }
}

// Cloudflare, stood in for (stand-ins/cloudflare.mjs): its API, for deploying a relay with an API
// token that reaches these accounts ({ id, name, subdomain }: none, as a new account has none yet),
// and the Workers deployed with it, each the relay stand-in, at <script>.<subdomain>.localhost on its
// port. A kit uses it with BRIDGE_CLOUDFLARE_URL: url. state(): the calls made, and each Worker.
export async function startCloudflare(name, { token, accounts }) {
  const port = await freePort()
  const log = path.join(OUT, 'kits', `${name}-cloudflare-${port}.log`)
  fs.mkdirSync(path.dirname(log), { recursive: true })
  const out = fs.openSync(log, 'w')
  const p = spawn(process.execPath, [path.join(TEST, 'stand-ins', 'cloudflare.mjs'), String(port), JSON.stringify({ token, accounts })], { stdio: ['ignore', out, out] })
  const at = `http://127.0.0.1:${port}`
  if (!await until(async () => (await fetch(`${at}/_test/state`)).ok, 15000, 150)) throw new Error(`the Cloudflare stand-in didn't start: ${fs.readFileSync(log, 'utf8').slice(-800)}`)
  return {
    url: `http://localhost:${port}`, port,
    state: () => fetch(`${at}/_test/state`).then((r) => r.json()),
    stop: () => stopTree(p),
  }
}

// A Slack workspace (stand-ins/slack.mjs: its Web API and Socket Mode, with two apps) on a port of
// its own, for Bots: a kit reaches it with BRIDGE_SLACK_URL: url. ask(o): someone writes;
// edit/remove/pin(o): a message changed, deleted or pinned; scopes(o): what an app's token has;
// drop/away/back/refresh: what a network, a sleeping computer and Slack itself do to its connection;
// limit(o)/fail(o): Slack's 429s and errors; state(): connections, what was posted and the
// reactions on now; calls(): each Web API call ({ method, params, app }).
export async function startSlack(name) {
  const port = await freePort()
  const log = path.join(OUT, 'kits', `${name}-slack-${port}.log`)
  fs.mkdirSync(path.dirname(log), { recursive: true })
  fs.rmSync(log, { force: true })
  const p = spawn(process.execPath, [path.join(TEST, 'stand-ins', 'slack.mjs'), String(port), log], { stdio: 'ignore' })
  const url = `http://127.0.0.1:${port}`
  if (!await until(async () => (await fetch(`${url}/_test/state`)).ok, 15000, 150)) throw new Error('the stand-in Slack didn\'t start')
  const ctl = (what, body) => fetch(`${url}/_test/${what}`, { method: what === 'state' ? 'GET' : 'POST', ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) }).then((r) => r.json())
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
  return {
    url, port, calls,
    ask: (o) => ctl('ask', o), edit: (o) => ctl('edit', o), remove: (o) => ctl('delete', o), pin: (o) => ctl('pin', o), scopes: (o) => ctl('scopes', o), name: (o) => ctl('name', o), channel: (o) => ctl('channel', o),
    drop: () => ctl('drop'), away: () => ctl('away'), back: () => ctl('back'), refresh: () => ctl('refresh'),
    limit: (o) => ctl('limit', o), fail: (o) => ctl('fail', o), state: () => ctl('state'), deaf: (o) => ctl('deaf', o || {}), linkoff: (o) => ctl('linkoff', o || {}),
    // Interactivity, /<name>, the shortcut, the Home tab and Slack's Stop button (stand-ins/slack.mjs
    // says each). (stop() ends the stand-in itself.)
    click: (o) => ctl('click', o), submit: (o) => ctl('submit', o), slash: (o) => ctl('slash', o), shortcut: (o) => ctl('shortcut', o),
    home: (o) => ctl('home', o), stopButton: (o) => ctl('stop', o),
    stop: () => stopTree(p),
  }
}

// Markets and News' sources (stand-ins/feeds.mjs: Yahoo Finance at both its addresses, the rates
// agencies, Hacker News and RSS feeds) on a port of its own: reached with BRIDGE_FEEDS_URL: url.
// host(name, mode, o): how one host answers (ok, slow { ms }, hang, down, 429 { retryAfter }, 500;
// '*' for all); bump(): prices move; reset(): every host ok, no requests counted; state(): the
// requests it had ({ counts: { 'host path': n }, requests }).
export async function startFeeds() {
  const port = await freePort()
  const p = spawn(process.execPath, [path.join(TEST, 'stand-ins', 'feeds.mjs'), String(port)], { stdio: 'ignore' })
  const url = `http://127.0.0.1:${port}`
  if (!await until(async () => (await fetch(`${url}/_test/state`)).ok, 15000, 150)) throw new Error('the stand-in feeds didn\'t start')
  const ctl = (what, body) => fetch(`${url}/_test/${what}`, { method: what === 'state' ? 'GET' : 'POST', ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) }).then((r) => r.json())
  return { url, port, host: (host, mode, o = {}) => ctl('host', { host, mode, ...o }), bump: () => ctl('bump', {}), reset: () => ctl('reset', {}), state: () => ctl('state'), stop: () => stopTree(p) }
}

// A Granola (stand-ins/granola.mjs: its MCP server and its sign-in) on a port of its own, never the
// real one: reached with BRIDGE_GRANOLA_MCP: mcp. setup(o), expire(), revoke(), limit(o), gone(o):
// what it has and does (the stand-in says each); state(): its clients, tokens and the tools called;
// calls(): each request, from its log.
export async function startGranola(name) {
  const port = await freePort()
  const log = path.join(OUT, 'kits', `${name}-granola-${port}.log`)
  fs.mkdirSync(path.dirname(log), { recursive: true })
  fs.rmSync(log, { force: true })
  const p = spawn(process.execPath, [path.join(TEST, 'stand-ins', 'granola.mjs'), String(port), log], { stdio: 'ignore' })
  const url = `http://127.0.0.1:${port}`
  if (!await until(async () => (await fetch(`${url}/_test/state`)).ok, 15000, 150)) throw new Error('the stand-in Granola didn\'t start')
  const ctl = (what, body) => fetch(`${url}/_test/${what}`, { method: what === 'state' ? 'GET' : 'POST', ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) }).then((r) => r.json())
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
  return { url, port, mcp: `${url}/mcp`, calls, setup: (o) => ctl('setup', o), expire: () => ctl('expire', {}), revoke: () => ctl('revoke', {}), limit: (o) => ctl('limit', o), gone: (o) => ctl('gone', o), state: () => ctl('state'), stop: () => stopTree(p) }
}

// A Discord (stand-ins/discord.mjs: its REST API and Gateway, with two bots and two servers) on a
// port of its own: reached with BRIDGE_DISCORD_URL: url. say(o): someone writes; edit/remove/pin;
// drop/away/back/reconnect/invalid/expire/close: what networks, sleeping computers and Discord do
// to a connection; intents(o): the Developer Portal's switches; limit(o)/fail(o): 429s and errors;
// state(): connections, identifies and resumes, what was posted, reactions; calls(): each REST call.
export async function startDiscord(name) {
  const port = await freePort()
  const log = path.join(OUT, 'kits', `${name}-discord-${port}.log`)
  fs.mkdirSync(path.dirname(log), { recursive: true })
  fs.rmSync(log, { force: true })
  const p = spawn(process.execPath, [path.join(TEST, 'stand-ins', 'discord.mjs'), String(port), log], { stdio: 'ignore' })
  const url = `http://127.0.0.1:${port}`
  if (!await until(async () => (await fetch(`${url}/_test/state`)).ok, 15000, 150)) throw new Error('the stand-in Discord didn\'t start')
  const ctl = (what, body) => fetch(`${url}/_test/${what}`, { method: what === 'state' ? 'GET' : 'POST', ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) }).then((r) => r.json())
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
  return {
    url, port, calls, log,
    say: (o) => ctl('say', o), edit: (o) => ctl('edit', o), remove: (o) => ctl('delete', o), pin: (o) => ctl('pin', o),
    drop: () => ctl('drop'), away: () => ctl('away'), back: () => ctl('back'), reconnect: () => ctl('reconnect'), invalid: (o) => ctl('invalid', o), expire: () => ctl('expire'), close: (o) => ctl('close', o),
    intents: (o) => ctl('intents', o), limit: (o) => ctl('limit', o), fail: (o) => ctl('fail', o), noThreads: (o) => ctl('nothreads', o), heartbeat: (o) => ctl('heartbeat', o), state: () => ctl('state'),
    stop: () => stopTree(p),
  }
}

// Microsoft Teams (stand-ins/teams.mjs: the Bot Framework's keys and token signing, Microsoft
// Entra ID's token endpoint and the Bot Connector) on a port of its own: reached with
// BRIDGE_TEAMS_URL: url. endpoint(url): where the bot listens; say(o): someone writes, the activity
// signed (or wrong in a way asked); raw(o), edit/remove, install, rotate (a new signing key);
// limit(o)/fail(o); state(): what was posted and updated, typing, tokens issued, keys read.
export async function startTeams(name) {
  const port = await freePort()
  const log = path.join(OUT, 'kits', `${name}-teams-${port}.log`)
  fs.mkdirSync(path.dirname(log), { recursive: true })
  fs.rmSync(log, { force: true })
  const p = spawn(process.execPath, [path.join(TEST, 'stand-ins', 'teams.mjs'), String(port), log], { stdio: 'ignore' })
  const url = `http://127.0.0.1:${port}`
  if (!await until(async () => (await fetch(`${url}/_test/state`)).ok, 15000, 150)) throw new Error('the stand-in Teams didn\'t start')
  const ctl = (what, body) => fetch(`${url}/_test/${what}`, { method: what === 'state' ? 'GET' : 'POST', ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) }).then((r) => r.json())
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
  return {
    url, port, calls, log,
    app: { appId: '00000000-0000-4000-8000-00000000a001', password: 'teams-secret-1', tenantId: '11111111-1111-4111-8111-111111111111' },
    endpoint: (u) => ctl('endpoint', { url: u }), say: (o) => ctl('say', o), raw: (o) => ctl('raw', o), edit: (o) => ctl('edit', o), remove: (o) => ctl('delete', o),
    install: (o) => ctl('install', o || {}), rotate: () => ctl('rotate'), limit: (o) => ctl('limit', o), fail: (o) => ctl('fail', o), state: () => ctl('state'),
    stop: () => stopTree(p),
  }
}

// The stand-in model provider (stand-ins/model.mjs) on a port of its own, with its log.
export async function startModel(name) {
  const port = await freePort()
  const log = path.join(OUT, 'kits', `${name}-model-${port}.log`)
  fs.mkdirSync(path.dirname(log), { recursive: true })
  fs.rmSync(log, { force: true })
  const p = spawn(process.execPath, [path.join(TEST, 'stand-ins', 'model.mjs'), String(port), log], { stdio: 'ignore' })
  const url = `http://127.0.0.1:${port}`
  if (!await until(async () => (await fetch(`${url}/v1/models`)).ok, 15000, 200)) throw new Error('the stand-in model didn\'t start')
  // What was asked of it: the user's words in each chat request, oldest first (a picture sent
  // with them reads as [image]). requests(): each request as it came ({ model, messages, format },
  // and path: '/api/chat' for one to Ollama's own API).
  const requests = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '').split('\n').filter(Boolean)
    .map((l) => { try { return JSON.parse(l) } catch { return null } }).filter((x) => x?.messages)
  const words = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => p.text ?? (p.image_url ? '[image]' : '')).join('\n') : '')
  const asked = (re) => requests().map((x) => x.messages.filter((m) => m.role === 'user').map((m) => `${words(m.content)}${m.images?.length ? '\n[image]' : ''}`).join('\n')).filter((t) => !re || re.test(t))
  // What it was sent to transcribe: { stt: n, bytes, prompt } each, oldest first.
  const heard = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '').split('\n').filter(Boolean)
    .map((l) => { try { return JSON.parse(l) } catch { return null } }).filter((x) => x?.stt)
  return { port, url, asked, requests, heard, stop: () => stopTree(p) }
}

// A stand-in Ollama or LM Studio (stand-ins/local-model.mjs) on a port of its own, serving the models
// listed ([{ name, context, loaded, thinks, params }]). set(list): other models from now on. sent():
// each chat request it had, oldest first, as its log has it ({ path, model, num_ctx, think, format,
// response_format, truncate, tokens, cut, thought, user, ... }).
export async function startLocalModel(name, kind, list) {
  const port = await freePort()
  const base = path.join(OUT, 'kits', `${name}-${kind}-${port}`)
  fs.mkdirSync(path.dirname(base), { recursive: true })
  fs.rmSync(`${base}.log`, { force: true })
  const set = (l) => fs.writeFileSync(`${base}.json`, JSON.stringify(l))
  set(list)
  const p = spawn(process.execPath, [path.join(TEST, 'stand-ins', 'local-model.mjs'), String(port), `${base}.log`, kind, `${base}.json`], { stdio: 'ignore' })
  const url = `http://127.0.0.1:${port}`
  if (!await until(async () => (await fetch(`${url}${kind === 'lmstudio' ? '/v1/models' : '/api/tags'}`)).ok, 15000, 200)) throw new Error(`the stand-in ${kind} didn't start`)
  const sent = () => (fs.existsSync(`${base}.log`) ? fs.readFileSync(`${base}.log`, 'utf8') : '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
  return { port, url, set, sent, stop: () => stopTree(p) }
}

// A press on an answer that waits for you (the inbox, the one card): on the screen first, and still for
// a moment, as its buttons take no click just after they've moved (src/components/AllOf.jsx useStill).
export async function press(btn, o = {}) {
  await btn.scrollIntoViewIfNeeded(o)
  let at = null, since = Date.now()
  for (const by = Date.now() + 15000; Date.now() < by && Date.now() - since < 600;) {
    const b = await btn.boundingBox().catch(() => null), now = JSON.stringify(b && [Math.round(b.x), Math.round(b.y)])
    if (now !== at) { at = now; since = Date.now() }
    await sleep(40)
  }
  await btn.click(o)
}

// The browser (Playwright's Chromium unless BRIDGE_TEST_BROWSER says webkit), with a fake mic.
// args: more of Chromium's own switches.
export async function browser({ args = [] } = {}) {
  const pw = await import('playwright-core')
  const which = process.env.BRIDGE_TEST_BROWSER === 'webkit' ? 'webkit' : 'chromium'
  const b = await pw[which].launch(which === 'chromium' ? { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...args] } : {})
  // Each context it opens is let in to every kit (above), and its pages note what they listen for
  // (listening, below).
  const open = b.newContext.bind(b)
  b.newContext = async (...a) => {
    const ctx = await open(...a)
    contexts.add(ctx)
    ctx.on('close', () => contexts.delete(ctx))
    watchStuck(ctx, OUT)
    await letIn(ctx)
    await ctx.addInitScript(() => {
      const heard = (window.__listening = new Set())
      const add = window.addEventListener
      window.addEventListener = function (type, ...rest) { heard.add(type); return add.call(this, type, ...rest) }
    })
    return ctx
  }
  return { b, which }
}
// Once the page (or frame) listens for one of the app's window events (bridge-open-settings,
// bridge-open-agent...). The app adds its listeners just after it first shows (its sidebar, its tab
// bar), and keeps one sent before then until they're on (src/windowEvents.js; app-ui and menu-bar
// send with no wait), so this is only belt and braces now, and costs nothing once it listens. A page
// whose context didn't come from browser() isn't waited for.
export async function listening(p, type, ms = 15000) {
  await p.waitForFunction((t) => !window.__listening || window.__listening.has(t), type, { timeout: ms, polling: 100 }).catch(() => {})
}
// Once the page has the other screens' code, which it fetches a second after its first data (App.jsx,
// src/lazy.jsx preloadViews): before a test stops the server under it. WebKit reports each of its
// downloads cut off then as a page error, though the app only asks for them again.
export async function screensLoaded(p, ms = 20000) {
  let was = -1
  return until(async () => {
    const [n, all] = await p.evaluate(() => { const l = performance.getEntriesByType('resource').map((r) => r.name).filter((x) => /\/assets\//.test(x)); return [l.length, l.some((x) => /\/assets\/Tour-[^/]*\.js/.test(x))] })
    const still = all && n === was
    was = n
    return still
  }, ms, 700)
}
// An open agent's view (chat, terminal, files, changes, preview, tasks) picked as the app's own links
// pick it (cc-set-view, Console.jsx), sent again until its console shows it. Its console listens a
// moment after it first shows (its message box), and one sent between the two is lost, so a test
// that sent it once as the box appeared sometimes went on with the wrong view (agent-parity's own
// agent, in WebKit). path: a file to open in Files, then also until the viewer shows it. pg: a page
// or a frame. Truthy once it shows.
const VIEW_TABS = { chat: 'Chat', tasks: 'Tasks', terminal: 'Terminal', files: 'Files', changes: 'Changes', preview: 'Preview' }
export function showView(pg, paneId, view, { path: at = null, ms = 15000 } = {}) {
  const file = at && !at.endsWith('/') ? at.split('/').pop() : null
  return until(() => pg.evaluate(({ paneId, view, at, label, file }) => {
    const pane = document.querySelector(`textarea[data-composer="${CSS.escape(paneId)}"]`)?.closest('section.console')
    // (On a computer Files, Changes and Preview are drawn over the chat or beside it: Beside.jsx.)
    const on = pane?.querySelector('[role="tab"][aria-selected="true"]')?.textContent.trim() === label || !!pane?.querySelector(`aside.beside[data-view="${view}"]`)
    const there = !file || [...(pane?.querySelectorAll('.viewer .crumbs b, .viewer .crumb b') || [])].some((b) => b.textContent.includes(file))
    if (on && there) return true
    window.dispatchEvent(new CustomEvent('cc-set-view', { detail: { paneId, view, ...(at ? { path: at } : {}) } }))
    return false
  }, { paneId, view, at, label: VIEW_TABS[view], file }), ms, 250)
}
// A ResizeObserver that couldn't hand over every change in one frame is reported as a page error
// (by WebKit, now and then). It's the browser's notice, not a fault in the page.
export const browserNotice = (message) => message === 'ResizeObserver loop completed with undelivered notifications.'
// A page with Bridge AI's tour done and a look picked: { mode, theme }; phone: a phone's screen and
// touch. store: more of the page's saved state, there before it opens (a reload to change it would
// cut off its requests, which WebKit reports as page errors). before(ctx): routes of the test's own,
// in place before it opens (WebKit doesn't apply ones added after). Calls that would reach the
// internet (news, markets, weather, mail) are turned away. Terminals are drawn as page elements
// (cc-term-dom), so a test can read their rows as text; store { 'cc-term-dom': false } for the GPU.
// waitUntil: how far the page has got when it's handed back ('load' unless said: a test that holds
// one of the app's files back says 'domcontentloaded', as the app may fetch it before 'load').
// scale: the screen's device pixel ratio (2, a Retina screen's; a phone's is 2 already).
// window: a kit's windowSecret, for the page to be the app's own window (asWindow), as what only a
// person may do asks.
export async function page(b, url, { mode = 'light', theme = 'sky', width = 1440, height = 900, phone = false, mic = true, store = {}, before, locale, waitUntil = 'load', scale, window: winSecret = null } = {}) {
  const ctx = await b.newContext({ viewport: phone ? { width: 390, height: 844 } : { width, height }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}), ...(scale ? { deviceScaleFactor: scale } : {}), colorScheme: mode, ...(locale ? { locale } : {}), ...(mic && b.browserType().name() === 'chromium' ? { permissions: ['microphone'] } : {}) })
  await ctx.addInitScript(({ look, more }) => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); localStorage.setItem('cc-appearance', JSON.stringify({ ...look, text: 'm' })); for (const [k, v] of Object.entries(more)) localStorage.setItem(k, JSON.stringify(v)) } catch { /* no storage */ } }, { look: { mode, theme }, more: { 'cc-term-dom': true, ...store } })
  // Playwright's own WebKit build freezes the whole page on pushManager.getSubscription() (Settings ›
  // Devices asks it, for "Notifications on this device"), so there it answers "not
  // subscribed" itself. Real Safari isn't covered by this.
  if (b.browserType().name() === 'webkit') await ctx.addInitScript(() => { if (window.PushManager) PushManager.prototype.getSubscription = async () => null })
  await ctx.route(/\/api\/(mail|brief|market|macro|news|mortgage|weather)(\/|\?|$)/, (r) => r.abort())
  if (winSecret) await asWindow(ctx, winSecret)
  if (before) await before(ctx)
  const p = await ctx.newPage()
  const errors = []
  p.on('pageerror', (e) => { if (!browserNotice(e.message)) errors.push(e.message) })
  // A page whose process crashed is closed, and every call on it fails as "Target page, context or
  // browser has been closed" (dictation-cleanup in WebKit, once in CI): the log says so, and where.
  p.on('crash', () => console.log(`the page crashed (${b.browserType().name()}): ${p.url()}`))
  try {
    await p.goto(url, { waitUntil })
  } catch (e) {
    // Windows' "no buffer space" for a connection (scroll-ui, once on CI, 19 Nov): what the
    // computer's TCP connections were then, by state, and the ports it hands out, for the log.
    if (IS_WIN && /ERR_NO_BUFFER_SPACE|ERR_ADDRESS_(IN_USE|UNREACHABLE)/.test(e.message)) console.log(`TCP connections as it failed: ${socketsNow()}`)
    throw e
  }
  return { ctx, p, errors }
}
// Needs You, from the top bar once something does: its chip on a computer; on a phone, the card under
// Bridge AI's icon (src/card/PhoneButton.jsx), by its heading.
export async function openNeeds(p, { timeout = 20000 } = {}) {
  await p.locator('.top-right .needs-chip, .topbar .card-btn:has(.card-btn-n)').first().click({ timeout })
  if (await p.locator('.card-btn').count()) await p.locator('.gcard .gc-head', { hasText: 'Needs You' }).click({ timeout })
}
// The first run (Onboarding.jsx, one page since 3.31): waits until it knows what's on this computer,
// then presses its one button and waits for it to go. close: its X instead (nothing imported).
export async function pastSetup(p, { close = false, timeout = 20000 } = {}) {
  await p.waitForSelector('.wiz', { timeout })
  if (close) await p.click('.wiz-x')
  else {
    await p.waitForSelector('.wiz-foot .btn.primary:not([disabled])', { timeout })
    await p.click('.wiz-foot .btn.primary')
  }
  await p.waitForSelector('.wiz', { state: 'detached', timeout })
}
// Windows: this computer's TCP connections by state, and the range of ports it hands out.
function socketsNow() {
  const by = {}
  for (const l of String(spawnSync('netstat', ['-an', '-p', 'tcp'], { encoding: 'utf8', windowsHide: true, timeout: 20000 }).stdout || '').split(/\r?\n/)) { const st = l.trim().split(/\s+/)[3]; if (/^[A-Z_]+$/.test(st || '')) by[st] = (by[st] || 0) + 1 }
  const range = String(spawnSync('netsh', ['int', 'ipv4', 'show', 'dynamicport', 'tcp'], { encoding: 'utf8', windowsHide: true, timeout: 20000 }).stdout || '').replace(/\s+/g, ' ').trim()
  return `${JSON.stringify(by)}; ${range}`
}
// A page's errors besides what WebKit reports for requests it couldn't make (offline, a reload, the
// server starting again): each call to the API ("… due to access control checks"), and each of the
// app's own files it was fetching ahead, as "Load failed" and then the file (the app fetches those
// again once it's back: src/lazy.jsx). One whose answer had begun is "Load failed" and then
// "Cannot load .": what was cut off has no address of its own to name.
const CUT_MIDWAY = /^Cannot load \.(?: @ |$)/
const OWN_FILE = /\/assets\/[\w.-]+\.(js|css)\.$/
export const withoutCutOff = (errors) => errors.filter((e, i) => !/\/api\/\S+ due to access control checks/.test(e) && !OWN_FILE.test(e) && !(e === 'TypeError: Load failed' && (OWN_FILE.test(errors[i + 1] || '') || CUT_MIDWAY.test(errors[i + 1] || ''))) && !(CUT_MIDWAY.test(e) && errors[i - 1] === 'TypeError: Load failed'))
// A phone page's errors besides what its link dropping reports (a computer moving to another relay,
// going offline, the page reconnecting). The relay page's service worker answers the app's requests
// through the link (relay/web/sw.js); what was on its way then fails with the page's own words for
// it, which WebKit reports as page errors ("FetchEvent.respondWith received an error: Error:
// Connection lost", read as "Error: Connection lost"), and for a file the app was loading (a
// picture, a stylesheet, a script) whose answer had begun, WebKit adds "Cannot load ." after it: the
// answer cut off has no address of its own to name. Each "Cannot load ." goes only with a link drop
// of its own before it; one without stays, as does everything else (and withoutCutOff's).
const LINK_DROP = /^Error: (Your computer (is offline|isn't answering|isn't connected to the relay)|Reconnecting to your computer|Connection lost)/
export const withoutLinkDrop = (errors) => {
  let dropped = 0
  return withoutCutOff(errors).filter((e) => {
    if (LINK_DROP.test(e)) { dropped++; return false }
    if (/^Cannot load \.(?: @ |$)/.test(e) && dropped > 0) { dropped--; return false }
    return true
  })
}
// A reload of a page from page(), for a test that counts every page error: what WebKit reports for
// the requests the reload cut off (as withoutCutOff) is left out, only what it reported while it
// reloaded. Anything else then, and everything before and after, stays in errors.
export async function reload(p, errors, options) {
  const from = errors.length
  try { return await p.reload(options) } finally { errors.splice(from, Infinity, ...withoutCutOff(errors.slice(from))) }
}
// No service worker, as in the desktop app: WebKit's test build doesn't route what a page fetches
// through one, so a test that stands in for an API with ctx.route needs this (in its before).
// Answers a request with the real answer, changed by `change`. A page can close while the real
// answer is on its way (as a test ends), and then there's nothing left to answer; anything else that
// goes wrong lets the real answer through unchanged, for the test's own checks to see. `orElse` stands
// in for a real answer that isn't JSON. The real answer is asked for again once when it fails, and a
// real answer let through says so in the suite's log: otherwise a test waiting for what its change
// shows says only that it never came.
export const changeAnswer = (ctx, url, change, { orElse } = {}) => ctx.route(url, async (r) => {
  try {
    const res = await r.fetch().catch(() => r.fetch())
    const real = await res.json().catch((e) => { if (orElse === undefined) throw e; return orElse })
    await r.fulfill({ json: await change(real) })
  } catch (e) {
    if (!/closed|disposed/i.test(e?.message || '')) console.log(`changeAnswer: ${r.request().url()} let through unchanged: ${String(e?.message || e).split('\n')[0]}`)
    await r.continue().catch(() => {})
  }
})
export const noServiceWorker = (ctx) => ctx.addInitScript(() => { try { delete Navigator.prototype.serviceWorker } catch { /* none */ } })
// What's drawn red (a meeting recording's own colour) in what's shown of sel: "<class>: <property>".
export const redIn = (p, sel) => p.evaluate((sel) => {
  const cx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
  const red = (v) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = v; cx.fillRect(0, 0, 1, 1); const [r, g, b, a] = cx.getImageData(0, 0, 1, 1).data; return a > 60 && r > 120 && r > g * 1.5 && r > b * 1.5 }
  return [...document.querySelectorAll(`${sel}, ${sel} *`)].filter((e) => e.getClientRects().length).flatMap((e) => { const c = getComputedStyle(e); return ['color', 'backgroundColor', 'borderTopColor'].filter((k) => (k !== 'borderTopColor' || parseFloat(c.borderTopWidth) > 0) && red(c[k])).map((k) => `${e.getAttribute('class') || e.tagName}: ${k}`) })
}, sel)

// ---------- The desktop app's own window (server/appkeys.js, windowkey.js) ----------
// What the app hands the server it starts on fd 3 (its window secret, the signatures' key, this
// start's secret, what it last heard of the signatures' list), given to a kit's server by a file of
// the test's own instead (BRIDGE_TEST_WINDOW_FILE, read again at each start: the tests only). In a
// kit's env(): const keys = appKeysFor(bin); return { BRIDGE_TEST_WINDOW_FILE: keys.file }.
// keys.write(more): the file again, changed (another start's secret, a state, none of it).
// testHeader (on unless more says not): its browser pages may send "test.<secret>" (asWindow below).
export function appKeysFor(bin, more = {}) {
  const keys = { window: crypto.randomBytes(32).toString('base64url'), key: crypto.randomBytes(32).toString('base64'), launch: crypto.randomBytes(32).toString('base64url'), testHeader: true, ...more }
  const file = path.join(bin, 'app-keys.json')
  const write = (o = keys) => fs.writeFileSync(file, typeof o === 'string' ? o : JSON.stringify(o))
  write()
  return { ...keys, file, write }
}
// The MAC a window's request carries, made as the app makes it (desktop/windowauth.js).
const windowAuth = createRequire(import.meta.url)('../../desktop/windowauth.js')
// body: what the request sends (a string or bytes), in the MAC as its SHA-256.
export const windowHeader = (secret, method, url, body = null) => windowAuth.windowHeader(secret, method, url, { body: body == null ? '' : crypto.createHash('sha256').update(body).digest('hex') })
// A page as the app's own window. The app adds a MAC to each of its windows' requests outside the
// page (desktop/main.js); a test's page can't do that once the app's service worker has it (WebKit
// shows a test no request it handles), so it sends "test.<secret>", which the server takes in the
// tests only, for a kit whose keys say so (appKeysFor's testHeader). The MAC itself is checked with
// windowFetch and windowHeader (sign-security, studio-pdf).
export const asWindow = (ctx, secret) => ctx.setExtraHTTPHeaders({ 'x-bridge-window': `test.${secret}` })
// A person at the app's own window, as only they may keep, edit or drop memory (projmemory.js
// personAt): the window's cookie and its MAC on the request, no key. kit: one started with window: true.
// cookieOnly: the cookie alone, as any program that can read the key can make it (refused for those).
// code: what a code from its terminal gave (POST /api/terminal-code), where there's no app.
// testHeader: "test.<secret>" (asWindow's) instead of a MAC, for a server on a clock of its own
// (testClock), whose minute a MAC's time wouldn't be in.
// (path, body, method) -> the JSON back; a refusal throws with the server's words, status and code.
export const asPerson = (kit, { cookieOnly = false, testHeader = false, code = null } = {}) => async (p, body, method) => {
  const url = `${kit.url}/api${p}`
  const m = method || (body ? 'POST' : 'GET')
  const text = body ? JSON.stringify(body) : undefined
  const c = kit.cookie
  const headers = { 'content-type': 'application/json', cookie: `${c.name}=${c.value}`, ...(code ? { 'x-bridge-code': code } : {}), ...(cookieOnly ? {} : { 'x-bridge-window': testHeader ? `test.${kit.windowSecret}` : windowHeader(kit.windowSecret, m, url, text ?? null) }) }
  const r = await rawFetch(url, { method: m, headers, body: text })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status, code: j.code, j })
  return j
}
// fetch as the app's window: (url, init) with the key (the harness's fetch) and the window's MAC.
export const windowFetch = (secret) => (url, init = {}) => fetch(url, { ...init, headers: { ...(init.headers || {}), 'x-bridge-window': windowHeader(secret, init.method || 'GET', url, init.body ?? null) } })
// The phone page (relay/web) on its way to Bridge AI, for a test to say how far it got when Bridge AI
// didn't open in it: phoneNotes(ctx) before the page opens notes, from its start (ms), when its
// service worker took it over, each request the worker handed it to send to the computer (Bridge
// AI's own page first), each address its frame was given (by src) and each load there; phoneSaw(page) adds
// what's there now: the worker's state (registered: whether the browser has its registration at
// all), the frame's address, which screen the page shows, and from the relay stand-in, which of the
// page's own files were asked for, how long ago and how they were answered (asked: whether the
// worker's script, /sw.js, and the one it imports, /link-sw.js, ever were).
export const phoneNotes = (ctx) => ctx.addInitScript(() => {
  if (window !== window.top || !navigator.serviceWorker) return
  const notes = window.__phoneNotes = []
  const note = (what) => { if (notes.length < 30) notes.push(`${Math.round(performance.now())} ${what}`) }
  let files = 0
  navigator.serviceWorker.addEventListener('controllerchange', () => note('worker took over'))
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type !== 'fetch') return
    if (!String(e.data.u).startsWith('/assets/')) note(`worker asks ${e.data.m} ${e.data.u}`)
    else if (++files === 1) note('worker asks for the app\'s files')
  })
  const frame = () => {
    const f = document.getElementById('app')
    if (!f) return setTimeout(frame, 20)
    new MutationObserver(() => note(`frame given ${f.getAttribute('src')}`)).observe(f, { attributes: true, attributeFilter: ['src'] })
    f.addEventListener('load', () => { let at = '?'; try { at = f.contentWindow.location.href } catch { /* another site */ } note(`frame loaded ${at}`) })
  }
  frame()
})
export async function phoneSaw(p) {
  const saw = await p.evaluate(async () => {
    const r = await navigator.serviceWorker?.getRegistration().catch(() => null)
    const shown = ['pair', 'wait', 'home', 'away', 'bar'].filter((id) => document.getElementById(id) && !document.getElementById(id).hidden).map((id) => `${id}: ${document.getElementById(id).innerText.trim().slice(0, 80)}`)
    const f = document.getElementById('app')
    let at = null
    try { at = f?.contentWindow?.location.href ?? null } catch { at = f?.getAttribute('src') ?? null }
    return { worker: { registered: !!r, controls: !!navigator.serviceWorker?.controller, active: r?.active?.state || null, installing: r?.installing?.state || null, waiting: r?.waiting?.state || null }, frame: at, shown, notes: window.__phoneNotes || null }
  }).catch((e) => e.message)
  // (Asked here, not by the page, whose worker would take the request to the computer.)
  const asked = await fetch(new URL('/_test/state', p.url())).then((x) => x.json()).then((j) => (j.asked || []).slice(-8).map((a) => `${a.p} ${Date.now() - a.at} ms ago: ${a.status ?? 'unanswered'}${a.ms != null ? ` in ${a.ms} ms` : ''}`), () => null)
  if (typeof saw === 'string') return { saw, asked }
  const { notes, ...rest } = saw
  return { ...rest, asked, notes }
}
// The time a test runs at: now, or what BRIDGE_TEST_CLOCK names, a time today ("21:30") or a weekday
// and a time ("Sat 00:30": that weekday nearest today), so a test can be tried at any hour on any day; or
// a day itself ("2026-12-16 15:40"), for one whose month must be the same whenever it's run.
// The clock flows on from there as the real one does.
// - Date: the test's own (a module's `const Date = clock.Date`). Not this process's global one:
//   Playwright drives the browser from this process and times its clock by the real one.
// - env: for a kit's server, which then runs from it (stand-ins/clock.mjs).
// - install(ctx): a browser's pages from it (Playwright's clock).
// - here() and real(): the global one shifted for a while, for the server's own modules tried in
//   the test without a server, and back before a browser opens.
const RealDate = Date
export function testClock(spec = process.env.BRIDGE_TEST_CLOCK || '') {
  const m = /^(?:(sun|mon|tue|wed|thu|fri|sat)[a-z]*\s+|(?:\d{4}-\d\d-\d\d) )?(\d\d?):(\d\d)$/i.exec(String(spec).trim())
  if (!m) return { on: false, offset: 0, Date: RealDate, env: {}, install: async () => {}, here: () => {}, real: () => {} }
  const at = /^\d{4}-/.test(String(spec).trim()) ? new RealDate(`${String(spec).trim().slice(0, 10)}T12:00`) : new RealDate()
  at.setHours(+m[2], +m[3], 0, 0)
  if (m[1]) {
    let d = (['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(m[1].toLowerCase()) - at.getDay() + 7) % 7
    if (d > 3) d -= 7
    at.setDate(at.getDate() + d)
  }
  const offset = at - RealDate.now()
  const Shifted = shiftedDate(offset, RealDate)
  return {
    on: true, offset, at, Date: Shifted,
    env: { NODE_OPTIONS: `--import=${pathToFileURL(path.join(TEST, 'stand-ins', 'clock.mjs')).href}`, BRIDGE_TEST_CLOCK_OFFSET: String(offset) },
    // (With this process's own Date put back meanwhile: Playwright notes by it when it was installed, and
    // a page counts on from there.)
    install: async (ctx) => {
      const is = globalThis.Date
      globalThis.Date = RealDate
      try { await ctx.clock.install({ time: RealDate.now() + offset }) } finally { globalThis.Date = is }
    },
    here: () => { globalThis.Date = Shifted },
    real: () => { globalThis.Date = RealDate },
  }
}
export const shot = (p, name, o = {}) => { fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true }); return p.screenshot({ path: path.join(OUT, 'shots', `${name}.png`), ...o }) }
// A place on a phone (src/components/PhoneTabs.jsx), by its id: its tab, or More's sheet and the place
// there (Tools, Studio, Devices, Bots, Usage, Settings). again: tapped twice, as a place tapped while
// it's showing goes to its top. p: a page or a frame.
export async function tapPlace(p, id, { again = false, timeout = 20000 } = {}) {
  await p.locator('.tabbar [role="tab"]').first().waitFor({ timeout })
  const tab = p.locator(`.tabbar [role="tab"][data-tab="${id}"]`)
  for (let i = 0; i < (again ? 2 : 1); i++) {
    // (More's sheet some step left open is closed first: it's over the tabs.)
    if (await p.locator('.more-back').count()) { await p.locator('.more-sheet .more-item').first().press('Escape').catch(() => {}); await p.locator('.more-back').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {}) }
    if (await tab.count()) { await tab.click({ timeout }); continue }
    await p.locator('.tabbar [role="tab"][data-tab="more"]').click({ timeout })
    await p.locator(`.more-sheet .more-item[data-more="${id}"]`).click({ timeout })
  }
}
// A phone's place with no tab of its own nor a place in More, as it's asked for: Needs You from a
// notification, Help from a link, the agent map and Today's Ideas from a link, History by its keys,
// Terminals from Search.
export async function reachPlace(p, id) {
  const send = (type, detail) => p.evaluate(([type, detail]) => window.dispatchEvent(new CustomEvent(type, { detail })), [type, detail])
  if (id === 'needs') return send('bridge-needs-you', {})
  if (id === 'help') return send('bridge-open-manual', {})
  if (id === 'map') return send('bridge-open-agent', { paneId: 'view:map' })
  if (id === 'today') return send('bridge-open-card', { id: 'bulb' })
  if (id === 'history') return p.keyboard.press('ControlOrMeta+Shift+KeyF')
  if (id === 'terminals') {
    await p.locator('.search-btn').click()
    await p.locator('.palette input').fill('Terminals')
    return p.locator('.pal-item[data-id="a:terminals"]').click()
  }
  return tapPlace(p, id)
}
// A button of a Studio editor's toolbar by its name (bar: a locator of the toolbar), on its one row
// or under More (⋯) where the row hasn't room for it, which is opened for it.
export async function inBar(bar, name) {
  const b = bar.locator(`button[aria-label="${name}"]`).first()
  if (await b.isVisible().catch(() => false)) return b
  const more = bar.locator('.sd-more-btn').first()
  if ((await more.count()) && (await more.getAttribute('aria-expanded')) !== 'true') await more.click()
  return b
}
// What's wrong on a phone's screen, within the first of scopes (CSS selectors) that's there: the
// page wider than the screen; something past its edge, scrolling sideways or cut off (…); a button,
// link, tick or field smaller than a whole 40 px target, or covered by something else; a field under
// 16 px (iOS zooms into it). Only what's on the screen counts: each thing's box, clipped by every box
// it's in that clips, and by a bar stuck at the top of its scroller. {} when there's nothing.
export const phoneFaults = (p, ...scopes) => p.evaluate((scopes) => {
  const W = innerWidth, H = innerHeight
  const out = { wider: document.documentElement.scrollWidth - W, past: [], sideways: [], cut: [], small: [], covered: [], zooms: [] }
  // The bars (position: sticky) stuck at the top of a scroller, once for each.
  const stuck = new Map()
  const stuckIn = (x, q) => {
    if (!stuck.has(x)) stuck.set(x, [...x.querySelectorAll('*')].filter((st) => getComputedStyle(st).position === 'sticky').map((st) => [st, st.getBoundingClientRect()]).filter(([, b]) => b.height && b.top <= q.top + 1 && b.bottom > q.top))
    return stuck.get(x)
  }
  const shown = (e) => {
    const r = e.getBoundingClientRect()
    // (In a folded section: hidden, but for its own summary; a summary of one inside another folded
    // one is hidden too, though the browser may still give it a box where it was.)
    const sum = e.closest('summary')
    if (r.width < 1 || r.height < 1 || (sum ? sum.parentElement?.parentElement?.closest('details:not([open])') : e.closest('details:not([open])'))) return null
    const c = getComputedStyle(e)
    if (c.visibility !== 'visible' || +c.opacity === 0) return null
    let { left, top, right, bottom } = r
    for (let x = e.parentElement; x && x !== document.documentElement; x = x.parentElement) {
      const cx = getComputedStyle(x)
      if (+cx.opacity === 0) return null
      if (cx.overflowX !== 'visible' || cx.overflowY !== 'visible') {
        const q = x.getBoundingClientRect()
        left = Math.max(left, q.left); top = Math.max(top, q.top); right = Math.min(right, q.right); bottom = Math.min(bottom, q.bottom)
        // (What's scrolled under a bar stuck at the top of its scroller is out of sight, as past its edge.)
        if (/(auto|scroll)/.test(cx.overflowY)) for (const [st, b] of stuckIn(x, q)) if (!st.contains(e) && !e.contains(st) && b.left <= left + 1 && b.right >= right - 1) top = Math.max(top, b.bottom)
      }
    }
    left = Math.max(left, 0); top = Math.max(top, 0); right = Math.min(right, W); bottom = Math.min(bottom, H)
    return right - left >= 1 && bottom - top >= 1 ? { left, top, right, bottom } : null
  }
  const name = (e) => `${(e.getAttribute('aria-label') || e.innerText || e.value || e.placeholder || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 40)} <${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}>`
  const scope = scopes.map((s) => document.querySelector(s)).find(Boolean)
  if (!scope) return { scope: `none of ${scopes.join(' or ')}` }
  // (A link in the words of a document being written is part of its sentence, WCAG's inline exception.)
  const taps = [...scope.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, summary, [role=tab]')].filter((e) => !(e.matches('input[type=checkbox], input[type=radio]') && e.closest('label')) && !(e.matches('a') && e.closest('[contenteditable="true"]')))
  taps.push(...scope.querySelectorAll('label:has(input[type=checkbox]), label:has(input[type=radio])'))
  for (const e of taps) {
    const s = shown(e)
    if (!s) continue
    const r = e.getBoundingClientRect()
    if (Math.round(r.height) < 40 || Math.round(r.width) < 40) out.small.push(`${name(e)} ${Math.round(r.width)}x${Math.round(r.height)}`)
    const at = document.elementFromPoint((s.left + s.right) / 2, (s.top + s.bottom) / 2)
    // (Under any part of a phone's tabs is under the tabs: named as the row of them.)
    if (at && at !== e && !e.contains(at) && !at.contains(e)) out.covered.push(`${name(e)} under ${name(e.closest('nav.tabbar') ? at : at.closest('nav.tabbar') || at)}`)
    if (e.matches('input:not([type=checkbox], [type=radio]), select, textarea') && parseFloat(getComputedStyle(e).fontSize) < 16) out.zooms.push(`${name(e)} ${getComputedStyle(e).fontSize}`)
  }
  for (const e of scope.querySelectorAll('*')) {
    const s = shown(e)
    if (!s) continue
    const c = getComputedStyle(e)
    const r = e.getBoundingClientRect()
    if (r.right > W + 1 && !e.children.length && s.right >= W - 1) out.past.push(`${name(e)} ${Math.round(r.left)}..${Math.round(r.right)}`)
    if (/(auto|scroll)/.test(c.overflowX) && e.scrollWidth > e.clientWidth + 1 && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)) out.sideways.push(name(e))
    if (c.textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1) out.cut.push(name(e))
  }
  return Object.fromEntries(Object.entries(out).filter(([k, v]) => (k === 'wider' ? v > 1 : v.length)))
}, scopes)
// What phoneFaults can't see from outside a control, within scope: words that spill past their own
// button, tab, choice, link or label (a long word in another language, in a third of a bar), a
// control past the box it's in (a row of buttons wider than its pane), and one that runs off the
// screen, with no scroller to bring it back. Each as '"its words" +3px', 'past its box …' or 'off the
// screen …'; [] when there's nothing.
export const spills = (p, scope) => p.evaluate((scope) => {
  const root = document.querySelector(scope)
  if (!root) return [`no ${scope}`]
  const out = []
  const words = (e) => `"${(e.innerText || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`
  for (const e of root.querySelectorAll('button, [role=tab], [role=radio], a[href], label')) {
    const r = e.getBoundingClientRect()
    if (!r.width || getComputedStyle(e).visibility !== 'visible') continue
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
    let n, worst = 0
    while ((n = walk.nextNode())) {
      if (!n.textContent.trim() || !n.parentElement?.getClientRects().length) continue
      const range = document.createRange()
      range.selectNodeContents(n)
      // (Words cut with "…" are seen only as far as the box that cuts them.)
      let cut = null
      for (let x = n.parentElement; x && x !== e && !cut; x = x.parentElement) { const c = getComputedStyle(x); if (c.textOverflow === 'ellipsis' && c.overflowX !== 'visible') cut = x.getBoundingClientRect() }
      for (const q of range.getClientRects()) {
        const left = cut ? Math.max(q.left, cut.left) : q.left
        const right = cut ? Math.min(q.right, cut.right) : q.right
        if (right > left) worst = Math.max(worst, right - r.right, r.left - left)
      }
    }
    if (worst > 1) out.push(`${words(e)} +${Math.round(worst)}px`)
    // (Each box it's in, up to the first that's placed on its own (a menu's, over what opened it); a
    // box with no size of its own, display: contents or an anchor, holds nothing.)
    let scrolls = false
    let placed = false
    for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) {
      const c = getComputedStyle(x)
      if (/(auto|scroll)/.test(c.overflowX)) { scrolls = true; break }
      if (placed || !root.contains(x)) continue
      const q = x.getBoundingClientRect()
      if (q.width >= 1 && (r.right > q.right + 1 || r.left < q.left - 1)) { out.push(`past its box ${words(e)} ${Math.round(r.left)}..${Math.round(r.right)}, its box ${Math.round(q.left)}..${Math.round(q.right)}`); placed = true }
      if (/^(absolute|fixed)$/.test(c.position)) placed = true
    }
    if (!scrolls && (r.right > innerWidth + 1 || r.left < -1)) out.push(`off the screen ${words(e)} ${Math.round(r.left)}..${Math.round(r.right)}`)
  }
  return out
}, scope)
// A menu or pop-up is solid (not see-through over a coloured sidebar), once it's done fading in.
// Opaque and fully shown. A menu fades in (.1s), which can start late on a busy machine (a CI Mac
// running three lanes), so it's given up to 2 s to get there rather than one look at 250 ms.
export const solid = async (p, sel) => {
  for (let waited = 0; waited <= 2000; waited += 100) {
    if (await p.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; const c = getComputedStyle(e); return c.opacity === '1' && /^rgb\(/.test(c.backgroundColor) }, sel)) return true
    await p.waitForTimeout(100)
  }
  return false
}

// Speech models from this computer instead of Hugging Face: a small fake model's files (for
// Parakeet and Parakeet English, the natural voices' (voice: Supertonic's, phonon: English's), the speaker model's, and Whisper's:
// large turbo and base, and whisper.cpp's Base English with Silero, for a computer where sherpa-onnx
// can't run), served with ranges, and the file (BRIDGE_SPEECH_MODELS) that gives the
// server their sizes and checksums. Whisper small's has the wrong checksum, so its download is
// thrown away. env: what a kit needs to use them (with no Mac speech standing in, and the stand-in
// engine's log in the kit's folder: sherpa.log). cut: the next encoder's (or Phonon's model's) download stops after that
// many bytes, as a dropped connection would. slow: ms between pieces, so progress shows. asked:
// each request, { model, name, range }.
export async function startSpeechModels(name) {
  const fake = (n, seed) => { const b = Buffer.alloc(n); for (let i = 0; i < n; i++) b[i] = (i * 31 + seed * 7) & 255; return b }
  const files = { 'tokens.txt': Buffer.from('<unk> 0\n▁the 1\n▁work 2\n'), 'decoder.int8.onnx': fake(40_000, 1), 'joiner.int8.onnx': fake(30_000, 2), 'encoder.int8.onnx': fake(1_500_000, 3) }
  // And the natural voice that reads answers aloud (Supertonic 3), in files of its own names.
  const voice = { 'tts.json': Buffer.from('{}'), 'unicode_indexer.bin': fake(2_000, 5), 'voice.bin': fake(3_000, 6), 'duration_predictor.int8.onnx': fake(20_000, 7), 'text_encoder.int8.onnx': fake(200_000, 8), 'vocoder.int8.onnx': fake(150_000, 9), 'vector_estimator.int8.onnx': fake(600_000, 10) }
  // And English's (Phonon), with a small file for each of its voices, which says whose it is (stand-ins/phonon.mjs).
  const phonon = { 'config.json': Buffer.from('{"stand": "in"}'), 'tokenizer.json': fake(4_000, 23), 'model.q8.gguf': Buffer.concat([Buffer.from('GGUF'), fake(800_000, 24)]), ...Object.fromEntries([...fs.readFileSync(path.join(ROOT, 'server', 'speech.js'), 'utf8').matchAll(/^ {2}\['([a-z]+)', '[\w-]{16}'/gm)].map(([, v]) => [`${v}.safetensors`, Buffer.from(`${v}\nstand-in`)])) }
  // Whisper's three files, named as each model's are (turbo-encoder.int8.onnx…).
  const whisperFiles = (stem, seed) => ({ [`${stem}-tokens.txt`]: Buffer.from('<|endoftext|> 0\nthe 1\n'), [`${stem}-decoder.int8.onnx`]: fake(60_000, seed), [`${stem}-encoder.int8.onnx`]: fake(400_000, seed + 1) })
  const whisper = { ...whisperFiles('turbo', 11), ...whisperFiles('base', 13), ...whisperFiles('small', 15) }
  const speaker = { '3dspeaker_speech_eres2net_sv_en_voxceleb_16k.onnx': fake(50_000, 17) }
  // whisper.cpp's Base English and Silero, for a computer where sherpa-onnx can't run.
  const ggml = { 'ggml-base.en-q5_1.bin': fake(300_000, 19), 'ggml-silero-v6.2.0.bin': fake(20_000, 21) }
  const sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
  const list = (o) => Object.entries(o).map(([n, b]) => ({ name: n, bytes: b.length, sha256: sha(b) }))
  const pick = (stem) => Object.fromEntries(Object.entries(whisper).filter(([n]) => n.startsWith(`${stem}-`)))
  const sherpa = list(files)
  const catalog = path.join(OUT, 'kits', `${name}-speech-models.json`)
  fs.mkdirSync(path.dirname(catalog), { recursive: true })
  fs.writeFileSync(catalog, JSON.stringify({
    'parakeet-v3': { files: sherpa }, 'parakeet-en': { files: sherpa }, 'supertonic-3': { files: list(voice) }, phonon: { files: list(phonon) }, voices: { files: list(speaker) },
    'whisper-turbo': { files: list(pick('turbo')) }, 'whisper-base': { files: list(pick('base')) },
    'whisper-small': { files: list(pick('small')).map((f) => (f.name.includes('encoder') ? { ...f, sha256: '0'.repeat(64) } : f)) },
    'base.en-q5_1': { files: list({ 'ggml-base.en-q5_1.bin': ggml['ggml-base.en-q5_1.bin'] }) }, vad: { files: list({ 'ggml-silero-v6.2.0.bin': ggml['ggml-silero-v6.2.0.bin'] }) },
  }))
  const me = { asked: [], cut: 0, slow: 0, files, voice, phonon, whisper, speaker, ggml, sha }
  const srv = http.createServer(async (req, res) => {
    const [, model, file] = req.url.split('/')
    const body = files[file] || voice[file] || phonon[file] || whisper[file] || speaker[file] || ggml[file] || null
    me.asked.push({ model, name: file, range: req.headers.range || null })
    if (!body) { res.writeHead(404); res.end(); return }
    const m = /bytes=(\d+)-/.exec(req.headers.range || '')
    const from = m ? Number(m[1]) : 0
    const part = body.subarray(from)
    res.writeHead(m ? 206 : 200, { 'content-length': part.length, ...(m ? { 'content-range': `bytes ${from}-${body.length - 1}/${body.length}` } : {}) })
    const cut = (file === 'encoder.int8.onnx' || file === 'model.q8.gguf') && me.cut ? me.cut : 0
    if (cut) me.cut = 0
    for (let o = 0; o < part.length; o += 100_000) {
      if (cut && o >= cut) { res.destroy(); return }
      res.write(part.subarray(o, Math.min(part.length, o + 100_000)))
      if (me.slow) await sleep(me.slow)
    }
    res.end()
  })
  const port = await freePort()
  await new Promise((r) => srv.listen(port, '127.0.0.1', r))
  me.url = `http://127.0.0.1:${port}`
  me.env = (more = {}) => ({ bin }) => ({ BRIDGE_MODELS_URL: me.url, BRIDGE_SPEECH_MODELS: catalog, BRIDGE_SPEECH: path.join(OUT, 'no-such-bridgespeech'), BRIDGE_SHERPA_LOG: path.join(path.dirname(bin), 'sherpa.log'), BRIDGE_PHONON: path.join(TEST, 'stand-ins', 'phonon.mjs'), BRIDGE_PHONON_IS: path.join(path.dirname(bin), 'phonon-is'), ...more })
  me.stop = () => srv.close()
  return me
}

// Settings' Advanced, at the end of the section that's showing (src/components/settings/Advanced.jsx),
// opened as a click on it opens it, if it isn't open already. Its locator.
export async function advanced(p) {
  const d = p.locator('.modal.settings details.st-adv')
  await d.locator('summary').waitFor({ timeout: 8000 })
  if (!(await d.evaluate((x) => x.open))) await d.locator('summary').click()
  return d
}

// An agent's Files, Changes or Preview, by name: its tab in the header (left as it is when it's open
// already, also beside the chat), or on a phone under its ⋯.
export async function openView(p, name, timeout = 15000) {
  const its = `section.console .seg [data-tab="${name.toLowerCase()}"]`
  const tab = p.locator(its).first()
  if (await p.locator(`${its}:is([aria-selected="true"], [aria-expanded="true"])`).count()) return
  const more = p.locator('section.console .pane-head [aria-label="More actions"]').first()
  await tab.or(more).first().waitFor({ timeout })
  if (await tab.count()) return tab.click({ timeout })
  await more.click({ timeout })
  await p.locator('[role="menuitem"]', { hasText: new RegExp(`^\\s*${name}\\s*$`) }).click({ timeout })
}
