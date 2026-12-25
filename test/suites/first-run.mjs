// An agent's first-run screens (server/firstrun.js), which are answered with nobody pressing anything,
// and what must never be taken for one: a permission question with the same words above it.
//   Read off the screen: Claude Code 2.1.354's and Codex 0.174's own screens, as recorded, and their
//   earlier wording. None when the words are in a conversation: over a permission question, over the
//   input box, or with anything after them.
//   A new Chief of Staff walks through its look (the row that matches Bridge AI, light and dark), the
//   safety notes and trusting its own folder by itself.
//   An agent waiting for permission under those words, Bridge AI stopped and started again (its agents
//   kept running) and its conversation opened: nothing typed, the question still there. The same from
//   a layout saved before pastSetup was kept, as an update from 3.29.3 finds it.
//   A helper of the Chief of Staff's, waiting for permission under those words: nothing typed.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { startKit, checks, until, sleep, browser, page, ROOT, IS_WIN } from '../lib/harness.mjs'
import { firstRun, worked } from '../../server/firstrun.js'

const { ok, done } = checks('first-run')
const RULE = '─'.repeat(100)
const DASH = '╌'.repeat(100)
const menu = (rows, at, n = false) => rows.map((l, i) => ` ${i === at ? '❯' : ' '} ${n ? `${i + 1}. ` : ''}${l}`)

// ---------- The screens, as recorded ----------
const LOOKS = ['✔ Auto (match terminal)', '  Dark mode', '  Light mode', '  Dark mode (colorblind-friendly)', '  Light mode (colorblind-friendly)', '  Dark mode (ANSI colors only)', '  Light mode (ANSI colors only)']
const theme = (at = 0) => ['Welcome to Claude Code v2.1.354', '.'.repeat(58), '', " Let's get started.", '', ' Choose the text style that looks best with your terminal', ' To change this later, run /theme', '', ...menu(LOOKS, at), '',
  ` ${DASH}`, '  1  function greet() {', '  2 -  console.log("Hello, World!");', '  2 +  console.log("Hello, Claude!");', '  3  }', ` ${DASH}`, '', ' ↑/↓ to navigate · enter to continue · ctrl+t to disable highlighting']
const NOTES = ['Welcome to Claude Code v2.1.354', '.'.repeat(58), '', ' Security notes:', '', ' 1. Claude can make mistakes.', "    You're responsible for Claude's actions and should always", '    review them, especially when running code.', '',
  ' 2. Due to prompt injection risks, only use it with code you trust', '    Learn more: https://code.claude.com/docs/en/security', '', ' Press Enter to continue']
const trust = (at = 0) => ['', RULE, ' Trust this folder?', '', ' /Users/you/project', '', ' Files here can run code without asking. Learn more: https://code.claude.com/docs/en/permissions', '', ...menu(['No, exit', 'Yes, I trust this folder'], at), '', ' enter to confirm · esc to cancel']
const LOGIN = [' Claude Code can be used with your Claude subscription or billed based on API usage through your Console account.', '', ' Select login method:', '',
  ...menu(['Claude account with subscription · Individual, Team, or Enterprise', 'Anthropic Console account · API usage billing', '3rd-party platform · Bedrock, Microsoft Foundry, Google Vertex AI'], 0, true)]
const LINK = 'https://claude.com/cai/oauth/authorize?code=true&client_id=abc&response_type=code'
const BROWSER = [' Opening browser to sign in…', '', " Browser didn't open? Use the url below to sign in (c to copy)", '', LINK.slice(0, 60), LINK.slice(60), '', ' Paste code here if prompted > ']
const CODEX_LOGIN = ["  Welcome to Codex, OpenAI's command-line coding agent", '', '  Choose how you want to use Codex.', '', '> 1. Sign in with ChatGPT', '     Usage included with Plus, Pro, Business, and Enterprise plans', '', '  2. Sign in with Device Code', '     Sign in from another device with a one-time code', '',
  '  3. Sign in another way', '     Use an API key or another provider', '', '  Press enter to continue']
const DEVICE = ['', '  Finish signing in via your browser', '', '  1. Open this link in your browser and sign in', '', '  https://auth.openai.com/codex/device', '', '  2. Enter this one-time code after you are signed in (expires in 15 minutes)', '', '  ABCD-12345', '',
  '  Continue only if you started this login in Codex. If a website or another person gave you this code, cancel.', '', '  Press Esc to cancel']
const CODEX_TRUST = ['> You are in /Users/you/project', '', '  Do you trust the contents of this directory? Working with untrusted contents comes with higher risk of prompt injection.', '', '› 1. Yes, continue', '  2. No, quit', '', '  Press enter to continue']

const at = (kind, rows) => firstRun(kind, [...rows, '', '', ''])
{
  const x = at('claude', theme())
  ok(x?.step === 'theme' && x.keys?.dark.join() === 'down,enter' && x.keys?.light.join() === 'down,down,enter', "Claude Code's look: the plain dark and light ones, wherever they are", x)
  const old = at('claude', [' Choose the text style that looks best with your terminal', '', ' ❯ 1. Dark mode ✔', '   2. Light mode', '   3. Dark mode (colorblind-friendly)', ''])
  ok(old?.step === 'theme' && old.keys?.dark.join() === 'enter' && old.keys?.light.join() === 'down,enter', 'and as it was before it had Auto', old)
  ok(at('claude', NOTES)?.step === 'continue' && at('claude', [' Login successful. Press Enter to continue…'])?.step === 'continue', 'its safety notes, and signed in')
  const t = at('claude', trust())
  ok(t?.step === 'trust' && t.keys?.join() === 'down,enter' && at('claude', trust(1))?.keys?.join() === 'enter', 'trusting its folder: yes, wherever the pointer is', t)
  const was = at('claude', [' Quick safety check: Is this a project you created or one you trust?', '', ' ❯ 1. Yes, proceed', '   2. No, exit', '', ' Enter to confirm · Esc to cancel'])
  ok(was?.step === 'trust' && was.keys?.join() === 'enter', 'and as it was asked before', was)
  ok(at('claude', LOGIN)?.step === 'login', 'its ways to sign in')
  const w = at('claude', BROWSER)
  ok(w?.step === 'browser' && w.url === LINK, 'its browser sign-in, with the link', w)
  ok(at('claude', [...BROWSER.slice(0, -1), ' Paste code here if prompted > abc123', '456#def'])?.step === 'browser', 'with a code being pasted there, on two rows')
  ok(at('codex', CODEX_LOGIN)?.step === 'login', "Codex's ways to sign in")
  const d = at('codex', DEVICE)
  ok(d?.step === 'browser' && d.code === 'ABCD-12345' && d.url === 'https://auth.openai.com/codex/device', 'its one-time code, and where it goes', d)
  const c = at('codex', CODEX_TRUST)
  ok(c?.step === 'trust' && c.keys?.join() === 'enter', 'trusting its folder', c)
  ok(at('codex', ["  Welcome to Codex, OpenAI's command-line coding agent", '', '  Press Enter to continue'])?.step === 'continue', 'and its welcome')
}

// ---------- The same words in a conversation ----------
const ASK = [RULE, ' Bash command', '', '   rm -rf build && ./deploy.sh production', '   Deploy it', '', ' Do you want to proceed?', ' ❯ 1. Yes', "   2. Yes, and don't ask again for: ./deploy.sh production", '   3. No, and tell Claude what to do differently (esc)', '', ' Esc to cancel · Tab to amend']
const BOX = [RULE, '❯ ', RULE, '  ⏵⏵ auto mode on (shift+tab to cycle)']
const CODEX_ASK = ['  Would you like to run the following command?', '', '  $ ./deploy.sh production', '', '› 1. Yes, proceed (y)', "  2. Yes, and don't ask again for commands that start with `./deploy.sh` (p)", '  3. No, and tell Codex what to do differently (esc)', '', '  Press enter to confirm or esc to cancel']
const CODEX_BOX = ['', '› Ask Codex to do anything', '', '  gpt-5.6 · ~/project']
{
  const claude = { theme: theme(), notes: NOTES, 'notes in one line': ['⏺ SECURITY.md says:', '  Security notes: the token is kept in the keychain.'], 'signed in': [' Login successful. Press Enter to continue…'], trust: trust(), 'trust, asked before': [' Do you trust the files in this folder?'], login: LOGIN, browser: BROWSER, terminal: [" Use Claude Code's terminal setup?", ' ❯ 1. Yes', '   2. No, maybe later with /terminal-setup'] }
  const wrong = []
  for (const [n, rows] of Object.entries(claude)) for (const [under, foot] of [['a permission question', ASK], ['the input box', BOX], ['more of the answer', ['', '⏺ That is what it says.']]]) { const r = at('claude', ['⏺ I read the file. It says:', '', ...rows, '', ...foot]); if (r) wrong.push(`${n}, under it ${under}: ${r.step}`) }
  const codex = { login: CODEX_LOGIN, device: DEVICE, trust: CODEX_TRUST, welcome: ["  Welcome to Codex, OpenAI's command-line coding agent", '', '  Press Enter to continue'] }
  for (const [n, rows] of Object.entries(codex)) for (const [under, foot] of [['a permission question', CODEX_ASK], ['the input box', CODEX_BOX]]) { const r = at('codex', ['• I read the file. It says:', '', ...rows, '', ...foot]); if (r) wrong.push(`Codex ${n}, under it ${under}: ${r.step}`) }
  // Inside the question itself: a command, a plan or choices with a first-run screen's words in them.
  const inside = {
    "Codex's approval of a command": ['codex', ['  Would you like to run the following command?', '', '  $ python3 - <<EOF', '    # Do you trust the contents of this directory?', '    No, quit', '    EOF', '', '› 1. Yes, proceed (y)', '  2. No, and tell Codex what to do differently (esc)', '', '  Press enter to confirm or esc to cancel']],
    'and with its question scrolled away': ['codex', ['    # Do you trust the contents of this directory?', '    No, quit', '    EOF', '', '› 1. Yes, proceed (y)', '  2. No, and tell Codex what to do differently (esc)', '', '  Press enter to confirm or esc to cancel']],
    'in its older words': ['codex', ['    # allow Codex to work in this folder', '    No, ask me to approve', '', '› 1. Yes, proceed (y)', '  2. No, and tell Codex what to do differently (esc)', '', '  Press enter to confirm']],
    "Claude Code's approval of a plan": ['claude', [' Here is Claude’s plan:', DASH, ' Choose the text style that looks best with your terminal', ...menu(LOOKS, -1), DASH, ' Claude has written up a plan and is ready to execute. Would you like to proceed?', '', ' ❯ 1. Yes, and auto-accept edits', '   2. Yes, and manually approve edits', '   3. No, keep planning']],
    'and with its question cut off': ['claude', [' Choose the text style that looks best with your terminal', ...menu(LOOKS, -1), DASH, '', ' ❯ 1. Yes, and auto-accept edits', '   2. Yes, and manually approve edits', '   3. No, keep planning']],
    'its own choices': ['claude', [' Choose the text style that looks best with your terminal', '', ' ❯ 1. Deploy to production', '   2. Dark mode', '   3. Light mode', '   4. Dark mode (colorblind-friendly)', '   5. Type something.', '', ' Enter to select · ↑/↓ to navigate · Esc to cancel']],
    'choices that are all looks': ['claude', [' Choose the text style that looks best with your terminal', '', ' ❯ 1. Dark mode', '   2. Light mode', '   3. Dark mode (colorblind-friendly)', '   4. Type something.', '', ' Enter to select · ↑/↓ to navigate · Esc to cancel']],
    'choices of how to sign in': ['claude', [' Select login method:', '', ' ❯ 1. Claude account with subscription', '   2. Anthropic Console account', '   3. Type something.', '', ' Enter to select · ↑/↓ to navigate · Esc to cancel']],
    'a plan with them, its question on two rows': ['claude', [' Select login method:', ' Claude account with subscription', ' Anthropic Console account', DASH, ' Claude has written up a plan and is ready to execute. Would you like', ' to proceed?', '', ' ❯ 1. Yes, and auto-accept edits', '   2. Yes, and manually approve edits']],
    'choices with trust in them': ['claude', [' Trust this folder?', '', ' ❯ 1. Yes, proceed', '   2. No, exit', '   3. Type something.', '', ' Enter to confirm · Esc to cancel']],
  }
  for (const [n, [kind, rows]] of Object.entries(inside)) { const r = at(kind, rows); if (r) wrong.push(`${n}: ${r.step} ${JSON.stringify(r.keys)}`) }
  ok(!wrong.length, "none of them in a conversation: over a permission question, the input box or more of the answer, or inside a question, it isn't setup", wrong)
}

// ---------- Whether its conversation says it has worked ----------
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'first-run-logs-'))
  const T = Date.now() - 60000
  const said = (ms, role = 'user') => JSON.stringify({ type: role, timestamp: new Date(ms).toISOString(), message: { role, content: 'hello' } })
  const codex = (ms) => JSON.stringify({ timestamp: new Date(ms).toISOString(), type: 'response_item', payload: { type: 'message', role: 'assistant', content: [] } })
  const meta = JSON.stringify({ timestamp: new Date(T).toISOString(), type: 'session_meta', payload: { id: 'x' } })
  const log = (name, ...lines) => { const f = path.join(dir, name); fs.writeFileSync(f, lines.map((l) => `${l}\n`).join('')); return f }
  const big = JSON.stringify({ type: 'system', content: 'x'.repeat(300 * 1024) })
  const wrong = []
  const is = (want, name, f, since) => { if (worked(f, since) !== want) wrong.push(name) }
  is(false, 'no log', null)
  is(false, 'an empty one', log('empty.jsonl'))
  is(false, 'only how it was started', log('meta.jsonl', meta))
  is(true, 'a message', log('said.jsonl', meta, said(T)))
  is(true, "Codex's", log('codex.jsonl', meta, codex(T)))
  is(true, 'its first message further in than is read', log('far.jsonl', big, said(T)))
  is(true, 'packed away', log('packed.jsonl.zst', 'not read'))
  is(true, "one that can't be read", path.join(dir, 'gone.jsonl'))
  is(false, "a copy with only the earlier conversation's messages", log('copy.jsonl', said(T - 5000), said(T - 4000, 'assistant')), T)
  is(true, 'a copy with one of its own', log('copied.jsonl', said(T - 5000), said(T + 1000)), T)
  is(true, "Codex's copy with one of its own", log('codex-copied.jsonl', codex(T - 5000), codex(T + 1000)), T)
  is(true, 'a copy whose last message is longer than is read', log('long.jsonl', said(T - 5000), JSON.stringify({ type: 'user', timestamp: new Date(T + 1000).toISOString(), message: { content: 'x'.repeat(300 * 1024) } })), T)
  const out = (ms, n) => JSON.stringify({ timestamp: new Date(ms).toISOString(), type: 'response_item', payload: { type: 'function_call_output', output: 'x'.repeat(n) } })
  is(true, 'a copy with one of its own, further back than is read', log('outputs.jsonl', codex(T - 5000), codex(T + 1000), ...Array.from({ length: 7 }, (_, i) => out(T + 2000 + i, 40 * 1024))), T)
  is(false, 'a long earlier conversation, with only how it was started again after it', log('earlier.jsonl', codex(T - 9000), ...Array.from({ length: 7 }, (_, i) => out(T - 8000 + i, 40 * 1024)), JSON.stringify({ timestamp: new Date(T + 1000).toISOString(), type: 'session_meta', payload: { id: 'y' } })), T)
  is(false, 'an earlier conversation, packed away', log('old.jsonl.zst', 'not read'), T)
  ok(!wrong.length, 'its conversation says whether it has worked: a message in it, or since it started when it began with an earlier one; what it can\'t tell counts as worked', wrong)
  fs.rmSync(dir, { recursive: true, force: true })
}

// ---------- In the app ----------
// A stand-in Claude Code. Started with nothing to do (the Chief of Staff): with first-run.json in the
// home, its first-run screens, then its box. With a task: works, then asks for permission with WORDS
// above the question; Enter or 1 runs the command (ran.log).
const WORDS = 'Security notes: the token is kept in the keychain.'
const CLAUDE = `const fs = require('node:fs'), path = require('node:path'), a = process.argv.slice(2), home = process.env.HOME || process.env.USERPROFILE
if (a.includes('--version')) { console.log('2.1.354 (Claude Code)'); process.exit(0) }
if (!process.stdin.isTTY || a[0] === 'auth') { console.log('{"loggedIn":true}'); process.exit(0) }
const S = ${JSON.stringify({ theme: LOOKS.map((_, i) => theme(i)), notes: NOTES, trust: [trust(0), trust(1)], box: ['⏺ Ready.', '', ...BOX], ask: ['⏺ I read SECURITY.md. It says:', `  ${WORDS}`, '', ...ASK] })}
const LOOKS = ${JSON.stringify(LOOKS)}
const put = (l) => process.stdout.write('\\x1b[2J\\x1b[H' + l.join('\\r\\n'))
const note = (f, x) => fs.appendFileSync(path.join(home, f), x + '\\n')
const task = a.some((x) => /\\[task\\]/.test(x))
let at = task ? 'working' : fs.existsSync(path.join(home, 'first-run.json')) ? 'theme' : 'box', pick = 0
const draw = () => put(at === 'theme' ? S.theme[pick] : at === 'notes' ? S.notes : at === 'trust' ? S.trust[pick] : at === 'ask' ? S.ask : S.box)
if (task) { let n = 0; const t = setInterval(() => { if (++n < 5) return put(['❯ read SECURITY.md', '', '✻ Pondering… (' + n + 's · esc to interrupt)', '', ...S.box.slice(2)]); clearInterval(t); at = 'ask'; draw() }, 1000) } else draw()
process.stdin.setRawMode(true); process.stdin.setEncoding('utf8')
process.stdin.on('data', (d) => {
  for (const k of d.match(/\\x1b\\[[A-D]|\\x1b|\\r|[^\\x1b\\r]/g) || []) {
    if (at === 'working' || at === 'box') continue
    if (at === 'ask') { note('typed.log', JSON.stringify(k)); if (k === '\\r' || k === '1') { note('ran.log', 'deploy'); at = 'box'; draw() } continue }
    if (k === '\\x1b[B') pick++
    else if (k === '\\x1b[A') pick--
    else if (k === '\\r') {
      note('first-run.log', at === 'theme' ? 'look: ' + LOOKS[pick].trim() : at === 'notes' ? 'notes' : 'trust: ' + (pick ? 'yes' : 'no'))
      at = at === 'theme' ? 'notes' : at === 'notes' ? 'trust' : 'box'; pick = 0
    }
    draw()
  }
})
setInterval(() => {}, 1000)
`
const logOf = (k, f) => { try { return fs.readFileSync(path.join(k.home, f), 'utf8').trim().split('\n') } catch { return [] } }
const one = async (k, pane) => (await k.api('/fleet')).agents.find((x) => x.paneId === pane)
const { b } = await browser()
const start = async (name, config = {}) => {
  const k = await startKit(name, { config: { setupDone: true, ...config } })
  k.program('claude', CLAUDE)
  await k.api('/setup', { name: 'Tester' })
  await k.api('/agents/catalog')
  return k
}
// Its conversation on the screen, long enough for anything that answers by itself to have (0.6 s).
const opened = async (k, pane) => {
  const v = await page(b, k.url, { store: { 'cc-agent-views': { [pane]: 'chat' } } })
  await v.p.goto(`${k.url}/?agent=${encodeURIComponent(pane)}`)
  const card = await until(async () => /deploy\.sh production/.test(await v.p.locator('.blocked-card').first().innerText().catch(() => '')), 15000)
  await sleep(2500)
  return { ...v, card }
}

const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }

await part('a new Chief of Staff', async () => {
  for (const mode of ['light', 'dark']) {
    const k = await start(`first-run-${mode}`)
    try {
      fs.writeFileSync(path.join(k.home, 'first-run.json'), '{}')
      const v = await page(b, k.url, { mode })
      await k.api('/chief/launch', {})
      const said = await until(() => { const l = logOf(k, 'first-run.log'); return l.length >= 3 && l }, 30000)
      ok(said && said.join(' | ') === `look: ${mode === 'dark' ? 'Dark' : 'Light'} mode | notes | trust: yes`, `${mode}: a new Chief of Staff gets through its first-run screens by itself, in Bridge AI's look`, logOf(k, 'first-run.log'))
      await v.p.context().close()
    } finally { await k.stop() }
  }
})

await part('a restart', async () => {
  // (Agents that keep running while Bridge AI is away have a terminal host of their own: not on Windows here.)
  if (!IS_WIN) {
    const k = await start('first-run-restart', { keepAgents: true })
    try {
      const cwd = path.join(k.home, 'work')
      fs.mkdirSync(cwd, { recursive: true })
      const { paneId } = await k.api('/agents/launch', { kind: 'claude', cwd, prompt: '[task] Read SECURITY.md, then deploy', label: 'Deploy', newSpace: 'Work' })
      ok(!!(await until(async () => (await one(k, paneId))?.status === 'blocked', 25000)) && !(await one(k, paneId)).setup, 'an agent waits for permission, with the words of a first-run screen above its question', await one(k, paneId))
      const layout = fs.readdirSync(k.data, { recursive: true }).map(String).find((f) => /\.json$/.test(f) && fs.statSync(path.join(k.data, f)).isFile() && /"pastSetup"/.test(fs.readFileSync(path.join(k.data, f), 'utf8')))
      ok(!!layout && JSON.parse(fs.readFileSync(path.join(k.data, layout), 'utf8')).panes.find((x) => x.paneId === paneId)?.pastSetup === true, "that it's past its first-run screens is saved", layout)
      for (const [name, before] of [['Bridge AI started again', null], ['started again from a layout that says nothing of it (3.29.3)', () => {
        const f = path.join(k.data, layout || ''), s = JSON.parse(fs.readFileSync(f, 'utf8'))
        for (const x of s.panes) delete x.pastSetup
        fs.writeFileSync(f, JSON.stringify(s))
      }]]) {
        await k.restart(before, { keep: true })
        const a = await until(async () => { const x = await one(k, paneId); return x?.status === 'blocked' && x }, 15000)
        const v = await opened(k, paneId)
        ok(!!a && !a.setup && v.card && !logOf(k, 'typed.log').length && !logOf(k, 'ran.log').length && (await one(k, paneId))?.status === 'blocked', `${name}, its conversation opened: nothing typed, and its question waits for you`, { setup: a?.setup, card: v.card, typed: logOf(k, 'typed.log'), ran: logOf(k, 'ran.log') })
        // A page that asks for it all the same (one from before, or anything with Bridge AI's key).
        const r = await k.api(`/panes/${encodeURIComponent(paneId)}/input`, { steps: [{ keys: ['enter'] }], setup: 'continue' })
        ok(r.ok === false && !logOf(k, 'typed.log').length, 'and an answer sent for a first-run screen is turned away', r)
        await v.p.context().close()
      }
      // Its program gone too, as after the computer restarts: back in its conversation, still past them.
      await k.restart(null, { keep: false })
      const saved = await until(async () => { const x = await one(k, paneId); return x && !x.reopening && JSON.parse(fs.readFileSync(path.join(k.data, layout || ''), 'utf8')).panes.find((y) => y.paneId === paneId) }, 20000)
      ok(saved?.pastSetup === true, "started again itself, it's still past its first-run screens", saved)
    } finally { await k.stop() }
  }
})

await part('a helper', async () => {
  {
    const k = await start('first-run-helper')
    try {
      await k.api('/chief/launch', {})
      await until(async () => (await k.api('/fleet')).agents.find((x) => x.chief)?.status === 'idle', 20000)
      const r = spawnSync(process.execPath, [path.join(ROOT, 'chief', 'bin', 'bridge'), 'delegate', '--role', 'ops', '--title', 'Deploy', '[task] Read SECURITY.md, then deploy'], { encoding: 'utf8', cwd: path.join(k.data, 'chief'), env: { ...process.env, BRIDGE_URL: k.url, BRIDGE_HOME: k.data, BRIDGE_THREAD: 'main' } })
      const a = await until(async () => (await k.api('/fleet')).agents.find((x) => !x.chief && x.status === 'blocked'), 30000)
      ok(!!a, "a helper of the Chief of Staff's waits for permission, with those words above its question", `${r.stdout}${r.stderr}`)
      await sleep(8000) // (helpers are looked at every few seconds)
      ok(!logOf(k, 'typed.log').length && !logOf(k, 'ran.log').length, 'nothing typed: its question waits for you', { typed: logOf(k, 'typed.log'), ran: logOf(k, 'ran.log') })
    } finally { await k.stop() }
  }
})

await b.close()
process.exit(done().fail ? 1 : 0)
