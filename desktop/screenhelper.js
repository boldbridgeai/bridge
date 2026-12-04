// Bridge AI Screen (native/bridgescreen.swift), from the app's side: the helper app inside Bridge AI
// that alone holds Screen Recording, Accessibility and Input Monitoring on a Mac, so agents (which run
// as Bridge AI's, never as its) can't see the screen or press keys with what you allowed. Everything
// in Bridge AI that sees the screen or presses keys goes through it: the dictation key's paste and Fn
// (dictation.js), Remote Screen and Preview and @screen (remote.js, and the server's remoteinput.js),
// Watch a screen on macOS 14 (screenpick.js), a call's names from its window (server/calls.js), and
// Extract Text's part of the screen (server/tools/text.js).
//
// The app starts it (main.js), and only the app talks to it: over the pipes it was started with,
// which nothing else has. It answers only the app that started it, as macOS has it running (a build
// for release: native/bridgescreen.swift). The server the app starts reaches it through the app, on a
// pipe of its own (fd 4, BRIDGE_SCREEN_FD: relay below, server/screenhelper.js), for the tools it
// runs; nothing else does.
//
// create({ bin, spawn, platform }): bin() is the helper's executable (inside its app), or null where
// there's none (another system, a build without Xcode's tools). Then:
//   spawn(tool, args)        a tool of Bridge AI's run as Bridge AI Screen's: a child process's shape
//                            (stdin, stdout, stderr, pid, kill, 'spawn', 'exit', 'close', 'error')
//   run(tool, args, opts)    the same, waited for: { code, signal, stdout, stderr, error }
//   status({ fresh })        what macOS lets it do, without asking: { screen, accessibility, listen, post }
//   ask(what)                macOS's own question ('screen', 'accessibility', 'listen', 'post'), named
//                            Bridge AI Screen
//   state()                  { ready, pid, how, error, why }: error 'missing' (no helper in this build),
//                            'not-own' (macOS wouldn't let it be its own; it doesn't run then), 'parent'
//                            (it didn't take this app as Bridge AI), 'crashed', 'failed'
//   relay(socket)            the server's pipe: what it asks passed on, under channels of the app's own
//   restart()                ended and started again (a permission turned on takes effect so)
// It's started when first needed and again after it ends (not more than 3 times in a minute; then
// said, and tried again on the next use after that minute).
const { EventEmitter } = require('node:events')
const { PassThrough, Writable } = require('node:stream')
const { StringDecoder } = require('node:string_decoder')
const { spawn: spawnReal } = require('node:child_process')

const TOOLS = new Set(['bridgekeys', 'callwatch', 'bridgecapture', 'screencapture'])
const SIGNALS = new Set(['SIGTERM', 'SIGINT', 'SIGHUP', 'SIGKILL'])
const WHAT = new Set(['screen', 'accessibility', 'listen', 'post'])
const READY_MS = 10_000
const STATUS_MS = 2000
// Why it isn't there, in words a person reads (Settings, the screen's row, a device asking).
const WHY = {
  missing: 'Bridge AI Screen isn\'t in this build of Bridge AI (it needs Xcode\'s command line tools to build).',
  'not-own': 'macOS didn\'t let Bridge AI Screen run apart from Bridge AI, so it doesn\'t run: seeing the screen and pressing keys are off.',
  parent: 'Bridge AI Screen didn\'t take this copy of Bridge AI as its own app.',
  crashed: 'Bridge AI Screen stopped by itself, more than once in a minute.',
  failed: 'Bridge AI Screen didn\'t start.',
}

// What the helper does with a child's channel, for a child process's shape. What's written to it (or
// a kill) before the helper has been told to start it waits, then goes in order after.
function childOf(sendNow, ch, tool) {
  const c = new EventEmitter()
  let waiting = []
  const send = (m) => { if (waiting) waiting.push(m); else sendNow(m) }
  c.opened = () => { const w = waiting || []; waiting = null; for (const m of w) sendNow(m) }
  c.dropped = () => { waiting = [] }
  c.stdout = new PassThrough()
  c.stderr = new PassThrough()
  c.pid = undefined
  c.exitCode = null
  c.signalCode = null
  c.killed = false
  c.tool = tool
  c.stdin = new Writable({
    write(chunk, _enc, cb) { send({ t: 'in', ch, b: Buffer.from(chunk).toString('base64') }); cb() },
    final(cb) { send({ t: 'eof', ch }); cb() },
  })
  c.stdin.on('error', () => {})
  c.kill = (sig = 'SIGTERM') => {
    const s = typeof sig === 'number' ? { 15: 'SIGTERM', 2: 'SIGINT', 1: 'SIGHUP', 9: 'SIGKILL' }[sig] : sig
    if (!SIGNALS.has(s) || c.exitCode !== null || c.signalCode !== null) return false
    c.killed = true
    send({ t: 'kill', ch, sig: s })
    return true
  }
  c.unref = () => c
  c.ref = () => c
  // Its end, once: the streams ended, then exit and close (as Node's own).
  c.end = (code, signal, error) => {
    if (c.ended) return
    c.ended = true
    // (As Node's own child process says it can't start, but never thrown at a caller not listening.)
    if (error && c.listenerCount('error')) c.emit('error', error)
    c.error = error || null
    c.exitCode = code
    c.signalCode = signal
    c.stdout.end()
    c.stderr.end()
    c.emit('exit', code, signal)
    setImmediate(() => c.emit('close', code, signal))
  }
  return c
}

function create({ bin = () => null, spawn = spawnReal, platform = process.platform, now = Date.now, readyMs = READY_MS } = {}) {
  let proc = null
  let ready = null // a promise of the helper's ready line, while one runs or starts
  let info = { ready: false, pid: null, how: null, error: null }
  let nextCh = 1
  const children = new Map() // ch -> child
  const waits = new Map() // 'status' | 'asked:<what>' -> [resolve]
  const starts = []
  let statusSaid = { at: 0, v: null }

  const send = (m) => { if (proc?.stdin?.writable) try { proc.stdin.write(`${JSON.stringify(m)}\n`) } catch { /* gone */ } }
  const settle = (key, v) => { const list = waits.get(key) || []; waits.delete(key); for (const r of list) r(v) }
  const waitFor = (key, ms) => new Promise((resolve) => {
    const list = waits.get(key) || []
    const t = setTimeout(() => { const l = waits.get(key); if (l) { const i = l.indexOf(done); if (i >= 0) l.splice(i, 1) } resolve(null) }, ms)
    t.unref?.()
    const done = (v) => { clearTimeout(t); resolve(v) }
    list.push(done)
    waits.set(key, list)
  })

  function onLine(m, p) {
    if (!m || typeof m.t !== 'string') return
    if (m.t === 'ready') { info = { ready: true, pid: Number(m.pid) || p.pid, how: String(m.how || ''), error: null }; p.onReady?.(true); return }
    if (m.t === 'error') { info = { ...info, ready: false, error: ['not-own', 'parent'].includes(m.error) ? m.error : 'failed' }; p.onReady?.(false); return }
    if (m.t === 'status') { const v = { screen: !!m.screen, accessibility: !!m.accessibility, listen: !!m.listen, post: !!m.post }; statusSaid = { at: now(), v }; settle('status', v); return }
    if (m.t === 'asked') { statusSaid.at = 0; settle(`asked:${m.what}`, typeof m.allowed === 'boolean' ? m.allowed : null); return }
    if (m.t === 'pong') { settle(`pong:${m.n}`, true); return }
    const c = children.get(Number(m.ch))
    if (!c) return
    if (m.t === 'spawned') { c.pid = Number(m.pid) || undefined; c.emit('spawn'); return }
    if (m.t === 'spawn-error') { children.delete(c.ch); c.end(null, null, Object.assign(new Error(String(m.error || 'refused')), { code: 'EHELPER' })); return }
    if (m.t === 'out' || m.t === 'err') { try { (m.t === 'out' ? c.stdout : c.stderr).write(Buffer.from(String(m.b || ''), 'base64')) } catch { /* ended */ } return }
    if (m.t === 'exit') { children.delete(c.ch); c.end(m.code ?? null, m.signal ?? null) }
  }

  // Started, or already: resolves true once it says it's ready, false when it can't be.
  function start() {
    if (platform !== 'darwin') { info = { ...info, error: 'missing' }; return Promise.resolve(false) }
    if (ready) return ready
    const file = bin()
    if (!file) { info = { ready: false, pid: null, how: null, error: 'missing' }; return Promise.resolve(false) }
    while (starts.length && now() - starts[0] > 60_000) starts.shift()
    if (starts.length >= 3) { info = { ...info, ready: false, error: info.error || 'crashed' }; return Promise.resolve(false) }
    starts.push(now())
    let p
    try { p = spawn(file, [], { stdio: ['pipe', 'pipe', 'ignore'] }) } catch { info = { ready: false, pid: null, how: null, error: 'failed' }; return Promise.resolve(false) }
    proc = p
    info = { ready: false, pid: null, how: null, error: null }
    ready = new Promise((resolve) => {
      const t = setTimeout(() => { if (!info.ready) { info.error ||= 'failed'; resolve(false); try { p.kill() } catch { /* gone */ } } }, readyMs)
      t.unref?.()
      p.onReady = (ok) => { clearTimeout(t); p.onReady = null; resolve(ok) }
    })
    const dec = new StringDecoder('utf8')
    let buf = ''
    p.stdout.on('data', (d) => {
      buf += dec.write(d)
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
        const line = buf.slice(0, i)
        buf = buf.slice(i + 1)
        let m = null
        try { m = JSON.parse(line) } catch { continue }
        onLine(m, p)
      }
    })
    p.stdin.on('error', () => {})
    p.on('error', () => { if (proc === p) gone(p, 'failed') })
    p.on('exit', (code) => { if (proc === p) gone(p, code === 0 ? null : info.error || 'crashed') })
    return ready
  }
  // It ended: every tool of its with it, and whoever waits is answered.
  function gone(p, error) {
    if (proc !== p) return
    proc = null
    ready = null
    p.onReady?.(false)
    info = { ready: false, pid: null, how: null, error: error || info.error }
    for (const c of children.values()) c.end(null, 'SIGHUP')
    children.clear()
    for (const key of [...waits.keys()]) settle(key, null)
  }

  // A tool as a child process: its spawn waits for the helper to be ready.
  function spawnTool(tool, args = []) {
    const ch = nextCh++
    const c = childOf(send, ch, tool)
    c.ch = ch
    if (!TOOLS.has(tool) || !Array.isArray(args)) { setImmediate(() => c.end(null, null, Object.assign(new Error(`${tool} isn't run through Bridge AI Screen`), { code: 'EHELPER' }))); return c }
    start().then((ok) => {
      if (c.ended) return
      if (!ok) return c.end(null, null, Object.assign(new Error(WHY[info.error] || WHY.failed), { code: 'EHELPER', helper: info.error }))
      children.set(ch, c)
      send({ t: 'spawn', ch, tool, args: args.map(String) })
      c.opened()
    })
    return c
  }
  // Waited for, with what it printed: { code, signal, stdout, stderr, error }. timeout: killed after
  // it; input: written to its stdin, which is then closed; maxBuffer: as much of each as is kept.
  function run(tool, args = [], { timeout = 10_000, input = null, maxBuffer = 1024 * 1024, encoding = 'utf8' } = {}) {
    return new Promise((resolve) => {
      const c = spawnTool(tool, args)
      const out = []
      const err = []
      let n = 0
      const take = (list) => (d) => { if (n < maxBuffer) { list.push(d); n += d.length } }
      c.stdout.on('data', take(out))
      c.stderr.on('data', take(err))
      const t = timeout ? setTimeout(() => c.kill('SIGTERM'), timeout) : null
      t?.unref?.()
      let error = null
      c.on('error', (e) => { error = e })
      c.on('close', (code, signal) => {
        clearTimeout(t)
        const as = (list) => (encoding === 'buffer' ? Buffer.concat(list) : Buffer.concat(list).toString(encoding))
        resolve({ code, signal, stdout: as(out), stderr: as(err), error })
      })
      if (input != null) c.stdin.end(input)
      else c.stdin.end()
    })
  }
  async function status({ fresh = false } = {}) {
    if (!fresh && statusSaid.v && now() - statusSaid.at < STATUS_MS) return statusSaid.v
    if (!(await start())) return null
    send({ t: 'status' })
    return waitFor('status', 5000)
  }
  async function ask(what) {
    if (!WHAT.has(what) || !(await start())) return null
    send({ t: 'ask', what })
    // (macOS's question waits on a person: as long as they take, within reason.)
    return waitFor(`asked:${what}`, 120_000)
  }
  function stop() {
    const p = proc
    if (!p) return
    gone(p, null)
    try { p.stdin.end() } catch { /* gone */ }
    try { p.kill('SIGTERM') } catch { /* gone */ }
  }
  async function restart() {
    stop()
    starts.length = 0
    return start()
  }

  // ---------- the server's pipe ----------
  // One JSON object a line each way, as the helper's own, for the tools the server runs (callwatch's
  // looks at a call's window, bridgekeys for control from your devices, screencapture for Extract
  // Text): spawn, in, eof, kill, status and ask, each passed on under a channel of the app's own, so
  // the server's channels and the app's never meet. Anything else is refused. When the pipe closes
  // (the server ended), whatever it started is stopped.
  function relay(sock) {
    const mine = new Map() // the server's ch -> the child here
    const reply = (m) => { if (!sock.destroyed) try { sock.write(`${JSON.stringify(m)}\n`) } catch { /* gone */ } }
    const dec = new StringDecoder('utf8')
    let buf = ''
    const handle = async (m) => {
      if (!m || typeof m.t !== 'string') return
      const ch = Number(m.ch)
      const chOk = Number.isInteger(ch) && ch > 0 && ch < 2 ** 31
      if (m.t === 'spawn') {
        if (!chOk || mine.has(ch)) return reply({ t: 'spawn-error', ch, error: 'that channel is in use' })
        if (!TOOLS.has(m.tool) || !Array.isArray(m.args) || m.args.length > 64 || !m.args.every((a) => typeof a === 'string' && a.length <= 4096)) return reply({ t: 'spawn-error', ch, error: 'refused' })
        const c = spawnTool(m.tool, m.args)
        mine.set(ch, c)
        c.on('spawn', () => reply({ t: 'spawned', ch, pid: c.pid }))
        c.stdout.on('data', (d) => reply({ t: 'out', ch, b: d.toString('base64') }))
        c.stderr.on('data', (d) => reply({ t: 'err', ch, b: d.toString('base64') }))
        let erred = null
        c.on('error', (e) => { erred = e })
        c.on('close', (code, signal) => {
          mine.delete(ch)
          if (erred && c.pid === undefined) reply({ t: 'spawn-error', ch, error: erred.message, helper: erred.helper || null })
          else reply({ t: 'exit', ch, code, signal })
        })
        return
      }
      if (m.t === 'in') { const c = chOk && mine.get(ch); if (c && typeof m.b === 'string') c.stdin.write(Buffer.from(m.b, 'base64')); return }
      if (m.t === 'eof') { const c = chOk && mine.get(ch); if (c) c.stdin.end(); return }
      if (m.t === 'kill') { const c = chOk && mine.get(ch); if (c) c.kill(SIGNALS.has(m.sig) ? m.sig : 'SIGTERM'); return }
      if (m.t === 'status') { const v = await status({ fresh: m.fresh === true }); return reply({ t: 'status', n: m.n ?? null, ...(v || { error: info.error || 'failed' }) }) }
      if (m.t === 'ask') { const v = await ask(String(m.what)); return reply({ t: 'asked', n: m.n ?? null, what: m.what, allowed: v }) }
      if (m.t === 'state') return reply({ t: 'state', n: m.n ?? null, ...state() })
      reply({ t: 'bad', why: 'unknown' })
    }
    sock.on('data', (d) => {
      buf += dec.write(d)
      if (buf.length > 4 * 1024 * 1024) { buf = ''; return }
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
        const line = buf.slice(0, i)
        buf = buf.slice(i + 1)
        let m = null
        try { m = JSON.parse(line) } catch { continue }
        handle(m).catch(() => {})
      }
    })
    const end = () => { for (const c of mine.values()) c.kill('SIGTERM'); mine.clear() }
    sock.on('close', end)
    sock.on('error', end)
  }

  const state = () => ({ ...info, why: info.error ? WHY[info.error] || WHY.failed : null })
  return { start, spawn: spawnTool, run, status, ask, state, relay, stop, restart, ready: () => info.ready }
}

module.exports = { create, TOOLS, WHY, childOf }
