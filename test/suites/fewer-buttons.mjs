// Fewer buttons (BR-214): each screen shows its one main action and what's needed now, and the rest
// is under its ⋯ (the message box's under its +), in ⌘K under "On This Screen" while that screen is
// in front (src/screenActions.js), and the same on a phone. In the browser named by
// BRIDGE_TEST_BROWSER, on a computer (1440 px) and a phone (390 px), with a stand-in Claude Code:
//   An agent: its header has its views and ⋯, no Fork, terminal app or own-window buttons; ⋯ has
//   them; ⌘K offers them first. Its message box: +, @ (a computer's), the mic, the model and Send;
//   + has attaching, slash commands, saved prompts and the keys, and Saved prompts opens from it.
//   Meetings: Start recording, no Transcribe a file beside it; ⋯ and ⌘K have Transcribe a file….
//   A meeting: no download button, and the transcript's head without Fix a word, Transcribe again
//   or Copy; ⋯ has saving it, Fix a word everywhere, Transcribe again… and Copy the transcript
//   (which copies it); ⌘K has them too.
//   Home: Add and ⋯ (Edit Home, See Everything), each doing what it says.
//   The Agents board: its filters and ⋯ (Issues, Agent Map); on a phone, New and ⋯. It's under an
//   agent only, not Home, Meetings or Chief of Staff; in any window it
//   starts as one line, and opened there, or closed in a tall one, it stays as you left it.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, browser, page, shot, tapPlace, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('fewer-buttons')
const kit = await startKit('fewer-buttons', { config: { home: { on: true } } })
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const send = (p, type, detail) => p.evaluate(([type, detail]) => window.dispatchEvent(new CustomEvent(type, { detail })), [type, detail])
const names = (loc) => loc.evaluateAll((xs) => xs.filter((x) => x.getClientRects().length).map((x) => (x.getAttribute('aria-label') || x.innerText || '').trim()))
const menuOf = (p, scope) => p.locator(`${scope} .menu .menu-item`).allInnerTexts().then((xs) => xs.map((x) => x.trim()))
// ⌘K's "On This Screen": its items' names, the palette opened (by its keys, or the phone's Search).
const onThisScreen = async (p, phone) => {
  if (phone) await p.locator('.search-btn').click()
  else await p.keyboard.press('ControlOrMeta+KeyK')
  await p.locator('.palette input').waitFor({ timeout: 5000 })
  await p.waitForTimeout(300)
  const got = await p.locator('.pal-item[data-id^="x:"]').allInnerTexts().catch(() => [])
  return got.map((x) => x.trim().split('\n')[0])
}
const closePalette = async (p) => { await p.locator('.palette input').press('Escape').catch(() => {}); await p.locator('.palette').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {}) }

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const dir = path.join(kit.home, 'website')
  fs.mkdirSync(dir, { recursive: true })
  const ag = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Website', newSpace: 'Website', prompt: 'idle' })
  await until(async () => (await kit.api('/fleet')).agents.some((a) => a.paneId === ag.paneId && a.sessionId), 30000, 300)
  const M = await kit.api('/meetings', { title: 'Quarterly plan', call: false })
  await kit.api(`/meetings/${M.id}/stop`, {})
  fs.appendFileSync(path.join(kit.data, 'meetings', M.id, 'transcript.jsonl'), [['you', 1, 'Let us get started.'], ['them', 4, 'Here is the agenda for today.']].map(([src, t0, text]) => JSON.stringify({ src, t0, t1: t0 + 3, text, engine: 'test' })).join('\n') + '\n')

  // ---------- A computer ----------
  await part('computer', async () => {
    const { ctx, p, errors } = await page(b, kit.url)
    await p.waitForSelector('.rail-nav-btn', { timeout: 30000 })

    // Home: Add, and ⋯ with Edit Home and See Everything.
    await send(p, 'bridge-open-agent', { paneId: 'view:home' })
    const acts = p.locator('.hm-head .hm-acts')
    await acts.locator('.hm-add').waitFor({ timeout: 15000 })
    ok((await names(acts.locator('button'))).join('|') === 'Add to Home|More', "Home's head: Add, and ⋯", await names(acts.locator('button')))
    await acts.locator('.hm-menu-btn').click()
    ok((await menuOf(p, '.hm-head')).join('|') === 'Edit Home|See Everything', "Home's ⋯: Edit Home and See Everything", await menuOf(p, '.hm-head'))
    await p.locator('.hm-head .menu-item', { hasText: 'Edit Home' }).click()
    ok(!!(await p.locator('.ht-wrap.editing').waitFor({ timeout: 5000 }).then(() => true, () => false)), "⋯'s Edit Home arranges Home")
    await p.click('.hm-done')
    await acts.locator('.hm-menu-btn').click()
    await p.locator('.hm-head .menu-item', { hasText: 'See Everything' }).click()
    ok(!!(await p.locator('.ey').waitFor({ timeout: 8000 }).then(() => true, () => false)), "⋯'s See Everything opens Everything")

    // An agent: its views and ⋯ in the header.
    await send(p, 'bridge-open-agent', { paneId: ag.paneId })
    const head = p.locator('.console .pane-head').first()
    await head.locator('button[aria-label="More actions"]').waitFor({ timeout: 20000 })
    const inHead = await names(head.locator('button'))
    ok(!inHead.some((x) => /Fork|terminal app|own window|Herdr/.test(x)) && inHead.includes('More actions'), "an agent's header: no Fork, terminal app or own-window buttons, and ⋯", inHead)
    await shot(p, `${tag}fewer-buttons-agent-1440`)
    await head.locator('button[aria-label="More actions"]').click()
    const agentMenu = await menuOf(p, '.console .pane-head')
    ok(['Fork this conversation', 'Open in your terminal app', 'Open in its own window', 'Rename…', 'Mute notifications'].every((x) => agentMenu.includes(x)), "its ⋯: Fork, the terminal app, its own window, Rename and Mute", agentMenu)
    await shot(p, `${tag}fewer-buttons-agent-menu-1440`)
    await head.locator('button[aria-label="More actions"]').click()
    const k = await onThisScreen(p, false)
    ok(['Fork this conversation', 'Open in your terminal app', 'Open in its own window'].every((x) => k.includes(x)), '⌘K with the agent in front: its ⋯ under On This Screen', k)
    ok((await p.locator('.pal-group').first().innerText().catch(() => '')).trim().toUpperCase() === 'ON THIS SCREEN', 'and first', await p.locator('.pal-group').first().innerText().catch(() => ''))
    await shot(p, `${tag}fewer-buttons-cmdk-1440`)
    await closePalette(p)

    // Its message box: +, @, the mic, the model and Send.
    const tools = p.locator('.console .comp-tools').first()
    const box = await names(tools.locator(':scope > button, :scope > span > button'))
    ok(box.join('|').replace(/Claude Code, model[^|]*/, 'model') === 'Attach, saved prompts and keys|Mention|Dictate|model|Send', 'the message box: +, @, the mic, the model and Send', box)
    await tools.locator('.comp-more .comp-btn').click()
    const plus = await menuOf(p, '.console .comp-more')
    ok(['Attach a photo or file', 'Slash commands', 'Saved prompts'].every((x) => plus.includes(x)) && plus.some((x) => /^Keys|Hide the keys/.test(x)), 'its +: attaching, slash commands, saved prompts and the keys', plus)
    await p.locator('.console .comp-more .menu-item', { hasText: 'Saved prompts' }).click()
    ok(!!(await p.locator('.saved-pop').waitFor({ timeout: 3000 }).then(() => true, () => false)), "+'s Saved prompts opens them")
    await p.keyboard.press('Escape')

    // Meetings: Start recording; Transcribe a file under ⋯ and in ⌘K.
    await send(p, 'bridge-open-meeting', { list: true })
    const mh = p.locator('.mt-view .pane-head').first()
    await mh.locator('.mt-home-more').waitFor({ timeout: 15000 })
    ok((await mh.locator('.tf-btn').count()) === 0 && (await mh.locator('.btn.primary').innerText()).includes('Start recording'), "Meetings: Start recording, no Transcribe a file beside it")
    await mh.locator('.mt-home-more').click()
    const mm = await menuOf(p, '.mt-view .pane-head')
    ok(mm.join('|').startsWith('Select|Transcribe a file…') && mm.includes('Bring In From Granola'), "Meetings' ⋯: Select, then Transcribe a file…", mm)
    await mh.locator('.mt-home-more').click()
    const mk = await onThisScreen(p, false)
    ok(mk.includes('Transcribe a file…'), '⌘K with Meetings in front: Transcribe a file…', mk)
    await closePalette(p)

    // A meeting: no download button, a quieter transcript head; ⋯ and ⌘K have it all.
    await send(p, 'bridge-open-meeting', { id: M.id })
    const page2 = p.locator('.mt-view').filter({ has: p.locator('.mt-title') }).first()
    await page2.locator('.mt-transcript .mt-line').first().waitFor({ timeout: 15000 })
    const mtHead = await names(page2.locator('.pane-head button'))
    ok(!mtHead.includes('Save') && !mtHead.some((x) => /transcript beside it/.test(x)), "a meeting's header: no download button, nor the transcript's toggle", mtHead)
    const thead = await names(page2.locator('.mt-thead button'))
    ok(!thead.some((x) => /^(Fix a word|Transcribe again|Copy the transcript)$/.test(x)), "its transcript's head: no Fix a word, Transcribe again or Copy", thead)
    await page2.locator('.pane-head button[aria-label="More actions"]').click()
    const meetMenu = await menuOf(p, '.mt-view .pane-head')
    ok(['Save as Markdown', 'Save as Word (.docx)', 'Fix a word everywhere', 'Copy the transcript', 'Transcribe again…', 'Hide the transcript beside it'].every((x) => meetMenu.includes(x)), "its ⋯: saving it, Fix a word, Copy the transcript, Transcribe again and the transcript beside it", meetMenu)
    await shot(p, `${tag}fewer-buttons-meeting-menu-1440`)
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {})
    await p.locator('.mt-view .pane-head .menu-item', { hasText: 'Copy the transcript' }).click()
    ok(!!(await until(async () => /Copied the transcript|Couldn't copy/.test(await page2.innerText()), 5000)), "⋯'s Copy the transcript copies it, saying so", await page2.locator('.mt-msg').innerText().catch(() => ''))
    const tk = await onThisScreen(p, false)
    ok(['Copy the transcript', 'Save as Markdown', 'Fix a word everywhere'].every((x) => tk.includes(x)), '⌘K with the meeting in front: its ⋯', tk)
    await closePalette(p)

    // The Agents board, under an agent: its filters and ⋯ with Issues and the Agent Map.
    ok((await p.locator('.board').count()) === 0, 'no Agents board under a meeting')
    await send(p, 'bridge-open-agent', { paneId: ag.paneId })
    // (It starts as one line, in any window, until it's opened; its ⋯ is there all the same.)
    const board = p.locator('.board .pane-head').first()
    await board.locator('.board-more').waitFor({ timeout: 10000 })
    ok((await board.locator('.board-issues, .board-map').count()) === 0, 'the Agents board: no Issues or Map buttons in its head')
    await board.locator('.board-more').click()
    ok((await menuOf(p, '.board .pane-head')).join('|') === 'Issues|Agent Map', "its ⋯: Issues and Agent Map", await menuOf(p, '.board .pane-head'))
    ok((await p.locator('.board.is-min').count()) === 1 && await p.locator('.board .pane-head .menu').evaluate((m) => { const r = m.getBoundingClientRect(); return r.top > 0 && r.bottom <= window.innerHeight && [0.2, 0.8].every((y) => m.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height * y))) }), 'on the one line too, opening up, all of it in sight')
    await p.locator('.board .pane-head .menu-item', { hasText: 'Agent Map' }).click()
    ok(!!(await p.locator('.am').waitFor({ timeout: 8000 }).then(() => true, () => false)), "⋯'s Agent Map opens it")
    ok(!errors.length, 'no page errors on the computer', errors)
    await ctx.close()
  })

  // ---------- The Agents board on a small laptop ----------
  await part('small laptop', async () => {
    const room = (p) => p.evaluate(() => { const h = (s) => Math.round(document.querySelector(s)?.getBoundingClientRect().height || 0); return { board: h('.board-slot'), chat: h('.console'), all: window.innerHeight } })
    const at = async (p) => { await send(p, 'bridge-open-agent', { paneId: ag.paneId }); await p.locator('.board').waitFor({ timeout: 15000 }); await p.waitForTimeout(400) }
    const v = await page(b, kit.url, { width: 1280, height: 800 })
    await v.p.waitForSelector('.rail-nav-btn', { timeout: 30000 })
    await at(v.p)
    const first = await room(v.p)
    ok((await v.p.locator('.board.is-min').count()) === 1 && first.board > 0 && first.board < 70 && first.chat > first.all * 0.7, '1280x800: the board starts as one line, and the chat has the room', first)
    await shot(v.p, `${tag}fewer-buttons-board-1280x800`)
    for (const [what, id] of [['Home', 'view:home'], ['Meetings', 'view:meetings'], ['Insights', 'view:insights'], ['New', 'view:new']]) {
      await send(v.p, 'bridge-open-agent', { paneId: id })
      ok(!!(await until(async () => (await v.p.locator('.board').count()) === 0, 5000)), `no board under ${what}`)
    }
    await at(v.p)
    await v.p.locator('.board button[aria-label="Restore pane"]').click()
    const open = await until(async () => { const r = await room(v.p); return r.board > 200 && r }, 5000)
    ok(!!open && (await v.p.locator('.board .tile, .board .aline').count()) > 0, 'opened: the agents show', open || await room(v.p))
    await v.p.reload()
    await at(v.p)
    ok((await v.p.locator('.board.is-min').count()) === 0, 'and it stays open the next time: that was your choice', await room(v.p))
    ok(v.errors.length === 0, 'small laptop: no page errors', v.errors)
    await v.ctx.close()
    // A taller window the same; opened there and closed again, it stays closed.
    const w = await page(b, kit.url, { width: 1440, height: 950 })
    await w.p.waitForSelector('.rail-nav-btn', { timeout: 30000 })
    await at(w.p)
    ok((await w.p.locator('.board.is-min').count()) === 1 && (await room(w.p)).chat > 700, 'a taller window: one line too', await room(w.p))
    await w.p.locator('.board button[aria-label="Restore pane"]').click()
    ok(!!(await until(async () => (await room(w.p)).board > 200, 5000)), 'opened there', await room(w.p))
    await w.p.locator('.board button[aria-label="Minimize pane"]').click()
    await w.p.reload()
    await at(w.p)
    ok((await w.p.locator('.board.is-min').count()) === 1, 'closed there, it stays closed')
    await w.ctx.close()
  })

  // ---------- A phone ----------
  await part('phone', async () => {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true })
    await p.locator('.tabbar [role="tab"]').first().waitFor({ timeout: 30000 })
    await tapPlace(p, 'home')
    const top = p.locator('.hm-bar-top .hm-acts')
    await top.locator('.hm-menu-btn').waitFor({ timeout: 15000 })
    ok((await names(top.locator('button'))).join('|') === 'Add to Home|More' && await p.locator('.topbar .pt-btn').count() === 1, "the phone's Home: Add and ⋯ at the top, Talk once, in the top bar", await names(top.locator('button')))
    ok((await p.locator('.hm-bar .btn').count()) === 0, 'and no See Everything in the bar over the tiles')
    await top.locator('.hm-menu-btn').click()
    ok((await menuOf(p, '.hm-bar-top')).join('|') === 'Edit Home|See Everything', "its ⋯: Edit Home and See Everything", await menuOf(p, '.hm-bar-top'))
    await shot(p, `${tag}fewer-buttons-home-menu-390`)
    await top.locator('.hm-menu-btn').click()

    await tapPlace(p, 'agents')
    const acts = p.locator('.m-acts')
    await acts.locator('.m-acts-more').waitFor({ timeout: 15000 })
    ok((await names(acts.locator(':scope > button, :scope > span > button'))).join('|') === 'New Agent|More', "the phone's Agents: New Agent and ⋯", await names(acts.locator(':scope > button, :scope > span > button')))
    await acts.locator('.m-acts-more').click()
    ok((await menuOf(p, '.m-acts')).join('|') === 'Issues|Agent Map|Group and sort…', "its ⋯: Issues, Agent Map, Group and sort", await menuOf(p, '.m-acts'))
    const box = await p.locator('.m-acts .menu').boundingBox()
    ok(!!box && box.x >= 0 && box.x + box.width <= 390, 'its menu on the screen, not past its edge', box)
    await shot(p, `${tag}fewer-buttons-agents-menu-390`)
    await p.locator('.m-acts .menu-item', { hasText: 'Issues' }).click()
    ok(!!(await p.locator('.issues.phone').waitFor({ timeout: 8000 }).then(() => true, () => false)), "⋯'s Issues opens Issues")

    // An agent on the phone: the same ⋯, and Search's On This Screen.
    await send(p, 'bridge-open-agent', { paneId: ag.paneId })
    const head = p.locator('.console .pane-head').first()
    await head.locator('button[aria-label="More actions"]').waitFor({ timeout: 15000 })
    await head.locator('button[aria-label="More actions"]').click()
    const menu = await menuOf(p, '.console .pane-head')
    ok(menu.includes('Fork this conversation') && menu.includes("Open in the computer's terminal app"), "an agent's ⋯ on the phone: Fork and the computer's terminal app", menu)
    await head.locator('button[aria-label="More actions"]').click()
    const k = await onThisScreen(p, true)
    ok(k.includes('Fork this conversation'), "the phone's Search with the agent in front: its ⋯ under On This Screen", k)
    await closePalette(p)

    // Meetings on the phone: Transcribe a file under ⋯.
    await tapPlace(p, 'meetings')
    const more = p.locator('.m-meetings .mt-home-more')
    await more.waitFor({ timeout: 15000 })
    ok((await p.locator('.m-meetings .tf-btn').count()) === 0, "the phone's Meetings: no Transcribe a file button beside Start recording")
    await more.click()
    ok((await menuOf(p, '.m-meetings .pane-head')).includes('Transcribe a file…'), 'its ⋯: Transcribe a file…', await menuOf(p, '.m-meetings .pane-head'))
    ok(!errors.length, 'no page errors on the phone', errors)
    await ctx.close()
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
