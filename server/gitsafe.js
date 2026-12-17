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
//   guardEnv(dir): the same for a program that runs git there itself (gh), for as long as it runs,
//     with an empty folder for the repository's files (gh's command line can't be told about
//     submodules).
//   yours(dir, args): your own commit and push from Changes, as git commit and git push in your
//     terminal: the repository's hooks and filters run (your pre-commit checks, git-crypt's
//     encryption), only the file-system monitor is off.
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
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
  return { ...env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', GIT_NO_LAZY_FETCH: '1', ...(net ? {} : { GIT_ALLOW_PROTOCOL: '' }) }
}
// More environment a caller gives (git-lfs's): never any of what's kept away above, nor a git setting.
const more = (e) => Object.fromEntries(Object.entries(e || {}).filter(([k]) => !AWAY.test(k) && !/^GIT_(CONFIG|EXEC_PATH|SSH|ASKPASS|TERMINAL_PROMPT|NO_LAZY_FETCH|PROXY)/.test(k)))
// Settings as environment variables (git's GIT_CONFIG_COUNT), so a name with = or a space in it is
// still one name, and a program git starts (git-lfs, gh's git) has them too.
const asEnv = (pairs) => Object.fromEntries([['GIT_CONFIG_COUNT', String(pairs.length)], ...pairs.flatMap(([k, v], i) => [[`GIT_CONFIG_KEY_${i}`, k], [`GIT_CONFIG_VALUE_${i}`, v]])])
const fromFlags = (flags) => flags.filter((x, i) => flags[i - 1] === '-c').map((x) => [x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)])

const run = (args, { env, timeout = 60000, input = '', bytes = false } = {}) => new Promise((resolve) => {
  const p = execFile('git', args, { env, timeout, maxBuffer: 64 * 1024 * 1024, windowsHide: true, ...(bytes ? { encoding: 'buffer' } : {}) }, (err, stdout, stderr) => resolve({ ok: !err, out: bytes ? Buffer.from(stdout || '') : String(stdout || ''), err: String(stderr || err?.message || '').trim(), timedOut: !!err?.killed }))
  p.stdin?.on('error', () => {}) // gone before its input is written: its own answer says so
  p.stdin?.end(input)
})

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
const SUBMODULES = { status: ['--ignore-submodules=dirty'], fetch: ['--no-recurse-submodules'], push: ['--recurse-submodules=no'] }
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
async function settingsOf(prefix, env) {
  const r = await run([...prefix, 'config', '--list', '--show-scope', '-z'], { env, timeout: 10000 })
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
// Its git folder must be its own too: in its top (its .git, or one an agent made in a folder there),
// a worktree's own folder whose gitdir names that top's .git back, or a submodule's (in a
// superproject's .git/modules, the top inside that superproject). A .git file (or a .git that's a
// link) pointing at another repository's git folder isn't followed.
async function ownsGit(gitDir, top) {
  const [g, t, dotGit] = await Promise.all([realIn(gitDir), realIn(top), realIn(path.join(top, '.git'))])
  if (!g || !t) return false
  if (inside(g, t)) return true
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
const IN_COMMON = ['config', 'HEAD', 'index', 'objects', 'refs', 'packed-refs', 'logs', 'reftable', 'worktrees', 'shallow']
const IN_OWN = ['HEAD', 'index', 'refs', 'logs']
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
async function ownStore(gitDir, common) {
  const [g, c] = await Promise.all([realIn(gitDir), realIn(common)])
  if (!g || !c || (g !== c && path.dirname(g) !== path.join(c, 'worktrees'))) return { refused: 'common', skipped: 'common', err: COMMON }
  const linked = IN_COMMON.some((n) => isLink(path.join(c, n))) || IN_OWN.some((n) => isLink(path.join(g, n)))
    || ['refs', 'logs', 'reftable'].some((d) => linkBelow(path.join(c, d))) || (g !== c && ['refs', 'logs'].some((d) => linkBelow(path.join(g, d))))
    || objectsLinked(path.join(c, 'objects'))
  if (linked) return { refused: 'linked', skipped: 'linked', err: LINKS }
  if (borrows(path.join(c, 'objects'), c)) return { refused: 'borrows', skipped: 'borrows', err: BORROWS }
  return { realCommon: c }
}
// Where dir's repository is, checked: { gitDir, common, top } (absolute; with bare, top null for a
// repository with no files of its own), { fail } (not one: git's own answer) or { refused, skipped,
// err } (elsewhere: its settings keep its files in another folder; gitfile, common, linked, borrows).
async function whereIs(at, dir, env, { bare = false } = {}) {
  const r = await run([...at, 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--show-toplevel'], { env, timeout: 10000 })
  let gitDir
  let common
  let top = null
  if (r.ok) [gitDir, common, top] = r.out.split('\n')
  else {
    const b = bare ? await run([...at, 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'], { env, timeout: 10000 }) : null
    if (!b?.ok) return { fail: { ok: false, out: '', err: r.err } }
    ;[gitDir, common] = b.out.split('\n')
    // (No files: dir is in the git folder itself, a bare repository's or a .git's.)
    const [g, d] = await Promise.all([realIn(gitDir), realIn(path.resolve(dir || '.'))])
    if (!g || !d || !inside(d, g)) return { refused: 'gitfile', skipped: 'gitfile', err: GITFILE }
  }
  if (!gitDir || !common) return { fail: { ok: false, out: '', err: r.err || 'git couldn\'t say where the repository is' } }
  if (top != null && (!top || !(await within(top, dir)))) return { refused: 'elsewhere', skipped: 'elsewhere', err: ELSEWHERE }
  if (top && !(await ownsGit(gitDir, top))) return { refused: 'gitfile', skipped: 'gitfile', err: GITFILE }
  const store = await ownStore(gitDir, common)
  return store.refused ? store : { gitDir, common, top, realCommon: store.realCommon }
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
  const [w, c] = await Promise.all([whereIs(at, dir, look), settingsOf(at, look)])
  if (w.fail || w.refused) return w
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
    fs.writeFileSync(path.join(shadow, 'config'), `${lines.join('\n')}\n`)
    copyIn(path.join(w.common, 'HEAD'), path.join(shadow, 'HEAD'), 4096)
    copyIn(path.join(w.common, 'info', 'exclude'), path.join(shadow, 'info', 'exclude'), 1024 * 1024)
    copyIn(path.join(w.common, 'shallow'), path.join(shadow, 'shallow'), 64 * 1024 * 1024)
    if (worktrees) fs.mkdirSync(path.join(w.common, 'worktrees'), { recursive: true })
    if (fs.lstatSync(path.join(w.common, 'worktrees'), { throwIfNoEntry: false })?.isDirectory()) fs.symlinkSync(path.join(w.common, 'worktrees'), path.join(shadow, 'worktrees'), 'junction')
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
    env: { ...env, ...pins },
    done: () => fs.rmSync(shadow, { recursive: true, force: true }),
    clean: (r) => ({ ...r, out: said(r.out), err: said(r.err) }),
    back: async () => {
      const now = await run([...base, 'config', '--file', path.join(shadow, 'config'), '-z', '--list'], { env: { ...env, ...pins }, timeout: 10000 })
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
    run([...at, 'ls-files', '--stage', '-z'], { env, timeout: 60000 }),
    run([...at, 'ls-files', '--others', '--exclude-standard', '-z'], { env, timeout: 60000 }),
  ])
  if (!index.ok || !others.ok) return '(git couldn\'t list its files)'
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
    if (inner) { s.done(); return { ok: false, out: '', err: NESTED(inner), refused: 'nested' } }
  }
  try {
    // (A new worktree's paths written absolute, whatever your settings say: git would write relative
    // ones from Bridge AI's copy of the settings, not from the repository.)
    const r = await run([...at, ...(add ? ['-c', 'worktree.useRelativePaths=false'] : []), ...plainDiffs(args)], { ...o, env: { ...s.env, ...more(o.env), ...s.pins } })
    if (r.ok && add) {
      const made = newWorktree(dir, rest)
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
  if (dir && sub !== 'version') {
    const w = await whereIs([...base, ...(o.prefix || []), '-C', dir], dir, { ...env, GIT_OPTIONAL_LOCKS: '0' }, { bare: true })
    if (w.fail) return w.fail
    if (w.refused) return { ok: false, out: '', err: w.err, refused: w.refused, skipped: w.skipped }
    if (!o.prefix?.length) pins = { GIT_DIR: w.gitDir, ...(w.top ? { GIT_WORK_TREE: w.top } : {}), GIT_OBJECT_DIRECTORY: path.join(w.common, 'objects') }
  }
  const r = await run([...base, ...(o.prefix || []), ...(dir ? ['-C', dir] : []), ...plainDiffs(args)], { ...o, env: { ...env, GIT_OPTIONAL_LOCKS: '0', ...more(o.env), ...pins } })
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
// A file of the repository's (a plain file, not a link, at most `max` bytes) copied in, if it's there.
const copyIn = (from, to, max) => {
  const st = fs.lstatSync(from, { throwIfNoEntry: false })
  if (!st?.isFile() || st.size > max) return
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.copyFileSync(from, to, fs.constants.COPYFILE_FICLONE)
}

// The folder the copies are made in: any left from a run that never finished (the server stopped
// midway) taken away once they're a few minutes old, the first time one is made.
let swept = false
const looks = () => {
  const dir = ensureDir(dataFile('git', 'looks'))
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
// common, branch (null when detached), sha (null before the first commit), own (filters only the
// repository names, which aren't run: a file that goes through one may read as changed) }. Not a
// repository: { ok: false, notRepo }. One whose settings keep its files elsewhere: { ok: false,
// skipped: 'elsewhere' } (never followed: that could be any folder of yours); one whose git folder,
// branches or objects aren't its own (whereIs): skipped 'gitfile', 'common', 'linked' or 'borrows'.
export async function withFiles(dir, fn) {
  if (!(await gitReady())) return { ok: false, out: '', err: NO_GIT, noGit: true }
  let base
  try { base = SAFE() } catch (e) { return { ok: false, out: '', err: e.message } }
  const env = { ...ENV(), GIT_OPTIONAL_LOCKS: '0' }
  const at = await run([...base, '-C', dir, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-dir', '--git-common-dir', '--show-object-format'], { env, timeout: 10000 })
  if (!at.ok) return { ok: false, out: '', err: at.err, notRepo: true }
  const [top, gitDir, common, format] = at.out.split('\n')
  const realTop = realOf(top)
  const realDir = realOf(dir)
  if (!realTop || !realDir || !gitDir || !common || !inside(realDir, realTop) || !fs.lstatSync(path.join(realTop, '.git'), { throwIfNoEntry: false })) return { ok: false, out: '', err: SKIPPED.elsewhere, skipped: 'elsewhere' }
  if (!(await ownsGit(gitDir, top))) return { ok: false, out: '', err: SKIPPED.gitfile, skipped: 'gitfile' }
  const bad = await ownStore(gitDir, common)
  if (bad.refused) return { ok: false, out: '', err: SKIPPED[bad.skipped], skipped: bad.skipped }
  // (Its branch, commit and settings read in the repository just checked.)
  const there = { ...env, GIT_DIR: gitDir, GIT_WORK_TREE: top, GIT_OBJECT_DIRECTORY: path.join(common, 'objects') }
  const [ref, head, c] = await Promise.all([
    run([...base, '-C', dir, 'symbolic-ref', '-q', 'HEAD'], { env: there, timeout: 10000 }),
    run([...base, '-C', dir, 'rev-parse', '-q', '--verify', 'HEAD^{commit}'], { env: there, timeout: 10000 }),
    settingsOf([...base, '-C', dir], there),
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
  let shadow = null
  try {
    shadow = fs.mkdtempSync(path.join(looks(), 'r-'))
    fs.mkdirSync(path.join(shadow, 'refs', 'heads'), { recursive: true })
    fs.mkdirSync(path.join(shadow, 'refs', 'tags'))
    fs.writeFileSync(path.join(shadow, 'config'), `${lines.join('\n')}\n`)
    fs.writeFileSync(path.join(shadow, 'HEAD'), branch ? `ref: ${branch}\n` : sha ? `${sha}\n` : 'ref: refs/heads/main\n')
    if (branch && sha) {
      fs.mkdirSync(path.dirname(path.join(shadow, ...branch.split('/'))), { recursive: true })
      fs.writeFileSync(path.join(shadow, ...branch.split('/')), `${sha}\n`)
    }
    copyIn(path.join(common, 'info', 'exclude'), path.join(shadow, 'info', 'exclude'), 1024 * 1024)
    copyIn(path.join(gitDir, 'info', 'sparse-checkout'), path.join(shadow, 'info', 'sparse-checkout'), 1024 * 1024)
    for (const n of fs.readdirSync(gitDir).filter((x) => /^sharedindex\.[0-9a-f]{40,64}$/.test(x))) copyIn(path.join(gitDir, n), path.join(shadow, n), 1024 * 1024 * 1024)
  } catch (e) {
    if (shadow) fs.rmSync(shadow, { recursive: true, force: true })
    return { ok: false, out: '', err: `Bridge AI couldn't make its copy of the repository's settings: ${e.message}` }
  }
  const inShadow = (args, { write = false, cwd = dir, env: more = {}, ...o } = {}) => run([...base, '-C', cwd, ...plainDiffs(args)], {
    ...o,
    env: { ...ENV(), GIT_DIR: shadow, GIT_WORK_TREE: top, GIT_OBJECT_DIRECTORY: path.join(common, 'objects'), GIT_INDEX_FILE: path.join(gitDir, 'index'), ...(write ? {} : { GIT_OPTIONAL_LOCKS: '0' }), ...more },
  })
  try {
    return await fn(inShadow, { top, gitDir, common, branch: branch ? branch.slice('refs/heads/'.length) : null, sha, own: ownFilters(c) })
  } finally {
    fs.rmSync(shadow, { recursive: true, force: true })
  }
}
// One command on dir's files (withFiles): { ok, out, err, notRepo, skipped }.
export const files = (dir, args, o = {}) => withFiles(dir, (run) => run(args, o))

// Your own commit or push (Changes' Commit and Push): as in your terminal, the file-system monitor off.
// (No git started inside a nested repository or a submodule either, nor anything pushed from one.)
export async function yours(dir, args, { env, timeout = 20000, input = '' } = {}) {
  if (!(await gitReady())) return { ok: false, out: NO_GIT, err: NO_GIT, noGit: true }
  return run(['-c', 'core.fsmonitor=false', '-c', 'diff.ignoreSubmodules=dirty', '-c', 'diff.submodule=short', '-c', 'status.submoduleSummary=false', '-c', 'push.recurseSubmodules=no', '-c', 'submodule.recurse=false', '-C', dir, ...plainDiffs(args)], { env: env || process.env, timeout, input })
}
