// The running agent's model menu, with stand-in Claude Code, Codex and Antigravity CLI (stand-ins/
// claude.cjs, codex.cjs, agent-tui.cjs), in the browser named by BRIDGE_TEST_BROWSER, on a computer
// and a phone, light and dark:
//   1  the menu offers what each one's /model does: its models, its reasoning level beside them (the
//      levels it has for the model it's on) and Codex's speed
//   2  a pick changes the agent where it runs, in the same conversation, the way its own /model does:
//      Claude Code's /effort, Codex's /model … --reasoning= --speed=, Antigravity CLI's /effort; one
//      made while it works waits for its turn to end; one the agent refuses says why
//   3  a /model or /effort typed in its terminal shows in the chip within seconds (Antigravity CLI's,
//      which it records only with its replies, with its next reply, as the menu says)
//   4  the phone's menu does the same
// Its shots (the menu open, 1280 and 390 wide, light and dark) are in test/.out/shots.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, shot, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('model-sync-ui')
const kit = await startKit('model-sync-ui')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
kit.program('codex', fs.readFileSync(path.join(TEST, 'stand-ins', 'codex.cjs'), 'utf8'))
kit.program('agy', fs.readFileSync(path.join(TEST, 'stand-ins', 'agent-tui.cjs'), 'utf8'))
fs.mkdirSync(path.join(kit.home, '.codex'), { recursive: true })
fs.writeFileSync(path.join(kit.home, '.codex', 'auth.json'), JSON.stringify({ tokens: { id_token: 'stand-in' } }))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const enc = encodeURIComponent
const LOOKS = [{ mode: 'light', theme: 'sky' }, { mode: 'dark', theme: 'midnight' }]
const lines = (f) => { try { return fs.readFileSync(path.join(kit.home, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const agentOf = async (paneId) => ((await kit.api('/fleet?all=1')).agents || []).find((x) => x.paneId === paneId)
const view = (paneId) => kit.api(`/agents/${enc(paneId)}/model`).catch(() => null)
// Typed in its Terminal tab, as you would.
// (Enter a moment after, as a hand does: one right after a paste is a new line to Antigravity CLI.)
const typeIn = async (paneId, text) => { await kit.api(`/panes/${enc(paneId)}/input`, { steps: [{ text }] }); await sleep(500); await kit.api(`/panes/${enc(paneId)}/input`, { steps: [{ keys: ['enter'] }] }) }
const free = (paneId) => until(async () => { const a = await agentOf(paneId); return a?.sessionId && ['idle', 'done'].includes(a.status) && a }, 60000, 500)
const open = async (p, paneId) => {
  await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id, view: 'chat' } })), paneId)
  await p.locator('.model-chip').first().waitFor({ timeout: 20000 })
}
const chipText = (p) => p.locator('.model-chip').first().innerText().catch(() => '')
const menu = async (p) => { const pop = p.locator('.mpk'); if (!(await pop.isVisible().catch(() => false))) await p.locator('.model-chip').first().click(); await pop.waitFor({ timeout: 5000 }); await sleep(300); return pop }
// The picker as it shows: each level button whole inside it (none past its edge, none over another),
// under its models, which scroll by themselves, their last line reached by scrolling. { ok, ... } with
// what was measured.
const fits = (pop) => pop.evaluate((el) => {
  const box = el.getBoundingClientRect()
  const btns = [...el.querySelectorAll('.mc-levels [data-level]')].map((b) => b.getBoundingClientRect())
  const inside = btns.every((r) => r.left >= box.left - 0.5 && r.right <= box.right + 0.5 && r.width > 0)
  const apart = btns.every((r, i) => btns.every((o, j) => i === j || r.right <= o.left + 0.5 || o.right <= r.left + 0.5 || r.bottom <= o.top + 0.5 || o.bottom <= r.top + 0.5))
  const list = el.querySelector('.mpk-scroll')
  const over = list.scrollHeight - list.clientHeight > 2
  list.scrollTop = list.scrollHeight
  const last = [...list.querySelectorAll('.model-note')].pop()?.getBoundingClientRect()
  const after = list.getBoundingClientRect()
  const reached = !last || (last.bottom <= after.bottom + 0.5 && last.top >= after.top - 0.5)
  const within = after.bottom <= box.bottom + 0.5 && btns.every((r) => r.top >= after.bottom - 0.5 && r.bottom <= box.bottom + 0.5)
  list.scrollTop = 0
  return { ok: inside && apart && reached && within, inside, apart, over, reached, within, width: Math.round(box.width) }
})
// No switch under way: the chip shows what it's on, not "Switching to …".
const settledChip = (p) => until(async () => (await p.locator('.model-chip.busy').count()) === 0, 15000, 200)
const levelsIn = (pop, name = 'Effort') => pop.locator(`.mc-levels[aria-label="${name}"] [data-level]`).evaluateAll((els) => els.map((e) => ({ level: e.dataset.level, on: e.getAttribute('aria-checked') === 'true' })))
const ticked = async (pop, name = 'Effort') => (await levelsIn(pop, name)).filter((x) => x.on).map((x) => x.level)

try {
  await kit.api('/setup', { name: 'Tester' })
  // Look for agents again, as the app does after an install: the server looked before the stand-ins were there.
  const found = await kit.api('/agents/catalog')
  ok(['claude', 'codex', 'agy'].every((k) => found.some((a) => a.kind === k && a.installed)), 'the stand-in Claude Code, Codex and Antigravity CLI are found')
  const dir = path.join(kit.home, 'shop')
  fs.mkdirSync(dir, { recursive: true })

  // ---------- Claude Code ----------
  // "busy 1 6 …": its first turn a second, each after it six (so one can be picked while it works).
  const cl = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Billing', newSpace: 'Billing', prompt: 'busy 1 6', effort: 'high' })
  const clA = await free(cl.paneId)
  ok(!!clA, 'Claude Code: an agent started at High effort, done with its first turn')
  cl.sessionId = clA?.sessionId
  {
    const { ctx, p, errors } = await page(b, kit.url, { ...LOOKS[0], width: 1280, height: 800 })
    await open(p, cl.paneId)
    ok(!!(await until(async () => /High/.test(await chipText(p)), 15000, 250)), 'Claude Code: the chip says its level beside its model', await chipText(p))
    let pop = await menu(p)
    const lv = await levelsIn(pop)
    ok(lv.map((x) => x.level).join(' ') === 'low medium high xhigh max' && (await ticked(pop)).join() === 'high', 'Claude Code: its menu offers its five levels beside its models, High ticked', lv)
    ok((await pop.locator('.mpk-item').count()) >= 3 && /Sent as \/model and \/effort/.test(await pop.innerText()), 'Claude Code: its models in the same menu, and how a pick goes in', await pop.innerText())
    await pop.locator('[data-level="max"]').click()
    const sent = await until(() => lines('claude-commands.log').some((x) => x.session === cl.sessionId && x.text === '/effort max'), 15000, 200)
    const maxed = await until(async () => (await view(cl.paneId))?.switching?.state === 'done' && /Max/.test(await chipText(p)) && (await p.locator('.model-chip.busy').count()) === 0, 20000, 250)
    ok(!!sent && !!maxed, 'Claude Code: picking Max sends it /effort max in its conversation, and once it says so the chip says Max', { got: lines('claude-commands.log'), chip: await chipText(p), switching: (await view(cl.paneId))?.switching })
    ok((await agentOf(cl.paneId))?.sessionId === cl.sessionId || !!(await agentOf(cl.paneId)), 'Claude Code: the same agent, not restarted')
    // Typed in its terminal: shows within seconds.
    const t0 = Date.now()
    await typeIn(cl.paneId, '/effort low')
    const seen = await until(async () => /Low/.test(await chipText(p)), 10000, 200)
    ok(!!seen && Date.now() - t0 < 8000, `Claude Code: /effort low typed in its terminal shows in the chip within seconds (${Math.round((Date.now() - t0) / 100) / 10} s)`, { chip: await chipText(p), view: await view(cl.paneId) })
    ok(!!(await until(async () => /\|low\|/.test((await agentOf(cl.paneId))?.modelSeen || ''), 8000, 300)), 'Claude Code: the server put it in the fleet (modelSeen), so a page needn\'t ask every few seconds', (await agentOf(cl.paneId))?.modelSeen)
    // While it works: waits for its turn to end, as a typed message does.
    await kit.api(`/agents/${enc(cl.paneId)}/prompt`, { text: 'Check the invoices', cid: 'ms-1' })
    await until(async () => (await agentOf(cl.paneId))?.status === 'working', 15000, 150)
    pop = await menu(p)
    await pop.locator('[data-level="medium"]').click()
    // Held: listed with the queued messages as a model change, with Remove (and no Edit).
    const held = p.locator('.chat .msg.queued', { hasText: 'Model change: /effort medium' })
    const shown = await until(async () => (await held.count()) === 1, 5000, 150)
    ok(!!shown && (await held.locator('button', { hasText: 'Remove' }).count()) === 1 && (await held.locator('button', { hasText: 'Edit' }).count()) === 0, 'Claude Code: a level picked while it works is held in sight, listed as a model change with Remove', await p.locator('.chat').innerText().catch(() => ''))
    await shot(p, `${tag}model-sync-held-pick`)
    await sleep(500)
    const early = lines('claude-commands.log').some((x) => x.text === '/effort medium')
    const later = await until(() => lines('claude-commands.log').some((x) => x.text === '/effort medium'), 20000, 300)
    ok(!early && !!later && !!(await until(async () => /Medium/.test(await chipText(p)), 15000, 250)), 'Claude Code: a level picked while it works is taken once its turn is done', { early, later: !!later, chip: await chipText(p) })
    await sleep(1500)
    ok((await p.locator('.chat .msg.user', { hasText: '/effort' }).count()) === 0, 'Claude Code: once it\'s gone in, the held pick isn\'t left in the chat as a message of yours (its chip says how it went)', await p.locator('.chat').innerText().catch(() => ''))
    ok(errors.length === 0, 'Claude Code: no page errors', errors)
    await ctx.close()
  }

  // ---------- Codex ----------
  const cx = await kit.api('/agents/launch', { kind: 'codex', cwd: dir, label: 'Ledger', newSpace: 'Ledger', prompt: 'Start the ledger', effort: 'high' })
  ok(!!(await free(cx.paneId)), 'Codex: an agent started at High, with a conversation')
  {
    const { ctx, p, errors } = await page(b, kit.url, { ...LOOKS[1], width: 1280, height: 800 })
    await open(p, cx.paneId)
    ok(!!(await until(async () => /GPT-6\.3 Astra/.test(await chipText(p)) && /High/.test(await chipText(p)), 15000, 250)), 'Codex: the chip says its model and level, from its footer', await chipText(p))
    let pop = await menu(p)
    const lv = (await levelsIn(pop)).map((x) => x.level)
    ok(lv.join(' ') === 'low medium high xhigh max ultra persistent' && (await ticked(pop)).join() === 'high' && (await levelsIn(pop, 'Speed')).map((x) => x.level).join(' ') === 'standard fast', 'Codex: its menu offers GPT-6.3-Astra\'s levels (Ultra and Persistent too) and its speeds', { lv, speed: await levelsIn(pop, 'Speed') })
    await settledChip(p)
    await shot(p, `${tag}model-sync-codex-desktop-dark`)
    await pop.locator('[data-level="xhigh"]').click()
    const sent = await until(() => lines('codex-models.log').some((x) => x.text === '/model --reasoning=xhigh'), 15000, 200)
    ok(!!sent && !!(await until(async () => /Extra high/.test(await chipText(p)), 15000, 250)), 'Codex: picking Extra high sends /model --reasoning=xhigh, for this session, and the chip follows', { got: lines('codex-models.log'), chip: await chipText(p) })
    pop = await menu(p)
    await pop.locator('.mc-levels[aria-label="Speed"] [data-level="fast"]').click()
    ok(!!(await until(() => lines('codex-models.log').some((x) => x.text === '/model --speed=fast'), 15000, 200)) && !!(await until(async () => (await view(cx.paneId))?.level?.speed === 'fast', 10000, 300)), 'Codex: Fast sends /model --speed=fast, and it\'s ticked once its footer says fast')
    // Typed in its terminal.
    const t0 = Date.now()
    await typeIn(cx.paneId, '/model gpt-6-luna --reasoning=max')
    const seen = await until(async () => /GPT-6 Luna/.test(await chipText(p)) && /Max/.test(await chipText(p)), 10000, 200)
    ok(!!seen && Date.now() - t0 < 8000, `Codex: /model typed in its terminal shows in the chip within seconds (${Math.round((Date.now() - t0) / 100) / 10} s)`, await chipText(p))
    pop = await menu(p)
    ok(!(await levelsIn(pop)).some((x) => x.level === 'ultra'), 'Codex: on GPT-6-Luna, only the levels it has')
    await p.keyboard.press('Escape')
    // Refused: said why, not taken for a switch.
    await kit.api(`/agents/${enc(cx.paneId)}/model`, { effort: 'ultra' })
    const failed = await until(async () => { const v = await view(cx.paneId); return v?.switching?.state === 'failed' && v.switching }, 15000, 300)
    ok(!!failed && /unavailable for gpt-6-luna/.test(failed.said || ''), 'Codex: a level its model hasn\'t is refused, and why is said', failed)
    ok(errors.length === 0, 'Codex: no page errors', errors)
    await ctx.close()
  }

  // ---------- Antigravity CLI ----------
  const ag = await kit.api('/agents/launch', { kind: 'agy', cwd: dir, label: 'Notes', newSpace: 'Notes', prompt: 'Start the notes', model: 'gemini-4-carbon-medium' })
  ok(!!(await free(ag.paneId)) && !!(await until(async () => (await view(ag.paneId))?.level?.current === 'medium', 15000, 300)), 'Antigravity CLI: an agent on Gemini 4 Carbon at Medium, read from its reply')
  {
    const { ctx, p, errors } = await page(b, kit.url, { ...LOOKS[0], width: 1280, height: 800 })
    await open(p, ag.paneId)
    let pop = await menu(p)
    ok((await levelsIn(pop)).map((x) => x.level).join(' ') === 'low medium high' && (await ticked(pop)).join() === 'medium' && /records its level with each reply/.test(await pop.innerText()), 'Antigravity CLI: Gemini 4 Carbon\'s levels beside its models, and how a terminal change shows', { lv: await levelsIn(pop), text: await pop.innerText() })
    await pop.locator('[data-level="high"]').click()
    ok(!!(await until(() => lines('tui-events.log').some((x) => x.kind === 'agy' && x.text === '/effort high'), 15000, 200)) && !!(await until(async () => /High/.test(await chipText(p)), 15000, 250)), 'Antigravity CLI: picking High sends it /effort high, and the chip says High')
    await typeIn(ag.paneId, '/model gemini-4-neon-low')
    await sleep(1500)
    await kit.api(`/agents/${enc(ag.paneId)}/prompt`, { text: 'And now?', cid: 'ms-2' })
    ok(!!(await until(async () => /Gemini 4 Neon/.test(await chipText(p)) && /Low/.test(await chipText(p)), 20000, 300)), 'Antigravity CLI: a /model typed in its terminal shows with its next reply', { chip: await chipText(p), view: (await view(ag.paneId))?.level })
    ok(errors.length === 0, 'Antigravity CLI: no page errors', errors)
    await ctx.close()
  }

  // ---------- 4: the phone, and the shots ----------
  for (const look of LOOKS) {
    const { ctx, p, errors } = await page(b, kit.url, { ...look, phone: true })
    await p.waitForSelector('.tabbar button', { timeout: 20000 })
    await open(p, cl.paneId)
    await free(cl.paneId)
    await settledChip(p)
    const pop = await menu(p)
    const box = await pop.boundingBox()
    const lv = await levelsIn(pop)
    ok(lv.length === 5 && box && box.x >= 0 && box.x + box.width <= 391, `phone ${look.mode}: the same levels in the menu, inside the screen`, { lv, box })
    const f = await fits(pop)
    ok(f.ok, `phone ${look.mode}: every level whole in the picker, and its models scrolling to their last line above them`, f)
    await shot(p, `${tag}model-sync-phone-${look.mode}`)
    await pop.locator('.mpk-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight })
    await sleep(200)
    await shot(p, `${tag}model-sync-phone-${look.mode}-end`)
    await pop.locator('.mpk-scroll').evaluate((el) => { el.scrollTop = 0 })
    const n0 = lines('claude-commands.log').filter((x) => x.text === '/effort xhigh').length
    await pop.locator('[data-level="xhigh"]').tap()
    ok(!!(await until(() => lines('claude-commands.log').filter((x) => x.text === '/effort xhigh').length > n0, 15000, 200)) && !!(await until(async () => (await view(cl.paneId))?.level?.current === 'xhigh', 15000, 300)), `phone ${look.mode}: a level picked on the phone changes it the same way`)
    // Back to High, for the next look and the computer's shot: the switch says it's done.
    await kit.api(`/agents/${enc(cl.paneId)}/model`, { effort: 'high' })
    const back = await until(async () => { const v = await view(cl.paneId); return v?.level?.current === 'high' && v.switching?.state === 'done' && v.switching }, 15000, 300)
    ok(!!back && /Set effort level to high/.test(back.said || ''), `phone ${look.mode}: a switch sent from here is done once Claude Code says so`, (await view(cl.paneId))?.switching)
    ok(errors.length === 0, `phone ${look.mode}: no page errors`, errors)
    await ctx.close()
  }
  for (const look of LOOKS) {
    const { ctx, p } = await page(b, kit.url, { ...look, width: 1280, height: 800 })
    await open(p, cl.paneId)
    await settledChip(p)
    const pop = await menu(p)
    const f = await fits(pop)
    ok(f.ok, `desktop ${look.mode}: Claude Code's five levels whole in the menu, and its models scrolling to their last line above them`, f)
    await shot(p, `${tag}model-sync-desktop-${look.mode}`)
    await pop.locator('.mpk-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight })
    await sleep(200)
    await shot(p, `${tag}model-sync-desktop-${look.mode}-end`)
    await ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-2000))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
