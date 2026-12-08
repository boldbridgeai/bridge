// Stand-ins for the system programs Post-Quantum Check's This Computer runs (server/tools/pqlocal.js):
// ssh, curl, defaults, plutil, sw_vers and nscurl, each a script of this name in a test's bin folder
// (pqLocalBin in test/suites/tools-pq-local.mjs writes them), told apart by the name it's run as.
// What each says is in state.json beside it, and every run is written to calls.log there (its name,
// arguments and the names in its environment), so a test sees exactly what was run, and how. None of
// them ever reaches the network or reads anything outside the test's own folders.
//   ssh -V, -Q kex, -G [-F file] host (the config read as OpenSSH reads it: Host and Match all
//     blocks, Match exec (its command run as ssh runs it: through /bin/sh, its output to nowhere but
//     its errors to ssh's, and waited for), Include, the first KexAlgorithms with ^ + -, a bad option
//     or algorithm refused with ssh's own words, the first value of an option kept, -o's first), and
//     the keyless handshake with GitHub (state.github: reached or not, what it takes, what makes it
//     close the connection; a KnownHostsCommand run as ssh would, and CanonicalDomains taking it to
//     another name, as ssh would, unless -o says none and no);
//   curl -V; defaults read, read-type, delete and write (state.defaults, by domain or file);
//   plutil -extract … raw (an app's Info.plist); sw_vers -productVersion; nscurl --head (state.apple).
const fs = require('node:fs')
const path = require('node:path')

const dir = path.dirname(process.argv[1])
const name = path.basename(process.argv[1]).replace(/\.cjs$/, '')
const args = process.argv.slice(2)
const STATE = path.join(dir, 'state.json')
const state = JSON.parse(fs.readFileSync(STATE, 'utf8'))
fs.appendFileSync(path.join(dir, 'calls.log'), `${JSON.stringify({ name, args, env: Object.keys(process.env).sort(), home: process.env.HOME || null })}\n`)
const out = (s) => process.stdout.write(s)
const err = (s) => process.stderr.write(s)
const done = (code) => process.exit(code)

// ---------- ssh ----------
function ssh() {
  const s = state.ssh || {}
  const has = s.kex || ['curve25519-sha256', 'ecdh-sha2-nistp256', 'mlkem768x25519-sha256', 'sntrup761x25519-sha512', 'sntrup761x25519-sha512@openssh.com'] // private-ok: SSH key exchanges' names (OpenSSH's own), not an address
  const defaults = s.defaults || ['mlkem768x25519-sha256', 'curve25519-sha256', 'sntrup761x25519-sha512', 'ecdh-sha2-nistp256']
  if (args[0] === '-V') { err(`${s.version || 'OpenSSH_10.2p1'}, LibreSSL 3.3.6\n`); return done(0) }
  if (args[0] === '-Q' && args[1] === 'kex') { out(`${has.join('\n')}\n`); return done(0) }
  let F = null
  let G = false
  const o = {}
  const rest = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-F') F = args[++i]
    else if (args[i] === '-G') G = true
    else if (args[i] === '-o') { const [k, ...v] = args[++i].split('='); o[k.toLowerCase()] = v.join('=') } else if (/^-[vT]+$/.test(args[i])) { /* verbose, no tty */ } else rest.push(args[i])
  }
  const host = rest[0]
  const home = process.env.HOME
  const files = F ? [F] : [path.join(home, '.ssh', 'config'), s.system].filter((f) => f && fs.existsSync(f))
  let kex = null
  let user = null
  // Every other option: the first value kept, -o's before the files'.
  const first = { ...o }
  // Match exec: run through /bin/sh as ssh runs it (nothing in, its output to nowhere, its errors
  // to ssh's own), and waited for; it matches when it exits 0.
  const exec = (cmd) => require('node:child_process').spawnSync('/bin/sh', ['-c', cmd.replace(/%h/g, host)], { stdio: ['ignore', 'ignore', 'inherit'] }).status === 0
  // Read as OpenSSH reads it: each file in turn, the first value of each option kept.
  const read = (file, depth = 0) => {
    let text
    try { text = fs.readFileSync(file, 'utf8') } catch { if (file === F) { err(`Can't open user config file ${file}: No such file or directory\n`); done(255) } return }
    let active = true
    text.split(/\r?\n/).forEach((line, n) => {
      const m = /^\s*([A-Za-z]+)\s*[=\s]\s*(.*?)\s*$/.exec(line)
      if (!m || /^\s*#/.test(line)) return
      const key = m[1].toLowerCase()
      const val = m[2]
      if (key === 'host') { active = val.split(/\s+/).some((p) => new RegExp(`^${p.replace(/[.+]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i').test(host)); return }
      if (key === 'match') {
        const ex = /^(?:host\s+(\S+)\s+)?exec\s+(?:"([^"]*)"|(\S+))$/i.exec(val)
        active = ex ? (!ex[1] || ex[1] === host) && exec(ex[2] ?? ex[3]) : /^all$/i.test(val) || (new RegExp(`^host\\s+${host.replace(/\./g, '\\.')}$`, 'i').test(val))
        return
      }
      if (key === 'include') {
        for (const w of val.split(/\s+/)) {
          const p = w.replace(/^"|"$/g, '')
          const abs = p.startsWith('~') ? path.join(home, p.slice(1)) : path.isAbsolute(p) ? p : path.join(home, '.ssh', p)
          if (active) read(abs, depth + 1)
        }
        return
      }
      if ((s.bad || ['bogusoption']).includes(key)) { err(`${file}: line ${n + 1}: Bad configuration option: ${key}\n${file}: terminating, 1 bad configuration options\n`); done(255) }
      if (key === 'kexalgorithms') {
        const v = val.replace(/^"|"$/g, '')
        const op = /^[\^+-]/.test(v) ? v[0] : ''
        const list = (op ? v.slice(1) : v).split(',')
        if ((op === '^' && s.noCaret) || list.some((k) => !has.includes(k))) { err(`${file} line ${n + 1}: Bad SSH2 KexAlgorithms '${v}'.\n`); done(255) }
        if (active && !kex) kex = op === '^' ? [...list, ...defaults.filter((k) => !list.includes(k))] : op === '+' ? [...defaults, ...list.filter((k) => !defaults.includes(k))] : op === '-' ? defaults.filter((k) => !list.includes(k)) : list
      }
      if (key === 'user' && active && !user) user = val
      if (active && !(key in first)) first[key] = val.replace(/^"|"$/g, '')
    })
  }
  for (const f of files) read(f)
  kex ||= defaults
  if (G) {
    out(`host ${host}\nhostname ${host}\nuser ${user || 'tester'}\nport 22\nkexalgorithms ${kex.join(',')}\nciphers chacha20-poly1305@openssh.com\n`) // private-ok: a cipher's name (OpenSSH's own), not an address
    return done(0)
  }
  // The handshake with GitHub: as its server would answer one with no key.
  const g = state.github || {}
  // (CanonicalDomains: a name with one dot tried in each of them first, as ssh does.)
  const canon = /^(yes|always)$/i.test(first.canonicalizehostname || '') && first.canonicaldomains ? `${first.hostname || host}.${first.canonicaldomains.split(/[\s,]+/)[0]}` : null
  if (canon) fs.appendFileSync(path.join(dir, 'calls.log'), `${JSON.stringify({ name: 'ssh-canonical', args: [canon], env: [], home: null })}\n`)
  if (first.knownhostscommand && first.knownhostscommand !== 'none') {
    const [cmd, ...rest] = first.knownhostscommand.split(/\s+/)
    require('node:child_process').spawnSync(cmd, rest, { stdio: ['ignore', 'pipe', 'inherit'] })
  }
  if (canon || o.hostname !== 'github.com' || host !== 'github.com') { err(`ssh: only github.com in this test${canon ? ` (asked for ${canon})` : ''}\n`); return done(255) }
  if (!g.reach) { err('debug1: Connecting to github.com [140.82.112.3] port 22.\nssh: connect to host github.com port 22: Operation timed out\n'); return done(255) }
  const takes = g.kex || ['mlkem768x25519-sha256', 'sntrup761x25519-sha512', 'curve25519-sha256', 'ecdh-sha2-nistp256']
  const alg = kex.find((k) => takes.includes(k))
  if (!alg) { err('Unable to negotiate with 140.82.112.3 port 22: no matching key exchange method found.\n'); return done(255) }
  err(`debug1: Connecting to github.com [140.82.112.3] port 22.\ndebug1: Remote protocol version 2.0, remote software version babeld-1\ndebug1: kex: algorithm: ${alg}\n`)
  if ((g.closes || []).includes(alg)) { err('Connection closed by 140.82.112.3 port 22\n'); return done(255) }
  err('debug1: SSH2_MSG_NEWKEYS received\ndebug1: Authentications that can continue: publickey\ndebug1: No more authentication methods to try.\ngit@github.com: Permission denied (publickey).\n') // private-ok: what GitHub's SSH server says to a key it won't take, not an address
  return done(255)
}

// ---------- defaults ----------
function defaults() {
  const d = (state.defaults ||= {})
  const [verb, where, key, kind, value] = args
  const save = () => fs.writeFileSync(STATE, JSON.stringify(state, null, 1))
  const have = d[where]?.[key]
  const none = () => { err(`\nThe domain/default pair of (${where}, ${key}) does not exist\n`); done(1) }
  if (verb === 'read') { if (!have) return none(); out(`${have.value}\n`); return done(0) }
  if (verb === 'read-type') { if (!have) return none(); out(`Type is ${have.type}\n`); return done(0) }
  if (verb === 'delete') { if (!have) return none(); if (state.deleteFails) { err('Could not write domain\n'); return done(1) } if (!state.deleteKeeps) delete d[where][key]; save(); return done(0) }
  if (verb === 'write') {
    const type = { '-bool': 'boolean', '-int': 'integer', '-float': 'float', '-string': 'string' }[kind]
    if (!type) { err('bad kind\n'); return done(1) }
    d[where] ||= {}
    d[where][key] = { value: type === 'boolean' ? (/^(true|yes|1)$/i.test(value) ? '1' : '0') : value, type }
    save()
    return done(0)
  }
  err('Command line interface to a user\'s defaults.\n')
  return done(1)
}

if (name === 'ssh') ssh()
else if (name === 'defaults') defaults()
else if (name === 'curl') {
  if (args[0] === '-V') { out(`${state.curl || 'curl 8.7.1 (x86_64-apple-darwin25.0) libcurl/8.7.1 (SecureTransport) LibreSSL/3.3.6 zlib/1.2.12'}\nRelease-Date: 2024-03-27\n`); done(0) }
  err('curl: nothing but -V in this test\n')
  done(2)
} else if (name === 'plutil') {
  // -extract CFBundleShortVersionString raw -o - <Info.plist>
  const file = args.at(-1)
  let text = ''
  try { text = fs.readFileSync(file, 'utf8') } catch { err(`${file}: file does not exist\n`); done(1) }
  const m = new RegExp(`<key>${args[1]}</key>\\s*<string>([^<]*)</string>`).exec(text)
  if (!m) { err(`${file}: Could not extract value\n`); done(1) }
  out(`${m[1]}\n`)
  done(0)
} else if (name === 'sw_vers') {
  out(`${state.macos || '26.1'}\n`)
  done(0)
} else if (name === 'nscurl') {
  // Apple's networking asking GitHub for headers: fails where the test says it would without the fallback.
  const a = state.apple || {}
  const fallback = state.defaults?.['com.apple.network.tls']?.AllowPQTLSFallback
  if (args.at(-1) !== 'https://github.com/') { err('nscurl: only github.com in this test\n'); done(0) }
  if (!a.reach || (a.needsFallback && !fallback)) { err('Load failed with error: Error Domain=NSURLErrorDomain Code=-1200 "An SSL error has occurred"\n'); done(0) }
  out('HTTP/2 200\ncontent-type: text/html\n\n')
  done(0)
} else {
  err(`no stand-in for ${name}\n`)
  done(127)
}
