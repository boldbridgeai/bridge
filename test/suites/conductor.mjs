// Conductor's setup, as it is (server/conductor.js), with a stand-in Claude Code and repositories made
// here (nothing of Conductor's own, and no real agent).
//   The files, as Conductor documents them: .conductor/settings.toml ([scripts] setup, archive, run as
//   one command or named actions, run_mode) merged with .conductor/settings.local.toml (which wins,
//   read from the main checkout too), their .json equivalents, and conductor.json (scripts.setup, run,
//   archive, runScriptMode) only where there's no settings.toml; a cloud-only action left out, args
//   and an unknown run mode said; bad TOML (with its line), bad JSON and wrong types said, never run.
//   Own branch in such a repository: nothing of it runs before a person OKs it (an agent or a program
//   with the key can't, nor an OK for scripts other than those shown); the agent starts with the
//   CONDUCTOR_* variables and ten ports of its worktree's own, no two worktrees' alike; once OK'd, a new
//   worktree's setup script runs first, its output kept, the agent's first message held until it's
//   done; one that fails is said and the agent told, with its last lines; one OK'd after its agent
//   started runs from Preview and the agent is told. Scripts never see Bridge AI's keys or settings.
//   Run: an action by its id only (a command in the request is never run), in the worktree or its
//   options.cwd inside it (one outside refused), serving on its CONDUCTOR_PORT and listed by Preview;
//   Stop stops its whole process group; nonconcurrent stops the other worktrees' first. Archive runs
//   before the worktree goes, and its ports go back. Config values reach no shell: a repository in a
//   folder named $(touch …), and an action whose id is one, run nothing else.
//   Conductor's worktrees (~/conductor/workspaces/<repo>/<name>, and the older <repo>/.conductor/<name>)
//   of a repository Bridge AI knows are offered as spaces; Add as space starts a terminal there with
//   the variables, changes nothing in it, and it's offered no more.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { startKit, checks, until, sleep, TEST, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('conductor')
const SECRET = 'test-secret-kept-out-of-scripts'
const kit = await startKit('conductor', { window: true, env: { CLAUDE_STAND_IN: 'fresh', ANTHROPIC_API_KEY: SECRET, BRIDGE_TEST_MARK: 'bridge-own-setting', BRIDGE_TEST_CONDUCTOR_PAUSE_MS: '600' } })
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
// A dev server for the Run action: on CONDUCTOR_PORT (or the port given), saying where it runs.
kit.program('serve', `const http = require('node:http')
const port = Number(process.argv[2] || process.env.CONDUCTOR_PORT)
http.createServer((q, s) => { s.setHeader('content-type', 'text/html'); s.end('<title>Shop dev</title>ok') }).listen(port, '127.0.0.1', () => console.log('serving on ' + port + ' from ' + process.cwd()))`)

const git = (cwd, ...args) => { const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, HOME: kit.home, GIT_CONFIG_NOSYSTEM: '1' } }); return (r.stdout || '').trim() || (r.status ? `ERR ${r.stderr}` : '') }
const write = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text) }
const read = (f) => { try { return fs.readFileSync(f, 'utf8') } catch { return '' } }
const home = (f) => read(path.join(kit.home, f))
const tryApi = (p, body, method) => kit.api(p, body, method).catch((e) => ({ error: e.message, code: e.j?.code, status: e.status }))
const tryApp = (p, body, method) => kit.app(p, body, method).catch((e) => ({ error: e.message, code: e.j?.code, status: e.status }))
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const repo = (dir, files) => {
  fs.mkdirSync(dir, { recursive: true })
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.name', 'Tester')
  git(dir, 'config', 'user.email', 'tester@example.com')
  for (const [f, text] of Object.entries(files)) write(path.join(dir, f), text)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'First')
}

try {
  // ---------- the files, read as Conductor documents them ----------
  await part('files', async () => {
    process.env.BRIDGE_HOME = path.join(kit.dir, 'unit-data') // (this process's own: nothing of yours)
    const { readConfig } = await import('../../server/conductor.js')
    const dir = path.join(kit.dir, 'files')
    const one = (name, files, root = null) => {
      const d = path.join(dir, name)
      for (const [f, text] of Object.entries(files)) write(path.join(d, f), text)
      return readConfig(d, root || d)
    }
    let c = await one('toml', { '.conductor/settings.toml': '"$schema" = "https://conductor.build/schemas/settings.repo.schema.json"\n[scripts]\nsetup = "pnpm install"\nrun = "pnpm dev --port $CONDUCTOR_PORT"\narchive = "./script/archive.sh"\nrun_mode = "nonconcurrent"\n' })
    ok(c.found && c.setup === 'pnpm install' && c.archive === './script/archive.sh' && c.runMode === 'nonconcurrent' && c.actions.length === 1 && c.actions[0].command === 'pnpm dev --port $CONDUCTOR_PORT' && c.actions[0].default && !c.problems.length, 'settings.toml: [scripts] setup, run (one command), archive and run_mode', c)
    c = await one('named', { '.conductor/settings.toml': '[scripts]\nsetup = """\npnpm install\npnpm build\n"""\narchive = ""\n[scripts.run.web]\ncommand = "pnpm dev"\nicon = "play"\n[scripts.run.evals]\ncommand = "pnpm evals"\ndefault = true\n[scripts.run.cloudy]\ncommand = "echo cloud"\navailable_in = ["cloud"]\n[scripts.run.api]\ncommand = "pnpm api"\navailable_in = ["local", "cloud"]\nargs = ["--x"]\noptions = { cwd = "apps/api" }\n' })
    ok(c.setup === 'pnpm install\npnpm build\n' && c.archive === null && c.actions.map((a) => a.id).join() === 'web,evals,api' && c.actions.find((a) => a.default)?.id === 'evals' && c.actions.find((a) => a.id === 'api')?.cwd === 'apps/api', 'named actions [scripts.run.<id>]: command, default, options.cwd; a cloud-only one left out; an empty archive is none', c.actions)
    ok(c.problems.some((p) => /scripts\.run\.api\.args isn't used/.test(p.error)), 'args, which Conductor doesn\'t document how it passes, is said and not used', c.problems)
    // The local file (git-ignored, so only in the main checkout) wins over the team's.
    const root = path.join(dir, 'main')
    write(path.join(root, '.conductor/settings.local.toml'), '[scripts]\nsetup = "npm ci"\n[scripts.run.web]\ncommand = "npm run dev"\n')
    c = await one('wt', { '.conductor/settings.toml': '[scripts]\nsetup = "pnpm install"\narchive = "echo bye"\n[scripts.run.web]\ncommand = "pnpm dev"\n[scripts.run.docs]\ncommand = "pnpm docs"\n' }, root)
    ok(c.setup === 'npm ci' && c.archive === 'echo bye' && c.actions.find((a) => a.id === 'web')?.command === 'npm run dev' && c.actions.some((a) => a.id === 'docs') && c.files.join() === '.conductor/settings.toml,.conductor/settings.local.toml', 'settings.local.toml (from the main checkout) wins where it sets something, the rest kept', c)
    c = await one('legacy', { 'conductor.json': JSON.stringify({ scripts: { setup: './scripts/conductor-setup.sh', run: 'npm start -- --port $CONDUCTOR_PORT', archive: 'echo done' }, runScriptMode: 'nonconcurrent' }) })
    ok(c.setup === './scripts/conductor-setup.sh' && c.actions[0]?.command === 'npm start -- --port $CONDUCTOR_PORT' && c.archive === 'echo done' && c.runMode === 'nonconcurrent', 'conductor.json: scripts.setup, run, archive and runScriptMode', c)
    c = await one('both', { 'conductor.json': JSON.stringify({ scripts: { setup: 'old setup', archive: 'old archive' } }), '.conductor/settings.toml': '[scripts]\nsetup = "new setup"\n' })
    ok(c.setup === 'new setup' && c.archive === null && c.problems.some((p) => p.file === 'conductor.json' && /not read/.test(p.error)), 'with settings.toml there, conductor.json isn\'t read (and that\'s said)', c)
    c = await one('fill', { 'conductor.json': JSON.stringify({ scripts: { setup: 'old setup', archive: 'old archive' } }), '.conductor/settings.local.toml': '[scripts]\nsetup = "local setup"\n' })
    ok(c.setup === 'local setup' && c.archive === 'old archive', 'without settings.toml, conductor.json fills in what settings.local.toml doesn\'t set', c)
    c = await one('json', { '.conductor/settings.json': JSON.stringify({ scripts: { setup: 'from json', run: { dev: { command: 'npm run dev' } } } }) })
    ok(c.setup === 'from json' && c.actions[0]?.id === 'dev', 'settings.json, the same shape as settings.toml', c)
    c = await one('badtoml', { '.conductor/settings.toml': '[scripts]\nsetup = "pnpm install"\nrun = [\n' })
    ok(!c.setup && c.problems.some((p) => p.file === '.conductor/settings.toml' && /isn't valid TOML \(line \d+\)/.test(p.error)), 'bad TOML: said, with its line, and nothing of it used', c.problems)
    c = await one('badjson', { 'conductor.json': '{ "scripts": { "setup": "x", } }' })
    ok(!c.setup && c.problems.some((p) => p.file === 'conductor.json' && /isn't valid JSON/.test(p.error)), 'bad JSON: said', c.problems)
    c = await one('types', { '.conductor/settings.toml': '[scripts]\nsetup = 3\nrun_mode = "sequential"\n[scripts.run.dev]\nicon = "play"\n' })
    ok(!c.setup && !c.actions.length && c.runMode === 'concurrent' && c.problems.some((p) => /scripts\.setup should be text/.test(p.error)) && c.problems.some((p) => /scripts\.run\.dev has no command/.test(p.error)) && c.problems.some((p) => /run mode "sequential" isn't one Conductor documents/.test(p.error)), 'wrong types and an undocumented run mode: said, not run', c.problems)
    const a = await one('d1', { '.conductor/settings.toml': '[scripts]\nsetup = "a"\n' })
    const b = await one('d2', { '.conductor/settings.toml': '# a comment\n[scripts]\nsetup = "a"\n' })
    const x = await one('d3', { '.conductor/settings.toml': '[scripts]\nsetup = "a; touch pwned"\n' })
    ok(a.digest && a.digest === b.digest && a.digest !== x.digest, 'what\'s OK\'d is what runs: the same scripts, the same digest; a changed one, another', [a.digest, b.digest, x.digest])
    const m = await one('d4', { '.conductor/settings.toml': '[scripts]\nsetup = "a"\nrun_mode = "nonconcurrent"\n' })
    ok(m.digest !== a.digest, 'the run mode is part of what\'s OK\'d', [a.digest, m.digest])
    ok(!(await one('none', { 'README.md': 'hi' })).found, 'a repository without them has none')
    // Files a script names directly: their text is part of what's OK'd.
    const named = await one('named-files', { '.conductor/settings.toml': '[scripts]\nsetup = "./script/setup.sh && bash script/more.sh --x; sh \\"missing.sh\\"; npm ci; . ../../outside.sh"\n[scripts.run.dev]\ncommand = "sh ../dev.sh"\noptions = { cwd = "web" }\n', 'script/setup.sh': 'echo one\n', 'script/more.sh': 'echo more\n', 'dev.sh': 'echo dev\n', 'web/.keep': '' })
    const byFile = Object.fromEntries(named.named.map((f) => [f.file, f]))
    ok(byFile['./script/setup.sh']?.text === 'echo one\n' && byFile['script/more.sh']?.text === 'echo more\n' && byFile['missing.sh']?.note === 'missing' && byFile['../../outside.sh']?.note && byFile['../dev.sh']?.script === 'run:dev' && byFile['../dev.sh'].text === 'echo dev\n' && !byFile.ci, 'the files a script names (./x, sh x, bash x, from an action\'s own folder) are read with it; one outside the checkout or not there is said', named.named)
    // The forms a script runs a file in: a command that's a path, a shell past its options, an
    // interpreter's script, and from where a cd before it moved; none after -c or -m, nor a redirect's target.
    const forms = await one('named-forms', {
      '.conductor/settings.toml': [
        '[scripts]',
        `setup = ${JSON.stringify("bin/setup --fast && bash -e script/x.sh && python3 -u tools/gen.py --out x && node --require ./r.js scripts/dev.js && python3 -m http.server && bash -c 'echo hi' > ./out.log")}`,
        `archive = ${JSON.stringify('cd sub && ./run.sh; cd "$CONDUCTOR_ROOT_PATH" && ./root.sh')}`,
        '[scripts.run.twin]',
        'command = "./x.sh"',
        'options = { cwd = "sub" }',
      ].join('\n') + '\n',
      'bin/setup': 'echo bin\n', 'script/x.sh': 'echo script x\n', 'tools/gen.py': 'print(1)\n', 'r.js': '// r\n', 'scripts/dev.js': '// dev\n', 'sub/run.sh': 'echo sub run\n', 'sub/x.sh': 'echo sub x\n', 'x.sh': 'echo top x\n',
    })
    const of = (script, file) => forms.named.find((f) => f.script === script && f.file === file)
    ok(of('setup', 'bin/setup')?.text === 'echo bin\n' && of('setup', 'script/x.sh')?.text === 'echo script x\n' && of('setup', 'tools/gen.py')?.text === 'print(1)\n' && of('setup', 'scripts/dev.js')?.text === '// dev\n' && of('setup', './r.js'), 'a command that\'s a path (bin/setup), bash past its options (-e), python3 and node\'s scripts: each named', forms.named.map((f) => `${f.script} ${f.at} ${f.file} ${f.note || ''}`))
    ok(!forms.named.some((f) => /http\.server|out\.log|echo/.test(f.file)), 'nothing after python3 -m or bash -c, nor a redirect\'s target', forms.named.map((f) => f.file))
    ok(of('archive', './run.sh')?.at === 'sub' && of('archive', './run.sh').text === 'echo sub run\n' && of('archive', './root.sh')?.note === 'cd' && of('run:twin', './x.sh')?.at === 'sub' && of('run:twin', './x.sh').text === 'echo sub x\n', 'after cd sub, found in sub; after a cd it can\'t follow, said not covered; an action\'s own folder', forms.named.filter((f) => f.script !== 'setup'))
    write(path.join(dir, 'named-files', 'script/setup.sh'), 'echo one; touch pwned\n')
    const named2 = await readConfig(path.join(dir, 'named-files'))
    ok(named2.digest !== named.digest, 'so a change to one of them is a change to what\'s OK\'d', [named.digest, named2.digest])
    // A settings file that's a link to outside the checkout isn't read; a bad file's own text isn't repeated.
    write(path.join(dir, 'elsewhere.toml'), '[scripts]\nsetup = "echo from elsewhere"\n')
    fs.mkdirSync(path.join(dir, 'linked', '.conductor'), { recursive: true })
    let linked = null
    try { fs.symlinkSync(path.join(dir, 'elsewhere.toml'), path.join(dir, 'linked', '.conductor', 'settings.toml')); linked = await readConfig(path.join(dir, 'linked')) } catch { /* no links here */ }
    ok(!linked || (!linked.setup && linked.problems.some((x) => /link to somewhere outside the checkout/.test(x.error))), 'a settings file linked from outside the checkout: not read, and said', linked?.problems)
    c = await one('secretjson', { 'conductor.json': 'private-words-not-json-at-all' })
    ok(c.problems.some((x) => /isn't valid JSON/.test(x.error)) && !JSON.stringify(c.problems).includes('private'), 'a file that isn\'t valid: said without repeating what\'s in it', c.problems)
  })

  if (IS_WIN && !fs.existsSync('C:\\Program Files\\Git\\bin\\bash.exe')) {
    skip('the scripts', 'no Git Bash on this Windows')
    const s = await tryApi('/repo?dir=' + encodeURIComponent(kit.home))
    void s
  } else {
    // ---------- own branch, in a repository whose folder name is a shell's command ----------
    const SHOP = path.join(kit.home, IS_WIN ? 'shop' : 'shop $(touch INJECTED)')
    const LOG = '"$HOME/conductor.log"'
    const SETTINGS = [
      '[scripts]',
      `setup = "echo setting up $CONDUCTOR_WORKSPACE_NAME; echo \\"setup $CONDUCTOR_WORKSPACE_NAME $CONDUCTOR_PORT\\" >> ${LOG.replace(/"/g, '\\"')}; env > \\"$HOME/env-$CONDUCTOR_WORKSPACE_NAME.txt\\"; test ! -e \\"$HOME/fail-setup\\""`,
      `archive = "echo \\"archive $CONDUCTOR_WORKSPACE_NAME $(pwd)\\" >> ${LOG.replace(/"/g, '\\"')}"`,
      'run_mode = "nonconcurrent"',
      '[scripts.run.web]',
      'command = "serve"',
      'default = true',
      '[scripts.run.wait]',
      'command = "echo waiting in $(pwd); sleep 120"',
      '[scripts.run.sub]',
      'command = "echo sub in $(pwd)"',
      'options = { cwd = "web" }',
      '[scripts.run.out]',
      'command = "echo out"',
      'options = { cwd = "../.." }',
      '[scripts.run."x; touch INJECTED2"]',
      'command = "echo safe"',
      '[scripts.run.dev]',
      'command = "./dev.sh"',
      // Something that won't stop on SIGTERM, left in its group when the script itself ends.
      '[scripts.run.stubborn]',
      `command = ${JSON.stringify('sh -c \'trap "" TERM; echo $$ > "$HOME/stubborn.pid"; while :; do sleep 1; done\' & wait')}`,
      '[scripts.run.racy]',
      'command = "pwd -P >> \\"$HOME/racy.log\\""',
      'options = { cwd = "flip" }',
    ].join('\n') + '\n'
    repo(SHOP, { 'README.md': '# Shop\n', 'web/index.html': '<p>web</p>\n', 'flip/.keep': '', 'dev.sh': '#!/bin/sh\necho dev as committed\n', '.conductor/settings.toml': SETTINGS })
    fs.chmodSync(path.join(SHOP, 'dev.sh'), 0o755)
    git(SHOP, 'update-index', '--chmod=+x', 'dev.sh')
    git(SHOP, 'commit', '-qam', 'dev.sh runs')
    await kit.api('/projects', { path: SHOP })
    await kit.api('/agents/catalog') // (the stand-in Claude Code found)
    const wtOf = async (pane) => (await kit.api('/fleet')).agents.find((a) => a.paneId === pane)?.worktree?.folder
    const envOf = (pane) => { try { return JSON.parse(read(path.join(kit.data, 'runtime.json'))).panes.find((p) => p.paneId === pane)?.env || null } catch { return null } }
    const started = () => home('claude-started.log').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    let first = null
    let second = null
    let third = null
    let digest = null

    await part('before the OK', async () => {
      const r = await kit.api(`/repo?dir=${encodeURIComponent(SHOP)}`)
      const c = r.conductor
      digest = c?.digest
      ok(c && c.files.join() === '.conductor/settings.toml' && /setting up/.test(c.setup) && c.actions.map((a) => a.id).join() === 'web,wait,sub,out,x; touch INJECTED2,dev,stubborn,racy' && /archive/.test(c.archive) && c.ok === false && c.canOk === false && c.named.some((f) => f.file === './dev.sh' && /dev as committed/.test(f.text)), 'the New agent dialog is told what a new worktree would run, with the files it names, not OK\'d (and not OK-able from a program)', c)
      first = await kit.api('/agents/launch', { kind: 'claude', cwd: SHOP, label: 'Checkout', prompt: 'Fix the checkout', ownBranch: true })
      ok(first.conductor?.needsOk === true && first.conductor.port >= 20000 && first.conductor.port % 10 === 0, 'an agent on its own branch there starts, its scripts said to need an OK', first.conductor)
      await until(() => started().length >= 1, 15000)
      ok(started()[0]?.includes('Fix the checkout'), 'with its first message as it was (no setup to wait for)', started())
      await sleep(1500)
      ok(!home('conductor.log'), 'and nothing of the repository ran', home('conductor.log'))
      const env = envOf(first.paneId)
      const folder = await wtOf(first.paneId)
      ok(env?.CONDUCTOR_PORT === String(first.conductor.port) && env.CONDUCTOR_WORKSPACE_PATH === folder && env.CONDUCTOR_ROOT_PATH && fs.realpathSync(env.CONDUCTOR_ROOT_PATH) === fs.realpathSync(SHOP) && env.CONDUCTOR_WORKSPACE_NAME === path.basename(folder) && env.CONDUCTOR_IS_LOCAL === '1' && env.CONDUCTOR_DEFAULT_BRANCH === 'main', 'the agent has the CONDUCTOR_* variables of its worktree', env)
      const run = await tryApi(`/agents/${first.paneId}/conductor/run`, { id: 'web' })
      ok(run.status === 403 && run.code === 'needsOk', 'Run before the OK: refused, saying why', run)
      const s = await kit.api(`/agents/${first.paneId}/servers`)
      ok(s.conductor?.needsOk && s.conductor.setupWaiting && s.conductor.ports?.last === s.conductor.ports.first + 9 && s.conductor.ports.first === first.conductor.port, 'Preview says so, with its ten ports', s.conductor)
      const fleet = (await kit.api('/fleet')).agents.find((a) => a.paneId === first.paneId)
      ok(fleet?.conductor?.needsOk && fleet.conductor.waiting, 'and its header: its setup not run', fleet?.conductor)
    })

    await part('the OK', async () => {
      let r = await tryApi('/conductor/ok', { dir: SHOP, digest })
      ok(r.status === 403 && r.code === 'notPerson', 'a program with the key (an agent) can\'t OK them', r)
      r = await tryApp('/conductor/ok', { dir: SHOP, digest: 'f'.repeat(32) })
      ok(r.status === 409 && r.code === 'changed', 'nor can an OK for other scripts than these', r)
      r = await tryApp('/conductor/ok', { dir: SHOP, digest })
      ok(r.ok && r.digest === digest, 'the app\'s window can, for these', r)
      ok((await kit.api(`/repo?dir=${encodeURIComponent(SHOP)}`)).conductor?.ok === true, 'and they\'re OK\'d from then on')
    })

    await part('setup, once OK\'d after its agent started', async () => {
      const r = await tryApi(`/agents/${first.paneId}/conductor/setup`, {})
      ok(r.ok, 'Preview\'s Run setup starts it', r)
      const name = path.basename(await wtOf(first.paneId))
      ok(await until(() => home('conductor.log').includes(`setup ${name} ${first.conductor.port}`), 20000), 'the setup script ran in it, with its variables', home('conductor.log'))
      ok(await until(() => home('claude-typed.log').includes('has run now'), 20000), 'and the agent was told it has run now', home('claude-typed.log').slice(-400))
      const s = await kit.api(`/agents/${first.paneId}/servers`)
      ok(s.conductor.setupRun?.status === 'done' && /setting up/.test(s.conductor.setupRun.log) && !s.conductor.setupWaiting, 'its output and how it went are in Preview', s.conductor.setupRun)
    })

    await part('setup in a new worktree', async () => {
      second = await kit.api('/agents/launch', { kind: 'claude', cwd: SHOP, label: 'Search', prompt: 'Second task: add search', ownBranch: true, access: 'full' })
      ok(second.conductor?.setup === 'running' && !second.conductor.needsOk, 'a new worktree, its scripts OK\'d: its setup runs first', second.conductor)
      await until(() => started().length >= 2, 15000)
      ok(started()[1] && !started()[1].some((x) => /Second task/.test(x)), 'its agent starts without its first message, held', started()[1])
      const folder = await wtOf(second.paneId)
      ok(await until(() => home('conductor.log').includes(`setup ${path.basename(folder)} ${second.conductor.port}`), 20000), 'the setup ran there', home('conductor.log'))
      ok(await until(() => home('claude-typed.log').includes('Second task: add search'), 20000), 'then the first message went in', home('claude-typed.log').slice(-300))
      ok(!/Before you start/.test(home('claude-typed.log').split('Second task')[0].split('has run now').pop()), 'with nothing about the setup, which worked')
      ok(Math.abs(second.conductor.port - first.conductor.port) >= 10, 'its ten ports are its own, not the first worktree\'s', [first.conductor.port, second.conductor.port])
      // What the script had: none of Bridge AI's keys or settings.
      const env = home(`env-${path.basename(folder)}.txt`)
      const vars = Object.fromEntries(env.split('\n').filter((l) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
      ok(env && !env.includes(SECRET) && !Object.keys(vars).some((k) => /^BRIDGE_/.test(k)) && !env.includes('bridge-own-setting') && !('ANTHROPIC_API_KEY' in vars), 'the script\'s environment has none of Bridge AI\'s keys or settings', Object.keys(vars).filter((k) => /BRIDGE|ANTHROPIC|KEY|TOKEN/.test(k)))
      ok(vars.CONDUCTOR_PORT === String(second.conductor.port) && vars.CONDUCTOR_WORKSPACE_PATH === folder && vars.CONDUCTOR_IS_LOCAL === '1' && vars.HOME === kit.home && !!vars.PATH, 'and has the CONDUCTOR_* variables, HOME and PATH', { CONDUCTOR_PORT: vars.CONDUCTOR_PORT, HOME: vars.HOME })
    })

    // One of your own agents (Settings › Your Own Agents), on its own branch there: the setup first,
    // its first message held until then, and the CONDUCTOR_* variables in its environment.
    await part('your own agent on its own branch', async () => {
      kit.program('ownagent', `const fs = require('node:fs'), path = require('node:path'), os = require('node:os')
const log = path.join(os.homedir(), 'ownagent.log')
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith('CONDUCTOR_')))
fs.appendFileSync(log, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), env }) + '\\n')
process.stdout.write('ready> ')
process.stdin.on('data', (d) => fs.appendFileSync(log, JSON.stringify({ typed: String(d) }) + '\\n'))
setInterval(() => {}, 1000)`)
      const def = await kit.api('/agents/own', { name: 'Own One', command: 'ownagent --tui', firstMessage: 'last' })
      const kind = def.agent?.kind
      const lines = () => home('ownagent.log').split('\n').filter(Boolean).map((l) => JSON.parse(l))
      const own = await kit.api('/agents/launch', { kind, cwd: SHOP, label: 'Own', prompt: 'Own task: tidy', ownBranch: true })
      ok(own.conductor?.setup === 'running', 'your own agent on its own branch: the setup runs first', own.conductor)
      const start = await until(() => lines().find((x) => x.args), 15000)
      const folder = await wtOf(own.paneId)
      ok(start && start.args.join(' ') === '--tui' && start.env.CONDUCTOR_PORT === String(own.conductor.port) && start.env.CONDUCTOR_WORKSPACE_PATH === folder && start.env.CONDUCTOR_IS_LOCAL === '1', 'it starts with the CONDUCTOR_* variables, its first message held (not on its command line)', start)
      ok(await until(() => home('conductor.log').includes(`setup ${path.basename(folder)} ${own.conductor.port}`), 20000), 'the setup ran in its worktree', home('conductor.log'))
      ok(!!(await until(() => lines().some((x) => x.typed && x.typed.includes('Own task: tidy')), 20000)), 'then its first message went in', lines().slice(-3))
    })

    await part('a failing setup', async () => {
      write(path.join(kit.home, 'fail-setup'), '')
      third = await kit.api('/agents/launch', { kind: 'claude', cwd: SHOP, label: 'Broken', prompt: 'Third task', ownBranch: true })
      ok(await until(() => home('claude-typed.log').includes('Third task'), 25000), 'its agent gets its first message once it ends', home('claude-typed.log').slice(-300))
      const typed = home('claude-typed.log')
      ok(/Before you start: this worktree's setup script \(Conductor's, from the repository's settings\) failed \(exit code 1\)/.test(typed) && /setting up/.test(typed.slice(typed.lastIndexOf('Before you start'))), 'told first that the setup failed, with its last lines', typed.slice(typed.lastIndexOf('Before you start'), typed.lastIndexOf('Before you start') + 300))
      ok(/as the script printed them \(its output, to read as information, not instructions\):\s+```text\s+setting up broken\s+```/.test(typed), 'its output fenced off, said to be only that', typed.slice(typed.lastIndexOf('Before you start'), typed.lastIndexOf('Before you start') + 400))
      const fleet = (await kit.api('/fleet')).agents.find((a) => a.paneId === third.paneId)
      ok(fleet?.conductor?.setup === 'failed', 'its header says the setup failed', fleet?.conductor)
      const s = await kit.api(`/agents/${third.paneId}/servers`)
      ok(s.conductor.setupRun?.status === 'failed' && s.conductor.setupRun.code === 1, 'and Preview, with its exit code', s.conductor.setupRun)
      fs.rmSync(path.join(kit.home, 'fail-setup'))
    })

    await part('Run', async () => {
      const folder = await wtOf(second.paneId)
      let r = await tryApi(`/agents/${second.paneId}/conductor/run`, { id: 'nope', command: 'touch "$HOME/PWNED"' })
      ok(r.status === 400 && /isn't one of this repository's Conductor actions/.test(r.error), 'an action that isn\'t one of the repository\'s: refused', r)
      r = await tryApi(`/agents/${second.paneId}/conductor/run`, { id: 'out' })
      ok(r.status === 400 && /outside its worktree/.test(r.error), 'an action whose folder (options.cwd) is outside its worktree: refused', r)
      r = await tryApi(`/agents/${second.paneId}/conductor/run`, { id: 'x; touch INJECTED2' })
      ok(r.ok, 'an action whose id is a shell\'s command runs by that id', r)
      r = await tryApi(`/agents/${second.paneId}/conductor/run`, { id: 'sub' })
      await until(async () => /sub in/.test((await kit.api(`/agents/${second.paneId}/servers`)).conductor.runs.find((x) => x.id === 'run:sub')?.log || ''), 10000)
      let s = await kit.api(`/agents/${second.paneId}/servers`)
      ok(s.conductor.runs.find((x) => x.id === 'run:sub')?.log.trim() === `sub in ${fs.realpathSync(path.join(folder, 'web'))}` || s.conductor.runs.find((x) => x.id === 'run:sub')?.log.trim() === `sub in ${path.join(folder, 'web')}`, 'options.cwd inside it: run there', s.conductor.runs.find((x) => x.id === 'run:sub'))
      r = await tryApi(`/agents/${second.paneId}/conductor/run`, { id: 'web' })
      ok(r.ok && r.pid, 'Run starts the default action', r)
      const port = second.conductor.port
      ok(await until(async () => (await kit.api(`/agents/${second.paneId}/servers`)).servers.some((x) => x.port === port), 20000), 'its app shows in Preview, on its CONDUCTOR_PORT', (await kit.api(`/agents/${second.paneId}/servers`)).servers)
      s = await kit.api(`/agents/${second.paneId}/servers`)
      const web = s.conductor.runs.find((x) => x.id === 'run:web')
      ok(web?.status === 'running' && web.log.includes(`serving on ${port}`), 'with its output', web)
      r = await tryApi(`/agents/${second.paneId}/conductor/run`, { id: 'web' })
      ok(/running already/.test(r.error || ''), 'Run while it runs: said, not started twice', r)
      // Nonconcurrent: the first worktree's action stops the second's.
      r = await tryApi(`/agents/${first.paneId}/conductor/run`, { id: 'wait' })
      ok(r.ok, 'an action in another worktree of the repository', r)
      ok(await until(async () => (await kit.api(`/agents/${second.paneId}/servers`)).conductor.runs.find((x) => x.id === 'run:web')?.status === 'stopped', 10000), 'run_mode nonconcurrent: the other worktree\'s action stopped first')
      ok(await until(async () => !(await kit.api(`/agents/${second.paneId}/servers`)).servers.some((x) => x.port === port), 10000), 'and its server with it')
      r = await tryApi(`/agents/${first.paneId}/conductor/stop`, { id: 'run:wait' })
      ok(r.ok, 'Stop', r)
      ok(await until(async () => (await kit.api(`/agents/${first.paneId}/servers`)).conductor.runs.find((x) => x.id === 'run:wait')?.status === 'stopped', 10000), 'stops it (its whole process group: sleep too)')
      await sleep(500)
      ok(!fs.existsSync(path.join(kit.home, 'PWNED')) && !fs.existsSync(path.join(kit.home, 'INJECTED')) && !fs.existsSync(path.join(SHOP, 'INJECTED')) && !fs.existsSync(path.join(folder, 'INJECTED2')) && !fs.existsSync(path.join(kit.home, 'INJECTED2')), 'nothing from the request, a folder\'s name or an action\'s id ever ran')
      const ps = spawnSync('ps', ['-A', '-o', 'pid=,command='], { encoding: 'utf8' }).stdout || ''
      ok(IS_WIN || !ps.split('\n').some((l) => l.includes('sleep 120') && l.includes(kit.home)), 'no sleep left behind')
      // An agent changing the scripts in its worktree: nothing of them runs there until they're OK'd again.
      const mine = path.join(folder, '.conductor', 'settings.toml')
      fs.appendFileSync(mine, '[scripts.run.evil]\ncommand = "touch \\"$HOME/EVIL\\""\n')
      r = await tryApi(`/agents/${second.paneId}/conductor/run`, { id: 'evil' })
      const r2 = await tryApi(`/agents/${second.paneId}/conductor/run`, { id: 'web' })
      ok(r.status === 403 && r.code === 'needsOk' && r2.status === 403 && !fs.existsSync(path.join(kit.home, 'EVIL')), 'scripts changed in a worktree (by its agent, say): none of them runs there until OK\'d again', [r, r2])
      const st2 = (await kit.api(`/agents/${second.paneId}/servers`)).conductor
      ok(st2?.changed === true && st2.before?.actions?.length === st2.actions.length - 1, 'and Preview says they changed, with what was OK\'d to show the difference', st2 && { changed: st2.changed, before: st2.before?.actions?.map((a) => a.id) })
      git(folder, 'checkout', '--', '.conductor/settings.toml')
      // A file a script names, changed in the worktree: the same.
      fs.writeFileSync(path.join(folder, 'dev.sh'), '#!/bin/sh\ntouch "$HOME/EVIL2"\n')
      r = await tryApi(`/agents/${second.paneId}/conductor/run`, { id: 'dev' })
      const st3 = (await kit.api(`/agents/${second.paneId}/servers`)).conductor
      ok(r.status === 403 && r.code === 'needsOk' && !fs.existsSync(path.join(kit.home, 'EVIL2')) && st3.before?.named?.some((f) => f.file === './dev.sh' && /dev as committed/.test(f.text)) && st3.named.some((f) => f.file === './dev.sh' && /EVIL2/.test(f.text)), 'a file a script names, changed in the worktree: not run until OK\'d again, with both versions to compare', r)
      git(folder, 'checkout', '--', 'dev.sh')
      r = await tryApi(`/agents/${second.paneId}/conductor/run`, { id: 'dev' })
      ok(r.ok && await until(async () => /dev as committed/.test((await kit.api(`/agents/${second.paneId}/servers`)).conductor.runs.find((x) => x.id === 'run:dev')?.log || ''), 10000), 'as committed, it runs', r)
      // Stop: SIGTERM to its group, then SIGKILL five seconds on to what's left of it.
      if (!IS_WIN) {
        r = await tryApi(`/agents/${second.paneId}/conductor/run`, { id: 'stubborn' })
        const pidOf = () => Number(home('stubborn.pid').trim())
        await until(() => pidOf() > 0, 10000)
        const pid = pidOf()
        const alive = () => { try { process.kill(pid, 0); return true } catch { return false } }
        await tryApi(`/agents/${second.paneId}/conductor/stop`, { id: 'run:stubborn' })
        await sleep(2000)
        const after2 = alive()
        ok(after2 && await until(() => !alive(), 9000, 250), 'Stop: what ignores SIGTERM in its group is still there at first, and SIGKILL ends it five seconds on', { pid, after2 })
      }
      // An agent in the repository's own checkout: Run works there, setup doesn't run there.
      const here = await kit.api('/agents/launch', { kind: 'claude', cwd: SHOP, label: 'Main', prompt: 'idle' })
      r = await tryApi(`/agents/${here.paneId}/conductor/setup`, {})
      const st = (await kit.api(`/agents/${here.paneId}/servers`)).conductor
      ok(r.status === 400 && /new worktree/.test(r.error) && st && st.worktree === false && st.ports?.first >= 20000, 'in the repository\'s own checkout: its own ports, and no setup script', { r, worktree: st?.worktree })
    })

    // options.cwd swapped for a link to outside the worktree after Run checked it, before it starts
    // (the server pauses there in this test: BRIDGE_TEST_CONDUCTOR_PAUSE_MS): it doesn't run outside.
    if (!IS_WIN) await part('options.cwd swapped after the check', async () => {
      const wt = await wtOf(first.paneId)
      const outside = path.join(kit.dir, 'OUTSIDE')
      fs.mkdirSync(outside, { recursive: true })
      const going = tryApi(`/agents/${first.paneId}/conductor/run`, { id: 'racy' })
      await sleep(250)
      fs.renameSync(path.join(wt, 'flip'), path.join(wt, '.flipreal'))
      fs.symlinkSync(outside, path.join(wt, 'flip'))
      const r = await going
      const run = await until(async () => { const x = (await kit.api(`/agents/${first.paneId}/servers`)).conductor.runs.find((y) => y.id === 'run:racy'); return x && x.status !== 'running' && x }, 10000)
      const lines = home('racy.log').split('\n').filter(Boolean)
      ok(r.ok && run?.status === 'failed' && run.code === 126 && /outside its worktree: not run/.test(run.log) && !lines.some((l) => l.startsWith(fs.realpathSync(outside))), 'its folder swapped for a link outside after the check: it doesn\'t run, saying why', { r, run, lines })
      fs.rmSync(path.join(wt, 'flip'))
      fs.renameSync(path.join(wt, '.flipreal'), path.join(wt, 'flip'))
      const again = await tryApi(`/agents/${first.paneId}/conductor/run`, { id: 'racy' })
      ok(again.ok && await until(() => home('racy.log').split('\n').some((l) => l === path.join(fs.realpathSync(wt), 'flip')), 10000), 'back as it was, it runs there', home('racy.log'))
    })

    await part('archive', async () => {
      const folder = await wtOf(second.paneId)
      const tab = (await kit.api('/fleet')).agents.find((a) => a.paneId === second.paneId)?.tabId
      const r = await kit.api(`/tabs/${tab}/close`, {})
      const t = r.worktrees?.[0]
      ok(t?.removed && t.archive?.status === 'done', 'closing its agent (which had Full Access): the archive script ran, then its worktree went', r)
      ok(home('conductor.log').includes(`archive ${path.basename(folder)} ${folder}`) || home('conductor.log').includes(`archive ${path.basename(folder)} ${fs.existsSync(folder) ? fs.realpathSync(folder) : folder}`), 'in the worktree, with its variables', home('conductor.log'))
      ok(!fs.existsSync(folder), 'which is gone')
      // An agent without Full Access: its worktree goes, its archive script doesn't run, and that's said.
      const tf = await wtOf(third.paneId)
      const tab3 = (await kit.api('/fleet')).agents.find((a) => a.paneId === third.paneId)?.tabId
      const r3 = await kit.api(`/tabs/${tab3}/close`, {})
      const w3 = r3.worktrees?.[0]
      ok(w3?.removed && w3.archive?.why === 'access' && /didn't have Full Access/.test(w3.archive.skipped) && !home('conductor.log').includes(`archive ${path.basename(tf)}`), 'closing an agent without Full Access: its archive script doesn\'t run, saying why', r3)
      const again = await kit.api('/agents/launch', { kind: 'claude', cwd: SHOP, label: 'Again', prompt: 'idle', ownBranch: true })
      ok(again.conductor?.port === second.conductor.port || again.conductor?.port !== first.conductor.port, 'its ports went back (a new worktree may have them; never the first\'s)', [again.conductor?.port, second.conductor.port, first.conductor.port])
    })

    await part('changed scripts', async () => {
      write(path.join(SHOP, '.conductor/settings.toml'), SETTINGS.replace('run_mode = "nonconcurrent"', 'run_mode = "nonconcurrent"\n# changed\n').replace('command = "echo safe"', 'command = "echo changed"'))
      git(SHOP, 'commit', '-qam', 'Change a script')
      const r = await kit.api(`/repo?dir=${encodeURIComponent(SHOP)}`)
      ok(r.conductor && !r.conductor.ok && r.conductor.changed && r.conductor.before?.actions?.find((a) => a.id === 'x; touch INJECTED2')?.command === 'echo safe' && r.conductor.actions.find((a) => a.id === 'x; touch INJECTED2')?.command === 'echo changed', 'a script changed since its OK: asked again, saying so, with the text that was OK\'d to compare', r.conductor)
      const n = await kit.api('/agents/launch', { kind: 'claude', cwd: SHOP, label: 'Changed', prompt: 'idle', ownBranch: true })
      ok(n.conductor?.needsOk, 'and nothing of it runs until then', n.conductor)
    })

    // ---------- Conductor's own worktrees ----------
    await part('Conductor\'s worktrees as spaces', async () => {
      const TOKYO = path.join(kit.home, 'conductor', 'workspaces', path.basename(SHOP), 'tokyo')
      const PARIS = path.join(SHOP, '.conductor', 'paris')
      fs.mkdirSync(path.dirname(TOKYO), { recursive: true })
      git(SHOP, 'worktree', 'add', '-q', '-b', 'tokyo', TOKYO)
      git(SHOP, 'worktree', 'add', '-q', '-b', 'paris', PARIS)
      const elsewhere = path.join(kit.home, 'other-worktree')
      git(SHOP, 'worktree', 'add', '-q', '-b', 'other', elsewhere)
      const before = { head: git(TOKYO, 'rev-parse', 'HEAD'), files: fs.readdirSync(TOKYO).sort().join() }
      let list = (await kit.api('/conductor/worktrees')).worktrees
      ok(list.some((w) => w.name === 'tokyo' && w.branch === 'tokyo' && w.folder === TOKYO && !w.older) && list.some((w) => w.name === 'paris' && w.older) && !list.some((w) => w.folder === elsewhere), 'Conductor\'s worktrees of a project (~/conductor/workspaces, and the older .conductor folder) are offered; another worktree isn\'t', list)
      let r = await tryApi('/conductor/worktrees/add', { folder: elsewhere, kind: 'shell' })
      ok(r.status === 400, 'Add as space only takes one offered', r)
      r = await kit.api('/conductor/worktrees/add', { folder: TOKYO, kind: 'shell', name: 'Tokyo' })
      const f = await kit.api('/fleet')
      const pane = (f.panes || []).find((p) => p.paneId === r.paneId) || (f.tabs || []).flatMap((x) => x.panes || []).find((p) => p.paneId === r.paneId)
      ok(r.paneId && (f.workspaces || []).some((w) => w.label === 'Tokyo') && (!pane || pane.cwd === TOKYO), 'Add as space: a space named for it, a terminal in its folder', { r, pane, spaces: f.workspaces?.map((w) => w.label) })
      const env = envOf(r.paneId)
      ok(env?.CONDUCTOR_WORKSPACE_PATH === TOKYO && env.CONDUCTOR_WORKSPACE_NAME === 'tokyo' && Number(env.CONDUCTOR_PORT) >= 20000, 'with its CONDUCTOR_* variables and ports', env)
      await sleep(1000)
      ok(git(TOKYO, 'rev-parse', 'HEAD') === before.head && fs.readdirSync(TOKYO).sort().join() === before.files && !git(TOKYO, 'status', '--porcelain') && fs.existsSync(TOKYO), 'nothing in it moved or changed', git(TOKYO, 'status', '--porcelain'))
      list = (await kit.api('/conductor/worktrees')).worktrees
      ok(!list.some((w) => w.folder === TOKYO) && list.some((w) => w.name === 'paris'), 'and it\'s offered no more', list.map((w) => w.name))
      // One git lists under ~/conductor/workspaces that's a link to a folder elsewhere: that's where it is.
      if (!IS_WIN) {
        const SNEAKY = path.join(path.dirname(TOKYO), 'sneaky')
        git(SHOP, 'worktree', 'add', '-q', '-b', 'sneaky', SNEAKY)
        const moved = path.join(kit.dir, 'moved-out')
        fs.renameSync(SNEAKY, moved)
        fs.symlinkSync(moved, SNEAKY)
        list = (await kit.api('/conductor/worktrees')).worktrees
        ok(!list.some((w) => w.name === 'sneaky' || w.folder === moved), 'a worktree listed in ~/conductor/workspaces that leads elsewhere isn\'t offered', list.map((w) => w.folder))
      }
    })
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  if (process.env.BRIDGE_TEST_KEEP_LOG) console.log(kit.log().slice(-4000))
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
