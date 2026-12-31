// Stand-in Codex for signing in, in the words Codex prints (codex-rs/cli/src/login.rs and
// codex-rs/login, November 2026). Signed in: $CODEX_HOME/auth.json (else ~/.codex/auth.json) holds
// tokens, which is what Bridge AI looks at too.
//   codex --version
//   codex login status          says whether it's signed in (exits 1 when it isn't)
//   codex login                 the browser's way: listens on localhost (1455 for the real one; here
//                               a free port, in ~/codex-login-port.txt), opens the browser there (with
//                               the stand-in open.cjs beside it, a test's, never the computer's own),
//                               prints the link and waits. The browser coming back signs it in.
//   codex login --device-auth   a one-time code instead: the page and the code (ABCD-12345), then it
//                               waits until ~/codex-device-ok is there (the test signing in on that
//                               page), and is signed in
//   codex logout
//   codex, with ~/codex-first-run.json there: its own sign-in, waiting for the browser; Esc goes back
//                               to how to sign in, where the second, Sign in with Device Code, shows
//                               the page and the code as the TUI does (keys in ~/codex-typed.log);
//                               signed in there, its welcome, and Enter to its prompt
//   codex [--model <m>] [<prompt>], in a terminal: a conversation, then its prompt, waiting (keys in
//                               ~/codex-typed.log); its arguments noted in ~/codex-started.log. Its log,
//                               as Codex 0.174 writes it (codex-rs/rollout/src/recorder.rs): made only
//                               once the first message goes in, in $CODEX_HOME/sessions/YYYY/MM/DD (the
//                               computer's own date), rollout-<local time>-<id>.jsonl, its first line
//                               its session_meta with its base instructions in it (over 8 KB), then
//                               each turn's entries (its context as your words, your message, its
//                               reply, as response_items and as completed items, numbered: ordinal).
//                               ~/codex-old-format: as 0.160 wrote it instead, made as it starts, with
//                               a short first line and response_items only. ~/codex-no-log: no log at
//                               all. ~/codex-odd-log: its turns as entries Bridge AI doesn't know.
//                               ~/codex-log-stops: nothing more in its log from then on, as a Codex
//                               writing its turns somewhere Bridge AI doesn't read. /new: a new
//                               conversation in the same terminal, its own log made with its first
//                               message
//                               Its version: 0.174.0, or what ~/codex-version says. Messages:
//                               "code …" does its work as its current models do (tool_mode
//                               code_mode_only in codex-rs/models-manager/models.json): each step one
//                               call named exec whose input is JavaScript (its plan, an edit whose
//                               patch is a quoted string, a command, an edit that fails), and beside
//                               it the step itself as a completed item with an id of its own
//                               (CommandExecution, FileChange: codex-rs/protocol/src/items.rs), but not
//                               with ~/codex-legacy-history there (history_mode legacy, which keeps no
//                               such items: codex-rs/rollout/src/policy.rs). "hit the limit", "be signed
//                               out" and "fail" end the turn with nothing said and the error in its
//                               task_complete, the only place Codex keeps one (the same policy.rs)
//                               "ask details" asks a question with no answers to pick from, as its
//                               request_user_input does (codex-rs/tui/src/bottom_pane/
//                               request_user_input, its freeform snapshot): what's written goes in
//                               ~/codex-answers.log with Enter
//                               Each conversation it starts or goes on with in ~/codex-sessions.log
//                               ({ session, cwd }), as Bridge AI can't know it before its log is made
//   codex [--model <m>] resume <id> [-C <dir>], in a terminal: that conversation again, the same way,
//                               in <dir>, its log gone on with (unpacked first, if Codex had packed it
//                               away: .jsonl.zst); without -C, in a folder other than the one its log
//                               says it was in, it asks which of the two to work in first, as Codex does
//                               (codex-rs/tui/src/cwd_prompt.rs: 1 or Esc, the session's; 2, this one).
//                               Where it works is noted in ~/codex-cwd.log ({ session, cwd })
//   codex exec --json ... [-o <file>] <prompt>   answers once, as Codex's one-shot run does: its
//                               events as JSON lines (a reply, a turn's usage: 5 in, 7 out) and the
//                               reply written to <file>; its folder, arguments and CODEX_HOME noted in
//                               ~/codex-exec.log ({ cwd, args, out, home }). "write <file>: <words>" in
//                               the prompt writes that file, as its edit would; "show <file>" answers
//                               with what's in it
//   codex sandbox ... -- <cmd>  as its own sandbox holds the command (exit 0), or, with
//                               ~/codex-sandbox-open there, runs it held to nothing; with
//                               ~/codex-too-old, the option refused. Noted in ~/codex-sandbox.log
//   its model, level and speed: what it's started with (--model, -c model_reasoning_effort="…"; else
//                               gpt-6.3-astra at low, its catalog's default), in each turn's context
//                               (model, effort) and in its footer, its status line as Codex 0.178
//                               draws it by default ("GPT-6.3-Astra low · Context 0% used · ~/shop",
//                               dim). /model <model> --reasoning=<level> --speed=<standard|fast>
//                               changes them for this session, as Codex does (codex-rs/tui/src/
//                               chatwidget/model_command.rs): "Model changed to gpt-6.2-sol xhigh fast
//                               for this session only", and a thread_settings_applied event in its
//                               log; a model or level it hasn't, its error ("■ Reasoning level 'ultra'
//                               is unavailable for gpt-6-luna. Available: low, …"); /model alone, its
//                               own list ("Select Model and Effort"), which Esc closes. Each /model
//                               it takes goes in ~/codex-models.log ({ session, text })
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { spawn } = require('node:child_process')

const args = process.argv.slice(2)
const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex')
const flagged = (n) => fs.existsSync(path.join(os.homedir(), n))
const VERSION = (() => { try { return fs.readFileSync(path.join(os.homedir(), 'codex-version'), 'utf8').trim() } catch { return flagged('codex-old-format') ? '0.160.0' : '0.174.0' } })()
// A conversation's log: what you sent and what it said go in it too, as Codex writes them.
let rollout = null
let fresh = null // a new conversation's, until its first message makes its log: { id, began, cwd }
let ordinal = 0
const two = (n) => String(n).padStart(2, '0')
const line = (o) => fs.appendFileSync(rollout, JSON.stringify(o) + '\n')
const entry = (type, payload) => line({ timestamp: new Date().toISOString(), ...(flagged('codex-old-format') ? {} : { ordinal: ordinal++ }), type, payload })
function begin() {
  const { id, began, cwd } = fresh
  fresh = null
  const day = path.join(home, 'sessions', String(began.getFullYear()), two(began.getMonth() + 1), two(began.getDate()))
  fs.mkdirSync(day, { recursive: true })
  rollout = path.join(day, `rollout-${began.getFullYear()}-${two(began.getMonth() + 1)}-${two(began.getDate())}T${two(began.getHours())}-${two(began.getMinutes())}-${two(began.getSeconds())}-${id}.jsonl`)
  entry('session_meta', { session_id: id, id, timestamp: began.toISOString(), cwd, originator: 'codex-tui', cli_version: VERSION, source: 'cli', thread_source: 'user', model_provider: 'openai',
    base_instructions: { text: `You are Codex, a coding agent. ${'Keep to the task, say what you changed, and check your work. '.repeat(220)}` }, history_mode: flagged('codex-legacy-history') ? 'legacy' : 'paginated' })
  entry('turn_context', { cwd, model: cur.model, effort: cur.effort, summary: 'none', approval_policy: 'on-request' })
  // (Its context, put in as your words: your AGENTS.md and where it works.)
  entry('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: `# AGENTS.md instructions for ${cwd}\n\n<INSTRUCTIONS>\nBe brief.\n</INSTRUCTIONS>` }] })
  entry('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: `<environment_context>\n  <cwd>${cwd}</cwd>\n</environment_context>` }] })
}
const logged = (role, text) => {
  if (fresh && !flagged('codex-no-log')) begin()
  if (!rollout || flagged('codex-log-stops')) return
  // (A version that writes its turns some other way: entries of a kind Bridge AI doesn't know.)
  if (flagged('codex-odd-log')) { for (let i = 0; i < 6; i++) entry('turn_record', { role, part: i, words: text }); return }
  if (flagged('codex-old-format')) return entry('response_item', { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] })
  const item = { id: require('node:crypto').randomUUID() }
  if (role === 'user') {
    if (ordinal > 6) entry('turn_context', { cwd: here, model: cur.model, effort: cur.effort, summary: 'none', approval_policy: 'on-request' })
    entry('event_msg', { type: 'task_started', turn_id: item.id })
    entry('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text }] })
    entry('event_msg', { type: 'item_completed', thread_id: session, turn_id: item.id, item: { type: 'UserMessage', id: item.id, content: [{ type: 'text', text, text_elements: [] }] } })
  } else {
    entry('response_item', { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }], phase: 'final_answer' })
    entry('event_msg', { type: 'item_completed', thread_id: session, turn_id: item.id, item: { type: 'AgentMessage', id: item.id, content: [{ type: 'Text', text }], phase: 'final_answer' } })
    entry('event_msg', { type: 'task_complete', turn_id: item.id, last_agent_message: text })
  }
}
// A turn's steps in code mode ("code …"), as Codex 0.174 to 0.180 logs them.
const PATCH = '*** Begin Patch\n*** Update File: src/login.js\n@@\n-const tries = 3\n+const tries = 5\n*** End Patch'
function codeSteps() {
  if (!rollout || flagged('codex-log-stops')) return
  const kept = !flagged('codex-legacy-history')
  const uuid = () => require('node:crypto').randomUUID()
  const exec = (input, items, output = 'Script completed\nWall time 0.4 seconds\nOutput:\n') => {
    const id = `call_${uuid().replace(/-/g, '')}`
    entry('response_item', { type: 'custom_tool_call', status: 'completed', call_id: id, name: 'exec', input })
    if (kept) for (const item of items) entry('event_msg', { type: 'item_completed', thread_id: session, turn_id: 't', item: { ...item, id: `exec-${uuid()}` } })
    entry('response_item', { type: 'custom_tool_call_output', call_id: id, output: [{ type: 'input_text', text: output }] })
  }
  const change = (name, status) => ({ type: 'FileChange', status, stdout: '', stderr: '', changes: { [path.join(here, 'src', `${name}.js`)]: { type: 'update', unified_diff: '@@ -1,1 +1,1 @@\n-const tries = 3\n+const tries = 5\n', move_path: null } } })
  exec('await tools.update_plan({plan: [{step: "Allow five tries", status: "completed"}, {step: "Run the tests", status: "in_progress"}]});', [])
  exec(`const patch = ${JSON.stringify(PATCH)};\ntext(await tools.apply_patch(patch));`, [change('login', 'completed')])
  exec(`const r = await tools.exec_command({cmd: "npm test -- login", workdir: ${JSON.stringify(here)}, yield_time_ms: 10000});\ntext(r.output);`, [{ type: 'CommandExecution', command: ['/bin/zsh', '-lc', 'npm test -- login'], cwd: `file://${here}`, parsed_cmd: [{ type: 'unknown', cmd: 'npm test -- login' }], source: 'unified_exec_startup', status: 'completed', exit_code: 0 }])
  exec(`text(await tools.apply_patch(${JSON.stringify(PATCH.replace(/login/g, 'nowhere'))}));`, [change('nowhere', 'failed')], 'Script failed\nWall time 0.1 seconds\nOutput:\napply_patch verification failed: no such file')
}
// A turn that ended with an error: said on its screen, and kept only in its task_complete.
const ERRORS = [
  [/^hit the limit\b/, { message: 'You\u2019ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at 3:05 PM.', codex_error_info: 'usage_limit_exceeded' }],
  [/^be signed out\b/, { message: 'Your access token could not be refreshed because your refresh token has expired. Please log out and sign in again.', codex_error_info: 'unauthorized' }],
  [/^fail\b/, { message: 'stream disconnected before completion: the response ended early', codex_error_info: { response_stream_disconnected: { http_status_code: null } } }],
]
const errorFor = (text) => ERRORS.find(([re]) => re.test(text.trim()))?.[1] || null
let session = null
let here = process.cwd() // the folder it works in
// Its model, level and speed (the models it knows, with their levels: its catalog's, 0.178).
const LEVELS = { 'gpt-6.3-astra': ['low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'], 'gpt-6.2-sol': ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'], 'gpt-6.1-terra': ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'], 'gpt-6-luna': ['low', 'medium', 'high', 'xhigh', 'max'], 'gpt-5.5': ['low', 'medium', 'high', 'xhigh'] }
const DISPLAY = { 'gpt-6.3-astra': 'GPT-6.3-Astra', 'gpt-6.2-sol': 'GPT-6.2-Sol', 'gpt-6.1-terra': 'GPT-6.1 Terra', 'gpt-6-luna': 'GPT-6-Luna', 'gpt-5.5': 'GPT-5.5' }
const argOf = (...names) => { for (const n of names) { const i = args.indexOf(n); if (i >= 0) return args[i + 1] } return null }
const cfgEffort = args.map((a, i) => (args[i - 1] === '-c' ? /^model_reasoning_effort="?([a-z]+)"?$/.exec(a)?.[1] : null)).find(Boolean)
const cur = { model: argOf('--model', '-m') || 'gpt-6.3-astra', effort: cfgEffort || 'low', speed: 'standard' }
const auth = path.join(home, 'auth.json')
const CODE = 'ABCD-12345'
const DEVICE = 'https://auth.openai.com/codex/device'
const say = (s) => process.stdout.write(s.replace(/\n/g, '\r\n'))
const signedIn = () => { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(auth, JSON.stringify({ tokens: { id_token: 'stand-in' } })) }
const isIn = () => { try { return Object.keys(JSON.parse(fs.readFileSync(auth, 'utf8')).tokens || {}).length > 0 } catch { return false } }
// The browser, as stand-ins/claude.cjs opens it: the stand-in open.cjs beside this, run by Node.
const openBrowser = (url) => { const open = path.join(__dirname, 'open.cjs'); if (fs.existsSync(open)) spawn(process.execPath, [open, url], { stdio: 'ignore', windowsHide: true }).unref() }
const authorize = (port) => `https://auth.openai.com/oauth/authorize?response_type=code&client_id=app_stand_in&redirect_uri=http%3A%2F%2Flocalhost%3A${port}%2Fauth%2Fcallback&scope=openid&state=stand-in`
const waitForDevice = (then) => { const t = setInterval(() => { if (fs.existsSync(path.join(os.homedir(), 'codex-device-ok'))) { clearInterval(t); signedIn(); then() } }, 300) }

if (args.includes('--version')) { console.log(`codex-cli ${VERSION}`); process.exit(0) }
// (codex sandbox: the command after --, held to its folder as Codex's own sandbox holds it, or not.)
if (args[0] === 'sandbox') {
  fs.appendFileSync(path.join(os.homedir(), 'codex-sandbox.log'), JSON.stringify({ args: args.slice(1, args.indexOf('--')), home: process.env.CODEX_HOME || null }) + '\n')
  if (fs.existsSync(path.join(os.homedir(), 'codex-too-old'))) { console.error("error: unexpected argument '-P' found"); process.exit(2) }
  if (!fs.existsSync(path.join(os.homedir(), 'codex-sandbox-open'))) process.exit(0)
  const c = args.slice(args.indexOf('--') + 1)
  process.exit(require('node:child_process').spawnSync(c[0], c.slice(1), { stdio: 'inherit' }).status ?? 1)
}
if (args[0] === 'exec') {
  const o = args.indexOf('-o')
  const out = o >= 0 ? args[o + 1] : null
  let said = 'Codex read it.'
  for (const m of args.at(-1).matchAll(/^write ((?:[^\s/:]+\/)*[^\s/:]+): (.*)$/gm)) { fs.mkdirSync(path.dirname(path.join(process.cwd(), m[1])), { recursive: true }); fs.writeFileSync(path.join(process.cwd(), m[1]), `${m[2]}\n`); said = `Codex wrote ${m[1]}.` }
  for (const m of args.at(-1).matchAll(/^show ([^\s:]+)$/gm)) { let x = 'not there'; try { x = fs.readFileSync(path.join(process.cwd(), m[1]), 'utf8') } catch {} said += ` ${m[1]} says: ${x}` }
  fs.appendFileSync(path.join(os.homedir(), 'codex-exec.log'), JSON.stringify({ cwd: process.cwd(), args: args.slice(0, -1), out, home: process.env.CODEX_HOME || null }) + '\n')
  if (out) fs.writeFileSync(out, `${said}\n`)
  console.log(JSON.stringify({ type: 'thread.started', thread_id: require('node:crypto').randomUUID() }))
  console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: said } }))
  console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 5, output_tokens: 7, cached_input_tokens: 0 } }))
  process.exit(0)
}
if (args[0] === 'logout') { fs.rmSync(auth, { force: true }); console.log('Successfully logged out'); process.exit(0) }
if (args[0] === 'login' && args[1] === 'status') { if (isIn()) { console.log('Logged in using ChatGPT'); process.exit(0) } console.log('Not logged in'); process.exit(1) }
if (args[0] === 'login' && args.includes('--device-auth')) {
  say(`\nWelcome to Codex [v0.160.0]\nOpenAI's command-line coding agent\n\nFollow these steps to sign in with ChatGPT using device code authorization:\n\n1. Open this link in your browser and sign in to your account\n   \x1b[94m${DEVICE}\x1b[0m\n\n2. Enter this one-time code (expires in 15 minutes)\n   \x1b[94m${CODE}\x1b[0m\n\nContinue only if you started this login in Codex. If a website or another person gave you this code, cancel.\n\n`)
  waitForDevice(() => { say('Successfully logged in\n'); process.exit(0) })
  return
}
if (args[0] === 'login') {
  const server = http.createServer((req, res) => {
    res.writeHead(200).end()
    if (/^\/auth\/callback\?code=/.test(req.url)) { signedIn(); say('Successfully logged in\n'); process.exit(0) }
  }).listen(0, '127.0.0.1', () => {
    const port = server.address().port
    fs.writeFileSync(path.join(os.homedir(), 'codex-login-port.txt'), String(port))
    openBrowser(authorize(port))
    say(`Starting local login server on http://localhost:${port}.\nIf your browser did not open, navigate to this URL to authenticate:\n\n${authorize(port)}\n\nOn a remote or headless machine? Use \`codex login --device-auth\` instead.\n`)
  })
  return
}

// Its TUI's sign-in, for a new Codex in a terminal.
if (fs.existsSync(path.join(os.homedir(), 'codex-first-run.json'))) {
  const screen = (rows) => process.stdout.write(`\x1b[2J\x1b[H${rows.join('\r\n')}`)
  const browser = () => screen(['', '  Finish signing in via your browser', '', "  If the link doesn't open automatically, press c to copy it:", `  ${authorize(1455)}`, '',
    '  On a remote or headless machine? Press Esc and choose "Sign in with Device Code".', '', '  Press Esc to cancel', ''])
  let at = 'browser'
  let pick = 0
  const picker = () => screen(['', '  Sign in with ChatGPT to use Codex as part of your paid plan', '  or connect an API key for usage-based billing', '',
    ...['Sign in with ChatGPT', 'Sign in with Device Code', 'Sign in another way'].map((o, i) => `${i === pick ? '› ' : '  '}${i + 1}. ${o}`), '', '  Press Enter to continue', ''])
  // Keys a key at a time before its screen is up, as the Claude Code stand-in reads them.
  if (process.stdin.isTTY) process.stdin.setRawMode(true)
  process.stdin.setEncoding('utf8')
  openBrowser(authorize(1455))
  browser()
  // Each key on its own, however the terminal hands them over (down and Enter can come as one).
  process.stdin.on('data', (chunk) => {
    fs.appendFileSync(path.join(os.homedir(), 'codex-typed.log'), JSON.stringify(chunk) + '\n')
    for (const d of chunk.match(/\x1b\[[A-D]|\x1b|\r|[^\x1b\r]+/g) || []) key(d)
  })
  function key(d) {
    if (at === 'done') { if (d.includes('\r')) { at = 'main'; screen(['', '\x1b[1m›\x1b[0m \x1b[2mAsk Codex to do anything\x1b[0m', '']) } return }
    if (at === 'browser' || at === 'device') { if (d === '\x1b') { at = 'picker'; pick = 0; picker() } return }
    if (at !== 'picker') return
    if (d === '\x1b[B') { pick = Math.min(2, pick + 1); return picker() }
    if (d === '\x1b[A') { pick = Math.max(0, pick - 1); return picker() }
    if (d === '\r' && pick === 0) { at = 'browser'; openBrowser(authorize(1455)); return browser() }
    if (d === '\r' && pick === 1) {
      at = 'device'
      screen(['', '  Finish signing in via your browser', '', '  1. Open this link in your browser and sign in', '', `  ${DEVICE}`, '', '  2. Enter this one-time code after you are signed in (expires in 15 minutes)', '',
        `  ${CODE}`, '', '  Continue only if you started this login in Codex. If a website or another person gave you this code, cancel.', '', '  Press Esc to cancel', ''])
      waitForDevice(() => { at = 'done'; screen(['', '  Welcome to Codex, OpenAI\'s command-line coding agent', '', '  Press Enter to continue', '']) })
    }
  }
  setInterval(() => {}, 1 << 30)
  return
}

// A conversation, in a terminal: a new one's log named as Codex names it (where Bridge AI finds its
// session), or the one it resumes; then its prompt, waiting.
if (process.stdin.isTTY) {
  fs.appendFileSync(path.join(os.homedir(), 'codex-started.log'), JSON.stringify(args) + '\n')
  session = args.includes('resume') ? args[args.indexOf('resume') + 1] : null
  const cd = args.includes('-C') ? args[args.indexOf('-C') + 1] : args.includes('--cd') ? args[args.indexOf('--cd') + 1] : null
  const worksIn = (cwd) => { here = cwd; fs.appendFileSync(path.join(os.homedir(), 'codex-cwd.log'), JSON.stringify({ session, cwd }) + '\n') }
  if (args.includes('resume')) {
    // The folder its log says it was in: its first line's, or a later turn's.
    let was = null
    const find = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) { const f = find(p); if (f) return f } else if (e.name.endsWith(`${session}.jsonl`) || e.name.endsWith(`${session}.jsonl.zst`)) return p } return null }
    try {
      let f = find(path.join(home, 'sessions'))
      // (Packed away: unpacked first, as Codex does before it goes on with it.)
      if (f?.endsWith('.zst') && !flagged('codex-no-unpack')) { fs.writeFileSync(f.slice(0, -4), require('node:zlib').zstdDecompressSync(fs.readFileSync(f))); fs.rmSync(f); f = f.slice(0, -4) }
      if (f && !f.endsWith('.zst')) { rollout = f; ordinal = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).length }
      for (const l of fs.readFileSync(f, 'utf8').split('\n')) { try { const e = JSON.parse(l); was = e.payload?.cwd || was } catch { /* partial */ } }
    } catch { /* no log */ }
    if (!cd && was && path.resolve(was) !== process.cwd()) {
      process.stdout.write(['', '  Working directory · resume', '', '  Session = latest cwd recorded in the resumed session', '  Current = your current working directory', '',
        `› 1. Use session directory (${was})`, `  2. Use current directory (${process.cwd()})`, '  3. Always use session directory', '  4. Always use current directory', '', '  enter continue · esc use session · ctrl + c quit', ''].join('\r\n'))
      if (process.stdin.isTTY) process.stdin.setRawMode(true)
      const pick = (d) => {
        process.stdin.removeListener('data', pick)
        const k = String(d)
        if (k === '\x03') process.exit(1)
        worksIn(k === '2' || k === '4' ? process.cwd() : was)
        composer()
      }
      process.stdin.on('data', pick)
      return
    }
    worksIn(cd ? path.resolve(cd) : process.cwd())
  } else {
    session = require('node:crypto').randomUUID()
    fresh = { id: session, began: new Date(), cwd: process.cwd() }
    // (0.160 made it as it started, its first line short.)
    if (flagged('codex-old-format')) {
      const now = fresh.began
      const day = path.join(home, 'sessions', String(now.getFullYear()), two(now.getMonth() + 1), two(now.getDate()))
      fresh = null
      fs.mkdirSync(day, { recursive: true })
      rollout = path.join(day, `rollout-${now.toISOString().slice(0, 19).replace(/:/g, '-')}-${session}.jsonl`)
      fs.writeFileSync(rollout, JSON.stringify({ timestamp: now.toISOString(), type: 'session_meta', payload: { id: session, timestamp: now.toISOString(), cwd: process.cwd(), originator: 'codex_cli_rs', cli_version: '0.160.0' } }) + '\n')
    }
  }
  fs.appendFileSync(path.join(os.homedir(), 'codex-sessions.log'), JSON.stringify({ session, cwd: process.cwd() }) + '\n')
  composer()
  return
}
console.log(`codex-cli ${VERSION} (stand-in)`)

// Its prompt, as Codex 0.160 draws it and takes keys where that matters to Bridge AI
// (codex-rs/tui/src/bottom_pane: chat_composer.rs, paste_burst.rs; history_cell/messages.rs):
//   its screen: the conversation, your last three messages each a "› " line drawn dim with what it
//     said to it under it ("• Done: …"); its working line while it works ("• Working (2s • esc to
//     interrupt)"); its box, a bold "›" and its placeholder drawn dim (what's typed on the lines under
//     it), a blank line, and its hints dim
//   pastes: it turns bracketed paste on, and takes one whatever the terminal says (its terminal
//     library reads ESC[200~ either way); one over 1,000 characters shows as "[Pasted Content N
//     chars]" in the box, and goes as written
//   keys: a run of them faster than 8 ms apart is a paste, so an Enter among them (within 8 ms of
//     the last, as it reads them) is a newline, not a send; Ctrl+J a newline; Enter otherwise sends
//     what's in the box; Backspace, Ctrl+C clears the box (stops a turn while it works), Esc stops one
//   each message it takes goes in ~/codex-got.log ({ session, text }), as it got it, and it works on
//     it for a second and a half; its first message can come with it as its argument
//   ~/codex-enter-newline there: every Enter is a newline (as one among a paste's keys is), so what's
//     typed stays in its box. ~/codex-slow: it reads what came in every 400 ms, as a busy Codex gets
//     to it, so text and an Enter sent apart can be read together. ~/codex-late (a number of ms):
//     each thing that comes in is read that long after, as a Codex short of the CPU on a busy
//     computer gets to it. ~/codex-no-bracketed: bracketed paste left off, as before a terminal has
//     seen it asked for. Keys as they came in ~/codex-typed.log
function composer() {
  const flag = (n) => fs.existsSync(path.join(os.homedir(), n))
  const got = (text) => { fs.appendFileSync(path.join(os.homedir(), 'codex-got.log'), JSON.stringify({ session, text }) + '\n'); logged('user', text) }
  let box = '' // what's typed, with a placeholder for each long paste
  const pastes = new Map() // placeholder -> the paste
  let pending = '' // keys of a run not in the box yet
  let lastKey = 0
  let pasting = null // a bracketed paste coming in
  let said = 'Ready.'
  let mine = [] // the messages you sent, latest last
  let working = 0 // since when
  let turn = null
  let asking = null // the message whose turn asked

  const draw = () => {
    const shown = box.split('\n')
    const lines = [...(mine.length ? [] : [`• ${said}`, '']), ...mine.slice(-3).flatMap((m) => [`\x1b[1;2m›\x1b[0m ${m.text.split('\n')[0]}`, '', ...(m.said ? [`• ${m.said}`, ''] : [])]),
      working ? `• Working (${Math.round((Date.now() - working) / 1000)}s • esc to interrupt)` : '', '', '',
      box ? `\x1b[1m›\x1b[0m ${shown[0].replace(/\[Pasted Content \d+ chars\]/g, (x) => `\x1b[36m${x}\x1b[0m`)}` : '\x1b[1m›\x1b[0m \x1b[2mAsk Codex to do anything\x1b[0m',
      ...shown.slice(1).map((l) => `  ${l}`), '', `\x1b[2m  ? for shortcuts${' '.repeat(40)}100% context left\x1b[0m`,
      `\x1b[2m  ${DISPLAY[cur.model] || cur.model} ${cur.effort}${cur.speed === 'fast' ? ' fast' : ''} · Context 0% used · ${here.replace(os.homedir(), '~')}\x1b[0m`]
    if (asking) lines.splice(mine.length ? mine.slice(-3).length * 3 : 2, lines.length, '', '  Question 1/2 (2 unanswered)', '  What should the button say?', '', box ? `  › ${shown[0]}` : '  › \x1b[2mType your answer (optional)\x1b[0m', '', '', '', '  \x1b[2menter to submit answer | ⌃p / ⌃n change question | esc to interrupt\x1b[0m')
    // Its notes since the last message, over its box; its own list over everything.
    if (notes.length) lines.splice(lines.length - 6 - (shown.length - 1), 0, ...notes.slice(-3), '')
    if (list) lines.splice(0, lines.length, '  Select Model and Effort', '  Access legacy models by running codex -m <model_name> or in your config.toml', '', ...Object.keys(LEVELS).map((m, i) => `${i ? '  ' : '› '}${i + 1}. ${m}`), '', '\x1b[2m  Press enter to select reasoning effort, or esc to dismiss\x1b[0m')
    process.stdout.write(`\x1b[2J\x1b[H${'\r\n'.repeat(Math.max(0, (process.stdout.rows || 24) - lines.length - 1))}${lines.join('\r\n')}`)
  }
  const flush = () => { if (pending) { box += pending; pending = '' } }
  const stop = () => { if (!working) return; clearTimeout(turn); working = 0; said = 'Stopped, as you asked.'; if (mine.length) mine.at(-1).said = said }
  const ended = (m) => {
    working = 0
    const error = errorFor(m.text)
    said = error ? `■ ${error.message}` : `Done: ${m.text.split('\n')[0]}`
    m.said = said
    if (error) { if (rollout) entry('event_msg', { type: 'task_complete', turn_id: 't', last_agent_message: null, error }) } else { if (/^code\b/.test(m.text.trim())) codeSteps(); logged('assistant', said) }
    draw()
  }
  const submit = () => {
    const text = [...pastes].reduce((t, [k, v]) => t.split(k).join(v), box).trim()
    box = ''
    pastes.clear()
    if (asking) { fs.appendFileSync(path.join(os.homedir(), 'codex-answers.log'), `${JSON.stringify({ session, text })}\n`); const m = asking; asking = null; working = Date.now(); turn = setTimeout(() => ended(m), 800); return }
    if (!text) return
    if (/^\/model(\s|$)/.test(text)) return modelCommand(text.slice(6).trim())
    // /new: a new conversation in this terminal (its slash command New), its log made with its first
    // message as any new one's is; the one before stays as it was.
    if (text === '/new') {
      session = require('node:crypto').randomUUID()
      fresh = { id: session, began: new Date(), cwd: here }
      rollout = null
      ordinal = 0
      fs.appendFileSync(path.join(os.homedir(), 'codex-sessions.log'), JSON.stringify({ session, cwd: here }) + '\n')
      mine = []
      said = 'New chat started.'
      return
    }
    got(text)
    const m = { text }
    mine.push(m)
    if (text === 'ask details') { asking = m; return }
    working = Date.now()
    clearTimeout(turn)
    turn = setTimeout(() => ended(m), workFor(text))
  }
  // /model with what it names: for this session, as Codex 0.178 takes it; alone, its own list.
  let notes = [] // its "• Model changed to …" and "■ …" lines, latest last
  let list = false
  const modelCommand = (rest) => {
    fs.appendFileSync(path.join(os.homedir(), 'codex-models.log'), JSON.stringify({ session, text: `/model ${rest}`.trim() }) + '\n')
    if (!rest) { list = true; return }
    const words = rest.split(/\s+/)
    const named = words.filter((w) => !w.startsWith('--'))
    const val = (k) => words.map((w) => (w.startsWith(`${k}=`) ? w.slice(k.length + 1) : null)).find(Boolean)
    const fail = (why) => { notes.push(`■ ${why}`) }
    if (named.length > 1) return fail(`Unexpected argument '${named[1]}'. Use '--reasoning=<level>' or '--speed=<tier>'.`)
    const model = named[0] || cur.model
    if (!LEVELS[model]) return fail(`Model '${model}' is unavailable. Use /model to see available models.`)
    const effort = val('--reasoning') || (named[0] ? LEVELS[model][0] : cur.effort)
    if (!LEVELS[model].includes(effort)) return fail(`Reasoning level '${effort}' is unavailable for ${model}. Available: ${LEVELS[model].join(', ')}.`)
    const speed = val('--speed')
    if (speed && !['standard', 'fast', 'priority'].includes(speed)) return fail(`Speed '${speed}' is unavailable for ${model}. Available: standard, priority.`)
    Object.assign(cur, { model, effort, ...(speed ? { speed: speed === 'standard' ? 'standard' : 'fast' } : {}) })
    notes.push(`• Model changed to ${model} ${effort}${speed ? ` ${speed === 'standard' ? 'standard' : 'fast'}` : ''} for this session only`)
    if (rollout) entry('event_msg', { type: 'thread_settings_applied', thread_id: session, thread_settings: { model, model_provider_id: 'openai', service_tier: cur.speed === 'fast' ? 'priority' : null, reasoning_effort: effort, reasoning_summary: 'none' } })
  }
  // "busy <s>" works <s> seconds (agent-parity: a message sent meanwhile); anything else 1.5.
  const workFor = (text) => { const b = /^busy (\d+(?:\.\d+)?)/.exec(text.trim()); return b ? Number(b[1]) * 1000 : 1500 }
  const paste = (t) => {
    t = t.replace(/\r\n?/g, '\n')
    if ([...t].length > 1000) {
      let k = `[Pasted Content ${[...t].length} chars]`
      for (let n = 2; pastes.has(k); n++) k = `[Pasted Content ${[...t].length} chars] #${n}`
      pastes.set(k, t)
      box += k
    } else box += t
    lastKey = 0
  }
  const key = (k, now) => {
    if (k === '\r') {
      if (flag('codex-enter-newline')) { flush(); box += '\n' } else if (pending && now - lastKey <= 8) pending += '\n'
      else { flush(); submit() }
      return
    }
    if (k.length === 1 && k >= ' ' && k !== '\x7f') { pending += k; lastKey = now; return }
    flush()
    if (k === '\n') box += '\n'
    else if (k === '\x7f' || k === '\b') { const el = [...pastes.keys()].find((p) => box.endsWith(p)); if (el) { box = box.slice(0, -el.length); pastes.delete(el) } else box = Array.from(box).slice(0, -1).join('') }
    else if (k === '\x03') { if (working) stop(); else { box = ''; pastes.clear() } }
    else if (k === '\x1b') { if (list) list = false; else stop() }
  }
  // (A long paste's end can come in two reads: the part of its mark that's here waits for the rest.)
  let carry = ''
  const endCut = (t) => { for (let i = Math.max(0, t.length - 5); i < t.length; i++) if ('\x1b[201~'.startsWith(t.slice(i))) return i; return t.length }
  const take = (chunk, now) => {
    let s = carry + chunk
    carry = ''
    while (s.length) {
      if (pasting != null) {
        const end = s.indexOf('\x1b[201~')
        if (end < 0) { const cut = endCut(s); pasting += s.slice(0, cut); carry = s.slice(cut); s = '' } else { pasting += s.slice(0, end); s = s.slice(end + 6); flush(); paste(pasting); pasting = null }
      } else if (s.startsWith('\x1b[200~')) { pasting = ''; s = s.slice(6) } else if (s.startsWith('\x1b[') || s.startsWith('\x1bO')) {
        const k = /^\x1b[[O][0-9;?]*[A-Za-z~]/.exec(s)
        s = s.slice(k ? k[0].length : 2) // arrows and the like
      } else {
        const [c] = s
        s = s.slice(c.length)
        key(c, now)
      }
    }
  }

  if (process.stdin.isTTY) process.stdin.setRawMode(true)
  process.stdin.setEncoding('utf8')
  if (!flag('codex-no-bracketed')) process.stdout.write('\x1b[?2004h')
  let waiting = []
  const lateBy = () => { try { return Number(fs.readFileSync(path.join(os.homedir(), 'codex-late'), 'utf8')) || 0 } catch { return 0 } }
  process.stdin.on('data', (chunk) => {
    fs.appendFileSync(path.join(os.homedir(), 'codex-typed.log'), JSON.stringify(chunk) + '\n')
    if (flag('codex-slow')) return waiting.push(chunk)
    const late = lateBy()
    if (late) return setTimeout(() => { take(chunk, Date.now()); draw() }, late)
    take(chunk, Date.now())
    draw()
  })
  // Read late: what came in meanwhile, all at once.
  setInterval(() => { if (!waiting.length) return; const now = Date.now(); for (const c of waiting.splice(0)) take(c, now); draw() }, 400)
  // A run of keys goes in once 8 ms pass without one; and the working line counts on.
  setInterval(() => { if (pending && Date.now() - lastKey > 8) { flush(); draw() } }, 4)
  setInterval(() => { if (working) draw() }, 1000)
  const opening = args.filter((a, i) => !a.startsWith('-') && !['--model', '-m', '--sandbox', '--ask-for-approval', '-C', '--cd', '-c'].includes(args[i - 1]) && a !== 'resume' && args[i - 1] !== 'resume').pop()
  if (opening) { const m = { text: opening }; mine.push(m); got(opening); working = Date.now(); turn = setTimeout(() => ended(m), 1500) }
  draw()
}
