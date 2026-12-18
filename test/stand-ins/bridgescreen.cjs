#!/usr/bin/env node
// A stand-in for Bridge AI Screen (native/bridgescreen.swift), speaking its words (one JSON object a
// line each way) for the tests of desktop/screenhelper.js and server/screenhelper.js on any computer:
// hello first (the app's line naming this process; nothing is said before it), then ready, status,
// ask, spawn (a tool from BRIDGESCREEN_TOOLS, run with Node when it's a .cjs), in, eof, kill, ping. What it's asked goes in BRIDGESCREEN_LOG when that's set. BRIDGESCREEN_STANDIN:
//   crash     exits 1 at once, saying nothing
//   parent    says {"t":"error","error":"parent"} and exits 2, as a release build does to a stranger
//   not-own   says {"t":"error","error":"not-own"} and exits 3
//   silent    says nothing and waits
// BRIDGESCREEN_TEST_STATUS: what macOS allows it ("screen,accessibility"), as the real one's test build;
// or BRIDGESCREEN_TEST_STATUS_FILE, read once a process (as a running app keeps macOS's first answer),
// which a probe (a new process's answer: probe, diag) reads again each time.
// BRIDGESCREEN_STANDIN_PROBE=none: a probe that can't be started. BRIDGESCREEN_STANDIN_NEVER: what
// this process can't use however it's allowed (as a helper macOS doesn't count as its own couldn't).
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const mode = process.env.BRIDGESCREEN_STANDIN || ''
const log = (m) => { if (process.env.BRIDGESCREEN_LOG) fs.appendFileSync(process.env.BRIDGESCREEN_LOG, `${JSON.stringify(m)}\n`) }
const say = (m) => process.stdout.write(`${JSON.stringify(m)}\n`)
if (mode === 'crash') process.exit(1)
if (mode === 'parent') { say({ t: 'error', error: 'parent' }); process.exit(2) }
if (mode === 'not-own') { say({ t: 'error', error: 'not-own' }); process.exit(3) }
const TOOLS = new Set(['bridgekeys', 'callwatch', 'bridgecapture'])
const read = () => {
  if (process.env.BRIDGESCREEN_TEST_STATUS_FILE) { try { return fs.readFileSync(process.env.BRIDGESCREEN_TEST_STATUS_FILE, 'utf8').trim() } catch { return '' } }
  return String(process.env.BRIDGESCREEN_TEST_STATUS || '')
}
let seen = null
const never = new Set(String(process.env.BRIDGESCREEN_STANDIN_NEVER || '').split(',').filter(Boolean))
const on = () => (seen ||= new Set(read().split(',').filter((k) => k && !never.has(k))))
const four = (s) => ({ screen: s.has('screen'), accessibility: s.has('accessibility'), listen: s.has('listen'), post: s.has('post') })
let probes = 0
const probe = () => (process.env.BRIDGESCREEN_STANDIN_PROBE === 'none' ? { error: 'it didn\'t answer' } : { ...four(new Set(read().split(',').filter(Boolean))), pid: 900000 + (++probes), responsible: 900000 + probes, how: 'already' })
const me = () => ({ pid: process.pid, responsible: process.pid, how: 'already', bundle: '/stand-in/Bridge AI Screen.app', id: 'dev.bridge-ai.app.screen' })
const children = new Map()
let greeted = false
let buf = ''
process.stdin.on('data', (d) => {
  buf += d
  for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
    const line = buf.slice(0, i)
    buf = buf.slice(i + 1)
    let m
    try { m = JSON.parse(line) } catch { say({ t: 'bad', why: 'not JSON' }); continue }
    log(m)
    if (!greeted) {
      if (m.t !== 'hello' || m.pid !== process.pid) { say({ t: 'error', error: 'hello' }); process.exit(5) }
      greeted = true
      if (mode !== 'silent') say({ t: 'ready', ...me(), own: true, version: 'stand-in' })
      continue
    }
    const ch = Number(m.ch)
    if (m.t === 'ping') say({ t: 'pong', n: m.n ?? null })
    else if (m.t === 'probe') say({ t: 'probe', ...probe() })
    // Touch ID or the login password, made up: BRIDGESCREEN_STANDIN_AUTH=yes, none (nothing to ask
    // with); anything else, declined. (Asked of in BRIDGESCREEN_LOG, as the rest.)
    else if (m.t === 'auth') { const a = process.env.BRIDGESCREEN_STANDIN_AUTH; say({ t: 'authed', ok: a === 'yes', why: a === 'yes' ? null : a === 'none' ? 'unavailable' : 'declined' }) }
    else if (m.t === 'diag') say({ t: 'diag', ...me(), status: four(on()), probe: probe(), errors: [], version: 'stand-in' })
    // The app's kept state: BRIDGESCREEN_TEST_KEPT (a file), as the real one's test build.
    else if (m.t === 'kept') { let v = null; try { v = fs.readFileSync(process.env.BRIDGESCREEN_TEST_KEPT, 'utf8') } catch { /* none kept */ } say({ t: 'kept', v }) } else if (m.t === 'keep') { let ok = false; try { if (typeof m.v === 'string' && m.v.length <= 8192) { fs.writeFileSync(process.env.BRIDGESCREEN_TEST_KEPT, m.v); ok = true } } catch { /* not kept */ } say({ t: 'stored', ok }) }
    else if (m.t === 'status') { const s = on(); say({ t: 'status', screen: s.has('screen'), accessibility: s.has('accessibility'), listen: s.has('listen'), post: s.has('post') }) } else if (m.t === 'ask') say({ t: 'asked', what: m.what, allowed: on().has(m.what) })
    else if (m.t === 'spawn') {
      if (!TOOLS.has(m.tool)) { say({ t: 'spawn-error', ch, error: 'not one of Bridge AI\'s tools' }); continue }
      const file = path.join(process.env.BRIDGESCREEN_TOOLS || '/nowhere', m.tool)
      const node = fs.existsSync(`${file}.cjs`)
      if (!node && !fs.existsSync(file)) { say({ t: 'spawn-error', ch, error: `${m.tool} isn't in this build` }); continue }
      // (BRIDGESCREEN_SPAWNED: a tool can tell it was the helper's child, not the app's own.)
      const env = { ...process.env, BRIDGESCREEN_SPAWNED: '1' }
      const c = node ? spawn(process.execPath, [`${file}.cjs`, ...m.args], { stdio: ['pipe', 'pipe', 'pipe'], env }) : spawn(file, m.args, { stdio: ['pipe', 'pipe', 'pipe'], env })
      const st = { c, out: false, err: false, exit: null }
      children.set(ch, st)
      const done = () => { if (st.out && st.err && st.exit) { children.delete(ch); say({ t: 'exit', ch, code: st.exit.code, signal: st.exit.signal }) } }
      c.stdout.on('data', (b) => say({ t: 'out', ch, b: b.toString('base64') }))
      c.stderr.on('data', (b) => say({ t: 'err', ch, b: b.toString('base64') }))
      c.stdout.on('end', () => { st.out = true; done() })
      c.stderr.on('end', () => { st.err = true; done() })
      c.on('exit', (code, signal) => { st.exit = { code, signal }; done() })
      c.stdin.on('error', () => {})
      say({ t: 'spawned', ch, pid: c.pid })
    } else if (m.t === 'in') children.get(ch)?.c.stdin.write(Buffer.from(String(m.b || ''), 'base64'))
    else if (m.t === 'eof') children.get(ch)?.c.stdin.end()
    else if (m.t === 'kill') { try { children.get(ch)?.c.kill(m.sig || 'SIGTERM') } catch { /* gone */ } } else say({ t: 'bad', why: 'unknown' })
  }
})
process.stdin.on('end', () => { for (const { c } of children.values()) c.kill('SIGTERM'); process.exit(0) })
