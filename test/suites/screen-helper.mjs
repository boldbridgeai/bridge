// Bridge AI Screen: the helper app inside Bridge AI that alone holds Screen Recording, Accessibility
// and Input Monitoring on a Mac, so the agents Bridge AI starts (which macOS counts as Bridge AI's)
// never have them (native/bridgescreen.swift, desktop/screenhelper.js, server/screenhelper.js,
// desktop/owngrants.js). Nothing here asks macOS anything or looks at the screen: no permission
// question can come up, and every picture is bridgecapture's made-up one (--test).
//   The app's side, with a stand-in helper (stand-ins/bridgescreen.cjs, any computer): its words,
//   a tool run through it and stopped, what it refuses, a helper that crashes, won't take the app
//   as its own, or can't be its own, said as such; the server's pipe through the app (a Mac):
//   the server's tools run through it, under channels of the app's own, gone with the server, the
//   pipe nowhere in the environment or in a program the server starts, and a server inside the app
//   without it running nothing at all (never as Bridge AI).
//   The real helper, built here (a Mac with Xcode's tools): its app (its own bundle id, ad hoc
//   with the hardened runtime, both chips, no Dock icon); a test build's words, its tools and
//   nothing else (screencapture only as the picker, never run here), the environment its tools get,
//   its own responsible process however macOS makes it so (in place, as a child, or not at all:
//   then it doesn't run), gone with the app that started it; and a release build refusing a
//   program that isn't the Bridge AI app, with none of the test build's ways in.
//   The screen as pictures (desktop/remote.js on a Mac): screens and windows listed and a screen's
//   pictures handed to a page through the helper, at most two on their way, never Chromium's capture
//   as Bridge AI, nor Bridge AI's own Accessibility (permissions.js, screenpick.js, dictation.js).
//   Bridge AI's own permissions (owngrants.js): taken off it the first time, said when it had any,
//   and again whenever one comes back.
//   The built app (after-pack.js, sign.js, stage.js, smoke.js, release.yml): the helper in
//   Contents/Helpers with the app's id, version and icon, signed apart, hardened, with nothing extra.
import fs from 'node:fs'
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
// stdin, says bye on stderr and exits 3 (or waits, with "wait"); callwatch answers "screen"; env says
// its environment. As .cjs for the stand-in helper, as programs (a line of shell) for the real one.
const TOOLS = path.join(DIR, 'tools')
fs.mkdirSync(TOOLS)
const scripts = {
  bridgekeys: `const a = process.argv.slice(2); console.log('args: ' + a.join(' ')); if (a[0] === 'wait') { setInterval(() => {}, 1000); return } let b = ''; process.stdin.on('data', (d) => { b += d; for (let i = b.indexOf('\\n'); i >= 0; i = b.indexOf('\\n')) { console.log('got ' + b.slice(0, i)); b = b.slice(i + 1) } }); process.stdin.on('end', () => { process.stderr.write('bye\\n'); process.exit(3) })`,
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
    await until(() => !alive(held.pid), 3000, 50)
    ok(await h.start() === true && h.state().pid !== first, 'and it\'s started again the next time it\'s needed', h.state())
    h.stop()
    // A helper that keeps crashing: three tries in a minute, then said, and not tried again meanwhile.
    const crash = lib.create({ bin: () => standInBin('crash'), platform: 'darwin' })
    const tries = [await crash.start(), await crash.start(), await crash.start(), await crash.start()]
    ok(tries.every((v) => v === false) && crash.state().error === 'crashed' && /stopped by itself/.test(crash.state().why), 'a helper that keeps stopping: tried three times in a minute, then said', crash.state())
    // One that won't take this program as its app (as a release build does), or can't be its own.
    const stranger = lib.create({ bin: () => standInBin('parent'), platform: 'darwin' })
    ok(await stranger.start() === false && stranger.state().error === 'parent' && /didn't take this copy of Bridge AI/.test(stranger.state().why), 'one that doesn\'t take the app that started it as Bridge AI: nothing runs, and that\'s said', stranger.state())
    const notOwn = lib.create({ bin: () => standInBin('not-own'), platform: 'darwin' })
    ok(await notOwn.start() === false && notOwn.state().error === 'not-own' && /didn't let Bridge AI Screen run apart from Bridge AI/.test(notOwn.state().why), 'one macOS won\'t let be its own responsible process: it doesn\'t run (never with Bridge AI\'s permissions), and that\'s said', notOwn.state())
    const silent = lib.create({ bin: () => standInBin('silent'), platform: 'darwin', readyMs: 800 })
    ok(await silent.start() === false && silent.state().error === 'failed', 'one that never says it\'s ready: given up on, said', silent.state())
  } catch (e) { ok(false, `the app's side crashed: ${e.stack}`) }
}

// ---------- the server's pipe, through the app ----------
// Which descriptors past stdio a shell started from there has open.
const FD_PROBE = 'for f in 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25; do if { true >&$f; } 2>/dev/null; then printf "%s," $f; fi; done'
// The server (server/screenhelper.js, in a program of its own here) with fd 4, the other end in the
// app's relay to a stand-in helper.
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
out.status = await m.screenStatus()
const fds = spawnSync('/bin/sh', ['-c', ${JSON.stringify(FD_PROBE)}], { encoding: 'utf8' }).stdout
out.childFds = fds
out.childEnv = spawnSync('/usr/bin/env', [], { encoding: 'utf8' }).stdout.includes('BRIDGE_SCREEN_FD')
const long = m.spawnTool('bridgekeys', ['wait'], { direct: '/nowhere' })
await new Promise((r) => long.on('spawn', r))
out.longPid = long.pid
`)
    const child = spawn(process.execPath, [f], { stdio: ['ignore', 'pipe', 'inherit', 'ignore', 'pipe'], env: { ...process.env, BRIDGE_SCREEN_FD: '4' } })
    h.relay(child.stdio[4])
    const res = await text(child)
    let j = null
    try { j = JSON.parse(res.out.trim().split('\n').pop()) } catch { /* below */ }
    ok(j?.had === '4' && j.left === null && j.via === 'relay', 'the server takes the pipe over as it loads, and it\'s gone from its environment', j)
    ok(j?.screen?.stdout?.trim() === '{"allowed":true}' && !j.screen.err, 'a tool the server runs (callwatch screen) runs through the app, as Bridge AI Screen\'s, never its own file', j?.screen)
    ok(j?.refused?.err && j.refused.stdout === '', 'anything but the four tools: refused, nothing run', j?.refused)
    ok(j?.status?.screen === true && j.status.accessibility === true, 'what macOS lets Bridge AI Screen do, asked through the app', j?.status)
    // (What the same look finds in a program started by one with no pipe at all: the shell's own.)
    const base = spawnSync(process.execPath, ['-e', `process.stdout.write(require('node:child_process').spawnSync('/bin/sh', ['-c', ${JSON.stringify(FD_PROBE)}], { encoding: 'utf8' }).stdout)`], { encoding: 'utf8' }).stdout
    ok(typeof j?.childFds === 'string' && j.childFds === base && j.childEnv === false, 'no program the server starts has the pipe, nor its number', { fds: j?.childFds, base, env: j?.childEnv })
    ok(Number.isInteger(j?.longPid) && !!(await until(() => !alive(j.longPid), 5000, 100)), 'the server gone (its pipe closed): whatever it ran through the app is stopped', j?.longPid)
    ok(alive(mine.pid), 'and the app\'s own tools carry on (their channels are the app\'s own)')
    mine.kill('SIGKILL')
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
  const cap = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'calltap.js'), nb, '--only', 'bridgecapture', '--strict'], { encoding: 'utf8' })
  const appDir = path.join(nb, 'Bridge AI Screen.app')
  const exe = path.join(appDir, 'Contents', 'MacOS', 'Bridge AI Screen')
  const plist = (k) => spawnSync('plutil', ['-extract', k, 'raw', '-o', '-', path.join(appDir, 'Contents', 'Info.plist')], { encoding: 'utf8' }).stdout.trim()
  const sig = spawnSync('codesign', ['-dv', appDir], { encoding: 'utf8' }).stderr
  const archs = fs.existsSync(exe) ? spawnSync('lipo', ['-archs', exe], { encoding: 'utf8' }).stdout.trim() : ''
  ok(built.status === 0 && cap.status === 0 && fs.existsSync(exe) && plist('CFBundleIdentifier') === 'dev.bridge-ai.app.screen' && plist('CFBundleExecutable') === 'Bridge AI Screen' && plist('LSUIElement') === 'true' && /arm64/.test(archs) && /x86_64/.test(archs), 'Bridge AI Screen.app builds: an app of its own (dev.bridge-ai.app.screen), no Dock icon, for Apple silicon and Intel', { built: built.stdout + built.stderr, archs })
  ok(/Identifier=dev\.bridge-ai\.app\.screen/.test(sig) && /flags=0x[0-9a-f]*\(adhoc,runtime\)/.test(sig) && /Format=app bundle/.test(sig), 'signed as an app here (ad hoc), with the hardened runtime', sig)
  // Its tools: the stand-ins, and bridgecapture always made up (--test: it never looks at the screen).
  const realTools = path.join(DIR, 'real-tools')
  fs.mkdirSync(realTools, { recursive: true })
  for (const name of Object.keys(scripts)) fs.copyFileSync(path.join(TOOLS, name), path.join(realTools, name))
  for (const name of Object.keys(scripts)) fs.chmodSync(path.join(realTools, name), 0o755)
  fs.writeFileSync(path.join(realTools, 'bridgecapture'), `#!/bin/sh\nexec "${path.join(nb, 'bridgecapture')}" "$@" --test\n`, { mode: 0o755 })
  const env0 = { ...process.env }
  process.env.BRIDGESCREEN_TOOLS = realTools
  process.env.SCREEN_HELPER_TEST_SECRET = 'not for the tools'
  try {
    const h = lib.create({ bin: () => exe, platform: 'darwin' })
    ok(await h.start() === true && h.state().ready && ['already', 'exec', 'child'].includes(h.state().how), 'the test build starts: ready, its own responsible process (macOS\'s responsibility_spawnattrs_setdisclaim)', h.state())
    const st = await h.status()
    ok(st?.screen === true && st.accessibility === true && st.listen === false, 'status: the test build\'s stand-in answers (it never looks at this Mac\'s own)', st)
    const c = h.spawn('bridgekeys', ['paste', '--pid', '7'])
    const got = text(c)
    const err = []
    c.stderr.on('data', (d) => err.push(String(d)))
    c.stdin.end('one\ntwo\n')
    const r = await got
    ok(r.out === 'args: paste --pid 7\ngot one\ngot two\n' && err.join('') === 'bye\n' && r.code === 3, 'a tool through the real helper: arguments, stdin, stdout, stderr and exit', { r, err })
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
    const raw = async (m) => {
      const p = spawn(exe, [], { stdio: ['pipe', 'pipe', 'ignore'] })
      const lines = []
      let b = ''
      p.stdout.on('data', (d) => { b += d; for (let i = b.indexOf('\n'); i >= 0; i = b.indexOf('\n')) { lines.push(JSON.parse(b.slice(0, i))); b = b.slice(i + 1) } })
      await until(() => lines.length, 5000, 50)
      for (const x of m) p.stdin.write(`${typeof x === 'string' ? x : JSON.stringify(x)}\n`)
      await until(() => lines.length > m.length, 5000, 50)
      p.stdin.end()
      await new Promise((rs) => p.on('close', rs))
      return lines.slice(1)
    }
    const no = await raw([
      { t: 'spawn', ch: 1, tool: 'sh', args: [] },
      { t: 'spawn', ch: 2, tool: '../real-tools/bridgekeys', args: [] },
      { t: 'spawn', ch: 3, tool: 'screencapture', args: ['-x', '/tmp/whole-screen.png'] },
      { t: 'spawn', ch: 4, tool: 'screencapture', args: ['-i', '-c'] },
      { t: 'spawn', ch: 5, tool: 'screencapture', args: ['-i', '-x', 'relative.png'] },
      { t: 'spawn', ch: 6, tool: 'screencapture', args: ['-i', '-l', '42', '/tmp/a-window.png'] },
      { t: 'spawn', ch: 7, tool: 'bridgekeys', args: [7] },
      'not json',
      { t: 'whatever' },
    ])
    const errs = no.filter((x) => x.t === 'spawn-error').map((x) => x.ch).join()
    ok(errs === '1,2,3,4,5,6,7' && no.some((x) => x.t === 'bad' && /JSON/.test(x.why)) && no.some((x) => x.t === 'bad' && /unknown/.test(x.why)) && !no.some((x) => x.t === 'spawned'), 'the helper itself refuses: any other program or a path, macOS\'s screencapture but as the picker you drag on (no whole screen, no window, no clipboard, a file named whole), arguments that aren\'t text, and what isn\'t its words', no)
    // Gone with its stdin (the app let it go), and its tools with it.
    const waiting = h.spawn('bridgekeys', ['wait'])
    await until(() => waiting.pid, 5000, 50)
    const hp = h.state().pid
    h.stop()
    ok(!!(await until(() => !alive(hp) && !alive(waiting.pid), 5000, 100)), 'the app lets it go: it exits, and its tools with it')
    // Gone with the app that started it: an app (a program here) that goes away without a word.
    const mid = spawn(process.execPath, ['-e', `const c = require('child_process').spawn(${JSON.stringify(exe)}, [], { stdio: ['pipe', 'pipe', 'ignore'] }); c.stdout.once('data', () => console.log(c.pid)); setInterval(() => {}, 1000)`], { stdio: ['ignore', 'pipe', 'ignore'] })
    const midPid = await new Promise((resolve) => mid.stdout.once('data', (d) => resolve(Number(String(d).trim()))))
    process.kill(mid.pid, 'SIGKILL')
    ok(Number.isInteger(midPid) && !!(await until(() => !alive(midPid), 5000, 100)), 'the app that started it gone (killed, its pipe left open by nobody): it exits within a few seconds', midPid)
    // Its own responsible process however macOS makes it so; never runs otherwise.
    for (const [own, how] of [['exec', 'exec'], ['child', 'child']]) {
      process.env.BRIDGESCREEN_TEST_OWN = own
      const x = lib.create({ bin: () => exe, platform: 'darwin' })
      const okx = await x.start()
      const echo = okx ? await x.run('callwatch', ['screen']) : null
      ok(okx && x.state().how === how && echo?.stdout.trim() === '{"allowed":true}', `its own once ${how === 'exec' ? 'run again in place with macOS\'s setting' : 'run as a child of its own with it (in place didn\'t do it)'}: ready, and its tools run`, { st: x.state(), echo })
      x.stop()
    }
    process.env.BRIDGESCREEN_TEST_OWN = 'never'
    const never = lib.create({ bin: () => exe, platform: 'darwin' })
    ok(await never.start() === false && never.state().error === 'not-own', 'never its own (macOS didn\'t take the setting): it doesn\'t run at all, rather than as Bridge AI\'s', never.state())
    delete process.env.BRIDGESCREEN_TEST_OWN

    // The screen as pictures, through it (desktop/remote.js, a Mac with this helper): listed, a
    // still of each screen, and a screen's pictures to the page that asked, at most two on their way.
    const remoteLib = require(path.join(ROOT, 'desktop', 'remote.js'))
    const hr = lib.create({ bin: () => exe, platform: 'darwin' })
    const captured = []
    const own = []
    const handlers = {}
    const ipc = { handle: (n, fn) => { handlers[n] = fn }, on: (n, fn) => { handlers[n] = fn } }
    const displays = [{ id: 1, label: 'Built-in Retina Display', internal: true, scaleFactor: 2, size: { width: 1280, height: 800 }, bounds: { x: 0, y: 0, width: 1280, height: 800 } }, { id: 2, label: 'LG UltraFine', scaleFactor: 1, size: { width: 1920, height: 1080 }, bounds: { x: 1280, y: 0, width: 1920, height: 1080 } }]
    const rem = remoteLib.create({
      BrowserWindow: class {}, nativeTheme: {}, URL_BASE: 'http://127.0.0.1:9', preload: '', fetch: async () => ({}), platform: 'darwin', keyFor: () => null,
      desktopCapturer: { getSources: async (o) => { captured.push(o); return [] } },
      systemPreferences: { getMediaAccessStatus: (k) => { own.push(k); return 'granted' }, isTrustedAccessibilityClient: () => { own.push('ax'); return true } },
      screen: { getAllDisplays: () => displays, getPrimaryDisplay: () => displays[0] },
      session: {}, helper: hr, ipc, listMs: 8000,
    })
    const s = await rem.sources()
    ok(s.permission === 'ok' && s.sources.length === 3 && s.sources[0].id === 'screen:1' && s.sources[0].name === 'Built-in Retina Display' && s.sources[0].w === 2560 && s.sources[0].primary && s.sources[1].name === 'LG UltraFine' && s.sources[2].kind === 'window' && s.sources[2].name === 'Test Window', 'the screens and windows, from Bridge AI Screen: each screen by its display\'s name, at its pixels', s)
    const th = await rem.thumbs()
    ok(th.length === 2 && th.every((x) => /^data:image\/jpeg;base64,\/9j\//.test(x.data)), 'a still of each screen, as a JPEG', th.map((x) => x.id))
    const sent = []
    const wc = { sent, on() {}, removeListener() {}, isDestroyed: () => false, send: (ch, m) => sent.push({ ch, m }) }
    const started = await handlers['bridge:remote-stream']({ sender: wc }, { id: 'screen:1', w: 640, h: 400, fps: 10 })
    await until(() => sent.length >= 2, 5000, 50)
    await sleep(500)
    const frames = sent.filter((x) => x.ch === 'bridge:remote-frame')
    ok(started?.sid && started.w > 0 && frames.length === 2 && frames.every((x) => x.m.sid === started.sid && x.m.w > 0 && x.m.data[0] === 0xff && x.m.data[1] === 0xd8), 'a screen\'s pictures, as JPEGs, to the page that asked: two on their way, then it waits for the page', { started, frames: frames.length })
    handlers['bridge:remote-frame-done']({ sender: wc }, started.sid)
    await until(() => sent.filter((x) => x.ch === 'bridge:remote-frame').length >= 3, 3000, 50)
    ok(sent.filter((x) => x.ch === 'bridge:remote-frame').length === 3, 'one drawn: the newest goes next (never a queue)', sent.length)
    handlers['bridge:remote-frame-done']({ sender: { ...wc } }, started.sid)
    await sleep(300)
    ok(sent.filter((x) => x.ch === 'bridge:remote-frame').length === 3, 'another page can\'t ask for the next for it')
    await handlers['bridge:remote-stream-stop']({ sender: wc }, started.sid)
    ok(!!(await until(() => rem.streams() === 0, 3000, 50)) && sent.some((x) => x.ch === 'bridge:remote-frame-end'), 'let go: it stops, and the page is told', rem.streams())
    const badId = await handlers['bridge:remote-stream']({ sender: wc }, { id: '../../etc', w: 10, h: 10 })
    ok(badId?.error === 'bad', 'only a screen or a window by its number', badId)
    ok(!captured.length && !own.includes('screen') && !own.includes('ax'), 'none of it through Chromium\'s capture as Bridge AI, nor by looking at Bridge AI\'s own Screen Recording', { captured, own })
    hr.stop()
  } catch (e) { ok(false, `the real helper crashed: ${e.stack}`) } finally {
    for (const k of Object.keys(process.env)) if (!(k in env0)) delete process.env[k]
    Object.assign(process.env, env0)
  }

  // Built for release: only the Bridge AI app that started it, and none of the test build's ways in.
  const rb = path.join(DIR, 'release-bin')
  const rel = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'calltap.js'), rb, '--only', 'bridgescreen', '--strict', '--release'], { encoding: 'utf8' })
  const relExe = path.join(rb, 'Bridge AI Screen.app', 'Contents', 'MacOS', 'Bridge AI Screen')
  const said = fs.existsSync(relExe) ? spawnSync(relExe, [], { input: '{"t":"spawn","ch":1,"tool":"bridgekeys","args":["control"]}\n', encoding: 'utf8', timeout: 10000, env: { ...process.env, BRIDGESCREEN_TOOLS: TOOLS, BRIDGESCREEN_TEST_STATUS: 'screen', BRIDGESCREEN_TEST_OWN: 'exec' } }) : null
  const saidJ = (() => { try { return JSON.parse(said?.stdout || '') } catch { return null } })()
  ok(rel.status === 0 && said?.status === 2 && saidJ?.t === 'error' && saidJ.error === 'parent' && said.stdout.trim().split('\n').length === 1, 'built for release, it answers only the Bridge AI app: this test (a program that isn\'t) gets "parent", and nothing is run', { rel: rel.status, said: said?.stdout, code: said?.status })
  const strs = fs.existsSync(relExe) ? spawnSync('strings', [relExe], { encoding: 'utf8' }).stdout : ''
  const testStrs = fs.existsSync(exe) ? spawnSync('strings', [exe], { encoding: 'utf8' }).stdout : ''
  ok(/BRIDGESCREEN_TOOLS/.test(testStrs) && !/BRIDGESCREEN_TOOLS|BRIDGESCREEN_TEST_STATUS|BRIDGESCREEN_TEST_OWN/.test(strs) && /responsibility_spawnattrs_setdisclaim/.test(strs), 'the release build has none of the test build\'s ways in (another folder of tools, made-up answers): they aren\'t in it', { release: (strs.match(/BRIDGESCREEN_\w+/g) || []) })
  const relApp = lib.create({ bin: () => relExe, platform: 'darwin' })
  ok(await relApp.start() === false && relApp.state().error === 'parent', 'and the app says so, rather than run anything as Bridge AI', relApp.state())
}

// ---------- Bridge AI's own permissions (owngrants.js) ----------
try {
  const grants = require(path.join(ROOT, 'desktop', 'owngrants.js'))
  const file = path.join(DIR, 'own-grants.json')
  const mk = (on = {}) => {
    const log = []
    return { log, o: { id: 'dev.bridge-ai.app', file, version: '9.9.9', screen: () => !!on.screen, accessibility: () => !!on.accessibility, tccutil: async (args) => { log.push(args.join(' ')); return true } } }
  }
  fs.rmSync(file, { force: true })
  let x = mk({ screen: true, accessibility: true })
  let r = await grants.check(x.o)
  ok(x.log.join('|') === 'reset ScreenCapture dev.bridge-ai.app|reset Accessibility dev.bridge-ai.app|reset PostEvent dev.bridge-ai.app|reset ListenEvent dev.bridge-ai.app' && r?.said && /Screen Recording and Accessibility moved to Bridge AI Screen/.test(r.title) && /agents can't use them/.test(r.body), 'the first time: all four of Bridge AI\'s own answers forgotten, by its own bundle id, and said (it had two)', { log: x.log, r })
  x = mk()
  ok(await grants.check(x.o) === null && !x.log.length, 'after that, with none on: nothing done', x.log)
  x = mk({ screen: true })
  r = await grants.check(x.o)
  ok(x.log.join('|') === 'reset ScreenCapture dev.bridge-ai.app' && r?.said && /took Screen Recording off itself/.test(r.title) && /which agents run as/.test(r.body), 'Screen Recording turned on for Bridge AI again: taken off again, and said why', { log: x.log, r })
  fs.rmSync(file, { force: true })
  x = mk()
  r = await grants.check(x.o)
  ok(x.log.length === 4 && r && !r.said, 'a Mac that never allowed them: forgotten the first time all the same, quietly', { log: x.log, r })
  x = mk({ screen: true })
  ok(await grants.check({ ...x.o, id: null }) === null && !x.log.length, 'no bundle id (from source, Electron\'s own app): nothing touched')
  ok(!fs.readFileSync(path.join(ROOT, 'desktop', 'owngrants.js'), 'utf8').includes('.screen'), 'never Bridge AI Screen\'s own answers: only Bridge AI\'s')
} catch (e) { ok(false, `owngrants crashed: ${e.stack}`) }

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
  // The desktop app's code: Bridge AI's own Accessibility never asked for, no tool that needs a
  // permission run outside the helper on a Mac.
  const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')
  const desk = ['desktop/main.js', 'desktop/dictation.js', 'desktop/permissions.js', 'desktop/remote.js', 'desktop/screenpick.js'].map(src).join('\n')
  ok(!/isTrustedAccessibilityClient\(true\)/.test(desk) && !/askForMediaAccess\('screen'\)/.test(desk), 'Bridge AI never asks macOS for Accessibility or Screen Recording as itself')
  ok(!/native', 'bin', 'bridgekeys'\), \[cmd\]/.test(src('desktop/main.js')) && /spawnFn: permitted/.test(src('desktop/dictation.js')) && /helper\.run\('bridgekeys', args/.test(src('desktop/dictation.js')), 'the app\'s own bridgekeys runs that need a permission (paste, the selection, Fn) go through the helper')
  ok(!/execFile\(bin,/.test(src('server/calls.js')) && /execTool\('callwatch'/.test(src('server/calls.js')) && /tool: 'bridgekeys'/.test(src('server/remoteinput.js')) && /execTool\('bridgekeys'/.test(src('server/remoteinput.js')) && /tool: 'screencapture'/.test(src('server/tools/text.js')), 'the server\'s (a call\'s window, control from your devices, Extract Text\'s picker) too')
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
  ok(forHelper.hardenedRuntime === true && forHelper.entitlements === sign.SCREEN_ENTITLEMENTS && forBundle.entitlements === sign.SCREEN_ENTITLEMENTS && forApp.hardenedRuntime === false && /entitlements\.mac\.plist$/.test(forApp.entitlements), 'sign.js: Bridge AI Screen and everything in it hardened with its own entitlements, ad hoc or with any certificate; the rest as before', { forHelper, forBundle, forApp })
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
