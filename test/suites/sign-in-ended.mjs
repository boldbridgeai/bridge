// A sign-in that ended (server/signins.js, server/transcripts.js signIn), with a stand-in Claude Code
// whose account's sign-in is out (stand-in-expired in its config folder: "Please run /login · API
// Error: 401 …", its own error, until `claude auth login`; and stand-in-signed-out, so its own
// status says so too), in the browser named by
// BRIDGE_TEST_BROWSER. Two agents on one account: Needs You has one item, the sidebar one line, Chat
// a line with the account's name and Sign In, and none asks twice. A message sent meanwhile is held,
// not typed in, and goes in once it's signed in, in the same conversation, or at Send now; /login is
// never held. Only an agent saying so, its status signed in, holds nothing: a message is the next try.
// Nor does what a conversation ended on before it was resumed. When another session's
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
  ok(!c([you(1, 'hi'), say(2, 'API Error: 403 Request not allowed', own)]).ended && !c([you(1, 'hi'), say(2, 'Please run /login · API Error: 403 {"error":{"type":"forbidden","message":"Request not allowed"}}', own)]).ended
    && !c([you(1, 'hi'), say(2, 'API Error: 401 token rejected by gateway', own)]).ended, 'a refusal that signing in doesn\'t mend (a gateway\'s, a network\'s) isn\'t one')
  ok(!!c([you(1, 'hi'), say(2, 'Please run /login · API Error: 403 OAuth token has been revoked', own)]).ended, 'but one it says is over is, whatever the number')
  ok(c([say(1, 'ok'), say(2, 'Please run /login', own)]).ok === Date.parse(at(1)), 'and it says when it last had an answer')
  ok(c([say(1, 'Please run /login', own), you(2, '<command-name>/login</command-name>'), you(3, '<local-command-stdout>Login successful</local-command-stdout>')]).ok === Date.parse(at(3)), 'signed in by /login in its own terminal: it\'s over')
  ok(!c([say(1, 'Invalid API key · Fix external API key', own)]).ended, 'a key of yours that\'s wrong isn\'t a sign-in to do again')
  const ev = (n, type, p) => ({ timestamp: at(n), type, payload: p })
  const x = (list) => signInOf('codex', list)
  ok(!!x([ev(1, 'event_msg', { type: 'user_message', message: 'hi' }), ev(2, 'event_msg', { type: 'error', message: 'Your access token could not be refreshed because your refresh token was already used. Please log out and sign in again.' })]).ended, 'Codex\'s own error is one')
  // (Where Codex keeps an error: in its task_complete, codex-rs/protocol/src/protocol.rs 0.150 to 0.180.)
  const over = (n, message, info = 'other') => ev(n, 'event_msg', { type: 'task_complete', turn_id: 't', last_agent_message: null, error: { message, codex_error_info: info } })
  ok(x([ev(1, 'event_msg', { type: 'user_message', message: 'hi' }), over(2, 'Your access token could not be refreshed because your refresh token has expired. Please log out and sign in again.', 'unauthorized')]).ended?.at === Date.parse(at(2)), 'and one its turn ended with, where Codex keeps it now')
  ok(!x([ev(1, 'event_msg', { type: 'user_message', message: 'hi' }), over(2, 'Incorrect API key provided', 'unauthorized')]).ended, 'not a key of yours that\'s wrong')
  ok(!x([over(1, 'stream disconnected before completion')]).ended, 'nor another error its turn ended with')
  ok(!x([ev(1, 'event_msg', { type: 'agent_message', message: 'Please sign in again.' })]).ended, 'a reply of Codex\'s that says it isn\'t')
  ok(!x([ev(1, 'event_msg', { type: 'error', message: 'stream disconnected before completion' })]).ended, 'nor its other errors')
}

// ---------- What it makes of that, by the account's own check ----------
{
  const { make } = await import('../../server/signins.js')
  let clock = Date.parse('2026-12-23T10:00:00Z')
  const tick = async (ms = 1000) => { clock += ms; await new Promise((r) => setTimeout(r, 1)) }
  const worldOf = (check, began) => {
    const log = { ended: null, ok: 0 }, at = {}
    const s = make({ now: () => clock, began, transcript: () => ({ signIn: { ...log } }), accounts: { supports: () => true, signedInAt: () => at.in || 0, noteSignedIn: (id, t) => { at.in = t }, nameOf: () => 'Work', colorOf: () => 1, check: async () => check() } })
    let seq = 0
    // (Looked at twice: once to ask its status, then with the answer.)
    const look = async (more = {}) => {
      let a
      for (let i = 0; i < (more.once ? 1 : 2); i++) { a = { kind: 'claude', paneId: 'p', sessionId: 's', seq: ++seq, status: 'idle', ...more }; s.decorate([a]); if (!more.once) await tick() }
      return { note: a.signIn || null, held: s.of('p') }
    }
    return { log, look }
  }
  const old = worldOf(() => ({ signedIn: false }), () => clock - 1000)
  old.log.ended = { at: Date.parse('2026-12-01T10:00:00Z'), text: 'Please run /login' }
  const was = await old.look()
  ok(!was.note && !was.held, 'what a conversation ended on before it was resumed here isn\'t its account now', was)
  const start = clock
  const said = worldOf(() => ({ signedIn: true }), () => start)
  await said.look(); await tick(); said.log.ended = { at: clock, text: 'Please run /login' }
  const s1 = await said.look()
  ok(s1.note && !s1.note.out && !s1.held, 'an agent says to sign in, its status says it is: noted, and nothing waits', s1)
  const dunno = worldOf(() => ({ signedIn: false, sure: false }), () => start)
  dunno.log.ended = { at: clock, text: 'Please run /login' }
  const s2 = await dunno.look()
  ok(s2.note && !s2.held, 'nor when its status gives no answer', s2)
  let state = { signedIn: false }
  const out = worldOf(() => state, () => start)
  out.log.ended = { at: clock, text: 'Please run /login' }
  const s3 = await out.look()
  ok(s3.note?.out && s3.held, 'its status says signed out too: messages wait', s3)
  await out.look({ status: 'working' }); out.log.ended = { at: clock, text: 'Please run /login' }
  const s6 = await out.look({ once: true })
  ok(s6.held, 'a message sent all the same, and turned away again: the others still wait', s6)
  state = { signedIn: true }; await tick(30_000)
  await out.look(); const s4 = await out.look()
  ok(!s4.note && !s4.held, 'signed in again anywhere else: within half a minute the note goes, and what waited can', s4)
  const other = worldOf(() => ({ signedIn: false }), () => start)
  await other.look(); other.log.ended = { at: start - 5000, text: 'Please run /login' }
  const s5 = await other.look({ sessionId: 's-old' })
  ok(!s5.note, 'an old conversation resumed in the agent\'s own terminal says nothing either', s5)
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
    prog(path.join(base, 'node_modules', '.bin', 'quota-axi'), `require('fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify({ at: Date.now(), quota: process.argv.slice(2) }) + '\\n'); const only = process.argv.includes('grok'), kept = process.argv.includes('--no-credential-refresh'); const grok = kept ? { provider: 'grok', state: { status: 'error', error: 'Grok access token expired' } } : { provider: 'grok', state: { status: 'fresh' }, account: { email: 'g@example.com' }, windows: [] }; console.log(JSON.stringify({ providers: only ? [grok] : [{ provider: 'claude', state: { status: 'error' }, account: { email: 'a@example.com' } }, grok] }))`)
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
      // One about to start is counted in before it's up, so no renewal begins between.
      const m = fs.readFileSync(${JSON.stringify(log)}, 'utf8').length
      const up = accounts.starting ? await accounts.starting([a.id]) : (await accounts.settled(a.id), () => {})
      const meanwhile = await accounts.renew(a.id, { force: true })
      console.log(JSON.stringify({ starting: meanwhile, ran: fs.readFileSync(${JSON.stringify(log)}, 'utf8').length > m }))
      up()
      // One that couldn't be started at all (a character no program can be given) is counted out again.
      const consult = await import('./server/consult.js')
      const e = await accounts.withAccounts({ claude: { id: a.id, label: 'Work', problem: null } }, () => Promise.race([consult.oneShot('claude', 'a\\0b'), new Promise((_, no) => setTimeout(() => no(new Error('never came back')), 4000))])).catch((x) => x)
      console.log(JSON.stringify({ threw: e?.message, after: await accounts.renew(a.id, { force: true }) }))
      const { makeQuota } = await import('./server/feeds.js')
      const read = await makeQuota({ quota: { read: true } })(true).catch(() => ({}))
      console.log(JSON.stringify({ grok: (read.providers || []).find((p) => p.provider === 'grok')?.usable }))
      process.exit(0)`)
    const r = spawnSync(process.execPath, [path.join(base, 'run.mjs')], { cwd: base, encoding: 'utf8', timeout: 50000, env: { HOME: home, USERPROFILE: home, BRIDGE_HOME: path.join(base, 'data'), PATH: `${bin}${path.delimiter}/usr/bin${path.delimiter}/bin`, BRIDGE_PATH: `${bin}${path.delimiter}/usr/bin${path.delimiter}/bin`, SHELL: '/bin/sh' } })
    const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []
    const at = (what, k) => lines.find((l) => l.what === what && l[k])?.at
    ok(at('doctor', 'ends') <= at('agent', 'begins'), 'an agent starting while its account\'s sign-in is being renewed waits for that, so the two never renew at once', { lines, out: r.stdout, err: r.stderr?.slice(-300), log: r.stdout })
    ok(/"busy":false,"ran":false/.test(r.stdout), 'and nothing renews it while something of Bridge AI\'s is on that account', r.stdout)
    ok(/"starting":false,"ran":false/.test(r.stdout), 'nor between an agent\'s start and its being up', r.stdout)
    ok(/"threw":"(?!never)[^"]+","after":true/.test(r.stdout), 'one that couldn\'t start leaves its account free, so its sign-in is still renewed', r.stdout)
    // One that hangs: waited for once, 20 s from when it began, then left alone. (Time runs 40 times as fast.)
    fs.writeFileSync(path.join(base, 'hang.mjs'), `
      const t0 = Date.now(), real = Date.now.bind(Date), st = setTimeout
      Date.now = () => t0 + (real() - t0) * 40
      globalThis.setTimeout = (f, ms, ...a) => st(f, ms / 40, ...a)
      const accounts = await import('./server/accounts.js')
      accounts.whileRenewing('claude-hang', () => new Promise(() => {}))
      const waits = []
      for (let i = 0; i < 4; i++) { const t = Date.now(); await accounts.settled('claude-hang'); waits.push(Math.round((Date.now() - t) / 1000)) }
      console.log(JSON.stringify(waits)); process.exit(0)`)
    const h = spawnSync(process.execPath, [path.join(base, 'hang.mjs')], { cwd: base, encoding: 'utf8', timeout: 20000, env: { HOME: home, USERPROFILE: home, BRIDGE_HOME: path.join(base, 'data'), PATH: `${bin}${path.delimiter}/usr/bin${path.delimiter}/bin`, BRIDGE_PATH: `${bin}${path.delimiter}/usr/bin${path.delimiter}/bin` } })
    const waits = (() => { try { return JSON.parse(h.stdout.trim()) } catch { return [] } })()
    ok(waits.length === 4 && waits[0] >= 15 && waits.slice(1).every((s) => s <= 1), 'a renewal that hangs holds up one start for 20 s, and none after it', { waits, err: h.stderr?.slice(-300) })
    const quota = lines.filter((l) => l.quota)
    const forGrok = quota.filter((l) => l.quota.includes('grok'))
    ok(quota.length > forGrok.length && quota.filter((l) => !forGrok.includes(l)).every((l) => l.quota.includes('--no-credential-refresh')), 'reading how much is left never renews a sign-in of Claude Code or Codex by itself', quota)
    ok(forGrok.length === 1 && !forGrok[0].quota.includes('--no-credential-refresh') && /"grok":true/.test(r.stdout), 'and Grok\'s, which ran out, is still renewed by its own CLI', { quota, out: r.stdout })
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
  const expired = path.join(folder, 'stand-in-expired'), signedOut = path.join(folder, 'stand-in-signed-out')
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
  fs.writeFileSync(expired, ''); fs.writeFileSync(signedOut, '')
  for (const x of [one, two]) await kit.api(`/agents/${enc(x.paneId)}/prompt`, { text: 'Go on' })
  const out = await until(async () => { const l = (await fleet()).agents.filter((a) => a.signIn); return l.length === 2 && l.every((a) => a.signIn.out) ? l : null }, 30000)
  ok(out?.every((a) => a.signIn.label === 'Work' && a.signIn.others === 1), 'both agents on Work say its sign-in ended, by its name', out?.map((a) => a.signIn))
  const needs = async () => (await kit.api('/needs-you')).items.filter((i) => i.type === 'signin')
  const items = await until(async () => { const l = await needs(); return l.length ? l : null }, 10000)
  ok(items?.length === 1 && items[0].text === 'Claude Code is signed out of Work' && items[0].signIn.agents === 2, 'Needs You has it once for the two', items)
  const held = await kit.api(`/agents/${enc(one.paneId)}/prompt`, { text: 'Total the March invoices' })
  await new Promise((r) => setTimeout(r, 4000))
  ok(held.queued && held.reason === 'signin' && !got().some((g) => /March/.test(g.text)), 'a message sent meanwhile is held, not typed in', { held, got: got().slice(-3) })

  const inTerm = await kit.api(`/agents/${enc(two.paneId)}/prompt`, { text: '/login' })
  ok(!inTerm.queued, '/login isn\'t held: it\'s how to sign in there', inTerm)
  await until(async () => got().some((g) => g.text === '/login') && (await agentOf((a) => a.paneId === two.paneId)).signIn?.out, 20000)

  // ---------- In the browser ----------
  const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
  const side = p.locator('.rail .signed-out-note')
  await side.first().waitFor({ timeout: 20000 })
  ok(await side.count() === 1 && /Claude Code is signed out of Work/.test(await side.innerText()) && await side.locator('button', { hasText: 'Sign In' }).count() === 1, 'the sidebar says it once, with Sign In', await side.allInnerTexts())
  await p.locator('.tab-main', { hasText: 'Invoices' }).first().click()
  const card = p.locator('.chat-signin')
  await card.waitFor({ timeout: 15000 })
  await until(async () => /1 more/.test(await card.innerText()), 10000) // (the other agent's turn comes a moment later)
  ok(/Claude Code is signed out of Work/.test(await card.innerText()) && /1 more/.test(await card.innerText()), 'Chat says so by the account\'s name, and that one sign-in covers the other agent', await card.innerText())
  ok(/Total the March invoices/.test(await p.locator('.msg.queued').allInnerTexts().then((x) => x.join())), 'with the message waiting in view')
  // Send now: it goes though the account is out, and says so again if it still is.
  await kit.api(`/agents/${enc(one.paneId)}/prompt`, { text: 'Total April too' })
  const april = p.locator('.msg.queued', { hasText: 'Total April too' })
  await april.locator('button', { hasText: 'Send now' }).click({ timeout: 10000 })
  ok(!!(await until(() => got().some((g) => /Total April too/.test(g.text)), 15000)) && !got().some((g) => /March/.test(g.text)), 'Send now sends the one it\'s on, signed out or not, and the other goes on waiting', got().slice(-3))
  ok(!!(await until(async () => (await agentOf((a) => a.paneId === one.paneId))?.signIn?.out, 30000)), 'and the note is back when the agent says the same again')
  await shot(p, `${tag}sign-in-ended-chat-light`)
  const ph = await page(b, kit.url, { phone: true, mode: 'dark', theme: 'midnight' })
  await ph.p.locator('.tabbar [role="tab"][data-tab="agents"]').click({ timeout: 20000 })
  ok(!!(await until(async () => await ph.p.locator('.signed-out-note').count() === 1, 15000)), 'and a phone\'s Agents says it once')
  await shot(ph.p, `${tag}sign-in-ended-phone-dark`)
  await ph.ctx.close()
  // An agent in a window of its own: Sign In opens the same sheet there (it did nothing before).
  {
    const waits = path.join(kit.home, 'claude-login.json') // (its login waits for the browser)
    fs.writeFileSync(waits, '{}')
    const w = await page(b, `${kit.url}/?window=${enc(one.paneId)}`, { mode: 'light', theme: 'sky' })
    await w.p.locator('.solo .chat-signin button', { hasText: 'Sign In' }).click({ timeout: 20000 })
    ok(!!(await until(() => w.p.locator('.modal.add-acct .as-signin').count(), 10000)) && /Sign in to Work/.test(await w.p.locator('.modal.add-acct').innerText()), 'in a window of its own, Sign In opens the sign-in for Work too', await w.p.locator('.modal.add-acct').innerText().catch(() => ''))
    await w.p.keyboard.press('Escape')
    await until(async () => !(await w.p.locator('.modal.add-acct').count()), 5000)
    ok(w.errors.length === 0, 'its window: no page errors', w.errors)
    await w.ctx.close()
    fs.rmSync(waits)
  }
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

  // ---------- Only the agent says so (its status is signed in) ----------
  fs.writeFileSync(expired, '')
  await kit.api(`/agents/${enc(two.paneId)}/prompt`, { text: 'Next' })
  const said = await until(async () => { const a = await agentOf((x) => x.paneId === two.paneId); return a?.signIn ? a : null }, 30000)
  await new Promise((r) => setTimeout(r, 2500)) // (its status asked meanwhile)
  ok(said && !said.signIn.out, 'an agent says to sign in while its status says it is: noted, not as signed out', said?.signIn)
  const says = p.locator('.chat-signin', { hasText: 'says to sign in to Work again' })
  ok(!!(await until(async () => await says.count() === 1 && /send a message to try again/.test(await says.innerText()), 10000)), 'Chat says what the agent said, and that a message tries again')
  await shot(p, `${tag}sign-in-says-light`)
  fs.rmSync(expired, { force: true }) // it had passed
  const tried = await kit.api(`/agents/${enc(two.paneId)}/prompt`, { text: 'Try once more' })
  ok(tried.reason !== 'signin' && !!(await until(() => got().some((g) => /Try once more/.test(g.text)), 15000)), 'a message isn\'t held on that: it goes in, as the try', tried)
  ok(!!(await until(async () => { const a = await agentOf((x) => x.paneId === two.paneId); return a.status !== 'working' && !a.signIn }, 30000)), 'and its answer clears the note')
  await rest(two.paneId)

  // ---------- An old conversation that ended on one ----------
  fs.writeFileSync(expired, '')
  await kit.api(`/agents/${enc(two.paneId)}/prompt`, { text: 'Next one' })
  const old = await until(async () => { const a = await agentOf((x) => x.paneId === two.paneId); return a?.signIn ? a : null }, 30000)
  ok(!!old, 'it ends again')
  await kit.api(`/tabs/${enc(old.tabId)}/close`, {})
  await until(async () => !(await agentOf((a) => a.paneId === two.paneId)), 10000)
  fs.rmSync(expired, { force: true })
  const again = await kit.api('/sessions/resume', { kind: 'claude', sessionId: old.sessionId, cwd: dir, label: 'Ledger', workspace: 'Ledger' })
  const resumed = await until(async () => { const a = await agentOf((x) => x.paneId === again.paneId); return a?.sessionId === old.sessionId && a.status !== 'working' && a.status !== 'unknown' ? a : null }, 30000)
  await new Promise((r) => setTimeout(r, 3000))
  const after = await agentOf((a) => a.paneId === again.paneId)
  const hello = await kit.api(`/agents/${enc(again.paneId)}/prompt`, { text: 'Hello again' })
  // (A conversation resumed: the stand-in writes down what it's typed, in claude-typed.log.)
  const typed = await until(() => { try { return fs.readFileSync(path.join(kit.home, 'claude-typed.log'), 'utf8').includes('Hello again') } catch { return false } }, 15000)
  ok(resumed?.accountId === work.id && !after.signIn && hello.reason !== 'signin' && typed, 'resumed, it isn\'t shown as signed out, and a message to it goes in', { account: resumed?.accountId, signIn: after.signIn, hello, typed })

  // ---------- Back by itself ----------
  fs.writeFileSync(expired, '')
  await kit.api(`/agents/${enc(one.paneId)}/prompt`, { text: 'And May' })
  ok(!!(await until(async () => (await agentOf((a) => a.paneId === one.paneId))?.signIn, 30000)), 'another\'s ends')
  fs.rmSync(expired, { force: true }) // another session of Claude Code renewed it
  const third = await launch('Other', work.id)
  ok(!!(await until(async () => !(await agentOf((a) => a.paneId === one.paneId))?.signIn, 40000)), 'another agent on Work has an answer: the note goes by itself', (await fleet()).agents.map((a) => [a.tab, a.signIn]))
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
