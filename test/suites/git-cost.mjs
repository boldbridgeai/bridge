// What reading each agent's folder costs (BR-456): its branch and how many files changed, in the
// sidebar and on its Changes button (server/places.js, src/folders.js), with a stand-in Claude Code
// in fourteen folders, in the browser named by BRIDGE_TEST_BROWSER.
//   Sums: how long until a repository's next look: longer the longer the last one took, and while
//   nothing changes; soon after an agent there stopped working.
//   The server: one look for a repository however many agents are in it, and windows ask; two at
//   a time at most in all; no git for a folder in no repository; each count is what that agent's
//   Changes lists (new folders, renames, a folder inside the repository, no commits yet); an index
//   that isn't touched, and is read while another git holds its lock. Its list of changes is read once
//   for all the windows showing it, and afresh after a commit; and one file's diff, read against its own
//   last version, says what git diff HEAD does.
//   The page: only the agents on screen are asked for, the others as they're scrolled to; nothing
//   while the window's hidden, and at once when it's back; a commit in Changes sets the button's
//   count without another look; nothing said when a repository's changes weren't read.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { startKit, checks, until, sleep, browser, page, TEST, IS_WIN } from '../lib/harness.mjs'
import { folders, waitOf } from '../../server/places.js'
import { snapshot } from '../../server/perf.js'

const { ok, done } = checks('git-cost')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }

// ---------- Sums ----------
{
  const r = (more) => ({ took: 100, same: 0, moved: false, ...more })
  ok(waitOf(r()) < 15_000, 'a small repository: looked at each time a window asks (15 s)')
  ok(waitOf(r({ took: 3000 }), { working: true }) >= 100_000, 'one that takes 3 s: at most every 100 s, with an agent at work there too', waitOf(r({ took: 3000 }), { working: true }))
  ok(waitOf(r(), { working: true, all: 6000 }) >= 60_000, 'many at work, 6 s of looks in all: at most a tenth of the time')
  ok(waitOf(r({ took: 60_000 })) <= 10 * 60_000, 'however slow, within ten minutes')
  ok(waitOf(r({ same: 2 })) > 50_000 && waitOf(r({ same: 9 })) <= 120_000, 'nothing changing: less and less often, to every two minutes')
  ok(waitOf(r({ same: 9 }), { working: true }) < 15_000 && waitOf(r({ same: 9 }), { back: true }) < 15_000, 'but not while an agent works there, nor as you come back to the window')
  ok(waitOf(r({ same: 9, moved: true })) <= 1000, 'an agent there just stopped working: looked at now')
}

const kit = await startKit('git-cost')
// (Whose commits they are, as on anyone's computer: a build machine has no name for git to guess.)
fs.writeFileSync(path.join(kit.home, '.gitconfig'), '[user]\n\tname = Test\n\temail = t@example.com\n')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...a], { cwd, stdio: 'ignore' })
const write = (dir, f, text = `${f}\n`) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text) }
const code = path.join(kit.home, 'code')
const repo = (name, files = ['README.md', 'src/a.js', 'src/b c.js', 'docs/plan.md']) => {
  const dir = path.join(code, name)
  fs.mkdirSync(dir, { recursive: true })
  git(dir, 'init', '-q', '-b', 'main')
  for (const f of files) write(dir, f)
  if (files.length) { git(dir, 'add', '.'); git(dir, 'commit', '-qm', 'Start') }
  return dir
}
const shop = repo('shop')
write(shop, 'src/a.js', 'changed\n')
for (const f of ['new/one.js', 'new/two.js', 'src/three.js']) write(shop, f)
git(shop, 'mv', 'docs/plan.md', 'src/plan é.md')
const fresh = repo('fresh', [])
write(fresh, 'first.txt')
// In no repository. (The kit's home is inside this one.)
const plain = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-git-cost-')))
{
  const r = await folders([{ id: 'a', cwd: plain }, { id: 'b', cwd: path.join(plain, 'gone') }])
  ok(r.folders.a === null && r.folders.b === null && !r.later && !snapshot().tallies.gitLooks, 'a folder in no repository, or not there: said so, with no git run', r)
}
const elsewhere = repo('elsewhere')
git(elsewhere, 'config', 'core.worktree', plain)
const places = [shop, path.join(shop, 'src'), path.join(shop, 'docs'), shop, fresh, elsewhere, ...Array.from({ length: 8 }, (_, i) => repo(`project-${i + 1}`))]
fs.mkdirSync(path.join(shop, 'docs'), { recursive: true })
const REPOS = 11 // of them, in a repository: shop, fresh, elsewhere and the eight

const { b } = await browser()
try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const agents = []
  for (const [i, cwd] of places.entries()) agents.push((await kit.api('/agents/launch', { kind: 'claude', cwd, label: `Agent ${i + 1}`, newSpace: i ? undefined : 'Work', prompt: 'idle' })).paneId)
  await until(async () => { const f = await kit.api('/fleet'); return agents.every((x) => f.agents.some((a) => a.paneId === x && a.sessionId && a.status !== 'working')) }, 60000, 300)
  const ask = (of = agents) => kit.api(`/folders?of=${of.join(',')}`)
  const tallies = async (reset) => (await kit.api(`/perf${reset ? '?reset=1' : ''}`)).tallies

  await part('the server', async () => {
    await tallies(true)
    let r
    // Six windows at once, until each folder's in.
    await until(async () => { r = (await Promise.all(Array.from({ length: 6 }, () => ask())))[0]; return !r.later }, 60000, 200)
    const n = await tallies()
    ok(n.gitLooks === REPOS, `fourteen agents in eleven repositories, six windows asking: one look for each repository`, n)
    ok(n.gitAtOnce >= 1 && n.gitAtOnce <= 2, 'two at a time at most', n)
    const lists = await Promise.all(agents.map((x) => kit.api(`/agents/${x}/git`)))
    const wrong = agents.map((x, i) => ({ folder: path.relative(code, places[i]), said: r.folders[x]?.dirty ?? null, listed: lists[i].repo ? lists[i].files.length : null })).filter((x) => x.said !== x.listed)
    ok(!wrong.length && r.folders[agents[0]].dirty === 5 && r.folders[agents[1]].dirty === 3, 'each count is what that agent\'s Changes lists', { wrong, shop: r.folders[agents[0]], src: r.folders[agents[1]] })
    ok(r.folders[agents[4]].branch === 'main' && r.folders[agents[4]].dirty === 1, 'no commits yet: its branch, and its one new file', r.folders[agents[4]])
    ok(r.folders[agents[5]].skipped === 'elsewhere' && r.folders[agents[5]].dirty == null, 'changes that weren\'t read: why, and no count', r.folders[agents[5]])
    const none = await ask(['nobody', '../..'])
    ok(!Object.keys(none.folders).length, 'only agents and terminals open here are looked at', none)
    await tallies(true)
    for (let i = 0; i < 5; i++) await ask()
    ok(!(await tallies()).gitLooks, 'asked again within the 15 seconds: no git at all')
    // Its Changes, open in four windows.
    await tallies(true)
    const same = await Promise.all(Array.from({ length: 4 }, () => kit.api(`/agents/${agents[4]}/git`)))
    ok((await tallies()).gitLists === 1 && same.every((x) => x.files.length === 1), 'one list of changes shown in four windows is read once', (await tallies()).gitLists)
    write(fresh, 'second.txt')
    const older = kit.api(`/agents/${agents[4]}/git`)
    await kit.api(`/agents/${agents[4]}/commit`, { message: 'Both', paths: ['first.txt', 'second.txt'] })
    ok(!(await kit.api(`/agents/${agents[4]}/git`)).files.length && (await older).repo, 'after a commit the list is read afresh, not one from before it')
  })

  await part('one file\'s diff', async () => {
    // Its own, read the quick way, against what git diff HEAD says of it.
    const dir = path.join(code, 'project-2'), id = agents[7]
    const long = Array.from({ length: 40 }, (_, i) => `line ${i}`)
    for (const f of ['src/a [1] é.js', 'run.sh', 'src/none.js']) write(dir, f, `${long.join('\n')}\n`)
    git(dir, 'add', '.'); git(dir, 'commit', '-qm', 'More')
    write(dir, 'src/a [1] é.js', `${long.map((l, i) => (i === 5 ? 'LINE' : l)).filter((_, i) => i !== 30).join('\n')}`)
    fs.chmodSync(path.join(dir, 'run.sh'), 0o755)
    write(dir, 'staged.js'); git(dir, 'add', 'staged.js'); write(dir, 'loose.js')
    const said = (f) => execFileSync('git', ['diff', 'HEAD', '--no-color', '-U3', '--', `:(literal)${f}`], { cwd: dir, encoding: 'utf8' })
    const got = {}
    for (const f of ['src/a [1] é.js', 'run.sh', 'src/none.js', 'staged.js', 'loose.js']) got[f] = await kit.api(`/agents/${id}/diff?path=${encodeURIComponent(f)}`)
    const off = ['src/a [1] é.js', ...(IS_WIN ? [] : ['run.sh']), 'staged.js'].filter((f) => !said(f) || got[f].diff !== said(f))
    ok(!off.length, 'a changed file, one whose mode changed and a new staged one read as git diff HEAD says them', off.map((f) => [f, got[f].diff, said(f)]))
    ok(got['loose.js'].untracked && /^\+loose\.js$/m.test(got['loose.js'].diff), 'an untracked one is all new', got['loose.js'])
    ok(got['src/none.js'].diff === '' && !got['src/none.js'].untracked, 'one that isn\'t changed has none (it read as all new)', got['src/none.js'])
    git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'Done')
  })

  await part('an agent\'s own git', async () => {
    const index = path.join(code, 'project-1', '.git', 'index')
    const later = new Date(Date.now() - 5000)
    fs.utimesSync(path.join(code, 'project-1', 'README.md'), later, later) // (git would write its index afresh for this)
    fs.writeFileSync(`${index}.lock`, '')
    const was = [fs.readFileSync(index).toString('base64'), fs.statSync(index).mtimeMs].join()
    await sleep(14_500)
    await tallies(true)
    let r
    await until(async () => { r = await ask([agents[6]]); return (await tallies()).gitLooks > 0 && !r.later }, 60000, 1000)
    ok(r.folders[agents[6]]?.dirty === 0, 'its folder is read while another git holds the lock', r.folders[agents[6]])
    ok([fs.readFileSync(index).toString('base64'), fs.statSync(index).mtimeMs].join() === was && fs.existsSync(`${index}.lock`), 'and neither its index nor the lock is touched')
    fs.rmSync(`${index}.lock`)
  })

  await part('the page', async () => {
    // (Counted in the page: in WebKit its service worker sends them, where a route doesn't see them.)
    const w = await page(b, kit.url, { width: 1280, height: 620, before: (ctx) => ctx.addInitScript(() => {
      window.__asks = []
      const send = window.fetch
      window.fetch = (u, o) => {
        const url = new URL(String(u?.url || u), location.href)
        if (url.pathname.endsWith('/api/folders')) window.__asks.push({ s: Math.round(performance.now() / 100) / 10, of: (url.searchParams.get('of') || '').split(','), back: url.searchParams.get('back') === '1' })
        return send(u, o)
      }
    }) })
    const { p } = w
    const asks = () => p.evaluate(() => window.__asks)
    const when = async () => ({ now: await p.evaluate(() => performance.now() / 1000), asked: (await asks()).map((a) => `${a.s} s: ${a.of.length}${a.back ? ', back' : ''}`) })
    const hide = (on) => p.evaluate((on) => { Object.defineProperty(document, 'hidden', { value: on, configurable: true }); Object.defineProperty(document, 'visibilityState', { value: on ? 'hidden' : 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')) }, on)
    await p.locator('.tab-row .git-bit').first().waitFor({ timeout: 20000 })
    await until(async () => (await p.evaluate((x) => { window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: x } })) }, agents[0]), (await p.locator('.console .seg [data-tab="changes"]:visible').count()) > 0), 30000, 500)
    await sleep(1500)
    const seen = () => p.evaluate(() => [...document.querySelectorAll('.tab-row')].filter((x) => { const r = x.querySelector('.tab-path')?.getBoundingClientRect(); return r && r.bottom > 0 && r.top < window.innerHeight }).length)
    const of = async () => new Set((await asks()).flatMap((a) => a.of)).size
    const [shown, before, first] = [await seen(), await of(), await asks()]
    ok(before > 0 && before <= shown && before < places.length - 2, `a short window: only the agents in sight are asked for (${before} of ${places.length})`, { shown, before })
    ok(first.every((a) => a.of.length === new Set(a.of).size) && first.length <= 5, 'each once, all in one request', await when())
    await p.locator('.tab-row').last().scrollIntoViewIfNeeded()
    ok(await until(async () => (await of()) > before, 5000, 100), 'scrolled to the others: they\'re asked for then', { before, ...await when() })
    ok(await until(async () => (await p.locator('.tab-row').last().locator('.git-bit').count()) === 1, 10000, 200), 'and show their branch')
    ok(await until(async () => /5/.test(await p.locator('.console .seg [data-tab="changes"]:visible').first().innerText()), 10000, 200), 'the Changes tab has its count')

    await hide(true)
    await sleep(500)
    const at = (await asks()).length
    await sleep(17_000)
    ok((await asks()).length === at, 'the window hidden: nothing asked for in 17 seconds', await when())
    await hide(false)
    ok(await until(async () => (await asks()).length > at, 2000, 50) && (await asks())[at].back, 'back in view: asked for at once', await when())

    await p.locator('.console .seg [data-tab="changes"]:visible').first().click()
    const panel = p.locator('aside.beside:visible')
    await panel.locator('text=three.js').first().waitFor({ timeout: 15000 })
    await until(async () => !(await ask()).later, 20000, 300)
    git(shop, 'add', '-A'); git(shop, 'commit', '-qm', 'All of it')
    await tallies(true)
    ok(await until(async () => !/\d/.test(await p.locator('.console .seg [data-tab="changes"]:visible').first().innerText()), 45_000, 200), 'all committed, with Changes open: the tab\'s count goes with the list')
    const bit = await p.locator('.tab-row', { hasText: 'elsewhere' }).locator('.git-bit').first().getAttribute('title').catch(() => null)
    ok(bit == null || /not read/.test(bit), 'a repository whose changes weren\'t read never says clean', bit)
    ok(!w.errors?.length, 'no errors on the page', w.errors)
    await w.ctx?.close?.()
  })
} catch (e) { ok(false, `crashed: ${e.stack}`) } finally { await b.close(); kit.stop(); fs.rmSync(plain, { recursive: true, force: true }) }
process.exit(done().fail ? 1 : 0)
