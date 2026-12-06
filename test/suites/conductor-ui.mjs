// Conductor's setup in the app (src/components/Conductor.jsx), on a computer and a phone, in the
// browser named by BRIDGE_TEST_BROWSER, against the server's own routes, with a stand-in Claude Code
// and a repository made here with .conductor/settings.toml (nothing of Conductor's own).
//   A browser tab (not the app's window): New, its own branch, Review… shows what would run, and says
//   where it can be OK'd instead of offering an OK it couldn't give.
//   The app's window (light, then dark): the same Review… with OK, run them, which OKs them and the
//   note goes; More options' Own branch box then says they're OK'd, with What runs. An agent on its
//   own branch there: its Preview tab's Conductor bar has Run (the default action, another picked),
//   its ten ports and how its setup went; Run shows its output and its app as Preview shows any; Stop.
//   The sidebar's Spaces offer Conductor's worktrees: Add as space… names the folder, which stays
//   where it is, and starts a terminal there in a space of its own.
//   A phone (390 and 320 px): the Agents tab offers Conductor's worktrees, and an agent's Preview has
//   the Conductor bar; nothing too small to tap, cut short or off the screen.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { startKit, checks, until, browser, page, shot, phoneFaults, asWindow, TEST, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('conductor-ui')
const kit = await startKit('conductor-ui', { window: true, env: { CLAUDE_STAND_IN: 'fresh' } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const win = (ctx) => asWindow(ctx, kit.windowSecret)
const git = (cwd, ...args) => { const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, HOME: kit.home, GIT_CONFIG_NOSYSTEM: '1' } }); return (r.stdout || '').trim() }
const write = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text) }

kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
kit.program('serve', `const http = require('node:http')
const port = Number(process.env.CONDUCTOR_PORT)
http.createServer((q, s) => { s.setHeader('content-type', 'text/html'); s.end('<title>Shop dev</title><h1>Shop</h1>') }).listen(port, '127.0.0.1', () => console.log('serving on ' + port))`)
const SHOP = path.join(kit.home, 'code', 'shop')
fs.mkdirSync(SHOP, { recursive: true })
git(SHOP, 'init', '-q', '-b', 'main')
git(SHOP, 'config', 'user.name', 'Tester')
git(SHOP, 'config', 'user.email', 'tester@example.com')
write(path.join(SHOP, 'README.md'), '# Shop\n')
write(path.join(SHOP, '.conductor/settings.toml'), [
  '[scripts]',
  'setup = "echo installing for $CONDUCTOR_WORKSPACE_NAME"',
  'archive = "echo bye"',
  '[scripts.run.web]',
  'command = "serve"',
  'default = true',
  'icon = "play"',
  '[scripts.run.tests]',
  'command = "echo tests pass"',
].join('\n') + '\n')
git(SHOP, 'add', '-A')
git(SHOP, 'commit', '-q', '-m', 'First')
// Conductor's worktrees of it: one where Conductor makes them now, one where it made them before 0.25.
const TOKYO = path.join(kit.home, 'conductor', 'workspaces', 'shop', 'tokyo')
fs.mkdirSync(path.dirname(TOKYO), { recursive: true })
git(SHOP, 'worktree', 'add', '-q', '-b', 'tokyo', TOKYO)
git(SHOP, 'worktree', 'add', '-q', '-b', 'paris', path.join(SHOP, '.conductor', 'paris'))
const scriptsRun = !IS_WIN || fs.existsSync('C:\\Program Files\\Git\\bin\\bash.exe')
// A repository whose setup script is long (its last line far below its first), with an action whose
// command has a character that turns text around (U+202E) in it, and a script it names.
const LONG = path.join(kit.home, 'code', 'long')
// It and another action name ./dev.sh, each from its own folder; and blank letters (U+3164, U+2800)
// and a variation selector (U+FE0F) in the command.
const LONG_SETTINGS = (first) => [
  '[scripts]',
  `setup = ${JSON.stringify(`${first}\n${'\n'.repeat(12)}echo the-last-line`)}`,
  '[scripts.run.dev]',
  `command = ${JSON.stringify('echo safe \u202Etxt.sh; ./dev.sh; echo a\u3164b\u2800c\uFE0F')}`,
  '[scripts.run.inner]',
  'command = "./dev.sh"',
  'options = { cwd = "sub" }',
].join('\n') + '\n'
fs.mkdirSync(LONG, { recursive: true })
git(LONG, 'init', '-q', '-b', 'main')
git(LONG, 'config', 'user.name', 'Tester')
git(LONG, 'config', 'user.email', 'tester@example.com')
write(path.join(LONG, '.conductor/settings.toml'), LONG_SETTINGS('npm install'))
write(path.join(LONG, 'dev.sh'), 'echo dev\n')
write(path.join(LONG, 'sub', 'dev.sh'), 'echo inner\n')
git(LONG, 'add', '-A')
git(LONG, 'commit', '-q', '-m', 'First')

// New, on its own branch, in shop: the note and Review…
async function review(p) {
  await p.locator('.rail-nav-btn[data-tour="new-agent"]').click()
  await p.locator('.home-where').click({ timeout: 15000 })
  await p.locator('[role="menuitemradio"]', { hasText: 'Its own branch' }).click()
  const note = p.locator('.home-cd')
  await note.waitFor({ timeout: 10000 })
  const said = await note.innerText()
  await note.locator('button', { hasText: 'Review' }).click()
  const dlg = p.locator('.mt-dialog', { hasText: "Conductor's setup" })
  await dlg.waitFor({ timeout: 5000 })
  return { said, dlg }
}

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/projects', { paths: [SHOP] })
  await kit.api('/agents/catalog')

  await part('a browser tab', async () => {
    const { ctx, p, errors } = await page(b, kit.url)
    const { said, dlg } = await review(p)
    ok(/shop has Conductor scripts, which run in a new worktree once you've OK'd them/.test(said), 'its own branch in a repository with Conductor scripts: said under the box, with Review…', said)
    const text = await dlg.innerText()
    ok(/\.conductor\/settings\.toml/.test(text) && /Setup/.test(text) && /echo installing for \$CONDUCTOR_WORKSPACE_NAME/.test(text) && /Run/.test(text) && /serve/.test(text) && /echo tests pass/.test(text) && /Archive/.test(text) && /echo bye/.test(text), 'Review… shows what each would run, from which file', text)
    ok(/Your OK is for these command lines and the files they name directly/.test(text) && /What they run in turn .* runs as it is in the worktree/.test(text) && /none of Bridge AI's keys/.test(text) && /ten ports/.test(text), 'and what the OK covers, and how they run', text)
    ok(await dlg.locator('button', { hasText: 'OK, run them' }).count() === 0 && /can be OK'd in the Bridge AI app on this computer, or on a phone paired with it/.test(text), 'a browser tab can\'t OK them: it says where they can be, with no button that would fail', text)
    ok(errors.length === 0, 'no page errors', errors)
    await ctx.close()
  })

  let agent = null
  for (const [mode, theme] of [['light', 'sky'], ['dark', 'midnight']]) {
    await part(`computer, ${mode}`, async () => {
      const { ctx, p, errors } = await page(b, kit.url, { mode, theme, before: win })
      if (mode === 'light') {
        const { dlg } = await review(p)
        await shot(p, `${tag}conductor-review-${mode}`)
        await dlg.locator('button', { hasText: 'OK, run them' }).click()
        ok(await dlg.waitFor({ state: 'detached', timeout: 10000 }).then(() => true, () => false), 'OK, run them: the dialog closes')
        ok(!!(await until(async () => (await p.locator('.home-cd').count()) === 0, 10000)), 'and the note goes')
        ok((await kit.api(`/repo?dir=${encodeURIComponent(SHOP)}`)).conductor?.ok === true, 'they\'re OK\'d')
      } else {
        // More options: the New agent dialog's Own branch box says so.
        await p.locator('.rail-nav-btn[data-tour="new-agent"]').click()
        await p.locator('.home-more').click({ timeout: 15000 })
        const modal = p.locator('.modal.new-agent')
        await modal.waitFor({ timeout: 10000 })
        const own = modal.locator('.na-own input[type=checkbox]')
        await own.waitFor({ timeout: 10000 })
        if (!(await own.isChecked())) await own.check()
        const box = modal.locator('.cd-scripts')
        await box.waitFor({ timeout: 10000 })
        ok(/Conductor's setup/.test(await box.innerText()) && /OK'd/.test(await box.innerText()), 'More options: Own branch says the repository\'s Conductor scripts are OK\'d', await box.innerText())
        await box.locator('button', { hasText: 'What runs' }).click()
        ok(/echo installing/.test(await box.innerText()), 'with What runs', await box.innerText())
        await shot(p, `${tag}conductor-new-agent-${mode}`)
        await p.keyboard.press('Escape')
      }
      if (!agent) {
        agent = await kit.api('/agents/launch', { kind: 'claude', cwd: SHOP, label: 'Search', prompt: 'Add search', ownBranch: true })
        await until(async () => (await kit.api(`/agents/${agent.paneId}/servers`)).conductor?.setupRun?.status === 'done', 20000)
      }
      await p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), agent.paneId)
      await p.locator('[role="tab"][title="Preview"]').first().click({ timeout: 15000 })
      const bar = p.locator('.cd-bar')
      await bar.waitFor({ timeout: 15000 })
      const text = await bar.innerText()
      const port = agent.conductor.port
      ok(/Run web/.test(text) && new RegExp(`Ports ${port}–${port + 9}`).test(text) && /Setup done/.test(text) && await bar.locator('select.cd-pick option').count() === 2, `${mode}: Preview's Conductor bar: Run (the default action), its ports, how its setup went`, text)
      if (scriptsRun) {
        await bar.locator('button', { hasText: 'Run web' }).click()
        const out = p.locator('.cd-output')
        ok(!!(await until(async () => new RegExp(`serving on ${port}`).test(await out.innerText().catch(() => '')), 15000)), `${mode}: Run shows its output`, await out.innerText().catch(() => ''))
        ok(!!(await until(async () => (await p.locator('.preview-chip', { hasText: `:${port}` }).count()) > 0, 20000)), `${mode}: and its app, as Preview shows any`)
        await shot(p, `${tag}conductor-preview-${mode}`)
        await bar.locator('button', { hasText: 'Stop web' }).click()
        ok(!!(await until(async () => /stopped/.test(await out.innerText().catch(() => '')), 15000)), `${mode}: Stop stops it, saying so`, await out.innerText().catch(() => ''))
        await bar.locator('select.cd-pick').selectOption('tests')
        await bar.locator('button', { hasText: 'Run tests' }).click()
        ok(!!(await until(async () => /tests pass/.test(await out.innerText().catch(() => '')), 15000)), `${mode}: another action, picked, runs`, await out.innerText().catch(() => ''))
      } else skip(`${mode}: Run`, 'no Git Bash on this Windows')
      if (mode === 'light') {
        // The sidebar's Spaces: Conductor's worktrees, Add as space…
        const offer = p.locator('.rail .cd-spaces')
        await offer.waitFor({ timeout: 15000 })
        await offer.locator('.cd-spaces-head').click()
        const list = await offer.innerText()
        ok(/Conductor's worktrees/.test(list) && /tokyo/.test(list) && /paris/.test(list) && /shop · tokyo/.test(list), 'the sidebar\'s Spaces offer Conductor\'s worktrees of shop', list)
        await offer.locator('li', { hasText: 'tokyo' }).locator('button', { hasText: 'Add as space' }).click()
        const dlg = p.locator('.mt-dialog', { hasText: 'Add tokyo as a space' })
        await dlg.waitFor({ timeout: 5000 })
        ok(/stays where it is, as it is/.test(await dlg.innerText()) && (await dlg.innerText()).includes('~/conductor/workspaces/shop/tokyo'), 'Add as space… says its folder stays where it is', await dlg.innerText())
        await shot(p, `${tag}conductor-add-space-${mode}`)
        await dlg.locator('select').selectOption('shell')
        await dlg.locator('button[type=submit]').click()
        ok(await dlg.waitFor({ state: 'detached', timeout: 15000 }).then(() => true, () => false), 'added')
        ok(!!(await until(async () => (await kit.api('/fleet')).workspaces.some((w) => w.label === 'tokyo'), 10000)), 'a space named for it')
        ok(!!(await until(async () => !/tokyo/.test(await offer.innerText().catch(() => '')), 15000)), 'and it\'s offered no more', await offer.innerText().catch(() => ''))
      }
      ok(errors.length === 0, `${mode}: no page errors`, errors)
      await ctx.close()
    })
  }

  // What's OK'd is what's shown: every line of a long script before OK, a character that turns text
  // around shown as what it is, the version shown kept while the dialog is open (a change meanwhile
  // said, and OK off), and what changed since the last OK shown line by line.
  await part('what\'s OK\'d is what\'s shown', async () => {
    const { ctx, p, errors } = await page(b, kit.url, { before: win })
    const longAgent = await kit.api('/agents/launch', { kind: 'claude', cwd: LONG, label: 'Long', prompt: 'idle', ownBranch: true })
    const wt = await until(async () => (await kit.api('/fleet')).agents.find((a) => a.paneId === longAgent.paneId)?.worktree?.folder, 15000)
    await p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), longAgent.paneId)
    await p.locator('[role="tab"][title="Preview"]').first().click({ timeout: 15000 })
    await p.locator('.cd-bar button', { hasText: 'Review' }).click({ timeout: 15000 })
    const dlg = p.locator('.mt-dialog', { hasText: "Conductor's setup" })
    await dlg.waitFor({ timeout: 5000 })
    const okBtn = dlg.locator('.cd-ok-btn')
    let text = await dlg.innerText()
    ok(!/the-last-line/.test(text) && /Show 6 more lines/.test(text) && await okBtn.isDisabled() && /Show the rest of the long one above first/.test(text), 'a long script: shown in part with Show 6 more lines, and OK off until it\'s opened', text)
    ok(await dlg.locator('.cd-mark', { hasText: '⟨U+202E⟩' }).count() === 1 && !text.includes('\u202E'), 'a character that turns text around: shown as what it is', text)
    const marks = await dlg.locator('.cd-mark').allInnerTexts()
    ok(['⟨U+3164⟩', '⟨U+2800⟩', '⟨U+FE0F⟩'].every((m) => marks.includes(m)) && !/[\u3164\u2800\uFE0F]/.test(text), 'and blank letters (Hangul filler, Braille blank) and a variation selector too', marks)
    ok(/It runs \.\/dev\.sh in sub, which says:/.test(text) && /echo inner/.test(text), 'the same ./dev.sh named from another folder: that one, said so', text)
    ok(/It runs \.\/dev\.sh, which says:/.test(text) && /echo dev/.test(text), 'and a file it names, with what it says', text)
    await dlg.locator('.cd-more').click()
    text = await dlg.innerText()
    ok(/echo the-last-line/.test(text) && !(await okBtn.isDisabled()), 'opened: every line, and OK on', text)
    await shot(p, `${tag}conductor-ok-long`)
    // Changed while it's open: said, and OK off until what's there now is looked at.
    write(path.join(wt, '.conductor/settings.toml'), LONG_SETTINGS('npm install --global something-else'))
    ok(!!(await until(async () => (await dlg.locator('.cd-stale').count()) > 0, 15000)), 'a change while it\'s open: said', await dlg.innerText())
    ok(await okBtn.isDisabled() && !/something-else/.test(await dlg.locator('.cd-list').innerText()), 'with OK off, and what was shown kept as it was', await dlg.innerText())
    await shot(p, `${tag}conductor-ok-stale`)
    await dlg.locator('.cd-stale button').click()
    ok(/something-else/.test(await dlg.innerText()) && await okBtn.isDisabled(), 'Show what would run now: the new version, its long script to open again', await dlg.innerText())
    await dlg.locator('.cd-more').click()
    await okBtn.click()
    ok(await dlg.waitFor({ state: 'detached', timeout: 10000 }).then(() => true, () => false), 'then OK')
    // Changed since: what changed, line by line (the top folder's ./dev.sh too, beside sub's own).
    write(path.join(wt, '.conductor/settings.toml'), LONG_SETTINGS('npm ci'))
    write(path.join(wt, 'dev.sh'), 'echo dev changed\n')
    const bar = p.locator('.cd-bar')
    ok(!!(await until(async () => /changed since you OK'd them/.test(await bar.innerText().catch(() => '')), 15000)), 'a change after the OK: Preview says so', await bar.innerText().catch(() => ''))
    await bar.locator('button', { hasText: 'Review' }).click()
    const dlg2 = p.locator('.mt-dialog', { hasText: "Conductor's setup" })
    const changes = dlg2.locator('.cd-changes')
    await changes.waitFor({ timeout: 5000 })
    const del = await changes.locator('.cd-d-del').allInnerTexts()
    const add = await changes.locator('.cd-d-add').allInnerTexts()
    ok(del.some((x) => /npm install --global something-else/.test(x)) && add.some((x) => /^\+ npm ci/.test(x.trim())) && !del.concat(add).some((x) => /the-last-line/.test(x)), 'with what changed since, line by line', { del, add })
    const devChange = changes.locator('.cd-change', { hasText: './dev.sh (from run:dev)' })
    ok(await devChange.count() === 1 && /- echo dev\b/.test(await devChange.innerText()) && /\+ echo dev changed/.test(await devChange.innerText()) && await changes.locator('.cd-change', { hasText: 'in sub' }).count() === 0, 'a file named from two folders: the one that changed is there, the other one isn\'t', await changes.innerText())
    await shot(p, `${tag}conductor-ok-changes`)
    await p.keyboard.press('Escape')
    ok(errors.length === 0, 'no page errors', errors)
    await ctx.close()
  })

  for (const w of [390, 320]) {
    await part(`phone ${w}`, async () => {
      const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', phone: true, before: win })
      if (w !== 390) await p.setViewportSize({ width: w, height: 700 })
      await p.waitForSelector('.tabbar', { timeout: 20000 })
      await p.locator('.tabbar button', { hasText: 'Agents' }).click()
      const offer = p.locator('.cd-spaces.phone')
      await offer.waitFor({ timeout: 15000 })
      await offer.locator('.cd-spaces-head').click()
      ok(/paris/.test(await offer.innerText()), `${w} px phone: the Agents tab offers Conductor's worktrees`, await offer.innerText())
      let faults = await phoneFaults(p, '.cd-spaces.phone')
      ok(!Object.keys(faults).length, `${w} px phone: nothing too small to tap, cut short or off the screen`, faults)
      if (w === 390) await shot(p, `${tag}conductor-phone-spaces`)
      await p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), agent.paneId)
      await p.locator('[role="tab"][title="Preview"]').first().click({ timeout: 15000 })
      const bar = p.locator('.cd-bar')
      await bar.waitFor({ timeout: 15000 })
      ok(/Run web/.test(await bar.innerText()), `${w} px phone: an agent's Preview has the Conductor bar`, await bar.innerText())
      faults = await phoneFaults(p, '.cd-bar-wrap')
      ok(!Object.keys(faults).length, `${w} px phone: and it fits`, faults)
      if (w === 390) await shot(p, `${tag}conductor-phone-preview`)
      ok(errors.length === 0, `${w} px phone: no page errors`, errors)
      await ctx.close()
    })
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  await b.close().catch(() => {})
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
