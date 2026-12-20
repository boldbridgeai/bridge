// The desktop app's main process as the built app starts it, which only a packaged build could show
// before (scripts/smoke.js): here on this Node with Electron stood in for (test/stand-ins/
// packed-main.cjs), packaged, from a folder that holds only what the build puts in the app
// (desktop/package.json's files, as app.asar has them), with its copy of Bridge AI changed by a byte
// in its server since it was built, as the smoke test's changed copy is. On each platform (a Mac or
// Linux here also starts it as each of the others; nothing it asks for is started, so nothing here
// is used):
//   - main.js runs from those files alone: nothing it loads is left out of the app;
//   - its profile is under its data folder (BRIDGE_HOME), and it gets as far as Electron's ready;
//   - it says its own files aren't as built in logs/desktop.log, naming the file, and in its window;
//   - no server (no server.pid, no program from its copy) and no keys (no signing-keys).
// And as the app starts, what it waits for before its copy is checked (checkRoot): only letting its
// windows in with the key and clearing old service workers, the copy checked before any window opens.
// And its graphics process going away (Electron's child-process-gone, stood in for), each way the app
// can end: written down with what the app knew, as codes, when nothing was ending; not as it quits
// (macOS asking: Quit & Reopen, logging out), with the computer shutting down, with an update's
// installer on its way, nor when the quit comes a moment after it went. And the next start says how
// the last one ended, and how often it started in the last ten minutes.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { checks, until, sleep, ROOT, TEST, OUT, freePort } from '../lib/harness.mjs'

const { ok, done } = checks('packed-start')
const require = createRequire(import.meta.url)
const rootList = require(path.join(ROOT, 'desktop', 'rootlist.js'))
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'package.json'), 'utf8'))
const DIR = path.join(OUT, 'packed-start')
fs.rmSync(DIR, { recursive: true, force: true })

// The app's resources as the build makes them: app (app.asar's files: desktop/package.json's files)
// and app-root (its copy of Bridge AI, here a server of one file), its list in the app, made as
// stage.js makes it, then a byte of the server changed.
async function packed(res) {
  const app = path.join(res, 'app')
  fs.mkdirSync(app, { recursive: true })
  for (const f of pkg.build.files) {
    if (f.startsWith('!')) continue
    const glob = /^([\w-]+)\/\*\.(\w+)$/.exec(f)
    if (glob) {
      fs.mkdirSync(path.join(app, glob[1]), { recursive: true })
      for (const x of fs.readdirSync(path.join(ROOT, 'desktop', glob[1]))) if (x.endsWith(`.${glob[2]}`)) fs.copyFileSync(path.join(ROOT, 'desktop', glob[1], x), path.join(app, glob[1], x))
      continue
    }
    if (fs.existsSync(path.join(ROOT, 'desktop', f))) fs.copyFileSync(path.join(ROOT, 'desktop', f), path.join(app, f))
  }
  const root = path.join(res, 'app-root')
  fs.mkdirSync(path.join(root, 'server'), { recursive: true })
  fs.writeFileSync(path.join(root, 'server', 'index.js'), '// the server\n')
  fs.writeFileSync(path.join(app, 'app-root.list'), await rootList.make(root))
  fs.writeFileSync(path.join(root, 'server', 'index.js'), '// thy server\n')
  return path.join(app, 'main.js')
}

// Started as the built app is: no switches, no BRIDGE_ setting but its data folder and port (startgate.js).
async function start(platform, { extraEnv = {}, beforeStart = null, label = platform, events = null, killAt = null, wait = 6500 } = {}) {
  const res = path.join(DIR, label, 'Resources')
  const data = path.join(DIR, label, 'data')
  const out = path.join(DIR, label, 'got.json')
  const main = await packed(res)
  fs.rmSync(out, { force: true })
  beforeStart?.({ data, res })
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(BRIDGE_|ELECTRON_|NODE_OPTIONS$|NODE_USE_ENV_PROXY$)/.test(k) && !/^(http|https|all|no)_proxy$/i.test(k)))
  Object.assign(env, { BRIDGE_HOME: data, BRIDGE_PORT: String(await freePort()), BRIDGE_TELEMETRY: '0', PACKED_OUT: out, PACKED_RES: res, PACKED_PLATFORM: platform, ...(events ? { PACKED_EVENTS: JSON.stringify(events) } : {}), ...extraEnv })
  const t0 = Date.now()
  const child = spawn(process.execPath, [path.join(TEST, 'stand-ins', 'packed-main.cjs'), main], { env, stdio: ['ignore', 'ignore', 'pipe'] })
  let err = ''
  child.stderr.on('data', (d) => { err = (err + d).slice(-2000) })
  const read = () => { try { return JSON.parse(fs.readFileSync(out, 'utf8')) } catch { return null } }
  const said = () => { try { return fs.readFileSync(path.join(data, 'logs', 'desktop.log'), 'utf8') } catch { return '' } }
  const page = (g) => (g?.pages || []).map((u) => { try { return decodeURIComponent(u.slice(u.indexOf(',') + 1)) } catch { return u } }).find((h) => /own files have changed since it was built/.test(h)) || null
  let saidAt = null
  await until(() => {
    const g = read()
    if (!saidAt && /own files aren't as they were built/.test(said())) saidAt = Date.now()
    if (events) return child.exitCode != null || g?.error && !g.loaded || (killAt != null ? g?.ready : g?.done)
    return child.exitCode != null || g?.error && !g.loaded || g?.exit || (saidAt && page(g))
  }, 20000, 100)
  // (Then long enough for a crash to be written down: crashes.js settle waits 5 seconds. Or the app
  // ending outright, killAt ms after its events began, as a graphics process that can't stay up
  // takes it with it.)
  if (events && killAt != null) { await sleep(killAt); child.kill('SIGKILL') } else if (events) await sleep(wait)
  await sleep(300)
  const got = read() || {}
  if (child.exitCode == null) { child.kill('SIGKILL'); await new Promise((r) => (child.exitCode != null || child.signalCode ? r() : child.once('exit', r))) }
  return { got, log: said(), page: page(got), ms: saidAt ? saidAt - t0 : null, data, stderr: err }
}

const platforms = process.platform === 'win32' ? ['win32'] : [process.platform, ...['darwin', 'linux', 'win32'].filter((p) => p !== process.platform)]
for (const pl of platforms) {
  const r = await start(pl)
  const g = r.got
  ok(g.loaded === true && !(g.error && !g.loaded), `${pl}: main.js runs from only the files the built app has (desktop/package.json's files): nothing it loads is left out`, { error: g.error, stderr: r.stderr.slice(-600) })
  ok(g.userData === path.join(r.data, 'desktop') && g.ready === true, `${pl}: its profile is under its data folder (BRIDGE_HOME), and it gets as far as Electron's ready`, { userData: g.userData, ready: g.ready, exit: g.exit })
  const line = r.log.split('\n').find((l) => /own files aren't as they were built/.test(l)) || ''
  ok(line.includes('server/index.js') && r.ms != null && r.ms < 15000, `${pl}: its copy changed since it was built: it says so in logs/desktop.log at once, naming the file (${r.ms} ms)`, { log: r.log.slice(-600), error: g.error })
  ok(!!r.page && r.page.includes('server/index.js'), `${pl}: ...and in its window`, { pages: (g.pages || []).map((p) => p.slice(0, 120)), error: g.error })
  const fromCopy = (g.programs || []).filter((p) => p.includes('app-root'))
  ok(!fs.existsSync(path.join(r.data, 'cache', 'server.pid')) && !fs.existsSync(path.join(r.data, 'desktop', 'signing-keys')) && !fromCopy.length, `${pl}: no server and no keys: no server.pid, no signing-keys, no program from its copy`, { fromCopy, programs: g.programs })
}

// Reopened after an update from an older server (leaking BRIDGE_ROOT_LIST, BRIDGE_ROOT_LIST_SHA256,
// BRIDGE_CODE_REQ, BRIDGE_VERSION, BRIDGE_APP_DIR, BRIDGE_ZIP): startgate drops them and main.js
// still reaches Electron's ready; and a relaunch-failed.json marker on disk is logged once and marked notified.
{
  const r = await start('darwin', {
    label: 'reopen-update',
    extraEnv: {
      BRIDGE_VERSION: 'v3.25.0-rc.4',
      BRIDGE_APP_DIR: '/Applications',
      BRIDGE_ZIP: '/tmp/bridge.zip',
      BRIDGE_ROOT_LIST: '/tmp/old-root/app-root.list',
      BRIDGE_ROOT_LIST_SHA256: 'a'.repeat(64),
      BRIDGE_CODE_REQ: 'anchor apple generic',
    },
    beforeStart: ({ data }) => {
      fs.mkdirSync(path.join(data, 'cache', 'update'), { recursive: true })
      fs.writeFileSync(path.join(data, 'cache', 'update', 'relaunch-failed.json'), JSON.stringify({ version: '3.25.0-rc.4', at: Date.now(), line: 'LSOpenURLsWithRole failed (-600)' }))
    },
  })
  const marker = JSON.parse(fs.readFileSync(path.join(r.data, 'cache', 'update', 'relaunch-failed.json'), 'utf8'))
  ok(r.got.loaded === true && r.got.ready === true && !r.got.exit, 'reopened with leaked server-lockdown and installer env vars: main.js starts cleanly without startgate exiting', { got: r.got, stderr: r.stderr.slice(-400) })
  ok(/3\.25\.0-rc\.4 didn't reopen by itself after updating: LSOpenURLsWithRole failed \(-600\)/.test(r.log) && Number(marker.notified) > 0, 'relaunch-failed.json on disk: logged to desktop.log on next start and marked notified', { log: r.log.slice(-400), marker })
}

// The graphics process going away, each way the app can end. (Started as a Mac, but on Windows as
// itself, as above; there the exit code is the code itself, and 8704 says nothing.) Also: a crash is
// written down at once, as settling, so the app ending outright keeps it, and the next start keeps
// it when that run ended without a word, or lets it go when it was quitting; a shutdown that didn't
// happen, and a quit a page called off, don't hide the crashes after; an update under way doesn't
// either, until its installer quits the app.
{
  const PL = process.platform === 'win32' ? 'win32' : 'darwin'
  const GPU = { type: 'GPU', reason: 'abnormal-exit', exitCode: 8704 }
  const gone = { from: 'app', event: 'child-process-gone', args: ['event', GPU], after: 300 }
  const quit = (after = 300) => ({ from: 'app', event: 'before-quit', args: ['event'], after })
  const crashOf = (r) => { try { return JSON.parse(fs.readFileSync(path.join(r.data, 'cache', 'crash.json'), 'utf8')) } catch { return null } }
  const startsOf = (r) => { try { return JSON.parse(fs.readFileSync(path.join(r.data, 'cache', 'starts.json'), 'utf8')) } catch { return null } }
  const wait = (ms) => ({ from: 'clock', advance: 0, after: ms })
  const tried = (ago) => ({ data }) => { fs.mkdirSync(path.join(data, 'cache', 'update'), { recursive: true }); fs.writeFileSync(path.join(data, 'cache', 'update', 'tried.json'), JSON.stringify({ version: '9.9.9', from: '0.0.0', at: Date.now() - ago, auto: false, failed: null })) }
  const [dies, updateRuns, shutOff, calledOff, hangs] = await Promise.all([
    // Three in a moment, then the app gone 2 s in.
    start(PL, { label: 'gpu-dies', events: [gone, { ...gone, after: 300 }, { ...gone, after: 300 }], killAt: 2000 }),
    start(PL, { label: 'gpu-update-runs', events: [gone], beforeStart: tried(9 * 60_000) }),
    start(PL, { label: 'gpu-shutdown-off', events: [{ from: 'powerMonitor', event: 'shutdown', args: ['event'], after: 300 }, { from: 'clock', advance: 61_000, after: 300 }, gone] }),
    start(PL, { label: 'gpu-quit-called-off', events: [quit(), { from: 'webContents', event: 'will-prevent-unload', args: ['event'], after: 300 }, gone] }),
    start(PL, { label: 'gpu-quit-hangs', events: [quit(), wait(16_000), gone] }),
  ])
  // (As each run left it, before the same folders open again.)
  const diesLeft = crashOf(dies)
  // A run that went as it quit, before its crash was made sure of: what it left.
  const settlingLeft = { kind: 'gpu', id: 'x-1', at: new Date().toISOString(), reason: 'abnormal-exit', exitCode: 8704, settling: true, context: { gone: 1 } }
  const quitLeft = ({ data }) => {
    fs.mkdirSync(path.join(data, 'cache'), { recursive: true })
    fs.writeFileSync(path.join(data, 'cache', 'crash.json'), JSON.stringify(settlingLeft))
    fs.writeFileSync(path.join(data, 'cache', 'starts.json'), JSON.stringify({ at: [Date.now() - 5000], ended: { how: 'quit', by: 'os', at: Date.now() - 2000 } }))
  }
  const [diesAgain, quitDiesAgain] = await Promise.all([
    start(PL, { label: 'gpu-dies', events: [wait(300)], wait: 1500 }),
    start(PL, { label: 'gpu-quit-dies', events: [wait(300)], wait: 1500, beforeStart: quitLeft }),
  ])
  ok(diesLeft?.settling === true && diesLeft.kind === 'gpu' && diesLeft.context?.gone === 3, 'the app gone 2 s after three graphics exits: the last is written down already, as settling, with its context', { crash: diesLeft, got: dies.got })
  const kept = crashOf(diesAgain)
  ok(kept?.kind === 'gpu' && !kept.settling && kept.context?.recovered === null, 'opened again after that run ended without a word: it\'s kept, as a crash, with no telling whether it came back', kept)
  ok(!crashOf(quitDiesAgain), 'one still settling from a run that was quitting: let go as the app opens again', crashOf(quitDiesAgain))
  ok(crashOf(updateRuns)?.kind === 'gpu' && !crashOf(updateRuns).settling, 'an update started 9 minutes ago and never marked done (its installer killed or hung): a crash now is a crash', crashOf(updateRuns))
  ok(crashOf(shutOff)?.kind === 'gpu' && !crashOf(shutOff).settling && startsOf(shutOff)?.ended == null, 'a shutdown heard of that hasn\'t ended the app a minute later (called off): a crash after is a crash, and the run isn\'t ending', { crash: crashOf(shutOff), starts: startsOf(shutOff) })
  ok(crashOf(calledOff)?.kind === 'gpu' && !crashOf(calledOff).settling && startsOf(calledOff)?.ended == null, 'a quit a page called off (unsaved changes: will-prevent-unload): a crash after is a crash, and the run isn\'t ending', { crash: crashOf(calledOff), starts: startsOf(calledOff) })
  ok(crashOf(hangs)?.kind === 'gpu' && !crashOf(hangs).settling && startsOf(hangs)?.ended == null, 'a quit that hasn\'t closed the app 15 s on (called off some other way): the same', { crash: crashOf(hangs), starts: startsOf(hangs) })
  const [alone, quitting, shutting, updating, quitAfter] = await Promise.all([
    start(PL, { label: 'gpu-alone', events: [gone] }),
    start(PL, { label: 'gpu-quitting', events: [quit(), gone] }),
    // (The quit macOS sends then comes once the graphics process's going has been settled.)
    start(PL, { label: 'gpu-shutdown', events: [{ from: 'powerMonitor', event: 'shutdown', args: ['event'], after: 300 }, gone, quit(6000)] }),
    // (The installer's SIGTERM, a moment after: a quit.)
    start(PL, { label: 'gpu-update', events: [gone, quit(1000)], beforeStart: tried(0) }),
    start(PL, { label: 'gpu-quit-after', events: [gone, quit(1500)] }),
  ])
  const c = crashOf(alone)
  const lines = c ? (await import('../../shared/crashcontext.js')).contextLines(c.context) : []
  ok(c?.kind === 'gpu' && c.reason === 'abnormal-exit' && c.exitCode === 8704, 'the graphics process went away with nothing ending: written down for a report (the server not answering: cache/crash.json)', { crash: c, stderr: alone.stderr.slice(-400) })
  ok(['  ending: none', '  started: first', '  starts in 10 minutes: 1', ...(PL === 'win32' ? [] : ['  exit: exited with 34']), '  gone this run: 1', '  window: none', '  recovered: unknown', '  permissions: none'].every((l) => lines.includes(l)) && lines.some((l) => /^ {2}up: \d+ s$/.test(l)), 'with what the app knew, as codes: not ending, its first start here and the only one in ten minutes, up some seconds, 8704 as exited with 34, the first time this run, no window, no telling whether it came back, nothing asked of macOS', lines)
  for (const [r, what] of [[quitting, 'as the app quits (macOS asked: Quit & Reopen, the Dock, logging out)'], [shutting, 'with the computer shutting down, restarting or logging out'], [updating, 'as an update\'s installer quits the app'], [quitAfter, 'when the quit comes a moment after it went (macOS can end it first)']]) {
    ok(r.got.done && r.got.emitted >= 2 && !crashOf(r), `the graphics process going away ${what}: not a crash`, { crash: crashOf(r), got: r.got, stderr: r.stderr.slice(-300) })
  }
  const ended = startsOf(quitting)?.ended
  ok(ended?.how === 'quit' && ended.by === 'os' && startsOf(shutting)?.ended?.by === 'system' && startsOf(updating)?.ended?.by === 'update', 'how the run ended is written down as it quits, and who started it (macOS or a program asking; the computer shutting down; an update)', { quitting: startsOf(quitting), shutting: startsOf(shutting), updating: startsOf(updating) })
  // Started again in the same data folder: how the last one ended, and twice in ten minutes.
  const again = await start(PL, { label: 'gpu-quitting', events: [gone] })
  const lines2 = crashOf(again) ? (await import('../../shared/crashcontext.js')).contextLines(crashOf(again).context) : []
  ok(lines2.some((l) => /^ {2}started: after quit by os, \d+ s later$/.test(l)) && lines2.includes('  starts in 10 minutes: 2'), 'started again: its report says how the last run ended (quit, macOS or a program asking) and how long before, and that it started twice in ten minutes', lines2)
}

// As the app starts (app.whenReady in main.js): what it waits for before its copy is checked.
const main = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
const ready = main.slice(main.indexOf('app.whenReady().then(async () => {'))
const beforeRoot = ready.slice(0, ready.indexOf('await checkRoot()')).split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')
const awaited = [...beforeRoot.matchAll(/await ([\w.]+)\(/g)].map((m) => m[1])
ok(ready.indexOf('await checkRoot()') > 0 && awaited.join() === 'letInWindows,session.defaultSession.clearStorageData' && ready.indexOf('await checkRoot()') < ready.indexOf('createWindow()') && ready.indexOf('await checkRoot()') < ready.indexOf('windowsSendSecret()'), 'as the app starts it waits only to let its windows in and clear old service workers before its copy is checked (checkRoot), and checks it before any window opens', awaited)

fs.rmSync(DIR, { recursive: true, force: true })
process.exit(done().fail ? 1 : 0)
