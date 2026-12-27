// Setting up agents when something goes wrong half way (server/nodejs.js, agentsetup.js, setuptabs.js,
// signincode.js, index.js), against stand-ins for nodejs.org, the installers and Claude Code's login.
// Nothing real is installed, downloaded or signed in to. (The pages that show it: agent-setup.mjs.)
//   Node.js, and the disk fills as it downloads: Bridge AI stays up and says so, nothing's left behind,
//     too little room is said before anything downloads, and what a stop left is cleared at the start.
//   A sign-in's code: typed only while its login asks for one, and only what a code can be made of;
//     one pasted as the login ends isn't typed at the shell that's there then.
//   Bridge AI started again during an install or a sign-in: the same tab goes on, with nothing started
//     twice, also when Set up or Sign in is pressed again; it's finished there as it would have been.
//     One whose program is gone by then says so, and starts nothing by itself.
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { pathToFileURL } from 'node:url'
import { startKit, checks, until, sleep, IS_WIN, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('setup-safe')
const standIn = (n) => fs.readFileSync(path.join(TEST, 'stand-ins', `${n}.cjs`), 'utf8')
const linesOf = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean) } catch { return [] } }
const enc = encodeURIComponent

// ---------- Node.js, and a full disk ----------
{
  const os = IS_WIN ? 'win' : process.platform === 'darwin' ? 'osx' : 'linux'
  const V = 'v24.1.0'
  const name = IS_WIN ? `node-${V}-win-${process.arch}.zip` : `node-${V}-${process.platform}-${process.arch}.tar.gz`
  let sent = 0
  const site = http.createServer(async (q, r) => {
    if (q.url.endsWith('/index.json')) return r.end(JSON.stringify([{ version: V, lts: 'Stand-in', files: [`${os}-${process.arch}${IS_WIN ? '-zip' : os === 'osx' ? '-tar' : ''}`] }]))
    if (q.url.endsWith('SHASUMS256.txt')) return r.end(`${'0'.repeat(64)}  ${name}\n`)
    sent++
    r.writeHead(200, { 'content-length': 20_000_000 })
    for (let i = 0; i < 200 && !r.destroyed; i++) { r.write(Buffer.alloc(100_000)); await sleep(20) }
    r.end()
  })
  await new Promise((r) => { site.listen(0, '127.0.0.1', r) })
  let disk
  const kit = await startKit('setup-safe-node', { config: { setupDone: true }, env: ({ data, bin }) => {
    disk = path.join(path.dirname(bin), 'disk')
    fs.writeFileSync(disk, '300000000000')
    fs.mkdirSync(path.join(data, 'tools', 'node-Ab12Cd'), { recursive: true })
    fs.writeFileSync(path.join(data, 'tools', 'node-Ab12Cd', 'half.tar.gz'), 'half')
    return { BRIDGE_NODE_DIST: `http://127.0.0.1:${site.address().port}`, BRIDGE_TEST_DISK: disk, BRIDGE_TEST_DISK_ROOTS: data, NODE_OPTIONS: `--import ${pathToFileURL(path.join(TEST, 'stand-ins', 'disk.mjs')).href}` }
  } })
  const left = () => fs.readdirSync(path.join(kit.data, 'tools')).filter((n) => /^node-/.test(n))
  const job = async () => (await kit.api('/tools/node')).job
  try {
    ok(!!(await until(() => !left().length, 5000, 100)), 'what a download cut off by a stop left is cleared at the start', left())
    await kit.api('/tools/node', {})
    ok(!!(await until(async () => (await job())?.percent > 3, 15000, 60)), 'Node.js is downloading')
    fs.writeFileSync(disk, '0')
    const said = await until(async () => { const j = await job().catch(() => null); return j?.error && j }, 15000, 100)
    ok(/^Couldn't install Node\.js: the disk is full, or nearly\./.test(said?.error || ''), 'the disk full half way: that\'s what it says', said)
    await sleep(1000)
    ok(!!(await kit.api('/health').catch(() => kit.api('/fleet')).catch(() => null)) && !left().length, 'Bridge AI is still there, with nothing left behind', { left: left(), log: kit.log().slice(-600) })
    fs.writeFileSync(disk, '100000000')
    const n = sent
    await kit.api('/tools/node', {}).catch(() => {})
    const small = await until(async () => { const j = await job(); return j?.error && j }, 10000, 100)
    ok(/It needs about 350 MB\. Free up some space and try again\.$/.test(small?.error || '') && sent === n, 'too little room: said before anything downloads', { small, sent, n })
  } catch (e) { ok(false, `crashed: ${e.stack}`, kit.log().slice(-1500)) } finally { kit.stop(); site.closeAllConnections(); site.close() }
}

// ---------- A sign-in's code, and Bridge AI started again ----------
// A computer with npm and Node.js, and Claude Code signed out. login: how its login goes.
const computer = async (name, login) => {
  const kit = await startKit(name, { config: { setupDone: true, keepAgents: true } })
  kit.program('open', standIn('open'))
  kit.program('npm', "console.log(process.argv[2] === 'prefix' ? process.env.HOME + '/npm-global' : '10.0.0')\n")
  kit.program('node', "console.log('v22.0.0')\n")
  if (login) {
    kit.program('claude', standIn('claude'))
    fs.mkdirSync(path.join(kit.home, '.claude'), { recursive: true })
    fs.writeFileSync(path.join(kit.home, 'claude-login.json'), JSON.stringify(login))
    fs.writeFileSync(path.join(kit.home, '.claude', 'stand-in-signed-out'), '')
  }
  await kit.api('/setup/agents?fresh=1')
  return kit
}
const tabsOf = async (kit, re) => ((await kit.api('/fleet')).tabs || []).filter((x) => re.test(x.label))
const signIn = async (kit) => (await kit.api('/accounts/claude-default/login', {})).paneId
const asks = (kit, pane) => until(async () => (await kit.api(`/signins/${enc(pane)}`)).asksCode, 20000, 100)
const paste = (kit, pane, code) => kit.api(`/signins/${enc(pane)}/code`, { code }).then(() => ({ status: 200 }), (e) => ({ status: e.status, said: e.message }))
{
  const kit = await computer('setup-safe-code', { endAfter: 6000 })
  const codes = () => linesOf(path.join(kit.home, 'claude-codes.log'))
  const ran = path.join(kit.home, 'ran.txt')
  try {
    const pane = await signIn(kit)
    ok(!!(await asks(kit, pane)), 'Claude Code\'s login asks for a code')
    const odd = []
    for (const c of ['', 'abc', `x;touch ${ran}`, `$(touch\${IFS}${ran})`, 'one`two`', '\u001b[A\r', { a: 1 }, 'x'.repeat(3000)]) odd.push((await paste(kit, pane, c)).status)
    ok(odd.every((s) => s === 400) && !codes().length, 'what no code could be is turned away, with nothing typed', { odd, codes: codes() })
    ok((await paste(kit, 'w9:p9', 'good-code')).status === 409, 'and a code for a tab that isn\'t signing in')
    ok(!!(await until(async () => (await kit.api(`/signins/${enc(pane)}`)).ended, 20000, 50)), 'its login ends by itself')
    const late = await paste(kit, pane, 'good-code')
    await sleep(700)
    const screen = String((await kit.api(`/panes/${enc(pane)}/screen?lines=80`).catch(() => ({}))).ansi || '')
    ok(late.status === 409 && /isn't asking for a code any more/.test(late.said) && !/good-code/.test(screen) && !fs.existsSync(ran), 'a code pasted after that isn\'t typed at the shell there now, and the page says to start again', { late, screen: screen.slice(-300) })
    fs.writeFileSync(path.join(kit.home, 'claude-login.json'), '{}')
    const again = await signIn(kit)
    await asks(kit, again)
    const good = await paste(kit, again, ' good-code#with-its\n-other-half ')
    ok(good.status === 200 && !!(await until(() => codes().includes('good-code#with-its-other-half'), 10000, 100)), 'a code copied with spaces and a line end goes in whole, and Enter with it', { good, codes: codes() })
    ok(!!(await until(async () => !(await tabsOf(kit, /^Sign in/)).length, 20000, 200)), 'signed in: its tab closes itself')
  } catch (e) { ok(false, `crashed: ${e.stack}`, kit.log().slice(-1500)) } finally { await kit.stop() }
}
{
  const kit = await computer('setup-safe-again', {})
  try {
    const pane = await signIn(kit)
    await asks(kit, pane)
    await kit.restart(null, { keep: true })
    ok(!!(await until(async () => (await kit.api('/signins')).signins.some((s) => s.paneId === pane && s.account === 'claude-default'), 15000, 200)) && (await kit.api(`/signins/${enc(pane)}`)).asksCode, 'Bridge AI started again during a sign-in: it goes on in its tab, and the page finds it', await kit.api('/signins'))
    const next = await signIn(kit)
    await asks(kit, next)
    const tabs = await tabsOf(kit, /^Sign in/)
    ok(tabs.length === 1 && next !== pane, 'Sign in again: the one from before is stopped first, so there\'s one tab', tabs.map((t) => t.label))
    await kit.restart(null, { keep: true })
    await until(async () => (await kit.api('/signins')).signins.length, 15000, 200)
    await until(async () => (await paste(kit, next, 'good-after-a-restart')).status === 200, 10000, 500)
    ok(!!(await until(async () => !(await tabsOf(kit, /^Sign in/)).length, 25000, 200)) && linesOf(path.join(kit.home, 'claude-codes.log')).join() === 'good-after-a-restart', 'its code pasted after another start: signed in, and its tab closes itself', linesOf(path.join(kit.home, 'claude-codes.log')))
    ok(!(await kit.api('/signins')).signins.length, 'and it\'s off the list')
  } catch (e) { ok(false, `crashed: ${e.stack}`, kit.log().slice(-1500)) } finally { await kit.stop() }
}

// ---------- An install, and Bridge AI started again ----------
{
  const kit = await computer('setup-safe-install')
  // An installer that notes itself, and goes on until it's told to finish (go.txt).
  const log = path.join(kit.home, 'running.log')
  const go = path.join(kit.home, 'go.txt')
  kit.program('installer', `const fs = require('node:fs')
fs.appendFileSync(${JSON.stringify(log)}, process.pid + '\\n')
console.log('Downloading 10%')
const t = setInterval(() => { if (!fs.existsSync(${JSON.stringify(go)})) return; clearInterval(t); eval(${JSON.stringify(standIn('installer').replace(/__dirname/g, JSON.stringify(kit.bin)))}) }, 100)
`)
  const running = () => linesOf(log).map(Number).filter((p) => { try { process.kill(p, 0); return true } catch { return false } })
  const job = async () => (await kit.api('/setup/agents')).agents.find((a) => a.kind === 'codex')
  try {
    await kit.api('/setup/agents', { kinds: ['codex'] })
    await until(() => running().length, 25000, 100)
    const paneId = (await until(async () => { const j = (await job()).job; return j?.paneId && j }, 10000, 100))?.paneId
    await kit.restart(null, { keep: true })
    const after = await until(async () => { const j = (await job()).job; return j?.paneId && j }, 15000, 200)
    ok(after?.step === 'install' && !after.error && after.paneId === paneId, 'Bridge AI started again during an install: it goes on in the same tab, and its row says so', after)
    await kit.api('/setup/agents', { kinds: ['codex'] })
    await sleep(2500)
    ok(linesOf(log).length === 1 && running().length === 1 && (await tabsOf(kit, /^Install/)).length === 1, 'Set up pressed again: one installer, one tab', { log: linesOf(log), tabs: await tabsOf(kit, /^Install/) })
    fs.writeFileSync(go, '')
    ok(!!(await until(async () => (await job()).installed, 40000, 200)) && !!(await until(async () => !(await tabsOf(kit, /^Install/)).length, 25000, 200)), 'it finishes: installed, and its tab closes itself', await job())
  } catch (e) { ok(false, `crashed: ${e.stack}`, kit.log().slice(-1500)) } finally { await kit.stop() }
}
{
  const kit = await computer('setup-safe-gone')
  const log = path.join(kit.home, 'running.log')
  kit.program('installer', `require('node:fs').appendFileSync(${JSON.stringify(log)}, process.pid + '\\n'); setInterval(() => {}, 1000)\n`)
  const job = async () => (await kit.api('/setup/agents')).agents.find((a) => a.kind === 'codex').job
  try {
    await kit.api('/setup/agents', { kinds: ['codex'] })
    await until(() => linesOf(log).length, 25000, 100)
    await sleep(500)
    // (The terminals gone too: as after the computer restarted.)
    await kit.restart()
    const said = await until(async () => { const j = await job(); return j?.error && j }, 20000, 200)
    ok(/^Bridge AI was closed before .+ was installed\. Try again\.$/.test(said?.error || ''), 'the installer gone too when it starts again: the row says so', said || await job())
    await sleep(1500)
    ok(linesOf(log).length === 1, 'and nothing is installed by itself', linesOf(log))
    await kit.api('/setup/agents', { kinds: ['codex'] })
    ok(!!(await until(() => linesOf(log).length === 2, 25000, 100)) && (await tabsOf(kit, /^Install/)).length === 1, 'Try again starts it once, in one tab', await tabsOf(kit, /^Install/))
  } catch (e) { ok(false, `crashed: ${e.stack}`, kit.log().slice(-1500)) } finally { await kit.stop() }
}
done()
