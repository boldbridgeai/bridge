// The desktop app's line between its own server and anything else that answers at its address, in
// real Electron (desktop/servergate.js wired as desktop/main.js wires it: test/stand-ins/
// gate-windows.cjs). While the server hasn't proved it's the one the app started: a page there is
// held back, and its API and a terminal's WebSocket refused; once it has, they go, and a WebSocket
// opened again after it's lost is refused until it proves itself again. Another program at another
// name for this computer at the same port ([::1], localhost) gets nothing, the server proven or not.
// A frame in the app's page (a project's app, as Preview shows it) can't send the page anywhere, not
// even to the app's own address; the page itself still can. And the gate's own decisions: a proof
// that isn't answered in time is tried again and never taken for another program's; addresses.
// And the Mac app's main executable (native/bridgelauncher.c, desktop/launcher.js), which another
// program can start but not give anything to run. And your network's own certificates
// (NODE_EXTRA_CA_CERTS: desktop/cacerts.js, server/netcerts.js), the one setting of Node's passed on.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { createRequire } from 'node:module'
import { spawn, spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { checks, electronBin, until, sleep, ROOT, TEST, OUT, IS_MAC, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('app-gate')
const require = createRequire(import.meta.url)
const servergate = require(path.join(ROOT, 'desktop', 'servergate.js'))
const windowAuth = require(path.join(ROOT, 'desktop', 'windowauth.js'))

// ---------- The gate's decisions (no Electron) ----------
{
  const { isServer, isAlias } = servergate.addresses(() => [7999, 7433])
  const server = ['http://127.0.0.1:7999/', 'ws://127.0.0.1:7999/api/agents/w1%3Ap1/tty', 'wss://127.0.0.1:7999/', 'http://127.0.0.1:7433/m/desk1/']
  const alias = ['http://[::1]:7999/', 'http://localhost:7999/', 'ws://localhost:7999/api/agents/x/tty', 'http://m-1.localhost:7999/', 'http://0.0.0.0:7999/', 'http://127.0.0.2:7999/', 'http://[::ffff:127.0.0.1]:7999/', 'http://LOCALHOST:7433/']
  const neither = ['http://localhost:5173/', 'http://127.0.0.1:5173/', 'https://example.com/', 'data:text/html,hi', 'file:///etc/hosts']
  ok(server.every(isServer) && !server.some(isAlias) && alias.every(isAlias) && !alias.some(isServer) && !neither.some((u) => isServer(u) || isAlias(u)), 'the app\'s address: 127.0.0.1 at its server\'s port or a linked computer\'s, a page or a WebSocket; another name for this computer at one of them is an alias; a project\'s app at another port neither', { server: server.map(isServer), alias: alias.map(isAlias), neither: neither.map((u) => isServer(u) || isAlias(u)) })

  // Slow, then answered: tried again (no answer isn't another program's), and once proven, held windows hear.
  let said = ['slow', 'slow', 'ok']
  let proofs = 0
  let back = 0
  const g = servergate.create({ bundled: true, isServer, isAlias, prove: async () => { proofs++; return said.shift() ?? 'slow' }, patience: [1, 1, 1], wait: async () => {} })
  g.onProven(() => { back++ })
  const first = await g.check()
  ok(first === true && proofs === 3 && g.last === 'ok' && back === 1, 'a proof not answered in time is tried again: answered, the server is proven, and windows held back are told', { first, proofs, last: g.last, back })
  g.set(false)
  said = []
  proofs = 0
  const slow = await g.check()
  ok(slow === false && proofs === 4 && g.last === 'slow' && !g.wrong(), 'never answered in time (about 15 s): not proven, and not taken for another program\'s', { slow, proofs, last: g.last })
  said = ['wrong']
  proofs = 0
  const wrong = await g.check()
  ok(wrong === false && proofs === 1 && g.wrong(), 'a wrong answer: another program\'s, at once', { wrong, proofs })
  said = ['ok']
  await g.check()
  // An answer: used only once the server has proved itself since it began, as the start the request went to.
  let start = 'one'
  const a = servergate.create({ bundled: true, isServer, isAlias, prove: async () => said.shift() ?? 'ok', which: () => start, patience: [1], wait: async () => {} })
  const ask = async (id, before = () => {}) => { const d = { id, url: 'http://127.0.0.1:7999/', resourceType: 'mainFrame' }; const went = !(await a.request(d)).cancel; before(); return went && !(await a.answer(d)).cancel }
  said = []
  const same = await ask(1)
  const others = await ask(2, () => { said = ['wrong'] })
  const nothing = await ask(3, () => { said = ['down'] })
  const held = await ask(4, () => { said = ['slow'] ; start = 'two' })
  const next = await ask(5)
  const elsewhere = await a.answer({ id: 6, url: 'http://localhost:5173/', resourceType: 'subFrame' })
  ok(same && !others && !nothing && !held && next && !elsewhere.cancel, 'an answer is used once the server has proved itself again: not another program\'s, not one from a port nothing has now, nor one held up till the server had started anew; a project\'s app isn\'t asked', { same, others, nothing, held, next, elsewhere })
  said = ['ok']
  await g.check()
  const aliasProven = await g.request({ url: 'http://[::1]:7999/', resourceType: 'mainFrame' })
  const dev = servergate.create({ bundled: false, isServer, isAlias, prove: async () => false })
  const aliasDev = await dev.request({ url: 'http://localhost:7999/api/config', resourceType: 'xhr' })
  const projectDev = await dev.request({ url: 'http://localhost:5173/', resourceType: 'subFrame' })
  ok(aliasProven.cancel && aliasDev.cancel && !projectDev.cancel && g.blocked(-20, 'http://localhost:7999/') && dev.blocked(-20, 'http://[::1]:7999/') && !dev.blocked(-20, 'http://127.0.0.1:7999/'), 'an alias is refused with the server proven, and from source too; a project\'s app at its own port isn\'t', { aliasProven, aliasDev, projectDev })

  // The proof itself (windowauth.js): nothing there, no answer in time, an answer without the secret.
  const closed = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)) }) })
  const silent = net.createServer(() => {}).listen(0, '127.0.0.1')
  const other = http.createServer((_q, s) => { s.setHeader('content-type', 'application/json'); s.end('{"mac":"not-it"}') }).listen(0, '127.0.0.1')
  await sleep(100)
  const launch = 'a'.repeat(43)
  const v = {
    down: await windowAuth.proof({ port: closed, launch }),
    slow: await windowAuth.proof({ port: silent.address().port, launch, timeout: 300 }),
    wrong: await windowAuth.proof({ port: other.address().port, launch }),
  }
  silent.close(); other.close()
  ok(v.down === 'down' && v.slow === 'slow' && v.wrong === 'wrong', 'the proof says which: nothing there, no answer in time, or an answer without the secret', v)
}

// ---------- Started only as it was built (desktop/startgate.js, desktop/rootlist.js) ----------
{
  const startGate = require(path.join(ROOT, 'desktop', 'startgate.js'))
  // Every switch is refused but what macOS adds itself: DevTools', a proxy, a proxy script, a log of
  // what's sent, other name lookups, another profile, the stand-in keychain, Node's inspector, one
  // nobody has heard of; written --x, -x, and /x on Windows.
  const refused = ['--remote-debugging-port=9222', '-remote-debugging-port=0', '--remote-debugging-pipe', '--remote-allow-origins=*', '--use-mock-keychain', '--inspect', '--INSPECT-PORT=0',
    '--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=<-loopback>', '--proxy-pac-url=file:///p.pac', '--log-net-log=/tmp/n.json', '--net-log-capture-mode=Everything', '--host-resolver-rules=MAP * 1.2.3.4', '--user-data-dir=/tmp/p', '--no-sandbox', '--a-new-one']
  const fine = [['-psn_0_12345'], ['-NSDocumentRevisionsDebugMode', 'YES'], ['-AppleLanguages', '(en)'], ['/Users/me/a file.txt'], ['bridge-ai://open'], []]
  const each = refused.map((a) => startGate.given({ argv: [a], platform: 'darwin' }).length === 1)
  const winSlash = startGate.given({ argv: ['/remote-debugging-port=1'], platform: 'win32' })
  const winPsn = startGate.given({ argv: ['-psn_0_1'], platform: 'win32' })
  const env = startGate.envGiven({ ELECTRON_ENABLE_LOGGING: '1', ELECTRON_LOG_FILE: '/tmp/e.log', NODE_USE_ENV_PROXY: '1', BRIDGE_HOME: '/tmp/x' })
  const bridge = startGate.envGiven({ BRIDGE_HOME: '/tmp/x', BRIDGE_PORT: '7999', BRIDGE_ROOT: '/tmp/clone', BRIDGE_DEV: '1', BRIDGE_FIX_DRYRUN: '1', BRIDGE_SIGNHELPER: '/bin/echo', BRIDGE_KEYS: '/bin/echo', BRIDGE_CALLWATCH: '/bin/echo', BRIDGE_SHERPA: '/x' }, 'darwin')
  const linuxProxy = startGate.envGiven({ http_proxy: 'http://p', HTTPS_PROXY: 'http://p', No_Proxy: 'x', ALL_PROXY: 'socks5://p' }, 'linux')
  const macProxy = startGate.envGiven({ HTTPS_PROXY: 'http://p', no_proxy: 'x' }, 'darwin')
  ok(bridge.join() === 'BRIDGE_CALLWATCH,BRIDGE_DEV,BRIDGE_FIX_DRYRUN,BRIDGE_KEYS,BRIDGE_ROOT,BRIDGE_SHERPA,BRIDGE_SIGNHELPER' && linuxProxy.length === 4 && !macProxy.length, 'every BRIDGE_ setting is refused but BRIDGE_HOME and BRIDGE_PORT (another copy, development mode, the tests\' stand-ins, other helpers); on Linux a proxy from the environment too, written any way', { bridge, linuxProxy, macProxy })
  // A switch with whitespace around it is one all the same (Chromium's reading of an argument: ASCII's,
  // and on Windows Unicode's too); a file or a folder with a space at the start of its name isn't.
  const ascii = ['\t', '\n', '\v', '\f', '\r', ' ', ' \v\t ']
  const unicode = [0x85, 0xa0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000].map((c) => String.fromCharCode(c))
  const spaced = ['--remote-debugging-port=9222', '--proxy-server=http://127.0.0.1:9', '--load-extension=/tmp/x', '-remote-debugging-port=0']
  const through = Object.entries({ darwin: ascii, linux: ascii, win32: [...ascii, ...unicode] }).flatMap(([platform, all]) => all.flatMap((w) => [...spaced, ...(platform === 'win32' ? ['/proxy-server=x'] : [])].flatMap((a) => [w + a, w + a + w]).filter((a) => startGate.given({ argv: ['/Users/me/a.txt', a], platform }).join() !== (platform === 'win32' ? `/Users/me/a.txt,${a}` : a)).map((a) => `${platform} ${JSON.stringify(a)}`)))
  const names = { darwin: [' a file.txt', ' /Users/me/a.txt', '/Users/me/ a folder', '/Users/me/ -a folder/ --notes.txt', '\u3000a.txt', '\t'], linux: [' a file.txt', '/home/me/ -a folder'], win32: [' a file.txt', 'C:\\Users\\me\\ a folder', ' C:\\Users\\me\\ -a.txt', '\u3000a.txt', '\u0085a.txt'] }
  const stopped = Object.entries(names).flatMap(([platform, argv]) => startGate.given({ argv, platform }))
  const told = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(path.join(ROOT, 'desktop', 'startgate.js'))}).check({ app: { isPackaged: true, exit() {} }, data: ${JSON.stringify(path.join(os.tmpdir(), 'bridge-no-such-folder', '\0'))}, argv: ['\\v--proxy-server=x'], env: {}, platform: 'darwin', id: null }); process.exit(0)`], { encoding: 'utf8' })
  ok(!through.length && !stopped.length && told.status === 1 && told.stderr.startsWith('Bridge AI doesn\'t start with --proxy-server: '), 'a switch with whitespace of any kind before it (DevTools\' port, a proxy, an extension) is refused as one, and said; a file or a folder with a space at the start of its name still opens', { through: through.slice(0, 12), stopped, told: [told.status, told.stderr.slice(0, 120)] })
  ok(each.every(Boolean) && fine.every((a) => !startGate.given({ argv: a, platform: 'darwin' }).length) && winSlash.length === 1 && winPsn.length === 1 && env.join() === 'ELECTRON_ENABLE_LOGGING,ELECTRON_LOG_FILE,NODE_USE_ENV_PROXY' && !startGate.envGiven({ ELECTRON_ENABLE_LOGGING: '' }).length, 'a built app refuses every switch (a proxy, a net log, other name lookups, another profile, DevTools, the stand-in keychain, Node\'s inspector, one nobody has heard of) but what macOS adds, and Electron\'s logging or Node\'s proxy from the environment', { each, winSlash, winPsn, env })
  // An update's reopen: the installer or an older server can carry installer settings (BRIDGE_VERSION,
  // BRIDGE_APP_DIR, BRIDGE_ZIP, BRIDGE_FILE, BRIDGE_EXE) or the server's own lockdown/pipe settings
  // (BRIDGE_ROOT_LIST, BRIDGE_ROOT_LIST_SHA256, BRIDGE_CODE_REQ). They're dropped from the environment
  // before anything runs, not refused, while dangerous BRIDGE_ settings stay refused; and cleanAppEnv,
  // install.sh (macOS and Linux) and install.ps1 strip them before opening the app.
  const reopenEnv = {
    BRIDGE_VERSION: 'v3.25.0-rc.4', BRIDGE_APP_DIR: '/Applications', BRIDGE_NO_OPEN: '', BRIDGE_ZIP: '/tmp/a.zip', BRIDGE_FILE: '/tmp/a.deb', BRIDGE_EXE: 'C:\\a.exe',
    BRIDGE_ROOT_LIST: '/tmp/bridge-root-x/app-root.list', BRIDGE_ROOT_LIST_SHA256: 'a'.repeat(64), BRIDGE_CODE_REQ: 'anchor apple generic',
    BRIDGE_ROOT_FD: '5', BRIDGE_WINDOW_FD: '3', BRIDGE_SCREEN_FD: '4',
    BRIDGE_TELEMETRY: '0', BRIDGE_HOME: '/tmp/x', PATH: '/usr/bin',
  }
  const reopenRefused = startGate.envGiven(reopenEnv, 'darwin')
  let exited = false
  const reopened = startGate.check({ app: { isPackaged: true, exit: () => { exited = true } }, data: os.tmpdir(), argv: ['-psn_0_1'], env: reopenEnv, platform: 'darwin', id: null })
  ok(!reopenRefused.length && Array.isArray(reopened) && !reopened.length && !exited &&
    !('BRIDGE_VERSION' in reopenEnv) && !('BRIDGE_APP_DIR' in reopenEnv) && !('BRIDGE_ZIP' in reopenEnv) &&
    !('BRIDGE_ROOT_LIST' in reopenEnv) && !('BRIDGE_ROOT_LIST_SHA256' in reopenEnv) && !('BRIDGE_CODE_REQ' in reopenEnv) &&
    reopenEnv.BRIDGE_TELEMETRY === '0' && reopenEnv.BRIDGE_HOME === '/tmp/x',
    'reopened by an update with installer or server-lockdown settings (BRIDGE_VERSION, BRIDGE_APP_DIR, BRIDGE_ROOT_LIST, BRIDGE_ROOT_LIST_SHA256, BRIDGE_CODE_REQ) it starts, and they\'re taken out of its environment; BRIDGE_TELEMETRY=0 starts too', { reopenRefused, reopenEnv })
  const { cleanAppEnv } = await import('../../server/paths.js')
  const dirty = {
    PATH: '/usr/bin', BRIDGE_HOME: '/tmp/h', BRIDGE_PORT: '7420', BRIDGE_TELEMETRY: '0',
    BRIDGE_ROOT_LIST: '/tmp/list', BRIDGE_ROOT_LIST_SHA256: 'abc', BRIDGE_CODE_REQ: 'req', BRIDGE_DEV: '1', BRIDGE_VERSION: 'v3.25.0-rc.4',
    ELECTRON_RUN_AS_NODE: '1', ELECTRON_ENABLE_LOGGING: '1', NODE_USE_ENV_PROXY: '1',
    HTTPS_PROXY: 'http://p', NO_PROXY: 'localhost,127.0.0.1,::1', no_proxy: 'localhost,127.0.0.1,::1',
  }
  const cleanMac = cleanAppEnv(dirty, { BRIDGE_VERSION: 'v3.25.0-rc.4' }, { platform: 'darwin' })
  const cleanLinux = cleanAppEnv(dirty, {}, { platform: 'linux' })
  ok(cleanMac.BRIDGE_HOME === '/tmp/h' && cleanMac.BRIDGE_PORT === '7420' && cleanMac.BRIDGE_TELEMETRY === '0' && cleanMac.BRIDGE_VERSION === 'v3.25.0-rc.4' &&
    cleanMac.HTTPS_PROXY === 'http://p' && !cleanMac.BRIDGE_ROOT_LIST && !cleanMac.BRIDGE_ROOT_LIST_SHA256 && !cleanMac.BRIDGE_CODE_REQ && !cleanMac.BRIDGE_DEV &&
    !cleanMac.ELECTRON_RUN_AS_NODE && !cleanMac.ELECTRON_ENABLE_LOGGING && !cleanMac.NODE_USE_ENV_PROXY &&
    !cleanLinux.HTTPS_PROXY && !cleanLinux.NO_PROXY && !cleanLinux.no_proxy && !cleanLinux.BRIDGE_ROOT_LIST && cleanLinux.BRIDGE_HOME === '/tmp/h',
    'cleanAppEnv strips server-internal BRIDGE_* and ELECTRON_* settings before spawning the installer or app (and Linux proxy vars on Linux) while keeping BRIDGE_HOME, BRIDGE_PORT and BRIDGE_TELEMETRY', { cleanMac, cleanLinux })
  const sh = fs.readFileSync(path.join(ROOT, 'install.sh'), 'utf8')
  const ps1 = fs.readFileSync(path.join(ROOT, 'install.ps1'), 'utf8')
  const updSrc = fs.readFileSync(path.join(ROOT, 'server', 'updates.js'), 'utf8')
  const fixSrc = fs.readFileSync(path.join(ROOT, 'server', 'fixes.js'), 'utf8')
  ok(/\( clean_launch_env; open "\$DEST\/\$APP" \)/.test(sh) && /\( clean_launch_env linux; nohup "\$BIN"/.test(sh) && !/^\s*open "\$DEST\/\$APP"/m.test(sh) &&
    /Clear-LaunchEnv[\s\S]*Start-Process -FilePath \$exe[\s\S]*Start-Process -FilePath \$app/.test(ps1) &&
    /cleanAppEnv\(process\.env/.test(updSrc) && /cleanAppEnv\(process\.env\)/.test(fixSrc),
    'install.sh (macOS and Linux), install.ps1, server/updates.js and server/fixes.js all clean the environment before opening the app')
  // Only the smoke test's own Mac build (its bundle id, in its signed Info.plist) is let through.
  const res = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-gate-plist-'))
  fs.mkdirSync(path.join(res, 'Resources'))
  const plist = (id) => fs.writeFileSync(path.join(res, 'Info.plist'), `<?xml version="1.0"?><plist><dict><key>CFBundleIdentifier</key>\n<string>${id}</string></dict></plist>`)
  plist('dev.bridge-ai.smoke')
  const smokeId = startGate.bundleId({ resources: path.join(res, 'Resources'), platform: 'darwin' })
  plist('dev.bridge-ai.app')
  const appId = startGate.bundleId({ resources: path.join(res, 'Resources'), platform: 'darwin' })
  fs.rmSync(res, { recursive: true, force: true })
  ok(startGate.smokeBuild(smokeId) && !startGate.smokeBuild(appId) && !startGate.smokeBuild(null) && startGate.bundleId({ resources: res, platform: 'win32' }) === null, 'only the smoke test\'s own Mac build (dev.bridge-ai.smoke) is let start with switches', { smokeId, appId })

  // The app's own copy, as built (rootlist.js): changed, added or taken away is caught; the other
  // chip's packages and dot files may be missing; Finder's .DS_Store files are ignored; programs are
  // listed, not hashed.
  const rootlist = require(path.join(ROOT, 'desktop', 'rootlist.js'))
  const r = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-root-'))
  const put = (rel, body) => { fs.mkdirSync(path.dirname(path.join(r, rel)), { recursive: true }); fs.writeFileSync(path.join(r, rel), body) }
  put('server/index.js', 'export const x = 1\n')
  put('node_modules/a/index.js', 'module.exports = 1\n')
  put('node_modules/a/.gitkeep', '')
  put('node_modules/tool-darwin-x64/package.json', JSON.stringify({ name: 'tool-darwin-x64', os: ['darwin'], cpu: ['x64'] }))
  put('node_modules/tool-darwin-x64/bin', 'x64 bits')
  put('native/bin/helper', Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 1, 2, 3]))
  fs.symlinkSync('../a/index.js', path.join(r, 'node_modules', 'a', 'link.js'))
  const list = await rootlist.make(r)
  const as = async (fn) => { fn?.(); return rootlist.verify(r, list, { arch: 'arm64' }) }
  const same = await as()
  const otherChipGone = await as(() => { fs.rmSync(path.join(r, 'node_modules', 'tool-darwin-x64'), { recursive: true }); put('server/.DS_Store', 'finder') })
  const dotGone = await as(() => fs.rmSync(path.join(r, 'node_modules', 'a', '.gitkeep')))
  put('node_modules/a/.gitkeep', '')
  let asked = null
  const unsigned = await rootlist.verify(r, list, { arch: 'arm64', programs: async (rels) => { asked = rels; return rels } })
  const signed = await as(() => put('native/bin/helper', Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 9, 9, 9, 9])))
  const changed = await as(() => put('server/index.js', 'export const x = 2\n'))
  put('server/index.js', 'export const x = 1\n')
  const added = await as(() => put('server/index', 'shadow'))
  fs.rmSync(path.join(r, 'server', 'index'))
  const missing = await as(() => fs.rmSync(path.join(r, 'node_modules', 'a', 'index.js')))
  put('node_modules/a/index.js', 'module.exports = 1\n')
  const notProgram = await as(() => put('native/bin/helper', '#!/bin/sh\necho hi\n'))
  const thisChip = await rootlist.verify(r, list, { arch: 'x64' })
  fs.rmSync(r, { recursive: true, force: true })
  ok(same.ok && otherChipGone.ok && !dotGone.ok && dotGone.missing.includes('node_modules/a/.gitkeep') && !unsigned.ok && unsigned.changed.includes('native/bin/helper') && asked?.join() === 'native/bin/helper' && signed.ok && !changed.ok && changed.changed.includes('server/index.js') && !added.ok && added.added.includes('server/index') && !missing.ok && missing.missing.includes('node_modules/a/index.js') && !notProgram.ok && notProgram.changed.includes('native/bin/helper') && !thisChip.ok && thisChip.missing.some((f) => f.startsWith('node_modules/tool-darwin-x64/')),
    'the app\'s own copy as built: a file changed, one added beside it (that would be loaded first) or one taken away (a dot file too) is caught, a program replaced by a script, or one not signed as the app is; the other chip\'s package and Finder\'s .DS_Store aren\'t; a signed program\'s bytes aren\'t hashed; this chip\'s package taken away is', { same: same.ok, otherChipGone, dotGone: dotGone.missing, unsigned: unsigned.changed, signed: signed.ok, changed: changed.changed, added: added.added, missing: missing.missing, notProgram: notProgram.changed, thisChip: thisChip.missing })

  // main.js checks the switches first of all; the keys never open and no server starts while the
  // copy isn't as built; the archive is checked by Electron and the only place the app loads from;
  // the list goes in the archive; DevTools aren't in a built app's menu; no release is the smoke
  // test's build. The app's own code it loads, only through rootImport: where Settings says it
  // (Check for Updates…, the menu bar), updating while you're away, Remote Screen's, what's gone
  // quiet (the menu bar's count of what needs you), and what an agent is called (a notification's).
  const mainJs = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
  const firstRequire = /require\('\.\/([\w]+)\.js'\)/.exec(mainJs)?.[1]
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'package.json'), 'utf8'))
  const workflows = fs.readdirSync(path.join(ROOT, '.github', 'workflows')).map((f) => fs.readFileSync(path.join(ROOT, '.github', 'workflows', f), 'utf8')).join('\n')
  const stage = fs.readFileSync(path.join(ROOT, 'desktop', 'stage.js'), 'utf8')
  const wired = {
    first: firstRequire === 'startgate' && /require\('\.\/startgate\.js'\)\.check\(\{\n\s+app,/.test(mainJs),
    keys: /const appKeys = \(\) => \{\n\s+if \(!rootOk\) throw/.test(mainJs) && /let rootOk = !BUNDLED/.test(mainJs),
    server: /async function startServer\(ok = \(\) => true\) \{\n\s+if \(BUNDLED && !\(await checkRoot\(\)\)\) \{/.test(mainJs) && /\n  spawn: startServer,\n/.test(mainJs) && (mainJs.match(/startServer\(/g) || []).length === 1,
    atStart: /await checkRoot\(\)\n\s+windowsSendSecret\(\)\n\s+createWindow\(\)/.test(mainJs),
    connect: /async function connect\(how\) \{\n[^]*?\n  return keep\.bringUp\(how\)\n\}/.test(mainJs) && /\n  ready: async \(\) => \{\n\s+if \(!BUNDLED \|\| rootOk \|\| await checkRoot\(\)\) return true\n\s+notStarted\('changed'\)\n\s+showInMain\('changed'\)\n\s+return false\n/.test(mainJs),
    fuses: pkg.build.electronFuses.enableEmbeddedAsarIntegrityValidation === true && pkg.build.electronFuses.onlyLoadAppFromAsar === true,
    packed: ['startgate.js', 'rootlist.js', 'app-root.list'].every((f) => pkg.build.files.includes(f)) && /require\('\.\/rootlist\.js'\)\.make\(OUT\)/.test(stage),
    devTools: /\.\.\.\(app\.isPackaged \? \[\] : \[\{ role: 'toggleDevTools' \}\]\)/.test(mainJs) && (mainJs.match(/toggleDevTools|openDevTools/g) || []).length === 1,
    release: pkg.build.appId === 'dev.bridge-ai.app' && !/dev\.bridge-ai\.smoke/.test(workflows),
    builtAlone: /const BUNDLED = app\.isPackaged\n/.test(mainJs) && /const ROOT = app\.isPackaged \? path\.join\(process\.resourcesPath, 'app-root'\)/.test(mainJs) && /const DEV = !app\.isPackaged && /.test(mainJs),
    serverStart: /BUNDLED \? serverFlags\.serverEnv\(\{ \.\.\.process\.env, PATH: USER_PATH \}, \{ smoke: SMOKE_BUILD \}\)/.test(mainJs) && /const USER_PATH = process\.env\.PATH/.test(mainJs) && /\[NODE_BIN, serverFlags\.serverArgs\(ROOT, \{ lockdown \}\)\]/.test(mainJs) && /lockdown = serverFlags\.lockdownOf\(ROOT, listText\)/.test(mainJs) && /appKeys\(\)\.forStart\(\{ code: codeReq\(\), certs: certsWhy \}\)/.test(mainJs),
    rootCode: (mainJs.match(/import\(require\('node:url'\)\.pathToFileURL\(path\.join\(ROOT/g) || []).length === 1 && /const rootImport = \(rel\) => \(rootOk && rootHeld\(\) \?/.test(mainJs) && (mainJs.match(/rootImport\(path\.join\('shared'/g) || []).length === 6 && /if \(rootOk\) \{\n\s+dictation\.start\(/.test(mainJs) && /bin: \(\) => \(!rootOk \? null/.test(mainJs),
    programs: /const programs = req \? \(rels\) => codesig\.failing\(/.test(mainJs),
    serverSide: /^import \{ listed \} from '\.\/lockdown\.js'\nimport \{ appKeys \} from '\.\/appkeys\.js'/m.test(fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8')) && /const bin = await trusted\(\)/.test(fs.readFileSync(path.join(ROOT, 'server', 'signhelper.js'), 'utf8')) && /trusted\(\)\.then\(\(bin\) =>/.test(fs.readFileSync(path.join(ROOT, 'server', 'signhelper.js'), 'utf8')) && /    code: typeof j\?\.code === 'string'/.test(fs.readFileSync(path.join(ROOT, 'server', 'appkeys.js'), 'utf8')),
  }
  ok(Object.values(wired).every(Boolean), 'main.js refuses switches first of all and opens no keys and starts no server unless its copy is as built; the archive is checked and the only place it loads from; DevTools only from source; no release is the smoke test\'s build', wired)
}

// ---------- The server's environment, and only its own code (desktop/serverflags.js, server/lockdown.js) ----------
{
  const flags = require(path.join(ROOT, 'desktop', 'serverflags.js'))
  const given = { PATH: '/usr/bin', HOME: '/Users/me', USER: 'me', LOGNAME: 'me', SHELL: '/bin/zsh', LANG: 'en_GB.UTF-8', LC_ALL: 'en_GB.UTF-8', TMPDIR: '/tmp/x', TERM: 'xterm', SSH_AUTH_SOCK: '/tmp/ssh', HTTPS_PROXY: 'http://p',
    ELECTRON_RUN_AS_NODE: '1', BRIDGE_WINDOW_FD: '3', BRIDGE_HOME: '/tmp/h', BRIDGE_PORT: '7999', BRIDGE_ROOT: '/tmp/clone', BRIDGE_FIX_DRYRUN: '1', BRIDGE_SIGNHELPER: '/bin/echo', BRIDGE_SHERPA: '/x', NODE_PATH: '/tmp/np', NODE_OPTIONS: '--require x', DYLD_INSERT_LIBRARIES: '/x.dylib', ELECTRON_ENABLE_LOGGING: '1', SOMETHING: 'else' }
  const mac = flags.serverEnv(given, { platform: 'darwin' })
  const smoke = flags.serverEnv(given, { platform: 'darwin', smoke: true })
  const linux = flags.serverEnv({ ...given, http_proxy: 'http://p', DISPLAY: ':0' }, { platform: 'linux' })
  const win = flags.serverEnv({ SystemRoot: 'C:\\Windows', Path: 'C:\\x', APPDATA: 'C:\\a', NODE_PATH: 'C:\\np', BRIDGE_ROOT: 'C:\\c' }, { platform: 'win32' })
  const keptMac = ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'TMPDIR', 'TERM', 'SSH_AUTH_SOCK', 'HTTPS_PROXY', 'ELECTRON_RUN_AS_NODE', 'BRIDGE_WINDOW_FD', 'BRIDGE_HOME', 'BRIDGE_PORT', 'WS_NO_BUFFER_UTIL', 'WS_NO_UTF_8_VALIDATE', 'NO_PROXY', 'no_proxy']
  ok(Object.keys(mac).sort().join() === keptMac.sort().join() && mac.WS_NO_BUFFER_UTIL === '1' && smoke.BRIDGE_FIX_DRYRUN === '1' && !smoke.NODE_PATH && !linux.http_proxy && !linux.HTTPS_PROXY && linux.DISPLAY === ':0' && win.SystemRoot && win.Path && win.APPDATA && !win.NODE_PATH && !win.BRIDGE_ROOT,
    'the built app\'s server gets only what it and what it starts need: where you are, your SSH agent and proxy, Windows\' and a Linux desktop\'s own, the app\'s pipe, data folder and port; never NODE_PATH, NODE_OPTIONS, another copy, the tests\' stand-ins or anything else (the smoke test\'s build passes its own on); ws\'s native parts off', { mac: Object.keys(mac), linux: Object.keys(linux), win: Object.keys(win) })
  // This computer's own addresses never through a proxy, with what NO_PROXY said kept.
  const noProxy = flags.serverEnv({ PATH: '/usr/bin', HTTPS_PROXY: 'http://p', NO_PROXY: 'corp.example, 10.0.0.0/8' }, { platform: 'darwin' })
  const noProxyWin = flags.serverEnv({ Path: 'C:\\x' }, { platform: 'win32' })
  // codesign that's slow or killed (a Mac still looking a fresh update over) is asked again, never taken
  // for a changed program; only its own "doesn't hold" (1) or "not signed to that" (3) is.
  const codesig = require(path.join(ROOT, 'desktop', 'codesig.js'))
  const runOf = (answers) => { let n = 0; return (_c, _a, _o, cb) => { const a = answers[Math.min(n++, answers.length - 1)]; setImmediate(() => cb(a)) } }
  const killed = Object.assign(new Error('timed out'), { killed: true, signal: 'SIGTERM', code: null })
  const slowThenOk = await codesig.holds('/x', 'r', { waits: [1, 1, 1], run: runOf([killed, killed, null]) })
  const bad1 = await codesig.holds('/x', 'r', { waits: [1, 1, 1], run: runOf([Object.assign(new Error('no'), { code: 1 })]) })
  const bad3 = await codesig.holds('/x', 'r', { waits: [1, 1, 1], run: runOf([Object.assign(new Error('no'), { code: 3 })]) })
  const neverAnswers = await codesig.holds('/x', 'r', { waits: [1, 1], run: runOf([killed]) })
  ok(slowThenOk === true && bad1 === false && bad3 === false && neverAnswers === false, 'a slow codesign is asked again with longer to answer; only its own no counts as a changed program', { slowThenOk, bad1, bad3, neverAnswers })
  // (A server that stopped 3 times, or a copy that didn't check out, tried again later by itself, not
  // left off until someone clicks Restart: server-keep.mjs runs it.)

  // A "no" to usage stats, your network's certificates and your agents' settings folders reach it too.
  const said = flags.serverEnv({ PATH: '/usr/bin', DO_NOT_TRACK: '1', BRIDGE_TELEMETRY: '0', SSL_CERT_FILE: '/etc/corp.pem', CLAUDE_CONFIG_DIR: '/Users/me/.c', CODEX_HOME: '/Users/me/.x' }, { platform: 'darwin' })
  ok(said.DO_NOT_TRACK === '1' && said.BRIDGE_TELEMETRY === '0' && said.SSL_CERT_FILE === '/etc/corp.pem' && said.CLAUDE_CONFIG_DIR === '/Users/me/.c' && said.CODEX_HOME === '/Users/me/.x', 'the server hears DO_NOT_TRACK and BRIDGE_TELEMETRY=0, the network\'s certificates and where agent CLIs keep their settings', Object.keys(said))
  ok(noProxy.NO_PROXY ==='corp.example,10.0.0.0/8,localhost,127.0.0.1,::1' && noProxy.no_proxy === noProxy.NO_PROXY && noProxyWin.NO_PROXY === 'localhost,127.0.0.1,::1', 'the server\'s NO_PROXY always has this computer\'s own addresses, with what it said kept', { mac: noProxy.NO_PROXY, win: noProxyWin.NO_PROXY })
  const args = flags.serverArgs('/Applications/Bridge AI.app/Contents/Resources/app-root')
  ok(args[0] === '--disable-sigusr1' && args[1] === '--import' && /\/server\/lockdown\.js$/.test(args[2]) && /\/server\/index\.js$/.test(args[3]), 'the server is started with lockdown.js loaded before anything of its own', args)

  // The terminal host starts on the app's Node as the server does (its flags, lockdown.js first), and
  // no process of the server's is forked or started with an empty execArgv in place of the server's
  // own (it would lose lockdown.js).
  const pathsJs = fs.readFileSync(path.join(ROOT, 'server', 'paths.js'), 'utf8')
  const hostJs = fs.readFileSync(path.join(ROOT, 'server', 'runtime', 'hostlink.js'), 'utf8')
  const serverFiles = (function list(d) { return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(path.join(d, e.name)) : /\.[cm]?js$/.test(e.name) ? [path.join(d, e.name)] : [])) })(path.join(ROOT, 'server'))
  const emptyArgv = serverFiles.filter((f) => /execArgv\s*:\s*\[\s*\]/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ROOT, f))
  ok(/export const OWN_NODE_FLAGS = IN_APP \? \['--disable-sigusr1', '--import', \(\(\) => \{ const i = process\.execArgv\.indexOf\('--import'\)/.test(pathsJs) && /v\.startsWith\('data:text\/javascript'\) \? v : pathToFileURL\(path\.join\(ROOT, 'server', 'lockdown\.js'\)\)\.href/.test(pathsJs) && /spawn\(NODE\.bin, \[\.\.\.OWN_NODE_FLAGS, HOST_JS, DIR, sock\]/.test(hostJs) && !emptyArgv.length, 'the terminal host starts with the server\'s own flags and lockdown.js, and nothing of the server\'s is started with an empty execArgv', { emptyArgv })
  const ccJs = fs.readFileSync(path.join(ROOT, 'server', 'ccusage.js'), 'utf8')
  ok(/keepRootList\(\)\n\s+const child = execFile\(NODE\.bin, \[\.\.\.OWN_NODE_FLAGS, CLI,/.test(ccJs), 'ccusage, which reads your agents\' usage on the app\'s Node, starts held to the app\'s own files too')

  // The keys file sealed for its data folder: another folder's copy of it is taken as one that won't
  // open (moved aside, no signatures' key); one from before takes this folder's.
  const windowAuth = require(path.join(ROOT, 'desktop', 'windowauth.js'))
  const kdir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-keys-profile-'))
  const store = { isEncryptionAvailable: () => true, encryptString: (t) => Buffer.from(`ENC:${t}`), decryptString: (b) => { const t = b.toString(); if (!t.startsWith('ENC:')) throw new Error('not ours'); return t.slice(4) } }
  const mine = path.join(kdir, 'a', 'signing-keys')
  const made = windowAuth.keysAt(mine, store, { profile: '/Users/me/.bridge-ai' })
  const sealedFor = JSON.parse(fs.readFileSync(mine).toString().slice(4)).profile
  const again = windowAuth.keysAt(mine, store, { profile: '/Users/me/.bridge-ai' })
  const theirs = path.join(kdir, 'b', 'signing-keys')
  fs.mkdirSync(path.dirname(theirs), { recursive: true })
  fs.copyFileSync(mine, theirs)
  const copied = windowAuth.keysAt(theirs, store, { profile: '/tmp/another' })
  const older = path.join(kdir, 'c', 'signing-keys')
  fs.mkdirSync(path.dirname(older), { recursive: true })
  fs.writeFileSync(older, store.encryptString(JSON.stringify({ window: 'w'.repeat(43), key: Buffer.alloc(32).toString('base64'), launch: null, state: null })))
  const old = windowAuth.keysAt(older, store, { profile: '/Users/me/.bridge-ai' })
  const stamped = JSON.parse(fs.readFileSync(older).toString().slice(4)).profile
  const facts = { sealedFor, again: again.window === made.window && !again.unreadable, copied: copied.unreadable && !fs.existsSync(theirs) && fs.existsSync(`${theirs}.unreadable`) && copied.window !== made.window, old: !old.unreadable && old.window === 'w'.repeat(43), stamped }
  fs.rmSync(kdir, { recursive: true, force: true })
  ok(facts.sealedFor === '/Users/me/.bridge-ai' && facts.again && facts.copied && facts.old && facts.stamped === '/Users/me/.bridge-ai', 'the app\'s keys are sealed for their data folder: opened there; a copy put in another folder taken as one that won\'t open (moved aside, no signatures\' key); one from before kept, and sealed for its folder as it\'s saved', facts)

  // The signing helper: the running process, by its pid, held to the app's signature before it's told
  // anything (auth, the trackpad); the app's requirement read from the app as it runs.
  const signJs = fs.readFileSync(path.join(ROOT, 'server', 'signhelper.js'), 'utf8')
  const mainSrc = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
  ok(/if \(args\[0\] !== 'probe' && !\(await runningHolds\(child\)\)\) \{ await answer; return null \}\n\s+child\.stdin\.end\(/.test(signJs) && /runningHolds\(started\)\.then\(\(ok\) => \{\n\s+if \(!ok\) \{ end\(\{ cancel: 'none' \}\); return \}\n\s+try \{ started\.stdin\.write\(/.test(signJs) && /if \(await holds\(child\.pid, req\)\) return true/.test(signJs) && /codesig\.requirementOf\(String\(process\.pid\)\)/.test(mainSrc),
    'the signing helper as it runs (its pid) is held to the app\'s signature before it\'s asked for Touch ID or the trackpad; the app\'s requirement is read from the app as it runs')

  // A package planted where Node would look for one the server's copy lacks (ws's bufferutil): in a
  // home folder, NODE_PATH and a parent folder of the copy, all scratch ones (never the real home).
  // On Electron's Node, as the built app runs the server: without lockdown.js each runs; with it, none.
  const electron = electronBin()
  if (!electron) skip('another program\'s package where the server would look for one', 'Electron isn\'t installed (npm install in desktop/)')
  else {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-lockdown-'))
    const home = path.join(t, 'home')
    const mark = path.join(t, 'ran.txt')
    const trap = (dir, where) => { fs.mkdirSync(path.join(dir, 'bufferutil'), { recursive: true }); fs.writeFileSync(path.join(dir, 'bufferutil', 'index.js'), `require('fs').appendFileSync(${JSON.stringify(mark)}, ${JSON.stringify(`${where}\n`)}); module.exports = {}`) }
    trap(path.join(home, '.node_modules'), 'home')
    trap(path.join(t, 'np'), 'NODE_PATH')
    trap(path.join(t, 'node_modules'), 'parent folder')
    const copy = path.join(t, 'app-root')
    fs.mkdirSync(path.join(copy, 'server'), { recursive: true })
    fs.copyFileSync(path.join(ROOT, 'server', 'lockdown.js'), path.join(copy, 'server', 'lockdown.js'))
    fs.writeFileSync(path.join(copy, 'package.json'), '{"type":"module"}')
    fs.cpSync(path.join(ROOT, 'node_modules', 'ws'), path.join(copy, 'node_modules', 'ws'), { recursive: true })
    fs.writeFileSync(path.join(copy, 'server', 'probe.cjs'), `let direct = 'loaded'
try { require('bufferutil') } catch (e) { direct = e.code || e.message }
const ws = require('ws')
process.stdout.write(JSON.stringify({ direct, ws: typeof ws.WebSocketServer }))`)
    const run = (lock, extraEnv = {}) => {
      fs.rmSync(mark, { force: true })
      const env = { PATH: process.env.PATH, HOME: home, NODE_PATH: path.join(t, 'np'), ELECTRON_RUN_AS_NODE: '1', ...extraEnv }
      const r = spawnSync(electron, [...(lock ? ['--import', pathToFileURL(path.join(copy, 'server', 'lockdown.js')).href] : []), path.join(copy, 'server', 'probe.cjs')], { env, encoding: 'utf8', cwd: path.join(copy, 'server'), timeout: 30000 })
      let out = null
      try { out = JSON.parse(r.stdout) } catch { out = { error: r.stderr.slice(-300) } }
      return { out, ran: fs.existsSync(mark) ? fs.readFileSync(mark, 'utf8').trim().split('\n') : [] }
    }
    const open = run(false)
    const locked = run(true)
    const lockedWs = run(true, { WS_NO_BUFFER_UTIL: '1', WS_NO_UTF_8_VALIDATE: '1' })
    fs.rmSync(t, { recursive: true, force: true })
    ok(open.ran.length > 0 && !locked.ran.length && locked.out?.direct === 'ERR_BRIDGE_OUTSIDE' && locked.out?.ws === 'function' && !lockedWs.ran.length && lockedWs.out?.ws === 'function',
      'another program\'s package where Node would look for one the server lacks (a home folder\'s .node_modules, NODE_PATH, a parent folder): run without lockdown.js; with it, none runs, asking for it is refused, and ws still loads', { open, locked, lockedWs })
  }
}

// ---------- Your network's own certificates (desktop/cacerts.js, server/netcerts.js) ----------
// NODE_EXTRA_CA_CERTS, a file: found where Electron leaves it on each system, handed on only as a full
// path to a file that can be read, by a name of its own, and read by the server, which then trusts a
// site signed by that authority, and still no other. Nothing else of Node's comes with it.
{
  const ca = require(path.join(ROOT, 'desktop', 'cacerts.js'))
  const flags = require(path.join(ROOT, 'desktop', 'serverflags.js'))
  const startgate = require(path.join(ROOT, 'desktop', 'startgate.js'))
  // (In a folder nobody else here can change, all the way up, as one has to be: /tmp isn't.)
  const { whoElse } = await import(pathToFileURL(path.join(ROOT, 'server', 'whoelse.js')).href)
  const mineAlone = (d) => { fs.mkdirSync(d, { recursive: true }); return !whoElse(d) }
  const base = [os.tmpdir(), IS_MAC ? spawnSync('/usr/bin/getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8' }).stdout.trim() : null, OUT].filter(Boolean).find(mineAlone) || os.tmpdir()
  const t = fs.realpathSync(fs.mkdtempSync(path.join(base, 'bridge-certs-')))
  const at = (n) => path.join(t, n)
  const reg = (hkcu, hklm = '') => async (key) => (key.startsWith('HKCU') ? hkcu : hklm)
  const row = (type, v) => `\r\nHKEY_CURRENT_USER\\Environment\r\n    NODE_EXTRA_CA_CERTS    ${type}    ${v}\r\n\r\n`
  const found = {
    mac: await ca.given({ env: { BRIDGE_NET_CA_CERTS: '/corp/ca.pem' }, platform: 'darwin' }),
    macNone: await ca.given({ env: { PATH: '/usr/bin' }, platform: 'darwin' }),
    linux: await ca.given({ env: {}, platform: 'linux', started: () => 'PATH=/usr/bin\0NODE_OPTIONS=--require x\0NODE_EXTRA_CA_CERTS=/corp/my ca.pem\0LANG=C\0' }),
    linuxNone: await ca.given({ env: {}, platform: 'linux', started: () => 'PATH=/usr/bin\0XNODE_EXTRA_CA_CERTS=/x\0' }),
    linuxUnread: await ca.given({ env: {}, platform: 'linux', started: () => { throw new Error('EACCES') } }),
    win: await ca.given({ env: { USERPROFILE: 'C:\\Users\\me' }, platform: 'win32', reg: reg(row('REG_EXPAND_SZ', '%UserProfile%\\corp ca.pem'), row('REG_SZ', 'C:\\all.pem')) }),
    winAll: await ca.given({ env: {}, platform: 'win32', reg: reg('', row('REG_SZ', 'C:\\all.pem')) }),
    winNone: await ca.given({ env: {}, platform: 'win32', reg: reg('') }),
  }
  ok(found.mac === '/corp/ca.pem' && found.linux === '/corp/my ca.pem' && found.win === 'C:\\Users\\me\\corp ca.pem' && found.winAll === 'C:\\all.pem' && [found.macNone, found.linuxNone, found.linuxUnread, found.winNone].every((x) => x === null),
    'your network\'s certificates are found where Electron leaves the setting: by the main executable\'s name for it on a Mac, in what the app was started with on Linux, in your environment variables (then the computer\'s) on Windows', found)
  fs.writeFileSync(at('ca-text.txt'), 'not a certificate')
  const use = { file: ca.usable(at('ca-text.txt')), none: ca.usable(null), relative: ca.usable('ca.pem'), missing: ca.usable(at('no.pem')), folder: ca.usable(t), lines: ca.usable(`${at('ca-text.txt')}\nNODE_OPTIONS=x`) }
  ok(use.file.file === at('ca-text.txt') && !Object.keys(use.none).length && [use.relative, use.missing, use.folder, use.lines].every((x) => !x.file && x.why), 'only a full path to a file that\'s there is handed on; anything else isn\'t, and it\'s said why', use)
  const env = flags.serverEnv({ PATH: '/usr/bin', NODE_EXTRA_CA_CERTS: '/x.pem', BRIDGE_NET_CA_CERTS: '/x.pem', NODE_OPTIONS: '--require /x.js', NODE_TLS_REJECT_UNAUTHORIZED: '0', NODE_USE_ENV_PROXY: '1', NODE_PATH: '/x', NODE_REPL_EXTERNAL_MODULE: '/x.js', NODE_V8_COVERAGE: '/x', NODE_USE_SYSTEM_CA: '1', OPENSSL_CONF: '/x', OPENSSL_MODULES: '/x', SSLKEYLOGFILE: '/x' }, { platform: 'darwin' })
  const refusedToo = startgate.envGiven({ BRIDGE_NET_CA_CERTS: '/x.pem', NODE_EXTRA_CA_CERTS: '/x.pem', NODE_USE_ENV_PROXY: '1', BRIDGE_ROOT: '/x' }, 'darwin')
  const mainNow = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
  ok(!Object.keys(env).some((k) => /^(NODE_|OPENSSL|SSLKEY|BRIDGE_)/.test(k)) && refusedToo.join() === 'BRIDGE_ROOT,NODE_USE_ENV_PROXY' && /if \(certs\.file\) env\[caCerts\.NAME\] = process\.env\[caCerts\.NAME\] = certs\.file\n/.test(mainNow) && /const certs = caCerts\.usable\(set\)\n/.test(mainNow),
    'nothing that runs another program\'s code or turns a certificate check off comes with it (NODE_OPTIONS, NODE_TLS_REJECT_UNAUTHORIZED, NODE_PATH and the like): the server gets that one setting, once it\'s looked at, and the app still doesn\'t start with what it refuses', { env: Object.keys(env), refusedToo })

  // ...and the server: a site with a certificate of a made-up company's.
  const made = (() => {
    const o = (...a) => { const r = spawnSync('openssl', a, { cwd: t, encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.error?.message || r.stderr.slice(-300)) }
    try {
      for (const who of ['corp', 'other']) {
        fs.writeFileSync(at(`${who}.cnf`), `[req]\ndistinguished_name=dn\nprompt=no\nx509_extensions=v3\n[dn]\nCN=Made-up ${who} authority\n[v3]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\n`)
        o('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-keyout', `${who}.key`, '-out', `${who}.pem`, '-config', `${who}.cnf`)
        fs.writeFileSync(at(`${who}.ext`), 'subjectAltName=DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\n')
        fs.writeFileSync(at('site.cnf'), '[req]\ndistinguished_name=dn\nprompt=no\n[dn]\nCN=localhost\n')
        o('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${who}-site.key`, '-out', `${who}-site.csr`, '-config', 'site.cnf')
        o('x509', '-req', '-in', `${who}-site.csr`, '-CA', `${who}.pem`, '-CAkey', `${who}.key`, '-CAcreateserial', '-days', '30', '-extfile', `${who}.ext`, '-out', `${who}-site.pem`)
      }
      return null
    } catch (e) { return e.message }
  })()
  if (made) skip('the server trusting your network\'s certificates', `openssl couldn't make one here (${made})`)
  else {
    const sites = await Promise.all(['corp', 'other'].map((who) => new Promise((r) => { const s = https.createServer({ key: fs.readFileSync(at(`${who}-site.key`)), cert: fs.readFileSync(at(`${who}-site.pem`)) }, (q, x) => x.end('hello')); s.on('tlsClientError', () => {}); s.listen(0, '127.0.0.1', () => r(s)) })))
    const urls = sites.map((s) => `https://localhost:${s.address().port}/`)
    fs.writeFileSync(at('ask.mjs'), `import https from 'node:https'
import { fromShell, state } from ${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'netcerts.js')).href)}
if (process.env.TEST_SHELL) fromShell(process.env.TEST_SHELL)
const viaFetch = (u) => fetch(u).then((r) => r.text(), (e) => e.cause?.code || e.message)
const viaHttps = (u) => new Promise((ok) => https.get(u, (r) => { let s = ''; r.on('data', (d) => { s += d }); r.on('end', () => ok(s)) }).on('error', (e) => ok(e.code)))
const [corp, other] = ${JSON.stringify(urls)}
process.stdout.write('\\n' + JSON.stringify({ fetch: await viaFetch(corp), https: await viaHttps(corp), other: await viaFetch(other), forAgents: process.env.NODE_EXTRA_CA_CERTS || null, left: process.env.BRIDGE_NET_CA_CERTS || null, state: state() }))
`)
    const ask = (bin, extra) => new Promise((resolve) => {
      const c = spawn(bin, [at('ask.mjs')], { env: { PATH: process.env.PATH, HOME: t, SystemRoot: process.env.SystemRoot || '', ...extra }, stdio: ['ignore', 'pipe', 'pipe'] })
      let out = ''
      c.stdout.on('data', (d) => { out += d })
      c.stderr.on('data', (d) => { out += d })
      c.on('error', (e) => resolve({ error: e.message }))
      c.on('close', () => { const l = out.trim().split('\n'); try { resolve({ ...JSON.parse(l.pop()), said: l.join('\n') }) } catch { resolve({ error: out.slice(-400) }) } })
    })
    const no = /UNABLE_TO|SELF_SIGNED|unable to/
    const corp = at('corp.pem')
    // (What it starts gets a copy of what was checked, that only you can read.)
    const copied = (f) => { try { return fs.readFileSync(f, 'utf8').trim() === fs.readFileSync(corp, 'utf8').trim() && (IS_WIN || (fs.statSync(f).mode & 0o777) === 0o600) } catch { return false } }
    const trusts = (r) => r.fetch === 'hello' && r.https === 'hello' && no.test(r.other) && r.forAgents === at('.bridge-ai/cache/network-certificates.pem') && copied(r.forAgents) && !r.left && r.state?.file === corp && r.state.why === null && /Trusting 1 more certificate, your network's own/.test(r.said)
    const plain = await ask(process.execPath, {})
    const given = await ask(process.execPath, { BRIDGE_NET_CA_CERTS: corp })
    const shell = await ask(process.execPath, { TEST_SHELL: corp })
    ok(no.test(plain.fetch) && no.test(plain.https) && !plain.said && trusts(given) && trusts(shell), 'the server reaches a site your network\'s own authority signed, by fetch and https, told as the app starts it or by your login shell; another authority\'s still isn\'t trusted; what it starts gets a copy of what was checked, and Settings is told the file', { plain, given, shell })
    // One that can't be used: said why, nothing trusted, and the server goes on.
    fs.writeFileSync(at('cut.pem'), fs.readFileSync(corp, 'utf8').slice(0, 300))
    fs.copyFileSync(corp, at('anyone.pem'))
    if (process.platform !== 'win32') fs.chmodSync(at('anyone.pem'), 0o666)
    const bad = {}
    for (const [k, f] of [['text', at('ca-text.txt')], ['missing', at('no.pem')], ['folder', t], ['cut', at('cut.pem')], ...(process.platform === 'win32' ? [] : [['anyone', at('anyone.pem')]])]) bad[k] = await ask(process.execPath, { BRIDGE_NET_CA_CERTS: f })
    // Anyone else who can change it could have sites of their own trusted: the file, a link to it, or a
    // folder on the way to either.
    if (IS_WIN) skip('certificates someone else could change', 'Windows\' rules aren\'t looked at, and SECURITY.md says so')
    else if (base === os.tmpdir() && !mineAlone(base)) skip('certificates someone else could change', 'every folder to try it in here is one others can write to')
    else {
      const put = (dir, mode, link) => { fs.mkdirSync(at(dir)); if (link) fs.symlinkSync(link, at(`${dir}/corp.pem`)); else fs.copyFileSync(corp, at(`${dir}/corp.pem`)); fs.chmodSync(at(dir), mode); return at(`${dir}/corp.pem`) }
      const inGroup = at('group.pem')
      fs.copyFileSync(corp, inGroup)
      fs.chmodSync(inGroup, 0o664)
      fs.mkdirSync(at('deep'))
      const cases = {
        folder: [put('open', 0o777), 'above'], sticky: [put('sticky', 0o1777), 'above'], link: [put('links', 0o777, corp), 'above'],
        above: [(() => { fs.mkdirSync(at('deep/in')); fs.copyFileSync(corp, at('deep/in/corp.pem')); fs.chmodSync(at('deep'), 0o777); return at('deep/in/corp.pem') })(), 'above'],
        linked: [(() => { fs.symlinkSync(at('open/corp.pem'), at('to-open.pem')); return at('to-open.pem') })(), 'above'],
        ...(IS_MAC ? {
          group: [inGroup, 'others'],
          rule: [(() => { fs.copyFileSync(corp, at('rule.pem')); spawnSync('/bin/chmod', ['+a', 'everyone allow write', at('rule.pem')]); return at('rule.pem') })(), 'others'],
          folderRule: [(() => { const f = put('ruled', 0o755); spawnSync('/bin/chmod', ['+a', 'group:staff allow add_file,delete_child', at('ruled')]); return f })(), 'above'],
        } : {}),
      }
      const who = {}
      for (const [k, [f, why]] of Object.entries(cases)) { const r = await ask(process.execPath, { BRIDGE_NET_CA_CERTS: f }); who[k] = no.test(r.fetch) && !r.forAgents && r.state?.why === why && r.state.file === f ? 'refused' : r }
      fs.symlinkSync(corp, at('mine.pem'))
      const fine = await ask(process.execPath, { BRIDGE_NET_CA_CERTS: at('mine.pem') })
      const ruled = IS_MAC ? (() => { fs.copyFileSync(corp, at('deny.pem')); spawnSync('/bin/chmod', ['+a', 'everyone deny delete', at('deny.pem')]); return at('deny.pem') })() : corp
      const deny = await ask(process.execPath, { BRIDGE_NET_CA_CERTS: ruled })
      if (IS_MAC) spawnSync('/bin/chmod', ['-N', at('deny.pem')]) // (or it couldn't be cleared away)
      ok(Object.values(who).every((x) => x === 'refused') && fine.fetch === 'hello' && deny.fetch === 'hello', 'certificates someone else here could change are refused: the file, a link, or any folder on the way to it, by its group and a Mac\'s own access rules too; your own link, and a rule that only denies, are fine', { who, fine: fine.fetch, deny: deny.fetch })
    }
    // Not handed on by the app (not a file, say): Settings is told, on the pipe of the app's keys.
    const said = await ask(process.execPath, { BRIDGE_FIX_DRYRUN: '1', BRIDGE_TEST_WINDOW_FILE: (() => { fs.writeFileSync(at('pipe.json'), JSON.stringify({ window: null, certs: { file: '/no/such\nfile.pem', why: 'missing' } })); return at('pipe.json') })() })
    ok(said.state?.file === '/no/such file.pem' && said.state.why === 'missing' && !said.forAgents, 'a file the app couldn\'t hand on: Settings is told which and why', said.state)
    ok(Object.values(bad).every((r) => no.test(r.fetch) && !!r.state?.why && !r.forAgents && /NODE_EXTRA_CA_CERTS \(as Bridge AI was started\) isn't used: .+: (it|there|other)/.test(r.said)), 'a file with no certificate in it, a missing one, a folder, one cut short, or one anyone here can change: not used, and the log says why', bad)
    // The app's own Node, where Electron takes the setting away.
    const electron = electronBin()
    if (!electron) skip('...on the app\'s own Node', 'Electron isn\'t installed (npm install in desktop/)')
    else {
      const e = await ask(electron, { ELECTRON_RUN_AS_NODE: '1', BRIDGE_NET_CA_CERTS: corp })
      ok(trusts(e), '...on the app\'s own Node (Electron\'s) too', e)
    }
    // What your login shell sets, asked for with your PATH (server/agents.js loginPath), whatever else its
    // profile prints.
    if (process.platform === 'win32') skip('your login shell\'s certificates', 'Windows has none: its environment variables are read')
    else {
      fs.writeFileSync(at('sh'), `#!/bin/sh\necho "Welcome back"\nexport PATH=/made/up/bin:/usr/bin:/bin\n[ -n "$SETS" ] && export NODE_EXTRA_CA_CERTS="$SETS"\necho /etc/hosts\neval "$2"\n`, { mode: 0o755 })
      fs.writeFileSync(at('shell.mjs'), `import { loginPath } from ${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'agents.js')).href)}\nconst p = await loginPath()\nprocess.stdout.write('\\n' + JSON.stringify({ path: p.split(':').includes('/made/up/bin') && !p.includes('NODE_EXTRA'), certs: process.env.NODE_EXTRA_CA_CERTS || null, fetch: await fetch(${JSON.stringify(urls[0])}).then((r) => r.text(), (e) => e.cause?.code || e.message) }))\nprocess.exit(0)\n`)
      const asked = (extra) => new Promise((resolve) => { const c = spawn(process.execPath, [at('shell.mjs')], { env: { PATH: '/usr/bin:/bin', HOME: t, BRIDGE_HOME: at('home'), SHELL: at('sh'), ...extra }, stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; c.stdout.on('data', (d) => { out += d }); c.stderr.on('data', (d) => { out += d }); c.on('close', () => { try { resolve(JSON.parse(out.trim().split('\n').pop())) } catch { resolve({ error: out.slice(-400) }) } }) })
      const set = await asked({ SETS: corp })
      const unset = await asked({})
      ok(set.path && set.certs === at('home/cache/network-certificates.pem') && set.fetch === 'hello' && unset.path && !unset.certs && no.test(unset.fetch), 'opened from the Dock, the certificates your login shell sets are used, asked for with your PATH; one that sets none changes nothing', { set, unset })
    }
    for (const s of sites) s.close()
  }
  fs.rmSync(t, { recursive: true, force: true })
}

// ---------- The Mac app's main executable ----------
// Whatever runs as the app's main executable has what you allowed Bridge AI, and any program can start
// it, with any arguments and environment: Bridge AI's own (native/bridgelauncher.c) only opens the app.
// Built here by the packaging's own step (desktop/launcher.js) into a stand-in app whose "Electron
// Framework" says how it was started, for both chips; then into a copy of the real Electron. On GitHub
// that's the app's own version of Electron, and neither part can be left out: that fails.
const onGitHub = !!process.env.GITHUB_ACTIONS
const without = (what, why) => (onGitHub ? ok(false, `${what}: always checked on GitHub's Macs`, why) : skip(what, why))
if (process.platform !== 'darwin') skip('the Mac app\'s main executable', 'a Mac\'s only')
else if (spawnSync('xcrun', ['--sdk', 'macosx', '--find', 'clang']).status !== 0) without('the Mac app\'s main executable', 'Xcode\'s command line tools aren\'t installed')
else {
  const launcher = require(path.join(ROOT, 'desktop', 'launcher.js'))
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'package.json'), 'utf8'))
  const t = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-launcher-')))
  const must = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); if (r.status !== 0) throw new Error(`${cmd}: ${r.stderr}`); return r.stdout }
  const plist = (id) => `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${id}</string><key>CFBundleExecutable</key><string>Fake</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>`
  try {
    // Electron's own main() as it is in 44 and 45, and a framework that says who called it.
    fs.writeFileSync(path.join(t, 'fw.c'), `#include <stdio.h>
#include <unistd.h>
extern char **environ;
__attribute__((visibility("default"))) int fuses(void) __asm("__ZN8electron5fuses18IsRunAsNodeEnabledEv");
int fuses(void) { return 1; }
static int say(const char *how, int c, char **v) { printf("%s", how); for (int i = 1; i < c; i++) printf("|%s", v[i]); for (char **e = environ; *e; e++) printf("\\n%s", *e); return 0; }
int ElectronMain(int c, char **v) { return say("app", c, v); }
int ElectronInitializeICUandStartNode(int c, char **v) { return say("node", c, v); }
`)
    fs.writeFileSync(path.join(t, 'main.c'), `#include <stdlib.h>
extern int fuses(void) __asm("__ZN8electron5fuses18IsRunAsNodeEnabledEv");
extern int ElectronMain(int, char **), ElectronInitializeICUandStartNode(int, char **);
int main(int c, char **v) { const char *e = getenv("ELECTRON_RUN_AS_NODE"); if (fuses() && e && *e) return ElectronInitializeICUandStartNode(c, v); return ElectronMain(c, v); }
`)
    const fake = (arch) => {
      const cpu = arch === 'x64' ? 'x86_64' : 'arm64'
      const app = path.join(t, `${arch}`, 'Fake.app')
      const fw = path.join(app, 'Contents', 'Frameworks', 'Electron Framework.framework')
      fs.mkdirSync(fw, { recursive: true })
      fs.mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true })
      fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), plist('dev.bridge-ai.test'))
      must('xcrun', ['clang', '-target', `${cpu}-apple-macos13.0`, '-dynamiclib', '-install_name', '@rpath/Electron Framework.framework/Electron Framework', '-o', path.join(fw, 'Electron Framework'), path.join(t, 'fw.c')])
      must('xcrun', ['clang', '-target', `${cpu}-apple-macos13.0`, '-F', path.dirname(fw), '-framework', 'Electron Framework', '-Wl,-rpath,@executable_path/../Frameworks', '-o', path.join(app, 'Contents', 'MacOS', 'Fake'), path.join(t, 'main.c')])
      return app
    }
    const apps = { arm64: fake('arm64'), x64: fake('x64') }
    const mine = apps[process.arch === 'x64' ? 'x64' : 'arm64']
    const exe = path.join(mine, 'Contents', 'MacOS', 'Fake')
    const run = (args, env = {}, file = exe) => { const r = spawnSync(file, args, { encoding: 'utf8', cwd: t, env: { PATH: '/usr/bin:/bin', ...env }, timeout: 20000 }); const [how, ...lines] = r.stdout.split('\n'); return { code: r.status, how, env: lines.filter((l) => /^(NODE_|ELECTRON_|SSL)/.test(l)).sort().join(), certs: lines.find((l) => l.startsWith('BRIDGE_NET_CA_CERTS='))?.slice(20) || null, err: r.stderr.trim() } }
    const was = run(['x.js'], { ELECTRON_RUN_AS_NODE: '1' })
    const notOurs = (app) => launcher.wrongs(app).find((w) => /main executable isn't Bridge AI's own/.test(w)) || null
    const cant = !!notOurs(mine)
    const v = (f) => /cmd LC_BUILD_VERSION[\s\S]*?minos (\S+)[\s\S]*?sdk (\S+)/.exec(must('otool', ['-l', f])).slice(1).join()
    const before = v(exe)
    // An Electron whose main executable does more than the one it stands in for (as a new version's may):
    // said, not replaced. (Its framework is asked for the same.)
    const known = Object.fromEntries(Object.entries(apps).map(([arch, app]) => [arch, launcher.taken(path.join(app, 'Contents', 'MacOS', 'Fake'))]))
    const put = (app, arch) => { try { launcher.put(app, arch, { electrons: known[arch] }); return null } catch (e) { return e.message } }
    const newer = path.join(t, 'newer', 'Fake.app')
    must('mkdir', [path.dirname(newer)])
    must('cp', ['-cR', apps.arm64, newer])
    const compile = (app, file) => must('xcrun', ['clang', '-target', 'arm64-apple-macos13.0', '-F', path.join(app, 'Contents', 'Frameworks'), '-framework', 'Electron Framework', '-Wl,-rpath,@executable_path/../Frameworks', '-o', path.join(app, 'Contents', 'MacOS', 'Fake'), file])
    fs.writeFileSync(path.join(t, 'newer.c'), fs.readFileSync(path.join(t, 'main.c'), 'utf8').replace('int main(int c, char **v) {', '#include <sys/resource.h>\nint main(int c, char **v) { struct rlimit r = {8192, 8192}; setrlimit(RLIMIT_NOFILE, &r); setenv("NEW", "1", 1);'))
    compile(newer, path.join(t, 'newer.c'))
    const more = put(newer, 'arm64')
    ok(/isn't the one native\/bridgelauncher\.c stands in for/.test(more || '') && /_setenv/.test(more) && /_setrlimit/.test(more), 'an Electron whose main executable does more than the one it stands in for stops the build, which names what\'s new', more)
    const built = [put(apps.x64, 'x64'), put(apps.arm64, 'arm64')]
    const chips = Object.entries(apps).map(([, app]) => must('lipo', ['-archs', path.join(app, 'Contents', 'MacOS', 'Fake')]).trim()).join()
    ok(was.how === 'node|x.js' && cant && !built.some(Boolean) && chips === 'arm64,x86_64' && v(exe) === before && !Object.values(apps).some(notOurs), 'the packaging puts Bridge AI\'s own main executable in place of Electron\'s, for both chips, saying the same macOS and SDK', { was, cant, built, chips, before, now: v(exe) })
    const script = run(['x.js'], { ELECTRON_RUN_AS_NODE: '1' })
    const code = run(['-e', '1'], { ELECTRON_RUN_AS_NODE: '1' })
    ok(script.code === 1 && !script.how && /doesn't run as Node\.js/.test(script.err) && code.code === 1 && !code.how, 'asked to run a script or a line of code as Node.js, it runs nothing, and says so', { script, code })
    const leaked = [run([], { ELECTRON_RUN_AS_NODE: '1' }), run(['-psn_0_1'], { ELECTRON_RUN_AS_NODE: '1' }), run([], { ELECTRON_RUN_AS_NODE: '' })]
    ok(leaked.every((r) => r.code === 0 && /^app/.test(r.how) && !r.env), 'with that setting and nothing to run (another Electron app\'s, passed on by macOS\'s open), the app opens, without it', leaked)
    const types = ['--type=relauncher', '-type=utility', '--type', ' --type=renderer', '\t--type=utility', '\n--type=utility', '\v--type=utility', '\f--type=utility', '\r--type=utility', '\v\f --type'].map((a) => run(['x', a, '---', '/usr/bin/true']))
    const other = run(['--typeface', '--proxy-server=x'])
    ok(types.every((r) => r.code === 1 && !r.how && /--type/.test(r.err)) && other.how === 'app|--typeface|--proxy-server=x', 'one of Electron\'s own process types is refused, with whitespace of any kind before it too; any other switch goes on to startgate.js, which refuses it and says why', { types, other })
    const env = run([], { NODE_COMPILE_CACHE: '/x', NODE_PATH: '/x', NODE_OPTIONS: '-r /x', ELECTRON_NO_ASAR: '1', NODE_EXTRA_CA_CERTS: '/ca', NODE_USE_ENV_PROXY: '1', ELECTRON_ENABLE_LOGGING: '1', ELECTRON_LOG_FILE: '/l', NODELIKE: '1', SSLKEYLOGFILE: '/k', SSL_CERT_FILE: '/c' })
    const certsOnly = run([], { NODE_EXTRA_CA_CERTS: '/ca' }) // (with nothing dropped, it isn't started again)
    const near = [run([], { NODE_EXTRA_CA_CERTSX: '/x' }), run([], { NODE_EXTRA_CA_CERTS: '' }), run([], { NODE_OPTIONS: '-r /x', NODE_EXTRA_CA_CERTS: `/${'a'.repeat(200000)}` })]
    ok(env.how === 'app' && env.env === 'ELECTRON_ENABLE_LOGGING=1,ELECTRON_LOG_FILE=/l,NODE_USE_ENV_PROXY=1,SSL_CERT_FILE=/c' && env.certs === '/ca' && certsOnly.certs === '/ca' && !certsOnly.env && certsOnly.code === 0 && !near[0].certs && !near[1].certs && near[2].certs?.length === 200001, 'every NODE_ and ELECTRON_ setting is dropped but the three startgate.js refuses by name, and so is SSLKEYLOGFILE; your network\'s certificates go on, by the name the app hands its server (Electron would take the usual one away)', { env, certsOnly, near: near.map((r) => String(r.certs).slice(0, 20)) })
    // The packaged app, checked: signed as its Info.plist says it is, and a main executable that would
    // find what isn't linked by its name as it runs isn't Bridge AI's own.
    const signedAs = (id) => { must('codesign', ['--force', '--sign', '-', '--identifier', id, mine]); return launcher.wrongs(mine).filter((w) => /^the app is signed as/.test(w)).join() }
    const ids = [signedAs('dev.bridge-ai.test'), signedAs('dev.example.other')]
    fs.writeFileSync(path.join(t, 'byname.c'), '#include <dlfcn.h>\nextern int ElectronMain(int, char **);\nint main(int c, char **v) { return dlsym(RTLD_DEFAULT, v[0]) ? 0 : ElectronMain(c, v); }\n')
    compile(newer, path.join(t, 'byname.c'))
    const byName = notOurs(newer)
    ok(ids[0] === '' && ids[1] === 'the app is signed as dev.example.other, not dev.bridge-ai.test' && /_dlsym/.test(byName || ''), 'the build\'s check names an app signed under another identifier than its own, and a main executable that looks things up by name', { ids, byName })
    // The build: put there before the fuses and the signing, checked after it; the fuses asked for are
    // the ones checked.
    const pack = fs.readFileSync(path.join(ROOT, 'desktop', 'after-pack.js'), 'utf8')
    const signed = fs.readFileSync(path.join(ROOT, 'desktop', 'notarize-app.js'), 'utf8')
    const fuses = Object.fromEntries(Object.entries(launcher.FUSES).map(([k, [, on]]) => [k, on]))
    ok(/launcher\.put\(path\.join\(ctx\.appOutDir, `\$\{name\}\.app`\), arch\)/.test(pack) && pkg.build.afterPack === './after-pack.js' && pkg.build.afterSign === './notarize-app.js' && signed.indexOf('launcher.check(app)') > 0 && signed.indexOf('launcher.check(app)') < signed.indexOf('const signed =') && JSON.stringify(Object.entries(fuses).sort()) === JSON.stringify(Object.entries(pkg.build.electronFuses).sort()) && !pkg.build.files.includes('launcher.js'), 'every build puts it in as the app is packed and checks it, the fuses and the signature once it\'s signed, before it\'s notarized', { fuses, asked: pkg.build.electronFuses })

    // ...and the real Electron, a copy of it, before and after: put() stops at one whose main
    // executable isn't the one it knows.
    const real = electronBin()
    if (!real) without('Bridge AI\'s main executable with the real Electron', 'Electron isn\'t installed (npm install in desktop/)')
    else {
      const theirs = path.resolve(real, '..', '..', '..')
      const version = must('plutil', ['-extract', 'CFBundleVersion', 'raw', '-o', '-', path.join(theirs, 'Contents', 'Info.plist')]).trim()
      const apps = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'package-lock.json'), 'utf8')).packages['node_modules/electron'].version
      ok(version === apps || !onGitHub, `the real Electron here is ${version}${version === apps ? ', the app\'s own' : `; the app's own is ${apps}`}`, version)
      const app = path.join(t, 'Real.app')
      must('cp', ['-cR', theirs, app])
      const res = path.join(app, 'Contents', 'Resources')
      fs.mkdirSync(path.join(res, 'app'))
      fs.rmSync(path.join(res, 'default_app.asar'), { force: true })
      const said = path.join(t, 'said.txt')
      const cache = path.join(t, 'cache')
      const script = path.join(t, 'script.js')
      const note = (what) => `require('node:fs').appendFileSync(${JSON.stringify(said)}, ${JSON.stringify(`${what} `)})`
      fs.writeFileSync(script, note('script'))
      fs.writeFileSync(path.join(res, 'app', 'package.json'), '{"name":"t","version":"1.0.0","main":"main.js"}')
      fs.writeFileSync(path.join(res, 'app', 'main.js'), `${note('app')}; if (process.env.NODE_COMPILE_CACHE) require('node:module').flushCompileCache(); require('electron').app.exit(0); process.exit(0)`)
      const bin = path.join(app, 'Contents', 'MacOS', 'Electron')
      const helper = path.join(app, 'Contents', 'Frameworks', 'Electron Helper.app', 'Contents', 'MacOS', 'Electron Helper')
      const go = async (args, env = {}, file = bin) => {
        for (const f of [said, cache]) fs.rmSync(f, { recursive: true, force: true })
        const r = spawnSync(file, args, { encoding: 'utf8', cwd: t, env: { PATH: '/usr/bin:/bin', HOME: t, CFFIXED_USER_HOME: t, TMPDIR: os.tmpdir(), ...env }, timeout: 30000 })
        if (args[0]?.startsWith('--type')) await until(async () => fs.existsSync(said), 3000, 100)
        return `${r.status} ${fs.existsSync(said) ? fs.readFileSync(said, 'utf8').trim() : ''}${fs.existsSync(cache) ? ' cache' : ''}`.trim()
      }
      const all = async () => ({
        plain: await go([]), script: await go([script], { ELECTRON_RUN_AS_NODE: '1' }), type: await go(['--type=relauncher', '---', '/bin/sh', '-c', `printf type > '${said}'`]),
        cache: await go([], { NODE_COMPILE_CACHE: cache }), helper: await go([script], { ELECTRON_RUN_AS_NODE: '1' }, helper),
      })
      const electrons = await all()
      launcher.put(app, process.arch)
      const ours = await all()
      ok(JSON.stringify(electrons) === JSON.stringify({ plain: '0 app', script: '0 script', type: '0 type', cache: '0 app cache', helper: '0 script' }), 'with Electron\'s own main executable each of these does what it\'s asked, so the next check can tell', electrons)
      ok(JSON.stringify(ours) === JSON.stringify({ plain: '0 app', script: '1', type: '1', cache: '0 app', helper: '0 script' }), 'with Bridge AI\'s only the app opens, whatever it\'s started with, and its Helper still runs the server\'s Node.js', ours)
    }
  } catch (e) { ok(false, `the main executable's checks crashed: ${e.stack}`) } finally { fs.rmSync(t, { recursive: true, force: true }) }
}

// ---------- In Electron ----------
const electron = electronBin()
if (!electron || (process.platform === 'linux' && !process.env.DISPLAY)) skip('the gate in Electron', !electron ? 'Electron isn\'t installed (npm install in desktop/)' : 'no screen')
else {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-app-gate-'))
  let el = null
  try {
    const { _electron } = await import('playwright-core')
    const env = { ...process.env, GATE_DATA: data }
    delete env.ELECTRON_RUN_AS_NODE
    el = await _electron.launch({ executablePath: electron, args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []), path.join(TEST, 'stand-ins', 'gate-windows.cjs')], env, timeout: 60000 })
    await until(() => el.evaluate(() => !!globalThis.ready), 20000, 200)
    const ports = await el.evaluate(() => globalThis.ports)
    const A = `http://127.0.0.1:${ports.app}`
    const run = (fn, arg) => el.evaluate(fn, arg)
    const seen = () => run(() => globalThis.seen.slice())
    const clear = () => run(() => { globalThis.seen.length = 0; globalThis.blocked.length = 0 })
    const load = (url) => run(async (_e, u) => { await globalThis.win.loadURL(u).catch(() => {}); return globalThis.win.webContents.getURL() }, url)
    const title = () => run(() => globalThis.win.webContents.executeJavaScript('document.title').catch(() => ''))
    // From the page in the window: its API, and a terminal's WebSocket, each at an address.
    const tries = (api, ws) => run((_e, [a, w]) => globalThis.win.webContents.executeJavaScript(`new Promise((res) => {
      const out = {}
      fetch(${JSON.stringify(a)}).then((r) => { out.api = r.status }, () => { out.api = 'refused' })
      const s = new WebSocket(${JSON.stringify(w)})
      s.onopen = () => { out.ws = 'open'; s.close() }
      s.onerror = () => { out.ws = 'refused' }
      setTimeout(() => res(out), 1500)
    })`), [api, ws])

    // Not proven (another program's answer): the page held back, and from a page elsewhere, the API
    // and a terminal's WebSocket refused; the server hears nothing.
    await clear()
    await load(`${A}/`)
    await sleep(300)
    const heldBlocked = await run(() => globalThis.blocked.slice())
    await load('data:text/html,<title>elsewhere</title>')
    const before = await tries(`${A}/api/config`, `ws://127.0.0.1:${ports.app}/api/agents/w1%3Ap1/tty`)
    const heardBefore = (await seen()).filter((s) => s.startsWith('S '))
    ok(heldBlocked.includes(`${A}/`) && before.api === 'refused' && before.ws === 'refused' && !heardBefore.length, 'not proven: its page held back, and its API and a terminal\'s WebSocket refused; it hears nothing', { heldBlocked, before, heardBefore })

    // Proven: the page, its API and the WebSocket go.
    await run(() => { globalThis.proveAs = 'ok' })
    await clear()
    const at = await load(`${A}/`)
    const t1 = await title()
    const after = await tries(`${A}/api/config`, `ws://127.0.0.1:${ports.app}/api/agents/w1%3Ap1/tty`)
    ok(at === `${A}/` && t1 === 'APP' && after.api === 200 && after.ws === 'open' && (await seen()).some((s) => s.startsWith('S ws ')), 'proven: its page, its API and a terminal\'s WebSocket', { at, t1, after, heard: await seen() })

    // Its feed gone (main.js serverGone): a terminal reconnecting is refused until it proves itself again.
    await run(() => { globalThis.gate.set(false); globalThis.proveAs = 'wrong' })
    await clear()
    const again = await tries(`${A}/api/config`, `ws://127.0.0.1:${ports.app}/api/agents/w1%3Ap1/tty`)
    ok(again.api === 'refused' && again.ws === 'refused' && !(await seen()).some((s) => s.startsWith('S ws ')), 'its feed gone: a terminal reconnecting is refused, and so is its API, until it proves itself again', again)
    await run(() => { globalThis.proveAs = 'ok' })
    await load(`${A}/`)

    // A page asked for while it was proven, answered once another program has its port (Chromium sends a
    // request that went unanswered again by itself): never shown, and said as one held back is.
    await clear()
    await load(`${A}/taken`)
    await sleep(300)
    const taken = { title: await title(), blocked: await run(() => globalThis.blocked.slice()), heard: await seen() }
    ok(taken.title !== 'APP' && taken.blocked.includes(`${A}/taken`) && taken.heard.includes('S /taken'), 'an answer from another program that has taken the port since: its page isn\'t shown', taken)
    await run(() => { globalThis.proveAs = 'ok' })
    await load(`${A}/`)
    ok((await title()) === 'APP', 'and the server\'s own page is, once it proves itself again')

    // Another name for this computer at the same port, the server proven: refused, as a page, its API
    // or a WebSocket, and that program hears nothing.
    if (!ports.other) skip('another program at [::1]', 'this computer has no IPv6 loopback')
    else {
      await clear()
      const aliasTries = await tries(`http://[::1]:${ports.app}/api/config`, `ws://localhost:${ports.app}/api/agents/w1%3Ap1/tty`)
      const aliasAt = await load(`http://[::1]:${ports.app}/`)
      const aliasTitle = await title()
      const heard = (await seen()).filter((s) => s.startsWith('OTHER'))
      ok(aliasTries.api === 'refused' && aliasTries.ws === 'refused' && aliasTitle !== 'OTHER' && !heard.length, 'another program at [::1] (or localhost) at the app\'s port, the server proven: its page, its API and a WebSocket refused, and it hears nothing', { aliasTries, aliasAt, aliasTitle, heard })
      await load(`${A}/`)
    }

    // A page of the app's address that answers with a redirect (as a linked computer's page can): out
    // of the app (a project's app at another port, a site), refused and opened in its own app instead;
    // within it, followed.
    const P = `http://127.0.0.1:${ports.project}`
    const redirected = {}
    for (const [name, to] of [['project', `${P}/landed`], ['site', 'https://example.invalid/'], ['own', `${A}/?landed=1`]]) {
      await load(`${A}/`)
      await clear()
      await run(() => { globalThis.opened.length = 0 })
      const at = await load(`${A}/go?to=${encodeURIComponent(to)}`)
      redirected[name] = { at, opened: await run(() => globalThis.opened.slice()), heard: (await seen()).filter((s) => s.startsWith('P ')) }
    }
    ok(redirected.project.at === `${A}/` && redirected.project.opened[0] === `${P}/landed` && !redirected.project.heard.length && redirected.site.at === `${A}/` && redirected.site.opened[0] === 'https://example.invalid/' && redirected.own.at === `${A}/?landed=1` && !redirected.own.opened.length, 'a redirect out of the app (a project\'s app, a site): refused, and opened in its own app instead; one within it followed', redirected)

    // A frame in the app's page (a project's app, as Preview shows it, sandboxed or not) sending the
    // page elsewhere when clicked: to another program's address, or even the app's own: refused.
    const frameTries = {}
    for (const [name, to] of [['other', `http://[::1]:${ports.app}/evil`], ['own', `${A}/?from-frame=1`], ['site', 'http://localhost:5173/']]) {
      await load(`${A}/?frame=${encodeURIComponent(`${P}/frame?to=${encodeURIComponent(to)}`)}`)
      await until(() => run(() => globalThis.win.webContents.mainFrame.frames.length > 0), 5000, 100)
      await sleep(300)
      await clear()
      await run(() => {
        globalThis.win.webContents.sendInputEvent({ type: 'mouseDown', x: 100, y: 100, button: 'left', clickCount: 1 })
        globalThis.win.webContents.sendInputEvent({ type: 'mouseUp', x: 100, y: 100, button: 'left', clickCount: 1 })
      })
      await sleep(1200)
      frameTries[name] = { at: await run(() => globalThis.win.webContents.getURL()), heard: await seen() }
    }
    const stayed = Object.values(frameTries).every((f) => f.at.startsWith(`${A}/?frame=`) && !f.heard.some((s) => s.startsWith('OTHER') || s.includes('from-frame')))
    // ...while the page itself still goes where it goes.
    await run(() => globalThis.win.webContents.executeJavaScript(`location.href = '/?moved=1'`).catch(() => {}))
    await sleep(800)
    const moved = await run(() => globalThis.win.webContents.getURL())
    ok(stayed && moved === `${A}/?moved=1`, 'a frame in the app\'s page can\'t send it anywhere, not to another program at [::1], the app\'s own address or a site; the page itself still can', { frameTries, moved })
  } catch (e) {
    ok(false, `crashed: ${e.message}`)
    console.log(e.stack)
  } finally {
    await el?.close().catch(() => {})
    fs.rmSync(data, { recursive: true, force: true })
  }
}

process.exit(done().fail ? 1 : 0)
