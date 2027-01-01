// Quiet agents under Earlier in the app (src/settled.jsx), with the stand-in Claude Code, on a computer
// and a phone, light and dark:
//   the sidebar's rows say how long since anything happened; Settle and Snooze in a row's ⋯ and in the
//   agent's own, with Undo; what's settled folds under Earlier in its space, stays folded as you left
//   it, and a space with nothing else folds to its heading; reading finished work for two seconds
//   marks it seen, and only then; closing says what's kept, with Undo; the setting;
//   the Agents board and the phone fold the same way, idle ones as lines, Group and Sort under ⋯;
//   another computer's agents settle from here, there; and stay, greyed, once it's off.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startRelay, checks, until, sleep, browser, page, shot, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('settled-ui')
const relays = []
const kits = []
const kitWith = async (name) => {
  const rel = await startRelay(`settled-ui-${name.toLowerCase()}`)
  relays.push(rel)
  const k = await startKit(`settled-ui-${name.toLowerCase()}`, { env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(rel.relayFile)); return { BRIDGE_COMPUTER_NAME: name, BRIDGE_LINK_PING_MS: '1500' } } })
  kits.push(k)
  k.rel = rel
  k.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  await k.api('/setup', { name: 'Tester' })
  await k.api('/agents/catalog')
  return k
}
const launch = async (k, space, label, prompt = 'busy 1 1', workspaceId) => {
  const dir = path.join(k.home, 'code', space)
  fs.mkdirSync(dir, { recursive: true })
  return (await k.api('/agents/launch', { kind: 'claude', cwd: dir, label, ...(workspaceId ? { workspaceId } : { newSpace: space }), prompt })).paneId
}
const agentOf = async (k, id) => (await k.api('/fleet?all=1')).agents.find((a) => a.paneId === id)
const is = (k, id, pred, ms = 30000) => until(async () => { const a = await agentOf(k, id); return a && pred(a) ? a : null }, ms, 200)
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const row = (p, name) => p.locator('.rail .tab-row', { hasText: name })
// (Pointed at again when the list moved under the pointer: its ⋯ shows only on the row pointed at.)
const menuOn = async (p, name) => {
  for (let i = 0; ; i++) {
    await row(p, name).hover()
    try { return await row(p, name).locator('.tab-act').click({ timeout: 2000 }) } catch (e) { if (i > 4) throw e; await p.mouse.move(700, 300) }
  }
}
const item = (p, name) => p.locator('.menu .menu-item', { hasText: name })
const gone = (l, ms = 6000) => until(async () => (await l.count()) === 0, ms, 100)
const there = (l, ms = 8000) => l.first().waitFor({ timeout: ms }).then(() => true, () => false)
const small = (p, sel) => p.$$eval(sel, (xs) => xs.filter((x) => x.offsetParent).map((x) => { const r = x.getBoundingClientRect(); return [x.className, Math.round(r.width), Math.round(r.height)] }).filter(([, w, h]) => w < 40 || h < 40))
const wide = (p) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

try {
  const a = await kitWith('Studio')
  const c = await kitWith('Desk')
  await until(async () => (await a.api('/relay')).online && (await c.api('/relay')).online, 20000)
  const pairing = (await a.api('/relay/pair', {})).pairing
  await c.you('/machines', { link: `${a.rel.url} ${pairing.code}` })
  const desk = await until(async () => (await a.api('/machines')).machines.find((m) => m.name === 'Desk' && m.online), 30000)
  ok(!!desk, 'two computers, linked')

  for (const d of (await a.api('/machines')).newDevices || []) await a.you(`/relay/devices/${encodeURIComponent(d.id)}/keep`, {})
  const cart = await launch(a, 'shop', 'Fix the cart')
  const ws = (await agentOf(a, cart)).workspaceId
  const csv = await launch(a, 'shop', 'Add a CSV export with every column people asked for in the spring', 'busy 1 1', ws)
  const asks = await launch(a, 'shop', 'Deploy', 'ask npm run deploy', ws)
  const docs = await launch(a, 'docs', 'Rewrite the guide')
  const there1 = await launch(c, 'api', 'Rate limits')
  await launch(c, 'api', 'Webhooks')
  for (const id of [cart, csv, docs]) await is(a, id, (x) => x.status === 'done')
  await is(c, there1, (x) => x.status === 'done')
  await is(a, asks, (x) => x.status === 'blocked')

  // ---------- the sidebar ----------
  const { ctx, p, errors } = await page(b, a.url, { width: 1280, height: 800 })
  ok(await there(row(p, 'Fix the cart')), 'the sidebar lists them')
  ok(/^(now|\d+m)$/.test((await row(p, 'Fix the cart').locator('.since').innerText()).trim()), 'each row says how long since anything happened', await row(p, 'Fix the cart').locator('.since').innerText())
  await sleep(3500)
  ok((await agentOf(a, cart)).status === 'done', 'finished work only listed stays Done')
  await row(p, 'Fix the cart').locator('.tab-main').click()
  await sleep(900)
  const early = (await agentOf(a, cart)).status
  ok(early === 'done' && !!(await is(a, cart, (x) => x.status === 'idle', 6000)), 'opened and read for two seconds: seen', early)

  await menuOn(p, 'Fix the cart')
  await item(p, 'Settle').click()
  const fold = p.locator('.ws', { hasText: 'shop' }).locator('.earlier-fold')
  ok(await there(fold) && /Earlier \(1\)/.test(await fold.innerText()) && await gone(row(p, 'Fix the cart')), 'Settle in its ⋯: under Earlier (1), closed', await fold.innerText().catch(() => ''))
  ok(await there(p.locator('.undo-note', { hasText: 'Moved Fix the cart to Earlier' })), 'and a note says so')
  await shot(p, `${tag}settled-rail-light`)
  await p.locator('.undo-note button', { hasText: 'Undo' }).click()
  ok(await there(row(p, 'Fix the cart')) && await gone(fold), 'Undo: back in the list')
  await menuOn(p, 'Fix the cart'); await item(p, 'Settle').click()
  await there(fold)
  ok(await gone(p.locator('.undo-note'), 14000), 'the note goes by itself')
  await menuOn(p, 'Deploy'); await item(p, 'Settle').click()
  ok(await there(p.locator('.undo-note', { hasText: "waiting on you" })) && (await row(p, 'Deploy').count()) === 1, 'one that asks you something stays, and it says why')

  await menuOn(p, 'Add a CSV export'); await item(p, 'Snooze').click()
  const box = p.locator('.mt-dialog', { hasText: 'Snooze until' })
  ok(await there(box) && await there(box.locator('[data-snooze="tomorrow"]')) && await there(box.locator('[data-snooze="week"]')) && (await box.locator('input[type="datetime-local"]').count()) === 1, 'Snooze…: tomorrow, next week, or a time you pick')
  await shot(p, `${tag}settled-snooze-light`)
  await box.locator('[data-snooze="tomorrow"]').click()
  ok(!!(await is(a, csv, (x) => x.snoozed, 6000)) && await until(async () => /Earlier \(2\)/.test(await fold.innerText()), 6000, 100), 'under Earlier too', await fold.innerText())
  await fold.click()
  ok(await there(row(p, 'Add a CSV export')) && /9:00/.test(await row(p, 'Add a CSV export').locator('.since').innerText()), 'opened: with the time it comes back', await row(p, 'Add a CSV export').locator('.since').innerText().catch(() => ''))
  await shot(p, `${tag}settled-earlier-light`)
  await p.reload()
  ok(await there(row(p, 'Fix the cart'), 15000), 'it stays open as you left it')
  await row(p, 'Fix the cart').locator('.tab-main').click()
  ok(await there(p.locator('section.console', { hasText: 'Fix the cart' })), 'and one in it opens as any other')
  await sleep(2500)
  ok(!!(await agentOf(a, cart)).settled, 'looked at only: it stays there')
  await p.locator('section.console button[aria-label="More actions"]').first().click()
  ok(await there(item(p, 'Bring back')), 'its own ⋯ has Bring back')
  await p.keyboard.press('Escape')
  await a.api(`/agents/${encodeURIComponent(cart)}/prompt`, { text: 'and the totals?' })
  ok(!!(await is(a, cart, (x) => !x.settled)) && await until(async () => /Earlier \(1\)/.test(await fold.innerText()), 8000, 100), 'a message to it: back by itself')

  // A space with nothing else in it.
  const space = p.locator('.ws', { hasText: 'docs' })
  await menuOn(p, 'Rewrite the guide'); await item(p, 'Settle').click()
  ok(await until(async () => (await space.locator('.ws-fold').getAttribute('aria-expanded')) === 'false', 8000, 100) && (await row(p, 'Rewrite the guide').count()) === 0, 'its only agent settled: the space folds to its heading')
  await space.locator('.ws-fold').click()
  ok(await there(row(p, 'Rewrite the guide')), 'opened, it lists it at once')

  // ---------- another computer's ----------
  const rem = (name) => p.locator('.rmc-row', { hasText: name })
  ok(await there(rem('Rate limits'), 20000), 'Devices lists what runs on Desk')
  await rem('Rate limits').hover(); await rem('Rate limits').locator('.tab-act').click()
  await item(p, 'Settle').click()
  ok(!!(await is(c, there1, (x) => x.settled, 8000)), 'settled from here, on Desk itself')
  const far = p.locator('.rmc .earlier-fold')
  ok(await there(far, 20000) && await gone(rem('Rate limits')), 'and under Earlier here')
  await shot(p, `${tag}settled-devices-light`)
  // (What waits to go back in a message box there: a page here gets it, a program with the key doesn't.)
  const back = (who) => who(`/m/${desk.id}/api/not-sent`)
  const mine = await back((u) => p.evaluate((x) => fetch(x, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ by: 'here' }) }).then(async (r) => [r.status, await r.json()]), u))
  const program = await a.api('/not-sent', { by: 'program' }).then(() => 'given', (e) => String(e.message))
  ok(mine[0] === 200 && Array.isArray(mine[1].list) && /message box, in Bridge AI itself|403/.test(program), 'what was never sent on Desk comes back to a page here, and to no program', { mine, program })

  // ---------- closing ----------
  let asked = ''
  p.on('dialog', (d) => { asked = d.message(); d.accept() })
  await is(a, cart, (x) => x.status !== 'working')
  await menuOn(p, 'Fix the cart'); await item(p, 'Close tab').click()
  ok(/conversation is kept, and you can open it again from History/.test(asked), 'closing says the conversation is kept', asked)
  ok(await there(p.locator('.undo-note', { hasText: 'Closed' })) && await gone(row(p, 'Fix the cart')), 'closed, with a note')
  await p.locator('.undo-note button', { hasText: 'Undo' }).click()
  ok(await there(row(p, 'Fix the cart'), 20000), 'Undo opens it again')
  const again = (await a.api('/fleet')).agents.find((x) => /Fix the cart/.test(`${x.tab} ${x.title}`))
  ok(!!again && again.workspaceId === ws, 'in its space', again && [again.workspaceId, ws])

  // ---------- the setting ----------
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'agents' } })))
  const line = p.locator('[data-setting="settle-after"]')
  ok(await there(line, 15000) && await line.locator('select').inputValue() === '7' && /more than 20 agents/.test(await line.innerText()), 'Settings: Move quiet agents to Earlier after, 7 days, and only with many')
  await line.scrollIntoViewIfNeeded()
  await shot(p, `${tag}settled-setting-light`)
  await line.locator('select').selectOption('3')
  ok(!!(await until(async () => (await a.api('/settings')).effective.settleAfter === 3, 6000, 200)), 'and it is kept')
  await p.keyboard.press('Escape')
  ok(await wide(p) <= 1 && !errors.length, 'nothing wider than the window, no errors', errors)
  await ctx.close()

  // ---------- dark, and the board ----------
  const d = await page(b, a.url, { width: 1280, height: 900, mode: 'dark', store: { 'cc-rail-earlier': { [ws]: true }, 'cc-board-earlier': true } })
  await there(d.p.locator('.board, .rail'), 15000)
  await there(row(d.p, 'Deploy'), 15000)
  await row(d.p, 'Deploy').locator('.tab-main').click() // (The board is under an agent's Chat, one line until it's opened.)
  await d.p.locator('.board.is-min button[aria-label="Restore pane"]').click({ timeout: 8000 })
  await sleep(1500)
  await shot(d.p, `${tag}settled-board-dark`)
  ok(await there(d.p.locator('.board .board-earlier .aline')) && /2/.test(await d.p.locator('.board .earlier-fold').innerText()), 'the Agents board: Earlier at its end, each one line', await d.p.locator('.board .earlier-fold').innerText().catch(() => 'no board'))
  ok(!d.errors.length, 'no errors', d.errors)
  await d.ctx.close()

  // ---------- a phone ----------
  for (const mode of ['light', 'dark']) {
    const f = await page(b, a.url, { phone: true, mode })
    await f.p.locator('.tabbar button', { hasText: 'Agents' }).click()
    ok(await there(f.p.locator('.board .tile'), 15000), `${mode} phone: Agents`)
    const top = await f.p.locator('.board .tile').first().evaluate((e) => Math.round(e.getBoundingClientRect().top))
    ok(top < 330 && (await f.p.locator('.board-controls').count()) === 0, 'the first agent is near the top, with no Group and Sort above it', top)
    const pf = f.p.locator('.board .earlier-fold')
    await pf.scrollIntoViewIfNeeded()
    ok(/Earlier \(2\)/.test(await pf.innerText()), 'Earlier at the end')
    await shot(f.p, `${tag}settled-phone-${mode}`)
    await pf.click()
    ok(await there(f.p.locator('.board-earlier .aline')), 'opened: one line each')
    await f.p.locator('.board-earlier .aline').last().scrollIntoViewIfNeeded()
    ok(!(await small(f.p, '.aline-main, .aline-more, .earlier-fold, .m-acts button')).length, 'each at least 40 px to tap', await small(f.p, '.aline-main, .aline-more, .earlier-fold, .m-acts button'))
    await shot(f.p, `${tag}settled-phone-earlier-${mode}`)
    if (mode === 'light') {
      await f.p.locator('.board-earlier .aline', { hasText: 'Rewrite the guide' }).locator('.aline-more').tap()
      await shot(f.p, `${tag}settled-phone-menu-light`)
      await sleep(200)
      const items = await f.p.$$eval('.menu .menu-item', (xs) => xs.map((x) => { const r = x.getBoundingClientRect(); return [x.innerText.trim(), Math.round(r.height), x.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) && x.contains(document.elementFromPoint(r.left + 8, r.bottom - 3))] }))
      ok(items.length >= 2 && items.every(([, h, inn]) => h >= 40 && inn), 'its menu fits and is easy to tap', items)
      await item(f.p, 'Bring back').tap()
      ok(!!(await is(a, docs, (x) => !x.settled, 6000)) && await there(f.p.locator('.undo-note')), 'Bring back')
      const note = await f.p.locator('.undo-note').evaluate((e) => { const r = e.getBoundingClientRect(), t = document.querySelector('.tabbar').getBoundingClientRect(); return [r.bottom <= t.top, r.left >= 0, r.right <= innerWidth] })
      ok(note.every(Boolean), 'the note is over the tabs, not on them', note)
      await f.p.locator('.undo-note button').tap()
      ok(!!(await is(a, docs, (x) => x.settled, 6000)), 'and Undo there')
    } else {
      await f.p.locator('.m-acts-more').tap()
      await item(f.p, 'Group and sort').tap()
      ok(await there(f.p.locator('.mt-dialog .board-group-select')), 'Group and Sort under ⋯')
      await shot(f.p, `${tag}settled-phone-group-dark`)
      await f.p.locator('.mt-dialog .btn', { hasText: 'Done' }).tap()
      await f.p.locator('.board-earlier .aline', { hasText: 'Rewrite the guide' }).locator('.aline-more').tap()
      await item(f.p, 'Snooze').tap()
      await there(f.p.locator('.mt-dialog .snooze-opt'))
      ok(await f.p.locator('.mt-dialog').evaluate((e) => { const d = e.getBoundingClientRect(); return [...e.querySelectorAll('.snooze-opt, .snooze-own .btn')].every((x) => d.right - x.getBoundingClientRect().right >= 12) }), 'and inside its box')
      ok(!(await small(f.p, '.snooze-opt, .snooze-own input, .snooze-own .btn')).length, 'Snooze is easy to tap', await small(f.p, '.snooze-opt, .snooze-own input, .snooze-own .btn'))
      await shot(f.p, `${tag}settled-phone-snooze-dark`)
    }
    ok(await wide(f.p) <= 1 && !f.errors.length, 'fits its width, no errors', f.errors)
    await f.ctx.close()
  }

  // ---------- Desk off ----------
  await c.stop()
  const o = await page(b, a.url, { width: 1280, height: 800 })
  const off = o.p.locator('.rmc.off')
  ok(await there(off, 60000) && await there(off.locator('.rmc-row', { hasText: 'Webhooks' })) && /Last seen/.test(await off.locator('.rmc-sub').innerText()), 'Desk off: its agents stay, greyed, with when it was last seen', await off.innerText().catch(() => ''))
  ok(await off.locator('.rmc-agent').first().isDisabled(), 'and don\'t open meanwhile')
  await shot(o.p, `${tag}settled-devices-off-light`)
  await o.ctx.close()
} catch (e) {
  ok(false, `stopped: ${e.message}`, e.stack?.split('\n').slice(1, 4).join(' '))
} finally { await b.close(); for (const k of kits) await k.stop(); for (const r of relays) await r.stop?.() }
process.exit(done().fail ? 1 : 0)
