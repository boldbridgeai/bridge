// Own branch: an agent can work in its own git worktree, on a new branch, so several agents can
// change one repo at once without editing the same checkout. Worktrees live in the data folder,
// <data>/worktrees/<repo>-<hash>/<name>, never inside the repo, so they can't be committed by
// accident. <data>/worktrees.json remembers the ones Bridge AI made (to tidy up when their agent
// closes and bring back on resume) and, per repo, whether you use an own branch there and the
// setup command to run in a new one (kept here, never in the repo).
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { DATA, dataFile, ensureDir, writeFileAtomic } from './paths.js'
import { git as gitSafe, files, remoteName } from './gitsafe.js'
import * as conductor from './conductor.js'

const FILE = dataFile('worktrees.json')
// Read once and kept: the fleet asks which agents are in one every few seconds.
let memo = null
const load = () => {
  if (memo) return memo
  try { const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); memo = { repos: d.repos || {}, trees: d.trees || {} } } catch { memo = { repos: {}, trees: {} } }
  return memo
}
const save = (d) => { memo = d; ensureDir(DATA); writeFileAtomic(FILE, JSON.stringify(d, null, 2) + '\n', { mode: 0o600 }) }

// git, resolving { ok, out } (its output, or what went wrong) instead of throwing. It enters the
// folder itself (-C), so a folder macOS is still asking about holds only git, not the server. Through
// gitsafe.js: nothing a repository's settings name is run (a worktree is made with none of its hooks
// and filters, or not at all, saying why). net: a fetch, over https, ssh or from a folder here.
const git = async (cwd, args, input = '', { net = false } = {}) => {
  const r = await gitSafe(cwd, args, { input, net, timeout: 60000 })
  return { ok: r.ok, out: r.ok ? r.out : r.err, refused: r.refused, skipped: r.skipped, noGit: r.noGit }
}
const slug = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9._-]+/g, '-').replace(/[-.]{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 40) || 'agent'
// Repos are in your folders, which macOS can hold a look into until you answer its permission
// prompt: those are only ever checked without blocking. Worktrees are in the data folder.
const real = (p) => fs.promises.realpath(p).catch(() => path.resolve(p))
const exists = (p) => fs.promises.access(p).then(() => true, () => false)
const hasBranch = async (cwd, name) => (await git(cwd, ['show-ref', '--verify', '--quiet', `refs/heads/${name}`])).ok
const wantOf = (branch, label) => String(branch || '').trim() || `bridge/${slug(label)}`
// Worktrees just checked out (made, or brought back), until an agent starts in one: the first one
// there runs the repository's Conductor setup script before it begins (conductor.js, index.js
// launchAgent). Once each.
const fresh = new Set()
export const takeFresh = (folder) => fresh.delete(folder)

// The repo a folder is in: the top of its checkout, the main checkout (every worktree shares it),
// and the branch it's on. null outside git; { elsewhere } when its settings keep its files in
// another folder (core.worktree, never followed: that could be any folder of yours), or git itself
// isn't on this computer yet.
async function repoOf(dir) {
  const r = await git(dir, ['rev-parse', '--show-toplevel', '--path-format=absolute', '--git-common-dir'])
  if (!r.ok) return r.skipped || r.noGit ? { elsewhere: r.out, noGit: r.noGit } : null
  const [top, common] = r.out.trim().split('\n').map((p) => path.resolve(p))
  const branch = (await git(dir, ['symbolic-ref', '--short', '-q', 'HEAD'])).out.trim() || null
  return { top, main: path.basename(common) === '.git' ? path.dirname(common) : common, checkout: path.basename(common) === '.git', branch }
}

// Whether there's a commit to start a branch from: a new repository has none until its first.
const hasCommit = async (cwd, from = 'HEAD') => (await git(cwd, ['rev-parse', '--verify', '-q', `${from}^{commit}`])).ok
// Whether an agent in this folder can have its own branch.
export async function canBranch(dir) {
  const repo = await repoOf(dir)
  return !!repo && !repo.elsewhere && hasCommit(repo.top)
}

// `want`, or the first of want-2, want-3... that isn't a branch yet. null if git won't take the name.
async function freeBranch(cwd, want) {
  if (!(await git(cwd, ['check-ref-format', '--branch', want])).ok) return null
  for (let i = 1; i < 100; i++) {
    const name = i === 1 ? want : `${want}-${i}`
    if (!(await hasBranch(cwd, name))) return name
  }
  return null
}

// What the new agent dialog needs for a folder: null outside git; otherwise the repo, its
// branches, what you chose there last time, and the branch name a launch would use. noBranch: an
// agent can't have its own branch there, and why: 'git' (not a repository), 'commit' (nothing
// committed yet, whatever you chose there before) or 'other' (why, in words).
export async function info(dir, { branch, label } = {}) {
  const repo = await repoOf(dir)
  if (!repo) return { repo: null, noBranch: 'git' }
  if (repo.elsewhere) return { repo: null, ...(repo.noGit && !(await exists(path.join(dir, '.git'))) ? { noBranch: 'git' } : { noBranch: 'other', why: repo.elsewhere }) }
  const can = await hasCommit(repo.top)
  const prefs = load().repos[repo.main] || {}
  const heads = await git(repo.top, ['for-each-ref', '--sort=-committerdate', '--format=%(refname:short)', 'refs/heads'])
  const branches = heads.ok ? heads.out.split('\n').filter(Boolean).slice(0, 100) : []
  return {
    repo: repo.main, name: path.basename(repo.main), current: repo.branch, branches,
    own: can && !!prefs.own, ...(can ? {} : { noBranch: 'commit' }), setup: prefs.setup || '', include: await exists(path.join(repo.top, '.worktreeinclude')),
    branch: await freeBranch(repo.top, wantOf(branch, label)),
  }
}

// The dialog's choices for this repo, for next time.
export async function remember(dir, { own, setup }) {
  const repo = await repoOf(dir)
  if (!repo || repo.elsewhere) return
  const d = load()
  d.repos[repo.main] = { ...d.repos[repo.main], own: !!own, ...(setup != null ? { setup: String(setup).trim().slice(0, 500) } : {}) }
  save(d)
}
// The repo's setup command, to run at the top of a new worktree: { command, cwd }, or null.
const setupFor = (main, folder) => (load().repos[main]?.setup ? { command: load().repos[main].setup, cwd: folder } : null)

// Ignored files the repo lists in .worktreeinclude (gitignore patterns, the convention Claude
// Code uses), such as .env: git leaves them out of a new checkout, so they're copied in. A file
// has to match a pattern and be ignored by git, so nothing tracked is ever overwritten. (A subagent's
// own copy of the folder gets them too: multisubagent.js.)
export async function copyIncluded(from, to) {
  const list = path.join(from, '.worktreeinclude')
  if (!(await exists(list))) return 0
  const match = await git(from, ['ls-files', '--others', '--ignored', `--exclude-from=${list}`, '-z'])
  if (!match.ok || !match.out) return 0
  const ignored = await git(from, ['check-ignore', '--stdin', '-z'], match.out)
  let n = 0
  for (const rel of (ignored.ok ? ignored.out : '').split('\0').filter(Boolean)) {
    try {
      await fs.promises.mkdir(path.dirname(path.join(to, rel)), { recursive: true })
      await fs.promises.cp(path.join(from, rel), path.join(to, rel), { force: false, errorOnExist: false, verbatimSymlinks: true })
      n++
    } catch { /* unreadable: skip it */ }
  }
  return n
}

// Where a new worktree of this repo goes: <data>/worktrees/<repo>-<hash>/<branch's name>, with a
// number added when that's taken.
async function placeFor(repo, name) {
  const parent = ensureDir(path.join(await real(ensureDir(path.join(DATA, 'worktrees'))), `${slug(path.basename(repo.main))}-${crypto.createHash('sha1').update(repo.main).digest('hex').slice(0, 6)}`))
  let folder = path.join(parent, slug(name.replace(/^bridge\//, '')))
  for (let i = 2; fs.existsSync(folder); i++) folder = path.join(parent, `${slug(name.replace(/^bridge\//, ''))}-${i}`)
  return { parent, folder }
}

// A new worktree on a new branch (`branch`, or bridge/<label>; a number is added if it's taken)
// from `base` (default: the folder's current branch). Returns where the agent starts: the same
// subfolder of the new checkout as `dir` is of its own. noTrack: a branch of its own made from the
// remote's (an issue's, from origin/main) doesn't take that as where it pushes to.
export async function create(dir, { branch, base, label, noTrack = false } = {}) {
  const repo = await repoOf(dir)
  if (repo?.elsewhere) throw new Error(repo.elsewhere)
  if (!repo) throw new Error("Own branch needs a folder in a git repository")
  const want = wantOf(branch, label)
  const name = await freeBranch(repo.top, want)
  if (!name) throw new Error(`"${want}" can't be a branch name`)
  // From the branch you picked, else the current one, else (detached) the current commit.
  const from = String(base || '').trim() || repo.branch || (await git(repo.top, ['rev-parse', '--verify', '-q', 'HEAD'])).out.trim()
  if (!base && !(await hasCommit(repo.top))) throw new Error(`${path.basename(repo.main)} has no commits yet, so there's nothing for a branch to start from. Make the first commit, then try again.`)
  if (!from || from.startsWith('-') || /\s/.test(from) || !(await hasCommit(repo.top, from))) throw new Error(`There's no commit to start from${from && !/\s/.test(from) ? ` on ${from}` : ''}`)
  const { parent, folder } = await placeFor(repo, name)
  const r = await git(repo.top, ['worktree', 'add', ...(noTrack ? ['--no-track'] : []), '-b', name, folder, from])
  if (!r.ok) {
    try { fs.rmdirSync(parent) } catch { /* it has other worktrees */ }
    throw new Error(r.refused ? r.out : `git couldn't make the worktree: ${r.out.split('\n').pop()}`)
  }
  const copied = await copyIncluded(repo.top, folder)
  const d = load()
  d.trees[folder] = { repo: repo.main, from: repo.top, branch: name, base: from, createdAt: new Date().toISOString() }
  save(d)
  fresh.add(folder)
  const sub = path.join(folder, path.relative(repo.top, await real(dir)))
  return { cwd: fs.existsSync(sub) ? sub : folder, folder, branch: name, base: from, copied, setup: setupFor(repo.main, folder) }
}

// The Bridge-made worktree a folder is in (the folder itself or one inside it), or null.
export function folderOf(cwd) {
  if (!cwd) return null
  const p = path.resolve(cwd)
  return Object.keys(load().trees).find((f) => p === f || p.startsWith(f + path.sep)) || null
}
// Branch, base and repo for each agent folder that's in one, for the sidebar and the chief.
export function describe(cwd) {
  const f = folderOf(cwd)
  const t = f && load().trees[f]
  return t ? { folder: f, repo: t.repo, branch: t.branch, base: t.base } : null
}

// After its agent closes: remove the worktree when nothing would be lost, that is no uncommitted
// changes and no commits that aren't on a remote or its base branch. The branch stays either way.
// Just before it goes, the repository's Conductor archive script runs there, once OK'd (conductor.js),
// and how it went is said with the rest (archive).
export async function tidy(folder) {
  const t = load().trees[folder]
  if (!t || !fs.existsSync(folder)) return null
  const keep = (why) => ({ folder, branch: t.branch, kept: why })
  // (Its changes read with Bridge AI's own copy of the repository's settings: an agent's worktree is
  // its own to write, its .git file too.)
  const st = await files(folder, ['status', '--porcelain'], { timeout: 60000 })
  if (!st.ok) return keep(st.skipped ? 'its git settings keep its files in another folder' : "git couldn't check it")
  const changed = st.out.split('\n').filter(Boolean).length
  if (changed) return keep(`${changed} uncommitted change${changed === 1 ? '' : 's'}`)
  const ahead = await git(folder, ['rev-list', '--count', 'HEAD', '--not', '--remotes', t.base, '--'])
  if (!ahead.ok) return keep("git couldn't check it")
  const n = Number(ahead.out.trim())
  if (n) return keep(`${n} commit${n === 1 ? '' : 's'} not pushed or on ${t.base}`)
  const archived = await conductor.archive(folder, { base: t.base }).catch((e) => ({ skipped: e.message }))
  const also = archived ? { archive: archived } : {}
  // (--force: git's own check that nothing's changed runs git status in the worktree, with its
  // repository's settings; it was checked above, without them.)
  const r = await git(t.repo, ['worktree', 'remove', '--force', folder])
  if (!r.ok) return { ...keep(r.out.split('\n').pop()), ...also }
  try { fs.rmdirSync(path.dirname(folder)) } catch { /* other worktrees of this repo are still there */ }
  conductor.released(folder)
  return { folder, branch: t.branch, removed: true, ...also }
}

// Resuming an agent whose worktree was removed when it closed: check its branch out again at the
// same folder (agents file their conversations by folder path), with the same files copied in.
// Returns the repo's setup command when it did, so the agent's terminal runs that first.
export async function restore(cwd) {
  const folder = folderOf(cwd)
  if (!folder || fs.existsSync(folder)) return null
  const t = load().trees[folder]
  if (!(await exists(t.repo))) throw new Error(`Its repository is gone: ${t.repo}`)
  await git(t.repo, ['worktree', 'prune'])
  if (!(await hasBranch(t.repo, t.branch))) throw new Error(`Its branch ${t.branch} is gone`)
  const r = await git(t.repo, ['worktree', 'add', folder, t.branch])
  if (!r.ok) throw new Error(r.refused ? r.out : `git couldn't bring back its worktree: ${r.out.split('\n').pop()}`)
  await copyIncluded((await exists(t.from)) ? t.from : t.repo, folder)
  fresh.add(folder)
  return { folder, branch: t.branch, setup: setupFor(t.repo, folder) }
}

// A worktree for a branch that's there already: a pull request's, whose agent is gone (Fix the checks
// and review comments with no agent running, issues.js). The one Bridge AI made for it, brought back
// if it was removed; else the repository's own checkout, when it's on that branch; else a new one,
// on the branch as this computer has it or, fetched first, as `remote` has it (and pushing there).
// Never another folder git's worktree list names: that list is read from .git/worktrees, which an
// agent can write, so a folder named there could be any folder of yours, or a link to one swapped
// after a look (git then says the branch is checked out there, and no worktree is made). The
// checkout is given as its realpath, which is where the agent starts.
// Returns { cwd, folder, branch, setup }.
export async function forBranch(dir, branch, { remote = 'origin' } = {}) {
  const repo = await repoOf(dir)
  if (repo?.elsewhere) throw new Error(repo.elsewhere)
  if (!repo) throw new Error("That folder isn't in a git repository")
  if (!(await git(repo.top, ['check-ref-format', '--branch', String(branch || '')])).ok || String(branch).startsWith('-')) throw new Error(`"${branch}" can't be a branch name`)
  const d = load()
  const own = Object.keys(d.trees).find((f) => d.trees[f].repo === repo.main && d.trees[f].branch === branch)
  if (own) {
    const back = fs.existsSync(own) ? null : await restore(own)
    return { cwd: own, folder: own, branch, setup: back?.setup || null }
  }
  if (repo.checkout && (await git(repo.main, ['symbolic-ref', '-q', 'HEAD'])).out.trim() === `refs/heads/${branch}`) {
    const at = await fs.promises.realpath(repo.main)
    return { cwd: at, folder: at, branch, setup: null }
  }
  if (!(await hasBranch(repo.top, branch))) {
    if (!remoteName(remote)) throw new Error(`"${remote}" can't be a remote's name`)
    const f = await git(repo.top, ['fetch', '--quiet', '--no-recurse-submodules', '--end-of-options', remote, `refs/heads/${branch}:refs/remotes/${remote}/${branch}`], '', { net: true })
    if (!f.ok) throw new Error(f.refused ? f.out : `git couldn't fetch ${branch} from ${remote}: ${f.out.split('\n').pop()}`)
  }
  const { parent, folder } = await placeFor(repo, branch)
  const r = (await hasBranch(repo.top, branch)) ? await git(repo.top, ['worktree', 'add', folder, branch]) : await git(repo.top, ['worktree', 'add', '--track', '-b', branch, folder, `${remote}/${branch}`])
  if (!r.ok) {
    try { fs.rmdirSync(parent) } catch { /* it has other worktrees */ }
    throw new Error(r.refused ? r.out : `git couldn't make the worktree: ${r.out.split('\n').pop()}`)
  }
  await copyIncluded(repo.top, folder)
  d.trees[folder] = { repo: repo.main, from: repo.top, branch, base: `${remote}/${branch}`, createdAt: new Date().toISOString() }
  save(d)
  fresh.add(folder)
  return { cwd: folder, folder, branch, setup: setupFor(repo.main, folder) }
}
