// Post-Quantum Check's This Computer (server/tools/pqlocal.js), with no browser and never the network
// or this computer's own settings: each computer it plays has a home, a data folder, Applications,
// Homebrew and /Library folders of its own, and stand-ins for ssh, curl, defaults, plutil, sw_vers
// and nscurl (stand-ins/pq-local.cjs: what each said, and every run, in its bin folder); 127.0.0.1:22
// is a stand-in SSH server (stand-ins/pq-servers.mjs) or nothing.
//   Each check, each finding: SSH (post-quantum first; a host's own line classical; a KexAlgorithms
//   line of your own first; an OpenSSH without it; a config ssh can't read; no ssh; the block there
//   but beaten; a block ssh -G refuses; a config that's a link), Terminal's curl (macOS's, Homebrew's
//   first, installed but not first, too old an OpenSSL, someone else's), Git (none, HTTPS, over SSH
//   with SSH fixed or not), Remote Login (off, post-quantum, classical, not SSH), Apple's fallback
//   (macOS 15, not set, set by you, a profile, the whole Mac, both, set off), the browsers (each
//   version and setting that turns it off, others named, none). Only those programs, by their path,
//   with fixed arguments, an environment with nothing of Bridge AI's or yours (no SSH agent), and
//   nothing written by a check.
//   The SSH fix: checked with ssh -G (the file read with the system's after it) before it's saved, a
//   backup only you can read, the file's mode kept, written through a link, tested against GitHub
//   with no key, agent, password, proxy or known_hosts, your keys untouched; Undo byte for byte, or
//   only the block once you've changed the file; a new file and its folder taken away again. Never
//   saved: a block ssh -G refuses, a file changed since you looked. Put back by itself when GitHub
//   stops connecting with it; applied, said untested, when GitHub couldn't be reached before.
//   Apple's fix: the value kept first, cleared with defaults delete, tested through Apple's
//   networking, put back by itself, Undo writing it back as the kind it was; never where a profile
//   or the whole Mac sets it; left alone when it's been set again since.
//   Linux and Windows: SSH only, the rest hidden and why; the fix on Windows checked with the file alone.
//   Who may (a kit): a check from this computer's window (a phone: tools-pq-local-ui); a fix and its
//   Undo only from the window: a program with the key (what MCP, Terminal and Chief of Staff use), a
//   browser tab, a made-up relay header and a made-up person header each refused, nothing changed.
//   After an update (a kit, restarted): macOS's version changed and SSH classical first again, or
//   Apple's fallback set again over its fix: Needs You and Home say so, Put Away takes it off, a
//   check that finds it fixed takes it off too; no update, no check.
//   No connection but to 127.0.0.1, ever.
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import crypto from 'node:crypto'
import { checks, OUT, TEST, startKit, rawFetch, until, windowFetch } from '../lib/harness.mjs'
import { startPq } from '../stand-ins/pq-servers.mjs'

const { ok, done } = checks('tools-pq-local')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const DIR = path.join(OUT, `tools-pq-local-${process.pid}`)
fs.rmSync(DIR, { recursive: true, force: true })
fs.mkdirSync(DIR, { recursive: true })

// Every connection this process makes (the checks run in it): only 127.0.0.1 may be one.
const reached = []
const connect = net.connect
net.connect = net.createConnection = function (...a) { const o = typeof a[0] === 'object' ? a[0] : { port: a[0], host: a[1] }; reached.push(String(o.host || 'localhost')); return connect.apply(this, a) }
// What a program run must never be given (an SSH agent, Bridge AI's own).
process.env.SSH_AUTH_SOCK = path.join(DIR, 'agent.sock')
process.env.BRIDGE_TEST_SECRET_HERE = 'not for them'

// ---------- A computer of its own ----------
const SRC = fs.readFileSync(path.join(TEST, 'stand-ins', 'pq-local.cjs'))
const NAMES = ['ssh', 'curl', 'defaults', 'plutil', 'sw_vers', 'nscurl']
// macOS's own ssh_config as it comes: crypto.conf's list, classical first.
const CLASSICAL = 'Host *\n  SendEnv LANG LC_*\n  KexAlgorithms curve25519-sha256,ecdh-sha2-nistp256,mlkem768x25519-sha256,sntrup761x25519-sha512\n'
const PQ_FIRST = 'Host *\n  KexAlgorithms mlkem768x25519-sha256,curve25519-sha256,ecdh-sha2-nistp256\n'
const PQ3 = ['mlkem768x25519-sha256', 'sntrup761x25519-sha512', 'sntrup761x25519-sha512@openssh.com'] // private-ok: SSH key exchanges' names (OpenSSH's own), not an address
const plist = (v) => `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleShortVersionString</key>\n<string>${v}</string></dict></plist>\n`
let count = 0
function computer(o = {}) {
  const root = path.join(DIR, `c${++count}`)
  const c = { root, home: o.home || path.join(root, 'home'), data: path.join(root, 'data'), bin: path.join(root, 'bin'), apps: path.join(root, 'Applications'), managed: path.join(root, 'Managed Preferences'), library: path.join(root, 'Preferences'), brew: path.join(root, 'homebrew'), sys: path.join(root, 'ssh_config'), cfg: path.join(root, 'pq-local.json'), git: path.join(root, 'CommandLineTools', 'git') }
  for (const d of [c.home, c.data, c.bin, c.apps, c.managed, c.library]) fs.mkdirSync(d, { recursive: true })
  for (const n of NAMES) {
    fs.writeFileSync(path.join(c.bin, `${n}.cjs`), SRC)
    fs.writeFileSync(path.join(c.bin, n), `#!/bin/sh\nexec "${process.execPath}" "${path.join(c.bin, `${n}.cjs`)}" "$@"\n`, { mode: 0o755 })
  }
  fs.writeFileSync(c.sys, o.system ?? CLASSICAL)
  const STATE = path.join(c.bin, 'state.json')
  c.state = (patch) => { const now = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {}; if (patch) fs.writeFileSync(STATE, JSON.stringify({ ...now, ...patch })); return now }
  c.state({ ssh: { system: c.sys, version: 'OpenSSH_10.2p1', ...o.ssh }, github: { reach: true, ...o.github }, apple: { reach: true, ...o.apple }, macos: o.macos || '26.1', defaults: o.defaults || {}, ...(o.curl ? { curl: o.curl } : {}) })
  c.set = (patch = {}) => fs.writeFileSync(c.cfg, JSON.stringify({ bin: c.bin, os: 'darwin', darwin: 25, sshSystem: c.sys, path: [c.bin], brew: [c.brew], apps: [c.apps], managed: c.managed, library: c.library, git: [c.git], sshd: null, shell: '/bin/zsh', ms: { watch: 400, sshd: 1500 }, ...o.cfg, ...patch }))
  c.set()
  c.calls = () => { try { return fs.readFileSync(path.join(c.bin, 'calls.log'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
  c.sshDir = path.join(c.home, '.ssh')
  c.config = (text, mode = 0o600) => { fs.mkdirSync(c.sshDir, { recursive: true }); fs.writeFileSync(path.join(c.sshDir, 'config'), text, { mode }); fs.chmodSync(path.join(c.sshDir, 'config'), mode) }
  c.read = () => { try { return fs.readFileSync(path.join(c.sshDir, 'config'), 'utf8') } catch { return null } }
  c.app = (name, version) => { const a = path.join(c.apps, name, 'Contents'); fs.mkdirSync(a, { recursive: true }); fs.writeFileSync(path.join(a, 'Info.plist'), plist(version)); return path.join(c.apps, name) }
  c.brewWith = ({ curl = '8.17.0', ssl = '3.6.0' } = {}) => {
    fs.mkdirSync(path.join(c.brew, 'bin'), { recursive: true })
    fs.writeFileSync(path.join(c.brew, 'bin', 'brew'), '', { mode: 0o755 })
    fs.mkdirSync(path.join(c.brew, 'opt'), { recursive: true })
    if (curl) { const keg = path.join(c.brew, 'Cellar', 'curl', curl, 'bin'); fs.mkdirSync(keg, { recursive: true }); fs.writeFileSync(path.join(keg, 'curl'), '', { mode: 0o755 }); fs.symlinkSync(path.join('..', 'Cellar', 'curl', curl), path.join(c.brew, 'opt', 'curl')) }
    if (ssl) { fs.mkdirSync(path.join(c.brew, 'Cellar', 'openssl@3', ssl), { recursive: true }); fs.symlinkSync(path.join('..', 'Cellar', 'openssl@3', ssl), path.join(c.brew, 'opt', 'openssl@3')) }
    return path.join(c.brew, 'opt', 'curl', 'bin')
  }
  c.files = (dir) => { try { return fs.readdirSync(dir).sort() } catch { return null } }
  return c
}
const mode = (f) => fs.statSync(f).mode & 0o777
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')

const pq = await import('../../server/tools/pqlocal.js')
let cur = null
pq.configure({ home: () => cur.home, data: () => cur.data })
const on = (c) => { cur = c; process.env.BRIDGE_TEST_PQ_LOCAL = c.cfg; pq.forget(); return c }
const rowOf = (v, id) => v.last.rows.find((r) => r.id === id)
const check = async (c, o) => { on(c); if (o) c.set(o); return pq.check() }
const fails = async (p) => { try { await p; return null } catch (e) { return e } }
const servers = await startPq(path.join(DIR, 'servers'))
const sshPq = await servers.ssh({ kex: ['mlkem768x25519-sha256', 'curve25519-sha256'], software: 'OpenSSH_10.0' })
const sshOld = await servers.ssh({ kex: ['curve25519-sha256', 'ecdh-sha2-nistp256'], software: 'OpenSSH_8.2p1' })
const notSsh = await servers.tls({ hybrid: null })
// The environment a program may be given: the system's folders, the home, a temporary folder and
// the C locale (and what /bin/sh and macOS add of their own).
const ENV_OK = new Set(['HOME', 'LANG', 'LC_ALL', 'PATH', 'TMPDIR', 'PWD', 'SHLVL', '_', 'OLDPWD', '__CF_USER_TEXT_ENCODING'])

try {
  await part('a Mac as it comes', async () => {
    const c = on(computer())
    c.app('Google Chrome.app', '147.0.7720.12')
    c.app('Firefox.app', '138.0.1')
    c.app('Arc.app', '1.90.0')
    const v = await pq.check()
    const d = v.last
    const ids = d.rows.map((r) => `${r.id}:${r.state}:${r.code}`)
    ok(JSON.stringify(ids) === JSON.stringify(['ssh:bad:classical', 'curl:bad:apple', 'git:na:none', 'sshd:good:off', 'apple:good:off', 'browsers:good:report']) && d.platform === 'mac' && d.macos === '26.1' && !d.hidden.length, 'six areas, each said: SSH classical first, macOS\'s curl, no Git, Remote Login off, Apple\'s apps quantum-secure, the browsers fine', ids)
    ok(d.safe === 3 && d.counted === 5, '3 of the 5 it could check are quantum-secure (no Git: not counted)', [d.safe, d.counted])
    const ssh = rowOf(v, 'ssh')
    ok(ssh.first === 'curve25519-sha256' && ssh.where === '~/.ssh/config' && ssh.version === 'OpenSSH_10.2p1' && ssh.fix?.adds === 'new' && ssh.fix.seen === 'none' && JSON.stringify(ssh.fix.lines) === JSON.stringify(pq.blockOf(PQ3)) && d.fixes.ssh === ssh.fix && !d.fixes.apple, 'SSH: classical first, and the fix shown first: a new ~/.ssh/config with the marked block, post-quantum first', ssh)
    ok(ssh.fix.lines[0].startsWith('# Added by Bridge AI') && ssh.fix.lines[1] === 'Match all' && ssh.fix.lines[2] === `  KexAlgorithms ^${PQ3.join(',')}` && ssh.fix.lines[3] === '# End of what Bridge AI added.', 'the block: marked at both ends, Match all, KexAlgorithms ^ the post-quantum ones', ssh.fix.lines)
    const curl = rowOf(v, 'curl')
    ok(curl.ssl === 'LibreSSL 3.3.6' && curl.version === '8.7.1' && !curl.brew.have && curl.shell === 'zsh', 'Terminal\'s curl: macOS\'s own, LibreSSL 3.3.6, and no Homebrew (steps to copy)', curl)
    const b = rowOf(v, 'browsers')
    ok(JSON.stringify(b.list.map((x) => [x.name, x.state])) === JSON.stringify([['Chrome', 'good'], ['Firefox', 'good']]) && b.where === 'Chrome 147 · Firefox 138' && JSON.stringify(b.others) === '["Arc"]', 'the browsers: Chrome 147 and Firefox 138 fine, Arc named, not checked', b)
    ok(!fs.existsSync(c.sshDir) && JSON.stringify(c.files(c.data)) === JSON.stringify(['pq-local.json', 'pq-tmp']) && !c.files(path.join(c.data, 'pq-tmp')).length && mode(path.join(c.data, 'pq-local.json')) === 0o600, 'a check writes nothing of yours: no ~/.ssh made, its own file (only you can read it), and no file of the fix left behind', c.files(c.data))
    const calls = c.calls()
    const ran = [...new Set(calls.map((x) => `${x.name} ${x.args.map((a) => (a.startsWith(c.root) ? '<own>' : a)).join(' ')}`))].sort()
    const want = ['curl -V', 'defaults read <own> AllowPQTLSFallback', 'defaults read com.apple.network.tls AllowPQTLSFallback', 'plutil -extract CFBundleShortVersionString raw -o - <own>', 'ssh -F <own> -G github.com', 'ssh -G github.com', 'ssh -Q kex', 'ssh -V', 'sw_vers -productVersion']
    ok(JSON.stringify(ran) === JSON.stringify(want), 'only those programs, with fixed arguments: no handshake, no network, nothing written', ran)
    const env = [...new Set(calls.flatMap((x) => x.env))].filter((k) => !ENV_OK.has(k))
    ok(!env.length && calls.every((x) => x.home === c.home), 'each with an environment of its own: no SSH agent, nothing of Bridge AI\'s', env)
    ok(calls.filter((x) => x.args.includes('-F')).every((x) => x.args[x.args.indexOf('-F') + 1].startsWith(path.join(c.data, 'pq-tmp'))), 'the fix checked with ssh -G from a file in Bridge AI\'s own folder, gone after')
  })

  await part('SSH, each finding', async () => {
    const good = await check(on(computer({ system: PQ_FIRST })))
    ok(rowOf(good, 'ssh').state === 'good' && rowOf(good, 'ssh').code === 'pq' && rowOf(good, 'ssh').first === 'mlkem768x25519-sha256' && !good.last.fixes.ssh, 'post-quantum first already: quantum-secure, nothing to fix')
    const c2 = on(computer({ system: PQ_FIRST }))
    c2.config('Host old-router\n  HostName 192.168.1.1\n  KexAlgorithms curve25519-sha256\nHost *.lan -Fevil\n  User me\n')
    const host = await pq.check()
    ok(rowOf(host, 'ssh').state === 'warn' && JSON.stringify(rowOf(host, 'ssh').classical) === '["old-router"]' && rowOf(host, 'ssh').hosts === 1 && !c2.calls().some((x) => x.args.some((y) => /evil/.test(y))), 'a host with a KexAlgorithms line of its own, classical: named (a pattern isn\'t a host, nor a name ssh would take for an option)', rowOf(host, 'ssh'))
    const c3 = on(computer())
    c3.config('KexAlgorithms curve25519-sha256,mlkem768x25519-sha256\n\nHost box\n  User me\n')
    const own = rowOf(await pq.check(), 'ssh')
    ok(own.code === 'own' && own.state === 'bad' && own.line === 'KexAlgorithms curve25519-sha256,mlkem768x25519-sha256' && !own.fix, 'a KexAlgorithms line of your own first: yours to change (the block would change nothing), no fix', own)
    const old = rowOf(await check(on(computer({ ssh: { version: 'OpenSSH_8.1p1', kex: ['curve25519-sha256', 'ecdh-sha2-nistp256'], defaults: ['curve25519-sha256', 'ecdh-sha2-nistp256'] }, system: 'Host *\n  SendEnv LANG\n' }))), 'ssh')
    ok(old.code === 'old' && old.version === 'OpenSSH_8.1p1' && !old.fix, 'an OpenSSH with no post-quantum key exchange: said, with its version, no fix', old)
    const c5 = on(computer())
    c5.config('Host box\n  BogusOption yes\n')
    const bad = rowOf(await pq.check(), 'ssh')
    ok(bad.state === 'error' && bad.said === '~/.ssh/config: line 2: Bad configuration option: bogusoption' && !bad.fix, 'a config ssh can\'t read: ssh\'s own words, your home as ~', bad)
    const c6 = on(computer())
    fs.rmSync(path.join(c6.bin, 'ssh'))
    const none = await pq.check()
    ok(rowOf(none, 'ssh').code === 'none' && rowOf(none, 'ssh').state === 'na' && none.last.counted === 3, 'no ssh: nothing to check, not counted', none.last.counted)
    const c7 = on(computer())
    c7.config(`KexAlgorithms curve25519-sha256\n${pq.withBlock('', PQ3)}`)
    const ours = rowOf(await pq.check(), 'ssh')
    ok(ours.code === 'ours' && ours.ours && !ours.fix, 'the block there, but something before it wins: said, not added again', ours)
    const c8 = on(computer({ ssh: { noCaret: true } }))
    const refused = rowOf(await pq.check(), 'ssh')
    ok(refused.code === 'refused' && /^~\/\.ssh\/config line 3: Bad SSH2 KexAlgorithms '\^mlkem768x25519-sha256/.test(refused.said) && !refused.fix, 'an ssh -G that refuses the block: no fix offered, its words said (naming ~/.ssh/config, not a file of Bridge AI\'s)', refused)
    const c9 = on(computer())
    fs.mkdirSync(path.join(c9.root, 'dotfiles'))
    fs.writeFileSync(path.join(c9.root, 'dotfiles', 'ssh_config'), 'Host box\n  User me\n', { mode: 0o600 })
    fs.mkdirSync(c9.sshDir)
    fs.symlinkSync(path.join(c9.root, 'dotfiles', 'ssh_config'), path.join(c9.sshDir, 'config'))
    const link = rowOf(await pq.check(), 'ssh')
    ok(link.fix?.link === path.join(c9.root, 'dotfiles', 'ssh_config') && link.fix.adds === 'end', 'a config that links elsewhere: the fix says where its lines go', link.fix)
  })

  await part('Terminal\'s curl, Git, Remote Login, Apple\'s apps and the browsers, each finding', async () => {
    const c = on(computer())
    const brewBin = c.brewWith()
    const first = rowOf(await check(c, { path: [brewBin, c.bin] }), 'curl')
    ok(first.state === 'good' && first.code === 'brew' && first.ssl === 'OpenSSL 3.6.0' && first.version === '8.17.0', 'Homebrew\'s curl first on PATH, with OpenSSL 3.6: quantum-secure', first)
    const later = rowOf(await check(c, { path: [c.bin, brewBin] }), 'curl')
    ok(later.code === 'apple' && later.state === 'bad' && later.brew.have && later.brew.curl && later.brew.prefix === c.brew, 'Homebrew\'s installed but macOS\'s first: classical (the PATH line is the step)', later)
    const c2 = on(computer())
    const oldBin = c2.brewWith({ ssl: '3.3.2' })
    const oldSsl = rowOf(await check(c2, { path: [oldBin] }), 'curl')
    ok(oldSsl.code === 'brew' && oldSsl.state === 'bad' && oldSsl.ssl === 'OpenSSL 3.3.2', 'Homebrew\'s curl with an OpenSSL before 3.5: classical', oldSsl)
    fs.mkdirSync(path.join(c2.home, 'bin'))
    fs.writeFileSync(path.join(c2.home, 'bin', 'curl'), '', { mode: 0o755 })
    const other = rowOf(await check(c2, { path: [path.join(c2.home, 'bin'), c2.bin] }), 'curl')
    ok(other.code === 'other' && other.state === 'na' && other.where === '~/bin/curl' && !c2.calls().some((x) => x.args.includes(path.join(c2.home, 'bin', 'curl'))), 'someone else\'s curl: named, not run, not counted', other)

    const g = on(computer({ system: PQ_FIRST }))
    fs.mkdirSync(path.dirname(g.git), { recursive: true })
    fs.writeFileSync(g.git, '')
    const https = rowOf(await pq.check(), 'git')
    ok(https.code === 'https' && https.state === 'warn' && https.sshPq, 'Git with no SSH for GitHub: over HTTPS (steps to copy)', https)
    fs.writeFileSync(path.join(g.home, '.gitconfig'), '[user]\n  name = Me\n[url "git@github.com:"]\n\tinsteadOf = https://github.com/\n[url "git@gitlab.com:"]\n  pushInsteadOf = https://gitlab.com/\n') // private-ok: Git's SSH form of GitLab's address, not a person's
    const viaSsh = rowOf(await pq.check(), 'git')
    ok(viaSsh.code === 'ssh' && viaSsh.state === 'good' && JSON.stringify(viaSsh.hosts) === '["github.com"]', 'Git sending GitHub over SSH, which offers post-quantum first: quantum-secure (a push-only rule isn\'t one)', viaSsh)
    const g2 = on(computer())
    fs.mkdirSync(path.dirname(g2.git), { recursive: true })
    fs.writeFileSync(g2.git, '')
    fs.mkdirSync(path.join(g2.home, '.config', 'git'), { recursive: true })
    fs.writeFileSync(path.join(g2.home, '.config', 'git', 'config'), '[url "ssh://git@bitbucket.org/"]\n  insteadof = https://bitbucket.org/\n') // private-ok: Git's SSH form of Bitbucket's address, not a person's
    const notYet = rowOf(await pq.check(), 'git')
    ok(notYet.code === 'ssh' && notYet.state === 'warn' && JSON.stringify(notYet.hosts) === '["bitbucket.org"]' && !notYet.sshPq, 'Git over SSH while SSH is classical first: not yet', notYet)

    const s = on(computer())
    const sshd = async (port) => rowOf(await check(s, { sshd: port }), 'sshd')
    const p1 = await sshd(sshPq)
    ok(p1.code === 'pq' && p1.state === 'good' && p1.group === 'mlkem768x25519-sha256' && p1.software === 'OpenSSH_10.0', 'Remote Login on, its SSH server post-quantum', p1)
    const p2 = await sshd(sshOld)
    ok(p2.code === 'classical' && p2.state === 'bad' && p2.group === 'curve25519-sha256', 'Remote Login on, classical only', p2)
    const p3 = await sshd(notSsh)
    ok(p3.state === 'na' && ['unread', 'silent'].includes(p3.code), 'something on port 22 that isn\'t SSH: said, not counted', p3)
    const p4 = await sshd((await servers.closed?.()) || 9)
    ok(p4.code === 'off' && p4.state === 'good', 'nothing listening: Remote Login off', p4)

    const a = on(computer({ macos: '15.6' }))
    const old = rowOf(await check(a, { darwin: 24 }), 'apple')
    ok(old.code === 'old' && old.macos === '15.6' && !old.fix, 'macOS 15: Apple\'s apps have no post-quantum key exchange yet (update)', old)
    const tls = 'com.apple.network.tls'
    const fb = (where, value = '1', type = 'boolean') => ({ [where]: { AllowPQTLSFallback: { value, type } } })
    const apple = async (defaults) => { const x = on(computer({ defaults })); return rowOf(await pq.check(), 'apple') }
    const you = await apple(fb(tls))
    ok(you.code === 'on' && you.by === 'you' && you.fix?.id === 'apple' && you.fix.was === '1', 'the fallback set by you: the fix clears it', you)
    const cfgOf = () => JSON.parse(fs.readFileSync(cur.cfg, 'utf8'))
    const profile = await (async () => { const x = on(computer()); x.state({ defaults: fb(path.join(cfgOf().managed, tls)) }); return rowOf(await pq.check(), 'apple') })()
    ok(profile.by === 'profile' && !profile.fix, 'set by a profile: said who, not changed here', profile)
    const user = (await import('node:os')).userInfo().username
    const mine = await (async () => { const x = on(computer()); x.state({ defaults: { ...fb(path.join(cfgOf().managed, user, tls)), ...fb(tls, '0') } }); return rowOf(await pq.check(), 'apple') })()
    ok(mine.by === 'profile' && !mine.fix, 'a profile for you alone, over a setting of yours: the profile\'s', mine)
    const mac = await (async () => { const x = on(computer()); x.state({ defaults: fb(path.join(cfgOf().library, tls)) }); return rowOf(await pq.check(), 'apple') })()
    ok(mac.by === 'mac' && !mac.fix, 'set for the whole Mac: an administrator\'s step, no fix', mac)
    const both = await (async () => { const x = on(computer()); x.state({ defaults: { ...fb(tls), ...fb(path.join(cfgOf().library, tls)) } }); return rowOf(await pq.check(), 'apple') })()
    ok(both.by === 'both' && !both.fix, 'set by you and for the whole Mac: clearing yours would change nothing, so no fix', both)
    const off = await apple(fb(tls, '0'))
    ok(off.code === 'off' && off.state === 'good', 'set off: quantum-secure', off)

    const br = on(computer())
    const brave = br.app('Brave Browser.app', '1.80.122')
    br.app('Google Chrome.app', '130.0.6723.92')
    br.app('Microsoft Edge.app', '140.0.3485.54')
    const ff = br.app('Firefox.app', '131.0')
    br.app('Opera.app', '120.0')
    br.state({ defaults: { [path.join(br.managed, 'com.microsoft.Edge')]: { PostQuantumKeyAgreementEnabled: { value: '0', type: 'boolean' } } } })
    const b1 = rowOf(await pq.check(), 'browsers')
    const states = Object.fromEntries(b1.list.map((x) => [x.name, x.state]))
    ok(JSON.stringify(states) === JSON.stringify({ Chrome: 'old', Edge: 'policy', Brave: 'good', Firefox: 'old' }) && b1.state === 'bad' && JSON.stringify(b1.others) === '["Opera"]', 'Chrome 130 too old, Edge turned off by a policy, Brave 1.80 fine, Firefox 131 too old, Opera named', b1)
    fs.writeFileSync(path.join(ff, 'Contents', 'Info.plist'), plist('138.0'))
    fs.writeFileSync(path.join(br.apps, 'Google Chrome.app', 'Contents', 'Info.plist'), plist('147.0.1'))
    br.state({ defaults: { 'com.google.Chrome': { PostQuantumKeyAgreementEnabled: { value: '0', type: 'boolean' } } } })
    const prof = path.join(br.home, 'Library', 'Application Support', 'Firefox', 'Profiles', 'abc.default-release')
    fs.mkdirSync(prof, { recursive: true })
    fs.writeFileSync(path.join(prof, 'prefs.js'), 'user_pref("browser.startup.page", 3);\nuser_pref("security.tls.enable_kyber", false);\n')
    const b2 = Object.fromEntries(rowOf(await pq.check(), 'browsers').list.map((x) => [x.name, x.state]))
    ok(b2.Chrome === 'good' && b2.Firefox === 'pref', 'Chrome 147 (the policy is gone from 147); Firefox with security.tls.enable_kyber off in your profile', b2)
    fs.rmSync(prof, { recursive: true })
    fs.mkdirSync(path.join(ff, 'Contents', 'Resources', 'distribution'), { recursive: true })
    fs.writeFileSync(path.join(ff, 'Contents', 'Resources', 'distribution', 'policies.json'), JSON.stringify({ policies: { Preferences: { 'security.tls.enable_kyber': { Value: false, Status: 'locked' } } } }))
    ok(rowOf(await pq.check(), 'browsers').list.find((x) => x.name === 'Firefox').state === 'policy', 'Firefox with a policy turning it off')
    fs.rmSync(brave, { recursive: true })
    const none = rowOf(await check(on(computer())), 'browsers')
    ok(none.code === 'none' && none.state === 'na', 'no browser but Safari: nothing to check here (Safari is Apple\'s)', none)
  })

  await part('the SSH fix: checked, backed up, tested, saved; Undo', async () => {
    const c = on(computer())
    const original = 'Host box\n  HostName 10.0.0.2\n  User me\n'
    c.config(original, 0o640)
    fs.writeFileSync(path.join(c.sshDir, 'id_ed25519'), 'PRIVATE KEY STAND-IN', { mode: 0o600 })
    fs.writeFileSync(path.join(c.sshDir, 'known_hosts'), 'github.com ssh-ed25519 AAAA\n')
    const keys = ['id_ed25519', 'known_hosts'].map((f) => [sha(path.join(c.sshDir, f)), fs.statSync(path.join(c.sshDir, f)).mtimeMs])
    const v = await pq.check()
    const from = c.calls().length
    const fixed = await pq.fix('ssh', { seen: v.last.fixes.ssh.seen })
    ok(fixed.said?.outcome === 'fixed' && fixed.said.tested === 'mlkem768x25519-sha256' && rowOf(fixed, 'ssh').state === 'good' && fixed.fixed.ssh, 'fixed: SSH offers post-quantum first, and GitHub took mlkem768x25519-sha256', fixed.said)
    ok(c.read() === `${original}\n${pq.blockOf(PQ3).join('\n')}\n` && mode(path.join(c.sshDir, 'config')) === 0o640, 'the block alone, at the end, after a blank line; the file\'s mode kept', c.read())
    const backups = c.files(path.join(c.data, 'pq-backups'))
    const bk = path.join(c.data, 'pq-backups', backups[0])
    ok(backups.length === 1 && fs.readFileSync(bk, 'utf8') === original && mode(bk) === 0o600 && mode(path.join(c.data, 'pq-backups')) === 0o700, 'a backup only you can read, of the file as it was, in Bridge AI\'s own folder', backups)
    ok(JSON.stringify(c.files(c.sshDir)) === JSON.stringify(['config', 'id_ed25519', 'known_hosts']) && !c.files(path.join(c.data, 'pq-tmp')).length, 'nothing else in ~/.ssh, and no file of its own left behind', c.files(c.sshDir))
    const calls = c.calls().slice(from)
    const i = (fn) => calls.findIndex(fn)
    const probes = calls.filter((x) => x.args.includes('-T'))
    const checkFirst = i((x) => x.args.includes('-F') && x.args.includes('-G'))
    ok(checkFirst >= 0 && checkFirst < i((x) => x.args.includes('-T')) && probes.length === 2, 'checked with ssh -G before it\'s saved; GitHub tried before and after', calls.map((x) => x.args.slice(0, 2).join(' ')))
    const NO_KEYS = ['BatchMode=yes', 'PubkeyAuthentication=no', 'PasswordAuthentication=no', 'KbdInteractiveAuthentication=no', 'GSSAPIAuthentication=no', 'HostbasedAuthentication=no', 'IdentitiesOnly=yes', 'IdentityAgent=none', 'PKCS11Provider=none', 'ForwardAgent=no', 'ControlPath=none', 'ProxyCommand=none', 'ProxyJump=none', 'UserKnownHostsFile=/dev/null', 'GlobalKnownHostsFile=/dev/null', 'Hostname=github.com', 'Port=22', 'User=git']
    ok(probes.every((x) => NO_KEYS.every((o) => x.args.includes(o)) && x.args.at(-1) === 'github.com' && !x.env.includes('SSH_AUTH_SOCK')), 'the handshake with GitHub: no key, no agent, no password, no proxy, no known_hosts, nothing forwarded', probes[0]?.args)
    ok(keys.every(([h, t], n) => sha(path.join(c.sshDir, ['id_ed25519', 'known_hosts'][n])) === h && fs.statSync(path.join(c.sshDir, ['id_ed25519', 'known_hosts'][n])).mtimeMs === t), 'your key and known_hosts never touched')
    const again = await fails(pq.fix('ssh', { seen: pq.view().last.fixes.ssh?.seen }))
    ok(again && !pq.view().last.fixes.ssh, 'once fixed, nothing more to fix', again?.message)
    const undone = await pq.undo('ssh')
    ok(undone.said?.outcome === 'undone' && undone.said.how === 'backup' && c.read() === original && mode(path.join(c.sshDir, 'config')) === 0o640 && !c.files(path.join(c.data, 'pq-backups')).length && !undone.fixed.ssh && rowOf(undone, 'ssh').code === 'classical', 'Undo: the file byte for byte as it was, its backup let go, the fix offered again', undone.said)

    // Changed since: only the block taken out.
    const v2 = await pq.check()
    await pq.fix('ssh', { seen: v2.last.fixes.ssh.seen })
    fs.appendFileSync(path.join(c.sshDir, 'config'), '\nHost new\n  User you\n')
    const partly = await pq.undo('ssh')
    ok(partly.said.how === 'block' && c.read() === `${original}\nHost new\n  User you\n` && !pq.hasBlock(c.read()), 'Undo once you\'ve changed it since: only the block taken out, your change kept', c.read())
    // The block taken out by you: nothing to undo.
    const v3 = await pq.check()
    await pq.fix('ssh', { seen: v3.last.fixes.ssh.seen })
    fs.writeFileSync(path.join(c.sshDir, 'config'), pq.withoutBlock(c.read()))
    const gone = await pq.undo('ssh')
    ok(gone.said.outcome === 'gone' && !gone.fixed.ssh && !c.files(path.join(c.data, 'pq-backups')).length, 'the block taken out by you: nothing left to undo, the backup let go', gone.said)
  })

  await part('a new ~/.ssh/config, and one that links elsewhere', async () => {
    const c = on(computer())
    const v = await pq.check()
    const f = await pq.fix('ssh', { seen: v.last.fixes.ssh.seen })
    ok(f.said.outcome === 'fixed' && c.read() === `${pq.blockOf(PQ3).join('\n')}\n` && mode(path.join(c.sshDir, 'config')) === 0o600 && mode(c.sshDir) === 0o700, 'no config before: one with the block alone, only you can read it, in a ~/.ssh only you can open', c.read())
    await pq.undo('ssh')
    ok(!fs.existsSync(c.sshDir), 'Undo: the file and the folder it made both gone again')
    const l = on(computer())
    const real = path.join(l.root, 'dotfiles', 'ssh_config')
    fs.mkdirSync(path.dirname(real))
    fs.writeFileSync(real, 'Host box\n  User me\n', { mode: 0o600 })
    fs.mkdirSync(l.sshDir)
    fs.symlinkSync(real, path.join(l.sshDir, 'config'))
    const lv = await pq.check()
    await pq.fix('ssh', { seen: lv.last.fixes.ssh.seen })
    ok(fs.lstatSync(path.join(l.sshDir, 'config')).isSymbolicLink() && pq.hasBlock(fs.readFileSync(real, 'utf8')) && JSON.stringify(l.files(path.dirname(real))) === '["ssh_config"]', 'a config that\'s a link: still a link, the block where it really is', l.files(path.dirname(real)))
    await pq.undo('ssh')
    ok(fs.readFileSync(real, 'utf8') === 'Host box\n  User me\n' && fs.lstatSync(path.join(l.sshDir, 'config')).isSymbolicLink(), 'and undone there')
  })

  await part('a broken config is never saved', async () => {
    const c = on(computer({ ssh: { noCaret: true } }))
    const original = 'Host box\n  User me\n'
    c.config(original)
    const v = await pq.check()
    const seen = crypto.createHash('sha256').update(original).digest('hex')
    const e = await fails(pq.fix('ssh', { seen }))
    ok(e && /SSH wouldn't read ~\/\.ssh\/config with the block, so nothing was changed: ~\/\.ssh\/config line \d+: Bad SSH2 KexAlgorithms/.test(e.message) && c.read() === original && !c.files(path.join(c.data, 'pq-backups')) && JSON.stringify(c.files(c.sshDir)) === '["config"]' && !c.calls().some((x) => x.args.includes('-T')) && !v.last.fixes.ssh, 'a block ssh -G refuses: not saved, no backup, nothing left beside it, GitHub never asked', e?.message)
    const d = on(computer())
    d.config(original)
    const dv = await pq.check()
    fs.appendFileSync(path.join(d.sshDir, 'config'), 'Host other\n')
    const changed = await fails(pq.fix('ssh', { seen: dv.last.fixes.ssh.seen }))
    ok(changed && /changed since you looked/.test(changed.message) && d.read() === `${original}Host other\n` && !d.calls().some((x) => x.args.includes('-T')), 'a file changed since you looked: refused, left as it is', changed?.message)
    const nofix = await fails(pq.fix('ssh', { seen: 'made-up' }))
    ok(nofix && /changed since you looked/.test(nofix.message), 'a hash that isn\'t the file\'s: refused')
  })

  await part('a file with Windows\' line endings, a save that can\'t be made, a backup named elsewhere', async () => {
    const c = on(computer())
    const crlf = 'Host box\r\n  User me\r\n'
    c.config(crlf)
    const v = await pq.check()
    await pq.fix('ssh', { seen: v.last.fixes.ssh.seen })
    ok(c.read() === `${crlf}\r\n${pq.blockOf(PQ3).join('\r\n')}\r\n` && pq.hasBlock(c.read()), 'a file with \\r\\n line endings: the block in them too', JSON.stringify(c.read()))
    // A backup named in pq-local.json outside its own folder is never read or let go.
    const decoy = path.join(c.root, 'decoy')
    fs.writeFileSync(decoy, 'not a backup')
    const kept = JSON.parse(fs.readFileSync(path.join(c.data, 'pq-local.json'), 'utf8'))
    const real = kept.fixes.ssh.backup
    fs.writeFileSync(path.join(c.data, 'pq-local.json'), JSON.stringify({ ...kept, fixes: { ssh: { ...kept.fixes.ssh, backup: decoy } } }))
    pq.forget()
    fs.appendFileSync(path.join(c.sshDir, 'config'), 'Host new\r\n')
    const u = await pq.undo('ssh')
    ok(fs.readFileSync(decoy, 'utf8') === 'not a backup' && u.said.how === 'block' && !pq.hasBlock(c.read()), 'a backup named outside its folder: left alone (the block taken out)', u.said)
    fs.rmSync(real, { force: true })
    // ~/.ssh can't be written: nothing saved, said in words, no backup left behind.
    const w = on(computer())
    w.config('Host box\n  User me\n')
    const wv = await pq.check()
    fs.chmodSync(w.sshDir, 0o500)
    const e = await fails(pq.fix('ssh', { seen: wv.last.fixes.ssh.seen }))
    fs.chmodSync(w.sshDir, 0o700)
    ok(e && e.message === '~/.ssh/config couldn\'t be saved, so it\'s as it was.' && w.read() === 'Host box\n  User me\n' && !w.files(path.join(w.data, 'pq-backups')).length && JSON.stringify(w.files(w.sshDir)) === '["config"]', 'a folder it can\'t write in: nothing saved, said in plain words, its backup let go', e?.message)
  })

  await part('put back by itself when GitHub stops connecting', async () => {
    const c = on(computer({ github: { closes: PQ3 } }))
    const original = 'Host box\n  User me\n'
    c.config(original)
    const v = await pq.check()
    const r = await pq.fix('ssh', { seen: v.last.fixes.ssh.seen })
    ok(r.said.outcome === 'put-back' && r.said.why === 'closed' && c.read() === original && !r.fixed.ssh && !c.files(path.join(c.data, 'pq-backups')).length && rowOf(r, 'ssh').code === 'classical', 'GitHub closing the connection with the block: the file put back byte for byte, by itself, and said', r.said)
    const n = on(computer({ github: { closes: PQ3 } }))
    const nv = await pq.check()
    await pq.fix('ssh', { seen: nv.last.fixes.ssh.seen })
    ok(!fs.existsSync(n.sshDir), 'no config before: none again, and no ~/.ssh left')
    const away = on(computer({ github: { reach: false } }))
    away.config(original)
    const av = await pq.check()
    const a = await pq.fix('ssh', { seen: av.last.fixes.ssh.seen })
    ok(a.said.outcome === 'fixed' && a.said.tested === false && a.said.why === 'timeout' && pq.hasBlock(away.read()), 'GitHub out of reach before it: made, checked with ssh -G, and said untested', a.said)
  })

  await part('Apple\'s fallback: cleared, tested, put back, undone', async () => {
    const tls = 'com.apple.network.tls'
    const c = on(computer({ defaults: { [tls]: { AllowPQTLSFallback: { value: '1', type: 'boolean' } } } }))
    await pq.check()
    const from = c.calls().length
    const f = await pq.fix('apple')
    const calls = c.calls().slice(from).map((x) => `${x.name} ${x.args.join(' ')}`)
    ok(f.said.outcome === 'fixed' && f.said.tested === true && !c.state().defaults[tls].AllowPQTLSFallback && rowOf(f, 'apple').state === 'good', 'cleared where you set it, and Apple\'s networking still reaches GitHub', f.said)
    ok(calls.includes('defaults delete com.apple.network.tls AllowPQTLSFallback') && calls.filter((x) => x === 'nscurl --head --dump-header - --max-time 10 https://github.com/').length === 2 && !calls.some((x) => x.startsWith('defaults write')), 'defaults delete with fixed arguments; nscurl asked GitHub for headers before and after; nothing written', calls)
    const bk = c.files(path.join(c.data, 'pq-backups'))
    ok(bk.length === 1 && JSON.parse(fs.readFileSync(path.join(c.data, 'pq-backups', bk[0]), 'utf8')).value === '1' && mode(path.join(c.data, 'pq-backups', bk[0])) === 0o600, 'the value it had kept first, only you can read it')
    const u = await pq.undo('apple')
    ok(u.said.outcome === 'undone' && JSON.stringify(c.state().defaults[tls].AllowPQTLSFallback) === JSON.stringify({ value: '1', type: 'boolean' }) && c.calls().some((x) => x.args.join(' ') === 'write com.apple.network.tls AllowPQTLSFallback -bool true') && !c.files(path.join(c.data, 'pq-backups')).length, 'Undo: written back as the kind it was (-bool true), its backup let go', u.said)
    await pq.fix('apple')
    c.state({ defaults: { [tls]: { AllowPQTLSFallback: { value: '7', type: 'integer' } } } })
    const writes = c.calls().filter((x) => x.args[0] === 'write').length
    const left = await pq.undo('apple')
    ok(left.said.outcome === 'gone' && c.state().defaults[tls].AllowPQTLSFallback.value === '7' && c.calls().filter((x) => x.args[0] === 'write').length === writes, 'set again since: Undo leaves it as it is', left.said)
    const back = on(computer({ apple: { needsFallback: true }, defaults: { [tls]: { AllowPQTLSFallback: { value: '1', type: 'boolean' } } } }))
    await pq.check()
    const pb = await pq.fix('apple')
    ok(pb.said.outcome === 'put-back' && back.state().defaults[tls].AllowPQTLSFallback?.value === '1' && !pb.fixed.apple && rowOf(pb, 'apple').code === 'on', 'GitHub out of reach without it: put back by itself, and said', pb.said)
    const prof = on(computer())
    prof.state({ defaults: { [tls]: { AllowPQTLSFallback: { value: '1', type: 'boolean' } }, [path.join(prof.managed, tls)]: { AllowPQTLSFallback: { value: '1', type: 'boolean' } } } })
    const e = await fails(pq.fix('apple'))
    ok(e && /profile/.test(e.message) && !prof.calls().some((x) => x.args[0] === 'delete'), 'set by a profile: never cleared here', e?.message)
    const keeps = on(computer({ defaults: { [tls]: { AllowPQTLSFallback: { value: '1', type: 'boolean' } } } }))
    keeps.state({ deleteKeeps: true })
    await pq.check()
    const k = await fails(pq.fix('apple'))
    ok(k && /macOS still had it set, so it was put back as it was/.test(k.message) && keeps.state().defaults[tls].AllowPQTLSFallback.value === '1' && !keeps.files(path.join(keeps.data, 'pq-backups')).length && !pq.view().fixed.apple, 'macOS keeping it after delete: put back as it was, said, nothing kept as fixed', k?.message)
    const old = on(computer({ defaults: { [tls]: { AllowPQTLSFallback: { value: '1', type: 'boolean' } } } }))
    old.set({ darwin: 24 })
    ok(!!(await fails(pq.fix('apple'))) && !old.calls().some((x) => x.args[0] === 'delete'), 'before macOS 26: not offered, never cleared')
  })

  await part('Linux and Windows: SSH only, the rest hidden', async () => {
    for (const os of ['linux', 'win32']) {
      const c = on(computer())
      c.set({ os })
      c.app('Google Chrome.app', '130.0')
      const v = await pq.check()
      ok(v.last.rows.length === 1 && v.last.rows[0].id === 'ssh' && JSON.stringify(v.last.hidden) === JSON.stringify(['curl', 'git', 'sshd', 'apple', 'browsers']) && v.last.platform === (os === 'linux' ? 'linux' : 'windows') && !v.last.macos, `${os}: SSH alone, the Mac's five hidden (the screen says why)`, v.last.rows.map((r) => r.id))
      ok(!c.calls().some((x) => x.name !== 'ssh'), `${os}: nothing of a Mac's run`, [...new Set(c.calls().map((x) => x.name))])
      const f = await pq.fix('ssh', { seen: v.last.fixes.ssh.seen })
      const checked = c.calls().find((x) => x.args.includes('-F'))
      ok(f.said.outcome === 'fixed' && pq.hasBlock(c.read()), `${os}: the SSH fix made`, f.said)
      ok(os === 'win32' ? /config-[0-9a-f]+$/.test(checked.args[1]) : /wrap-[0-9a-f]+$/.test(checked.args[1]), `${os}: checked with ssh -G ${os === 'win32' ? 'from the file alone (Windows\' ssh reads no system file through it)' : 'with the system\'s config after it'}`, checked?.args)
      await pq.undo('ssh')
    }
  })

  await part('a command your config runs (Match exec), and one that doesn\'t come back', async () => {
    const c = on(computer())
    const ran = path.join(c.root, 'ran.log')
    const runs = () => { try { return fs.readFileSync(ran, 'utf8').trim().split('\n').length } catch { return 0 } }
    c.config(`Match exec "echo x >> '${ran}'"\n  User me\nHost box\n  User me\n`)
    const v = await pq.check()
    ok(rowOf(v, 'ssh').code === 'classical' && runs() >= 3, 'a check you start: ssh -G reads your config as ssh does, its Match exec run', runs())
    fs.rmSync(ran)
    c.state({ macos: '26.2' })
    const by = await pq.lookAgain()
    ok(by && rowOf(by, 'ssh').code === 'exec' && rowOf(by, 'ssh').state === 'na' && !runs() && !by.last.fixes.ssh && rowOf(by, 'curl').code === 'apple', 'the check made by itself after an update: not one command of yours run, SSH waiting for you to check, the rest checked', { row: rowOf(by, 'ssh'), runs: runs() })
    const g = on(computer({ system: `${CLASSICAL}Match exec "echo x >> '${ran}'"\n` }))
    await pq.check()
    fs.rmSync(ran, { force: true })
    g.state({ macos: '26.2' })
    ok(rowOf(await pq.lookAgain(), 'ssh').code === 'exec' && !runs(), 'nor one in the system\'s config')
    const n = on(computer())
    n.config('Host box\n  User me\n')
    await pq.check()
    n.state({ macos: '26.2' })
    ok(rowOf(await pq.lookAgain(), 'ssh').code === 'classical', 'a config that runs nothing: SSH checked by itself, as before')
    // More files included than it reads: one past them might run a command, so SSH waits for you.
    for (let i = 0; i < 12; i++) fs.writeFileSync(path.join(n.sshDir, `inc${String(i).padStart(2, '0')}`), i === 11 ? `Match exec "echo x >> '${ran}'"\n` : `Host i${i}\n`)
    n.config('Include inc*\nHost box\n  User me\n')
    await pq.check()
    fs.rmSync(ran, { force: true })
    n.state({ macos: '26.3' })
    ok(rowOf(await pq.lookAgain(), 'ssh').code === 'exec' && !runs(), 'a config including more files than it reads: SSH waits for you, nothing run')
    // A Match exec that outlasts ssh's time (each run allowed 1.5 s here): ended with ssh, not waited for.
    const h = on(computer())
    const late = path.join(h.root, 'late.log')
    const text = `Match exec "sleep 4; echo late >> '${late}'"\n  User me\n`
    h.config(text)
    h.set({ ms: { run: 1500, watch: 999999, sshd: 1500 } })
    const t0 = Date.now()
    const hv = await pq.check()
    const took = Date.now() - t0
    ok(took < 4000 && rowOf(hv, 'ssh').state === 'error' && /took too long/.test(rowOf(hv, 'ssh').said), 'a check: over at ssh\'s time, not when the command it waits on is, and said so', { took, row: rowOf(hv, 'ssh') })
    const t1 = Date.now()
    const e = await fails(pq.fix('ssh', { seen: crypto.createHash('sha256').update(text).digest('hex') }))
    ok(e && Date.now() - t1 < 4000 && /took too long/.test(e.message) && h.read() === text && !h.files(path.join(h.data, 'pq-backups')), 'a fix: refused at its time, nothing changed', { took: Date.now() - t1, said: e?.message })
    await new Promise((r) => setTimeout(r, 4500))
    ok(!fs.existsSync(late), 'and the command ssh was waiting on ended with it')
  })

  await part('every byte of yours kept', async () => {
    const c = on(computer())
    // (A comment and a key's name in Latin-1, not UTF-8.)
    const original = Buffer.concat([Buffer.from('# Ren'), Buffer.from([0xe9]), Buffer.from('\nHost box\n  IdentityFile ~/.ssh/cl'), Buffer.from([0xe9]), Buffer.from('\n')])
    c.config(original)
    const v = await pq.check()
    await pq.fix('ssh', { seen: v.last.fixes.ssh.seen })
    const file = path.join(c.sshDir, 'config')
    const after = fs.readFileSync(file)
    ok(after.subarray(0, original.length).equals(original) && after.subarray(original.length).toString() === `\n${pq.blockOf(PQ3).join('\n')}\n`, 'the fix: your bytes as they were (not UTF-8 too), the block after them', after.subarray(0, 12).toString('hex'))
    fs.appendFileSync(file, 'Host new\n')
    await pq.undo('ssh')
    ok(fs.readFileSync(file).equals(Buffer.concat([original, Buffer.from('Host new\n')])), 'Undo once you\'ve changed it: only the block out, every other byte as it was', fs.readFileSync(file).toString('hex'))
  })

  await part('Undo leaves the block to you once you\'ve changed its lines', async () => {
    const c = on(computer())
    const original = 'Host box\n  User me\n'
    c.config(original)
    const file = path.join(c.sshDir, 'config')
    const v = await pq.check()
    await pq.fix('ssh', { seen: v.last.fixes.ssh.seen })
    const made = c.read()
    const mine = made.replace('Match all\n', 'Match all\n  IdentityFile ~/.ssh/work_key\nHost work\n  HostName work.example.test\n')
    fs.writeFileSync(file, mine)
    const e = await fails(pq.undo('ssh'))
    ok(e && /changed since, so they weren't taken out/.test(e.message) && /Delete them yourself/.test(e.fix) && c.read() === mine && pq.view().fixed.ssh, 'lines of yours inside the block: Undo takes nothing out, says why, and the fix stays to undo', e?.message)
    fs.writeFileSync(file, `${made}Host new\n`.replace(`${pq.MARK_END}\n`, ''))
    const e2 = await fails(pq.undo('ssh'))
    ok(e2 && /changed since/.test(e2.message) && pq.hasBlock(made) && !pq.hasBlock(c.read()) && c.read().includes(pq.MARK_START), 'its end line deleted: not said to be gone, nothing taken out', e2?.message)
    fs.writeFileSync(file, `${made}Host new\n`)
    const u = await pq.undo('ssh')
    ok(u.said.how === 'block' && c.read() === `${original}Host new\n`, 'put back as it was made: Undo takes it out', c.read())
  })

  await part('the handshake with GitHub: your KnownHostsCommand not run, GitHub\'s own name', async () => {
    const c = on(computer())
    const ran = path.join(c.root, 'khc.log')
    const script = path.join(c.root, 'khc.sh')
    fs.writeFileSync(script, `#!/bin/sh\necho ran >> '${ran}'\n`, { mode: 0o755 })
    c.config(`Host github.com\n  KnownHostsCommand ${script} %H\n  CanonicalizeHostname yes\n  CanonicalDomains corp.example.test\n`)
    const v = await pq.check()
    const f = await pq.fix('ssh', { seen: v.last.fixes.ssh.seen })
    const probes = c.calls().filter((x) => x.args.includes('-T'))
    ok(f.said.outcome === 'fixed' && f.said.tested === 'mlkem768x25519-sha256' && !fs.existsSync(ran) && !c.calls().some((x) => x.name === 'ssh-canonical') && probes.length === 2 && probes.every((x) => x.args.includes('KnownHostsCommand=none') && x.args.includes('CanonicalizeHostname=no')), 'no KnownHostsCommand of yours run, and never github.com.<your domain>: GitHub itself, tested', { said: f.said, ran: fs.existsSync(ran) })
  })

  await part('the files your config includes', async () => {
    const c = on(computer({ system: PQ_FIRST }))
    fs.mkdirSync(path.join(c.sshDir, 'conf.d'), { recursive: true })
    fs.writeFileSync(path.join(c.sshDir, 'conf.d', 'old.conf'), 'Host old-box\n  KexAlgorithms curve25519-sha256\n')
    fs.writeFileSync(path.join(c.sshDir, 'conf.d', 'a'.repeat(48)), 'Host never\n')
    c.config(`Include conf.d/*.conf conf.d/${'a*'.repeat(9)}b\nHost box\n  User me\n`)
    let worst = 0
    let last = Date.now()
    const tick = setInterval(() => { const now = Date.now(); worst = Math.max(worst, now - last); last = now }, 5)
    const v = await pq.check()
    clearInterval(tick)
    ok(rowOf(v, 'ssh').hosts === 2 && worst < 400, 'an Include pattern with many stars and a long name beside it: matched at once, never holding the server (conf.d/*.conf\'s host found)', { worst, hosts: rowOf(v, 'ssh').hosts })
    const words = []
    for (let i = 0; i < 40; i++) { const d = path.join(c.root, 'inc', `d${i}`); fs.mkdirSync(d, { recursive: true }); for (let j = 0; j < 5; j++) fs.writeFileSync(path.join(d, `f${j}`), `Host x${i}y${j}\n`); words.push(`${d}/*`) }
    c.config(`Include ${words.join(' ')}\nHost box\n  User me\n`)
    let reads = 0
    const real = fs.promises.readFile
    fs.promises.readFile = function (f, ...a) { if (String(f).includes(`${path.sep}inc${path.sep}`)) reads++; return real.call(this, f, ...a) }
    try { await pq.check() } finally { fs.promises.readFile = real }
    ok(reads <= 10, 'a config naming 200 files: no more than 10 read', reads)
    ok(pq.globHit('*.conf', 'a.conf') && pq.globHit('a?c*', 'abcde') && pq.globHit('*', '') && !pq.globHit('*.conf', 'a.confx') && !pq.globHit(`${'a*'.repeat(30)}b`, 'a'.repeat(200)), 'an Include\'s * and ? matched as ssh matches them')
  })

  await part('files that aren\'t what they seem', async () => {
    // A backup in its folder that's a link (to a key): never read through, so never your config.
    const c = on(computer())
    c.config('Host box\n  User me\n')
    fs.writeFileSync(path.join(c.sshDir, 'id_ed25519'), 'PRIVATE KEY STAND-IN\n', { mode: 0o600 })
    const v = await pq.check()
    await pq.fix('ssh', { seen: v.last.fixes.ssh.seen })
    const made = c.read()
    const kept = JSON.parse(fs.readFileSync(path.join(c.data, 'pq-local.json'), 'utf8')).fixes.ssh.backup
    fs.rmSync(kept)
    fs.symlinkSync(path.join(c.sshDir, 'id_ed25519'), kept)
    const e = await fails(pq.undo('ssh'))
    ok(e && /backup isn't there/.test(e.message) && c.read() === made && fs.readFileSync(path.join(c.sshDir, 'id_ed25519'), 'utf8') === 'PRIVATE KEY STAND-IN\n', 'a backup that\'s a link: not read through, your config left as it is', e?.message)
    // ~/.ssh a link to a folder that isn't there: said in words.
    const d = on(computer())
    fs.symlinkSync(path.join(d.root, 'nowhere'), d.sshDir)
    const dv = await pq.check()
    const de = await fails(pq.fix('ssh', { seen: dv.last.fixes.ssh.seen }))
    ok(de?.said && de.message === '~/.ssh/config couldn\'t be saved, so it\'s as it was.' && !d.files(path.join(d.data, 'pq-backups'))?.length, 'a ~/.ssh that leads nowhere: said in plain words, no path, no backup left', de?.message)
    // pq-local.json's temporary file a link: never written through.
    const s = on(computer())
    const decoy = path.join(s.root, 'decoy')
    fs.writeFileSync(decoy, 'mine')
    fs.symlinkSync(decoy, path.join(s.data, `pq-local.json.${process.pid}.tmp`))
    await pq.check()
    ok(fs.readFileSync(decoy, 'utf8') === 'mine' && fs.existsSync(path.join(s.data, 'pq-local.json')), 'what it keeps: never written through a link put in its way')
  })

  await part('a ~/.ssh/config of someone else\'s', async () => {
    const c = on(computer())
    c.config('Host box\n  User me\n')
    const uid = process.getuid
    process.getuid = () => uid() + 1
    try {
      const v = await pq.check()
      const r = rowOf(v, 'ssh')
      ok(r.code === 'owner' && r.state === 'bad' && !r.fix && !v.last.fixes.ssh, 'one made with sudo: said, no fix offered', r)
      const e = await fails(pq.fix('ssh', { seen: crypto.createHash('sha256').update('Host box\n  User me\n').digest('hex') }))
      ok(e && /belongs to another user/.test(e.message) && !c.calls().some((x) => x.args.includes('-T')) && !c.files(path.join(c.data, 'pq-backups')), 'and a fix asked for anyway: refused before GitHub is asked or a backup made', e?.message)
    } finally { process.getuid = uid }
  })

  await part('no connection but to this computer', async () => {
    const elsewhere = reached.filter((h) => !['127.0.0.1', 'localhost', '::1'].includes(h))
    ok(reached.length > 0 && !elsewhere.length, 'every connection made was to 127.0.0.1 (Remote Login\'s stand-ins); GitHub only ever through the stand-ins', elsewhere)
  })

  // ---------- Who may, and after an update: a kit ----------
  const k = computer()
  const kit = await startKit('tools-pq-local', { window: true, config: { home: { on: true } }, env: () => ({ BRIDGE_TEST_PQ_LOCAL: k.cfg }) })
  k.home = kit.home
  k.sshDir = path.join(kit.home, '.ssh')
  try {
    await kit.api('/setup', { name: 'Tester' })
    await part('who may', async () => {
      const original = 'Host box\n  User me\n'
      k.config(original)
      ok((await kit.api('/tools/pq-local')).person === null && (await kit.app('/tools/pq-local')).person === 'window', 'what it found, for anyone the server lets in; who may act on it said (this computer\'s window)')
      const post = (p, body, headers = {}) => fetch(`${kit.url}/api${p}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
      const c = kit.cookie
      const tries = async (p, body) => Object.fromEntries(await Promise.all(Object.entries({
        key: () => post(p, body),
        relayHeader: () => post(p, body, { 'x-bridge-relay': 'not-a-device' }),
        personHeader: () => post(p, body, { 'x-bridge-person': 'window' }),
        cookie: () => rawFetch(`${kit.url}/api${p}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: `${c.name}=${c.value}` }, body: JSON.stringify(body) }),
      }).map(async ([n, fn]) => { const r = await fn(); return [n, [r.status, (await r.json().catch(() => ({}))).code]] })))
      const asCheck = await tries('/tools/pq-local/check', {})
      ok(Object.values(asCheck).every(([st, code]) => st === 403 && code === 'person') && !k.calls().length, 'a check from a program with the key (MCP, Terminal, Chief of Staff), a made-up relay or person header, or a browser tab: refused, nothing run', asCheck)
      const v = await kit.app('/tools/pq-local/check', {})
      ok(v.last?.rows?.length === 6 && v.person === 'window' && v.computer, 'from this computer\'s own window: checked', v.last?.rows?.map((r) => r.id))
      const seen = v.last.fixes.ssh.seen
      const asFix = await tries('/tools/pq-local/fix', { fix: 'ssh', seen })
      ok(Object.values(asFix).every(([st, code]) => st === 403 && code === 'person') && k.read() === original && !k.calls().some((x) => x.args.includes('-T')), 'the fix from any of them: refused, ~/.ssh/config as it was, GitHub never asked', asFix)
      const f = await kit.app('/tools/pq-local/fix', { fix: 'ssh', seen })
      ok(f.said?.outcome === 'fixed' && pq.hasBlock(k.read()), 'from this computer\'s own window: fixed', f.said)
      const asUndo = await tries('/tools/pq-local/undo', { fix: 'ssh' })
      ok(Object.values(asUndo).every(([st, code]) => st === 403 && code === 'person') && pq.hasBlock(k.read()), 'Undo from any of them: refused, the fix as it is', asUndo)
      const u = await kit.app('/tools/pq-local/undo', { fix: 'ssh' })
      ok(u.said?.outcome === 'undone' && k.read() === original, 'Undo from the window: undone', u.said)
      // Through Tailscale, with this computer's window's own proof: not at this computer, so refused.
      const ts = (p, body) => windowFetch(kit.windowSecret)(`${kit.url}/api${p}`, { method: 'POST', headers: { 'content-type': 'application/json', 'tailscale-user-login': 'someone@example.com' }, body: JSON.stringify(body) }).then((r) => r.status)
      const before = k.calls().length
      const viaTs = [await ts('/tools/pq-local/check', {}), await ts('/tools/pq-local/fix', { fix: 'ssh', seen }), await ts('/tools/pq-local/undo', { fix: 'ssh' })]
      ok(viaTs.every((st) => st === 403) && k.read() === original && k.calls().length === before, 'through Tailscale, even with the window\'s proof: a check, a fix and Undo refused, nothing run', viaTs)
      const asDismiss = await tries('/tools/pq-local/dismiss', {})
      ok(Object.values(asDismiss).every(([st]) => st === 403), 'Needs You\'s word put away only by a person', asDismiss)
      const bad = await kit.app('/tools/pq-local/fix', { fix: 'nothing' }).catch((e) => e)
      ok(bad.status === 400 && /no fix by that name/.test(bad.message), 'a fix that isn\'t one: said', bad.message)
    })

    await part('after a macOS or SSH update', async () => {
      // SSH was post-quantum first (the system's own order), and Apple's fallback fixed.
      fs.writeFileSync(k.sys, PQ_FIRST)
      k.state({ defaults: { 'com.apple.network.tls': { AllowPQTLSFallback: { value: '1', type: 'boolean' } } } })
      await kit.app('/tools/pq-local/check', {})
      const af = await kit.app('/tools/pq-local/fix', { fix: 'apple' })
      ok(af.said.outcome === 'fixed' && rowOf(af, 'ssh').state === 'good', 'before: SSH post-quantum first, Apple\'s fallback cleared')
      const quiet = k.calls().length
      await kit.restart()
      await new Promise((r) => setTimeout(r, 1500))
      ok(!k.calls().slice(quiet).some((x) => x.args.includes('-G')) && !(await kit.api('/needs-you')).security?.length, 'started again with no update: versions looked at, nothing checked, nothing said')
      // macOS 26.1 to 26.2: its ssh_config classical first again, and the fallback set again.
      await kit.restart(() => { fs.writeFileSync(k.sys, CLASSICAL); k.state({ macos: '26.2', defaults: { 'com.apple.network.tls': { AllowPQTLSFallback: { value: '1', type: 'boolean' } } } }) })
      const said = await until(async () => (await kit.api('/needs-you')).security?.[0], 15000, 200)
      ok(said && JSON.stringify(said.areas) === '["ssh","apple"]' && said.after === 'macos' && said.was === '26.1' && said.now === '26.2' && JSON.stringify(said.fixed) === '["apple"]', 'checked again by itself after the update: Needs You says SSH and Apple\'s apps start classical again, after which update, and which had a fix', said)
      const home = await kit.api('/home')
      ok(home.security?.[0]?.id === said.id, 'Home says it too', home.security)
      ok(!!(await kit.app('/tools/pq-local')).notice, 'and the screen')
      const off = await kit.app('/tools/pq-local/dismiss', {})
      ok(!off.notice && !(await kit.api('/needs-you')).security.length, 'Put Away: gone from Needs You')
      // An SSH update; then fixed: a check that finds it so takes the word away.
      const mark = k.calls().length
      await kit.restart(() => k.state({ ssh: { ...k.state().ssh, version: 'OpenSSH_10.3p1' } }))
      const looked = await until(() => k.calls().slice(mark).some((x) => x.args.includes('-G')), 10000, 200)
      ok(looked && !(await kit.api('/needs-you')).security.length, 'after an SSH update: checked again, and nothing newly classical, so nothing said')
      const v = await kit.app('/tools/pq-local/check', {})
      await kit.app('/tools/pq-local/fix', { fix: 'ssh', seen: v.last.fixes.ssh.seen })
      await kit.app('/tools/pq-local/fix', { fix: 'apple' })
      await kit.restart(() => { k.state({ macos: '26.3', defaults: { 'com.apple.network.tls': { AllowPQTLSFallback: { value: '1', type: 'boolean' } } } }) })
      const again = await until(async () => (await kit.api('/needs-you')).security?.[0], 15000, 200)
      ok(again && JSON.stringify(again.areas) === '["apple"]', 'the next update sets the fallback again: said, SSH (fixed) not', again)
      await kit.app('/tools/pq-local/fix', { fix: 'apple' })
      ok(!(await kit.api('/needs-you')).security.length, 'fixed again: a check finds it quantum-secure, and Needs You\'s word goes')
    })
  } finally { kit.stop() }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  servers.stop()
  fs.rmSync(DIR, { recursive: true, force: true })
}
process.exit(done().fail ? 1 : 0)
