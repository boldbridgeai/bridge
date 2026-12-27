// Issues in the app (src/components/Issues.jsx), on a computer and a phone, in the browser named by
// BRIDGE_TEST_BROWSER, against the server's own routes, with a stand-in GitHub CLI and its made-up
// GitHub (stand-ins/gh.cjs) and a stand-in Claude Code; a repository whose origin is
// github.com/acme/app, pointed at a bare one here, so nothing reaches GitHub.
//   A computer (light, then dark): the agents board's Issues opens it beside the agents, with the
//   issues assigned to you (labels, the repo) and your agents' pull requests; Hand to Claude Code
//   starts an agent on one in a press, and the row says so, with Open; a pull request shows each
//   check, Fix the checks (what it does said beside it) sends in one press; Merge asks first, naming the repo, the
//   branch, its base and how, and warns of failing checks; Cancel merges nothing. ⌘K finds Issues.
//   A phone (390 and 320 px): the Agents tab's head has Issues beside Map and New, and fits; the list,
//   an issue's details with a way back, a pull request merged after its confirm; nothing too small to
//   tap, cut short or off the screen, there or in the confirm.
//   gh gone: Install GitHub CLI, saying why.
// The pages are the app's own window (asWindow): merging and replying are done there or on a phone
// (through the relay), never from a browser tab, which a plain page is shown to say. Merge's confirm
// holds the pull request as it opened, with its short commit: a new commit since, and Merge is off,
// saying so. A link to a pull request (a ready card's) opens it, on a fresh page too.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { startKit, checks, until, sleep, browser, page, shot, phoneFaults, asWindow, TEST, IS_WIN } from '../lib/harness.mjs'

const { ok, done } = checks('issues-ui')
const gitDir = IS_WIN ? path.dirname(String(spawnSync('where', ['git'], { encoding: 'utf8' }).stdout || '').split(/\r?\n/)[0] || 'C:\\Program Files\\Git\\cmd\\git.exe') : null
// The computer's own gh (GitHub's Linux runners have one in /usr/bin) would answer once "no gh" below
// takes the stand-in away: each system folder with a gh in it is stood in for by a folder of links
// to everything in it but gh, so the kit finds no gh but the stand-in, and none once it's gone.
const withoutGh = (bin, PATH) => PATH.split(path.delimiter).map((d) => {
  if (IS_WIN || d === bin || !fs.existsSync(path.join(d, 'gh'))) return d
  const shadow = path.join(path.dirname(bin), `no-gh${d.replace(/[\\/]+/g, '-')}`)
  fs.mkdirSync(shadow, { recursive: true })
  for (const f of fs.readdirSync(d)) if (f !== 'gh') { try { fs.symlinkSync(path.join(d, f), path.join(shadow, f)) } catch { /* there already */ } }
  return shadow
}).join(path.delimiter)
const kit = await startKit('issues-ui', { window: true, env: ({ bin, PATH }) => { const P = [withoutGh(bin, PATH), ...(gitDir ? [gitDir] : [])].join(path.delimiter); return { BRIDGE_ISSUES_TICK_MS: '3000', PATH: P, BRIDGE_PATH: P } } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const read = (f) => { try { return fs.readFileSync(path.join(kit.home, f), 'utf8') } catch { return '' } }
const ghCalls = () => read('gh-calls.log').split('\n').filter(Boolean).map((l) => JSON.parse(l))
const HUB = path.join(kit.home, 'gh-github.json')
const hub = () => JSON.parse(fs.readFileSync(HUB, 'utf8'))
const setHub = (fn) => { const h = hub(); fn(h); fs.writeFileSync(HUB, JSON.stringify(h, null, 2)) }
const R = 'github.com/acme/app'
// A page as the app's own window is (its proof on each request).
const win = (ctx) => asWindow(ctx, kit.windowSecret)

const APP = path.join(kit.home, 'code', 'app')
const ORIGIN = path.join(kit.dir, 'origin.git')
const URL_ = 'https://github.com/acme/app.git'
const git = (cwd, ...args) => { const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, HOME: kit.home, GIT_CONFIG_NOSYSTEM: '1' } }); return (r.stdout || '').trim() }
fs.mkdirSync(APP, { recursive: true })
git(kit.dir, 'init', '-q', '--bare', '-b', 'main', ORIGIN)
git(kit.dir, 'config', '--file', path.join(kit.home, '.gitconfig'), 'protocol.file.allow', 'always') // (yours: Bridge AI's own fetch and push take a remote that's a folder here only when your settings allow it)
git(APP, 'init', '-q', '-b', 'main')
git(APP, 'config', 'user.name', 'Tester')
git(APP, 'config', 'user.email', 'tester@example.com')
git(APP, 'config', '--file', path.join(kit.home, '.gitconfig'), `url.${ORIGIN}.insteadOf`, URL_) // (yours: Bridge AI's own git takes a repository's insteadOf only to a network address)
fs.writeFileSync(path.join(APP, 'README.md'), 'The app\n')
git(APP, 'add', '-A')
git(APP, 'commit', '-q', '-m', 'First')
git(APP, 'remote', 'add', 'origin', URL_)
git(APP, 'push', '-q', '-u', 'origin', 'main')
git(APP, 'remote', 'set-head', 'origin', 'main')

const now = () => new Date().toISOString()
const check = (name, state, job) => ({ __typename: 'CheckRun', name, workflowName: 'CI', status: state === 'PENDING' ? 'IN_PROGRESS' : 'COMPLETED', conclusion: state === 'PENDING' ? '' : state, detailsUrl: `https://github.com/acme/app/actions/runs/77/job/${job}`, startedAt: '2026-11-30T10:00:00Z', completedAt: state === 'PENDING' ? null : '2026-11-30T10:02:00Z' })
const prOf = (number, branch, title, rollup, more = {}) => ({ number, title, url: `https://github.com/acme/app/pull/${number}`, headRefName: branch, baseRefName: 'main', isDraft: false, state: 'OPEN', headRefOid: `${number}aa11bb22cc33dd44ee55ff6677889900aabbcc`.slice(0, 40), headRepositoryOwner: { login: 'acme' }, headRepository: { id: 'R_app', name: 'app' }, statusCheckRollup: rollup, reviewDecision: 'REVIEW_REQUIRED', mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED', additions: 84, deletions: 21, changedFiles: 3, updatedAt: now(), author: { login: 'tester' }, body: '', comments: [], reviews: [], lineComments: [], ...more })
const issue = (number, title, labels, assigned = true) => ({ number, title, body: 'What happens, and when.', labels, url: `https://github.com/acme/app/issues/${number}`, updatedAt: now(), author: { login: 'dana' }, assignees: assigned ? [{ login: 'tester' }] : [], state: 'OPEN', comments: [] })
fs.writeFileSync(HUB, JSON.stringify({
  me: 'tester',
  repos: {
    'acme/app': {
      permissions: { sam: 'write' },
      settings: { mergeCommitAllowed: true, squashMergeAllowed: true, rebaseMergeAllowed: false, deleteBranchOnMerge: false, viewerDefaultMergeMethod: 'SQUASH' },
      issues: [
        issue(412, 'Export crashes on decks over 200 slides, and the progress bar stops at 99 percent while it does', [{ name: 'bug', color: 'd73a4a' }, { name: 'export', color: '0e8a16' }]),
        issue(409, 'Settings › Voice ignores dark mode', [{ name: 'bug', color: 'd73a4a' }]),
        issue(405, 'Show Linear issues here too', [{ name: 'enhancement', color: 'a2eeef' }], false),
      ],
      prs: [
        prOf(418, 'fix-export', 'Fix export on large decks', [check('lint', 'SUCCESS', 7000), check('unit', 'SUCCESS', 7003), check('e2e · macOS end-to-end tests on the big runner', 'FAILURE', 7001), check('e2e · Linux', 'PENDING', 7002)], { lineComments: [{ id: 501, user: { login: 'sam', type: 'User' }, author_association: 'MEMBER', body: 'Stream the slides here: 200 of them don\'t fit in memory.', path: 'src/export/deck/writer/stream.js', line: 42, html_url: 'https://github.com/acme/app/pull/418#discussion_r501', created_at: '2026-11-30T09:00:00Z' }] }),
        prOf(420, 'ready-one', 'Tidy the settings page', [check('lint', 'SUCCESS', 7100), check('unit', 'SUCCESS', 7101)], { reviewDecision: 'APPROVED', mergeStateStatus: 'CLEAN' }),
      ],
      logs: { 7001: 'e2e\tRun tests\t2026-11-30T10:01:01.0000000Z FATAL ERROR: Reached heap limit' },
    },
  },
}, null, 2))

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/projects', { paths: [APP] })
  kit.program('gh', fs.readFileSync(path.join(TEST, 'stand-ins', 'gh.cjs'), 'utf8'))
  kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  await kit.api('/agents/catalog')
  const fixAgent = await kit.api('/agents/launch', { kind: 'claude', cwd: APP, label: 'Fix export', prompt: 'idle', ownBranch: true, branch: 'fix-export' })
  const readyAgent = await kit.api('/agents/launch', { kind: 'claude', cwd: APP, label: 'Settings page', prompt: 'idle', ownBranch: true, branch: 'ready-one' })
  await until(async () => (await kit.api('/fleet')).agents.filter((a) => [fixAgent.paneId, readyAgent.paneId].includes(a.paneId)).length === 2, 20000)

  // (The Agents board is under an agent.)
  const openAgent = async (p) => { await p.waitForSelector('.rail-nav-btn', { timeout: 30000 }); await p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), fixAgent.paneId) }

  // ---------- A computer ----------
  for (const [mode, theme] of [['light', 'sky'], ['dark', 'midnight']]) {
    await part(`computer, ${mode}`, async () => {
      const { ctx, p, errors } = await page(b, kit.url, { mode, theme, before: win })
      await openAgent(p)
      await p.locator('.board .board-more').click({ timeout: 20000 })
      await p.locator('.board .menu-item', { hasText: 'Issues' }).click()
      const view = p.locator('.issues')
      await view.locator('.is-row', { hasText: '#412' }).waitFor({ timeout: 20000 })
      const text = await view.innerText()
      ok(/#412/.test(text) && /#409/.test(text) && !/#405/.test(text) && /bug/.test(text) && /export/.test(text) && /2 issues, assigned to you or picked/.test(text), `${mode}: the Agents board's ⋯ › Issues opens it, with the issues assigned to you and their labels`, text.slice(0, 600))
      ok(/Pull Requests/i.test(text) && /PR #418/.test(text) && /PR #420/.test(text) && /1 of 4 checks failing/.test(text), `${mode}: and your agents' pull requests, with how their checks are doing`, text.slice(0, 900))
      ok(/Issues/.test(await p.locator('.ws-tab.main').innerText().catch(() => '')), `${mode}: in a tab beside the agents`)
      ok(!(await view.locator('.is-auto input').isDisabled()) && await view.locator('.is-auto input').isChecked(), `${mode}: the switch for review comments by themselves, on, and changeable in the app's window`)
      if (mode === 'light') {
        // One press: an agent on #409.
        await view.locator('.is-row', { hasText: '#409' }).locator('button', { hasText: 'Hand to Claude Code' }).click()
        const said = await until(async () => { const x = await view.locator('.is-note').innerText().catch(() => ''); return /is on it, on issue-409-settings-voice-ignores-dark-mode/.test(x) && x }, 30000)
        ok(!!said, 'Hand to Claude Code: started, on a branch named for it, and said so', await view.locator('.is-list').innerText().catch(() => ''))
        const row = await until(async () => { const x = await view.locator('.is-row', { hasText: '#409' }).innerText().catch(() => ''); return /Claude Code/.test(x) && /Open/.test(x) && x }, 15000)
        ok(!!row, 'and the issue says Claude Code is on it, with Open', await view.locator('.is-row', { hasText: '#409' }).innerText().catch(() => ''))
        const w = (await kit.api('/issues')).issues.find((i) => i.number === 409)?.work
        ok(w?.live && w.branch === 'issue-409-settings-voice-ignores-dark-mode', 'the server has it too', w)
        // Its details: who's on it, and Open a pull request (the Changes tab's, drafted from its commits).
        await view.locator('.is-row', { hasText: '#409' }).locator('.is-row-main').click()
        const acts = view.locator('.is-issue-acts')
        await acts.locator('button', { hasText: 'Open a pull request' }).click({ timeout: 10000 })
        const prd = p.locator('.modal.pr-dialog')
        ok(await prd.waitFor({ timeout: 10000 }).then(() => true, () => false) && /issue-409-settings-voice-ignores-dark-mode/.test(await prd.innerText()), 'Open a pull request: the Changes tab\'s dialog, for its branch', await prd.innerText().catch(() => ''))
        await prd.locator('button', { hasText: 'Cancel' }).click()
      }
      // A pull request: each check, Fix the checks, Merge's confirm.
      await view.locator('.is-row', { hasText: 'PR #418' }).locator('.is-row-main').click()
      const card = view.locator('.is-pr')
      await card.locator('.is-check', { hasText: 'e2e · macOS' }).waitFor({ timeout: 15000 })
      await card.locator('.is-comments').waitFor({ timeout: 15000 })
      const cardText = await card.innerText()
      ok(/lint/.test(cardText) && /e2e · Linux/.test(cardText) && /running/.test(cardText) && /Fix export/.test(cardText) && /fix-export/.test(cardText) && /Review required/.test(cardText) && /After the checks pass/.test(cardText), `${mode}: a pull request shows each check, its agent and branch, its review, and why not merge yet`, cardText)
      ok(/1 review comment/.test(cardText) && /@sam/.test(cardText) && /src\/export\/deck\/writer\/stream\.js:42/.test(cardText) && /Send 1 to Fix export/.test(cardText), `${mode}: its review comments, one not sent yet, with Send`, cardText)
      await shot(p, `${tag}issues-${mode}`)
      if (mode === 'light') {
        const said = await card.locator('.is-checks > p').innerText()
        ok(/Fix the checks sends the failing log to Fix export, which fixes it on fix-export, commits and pushes that branch\. It never merges\. It's told when the 1 still running finish\./.test(said), 'what Fix the checks does is said beside it', said)
        await card.locator('.is-split button', { hasText: 'Fix the checks' }).click()
        const sent = await until(async () => { const x = await card.innerText().catch(() => ''); return /The logs? went to Fix export/.test(x) && x }, 15000)
        ok(!!sent && ghCalls().some((c) => c.args.join(' ') === 'run view --job 7001 --log-failed --repo acme/app'), 'Fix the checks, one press: the failing job\'s log went to the agent that made it, and it says so', await card.innerText().catch(() => ''))
        ok(!!(await until(async () => /The log of e2e · macOS end-to-end tests on the big runner went to Fix export/.test(await card.innerText().catch(() => '')), 10000)), 'and the pull request says whose log went where', await card.innerText().catch(() => ''))
      }
      await card.locator('button', { hasText: /^\s*Merge\s*$/ }).click()
      const dlg = p.locator('.is-dialog', { hasText: 'Merge pull request #418?' })
      await dlg.waitFor({ timeout: 5000 })
      const dlgText = await dlg.innerText()
      ok(/Squash and merge fix-export into main in acme\/app, on GitHub\./.test(dlgText) && /Create a merge commit/.test(dlgText) && !/Rebase and merge/.test(dlgText) && /1 check is failing/.test(dlgText) && /Then delete fix-export on GitHub/.test(dlgText) && /Then close Fix export and tidy its worktree/.test(dlgText), `${mode}: Merge asks first: the repo, the branch, its base, how (as the repo allows), what follows, and the failing checks`, dlgText)
      await p.waitForTimeout(300)
      await shot(p, `${tag}issues-merge-${mode}`)
      ok(/at commit 418aa11/.test(dlgText), `${mode}: with its short commit`, dlgText)
      if (mode === 'dark') {
        // A new commit on its branch while the confirm is open: Merge waits, saying so.
        const head = hub().repos['acme/app'].prs.find((x) => x.number === 418).headRefOid
        setHub((h) => { h.repos['acme/app'].prs.find((x) => x.number === 418).headRefOid = 'bad0c0ffee0000000000000000000000000beef1' })
        await p.evaluate((path) => window.dispatchEvent(new CustomEvent('bridge-refetch', { detail: path })), `/issues/pr?repo=${encodeURIComponent(R)}&number=418`)
        const said = await until(async () => { const x = await dlg.innerText().catch(() => ''); return /A new commit \(bad0c0f\) is on fix-export since you opened this/.test(x) && x }, 10000)
        ok(!!said && await dlg.locator('button', { hasText: 'Merge into main' }).isDisabled() && /at commit 418aa11/.test(said), 'a new commit while the confirm is open: it still shows the one you saw, and Merge is off, saying why', said || await dlg.innerText())
        setHub((h) => { h.repos['acme/app'].prs.find((x) => x.number === 418).headRefOid = head })
      }
      await dlg.locator('button', { hasText: 'Cancel' }).click()
      ok(!ghCalls().some((c) => c.args[1] === 'merge'), `${mode}: Cancel merges nothing`)
      if (mode === 'dark') {
        await p.keyboard.press('ControlOrMeta+K')
        await p.locator('.pal-input input').fill('pull requests')
        await p.waitForTimeout(300)
        ok(/Issues/.test(await p.locator('.pal-list, .palette').first().innerText().catch(() => '')), '⌘K finds Issues by "pull requests"')
        await p.keyboard.press('Escape')
      }
      ok(errors.length === 0, `${mode}: no page errors`, errors)
      await ctx.close()
    })
  }

  // ---------- A phone ----------
  for (const w of [320, 390]) {
    await part(`phone ${w}`, async () => {
      const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', phone: true, before: win })
      if (w !== 390) await p.setViewportSize({ width: w, height: 700 })
      await p.waitForSelector('.tabbar', { timeout: 20000 })
      await p.locator('.tabbar button', { hasText: 'Agents' }).click()
      const btn = p.locator('.m-acts .m-acts-more')
      await btn.waitFor({ timeout: 10000 })
      const head = await p.evaluate(() => { const h = document.querySelector('.board .pane-head'); return { over: h.scrollWidth - h.clientWidth, right: Math.max(...[...h.querySelectorAll('button')].map((x) => x.getBoundingClientRect().right)), vw: window.innerWidth } })
      ok(head.over <= 1 && head.right <= head.vw, `${w} px phone: the Agents tab's head has New and ⋯ (Issues and Map), and fits`, head)
      await btn.click()
      await p.locator('.m-acts .menu-item', { hasText: 'Issues' }).click()
      const view = p.locator('.issues.phone')
      await view.locator('.is-row', { hasText: '#412' }).waitFor({ timeout: 20000 })
      const faults = await phoneFaults(p, '.issues.phone')
      ok(!Object.keys(faults).length, `${w} px phone: the list, nothing too small to tap, cut short or off the screen`, faults)
      await shot(p, `${tag}issues-phone-${w}`)
      await view.locator('.is-row', { hasText: '#412' }).locator('.is-row-main').click()
      await view.locator('.is-issue-title').waitFor({ timeout: 5000 })
      ok(/Export crashes on decks over 200 slides/.test(await view.locator('.is-issue-title').innerText()) && await view.locator('.m-view-back', { hasText: 'Issues' }).count() === 1, `${w} px phone: an issue's details, with a way back`)
      await view.locator('.m-view-back', { hasText: 'Issues' }).click()
      await view.locator('.is-row', { hasText: 'PR #420' }).locator('.is-row-main').click()
      const card = view.locator('.is-pr')
      await card.locator('.is-check', { hasText: 'unit' }).waitFor({ timeout: 15000 })
      const cardFaults = await phoneFaults(p, '.issues.phone')
      ok(!Object.keys(cardFaults).length, `${w} px phone: a pull request, nothing too small to tap, cut short or off the screen`, cardFaults)
      await shot(p, `${tag}issues-phone-pr-${w}`)
      if (w === 390) {
        await card.locator('button', { hasText: /^\s*Merge\s*$/ }).click()
        const dlg = p.locator('.is-dialog', { hasText: 'Merge pull request #420?' })
        await dlg.waitFor({ timeout: 5000 })
        const dlgFaults = await phoneFaults(p, '.is-dialog')
        ok(!Object.keys(dlgFaults).length, 'on a phone, the merge confirm: nothing too small to tap, cut short or off the screen', dlgFaults)
        ok(/Squash and merge ready-one into main in acme\/app/.test(await dlg.innerText()), 'and it names the repo, the branch and how', await dlg.innerText())
        await p.waitForTimeout(300) // (its fade-in over)
        await shot(p, `${tag}issues-phone-merge`)
        await dlg.locator('button', { hasText: 'Merge into main' }).click()
        const said = await until(async () => { const x = await card.innerText().catch(() => ''); return /Merged/.test(x) && x }, 20000)
        if (!said) await shot(p, `${tag}issues-phone-merged`)
        ok(!!said, 'merged from the phone, and it says so', { card: await card.innerText().catch(() => ''), view: await view.innerText().catch(() => ''), dialog: await p.locator('.is-dialog').innerText().catch(() => '') })
        const call = ghCalls().filter((c) => c.args[1] === 'merge')
        ok(call.length === 1 && call[0].args.join(' ').startsWith('pr merge 420 --repo acme/app --squash --match-head-commit 420aa11') && hub().repos['acme/app'].prs.find((x) => x.number === 420).state === 'MERGED', 'GitHub (the stand-in) has it merged, the commit you saw, the one merge asked for', call)
        const gone = await until(async () => !(await kit.api('/fleet')).agents.some((a) => a.paneId === readyAgent.paneId), 15000)
        ok(!!gone, 'and its agent closed, its worktree tidied')
      }
      ok(errors.length === 0, `${w} px phone: no page errors`, errors)
      await ctx.close()
    })
  }

  // ---------- A browser tab, and a link to a pull request ----------
  await part('browser tab', async () => {
    // Opened at a pull request (a ready card's link), as a plain browser tab: it shows, and says
    // where it can be merged, with no Merge here.
    const { ctx, p, errors } = await page(b, `${kit.url}/?issues=${encodeURIComponent(`${R}#418`)}`, { mode: 'light' })
    const card = p.locator('.issues .is-pr', { hasText: 'PR #418' })
    ok(await card.waitFor({ timeout: 20000 }).then(() => true, () => false), 'a link to a pull request opens Issues at it, on a fresh page')
    const said = await until(async () => { const x = await card.innerText().catch(() => ''); return /done in the Bridge AI app on this computer, or on a phone paired with it: not from a browser tab/.test(x) && x }, 15000)
    ok(!!said && !(await card.locator('button', { hasText: /^\s*Merge\s*$/ }).count()), 'in a browser tab: no Merge, and it says where to merge', said || await card.innerText().catch(() => ''))
    ok(await p.locator('.issues .is-auto input').isDisabled(), 'nor is the switch for review comments by themselves changed from a browser tab')
    ok(errors.length === 0, 'no page errors', errors)
    await ctx.close()
  })

  // ---------- gh gone ----------
  await part('no gh', async () => {
    for (const f of fs.readdirSync(kit.bin).filter((x) => /^gh(\.cjs|\.cmd)?$/.test(x))) fs.rmSync(path.join(kit.bin, f))
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', before: win })
    await openAgent(p)
    await p.locator('.board .board-more').click({ timeout: 20000 })
    await p.locator('.board .menu-item', { hasText: 'Issues' }).click()
    const fix = p.locator('.issues .is-fix')
    await fix.waitFor({ timeout: 20000 })
    const text = await fix.innerText()
    ok(/come from GitHub through its gh tool, which isn't installed/.test(text) && /Install GitHub CLI/.test(text) && /Check again/.test(text), 'gh not installed: said, with Install GitHub CLI', text)
    await shot(p, `${tag}issues-no-gh`)
    ok(errors.length === 0, 'no page errors', errors)
    await ctx.close()
  })
  void sleep
  void R
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
