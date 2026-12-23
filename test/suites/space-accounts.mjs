// An account for each space (server/spaceaccounts.js, src/components/SpaceAccounts.jsx), with two
// Claude Code accounts and a stand-in Claude Code, in the browser named by BRIDGE_TEST_BROWSER. A
// space set to Work starts what's new in it on Work however it's started (the dialog's launch, a
// fork, a restart, Resume, a routine), and a terminal there has Work's folder, so claude typed in it
// is on Work; one picked for a launch still wins, and stays through a restart. A space with none set
// goes by your default. (What Bridge AI moves by itself: model-router.) Agents already running keep theirs and are offered a restart on it, same conversation. The choice
// is kept through a restart of Bridge AI, a rename of the space, and the space closing and coming
// back. Its account removed: the space says so, nothing starts in it on another, and choosing again
// mends it. In the browser: the space's menu, its dialog, the account under its name, and the same
// on a phone.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { startKit, checks, until, browser, page, shot, ROOT, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('space-accounts')
const kit = await startKit('space-accounts')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const enc = encodeURIComponent
const fleet = () => kit.api('/fleet')
const agentOf = async (pred) => ((await fleet()).agents || []).find(pred)
const spaceOf = async (label) => ((await fleet()).workspaces || []).find((w) => w.label === label)
const fails = (p) => p.then((r) => (r?.error ? r.error : null), (e) => e.message)
const settled = (paneId) => until(async () => { const a = await agentOf((x) => x.paneId === paneId && x.sessionId && x.status !== 'working' && x.status !== 'unknown'); return a && (await kit.api(`/agents/${enc(paneId)}/transcript`).catch(() => null))?.messages?.length ? a : null }, 60000, 500)
try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const dir = path.join(kit.home, 'code', 'billing')
  fs.mkdirSync(dir, { recursive: true })
  const work = await kit.api('/accounts', { kind: 'claude', label: 'Work' })
  const side = await kit.api('/accounts', { kind: 'claude', label: 'Side' })
  const launch = (o) => kit.api('/agents/launch', { kind: 'claude', cwd: dir, prompt: 'busy 1', ...o })

  // ---------- The choice, and what starts there ----------
  const first = await launch({ label: 'Before', newSpace: 'Office' })
  const home = await launch({ label: 'Home one', newSpace: 'House' })
  await settled(first.paneId)
  const office = await spaceOf('Office'), house = await spaceOf('House')
  ok(!office.accounts && (await agentOf((a) => a.paneId === first.paneId)).accountId !== work.id, 'a space with none chosen is on your default, and says nothing about it', office)
  const set = await kit.api(`/workspaces/${enc(office.id)}/account`, { kind: 'claude', account: work.id })
  ok(set.others?.join() === first.paneId, 'choosing Work says which agents there are still on another account', set)
  ok((await spaceOf('Office')).accounts?.claude?.label === 'Work' && !(await spaceOf('House')).accounts, 'that space shows Work, the other nothing', (await spaceOf('Office')).accounts)
  const still = await agentOf((a) => a.paneId === first.paneId)
  ok(still && still.accountId !== work.id && still.offSpace, 'the agent already running keeps its account, marked as not the space\'s', still?.offSpace)
  const two = await launch({ label: 'After', workspaceId: office.id })
  ok((await settled(two.paneId))?.accountId === work.id, 'a new agent there is on Work')
  const three = await launch({ label: 'House two', workspaceId: house.id })
  ok((await settled(three.paneId))?.accountId !== work.id, 'and one in the other space isn\'t')
  const picked = await launch({ label: 'Picked', workspaceId: office.id, account: side.id })
  ok((await settled(picked.paneId))?.accountId === side.id, 'an account picked for one launch wins')
  await kit.api(`/agents/${enc(picked.paneId)}/prompt`, { text: '/crash' }).catch(() => {})
  const p2 = await until(async () => { const r = await kit.api(`/agents/${enc(picked.paneId)}/restart`, {}).catch(() => null); return r?.paneId ? r : null }, 20000, 500)
  ok((await until(() => agentOf((a) => a.paneId === p2.paneId && a.accountId), 20000))?.accountId === side.id, 'and stays through a restart of that agent')
  const forked = await kit.api(`/agents/${enc(two.paneId)}/fork`, {})
  ok((await until(() => agentOf((a) => a.paneId === forked.paneId && a.accountId), 20000))?.accountId === work.id, 'a copy of one on Work is on Work', forked)
  const copy = await kit.api(`/agents/${enc(first.paneId)}/fork`, {})
  ok((await until(() => agentOf((a) => a.paneId === copy.paneId && a.accountId), 20000))?.accountId === work.id, 'and a copy of one from before the choice is new there, so on Work too', copy)
  const sess = (await agentOf((a) => a.paneId === three.paneId)).sessionId
  await kit.api(`/tabs/${enc((await agentOf((a) => a.paneId === three.paneId)).tabId)}/close`, {})
  await until(async () => !(await agentOf((a) => a.paneId === three.paneId)), 10000)
  const res = await kit.api('/sessions/resume', { kind: 'claude', sessionId: sess, cwd: dir, label: 'Resumed', workspaceId: office.id, workspace: 'Office' })
  ok((await until(() => agentOf((a) => a.paneId === res.paneId && a.accountId), 20000))?.accountId === work.id, 'a conversation resumed into it is on Work', res)
  const missing = await fails(launch({ label: 'Gone', workspaceId: office.id, account: 'claude-nosuch' }))
  ok(/removed/.test(missing || ''), 'an account that isn\'t there is said, not swapped for another', missing)

  // ---------- A terminal there ----------
  // (What an agent typed there would run on is its folder variable: written down by the shell. No agent
  // is typed: this computer's own could be the one the shell finds.)
  let n = 0
  const typedOn = async (ws) => {
    const term = await kit.api('/agents/launch', { kind: 'shell', cwd: dir, label: 'Terminal', workspaceId: ws })
    await until(async () => /[$%>#]\s*$/m.test((await kit.api(`/agents/${enc(term.paneId)}/screen?lines=60`).catch(() => ({}))).ansi || ''), 15000, 300)
    const out = path.join(kit.home, `terminal-${++n}.txt`)
    await kit.api(`/panes/${enc(term.paneId)}/input`, { steps: [{ text: `echo "[$CLAUDE_CONFIG_DIR]" > '${out}'\r` }] })
    return until(() => { try { return fs.readFileSync(out, 'utf8').trim() || null } catch { return null } }, 15000, 300)
  }
  const tOffice = await typedOn(office.id), tHouse = await typedOn(house.id)
  ok(/^\[.*accounts.*\]$/.test(tOffice || ''), 'a terminal there has Work\'s folder, so claude typed in it runs on Work', tOffice)
  ok(tHouse === '[]', 'and in the other space, your usual login\'s', tHouse)

  // ---------- Restart on it, the same conversation ----------
  const before = await agentOf((a) => a.paneId === first.paneId)
  const moved = await kit.api(`/agents/${enc(first.paneId)}/continue`, { account: work.id })
  const now = await until(() => agentOf((a) => a.paneId === moved.paneId && a.accountId === work.id), 20000)
  ok(now?.sessionId === before.sessionId && !now.offSpace, 'the one from before, restarted on Work, has the same conversation', now && { was: before.sessionId, is: now.sessionId })

  // ---------- Kept ----------
  await kit.api(`/workspaces/${enc(office.id)}/rename`, { label: 'Head office' })
  await until(async () => (await spaceOf('Head office'))?.accounts, 5000)
  await kit.restart()
  await until(async () => (await spaceOf('Head office').catch(() => null))?.accounts, 30000)
  const back = await spaceOf('Head office')
  ok(back?.accounts?.claude?.id === work.id, 'renamed and Bridge AI restarted, the space still has Work', back)
  const four = await launch({ label: 'Later', workspaceId: back.id })
  ok((await settled(four.paneId))?.accountId === work.id, 'and what starts there is on Work')
  await kit.api(`/workspaces/${enc(house.id)}/account`, { kind: 'claude', account: side.id })
  await kit.api(`/workspaces/${enc(house.id)}/close`, {})
  await until(async () => !(await spaceOf('House')), 15000)
  const again = await launch({ label: 'House three', newSpace: 'House' })
  ok((await settled(again.paneId))?.accountId === side.id, 'a space closed and made again by its name has its account again')
  const other = await launch({ label: 'New one', newSpace: 'Garden' })
  ok((await settled(other.paneId))?.accountId !== side.id && !(await spaceOf('Garden')).accounts, 'and a new space has nobody else\'s')

  // ---------- In the browser ----------
  const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
  const ws = (name) => p.locator('.ws', { has: p.locator('.ws-label', { hasText: name }) })
  await ws('Head office').waitFor({ timeout: 20000 }).catch(async () => { await shot(p, 'sa-debug'); console.log(errors, await p.locator('body').innerText().catch(() => '')) })
  const line = ws('Head office').locator('.ws-acct')
  ok((await line.innerText().catch(() => '')).trim() === 'Work' && await ws('Garden').locator('.ws-acct').count() === 0, 'the sidebar says Work under that space, and nothing under one with none set', await line.innerText().catch(() => null))
  await shot(p, `${tag}space-accounts-sidebar-light`)
  await ws('Garden').locator('.ws-row').hover()
  await ws('Garden').locator('.ws-acts [aria-label="Garden actions"]').click()
  const item = p.locator('[role="menuitem"]', { hasText: 'Claude Code: your default' })
  ok(await item.count() === 1, 'its menu has Claude Code: your default', await p.locator('[role="menu"]').innerText().catch(() => ''))
  await item.click()
  const dlg = p.locator('.mt-dialog', { has: p.locator('.spa-body') })
  await dlg.waitFor({ timeout: 5000 })
  ok(/Accounts for Garden/.test(await dlg.innerText()) && await dlg.locator('.spa-row').count() === 4 && /Add Account/.test(await dlg.innerText()), 'the dialog lists your default and each account, with Add Account', await dlg.innerText())
  await dlg.locator('.spa-row', { hasText: 'Side' }).click()
  ok(!!(await until(async () => (await ws('Garden').locator('.ws-acct').innerText().catch(() => '')).trim() === 'Side', 8000)), 'choosing Side shows under the space')
  const off = dlg.locator('.spa-agent')
  ok(await until(async () => await off.count() === 1, 8000) && /keeps|stays on it until you restart/.test(await dlg.innerText()) && await off.locator('button', { hasText: 'Restart on Side' }).count() === 1, 'the agent already there is said to stay on its own, with Restart on Side', await dlg.innerText())
  await shot(p, `${tag}space-accounts-dialog-light`)
  const was = await agentOf((a) => a.paneId === other.paneId)
  await off.locator('button').click()
  const re = await until(() => agentOf((a) => a.sessionId === was.sessionId && a.accountId === side.id), 20000)
  ok(!!re, 'Restart on Side moves it, with its conversation', re && re.accountId)
  await p.keyboard.press('Escape')
  ok(!!(await until(async () => await dlg.count() === 0, 4000)), 'Escape closes it')
  await ws('Head office').locator('.ws-new').click()
  const na = p.locator('.modal.new-agent')
  await na.waitFor({ timeout: 5000 })
  ok(!!(await until(async () => /Work/.test(await na.locator('.acct-btn').innerText().catch(() => '')) && /account this space uses/.test(await na.innerText()), 8000)), 'New Agent from that space starts at its account', await na.innerText())
  await shot(p, `${tag}space-accounts-new-agent-light`)
  await p.keyboard.press('Escape')

  // ---------- Its account removed ----------
  await kit.api(`/accounts/${enc(work.id)}`, undefined, 'DELETE')
  const gone = await until(async () => { const w = await spaceOf('Head office'); return w?.accounts?.claude?.problem ? w : null }, 8000)
  ok(/Work, which was removed/.test(gone?.accounts.claude.problem || ''), 'Work removed: the space says so, by name', gone?.accounts)
  const no = await fails(launch({ label: 'Nope', workspaceId: back.id }))
  ok(/was removed/.test(no || '') && !(await agentOf((a) => a.tab === 'Nope')), 'nothing starts in it on another account, and it says why', no)
  ok(!!(await until(async () => /Work was removed/.test(await line.innerText().catch(() => '')), 8000)), 'the sidebar says Work was removed', await line.innerText().catch(() => ''))
  await line.click()
  await dlg.waitFor({ timeout: 5000 })
  await shot(p, `${tag}space-accounts-removed-light`)
  await dlg.locator('.spa-row', { hasText: 'Side' }).click()
  ok(!!(await until(async () => (await spaceOf('Head office')).accounts?.claude?.id === side.id, 8000)), 'choosing another there mends it')
  const five = await launch({ label: 'Mended', workspaceId: back.id })
  ok((await settled(five.paneId))?.accountId === side.id, 'and agents start there again, on that one')
  ok(errors.length === 0, 'no page errors', errors)
  await ctx.close()

  // ---------- Dark, narrow, and a phone ----------
  const dk = await page(b, kit.url, { mode: 'dark', theme: 'midnight', store: { 'cc-layout': { railW: 180, railOpen: true, dockW: 380, dockMin: false, boardH: 280, boardMin: false, sideW: 560, max: null } } })
  await dk.p.locator('.ws-acct').first().waitFor({ timeout: 20000 })
  await shot(dk.p, `${tag}space-accounts-sidebar-dark`)
  await dk.ctx.close()
  const ph = await page(b, kit.url, { phone: true })
  await ph.p.locator('.tabbar [role="tab"][data-tab="agents"]').click({ timeout: 20000 })
  await ph.p.locator('.bspace-chip', { hasText: 'Head office' }).click({ timeout: 10000 })
  const here = ph.p.locator('.bspace-here')
  ok(await here.locator('button', { hasText: 'New agent here' }).count() === 1 && /Side/.test(await here.innerText()), 'on a phone, the space picked has New agent here and its account', await here.innerText().catch(() => ''))
  await here.locator('.ws-acct').click()
  const pd = ph.p.locator('.mt-dialog', { has: ph.p.locator('.spa-body') })
  await pd.waitFor({ timeout: 5000 })
  const wide = await ph.p.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  ok(!wide, 'and its dialog fits')
  await shot(ph.p, `${tag}space-accounts-phone`)
  await pd.locator('.spa-row', { hasText: 'Your default' }).click()
  ok(!!(await until(async () => !(await spaceOf('Head office')).accounts, 8000)), 'back to your default from the phone')
  ok(ph.errors.length === 0, 'no page errors on the phone', ph.errors)
  await ph.ctx.close()

  // ---------- Restarted with its account gone ----------
  const homeTerm = await kit.api('/agents/launch', { kind: 'shell', cwd: dir, label: 'House terminal', workspaceId: (await spaceOf('House')).id })
  await kit.api(`/accounts/${enc(side.id)}`, undefined, 'DELETE')
  await kit.restart()
  const paneOf = async (id) => (await kit.api('/fleet')).tabs.flatMap((x) => x.panes).find((x) => x.paneId === id)
  const shut = await until(async () => { const x = await paneOf(homeTerm.paneId).catch(() => null); return x?.cantReopen ? x : null }, 30000)
  ok(/Side, which was removed/.test(shut?.cantReopen || ''), 'after a restart with its account removed, a terminal there says why, and isn\'t opened on your usual login', shut || await paneOf(homeTerm.paneId).catch(() => null))
  const stuck = await until(() => agentOf((x) => x.workspace === 'House' && x.cantReopen), 20000)
  ok(/Side, which was removed/.test(stuck?.cantReopen || ''), 'and so does an agent there', stuck)

  // ---------- herdr's numbers, which start again each session ----------
  // (The choices alone, no agent: two servers one after the other, on a folder of their own.)
  const own = path.join(kit.home, 'herdr-kept')
  fs.mkdirSync(own, { recursive: true })
  const inHerdr = (code) => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `
      const sa = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'spaceaccounts.js')).href)})
      sa.idsLast(false)
      ${code}
      process.exit(0)`], { encoding: 'utf8', timeout: 20000, env: { HOME: kit.home, BRIDGE_HOME: own, PATH: '/usr/bin:/bin', BRIDGE_PATH: '/usr/bin:/bin' } })
    try { return JSON.parse(r.stdout.trim().split('\n').at(-1)) } catch { return { err: r.stderr?.slice(-400), out: r.stdout } }
  }
  const h1 = inHerdr(`sa.look([{ id: 'w1', label: 'Work' }, { id: 'w2', label: 'Home' }]); sa.set({ id: 'w1', label: 'Work' }, 'claude', 'claude-default')
      sa.look([{ id: 'w1', label: 'Office' }, { id: 'w2', label: 'Home' }]); console.log(JSON.stringify([sa.of({ id: 'w1', label: 'Office' })?.claude?.id || null, sa.of({ id: 'w2', label: 'Home' })]))`)
  ok(h1[0] === 'claude-default' && h1[1] === null, 'in herdr, a space renamed while Bridge AI runs keeps its account, and no other has it', h1)
  const h2 = inHerdr(`const l = [{ id: 'w1', label: 'Home' }, { id: 'w2', label: 'Office' }]; sa.look(l); console.log(JSON.stringify(l.map((w) => { const x = sa.of(w)?.claude; return x ? [x.id, x.why] : null })))`)
  ok(h2[1]?.[0] === 'claude-default' && !h2[1][1] && h2[0] === null, 'numbered otherwise in the next session, the account goes by the name, not to the space that has the old number', h2)

} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
