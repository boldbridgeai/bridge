// How many tests run, and when (test/run.mjs --list, test.yml, release.yml, nightly.yml). The runner
// says which tests it would run as JSON without running any. CI works that out first: a pull
// request's or a push's tests are only those for the files it changes (none for a change no test
// covers, and then no machine is set up for them), a nightly's those for what changed since the last
// nightly, and a release's tag, the run each night and a run by hand every test. The iPhone and
// Android builds go with every test, or a change to mobile/. Which tests a change picks
// (lib/scope.mjs pick): a change made up here for each rule.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { checks, ROOT } from '../lib/harness.mjs'
import { runnerChange, pick as pickFor, cssRules, statements, styleChange, indexChange } from '../lib/scope.mjs'

const { ok, done } = checks('test-scope')
const list = (...a) => JSON.parse(execFileSync(process.execPath, [path.join(ROOT, 'test', 'run.mjs'), '--list', ...a], { cwd: ROOT, encoding: 'utf8' }))

// ---------- the runner ----------
const two = list('model-names', 'nightly')
ok(JSON.stringify(two.names) === JSON.stringify(['nightly', 'model-names']) && two.browser === true, '--list with names: just those, and whether one runs in a browser', two)
ok(list('model-names').browser === false, 'none in a browser: browser false')
const all = list('--all')
const suites = fs.readdirSync(path.join(ROOT, 'test', 'suites')).filter((f) => f.endsWith('.mjs')).length
ok(all.names.length === suites && all.browser, '--list --all: every suite there is', [all.names.length, suites])

// A change to the runner: the suites whose entry changed (lib/scope.mjs), every test when more did.
const runner = fs.readFileSync(path.join(ROOT, 'test', 'run.mjs'), 'utf8')
const entry = runner.split('\n').find((l) => l.startsWith("  { name: 'mail', "))
const nowWith = (from, to) => { ok(runner.includes(from), `(the runner has ${from.slice(0, 60)})`); return runner.replace(from, to) }
ok(!!entry && JSON.stringify(runnerChange(runner, runner)) === '[]', 'the runner as it was: no test for it', runnerChange(runner, runner))
ok(JSON.stringify(runnerChange(runner, nowWith(entry, entry.replace('covers: [', 'covers: [/^server\\/x\\.js$/, ')))) === '["mail"]', 'one suite\'s entry changed (what it covers): that suite only')
ok(JSON.stringify(runnerChange(runner, nowWith(entry, `${entry}\n  { name: 'brand-new', build: null, covers: [/^x$/] },`))) === '["brand-new"]', 'a suite added: that one')
ok(JSON.stringify(runnerChange(runner, nowWith(entry, ''))) === '[]' && JSON.stringify(runnerChange(runner, nowWith(entry, `  // A note about it.\n${entry}`))) === '[]', 'a suite taken off, or a comment in the list: none')
ok(runnerChange(runner, nowWith('const lanes = Math.max(1, Number(opt(\'--lanes\', 3)))', 'const lanes = Math.max(1, Number(opt(\'--lanes\', 4)))')) === null, 'the rest of the runner changed (how they run): every test')
ok(runnerChange(runner, nowWith(entry, entry.replace(" covers:", "\n    covers:"))) === null && runnerChange(null, runner) === null, 'an entry over two lines, or no runner before: every test, rather than miss one')

// CI's WebKit machines: the suites in a browser, in shares about as long, each suite in one.
const browsers = list('--all', '--browser-only')
const shares = [list('--all', '--browser-only', '--shard', '1/2'), list('--all', '--browser-only', '--shard', '2/2')]
const inBoth = shares[0].names.filter((n) => shares[1].names.includes(n))
const minutes = (names) => names.reduce((t, n) => t + (Number(runner.split('\n').find((l) => l.startsWith(`  { name: '${n}', `))?.match(/minutes: (\d+)/)?.[1]) || 2), 0)
ok(browsers.names.length > 50 && browsers.names.length < all.names.length && browsers.browser, '--browser-only: only the suites in a browser', browsers.names.length)
ok(!inBoth.length && shares[0].names.length + shares[1].names.length === browsers.names.length && [...shares[0].names, ...shares[1].names].every((n) => browsers.names.includes(n)), '--shard 1/2 and 2/2: every one of them, each in one share', { inBoth, sizes: shares.map((s) => s.names.length) })
ok(Math.abs(minutes(shares[0].names) - minutes(shares[1].names)) <= 12, 'and the two about as long (by each suite\'s time limit)', shares.map((s) => minutes(s.names)))
ok(JSON.stringify(list('--all', '--browser-only', '--shard', '1/2')) === JSON.stringify(shares[0]), 'the same share every time')
ok(JSON.stringify(list('model-names', '--shard', '2/2').names) === '[]' && JSON.stringify(list('model-names', '--shard', '1/2').names) === '["model-names"]', 'one suite in two shares: the first has it, the second none')

// ---------- what a change picks ----------
// The runner's list and core files as run.mjs has them, and a change made up for each rule: files,
// or one line of server/index.js, the harness or styles.css (as git's diff of it says, the file as
// it is on both sides).
const literal = (name) => { const at = runner.indexOf(`const ${name} = [`); return new Function(`return ${runner.slice(at + `const ${name} = `.length, runner.indexOf(name === 'SUITES' ? '\n]\n' : '\n', at) + (name === 'SUITES' ? 2 : 0))}`)() }
const SUITES = literal('SUITES')
const core = literal('EVERYTHING')
const app = literal('THE_APP')
const picked = (changed, texts = {}, suites = SUITES) => pickFor({ suites, changed, core, app, runner: [], root: ROOT, texts }).map((s) => s.name)
const lineAt = (f, start) => {
  const text = fs.readFileSync(path.join(ROOT, f), 'utf8')
  const n = text.replace(/\r\n/g, '\n').split('\n').findIndex((l) => l.startsWith(start)) + 1
  ok(n > 0, `(${f} has ${start.slice(0, 50)})`)
  return { [f]: { before: text, after: text, diff: `@@ -${n} +${n} @@` } }
}
const names = SUITES.map((s) => s.name)
const studios = names.filter((n) => /^studio/.test(n))
const botsOnes = names.filter((n) => /^bots-/.test(n))
const opensApp = SUITES.filter((s) => s.build || s.browser).map((s) => s.name)
const has = (got, want) => want.every((n) => got.includes(n))
const none = (got, of) => !of.some((n) => got.includes(n))
ok(!!statements(fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8')) && !!statements(fs.readFileSync(path.join(ROOT, 'test', 'lib', 'harness.mjs'), 'utf8')) && !!cssRules(fs.readFileSync(path.join(ROOT, 'src', 'styles.css'), 'utf8')), 'server/index.js, the harness and styles.css read as statements and rules (or every change to them would run every test)')

// Studio: its tests, not the bots'; a Studio route in server/index.js the same, not the 92 that
// list server/index.js.
const studio = picked(['src/components/studio/Studio.jsx', 'server/studio.js'])
ok(has(studio, ['studio', 'studio-docs', 'studio-pdf', 'studio-big', 'studio-gone', 'files-ui', 'dead-clicks']) && none(studio, botsOnes) && studio.length < 55, 'a change to Studio alone: the Studio tests and the ones opening it, none of the bots\'', studio)
const route = picked(['server/index.js'], lineAt('server/index.js', "app.get('/api/studio/recent'"))
ok(has(route, ['studio', 'studio-docs']) && none(route, botsOnes) && route.length < 55, 'a Studio route in server/index.js: the Studio tests, none of the bots\'', route)
const botRoute = picked(['server/index.js'], lineAt('server/index.js', "app.get('/api/bots/:id/activity'"))
// (Counted without the bots' own: each bots suite added is one more a bots route rightly runs.)
ok(has(botRoute, ['bots-activity']) && none(botRoute, studios) && botRoute.filter((n) => !botsOnes.includes(n)).length < 55, 'a bots route: the bots\' tests, none of Studio\'s, and under 55 others', botRoute)
// The same on a server/index.js made up here (each line a statement): an import, its file; a route,
// what it calls and who asks for it; a function, what uses it; a value a file makes, that file; what
// runs a function at start, what that calls; a package's import or middleware for every request,
// every test.
const server2 = "import express from 'express'\nimport * as studio from './studio.js'\nimport { makeDesk } from './frontdesk.js'\nimport * as bots from './bots.js'\nconst app = express()\napp.use(express.json())\nconst desk = makeDesk({ ask: () => 1 })\nfunction rootOf(id) { return id }\napp.get('/api/studio/open', (req, res) => res.json(studio.open(rootOf(req.query.id))))\napp.get('/api/bots/:id', (req, res) => res.json(desk.view(req.params.id)))\nfunction tick() { bots.tick() }\nsetInterval(tick, 1000)\n"
const asked = (route) => ({ files: new Set(route === '/api/studio/open' ? ['src/components/studio/Studio.jsx'] : []), suites: new Set(route === '/api/bots/:id' ? ['bots-ui'] : []) })
const stmt = (line) => { const r = indexChange({ before: server2, after: server2, diff: `@@ -${line} +${line} @@`, users: asked }); return r.every ? 'every' : [...r.files, ...r.suites].sort().join() }
ok(stmt(2) === 'server/studio.js' && stmt(9) === 'server/studio.js,src/components/studio/Studio.jsx' && stmt(8) === 'server/studio.js,src/components/studio/Studio.jsx' && stmt(7) === 'server/frontdesk.js' && stmt(10) === 'bots-ui,server/bots.js,server/frontdesk.js' && stmt(11) === 'server/bots.js' && stmt(12) === 'server/bots.js' && stmt(1) === 'every' && stmt(6) === 'every' && stmt(5) === 'every', 'server/index.js\'s statements: an import, its file; a route, what it calls (a name in its address too: bots) and who asks for it; a function, what uses it; a value a file makes, that file; setInterval(tick), what tick calls; a package\'s import, middleware for every request and the app itself: every test', [1, 2, 5, 6, 7, 8, 9, 10, 11, 12].map(stmt))
// What every request goes through, and a server/index.js that can't be compared: every test.
ok(picked(['server/index.js'], lineAt('server/index.js', 'app.use(guard.http)')).length === names.length, 'server/index.js\'s middleware for every request: every test')
ok(picked(['server/index.js']).length === names.length, 'server/index.js with nothing to compare it with: every test')
// A view the sentinels don't open: only the tests for it.
const sheet = picked(['src/components/studio/editors/SheetEditor.jsx'])
ok(has(sheet, ['studio-sheets', 'studio-comments']) && none(sheet, ['dead-clicks', 'app-ui', 'i18n-ui', 'perf']), 'Studio\'s sheet editor (a part no test of the whole app opens): its tests, not those', sheet)
// What every page draws (the sidebar): the tests of the whole app too.
const rail = picked(['src/components/Rail.jsx'])
ok(has(rail, ['app-ui', 'dead-clicks', 'i18n-ui', 'perf', 'rail-ui']), 'the sidebar (on every page): the tests of the whole app, and its own', rail)

// The core files: every test; the app's, every test that opens the app, not the server's alone.
ok(picked(['package-lock.json']).length === names.length && picked(['test/lib/scope.mjs']).length === names.length, 'a package or lib/scope.mjs: every test')
const appCore = picked(['src/App.jsx'])
ok(has(appCore, opensApp) && !appCore.includes('bots-sessions') && !appCore.includes('server'), 'src/App.jsx: every test that opens the app, not the server\'s own', { picked: appCore.length, opensApp: opensApp.length })
ok(picked(['src/api.js']).length === appCore.length, 'and src/api.js the same')

// A language pack: the tests that show other languages (and the few that read every file in src/:
// class-names, smart-enter, usage-counts; tools-local and ask, which find their words in every
// pack; and home-phone, meeting-smart and meetings-export-zip, which fit a 320 px phone in every
// pack), not the whole app's.
const pack = picked(['src/i18n/de.json'])
ok(has(pack, ['i18n-ui', 'float-card-window', 'update-channel', 'calendar', 'home-phone', 'meeting-smart', 'meetings-export-zip']) && none(pack, ['app-ui', 'dead-clicks', 'dead-clicks-settings', 'perf']) && pack.length <= 15, 'a language pack alone: i18n-ui and the few in other languages', pack)

// styles.css by its rules: one for a part, the tests of what shows it; :root's colours, every test
// that opens the app.
const css = picked(['src/styles.css'], lineAt('src/styles.css', '.update-pop {'))
ok(has(css, ['update-channel', 'updates']) && none(css, studios) && css.length < opensApp.length / 2, 'styles.css, the update card\'s rule: the tests of what shows it', css)
ok(has(picked(['src/styles.css'], lineAt('src/styles.css', ':root {')), opensApp), 'styles.css, :root\'s colours: every test that opens the app')
// The same on a sheet made up here: a rule, the files that show a class it needs; an @media's
// condition, each rule in it; what needs no class, or a class no file shows, null (every test that
// opens the app).
const sheet2 = '/* a */\n.a .x { color: red }\n@media (width < 600px) {\n  .b { color: red }\n  .c:not(.z) { color: red }\n}\nbody { margin: 0 }\n.k-idea { color: red }\n.gone { color: red }\n'
const shows = [['A.jsx', '<p className="a">'], ['B.jsx', 'el.classList.add(\'b\')'], ['C.jsx', '"c"'], ['K.jsx', 'className={`k-${kind}`}'], ['Z.jsx', '"z"']]
const styled = (line) => { const r = styleChange({ before: sheet2, after: sheet2, diff: `@@ -${line} +${line} @@` }, shows); return r && [...r].sort().join() }
ok(styled(2) === 'A.jsx' && styled(1) === 'A.jsx' && styled(4) === 'B.jsx' && styled(3) === 'B.jsx,C.jsx' && styled(5) === 'C.jsx' && styled(8) === 'K.jsx' && styled(7) === null && styled(9) === null, 'a rule: what shows a class it needs (its comment with it, `k-${kind}` for .k-idea, not :not(.z)\'s); an @media\'s condition: each rule in it; body, or a class nothing shows: every test that opens the app', [1, 2, 3, 4, 5, 7, 8, 9].map(styled))

// Under test/: the suites that name a file, or call the harness's function it's in.
const slack = picked(['test/stand-ins/slack.mjs'])
ok(has(slack, ['slack-bot', 'bots-activity', 'bots-approvals']) && none(slack, studios), 'the Slack stand-in: the tests that use it', slack)
ok(picked(['test/stand-ins/clock.mjs']).length === names.length, 'a stand-in the harness loads: every test')
ok(has(picked(['test/suites/dead-clicks.mjs']), ['dead-clicks', 'dead-clicks-settings']), 'a test file another runs (dead-clicks-settings runs dead-clicks.mjs): both')
const harnessText = fs.readFileSync(path.join(ROOT, 'test', 'lib', 'harness.mjs'), 'utf8')
const slackAt = harnessText.replace(/\r\n/g, '\n').split('\n').findIndex((l) => l.startsWith('export async function startSlack')) + 2
const inSlack = picked(['test/lib/harness.mjs'], { 'test/lib/harness.mjs': { before: harnessText, after: harnessText, diff: `@@ -${slackAt} +${slackAt} @@` } })
ok(has(inSlack, ['slack-bot', 'bots-activity']) && none(inSlack, studios), 'the harness\'s startSlack: the tests that start Slack', inSlack)
ok(picked(['test/lib/harness.mjs'], lineAt('test/lib/harness.mjs', 'globalThis.fetch = ')).length === names.length, 'what the harness does as it loads: every test')

// shared/: as the files that import it too; a `uses` file that's gone: its folder.
ok(has(picked(['shared/signmarks.js']), ['studio-pdf', 'server']), 'a file in shared/: the tests of what imports it')
const gone = [{ name: 'x-gone', build: null, covers: [], uses: ['src/components/nowhere/Gone.jsx'] }]
ok(JSON.stringify(picked(['src/components/nowhere/Other.jsx'], {}, gone)) === '["x-gone"]', 'a file in uses that isn\'t there: its folder, so a move never leaves its test out')

// ---------- the workflows ----------
// With \n between lines on Windows too, where git checks them out with \r\n.
const yml = (f) => fs.readFileSync(path.join(ROOT, '.github', 'workflows', f), 'utf8').replace(/\r\n/g, '\n')
const test = yml('test.yml')
const scope = test.split('\n  scope:\n')[1]?.split('\n  test:\n')[0] || ''
ok(/node test\/run\.mjs --list \$args/.test(scope) && /echo "count=\$count"/.test(scope), 'test.yml works out which tests first (--list), and how many')
ok(/elif \[ "\$EVENT" = pull_request \]; then base="\$PR_BASE"/.test(scope) && /elif \[ "\$EVENT" = push \]; then base="\$BEFORE"/.test(scope), 'a pull request: since its base; a push to main: since the commit before')
ok(/if \[ -n "\$ASKED" \]; then base="\$ASKED"/.test(scope) && /refs\/tags\/\*\ \]\]; then base=$/m.test(scope) && /args=--all; mobile=true/.test(scope), 'asked for a base (a nightly): since that; a tag: every test')
// A nightly's or a beta's: those, and a week of use whatever changed (by name, run as the rest are).
{
  const line = scope.split('\n').find((l) => /if \[ -n "\$ASKED" \]; then args=/.test(l)) || ''
  const js = /node -p "(.*)"\)"; fi$/.exec(line)?.[1] || ''
  const names = js ? execFileSync(process.execPath, ['-p', js], { input: JSON.stringify({ names: ['server', 'week-of-use', 'speech'] }), encoding: 'utf8' }).trim() : ''
  const only = js ? execFileSync(process.execPath, ['-p', js], { input: JSON.stringify({ names: [] }), encoding: 'utf8' }).trim() : ''
  ok(/args="\$\(node test\/run\.mjs --list \$args \| node -p /.test(line) && names === 'server week-of-use speech' && only === 'week-of-use' && JSON.stringify(list('week-of-use').names) === '["week-of-use"]', 'a nightly\'s or a beta\'s tests (a base asked for): what changed, and a week of use whatever did (once)', { line, names, only })
}
ok(/isn't a commit here, so every test runs/.test(scope), 'a base that isn\'t a commit here: every test, never none')
ok(/schedule:\s*\n\s*- cron: '30 8 \* \* 0'/.test(test), 'each week (Sunday, 8:30 UTC): every test on main, on every platform')
ok(/test:\n\s*name: Tests \(\$\{\{ matrix\.name \}\}\)\n\s*needs: scope\n\s*if: needs\.scope\.outputs\.count != '0'/.test(test) && /exec node test\/run\.mjs \$ARGS --lanes 2/.test(test), 'the test machines only when a test applies, running just those')
ok(/- name: Tests\n\s*if: steps\.share\.outputs\.count != '0'\n\s*shell: bash\n\s*env:\n\s*ARGS: \$\{\{ needs\.scope\.outputs\.args \}\} \$\{\{ matrix\.share \}\}\n(?:\s*#[^\n]*\n)*\s*run: exec node test\/run\.mjs \$ARGS /.test(test), 'the tests in bash on Windows too, where PowerShell reads $ARGS as its own empty list (and ran none, 16 Nov)')
const job = test.split('\n  test:\n')[1]?.split('\n  ios:\n')[0] || ''
// The machines, as the scope picks them (its script run here on made-up counts of tests): those in no
// browser on macOS; those in a browser in WebKit on macOS, a share for each 40 or so up to four, and
// in Chromium on Linux, a share for each 25 or so up to four; Windows, and Linux's in no browser, only
// for every test, and optional there.
const pick = scope.match(/node -e '\n([\s\S]*?)\n {10}'/)?.[1] || ''
const machinesFor = (browser, none, all = false, own = {}) => {
  const dir = fs.mkdtempSync(path.join(ROOT, 'test', '.out', 'scope-'))
  try {
    fs.writeFileSync(path.join(dir, 'scope-browser.json'), JSON.stringify({ names: Array(browser).fill('x') }))
    fs.writeFileSync(path.join(dir, 'scope-none.json'), JSON.stringify({ names: Array(none).fill('x') }))
    const out = path.join(dir, 'out')
    execFileSync(process.execPath, ['-e', pick], { cwd: dir, env: { ...process.env, GITHUB_OUTPUT: out, ALL: all ? '1' : '', OPTIONAL: all === 'release' ? 'false' : '', MAC_RUNNER: '', MAC_ON: '', MAC_FREE: '', MAC_AHEAD: '', MAC_GITHUB: '', MAC_SHORT: '', OWN: 'true', ...own } })
    return JSON.parse(fs.readFileSync(out, 'utf8').replace(/^machines=/, '')).include.map((m) => [m.os, m.browser, m.share, m.optional && 'optional'].filter(Boolean).join(' '))
  } catch (e) { return [`failed: ${e.message}`] } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}
const every = machinesFor(107, 46, true), forRelease = machinesFor(107, 46, 'release'), big = machinesFor(107, 46), small = machinesFor(10, 3), quiet = machinesFor(0, 5)
const lx = (n) => Array.from({ length: n }, (_, i) => `ubuntu-22.04 chromium --browser-only --shard ${i + 1}/${n}`)
const wk = (n) => Array.from({ length: n }, (_, i) => `macos-15 webkit --browser-only --shard ${i + 1}/${n}`)
const mac = ['macos-15 chromium --no-browser', ...wk(3)]
ok(JSON.stringify(big) === JSON.stringify([...mac, ...lx(4)]) && JSON.stringify(forRelease) === JSON.stringify(big) && JSON.stringify(every) === JSON.stringify([...mac, ...lx(4), 'windows-latest chromium optional', 'ubuntu-22.04 chromium --no-browser optional']) && JSON.stringify(small) === JSON.stringify(['macos-15 chromium --no-browser', 'macos-15 webkit --browser-only', 'ubuntu-22.04 chromium --browser-only']) && JSON.stringify(quiet) === JSON.stringify(['macos-15 chromium --no-browser']), 'the tests in no browser on macOS, the ones in a browser in WebKit on macOS and in Chromium on Linux, in shares when there are many; Windows and the rest of Linux only for every test, and optional, and not for a release', { every, forRelease, big, small, quiet })
ok(/matrix: \$\{\{ fromJSON\(needs\.scope\.outputs\.machines\) \}\}/.test(job) && /continue-on-error: \$\{\{ matrix\.optional \}\}/.test(job) && /--list \$args --browser-only > scope-browser\.json/.test(scope) && /--list \$args --no-browser > scope-none\.json/.test(scope), 'the test job takes the machines the scope picked, an optional one failing without failing the run')
ok(!/^  push:/m.test(test.split('\njobs:\n')[0]), 'a merge to main runs no tests of its own (its pull request\'s did, and the nightly covers what changed since)')
const steps = job.split('\n    steps:\n')[1] || ''
const share = steps.split('\n      - id: share\n')[1]?.split('\n\n')[0] || ''
ok(/ARGS: \$\{\{ needs\.scope\.outputs\.args \}\} \$\{\{ matrix\.share \}\}/.test(share) && /node test\/run\.mjs --list \$ARGS > share\.json/.test(share) && /echo "count=/.test(share), 'each machine works out its own tests first', share)
const after = steps.split('\n      - id: share\n')[1]?.split('\n\n').slice(1).filter((x) => /^\s*(- uses: actions\/setup-node|- name: )/m.test(x) && !/upload-artifact/.test(x)) || []
ok(after.length >= 6 && after.every((x) => /\n\s*if: steps\.share\.outputs\.count != '0'/.test(x)), 'and one with none (a WebKit share, for a change to no test in a browser) sets nothing up', after.map((x) => x.match(/name: (.+)|uses: (\S+)/)?.[0]))
ok(/ios:\n\s*name: iPhone app\n\s*needs: scope\n\s*if: needs\.scope\.outputs\.mobile == 'true'/.test(test) && /android:\n\s*needs: scope\n\s*if: github\.ref_type != 'tag' && needs\.scope\.outputs\.mobile == 'true'/.test(test), 'the iPhone and Android builds with every test, or a change to mobile/')
// What a killed run left on the owner's own Macs, ended as the job ends, however it ends.
ok(/- name: What the tests left running\n\s*if: steps\.share\.outputs\.count != '0' && always\(\) && steps\.share\.outcome == 'success' && runner\.environment == 'self-hosted'\n\s*run: node test\/run\.mjs --clean\n/.test(steps) && steps.indexOf('- name: What the tests left running') > steps.indexOf('- name: Tests\n'), 'after the tests, on the owner\'s own Macs, what a killed run left running is ended')
const release = yml('release.yml')
ok(/test:\n\s*needs: guard\n\s*uses: \.\/\.github\/workflows\/test\.yml\n\s*with:\n\s*base: \$\{\{ needs\.guard\.outputs\.base \}\}\n\s*optional: false\n/.test(release), 'release.yml: every test for a release, only what changed since for a nightly or a beta (the guard says from where), without the machines that stop nothing')
ok(/name: Build \(\$\{\{ matrix\.platform \}\}\)\n\s*needs: guard\n/.test(release) && /name: Android\n\s*needs: guard\n/.test(release) && /needs\.test\.result == 'success' && needs\.build\.result == 'success'/.test(release) && /needs: \[test, build, android\]/.test(release), 'release.yml: the builds while the tests run, and nothing published unless both pass')
ok(/OPTIONAL: \$\{\{ inputs\.optional \}\}/.test(scope) && /optional:\n\s*description:[^\n]*\n\s*type: boolean\n\s*default: true/.test(test), 'test.yml: optional machines unless the caller says not (a run by hand or each night has them)')
// macOS first: a nightly is built for macOS only, and Windows and Linux's tests in no browser run
// after a release to everyone, at its tag, not a beta's or a nightly's.
ok(/include: \$\{\{ fromJSON\(inputs\.nightly && '\[\{"os":"macos-15","platform":"mac"\}\]' \|\| '\[[^']*"platform":"win"[^']*"platform":"linux"[^']*\]'\) \}\}/.test(release), 'release.yml: a nightly builds macOS only; a beta and a release every platform')
// The owner's own Macs take the macOS tests only when MAC_RUNNER is "self", a runner of theirs is on
// and free for each of the run's macOS jobs (read before the checkout, with a token only that step
// sees), the change is this repo's and not every test runs; otherwise GitHub's. A run left waiting on
// a Mac gone off, or cut off by one, runs again.
const firstMac = (all, own) => machinesFor(10, 3, all, own)[0]
const onMac = 'self-hosted,bridge-mac chromium --no-browser'
ok(firstMac(false, { MAC_RUNNER: 'self', MAC_FREE: '2' }) === onMac && [firstMac(false, { MAC_RUNNER: 'self', MAC_FREE: '0' }), firstMac(false, { MAC_RUNNER: 'self' }), firstMac(false, { MAC_RUNNER: 'self', MAC_FREE: '2', OWN: 'false' }), firstMac(true, { MAC_RUNNER: 'self', MAC_FREE: '2' }), firstMac(false, { MAC_FREE: '2' })].every((x) => x === 'macos-15 chromium --no-browser'), "test.yml: macOS tests on the owner's Macs only when they're on, for this repo's change and not every test", firstMac(false, { MAC_RUNNER: 'self', MAC_FREE: '2' }))
// Two macOS jobs (no browser, and WebKit) with one runner free: both on GitHub's, not one waiting
// there behind another run; a run with only the tests in no browser takes the one free runner.
const quietMac = (own) => machinesFor(0, 5, false, own)[0]
ok(machinesFor(10, 3, false, { MAC_RUNNER: 'self', MAC_FREE: '1' }).slice(0, 2).join() === 'macos-15 chromium --no-browser,macos-15 webkit --browser-only' && quietMac({ MAC_RUNNER: 'self', MAC_FREE: '1' }) === 'self-hosted,bridge-mac chromium --no-browser' && quietMac({ MAC_RUNNER: 'self', MAC_FREE: '0' }) === 'macos-15 chromium --no-browser', "test.yml: a run goes to the owner's Macs only with a free runner for each of its macOS jobs, so it never queues behind another there", [machinesFor(10, 3, false, { MAC_RUNNER: 'self', MAC_FREE: '1' }), quietMac({ MAC_RUNNER: 'self', MAC_FREE: '1' })])
// With fewer free than its macOS jobs, a run goes to whichever side's jobs ahead clear sooner, in
// rounds of its machines: on 21 Dec 27 macOS jobs waited four hours for GitHub's five while both Macs
// were free (and on 20 Dec seven runs waited two hours for the Macs while GitHub's were free). Jobs
// that couldn't be read, Macs off, a fork's change or every test: GitHub's, however long it waits.
const busy = { MAC_RUNNER: 'self', MAC_ON: '2', MAC_FREE: '0' }
const bigMac = (own) => machinesFor(107, 46, false, own).filter((m) => !m.startsWith('ubuntu'))
const onSelf = (own) => { const m = bigMac(own); return m.length === 4 && m.every((x) => x.startsWith('self-hosted,bridge-mac ')) }
const onGithub = (own) => { const m = bigMac(own); return m.length === 4 && m.every((x) => x.startsWith('macos-15 ')) }
ok(onSelf({ ...busy, MAC_FREE: '2', MAC_AHEAD: '0', MAC_GITHUB: '5' }) && onSelf({ ...busy, MAC_FREE: '2', MAC_AHEAD: '0', MAC_GITHUB: '0' }), 'with nothing ahead on the owner\'s Macs, they take the macOS tests, even fewer than its jobs')
ok(onSelf({ ...busy, MAC_AHEAD: '2', MAC_GITHUB: '27' }) && onSelf({ ...busy, MAC_FREE: '1', MAC_AHEAD: '1', MAC_GITHUB: '10' }) && onGithub({ ...busy, MAC_AHEAD: '14', MAC_GITHUB: '0' }) && onGithub({ ...busy, MAC_AHEAD: '2', MAC_GITHUB: '3' }) && onGithub({ ...busy, MAC_GITHUB: '27' }) && onGithub({ ...busy, MAC_AHEAD: '2' }) && onGithub({ ...busy, MAC_ON: '0', MAC_AHEAD: '0', MAC_GITHUB: '27' }) && onGithub({ ...busy, MAC_AHEAD: '2', MAC_GITHUB: '27', OWN: 'false' }) && machinesFor(107, 46, true, { ...busy, MAC_AHEAD: '2', MAC_GITHUB: '27' })[0] === 'macos-15 chromium --no-browser', "test.yml: a run without a free Mac for each macOS job goes to whichever side's queue clears sooner, and to GitHub's when that can't be told", [bigMac({ ...busy, MAC_AHEAD: '2', MAC_GITHUB: '27' }), bigMac({ ...busy, MAC_AHEAD: '14', MAC_GITHUB: '0' })])
// GitHub's machines short (22 Dec: macOS jobs given up after 15 minutes without a machine while both
// Macs were free): a macOS job of the last three hours left that way sends the run to the Macs, whatever
// the queues say; not when the Macs are off, for a fork's change, or for every test.
ok(onSelf({ ...busy, MAC_AHEAD: '14', MAC_GITHUB: '0', MAC_SHORT: '3' }) && onSelf({ ...busy, MAC_FREE: '2', MAC_AHEAD: '0', MAC_GITHUB: '0', MAC_SHORT: '1' }) && onGithub({ ...busy, MAC_AHEAD: '14', MAC_GITHUB: '0', MAC_SHORT: '0' }) && onGithub({ ...busy, MAC_ON: '0', MAC_AHEAD: '0', MAC_GITHUB: '0', MAC_SHORT: '3' }) && onGithub({ ...busy, MAC_AHEAD: '0', MAC_GITHUB: '0', MAC_SHORT: '3', OWN: 'false' }) && machinesFor(107, 46, true, { ...busy, MAC_AHEAD: '0', MAC_GITHUB: '0', MAC_SHORT: '3' })[0] === 'macos-15 chromium --no-browser', "test.yml: when GitHub's macOS machines left jobs without one lately, the run goes to the owner's Macs (not off, a fork's or every test)")
const own = scope.split('\n      - id: own\n')[1] || ''
ok(/^\s*if: vars\.MAC_RUNNER == 'self'\n\s*env:\n\s*GH_TOKEN: \$\{\{ secrets\.MAC_RUNNER_TOKEN \}\}/.test(own) && scope.indexOf('- id: own') < scope.indexOf('actions/checkout') && (test.match(/secrets\.MAC_RUNNER_TOKEN/g) || []).length === 1 && /MAC_FREE: \$\{\{ steps\.own\.outputs\.free \}\}/.test(scope) && /select\(\.busy \| not\)/.test(own) && ['on', 'ahead', 'github', 'short'].every((k) => new RegExp(`: \\$\\{\\{ steps\\.own\\.outputs\\.${k} \\}\\}`).test(scope)) && /startswith\("macos"\)/.test(own) && /\(\.runner_name \/\/ ""\) == ""/.test(own) && /fromdateiso8601\) >= 840/.test(own) && /echo "short=\$short"/.test(own) && /any\(\.labels\[\]; \. == "bridge-mac"\)/.test(own) && /MAC_RUNNER_TOKEN:\n\s*description:[^\n]*\n\s*required: false/.test(test) && /secrets:\n\s*MAC_RUNNER_TOKEN: \$\{\{ secrets\.MAC_RUNNER_TOKEN \}\}/.test(release), 'test.yml: whether a Mac is on is read before the checkout, the token in that step only, and a release hands it on')
ok(/steps:\n\s*# The owner's own Macs keep their folder[\s\S]*?- name: What the last run left\n\s*if: runner\.environment == 'self-hosted'\n\s*run: \|\n\s*chmod -R u\+rwX "\$GITHUB_WORKSPACE" 2>\/dev\/null \|\| true\n[\s\S]*?mv "\$GITHUB_WORKSPACE\/test\/\.out" "\$left\/[^"]+"; fi\n[\s\S]*?rm -rf "\$left"\/\* 2>\/dev\/null \|\| true\n\s*- uses: actions\/checkout@/.test(job), "test.yml: on the owner's Macs, what the last run left is made writable and moved out of the way before the checkout, never failing the job")
const watch = yml('mac-runner-watch.yml')
ok(/cron: '\*\/15 \* \* \* \*'/.test(watch) && /if: vars\.MAC_RUNNER == 'self'/.test(watch) && /permissions:\n\s*actions: write\n\s*checks: read\n\n/.test(watch) && /-lt 3 \]/.test(watch) && /status == "queued" and any\(\.labels\[\]; \. == "bridge-mac"\)/.test(watch) && /lost communication\|shutdown signal/.test(watch) && /gh run rerun "\$1"/.test(watch), "mac-runner-watch.yml: every 15 minutes, a run waiting on the owner's Macs while they're off, or cut off by one, runs again (twice at most)")
const others = yml('other-platforms.yml')
ok(/workflow_run:\n\s*workflows: \[Release\]\n\s*types: \[completed\]/.test(others) && /conclusion == 'success' && startsWith\(github\.event\.workflow_run\.head_branch, 'v'\) && !contains\(github\.event\.workflow_run\.head_branch, '-'\)/.test(others) && /others: true\n\s*ref: \$\{\{ github\.event\.workflow_run\.head_sha \}\}/.test(others), 'other-platforms.yml: after a release to everyone, Windows and Linux in no browser at its commit')
ok(/if \(process\.env\.OTHERS === "true"\) m\.length = 0\n\s*if \(process\.env\.ALL && process\.env\.OPTIONAL !== "false"\) m\.push/.test(test) && /\[ "\$OTHERS" = true \] && mobile=false/.test(test) && (test.match(/ref: \$\{\{ inputs\.ref \}\}/g) || []).length === 2, 'test.yml: others runs only the machines that stop nothing, at the ref given')
ok(/since=\$\(node scripts\/nightly\.js since\)/.test(yml('nightly.yml')) && /since: \$\{\{ needs\.plan\.outputs\.since \}\}/.test(yml('nightly.yml')), 'nightly.yml hands on the last nightly (or release) to test from')

process.exit(done().fail ? 1 : 0)
