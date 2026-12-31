// Setting an agent up from its row (src/components/AgentSetup.jsx, server/agentsetup.js), in the
// browser named by BRIDGE_TEST_BROWSER, in Settings › Agents & Models › Agents, where the rows are the
// first run's own (new-install covers that page): what goes wrong and what each row then says. Nothing
// real runs: the kit's stand-in installer (told to fail by a file), stand-in agents, and a stand-in
// open, so no real browser opens and no real account is signed in to.
//   An install that fails: why, in words, with Try again, and its terminal when asked for; one whose
//   tab is closed half way; cancelled half way, its tab gone. Two pressed at once both going, and
//   still there after a reload.
//   A sign-in: its other ways (an Anthropic Console account started as that, an API key opening Model
//   Providers), cancelled with its tab gone; one that asks something the steps can't answer showing
//   its own terminal by itself, answered there, then Ready.
//   Two programs called grok, xAI's (Grok Build) and another maker's: whose each is told by what it
//   belongs to (server/groks.js, in this process, laid out as each installer leaves it); where the
//   one here isn't xAI's, its row says whose it is, and xAI's is one Set up beside it that touches
//   nothing of yours, both then there; where xAI's would take its place, no Set up, and why; what was
//   saved as Grok before is the one it was.
//   Every row with a name that fits on a phone, its buttons 40 px.
//   Sign in from anywhere else (New, Today's brief, Usage): the same steps in a sheet over it, stopped
//   when it's closed, gone by itself once signed in with what asked for it; an agent that isn't here set
//   up in the sheet first; on a phone, whole and in reach.
//   From a phone paired through the relay (stand-ins/relay.mjs): Set up installs on the computer, and
//   the sign-in's page opens on the phone, its code pasted there.
// And where the first run's old questions went:
//   A model on this computer: Start, then Open Models at what fits here, nothing downloaded.
//   What you use Bridge AI for, in Settings › You: changes what it had set and nothing you changed.
//   Keeping the computer awake, asked once a phone is paired, answered once, never from the phone.
//   Your notes in Obsidian, one line under the first meeting's notes: once, with that meeting only,
//   gone for good at No thanks, on with the vault picked at Use Obsidian, never on the phone, and
//   never where there's no vault or there are meetings from before.
import fs from 'node:fs'
import path from 'node:path'
import { xaiGrok, npmGrok, ownGrok } from '../lib/groks.mjs'
import { openPicker, pickerRows, pickerSide } from '../lib/picker.mjs'
import { startHub } from '../stand-ins/huggingface.mjs'
import { startKit, startRelay, checks, until, sleep, browser, page, shot, listening, phoneFaults, browserNotice, phoneSaw, noServiceWorker, asPerson, TEST, IS_WIN, IS_MAC, withoutCutOff } from '../lib/harness.mjs'

const { ok, skip, done } = checks('agent-setup')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const standIn = (n) => fs.readFileSync(path.join(TEST, 'stand-ins', `${n}.cjs`), 'utf8')
const linesOf = (f) => { try { return fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean) } catch { return [] } }
const relay = await startRelay('agent-setup')
const kits = []
const kitOf = async (name, o) => { const k = await startKit(name, o); kits.push(k); return k }

// Obsidian's own list of its vaults, and a meeting with its notes, as they're kept.
const vaults = (home, names) => {
  const conf = IS_MAC ? path.join(home, 'Library', 'Application Support', 'obsidian') : IS_WIN ? path.join(home, 'AppData', 'Roaming', 'obsidian') : path.join(home, '.config', 'obsidian')
  fs.mkdirSync(conf, { recursive: true })
  const at = names.map((n) => { const v = path.join(home, n); fs.mkdirSync(path.join(v, '.obsidian'), { recursive: true }); return v })
  fs.writeFileSync(path.join(conf, 'obsidian.json'), JSON.stringify({ vaults: Object.fromEntries(at.map((v, i) => [`v${i}`, { path: v, ts: i + 1, open: i === 0 }])) }))
  return at
}
const meeting = (data, id, title, day) => {
  const d = path.join(data, 'meetings', id)
  fs.mkdirSync(path.join(d, 'captures'), { recursive: true })
  const at = `${day}T12:00:00.000Z`
  fs.writeFileSync(path.join(d, 'meeting.json'), JSON.stringify({ id, title, startedAt: at, endedAt: `${day}T12:30:00.000Z`, status: 'done', seconds: 1800, kind: 'general', call: 'off', summarizedAt: at, event: null, captures: [] }))
  fs.writeFileSync(path.join(d, 'summary.md'), '## Summary\n\nWe planned the launch.\n')
  fs.writeFileSync(path.join(d, 'transcript.jsonl'), `${JSON.stringify({ engine: 'test', src: 'you', t0: 1, t1: 4, text: 'Welcome.' })}\n`)
}
const FIRST = '20261201-120000-aaaaaa', SECOND = '20261202-120000-bbbbbb'

const kit = await kitOf('agent-setup', { window: true, env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile)); return {} } })
kit.program('open', standIn('open'))
kit.program('npm', "console.log(process.argv[2] === 'prefix' ? process.env.HOME + '/npm-global' : '10.0.0')\n")
kit.program('node', "console.log('v22.0.0')\n")
fs.writeFileSync(path.join(kit.bin, 'claude.standin.cjs'), standIn('claude'))
fs.writeFileSync(path.join(kit.bin, 'codex.standin.cjs'), standIn('codex'))
// A Cursor whose sign-in asks a question of its own, then signs in.
const cursorIn = path.join(kit.home, 'cursor-in')
fs.writeFileSync(path.join(kit.bin, 'cursor-agent.standin.cjs'), `const fs = require('node:fs')
const a = process.argv.slice(2)
if (a[0] === 'status') { console.log(JSON.stringify({ isAuthenticated: fs.existsSync(${JSON.stringify(cursorIn)}) })); process.exit(0) }
if (a[0] !== 'login') { console.log('1.0.0'); process.exit(0) }
process.stdout.write('This computer is not known to Cursor yet.\\nTrust it and sign in? (y/n) ')
process.stdin.on('data', (d) => { if (/y/i.test(String(d))) { fs.writeFileSync(${JSON.stringify(cursorIn)}, ''); console.log('\\nLogged in.'); process.exit(0) } })
`)
fs.mkdirSync(path.join(kit.home, '.claude'), { recursive: true })
fs.writeFileSync(path.join(kit.home, 'claude-login.json'), '{}')
fs.writeFileSync(path.join(kit.home, '.claude', 'stand-in-signed-out'), '')
await kit.api('/setup', { name: 'Tester', use: 'both' })
await kit.api('/setup/agents?fresh=1')
const tabsOf = async (re) => ((await kit.api('/fleet')).tabs || []).filter((x) => re.test(x.label))
const agentOf = async (kind) => (await kit.api('/setup/agents')).agents.find((a) => a.kind === kind)

const openSection = async (p, section, sel) => {
  await listening(p, 'bridge-open-settings').catch(() => {})
  await until(async () => { if (await p.locator(sel).count()) return true; await p.evaluate((s) => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: s } })), section); return p.locator(sel).first().waitFor({ timeout: 2500 }).then(() => true, () => false) }, 25000, 200)
}
const rowIn = (p, kind) => p.locator(`.modal.settings .as-row[data-agent="${kind}"]`)
const stateIs = (row, state, ms = 30000) => until(async () => (await row.getAttribute('data-state').catch(() => null)) === state, ms, 150)
// A row's sign-in steps, opened where another's are.
const steps = async (row) => { if (!(await row.locator('.as-signin').count())) await row.locator('.as-acts .btn', { hasText: 'Sign in' }).click({ timeout: 10000 }); await row.locator('.as-signin').waitFor({ timeout: 10000 }) }
const press = (row, words) => row.locator('button', { hasText: words }).first().click({ timeout: 10000 })

try {
  const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky', before: (c) => c.route(/^https:\/\/(claude\.com|claude\.ai|platform\.claude\.com|console\.anthropic\.com|auth\.openai\.com|cursor\.com)\//, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>A sign-in page (a test)</title>' })) })
  await openSection(p, 'agents', '.modal.settings .as-row')
  const [claude, codex] = ['claude', 'codex'].map((k) => rowIn(p, k))
  const cursor = rowIn(p, 'cursor')

  // ---------- An install that fails, one closed, one cancelled ----------
  fs.writeFileSync(path.join(kit.bin, 'claude.fails.txt'), 'curl: (6) Could not resolve host: claude.ai')
  await press(claude, 'Set up')
  ok(await stateIs(claude, 'failed'), 'an install that fails: its row says so', await claude.innerText())
  const why = await claude.innerText()
  ok(/Couldn't install Claude Code: /.test(why) && /Try again/.test(why) && !/undefined|null|exit code/i.test(why), 'why, in words, and what to do', why)
  ok(!(await claude.locator('.as-term').count()), 'its terminal isn\'t shown unasked')
  await press(claude, 'Show the terminal')
  ok(!!(await until(() => claude.locator('.as-term .xterm').count(), 10000)), 'Show the terminal: what the installer said, in place')
  await shot(p, `${tag}agent-setup-failed`)
  fs.rmSync(path.join(kit.bin, 'claude.fails.txt'))
  await press(claude, 'Try again')
  ok(await stateIs(claude, 'install', 10000) && (await tabsOf(/Claude Code/)).length === 1, 'Try again installs it again, in place of the one that failed', (await tabsOf(/./)).map((x) => x.label))
  // Its tab closed half way.
  const mid = await until(async () => { const t = await tabsOf(/Claude Code/); return t[0] }, 8000)
  await kit.api(`/tabs/${mid.tabId}/close`, {})
  ok(await stateIs(claude, 'failed') && /was closed before it was done/.test(await claude.innerText()), 'its tab closed half way: said so, with Try again', await claude.innerText())
  await press(claude, 'Try again')
  await stateIs(claude, 'install', 10000)
  await until(async () => (await agentOf('claude')).job?.paneId, 8000)
  await press(claude, 'Cancel')
  ok(await stateIs(claude, 'none', 10000) && !!(await until(async () => !(await tabsOf(/Claude Code/)).length, 8000)), 'Cancel: back to not set up, its tab gone', (await tabsOf(/./)).map((x) => x.label))

  // ---------- Two at once, and a reload ----------
  await press(claude, 'Set up')
  await press(codex, 'Set up')
  ok(!!(await until(async () => ['claude', 'codex'].every((k) => linesOf(path.join(kit.bin, 'installs.log')).at(-1) && true) && (await agentOf('claude')).job && (await agentOf('codex')).job, 8000)), 'two pressed: both going at once')
  await p.reload()
  await openSection(p, 'agents', '.modal.settings .as-row')
  ok(['install', 'signin'].includes(await until(async () => { const s = await claude.getAttribute('data-state'); return s !== 'looking' && s }, 10000)), 'the window reloaded: still going, and said', await claude.getAttribute('data-state'))
  ok(await stateIs(claude, 'signin') && await stateIs(codex, 'signin'), 'both in, waiting to be signed in', [await claude.innerText(), await codex.innerText()])
  ok(await p.locator('.modal.settings .as-signin').count() === 1, 'one sign-in\'s steps at a time')

  // ---------- Signing in: the other ways, and cancelled ----------
  await steps(claude)
  await press(claude, 'Other ways to sign in')
  const ways = await claude.locator('.as-ways').innerText()
  ok(/With an Anthropic Console account\s*Billed by use, not by a plan\./.test(ways) && /With an API key\s*Billed by use, by the provider\./.test(ways), 'its other ways, with what each costs', ways)
  await shot(p, `${tag}agent-setup-ways`)
  await press(claude, 'With an Anthropic Console account')
  ok(!!(await until(() => linesOf(path.join(kit.home, 'claude-auth.log')).some((l) => /"login","--console"/.test(l)), 15000)), 'the Console one starts Claude Code\'s sign-in for that', linesOf(path.join(kit.home, 'claude-auth.log')).slice(-2))
  ok((await tabsOf(/^Sign in: /)).length === 1, 'in one tab')
  await press(claude, 'Cancel')
  ok(await stateIs(claude, 'signedout', 10000) && !!(await until(async () => !(await tabsOf(/^Sign in: /)).length, 8000)), 'Cancel: not signed in, its tab gone, Sign in there for later', [await claude.innerText(), (await tabsOf(/./)).map((x) => x.label)])

  // ---------- One that asks what the steps can't answer ----------
  if (IS_WIN) skip('a sign-in that asks a question of its own', 'its stand-in is run by a .cmd here, which has no terminal of its own to answer in')
  else {
    if (!(await cursor.isVisible())) await p.locator('.modal.settings .as-fold > summary').first().click()
    const grok = await rowIn(p, 'grok').innerText().catch(() => '')
    ok(/Grok Build\s*Made by xAI/.test(grok) && !/not xAI|beside/.test(grok) && !(await rowIn(p, 'grok-cli').count()) && !/Made by/.test(await cursor.innerText()), 'More agents: Grok Build says who makes it before it\'s set up, and no other Grok is offered', grok)
    await press(cursor, 'Set up')
    ok(await stateIs(cursor, 'signin'), 'another agent, from More agents: installed the same way', await cursor.innerText())
    await steps(cursor)
    await press(cursor, 'Open sign-in page')
    ok(!!(await until(async () => /asks something only its own terminal can answer\. Answer it here\./.test(await cursor.innerText()) && await cursor.locator('.as-term .xterm').count(), 20000)), 'its sign-in asks a question: said so, and its terminal is there by itself', await cursor.innerText())
    await shot(p, `${tag}agent-setup-asks`)
    await cursor.locator('.as-term .terminal-host').click()
    await p.keyboard.type('y')
    await p.keyboard.press('Enter')
    ok(await stateIs(cursor, 'ready', 25000), 'answered there: signed in, and Ready', await cursor.innerText())
  }
  // With an API key: Model Providers, where keys are.
  await steps(claude)
  ok(!!(await until(async () => (await tabsOf(/^Sign in: /)).length === 1, 10000)), 'Sign in, on one that\'s installed: its sign-in page opens at once', (await tabsOf(/./)).map((x) => x.label))
  await press(claude, 'Other ways to sign in')
  await press(claude, 'With an API key')
  ok(!!(await until(() => p.locator('.modal.settings .pv-card').count(), 10000)), 'With an API key opens Model Providers')
  ok(!!(await until(async () => !(await tabsOf(/^Sign in: /)).length, 8000)), 'and stops the sign-in it\'s instead of', (await tabsOf(/./)).map((x) => x.label))
  ok(withoutCutOff(errors).length === 0, 'Settings: no page errors', errors)
  await ctx.close()

  // ---------- A phone's width: nothing past the edge, whole buttons ----------
  {
    const { ctx: c2, p: q, errors: errs } = await page(b, kit.url, { mode: 'dark', theme: 'midnight', phone: true })
    await openSection(q, 'agents', '.modal.settings .as-row')
    await until(async () => (await rowIn(q, 'claude').getAttribute('data-state')) !== 'looking', 10000)
    const faults = await phoneFaults(q, '.modal.settings')
    ok(!faults.length, 'a phone\'s width: every row fits, every button is a whole target', faults)
    await shot(q, `${tag}agent-setup-phone`)
    ok(withoutCutOff(errs).length === 0, 'a phone\'s width: no page errors', errs)
    await c2.close()
  }

  // ---------- Two programs called grok ----------
  if (IS_WIN) skip('telling xAI\'s grok from another maker\'s', 'its stand-ins are laid out as on macOS and Linux')
  else {
    const groks = await import('../../server/groks.js')
    const from = process.env.GROK_HOME
    // Whose each is, laid out as its installer leaves it, none of them run (each would leave a file).
    const ran = path.join(kit.home, 'grok-ran')
    const src = `require('node:fs').writeFileSync(${JSON.stringify(ran)}, '')\n`
    const look = async (lay) => {
      const h = fs.mkdtempSync(path.join(kit.home, 'whose-'))
      const bin = path.join(h, 'bin')
      fs.mkdirSync(bin)
      process.env.GROK_HOME = path.join(h, '.grok')
      lay(h, bin)
      const g = await groks.find(bin)
      const at = (p) => (p ? path.relative(h, p) : null)
      return { xai: at(g.xai?.path), other: at(g.other?.path), by: g.other ? groks.madeBy(g.other) : null, first: g.first, beside: g.beside, inTheWay: at(g.inTheWay) }
    }
    const script = (at, text) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, text, { mode: 0o755 }) }
    const same = (got, want, words) => ok(Object.entries(want).every(([k, v]) => JSON.stringify(got[k]) === JSON.stringify(v)), words, got)
    try {
      same(await look(() => {}), { xai: null, other: null, first: null, beside: false, inTheWay: null }, 'no grok here: none, and nothing in its way')
      same(await look((h) => xaiGrok(h, src)), { xai: '.grok/bin/grok', other: null, first: null, beside: false }, 'xAI\'s own installer\'s, in its own folder and not on your PATH: xAI\'s')
      same(await look((h, bin) => npmGrok(h, bin, src, { pkg: '@xai-official/grok' })), { xai: 'bin/grok', other: null, first: 'xai' }, 'npm\'s @xai-official/grok: xAI\'s')
      same(await look((h, bin) => npmGrok(h, bin, src)), { xai: null, other: 'bin/grok', by: { name: 'Vibe Kit', not: 'xAI' }, first: 'other', beside: true, inTheWay: null }, 'npm\'s @vibe-kit/grok-cli: Vibe Kit\'s')
      same(await look((h, bin) => { npmGrok(h, bin, src); xaiGrok(h, src) }), { xai: '.grok/bin/grok', other: 'bin/grok', first: 'other' }, 'both: each found, a terminal\'s grok still the one it was')
      same(await look((h, bin) => npmGrok(h, bin, src, { pkg: 'grok-cli' })), { xai: null, by: { pkg: 'grok-cli', not: 'xAI' } }, 'another npm package with the name: that package\'s')
      same(await look((h) => ownGrok(h, src)), { xai: null, other: '.grok/bin/grok', by: { name: 'Superagent', not: 'xAI' }, inTheWay: '.grok/bin/grok' }, 'the one that keeps itself where xAI\'s would go: not xAI\'s, and in its way')
      same(await look((h, bin) => script(path.join(bin, 'grok'), '#!/bin/sh\nexec something else\n')), { xai: null, other: 'bin/grok', by: { unknown: true, not: 'xAI' } }, 'a script nobody can place: never said to be xAI\'s')
      same(await look((h, bin) => script(path.join(bin, 'grok'), '#!/bin/sh\nexec node "$basedir/global/5/node_modules/@vibe-kit/grok-cli/dist/index.js" "$@"\n')), { by: { name: 'Vibe Kit', not: 'xAI' } }, 'a small script that starts a package\'s: that package\'s')
      same(await look((h, bin) => script(path.join(bin, 'agent'), '#!/bin/sh\necho cursor\n')), { xai: null, other: null, beside: true }, 'no grok, and an agent command of someone else\'s: xAI\'s goes in its own folder only')
      ok(!fs.existsSync(ran), 'and none of them was run to find out')
    } finally { if (from == null) delete process.env.GROK_HOME; else process.env.GROK_HOME = from }

    // The one here isn't xAI's, with things saved from when Bridge AI called it Grok.
    const k = await kitOf('agent-setup-grok', { config: { defaultAgent: 'grok' }, env: ({ bin, home }) => { npmGrok(home, bin, "console.log('0.0.34 (stand-in)')\n"); return {} } })
    k.program('open', standIn('open'))
    k.program('npm', "console.log(process.argv[2] === 'prefix' ? process.env.HOME + '/npm-global' : '10.0.0')\n")
    k.program('node', "console.log('v22.0.0')\n")
    // xAI's, whose sign-in is its own command, and which says what it was started with.
    const runs = path.join(k.home, 'grok-runs')
    fs.writeFileSync(path.join(k.bin, 'grok.standin.cjs'), `const fs = require('node:fs')
const a = process.argv.slice(2)
fs.appendFileSync(${JSON.stringify(runs)}, JSON.stringify(a) + '\\n')
if (a[0] === 'login') { console.log('Signed in.'); fs.writeFileSync(${JSON.stringify(path.join(k.home, '.grok', 'auth.json'))}, JSON.stringify({ 'https://auth.x.ai': { key: 'stand-in' } })) }
else console.log('1.0.116 (stand-in)')
`)
    await k.api('/setup', { name: 'Tester', use: 'both' })
    await k.api('/setup/agents?fresh=1')
    const yours = path.join(k.bin, 'grok')
    const was = [fs.readlinkSync(yours), fs.readFileSync(yours, 'utf8')]
    ok((await k.api('/config')).defaultAgent === 'grok-cli', 'the default agent saved as Grok before is still the one you have', (await k.api('/config')).defaultAgent)
    const row = (p, kind) => p.locator(`.modal.settings .as-row[data-agent="${kind}"]`)
    for (const [width, mode, theme] of [[390, 'light', 'sky'], [320, 'dark', 'midnight']]) {
      const { ctx: c2, p: q, errors: errs } = await page(b, k.url, { mode, theme, phone: true })
      await q.setViewportSize({ width, height: 780 })
      await openSection(q, 'agents', '.modal.settings .as-row')
      await until(async () => (await row(q, 'grok-cli').getAttribute('data-state')) !== 'looking', 10000)
      await row(q, 'grok').scrollIntoViewIfNeeded()
      const faults = await phoneFaults(q, '.modal.settings')
      ok(!faults.length && await row(q, 'grok').isVisible(), `both rows on a phone ${width} wide: they fit`, faults)
      await shot(q, `${tag}agent-setup-grok-phone-${width}`)
      ok(!withoutCutOff(errs).length, 'and no page errors', errs)
      await c2.close()
    }
    const { ctx: c2, p: q, errors: errs } = await page(b, k.url, { mode: 'light', theme: 'sky' })
    await openSection(q, 'agents', '.modal.settings .as-row')
    const [old, xai] = [row(q, 'grok-cli'), row(q, 'grok')]
    await until(async () => (await old.getAttribute('data-state')) !== 'looking', 10000)
    const [oldSays, xaiSays] = [await old.innerText(), await xai.innerText()]
    ok(/Grok CLI/.test(oldSays) && /Made by Vibe Kit, not xAI/.test(oldSays) && !/Set up/.test(oldSays), 'the one you have: there, and said not to be xAI\'s', oldSays)
    ok(await xai.isVisible() && /Grok Build/.test(xaiSays) && /Made by xAI/.test(xaiSays) && /It goes beside the grok you have, which stays as it is\./.test(xaiSays) && /Set up/.test(xaiSays), 'xAI\'s: beside it, one button, and it says yours stays', xaiSays)
    await shot(q, `${tag}agent-setup-grok`)
    await press(xai, 'Set up')
    ok(await stateIs(xai, 'signin'), 'Set up: installed, and on to its sign-in', await xai.innerText())
    ok(linesOf(path.join(k.bin, 'installs.log')).at(-1) === 'curl -fsSL https://x.ai/cli/install.sh | env SHELL= PATH=/usr/bin:/bin:/usr/sbin:/sbin bash', 'with xAI\'s own installer, kept out of the folders on your PATH', linesOf(path.join(k.bin, 'installs.log')))
    ok(JSON.stringify([fs.readlinkSync(yours), fs.readFileSync(yours, 'utf8')]) === JSON.stringify(was), 'the one you have is as it was', fs.readlinkSync(yours))
    const here = (await k.api('/agents/catalog')).filter((a) => /^grok/.test(a.kind))
    ok(here.length === 2 && here.every((a) => a.installed) && here.find((a) => a.kind === 'grok').path !== here.find((a) => a.kind === 'grok-cli').path, 'both are here, each its own', here.map((a) => [a.kind, a.path]))
    await steps(xai)
    await until(async () => (await xai.getAttribute('data-state')) === 'ready' || await xai.locator('button', { hasText: 'Open sign-in page' }).count(), 8000)
    if ((await xai.getAttribute('data-state')) !== 'ready') await xai.locator('button', { hasText: 'Open sign-in page' }).first().click({ timeout: 5000 }).catch(() => {})
    ok(await stateIs(xai, 'ready', 25000) && linesOf(runs).some((l) => l === '["login"]'), 'signed in with its own grok login: Ready', [await xai.innerText(), linesOf(runs)])
    await shot(q, `${tag}agent-setup-grok-both`)
    // Starting one, from New: each by its name, and whose the other is.
    await q.reload()
    await q.locator('[data-tour="new-agent"]:visible').first().click({ timeout: 20000 })
    const chip = q.locator('.home-chips .home-chip-model')
    await chip.waitFor({ timeout: 10000 })
    const seen = {}
    for (const [side, look] of [['Grok CLI', 'Grok CLI'], ['Grok Build', 'Grok Build']]) {
      await openPicker(q, chip)
      await pickerSide(q, new RegExp(`^${side}`))
      const rows = await until(async () => { const r = await pickerRows(q); return r.length && r }, 15000, 200) || []
      seen[look] = { text: await q.locator('.mpk').innerText(), rows }
      await shot(q, `${tag}agent-setup-grok-picker-${side.toLowerCase().replace(' ', '-')}`)
      await q.keyboard.press('Escape')
      await until(async () => !(await q.locator('.mpk').count()), 4000, 50)
    }
    ok(seen['Grok CLI'].rows.length && seen['Grok Build'].rows.length && /not xAI/.test(seen['Grok CLI'].text) && !/not xAI/.test(seen['Grok Build'].text), 'New\'s picker has both, and says whose the other is', Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v.text])))
    ok(!withoutCutOff(errs).length, 'and no page errors', errs)
    await c2.close()

    // One that keeps itself where xAI's would go: nothing is run over it.
    const w = await kitOf('agent-setup-grok-way', { env: ({ home }) => { ownGrok(home, "console.log('1.1.7 (stand-in)')\n"); return {} } })
    await w.api('/setup', { name: 'Tester', use: 'both' })
    await w.api('/setup/agents?fresh=1')
    const { ctx: c3, p: v } = await page(b, w.url, { mode: 'dark', theme: 'midnight' })
    await openSection(v, 'agents', '.modal.settings .as-row')
    await until(async () => (await row(v, 'grok-cli').getAttribute('data-state')) !== 'looking', 10000)
    const says = await row(v, 'grok').innerText()
    ok(/Its installer would replace ~\/\.grok\/bin\/grok, which isn't xAI's, so Bridge AI doesn't run it\./.test(says) && !(await row(v, 'grok').locator('button', { hasText: 'Set up' }).count()) && /Made by Superagent, not xAI/.test(await row(v, 'grok-cli').innerText()), 'another\'s where xAI\'s would go: no Set up, why, and what to do', says)
    const forced = await w.api('/setup/agents', { kinds: ['grok'] }).catch((e) => ({ error: e.message }))
    await sleep(1500)
    ok(!linesOf(path.join(w.bin, 'installs.log')).length, 'and asked for anyway, nothing is run', { forced, ran: linesOf(path.join(w.bin, 'installs.log')) })
    await shot(v, `${tag}agent-setup-grok-in-the-way`)
    await c3.close()
  }

  // ---------- Sign in from anywhere else: the same steps, in a sheet ----------
  {
    const k = await kitOf('agent-setup-sheet')
    k.program('open', standIn('open'))
    k.program('claude', standIn('claude'))
    k.program('npm', "console.log(process.argv[2] === 'prefix' ? process.env.HOME + '/npm-global' : '10.0.0')\n")
    k.program('node', "console.log('v22.0.0')\n")
    fs.writeFileSync(path.join(k.bin, 'codex.standin.cjs'), standIn('codex'))
    fs.mkdirSync(path.join(k.home, '.claude'), { recursive: true })
    fs.writeFileSync(path.join(k.home, 'claude-login.json'), '{}')
    fs.writeFileSync(path.join(k.home, '.claude', 'stand-in-signed-out'), '')
    await k.api('/setup', { name: 'Tester', use: 'both' })
    await k.api('/setup/agents?fresh=1')
    const signIns = async () => ((await k.api('/fleet')).tabs || []).filter((x) => /^Sign in: /.test(x.label)).length
    // (Today's brief and Usage as they say it when the plan usage reads an agent as signed out.)
    const before = async (c) => {
      await noServiceWorker(c)
      await c.route(/\/api\/brief\?/, async (r) => { const j = await (await r.fetch()).json(); return r.fulfill({ json: { ...j, lines: [{ key: 'quota', text: 'Claude Code is signed out.', signIn: [{ kind: 'claude', label: 'Claude Code' }] }] } }) })
      await c.route(/\/api\/quota(\?|$)/, async (r) => { const j = await (await r.fetch()).json(); const at = new Date().toISOString(); return r.fulfill({ json: { ...j, off: false, generatedAt: at, fetchedAt: at, accounts: [], providers: [{ provider: 'codex', usable: false, status: 'auth_required', plan: null, percentRemaining: null, windows: [], account: null }] } }) })
    }
    const { ctx: cs, p: q, errors: errs } = await page(b, k.url, { mode: 'light', theme: 'sky', before })
    const sheet = q.locator('.modal.add-acct')
    const gone = () => until(async () => !(await sheet.count()), 8000)
    await q.locator('[data-tour="new-agent"]:visible').first().click({ timeout: 20000 })
    const line = q.locator('section.pane.home .home-signin')
    await line.locator('button', { hasText: 'Sign in' }).click({ timeout: 15000 })
    ok(!!(await until(async () => /Your browser opened\. Sign in there/.test(await sheet.innerText()), 15000)) && /Sign in to Claude Code/.test(await sheet.innerText()) && /Paste the code, if the page shows one/.test(await sheet.innerText()) && !(await sheet.locator('.as-term').count()), 'Sign in, in New: the steps in a sheet, started at once, with no terminal', await sheet.innerText().catch(() => ''))
    await shot(q, `${tag}agent-setup-sheet`)
    await q.keyboard.press('Escape')
    ok(!!(await gone()) && !!(await until(async () => !(await signIns()), 8000)) && await line.count() === 1, 'closed: its login stops, and New still says to sign in', await signIns())
    // The same from Today's brief, finished this time.
    await q.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-card', { detail: { id: 'today' } })))
    const chip = q.locator('.brief .brief-items button', { hasText: 'Sign in to Claude Code' })
    await chip.click({ timeout: 15000 })
    await sheet.locator('input[aria-label="Sign-in code"]').fill('good-code', { timeout: 15000 })
    await sheet.locator('button', { hasText: /^Sign in$/ }).click()
    ok(!!(await until(async () => /Claude Code is ready/.test(await sheet.innerText()), 20000)), "Today's brief: the same sheet; its code pasted, it says Claude Code is ready", await sheet.innerText().catch(() => ''))
    ok(!!(await gone()) && !!(await until(async () => !(await line.count()), 10000)), 'and closes by itself, with what asked for it done')
    // Usage, for one that isn't on this computer: set up in the sheet, then signed in.
    const use = q.locator('.usage-card .prov-signin button').first()
    // (Pressed while the sheet's own look at the agents is still on its way, as on a slow computer: what
    // comes back is from before the press.)
    let looks = 0
    await q.route(/\/api\/setup\/agents(\?|$)/, async (r) => {
      if (r.request().method() !== 'GET' || looks++) return r.fallback()
      const was = await r.fetch()
      await new Promise((d) => setTimeout(d, 5000))
      await r.fulfill({ response: was }).catch(() => {})
    })
    await q.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-card', { detail: { id: 'gauge' } })))
    await use.click({ timeout: 15000 })
    const row = sheet.locator('.as-row[data-agent="codex"]')
    await row.waitFor({ timeout: 15000 }).catch(() => {})
    ok(/Set up Codex/.test(await sheet.innerText().catch(() => '')) && await row.locator('button', { hasText: 'Set up' }).count() === 1, "Usage, for an agent that isn't here: its Set up, in the sheet", await sheet.innerText().catch(() => ''))
    await press(row, 'Set up')
    ok(await stateIs(row, 'signin', 40000) && /Sign in with ChatGPT/.test(await row.innerText()), 'installed there, and on to its sign-in, though pressed before the sheet had looked', await row.innerText().catch(() => ''))
    await sheet.locator('button', { hasText: /^Close$/ }).click()
    await gone()
    ok(withoutCutOff(errs).length === 0, 'the sheet: no page errors', errs)
    await cs.close()
    fs.writeFileSync(path.join(k.home, '.claude', 'stand-in-signed-out'), '')
    await k.api('/setup/agents?fresh=1')
    const ph = await page(b, k.url, { mode: 'dark', theme: 'midnight', phone: true, before })
    await listening(ph.p, 'bridge-sign-in').catch(() => {})
    await ph.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-sign-in', { detail: { kind: 'claude' } })))
    await until(async () => /Your browser opened/.test(await ph.p.locator('.modal.add-acct').innerText()), 15000)
    const faults = await phoneFaults(ph.p, '.modal.add-acct')
    ok(!faults.length, 'on a phone it fits, every button a whole target', faults)
    await shot(ph.p, `${tag}agent-setup-sheet-phone`)
    await ph.p.locator('.modal.add-acct button', { hasText: 'Cancel' }).click()
    ok(!!(await until(async () => !(await signIns()), 8000)) && withoutCutOff(ph.errors).length === 0, 'Cancel there stops it too; no page errors', ph.errors)
    await ph.ctx.close()
  }

  // ---------- What you use Bridge AI for ----------
  {
    const { ctx: c3, p: q, errors: errs } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
    await kit.api('/settings', { routines: { on: true } }, 'PATCH') // yours
    await openSection(q, 'use', '.modal.settings [data-setting="use"]')
    ok((await kit.api('/config')).use === 'both', 'what you use Bridge AI for starts as Agents and meetings', (await kit.api('/config')).use)
    await q.locator('.modal.settings [data-setting="use"] button', { hasText: /^Agents$/ }).click()
    ok(!!(await until(async () => (await kit.api('/config')).use === 'agents', 8000)), 'changed in Settings › You', (await kit.api('/config')).use)
    const eff = (await kit.api('/settings')).effective
    ok(eff.meetings?.detect === false && eff.routines?.on === true, 'Agents: calls aren\'t noticed any more, and what you turned on yourself stays', { meetings: eff.meetings, routines: eff.routines })
    await shot(q, `${tag}agent-setup-use`)
    await asPerson(kit, { testHeader: true })('/setup/use', { use: 'both' }) // (noticing calls: only a person turns it on)
    const back = (await kit.api('/settings')).effective
    ok(back.meetings?.detect !== false && back.routines?.on === true, 'and back: calls are noticed again', { meetings: back.meetings, routines: back.routines })
    ok(withoutCutOff(errs).length === 0, 'Settings › You: no page errors', errs)
    await c3.close()
  }

  // ---------- The first run's model on this computer: Start, then Open Models at what fits here ----------
  {
    const site = await startHub()
    const k = await kitOf('agent-setup-model', { config: { home: undefined }, env: ({ bin }) => ({ BRIDGE_MACHINE: JSON.stringify({ memGB: 25.8, freeMB: 312_000, freeMemGB: 14 }), BRIDGE_MODELS_URL: site.url, HF_TOKEN: '', BRIDGE_LLAMA_SERVER: path.join(TEST, 'stand-ins', 'llama-server.mjs'), BRIDGE_LLAMA_LOG: path.join(path.dirname(bin), 'llama.log') }) })
    const { ctx: c4, p: q, errors: errs } = await page(b, k.url, { mode: 'light', theme: 'sky' })
    await q.locator('.wiz .as-fold > summary').click({ timeout: 20000 })
    const own = q.locator('.wiz-part', { hasText: 'A model on this computer' })
    ok(!!(await until(async () => /Free, private and works offline\. .+ suits this computer\./.test(await own.innerText()), 10000)), 'the first run: a model on this computer, with the one that suits it', await own.innerText())
    await own.locator('button', { hasText: 'Start and choose a model' }).click()
    ok(!!(await q.locator('.om [data-om-model]').first().waitFor({ timeout: 15000 }).then(() => true, () => false)) && !(await q.locator('.wiz').count()), 'Start and choose a model: setup done, and Open Models')
    ok(site.asked.length === 0, 'with nothing asked of Hugging Face and nothing downloaded', site.asked)
    await shot(q, `${tag}agent-setup-models`)
    ok(withoutCutOff(errs).length === 0, 'a model on this computer: no page errors', errs)
    await c4.close(); site.stop()
  }

  // ---------- From a paired phone; and keeping the computer awake, asked as it's paired ----------
  {
    ok(!!(await until(async () => (await kit.api('/relay')).online, 20000)), 'the computer reaches its relay')
    const { ctx: c4, p: q, errors: errs } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
    await openSection(q, 'relay', '.modal.settings [data-setting="relay"]')
    ok(!(await q.locator('.ph-ask').count()), 'no phone yet: keeping awake isn\'t asked')
    await q.locator('.modal.settings [data-setting="relay"] button', { hasText: 'Pair a device' }).click({ timeout: 10000 })
    // (A code goes only to who asked for it, so it's read off the page, as a phone would.)
    const code = (await q.locator('.ph-code .mono').innerText({ timeout: 10000 })).trim()
    ok(!!code && !(await kit.api('/relay')).pairing, 'the page shows its code, and a program that didn\'t ask for it isn\'t given it')
    const pctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2 })
    await pctx.addInitScript(() => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); localStorage.setItem('cc-appearance', JSON.stringify({ mode: 'light', theme: 'sky', text: 'm' })) } catch { /* no storage */ } })
    const phone = await pctx.newPage()
    const phoneErrs = []
    phone.on('pageerror', (e) => { if (!browserNotice(e.message)) phoneErrs.push(e.message) })
    await phone.goto(`${relay.url}/#pair=${code}`, { waitUntil: 'commit' })
    await phone.locator('#pair-go').click({ timeout: 15000 })
    const app = () => phone.frames().find((f) => f !== phone.mainFrame() && f.url().startsWith(relay.url))
    const opened = await until(() => app()?.evaluate(() => fetch('/api/version').then((x) => x.ok)), 30000, 200)
    ok(!!opened, 'a phone paired through the relay, Bridge AI open in it', opened ? undefined : await phoneSaw(phone))
    const ask = q.locator('.ph-ask')
    if (IS_MAC) {
      await until(() => ask.count(), 15000)
      ok(/Keep this computer awake for your phone\?/.test(await ask.innerText().catch(() => '')) && await ask.locator('button').count() === 2, 'paired: the computer asks once whether to stay awake for it', await q.innerText('.modal.settings [data-setting="relay"]').catch(() => ''))
      await shot(q, `${tag}agent-setup-awake`)
      await ask.locator('button', { hasText: 'Let it sleep' }).click()
      ok(!!(await until(async () => !(await ask.count()), 8000)) && (await kit.api('/relay')).awakeAsked === true && (await kit.api('/relay')).awake === false, 'answered: kept, and it goes', await kit.api('/relay').then((r) => ({ asked: r.awakeAsked, awake: r.awake })))
      await q.reload()
      await openSection(q, 'relay', '.modal.settings [data-setting="relay"]')
      await q.waitForTimeout(800)
      ok(!(await ask.count()), 'and isn\'t asked again')
    } else skip('keeping awake, asked once a phone is paired', 'only where Bridge AI can keep the computer awake')
    ok(withoutCutOff(errs).length === 0, 'pairing: no page errors', errs)
    await c4.close()
    if (opened) {
      const f = app()
      // Claude Code from nothing: taken away here, so the phone sets it up.
      for (const n of ['claude', 'claude.cjs', 'claude.cmd']) fs.rmSync(path.join(kit.bin, n), { force: true, maxRetries: 10, retryDelay: 200 })
      await kit.api('/setup/agents?fresh=1')
      await openSection(f, 'agents', '.modal.settings .as-row')
      // (The first time on a phone it says which AI companies the computer's agents send to: ai-consent.)
      await f.locator('.aic-card button', { hasText: /^Allow$/ }).click({ timeout: 5000 }).catch(() => {})
      const row = rowIn(f, 'claude')
      ok(await stateIs(row, 'none', 15000), 'on the phone, the computer\'s agents, with Set up', await row.innerText().catch(() => ''))
      await press(row, 'Set up')
      ok(await stateIs(row, 'signin', 40000), 'Set up from the phone installs it on the computer', await row.innerText())
      const before = linesOf(path.join(kit.bin, 'opened.log')).length
      await press(row, 'Sign in')
      const link = row.locator('a', { hasText: 'Open sign-in page' })
      await link.waitFor({ timeout: 20000 }).catch(() => {})
      const href = await link.getAttribute('href').catch(() => null)
      ok(/^https:\/\/claude\.com\/cai\/oauth\/authorize\?/.test(href || ''), 'its sign-in page opens on the phone, the one that shows a code', { href, row: await row.innerText(), opened: linesOf(path.join(kit.bin, 'opened.log')).length - before })
      ok(!(await phoneFaults(f, '.modal.settings')).length, 'the steps fit the phone', await phoneFaults(f, '.modal.settings'))
      await shot(phone, `${tag}agent-setup-phone-signin`)
      await row.locator('input[aria-label="Sign-in code"]').fill('good-from-the-phone')
      await press(row, /^Sign in$/)
      ok(await stateIs(row, 'ready', 30000) && linesOf(path.join(kit.home, 'claude-codes.log')).includes('good-from-the-phone'), 'the code pasted on the phone signs it in: Ready', await row.innerText())
    }
    ok(withoutCutOff(phoneErrs).length === 0, 'on the phone: no page errors', phoneErrs)
    await pctx.close()
  }

  // ---------- Your notes in Obsidian, once, with the first meeting's notes ----------
  {
    let V = []
    const k = await kitOf('agent-setup-obsidian', { env: ({ data, home }) => { V = vaults(home, ['Notes', 'Work vault']); meeting(data, FIRST, 'Kickoff', '2026-12-01'); return {} } })
    await k.api('/setup', { name: 'Tester' })
    const { ctx: c5, p: q, errors: errs } = await page(b, k.url, { mode: 'light', theme: 'sky' })
    const openMeeting = async (pg, id) => {
      await listening(pg, 'bridge-open-meeting').catch(() => {})
      await until(async () => { if (await pg.locator('.mt-view').count()) return true; await pg.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id: x } })), id); return pg.locator('.mt-view').waitFor({ timeout: 2500 }).then(() => true, () => false) }, 20000, 200)
    }
    const line = q.locator('[data-obsidian]')
    await openMeeting(q, FIRST)
    ok(!!(await until(() => line.count(), 10000)) && /Keep your meeting notes in Obsidian too\?/.test(await line.innerText()) && /Use Obsidian/.test(await line.innerText()) && /No thanks/.test(await line.innerText()), 'the first meeting\'s notes: Obsidian offered, in one line', await line.innerText().catch(() => ''))
    const opts = await line.locator('option').allInnerTexts()
    ok(opts.join('|') === 'Notes|Work vault' && (await k.api('/settings')).effective.obsidianSync?.on !== true, 'your vaults to pick from, the open one first; nothing on until you say', opts)
    await shot(q, `${tag}agent-setup-obsidian`)
    // Left unanswered: still with this meeting, and with no other.
    meeting(k.data, SECOND, 'Second', '2026-12-02')
    ok((await k.api(`/sync/offer?meeting=${SECOND}`)).offer === false && (await k.api(`/sync/offer?meeting=${FIRST}`)).offer === true, 'it stays with that meeting: not offered with the next')
    await line.locator('select').selectOption(V[1])
    await line.locator('button', { hasText: 'Use Obsidian' }).click()
    ok(!!(await until(async () => { const s = (await k.api('/settings')).effective.obsidianSync; return s?.on === true && s.vault === V[1] && /One step left/.test(await line.innerText().catch(() => '')) }, 8000)) && /add the Bridge AI Sync plugin to Obsidian/.test(await line.innerText()) && /github\.com\/boldbridgeai\/bridge-ai-sync#install$/.test((await line.locator('a', { hasText: 'Get the plugin' }).getAttribute('href').catch(() => '')) || ''), 'Use Obsidian: Bridge AI Sync on with the vault picked, and the plugin\'s page to add it from', await line.innerText().catch(() => ''))
    ok((await k.api('/sync')).ready === true, 'its key ready for the plugin')
    ok(withoutCutOff(errs).length === 0, 'Obsidian: no page errors', errs)
    await c5.close()
  }
  {
    // No thanks: gone for good. And never where it doesn't fit.
    const k = await kitOf('agent-setup-obsidian-no', { env: ({ data, home }) => { vaults(home, ['Notes']); meeting(data, FIRST, 'Kickoff', '2026-12-01'); return {} } })
    ok((await k.api(`/sync/offer?meeting=${FIRST}`)).vaults?.map((v) => v.name).join() === 'Notes', 'one vault: offered by its name', await k.api(`/sync/offer?meeting=${FIRST}`))
    await k.api('/sync/offer', { on: false })
    ok((await k.api(`/sync/offer?meeting=${FIRST}`)).offer === false && (await k.api('/settings')).effective.obsidianSync?.on !== true, 'No thanks: never offered again, nothing turned on')
    const none = await kitOf('agent-setup-obsidian-none', { env: ({ data }) => { meeting(data, FIRST, 'Kickoff', '2026-12-01'); return {} } })
    ok((await none.api(`/sync/offer?meeting=${FIRST}`)).offer === false, 'no vault on this computer: not offered')
    const many = await kitOf('agent-setup-obsidian-many', { env: ({ data, home }) => { vaults(home, ['Notes']); for (let i = 1; i < 6; i++) meeting(data, `2026120${i}-120000-cccccc`, `Meeting ${i}`, `2026-12-0${i}`); return {} } })
    ok((await many.api('/sync/offer?meeting=20261203-120000-cccccc')).offer === false, 'someone with meetings from before: not offered')
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  for (const k of kits) k.stop()
  relay.stop()
}
process.exit(done().fail ? 1 : 0)
