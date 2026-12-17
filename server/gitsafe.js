// Git that Bridge AI runs by itself in a folder an agent or a project controls: Changes and each
// folder's branch, Own branch's worktrees, issues and pull requests, handovers, @ files, boards,
// dictation's branch names, Conductor's worktrees, bots' copies. A repository's own settings (its
// .git/config and any file that brings in, a .git folder an agent made in a folder below, a
// worktree's .git file pointing somewhere else) can name programs that git runs as it reads: a
// file-system monitor, clean, smudge and process filters, diff programs, hooks (in a hooks folder,
// core.hooksPath, or hook.<name>.command, which core.hooksPath doesn't turn off), a signature checker,
// a credential helper, an ssh command, a password prompt. An agent allowed to write only in its own
// folder can write those, and Bridge AI would then run them as you, outside the agent's sandbox,
// every few seconds. So none of them is ever run here. Your own settings (your ~/.gitconfig and the
// system's) are yours, and still count.
//
//   git(dir, args): what git keeps (branches, refs, commits, the files it tracks, settings), and what
//     Bridge AI changes there (a worktree made or removed, a branch fetched), never a file's contents.
//     Always: no hooks folder, no file-system monitor, no signature check, no submodules, no clean-up
//     run, no object fetched by itself, no network. A command that changes something also has every
//     hook and filter the repository's settings name turned off by name, and one that would write
//     files through a filter of the repository's own (git-crypt, say) is refused, saying so, rather
//     than writing them wrong; a repository whose settings bring in another file isn't changed at all.
//     net: a fetch or a push, over https or ssh only, with your ssh command and credential helpers.
//   files(dir, args) / withFiles(dir, fn): what reads or writes the folder's files (status, a diff
//     with them, putting a file back, undoing a change), with a copy of the repository's settings
//     Bridge AI writes itself (a folder made for the run, gone after: the branch, line endings, case,
//     sparse checkout, Git LFS as git-lfs sets itself up) pointed at the repository's objects and
//     index. git never reads the repository's own settings for these, so nothing written there, even
//     while it runs, counts.
//   yours(dir, args): your own commit and push from Changes, as git commit and git push in your
//     terminal: the repository's hooks and filters run (your pre-commit checks, git-crypt's
//     encryption), only the file-system monitor is off.
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { gitReady, gitNothing, NO_GIT } from './gitready.js'
import { dataFile, ensureDir } from './paths.js'

// The settings every git run here gets. attributes 'repo': no attributes but the repository's (an
// empty file of Bridge AI's own as yours, for bots' copies); else your own attributes file counts.
// gitNothing throws when its empty folder can't be made: then git isn't run.
export const SAFE = ({ attributes = 'yours' } = {}) => {
  const none = gitNothing()
  return [
    '-c', `core.hooksPath=${none.hooks}`, '-c', 'core.fsmonitor=false', '-c', 'log.showSignature=false',
    '-c', 'core.alternateRefsCommand=', '-c', 'submodule.recurse=false', '-c', 'fetch.recurseSubmodules=false',
    '-c', 'gc.auto=0', '-c', 'maintenance.auto=false',
    ...(attributes === 'repo' ? ['-c', `core.attributesFile=${none.attributes}`] : []),
  ]
}
// The environment: none of the server's own that would point git at another repository or add
// settings, no prompt for a password (none asked of a program, nor typed), no object fetched by
// itself, and no network but a fetch or push's (net: https, ssh and a folder on this computer, never
// a command's, ext::, nor git://, whose proxy is a command).
const AWAY = /^GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|COMMON_DIR|NAMESPACE|EXTERNAL_DIFF|CONFIG_PARAMETERS|CONFIG_COUNT|CONFIG_KEY_\d+|CONFIG_VALUE_\d+|ATTR_SOURCE|OPTIONAL_LOCKS)$/
export function ENV({ net = false } = {}) {
  const env = {}
  for (const [k, v] of Object.entries(process.env)) if (v != null && !AWAY.test(k)) env[k] = v
  return { ...env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: net ? 'https:http:ssh:file' : '' }
}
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
// No diff program and no textconv, wherever git would make a diff.
const DIFFS = new Set(['diff', 'log', 'show'])
const plainDiffs = (args) => {
  const { sub, at } = subOf(args)
  if (!DIFFS.has(sub)) return args
  const add = ['--no-ext-diff', '--no-textconv'].filter((f) => !args.includes(f))
  return [...args.slice(0, at + 1), ...add, ...args.slice(at + 1)]
}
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
// The filters only the repository's settings name, as programs Bridge AI won't run (not Git LFS).
export const ownFilters = (c) => [...driversOf(c?.repo || [])].filter(([n, d]) => !isLfs(n, d)).map(([n]) => n)
const hooksOf = (c) => [...new Set(c.repo.map(({ key }) => /^hook\.(.+)\.(command|event|enabled)$/.exec(key)?.[1]).filter(Boolean))]
const bringsIn = (c) => c.repo.some(({ key }) => key === 'include.path' || /^includeif\..+\.path$/.test(key))

export const BRINGS_IN = 'This repository\'s own git settings bring in another file of settings, so Bridge AI doesn\'t change anything in it. Do it in a terminal'
const READ_SETTINGS = 'git couldn\'t read this repository\'s settings'
const TOO_MANY = 'This repository\'s own git settings name more hooks and filters than Bridge AI turns off, so it doesn\'t change anything in it. Do it in a terminal'
// Why a program that runs git there (gh) isn't run, as a sentence's end, by guarded()'s refusal.
const WHY = {
  brings: 'this repository\'s own git settings bring in another file of settings, which could have its git run a program of theirs',
  many: 'this repository\'s own git settings name more hooks and filters than Bridge AI turns off',
  settings: 'git couldn\'t read this repository\'s settings',
}
// Your ssh command, quoted for the shell git runs it with.
const quoted = (p) => `'${String(p).replace(/'/g, '\'\\\'\'')}'`

// What a command that changes something adds: each hook and filter the repository names, off (or a
// refusal, saying why); for net, your own credential helpers and ssh command over the repository's.
// { env } or { refused, err }.
async function guarded(prefix, env, { net = false, checkout = false, repoFilters = false } = {}) {
  const c = await settingsOf(prefix, env)
  if (!c) return { refused: 'settings', err: READ_SETTINGS }
  if (bringsIn(c)) return { refused: 'brings', err: BRINGS_IN }
  const pairs = hooksOf(c).map((n) => [`hook.${n}.enabled`, 'false'])
  if (!repoFilters) {
    for (const [n, d] of driversOf(c.repo)) {
      if (isLfs(n, d)) continue
      if (checkout && (d.smudge || d.process)) return { refused: 'filters', names: [n], err: `This repository's own git settings have a program of their own write its files as they're checked out (filter "${n}"), which Bridge AI doesn't run for it. Make the worktree in a terminal` }
      pairs.push([`filter.${n}.clean`, ''], [`filter.${n}.smudge`, ''], [`filter.${n}.process`, ''], [`filter.${n}.required`, 'false'])
    }
  }
  const out = { ...env }
  if (net) {
    // (The list of credential helpers emptied, then yours put back in the order git found them.)
    pairs.push(['credential.helper', ''], ...c.mine.filter(({ key }) => key === 'credential.helper' || /^credential\..+\.helper$/.test(key)).map(({ key, value }) => [key, value]))
    if (!process.env.GIT_SSH_COMMAND) out.GIT_SSH_COMMAND = c.mine.filter(({ key }) => key === 'core.sshcommand').pop()?.value || (process.env.GIT_SSH ? quoted(process.env.GIT_SSH) : 'ssh')
    // (A remote that's a folder here: git's own programs at its end, not ones the settings name. That
    // repository's own hooks still run on a push to it, as they do for any push there.)
    for (const n of new Set(c.repo.map(({ key }) => /^remote\.(.+)\.[a-z]+$/.exec(key)?.[1]).filter(Boolean))) pairs.push([`remote.${n}.uploadpack`, 'git-upload-pack'], [`remote.${n}.receivepack`, 'git-receive-pack'])
    // (The repository's proxy and certificate check, for every address it names them for, as yours
    // are: your own for that address, else your own for any, else none and checked.)
    const yoursFor = (key) => c.mine.filter((e) => e.key === key).pop()?.value
    for (const { key } of c.repo) {
      const m = /^http\.(?:.+\.)?(proxy|sslverify)$/.exec(key)
      if (m) pairs.push([key, yoursFor(key) ?? yoursFor(`http.${m[1]}`) ?? (m[1] === 'proxy' ? '' : 'true')])
    }
  }
  if (pairs.length > 400) return { refused: 'many', err: TOO_MANY }
  return { env: { ...out, ...asEnv(pairs) } }
}

// git on what git keeps, in dir (null: where the server is). { ok, out, err } (out as git wrote it),
// with refused when it wasn't run for safety. o: { timeout, input, bytes, net, repoFilters,
// attributes, prefix (git's own options before -C), env (more of it, for git-lfs) }. repoFilters:
// the repository's filters run, for a bot's copy of your own checkout, which no agent writes
// (botchanges.js, botwrite.js).
export async function git(dir, args, o = {}) {
  if (!(await gitReady())) return { ok: false, out: '', err: NO_GIT, noGit: true }
  let base
  try { base = SAFE(o) } catch (e) { return { ok: false, out: '', err: e.message } }
  const { sub, at } = subOf(args)
  const rest = args.slice(at + 1)
  if (!o.repoFilters && (WITH_FILES.has(sub) || (sub === 'diff' && !treeDiff(rest)))) throw new Error(`git ${sub} reads or writes the folder's files: run it with files()`)
  const prefix = [...base, ...(o.prefix || []), ...(dir ? ['-C', dir] : [])]
  let env = { ...ENV({ net: o.net }), ...(o.attributes === 'repo' ? { GIT_ATTR_NOSYSTEM: '1' } : {}) }
  if (o.net || !readOnly(sub, rest)) {
    const g = await guarded(prefix, env, { net: o.net, checkout: sub === 'worktree' && rest[0] === 'add' && !rest.includes('--no-checkout'), repoFilters: o.repoFilters })
    if (g.refused) return { ok: false, out: '', err: g.err, refused: g.refused }
    env = g.env
  } else env.GIT_OPTIONAL_LOCKS = '0'
  return run([...prefix, ...plainDiffs(args)], { ...o, env: { ...env, ...o.env } })
}

// The environment for a program that runs git in a repository itself (gh): the settings git() gives a
// command that changes something, as environment variables, and no network for git. { env } or
// { refused, why }: the repository's hooks and filters couldn't all be turned off, so the program
// isn't to be run there at all (why: the reason, to end a sentence that says what wasn't done).
export async function guardEnv(dir) {
  let base
  try { base = SAFE() } catch (e) { return { refused: 'nothing', why: e.message } }
  const g = await guarded([...base, '-C', dir], ENV())
  if (g.refused) return { refused: g.refused, why: WHY[g.refused] || g.err }
  const named = Array.from({ length: Number(g.env.GIT_CONFIG_COUNT || 0) }, (_, i) => [g.env[`GIT_CONFIG_KEY_${i}`], g.env[`GIT_CONFIG_VALUE_${i}`]])
  return { env: { ...g.env, ...asEnv([...fromFlags(base), ...named]) } }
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
}

// fn(run, facts) with a copy of the repository's settings made for it, gone after: run(args, o) is
// git on dir's files with it (o.write: it may change them and the index; o.cwd: entered there, the
// repository's top, say, rather than dir). facts: { top, gitDir,
// common, branch (null when detached), sha (null before the first commit), own (filters only the
// repository names, which aren't run: a file that goes through one may read as changed) }. Not a
// repository: { ok: false, notRepo }. One whose settings keep its files elsewhere: { ok: false,
// skipped: 'elsewhere' } (never followed: that could be any folder of yours).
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
  const [ref, head, c] = await Promise.all([
    run([...base, '-C', dir, 'symbolic-ref', '-q', 'HEAD'], { env, timeout: 10000 }),
    run([...base, '-C', dir, 'rev-parse', '-q', '--verify', 'HEAD^{commit}'], { env, timeout: 10000 }),
    settingsOf([...base, '-C', dir], env),
  ])
  if (!c) return { ok: false, out: '', err: READ_SETTINGS }
  const branch = ref.ok && BRANCH.test(ref.out.trim()) ? ref.out.trim() : null
  const sha = head.ok && SHA.test(head.out.trim()) ? head.out.trim() : null
  const repoLfs = [...driversOf(c.repo)].find(([n, d]) => isLfs(n, d))
  const lfs = repoLfs || [...driversOf(c.mine)].some(([n]) => n === 'lfs')
  const lines = ['[core]', `\trepositoryformatversion = ${format === 'sha256' ? 1 : 0}`, '\tbare = false']
  for (const { key, value } of c.repo) {
    if (!KEEP.has(key) || !WORD.test(value)) continue
    const [section, name] = key.split('.')
    lines.push(`[${section}]`, `\t${name} = ${value}`)
  }
  if (format === 'sha256') lines.push('[extensions]', '\tobjectformat = sha256')
  if (repoLfs) lines.push('[filter "lfs"]', ...Object.entries(repoLfs[1]).map(([k, v]) => `\t${k} = ${inQuotes(v)}`))
  if (lfs) lines.push('[lfs]', `\tstorage = ${inQuotes(path.join(common, 'lfs'))}`)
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
export async function yours(dir, args, { env, timeout = 20000, input = '' } = {}) {
  if (!(await gitReady())) return { ok: false, out: NO_GIT, err: NO_GIT, noGit: true }
  return run(['-c', 'core.fsmonitor=false', '-C', dir, ...args], { env: env || process.env, timeout, input })
}
