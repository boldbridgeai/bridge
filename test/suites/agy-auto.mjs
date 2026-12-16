// Antigravity CLI asking less, and answered in a tap when it does (server/agents.js access,
// src/components/questionParse.js, Question.jsx, server/notify.js, Console.jsx Continue):
//   in this process: Edit freely starts it in its auto mode (--mode auto; accept-edits on Windows),
//     Full access with --dangerously-skip-permissions, Ask first as it is; its permission prompts as
//     1.5 draws them (its issue 1492, its docs' cli/modes) read into a card: the question, what it's
//     about, its answers, and which is Approve, Always for this and Deny; a notification's and Needs
//     You's buttons for them; Claude Code's prompt as before;
//   with a server and a stand-in Antigravity CLI (stand-ins/agent-tui.cjs): started with Edit freely,
//     --mode auto; its prompt in Chat as one card; Approve there runs it; "say what to do instead"
//     turns it down with those words (its No, Tab, the words, Enter); Always for this from Needs You
//     (as the phone answers); a reply that asks whether to carry on gets Continue, which sends it,
//     once, and nothing goes by itself; on a computer and a phone, light and dark (test/.out/shots/
//     agy-auto-*).
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, shot, showView, listening, TEST, OUT, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('agy-auto')

// Its command prompt (issue 1492), and a file edit's (docs/cli/modes).
const RUN = ['● Ran 1 command (git status)', '', 'Requesting permission for:', 'df -h', 'Run this command?', '> 1. Yes, run command', "  2. Yes, and always allow in this conversation for commands that start with 'df'", "  3. Yes, and always allow for commands that start with 'df' (Persist to settings.json)", '  4. No, cancel', '', '  ↑/↓ Navigate · tab Amend · ctrl+g edit/expand command', 'esc to cancel'].join('\n')
const EDIT = ['Edit src/date.js', '  12 - return d.toLocaleDateString()', '  12 + return d.toISOString().slice(0, 10)', '', 'shift+tab to auto-approve file edits', 'Accept this file edit?', '> 1. Yes, accept this change', '  2. No, reject this change', '', '  ↑/↓ Navigate · tab Amend · f full diff'].join('\n')
const CLAUDE = ['─'.repeat(60), ' Bash command', '', '   npm run deploy', '   Run what it asked for', '', ' Do you want to proceed?', ' ❯ 1. Yes', "   2. Yes, and don't ask again for npm commands", '   3. No, and tell Claude what to do differently (esc)', ''].join('\n')

{
  process.env.BRIDGE_HOME = path.join(OUT, 'kits', 'agy-auto-rules')
  fs.rmSync(process.env.BRIDGE_HOME, { recursive: true, force: true })
  const agents = await import('../../server/agents.js')
  const notify = await import('../../server/notify.js')
  const needsyou = await import('../../server/needsyou.js')
  const { parseScreen } = await import('../../src/components/questionParse.js')
  const agy = agents.adapter('agy')
  ok(JSON.stringify(agy.access('edits')) === JSON.stringify(['--mode', IS_WIN ? 'accept-edits' : 'auto']) && JSON.stringify(agy.access('full')) === '["--dangerously-skip-permissions"]' && agy.access('ask').length === 0,
    `Edit freely starts Antigravity CLI in its ${IS_WIN ? 'accept-edits mode (its auto mode needs a sandbox Windows may not have)' : 'auto mode'}, Full access skips its permissions, Ask first leaves it as it is`, [agy.access('edits'), agy.access('full'), agy.access('ask')])
  ok(agy.caps?.carryOn === true && !agents.adapter('claude').caps?.carryOn, 'Antigravity CLI offers Continue when it stops to ask whether to carry on', agy.caps)

  const q = parseScreen(RUN)
  ok(q?.kind === 'menu' && q.options.length === 4 && q.options[0].selected && q.context === 'df -h' && q.ask.includes('Run this command?')
    && JSON.stringify(q.roles) === JSON.stringify({ approve: '1', always: '2', deny: '4' }),
  'its command prompt reads as a card: the command, its four answers, Approve 1, Always for this 2 (this conversation, not saved to its settings), Deny 4', q)
  const e = parseScreen(EDIT)
  ok(e?.options.length === 2 && JSON.stringify(e.roles) === JSON.stringify({ approve: '1', always: null, deny: '2' }) && /toISOString/.test(e.context || '') && !/shift\+tab/.test(e.context || ''),
    "a file edit's: the edit as its context (without its own hint), Approve and Deny, nothing to always allow", e)
  const n = notify.question(RUN)
  ok(JSON.stringify(n?.simple) === JSON.stringify([{ n: '1', title: 'Approve' }, { n: '2', title: 'Always for this' }, { n: '4', title: 'Deny' }]),
    "a notification's buttons, and so the phone's: Approve, Always for this, Deny", n)
  const item = needsyou.itemOf({ paneId: 'w1:p1', seq: 3, kind: 'agy', kindLabel: 'Antigravity CLI', title: 'Disk', cwd: '/tmp/x', status: 'blocked' }, { q: n })
  ok(item?.type === 'permission' && item.answers?.map((a) => a.title).join('|') === 'Approve|Always for this|Deny', 'Needs You has it as a permission with the same three', item)
  const c = parseScreen(CLAUDE)
  const cn = notify.question(CLAUDE)
  ok(!c.roles && JSON.stringify(cn.simple) === JSON.stringify([{ n: '1', title: 'Yes' }, { n: '3', title: 'No' }]), "Claude Code's prompt as before (no roles, Yes and No)", { c, cn })
}

// ---------- with a server ----------
if (IS_WIN) { skip('agy-auto app', 'the stand-in draws as a POSIX terminal does'); process.exit(done().fail ? 1 : 0) }
const kit = await startKit('agy-auto')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const enc = encodeURIComponent
kit.program('agy', fs.readFileSync(path.join(TEST, 'stand-ins', 'agent-tui.cjs'), 'utf8'))
fs.mkdirSync(path.join(kit.home, '.gemini', 'antigravity-cli'), { recursive: true })
fs.writeFileSync(path.join(kit.home, '.gemini', 'antigravity-cli', 'jetski_state.pbtxt'), 'signed_in: true\n')
const logOf = (n) => { try { return fs.readFileSync(path.join(kit.home, n), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const agentOf = async (paneId) => ((await kit.api('/fleet?all=1')).agents || []).find((x) => x.paneId === paneId)
try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const work = path.join(kit.home, 'code', 'disk')
  fs.mkdirSync(work, { recursive: true })
  const a = await kit.api('/agents/launch', { kind: 'agy', cwd: work, label: 'Disk check', newSpace: 'Disk', access: 'edits' })
  const started = await until(() => logOf('tui-started.log').find((x) => x.kind === 'agy'), 15000, 200)
  ok(started && started.args.join(' ').includes('--mode auto'), 'Edit freely starts it with --mode auto', started)
  const ask = async (cmd) => {
    await kit.api(`/agents/${enc(a.paneId)}/prompt`, { text: `ask ${cmd}` })
    return until(async () => (await agentOf(a.paneId))?.status === 'blocked', 15000, 200)
  }

  for (const v of [{ name: '1280', o: { width: 1280, height: 900 } }, { name: '390', o: { phone: true } }]) {
    for (const mode of ['light', 'dark']) {
      const { ctx, p, errors } = await page(b, kit.url, { mode, theme: mode === 'dark' ? 'midnight' : 'sky', ...v.o })
      if (v.o.phone) {
        await p.waitForSelector('.tabbar button', { timeout: 20000 })
        await listening(p, 'bridge-open-agent')
        await p.evaluate((id) => { localStorage.setItem('cc-agent-views', JSON.stringify({ [id]: 'chat' })); window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })) }, a.paneId)
      } else {
        await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
        await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })), a.paneId)
        await p.locator(`textarea[data-composer="${a.paneId}"]`).waitFor({ timeout: 20000 })
        await showView(p, a.paneId, 'chat')
      }
      const where = `${v.name} ${mode}`
      ok(!!(await ask('df -h')), `${where}: it asks before a command its auto mode won't run by itself`)
      const card = p.locator('.blocked-card .qcard')
      const shown = await until(async () => (await card.locator('.q-opt').count()) === 4 && /Run this command\?/.test(await card.innerText()) && /df -h/.test(await card.locator('.q-context').innerText().catch(() => '')), 15000, 200)
      ok(!!shown && (await card.locator('.q-other input').count()) === 1 && !(await card.locator('button', { hasText: /^Cancel$/ }).count()),
        `${where}: one card: the command, its four answers, a box to say what to do instead, no Esc button beside its own No`, await card.innerText().catch(() => ''))
      await shot(p, `${tag}agy-auto-card-${v.name}-${mode}`)
      const before = logOf('tui-events.log').length
      if (mode === 'light') {
        // Approve: one tap, as its own 1.
        await card.locator('.q-opt').first().click()
        const ran = await until(() => logOf('tui-events.log').slice(before).find((x) => x.ev === 'answered'), 10000, 150)
        ok(ran?.key === '1' && ran.text === 'df -h', `${where}: Approve runs it (its 1)`, logOf('tui-events.log').slice(before))
      } else {
        // Say what to do instead: its No, Tab, the words, Enter.
        await card.locator('.q-other input').fill('Use du -sh on the project instead')
        await card.locator('.q-other button').click()
        const said = await until(() => logOf('tui-events.log').slice(before).find((x) => x.ev === 'amended'), 10000, 150)
        ok(said?.text === 'Use du -sh on the project instead' && !logOf('tui-events.log').slice(before).some((x) => x.ev === 'answered'), `${where}: what to do instead turns it down with those words, and nothing runs`, logOf('tui-events.log').slice(before))
      }
      await until(async () => (await agentOf(a.paneId))?.status !== 'blocked', 10000, 200)
      if (v.name === '1280' && mode === 'light') {
        // Always for this, from Needs You, as the phone answers it.
        await ask('npm test')
        const it = await until(async () => ((await kit.api('/needs-you')).items || []).find((x) => x.paneId === a.paneId && x.answers?.length === 3), 10000, 200)
        ok(it?.type === 'permission' && it.answers.map((x) => x.title).join('|') === 'Approve|Always for this|Deny', 'Needs You (and the phone) has Approve, Always for this and Deny', it)
        const t0 = logOf('tui-events.log').length
        const r = it && await kit.api('/needs-you/answer', { id: it.id, paneId: it.paneId, seq: it.seq, qid: it.qid, n: '2' })
        const got = await until(() => logOf('tui-events.log').slice(t0).find((x) => x.ev === 'answered'), 10000, 150)
        ok(r?.ok && got?.key === '2', 'Always for this from there gives it its 2 (always, in this conversation)', { r, got })
        await until(async () => (await agentOf(a.paneId))?.status !== 'blocked', 10000, 200)
      }
      // Continue: a reply asking whether to carry on.
      const sent = logOf('tui-got.log').length
      await kit.api(`/agents/${enc(a.paneId)}/prompt`, { text: `parts ${where}` })
      const btn = p.locator('.chat-carry button')
      ok(!!(await until(async () => (await btn.count()) === 1, 15000, 200)), `${where}: a reply asking whether to carry on has Continue under it`, await p.locator('.chat').innerText().catch(() => ''))
      await sleep(1500)
      ok(!logOf('tui-got.log').slice(sent).some((x) => x.text === 'Continue'), `${where}: and nothing is sent by itself`, logOf('tui-got.log').slice(sent))
      await shot(p, `${tag}agy-auto-continue-${v.name}-${mode}`)
      await btn.click()
      const went = await until(() => logOf('tui-got.log').slice(sent).filter((x) => x.text === 'Continue').length === 1, 10000, 150)
      ok(!!went, `${where}: Continue sends it Continue, once`, logOf('tui-got.log').slice(sent))
      await until(async () => (await agentOf(a.paneId))?.status !== 'working', 10000, 200)
      ok(!!(await until(async () => (await btn.count()) === 0, 10000, 200)), `${where}: and goes once it has carried on`)
      ok(!errors.length, `${where}: no page errors`, errors)
      await ctx.close()
    }
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-2500))
} finally {
  kit.stop()
  await b.close().catch(() => {})
}
process.exit(done().fail ? 1 : 0)
