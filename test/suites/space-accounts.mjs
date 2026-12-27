// An account for each space (server/spaceaccounts.js, src/components/SpaceAccounts.jsx), with two
// Claude Code accounts and a stand-in Claude Code, in the browser named by BRIDGE_TEST_BROWSER. A
// space set to Work starts what's new in it on Work however it's started (the dialog's launch, a
// fork, a restart, Resume, a routine), and a terminal there has Work's folder, so claude typed in it
// is on Work; one picked for a launch still wins, and stays through a restart. A space with none set
// goes by your default. (What Bridge AI moves by itself: model-router.) AI Assist about a file of an agent's
// there, and a second opinion asked from there, run on Work too, and at its limit say so rather than
// go to another. Agents already running keep theirs and are offered a restart on it, same conversation. The choice
// is kept through a restart of Bridge AI, a rename of the space, and the space closing and coming
// back. Its account removed: the space says so, nothing starts in it on another, and choosing again
// mends it. In the browser: the space's menu, its dialog, the account under its name, and the same
// on a phone.
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { startKit, startModel, checks, until, browser, page, shot, ROOT, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('space-accounts')
const kit = await startKit('space-accounts')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const model = await startModel('space-accounts')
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
  // Picked by hand where the space has none chosen: it stays through a restart as well.
  const byHand = await launch({ label: 'By hand', workspaceId: house.id, account: side.id })
  await settled(byHand.paneId)
  await kit.api(`/workspaces/${enc(house.id)}/account`, { kind: 'claude', account: work.id })
  await kit.api(`/agents/${enc(byHand.paneId)}/prompt`, { text: '/crash' }).catch(() => {})
  const bh = await until(async () => { const r = await kit.api(`/agents/${enc(byHand.paneId)}/restart`, {}).catch(() => null); return r?.paneId ? r : null }, 20000, 500)
  const bhAgent = await until(() => agentOf((a) => a.paneId === bh.paneId && a.accountId), 20000)
  ok(bhAgent?.accountId === side.id, 'an account picked for an agent in a space with none chosen is kept when it restarts, though one was chosen for the space since', bhAgent?.accountId)
  await kit.api(`/workspaces/${enc(house.id)}/account`, { kind: 'claude', account: null })
  await kit.api(`/tabs/${enc((await agentOf((a) => a.paneId === bh.paneId)).tabId)}/close`, {})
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
  // (No terminal of a test finds this computer's own Claude Code, a stand-in there or not.)
  fs.renameSync(path.join(kit.bin, 'claude'), path.join(kit.bin, 'claude-away'))
  const finds = await until(async () => {
    const term = await kit.api('/agents/launch', { kind: 'shell', cwd: dir, label: 'Finds', workspaceId: house.id })
    await until(async () => /[$%>#]\s*$/m.test((await kit.api(`/agents/${enc(term.paneId)}/screen?lines=60`).catch(() => ({}))).ansi || ''), 15000, 300)
    const out = path.join(kit.home, 'finds.txt')
    await kit.api(`/panes/${enc(term.paneId)}/input`, { steps: [{ text: `{ command -v claude || echo none; command -v codex || echo none; echo "$PATH"; } > '${out}'\r` }] })
    return until(() => { try { const l = fs.readFileSync(out, 'utf8').trim().split('\n'); return l.length > 2 ? l : null } catch { return null } }, 15000, 300)
  }, 20000)
  fs.renameSync(path.join(kit.bin, 'claude-away'), path.join(kit.bin, 'claude'))
  ok(finds?.[0] === 'none' && finds[1] === 'none' && !/homebrew|local/.test(finds[2]), 'a test\'s terminal finds no agent but the kit\'s: with its stand-in away, none', finds)
  const houseTerm = await kit.api('/agents/launch', { kind: 'shell', cwd: dir, label: 'House terminal', workspaceId: house.id })
  three.houseTerm = houseTerm.paneId
  await until(async () => /[$%>#]\s*$/m.test((await kit.api(`/agents/${enc(houseTerm.paneId)}/screen?lines=60`).catch(() => ({}))).ansi || ''), 15000, 300)
  const which0 = path.join(kit.home, 'pane.txt')
  await kit.api(`/panes/${enc(houseTerm.paneId)}/input`, { steps: [{ text: `echo "[$BRIDGE_PANE]" > '${which0}'\r` }] })
  const says = await until(() => { try { return fs.readFileSync(which0, 'utf8').trim() || null } catch { return null } }, 15000, 300)
  ok(says === `[${houseTerm.paneId}]`, 'what runs in a terminal can say which it is (bridge ask)', says)
  const tOffice = await typedOn(office.id), tHouse = await typedOn(house.id)
  ok(/^\[.*accounts.*\]$/.test(tOffice || ''), 'a terminal there has Work\'s folder, so claude typed in it runs on Work', tOffice)
  ok(tHouse === '[]', 'and in the other space, your usual login\'s', tHouse)

  // ---------- What AI Assist writes about its work ----------
  const printed = () => { try { return fs.readFileSync(path.join(kit.home, 'claude-print.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) } catch { return [] } }
  const ranOn = async (p, body) => { const n0 = printed().length; const why = await fails(kit.api(p, body)); return { dirs: [...new Set(printed().slice(n0).map((x) => x.dir))], why } }
  const onWork = (r) => r.dirs.length === 1 && r.dirs[0]?.endsWith(work.id)
  fs.writeFileSync(path.join(dir, 'plan.md'), 'The plan')
  const mine = { root: two.paneId, path: 'plan.md', model: 'cli:claude' }
  for (const [what, p, body] of [
    ['Studio\'s rewrite', '/studio/rewrite', { ...mine, text: 'The plan', instruction: 'Shorter' }],
    ['@bridge in a document\'s comment', '/studio/comment-assist', { ...mine, text: 'The plan', request: 'Shorter' }],
    ['@bridge in a deck\'s comment', '/studio/deck/comment', { ...mine, text: '# Plan', request: 'Shorter' }],
    ['a deck made from its file', '/studio/deck/ai', { root: 'studio', path: 'new.pptx', from: { root: two.paneId, path: 'plan.md' }, mode: 'deck', prompt: 'A deck', model: 'cli:claude' }],
    ['a sheet\'s AI Assist', '/studio/sheet/ai', { ...mine, path: 'plan.xlsx', instruction: 'Add a total', selection: 'a' }],
    ['a second opinion asked from it', '/consult', { who: 'claude', via: 'cli', prompt: 'Is it sound?', pane: two.paneId }],
  ]) { const r = await ranOn(p, body); ok(onWork(r), `${what} runs on the space's account`, r) }
  const plain = await ranOn('/consult', { who: 'claude', via: 'cli', prompt: 'What day is it?' })
  ok(plain.dirs.length === 1 && plain.dirs[0] === null, 'one that nothing ties to a space runs on your default', plain)
  // (Its folder, from its files: at a usage limit too.)
  const workDir = printed().map((x) => x.dir).find((d) => d?.endsWith(work.id))
  if (workDir) fs.writeFileSync(path.join(workDir, 'stand-in-limit'), '')
  const atLimit = await ranOn('/studio/rewrite', { ...mine, text: 'The plan', instruction: 'Shorter' })
  ok(onWork(atLimit) && /limit/.test(atLimit.why || '') && /stays on Work/.test(atLimit.why || ''), 'and at Work\'s usage limit it says so, and goes to no other', atLimit)
  if (workDir) fs.rmSync(path.join(workDir, 'stand-in-limit'), { force: true })
  // By the folder, when that's all there is (`bridge ask`): two spaces there with different accounts,
  // and it's asked which.
  await kit.api(`/workspaces/${enc(house.id)}/account`, { kind: 'claude', account: side.id })
  const either = await ranOn('/consult', { who: 'claude', via: 'cli', prompt: 'Here?', cwd: dir })
  ok(!either.dirs.length && /different Claude Code accounts/.test(either.why || ''), 'a folder open in two spaces with different accounts is said, not guessed', either)
  await kit.api(`/workspaces/${enc(house.id)}/account`, { kind: 'claude', account: null })
  // One of them on your default counts as an account too; asked from an agent or a terminal, its own
  // space says which (`bridge ask`, as an agent runs it).
  const mixed = await ranOn('/consult', { who: 'claude', via: 'cli', prompt: 'Here now?', cwd: dir })
  ok(!mixed.dirs.length && /Work and your default/.test(mixed.why || ''), 'open in one on Work and one with none chosen, it isn\'t Work\'s by itself: said, not guessed', mixed)
  const asks = async (pane) => {
    const n0 = printed().length
    const env = { ...process.env, HOME: kit.home, BRIDGE_HOME: kit.data, BRIDGE_URL: kit.url, HERDR_PANE_ID: '', BRIDGE_PANE: pane }
    const said = await new Promise((resolve) => { let o = ''; const c = spawn(process.execPath, [path.join(ROOT, 'chief', 'bin', 'bridge'), 'ask', '--via', 'cli', 'claude', 'Is it sound?'], { cwd: dir, env }); c.stdout.on('data', (d) => { o += d }); c.stderr.on('data', (d) => { o += d }); c.on('close', () => resolve(o)); setTimeout(() => c.kill(), 30000).unref() })
    return { dirs: [...new Set(printed().slice(n0).map((x) => x.dir))], said: said.slice(0, 300) }
  }
  const askHouse = await asks(three.houseTerm), askOffice = await asks(two.paneId)
  ok(askHouse.dirs.length === 1 && askHouse.dirs[0] === null, 'bridge ask from the space with none chosen runs on your default, though its folder is open on Work too', askHouse)
  ok(onWork(askOffice), 'and from the one on Work, on Work', askOffice)
  await kit.api(`/workspaces/${enc(office.id)}/account`, { kind: 'claude', account: null })
  const none = await ranOn('/consult', { who: 'claude', via: 'cli', prompt: 'Here at all?', cwd: dir })
  ok(none.dirs.length === 1 && none.dirs[0] === null, 'with none chosen for any space, a folder open in two is asked about as ever', none)
  await kit.api(`/workspaces/${enc(office.id)}/account`, { kind: 'claude', account: work.id })

  // ---------- A whiteboard drawn from its work ----------
  await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  const { id: board } = await kit.api('/boards', { title: 'From Office' })
  await kit.api('/boards/draw', { board, prompt: 'a local web app', kind: 'architecture', model: 'openai:gpt-5', from: { agent: two.paneId } })
  const scene = { shapes: [{ id: 'a', text: 'API' }] }
  const on = { board, model: 'cli:claude', scene }
  for (const [what, p, body] of [['Change it', '/boards/change', { ...on, prompt: 'add a cache' }], ['@bridge in its comments', '/boards/comment', { ...on, request: 'add a cache' }], ['a question about it', '/boards/ask', { ...on, prompt: 'What is this?' }]]) {
    const r = await ranOn(p, body); ok(onWork(r), `a whiteboard drawn from an agent on Work: ${what} runs on Work`, r)
  }
  const moved0 = await kit.api(`/boards/${enc(board)}`, { title: 'Office plan' }, 'PATCH')
  const renamed = await ranOn('/boards/change', { ...on, board: moved0.id, prompt: 'add a queue' })
  ok(moved0.id !== board && onWork(renamed), 'renamed too', { moved0, renamed })
  const { id: made } = await kit.api('/boards', { title: 'Made by an agent', source: { kind: 'mermaid', text: 'graph TD; A-->B' }, from: { agent: two.paneId } })
  const byAgent = await ranOn('/boards/change', { ...on, board: made, prompt: 'add a queue' })
  ok(onWork(byAgent), 'and one an agent on Work made, or opened from its chat', byAgent)
  // Its space closed and made again by its name, as a restart of its only agent or Resume does: another
  // number, the same space. A board, and a document opened from the agent, go on with it.
  const depotDir = path.join(kit.home, 'code', 'depot')
  fs.mkdirSync(depotDir, { recursive: true })
  fs.writeFileSync(path.join(depotDir, 'plan.md'), 'The plan')
  const dep = await launch({ label: 'Depot one', cwd: depotDir, newSpace: 'Depot' })
  await settled(dep.paneId)
  const depot = await spaceOf('Depot')
  await kit.api(`/workspaces/${enc(depot.id)}/account`, { kind: 'claude', account: work.id })
  const { id: depBoard } = await kit.api('/boards', { title: 'Depot board', source: { kind: 'mermaid', text: 'graph TD; A-->B' }, from: { agent: dep.paneId } })
  const onBoard = () => ranOn('/boards/ask', { ...on, board: depBoard, prompt: 'What is this?' })
  await kit.api(`/agents/${enc(dep.paneId)}/prompt`, { text: '/crash' }).catch(() => {})
  const dep2 = await until(async () => { const r = await kit.api(`/agents/${enc(dep.paneId)}/restart`, {}).catch(() => null); return r?.paneId ? r : null }, 20000, 500)
  await settled(dep2.paneId)
  const depot2 = await spaceOf('Depot')
  const r1 = await onBoard()
  ok(depot2.id !== depot.id && onWork(r1), 'a board from a space whose only agent was restarted is still that space\'s, on Work', { was: depot.id, is: depot2.id, r1 })
  const doc1 = await ranOn('/studio/rewrite', { root: dep.paneId, path: 'plan.md', model: 'cli:claude', text: 'The plan', instruction: 'Shorter' })
  ok(onWork(doc1), 'and a document opened from that agent before', doc1)
  const again1 = async (name) => {
    await kit.api(`/workspaces/${enc((await spaceOf(name)).id)}/close`, {})
    await until(async () => !(await spaceOf(name)), 15000)
    return launch({ label: 'Depot again', cwd: depotDir, newSpace: name })
  }
  await settled((await again1('Depot')).paneId)
  const r2 = await onBoard()
  ok(onWork(r2), 'closed and made again: Work', r2)
  const routine = await kit.api('/routines', { name: 'Depot check', command: 'look', cwd: depotDir, workspace: 'Depot' })
  await kit.api(`/workspaces/${enc((await spaceOf('Depot')).id)}/rename`, { label: 'Depot 2' })
  const follows = JSON.stringify(await kit.api('/routines'))
  ok(/"workspace":"Depot 2"/.test(follows) && !/"workspace":"Depot"/.test(follows), 'a routine that starts in it follows its new name', { routine, follows: follows.slice(0, 200) })
  await settled((await again1('Depot 2')).paneId)
  const r3 = await onBoard()
  ok(onWork(r3), 'renamed, then closed and made again: Work', r3)
  // Two of that name now, on different accounts: said.
  await kit.api('/agents/launch', { kind: 'shell', cwd: depotDir, label: 'Other depot', newSpace: 'Depot three' })
  const third = await until(() => spaceOf('Depot three'), 10000)
  await kit.api(`/workspaces/${enc((await spaceOf('Depot 2')).id)}/close`, {})
  await until(async () => !(await spaceOf('Depot 2')), 15000)
  await kit.api(`/workspaces/${enc(third.id)}/rename`, { label: 'Depot 2' })
  const two2 = await onBoard()
  ok(!two2.dirs.length && /more than one space called “Depot 2”/.test(two2.why || ''), 'another space with that name now, on your default: said, not guessed', two2)
  await kit.api(`/workspaces/${enc(third.id)}/close`, {})
  const plainBoard = await ranOn('/boards/change', { model: 'cli:claude', scene, prompt: 'add a cache' })
  ok(plainBoard.dirs.length === 1 && plainBoard.dirs[0] === null, 'and one from nowhere, on your default', plainBoard)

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
  ok(!!(await until(async () => /Work/.test(await na.locator('.na-pick-btn').innerText().catch(() => '')) && /account this space uses/.test(await na.innerText()), 8000)), 'New Agent from that space starts at its account', await na.innerText())
  await shot(p, `${tag}space-accounts-new-agent-light`)
  await p.keyboard.press('Escape')

  // ---------- Its account removed ----------
  await kit.api(`/accounts/${enc(work.id)}`, undefined, 'DELETE')
  const gone = await until(async () => { const w = await spaceOf('Head office'); return w?.accounts?.claude?.problem ? w : null }, 8000)
  ok(/Work, which was removed/.test(gone?.accounts.claude.problem || ''), 'Work removed: the space says so, by name', gone?.accounts)
  const no = await fails(launch({ label: 'Nope', workspaceId: back.id }))
  ok(/was removed/.test(no || '') && !(await agentOf((a) => a.tab === 'Nope')), 'nothing starts in it on another account, and it says why', no)
  // (Its project's own server is no agent: it starts all the same, with no other account's folder.)
  fs.writeFileSync(path.join(dir, 'dev.sh'), `echo "[$CLAUDE_CONFIG_DIR]" > '${path.join(kit.home, 'served.txt')}'\n`, { mode: 0o755 })
  const serve = await fails(kit.api(`/agents/${enc((await agentOf((a) => a.workspaceId === back.id)).paneId)}/servers/start`, { command: './dev.sh' }))
  const served = await until(() => { try { return fs.readFileSync(path.join(kit.home, 'served.txt'), 'utf8').trim() || null } catch { return null } }, 15000, 300)
  ok(!serve && new RegExp(`accounts/${work.id}\\]$`).test(served || ''), 'its project\'s server still starts, and not on your usual login', { serve, served })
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
      sa.renaming('w1', 'Office'); sa.look([{ id: 'w1', label: 'Office' }, { id: 'w2', label: 'Home' }]); console.log(JSON.stringify([sa.of({ id: 'w1', label: 'Office' })?.claude?.id || null, sa.of({ id: 'w2', label: 'Home' })]))`)
  ok(h1[0] === 'claude-default' && h1[1] === null, 'in herdr, a space renamed from Bridge AI keeps its account, and no other has it', h1)
  const h2 = inHerdr(`const l = [{ id: 'w1', label: 'Home' }, { id: 'w2', label: 'Office' }]; sa.look(l); console.log(JSON.stringify(l.map((w) => { const x = sa.of(w)?.claude; return x ? [x.id, x.why] : null })))`)
  ok(h2[1]?.[0] === 'claude-default' && !h2[1][1] && h2[0] === null, 'numbered otherwise in the next session, the account goes by the name, not to the space that has the old number', h2)

  // ---------- Which space a choice is, one check each ----------
  const say = `const show = (w) => { const x = sa.of(w)?.claude; return x ? x.why || x.id : null }; const accounts = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'accounts.js')).href)}); const other = accounts.has('claude', 'claude-x') ? '' : accounts.add('claude', 'A' + Math.random()).id;`
  const fresh = (code, lasts) => { fs.rmSync(path.join(own, 'space-accounts.json'), { force: true }); return inHerdr(`sa.idsLast(${lasts}); ${say} ${code}`) }
  const h3 = fresh(`const home = { id: 'w2', label: 'Home' }
      sa.look([{ id: 'w1', label: 'Work' }, home]); sa.set({ id: 'w1', label: 'Work' }, 'claude', 'claude-default'); sa.look([{ id: 'w1', label: 'Work' }, home])
      sa.look([home]); const p = { id: 'w1', label: 'Personal' }; sa.look([p, home]); const a = show(p)
      const w = { id: 'w3', label: 'Work' }; sa.look([p, home, w]); console.log(JSON.stringify([a, show(w)]))`, false)
  ok(h3[0] === null && h3[1] === 'claude-default', 'a new space given a closed one\'s number in herdr hasn\'t its account, and the closed one made again has', h3)
  // Its name changed and Bridge AI didn't do it: a rename in herdr, or a new space with a closed one's number.
  const h7 = fresh(`const work = { id: 'w1', label: 'Work' }, p = { id: 'w1', label: 'Personal' }
      sa.look({ workspaces: [work], agents: [] }); sa.set(work, 'claude', 'claude-default'); sa.look({ workspaces: [work], agents: [] })
      sa.look({ workspaces: [p], agents: [] }); console.log(JSON.stringify([show(p), sa.of(p)?.claude.problem]))`, false)
  ok(h7[0] === 'unsure' && /Personal/.test(h7[1]) && /Work/.test(h7[1]), 'in herdr, an id whose name changed is asked about, not given the account', h7)
  const h8 = fresh(`const work = { id: 'w1', label: 'Work' }, p = { id: 'w1', label: 'Personal' }, agents = [{ workspaceId: 'w1', paneId: 'w1:p1', sessionId: 's1' }]
      sa.look({ workspaces: [work], agents }); sa.set(work, 'claude', 'claude-default'); sa.look({ workspaces: [work], agents })
      sa.look({ workspaces: [p], agents }); console.log(JSON.stringify([show(p)]))`, false)
  ok(h8[0] === 'claude-default', 'and one renamed in herdr with its agent\'s conversation still in it keeps it', h8)
  const h9 = fresh(`const l = [{ id: 'w1', label: 'Work' }, { id: 'w2', label: 'Home' }]; sa.look({ workspaces: l, agents: [] }); sa.set(l[0], 'claude', 'claude-default')
      sa.look({ workspaces: [], agents: [], down: true }); sa.look({ workspaces: l, agents: [] }); const a = show(l[0])
      sa.look({ workspaces: [], agents: [] }); sa.look({ workspaces: l, agents: [] }); console.log(JSON.stringify([a, show(l[0])]))`, false)
  ok(h9[0] === 'claude-default' && h9[1] === 'claude-default', 'herdr down, or with no spaces, for a moment lets go of no choice', h9)
  const h4 = fresh(`const l = [{ id: 'w1', label: 'Client' }, { id: 'w2', label: 'Client' }]; sa.look(l); sa.set(l[0], 'claude', 'claude-default'); console.log(JSON.stringify([show(l[0]), show(l[1])]))`, false)
  const h5 = inHerdr(`${say} const l = [{ id: 'w1', label: 'Client' }, { id: 'w2', label: 'Client' }]; sa.look(l); const a = l.map(show); const why = sa.of(l[1])?.claude.problem; sa.set(l[1], 'claude', null); console.log(JSON.stringify([...a, show(l[1]), why]))`)
  ok(h4[0] === 'claude-default' && h4[1] === null && h5[0] === 'twin' && h5[1] === 'twin' && h5[2] === null && /more than one space called “Client”/.test(h5[3]), 'two of one name in herdr\'s next session are asked about, not guessed, till each is chosen', { h4, h5 })
  const b1 = fresh(`const l = [{ id: 'b1', label: 'Client' }, { id: 'b2', label: 'Client' }]; sa.look(l); sa.set(l[0], 'claude', 'claude-default'); sa.set(l[1], 'claude', other)
      sa.look([l[1]]); sa.set(l[1], 'claude', null); sa.look([l[1]]); console.log(JSON.stringify([show(l[1])]))`, true)
  ok(b1[0] === null, 'your default, chosen for one of two spaces of the same name, stays when the other closes', b1)
  const b2 = fresh(`const c = { id: 'b1', label: 'Client' }, u = { id: 'b9', label: 'Untitled' }; sa.look([c, u]); sa.set(c, 'claude', other); sa.look([u]); const r = { id: 'b9', label: 'Client' }; sa.look([r])
      const a = show(r); const n = { id: 'b10', label: 'Client' }; sa.look([r, n]); console.log(JSON.stringify([a, show(n) === other]))`, true)
  ok(b2[0] === null && b2[1] === true, 'a space renamed to a closed one\'s name isn\'t given its account; one newly made by it is', b2)
  const h6 = fresh(`const { useSessions } = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'scope.js')).href)}); useSessions(() => 'main')
      accounts.notePick('w1:p1', 'claude', other); accounts.keepPanes(new Set(['w9:p9'])); accounts.notePickSession('s2', 'w1:p1')
      accounts.noteTerminal('w1:p2', { claude: other }); const f = { agents: [], panes: [{ paneId: 'w1:p2', workspaceId: 'w1' }] }
      console.log(JSON.stringify([accounts.pickOf('claude', { sessionId: 's2' }), accounts.usedIn?.(f, other, accounts.terminalOn), accounts.usedIn?.(f, 'claude-default', accounts.terminalOn)]))`, false)
  ok(h6[0] === null, 'an account picked by hand in a pane that\'s gone isn\'t the next one\'s with its id', h6)
  ok(h6[1] === true && h6[2] === false, 'a terminal counts as on the account it was opened with, whatever its space has now', h6)

} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  model.stop?.(); kit.stop()
}
process.exit(done().fail ? 1 : 0)
