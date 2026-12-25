// Move to another folder (index.js /api/agents/:pane/folder, movefolder.js), with a stand-in Claude
// Code that resumes a conversation only from the log of the folder it's started in, as Claude Code
// does (CLAUDE_STAND_IN_RESUME=folder), a stand-in Codex that asks which folder to work in unless
// it's told (-C), as Codex does, and a stand-in Amp, whose conversations can't come along.
//   Claude Code moved: the same conversation in the new folder, in its tab's place among the space's
//   tabs, with its name, model, effort and Full Access; its log and its folder copied into the new
//   folder's (the stand-in found it there), the original as it was; what it says next there shows in
//   its chat; History finds it once, in the new folder. Moved back: the copy that had stayed there is
//   set aside, never deleted. On a Mac, a folder typed in another case than the disk has it.
//   Codex moved: resumed there with -C, so it never asks which folder.
//   Amp: refused, saying its conversation can't come along; then started fresh there when asked.
//   Refused, saying why, with nothing changed: a folder that isn't there, a file, one outside your
//   home folder, the one it's in, none, one its log can't be copied to, while it works, Chief of
//   Staff, a plain chat.
//   A phone through the relay: the computer's folders listed, a bad folder refused the same way, then
//   the move, its tab's name you gave it kept.
// In the browser named by BRIDGE_TEST_BROWSER, on a computer (light) and a phone (390 px, dark): the
// agent's ⋯ offers Move to another folder…, Move greyed while it's the folder it's in, the folder
// typed with the computer's folders suggested, the agent open again in the new folder with what was
// in its message box; one at work says it can't move now, Move greyed; the sidebar's row ⋯ offers it,
// Chief of Staff's doesn't.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { startKit, startRelay, checks, until, browser, page, shot, TEST, IS_MAC, listening } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'

const { ok, done } = checks('move-folder')
const relay = await startRelay('move-folder')
const kit = await startKit('move-folder', {
  env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile)); return { BRIDGE_COMPUTER_NAME: 'Studio Mac', CLAUDE_STAND_IN_RESUME: 'folder' } },
})
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
kit.program('codex', fs.readFileSync(path.join(TEST, 'stand-ins', 'codex.cjs'), 'utf8'))
// Amp, stood in for: at its prompt, the folder it started in noted in ~/amp-cwd.log. Bridge AI can't
// resume its conversations (agents.js: no resume), so none can come along to another folder.
kit.program('amp', "const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); fs.appendFileSync(path.join(os.homedir(), 'amp-cwd.log'), process.cwd() + '\\n'); process.stdout.write('Amp is ready\\r\\n> '); setInterval(() => {}, 1 << 30)\n")
fs.mkdirSync(path.join(kit.home, '.codex'), { recursive: true })
fs.writeFileSync(path.join(kit.home, '.codex', 'auth.json'), JSON.stringify({ tokens: { id_token: 'stand-in' } }))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''

const fleet = async () => (await kit.api('/fleet')).agents || []
const agentOf = async (pred) => (await fleet()).find(pred)
const real = (d) => fs.realpathSync(d)
// Claude Code's log for a conversation in a folder (and its folder beside it), as it names them.
const logOf = (d, sid) => path.join(kit.home, '.claude', 'projects', real(d).replace(/[^a-zA-Z0-9]/g, '-'), `${sid}.jsonl`)
const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
// Every file under a folder, with what's in it.
const tree = (d) => { const out = {}; const walk = (x, rel) => { for (const e of fs.readdirSync(x, { withFileTypes: true })) { const p = path.join(x, e.name); if (e.isDirectory()) walk(p, `${rel}${e.name}/`); else out[`${rel}${e.name}`] = hash(p) } }; try { walk(d, '') } catch { return null } return out }
const lines = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const move = (pane, body) => kit.api(`/agents/${encodeURIComponent(pane)}/folder`, body)
const refusal = async (pane, body) => { try { await move(pane, body); return null } catch (e) { return e.message } }
// An agent done working with its conversation in its log (one listed before its CLI has started has none).
const settled = async (paneId) => {
  const a = await until(() => agentOf((x) => x.paneId === paneId && x.sessionId && x.status !== 'working' && x.status !== 'unknown'), 60000, 1000)
  const logged = a && await until(async () => (await kit.api(`/agents/${encodeURIComponent(paneId)}/transcript`).catch(() => null))?.messages?.length > 0, 30000, 300)
  return logged ? a : null
}
const textsOf = async (paneId) => ((await kit.api(`/agents/${encodeURIComponent(paneId)}/transcript`).catch(() => null))?.messages || []).map((m) => `${m.role}:${m.text || m.tool || ''}`)
const old = path.join(kit.home, 'billing')
const next = path.join(kit.home, 'finance', 'billing')
for (const d of [old, next]) fs.mkdirSync(d, { recursive: true })
fs.writeFileSync(path.join(kit.home, 'notes.txt'), 'not a folder')
let phone = null

try {
  await kit.api('/setup', { name: 'Tester' })
  const kinds = await kit.api('/agents/catalog')
  ok(['claude', 'codex', 'amp'].every((k) => kinds.some((a) => a.kind === k && a.installed)), 'the stand-in Claude Code, Codex and Amp are found', kinds.filter((a) => a.installed).map((a) => a.kind))

  // ---------- Claude Code: its conversation comes along ----------
  // Started on Sonnet, your default for Claude Code then (Settings › Agents), which is Opus by the
  // time it moves: it stays on Sonnet.
  await kit.api('/settings', { agents: { claude: { model: 'sonnet' } } }, 'PATCH')
  const a1 = await kit.api('/agents/launch', { kind: 'claude', cwd: old, label: 'Invoices', newSpace: 'Billing', prompt: 'idle', effort: 'high', access: 'full' })
  const inv = await settled(a1.paneId)
  ok(!!inv, 'a Claude Code agent with a conversation, done working', await agentOf((a) => a.paneId === a1.paneId))
  const a2 = await kit.api('/agents/launch', { kind: 'claude', cwd: old, label: 'Receipts', workspaceId: inv?.workspaceId, prompt: 'idle' })
  const rec = await settled(a2.paneId)
  ok(!!rec && rec.workspaceId === inv?.workspaceId, 'and another after it in the same space', rec)
  ok(inv?.move === 'copy' && inv.model === 'sonnet' && inv.effort === 'high' && inv.free === true, 'it can move, its conversation copied along (move: copy); on Sonnet, high effort, Full Access', inv && { move: inv.move, model: inv.model, effort: inv.effort, free: inv.free })
  const sid = inv?.sessionId
  const original = logOf(old, sid)
  const was = { log: fs.existsSync(original) && hash(original), own: tree(original.slice(0, -6)), said: await textsOf(a1.paneId) }
  ok(!!was.log && was.own && Object.keys(was.own).length > 0 && was.said.length > 0, 'its log is in its folder\'s, with a folder of its own beside it (its subagents)', { original, own: was.own })

  // Refused, saying why, and nothing changes.
  const why = {
    gone: await refusal(a1.paneId, { cwd: path.join(kit.home, 'nowhere') }),
    file: await refusal(a1.paneId, { cwd: path.join(kit.home, 'notes.txt') }),
    outside: await refusal(a1.paneId, { cwd: os.tmpdir() }),
    none: await refusal(a1.paneId, {}),
    same: await refusal(a1.paneId, { cwd: old }),
  }
  ok(/Folder not found/.test(why.gone) && /Folder not found/.test(why.file) && /inside your home folder/.test(why.outside) && /Which folder/.test(why.none) && /in that folder already/.test(why.same), 'a folder that isn\'t there, a file, one outside your home folder, none and the one it\'s in: each refused, saying why', why)
  ok(!!(await agentOf((a) => a.paneId === a1.paneId && a.cwd === old)) && hash(original) === was.log, 'and nothing changed: the same agent in its folder, its log as it was')
  // Its log can't be copied to the new folder's (a file where Claude Code's folder for it would be):
  // it says so, and the agent stays where it is, at work as it was.
  const taken = path.join(kit.home, 'archive', 'billing')
  fs.mkdirSync(taken, { recursive: true })
  fs.writeFileSync(path.join(kit.home, '.claude', 'projects', real(taken).replace(/[^a-zA-Z0-9]/g, '-')), 'not a folder')
  const cantCopy = await refusal(a1.paneId, { cwd: taken })
  ok(/couldn't be copied to that folder, so it wasn't moved/.test(cantCopy || '') && !!(await agentOf((a) => a.paneId === a1.paneId && a.cwd === old)) && hash(original) === was.log, 'its log can\'t be copied there: said, and it stays where it was, its log as it was', cantCopy)

  await kit.api('/settings', { agents: { claude: { model: 'opus' } } }, 'PATCH')
  const out = await move(a1.paneId, { cwd: next })
  const moved = await until(() => agentOf((a) => a.paneId === out.paneId && a.sessionId === sid && a.status !== 'unknown'), 30000, 500)
  ok(out.moved === true && !!moved && moved.cwd === next && !(await agentOf((a) => a.paneId === a1.paneId)), 'moved: the same conversation, in a new pane in the new folder, the old one closed', { out, moved: moved && { cwd: moved.cwd, sessionId: moved.sessionId } })
  ok(moved?.tab === 'Invoices' && moved.workspaceId === inv?.workspaceId && moved.model === 'sonnet' && moved.effort === 'high' && moved.free === true, 'with its name, in its space, on Sonnet at high effort with Full Access', moved && { tab: moved.tab, ws: moved.workspaceId, model: moved.model, effort: moved.effort, free: moved.free })
  const order = ((await kit.api('/fleet')).tabs || []).filter((t) => t.workspaceId === inv?.workspaceId).map((t) => t.label)
  ok(order.join('|') === 'Invoices|Receipts', 'in its tab\'s place: still before the one after it', order)
  const copy = logOf(next, sid)
  const copied = lines(copy)
  const end = copied.at(-1)
  ok(fs.existsSync(copy) && fs.readFileSync(copy, 'utf8').startsWith(fs.readFileSync(original, 'utf8')) && end?.type === 'relocated' && end.sessionId === sid && end.relocatedCwd === real(next), 'its log is copied into the new folder\'s, ending with where it went, as Claude Code ends one it moves', { copy, end })
  ok(JSON.stringify(tree(copy.slice(0, -6))) === JSON.stringify(was.own), 'and its own folder too (its subagents\' logs)', tree(copy.slice(0, -6)))
  ok(hash(original) === was.log && JSON.stringify(tree(original.slice(0, -6))) === JSON.stringify(was.own), 'the original stays as it was, log and folder')
  const resumed = await until(() => lines(path.join(kit.home, 'claude-resumed.log')).find((x) => x.id === sid && x.cwd === real(next)), 20000, 300)
  ok(resumed?.log === copy, 'Claude Code (stood in for) found the conversation in the new folder\'s log, and goes on there', lines(path.join(kit.home, 'claude-resumed.log')))
  const said = await until(async () => { const t = await textsOf(out.paneId); return t.length >= was.said.length && t }, 15000, 500)
  ok(!!said && was.said.every((x, i) => said[i] === x), 'its chat shows the same conversation', { was: was.said.slice(0, 4), now: (said || []).slice(0, 4) })
  // As Claude Code goes on, it writes in the new folder's log: Chat shows that one, not the original.
  fs.appendFileSync(copy, `${JSON.stringify({ type: 'assistant', sessionId: sid, cwd: real(next), uuid: 'moved-1', timestamp: new Date().toISOString(), message: { role: 'assistant', content: [{ type: 'text', text: 'Now in the finance folder.' }] } })}\n`)
  ok(!!(await until(async () => (await textsOf(out.paneId)).includes('assistant:Now in the finance folder.'), 15000, 500)), 'what it says next, in the new folder\'s log, shows in its chat', (await textsOf(out.paneId)).slice(-3))
  const found = ((await kit.api('/search?q=idle')).results || []).filter((r) => r.sessionId === sid)
  ok(found.length === 1 && found[0].fullCwd === real(next) && found[0].paneId === out.paneId, 'History finds it once, in the new folder, open now', found)

  // Moved back: the copy that stayed in the old folder's is set aside beside it, never deleted.
  const back = await move(out.paneId, { cwd: old })
  ok(!!(await until(() => agentOf((a) => a.paneId === back.paneId && a.sessionId === sid && a.cwd === old && a.status !== 'unknown'), 30000, 500)), 'moved back to the first folder, the same conversation')
  // Claude Code (stood in for) has taken it up there before it's moved again: on a busy computer it
  // can take a second to start, and the next move would close it before it had.
  const backIn = await until(() => lines(path.join(kit.home, 'claude-resumed.log')).find((x) => x.id === sid && x.cwd === real(old)), 20000, 300)
  ok(backIn?.log === original, 'and Claude Code found it in the first folder\'s log', lines(path.join(kit.home, 'claude-resumed.log')))
  const there = fs.readdirSync(path.dirname(original))
  const aside = there.find((n) => n.startsWith(`${sid}.jsonl.superseded-`))
  ok(!!aside && hash(path.join(path.dirname(original), aside)) === was.log && fs.readFileSync(original, 'utf8').startsWith(fs.readFileSync(copy, 'utf8').trimEnd()) && fs.readFileSync(original, 'utf8').includes('Now in the finance folder.'), 'the log it had left there is set aside as it was, and the one it goes on with (what it said in the other folder too) is in its place', { there })

  // On a Mac, a folder typed in another case than it's written on the disk (~/Finance/Billing for
  // ~/finance/billing) is the same folder, and Claude Code goes by how the disk has it: the log goes there.
  if (IS_MAC) {
    const typed = path.join(kit.home, 'Finance', 'Billing')
    const odd = await move(back.paneId, { cwd: typed })
    const went = await until(() => lines(path.join(kit.home, 'claude-resumed.log')).filter((x) => x.id === sid).length >= 3 && agentOf((a) => a.paneId === odd.paneId && a.sessionId === sid && a.status !== 'unknown'), 30000, 500)
    ok(!!went && lines(path.join(kit.home, 'claude-resumed.log')).filter((x) => x.id === sid).at(-1)?.log === copy, 'a folder typed in another case: the same conversation, found where Claude Code looks for it', { resumedIn: lines(path.join(kit.home, 'claude-resumed.log')).filter((x) => x.id === sid).map((x) => x.cwd.slice(kit.home.length)), odd, agents: (await fleet()).filter((a) => a.sessionId === sid).map((a) => ({ paneId: a.paneId, cwd: a.cwd, status: a.status })) })
  }

  // Not while it works.
  const w1 = await kit.api('/agents/launch', { kind: 'claude', cwd: old, label: 'Payroll run', newSpace: 'Payroll', prompt: 'busy hold' })
  const busy = await until(() => agentOf((a) => a.paneId === w1.paneId && a.sessionId && a.status === 'working'), 60000, 500)
  ok(!!busy, 'an agent at work', await agentOf((a) => a.paneId === w1.paneId))
  const working = await refusal(w1.paneId, { cwd: next })
  ok(/It's working: move it when it's done, or stop it first/.test(working || '') && !!(await agentOf((a) => a.paneId === w1.paneId && a.cwd === old)), 'moving it is refused, saying why, and it works on where it was', working)

  // ---------- Codex: found from any folder, told which (-C) ----------
  // (With a first message: Codex 0.174 has a conversation, and its log, only once one goes in.)
  const c1 = await kit.api('/agents/launch', { kind: 'codex', cwd: old, label: 'Ledger', newSpace: 'Ledger', prompt: 'Start the ledger' })
  const cx = await until(() => agentOf((a) => a.paneId === c1.paneId && a.sessionId && a.status !== 'working' && a.status !== 'unknown'), 60000, 1000)
  ok(cx?.move === 'any', 'a Codex agent with a conversation: it can move, its conversation found from any folder (move: any)', cx)
  const cOut = await move(c1.paneId, { cwd: next })
  const cMoved = await until(() => agentOf((a) => a.paneId === cOut.paneId && a.sessionId === cx?.sessionId && a.status !== 'unknown'), 30000, 500)
  // (Listed before its Codex has started: what it was started with, once it has.)
  const started = await until(() => lines(path.join(kit.home, 'codex-started.log')).find((x) => x.includes('resume')), 15000, 300) || []
  const cwdSaid = await until(() => lines(path.join(kit.home, 'codex-cwd.log')).find((x) => x.session === cx?.sessionId), 15000, 300)
  ok(!!cMoved && cMoved.cwd === next && started.join(' ').endsWith(`resume ${cx?.sessionId} -C ${next}`) && cwdSaid?.cwd === next && cMoved.status !== 'blocked', 'moved: resumed in the new folder with -C, so it works there without asking which', { started, cwdSaid, status: cMoved?.status })

  // ---------- Amp: its conversation can't come along ----------
  const m1 = await kit.api('/agents/launch', { kind: 'amp', cwd: old, label: 'Notes', newSpace: 'Notes' })
  const amp = await until(() => agentOf((a) => a.paneId === m1.paneId && a.status !== 'unknown'), 30000, 500)
  ok(amp?.move === 'fresh', 'an Amp agent: it can move, but only to start fresh (move: fresh)', amp)
  let noCarry = null
  try { await move(m1.paneId, { cwd: next }) } catch (e) { noCarry = e }
  ok(/keeps each folder's conversations apart, so this one can't come along/.test(noCarry?.message || '') && noCarry?.j?.code === 'fresh' && !!(await agentOf((a) => a.paneId === m1.paneId && a.cwd === old)), 'moving it is refused, saying its conversation can\'t come along (code fresh), and it\'s left as it was', noCarry?.j)
  const mOut = await move(m1.paneId, { cwd: next, fresh: true })
  const mMoved = await until(() => agentOf((a) => a.paneId === mOut.paneId && a.cwd === next), 30000, 500)
  ok(mOut.fresh === true && mMoved?.tab === 'Notes' && (await until(() => fs.readFileSync(path.join(kit.home, 'amp-cwd.log'), 'utf8').trim().split('\n').at(-1) === real(next), 15000, 300)), 'started fresh in the new folder when asked, under its name', { out: mOut, agent: mMoved && { cwd: mMoved.cwd, tab: mMoved.tab } })

  // ---------- Not Chief of Staff, nor a plain chat ----------
  const chief = await kit.api('/chief/launch', {})
  const ch = await until(() => agentOf((a) => a.paneId === chief.paneId && a.chief), 30000, 500)
  const chat = await kit.api('/chats', { kind: 'claude', prompt: 'idle' })
  const pc = await until(() => agentOf((a) => a.paneId === chat.paneId && a.plainChat), 30000, 500)
  ok(ch?.move === null && pc?.move === null, 'Chief of Staff and a plain chat can\'t move (no move)', { chief: ch?.move, chat: pc?.move })
  const cantChief = await refusal(chief.paneId, { cwd: next })
  const cantChat = await refusal(chat.paneId, { cwd: next })
  ok(/Chief of Staff works in its own folder/.test(cantChief || '') && /A plain chat has no folder to move/.test(cantChat || ''), 'asked anyway, each says why not', { cantChief, cantChat })

  // ---------- From a phone, through the relay ----------
  ok(!!(await until(async () => (await kit.api('/relay')).online, 20000)), 'Bridge AI connects to its relay')
  await kit.api(`/tabs/${encodeURIComponent(rec?.tabId)}/rename`, { label: 'Receipts 2026' })
  phone = await linkAs(relay.url, { code: (await kit.api('/relay/pair', {})).pairing.code, name: 'Pocket', about: { name: 'Pocket' } })
  ok(!phone.refused && typeof phone.request === 'function', 'a phone pairs (a Node phone, through the relay)', phone.refused)
  const listed = await phone.request('GET', `/api/dirs?q=${encodeURIComponent('~/fin')}`)
  ok(listed.status === 200 && (listed.json?.dirs || []).includes('~/finance/'), 'the phone is shown the computer\'s folders as it types', listed.json)
  const bad = await phone.request('POST', `/api/agents/${encodeURIComponent(a2.paneId)}/folder`, { cwd: '~/nowhere' })
  ok(bad.status >= 400 && /Folder not found/.test(bad.json?.error || '') && !!(await agentOf((a) => a.paneId === a2.paneId && a.cwd === old)), 'a folder that isn\'t there: refused from the phone too, saying why, and nothing changes', bad)
  const pOut = await phone.request('POST', `/api/agents/${encodeURIComponent(a2.paneId)}/folder`, { cwd: '~/finance/billing' })
  const pMoved = pOut.status === 200 && await until(() => agentOf((a) => a.paneId === pOut.json?.paneId && a.sessionId === rec?.sessionId && a.cwd === next), 30000, 500)
  ok(!!pMoved, 'moved from the phone: the same conversation in the new folder', pOut)
  ok(pMoved?.tab === 'Receipts 2026' && pMoved.named === true && pMoved.title === 'Receipts 2026', 'under the name you gave its tab', pMoved && { tab: pMoved.tab, named: pMoved.named, title: pMoved.title })

  // ---------- In the app ----------
  const pay = await kit.api('/agents/launch', { kind: 'claude', cwd: old, label: 'Taxes', newSpace: 'Taxes', prompt: 'idle' })
  const tax = await settled(pay.paneId)
  ok(!!tax, 'a Claude Code agent for the app, done working', await agentOf((a) => a.paneId === pay.paneId))
  {
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
    await p.locator('.tab-main', { hasText: 'Taxes' }).first().click({ timeout: 20000 })
    await p.locator(`textarea[data-composer="${pay.paneId}"]`).fill('Then the March taxes')
    await p.evaluate(() => { window.__stayed = true })
    // The sidebar's row ⋯ offers it; Chief of Staff's doesn't.
    await p.locator('.tab-row', { hasText: 'Taxes' }).first().hover() // (its ⋯ shows then)
    await p.locator('.tab-row', { hasText: 'Taxes' }).first().locator('.tab-act').last().click()
    ok(await p.locator('.menu .menu-item', { hasText: 'Move to another folder…' }).count() === 1, 'computer: the sidebar\'s ⋯ for an agent offers Move to another folder…')
    await p.keyboard.press('Escape')
    await p.locator('.rail-chief-row .rail-nav-fold').click()
    ok(await p.locator('.menu').count() === 1 && await p.locator('.menu .menu-item', { hasText: 'Move to another folder' }).count() === 0, 'and Chief of Staff\'s doesn\'t')
    await p.keyboard.press('Escape')
    // The agent's own ⋯.
    await p.locator('.console .win-btn[aria-label="More actions"]').first().click()
    await p.locator('.menu .menu-item', { hasText: 'Move to another folder…' }).click()
    const dialog = p.locator('.move-folder')
    await dialog.waitFor({ timeout: 5000 })
    const go = dialog.locator('button[type="submit"]')
    // (That it's in this folder now comes once the computer has looked at the folder, a moment after
    // it opens, longer on a busy computer.)
    await until(async () => /It's in this folder now/.test(await dialog.innerText()), 10000, 200)
    ok(/Now in .*billing/.test(await dialog.innerText()) && await go.isDisabled() && /It's in this folder now/.test(await dialog.innerText()), 'computer: the dialog says where it is now, and Move waits for another folder', await dialog.innerText())
    const field = dialog.locator('input')
    await field.fill(`${path.join(kit.home, 'fin')}`)
    ok(!!(await until(async () => (await dialog.locator('.na-dirs button').allInnerTexts()).some((x) => x.includes('finance')), 5000)), 'the computer\'s folders are suggested as it\'s typed', await dialog.locator('.na-dirs').innerText().catch(() => ''))
    await field.fill(next)
    ok(!!(await until(() => go.isEnabled(), 5000)) && /same conversation/.test(await dialog.innerText()), 'another folder: Move, saying it starts again there with the same conversation', await dialog.innerText())
    await shot(p, `${tag}move-folder-light`)
    await go.click()
    const done1 = await until(() => agentOf((a) => a.sessionId === tax?.sessionId && a.paneId !== pay.paneId && a.cwd === next), 30000, 500)
    ok(!!done1, 'computer: moved, the same conversation in the new folder', ((await fleet()).filter((a) => a.sessionId === tax?.sessionId)).map((a) => ({ pane: a.paneId, cwd: a.cwd })))
    const box = p.locator(`textarea[data-composer="${done1?.paneId}"]`)
    ok(!!(await until(async () => (await box.inputValue().catch(() => null)) === 'Then the March taxes', 15000)) && await p.evaluate(() => window.__stayed === true), 'it\'s open again, what was in its message box still there, and the window didn\'t load again', await box.inputValue().catch(() => null))
    ok(!!(await until(async () => (await p.locator('.console .path-chip').first().innerText().catch(() => '')).includes('finance'), 10000)), 'its header says the new folder', await p.locator('.console .path-chip').first().innerText().catch(() => ''))
    // One at work: it says it can't move now.
    await p.locator('.tab-main', { hasText: 'Payroll run' }).first().click({ timeout: 20000 })
    await p.locator('.console .win-btn[aria-label="More actions"]').first().click()
    await p.locator('.menu .menu-item', { hasText: 'Move to another folder…' }).click()
    await dialog.waitFor({ timeout: 5000 })
    await dialog.locator('input').fill(next)
    await p.waitForTimeout(400)
    ok(/It's working: move it when it's done, or stop it first/.test(await dialog.innerText()) && await dialog.locator('button[type="submit"]').isDisabled(), 'computer: one at work says it can\'t move now, and Move stays greyed', await dialog.innerText())
    await p.keyboard.press('Escape')
    ok(await dialog.count() === 0, 'Esc closes it')
    ok(errors.length === 0, 'computer: no page errors', errors)
    await ctx.close()
  }
  {
    const h1 = await kit.api('/agents/launch', { kind: 'claude', cwd: old, label: 'Rent', newSpace: 'Rent', prompt: 'idle' })
    const rent = await settled(h1.paneId)
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'dark', theme: 'midnight', phone: true })
    await p.waitForSelector('.tabbar button', { timeout: 20000 })
    await listening(p, 'bridge-open-agent')
    await p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), h1.paneId)
    await until(async () => (await p.locator('.composer textarea').getAttribute('placeholder').catch(() => '')) === 'Message Rent…', 15000)
    await p.locator('.console .win-btn[aria-label="More actions"]').first().click()
    await p.locator('.menu .menu-item', { hasText: 'Move to another folder…' }).click()
    const dialog = p.locator('.move-folder')
    await dialog.waitFor({ timeout: 5000 })
    await dialog.locator('input').fill(next)
    const go = dialog.locator('button[type="submit"]')
    await until(() => go.isEnabled(), 5000)
    const fit = await p.evaluate(() => { const r = document.querySelector('.move-folder').getBoundingClientRect(); const g = document.querySelector('.move-folder button[type="submit"]').getBoundingClientRect(); return { left: r.left, right: r.right, width: innerWidth, wider: document.documentElement.scrollWidth - innerWidth, go: g.height, goIn: g.bottom <= innerHeight } })
    ok(fit.left >= 0 && fit.right <= fit.width && fit.wider <= 0 && fit.goIn, 'phone: the dialog fits the screen, Move in reach', fit)
    // (Once it has faded in: WebKit can be a while about it.)
    await p.waitForTimeout(600)
    await shot(p, `${tag}move-folder-phone-dark`)
    await go.click()
    const done2 = await until(() => agentOf((a) => a.sessionId === rent?.sessionId && a.paneId !== h1.paneId && a.cwd === next), 30000, 500)
    ok(!!done2, 'phone: moved, the same conversation in the new folder', ((await fleet()).filter((a) => a.sessionId === rent?.sessionId)).map((a) => ({ pane: a.paneId, cwd: a.cwd })))
    ok(!!(await until(async () => (await p.locator(`textarea[data-composer="${done2?.paneId}"]`).count()) > 0, 15000)), 'phone: it\'s open again')
    ok(errors.length === 0, 'phone: no page errors', errors)
    await ctx.close()
  }
} finally {
  // (The agent held at work, let go.)
  for (const a of await fleet().catch(() => [])) if (a.sessionId) { try { fs.writeFileSync(path.join(kit.home, `claude-go-${a.sessionId}`), '') } catch { /* gone */ } }
  phone?.close?.()
  await b.close()
  await kit.stop()
  relay.stop()
}
process.exit(done().fail ? 1 : 0)
