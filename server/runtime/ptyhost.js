// The terminal host: a small process that owns the built-in runtime's terminals (node-pty, with a
// headless xterm keeping each screen), so agents keep running while Bridge AI's server quits,
// restarts or updates, the way a tmux or herdr server does. The server starts it (detached, on
// the same Node or Electron binary it runs on) and drives it over a local socket in a folder only
// you can open (a named pipe with a random name on Windows). Nothing listens on the network, and
// every connection must first prove it holds the random token the host wrote in host.json, in the
// data folder (after the host has proved it does: the token itself is never sent).
//
//   node ptyhost.js <folder> <socket>
//
// The protocol: one JSON object per line, kept small so the host rarely changes. A server works
// with a host only when their PROTOCOL (screen.js) matches. These two never change, so any
// server can stop any host it finds:
//   { t: 'hello', n, nonce, protocol, control, keep } -> { re: n, nonce, proof } (the host's proof, hostid.js)
//     then { t: 'proof', n, proof } (the server's) -> { re: n, ok, protocol, pid, version, dir }
//   (An older server's hello gives the token itself: { t: 'hello', n, token, protocol, control, keep }.)
//   { t: 'quit' }   end every terminal, then exit
// The rest, after a hello with the same protocol (control: true makes that connection the
// server's; there's one at a time):
//   spawn { n, id, file, args, cwd, env, cols, rows, meta, ends } -> { re: n, ok, pid } (ends: over when
//     the server's connection is, whatever keep says; a host that can says ends in its answer to hello)
//   write { id, data } · resize { id, cols, rows } · kill { id, signal }
//   press { n, id, data, got } -> { re: n, ok, sent }: written only if the server has all that terminal has
//     printed (got: how much of it came, since its spawn or attach). A host that can says press in its
//     answer to hello
//   list { n } -> { re: n, terms: [{ id, pid, cols, rows, title, startedAt, lastOutput, meta, exited }] }
//   attach { n, id } -> { re: n, ok, screen, cols, rows } (its screen and scrollback), then its output
//   keep { on }     whether terminals outlive the server (Settings › Keep agents running)
// Events: { ev: 'data', id, d } · { ev: 'exit', id, code, signal } · { ev: 'ending', why } (stopped from outside)
// It exits by itself once it has no terminals and no server, and ends its terminals when the
// server goes away with keep off, or, those that end with it, at once (stopNow). It keeps its socket where host.json says (keepSocket), and SIGUSR2
// asks it to look now: a server found nothing listening there (hostlink.js reach).
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pty from 'node-pty'
import headless from '@xterm/headless'
import { PROTOCOL, SCROLLBACK, snapshot, watchModes } from './screen.js'
import { TITLE, SOCK_MAX, processOf, idAt, NONCE, nonce, proof, sameProof } from './hostid.js'

const { Terminal } = headless
const IS_WIN = process.platform === 'win32'
const DIR = process.argv[2]
let SOCK = process.argv[3] // (somewhere else if its folder is taken from it: listenAgain)
if (!DIR || !SOCK) { console.error('usage: ptyhost.js <folder> <socket>'); process.exit(2) }
// How it shows in ps and Activity Monitor, instead of the app's own path: so it's clear what it
// is, and so updating the app (which stops whatever runs from inside it) leaves it running.
process.title = TITLE

const INFO = path.join(DIR, 'host.json')
const infoPid = () => { try { return JSON.parse(fs.readFileSync(INFO, 'utf8')).pid } catch { return null } }
const VERSION = (() => { try { return JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8')).version } catch { return null } })()
const TOKEN = crypto.randomBytes(32).toString('hex')
const startedAt = Date.now()
const terms = new Map() // id -> { id, p, term, pid, title, startedAt, lastOutput, meta, exited }
let ctl = null // the server's connection
let keep = true
let idleTimer = null
let ending = false
let server = null // listening for servers
let sockId = null // the socket it listens on, as lstat has it (device and inode)
let again = false // listening again, under way
let started = null // when it started, as the system has it (hostid.js)
// Whether the socket at SOCK is still the one it listens on.
const ownSocket = () => IS_WIN || (!!sockId && (() => { try { return idAt(SOCK) === sockId } catch { return false } })())
// A folder made for a move, or a new start where the name was taken: the name, then -XXXXXX.
const MOVED = /^(bridge-ai-\d+-[0-9a-f]{12})-[A-Za-z0-9]{6}$/

const log = (...a) => console.log(new Date().toISOString(), ...a)
process.on('uncaughtException', (e) => log('error:', e?.stack || e)) // one bad terminal mustn't end the others
process.on('SIGHUP', () => {})
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => end(sig))
if (!IS_WIN) process.on('SIGUSR2', () => keepSocket())

const send = (c, m) => {
  if (c.sock.destroyed) return
  // A server that stopped reading (paused, hung) would make this grow without end: let it go;
  // it reconnects and picks the terminals up again.
  if (c.sock.writableLength > 64 * 1024 * 1024) { log('server not reading; dropping it'); return c.sock.destroy() }
  c.sock.write(`${JSON.stringify(m)}\n`)
}
const alive = () => [...terms.values()].filter((t) => !t.exited)

// Nothing left to keep and nobody to keep it for: exit (after a moment, in case a server is on its way).
function idle(ms = 3000) {
  clearTimeout(idleTimer)
  if (ctl || alive().length) return
  idleTimer = setTimeout(() => { if (!ctl && !alive().length) end('idle') }, ms)
}

// End every terminal (a hangup, as when a terminal window closes; then a kill for any that stay),
// tidy up and exit.
async function end(why) {
  if (ending) return
  ending = true
  log(`ending (${why}): ${alive().length} terminal(s)`)
  // No newcomers: a server starting now gets a host of its own, not this one that's ending its
  // terminals (it would end the new ones too). (Only its own socket: closing removes whatever is at
  // its path, by now perhaps another host's.)
  if (ownSocket()) {
    server?.close()
    // (Its folder too, one made for a move or a new start beside another's name, once it's empty.)
    const dir = path.dirname(SOCK)
    if (MOVED.test(path.basename(dir))) try { if (ownFolder(dir)) fs.rmdirSync(dir) } catch { /* not empty */ }
  }
  try { if (infoPid() === process.pid) fs.rmSync(INFO) } catch { /* gone */ }
  // Stopped from outside (the computer shutting down, say): the server hears it first, so it keeps
  // these on its list to reopen afterwards instead of taking each off as it ends.
  if (ctl && (why === 'SIGTERM' || why === 'SIGINT')) { send(ctl, { ev: 'ending', why }); await new Promise((r) => setTimeout(r, 250)) }
  const group = (t, sig) => { try { process.kill(-t.pid, sig) } catch { /* gone, or no group */ } }
  for (const t of alive()) {
    try { t.p.kill() } catch { /* gone */ }
    if (!IS_WIN) group(t, 'SIGHUP')
  }
  for (let i = 0; i < 30 && alive().length; i++) await new Promise((r) => setTimeout(r, 50))
  if (!IS_WIN) for (const t of alive()) group(t, 'SIGKILL')
  process.exit(0)
}

// Those that end with the server (ends): agents on a model of this computer's, which ask it at an
// address of the server's. Without it another program could be there, and be told what the agent asks
// or tell it what to do. So nothing of theirs runs a moment longer: held still first, so nothing gets
// away while what each has running is found (its commands have the address too), then ended. No longer
// listed: the next server starts them again.
function stopNow(those) {
  if (!those.length) return
  if (!IS_WIN) for (const t of those) try { process.kill(-t.pid, 'SIGSTOP') } catch { /* gone */ }
  const all = new Set(those.map((t) => t.pid))
  if (!IS_WIN) {
    try {
      const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8', timeout: 2000, env: { ...process.env, PATH: `/bin:/usr/bin:${process.env.PATH || ''}` } }).split('\n').map((l) => l.trim().split(/\s+/).map(Number))
      for (let n = 0; n !== all.size;) { n = all.size; for (const [pid, up] of rows) if (all.has(up) && pid > 1) all.add(pid) }
    } catch { /* its own group, below */ }
    for (const t of those) try { process.kill(-t.pid, 'SIGKILL') } catch { /* gone */ }
    for (const pid of all) try { process.kill(pid, 'SIGKILL') } catch { /* gone */ }
  }
  for (const t of those) { try { t.p.kill() } catch { /* gone */ } forget(t) }
  log(`ended ${those.length} terminal(s) that end with the server`)
}

const int = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) | 0))
const str = (v) => (typeof v === 'string' ? v : '')

function spawnTerm(c, m) {
  const id = str(m.id)
  if (!id || id.length > 200) throw new Error('bad id')
  if (terms.has(id)) throw new Error(`${id} is already running`)
  const cols = int(m.cols, 2, 1000)
  const rows = int(m.rows, 2, 1000)
  const env = Object.fromEntries(Object.entries(m.env || {}).filter(([, v]) => typeof v === 'string'))
  const p = pty.spawn(str(m.file), Array.isArray(m.args) ? m.args.map(String) : [], { name: 'xterm-256color', cols, rows, cwd: str(m.cwd) || undefined, env })
  const t = { id, p, term: new Terminal({ cols, rows, scrollback: SCROLLBACK, allowProposedApi: true }), pid: p.pid, title: '', startedAt: Date.now(), lastOutput: 0, meta: m.meta ?? null, ends: m.ends === true, exited: null }
  t.term.onTitleChange((s) => { t.title = s })
  watchModes(t.term)
  p.onData((d) => {
    if (terms.get(id) !== t) return // (forgotten: ended with the server)
    t.lastOutput = Date.now()
    t.term.write(d)
    const s = ctl?.subs.get(id)
    if (s === undefined) return
    if (s) s.push(d) // waiting for its screen to be sent first
    else tell(t, d)
  })
  p.onExit(({ exitCode, signal }) => {
    if (terms.get(id) !== t) return idle()
    t.exited = { code: exitCode, signal: signal || null }
    // After anything already on its way (a screen being sent), so the server sees it in order.
    t.term.write('', () => {
      if (ctl?.subs.has(id)) { send(ctl, { ev: 'exit', id, code: exitCode, signal: signal || null }); forget(t) }
      // Nobody to tell: kept, as ended, until a server asks (list). (Not one that ended with its server.)
      else if (!ctl && t.ends) forget(t)
      idle()
    })
  })
  terms.set(id, t)
  c.subs.set(id, null)
  t.told = 0
  log(`started ${id} (pid ${t.pid})`)
  return { pid: t.pid }
}
// What it prints, sent to the server, and how much that is since its spawn or attach there (press).
function tell(t, d) {
  t.told += d.length
  send(ctl, { ev: 'data', id: t.id, d })
}
// Enter, say, on what the server has looked at: only while that's all there is. What the program has printed
// by now is read first (a whole turn of the event loop: a terminal with something to read is read in it), so
// a question it has drawn, on its way to the server, is never answered by it. One it draws from here on can be.
async function press(t, m) {
  for (let i = 0; i < 2; i++) await new Promise((r) => setImmediate(r))
  if (t.exited || terms.get(t.id) !== t) throw new Error('gone')
  if (ctl?.subs.get(t.id) !== null || t.told !== m.got) return { sent: false }
  t.p.write(str(m.data))
  return { sent: true }
}
function forget(t) {
  terms.delete(t.id)
  ctl?.subs.delete(t.id)
  try { t.term.dispose() } catch { /* fine */ }
}

// The terminal's screen and scrollback as they are now, then everything it prints after, in order.
function attachTerm(c, m, reply) {
  const t = terms.get(str(m.id))
  if (!t || t.exited) return reply({ error: 'gone' })
  c.subs.set(t.id, [])
  t.term.write('', () => {
    const held = c.subs.get(t.id)
    if (!Array.isArray(held) || c !== ctl) return
    reply({ ok: true, screen: snapshot(t.term, t.title), cols: t.term.cols, rows: t.term.rows })
    t.told = 0
    for (const d of held) tell(t, d)
    c.subs.set(t.id, null)
  })
}

function list(told) {
  const out = [...terms.values()].map((t) => ({ id: t.id, pid: t.pid, cols: t.term.cols, rows: t.term.rows, title: t.title, startedAt: t.startedAt, lastOutput: t.lastOutput, meta: t.meta, exited: t.exited }))
  if (told) for (const t of [...terms.values()]) if (t.exited) forget(t) // the server knows now
  return out
}

// Connections that didn't prove they're a server's: ended, and counted, said in the log at most once a
// minute (anything that can connect could otherwise fill it).
let refused = 0
let refusedSaid = 0
function refuse(c, reply) {
  reply({ error: 'token' })
  c.refused = true
  c.sock.end()
  refused++
  if (Date.now() - refusedSaid < 60000) return
  log(`refused ${refused} connection(s) that didn't prove they're Bridge AI's server`)
  refused = 0
  refusedSaid = Date.now()
}

function onMessage(c, m) {
  const reply = (r) => { if (m.n) send(c, { re: m.n, ...r }) }
  if (!c.authed) {
    // A server's hello with a nonce: this host proves first, with one of its own; then the server.
    if (m.t === 'hello' && m.token == null && NONCE.test(str(m.nonce)) && !c.hello) {
      c.hello = m
      c.nonce = nonce()
      return reply({ nonce: c.nonce, proof: proof(TOKEN, 'host', m.nonce, c.nonce) })
    }
    let hello = null
    if (m.t === 'proof' && c.hello) { if (sameProof(m.proof, proof(TOKEN, 'server', c.nonce, c.hello.nonce))) hello = c.hello }
    // (An older server's hello, with the token itself.)
    else if (m.t === 'hello' && !c.hello) { const given = Buffer.from(str(m.token)); const want = Buffer.from(TOKEN); if (given.length === want.length && crypto.timingSafeEqual(given, want)) hello = m }
    if (!hello) return refuse(c, reply)
    c.authed = true
    c.same = hello.protocol === PROTOCOL
    const about = { protocol: PROTOCOL, pid: process.pid, version: VERSION, startedAt, dir: DIR, ends: 1, press: 1 }
    if (c.same && hello.control) {
      if (ctl && !ctl.sock.destroyed) return reply({ error: 'busy', ...about })
      ctl = c
      keep = hello.keep !== false
      clearTimeout(idleTimer)
    }
    return reply({ ok: true, ...about })
  }
  if (m.t === 'quit') return end('asked')
  if (!c.same) return reply({ error: 'protocol' })
  const t = terms.get(str(m.id))
  try {
    switch (m.t) {
      case 'write': if (t && !t.exited) t.p.write(str(m.data)); break
      case 'press': if (c !== ctl) throw new Error('not the server'); if (!t) throw new Error('gone'); press(t, m).then((r) => reply({ ok: true, ...r }), (e) => reply({ error: e.message })); break
      case 'resize': if (t && !t.exited) { const cols = int(m.cols, 2, 1000); const rows = int(m.rows, 2, 1000); t.p.resize(cols, rows); t.term.resize(cols, rows) } break
      case 'kill': if (t && !t.exited) t.p.kill(IS_WIN ? undefined : str(m.signal) || undefined); break
      case 'keep': if (c === ctl) keep = !!m.on; break
      case 'list': reply({ ok: true, terms: list(c === ctl) }); break
      case 'spawn': if (c !== ctl) throw new Error('not the server'); reply({ ok: true, ...spawnTerm(c, m) }); break
      case 'attach': if (c !== ctl) throw new Error('not the server'); attachTerm(c, m, reply); break
      default: reply({ error: `unknown: ${str(m.t).slice(0, 40)}` })
    }
  } catch (e) { reply({ error: e.message }) }
}

function onConnection(sock) {
  const c = { sock, authed: false, same: false, subs: new Map() }
  let buf = ''
  sock.setEncoding('utf8')
  // A connection that doesn't say hello soon isn't Bridge AI.
  const shy = setTimeout(() => { if (!c.authed) sock.destroy() }, 5000)
  sock.on('data', (chunk) => {
    let from = buf.length
    buf += chunk
    let i
    while ((i = buf.indexOf('\n', from)) >= 0) {
      const line = buf.slice(0, i)
      buf = buf.slice(i + 1)
      from = 0
      let m
      try { m = JSON.parse(line) } catch { continue }
      if (m && typeof m === 'object') {
        // (One that hasn't proved itself never makes it say more than refuse does.)
        if (c.authed) onMessage(c, m)
        else try { onMessage(c, m) } catch { refuse(c, () => {}) }
      }
      if (sock.destroyed || c.refused) return
    }
    if (buf.length > 64 * 1024 * 1024) sock.destroy()
  })
  sock.on('error', () => {})
  sock.on('close', () => {
    clearTimeout(shy)
    if (c !== ctl) return
    ctl = null
    if (ending) return
    for (const t of [...terms.values()]) if (t.ends && t.exited) forget(t)
    stopNow(alive().filter((t) => t.ends))
    if (!keep) return end('server gone, Keep agents running is off')
    log(`server gone; keeping ${alive().length} terminal(s)`)
    idle()
  })
}

// Already one here (two servers starting at once)? Then leave it be. A socket file nobody answers
// on is left over from a host that's gone.
if (!IS_WIN && fs.existsSync(SOCK)) {
  const answered = await new Promise((resolve) => {
    const s = net.connect(SOCK)
    s.once('connect', () => { s.destroy(); resolve(true) })
    s.once('error', () => resolve(false))
  })
  if (answered) { log('another host is already running here'); process.exit(0) }
  fs.rmSync(SOCK, { force: true })
}
// The socket servers reach it on, kept there. In the temporary folder (the data folder's path too
// long for a socket, hostlink.js socketPath), it and its folder are touched each hour so a cleaner of
// temporary files leaves them: macOS's own takes only plain files, but others take anything unused
// for days (tmpwatch, cleaning apps, someone emptying the folder). Gone anyway, or its folder with
// it, it's listened on again, as nobody could reach this host otherwise. Each hour, and when a server
// asks (SIGUSR2).
// A listener that serves while it's the one host.json names; one left behind by listening again
// takes nobody.
function listener() {
  const s = net.createServer((sock) => (s === server ? onConnection(sock) : sock.destroy()))
  return s
}
// Those left behind (olds): each closed once there's nothing at its path but its own socket, or
// nothing (closing removes whatever is there), and its folder with it, if it was one made for a move
// and is empty.
let olds = []
function tidy() {
  olds = olds.filter((o) => {
    let there = null
    try { there = idAt(o.at) } catch { /* nothing there */ }
    if (there && there !== o.id) return true
    o.s.close()
    const dir = path.dirname(o.at)
    if (dir !== path.dirname(SOCK) && MOVED.test(path.basename(dir))) try { if (ownFolder(dir)) fs.rmdirSync(dir) } catch { /* not empty */ }
    return false
  })
}
function keepSocket() {
  if (IS_WIN || !sockId || ending || again) return
  tidy()
  let id = null
  try { id = idAt(SOCK) } catch { /* gone */ }
  if (id === sockId) {
    if (path.dirname(SOCK) !== DIR) {
      const now = new Date()
      // (As themselves: lutimes never follows a link.)
      for (const p of [SOCK, path.dirname(SOCK)]) try { fs.lutimesSync(p, now, now) } catch { /* a cleaner may take it sooner */ }
    }
    // host.json still this host's, but not saying where it listens now (it couldn't be written last
    // time, or an older copy came back with a cloud drive's sync): written again.
    const i = (() => { try { return JSON.parse(fs.readFileSync(INFO, 'utf8')) } catch { return null } })()
    if (i?.pid === process.pid && (i.sock !== SOCK || i.sockId !== sockId)) saveInfo()
    return
  }
  listenAgain()
}
// A folder that's yours alone: a folder, not a link put there (lstat: never followed), and yours,
// only you able to open it (as hostlink.js privateDir makes it).
function ownFolder(dir) {
  const st = fs.lstatSync(dir)
  if (!st.isDirectory() || st.uid !== process.getuid()) return false
  if (st.mode & 0o077) fs.chmodSync(dir, 0o700)
  return true
}
// Listened on again: at the same path, its folder made again if that's gone too. Or, when its place is
// taken (its folder isn't yours any more: on a /tmp everyone shares, someone else can take the name
// once it's gone; or something else is at its path, never removed, not being this host's), in a new
// folder with a name nobody can guess, beside the first one's name (never one made from a new one's:
// hostlink.js sockFolder knows those two). host.json then says where, and which socket it is.
function listenAgain() {
  const dir = path.dirname(SOCK)
  const cant = (why) => log(`its socket is gone, and it can't listen again: ${why}`)
  let at = SOCK
  try {
    try { fs.mkdirSync(dir, { mode: 0o700 }) } catch (e) { if (e.code !== 'EEXIST') throw e }
    let taken = !ownFolder(dir)
    if (!taken) try { fs.lstatSync(SOCK); taken = true } catch { /* free */ }
    if (taken) {
      if (dir === DIR) return cant('something else is at its path')
      const first = path.join(path.dirname(dir), path.basename(dir).replace(MOVED, '$1'))
      if (Buffer.byteLength(first) + 12 > SOCK_MAX) return cant('its place is taken, and a new folder\'s path would be too long')
      at = path.join(fs.mkdtempSync(`${first}-`), 'sock')
      log('its socket\'s place is taken; listening in a new folder')
    }
  } catch (e) { return cant(e.message) }
  again = true
  // (The one before left behind: at the same path, closed now, its socket being gone, before this one's made there.)
  olds.push({ s: server, at: SOCK, id: sockId })
  tidy()
  const s = listener()
  server = s
  s.on('error', (e) => {
    again = false
    cant(e.message)
    if (at !== SOCK) try { fs.rmdirSync(path.dirname(at)) } catch { /* not empty */ }
  })
  s.listen(at, () => {
    // (Whatever fails here, it looks again next time.)
    try {
      sockId = idAt(at)
      SOCK = at
      fs.chmodSync(at, 0o600)
      log('its socket was gone; listening again')
      // (host.json says where and which, unless it names another host by now.)
      if (infoPid() === process.pid) saveInfo()
    } catch (e) { cant(e.message) } finally { again = false }
  })
}
// host.json: how a server finds and reaches it. (execArgv: what Node was started with, which its title
// hides from ps: in the built app, the server's own flags, lockdown.js among them;
// scripts/smokewindows.js checks it. started: when it started as the system has it, so a server can
// tell it from a program given its pid later; proves: it proves it holds the token before a server
// does, hostid.js; dir: the folder it's for; sockId: which socket at sock is its own.)
// (Not saved, as on a full disk: said, and tried again at the next check, keepSocket.)
function saveInfo() {
  try { writeInfo() } catch (e) { log(`couldn't update host.json (${e.message}); trying again later`) }
}
function writeInfo() {
  const tmp = `${INFO}.${process.pid}`
  fs.writeFileSync(tmp, JSON.stringify({ pid: process.pid, protocol: PROTOCOL, version: VERSION, sock: SOCK, sockId, token: TOKEN, startedAt, started, proves: 1, dir: DIR, execArgv: process.execArgv }), { mode: 0o600 })
  fs.renameSync(tmp, INFO)
}
server = listener()
server.on('error', (e) => { log(`can't listen on ${SOCK}: ${e.message}`); process.exit(1) })
server.listen(SOCK, async () => {
  if (!IS_WIN) {
    fs.chmodSync(SOCK, 0o600)
    sockId = idAt(SOCK)
    setInterval(keepSocket, Number(process.env.BRIDGE_HOST_KEEP_MS) || 60 * 60 * 1000).unref()
    started = (await processOf(process.pid))?.start ?? null
  }
  writeInfo()
  log(`listening (protocol ${PROTOCOL}, Bridge AI ${VERSION}, pid ${process.pid}, ${process.versions.electron ? `Electron ${process.versions.electron}` : `Node ${process.version}`})`)
  // Started for a server that never came: don't linger.
  idle(30000)
})
