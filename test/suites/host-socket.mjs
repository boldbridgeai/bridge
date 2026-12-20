// The terminal host's socket when the data folder's path is long (runtime/hostlink.js, ptyhost.js,
// hostid.js). A Unix socket's path has room for about 100 bytes, so with the data folder in a cloud
// drive or a deep folder, the host listens in the temporary folder instead. A cleaner of temporary
// files can take a socket there (macOS's own takes only plain files, but tmpwatch, cleaning apps and
// someone emptying the folder take anything unused for days), and the host ran on with its agents
// where nothing could reach it: the next server started a second host, and the agents in the first
// ran on unseen, their messages never taken. Here, on this Node, a data folder at such a path:
//   the socket taken, then its folder too: the next server asks the same host to listen again, and
//     an agent started before takes a message;
//   the host by itself (each hour, here each 0.3 s): its socket and folder touched so a cleaner
//     leaves them, a socket taken listened on again, a link put where its folder was never followed;
//   host.json's pid given to another program since (one titled as the host among them), checked by
//     its start time: never signalled or stopped; a host from before (no start time of its own in
//     host.json), and one that can't listen again: stopped, its agents' terminals with it, rather than
//     left running where nothing can reach them, and said so.
// Not on Windows: the host listens on a named pipe there, which isn't a file in any folder.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { checks, until, sleep, ROOT, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('host-socket')
if (IS_WIN) {
  skip('the terminal host\'s socket', 'the host listens on a named pipe on Windows, which no cleaner of temporary files takes')
  process.exit(done().fail ? 1 : 0)
}
const DAY = 24 * 60 * 60 * 1000
// A temporary folder at a path as short as a computer's own (/var/folders/…/T, /tmp), and a data
// folder in a cloud drive's folder, too long for a socket.
const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-hs-'))
const TMP = path.join(BASE, 'T')
fs.mkdirSync(TMP, { mode: 0o700 })
const DATA = path.join(BASE, 'home', 'Library', 'CloudStorage', 'GoogleDrive-sam@example.com', 'My Drive', 'Work', 'Bridge AI data')
process.env.BRIDGE_HOME = DATA
process.env.TMPDIR = TMP
delete process.env.BRIDGE_HOST_KEEP_MS
const host = await import('../../server/runtime/hostlink.js')
const { TITLE, processOf } = await import('../../server/runtime/hostid.js')
const HOST_JS = path.join(ROOT, 'server', 'runtime', 'ptyhost.js')
// (node-pty's helper, executable as builtin.js makes it.)
for (const d of fs.readdirSync(path.join(ROOT, 'node_modules', 'node-pty', 'prebuilds'))) { const h = path.join(ROOT, 'node_modules', 'node-pty', 'prebuilds', d, 'spawn-helper'); if (fs.existsSync(h)) fs.chmodSync(h, 0o755) }

// What hostlink.js said in the server's log.
const said = []
const log = console.log
console.log = (...a) => { said.push(a.join(' ')); log(...a) }
const info = () => { try { return JSON.parse(fs.readFileSync(path.join(DATA, 'host', 'host.json'), 'utf8')) } catch { return null } }
const hostLog = (dir = path.join(DATA, 'host')) => { try { return fs.readFileSync(path.join(dir, 'host.log'), 'utf8') } catch { return '' } }
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
const pids = new Set() // every process this test started, ended at the end
const modeOf = (p) => fs.lstatSync(p).mode & 0o777
const answers = (sock) => new Promise((resolve) => { const s = net.connect(sock); s.once('connect', () => { s.destroy(); resolve(true) }); s.once('error', () => resolve(false)) })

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
  const { term } = await link.attach(id).catch(() => ({}))
  if (!term) return false
  let out = ''
  term.onData((d) => { out += d })
  term.write(`${text}\n`)
  return !!(await until(() => out.includes(`took: ${text}`), 5000, 50))
}

try {
  // ---------- The socket taken, then its folder: the same host reached again ----------
  let link = await host.open()
  const first = info()
  pids.add(first?.pid)
  const sock = first?.sock || ''
  const dir = path.dirname(sock)
  ok(Buffer.byteLength(path.join(DATA, 'host', 'sock')) > 100 && /^bridge-ai-\d+-[0-9a-f]{12}$/.test(path.basename(dir)) && path.dirname(dir) === TMP, 'with the data folder\'s path too long for a socket, the host listens in the temporary folder', { sock, bytes: Buffer.byteLength(path.join(DATA, 'host', 'sock')) })
  ok(modeOf(dir) === 0o700 && fs.lstatSync(dir).uid === process.getuid() && modeOf(sock) === 0o600, 'in a folder only you can open (0700), the socket 0600', { dir: modeOf(dir).toString(8), sock: modeOf(sock).toString(8) })
  const p0 = processOf(first.pid)
  ok(typeof first.started === 'string' && p0?.start === first.started && p0?.title === TITLE, 'host.json has when the host started as the system records it, and it\'s called the terminal host', { started: first.started, system: p0 })
  const a1 = await link.spawn('a1', AGENT)
  ok(await tell(link, 'a1', 'Monday'), 'an agent started in it takes a message')
  link.detach(true)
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
  link.detach(true)
  await sleep(300)
  fs.rmSync(dir, { recursive: true })
  link = await host.open()
  ok(link?.pid === first.pid && !!link && await tell(link, 'a1', 'Wednesday'), 'its folder taken too: made again, and the same host and agent reached', { was: first.pid, now: link?.pid })
  ok(modeOf(dir) === 0o700 && fs.lstatSync(dir).uid === process.getuid(), 'the folder made again only you can open (0700)', modeOf(dir).toString(8))
  link.quit()
  await until(() => !alive(first.pid), 5000, 100)

  // ---------- The host by itself ----------
  // One started as hostlink.js starts it, checking each 0.3 s instead of each hour, at a socket path
  // of its own in the temporary folder.
  const DIR2 = path.join(BASE, 'home', 'Library', 'CloudStorage', 'Dropbox', 'Projects', 'Bridge AI data', 'host')
  fs.mkdirSync(DIR2, { recursive: true, mode: 0o700 })
  const dir2 = path.join(TMP, `bridge-ai-${process.getuid()}-keepkeepkeep`)
  fs.mkdirSync(dir2, { mode: 0o700 })
  const sock2 = path.join(dir2, 'sock')
  const out2 = fs.openSync(path.join(DIR2, 'host.log'), 'a', 0o600)
  const h2 = spawn(process.execPath, [HOST_JS, DIR2, sock2], { detached: true, stdio: ['ignore', out2, out2], env: { ...process.env, BRIDGE_HOST_KEEP_MS: '300' } })
  fs.closeSync(out2)
  pids.add(h2.pid)
  const info2 = await until(() => { try { return JSON.parse(fs.readFileSync(path.join(DIR2, 'host.json'), 'utf8')) } catch { return null } }, 10000, 100)
  ok(info2?.pid === h2.pid && await answers(sock2), 'a host listening in the temporary folder', info2)
  age(4)
  const touched = await until(() => [sock2, dir2].every((p) => Date.now() - fs.lstatSync(p).atimeMs < 60000), 3000, 100)
  ok(!!touched && !anyCleaner().length, 'days on, it has touched its socket and folder itself, so no cleaner takes them', [sock2, dir2].map((p) => new Date(fs.lstatSync(p).atimeMs).toISOString()))
  fs.rmSync(sock2)
  ok(!!(await until(() => answers(sock2), 3000, 100)) && JSON.parse(fs.readFileSync(path.join(DIR2, 'host.json'), 'utf8')).pid === h2.pid, 'its socket taken: it listens there again by itself, the same host')
  // A link put where its folder was: never followed.
  const elsewhere = path.join(BASE, 'elsewhere')
  fs.mkdirSync(elsewhere)
  fs.rmSync(dir2, { recursive: true })
  fs.symlinkSync(elsewhere, dir2)
  ok(!!(await until(() => /can't listen there again: its folder isn't a folder of yours/.test(hostLog(DIR2)), 3000, 100)) && !fs.readdirSync(elsewhere).length && !(await answers(sock2)), 'its folder taken and a link put there: it doesn\'t listen through the link, and nothing is made where it leads', { log: hostLog(DIR2).split('\n').slice(-3), elsewhere: fs.readdirSync(elsewhere) })
  process.kill(h2.pid, 'SIGTERM')
  await until(() => !alive(h2.pid), 5000, 100)
  fs.rmSync(dir2)

  // ---------- host.json's pid given to another program since ----------
  // The host ended long ago; its pid is now another program's of yours (a plain one, which SIGUSR2
  // would end, and one called what the host calls itself), started after the host was. Neither is
  // signalled or stopped; a new host starts.
  const other = spawn('/bin/sleep', ['120'], { stdio: 'ignore' })
  const namesake = spawn(process.execPath, ['-e', `process.title = ${JSON.stringify(TITLE)}; setInterval(() => {}, 1000)`], { stdio: 'ignore' })
  pids.add(other.pid).add(namesake.pid)
  await sleep(1500)
  const gone = path.join(TMP, `bridge-ai-${process.getuid()}-gonegonegone`, 'sock')
  const left = { protocol: 1, version: '3.28.1', sock: gone, token: 'a'.repeat(64), startedAt: Date.now() - DAY, execArgv: [] }
  for (const [what, pid, more] of [['a plain program', other.pid, { started: first.started }], ['a plain program (host.json from an older version)', other.pid, {}], ['one titled as the host', namesake.pid, { started: first.started }], ['one titled as the host (host.json from an older version)', namesake.pid, {}]]) {
    fs.mkdirSync(path.join(DATA, 'host'), { recursive: true })
    fs.writeFileSync(path.join(DATA, 'host', 'host.json'), JSON.stringify({ pid, ...left, ...more }), { mode: 0o600 })
    link = await host.open()
    const now = info()
    pids.add(now?.pid)
    ok(alive(pid) && !!link && link.pid !== pid && now?.pid === link.pid, `its pid now ${what}'s: left alone, and a new host started`, { pid, alive: alive(pid), host: link?.pid })
    link?.quit()
    await until(() => !alive(now?.pid), 5000, 100)
  }

  // ---------- A host from an older version, its socket gone ----------
  // It can't be asked to listen again (host.json has no start time of its own; SIGUSR2 would end it
  // without ending its agents' terminals): stopped, its agents' terminals with it.
  link = await host.open()
  const old = info()
  pids.add(old.pid)
  const a3 = await link.spawn('a3', AGENT)
  link.detach(true)
  await sleep(300)
  const { started: _s, ...before } = old
  fs.writeFileSync(path.join(DATA, 'host', 'host.json'), JSON.stringify(before), { mode: 0o600 })
  fs.rmSync(old.sock)
  link = await host.open()
  pids.add(link?.pid)
  ok(!alive(old.pid) && !alive(a3.pid) && !!link && link.pid !== old.pid, 'a host from before with its socket gone: stopped, its agent\'s terminal with it, and a new host started (the agent starts again there)', { old: old.pid, oldAlive: alive(old.pid), agent: alive(a3.pid), now: link?.pid })
  ok(said.some((l) => l.includes(`Terminal host ${old.pid} is running, but its socket is gone and it can't be reached; stopping it, so its agents start again here, picking up their conversations`)), 'and the server\'s log says so in words', said.slice(-3))

  // ---------- One that can't listen again ----------
  // Its folder taken, and a link put there to a folder with a socket listening in it (as someone
  // else could on a shared /tmp): the server never says hello there (it would send the host's
  // token); the host, asked, can't listen there again and doesn't touch what's there; so it's
  // stopped with its agent's terminal; and the server doesn't start a host through the link either.
  const cant = info()
  const a4 = await link.spawn('a4', AGENT)
  link.detach(true)
  await sleep(300)
  const dir4 = path.dirname(cant.sock)
  const lure = path.join(BASE, 'lure')
  fs.mkdirSync(lure)
  let heard = ''
  const fake = net.createServer((c) => c.on('data', (d) => { heard += d }))
  await new Promise((r) => fake.listen(path.join(lure, 'sock'), r))
  fs.rmSync(dir4, { recursive: true })
  fs.symlinkSync(lure, dir4)
  let err = null
  link = await host.open().catch((e) => { err = e; return null })
  ok(!heard, 'a link where its folder was, to a socket listening: never sent the host\'s token', heard.slice(0, 200))
  ok(!alive(cant.pid) && !alive(a4.pid), 'the host, unable to listen again: stopped, its agent\'s terminal with it, not left running where nothing reaches it', { pid: cant.pid, alive: alive(cant.pid), agent: alive(a4.pid) })
  ok(!link && /isn't a folder of yours/.test(err?.message || '') && JSON.stringify(fs.readdirSync(lure)) === '["sock"]', 'and no host is started through the link (the server runs its terminals itself), nothing else made where it leads', { err: err?.message, lure: fs.readdirSync(lure) })
  fake.close()
  fs.rmSync(dir4)

  // ---------- Stopped from outside (npm run stop -- agents) ----------
  link = await host.open()
  const out = info()
  pids.add(out.pid)
  const a5 = await link.spawn('a5', AGENT)
  link.detach(true)
  await sleep(300)
  fs.rmSync(out.sock)
  const stopped = await host.stopHost()
  ok(stopped === true && !alive(out.pid) && !alive(a5.pid), 'npm run stop -- agents stops a host whose socket is gone, and its agents', { stopped, host: alive(out.pid), agent: alive(a5.pid) })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  for (const pid of pids) { try { if (pid) process.kill(pid, 'SIGKILL') } catch { /* gone */ } }
  fs.rmSync(BASE, { recursive: true, force: true })
}
process.exit(done().fail ? 1 : 0)
