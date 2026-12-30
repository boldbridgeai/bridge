// The terminal host's socket when the data folder's path is long (runtime/hostlink.js, ptyhost.js,
// hostid.js). A Unix socket's path has room for about 100 bytes, so with the data folder in a cloud
// drive or a deep folder, the host listens in the temporary folder instead (Linux's runtime folder
// for you first). A cleaner of temporary files can take a socket there (macOS's own takes only plain
// files, but tmpwatch, cleaning apps and someone emptying the folder take anything unused for days),
// and the host ran on with its agents where nothing could reach it: the next server started a second
// host, and the agents in the first ran on unseen, their messages never taken. Here, on this Node, a
// data folder at such a path:
//   the socket taken, then its folder too: the next server asks the same host to listen again, and
//     an agent started before takes a message;
//   the host by itself (each hour, here each 0.3 s): its socket and folder touched so a cleaner
//     leaves them, a socket taken listened on again, a link put where its folder was never followed
//     (it listens in a new folder of its own instead), one failed try not the last;
//   host.json's pid given to another program since (one titled as the host among them), checked by
//     its start time: never signalled or stopped, nor when host.json has no start time to go on, nor
//     when the program ends while it's asked; a host from before (no start time of its own in
//     host.json), and one that can't listen again: stopped, its agents' terminals with it, rather than
//     left running where nothing can reach them, and said so;
//   an Enter on a screen that was looked at: pressed only while the agent has printed nothing since, also
//     what's still on its way here, and what an agent does right after the server picks it up again;
//   what the server tells a socket that isn't the host: nothing a new host's own doesn't prove it's
//     the host first (no token, no agent's environment), no pid of its choosing signalled (another
//     protocol's "host" naming one, or -1) nor taken for an agent's; another data folder's host.json
//     (a copy) leading nowhere; the socket's folder's name taken before a host starts: one of its own.
// Every signal the code under test sends goes through a guard here: delivered only to this test's
// own processes, never to a pid of 1 or below, each recorded.
// Not on Windows: the host listens on a named pipe there, which isn't a file in any folder.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import crypto from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { checks, until, sleep, ROOT, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('host-socket')
if (IS_WIN) {
  skip('the terminal host\'s socket', 'the host listens on a named pipe on Windows, which no cleaner of temporary files takes')
  process.exit(done().fail ? 1 : 0)
}
const DAY = 24 * 60 * 60 * 1000
const IS_LINUX = process.platform === 'linux'
// A temporary folder at a path as short as a computer's own (/var/folders/…/T, /tmp), and a data
// folder in a cloud drive's folder, too long for a socket. (On Linux the socket goes in the runtime
// folder Linux gives you first, here that same folder; /tmp, everyone's, is another one.)
const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-hs-'))
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'bhs-'))
const DATA = path.join(BASE, 'home', 'Library', 'CloudStorage', 'GoogleDrive-sam@example.com', 'My Drive', 'Work', 'Bridge AI data')
process.env.BRIDGE_HOME = DATA
if (IS_LINUX) {
  process.env.XDG_RUNTIME_DIR = TMP
  process.env.TMPDIR = path.join(BASE, 'shared')
  fs.mkdirSync(process.env.TMPDIR, { mode: 0o700 })
  process.env.HOME = DATA // (too long for ~/.cache to be used)
} else process.env.TMPDIR = TMP
delete process.env.BRIDGE_HOST_KEEP_MS
const host = await import('../../server/runtime/hostlink.js')
const { TITLE, processOf, proof, idAt } = await import('../../server/runtime/hostid.js')
const HOST_JS = path.join(ROOT, 'server', 'runtime', 'ptyhost.js')
const tagOf = (dir) => `bridge-ai-${process.getuid()}-${crypto.createHash('sha256').update(dir).digest('hex').slice(0, 12)}`
const SOCK_DIR = path.join(TMP, tagOf(path.join(DATA, 'host')))
// (node-pty's helper, executable as builtin.js makes it.)
for (const d of fs.readdirSync(path.join(ROOT, 'node_modules', 'node-pty', 'prebuilds'))) { const h = path.join(ROOT, 'node_modules', 'node-pty', 'prebuilds', d, 'spawn-helper'); if (fs.existsSync(h)) fs.chmodSync(h, 0o755) }

// ---------- Every signal, guarded and recorded ----------
const realKill = process.kill.bind(process)
const ppidOf = (pid) => Number(spawnSync('/bin/ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim()) || 0
const signals = [] // { pid, sig, delivered }
process.kill = (pid, sig = 'SIGTERM') => {
  if (sig === 0) return pid <= 0 ? true : realKill(pid, 0) // (a group or every process: never asked of the system)
  const mine = pid > 1 && ppidOf(pid) === process.pid
  signals.push({ pid, sig, delivered: mine })
  if (!mine) throw Object.assign(new Error('not this test\'s'), { code: 'ESRCH' })
  return realKill(pid, sig)
}
const signalled = (pid) => signals.filter((s) => s.pid === pid).map((s) => s.sig)
// This test's processes, with when each started (as the system has it): at the end, each still that
// process is ended; one whose pid another program has by then is left alone.
const pids = new Map()
const mark = async (pid) => { if (pid > 1 && !pids.has(pid)) pids.set(pid, (await processOf(pid))?.start ?? null) }

// What hostlink.js said in the server's log.
const said = []
const log = console.log
console.log = (...a) => { said.push(a.join(' ')); log(...a) }
const infoAt = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'host.json'), 'utf8')) } catch { return null } }
const info = () => infoAt(path.join(DATA, 'host'))
const putInfo = (o) => { fs.mkdirSync(path.join(DATA, 'host'), { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(DATA, 'host', 'host.json'), JSON.stringify(o), { mode: 0o600 }) }
const hostLog = (dir = path.join(DATA, 'host')) => { try { return fs.readFileSync(path.join(dir, 'host.log'), 'utf8') } catch { return '' } }
const alive = (pid) => { try { realKill(pid, 0); return true } catch { return false } }
const modeOf = (p) => fs.lstatSync(p).mode & 0o777
const answers = (sock) => new Promise((resolve) => { const s = net.connect(sock); s.once('connect', () => { s.destroy(); resolve(true) }); s.once('error', () => resolve(false)) })
const gone = () => spawnSync(process.execPath, ['-e', '']).pid // a pid nobody has now
const quit = async (link) => { const pid = link?.pid; if (!link?.quit) return; link.quit(); if (pid) await until(() => !alive(pid), 5000, 100) }
// One of this test's hosts ended (SIGTERM: its terminals with it), while it's still that process.
const stillOurs = async (pid) => !!pids.get(pid) && (await processOf(pid))?.start === pids.get(pid)
const stopIt = async (pid) => { if (await stillOurs(pid)) try { realKill(pid, 'SIGTERM') } catch { /* gone */ } await until(() => !alive(pid), 5000, 100) }

// Days passing: every file's and folder's times in the temporary folder moved back.
const age = (days) => {
  const go = (p) => {
    const st = fs.lstatSync(p)
    if (st.isDirectory()) for (const n of fs.readdirSync(p)) go(path.join(p, n))
    const t = new Date(Date.now() - days * DAY)
    fs.lutimesSync(p, t, t)
  }
  for (const n of fs.readdirSync(TMP)) go(path.join(TMP, n))
}
// A cleaner of temporary files: what wasn't opened for 3 days goes (folders stay). macOS's own
// (dirhelper, as Apple last published its source) takes only plain files; others take anything.
const cleaner = (takes) => {
  const took = []
  const go = (p) => {
    const st = fs.lstatSync(p)
    if (st.isDirectory()) { for (const n of fs.readdirSync(p)) go(path.join(p, n)); return }
    if (takes(st) && st.atimeMs < Date.now() - 3 * DAY) { fs.rmSync(p); took.push(path.relative(TMP, p)) }
  }
  go(TMP)
  return took
}
const macCleaner = () => cleaner((st) => st.isFile())
const anyCleaner = () => cleaner(() => true)

// An agent: a shell that answers each line it's sent, in the host.
const AGENT = { file: '/bin/sh', args: ['-c', 'while read line; do echo "took: $line"; done'], cwd: BASE, env: { PATH: '/usr/bin:/bin' }, cols: 80, rows: 24 }
async function tell(link, id, text) {
  if (!link?.attach) return false
  const { term } = await link.attach(id).catch(() => ({}))
  if (!term) return false
  let out = ''
  term.onData((d) => { out += d })
  term.write(`${text}\n`)
  return !!(await until(() => out.includes(`took: ${text}`), 5000, 50))
}
// A host started as hostlink.js starts it, at a socket of the test's choosing (more: Node's flags before it).
async function startHost(dir, sock, { env = {}, more = [] } = {}) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const out = fs.openSync(path.join(dir, 'host.log'), 'a', 0o600)
  const h = spawn(process.execPath, [...more, HOST_JS, dir, sock], { detached: true, stdio: ['ignore', out, out], env: { ...process.env, ...env } })
  fs.closeSync(out)
  await mark(h.pid)
  return { h, info: await until(() => infoAt(dir)?.pid === h.pid && infoAt(dir), 10000, 100) }
}
// A socket that isn't the host, where it would be (a process of yours put it there): what it hears,
// and what it answers a hello with, then any spawn with (spawned). once: gone after the hello, its
// path free for a host.
async function fakeHost(at, hello, { spawned = null, once = false } = {}) {
  const heard = []
  const srv = net.createServer((c) => {
    let buf = ''
    c.setEncoding('utf8')
    c.on('error', () => {})
    c.on('data', (d) => {
      buf += d
      for (let i; (i = buf.indexOf('\n')) >= 0;) {
        const line = buf.slice(0, i)
        buf = buf.slice(i + 1)
        heard.push(line)
        let m
        try { m = JSON.parse(line) } catch { continue }
        if (m.t === 'hello') { c.write(`${JSON.stringify({ re: m.n, ...hello })}\n`); if (once) srv.close() }
        else if (m.t === 'spawn' && spawned) c.write(`${JSON.stringify({ re: m.n, ...spawned })}\n`)
        else if (m.t === 'list') c.write(`${JSON.stringify({ re: m.n, ok: true, terms: [{ id: 'x', pid: -1 }] })}\n`)
      }
    })
  })
  // (In place of whatever was there: a socket left behind, or one of this test's hosts'.)
  fs.rmSync(at, { force: true })
  await new Promise((r) => srv.listen(at, r))
  return { heard, close: () => new Promise((r) => srv.close(r)) }
}

try {
  // ---------- The socket taken, then its folder: the same host reached again ----------
  let link = await host.open()
  const first = info()
  await mark(first?.pid)
  const sock = first?.sock || ''
  const dir = path.dirname(sock)
  ok(Buffer.byteLength(path.join(DATA, 'host', 'sock')) > 100 && dir === SOCK_DIR, `with the data folder's path too long for a socket, the host listens in ${IS_LINUX ? 'Linux\'s runtime folder for you' : 'the temporary folder'}, in a folder named for the data folder`, { sock, bytes: Buffer.byteLength(path.join(DATA, 'host', 'sock')) })
  ok(modeOf(dir) === 0o700 && fs.lstatSync(dir).uid === process.getuid() && modeOf(sock) === 0o600, 'in a folder only you can open (0700), the socket 0600', { dir: modeOf(dir).toString(8), sock: modeOf(sock).toString(8) })
  const p0 = await processOf(first.pid)
  ok(typeof first.started === 'string' && p0?.start === first.started && p0?.title === TITLE && first.proves === 1 && first.dir === path.join(DATA, 'host'), 'host.json has when the host started as the system records it, that it proves it holds its token, and its folder; it\'s called the terminal host', { started: first.started, system: p0, proves: first.proves, dir: first.dir })
  const a1 = await link.spawn('a1', AGENT)
  ok(await tell(link, 'a1', 'Monday'), 'an agent started in it takes a message')
  link?.detach?.(true)
  await sleep(300)

  age(4)
  const macTook = macCleaner()
  ok(!macTook.length && fs.existsSync(sock), 'four days on, macOS\'s own cleaner (plain files only) leaves the socket', macTook)
  const took = anyCleaner()
  ok(took.includes(path.relative(TMP, sock)) && !fs.existsSync(sock), 'one that takes anything unused for 3 days takes it, the host still running its agent', { took, running: alive(first.pid) })

  // Bridge AI started again (an update, a restart).
  link = await host.open()
  ok(link?.pid === first.pid, 'the next server reaches the same host, not a second one', { was: first.pid, now: link?.pid })
  const listed = link ? await link.list() : []
  ok(listed.some((t) => t.id === 'a1' && t.pid === a1.pid && !t.exited), 'with the agent started before, still running', listed)
  ok(!!link && await tell(link, 'a1', 'Tuesday'), 'which takes a message sent now')
  ok((hostLog().match(/listening \(protocol/g) || []).length === 1 && /its socket was gone; listening again/.test(hostLog()), 'the host listens again at the same path; no other was started', hostLog())
  ok(said.some((l) => l.includes(`Terminal host ${first.pid}: its socket was gone, so it was asked to listen again, and it's back`)), 'the server\'s log says what happened', said.slice(-3))
  ok(fs.existsSync(sock) && fs.lstatSync(sock).isSocket() && modeOf(sock) === 0o600 && modeOf(dir) === 0o700, 'its socket at the same path, 0600, in its folder (0700)')

  // Its folder taken too (as systemd-tmpfiles takes an empty folder, or someone emptying the folder).
  link?.detach?.(true)
  await sleep(300)
  fs.rmSync(dir, { recursive: true })
  link = await host.open()
  ok(link?.pid === first.pid && !!link && await tell(link, 'a1', 'Wednesday'), 'its folder taken too: made again, and the same host and agent reached', { was: first.pid, now: link?.pid })
  ok(modeOf(dir) === 0o700 && fs.lstatSync(dir).uid === process.getuid(), 'the folder made again only you can open (0700)', modeOf(dir).toString(8))

  // ---------- An Enter only on what was looked at ----------
  {
    // An agent that asks when it's told to (a file), and keeps what it's sent. This process does nothing
    // for a moment then, as a busy computer's server does: what the agent drew hasn't come here yet.
    const now = path.join(BASE, 'ask-now'), keys = path.join(BASE, 'keys')
    fs.writeFileSync(keys, '')
    const js = `const fs=require('fs');process.stdin.setRawMode(true);process.stdin.on('data',(d)=>fs.appendFileSync(${JSON.stringify(keys)},d));process.stdout.write('ready');setInterval(()=>{if(fs.existsSync(${JSON.stringify(now)})){fs.rmSync(${JSON.stringify(now)});process.stdout.write('Delete it? > Yes')}},5)`
    const took = () => fs.readFileSync(keys, 'utf8')
    const askNow = () => { fs.writeFileSync(now, ''); for (const at = Date.now(); Date.now() - at < 500;) { /* busy */ } }
    const listen = (t) => { const o = { s: '' }; t.onData((d) => { o.s += d }); return o }
    let t = await link.spawn('a2', { ...AGENT, file: process.execPath, args: ['-e', js] })
    let out = listen(t)
    await until(() => out.s.includes('ready'), 10000, 50)
    const before = t.got
    askNow()
    const unseen = out.s, went = await t.press?.('\r', before)
    await sleep(300)
    ok(!unseen.includes('Delete') && !fs.existsSync(now) && went === false && took() === '' && out.s.includes('Delete it?'), 'an Enter on a screen the agent has drawn a question on since isn\'t pressed, though none of that had come yet', { unseen, went, took: took(), out: out.s })
    const again = await t.press?.('\r', t.got)
    await until(() => took(), 3000, 50)
    ok(again === true && took() === '\r', 'on what it shows now, it is, once', { again, took: took() })
    link.detach(true)
    await sleep(300)
    link = await host.open()
    t = (await link.attach('a2')).term
    out = listen(t)
    askNow()
    const late = await t.press?.('\r', 0)
    await sleep(300)
    const then = await t.press?.('\r', t.got)
    await until(() => took().length > 1, 3000, 50)
    ok(late === false && then === true && took() === '\r\r', 'the same for an agent started before Bridge AI was, from the moment it\'s picked up', { late, then, took: took() })
    link.info.press = false
    ok(await t.press?.('\r', t.got) === null && took() === '\r\r', 'and a host from an older version says it can\'t tell: nothing is pressed by it', took())
  }
  await quit(link)
  ok(!fs.existsSync(sock) && !info(), 'quit: the host gone, its socket and host.json with it')

  // ---------- The host by itself ----------
  // One started as hostlink.js starts it, checking each 0.3 s instead of each hour, at a socket path
  // of its own in the temporary folder.
  const DIR2 = path.join(BASE, 'home', 'Library', 'CloudStorage', 'Dropbox', 'Projects', 'Bridge AI data', 'host')
  const dir2 = path.join(TMP, tagOf(DIR2))
  fs.mkdirSync(dir2, { mode: 0o700 })
  const sock2 = path.join(dir2, 'sock')
  const { h: h2, info: info2 } = await startHost(DIR2, sock2, { env: { BRIDGE_HOST_KEEP_MS: '300' } })
  ok(info2?.pid === h2.pid && await answers(sock2), 'a host listening in the temporary folder', info2)
  age(4)
  const touched = await until(() => [sock2, dir2].every((p) => Date.now() - fs.lstatSync(p).atimeMs < 60000), 3000, 100)
  ok(!!touched && !anyCleaner().length, 'days on, it has touched its socket and folder itself, so no cleaner takes them', [sock2, dir2].map((p) => new Date(fs.lstatSync(p).atimeMs).toISOString()))
  fs.rmSync(sock2)
  ok(!!(await until(() => answers(sock2), 3000, 100)) && infoAt(DIR2).pid === h2.pid, 'its socket taken: it listens there again by itself, the same host')
  // A link put where its folder was (on a /tmp everyone shares, someone else can take the name).
  const elsewhere = path.join(BASE, 'elsewhere')
  fs.mkdirSync(elsewhere)
  fs.rmSync(dir2, { recursive: true })
  fs.symlinkSync(elsewhere, dir2)
  const moved = await until(() => { const i = infoAt(DIR2); return i?.sock !== sock2 && i?.pid === h2.pid && i }, 3000, 100)
  ok(!!moved && new RegExp(`^${path.basename(dir2)}-[A-Za-z0-9]{6}$`).test(path.basename(path.dirname(moved.sock))) && path.dirname(path.dirname(moved.sock)) === TMP && modeOf(path.dirname(moved.sock)) === 0o700 && await answers(moved.sock), 'its folder taken and a link put there: it listens in a new folder of its own beside it, with a name nobody can guess, and host.json says where', moved?.sock)
  ok(!fs.readdirSync(elsewhere).length, 'nothing made where the link leads', fs.readdirSync(elsewhere))
  await stopIt(h2.pid)
  fs.rmSync(dir2)

  // One failed try isn't the last: its socket taken, and listening there again failing once (as when
  // it's taken again between listening and its permissions being set).
  const DIR3 = path.join(BASE, 'home', 'Library', 'CloudStorage', 'OneDrive', 'Bridge AI data', 'host')
  const dir3 = path.join(TMP, tagOf(DIR3))
  fs.mkdirSync(dir3, { mode: 0o700 })
  const sock3 = path.join(dir3, 'sock')
  const fault = path.join(BASE, 'fault.mjs')
  fs.writeFileSync(fault, `import fs from 'node:fs'\nconst real = fs.chmodSync\nlet n = 0\nfs.chmodSync = (p, ...a) => { if (p === ${JSON.stringify(sock3)} && ++n === 2) throw Object.assign(new Error('ENOENT: chmod'), { code: 'ENOENT' }); return real(p, ...a) }\n`)
  const { h: h3 } = await startHost(DIR3, sock3, { env: { BRIDGE_HOST_KEEP_MS: '300' }, more: ['--import', pathToFileURL(fault).href] })
  fs.rmSync(sock3)
  await until(() => /can't listen again: ENOENT: chmod/.test(hostLog(DIR3)), 3000, 100)
  age(4)
  const stillKept = await until(() => Date.now() - fs.lstatSync(sock3).atimeMs < 60000, 3000, 100)
  fs.rmSync(sock3)
  ok(/can't listen again: ENOENT: chmod/.test(hostLog(DIR3)) && !!stillKept && !!(await until(() => answers(sock3), 3000, 100)), 'listening again failing once: it still keeps its socket, and listens again when it\'s taken again', hostLog(DIR3).split('\n').slice(-4))
  await stopIt(h3.pid)

  // ---------- host.json's pid given to another program since ----------
  // The host ended long ago; its pid is now another program's of yours (a plain one, which SIGUSR2
  // would end, and one called what the host calls itself), started after the host was. Neither is
  // signalled or stopped; a new host starts. Nor is one when host.json has no start time to go on:
  // none at all and a time it noted that's still to come (a clock wrong, or copied from elsewhere),
  // or one it couldn't read (null).
  const other = spawn('/bin/sleep', ['120'], { stdio: 'ignore' })
  const namesake = spawn(process.execPath, ['-e', `process.title = ${JSON.stringify(TITLE)}; setInterval(() => {}, 1000)`], { stdio: 'ignore' })
  await mark(other.pid)
  await mark(namesake.pid)
  await sleep(1500)
  const goneSock = path.join(TMP, `${tagOf(path.join(DATA, 'host'))}`, 'sock')
  const left = { protocol: 1, version: '3.28.1', sock: goneSock, token: 'a'.repeat(64), startedAt: Date.now() - DAY, execArgv: [] }
  for (const [what, pid, more] of [
    ['a plain program', other.pid, { started: first.started }],
    ['a plain program (host.json from an older version)', other.pid, {}],
    ['one titled as the host', namesake.pid, { started: first.started }],
    ['one titled as the host (host.json from an older version)', namesake.pid, {}],
    ['one titled as the host, host.json noting a time still to come', namesake.pid, { startedAt: Date.now() + 365 * DAY }],
  ]) {
    putInfo({ pid, ...left, ...more })
    link = await host.open()
    const now = info()
    await mark(now?.pid)
    ok(alive(pid) && !signalled(pid).length && !!link && link.pid !== pid && now?.pid === link.pid, `its pid now ${what}'s: left alone, and a new host started`, { pid, alive: alive(pid), signals: signalled(pid), host: link?.pid })
    await quit(link)
  }
  // One whose start time host.json couldn't have (it couldn't read its own: null), its pid a process
  // titled as the host: whether it's the host can't be told, so it's left be, and none is started
  // beside it (its agents would run on unseen), and that's said.
  putInfo({ pid: namesake.pid, ...left, started: null, startedAt: Date.now() })
  link = await host.open()
  ok(!link && alive(namesake.pid) && !signalled(namesake.pid).length && info()?.pid === namesake.pid && said.some((l) => l.includes(`Terminal host ${namesake.pid} may still be running its agents, but it can't be told whether it's the host; not starting another beside it`)), 'host.json with no start time to tell its host by (null), its pid titled as the host: left be, no host started beside it, and said so', { link: link?.pid, said: said.slice(-2) })
  // One that passes as the host, then ends as it's asked to listen again (here, as it has no SIGUSR2
  // of its own): its pid isn't signalled again, as another program may have it by then.
  const brief = spawn(process.execPath, ['-e', `process.title = ${JSON.stringify(TITLE)}; setInterval(() => {}, 1000)`], { stdio: 'ignore' })
  await mark(brief.pid)
  await sleep(1200)
  putInfo({ pid: brief.pid, ...left, started: (await processOf(brief.pid)).start, startedAt: Date.now() })
  link = await host.open()
  await mark(info()?.pid)
  ok(JSON.stringify(signalled(brief.pid)) === '["SIGUSR2"]' && !!link && link.pid !== brief.pid, 'one that ends as it\'s asked to listen again: never sent anything after (no SIGTERM to its pid), and a new host started', { signals: signalled(brief.pid), host: link?.pid })
  await quit(link)

  // ---------- A host from an older version, its socket gone ----------
  // It can't be asked to listen again (host.json has no start time of its own; SIGUSR2 would end it
  // without ending its agents' terminals): stopped, its agents' terminals with it.
  link = await host.open()
  const old = info()
  await mark(old.pid)
  const a3 = await link.spawn('a3', AGENT)
  link?.detach?.(true)
  await sleep(300)
  const { started: _s, proves: _p, dir: _d, ...before } = old
  putInfo(before)
  fs.rmSync(old.sock)
  link = await host.open()
  await mark(link?.pid)
  ok(!alive(old.pid) && !alive(a3.pid) && !!link && link.pid !== old.pid, 'a host from before with its socket gone: stopped, its agent\'s terminal with it, and a new host started (the agent starts again there)', { old: old.pid, oldAlive: alive(old.pid), agent: alive(a3.pid), now: link?.pid })
  ok(said.some((l) => l.includes(`Terminal host ${old.pid} is running, but its socket is gone and it can't be reached; stopping it, so its agents start again here, picking up their conversations`)), 'and the server\'s log says so in words', said.slice(-3))

  // ---------- Its folder taken, a link there to a socket listening (someone's) ----------
  // The server never says hello there; the host, asked, listens in a new folder of its own (host.json
  // says where) and is reached there, its agent with it; nothing else made where the link leads.
  const moving = info()
  const a4 = await link.spawn('a4', AGENT)
  link?.detach?.(true)
  await sleep(300)
  const dir4 = path.dirname(moving.sock)
  const lure = path.join(BASE, 'lure')
  fs.mkdirSync(lure)
  const fake = await fakeHost(path.join(lure, 'sock'), { ok: true, protocol: 99, pid: other.pid })
  fs.rmSync(dir4, { recursive: true })
  fs.symlinkSync(lure, dir4)
  link = await host.open().catch(() => null)
  ok(!fake.heard.length, 'a link where its folder was, to a socket listening: nothing sent to it', fake.heard)
  ok(link?.pid === moving.pid && info()?.sock !== moving.sock && !!link && await tell(link, 'a4', 'Thursday'), 'the host listens in a new folder of its own and is reached there, its agent taking a message', { was: moving.pid, now: link?.pid, sock: info()?.sock })
  ok(JSON.stringify(fs.readdirSync(lure)) === '["sock"]' && alive(other.pid), 'nothing else made where the link leads, and no pid it named signalled', fs.readdirSync(lure))
  const movedTo = path.dirname(info()?.sock || path.join(BASE, 'none', 'x'))
  await fake.close()
  await quit(link)
  fs.rmSync(dir4)
  fs.rmSync(movedTo, { recursive: true, force: true })
  await stopIt(moving.pid)

  // ---------- One that can't listen again ----------
  // Its folder taken, and nothing can be made in the temporary folder: stopped, its agent's terminal
  // with it, not left running where nothing reaches it.
  fs.rmSync(path.join(DATA, 'host', 'host.json'), { force: true })
  link = await host.open()
  const stuck = info()
  await mark(stuck.pid)
  const a5 = await link.spawn('a5', AGENT)
  link?.detach?.(true)
  await sleep(300)
  fs.rmSync(path.dirname(stuck.sock), { recursive: true })
  fs.chmodSync(TMP, 0o500)
  link = await host.open().catch(() => null)
  fs.chmodSync(TMP, 0o700)
  ok(!alive(stuck.pid) && !alive(a5.pid) && link?.pid !== stuck.pid, 'a host that can\'t listen again: stopped, its agent\'s terminal with it', { pid: stuck.pid, alive: alive(stuck.pid), agent: alive(a5.pid) })
  await quit(link)

  // ---------- The socket's folder's name taken before a host starts ----------
  // (On a /tmp everyone shares, by someone else; here a link.) A host in a folder of its own instead:
  // on Linux, which has more than one place for it, of that name in the next one, and only when it's
  // taken in each, beside it.
  fs.rmSync(SOCK_DIR, { recursive: true, force: true })
  const squat = path.join(BASE, 'squat')
  fs.mkdirSync(squat)
  fs.symlinkSync(squat, SOCK_DIR)
  const NEXT = IS_LINUX ? path.join(process.env.TMPDIR, path.basename(SOCK_DIR)) : null
  if (NEXT) {
    link = await host.open().catch(() => null)
    const there = info()
    await mark(there?.pid)
    ok(!!link && path.dirname(there?.sock || '') === NEXT && !(fs.statSync(NEXT).mode & 0o077) && !fs.readdirSync(squat).length, 'its folder\'s name taken in Linux\'s runtime folder for you: in the temporary folder instead, in one only you can open, nothing made through the link', { sock: there?.sock, squat: fs.readdirSync(squat) })
    await quit(link)
    fs.rmSync(NEXT, { recursive: true, force: true })
    fs.rmSync(path.join(DATA, 'host', 'host.json'), { force: true })
    fs.symlinkSync(squat, NEXT)
  }
  link = await host.open().catch(() => null)
  const fresh = info()
  await mark(fresh?.pid)
  ok(!!link && new RegExp(`^${path.basename(SOCK_DIR)}-[A-Za-z0-9]{6}$`).test(path.basename(path.dirname(fresh?.sock || ''))) && !fs.readdirSync(squat).length, 'its folder\'s name taken before it starts: a host in a folder of its own beside it, nothing made through the link', { sock: fresh?.sock, squat: fs.readdirSync(squat) })
  await quit(link)
  fs.rmSync(SOCK_DIR)
  if (NEXT) fs.rmSync(NEXT)
  fs.rmSync(path.dirname(fresh?.sock || path.join(BASE, 'none', 'x')), { recursive: true, force: true })

  // ---------- host.json's host, there but not answering at once ----------
  // A host slow to answer (here stopped 6.5 s; a server waits 5 s for its hello), then one that moves
  // to a new folder meanwhile: asked again, and reached, never a host started beside it (whose agents
  // would run on unseen, the same ones starting again in the new one).
  fs.rmSync(path.join(DATA, 'host', 'host.json'), { force: true })
  link = await host.open()
  const slow = info()
  await mark(slow.pid)
  await link.spawn('a9', AGENT)
  link.detach(true)
  await sleep(300)
  const pause = async (ms, then = () => {}) => { if (await stillOurs(slow.pid)) realKill(slow.pid, 'SIGSTOP'); return setTimeout(() => { then(); try { realKill(slow.pid, 'SIGCONT') } catch { /* gone */ } }, ms) }
  let t = await pause(6500)
  link = await host.open().catch(() => null)
  clearTimeout(t)
  try { realKill(slow.pid, 'SIGCONT') } catch { /* gone */ }
  ok(link?.pid === slow.pid && info()?.pid === slow.pid && await tell(link, 'a9', 'Sunday'), 'a host that doesn\'t answer for 6.5 s: asked again and reached, its agent taking a message, none started beside it', { was: slow.pid, now: link?.pid, hostJson: info()?.pid })
  link?.detach?.(true)
  await sleep(300)
  const wasAt = info()
  t = await pause(5500, () => { fs.rmSync(wasAt.sock); fs.writeFileSync(wasAt.sock, 'x'); setTimeout(() => { try { realKill(slow.pid, 'SIGUSR2') } catch { /* gone */ } }, 50) })
  link = await host.open().catch(() => null)
  clearTimeout(t)
  try { realKill(slow.pid, 'SIGCONT') } catch { /* gone */ }
  const slowTo = await until(() => info()?.pid === slow.pid && info().sock !== wasAt.sock && info().sock, 3000, 100)
  ok(link?.pid === slow.pid && !!slowTo && await tell(link, 'a9', 'Monday morning'), 'one that moves to a new folder while a server waits for it: still reached, none started beside it', { now: link?.pid, hostJson: info()?.pid, sock: slowTo })
  link?.detach?.(true)
  await sleep(300)
  fs.rmSync(wasAt.sock, { force: true })
  // A host from an older version (host.json as 3.28 wrote it: no start time of its own), its start 2 s
  // off the time it noted (on Linux, the clock set since it started moves the start worked out): still
  // used, not taken for another program, none started beside it.
  const step = info()
  const { started: _st, proves: _pr, dir: _di, sockId: _si, ...oldStyle } = step
  putInfo({ ...oldStyle, startedAt: step.startedAt - 2000 })
  link = await host.open().catch(() => null)
  ok(link?.pid === step.pid && info()?.pid === step.pid && await tell(link, 'a9', 'Monday noon'), 'a host from an older version whose start is 2 s off what host.json noted: still used, none started beside it', { was: step.pid, now: link?.pid, said: said.slice(-2) })
  await quit(link)
  // One that listens again at the same path but can't write host.json (a full disk, or the cloud
  // drive's folder unavailable a moment): it proves it's the host there, so it's reached, never
  // stopped, and says what failed.
  const inject = path.join(BASE, 'no-room.mjs')
  fs.writeFileSync(inject, "import fs from 'node:fs'\nconst real = fs.renameSync\nlet n = 0\nfs.renameSync = (a, b, ...r) => { if (String(b).endsWith('host.json') && ++n >= 2) throw Object.assign(new Error('ENOSPC: no space left on device, rename'), { code: 'ENOSPC' }); return real(a, b, ...r) }\n")
  fs.mkdirSync(SOCK_DIR, { recursive: true, mode: 0o700 })
  const logFrom = hostLog().length
  const { h: full } = await startHost(path.join(DATA, 'host'), path.join(SOCK_DIR, 'sock'), { more: ['--import', pathToFileURL(inject).href] })
  link = await host.open()
  await link.spawn('a10', AGENT)
  link.detach(true)
  await sleep(300)
  fs.rmSync(path.join(SOCK_DIR, 'sock'))
  link = await host.open().catch(() => null)
  ok(link?.pid === full.pid && !signalled(full.pid).includes('SIGTERM') && alive(full.pid) && await tell(link, 'a10', 'Tuesday noon') && /couldn't update host\.json \(ENOSPC/.test(hostLog().slice(logFrom)) && !/can't listen again/.test(hostLog().slice(logFrom)), 'a host that listens again but can\'t write host.json: reached, not stopped, its log saying what failed', { host: link?.pid, full: full.pid, signals: signalled(full.pid), log: hostLog().slice(logFrom).split('\n').slice(-4) })
  await quit(link)
  fs.rmSync(path.join(DATA, 'host', 'host.json'), { force: true })

  // ---------- Something else at the socket ----------
  // Put there by a process of yours (one macOS keeps out of the data folder can still reach the
  // temporary folder). For a new host (host.json's proves), what it hears is a hello with no token,
  // and when it can't prove it's the host, nothing more: no agent, no environment.
  fs.mkdirSync(SOCK_DIR, { recursive: true, mode: 0o700 })
  const SOCK = path.join(SOCK_DIR, 'sock')
  const TOKEN = crypto.randomBytes(32).toString('hex')
  let f = await fakeHost(SOCK, { nonce: 'b'.repeat(64), proof: 'c'.repeat(64) })
  putInfo({ pid: gone(), protocol: 1, version: '3.29.0', sock: SOCK, token: TOKEN, startedAt: Date.now(), started: 'Sun Dec 20 00:00:00 2026', proves: 1, dir: path.join(DATA, 'host'), execArgv: [] })
  let t0 = Date.now()
  link = await host.open().catch(() => null)
  await mark(link?.pid)
  const hello = (() => { try { return JSON.parse(f.heard[0]) } catch { return {} } })()
  ok(f.heard.length >= 1 && f.heard.every((l) => /"t":"hello"/.test(l) && !/token/.test(l)) && !f.heard.join('').includes(TOKEN) && hello.t === 'hello', 'a new host\'s socket taken by something else: it hears only hellos with no token, and nothing after each fails to prove it\'s the host', f.heard)
  ok(!!link && Date.now() - t0 < 5000 && path.dirname(info()?.sock || '') !== SOCK_DIR && said.filter((l) => /isn't the host \(it couldn't show it is\); not using it/.test(l)).length === 1, 'the server says so, once, and at once starts a host of its own in a folder of its own (not beside what answered, which it would leave)', { host: link?.pid, ms: Date.now() - t0, sock: info()?.sock })
  await quit(link)
  await f.close()
  // An older host's host.json (no proves) whose host has ended: whatever answers at its socket is
  // sent nothing, not even a hello (it'd be the token), and a host of its own starts at once.
  f = await fakeHost(SOCK, { ok: true, protocol: 1, pid: 0, version: 'x' })
  const ended = gone()
  putInfo({ pid: ended, protocol: 1, version: '3.28.1', sock: SOCK, token: TOKEN, startedAt: Date.now(), execArgv: [] })
  t0 = Date.now()
  link = await host.open().catch(() => null)
  await mark(link?.pid)
  ok(!f.heard.length && !!link && link.pid !== ended && Date.now() - t0 < 5000 && said.some((l) => /isn't the host \(the host that made it isn't running any more\)/.test(l)), 'an older host\'s host.json whose host has ended: what answers at its socket is sent nothing (no token), and a host of its own starts at once', { heard: f.heard, host: link?.pid, ms: Date.now() - t0 })
  await quit(link)
  await f.close()
  // An older host that's still running (here one titled as the host, noted as it started): it's sent
  // the token, as before (the hello it knows). But a pid the answer gives is never signalled unless
  // it's host.json's and that's still the host: another protocol's "host" naming a program of yours,
  // or -1 (every process of yours), as one to stop; nor taken as an agent's: 1, or -1 in a list.
  for (const [what, answer] of [['a program of yours', other.pid], ['-1, every process of yours', -1]]) {
    f = await fakeHost(SOCK, { ok: true, protocol: 99, pid: answer, version: 'x' })
    putInfo({ pid: namesake.pid, protocol: 1, version: '3.28.1', sock: SOCK, token: TOKEN, startedAt: Date.now(), execArgv: [] })
    const n = signals.length
    link = await host.open().catch(() => null)
    await mark(link?.pid)
    const sent = signals.slice(n).filter((x) => x.pid !== link?.pid)
    ok(!sent.length && alive(other.pid) && alive(namesake.pid) && f.heard.some((l) => l.includes(TOKEN)), `an older host's socket answered by something naming ${what} as its pid: nothing signalled`, sent)
    await quit(link)
    await f.close()
  }
  f = await fakeHost(SOCK, { ok: true, protocol: 1, pid: namesake.pid, version: 'x' }, { spawned: { ok: true, pid: 1 } })
  putInfo({ pid: namesake.pid, protocol: 1, version: '3.28.1', sock: SOCK, token: TOKEN, startedAt: Date.now(), execArgv: [] })
  link = await host.open().catch(() => null)
  let spawnErr = null
  if (link) await link.spawn('a6', AGENT).catch((e) => { spawnErr = e.message })
  const terms = link?.info?.version === 'x' ? await link.list().catch(() => []) : []
  ok(link?.info?.version === 'x' && !!spawnErr && terms.length === 1 && terms.every((t) => t.pid == null), 'and an agent it says it started as pid 1 (signalled later with what it starts) isn\'t taken; nor a pid of -1 in its list', { spawnErr, terms })
  link?.detach?.(true)
  await f.close()
  // One that proves it's the host (a stand-in with host.json's token) and answers with a line of 70 MB
  // (a terminal's screen and its 10,000 lines of scrollback, at 170 columns of colour, is about that):
  // taken whole, and soon.
  {
    const T2 = crypto.randomBytes(32).toString('hex')
    const wide = JSON.stringify({ id: 'wide', pid: null, title: 'x'.repeat(70 * 1024 * 1024) })
    const srv = net.createServer((c) => {
      let buf = ''
      const H = crypto.randomBytes(32).toString('hex')
      c.setEncoding('utf8')
      c.on('error', () => {})
      c.on('data', (d) => {
        buf += d
        for (let k; (k = buf.indexOf('\n')) >= 0;) {
          const m = JSON.parse(buf.slice(0, k))
          buf = buf.slice(k + 1)
          if (m.t === 'hello') c.write(`${JSON.stringify({ re: m.n, nonce: H, proof: proof(T2, 'host', m.nonce, H) })}\n`)
          else if (m.t === 'proof') c.write(`${JSON.stringify({ re: m.n, ok: true, protocol: 1, pid: other.pid, version: 'x', dir: path.join(DATA, 'host') })}\n`)
          else if (m.t === 'list') c.write(`{"re":${m.n},"ok":true,"terms":[${wide}]}\n`)
        }
      })
    })
    fs.rmSync(SOCK, { force: true })
    await new Promise((r) => srv.listen(SOCK, r))
    putInfo({ pid: other.pid, protocol: 1, version: 'x', sock: SOCK, sockId: idAt(SOCK), token: T2, startedAt: Date.now(), started: 'x', proves: 1, dir: path.join(DATA, 'host'), execArgv: [] })
    link = await host.open().catch(() => null)
    const t1 = Date.now()
    const got = link?.list ? await link.list().catch((e) => e.code || e.message) : null
    ok(Array.isArray(got) && got[0]?.title?.length === 70 * 1024 * 1024 && Date.now() - t1 < 10000, 'a host that has shown it\'s the host, answering with a line of 70 MB: taken whole, in seconds', { got: Array.isArray(got) ? got.length : got, ms: Date.now() - t1 })
    link?.detach?.(true)
    await new Promise((r) => srv.close(r))
    fs.rmSync(path.join(DATA, 'host', 'host.json'), { force: true })
  }
  // One whose answer, before it's shown it's the host, is a line that never ends: dropped once it's
  // past 1 MB (a hello's answer is small), not kept growing.
  f = await fakeHost(SOCK, null)
  let closedIn = null
  const huge = net.createServer((c) => { const at = Date.now(); c.on('close', () => { closedIn = Date.now() - at }); c.on('error', () => {}); c.once('data', () => { c.write('x'.repeat(2 * 1024 * 1024)) }) })
  await f.close()
  await new Promise((r) => huge.listen(SOCK, r))
  link = await host.open().catch(() => null)
  await until(() => closedIn != null, 8000, 50)
  ok(closedIn != null && closedIn < 4000, 'an answer of a line that never ends, before the host has shown it\'s the host: the connection dropped past 1 MB, at once (not after waiting for an answer)', { closedIn })
  await quit(link)
  await new Promise((r) => huge.close(r))
  fs.rmSync(path.join(DATA, 'host', 'host.json'), { force: true })

  // ---------- Something passing on what's said both ways ----------
  // A process of yours renames the host's socket aside (it still reaches the host) and listens in its
  // place, passing bytes both ways. The server says nothing to it (not the socket the host wrote
  // down); the host, asked, listens in a new folder of its own, and is reached there; what's passed on
  // through the socket set aside reaches nobody.
  link = await host.open()
  const relayed = info()
  await mark(relayed.pid)
  const a8 = await link.spawn('a8', AGENT)
  link?.detach?.(true)
  await sleep(300)
  const aside = `${relayed.sock}.aside`
  fs.renameSync(relayed.sock, aside)
  const through = []
  const relay = net.createServer((d) => {
    const u = net.connect(aside)
    d.on('data', (x) => { through.push(String(x)); u.write(x) })
    u.on('data', (x) => { if (!d.destroyed) d.write(x) })
    d.on('error', () => {}); u.on('error', () => {})
  })
  await new Promise((r) => relay.listen(relayed.sock, r))
  link = await host.open().catch(() => null)
  const movedOnce = info()
  ok(!through.length && link?.pid === relayed.pid && movedOnce?.sock !== relayed.sock && !!link && await tell(link, 'a8', 'Friday'), 'a socket put in the host\'s place, passing what\'s said both ways: sent nothing; the same host reached in a new folder of its own, its agent taking a message', { through: through.map((l) => l.slice(0, 80)), host: link?.pid, sock: movedOnce?.sock })
  const dropped = await new Promise((resolve) => { const c = net.connect(aside); let got = ''; c.on('data', (x) => { got += x }); c.on('connect', () => c.write(`${JSON.stringify({ t: 'hello', n: 1, nonce: 'd'.repeat(64), protocol: 1 })}\n`)); c.on('close', () => resolve(!got)); c.on('error', () => resolve(true)); setTimeout(() => { c.destroy(); resolve(false) }, 3000) })
  ok(dropped, 'and anything reaching the host through the socket set aside is dropped unanswered')
  // Its new folder taken in turn (something put at its path): the next one's beside the first
  // one's name too, never a name made from a new one's, and the same host reached; the folder it
  // left is removed once nothing's in it.
  link?.detach?.(true)
  await sleep(300)
  const firstMove = path.dirname(movedOnce.sock)
  fs.rmSync(movedOnce.sock)
  fs.writeFileSync(movedOnce.sock, 'not a socket')
  link = await host.open().catch(() => null)
  const movedTwice = info()
  const name = path.basename(SOCK_DIR)
  ok(link?.pid === relayed.pid && new RegExp(`^${name}-[A-Za-z0-9]{6}$`).test(path.basename(path.dirname(movedTwice?.sock || ''))) && path.dirname(movedTwice.sock) !== firstMove && !!link && await tell(link, 'a8', 'Saturday'), 'taken again: a new folder beside the first one\'s name (not a name made from the last one\'s), the same host reached', { first: firstMove, now: movedTwice?.sock })
  fs.rmSync(movedOnce.sock)
  if (await stillOurs(relayed.pid)) realKill(relayed.pid, 'SIGUSR2')
  ok(!!(await until(() => !fs.existsSync(firstMove), 3000, 100)), 'the folder it left removed once nothing\'s in it', fs.existsSync(firstMove) ? fs.readdirSync(firstMove) : 'gone')
  await new Promise((r) => relay.close(r))
  await quit(link)
  fs.rmSync(path.dirname(movedTwice.sock), { recursive: true, force: true })

  // ---------- Something that can't prove itself, again and again ----------
  // (Anything that can connect could otherwise fill the host's log: a proof as long as one, longer in
  // bytes, once made it write a whole error.) Counted, and said once.
  link = await host.open()
  const loud = info()
  await mark(loud.pid)
  const logWas = hostLog().length
  for (let k = 0; k < 100; k++) {
    await new Promise((resolve) => {
      const c = net.connect(loud.sock)
      let step = 0
      c.setEncoding('utf8')
      c.on('connect', () => c.write(`${JSON.stringify({ t: 'hello', n: 1, nonce: 'e'.repeat(64), protocol: 1 })}\n`))
      c.on('data', () => { if (step++ === 0) c.write(`${JSON.stringify({ t: 'proof', n: 2, proof: 'é'.repeat(64) })}\n`) })
      c.on('close', resolve)
      c.on('error', resolve)
      setTimeout(() => { c.destroy(); resolve() }, 1000) // (one the host neither answers nor ends)
    })
  }
  const grew = hostLog().slice(logWas)
  ok(grew.length < 400 && !/RangeError|Error:/.test(grew) && /refused \d+ connection\(s\) that didn't prove they're Bridge AI's server/.test(grew) && !!link && await link.list().then(() => true, () => false), '100 connections failing to prove themselves (a proof longer in bytes among them): refused, one line in the host\'s log, the host still the server\'s', grew)
  await quit(link)

  if (IS_LINUX) {
    // Linux's runtime folder only as it's meant to be: one others can change isn't used (nor one
    // that isn't there made).
    const loose = path.join(BASE, 'loose-run')
    fs.mkdirSync(loose, { mode: 0o755 })
    fs.chmodSync(loose, 0o777)
    process.env.XDG_RUNTIME_DIR = loose
    link = await host.open().catch(() => null)
    const where = info()?.sock || ''
    ok(!!link && !where.startsWith(loose), 'a runtime folder others can change isn\'t used', where)
    await quit(link)
    process.env.XDG_RUNTIME_DIR = path.join(BASE, 'no-run')
    link = await host.open().catch(() => null)
    ok(!!link && !fs.existsSync(path.join(BASE, 'no-run')), 'nor one that isn\'t there made')
    await quit(link)
    process.env.XDG_RUNTIME_DIR = TMP
  } else skip('Linux\'s runtime folder', 'only on Linux')

  // ---------- Another data folder's host.json (a copy of that folder) ----------
  // Data folder A's host running, its socket taken; this folder's host.json a copy of A's. This
  // server neither asks A's host to listen again nor stops it, and starts its own.
  const DIRA = path.join(BASE, 'home', 'Library', 'CloudStorage', 'Box', 'Old copy', 'Bridge AI data', 'host')
  const dirA = path.join(TMP, tagOf(DIRA))
  fs.mkdirSync(dirA, { mode: 0o700 })
  const { h: hA, info: infoA } = await startHost(DIRA, path.join(dirA, 'sock'))
  fs.rmSync(infoA.sock)
  putInfo(infoA)
  link = await host.open().catch(() => null)
  await mark(link?.pid)
  ok(alive(hA.pid) && !signalled(hA.pid).length && !fs.existsSync(infoA.sock) && !!link && link.pid !== hA.pid, 'a copy of another data folder\'s host.json: that folder\'s host left alone (not asked, not stopped), and a host of its own started', { other: hA.pid, signals: signalled(hA.pid), host: link?.pid })
  await quit(link)
  await stopIt(hA.pid)

  // ---------- Stopped from outside (npm run stop -- agents) ----------
  fs.rmSync(path.join(DATA, 'host', 'host.json'), { force: true })
  link = await host.open()
  const out = info()
  await mark(out.pid)
  const a7 = await link.spawn('a7', AGENT)
  link?.detach?.(true)
  await sleep(300)
  fs.rmSync(out.sock)
  const stopped = await host.stopHost()
  ok(stopped === true && !alive(out.pid) && !alive(a7.pid), 'npm run stop -- agents stops a host whose socket is gone, and its agents', { stopped, host: alive(out.pid), agent: alive(a7.pid) })
  ok(!signals.some((s) => s.pid <= 1), 'never a signal to a pid of 1 or below', signals.filter((s) => s.pid <= 1))
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  for (const pid of pids.keys()) { if (await stillOurs(pid)) try { realKill(pid, 'SIGKILL') } catch { /* gone */ } }
  try { fs.chmodSync(TMP, 0o700) } catch { /* gone */ }
  for (const d of [BASE, TMP]) fs.rmSync(d, { recursive: true, force: true })
}
// On Windows (named pipes, no SIGUSR2, no process.getuid): a host that doesn't answer is never
// taken for one whose socket was taken, which named the folder by a user id Windows doesn't give
// and so threw (3.28.2 to 3.28.4: no terminal host when the last one didn't answer; 3.28.4's fresh
// install on Windows).
const hl = fs.readFileSync(path.join(ROOT, 'server', 'runtime', 'hostlink.js'), 'utf8')
ok(/^const unreachable = async \(info\) => !IS_WIN && /m.test(hl), 'on Windows, a host that doesn\'t answer is never one whose socket was taken (nothing there asks for a user id)', hl.match(/^const unreachable = .*$/m)?.[0])
process.exit(done().fail ? 1 : 0)
