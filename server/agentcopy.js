// A subagent's own copy of the folder it's asked about (multisubagent.js): a fresh git repository
// Bridge AI makes, never a worktree of the person's. An agent that may write only in its own folder
// can write everything git reads there (.git/config, a worktree's config.worktree, hooks,
// .gitattributes, .gitmodules, the index, links), at any moment, so the copy takes none of it:
//
//   From the project  Only the names of its files (git ls-files through gitsafe.js, which reads none of
//                     the repository's settings: tracked, and new ones git doesn't ignore), in the
//                     agent's own folder and below it, never the rest of a repository around it. Each
//                     file is then read by Bridge AI itself (carry), byte for byte as it is on the
//                     disk now, uncommitted changes too: no filter, no line endings, no git. A file is
//                     opened without following a link anywhere on its way, so a name in the index, or a
//                     folder swapped for a link meanwhile, never leads outside. Nothing is written in
//                     the project or its .git: no worktree, branch, ref or object.
//   A run's folder    <copies>/<session>/<run>/: work (what the worker is started in, with no .git),
//                     git (Bridge AI's repository for it, its own settings only: gitsafe.js ownRepo),
//                     and for a moment each done (what the worker left, as Bridge AI took it), check
//                     (a fresh checkout for the check) and now (the files it touched as they are in
//                     the project now). One folder, so taking it away takes all of it.
//   Back              Once the worker is over, what it left is carried out of work the same way (never
//                     anything named .git, never through a link), and that is what's kept, compared,
//                     checked and applied. Its folder is renamed first: on a Mac a program it left
//                     running can't write there from then on (its sandbox goes by the path).
//   Gone              A folder is taken away by something that can't leave it (remove), since a program
//                     left running could swap one in it for a link meanwhile, and a plain rm would
//                     then delete what's outside.
//   Applied           git apply of the difference between two of Bridge AI's own trees, all or nothing,
//                     in a sandbox (on a Mac) that may write the agent's folder and nothing else.
//
// On a Mac the kernel holds "no link on the way" (O_NOFOLLOW_ANY); on Linux the open file's own path is
// asked for and compared; on Windows its path is looked at again once it's open (a link swapped in
// and out again between the two is a race left there).
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { IS_MAC, IS_WIN } from './paths.js'
import { withFiles, ownRepo, AS_IS } from './gitsafe.js'

export const MAX_FILES = 50_000
export const MAX_BYTES = 1024 * 1024 * 1024
const O_NOFOLLOW_ANY = 0x20000000
const plain = (message, code) => Object.assign(new Error(message), { code })
const realOf = (p) => { try { return fs.realpathSync.native(p) } catch { return null } }
const isInside = (p, dir) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep)

// A name git, or a disk that ignores case, trailing dots or invisible characters, takes for .git.
const UNSEEN = /[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g
const isGit = (seg) => /^(?:\.git|git~\d+)$/i.test(seg.replace(UNSEEN, '').split(':')[0].replace(/[. ]+$/, ''))
// A path below the folder, and nothing of git's own.
export const safePath = (rel) => typeof rel === 'string' && rel.length > 0 && rel.length <= 4096 && !rel.includes('\0') && !path.posix.isAbsolute(rel)
  && !(IS_WIN && /[\\:]/.test(rel)) && rel.split('/').every((s) => s && s !== '.' && s !== '..' && !isGit(s))
// Whether a link at rel stays in the folder: up only at its start, no further than the folder's top,
// and then down, never into .git. (The folders on its way are real ones, and every other link kept is
// held to the same, so where it leads is in the folder too.)
export function staysIn(rel, target) {
  if (!target || target.length > 4096 || target.includes('\0') || path.posix.isAbsolute(target) || (IS_WIN && /[\\:]/.test(target))) return false
  const segs = target.split('/').filter((s) => s && s !== '.')
  let up = 0
  while (segs[up] === '..') up++
  return up <= rel.split('/').length - 1 && !segs.slice(up).some((s) => s === '..' || isGit(s))
}

// ---------- Files, carried by Bridge AI ----------

const READ = fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0) | (IS_MAC ? O_NOFOLLOW_ANY : fs.constants.O_NOFOLLOW || 0)
// The file at p (its folder's realpath and a name below it), open, or null: not a plain file, or a
// link somewhere on its way.
async function openAt(p) {
  const h = await fs.promises.open(p, READ)
  try {
    const st = await h.stat()
    const at = IS_MAC ? p : IS_WIN ? realOf(p) : await fs.promises.readlink(`/proc/self/fd/${h.fd}`).catch(() => null)
    if (st.isFile() && at && (IS_WIN ? at.toLowerCase() === p.toLowerCase() : at === p)) return { h, st }
  } catch { /* closed below */ }
  await h.close().catch(() => {})
  return null
}
// The files `list` names (paths with /), from one folder to another (realpaths both; `to` is written
// by Bridge AI alone). Files first and links last, so no file is ever written through one. Gives what
// was carried and what wasn't: { files, bytes, links, outside (links that lead out), git (named .git),
// inner (repositories of their own), missed (couldn't be read) }.
export async function carry(from, to, list, { most = MAX_FILES, max = MAX_BYTES, stopped = () => false } = {}) {
  const out = { files: 0, bytes: 0, links: 0, outside: [], git: [], inner: [], missed: [] }
  const names = [...new Set(list)]
  if (names.length > most) throw plain(`This folder has over ${most.toLocaleString('en-US')} files that git doesn't ignore, so a subagent can't have its own copy of it.`, 'copy')
  const links = []
  const made = new Set([''])
  const folder = async (rel) => {
    const d = path.posix.dirname(rel)
    if (d === '.' || made.has(d)) return
    await fs.promises.mkdir(path.join(to, ...d.split('/')), { recursive: true, mode: 0o700 })
    made.add(d)
  }
  let i = 0
  const one = async (rel) => {
    if (rel.endsWith('/')) { out.inner.push(rel.slice(0, -1)); return }
    if (!safePath(rel)) { (rel.split('/').some(isGit) ? out.git : out.missed).push(rel); return }
    const p = path.join(from, ...rel.split('/'))
    const st = await fs.promises.lstat(p).catch(() => null)
    if (!st) return // (deleted since it was tracked)
    if (st.isSymbolicLink()) { links.push(rel); return }
    if (st.isDirectory()) { out.inner.push(rel); return }
    if (!st.isFile()) { out.missed.push(rel); return }
    let got = null
    let w = null
    try {
      got = await openAt(p)
      if (!got) { out.missed.push(rel); return }
      if (out.bytes + got.st.size > max) throw plain(`This folder's files come to more than ${Math.round(max / 1024 / 1024)} MB, so a subagent can't have its own copy of it.`, 'copy')
      out.bytes += got.st.size
      await folder(rel)
      w = await fs.promises.open(path.join(to, ...rel.split('/')), 'wx', got.st.mode & 0o111 ? 0o700 : 0o600)
      const buf = Buffer.alloc(Math.min(got.st.size, 1024 * 1024) || 1)
      for (let done = 0; done < got.st.size;) {
        const { bytesRead } = await got.h.read(buf, 0, Math.min(buf.length, got.st.size - done), done)
        if (!bytesRead) break
        await w.write(buf, 0, bytesRead)
        done += bytesRead
      }
      out.files++
    } catch (e) {
      if (e.code === 'copy') throw e
      // (Two names for one file, on a disk that ignores case: the first is there already.)
      if (e.code !== 'EEXIST') out.missed.push(rel)
    } finally {
      await got?.h.close().catch(() => {})
      await w?.close().catch(() => {})
    }
  }
  const lane = async () => { while (i < names.length) { if (stopped()) throw plain('Stopped.', 'aborted'); await one(names[i++]) } }
  await Promise.all(Array.from({ length: 16 }, lane))
  for (const rel of links) {
    const p = path.join(from, ...rel.split('/'))
    const target = await fs.promises.readlink(p).catch(() => null)
    // (Its folder still the one it was: what a folder swapped for a link holds isn't this one's.)
    if (target === null || realOf(path.dirname(p)) !== path.dirname(p)) { out.missed.push(rel); continue }
    if (!staysIn(rel, target)) { out.outside.push(rel); continue }
    try { await folder(rel); await fs.promises.symlink(target, path.join(to, ...rel.split('/'))); out.links++ } catch (e) { if (e.code !== 'EEXIST') out.missed.push(rel) }
  }
  return out
}

// ---------- A folder of a run's, gone ----------

// On a Mac: rm in a sandbox that may write in that folder and nowhere else, so a link in it leads to
// nothing it can delete. On Linux: each folder opened (never a link) and emptied through itself, never
// by its path. (On Windows a worker has no way to leave a program running.)
const ONLY_THERE = '(version 1)(allow default)(deny file-write*)(allow file-write* (subpath (param "DIR")) (literal "/dev/null"))'
const held = (dir) => new Promise((resolve) => execFile('/usr/bin/sandbox-exec', ['-D', `DIR=${dir}`, '-p', ONLY_THERE, '/bin/rm', '-rf', '--', dir], { cwd: '/', timeout: 120_000 }, () => resolve()))
const FOLDER = fs.constants.O_RDONLY | (fs.constants.O_DIRECTORY || 0) | (fs.constants.O_NOFOLLOW || 0)
async function emptied(p) {
  let h = null
  try { h = await fs.promises.open(p, FOLDER) } catch (e) { if (e.code !== 'ENOENT') await fs.promises.unlink(p).catch(() => {}); return }
  try {
    const at = Buffer.from(`/proc/self/fd/${h.fd}/`)
    for (const n of await fs.promises.readdir(at, { encoding: 'buffer' })) await emptied(Buffer.concat([at, n]))
  } catch { /* what's left is tried again */ } finally { await h.close().catch(() => {}) }
  await fs.promises.rmdir(p).catch(() => {})
}
const isThere = (p) => !!fs.lstatSync(p, { throwIfNoEntry: false })
// dir: its folder's realpath (Bridge AI's own) and a name in it. (Renamed first, so nothing finds it
// by its name; one that's still written in as it goes is tried again, and what's left goes at start.)
export async function remove(dir) {
  if (!isThere(dir)) return
  let at = `${dir}-gone-${crypto.randomBytes(4).toString('hex')}`
  try { fs.renameSync(dir, at) } catch { at = dir }
  for (let i = 0; i < 8 && isThere(at); i++) {
    if (i) await new Promise((r) => setTimeout(r, 50 * i))
    if (IS_MAC) await held(at)
    else if (IS_WIN) await fs.promises.rm(at, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
    else await emptied(at)
  }
  if (isThere(at)) console.log('Subagent copy: not all of it could be removed; the rest goes when Bridge AI starts again.')
}

// ---------- Bridge AI's repository for one run ----------

const NUL = (s) => String(s || '').split('\0').filter(Boolean)
const IDENT = { GIT_AUTHOR_NAME: 'Bridge AI', GIT_AUTHOR_EMAIL: 'subagent@bridge-ai.invalid', GIT_COMMITTER_NAME: 'Bridge AI', GIT_COMMITTER_EMAIL: 'subagent@bridge-ai.invalid' } // private-ok: a made-up address on a reserved domain, for commits that never leave this computer
const FAST = ['-c', 'core.looseCompression=0', '-c', 'core.fsync=none']
const MADE = "Git couldn't make the subagent its own copy of this folder."
const TOOK = "Git couldn't read what the subagent changed."
const SHA = /^[0-9a-f]{40}$/
const fresh = (dir) => { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); return dir }
const said = (r, words, code = 'copy') => { console.log(`Subagent copy: ${String(r?.err || 'no answer').split('\n')[0].slice(0, 300)}`); return plain(words, code) }

function newRepo(dir) {
  for (const d of ['objects/info', 'objects/pack', 'refs/heads', 'info', 'tmp']) fs.mkdirSync(path.join(dir, ...d.split('/')), { recursive: true, mode: 0o700 })
  fs.writeFileSync(path.join(dir, 'HEAD'), 'ref: refs/heads/main\n')
  fs.writeFileSync(path.join(dir, 'config'), `[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tfilemode = ${!IS_WIN}\n\tsymlinks = ${!IS_WIN}\n\tignorecase = false\n\tprecomposeunicode = false\n\tautocrlf = false\n\tlongpaths = true\n\tprotectHFS = true\n\tprotectNTFS = true\n\tquotepath = false\n\tlogallrefupdates = false\n`)
  fs.writeFileSync(path.join(dir, 'info', 'attributes'), AS_IS)
}
// Every file of a folder Bridge AI alone writes, as a commit on `parent`: { tree, commit }.
async function commitAll(c, folder, parent, words) {
  const add = await ownRepo(c.git, folder, [...FAST, 'add', '-A', '-f', '--', '.'], { timeout: 180_000 })
  if (!add.ok) throw said(add, words)
  return commitIndex(c, parent, words)
}
async function commitIndex(c, parent, words, index = null) {
  const t = await ownRepo(c.git, null, [...FAST, 'write-tree'], { index })
  const tree = t.out.trim()
  if (!t.ok || !SHA.test(tree)) throw said(t, words)
  const m = await ownRepo(c.git, null, [...FAST, 'commit-tree', '--no-gpg-sign', tree, ...(parent ? ['-p', parent] : []), '-m', 'Bridge AI subagent'], { env: IDENT })
  if (!m.ok || !SHA.test(m.out.trim())) throw said(m, words)
  return { tree, commit: m.out.trim() }
}

// Why a folder can't be copied, by what gitsafe says of it.
const NOT_READ = {
  elsewhere: "This repository's git settings keep its files in another folder, so a subagent can't have its own copy of it.",
  gitfile: "This folder's .git points at a git folder kept somewhere else, so a subagent can't have its own copy of it.",
  common: "This repository's git folder says another folder holds its branches, so a subagent can't have its own copy of it.",
  linked: "This repository's git folder links to another folder, so a subagent can't have its own copy of it.",
  borrows: "This repository takes its objects from another repository, so a subagent can't have its own copy of it.",
}
const wontRead = (r) => (r.notRepo && /not a git repository/i.test(r.err || '') ? plain('A subagent works in a copy of a git repository, and this folder is not in one.', 'noRepo')
  : NOT_READ[r.skipped] ? plain(NOT_READ[r.skipped], 'copy') : said(r, "Git couldn't read this repository (its settings may bring in a file from somewhere else), so a subagent can't have its own copy of it."))

// A run's copy of `cwd` (the folder the agent that asked works in), in `dir` (the run's own folder,
// Bridge AI's): { dir, from, work, git, base, tree, left }. left: what isn't in it.
// without: gitignore patterns of files the agents' own settings keep from them (agentlimits.js): never
// in it, nor in what's said of it but by name.
export async function makeCopy(cwd, dir, { stopped, without = [] } = {}) {
  const from = realOf(cwd)
  if (!from) throw plain("This agent's folder isn't there any more.", 'copy')
  const home = realOf(fresh(dir))
  const c = { dir: home, from, work: path.join(home, 'work'), git: path.join(home, 'git'), base: null, tree: null, left: null }
  try {
    const list = await withFiles(from, (g) => g(['ls-files', '-z', '--cached', '--others', '--exclude-standard']))
    if (!list.ok) throw wontRead(list)
    const all = NUL(list.out)
    if (!all.length) throw plain('This folder has no files yet, so a subagent has nothing to start from.', 'noFiles')
    fs.mkdirSync(c.work, { mode: 0o700 })
    newRepo(c.git)
    const kept = new Set(await matching(c, without, all))
    if (kept.size === all.length) throw plain("Your own settings keep your agents from reading this folder's files, so a subagent isn't given them either.", 'copy')
    c.left = await carry(from, c.work, all.filter((f) => !kept.has(f)), { stopped })
    c.left.kept = [...kept]
    const made = await commitAll(c, c.work, null, MADE)
    c.base = made.commit
    c.tree = made.tree
    return c
  } catch (e) {
    await dropCopy(c)
    throw e
  }
}

// Those of `names` that gitignore patterns name, as git itself reads the patterns (case left aside, as
// a Mac's disk does), looked up by name alone: no folder of files is read.
export async function matching(c, patterns, names) {
  if (!patterns.length || !names.length) return []
  const info = path.join(c.git, 'info', 'exclude')
  const none = fresh(path.join(c.git, 'names'))
  fs.writeFileSync(info, `${patterns.join('\n')}\n`)
  try {
    const r = await ownRepo(c.git, none, ['-c', 'core.ignorecase=true', 'check-ignore', '--no-index', '-z', '--stdin'], { input: names.map((f) => `${f}\0`).join('') })
    // (None of them named: it ends with 1 and no words. Anything else is a failure.)
    if (!r.ok && !(r.err === 'git stopped without saying why (1)' && !r.out)) throw said(r, "Git couldn't tell which files your own settings keep from your agents, so a subagent isn't started.")
    return NUL(r.out)
  } finally {
    fs.rmSync(info, { force: true })
    fs.rmSync(none, { recursive: true, force: true })
  }
}

// What the worker left in its copy, once it's over, taken out and kept as a commit in Bridge AI's
// repository; the copy itself goes. { commit (null: nothing changed), files, stat, insertions,
// deletions, patch, outside (links that lead out, which are never applied), git, inner, missed }.
export async function takeWork(c, { stopped } = {}) {
  // (Out of the worker's reach, and a folder, not a link it put there instead.)
  const left = path.join(c.dir, 'left')
  try { fs.renameSync(c.work, left) } catch { /* said below */ }
  if (!fs.lstatSync(left, { throwIfNoEntry: false })?.isDirectory()) throw plain("The subagent's copy isn't there any more, so its work couldn't be read.", 'git')
  const list = await ownRepo(c.git, left, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { timeout: 120_000 })
  if (!list.ok) throw said(list, TOOK, 'git')
  const done = fresh(path.join(c.dir, 'done'))
  // (The agent's own words for "too much": its copy, not the project.)
  const got = await carry(left, done, NUL(list.out), { stopped }).catch((e) => { throw e.code === 'copy' ? plain('The subagent left more files in its copy than Bridge AI takes back, so its work was set aside.', 'tooMuch') : e })
  if (fs.lstatSync(path.join(left, '.git'), { throwIfNoEntry: false })) got.git.push('.git') // (git never lists it)
  const m = await commitAll(c, done, c.base, TOOK)
  await Promise.all([remove(done), remove(left)])
  const more = { outside: got.outside, git: got.git, inner: got.inner, missed: got.missed }
  if (m.tree === c.tree) return { commit: null, files: [], stat: '', insertions: 0, deletions: 0, patch: '', ...more }
  const [stat, num, patch] = await Promise.all([
    ownRepo(c.git, null, ['diff', '--stat', c.base, m.commit]),
    ownRepo(c.git, null, ['diff', '--numstat', '-z', '--no-renames', c.base, m.commit]),
    ownRepo(c.git, null, ['diff', '--binary', '--full-index', c.base, m.commit]),
  ])
  if (!num.ok || !patch.ok) throw said(num.ok ? patch : num, TOOK, 'git')
  let insertions = 0
  let deletions = 0
  const files = []
  for (const rec of NUL(num.out)) {
    const x = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(rec)
    if (!x) continue
    files.push(x[3])
    insertions += Number(x[1]) || 0
    deletions += Number(x[2]) || 0
  }
  return { commit: m.commit, files, stat: stat.out.trim(), insertions, deletions, patch: patch.out, ...more }
}

// A fresh checkout of what's kept, for its check, with the ignored files the project asks for in a
// copy (.worktreeinclude, as Own branch's: read as every other file is). Its folder.
export async function checkout(c, commit, { stopped } = {}) {
  const to = fresh(path.join(c.dir, 'check'))
  const words = "Git couldn't make a fresh copy of its changes for the check."
  const index = path.join(c.git, 'check-index')
  fs.rmSync(index, { force: true })
  for (const args of [['read-tree', commit], ['checkout-index', '-a', '-f']]) {
    const r = await ownRepo(c.git, to, args, { write: true, index, timeout: 180_000 })
    if (!r.ok) throw said(r, words)
  }
  const extra = await withFiles(c.from, async (g) => {
    if (!fs.lstatSync(path.join(c.from, '.worktreeinclude'), { throwIfNoEntry: false })?.isFile()) return { ok: false }
    const named = await g(['ls-files', '-z', '--others', '--ignored', '--exclude-from=.worktreeinclude'])
    return named.ok && named.out ? g(['check-ignore', '-z', '--stdin'], { input: named.out }) : { ok: false }
  }).catch(() => ({ ok: false }))
  if (extra.ok) await carry(c.from, to, NUL(extra.out), { stopped }).catch((e) => { if (e.code === 'aborted') throw e; console.log(`Subagent check: the files .worktreeinclude names weren't copied: ${e.message}`) })
  return to
}

// Whether it still fits the project as it is now: the files it touches carried again, and the two
// merged in Bridge AI's repository. { clean, checked, files (that overlap), patch (from the project as
// it is now, when clean) }; checked false where this git can't tell (before 2.40).
export async function fits(c, w) {
  const now = fresh(path.join(c.dir, 'now'))
  const index = path.join(c.git, 'now-index')
  try {
    if (realOf(c.from) !== c.from) return { clean: false, checked: true, files: [], patch: null }
    const got = await carry(c.from, now, w.files)
    // (One that's a link out, or can't be read, now: it isn't the file the change was made to.)
    const odd = [...got.outside, ...got.inner, ...got.missed]
    if (odd.length) return { clean: false, checked: true, files: odd.slice(0, 20), patch: null }
    fs.rmSync(index, { force: true })
    const words = "Git couldn't compare its changes with your folder."
    const r = await ownRepo(c.git, now, ['read-tree', c.base], { index })
    const u = r.ok ? await ownRepo(c.git, now, [...FAST, 'update-index', '-z', '--add', '--remove', '--replace', '--stdin'], { index, input: w.files.map((f) => `${f}\0`).join('') }) : r
    if (!u.ok) throw said(u, words, 'git')
    const mine = await commitIndex(c, c.base, words, index)
    const m = await ownRepo(c.git, null, [...FAST, 'merge-tree', '--write-tree', '-z', '--name-only', '--no-messages', `--merge-base=${c.base}`, mine.commit, w.commit])
    const [tree, ...files] = NUL(m.out)
    if (!SHA.test(tree || '')) return { clean: true, checked: false, files: [], patch: null }
    if (!m.ok) return { clean: false, checked: true, files: files.slice(0, 20), patch: null }
    const d = await ownRepo(c.git, null, ['diff', '--binary', '--full-index', mine.commit, tree])
    return { clean: true, checked: true, files: [], patch: d.ok ? d.out : null }
  } finally {
    fs.rmSync(now, { recursive: true, force: true })
  }
}

// The change put in the agent's folder: all of it, or (when it doesn't fit) none. { ok, fits, err }.
export async function applyTo(c, patch) {
  if (!patch.trim()) return { ok: true, fits: true, err: '' } // (your folder has the same change already)
  // (The folder it was copied from, and still that one: never what a link there leads to now.)
  if (realOf(c.from) !== c.from) return { ok: false, fits: false, err: 'the folder is not where it was' }
  return withFiles(c.from, async (g, at) => {
    const top = realOf(at.top)
    if (!top || !isInside(c.from, top)) return { ok: false, fits: false, err: 'the folder is not in its repository' }
    const below = path.relative(top, c.from).split(path.sep).join('/')
    const args = ['--whitespace=nowarn', '--no-ignore-whitespace', ...(below ? [`--directory=${below}`] : [])]
    const o = { input: patch, plain: true, only: c.from }
    const look = await g(['apply', '--check', ...args], o)
    if (!look.ok) return { ok: false, fits: false, err: look.err }
    const r = await g(['apply', ...args], { ...o, write: true })
    return { ok: r.ok, fits: true, err: r.err }
  })
}

// The run's folder, gone.
export async function dropCopy(c) {
  if (c?.dir) await remove(c.dir)
}
export const newId = () => `ms-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`
