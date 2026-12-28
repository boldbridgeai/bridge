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
//   Applied           Only where it fits the folder as it is now (fits): never over a change it overlaps.
//                     git apply of the difference between two of Bridge AI's own trees, each file whole
//                     by its hash, all or nothing, in a sandbox that may write the agent's folder and nothing else, nor any git
//                     folder in it. Only on a Mac so far: without that sandbox a folder swapped for a
//                     link as it's applied could put a file in .git/hooks.
//
// On a Mac the kernel holds "no link on the way" (O_NOFOLLOW_ANY); on Linux the open file's own path is
// asked for and compared; on Windows its path is looked at again once it's open (a link swapped in
// and out again between the two is a race left there).
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { IS_MAC, IS_WIN, asDisk } from './paths.js'
import { withFiles, ownRepo, AS_IS } from './gitsafe.js'

export const MAX_FILES = 50_000
export const MAX_BYTES = 1024 * 1024 * 1024
const O_NOFOLLOW_ANY = 0x20000000
const plain = (message, code) => Object.assign(new Error(message), { code })
const realOf = (p) => { try { return fs.realpathSync.native(p) } catch { return null } }
const isThere = (p) => { try { return !!fs.lstatSync(p, { throwIfNoEntry: false }) } catch { return false } }
const isFile = (p) => { try { return !!fs.lstatSync(p, { throwIfNoEntry: false })?.isFile() } catch { return false } }
const isInside = (p, dir) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep)

// A name git, or a disk that ignores case, trailing dots or invisible characters, takes for .git.
const UNSEEN = /[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g
const bare = (seg) => { const x = asDisk(seg.replace(UNSEEN, '')).split(':')[0]; let n = x.length; while (n && (x[n - 1] === '.' || x[n - 1] === ' ')) n--; return x.slice(0, n) }
const isGit = (seg) => /^(?:\.git|git~\d+)$/.test(bare(seg))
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

// ---------- Settings tools run commands from ----------

// A change to these is applied only by a person choosing to, whatever else is asked of them: what
// agents, editors, git, package managers and shells take settings or instructions from by themselves.
// (Claude Code's own protected paths, code.claude.com/docs/en/permission-modes#protected-paths, and the
// other agents', CI's and commit hooks'.) By name, anywhere in the path, as a disk takes a name (bare).
// What each agent Bridge AI can start (agents.js AGENTS) reads in a folder, by its kind, from its own
// docs. One there that isn't here fails a check (test/suites/multi-subagents.mjs).
export const TOOLS_OF = {
  claude: ['.claude', '.mcp.json', '.claude.json', 'claude.md', 'claude.local.md', 'remote-settings.json'],
  codex: ['.codex', '.agents', 'agents.md', 'agents.override.md'],
  gemini: ['.gemini', 'gemini.md'],
  agy: ['.antigravity', '.agent', '.agents', '.gemini', 'gemini.md'],
  grok: ['.grok', 'agents.md'],
  'grok-cli': ['.grok', 'agents.md'],
  cursor: ['.cursor', '.cursorrules'],
  copilot: ['.copilot', '.github', '.mcp.json', '.vscode'],
  opencode: ['.opencode', 'opencode.json', 'opencode.jsonc'],
  amp: ['.amp', '.agents', 'agents.md', 'agent.md'],
  qwen: ['.qwen', 'qwen.md'],
  aider: ['.aider.conf.yml', '.aider.conf.yaml', '.aider.model.settings.yml', '.aider.model.metadata.json'],
  goose: ['.goose', '.goosehints'],
  muse: ['.muse', 'muse.md'],
  crush: ['.crush', 'crush.json', '.crush.json', 'crush.md', 'crush.local.md'],
  kiro: ['.kiro', '.amazonq'],
  kimi: ['.kimi', '.kimi-code'],
  auggie: ['.augment', '.augment-guidelines'],
  droid: ['.factory', '.droid.yaml'],
  vibe: ['.vibe'],
}
const TOOL_DIRS = ['.windsurf', '.zed', '.continue', '.roo', '.cline', '.junie', '.trae', '.fleet', '.vscode', '.vs', '.idea', '.devcontainer', '.husky', '.githooks', '.git-hooks', '.lefthook', '.nova', '.codeium', '.github', '.gitlab', '.circleci', '.cargo', '.yarn', '.mvn', '.mise', '.direnv', '.config', '.helix', '.hg', '.jj', '.sl',
  '.kilocode', '.claude-plugin', '.mcp', '.pi', '.tabnine', '.openhands', '.aiassistant', '.bolt', '.conductor', '.run', '.vim', '.nvim', '.hooks', '.trunk', '.bundle', '.buildkite', '.woodpecker', '.teamcity', '.semaphore', '.forgejo', '.gitea']
const TOOL_NAMES = ['mcp.json', 'mcp_config.json', 'mcp_servers.json', 'mcp_settings.json', 'hooks.json', '.windsurfrules', '.clinerules', '.roorules', '.roomodes', '.kilocoderules', '.kilocodemodes', '.continuerules', '.rules', 'warp.md', 'replit.md', '.replit', '.openhands_instructions', 'conductor.json', '.worktreeinclude',
  '.gitattributes', '.gitmodules', '.gitconfig', '.overcommit.yml', '.overcommit.yaml', '.pre-commit-config.yml', '.pre-commit-config.yaml', '.simple-git-hooks.json', '.simple-git-hooks.js', '.simple-git-hooks.cjs', '.gitlab-ci.yml', '.gitlab-ci.yaml', '.devcontainer.json',
  '.huskyrc', '.huskyrc.json', '.huskyrc.js', '.rusty-hook.toml', 'captainhook.json', '.travis.yml', '.drone.yml', '.woodpecker.yml', '.woodpecker.yaml', '.cirrus.yml', '.appveyor.yml', 'appveyor.yml', 'azure-pipelines.yml', 'azure-pipelines.yaml', 'bitbucket-pipelines.yml', 'jenkinsfile', '.actrc',
  '.env', '.envrc', '.autoenv', '.autoenv.zsh', '.tool-versions', '.corepack.env', 'uv.toml', 'poetry.toml', 'pdm.toml', '.bowerrc', 'mise.toml', 'mise.local.toml', '.mise.toml', '.mise.local.toml', '.npmrc', '.yarnrc', '.yarnrc.yml', '.yarnrc.yaml', '.pnp.cjs', '.pnp.loader.mjs', '.pnpmfile.cjs', '.pnpmfile.mjs', 'bunfig.toml', '.bunfig.toml', '.bazelrc', '.bazelversion', '.bazeliskrc', 'gradle-wrapper.properties', 'maven-wrapper.properties',
  '.bashrc', '.bash_profile', '.bash_login', '.bash_aliases', '.bash_logout', '.zshrc', '.zprofile', '.zshenv', '.zlogin', '.zlogout', '.profile', '.ripgreprc', '.vimrc', '.exrc', '.nvim.lua', '.lldbinit', '.gdbinit', 'pyrightconfig.json',
  '.nvimrc', '.lvimrc', '.dir-locals.el', '.dir-locals-2.el', '.sublime-project', '.tmux.conf', '.tmuxinator.yml', '.wezterm.lua', '.screenrc', '.inputrc', '.pdbrc', '.irbrc', '.pryrc', '.rprofile', '.renviron', '.ghci', '.iex.exs', '.erlang', '.ocamlinit', '.perldb']
const TOOL_ANY = new Set([...TOOL_DIRS, ...TOOL_NAMES, ...Object.values(TOOLS_OF).flat()])
// (...and by how it starts or ends: Lefthook's, lint-staged's, a VS Code workspace, whose tasks and
// settings are as .vscode's, a Sublime one, whose build systems are commands, a .env for one place
// (.env.local), but not the sample nothing loads.)
const isTool = (x) => TOOL_ANY.has(x) || x.endsWith('.code-workspace') || x.endsWith('.sublime-project') || (x.startsWith('.env.') && !/\.(?:example|sample|template|dist)$/.test(x)) || x.startsWith('.lintstagedrc') || x.startsWith('lint-staged.config.') || ((x.startsWith('lefthook') || x.startsWith('.lefthook')) && /\.(?:ya?ml|toml|json)$/.test(x))
export const heldFile = (f) => String(f).split('/').some((seg) => isTool(bare(seg)))
// ...and a git folder with no .git around it (a bare repository, whose settings git runs programs from
// once something asks git about that folder): its HEAD, or anything beside or below one.
const inBare = (from, f, seen) => {
  const p = f.split('/')
  if (bare(p.at(-1)) === 'head') return true
  for (let i = p.length - 1; i > 0; i--) {
    const d = p.slice(0, i).join('/')
    if (!seen.has(d)) seen.set(d, isFile(path.join(from, ...p.slice(0, i), 'HEAD')))
    if (seen.get(d)) return true
  }
  return false
}
export const heldIn = (c, files) => { const seen = new Map(files.filter((f) => bare(f.split('/').at(-1)) === 'head').map((f) => [path.posix.dirname(f), true])); return files.filter((f) => heldFile(f) || inBare(c.from, f, seen)) }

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
// (Sixteen at a time; one that throws ends them all.)
const lanes = (list, one) => { let i = 0; return Promise.all(Array.from({ length: 16 }, async () => { while (i < list.length) try { await one(list[i++]) } catch (e) { i = list.length; throw e } })) }
// `names` as the disk itself spells them, which rules and lists are then compared with: it opens one
// file by several names (Secrets, \u017fecrets and secrets, on a Mac), and git's index holds whatever was
// written there. A Map to { at (null: one the disk takes for another by a rule of its own, or that a link leads to: left
// out), there }; what isn't there keeps its own name below the folders that are.
export async function asOnDisk(top, names) {
  const dirs = new Map()
  const inside = (d) => {
    if (!dirs.has(d)) {
      dirs.set(d, fs.promises.readdir(path.join(top, ...d.split('/').filter(Boolean)), { withFileTypes: true }).then((list) => {
        const m = { exact: new Map(), folded: new Map() }
        for (const e of list) { m.exact.set(e.name, e); const k = asDisk(e.name); if (!m.folded.has(k)) m.folded.set(k, e) }
        return m
      }).catch(() => null))
    }
    return dirs.get(d)
  }
  const out = new Map()
  await lanes(names, async (rel) => {
    const p = rel.split('/')
    const at = []
    for (let i = 0; i < p.length; i++) {
      const here = await inside(at.join('/'))
      let e = here?.exact.get(p[i])
      if (!e && here && isThere(path.join(top, ...at, p[i]))) {
        e = here.folded.get(asDisk(p[i]))
        if (!e) return out.set(rel, { at: null, there: true })
      }
      // (Below a link: nothing of the folder's own. Or gone.)
      if (e?.isSymbolicLink() && i < p.length - 1) return out.set(rel, { at: null, there: true })
      if (!e || (i < p.length - 1 && !e.isDirectory())) return out.set(rel, { at: [...at, ...p.slice(i)].join('/'), there: false })
      at.push(e.name)
    }
    return out.set(rel, { at: at.join('/'), there: true })
  })
  return out
}
// The links among `names` that stay in the folder: Map(where one leads, from the folder's top ('' is the
// folder) -> [the links that lead there]).
async function linksIn(top, names) {
  const out = new Map()
  await lanes(names, async (rel) => {
    const p = path.join(top, ...rel.split('/'))
    if (!(await fs.promises.lstat(p).catch(() => null))?.isSymbolicLink()) return
    const real = await fs.promises.realpath(p).catch(() => null)
    if (!real || !isInside(real, top)) return
    const to = path.relative(top, real).split(path.sep).join('/')
    out.set(to, [...(out.get(to) || []), rel])
  })
  return out
}
// The other names `name` has through those links: conf/x.json for data/x.json, where conf leads to data.
function* through(links, name) {
  const p = name.split('/')
  for (let i = p.length; i >= 0; i--) for (const l of links.get(p.slice(0, i).join('/')) || []) yield [l, ...p.slice(i)].join('/')
}

// The files `list` names (paths with /), from one folder to another (realpaths both; `to` is written
// by Bridge AI alone), as the disk spells them. Files first and links last, so no file is ever written
// through one. but(names): those of them that aren't carried (what the person's settings keep). Gives
// what was carried and what wasn't: { files, bytes, links, outside (links that lead out), git (named
// .git), inner (repositories of their own), missed (couldn't be read), kept (what but gave) }.
export async function carry(from, to, list, { most = MAX_FILES, max = MAX_BYTES, stopped = () => false, but = null } = {}) {
  const out = { files: 0, bytes: 0, links: 0, outside: [], git: [], inner: [], missed: [], kept: [] }
  const all = [...new Set(list)]
  if (all.length > most) throw plain(`This folder has over ${most.toLocaleString('en-US')} files that git doesn't ignore, so a subagent can't have its own copy of it.`, 'copy')
  const found = new Set()
  const spelled = await asOnDisk(from, all.filter((rel) => {
    if (rel.endsWith('/')) out.inner.push(rel.slice(0, -1))
    else if (!safePath(rel)) (rel.split('/').some(isGit) ? out.git : out.missed).push(rel)
    else return true
    return false
  }))
  for (const [rel, x] of spelled) if (!x.at) out.missed.push(rel); else if (x.there) found.add(x.at) // (else deleted since it was tracked)
  out.kept = but ? await but([...found]) : []
  for (const f of out.kept) found.delete(f)
  const names = [...found]
  const links = []
  const made = new Set([''])
  const folder = async (rel) => {
    const d = path.posix.dirname(rel)
    if (d === '.' || made.has(d)) return
    await fs.promises.mkdir(path.join(to, ...d.split('/')), { recursive: true, mode: 0o700 })
    made.add(d)
  }
  const one = async (rel) => {
    if (stopped()) throw plain('Stopped.', 'aborted')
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
  await lanes(names, one)
  for (const rel of links) {
    const p = path.join(from, ...rel.split('/'))
    // (Its bytes as they are, or not at all: one that isn't UTF-8 would come out as another target.)
    const bytes = await fs.promises.readlink(p, { encoding: 'buffer' }).catch(() => null)
    const target = bytes && Buffer.from(bytes.toString('utf8')).equals(bytes) ? bytes.toString('utf8') : null
    // (Its folder still the one it was: what a folder swapped for a link holds isn't this one's.)
    if (target === null || realOf(path.dirname(p)) !== path.dirname(p)) { out.missed.push(rel); continue }
    if (!staysIn(rel, target)) { out.outside.push(rel); continue }
    // (Never made through a link made just before, which would put it somewhere else in the copy, where
    // the same words can lead out.)
    try {
      await folder(rel)
      const into = path.dirname(path.join(to, ...rel.split('/')))
      if (realOf(into) !== into) { out.missed.push(rel); continue }
      await fs.promises.symlink(target, path.join(to, ...rel.split('/')))
      out.links++
    } catch (e) { if (e.code !== 'EEXIST') out.missed.push(rel) }
  }
  return out
}

// ---------- A folder of a run's, gone ----------

// On a Mac: rm in a sandbox that may write in that folder and nowhere else, so a link in it leads to
// nothing it can delete (tried again, what was locked or closed in it is opened first, the same way). On
// Linux: each folder opened (never a link) and emptied through itself, never by its path. (On Windows a
// worker has no way to leave a program running.)
const ONLY_THERE = '(version 1)(allow default)(deny file-write*)(allow file-write* (subpath (param "DIR")) (literal "/dev/null"))'
const held = (dir, ...cmd) => new Promise((resolve) => execFile('/usr/bin/sandbox-exec', ['-D', `DIR=${dir}`, '-p', ONLY_THERE, ...cmd, dir], { cwd: '/', timeout: 120_000 }, () => resolve()))
const FOLDER = fs.constants.O_RDONLY | (fs.constants.O_DIRECTORY || 0) | (fs.constants.O_NOFOLLOW || 0)
// (Each folder on the way down is held open, so no more than DEEP of them: one deeper is moved up to the
// top, through both folders as they're open, and emptied from there. by: an open folder as a path.)
const DEEP = 64
export async function emptied(top, { by = (h) => `/proc/self/fd/${h.fd}/` } = {}) {
  let moved = 0
  let root = null
  const clear = async (p, depth) => {
    let h = null
    try { h = await fs.promises.open(p, FOLDER) } catch (e) { if (e.code !== 'ENOENT') await fs.promises.unlink(p).catch(() => {}); return }
    try {
      const at = Buffer.from(await by(h))
      root ||= at
      for (const n of await fs.promises.readdir(at, { encoding: 'buffer' })) {
        const inner = Buffer.concat([at, n])
        if (depth < DEEP) await clear(inner, depth + 1)
        else await fs.promises.rename(inner, Buffer.concat([root, Buffer.from(`deep-${moved++}-${crypto.randomBytes(4).toString('hex')}`)])).catch(() => {})
      }
      // (What was moved up came after the top's own list was read.)
      if (depth === 0) for (let was = -1; was !== moved;) { was = moved; for (const n of await fs.promises.readdir(at, { encoding: 'buffer' })) await clear(Buffer.concat([at, n]), 1) }
    } catch { /* what's left is tried again */ } finally { await h.close().catch(() => {}) }
    await fs.promises.rmdir(p).catch(() => {})
  }
  await clear(top, 0)
}
// dir: its folder's realpath (Bridge AI's own) and a name in it. (Renamed first, so nothing finds it
// by its name; one that's still written in as it goes is tried again, and what's left goes at start.)
// Whether it's all gone.
export async function remove(dir) {
  if (!isThere(dir)) return true
  let at = `${dir}-gone-${crypto.randomBytes(4).toString('hex')}`
  try { fs.renameSync(dir, at) } catch { at = dir }
  for (let i = 0; i < 8 && isThere(at); i++) {
    if (i) await new Promise((r) => setTimeout(r, 50 * i))
    if (IS_MAC) {
      if (i) { await held(at, '/usr/bin/chflags', '-R', 'nouchg,nouappnd'); await held(at, '/bin/chmod', '-R', '-N'); await held(at, '/bin/chmod', '-R', 'u+rwx') }
      await held(at, '/bin/rm', '-rf', '--')
    } else if (IS_WIN) await fs.promises.rm(at, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
    else await emptied(at)
  }
  if (!isThere(at)) return true
  console.log(`Subagent copy: not all of it could be removed${!IS_MAC && !IS_WIN && !isThere('/proc/self/fd') ? ' (/proc, which Bridge AI removes one through, isn\'t there)' : ''}; it's tried again when Bridge AI starts.`)
  return false
}

// ---------- Bridge AI's repository for one run ----------

const NUL = (s) => String(s || '').split('\0').filter(Boolean)
const IDENT = { GIT_AUTHOR_NAME: 'Bridge AI', GIT_AUTHOR_EMAIL: 'subagent@bridge-ai.invalid', GIT_COMMITTER_NAME: 'Bridge AI', GIT_COMMITTER_EMAIL: 'subagent@bridge-ai.invalid' } // private-ok: a made-up address on a reserved domain, for commits that never leave this computer
const FAST = ['-c', 'core.looseCompression=0', '-c', 'core.fsync=none']
const MADE = "Git couldn't make the subagent its own copy of this folder."
const TOOK = "Git couldn't read what the subagent changed."
const SHA = /^[0-9a-f]{40}$/
const NO_WORDS = 'git stopped without saying why (1)' // (gitsafe.js: it ended with 1, which for some commands is an answer)
const fresh = (dir) => { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); return dir }
const said = (r, words, code = 'copy') => { console.log(`Subagent copy: ${String(r?.err || 'no answer').split('\n')[0].slice(0, 300)}`); return plain(words, code) }

function newRepo(dir) {
  for (const d of ['objects/info', 'objects/pack', 'refs/heads', 'info', 'tmp']) fs.mkdirSync(path.join(dir, ...d.split('/')), { recursive: true, mode: 0o700 })
  fs.writeFileSync(path.join(dir, 'HEAD'), 'ref: refs/heads/main\n')
  fs.writeFileSync(path.join(dir, 'config'), `[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tfilemode = ${!IS_WIN}\n\tsymlinks = ${!IS_WIN}\n\tignorecase = false\n\tprecomposeunicode = false\n\tautocrlf = false\n\tlongpaths = true\n\tprotectHFS = true\n\tprotectNTFS = true\n\tquotepath = false\n\tlogallrefupdates = false\n`)
  // (diff=whole: a name with no settings, so git tells by itself what's text, but where whole gives it some.)
  fs.writeFileSync(path.join(dir, 'info', 'attributes'), `${AS_IS}* diff=whole\n`)
}
// Every file of a folder Bridge AI alone writes, as a commit on `parent`: { tree, commit }. (Its index made
// anew: from an old one, on a disk that ignores case, a name that only changed that would be there twice.)
async function commitAll(c, folder, parent, words) {
  fs.rmSync(path.join(c.git, 'index'), { force: true })
  const add = await ownRepo(c.git, folder, [...FAST, 'add', '-A', '-f', '--', '.'], { timeout: 180_000 })
  if (!add.ok) throw said(add, words)
  const tree = await treeOf(c, words)
  return { tree, commit: await commitOf(c, tree, parent, words) }
}
async function treeOf(c, words, index = null) {
  const t = await ownRepo(c.git, null, [...FAST, 'write-tree'], { index })
  if (!t.ok || !SHA.test(t.out.trim())) throw said(t, words)
  return t.out.trim()
}
async function commitOf(c, tree, parent, words) {
  const m = await ownRepo(c.git, null, [...FAST, 'commit-tree', '--no-gpg-sign', tree, ...(parent ? ['-p', parent] : []), '-m', 'Bridge AI subagent'], { env: IDENT })
  if (!m.ok || !SHA.test(m.out.trim())) throw said(m, words)
  return m.out.trim()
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
// limits: gitignore patterns of files the agents' own settings keep from them (agentlimits.js): unread,
// never in it, nor in what's said of it but by name; and unwritten (matching, once it's over).
// changes: it's to change files, which can be put back only where git names contents as Bridge AI's own
// repository does (SHA-1).
export async function makeCopy(cwd, dir, { stopped, limits = { unread: [], unwritten: [] }, changes = false } = {}) {
  const from = realOf(cwd)
  if (!from) throw plain("This agent's folder isn't there any more.", 'copy')
  const home = realOf(fresh(dir))
  const c = { dir: home, from, work: path.join(home, 'work'), git: path.join(home, 'git'), base: null, tree: null, left: null, links: new Map(), unread: limits.unread }
  try {
    const list = await withFiles(from, async (g, at) => ({ ...await g(['ls-files', '-z', '--cached', '--others', '--exclude-standard']), format: at.format }))
    if (!list.ok) throw wontRead(list)
    if (changes && list.format !== 'sha1') throw plain("This repository uses SHA-256, and Bridge AI can't apply a subagent's changes in one yet, so it wasn't started. A read-only subagent works here.", 'copy')
    const all = NUL(list.out)
    if (!all.length) throw plain('This folder has no files yet, so a subagent has nothing to start from.', 'noFiles')
    fs.mkdirSync(c.work, { mode: 0o700 })
    newRepo(c.git)
    const but = async (names) => {
      if (!limits.unread.length && !limits.unwritten.length) return []
      // (Links git ignores too, which are files' other names all the same; not what's in an ignored folder.)
      const ignored = await withFiles(from, (g) => g(['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory']))
      if (!ignored.ok) throw wontRead(ignored)
      c.links = await linksIn(from, [...new Set([...names, ...NUL(ignored.out).filter((f) => safePath(f))])])
      return matching(c, limits.unread, names)
    }
    c.left = await carry(from, c.work, all, { stopped, but })
    if (c.left.kept.length && !c.left.files && !c.left.links) throw plain("Your own settings keep your agents from reading this folder's files, so a subagent isn't given them either.", 'copy')
    const made = await commitAll(c, c.work, null, MADE)
    c.base = made.commit
    c.tree = made.tree
    return c
  } catch (e) {
    await dropCopy(c)
    throw e
  }
}

// Those of `names` that gitignore patterns name, as git itself reads the patterns: by the name, by it as
// the disk takes it (asDisk: case and Unicode's forms aside), and by the names it has through the
// folder's own links, up to two of them (c.links). Looked up by name alone: no folder of files is read.
const TOO_MANY = 400_000
const TOO_LONG = 40_000_000
export async function matching(c, patterns, names) {
  if (!patterns.length || !names.length) return []
  const info = path.join(c.git, 'info', 'exclude')
  const none = fresh(path.join(c.git, 'names'))
  const words = "Git couldn't tell which files your own settings keep from your agents, so a subagent isn't started."
  const of = new Map() // a name as it's asked about -> those of `names` it's one of
  let long = 0
  const ask = (n, name) => {
    for (const x of new Set([n, asDisk(n)])) { if (!of.has(x)) { of.set(x, new Set()); long += x.length } of.get(x).add(name) }
    if (of.size > TOO_MANY || long > TOO_LONG) throw plain("This folder's links give its files too many names for Bridge AI to keep a subagent to your own settings, so it isn't started.", 'copy')
  }
  let last = performance.now()
  for (const name of names) {
    ask(name, name)
    if (c.links.size) for (const one of through(c.links, name)) { ask(one, name); for (const two of through(c.links, one)) if (two.length <= 4096) ask(two, name) }
    // (Everything else Bridge AI does gets a turn too.)
    if (performance.now() - last > 10) { await new Promise((r) => setImmediate(r)); last = performance.now() }
  }
  fs.writeFileSync(info, `${[...new Set(patterns.flatMap((p) => [p, asDisk(p)]))].join('\n')}\n`)
  try {
    const r = await ownRepo(c.git, none, ['-c', 'core.ignorecase=true', 'check-ignore', '--no-index', '-z', '--stdin'], { input: [...of.keys()].map((f) => `${f}\0`).join(''), timeout: 30_000 })
    // (None of them named: it ends with 1 and no words. Anything else is a failure.)
    if (!r.ok && !(r.err === NO_WORDS && !r.out)) throw said(r, words)
    const named = new Set(NUL(r.out).flatMap((f) => [...(of.get(f) || [])]))
    return names.filter((f) => named.has(f))
  } finally {
    fs.rmSync(info, { force: true })
    fs.rmSync(none, { recursive: true, force: true })
  }
}

// What the worker left in its copy, once it's over, taken out and kept as a commit in Bridge AI's
// repository; the copy itself goes. { commit (null: nothing changed), files, each ([{ path, ins, del,
// text (false: not text, so it can't be shown) }]), insertions, deletions, patch (what's applied), diff
// (the same as a person reads it: asRead), outside (links that lead out, which are never applied), git,
// inner, missed, lost (of those, ones its copy had: nothing is applied then), ignored (new files the project's own .gitignore names, which aren't part of it), kept
// ([name, the name it gave it]: ones that keep theirs, see namesKept) }.
export async function takeWork(c, { stopped } = {}) {
  // (Out of the worker's reach, and a folder, not a link it put there instead.)
  const left = path.join(c.dir, 'left')
  try { fs.renameSync(c.work, left) } catch { /* said below */ }
  if (!fs.lstatSync(left, { throwIfNoEntry: false })?.isDirectory()) throw plain("The subagent's copy isn't there any more, so its work couldn't be read.", 'git')
  const list = await ownRepo(c.git, left, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { timeout: 120_000 })
  if (!list.ok) throw said(list, TOOK, 'git')
  const others = await ownRepo(c.git, left, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory', '--no-empty-directory'], { timeout: 120_000 })
  if (!others.ok) throw said(others, TOOK, 'git')
  const done = fresh(path.join(c.dir, 'done'))
  // (The agent's own words for "too much": its copy, not the project.)
  const got = await carry(left, done, NUL(list.out), { stopped }).catch((e) => { throw e.code === 'copy' ? plain('The subagent left more files in its copy than Bridge AI takes back, so its work was set aside.', 'tooMuch') : e })
  if (fs.lstatSync(path.join(left, '.git'), { throwIfNoEntry: false })) got.git.push('.git') // (git never lists it)
  const all = await commitAll(c, done, c.base, TOOK)
  const { m, kept } = await namesKept(c, all)
  await Promise.all([remove(done), remove(left)])
  const more = { outside: got.outside, git: got.git, inner: got.inner, missed: got.missed, kept, ignored: NUL(others.out).filter((f) => !f.split('/').some(isGit)) }
  if (m.tree === c.tree) return { commit: null, files: [], each: [], insertions: 0, deletions: 0, patch: '', diff: '', ...more, lost: [] }
  const [num, patch, read] = await Promise.all([
    ownRepo(c.git, null, ['diff', '--numstat', '-z', '--no-renames', c.base, m.commit]),
    ownRepo(c.git, null, ['diff', '--binary', '--full-index', '--no-renames', c.base, m.commit]),
    ownRepo(c.git, null, ['diff', '--no-renames', c.base, m.commit]),
  ])
  const bad = [num, patch, read].find((x) => !x.ok)
  if (bad) throw said(bad, TOOK, 'git')
  let insertions = 0
  let deletions = 0
  const each = []
  for (const rec of NUL(num.out)) {
    const x = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(rec)
    if (!x) continue
    const f = { path: x[3], ins: Number(x[1]) || 0, del: Number(x[2]) || 0, text: x[1] !== '-' }
    each.push(f)
    insertions += f.ins
    deletions += f.del
  }
  const files = each.map((f) => f.path)
  // (One its copy had and it left as something that can't be read isn't one it took away.)
  const lost = files.filter((f) => got.missed.includes(f))
  return { commit: m.commit, files, each, insertions, deletions, patch: patch.out, diff: asRead(read.out), ...more, lost }
}
// On a disk that ignores case (a Mac's), Readme.md and README.md are one file, which no patch can both take
// away and make. So a file whose name the worker only wrote another way keeps the name it has, with what
// was changed in it, and that's said (kept). m: what it left, as commitAll gives it.
async function namesKept(c, m) {
  const changes = await changedIn(c, c.base, m.commit, TOOK)
  const gone = new Map([...changes].filter(([, x]) => x.now === GONE).map(([f]) => [asDisk(f), f]))
  const id = (f) => { try { const st = fs.lstatSync(path.join(c.from, ...f.split('/')), { throwIfNoEntry: false }); return st ? `${st.dev}:${st.ino}` : null } catch { return null } }
  const kept = [...changes].filter(([, x]) => x.was === GONE).map(([f]) => [gone.get(asDisk(f)), f]).filter(([was, f]) => was && id(was) && id(was) === id(f))
  if (!kept.length) return { m, kept }
  const input = kept.map(([was, f]) => `0 ${'0'.repeat(40)}\t${f}\0${changes.get(f).now}\t${was}\0`).join('')
  const r = await ownRepo(c.git, null, [...FAST, 'update-index', '-z', '--index-info'], { input })
  if (!r.ok) throw said(r, TOOK, 'git')
  const tree = await treeOf(c, TOOK)
  return { m: { tree, commit: await commitOf(c, tree, c.base, TOOK) }, kept }
}
// Words as a person reads them: a character that can't be seen, that looks like a space and isn't one, or
// that turns the text after it around, is written out (a line's own ending left as it is, and the one
// that makes an emoji of the character before it).
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u00a0\u2028-\u202f\u2800\ufff9-\ufffb]|\r(?!\n)|\p{Default_Ignorable_Code_Point}/gu
const written = (x) => `\u27e8U+${x.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}\u27e9`
export const asRead = (text) => String(text).replace(HIDDEN, (x, at, all) => (x === '\ufe0f' && /[\p{Extended_Pictographic}0-9#*]$/u.test(all.slice(Math.max(0, at - 2), at)) ? x : written(x)))
// ...and a file's name: on one line, its only spaces plain ones.
export const nameRead = (f) => asRead(f).replace(/[\t\r\n]|(?! )\p{Zs}/gu, written)

// A fresh checkout of what's kept, for its check, with the ignored files the project asks for in a
// copy (.worktreeinclude, as Own branch's: read as every other file is, and never one the person's
// settings keep from their agents). Its folder.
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
  if (extra.ok) await carry(c.from, to, NUL(extra.out), { stopped, but: (names) => matching(c, c.unread, names) }).catch((e) => { if (e.code === 'aborted') throw e; console.log(`Subagent check: the files .worktreeinclude names weren't copied: ${e.message}`) })
  return to
}

// The files a change touches as they are in the project now, on top of what its copy was made from: { tree }
// in Bridge AI's repository, or { odd } (those that aren't a file it can be compared with: a link out, a
// folder, one that can't be read, or one there under a name written another way).
const COMPARED = "Git couldn't compare its changes with your folder."
async function asNow(c, files) {
  if (realOf(c.from) !== c.from) return { odd: [] }
  const now = fresh(path.join(c.dir, 'now'))
  const index = path.join(c.git, 'now-index')
  try {
    const at = await asOnDisk(c.from, files)
    const got = await carry(c.from, now, files)
    const odd = [...new Set([...files.filter((f) => at.get(f).at !== f), ...got.outside, ...got.inner, ...got.missed])]
    if (odd.length) return { odd }
    fs.rmSync(index, { force: true })
    // (By their exact names: on a disk that ignores case git would find one that's gone under another's.)
    const [there, gone] = [files.filter((f) => at.get(f).there), files.filter((f) => !at.get(f).there)]
    const lines = (l) => l.map((f) => `${f}\0`).join('')
    for (const [args, input] of [[['read-tree', c.base], ''], ...(gone.length ? [[[...FAST, 'update-index', '-z', '--force-remove', '--stdin'], lines(gone)]] : []), ...(there.length ? [[[...FAST, 'update-index', '-z', '--add', '--remove', '--replace', '--stdin'], lines(there)]] : [])]) {
      const r = await ownRepo(c.git, now, args, { index, input })
      if (!r.ok) throw said(r, COMPARED, 'git')
    }
    return { tree: await treeOf(c, COMPARED, index) }
  } finally {
    fs.rmSync(now, { recursive: true, force: true })
  }
}
// Whether it still fits the project as it is now: the files it touches carried again, and the two merged
// in Bridge AI's repository. { clean, checked, files (that overlap), patch (from the project as it is
// now, when clean: whole), merged (files that would hold a change made in the project since as well as
// its own) }. One that isn't clean is never applied, by anyone.
//   checked false: git couldn't tell (one before 2.40, which has no such merge, or one that failed or was
//   too slow). Then it fits only where none of its files changed since, by what's in them.
//   No file is followed to another name: git takes a file moved, or a whole folder, for the same one, and
//   puts what's changed at the old path since into the new one, which nobody was shown (a command in
//   notes/plan.json, once it's .vscode/tasks.json). Switched off, and what comes out is then held against
//   what was shown, path by path (asShown), whatever git made of it.
const NO_RENAMES = ['-c', 'merge.renames=false', '-c', 'merge.directoryRenames=false', '-c', 'diff.renames=false']
export async function fits(c, w) {
  const no = (files, checked = true) => ({ clean: false, checked, files, patch: null, merged: [] })
  c.seen = null
  if (!w.commit) return { clean: true, checked: true, files: [], patch: '', merged: [] }
  const now = await asNow(c, w.files)
  if (now.odd) return no(now.odd)
  const mine = await commitOf(c, now.tree, c.base, COMPARED)
  const [its, since] = [await changedIn(c, c.base, w.commit, COMPARED), await changedIn(c, c.base, now.tree, COMPARED)]
  const both = [...its.keys()].filter((f) => since.has(f) && since.get(f).now !== its.get(f).now)
  const m = await ownRepo(c.git, null, [...FAST, ...NO_RENAMES, 'merge-tree', '--write-tree', '-z', '--name-only', '--no-messages', `--merge-base=${c.base}`, mine, w.commit])
  let [tree, ...files] = NUL(m.out)
  // (It ends with 1, and no words, where the two overlap. Anything else but a tree is no answer.)
  const checked = SHA.test(tree || '') && (m.ok || m.err === NO_WORDS)
  if (checked && !m.ok) return no(files)
  if (!checked) {
    console.log(`Subagent copy: git couldn't merge (${String(m.err || 'no answer').split('\n')[0].slice(0, 200)}), so its files are compared as they are.`)
    if (both.length) return no(both, false)
    tree = w.commit
  }
  const other = asShown(its, since, await changedIn(c, now.tree, tree, COMPARED))
  if (other.length) return no(other, checked)
  const d = await whole(c, now.tree, tree)
  if (!d.ok) throw said(d, COMPARED, 'git')
  c.seen = { tree: now.tree, files: w.files }
  return { clean: true, checked, files: [], patch: d.out, merged: both }
}
// The difference between two trees as it's put in the folder. Every file, text too, in git's form for one
// that isn't: it holds the hash of the whole file it's for, and git writes it over exactly that or not at
// all. (Lines with a few around them go where the text looks the same, which in a file that has changed
// can be another function; and a line that isn't UTF-8 wouldn't come through as it is.)
const whole = (c, a, b) => ownRepo(c.git, null, ['-c', 'diff.whole.binary=true', 'diff', '--binary', '--full-index', '--no-renames', a, b])
// What differs between two of Bridge AI's own trees: Map(path -> { was, now }), each a file's kind and
// contents ('100644 <sha>', GONE where there's none).
const GONE = `000000 ${'0'.repeat(40)}`
async function changedIn(c, a, b, words) {
  const r = await ownRepo(c.git, null, ['diff-tree', '-r', '-z', '--raw', '--full-index', '--no-renames', a, b])
  if (!r.ok) throw said(r, words, 'git')
  const out = new Map()
  const rec = NUL(r.out)
  for (let i = 0; i + 1 < rec.length; i += 2) {
    const x = /^:(\d{6}) (\d{6}) ([0-9a-f]{40}) ([0-9a-f]{40}) [A-Z]\d*$/.exec(rec[i])
    if (!x) throw plain(words, 'git')
    out.set(rec[i + 1], { was: `${x[1]} ${x[3]}`, now: `${x[2]} ${x[4]}` })
  }
  return out
}
// The files that applying would make something else than what was shown: each one it changes must come
// out as it left it, or, where the project's own changed since too, as a file made of those two; and no
// other may change at all. (its, since: what it changed, what the project did; done: what would be.)
const PLAIN_FILE = /^100(?:644|755) /
export function asShown(its, since, done) {
  const odd = [...done.keys()].filter((f) => !its.has(f))
  for (const [f, x] of its) {
    const here = since.get(f)?.now ?? x.was
    const then = done.get(f)?.now ?? here
    // (Gone, with what the project had changed in it: not something git may settle.)
    if (then === x.now && !(then === GONE && here !== GONE && here !== x.was)) continue
    if (since.has(f) && here !== x.now && [x.was, here, x.now, then].every((v) => PLAIN_FILE.test(v))) continue
    odd.push(f)
  }
  return odd
}

// A change that fits, put in the agent's folder: all of it, or (when it doesn't fit after all) none.
// { ok, fits, files (that changed meanwhile), err }. The files it touches are looked at once more, the
// moment before, against what they were as it was compared (c.seen); and git, as it writes, against the
// hash of each (whole).
export async function applyTo(c, patch) {
  if (!IS_MAC) return { ok: false, fits: false, files: [], err: 'applying needs a sandbox, which only a Mac has here' }
  // (The folder it was copied from, and still that one: never what a link there leads to now.)
  if (realOf(c.from) !== c.from) return { ok: false, fits: false, files: [], err: 'the folder is not where it was' }
  if (!c.seen) return { ok: false, fits: false, files: [], err: 'its changes were not compared with the folder' }
  if (!patch.trim()) return { ok: true, fits: true, files: [], err: '' } // (your folder has the same change already)
  const { tree, files } = c.seen
  return putIn(c, patch, { files, look: async () => {
    const now = await asNow(c, files)
    if (now.odd) return { ok: false, fits: false, files: now.odd, err: 'changed as it was being applied' }
    return now.tree === tree ? null : { ok: false, fits: false, files: [...(await changedIn(c, tree, now.tree, COMPARED)).keys()], err: 'changed as it was being applied' }
  } })
}
// ...written there. Its sandbox may write in that folder, and never in a git folder there, whatever a
// folder on the way is swapped for as it runs; nor in settings tools run commands from, but the ones it
// changes. look(): what ends it, asked last.
const CHANGED = /does not match the current contents|does not apply|patch failed|already exists in working directory|No such file or directory|wrong type|beyond a symbolic link|is not empty/
export async function putIn(c, patch, { files = [], look = async () => null } = {}) {
  const own = new Set(files.flatMap((f) => f.split('/').map(bare)))
  const never = ['.git', ...[...TOOL_ANY].filter((n) => !own.has(n))]
  return withFiles(c.from, async (g, at) => {
    const top = realOf(at.top)
    if (at.format !== 'sha1') return { ok: false, fits: true, files: [], err: 'the repository uses SHA-256' }
    if (!top || !isInside(c.from, top)) return { ok: false, fits: false, files: [], err: 'the folder is not in its repository' }
    const below = path.relative(top, c.from).split(path.sep).join('/')
    const args = ['--whitespace=nowarn', '--no-ignore-whitespace', ...(below ? [`--directory=${below}`] : [])]
    const o = { input: patch, plain: true, only: c.from, never, objects: path.join(c.git, 'objects') }
    const check = await g(['apply', '--check', ...args], o)
    const not = await look()
    if (not) return not
    if (!check.ok) return { ok: false, fits: !CHANGED.test(check.err), files: [], err: check.err }
    const r = await g(['apply', ...args], { ...o, write: true })
    // (git looks at every file before it writes any: one that isn't what it was, and nothing is written.)
    return { ok: r.ok, fits: r.ok || !(CHANGED.test(r.err) && !/unable to/.test(r.err)), files: [], err: r.err }
  })
}

// The run's folder, gone.
export async function dropCopy(c) {
  return c?.dir ? remove(c.dir) : true
}
export const newId = () => `ms-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`
