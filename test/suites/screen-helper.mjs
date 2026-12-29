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
    ok(e0?.code === 'EHELPER' && /in this build/.test(e0.message) && none.state().error === 'missing' && await none.status() === null, 'no helper in this build: a tool asked for errs saying so, and what it allows is unknown', { e: e0?.message, st: none.state() })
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
    ok(tries.every((v) => v === false) && crash.state().error === 'crashed' && /keeps stopping Bridge AI's helper/.test(crash.state().why), 'a helper that keeps stopping: tried three times in a minute, then said', crash.state())
    // One that won't take this program as its app (as a release build does), or can't be its own.
    const stranger = lib.create({ bin: () => standInBin('parent'), platform: 'darwin' })
    ok(await stranger.start() === false && stranger.state().error === 'parent' && /didn't take this copy of Bridge AI/.test(stranger.state().why), 'one that doesn\'t take the app that started it as Bridge AI: nothing runs, and that\'s said', stranger.state())
    const notOwn = lib.create({ bin: () => standInBin('not-own'), platform: 'darwin' })
    ok(await notOwn.start() === false && notOwn.state().error === 'not-own' && /didn't let Bridge AI's helper run/.test(notOwn.state().why), 'one macOS won\'t let be its own responsible process: it doesn\'t run (never with Bridge AI\'s permissions), and that\'s said', notOwn.state())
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
    ok(said.length === 2 && said[1].n === 2 && said[1].why === 'stopped' && /Something other than Bridge AI stopped Bridge AI's helper/.test(h.state().trouble?.said), 'stopped by something other than the app: said each time, with how often lately (the app makes that a card and a notification)', said)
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
    ok(!leaving.length && /\(\['stopped', 'crashed'\]\.includes\(why\) && appClosing\(\)\)/.test(mainNow) && /function appClosing\(\) \{ return quitting \|\| systemGoing \}/.test(mainNow), 'stopped as the app closes (quitting, by you or an update\'s signal; the computer shutting down), as the app knows it itself: nothing said', { leaving })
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
    ok(said[0]?.why === 'missing' && said[0].history?.[0]?.why === 'missing' && /in this build/.test(said[0].history[0].said), 'none in the build, when the app says it\'s trouble: said, with what happened lately', said)
    const main = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
    ok(/quiet: \(why\) => why === 'second' \|\| why === 'missing' \|\| \(\['stopped', 'crashed'\]\.includes\(why\) && appClosing\(\)\)/.test(main) && /function screenTrouble\(st\) \{[^}]*\n[^]*?desktopLog\(`Bridge AI's helper: \$\{t\.said\}/.test(main) && /waits: file \? \[20000, 60000\] : \[8000\]/.test(main), 'in the app: the helper keeps only the app\'s state now, so its troubles are said in the log (never a card or a notification); its process checked within its 10 seconds')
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
  // The built page has no other inline script for the policy to stop.
  const built = path.join(ROOT, 'dist', 'index.html')
  if (fs.existsSync(built)) {
    const html = fs.readFileSync(built, 'utf8')
    const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter((m) => !/\bsrc=/.test(m[1]) || m[2].trim())
    const hash = inline.length === 1 ? crypto.createHash('sha256').update(inline[0][2]).digest('base64') : ''
    ok(!!hash && csp.includes(`'sha256-${hash}'`) && csp.match(/'sha256-/g).length === 1, 'the built page has one inline script, the one the policy lets in by its hash (shared/firstload.js)', inline.length)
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
    // One app (every Mac now): the server's pipe is held to the same list, tool by tool and argument
    // by argument (so @screen's and Remote Screen's checks stay the server's own), and what it may run
    // runs as the app's own, never through the helper; Bridge AI's state for status.
    {
      const logAt = fs.existsSync(process.env.BRIDGESCREEN_LOG) ? fs.readFileSync(process.env.BRIDGESCREEN_LOG, 'utf8').length : 0
      const one = lib.create({ bin: () => standInBin(), platform: 'darwin', toolFile: (n) => path.join(TOOLS, n), oneApp: true, ownStatus: async () => ({ screen: true, accessibility: false, listen: false, post: false }) })
      const f1 = serverScript(`
out.screen = await exec('callwatch', ['screen'], { direct: '/nowhere/callwatch', timeout: 5000 })
out.refused = await exec('sh', ['-c', 'echo no'], { direct: '/bin/sh', timeout: 5000 })
out.capture = await exec('bridgecapture', ['list'], { direct: '/nowhere', timeout: 5000 })
out.paste = await exec('bridgekeys', ['paste'], { direct: '/nowhere', timeout: 5000, input: 'x' })
out.words = await exec('callwatch', ['words', 'us.zoom.xos'], { direct: '/nowhere', timeout: 5000 })
out.control = await exec('bridgekeys', ['control'], { direct: '/nowhere', timeout: 5000, input: '' })
out.status = await m.screenStatus()
`)
      const c1 = spawn(process.execPath, [f1], { stdio: ['ignore', 'pipe', 'inherit', 'ignore', 'pipe'], env: { ...process.env, BRIDGE_SCREEN_FD: '4' } })
      one.relay(c1.stdio[4], { controlOn: () => false, looks: {} })
      let j1 = null
      try { j1 = JSON.parse((await text(c1)).out.trim().split('\n').pop()) } catch { /* below */ }
      const sent1 = fs.existsSync(process.env.BRIDGESCREEN_LOG) ? fs.readFileSync(process.env.BRIDGESCREEN_LOG, 'utf8').slice(logAt) : ''
      ok(j1?.screen?.stdout?.trim() === '{"allowed":true}' && !j1.screen.err && j1.refused?.err && /never takes the screen/.test(j1.capture?.err?.message || '') && j1.paste?.err && /only while a meeting records/.test(j1.words?.err?.message || '') && /control from your devices is off/.test(j1.control?.err?.message || '') && j1.status?.screen === true && j1.status.accessibility === false && !/"t":"spawn"/.test(sent1), 'one app: the server\'s pipe is held to the same list (no bridgecapture, no paste, a call\'s words only while it records, control only while it\'s on here), what it may run runs as the app\'s own (never through the helper), and its status is Bridge AI\'s', { j1, sent1 })
      one.stop()
    }
    // A server inside the app without the pipe: never runs them as itself.
    const g = serverScript(`
out.screen = await exec('callwatch', ['screen'], { direct: ${JSON.stringify(path.join(TOOLS, 'callwatch'))}, timeout: 5000 })
out.status = await m.screenStatus()
`)
    const bad = spawnSync(process.execPath, [g], { encoding: 'utf8', env: { ...process.env, BRIDGE_SCREEN_FD: '97' } })
    let k = null
    try { k = JSON.parse(bad.stdout.trim().split('\n').pop()) } catch { /* below */ }
    ok(k?.via === 'none' && k.screen?.err?.code === 'EHELPER' && /aren't connected/.test(k.screen.err.message) && !k.screen.stdout && k.status === null, 'given a pipe it can\'t take: nothing runs at all (not the tool\'s own file, as Bridge AI\'s), and it says why', k)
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

// ---------- one switch: Screen Recording, Accessibility and Input Monitoring are Bridge AI's own ----------
// The owner's Mac, 17 Dec (3.28.0-rc.3, logs/desktop.log): only Bridge AI is listed under Screen &
// System Audio Recording. Turned on for Bridge AI, Quit & Reopen, and Bridge AI took it off again as
// it opened ("no longer on for Bridge AI Screen ... taken off Bridge AI itself too"), twice in two
// minutes. Now Bridge AI never turns one off: each look only reads what macOS says for Bridge AI and
// says it in the log, and every tool runs as the app's own, so the one switch is the one that counts.
// macOS's switches are stand-ins (stand-ins/tcc.cjs): 'follows', only Bridge AI listed, the helper's
// access following Bridge AI's switch; 'own', an older install that also lists Bridge AI Screen.
try {
  const grants = require(path.join(ROOT, 'desktop', 'owngrants.js'))
  const tcc = require(path.join(TEST, 'stand-ins', 'tcc.cjs'))
  // What the app does at each look (main.js), whatever it's called in this version: the same
  // readings, in the same order, as the app gathers them.
  const perLook = (o) => (typeof grants.look === 'function' ? grants.look(o) : grants.check(o))
  // One run of the app (each Quit & Reopen): its first look as the helper starts (no answer yet), the
  // next as it answers (own-access giving no answer that time, as on the owner's Mac), then every 15
  // seconds, own-access each minute.
  const runApp = async (mac, { looks = 6, handed = { screen: 1, accessibility: 1, listen: 1 } } = {}) => {
    mac.startApp()
    mac.startHelper()
    const seen = grants.newSeen()
    const said = []
    for (let i = 0; i < looks; i++) {
      const full = i <= 1 || i % 4 === 0
      const r = await perLook({
        id: 'dev.bridge-ai.app',
        own: async (q) => ({ ...mac.app(), ...((q?.full || full) && i !== 1 ? { fresh: mac.fresh() } : {}) }),
        helper: async () => (i === 0 ? null : mac.helperRunning()),
        probe: async () => mac.helperProbe(),
        tccutil: async (a) => mac.tccutil(a),
        handed: () => ({ ...handed }),
        hand: () => {},
        tied: () => ({}),
        suspects: () => ({}),
        suspect: () => {},
        managed: async () => false,
        grace: i < 2,
        full,
        seen,
        now: () => 1_700_000_000_000 + i * 15_000,
      })
      said.push(...(r.said || []))
    }
    return said
  }
  // Only Bridge AI listed: turned on once, three Quit & Reopens, and it stays on.
  {
    const mac = tcc.create({ mode: 'follows', app: ['accessibility', 'listen'] })
    mac.turn('app', 'screen', true)
    let turnedBack = 0
    const said = []
    for (let n = 0; n < 3; n++) {
      said.push(...await runApp(mac))
      if (!mac.fresh().screen) { turnedBack++; mac.turn('app', 'screen', true) }
    }
    ok(mac.listed('screen').join() === 'Bridge AI' && !mac.resets.length && !turnedBack && mac.fresh().screen && mac.fresh().accessibility && mac.fresh().listen, 'only Bridge AI listed (the rc.3 log, 17 Dec): Screen Recording turned on once, Quit & Reopen three times, and Bridge AI never turns it off (no reset at all: not as the helper starts, nor when a new process of it reads no)', { resets: mac.resets, turnedBack, now: mac.fresh() })
    const looked = said.filter((x) => x.kind === 'looked')
    ok(looked.length === 3 && looked.every((x) => /^Permissions for Bridge AI itself \(dev\.bridge-ai\.app\), read now by a new process run as Bridge AI: Screen Recording on, Accessibility on, Input Monitoring on\. Nothing was turned off or on: Bridge AI never changes these\.$/.test(x.log) && !x.title) && !said.some((x) => x.kind !== 'looked'), 'each run says what it read once, in the log (what, how, and that nothing was changed), and nothing else: no card, no notification', said)
  }
  // The same Mac, switched off by the person: read as off, said, and nothing asks to move anything.
  {
    const mac = tcc.create({ mode: 'follows', app: ['screen'] })
    const seen = grants.newSeen()
    const look = (fresh) => perLook({ id: 'dev.bridge-ai.app', own: async () => ({ ...mac.app(), ...(fresh ? { fresh: mac.fresh() } : {}) }), helper: async () => mac.helperRunning(), probe: async () => mac.helperProbe(), tccutil: async (a) => mac.tccutil(a), handed: () => ({}), seen })
    const a = await look(true)
    mac.turn('app', 'screen', false)
    const b = await look(true)
    const c = await look(true)
    const d = await look(false)
    ok(!mac.resets.length && a.said.length === 1 && b.said.length === 1 && /Screen Recording off/.test(b.said[0].log) && !c.said.length && !d.said.length && b.off.includes('screen'), 'a switch the person turns off: read as off and said once in the log; looked at again, nothing new to say', { a: a.said, b: b.said, c: c.said })
  }
  // An older install that lists Bridge AI Screen too, both on: still works, nothing reset.
  {
    const mac = tcc.create({ mode: 'own', app: ['screen', 'accessibility'], helper: ['screen', 'accessibility'] })
    for (let n = 0; n < 3; n++) await runApp(mac)
    ok(mac.listed('screen').join() === 'Bridge AI,Bridge AI Screen' && !mac.resets.length && mac.switches().app.join() === 'accessibility,screen' && mac.switches().helper.join() === 'accessibility,screen', 'an older install with a Bridge AI Screen entry, both on: nothing reset across three restarts, both switches as they were', { resets: mac.resets, sw: mac.switches() })
  }
  // An older install where an earlier version took Bridge AI's own off once Bridge AI Screen had it:
  // Bridge AI Screen's entry is left alone; Bridge AI says once, calmly, to turn on Bridge AI.
  {
    const mac = tcc.create({ mode: 'own', app: [], helper: ['screen', 'accessibility'] })
    const said = await runApp(mac, { handed: { screen: 1, accessibility: 1 } })
    const moved = said.filter((x) => x.kind === 'moved')
    ok(!mac.resets.length && mac.switches().helper.join() === 'accessibility,screen' && moved.length === 1 && moved[0].title === 'Turn on Screen Recording and Accessibility for Bridge AI' && /Bridge AI now uses its own Screen Recording and Accessibility\. Turn them on for Bridge AI in System Settings › Privacy & Security\./.test(moved[0].body) && /Nothing was turned off or on\./.test(moved[0].log) && !/Bridge AI Screen/.test(moved[0].title + moved[0].body), 'an older install where an earlier version took Bridge AI\'s own off: nothing reset, the helper\'s entry left alone, and said once, calmly, to turn them on for Bridge AI (never naming the helper)', { moved, resets: mac.resets })
    mac.turn('app', 'screen', true)
    mac.turn('app', 'accessibility', true)
    const again = await runApp(mac, { handed: { screen: 1, accessibility: 1 } })
    ok(!again.some((x) => x.kind === 'moved') && !mac.resets.length, '...and once they\'re on for Bridge AI, nothing more is said, and nothing is reset', again)
  }
  // Review L2: the notice is said once for good, kept in the app's sealed state (told, tell), never
  // again on a later launch: someone who leaves one off isn't asked at every start.
  {
    const mac = tcc.create({ mode: 'own', app: [], helper: ['screen', 'listen'] })
    const sealed = { movedSaid: [] }
    const told = () => [...sealed.movedSaid]
    const tell = (gs) => { sealed.movedSaid = [...new Set([...sealed.movedSaid, ...gs])] }
    const launches = []
    for (let n = 0; n < 3; n++) {
      const seen = grants.newSeen()
      const said = []
      for (let i = 0; i < 3; i++) said.push(...(await perLook({ id: 'dev.bridge-ai.app', own: async () => ({ ...mac.app(), fresh: mac.fresh() }), handed: () => ({ screen: 1, listen: 1 }), told, tell, seen })).said)
      launches.push(said.filter((x) => x.kind === 'moved').length)
    }
    ok(launches.join() === '1,0,0' && sealed.movedSaid.join() === 'screen,listen' && !mac.resets.length, 'the notice to turn them on for Bridge AI: said once for good (kept sealed), not again on the next launches', { launches, sealed })
  }
  // Nothing in owngrants can turn anything off, and no reset of the three anywhere in the app.
  {
    const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')
    const og = src('desktop/owngrants.js')
    const main = src('desktop/main.js')
    ok(!/tccutil/.test(og.replace(/^\/\/.*$/gm, '')) && typeof grants.check !== 'function' && typeof grants.choose !== 'function', 'owngrants.js only reads: no tccutil, no hand-over, no Keep', null)
    ok(!/ownGrants\.check\(|keepOwnGrantsOff|bridge:screen-tied|bridge:screen-diagnose|\['reset', s, id\]|'ScreenCapture'|'ListenEvent'|'PostEvent'/.test(main) && /execFile\('\/usr\/bin\/tccutil', \['reset', 'Microphone', id\]/.test(main), 'the app resets none of the three (only the microphone, from its own button)', null)
    const perms = require(path.join(ROOT, 'desktop', 'permissions.js'))
    const asked = []
    const p = perms.create({ platform: 'darwin', systemPreferences: { getMediaAccessStatus: () => 'granted', isTrustedAccessibilityClient: () => true }, openExternal: async () => {}, tccutil: async (a) => { asked.push(a.join(' ')) }, bundleId: () => 'dev.bridge-ai.app', helperId: () => 'dev.bridge-ai.app.screen', helper: { status: async () => ({ screen: true, accessibility: true, listen: true, post: true }), ask: async () => true }, paste: () => true, lone: () => true })
    const resets = [await p.reset('screen'), await p.reset('accessibility'), await p.reset('input-monitoring')]
    ok(resets.every((x) => x === null) && !asked.length && !p.canReset('screen') && !p.canReset('accessibility') && !p.canReset('input-monitoring') && p.canReset('microphone'), 'Reset and ask again: never for Screen Recording, Accessibility or Input Monitoring (only you turn those off, in System Settings)', { resets, asked })
    const fixes = src('server/fixes.js')
    ok(/\.filter\(\(s\) => !SCREEN_SERVICES\.has\(s\)\)/.test(fixes) && /Bridge AI never resets this one/.test(fixes) && !/\$\{id\}\.screen/.test(fixes), 'the server\'s Reset forgets none of the three either, for Bridge AI or anyone', null)
  }
  // Agents can use what's on, and that's said where it's turned on: one calm line on the rows.
  {
    const kinds = fs.readFileSync(path.join(ROOT, 'src', 'permissions.js'), 'utf8')
    ok(/export const SHARED = tx\('Other programs you run, including agents in Bridge AI, can use this too, as with Terminal\.'\)/.test(kinds) && /screen: \{[^\n]*agents: true/.test(kinds) && /accessibility: \{[^\n]*agents: true/.test(kinds) && !/helper: true/.test(kinds) && /k\.agents && p\.mac !== false && shared !== 'i' && <span className="perm-shared muted small">\{t\(SHARED\)\}<\/span>/.test(fs.readFileSync(path.join(ROOT, 'src', 'components', 'PermissionFix.jsx'), 'utf8')) && /Other programs you run can use it too, agents in Bridge AI among them/.test(fs.readFileSync(path.join(ROOT, 'SECURITY.md'), 'utf8')), 'said plainly where it\'s turned on, in one calm line on the row (and in SECURITY.md): other programs you run, including agents in Bridge AI, can use it too', null)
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
  ok(good?.post === true && good.accessibility === true && Number.isInteger(checked[0]) && bad === null && none === null && slow === null, 'own-access: checked by its running process, then told to answer; not as built, not there or no answer in time: null', { good, bad, none, slow })
} catch (e) { ok(false, `one switch crashed: ${e.stack}`) }

// ---------- one app: every tool is Bridge AI's own (screenhelper.js oneApp) ----------
// Computer Use, meeting slides, Remote Screen, dictation's paste: each tool is run by the app itself,
// as its own child, so macOS counts it as Bridge AI's; what may be done is what macOS says for Bridge
// AI now; macOS's question is asked as Bridge AI. The helper inside Bridge AI runs none of them (it
// keeps only the app's sealed state). Tools here read the stand-in's switches from a file, and say
// whose process they are (the helper's, when it started them).
if (IS_WIN) skip('one app\'s tools', 'its stand-ins are shell scripts here')
else {
  try {
    const tcc = require(path.join(TEST, 'stand-ins', 'tcc.cjs'))
    const T1 = path.join(DIR, 'tools-one')
    fs.mkdirSync(T1, { recursive: true })
    const STATE = path.join(DIR, 'tcc-now.json')
    const tool = `const fs = require('node:fs'); const a = process.argv.slice(2); const st = JSON.parse(fs.readFileSync(${JSON.stringify(STATE)}, 'utf8')); const as = process.env.BRIDGESCREEN_SPAWNED ? 'helper' : 'app'; const on = st[as] || {}; if (a[0] === 'screen' || a[0] === 'screen-ask') console.log(JSON.stringify({ allowed: !!on.screen, as })); else if (a[0] === 'listen-ask') console.log(JSON.stringify({ allowed: !!on.listen, as })); else if (a[0] === 'shot') { if (!on.screen) { console.log(JSON.stringify({ error: 'not-allowed', as })); process.exit(1) } console.log(JSON.stringify({ ok: true, as })) } else console.log(JSON.stringify({ args: a, as }))`
    for (const name of ['bridgekeys', 'callwatch', 'bridgecapture']) {
      fs.writeFileSync(path.join(T1, `${name}.cjs`), tool)
      fs.writeFileSync(path.join(T1, name), `#!/bin/sh\nexec "${process.execPath}" "${path.join(T1, `${name}.cjs`)}" "$@"\n`, { mode: 0o755 })
    }
    for (const mode of ['follows', 'own']) {
      // follows: only Bridge AI listed, turned on for it; own: an older install whose helper has its
      // own entry too.
      const mac = tcc.create({ mode, app: ['screen', 'accessibility'], helper: ['screen', 'accessibility'] })
      const write = () => fs.writeFileSync(STATE, JSON.stringify({ app: mac.fresh(), helper: mac.helperProbe() }))
      write()
      const asked = []
      const logBefore = fs.existsSync(process.env.BRIDGESCREEN_LOG) ? fs.readFileSync(process.env.BRIDGESCREEN_LOG, 'utf8').length : 0
      const h = lib.create({ bin: () => standInBin(), platform: 'darwin', toolFile: (n) => path.join(T1, n), oneApp: true, ownStatus: async () => mac.fresh(), askOwn: async (what) => { asked.push(what); return !!mac.fresh()[what] } })
      const shot = await h.run('bridgecapture', ['shot', '1'])
      const keys = await h.run('bridgekeys', ['paste', '--pid', '42'])
      const st = await h.status({ fresh: true })
      const al = await h.allowed(['screen'])
      const askScreen = await h.ask('screen')
      const askAx = await h.ask('accessibility')
      const sent = fs.existsSync(process.env.BRIDGESCREEN_LOG) ? fs.readFileSync(process.env.BRIDGESCREEN_LOG, 'utf8').slice(logBefore) : ''
      ok(shot.via === 'own' && JSON.parse(shot.stdout).ok === true && JSON.parse(shot.stdout).as === 'app' && keys.via === 'own' && JSON.parse(keys.stdout).as === 'app' && st.screen === true && st.accessibility === true && al.any === true && al.helper === false && askScreen === true && askAx === true && asked.join() === 'accessibility' && !/"t":"spawn"/.test(sent) && h.state().ready && h.state().error === null, `${mode === 'follows' ? 'only Bridge AI listed' : 'an older install with a Bridge AI Screen entry'}: every tool runs as the app's own (macOS counts it as Bridge AI's), sees what Bridge AI's switch allows, and the helper runs none of them; macOS asked as Bridge AI`, { shot, keys, st, al, askScreen, askAx, asked, sent })
      // Bridge AI's switch off: the tools are refused, whatever the helper's own entry says.
      mac.turn('app', 'screen', false)
      write()
      const off = await h.run('bridgecapture', ['shot', '1'])
      const st2 = await h.status({ fresh: true })
      ok(off.code === 1 && JSON.parse(off.stdout).error === 'not-allowed' && st2.screen === false && (await h.allowed(['screen'])).any === false, `${mode}: Bridge AI's switch off is what counts (the helper's own entry, ${mode === 'own' ? 'still on, is' : 'none, is'} never used)`, { off, st2 })
      h.stop()
    }
    // Review L1: each tool's file checked against the app's signature before it runs, never after: one
    // that isn't the one built with this app never runs (not its first instruction), and says why. The
    // server's pipe too.
    {
      const T2 = path.join(DIR, 'tools-signed')
      fs.mkdirSync(T2, { recursive: true })
      const RAN = path.join(DIR, 'tools-signed-ran.log')
      fs.writeFileSync(RAN, '')
      for (const name of ['bridgekeys', 'callwatch', 'bridgecapture']) {
        fs.writeFileSync(path.join(T2, `${name}.cjs`), `require('node:fs').appendFileSync(${JSON.stringify(RAN)}, 'ran ${name}\\n'); console.log('{"allowed":true}')`)
        fs.writeFileSync(path.join(T2, name), `#!/bin/sh\nexec "${process.execPath}" "${path.join(T2, `${name}.cjs`)}" "$@"\n`, { mode: 0o755 })
      }
      const order = []
      const signedOk = new Set(['bridgekeys'])
      const h2 = lib.create({ bin: () => standInBin(), platform: 'darwin', toolFile: (n) => path.join(T2, n), oneApp: true, ownStatus: async () => ({ screen: true, accessibility: true }), verifyTool: async ({ tool, file }) => { order.push(`check ${tool} ${path.basename(file)}`); return signedOk.has(tool) } })
      const good = await h2.run('bridgekeys', ['control-access'])
      const bad = await h2.run('bridgecapture', ['shot', '1'])
      const ran = fs.readFileSync(RAN, 'utf8')
      ok(good.code === 0 && order[0] === 'check bridgekeys bridgekeys' && ran === 'ran bridgekeys\n' && bad.error?.code === 'EHELPER' && bad.error.helper === 'unsigned' && /bridgecapture isn't the one built with this Bridge AI \(its signature doesn't match\), so it isn't run\. Install Bridge AI again\./.test(bad.error.message) && !bad.stdout && order.includes('check bridgecapture bridgecapture'), 'each tool checked against the app\'s signature before it runs: a signed one runs after its check; one that isn\'t never runs at all, and says why', { order, ran, bad: bad.error?.message })
      // The server's pipe: the same check, before anything runs. (Only a Mac's server has that pipe:
      // server/screenhelper.js.)
      if (!IS_MAC) skip('the server\'s pipe too: an unsigned callwatch never runs', 'macOS only: elsewhere the server has no pipe to the app\'s screen tools')
      else {
        fs.writeFileSync(RAN, '')
        const f2 = serverScript(`out.screen = await exec('callwatch', ['screen'], { direct: '/nowhere/callwatch', timeout: 5000 })`)
        const c2 = spawn(process.execPath, [f2], { stdio: ['ignore', 'pipe', 'inherit', 'ignore', 'pipe'], env: { ...process.env, BRIDGE_SCREEN_FD: '4' } })
        h2.relay(c2.stdio[4], { controlOn: () => false, looks: {} })
        let j2 = null
        try { j2 = JSON.parse((await text(c2)).out.trim().split('\n').pop()) } catch { /* below */ }
        ok(j2?.screen?.err && /callwatch isn't the one built with this Bridge AI/.test(j2.screen.err.message) && !fs.readFileSync(RAN, 'utf8'), 'the server\'s pipe too: an unsigned callwatch never runs, and the server is told why', j2)
      }
      h2.stop()
      // bridgekeys own-access: its file checked before it starts (never run when it isn't the one built
      // with the app), then its running process before it answers.
      const ranOa = path.join(DIR, 'own-access-ran.log')
      const oa2 = path.join(DIR, 'own-access-planted.cjs')
      fs.writeFileSync(oa2, `#!${process.execPath}\nrequire('node:fs').appendFileSync(${JSON.stringify(ranOa)}, 'ran\\n')\nlet b = ''\nprocess.stdin.on('data', (d) => { b += d; if (b.includes('\\n')) { console.log(JSON.stringify({ screen: true, accessibility: true, post: true, listen: true })); process.exit(0) } })\n`, { mode: 0o755 })
      const grants = require(path.join(ROOT, 'desktop', 'owngrants.js'))
      const checked = []
      const refusedOa = await grants.ownAccess({ file: oa2, check: async (f) => { checked.push(f); return false }, verify: async () => true })
      await sleep(200)
      const ranBefore = fs.existsSync(ranOa) ? fs.readFileSync(ranOa, 'utf8') : ''
      const takenOa = await grants.ownAccess({ file: oa2, check: async () => true, verify: async () => true })
      ok(refusedOa === null && checked.join() === oa2 && !ranBefore && takenOa?.screen === true, 'own-access: its file checked before it starts; one that isn\'t the one built with the app is never run (and nothing is read from it)', { refusedOa, ranBefore, takenOa })
      // Main.js: the check is the app's signature, under each tool's identifier, kept only while the file
      // is unchanged; own-access one at a time.
      const mainSrc = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
      ok(/verifyTool: \(x\) => checkTool\(x\),/.test(mainSrc) && /check: \(f\) => checkTool\(\{ tool: 'bridgekeys', file: f \}\)/.test(mainSrc) && /const req = screenReq\(tool\)/.test(mainSrc) && /await codesig\.holds\(file, req, /.test(mainSrc) && /if \(ok && fileMark\(file\) === before\) \{ toolChecked\.set\(file, before\); return true \}/.test(mainSrc) && /const ownAccess = \(\) => \(ownAccessing \|\|= ownGrants\.ownAccess\(/.test(mainSrc), 'in the app: each tool held to the app\'s signature under its own identifier (codesign) before it runs, kept only while the file is what was checked; own-access one at a time', null)
    }
    // Review note: one look asked of by several at once (perms.all: three rows) is one reading.
    {
      let reads = 0
      const h3 = lib.create({ bin: () => null, platform: 'darwin', toolFile: (n) => path.join(T1, n), oneApp: true, ownStatus: async () => { reads++; await sleep(50); return { screen: true, accessibility: false, listen: false, post: false } } })
      const all = await Promise.all([h3.status({ fresh: true }), h3.status({ fresh: true }), h3.status({ fresh: true })])
      ok(reads === 1 && all.every((v) => v?.screen === true && v.accessibility === false), 'three asked at once (Screen Recording, Accessibility, Input Monitoring rows): one reading for all', { reads })
      const mainSrc = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
      ok(/const pane = typeof kind === 'string' && Object\.hasOwn\(PANE, kind\) \? PANE\[kind\] : null/.test(mainSrc), 'screen-handover-ask takes only its own three kinds (not constructor or __proto__)', null)
    }
    // Review L3: on a Mac, video through 'media' (a camera, or a screen asked for as chromeMediaSource
    // 'desktop') only for the page that shares this screen (Remote Screen's capture page); the mic as before.
    {
      const senders = require(path.join(ROOT, 'desktop', 'senders.js'))
      const mac = senders.create(7420, { platform: 'darwin' })
      const win = senders.create(7420, { platform: 'win32' })
      const home = 'http://127.0.0.1:7420/'
      const cap = 'http://127.0.0.1:7420/?remote=capture&token=abc'
      const r = {
        micHome: mac.permits('media', { url: home, mediaTypes: ['audio'] }),
        videoHome: mac.permits('media', { url: home, mediaTypes: ['video'] }),
        videoCapture: mac.permits('media', { url: cap, mediaTypes: ['video'] }),
        videoCaptureFrame: mac.permits('media', { url: cap, mediaTypes: ['video'], mainFrame: false }),
        videoOther: mac.permits('media', { url: 'http://127.0.0.1:7420/?remote=capture2', mediaTypes: ['video'] }),
        winVideo: win.permits('media', { url: home, mediaTypes: ['video'] }),
      }
      const mainSrc = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
      ok(r.micHome && !r.videoHome && r.videoCapture && !r.videoCaptureFrame && !r.videoOther && r.winVideo && /mediaTypes: Array\.isArray\(d\.mediaTypes\) \? d\.mediaTypes : null/.test(mainSrc), 'on a Mac, video through media only for Remote Screen\'s capture page (its main frame); the mic as before; other systems as before', r)
    }
    // macOS's screencapture is its own (only ever the picker: relayAllows); a tool not in the build is said.
    const none = lib.create({ bin: () => null, platform: 'darwin', toolFile: (n) => path.join(DIR, 'nowhere', n), oneApp: true, ownStatus: async () => ({ screen: true }) })
    const miss = await none.run('callwatch', ['screen'])
    ok(miss.error?.code === 'EHELPER' && miss.error.helper === 'missing' && none.state().error === 'missing' && /aren't in this build/.test(none.state().why), 'one app, a build without the tools: a tool asked for errs saying so, and the state says why', { e: miss.error?.message, st: none.state() })
    const second = lib.create({ bin: () => null, platform: 'darwin', toolFile: (n) => path.join(T1, n), oneApp: true, toolsHere: () => false, ownStatus: async () => ({ screen: true }) })
    const sec = await second.run('callwatch', ['screen'])
    ok(sec.error?.helper === 'second' && !sec.stdout && second.state().error === 'second' && /second copy/.test(second.state().why), 'one app, a second copy (a data folder or port of its own): runs none of the tools, and says why', { e: sec.error?.message, st: second.state() })
  } catch (e) { ok(false, `one app's tools crashed: ${e.stack}`) }
}

// ---------- one reading: what the app reads for Bridge AI now, everywhere (rc.5, 19 Dec) ----------
// The owner's rc.5: all three on as the app's own-access read them (04:24:47), and Computer Use's box
// said 0 of 3. Its setup (server/remote.js agentSetup) went by the server's own looks: callwatch's
// preflight, the input check, a capture page's last word, a key press that failed before. Here those
// say off (screenAllowed false, the input stand-in's .noax) and the app's reading says on.
try {
  const grantsLib = require(path.join(ROOT, 'desktop', 'owngrants.js'))
  const unit = path.join(DIR, 'one-reading')
  fs.mkdirSync(unit, { recursive: true })
  const inputsU = path.join(unit, 'input.jsonl')
  fs.writeFileSync(`${inputsU}.noax`, '')
  const script = path.join(unit, 't.mjs')
  fs.writeFileSync(script, `
const { makeRemote } = await import(${JSON.stringify(path.join(ROOT, 'server', 'remote.js'))})
let g = null
const r = makeRemote({ os: 'mac', devices: () => [], deviceOf: () => null, byKey: () => null, thisName: () => 'UnitMac', trialOn: () => false, isDevPort: async () => false, here: () => true, onChange: () => {}, onBlocked: () => {}, log: () => {}, screenAllowed: async () => false, grants: async () => g })
const out = {}
g = { screen: true, accessibility: true, post: true, listen: true, usable: true }
out.on = await r.agentSetup({ fresh: true }); out.onNeeds = await r.agentNeeds(null)
g = { screen: true, accessibility: true, post: true, listen: true, usable: false }
out.restart = await r.agentSetup({ fresh: true }); out.restartNeeds = await r.agentNeeds(null)
g = null
out.none = await r.agentSetup({ fresh: true }); out.noneNeeds = await r.agentNeeds(null)
// (A server the app didn't start this run: no pipe to its screen tools.)
const r2 = makeRemote({ os: 'mac', devices: () => [], deviceOf: () => null, byKey: () => null, thisName: () => 'UnitMac', trialOn: () => false, isDevPort: async () => false, here: () => true, onChange: () => {}, onBlocked: () => {}, log: () => {}, screenAllowed: async () => true, grants: async () => null, screenPipe: () => 'none' })
out.pipeless = await r2.agentSetup({ fresh: true })
console.log(JSON.stringify(out))
process.exit(0)
`)
  const ran = spawnSync(process.execPath, [script], { env: { ...process.env, BRIDGE_HOME: path.join(unit, 'home'), BRIDGE_TEST_INPUT: inputsU, BRIDGE_TEST_SCREEN: 'fake' }, encoding: 'utf8', timeout: 30000 })
  let j = null
  try { j = JSON.parse(String(ran.stdout || '').trim().split('\n').pop()) } catch { /* below */ }
  ok(j?.on?.screen === true && j.on.access === true && !j.on.restart && j.onNeeds === null, 'the app reads all three on, the server\'s own looks say off: Computer Use\'s setup and its needs go by the app\'s reading (ready)', j || ran.stderr)
  ok(j?.restart?.screen === false && j.restart.restart === true && j.restart.access === true && j.restartNeeds?.code === 'screenPermission' && j.restartNeeds.restart === true && /Restart Bridge AI to finish/.test(j.restartNeeds.why) && !j.restartNeeds.fix, 'Screen Recording on as the app reads it, but the running app can\'t record yet: restart (Restart Bridge AI to finish), no other button', j)
  ok(j?.none?.screen === false && j.none.access === false && j.noneNeeds?.code === 'accessibility', 'no app to ask (from source): the server\'s own looks, as before', j)
  // Review #559 (sec559), LOW-1: a server the app didn't start this run (macOS's Quit & Reopen keeps
  // it) has no pipe to its screen tools: its setup says Restart Bridge AI to finish, and the app starts
  // such a server again, with the pipe, when that keeps your agents or none is working.
  const mainNow = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
  ok(j?.pipeless?.restart === true && j.pipeless.pipe === false && j.pipeless.screen === false && /async function pipelessServer\(\)/.test(mainNow) && /stale: async \(asked\) => BUNDLED && \(await olderServer\(asked\) \|\| await unprovenServer\(asked\) \|\| await pipelessServer\(\)\)/.test(mainNow) && /const kept = conf\.runtime\?\.keep === true \|\| conf\.runtime\?\.name === 'herdr'/.test(mainNow) && /get\('\/api\/system\/busy'\)/.test(mainNow) && /a relaunch of the app alone can't keep the server for Screen Recording/.test(mainNow), 'a server without the pipe to its screen tools: Restart Bridge AI to finish; started again by the relaunched app only when nothing it runs would be cut (below), else left and said', j?.pipeless)
  // An older build's server found running (olderServer, main.js), run as written with stand-ins around
  // it: one that doesn't say in time what it is isn't older; one that is older is ended only once it
  // has said what it's running, or, when it can't be asked, with no meeting recording on disk.
  {
    const lines = mainNow.split('\n')
    const fn = (name) => { const a = lines.findIndex((l) => l.startsWith(`async function ${name}(`) || l.startsWith(`function ${name}(`)); return lines.slice(a, lines.findIndex((l, i) => i > a && l === '}') + 1).join('\n') }
    const code = `let olderAgain = null\n${['olderServer', 'cutByEnding', 'recordingOnDisk'].map(fn).join('\n')}`
    const run = async ({ theirs, proven = 'ok', busy, status = 200, meeting, asked = false, endsWithIt = false }) => {
      const data = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-stale-'))
      if (meeting) { fs.mkdirSync(path.join(data, 'meetings', 'm1'), { recursive: true }); fs.writeFileSync(path.join(data, 'meetings', 'm1', 'meeting.json'), JSON.stringify({ id: 'm1', status: meeting })) }
      const logs = []
      const env = {
        ROOT, DATA: data, fs, path, URL_BASE: 'http://127.0.0.1:1', quitting: false,
        app: { getVersion: () => '9.9.9' }, whoAnswers: async () => theirs, pidFile: () => 4242, bundledServer: (pid) => pid === 4242, agentsEndWithIt: () => endsWithIt,
        proveServer: async () => proven === 'ok', gate: { wrong: () => proven === 'wrong' },
        fetch: async () => { if (busy === 'timeout') throw new Error('timeout'); return { ok: status === 200, status, json: async () => busy } },
        AbortSignal: { timeout: () => null }, desktopLog: (l) => logs.push(l), setTimeout: () => ({ unref() {} }), clearTimeout: () => {},
        connect: async () => {},
      }
      // eslint-disable-next-line no-new-func
      const ended = await new Function(...Object.keys(env), `${code}\nreturn olderServer`)(...Object.values(env))(asked)
      fs.rmSync(data, { recursive: true, force: true })
      return { ended: ended === true, left: ended === false, said: logs[0] || '' }
    }
    const older = { bundled: true, version: '3.29.0', build: 'x' }
    const idle = { agents: 0, meeting: false, dictation: false, jobs: { tools: 0, exports: 0 } }
    const r = {
      slow: await run({ theirs: null, busy: idle }),
      same: await run({ theirs: { bundled: true, version: '9.9.9', build: JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).bridgeBuild || null }, busy: idle }),
      older: await run({ theirs: older, busy: idle }),
      agents: await run({ theirs: older, busy: { ...idle, agents: 2 } }),
      recording: await run({ theirs: older, busy: { ...idle, meeting: true } }),
      exporting: await run({ theirs: older, busy: { ...idle, jobs: { tools: 0, exports: 1 } } }),
      silent: await run({ theirs: older, busy: 'timeout' }),
      unproven: await run({ theirs: older, proven: 'slow', busy: idle }),
      before: await run({ theirs: older, status: 404 }),
      beforeRecording: await run({ theirs: older, status: 404, meeting: 'recording' }),
      noKeys: await run({ theirs: older, proven: 'wrong' }),
      noKeysPaused: await run({ theirs: older, proven: 'wrong', meeting: 'paused' }),
      noKeysDone: await run({ theirs: older, proven: 'wrong', meeting: 'done' }),
      asked: await run({ theirs: older, busy: { ...idle, meeting: true }, asked: true }),
      noKeysAgents: await run({ theirs: older, proven: 'wrong', endsWithIt: true }),
    }
    const ends = ['older', 'agents', 'before', 'noKeys', 'noKeysDone', 'asked']
    ok(Object.entries(r).every(([k, x]) => (ends.includes(k) ? x.ended : x.left)) && r.slow.said === '' && /a meeting recording/.test(r.recording.said) && /exports 1/.test(r.exporting.said) && /didn't say in time/.test(r.silent.said), 'an older build\'s server found running: ended only once it has said what it runs and nothing would be cut; one that\'s only slow to answer, or has a meeting recording, is left, and why is written down', r)
  }
  // Re-check LOW-4: pipelessServer (main.js), run as written with stand-ins around it: it has a
  // pipeless server started again (serverkeep.js does it: server-keep.mjs) only when nothing at all would be cut, or when your
  // agents carry on through it and nothing else runs; anything not answered in time counts as busy.
  {
    const lines = mainNow.split('\n')
    const a = lines.findIndex((l) => l.startsWith('async function pipelessServer('))
    const b = lines.findIndex((l, i) => i > a && l === '}')
    const code = lines.slice(a, b + 1).join('\n')
    const run = async (o) => {
      const logs = []
      const env = {
        IS_MAC: true, BUNDLED: true, SECOND_COPY: false, keep: { child: o.child ?? null },
        serverProven: () => o.proven ?? true, pidFile: () => 4242, bundledServer: (pid) => (o.bundled ?? true) && pid === 4242, URL_BASE: 'http://127.0.0.1:1',
        fetch: async (u) => { const r = o.answers?.[new URL(u).pathname]; if (r === 'timeout') throw new Error('timeout'); if (r === undefined) return { ok: false, json: async () => null }; return { ok: true, json: async () => r } },
        AbortSignal: { timeout: () => null }, desktopLog: (l) => logs.push(l),
      }
      // eslint-disable-next-line no-new-func
      const restarted = await new Function(...Object.keys(env), `${code}\nreturn pipelessServer`)(...Object.values(env))()
      return { restarted, log: logs[0] || '' }
    }
    const idle = { tools: 0, smaller: 0, exports: 0, copies: 0 }
    const keepOn = { runtime: { name: 'builtin', keep: true } }
    const keepOff = { runtime: { name: 'builtin', keep: false } }
    const busy = (o = {}) => ({ agents: 0, meeting: false, dictation: false, jobs: { ...idle }, ...o })
    const r = {
      keepOnAgent: await run({ answers: { '/api/config': keepOn, '/api/system/busy': busy({ agents: 2 }) } }),
      herdrAgent: await run({ answers: { '/api/config': { runtime: { name: 'herdr' } }, '/api/system/busy': busy({ agents: 1 }) } }),
      keepOffAgent: await run({ answers: { '/api/config': keepOff, '/api/system/busy': busy({ agents: 1 }) } }),
      keepOffIdle: await run({ answers: { '/api/config': keepOff, '/api/system/busy': busy() } }),
      longJob: await run({ answers: { '/api/config': keepOn, '/api/system/busy': busy({ jobs: { ...idle, smaller: 1 } }) } }),
      exporting: await run({ answers: { '/api/config': keepOn, '/api/system/busy': busy({ jobs: { ...idle, exports: 1 } }) } }),
      copying: await run({ answers: { '/api/config': keepOn, '/api/system/busy': busy({ jobs: { ...idle, copies: 2 } }) } }),
      meeting: await run({ answers: { '/api/config': keepOn, '/api/system/busy': busy({ meeting: true }) } }),
      busyTimeout: await run({ answers: { '/api/config': keepOff, '/api/system/busy': 'timeout' } }),
      busyRefused: await run({ answers: { '/api/config': keepOff } }),
      configTimeout: await run({ answers: { '/api/config': 'timeout', '/api/system/busy': busy() } }),
      agentsUnknown: await run({ answers: { '/api/config': keepOn, '/api/system/busy': busy({ agents: null }) } }),
      notProven: await run({ proven: false, answers: { '/api/config': keepOn, '/api/system/busy': busy() } }),
      startedHere: await run({ child: { pid: 4242 }, answers: { '/api/config': keepOn, '/api/system/busy': busy() } }),
    }
    const restarted = Object.entries(r).filter(([, x]) => x.restarted).map(([k]) => k).join()
    ok(restarted === 'keepOnAgent,herdrAgent,keepOffIdle' && /Make Smaller|smaller 1/.test(r.longJob.log) && /exports 1/.test(r.exporting.log) && /copies 2/.test(r.copying.log) && /a meeting recording/.test(r.meeting.log) && /didn't say in time/.test(r.busyTimeout.log) && /didn't say in time/.test(r.busyRefused.log) && /didn't say in time/.test(r.configTimeout.log) && /couldn't say whether agents are working/.test(r.agentsUnknown.log) && /with Keep agents running off/.test(r.keepOffAgent.log), 'a server without its screen tools\' pipe, started again only when nothing would be cut (or your agents carry on and nothing else runs): a long job (Make Smaller, an export, a copy), a meeting, agents with Keep agents running off, or anything not answered in time leaves it, said in the log', { restarted, r })
  }
  // LOW-2: only macOS's refusal reads as "Restart to finish"; any other ScreenCaptureKit failure says nothing.
  const cv = grantsLib.captureVerdict
  const verdicts = typeof cv === 'function' ? [cv({ screens: [{ id: 'screen:1' }] }).v, cv({ error: 'not-allowed' }).v, cv({ error: 'failed', why: 'SCStreamErrorDomain -3801: The user declined TCCs for application, window, display capture' }).v, cv({ error: 'failed', why: 'SCStreamErrorDomain -3812 (no display)' }).v, cv({ error: 'failed', why: 'SCStreamErrorDomain -3812 (no display)' }).why, cv(null).v] : null
  ok(verdicts && verdicts[0] === true && verdicts[1] === false && verdicts[2] === false && verdicts[3] === null && /-3812/.test(verdicts[4]) && verdicts[5] === null && /const \{ v, why \} = ownGrants\.captureVerdict\(j\)/.test(mainNow), 'the capture test: only macOS\'s refusal (not-allowed, or the user declined: -3801) is "not yet"; any other failure says nothing (and its reason goes in the log)', verdicts)
  // INFO-1: in agentNeeds, the app's reading is waited for before any check, so none is of a moment past.
  const remoteSrc = fs.readFileSync(path.join(ROOT, 'server', 'remote.js'), 'utf8')
  const needsSrc = remoteSrc.slice(remoteSrc.indexOf('async function agentNeeds('), remoteSrc.indexOf('async function agentSetup('))
  ok(needsSrc.indexOf('await ownGrants(') > 0 && needsSrc.indexOf('await ownGrants(') < needsSrc.indexOf('heldForAgent()') && (needsSrc.match(/await ownGrants\(/g) || []).length === 1, 'agentNeeds reads the app\'s answer first, then checks an agent holding the screen (no wait after the check)', null)
  // INFO-2: the tests' stand-in for the app's reading is read only in a test run.
  const gfile = path.join(unit, 'grants.json')
  fs.writeFileSync(gfile, JSON.stringify({ screen: true, accessibility: true }))
  const gscript = path.join(unit, 'g.mjs')
  fs.writeFileSync(gscript, `const m = await import(${JSON.stringify(path.join(ROOT, 'server', 'screenhelper.js'))}); console.log(JSON.stringify(await m.grants({ fresh: true }))); process.exit(0)`)
  const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'BRIDGE_FIX_DRYRUN' && k !== 'BRIDGE_SCREEN_FD'))
  const outside = spawnSync(process.execPath, [gscript], { env: { ...baseEnv, BRIDGE_HOME: path.join(unit, 'home'), BRIDGE_TEST_GRANTS: gfile }, encoding: 'utf8', timeout: 20000 })
  const inside = spawnSync(process.execPath, [gscript], { env: { ...baseEnv, BRIDGE_HOME: path.join(unit, 'home'), BRIDGE_TEST_GRANTS: gfile, BRIDGE_FIX_DRYRUN: '1' }, encoding: 'utf8', timeout: 20000 })
  ok(String(outside.stdout).trim().split('\n').pop() === 'null' && JSON.parse(String(inside.stdout).trim().split('\n').pop() || 'null')?.screen === true, 'BRIDGE_TEST_GRANTS is read only in a test run (BRIDGE_FIX_DRYRUN): anywhere else it says nothing', { outside: outside.stdout, inside: inside.stdout })
  // The app's side: the reading is own-access's (a new process), with usable from a real capture test
  // as Bridge AI's own (bridgecapture list, a second at most), passed along the pipe and to the panel.
  const mainSrc = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
  ok(/bridgeScreen\.run\('bridgecapture', \['list'\], \{ timeout: 1000,/.test(mainSrc) && /if \(out\?\.screen === true\) \{ const u = await screenUsable\(\); if \(typeof u === 'boolean'\) out\.usable = u \}/.test(mainSrc), 'in the app: Screen Recording on is checked by a real capture test as Bridge AI\'s own (a second at most), never shown', null)
  const hs = lib.create({ bin: () => null, platform: 'darwin', toolFile: (n) => path.join(DIR, 'nowhere', n), oneApp: true, ownStatus: async () => ({ screen: true, accessibility: true, post: true, listen: false, usable: false }) })
  const st = await hs.status({ fresh: true })
  const perms = require(path.join(ROOT, 'desktop', 'permissions.js'))
  const pm = perms.create({ platform: 'darwin', systemPreferences: { getMediaAccessStatus: () => 'granted', isTrustedAccessibilityClient: () => true }, openExternal: async () => {}, tccutil: async () => {}, bundleId: () => 'dev.bridge-ai.app', helper: hs, paste: () => true })
  ok(st?.screen === true && st.usable === false && await pm.status('screen') === 'restart' && await pm.status('accessibility') === 'ok', 'usable passed along: the panel\'s Screen Recording row is On after a restart (with Restart Bridge AI), Accessibility on', st)
  const srvSrc = fs.readFileSync(path.join(ROOT, 'server', 'screenhelper.js'), 'utf8')
  ok(/export async function grants\(\{ fresh = false \} = \{\}\)/.test(srvSrc) && /const m = await ask\(\{ t: 'status', fresh \}\)/.test(srvSrc) && /grants: \(o\) => \(IS_MAC \? appGrants\(o\) : Promise\.resolve\(null\)\)/.test(fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8')), 'the server asks the app (its pipe) for the one reading', null)
} catch (e) { ok(false, `one reading crashed: ${e.stack}`) }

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
  ok(/if \(appStateIs \|\| !BUNDLED \|\| !IS_MAC \|\| SECOND_COPY \|\| !rootOk\) return appStateIs/.test(src) && /Date\.now\(\) - APP_STARTED > 2 \* 60_000/.test(src) && /userData: app\.getPath\('userData'\)/.test(src), 'in the app: a second copy never makes or writes one; its copy not as built or no state, all handed; not checked yet, no app\'s-own run; out of reach two minutes, damaged; sealed for this data folder and profile')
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
  ok(/askOwn = async \(what\) => \(what === 'accessibility' \|\| what === 'post' \? !!systemPreferences\.isTrustedAccessibilityClient\(true\) : null\)/.test(desk) && !/askForMediaAccess\('screen'\)/.test(desk) && (desk.match(/isTrustedAccessibilityClient\(true\)/g) || []).length === 1, 'one app: Accessibility asked for as Bridge AI itself, in one place (askOwn), only when something asks; Screen Recording by its own tool')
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
  ok(/oneApp: IS_MAC_APP,/.test(main) && /ownStatus: \(o\) => \(SECOND_COPY \? null : ownStatus\(o\)\)/.test(main) && /askOwn: \(what\) => askOwn\(what\)/.test(main) && /onTrouble: \(st\) => screenTrouble\(st\)/.test(main) && !/Finish setting up Bridge AI Screen|Bridge AI Screen keeps stopping/.test(main), 'one app in the app: every tool as Bridge AI\'s own, read and asked for as Bridge AI; the helper\'s troubles said in the log only', null)
  // Direct macOS prompts + non-flaky fallback tile (desktop/tile.js, main.js, askapp.js, bridgescreen.swift).
  {
    const tile = require(path.join(ROOT, 'desktop', 'tile.js'))
    const st = tile.steps('Bridge AI')
    ok(!st.screen.drag && st.screen.dragFallback && st.accessibility.dragFallback && st['input-monitoring'].dragFallback && !st.screen.screen && /turn on Bridge AI$/.test(st.screen.text) && /Turn on Bridge AI in the list above/.test(st.accessibility.text) && !JSON.stringify(st).includes('Bridge AI Screen') && st.audio.dragFallback && !st.audio.drag && st['full-disk'].drag && !st.microphone.drag && !st.microphone.dragFallback, 'tile steps: Screen Recording, Accessibility and Input Monitoring are Bridge AI\'s, in the list after macOS\'s question, with a collapsed drag fallback; Full Disk Access opens with drag; the rest have no drag', st)
    const screenHtml = tile.html({ name: 'Bridge AI Screen', step: st.audio, iconDataUrl: 'data:image/png;base64,AA==' })
    const helperHtml = tile.html({ name: 'Bridge AI', step: st.screen, iconDataUrl: 'data:image/png;base64,AA==' })
    const fdHtml = tile.html({ name: 'Bridge AI', step: st['full-disk'], iconDataUrl: 'data:image/png;base64,AA==' })
    const micHtml = tile.html({ name: 'Bridge AI', step: st.microphone, iconDataUrl: 'data:image/png;base64,AA==' })
    ok(/id="fallback" hidden/.test(screenHtml) && /Not in the list\?/.test(screenHtml) && /id="drag" draggable="true"/.test(screenHtml) && /Show in Finder/.test(screenHtml) && !/keyframes nudge/.test(screenHtml) && /\.fallback \{ -webkit-app-region: no-drag;/.test(screenHtml) && /\.drag-chip \{ -webkit-app-region: no-drag;/.test(screenHtml), 'audio tile: drag fallback starts collapsed behind "Not in the list?", with a steady no-drag chip (no bounce animation, no window-drag overlap) and Show in Finder')
    ok(/id="fallback" hidden/.test(helperHtml) && /Not in the list\?/.test(helperHtml) && /id="drag" draggable="true"/.test(helperHtml), 'Screen Recording\'s tile: Bridge AI\'s own, the drag a collapsed fallback')
    ok(/id="fallback">/.test(fdHtml) && !/id="fallback" hidden/.test(fdHtml) && /Show in Finder/.test(fdHtml), 'Full Disk Access tile: drag chip and Show in Finder open from the start')
    ok(!/id="drag"/.test(micHtml) && !/id="more"/.test(micHtml) && !/id="finder"/.test(micHtml), 'non-drag tile (Microphone): no drag chip, no fallback toggle, no Finder button')
    const rb = tile.resizedBounds({ x: 100, y: 700, width: 440, height: 102 }, 168, { x: 0, y: 25, width: 1440, height: 875 })
    ok(rb.height === 168 && rb.y === 634 && rb.x === 100 && rb.width === 440, 'expanding the tile fallback keeps its bottom edge anchored on screen', rb)
    const swift = src('native/bridgescreen.swift')
    const plist = src('native/bridgescreen.plist')
    ok(/import ScreenCaptureKit/.test(swift) && /func askScreen\(\)/.test(swift) && /SCShareableContent\.excludingDesktopWindows/.test(swift) && /NSScreenCaptureUsageDescription/.test(plist) && /NSAudioCaptureUsageDescription/.test(plist), 'Bridge AI Screen asks macOS via CoreGraphics + ScreenCaptureKit with friendly Info.plist usage descriptions')
    ok(/\.\.\.PANEL, frame: false/.test(main) && /PANEL = MAC \? \{ type: 'panel' \}/.test(src('desktop/overapps.js')) && /fs\.realpathSync\(which\)/.test(main) && /const which = BUNDLE\n/.test(main) && /allowScreen: \(\) => \{ perms\.ask\('screen'\)\.catch\(\(\) => \{\}\) \}/.test(main) && /ipc\.on\('bridge:tile-reveal'/.test(main) && /ipc\.on\('bridge:tile-resize'/.test(main), 'main.js: non-activating panel tile of Bridge AI\'s own app, canonical path, Remote Screen\'s Allow asks as Bridge AI, and reveal/resize fallback channels')
  }
  ok(/looks: callLooks/.test(main) && /if \(!callApps\.length \|\| !ids\.every\(\(id\) => !!nameOf\(id\) && callApps\.includes\(nameOf\(id\)\)\)\) return false/.test(main) && /return window != null && !!callWindow && window === callWindow\.id && ids\.every\(\(id\) => nameOf\(id\) === callWindow\.app\)/.test(main) && /pick: \(ids\) => recordingConfirmed\(\) && ids\.length > 0 && serverSaid\.recording\.callApps\.length > 0 && ids\.every\(\(id\) => isBrowser\(id\)/.test(main) && /titles: \(ids\) => ids\.length > 0 && !ids\.some\(isBrowser\)/.test(main) && /callWindow: cw && typeof cw\.app === 'string'/.test(main) && /Date\.now\(\) - callLookAt\.at < 20_000/.test(main) && /recording: \(on, o\) => ipcRenderer\.invoke\('bridge:recording', !!on, o && typeof o\.id === 'string' \? \{ id: o\.id, title: typeof o\.title === 'string' \? o\.title\.slice\(0, 300\) : '' \} : null\)/.test(src('desktop/preload.js')) && /ipc\.handle\('bridge:call-look'/.test(main) && /callLook: \(app\) =>/.test(src('desktop/preload.js')) && /window\.bridgeApp\?\.callLook\?\./.test(src('src/components/meetings/callevent.js')), 'what the server may look at on a call\'s window is the app\'s to say: only while the server (its own checked code) says the meeting one of the app\'s windows records is recording with that call app as it found it, or the app\'s window just asked about a call it found; never a browser, never with no call app; the screen too, only for that meeting')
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
