// A sign-in that ended (server/signins.js, server/transcripts.js signIn), with a stand-in Claude Code
// whose account's sign-in is out (stand-in-expired in its config folder: "Please run /login · API
// Error: 401 …", its own error, until `claude auth login`), in the browser named by
// BRIDGE_TEST_BROWSER. Two agents on one account: Needs You has one item, the sidebar one line, Chat
// a line with the account's name and Sign In, and none asks twice. A message sent meanwhile is held,
// not typed in, and goes in once it's signed in, in the same conversation. When another session's
// answer shows it works again, the note goes by itself. A reply that mentions /login is only a reply.
// Codex's too, from its log. And that Bridge AI never renews a sign-in twice at once: a renewal and an
// agent starting on that account, with a sign-in that works once (as Anthropic's and OpenAI's
// refresh tokens do), and the usage reading, which leaves renewing alone.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { startKit, checks, until, browser, page, shot, TEST, ROOT, OUT } from '../lib/harness.mjs'

const { ok, done } = checks('sign-in-ended')
const enc = encodeURIComponent

// ---------- What an agent's log says ----------
{
  const { signInOf } = await import('../../server/transcripts.js')
  const at = (n) => new Date(Date.UTC(2026, 11, 20, 10, n)).toISOString()
  const say = (n, text, more = {}) => ({ type: 'assistant', timestamp: at(n), ...more, message: { role: 'assistant', model: more.isApiErrorMessage ? '<synthetic>' : 'claude-opus-5-5', content: [{ type: 'text', text }] } })
  const you = (n, text) => ({ type: 'user', timestamp: at(n), message: { role: 'user', content: text } })
  const own = { isApiErrorMessage: true, error: 'authentication_failed' }
  const c = (list) => signInOf('claude', list)
  ok(c([you(1, 'hi'), say(2, 'Please run /login · API Error: 401', own)]).ended?.at === Date.parse(at(2)), 'Claude Code\'s own error for a sign-in that ended is one')
  ok(!c([you(1, 'hi'), say(2, 'Please run /login · API Error: 401 is what it says when a sign-in ends.')]).ended, 'a reply that quotes it isn\'t')
  ok(!c([you(1, 'Please run /login'), say(2, 'Not logged in? Run /login.')]).ended, 'nor a message of yours, nor a reply about signing in')
  ok(!c([say(1, 'You\'ve hit your weekly limit', { isApiErrorMessage: true, error: 'rate_limit' })]).ended, 'nor its other errors')
  ok(!c([say(1, 'Please run /login · API Error: 401', own), you(2, 'again')]).ended, 'asked again since, it\'s trying: not until it says so again')
  ok(c([say(1, 'ok'), say(2, 'Please run /login', own)]).ok === Date.parse(at(1)), 'and it says when it last had an answer')
  ok(c([say(1, 'Please run /login', own), you(2, '<command-name>/login</command-name>'), you(3, '<local-command-stdout>Login successful</local-command-stdout>')]).ok === Date.parse(at(3)), 'signed in by /login in its own terminal: it\'s over')
  ok(!c([say(1, 'Invalid API key · Fix external API key', own)]).ended, 'a key of yours that\'s wrong isn\'t a sign-in to do again')
  const ev = (n, type, p) => ({ timestamp: at(n), type, payload: p })
  const x = (list) => signInOf('codex', list)
  ok(!!x([ev(1, 'event_msg', { type: 'user_message', message: 'hi' }), ev(2, 'event_msg', { type: 'error', message: 'Your access token could not be refreshed because your refresh token was already used. Please log out and sign in again.' })]).ended, 'Codex\'s own error is one')
  ok(!x([ev(1, 'event_msg', { type: 'agent_message', message: 'Please sign in again.' })]).ended, 'a reply of Codex\'s that says it isn\'t')
  ok(!x([ev(1, 'event_msg', { type: 'error', message: 'stream disconnected before completion' })]).ended, 'nor its other errors')
}

// ---------- Never two renewals of one sign-in at once ----------
// A copy of the server's code with a stand-in Claude Code and quota-axi, whose account's sign-in can
// be renewed once at a time: two that overlap spend the same one, and it's signed out.
{
  const base = fs.mkdtempSync(path.join(OUT, 'sign-in-race-'))
  try {
    for (const d of ['server', 'shared', 'src']) fs.cpSync(path.join(ROOT, d), path.join(base, d), { recursive: true })
    fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(base, 'package.json'))
    fs.mkdirSync(path.join(base, 'node_modules', '.bin'), { recursive: true })
    for (const n of fs.readdirSync(path.join(ROOT, 'node_modules'))) if (n !== '.bin') fs.symlinkSync(path.join(ROOT, 'node_modules', n), path.join(base, 'node_modules', n), 'junction')
    const bin = path.join(base, 'bin'), home = path.join(base, 'home')
    fs.mkdirSync(bin); fs.mkdirSync(home)
    for (const d of [bin, path.join(base, 'node_modules', '.bin')]) fs.writeFileSync(path.join(d, 'package.json'), '{"type":"commonjs"}')
    const log = path.join(base, 'renewals.log')
    const prog = (file, js) => fs.writeFileSync(file, `#!${process.execPath}\n${js}`, { mode: 0o755 })
    prog(path.join(bin, 'claude'), `const fs = require('fs'); const w = (o) => fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ at: Date.now(), what: process.argv[2] || 'agent', ...o }) + '\\n')
if (process.argv[2] === '--version') { console.log('2.1.312 (Claude Code)'); process.exit(0) }
w({ begins: true }); setTimeout(() => { w({ ends: true }); process.exit(0) }, 700)`)
    prog(path.join(base, 'node_modules', '.bin', 'quota-axi'), `require('fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify({ at: Date.now(), quota: process.argv.slice(2) }) + '\\n'); console.log(JSON.stringify({ providers: [{ provider: 'claude', state: { status: 'error' }, account: { email: 'a@example.com' } }] }))`)
    fs.writeFileSync(path.join(base, 'run.mjs'), `
      // (BRIDGE_PATH: only the stand-in is found, never this computer's own Claude Code; if it isn't, stop.)
      const { installed } = await import('./server/agents.js')
      const at = (await installed()).find((x) => x.kind === 'claude')?.path
      if (at !== ${JSON.stringify(path.join(bin, 'claude'))}) { console.log('not the stand-in: ' + at); process.exit(1) }
      const accounts = await import('./server/accounts.js')
      const { spawn } = await import('node:child_process')
      accounts.agentsFrom(async () => false)
      const a = await accounts.add('claude', 'Work')
      const p = accounts.renew(a.id, { force: true })
      const fs = await import('node:fs')
      for (let i = 0; i < 200 && !fs.existsSync(${JSON.stringify(log)}); i++) await new Promise((r) => setTimeout(r, 20))
      await accounts.settled(a.id) // what launchAgent waits for
      await new Promise((r) => spawn(${JSON.stringify(path.join(bin, 'claude'))}, [], { stdio: 'ignore' }).on('exit', r))
      await p
      const over = accounts.using(a.id)
      const n = fs.readFileSync(${JSON.stringify(log)}, 'utf8').length
      const again = await accounts.renew(a.id, { force: true })
      console.log(JSON.stringify({ busy: again, ran: fs.readFileSync(${JSON.stringify(log)}, 'utf8').length > n }))
      over()
      const { makeQuota } = await import('./server/feeds.js')
      await makeQuota({ quota: { read: true } })(true).catch(() => {})
      process.exit(0)`)
    const r = spawnSync(process.execPath, [path.join(base, 'run.mjs')], { cwd: base, encoding: 'utf8', timeout: 50000, env: { HOME: home, USERPROFILE: home, BRIDGE_HOME: path.join(base, 'data'), PATH: `${bin}${path.delimiter}/usr/bin${path.delimiter}/bin`, BRIDGE_PATH: `${bin}${path.delimiter}/usr/bin${path.delimiter}/bin`, SHELL: '/bin/sh' } })
    const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []
    const at = (what, k) => lines.find((l) => l.what === what && l[k])?.at
    ok(at('doctor', 'ends') <= at('agent', 'begins'), 'an agent starting while its account\'s sign-in is being renewed waits for that, so the two never renew at once', { lines, out: r.stdout, err: r.stderr?.slice(-300), log: r.stdout })
    ok(/"busy":false,"ran":false/.test(r.stdout), 'and nothing renews it while something of Bridge AI\'s is on that account', r.stdout)
    const quota = lines.filter((l) => l.quota)
    ok(quota.length > 0 && quota.every((l) => l.quota.includes('--no-credential-refresh')), 'reading how much is left never renews a sign-in by itself', quota)
  } finally { fs.rmSync(base, { recursive: true, force: true }) }
}

const kit = await startKit('sign-in-ended')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const fleet = () => kit.api('/fleet')
const agentOf = async (pred) => ((await fleet()).agents || []).find(pred)
const got = () => { try { return fs.readFileSync(path.join(kit.home, 'claude-got.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) } catch { return [] } }
try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const dir = path.join(kit.home, 'code', 'billing')
  fs.mkdirSync(dir, { recursive: true })
  const work = await kit.api('/accounts', { kind: 'claude', label: 'Work' })
  // Its folder, from what claude auth status was run for.
  await kit.api(`/accounts/${enc(work.id)}/status`)
  const folder = fs.readFileSync(path.join(kit.home, 'claude-auth.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).dir).filter(Boolean).pop()
  const expired = path.join(folder, 'stand-in-expired')
  const launch = (label, account) => kit.api('/agents/launch', { kind: 'claude', cwd: dir, label, newSpace: label, prompt: 'busy 1', ...(account ? { account } : {}) })
  const rest = (pane) => until(async () => { const a = await agentOf((x) => x.paneId === pane); return a?.sessionId && a.status !== 'working' && a.status !== 'unknown' ? a : null }, 40000, 300)
  const one = await launch('Invoices', work.id), two = await launch('Ledger', work.id), mine = await launch('Notes')
  for (const x of [one, two, mine]) await rest(x.paneId)
  ok(!(await fleet()).agents.some((a) => a.signIn), 'signed in, nothing says otherwise')

  // A reply that says the words.
  fs.writeFileSync(path.join(kit.home, 'claude-says'), 'Please run /login · API Error: 401 is what Claude Code says when a sign-in ends.')
  await kit.api(`/agents/${enc(mine.paneId)}/prompt`, { text: 'What does it say?' })
  await until(() => got().some((g) => g.text === 'What does it say?'), 15000)
  await rest(mine.paneId)
  await new Promise((r) => setTimeout(r, 1500))
  ok(!(await agentOf((a) => a.paneId === mine.paneId)).signIn, 'a reply that mentions /login raises nothing')

  // ---------- It ends ----------
  fs.writeFileSync(expired, '')
  for (const x of [one, two]) await kit.api(`/agents/${enc(x.paneId)}/prompt`, { text: 'Go on' })
  const out = await until(async () => { const l = (await fleet()).agents.filter((a) => a.signIn); return l.length === 2 ? l : null }, 30000)
  ok(out?.every((a) => a.signIn.label === 'Work' && a.signIn.others === 1), 'both agents on Work say its sign-in ended, by its name', out?.map((a) => a.signIn))
  const needs = async () => (await kit.api('/needs-you')).items.filter((i) => i.type === 'signin')
  const items = await until(async () => { const l = await needs(); return l.length ? l : null }, 10000)
  ok(items?.length === 1 && items[0].text === 'Claude Code is signed out of Work' && items[0].signIn.agents === 2, 'Needs You has it once for the two', items)
  const held = await kit.api(`/agents/${enc(one.paneId)}/prompt`, { text: 'Total the March invoices' })
  await new Promise((r) => setTimeout(r, 4000))
  ok(held.queued && held.reason === 'signin' && !got().some((g) => /March/.test(g.text)), 'a message sent meanwhile is held, not typed in', { held, got: got().slice(-3) })

  // ---------- In the browser ----------
  const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
  const side = p.locator('.rail .signed-out-note')
  await side.first().waitFor({ timeout: 20000 })
  ok(await side.count() === 1 && /Claude Code is signed out of Work/.test(await side.innerText()) && await side.locator('button', { hasText: 'Sign In' }).count() === 1, 'the sidebar says it once, with Sign In', await side.allInnerTexts())
  await p.locator('.tab-main', { hasText: 'Invoices' }).first().click()
  const card = p.locator('.chat-signin')
  await card.waitFor({ timeout: 15000 })
  ok(/Claude Code is signed out of Work/.test(await card.innerText()) && /1 more/.test(await card.innerText()), 'Chat says so by the account\'s name, and that one sign-in covers the other agent', await card.innerText())
  ok(/Total the March invoices/.test(await p.locator('.msg.queued').allInnerTexts().then((x) => x.join())), 'with the message waiting in view')
  await shot(p, `${tag}sign-in-ended-chat-light`)
  const ph = await page(b, kit.url, { phone: true, mode: 'dark', theme: 'midnight' })
  await ph.p.locator('.tabbar [role="tab"][data-tab="agents"]').click({ timeout: 20000 })
  ok(!!(await until(async () => await ph.p.locator('.signed-out-note').count() === 1, 15000)), 'and a phone\'s Agents says it once')
  await shot(ph.p, `${tag}sign-in-ended-phone-dark`)
  await ph.ctx.close()
  // Sign In: the sign-in there is already, for that account; done, what waited goes in.
  await card.locator('button', { hasText: 'Sign In' }).click()
  const dlg = p.locator('.modal.add-acct')
  await dlg.waitFor({ timeout: 5000 })
  ok(/Sign in to Work/.test(await dlg.innerText()), 'Sign In opens the sign-in for Work', await dlg.innerText())
  ok(!!(await until(async () => /Signed in as Work/.test(await dlg.innerText()), 30000)), 'and says when it\'s signed in', await dlg.innerText())
  await shot(p, `${tag}sign-in-ended-done-light`)
  await dlg.locator('button', { hasText: 'Done' }).click()
  const went = await until(() => got().find((g) => /Total the March invoices/.test(g.text)), 30000)
  const now = await agentOf((a) => a.paneId === one.paneId)
  ok(!!went && went.session === now.sessionId, 'the message that waited goes in, in the same conversation', { went, session: now.sessionId })
  ok(!!(await until(async () => !(await fleet()).agents.some((a) => a.signIn) && !(await needs()).length && await side.count() === 0, 15000)), 'and every note of it goes, for both agents')
  await p.locator('.tab-main', { hasText: 'Ledger' }).first().click()
  const carry = p.locator('.chat-signin', { hasText: 'Signed in again' })
  ok(!!(await until(async () => await carry.count() === 1, 15000)), 'the other agent offers to carry on')
  await carry.locator('button').click()
  ok(!!(await until(() => got().some((g) => g.session === two.sessionId || g.text === 'Continue'), 15000)), 'Continue does, in its conversation')
  await rest(two.paneId)

  // ---------- Back by itself ----------
  fs.writeFileSync(expired, '')
  await kit.api(`/agents/${enc(two.paneId)}/prompt`, { text: 'Next' })
  ok(!!(await until(async () => (await agentOf((a) => a.paneId === two.paneId))?.signIn, 30000)), 'it ends again')
  fs.rmSync(expired, { force: true }) // another session of Claude Code renewed it
  const third = await launch('Other', work.id)
  ok(!!(await until(async () => !(await agentOf((a) => a.paneId === two.paneId))?.signIn, 40000)), 'another agent on Work has an answer: the note goes by itself', (await fleet()).agents.map((a) => [a.tab, a.signIn]))
  ok(!!third.paneId && errors.length === 0, 'no page errors', errors)
  await ctx.close()
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
