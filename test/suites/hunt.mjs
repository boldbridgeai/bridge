// The new-user hunt's setup (scripts/hunt.mjs, test/new-user-hunt.md), in the browser named by
// BRIDGE_TEST_BROWSER, as the runbook starts it: one command starts Bridge AI's server with a fresh
// data folder and home, says where it is, and writes the kit for a hunt's Playwright scripts. Its
// link lets a browser in; a page opened as a new person (openAsNewUser) starts at setup, as a new
// Mac's first open does; the speech, calendar and screen are the stand-ins (no model, microphone,
// calendar or screen of this computer's); allow screen and allow accessibility turn each on as
// System Settings would; Ctrl-C stops all of it.
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { checks, until, browser, ROOT, rawFetch, IS_WIN } from '../lib/harness.mjs'
import { openAsNewUser } from '../../scripts/hunt.mjs'

const { ok, skip, done } = checks('hunt')
// The hunt is a Mac's (its stand-ins are shell scripts).
if (IS_WIN) { skip('the new-user hunt\'s setup', 'it runs on a Mac, as the persona has one'); process.exit(done().fail ? 1 : 0) }
// (A kit file of its own, as this suite can run in both browsers at once.)
const KIT_FILE = path.join(ROOT, 'test', '.out', 'hunt', `kit-${process.env.BRIDGE_TEST_BROWSER || 'chromium'}.json`)
const env = { ...process.env, BRIDGE_HUNT_KIT: KIT_FILE }
const run = spawn(process.execPath, [path.join(ROOT, 'scripts', 'hunt.mjs')], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] })
let said = ''
run.stdout.on('data', (d) => { said += d })
run.stderr.on('data', (d) => { said += d })
const { b } = await browser()
try {
  ok(!!(await until(() => /Ctrl-C stops it\./.test(said), 90000, 250)), 'one command starts it, and says so', said.slice(-1500))
  const url = /Address:\s+(http:\/\/127\.0\.0\.1:\d+)/.exec(said)?.[1]
  const link = /Let a browser in:\s+(\S+)/.exec(said)?.[1]
  const kit = JSON.parse(fs.readFileSync(KIT_FILE, 'utf8'))
  ok(!!url && kit.url === url && ![7420, 7430, 7597].includes(kit.port) && kit.dir.startsWith(path.join(ROOT, 'test', '.out')), 'it says its address, never one of the app\'s own ports, and keeps its folders under test/.out', { url, kit: kit.url })
  const key = fs.readFileSync(path.join(kit.data, 'api-token'), 'utf8').trim()
  const get = (p) => rawFetch(`${url}/api${p}`, { headers: { authorization: `Bearer ${key}` } }).then((r) => r.json())
  const [conf, meetings] = [await get('/config'), await get('/meetings')]
  ok(conf.setupDone === false && meetings.meetings?.length === 0, 'a fresh data folder: setup not done, no meetings', { setupDone: conf.setupDone, meetings: meetings.meetings?.length })

  // Its link lets a browser in (once), to setup.
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } })
  const lp = await ctx.newPage()
  await lp.goto(link)
  ok(!!(await lp.waitForSelector('.wiz .as-row', { timeout: 20000 }).catch(() => null)), 'its link lets a browser in, to setup', link)
  await ctx.close()
  // A new person's page, on a laptop and a phone: setup first, no tour done, no look picked.
  for (const phone of [false, true]) {
    const { ctx: c, p, errors } = await openAsNewUser(b, kit, { phone })
    ok(!!(await p.waitForSelector('.wiz .as-row', { timeout: 20000 }).catch(() => null)) && await p.evaluate(() => { try { const t = JSON.parse(localStorage.getItem('cc-toured') || '{}'); return !t.desktop && !t.phone } catch { return false } }), `${phone ? 'phone' : 'laptop'}: a new person's page starts at setup, with no tour done`)
    ok(errors.length === 0, `${phone ? 'phone' : 'laptop'}: no page errors`, errors)
    await c.close()
  }

  // The stand-ins: the calendar asks nothing until the app asks; Screen Recording and Accessibility
  // off until allowed.
  ok(JSON.parse(fs.readFileSync(path.join(kit.bin, 'bridgecal.json'), 'utf8')).status === 'unknown' && spawnSync(path.join(kit.bin, 'bridgecal'), ['status'], { encoding: 'utf8' }).stdout.trim() === 'unknown', 'the calendar: not asked yet, as a new Mac\'s')
  const allow = (what) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'hunt.mjs'), 'allow', what], { cwd: ROOT, env, encoding: 'utf8' })
  ok(JSON.parse(fs.readFileSync(path.join(kit.bin, 'callwatch.json'), 'utf8')).screen === false && fs.existsSync(path.join(kit.data, 'input.jsonl.noax')), 'Screen Recording and Accessibility start off')
  ok(allow('screen').status === 0 && allow('accessibility').status === 0 && JSON.parse(fs.readFileSync(path.join(kit.bin, 'callwatch.json'), 'utf8')).screen === true && !fs.existsSync(path.join(kit.data, 'input.jsonl.noax')), 'allow screen and allow accessibility turn each on')

  // Ctrl-C: the server, the stand-ins and the kit file go.
  const ended = new Promise((r) => run.once('exit', r))
  run.kill('SIGINT')
  ok(!!(await Promise.race([ended.then(() => true), new Promise((r) => setTimeout(() => r(false), 15000))])), 'Ctrl-C stops it')
  ok(!fs.existsSync(KIT_FILE) && !!(await until(async () => !(await rawFetch(`${url}/api/health`).then(() => true, () => false)), 10000)), 'and its server, and the kit file goes')
} finally {
  if (run.exitCode === null) run.kill('SIGINT')
  await b.close()
}
process.exit(done().fail ? 1 : 0)
