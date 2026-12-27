// Recommended Settings, part of the app (src/recommended.js, src/components/Recommended.jsx), with a
// stand-in Claude Code (stand-ins/claude.cjs) that notes how each agent was started
// (~/claude-started.log) and answers its sign-in check on the plan the test gives it
// (stand-in-plan.json). With no Beta Feature on: what's recommended for each plan (Pro, Max, Max 5x and 20x, Team,
// Enterprise, an API key; none through a cloud provider, none signed out), Use these and Keep, asked
// again when the plan changes, what's passed when an agent starts (--model, --effort), and Claude
// Code's own settings never written. A task's effort, suggested from sample asks. In the app, in
// the browser named by BRIDGE_TEST_BROWSER: the first run (in one line) and Settings › Agents & Models › Agents say
// the recommendation and Use these applies it; what it starts with is changed there, and New's chips
// name it (Opus, High effort); Home's box and New
// have an effort chip suggested from what's typed, changed from its menu, which is what the agent
// starts with; the agent's model menu ticks it; a switch for it saved off from before changes
// nothing. Home's Enter (src/enter.js): the caret back in the words a new line, the hint beside
// Start saying ⌘⏎ sends; from the end Enter starts it, and ⌘⏎ from anywhere. Light, dark and a phone.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, shot, solid, TEST } from '../lib/harness.mjs'
import { openPicker, pickerLevels, pickModel } from '../lib/picker.mjs'
import { suggestEffort, filesIn } from '../../src/recommended.js'

const { ok, done } = checks('recommended-settings')
const kit = await startKit('recommended-settings', { env: { CLAUDE_STAND_IN: 'fresh' } })
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const claudeDir = path.join(kit.home, '.claude')
fs.mkdirSync(claudeDir, { recursive: true })
// Signed in as Settings › Agents & Models › Agents' own check sees it (server/providers.js): a login file there.
fs.writeFileSync(path.join(claudeDir, '.credentials.json'), '{}')
const plan = (p) => { fs.rmSync(path.join(claudeDir, 'stand-in-signed-out'), { force: true }); fs.writeFileSync(path.join(claudeDir, 'stand-in-plan.json'), JSON.stringify(p)) }
const signOut = () => fs.writeFileSync(path.join(claudeDir, 'stand-in-signed-out'), '')
const ownSettings = () => fs.readdirSync(claudeDir).filter((f) => /settings/i.test(f))
// A chip's words as they read (its parts are laid out side by side).
const words = (l) => l.evaluate((e) => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => '')
const dir = path.join(kit.home, 'billing')
fs.mkdirSync(dir, { recursive: true })
const started = () => { try { return fs.readFileSync(path.join(kit.home, 'claude-started.log'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const flag = (args, f) => { const i = (args || []).indexOf(f); return i >= 0 ? args[i + 1] : null }
let n = 0
// An agent started from the API; the arguments the stand-in Claude Code got.
const launch = async (body) => {
  const before = started().length
  const label = `Billing ${++n}`
  await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label, newSpace: label, ...body })
  return until(() => started()[before], 30000, 250)
}
const userConfig = () => JSON.parse(fs.readFileSync(path.join(kit.data, 'config.json'), 'utf8'))

const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
try {
  ok((await kit.api('/agents/catalog')).some((a) => a.kind === 'claude' && a.installed && a.effort), 'the stand-in Claude Code is found, and takes an effort')

  // ---------- Part of the app ----------
  const conf = await kit.api('/config')
  ok(!('recommended-settings' in (conf.trials || {})) && Array.isArray((await kit.api('/recommended')).agents), 'with no Beta Feature on, its route answers (it isn\'t a Beta Feature)', conf.trials)
  await kit.api('/settings', { agents: { claude: {} } }, 'PATCH')
  const recFor = async () => (await kit.api('/recommended?fresh=1')).agents.find((a) => a.kind === 'claude')
  // What each plan gets, as the sign-in check says it.
  const PLANS = [
    [{}, 'Max', 'max', 'opus', 'high'],
    [{ subscriptionType: 'pro' }, 'Pro', 'pro', 'sonnet', 'high'],
    [{ subscriptionType: 'max', rateLimitTier: 'default_claude_max_5x' }, 'Max 5x', 'max5', 'opus', 'high'],
    [{ subscriptionType: 'max', rateLimitTier: 'default_claude_max_20x' }, 'Max 20x', 'max20', 'opus', 'xhigh'],
    [{ subscriptionType: 'team' }, 'Team', 'team', 'opus', 'high'],
    [{ subscriptionType: 'enterprise' }, 'Enterprise', 'enterprise', 'opus', 'high'],
    [{ authMethod: 'api_key', subscriptionType: null }, 'an API key', 'api', 'sonnet', 'medium'],
  ]
  for (const [said, name, key, model, effort] of PLANS) {
    plan(said)
    const r = await recFor()
    ok(r?.signedIn === true && r.plan === key && r.rec?.model === model && r.rec?.effort === effort && r.rec?.why && !r.answered, `${name}: ${model} at ${effort} effort, with why`, r)
  }
  plan({ apiProvider: 'bedrock', subscriptionType: null })
  const cloud = await recFor()
  ok(cloud?.plan === 'cloud' && cloud.rec?.none === true && !cloud.rec.model, 'through a cloud provider (Bedrock): nothing recommended, as its models differ', cloud)
  const cloudUse = await kit.api('/recommended/claude', { choice: 'use' }).then(() => null, (e) => e)
  ok(/No recommendation for this Claude Code sign-in, so nothing changed/.test(cloudUse?.message || ''), "Use these there says why it can't", cloudUse?.message)
  signOut()
  const out = await recFor()
  ok(out?.signedIn === false && out.rec === null, 'signed out: no recommendation until it is signed in', out)
  const outUse = await kit.api('/recommended/claude', { choice: 'use' }).then(() => null, (e) => e)
  ok(/Sign in to Claude Code first/.test(outUse?.message || ''), 'and Use these says to sign in first', outUse?.message)

  // Use these, on Max: Bridge AI's settings, passed at launch; Claude Code's own left alone.
  plan({})
  const used = await kit.api('/recommended/claude', { choice: 'use' })
  ok(used.answered === 'use' && used.model === 'opus' && used.effort === 'high', 'Use these: it starts with Opus at high effort', used)
  const saved = userConfig().agents?.claude || {}
  ok(saved.model === 'opus' && saved.effort === 'high' && saved.recommended?.plan === 'max' && saved.recommended?.choice === 'use', "kept in Bridge AI's own settings, with the plan it was for", saved)
  const useArgs = await launch({ prompt: 'Add a dark mode toggle' })
  ok(flag(useArgs, '--model') === 'opus' && flag(useArgs, '--effort') === 'high', 'an agent then starts with --model opus --effort high', useArgs)
  ok(ownSettings().length === 0, "Claude Code's own settings files aren't written", ownSettings())
  ok((await kit.api('/config')).efforts?.claude === 'high', 'the app is told the effort it starts with')
  // A task's effort: the chip's pick, Usual, Chief of Staff's from the brief.
  ok(flag(await launch({ prompt: 'Add a dark mode toggle', effort: 'low' }), '--effort') === 'low', "the chip's pick (low) is what it starts with")
  ok(flag(await launch({ prompt: 'Refactor the billing module across all the files that call it', effort: 'default' }), '--effort') === 'high', 'Usual: the setting (high)')
  ok(flag(await launch({ prompt: 'Refactor billing.py, invoices.py, ledger.py, tax.py, api.js, ui.jsx to share one money type', effort: 'suggest' }), '--effort') === 'xhigh', "Chief of Staff's hand-off: from the brief (a refactor across six files: extra high)")
  ok(flag(await launch({ prompt: 'Add a dark mode toggle', effort: 'suggest' }), '--effort') === 'high', 'a brief that says nothing: the setting')
  ok(flag(await launch({ prompt: 'x', effort: 'nonsense' }), '--effort') === 'high', 'an effort Claude Code has no such level of is not passed: the setting instead')
  const chief = path.join(TEST, '..', 'chief', 'bin', 'bridge')
  ok(/--effort low\|medium\|high\|xhigh\|max/.test(fs.readFileSync(chief, 'utf8')), "Chief of Staff's bridge new takes --effort")

  // Asked again when the plan changes; Keep keeps what's set.
  plan({ subscriptionType: 'pro' })
  const pro = await recFor()
  ok(!pro.answered && pro.rec?.model === 'sonnet' && pro.model === 'opus', 'on another plan (Pro), it is asked again, with what it starts with now', pro)
  const kept = await kit.api('/recommended/claude', { choice: 'keep' })
  ok(kept.answered === 'keep' && kept.model === 'opus' && kept.effort === 'high', 'Keep: answered, and what it starts with is unchanged', kept)
  await kit.api('/settings', { agents: { claude: {} } }, 'PATCH')
  plan({ authMethod: 'api_key', subscriptionType: null })
  await kit.api('/recommended/claude', { choice: 'keep' })
  const plainArgs = await launch({ prompt: 'Add a dark mode toggle' })
  ok(!plainArgs.includes('--model') && !plainArgs.includes('--effort'), "Keep Claude Code's defaults: it starts with neither", plainArgs)

  // ---------- A task's effort, from what's asked ----------
  const ASKS = [
    ['Refactor the billing module across all the files that call it', 'high', 'a refactor across many files'],
    ['refactor the auth code', 'high', 'a refactor'],
    ['Refactor billing.py, invoices.py, ledger.py, tax.py, api.js, ui.jsx to share one money type', 'xhigh', 'a refactor across many files'],
    ['Why does the checkout test fail on CI sometimes?', 'high', 'tracking down a bug'],
    ['Implement OAuth login end to end', 'high', 'building something new'],
    ['How do I run the tests?', 'medium', 'a quick question'],
    ['Can you explain what the queue in server/queue.js does?', 'medium', 'a quick question'],
    ['fix the typo in README.md', 'low', 'a small, simple change'],
    ['rename foo to bar in utils.js', 'low', 'a small, simple change'],
    ['Add a dark mode toggle', null],
    ['/review', null],
    ['', null],
  ]
  for (const [ask, level, why] of ASKS) {
    const s = suggestEffort(ask)
    ok(level ? s?.effort === level && s.why === why : s === null, level ? `"${ask}": ${level}, ${why}` : `"${ask}": nothing suggested, the agent's usual`, s)
  }
  ok(filesIn('see https://example.com/a/b/c, and/or src/app/ and billing.py') === 2, 'files named: a path and a file, not a web address or and/or')

  // ---------- In the app ----------
  await kit.api('/settings', { agents: { claude: {} } }, 'PATCH')
  plan({})
  ok((await recFor())?.plan === 'max', 'back on Max')
  // The first run: Claude Code is ready, and what suits its plan is one line under it.
  await kit.api('/subscriptions?refresh=1')
  {
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
    await p.locator('.wiz').waitFor({ timeout: 15000 })
    const line = p.locator('.wiz .as-row[data-agent="claude"] .rec-line[data-rec="claude"]')
    ok(!!(await line.waitFor({ timeout: 15000 }).then(() => true, () => false)), "the first run: the recommendation for Claude Code's plan, under it")
    const said = await line.innerText().catch(() => '')
    ok(/Recommended for your Max plan: Opus \d[\d.]*, high effort/.test(said) && /Use these/.test(said) && !(await p.locator('.wiz .rec-card').count()), 'one line: the plan, the model and effort, and Use these (left alone, its own defaults)', said)
    await shot(p, `${tag}recommended-setup-light`)
    await line.locator('button', { hasText: 'Use these' }).click()
    ok(!!(await until(async () => /^Starts with Opus \d[\d.]*, high effort\.$/.test((await line.innerText().catch(() => '')).trim()) && userConfig().agents?.claude?.effort === 'high', 10000)), 'Use these: saved, and the line says what it starts with', await line.innerText().catch(() => ''))
    // Left open: closing it would start Chief of Staff (another Claude Code), set up below instead.
    ok(errors.length === 0, 'setup: no page errors', errors)
    await ctx.close()
    await kit.api('/settings', { agents: { claude: {} } }, 'PATCH')
    plan({ subscriptionType: 'pro' }); await recFor(); plan({}); await recFor()
  }
  await kit.api('/setup', { name: 'Tester' })
  // Settings › Agents & Models › Agents, as a link to it opens it (asked again until the app is up to hear it).
  const openAgents = async (p) => {
    const row = p.locator('.modal.settings [data-setting="agent-claude"]')
    await until(async () => {
      await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'agents' } })))
      return row.waitFor({ timeout: 2000 }).then(() => true, () => false)
    }, 20000, 200)
    await row.waitFor({ timeout: 5000 })
  }
  for (const look of [{ mode: 'light', theme: 'sky' }, { mode: 'dark', theme: 'midnight' }]) {
    const t = look.mode
    await kit.api('/settings', { agents: { claude: {} } }, 'PATCH')
    const { ctx, p, errors } = await page(b, kit.url, look)
    await openAgents(p)
    const row = p.locator('.modal.settings [data-setting="agent-claude"]')
    const card = row.locator('.rec-card')
    ok(!!(await card.waitFor({ timeout: 15000 }).then(() => true, () => false)), `${t}: Settings › Agents & Models › Agents: the recommendation under Claude Code`)
    ok(/Recommended for your Max plan: Opus \d[\d.]*, high effort/.test(await card.innerText()) && /^Starts with\s+Opus \d[\d.]*(\s+Medium)?\s+Claude Code's own default$/.test((await row.locator('.rec-starts').innerText()).trim()), `${t}: with what it starts with now, once: the model, Claude Code's own default`, await row.innerText())
    await shot(p, `${tag}recommended-agents-${t}`)
    await card.locator('button', { hasText: 'Use these' }).click()
    ok(!!(await until(async () => (await card.count()) === 0 && /^Starts with\s+Opus \d[\d.]*\s+High\s+Recommended for your Max plan/.test((await row.locator('.rec-starts').innerText().catch(() => '')).trim()), 10000)), `${t}: Use these: the card goes, and it starts with Opus at high effort, recommended for the plan`, await row.innerText().catch(() => ''))
    ok(userConfig().agents?.claude?.effort === 'high', `${t}: saved`)
    // (The default agent's: once on the page, in its row, where search's Default model goes.)
    ok(await p.locator('.modal.settings [data-setting="default-model"]').count() === 1 && await row.locator('[data-setting="default-model"] .ms-btn').getAttribute('data-value') === userConfig().agents?.claude?.model && !/Default model for/.test(await p.locator('.modal.settings').innerText()), `${t}: the default agent's model is there once, in its row`, await p.locator('.modal.settings [data-setting="default-model"]').allInnerTexts())
    await openPicker(p, row.locator('.rec-starts .ms-btn'))
    ok((await pickerLevels(p)).includes('high+'), `${t}: its field has the models and the effort it's on`, await pickerLevels(p))
    await p.locator('.mpk [data-level="xhigh"]').click()
    await p.keyboard.press('Escape')
    ok(!!(await until(async () => /^Starts with\s+Opus \d[\d.]*\s+XHigh\s+Your choice/.test((await row.locator('.rec-starts').innerText()).trim()) && userConfig().agents?.claude?.effort === 'xhigh', 10000)), `${t}: the effort changed there is saved and said`, await row.locator('.rec-starts').innerText())
    await shot(p, `${tag}recommended-agents-used-${t}`)
    // Back to its own effort, and to its own model: what it starts with is Claude Code's again.
    await openPicker(p, row.locator('.rec-starts .ms-btn'))
    await p.locator('.mpk button', { hasText: 'Use the usual one' }).click()
    ok(!!(await until(() => userConfig().agents?.claude && !userConfig().agents.claude.effort, 10000)), `${t}: Use the usual one: its own effort again`, userConfig().agents?.claude)
    await p.keyboard.press('Escape')
    await pickModel(p, row.locator('.rec-starts .ms-btn'), '')
    ok(!!(await until(async () => /^Starts with\s+Opus \d[\d.]*\s+Claude Code's own default/.test((await row.locator('.rec-starts').innerText()).trim()) && !userConfig().agents?.claude?.model, 10000)), `${t}: and its own model: Claude Code's own default, in the same words`, await row.locator('.rec-starts').innerText())
    // A model set in Claude Code itself: that one, and where it was set.
    const mineIn = path.join(kit.home, '.claude', 'settings.json')
    const had = fs.existsSync(mineIn) ? fs.readFileSync(mineIn, 'utf8') : null
    fs.writeFileSync(mineIn, JSON.stringify({ ...(had ? JSON.parse(had) : {}), model: 'sonnet' }))
    await row.page().locator('.modal.settings .st-agents-sec button', { hasText: 'Refresh' }).click()
    ok(!!(await until(async () => /^Starts with\s+Sonnet \d[\d.]*\s+Set in Claude Code/.test((await row.locator('.rec-starts').innerText()).trim()), 10000)), `${t}: a model set in Claude Code itself: named, and said to be set there`, await row.locator('.rec-starts').innerText())
    if (had == null) fs.rmSync(mineIn); else fs.writeFileSync(mineIn, had)
    ok(errors.length === 0, `${t}: Settings › Agents & Models › Agents: no page errors`, errors)
    await ctx.close()
  }
  // A phone: the card fits, its buttons whole.
  {
    await kit.api('/settings', { agents: { claude: {} } }, 'PATCH')
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'dark', theme: 'midnight', phone: true })
    await openAgents(p)
    const card = p.locator('.modal.settings [data-setting="agent-claude"] .rec-card')
    await card.waitFor({ timeout: 15000 }).catch(() => {})
    await card.scrollIntoViewIfNeeded().catch(() => {})
    const fits = await p.evaluate(() => {
      const c = document.querySelector('.rec-card')
      if (!c) return 'no card'
      const r = c.getBoundingClientRect()
      const btns = [...c.querySelectorAll('button')].map((x) => x.getBoundingClientRect())
      return r.right <= window.innerWidth + 0.5 && r.left >= -0.5 && btns.every((x) => x.right <= r.right + 0.5 && x.height >= 28) ? true : { card: [r.left, r.right], btns: btns.map((x) => [x.left, x.right, x.height]), w: window.innerWidth }
    })
    ok(fits === true, 'phone: the recommendation fits, its buttons whole', fits)
    await shot(p, `${tag}recommended-agents-phone`)
    ok(errors.length === 0, 'phone: no page errors', errors)
    await ctx.close()
  }

  // After Use these (Opus, high effort), New's chips say what it starts with, by name (3.28.1 said
  // "Default model" and "Usual effort", so it wasn't clear the choice took).
  await kit.api('/recommended/claude', { choice: 'use' })
  for (const look of [{ mode: 'light', theme: 'sky' }, { mode: 'dark', theme: 'midnight', phone: true }]) {
    const t = look.phone ? 'phone' : look.mode
    const { ctx, p, errors } = await page(b, kit.url, { ...look, ...(look.phone ? { store: { 'cc-mtab': 'agents' } } : {}) })
    await p.locator('[data-tour="new-agent"]:visible, .m-acts button:has-text("New Agent"):visible').first().click({ timeout: 15000 })
    await p.locator('.home-box textarea').waitFor({ timeout: 10000 })
    const chips = async () => [await words(p.locator('.home-box .home-chip-model .mpk-btn-name')), await words(p.locator('.home-box .home-chip-model .mpk-btn-level'))]
    const said = await until(async () => { const x = await chips(); return /^Opus\b/.test(x[0]) && x[1] === 'High' && x }, 10000)
    ok(!!said, `${t}: after Use these, New says what it starts with: Opus and High, not Default model and Usual effort`, said || (await chips()))
    await shot(p, `${tag}recommended-new-after-use-${t}`)
    ok(errors.length === 0, `${t}: New after Use these: no page errors`, errors)
    await ctx.close()
  }

  // Home's box and New: an effort chip, suggested from what's typed and changed from its menu.
  await kit.api('/settings', { agents: { claude: { effort: 'high' } } }, 'PATCH')
  await kit.api('/projects', { path: dir })
  for (const look of [{ mode: 'light', theme: 'sky' }, { mode: 'dark', theme: 'midnight' }]) {
    const t = look.mode
    const { ctx, p, errors } = await page(b, kit.url, look)
    await p.locator('[data-tour="new-agent"]:visible, .m-acts button:has-text("New Agent"):visible').first().click()
    await p.locator('.home-box textarea').waitFor({ timeout: 10000 })
    const chip = p.locator('.home-box .home-chip-model')
    const level = () => words(chip.locator('.mpk-btn-level'))
    const says = () => words(p.locator('.mpk .mpk-says'))
    ok(!!(await chip.waitFor({ timeout: 10000 }).then(() => true, () => false)) && !!(await until(async () => (await level()) === 'High', 5000)), `${t}: Home's box: the effort on its model button, the usual one by name (High, as set) until something's typed`, await chip.innerText().catch(() => ''))
    await p.fill('.home-box textarea', 'Refactor the billing module across all the files that call it')
    await openPicker(p, chip)
    ok(!!(await until(async () => /^Suggested for a refactor across many files\. Use the usual one$/.test(await says()), 5000)) && await level() === 'High', `${t}: a refactor across many files: High, and why, with a way back to the usual one`, await says())
    ok(await solid(p, '.mpk'), `${t}: the picker is solid`)
    const items = await pickerLevels(p)
    ok(items.join(' ') === 'low medium high+ xhigh max', `${t}: the five levels, the suggested one ticked`, items)
    await shot(p, `${tag}recommended-home-${t}`)
    await p.locator('.mpk .mc-levels [data-level="low"]').click()
    ok(!!(await until(async () => await level() === 'Low' && /^Use the suggested one$/.test(await says()), 4000)), `${t}: picked: Low on the button, with a way back to the suggested one`, [await level(), await says()])
    await p.keyboard.press('Escape')
    const before = started().length
    // Enter, Smart (src/enter.js): with the caret back in the words, a new line there (nothing starts)
    // and the hint beside Start says ⌘⏎ sends.
    const homeBox = p.locator('.home-box textarea')
    await homeBox.evaluate((el) => { el.focus(); el.setSelectionRange(el.value.length, el.value.length) })
    for (let i = 0; i < 8; i++) await homeBox.press('ArrowLeft')
    await homeBox.press('Enter')
    const hinted = await until(async () => /^(⌘|Ctrl)⏎ to send$/.test((await p.locator('.home-box .enter-hint').innerText().catch(() => '')).trim()), 4000, 100)
    await sleep(800)
    ok((await homeBox.inputValue()) === 'Refactor the billing module across all the files that\n call it' && started().length === before && !!hinted, `${t}: Home, the caret back in the words: Enter is a new line, nothing starts, and the hint says ⌘⏎ sends`, { box: await homeBox.inputValue(), hint: await p.locator('.home-box .enter-hint').innerText().catch(() => '') })
    await shot(p, `${tag}smart-enter-home-${t}`, { clip: await p.locator('.home-box').boundingBox().then((r) => ({ x: r.x - 16, y: r.y - 16, width: r.width + 32, height: r.height + 32 })) })
    await homeBox.press('Backspace')
    // Then from there with ⌘⏎ (dark), or Enter from the end (light).
    if (t === 'dark') await homeBox.press('ControlOrMeta+Enter')
    else { await homeBox.evaluate((el) => el.setSelectionRange(el.value.length, el.value.length)); await homeBox.press('Enter') }
    const got = await until(() => started()[before], 30000, 250)
    ok(flag(got, '--effort') === 'low', `${t}: the agent starts with --effort low`, got)
    ok(errors.length === 0, `${t}: Home: no page errors`, errors)
    await ctx.close()
  }
  {
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
    await p.locator('[data-tour="new-agent"]:visible, .m-acts button:has-text("New Agent"):visible').first().click()
    await p.locator('.home-more').click()
    await p.locator('.new-agent').waitFor({ timeout: 8000 })
    await p.locator('.na-mode button', { hasText: 'In a project folder' }).click()
    await p.locator('.new-agent .na-dir input').fill(dir)
    await p.locator('.new-agent textarea').fill('Why does the checkout test fail on CI sometimes?')
    const chip = p.locator('.new-agent .na-pick-btn')
    await openPicker(p, chip)
    ok(!!(await until(async () => /Suggested for tracking down a bug/.test(await words(p.locator('.mpk .mpk-says'))) && await words(chip.locator('.mpk-btn-level')) === 'High', 8000)), 'New: High, suggested for tracking down a bug', [await words(chip), await words(p.locator('.mpk .mpk-says'))])
    await p.locator('.mpk .mc-levels [data-level="xhigh"]').click()
    await p.keyboard.press('Escape')
    await shot(p, `${tag}recommended-new-light`)
    const before = started().length
    await p.locator('.new-agent button[type=submit]').click()
    const got = await until(() => started()[before], 30000, 250)
    ok(flag(got, '--effort') === 'xhigh', 'New: the agent starts with the effort picked (extra high)', got)
    // Its model menu ticks the effort it started with, among the same levels as the chip's, to change
    // it there (model-sync-ui: how).
    const mc = p.locator('.model-chip').first()
    if (await mc.waitFor({ timeout: 15000 }).then(() => true, () => false)) {
      await mc.click()
      const lv = () => p.locator('.mpk .mc-levels[aria-label="Effort"] [data-level]').evaluateAll((els) => els.map((e) => `${e.dataset.level}${e.getAttribute('aria-checked') === 'true' ? '*' : ''}`).join(' '))
      const said = await until(async () => { const x = await lv().catch(() => ''); return x === 'low medium high xhigh* max' && x }, 8000)
      ok(!!said && /Sent as \/model and \/effort/.test(await p.locator('.mpk').innerText()), "the agent's model menu ticks the effort it started with, among the levels to change it to", said || await lv().catch(() => '') || await p.locator('.mpk').innerText().catch(() => ''))
      await p.keyboard.press('Escape')
    } else ok(false, 'the new agent opens with its model chip')
    ok(errors.length === 0, 'New: no page errors', errors)
    await ctx.close()
  }
  // A phone: Home's chip fits.
  {
    // On the Agents tab, where New is.
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky', phone: true, store: { 'cc-mtab': 'agents' } })
    await p.locator('.m-acts button:has-text("New Agent"):visible').first().click({ timeout: 15000 }).catch(() => {})
    const box = p.locator('.home-box textarea')
    if (await box.waitFor({ timeout: 10000 }).then(() => true, () => false)) {
      await box.fill('Refactor the billing module across all the files that call it')
      const fits = await until(() => p.evaluate(() => { const c = document.querySelector('.home-box .home-chip-model'); if (!c) return false; const r = c.getBoundingClientRect(); return r.right <= window.innerWidth + 0.5 && c.querySelector('.mpk-btn-level')?.textContent === 'High' }), 5000)
      ok(!!fits, 'phone: Home\'s model button fits, with its effort')
      await shot(p, `${tag}recommended-home-phone`)
    } else ok(false, 'phone: Home opens')
    ok(errors.length === 0, 'phone Home: no page errors', errors)
    await ctx.close()
  }

  // A switch for it saved off from before it was part of the app: read by nothing.
  await kit.api('/settings', { trials: { 'recommended-settings': false } }, 'PATCH')
  {
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
    await openAgents(p)
    ok(!!(await until(async () => (await p.locator('.rec-starts').count()) > 0, 8000)), 'saved off from before: Settings › Agents & Models › Agents still says what Claude Code starts with')
    await p.locator('button[aria-label="Close settings"]').click()
    await p.locator('[data-tour="new-agent"]:visible, .m-acts button:has-text("New Agent"):visible').first().click()
    await p.locator('.home-box textarea').waitFor({ timeout: 10000 })
    await p.fill('.home-box textarea', 'Refactor the billing module across all the files that call it')
    ok(!!(await until(async () => (await words(p.locator('.home-box .mpk-btn-level'))) === 'High', 4000)), "and Home's button says its effort")
    ok(errors.length === 0, 'saved off: no page errors', errors)
    await ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
