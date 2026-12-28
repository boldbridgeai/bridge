// What a test starts is ended with it (test/lib/leftovers.mjs, test/run.mjs): a server that keeps its
// agents, its terminal host, an agent and a stand-in model, started by a made-up suite
// (stand-ins/leaves.mjs) in a run of its own, counted as ps has them (pid and start time) before and
// after, however it ends: passed, failed, thrown before its clean-up, stopped at its time limit, the
// run cancelled as GitHub does (SIGINT, SIGTERM), or killed outright (SIGKILL) and swept by the next.
// What must never be ended: a second run still going, a program no test started (even one titled as
// the terminal host), and one whose pid is in a dead run's record with another start time.
// A browser that can't be started, before the tests or partway: said once, and the run stops.
// Not on Windows, where nothing is swept (leftovers.mjs says why).
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { checks, until, OUT, ROOT, TEST, IS_WIN } from '../lib/harness.mjs'
import { wholeName } from '../lib/leftovers.mjs'

const { ok, skip, done } = checks('leftovers')
if (IS_WIN) {
  skip('what tests leave running', 'nothing is swept on Windows')
  process.exit(done().fail ? 1 : 0)
}
const DIR = path.join(OUT, `leftovers-${process.pid}`)
const RUNS = path.join(DIR, 'runs')
fs.mkdirSync(RUNS, { recursive: true })
fs.chmodSync(RUNS, 0o700)
const RUN = path.join(TEST, 'run.mjs')
const LEAVES = path.join(TEST, 'stand-ins', 'leaves.mjs')

// Of these, the ones still running: the same pid, started at the same time.
const still = (list) => {
  const now = new Map(spawnSync('/bin/ps', ['-axo', 'pid=,stat=,lstart='], { encoding: 'utf8', maxBuffer: 1 << 26, env: { TZ: 'UTC0', LC_ALL: 'C' } }).stdout.split('\n')
    .map((l) => /^\s*(\d+)\s+(\S+)\s+(.*?)\s*$/.exec(l)).filter((m) => m && !m[2].startsWith('Z')).map((m) => [Number(m[1]), m[3]]))
  return list.filter((p) => now.get(p.pid) === p.start)
}
// ...once they've had 5 seconds to end.
const left = async (list) => { await until(() => !still(list || []).length, 5000, 100); return still(list || []) }
const kinds = (list) => list.map((p) => (/terminal host/.test(p.name) ? 'terminal host' : /server\/index\.js/.test(p.name) ? 'server' : /model\.mjs/.test(p.name) ? 'model' : /claude/.test(p.name) ? 'agent' : p.name.slice(0, 40)))
let n = 0
// The made-up suite, in a run of its own (alone: by itself). up(): what it has running, once it's all up.
const start = (how, { minutes = 2, alone = false, suites = 1, browser = false, env = {} } = {}) => {
  const id = `${how}-${++n}`
  const list = path.join(DIR, `${id}.suites.json`)
  const out = path.join(DIR, `${id}.json`)
  fs.writeFileSync(list, JSON.stringify(Array.from({ length: suites }, (_, i) => ({ name: `leaves-${id}-${i}`, file: LEAVES, minutes, browser }))))
  const e = { ...process.env, BRIDGE_TEST_RUNS: RUNS, BRIDGE_TEST_SUITES: list, BRIDGE_TEST_LEAVES: how, BRIDGE_TEST_LEAVES_OUT: out, GITHUB_ACTIONS: '', ...env }
  delete e.BRIDGE_TEST_RECORD
  const p = spawn(process.execPath, alone ? [LEAVES] : [RUN, '--all', '--no-retry', '--lanes', '1'], { cwd: ROOT, env: e, stdio: ['ignore', 'pipe', 'pipe'] })
  let said = ''
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { said += d })
  const ended = new Promise((r) => p.on('exit', (code, signal) => r({ code, signal })))
  return { p, ended, said: () => said, up: () => until(() => { try { return JSON.parse(fs.readFileSync(out, 'utf8')) } catch { return null } }, 90000, 100) }
}
const clean = () => { const e = { ...process.env, BRIDGE_TEST_RUNS: RUNS }; delete e.BRIDGE_TEST_RECORD; return spawnSync(process.execPath, [RUN, '--clean'], { cwd: ROOT, env: e, encoding: 'utf8' }).stdout }
const whole = (list) => { const k = kinds(list || []); return ['server', 'terminal host', 'agent', 'model'].every((x) => k.includes(x)) }
const mine = []

// Linux keeps 15 characters of a name (/proc/<pid>/stat): said whole, from the command line beside it.
const names = [wholeName('Bridge AI termi', 'Bridge AI terminal host\0\0\0'), wholeName('chrome-headless', '/opt/x/chrome-headless-shell\0--no-sandbox\0'), wholeName('node', '/usr/bin/node\0x.js\0'), wholeName('kworker/0:1H-kb', '')]
ok(names.join() === 'Bridge AI terminal host,chrome-headless-shell,node,kworker/0:1H-kb', 'a program with a long name is said whole on Linux too, which keeps 15 characters of it', names)

try {
  for (const [how, what, o] of [
    ['pass', 'a suite that passes', {}],
    ['fail', 'one that fails and stops nothing', {}],
    ['throw', 'one that throws before its clean-up', {}],
    ['hang', 'one stopped at its time limit', { minutes: 0.5 }],
    ['throw', 'one run by itself that throws', { alone: true }],
  ]) {
    const r = start(how, o)
    const had = await r.up()
    const { code } = await r.ended
    const rest = await left(had)
    ok(whole(had) && code === (how === 'pass' ? 0 : 1), `${what}: a server, its terminal host, an agent and a model were running`, { had: kinds(had || []), code, said: r.said().slice(-600) })
    ok(whole(had) && !rest.length, `${what}: none of the ${had?.length} left`, kinds(rest))
    mine.push(...rest)
  }

  // The run stopped, as GitHub cancels a job: SIGINT, then SIGTERM.
  for (const sig of ['SIGINT', 'SIGTERM']) {
    const r = start('hang')
    const had = await r.up()
    const t0 = Date.now()
    r.p.kill(sig)
    await r.ended
    const took = Date.now() - t0
    const rest = await left(had)
    ok(whole(had) && !rest.length, `the run stopped by ${sig}: none of the ${had?.length} left`, kinds(rest))
    ok(took < 7000, `${sig}: in under the 7 seconds GitHub gives`, took)
    mine.push(...rest)
  }

  // Killed outright, with a second run going, and two programs no test run started: one titled as the
  // terminal host, whose pid the dead run's record has with another start time.
  const own = spawn(process.execPath, ['-e', 'process.title = "Bridge AI terminal host"; setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: true })
  const other = start('hang')
  const others = await other.up()
  const dead = start('hang')
  const had = await dead.up()
  dead.p.kill('SIGKILL')
  await dead.ended
  mine.push(...(had || []))
  ok(whole(still(had || [])), 'the run killed outright (SIGKILL): what its suite started is still running', kinds(still(had || [])))
  const record = fs.readdirSync(RUNS).find((d) => d.startsWith(`${dead.p.pid}-`))
  ok(!!record, 'and its record is there for the next run', fs.readdirSync(RUNS))
  if (record) fs.appendFileSync(path.join(RUNS, record, '1.programs'), `${own.pid} 1000000000\n${own.pid} 1\n`)
  const said = clean()
  const rest = await left(had)
  ok(!rest.length && /^Ended \d+ left running by earlier tests: .*Bridge AI terminal host/.test(said), `the next run ends them, none of the ${had?.length} left, and says so`, { left: kinds(rest), said })
  ok(whole(others) && still(others).length === others.length && other.p.exitCode === null, `a second run still going keeps all ${others?.length} of its own`, { had: kinds(others || []), now: kinds(still(others || [])) })
  ok(own.exitCode === null && own.signalCode === null, 'and a program no test started runs on, titled as the terminal host and its pid in the record with another start time', { code: own.exitCode, signal: own.signalCode })
  ok(/Nothing left/.test(clean()), 'swept once: nothing more the next time')
  other.p.kill('SIGTERM')
  await other.ended
  ok(!still(others || []).length, 'the second run ends its own as it stops', kinds(still(others || [])))
  mine.push(...still(others || []))
  // By itself, killed outright: ended by the next run of anything.
  const lone = start('hang', { alone: true })
  const its = await lone.up()
  lone.p.kill('SIGKILL')
  await lone.ended
  mine.push(...(its || []))
  clean()
  ok(whole(its) && !still(its).length, 'a suite run by itself and killed: ended by the next run too', kinds(still(its || [])))
  own.kill('SIGKILL')
  ok(!fs.readdirSync(RUNS).length, 'no run\'s record is left', fs.readdirSync(RUNS))

  // A browser that can't be started.
  const none = path.join(DIR, 'no-browsers')
  fs.mkdirSync(none)
  const r = start('pass', { browser: true, suites: 4, env: { PLAYWRIGHT_BROWSERS_PATH: none } })
  const end = await r.ended
  ok(end.code === 1 && (r.said().match(/can't be started/g) || []).length === 1 && /Chromium can't be started on this computer \(.+\), so the tests stopped here: 0 of 4 had run/.test(r.said()) && !/Running leaves/.test(r.said()), 'a browser that can\'t be started: said once, and no test runs', r.said().slice(-900))
  // Partway: there as the run starts, gone once a suite has begun.
  const { chromium } = await import('playwright-core')
  const real = chromium.executablePath().split(path.sep)
  const root = real.slice(0, real.findIndex((x) => /^chromium-\d+$/.test(x))).join(path.sep)
  const some = path.join(DIR, 'some-browsers')
  fs.mkdirSync(some)
  for (const f of fs.readdirSync(root)) fs.symlinkSync(path.join(root, f), path.join(some, f))
  const m = start('browser', { browser: true, suites: 4, env: { PLAYWRIGHT_BROWSERS_PATH: some } })
  const mid = await m.ended
  ok(mid.code === 1 && /Running leaves/.test(m.said()) && (m.said().match(/can't be started/g) || []).length === 1 && !/^FAIL {2}leaves/m.test(m.said()), 'one that stops starting partway: said once, the other suites not tried', m.said().slice(-900))
  ok(/^This computer: [\d.]+ GB of memory/m.test(m.said()), 'each run says how the computer is as it starts', m.said().slice(0, 300))
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  // (Whatever a check above found still running: this test's own, each still that program.)
  for (const p of still(mine)) try { process.kill(p.pid, 'SIGKILL') } catch { /* gone */ }
  fs.rmSync(DIR, { recursive: true, force: true })
}
process.exit(done().fail ? 1 : 0)
