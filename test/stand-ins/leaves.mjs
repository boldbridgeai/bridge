// A made-up suite that leaves things running (the leftovers test runs it through test/run.mjs, or by
// itself): a server with Keep agents running on, its terminal host, an agent in it (the stand-in
// Claude Code), and a stand-in model. Once they're up it writes down what's below it, as ps has it
// (BRIDGE_TEST_LEAVES_OUT: [{ pid, start, name }]), then ends as BRIDGE_TEST_LEAVES says:
//   pass (each stopped, as a suite does), fail (exit code 1, nothing stopped), throw (before any
//   clean-up), hang (never), browser (its browser's folder gone, then a browser asked for).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startModel, browser, until, sleep, TEST } from '../lib/harness.mjs'

const how = process.env.BRIDGE_TEST_LEAVES
if (how === 'browser') {
  fs.rmSync(process.env.PLAYWRIGHT_BROWSERS_PATH, { recursive: true, force: true })
  await browser()
}
const kit = await startKit('leaves', { config: { keepAgents: true } })
const model = await startModel('leaves')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
await kit.api('/setup', { name: 'Tester' })
await kit.api('/agents/catalog')
await kit.api('/agents/launch', { kind: 'claude', cwd: kit.home, label: 'Busy', newSpace: 'Busy', prompt: 'Check the billing code' })
const below = () => {
  const all = spawnSync('/bin/ps', ['-axo', 'pid=,ppid=,lstart=,command='], { encoding: 'utf8', maxBuffer: 1 << 26, env: { TZ: 'UTC0', LC_ALL: 'C' } }).stdout.split('\n')
    .map((l) => /^\s*(\d+)\s+(\d+)\s+(\w{3} \w{3} [ \d]\d \S+ \d{4})\s+(.*?)\s*$/.exec(l)).filter(Boolean).map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), start: m[3], name: m[4] }))
  const out = []
  const go = (p) => { for (const k of all) if (k.ppid === p && !k.name.startsWith('/bin/ps')) { out.push(k); go(k.pid) } }
  go(process.pid)
  return out
}
await until(() => below().some((p) => /claude\.cjs/.test(p.name)), 30000, 200)
fs.writeFileSync(`${process.env.BRIDGE_TEST_LEAVES_OUT}.new`, JSON.stringify(below()))
fs.renameSync(`${process.env.BRIDGE_TEST_LEAVES_OUT}.new`, process.env.BRIDGE_TEST_LEAVES_OUT)
if (how === 'throw') throw new Error('before any clean-up')
if (how === 'fail') { console.log('leaves: 0 passed, 1 failed'); process.exit(1) }
if (how === 'hang') for (;;) await sleep(1000)
kit.stop()
model.stop()
console.log('leaves: 1 passed, 0 failed')
process.exit(0)
