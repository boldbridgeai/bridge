// The tools that see the screen or press keys on a Mac, as the server runs them: native/bridgekeys
// (control from your devices, and an agent given the screen with @screen: remoteinput.js),
// native/callwatch's looks at a call's window (calls.js) and macOS's screencapture picker (Extract
// Text: tools/text.js). In the Mac app they run only as Bridge AI Screen's, the helper app inside
// Bridge AI that alone holds Screen Recording, Accessibility and Input Monitoring
// (native/bridgescreen.swift, desktop/screenhelper.js): never as Bridge AI's, which every agent runs
// as, so nothing an agent starts has those.
//   In the Mac app   through the app, on the pipe it started this server with (BRIDGE_SCREEN_FD, fd 4),
//                    which the app passes on to Bridge AI Screen; taken over as this module loads, under
//                    a descriptor no program started from here gets, and gone from the environment.
//                    Without it the tools aren't run at all, and they say why (never as Bridge AI).
//   Anywhere else    started here as before (the same file, BRIDGE_KEYS and the rest in the tests):
//                    from source on a Mac that's under whatever started the server (your terminal);
//                    Windows and Linux have no such permissions.
// spawnTool(tool, args, { direct }): a child process's shape; direct is the tool's own file, for
// anywhere else. execTool(tool, args, { direct, timeout, maxBuffer, input }, cb): as execFile.
// screenStatus(): what macOS lets Bridge AI do, without asking (null where there's no app here).
// grants({ fresh }): the same, the one reading the setup and the panel go by, with usable (below).
import fs from 'node:fs'
import net from 'node:net'
import { EventEmitter } from 'node:events'
import { PassThrough, Writable } from 'node:stream'
import { StringDecoder } from 'node:string_decoder'
import { spawn as spawnReal, execFile } from 'node:child_process'
import { IS_MAC, IN_APP } from './paths.js'

const SIGNALS = new Set(['SIGTERM', 'SIGINT', 'SIGHUP', 'SIGKILL'])
let sock = null
let opened = null // why the pipe couldn't be taken, if it was given and couldn't
const FD = Number(process.env.BRIDGE_SCREEN_FD)
delete process.env.BRIDGE_SCREEN_FD
if (IS_MAC && Number.isInteger(FD) && FD > 2) {
  try {
    // (Opened again as a descriptor of its own, which Node marks close-on-exec, and the inherited one
    // closed: no program this server starts, an agent least of all, gets the pipe.)
    const fd = fs.openSync(`/dev/fd/${FD}`, 'r+')
    try { fs.closeSync(FD) } catch { /* closed */ }
    sock = new net.Socket({ fd, readable: true, writable: true })
    sock.unref?.()
    sock.on('error', () => {})
  } catch (e) { opened = e.message }
}
// 'relay' (the app's pipe), 'none' (the Mac app without it: nothing is run) or 'direct'.
export const via = () => (sock ? 'relay' : IS_MAC && (IN_APP || opened) ? 'none' : 'direct')
export const NOT_CONNECTED = 'Bridge AI\'s screen tools aren\'t connected to this server: open the Bridge AI app.'

// ---------- the pipe ----------
const children = new Map() // ch -> child
const waits = new Map() // n -> resolve
let nextCh = 1
let nextN = 1
const send = (m) => { if (sock && !sock.destroyed) try { sock.write(`${JSON.stringify(m)}\n`) } catch { /* gone */ } }
// The pipe keeps this process going only while something waits on it (a tool, an answer).
const hold = () => { try { sock?.ref?.() } catch { /* gone */ } }
const idle = () => { if (!children.size && !waits.size) try { sock?.unref?.() } catch { /* gone */ } }
if (sock) {
  const dec = new StringDecoder('utf8')
  let buf = ''
  sock.on('data', (d) => {
    buf += dec.write(d)
    if (buf.length > 8 * 1024 * 1024) { buf = ''; return }
    for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
      const line = buf.slice(0, i)
      buf = buf.slice(i + 1)
      let m = null
      try { m = JSON.parse(line) } catch { continue }
      if (m.n != null && waits.has(m.n)) { const r = waits.get(m.n); waits.delete(m.n); r(m); idle(); continue }
      const c = children.get(Number(m.ch))
      if (!c) continue
      if (m.t === 'spawned') { c.pid = Number(m.pid) || undefined; c.emit('spawn') } else if (m.t === 'out' || m.t === 'err') { try { (m.t === 'out' ? c.stdout : c.stderr).write(Buffer.from(String(m.b || ''), 'base64')) } catch { /* ended */ } } else if (m.t === 'spawn-error') { children.delete(c.ch); idle(); c.end(null, null, Object.assign(new Error(String(m.error || 'refused')), { code: 'EHELPER' })) } else if (m.t === 'exit') { children.delete(c.ch); idle(); c.end(m.code ?? null, m.signal ?? null) }
    }
  })
  sock.on('close', () => {
    sock = null
    for (const c of children.values()) c.end(null, 'SIGHUP')
    children.clear()
    for (const r of waits.values()) r(null)
    waits.clear()
  })
}
const ask = (m, ms = 5000) => new Promise((resolve) => {
  if (!sock) return resolve(null)
  const n = nextN++
  const t = setTimeout(() => { waits.delete(n); idle(); resolve(null) }, ms)
  t.unref?.()
  waits.set(n, (v) => { clearTimeout(t); resolve(v) })
  hold()
  send({ ...m, n })
})

// A child process's shape, for a tool run through the pipe (or refused).
function childShape(ch, tool) {
  const c = new EventEmitter()
  c.ch = ch
  c.tool = tool
  c.stdout = new PassThrough()
  c.stderr = new PassThrough()
  c.pid = undefined
  c.exitCode = null
  c.signalCode = null
  c.stdin = new Writable({
    write(chunk, _enc, cb) { send({ t: 'in', ch, b: Buffer.from(chunk).toString('base64') }); cb() },
    final(cb) { send({ t: 'eof', ch }); cb() },
  })
  c.stdin.on('error', () => {})
  c.kill = (sig = 'SIGTERM') => { const s = typeof sig === 'string' && SIGNALS.has(sig) ? sig : 'SIGTERM'; if (c.ended) return false; send({ t: 'kill', ch, sig: s }); return true }
  c.unref = () => c
  c.ref = () => c
  c.end = (code, signal, error) => {
    if (c.ended) return
    c.ended = true
    c.error = error || null
    if (error && c.listenerCount('error')) c.emit('error', error)
    c.exitCode = code
    c.signalCode = signal
    c.stdout.end()
    c.stderr.end()
    c.emit('exit', code, signal)
    setImmediate(() => c.emit('close', code, signal))
  }
  return c
}

// tool: bridgekeys, callwatch or screencapture. direct: its file, for where it's started here.
export function spawnTool(tool, args = [], { direct, stdio = ['pipe', 'pipe', 'pipe'], spawn = spawnReal } = {}) {
  const how = via()
  if (how === 'direct') return spawn(direct, args, { stdio, windowsHide: true })
  const ch = nextCh++
  const c = childShape(ch, tool)
  if (how === 'none') { setImmediate(() => c.end(null, null, Object.assign(new Error(opened ? `${NOT_CONNECTED} (${opened})` : NOT_CONNECTED), { code: 'EHELPER' }))); return c }
  children.set(ch, c)
  hold()
  send({ t: 'spawn', ch, tool, args: args.map(String) })
  return c
}
// As child_process.execFile, for a tool: cb(err, stdout, stderr), err with code, signal and killed as
// Node's. timeout: killed after it; input: written to its stdin, then closed.
export function execTool(tool, args, opts = {}, cb = () => {}) {
  const { direct, timeout = 0, maxBuffer = 1024 * 1024, input = null } = opts
  if (via() === 'direct' && input == null) return execFile(direct, args, { timeout, maxBuffer }, cb)
  const c = spawnTool(tool, args, { direct })
  const out = []
  const err = []
  let n = 0
  let killed = false
  const take = (list) => (d) => { if (n < maxBuffer) { list.push(d); n += d.length } }
  c.stdout.on('data', take(out))
  c.stderr.on('data', take(err))
  const t = timeout ? setTimeout(() => { killed = true; c.kill('SIGTERM') }, timeout) : null
  t?.unref?.()
  let error = null
  c.on('error', (e) => { error = e })
  c.on('close', (code, signal) => {
    clearTimeout(t)
    const stdout = Buffer.concat(out).toString('utf8')
    const stderr = Buffer.concat(err).toString('utf8')
    if (error) return cb(error, stdout, stderr)
    if (code === 0) return cb(null, stdout, stderr)
    cb(Object.assign(new Error(`${tool} ${code == null ? `ended (${signal})` : `exited ${code}`}`), { code, signal, killed }), stdout, stderr)
  })
  c.stdin.on('error', () => {})
  if (input != null) c.stdin.end(input)
  else c.stdin.end()
  return c
}
// What macOS lets Bridge AI do now, without asking: { screen, accessibility, listen, post },
// or null when there's no app here (or it isn't answering: { error }).
export async function screenStatus({ fresh = false } = {}) {
  if (via() !== 'relay') return null
  const m = await ask({ t: 'status', fresh })
  if (!m) return null
  return m.error ? { error: m.error } : { screen: !!m.screen, accessibility: !!m.accessibility, listen: !!m.listen, post: !!m.post }
}

// What macOS lets Bridge AI itself do now, the one reading every place that shows Screen Recording,
// Accessibility and Input Monitoring goes by: read by a new process run as the app's own (the app's
// own-access, over the pipe, never a running process's own look or a kept answer), with usable: false
// when Screen Recording is on and the running app still can't record (a capture test there: macOS
// lets it record only once Bridge AI restarts). null where there's no app to ask (from source, or
// another system). The tests stand in for the app with BRIDGE_TEST_GRANTS (a JSON file: none there,
// null).
// (The tests' stand-in, BRIDGE_TEST_GRANTS, is read only in a test run: BRIDGE_FIX_DRYRUN, as the
// capture page's test token is.)
const TEST_GRANTS = process.env.BRIDGE_FIX_DRYRUN === '1' ? process.env.BRIDGE_TEST_GRANTS || '' : ''
export async function grants({ fresh = false } = {}) {
  if (TEST_GRANTS) { try { const j = JSON.parse(fs.readFileSync(TEST_GRANTS, 'utf8')); return j && typeof j === 'object' ? j : null } catch { return null } }
  if (via() !== 'relay') return null
  const m = await ask({ t: 'status', fresh })
  if (!m || m.error) return null
  return { screen: !!m.screen, accessibility: !!m.accessibility, listen: !!m.listen, post: !!m.post, ...(typeof m.usable === 'boolean' ? { usable: m.usable } : {}) }
}
