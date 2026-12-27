// Accounts, with two Claude Code accounts and a stand-in Claude Code (stand-ins/claude.cjs), in the
// browser named by BRIDGE_TEST_BROWSER, in a light and a dark theme: the message box's chip says
// which account a conversation is on and its menu continues it on the other (it starts again there,
// same conversation), not while it's working; the agent's header has no second switcher; the top
// bar's menu says it's the account new agents start on. And a usage limit: Chat says when it resets
// and whether it carries on by itself, and Continue now moves it to the other account and tells it
// to carry on. What's in the message box goes with the conversation to the pane that takes its
// place, and the window doesn't load again: on another account, restarted on another model (Gemini
// CLI, stand-ins/agent-tui.cjs, restarts to switch), handed to another agent, and closed then resumed from
// History's Closed agents. One closed before it got as far as a conversation: Closed agents says so,
// on a computer and a phone, and Start fresh starts it under its name in a new conversation.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { startKit, checks, until, browser, page, shot, solid, noServiceWorker, TEST } from '../lib/harness.mjs'
import { openPicker, pickerRows, pickerSide, pickerSides } from '../lib/picker.mjs'

const { ok, done } = checks('chat-account')
const kit = await startKit('chat-account')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
try {
  await kit.api('/setup', { name: 'Tester' })
  // Look for agents again, as the app does after an install: the server looked before the stand-in was there.
  ok((await kit.api('/agents/catalog')).some((a) => a.kind === 'claude' && a.installed), 'the stand-in Claude Code is found')
  const work = await kit.api('/accounts', { kind: 'claude', label: 'Work' })
  ok(/^claude-/.test(work.id), 'a second Claude Code account, Work', work)
  const dir = path.join(kit.home, 'billing')
  fs.mkdirSync(dir, { recursive: true })
  const agentOf = async (pred) => ((await kit.api('/fleet')).agents || []).find(pred)
  // A Claude Code agent done working, its conversation in its log. A new pane is listed idle, with
  // the session it's given, from the moment it opens, before its Claude Code has started (on
  // Windows, a second or more): one moved, handed off or closed then has no conversation to go on
  // with, and Resume starts a new one.
  const settled = async (paneId) => {
    const a = await until(() => agentOf((x) => x.paneId === paneId && x.sessionId && x.status !== 'working' && x.status !== 'unknown'), 60000, 1000)
    const logged = a && await until(async () => (await kit.api(`/agents/${encodeURIComponent(paneId)}/transcript`).catch(() => null))?.messages?.length > 0, 30000, 300)
    return logged ? a : null
  }
  // A draft typed in an agent's message box, with a mark on the window that a reload would take away.
  const typeDraft = async (p, pane, text) => {
    await p.locator(`textarea[data-composer="${pane}"]`).fill(text)
    await p.evaluate(() => { window.__stayed = true })
  }
  // That draft in the message box of the pane that took over, none left for the old one, and the mark still there.
  const carried = async (p, from, to, text) => {
    const box = p.locator(`textarea[data-composer="${to}"]`)
    const got = !!to && !!(await until(async () => (await box.inputValue().catch(() => null)) === text, 15000))
    const was = await p.evaluate((k) => ({ stayed: window.__stayed === true, left: localStorage.getItem(k) }), `cc-draft-${from}`)
    return { ok: got && was.stayed && !was.left, box: await box.inputValue().catch(() => null), ...was }
  }

  for (const look of [{ mode: 'light', theme: 'sky' }, { mode: 'dark', theme: 'midnight' }]) {
    const t = look.theme
    const label = `Billing ${t}`
    const one = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label, newSpace: label, prompt: 'idle' })
    const first = await settled(one.paneId)
    ok(!!first, `${t}: a Claude Code agent with a conversation, done working`, await agentOf((a) => a.paneId === one.paneId))
    const { ctx, p, errors } = await page(b, kit.url, look)
    p.on('dialog', (d) => d.accept())
    await p.locator('.tab-main', { hasText: label }).first().click({ timeout: 20000 })
    const chip = p.locator('.model-chip').first()
    ok(!!(await until(async () => (await chip.locator('.mc-acct').innerText().catch(() => '')).trim() === 'Your usual login', 15000)), `${t}: the message box's chip says the account it's on (your usual login, not "Default")`, await chip.innerText().catch(() => ''))
    ok((await p.locator('.pane-head .acct-tag, .pane-head .acct-chip, .pane-sub .acct-chip').count()) === 0, `${t}: the agent's header has no switcher of its own`)
    const draft = `Then the ${t} invoices`
    await typeDraft(p, one.paneId, draft)
    await openPicker(p, chip)
    ok(await solid(p, '.mpk'), `${t}: its picker is solid`)
    const sides = (await pickerSides(p)).filter((x) => /Claude Code|Continue on/.test(x.name))
    ok(sides.map((x) => x.name).join('|') === 'Claude Code, Your usual login|Continue on Work' && sides[0].on && new Set(sides.map((x) => x.letter)).size === 2, `${t}: its accounts are at its side, each with a letter of its own, the one it's on first shown`, sides)
    await pickerSide(p, 'Continue on Work')
    await shot(p, `${tag}account-menu-${t}`)
    await p.locator('.mpk').getByRole('button', { name: 'Continue on Work', exact: true }).click()
    // It starts again on Work, the same conversation, and the app opens it.
    const moved = await until(() => agentOf((a) => a.sessionId === first.sessionId && a.paneId !== first.paneId && a.accountId === work.id), 30000, 500)
    ok(!!moved, `${t}: the conversation continues on Work`, ((await kit.api('/fleet')).agents || []).map((a) => ({ pane: a.paneId, session: a.sessionId, account: a.accountId })))
    ok(!!(await until(async () => (await p.locator('.model-chip .mc-acct').first().innerText().catch(() => '')).trim() === 'Work', 20000)), `${t}: and its chip says Work`, await p.locator('.model-chip').first().innerText().catch(() => ''))
    const went = await carried(p, first.paneId, moved?.paneId, draft)
    ok(went.ok, `${t}: what was in its message box is in the new one's, and the window didn't load again`, went)
    // Not while it's working.
    const busy = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: `${label} busy`, newSpace: label })
    await until(() => agentOf((a) => a.paneId === busy.paneId && a.sessionId && a.status === 'working'), 60000, 1000)
    await p.locator('.tab-main', { hasText: `${label} busy` }).first().click({ timeout: 20000 })
    await until(async () => (await p.locator('.model-chip .mc-acct').count()) > 0 && (await p.locator('.state-tag.st-working').count()) > 0, 15000)
    await p.locator('.model-chip').first().click()
    const m2 = p.locator('.mpk')
    await m2.waitFor({ timeout: 5000 }).catch(() => {})
    await pickerSide(p, 'Continue on Work')
    ok(/It's working\. Another account can pick it up once it's done/.test(await m2.innerText().catch(() => '')) && !(await m2.getByRole('button', { name: 'Continue on Work', exact: true }).count()) && (await pickerRows(p)).every((x) => x.off), `${t}: while it's working the other account waits, and says why`)
    await p.keyboard.press('Escape')
    // The top bar's menu is for new agents (from usage, in its Status menu).
    await p.locator('.topbar .status-btn').click()
    await p.locator('.status-pop .usage-chip').click()
    const top = await until(() => p.locator('.acct-pop.top').innerText().catch(() => ''), 5000) || ''
    ok(/New Claude agents start on/i.test(top), `${t}: the top bar's account menu says it's for new agents`, top)
    await p.keyboard.press('Escape')
    ok(errors.length === 0, `${t}: no page errors`, errors)
    await ctx.close()
  }

  // A usage limit. The 5-hour one: Claude Code carries on by itself at the reset, and Chat says so.
  const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
  p.on('dialog', (d) => d.accept())
  const openIdle = async (label, prompt) => {
    const l = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label, newSpace: label, prompt })
    const a = await until(() => agentOf((x) => x.paneId === l.paneId && x.sessionId && x.status !== 'working' && x.status !== 'unknown'), 60000, 1000)
    // And its whole log written, the limit last: the stand-in draws its screen first, so it looked
    // done while what it has running wasn't in its log yet, and the tray under the chat, read then,
    // only looked again 15 seconds later (Claude Code writes its log as it works).
    await until(async () => !!(await kit.api(`/agents/${encodeURIComponent(l.paneId)}/transcript`).catch(() => null))?.limit, 30000, 500)
    await p.locator('.tab-main', { hasText: label }).first().click({ timeout: 20000 })
    return a
  }
  await openIdle('Billing limit', 'limit')
  const card = p.locator('.chat-limit')
  ok(!!(await until(() => card.isVisible(), 15000)), 'at a usage limit, Chat says so')
  const five = await card.innerText()
  ok(/Claude Code hit its session limit/.test(five) && /Resets 3:10am/.test(five) && /It carries on by itself at 3:10am/.test(five), 'the 5-hour one: when it resets, and that it carries on by itself then', five)
  ok(/Continue now on Work/.test(five), 'with the other account to carry on with now', five)
  await shot(p, `${tag}usage-limit-sky`)
  // The weekly one doesn't carry on by itself: Continue now on Work.
  const weekly = await openIdle('Billing weekly', 'weekly limit')
  ok(!!(await until(async () => /weekly limit/.test(await card.innerText().catch(() => '')), 15000)), 'the weekly one too')
  const wk = await card.innerText()
  ok(/Resets Oct 29 at 5am/.test(wk) && /It won't carry on by itself/.test(wk), "the weekly one: it won't carry on by itself", wk)
  // What it has running opens under the chat, which keeps its end in view: the card and its
  // buttons, rather than out of sight until the chat jumps to them.
  const atEnd = () => p.evaluate(() => { const c = document.querySelector('.chat-limit')?.closest('.chat'); return !!c && c.scrollHeight - c.scrollTop - c.clientHeight < 2 })
  // (As it's drawn: the chat is put back at its end when it's laid out, the frame after the tray.)
  const trayUp = await p.locator('.sa-tray').first().waitFor({ timeout: 15000 }).then(() => true, () => false)
  const ended = trayUp && await until(atEnd, 3000)
  // (If not: whether the tray came, and where the chat was.)
  const scroll = () => p.evaluate(() => { const c = document.querySelector('.chat-limit')?.closest('.chat'); return c && { scrollHeight: c.scrollHeight, scrollTop: c.scrollTop, clientHeight: c.clientHeight } })
  ok(trayUp && !!ended, 'what it has running opens under the chat, and the chat keeps its end in view, the card with its buttons', ended ? undefined : { trayUp, chat: await scroll() })
  await card.locator('button', { hasText: 'Continue now on Work' }).click()
  const onWork = await until(() => agentOf((a) => a.sessionId === weekly.sessionId && a.paneId !== weekly.paneId && a.accountId === work.id), 30000, 500)
  ok(!!onWork, 'Continue now: the conversation goes on on Work', ((await kit.api('/fleet')).agents || []).map((a) => ({ pane: a.paneId, session: a.sessionId, account: a.accountId })))
  const typed = () => { try { return fs.readFileSync(path.join(kit.home, 'claude-typed.log'), 'utf8') } catch { return '' } }
  const told = onWork && await until(() => /Continue from where you stopped\./.test(typed()), 30000, 1000)
  ok(!!told, 'and it is told to carry on from where it stopped', onWork && { typed: typed(), queued: ((await kit.api('/fleet')).queue || {})[onWork.paneId], status: (await agentOf((a) => a.paneId === onWork.paneId))?.status })
  // Stopped at its weekly limit with its working line still on screen (Claude Code can leave it up):
  // it isn't working, so Chat says it hit its limit, and the account menu moves it to Work.
  {
    const s = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Billing stuck', newSpace: 'Billing stuck', prompt: 'stuck weekly limit' })
    const stuck = await until(() => agentOf((a) => a.paneId === s.paneId && a.sessionId && a.status === 'working'), 60000, 1000)
    ok(!!stuck, 'an agent at its weekly limit, its screen still showing it working', await agentOf((a) => a.paneId === s.paneId))
    await p.locator('.tab-main', { hasText: 'Billing stuck' }).first().click({ timeout: 20000 })
    ok(!!(await until(async () => /weekly limit/.test(await card.innerText().catch(() => '')), 15000)) && (await p.locator('.chat-live, .live-activity').count()) === 0, 'Chat says it hit its weekly limit, not that it is working', await p.locator('.console-body').innerText().catch(() => ''))
    await p.locator('.model-chip').first().click()
    const m = p.locator('.mpk')
    await m.waitFor({ timeout: 5000 }).catch(() => {})
    await pickerSide(p, 'Continue on Work')
    const said = await m.innerText().catch(() => '')
    const toWork = m.getByRole('button', { name: 'Continue on Work', exact: true })
    ok(/stopped at its usage limit/.test(said) && !/It's working/.test(said) && !(await toWork.isDisabled()), 'the account menu: another account can pick it up now', said)
    await toWork.click()
    const moved = await until(() => agentOf((a) => a.sessionId === stuck.sessionId && a.paneId !== stuck.paneId && a.accountId === work.id), 30000, 500)
    ok(!!moved, 'and it goes on on Work', ((await kit.api('/fleet')).agents || []).map((a) => ({ pane: a.paneId, session: a.sessionId, account: a.accountId })))
  }
  ok(errors.length === 0, 'usage limit: no page errors', errors)
  await ctx.close()

  // Your usual login taken off the list while an agent is still on it: the agent goes by the
  // account it's signed in as when that's one you listed (Work here), else by its email, never
  // "Your usual login". The quota feed's answer is laid over, as plan usage reads real accounts
  // (with no service worker: in WebKit what a page asks for once one has it skips the test's route).
  {
    const usualOn = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Usual', newSpace: 'Usual', prompt: 'idle', account: 'claude-default' })
    await until(() => agentOf((a) => a.paneId === usualOn.paneId && a.sessionId && a.status !== 'working' && a.status !== 'unknown'), 60000, 1000)
    const chipFor = async (same) => {
      const { ctx: c2, p: p2 } = await page(b, kit.url, { before: async (c) => {
        await noServiceWorker(c)
        await c.route(/\/api\/quota(\?|$)/, async (route) => {
          const r = await route.fetch()
          const j = await r.json()
          const g = (j.accounts || []).find((x) => x.kind === 'claude')
          if (g) { g.usualHidden = true; g.accounts = g.accounts.filter((a) => a.id !== 'claude-default'); g.usual = { id: 'claude-default', label: 'Your usual login', isDefault: true, named: false, usable: false, status: 'pending', windows: [], signedIn: true, account: { email: 'pat.lee@example.com', organization: null }, sameAs: same } }
          await route.fulfill({ response: r, json: j })
        })
      } })
      await p2.locator('.tab-main', { hasText: 'Usual' }).first().click({ timeout: 20000 })
      const acct = () => p2.locator('.model-chip .mc-acct').first().innerText().then((x) => x.trim(), () => '')
      const want = same ? (x) => x === 'Work' : (x) => /^pa•••@example\.com$/.test(x)
      await until(async () => want(await acct()), 15000)
      const got = await acct()
      await c2.close()
      return got
    }
    const asWork = await chipFor(work.id)
    ok(asWork === 'Work', "your usual login off the list, signed in as Work: the agent's chip says Work", asWork)
    const asNone = await chipFor(null)
    ok(/^pa•••@example\.com$/.test(asNone), 'signed in as none you listed: who it is, its email mostly hidden', asNone)
  }

  // Restarted on another model (Gemini CLI restarts to switch: Claude Code, Codex and Antigravity CLI
  // switch in place, model-sync-ui), then handed to another agent: what was in the message box goes
  // too, and the window doesn't load again.
  {
    kit.program('gemini', fs.readFileSync(path.join(TEST, 'stand-ins', 'agent-tui.cjs'), 'utf8'))
    // (And Codex, to hand off to below.)
    kit.program('codex', fs.readFileSync(path.join(TEST, 'stand-ins', 'codex.cjs'), 'utf8'))
    fs.mkdirSync(path.join(kit.home, '.codex'), { recursive: true })
    fs.writeFileSync(path.join(kit.home, '.codex', 'auth.json'), JSON.stringify({ tokens: { id_token: 'stand-in' } }))
    const found = await kit.api('/agents/catalog')
    ok(found.some((a) => a.kind === 'gemini' && a.installed) && found.some((a) => a.kind === 'codex' && a.installed), 'the stand-in Gemini CLI and Codex are found')
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'dark', theme: 'midnight' })
    p.on('dialog', (d) => d.accept())
    // (With a first message: its conversation, and its log, come with one.)
    const l = await kit.api('/agents/launch', { kind: 'gemini', cwd: dir, label: 'Ledger', newSpace: 'Ledger', prompt: 'Start the ledger' })
    const cx = await until(() => agentOf((a) => a.paneId === l.paneId && a.sessionId && a.status !== 'working' && a.status !== 'unknown'), 60000, 1000)
    ok(!!cx, 'a Gemini CLI agent with a conversation', await agentOf((a) => a.paneId === l.paneId))
    await p.locator('.tab-main', { hasText: 'Ledger' }).first().click({ timeout: 20000 })
    const tabCountBefore = await p.locator('.ws-tab').count()
    const tabIdxBefore = await p.locator('.ws-tab').evaluateAll((els) => els.findIndex((e) => /Ledger/.test(e.textContent || '')))
    await typeDraft(p, l.paneId, 'Then the March ledger')
    await p.locator('.model-chip').first().click()
    await p.locator('.mpk-search input').fill('gemini-4-carbon')
    await p.locator('.mpk [data-model="gemini-4-carbon"]').click()
    const back = await until(() => agentOf((a) => a.sessionId === cx?.sessionId && a.paneId !== l.paneId), 30000, 500)
    const started = () => { try { return fs.readFileSync(path.join(kit.home, 'tui-started.log'), 'utf8').trim().split('\n').map((x) => JSON.parse(x)).filter((x) => x.kind === 'gemini').map((x) => x.args) } catch { return [] } }
    // The new pane is listed before its Gemini CLI has started (on Windows, a while before), so wait for that.
    const resumed = await until(() => started().some((x) => x.join(' ').includes('-m gemini-4-carbon') && x.join(' ').includes(`--resume ${cx?.sessionId}`)), 20000, 300)
    ok(!!back && resumed, 'Gemini CLI restarts on gemini-4-carbon, with the same conversation', { back, started: started() })
    const restarted = await carried(p, l.paneId, back?.paneId, 'Then the March ledger')
    const tabCountAfter = await p.locator('.ws-tab').count()
    const tabIdxAfter = await p.locator('.ws-tab').evaluateAll((els) => els.findIndex((e) => /Ledger/.test(e.textContent || '')))
    ok(restarted.ok && tabCountAfter === tabCountBefore && tabIdxAfter === tabIdxBefore, "restarted: swaps in place at the same tab slot, carries the message box draft, and doesn't reload the window", { restarted, tabCountBefore, tabCountAfter, tabIdxBefore, tabIdxAfter })

    const h = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Handover', newSpace: 'Handover', prompt: 'idle' })
    const cl = await settled(h.paneId)
    ok(!!cl, 'a Claude Code agent to hand off, done working', await agentOf((a) => a.paneId === h.paneId))
    await p.locator('.tab-main', { hasText: 'Handover' }).first().click({ timeout: 20000 })
    await typeDraft(p, h.paneId, 'Then the April ledger')
    // (Its space has a Codex account of its own: Hand Off shows that one, and starts on it.)
    const cxWork = await kit.api('/accounts', { kind: 'codex', label: 'Client' })
    const cxDir = path.join(kit.data, 'accounts', cxWork.id)
    fs.mkdirSync(cxDir, { recursive: true })
    fs.writeFileSync(path.join(cxDir, 'auth.json'), JSON.stringify({ tokens: { id_token: 'stand-in' } }))
    const its = (await agentOf((a) => a.paneId === h.paneId)).workspaceId
    await kit.api(`/workspaces/${encodeURIComponent(its)}/account`, { kind: 'codex', account: cxWork.id })
    // Hand Off opened while the agent works says to wait, and can be pressed as soon as it's done,
    // without closing the panel and opening it again.
    const wk = await kit.api('/agents/launch', { kind: 'claude', cwd: kit.home, label: 'Working', newSpace: 'Working', prompt: 'busy 1 12' })
    await until(async () => ['done', 'idle'].includes((await agentOf((x) => x.paneId === wk.paneId))?.status), 30000, 300)
    await kit.api(`/workspaces/${encodeURIComponent((await agentOf((x) => x.paneId === wk.paneId)).workspaceId)}/account`, { kind: 'codex', account: cxWork.id })
    await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })), wk.paneId)
    await kit.api(`/agents/${encodeURIComponent(wk.paneId)}/prompt`, { text: 'A longer one' })
    await until(async () => (await agentOf((x) => x.paneId === wk.paneId))?.status === 'working', 8000, 100)
    await p.locator('.model-chip').first().click()
    await pickerSide(p, 'Hand off to Codex, Client')
    await until(async () => (await pickerRows(p)).some((x) => !x.off), 8000)
    await p.locator('.mpk .mpk-item:not(:disabled)').first().click()
    const wait = p.locator('.ho-pop .ho-warn'), go = p.locator('.ho-pop button[type="submit"]')
    const held = await until(async () => /is working\. Hand off once it's done/.test(await wait.innerText().catch(() => '')) && await go.isDisabled(), 8000, 100)
    const free = await until(async () => !(await wait.count()) && await go.isEnabled(), 25000, 200)
    ok(!!held && !!free && ['done', 'idle'].includes((await agentOf((x) => x.paneId === wk.paneId))?.status), 'Hand Off opened while the agent works: held until it is done, then ready by itself', { held: !!held, free: !!free, says: await wait.innerText().catch(() => '') })
    await p.locator('.ho-pop .ho-back').click()
    await p.keyboard.press('Escape')
    await p.keyboard.press('Escape')
    await kit.api(`/tabs/${encodeURIComponent((await agentOf((x) => x.paneId === wk.paneId))?.tabId)}/close`, {}).catch(() => {})
    await p.locator('.tab-main', { hasText: 'Handover' }).first().click({ timeout: 20000 })
    const before = new Set(((await kit.api('/fleet')).agents || []).map((a) => a.paneId))
    await p.locator('.model-chip').first().click()
    // (At its side the space's own Codex account: one of its models picked, and the panel says what goes.)
    await pickerSide(p, 'Hand off to Codex, Client')
    await until(async () => (await pickerRows(p)).some((x) => !x.off), 8000)
    await p.locator('.mpk .mpk-item:not(:disabled)').first().click()
    const acct = p.locator('.ho-pop .ho-pick select').first()
    await acct.waitFor({ timeout: 10000 })
    ok(await acct.inputValue() === cxWork.id && /account this space uses/.test(await p.locator('.ho-pop').innerText()), 'Hand Off starts at the space\'s own account, and says so', await acct.inputValue())
    const tops = await p.locator('.ho-pop .ho-pick :is(select, .ms-btn)').evaluateAll((l) => l.map((x) => Math.round(x.getBoundingClientRect().top)))
    ok(tops.length === 2 && tops[0] === tops[1], 'with Account and Model in line, whatever is said under one', tops)
    await p.waitForTimeout(500)
    await shot(p, `${tag}hand-off-space-account`)
    await p.locator('.ho-pop button[type="submit"]').click()
    const to = await until(() => agentOf((a) => a.kind === 'codex' && !before.has(a.paneId)), 30000, 500)
    ok(!!to && !(await agentOf((a) => a.paneId === h.paneId)), 'handed to Codex, in a new pane, the old one closed', ((await kit.api('/fleet')).agents || []).map((a) => ({ pane: a.paneId, kind: a.kind, tab: a.tab })))
    ok(to?.accountId === cxWork.id && !to.offSpace, 'the new agent is on it, not on your default', { account: to?.accountId, off: to?.offSpace })
    const handed = await carried(p, h.paneId, to?.paneId, 'Then the April ledger')
    ok(handed.ok, "handed off: what was in its message box is in the new agent's, and the window didn't load again", handed)
    ok(errors.length === 0, 'restart and hand-off: no page errors', errors)
    await ctx.close()
  }

  // Closed, then resumed from History's Closed agents in a new pane: Closed agents keeps the pane it
  // was in, so what was in its message box goes too, and the window doesn't load again.
  {
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
    p.on('dialog', (d) => d.accept())
    const l = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Payroll', newSpace: 'Payroll', prompt: 'idle' })
    const was = await settled(l.paneId)
    ok(!!was, 'a Claude Code agent to close, done working', await agentOf((a) => a.paneId === l.paneId))
    await p.locator('.tab-main', { hasText: 'Payroll' }).first().click({ timeout: 20000 })
    await typeDraft(p, l.paneId, 'Then the June payroll')
    // Kept in this browser (250 ms after it's typed) before it closes.
    await until(() => p.evaluate((k) => !!localStorage.getItem(k), `cc-draft-${l.paneId}`), 5000, 100)
    await kit.api(`/tabs/${encodeURIComponent(was?.tabId || '')}/close`, {})
    const closed = await until(async () => ((await kit.api('/archive')).items || []).find((x) => x.sessionId === was?.sessionId), 15000, 300)
    ok(closed?.oldPaneId === l.paneId && !closed.paneId, 'closed: Closed agents lists it, with the pane it was in', closed)
    await p.keyboard.press('ControlOrMeta+Shift+KeyF')
    await p.locator('.modal.history .hist-item', { hasText: 'Payroll' }).first().locator('button', { hasText: 'Resume' }).click({ timeout: 10000 })
    const back = await until(() => agentOf((a) => a.sessionId === was?.sessionId && a.paneId !== l.paneId), 30000, 500)
    ok(!!back, 'Resume: the same conversation, in a new pane', ((await kit.api('/fleet')).agents || []).map((a) => ({ pane: a.paneId, session: a.sessionId, tab: a.tab })))
    const resumed = await carried(p, l.paneId, back?.paneId, 'Then the June payroll')
    ok(resumed.ok, "resumed from Closed agents: what was in its message box is in the new one's, and the window didn't load again", resumed)
    ok(errors.length === 0, 'closed and resumed: no page errors', errors)
    await ctx.close()
  }

  // One closed before it got as far as a conversation (its Claude Code never wrote its log; here,
  // its log taken away once it's closed): Closed agents says so, on a computer and on a phone, and
  // Start fresh starts it under its name in a new conversation, rather than a Resume that quietly
  // isn't one.
  {
    const l = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Ledger', newSpace: 'Ledger', prompt: 'idle' })
    const was = await settled(l.paneId)
    ok(!!was, 'a Claude Code agent to close before its conversation, done working', await agentOf((a) => a.paneId === l.paneId))
    await kit.api(`/tabs/${encodeURIComponent(was?.tabId || '')}/close`, {})
    await until(async () => ((await kit.api('/archive')).items || []).some((x) => x.sessionId === was?.sessionId), 15000, 300)
    const projects = path.join(kit.home, '.claude', 'projects')
    for (const f of fs.readdirSync(projects, { recursive: true }).map(String).filter((x) => x.endsWith(`${was?.sessionId}.jsonl`))) fs.rmSync(path.join(projects, f))
    const listed = ((await kit.api('/archive')).items || []).find((x) => x.sessionId === was?.sessionId)
    ok(listed?.never === true && !listed.paneId, 'Closed agents knows it never got as far as a conversation', listed)
    const said = 'Ledger never got as far as a conversation, so it starts fresh.'
    for (const phone of [false, true]) {
      const shape = phone ? 'phone' : 'computer'
      const { ctx, p, errors } = await page(b, kit.url, { mode: phone ? 'dark' : 'light', theme: 'sky', phone })
      if (phone) {
        // (History on a phone: Search's Search history and closed agents.)
        await p.locator('.search-btn').click({ timeout: 20000 })
        await p.locator('.palette input').fill('Search history')
        await p.locator('.pal-item[data-id="a:history"]').click()
      } else {
        await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
        await p.keyboard.press('ControlOrMeta+Shift+KeyF')
      }
      const row = p.locator('.modal.history .hist-item', { hasText: 'Ledger' }).first()
      const look = await until(async () => {
        const text = await row.innerText().catch(() => '')
        return text.includes(said) ? { text, button: (await row.locator('button.primary').innerText()).trim(), wide: await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), cut: await row.locator('.hist-never').evaluate((el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) } : null
      }, 10000, 200)
      ok(look?.button === 'Start fresh' && !look.wide && !look.cut, `${shape}: its row in Closed agents says it starts fresh, all of it, with Start fresh, not Resume`, look || await row.innerText().catch(() => ''))
      await p.locator('.modal.history').evaluate((el) => Promise.all(el.closest('.modal-backdrop').getAnimations({ subtree: true }).map((x) => x.finished))).catch(() => {})
      await shot(p, `chat-account-${phone ? 'phone-' : ''}never-${which}`)
      if (!phone) { await p.keyboard.press('Escape'); ok(errors.length === 0, `${shape}: no page errors`, errors); await ctx.close(); continue }
      await row.locator('button', { hasText: 'Start fresh' }).click()
      const fresh = await until(() => agentOf((a) => a.tab === 'Ledger' && a.paneId !== l.paneId && a.sessionId), 30000, 500)
      const gone = await until(async () => !((await kit.api('/archive')).items || []).some((x) => x.sessionId === was?.sessionId), 10000, 200)
      ok(!!fresh && fresh.sessionId !== was?.sessionId && gone, 'Start fresh: Ledger again, in a new conversation, and off Closed agents', fresh && { tab: fresh.tab, session: fresh.sessionId, was: was?.sessionId, closed: ((await kit.api('/archive')).items || []).map((x) => x.label) })
      ok(errors.length === 0, `${shape}: no page errors`, errors)
      await ctx.close()
    }
    const asked = await kit.api('/sessions/resume', { kind: 'claude', sessionId: crypto.randomUUID(), cwd: dir, label: 'Never', workspace: 'Never' })
    ok(asked.fresh === true && !!asked.paneId, 'asked of the server for a conversation never written: started fresh, and it says so (fresh)', asked)
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
