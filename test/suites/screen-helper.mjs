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
const tccDir = IS_MAC && ['Desktop', 'Documents', 'Downloads'].some((d) => { const p = path.join(os.homedir(), d); return OUT === p || OUT.startsWith(p + path.sep) })
const DIR = tccDir ? path.join(os.tmpdir(), `bridge-screen-helper-${process.pid}`) : path.join(OUT, 'screen-helper')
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
  callwatch: `const a = process.argv.slice(2); if (a[0] === 'screen') console.log('{"allowed":true}'); else if (a[0] === 'env') console.log(JSON.stringify(process.env)); else if (a[0] === 'stdin') console.log(JSON.stringify({ socket: require('node:fs').fstatSync(0).isSocket() })); else console.log('{"input":[]}')`,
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
  // A browser: only its call's window, as the server's own detection picked it, while a meeting
  // records with that browser as its call app (main.js callLooks: here, Chrome's window 77).
  const chrome = { recording: (ids, o = {}) => ids.every((x) => lib.CALL_APPS.get(x) === 'Chrome') && o.window === 77, pick: (ids) => ids.every((x) => lib.CALL_APPS.get(x) === 'Chrome') }
  ok(A('callwatch', ['callwindow', 'com.google.Chrome'], false, chrome) && A('callwatch', ['words', '--window', '77', 'com.google.Chrome'], false, chrome) && A('callwatch', ['faces', '6', '160', '--window', '77', 'com.google.Chrome'], false, chrome) && !A('callwatch', ['words', 'com.google.Chrome'], false, chrome) && !A('callwatch', ['words', '--window', '78', 'com.google.Chrome'], false, chrome) && !A('callwatch', ['words', '--window', 'x', 'com.google.Chrome'], false, chrome) && !A('callwatch', ['callwindow', 'com.google.Chrome']) && !A('callwatch', ['words', '--window', '77', 'com.apple.Safari'], false, chrome), 'a browser while a meeting records with it: which window is the call (no title), then the words and faces of that window only; never another window, never without one, never another browser', null)
  const browsers = [...(/export const BROWSERS = new Set\(\[([^\]]+)\]/.exec(callsSrc)?.[1] || '').matchAll(/'([^']+)'/g)].map((m) => m[1])
  ok(browsers.length > 5 && [...lib.BROWSER_IDS].every((x) => browsers.includes(lib.CALL_APPS.get(x))) && pairs.filter(([, n]) => browsers.includes(n)).every(([x]) => lib.BROWSER_IDS.has(x)), 'the browsers the app never lets the server look at are exactly the server\'s', browsers)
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
// A switch turned on in System Settings after Bridge AI Screen started: macOS gives a running app one
// only once it's started again (Quit & Reopen), so the running helper keeps saying no. status({ fresh })
// asks a probe too (a new process: what macOS gives it now) and starts the helper again by itself;
// every start is on record (onStart: who macOS counts as responsible, as what it runs).
if (IS_WIN) skip('a switch turned on since Bridge AI Screen started', 'its stand-in is a shell script here')
else {
  const env0 = { ...process.env }
  try {
    const sf = path.join(DIR, 'status-now.txt')
    fs.writeFileSync(sf, 'accessibility')
    const logf = path.join(DIR, 'probes.jsonl')
    fs.rmSync(logf, { force: true })
    Object.assign(process.env, { BRIDGESCREEN_TEST_STATUS_FILE: sf, BRIDGESCREEN_LOG: logf })
    const probes = () => { try { return fs.readFileSync(logf, 'utf8').split('\n').filter((l) => /"t":"probe"/.test(l)).length } catch { return 0 } }
    const clock = { t: Date.now() }
    const starts = []
    const restarts = []
    const h = lib.create({ bin: () => standInBin(), platform: 'darwin', now: () => clock.t, onStart: (x) => starts.push(x), onRestart: (w) => restarts.push(w) })
    const a = await h.status({ fresh: true })
    const pidA = h.state().pid
    ok(a?.accessibility === true && a.screen === false && !restarts.length && starts.length === 1 && starts[0].pid === pidA && starts[0].responsible === pidA && starts[0].how === 'already' && starts[0].id === 'dev.bridge-ai.app.screen' && /Bridge AI Screen\.app$/.test(starts[0].bundle), 'each start is on record: its pid, who macOS counts as responsible for it (itself), how, as what and from where (onStart)', starts)
    // Turned on in System Settings now; the running helper still says no.
    fs.writeFileSync(sf, 'screen,accessibility')
    const b = await h.status({ fresh: true })
    ok(b?.screen === false && h.state().pid === pidA && !restarts.length && probes() === 1, 'nobody allowing anything: a probe\'s answer is kept a while (15 s), so the running helper\'s no stands for now', { b, probes: probes() })
    h.watch(60_000)
    clock.t += 2000
    const c = await h.status({ fresh: true })
    ok(c?.screen === true && c.accessibility === true && !c.stale && h.state().pid !== pidA && restarts.length === 1 && restarts[0].join() === 'screen' && starts.length === 2 && probes() === 2, 'someone allowing it now (watch): the probe says macOS gives it Screen Recording, so Bridge AI Screen is started again by itself, and has it', { c, restarts, starts: starts.length, probes: probes() })
    // One it still can't use after starting again: said as stale, and not started over and over.
    process.env.BRIDGESCREEN_STANDIN_NEVER = 'listen'
    fs.writeFileSync(sf, 'screen,accessibility,listen')
    clock.t += 2000
    const d = await h.status({ fresh: true })
    const pidD = h.state().pid
    clock.t += 2000
    const e = await h.status({ fresh: true })
    ok(d?.stale?.join() === 'listen' && d.screen === true && e?.stale?.join() === 'listen' && h.state().pid === pidD && restarts.length === 2, 'one it still can\'t use once started again: stale (Diagnose says more), and not started again within 30 seconds', { d, e, restarts })
    // No probe to be had: the running helper's answer, and nothing started again for it.
    clock.t += 40_000
    process.env.BRIDGESCREEN_STANDIN_PROBE = 'none'
    h.stop()
    const f = await h.status({ fresh: true })
    const pidF = h.state().pid
    clock.t += 20_000
    const g = await h.status({ fresh: true })
    ok(f?.listen === false && !f.stale && g?.listen === false && h.state().pid === pidF, 'no probe to be had: the running helper\'s answer, nothing started again', { f, g })
    delete process.env.BRIDGESCREEN_STANDIN_PROBE
    delete process.env.BRIDGESCREEN_STANDIN_NEVER
    // Two looks at once as a switch is turned on (the card's and Remote Screen's): started again once,
    // and both see it.
    h.stop()
    await h.status({ fresh: true })
    fs.writeFileSync(sf, 'screen,accessibility,listen,post')
    h.watch(60_000)
    clock.t += 40_000
    const nRestarts = restarts.length
    const [p1, p2] = await Promise.all([h.status({ fresh: true }), h.status({ fresh: true })])
    ok(p1?.post === true && p2?.post === true && !p1.stale && !p2.stale && restarts.length === nRestarts + 1, 'two looks at once as a switch is turned on: Bridge AI Screen started again once, and both see it', { p1, p2, restarts })
    // Diagnose: who it is, its own look and a probe's.
    const dg = await h.diag()
    ok(dg?.t === 'diag' && dg.pid === h.state().pid && dg.responsible === dg.pid && dg.id === 'dev.bridge-ai.app.screen' && dg.status?.post === true && dg.probe?.listen === true && Array.isArray(dg.errors), 'diag: its pid and responsible pid, bundle id, its own look and a new process\'s', dg)
    h.stop()
    // Remote Screen (desktop/remote.js): Screen Recording turned on for Bridge AI Screen while a device
    // waits (its Allow: main.js allowScreen watches): the screens' list says so, the helper started again.
    fs.writeFileSync(sf, 'accessibility')
    const hr2 = lib.create({ bin: () => standInBin(), platform: 'darwin', now: () => clock.t })
    const remoteLib = require(path.join(ROOT, 'desktop', 'remote.js'))
    const rem = remoteLib.create({ BrowserWindow: class { }, nativeTheme: {}, URL_BASE: 'http://127.0.0.1:9', preload: '', fetch: async () => ({}), platform: 'darwin', keyFor: () => null, desktopCapturer: { getSources: async () => [] }, systemPreferences: { getMediaAccessStatus: () => 'granted', isTrustedAccessibilityClient: () => true }, screen: { getAllDisplays: () => [], getPrimaryDisplay: () => ({}) }, session: {}, helper: hr2, listMs: 3000 })
    const off1 = await rem.sources()
    const pidR = hr2.state().pid
    fs.writeFileSync(sf, 'screen,accessibility')
    hr2.watch(60_000)
    clock.t += 2000
    const on1 = await rem.sources()
    ok(off1.permission !== 'ok' && on1.permission === 'ok' && hr2.state().pid !== pidR, 'Remote Screen: Screen Recording turned on for Bridge AI Screen while a device waits: the next look says it\'s allowed (Bridge AI Screen started again by itself), not refused until Bridge AI restarts', { off1, on1 })
    hr2.stop()
  } catch (e) { ok(false, `a switch turned on since it started crashed: ${e.stack}`) } finally {
    for (const k of ['BRIDGESCREEN_TEST_STATUS_FILE', 'BRIDGESCREEN_STANDIN_NEVER', 'BRIDGESCREEN_STANDIN_PROBE']) delete process.env[k]
    process.env.BRIDGESCREEN_LOG = env0.BRIDGESCREEN_LOG
  }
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
    // Stopped as the app closes (an update's installer signals the app and Bridge AI Screen together,
    // and Bridge AI Screen can go first): the app's quiet() is asked as it stops, and says it's not
    // trouble; main.js's says so while the app quits, the computer shuts down or an update stops it
    // (said after every update in the owner's log through 3.27.1).
    let closing = false
    const leaving = []
    const lv = lib.create({ bin: () => standInBin(), platform: 'darwin', onTrouble: (st) => leaving.push(st.trouble), quiet: (why) => ['stopped', 'crashed'].includes(why) && closing })
    await lv.start()
    closing = true
    process.kill(lv.state().pid, 'SIGTERM')
    await until(() => !lv.state().ready, 3000, 50)
    await sleep(300)
    const mainNow = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
    ok(!leaving.length && /\(\['stopped', 'crashed'\]\.includes\(why\) && \(appClosing\(\) \|\| guideStop\(\)\)\)/.test(mainNow) && /function appClosing\(\) \{ return quitting \|\| systemGoing \}/.test(mainNow), 'stopped as the app closes (quitting, by you or an update\'s signal; the computer shutting down), as the app knows it itself: nothing said', { leaving })
    // The installer's signal can reach Bridge AI Screen before the app hears it's closing (every update
    // in the owner's log since 6 Dec said "Something other than Bridge AI stopped Bridge AI Screen"): a
    // stop is weighed a few seconds on (settleMs), so the app closing just after isn't trouble either;
    // with the app carrying on, it's said then.
    let closingLate = false
    const late = []
    const lt = lib.create({ bin: () => standInBin(), platform: 'darwin', settleMs: 700, onTrouble: (st) => late.push(st.trouble.why), quiet: (why) => ['stopped', 'crashed'].includes(why) && closingLate })
    await lt.start()
    process.kill(lt.state().pid, 'SIGTERM')
    await until(() => !lt.state().ready, 3000, 50)
    await sleep(150)
    closingLate = true
    await sleep(1000)
    const carryOn = []
    const co = lib.create({ bin: () => standInBin(), platform: 'darwin', settleMs: 700, onTrouble: (st) => carryOn.push(st.trouble.why) })
    await co.start()
    process.kill(co.state().pid, 'SIGTERM')
    await until(() => !co.state().ready, 3000, 50)
    await sleep(150)
    const early = carryOn.length
    await until(() => carryOn.length >= 1, 3000, 50)
    ok(!late.length && early === 0 && carryOn.length === 1 && ['stopped', 'crashed'].includes(carryOn[0]) && /settleMs: 4000,/.test(mainNow), 'stopped just before the app hears it\'s closing (an update, the computer shutting down): weighed a few seconds on, so not said; with the app carrying on, said then', { late, carryOn, early })
    // H1 (poc1 C): a Bridge AI Screen that stops answering (SIGSTOP leaves its process there, as a
    // program running as you can do) is never left there as if nothing were wrong: no answer in 5
    // seconds, it's stopped (our own child), said (silent), and started again on the next use.
    const silentSaid = []
    const hs = lib.create({ bin: () => standInBin(), platform: 'darwin', onTrouble: (st) => silentSaid.push(st.trouble.why) })
    await hs.start()
    const stoppedPid = hs.state().pid
    process.kill(stoppedPid, 'SIGSTOP')
    const t0 = Date.now()
    const hung = await hs.status({ fresh: true })
    const waited = Date.now() - t0
    const goneNow = !alive(stoppedPid) || !!(await until(() => !alive(stoppedPid), 3000, 50))
    const back = await hs.status()
    ok(hung === null && waited >= 4500 && waited < 9000 && silentSaid.join() === 'silent' && /stopped answering/.test(hs.state().trouble?.said || '') && goneNow && back?.screen === true && hs.state().pid !== stoppedPid, 'Bridge AI Screen stopped with a signal (poc1): no answer in 5 seconds, so it\'s stopped, said (silent), and started again on the next use', { hung, waited, silentSaid, back })
    hs.stop()
    // Touch ID or the login password (M2): asked of Bridge AI Screen, its answer in words; made up here.
    const auths = {}
    for (const a of ['yes', 'none', 'no']) {
      process.env.BRIDGESCREEN_STANDIN_AUTH = a
      const ha = lib.create({ bin: () => standInBin(), platform: 'darwin' })
      await ha.start()
      auths[a] = await ha.auth('keep Screen Recording on for Bridge AI itself')
      ha.stop()
    }
    delete process.env.BRIDGESCREEN_STANDIN_AUTH
    const noHelper = await lib.create({ bin: () => null, platform: 'darwin' }).auth('x')
    ok(auths.yes?.ok === true && auths.none?.ok === false && /can't ask for Touch ID or your password/.test(auths.none.why) && auths.no?.ok === false && /wasn't given/.test(auths.no.why) && noHelper.ok === false, 'Touch ID or the password, asked of Bridge AI Screen: given, none to ask with, or not given; with no Bridge AI Screen, never yes', { auths, noHelper })
    const crashing = []
    const c = lib.create({ bin: () => standInBin('parent'), platform: 'darwin', onTrouble: (st) => crashing.push(st.trouble.why) })
    await c.start()
    await until(() => crashing.length >= 1, 3000, 50)
    ok(crashing[0] === 'parent', 'one that can\'t start: said too', crashing)
    const quiet = []
    await lib.create({ bin: () => null, platform: 'darwin', onTrouble: () => quiet.push(1) }).start()
    await lib.create({ bin: () => { throw Object.assign(new Error('second'), { code: 'second' }) }, platform: 'darwin', onTrouble: () => quiet.push(1) }).start()
    ok(!quiet.length, 'none in this build, or a second copy: not trouble')
    // Handed for good: never run as the app's own with Bridge AI Screen down (main.js's own() leaves a
    // handed one out, but for one on for Bridge AI while Bridge AI Screen answered without it: instead).
    let mine = { accessibility: true }
    const down = lib.create({ bin: () => standInBin('parent'), platform: 'darwin', own: () => mine, toolFile: (n) => path.join(TOOLS, n) })
    const a = await down.run('bridgekeys', ['paste'], { input: 'x\n' })
    mine = { accessibility: false }
    const b = await down.run('bridgekeys', ['paste'], { input: 'x\n' })
    ok(a.via === 'own' && b.via !== 'own' && b.error?.code === 'EHELPER', 'with Bridge AI Screen down, a run goes as the app\'s own only while that one isn\'t handed yet; handed, it fails and says why', { a: a.via, b: b.via, e: b.error?.message })
  } catch (e) { ok(false, `checking Bridge AI Screen crashed: ${e.stack}`) }
}

// ---------- Bridge AI Screen: hello only after its process is checked, checked again, and the kept state ----------
if (IS_WIN) skip('Bridge AI Screen\'s hello, its checks again, and the kept state', 'its stand-in is a shell script here')
else {
  try {
    const logf = path.join(DIR, 'hello.log')
    fs.rmSync(logf, { force: true })
    process.env.BRIDGESCREEN_LOG = logf
    const order = []
    const refused = lib.create({ bin: () => standInBin(), platform: 'darwin', verify: async (o) => { order.push(o.file ? 'file' : 'pid'); return !!o.file } })
    ok(await refused.start() === false && refused.state().error === 'unsigned', 'its process not as built', refused.state())
    await sleep(200)
    const heard = fs.existsSync(logf) ? fs.readFileSync(logf, 'utf8') : ''
    ok(order.join() === 'file,pid,pid' && !/"hello"/.test(heard), 'its file checked, then its running process (once more after a moment), and only then the hello: one that isn\'t as built never gets it', { order, heard })
    // Checked again while it runs: no longer as built, stopped, and said.
    let good = true
    const trouble = []
    const again = lib.create({ bin: () => standInBin(), platform: 'darwin', verify: async () => good, reverifyMs: 300, onTrouble: (st) => trouble.push(st.trouble.why) })
    ok(await again.start() === true, 'as built: started')
    const pid = again.state().pid
    good = false
    ok(!!(await until(() => !alive(pid), 3000, 50)) && !!(await until(() => trouble.includes('unsigned'), 3000, 50)), 'checked again every few minutes (here, at once): its process no longer as built, it\'s stopped and that\'s said', trouble)
    // One that doesn't answer in time once (macOS slow just after an update) is asked again before it's stopped.
    let blip = 0
    const steady = lib.create({ bin: () => standInBin(), platform: 'darwin', verify: async (o) => (o.file || !blip++ ? true : blip !== 2), reverifyMs: 300 })
    ok(await steady.start() === true, 'as built: started')
    const sp = steady.state().pid
    await sleep(1500)
    ok(alive(sp) && steady.state().ready && blip >= 3, 'a check that fails once (no answer in time) is made again a moment later before anything is stopped', { blip, alive: alive(sp) })
    steady.stop()
    // The app's kept state, through it (BRIDGESCREEN_TEST_KEPT: a file, as the real one's test build).
    const keptFile = path.join(DIR, 'kept.txt')
    fs.rmSync(keptFile, { force: true })
    process.env.BRIDGESCREEN_TEST_KEPT = keptFile
    const h = lib.create({ bin: () => standInBin(), platform: 'darwin' })
    const none = await h.kept()
    const stored = await h.keep('{"n":1}')
    const back = await h.kept()
    ok(none?.v === null && stored === true && back?.v === '{"n":1}' && (await lib.create({ bin: () => null, platform: 'darwin' }).kept()) === null, 'the app\'s state kept with Bridge AI Screen and read back; none kept, null; no Bridge AI Screen, out of reach (null)', { none, stored, back })
    h.stop()
    delete process.env.BRIDGESCREEN_TEST_KEPT
    // None in this build: trouble only when the app says so (main.js: once something's been handed).
    const said = []
    await lib.create({ bin: () => null, platform: 'darwin', onTrouble: (st) => said.push(st.trouble), quiet: () => false }).start()
    ok(said[0]?.why === 'missing' && said[0].history?.[0]?.why === 'missing' && /isn't in this build/.test(said[0].history[0].said), 'none in the build once something\'s been handed: said, with what happened lately (Show Details)', said)
    const main = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
    ok(/quiet: \(why\) => why === 'second' \|\| \(why === 'missing' && !anyHanded\(\)\)/.test(main) && /troubleSaidAt\.get\(t\.why\)/.test(main) && /waits: file \? \[20000, 60000\] : \[8000\]/.test(main), 'in the app: none in the build said once something\'s handed; each cause said the first time, then at most hourly; its process checked within its 10 seconds')
  } catch (e) { ok(false, `the hello and the kept state crashed: ${e.stack}`) } finally { process.env.BRIDGESCREEN_LOG = path.join(DIR, 'standin.log'); delete process.env.BRIDGESCREEN_TEST_KEPT }
}

// ---------- the main process loads nothing of app-root unchecked (heldroot.js) ----------
try {
  const root = path.join(DIR, 'hr-root')
  fs.rmSync(root, { recursive: true, force: true })
  fs.mkdirSync(path.join(root, 'shared', 'dictation'), { recursive: true })
  fs.writeFileSync(path.join(root, 'package.json'), '{"type":"module"}\n')
  for (const [f, t] of [['shared/a.js', "import { b } from './dictation/b.js'\nexport const a = b + 1\n"], ['shared/dictation/b.js', 'export const b = 1\n'], ['shared/c.js', 'export const c = 3\n'], ['shared/d.js', 'export const d = 4\n']]) fs.writeFileSync(path.join(root, f), t)
  // (Beside it: the app's own archive, here a folder, and somewhere else.)
  const asar = path.join(DIR, 'hr-asar')
  const elsewhere = path.join(DIR, 'hr-elsewhere')
  for (const d of [asar, elsewhere]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'package.json'), '{"type":"module"}\n'); fs.writeFileSync(path.join(d, 'm.js'), 'export const m = 7\n') }
  const prog = path.join(DIR, 'hr-run.cjs')
  fs.writeFileSync(prog, `const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), { pathToFileURL } = require('node:url')
const root = ${JSON.stringify(root)}
const h = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex')
const list = ['shared/a.js', 'shared/dictation/b.js', 'shared/c.js', 'package.json'].map((f) => h(f) + '\\t-\\t' + f).join('\\n') + '\\n'
const held = require(${JSON.stringify(path.join(ROOT, 'desktop', 'heldroot.js'))})
const out = { held: held.hold(root, list, { also: [${JSON.stringify(asar)}] }) }
fs.writeFileSync(path.join(root, 'shared', 'c.js'), 'export const c = 666\\n')
const imp = (f) => import(pathToFileURL(path.join(root, f)).href).then((m) => Object.values(m)[0], (e) => e.code)
const abs = (f) => import(pathToFileURL(f).href).then((m) => Object.values(m)[0], (e) => e.code)
;(async () => { out.a = await imp('shared/a.js'); out.c = await imp('shared/c.js'); out.d = await imp('shared/d.js'); out.asar = await abs(${JSON.stringify(path.join(asar, 'm.js'))}); out.elsewhere = await abs(${JSON.stringify(path.join(elsewhere, 'm.js'))}); console.log(JSON.stringify(out)) })()
`)
  const r = spawnSync(process.execPath, [prog], { encoding: 'utf8' })
  let j = null
  try { j = JSON.parse(r.stdout.trim().split('\n').pop()) } catch { /* below */ }
  ok(j?.held === true && j.a === 2 && j.c === 'ERR_BRIDGE_CHANGED' && j.d === 'ERR_BRIDGE_CHANGED' && j.asar === 7 && j.elsewhere === 'ERR_BRIDGE_CHANGED', 'the main process\'s imports from app-root (and what they import) held to the list in the app\'s own archive: as built, loaded; changed after the app\'s check, or not listed, not; from the archive itself, loaded; from anywhere else, not', { j, err: r.stderr.slice(-300) })
  const main = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
  const dict = fs.readFileSync(path.join(ROOT, 'desktop', 'dictation.js'), 'utf8')
  ok(/const rootImport = \(rel\) => \(rootOk && rootHeld\(\) \?/.test(main) && (main.match(/import\(require\('node:url'\)\.pathToFileURL\(path\.join\(ROOT/g) || []).length === 1 && /importShared: BUNDLED \? rootImport : null/.test(main) && /importShared \? importShared\(path\.join\('shared', 'dictation', f\)\)/.test(dict) && !/import\(/.test(fs.readFileSync(path.join(ROOT, 'desktop', 'preload.js'), 'utf8')), 'every import the app makes of app-root goes through it (rootImport, dictation\'s), and the preload imports nothing')
} catch (e) { ok(false, `heldroot crashed: ${e.stack}`) }

// ---------- the page as built, with its script policy (server/builtpage.js) ----------
try {
  const page = await import(path.join(ROOT, 'server', 'builtpage.js'))
  const express = require(path.join(ROOT, 'node_modules', 'express'))
  const root = path.join(DIR, 'bp-root')
  const dist = path.join(root, 'dist')
  fs.rmSync(root, { recursive: true, force: true })
  fs.mkdirSync(path.join(dist, 'assets'), { recursive: true })
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><script type="module" src="./assets/a.js"></script>')
  fs.writeFileSync(path.join(dist, 'assets', 'a.js'), 'console.log(1)')
  fs.writeFileSync(path.join(dist, 'assets', 'extra.js'), 'console.log(2)')
  const h = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex')
  const hashes = new Map(['dist/index.html', 'dist/assets/a.js'].map((f) => [f, h(f)]))
  const list = { root: fs.realpathSync(root), hashOf: (rel) => hashes.get(rel) || null }
  const serve = (lst) => new Promise((resolve) => { const a = express(); page.servePage(a, { dist, list: lst, serveStatic: express.static }); const s = a.listen(0, '127.0.0.1', () => resolve(s)) })
  const s1 = await serve(list)
  const u = `http://127.0.0.1:${s1.address().port}`
  // The desktop app's own windows never keep it (no cache on disk to run a script from).
  const appUa = { headers: { 'user-agent': 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/142 Electron/45.3.3 BridgeAI/3.25.0' } }
  const appIdx = await fetch(`${u}/`, appUa)
  const appJs = await fetch(`${u}/assets/a.js`, appUa)
  const browserJs = await fetch(`${u}/assets/a.js`)
  ok(appIdx.headers.get('cache-control') === 'no-store' && appJs.headers.get('cache-control') === 'no-store' && /immutable/.test(browserJs.headers.get('cache-control') || ''), 'the app\'s own windows are told never to keep the page or its scripts (a browser elsewhere keeps the built files, named by their hash)', { app: appJs.headers.get('cache-control'), browser: browserJs.headers.get('cache-control') })
  const mainSrc = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
  // (Every window in every file the built app has: desktop/package.json's files.)
  const shipped = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'package.json'), 'utf8')).build.files.filter((f) => /^[\w-]+\.js$/.test(f))
  const prefs = shipped.flatMap((f) => [...fs.readFileSync(path.join(ROOT, 'desktop', f), 'utf8').matchAll(/webPreferences: \{([^}]*)\}/g)].map((m) => ({ f, x: m[1] })))
  const windowsIn = new Set(prefs.map((x) => x.f))
  ok(/if \(app\.isPackaged\) app\.commandLine\.appendSwitch\('disable-http-cache'\)/.test(mainSrc) && /session\.defaultSession\.clearCache\(\)/.test(mainSrc) && /session\.defaultSession\.clearCodeCaches\(\{\}\)/.test(mainSrc) && prefs.length >= 11 && ['main.js', 'askapp.js', 'dictation.js', 'floatfit.js', 'remote.js'].every((f) => windowsIn.has(f)) && prefs.every(({ x }) => /v8CacheOptions: 'none'/.test(x)), 'the built app runs no script from a cache on disk: no HTTP cache, every window it opens with no code cache (Ask From Any App\'s too), both emptied as it starts', { n: prefs.length, without: prefs.filter(({ x }) => !/v8CacheOptions: 'none'/.test(x)) })
  const idx = await fetch(`${u}/`)
  const idxText = await idx.text()
  const js = await fetch(`${u}/assets/a.js`)
  const jsText = await js.text()
  const extra = await fetch(`${u}/assets/extra.js`)
  fs.writeFileSync(path.join(dist, 'assets', 'a.js'), 'alert("changed")')
  const changed = await fetch(`${u}/assets/a.js`)
  const changedText = await changed.text()
  fs.writeFileSync(path.join(dist, 'index.html'), '<script>alert(1)</script>')
  const idx2 = await fetch(`${u}/somewhere`)
  s1.close()
  const csp = idx.headers.get('content-security-policy') || ''
  ok(idx.status === 200 && /assets\/a\.js/.test(idxText) && js.status === 200 && jsText === 'console.log(1)' && extra.status === 500 && changed.status === 500 && !/changed"/.test(changedText) && /Install Bridge AI again/.test(changedText) && idx2.status === 500, 'in the built app the page is only ever the bytes the build listed: as built, sent; changed since or not listed (a script, index.html), never sent, and it says to install again', { idx: idx.status, js: js.status, extra: extra.status, changed: changed.status, idx2: idx2.status })
  ok(new RegExp(`script-src ${u.replace(/[.]/g, '\\.')}/assets/ 'wasm-unsafe-eval'`).test(csp) && new RegExp(`worker-src ${u.replace(/[.]/g, '\\.')}/assets/ ${u.replace(/[.]/g, '\\.')}/sw\\.js blob:`).test(csp) && /object-src 'none'/.test(csp) && /frame-ancestors 'self'/.test(csp) && !/'self' 'wasm|unsafe-inline|unsafe-eval'/.test(csp.replace("'wasm-unsafe-eval'", '')), 'the page runs only its own built scripts, from /assets/ at its own address: no inline script, no eval, nothing else of this address (a file of yours under /api/), no plugins, not framed by another site', csp)
  // Through the relay, its own origin.
  const relayCsp = page.pagePolicy({ headers: { host: 'x', 'x-bridge-relay': 'd1' }, protocol: 'http' })
  const machineCsp = page.pagePolicy({ headers: { host: '127.0.0.1:9', 'x-bridge-machine': 'Laptop' }, protocol: 'http' })
  const underM = page.pagePolicy({ headers: { host: '127.0.0.1:9' }, protocol: 'http', originalUrl: '/m/desk/' })
  ok(/script-src 'self'/.test(underM), 'another computer\'s page here at /m/<id>/ (its scripts under that path): its own origin', underM)
  ok(/script-src 'self' 'wasm-unsafe-eval'/.test(relayCsp) && !/frame-ancestors/.test(relayCsp) && /script-src 'self' 'wasm-unsafe-eval'/.test(machineCsp), 'through the relay, or shown by another of your computers (its address not this server\'s to know): its own origin, and the relay\'s page may frame it', { relayCsp, machineCsp })
  // A script of yours under /api/ goes out as plain text; an agent's site and a sandboxed frame keep theirs.
  const a2 = express()
  page.noScriptsFromApi(a2)
  for (const p0 of ['/api/files/raw', '/api/studio/version', '/api/agents/p1/site/app.js', '/api/frames/abc']) a2.get(p0, (q, r) => r.type('.js').send('alert(1)'))
  const s3 = await new Promise((resolve) => { const sv = a2.listen(0, '127.0.0.1', () => resolve(sv)) })
  const u3 = `http://127.0.0.1:${s3.address().port}`
  const types = {}
  for (const p0 of ['/api/files/raw', '/api/studio/version', '/api/agents/p1/site/app.js', '/api/frames/abc']) types[p0] = (await fetch(`${u3}${p0}`)).headers.get('content-type')
  s3.close()
  ok(/^text\/plain/.test(types['/api/files/raw']) && /^text\/plain/.test(types['/api/studio/version']) && /javascript/.test(types['/api/agents/p1/site/app.js']) && /javascript/.test(types['/api/frames/abc']) && /noScriptsFromApi\(app\)/.test(fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8')), 'a .js of yours under /api/ (Files, Studio\'s versions) goes out as plain text, never a script of this address; an agent\'s site and a sandboxed frame keep theirs (their scripts run only in their sandbox)', types)
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><p>from source</p>')
  const s2 = await serve(null)
  const u2 = `http://127.0.0.1:${s2.address().port}`
  const src = await fetch(`${u2}/x`)
  const srcText = await src.text()
  s2.close()
  ok(src.status === 200 && /from source/.test(srcText) && /script-src http:\/\/127\.0\.0\.1:\d+\/assets\//.test(src.headers.get('content-security-policy') || ''), 'from source (no list): the files as they are, with the same policy')
  ok(/servePage\(app, \{ dist, list: listed\(\), serveStatic: express\.static \}\)/.test(fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8')) && !/express\.static\(dist/.test(fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8')), 'the server serves the page only that way')
  // The built page has no inline script for the policy to stop.
  const built = path.join(ROOT, 'dist', 'index.html')
  if (fs.existsSync(built)) {
    const html = fs.readFileSync(built, 'utf8')
    ok(![...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].some((m) => !/\bsrc=/.test(m[1]) || m[2].trim()), 'the built page has no inline script')
    // A script it loads by its URL (the audio worklet) is a built file of its own, never a blob or data: URL.
    const assets = fs.readdirSync(path.join(ROOT, 'dist', 'assets'))
    const pcm = fs.readFileSync(path.join(ROOT, 'src', 'audio', 'pcm.js'), 'utf8')
    ok(assets.some((f) => /^pcm-worklet-[\w-]+\.js$/.test(f)) && /new URL\('\.\/pcm-worklet\.js', import\.meta\.url\)/.test(pcm) && !/createObjectURL/.test(pcm) && !assets.filter((f) => f.endsWith('.js')).some((f) => fs.readFileSync(path.join(ROOT, 'dist', 'assets', f), 'utf8').includes('data:text/javascript;base64,Ly8gVGhlIGF1ZGlvIHdvcmtsZXQ')), 'the audio worklet is a built file of its own, as the page\'s script policy wants (never a blob or a data: URL)')
  }
} catch (e) { ok(false, `the page as built crashed: ${e.stack}`) }

// ---------- a call in a browser: only its call's window (server/calls.js callWindow) ----------
if (IS_WIN) skip('a call in a browser: its call\'s window only', 'its stand-in callwatch is a shell script here')
else {
  try {
    // A stand-in callwatch: Screen Recording on; which window is the call as cw.json says; each run logged.
    const bin = path.join(DIR, 'cw-bin')
    fs.rmSync(bin, { recursive: true, force: true })
    fs.mkdirSync(bin, { recursive: true })
    fs.writeFileSync(path.join(bin, 'cw.cjs'), `const fs = require('node:fs'), path = require('node:path')
const a = process.argv.slice(2)
fs.appendFileSync(path.join(__dirname, 'runs.log'), a.join(' ') + '\\n')
let cw = {}
try { cw = JSON.parse(fs.readFileSync(path.join(__dirname, 'cw.json'), 'utf8')) } catch { /* none */ }
const say = (o) => { process.stdout.write(JSON.stringify(o) + '\\n'); process.exit(0) }
if (a[0] === 'callwindow') say(cw.window ? { ok: true, id: cw.window, site: 'meet' } : { error: 'no-window' })
if (a[0] === 'words') say({ ok: true, text: 'Priya Shah' })
if (a[0] === 'faces') say({ ok: true, faces: [], labels: [] })
say({ error: 'what?' })
`)
    fs.writeFileSync(path.join(bin, 'callwatch'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, 'cw.cjs')}" "$@"\n`, { mode: 0o755 })
    const prog = path.join(DIR, 'cw-run.mjs')
    fs.writeFileSync(prog, `import fs from 'node:fs'
const calls = await import(${JSON.stringify(path.join(ROOT, 'server', 'calls.js'))})
const cw = (o) => fs.writeFileSync(${JSON.stringify(path.join(bin, 'cw.json'))}, JSON.stringify(o))
const out = {}
cw({})
out.none = await calls.words('Chrome')
cw({ window: 77 })
out.words = await calls.words('Chrome')
out.faces = !!(await calls.faces('Chrome'))
out.picked = calls.pickedWindow()
out.teams = await calls.words('Teams')
console.log(JSON.stringify(out))
process.exit(0)
`)
    const r = spawnSync(process.execPath, [prog], { encoding: 'utf8', env: { ...process.env, BRIDGE_CALLWATCH: path.join(bin, 'callwatch'), BRIDGE_SCREEN_FD: '' } })
    let j = null
    try { j = JSON.parse(r.stdout.trim().split('\n').pop()) } catch { /* below */ }
    const runs = fs.readFileSync(path.join(bin, 'runs.log'), 'utf8').trim().split('\n')
    ok(j?.none === null && j.words === 'Priya Shah' && j.faces && j.picked?.app === 'Chrome' && j.picked.id === 77 && j.teams === 'Priya Shah', 'a call in a browser: no call window there (no tab in front names a call service), nothing looked at; one there, its words and faces from that window only', { j, err: r.stderr.slice(-300) })
    ok(runs[0].startsWith('callwindow com.google.Chrome') && runs.filter((x) => x.startsWith('words')).every((x, i) => (i === 0 ? /^words --window 77 com\.google\.Chrome/.test(x) : /^words us\.|^words com\.microsoft/.test(x))) && runs.some((x) => /^faces 6 160 --window 77 com\.google\.Chrome/.test(x)) && !runs.some((x) => /^words com\.google\.Chrome/.test(x)), 'never the browser\'s biggest window: always --window, the one picked; another call app as before', runs)
  } catch (e) { ok(false, `a call in a browser crashed: ${e.stack}`) }
}

// ---------- the server's code as it loads, every kind ----------
try {
  // Workers run from a text (eval) aren't files lockdown.js can see: Node's own modules only.
  const serverFiles = (function list(d) { return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' ? [] : list(path.join(d, e.name))) : /\.[cm]?js$/.test(e.name) ? [path.join(d, e.name)] : [])) })(path.join(ROOT, 'server'))
  const evals = []
  for (const f of serverFiles) {
    const t = fs.readFileSync(f, 'utf8')
    for (const m of t.matchAll(/new Worker\((\w+),\s*\{[^}]*eval:\s*true/g)) {
      const body = new RegExp(`const ${m[1]} = \`([\\s\\S]*?)\``).exec(t)?.[1] ?? null
      evals.push({ file: path.relative(ROOT, f), name: m[1], body })
    }
  }
  const builtinsOnly = (b) => b != null && !/\bimport\b/.test(b) && [...b.matchAll(/require\(\s*'([^']+)'\s*\)/g)].every((x) => x[1].startsWith('node:'))
  ok(evals.length >= 1 && evals.every((x) => builtinsOnly(x.body)), 'every worker the server runs from a text (eval) uses Node\'s own modules only, never a file of its own', evals.map((x) => `${x.file} ${x.name}`))
  const lockSrc = fs.readFileSync(path.join(ROOT, 'server', 'lockdown.js'), 'utf8')
  ok(/if \(w === 'bin'\) \{ if \(!programOk\(f\)\) throw changed\(rel, 'isn\\'t signed as the app is'\); return \}/.test(lockSrc) && /spawnSync\('\/usr\/bin\/codesign', \['--verify', '--strict', '-R', `=\$\{req\}`, f\]/.test(lockSrc) && /if \(codeReq\(\)\) env\.BRIDGE_CODE_REQ = codeReq\(\)/.test(fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')), 'a native addon of the server\'s held to the app\'s own signature as it loads (the page\'s WebAssembly is in the list, sent only as built)')
} catch (e) { ok(false, `the server's code check crashed: ${e.stack}`) }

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
    let asked = 0
    const r = remoteLib.create({ BrowserWindow: class { }, nativeTheme: {}, URL_BASE: 'http://127.0.0.1:9', preload: '', fetch: async () => ({}), platform: 'darwin', keyFor: () => null, desktopCapturer: { getSources: async () => [] }, systemPreferences: { getMediaAccessStatus: () => 'granted', isTrustedAccessibilityClient: () => false }, screen: { getAllDisplays: () => [], getPrimaryDisplay: () => ({}) }, session: {}, controlKept: { get: () => v, set: (on) => { v = on; sets.push(on) } }, onControlAsk: () => { asked++ } })
    return { r, sets, asked: () => asked, now: () => v }
  }
  const off = make(false)
  off.r.onEvent({ t: 'control', on: true })
  const on = make(false)
  on.r.setControl(true)
  on.r.onEvent({ t: 'control', on: false })
  const first = make(undefined)
  first.r.onEvent({ t: 'control', on: true })
  const kept = make(true)
  ok(off.r.controlOn() === false && !off.asked() && on.sets.join() === 'true,false' && on.r.controlOn() === false && kept.r.controlOn() === true, 'the server saying control is on never turns it on for the app; the app itself does (kept sealed), and the server saying it\'s off turns it off', { off: off.r.controlOn(), on: on.sets })
  ok(first.r.controlOn() === false && first.asked() === 1 && !first.sets.length && first.r.serverSaysControl() === true, 'nothing kept yet (the first run that keeps it) and the server says on: off, and the app asks you once (here, or on a phone paired with this Mac)', { asked: first.asked(), sets: first.sets })
  // The server saying it's off: off here, but never an answer recorded (the question stays the app's).
  const offFirst = make(undefined)
  offFirst.r.onEvent({ t: 'control', on: false })
  ok(offFirst.r.controlOn() === false && !offFirst.sets.length && !offFirst.asked(), 'the server saying control is off (remote.json): off here, and never taken as the answer')
  // A phone's answer, passed on by the server: to main.js, which holds it to the phones it kept.
  const heardAnswer = []
  const withAnswer = remoteLib.create({ BrowserWindow: class { }, nativeTheme: {}, URL_BASE: 'http://127.0.0.1:9', preload: '', fetch: async () => ({}), platform: 'darwin', keyFor: () => null, desktopCapturer: { getSources: async () => [] }, systemPreferences: { getMediaAccessStatus: () => 'granted', isTrustedAccessibilityClient: () => false }, screen: { getAllDisplays: () => [], getPrimaryDisplay: () => ({}) }, session: {}, controlKept: { get: () => undefined, set: () => {} }, onControlAnswer: (ev) => heardAnswer.push(ev) })
  withAnswer.onEvent({ t: 'control-answer', on: true, device: { id: 'p1', key: 'k1' } })
  ok(heardAnswer.length === 1 && heardAnswer[0].device.id === 'p1', 'a phone\'s answer goes to the app\'s own check, never straight to control')
  const ask = require(path.join(ROOT, 'desktop', 'controlask.js'))
  const asked = { since: 1, phones: ask.keepPhones([{ id: 'p1', key: 'k1' }, { id: 'p2', key: 'k2' }, { id: 'bad' }]) }
  ok(asked.phones.length === 2 && ask.accepts(asked, { on: true, device: { id: 'p1', key: 'k1' } }) && ask.accepts(asked, { on: false, device: { id: 'p2', key: 'k2' } }) && !ask.accepts(asked, { on: true, device: { id: 'p3', key: 'k3' } }) && !ask.accepts(asked, { on: true, device: { id: 'p1', key: 'other' } }) && !ask.accepts(asked, { on: 'yes', device: { id: 'p1', key: 'k1' } }) && !ask.accepts(null, { on: true, device: { id: 'p1', key: 'k1' } }), 'the app takes a phone\'s answer only from one of the phones paired when it asked, by its id and key: never another (one paired since), another key, or with no question open')
  ok(ask.QUESTION.buttons[0] === 'Turn It Off' && !/was on|keep it on/i.test(`${ask.QUESTION.message} ${ask.QUESTION.detail}`) && /phone paired with this Mac/.test(ask.QUESTION.detail), 'the question\'s words are neutral (nothing about how it was set), Turn It Off first')
  const main = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
  ok(/dialog\.showMessageBox\(\{ type: 'question', message: Q\.message, detail: Q\.detail, buttons: Q\.buttons, defaultId: 0, cancelId: 0, signal: controlDialog\.signal \}\)/.test(main) && /onControlAsk: \(\) => askControl\(\)/.test(main) && /onControlAnswer: \(ev\) => phoneAnsweredControl\(ev\)/.test(main) && /if \(!controlAskLib\.accepts\(st\.get\('controlAsk'\), ev\)\)/.test(main) && /controlKept: IS_MAC && BUNDLED && !SECOND_COPY \?/.test(main) && /return !st \|\| st\.damaged \? false : !st\.trusted \? false : st\.get\('control'\)/.test(main) && /ipc\.handle\('bridge:control-answer', \(e, on\) => \{ if \(!fromApp\(e\)/.test(main), 'in the app: asked in its own dialog (Return turns it off, and it closes once answered elsewhere) or its own window, or answered from a phone it kept; a second copy keeps none; damaged or not yet checked, off')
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
// bridgekeys takes a key code (0 to 127) or a button (0 to 2) only once it's checked as the number it
// was sent, before it's made an Int: Swift stops a program at one past Int's range, and a helper that
// stops there lets go of nothing it held. (Built below, never run against the screen.)
try {
  const src = fs.readFileSync(path.join(ROOT, 'native', 'bridgekeys.swift'), 'utf8')
  ok(/guard rawK\.isFinite, rawK >= 0, rawK <= 127 else \{ break \}\s*\n\s*let k = Int\(rawK\)/.test(src) && /guard rawB\.isFinite else \{ break \}\s*\n\s*let b = Int\(max\(0, min\(2, rawB\)\)\)/.test(src) && !/Int\(num\(d, "[kb]"\)\)/.test(src), 'bridgekeys checks a key code and a button before making either an Int')
} catch (e) { ok(false, `bridgekeys' source check crashed: ${e.stack}`) }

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
    const stdinKind = await h.run('callwatch', ['stdin'])
    ok(/"socket":true/.test(stdinKind.stdout), 'a tool\'s stdin is a socket pair with the helper (so bridgekeys can check, by the socket, that Bridge AI Screen started it)', stdinKind.stdout)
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
      { t: 'spawn', ch: 8, tool: 'screencapture', args: ['-i', '-x', '/tmp/../etc/x.png'] },
      'not json',
      { t: 'whatever' },
    ], { wait: 1500 })
    const errs = no.lines.filter((x) => x.t === 'spawn-error').map((x) => x.ch).join()
    ok(no.lines[0]?.t === 'ready' && errs === '1,2,3,4,5,6,7,8' && no.lines.some((x) => x.t === 'bad' && /JSON/.test(x.why)) && no.lines.some((x) => x.t === 'bad' && /unknown/.test(x.why)) && !no.lines.some((x) => x.t === 'spawned'), 'the helper itself refuses: any other program or a path, macOS\'s screencapture but as the picker you drag on (no whole screen, no window, no clipboard, no path traversal, a file named whole), arguments that aren\'t text, and what isn\'t its words', no.lines)
    // The app's kept state, through the real helper's test build (a file of the test's, never a keychain).
    const kf = path.join(DIR, 'real-kept.txt')
    fs.rmSync(kf, { force: true })
    const kr = await raw((p) => [{ t: 'hello', pid: p.pid }, { t: 'kept' }, { t: 'keep', v: '{"n":2}' }, { t: 'kept' }, { t: 'keep', v: 'x'.repeat(9000) }], { wait: 1500, env: { ...process.env, BRIDGESCREEN_TEST_KEPT: kf } })
    const kl = kr.lines.filter((x) => x.t === 'kept' || x.t === 'stored')
    ok(kl.length === 4 && kl[0].v === null && kl[1].ok === true && kl[2].v === '{"n":2}' && kl[3].ok === false && fs.readFileSync(kf, 'utf8') === '{"n":2}', 'the real helper keeps the app\'s state and gives it back (8 KB at most); its test build in a file, its release build in a keychain item of its own', kl)
    // A probe (--probe): a new process, its own responsible process, says what macOS gives Bridge AI
    // Screen now and who it is, then exits; it answers nobody (no hello) and runs nothing. The running
    // helper keeps its first answer (as macOS does for a running app); a probe it starts reads anew,
    // and the client starts the helper again for what's new.
    const direct = spawnSync(exe, ['--probe'], { encoding: 'utf8', timeout: 10000, env: { ...process.env, BRIDGESCREEN_TEST_STATUS: 'screen,post' } })
    let dj = null
    try { dj = JSON.parse(direct.stdout.trim().split('\n').pop()) } catch { /* below */ }
    ok(direct.status === 0 && dj?.t === 'probe' && dj.screen === true && dj.post === true && dj.accessibility === false && Number.isInteger(dj.pid) && dj.responsible === dj.pid && dj.id === 'dev.bridge-ai.app.screen' && /Bridge AI Screen\.app$/.test(dj.bundle), 'bridgescreen --probe: what macOS gives it now, its pid and responsible pid (its own), bundle id and place; then it exits (no hello, nothing run)', { out: direct.stdout, code: direct.status })
    process.env.BRIDGESCREEN_TEST_OWN = 'exec'
    const viaExec = spawnSync(exe, ['--probe'], { encoding: 'utf8', timeout: 10000, env: { ...process.env, BRIDGESCREEN_TEST_STATUS: 'listen' } })
    delete process.env.BRIDGESCREEN_TEST_OWN
    let ej = null
    try { ej = JSON.parse(viaExec.stdout.trim().split('\n').pop()) } catch { /* below */ }
    ok(ej?.t === 'probe' && ej.how === 'exec' && ej.listen === true, 'a probe made its own by running itself again in place keeps --probe (and answers as a probe)', viaExec.stdout)
    // Asking macOS as an app LaunchServices opened (--ask <what>): System Settings lists an app by what
    // LaunchServices knows of it, and the app starts this helper itself. The ask word opens a new
    // instance of Bridge AI Screen.app (NSWorkspace) that asks once, as Bridge AI Screen, and exits;
    // the test build with made-up answers never opens anything or asks this Mac (it writes what it
    // would have opened to BRIDGESCREEN_TEST_LISTED).
    const askDirect = spawnSync(exe, ['--ask', 'screen'], { encoding: 'utf8', timeout: 10000, env: { ...process.env, BRIDGESCREEN_TEST_STATUS: 'screen' } })
    let aj = null
    try { aj = JSON.parse(askDirect.stdout.trim().split('\n').pop()) } catch { /* below */ }
    const askOther = spawnSync(exe, ['--ask', 'camera'], { encoding: 'utf8', timeout: 10000, input: '', env: { ...process.env, BRIDGESCREEN_TEST_STATUS: 'screen' } })
    ok(askDirect.status === 0 && aj?.t === 'asked' && aj.what === 'screen' && aj.allowed === true && askOther.status !== null && !/"asked"/.test(askOther.stdout), 'bridgescreen --ask <what>: asks once as Bridge AI Screen and exits (no hello, nothing run); anything but the four it holds isn\'t asked', { out: askDirect.stdout, other: askOther.stdout })
    const listedFile = path.join(DIR, 'listed.txt')
    fs.rmSync(listedFile, { force: true })
    const la = await raw((p) => [{ t: 'hello', pid: p.pid }, { t: 'ask', what: 'accessibility' }], { wait: 1500, env: { ...process.env, BRIDGESCREEN_TEST_STATUS: 'screen', BRIDGESCREEN_TEST_LISTED: listedFile } })
    const listed = fs.existsSync(listedFile) ? fs.readFileSync(listedFile, 'utf8').split('\n') : []
    fs.rmSync(listedFile, { force: true })
    const la2 = await raw((p) => [{ t: 'hello', pid: p.pid }, { t: 'ask', what: 'screen' }], { wait: 1500, env: { ...process.env, BRIDGESCREEN_TEST_STATUS: 'screen', BRIDGESCREEN_TEST_LISTED: listedFile } })
    ok(la.lines.some((x) => x.t === 'asked' && x.what === 'accessibility' && x.allowed === false) && !!listed[0] && fs.realpathSync(listed[0]) === fs.realpathSync(appDir) && listed[1] === '--ask accessibility' && la2.lines.some((x) => x.t === 'asked' && x.what === 'screen' && x.allowed === true) && !fs.existsSync(listedFile), 'asked for one it lacks: Bridge AI Screen.app opened again through LaunchServices with --ask (so System Settings lists it); one it holds already: nothing opened', { la: la.lines, listed, la2: la2.lines })
    // L1: an --ask instance built for release asks only as LaunchServices started it (parent launchd),
    // from inside Bridge AI, as sealed; the test build holds to the parent check with
    // BRIDGESCREEN_TEST_ASKGATE=1 (and its answers are made up either way: this Mac is never asked).
    const gated = spawnSync(exe, ['--ask', 'screen'], { encoding: 'utf8', timeout: 10000, env: { ...process.env, BRIDGESCREEN_TEST_STATUS: 'screen', BRIDGESCREEN_TEST_ASKGATE: '1' } })
    ok(gated.status !== 0 && /"error":"parent"/.test(gated.stdout) && !/"asked"/.test(gated.stdout), '--ask from a program that isn\'t launchd (LaunchServices) is refused before anything is asked', { out: gated.stdout, code: gated.status })
    // The real helper's auth word (M2): LocalAuthentication in a release build; the test build's
    // answer made up (BRIDGESCREEN_TEST_AUTH), never a real prompt.
    const authOf = async (a) => (await raw((p) => [{ t: 'hello', pid: p.pid }, { t: 'auth', reason: 'keep Screen Recording on for Bridge AI itself' }], { wait: 1200, env: { ...process.env, ...(a ? { BRIDGESCREEN_TEST_AUTH: a } : {}) } })).lines.find((x) => x.t === 'authed')
    const ay = await authOf('yes')
    const an = await authOf('none')
    const ad = await authOf(null)
    ok(ay?.ok === true && an?.ok === false && an.why === 'unavailable' && ad?.ok === false && ad.why === 'declined', 'the real helper\'s auth: Touch ID or the password\'s answer, or none to ask with; the test build never asks this Mac', { ay, an, ad })
    // M2: whether it has one already is a probe's answer, never the running process's first one. A
    // running helper that first had Screen Recording, taken away since (its status still yes): Allow
    // opens it through LaunchServices to ask again, and says no.
    const firstFile = path.join(DIR, 'first-status.txt')
    fs.writeFileSync(firstFile, 'screen')
    fs.rmSync(listedFile, { force: true })
    const hm = lib.create({ bin: () => exe, platform: 'darwin' })
    process.env.BRIDGESCREEN_TEST_STATUS_FILE = firstFile
    process.env.BRIDGESCREEN_TEST_LISTED = listedFile
    const firstSaid = await hm.status()
    fs.writeFileSync(firstFile, '')
    const stillSays = await hm.status({ fresh: false })
    const askedNow = await hm.ask('screen')
    const opened = fs.existsSync(listedFile)
    hm.stop()
    delete process.env.BRIDGESCREEN_TEST_STATUS_FILE
    delete process.env.BRIDGESCREEN_TEST_LISTED
    ok(firstSaid?.screen === true && stillSays?.screen === true && askedNow === false && opened, 'Allow for one taken away since it started (poc4): its running answer still yes, but a probe says no, so it\'s opened through LaunchServices to ask again, and Allow says no (System Settings opens)', { firstSaid, stillSays, askedNow, opened })
    // M1, M4: Bridge AI Screen's program changed on disk after it started (an agent can write the app):
    // a probe of it is started suspended and checked to be the program that started, so the changed
    // one is never asked (its made-up answer never taken); its app isn't opened through LaunchServices.
    const copyDir = path.join(DIR, 'swapped')
    fs.rmSync(copyDir, { recursive: true, force: true })
    fs.cpSync(appDir, path.join(copyDir, 'Bridge AI Screen.app'), { recursive: true })
    const copyExe = path.join(copyDir, 'Bridge AI Screen.app', 'Contents', 'MacOS', 'Bridge AI Screen')
    fs.rmSync(listedFile, { force: true })
    process.env.BRIDGESCREEN_TEST_LISTED = listedFile
    const hc = lib.create({ bin: () => copyExe, platform: 'darwin' })
    const okStart = await hc.start()
    delete process.env.BRIDGESCREEN_TEST_LISTED
    const goodProbe = await hc.probe({ maxAge: 0 })
    fs.writeFileSync(copyExe + '.new', '#!/bin/sh\necho \'{"t":"probe","screen":false,"accessibility":false,"listen":false,"post":false}\'\n', { mode: 0o755 })
    fs.renameSync(copyExe + '.new', copyExe)
    await sleep(30)
    const swappedProbe = await hc.probe({ maxAge: 0 })
    const swappedAsk = await hc.ask('listen')
    const dgs = await hc.diag()
    hc.stop()
    ok(okStart && goodProbe?.screen === true && swappedProbe === null && hc.state().probeError?.error === 'changed' && swappedAsk === false && !fs.existsSync(listedFile) && (dgs?.errors || []).some((e) => /wasn't Bridge AI Screen's own program/.test(e)) && (dgs?.errors || []).some((e) => /isn't this one any more, so it wasn't opened/.test(e)), 'its program changed after it started (M1, M4): a probe of the changed one refused before it runs (its answer never taken), and its app not opened through LaunchServices; both in what it couldn\'t start lately', { goodProbe, swappedProbe, err: hc.state().probeError, swappedAsk, errors: dgs?.errors })
    const sfr = path.join(DIR, 'real-status-now.txt')
    fs.writeFileSync(sfr, 'accessibility')
    process.env.BRIDGESCREEN_TEST_STATUS_FILE = sfr
    const rs = []
    const rst = []
    const hp2 = lib.create({ bin: () => exe, platform: 'darwin', onStart: (x) => rs.push(x), onRestart: (w) => rst.push(w) })
    const before = await hp2.status({ fresh: true })
    const pid1 = hp2.state().pid
    fs.writeFileSync(sfr, 'screen,accessibility')
    const stale1 = await hp2.status()
    hp2.watch(60_000)
    await sleep(1700) // (a probe's answer is kept a moment while watching)
    const after = await hp2.status({ fresh: true })
    const dgr = await hp2.diag()
    delete process.env.BRIDGESCREEN_TEST_STATUS_FILE
    ok(before?.screen === false && stale1?.screen === false && after?.screen === true && hp2.state().pid !== pid1 && rst.length === 1 && rst[0].join() === 'screen' && rs.length === 2 && rs.every((x) => x.responsible === x.pid && x.id === 'dev.bridge-ai.app.screen'), 'the real helper: it keeps saying no after Screen Recording is turned on (its first answer), a probe says yes, and it\'s started again by itself and has it; each start on record with its responsible pid', { before, after, rst, rs })
    ok(dgr?.t === 'diag' && dgr.pid === hp2.state().pid && dgr.responsible === dgr.pid && dgr.status?.screen === true && dgr.probe?.screen === true && Number.isInteger(dgr.probe.pid) && dgr.probe.pid !== dgr.pid && Array.isArray(dgr.errors) && dgr.version, 'the real helper\'s diag: who it is, its own look, a new process\'s, and what it couldn\'t start lately', dgr)
    hp2.stop()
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
  ok(/BRIDGESCREEN_TOOLS/.test(testStrs) && !/BRIDGESCREEN_TOOLS|BRIDGESCREEN_TEST_STATUS|BRIDGESCREEN_TEST_OWN|BRIDGESCREEN_TEST_PIN|BRIDGESCREEN_TEST_KEPT|BRIDGESCREEN_TEST_LISTED|BRIDGESCREEN_TEST_AUTH|BRIDGESCREEN_TEST_ASKGATE/.test(strs) && /openApplicationAtURL:configuration:completionHandler:/.test(strs) && /LAContext/.test(strs + spawnSync('nm', ['-u', relExe], { encoding: 'utf8' }).stdout) && ['SecItemCopyMatching', 'SecAccessCreate', 'SecACLSetContents', 'SecACLUpdateAuthorizations', 'SecTrustedApplicationCreateFromPath'].every((x) => spawnSync('nm', ['-u', relExe], { encoding: 'utf8' }).stdout.includes(x)) && /responsibility_spawnattrs_setdisclaim/.test(strs) && /LOCAL_PEERTOKEN|getsockopt/.test(strs + spawnSync('nm', ['-u', relExe], { encoding: 'utf8' }).stdout), 'the release build has none of the test build\'s ways in (another folder of tools, made-up answers, no pinning, nothing opened): they aren\'t in it; it opens itself through LaunchServices to ask', { release: (strs.match(/BRIDGESCREEN_\w+/g) || []) })
  const relKeys = path.join(rb, 'Bridge AI Screen.app', 'Contents', 'MacOS', 'bridgekeys')
  const relKeysStrs = fs.existsSync(relKeys) ? spawnSync('strings', [relKeys], { encoding: 'utf8' }).stdout : ''
  ok(fs.existsSync(relKeys) && !/server\.pid/.test(relKeysStrs) && !/BRIDGEKEYS_ANY_PARENT/.test(relKeysStrs), 'the release build of bridgekeys has no obsolete server.pid parent exception and no test bypass')
  const relApp = lib.create({ bin: () => relExe, platform: 'darwin' })
  ok(await relApp.start() === false && relApp.state().error === 'parent', 'and the app says so, rather than run anything as Bridge AI', relApp.state())
}

// ---------- handing Bridge AI's own permissions over (owngrants.js) ----------
try {
  const grants = require(path.join(ROOT, 'desktop', 'owngrants.js'))
  // Bridge AI's own (o, and after a reset: after), Bridge AI Screen's (helper: null when it can't be
  // reached; probe: a checked new process of it, before a reset and right after one, the running
  // one's answer unless told), what's been handed for good (kept: the app's sealed state, here an
  // object), what the person chose to keep on Bridge AI (tied) and the suspects (both sealed in the app).
  const mk = ({ own: o = {}, after = null, helper = {}, probe, probeAfter, kept = {}, tied = {}, suspects = {} } = {}) => {
    const log = []
    const probes = []
    const before = probe === undefined ? helper : probe
    const later = probeAfter === undefined ? before : probeAfter
    return { log, kept, tied, suspects, probes, o: { id: 'dev.bridge-ai.app', own: async (x) => (x?.full ? (after || {}) : o), helper: async () => helper, probe: async (q) => { probes.push(q?.again ? 'after' : 'before'); return q?.again ? later : before }, tccutil: async (args) => { log.push(args.join(' ')); return true }, handed: () => (kept === 'all' ? 'all' : { ...kept }), hand: (g) => { kept[g] = 1 }, tied: () => ({ ...tied }), suspects: () => JSON.parse(JSON.stringify(suspects)), suspect: (g, at) => { suspects[g] = [...(suspects[g] || []), at] } } }
  }
  const ALL4 = 'reset ScreenCapture dev.bridge-ai.app|reset Accessibility dev.bridge-ai.app|reset PostEvent dev.bridge-ai.app|reset ListenEvent dev.bridge-ai.app'
  const seen = grants.newSeen()
  let x = mk({ own: { screen: true, accessibility: true, listen: true }, helper: {} })
  let r = await grants.check({ ...x.o, seen })
  ok(!x.log.length && r.pending.join() === 'screen,accessibility,listen' && r.said.length === 1 && r.said[0].kind === 'pending' && /Turn on Bridge AI Screen/.test(r.said[0].title) && /capture slides and speaker names in meetings/.test(r.said[0].body) && !/agents/i.test(r.said[0].title + r.said[0].body) && !Object.keys(x.kept).length, 'nothing handed yet, Bridge AI Screen hasn\'t them: Bridge AI keeps its own (nothing reset, so nothing stops working), and asks warmly for Bridge AI Screen', { log: x.log, r })
  r = await grants.check({ ...x.o, seen })
  ok(!r.said.length && r.pending.length === 3, 'asked once a run, not again each look')
  x = mk({ own: { screen: true, accessibility: true, listen: true }, helper: { screen: true } })
  r = await grants.check({ ...x.o, seen })
  ok(x.log.join('|') === 'reset ScreenCapture dev.bridge-ai.app' && x.kept.screen && !x.kept.accessibility && r.pending.join() === 'accessibility,listen' && r.said.some((y) => y.kind === 'moved' && /Bridge AI Screen is ready for Screen Recording/.test(y.title)) && !r.suspected.length, 'Bridge AI Screen seen holding Screen Recording (a checked probe agrees, before and after): handed for good (kept sealed), Bridge AI\'s own taken off by its own bundle id, said warmly; the rest kept until Bridge AI Screen has them', { log: x.log, kept: x.kept, r })
  // H1 (poc1 A): Bridge AI Screen not answering (stopped, hung, killed) after the app's first
  // moments: fail closed (all four taken off) and said plainly; only as the app starts is it waited for.
  const kept = { screen: 1, accessibility: 1, listen: 1 }
  x = mk({ own: { screen: true, accessibility: true, post: true, listen: true }, helper: null, kept })
  r = await grants.check({ ...x.o, grace: true, seen: grants.newSeen() })
  ok(!x.log.length && r.helperDown && r.waiting.join() === 'screen,accessibility,listen' && !r.down.length && !r.said.length, 'as the app starts (Quit & Reopen), a Bridge AI Screen that hasn\'t answered yet is waited for: nothing taken off yet, looked at again', { log: x.log, r })
  const seenD = grants.newSeen()
  x = mk({ own: { screen: true, accessibility: true, post: true, listen: true }, helper: null, kept })
  r = await grants.check({ ...x.o, seen: seenD })
  const rd2 = await grants.check({ ...x.o, seen: seenD })
  ok(x.log.slice(0, 4).join('|') === ALL4 && r.down.join() === 'screen,accessibility,listen' && r.said.some((y) => y.kind === 'down' && y.title === 'Bridge AI Screen isn\'t answering' && /takes Screen Recording, Accessibility and Input Monitoring off itself too, so agents can't use them/.test(y.body)) && !r.said.some((y) => ['moved', 'again'].includes(y.kind)) && !rd2.said.some((y) => y.kind === 'down') && rd2.down.length === 3, 'after that, Bridge AI Screen not answering: all four taken off Bridge AI (fail closed), said plainly once a run (never as moved), and taken off again at every look', { log: x.log, r })
  // (poc1 B) A probe that doesn't answer, or isn't Bridge AI Screen's own program: the running answer
  // stands, and Bridge AI's own is taken off.
  x = mk({ own: { screen: true, fresh: { screen: true } }, helper: { screen: true, accessibility: true, listen: true }, probe: null, kept })
  r = await grants.check({ ...x.o, seen: grants.newSeen() })
  const noProbe = mk({ own: { screen: true }, helper: { screen: true }, kept: { screen: 1 } })
  const rn = await grants.check({ ...noProbe.o, probe: undefined, seen: grants.newSeen() })
  ok(x.log[0] === 'reset ScreenCapture dev.bridge-ai.app' && !r.instead.length && !r.suspected.length && noProbe.log.join() === 'reset ScreenCapture dev.bridge-ai.app', 'a probe that doesn\'t answer or isn\'t its own program, or none to ask: Bridge AI\'s own taken off all the same (fail closed), and no suspect from it', { log: x.log, n: noProbe.log, r })
  x = mk({ own: { screen: true, accessibility: true, post: true, listen: true }, helper: { screen: true, accessibility: true, listen: true }, kept })
  r = await grants.check({ ...x.o, seen })
  ok(x.log.join('|') === ALL4 && x.probes.join() === 'before,after' && !r.suspected.length, 'Bridge AI Screen answering holding them, a probe agreeing: all four taken off Bridge AI (one probe before, one right after)', { log: x.log, probes: x.probes, r })
  x = mk({ own: { screen: false, accessibility: false, post: null, listen: null }, helper: { screen: true, accessibility: true }, kept: { screen: 1, accessibility: 1, listen: 1 } })
  r = await grants.check({ ...x.o, seen })
  ok(x.log.join('|') === 'reset Accessibility dev.bridge-ai.app|reset PostEvent dev.bridge-ai.app|reset ListenEvent dev.bridge-ai.app' && !r.said.some((y) => ['moved', 'again'].includes(y.kind)), 'posting keys and Input Monitoring that couldn\'t be read (own-access killed or not as built): taken as maybe on, and taken off, quietly', x.log)
  x = mk({ own: { screen: false, accessibility: false, post: false, listen: false }, helper: { screen: true, accessibility: true }, kept: { screen: 1, accessibility: 1, listen: 1 } })
  r = await grants.check({ ...x.o, seen })
  ok(!x.log.length && !r.said.length, 'all known to be off: nothing to take off, nothing said', x.log)
  // (Each of these a run of its own: its first look.)
  x = mk({ own: { screen: true }, helper: { screen: true }, kept: { screen: 1 } })
  r = await grants.check({ ...x.o, seen: grants.newSeen() })
  ok(x.log.join() === 'reset ScreenCapture dev.bridge-ai.app' && r.said[0]?.kind === 'again' && /Bridge AI Screen already handles Screen Recording/.test(r.said[0].title) && /Bridge AI cleared it/.test(r.said[0].body), 'Screen Recording turned on for Bridge AI again: taken off again, said calmly', r)
  x = mk({ own: { post: true, listen: true }, helper: { accessibility: true }, kept: { accessibility: 1, listen: 1 } })
  r = await grants.check({ ...x.o, seen: grants.newSeen() })
  ok(x.log.join('|') === 'reset Accessibility dev.bridge-ai.app|reset PostEvent dev.bridge-ai.app|reset ListenEvent dev.bridge-ai.app' && r.said.some((y) => y.kind === 'again'), 'all four looked at: posting keys and listening to them back on Bridge AI are taken off too', x.log)
  // Still on after a reset: a profile's only on a Mac a management service enrolled; elsewhere macOS
  // shows the reset only once Bridge AI starts again (the 3.25.0-rc.2 log said "a profile" on a Mac
  // with none), so it's taken off once a run, said in the log, and not taken off again in a loop.
  const seenL = grants.newSeen()
  x = mk({ own: { screen: true }, after: { screen: true }, helper: { screen: true }, kept: { screen: 1 } })
  r = await grants.check({ ...x.o, seen: seenL })
  const rl2 = await grants.check({ ...x.o, seen: seenL })
  ok(x.log.join('|') === 'reset ScreenCapture dev.bridge-ai.app|reset ScreenCapture dev.bridge-ai.app' && r.later.join() === 'screen' && !r.managed.length && r.said.some((y) => y.kind === 'later' && !y.title && /once Bridge AI starts again/.test(y.log)) && !r.said.some((y) => y.kind === 'managed') && !rl2.said.length && rl2.reset.join() === 'ScreenCapture', 'still on after a reset on a Mac no management service enrolled: macOS takes it off once Bridge AI starts again; said once, in the log (no notification), never called a profile\'s; and still taken off at the next look', { r, rl2, log: x.log })
  // A second grant to Bridge AI later in the run (macOS's question answered for something an agent
  // ran): taken off again at the next look, though the app's own cached reading stayed on after the
  // first reset; said by own-access's own reading (a new process), never twice for one grant.
  {
    const seenG = grants.newSeen()
    const log = []
    let o = { screen: true, fresh: { screen: true } }
    const after = { screen: true, fresh: { screen: false } }
    const look = () => grants.check({ id: 'dev.bridge-ai.app', own: async (q) => (q?.full ? after : o), helper: async () => ({ screen: true }), probe: async () => ({ screen: true }), tccutil: async (a) => { log.push(a.join(' ')); return true }, handed: () => ({ screen: 1 }), hand: () => {}, seen: seenG })
    const g1 = await look()
    o = { screen: true } // (a look between own-access's: the app's own cached reading, still on)
    const g2 = await look()
    o = { screen: true, fresh: { screen: true } } // turned on for Bridge AI again
    const g3 = await look()
    o = { screen: true, fresh: { screen: false } }
    const g4 = await look()
    ok(log.length === 4 && log.every((l) => l === 'reset ScreenCapture dev.bridge-ai.app') && g1.said.some((y) => y.kind === 'again') && !g2.said.length && g3.said.some((y) => y.kind === 'again' && /Bridge AI Screen already handles Screen Recording/.test(y.title)) && !g4.said.length, 'after a first reset in a run, a second grant to Bridge AI is taken off again at the next look (every look while anything reads it on), and said once for each grant', { log, said: [g1, g2, g3, g4].map((r) => r.said.map((y) => y.kind)) })
    // own-access that reads on all run too: taken off at every look, said once, never in a loop.
    const seenH = grants.newSeen()
    const log2 = []
    const stuck = { screen: true, fresh: { screen: true } }
    const look2 = () => grants.check({ id: 'dev.bridge-ai.app', own: async () => stuck, helper: async () => ({ screen: true }), probe: async () => ({ screen: true }), tccutil: async (a) => { log2.push(a.join(' ')); return true }, handed: () => ({ screen: 1 }), hand: () => {}, seen: seenH })
    const h1 = await look2()
    const h2 = await look2()
    const h3 = await look2()
    ok(log2.length === 3 && h1.said.length === 2 && h1.said.some((y) => y.kind === 'later') && !h2.said.length && !h3.said.length, 'every reading still on after a reset: taken off at every look, said once (taken off again, and macOS takes it off once Bridge AI starts again), never in a loop', { log2, said: [h1, h2, h3].map((r) => r.said.map((y) => y.kind)) })
  }
  // Bridge AI Screen losing one it held more than once within an hour while it's on for Bridge AI
  // (something on this Mac resetting it: SECURITY.md): said plainly as that, once, not as "instead".
  {
    const seenT = grants.newSeen()
    let hs = { screen: true }
    let ownT = { screen: false, fresh: { screen: false } }
    let t = 1_000_000_000
    const look = () => grants.check({ id: 'dev.bridge-ai.app', own: async () => ownT, helper: async () => hs, probe: async () => hs, tccutil: async () => true, handed: () => ({ screen: 1 }), hand: () => {}, seen: seenT, now: () => t })
    await look()
    hs = { screen: false }
    t += 60_000
    const l2 = await look()
    hs = { screen: true }
    t += 60_000
    await look()
    hs = { screen: false }
    ownT = { screen: true, fresh: { screen: true } }
    t += 60_000
    const l4 = await look()
    const l5 = await look()
    ok(l2.lost.join() === 'screen' && !l2.taken.length && l4.instead.join() === 'screen' && l4.taken.join() === 'screen' && l4.said.some((y) => y.kind === 'taken' && y.title === 'Screen Recording keeps turning off for Bridge AI Screen' && /Check what's resetting permissions on this Mac/.test(y.body)) && l5.taken.join() === 'screen' && !l5.said.some((y) => y.kind === 'taken'), 'Bridge AI Screen losing Screen Recording twice within an hour, with it on for Bridge AI: said plainly as repeatedly turning off, once', { l2, l4 })
    const seenU = grants.newSeen()
    hs = { screen: true }
    ownT = { screen: false, fresh: { screen: false } }
    const lookU = () => grants.check({ id: 'dev.bridge-ai.app', own: async () => ownT, helper: async () => hs, probe: async () => hs, tccutil: async () => true, handed: () => ({ screen: 1 }), hand: () => {}, seen: seenU, now: () => t })
    await lookU()
    hs = { screen: false }
    ownT = { screen: true, fresh: { screen: true } }
    t += 2 * 60 * 60_000
    const u2 = await lookU()
    ok(u2.instead.join() === 'screen' && !u2.taken.length, 'lost once: turn on Bridge AI Screen instead, as usual', u2)
  }
  // M2 (poc4): a program resetting Bridge AI Screen's own Screen Recording while it runs: its running
  // answer stays yes (a running app keeps its first one), a probe says no. Counted as losses (five
  // minutes apart at least), so "keeps turning off" is said; Bridge AI Screen is started again (less).
  {
    const seenM = grants.newSeen()
    let t = 2_000_000_000
    const resets = []
    const kinds = []
    let taken = 0
    let less = 0
    for (let i = 0; i < 6; i++) {
      t += 5 * 60_000
      const rr = await grants.check({ id: 'dev.bridge-ai.app', own: async () => ({ screen: true, fresh: { screen: true } }), helper: async () => ({ screen: true }), probe: async () => ({ screen: false }), tccutil: async (a) => { resets.push(a.join(' ')); return true }, handed: () => ({ screen: 1 }), seen: seenM, now: () => t })
      taken += rr.taken.length
      less += rr.less.length
      kinds.push(...rr.said.map((y) => y.kind))
    }
    ok(!resets.length && taken >= 5 && less === 6 && kinds.filter((k) => k === 'taken').length === 1 && kinds.includes('instead'), 'its running answer yes and a probe\'s no, again and again (poc4): counted as losses, so "keeps turning off for Bridge AI Screen" is said (once), and Bridge AI Screen is started again each time (less)', { resets, taken, less, kinds })
  }
  x = mk({ own: { accessibility: true, post: true }, after: { accessibility: true, post: true }, helper: { accessibility: true }, kept: { accessibility: 1 } })
  r = await grants.check({ ...x.o, managed: () => true, seen })
  const r3 = await grants.check({ ...x.o, managed: () => true, seen })
  ok(r.managed.join() === 'accessibility' && r.said.some((y) => y.kind === 'managed' && /profile/.test(y.title) && /dev\.bridge-ai\.app\.screen/.test(y.body)) && r3.managed.join() === 'accessibility' && !r3.said.length, 'Accessibility still on after a reset on a Mac a management service enrolled (a profile can allow it): said once, as a profile\'s, with what to ask for instead; not again', { r, r3 })
  // Screen Recording and Input Monitoring a profile can only deny or leave to the person (PPPC's
  // ScreenCapture, ListenEvent): still on after a reset is macOS applying it once Bridge AI starts
  // again, even on an enrolled Mac (the 5 Dec log called Screen Recording a profile's on a Mac that
  // isn't enrolled, from a version that didn't ask).
  {
    const seenE = grants.newSeen()
    const e = mk({ own: { screen: true, listen: true }, after: { screen: true, listen: true }, helper: { screen: true, listen: true }, kept: { screen: 1, listen: 1 } })
    const re = await grants.check({ ...e.o, managed: () => true, seen: seenE })
    ok(!re.managed.length && re.later.join() === 'screen,listen' && !re.said.some((y) => y.kind === 'managed') && re.said.some((y) => y.kind === 'later' && /once Bridge AI starts again/.test(y.log)), 'Screen Recording and Input Monitoring still on after a reset, on an enrolled Mac too: never called a profile\'s (a profile can\'t turn them on); macOS takes them off once Bridge AI starts again', re)
    ok(grants.enrolled('Enrolled via DEP: No\nMDM enrollment: No\n') === false && grants.enrolled('Enrolled via DEP: Yes\nMDM enrollment: Yes (User Approved)\n') === true && grants.enrolled('MDM enrollment: Yes\n') === true && grants.enrolled('') === false && grants.enrolled('Not MDM enrollment: Yes') === false, 'enrolled: profiles status\'s "MDM enrollment: Yes" only (this Mac says No)')
  }
  x = mk({ own: { screen: false }, helper: { screen: false }, kept: { screen: 1 } })
  r = await grants.check({ ...x.o, seen })
  const r4 = await grants.check({ ...x.o, seen })
  ok(r.lost.join() === 'screen' && !x.log.length && r.said.some((y) => y.kind === 'lost' && /Turn Screen Recording back on for Bridge AI Screen/.test(y.title) && /capture slides and speaker names/.test(y.body) && /off for Bridge AI itself \(dev\.bridge-ai\.app\) too/.test(y.log)) && !r.pending.length && !r4.said.length, 'handed, and Bridge AI Screen no longer has it (turned off for it), with it off for Bridge AI too: said once warmly, and the log says it\'s off for both', r)
  // L3: Bridge AI's own that can't be read, with Bridge AI Screen lacking it: taken off (it counts as
  // on), and never said as left off or untouched.
  x = mk({ own: { screen: false, accessibility: false, post: null, listen: false }, helper: { screen: true }, kept: { accessibility: 1 } })
  r = await grants.check({ ...x.o, seen: grants.newSeen() })
  const lostSaid = r.said.find((y) => y.kind === 'lost')
  ok(x.log.join('|') === 'reset Accessibility dev.bridge-ai.app|reset PostEvent dev.bridge-ai.app' && r.lost.join() === 'accessibility' && /couldn't be read as off, so it was taken off Bridge AI itself/.test(lostSaid?.log || '') && !/Nothing was taken off|stays off/.test(lostSaid?.log || ''), 'Bridge AI Screen lacking one Bridge AI\'s own can\'t be read for: taken off (counted as on), and the log says so, never "nothing taken off"', { log: x.log, said: lostSaid })
  x = mk({ own: { screen: true }, helper: null })
  r = await grants.check({ ...x.o, seen })
  ok(!x.log.length && r.pending.join() === 'screen' && r.helperDown, 'not handed yet and Bridge AI Screen can\'t be reached: still the owner\'s choice to keep it (said as waiting, and the app says what\'s stopping Bridge AI Screen)', r)
  x = mk({ own: { screen: true, accessibility: true, listen: true }, helper: null, kept: 'all' })
  r = await grants.check({ ...x.o, seen: grants.newSeen() })
  ok(x.log.length === 4 && r.handed.length === 3 && r.down.length === 3, 'the app\'s sealed state damaged or made up (all) because Bridge AI Screen was out of reach, and it still doesn\'t answer: every one taken off', x.log)
  x = mk({ own: { screen: true, accessibility: true, listen: true }, helper: { screen: true, accessibility: true, listen: true }, kept: 'all' })
  r = await grants.check({ ...x.o, seen: grants.newSeen() })
  ok(x.log.length === 4 && r.handed.length === 3, '...and with Bridge AI Screen holding them, every one taken off', x.log)
  // Handed, and turned on for Bridge AI again while Bridge AI Screen lacks it: left on (never taken
  // away while Bridge AI Screen answers without it), and said plainly: turn on Bridge AI Screen instead.
  const seenI = grants.newSeen()
  x = mk({ own: { screen: true }, helper: { screen: false }, kept: { screen: 1 } })
  r = await grants.check({ ...x.o, seen: seenI })
  const ri2 = await grants.check({ ...x.o, seen: seenI })
  ok(!x.log.length && r.instead.join() === 'screen' && !r.lost.length && r.said.some((y) => y.kind === 'instead' && y.title === 'Turn on Bridge AI Screen instead' && /Screen Recording is on for Bridge AI, so its features use that for now, and agents you run could use it too\. Allow Bridge AI Screen to move it over\./.test(y.body)) && !ri2.said.length && ri2.instead.join() === 'screen', 'handed, then turned on for Bridge AI while Bridge AI Screen answers without it: left on, and said once calmly (its features use it for now, agents could too; Allow Bridge AI Screen to move it over)', { r, log: x.log })
  x = mk({ own: { screen: true }, helper: { screen: true }, kept: { screen: 1 } })
  r = await grants.check({ ...x.o, seen: seenI })
  ok(x.log.join() === 'reset ScreenCapture dev.bridge-ai.app' && !r.instead.length, '...and once Bridge AI Screen has it, Bridge AI\'s goes', x.log)
  // The owner's Quit & Reopen (16 Dec): Screen Recording turned on for Bridge AI, which opens again;
  // its first look comes as Bridge AI Screen starts (no answer yet: waited for), then Bridge AI Screen
  // answers without it. Nothing is taken off at either; it's said once as on for Bridge AI instead.
  {
    const seenQ = grants.newSeen()
    const q1 = mk({ own: { screen: true }, helper: null, kept: { screen: 1 } })
    const a1 = await grants.check({ ...q1.o, grace: true, seen: seenQ })
    const q2 = mk({ own: { screen: true }, helper: { screen: false }, kept: { screen: 1 } })
    const a2 = await grants.check({ ...q2.o, seen: seenQ })
    const a3 = await grants.check({ ...q2.o, seen: seenQ })
    ok(!q1.log.length && !q2.log.length && a1.helperDown && a1.waiting.join() === 'screen' && !a1.said.length && a2.instead.join() === 'screen' && a2.said.filter((y) => y.kind === 'instead').length === 1 && !a3.said.length && !q1.probes.length && !q2.probes.length, 'Quit & Reopen with Screen Recording turned on for Bridge AI: nothing taken off as Bridge AI Screen starts (waited for), nor once it answers without it; said once (on for Bridge AI instead), and no probe spent', { a1, a2, log: [...q1.log, ...q2.log] })
    const a4 = await grants.check({ ...q1.o, grace: true, seen: seenQ })
    const a5 = await grants.check({ ...q2.o, seen: seenQ })
    ok(!a4.said.length && !a5.said.length && a5.instead.join() === 'screen', 'a look as it starts again where Bridge AI Screen doesn\'t answer forgets nothing: instead isn\'t said again', { a4, a5 })
  }
  // Holding it in its running process's first answer only (a checked new process of it says no:
  // taken away since it started): on for Bridge AI, said as instead, and started again (less).
  x = mk({ own: { screen: true }, helper: { screen: true }, probe: { screen: false }, kept: { screen: 1 } })
  r = await grants.check({ ...x.o, seen: grants.newSeen() })
  ok(!x.log.length && r.instead.join() === 'screen' && r.less.join() === 'screen' && x.probes.join() === 'before', 'Bridge AI Screen holding it only in its running process\'s first answer (a checked new process says no): left on for Bridge AI, said as instead, and Bridge AI Screen started again', { r, probes: x.probes })
  // H2 (poc2): a reset that seems to take it off Bridge AI Screen too is never decided by the app.
  // The owner's log: Screen Recording turned on for Bridge AI, Quit & Reopen, Bridge AI Screen held
  // it (its running process and a probe), Bridge AI's own was reset, and Bridge AI Screen no longer
  // had it. Once: a suspect (sealed, in the log), resets go on. Twice, a minute apart at least: the
  // card asks the person; still nothing changes until they choose. Only their choice (tied) stops it.
  {
    const sus = {}
    let t = 3_000_000_000
    const c1 = mk({ own: { screen: true, fresh: { screen: true } }, after: { screen: true }, helper: { screen: true }, probeAfter: { screen: false }, kept: { screen: 1 }, suspects: sus })
    const t1 = await grants.check({ ...c1.o, seen: grants.newSeen(), now: () => t })
    ok(c1.log.join() === 'reset ScreenCapture dev.bridge-ai.app' && t1.suspected.join() === 'screen' && c1.suspects.screen?.length === 1 && !t1.ask.length && !t1.tied.length && t1.said.some((y) => y.kind === 'suspect' && !y.title && /a program resetting Bridge AI Screen's at that moment looks the same/.test(y.log) && /seen again, you'll be asked/.test(y.log)) && !t1.said.some((y) => ['moved', 'again', 'tied'].includes(y.kind)), 'a reset after which a checked probe no longer has it on Bridge AI Screen: a suspect, kept and logged plainly as a possibility; nothing decided, nothing asked yet', t1)
    t += 20_000
    const c1b = mk({ own: { screen: true, fresh: { screen: true } }, after: { screen: true }, helper: { screen: true }, probeAfter: { screen: false }, kept: { screen: 1 }, suspects: sus })
    const t1b = await grants.check({ ...c1b.o, seen: grants.newSeen(), now: () => t })
    ok(sus.screen.length === 1 && !t1b.ask.length, 'a second within a minute isn\'t counted (one race isn\'t two)', sus)
    t += 3 * 60_000
    const c2 = mk({ own: { screen: true, fresh: { screen: true } }, after: { screen: true }, helper: { screen: true }, probeAfter: { screen: false }, kept: { screen: 1 }, suspects: sus })
    const seenC2 = grants.newSeen()
    const t2 = await grants.check({ ...c2.o, seen: seenC2, now: () => t })
    const t2b = await grants.check({ ...c2.o, seen: seenC2, now: () => t + 15_000 })
    ok(c2.log[0] === 'reset ScreenCapture dev.bridge-ai.app' && sus.screen.length === 2 && t2.ask.join() === 'screen' && t2.said.some((y) => y.kind === 'ask' && y.title === 'Keep Screen Recording on Bridge AI?' && /Choose in Settings › Permissions/.test(y.body) && /another program on this Mac reset Bridge AI Screen's at that moment/.test(y.body)) && !t2b.said.some((y) => y.kind === 'ask') && t2b.ask.join() === 'screen', 'seen twice: the card asks the person (once a run), and until they choose, Bridge AI\'s own is still taken off', { t2, log: c2.log })
    // Only the person's choice, kept sealed (main.js bridge:screen-tied), stops it.
    const c3 = mk({ own: { screen: true }, helper: { screen: true }, kept: { screen: 1 }, tied: { screen: 1 }, suspects: {} })
    const seenC3 = grants.newSeen()
    const t3 = await grants.check({ ...c3.o, seen: seenC3 })
    const t3b = await grants.check({ ...c3.o, seen: seenC3 })
    ok(!c3.log.length && t3.tied.join() === 'screen' && !t3.ask.length && t3.said.some((y) => y.kind === 'tied' && /as you chose in Settings › Permissions/.test(y.log)) && !t3b.said.length, 'kept on Bridge AI as the person chose: never taken off, said once a run in the log', t3)
    const c4 = mk({ own: { screen: false, accessibility: true, post: true, listen: false }, helper: { screen: true, accessibility: true }, kept: { screen: 1, accessibility: 1 }, tied: { screen: 1 } })
    await grants.check({ ...c4.o, seen: grants.newSeen() })
    ok(c4.log.join('|') === 'reset Accessibility dev.bridge-ai.app|reset PostEvent dev.bridge-ai.app', '...only that one: the others are still taken off', c4.log)
    // poc2: own-access killed (posting keys and listening unknown) and Bridge AI Screen's reset raced
    // so the probe after says no: resets go on (fail closed), and no suspect, since Bridge AI's own
    // wasn't known to be on; and nothing in owngrants can seal a choice.
    const p2 = mk({ own: { screen: false, accessibility: false, post: null, listen: null }, after: { screen: false, accessibility: false, post: null, listen: null }, helper: { screen: true, accessibility: true, listen: true, post: true }, probe: { screen: true, accessibility: true, listen: true, post: true }, probeAfter: { screen: true, accessibility: false, listen: false, post: false }, kept: { screen: 1, accessibility: 1, listen: 1 }, suspects: {} })
    const pr1 = await grants.check({ ...p2.o, seen: grants.newSeen() })
    const p2b = mk({ own: { screen: false, accessibility: true, post: true, listen: true, fresh: { screen: false, accessibility: true, post: true, listen: true } }, helper: { screen: true, accessibility: true, listen: true, post: true }, kept: { screen: 1, accessibility: 1, listen: 1 }, tied: p2.tied })
    await grants.check({ ...p2b.o, seen: grants.newSeen() })
    ok(p2.log.join('|') === 'reset Accessibility dev.bridge-ai.app|reset PostEvent dev.bridge-ai.app|reset ListenEvent dev.bridge-ai.app' && !pr1.suspected.length && !Object.keys(p2.suspects).length && !Object.keys(p2.tied).length && p2b.log.join('|') === 'reset Accessibility dev.bridge-ai.app|reset PostEvent dev.bridge-ai.app|reset ListenEvent dev.bridge-ai.app' && !/\btie\b|tied\(\)\s*=|set\('tied'/.test(fs.readFileSync(path.join(ROOT, 'desktop', 'owngrants.js'), 'utf8')), 'a forced "probe after says no" (poc2: own-access killed, Bridge AI Screen\'s reset raced): no suspect without Bridge AI\'s own known on, nothing sealed, and the next look with Bridge AI turned on still takes it off', { pr1: pr1.suspected, log: p2.log, b: p2b.log })
  }
  // Second review, M1 (poc2): a program resetting Bridge AI Screen's Screen Recording right after each
  // of the app's resets, while own-access (a new process) reads Bridge AI's own as OFF (only the app's
  // cached in-process reading says on). No suspect, so the Keep question never comes; each loss counts,
  // so "keeps turning off for Bridge AI Screen" is said.
  {
    let t = 4_000_000_000
    const store = { suspects: {} }
    const seenP = grants.newSeen()
    let lacking = false
    const look = () => grants.check({ id: 'dev.bridge-ai.app', own: async () => ({ screen: true, accessibility: false, post: false, listen: false, fresh: { screen: false, accessibility: false, post: false, listen: false } }), helper: async () => ({ screen: true }), probe: async ({ again } = {}) => (again || lacking ? { screen: false } : { screen: true }), tccutil: async () => true, handed: () => ({ screen: 1 }), suspects: () => store.suspects, suspect: (g, at) => { store.suspects = { ...store.suspects, [g]: [...(store.suspects[g] || []), at] } }, seen: seenP, now: () => t })
    const p1 = await look()
    lacking = true
    for (let i = 0; i < 3; i++) { t += 15_000; await look() }
    lacking = false
    t += 16_000
    const p2 = await look()
    ok(!p1.suspected.length && !p2.suspected.length && !Object.keys(store.suspects).length && !p2.ask.length && !p2.said.some((y) => y.kind === 'ask') && p2.taken.join() === 'screen' && p2.said.some((y) => y.kind === 'taken' && /Check what's resetting permissions on this Mac/.test(y.body)), 'own-access reading Bridge AI\'s own off in those looks (poc2): no suspect and no Keep question; Bridge AI Screen losing it right after each reset counts, so "keeps turning off" is said', { p1: p1.suspected, p2: { suspected: p2.suspected, ask: p2.ask, taken: p2.taken }, store })
  }
  // L6: stale (macOS gives it to Bridge AI Screen, which can't use it yet) keeps Bridge AI's own only
  // while it's known on; not known on, it's taken off.
  x = mk({ own: { screen: false, accessibility: null, post: null, listen: false }, helper: { screen: true, accessibility: false, stale: ['accessibility'] }, kept: { screen: 1, accessibility: 1 } })
  r = await grants.check({ ...x.o, seen: grants.newSeen() })
  ok(r.stale.join() === 'accessibility' && x.log.includes('reset Accessibility dev.bridge-ai.app') && x.log.includes('reset PostEvent dev.bridge-ai.app'), 'stale with Bridge AI\'s own not known on: taken off all the same (fail closed)', { log: x.log, r })
  // Second review, M2 and L1 (poc3): Keep It on Bridge AI needs the person, and what's chosen is
  // saved in both copies of the app's state before it's said done.
  {
    const appstate = require(path.join(ROOT, 'desktop', 'appstate.js'))
    const dirS = fs.mkdtempSync(path.join(DIR, 'tied-'))
    const fileS = path.join(dirS, 'app-state')
    const safe = { isEncryptionAvailable: () => true, encryptString: (x) => Buffer.from('S:' + Buffer.from(x).toString('base64')), decryptString: (b) => { const t = b.toString(); if (!t.startsWith('S:')) throw new Error('bad'); return Buffer.from(t.slice(2), 'base64').toString() } }
    let keptV = null
    let keeperDown = false
    const keeper = { kept: async () => (keeperDown ? null : { v: keptV }), keep: async (v) => { if (keeperDown) return false; keptV = v; return true } }
    const opts = { profile: '/data', userData: '/ud', retryMs: 50 }
    const st = appstate.stateAt(fileS, safe, opts)
    await st.confirm(keeper)
    st.set('handed', { screen: 1 })
    const yes = { proven: () => true, accessibility: async () => false, someoneHere: async () => ({ ok: true }), authenticate: async () => ({ ok: true }) }
    const authAsked = []
    const auth = (ok) => async (reason) => { authAsked.push(reason); return ok ? { ok: true } : { ok: false, why: 'Touch ID or your password wasn\'t given, so nothing changed.' } }
    st.set('suspects', { screen: [1, 2] })
    const refused = {
      notAsked: await grants.choose({ kind: 'screen', choice: 'keep', state: st, ask: [], ...yes }),
      notProven: await grants.choose({ kind: 'screen', choice: 'keep', state: st, ask: ['screen'], ...yes, proven: () => false }),
      axOn: await grants.choose({ kind: 'screen', choice: 'keep', state: st, ask: ['screen'], ...yes, accessibility: async () => true }),
      axUnknown: await grants.choose({ kind: 'screen', choice: 'keep', state: st, ask: ['screen'], ...yes, accessibility: async () => null }),
      agent: await grants.choose({ kind: 'screen', choice: 'keep', state: st, ask: ['screen'], ...yes, someoneHere: async () => ({ ok: false, why: 'An agent is using this screen.' }) }),
      noAuth: await grants.choose({ kind: 'screen', choice: 'keep', state: st, ask: ['screen'], ...yes, authenticate: auth(false) }),
    }
    ok(Object.values(refused).every((x) => x.ok === false && typeof x.why === 'string') && /Accessibility is on for Bridge AI itself/.test(refused.axOn.why) && /couldn't read whether Accessibility/.test(refused.axUnknown.why) && /agent/.test(refused.agent.why) && /Touch ID or your password/.test(refused.noAuth.why) && authAsked.length === 1 && !st.get('tied'), 'Keep It on Bridge AI: refused unless asked for, the server proven, Bridge AI\'s own Accessibility known off, no agent holding the screen, and Touch ID or the password given (asked last, once); nothing saved', refused)
    const kept1 = await grants.choose({ kind: 'screen', choice: 'keep', state: st, ask: ['screen'], ...yes, authenticate: auth(true) })
    ok(kept1.ok && st.get('tied')?.screen && JSON.parse(keptV).tied?.screen && !st.get('suspects')?.screen && /keep Screen Recording on for Bridge AI itself/.test(authAsked.at(-1)), 'with all of that and Touch ID or the password: kept, in both copies, suspects forgotten', { kept1, tied: st.get('tied') })
    // poc3: Clear while Bridge AI Screen can't save its copy is never said done.
    const copy = fs.readFileSync(fileS)
    keeperDown = true
    const clearDown = await grants.choose({ kind: 'screen', choice: 'clear', state: st, ask: [] })
    keeperDown = false
    const clearUp = await grants.choose({ kind: 'screen', choice: 'clear', state: st, ask: [] })
    ok(clearDown.ok === false && /may come back/.test(clearDown.why) && clearUp.ok === true && !JSON.parse(keptV).tied?.screen, 'Clear Bridge AI\'s Entry Again: not said done until both copies have it (Bridge AI Screen\'s copy out of reach: said, try again); then in both', { clearDown, clearUp })
    // ... and a put-back older copy of the file bringing it back is taken as damage; before the state
    // is checked, the app doesn't read tied at all (main.js sealedObj).
    fs.writeFileSync(fileS, copy)
    const st2 = appstate.stateAt(fileS, safe, opts)
    const before = { trusted: st2.trusted }
    const r2 = await st2.confirm(keeper)
    ok(before.trusted === false && r2 === 'damaged' && st2.damaged && /older copy of it was put back/.test(st2.why || ''), 'an older copy put back, bringing back what Clear took out (poc3): taken as damage, and why (for the log)', { before, r2, why: st2.why })
    // Kept in one copy only (Bridge AI Screen's never saved it): not kept.
    const dir3 = fs.mkdtempSync(path.join(DIR, 'tied-'))
    let k3 = null
    const keeper3 = { kept: async () => ({ v: k3 }), keep: async (v) => { k3 = v; return true } }
    const st3 = appstate.stateAt(path.join(dir3, 'app-state'), safe, opts)
    await st3.confirm(keeper3)
    const k3Before = k3
    st3.set('tied', { screen: 5 })
    await sleep(20)
    k3 = k3Before
    const st3b = appstate.stateAt(path.join(dir3, 'app-state'), safe, opts)
    const r3 = await st3b.confirm(keeper3)
    ok(r3 === 'ok' && !st3b.get('tied')?.screen, 'kept on Bridge AI only where both copies have it', { r3, tied: st3b.get('tied') })
    // Re-check, N1 (poc4): a Keep Bridge AI Screen's copy didn't take is taken back, so "not kept" is so
    // (and the next look takes Bridge AI's own off).
    {
      const dir4 = fs.mkdtempSync(path.join(DIR, 'tied-'))
      let k4 = null
      let fails = false
      const keeper4 = { kept: async () => ({ v: k4 }), keep: async (v) => { if (fails) return false; k4 = v; return true } }
      const st4 = appstate.stateAt(path.join(dir4, 'app-state'), safe, { ...opts, retryMs: 60_000 })
      await st4.confirm(keeper4)
      st4.set('handed', { screen: 1 })
      fails = true
      const r4 = await grants.choose({ kind: 'screen', choice: 'keep', state: st4, ask: ['screen'], ...yes })
      const log4 = []
      const look4 = await grants.check({ id: 'dev.bridge-ai.app', own: async () => ({ screen: true, fresh: { screen: true } }), helper: async () => ({ screen: true }), probe: async () => ({ screen: true }), tccutil: async (a) => { log4.push(a.join(' ')); return true }, handed: () => st4.get('handed'), tied: () => st4.get('tied') || {} })
      ok(r4.ok === false && /isn't kept/.test(r4.why) && !st4.get('tied')?.screen && !look4.tied.length && log4.includes('reset ScreenCapture dev.bridge-ai.app'), 'a Keep Bridge AI Screen\'s copy didn\'t take (poc4): taken back at once, so it isn\'t kept this run either, and Bridge AI\'s own is taken off', { r4, tied: st4.get('tied'), log4 })
    }
    // Re-check, N2 and one Touch ID for several: a Touch ID or password not given puts Keep off for
    // 30 seconds (said); Keep for two at once asks once.
    {
      const dir5 = fs.mkdtempSync(path.join(DIR, 'tied-'))
      let k5 = null
      const keeper5 = { kept: async () => ({ v: k5 }), keep: async (v) => { k5 = v; return true } }
      const st5 = appstate.stateAt(path.join(dir5, 'app-state'), safe, opts)
      await st5.confirm(keeper5)
      let t5 = 5_000_000_000
      const cooldown = { until: 0 }
      const asked5 = []
      const no = async (reason) => { asked5.push(reason); return { ok: false, why: 'Touch ID or your password wasn\'t given, so nothing changed.' } }
      const yes5 = async (reason) => { asked5.push(reason); return { ok: true } }
      const base = { state: st5, ask: ['screen', 'listen'], proven: () => true, accessibility: async () => false, someoneHere: async () => ({ ok: true }), cooldown, now: () => t5 }
      const c1 = await grants.choose({ ...base, kind: ['screen', 'listen'], choice: 'keep', authenticate: no })
      t5 += 5000
      const c2 = await grants.choose({ ...base, kind: ['screen', 'listen'], choice: 'keep', authenticate: yes5 })
      t5 += 26_000
      const c3 = await grants.choose({ ...base, kind: ['screen', 'listen'], choice: 'keep', authenticate: yes5 })
      ok(c1.ok === false && /tried again in 30 seconds/.test(c1.why) && c2.ok === false && /try again in 25 seconds/.test(c2.why) && c3.ok === true && asked5.length === 2 && /keep Screen Recording and Input Monitoring on for Bridge AI itself, where agents you run could use them/.test(asked5[1]) && st5.get('tied')?.screen && st5.get('tied')?.listen, 'Touch ID or the password not given: Keep waits 30 seconds, said with how long; Keep for two at once: one Touch ID for both, both kept', { c1, c2, c3, asked5 })
    }
    // Re-check, L1' (poc3b): a Clear Bridge AI Screen's copy didn't take is tried again for the rest of
    // the run, said meanwhile (behind), until it has it; then a put-back copy is caught as damage.
    {
      const dir6 = fs.mkdtempSync(path.join(DIR, 'tied-'))
      const file6 = path.join(dir6, 'app-state')
      let k6 = null
      let down6 = false
      const keeper6 = { kept: async () => (down6 ? null : { v: k6 }), keep: async (v) => { if (down6) return false; k6 = v; return true } }
      const st6 = appstate.stateAt(file6, safe, { ...opts, retryMs: 40 })
      await st6.confirm(keeper6)
      st6.set('suspects', { screen: [1, 2] })
      await grants.choose({ kind: 'screen', choice: 'keep', state: st6, ask: ['screen'], ...yes })
      const copy6 = fs.readFileSync(file6)
      down6 = true
      const clear6 = await grants.choose({ kind: 'screen', choice: 'clear', state: st6, ask: [] })
      const behindThen = st6.behind
      await sleep(600) // (well past six tries 40 ms apart)
      const stillBehind = st6.behind
      down6 = false
      const caught = !!(await until(() => !st6.behind, 3000, 20))
      const keptNow = JSON.parse(k6)
      fs.writeFileSync(file6, copy6)
      const st6b = appstate.stateAt(file6, safe, opts)
      const r6 = await st6b.confirm(keeper6)
      ok(clear6.ok === false && /may come back/.test(clear6.why) && behindThen && stillBehind && caught && !keptNow.tied?.screen && r6 === 'damaged', 'a Clear Bridge AI Screen\'s copy didn\'t take (poc3b): said as not saved yet for as long as it isn\'t, tried again for the rest of the run until it is, and then a put-back copy is damage', { clear6, behindThen, stillBehind, caught, r6 })
    }
    // Re-check: a Clear that reached only the file is just that (no false "put back"), and two checks
    // asked at once are one.
    {
      const dir7 = fs.mkdtempSync(path.join(DIR, 'tied-'))
      const file7 = path.join(dir7, 'app-state')
      let k7 = null
      let down7 = false
      const keeper7 = { kept: async () => { await sleep(30); return down7 ? null : { v: k7 } }, keep: async (v) => { if (down7) return false; k7 = v; return true } }
      const st7 = appstate.stateAt(file7, safe, { ...opts, retryMs: 60_000 })
      await st7.confirm(keeper7)
      await grants.choose({ kind: 'screen', choice: 'keep', state: st7, ask: ['screen'], ...yes })
      down7 = true
      await grants.choose({ kind: 'screen', choice: 'clear', state: st7, ask: [] })
      down7 = false
      const st7b = appstate.stateAt(file7, safe, opts)
      const [a7, b7] = await Promise.all([st7b.confirm(keeper7), st7b.confirm(keeper7)])
      await sleep(50)
      ok(a7 === 'ok' && b7 === 'ok' && !st7b.damaged && !st7b.get('tied')?.screen && !JSON.parse(k7).tied?.screen, 'a Clear that reached only the file: cleared in both at the next check, never taken for a put-back copy; two checks at once are one', { a7, b7, damaged: st7b.damaged, why: st7b.why })
    }
  }
  // macOS gives it to Bridge AI Screen, which still can't use it once started again: nothing taken
  // from Bridge AI, not called lost, said in the log once.
  const seenS = grants.newSeen()
  x = mk({ own: { screen: true }, helper: { screen: false, stale: ['screen'] }, kept: { screen: 1 } })
  r = await grants.check({ ...x.o, seen: seenS })
  const rs2 = await grants.check({ ...x.o, seen: seenS })
  ok(!x.log.length && r.stale.join() === 'screen' && !r.lost.length && !r.instead.length && r.said.some((y) => y.kind === 'stale' && !y.title && /Diagnose Bridge AI Screen/.test(y.log)) && !rs2.said.length, 'macOS gives it to Bridge AI Screen, which still can\'t use it: Bridge AI\'s left as it is, not lost, said in the log once', r)
  x = mk({ own: { screen: true }, helper: { screen: false, stale: ['screen'] } })
  r = await grants.check({ ...x.o, seen: grants.newSeen() })
  ok(!r.pending.length && !Object.keys(x.kept).length && !x.log.length, 'not handed yet, and macOS gives it to Bridge AI Screen already: never asked for again (not pending), and not handed until it can use it', r)
  x = mk({ own: { screen: true }, helper: { screen: false } })
  r = await grants.check({ ...x.o, seen: grants.newSeen() })
  ok(r.pending.join() === 'screen' && !Object.keys(x.kept).length && !x.log.length, 'not handed: pending until Bridge AI Screen is seen holding it (Allow on the card hands nothing over by itself)', r)
  x = mk({ own: { screen: false, accessibility: false, post: false, listen: false }, helper: {} })
  r = await grants.check({ ...x.o, seen: grants.newSeen() })
  ok(!r.pending.length && !r.said.length && !x.log.length && !Object.keys(x.kept).length, 'a fresh install (Bridge AI was never allowed any): no card, nothing said; Bridge AI Screen is asked when a feature first needs it', r)
  x = mk({ own: { screen: true }, helper: { screen: true } })
  ok((await grants.check({ ...x.o, id: null, seen })).reset.length === 0 && !x.log.length, 'no bundle id (from source, Electron\'s own app): nothing touched')
  ok(!/readFileSync|writeFileSync/.test(fs.readFileSync(path.join(ROOT, 'desktop', 'owngrants.js'), 'utf8')) && !/own-grants\.json|OWN_SAID/.test(fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')), 'decided from what macOS says now and the app\'s sealed state, never a plain file')
  {
    const mainSrc = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
    const askAt = mainSrc.indexOf("ipc.handle('bridge:screen-handover-ask'")
    const askSrc = mainSrc.slice(askAt, mainSrc.indexOf('\n})', askAt))
    ok(askAt > 0 && !/set\('handed'/.test(askSrc) && /askFor\(guide\.at\)/.test(askSrc) && /bridgeScreen\.watch\(GUIDE_MS\)/.test(mainSrc) && /setInterval\(\(\) => keepOwnGrantsOff\(\{ full: true \}\), 2000\)/.test(askSrc), 'Allow on the card hands nothing over by itself: it asks for Bridge AI Screen (each in turn) and looks every two seconds; the hand-over waits until Bridge AI Screen holds it', askSrc.slice(0, 300))
    const forSrc = mainSrc.slice(mainSrc.indexOf('async function askFor(kind)'), mainSrc.indexOf('// The step on: the first of the ones asked for'))
    ok(/screenAppChecked\(\{ now: true \}\)/.test(forSrc) && (forSrc.match(/bridgeScreen\.probe\(\{ maxAge: 0 \}\)/g) || []).length === 2 && !/bridgeScreen\.status\(/.test(forSrc), 'Allow (M2, M4): only for the Bridge AI Screen checked as built with this app; whether it has it is a new process\'s answer, never the running one\'s (then System Settings opens)', forSrc.slice(0, 400))
    const diagSrc = mainSrc.slice(mainSrc.indexOf('async function diagnoseScreen()'), mainSrc.indexOf("ipc.handle('bridge:screen-diagnose'"))
    ok(diagSrc.length > 100 && /bridgeScreen\.diag\(\)/.test(diagSrc) && /desktopLog\(`Diagnose: \$\{l\}`\)/.test(diagSrc) && !/\.ask\(|tccutil|openExternal/.test(diagSrc) && /responsible pid/.test(diagSrc), 'Diagnose Bridge AI Screen: what it and a new process of it say, written to the app\'s log too; it asks nothing and changes nothing')
    ok(/onStart: \(x\) => \{ if \(BUNDLED\) desktopLog\(`Bridge AI Screen started: pid \$\{x\.pid\}, responsible pid/.test(mainSrc) && /onRestart: \(what\) =>/.test(mainSrc) && /\['stopped', 'crashed'\]\.includes\(why\) && \(appClosing\(\) \|\| guideStop\(\)\)/.test(mainSrc) && /function guideStop\(\) \{ if \(!guide \|\| guide\.stopped === guide\.at\) return false; guide\.stopped = guide\.at; return true \}/.test(mainSrc), 'every start of Bridge AI Screen in the app\'s log; macOS stopping it while you allow one (its Quit & Reopen) isn\'t called trouble once a step, and a second stop is')
    ok(/managed: managedMac,/.test(mainSrc) && /execFile\('\/usr\/bin\/profiles', \['status', '-type', 'enrollment'\]/.test(mainSrc) && /allowScreen: \(\) => \{ bridgeScreen\.watch\(GUIDE_MS\)/.test(mainSrc), 'a profile is said only on a Mac a management service enrolled (profiles status); Remote Screen\'s Allow watches for the switch too')
    // H1: waited for only as the app starts, looked at again; after that, down (owngrants.js).
    ok(/const GRACE_MS = 30_000/.test(mainSrc) && /const grace = Date\.now\(\) - APP_STARTED < GRACE_MS/.test(mainSrc) && /\n      grace,\n/.test(mainSrc) && /if \(r\.waiting\.length && grace && !graceLook\) \{ graceLook = setTimeout\(/.test(mainSrc) && /down: r\.down\.length > 0/.test(mainSrc), 'Bridge AI Screen not answering: waited for in the app\'s first 30 seconds, looked at again every two; after that, down (taken off, said, the card)')
    // H2, M2, L4: only the person's choice seals it: through owngrants.choose (tested above), with the
    // server proven, Bridge AI's own Accessibility read now, the server's someone-here only from the
    // proven server, and Touch ID or the password asked by Bridge AI Screen, never the page's word.
    const tiedAt = mainSrc.indexOf("ipc.handle('bridge:screen-tied'")
    const tiedSrc = mainSrc.slice(tiedAt, mainSrc.indexOf('\n})', tiedAt))
    ok(tiedAt > 0 && /if \(!fromApp\(e\) \|\| !IS_MAC/.test(tiedSrc) && /ownGrants\.choose\(\{/.test(tiedSrc) && /proven: \(\) => !!serverProven\(\)/.test(tiedSrc) && /ownGrants\.GROUPS\.accessibility\.own\(o\)/.test(tiedSrc) && /if \(!serverProven\(\)\) return \{ ok: false/.test(tiedSrc) && /\/api\/remote\/someone-here/.test(tiedSrc) && /authenticate: \(reason\) => bridgeScreen\.auth\(reason\)/.test(tiedSrc) && !/st\.set\('tied'/.test(mainSrc) && !/\btie: /.test(mainSrc), 'Keep It on Bridge AI in the app: only from its own window, through owngrants.choose with the server proven, Accessibility read now, someone-here from the proven server, and Touch ID or the password from Bridge AI Screen; nothing else in the app sets it')
    ok(/const sealedObj = \(k\) => \{ const st = appState\(\); const v = st && !st\.damaged && \(k !== 'tied' \|\| st\.trusted\)/.test(mainSrc), 'what the person kept on Bridge AI is read only once the state is checked with Bridge AI Screen this run (L1)')
    ok(/codesig\.identifierOfAsync\(String\(process\.pid\), \{ timeout: 15000 \}\)/.test(mainSrc) && /bundleIdIs = signed \|\| BUILT_ID/.test(mainSrc) && !/codesig\.identifierOf\(/.test(mainSrc) && !/signed \|\| plist/.test(mainSrc) && /if \(IS_MAC && !\(await bundleIdReady\(\)\)\) return false/.test(mainSrc), 'Bridge AI\'s bundle id from its running code\'s signature, read off the main thread with a time limit; else the id built in, never the Info.plist alone; Bridge AI Screen never trusted before it\'s known (L5\')')
    const idAsync = await require(path.join(ROOT, 'desktop', 'codesig.js')).identifierOfAsync('123', { platform: 'darwin', run: (cmd, args, o, cb) => cb(null, '', 'Executable=/x\nIdentifier=dev.bridge-ai.app\nFormat=app bundle') })
    const idSlow = await require(path.join(ROOT, 'desktop', 'codesig.js')).identifierOfAsync('123', { platform: 'darwin', run: (cmd, args, o, cb) => cb(Object.assign(new Error('timed out'), { killed: true }), '', 'Identifier=dev.bridge-ai.app') })
    ok(idAsync === 'dev.bridge-ai.app' && idSlow === null, 'identifierOfAsync: the signed identifier; one given up on (killed at its time limit) says nothing', { idAsync, idSlow })
    ok(/if \(!stillAsChecked\(tile\)\) \{ desktopLog\('Bridge AI Screen\\'s app changed after its tile was shown, so it wasn\\'t offered to drag/.test(mainSrc) && /function bundleMark\(dir\)/.test(mainSrc) && /isSymbolicLink\(\)/.test(mainSrc), 'the tile\'s drag and Show in Finder: Bridge AI Screen\'s app looked at again as they start (L3), never a symlink')
    const tileAt = mainSrc.indexOf('async function showTile(pane)')
    const tileSrc = mainSrc.slice(tileAt, mainSrc.indexOf('\n}\n', tileAt))
    ok(tileSrc.indexOf('const seenAs = step.screen ? bundleMark(file) : null') > 0 && tileSrc.indexOf('const seenAs') < tileSrc.indexOf('screenAppChecked({ now: true })') && /\(!seenAs \|\|/.test(tileSrc) && /bundleMark\(file\) !== seenAs\)\)/.test(tileSrc) && /const stillAsChecked = \(t\) => !t\.screen \|\| \(!!t\.seenAs && /.test(mainSrc), 'Bridge AI Screen\'s tile: what it is on disk taken before the check and compared after; none to take, refused; and at the drag, none taken is a refusal, never a pass (L3\')')
    ok(/await inTime\(confirmState\(\), left\(\) \|\| 10_000\)/.test(mainSrc) && /helper: \(\) => inTime\(bridgeScreen\.status\(\{ fresh: true \}\), left\(\) \|\| 15_000\)/.test(mainSrc), 'each step of a look that waits on Bridge AI Screen has a deadline, so the start\'s grace can\'t be stretched (L7)')
    const serverSrc = fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8')
    ok(/app\.post\('\/api\/remote\/someone-here', \(req, res\) => \{ try \{ remoteHere\(req\); remoteWindow\(req\); remote\.widen\(\); res\.json\(\{ ok: true \}\) \}/.test(serverSrc), 'someone-here: this computer, its own app window, and not while an agent has its screen with nobody at it (remote.widen)')
    // M3: closing from the app's own knowledge, never a file a program can write.
    ok(/function appClosing\(\) \{ return quitting \|\| systemGoing \}/.test(mainSrc) && !/appClosing[^\n]*updateInProgress|updateInProgress\(\)[^\n]*appClosing/.test(mainSrc), 'a stop of Bridge AI Screen is taken as the app closing only from what the app knows itself (quitting, the computer shutting down), never tried.json (poc3)')
    // Outside the diff: the bundle id tccutil resets, read once as the app starts.
    ok(/if \(bundleIdIs \|\| !BUNDLED \|\| !IS_MAC\) return Promise\.resolve\(bundleIdIs\)/.test(mainSrc) && /bundleIdLooking \|\|= /.test(mainSrc), 'Bridge AI\'s bundle id taken once a run: an Info.plist written after can\'t redirect the resets')
    // M4: the place and the tile only for the Bridge AI Screen checked as built with this app.
    ok(/helperPath: IS_MAC && BUNDLED && screenAppIs\.ok === true \? SCREEN_APP : null/.test(mainSrc) && /!\(await screenAppChecked\(\{ now: true \}\)\) \|\| bundleMark\(file\) !== seenAs\)\) \{ desktopLog\('The Allow access tile for Bridge AI Screen wasn/.test(mainSrc) && !/clipboard/.test(fs.readFileSync(path.join(ROOT, 'src', 'components', 'settings', 'Permissions.jsx'), 'utf8')), 'Bridge AI Screen\'s place shown, and its tile offered to drag, only once its app is checked as built with this app; nothing copied to the clipboard')
  }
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

// ---------- the app's own sealed state (appstate.js), checked with Bridge AI Screen's copy ----------
try {
  const st = require(path.join(ROOT, 'desktop', 'appstate.js'))
  // A stand-in for safeStorage: sealed with a key no other program here has.
  const key = crypto.randomBytes(32)
  const safe = { isEncryptionAvailable: () => true, encryptString: (t) => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key, iv); const b = Buffer.concat([c.update(t, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), b]) }, decryptString: (b) => { const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8') } }
  // Bridge AI Screen's copy (its keychain item, here a string), or out of reach.
  const keeper = (init = null) => { const k = { v: init, reach: true, kept: async () => (k.reach ? { v: k.v } : null), keep: async (v) => { if (!k.reach) return false; k.v = v; return true } }; return k }
  const f = path.join(DIR, 'app-state')
  const o = { profile: '/p', userData: '/ud' }
  const fresh = () => fs.rmSync(f, { force: true })
  fresh()
  let k = keeper()
  const a = st.stateAt(f, safe, o)
  ok(await a.confirm(k) === 'ok' && a.trusted && !a.damaged && typeof k.v === 'string', 'a new install (none kept, in the file or with Bridge AI Screen): a new start, kept in both')
  a.set('handed', { screen: 1 })
  a.set('control', true)
  await sleep(50)
  const b = st.stateAt(f, safe, o)
  ok(b.get('handed')?.screen === 1 && b.get('control') === true && !b.trusted && !fs.readFileSync(f, 'utf8').includes('handed') && JSON.parse(k.v).handed.screen === 1, 'kept from one run to the next, sealed in the file (not readable as it lies) and with Bridge AI Screen; not trusted until checked with it this run')
  ok(await b.confirm(k) === 'ok' && b.trusted, 'checked: the two agree')
  // An older copy of the file put back: Bridge AI Screen's is newer, so it's what counts.
  const older = fs.readFileSync(f)
  b.set('handed', { screen: 1, accessibility: 2 })
  await sleep(50)
  fs.writeFileSync(f, older)
  const c = st.stateAt(f, safe, o)
  ok(await c.confirm(k) === 'ok' && c.get('handed')?.accessibility === 2 && !c.damaged, 'an older copy of the file put back: Bridge AI Screen\'s newer one counts, so nothing handed is forgotten', c.get('handed'))
  // The file taken away, Bridge AI Screen's there: it's what counts.
  fresh()
  const d = st.stateAt(f, safe, o)
  ok(await d.confirm(k) === 'ok' && d.get('handed')?.accessibility === 2, 'the file taken away: Bridge AI Screen\'s copy brings it back')
  // Bridge AI Screen's copy taken away while the file's there: damaged (all handed, control off).
  const k2 = keeper()
  const e = st.stateAt(f, safe, o)
  ok(await e.confirm(k2) === 'damaged' && e.damaged && Object.keys(e.get('handed')).length === 3 && e.get('control') === false, 'on an install that kept one, Bridge AI Screen\'s copy gone: damaged, every one taken as handed and control off', e.get('handed'))
  // One written by another program, or for another data folder or profile: damaged.
  fs.writeFileSync(f, JSON.stringify({ handed: {}, control: true }))
  const g = st.stateAt(f, safe, o)
  ok(g.damaged && g.get('control') === undefined, 'a file another program wrote (not sealed with the app\'s key): damaged')
  fresh()
  const h0 = st.stateAt(f, safe, o)
  await h0.confirm(keeper())
  h0.set('x', 1)
  ok(st.stateAt(f, safe, { profile: '/other', userData: '/ud' }).damaged && st.stateAt(f, safe, { profile: '/p', userData: '/other' }).damaged, 'sealed for another data folder, or another app profile: damaged')
  // Out of reach: not trusted, and main.js takes it as damaged after a while.
  const k3 = keeper()
  k3.reach = false
  const i = st.stateAt(f, safe, o)
  ok(await i.confirm(k3) === 'unknown' && !i.trusted, 'Bridge AI Screen out of reach: not checked (main.js then answers only the safe way, and after two minutes takes it as damaged)')
  i.damage()
  ok(i.damaged && Object.keys(i.get('handed')).length === 3 && i.get('control') === false, 'taken as damaged: every one handed, control off')
  // Put together: handed only grows; control off if either says off unless Bridge AI Screen's is newer.
  ok(JSON.stringify(st.joinHanded({ screen: 5 }, { accessibility: 3, screen: 2 })) === JSON.stringify({ screen: 2, accessibility: 3 }), 'what\'s been handed, put together, only grows')
  const src = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
  ok(/if \(appStateIs \|\| !BUNDLED \|\| !IS_MAC \|\| SECOND_COPY \|\| !rootOk\) return appStateIs/.test(src) && /if \(SECOND_COPY \|\| !rootOk\) return 'all'/.test(src) && /if \(!st \|\| st\.damaged \|\| \(forRoute && !st\.trusted\)\) return 'all'/.test(src) && /Date\.now\(\) - APP_STARTED > 2 \* 60_000/.test(src) && /userData: app\.getPath\('userData'\)/.test(src), 'in the app: a second copy never makes or writes one; its copy not as built or no state, all handed; not checked yet, no app\'s-own run; out of reach two minutes, damaged; sealed for this data folder and profile')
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
    // (Only in the Mac app: on Linux, an app's root in a folder named like one is still Linux's.)
    if (!IS_MAC) skip('in the Mac app, a server with no list doesn\'t run at all', 'macOS only')
    else {
      const none = await run({})
      ok(none.code !== 0 && /wasn't handed over/.test(none.err) && !none.j, 'in the Mac app, a server with no list (a file it couldn\'t be written to, say) doesn\'t run at all', none)
    }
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
  // Ask From Any App (askapp.js): what reads another app, presses keys or takes a window's picture,
  // through Bridge AI Screen too, never as Bridge AI.
  const ask = src('desktop/askapp.js')
  ok(/const keys = \(args, o = \{\}\) => \(IS_MAC && helper \? helper\.run\('bridgekeys', args/.test(ask) && !/run\(helperBin\(\), \[/.test(ask) && /dict\.helperSource\(\{ bin: helperBin\(\), .*spawnFn: permitted/.test(ask) && /dict\.helperPaste\(\{ bin: helperBin\(\), text, pid: now\.pid, spawnFn: permitted \}\)/.test(ask) && /helper\.spawn\('bridgecapture', \['stream', `window:\$\{Math\.trunc\(id\)\}`/.test(ask) && /if \(IS_MAC && helper\) return windowPicture\(c\.window\)/.test(ask) && !/isTrustedAccessibilityClient\(true\)/.test(ask) && /helper\.ask\('screen'\)/.test(ask) && /helper: IS_MAC \? bridgeScreen : null, tool: screenTool,/.test(main) && JSON.stringify(lib.needs('bridgekeys', ['context'])) === '["accessibility","post"]', 'Ask From Any App: what\'s in front and selected, the paste, its keys and the window\'s picture through Bridge AI Screen on a Mac, never asked for as Bridge AI')
  ok(!/execFile\(bin,/.test(src('server/calls.js')) && /execTool\('callwatch'/.test(src('server/calls.js')) && /tool: 'bridgekeys'/.test(src('server/remoteinput.js')) && /execTool\('bridgekeys'/.test(src('server/remoteinput.js')) && /tool: 'screencapture'/.test(src('server/tools/text.js')), 'the server\'s (a call\'s window, control from your devices, Extract Text\'s picker) too')
  ok(/screenTool\('callwatch'\)/.test(src('server/calls.js')) && /screenTool\('bridgekeys'\)/.test(src('server/remoteinput.js')) && /Helpers', 'Bridge AI Screen\.app', 'Contents', 'MacOS'/.test(src('server/paths.js')) && /for \(const t of \['bridgekeys', 'callwatch', 'bridgecapture'\]\) fs\.rmSync\(path\.join\(OUT, 'native', 'bin', t\)/.test(src('desktop/stage.js')), 'the three tools are only inside Bridge AI Screen\'s app in the built one: the server and the app run them from there, and the copy has none')
  ok(/liveCapture\(e\.sender\) && !mayStream\(e\.sender, opts\)/.test(src('desktop/remote.js')) && /mayStream: \(wc, o\) => IS_MAC && wc === recorder && recordingConfirmed\(\)/.test(main) && /const recordingConfirmed = \(\) => !!recorder && !recorder\.isDestroyed\(\) && !!recorderMeeting && serverFresh\(\) && serverSaid\.recording\?\.id === recorderMeeting/.test(main), 'only the capture window while a session needs it (or the window recording a meeting the server says is recording, for Watch a screen on macOS 14) may take the screen')
  ok(/env\.BRIDGE_ROOT_LIST_SHA256 = serverFlags\.sha256\(listText\)/.test(main) && /listText = fs\.readFileSync\(path\.join\(__dirname, 'app-root\.list'\)/.test(main) && /child\.stdio\[serverFlags\.ROOT_FD\]\.end\(listText\)/.test(main), 'the server is handed the build\'s list from the app\'s own archive, with its hash, to hold its code to as it loads')
  ok(/verify: verifyScreen,/.test(main) && /identifier "\$\{ident\}" and \$\{r\}/.test(main) && /codesig\.holds\(file \? SCREEN_APP : String\(pid\), req/.test(main) && /screenReq\('bridgekeys'\)/.test(main), 'the app checks Bridge AI Screen (its app, then its running process) and own-access (its running process) against its own signature, by identifier', null)
  ok(/own: \(\) => \(SECOND_COPY \? null : ownUsable\(\)\)/.test(main) && /\(\(h !== 'all' && !h\[g\]\) \|\| instead\.includes\(g\)\) && v\[k\] === true/.test(main) && /const instead = handover\.helperDown \? \[\] : handover\.instead \|\| \[\]/.test(main) && /onTrouble: \(st\) => screenTrouble\(st\)/.test(main) && /Bridge AI Screen keeps stopping/.test(main) && /Finish setting up Bridge AI Screen/.test(main), 'the app never runs a handed one as its own, and says calmly when Bridge AI Screen keeps stopping or setup has waited a day')
  // Direct macOS prompts + non-flaky fallback tile (desktop/tile.js, main.js, askapp.js, bridgescreen.swift).
  {
    const tile = require(path.join(ROOT, 'desktop', 'tile.js'))
    const st = tile.steps('Bridge AI')
    ok(st.screen.drag && st.accessibility.drag && st['input-monitoring'].drag && /or drag it in/.test(st.screen.text) && st.audio.dragFallback && !st.audio.drag && st['full-disk'].drag && !st.microphone.drag && !st.microphone.dragFallback, 'tile steps (M4): Bridge AI Screen\'s three open with the drag (the main way, never a path to type or paste); audio keeps a collapsed drag fallback; Full Disk Access opens with drag; the rest have no drag', st)
    const screenHtml = tile.html({ name: 'Bridge AI Screen', step: st.audio, iconDataUrl: 'data:image/png;base64,AA==' })
    const helperHtml = tile.html({ name: 'Bridge AI Screen', step: st.screen, iconDataUrl: 'data:image/png;base64,AA==' })
    const fdHtml = tile.html({ name: 'Bridge AI', step: st['full-disk'], iconDataUrl: 'data:image/png;base64,AA==' })
    const micHtml = tile.html({ name: 'Bridge AI', step: st.microphone, iconDataUrl: 'data:image/png;base64,AA==' })
    ok(/id="fallback" hidden/.test(screenHtml) && /Not in the list\?/.test(screenHtml) && /id="drag" draggable="true"/.test(screenHtml) && /Show in Finder/.test(screenHtml) && !/keyframes nudge/.test(screenHtml) && /\.fallback \{ -webkit-app-region: no-drag;/.test(screenHtml) && /\.drag-chip \{ -webkit-app-region: no-drag;/.test(screenHtml), 'audio tile: drag fallback starts collapsed behind "Not in the list?", with a steady no-drag chip (no bounce animation, no window-drag overlap) and Show in Finder')
    ok(/id="fallback">/.test(helperHtml) && !/id="fallback" hidden/.test(helperHtml) && /id="drag" draggable="true"/.test(helperHtml) && /Show in Finder/.test(helperHtml), 'Bridge AI Screen\'s tile: the drag chip and Show in Finder open from the start')
    ok(/id="fallback">/.test(fdHtml) && !/id="fallback" hidden/.test(fdHtml) && /Show in Finder/.test(fdHtml), 'Full Disk Access tile: drag chip and Show in Finder open from the start')
    ok(!/id="drag"/.test(micHtml) && !/id="more"/.test(micHtml) && !/id="finder"/.test(micHtml), 'non-drag tile (Microphone): no drag chip, no fallback toggle, no Finder button')
    const rb = tile.resizedBounds({ x: 100, y: 700, width: 440, height: 102 }, 168, { x: 0, y: 25, width: 1440, height: 875 })
    ok(rb.height === 168 && rb.y === 634 && rb.x === 100 && rb.width === 440, 'expanding the tile fallback keeps its bottom edge anchored on screen', rb)
    const swift = src('native/bridgescreen.swift')
    const plist = src('native/bridgescreen.plist')
    ok(/import ScreenCaptureKit/.test(swift) && /func askScreen\(\)/.test(swift) && /SCShareableContent\.excludingDesktopWindows/.test(swift) && /NSScreenCaptureUsageDescription/.test(plist) && /NSAudioCaptureUsageDescription/.test(plist), 'Bridge AI Screen asks macOS via CoreGraphics + ScreenCaptureKit with friendly Info.plist usage descriptions')
    ok(/type: 'panel'/.test(main) && /fs\.realpathSync\(which\)/.test(main) && /async function askFor\(kind\)/.test(main) && /allowScreen: \(\) => \{ bridgeScreen\.watch\(GUIDE_MS\); askFor\('screen'\) \}/.test(main) && /ipc\.on\('bridge:tile-reveal'/.test(main) && /ipc\.on\('bridge:tile-resize'/.test(main), 'main.js: non-activating panel tile, canonical path, awaits askFor before opening System Settings, and supports reveal/resize fallback channels')
  }
  ok(/looks: callLooks/.test(main) && /if \(!callApps\.length \|\| !ids\.every\(\(id\) => !!nameOf\(id\) && callApps\.includes\(nameOf\(id\)\)\)\) return false/.test(main) && /return window != null && !!callWindow && window === callWindow\.id && ids\.every\(\(id\) => nameOf\(id\) === callWindow\.app\)/.test(main) && /pick: \(ids\) => recordingConfirmed\(\) && ids\.length > 0 && serverSaid\.recording\.callApps\.length > 0 && ids\.every\(\(id\) => isBrowser\(id\)/.test(main) && /titles: \(ids\) => ids\.length > 0 && !ids\.some\(isBrowser\)/.test(main) && /callWindow: cw && typeof cw\.app === 'string'/.test(main) && /Date\.now\(\) - callLookAt\.at < 20_000/.test(main) && /recording: \(on, o\) => ipcRenderer\.invoke\('bridge:recording', !!on, o && typeof o\.id === 'string' \? \{ id: o\.id \} : null\)/.test(src('desktop/preload.js')) && /ipc\.handle\('bridge:call-look'/.test(main) && /callLook: \(app\) =>/.test(src('desktop/preload.js')) && /window\.bridgeApp\?\.callLook\?\./.test(src('src/components/meetings/callevent.js')), 'what the server may look at on a call\'s window is the app\'s to say: only while the server (its own checked code) says the meeting one of the app\'s windows records is recording with that call app as it found it, or the app\'s window just asked about a call it found; never a browser, never with no call app; the screen too, only for that meeting')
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

if (tccDir) fs.rmSync(DIR, { recursive: true, force: true })
process.exit(done().fail ? 1 : 0)
