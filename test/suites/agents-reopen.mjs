// Bridge AI restarted (or updated) while its agents take longer to reopen than it waits for them
// (server/runtime/index.js, builtin.js restore), with the stand-in Claude Code and Codex, a terminal
// and an agent of your own; a folder slow to look into stands for whatever holds them up:
//   the server says which agents are being reopened, each where it was; none is taken for closed;
//   in the browser named by BRIDGE_TEST_BROWSER, a window and a phone: the same tabs in the same
//     order, the split and the one in view, what was being written, and it says it's reopening; a
//     message sent meanwhile goes in once, when it's back; one closed meanwhile goes, and stays gone;
//   any held up don't hold up the rest for long; the terminal host gone while it runs is the same;
//   a message held for one whose program ends as it starts is never typed into the shell left there, and one
//     written for a conversation it can't go on with comes back;
//   one that can't be reopened keeps its tab, says why, is kept at the next start, and opens with Try
//     Again once it can, or goes with Close; it's in Needs You, with Try Again there too, on the phone
//     as well, once however many starts it's tried in;
//   one whose terminal never finishes opening says that after a while, the same way: Try Again starts
//     it once more, and never two of it.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { startKit, checks, until, sleep, browser, page, shot, showView, screensLoaded, TEST, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('agents-reopen')
if (IS_WIN) { skip('agents-reopen', 'the stand-in Codex draws and reads as a POSIX terminal does'); process.exit(done().fail ? 1 : 0) }

const kit = await startKit('agents-reopen', { env: { NODE_OPTIONS: `--import=${pathToFileURL(path.join(TEST, 'stand-ins', 'slow-folder.mjs')).href}` } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
for (const n of ['codex', 'claude']) kit.program(n, fs.readFileSync(path.join(TEST, 'stand-ins', `${n}.cjs`), 'utf8'))
// (An agent of your own: each start of it, and what's typed to it, noted.)
const MINE = `const fs = require('fs'), os = require('os'), path = require('path'), at = (f) => path.join(os.homedir(), f)
fs.appendFileSync(at('mine-starts.log'), process.cwd() + '\\n'); process.stdin.setRawMode?.(true); console.log('READY')
process.stdin.on('data', (d) => fs.appendFileSync(at('mine-got.log'), JSON.stringify(String(d)) + '\\n')); setInterval(() => {}, 1e4)`
kit.program('mine', MINE)
const noted = (f) => { try { return fs.readFileSync(path.join(kit.home, f), 'utf8') } catch { return '' } }
const starts = (name) => noted('mine-starts.log').split('\n').filter((l) => path.basename(l) === name).length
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
  ok(!!(await screensLoaded(p)), 'the page has its other screens before Bridge AI stops under it')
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
  // (Its Chat has it 20 s after it went in, from its terminal: this stand-in's log gets none. It goes in a few
  // seconds after its agent's back, a second later for one that never shows what's typed.)
  ok(await until(async () => (await mine(A)).includes('sent while away'), 35000, 250) && await until(async () => (await mine(B)).includes('now, while away'), 25000, 250), 'what was sent meanwhile went in', await (async () => { const f = await fleet(); return { a: await mine(A), b: await mine(B), queue: f.queue, agents: f.agents.map((x) => [x.paneId, x.status, !!x.reopening, x.cantReopen || null]) } })())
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

  // ---------- three held up, two not ----------
  const [H1, H2] = [await launch('claude', 'eta', { prompt: 'busy 1 1' }), await launch('claude', 'theta', { prompt: 'busy 1 1' })]
  await back(H1); await back(H2)
  const held = [A, B, M]
  slow({ alpha: 120000, beta: 120000, mu: 120000 })
  const startsWas = starts('mu')
  await kit.restart()
  const t0 = Date.now()
  const all = async (ids, f) => { const x = (await fleet()).agents; return ids.every((id) => f(x.find((a) => a.paneId === id))) }
  const both = await until(() => all([H1, H2], (a) => a && !a.reopening), 60000, 250)
  const took = Math.round((Date.now() - t0) / 1000)
  ok(both && took <= 25 && await all(held, (a) => a?.reopening), `three held up: the two after them are back all the same (${took} s after the server answered)`)
  slow({})
  ok((await Promise.all(held.map((id) => back(id)))).every(Boolean) && await until(() => starts('mu') > startsWas, 5000, 100), 'and the three, once they can be')
  await sleep(1500)
  ok(starts('mu') === startsWas + 1, 'each started once', { was: startsWas, now: starts('mu') })

  // ---------- the terminal host gone while Bridge AI runs ----------
  const before = await layout(p)
  const agentsWas = (await fleet()).agents.length
  slow({ alpha: 120000, mu: 120000 })
  process.kill(JSON.parse(fs.readFileSync(path.join(kit.data, 'host', 'host.json'), 'utf8')).pid, 'SIGKILL')
  ok(await until(() => all([A, M], (a) => a?.reopening), 5000, 50), 'the terminal host gone: its agents are being reopened')
  const answers = {}
  for (const [n, id] of [['alpha', A], ['mu', M]]) {
    for (const [what, body] of [['keys', { keys: ['1', 'enter'] }], ['stop', {}]]) answers[`${n} ${what}`] = await kit.api(`/agents/${enc(id)}/${what}`, body).then(() => 'taken', (e) => e.message)
  }
  ok(Object.values(answers).every((x) => /still reopening/.test(x)), 'keys and Stop are refused, saying so, also for one waiting its turn', answers)
  const gotWas = noted('mine-got.log')
  const kept0 = await Promise.all([send(A, 'after the host'), send(M, 'typed to mu')])
  ok(kept0.every((r) => r.queued) && same(await layout(p), before), 'messages are held, and the window keeps its tabs', kept0)
  slow({})
  ok((await Promise.all([A, B, M, H1, H2].map((id) => back(id)))).every(Boolean) && (await fleet()).agents.length === agentsWas, 'then each is back, and no more than there were')
  ok(await until(async () => (await mine(A)).filter((t) => t === 'after the host').length === 1 && /typed to mu/.test(noted('mine-got.log').slice(gotWas.length)), 35000, 250), 'and what was held went in', { a: await mine(A), mu: noted('mine-got.log').slice(gotWas.length) })
  for (const id of [H1, H2]) await kit.api(`/tabs/${enc((await fleet()).tabs.find((t) => t.panes.some((x) => x.paneId === id)).tabId)}/close`, {})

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
  // In Needs You too, with Try Again; once, however often Bridge AI starts over.
  const needs = async () => (await kit.api('/needs-you')).items.filter((i) => i.paneId === M)
  const inList = await until(async () => { const x = await needs(); return x.length && x }, 8000, 200)
  ok(inList?.length === 1 && inList[0].type === 'failed' && inList[0].reopen === true && /couldn't be reopened after Bridge AI restarted\. \S/.test(inList[0].text), 'and it\'s in Needs You, saying why', inList)
  const refused = await send(M, 'anyone there').then(() => null, (e) => e.message)
  ok(/Try Again/.test(refused || ''), 'a message to it is refused, saying so, not held for good', refused)
  await kit.restart()
  await back(A)
  ok(!!(await until(async () => (await agentOf(M))?.cantReopen, 10000, 250)), 'still there at the next start')
  await phone.goto(`${kit.url}/?agent=${enc(M)}&ask=1&inbox=1`)
  const card = phone.locator('.ny-item', { hasText: 'Couldn\'t be reopened' })
  await card.first().waitFor({ timeout: 15000 }).catch(() => {})
  ok(await card.count() === 1 && await card.getByRole('button', { name: 'Try Again' }).count() === 1 && await card.getByRole('button', { name: 'Reply' }).count() === 0, 'a phone notification\'s link opens it there, with Try Again and nothing to reply to', await phone.locator('body').innerText().catch(() => ''))
  await shot(phone, `${tag}agents-reopen-needs-phone`)
  {
    const { p: small, ctx: its } = await page(b, `${kit.url}/?agent=${enc(M)}&ask=1&inbox=1`, { phone: true, mode: 'dark', theme: 'midnight' })
    await small.setViewportSize({ width: 320, height: 640 })
    const item = small.locator('.ny-item', { hasText: 'Couldn\'t be reopened' }).first()
    await item.waitFor({ timeout: 15000 }).catch(() => {})
    const box = await item.boundingBox()
    ok(!!box && box.x >= 0 && box.x + box.width <= 320 && await item.getByRole('button', { name: 'Try Again' }).isVisible(), 'on the narrowest phone too, with Try Again', box)
    await shot(small, `${tag}agents-reopen-needs-phone-320`)
    await its.close()
  }
  await kit.api('/needs-you/clear', { id: `${M}@reopen` })
  await sleep(1000) // (kept half a second after)
  await kit.restart()
  await until(async () => (await agentOf(M))?.cantReopen, 15000, 250)
  await sleep(1500)
  ok((await needs()).length === 0, 'cleared, it stays off the list at the next start, though it still can\'t be reopened', await needs())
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

  // ---------- one whose terminal never finishes opening ----------
  fs.writeFileSync(path.join(kit.home, 'reopen-slow.txt'), '4000')
  const O = await launch(own, 'omega')
  await until(() => starts('omega') === 1, 15000, 100)
  await back(O)
  slow({ omega: 600000 })
  await kit.restart()
  const stuck = await until(async () => (await agentOf(O))?.cantReopen, 30000, 200)
  ok(/taking too long to open/.test(stuck || ''), 'its terminal still not open after a while: it says so', stuck || await agentOf(O))
  await open(p, O)
  const stuckSays = await until(async () => { const x = (await note(p, O).count()) && (await note(p, O).first().innerText()); return /taking too long/.test(x || '') && x }, 8000, 100)
  const listed = await until(async () => (await kit.api('/needs-you')).items.some((i) => i.paneId === O && i.reopen), 5000, 200)
  ok(/Try Again/.test(stuckSays || '') && !!listed, 'with Try Again, and in Needs You', { stuckSays, listed })
  await shot(p, `${tag}agents-reopen-stuck`)
  await note(p, O).getByRole('button', { name: 'Try Again' }).click()
  ok(await until(async () => (await agentOf(O))?.reopening, 3000, 50), 'Try Again: it\'s being reopened once more')
  const stuckAgain = await until(async () => (await agentOf(O))?.cantReopen, 15000, 200)
  ok(!!stuckAgain && await until(async () => (await note(p, O).getByRole('button', { name: 'Try Again' }).count()) === 1 && await note(p, O).getByRole('button', { name: 'Try Again' }).isEnabled(), 5000, 100), 'still held up: it says so again, with Try Again there to press')
  await until(async () => { await note(p, O).getByRole('button', { name: 'Try Again' }).click({ timeout: 1000 }).catch(() => {}); return (await agentOf(O))?.reopening }, 5000, 200)
  slow({})
  ok(await back(O), 'once it can open, it\'s back')
  await sleep(1500)
  ok(starts('omega') === 2 && !(await agentOf(O)).cantReopen && !(await kit.api('/needs-you')).items.some((i) => i.paneId === O && i.reopen), 'started once, though it was tried three times, and off the list', starts('omega'))
  // Left alone, it's back by itself when it opens after all.
  slow({ omega: 600000 })
  await kit.restart()
  await until(async () => (await agentOf(O))?.cantReopen, 30000, 200)
  slow({})
  const itself = await back(O)
  await until(() => starts('omega') >= 3, 8000, 100) // (its terminal is there a moment before its program says it started)
  await sleep(500)
  ok(itself && starts('omega') === 3, 'and by itself, if it opens after all', { itself, starts: starts('omega') })
  fs.rmSync(path.join(kit.home, 'reopen-slow.txt'))
  await kit.api(`/tabs/${enc((await fleet()).tabs.find((t) => t.panes.some((x) => x.paneId === O)).tabId)}/close`, {})

  // ---------- one whose program ends as it starts, with a message held for it ----------
  const X = await launch(own, 'nu')
  await until(() => starts('nu') === 1, 15000, 100)
  await back(X)
  const marks = []
  // (2.7 s: still up when Send now would type it, gone before it reads it.)
  for (const [i, [life, way]] of [[200, 'prompt'], [1500, 'steer'], [2700, 'steer'], [2700, 'steer']].entries()) {
    const file = path.join(kit.home, `ran-${i}`)
    kit.program('mine', `setTimeout(() => process.exit(1), ${life})`)
    slow({ nu: 120000 })
    await kit.restart()
    const r = await send(X, `touch ${file}`, way)
    slow({})
    const item = await until(async () => ((await fleet()).queue[X] || []).find((q) => q.failed), 20000, 200)
    await sleep(1000)
    const f = await fleet()
    marks.push({ life, held: !!r.queued, why: item?.failed || null, ran: fs.existsSync(file), delivered: (f.delivered?.[X] || []).length })
    for (const q of f.queue[X] || []) await kit.api(`/agents/${enc(X)}/queue/${q.id}`, null, 'DELETE').catch(() => {})
  }
  ok(marks.every((m) => m.held && /has stopped/.test(m.why || '') && !m.ran && !m.delivered), 'its program ended as it started: what was held isn\'t typed into the shell left there, and says why', marks)
  kit.program('mine', MINE)
  slow({ nu: 120000 })
  await kit.restart()
  const gotNu = noted('mine-got.log').length
  await send(X, 'to a good one', 'steer')
  slow({})
  ok(await until(() => /to a good one/.test(noted('mine-got.log').slice(gotNu)), 20000, 200), 'and once it runs, a message held for it goes in')
  // It can't go on with a conversation, so it's back in a new one: what was written for the one before is yours to send.
  await sleep(1000) // (what was said to it is written down within half a second: termchat.js)
  slow({ nu: 120000 })
  await kit.restart()
  await send(X, 'for the one before', 'steer')
  slow({})
  const came = await until(async () => ((await fleet()).queue[X] || []).find((q) => q.failed), 25000, 200)
  await sleep(1500)
  const early = /for the one before/.test(noted('mine-got.log'))
  if (came) await kit.api(`/agents/${enc(X)}/queue/${came.id}`, { now: true }, 'PATCH')
  ok(came?.text === 'for the one before' && came.failed === 'Not sent: Mine has begun a new conversation since you wrote this. Send it again if it\'s for this one too.' && !early && await until(() => /for the one before/.test(noted('mine-got.log')), 20000, 200), 'reopened without the conversation it had, what was written for that one comes back, and goes in once you say so', { came, early })
  ok(!errors.length, 'no errors in the page', errors)
} catch (e) { ok(false, 'the suite ran to its end', e.stack); console.log(kit.log().slice(-1500)) }
await b.close()
kit.stop()
process.exit(done().fail ? 1 : 0)
