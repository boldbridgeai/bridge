// Fresh install's first hour (scripts/firsthour.mjs, .github/workflows/fresh-install.yml) against this
// checkout's server, so what it asks of the server can't fall behind it unseen until a release, as
// scripts/smoke.js's can't: the stand-in Claude Code put where its installer puts it (the kit's
// home), the stand-in speech engine (stand-ins/sherpa.cjs) and speech models served from here (no
// download from outside this computer, no real model, no microphone). Its server answers; a first
// dictation asks for a model, Whisper base downloads and the recording comes back as text, and
// another on an engine started afresh; a first chat with Claude Code is answered, twice; once the
// server has started again, that chat is still there. What it finds wrong is said in its words in
// findings.txt: the speech engine stopping as it starts (the app's list of its own files taken by a
// cleaner of temporary files, as 3.28.0's "The speech engine stopped (1): Node.js v24…"), and Claude
// Code not found. Where a window is against a screen's work area: whole, or how far past which edge
// it is, in points (off every screen, under the menu bar), the menu bar's own items and other apps'
// windows left out. And the workflow's look at the Mac app's logs (its "No errors in its logs" step,
// run by bash): 3.28.0's own lines in logs/desktop.log at every start (its helper started, what it
// read of its permissions, the Computer Use Key on) and after a quit count for nothing, any other
// line does. It never
// looks at this computer's screen, presses its keys or runs its cleaner of temporary files.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { startKit, startSpeechModels, checks, ROOT, OUT, IS_WIN } from '../lib/harness.mjs'
import { placed } from '../../scripts/firsthour.mjs'

const { ok, skip, done } = checks('first-hour')
const SAID = 'Hello from Bridge. This is my first dictation.'

// ---------- Where a window is against the screen's work area ----------
{
  // A Mac's screen: 1024×768, its menu bar 25 points, its Dock 60 (the work area 0,25 1024×683), and a
  // second screen to its right.
  const d = {
    screens: [{ frame: { x: 0, y: 0, width: 1024, height: 768 }, work: { x: 0, y: 25, width: 1024, height: 683 } }, { frame: { x: 1024, y: 0, width: 1280, height: 800 }, work: { x: 1024, y: 0, width: 1280, height: 800 } }],
    windows: [
      { process: 'Bridge AI', title: 'Bridge AI', frame: { x: 0, y: 25, width: 1024, height: 683 } },
      { process: 'Bridge AI', title: 'Wide', frame: { x: 40, y: 60, width: 1014, height: 400 } },
      { process: 'Bridge AI', title: 'High', frame: { x: 40, y: 10, width: 400, height: 300 } },
      { process: 'Bridge AI', title: 'Low', frame: { x: 40, y: 600, width: 400, height: 300 } },
      { process: 'Bridge AI', title: 'Gone', frame: { x: 5000, y: 100, width: 400, height: 300 } },
      { process: 'Bridge AI', title: 'There', frame: { x: 1100, y: 100, width: 400, height: 300 } },
      { process: 'Bridge AI', title: '', layer: 25, frame: { x: 900, y: 0, width: 30, height: 25 } },
      { process: 'Bridge AI', title: 'Hidden', alpha: 0, frame: { x: -500, y: 0, width: 400, height: 300 } },
      { process: 'Finder', title: 'Off', frame: { x: -500, y: 0, width: 400, height: 300 } },
    ],
  }
  const p = Object.fromEntries(placed(d).map((x) => [x.title, x]))
  ok(Object.keys(p).sort().join() === 'Bridge AI,Gone,High,Low,There,Wide', 'Bridge AI\'s windows only: not its menu bar item, one drawn see-through, nor another app\'s', Object.keys(p))
  ok(p['Bridge AI'].whole && p.There.whole, 'a window filling the work area is whole, and so is one whole on the second screen', [p['Bridge AI'], p.There])
  ok(!p.Wide.whole && p.Wide.off === '30 px past the right' && p.Wide.screen === 'work area 0,25 1024x683', 'one 30 points too wide: how far past the right, and which work area', p.Wide)
  ok(p.High.off === '15 px past the top (under the menu bar)' && p.Low.off === '192 px past the bottom (or under the Dock)', 'under the menu bar, and under the Dock: each said so', [p.High.off, p.Low.off])
  ok(p.Gone.off === 'off every screen', 'one on no screen at all: off every screen', p.Gone)
}

// ---------- The workflow's look at the Mac app's logs ----------
// A step's shell script as GitHub runs it: its `run: |` block (or the anchor it names), unindented.
function stepScript(text, name) {
  const lines = text.split('\n')
  const at = lines.findIndex((l) => l.trim() === `- name: ${name}`)
  for (let i = at + 1; at >= 0 && i < lines.length && !/^\s*- /.test(lines[i]); i++) {
    const m = /^(\s*)run: (?:&[\w-]+ )?\|$/.exec(lines[i])
    if (!m) continue
    const body = []
    for (let j = i + 1; j < lines.length && (lines[j].trim() === '' || lines[j].search(/\S/) > m[1].length); j++) body.push(lines[j])
    const pad = Math.min(...body.filter((l) => l.trim()).map((l) => l.search(/\S/)))
    return `${body.map((l) => l.slice(pad)).join('\n')}\n`
  }
  return null
}
if (IS_WIN) skip('the workflow\'s look at the Mac app\'s logs', 'Windows has no bash')
else {
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'fresh-install.yml'), 'utf8').replace(/\r\n/g, '\n')
  const logs = stepScript(yml, 'No errors in its logs')
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-first-hour-'))
  fs.mkdirSync(path.join(home, '.bridge-ai', 'logs'), { recursive: true })
  const at = '2026-12-20T02:01:02.373Z'
  // As 3.28.0 writes them at each start (Fresh install's macOS runs, 20 Dec).
  fs.writeFileSync(path.join(home, '.bridge-ai', 'logs', 'desktop.log'), [
    `${at} Bridge AI's helper started (it keeps the app's own state; it doesn't see the screen or press keys): pid 5328, dev.bridge-ai.app.screen, team K6QK66LQDM.`,
    `${at} Permissions for Bridge AI itself (dev.bridge-ai.app), read now by a new process run as Bridge AI: Screen Recording off, Accessibility off, Input Monitoring off. Nothing was turned off or on: Bridge AI never changes these.`,
    `${at} Computer Use Key: ⌥⇧Space is on: held in any app, it listens for the task; tapped, the box to type in.`,
    // And as it opens again after a quit, and quits to be updated.
    `${at} Bridge AI's server was running from before this start, without the pipe to its screen tools: started again with it, so Computer Use, Remote Screen and a call's names can use the screen and keys (your agents carry on).`,
    `${at} Computer Use Key: ⌥⇧Space stopped being heard (its listener ended): heard again in a moment.`,
  ].join('\n') + '\n')
  fs.writeFileSync(path.join(home, '.bridge-ai', 'logs', 'server.log'), `---- ${at} Bridge AI's server started\nBridge AI on http://127.0.0.1:7420 (runtime: builtin, data: ${home}/.bridge-ai)\nUsage stats and crash reports are on.\n`)
  const run = () => { const x = spawnSync('/bin/bash', ['-e', '-o', 'pipefail', '-c', logs], { env: { PATH: '/usr/bin:/bin', HOME: home }, encoding: 'utf8' }); return { status: x.status, out: `${x.stdout}${x.stderr}` } }
  const fine = run()
  ok(logs && fine.status === 0, 'its look at the logs: 3.28.0\'s own lines at every start (its helper started, its permissions read, the Computer Use Key on), and after a quit (its server started again with the pipe to its screen tools, the key let go of as it quits) count for nothing', fine)
  // Lines the app writes when something went wrong (desktop/main.js, startgate.js, macmode.js), each
  // alone after those: each counts, and is said as the one that does.
  const desktop = fs.readFileSync(path.join(home, '.bridge-ai', 'logs', 'desktop.log'), 'utf8')
  const wrong = [
    'Bridge AI doesn\'t start with ELECTRON_ENABLE_LOGGING: started that way, another program could see or change what it does. Open it without it.',
    'Bridge AI\'s own files aren\'t as they were built (server/index.js): it won\'t start its server or open its keys.',
    'Bridge AI\'s server wasn\'t answering (no answer in 10 s); starting it again.',
    'Bridge AI\'s server stopped (1); trying again in 5 minutes.',
    'Bridge AI\'s window didn\'t open: ERR_FAILED',
    'Where to open a window couldn\'t be worked out (no screens): in the middle of the main screen instead.',
    'Bridge AI\'s helper was out of reach for two minutes, so the app\'s own state is taken as changed.',
    'Computer Use Key: ⌥⇧Space stopped being heard (its listener ended, 9): it stopped three times in ten minutes, so it waits until Bridge AI is opened again or the key is picked again.',
  ]
  const counted = wrong.filter((line) => {
    fs.writeFileSync(path.join(home, '.bridge-ai', 'logs', 'desktop.log'), `${desktop}${at} ${line}\n`)
    const r = run()
    return r.status === 1 && r.out.includes(`Counts: ${at} ${line}`) && !/Counts: .*(helper started|Permissions for|is on: held|heard again in a moment)/.test(r.out)
  })
  ok(counted.length === wrong.length, 'a line saying something went wrong counts (it doesn\'t start, its files aren\'t as built, its server wasn\'t answering or stopped, its window didn\'t open, its helper out of reach, the key stopping for good), and is said as the one that does', wrong.filter((l) => !counted.includes(l)))
  fs.writeFileSync(path.join(home, '.bridge-ai', 'logs', 'desktop.log'), desktop)
  fs.writeFileSync(path.join(home, '.bridge-ai', 'logs', 'server.log'), `---- ${at} Bridge AI's server started\n(node:7621) MaxListenersExceededWarning: Possible EventEmitter memory leak detected. 11 exit listeners added to [process]. MaxListeners is 10. Use emitter.setMaxListeners() to increase limit\nBridge AI on http://127.0.0.1:7420\n`)
  ok(run().status === 0, 'Node\'s warning about 11 exit listeners at each server start (a fixed count, BR-272) doesn\'t count')
  fs.rmSync(home, { recursive: true, force: true })
}

// ---------- What failed, at the top of the run ----------
// The run's last job names each machine that failed, its failed steps and what it found wrong (its
// error annotations, not GitHub's line about an exit code), on the run's summary, and is red itself;
// with every machine through, it says so and is green. GitHub's API stood in for by a gh that answers
// from files (the run's jobs as 3.28.1's macOS and Windows runs had them, 20 Dec).
if (IS_WIN || spawnSync('jq', ['--version']).status !== 0) skip('what failed, at the top of the run', 'needs bash and jq')
else {
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'fresh-install.yml'), 'utf8').replace(/\r\n/g, '\n')
  const summary = stepScript(yml, 'Every machine\'s result, with what failed named')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-first-hour-gh-'))
  fs.mkdirSync(path.join(dir, 'bin'))
  fs.writeFileSync(path.join(dir, 'bin', 'gh'), `#!/bin/sh\ncase "$2" in *annotations) f="${dir}/ann-$(echo "$2" | sed 's|.*/check-runs/\\([0-9]*\\)/annotations|\\1|').json";; *) f="${dir}/jobs.json";; esac\nif [ "$3" = --jq ]; then jq -r "$4" "$f"; else cat "$f"; fi\n`, { mode: 0o755 })
  const step = (name, conclusion) => ({ name, conclusion })
  const jobs = (failing) => ({ jobs: [
    { id: 1, name: 'Which release', conclusion: 'success', steps: [] },
    { id: 2, name: 'macOS 15 (Apple Silicon)', conclusion: failing ? 'failure' : 'success', steps: [step('It opens and its server answers', 'success'), step('No errors in its logs', failing ? 'failure' : 'success'), step('Every window whole on the screen, and its first hour as it should be', failing ? 'failure' : 'success')] },
    { id: 3, name: 'macOS 14 (Apple Silicon)', conclusion: failing ? 'cancelled' : 'success', steps: [] },
    { id: 4, name: 'Windows installer (1024×768, then 800×600)', conclusion: 'success', steps: [] },
    { id: 5, name: 'Build (win)', conclusion: 'skipped', steps: [] },
    { id: 6, name: 'What failed', conclusion: null, steps: [] },
  ] })
  fs.writeFileSync(path.join(dir, 'ann-2.json'), JSON.stringify([
    { annotation_level: 'failure', message: '10-cleaned-while-open: a dictation didn\'t come back as text (502): The speech engine stopped (1): Node.js v24.22.3' },
    { annotation_level: 'failure', message: 'Process completed with exit code 1.' },
    { annotation_level: 'warning', message: 'Node.js 20 is deprecated.' },
  ]))
  fs.writeFileSync(path.join(dir, 'ann-3.json'), JSON.stringify([{ annotation_level: 'failure', message: 'The configuration \'macos-14-arm64-us-default\' is not supported' }]))
  const run = (failing) => {
    fs.writeFileSync(path.join(dir, 'jobs.json'), JSON.stringify(jobs(failing)))
    fs.writeFileSync(path.join(dir, 'summary.md'), '')
    fs.rmSync(path.join(dir, 'tmp'), { recursive: true, force: true })
    fs.mkdirSync(path.join(dir, 'tmp'))
    const x = spawnSync('/bin/bash', ['-e', '-o', 'pipefail', '-c', summary], { env: { PATH: `${path.join(dir, 'bin')}:${process.env.PATH}`, TAG: 'v3.28.1', GITHUB_REPOSITORY: 'boldbridgeai/bridge', GITHUB_RUN_ID: '9', RUNNER_TEMP: path.join(dir, 'tmp'), GITHUB_STEP_SUMMARY: path.join(dir, 'summary.md') }, encoding: 'utf8' })
    return { status: x.status, said: fs.readFileSync(path.join(dir, 'summary.md'), 'utf8'), err: x.stderr }
  }
  const red = run(true)
  ok(summary && red.status === 1 && red.said.startsWith('## Fresh install of v3.28.1: 2 of 4 machines failed') && red.said.includes('### macOS 15 (Apple Silicon): No errors in its logs; Every window whole on the screen, and its first hour as it should be\n- 10-cleaned-while-open: a dictation didn\'t come back as text (502)') && red.said.includes('### macOS 14 (Apple Silicon): cancelled\n- The configuration \'macos-14-arm64-us-default\' is not supported') && !/exit code|deprecated/.test(red.said), 'a red run says at its top which machines failed, which steps, and what each found wrong, and is red itself', red)
  const green = run(false)
  ok(green.status === 0 && green.said.trim() === '## Fresh install of v3.28.1: all 4 machines passed', 'with every machine through, it says so', green)
  fs.writeFileSync(path.join(dir, 'bin', 'gh'), '#!/bin/sh\necho "HTTP 502" >&2\n', { mode: 0o755 })
  const blind = run(false)
  ok(blind.status === 1 && !/passed/.test(blind.said), 'and never that all passed when the run\'s jobs couldn\'t be read', blind)
  fs.rmSync(dir, { recursive: true, force: true })
}

// ---------- The oldest macOS it runs on ----------
// GitHub has no macOS 14 machine, so the workflow reads what each program and library in the Mac app
// needs. The helpers built here (scripts/calltap.js) are built for the oldest macOS the app runs on
// (desktop/package.json), so macOS loads each there: calltap was built for 14.2, so on 14.0 and 14.1
// macOS refused to load it and a meeting's call sound stopped without a word. Built here, on a Mac,
// for both kinds: it says it runs on that macOS.
{
  const oldest = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'package.json'), 'utf8')).build.mac.minimumSystemVersion
  const tools = [...fs.readFileSync(path.join(ROOT, 'scripts', 'calltap.js'), 'utf8').matchAll(/\['(\w+)', '([\d.]+)'/g)].map((m) => [m[1], m[2]])
  const later = tools.filter(([, v]) => v !== oldest)
  ok(tools.length >= 10 && !later.length, `every Mac helper scripts/calltap.js builds is built for macOS ${oldest}, the oldest the app runs on`, later)
  if (process.platform !== 'darwin' || spawnSync('xcrun', ['--find', 'swiftc']).status !== 0) skip('calltap built for the oldest macOS', 'needs a Mac with Swift')
  else {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-calltap-'))
    const b = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'calltap.js'), dir, '--only', 'calltap', '--strict'], { encoding: 'utf8', timeout: 240000 })
    const minos = spawnSync('otool', ['-arch', 'all', '-l', path.join(dir, 'calltap')], { encoding: 'utf8' }).stdout.split('\n').filter((l) => /^\s*minos /.test(l)).map((l) => l.trim().split(/\s+/)[1])
    ok(b.status === 0 && minos.length === 2 && minos.every((v) => v === oldest), `calltap builds for macOS ${oldest} on both kinds of Mac, so macOS loads it there and it says itself that a call's sound needs 14.2`, { status: b.status, minos, out: `${b.stdout}${b.stderr}`.slice(-600) })
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

// ---------- Against this checkout's server ----------
const served = await startSpeechModels('first-hour')
const breakFile = path.join(OUT, 'kits', 'first-hour-break.txt')
fs.rmSync(breakFile, { force: true })
// Claude Code in the home folder's .local/bin, which the app looks in (server/agents.js USUAL_DIRS);
// here, as tests never use the computer's own PATH, on the kit's.
const kit = await startKit('first-hour', {
  env: (k) => ({ ...served.env({ BRIDGE_SHERPA_SAYS: SAID, BRIDGE_SHERPA_BREAK: breakFile })(k), BRIDGE_PATH: [path.join(k.home, '.local', 'bin'), k.PATH].join(path.delimiter) }),
})
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-first-hour-out-'))
const findings = () => { try { return fs.readFileSync(path.join(out, 'findings.txt'), 'utf8').trim().split('\n').filter(Boolean) } catch { return [] } }
// A step of it, as the workflow runs it: its output, its exit code, and what it found wrong this time.
// (Not spawnSync: the speech models it downloads are served from this process.)
const step = async (...args) => {
  const was = findings().length
  const x = spawn(process.execPath, [path.join(ROOT, 'scripts', 'firsthour.mjs'), ...args], { env: { ...process.env, BASE: kit.url, DATA: kit.data, FOR_HOME: kit.home, OUT: out } })
  let said = ''
  x.stdout.on('data', (d) => { said += d })
  x.stderr.on('data', (d) => { said += d })
  const status = await new Promise((r) => x.on('close', r))
  return { status, out: said.trim().slice(-2000), found: findings().slice(was) }
}
try {
  const bin = await step('stand-in')
  ok(bin.status === 0 && fs.existsSync(path.join(kit.home, '.local', 'bin', IS_WIN ? 'claude.cmd' : 'claude')), 'the stand-in Claude Code goes where its installer puts it, in the person\'s home', bin)
  const r = await step('ready', '2-opened')
  ok(r.status === 0 && /2-opened: Bridge AI \d+\.\d+\.\d+\S* answers \(pid \d+\); setup not done yet/.test(r.out) && !r.found.length, 'its server answers, with its key from its data folder', r)

  const d = await step('dictate', '5-dictation')
  ok(d.status === 0 && /the first dictation asks for a speech model first/.test(d.out) && /Whisper base downloaded/.test(d.out) && d.out.includes(`5-dictation: {"text":"${SAID}","engine":"Whisper base"}`) && !d.found.length, 'a first dictation: asked for a model, Whisper base downloaded, and the recording comes back as its words on Whisper base', d)
  const again = await step('dictate', '7-opened-again', 'again')
  ok(again.status === 0 && /Let go now: /.test(again.out) && again.out.includes(SAID) && !again.found.length, 'another, its engine let go first so a new one starts', again)

  const c = await step('chat', '6-chat')
  ok(c.status === 0 && /6-chat: Claude Code answered in \d+ s/.test(c.out) && /6-chat: Claude Code answered a second message/.test(c.out) && !c.found.length, 'a first chat with Claude Code: answered, and a second message answered too', c)
  const said = (() => { try { return fs.readFileSync(path.join(kit.home, 'claude-got.log'), 'utf8') } catch { return '' } })()
  ok(said.includes('Hello from the first hour'), 'the second message reached Claude Code as it was written', said.slice(-300))
  await kit.restart()
  const kept = await step('chats', '7-opened-again')
  ok(kept.status === 0 && /7-opened-again: 6-chat's chat is (open|in Closed agents)/.test(kept.out) && !kept.found.length, 'once it has started again, that chat is still there', kept)

  // The speech engine stopping as it starts, as when a cleaner of temporary files took the app's list
  // of its own files: said in its words, as the workflow's finding.
  fs.writeFileSync(breakFile, 'list')
  const broken = await step('dictate', '10-cleaned-while-open', 'again')
  fs.rmSync(breakFile, { force: true })
  ok(broken.status === 0 && broken.found.length === 1 && /^10-cleaned-while-open: a dictation didn't come back as text \(\d+\): /.test(broken.found[0]) && !/Node\.js v\d/.test(broken.found[0]), 'the speech engine stopping as it starts is a finding, in words (never Node\'s version line)', broken)

  fs.rmSync(path.join(kit.home, '.local', 'bin'), { recursive: true, force: true })
  const none = await step('chat', '6-chat')
  ok(none.found.length === 1 && none.found[0].startsWith(`6-chat: Claude Code isn't found, though it's in ${path.join(kit.home, '.local', 'bin')}`), 'Claude Code not found where its installer puts it: a finding that says where it looked', none)
} finally {
  kit.stop()
  served.stop()
  fs.rmSync(out, { recursive: true, force: true })
}
process.exit(done().fail ? 1 : 0)
