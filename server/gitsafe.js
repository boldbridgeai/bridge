// Git that Bridge AI runs by itself in a folder an agent or a project controls: Changes and each
// folder's branch, Own branch's worktrees, issues and pull requests, handovers, @ files, boards,
// dictation's branch names, Conductor's worktrees, bots' copies. A repository's own settings (its
// .git/config and any file that brings in, a new worktree's own config.worktree, a .git folder an
// agent made in a folder below, a worktree's .git file pointing somewhere else) can name programs
// that git runs as it reads: a file-system monitor, clean, smudge and process filters, diff programs,
// hooks (in a hooks folder, core.hooksPath, or hook.<name>.command, which core.hooksPath doesn't turn
// off), a signature checker, a credential helper, an ssh command, a password prompt. An agent allowed
// to write only in its own folder can write those, at any moment, even while git runs, and Bridge AI
// would then run them as you, outside the agent's sandbox, every few seconds. So none of them is ever
// run here. Your own settings (your ~/.gitconfig and the system's) are yours, and still count.
//
//   git(dir, args): what git keeps (branches, refs, commits, the files it tracks, settings), and what
//     Bridge AI changes there (a worktree made or removed, a branch fetched), never a file's contents.
//     Always: no hooks folder, no file-system monitor, no signature check, no submodules, no clean-up
//     run, no object fetched by itself, no network. A command that only reads runs no program, as it's
//     asked. A command that changes something, or goes over the network, never reads the repository's
//     own settings at all: git gets a copy Bridge AI writes for that run (Bridge AI's own settings
//     folder, gone after, pointed at the repository's branches, objects and worktrees), with only how
//     its files are read, who you are there, its remotes and its branches' upstreams copied in as
//     plain values, never a hook, a filter, a driver or a program. What the repository's settings say
//     while it runs, or what a new worktree's config.worktree says, isn't read. One that would write
//     files through a filter of the repository's own (git-crypt, say) is refused, saying so, rather
//     than writing them wrong; a repository whose settings bring in another file isn't changed at all.
//     Every command, reads too, runs only in a repository that's the folder's own, checked first:
//     its files in a folder dir is in (core.worktree's other folder never followed), its git folder
//     its own (not a .git file pointing at another repository's), and its branches, objects and
//     worktrees its own (no .git/commondir naming another repository, no link out of its git
//     folder, no objects borrowed from another, objects/info/alternates). Otherwise nothing is read or
//     changed there, saying why. A worktree is forgotten or taken away (worktree prune, worktree
//     remove --force) by Bridge AI itself, never through a link to another folder of yours.
//     No git is started inside a nested repository or a submodule to see whether its files changed
//     (status, diff, log: only its commit is compared; fetch, push: none of theirs), on the command
//     line, where a .gitmodules can't outrank it: that git would read that repository's own settings.
//     net: a fetch or a push, over https, http or ssh only, with your ssh command and credential
//     helpers; never to a folder on this computer (whose repository would run its own hooks as you
//     on a push, or be copied into an agent's on a fetch) unless your own settings allow that
//     (protocol.file.allow), and never through a command (ext::, fd::) or git://.
//   files(dir, args) / withFiles(dir, fn): what reads or writes the folder's files (status, a diff
//     with them, putting a file back, undoing a change), with a copy of the repository's settings
//     Bridge AI writes itself (a folder made for the run, gone after: the branch, line endings, case,
//     sparse checkout, Git LFS as git-lfs sets itself up) pointed at the repository's objects and
//     index. git never reads the repository's own settings for these, so nothing written there, even
//     while it runs, counts.
//   On a Mac each of those git runs (not yours) is in a sandbox of its own, made from the paths
//     checked for that run: see "The sandbox every git runs in here" below.
//   guardEnv(dir): the same for a program that runs git there itself (gh), for as long as it runs,
//     with an empty folder for the repository's files (gh's command line can't be told about
//     submodules).
//   yours(dir, args): your own commit and push from Changes, as git commit and git push in your
//     terminal: the repository's hooks and filters run (your pre-commit checks, git-crypt's
//     encryption), only the file-system monitor is off.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile, execFileSync } from 'node:child_process'
import { gitReady, gitNothing, NO_GIT } from './gitready.js'
import { dataFile, ensureDir, IS_MAC, IS_WIN } from './paths.js'

// The settings every git run here gets. attributes 'repo': no attributes but the repository's (an
// empty file of Bridge AI's own as yours, for bots' copies); else your own attributes file counts.
// gitNothing throws when its empty folder can't be made: then git isn't run.
export const SAFE = ({ attributes = 'yours' } = {}) => {
  const none = gitNothing()
  return [
    '-c', `core.hooksPath=${none.hooks}`, '-c', 'core.fsmonitor=false', '-c', 'log.showSignature=false',
    '-c', 'core.alternateRefsCommand=', '-c', 'submodule.recurse=false', '-c', 'fetch.recurseSubmodules=false',
    '-c', 'gc.auto=0', '-c', 'maintenance.auto=false',
    // (No git started inside a nested repository or a submodule to see whether its files changed: it
    // would read that repository's own settings, its filters and diff programs. Its commit is still
    // compared. A .gitmodules' ignore = none outranks these, so the commands that would start one get
    // the same on their command line too: plainDiffs.)
    '-c', 'diff.ignoreSubmodules=dirty', '-c', 'diff.submodule=short', '-c', 'status.submoduleSummary=false', '-c', 'push.recurseSubmodules=no',
    ...(attributes === 'repo' ? ['-c', `core.attributesFile=${none.attributes}`] : []),
  ]
}
// A fetch or push's ways to another repository: https, http and ssh only. Never a folder on this
// computer (a repository there runs its own hooks as you when pushed to, and any repository of yours
// could be fetched into an agent's) unless your own settings allow it (protocol.file.allow), never a
// command (ext::, fd::), nor git://, whatever anyone's settings say.
const NET = ['-c', 'protocol.allow=never', '-c', 'protocol.https.allow=always', '-c', 'protocol.http.allow=always', '-c', 'protocol.ssh.allow=always', '-c', 'protocol.ext.allow=never', '-c', 'protocol.fd.allow=never', '-c', 'protocol.git.allow=never']
// The environment: none of the server's own that would point git at another repository or add
// settings, no prompt for a password (none asked of a program, nor typed), no object fetched by
// itself, and no network but a fetch or push's (net: as NET says).
const AWAY = /^GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|COMMON_DIR|NAMESPACE|EXTERNAL_DIFF|CONFIG_PARAMETERS|CONFIG_COUNT|CONFIG_KEY_\d+|CONFIG_VALUE_\d+|ATTR_SOURCE|OPTIONAL_LOCKS|ALLOW_PROTOCOL|PROTOCOL_FROM_USER)$/
export function ENV({ net = false } = {}) {
  const env = {}
  for (const [k, v] of Object.entries(process.env)) if (v != null && !AWAY.test(k)) env[k] = v
  // (GIT_GRAFT_FILE: a path that can't be a file, so git reads no grafts, never .git/info/grafts.)
  return { ...env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', GIT_NO_LAZY_FETCH: '1', GIT_GRAFT_FILE: '/dev/null/no-grafts', ...(net ? {} : { GIT_ALLOW_PROTOCOL: '' }) }
}
// More environment a caller gives (git-lfs's): never any of what's kept away above, nor a git setting.
const more = (e) => Object.fromEntries(Object.entries(e || {}).filter(([k]) => !AWAY.test(k) && !/^GIT_(CONFIG|EXEC_PATH|SSH|ASKPASS|TERMINAL_PROMPT|NO_LAZY_FETCH|PROXY)/.test(k)))
// Settings as environment variables (git's GIT_CONFIG_COUNT), so a name with = or a space in it is
// still one name, and a program git starts (git-lfs, gh's git) has them too.
const asEnv = (pairs) => Object.fromEntries([['GIT_CONFIG_COUNT', String(pairs.length)], ...pairs.flatMap(([k, v], i) => [[`GIT_CONFIG_KEY_${i}`, k], [`GIT_CONFIG_VALUE_${i}`, v]])])
const fromFlags = (flags) => flags.filter((x, i) => flags[i - 1] === '-c').map((x) => [x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)])

// git, run. jail: the sandbox it runs in on a Mac ({ read, write, net }: see below), or 'none' for
// your own commit and push (as in your terminal) and git asked about your own settings alone.
const run = async (args, { env, timeout = 60000, input = '', bytes = false, jail } = {}) => {
  let file = 'git'
  let argv = args
  let cwd
  const refused = (why) => ({ ok: false, out: bytes ? Buffer.alloc(0) : '', err: why, refused: 'sandbox' })
  if (IS_MAC && jail !== 'none') {
    if (!jail) return refused(`${NO_SANDBOX}: none was made for this run`)
    if (!fs.existsSync(SANDBOX)) return refused(NO_SANDBOX)
    try { argv = ['-p', await profileOf(jail, jail.env || env), gitPrograms(env.PATH).bin, ...args] } catch (e) { return refused(e.message) }
    file = SANDBOX
    cwd = jail.cwd || here() // (started in a folder of Bridge AI's own it may read: -C says where git works)
    if (jail.tmp) env = { ...env, TMPDIR: jail.tmp }
    const dirs = jail.net ? (await yourFiles(env).catch(() => null))?.net.pathDirs || [] : []
    if (dirs.length) env = { ...env, PATH: [...String(env.PATH || '').split(path.delimiter), ...dirs].filter(Boolean).join(path.delimiter) }
  }
  return new Promise((resolve) => {
    const p = execFile(file, argv, { env, cwd, timeout, maxBuffer: 64 * 1024 * 1024, windowsHide: true, ...(bytes ? { encoding: 'buffer' } : {}) }, (err, stdout, stderr) => {
      // (git's own words; else what happened, in a line: never the command line, which has the
      // sandbox's whole profile in it.)
      const said = String(stderr || '').trim() || (!err ? '' : err.killed ? `git took longer than ${Math.round(timeout / 1000)} s, so Bridge AI stopped it` : `git stopped without saying why (${err.code ?? err.signal ?? 'no exit code'})`)
      if (file === SANDBOX && err && /^sandbox-exec: /m.test(said)) return resolve(refused(`${NO_SANDBOX}: ${said.split('\n')[0]}`))
      resolve({ ok: !err, out: bytes ? Buffer.from(stdout || '') : String(stdout || ''), err: said, timedOut: !!err?.killed })
    })
    p.stdin?.on('error', () => {}) // gone before its input is written: its own answer says so
    p.stdin?.end(input)
  })
}

// ---------- The sandbox every git runs in here (macOS) ----------
// Every git Bridge AI runs by itself in a repository runs under a sandbox profile of its own
// (sandbox-exec), made for that one run from paths Bridge AI picked and checked itself, as their
// realpaths. It may write only in the repository's own folders as checked (its git folder, its
// common folder, its files for what changes them), a new worktree's folder and Bridge AI's own
// folder for that run (its temporary folder too); read your own folders (your home, /Users,
// /Volumes, the temporary folders, Homebrew's data) only there and in your own git settings files
// (and, for a fetch or push, your ssh, credential and gh files; for a signed commit, your signing
// program's); and start only git itself, its own programs, git-lfs and the shell (/bin) (and, for a
// fetch or push, ssh and the programs your settings name for it; for a signed commit, the signing
// program). Only a fetch or push (or a checkout that downloads Git LFS files) has the network, and
// then only ssh's and your settings' agents among the sockets on this computer; a signed commit
// has those sockets but no network; any other run has neither, nor the system's services but
// the few git uses. None may signal another program, send Apple events or open an app. The kernel
// checks the path each file comes to, so a .git, refs, objects or worktrees folder swapped for a
// link to another repository after Bridge AI's checks takes git nowhere: it fails instead. With no
// sandbox-exec, or a profile it won't take, git isn't run here at all. Before the repository is
// checked (git finding it), git may write nothing and read only the folder and the repository
// Bridge AI finds for it itself. Windows and Linux have no sandbox: there the checks are all there
// is.
const SANDBOX = '/usr/bin/sandbox-exec'
const NO_SANDBOX = 'Bridge AI runs git here only in a sandbox of its own (macOS sandbox-exec), which it couldn\'t start'
// A path in a profile: quoted, a quote or backslash in it escaped; a control character refused.
const sbq = (p) => {
  const s = String(p)
  if (!path.isAbsolute(s) || /[\0-\x1f]/.test(s)) throw new Error(`${NO_SANDBOX}: a path it can't name (${JSON.stringify(s).slice(0, 120)})`)
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}
const anyOf = (paths, kind = 'subpath') => [...new Set(paths.filter(Boolean))].map((p) => `(${kind} ${sbq(p)})`).join(' ')
const realOrSelf = (p) => realOf(p) || path.resolve(p)
const there = (p) => !!fs.statSync(p, { throwIfNoEntry: false })
// Your own folders, where reading is kept to what each run names: your home, other people's, other
// disks, the shared temporary folders, your own temporary and cache folders, and Homebrew's data
// (its databases).
let roots = null
const ROOTS = () => (roots ||= [...new Set([realOrSelf(os.homedir()), '/Users', '/Volumes', '/private/tmp', '/private/var/tmp', '/private/var/folders', '/opt/homebrew/var', '/usr/local/var'].filter(there))])
const canRun = (p) => { try { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile() } catch { return false } }
// A program by name or path, as PATH finds it: its path and its realpath, or [].
const programOf = (name, PATH) => {
  if (!name) return []
  const found = name.includes('/') ? (path.isAbsolute(name) && canRun(name) ? name : null) : String(PATH || '').split(path.delimiter).filter(Boolean).map((d) => path.join(d, name)).find(canRun)
  return found ? [found, realOf(found)].filter(Boolean) : []
}
const firstWord = (cmd) => /^\s*(?:"([^"]+)"|'([^']+)'|(\S+))/.exec(String(cmd || ''))?.slice(1).find(Boolean) || null
const tilde = (p, home = os.homedir()) => (p === '~' ? home : p?.startsWith('~/') ? path.join(home, p.slice(2)) : p)
// A program's place that stays put when Homebrew upgrades it: its formula's folder in Homebrew's
// Cellar (.../Cellar/git, not .../Cellar/git/2.47.1), else the path itself.
const stable = (p) => /^(.*\/Cellar\/[^/]+)\/[^/]+(?:\/|$)/.exec(p || '')?.[1] || p
// git's own programs: the git to run, its own (its exec path), git-lfs, and the shell git starts
// filters and helpers with, with the system's own commands (/bin, not /usr/bin: curl, python3,
// osascript and open are there). Apple's /usr/bin/git only finds the developer tools' git (and keeps
// a cache of its own in your temporary folder), so that git is run itself. Looked at again each
// minute, and by Homebrew's lasting folders, so an upgrade doesn't leave git unable to start.
const SHIM = '/usr/bin/git'
const programs = new Map()
function gitPrograms(PATH) {
  const had = programs.get(PATH)
  if (had && Date.now() - had.at < 60_000) return had
  const exec = ['/bin']
  const read = []
  const found = programOf('git', PATH)
  let execPath = null
  try { execPath = realOf(execFileSync(found[0] || 'git', ['--exec-path'], { env: { PATH }, encoding: 'utf8', timeout: 5000 }).trim()) } catch { /* no git there */ }
  const dev = found[0] === SHIM && execPath && path.basename(execPath) === 'git-core' ? path.resolve(execPath, '..', '..', 'bin', 'git') : null
  const bin = dev && canRun(dev) ? dev : found[0] || 'git'
  if (bin === dev) exec.push(dev, realOf(dev))
  else for (const p of found) { exec.push(stable(p), stable(path.dirname(p))); read.push(stable(path.dirname(p))) }
  // (Its exec path's programs are links to its own git, often: git-add -> ../../bin/git.)
  if (execPath) { exec.push(stable(execPath), stable(realOf(path.join(execPath, 'git')))); read.push(stable(path.resolve(execPath, '..', '..'))) }
  for (const p of programOf('git-lfs', PATH)) exec.push(stable(p))
  const r = { at: Date.now(), bin, exec: exec.filter(Boolean), read: read.filter(Boolean) }
  // (Kept for a minute only when git answered: a slow answer is asked for again next time, never
  // a minute of git without its own programs.)
  if (execPath) programs.set(PATH, r)
  return r
}
// What a file of yours says, when it's a file of a sensible size (followed through a link: these are
// yours), else ''.
const yourText = (p, max = 256 * 1024) => { try { const st = fs.statSync(p); return st.isFile() && st.size <= max ? fs.readFileSync(p, 'utf8') : '' } catch { return '' } }
// The files in dir a pattern's last part matches (ssh's Include ~/.ssh/config.d/*).
const globIn = (dir, pattern) => {
  const re = new RegExp(`^${pattern.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`)
  try { return fs.readdirSync(dir).filter((n) => re.test(n)).slice(0, 64).map((n) => path.join(dir, n)) } catch { return [] }
}
// ssh's settings (yours, and the files they bring in): the files they name (keys, certificates,
// known hosts) to read, the programs they start (ProxyCommand and Match exec, through your shell) and
// the agents' sockets (IdentityAgent) and connection sockets' folders (ControlPath) it may use.
const SSH_FILES = new Set(['identityfile', 'certificatefile', 'userknownhostsfile', 'globalknownhostsfile', 'revokedhostkeys'])
function sshSettings(files, { home, PATH, SHELL }, net) {
  const seen = new Set()
  const todo = [...files]
  const full = (w) => path.resolve(path.join(home, '.ssh'), tilde(w, home).replace(/%d/g, home))
  const at = (w) => { const p = full(w); return p.includes('%') ? path.dirname(`${p.slice(0, p.indexOf('%'))}x`) : p }
  // (A command ssh runs through your shell: its first word as the shell reads it, quotes and all
  // (OrbStack's helper is a quoted path with a space in it). A bare name is looked up on your login
  // shell's PATH, as your terminal would (yourFiles).)
  const program = (cmd) => {
    const w = firstWord(String(cmd || '').replace(/^\s*exec\s+/, ''))
    if (!w || /^none$/i.test(w)) return
    net.exec.push(...programOf(SHELL || '/bin/sh', PATH))
    if (w.includes('/')) net.exec.push(...programOf(full(w), PATH))
    else net.bare.push(w)
  }
  while (todo.length && seen.size < 32) {
    const f = todo.shift()
    if (seen.has(f)) continue
    seen.add(f)
    net.read.push(f)
    for (const raw of yourText(f).split('\n')) {
      const m = /^\s*([A-Za-z]+)\s*(?:=\s*|\s+)(.*?)\s*$/.exec(raw)
      if (!m || m[1].startsWith('#')) continue
      const k = m[1].toLowerCase()
      const words = (m[2].match(/"[^"]*"|\S+/g) || []).map((w) => w.replace(/^"(.*)"$/, '$1'))
      if (k === 'include') {
        for (const w of words) {
          const p = at(w)
          if (/[*?[]/.test(path.dirname(p))) net.read.push(p.slice(0, p.search(/[*?[]/)))
          else if (/[*?[]/.test(p)) { net.read.push(path.dirname(p)); todo.push(...globIn(path.dirname(p), path.basename(p))) } else todo.push(p)
        }
      } else if (SSH_FILES.has(k)) {
        for (const w of words) if (!/^none$/i.test(w)) net.read.push(at(w))
      } else if (k === 'proxycommand' || k === 'knownhostscommand') {
        program(m[2])
      } else if (k === 'match') {
        const i = words.findIndex((w) => /^exec$/i.test(w))
        if (i >= 0 && words[i + 1]) program(words[i + 1])
      } else if (k === 'identityagent') {
        if (words[0] && !/^(?:none|SSH_AUTH_SOCK|\$SSH_AUTH_SOCK)$/.test(words[0])) net.sockets.push(at(words[0]))
      } else if (k === 'controlpath') {
        if (words[0] && !/^none$/i.test(words[0])) {
          const c = controlPattern(full(words[0]), home)
          if (c) net.patterns.push(c)
        }
      }
    }
  }
}
// An ssh ControlPath as the names its socket can have, a pattern for the profile, or null: what a
// fetch or push may connect to, to use a connection you have open already (ControlMaster). Bridge AI's
// own ssh never makes one (ControlMaster=no, sshFor), so nothing is ever written there. Made from the
// ControlPath itself: the realpath of its folder (the part before the first % token), never your home
// or a folder holding it, or the disk's top; then its fixed parts as they are, %C as the 40 hex digits
// it stands for, any other token as a name with no slash in it. (Literal characters a pattern can't
// hold plainly are bracketed; ones it can't hold at all mean no pattern: ssh then connects directly.)
const HEX40 = '[0-9a-f]'.repeat(40)
const plainly = (s) => {
  let out = ''
  for (const ch of s) {
    if (/[A-Za-z0-9/_@:,=~%-]/.test(ch)) out += ch
    else if (/[ .+*?(){}|$!#&';<>`]/.test(ch)) out += `[${ch}]`
    else if (/[^\0-\x1f\x7f"\\^[\]]/.test(ch) && ch.charCodeAt(0) > 127) out += ch
    else return null
  }
  return out
}
function controlPattern(p, home) {
  const first = p.indexOf('%')
  const head = first < 0 ? p : p.slice(0, first)
  const cut = head.lastIndexOf('/')
  const folder = realOf(head.slice(0, cut) || '/')
  const you = realOrSelf(home)
  const rest = p.slice(cut)
  if (!folder || folder === '/' || inside(you, folder) || /\/\.\.?(?:\/|$)/.test(rest)) return null
  const base = plainly(folder)
  if (base == null) return null
  const parts = []
  for (const seg of rest.split('/').slice(1)) {
    let re = ''
    for (let i = 0; i < seg.length; i++) {
      if (seg[i] !== '%') { const lit = plainly(seg[i]); if (lit == null || seg[i] === '%') return null; re += lit; continue }
      const t = seg[++i]
      if (t === '%') re += '%'
      else if (t === 'C') re += HEX40
      else if (t && /[A-Za-z]/.test(t)) re += '[^/]+'
      else return null
    }
    if (!re) return null
    parts.push({ seg, re })
  }
  return `^${base}${parts.map((x) => `/${x.re}`).join('')}$`
}
// Your own git settings files (and what they bring in, includeIf's files too, whatever folder those
// are for), and what they name: an excludes or attributes file; for a fetch or push your ssh
// settings (and what they bring in or name), credential helpers and stores; for a signed commit the
// signing program, its key and its folder (gpg's). Read by git asked about your own settings alone,
// in Bridge AI's own folder, with none of the run's environment but yours (no repository's settings
// or folders), and looked at again each minute.
const YOUR_ENV = ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'XDG_CONFIG_HOME', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_SYSTEM', 'GIT_CONFIG_NOSYSTEM', 'GNUPGHOME', 'SSH_AUTH_SOCK', 'GIT_SSH', 'GIT_SSH_COMMAND']
let yourMemo = { at: 0, v: null, key: '' }
async function yourFiles(env) {
  const own = Object.fromEntries(YOUR_ENV.filter((k) => env[k] != null).map((k) => [k, env[k]]))
  const home = own.HOME || os.homedir()
  const gitXdg = path.join(own.XDG_CONFIG_HOME || path.join(home, '.config'), 'git')
  // (Looked at again at once when one of your settings files changes.)
  const changed = [own.GIT_CONFIG_GLOBAL, path.join(home, '.gitconfig'), path.join(gitXdg, 'config'), path.join(home, '.ssh', 'config')].map((f) => { const st = f && fs.statSync(f, { throwIfNoEntry: false }); return st ? `${st.mtimeMs}:${st.size}` : '' })
  const key = JSON.stringify([own, changed])
  if (yourMemo.v && yourMemo.key === key && Date.now() - yourMemo.at < 60_000) return yourMemo.v
  const read = [path.join(home, '.gitconfig'), ...['config', 'ignore', 'attributes'].map((n) => path.join(gitXdg, n)), own.GIT_CONFIG_GLOBAL]
  // (ssh's own helpers for FIDO and PKCS#11 keys too.)
  const net = { read: [path.join(home, '.ssh'), path.join(home, '.netrc'), path.join(home, '.config', 'gh'), path.join(home, 'Library', 'Keychains'), path.join(home, '.cache', 'git')], write: [path.join(home, '.ssh', 'known_hosts'), path.join(home, '.cache', 'git')], exec: ['/usr/bin/ssh', '/usr/bin/env', '/usr/libexec/ssh-sk-helper', '/usr/libexec/ssh-pkcs11-helper'], sockets: ['/private/var/run/mDNSResponder', own.SSH_AUTH_SOCK], socketDirs: [path.join(home, '.cache', 'git')], patterns: [], bare: [], pathDirs: [] }
  // (ssh as PATH finds it, Homebrew's say, as git starts it.)
  net.exec.push(...programOf('ssh', own.PATH).map(stable))
  const gpgHome = own.GNUPGHOME || path.join(home, '.gnupg')
  const sign = { read: [gpgHome], write: [gpgHome], exec: ['/usr/bin/ssh-keygen', ...programOf('gpg', own.PATH).map(stable)] }
  const ask = (args) => run(['-C', looks(), ...args], { env: { ...own, GIT_CEILING_DIRECTORIES: path.dirname(looks()) }, timeout: 10000, jail: 'none' })
  const entries = []
  const add = (origin, kv) => {
    const file = origin.startsWith('file:') ? path.resolve(looks(), origin.slice(5)) : null
    const n = kv.indexOf('\n')
    entries.push({ file, key: n < 0 ? kv : kv.slice(0, n), value: n < 0 ? '' : kv.slice(n + 1), rel: (p) => path.resolve(file ? path.dirname(file) : home, tilde(p, home)) })
  }
  const all = await ask(['config', '--list', '--show-origin', '--show-scope', '-z'])
  // (Not read: git isn't run, saying why, rather than in a sandbox that leaves your settings out.
  // Nothing's kept, so the next run asks again.)
  if (!all.ok) throw new Error(`Bridge AI couldn't read your own git settings: ${all.timedOut ? 'git took too long' : String(all.err || '').trim().split('\n')[0] || 'git said nothing'}`)
  const parts = all.out.split('\0')
  for (let i = 0; i + 2 < parts.length; i += 3) if (!/^(?:local|worktree|command)$/.test(parts[i])) add(parts[i + 1], parts[i + 2])
  // (Your ssh command and ssh variant as git sees them everywhere: not an includeIf's, kept apart.)
  const always = entries.slice()
  const lastOf = (key) => always.filter((e) => e.key === key).pop()?.value
  // (A file an includeIf brings in for other folders, never this one: read too, and what it says,
  // kept with its condition, for files() (whose git folder is Bridge AI's copy, which git can't
  // match a condition against).)
  const seen = new Set(entries.map((e) => e.file).filter(Boolean))
  const conditional = []
  for (let i = 0; i < entries.length && seen.size < 32; i++) {
    const e = entries[i]
    if (!/^(?:include\.path|includeif\..+\.path)$/.test(e.key) || !e.value) continue
    const f = e.rel(e.value)
    if (seen.has(f)) continue
    seen.add(f)
    const x = await ask(['config', '--file', f, '--list', '--show-origin', '-z'])
    const p = x.ok ? x.out.split('\0') : []
    const from = entries.length
    for (let j = 0; j + 1 < p.length; j += 2) add(p[j], p[j + 1])
    const cond = /^includeif\.(.+)\.path$/.exec(e.key)?.[1]
    if (cond) conditional.push({ cond, base: e.file ? path.dirname(e.file) : home, home, entries: entries.slice(from) })
  }
  const ssh = [path.join(home, '.ssh', 'config')]
  // (An ssh command, yours or GIT_SSH_COMMAND: its program, and the settings file and keys it names.)
  const sshCommand = (v, rel) => {
    net.exec.push(...programOf(tilde(firstWord(v), home), own.PATH))
    const F = /(?:^|\s)-F\s*(\S+)/.exec(v)?.[1]
    if (F) ssh.push(rel(F))
    for (const m of v.matchAll(/(?:^|\s)-i\s*(\S+)/g)) net.read.push(rel(m[1]))
  }
  // (Signed when any of your settings says so, an includeIf's for some folders too: a run that turns
  // out not to sign just doesn't use it.)
  let signs = false
  for (const e of entries) {
    const { key: k, value: v } = e
    if (e.file) read.push(e.file)
    if (/^(?:core\.(?:excludesfile|attributesfile)|include\.path|includeif\..+\.path)$/.test(k) && v) read.push(e.rel(v))
    else if (k === 'core.sshcommand' && v) sshCommand(v, e.rel)
    else if (/^credential\.(?:.+\.)?helper$/.test(k) && v) {
      const word = v.startsWith('!') ? firstWord(v.slice(1)) : firstWord(v)
      net.exec.push(...programOf(v.startsWith('!') || word?.includes('/') ? tilde(word, home) : `git-credential-${word}`, own.PATH).map(stable))
      if (/\bgh\b/.test(v)) net.exec.push(...programOf('gh', own.PATH).map(stable), '/usr/bin/security')
      // (A credential store: its file, and the lock file it writes next to it.)
      if (word === 'store' || /git-credential-store$/.test(word || '')) {
        const at = /--file[= ](\S+)/.exec(v)?.[1]
        for (const f of at ? [e.rel(at)] : [path.join(home, '.git-credentials'), path.join(gitXdg, 'credentials')]) { net.read.push(f); net.write.push(f, `${f}.lock`) }
      }
    } else if (/^gpg\.(?:(?:openpgp|ssh|x509)\.)?program$/.test(k) && v) sign.exec.push(...programOf(tilde(v, home), own.PATH).map(stable))
    else if (/^gpg\.ssh\.(?:allowedsignersfile|revocationfile)$/.test(k) && v) sign.read.push(e.rel(v))
    else if (k === 'user.signingkey' && v && !/^(?:key::|ssh-|ecdsa-|sk-)/.test(v) && /[/~]/.test(v)) sign.read.push(e.rel(v))
    else if (/^(?:commit|tag)\.gpgsign$/.test(k) && /^(?:true|yes|on|1)$/i.test(v)) signs = true
  }
  if (own.GIT_SSH_COMMAND) sshCommand(own.GIT_SSH_COMMAND, (p) => path.resolve(home, tilde(p, home)))
  net.exec.push(...programOf(own.GIT_SSH, own.PATH))
  sshSettings(ssh, { home, PATH: own.PATH, SHELL: own.SHELL }, net)
  // (A program your ssh settings name bare: found on your login shell's PATH, and that folder added
  // to the run's PATH, so the shell ssh starts it with finds it too.)
  if (net.bare.length) {
    const PATH = await yourPath(own)
    for (const name of net.bare) { const p = programOf(name, PATH); if (p.length) { net.exec.push(...p.map(stable)); net.pathDirs.push(path.dirname(p[0])) } }
  }
  yourMemo = { at: Date.now(), key, v: { read, net, sign, signs, conditional, sshCommand: lastOf('core.sshcommand') || null, sshVariant: lastOf('ssh.variant') || null } }
  return yourMemo.v
}
// Your settings an includeIf brings in for this repository (by its git folder, or its branch), the
// few that change how its files read, as -c flags: for files(), whose git folder is Bridge AI's copy
// of the repository's, which git can't match a gitdir: condition against.
const FILE_KEYS = new Set(['core.excludesfile', 'core.attributesfile', 'core.autocrlf', 'core.eol', 'core.safecrlf', 'core.quotepath', 'core.precomposeunicode'])
const wild = (pattern, i) => new RegExp(`^${pattern.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*\*\/|\/\*\*$|\*\*|\*|\?/g, (m) => ({ '**/': '(?:.*/)?', '/**': '/.*', '**': '.*', '*': '[^/]*', '?': '[^/]' })[m])}$`, i ? 'i' : '')
// Whether an includeIf of yours applies to this repository: true, false, or null when Bridge AI can't
// tell (a condition of another kind, or a branch it wasn't given).
function applies(c, gitDirs, branch) {
  const m = /^(gitdir|gitdir\/i|onbranch):(.+)$/.exec(c.cond)
  if (!m) return null
  let p = m[2]
  if (p.endsWith('/')) p += '**'
  if (m[1] === 'onbranch') return branch ? wild(p).test(branch) : null
  if (p.startsWith('~/')) p = path.join(c.home, p.slice(2))
  else if (p.startsWith('./')) p = path.join(c.base, p.slice(2))
  else if (!p.startsWith('/')) p = `**/${p}`
  const re = wild(p, m[1] === 'gitdir/i')
  return gitDirs.filter(Boolean).some((g) => re.test(g))
}
// Bridge AI's own ssh, for a run with the network: never a connection-sharing master of its own
// (ControlMaster=no), so ssh writes no socket or file where your ControlPath says. A connection you
// have open already is still used (the profile lets it connect to its socket), else ssh connects
// directly. { config } (core.sshCommand for the run), { env } (GIT_SSH_COMMAND), or null (left as it
// is): -o ControlMaster=no goes after the first word of your own ssh command when that's OpenSSH
// (named ssh, as git itself tells: GIT_SSH_VARIANT or ssh.variant unset, ssh, auto or simple), or
// "ssh -o ControlMaster=no" when you have none; nothing for a program given by GIT_SSH (it takes no
// options), PuTTY's, or an includeIf of yours Bridge AI can't tell applies.
const openSsh = (cmd) => /^ssh(?:\.exe)?$/i.test(path.basename(firstWord(cmd) || ''))
const noMaster = (cmd) => { const m = /^\s*(?:"[^"]*"|'[^']*'|\S+)/.exec(cmd); return m ? `${m[0]} -o ControlMaster=no${cmd.slice(m[0].length)}` : null }
async function sshFor(env, gitDirs) {
  const mine = await yourFiles(env)
  const here = []
  for (const c of mine.conditional) {
    if (!c.entries.some((e) => e.key === 'core.sshcommand' || e.key === 'ssh.variant')) continue
    const a = applies(c, gitDirs, null)
    if (a == null) return null
    if (a) here.push(...c.entries)
  }
  const lastHere = (key) => here.filter((e) => e.key === key).pop()?.value
  const variant = env.GIT_SSH_VARIANT || lastHere('ssh.variant') || mine.sshVariant
  if (variant && !/^(?:ssh|auto|simple)$/i.test(variant)) return null
  if (env.GIT_SSH_COMMAND) return openSsh(env.GIT_SSH_COMMAND) ? { env: noMaster(env.GIT_SSH_COMMAND) } : null
  const cmd = lastHere('core.sshcommand') || mine.sshCommand
  if (cmd) return openSsh(cmd) ? { config: noMaster(cmd) } : null
  if (env.GIT_SSH) return null
  return { config: 'ssh -o ControlMaster=no' }
}
async function yourFlagsFor(env, gitDirs, branch) {
  const flags = []
  for (const c of (await yourFiles(env)).conditional) {
    if (!applies(c, gitDirs, branch)) continue
    for (const e of c.entries) {
      if (!FILE_KEYS.has(e.key) || !PLAIN.test(e.value)) continue
      const v = /file$/.test(e.key) ? tilde(e.value, c.home) : e.value
      if (!/file$/.test(e.key) || path.isAbsolute(v)) flags.push('-c', `${e.key}=${v}`)
    }
  }
  return flags
}
// Your login shell's PATH (BRIDGE_PATH, else your shell's own answer), asked once: the PATH a program
// your settings name bare is on.
let yourPathOnce = null
const yourPath = (own) => (yourPathOnce ||= process.env.BRIDGE_PATH ? Promise.resolve(process.env.BRIDGE_PATH) : new Promise((resolve) => {
  execFile(own.SHELL || '/bin/sh', ['-lic', 'printf "%s" "$PATH"'], { timeout: 8000 }, (err, out) => resolve(!err && out ? `${out.trim().split('\n').pop()}${path.delimiter}${own.PATH || ''}` : own.PATH || ''))
}))
// The system's services a run with no network may look up: who you are (for ~ and your name) and its
// own logs. (Not your preferences, the clipboard, the window server, other apps or the keychain.)
const QUIET = ['com.apple.system.opendirectoryd.libinfo', 'com.apple.system.opendirectoryd.membership', 'com.apple.system.DirectoryService.libinfo_v1', 'com.apple.system.DirectoryService.membership_v1', 'com.apple.system.notification_center', 'com.apple.system.logger', 'com.apple.logd', 'com.apple.diagnosticd']
// The ones no run of git needs, even one that signs or goes over the network: the clipboard, the
// window server and screen, other apps and Apple events.
const NEVER = ['com.apple.pasteboard.1', 'com.apple.windowserver.active', 'com.apple.coreservices.launchservicesd', 'com.apple.coreservices.appleevents', 'com.apple.screencapture.interactive', 'com.apple.screencaptureui.agent', 'com.apple.dock.server', 'com.apple.tccd']
// A name in a profile's regular expression, whichever its letters' case.
const anyCase = (n) => [...n].map((x) => (/[a-z]/i.test(x) ? `[${x.toLowerCase()}${x.toUpperCase()}]` : /[0-9_-]/.test(x) ? x : `\\${x}`)).join('')
// A run's sandbox: { read, write, net, sign } (paths: realpaths), into a profile.
async function profileOf(jail, env) {
  const mine = await yourFiles(env)
  const progs = gitPrograms(env.PATH)
  const none = gitNothing()
  const net = jail.net ? mine.net : null
  const sign = jail.sign && mine.signs ? mine.sign : null
  const yours = (xs) => xs.filter(Boolean).map(realOrSelf)
  // (The run's own paths are taken as given: realpaths as Bridge AI checked them, never resolved again
  // here, where a link swapped in since would take them somewhere else. Its own folders and yours
  // are resolved.)
  // (The programs your settings name are read too: a script is read by its shell.)
  // (Of Bridge AI's own folder, only the run's own copy of the settings (or an empty folder): never
  // other runs' copies.)
  const read = [...jail.read.filter(Boolean), ...yours([...mine.read, ...progs.read, path.dirname(none.hooks), jail.cwd || here(), ...(net ? [...net.read, ...net.exec] : []), ...(sign ? [...sign.read, ...sign.exec] : [])])]
  const write = [...jail.write.filter(Boolean), ...yours([...(net?.write || []), ...(sign?.write || [])])]
  const exec = [...progs.exec, ...(net?.exec || []), ...(sign?.exec || [])].filter(Boolean)
  const services = (names) => names.map((n) => `(global-name ${sbq(`/${n}`).replace('"/', '"')})`).join(' ')
  return [
    '(version 1)',
    '(allow default)',
    `(deny file-write* (require-not (require-any (literal "/dev/null") (literal "/dev/tty") ${anyOf(write)})))`,
    // (Names it may write nothing at or below, anywhere in a folder it may write in: a later rule wins.)
    ...(jail.never ? [`(deny file-write* (require-any ${jail.never.names.map((n) => `(regex #"^${jail.never.in.replace(/[^A-Za-z0-9/]+/g, '[^/]+')}/(.*/)?${anyCase(n)}(/|$)")`).join(' ')}))`] : []),
    ...(jail.keep?.length ? [`(deny file-write* (require-any ${anyOf(jail.keep)}))`] : []),
    `(deny file-read-data (require-all (require-any ${anyOf(ROOTS())}) (require-not (require-any (literal "/dev/null") ${anyOf(read)}))))`,
    `(deny process-exec* (require-not (require-any ${anyOf(exec)})))`,
    ...(net
      ? [`(deny network-outbound (require-all (remote unix-socket) (require-not (require-any ${[...yours(net.sockets).map((p) => `(remote unix-socket (path-literal ${sbq(p)}))`), ...yours(net.socketDirs).map((p) => `(remote unix-socket (subpath ${sbq(p)}))`), ...net.patterns.map((r) => `(remote unix-socket (path-regex #"${r}"))`)].join(' ')}))))`]
      : sign ? ['(deny network-outbound (remote ip))', '(deny network-inbound (local ip))', '(deny network-bind (local ip))'] : ['(deny network*)']),
    net || sign ? `(deny mach-lookup ${services(NEVER)})` : `(deny mach-lookup (require-not (require-any ${services(QUIET)})))`,
    '(deny signal (require-not (target same-sandbox)))',
    '(deny appleevent-send)',
    '(deny lsopen)',
  ].join('\n')
}
// Before git finds the repository: reads of dir and of the repository Bridge AI finds for it itself
// (the nearest folder up from dir with a .git, what a .git file there names and its common folder,
// when those are git folders (with a HEAD); or the git folder dir is in), and of a --git-dir or
// --work-tree a caller names; no writes.
function lookJail(dir, at) {
  const read = []
  const add = (p) => { const r = p && realOf(p); if (r) read.push(r) }
  const gitFolder = (g) => isFile(path.join(g, 'HEAD'))
  const follow = (g) => {
    if (!gitFolder(g)) return
    add(g)
    const c = small(path.join(g, 'commondir'))?.trim()
    if (c && gitFolder(path.resolve(g, c))) add(path.resolve(g, c))
  }
  const from = path.resolve(dir || '.')
  add(from)
  for (const a of at) {
    const m = /^--(git-dir|work-tree)=(.+)$/.exec(a)
    if (m) (m[1] === 'git-dir' ? follow : add)(path.resolve(from, m[2]))
  }
  for (let d = realOf(from); d;) {
    const g = path.join(d, '.git')
    const st = fs.lstatSync(g, { throwIfNoEntry: false })
    if (st) {
      add(d)
      if (st.isFile()) { const t = /^gitdir:\s*(.+)$/m.exec(small(g) || '')?.[1]?.trim(); if (t) follow(path.resolve(d, t)) } else follow(g)
      break
    }
    if (isFile(path.join(d, 'HEAD')) && fs.lstatSync(path.join(d, 'objects'), { throwIfNoEntry: false })) { follow(d); break }
    const up = path.dirname(d)
    if (up === d) break
    d = up
  }
  return { read, write: [] }
}
// After the checks: the repository's folders as checked (w: whereIs's), more to read, and where it
// may write; net: a fetch or push (or a checkout that downloads Git LFS files); sign: a commit, which
// may be signed; tmp: its own temporary folder (TMPDIR), one it may write in.
// cwd: the folder git starts in, the run's own copy of the settings (else an empty folder).
const repoJail = (w, { read = [], write = [], net = false, sign = false, tmp = null, cwd = null } = {}) => ({ read: [w.real.top, w.real.gitDir, w.real.common, ...read], write: [...write, ...(tmp ? [tmp] : [])], net, sign, tmp, cwd })
// An empty folder of Bridge AI's own, where a run with no copy of its own starts.
let hereMade = null
const here = () => { const h = path.join(looks(), 'here'); if (hereMade !== h) { fs.mkdirSync(h, { recursive: true }); hereMade = h } return h }

// The command git is asked for (after its own options), and where it is in args.
const subOf = (args) => {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-c' || args[i] === '-C') { i++; continue }
    if (!String(args[i]).startsWith('-')) return { sub: args[i], at: i }
  }
  return { sub: null, at: args.length }
}
// No diff program and no textconv wherever git would make a diff, and no git started inside a nested
// repository or a submodule (status, diff, log, show: only its commit compared; fetch, push: none of
// theirs), on the command line, where a .gitmodules can't outrank it (a caller's own choice for these
// taken out first).
const DIFFS = new Set(['diff', 'log', 'show'])
const SUBMODULES = { status: ['--ignore-submodules=dirty'], fetch: ['--no-recurse-submodules', '--no-write-fetch-head'], push: ['--recurse-submodules=no'] }
const theirs = /^--(?:no-)?(?:ignore-submodules|submodule|recurse-submodules)(?:=|$)/
const plainDiffs = (args) => {
  const { sub, at } = subOf(args)
  const add = DIFFS.has(sub) ? ['--no-ext-diff', '--no-textconv', '--submodule=short', '--ignore-submodules=dirty'] : SUBMODULES[sub]
  if (!add) return args
  const end = args.indexOf('--', at + 1)
  const rest = end < 0 ? args.slice(at + 1) : args.slice(at + 1, end)
  return [...args.slice(0, at + 1), ...add, ...rest.filter((a) => !theirs.test(a) && !add.includes(a)), ...(end < 0 ? [] : args.slice(end))]
}
// A remote's name, as git allows one (no space, control character, ~ ^ : ? * [ \, .., @{, //, a
// part starting with a dot or ending .lock) and never one that starts with "-", which git would take
// as an option (--upload-pack=<a command>). Callers check every remote name they take from a
// repository's settings with this, and put --end-of-options before the remote in what they run.
export const remoteName = (n) => typeof n === 'string' && n.length > 0 && n.length <= 200 && !n.startsWith('-') && n !== '@'
  && !/[\x00-\x20\x7f~^:?*[\\]/.test(n) && !/\.\.|@\{|\/\/|^\/|\/$|\.lock(?:\/|$)|(?:^|\/)\./.test(n)
// The options that name a program for the other end of a fetch or push (git takes any unambiguous
// start of an option's name too: --upload-p=<a command>). Never passed: refused.
const PROGRAMS = ['upload-pack', 'receive-pack', 'exec']
const NETS = new Set(['fetch', 'push', 'ls-remote', 'pull', 'clone', 'archive', 'remote', 'submodule'])
const namesProgram = (a) => { const m = /^--(?:no-)?([a-z][a-z-]*)(?:=|$)/.exec(String(a)); return !!m && PROGRAMS.some((o) => o.startsWith(m[1])) }
// Commands that only read what git keeps (never a file's contents, never a change).
const READS = new Set(['rev-parse', 'show-ref', 'for-each-ref', 'log', 'rev-list', 'ls-files', 'check-ignore', 'check-attr', 'check-ref-format', 'cat-file', 'merge-base', 'ls-tree', 'version'])
const readOnly = (sub, rest) => READS.has(sub)
  || (sub === 'symbolic-ref' && rest.filter((a) => !a.startsWith('-')).length <= 1)
  || (sub === 'config' && rest.some((a) => /^(--get|--get-all|--get-regexp|--get-urlmatch|--list|-l)$/.test(a)))
  || (sub === 'remote' && (!rest.length || /^(get-url|-v)$/.test(rest[0])))
  || (sub === 'worktree' && rest[0] === 'list')
  || (sub === 'diff' && treeDiff(rest))
// A diff of what git keeps: the index (--cached), or between commits (a..b, a...b). One with your
// files in it goes through files().
const treeDiff = (rest) => rest.some((a) => a === '--cached' || a === '--staged' || (!a.startsWith('-') && a.includes('..')))
// Commands that read or write the folder's files: files() only (yours() for your commit and push).
const WITH_FILES = new Set(['status', 'add', 'commit', 'checkout', 'switch', 'restore', 'apply', 'rm', 'mv', 'reset', 'stash', 'merge', 'rebase', 'pull', 'cherry-pick', 'revert', 'am', 'read-tree', 'checkout-index', 'diff-files', 'update-index', 'blame', 'grep', 'archive', 'clean'])

// The settings git reads in a folder, each with where it's from: repo, the repository's own (and
// what they bring in); mine, yours and the system's. null when git couldn't read them.
async function settingsOf(prefix, env, jail) {
  const r = await run([...prefix, 'config', '--list', '--show-scope', '-z'], { env, timeout: 10000, jail })
  if (!r.ok) return null
  const parts = r.out.split('\0')
  const repo = []
  const mine = []
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const n = parts[i + 1].indexOf('\n')
    const e = { key: n < 0 ? parts[i + 1] : parts[i + 1].slice(0, n), value: n < 0 ? 'true' : parts[i + 1].slice(n + 1) }
    if (parts[i] === 'local' || parts[i] === 'worktree') repo.push(e)
    else if (parts[i] === 'system' || parts[i] === 'global') mine.push(e)
  }
  return { repo, mine }
}
// Git LFS as `git lfs install` sets itself up: run as it is, wherever it's set (it's git-lfs's own
// program, and what it does is fixed).
const LFS = { clean: ['git-lfs clean -- %f'], smudge: ['git-lfs smudge -- %f', 'git-lfs smudge --skip -- %f'], process: ['git-lfs filter-process', 'git-lfs filter-process --skip'], required: ['true', 'false'] }
const isLfs = (name, d) => name === 'lfs' && Object.entries(d).every(([k, v]) => LFS[k]?.includes(String(v)))
// The filters settings name: Map name -> { clean, smudge, process, required }.
const driversOf = (list) => {
  const out = new Map()
  for (const { key, value } of list) {
    const m = /^filter\.(.+)\.(clean|smudge|process|required)$/.exec(key)
    if (m) out.set(m[1], { ...out.get(m[1]), [m[2]]: value })
  }
  return out
}
// Git LFS as git-lfs sets itself up (all: its filter is copied with the rest already), and where it
// keeps its files (the repository's own folder for them), as lines of a settings file.
const lfsLines = (c, common, { all = false } = {}) => {
  const repoLfs = [...driversOf(c.repo)].find(([n, d]) => (all ? n === 'lfs' : isLfs(n, d)))
  const lfs = !!repoLfs || [...driversOf(c.mine)].some(([n]) => n === 'lfs')
  return [
    ...(repoLfs && !all ? ['[filter "lfs"]', ...Object.entries(repoLfs[1]).map(([k, v]) => `\t${k} = ${inQuotes(v)}`)] : []),
    ...(lfs ? ['[lfs]', `\tstorage = ${inQuotes(path.join(common, 'lfs'))}`] : []),
  ]
}
// Whether Git LFS may download files in a run: set up in your own settings (system or global, as
// git lfs install does), and git-lfs on PATH.
const yourLfs = (c, env) => [...driversOf(c?.mine || [])].some(([n]) => n === 'lfs') && programOf('git-lfs', env?.PATH).length > 0
// The filters only the repository's settings name, as programs Bridge AI won't run (not Git LFS).
export const ownFilters = (c) => [...driversOf(c?.repo || [])].filter(([n, d]) => !isLfs(n, d)).map(([n]) => n)
const bringsIn = (c) => c.repo.some(({ key }) => key === 'include.path' || /^includeif\..+\.path$/.test(key))

export const BRINGS_IN = 'This repository\'s own git settings bring in another file of settings, so Bridge AI doesn\'t change anything in it. Do it in a terminal'
const READ_SETTINGS = 'git couldn\'t read this repository\'s settings'
const ELSEWHERE = 'This repository\'s git settings keep its files in another folder, so Bridge AI doesn\'t change anything in it. Do it in a terminal'
const GITFILE = 'This folder\'s .git points at a git folder kept somewhere else (another repository\'s, or its own kept apart), so Bridge AI doesn\'t read or change anything in it. Use a terminal'
const COMMON = 'This repository\'s git folder says another folder holds its branches and objects (.git/commondir), so Bridge AI doesn\'t read or change anything in it. Use a terminal'
const LINKS = 'This repository\'s git folder links to another folder where git keeps its branches, objects or settings, so Bridge AI doesn\'t read or change anything in it. Use a terminal'
const BORROWS = 'This repository takes objects from another repository (objects/info/alternates), so Bridge AI doesn\'t read or change anything in it. Use a terminal'
const LINKED = 'This repository\'s worktrees folder (.git/worktrees) is a link to another folder, so Bridge AI doesn\'t change anything in it. Do it in a terminal'
const UNKNOWN = (what) => `This repository uses a git extension Bridge AI doesn't know (${what}), so it doesn't change anything in it. Do it in a terminal`
// Why a program that runs git there (gh) isn't run, as a sentence's end, by a refusal.
const WHY = {
  brings: 'this repository\'s own git settings bring in another file of settings, which could have its git run a program of theirs',
  settings: 'git couldn\'t read this repository\'s settings',
  elsewhere: 'this repository\'s git settings keep its files in another folder',
  extension: 'this repository uses a git extension Bridge AI doesn\'t know',
  nested: 'a folder in this repository is a git repository of its own',
  gitfile: 'this folder\'s .git points at a git folder kept somewhere else',
  common: 'this repository\'s git folder says another folder holds its branches and objects',
  borrows: 'this repository takes objects from another repository',
  linked: 'this repository\'s git folder links to another folder where git keeps its branches, objects or settings',
  links: 'this repository\'s worktrees folder (.git/worktrees) is a link to another folder',
  own: 'Bridge AI couldn\'t make its own copy of this repository\'s settings',
}

// ---------- Bridge AI's own settings, for what changes something ----------
// A repository's files must be in a folder dir is in, with a .git there (core.worktree, which could
// be any folder of yours, isn't followed).
const realIn = async (p) => (p ? fs.promises.realpath(p).catch(() => null) : null)
async function within(top, dir) {
  const [realTop, realDir] = await Promise.all([realIn(top), realIn(path.resolve(dir || '.'))])
  return !!realTop && !!realDir && inside(realDir, realTop) && !!(await fs.promises.lstat(path.join(realTop, '.git')).catch(() => null))
}
// Its git folder must be its own too: its top's own .git (or the folder in it that its .git names),
// a worktree's own folder whose gitdir names that top's .git back, or a submodule's (in a
// superproject's .git/modules, the top inside that superproject). A .git file (or a .git that's a
// link) pointing at another repository's git folder isn't followed.
// (g, t: the git folder's and the top's realpaths, each taken once for all the checks and the
// sandbox, so a link swapped in between can't have one check pass on one place and git go to
// another.)
async function ownsGit(g, t) {
  const dotGit = await realIn(path.join(t, '.git'))
  if (!g || !t) return false
  // (The git folder in its top is the one its .git is, or names: never one further down, whose
  // core.worktree names the repository around it, another one's files.)
  if (inside(g, t)) {
    if (g === dotGit) return true
    const named = dotGit && /^gitdir:\s*(.+)$/m.exec(small(dotGit) || '')?.[1]?.trim()
    return !!named && (await realIn(path.resolve(t, named))) === g
  }
  const back = small(path.join(g, 'gitdir'))?.trim()
  if (back && dotGit && (await realIn(path.resolve(g, back))) === dotGit) return true
  const m = /^(.*?)[\\/]\.git[\\/]modules[\\/]/.exec(g)
  return !!m && inside(t, m[1])
}
// And where git keeps its branches, objects, worktrees and settings must be its own: its common
// folder the git folder itself, or (for a worktree) the repository whose worktrees folder holds the
// worktree's own folder; nothing there a link to another folder (settings, HEAD, the index, refs
// and their logs, objects and packs, worktrees); and no objects borrowed from another repository
// (objects/info/alternates, unless in its own git folder). (git takes .git/commondir over
// GIT_COMMON_DIR for where branches are, and objects are the common folder's: one file an agent
// writes in its own .git could otherwise point both at another repository of yours.) null, or
// { refused, skipped, err }. They're looked at just before git runs: a link swapped in between that
// and git's own look is a race in the agent's own git folder, as for any program that reads it.
const IN_COMMON = ['config', 'HEAD', 'index', 'objects', 'refs', 'packed-refs', 'logs', 'reftable', 'worktrees', 'shallow', 'info', 'lfs']
const IN_OWN = ['HEAD', 'index', 'refs', 'logs', 'FETCH_HEAD', 'ORIG_HEAD', 'COMMIT_EDITMSG', 'MERGE_MSG', 'MERGE_HEAD', 'MERGE_MODE', 'SQUASH_MSG', 'AUTO_MERGE', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'info']
const isLink = (p) => !!fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()
// A link anywhere below dir (none followed), or more than `most` things in it.
function linkBelow(dir, most = 100000) {
  const todo = [dir]
  let n = 0
  while (todo.length) {
    const d = todo.pop()
    let list
    try { list = fs.readdirSync(d, { withFileTypes: true }) } catch { continue }
    for (const e of list) {
      if (++n > most || e.isSymbolicLink()) return true
      if (e.isDirectory()) todo.push(path.join(d, e.name))
    }
  }
  return false
}
// The objects folder's own folders (loose objects', pack, info) and its packs: none a link.
const objectsLinked = (objects) => ['', 'pack', 'info'].some((sub) => { try { return fs.readdirSync(path.join(objects, sub), { withFileTypes: true }).some((e) => e.isSymbolicLink()) } catch { return false } })
// Objects borrowed from anywhere but `root` (alternates, and theirs, a few deep).
function borrows(objects, root, depth = 0) {
  const at = path.join(objects, 'info', 'alternates')
  if (!fs.lstatSync(at, { throwIfNoEntry: false })) return false
  const text = small(at, 64 * 1024)
  if (text == null || depth > 4) return true
  for (const raw of text.split('\n')) {
    const l = raw.trim()
    if (!l || l.startsWith('#')) continue
    const p = l.startsWith('"') ? null : realOf(path.resolve(objects, l))
    if (!p || !inside(p, root) || objectsLinked(p) || borrows(p, root, depth + 1)) return true
  }
  return false
}
async function ownStore(g, c) {
  if (!g || !c || (g !== c && path.dirname(g) !== path.join(c, 'worktrees'))) return { refused: 'common', skipped: 'common', err: COMMON }
  const linked = IN_COMMON.some((n) => isLink(path.join(c, n))) || IN_OWN.some((n) => isLink(path.join(g, n)))
    || ['refs', 'logs', 'reftable', 'info'].some((d) => linkBelow(path.join(c, d))) || (g !== c && ['refs', 'logs', 'info'].some((d) => linkBelow(path.join(g, d))))
    || objectsLinked(path.join(c, 'objects'))
  if (linked) return { refused: 'linked', skipped: 'linked', err: LINKS }
  if (borrows(path.join(c, 'objects'), c)) return { refused: 'borrows', skipped: 'borrows', err: BORROWS }
  return { realCommon: c }
}
// Where dir's repository is, checked: { gitDir, common, top } (absolute; with bare, top null for a
// repository with no files of its own), { fail } (not one: git's own answer) or { refused, skipped,
// err } (elsewhere: its settings keep its files in another folder; gitfile, common, linked, borrows).
async function whereIs(at, dir, env, { bare = false } = {}) {
  const jail = lookJail(dir, at)
  const r = await run([...at, 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--show-toplevel'], { env, timeout: 10000, jail })
  if (r.refused) return { refused: r.refused, skipped: 'sandbox', err: r.err }
  let gitDir
  let common
  let top = null
  if (r.ok) [gitDir, common, top] = r.out.split('\n')
  else {
    const b = bare ? await run([...at, 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'], { env, timeout: 10000, jail }) : null
    if (!b?.ok) return { fail: { ok: false, out: '', err: r.err } }
    ;[gitDir, common] = b.out.split('\n')
    // (No files: dir is in the git folder itself, a bare repository's or a .git's.)
    const [g, d] = await Promise.all([realIn(gitDir), realIn(path.resolve(dir || '.'))])
    if (!g || !d || !inside(d, g)) return { refused: 'gitfile', skipped: 'gitfile', err: GITFILE }
  }
  if (!gitDir || !common) return { fail: { ok: false, out: '', err: r.err || 'git couldn\'t say where the repository is' } }
  const real = await checked({ gitDir, common, top, dir })
  return real.refused ? real : { gitDir, common, top, realCommon: real.common, real }
}
// The checks of where a repository is, on realpaths taken once each (and used after for the
// sandbox): its files in a folder dir is in, its git folder its own, its branches and objects its
// own. { top, gitDir, common } (realpaths), or { refused, skipped, err }.
async function checked({ gitDir, common, top, dir }) {
  const [g, c, t, d] = await Promise.all([realIn(gitDir), realIn(common), top ? realIn(top) : null, realIn(path.resolve(dir || '.'))])
  if (top != null && (!t || !d || !inside(d, t) || !fs.lstatSync(path.join(t, '.git'), { throwIfNoEntry: false }))) return { refused: 'elsewhere', skipped: 'elsewhere', err: ELSEWHERE }
  if (top && !(await ownsGit(g, t))) return g && inside(g, t) ? { refused: 'elsewhere', skipped: 'elsewhere', err: ELSEWHERE } : { refused: 'gitfile', skipped: 'gitfile', err: GITFILE }
  const store = await ownStore(g, c)
  return store.refused ? store : { top: t, gitDir: g, common: c }
}

// What's copied from the repository's settings into Bridge AI's own, as plain values (never a
// program): how its files are read (KEEP, as for withFiles), who you are there, its remotes (where a
// fetch or push goes, its addresses rewritten as url.<base>.insteadOf says when that's to an https or
// ssh address, never to a folder here) and its branches' upstreams (what a worktree's branch tracks,
// where gh looks).
const OWN = /^(?:core\.(?:logallrefupdates|sharedrepository)|user\.(?:name|email)|(?:author|committer)\.(?:name|email)|push\.(?:default|autosetupremote)|remote\.pushdefault|remote\..+\.(?:url|pushurl|fetch|push|tagopt|mirror|promisor|partialclonefilter|gh-resolved)|url\..+\.(?:insteadof|pushinsteadof)|branch\..+\.(?:remote|merge|pushremote|gh-merge-base))$/
const UPSTREAM = /^branch\..+\.(?:remote|merge)$/
// A branch or remote name written back to the repository's settings: git's rules for a name, and
// nothing a shell would read as more than a word ($, `, ;, |, a space, quotes and the like).
const PLAIN_NAME = (n) => /^[A-Za-z0-9][A-Za-z0-9._\/+=,@#%-]{0,250}$/.test(String(n)) && !/\.\.|\/\/|@\{|\.lock$|[./]$|\/[.]/.test(n)
// Lines added at the end of the repository's settings file (`real`: its path as it was when the
// repository was checked, links resolved then), never through a link: on a Mac it's opened with
// O_NOFOLLOW_ANY (a link anywhere on its way now, a .git swapped for one say, and it isn't opened);
// elsewhere each folder on its way is looked at first and the file opened with O_NOFOLLOW. Never a
// file with another name too (a hard link). false when it wasn't written.
const O_NOFOLLOW_ANY = 0x20000000
function appendSettings(real, text) {
  let fd = null
  try {
    // (O_NONBLOCK: a FIFO swapped in isn't waited on, it's refused; a file's the same.)
    if (IS_MAC) fd = fs.openSync(real, fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_NONBLOCK | O_NOFOLLOW_ANY)
    else {
      if (IS_WIN) return false
      for (let p = path.dirname(real); p !== path.dirname(p); p = path.dirname(p)) if (isLink(p)) return false
      fd = fs.openSync(real, fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_NONBLOCK | fs.constants.O_NOFOLLOW)
    }
    const st = fs.fstatSync(fd)
    if (!st.isFile() || st.nlink !== 1) return false
    fs.writeSync(fd, `\n${text}`)
    return true
  } catch { return false } finally { if (fd != null) fs.closeSync(fd) }
}
const NETWORK = /^(?:(?:https?|ssh|git\+ssh|ssh\+git):\/\/|[\w.-]+@[\w.-]+:)/i
// The extensions git needs to read the repository, and what each may say. Any other (with
// repositoryformatversion 1, where git itself would refuse it) and nothing is changed; per-worktree
// settings (worktreeConfig) are left out, so no worktree's own config.worktree is read.
const BOOL = /^(?:true|false|yes|no|on|off|1|0)$/i
const EXT = { objectformat: /^(?:sha1|sha256)$/i, compatobjectformat: /^(?:sha1|sha256)$/i, refstorage: /^(?:files|reftable)$/i, relativeworktrees: BOOL, preciousobjects: BOOL, submodulepathconfig: BOOL, partialclone: /^[A-Za-z0-9_.-]{1,100}$/ }
const PLAIN = /^[^\0\r\n]*$/
const NAMED = /^[^\0\r\n"\\]+$/
// key = value as a line of a settings file: [section "sub"] then the name.
const line = (key, value) => {
  const a = key.indexOf('.')
  const b = key.lastIndexOf('.')
  if (a === b) return [`[${key.slice(0, a)}]`, `\t${key.slice(b + 1)} = ${inQuotes(value)}`]
  const sub = key.slice(a + 1, b)
  return NAMED.test(sub) ? [`[${key.slice(0, a)} "${sub}"]`, `\t${key.slice(b + 1)} = ${inQuotes(value)}`] : []
}

// Bridge AI's own settings folder for one command in the repository at `at` (its common folder):
// { env, done, clean, back } or { refused, err } / { fail }. env: git pointed at the repository's
// own folder (GIT_DIR, its HEAD and index), its objects and its files (GIT_WORK_TREE), with
// GIT_COMMON_DIR this folder, whose config is the only repository settings git reads (and its
// worktrees and HEAD the repository's own: links, so a worktree made is the repository's, and a
// branch checked out elsewhere is seen). Branches and their history are kept where the repository
// keeps them (git reads them from GIT_DIR's own folder). done(): the folder gone. clean(r): an answer
// without the folder's name in it. back(): the upstreams git set (--track, push -u) written to the
// repository's settings too.
// o: { repoFilters: the repository's own filters run, as bots' copies have them; checkout: files
// are written (refused when a filter only the repository names would write them); worktrees: a
// worktree is made (the repository's worktrees folder made first, if it has none) }.
async function ownSettings(base, at, dir, env, { repoFilters = false, checkout = false, worktrees = false } = {}) {
  const look = { ...env, GIT_OPTIONAL_LOCKS: '0' }
  const w = await whereIs(at, dir, look)
  if (w.fail || w.refused) return w
  // (Its settings read after the checks, from the repository they checked: git pinned to its git and
  // common folders, in a sandbox of those. Never what its .git names by then.)
  const c = await settingsOf(at, { ...look, GIT_DIR: w.gitDir, GIT_COMMON_DIR: w.common, ...(w.top ? { GIT_WORK_TREE: w.top } : {}) }, repoJail(w))
  if (!c) return { refused: 'settings', err: READ_SETTINGS }
  const wts = fs.lstatSync(path.join(w.common, 'worktrees'), { throwIfNoEntry: false })
  if (wts && !wts.isDirectory()) return { refused: 'links', err: LINKED }
  if (bringsIn(c)) return { refused: 'brings', err: BRINGS_IN }
  if (checkout && !repoFilters) {
    for (const [n, d] of driversOf(c.repo)) {
      if (!isLfs(n, d) && (d.smudge || d.process)) return { refused: 'filters', names: [n], err: `This repository's own git settings have a program of their own write its files as they're checked out (filter "${n}"), which Bridge AI doesn't run for it. Make the worktree in a terminal` }
    }
  }
  const last = (key) => c.repo.filter((e) => e.key === key).pop()?.value
  const version = last('core.repositoryformatversion') ?? '0'
  if (!/^[01]$/.test(version)) return { refused: 'extension', err: UNKNOWN(`repositoryformatversion ${version}`) }
  const ext = []
  for (const { key, value } of c.repo) {
    const m = /^extensions\.(.+)$/.exec(key)
    if (!m || m[1] === 'worktreeconfig' || m[1] === 'noop') continue
    if (EXT[m[1]]?.test(value)) ext.push([key, value])
    else if (version === '1' || EXT[m[1]]) return { refused: 'extension', err: UNKNOWN(m[1]) }
  }
  const lines = ['[core]', `\trepositoryformatversion = ${version}`, '\tbare = false', '\tlogallrefupdates = true']
  for (const { key, value } of c.repo) {
    if (KEEP.has(key) && WORD.test(value)) lines.push(...line(key, value))
    else if (OWN.test(key) && PLAIN.test(value) && (!/^url\./.test(key) || NETWORK.test(key.slice(4)))) lines.push(...line(key, value))
    else if (repoFilters && /^filter\..+\.(?:clean|smudge|process|required)$/.test(key) && PLAIN.test(value)) lines.push(...line(key, value))
  }
  for (const [key, value] of ext) lines.push(...line(key, value))
  lines.push(...lfsLines(c, w.common, { all: repoFilters }))
  let shadow = null
  try {
    shadow = fs.mkdtempSync(path.join(looks(), 'c-'))
    fs.mkdirSync(path.join(shadow, 'refs'))
    fs.mkdirSync(path.join(shadow, 'tmp'))
    fs.writeFileSync(path.join(shadow, 'config'), `${lines.join('\n')}\n`)
    copyIn(path.join(w.realCommon, 'HEAD'), path.join(shadow, 'HEAD'), 4096)
    copyIn(path.join(w.realCommon, 'info', 'exclude'), path.join(shadow, 'info', 'exclude'), 1024 * 1024)
    copyIn(path.join(w.realCommon, 'shallow'), path.join(shadow, 'shallow'), 64 * 1024 * 1024)
    // (The repository's worktrees folder as checked, its realpath: never what .git is now, which a
    // link swapped in since could make another repository's.)
    if (worktrees) fs.mkdirSync(path.join(w.realCommon, 'worktrees'), { recursive: true })
    if (fs.lstatSync(path.join(w.realCommon, 'worktrees'), { throwIfNoEntry: false })?.isDirectory()) fs.symlinkSync(path.join(w.realCommon, 'worktrees'), path.join(shadow, 'worktrees'), 'junction')
  } catch (e) {
    if (shadow) fs.rmSync(shadow, { recursive: true, force: true })
    return { refused: 'own', err: `Bridge AI couldn't make its own copy of the repository's settings: ${e.message}` }
  }
  const pins = { GIT_DIR: w.gitDir, GIT_WORK_TREE: w.top, GIT_COMMON_DIR: shadow, GIT_OBJECT_DIRECTORY: path.join(w.common, 'objects') }
  const names = [...new Set([shadow, realOf(shadow)].filter(Boolean))]
  const main = path.basename(w.common) === '.git' ? path.dirname(w.common) : w.common
  const said = (x) => (typeof x === 'string' ? names.reduce((t, n) => t.split(n).join(main), x) : x)
  return {
    pins,
    top: w.top,
    w,
    shadow,
    tmp: path.join(shadow, 'tmp'),
    lfs: lines.includes('[lfs]'),
    lfsNet: yourLfs(c, env),
    mine: c.mine,
    env: { ...env, ...pins },
    done: () => fs.rmSync(shadow, { recursive: true, force: true }),
    clean: (r) => ({ ...r, out: said(r.out), err: said(r.err) }),
    back: async () => {
      const now = await run([...base, 'config', '--file', path.join(shadow, 'config'), '-z', '--list'], { env: { ...env, ...pins }, timeout: 10000, jail: repoJail(w, { read: [shadow] }) })
      if (!now.ok) return
      const had = new Set(c.repo.filter((e) => UPSTREAM.test(e.key)).map((e) => e.key))
      const remotes = new Set(c.repo.map((e) => /^remote\.(.+)\.url$/.exec(e.key)?.[1]).filter(Boolean))
      const set = new Map()
      for (const e of now.out.split('\0').filter(Boolean)) {
        const n = e.indexOf('\n')
        const m = n > 0 && /^branch\.(.+)\.(remote|merge)$/.exec(e.slice(0, n))
        if (m) set.set(m[1], { ...set.get(m[1]), [m[2]]: e.slice(n + 1) })
      }
      const lines = []
      for (const [branch, u] of set) {
        if (had.has(`branch.${branch}.remote`) || had.has(`branch.${branch}.merge`) || !PLAIN_NAME(branch) || !remotes.has(u.remote) || !PLAIN_NAME(u.remote) || !/^refs\/heads\//.test(u.merge || '') || !PLAIN_NAME(u.merge.slice(11))) continue
        lines.push(`[branch "${branch}"]`, `\tremote = ${inQuotes(u.remote)}`, `\tmerge = ${inQuotes(u.merge)}`)
      }
      if (lines.length) appendSettings(path.join(w.realCommon, 'config'), `${lines.join('\n')}\n`)
    },
  }
}

// git worktree prune and remove, done by Bridge AI itself. prune: a worktree whose folder is gone is
// forgotten (its own folder in the repository's worktrees taken away), never a locked one. remove
// (--force, as Bridge AI asks for it): that worktree's folder taken away, then its own folder in the
// repository's worktrees. git's own prune and remove follow a worktrees folder, or a worktree's own
// folder in it, that's a link to any folder of yours (or is swapped for one while they run), and
// empty it. Here only a worktree's own folder as git makes it (a folder with gitdir, HEAD and
// commondir in it) is ever taken away, and the taking away is done by a program that may write
// nowhere but in the repository's worktrees folder (and the worktree's folder, for remove), as each
// was when looked at: on a Mac, rm under a sandbox profile of its own (sandbox-exec), so a link
// swapped in on its way while it runs takes it nowhere else. Elsewhere each is moved into Bridge AI's
// own folder first, where nothing else reaches it, and only then taken away; the worktrees folder
// is looked at again just before (a race left there: a link swapped in between that look and the move).
const GITS = ['gitdir', 'commondir', 'HEAD', 'ORIG_HEAD', 'FETCH_HEAD', 'index', 'locked', 'config.worktree', 'logs/HEAD']
const SEATBELT = '/usr/bin/sandbox-exec'
const small = (p, max = 4096) => {
  let fd = null
  try {
    fd = fs.openSync(p, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0) | (fs.constants.O_NOFOLLOW || 0))
    const st = fs.fstatSync(fd)
    if (!st.isFile() || st.size > max) return null
    const b = Buffer.alloc(st.size)
    fs.readSync(fd, b, 0, st.size, 0)
    return b.toString('utf8')
  } catch { return null } finally { if (fd != null) fs.closeSync(fd) }
}
const isFile = (p) => !!fs.lstatSync(p, { throwIfNoEntry: false })?.isFile()
// The repository's worktrees folder, if it's a folder of its own inside its git folder (opened, not
// followed, and the same one by its realpath): { all (that realpath), id () }, or null.
function worktreesFolder(common) {
  const all = path.join(common, 'worktrees')
  let fd = null
  try {
    fd = fs.openSync(all, fs.constants.O_RDONLY | (fs.constants.O_DIRECTORY || 0) | (fs.constants.O_NOFOLLOW || 0))
    const st = fs.fstatSync(fd)
    const real = realOf(all)
    const there = real && fs.statSync(real)
    // (common: the repository's common folder as it was checked, a realpath; not resolved again.)
    if (!st.isDirectory() || !there || there.ino !== st.ino || there.dev !== st.dev || path.dirname(real) !== common) return null
    return { all: real, same: () => { const now = fs.lstatSync(all, { throwIfNoEntry: false }); return !!now && now.isDirectory() && now.ino === st.ino && now.dev === st.dev } }
  } catch { return null } finally { if (fd != null) fs.closeSync(fd) }
}
// The worktrees git keeps there: [{ id, own (its own folder), to (its .git, as its gitdir says),
// locked }], each a folder with gitdir, HEAD and commondir in it (nothing else is one).
function worktreesIn(all) {
  return fs.readdirSync(all).map((id) => {
    const own = path.join(all, id)
    if (!fs.lstatSync(own, { throwIfNoEntry: false })?.isDirectory() || !isFile(path.join(own, 'HEAD')) || !isFile(path.join(own, 'commondir'))) return null
    const said = small(path.join(own, 'gitdir'))?.trim()
    return said ? { id, own, to: path.resolve(own, said), locked: !!fs.lstatSync(path.join(own, 'locked'), { throwIfNoEntry: false }) } : null
  }).filter(Boolean)
}
const sb = (p) => `"${String(p).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
// paths taken away by a program that may write only under `within` (realpaths). true when done.
function takeAway(within, paths) {
  if (!paths.length) return Promise.resolve(true)
  if (IS_MAC && !fs.existsSync(SEATBELT)) return Promise.resolve(false) // (no sandbox: nothing taken away)
  if (IS_MAC) {
    const profile = `(version 1)(allow default)(deny file-write* (require-not (require-any ${within.map((p) => `(subpath ${sb(p)})`).join(' ')})))`
    return new Promise((resolve) => execFile(SEATBELT, ['-p', profile, '/bin/rm', '-rf', '--', ...paths], { timeout: 300000, windowsHide: true }, (err) => resolve(!err)))
  }
  return (async () => {
    for (const p of paths) {
      if (!fs.lstatSync(p, { throwIfNoEntry: false })?.isDirectory()) continue
      let away = null
      try {
        away = fs.mkdtempSync(path.join(looks(), 'gone-'))
        fs.renameSync(p, path.join(away, 'x'))
      } catch {
        for (const f of GITS) { try { if (fs.lstatSync(path.join(p, f)).isFile()) fs.unlinkSync(path.join(p, f)) } catch { /* not there */ } }
        for (const d of ['logs', '.']) { try { fs.rmdirSync(path.resolve(p, d)) } catch { /* more in it */ } }
      }
      if (away) await fs.promises.rm(away, { recursive: true, force: true })
    }
    return true
  })()
}
async function forget(common, rest) {
  if (!fs.lstatSync(path.join(common, 'worktrees'), { throwIfNoEntry: false })) return { ok: true, out: '', err: '' }
  const wt = worktreesFolder(common)
  if (!wt) return { ok: false, out: '', err: LINKED, refused: 'links' }
  const list = worktreesIn(wt.all)
  let done
  if (rest[0] === 'prune') {
    const gone = list.filter((w) => !w.locked && !fs.existsSync(w.to)).map((w) => w.own)
    if (!wt.same()) return { ok: false, out: '', err: LINKED, refused: 'links' }
    done = await takeAway([wt.all], gone)
  } else {
    // The folder must be the worktree's own, as git checks it before it removes one: a folder, not a
    // link, where its name says it is, with a .git file naming this worktree's own folder here, which
    // names that .git back. Then it's taken away by that path, as checked, never resolved again. (A
    // worktree folder an agent swapped for a link to another repository of yours: not removed.)
    const folder = rest.slice(1).filter((a) => !a.startsWith('-')).pop()
    const abs = folder ? path.resolve(folder) : null
    const parent = abs && realOf(path.dirname(abs))
    const real = parent ? path.join(parent, path.basename(abs)) : null
    const dotGit = real && path.join(real, '.git')
    const said = real && fs.lstatSync(abs, { throwIfNoEntry: false })?.isDirectory() && realOf(abs) === real && isFile(dotGit) ? /^gitdir:\s*(.+)$/m.exec(small(dotGit) || '')?.[1]?.trim() : null
    const own = said ? realOf(path.resolve(real, said)) : null
    const w = own && list.find((x) => x.own === own && x.to && realOf(x.to) === dotGit)
    if (!w) return { ok: false, out: '', err: `fatal: '${folder}' is not a working tree of this repository (a link, or a .git that doesn't name its own folder here)` }
    if (w.locked) return { ok: false, out: '', err: `fatal: '${folder}' is locked` }
    if (!wt.same()) return { ok: false, out: '', err: LINKED, refused: 'links' }
    done = await takeAway([wt.all, real], [real, w.own])
  }
  try { fs.rmdirSync(path.join(wt.all)) } catch { /* other worktrees */ }
  return done ? { ok: true, out: '', err: '' } : { ok: false, out: '', err: 'Bridge AI couldn\'t take all of it away' }
}

// A folder of the repository's that's a repository of its own (has a .git): a submodule's (a gitlink
// in the index) or one not added yet. Its path, or null.
const NESTED = (p) => `A folder in it, ${p}, is a git repository of its own, so Bridge AI doesn't add its changes: git would run that repository's own programs. Do it in a terminal`
async function nestedRepository(at, s) {
  const env = { ...s.env, GIT_OPTIONAL_LOCKS: '0' }
  const [index, others] = await Promise.all([
    run([...at, 'ls-files', '--stage', '-z'], { env, timeout: 60000, jail: repoJail(s.w, { read: [s.shadow] }) }),
    run([...at, 'ls-files', '--others', '--exclude-standard', '-z'], { env, timeout: 60000, jail: repoJail(s.w, { read: [s.shadow] }) }),
  ])
  if (!index.ok || !others.ok) {
    const r = index.ok ? others : index
    return { failed: r.timedOut ? 'git took too long' : String(r.err || '').trim().split('\n')[0] || 'git said nothing' }
  }
  const gitlinks = index.out.split('\0').filter((l) => l.startsWith('160000 ')).map((l) => l.slice(l.indexOf('\t') + 1))
  const folders = others.out.split('\0').filter((p) => p.endsWith('/')).map((p) => p.slice(0, -1))
  return [...gitlinks, ...folders].find((p) => fs.lstatSync(path.join(s.top, p, '.git'), { throwIfNoEntry: false })) || null
}
// The folder a git worktree add makes (its first argument that isn't an option), as a path.
const newWorktree = (dir, rest) => {
  for (let i = 1; i < rest.length; i++) {
    const a = rest[i]
    if (a === '-b' || a === '-B' || a === '--reason') { i++; continue }
    if (!a.startsWith('-')) return path.resolve(dir || '.', a)
  }
  return null
}
// Where a new worktree's folder will be, for its sandbox: the first of it and the folders on its way
// that isn't there yet, under the realpath of the one that is (git makes the rest).
function beingMade(made) {
  let at = made
  while (!fs.lstatSync(path.dirname(at), { throwIfNoEntry: false }) && path.dirname(at) !== at) at = path.dirname(at)
  const parent = realOf(path.dirname(at))
  return parent ? path.join(parent, path.basename(at)) : null
}
// A new worktree's .git file, pointed at the repository's own folder for it. git from 2.55 on
// writes there the path it was given for the repository's worktrees folder, which for Bridge AI's
// own worktree add is through its copy of the settings (gone once git finishes), where earlier git
// wrote its realpath: so it's written as earlier git wrote it, when it names that copy's worktrees
// folder and the repository's own folder for it names the new worktree back. null, or why not.
function ownWorktreeLink(made, s) {
  const dotGit = path.join(made, '.git')
  const said = /^gitdir:\s*(.+)$/m.exec(small(dotGit) || '')?.[1]?.trim()
  if (!said) return `its folder has no .git file naming the repository (${made})`
  const named = path.resolve(made, said)
  if (!s.shadow || !s.w?.realCommon) return 'Bridge AI lost track of its copy of the settings'
  const copies = [s.shadow, realOf(s.shadow)].filter(Boolean).map((x) => path.join(x, 'worktrees'))
  if (!copies.includes(path.dirname(named))) return null
  const id = path.basename(named)
  const own = path.join(s.w.realCommon, 'worktrees', id)
  const back = small(path.join(own, 'gitdir'))?.trim()
  if (!back || !realOf(dotGit) || realOf(path.resolve(own, back)) !== realOf(dotGit)) return `the repository's own folder for it (${own}) doesn't name it back`
  const fd = fs.openSync(dotGit, fs.constants.O_WRONLY | fs.constants.O_TRUNC | (fs.constants.O_NOFOLLOW || 0))
  try { fs.writeSync(fd, `gitdir: ${own}\n`) } finally { fs.closeSync(fd) }
  return null
}
// A fetch or push's remote when it's a folder on this computer, as git itself says where the remote
// is (its address with insteadOf applied): { local: true, folder } (folder: its realpath, for the
// sandbox (read for a fetch, written for a push), when your own settings allow one
// (protocol.file.allow), else null). null when the remote isn't a folder here. (Such a fetch or push
// gets no network and none of your secrets: the git it starts there runs that repository's own
// settings, which whoever made it chose.)
async function remoteFolder(base, at, sub, rest, s) {
  const name = rest.find((a) => !a.startsWith('-'))
  if (!name) return null
  const jail = repoJail(s.w, { read: [s.shadow] })
  const env = { ...s.env, GIT_OPTIONAL_LOCKS: '0' }
  // (Every address a push goes to: git pushes to each of a remote's push addresses.)
  const r = sub === 'push' ? await run([...at, 'remote', 'get-url', '--push', '--all', '--end-of-options', name], { env, timeout: 10000, jail }) : await run([...at, 'ls-remote', '--get-url', '--end-of-options', name], { env, timeout: 10000, jail })
  const urls = r.ok ? r.out.split('\n').map((u) => u.trim()).filter(Boolean) : []
  // (git's own rule: file://, or no scheme and no host: before the first slash.)
  const localOf = (url) => (/^file:\/\//i.test(url) ? decodeURIComponent(url.slice(7)) : !/^[a-z][a-z0-9+.-]*:\/\//i.test(url) && !/^[^/]*:/.test(url) ? path.resolve(s.top || s.w.gitDir, url) : null)
  const local = urls.map(localOf).find(Boolean)
  if (!local) return null
  const allow = s.mine.filter((e) => e.key === 'protocol.file.allow').pop()?.value
  const folder = /^(?:always|user)$/.test(allow || '') ? realOf(local) : null
  // (Only a git folder, or a folder with one, and never one your home or another of your own
  // folders is in.)
  if (!folder || ROOTS().some((x) => inside(x, folder)) || path.dirname(folder) === folder) return { local: true, folder: null }
  return { local: true, folder: isFile(path.join(folder, 'HEAD')) || fs.lstatSync(path.join(folder, '.git'), { throwIfNoEntry: false }) ? folder : null }
}
// Commands that check files out (and so may download Git LFS files), and ones that make a commit.
const CHECKS_OUT = new Set(['checkout', 'switch', 'reset', 'restore', 'stash', 'merge', 'rebase', 'cherry-pick', 'revert', 'read-tree', 'checkout-index', 'pull', 'am'])
const SIGNS = new Set(['commit', 'tag', 'merge', 'rebase', 'cherry-pick', 'revert', 'am', 'commit-tree', 'pull'])
// A command that changes something, or goes over the network, with Bridge AI's own settings.
async function owned(base, dir, args, o, env, { sub, rest }) {
  const at = [...base, ...(o.prefix || []), ...(dir ? ['-C', dir] : [])]
  if (sub === 'worktree' && (rest[0] === 'prune' || (rest[0] === 'remove' && rest.includes('--force')))) {
    const w = await whereIs(at, dir, { ...env, GIT_OPTIONAL_LOCKS: '0' })
    if (w.fail) return w.fail
    if (w.refused) return { ok: false, out: '', err: w.err, refused: w.refused, skipped: w.skipped }
    try { return await forget(w.realCommon, rest) } catch (e) { return { ok: false, out: '', err: e.message } }
  }
  const add = sub === 'worktree' && rest[0] === 'add'
  const s = await ownSettings(base, at, dir, env, { repoFilters: o.repoFilters, checkout: add && !rest.includes('--no-checkout'), worktrees: add })
  if (s.fail) return s.fail
  if (s.refused) return { ok: false, out: '', err: s.err, refused: s.refused, ...(s.skipped ? { skipped: s.skipped } : {}) }
  // (git add looks at a submodule's files by starting a git inside it, with that repository's own
  // settings, whatever .gitmodules asks of it, and add can't be told otherwise: so a folder that's a
  // repository of its own is refused before any add.)
  if (sub === 'add') {
    const inner = await nestedRepository(at, s)
    if (inner?.failed) { s.done(); return { ok: false, out: '', err: `git couldn't list the repository's files, so Bridge AI didn't add anything: ${inner.failed}` } }
    if (inner) { s.done(); return { ok: false, out: '', err: NESTED(inner), refused: 'nested' } }
  }
  // (Its sandbox: it writes in the repository's git and common folders, Bridge AI's own settings
  // folder for it and the temporary folder; in its files only for what changes them (bots' add,
  // commit, reset, checkout); and in the folder a new worktree goes in.)
  const files = WITH_FILES.has(sub)
  const made = add ? newWorktree(dir, rest) : null
  const madeAt = made ? beingMade(made) : null
  const remote = o.net ? await remoteFolder(base, at, sub, rest, s) : null
  const there = remote?.folder || null
  // (A checkout in a repository with Git LFS files may download them: the network and your
  // credentials, as for a fetch. A commit may be signed: your signing program, when your settings
  // sign them.)
  // (Git LFS as your own settings set it up, and git-lfs there: never because of the repository's
  // own settings, which an agent can write.)
  const smudges = s.lfsNet && (CHECKS_OUT.has(sub) || (add && !rest.includes('--no-checkout')))
  const jail = repoJail(s.w, { read: [s.shadow, ...(madeAt ? [madeAt] : []), ...(there ? [there] : [])], write: [s.w.real.gitDir, s.w.real.common, s.shadow, ...(files ? [s.w.real.top] : []), ...(madeAt ? [madeAt] : []), ...(there && sub === 'push' ? [there] : [])], net: (!!o.net && !remote?.local) || smudges, sign: SIGNS.has(sub), tmp: s.tmp, cwd: s.shadow })
  try {
    // (A new worktree's paths written absolute, whatever your settings say: git would write relative
    // ones from Bridge AI's copy of the settings, not from the repository.)
    // (A run with the network never uses a remote that's a folder here, whatever your settings
    // allow: only a run with none does, and then without your secrets.)
    const ssh = jail.net ? await sshFor(s.env, [s.w.real.gitDir, s.w.gitDir]).catch(() => null) : null
    const r = await run([...at, ...(add ? ['-c', 'worktree.useRelativePaths=false'] : []), ...(jail.net ? ['-c', 'protocol.file.allow=never'] : []), ...(ssh?.config ? ['-c', `core.sshCommand=${ssh.config}`] : []), ...plainDiffs(args)], { ...o, env: { ...s.env, ...more(o.env), ...(ssh?.env ? { GIT_SSH_COMMAND: ssh.env } : {}), ...s.pins }, jail })
    if (r.ok && add) {
      let why = made ? null : 'git didn\'t say where'
      try { why ||= ownWorktreeLink(made, s) } catch (e) { why = e.message }
      if (why) return s.clean({ ok: false, out: r.out, err: `git made the worktree, but Bridge AI couldn't point it at its repository: ${why}` })
    }
    if (r.ok && (add || (sub === 'push' && rest.some((a) => a === '-u' || a === '--set-upstream')))) await s.back()
    return s.clean(r)
  } finally {
    s.done()
  }
}

// git on what git keeps, in dir (null: where the server is). { ok, out, err } (out as git wrote it),
// with refused when it wasn't run for safety (skipped: 'elsewhere', when its settings keep its files
// in another folder). o: { timeout, input, bytes, net, repoFilters, attributes, prefix (git's own
// options before -C), env (more of it, for git-lfs) }. repoFilters: the repository's filters run,
// for a bot's copy of your own checkout, which no agent writes (botchanges.js, botwrite.js).
// rev-parse --show-toplevel goes first in its args: the top it says is checked (never core.worktree's
// somewhere else).
export async function git(dir, args, o = {}) {
  if (!(await gitReady())) return { ok: false, out: '', err: NO_GIT, noGit: true }
  let base
  try { base = [...SAFE(o), ...(o.net ? NET : [])] } catch (e) { return { ok: false, out: '', err: e.message } }
  const { sub, at } = subOf(args)
  const rest = args.slice(at + 1)
  if (!o.repoFilters && (WITH_FILES.has(sub) || (sub === 'diff' && !treeDiff(rest)))) throw new Error(`git ${sub} reads or writes the folder's files: run it with files()`)
  if (sub === 'config' && !readOnly(sub, rest)) throw new Error('git config that changes a setting would change only Bridge AI\'s own copy of them here')
  // (A fetch or push never takes a program for the other end from its arguments, whatever a remote's
  // name says: any option naming one, before --end-of-options, and it isn't run.)
  if (o.net || NETS.has(sub)) {
    const end = rest.indexOf('--end-of-options')
    if ([...args.slice(0, at), ...(end < 0 ? rest : rest.slice(0, end))].some(namesProgram)) return { ok: false, out: '', err: 'Bridge AI doesn\'t run git with an option that names a program for the other end (a remote whose name starts with --?)', refused: 'option' }
  }
  const top = sub === 'rev-parse' && rest.includes('--show-toplevel')
  if (top && rest.find((a) => !a.startsWith('--path-format=')) !== '--show-toplevel') throw new Error('git rev-parse --show-toplevel goes first, so the top it says can be checked')
  const env = { ...ENV({ net: o.net }), ...(o.attributes === 'repo' ? { GIT_ATTR_NOSYSTEM: '1' } : {}) }
  if (o.net || !readOnly(sub, rest)) return owned(base, dir, args, o, env, { sub, rest })
  // (Reads too: in the repository git finds there, checked as for a change (its files, git folder,
  // branches and objects its own), and only there.)
  let pins = {}
  let jail = { read: [], write: [] }
  if (dir && sub !== 'version') {
    const w = await whereIs([...base, ...(o.prefix || []), '-C', dir], dir, { ...env, GIT_OPTIONAL_LOCKS: '0' }, { bare: true })
    if (w.fail) return w.fail
    if (w.refused) return { ok: false, out: '', err: w.err, refused: w.refused, skipped: w.skipped }
    if (!o.prefix?.length) pins = { GIT_DIR: w.gitDir, GIT_COMMON_DIR: w.common, ...(w.top ? { GIT_WORK_TREE: w.top } : {}), GIT_OBJECT_DIRECTORY: path.join(w.common, 'objects') }
    jail = repoJail(w)
  }
  const r = await run([...base, ...(o.prefix || []), ...(dir ? ['-C', dir] : []), ...plainDiffs(args)], { ...o, env: { ...env, GIT_OPTIONAL_LOCKS: '0', ...more(o.env), ...pins }, jail })
  if (top && r.ok && !(await within(String(r.out).split('\n')[0], dir))) return { ok: false, out: '', err: SKIPPED.elsewhere, skipped: 'elsewhere' }
  return r
}

// The environment for a program that runs git in a repository itself (gh), for as long as it runs:
// Bridge AI's own settings as for git() (the repository's own aren't read, nor are any it brings
// in), and no network for git. { env, done } (done(): call it once the program has finished), or
// { refused, why } (why: the reason, to end a sentence that says what wasn't done).
export async function guardEnv(dir) {
  let base
  try { base = SAFE() } catch (e) { return { refused: 'nothing', why: e.message } }
  const s = await ownSettings(base, [...base, '-C', dir], dir, ENV())
  if (s.fail) return { refused: 'settings', why: WHY.settings }
  if (s.refused) return { refused: s.refused, why: WHY[s.refused] || s.err }
  // (gh's git sees an empty folder for the repository's files: gh only counts what isn't committed
  // with them, and git status there can't start a git inside a nested repository or a submodule,
  // which gh's own command line can't be told not to. Nor does it write the index.)
  let files
  try { files = fs.mkdirSync(path.join(s.pins.GIT_COMMON_DIR, 'files'), { recursive: true }) || path.join(s.pins.GIT_COMMON_DIR, 'files') } catch (e) { s.done(); return { refused: 'own', why: WHY.own } }
  return { env: { ...s.env, GIT_WORK_TREE: files, GIT_OPTIONAL_LOCKS: '0', ...asEnv(fromFlags(base)) }, done: s.done }
}

// ---------- Bridge AI's own copy of a repository's settings ----------
const realOf = (p) => { try { return fs.realpathSync.native(p) } catch { return null } }
const inside = (p, dir) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep)
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/
const BRANCH = /^refs\/heads\/(?!.*\.\.)(?!.*\/\/)(?!.*\.lock$)[^\0-\x20~^:?*[\\]+(?<![/.])$/
// Settings copied from the repository's (only these, and only plain words): how its files are read.
const KEEP = new Set(['core.ignorecase', 'core.precomposeunicode', 'core.filemode', 'core.symlinks', 'core.autocrlf', 'core.eol', 'core.safecrlf', 'core.checkstat', 'core.trustctime', 'core.untrackedcache', 'core.sparsecheckout', 'core.sparsecheckoutcone', 'core.splitindex', 'core.protectntfs', 'core.protecthfs', 'core.longpaths', 'core.quotepath', 'index.sparse', 'index.version', 'index.skiphash'])
const WORD = /^[A-Za-z0-9_.-]{1,40}$/
const inQuotes = (v) => `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
// A file of the repository's (a plain file, not a link, at most `max` bytes) copied in, if it's there:
// opened once, never through a link (on a Mac a link anywhere on its way and it isn't opened: from is
// a realpath as checked; elsewhere its last part isn't followed), and copied from that open file, so a
// link swapped in after a look can't put another file in its place. How many bytes were copied.
const copyIn = (from, to, max) => {
  let fd = null
  let out = null
  try {
    fd = fs.openSync(from, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0) | (IS_MAC ? O_NOFOLLOW_ANY : (fs.constants.O_NOFOLLOW || 0)))
    const st = fs.fstatSync(fd)
    if (!st.isFile() || st.size > max) return 0
    fs.mkdirSync(path.dirname(to), { recursive: true })
    out = fs.openSync(to, 'wx', 0o600)
    const buf = Buffer.alloc(Math.min(st.size, 1024 * 1024) || 1)
    let done = 0
    for (let n; done < st.size && (n = fs.readSync(fd, buf, 0, Math.min(buf.length, st.size - done), done)) > 0; done += n) fs.writeSync(out, buf, 0, n)
    return done
  } catch { return 0 } finally {
    if (fd != null) fs.closeSync(fd)
    if (out != null) fs.closeSync(out)
  }
}

// The folder the copies are made in: any left from a run that never finished (the server stopped
// midway) taken away once they're a few minutes old, the first time one is made.
let swept = false
const looks = () => {
  const dir = realOrSelf(ensureDir(dataFile('git', 'looks'))) // (its realpath: what's made in it is named by one)
  if (!swept) {
    swept = true
    for (const n of fs.readdirSync(dir)) {
      const p = path.join(dir, n)
      try { if (Date.now() - fs.lstatSync(p).mtimeMs > 10 * 60_000) fs.rmSync(p, { recursive: true, force: true }) } catch { /* gone, or in use */ }
    }
  }
  return dir
}

export const SKIPPED = {
  elsewhere: 'This repository\'s git settings keep its files in another folder, so Bridge AI doesn\'t read them here',
  gitfile: 'This folder\'s .git points at a git folder kept somewhere else (another repository\'s, or its own kept apart), so Bridge AI doesn\'t read it here',
  common: 'This repository\'s git folder says another folder holds its branches and objects (.git/commondir), so Bridge AI doesn\'t read it here',
  linked: 'This repository\'s git folder links to another folder where git keeps its branches, objects or settings, so Bridge AI doesn\'t read it here',
  borrows: 'This repository takes objects from another repository (objects/info/alternates), so Bridge AI doesn\'t read it here',
}
// A folder git couldn't read as a repository, as a sentence: why Bridge AI didn't read it, or git's
// own reason (its first line).
export const NOT_REPO = (r) => (r?.skipped && SKIPPED[r.skipped]) || `This folder isn't a git repository${String(r?.err || '').trim() ? ` (git said: ${String(r.err).trim().split('\n')[0].slice(0, 300)})` : ''}`
// Why, as a few words, for a line that says the changes weren't read.
export const SKIPPED_WHY = { gitfile: WHY.gitfile, common: WHY.common, linked: WHY.linked, borrows: WHY.borrows }

// fn(run, facts) with a copy of the repository's settings made for it, gone after: run(args, o) is
// git on dir's files with it (o.write: it may change them and the index; o.cwd: entered there, the
// repository's top, say, rather than dir). facts: { top, gitDir,
// common, format (how it names contents: 'sha1' or 'sha256'), branch (null when detached), sha (null before the first commit), own (filters only the
// repository names, which aren't run: a file that goes through one may read as changed) }. Not a
// repository: { ok: false, notRepo }. One whose settings keep its files elsewhere: { ok: false,
// skipped: 'elsewhere' } (never followed: that could be any folder of yours); one whose git folder,
// branches or objects aren't its own (whereIs): skipped 'gitfile', 'common', 'linked' or 'borrows'.
export async function withFiles(dir, fn) {
  if (!(await gitReady())) return { ok: false, out: '', err: NO_GIT, noGit: true }
  let base
  try { base = SAFE() } catch (e) { return { ok: false, out: '', err: e.message } }
  const env = { ...ENV(), GIT_OPTIONAL_LOCKS: '0' }
  const at = await run([...base, '-C', dir, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-dir', '--git-common-dir', '--show-object-format'], { env, timeout: 10000, jail: lookJail(dir, []) })
  if (at.refused) return { ok: false, out: '', err: at.err, skipped: 'sandbox' }
  if (!at.ok) return { ok: false, out: '', err: at.err, notRepo: true }
  const [top, gitDir, common, format] = at.out.split('\n')
  if (!top || !gitDir || !common) return { ok: false, out: '', err: SKIPPED.elsewhere, skipped: 'elsewhere' }
  const real = await checked({ gitDir, common, top, dir })
  if (real.refused) return { ok: false, out: '', err: SKIPPED[real.skipped], skipped: real.skipped }
  const realTop = real.top
  // (Its branch, commit and settings read in the repository just checked, in a sandbox of those
  // folders.)
  const w = { real }
  const there = { ...env, GIT_DIR: gitDir, GIT_WORK_TREE: top, GIT_OBJECT_DIRECTORY: path.join(common, 'objects') }
  const [ref, head, c] = await Promise.all([
    run([...base, '-C', dir, 'symbolic-ref', '-q', 'HEAD'], { env: there, timeout: 10000, jail: repoJail(w) }),
    run([...base, '-C', dir, 'rev-parse', '-q', '--verify', 'HEAD^{commit}'], { env: there, timeout: 10000, jail: repoJail(w) }),
    settingsOf([...base, '-C', dir], there, repoJail(w)),
  ])
  if (!c) return { ok: false, out: '', err: READ_SETTINGS }
  const branch = ref.ok && BRANCH.test(ref.out.trim()) ? ref.out.trim() : null
  const sha = head.ok && SHA.test(head.out.trim()) ? head.out.trim() : null
  const lines = ['[core]', `\trepositoryformatversion = ${format === 'sha256' ? 1 : 0}`, '\tbare = false']
  for (const { key, value } of c.repo) {
    if (!KEEP.has(key) || !WORD.test(value)) continue
    const [section, name] = key.split('.')
    lines.push(`[${section}]`, `\t${name} = ${value}`)
  }
  if (format === 'sha256') lines.push('[extensions]', '\tobjectformat = sha256')
  lines.push(...lfsLines(c, common))
  const lfs = lines.includes('[lfs]')
  const lfsNet = yourLfs(c, env)
  let shadow = null
  try {
    shadow = fs.mkdtempSync(path.join(looks(), 'r-'))
    fs.mkdirSync(path.join(shadow, 'refs', 'heads'), { recursive: true })
    fs.mkdirSync(path.join(shadow, 'tmp'))
    fs.mkdirSync(path.join(shadow, 'refs', 'tags'))
    fs.writeFileSync(path.join(shadow, 'config'), `${lines.join('\n')}\n`)
    fs.writeFileSync(path.join(shadow, 'HEAD'), branch ? `ref: ${branch}\n` : sha ? `${sha}\n` : 'ref: refs/heads/main\n')
    if (branch && sha) {
      fs.mkdirSync(path.dirname(path.join(shadow, ...branch.split('/'))), { recursive: true })
      fs.writeFileSync(path.join(shadow, ...branch.split('/')), `${sha}\n`)
    }
    copyIn(path.join(w.real.common, 'info', 'exclude'), path.join(shadow, 'info', 'exclude'), 1024 * 1024)
    copyIn(path.join(w.real.gitDir, 'info', 'sparse-checkout'), path.join(shadow, 'info', 'sparse-checkout'), 1024 * 1024)
    // (A split index's shared part: the newest two, at most 256 MB between them; git's own expire
    // the older ones.)
    let left = 256 * 1024 * 1024
    const shared = fs.readdirSync(w.real.gitDir).filter((x) => /^sharedindex\.[0-9a-f]{40,64}$/.test(x)).map((n) => ({ n, t: fs.lstatSync(path.join(w.real.gitDir, n), { throwIfNoEntry: false })?.mtimeMs || 0 })).sort((a, b) => b.t - a.t).slice(0, 2)
    for (const { n } of shared) left -= copyIn(path.join(w.real.gitDir, n), path.join(shadow, n), left)
  } catch (e) {
    if (shadow) fs.rmSync(shadow, { recursive: true, force: true })
    return { ok: false, out: '', err: `Bridge AI couldn't make its copy of the repository's settings: ${e.message}` }
  }
  const theirs = await yourFlagsFor(env, [real.gitDir, gitDir], branch ? branch.slice('refs/heads/'.length) : null).catch(() => [])
  // (only: a folder in the repository (a realpath) this run may write in, and nowhere else of yours, nor
  // in the repository's git folder; never: names it may write nothing at or below there either.
  // plain: its files as they are on the disk, byte for byte: no line endings, keywords, encoding or
  // filter of the repository's attributes, and no Git LFS.
  // objects: git's objects are read there instead, a folder of Bridge AI's own: git apply takes a file
  // it has the hash of from the objects it's given, without looking at what's in it, and whoever writes
  // the repository's could leave something else under that name.)
  const asIs = () => { const f = path.join(shadow, 'info', 'attributes'); if (!fs.existsSync(f)) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, AS_IS) } }
  const inShadow = (args, { write = false, cwd = dir, env: more = {}, only = null, never = null, plain = false, objects = null, ...o } = {}) => (plain && asIs(), run([...base, ...theirs, ...(plain ? ['-c', 'core.autocrlf=false'] : []), ...(lfsNet && write && !plain ? ['-c', 'protocol.file.allow=never'] : []), '-C', cwd, ...plainDiffs(args)], {
    ...o,
    // (Its sandbox: it writes its files and the index only when asked to, and Bridge AI's copy.)
    // (Git LFS keeps what it cleans in the repository's own lfs folder, and a change to files may
    // download some, as a fetch would.)
    jail: { ...(only ? { never: never ? { in: only, names: never } : null, keep: [w.real.gitDir, w.real.common] } : {}), ...repoJail(w, { read: [shadow, objects], write: [shadow, ...(lfs && !plain ? [path.join(w.real.common, 'lfs')] : []), ...(!write ? [] : only ? [only] : [w.real.top, w.real.gitDir])], net: lfsNet && write && !plain, tmp: path.join(shadow, 'tmp'), cwd: shadow }) },
    env: { ...ENV(), GIT_DIR: shadow, GIT_WORK_TREE: top, GIT_OBJECT_DIRECTORY: objects || path.join(common, 'objects'), GIT_INDEX_FILE: path.join(gitDir, 'index'), ...(write ? {} : { GIT_OPTIONAL_LOCKS: '0' }), ...more },
  }))
  try {
    return await fn(inShadow, { top, gitDir, common, format: format === 'sha256' ? 'sha256' : 'sha1', branch: branch ? branch.slice('refs/heads/'.length) : null, sha, own: ownFilters(c) })
  } finally {
    fs.rmSync(shadow, { recursive: true, force: true })
  }
}
// What a file is on the disk, whatever a .gitattributes says of it (info/attributes outranks those).
export const AS_IS = '* -text -eol -crlf -ident -filter -working-tree-encoding !diff !merge !whitespace !conflict-marker-size\n'

// git in a repository Bridge AI made itself, for a subagent's copy (agentcopy.js): its git folder and
// the folder its files are in now, both Bridge AI's own. It has no settings but the ones Bridge AI
// wrote there: not yours, the system's or any project's, and on a Mac its sandbox reads and writes
// that git folder, and reads (write: writes too) that folder of files, and nothing else of yours.
// index: another index than its own.
export async function ownRepo(gitDir, work, args, { write = false, index = null, env = {}, ...o } = {}) {
  if (!(await gitReady())) return { ok: false, out: '', err: NO_GIT, noGit: true }
  let base
  try { base = SAFE({ attributes: 'repo' }) } catch (e) { return { ok: false, out: '', err: e.message } }
  const mine = ENV()
  // (Nor the ignore list git reads from your home when no setting names one: what your own ignore there
  // is yours to know of, not a file less in what's compared.)
  return run([...base, '-c', `core.excludesFile=${os.devNull}`, '-C', work || gitDir, ...plainDiffs(args)], {
    ...o,
    jail: { read: [gitDir, work], write: [gitDir, ...(write ? [work] : [])], cwd: gitDir, tmp: path.join(gitDir, 'tmp'), env: mine },
    env: { ...mine, ...more(env), GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1', GIT_ATTR_NOSYSTEM: '1', GIT_DIR: gitDir, GIT_WORK_TREE: work || gitDir, ...(index ? { GIT_INDEX_FILE: index } : {}) },
  })
}

// One command on dir's files (withFiles): { ok, out, err, notRepo, skipped }.
export const files = (dir, args, o = {}) => withFiles(dir, (run) => run(args, o))

// Your own commit or push (Changes' Commit and Push): as in your terminal, the file-system monitor off.
// (No git started inside a nested repository or a submodule either, nor anything pushed from one.)
export async function yours(dir, args, { env, timeout = 20000, input = '' } = {}) {
  if (!(await gitReady())) return { ok: false, out: NO_GIT, err: NO_GIT, noGit: true }
  return run(['-c', 'core.fsmonitor=false', '-c', 'diff.ignoreSubmodules=dirty', '-c', 'diff.submodule=short', '-c', 'status.submoduleSummary=false', '-c', 'push.recurseSubmodules=no', '-c', 'submodule.recurse=false', '-C', dir, ...plainDiffs(args)], { env: env || process.env, timeout, input, jail: 'none' })
}
