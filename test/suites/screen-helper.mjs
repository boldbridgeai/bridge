// Bridge AI Screen: the helper app inside Bridge AI that holds Screen Recording, Accessibility and
// Input Monitoring on a Mac, so the agents Bridge AI starts (which macOS counts as Bridge AI's) never
// have them (native/bridgescreen.swift, desktop/screenhelper.js, server/screenhelper.js,
// desktop/owngrants.js, server/lockdown.js). Nothing here asks macOS anything or looks at the screen:
// no permission question can come up, and every picture is bridgecapture's made-up one (--test).
//   The app's side, with a stand-in helper (stand-ins/bridgescreen.cjs, any computer): its hello and
//   words, a tool run through it and stopped, what it refuses, a helper that crashes, won't take the
//   app as its own, or can't be its own, said as such; where a run goes while handing over (the
//   app's own while only Bridge AI has the permission); what the server may ask for (each tool and
//   its arguments); the server's pipe through the app (a Mac): its tools run through it under channels
//   of the app's own, anything else refused, control only while it's on here, gone with the server,
//   the pipe nowhere in a program the server starts, and a server inside the app without it running
//   nothing at all.
//   The real helper, built here (a Mac with Xcode's tools): its app (its own bundle id, ad hoc with the
//   hardened runtime, both chips, no Dock icon, its tools inside it under its seal); a test build's
//   words and tools, the environment its tools get, what it refuses itself (screencapture only as the
//   picker, never run here), who it answers (its stdin a file: refused; the app's hello naming another
//   process, or not first, or not within 10 seconds: refused), its own responsible process however
//   macOS makes it so (in place, as a child of its own, or not at all: then it doesn't run), gone with
//   the app; each tool's code pinned as it starts and a tool's running code checked before it runs (a
//   program under a tool's name, a tool swapped after it started, its own app changed: never run);
//   and a release build refusing a program that isn't the Bridge AI app, with none of the test
//   build's ways in.
//   The screen through it (desktop/remote.js on a Mac): screens and windows listed, stills, the screen
//   as H.264 at 4K to the capture window while a session needs it (or JPEG when asked), never another
//   page, never Chromium's capture as Bridge AI, nor Bridge AI's own Accessibility (permissions.js,
//   screenpick.js, dictation.js).
//   Handing Bridge AI's own permissions over (owngrants.js): kept until Bridge AI Screen has each,
//   then taken off, said; all four looked at; one a profile keeps, said once; decided from what macOS
//   says, never a file. The server's code held to the build's list as it loads (lockdown.js).
//   The built app (after-pack.js, sign.js, stage.js, smoke.js, release.yml): the helper in
//   Contents/Helpers with the app's id, version and icon, its tools inside it, signed apart, hardened,
//   with nothing extra.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { checks, ROOT, OUT, TEST, IS_MAC, IS_WIN, until, sleep } from '../lib/harness.mjs'

const { ok, skip, done } = checks('screen-helper')
const require = createRequire(import.meta.url)
const lib = require(path.join(ROOT, 'desktop', 'screenhelper.js'))
const DIR = path.join(OUT, 'screen-helper')
fs.rmSync(DIR, { recursive: true, force: true })
fs.mkdirSync(DIR, { recursive: true })
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
const text = (c) => new Promise((resolve) => { const out = []; c.stdout.on('data', (d) => out.push(d)); c.on('close', (code, signal) => resolve({ out: Buffer.concat(out).toString(), code, signal })) })

// The tools a helper runs here: stand-ins. bridgekeys says its arguments, echoes each line of its
// stdin, says bye on stderr and exits 3 (or waits until its stdin closes, with "wait"); callwatch answers "screen"; env says
// its environment. As .cjs for the stand-in helper, as programs (a line of shell) for the real one.
const TOOLS = path.join(DIR, 'tools')
fs.mkdirSync(TOOLS)
const scripts = {
  bridgekeys: `const a = process.argv.slice(2); console.log('args: ' + a.join(' ')); if (a[0] === 'wait') { process.stdin.on('end', () => process.exit(0)); process.stdin.resume(); setInterval(() => {}, 1000); return } let b = ''; process.stdin.on('data', (d) => { b += d; for (let i = b.indexOf('\\n'); i >= 0; i = b.indexOf('\\n')) { console.log('got ' + b.slice(0, i)); b = b.slice(i + 1) } }); process.stdin.on('end', () => { process.stderr.write('bye\\n'); process.exit(3) })`,
  callwatch: `const a = process.argv.slice(2); if (a[0] === 'screen') console.log('{"allowed":true}'); else if (a[0] === 'env') console.log(JSON.stringify(process.env)); else console.log('{"input":[]}')`,
}
for (const [name, src] of Object.entries(scripts)) {
  fs.writeFileSync(path.join(TOOLS, `${name}.cjs`), src)
  if (!IS_WIN) fs.writeFileSync(path.join(TOOLS, name), `#!/bin/sh\nexec "${process.execPath}" "${path.join(TOOLS, `${name}.cjs`)}" "$@"\n`, { mode: 0o755 })
}
const standIn = path.join(TEST, 'stand-ins', 'bridgescreen.cjs')
// A stand-in helper as a program (the client spawns its file): mode as BRIDGESCREEN_STANDIN.
const standInBin = (mode = '') => {
  const f = path.join(DIR, `standin-${mode || 'ok'}${IS_WIN ? '.cmd' : ''}`)
  fs.writeFileSync(f, IS_WIN ? `@"${process.execPath}" "${standIn}" %*\r\n` : `#!/bin/sh\nBRIDGESCREEN_STANDIN=${mode} exec "${process.execPath}" "${standIn}" "$@"\n`, { mode: 0o755 })
  return f
}
process.env.BRIDGESCREEN_TOOLS = TOOLS
process.env.BRIDGESCREEN_TEST_STATUS = 'screen,accessibility'
process.env.BRIDGESCREEN_LOG = path.join(DIR, 'standin.log')
// (A data folder of the test's own, for anything of the server's loaded here: never yours.)
process.env.BRIDGE_HOME = path.join(DIR, 'data')

// ---------- the app's side, with a stand-in helper ----------
if (IS_WIN) skip('the app\'s side of Bridge AI Screen', 'its stand-in is a shell script here')
else {
  try {
    // None (another system, a build without it): said, and nothing runs.
    const none = lib.create({ bin: () => null, platform: 'darwin' })
    const c0 = none.spawn('bridgekeys', ['paste'])
    let e0 = null
    c0.on('error', (e) => { e0 = e })
    await new Promise((r) => c0.on('close', r))
    ok(e0?.code === 'EHELPER' && /isn't in this build/.test(e0.message) && none.state().error === 'missing' && await none.status() === null, 'no helper in this build: a tool asked for errs saying so, and what it allows is unknown', { e: e0?.message, st: none.state() })
    ok(lib.create({ bin: () => standInBin(), platform: 'linux' }).state().error === null && await lib.create({ bin: () => standInBin(), platform: 'linux' }).start() === false, 'off a Mac: never started')

    const h = lib.create({ bin: () => standInBin(), platform: 'darwin' })
    ok(await h.start() === true && h.state().ready && Number.isInteger(h.state().pid), 'started: it says it\'s ready, its own', h.state())
    const st = await h.status()
    ok(st?.screen === true && st.accessibility === true && st.listen === false && st.post === false, 'what macOS lets it do, looked at without asking', st)
    ok(await h.ask('accessibility') === true && await h.ask('bogus') === null, 'macOS asked, for it (only what it holds)')
    // A tool through it: arguments, stdin, stdout, stderr, its exit.
    const c = h.spawn('bridgekeys', ['paste', '--pid', '42'])
    const got = text(c)
    const err = []
    c.stderr.on('data', (d) => err.push(String(d)))
    let spawned = false
    c.on('spawn', () => { spawned = true })
    c.stdin.write('hello\n')
    c.stdin.end('there\n')
    const r = await got
    ok(spawned && Number.isInteger(c.pid) && r.out === 'args: paste --pid 42\ngot hello\ngot there\n' && err.join('') === 'bye\n' && r.code === 3 && r.signal === null, 'a tool run through it: its arguments, its stdin, its stdout and stderr, and its exit, as a child process\'s', { r, err })
    const run = await h.run('callwatch', ['screen'])
    ok(run.code === 0 && run.stdout.trim() === '{"allowed":true}' && !run.error, 'run: waited for, with what it printed', run)
    // Stopped.
    const long = h.spawn('bridgekeys', ['wait'])
    await until(() => long.pid, 5000, 50)
    const longPid = long.pid
    const ended = new Promise((resolve) => long.on('exit', (code, signal) => resolve({ code, signal })))
    long.kill('SIGTERM')
    const e = await ended
    ok(e.signal === 'SIGTERM' && !alive(longPid), 'kill: the tool stopped, and said so', e)
    // Only Bridge AI's own tools, said before anything's sent.
    const logBefore = fs.existsSync(process.env.BRIDGESCREEN_LOG) ? fs.readFileSync(process.env.BRIDGESCREEN_LOG, 'utf8').length : 0
    const refused = []
    for (const t of ['sh', '/bin/sh', '../bridgekeys', 'osascript']) {
      const x = h.spawn(t, [])
      x.on('error', (er) => refused.push(er.code))
      await new Promise((rs) => x.on('close', rs))
    }
    const sent = fs.existsSync(process.env.BRIDGESCREEN_LOG) ? fs.readFileSync(process.env.BRIDGESCREEN_LOG, 'utf8').slice(logBefore) : ''
    ok(refused.join() === 'EHELPER,EHELPER,EHELPER,EHELPER' && !/"tool":"(sh|\/bin\/sh|\.\.\/bridgekeys|osascript)"/.test(sent), 'anything but bridgekeys, callwatch, bridgecapture and screencapture: refused by the app before the helper hears of it', { refused, sent })
    // Gone: its tools with it, and started again on the next use.
    const held = h.spawn('bridgekeys', ['wait'])
    await until(() => held.pid, 5000, 50)
    const heldEnd = new Promise((resolve) => held.on('exit', (code, signal) => resolve({ code, signal })))
    const first = h.state().pid
    process.kill(first, 'SIGKILL')
    const he = await heldEnd
    ok(he.signal === 'SIGHUP' && !h.state().ready, 'the helper gone: each of its tools ends with it (said as a hang-up)', he)
    ok(!!(await until(() => !alive(held.pid), 5000, 50)), 'and the tool itself is gone (its stdin from the helper closed), nothing left running', held.pid)
    ok(await h.start() === true && h.state().pid !== first, 'and it\'s started again the next time it\'s needed', h.state())
    h.stop()
    // A helper that keeps crashing: three tries in a minute, then said, and not tried again meanwhile.
    const crash = lib.create({ bin: () => standInBin('crash'), platform: 'darwin' })
    const tries = [await crash.start(), await crash.start(), await crash.start(), await crash.start()]
    ok(tries.every((v) => v === false) && crash.state().error === 'crashed' && /keeps stopping Bridge AI Screen/.test(crash.state().why), 'a helper that keeps stopping: tried three times in a minute, then said', crash.state())
    // One that won't take this program as its app (as a release build does), or can't be its own.
    const stranger = lib.create({ bin: () => standInBin('parent'), platform: 'darwin' })
    ok(await stranger.start() === false && stranger.state().error === 'parent' && /didn't take this copy of Bridge AI/.test(stranger.state().why), 'one that doesn\'t take the app that started it as Bridge AI: nothing runs, and that\'s said', stranger.state())
    const notOwn = lib.create({ bin: () => standInBin('not-own'), platform: 'darwin' })
    ok(await notOwn.start() === false && notOwn.state().error === 'not-own' && /didn't let Bridge AI Screen run apart from Bridge AI/.test(notOwn.state().why), 'one macOS won\'t let be its own responsible process: it doesn\'t run (never with Bridge AI\'s permissions), and that\'s said', notOwn.state())
    const silent = lib.create({ bin: () => standInBin('silent'), platform: 'darwin', readyMs: 800 })
    ok(await silent.start() === false && silent.state().error === 'failed', 'one that never says it\'s ready: given up on, said', silent.state())
  } catch (e) { ok(false, `the app's side crashed: ${e.stack}`) }
}


// ---------- handing over, and what the server may ask for (no helper needed) ----------
try {
  // Where a run goes: Bridge AI Screen's when it has what it needs; the app's own only while
  // handing over (it hasn't that yet and Bridge AI still has); asking macOS always Bridge AI Screen's.
  const R = lib.routeFor
  ok(R('bridgekeys', ['paste'], { accessibility: true }, { accessibility: true }) === 'helper' && R('bridgekeys', ['paste'], {}, { accessibility: true }) === 'own' && R('bridgekeys', ['paste'], {}, {}) === 'helper' && R('bridgecapture', ['stream'], { screen: false }, { screen: true }) === 'own' && R('callwatch', ['screen-ask'], {}, { screen: true }) === 'helper' && R('bridgekeys', ['hotkey', '49', '256'], {}, { accessibility: true }) === 'helper' && R('bridgekeys', ['modifier', 'fn'], {}, { listen: true }) === 'own' && R('callwatch', ['windows', 'us.zoom.xos'], { screen: true }, { accessibility: true }) === 'helper', 'where a run goes: Bridge AI Screen once it has what it needs, the app\'s own only while handing over, asking macOS always Bridge AI Screen')
  const A = (tool, args, controlOn = false, looks = {}) => lib.relayAllows(tool, args, { controlOn: () => controlOn, tmp: '/tmp/T', looks }).ok
  // (What the app knows: a meeting recording with Teams; the app's own window just asked about a call in Zoom.)
  const rec = { recording: (ids) => ids.every((x) => lib.CALL_APPS.get(x) === 'Teams'), titles: (ids) => ids.every((x) => ['Teams', 'Zoom'].includes(lib.CALL_APPS.get(x))) }
  ok(A('callwatch', ['screen']) && A('callwatch', ['screen-ask']) && A('callwatch', ['words', 'com.microsoft.teams2', 'com.microsoft.teams'], false, rec) && A('callwatch', ['faces', '6', '160', 'com.microsoft.teams2'], false, rec) && A('callwatch', ['windows', 'us.zoom.xos'], false, rec), 'the server may run what its features run, while the app knows they\'re wanted: the words on the recorded call\'s window and its faces (read on this Mac, no picture), a call\'s window titles when the app\'s own window asked, Screen Recording\'s state and question')
  ok(!A('callwatch', ['words', 'us.zoom.xos'], false, rec) && !A('callwatch', ['faces', '6', '160', 'us.zoom.xos'], false, rec) && !A('callwatch', ['words', 'com.microsoft.teams2']) && !A('callwatch', ['faces', '6', '160', 'com.microsoft.teams2']) && !A('callwatch', ['windows', 'us.zoom.xos']) && !A('callwatch', ['windows', 'com.apple.FaceTime'], false, rec), 'not while no meeting records with that app (a call app\'s words or faces), nor a call\'s titles nobody here asked for', null)
  ok(!A('callwatch', ['windows', 'com.apple.Terminal'], false, { titles: () => true }) && !A('callwatch', ['shot', '/tmp/T/bridge-call-1-1764800000000.png', 'com.microsoft.teams2'], false, { recording: () => true }) && !A('callwatch', ['shot', '-', 'com.microsoft.teams2'], false, { recording: () => true }) && !A('callwatch', ['words', 'com.1password.app'], false, { recording: () => true }) && !A('callwatch', ['faces', '99', '160', 'us.zoom.xos'], false, { recording: () => true }) && !A('callwatch', ['sharing']) && !A('callwatch', ['screen', 'x']), 'and nothing else of callwatch: another app\'s windows, any picture into a file (shot is gone), a burst too long, other modes')
  ok(A('bridgekeys', ['control-access']) && !A('bridgekeys', ['control']) && A('bridgekeys', ['control'], true) && !A('bridgekeys', ['paste']) && !A('bridgekeys', ['selection']) && !A('bridgekeys', ['modifier', 'fn']) && !A('bridgekeys', ['control', 'x'], true), 'bridgekeys: control only while control from your devices is on here (the app\'s own word), and its state; nothing else (no paste, no selection, no listening)')
  ok(A('screencapture', ['-i', '-x', '/tmp/T/bridge-tool-Ab12Cd/screen.png']) && !A('screencapture', ['-x', '/tmp/T/bridge-tool-Ab12Cd/screen.png']) && !A('screencapture', ['-i', '-x', '/tmp/elsewhere.png']) && !A('bridgecapture', ['list']) && !A('bridgecapture', ['stream', 'screen:1']) && !A('sh', ['-c', 'x']), 'screencapture: the picker into a tool\'s own file only; bridgecapture never from the server; nothing else')
  // The call apps the app lets callwatch look at are the server's (server/calls.js APPS), by the same names.
  const callsSrc = fs.readFileSync(path.join(ROOT, 'server', 'calls.js'), 'utf8')
  const pairs = [...callsSrc.slice(callsSrc.indexOf('const APPS = ['), callsSrc.indexOf(']\nexport const BROWSERS')).matchAll(/\['([^']+)', '([^']+)'\]/g)].map((m) => [m[1], m[2]])
  const ids = pairs.map((x) => x[0])
  ok(ids.length > 10 && ids.length === lib.CALL_APPS.size && pairs.every(([x, n]) => lib.CALL_APPS.get(x) === n), 'the call apps the app allows are exactly the server\'s, by the same names', { server: ids.length, app: lib.CALL_APPS.size })
} catch (e) { ok(false, `routing and the server's allow-list crashed: ${e.stack}`) }
if (IS_WIN) skip('handing over, with a stand-in helper', 'its stand-in is a shell script here')
else {
  try {
    // While Bridge AI itself still has Accessibility and Bridge AI Screen hasn't: pasting runs as the
    // app's own (the tool's own file), so it goes on working; Bridge AI Screen's, once it has it.
    process.env.BRIDGESCREEN_TEST_STATUS = 'screen'
    let mine = { accessibility: true }
    const h = lib.create({ bin: () => standInBin(), platform: 'darwin', own: () => mine, toolFile: (n) => path.join(TOOLS, n) })
    const a = await h.run('bridgekeys', ['paste'], { input: 'x\n' })
    const b = await h.run('bridgekeys', ['hotkey', '49', '256'], { input: '' })
    const al = await h.allowed(['accessibility', 'post'])
    mine = {}
    const c = await h.run('bridgekeys', ['paste'], { input: 'x\n' })
    // (Bridge AI Screen allowed it since: a helper that says so, started again.)
    process.env.BRIDGESCREEN_TEST_STATUS = 'screen,accessibility'
    mine = { accessibility: true }
    await h.restart()
    const d = await h.run('bridgekeys', ['paste'], { input: 'x\n' })
    ok(a.via === 'own' && /args: paste/.test(a.stdout) && b.via === 'helper' && al.any && !al.helper && al.own && c.via === 'helper' && d.via === 'helper', 'handing over: a paste runs as the app\'s own while only Bridge AI has Accessibility, Bridge AI Screen\'s once it has it (or once Bridge AI hasn\'t); one needing nothing always Bridge AI Screen\'s', { a: a.via, b: b.via, c: c.via, d: d.via, al })
    h.stop()
  } catch (e) { ok(false, `handing over crashed: ${e.stack}`) } finally { process.env.BRIDGESCREEN_TEST_STATUS = 'screen,accessibility' }
}

// ---------- Bridge AI Screen checked before it's used, and something stopping it said ----------
if (IS_WIN) skip('Bridge AI Screen checked, and its trouble said', 'its stand-in is a shell script here')
else {
  try {
    // Its file (its app) before it's started, its process once it says it's ready: either not as
    // built, and it isn't used.
    const asked = []
    const troubles = []
    const unsignedFile = lib.create({ bin: () => standInBin(), platform: 'darwin', verify: async (o) => { asked.push(o); return !o.file }, onTrouble: (st) => troubles.push(st.trouble?.why) })
    ok(await unsignedFile.start() === false && unsignedFile.state().error === 'unsigned' && asked.length === 1 && asked[0].file && troubles.join() === 'unsigned' && /isn't the one built with this Bridge AI/.test(unsignedFile.state().trouble?.said), 'its app not signed as this Bridge AI: never started, and said (as trouble)', { st: unsignedFile.state(), asked })
    const seenPid = []
    const unsignedProc = lib.create({ bin: () => standInBin(), platform: 'darwin', verify: async (o) => { if (o.pid) { seenPid.push(o.pid); return false } return true } })
    ok(await unsignedProc.start() === false && unsignedProc.state().error === 'unsigned' && Number.isInteger(seenPid[0]) && !!(await until(() => !alive(seenPid[0]), 3000, 50)), 'its running process not as built (swapped in after the check of its file): killed before it\'s told anything but hello, never used', { st: unsignedProc.state(), seenPid })
    const both = []
    const signed = lib.create({ bin: () => standInBin(), platform: 'darwin', verify: async (o) => { both.push(o.file ? 'file' : 'pid'); return true } })
    ok(await signed.start() === true && both.join() === 'file,pid' && (await signed.run('callwatch', ['screen'])).stdout.trim() === '{"allowed":true}', 'as built: its app, then its running process, checked; then used', both)
    signed.stop()
    // Stopped by something else: said, each time; stopped by the app: nothing said.
    const said = []
    const h = lib.create({ bin: () => standInBin(), platform: 'darwin', onTrouble: (st) => said.push(st.trouble) })
    await h.start()
    process.kill(h.state().pid, 'SIGKILL')
    await until(() => said.length >= 1, 3000, 50)
    await h.start()
    process.kill(h.state().pid, 'SIGKILL')
    await until(() => said.length >= 2, 3000, 50)
    ok(said.length === 2 && said[1].n === 2 && said[1].why === 'stopped' && /Something other than Bridge AI stopped Bridge AI Screen/.test(h.state().trouble?.said), 'stopped by something other than the app: said each time, with how often lately (the app makes that a card and a notification)', said)
    await h.start()
    h.stop()
    await sleep(300)
    ok(said.length === 2, 'stopped by the app itself: nothing said')
    const crashing = []
    const c = lib.create({ bin: () => standInBin('parent'), platform: 'darwin', onTrouble: (st) => crashing.push(st.trouble.why) })
    await c.start()
    await until(() => crashing.length >= 1, 3000, 50)
    ok(crashing[0] === 'parent', 'one that can\'t start: said too', crashing)
    const quiet = []
    await lib.create({ bin: () => null, platform: 'darwin', onTrouble: () => quiet.push(1) }).start()
    await lib.create({ bin: () => { throw Object.assign(new Error('second'), { code: 'second' }) }, platform: 'darwin', onTrouble: () => quiet.push(1) }).start()
    ok(!quiet.length, 'none in this build, or a second copy: not trouble')
    // Handed for good: never run as the app's own again, Bridge AI Screen down or not (main.js's
    // own() leaves a handed one out).
    let mine = { accessibility: true }
    const down = lib.create({ bin: () => standInBin('parent'), platform: 'darwin', own: () => mine, toolFile: (n) => path.join(TOOLS, n) })
    const a = await down.run('bridgekeys', ['paste'], { input: 'x\n' })
    mine = { accessibility: false }
    const b = await down.run('bridgekeys', ['paste'], { input: 'x\n' })
    ok(a.via === 'own' && b.via !== 'own' && b.error?.code === 'EHELPER', 'with Bridge AI Screen down, a run goes as the app\'s own only while that one isn\'t handed yet; handed, it fails and says why', { a: a.via, b: b.via, e: b.error?.message })
  } catch (e) { ok(false, `checking Bridge AI Screen crashed: ${e.stack}`) }
}

// ---------- a second copy (screenhelper.js secondCopy) ----------
try {
  const home = os.userInfo().homedir
  const ud = path.join(home, 'Library', 'Application Support', 'Bridge AI')
  const S = (env, userData = ud) => lib.secondCopy({ env, home, userData })
  ok(!S({ HOME: home }) && S({ HOME: home, BRIDGE_HOME: '/tmp/x' }) && S({ HOME: home, BRIDGE_PORT: '7999' }) && S({ HOME: '/tmp/h' }) && S({ HOME: home, CFFIXED_USER_HOME: '/tmp/h' }) && !S({ HOME: home, CFFIXED_USER_HOME: home }) && S({ HOME: home }, '/tmp/h/Library/Application Support/Bridge AI') && S({}) && lib.secondCopy({ env: { HOME: home }, home: null, userData: ud }), 'a second copy: a data folder or port of its own, or a home other than the account\'s own (HOME, CFFIXED_USER_HOME, its profile elsewhere), from macOS\'s user database, never the environment')
  ok(/const SECOND_COPY = app\.isPackaged && IS_MAC_APP && screenHelper\.secondCopy\(\{ env: process\.env, home: ACCOUNT_HOME/.test(fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')) && /os\.userInfo\(\)\.homedir/.test(fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')), 'the app decides it so')
} catch (e) { ok(false, `secondCopy crashed: ${e.stack}`) }

// ---------- control from your devices is the app's own (remote.js) ----------
try {
  const remoteLib = require(path.join(ROOT, 'desktop', 'remote.js'))
  const make = (kept) => {
    let v = kept
    const sets = []
    const r = remoteLib.create({ BrowserWindow: class { }, nativeTheme: {}, URL_BASE: 'http://127.0.0.1:9', preload: '', fetch: async () => ({}), platform: 'darwin', keyFor: () => null, desktopCapturer: { getSources: async () => [] }, systemPreferences: { getMediaAccessStatus: () => 'granted', isTrustedAccessibilityClient: () => false }, screen: { getAllDisplays: () => [], getPrimaryDisplay: () => ({}) }, session: {}, controlKept: { get: () => v, set: (on) => { v = on; sets.push(on) } } })
    return { r, sets, now: () => v }
  }
  const off = make(false)
  off.r.onEvent({ t: 'control', on: true })
  const on = make(false)
  on.r.setControl(true)
  on.r.onEvent({ t: 'control', on: false })
  const first = make(undefined)
  first.r.onEvent({ t: 'control', on: true })
  first.r.onEvent({ t: 'control', on: false })
  first.r.onEvent({ t: 'control', on: true })
  const kept = make(true)
  ok(off.r.controlOn() === false && on.sets.join() === 'true,false' && on.r.controlOn() === false && first.sets.join() === 'true,false' && first.r.controlOn() === false && kept.r.controlOn() === true, 'the server saying control is on doesn\'t turn it on for the app; the app\'s own window does (kept sealed), and the server saying it\'s off turns it off; with nothing kept yet (the first run that keeps it), the server\'s word is taken once', { off: off.r.controlOn(), on: on.sets, first: first.sets })
} catch (e) { ok(false, `remote.js control crashed: ${e.stack}`) }

// ---------- the server's pipe, through the app ----------
// The server (server/screenhelper.js, in a program of its own here) with fd 4, the other end in the
// app's relay to a stand-in helper.
// Which descriptors past stdio a shell started from there has open.
const FD_PROBE = 'for f in 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25; do if { true >&$f; } 2>/dev/null; then printf "%s," $f; fi; done'
const serverScript = (body) => {
  const f = path.join(DIR, `server-${Math.random().toString(36).slice(2, 8)}.mjs`)
  fs.writeFileSync(f, `import { spawnSync } from 'node:child_process'
const had = process.env.BRIDGE_SCREEN_FD
const m = await import(${JSON.stringify(path.join(ROOT, 'server', 'screenhelper.js'))})
const out = { had, left: process.env.BRIDGE_SCREEN_FD ?? null, via: m.via() }
const exec = (tool, args, o = {}) => new Promise((resolve) => m.execTool(tool, args, o, (err, stdout) => resolve({ err: err ? { code: err.code, message: err.message } : null, stdout })))
${body}
console.log(JSON.stringify(out))
process.exit(0)
`)
  return f
}
if (!IS_MAC) skip('the server\'s pipe to Bridge AI Screen, through the app', 'macOS only')
else {
  try {
    const h = lib.create({ bin: () => standInBin(), platform: 'darwin' })
    // The app's own tool on channel 1, so the server's channel 1 is another.
    const mine = h.spawn('bridgekeys', ['wait'])
    await until(() => mine.pid, 5000, 50)
    const f = serverScript(`
out.screen = await exec('callwatch', ['screen'], { direct: '/nowhere/callwatch', timeout: 5000 })
out.refused = await exec('sh', ['-c', 'echo no'], { direct: '/bin/sh', timeout: 5000 })
out.capture = await exec('bridgecapture', ['list'], { direct: '/nowhere', timeout: 5000 })
out.paste = await exec('bridgekeys', ['paste'], { direct: '/nowhere', timeout: 5000, input: 'x' })
out.status = await m.screenStatus()
out.childFds = spawnSync('/bin/sh', ['-c', ${JSON.stringify(FD_PROBE)}], { encoding: 'utf8' }).stdout
out.childEnv = spawnSync('/usr/bin/env', [], { encoding: 'utf8' }).stdout.includes('BRIDGE_SCREEN_FD')
const long = m.spawnTool('bridgekeys', ['control'], { direct: '/nowhere' })
await new Promise((r) => long.on('spawn', r))
out.longPid = long.pid
`)
    const child = spawn(process.execPath, [f], { stdio: ['ignore', 'pipe', 'inherit', 'ignore', 'pipe'], env: { ...process.env, BRIDGE_SCREEN_FD: '4' } })
    h.relay(child.stdio[4], { controlOn: () => true })
    const res = await text(child)
    let j = null
    try { j = JSON.parse(res.out.trim().split('\n').pop()) } catch { /* below */ }
    ok(j?.had === '4' && j.left === null && j.via === 'relay', 'the server takes the pipe over as it loads, and it\'s gone from its environment', j)
    ok(j?.screen?.stdout?.trim() === '{"allowed":true}' && !j.screen.err, 'a tool the server runs (callwatch screen) runs through the app, as Bridge AI Screen\'s, never its own file', j?.screen)
    ok(j?.refused?.err && j.refused.stdout === '' && j?.capture?.err && /never takes the screen/.test(j.capture.err.message) && j?.paste?.err && !j.paste.stdout, 'what the server\'s features don\'t run is refused by the app, nothing run: another program, the screen\'s pictures, a paste', { refused: j?.refused, capture: j?.capture, paste: j?.paste })
    ok(j?.status?.screen === true && j.status.accessibility === true, 'what macOS lets Bridge AI Screen do, asked through the app', j?.status)
    const base = spawnSync(process.execPath, ['-e', `process.stdout.write(require('node:child_process').spawnSync('/bin/sh', ['-c', ${JSON.stringify(FD_PROBE)}], { encoding: 'utf8' }).stdout)`], { encoding: 'utf8' }).stdout
    ok(typeof j?.childFds === 'string' && j.childFds === base && j.childEnv === false, 'no program the server starts has the pipe, nor its number', { fds: j?.childFds, base, env: j?.childEnv })
    ok(Number.isInteger(j?.longPid) && !!(await until(() => !alive(j.longPid), 5000, 100)), 'the server gone (its pipe closed): whatever it ran through the app is stopped', j?.longPid)
    ok(alive(mine.pid), 'and the app\'s own tools carry on (their channels are the app\'s own)')
    mine.kill('SIGKILL')
    // Control from your devices off here: the server can't press keys.
    const off = serverScript(`out.control = await exec('bridgekeys', ['control'], { direct: '/nowhere', timeout: 5000, input: '' })`)
    const c2 = spawn(process.execPath, [off], { stdio: ['ignore', 'pipe', 'inherit', 'ignore', 'pipe'], env: { ...process.env, BRIDGE_SCREEN_FD: '4' } })
    h.relay(c2.stdio[4], { controlOn: () => false })
    let k2 = null
    try { k2 = JSON.parse((await text(c2)).out.trim().split('\n').pop()) } catch { /* below */ }
    ok(k2?.control?.err && /control from your devices is off/.test(k2.control.err.message), 'with control from your devices off here, the server\'s bridgekeys control is refused', k2)
    h.stop()
    // A server inside the app without the pipe: never runs them as itself.
    const g = serverScript(`
out.screen = await exec('callwatch', ['screen'], { direct: ${JSON.stringify(path.join(TOOLS, 'callwatch'))}, timeout: 5000 })
out.status = await m.screenStatus()
`)
    const bad = spawnSync(process.execPath, [g], { encoding: 'utf8', env: { ...process.env, BRIDGE_SCREEN_FD: '97' } })
    let k = null
    try { k = JSON.parse(bad.stdout.trim().split('\n').pop()) } catch { /* below */ }
    ok(k?.via === 'none' && k.screen?.err?.code === 'EHELPER' && /isn't connected/.test(k.screen.err.message) && !k.screen.stdout && k.status === null, 'given a pipe it can\'t take: nothing runs at all (not the tool\'s own file, as Bridge AI\'s), and it says why', k)
    const direct = spawnSync(process.execPath, [serverScript(`out.screen = await exec('callwatch', ['screen'], { direct: ${JSON.stringify(path.join(TOOLS, 'callwatch'))}, timeout: 5000 })`)], { encoding: 'utf8', env: { ...process.env, BRIDGE_SCREEN_FD: '' } })
    let d = null
    try { d = JSON.parse(direct.stdout.trim().split('\n').pop()) } catch { /* below */ }
    ok(d?.via === 'direct' && d.screen?.stdout?.trim() === '{"allowed":true}', 'a server run from source (Node, no app): the tool\'s own file, as before', d)
  } catch (e) { ok(false, `the server's pipe crashed: ${e.stack}`) }
}

// ---------- the real helper ----------
const hasSwift = IS_MAC && spawnSync('swiftc', ['--version']).status === 0
if (!IS_MAC) skip('native/bridgescreen', 'macOS only')
else if (!hasSwift && !process.env.CI) skip('native/bridgescreen', 'no swiftc here (Xcode\'s command line tools)')
else {
  const nb = path.join(DIR, 'bin')
  const built = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'calltap.js'), nb, '--only', 'bridgescreen', '--strict'], { encoding: 'utf8' })
  const appDir = path.join(nb, 'Bridge AI Screen.app')
  const macos = path.join(appDir, 'Contents', 'MacOS')
  const exe = path.join(macos, 'Bridge AI Screen')
  const plist = (k) => spawnSync('plutil', ['-extract', k, 'raw', '-o', '-', path.join(appDir, 'Contents', 'Info.plist')], { encoding: 'utf8' }).stdout.trim()
  const sig = spawnSync('codesign', ['-dv', appDir], { encoding: 'utf8' }).stderr
  const archs = fs.existsSync(exe) ? spawnSync('lipo', ['-archs', exe], { encoding: 'utf8' }).stdout.trim() : ''
  ok(built.status === 0 && fs.existsSync(exe) && plist('CFBundleIdentifier') === 'dev.bridge-ai.app.screen' && plist('CFBundleExecutable') === 'Bridge AI Screen' && plist('LSUIElement') === 'true' && /arm64/.test(archs) && /x86_64/.test(archs), 'Bridge AI Screen.app builds: an app of its own (dev.bridge-ai.app.screen), no Dock icon, for Apple silicon and Intel', { built: built.stdout + built.stderr, archs })
  const toolSigs = ['bridgekeys', 'callwatch', 'bridgecapture'].map((t) => spawnSync('codesign', ['-dv', path.join(macos, t)], { encoding: 'utf8' }).stderr)
  const deep = spawnSync('codesign', ['--verify', '--strict', '--deep', appDir], { encoding: 'utf8' })
  ok(/Identifier=dev\.bridge-ai\.app\.screen/.test(sig) && /flags=0x[0-9a-f]*\(adhoc,runtime\)/.test(sig) && /Format=app bundle/.test(sig) && toolSigs.every((x, i) => new RegExp(`Identifier=${['bridgekeys', 'callwatch', 'bridgecapture'][i]}\\n`).test(x) && /runtime/.test(x)) && deep.status === 0, 'signed as an app here (ad hoc, the hardened runtime), its tools inside it (Contents/MacOS), each signed with its name, all under its seal', { sig, toolSigs, deep: deep.stderr })
  // Its stand-in tools (the test build's BRIDGESCREEN_TOOLS), and bridgecapture always made up.
  const realTools = path.join(DIR, 'real-tools')
  fs.mkdirSync(realTools, { recursive: true })
  for (const name of Object.keys(scripts)) { fs.copyFileSync(path.join(TOOLS, name), path.join(realTools, name)); fs.chmodSync(path.join(realTools, name), 0o755) }
  fs.writeFileSync(path.join(realTools, 'bridgecapture'), `#!/bin/sh\nexec "${path.join(macos, 'bridgecapture')}" "$@" --test\n`, { mode: 0o755 })
  const env0 = { ...process.env }
  process.env.BRIDGESCREEN_TOOLS = realTools
  process.env.SCREEN_HELPER_TEST_SECRET = 'not for the tools'
  // The helper started with stdio of the test's choosing, and what it says: { lines, code }.
  const raw = async (send, { stdio = ['pipe', 'pipe', 'ignore'], wait = 5000, env = process.env } = {}) => {
    const p = spawn(exe, [], { stdio, env })
    const lines = []
    let b = ''
    p.stdout?.on('data', (d) => { b += d; for (let i = b.indexOf('\n'); i >= 0; i = b.indexOf('\n')) { try { lines.push(JSON.parse(b.slice(0, i))) } catch { lines.push(b.slice(0, i)) } b = b.slice(i + 1) } })
    const closed = new Promise((rs) => p.on('close', (code) => rs(code)))
    for (const x of send(p)) p.stdin?.write(`${typeof x === 'string' ? x : JSON.stringify(x)}\n`)
    const code = await Promise.race([closed, sleep(wait).then(() => { p.stdin?.end(); return closed })])
    return { lines, code }
  }
  try {
    const h = lib.create({ bin: () => exe, platform: 'darwin' })
    ok(await h.start() === true && h.state().ready && ['already', 'exec', 'child'].includes(h.state().how), 'the test build starts: the app\'s hello first, then ready, its own responsible process (macOS\'s responsibility_spawnattrs_setdisclaim)', h.state())
    const st = await h.status()
    ok(st?.screen === true && st.accessibility === true && st.listen === false, 'status: the test build\'s stand-in answers (it never looks at this Mac\'s own)', st)
    const c = h.spawn('bridgekeys', ['paste', '--pid', '7'])
    const got = text(c)
    const err = []
    c.stderr.on('data', (d) => err.push(String(d)))
    c.stdin.end('one\ntwo\n')
    const r = await got
    ok(r.out === 'args: paste --pid 7\ngot one\ngot two\n' && err.join('') === 'bye\n' && r.code === 3, 'a tool through the real helper (started suspended, then let go): arguments, stdin, stdout, stderr and exit', { r, err })
    const envOut = await h.run('callwatch', ['env'])
    let toolEnv = {}
    try { toolEnv = JSON.parse(envOut.stdout) } catch { /* below */ }
    ok(toolEnv.PATH === '/usr/bin:/bin:/usr/sbin:/sbin' && toolEnv.HOME === process.env.HOME && !('SCREEN_HELPER_TEST_SECRET' in toolEnv) && !('BRIDGESCREEN_TOOLS' in toolEnv) && !Object.keys(toolEnv).some((k) => k.startsWith('BRIDGE')), 'a tool gets where you are and the language, nothing else of the app\'s environment', Object.keys(toolEnv))
    const long = h.spawn('bridgekeys', ['wait'])
    await until(() => long.pid, 5000, 50)
    const ended = new Promise((resolve) => long.on('exit', (code, signal) => resolve({ code, signal })))
    long.kill('SIGTERM')
    ok((await ended).signal === 'SIGTERM' && !alive(long.pid), 'kill: stopped, and said')
    // What it refuses itself (sent past the app's own check, as a changed app might).
    const no = await raw((p) => [{ t: 'hello', pid: p.pid },
      { t: 'spawn', ch: 1, tool: 'sh', args: [] },
      { t: 'spawn', ch: 2, tool: '../real-tools/bridgekeys', args: [] },
      { t: 'spawn', ch: 3, tool: 'screencapture', args: ['-x', '/tmp/whole-screen.png'] },
      { t: 'spawn', ch: 4, tool: 'screencapture', args: ['-i', '-c'] },
      { t: 'spawn', ch: 5, tool: 'screencapture', args: ['-i', '-x', 'relative.png'] },
      { t: 'spawn', ch: 6, tool: 'screencapture', args: ['-i', '-l', '42', '/tmp/a-window.png'] },
      { t: 'spawn', ch: 7, tool: 'bridgekeys', args: [7] },
      'not json',
      { t: 'whatever' },
    ], { wait: 1500 })
    const errs = no.lines.filter((x) => x.t === 'spawn-error').map((x) => x.ch).join()
    ok(no.lines[0]?.t === 'ready' && errs === '1,2,3,4,5,6,7' && no.lines.some((x) => x.t === 'bad' && /JSON/.test(x.why)) && no.lines.some((x) => x.t === 'bad' && /unknown/.test(x.why)) && !no.lines.some((x) => x.t === 'spawned'), 'the helper itself refuses: any other program or a path, macOS\'s screencapture but as the picker you drag on (no whole screen, no window, no clipboard, a file named whole), arguments that aren\'t text, and what isn\'t its words', no.lines)
    // Who it answers: the app at the other end of its own pipes, named first.
    const file = path.join(DIR, 'stdin.txt')
    fs.writeFileSync(file, '{"t":"hello","pid":1}\n{"t":"ping","n":1}\n')
    const fifo = await raw(() => [], { stdio: [fs.openSync(file, 'r'), 'pipe', 'ignore'], wait: 3000 })
    ok(fifo.code === 2 && fifo.lines.length === 1 && fifo.lines[0].error === 'parent', 'its stdin a file (as a FIFO or a file a program hands it would be), not the app\'s pipe: refused before anything, "parent"', fifo)
    const wrong = await raw((p) => [{ t: 'hello', pid: p.pid + 1 }, { t: 'spawn', ch: 1, tool: 'bridgekeys', args: ['x'] }], { wait: 3000 })
    const notJson = await raw(() => ['{"t":"spawn","ch":1,"tool":"bridgekeys","args":["x"]}'], { wait: 3000 })
    ok(wrong.code === 5 && wrong.lines.length === 1 && wrong.lines[0].error === 'hello' && notJson.code === 5 && notJson.lines[0]?.error === 'hello', 'the app\'s first line must name the very process it started: another pid, or a request first, and it exits saying "hello", nothing run', { wrong, notJson })
    const t0 = Date.now()
    const quiet = await raw(() => [], { wait: 15000 })
    ok(quiet.code === 5 && quiet.lines[0]?.error === 'hello' && Date.now() - t0 < 14000, 'nothing heard within 10 seconds: it exits, "hello"', { quiet, ms: Date.now() - t0 })
    // Gone with its stdin (the app let it go), and its tools with it.
    const waiting = h.spawn('bridgekeys', ['wait'])
    await until(() => waiting.pid, 5000, 50)
    const hp = h.state().pid
    h.stop()
    ok(!!(await until(() => !alive(hp) && !alive(waiting.pid), 5000, 100)), 'the app lets it go: it exits, and its tools with it')
    // Gone with the app that started it: an app (a program here) that goes away without a word.
    const mid = spawn(process.execPath, ['-e', `const c = require('child_process').spawn(${JSON.stringify(exe)}, [], { stdio: ['pipe', 'pipe', 'ignore'] }); c.stdin.write(JSON.stringify({ t: 'hello', pid: c.pid }) + '\\n'); c.stdout.once('data', () => console.log(c.pid)); setInterval(() => {}, 1000)`], { stdio: ['ignore', 'pipe', 'ignore'] })
    const midPid = await new Promise((resolve) => mid.stdout.once('data', (d) => resolve(Number(String(d).trim()))))
    process.kill(mid.pid, 'SIGKILL')
    ok(Number.isInteger(midPid) && !!(await until(() => !alive(midPid), 5000, 100)), 'the app that started it gone (killed): it exits within a few seconds', midPid)
    // Its own responsible process however macOS makes it so; never runs otherwise.
    for (const [own, how] of [['exec', 'exec'], ['child', 'child']]) {
      process.env.BRIDGESCREEN_TEST_OWN = own
      const x = lib.create({ bin: () => exe, platform: 'darwin' })
      const okx = await x.start()
      const echo = okx ? await x.run('callwatch', ['screen']) : null
      ok(okx && x.state().how === how && echo?.stdout.trim() === '{"allowed":true}', `its own once ${how === 'exec' ? 'run again in place with macOS\'s setting' : 'run as a child of its own with it (in place didn\'t do it), the app\'s hello naming its parent'}: ready, and its tools run`, { st: x.state(), echo })
      x.stop()
    }
    process.env.BRIDGESCREEN_TEST_OWN = 'never'
    const never = lib.create({ bin: () => exe, platform: 'darwin' })
    ok(await never.start() === false && never.state().error === 'not-own', 'never its own (macOS didn\'t take the setting): it doesn\'t run at all, rather than as Bridge AI\'s', never.state())
    delete process.env.BRIDGESCREEN_TEST_OWN

    // Its tools, as they were when it started: each one's code pinned then (its own app checked
    // against its seal first), and a tool's running code checked before it runs (started suspended).
    const pinDir = path.join(DIR, 'pin-tools')
    fs.rmSync(pinDir, { recursive: true, force: true })
    fs.mkdirSync(pinDir)
    for (const t of ['bridgekeys', 'bridgecapture']) fs.copyFileSync(path.join(macos, t), path.join(pinDir, t))
    fs.copyFileSync('/bin/echo', path.join(pinDir, 'callwatch')) // (a program signed by someone, under the name)
    for (const t of ['bridgekeys', 'bridgecapture', 'callwatch']) fs.chmodSync(path.join(pinDir, t), 0o755)
    process.env.BRIDGESCREEN_TOOLS = pinDir
    process.env.BRIDGESCREEN_TEST_PIN = '1'
    const pinned = lib.create({ bin: () => exe, platform: 'darwin' })
    const good = await pinned.run('bridgecapture', ['list', '--test'])
    const named = await pinned.run('callwatch', ['screen'])
    fs.copyFileSync(path.join(macos, 'bridgekeys'), path.join(pinDir, 'bridgecapture.new'))
    fs.renameSync(path.join(pinDir, 'bridgecapture.new'), path.join(pinDir, 'bridgecapture')) // (swapped after it started)
    const swapped = await pinned.run('bridgecapture', ['list', '--test'])
    ok(/"screens"/.test(good.stdout) && !good.error, 'a tool as it was when the helper started: run', good)
    ok(named.error && /isn't the program built with Bridge AI Screen/.test(named.error.message) && !named.stdout, 'a program under a tool\'s name that isn\'t it (its own identifier): killed before it runs anything', named)
    ok(swapped.error && /isn't the program built with Bridge AI Screen/.test(swapped.error.message) && !swapped.stdout, 'a tool swapped for another program after the helper started: killed before it runs anything', swapped)
    pinned.stop()
    delete process.env.BRIDGESCREEN_TEST_PIN
    delete process.env.BRIDGESCREEN_TOOLS
    // Its own app changed (a tool in it replaced) before it starts: it doesn't run.
    const copy = path.join(DIR, 'changed', 'Bridge AI Screen.app')
    fs.rmSync(path.dirname(copy), { recursive: true, force: true })
    fs.mkdirSync(path.dirname(copy), { recursive: true })
    fs.cpSync(appDir, copy, { recursive: true, verbatimSymlinks: true })
    fs.copyFileSync('/bin/echo', path.join(copy, 'Contents', 'MacOS', 'callwatch'))
    const broken = lib.create({ bin: () => path.join(copy, 'Contents', 'MacOS', 'Bridge AI Screen'), platform: 'darwin' })
    ok(await broken.start() === false && broken.state().error === 'changed', 'its own app no longer matching its seal (a tool in it replaced): it doesn\'t run, and says so', broken.state())
    const sealed = lib.create({ bin: () => exe, platform: 'darwin' })
    const inBundle = await sealed.run('bridgecapture', ['list', '--test'])
    ok(/"screens"/.test(inBundle.stdout), 'as built, its tools run from inside its own app', inBundle)
    sealed.stop()
    process.env.BRIDGESCREEN_TOOLS = realTools

    // The screen, through it (desktop/remote.js, a Mac with this helper): listed, a still of each
    // screen, and a screen as H.264 (or JPEG pictures) to the capture window while a session needs it.
    const remoteLib = require(path.join(ROOT, 'desktop', 'remote.js'))
    const hr = lib.create({ bin: () => exe, platform: 'darwin' })
    const captured = []
    const own = []
    const handlers = {}
    const ipc = { handle: (n, fn) => { handlers[n] = fn }, on: (n, fn) => { handlers[n] = fn } }
    const displays = [{ id: 1, label: 'Built-in Retina Display', internal: true, scaleFactor: 2, size: { width: 1280, height: 800 }, bounds: { x: 0, y: 0, width: 1280, height: 800 } }, { id: 2, label: 'LG UltraFine', scaleFactor: 1, size: { width: 1920, height: 1080 }, bounds: { x: 1280, y: 0, width: 1920, height: 1080 } }]
    const wcOf = () => { const sent = []; return { sent, on() {}, removeListener() {}, isDestroyed: () => false, send: (ch, m) => sent.push({ ch, m }), loadURL: async () => {} } }
    class Win { constructor() { this.webContents = wcOf(); this.webContents.on = () => {} } on() {} once() {} isDestroyed() { return false } destroy() {} loadURL() { return Promise.resolve() } setAlwaysOnTop() {} setVisibleOnAllWorkspaces() {} showInactive() {} }
    const mainWc = wcOf()
    const rem = remoteLib.create({
      BrowserWindow: Win, nativeTheme: {}, URL_BASE: 'http://127.0.0.1:9', preload: '', fetch: async () => ({}), platform: 'darwin', keyFor: () => null,
      desktopCapturer: { getSources: async (o) => { captured.push(o); return [] } },
      systemPreferences: { getMediaAccessStatus: (k) => { own.push(k); return 'granted' }, isTrustedAccessibilityClient: () => { own.push('ax'); return true } },
      screen: { getAllDisplays: () => displays, getPrimaryDisplay: () => displays[0] },
      session: {}, helper: hr, ipc, listMs: 8000, mayStream: (wc) => wc === mainWc,
    })
    const s = await rem.sources()
    ok(s.permission === 'ok' && s.sources.length === 3 && s.sources[0].id === 'screen:1' && s.sources[0].name === 'Built-in Retina Display' && s.sources[0].w === 2560 && s.sources[0].primary && s.sources[1].name === 'LG UltraFine' && s.sources[2].kind === 'window' && s.sources[2].name === 'Test Window', 'the screens and windows, from Bridge AI Screen: each screen by its display\'s name, at its pixels', s)
    const th = await rem.thumbs()
    ok(th.length === 2 && th.every((x) => /^data:image\/jpeg;base64,\/9j\//.test(x.data)), 'a still of each screen, as a JPEG', th.map((x) => x.id))
    const stranger = wcOf()
    const refused = await handlers['bridge:remote-stream']({ sender: stranger }, { id: 'screen:1', w: 640, h: 400, fps: 10 })
    ok(refused?.error === 'refused' && !rem.streams(), 'a page that isn\'t the capture window, with no session going on, can\'t take the screen', refused)
    rem.onEvent({ t: 'need-capture', token: 'tok' })
    const cap = rem.windows()[0]?.webContents
    const started = await handlers['bridge:remote-stream']({ sender: cap }, { id: 'screen:1', w: 3840, h: 2400, fps: 30 })
    await until(() => cap.sent.filter((x) => x.m?.kind === 'chunk').length >= 5, 5000, 50)
    const got264 = cap.sent.filter((x) => x.ch === 'bridge:remote-frame')
    const cfg = got264.find((x) => x.m.kind === 'config')?.m
    const chunks = got264.filter((x) => x.m.kind === 'chunk').map((x) => x.m)
    ok(started?.codec === 'h264' && started.w === 3840 && started.h === 2400 && /^avc1\.64/.test(cfg?.codec || '') && cfg.description?.length > 8 && chunks[0]?.key === true && chunks.every((c, i) => !i || c.ts >= chunks[i - 1].ts) && chunks.every((c) => c.data.length > 0), 'the capture window, while a session needs it: the screen as H.264 from the Mac\'s own encoder, at 4K, its settings (avcC) first, a key frame first, then frames in time', { started, codec: cfg?.codec, chunks: chunks.length })
    for (let i = 0; i < 60; i++) handlers['bridge:remote-frame-done']({ sender: cap }, started.sid)
    await handlers['bridge:remote-stream-stop']({ sender: cap }, started.sid)
    ok(!!(await until(() => rem.streams() === 0, 3000, 50)) && cap.sent.some((x) => x.ch === 'bridge:remote-frame-end'), 'let go: it stops, and the page is told', rem.streams())
    const jp = await handlers['bridge:remote-stream']({ sender: cap }, { id: 'screen:1', w: 640, h: 400, fps: 10, codec: 'jpeg' })
    const n0 = cap.sent.length
    await until(() => cap.sent.length >= n0 + 2, 5000, 50)
    await sleep(500)
    const pics = cap.sent.slice(n0).filter((x) => x.ch === 'bridge:remote-frame')
    ok(jp?.codec === 'jpeg' && pics.length === 2 && pics.every((x) => x.m.kind === 'jpeg' && x.m.data[0] === 0xff && x.m.data[1] === 0xd8), 'asked for JPEG (a page that can\'t decode H.264): pictures, two on their way, then it waits for the page', { jp, pics: pics.length })
    handlers['bridge:remote-frame-done']({ sender: stranger }, jp.sid)
    await sleep(300)
    ok(cap.sent.slice(n0).filter((x) => x.ch === 'bridge:remote-frame').length === 2, 'another page can\'t ask for the next for it')
    await handlers['bridge:remote-stream-stop']({ sender: cap }, jp.sid)
    const watch = await handlers['bridge:remote-stream']({ sender: mainWc }, { id: 'screen:1', w: 1920, h: 1200, fps: 2 })
    ok(watch?.sid && watch.codec === 'h264', 'the page main.js lets (Watch a screen on macOS 14, while a meeting records) may take it too', watch)
    await handlers['bridge:remote-stream-stop']({ sender: mainWc }, watch.sid)
    const badId = await handlers['bridge:remote-stream']({ sender: cap }, { id: '../../etc', w: 10, h: 10 })
    ok(badId?.error === 'bad', 'only a screen or a window by its number', badId)
    ok(!captured.length && !own.includes('screen') && !own.includes('ax'), 'none of it through Chromium\'s capture as Bridge AI, nor by looking at Bridge AI\'s own Screen Recording', { captured, own })
    hr.stop()
  } catch (e) { ok(false, `the real helper crashed: ${e.stack}`) } finally {
    for (const k of Object.keys(process.env)) if (!(k in env0)) delete process.env[k]
    Object.assign(process.env, env0)
  }

  // Built for release: only the Bridge AI app at the other end of its pipes, and none of the test
  // build's ways in.
  const rb = path.join(DIR, 'release-bin')
  const rel = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'calltap.js'), rb, '--only', 'bridgescreen', '--strict', '--release'], { encoding: 'utf8' })
  const relExe = path.join(rb, 'Bridge AI Screen.app', 'Contents', 'MacOS', 'Bridge AI Screen')
  const said = fs.existsSync(relExe) ? spawnSync(relExe, [], { input: '{"t":"spawn","ch":1,"tool":"bridgekeys","args":["control"]}\n', encoding: 'utf8', timeout: 10000, env: { ...process.env, BRIDGESCREEN_TOOLS: TOOLS, BRIDGESCREEN_TEST_STATUS: 'screen', BRIDGESCREEN_TEST_OWN: 'exec', BRIDGESCREEN_TEST_PIN: '1' } }) : null
  const saidJ = (() => { try { return JSON.parse(said?.stdout || '') } catch { return null } })()
  ok(rel.status === 0 && said?.status === 2 && saidJ?.t === 'error' && saidJ.error === 'parent' && said.stdout.trim().split('\n').length === 1, 'built for release, it answers only the Bridge AI app: this test (a program that isn\'t, at the other end of its pipes) gets "parent", and nothing is run', { rel: rel.status, said: said?.stdout, code: said?.status })
  const strs = fs.existsSync(relExe) ? spawnSync('strings', [relExe], { encoding: 'utf8' }).stdout : ''
  const testStrs = fs.existsSync(path.join(DIR, 'bin', 'Bridge AI Screen.app', 'Contents', 'MacOS', 'Bridge AI Screen')) ? spawnSync('strings', [path.join(DIR, 'bin', 'Bridge AI Screen.app', 'Contents', 'MacOS', 'Bridge AI Screen')], { encoding: 'utf8' }).stdout : ''
  ok(/BRIDGESCREEN_TOOLS/.test(testStrs) && !/BRIDGESCREEN_TOOLS|BRIDGESCREEN_TEST_STATUS|BRIDGESCREEN_TEST_OWN|BRIDGESCREEN_TEST_PIN/.test(strs) && /responsibility_spawnattrs_setdisclaim/.test(strs) && /LOCAL_PEERTOKEN|getsockopt/.test(strs + spawnSync('nm', ['-u', relExe], { encoding: 'utf8' }).stdout), 'the release build has none of the test build\'s ways in (another folder of tools, made-up answers, no pinning): they aren\'t in it', { release: (strs.match(/BRIDGESCREEN_\w+/g) || []) })
  const relApp = lib.create({ bin: () => relExe, platform: 'darwin' })
  ok(await relApp.start() === false && relApp.state().error === 'parent', 'and the app says so, rather than run anything as Bridge AI', relApp.state())
}

// ---------- handing Bridge AI's own permissions over (owngrants.js) ----------
try {
  const grants = require(path.join(ROOT, 'desktop', 'owngrants.js'))
  // Bridge AI's own (o, and after a reset: after), Bridge AI Screen's (helper: null when it can't be
  // reached), and what's been handed for good (kept: the app's sealed state, here an object).
  const mk = ({ own: o = {}, after = null, helper = {}, kept = {} } = {}) => {
    const log = []
    return { log, kept, o: { id: 'dev.bridge-ai.app', own: async (x) => (x?.full ? (after || {}) : o), helper: async () => helper, tccutil: async (args) => { log.push(args.join(' ')); return true }, handed: () => (kept === 'all' ? 'all' : { ...kept }), hand: (g) => { kept[g] = 1 } } }
  }
  const seen = grants.newSeen()
  let x = mk({ own: { screen: true, accessibility: true, listen: true }, helper: {} })
  let r = await grants.check({ ...x.o, seen })
  ok(!x.log.length && r.pending.join() === 'screen,accessibility,listen' && r.said.length === 1 && r.said[0].kind === 'pending' && /Allow Bridge AI Screen/.test(r.said[0].title) && !Object.keys(x.kept).length, 'nothing handed yet, Bridge AI Screen hasn\'t them: Bridge AI keeps its own (nothing reset, so nothing stops working), and asks for Bridge AI Screen', { log: x.log, r })
  r = await grants.check({ ...x.o, seen })
  ok(!r.said.length && r.pending.length === 3, 'asked once a run, not again each look')
  x = mk({ own: { screen: true, accessibility: true, listen: true }, helper: { screen: true } })
  r = await grants.check({ ...x.o, seen })
  ok(x.log.join('|') === 'reset ScreenCapture dev.bridge-ai.app' && x.kept.screen && !x.kept.accessibility && r.pending.join() === 'accessibility,listen' && r.said.some((y) => y.kind === 'moved' && /Screen Recording moved to Bridge AI Screen/.test(y.title)), 'Bridge AI Screen seen holding Screen Recording: handed for good (kept sealed), Bridge AI\'s own taken off by its own bundle id, said; the rest kept until Bridge AI Screen has them', { log: x.log, kept: x.kept, r })
  // Handed for good: taken off whether Bridge AI Screen answers or not.
  const kept = { screen: 1, accessibility: 1, listen: 1 }
  x = mk({ own: { screen: true, accessibility: true, post: true, listen: true }, helper: null, kept })
  r = await grants.check({ ...x.o, seen })
  ok(x.log.join('|') === 'reset ScreenCapture dev.bridge-ai.app|reset Accessibility dev.bridge-ai.app|reset PostEvent dev.bridge-ai.app|reset ListenEvent dev.bridge-ai.app' && r.helperDown && !r.pending.length, 'once handed, Bridge AI\'s own is taken off at every look even when Bridge AI Screen can\'t be reached (stopped, its app changed, its permission reset): all four services', { log: x.log, r })
  x = mk({ own: { screen: false, accessibility: false, post: null, listen: null }, helper: { screen: true, accessibility: true }, kept: { screen: 1, accessibility: 1, listen: 1 } })
  r = await grants.check({ ...x.o, seen })
  ok(x.log.join('|') === 'reset Accessibility dev.bridge-ai.app|reset PostEvent dev.bridge-ai.app|reset ListenEvent dev.bridge-ai.app' && !r.said.some((y) => ['moved', 'again'].includes(y.kind)), 'posting keys and Input Monitoring that couldn\'t be read (own-access killed or not as built): taken as maybe on, and taken off, quietly', x.log)
  x = mk({ own: { screen: false, accessibility: false, post: false, listen: false }, helper: { screen: true, accessibility: true }, kept: { screen: 1, accessibility: 1, listen: 1 } })
  r = await grants.check({ ...x.o, seen })
  ok(!x.log.length && !r.said.length, 'all known to be off: nothing to take off, nothing said', x.log)
  x = mk({ own: { screen: true }, helper: { screen: true }, kept: { screen: 1 } })
  r = await grants.check({ ...x.o, seen })
  ok(x.log.join() === 'reset ScreenCapture dev.bridge-ai.app' && r.said[0]?.kind === 'again' && /took Screen Recording off itself/.test(r.said[0].title) && /which agents run as/.test(r.said[0].body), 'Screen Recording turned on for Bridge AI again: taken off again, said why', r)
  x = mk({ own: { post: true, listen: true }, helper: { accessibility: true }, kept: { accessibility: 1, listen: 1 } })
  r = await grants.check({ ...x.o, seen })
  ok(x.log.join('|') === 'reset Accessibility dev.bridge-ai.app|reset PostEvent dev.bridge-ai.app|reset ListenEvent dev.bridge-ai.app' && r.said.some((y) => y.kind === 'again'), 'all four looked at: posting keys and listening to them back on Bridge AI are taken off too', x.log)
  x = mk({ own: { screen: true }, after: { screen: true }, helper: { screen: true }, kept: { screen: 1 } })
  r = await grants.check({ ...x.o, seen })
  const r3 = await grants.check({ ...x.o, seen })
  ok(r.managed.join() === 'screen' && r.said.some((y) => y.kind === 'managed' && /profile/.test(y.title) && /dev\.bridge-ai\.app\.screen/.test(y.body)) && r3.managed.join() === 'screen' && !r3.said.length, 'still on after a reset (a profile allows it): said once, as a profile\'s, with what to ask for instead; not again', { r, r3 })
  x = mk({ own: { screen: false }, helper: { screen: false }, kept: { screen: 1 } })
  r = await grants.check({ ...x.o, seen })
  const r4 = await grants.check({ ...x.o, seen })
  ok(r.lost.join() === 'screen' && r.said.some((y) => y.kind === 'lost' && /no longer has Screen Recording/.test(y.title) && /doesn't use its own instead/.test(y.body)) && !r.pending.length && !r4.said.length, 'handed, and Bridge AI Screen no longer has it (turned off for it): off for both, said once, never Bridge AI\'s own instead', r)
  x = mk({ own: { screen: true }, helper: null })
  r = await grants.check({ ...x.o, seen })
  ok(!x.log.length && r.pending.join() === 'screen' && r.helperDown, 'not handed yet and Bridge AI Screen can\'t be reached: still the owner\'s choice to keep it (said as waiting, and the app says what\'s stopping Bridge AI Screen)', r)
  x = mk({ own: { screen: true, accessibility: true, listen: true }, helper: null, kept: 'all' })
  r = await grants.check({ ...x.o, seen })
  ok(x.log.length === 4 && r.handed.length === 3, 'the app\'s sealed state damaged or made up (all): every one taken off', x.log)
  x = mk({ own: { screen: true }, helper: { screen: true } })
  ok((await grants.check({ ...x.o, id: null, seen })).reset.length === 0 && !x.log.length, 'no bundle id (from source, Electron\'s own app): nothing touched')
  ok(!/readFileSync|writeFileSync/.test(fs.readFileSync(path.join(ROOT, 'desktop', 'owngrants.js'), 'utf8')) && !/own-grants\.json|OWN_SAID/.test(fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')), 'decided from what macOS says now and the app\'s sealed state, never a plain file')
  // bridgekeys own-access, run as the app's own: it answers only once the app has checked the
  // running process and says go; one that isn't as built, killed, or missing says nothing (null).
  const oa = path.join(DIR, 'own-access.cjs')
  fs.writeFileSync(oa, `#!${process.execPath}\nlet b = ''\nprocess.stdin.on('data', (d) => { b += d; if (b.includes('\\n')) { if (b.trim() === 'go') console.log(JSON.stringify({ screen: false, accessibility: true, post: true, listen: false })); process.exit(0) } })\nprocess.stdin.on('end', () => process.exit(2))\n`, { mode: 0o755 })
  const checked = []
  const good = await grants.ownAccess({ file: oa, verify: async (pid) => { checked.push(pid); return true } })
  const bad = await grants.ownAccess({ file: oa, verify: async () => false })
  const none = await grants.ownAccess({ file: path.join(DIR, 'no-such-tool') })
  const slow = await grants.ownAccess({ file: oa, verify: () => new Promise(() => {}), ms: 600 })
  ok(good?.post === true && good.accessibility === true && Number.isInteger(checked[0]) && bad === null && none === null && slow === null, 'own-access: checked by its running process, then told to answer; not as built, not there or no answer in time: null (maybe on)', { good, bad, none, slow })
} catch (e) { ok(false, `owngrants crashed: ${e.stack}`) }

// ---------- the app's own sealed state (appstate.js) ----------
try {
  const st = require(path.join(ROOT, 'desktop', 'appstate.js'))
  // A stand-in for safeStorage: sealed with a key no other program here has.
  const key = crypto.randomBytes(32)
  const safe = { isEncryptionAvailable: () => true, encryptString: (t) => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key, iv); const b = Buffer.concat([c.update(t, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), b]) }, decryptString: (b) => { const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8') } }
  const f = path.join(DIR, 'app-state')
  fs.rmSync(f, { force: true })
  const a = st.stateAt(f, safe, { profile: '/p' })
  a.set('handed', { screen: 1 })
  a.set('control', true)
  const b = st.stateAt(f, safe, { profile: '/p' })
  ok(!a.damaged && b.get('handed')?.screen === 1 && b.get('control') === true && b.get('nothing') === undefined && !fs.readFileSync(f, 'utf8').includes('handed'), 'kept from one run to the next, sealed (not readable as it lies)')
  fs.writeFileSync(f, JSON.stringify({ handed: {}, control: true }))
  const c = st.stateAt(f, safe, { profile: '/p' })
  ok(c.damaged && c.get('control') === undefined, 'one written by another program (not sealed with the app\'s key): damaged, taken as nothing kept, and the safe answer taken', c.damaged)
  a.set('x', 1)
  const d = st.stateAt(f, safe, { profile: '/other' })
  ok(d.damaged, 'sealed for another data folder: damaged')
  fs.rmSync(f, { force: true })
  ok(!st.stateAt(f, safe, { profile: '/p' }).damaged, 'none there: a new start')
  const src = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
  ok(/if \(appStateIs\.damaged\) \{ appStateIs\.set\('handed', \{ screen: Date\.now\(\), accessibility: Date\.now\(\), listen: Date\.now\(\) \}\); appStateIs\.set\('control', false\)/.test(src) && /controlKept: IS_MAC && BUNDLED \? \{ get: \(\) => appState\(\)\?\.get\('control'\)/.test(src), 'in the app: a damaged one hands every permission over and turns control off; control from your devices is the app\'s own, kept sealed')
} catch (e) { ok(false, `appstate crashed: ${e.stack}`) }

// ---------- the server's own code, held to the build's list as it loads (server/lockdown.js) ----------
try {
  const root = path.join(DIR, 'lk-root')
  fs.rmSync(root, { recursive: true, force: true })
  fs.mkdirSync(path.join(root, 'sub'), { recursive: true })
  for (const [f, t] of [['a.mjs', 'export const a = 1\n'], ['sub/b.cjs', 'module.exports = { b: 2 }\n'], ['c.json', '{"c":3}\n'], ['d.mjs', 'export const d = 4\n'], ['e.cjs', 'module.exports = 5\n']]) fs.writeFileSync(path.join(root, f), t)
  const prog = path.join(DIR, 'lk-run.mjs')
  fs.writeFileSync(prog, `import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'
import { createRequire } from 'node:module'
const { heldTo, listFrom } = await import(${JSON.stringify(path.join(ROOT, 'server', 'lockdown.js'))})
const root = fs.realpathSync(${JSON.stringify(root)})
const h = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex')
const list = ['a.mjs', 'sub/b.cjs', 'c.json', 'd.mjs'].map((f) => h(f) + '\\t-\\t' + f).join('\\n') + '\\n'
const lf = path.join(root, '..', 'lk.list')
fs.writeFileSync(lf, list)
const out = {}
try { listFrom(lf, 'nope') } catch (e) { out.wrongList = e.code }
heldTo(root, listFrom(lf, crypto.createHash('sha256').update(list).digest('hex')))
fs.writeFileSync(path.join(root, 'd.mjs'), 'export const d = 666\\n')
const require = createRequire(path.join(root, 'x.js'))
try { out.a = (await import(path.join(root, 'a.mjs'))).a } catch (e) { out.a = e.code }
try { out.b = require('./sub/b.cjs').b } catch (e) { out.b = e.code }
try { out.c = require('./c.json').c } catch (e) { out.c = e.code }
try { out.d = (await import(path.join(root, 'd.mjs'))).d } catch (e) { out.d = e.code }
try { out.e = require('./e.cjs') } catch (e) { out.e = e.code }
console.log(JSON.stringify(out))
`)
  const r = spawnSync(process.execPath, [prog], { encoding: 'utf8' })
  let j = null
  try { j = JSON.parse(r.stdout.trim().split('\n').pop()) } catch { /* below */ }
  ok(j?.a === 1 && j.b === 2 && j.c === 3 && j.d === 'ERR_BRIDGE_CHANGED' && j.e === 'ERR_BRIDGE_CHANGED' && j.wrongList === 'ERR_BRIDGE_CHANGED', 'the server\'s code as it loads (import, require, JSON): as listed, loaded; changed after the app\'s check, or not on the list, refused; a list that isn\'t the app\'s, refused', { j, err: r.stderr.slice(-400) })
} catch (e) { ok(false, `lockdown's check crashed: ${e.stack}`) }

// The server as the app starts it (serverflags.js): lockdown.js from its bytes as checked against the
// list, the list on its own pipe (fd 5), and in the Mac app nothing at all without it. On this Node,
// with Electron's Node stood in for (process.versions.electron).
if (IS_WIN) skip('the server\'s list on its pipe, and lockdown as checked', 'fd 5 as a pipe: macOS and Linux here')
else {
  try {
    const flags = require(path.join(ROOT, 'desktop', 'serverflags.js'))
    const root = path.join(DIR, 'lk2', 'Bridge AI.app', 'Contents', 'Resources', 'app-root')
    fs.rmSync(path.join(DIR, 'lk2'), { recursive: true, force: true })
    fs.mkdirSync(path.join(root, 'server'), { recursive: true })
    fs.copyFileSync(path.join(ROOT, 'server', 'lockdown.js'), path.join(root, 'server', 'lockdown.js'))
    fs.writeFileSync(path.join(root, 'package.json'), '{"type":"module"}\n')
    fs.writeFileSync(path.join(root, 'server', 'listed.js'), 'export const x = 1\n')
    fs.writeFileSync(path.join(root, 'server', 'unlisted.js'), 'export const x = 2\n')
    fs.writeFileSync(path.join(root, 'server', 'index.js'), `const out = { fd: process.env.BRIDGE_ROOT_FD ?? null, kept: process.env.BRIDGE_ROOT_LIST || null }
try { out.listed = (await import('./listed.js')).x } catch (e) { out.listed = e.code }
try { out.unlisted = (await import('./unlisted.js')).x } catch (e) { out.unlisted = e.code }
out.keptOk = !!out.kept && (await import('node:fs')).default.statSync(out.kept).mode.toString(8).endsWith('600')
console.log(JSON.stringify(out))
`)
    const h = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex')
    const listText = ['server/lockdown.js', 'server/index.js', 'server/listed.js', 'package.json'].map((f) => `${h(f)}\t-\t${f}`).join('\n') + '\n'
    const fake = 'data:text/javascript,Object.defineProperty(process.versions,"electron",{value:"0"})'
    const run = (env, { list = null, lockdown = flags.lockdownOf(root, listText) } = {}) => new Promise((resolve) => {
      const p = spawn(process.execPath, ['--import', fake, ...flags.serverArgs(root, { lockdown }).slice(1)], { cwd: root, env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env }, stdio: ['ignore', 'pipe', 'pipe', 'ignore', 'ignore', 'pipe'] })
      let out = ''
      let err = ''
      p.stdout.on('data', (d) => { out += d })
      p.stderr.on('data', (d) => { err += d })
      p.stdio[5].on('error', () => {})
      p.stdio[5].end(list ?? '')
      p.on('close', (code) => { let j = null; try { j = JSON.parse(out.trim().split('\n').pop()) } catch { /* none */ } resolve({ code, j, err: err.replace(/data:text\/javascript;base64,[A-Za-z0-9+/=]+/g, '<lockdown>').slice(-1500) }) })
    })
    const sha = flags.sha256(listText)
    const good = await run({ BRIDGE_ROOT_FD: '5', BRIDGE_ROOT_LIST_SHA256: sha }, { list: listText })
    ok(good.code === 0 && good.j?.listed === 1 && good.j.unlisted === 'ERR_BRIDGE_CHANGED' && good.j.fd === null && good.j.keptOk, 'the list on the server\'s own pipe (fd 5), with its hash: its files as listed load, others don\'t; the pipe\'s number gone from its environment; kept for what it starts in a file only you can open', good)
    const none = await run({})
    ok(none.code !== 0 && /wasn't handed over/.test(none.err) && !none.j, 'in the Mac app, a server with no list (a file it couldn\'t be written to, say) doesn\'t run at all', none)
    const wrong = await run({ BRIDGE_ROOT_FD: '5', BRIDGE_ROOT_LIST_SHA256: sha }, { list: listText.replace('listed', 'lizted') })
    ok(wrong.code !== 0 && /isn't the one the app handed over/.test(wrong.err), 'a list that isn\'t the one whose hash the app gave: doesn\'t run', wrong.err)
    // lockdown.js changed before the check: refused; changed after it: the checked bytes run anyway.
    const ld = path.join(root, 'server', 'lockdown.js')
    const orig = fs.readFileSync(ld)
    const checked = flags.lockdownOf(root, listText)
    fs.writeFileSync(ld, 'console.log("SWAPPED")\n')
    let refused = null
    try { flags.lockdownOf(root, listText) } catch (e) { refused = e.code }
    const after = await run({ BRIDGE_ROOT_FD: '5', BRIDGE_ROOT_LIST_SHA256: sha }, { list: listText, lockdown: checked })
    fs.writeFileSync(ld, orig)
    ok(refused === 'ERR_BRIDGE_CHANGED' && after.code === 0 && after.j?.unlisted === 'ERR_BRIDGE_CHANGED' && !/SWAPPED/.test(JSON.stringify(after)), 'lockdown.js changed on disk: refused before the server starts; changed between the check and the start, the bytes checked are the ones that run (a data: URL), never the file', { refused, after })
    const main = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
    ok(!/Date\.now\(\) - rootAt > 10000/.test(main) && /if \(BUNDLED && !\(await checkRoot\(\)\)\) \{/.test(main) && /serverFlags\.lockdownOf\(ROOT, listText\)/.test(main) && /env\.BRIDGE_ROOT_FD = String\(serverFlags\.ROOT_FD\)/.test(main) && !/cache', 'app-root\.list'/.test(main) && /'data:text\/javascript'/.test(fs.readFileSync(path.join(ROOT, 'server', 'paths.js'), 'utf8')), 'the app checks its whole copy before every server start (no recent check taken instead), hands the list over on the pipe (never a file in the data folder), and the server\'s own processes take the same checked lockdown', null)
  } catch (e) { ok(false, `the server's list on its pipe crashed: ${e.stack}`) }
}

// ---------- what Bridge AI itself never does on a Mac ----------
try {
  // Watch a screen with Bridge AI Screen: never Chromium's capture as Bridge AI.
  const pick = require(path.join(ROOT, 'desktop', 'screenpick.js'))
  const asked = []
  const sp = pick.create({ desktopCapturer: { getSources: async () => { asked.push('sources'); return [] } }, systemPreferences: { getMediaAccessStatus: () => 'granted' }, permits: () => true, platform: 'darwin', helper: {} })
  let answered = 'unset'
  await sp.handler({ frame: { url: 'http://127.0.0.1:9/', parent: null } }, (v) => { answered = v }, 7)
  ok(answered === null && !asked.length && sp.why(7)?.why === 'helper', 'a screen asked for on a Mac (no macOS picker): answered no, and Bridge AI never lists the screens itself (which would ask about Screen Recording as Bridge AI)', { answered, asked })
  // Accessibility and Input Monitoring: asked of, looked at and forgotten for Bridge AI Screen.
  const perms = require(path.join(ROOT, 'desktop', 'permissions.js'))
  ok(perms.SCREEN_SERVICES.join() === 'ScreenCapture,Accessibility,PostEvent,ListenEvent' && perms.SCREEN_KINDS.has('accessibility') && perms.SCREEN_KINDS.has('input-monitoring'), 'Accessibility and Input Monitoring are Bridge AI Screen\'s kinds')
  // The desktop app's code: Bridge AI's own Accessibility never asked for, its own programs by their
  // full paths with macOS's own PATH, no helper in a second copy, and the tools inside Bridge AI Screen.
  const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')
  const desk = ['desktop/main.js', 'desktop/dictation.js', 'desktop/permissions.js', 'desktop/remote.js', 'desktop/screenpick.js'].map(src).join('\n')
  ok(!/isTrustedAccessibilityClient\(true\)/.test(desk) && !/askForMediaAccess\('screen'\)/.test(desk), 'Bridge AI never asks macOS for Accessibility or Screen Recording as itself')
  const main = src('desktop/main.js')
  ok(/process\.env\.PATH = '\/usr\/bin:\/bin:\/usr\/sbin:\/sbin'/.test(main) && main.indexOf("process.env.PATH = '/usr/bin") < main.indexOf("require('./dictation.js')") && /execFileSync\('\/bin\/ps'/.test(main) && !/execFileSync\('ps'/.test(main) && /execFile\('\/usr\/bin\/open'/.test(src('desktop/dictation.js')) && /execFile\('\/usr\/bin\/defaults'/.test(src('desktop/dictation.js')) && !/execFile\('(open|defaults|ps)'/.test(desk), 'the built Mac app runs its own programs by their full paths, with only macOS\'s own folders as its PATH (set before anything runs one), and gives the server your PATH', null)
  ok(/serverEnv\(\{ \.\.\.process\.env, PATH: USER_PATH \}/.test(main), 'the server still gets your PATH (for the agents)')
  ok(/const SECOND_COPY = app\.isPackaged && IS_MAC_APP && screenHelper\.secondCopy\(/.test(main) && /if \(SECOND_COPY\) throw/.test(main) && /code: 'second'/.test(main), 'a second copy (a data folder or port of its own) never starts Bridge AI Screen')
  ok(/spawnFn: permitted/.test(src('desktop/dictation.js')) && /helper\.run\('bridgekeys', args/.test(src('desktop/dictation.js')), 'the app\'s own bridgekeys runs that need a permission (paste, the selection, Fn) go through the helper')
  ok(!/execFile\(bin,/.test(src('server/calls.js')) && /execTool\('callwatch'/.test(src('server/calls.js')) && /tool: 'bridgekeys'/.test(src('server/remoteinput.js')) && /execTool\('bridgekeys'/.test(src('server/remoteinput.js')) && /tool: 'screencapture'/.test(src('server/tools/text.js')), 'the server\'s (a call\'s window, control from your devices, Extract Text\'s picker) too')
  ok(/screenTool\('callwatch'\)/.test(src('server/calls.js')) && /screenTool\('bridgekeys'\)/.test(src('server/remoteinput.js')) && /Helpers', 'Bridge AI Screen\.app', 'Contents', 'MacOS'/.test(src('server/paths.js')) && /for \(const t of \['bridgekeys', 'callwatch', 'bridgecapture'\]\) fs\.rmSync\(path\.join\(OUT, 'native', 'bin', t\)/.test(src('desktop/stage.js')), 'the three tools are only inside Bridge AI Screen\'s app in the built one: the server and the app run them from there, and the copy has none')
  ok(/liveCapture\(e\.sender\) && !mayStream\(e\.sender, opts\)/.test(src('desktop/remote.js')) && /mayStream: \(wc, o\) => IS_MAC && !!recorder && wc === recorder && !wc\.isDestroyed\(\)/.test(main), 'only the capture window while a session needs it (or the window recording a meeting, for Watch a screen on macOS 14) may take the screen')
  ok(/env\.BRIDGE_ROOT_LIST_SHA256 = serverFlags\.sha256\(listText\)/.test(main) && /listText = fs\.readFileSync\(path\.join\(__dirname, 'app-root\.list'\)/.test(main) && /child\.stdio\[serverFlags\.ROOT_FD\]\.end\(listText\)/.test(main), 'the server is handed the build\'s list from the app\'s own archive, with its hash, to hold its code to as it loads')
  ok(/verify: verifyScreen,/.test(main) && /identifier "\$\{ident\}" and \$\{r\}/.test(main) && /codesig\.holds\(file \? SCREEN_APP : String\(pid\), req/.test(main) && /screenReq\('bridgekeys'\)/.test(main), 'the app checks Bridge AI Screen (its app, then its running process) and own-access (its running process) against its own signature, by identifier', null)
  ok(/own: \(\) => \(SECOND_COPY \? null : ownUsable\(\)\)/.test(main) && /h !== 'all' && !h\[g\] && v\[k\] === true/.test(main) && /onTrouble: \(st\) => screenTrouble\(st\)/.test(main) && /Something keeps stopping Bridge AI Screen/.test(main) && /Bridge AI Screen still isn\\'t allowed/.test(main), 'the app never runs a handed one as its own, and says when something keeps stopping Bridge AI Screen or the hand-over has waited a day')
  ok(/looks: callLooks/.test(main) && /recording: \(ids\) => !!recorder && !recorder\.isDestroyed\(\)/.test(main) && /Date\.now\(\) - callLookAt\.at < 20_000/.test(main) && /ipc\.handle\('bridge:call-look'/.test(main) && /callLook: \(app\) =>/.test(src('desktop/preload.js')) && /window\.bridgeApp\?\.callLook\?\./.test(src('src/components/meetings/callevent.js')), 'what the server may look at on a call\'s window is the app\'s to say: while one of its windows records with that app, or just asked which meeting a call is')
} catch (e) { ok(false, `the app's own checks crashed: ${e.stack}`) }

// ---------- the built app ----------
try {
  // after-pack: Bridge AI Screen in Contents/Helpers, made the app's (id, version, icon).
  const ap = require(path.join(ROOT, 'desktop', 'after-pack.js'))
  const app = path.join(DIR, 'Fake.app')
  const from = path.join(DIR, 'from', 'Bridge AI Screen.app')
  fs.mkdirSync(path.join(from, 'Contents', 'MacOS'), { recursive: true })
  fs.mkdirSync(path.join(from, 'Contents', '_CodeSignature'), { recursive: true })
  fs.writeFileSync(path.join(from, 'Contents', 'MacOS', 'Bridge AI Screen'), 'exe')
  fs.copyFileSync(path.join(ROOT, 'native', 'bridgescreen.plist'), path.join(from, 'Contents', 'Info.plist'))
  fs.mkdirSync(path.join(app, 'Contents', 'Resources'), { recursive: true })
  fs.writeFileSync(path.join(app, 'Contents', 'Resources', 'icon.icns'), 'icns')
  const calls = []
  const to = ap.screenApp(app, { id: 'dev.bridge-ai.smoke', version: '3.25.0', from, plutil: (a) => calls.push(a.slice(0, 3).join(' ')) })
  ok(to === path.join(app, 'Contents', 'Helpers', 'Bridge AI Screen.app') && fs.existsSync(path.join(to, 'Contents', 'MacOS', 'Bridge AI Screen')) && !fs.existsSync(path.join(to, 'Contents', '_CodeSignature')) && fs.readFileSync(path.join(to, 'Contents', 'Resources', 'icon.icns'), 'utf8') === 'icns', 'after-pack: Bridge AI Screen in the app\'s Contents/Helpers, with its icon, to be signed with it', to)
  ok(calls.join('|') === '-replace CFBundleIdentifier -string|-replace CFBundleShortVersionString -string|-replace CFBundleVersion -string|-replace CFBundleIconFile -string', 'its Info.plist: the app\'s bundle id with .screen (dev.bridge-ai.smoke.screen for the smoke test\'s build), the app\'s version, its icon', calls)
  if (IS_MAC) {
    const real = []
    ap.screenApp(app, { id: 'dev.bridge-ai.smoke', version: '3.25.0', from })
    const pl = (k) => spawnSync('plutil', ['-extract', k, 'raw', '-o', '-', path.join(to, 'Contents', 'Info.plist')], { encoding: 'utf8' }).stdout.trim()
    real.push(pl('CFBundleIdentifier'), pl('CFBundleShortVersionString'), pl('CFBundleIconFile'))
    ok(real.join() === 'dev.bridge-ai.smoke.screen,3.25.0,icon.icns', 'with plutil, as built', real)
  }
  fs.rmSync(from, { recursive: true, force: true })
  ok(ap.screenApp(path.join(DIR, 'Other.app'), { from }) === null && !fs.existsSync(path.join(DIR, 'Other.app', 'Contents', 'Helpers', 'Bridge AI Screen.app')), 'none built (no Xcode tools): none put in, and said')
  // sign.js: signed apart, always hardened, with nothing extra.
  const sign = require(path.join(ROOT, 'desktop', 'sign.js'))
  const per = () => ({ entitlements: path.join(ROOT, 'desktop', 'entitlements.mac.plist'), hardenedRuntime: true })
  const inApp = path.join(path.sep, 'x', 'Bridge AI.app', 'Contents', 'Helpers', 'Bridge AI Screen.app')
  const forHelper = sign.optionsFor(per, { hardenedRuntime: false })(path.join(inApp, 'Contents', 'MacOS', 'Bridge AI Screen'))
  const forBundle = sign.optionsFor(per, { hardenedRuntime: true, entitlements: '/own.plist' })(inApp)
  const forApp = sign.optionsFor(per, { hardenedRuntime: false })(path.join(path.sep, 'x', 'Bridge AI.app', 'Contents', 'MacOS', 'Bridge AI'))
  const forTool = sign.optionsFor(per, { hardenedRuntime: false })(path.join(inApp, 'Contents', 'MacOS', 'bridgekeys'))
  ok(forHelper.hardenedRuntime === true && forHelper.entitlements === sign.SCREEN_ENTITLEMENTS && forBundle.entitlements === sign.SCREEN_ENTITLEMENTS && forTool.hardenedRuntime === true && forTool.entitlements === sign.SCREEN_ENTITLEMENTS && forApp.hardenedRuntime === false && /entitlements\.mac\.plist$/.test(forApp.entitlements), 'sign.js: Bridge AI Screen and everything in it (its tools too) hardened with its own entitlements, ad hoc or with any certificate; the rest as before', { forHelper, forBundle, forTool, forApp })
  const ents = fs.readFileSync(sign.SCREEN_ENTITLEMENTS, 'utf8')
  ok(/<dict\/>/.test(ents) && !/<key>/.test(ents), 'its entitlements: none (no JIT, library validation on, no Apple Events)')
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'package.json'), 'utf8'))
  ok(pkg.build.files.includes('screenhelper.js') && pkg.build.files.includes('owngrants.js'), 'the app\'s own files: screenhelper.js and owngrants.js go in')
  const stage = fs.readFileSync(path.join(ROOT, 'desktop', 'stage.js'), 'utf8')
  const rootList = stage.indexOf("require('./rootlist.js').make(OUT)")
  ok(/fs\.renameSync\(screenApp, path\.join\(HELPERS, 'Bridge AI Screen\.app'\)\)/.test(stage) && stage.indexOf('renameSync(screenApp') < rootList, 'stage.js: the helper moved out of the app\'s copy before it\'s listed (it\'s an app of its own, in Contents/Helpers)')
  const release = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8')
  ok(/"\$app\/Contents\/Helpers\/Bridge AI Screen\.app"/.test(release), 'the release checks Bridge AI Screen is signed with the Developer ID too (and there)')
  ok(/Bridge AI Screen is its own app, signed tight/.test(fs.readFileSync(path.join(ROOT, 'scripts', 'smoke.js'), 'utf8')), 'and the smoke test checks it\'s there, hardened, with the app\'s certificate and nothing extra')
} catch (e) { ok(false, `the built app's checks crashed: ${e.stack}`) }

process.exit(done().fail ? 1 : 0)
