// Chat next to Codex's app and Warp (BR-219), with a stand-in Claude Code (stand-ins/claude.cjs "fix",
// "fix working" and "ask"). With no browser: each agent's plan read from its steps (server/edits.js
// stepPlan, stepTask: Claude Code's TodoWrite and its tasks, Codex's update_plan, Gemini CLI's
// write_todos, Antigravity CLI's update_steps) and Chat's words for steps (src/steps.js). In the
// browser named by BRIDGE_TEST_BROWSER, at 1440 and on a 390 phone, light and dark:
//   scrolled up in Chat, however little, with the wheel, the keyboard or a finger: it stays there as
//   replies come, with a button to the newest message; at its end it follows them;
//   steps said in plain words ("Searched · Read a file · Ran a command · Updated its plan"), never a
//   tool's own name; a group opening to each step and the plan as it stood; "Worked for 2m 10s" over a
//   reply's last words; Review in Changes under what a reply changed, opening Changes;
//   while it works, its plan as it stands (1 of 3 done, the step under way);
//   ⌃` (Ctrl+`): Chat to Terminal with typing in the terminal, and back from inside the terminal with
//   typing in the message box; from Files to the terminal and back to Files;
//   text selected in the terminal, Ask about this in Chat: in the message box, in Chat;
//   a permission question answered with its number from the empty message box, Esc saying no, and a
//   number typed into a message that isn't empty staying a message.
// Pictures in test/.out/shots (chat-polish-*).
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, browser, page, shot, listening, sleep, TEST } from '../lib/harness.mjs'
import { stepPlan, stepTask } from '../../server/edits.js'
import { stepKind, stepsLine, plansIn, took } from '../../src/steps.js'

const { ok, done } = checks('chat-polish')

// ---------- no browser: plans and words ----------
ok(JSON.stringify(stepPlan('TodoWrite', { todos: [{ content: 'Find it', status: 'completed', activeForm: 'Finding it' }, { content: 'Fix it', status: 'in_progress' }, { content: 'Test it', status: 'pending' }] })) === JSON.stringify([{ text: 'Find it', status: 'done' }, { text: 'Fix it', status: 'active' }, { text: 'Test it', status: 'pending' }]), "Claude Code's TodoWrite is a plan")
ok(stepPlan('update_plan', { plan: [{ step: 'Read', status: 'completed' }, { step: 'Write', status: 'in_progress' }] })?.map((x) => x.status).join() === 'done,active', "Codex's update_plan is a plan")
ok(stepPlan('write_todos', { todos: [{ description: 'One', status: 'pending' }] })?.[0]?.text === 'One', "Gemini CLI's write_todos is a plan")
ok(stepPlan('update_steps', { steps: '[{"title":"Look","status":"done"}]' })?.[0]?.status === 'done', "Antigravity CLI's update_steps (as JSON text) is a plan")
ok(stepPlan('Bash', { command: 'ls' }) === null && stepPlan('TodoWrite', { todos: [] }) === null && stepPlan('TodoWrite', { todos: 'x' }) === null, 'any other step, an empty list or a broken one is no plan')
ok(stepTask('TaskCreate', { subject: 'Ship it' })?.add === 'Ship it' && stepTask('TaskUpdate', { taskId: 1, status: 'completed' })?.status === 'done' && stepTask('TaskUpdate', { taskId: 2, status: 'deleted' })?.status === 'deleted', "Claude Code's TaskCreate and TaskUpdate, a step at a time")
const tasks = [{ role: 'tool', tool: 'TaskCreate', task: { add: 'A' } }, { role: 'tool', tool: 'TaskCreate', task: { add: 'B' } }, { role: 'tool', tool: 'TaskUpdate', task: { id: '1', status: 'done' } }, { role: 'tool', tool: 'TaskCreate', task: { add: 'C' } }, { role: 'tool', tool: 'TaskUpdate', task: { id: '2', status: 'deleted' } }]
const folded = plansIn(tasks)
ok(JSON.stringify(folded.get(tasks.at(-1))) === JSON.stringify([{ text: 'A', status: 'done' }, { text: 'C', status: 'pending' }]), 'tasks add up into the plan as it stands', folded.get(tasks.at(-1)))
ok(stepsLine([{ tool: 'Bash' }, { tool: 'Bash' }, { tool: 'Read' }, { tool: 'Edit', changes: [{ path: 'a' }] }, { tool: 'MultiEdit', changes: [{ path: 'a' }] }, { tool: 'Grep' }, { tool: 'exec_command' }, { tool: 'TodoWrite', plan: [] }]) === 'Searched · Read a file · Ran 3 commands · Edited a file · Updated its plan', 'steps in plain words, in one order, an edited file counted once', stepsLine([{ tool: 'Bash' }]))
ok(['run_shell_command', 'apply_patch', 'read_file', 'web_fetch', 'Agent', 'mcp__x__y'].map((tool) => stepKind({ tool })).join() === 'run,edit,read,web,helper,other', "each agent's own names, by kind")
ok(took('2026-01-01T10:00:00Z', '2026-01-01T10:02:10Z') === '2m 10s' && took('2026-01-01T10:00:00Z', '2026-01-01T10:00:45Z') === '45s' && took('2026-01-01T10:00:00Z', '2026-01-01T11:05:00Z') === '1h 5m', 'how long, said short')

// ---------- the app ----------
const kit = await startKit('chat-polish')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const enc = encodeURIComponent
const dir = path.join(kit.home, 'acme-billing')
fs.mkdirSync(path.join(dir, 'billing'), { recursive: true })
fs.writeFileSync(path.join(dir, 'billing', 'ledger.py'), 'def total(lines):\n    return round(sum(lines), 2)\n')
const fleetAgent = async (id) => ((await kit.api('/fleet')).agents || []).find((a) => a.paneId === id)
const launch = async (prompt, label) => {
  const l = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label, newSpace: label, prompt })
  await until(async () => (await fleetAgent(l.paneId))?.sessionId, 30000, 500)
  return l.paneId
}
const answers = () => { try { return fs.readFileSync(path.join(kit.home, 'claude-answers.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const open = async (p, paneId) => { await listening(p, 'bridge-open-agent'); await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })), paneId) }
const tab = (p, name) => p.locator(`.pane.console .seg [role="tab"]:has-text("${name}")`).first()
const selected = async (p, name) => (await tab(p, name).getAttribute('aria-selected').catch(() => null)) === 'true'
// Files, Changes and Preview: tabs too, in the chat's place, or beside it once put there.
const viewTab = (p, id) => p.locator(`.pane.console .seg [data-tab="${id}"]:visible`).first()
const beside = async (p, id) => (await viewTab(p, id).getAttribute('aria-expanded').catch(() => null)) === 'true'
const focusIn = (p) => p.evaluate(() => { const a = document.activeElement; return a?.closest?.('.xterm') ? 'terminal' : a?.closest?.('.composer') && a.tagName === 'TEXTAREA' ? 'box' : a?.tagName || 'none' })
const errors = []

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const fixed = await launch('fix', 'Invoice total')
  const working = await launch('fix working', 'Invoice working')
  // The transcript itself: its steps carry the plan.
  const tr = await until(async () => { const r = await kit.api(`/agents/${enc(fixed)}/transcript`); return r.messages?.some((m) => m.role === 'assistant' && /All 12/.test(m.text)) && r }, 20000)
  const planned = (tr?.messages || []).filter((m) => m.plan)
  ok(planned.length === 4 && planned.at(-1).plan.every((x) => x.status === 'done') && planned[0].plan[0].status === 'active', "the server's transcript carries each plan its steps wrote", planned.map((m) => m.plan.map((x) => x.status).join('/')))

  // ---------- scrolled up in Chat, however little: it stays there ----------
  // (With the wheel, the keyboard and a finger. At its end it follows what comes, and the button back
  // to the newest message shows only up from it.)
  const long = await launch('busy 1 1 history 40', 'Long one')
  await until(async () => ((await kit.api(`/agents/${enc(long)}/transcript`)).messages || []).some((m) => /^Done with turn 1/.test(m.text || '')) && ['idle', 'done'].includes((await fleetAgent(long))?.status), 30000, 200)
  const at = (p) => p.evaluate(() => { const e = document.querySelector('.chat'); return { top: Math.round(e.scrollTop), under: Math.round(e.scrollHeight - e.scrollTop - e.clientHeight), button: document.querySelector('.chat-newest button')?.innerText.trim() ?? null } })
  let turn = 1
  const more = async (p) => {
    const n = ++turn
    await until(async () => ['idle', 'done'].includes((await fleetAgent(long))?.status), 15000, 100)
    await kit.api(`/agents/${enc(long)}/prompt`, { text: `one more, ${n}`, cid: `more-${which}-${n}` })
    await until(async () => (await p.locator('.chat .msg.assistant', { hasText: `Done with turn ${n}.` }).count()) > 0, 20000, 100)
    await sleep(400)
    return at(p)
  }
  for (const [name, o] of [['computer', {}], ['phone', { phone: true, mode: 'dark', theme: 'midnight' }]]) {
    const { p, ctx, errors: pe } = await page(b, kit.url, o)
    if (o.phone) await p.evaluate((id) => localStorage.setItem('cc-agent-views', JSON.stringify({ [id]: 'chat' })), long)
    await open(p, long)
    await p.locator('.chat .msg.assistant').last().waitFor({ timeout: 30000 })
    await until(async () => (await at(p)).under <= 2, 10000, 100)
    const followed = await more(p)
    ok(followed.under <= 2 && followed.button === null, `${name}: at its end, Chat follows what comes, with no button`, followed)
    const ups = o.phone ? [['a finger', async () => {
      if (which === 'webkit') return p.evaluate(() => { document.querySelector('.chat').scrollBy(0, -36) })
      const r = await p.locator('.chat').boundingBox()
      // (A gesture Chromium drops, on a busy computer, is made again; one that moved Chat isn't, as
      // Chat going back to its end by itself is what this would catch.)
      await p.evaluate(() => { const c = document.querySelector('.chat'); window.__up = 0; const from = c.scrollTop; c.addEventListener('scroll', () => { window.__up = Math.max(window.__up, from - c.scrollTop) }) })
      const cdp = await ctx.newCDPSession(p)
      for (let i = 0; i < 3 && (await p.evaluate(() => window.__up)) < 3; i++) {
        const x = Math.round(r.x + r.width / 2), y = Math.round(r.y + r.height * [0.5, 0.35, 0.65][i])
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
        for (let d = 8; d <= 56; d += 8) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + d }] }); await sleep(20) }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await sleep(400)
      }
      await cdp.detach()
    }]] : [['the wheel', async () => { const r = await p.locator('.chat').boundingBox(); await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await until(async () => { await p.mouse.wheel(0, -30); await sleep(250); return (await at(p)).under > 2 }, 4000, 50) }],
      ['the keyboard', async () => { await p.locator('.chat .msg.assistant .msg-text').last().click(); await until(async () => { await p.keyboard.press('ArrowUp'); await sleep(300); return (await at(p)).under > 10 }, 3000, 50) }]]
    // (What it has in the background, under the chat, opens and closes as it's done: standing still first.)
    const still = async () => {
      const size = () => p.evaluate(() => { const c = document.querySelector('.chat'); return `${c.clientHeight} ${c.scrollHeight}` })
      let was = await size()
      for (let same = 0, i = 0; same < 6 && i < 60; i++) { await sleep(250); const now = await size(); same = now === was ? same + 1 : 0; was = now }
    }
    for (const [by, up] of ups) {
      await still()
      await up()
      await until(async () => (await at(p)).under > 2, 3000, 50)
      await sleep(500)
      const was = await at(p)
      ok(was.under > 2 && was.under < 80 && was.button === '', `${name}, a little up with ${by}: the button to the newest message shows`, { ...was, moved: await p.evaluate(() => window.__up) })
      const now = await more(p)
      ok(now.top <= was.top + 1 && now.under > was.under && now.button === 'New messages', `${name}, a little up with ${by}: the next reply leaves it where it is, and the button says there's more`, { was, now })
      await shot(p, `${tag}chat-newest-${name}`)
      const b1 = await p.locator('.chat-newest button').boundingBox()
      const box = await p.locator('.composer').last().boundingBox()
      ok(!!b1 && b1.y + b1.height <= box.y && (!o.phone || b1.height >= 40), `${name}: the button is over the message box, not on it`, { b1, box })
      await p.locator('.chat-newest button').click()
      const end = await until(async () => { const x = await at(p); return x.under <= 2 && x.button === null && x }, 3000, 50)
      ok(!!end && (await more(p)).under <= 2, `${name}: the button goes to the newest message, and Chat follows again`, end || await at(p))
    }
    if (!o.phone) {
      const r = await p.locator('.chat').boundingBox()
      await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
      const high = await until(async () => { await p.mouse.wheel(0, -400); await sleep(250); return (await at(p)).under > 300 }, 5000, 50)
      for (let i = 0; i < 8 && (await at(p)).under > 2; i++) { await p.mouse.wheel(0, 400); await sleep(250) }
      const down = await at(p)
      ok(!!high && down.under <= 2 && down.button === null && (await more(p)).under <= 2, `${name}: scrolled back down to its end, it follows again`, down)
    } else {
      await p.setViewportSize({ width: 320, height: 640 })
      await still()
      // (Laid out in its new size and at its end again first, however long this machine takes.)
      let was = null
      await until(async () => { const x = await at(p); const same = x.under <= 2 && x.top === was; was = x.top; return same }, 10000, 300)
      await p.evaluate(() => { document.querySelector('.chat').scrollBy(0, -300) })
      await sleep(400)
      const small = await at(p)
      const b2 = await p.locator('.chat-newest button').boundingBox({ timeout: 3000 }).catch(() => null)
      ok(small.under > 200 && !!b2 && b2.x >= 0 && b2.x + b2.width <= 320, 'on the narrowest phone too: up from the end, the button shows', { small, b2 })
      await shot(p, `${tag}chat-newest-phone-320`)
    }
    ok(!pe.length, `${name}: no page errors while it's scrolled`, pe)
    await ctx.close()
  }

  for (const mode of ['light', 'dark']) {
    const { p, ctx, errors: pe } = await page(b, kit.url, { mode })
    errors.push(...pe.map((e) => `${mode}: ${e}`))
    await open(p, fixed)
    const last = p.locator('.chat .msg.assistant').last()
    await last.waitFor({ timeout: 30000 })
    await until(async () => /All 12/.test(await last.innerText()), 15000)
    const chat = await p.locator('.chat').innerText()
    if (mode === 'light') {
      ok(!/TodoWrite|\bGrep\b|\bBash\b/.test(chat), "Chat says no tool's own name", chat.slice(0, 400))
      const sums = await p.locator('.chat .tool-group > .tool-summary').allInnerTexts()
      ok(sums[0] === 'Searched · Read a file · Ran a command · Updated its plan' && sums[1] === 'Ran a command · Edited a file · Updated its plan', 'each run of steps in plain words', sums)
      ok(/Worked for 2m 10s/.test(await last.innerText()), 'how long it worked, over its last words')
      ok(!/Worked for/.test(await p.locator('.chat .msg.assistant').first().innerText()), '(not over words it said on the way)')
      await p.locator('.chat .tool-group > .tool-summary').nth(1).click()
      const list = await p.locator('.chat .tool-group .tool-list').first().innerText()
      ok(/Updated its plan · 2 of 3 done/.test(list) && /Run the billing tests/.test(list) && (await p.locator('.chat .tool-group .plan-list li').count()) === 3, 'opened: each step, and the plan as it stood', list)
      ok((await p.locator('.chat .tool-group .plan-list li.pl-done').count()) === 3, '(all done at the end)')
      await shot(p, `chat-polish-${tag}steps`)
      // Review in Changes, under what it changed.
      const review = p.locator('.reply-changes .rc-review')
      ok(await review.count() === 1, 'Review in Changes under what the reply changed')
      await review.click({ force: true })
      ok(!!(await until(() => selected(p, 'Changes'), 5000)) && !(await last.isVisible()), 'Review in Changes opens Changes, in the chat\'s place')
      await tab(p, 'Chat').click()
      await last.waitFor({ timeout: 10000 })

      // ⌃`: to the terminal, typing there; back, typing in the box. Nothing sent for the key.
      await p.locator('.pane.console .composer textarea').first().click()
      await p.keyboard.press('Control+Backquote')
      ok(!!(await until(() => selected(p, 'Terminal'), 5000)), '⌃` from the message box: Terminal')
      ok(!!(await until(async () => (await focusIn(p)) === 'terminal', 5000)), 'and typing goes in the terminal', await focusIn(p))
      ok(/⌃`|Ctrl\+`/.test(await p.locator('.term-hint .term-switch').innerText().catch(() => '')), 'the terminal says the key back to Chat')
      await p.keyboard.press('Control+Backquote')
      ok(!!(await until(() => selected(p, 'Chat'), 5000)), '⌃` from inside the terminal: Chat')
      ok(!!(await until(async () => (await focusIn(p)) === 'box', 5000)), 'and typing goes in the message box', await focusIn(p))
      ok(/switches Chat and Terminal/.test(await tab(p, 'Terminal').getAttribute('title')), 'the tabs say the key')
      // From Files: to the terminal, and back to Files.
      await viewTab(p, 'files').click()
      await p.keyboard.press('Control+Backquote')
      ok(!!(await until(() => selected(p, 'Terminal'), 5000)), '⌃` from Files: Terminal')
      await p.keyboard.press('Control+Backquote')
      ok(!!(await until(() => selected(p, 'Files'), 5000)) && await p.locator('.pane.console [data-put="side"]:visible').getAttribute('aria-label') === 'Beside Chat', 'and back to Files, over the chat as it was')
      // With Files put beside the chat: to the terminal and back, Files still there.
      await p.locator('.pane.console [data-put="side"]:visible').click()
      await p.locator('body').click({ position: { x: 5, y: 890 } }).catch(() => {})
      await p.keyboard.press('Control+Backquote')
      ok(!!(await until(() => selected(p, 'Terminal'), 5000)) && await beside(p, 'files'), '⌃` with Files open: Terminal, with Files still beside it')
      await p.keyboard.press('Control+Backquote')
      ok(!!(await until(() => selected(p, 'Chat'), 5000)) && await beside(p, 'files'), 'and back to Chat, Files too')
      await p.locator('.pane.console [data-put="full"]:visible').click()
      // Put beside the terminal, having come from it: the key still goes to Chat.
      await tab(p, 'Terminal').click(); await viewTab(p, 'files').click(); await p.locator('.pane.console [data-put="side"]:visible').click()
      ok(await selected(p, 'Terminal') && await beside(p, 'files'), 'Files put beside the terminal')
      await p.keyboard.press('Control+Backquote'); ok(!!(await until(() => selected(p, 'Chat'), 5000)) && await beside(p, 'files'), 'and ⌃` goes to Chat, with Files still beside it')
      await p.locator('.pane.console [data-put="full"]:visible').click()
      await tab(p, 'Terminal').click()
      await sleep(400)
      await shot(p, `chat-polish-${tag}terminal`)

      // Ask about this: text selected in the terminal goes to the message box, in Chat.
      const rows = p.locator('.pane.console .xterm-rows').first()
      await until(async () => /Brewed/.test(await rows.innerText().catch(() => '')), 10000)
      const box = await rows.boundingBox()
      await p.mouse.move(box.x + 4, box.y + 6)
      await p.mouse.down()
      await p.mouse.move(box.x + 260, box.y + 40, { steps: 6 })
      await p.mouse.up()
      const ask = p.locator('.term-hint .term-ask')
      ok(!!(await until(() => ask.isVisible(), 5000)), 'text selected in the terminal: Ask about this in Chat')
      await ask.click()
      ok(!!(await until(() => selected(p, 'Chat'), 5000)), 'it goes to Chat')
      const val = await p.locator('.pane.console .composer textarea').first().inputValue()
      ok(/^```\n[\s\S]*Brewed[\s\S]*\n```\n$/.test(val), 'with what was selected in the message box, as code', val)
      await p.locator('.pane.console .composer textarea').first().fill('')

      // While it works: its plan, as it stands.
      await open(p, working)
      const lp = p.locator('.chat .chat-plan')
      ok(!!(await until(() => lp.isVisible(), 20000)), 'while it works, its plan')
      ok(/1 of 3 done/.test(await lp.innerText()) && (await lp.locator('li.pl-active').innerText()) === 'Round once, at the end', 'what is done, and the step under way', await lp.innerText().catch(() => ''))
      await shot(p, `chat-polish-${tag}working`)
      // A permission question, answered with a key.
      const ask1 = await launch('ask npm run deploy', 'Deploy')
      await until(async () => (await fleetAgent(ask1))?.status === 'blocked', 20000)
      await open(p, ask1)
      const card = p.locator('.blocked-card .qcard')
      ok(!!(await until(() => card.isVisible(), 20000)), 'its question, as a card')
      ok(/Press a number to answer/.test(await card.innerText()), 'the card says a number answers it')
      const tb = p.locator('.pane.console .composer textarea').first()
      // A number in a message that isn't empty is the message's.
      await tb.click()
      await tb.fill('Deploy step ')
      await p.keyboard.press('2')
      await sleep(600)
      ok((await tb.inputValue()) === 'Deploy step 2' && answers().length === 0, 'a number typed into a message stays in it', await tb.inputValue())
      await tb.fill('')
      await shot(p, `chat-polish-${tag}approval`)
      await p.keyboard.press('1')
      ok(!!(await until(() => answers().some((a) => a.key === '1' && a.command === 'npm run deploy'), 10000)), '1 from the empty message box answers Yes', answers())
      ok((await tb.inputValue()) === '', '(nothing typed in the box)')
      // Esc says no.
      const ask2 = await launch('ask npm run publish', 'Publish')
      await until(async () => (await fleetAgent(ask2))?.status === 'blocked', 20000)
      await open(p, ask2)
      await until(() => p.locator('.blocked-card .qcard').isVisible(), 20000)
      await p.locator('.pane.console .composer textarea').first().click()
      await p.keyboard.press('Escape')
      ok(!!(await until(() => answers().some((a) => a.command === 'npm run publish' && (a.key === 'esc' || a.key === '3')), 10000)), 'Esc from the empty message box says no', answers())
    } else {
      ok(/Worked for 2m 10s/.test(chat), 'dark: the same chat')
      await shot(p, `chat-polish-${tag}steps-dark`)
    }
    await ctx.close()

    // A phone: the same words; its tabs one tap away.
    const ph = await page(b, kit.url, { mode, phone: true })
    errors.push(...ph.errors.map((e) => `phone ${mode}: ${e}`))
    await open(ph.p, fixed)
    const pl = ph.p.locator('.chat .msg.assistant').last()
    await pl.waitFor({ timeout: 30000 })
    await until(async () => /All 12/.test(await pl.innerText()), 15000)
    const sums = await ph.p.locator('.chat .tool-group > .tool-summary').allInnerTexts()
    ok(sums[1] === 'Ran a command · Edited a file · Updated its plan' && /Worked for 2m 10s/.test(await pl.innerText()), `phone ${mode}: the same plain words`, sums)
    ok(await ph.p.locator('.term-hint .term-switch').count() === 0, `phone ${mode}: no key to show`)
    await shot(ph.p, `chat-polish-${tag}phone-${mode}`)
    await ph.ctx.close()
  }
  ok(errors.length === 0, 'no page errors', errors)
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
