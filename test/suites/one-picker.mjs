// One picker for the agent, its account, its model and its effort (src/components/picker), with stand-in
// Claude Code (two accounts), Codex and Antigravity CLI, an OpenAI key and Ollama's stand-ins, in the
// browser named by BRIDGE_TEST_BROWSER, on a computer and a phone, light and dark:
//   1  names: one for each model wherever it shows, never an id or "Default" (src/models.js)
//   2  Home: its button says what will run; the picker has each agent and account at its side, one row
//      a model, the one in use ticked, search, arrows, Enter, Esc, ⌘1 to ⌘9, favorites kept in the
//      settings, effort under the models, and what's picked is what starts
//   3  an account signed out, or an agent that isn't here: under +, set up right there
//   4  On this computer, and More open models; a model an agent can run on says Run with
//   5  adding an account from +: named, signed in step by step with no terminal shown, and picked
//   6  a field for a model alone (Settings): grouped, searched, by name, over the dialog it's in
//   7  the phone: a sheet with the same in it, every row a whole target
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startModel, startLocalModel, checks, until, sleep, browser, page, shot, solid, phoneFaults, noServiceWorker, TEST } from '../lib/harness.mjs'
import { fieldValue, openPicker, pickerLevels, pickerRows, pickerSide, pickerSides, pickModel } from '../lib/picker.mjs'
import * as names from '../../src/models.js'

const { ok, done } = checks('one-picker')

// ---------- 1: names ----------
{
  const said = { 'claude-opus-5-6': 'Opus 5.6', 'claude-sonnet-4-5-20250929': 'Sonnet 4.5', 'gpt-6.3-astra': 'GPT-6.3 Astra', 'gpt-5-mini': 'GPT-5 Mini', 'o3-pro': 'o3-pro', 'us.meta.llama4-maverick-17b-instruct-v1:0': 'Llama 4 Maverick 17B Instruct', 'us.anthropic.claude-sonnet-4-5-20250929-v1:0': 'Sonnet 4.5', 'gemini-4-neon': 'Gemini 4 Neon', 'llama3.2:3b': 'Llama 3.2 3B', 'gemma3:4b': 'Gemma 3 4B', 'gpt-oss:20b': 'GPT-OSS 20B' }
  const got = Object.fromEntries(Object.keys(said).map((id) => [id, names.modelLabel(id)]))
  ok(JSON.stringify(got) === JSON.stringify(said), 'a model\'s id read as its name, the same everywhere', got)
  ok(names.nameOfId('openai:gpt-5') === 'GPT-5' && names.chatModelName({ id: 'anthropic:claude-opus-5-5', label: 'Claude Opus 5.5' }) === 'Opus 5.5', 'with its provider before it, or the name its provider gives, too', [names.nameOfId('openai:gpt-5'), names.chatModelName({ id: 'anthropic:claude-opus-5-5', label: 'Claude Opus 5.5' })])
  const usage = names.namesFor(['claude-sonnet-4-5', 'claude-sonnet-4-5-20250929', 'gpt-5'])
  ok(usage['gpt-5'] === 'GPT-5' && usage['claude-sonnet-4-5'] === 'Sonnet 4.5 (claude-sonnet-4-5)' && usage['claude-sonnet-4-5-20250929'] === 'Sonnet 4.5 (claude-sonnet-4-5-20250929)', 'side by side in Usage: two that share a name say which is which', usage)
  // Claude Code's "opus" and the model it stands for: one row, found by either.
  const rows = names.agentRows('claude', { models: ['opus', 'claude-opus-5-6', 'claude-opus-5-5', 'sonnet'], labels: {}, stands: { opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6', default: 'claude-opus-5-6' } })
  ok(rows.map((r) => r.name).join('|') === 'Opus 5.6|Opus 5.5|Sonnet 5.6' && names.rowOf(rows, 'opus') === names.rowOf(rows, 'claude-opus-5-6'), 'an alias and the model it stands for are one row', rows)
}

const model = await startModel('one-picker')
const ollama = await startLocalModel('one-picker', 'ollama', [{ name: 'gemma3:4b', context: 32768, loaded: 32768, thinks: false, params: '4B' }])
const kit = await startKit('one-picker', { env: { CLAUDE_STAND_IN: 'fresh', OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1`, OLLAMA_HOST: ollama.url, LM_STUDIO_BASE_URL: 'http://127.0.0.1:9/v1' } })
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
kit.program('codex', fs.readFileSync(path.join(TEST, 'stand-ins', 'codex.cjs'), 'utf8'))
fs.mkdirSync(path.join(kit.home, '.codex'), { recursive: true })
fs.writeFileSync(path.join(kit.home, '.codex', 'auth.json'), JSON.stringify({ tokens: { id_token: 'stand-in' } }))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const LOOKS = [{ mode: 'light', theme: 'sky' }, { mode: 'dark', theme: 'midnight' }]
const started = () => { try { return fs.readFileSync(path.join(kit.home, 'claude-started.log'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const flag = (args, f) => { const i = (args || []).indexOf(f); return i >= 0 ? args[i + 1] : null }
const words = (l) => l.evaluate((e) => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => '')
const LONG = 'The storefront team, shared by everyone who works on the checkout and its invoices'
// A name no one should have to read: an id, or "Default".
const RAW = /\b(claude|gpt|gemini|gemma\d?|llama)[-:]?[\d.]*[-:][a-z\d]|^Default$/

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  await kit.api('/accounts/claude-default', { label: 'Work' }, 'PATCH')
  const personal = await kit.api('/accounts', { kind: 'claude', label: 'Personal' })
  const signedIn = (id) => { const d = path.join(kit.data, 'accounts', id); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, '.credentials.json'), '{}') }
  signedIn(personal.id)
  const dir = path.join(kit.home, 'storefront')
  fs.mkdirSync(dir, { recursive: true })
  await kit.api('/projects', { path: dir })
  const home = async (p) => {
    await p.locator('[data-tour="new-agent"]:visible, .m-acts button:has-text("New Agent"):visible').first().click({ timeout: 20000 })
    await p.locator('.home-box textarea').waitFor({ timeout: 10000 })
    return p.locator('.home-chips .home-chip-model')
  }

  for (const look of LOOKS) {
    const t = look.mode
    const { ctx, p, errors } = await page(b, kit.url, look)
    const btn = await home(p)
    // ---------- 2 ----------
    const says = await until(async () => { const x = await words(btn); return /Opus/.test(x) && /Work/.test(x) && x }, 15000) || await words(btn)
    ok(/^Opus \d/.test(await words(btn.locator('.mpk-btn-name'))) && await words(btn.locator('.mpk-btn-acct')) === 'Work' && !/Default/.test(says) && await btn.locator('.pv-tile, svg, img').count() > 0, `${t}: Home's button says what will run: the agent's icon, the model by its real name, the account as there are two`, says)
    await openPicker(p, btn)
    ok(await solid(p, '.mpk'), `${t}: the picker is solid`)
    const sides = await until(async () => { const x = await pickerSides(p); return x.length >= 7 && x }, 8000) || await pickerSides(p)
    const claudes = sides.filter((x) => /^Claude Code/.test(x.name))
    ok(claudes.map((x) => x.name).join('|') === 'Claude Code, Work|Claude Code, Personal' && claudes.map((x) => x.letter).join('') === 'WP' && sides[0].name === 'Favorites' && sides.at(-1).name === 'Add' && ['Codex', 'Any model', 'On this computer'].every((n) => sides.some((x) => x.name === n)), `${t}: at its side Favorites, each agent, each account of it with its own letter and name, Any model, On this computer and Add`, sides)
    const rows = await until(async () => { const x = await pickerRows(p); return x.length >= 3 && x }, 8000) || await pickerRows(p)
    ok(rows.length === new Set(rows.map((x) => x.name)).size && !rows.some((x) => RAW.test(x.name)) && rows.filter((x) => x.on).length === 1 && says.startsWith(rows.find((x) => x.on).name), `${t}: one row a model, by name, the one it would run ticked`, rows)
    ok((await pickerLevels(p)).length === 5, `${t}: its effort is a row under the models`, await pickerLevels(p))
    await sleep(200)
    await shot(p, `${tag}one-picker-home-${t}`)
    if (t === 'light') {
      const box = p.locator('.mpk-search input')
      ok(await box.evaluate((e) => e === document.activeElement), 'typing goes to its search at once')
      await p.keyboard.type('son')
      const hits = await until(async () => { const x = await pickerRows(p); return x.every((r) => /Son/i.test(r.name)) && x }, 4000) || await pickerRows(p)
      ok(hits.length >= 1 && hits.every((r) => /Son/i.test(r.name)), 'search: only the models with it in their name', hits)
      await p.keyboard.press('Escape')
      ok(await box.inputValue() === '' && await p.locator('.mpk').count() === 1, 'Esc clears the search first')
      await p.keyboard.press('ArrowDown')
      const under = await p.locator('.mpk-row.at .mpk-name').innerText()
      await p.keyboard.press('Enter')
      ok(!!(await until(async () => !(await p.locator('.mpk').count()) && (await words(btn.locator('.mpk-btn-name'))) === under, 4000)), 'the arrows and Enter pick, and the button says it', [under, await words(btn)])
      await openPicker(p, btn)
      const second = (await pickerRows(p))[1]
      await p.keyboard.press('ControlOrMeta+2')
      ok(!!(await until(async () => (await words(btn.locator('.mpk-btn-name'))) === second.name, 4000)), '⌘2 picks the second', [second.name, await words(btn)])
      // A favorite, kept where a phone finds it too.
      await openPicker(p, btn)
      const son = p.locator('.mpk-row', { has: p.locator('.mpk-name', { hasText: /^Sonnet/ }) }).first()
      const sonName = await son.locator('.mpk-name').innerText()
      await son.hover()
      await son.locator('.mpk-star').click()
      await pickerSide(p, 'favorites')
      const favs = await pickerRows(p)
      ok(favs.length === 1 && favs[0].name === sonName && /Claude Code/.test(favs[0].sub) && !!(await until(async () => (await kit.api('/settings')).user.favoriteModels?.length === 1, 4000)), 'starred: in Favorites, saying which agent, and kept in the settings', favs)
      await shot(p, `${tag}one-picker-favorites-${t}`)
      // Another account, another effort: what starts is what it said.
      await pickerSide(p, 'Claude Code, Personal')
      const opus = p.locator('.mpk-item', { has: p.locator('.mpk-name', { hasText: /^Opus/ }) }).first()
      const opusName = await opus.locator('.mpk-name').innerText()
      await opus.click()
      ok(!!(await until(async () => (await words(btn.locator('.mpk-btn-acct'))) === 'Personal', 4000)), 'the other account\'s models picked from its own icon: the button says Personal', await words(btn))
      await openPicker(p, btn)
      await p.locator('.mpk .mc-levels [data-level="low"]').click()
      ok(!!(await until(async () => (await words(btn.locator('.mpk-btn-level'))) === 'Low', 4000)), 'an effort picked under the models: the button says it')
      await p.keyboard.press('Escape')
      ok(!!(await until(async () => await btn.evaluate((e) => e === document.activeElement), 3000)), 'Esc closes it, back on the button')
      const before = started().length
      await p.fill('.home-box textarea', 'Tidy the invoices')
      await p.keyboard.press('Enter')
      const got = await until(() => started()[before], 30000, 250)
      const at = await until(async () => (await kit.api('/fleet')).agents.find((a) => a.kind === 'claude' && a.accountId === personal.id), 30000, 500)
      ok(names.modelLabel(flag(got, '--model')) === opusName && flag(got, '--effort') === 'low' && !!at, 'and that model, effort and account are what starts', { got, account: at?.accountId })
    }
    ok(errors.length === 0, `${t}: no page errors`, errors)
    await ctx.close()
  }

  // Opened before the agents and accounts have answered: it goes to the one it will start on, with its
  // effort, once they have, and stays with one picked meanwhile.
  for (const [what, slowKinds, slowQuota, early] of [['the agents late', 2500, 0, null], ['the accounts late', 0, 2500, null], ['the accounts late, another agent picked meanwhile', 0, 2500, 'codex']]) {
    const late = (ms) => async (r) => { await sleep(ms); await r.continue().catch(() => {}) }
    const { ctx, p, errors } = await page(b, kit.url, { ...LOOKS[0], before: async (c) => {
      await noServiceWorker(c)
      if (slowKinds) await c.route(/\/api\/agent-kinds(\?|$)/, late(slowKinds))
      if (slowQuota) await c.route(/\/api\/quota(\?|$)/, late(slowQuota))
    } })
    const btn = await home(p)
    await openPicker(p, btn)
    if (early) await pickerSide(p, early)
    await until(async () => (await pickerSides(p)).filter((x) => /^Claude Code/.test(x.name)).length === 2, 10000)
    const want = early ? /^Codex/ : /^Claude Code, Work/
    const on = await until(async () => { const x = (await pickerSides(p)).find((y) => y.on); return x && want.test(x.name) && x }, 4000) || (await pickerSides(p)).find((y) => y.on)
    ok(want.test(on?.name || '') && (early || (await pickerLevels(p)).length === 5), `opened with ${what}: ${early ? 'it stays there' : 'at the agent and account it will start on, with its effort'}`, { on, levels: await pickerLevels(p) })
    ok(errors.length === 0, `opened with ${what}: no page errors`, errors)
    await ctx.close()
  }

  // An account added somewhere else (your phone, another window) while this one was open.
  {
    const { ctx, p, errors } = await page(b, kit.url, LOOKS[0])
    const btn = await home(p)
    await openPicker(p, btn)
    const codexes = async () => (await pickerSides(p)).filter((x) => /^Codex/.test(x.name)).map((x) => x.name)
    await until(async () => (await codexes()).length === 1 && (await pickerRows(p)).length >= 3, 8000)
    const one = await codexes()
    await p.keyboard.press('Escape')
    const added = await kit.api('/accounts', { kind: 'codex', label: 'Studio' })
    await openPicker(p, btn)
    const two = await until(async () => { const x = await codexes(); return x.length === 2 && x }, 8000) || await codexes()
    ok(one.length === 1 && two.length === 2 && two.some((x) => /Studio/.test(x)), 'an account added somewhere else is there the next time it opens', { one, two })
    await kit.api(`/accounts/${added.id}`, undefined, 'DELETE').catch(() => {})
    ok(errors.length === 0, 'an account added somewhere else: no page errors', errors)
    await ctx.close()
  }

  // ---------- 3 and 4 ----------
  {
    fs.rmSync(path.join(kit.data, 'accounts', personal.id, '.credentials.json'), { force: true })
    fs.writeFileSync(path.join(kit.data, 'accounts', personal.id, 'stand-in-signed-out'), '')
    // (A model an agent can run on: none has it yet, so its answer says so.)
    const { ctx, p, errors } = await page(b, kit.url, { ...LOOKS[0], before: async (c) => {
      await noServiceWorker(c)
      await c.route(/\/api\/chat\/models(\?|$)/, async (r) => { const x = await r.fetch(); const j = await x.json(); await r.fulfill({ json: { ...j, models: j.models.map((m) => (m.id === 'ollama:gemma3:4b' ? { ...m, agents: ['claude', 'codex'] } : m)) } }) })
      await c.route(/\/api\/quota(\?|$)/, async (r) => { const x = await r.fetch(); const j = await x.json(); for (const g of j.accounts || []) for (const a of g.accounts) if (a.id === personal.id) a.signedIn = false; await r.fulfill({ json: j }) })
    } })
    const btn = await home(p)
    await openPicker(p, btn)
    ok(!!(await until(async () => { const x = await pickerSides(p); return x.length > 2 && !x.some((y) => /Personal/.test(y.name)) }, 10000)), 'an account signed out isn\'t down the side: only what can be used now is', await pickerSides(p))
    await pickerSide(p, 'add')
    const wait = p.locator('.mpk [data-waiting]', { hasText: 'Personal' })
    ok(/^\s*Sign in to Claude Code, Personal\s*$/.test(await wait.innerText()), 'it waits under +, to sign in to', await p.locator('.mpk-main').innerText())
    await wait.click()
    ok(!!(await until(async () => await p.locator('.mpk .as-signin[data-signin="claude"]').count() === 1, 8000)) && /Sign in/.test(await p.locator('.mpk-main').innerText()), 'picked: its sign-in, right there', await p.locator('.mpk-main').innerText())
    await shot(p, `${tag}one-picker-signed-out`)
    await pickerSide(p, 'local')
    const here = await until(async () => { const x = await pickerRows(p); return x.length && x }, 8000) || []
    ok(here.length === 1 && here[0].name === 'Gemma 3 4B' && /More open models/.test(await p.locator('.mpk-more').innerText()) && /What you ask stays here/.test(await p.locator('.mpk-foot').innerText()), 'On this computer: the models here by name, that what you ask stays here, and More open models', here)
    await p.locator('.mpk [data-model="ollama:gemma3:4b"]').click()
    ok(!!(await until(async () => (await words(btn.locator('.mpk-btn-name'))) === 'Gemma 3 4B', 4000)), 'picked: the button says it', await words(btn))
    await openPicker(p, btn)
    ok((await pickerLevels(p, 'Run with')).join(' ') === 'chat+ claude codex', 'one an agent can run on: Run with, Bridge AI or that agent', await pickerLevels(p, 'Run with'))
    await p.locator('.mpk .mc-levels[aria-label="Run with"] [data-level="claude"]').click()
    ok(!!(await until(async () => (await pickerLevels(p, 'Run with')).includes('claude+'), 4000)) && (await words(btn.locator('.mpk-btn-name'))) === 'Gemma 3 4B', 'with Claude Code: the same model, in Claude Code', [await words(btn), await pickerLevels(p, 'Run with')])
    await sleep(300)
    await shot(p, `${tag}one-picker-run-with`)
    await p.locator('.mpk-more button', { hasText: 'More open models' }).click()
    ok(!!(await until(async () => await p.locator('.om [data-om-model]').count() > 0, 10000)) && !(await p.locator('.mpk').count()), 'More open models opens Open Models')
    ok(errors.length === 0, 'signed out, on this computer: no page errors', errors)
    await ctx.close()
  }

  // ---------- 5 ----------
  {
    fs.writeFileSync(path.join(kit.home, 'claude-login.json'), '{}') // (its sign-in waits for the browser)
    const { ctx, p, errors } = await page(b, kit.url, { ...LOOKS[1], before: async (c) => {
      await noServiceWorker(c)
      // (A new account's folder: the stand-in takes one it knows nothing of for signed in.)
      await c.route(/\/api\/accounts$/, async (r) => {
        const x = await r.fetch()
        const j = await x.json()
        if (r.request().method() === 'POST' && j.id) { const d = path.join(kit.data, 'accounts', j.id); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'stand-in-signed-out'), '') }
        await r.fulfill({ response: x, json: j })
      })
    } })
    const btn = await home(p)
    await openPicker(p, btn)
    await pickerSide(p, 'add')
    const adds = await p.locator('.mpk-adds').innerText()
    ok(/Another Claude Code account/.test(adds) && /Another Codex account/.test(adds) && /Another agent/.test(adds) && /An API key or a cloud/.test(adds) && /An open model, on this computer/.test(adds), '+ : another account, another agent, a key or a cloud, an open model', adds)
    await p.locator('.mpk-add', { hasText: 'Another Claude Code account' }).click()
    const dlg = p.locator('.modal.add-acct')
    await dlg.waitFor({ timeout: 5000 })
    ok(!(await p.locator('.mpk').count()), 'it opens the dialog, and the picker goes')
    await dlg.locator('input').first().fill('Client')
    await sleep(300)
    await shot(p, `${tag}one-picker-add-name`)
    await dlg.locator('button[type="submit"]').click()
    const steps = await until(async () => { const x = await dlg.innerText(); return /Named Client/.test(x) && /Paste the code/.test(x) && x }, 20000)
    ok(!!steps && !(await dlg.locator('pre, .as-term, .xterm').count()), 'named, then its sign-in step by step, with no terminal shown', steps || await dlg.innerText())
    await sleep(400)
    await shot(p, `${tag}one-picker-add-signin`)
    // The browser coming back, as Claude's page sends it.
    const port = await until(() => { try { return fs.readFileSync(path.join(kit.home, 'claude-login-port.txt'), 'utf8').trim() } catch { return null } }, 15000)
    await fetch(`http://127.0.0.1:${port}/callback?code=x`).catch(() => {})
    ok(!!(await until(async () => /Signed in as Client/.test(await dlg.innerText()), 30000)), 'signed in: said by its name', await dlg.innerText())
    await shot(p, `${tag}one-picker-add-done`)
    await dlg.locator('button', { hasText: 'Done' }).click()
    ok(!!(await until(async () => (await words(btn.locator('.mpk-btn-acct'))) === 'Client', 8000)), 'and Home\'s next one starts on it', await words(btn))
    // Cancelled part way: the account made for it goes too.
    fs.rmSync(path.join(kit.home, 'claude-login-port.txt'), { force: true })
    await openPicker(p, btn)
    await pickerSide(p, 'add')
    await p.locator('.mpk-add', { hasText: 'Another Claude Code account' }).click()
    await dlg.locator('input').first().fill('Half')
    await dlg.locator('button[type="submit"]').click()
    await until(async () => /Named Half/.test(await dlg.innerText()), 15000)
    await dlg.locator('.modal-foot button', { hasText: 'Cancel' }).click()
    ok(!!(await until(async () => !(await dlg.count()) && !(await kit.api('/accounts')).find((g) => g.kind === 'claude').accounts.some((a) => a.label === 'Half'), 10000)), 'cancelled part way: no account left behind')
    ok(errors.length === 0, 'adding an account: no page errors', errors)
    await ctx.close()
    fs.rmSync(path.join(kit.home, 'claude-login.json'), { force: true })
  }

  // ---------- 6 ----------
  {
    await kit.api('/accounts/claude-default', { label: LONG.slice(0, 40) }, 'PATCH')
    const { ctx, p, errors } = await page(b, kit.url, LOOKS[0])
    await p.waitForSelector('.app')
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'default-model' } })))
    const field = p.locator('[data-setting="default-model"] .ms-btn')
    await field.waitFor({ timeout: 15000 })
    ok(!!(await until(async () => /^Opus \d/.test((await field.innerText()).trim()), 10000)), 'Settings: the default model by the name of what it stands for, not "Default" or empty', await field.innerText())
    await openPicker(p, field)
    const rows = await pickerRows(p)
    ok(/own default$/.test(rows[0].name) && /now$/.test(rows[0].sub) && rows[0].on && !rows.some((x) => RAW.test(x.name)) && !(await p.locator('.mpk-side').count()), 'its list: Claude Code\'s own default, saying which that is now, then its models, with no column of agents', rows)
    ok(await p.evaluate(() => { const a = document.querySelector('.mpk').getBoundingClientRect(), m = document.querySelector('.modal.settings').getBoundingClientRect(); return a.right <= m.right + 1 && document.elementFromPoint(a.left + a.width / 2, a.top + 20)?.closest('.mpk') != null }), 'over the settings it opened from, within them')
    await p.keyboard.press('Escape')
    ok(!(await p.locator('.mpk').count()) && await p.locator('.modal.settings').count() === 1, 'Esc closes the list, not Settings')
    const son = rows.find((x) => /^Sonnet/.test(x.name))
    await pickModel(p, field, son.id, { search: 'sonnet' })
    ok(!!(await until(async () => (await field.innerText()).trim() === son.name && await fieldValue(field) === son.id, 5000)) && !!(await until(async () => (await kit.api('/settings')).user.agents?.claude?.model === son.id, 5000)), 'searched and picked: saved, and said by its name', [await field.innerText(), await fieldValue(field)])
    ok(errors.length === 0, 'Settings: no page errors', errors)
    await ctx.close()
  }

  // ---------- 7 ----------
  for (const look of LOOKS) {
    const { ctx, p, errors } = await page(b, kit.url, { ...look, phone: true, store: { 'cc-mtab': 'agents' } })
    const btn = await home(p)
    await openPicker(p, btn)
    await until(async () => (await pickerRows(p)).length >= 3, 8000)
    await p.waitForTimeout(300)
    const at = await p.evaluate(() => { const r = document.querySelector('.mpk').getBoundingClientRect(); return { sheet: document.querySelector('.mpk').classList.contains('sheet'), left: r.left, right: innerWidth - r.right, bottom: innerHeight - r.bottom, small: [...document.querySelectorAll('.mpk-item, .mpk-tab, .mpk .mc-lvl')].filter((e) => e.getBoundingClientRect().height < 40).length } })
    ok(at.sheet && Math.abs(at.left) <= 1 && Math.abs(at.right) <= 1 && Math.abs(at.bottom) <= 1 && !at.small, `phone ${look.mode}: a sheet from the bottom, each row, icon and level a whole target`, at)
    const f = await phoneFaults(p, '.mpk')
    ok(!Object.keys(f).length, `phone ${look.mode}: nothing in it wider than the screen, cut off or too small, an account's long name in it`, f)
    ok((await pickerSides(p)).some((x) => x.name === 'Favorites') && !(await p.locator('.mpk-key').count()), `phone ${look.mode}: the same column, and no keys for a keyboard it hasn't`)
    await shot(p, `${tag}one-picker-phone-${look.mode}`)
    ok(errors.length === 0, `phone ${look.mode}: no page errors`, errors)
    await ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-2000))
} finally {
  await b.close()
  kit.stop()
  model.stop()
  ollama.stop()
}
process.exit(done().fail ? 1 : 0)
