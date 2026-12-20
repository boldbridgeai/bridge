// The server's side of the terminal host (ptyhost.js): find the one running for this data folder,
// or start it, and drive its terminals. Each terminal here looks like a node-pty one (write,
// resize, kill, onData, onExit), so the built-in runtime treats both the same.
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { DATA, NODE, IS_WIN, OWN_NODE_FLAGS, keepRootList } from '../paths.js'
import { PROTOCOL } from './screen.js'
import { TITLE, SOCK_MAX, processOf, NONCE, nonce, proof, sameProof } from './hostid.js'

const HOST_JS = fileURLToPath(new URL('./ptyhost.js', import.meta.url))
// host.json (the host's pid, socket and token), its log, and the socket itself when the path is
// short enough. Only you can open the folder.
export const DIR = path.join(DATA, 'host')
const INFO = path.join(DIR, 'host.json')
const LOG = path.join(DIR, 'host.log')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const running = (pid) => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }
// A pid that's one process's: never 0, 1 or below (a group, every process), whatever a host says.
const onePid = (pid) => Number.isInteger(pid) && pid > 1

// A folder that's yours alone: made 0700, and refused if someone else owns it or it's a link.
function privateDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (IS_WIN) return dir
  const st = fs.lstatSync(dir)
  if (!st.isDirectory() || st.uid !== process.getuid()) throw new Error(`${dir} isn't a folder of yours`)
  if (st.mode & 0o077) fs.chmodSync(dir, 0o700)
  return dir
}

// The name of the socket's folder outside the data folder: this data folder's, so its host.json
// can't lead a copy of the data folder elsewhere to another folder's host (sockFolder).
const sockName = () => `bridge-ai-${process.getuid()}-${crypto.createHash('sha256').update(DIR).digest('hex').slice(0, 12)}`
// In the data folder, unless that path is too long for a Unix socket (about 100 bytes). Then in a
// folder of that name only you can open: in Linux's runtime folder for you ($XDG_RUNTIME_DIR) or
// ~/.cache, else your temp folder (your own on a Mac; on Linux, /tmp, which everyone shares). If that
// name's taken there (someone else's folder, or a link), in a folder beside it with a name nobody can
// guess; host.json says where. On Windows, a named pipe with a random name, which only host.json (in
// your data folder) gives away.
function socketPath() {
  if (IS_WIN) return `\\\\.\\pipe\\bridge-ai-host-${crypto.randomBytes(16).toString('hex')}`
  const p = path.join(DIR, 'sock')
  if (Buffer.byteLength(p) <= 100) return p
  const fits = (base, more = 0) => !!base && path.isAbsolute(base) && Buffer.byteLength(path.join(base, sockName(), 'sock')) + more <= SOCK_MAX
  const places = [...(process.platform === 'linux' ? [process.env.XDG_RUNTIME_DIR, path.join(os.homedir(), '.cache')] : []), os.tmpdir()]
  for (const base of places.filter((b) => fits(b))) {
    try { return path.join(privateDir(path.join(base, sockName())), 'sock') } catch { /* taken: the next place */ }
  }
  if (!fits(os.tmpdir(), 7)) throw new Error('The temporary folder\'s path is too long for the terminal host\'s socket')
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), `${sockName()}-`)), 'sock')
}
// Whether sock is where this data folder's host would listen: in its folder, or in one named for it.
const sockFolder = (sock) => path.dirname(sock) === DIR || new RegExp(`^${sockName()}(-[A-Za-z0-9]{6})?$`).test(path.basename(path.dirname(sock)))

function readInfo() {
  try {
    if (!IS_WIN && fs.statSync(INFO).uid !== process.getuid()) return null
    const i = JSON.parse(fs.readFileSync(INFO, 'utf8'))
    return typeof i?.sock === 'string' && typeof i?.token === 'string' ? i : null
  } catch { return null }
}

// One of the host's terminals, shaped like node-pty's: what it prints before anyone listens is
// held, so nothing is lost between picking it up and wiring it to a screen.
class Term {
  constructor(link, id) { Object.assign(this, { link, id, pid: null, held: [], dataFns: [], exitFns: [], ended: null }) }
  onData(fn) { this.dataFns.push(fn); for (const d of this.held.splice(0)) fn(d) }
  onExit(fn) { this.exitFns.push(fn); if (this.ended) fn(this.ended) }
  data(d) { if (this.dataFns.length) for (const fn of this.dataFns) fn(d); else this.held.push(d) }
  exit(code, signal) { this.ended = { exitCode: code, signal }; for (const fn of this.exitFns) fn(this.ended) }
  write(data) { this.link.send({ t: 'write', id: this.id, data }) }
  resize(cols, rows) { this.link.send({ t: 'resize', id: this.id, cols, rows }) }
  kill(signal) { this.link.send({ t: 'kill', id: this.id, signal }) }
}

class Link {
  constructor(sock) {
    Object.assign(this, { sock, n: 0, waiting: new Map(), terms: new Map(), closed: false, leaving: false, onLost: null, onEnding: null, info: null })
    let buf = ''
    sock.setEncoding('utf8')
    sock.on('data', (chunk) => {
      let from = buf.length
      buf += chunk
      let i
      while ((i = buf.indexOf('\n', from)) >= 0) {
        const line = buf.slice(0, i)
        buf = buf.slice(i + 1)
        from = 0
        try { this.message(JSON.parse(line)) } catch { /* a bad line */ }
      }
    })
    sock.on('error', () => {})
    sock.on('close', () => {
      this.closed = true
      for (const w of this.waiting.values()) w(Object.assign(new Error('The terminal host went away'), { code: 'gone' }))
      this.waiting.clear()
      if (!this.leaving) this.onLost?.()
    })
  }
  send(m) { if (!this.closed) this.sock.write(`${JSON.stringify(m)}\n`) }
  request(m, ms = 15000) {
    const n = ++this.n
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.waiting.delete(n); reject(new Error('The terminal host didn\'t answer')) }, ms)
      this.waiting.set(n, (r) => { clearTimeout(t); if (r instanceof Error) reject(r); else if (r.error) reject(Object.assign(new Error(r.error), { code: r.error, reply: r })); else resolve(r) })
      this.send({ ...m, n })
    })
  }
  message(m) {
    if (m.re) { const w = this.waiting.get(m.re); this.waiting.delete(m.re); return w?.(m) }
    if (m.ev === 'ending') return this.onEnding?.()
    const t = this.terms.get(m.id)
    if (m.ev === 'data') t?.data(m.d)
    else if (m.ev === 'exit') { this.terms.delete(m.id); t?.exit(m.code, m.signal) }
  }
  get pid() { return this.info?.pid }
  async spawn(id, opts) {
    const t = new Term(this, id)
    this.terms.set(id, t)
    try {
      t.pid = (await this.request({ t: 'spawn', id, ...opts })).pid
      // (Its pid is signalled later, with what it started: botsessions.js stopShells.)
      if (!onePid(t.pid)) throw new Error('The terminal host gave no pid for it')
    } catch (e) { this.terms.delete(id); throw e }
    return t
  }
  // A terminal that's already running there: its screen and scrollback now, then its output.
  async attach(id) {
    const t = new Term(this, id)
    this.terms.set(id, t)
    try {
      const r = await this.request({ t: 'attach', id }, 60000)
      return { term: t, screen: r.screen, cols: r.cols, rows: r.rows }
    } catch (e) { this.terms.delete(id); throw e }
  }
  async list() { return ((await this.request({ t: 'list' })).terms || []).map((t) => ({ ...t, pid: onePid(t.pid) ? t.pid : null })) }
  setKeep(on) { this.send({ t: 'keep', on: !!on }) }
  // Let go: the host keeps its terminals if keep is on, and ends them if not.
  detach(keep) { this.leaving = true; this.setKeep(keep); this.sock.end() }
  // End every terminal and the host.
  quit() { this.leaving = true; this.send({ t: 'quit' }); this.sock.end() }
}

// A socket only you could have put there, where this data folder's host listens (sockFolder). Outside
// the data folder (socketPath): in a folder of yours that isn't a link (lstat: one put in its place is
// never followed), and itself yours. (In the data folder, it's in DIR, privateDir's.)
function ours(sock) {
  if (IS_WIN) return true
  if (!sockFolder(sock)) return false
  if (path.dirname(sock) === DIR) return true
  try {
    const dir = fs.lstatSync(path.dirname(sock))
    const st = fs.lstatSync(sock)
    return dir.isDirectory() && dir.uid === process.getuid() && st.isSocket() && st.uid === process.getuid()
  } catch { return false }
}

// Connect and say hello. Resolves the link, or null when nothing answers there, or what answers
// isn't the host: one that wrote proves in host.json proves it holds the token before this server says
// anything that would let another use it (hostid.js; only an older host is sent the token itself), and
// it must answer with host.json's pid (later signalled: retire, stop) and, if it says, this folder.
async function connect(info, { control, keep }) {
  if (!info || !ours(info.sock)) return null
  const sock = net.connect(info.sock)
  const ok = await new Promise((resolve) => {
    const t = setTimeout(() => { sock.destroy(); resolve(false) }, 2000)
    sock.once('connect', () => { clearTimeout(t); resolve(true) })
    sock.once('error', () => { clearTimeout(t); resolve(false) })
  })
  if (!ok) return null
  const link = new Link(sock)
  link.leaving = true // not lost until it's ours
  const its = (r) => r.pid === info.pid && onePid(r.pid) && (info.proves ? r.dir === DIR : r.dir == null || r.dir === DIR)
  let proved = !info.proves
  try {
    let r
    if (info.proves) {
      const mine = nonce()
      const host = await link.request({ t: 'hello', nonce: mine, protocol: PROTOCOL, control, keep }, 5000)
      if (!NONCE.test(String(host.nonce)) || !sameProof(host.proof, proof(info.token, 'host', mine, host.nonce))) throw new Error('not the host')
      proved = true
      r = await link.request({ t: 'proof', proof: proof(info.token, 'server', host.nonce, mine) }, 5000)
    } else r = await link.request({ t: 'hello', token: info.token, protocol: PROTOCOL, control, keep }, 5000)
    if (!its(r)) throw new Error('not the host')
    link.info = { ...info, version: r.version, protocol: r.protocol }
  } catch (e) {
    sock.destroy()
    if (e.code === 'busy' && proved && its(e.reply || {})) return { busy: true, pid: info.pid }
    if (e.message === 'not the host') console.log('Something at the terminal host\'s socket isn\'t the host; not using it')
    return null
  }
  link.leaving = false
  return link
}

// Whether host.json's pid is still the host that wrote it, not a program given that pid since: one of
// yours, called what the host calls itself, and started when host.json says, as the system records
// it (hostid.js: exactly, for a host that wrote down its start; for one from before that did, in the
// minute before the time it noted as it started, give or take the second the system gives it to).
async function isHost(info) {
  if (IS_WIN || !onePid(info?.pid)) return false
  try { process.kill(info.pid, 0) } catch { return false } // gone, or not yours
  const p = await processOf(info.pid)
  if (!p || p.title !== TITLE) return false
  if (typeof info.started === 'string') return p.start === info.started
  // (started there but null: it couldn't read its own, so it can't be told apart.)
  return !('started' in info) && Number.isFinite(info.startedAt) && p.at >= info.startedAt - 60000 && p.at <= info.startedAt + 1000
}

// Whether anything listens at sock, whatever it says (one slow to answer counts).
function listening(sock) {
  return new Promise((resolve) => {
    const s = net.connect(sock)
    const t = setTimeout(() => { s.destroy(); resolve(true) }, 2000)
    s.once('connect', () => { clearTimeout(t); s.destroy(); resolve(true) })
    s.once('error', () => { clearTimeout(t); resolve(false) })
  })
}

// Nothing of yours listens where host.json says, yet its host is still running its agents: a cleaner
// of temporary files (or someone) took its socket.
const unreachable = async (info) => !!info && sockFolder(info.sock) && await isHost(info) && !(ours(info.sock) && await listening(info.sock))

// That host asked to listen there again (SIGUSR2, ptyhost.js keepSocket). One that can't be asked
// (from before it could) or still doesn't answer is stopped, its terminals with it, so they start
// again in a new host, picking up their conversations, rather than run on where nothing can reach
// them. The link, or null.
async function reach(info, opts) {
  if (!(await unreachable(info))) return null
  if (typeof info.started === 'string') {
    // (Still it: listening took a moment.)
    if (!(await isHost(info))) return null
    try { process.kill(info.pid, 'SIGUSR2') } catch { return null }
    for (const until = Date.now() + 3000; Date.now() < until;) {
      await sleep(100)
      // (Where host.json says now: a host whose folder was taken listens in a new one.)
      const now = readInfo()
      const link = now?.pid === info.pid ? await connect(now, opts) : null
      if (link) { console.log(`Terminal host ${info.pid}: its socket was gone, so it was asked to listen again, and it's back`); return link }
    }
  }
  console.log(`Terminal host ${info.pid} is running, but its socket is gone and it can't be reached; stopping it, so its agents start again here, picking up their conversations`)
  await stop(info)
  return null
}

// Stop a host: SIGTERM (every version ends its terminals and exits), then SIGKILL if it's still there,
// each only while it's still that host (on Windows, where that can't be told, host.json's pid as it
// was). Gone before this returns, so it can't remove the next host's socket as it exits.
async function stop(info) {
  const still = async () => (IS_WIN ? onePid(info.pid) && running(info.pid) : isHost(info))
  if (!(await still())) return
  try { process.kill(info.pid, 'SIGTERM') } catch { return }
  for (let i = 0; i < 50 && running(info.pid); i++) await sleep(100)
  if (running(info.pid) && await still()) try { process.kill(info.pid, 'SIGKILL') } catch { /* gone */ }
  for (let i = 0; i < 20 && running(info.pid); i++) await sleep(100)
}

// A host from another version of Bridge AI that speaks another protocol: ask it to end its
// terminals and exit (the one message every version understands), make sure it's gone, and let
// the caller start them again, resuming their sessions.
async function retire(link) {
  const pid = link.pid
  console.log(`Terminal host ${pid} (Bridge AI ${link.info.version || '?'}, protocol ${link.info.protocol}) doesn't match this version (protocol ${PROTOCOL}); stopping it`)
  link.quit()
  for (let i = 0; i < 50 && running(pid); i++) await sleep(100)
  // (Signalled as stop does: host.json's pid, which it answered with, while it's still that host.)
  if (running(pid)) await stop(link.info)
}

function launch() {
  privateDir(DIR)
  const sock = socketPath()
  // A fresh log once it gets long.
  try { if (fs.statSync(LOG).size > 1024 * 1024) fs.rmSync(LOG) } catch { /* none yet */ }
  const out = fs.openSync(LOG, 'a', 0o600)
  try {
    // (On the app's Node with the server's own flags: lockdown.js first, SIGUSR1 opening nothing; the
    // list of the app's files it's held to there first, paths.js keepRootList.)
    keepRootList()
    const child = spawn(NODE.bin, [...OWN_NODE_FLAGS, HOST_JS, DIR, sock], { cwd: DIR, detached: true, stdio: ['ignore', out, out], windowsHide: true, env: { ...process.env, ...NODE.env } })
    child.on('error', () => {})
    child.unref()
  } finally { fs.closeSync(out) }
}

// The host for this data folder, as this server's: the one running, or a new one. Null when it
// can't be had (the caller then runs terminals itself); { busy } when another server has it.
export async function open({ keep = true } = {}) {
  const info = readInfo()
  let link = await connect(info, { control: true, keep }) || await reach(info, { control: true, keep })
  if (link && !link.busy && link.info.protocol !== PROTOCOL) { await retire(link); link = null }
  // Another server has it: likely one that's still on its way out. Give it a moment.
  for (let i = 0; i < 30 && link?.busy; i++) { await sleep(100); link = await connect(readInfo(), { control: true, keep }) }
  if (link) return link
  launch()
  for (let i = 0; i < 100; i++) {
    await sleep(i < 20 ? 50 : 100)
    link = await connect(readInfo(), { control: true, keep })
    if (link?.busy || link?.info?.protocol === PROTOCOL) return link
  }
  return null
}

// Stop the host from outside a server (npm run stop -- agents, or the herdr runtime taking over):
// its terminals end. True if there was one.
export async function stopHost() {
  const info = readInfo()
  const link = await connect(info, { control: false })
  if (!link && await unreachable(info)) { await stop(info); return true }
  if (!link || link.busy) return false
  const pid = link.pid
  link.quit()
  for (let i = 0; i < 50 && running(pid); i++) await sleep(100)
  return true
}
