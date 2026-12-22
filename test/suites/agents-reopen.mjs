// Bridge AI restarted (or updated) while its agents take longer to reopen than it waits for them
// (server/runtime/index.js, builtin.js restore), with the stand-in Claude Code and Codex, a terminal
// and an agent of your own; a folder slow to look into stands for whatever holds them up:
//   the server says which agents are being reopened, each where it was; none is taken for closed;
//   in the browser named by BRIDGE_TEST_BROWSER, a window and a phone: the same tabs in the same
//     order, the split and the one in view, what was being written, and it says it's reopening; a
//     message sent meanwhile goes in once, when it's back; one closed meanwhile goes, and stays gone;
//   one held up doesn't hold up the rest;
//   one that can't be reopened keeps its tab, says why, is kept at the next start, and opens with Try
//     Again once it can, or goes with Close.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { startKit, checks, until, sleep, browser, page, shot, showView, TEST, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('agents-reopen')
if (IS_WIN) { skip('agents-reopen', 'the stand-in Codex draws and reads as a POSIX terminal does'); process.exit(done().fail ? 1 : 0) }

const kit = await startKit('agents-reopen', { env: { NODE_OPTIONS: `--import=${pathToFileURL(path.join(TEST, 'stand-ins', 'slow-folder.mjs')).href}` } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
for (const n of ['codex', 'claude']) kit.program(n, fs.readFileSync(path.join(TEST, 'stand-ins', `${n}.cjs`), 'utf8'))
kit.program('mine', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
fs.mkdirSync(path.join(kit.home, '.codex'), { recursive: true })
fs.writeFileSync(path.join(kit.home, '.codex', 'auth.json'), JSON.stringify({ tokens: { id_token: 'stand-in' } }))
const enc = encodeURIComponent
const work = (n) => { const d = path.join(kit.home, 'work', n); fs.mkdirSync(d, { recursive: true }); return d }
const slow = (o) => fs.writeFileSync(path.join(kit.home, 'slow-folders.json'), JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, ms]) => [work(k), ms]))))
const fleet = () => kit.api('/fleet?all=1')
const agentOf = async (id) => (await fleet()).agents.find((x) => x.paneId === id)
const launch = async (kind, name, more = {}) => (await kit.api('/agents/launch', { kind, cwd: work(name), label: name, newSpace: name, ...more })).paneId
const send = (id, text, way = 'prompt') => kit.api(`/agents/${enc(id)}/${way}`, { text, cid: crypto.randomUUID() })
const mine = async (id) => ((await kit.api(`/agents/${enc(id)}/transcript`).catch(() => ({}))).messages || []).filter((m) => m.role === 'user').map((m) => m.text)
const back = (id, ms = 40000) => until(async () => { const a = await agentOf(id); return a && !a.reopening && !a.cantReopen && ['idle', 'done'].includes(a.status) }, ms, 200)
const layout = (p) => p.evaluate(() => { const w = JSON.parse(localStorage.getItem('cc-ws')); return { tabs: w.tabs, active: w.active, side: w.side, split: w.split } })
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y)
const open = (p, id, detail = {}) => p.evaluate((d) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: d })), { paneId: id, ...detail })
const box = (p, id) => p.locator(`textarea[data-composer="${id}"]`)
const note = (p, id) => p.locator('section.console', { has: box(p, id) }).locator('.away-note')

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const own = (await kit.api('/agents/own', { name: 'Mine', command: 'mine', firstMessage: 'type' })).agent?.kind || 'custom-mine'
  const A = await launch('claude', 'alpha', { prompt: 'busy 1 1' })
  const B = await launch('codex', 'beta', { prompt: 'remember beta' })
  const C = await launch('claude', 'gamma', { prompt: 'busy 1 1' })
  const S = await launch('shell', 'delta')
  const M = await launch(own, 'mu')
  for (const id of [A, B, C, M]) await back(id)
  await until(async () => (await agentOf(B)).sessionId && (await mine(B)).length, 20000, 250)
  const tabOf = Object.fromEntries((await fleet()).tabs.map((t) => [t.panes[0].paneId, t.tabId]))
  const wasSession = Object.fromEntries((await fleet()).agents.map((a) => [a.paneId, a.sessionId]))

  const { p, errors } = await page(b, kit.url)
  await p.waitForSelector('.rail-nav-btn')
  const shell = `tab:${tabOf[S]}`
  for (const id of [A, C, shell, M, B]) { await open(p, id); await until(async () => (await layout(p)).tabs.includes(id), 8000, 100) }
  await open(p, A)
  await box(p, A).waitFor({ timeout: 10000 })
  await p.locator('.ws-tabs button[aria-label="Split"]').click()
  await until(async () => (await layout(p)).split, 5000, 100)
  await showView(p, A, 'chat')
  await box(p, A).fill('half a thought')
  await sleep(600)
  const was = await layout(p)
  const spaces = (f) => f.tabs.map((t) => `${t.workspace}/${t.label}`)
  const wasSpaces = spaces(await fleet())
  const phone = (await page(b, kit.url, { phone: true })).p
  await phone.waitForSelector('.tabbar [role="tab"]')
  await until(async () => { await open(phone, B); return box(phone, B).waitFor({ timeout: 1500 }).then(() => true, () => false) }, 20000, 200)

  // ---------- slower to reopen than the server waits ----------
  slow(Object.fromEntries(['alpha', 'beta', 'gamma', 'delta', 'mu'].map((n) => [n, 120000])))
  await kit.restart()
  const f = await fleet()
  const away = f.agents.filter((a) => a.reopening).map((a) => a.paneId)
  ok(same([...away].sort(), [A, B, C, M].sort()) && same(spaces(f), wasSpaces) && f.agents.every((a) => a.status === 'unknown'), 'the server says which agents it\'s reopening, each in its space and tab, none idle or at work', { away, spaces: spaces(f) })
  ok(f.agents.find((a) => a.paneId === A)?.sessionId === wasSession[A], 'each with the conversation it was in')
  const seen = await until(async () => (await note(p, A).count()) && (await note(p, A).first().innerText()), 8000, 100)
  ok(/Reopening .*What you send goes in once it's back/.test(seen || ''), 'the window says it\'s reopening', seen)
  ok(same(await layout(p), was), 'with the same tabs, in the same order, the split and the one in view', { was, now: await layout(p) })
  ok(await box(p, A).inputValue().catch(() => null) === 'half a thought', 'and what was being written still there')
  ok(await p.locator('section.console', { has: box(p, A) }).locator('.msg.user', { hasText: 'busy 1 1' }).count() === 1, 'its chat still shown')
  ok(await p.locator('.rail', { hasText: 'Reopening…' }).count() === 1, 'the sidebar says so too, each still in it')
  await shot(p, `${tag}agents-reopen-window`)
  ok(await box(phone, B).count() === 1 && await note(phone, B).count() === 1, 'the phone is still on the agent it showed, and says it\'s reopening')
  await shot(phone, `${tag}agents-reopen-phone`)
  // Sent meanwhile: held, then in once. And one closed meanwhile.
  await box(p, A).fill('sent while away')
  await box(p, A).press('Enter')
  ok(await until(async () => ((await fleet()).queue[A] || []).some((q) => q.text === 'sent while away'), 5000, 100), 'a message sent meanwhile is held for it')
  const steered = await send(B, 'now, while away', 'steer').catch((e) => e)
  ok(steered.queued === true, 'and one with Send now', steered.message || steered)
  await kit.api(`/tabs/${enc(tabOf[C])}/close`, {})
  ok(await until(async () => !(await layout(p)).tabs.includes(C), 5000, 100), 'one closed meanwhile loses its tab')
  slow({})
  ok(await Promise.all([A, B, M].map((id) => back(id))).then((r) => r.every(Boolean)), 'then each is back')
  const g = await fleet()
  ok(!g.agents.some((a) => a.paneId === C) && !g.tabs.some((t) => t.tabId === tabOf[C]) && g.tabs.some((t) => t.tabId === tabOf[S] && t.panes.length), 'the closed one isn\'t; the terminal is', g.agents.map((a) => a.paneId))
  ok((await kit.api('/archive')).items.some((x) => x.sessionId === wasSession[C]), 'and its conversation is in Closed agents')
  ok(await until(async () => (await mine(A)).includes('sent while away'), 25000, 250) && await until(async () => (await mine(B)).includes('now, while away'), 25000, 250), 'what was sent meanwhile went in')
  await sleep(2500)
  ok((await mine(A)).filter((t) => t === 'sent while away').length === 1 && same([(await mine(A))[0], (await mine(B))[0]], ['busy 1 1', 'remember beta']), 'once, in the conversation it was in', [await mine(A), await mine(B)])
  ok(same((await layout(p)).tabs, was.tabs.filter((x) => x !== C)) && (await layout(p)).active === was.active && (await note(p, A).count()) === 0, 'the window as it was, with nothing left saying it\'s reopening', await layout(p))
  ok(await box(phone, B).count() === 1 && await note(phone, B).count() === 0, 'the phone too')

  // ---------- one held up, the rest not ----------
  slow({ alpha: 120000 })
  await kit.restart()
  ok(await until(async () => { const x = (await fleet()).agents; return x.find((a) => a.paneId === A)?.reopening && x.find((a) => a.paneId === B)?.status === 'idle' }, 25000, 250), 'one held up a long while: the others are back without it')
  slow({})
  ok(await back(A, 50000), 'and it, once it can be')

  // ---------- one that can't be reopened ----------
  const conf = path.join(kit.data, 'config.json')
  let kept = null
  await kit.restart(() => { const c = JSON.parse(fs.readFileSync(conf, 'utf8')); kept = structuredClone(c); for (const k of Object.keys(c)) if (JSON.stringify(c[k]).includes('"mine"') || JSON.stringify(c[k]).includes('Mine')) delete c[k]; fs.writeFileSync(conf, JSON.stringify(c)) })
  await back(A)
  const lostOne = await until(async () => (await agentOf(M))?.cantReopen, 15000, 250)
  ok(!!lostOne && (await layout(p)).tabs.includes(M), 'one that can\'t be reopened says why, and keeps its tab', { lostOne, layout: await layout(p) })
  await open(p, M)
  const says = await until(async () => { const x = (await note(p, M).count()) && (await note(p, M).first().innerText()); return /couldn't/.test(x || '') && x }, 8000, 100)
  ok(/couldn't be reopened/.test(says || '') && /Try Again/.test(says || '') && /Close/.test(says || ''), 'with Try Again and Close', says)
  await shot(p, `${tag}agents-reopen-failed`)
  const refused = await send(M, 'anyone there').then(() => null, (e) => e.message)
  ok(/Try Again/.test(refused || ''), 'a message to it is refused, saying so, not held for good', refused)
  await kit.restart()
  await back(A)
  ok(!!(await until(async () => (await agentOf(M))?.cantReopen, 10000, 250)), 'still there at the next start')
  await kit.restart(() => fs.writeFileSync(conf, JSON.stringify(kept)))
  ok(await back(M), 'and reopened by itself at a start when it can be')
  // Can't, then can, with Try Again: its definition taken out and put back while the server runs.
  await kit.restart(() => { const c = structuredClone(kept); for (const k of Object.keys(c)) if (JSON.stringify(c[k]).includes('Mine')) delete c[k]; fs.writeFileSync(conf, JSON.stringify(c)) })
  await until(async () => (await agentOf(M))?.cantReopen, 15000, 250)
  await until(async () => (await note(p, M).count()) && /couldn't/.test(await note(p, M).first().innerText()), 8000, 100)
  await note(p, M).getByRole('button', { name: 'Try Again' }).click()
  await sleep(1500)
  ok((await agentOf(M))?.cantReopen && await note(p, M).count() === 1, 'Try Again, when it still can\'t: it still says so')
  await kit.api('/agents/own', { name: 'Mine', command: 'mine', firstMessage: 'type' })
  await note(p, M).getByRole('button', { name: 'Try Again' }).click()
  ok(await back(M) && await until(async () => (await note(p, M).count()) === 0, 5000, 100) && [(await layout(p)).active, (await layout(p)).side].includes(M), 'and once it can: it\'s back, in its tab', { a: await agentOf(M), l: await layout(p), n: await note(p, M).count() })
  await kit.restart(() => { const c = structuredClone(kept); for (const k of Object.keys(c)) if (JSON.stringify(c[k]).includes('Mine')) delete c[k]; fs.writeFileSync(conf, JSON.stringify(c)) })
  await until(async () => (await note(p, M).count()) && /couldn't/.test(await note(p, M).first().innerText()), 15000, 100)
  await note(p, M).getByRole('button', { name: 'Close' }).click()
  ok(await until(async () => !(await agentOf(M)) && !(await layout(p)).tabs.includes(M), 8000, 100), 'Close: gone, with its tab')
  await kit.restart(() => fs.writeFileSync(conf, JSON.stringify(kept)))
  await back(A)
  ok(!(await agentOf(M)), 'and not back at the next start')
  ok(!errors.length, 'no errors in the page', errors)
} catch (e) { ok(false, 'the suite ran to its end', e.stack); console.log(kit.log().slice(-1500)) }
await b.close()
kit.stop()
process.exit(done().fail ? 1 : 0)
