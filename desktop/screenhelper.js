// Seeing the screen and pressing keys on a Mac, from the app's side: the dictation key's paste and Fn
// (dictation.js), Remote Screen and Preview and @screen (remote.js, and the server's remoteinput.js),
// Watch a screen on macOS 14 (screenpick.js), a call's names from its window (server/calls.js), and
// Extract Text's part of the screen (server/tools/text.js), each one of Bridge AI's own tools
// (bridgekeys, callwatch, bridgecapture, and macOS's screencapture for a part of the screen you drag
// out).
//
// One app (oneApp, every Mac since 3.28.0): Screen Recording, Accessibility and Input Monitoring are
// Bridge AI's own, the one entry macOS lists for each. Every tool is run by the app itself, as its
// own child, so macOS counts it as Bridge AI's and the switch you turn on for Bridge AI is the one
// that counts. Nothing here turns any of them off. What Bridge AI may do (status, probe, allowed) is
// what macOS says for Bridge AI now (ownStatus: main.js, own-access, a new process each time), and
// macOS's question (ask) is asked as Bridge AI. Agents you run in Bridge AI are Bridge AI's too, as
// commands in Terminal are Terminal's, so they can use what you turn on (SECURITY.md).
//
// The helper app inside Bridge AI (native/bridgescreen.swift, Contents/Helpers) is still started, but
// only to keep the app's own sealed state (kept, keep: appstate.js); it sees nothing and presses
// nothing, and never asks macOS for anything. A Mac that listed it in System Settings (an older
// version asked for it) keeps that entry; nothing uses it, and nothing takes it off.
//
// Without oneApp (another system, the tests of the older routes), the helper runs the tools as
// before: its own when it holds what they need, else the app's own while Bridge AI itself has it.
// The app starts it (main.js), and only the app talks to it: over the pipes it was started with,
// which nothing else has, its first line naming the process it started ({ t: 'hello', pid }). The
// server the app starts reaches the tools through the app, on a pipe of its own (fd 4,
// BRIDGE_SCREEN_FD: relay below, server/screenhelper.js), for the few things it runs, each checked
// here; nothing else does.
//
// create({ bin, spawn, platform, own, toolFile, oneApp, ownStatus, askOwn }): bin() is the helper's
// executable (inside its app), or null where there's none. own() says what macOS lets Bridge AI
// itself do now (the older routes). toolFile(name) is a tool's file, run as the app's own.
// ownStatus({ fresh }) and askOwn(what) (oneApp): what macOS lets Bridge AI do now ({ screen,
// accessibility, listen, post }, or null when it can't be read), and macOS's question for
// Accessibility or posting keys, asked as Bridge AI. Then:
//   spawn(tool, args)        a tool of Bridge AI's: a child process's shape (stdin, stdout, stderr,
//                            pid, kill, 'spawn', 'exit', 'close', 'error')
//   run(tool, args, opts)    the same, waited for: { code, signal, stdout, stderr, error }
//   status({ fresh })        what macOS lets Bridge AI do, without asking: { screen, accessibility,
//                            listen, post }
//   probe()                  the same, read now by a new process
//   watch(ms)                someone is turning one on now (the older routes: looked at more often)
//   allowed(kinds)           whether a run needing any of those can go now: { helper, own, any }
//   ask(what)                macOS's own question ('screen', 'accessibility', 'listen', 'post')
//   state()                  { ready, pid, how, error, why }
//   relay(socket, { controlOn })  the server's pipe: what it asks checked (relayAllows) and passed on
//   kept(), keep(v)          the app's sealed state, held by the helper (appstate.js)
//   restart()                the helper ended and started again
// onStart(info): each time the helper is started and ready: { pid, how, responsible, bundle, id, team }.
// It's started when first needed and again after it ends (not more than 3 times in a minute; then
// said, and tried again on the next use after that minute).
const { EventEmitter } = require('node:events')
const { PassThrough, Writable } = require('node:stream')
const { StringDecoder } = require('node:string_decoder')
const { spawn: spawnReal } = require('node:child_process')
const os = require('node:os')
const path = require('node:path')
const fs = require('node:fs')

const TOOLS = new Set(['bridgekeys', 'callwatch', 'bridgecapture', 'screencapture'])
const SIGNALS = new Set(['SIGTERM', 'SIGINT', 'SIGHUP', 'SIGKILL'])
const WHAT = new Set(['screen', 'accessibility', 'listen', 'post'])
const READY_MS = 10_000
const STATUS_MS = 2000
// A probe's answer kept that long (watching: someone is turning one on now), and how soon the same
// one is started again for (RESTART_MS).
const PROBE_MS = 15_000
const PROBE_WATCH_MS = 1500
const RESTART_MS = 30_000
const fourOf = (m) => ({ screen: m.screen === true, accessibility: m.accessibility === true, listen: m.listen === true, post: m.post === true })
const numOr = (x) => (Number.isInteger(x) ? x : null)
// Why it isn't there, in words a person reads (Settings, the screen's row, a device asking).
const WHY = {
  missing: 'Bridge AI\'s screen tools aren\'t in this build of Bridge AI (they need Xcode\'s command line tools to build).',
  'not-own': 'macOS didn\'t let Bridge AI\'s helper run, so seeing the screen and pressing keys are off.',
  parent: 'Bridge AI\'s helper didn\'t take this copy of Bridge AI as its own app.',
  hello: 'Bridge AI\'s helper didn\'t hear from this copy of Bridge AI as it started.',
  changed: 'Bridge AI\'s helper has changed since it was built, so it doesn\'t run. Install Bridge AI again.',
  'not-in-app': 'Bridge AI\'s helper runs only from inside Bridge AI.',
  second: 'A second copy of Bridge AI (one with a data folder or port of its own) doesn\'t see the screen or press keys: only your usual one does.',
  crashed: 'Something keeps stopping Bridge AI\'s helper: it stopped three times in a minute.',
  unsigned: 'Bridge AI\'s helper isn\'t the one built with this Bridge AI (its signature doesn\'t match), so it isn\'t used.',
  stopped: 'Something other than Bridge AI stopped Bridge AI\'s helper.',
  silent: 'Bridge AI\'s helper stopped answering, so Bridge AI stopped it and starts it again.',
  failed: 'Bridge AI\'s helper didn\'t start.',
}
// macOS's own screencapture (only ever its picker: relayAllows), run as the app's own in oneApp.
const SCREENCAPTURE = '/usr/sbin/screencapture'
const ERRORS = new Set(Object.keys(WHY))

// What a tool's run needs macOS to allow, by its first argument: any one of them will do. (null:
// nothing; it's run as Bridge AI Screen's all the same.)
function needs(tool, args = []) {
  const a = String(args[0] || '')
  if (tool === 'bridgecapture' || tool === 'screencapture') return ['screen']
  if (tool === 'callwatch') return a === 'windows' ? ['accessibility', 'screen'] : ['screen', 'words', 'faces', 'callwindow'].includes(a) ? ['screen'] : null
  if (tool === 'bridgekeys') return ['paste', 'selection', 'context', 'control', 'control-access'].includes(a) ? ['accessibility', 'post'] : ['modifier', 'listen-access'].includes(a) ? ['listen', 'accessibility'] : null
  return null
}
// Where a run goes: 'helper', or 'own' (handing over: Bridge AI Screen hasn't that yet, and Bridge AI
// itself still has). Asking macOS (screen-ask, listen-ask) is always Bridge AI Screen's.
function routeFor(tool, args, helperHas, ownHas) {
  const need = needs(tool, args)
  if (!need || ['screen-ask', 'listen-ask'].includes(String(args[0]))) return 'helper'
  if (need.some((k) => helperHas?.[k])) return 'helper'
  return need.some((k) => ownHas?.[k]) ? 'own' : 'helper'
}

// ---------- what the server may ask for ----------
// The call apps whose windows callwatch may look at for the server, by bundle id, with the name the
// server and the meeting go by (server/calls.js APPS, the same: screen-helper's test holds them to
// each other).
const CALL_APPS = new Map([
  ['us.zoom.xos', 'Zoom'], ['com.microsoft.teams2', 'Teams'], ['com.microsoft.teams', 'Teams'], ['com.apple.FaceTime', 'FaceTime'],
  ['com.tinyspeck.slackmacgap', 'Slack'], ['com.cisco.webexmeetingsapp', 'Webex'], ['Cisco-Systems.Spark', 'Webex'], ['com.hnc.Discord', 'Discord'],
  ['com.skype.skype', 'Skype'], ['net.whatsapp.WhatsApp', 'WhatsApp'], ['ru.keepcoder.Telegram', 'Telegram'], ['com.amazon.Amazon-Chime', 'Chime'],
  ['co.around.Around', 'Around'], ['com.gather.Gather', 'Gather'], ['com.loom.desktop', 'Loom'],
  ['com.google.Chrome', 'Chrome'], ['com.microsoft.edgemac', 'Edge'], ['com.apple.Safari', 'Safari'], ['com.apple.WebKit', 'Safari'],
  ['org.mozilla.firefox', 'Firefox'], ['company.thebrowser.Browser', 'Arc'], ['com.brave.Browser', 'Brave'], ['com.vivaldi.Vivaldi', 'Vivaldi'],
  ['com.operasoftware.Opera', 'Opera'], ['com.openai.atlas', 'ChatGPT Atlas'],
])
// Of them, the browsers (server/calls.js BROWSERS, by name): their biggest window can be any tab, so
// the server looks at one only at its call's window, as its own detection picked it (main.js callLooks).
const BROWSER_IDS = new Set([...CALL_APPS].filter(([, n]) => ['Chrome', 'Edge', 'Safari', 'Firefox', 'Arc', 'Brave', 'Vivaldi', 'Opera', 'ChatGPT Atlas'].includes(n)).map(([id]) => id))
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// What the server may run through the app: exactly what its features run, nothing else, and only
// while the app itself knows they're wanted (looks: main.js, from the app's own windows).
//   callwatch     screen, screen-ask: whether Screen Recording is on for Bridge AI Screen, and its question
//                 words [--window <id>] <call apps>, faces <n> <gap> [--window <id>] <call apps>: the
//                 words on a call app's window, and a short burst of its faces, read on this Mac (no
//                 picture comes out), only while a meeting records with that call app (looks.recording);
//                 a browser's, only its call's window as the server picked it (--window)
//                 callwindow <a browser>: which of its windows is the call (no title comes out), while a
//                 meeting records with it (looks.pick)
//                 windows <call apps>: their windows' titles, while a meeting records with it or just
//                 after the app's own window asked which meeting a call is (looks.titles); never a
//                 browser's
//   bridgekeys    control and control-access, and control only while "Let my other devices control
//                 this computer" is on here as turned on in the app's own window (controlOn)
//   screencapture the picker (-i -x) into a file in a job folder of the tools' own
//   bridgecapture never (only the app's own capture window takes the screen)
// { ok } or { ok: false, why }.
function relayAllows(tool, args, { controlOn = () => false, tmp = os.tmpdir(), looks = {} } = {}) {
  const a = Array.isArray(args) ? args.map(String) : []
  const no = (why) => ({ ok: false, why })
  const apps = (list) => list.length > 0 && list.length <= 10 && list.every((x) => CALL_APPS.has(x))
  const may = (fn, ids) => { try { return !!fn?.(ids) } catch { return false } }
  const T = esc(path.resolve(tmp))
  if (tool === 'callwatch') {
    if (a[0] === 'screen' || a[0] === 'screen-ask') return a.length === 1 ? { ok: true } : no('callwatch screen takes nothing more')
    if (a[0] === 'windows') return !apps(a.slice(1)) ? no('callwatch windows: call apps only') : may(looks.titles, a.slice(1)) ? { ok: true } : no('callwatch windows: only while a meeting records with that app, or the app asked')
    // (--window <id>: that window of theirs only.)
    const win = (rest) => (rest[0] === '--window' ? (/^\d{1,10}$/.test(rest[1] || '') ? { window: Number(rest[1]), ids: rest.slice(2) } : null) : { window: null, ids: rest })
    const seen = (fn, w) => { try { return !!fn?.(w.ids, { window: w.window }) } catch { return false } }
    if (a[0] === 'callwindow') return !apps(a.slice(1)) ? no('callwatch callwindow: a call app only') : may(looks.pick, a.slice(1)) ? { ok: true } : no('callwatch callwindow: only a browser a meeting records with')
    if (a[0] === 'words') {
      const w = win(a.slice(1))
      if (!w || !apps(w.ids)) return no('callwatch words: a call app\'s window only')
      return seen(looks.recording, w) ? { ok: true } : no('callwatch words: only while a meeting records with that app (a browser: its call\'s window)')
    }
    if (a[0] === 'faces') {
      const w = win(a.slice(3))
      if (!(/^\d{1,2}$/.test(a[1] || '') && Number(a[1]) >= 1 && Number(a[1]) <= 12 && /^\d{1,4}$/.test(a[2] || '') && Number(a[2]) <= 2000 && w && apps(w.ids))) return no('callwatch faces: a few pictures of a call app\'s window')
      return seen(looks.recording, w) ? { ok: true } : no('callwatch faces: only while a meeting records with that app (a browser: its call\'s window)')
    }
    return no('not something the server runs')
  }
  if (tool === 'bridgekeys') {
    if (a.length === 1 && a[0] === 'control-access') return { ok: true }
    if (a.length === 1 && a[0] === 'control') return controlOn() ? { ok: true } : no('control from your devices is off on this computer')
    return no('not something the server runs')
  }
  if (tool === 'screencapture') return a.length === 3 && a[0] === '-i' && a[1] === '-x' && new RegExp(`^${T}/bridge-tool-[A-Za-z0-9]{6}/screen\\.png$`).test(a[2]) ? { ok: true } : no('screencapture: the picker only, into a tool\'s own file')
  return no(tool === 'bridgecapture' ? 'the server never takes the screen' : 'not one of the tools')
}

// What the helper does with a child's channel, for a child process's shape. What's written to it (or
// a kill) before the helper has been told to start it waits, then goes in order after.
function childOf(sendNow, ch, tool) {
  const c = new EventEmitter()
  let waiting = []
  const send = (m) => { if (waiting) waiting.push(m); else sendNow(m) }
  c.opened = () => { const w = waiting || []; waiting = null; for (const m of w) sendNow(m) }
  c.dropped = () => { waiting = [] }
  // (What waited, handed to whoever runs it instead: wrapOwn.)
  c.takeWaiting = () => { const w = waiting || []; waiting = null; return w }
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
    if (!SIGNALS.has(s) || c.exitCode !== null || c.signalCode !== null || c.ended) return false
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
// A real child process (the app's own run, handing over) behind the same shape.
function wrapOwn(c, p) {
  c.via = 'own'
  p.stdout?.on('data', (d) => { try { c.stdout.write(d) } catch { /* ended */ } })
  p.stderr?.on('data', (d) => { try { c.stderr.write(d) } catch { /* ended */ } })
  p.stdin?.on('error', () => {})
  const write = (chunk) => { try { p.stdin.write(chunk) } catch { /* gone */ } }
  const end = () => { try { p.stdin.end() } catch { /* gone */ } }
  const kill = (sig) => { if (c.ended) return false; c.killed = true; try { return p.kill(sig) } catch { return false } }
  // (What was written, closed or asked before it started goes to it now, in order.)
  for (const m of c.takeWaiting()) {
    if (m.t === 'in') write(Buffer.from(m.b, 'base64'))
    else if (m.t === 'eof') end()
    else if (m.t === 'kill') kill(m.sig)
  }
  c.stdin._write = (chunk, _enc, cb) => { write(chunk); cb() }
  c.stdin._final = (cb) => { end(); cb() }
  c.kill = (sig = 'SIGTERM') => kill(sig)
  p.on('spawn', () => { c.pid = p.pid; c.emit('spawn') })
  p.on('error', (e) => c.end(null, null, e))
  p.on('close', (code, signal) => c.end(code, signal))
}

// verify({ file }) before it's started, and verify({ pid }) once it's running, before it's told
// anything (even the hello, which binds it to this app), and again every few minutes while it runs
// (reverifyMs): whether that's Bridge AI Screen as built with this app (main.js: its code signature).
// One that isn't is never used, and is stopped (unsigned). onTrouble(state): Bridge AI Screen stopped
// by something other than this app, or not started (each time; state().trouble says how often lately
// and what, latest first). quiet(why): a reason that isn't trouble here (main.js: none in the build
// while nothing's been handed to it; a second copy; the app closing). settleMs: how long a stop
// ('stopped', 'crashed') waits before it's weighed, so a signal that reached Bridge AI Screen first
// (an update's installer stops both, the computer shutting down) isn't taken for trouble once the
// app has heard it's closing too.
function create({ bin = () => null, spawn = spawnReal, platform = process.platform, now = Date.now, readyMs = READY_MS, own = () => null, toolFile = () => null, verify = null, onTrouble = null, quiet = (why) => why === 'missing' || why === 'second', reverifyMs = 5 * 60_000, onStart = null, onRestart = null, settleMs = 0, oneApp = false, ownStatus = null, askOwn = null, toolsHere = () => true, verifyTool = null, exists = (f) => fs.existsSync(f) } = {}) {
  let proc = null
  let stops = [] // when something other than this app stopped it, or it couldn't start (the last ten minutes)
  let trouble = null
  let history = [] // the last few: { at, why }
  const troubled = (why) => {
    if (quiet(why)) return
    stops = stops.filter((t) => now() - t < 10 * 60_000)
    stops.push(now())
    trouble = { at: now(), why: why || 'stopped', n: stops.length }
    history = [{ at: now(), why: why || 'stopped' }, ...history].slice(0, 10)
    try { onTrouble?.(state()) } catch { /* said elsewhere */ }
  }
  let ready = null // a promise of the helper's ready line, while one runs or starts
  let info = { ready: false, pid: null, how: null, error: null }
  let nextCh = 1
  const children = new Map() // ch -> child
  const waits = new Map() // 'status' | 'asked:<what>' -> [resolve]
  const starts = []
  let statusSaid = { at: 0, v: null }
  let probeSaid = { at: 0, v: null }
  let watchUntil = 0
  let restartedFor = { at: 0, what: '' }
  let restarting = null // the start again under way, which another look waits for
  let crashSaid = 0
  let probeError = null // { at, error }: the last probe that wasn't taken (not its own program, no answer)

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
    if (m.t === 'ready') { p.said = { ready: true, pid: Number(m.pid) || p.pid, how: String(m.how || ''), error: null, responsible: numOr(m.responsible), bundle: typeof m.bundle === 'string' ? m.bundle.slice(0, 500) : null, id: typeof m.id === 'string' ? m.id.slice(0, 200) : null, team: typeof m.team === 'string' ? m.team.slice(0, 40) : null }; p.onReady?.(true); return }
    if (m.t === 'error') { info = { ...info, ready: false, error: ERRORS.has(m.error) ? m.error : 'failed' }; p.onReady?.(false); return }
    if (m.t === 'status') { const v = { screen: !!m.screen, accessibility: !!m.accessibility, listen: !!m.listen, post: !!m.post }; statusSaid = { at: now(), v }; settle('status', v); return }
    if (m.t === 'asked') { statusSaid.at = 0; settle(`asked:${m.what}`, typeof m.allowed === 'boolean' ? m.allowed : null); return }
    if (m.t === 'pong') { settle(`pong:${m.n}`, true); return }
    if (m.t === 'probe') { const v = m.error ? null : { ...fourOf(m), pid: numOr(m.pid), responsible: numOr(m.responsible), how: String(m.how || '') }; if (v) probeSaid = { at: now(), v }; settle('probe', v ? { ...v } : { error: String(m.error || 'failed').slice(0, 200) }); return }
    if (m.t === 'diag') { settle('diag', m); return }
    if (m.t === 'kept') { settle('kept', typeof m.v === 'string' ? { v: m.v } : { v: null }); return }
    if (m.t === 'authed') { settle('authed', { ok: m.ok === true, why: typeof m.why === 'string' ? m.why.slice(0, 40) : null }); return }
    if (m.t === 'stored') { settle('stored', m.ok === true); return }
    const c = children.get(Number(m.ch))
    if (!c) return
    if (m.t === 'spawned') { c.pid = Number(m.pid) || undefined; c.emit('spawn'); return }
    if (m.t === 'spawn-error') { children.delete(c.ch); c.end(null, null, Object.assign(new Error(String(m.error || 'refused')), { code: 'EHELPER' })); return }
    if (m.t === 'out' || m.t === 'err') { try { (m.t === 'out' ? c.stdout : c.stderr).write(Buffer.from(String(m.b || ''), 'base64')) } catch { /* ended */ } return }
    if (m.t === 'exit') { children.delete(c.ch); c.end(m.code ?? null, m.signal ?? null) }
  }

  // Started, or already: resolves true once it says it's ready (and is the one built with this app),
  // false when it can't be.
  function start() {
    if (platform !== 'darwin') { info = { ...info, error: 'missing' }; return Promise.resolve(false) }
    if (ready) return ready
    let file = null
    try { file = bin() } catch (e) { if (e?.code && ERRORS.has(e.code)) { info = { ready: false, pid: null, how: null, error: e.code }; return Promise.resolve(false) } }
    if (!file) { info = { ready: false, pid: null, how: null, error: 'missing' }; troubled('missing'); return Promise.resolve(false) }
    while (starts.length && now() - starts[0] > 60_000) starts.shift()
    // (Started three times in a minute: not again until that minute's out, and said, once a minute.)
    if (starts.length >= 3) { info = { ...info, ready: false, error: 'crashed' }; if (now() - crashSaid > 60_000) { crashSaid = now(); troubled('crashed') } return Promise.resolve(false) }
    starts.push(now())
    const mine = (async () => {
      if (verify && !(await Promise.resolve(verify({ file })).catch(() => false))) {
        info = { ready: false, pid: null, how: null, error: 'unsigned' }
        if (ready === mine) ready = null
        troubled('unsigned')
        return false
      }
      let p
      try { p = spawn(file, [], { stdio: ['pipe', 'pipe', 'ignore'] }) } catch { info = { ready: false, pid: null, how: null, error: 'failed' }; if (ready === mine) ready = null; troubled('failed'); return false }
      proc = p
      info = { ready: false, pid: null, how: null, error: null }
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
      p.on('exit', (code) => { if (proc === p) gone(p, code === 0 && p.said ? 'stopped' : info.error || (p.said ? 'stopped' : 'crashed')) })
      if (!Number.isInteger(p.pid)) await new Promise((resolve) => { p.once?.('spawn', resolve); p.once?.('error', resolve) })
      if (proc !== p || !Number.isInteger(p.pid)) return false
      // Its running process checked before it's told anything, the hello too (a file swapped in after
      // the check of it never gets one). Once more after a moment when it doesn't hold: it may have
      // been making itself its own just then.
      if (verify) {
        let okNow = await Promise.resolve(verify({ pid: p.pid })).catch(() => false)
        if (!okNow && proc === p) { await new Promise((r) => setTimeout(r, 500)); okNow = proc === p && await Promise.resolve(verify({ pid: p.pid })).catch(() => false) }
        if (!okNow) {
          info = { ...info, error: 'unsigned' }
          try { p.kill('SIGKILL') } catch { /* gone */ }
          return false
        }
        if (proc !== p) return false
      }
      const said = new Promise((resolve) => {
        if (proc !== p) return resolve(false)
        const t = setTimeout(() => { if (!p.said) { info.error ||= 'failed'; resolve(false); try { p.kill() } catch { /* gone */ } } }, readyMs)
        t.unref?.()
        p.onReady = (ok) => { clearTimeout(t); p.onReady = null; resolve(ok) }
      })
      // The process the app started as Bridge AI Screen, named first (the helper answers nothing before).
      send({ t: 'hello', pid: p.pid })
      if (!(await said)) return false
      // And again every few minutes while it runs: still the one built with this app.
      if (verify && reverifyMs) {
        const tick = setInterval(async () => {
          if (proc !== p) return clearInterval(tick)
          // (One that doesn't hold, or no answer in time, is asked once more a moment later before
          // it's stopped: macOS can be slow to answer, as just after an update.)
          const holds = () => Promise.resolve(verify({ pid: p.pid })).catch(() => false)
          if (await holds() || proc !== p) return
          await new Promise((r) => setTimeout(r, Math.min(5000, reverifyMs)))
          if (proc === p && !(await holds()) && proc === p) { info = { ...info, error: 'unsigned' }; try { p.kill('SIGKILL') } catch { /* gone */ } }
        }, reverifyMs)
        tick.unref?.()
      }
      if (proc !== p) return false
      info = p.said
      try { onStart?.({ pid: info.pid, how: info.how, responsible: info.responsible, bundle: info.bundle, id: info.id, team: info.team }) } catch { /* said elsewhere */ }
      return true
    })()
    ready = mine
    return mine
  }
  // It ended: every tool of its with it, and whoever waits is answered.
  function gone(p, error, { asked = false } = {}) {
    if (proc !== p) return
    proc = null
    ready = null
    statusSaid = { at: 0, v: null } // (another one's answers are its own)
    p.onReady?.(false)
    info = { ready: false, pid: null, how: null, error: error || info.error }
    const why = info.error || 'stopped'
    if (!asked && settleMs > 0 && ['stopped', 'crashed'].includes(why)) { const t = setTimeout(() => troubled(why), settleMs); t.unref?.() } else if (!asked) troubled(why)
    for (const c of children.values()) c.end(null, 'SIGHUP')
    children.clear()
    for (const key of [...waits.keys()]) settle(key, null)
  }

  // What Bridge AI Screen and Bridge AI itself may do now, for where a run goes (routeFor).
  async function routeOf(tool, args) {
    // One app: every tool is the app's own, so macOS counts it as Bridge AI's.
    if (oneApp) return 'own'
    const need = needs(tool, args)
    if (!need) return 'helper'
    const mine = (() => { try { return own() || null } catch { return null } })()
    if (!mine || !need.some((k) => mine[k])) return 'helper'
    const h = await status().catch(() => null)
    return routeFor(tool, args, h, mine)
  }
  // A tool as a child process: its start waits for where it goes (and for the helper to be ready).
  function spawnTool(tool, args = []) {
    const ch = nextCh++
    const c = childOf(send, ch, tool)
    c.ch = ch
    if (!TOOLS.has(tool) || !Array.isArray(args)) { setImmediate(() => c.end(null, null, Object.assign(new Error(`${tool} isn't one of Bridge AI's screen tools`), { code: 'EHELPER' }))); return c }
    routeOf(tool, args).then(async (route) => {
      if (c.ended) return
      const file = route === 'own' ? (tool === 'screencapture' && oneApp ? SCREENCAPTURE : toolFile(tool)) : null
      // (A second copy never runs them: only your usual one sees the screen or presses keys.)
      if (oneApp && !toolsHere()) return c.end(null, null, Object.assign(new Error(WHY.second), { code: 'EHELPER', helper: 'second' }))
      if (oneApp && (!file || !exists(file))) return c.end(null, null, Object.assign(new Error(WHY.missing), { code: 'EHELPER', helper: 'missing' }))
      // (Each of Bridge AI's own tools checked against the app's signature before it runs, never
      // after: one that isn't the one built with this app is refused, and said why. macOS's own
      // screencapture is in /usr/sbin, under System Integrity Protection.)
      if (oneApp && tool !== 'screencapture' && typeof verifyTool === 'function' && (await Promise.resolve(verifyTool({ tool, file })).catch(() => false)) !== true) return c.end(null, null, Object.assign(new Error(`${tool} isn't the one built with this Bridge AI (its signature doesn't match), so it isn't run. Install Bridge AI again.`), { code: 'EHELPER', helper: 'unsigned' }))
      if (c.ended) return
      if (route === 'own' && file) {
        let p
        try { p = spawn(file, args.map(String), { stdio: ['pipe', 'pipe', 'pipe'] }) } catch (e) { return c.end(null, null, e) }
        return wrapOwn(c, p)
      }
      const ok = await start()
      if (c.ended) return
      if (!ok) return c.end(null, null, Object.assign(new Error(WHY[info.error] || WHY.failed), { code: 'EHELPER', helper: info.error }))
      c.via = 'helper'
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
        resolve({ code, signal, stdout: as(out), stderr: as(err), error, via: c.via || null })
      })
      if (input != null) c.stdin.end(input)
      else c.stdin.end()
    })
  }
  // What it says it may do. A running one that doesn't answer in 5 seconds (hung, or stopped with a
  // signal: SIGSTOP leaves its process there) is stopped and said (silent), and started again on the
  // next use: never left there as if nothing were wrong.
  async function looked() {
    if (!(await start())) return null
    const p = proc
    send({ t: 'status' })
    const v = await waitFor('status', 5000)
    if (v || !p || proc !== p) return v
    gone(p, 'silent', { asked: true })
    troubled('silent')
    try { p.kill('SIGKILL') } catch { /* gone */ }
    return null
  }
  async function status({ fresh = false } = {}) {
    if (!fresh && statusSaid.v && now() - statusSaid.at < STATUS_MS) return statusSaid.v
    const v = await looked()
    if (!v || !fresh || [...WHAT].every((k) => v[k])) return v
    // A no from the running helper: what a new process gets (macOS gives a running app a switch
    // turned on since it started only once it's started again), and the helper started again for it.
    const p = await probe({ maxAge: now() < watchUntil ? PROBE_WATCH_MS : PROBE_MS })
    const newer = p && !p.error ? [...WHAT].filter((k) => p[k] === true && !v[k]) : []
    if (!newer.length) return v
    const what = newer.join(',')
    if (restartedFor.what === what && now() - restartedFor.at < RESTART_MS && !restarting) return { ...v, stale: newer }
    if (!restarting) {
      restartedFor = { at: now(), what }
      try { onRestart?.(newer) } catch { /* said elsewhere */ }
      restarting = (async () => { stop(); starts.length = 0; return start() })().finally(() => { restarting = null })
    }
    await restarting
    const v2 = await looked()
    if (!v2) return null
    const still = newer.filter((k) => !v2[k])
    return still.length ? { ...v2, stale: still } : v2
  }
  // A new process's answer (the helper starts it: bridgescreen --probe), kept maxAge ms.
  async function probe({ maxAge = 0 } = {}) {
    if (probeSaid.v && now() - probeSaid.at <= maxAge) return { ...probeSaid.v }
    if (!(await start())) return null
    send({ t: 'probe' })
    const v = await waitFor('probe', 8000)
    if (!v || v.error) probeError = { at: now(), error: v?.error || 'no answer' }
    return v && !v.error ? v : null
  }
  async function diag() {
    if (!(await start())) return null
    send({ t: 'diag' })
    return waitFor('diag', 10_000)
  }
  function watch(ms) { watchUntil = Math.max(watchUntil, now() + Math.max(0, Number(ms) || 0)) }
  // Whether a run needing any of kinds can go now: as Bridge AI Screen's, or (handing over) as the
  // app's own. { helper, own, any }.
  async function allowed(kinds) {
    const h = await status().catch(() => null)
    let mine = null
    try { mine = own() } catch { /* none */ }
    const helper = !!h && kinds.some((k) => h[k])
    const ownHas = !!mine && kinds.some((k) => mine[k])
    return { helper, own: ownHas, any: helper || ownHas }
  }
  // The app's kept state, held by Bridge AI Screen (in the keychain, as its own: native/bridgescreen.swift
  // kept): { v } (v null when none is kept), or null when it can't be asked. keep(v): true once kept.
  async function kept() {
    if (!(await start())) return null
    send({ t: 'kept' })
    return waitFor('kept', 5000)
  }
  async function keep(v) {
    if (typeof v !== 'string' || !(await start())) return false
    send({ t: 'keep', v })
    return (await waitFor('stored', 5000)) === true
  }
  // Touch ID or the login password, asked by Bridge AI Screen (LocalAuthentication's
  // deviceOwnerAuthentication: what synthetic clicks and keys can't give), for reason (it finishes
  // macOS's "Bridge AI Screen is trying to …"). One at a time. { ok } or { ok: false, why }, in words.
  let authing = null
  async function auth(reason) {
    if (authing) return { ok: false, why: 'Bridge AI\'s helper is already asking for Touch ID or your password.' }
    authing = (async () => {
      if (!(await start())) return { ok: false, why: 'Bridge AI\'s helper isn\'t running, so Touch ID or your password can\'t be asked for.' }
      send({ t: 'auth', reason: String(reason || '').slice(0, 200) })
      const r = await waitFor('authed', 180_000)
      if (r?.ok) return { ok: true }
      const why = { unavailable: 'This Mac can\'t ask for Touch ID or your password now, so this can\'t be done.', cancelled: 'Touch ID or your password wasn\'t given, so nothing changed.', declined: 'Touch ID or your password wasn\'t given, so nothing changed.' }[r?.why] || 'Touch ID or your password wasn\'t given, so nothing changed.'
      return { ok: false, why }
    })().finally(() => { authing = null })
    return authing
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
    gone(p, null, { asked: true })
    try { p.stdin.end() } catch { /* gone */ }
    try { p.kill('SIGTERM') } catch { /* gone */ }
  }
  async function restart() {
    stop()
    starts.length = 0
    return start()
  }

  // ---------- the server's pipe ----------
  // One JSON object a line each way, as the helper's own, for what the server runs (relayAllows: a
  // call's windows and names, control from your devices, Extract Text's picker): spawn, in, eof, kill,
  // status and ask, each passed on under a channel of the app's own, so the server's channels and the
  // app's never meet. Anything else is refused. When the pipe closes (the server ended), whatever it
  // started is stopped.
  function relay(sock, { controlOn = () => false, tmp = os.tmpdir(), looks = {} } = {}) {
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
        const args = Array.isArray(m.args) && m.args.length <= 64 && m.args.every((a) => typeof a === 'string' && a.length <= 4096) ? m.args : null
        const allowed = args && TOOLS.has(m.tool) ? relayAllows(m.tool, args, { controlOn, tmp, looks }) : { ok: false, why: 'refused' }
        if (!allowed.ok) return reply({ t: 'spawn-error', ch, error: allowed.why })
        const c = spawnTool(m.tool, args)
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
      // (One app: what macOS says for Bridge AI itself, never the helper's own.)
      if (m.t === 'status') { const v = oneApp ? await ownLook({ fresh: m.fresh === true }) : await status({ fresh: m.fresh === true }); return reply({ t: 'status', n: m.n ?? null, ...(v || { error: oneApp ? 'failed' : info.error || 'failed' }) }) }
      // (Only Screen Recording, for a meeting's Allow: the rest are asked from the app's own windows.)
      if (m.t === 'ask') { const v = m.what === 'screen' ? await (oneApp ? askAsOwn('screen') : ask('screen')) : null; return reply({ t: 'asked', n: m.n ?? null, what: m.what, allowed: v }) }
      if (m.t === 'state') return reply({ t: 'state', n: m.n ?? null, ...(oneApp ? ownState() : state()) })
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

  const state = () => ({ ...info, probeError, why: info.error ? WHY[info.error] || WHY.failed : null, trouble: trouble && now() - trouble.at < 10 * 60_000 ? { ...trouble, said: WHY[trouble.why] || WHY.failed, history: history.map((x) => ({ ...x, said: WHY[x.why] || WHY.failed })) } : null })
  if (!oneApp) return { start, spawn: spawnTool, run, status, probe, diag, watch, allowed, ask, auth, kept, keep, state, relay, stop, restart, ready: () => info.ready }

  // ---------- one app: what Bridge AI itself may do, and asked as Bridge AI ----------
  // (Read without asking anything: ownStatus, a new process's reading when fresh, kept a moment.)
  let ownSaid = { at: 0, v: null }
  // (Asked at once by several, one reading: a fresh one already under way is the answer for each.)
  let ownLooking = null
  async function ownLook({ fresh = false } = {}) {
    if (!fresh && ownSaid.v && now() - ownSaid.at < STATUS_MS) return ownSaid.v
    if (ownLooking) return ownLooking
    ownLooking = (async () => {
      const v = await Promise.resolve(typeof ownStatus === 'function' ? ownStatus({ fresh }) : null).catch(() => null)
      if (!v || typeof v !== 'object') return null
      // (With usable: whether the running app can record yet, once Screen Recording is on: main.js.)
      const four = { ...fourOf(v), ...(typeof v.usable === 'boolean' ? { usable: v.usable } : {}) }
      ownSaid = { at: now(), v: four }
      return four
    })().finally(() => { ownLooking = null })
    return ownLooking
  }
  const parse = (out) => { try { return JSON.parse(String(out || '').trim().split('\n').pop()) } catch { return null } }
  // macOS's question, as Bridge AI: Screen Recording by callwatch screen-ask and Input Monitoring by
  // bridgekeys listen-ask, each run as the app's own; Accessibility and posting keys by the app
  // itself (askOwn). true once allowed, false, or null when it couldn't be asked.
  async function askAsOwn(what) {
    if (!WHAT.has(what)) return null
    let r = null
    if (what === 'screen') r = parse((await run('callwatch', ['screen-ask'], { timeout: 120_000 })).stdout)?.allowed
    else if (what === 'listen') r = parse((await run('bridgekeys', ['listen-ask'], { timeout: 120_000 })).stdout)?.allowed
    else r = await Promise.resolve(typeof askOwn === 'function' ? askOwn(what) : null).catch(() => null)
    ownSaid = { at: 0, v: null }
    return typeof r === 'boolean' ? r : null
  }
  // (Where the tools aren't in the build: said as missing, the one reason a run can't start here.)
  function ownState() {
    const file = toolFile('bridgekeys')
    const error = !toolsHere() ? 'second' : platform !== 'darwin' || !file || !exists(file) ? 'missing' : null
    return { ready: !error, pid: null, how: 'own', error, why: error ? WHY[error] : null, probeError: null, trouble: null, keeper: state() }
  }
  return {
    start, spawn: spawnTool, run, kept, keep, relay, stop, restart,
    status: async ({ fresh = false } = {}) => ownLook({ fresh }),
    probe: async () => { const v = await ownLook({ fresh: true }); return v ? { ...v, pid: null, responsible: null, how: 'own' } : null },
    allowed: async (kinds) => { const v = await ownLook({ fresh: false }); const own = !!v && kinds.some((k) => v[k]); return { helper: false, own, any: own } },
    ask: askAsOwn,
    watch: () => {},
    diag: async () => null,
    auth: async () => ({ ok: false, why: 'Nothing here asks for Touch ID or your password.' }),
    state: ownState,
    ready: () => ownState().ready,
    oneApp: true,
  }
}

// Whether this run of the app is a second copy, which never starts Bridge AI Screen: one with a data
// folder or port of its own (BRIDGE_HOME, BRIDGE_PORT), or whose home isn't the account's own (home:
// the user database's, os.userInfo, never the environment): HOME or CFFIXED_USER_HOME set to another
// folder, or Electron's profile (userData) outside the account's ~/Library/Application Support.
function secondCopy({ env = process.env, home = null, userData = '' } = {}) {
  const real = (x) => { try { return fs.realpathSync(x) } catch { return path.resolve(x) } }
  const same = (a, b) => !!a && !!b && real(a) === real(b)
  const under = (f, dir) => { if (!f || !dir) return false; const rel = path.relative(real(dir), real(f)); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel) }
  return !!(env.BRIDGE_HOME || env.BRIDGE_PORT) || !home || !same(env.HOME || '', home) ||
    (env.CFFIXED_USER_HOME != null && !same(env.CFFIXED_USER_HOME, home)) || !under(userData, path.join(home, 'Library', 'Application Support'))
}

// A tool's file: inside Bridge AI Screen's app in the built Mac app (Contents/Helpers/Bridge AI
// Screen.app/Contents/MacOS), else the clone's native/bin.
function toolFile(name, { packaged, execPath = process.execPath, root }) {
  if (packaged) return path.join(path.dirname(execPath), '..', 'Helpers', 'Bridge AI Screen.app', 'Contents', 'MacOS', name)
  return path.join(root, 'native', 'bin', name)
}

module.exports = { create, TOOLS, WHY, CALL_APPS, BROWSER_IDS, childOf, needs, routeFor, relayAllows, toolFile, secondCopy }
