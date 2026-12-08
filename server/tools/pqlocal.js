// Post-Quantum Check's This Computer (src/components/tools/SecurityLocal.jsx), beside A Website
// (security.js): where this computer still starts with classical key exchange, from Quantum Guard's
// six checks (an open-source Mac app, Apache License 2.0: NOTICE), and the two it fixes cleanly.
//
// Six checks, read-only, each on its own (one that fails or takes too long says so in its row and
// holds up none of the others):
//   - SSH: what `ssh -G` says it offers first, for github.com and each host your ~/.ssh/config names;
//   - Terminal's curl: the first one on your login shell's PATH (the one Bridge AI already knows for
//     agents: agents.js loginPath), and the TLS it was built with, read from where it's installed;
//   - Git over HTTPS: a Mac's Git uses Apple's TLS for it, so whether your global Git config sends
//     GitHub, GitLab and Bitbucket over SSH instead (url.<ssh>.insteadOf);
//   - this computer's own SSH server (Remote Login): the key exchanges it offers, asked on 127.0.0.1;
//   - Apple's apps and Safari: macOS 26 or later, and AllowPQTLSFallback in com.apple.network.tls,
//     wherever it's set (a profile, you, the whole Mac);
//   - the browsers: Chrome, Edge, Brave and Firefox, by version and the setting that turns it off.
// SSH's on every computer; the other five are a Mac's, hidden elsewhere (hidden: the screen says why).
//
// Two fixes, each shown first, each only from this computer's own window (index.js: never a phone, a
// program with the key, MCP, Terminal, Chief of Staff or an agent):
//   - SSH: a marked Match all block at the end of ~/.ssh/config, KexAlgorithms ^ the post-quantum
//     ones this ssh has, so it offers them first and a host's own line still wins. Checked with
//     `ssh -G` before it's saved, a backup only you can read first (in Bridge AI's own folder), saved
//     beside the file and renamed over it (through a link to where it really is) only while it's
//     still the file you saw and yours, every byte but the block's as it was, tested against GitHub
//     before and after with no keys sent (no key, no agent, no password, no known_hosts written), and
//     put back by itself if GitHub stopped connecting. Undo puts the file back byte for byte while
//     it's as the fix left it, or takes out only the marked block once you've changed the file since
//     (never once you've changed the block's own lines: that's left to you).
//   - Apple's fallback switch: cleared where you set it (`defaults delete`), never where a profile or
//     the whole Mac does (it says who). The value it had kept first, Apple's own networking (nscurl)
//     tested against GitHub before and after, the value put back by itself if GitHub stopped
//     connecting, and Undo writes it back.
// Nothing else is ever written: never your keys, known_hosts, a shell profile or Git's config.
// Installing Homebrew's curl and moving Git remotes to SSH are steps to copy (the screen's).
//
// It checks again after a macOS or SSH update (a version that changed since the last check, looked at
// as Bridge AI starts and every few hours), once you've checked here at all, and when an area that
// was quantum-secure isn't any more, Needs You says so (needs()) until a check says it is again. That
// check, made with nobody asking, never runs a command of yours: where your SSH config (or the
// system's) has a Match exec, SSH waits for you to check it.
//
// Only system programs run (/usr/bin/ssh, curl -V, defaults, plutil, sw_vers, nscurl; Windows' own
// ssh.exe), by their absolute path, with fixed arguments, never through a shell, each with a short
// time and an environment of its own with nothing of Bridge AI's or yours in it (no SSH agent); a
// time that runs out ends it and whatever it started. (ssh -G reads your config as ssh always does,
// so a `Match exec` in it runs as it would for ssh, in a check you start.)
//
// Tests: BRIDGE_TEST_PQ_LOCAL names a JSON file: bin (the folder the stand-ins for those programs are
// in, by the same names), os (darwin, linux, win32), darwin (macOS's Darwin version), sshSystem (the
// system's ssh_config), path (Terminal's PATH), brew (Homebrew's folders), apps (where apps are),
// managed and library (/Library/Managed Preferences and /Library/Preferences), git (where a Git may
// be), sshd (the port 127.0.0.1:22 is instead, or null: nothing listens) and ms (shorter times).
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { kexOf, SSH_PQ } from './security.js'
import { why } from './why.js'

// What the server gives it (index.js): Bridge AI's data folder and Terminal's PATH (path: the one
// agents.js loginPath found as Bridge AI started; this computer's own PATH until then). A test gives
// its own, and a home.
let deps = {}
export function configure(d) { deps = { ...deps, ...d } }
const HOME = () => deps.home?.() || os.homedir()
const DATA = () => deps.data?.() || path.join(HOME(), '.bridge-ai')
const STATE = () => path.join(DATA(), 'pq-local.json')
const BACKUPS = () => path.join(DATA(), 'pq-backups')

function standIn() {
  const f = process.env.BRIDGE_TEST_PQ_LOCAL
  if (!f) return null
  try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return {} }
}
const ms = (t, k, d) => Number(t?.ms?.[k]) || d
const OS = (t) => t?.os || process.platform
export const platformOf = (t = standIn()) => (OS(t) === 'darwin' ? 'mac' : OS(t) === 'win32' ? 'windows' : 'linux')
const darwin = (t) => (t?.darwin != null ? Number(t.darwin) : OS(t) === 'darwin' ? Number(os.release().split('.')[0]) || 0 : 0)
// ~ for your home folder, as a path is shown.
const tilde = (p) => { const h = HOME(); return p === h ? '~' : p.startsWith(h + path.sep) ? `~${p.slice(h.length)}` : p }
// What a program said, as it's shown: printable, one line, cut short.
const plain = (s, n = 200) => String(s || '').split(/\r?\n/).map((l) => l.trim()).find(Boolean)?.replace(/[^\x20-\x7e]/g, '').slice(0, n) || null
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex')

// ---------- System programs ----------
// Each by its absolute path (a test's stand-ins are in its bin, by the same names).
const SYSTEM_SSH = { darwin: '/usr/bin/ssh', linux: '/usr/bin/ssh', win32: path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe') }
const progOf = (t, name) => (t?.bin ? path.join(t.bin, name) : name === 'ssh' ? (SYSTEM_SSH[OS(t)] || '/usr/bin/ssh') : `/usr/bin/${name}`)
// An environment of its own: the system's folders and your home, nothing of Bridge AI's, no SSH agent.
function plainEnv(t) {
  if (OS(t) === 'win32' && !t) {
    const root = process.env.SystemRoot || 'C:\\Windows'
    return { SystemRoot: root, PATH: `${root}\\System32;${root}`, USERPROFILE: HOME(), HOMEDRIVE: process.env.HOMEDRIVE || '', HOMEPATH: process.env.HOMEPATH || '', ProgramData: process.env.ProgramData || 'C:\\ProgramData', TEMP: os.tmpdir(), TMP: os.tmpdir() }
  }
  return { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: HOME(), TMPDIR: os.tmpdir(), LANG: 'C', LC_ALL: 'C' }
}
// One run: { code, out, err, missing (no such program), late (its time ran out) }. Never a shell, never
// stdin, its output read only so far. Over when its time runs out, or once it has ended, even while
// something it started still holds its output open (a Match exec's command, which ssh waits for): off
// Windows it runs in a process group of its own, and a time that runs out ends the whole group.
export function run(t, name, args, { timeout = 8000 } = {}) {
  return new Promise((ok) => {
    let p
    const group = process.platform !== 'win32'
    try { p = spawn(progOf(t, name), args, { shell: false, windowsHide: true, detached: group, env: plainEnv(t), cwd: os.tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] }) } catch { return ok({ code: null, out: '', err: '', missing: true }) }
    let out = ''
    let err = ''
    let over = false
    let exited = false
    let drain = null
    const most = 512 * 1024
    const end = (r) => {
      if (over) return
      over = true
      clearTimeout(tm)
      clearTimeout(drain)
      p.stdout.destroy()
      p.stderr.destroy()
      ok(r)
    }
    p.stdout.on('data', (b) => { if (out.length < most) out += b })
    p.stderr.on('data', (b) => { if (err.length < most) err += b })
    const tm = setTimeout(() => {
      // (The group only while the program it's named after hasn't ended: its number is still its own.)
      if (!exited) { try { if (group && p.pid) process.kill(-p.pid, 'SIGKILL'); else p.kill('SIGKILL') } catch { p.kill('SIGKILL') } }
      end({ code: null, out, err, late: true })
    }, ms(t, 'run', timeout))
    p.on('error', (e) => end({ code: null, out, err, missing: e.code === 'ENOENT' || e.code === 'EACCES' }))
    p.on('exit', (code) => { exited = true; drain = setTimeout(() => end({ code, out, err, late: false }), 250) })
    p.on('close', (code) => end({ code, out, err, late: false }))
  })
}
const exists = (p) => fsp.access(p).then(() => true, () => false)

// ---------- SSH ----------
// The post-quantum key exchanges the block offers first, in this order, as this ssh has them.
const PQ_ORDER = ['mlkem768x25519-sha256', 'sntrup761x25519-sha512', 'sntrup761x25519-sha512@openssh.com'] // private-ok: SSH key exchanges' names (OpenSSH's own), not an address
export const isPq = (k) => SSH_PQ.includes(k)
// The block, marked at both ends so it can be found and taken out (by Undo, or by you).
export const MARK_START = '# Added by Bridge AI (Post-Quantum Check): SSH offers post-quantum key exchange first. Undo it there, or delete these lines.'
export const MARK_END = '# End of what Bridge AI added.'
export const blockOf = (algs) => [MARK_START, 'Match all', `  KexAlgorithms ^${algs.join(',')}`, MARK_END]
// Where the block is in the file's lines: [first, last], or null.
const blockAt = (lines) => {
  const a = lines.findIndex((l) => l.replace(/\r$/, '') === MARK_START)
  const b = a < 0 ? -1 : lines.findIndex((l, i) => i > a && l.replace(/\r$/, '') === MARK_END)
  return a < 0 || b < 0 ? null : [a, b]
}
export const hasBlock = (text) => !!blockAt(String(text).split('\n'))
// The file with the block at its end (a blank line before it), and without it again (the blank line
// before it going too).
export function withBlock(text, algs) {
  // (In the line endings the file has: Windows' \r\n where it uses them.)
  const nl = /\r\n/.test(text) ? '\r\n' : '\n'
  const sep = !text ? '' : text.endsWith(nl + nl) ? '' : text.endsWith(nl) ? nl : nl + nl
  return `${text}${sep}${blockOf(algs).join(nl)}${nl}`
}
export function withoutBlock(text) {
  const lines = String(text).split('\n')
  const at = blockAt(lines)
  if (!at) return text
  const from = at[0] > 0 && !lines[at[0] - 1].trim() ? at[0] - 1 : at[0]
  return [...lines.slice(0, from), ...lines.slice(at[1] + 1)].join('\n')
}

const configPath = () => path.join(HOME(), '.ssh', 'config')
const MOST_CONFIG = 1024 * 1024
// The file's text, byte for byte: read and written as Latin-1, so every byte (UTF-8 or not) comes
// back as it was and only the block changes.
const BYTES = 'latin1'
const bytesOf = (text) => (typeof text === 'string' ? Buffer.from(text, BYTES) : text)
const mine = (st) => !(st?.uid != null && process.getuid && st.uid !== process.getuid())
// ~/.ssh/config as it is now: where it really is (through a link), its bytes and their hash.
async function configNow() {
  const file = configPath()
  const lst = await fsp.lstat(file).catch(() => null)
  if (!lst) return { file, real: file, exists: false, text: '', hash: 'none', mode: 0o600, link: false }
  let real = file
  try { real = await fsp.realpath(file) } catch { throw why('~/.ssh/config is a link to a file that isn\'t there.', 'Fix the link, or take it out, and check again.') }
  const st = await fsp.stat(real).catch(() => null)
  if (!st?.isFile()) throw why('~/.ssh/config isn\'t a file.', null)
  if (st.size > MOST_CONFIG) throw why('~/.ssh/config is too big to check.', null)
  const bytes = await fsp.readFile(real).catch(() => { throw why('~/.ssh/config couldn\'t be read.', 'Check that it belongs to you, and check again.') })
  return { file, real, exists: true, bytes, text: bytes.toString(BYTES), hash: sha(bytes), mode: st.mode & 0o777, uid: st.uid, link: lst.isSymbolicLink() }
}
// The texts of your config and the files it includes, as ssh finds them (a relative path in ~/.ssh,
// * and ? in a file's name), 10 files at most, each under 1 MB (more: the list says so, more).
const MOST_FILES = 10
// A name matched against an Include's * and ?, in one pass (never a RegExp of the pattern: one with
// many stars would hold the server while it backtracks).
export function globHit(pat, name) {
  let p = 0
  let n = 0
  let star = -1
  let mark = 0
  while (n < name.length) {
    if (p < pat.length && (pat[p] === '?' || pat[p] === name[n])) { p++; n++ } else if (p < pat.length && pat[p] === '*') { star = p++; mark = n } else if (star >= 0) { p = star + 1; n = ++mark } else return false
  }
  while (pat[p] === '*') p++
  return p === pat.length
}
async function textsOf(text) {
  const files = [text]
  const seen = new Set()
  const sshDir = path.join(HOME(), '.ssh')
  for (let i = 0; i < files.length; i++) {
    for (const line of files[i].split(/\r?\n/)) {
      const m = /^\s*include\s*[=\s]\s*(.+?)\s*$/i.exec(line)
      if (!m) continue
      for (const w of m[1].split(/\s+/).map((x) => x.replace(/^"|"$/g, ''))) {
        const abs = w.startsWith('~') ? path.join(HOME(), w.slice(1)) : path.isAbsolute(w) ? w : path.join(sshDir, w)
        const dir = path.dirname(abs)
        const base = path.basename(abs)
        const names = /[*?]/.test(base) ? (await fsp.readdir(dir).catch(() => [])).filter((n) => globHit(base, n)).sort() : [base]
        for (const n of names.slice(0, 10)) {
          if (files.length >= MOST_FILES) return Object.assign(files, { more: true })
          const f = path.join(dir, n)
          if (seen.has(f)) continue
          seen.add(f)
          const st = await fsp.stat(f).catch(() => null)
          if (st?.isFile() && st.size < MOST_CONFIG) files.push(await fsp.readFile(f, 'utf8').catch(() => ''))
        }
      }
    }
  }
  return files
}
// The hosts your config names (Host lines, in it and the files it includes), each a name, not a
// pattern: what `ssh -G` is asked about besides github.com.
const MOST_HOSTS = 12
function hostsOf(texts) {
  const out = []
  for (const text of texts) {
    for (const line of text.split(/\r?\n/)) {
      const m = /^\s*host\s*[=\s]\s*(.+?)\s*$/i.exec(line)
      if (!m) continue
      // (A name only: never one ssh could take for an option, as "-F…" would be.)
      for (const h of m[1].split(/\s+/).map((w) => w.replace(/^"|"$/g, ''))) if (/^\w[\w.-]{0,99}$/.test(h) && !out.includes(h)) out.push(h)
    }
  }
  return out.filter((h) => h.toLowerCase() !== 'github.com').slice(0, MOST_HOSTS)
}
// Whether reading them runs a command of yours (Match exec: ssh -G runs it, as ssh does), or may (a
// file past the 10 read).
export const runsCommands = (texts) => !!texts.more || texts.some((x) => /^\s*match\b[^\n#]*\bexec\b/im.test(x))
const SYSTEM_CONFIG = (t) => t?.sshSystem || '/etc/ssh/ssh_config'
// What ssh -G says it offers, in order, for a host: { kex } or { said } (its words, when it can't
// read the config, with your home as ~). config: a file of its own to read instead (-F), as a fix is
// checked before it's saved; mine: those of its files to name as ~/.ssh/config, the one they stand for.
async function kexFor(t, host, config = null, mine = []) {
  const r = await run(t, 'ssh', [...(config ? ['-F', config] : []), '-G', host])
  if (r.missing) return { missing: true }
  if (r.late) return { said: 'It took too long: a command your configuration runs (Match exec) may be waiting.' }
  const line = r.out.split(/\r?\n/).find((l) => /^kexalgorithms\s/i.test(l))
  const shown = (x) => { let w = String(x || ''); for (const f of mine) w = w.split(f).join('~/.ssh/config'); return plain(w.split(HOME()).join('~')) }
  if (r.code !== 0 || !line) return { said: shown(r.err) || shown(r.out) || 'ssh couldn\'t read its configuration.' }
  return { kex: line.trim().split(/\s+/)[1].split(',').filter((k) => /^[\x21-\x7e]{1,64}$/.test(k)) }
}
// This ssh: whether it's here, its version, and the post-quantum key exchanges it has.
async function sshOf(t) {
  const v = await run(t, 'ssh', ['-V'])
  if (v.missing) return { have: false }
  const version = /OpenSSH[^\s,]*/.exec(`${v.err} ${v.out}`)?.[0]?.slice(0, 40) || null
  const q = await run(t, 'ssh', ['-Q', 'kex'])
  const has = q.out.split(/\r?\n/).map((s) => s.trim())
  return { have: true, version, pq: PQ_ORDER.filter((k) => has.includes(k)) }
}
// A file the fix would save, checked with ssh -G before it is: the system's config after it, as ssh
// reads them (on Windows, the file alone). In a folder of Bridge AI's own, gone after. { kex } or { said }.
async function checked(t, text, host = 'github.com') {
  const dir = path.join(DATA(), 'pq-tmp')
  await fsp.mkdir(dir, { recursive: true, mode: 0o700 })
  const id = crypto.randomBytes(6).toString('hex')
  const file = path.join(dir, `config-${id}`)
  const wrap = path.join(dir, `wrap-${id}`)
  try {
    try {
      // (What a check stopped midway left here is let go first: a copy of your config.)
      for (const n of await fsp.readdir(dir)) if (/^(config|wrap)-[0-9a-f]+$/.test(n)) await fsp.rm(path.join(dir, n), { force: true })
      await fsp.writeFile(file, bytesOf(text), { mode: 0o600, flag: 'wx' })
      if (OS(t) !== 'win32') await fsp.writeFile(wrap, `Include "${file}"\nInclude "${SYSTEM_CONFIG(t)}"\n`, { mode: 0o600, flag: 'wx' })
    } catch { throw why('Bridge AI couldn\'t write in its own folder to check the change first, so nothing was changed.', 'Check that the disk has room, then try again.') }
    if (OS(t) === 'win32') return await kexFor(t, host, file, [file])
    return await kexFor(t, host, wrap, [file, wrap])
  } finally {
    await fsp.rm(file, { force: true })
    await fsp.rm(wrap, { force: true })
  }
}
// A handshake with GitHub's SSH server and nothing more: no key, no agent, no password, nothing
// forwarded, no proxy, known_hosts neither read nor written (nor a KnownHostsCommand of yours run), and
// GitHub's own name (never one CanonicalDomains makes of it). Key exchange done is all it asks
// ("Permission denied" after it is the answer it expects). { ok, kex, why }.
const NO_FILE = (t) => (OS(t) === 'win32' && !t ? 'NUL' : '/dev/null')
export const probeArgs = (t) => ['-v', '-T',
  ...['BatchMode=yes', 'PubkeyAuthentication=no', 'PasswordAuthentication=no', 'KbdInteractiveAuthentication=no', 'GSSAPIAuthentication=no', 'HostbasedAuthentication=no',
    'IdentitiesOnly=yes', 'IdentityAgent=none', 'PKCS11Provider=none', 'AddKeysToAgent=no', 'ForwardAgent=no', 'ForwardX11=no', 'ClearAllForwardings=yes',
    'ControlMaster=no', 'ControlPath=none', 'ProxyCommand=none', 'ProxyJump=none', 'PermitLocalCommand=no', 'KnownHostsCommand=none', 'CanonicalizeHostname=no',
    `UserKnownHostsFile=${NO_FILE(t)}`, `GlobalKnownHostsFile=${NO_FILE(t)}`, 'StrictHostKeyChecking=no', 'UpdateHostKeys=no', 'CheckHostIP=no', 'VerifyHostKeyDNS=no',
    'ConnectTimeout=8', 'ConnectionAttempts=1', 'Hostname=github.com', 'Port=22', 'User=git'].flatMap((o) => ['-o', o]),
  'github.com']
export async function probeSsh(t) {
  const r = await run(t, 'ssh', probeArgs(t), { timeout: 20_000 })
  const s = `${r.err}\n${r.out}`
  const kex = /kex: algorithm: (\S+)/.exec(s)?.[1]
  const ok = /SSH2_MSG_NEWKEYS received|Authentications that can continue|Permission denied \(/.test(s)
  const said = ok ? null : r.late ? 'timeout' : /Could not resolve hostname|nodename nor servname|Name or service not known/i.test(s) ? 'offline'
    : /timed out/i.test(s) ? 'timeout' : /Connection refused/i.test(s) ? 'refused' : /no matching key exchange/i.test(s) ? 'kex' : 'closed'
  return { ok, kex: kex && /^[\x21-\x7e]{1,64}$/.test(kex) ? kex : null, why: said }
}

// alone: a check made by itself (after an update, nobody asking), which never runs a command of yours:
// when your config or the system's would (Match exec), SSH waits for you to check (code exec).
async function checkSsh(t, { alone = false } = {}) {
  const ssh = await sshOf(t)
  if (!ssh.have) return { id: 'ssh', state: 'na', code: 'none' }
  const cfg = await configNow().catch((e) => ({ error: e }))
  const where = tilde(configPath())
  if (cfg.error) return { id: 'ssh', state: 'error', code: 'error', where, said: cfg.error.message }
  const texts = await textsOf(cfg.text)
  if (alone && (runsCommands(texts) || runsCommands(await textsOf(await fsp.readFile(SYSTEM_CONFIG(t), 'utf8').catch(() => ''))))) return { id: 'ssh', state: 'na', code: 'exec', where, version: ssh.version }
  const now = await kexFor(t, 'github.com')
  if (now.missing) return { id: 'ssh', state: 'na', code: 'none' }
  if (now.said) return { id: 'ssh', state: 'error', code: 'error', where, said: now.said, version: ssh.version }
  const first = now.kex[0] || null
  // Each host your config names: those that still offer classical first (their own KexAlgorithms).
  const hosts = hostsOf(texts)
  const classical = []
  for (const h of hosts) { const k = await kexFor(t, h); if (k.kex && !isPq(k.kex[0])) classical.push(h) }
  const base = { id: 'ssh', where, first, version: ssh.version, ours: hasBlock(cfg.text), hosts: hosts.length, classical: classical.slice(0, 6) }
  if (isPq(first)) return { ...base, state: classical.length ? 'warn' : 'good', code: 'pq' }
  if (!ssh.pq.length) return { ...base, state: 'bad', code: 'old' }
  if (base.ours) return { ...base, state: 'bad', code: 'ours' }
  // (A file of someone else's, as one made with sudo is: never changed here.)
  if (cfg.exists && !mine(cfg)) return { ...base, state: 'bad', code: 'owner' }
  // The fix as it would be saved, checked with ssh -G before it's offered.
  const text = withBlock(cfg.text, ssh.pq)
  const would = await checked(t, text)
  if (would.said) return { ...base, state: 'bad', code: 'refused', said: would.said }
  if (!isPq(would.kex[0])) {
    // A KexAlgorithms line of your own comes first, so the block would change nothing.
    const own = cfg.text.split(/\r?\n/).find((l) => /^\s*KexAlgorithms\s*[=\s]/i.test(l))
    return { ...base, state: 'bad', code: 'own', line: plain(own, 160) }
  }
  return { ...base, state: 'bad', code: 'classical', fix: { id: 'ssh', file: where, adds: cfg.exists ? 'end' : 'new', lines: blockOf(ssh.pq), seen: cfg.hash, link: cfg.link ? tilde(cfg.real) : null } }
}

// ---------- Terminal's curl ----------
const BREW = (t) => t?.brew || ['/opt/homebrew', '/usr/local']
const vNum = (v) => String(v || '').split(/[._-]/).map((x) => Number.parseInt(x, 10) || 0)
const atLeast = (v, want) => { const a = vNum(v); const b = vNum(want); for (let i = 0; i < b.length; i++) { if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i] } return true }
// The version a Homebrew formula's opt link leads to (…/Cellar/<name>/<version>).
const kegOf = async (prefix, name) => { const r = await fsp.realpath(path.join(prefix, 'opt', name)).catch(() => null); return r && /\/Cellar\/[^/]+\/([\w.-]{1,30})$/.exec(r.replace(/\\/g, '/'))?.[1] ? { at: r, version: /\/Cellar\/[^/]+\/([\w.-]{1,30})$/.exec(r.replace(/\\/g, '/'))[1] } : null }
async function checkCurl(t) {
  const dirs = t?.path || String((deps.path ? await deps.path().catch(() => null) : null) || process.env.PATH || '').split(path.delimiter)
  let found = null
  for (const d of dirs) {
    if (!d) continue
    const p = path.join(d, 'curl')
    const st = await fsp.stat(p).catch(() => null)
    if (st?.isFile() && st.mode & 0o111) { found = p; break }
  }
  const prefix = (await Promise.all(BREW(t).map(async (p) => ((await exists(path.join(p, 'bin', 'brew'))) ? p : null)))).find(Boolean) || null
  const realPrefix = prefix ? await fsp.realpath(prefix).catch(() => prefix) : null
  const brewCurl = prefix ? await kegOf(prefix, 'curl') : null
  // (Where Homebrew goes once it's installed: /opt/homebrew on Apple silicon, /usr/local on Intel.)
  const brew = { have: !!prefix, prefix: prefix || t?.brew?.[0] || (os.arch() === 'x64' ? '/usr/local' : '/opt/homebrew'), curl: !!brewCurl }
  const shell = path.basename(t?.shell || os.userInfo().shell || '')
  const base = { id: 'curl', brew, shell: ['zsh', 'bash', 'fish'].includes(shell) ? shell : 'other' }
  if (!found) return { ...base, state: 'na', code: 'none' }
  const real = await fsp.realpath(found).catch(() => found)
  const system = progOf(t, 'curl')
  if (real === system || found === system || real === await fsp.realpath(system).catch(() => null)) {
    // macOS's own: its TLS, as curl -V says it (LibreSSL before 4.1, and Secure Transport, are classical).
    const v = await run(t, 'curl', ['-V'])
    const lib = /\b(LibreSSL|OpenSSL|BoringSSL)\/([\d.]+[a-z]?)/.exec(v.out) || /\b(SecureTransport)\b()/.exec(v.out)
    const ssl = lib ? `${lib[1]}${lib[2] ? ` ${lib[2]}` : ''}` : null
    const pq = lib && ((lib[1] === 'OpenSSL' && atLeast(lib[2], '3.5')) || (lib[1] === 'LibreSSL' && atLeast(lib[2], '4.1')) || lib[1] === 'BoringSSL')
    return { ...base, where: tilde(found), state: pq ? 'good' : 'bad', code: 'apple', ssl, version: /^curl ([\d.]+)/.exec(v.out)?.[1] || null }
  }
  const from = prefix && [prefix, realPrefix].flatMap((x) => [path.join(x, 'Cellar', 'curl') + path.sep, path.join(x, 'opt', 'curl') + path.sep]).some((p) => real.startsWith(p) || found.startsWith(p))
  if (from && brewCurl) {
    // Homebrew's: built with its OpenSSL 3, which offers X25519MLKEM768 first from 3.5.
    const ssl = await kegOf(prefix, 'openssl@3')
    return { ...base, where: tilde(found), state: ssl && atLeast(ssl.version, '3.5') ? 'good' : 'bad', code: 'brew', version: brewCurl.version, ssl: ssl ? `OpenSSL ${ssl.version}` : null }
  }
  return { ...base, where: tilde(found), state: 'na', code: 'other' }
}

// ---------- Git over HTTPS ----------
// Where a Git may be: Apple's (the command line developer tools, or Xcode's) and Homebrew's.
const GITS = (t) => t?.git || ['/Library/Developer/CommandLineTools/usr/bin/git', '/Applications/Xcode.app/Contents/Developer/usr/bin/git', ...BREW(t).map((p) => path.join(p, 'bin', 'git'))]
export const GIT_HOSTS = ['github.com', 'gitlab.com', 'bitbucket.org']
// The hosts your global Git config sends over SSH instead of HTTPS (url."git@host:".insteadOf
// "https://host/"), read from its two files as Git does (never run).
export function overSsh(text) {
  const out = new Set()
  let base = null
  for (const line of String(text || '').split(/\r?\n/)) {
    const sec = /^\s*\[\s*url\s+"([^"]+)"\s*\]/i.exec(line)
    if (sec) { base = sec[1]; continue }
    if (/^\s*\[/.test(line)) { base = null; continue }
    const m = /^\s*insteadof\s*=\s*"?([^"#;]+?)"?\s*(?:[#;].*)?$/i.exec(line)
    if (!m || !base) continue
    // (Its HTTPS address's host, as written there: compared, never reached.)
    const from = /^https:\/\/([\w.-]+)\/?$/i.exec(m[1])?.[1]?.toLowerCase()
    for (const h of GIT_HOSTS) {
      const ssh = base === `git@${h}:` || base === `ssh://git@${h}/` || base === `git@${h}:/`
      if (ssh && from === h) out.add(h)
    }
  }
  return [...out]
}
async function checkGit(t, ssh) {
  const git = (await Promise.all(GITS(t).map((p) => exists(p)))).some(Boolean)
  if (!git) return { id: 'git', state: 'na', code: 'none' }
  const read = (f) => fsp.readFile(f, 'utf8').catch(() => '')
  const text = `${await read(path.join(HOME(), '.gitconfig'))}\n${await read(path.join(HOME(), '.config', 'git', 'config'))}`
  const hosts = overSsh(text)
  const sshPq = ssh?.code === 'pq'
  if (hosts.length) return { id: 'git', state: sshPq ? 'good' : 'warn', code: 'ssh', where: hosts.join(', '), hosts, sshPq }
  return { id: 'git', state: 'warn', code: 'https', where: 'github.com', sshPq }
}

// ---------- This computer's SSH server ----------
// Remote Login: what an SSH server here offers, asked on 127.0.0.1:22 for its first words and its
// key exchanges, as A Website asks one (nothing else sent, no login).
function checkSshd(t) {
  const port = t ? t.sshd : 22
  if (t && port == null) return Promise.resolve({ id: 'sshd', state: 'good', code: 'off', where: 'Remote Login' })
  return new Promise((ok) => {
    const s = net.connect({ host: '127.0.0.1', port: Number(port) })
    let buf = Buffer.alloc(0)
    let line = null
    let over = false
    const end = (r) => { if (over) return; over = true; clearTimeout(tm); s.destroy(); ok({ id: 'sshd', where: 'Remote Login', ...r }) }
    const tm = setTimeout(() => end(line ? { state: 'na', code: 'unread' } : { state: 'na', code: 'silent' }), ms(t, 'sshd', 4000))
    s.on('error', (e) => end(e.code === 'ECONNREFUSED' ? { state: 'good', code: 'off' } : { state: 'na', code: 'unread' }))
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d])
      if (buf.length > 40000) return end({ state: 'na', code: 'unread' })
      if (!line) {
        const m = /(^|\n)(SSH-[^\r\n]*)\r?\n/.exec(buf.toString('latin1'))
        if (!m) return undefined
        line = m[2]
        if (!/^SSH-(2\.0|1\.99)-/.test(line)) return end({ state: 'na', code: 'unread' })
        buf = buf.subarray(m.index + m[0].length)
        s.write('SSH-2.0-BridgeAI\r\n')
      }
      if (buf.length < 5) return undefined
      const n = buf.readUInt32BE(0)
      if (n > 35000 || n < 2) return end({ state: 'na', code: 'unread' })
      if (buf.length < 4 + n) return undefined
      const kex = kexOf(buf.subarray(4, 4 + n))
      if (!kex) return end({ state: 'na', code: 'unread' })
      const software = /^[\x21-\x7e]{1,40}/.exec(line.split('-').slice(2).join('-'))?.[0] || null
      const pq = PQ_ORDER.find((k) => kex.includes(k)) || kex.find((k) => isPq(k)) || null
      return end(pq ? { state: 'good', code: 'pq', group: pq, software } : { state: 'bad', code: 'classical', group: kex.find((k) => !/^(ext-info|kex-strict)/.test(k)) || null, software })
    })
  })
}

// ---------- Apple's apps and Safari ----------
export const TLS_DOMAIN = 'com.apple.network.tls'
export const TLS_KEY = 'AllowPQTLSFallback'
const MANAGED = (t) => t?.managed || '/Library/Managed Preferences'
const LIBRARY = (t) => t?.library || '/Library/Preferences'
const truthy = (v) => v != null && /^(1|true|yes)$/i.test(String(v.value).trim())
// One setting, as defaults reads it from a domain or a file: { value, type } or undefined (not set).
async function readPref(t, where, key) {
  const r = await run(t, 'defaults', ['read', where, key])
  if (r.code !== 0) return undefined
  const ty = await run(t, 'defaults', ['read-type', where, key])
  const type = /Type is (\w+)/.exec(ty.out)?.[1] || 'string'
  return { value: String(r.out).trim().slice(0, 64), type }
}
// Where AllowPQTLSFallback is set: a profile (for you, or the whole Mac), you, or the whole Mac.
async function fallbackOf(t) {
  const user = os.userInfo().username
  const mine = /^[\w.-]{1,64}$/.test(user) ? path.join(MANAGED(t), user, TLS_DOMAIN) : null
  const [profileYou, profile, you, mac] = await Promise.all([mine ? readPref(t, mine, TLS_KEY) : undefined, readPref(t, path.join(MANAGED(t), TLS_DOMAIN), TLS_KEY), readPref(t, TLS_DOMAIN, TLS_KEY), readPref(t, path.join(LIBRARY(t), TLS_DOMAIN), TLS_KEY)])
  return { profile: profileYou || profile, you, mac }
}
async function macVersion(t) {
  const r = await run(t, 'sw_vers', ['-productVersion'])
  return /^\d+(\.\d+){0,2}$/.test(r.out.trim()) ? r.out.trim() : null
}
async function checkApple(t, macos) {
  const base = { id: 'apple', where: TLS_KEY, macos }
  if (darwin(t) < 25) return { ...base, state: 'bad', code: 'old' }
  const f = await fallbackOf(t)
  const on = f.profile ? truthy(f.profile) : truthy(f.you) || (!f.you && truthy(f.mac))
  if (!on) return { ...base, state: 'good', code: 'off' }
  if (f.profile) return { ...base, state: 'bad', code: 'on', by: 'profile' }
  if (truthy(f.you) && truthy(f.mac)) return { ...base, state: 'bad', code: 'on', by: 'both' }
  if (truthy(f.mac)) return { ...base, state: 'bad', code: 'on', by: 'mac' }
  return { ...base, state: 'bad', code: 'on', by: 'you', fix: { id: 'apple', was: f.you.value, type: f.you.type } }
}
// Apple's own networking (nscurl: URLSession, as Safari and Apple's apps make connections) asking
// GitHub for its page's headers, nothing of yours sent. { ok }.
export async function probeApple(t) {
  const r = await run(t, 'nscurl', ['--head', '--dump-header', '-', '--max-time', '10', 'https://github.com/'], { timeout: 20_000 })
  return { ok: /^HTTP\/[\d.]+ \d{3}/m.test(r.out) }
}

// ---------- The browsers ----------
const APPS = (t) => t?.apps || ['/Applications', path.join(HOME(), 'Applications')]
const BROWSERS = [
  { id: 'chrome', name: 'Chrome', app: 'Google Chrome.app', domain: 'com.google.Chrome' },
  { id: 'edge', name: 'Edge', app: 'Microsoft Edge.app', domain: 'com.microsoft.Edge' },
  { id: 'brave', name: 'Brave', app: 'Brave Browser.app', domain: 'com.brave.Browser' },
  { id: 'firefox', name: 'Firefox', app: 'Firefox.app' },
]
// Others found are named, not checked.
const OTHERS = [['Arc.app', 'Arc'], ['Opera.app', 'Opera'], ['Vivaldi.app', 'Vivaldi'], ['Orion.app', 'Orion'], ['DuckDuckGo.app', 'DuckDuckGo'], ['Zen.app', 'Zen'], ['Chromium.app', 'Chromium']]
const POLICY = 'PostQuantumKeyAgreementEnabled'
const KYBER = /user_pref\(\s*"security\.tls\.enable_kyber"\s*,\s*false\s*\)/
async function versionOf(t, app) {
  const r = await run(t, 'plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', path.join(app, 'Contents', 'Info.plist')])
  return r.code === 0 && /^[\d.]{1,30}$/.test(r.out.trim()) ? r.out.trim() : null
}
// Chromium's major version: Chrome's and Edge's first number; Brave's too when it leads with it, or
// its own 1.x (1.73 was the first on Chromium 131).
const chromiumOf = (b, v) => { const [a, m] = vNum(v); return a >= 100 ? a : b.id === 'brave' && a === 1 ? (m >= 73 ? 131 : 130) : null }
async function checkBrowsers(t) {
  const found = []
  for (const b of BROWSERS) {
    let app = null
    for (const d of APPS(t)) if (await exists(path.join(d, b.app))) { app = path.join(d, b.app); break }
    if (!app) continue
    const version = await versionOf(t, app)
    let state = 'good'
    if (b.domain) {
      // Chromium offers X25519MLKEM768 from 131; before 147, a policy can turn it off.
      const major = chromiumOf(b, version)
      if (!major) state = 'unknown'
      else if (major < 131) state = 'old'
      else if (major < 147) {
        const user = os.userInfo().username
        const pol = await Promise.all([path.join(MANAGED(t), b.domain), /^[\w.-]{1,64}$/.test(user) ? path.join(MANAGED(t), user, b.domain) : null, b.domain].filter(Boolean).map((w) => readPref(t, w, POLICY)))
        if (pol.some((p) => p && /^(0|false|no)$/i.test(p.value))) state = 'policy'
      }
    } else {
      // Firefox: from 132, unless a policy or your own setting turns security.tls.enable_kyber off.
      if (!version) state = 'unknown'
      else if (!atLeast(version, '132')) state = 'old'
      else {
        const pol = await fsp.readFile(path.join(app, 'Contents', 'Resources', 'distribution', 'policies.json'), 'utf8').then((s) => JSON.parse(s), () => null)
        const p = pol?.policies?.Preferences?.['security.tls.enable_kyber']
        if (p === false || p?.Value === false) state = 'policy'
        else {
          const profiles = path.join(HOME(), 'Library', 'Application Support', 'Firefox', 'Profiles')
          for (const d of (await fsp.readdir(profiles).catch(() => [])).slice(0, 20)) {
            const texts = await Promise.all(['prefs.js', 'user.js'].map((f) => fsp.readFile(path.join(profiles, d, f), 'utf8').then((s) => s.slice(0, 4e6), () => '')))
            if (texts.some((s) => KYBER.test(s))) { state = 'pref'; break }
          }
        }
      }
    }
    found.push({ id: b.id, name: b.name, version, state })
  }
  const others = []
  for (const [app, name] of OTHERS) for (const d of APPS(t)) if (await exists(path.join(d, app))) { others.push(name); break }
  if (!found.length) return { id: 'browsers', state: 'na', code: 'none', list: [], others }
  const bad = found.filter((b) => b.state !== 'good' && b.state !== 'unknown')
  return { id: 'browsers', state: bad.length ? 'bad' : 'good', code: 'report', list: found, others, where: found.map((b) => `${b.name}${b.version ? ` ${vNum(b.version)[0]}` : ''}`).join(' · ') }
}

// ---------- The check ----------
const MAC_ONLY = ['curl', 'git', 'sshd', 'apple', 'browsers']
// Each check on its own: one that throws or takes too long says so in its row, the rest go on.
const alone = (id, p, t) => new Promise((ok) => {
  const tm = setTimeout(() => ok({ id, state: 'error', code: 'slow' }), ms(t, 'check', 30_000))
  p.then(ok, () => ok({ id, state: 'error', code: 'error' })).finally(() => clearTimeout(tm))
})
// How many areas are quantum-secure, of those that could be checked.
export function summary(rows) {
  const counted = rows.filter((r) => ['good', 'bad', 'warn'].includes(r.state))
  return { safe: counted.filter((r) => r.state === 'good').length, counted: counted.length }
}
// by: a check made by itself (after an update); was: the check before it (Git goes by its SSH row
// while SSH waits for you).
async function checkAll(t, { by = false, was = null } = {}) {
  const mac = OS(t) === 'darwin'
  const macos = mac ? await macVersion(t) : null
  const ssh = await alone('ssh', checkSsh(t, { alone: by }), t)
  const rows = [ssh]
  const sshFor = ssh.code === 'exec' ? was?.rows?.find((r) => r.id === 'ssh') || ssh : ssh
  if (mac) rows.push(...await Promise.all([alone('curl', checkCurl(t), t), alone('git', checkGit(t, sshFor), t), alone('sshd', checkSshd(t), t), alone('apple', checkApple(t, macos), t), alone('browsers', checkBrowsers(t), t)]))
  const fixes = Object.fromEntries(['ssh', 'apple'].map((id) => [id, rows.find((r) => r.fix?.id === id)?.fix || null]))
  return { at: new Date().toISOString(), platform: platformOf(t), macos, rows, hidden: mac ? [] : MAC_ONLY, fixes, ...summary(rows) }
}

// ---------- What's kept ----------
// pq-local.json in Bridge AI's data folder, only you can read it: the last check, the fixes made (each
// with its backup), what the last fix or Undo said, the versions last checked with, and Needs You's word.
let state = null
function load() {
  if (state) return state
  try { state = JSON.parse(fs.readFileSync(STATE(), 'utf8')) || {} } catch { state = {} }
  state.fixes ||= {}
  return state
}
function save() {
  try {
    fs.mkdirSync(DATA(), { recursive: true })
    const tmp = `${STATE()}.${process.pid}.tmp`
    fs.rmSync(tmp, { force: true })
    fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600, flag: 'wx' })
    fs.renameSync(tmp, STATE())
  } catch { /* a disk that can't be written: kept for this run only */ }
}
// (A test's fresh start.)
export const forget = () => { state = null; busy = null }

// One at a time: a check, a fix or an Undo waits for the one going.
let busy = null
const one = (fn) => {
  const p = (busy || Promise.resolve()).then(fn)
  const over = p.then(() => {}, () => {})
  busy = over
  over.then(() => { if (busy === over) busy = null })
  return p
}

// What the screen shows: the last check, the fixes made, what the last one said, Needs You's word.
export function view() {
  const s = load()
  const fixed = Object.fromEntries(Object.entries(s.fixes).map(([id, f]) => [id, { at: f.at, tested: f.tested ?? null }]))
  return { platform: platformOf(), last: s.last || null, fixed, said: s.said || null, notice: s.notice || null }
}
// The versions a check is made with: macOS's (or the system's) and SSH's.
async function versions(t) {
  const sys = OS(t) === 'darwin' ? await macVersion(t) : `${os.type()} ${os.release()}`
  const v = await run(t, 'ssh', ['-V'])
  return { os: sys, ssh: v.missing ? null : /OpenSSH[^\s,]*/.exec(`${v.err} ${v.out}`)?.[0] || null }
}
// A check, kept: what an area said before and says now, for Needs You (after: why it checked again).
export const check = (o) => one(() => checkNow(o))
async function checkNow({ after = null } = {}) {
  const t = standIn()
  const s = load()
  const was = s.last
  const r = await checkAll(t, { by: !!after, was })
  s.last = r
  s.seen = await versions(t)
  // Needs You: what was quantum-secure at the last check and isn't now (a fix's area too), after an
  // update; gone again once a check finds them all quantum-secure again.
  const areas = was ? r.rows.filter((x) => x.state === 'bad' && was.rows.find((y) => y.id === x.id)?.state === 'good').map((x) => x.id) : []
  if (after && areas.length) s.notice = { at: r.at, after: after.kind, was: after.was, now: after.now, areas }
  else if (s.notice) s.notice.areas = s.notice.areas.filter((id) => r.rows.find((x) => x.id === id)?.state !== 'good')
  if (s.notice && !s.notice.areas.length) s.notice = null
  save()
  return view()
}

// ---------- Fixes ----------
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-')
// A backup only you can read, in Bridge AI's own folder.
async function backup(name, data) {
  try { return await backupIn(name, data) } catch { throw why('Its backup couldn\'t be made, so nothing was changed.', 'Check that Bridge AI\'s folder has room, then try again.') }
}
async function backupIn(name, data) {
  await fsp.mkdir(BACKUPS(), { recursive: true, mode: 0o700 })
  await fsp.chmod(BACKUPS(), 0o700).catch(() => {})
  const file = path.join(BACKUPS(), `${name}-${stamp()}-${crypto.randomBytes(3).toString('hex')}`)
  const fd = await fsp.open(file, 'wx', 0o600)
  try { await fd.writeFile(data); await fd.chmod(0o600); await fd.sync() } finally { await fd.close() }
  return file
}
// The file saved: written beside where it really is (through a link), then renamed over it, only if
// it's still the file that was checked (hash: what it was, 'none' when there was none). Its mode kept
// (a new one only you can read and write). gone: take it out instead (put back to no file at all).
async function saveOver(cfg, text, hash, { gone = false } = {}) {
  const real = cfg.real
  const dir = path.dirname(real)
  const cant = () => why('~/.ssh/config couldn\'t be saved, so it\'s as it was.', 'Check that its folder belongs to you and has room, then try again.')
  if (cfg.exists && !mine(cfg)) throw why('~/.ssh/config belongs to another user, so it isn\'t changed.', null)
  if (!(await exists(dir))) await fsp.mkdir(dir, { recursive: true, mode: 0o700 }).catch(() => { throw cant() })
  const now = await fsp.readFile(real).then(sha, () => 'none')
  if (now !== hash) throw why('~/.ssh/config changed since you looked, so it wasn\'t changed.', 'Check again, then try once more.')
  if (gone) { await fsp.rm(real, { force: true }).catch(() => { throw why('~/.ssh/config couldn\'t be taken away.', null) }); return }
  const tmp = path.join(dir, `.${path.basename(real)}.bridge-${crypto.randomBytes(4).toString('hex')}.tmp`)
  try {
    const fd = await fsp.open(tmp, 'wx', cfg.mode ?? 0o600)
    try { await fd.writeFile(bytesOf(text)); await fd.chmod(cfg.mode ?? 0o600); await fd.sync() } finally { await fd.close() }
    // (Still as it was, right before it's replaced.)
    if (await fsp.readFile(real).then(sha, () => 'none') !== hash) throw why('~/.ssh/config changed since you looked, so it wasn\'t changed.', 'Check again, then try once more.')
    await fsp.rename(tmp, real)
  } catch (e) { await fsp.rm(tmp, { force: true }); throw e?.said ? e : cant() }
}
const said = (s, fix, outcome, more = {}) => { s.said = { fix, outcome, at: new Date().toISOString(), ...more }; save() }
// A backup named in pq-local.json, only ever read or let go in its own folder.
const ours = (f) => typeof f === 'string' && path.dirname(f) === BACKUPS()
const letGo = (f) => (ours(f) ? fsp.rm(f, { force: true }) : Promise.resolve())
// (The backup itself, never through a link put in its place.)
async function readBackup(f) {
  if (!ours(f)) return null
  const fd = await fsp.open(f, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0)).catch(() => null)
  if (!fd) return null
  try { const st = await fd.stat(); return st.isFile() && st.size <= MOST_CONFIG ? await fd.readFile() : null } catch { return null } finally { await fd.close() }
}
// The block as Bridge AI made it, its lines unchanged: lines (those it wrote), or its shape.
function intact(text, lines) {
  const all = String(text).split('\n').map((l) => l.replace(/\r$/, ''))
  const at = blockAt(all)
  if (!at) return false
  const got = all.slice(at[0], at[1] + 1)
  return Array.isArray(lines) ? got.join('\n') === lines.join('\n') : got.length === 4 && got[1] === 'Match all' && /^ {2}KexAlgorithms \^[\w@.,-]+$/.test(got[2])
}

async function fixSsh(t, seen) {
  const s = load()
  const ssh = await sshOf(t)
  if (!ssh.have) throw why('SSH isn\'t on this computer.', null)
  if (!ssh.pq.length) throw why(`This computer's SSH (${ssh.version || 'OpenSSH'}) has no post-quantum key exchange to offer.`, 'Update it, then check again.')
  const cfg = await configNow()
  if (seen !== cfg.hash) throw why('~/.ssh/config changed since you looked, so it wasn\'t changed.', 'Check again, then Fix It.')
  if (hasBlock(cfg.text)) throw why('The block is in ~/.ssh/config already.', null)
  if (cfg.exists && !mine(cfg)) throw why('~/.ssh/config belongs to another user, so it isn\'t changed.', null)
  const text = withBlock(cfg.text, ssh.pq)
  // Checked with ssh -G before it's saved: read as ssh reads it, offering post-quantum first.
  const would = await checked(t, text)
  if (would.said) throw why(`SSH wouldn't read ~/.ssh/config with the block, so nothing was changed: ${would.said}`, null)
  if (!isPq(would.kex[0])) throw why('A KexAlgorithms line of your own comes first, so the block would change nothing. Nothing was changed.', null)
  // GitHub, before: key exchange and nothing more.
  const before = await probeSsh(t)
  const kept = await backup('ssh-config', cfg.exists ? cfg.bytes : Buffer.alloc(0))
  const madeDir = !(await exists(path.dirname(cfg.real)))
  try { await saveOver(cfg, text, cfg.hash) } catch (e) { await letGo(kept); throw e }
  const after = sha(bytesOf(text))
  // Checked again as ssh reads it now, and against GitHub; put back if it stopped connecting.
  const now = await kexFor(t, 'github.com')
  const probe = await probeSsh(t)
  if (now.said || (before.ok && !probe.ok)) {
    const was = { ...cfg, exists: true, mode: cfg.mode }
    try { await saveOver(was, cfg.exists ? cfg.bytes : '', after, { gone: !cfg.exists }) } catch (e) { said(s, 'ssh', 'stuck', { why: e.message }); throw why('GitHub stopped connecting with the block, and ~/.ssh/config changed meanwhile, so it couldn\'t be put back.', `Its backup is in ${tilde(kept)}.`) }
    await fsp.rm(kept, { force: true })
    if (madeDir) await fsp.rmdir(path.dirname(cfg.real)).catch(() => {})
    said(s, 'ssh', 'put-back', { why: now.said ? 'unread' : probe.why })
    return checkNow()
  }
  await letGo(s.fixes.ssh?.backup)
  s.fixes.ssh = { at: new Date().toISOString(), backup: kept, after, lines: blockOf(ssh.pq), created: !cfg.exists, madeDir, tested: before.ok ? probe.kex || true : false, why: before.ok ? null : before.why }
  said(s, 'ssh', 'fixed', { tested: s.fixes.ssh.tested, why: s.fixes.ssh.why })
  return checkNow()
}
async function undoSsh(t) {
  const s = load()
  const f = s.fixes.ssh
  if (!f) throw why('There\'s nothing to undo.', null)
  const cfg = await configNow()
  let put = null
  if (cfg.hash === f.after) {
    // As the fix left it: back to the very bytes it had (or no file, where there was none).
    const bytes = f.created ? null : await readBackup(f.backup)
    if (!f.created && !bytes) throw why('The backup isn\'t there any more, so ~/.ssh/config wasn\'t changed.', 'Delete the lines Bridge AI added yourself: they start with “# Added by Bridge AI”.')
    await saveOver(cfg, bytes || '', cfg.hash, { gone: f.created })
    if (f.madeDir) await fsp.rmdir(path.dirname(cfg.real)).catch(() => {})
    put = 'backup'
  } else if (cfg.text.split('\n').some((l) => l.replace(/\r$/, '') === MARK_START)) {
    // Changed since: only the block taken out, the rest as you left it, checked with ssh -G first;
    // only while its lines are as they were made (a line of yours in it would go too).
    if (!intact(cfg.text, f.lines)) throw why('The lines Bridge AI added were changed since, so they weren\'t taken out: a change of yours in them would go too.', 'Delete them yourself, from “# Added by Bridge AI” to “# End of what Bridge AI added.”, or put them back as they were and Undo again.')
    const text = withoutBlock(cfg.text)
    const would = await checked(t, text)
    if (would.said) throw why(`SSH wouldn't read ~/.ssh/config without the block, so it wasn't changed: ${would.said}`, null)
    await saveOver(cfg, text, cfg.hash)
    put = 'block'
  }
  await letGo(f.backup)
  delete s.fixes.ssh
  said(s, 'ssh', put ? 'undone' : 'gone', { how: put })
  return checkNow()
}

async function fixApple(t) {
  const s = load()
  if (OS(t) !== 'darwin' || darwin(t) < 25) throw why('This is for a Mac with macOS 26 or later.', null)
  const f = await fallbackOf(t)
  if (f.profile) throw why('A profile from whoever manages this Mac sets it, so it isn\'t changed here.', null)
  if (!truthy(f.you)) throw why('It isn\'t set for you, so there\'s nothing to clear.', null)
  if (truthy(f.mac)) throw why('It\'s set for the whole Mac too, so clearing yours would change nothing.', null)
  const before = await probeApple(t)
  const kept = await backup('apple-tls', JSON.stringify({ domain: TLS_DOMAIN, key: TLS_KEY, ...f.you }))
  const d = await run(t, 'defaults', ['delete', TLS_DOMAIN, TLS_KEY])
  if (d.code !== 0) { await letGo(kept); throw why(`macOS didn't clear it${plain(d.err) ? `: ${plain(d.err)}` : '.'}`, null) }
  // Put back as it was (its backup kept until it is): when macOS still has it, or GitHub stopped
  // connecting through Apple's networking without it.
  const back = async (why_) => {
    try { await writePref(t, f.you) } catch { said(s, 'apple', 'stuck'); throw why(`It couldn't be put back as it was. Set it again with: defaults write ${TLS_DOMAIN} ${TLS_KEY} ${prefArgs(f.you).join(' ')}`, null) }
    await letGo(kept)
    return why_
  }
  if ((await readPref(t, TLS_DOMAIN, TLS_KEY)) !== undefined) throw await back(why('macOS still had it set, so it was put back as it was.', null))
  const probe = await probeApple(t)
  if (before.ok && !probe.ok) {
    await back()
    said(s, 'apple', 'put-back')
    return checkNow()
  }
  await letGo(s.fixes.apple?.backup)
  s.fixes.apple = { at: new Date().toISOString(), backup: kept, type: f.you.type, value: f.you.value, tested: before.ok }
  said(s, 'apple', 'fixed', { tested: before.ok })
  return checkNow()
}
// The value it had, written back as the kind it was.
const KINDS = { boolean: '-bool', bool: '-bool', integer: '-int', int: '-int', float: '-float', string: '-string' }
const prefArgs = (v) => {
  const kind = KINDS[String(v.type).toLowerCase()] || '-string'
  return [kind, kind === '-bool' ? (truthy(v) ? 'true' : 'false') : kind === '-int' ? String(Number.parseInt(v.value, 10) || 0) : kind === '-float' ? String(Number.parseFloat(v.value) || 0) : String(v.value).replace(/[^\x20-\x7e]/g, '').slice(0, 64)]
}
async function writePref(t, v) {
  const r = await run(t, 'defaults', ['write', TLS_DOMAIN, TLS_KEY, ...prefArgs(v)])
  if (r.code !== 0) throw why(`macOS didn't set it back${plain(r.err) ? `: ${plain(r.err)}` : '.'}`, null)
}
async function undoApple(t) {
  const s = load()
  const f = s.fixes.apple
  if (!f) throw why('There\'s nothing to undo.', null)
  const now = await readPref(t, TLS_DOMAIN, TLS_KEY)
  // (Set again since, by you or something else: left as it is.)
  if (now === undefined) await writePref(t, { type: f.type, value: f.value })
  await letGo(f.backup)
  delete s.fixes.apple
  said(s, 'apple', now === undefined ? 'undone' : 'gone')
  return checkNow()
}

// fix: 'ssh' (seen: the hash of ~/.ssh/config the person saw) or 'apple'.
export const fix = (id, { seen = null } = {}) => one(() => {
  const t = standIn()
  if (id === 'ssh') return fixSsh(t, String(seen || ''))
  if (id === 'apple') return fixApple(t)
  throw why('There\'s no fix by that name.', null)
})
export const undo = (id) => one(() => {
  const t = standIn()
  if (id === 'ssh') return undoSsh(t)
  if (id === 'apple') return undoApple(t)
  throw why('There\'s no fix by that name.', null)
})

// ---------- After an update ----------
// Needs You's word, while there is one: what isn't quantum-secure any more, and after what.
export function needs() {
  const n = load().notice
  return n ? [{ id: `pq-local:${n.at}`, ...n, fixed: Object.keys(load().fixes).filter((id) => n.areas.includes(id)) }] : []
}
export function dismiss() { const s = load(); if (s.notice) { s.notice = null; save() } return view() }
// Once you've checked here: macOS's and SSH's versions looked at as Bridge AI starts and every few
// hours, and a check made when either changed.
export const lookAgain = () => one(async () => {
  const s = load()
  if (!s.last || !s.seen) return null
  const t = standIn()
  const now = await versions(t)
  const kind = now.os !== s.seen.os ? (OS(t) === 'darwin' ? 'macos' : 'system') : now.ssh !== s.seen.ssh ? 'ssh' : null
  if (!kind) return null
  return checkNow({ after: { kind, was: kind === 'ssh' ? s.seen.ssh : s.seen.os, now: kind === 'ssh' ? now.ssh : now.os } })
})
let timer = null
export function watch() {
  const t = standIn()
  clearTimeout(timer)
  const go = () => { lookAgain().catch(() => {}).finally(() => { timer = setTimeout(go, ms(t, 'every', 6 * 3600e3)); timer.unref?.() }) }
  timer = setTimeout(go, ms(t, 'watch', 30_000))
  timer.unref?.()
}
