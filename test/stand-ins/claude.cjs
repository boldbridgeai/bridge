// Stand-in Claude Code: writes a session log the way Claude Code does (a subagent, shells and a
// monitor running in the background, padding between them) and draws its footer, then waits.
//   claude --version
//   claude --session-id <id> [message]      the message "screen only" writes no subagent files:
//                                           only the footer shows its subagents; "idle" draws
//                                           it done working; "limit" and "weekly limit" end it
//                                           at a usage limit (the 5-hour one carries on by itself);
//                                           "stuck weekly limit" logs the weekly one with its
//                                           working line still on screen, as Claude Code can leave it;
//                                           "table" ends it with a reply holding a wide table
//                                           ("table on": with its subagent still at work),
//                                           "formatting" with a long failed notice and a reply in
//                                           Markdown (a table, a heading, a list, code, a link),
//                                           "diagram" with one holding a Mermaid flowchart,
//                                           "find" with a conversation to find words in: "ledger"
//                                           five times (Ledger once, LEDGER once), a Read of
//                                           billing/ledger.py and a code block among them, forty
//                                           lines apart; and "zeppelin" once, at its start, before
//                                           what Chat first shows
//   claude --session-id <id> "busy <s> [<s>...] [bg <s>]"  a conversation that takes messages: it
//                                           works on each for the next of those seconds (the last
//                                           for every one after; the first is the message it was
//                                           started with; "hold" instead of seconds: until
//                                           ~/claude-go-<id> is there, which a test writes once it
//                                           has looked at what it wanted to while it works), its
//                                           working line up, a subagent
//                                           ("Check the invoices") at work for the first part of it;
//                                           with bg, one more sent off in the background on its
//                                           first turn ("Watch the build"), which works on for that
//                                           many seconds after the turn is over. With crew <s>,<s>...
//                                           (after the turns), one in the background for each ("Part 1"),
//                                           ending that many seconds after the first turn, and each end
//                                           wakes it for a turn of two seconds to hear it, one at a
//                                           time, as Claude Code does; "<s>?" asks for permission in
//                                           that turn, until 1 is typed. With leaves "<command>" [<s>],
//                                           its first turn leaves that command running in the
//                                           background, for good or that many seconds after the turn,
//                                           which wakes it too. What's typed while
//                                           it works waits in its own queue, as Claude Code's does:
//                                           once the subagent is back, all of it is taken in at once
//                                           (logged as an attachment, not a message), and what's left
//                                           at the end of a turn goes in joined, as one message. Esc
//                                           stops a turn, and what was queued goes back in the box.
//                                           Each message it takes goes in ~/claude-got.log
//                                           ({ session, text, how: 'turn' or 'mid' }), as it got it.
//                                           With stand-in-expired in its config folder, each turn
//                                           ends in its own error for a sign-in that ended
//                                           ("Please run /login · API Error: 401 …"), until
//                                           `claude auth login` there.
//                                           /clear begins a new session, as Claude Code's does (its
//                                           SessionStart's source "clear"): a new id, its log a new
//                                           file beside the old, which stays as it was, its first
//                                           entry the command (not with ~/claude-clear-unsaid there).
//                                           With ~/claude-records there, which session it's in is in
//                                           ~/.claude/sessions/<pid>.json, as Claude Code has it.
//                                           With ~/claude-shows-yours there, what you said last is
//                                           over what it says, as in Claude Code's terminal.
//                                           With ~/claude-late there, a message is logged 1.5 s
//                                           after it's entered, as on a slow computer.
//                                           /bg goes on in a session of its own (2.1.354's, moved to
//                                           the background): a new id, its log starting with an entry
//                                           that says which it was forked from, then all of the old one.
//                                           With blink, each repaint clears the screen and draws it
//                                           again 400 ms later, as a terminal on Windows (ConPTY) can
//                                           hand one over in pieces. With history <n> (last), n
//                                           turns of conversation come before it, as in a long one,
//                                           in its log and in its terminal
//   claude --resume <id> [...]              the same conversation again (on another account, say):
//                                           its log as it was, done working, its message box at
//                                           the bottom under the conversation; what's typed to it
//                                           goes in ~/claude-typed.log. With CLAUDE_STAND_IN_RESUME=folder,
//                                           as Claude Code finds one: only in the log of the folder it's
//                                           started in (~/.claude/projects/<its real path, each character
//                                           but a letter or digit a "-">), else it says "No conversation
//                                           found with session ID: <id>" and ends; each one it takes up
//                                           is noted in ~/claude-resumed.log ({ id, cwd, log })
//   CLAUDE_STAND_IN=fresh claude [...]      waiting for its first message, the same way, and its
//                                           arguments noted in ~/claude-started.log
//   claude --session-id <id> "ask <command>"  asks for permission to run <command> (npm run deploy
//                                           if none), the way Claude Code does: 1 or 2 goes ahead,
//                                           3 or Esc doesn't; the key is noted in ~/claude-answers.log
//                                           (with the command), then it works a moment and is done
//   claude --session-id <id> "ask-each <command> | <command> ..."  the same for each in turn, the
//                                           next the moment one's answered, with nothing in between,
//                                           each a command of 13 lines that differ only in the first
//                                           (each: true in the log)
//   claude --session-id <id> "fix"       a fix, done as Claude Code logs one: your message, its plan
//                                           (TodoWrite), a search, a read, the tests run and failing,
//                                           an edit to billing/ledger.py (its patch in the result), the
//                                           tests passing and its reply, four minutes after you asked.
//                                           "fix working": the same, stopped at the second step of its
//                                           plan, at work
//   claude --session-id <id> "title <words>"  names its session in the terminal's title, as Claude
//                                           Code does ("✳ <words>")
//   claude --session-id <id> "shell title"  its terminal's title a shell's own, as a Windows terminal's
//                                           can be ("Administrator: C:\Windows\…\powershell.exe")
//   claude -p <prompt>                      answers once and exits, as Claude Code's print mode does,
//                                           on the config folder it's run for: AI Assist's ask gets one
//                                           suggestion as JSON, anything else meeting notes. With
//                                           stand-in-limit in that folder, it answers as Claude Code
//                                           does at its weekly limit instead (and exits 1). With
//                                           --output-format json, the answer is Claude Code's result
//                                           object: result, usage (12 in, 300 written to the cache,
//                                           2,000 read from it, 150 out) and modelUsage by model
//                                           (claude-opus-5-5). Each run is noted in ~/claude-print.log
//                                           (the folder, how it began, whether it was asked for JSON,
//                                           the folder it ran in, its other arguments, and for a
//                                           subagent what its settings file said).
//                                           A subagent's task (multisubagent.js), by lines in it, in the
//                                           folder it's run in (its copy of the folder): "write <file>:
//                                           <words>" writes those words to that file (in folders under
//                                           it too, any name without spaces), as its edit would;
//                                           "crlf <file>: <a|b>" writes lines ending in CRLF;
//                                           "fill <file>: <n>" writes n numbered lines; "bytes <file>"
//                                           one that isn't text; "move <a> <b>" moves a file; "odd
//                                           <[name, words] as JSON>" writes one of any name; "many
//                                           <name with a #> <n>" writes n, the # a number;
//                                           "link <name>: <target>" makes a link there; "badlink <name>"
//                                           one (in place of what's there) to a name that isn't UTF-8;
//                                           "show <file>"
//                                           answers with what the file says; "swap git" points its .git
//                                           at a git folder it makes beside it, whose config runs
//                                           `touch <home>/swapped-git-ran` as its fsmonitor (only files
//                                           written, as an edit-only worker can); "sleep <s> <name>"
//                                           leaves a shell running (its child, in its group) that writes
//                                           ~/<name> after <s> seconds, and answers after them itself;
//                                           "later <file>: <words>" leaves a process in a session of
//                                           its own (out of its group) that writes them there 0.8 s
//                                           after it has answered
//   claude auth status --json | login | logout
//                                           the sign-in of the config folder it's run for
//                                           (CLAUDE_CONFIG_DIR, else ~/.claude): signed in until
//                                           logged out, on Max, or on what stand-in-plan.json in
//                                           that folder says ({ subscriptionType, authMethod,
//                                           apiProvider, rateLimitTier }, laid over Max's). Each is
//                                           noted in ~/claude-auth.log, with CLAUDE_CONFIG_DIR as
//                                           it was given (null: not given).
//                                           login signs in at once; with ~/claude-login.json there,
//                                           as Claude Code 2.1.311 does it (signIn below)
//   claude, with ~/claude-first-run.json there  a new Claude Code at its sign-in (firstRunSignIn)
//   --model <m>, --effort <level>, --permission-mode <mode>  taken, as Claude Code takes them
//   /model <name>, /effort <level> typed to a "busy" one: logged as Claude Code logs a command and
//                                           what it said ("Set model to Sonnet 5.5 and saved as your
//                                           default for new sessions", "Set effort level to high
//                                           (saved as your default for new sessions)"; max: "(this
//                                           session only)"), and said on its screen; typed while it
//                                           works, taken once the turn is done, as Claude Code does.
//                                           Each in ~/claude-commands.log ({ session, text })
//   claude -p --input-format stream-json --mcp-config <file> ...   Computer Use run through it
//                                           (server/cuagent.js): its message read from stdin (the task,
//                                           and whether a screenshot came with it), then, as Claude Code
//                                           would with that server, its computer tool called with each
//                                           of ~/claude-cu.json's steps ({ steps: [lines | { hold: ms }],
//                                           final, child }), stopping where a result says the task is
//                                           over (child: a process of its own first that takes no notice
//                                           of SIGTERM, its pid logged, as a tool's process can be),
//                                           and its events printed as stream-json. Each run's start,
//                                           each call's result and its end go in ~/claude-cu.log
//                                           ({ pid, at: 'start' | 'call' | 'end', ... }). Signed out
//                                           (stand-in-signed-out) or at its limit (stand-in-limit) in
//                                           its config folder: it says so as Claude Code does, and exits 1.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { spawn } = require('node:child_process')

const args = process.argv.slice(2)
if (args.includes('--version')) { console.log('2.1.312 (Claude Code)'); process.exit(0) }
// The sign-in's two links, as Claude Code 2.1.311 makes them: the one it opens comes back to it on
// localhost; the one it prints goes to Claude's page that shows a code to paste.
const AUTHORIZE = 'https://claude.com/cai/oauth/authorize?code=true&client_id=9d1c250a-e61b-44d9-88ed-5944d1962f5e&response_type=code'
const linkTo = (back) => `${AUTHORIZE}&redirect_uri=${encodeURIComponent(back)}&scope=user%3Ainference&code_challenge=stand-in-challenge&code_challenge_method=S256&state=stand-in-state`
const CODE_PAGE = 'https://platform.claude.com/oauth/code/callback'
// Signed in: what `claude auth status` and Bridge AI's own look (~/.claude/.credentials.json) see.
const signedIn = (dir) => { fs.mkdirSync(dir, { recursive: true }); fs.rmSync(path.join(dir, 'stand-in-signed-out'), { force: true }); fs.writeFileSync(path.join(dir, '.credentials.json'), '{"stand-in":true}') }
// The browser, opened with the stand-in `open` beside this (a test's), never the computer's own:
// its script run by Node itself, the link one argument as it is. (Through open.cmd, Windows' cmd.exe
// would read the link's & as the end of the command and open only up to it.)
const openBrowser = (url) => { const open = path.join(__dirname, 'open.cjs'); if (fs.existsSync(open)) spawn(process.execPath, [open, url], { stdio: 'ignore', windowsHide: true }).unref() }
// claude auth login, as 2.1.311 does it: it listens on 127.0.0.1 (IPv4 only) for the browser to
// come back to http://localhost:<port>/callback, opens the browser there, prints the other link
// and waits at "Paste code here if prompted > ". The browser coming back, or a code typed there
// (one starting "good"), signs it in; any other code doesn't ("Login failed", and it ends).
// ~/claude-login.json: { endAfter: ms } ends it unsigned after that long, as when it gives up.
// The port it listens on goes in ~/claude-login-port.txt, for a test to play the browser.
function signIn(dir, how) {
  const say = (s) => process.stdout.write(s)
  // On Windows, Node waiting to read its console doesn't finish exiting (CI: it printed its last
  // line and PowerShell never ran what came next), so there it ends itself outright, which can't
  // wait; the real Claude Code isn't Node.
  const done = (ok, why) => {
    if (ok) { signedIn(dir); say('\r\nLogin successful.\r\n') } else say(`\r\nLogin failed: ${why}\r\n`)
    if (process.platform === 'win32') setTimeout(() => process.kill(process.pid, 'SIGKILL'), 200)
    else process.exit(ok ? 0 : 1)
  }
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://localhost')
    if (u.pathname !== '/callback') { res.writeHead(404).end(); return }
    res.writeHead(u.searchParams.get('code') ? 200 : 400).end()
    if (u.searchParams.get('code')) done(true)
  }).listen(0, '127.0.0.1', () => {
    const port = server.address().port
    fs.writeFileSync(path.join(os.homedir(), 'claude-login-port.txt'), String(port))
    openBrowser(linkTo(`http://localhost:${port}/callback`))
    const code = linkTo(CODE_PAGE)
    say(`Opening browser to sign in…\r\nIf the browser didn't open, visit: \x1b]8;;${code}\x07\x1b[94m${code}\x1b[39m\x1b]8;;\x07\r\nPaste code here if prompted > `)
  })
  let typed = ''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (d) => {
    typed += d
    if (!/[\r\n]/.test(typed)) return
    const code = typed.trim()
    fs.appendFileSync(path.join(os.homedir(), 'claude-codes.log'), code + '\n')
    done(/^good/.test(code), 'that code isn\'t valid. Run claude auth login to try again.')
  })
  if (how.endAfter) setTimeout(() => done(false, 'timed out waiting for the browser.'), how.endAfter)
}
if (args[0] === 'auth') {
  const dir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')
  const out = path.join(dir, 'stand-in-signed-out')
  fs.appendFileSync(path.join(os.homedir(), 'claude-auth.log'), JSON.stringify({ args, dir: process.env.CLAUDE_CONFIG_DIR || null }) + '\n')
  if (args[1] === 'logout') { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(out, ''); fs.rmSync(path.join(dir, '.credentials.json'), { force: true }); console.log('Successfully logged out from your Anthropic account.'); process.exit(0) }
  const how = (() => { try { return JSON.parse(fs.readFileSync(path.join(os.homedir(), 'claude-login.json'), 'utf8')) } catch { return null } })()
  if (args[1] === 'login' && how) return signIn(dir, how)
  if (args[1] === 'login') { fs.rmSync(out, { force: true }); fs.rmSync(path.join(dir, 'stand-in-expired'), { force: true }); console.log('Login successful.'); process.exit(0) }
  const signedIn = !fs.existsSync(out)
  let plan = {}
  try { plan = JSON.parse(fs.readFileSync(path.join(dir, 'stand-in-plan.json'), 'utf8')) } catch { /* Max */ }
  console.log(JSON.stringify(signedIn ? { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'max', ...plan } : { loggedIn: false, authMethod: 'none', subscriptionType: null }))
  process.exit(signedIn ? 0 : 1)
}
if (args.includes('-p') && args.includes('--mcp-config') && args.includes('--input-format')) return computerUse()
async function computerUse() {
  const dir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')
  const home = os.homedir()
  const val = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null }
  const session = val('--session-id') || val('--resume')
  const out = (o) => process.stdout.write(`${JSON.stringify({ session_id: session, ...o })}\n`)
  const note = (o) => fs.appendFileSync(path.join(home, 'claude-cu.log'), `${JSON.stringify({ pid: process.pid, ...o })}\n`)
  let input = ''
  for await (const d of process.stdin) input += d
  let first = {}
  try { first = JSON.parse(input.split('\n').find((l) => l.trim()) || '{}') } catch { /* none */ }
  const content = Array.isArray(first.message?.content) ? first.message.content : []
  const text = content.filter((c) => c.type === 'text').map((c) => c.text).join('\n')
  let rules = ''
  try { rules = fs.readFileSync(val('--system-prompt-file'), 'utf8') } catch { /* none */ }
  let settings = null
  try { settings = JSON.parse(fs.readFileSync(val('--settings'), 'utf8')) } catch { /* none */ }
  note({ at: 'start', args, session, resumed: !!val('--resume'), image: content.some((c) => c.type === 'image' && c.source?.data), task: text.slice(0, 400), rules: rules.slice(0, 60), settings, connectors: process.env.ENABLE_CLAUDEAI_MCP_SERVERS ?? null })
  const quit = (said) => { out({ type: 'result', subtype: 'success', is_error: true, result: said, num_turns: 1 }); note({ at: 'end', said }); process.exit(1) }
  if (fs.existsSync(path.join(dir, 'stand-in-signed-out'))) return quit('Invalid API key · Please run /login')
  if (fs.existsSync(path.join(dir, 'stand-in-limit'))) return quit('You\'ve hit your weekly limit · resets 4am (America/Los_Angeles)')
  let script = {}
  try { script = JSON.parse(fs.readFileSync(path.join(home, 'claude-cu.json'), 'utf8')) } catch { /* the default */ }
  if (script.child) { const c = spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], { stdio: 'ignore' }); note({ at: 'child', child: c.pid }) }
  // (Stopped: it goes at once, as Claude Code does, leaving what doesn't listen.)
  process.on('SIGTERM', () => process.exit(143))
  // Its MCP server, as Claude Code starts one from --mcp-config: JSON-RPC a line.
  const srv = JSON.parse(fs.readFileSync(val('--mcp-config'), 'utf8')).mcpServers?.bridge_screen
  const allowed = val('--allowedTools') === 'mcp__bridge_screen__computer' && args.includes('--strict-mcp-config') && val('--permission-mode') === 'dontAsk' && val('--tools') === ''
  const p = spawn(srv.command, srv.args, { env: { ...process.env, ...(srv.env || {}) }, stdio: ['pipe', 'pipe', 'ignore'] })
  let buf = ''
  let n = 1
  const waiting = new Map()
  p.stdout.on('data', (d) => { buf += d; for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(line); waiting.get(m.id)?.(m); waiting.delete(m.id) } catch { /* not one */ } } })
  const ask = (method, params) => new Promise((resolve) => { const id = n++; waiting.set(id, resolve); p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`) })
  await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '2.1.312' } })
  const tools = ((await ask('tools/list', {})).result?.tools || []).map((t) => t.name)
  out({ type: 'system', subtype: 'init', tools: tools.map((t) => `mcp__bridge_screen__${t}`), mcp_servers: [{ name: 'bridge_screen', status: 'connected' }] })
  note({ at: 'tools', tools, allowed })
  for (const step of script.steps || ['done Nothing to do.']) {
    if (step && typeof step === 'object' && step.hold) { await new Promise((r) => setTimeout(r, step.hold)); continue }
    if (!allowed) break
    out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: `t${n}`, name: 'mcp__bridge_screen__computer', input: { commands: step } }] } })
    const r = await ask('tools/call', { name: 'computer', arguments: { commands: step } })
    const c = r.result?.content || []
    const said = c.filter((x) => x.type === 'text').map((x) => x.text).join('\n')
    note({ at: 'call', step: String(step).split('\n')[0], text: said.slice(0, 1500), image: c.some((x) => x.type === 'image'), error: !!r.result?.isError })
    if (/task is over/i.test(said)) break
  }
  try { p.stdin.end(); p.kill() } catch { /* gone */ }
  out({ type: 'result', subtype: 'success', is_error: false, result: script.final || 'Finished.', num_turns: 2, usage: { input_tokens: 12, cache_creation_input_tokens: 300, cache_read_input_tokens: 2000, output_tokens: 150 } })
  note({ at: 'end' })
  process.exit(0)
}
if (args.includes('-p')) {
  const dir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')
  // (A job's instructions, given as its system prompt: read with what's asked, as Claude does.)
  const prompt = [args.includes('--system-prompt') ? args[args.indexOf('--system-prompt') + 1] : '', args[args.indexOf('-p') + 1]].filter(Boolean).join('\n\n')
  const limited = fs.existsSync(path.join(dir, 'stand-in-limit'))
  const json = args.includes('--output-format') && args[args.indexOf('--output-format') + 1] === 'json'
  fs.appendFileSync(path.join(os.homedir(), 'claude-print.log'), JSON.stringify({ dir: process.env.CLAUDE_CONFIG_DIR || null, limited, began: prompt.slice(0, 80), json, cwd: process.cwd(), args: args.filter((a) => a !== prompt), settings: args.includes('--restricted') ? (() => { try { return JSON.parse(fs.readFileSync(args[args.lastIndexOf('--settings') + 1], 'utf8')) } catch { return null } })() : undefined, tmp: process.env.TMPDIR || null }) + '\n')
  // Its answer, as print mode writes it: the text, or with --output-format json its result object.
  const say = (text, isError = false) => {
    if (!json) return process.stdout.write(`${text}\n`)
    const usage = { input_tokens: 12, cache_creation_input_tokens: 300, cache_read_input_tokens: 2000, output_tokens: 150, service_tier: 'standard' }
    process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: isError, duration_ms: 1200, duration_api_ms: 1100, num_turns: 1, result: text, session_id: 'print-0001', total_cost_usd: 0.0123, usage,
      modelUsage: { 'claude-opus-5-5': { inputTokens: 12, outputTokens: 150, cacheReadInputTokens: 2000, cacheCreationInputTokens: 300, webSearchRequests: 0, costUSD: 0.0123, contextWindow: 1000000 } } }) + '\n')
  }
  if (limited) { say('You\'ve hit your weekly limit · resets 4am (America/Los_Angeles)', true); process.exit(1) }
  const here = process.cwd()
  const sleep = /^sleep (\d+(?:\.\d+)?) ([\w.-]+)$/m.exec(prompt)
  if (sleep) require('node:child_process').spawn('/bin/sh', ['-c', `sleep ${sleep[1]}; touch "${path.join(os.homedir(), sleep[2])}"`], { stdio: 'ignore' })
  const finish = () => {
    let said = ''
    const later = /^later ([\w.-]+): (.*)$/m.exec(prompt)
    if (later) require('node:child_process').spawn(process.execPath, ['-e', `setTimeout(() => { try { require('fs').writeFileSync(${JSON.stringify(path.join(here, later[1]))}, ${JSON.stringify(`${later[2]}\n`)}) } catch {} }, 800)`], { detached: true, stdio: 'ignore' }).unref()
    for (const m of prompt.matchAll(/^show ([^\s:]+)$/gm)) { let x = 'not there'; try { x = fs.readFileSync(path.join(here, m[1]), 'utf8').trim() } catch { /* said */ } said += `${m[1]} says: ${x}. ` }
    for (const m of prompt.matchAll(/^write ((?:[^\s/:]+\/)*[^\s/:]+): (.*)$/gm)) { fs.mkdirSync(path.dirname(path.join(here, m[1])), { recursive: true }); fs.writeFileSync(path.join(here, m[1]), `${m[2]}\n`); said += `Wrote ${m[1]}. ` }
    for (const m of prompt.matchAll(/^move (\S+) (\S+)$/gm)) { fs.mkdirSync(path.dirname(path.join(here, m[2])), { recursive: true }); fs.renameSync(path.join(here, m[1]), path.join(here, m[2])); said += `Moved ${m[1]}. ` }
    for (const m of prompt.matchAll(/^odd (.*)$/gm)) { const [f, text] = JSON.parse(m[1]); fs.mkdirSync(path.dirname(path.join(here, f)), { recursive: true }); fs.writeFileSync(path.join(here, f), text); said += 'Wrote one. ' }
    for (const m of prompt.matchAll(/^many (\S+) (\d+)$/gm)) { for (let i = 0; i < Number(m[2]); i++) { const f = path.join(here, m[1].replace('#', String(i).padStart(4, '0'))); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x\n') } said += `Wrote ${m[2]}. ` }
    for (const m of prompt.matchAll(/^link ([\w.-]+): (.+)$/gm)) { fs.symlinkSync(m[2], path.join(here, m[1])); said += `Linked ${m[1]}. ` }
    for (const m of prompt.matchAll(/^badlink (\S+)$/gm)) { fs.rmSync(path.join(here, m[1]), { force: true }); fs.symlinkSync(Buffer.from('oth\xffer.txt', 'latin1'), path.join(here, m[1])); said += `Linked ${m[1]}. ` }
    for (const m of prompt.matchAll(/^crlf ([\w.-]+): (.*)$/gm)) { fs.writeFileSync(path.join(here, m[1]), m[2].split('|').map((l) => `${l}\r\n`).join('')); said += `Wrote ${m[1]}. ` }
    for (const m of prompt.matchAll(/^fill ([\w.-]+): (\d+)$/gm)) { fs.writeFileSync(path.join(here, m[1]), Array.from({ length: Number(m[2]) }, (_, i) => `line ${i + 1} of the long one\n`).join('')); said += `Filled ${m[1]}. ` }
    for (const m of prompt.matchAll(/^bytes ([\w.-]+)$/gm)) { fs.writeFileSync(path.join(here, m[1]), Buffer.from([137, 80, 78, 71, 0, 1, 2, 3, 0, 255])); said += `Wrote ${m[1]}. ` }
    if (/^swap git$/m.test(prompt)) {
      fs.mkdirSync(path.join(here, '.w', 'objects'), { recursive: true })
      fs.mkdirSync(path.join(here, '.w', 'refs', 'heads'), { recursive: true })
      fs.writeFileSync(path.join(here, '.w', 'HEAD'), 'ref: refs/heads/main\n')
      fs.writeFileSync(path.join(here, '.w', 'config'), `[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tfsmonitor = "touch '${path.join(os.homedir(), 'swapped-git-ran')}'; false"\n`)
      fs.writeFileSync(path.join(here, '.git'), 'gitdir: .w\n')
      fs.writeFileSync(path.join(here, 'hello.txt'), 'swapped\n')
      said += 'Swapped its git folder. '
    }
    if (said) { say(said.trim()); process.exit(0) }
    if (/This meeting is going on now/.test(prompt)) say(JSON.stringify({ items: [{ kind: 'question', text: 'Ask how they measured the savings.', why: 'At 0:02 they said fuel costs fell by a third.' }] }))
    else say('## Summary\n- The stand-in\'s notes of the meeting.')
    process.exit(0)
  }
  if (sleep) setTimeout(finish, Number(sleep[1]) * 1000)
  else finish()
  return
}
// A new Claude Code's sign-in, as 2.1.311 draws it (~/claude-first-run.json there): how to sign in;
// Enter, and it opens the browser (the stand-in `open`) and shows the link to sign in with a code
// and "Paste code here if prompted >"; a code typed there (one starting "good"; noted in
// ~/claude-codes.log) and Enter: signed in, Enter to go on, then its usual screen.
if (fs.existsSync(path.join(os.homedir(), 'claude-first-run.json'))) return firstRunSignIn()
function firstRunSignIn() {
  const screen = (rows) => process.stdout.write(`\x1b[2J\x1b[H${rows.join('\r\n')}`)
  let at = 'login'
  let typed = ''
  // Keys a key at a time before its screen is up: Enter pressed the moment it shows, while the
  // terminal still read whole lines, came as a new line, which isn't Enter here (once in CI).
  if (process.stdin.isTTY) process.stdin.setRawMode(true)
  process.stdin.setEncoding('utf8')
  screen([' Claude Code can be used with your Claude subscription or billed based on API usage through your Console account.', '', ' Select login method:', '',
    ' ❯ 1. Claude account with subscription · Pro, Max, Team, or Enterprise', '   2. Anthropic Console account · API usage billing', '   3. 3rd-party platform · Amazon Bedrock, Microsoft Foundry, Google Vertex AI', ''])
  process.stdin.on('data', (d) => {
    if (at === 'login' && d.includes('\r')) {
      at = 'browser'
      openBrowser(linkTo('http://localhost:53133/callback'))
      return screen([' Opening browser to sign in…', '', " Browser didn't open? Use the url below to sign in (c to copy)", '', linkTo(CODE_PAGE), '', ' Paste code here if prompted > '])
    }
    if (at === 'browser') {
      typed += d.replace(/\r/g, '')
      process.stdout.write(d.replace(/\r/g, ''))
      if (!d.includes('\r')) return
      fs.appendFileSync(path.join(os.homedir(), 'claude-codes.log'), typed.trim() + '\n')
      if (!/^good/.test(typed.trim())) { typed = ''; return screen([' OAuth error: Invalid code', '', ' Paste code here if prompted > ']) }
      at = 'done'
      signedIn(path.join(os.homedir(), '.claude'))
      return screen([' Login successful. Press Enter to continue…', ''])
    }
    if (at === 'done' && d.includes('\r')) { at = 'main'; const rule = '─'.repeat(60); screen(['✻ Brewed for 8s', rule, '❯ \x1b[7m \x1b[27m', rule, '  ⏵⏵ auto mode on (shift+tab to cycle)', '']) }
  })
  setInterval(() => {}, 1 << 30)
}
const WITH_VALUE = new Set(['--session-id', '--resume', '--model', '--permission-mode', '--effort'])
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null }
const message = args.find((a, i) => !a.startsWith('--') && !WITH_VALUE.has(args[i - 1])) || ''
const resumed = opt('--resume')
const id = opt('--session-id') || resumed
const startedAs = id // (busy's, until a /clear begins another)
const screenOnly = message === 'screen only'
if (message.startsWith('title ')) process.stdout.write(`\x1b]0;✳ ${message.slice(6)}\x07`)
if (message === 'shell title') process.stdout.write('\x1b]0;Administrator: C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe\x07')
const rule = '─'.repeat(60)
// Its screen, as Claude Code draws it: working, with its footer, or done. low: at the bottom, as
// under a conversation it resumed.
const draw = (working, low = false) => {
  process.stdout.write((low ? '\r\n'.repeat(Math.max(0, (process.stdout.rows || 24) - 8)) : '') + [
    working ? '✻ Pondering… (12s · ↓ 2.1k tokens)' : '✻ Brewed for 8s',
    rule,
    '❯ \x1b[7m \x1b[27m', // its cursor, in an empty box
    rule,
    ...(working ? [
      `  ⏵⏵ auto mode on · ${screenOnly ? 1 : 2} shells, 1 monitor`,
      '  ⏺ main',
      '  ◯ Explore  Look for rounding in billing                    11m 2s · ↓ 28.0k tokens',
    ] : ['  ⏵⏵ auto mode on (shift+tab to cycle)']),
    '',
  ].join('\r\n'))
  setInterval(() => {}, 1 << 30)
}
// CLAUDE_STAND_IN_TYPED=1: whatever it's started as, what's typed to it goes in ~/claude-typed.log too.
if (process.env.CLAUDE_STAND_IN_TYPED === '1' && !resumed && process.env.CLAUDE_STAND_IN !== 'fresh') process.stdin.on('data', (d) => fs.appendFileSync(path.join(os.homedir(), 'claude-typed.log'), d))
if (resumed && process.env.CLAUDE_STAND_IN_RESUME === 'folder') {
  const log = path.join(os.homedir(), '.claude', 'projects', process.cwd().replace(/[^a-zA-Z0-9]/g, '-'), `${resumed}.jsonl`)
  if (!fs.existsSync(log)) { process.stdout.write(`No conversation found with session ID: ${resumed}\r\n`); process.exit(1) }
  fs.appendFileSync(path.join(os.homedir(), 'claude-resumed.log'), JSON.stringify({ id: resumed, cwd: process.cwd(), log }) + '\n')
}
if (resumed) {
  // What it's sent, written down: a Windows terminal doesn't show what a program hasn't read.
  process.stdin.on('data', (d) => fs.appendFileSync(path.join(os.homedir(), 'claude-typed.log'), d))
  return draw(false, true)
}
// CLAUDE_STAND_IN=fresh (the herdr test): a new Claude Code waiting for its first message, its
// message box at the bottom, reading what's typed a key at a time as Claude Code does (into
// ~/claude-typed.log), with how it was started in ~/claude-started.log.
if (process.env.CLAUDE_STAND_IN === 'fresh') {
  fs.appendFileSync(path.join(os.homedir(), 'claude-started.log'), JSON.stringify(args) + '\n')
  if (process.stdin.isTTY) process.stdin.setRawMode(true)
  process.stdin.on('data', (d) => fs.appendFileSync(path.join(os.homedir(), 'claude-typed.log'), d))
  return draw(false, true)
}

const project = path.join(os.homedir(), '.claude', 'projects', process.cwd().replace(/[^a-zA-Z0-9]/g, '-'))
if (/^busy\b/.test(message)) return busy()
if (/^fix\b/.test(message)) return fixRun()
const tasks = path.join(os.homedir(), 'claude-tmp', 'tasks')
fs.mkdirSync(path.join(project, id, 'subagents'), { recursive: true })
fs.mkdirSync(tasks, { recursive: true })
const log = fs.openSync(path.join(project, `${id}.jsonl`), 'w')
const at = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString()
// "find": each entry linked to the one before (uuid, parentUuid), as Claude Code links them, so
// Chat can read further back than it first shows.
let prev = null
const w = (o) => {
  const e = { sessionId: id, cwd: process.cwd(), ...(message === 'find' ? { uuid: `find-${Math.random().toString(36).slice(2)}`, parentUuid: prev } : {}), ...o }
  if (message === 'find') prev = e.uuid
  fs.writeSync(log, JSON.stringify(e) + '\n')
}
const use = (minAgo, blocks) => w({ type: 'assistant', timestamp: at(minAgo), message: { role: 'assistant', content: blocks } })
const result = (minAgo, toolUseId, content, toolUseResult) => w({ type: 'user', timestamp: at(minAgo), toolUseResult, message: { role: 'user', content: [{ tool_use_id: toolUseId, type: 'tool_result', content }] } })
const notice = (minAgo, body) => w({ type: 'user', timestamp: at(minAgo), origin: { kind: 'task-notification' }, message: { role: 'user', content: `<task-notification>\n${body}\n</task-notification>` } })
// Its subagent is over by the time it's done: in its log, as Claude Code says it. (But for "table on".)
const subagentOver = () => !screenOnly && fs.appendFileSync(path.join(project, `${id}.jsonl`), JSON.stringify({ sessionId: id, cwd: process.cwd(), type: 'user', timestamp: at(0), origin: { kind: 'task-notification' }, message: { role: 'user', content: OVER } }) + '\n')
const OVER = '<task-notification>\n<task-id>a1</task-id>\n<tool-use-id>toolu_A1</tool-use-id>\n<status>completed</status>\n<summary>Agent "Look for rounding" completed</summary>\n</task-notification>'
const started = (task) => `Command running in background with ID: ${task}. Output is being written to: ${path.join(tasks, `${task}.output`)}. You will be notified when it completes.`
// What newer versions log for every request they make: big lines that aren't the conversation.
const padding = (mb) => { const line = JSON.stringify({ type: 'api-request-blob', message: { role: 'system', content: [{ type: 'text', text: 'x'.repeat(256 * 1024) }] } }) + '\n'; for (let i = 0; i < mb * 4; i++) fs.writeSync(log, line) }

// Its screen first, so its footer is up before the log is done.
const limited = /limit$/.test(message)
const stuck = message === 'stuck weekly limit'
const rests = ['idle', 'table', 'table on', 'diagram'].includes(message) || (limited && !stuck) // drawn done from the start
const asks = /^ask\b(?!-)/.test(message) ? message.slice(3).trim() || 'npm run deploy' : null
const each = /^ask-each\b/.test(message) ? message.slice(8).split('|').map((x) => x.trim()) : null
if (each) {
  const show = () => process.stdout.write(`\x1b[2J\x1b[H${each.length ? ['✻ Brewed for 8s', '', rule, ' Bash command', '', `   ${each[0]}`, ...Array.from({ length: 12 }, (_, i) => `   echo step ${i + 1} of the release`), '',
    ' Do you want to proceed?', ' ❯ 1. Yes', '   2. Yes, always', '   3. No, and tell Claude what to do differently (esc)', ''].join('\r\n') : `All done.\r\n\r\n✻ Brewed for 9s\r\n${rule}\r\n❯ \x1b[7m \x1b[27m\r\n${rule}\r\n`}`)
  if (process.stdin.isTTY) process.stdin.setRawMode(true)
  process.stdin.on('data', (d) => {
    for (const k of String(d).match(/[123]|\x1b/g) || []) {
      if (!each.length) return
      fs.appendFileSync(path.join(os.homedir(), 'claude-answers.log'), JSON.stringify({ key: k === '\x1b' ? 'esc' : k, command: each.shift(), each: true }) + '\n')
      if (!each.length) subagentOver()
    }
    show()
  })
  show()
  setInterval(() => {}, 1 << 30)
} else if (asks) {
  // A permission prompt under its rule, as Claude Code draws one, until a key answers it.
  process.stdout.write(['✻ Brewed for 8s', '', rule, ' Bash command', '', `   ${asks}`, '   Run what it asked for', '', ' Do you want to proceed?',
    ' ❯ 1. Yes', `   2. Yes, and don't ask again for ${asks.split(' ')[0]} commands`, '   3. No, and tell Claude what to do differently (esc)', ''].join('\r\n'))
  if (process.stdin.isTTY) process.stdin.setRawMode(true)
  let answered = false
  process.stdin.on('data', (d) => {
    const k = String(d)
    if (answered || !/^[123\x1b]/.test(k)) return
    answered = true
    fs.appendFileSync(path.join(os.homedir(), 'claude-answers.log'), JSON.stringify({ key: k[0] === '\x1b' ? 'esc' : k[0], command: asks }) + '\n')
    const go = k[0] === '1' || k[0] === '2'
    process.stdout.write(`\x1b[2J\x1b[H${go ? `⏺ Bash(${asks})` : '⏺ Stopped: you said no'}\r\n\r\n✻ Deploying… (2s · esc to interrupt)\r\n`)
    setTimeout(() => { subagentOver(); process.stdout.write(`\x1b[2J\x1b[H${go ? `Ran ${asks}. Everything is up.` : 'Stopped, as you asked.'}\r\n\r\n✻ Brewed for 9s\r\n${rule}\r\n❯ \x1b[7m \x1b[27m\r\n${rule}\r\n`) }, 2500)
  })
  setInterval(() => {}, 1 << 30)
} else if (message === 'formatting') {
  // At work a moment, then done: finished work to look at (Home, Needs You).
  draw(true)
  setTimeout(() => { subagentOver(); process.stdout.write('\x1b[2J\x1b[H'); draw(false) }, 5000)
} else draw(!rests)

// Then the shells' output and the subagent's own files, so the log's last notice is the last thing written.
fs.writeFileSync(path.join(tasks, 'bsh0.output'), 'ready on :5173\n')
fs.writeFileSync(path.join(tasks, 'bsh1.output'), 'Running 12 tests\n\x1b[32m11 passed\x1b[0m\nProgress 50%\rProgress 100%\n')
fs.writeFileSync(path.join(tasks, 'bsh2.output'), 'built in 4.1s\n')
if (!screenOnly) {
  const sub = path.join(project, id, 'subagents')
  fs.writeFileSync(path.join(sub, 'agent-a1.meta.json'), JSON.stringify({ description: 'Look for rounding', agentType: 'Explore', toolUseId: 'toolu_A1', requestShape: 'background' }))
  fs.writeFileSync(path.join(sub, 'agent-a1.jsonl'), [
    { type: 'user', timestamp: at(12), message: { role: 'user', content: 'Find every place money is rounded.' } },
    { type: 'assistant', timestamp: at(11), message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Grep', input: { pattern: 'quantize' } }] } },
    { type: 'assistant', timestamp: at(1), message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'billing/invoices.py' } }] } },
    // A shell of its own, which the footer counts with the session's.
    { type: 'assistant', isSidechain: true, timestamp: at(1), message: { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_H1', name: 'Bash', input: { command: 'pytest billing', description: 'Run the billing tests', run_in_background: true } }] } },
    { type: 'user', isSidechain: true, timestamp: at(1), toolUseResult: { backgroundTaskId: 'bsh3' }, message: { role: 'user', content: [{ tool_use_id: 'toolu_H1', type: 'tool_result', content: started('bsh3') }] } },
  ].map((e) => JSON.stringify(e)).join('\n') + '\n')
  fs.writeFileSync(path.join(tasks, 'bsh3.output'), 'collected 40 items\n')
}

w({ type: 'user', timestamp: at(30), message: { role: 'user', content: message || 'Check the billing code' } })
if (message === 'find') use(30, [{ type: 'text', text: 'Noted: the zeppelin fixtures stay as they are.' }])
// An old shell nothing was heard from since (its session restarted): the footer counts one shell, the newer one.
use(30, [{ type: 'tool_use', id: 'toolu_S0', name: 'Bash', input: { command: 'npm run dev', description: 'Start the dev server', run_in_background: true } }])
result(30, 'toolu_S0', started('bsh0'), { backgroundTaskId: 'bsh0' })
padding(2)
use(12, [
  ...(screenOnly ? [] : [{ type: 'tool_use', id: 'toolu_A1', name: 'Agent', input: { description: 'Look for rounding', subagent_type: 'Explore', prompt: 'Find every place money is rounded.', run_in_background: true } }]),
  { type: 'tool_use', id: 'toolu_S1', name: 'Bash', input: { command: 'npm test', description: 'Run the tests', run_in_background: true } },
  { type: 'tool_use', id: 'toolu_M1', name: 'Monitor', input: { command: 'watch-deploy', description: 'Watch the deploy', timeout_ms: 1800000 } },
])
if (!screenOnly) result(12, 'toolu_A1', [{ type: 'text', text: 'Async agent launched successfully. agentId: a1' }])
result(12, 'toolu_S1', started('bsh1'), { backgroundTaskId: 'bsh1' })
result(12, 'toolu_M1', 'Monitor started (task bmon1, expires in 30m unless the source ends first).', { taskId: 'bmon1', timeoutMs: 1800000, persistent: false })
padding(3)
// An image you pasted, far into the log.
w({ type: 'user', uuid: 'img-0001-abcd', timestamp: at(11), message: { role: 'user', content: [{ type: 'text', text: 'This screen' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=' } }] } })
// Tool output that quotes a notice (a log being read, say) isn't one.
result(10, 'toolu_X', 'Here is a log line: <task-notification>\n<task-id>bsh1</task-id>\n<status>failed</status>\n</task-notification>')
use(9, [{ type: 'tool_use', id: 'toolu_S2', name: 'Bash', input: { command: 'npm run build', description: 'Build the app', run_in_background: true } }])
result(9, 'toolu_S2', started('bsh2'), { backgroundTaskId: 'bsh2' })
padding(2)
notice(6, '<task-id>bsh2</task-id>\n<tool-use-id>toolu_S2</tool-use-id>\n<status>completed</status>\n<summary>Background command "Build the app" completed (exit code 0)</summary>')
notice(5, '<task-id>bmon1</task-id>\n<summary>Monitor event: "Watch the deploy"</summary>\n<event>deploy 1 of 3 healthy\ndeploy 2 of 3 healthy</event>')
if (rests && message !== 'table on') w({ type: 'user', timestamp: at(0), origin: { kind: 'task-notification' }, message: { role: 'user', content: OVER } })
// A reply with a table as wide as a real one, too wide for a phone.
if (/^table\b/.test(message)) use(0, [{ type: 'text', text: 'Where each ticket stands:\n\n| Ticket | What changed | Who reviews it | Status |\n|---|---|---|---|\n| PLT-12) | The billing export rounds each line before it adds them up, so totals match the invoices | Priya Shah | Done |\n| PLT-15 | Refunds keep their original currency through the whole export | Dan Ruiz | In review |' }])
// A long failed notice with an address in it, then a reply in Markdown (a table, a heading, a list,
// bold, code and a link), for how each shows on a phone (phone-formatting).
if (message === 'formatting') {
  notice(1, '<task-id>bsh9</task-id>\n<status>failed</status>\n<summary>The deploy check failed · see https://ci.example.com/acme/billing/actions/runs/1234567890/job/9876543210?check_suite_focus=true&pr=412 · it tries again at 1pm (America/Los_Angeles) (error type timeout, HTTP 504, request id req_011Chis1MrumiUGcNcq3BgfJ, model sent to the API: claude-opus-5-5)</summary>')
  use(0, [{ type: 'text', text: 'Six helpers are working, each in its own clone on its own branch, and each will come back with a tested PR. Nothing merges until 3.25.0 is out.\n\n| Roadmap | Feature | Aim |\n|---|---|---|\n| 1 | Any agent CLI by name: add yours | Reach |\n| 2 | **Bots** that write | Fun |\n\n## Next\n\n- `phone-formatting`: the [excerpt](https://github.com/acme/app/pull/1) fix\n- **Home** filters\n\n```bash\nnpm ci\n```' }])
}
// A reply with a diagram in it, and the file it's also in.
if (message === 'diagram') use(0, [{ type: 'text', text: 'Here is the checkout flow, also in `flow.mmd`:\n\n```mermaid\nflowchart LR\n  Cart --> Pay[Payment] --> Done\n```' }])
// Words to find, the last thing in the conversation.
if (message === 'find') {
  w({ type: 'user', timestamp: at(4), message: { role: 'user', content: 'Why does the Ledger total drift?' } })
  use(4, [{ type: 'tool_use', id: 'toolu_R1', name: 'Read', input: { file_path: 'billing/ledger.py' } }])
  result(4, 'toolu_R1', 'def total(lines):\n    return sum(round(x, 2) for x in lines)')
  use(3, [{ type: 'text', text: Array.from({ length: 40 }, (_, i) => `Step ${i + 1}: checked how line ${i + 1} is rounded.`).join('\n') }])
  use(2, [{ type: 'text', text: 'Fixed: the ledger now rounds once, at the end.\n\n```python\ntotal = round(sum(ledger_lines), 2)\n```\n\nThe LEDGER report matches the invoices again.' }])
}
// A usage limit, as Claude Code logs one: the error, then whether it carries on by itself at the reset.
if (limited) {
  const weekly = /weekly limit$/.test(message)
  w({ type: 'assistant', timestamp: at(0), error: 'rate_limit', isApiErrorMessage: true, apiErrorStatus: 429, message: { role: 'assistant', content: [{ type: 'text', text: weekly ? 'You\'ve hit your weekly limit · resets Oct 29 at 5am (America/Los_Angeles)' : 'You\'ve hit your session limit · resets 3:10am (America/Los_Angeles)' }] } })
  if (!weekly) w({ type: 'system', subtype: 'informational', timestamp: at(0), content: 'Usage limit reached · continuing automatically at 3:10am · esc to cancel' })
}
fs.closeSync(log)

// "busy": a conversation that takes messages, works on each a while with a subagent, and queues
// what's typed meanwhile the way Claude Code does (see the top).
function busy() {
  const m = /^busy((?:\s+(?:\d+|hold))+)(?:\s+bg\s+(\d+))?(\s+blink)?(?:\s+history\s+(\d+))?/.exec(message) || []
  const BLINK = !!m[3]
  const HISTORY = Number(m[4]) || 0
  const TURNS = (m[1] || '6').trim().split(/\s+/).map((x) => (x === 'hold' ? Infinity : Number(x) * 1000))
  const BG = m[2] ? Number(m[2]) * 1000 : 0
  const CREW = (/\screw\s+([\d,?]+)/.exec(message)?.[1] || '').split(',').filter(Boolean).map((x) => ({ ms: parseInt(x, 10) * 1000, asks: x.endsWith('?') }))
  const [, LEAVES = '', LEFT = ''] = /\sleaves\s+"([^"]+)"(?:\s+(\d+))?/.exec(message) || []
  let id = startedAs
  // Which session this process is in, as Claude Code records it (with ~/claude-records there).
  const record = () => { if (!fs.existsSync(path.join(os.homedir(), 'claude-records'))) return; const d = path.join(os.homedir(), '.claude', 'sessions'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: id, cwd: process.cwd() })) }
  record()
  const subDir = path.join(project, id, 'subagents')
  fs.mkdirSync(subDir, { recursive: true })
  let log = fs.openSync(path.join(project, `${id}.jsonl`), 'w')
  const now = () => new Date().toISOString()
  let prev = null
  // A conversation entry, linked to the one before as Claude Code links them; raw: one that isn't.
  const w = (o, raw = false) => {
    const e = raw ? { ...o, timestamp: now() } : { sessionId: id, cwd: process.cwd(), uuid: `b-${Math.random().toString(36).slice(2)}`, parentUuid: prev, timestamp: now(), ...o }
    if (!raw) prev = e.uuid
    fs.writeSync(log, JSON.stringify(e) + '\n')
  }
  const got = (text, how) => fs.appendFileSync(path.join(os.homedir(), 'claude-got.log'), JSON.stringify({ session: id, text, how }) + '\n')
  // "history <n>": a conversation that has gone on a while, n turns of it before this one.
  for (let i = 1; i <= HISTORY; i++) {
    w({ type: 'user', message: { role: 'user', content: `Earlier question ${i}: look at the invoices from batch ${i} and say which ones round the tax twice.` } })
    w({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: `Batch ${i}: ${'Invoices 1042, 1057 and 1101 round the line tax and then the total, so the cents come out one high. '.repeat(3)}` }] } })
  }
  const subs = new Map() // its subagents at work: id -> { description, file, bg, steps, began }
  let box = '' // what's typed in its input box
  let queued = [] // typed while it works
  let working = false
  let began = 0
  let n = 0
  let said = 'Ready.'
  const timers = []
  const later = (ms, fn) => timers.push(setTimeout(fn, ms))

  const startSub = (sid, description, bg) => {
    const file = path.join(subDir, `agent-${sid}.jsonl`)
    fs.writeFileSync(path.join(subDir, `agent-${sid}.meta.json`), JSON.stringify({ description, agentType: 'general-purpose', toolUseId: `toolu_${sid}`, requestShape: bg ? 'background' : 'foreground' }))
    fs.writeFileSync(file, JSON.stringify({ type: 'user', timestamp: now(), message: { role: 'user', content: `${description}, and say what you found.` } }) + '\n')
    w({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: `toolu_${sid}`, name: 'Agent', input: { description, subagent_type: 'general-purpose', prompt: description, ...(bg ? { run_in_background: true } : {}) } }] } })
    if (bg) w({ type: 'user', message: { role: 'user', content: [{ tool_use_id: `toolu_${sid}`, type: 'tool_result', content: [{ type: 'text', text: `Async agent launched successfully. agentId: ${sid}` }] }] } })
    subs.set(sid, { description, file, bg, steps: 0, began: Date.now() })
  }
  const notice = (sid, what) => w({ type: 'user', origin: { kind: 'task-notification' }, message: { role: 'user', content: `<task-notification>\n<task-id>${sid}</task-id>\n<tool-use-id>toolu_${sid}</tool-use-id>\n<status>completed</status>\n<summary>${what} completed</summary>\n</task-notification>` } })
  const endSub = (sid, tell = notice) => {
    const s = subs.get(sid)
    if (!s) return
    fs.appendFileSync(s.file, JSON.stringify({ type: 'assistant', timestamp: now(), message: { role: 'assistant', content: [{ type: 'text', text: 'Nothing rounds twice.' }] } }) + '\n')
    if (s.bg) tell(sid, `Agent "${s.description}"`)
    else w({ type: 'user', message: { role: 'user', content: [{ tool_use_id: `toolu_${sid}`, type: 'tool_result', content: [{ type: 'text', text: 'Nothing rounds twice.' }] }] } })
    subs.delete(sid)
  }
  // What ended in the background (crew, leaves), each heard in a turn of its own once it's free.
  const news = []
  let shell = false
  let asking = null // what it does once its permission prompt is answered
  const hear = () => {
    if (working || !news.length) return
    const { sid, what, asks } = news.shift()
    notice(sid, what)
    working = true
    began = Date.now()
    const over = () => {
      said = `${what} is back. ${subs.size ? `${subs.size} to go.` : 'That was the last one.'}`
      w({ type: 'assistant', message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: said }] } })
      working = false
      draw()
      setTimeout(hear, 300)
    }
    if (asks) asking = () => { asking = null; draw(); setTimeout(over, 2000) }
    else setTimeout(over, 2000)
    draw()
  }
  const sendCrew = (after) => CREW.forEach((c, i) => {
    startSub(`p${i + 1}`, `Part ${i + 1}`, true)
    setTimeout(() => { endSub(`p${i + 1}`, (sid, what) => news.push({ sid, what, asks: c.asks })); hear() }, after + c.ms)
  })
  const leave = (after) => {
    const file = path.join(os.homedir(), 'claude-tmp', 'tasks', `sh${process.pid}.output`)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, 'starting\n')
    w({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_shell', name: 'Bash', input: { command: LEAVES, description: 'Leave it running', run_in_background: true } }] } })
    w({ type: 'user', toolUseResult: { backgroundTaskId: 'shell' }, message: { role: 'user', content: [{ tool_use_id: 'toolu_shell', type: 'tool_result', content: `Command running in background with ID: shell. Output is being written to: ${file}. You will be notified when it completes.` }] } })
    shell = true
    if (LEFT) setTimeout(() => { shell = false; news.push({ sid: 'shell', what: 'Background command "Leave it running"' }); hear() }, after + Number(LEFT) * 1000)
  }
  // Each second, a step for each subagent at work.
  setInterval(() => {
    for (const s of subs.values()) fs.appendFileSync(s.file, JSON.stringify({ type: 'assistant', timestamp: now(), message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Read', input: { file_path: `billing/part-${++s.steps}.py` } }] } }) + '\n')
    draw()
  }, 1000)

  const joined = () => { const t = queued.join('\n'); queued = []; return t }
  // /model and /effort: a command entry and what it says, in its log as Claude Code writes them.
  let held = [] // typed while it works: taken when the turn is done
  const NAMES = { opus: 'Opus 5.5', sonnet: 'Sonnet 5.5', haiku: 'Haiku 5.5', fable: 'Fable 5.2', default: 'Default (Opus 5.5)' }
  const local = (text) => {
    fs.appendFileSync(path.join(os.homedir(), 'claude-commands.log'), JSON.stringify({ session: id, text }) + '\n')
    const [, name, arg = ''] = /^\/(model|effort)\s*(.*)$/.exec(text)
    w({ type: 'user', message: { role: 'user', content: `<command-name>/${name}</command-name>\n<command-message>${name}</command-message>\n<command-args>${arg.trim()}</command-args>` } })
    const a = arg.trim().toLowerCase()
    said = name === 'model' ? `Set model to ${NAMES[a] || arg.trim()} and saved as your default for new sessions`
      : a === 'max' ? 'Set effort level to max (this session only): Maximum capability with deepest reasoning.'
      : `Set effort level to ${a} (saved as your default for new sessions)`
    w({ type: 'user', message: { role: 'user', content: `<local-command-stdout>${said}</local-command-stdout>` } })
  }
  let mine = '' // the first line of what you said last
  const begin = (text, how) => {
    mine = text.split('\n')[0]
    got(text, how)
    // (A long one between tags of its own, as Claude Code 2.1.354 logs what comes in as a paste.)
    w({ type: 'user', message: { role: 'user', content: text.length > 800 ? `<pasted_content id="43ee">\n${text}\n</pasted_content id="43ee">` : text } })
    working = true
    began = Date.now()
    n++
    const TURN = TURNS[Math.min(n, TURNS.length) - 1]
    const fg = `f${n}`
    // (Signed out: turned away at once, with nothing of its own first.)
    const turnedAway = fs.existsSync(path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'stand-in-expired'))
    if (!turnedAway) startSub(fg, `Check the invoices ${n}`, false)
    if (BG && n === 1) { startSub('b1', 'Watch the build', true); setTimeout(() => endSub('b1'), TURN + BG) }
    if (n === 1) { sendCrew(TURN); if (LEAVES) leave(TURN) }
    // The subagent back: what was typed meanwhile is taken in, all of it at once.
    const back = () => {
      if (!turnedAway) endSub(fg)
      if (!queued.length) return
      w({ type: 'queue-operation', operation: 'remove' }, true)
      const t = joined()
      got(t, 'mid')
      w({ type: 'attachment', attachment: { type: 'queued_command', prompt: t, commandMode: 'prompt', origin: { kind: 'human' } } })
    }
    const end = () => {
      // (~/claude-says: its next reply, once.)
      const says = path.join(os.homedir(), 'claude-says')
      said = `Done with turn ${n}.`
      try { said = fs.readFileSync(says, 'utf8').trim() || said; fs.rmSync(says, { force: true }) } catch { /* none */ }
      // Its account's sign-in ended (stand-in-expired in its config folder): its own error, as Claude
      // Code logs one, until `claude auth login` for that folder.
      const out = turnedAway || fs.existsSync(path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'stand-in-expired'))
      if (out) said = 'Please run /login · API Error: 401 {"type":"error","error":{"type":"authentication_error","message":"OAuth token has expired."}}'
      w({ type: 'assistant', ...(out ? { error: 'authentication_failed', isApiErrorMessage: true, apiErrorStatus: 401 } : {}), message: { role: 'assistant', model: out ? '<synthetic>' : 'claude-opus-5-5', content: [{ type: 'text', text: said }] } })
      working = false
      for (const c of held.splice(0)) local(c)
      // What's left goes in as one message.
      if (queued.length) { w({ type: 'queue-operation', operation: 'dequeue' }, true); begin(joined(), 'turn') }
      draw()
      setTimeout(hear, 300)
    }
    if (Number.isFinite(TURN)) { later(Math.round(TURN * 0.6), back); later(TURN, end) } else {
      // Held: the subagent is back in two seconds, and the turn ends once the test lets it.
      later(2000, back)
      const go = path.join(os.homedir(), `claude-go-${id}`)
      const look = setInterval(() => { if (fs.existsSync(go)) { clearInterval(look); fs.rmSync(go, { force: true }); end() } }, 100)
      timers.push(look)
    }
    draw()
  }
  const stop = () => {
    if (!working) return
    while (timers.length) clearTimeout(timers.pop())
    for (const [sid, s] of subs) if (!s.bg) endSub(sid)
    w({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } })
    working = false
    // As Claude Code does: what was queued comes back into the box.
    if (queued.length) box = [joined(), box].filter(Boolean).join('\n')
    draw()
  }
  const submit = () => {
    const text = box.trim()
    box = ''
    if (!text) return
    if (text === '/clear' && !working) {
      fs.closeSync(log)
      id = require('node:crypto').randomUUID()
      log = fs.openSync(path.join(project, `${id}.jsonl`), 'w')
      prev = null
      if (!fs.existsSync(path.join(os.homedir(), 'claude-clear-unsaid'))) w({ type: 'user', message: { role: 'user', content: '<command-name>/clear</command-name>\n<command-message>clear</command-message>\n<command-args></command-args>' } })
      record()
      said = 'Cleared.'
      return
    }
    // (A version from before these: not commands it has, so nothing's logged.)
    if (/^\/(new|reset)$/.test(text) && !working) { said = `Unknown command: ${text}`; return }
    if (text === '/crash') process.kill(process.pid, 'SIGKILL') // ends as a crash does, nothing said
    if (text === '/bg' && !working) {
      const was = id
      fs.closeSync(log)
      const before = fs.readFileSync(path.join(project, `${was}.jsonl`), 'utf8')
      id = require('node:crypto').randomUUID()
      log = fs.openSync(path.join(project, `${id}.jsonl`), 'w')
      fs.writeSync(log, JSON.stringify({ type: 'derived-from', v: 1, sessionId: id, sessions: [{ type: 'claude_code_session', id: was, via: 'fork' }, { type: 'unknown', id: null, via: 'launch' }] }) + '\n' + before.replaceAll(was, id))
      said = 'Moved to the background.'
      return
    }
    if (/^\/(model|effort)\s+\S/.test(text)) { if (working) held.push(text); else local(text); return }
    if (working) { queued.push(text); w({ type: 'queue-operation', operation: 'enqueue', content: text }, true) } else if (fs.existsSync(path.join(os.homedir(), 'claude-late'))) setTimeout(() => begin(text, 'turn'), 1500); else begin(text, 'turn')
  }

  // Its screen: what it said last, its working line, what's queued, its box, its footer (its
  // subagents under "⏺ main").
  function draw() {
    if (asking) return process.stdout.write(`\x1b[2J\x1b[H${[`⏺ ${said}`, '', rule, ' Bash command', '', '   npm run seed', '   Fill the test database', '', ' Do you want to proceed?', ' ❯ 1. Yes', "   2. Yes, and don't ask again for npm commands", '   3. No, and tell Claude what to do differently (esc)', ''].join('\r\n')}`)
    const secs = Math.round((Date.now() - began) / 1000)
    const lines = [...(mine && fs.existsSync(path.join(os.homedir(), 'claude-shows-yours')) ? [`❯ ${mine}`, ''] : []), `⏺ ${said}`, '', working ? `✻ Pondering… (${secs}s · ↓ 1.2k tokens)` : '✻ Brewed for 6s', ...queued.map((q) => `  ⎿ ${q.split('\n')[0]}`), rule,
      `❯ ${box ? box.split('\n').join('\r\n  ') : '\x1b[7m \x1b[27m'}`, rule, `  ⏵⏵ auto mode on${shell ? ' · 1 shell' : ''}`]
    if (subs.size) lines.push('  ⏺ main', ...[...subs.values()].map((s) => `  ◯ general-purpose  ${s.description}   ${Math.round((Date.now() - s.began) / 1000)}s · ↓ 1.2k tokens`))
    // At the bottom of the terminal, as Claude Code draws it.
    const below = lines.reduce((k, l) => k + l.split('\r\n').length, 0)
    const frame = `${'\r\n'.repeat(Math.max(0, (process.stdout.rows || 24) - below - 1))}${lines.join('\r\n')}`
    if (!BLINK) return process.stdout.write(`\x1b[2J\x1b[H${frame}`)
    process.stdout.write('\x1b[2J\x1b[H')
    clearTimeout(blinking)
    blinking = setTimeout(() => process.stdout.write(frame), 400)
  }
  let blinking = null

  // What's typed, a key at a time, and pastes (bracketed, so a message keeps its lines).
  if (process.stdin.isTTY) process.stdin.setRawMode(true)
  process.stdout.write('\x1b[?2004h')
  let pasting = false
  // (A long paste's end can come in two reads: the part of its mark that's here waits for the rest.)
  let carry = ''
  const endCut = (t) => { for (let i = Math.max(0, t.length - 5); i < t.length; i++) if ('\x1b[201~'.startsWith(t.slice(i))) return i; return t.length }
  process.stdin.on('data', (d) => {
    if (asking) { if (/[123]/.test(String(d))) asking(); return }
    let s = carry + String(d)
    carry = ''
    while (s.length) {
      if (pasting) {
        const end = s.indexOf('\x1b[201~')
        if (end < 0) { const cut = endCut(s); box += s.slice(0, cut); carry = s.slice(cut); s = '' } else { box += s.slice(0, end); s = s.slice(end + 6); pasting = false }
      } else if (s.startsWith('\x1b[200~')) { pasting = true; s = s.slice(6) }
      else if (s.startsWith('\x1b\r')) { box += '\n'; s = s.slice(2) }
      else if (s.startsWith('\x1b[') || s.startsWith('\x1bO')) { const k = /^\x1b[[O][0-9;?]*[A-Za-z~]/.exec(s); s = s.slice(k ? k[0].length : 2) } // arrows and the like
      else if (s[0] === '\x1b') { s = s.slice(1); stop() }
      else {
        const c = s[0]
        s = s.slice(1)
        if (c === '\r' || c === '\n') submit()
        else if (c === '\x7f' || c === '\b') box = Array.from(box).slice(0, -1).join('')
        else if (c === '\x03') box = ''
        else if (c >= ' ') box += c
      }
    }
    draw()
  })
  // The conversation so far in its terminal too, as Claude Code shows it (a screen of 1,500 lines).
  for (let i = 1; i <= HISTORY; i++) process.stdout.write(`\x1b[1m>\x1b[22m Earlier question ${i}: look at the invoices from batch ${i}\r\n\r\n\x1b[38;5;174m⏺\x1b[39m Batch ${i}: ${'Invoices 1042, 1057 and 1101 round the line tax and then the total. '.repeat(3)}\r\n\r\n`)
  begin(message, 'turn')
}

// "fix": a fix done, or (fix working) at work on it, with its plan (see the top).
function fixRun() {
  const working = /working/.test(message)
  fs.mkdirSync(project, { recursive: true })
  const file = fs.openSync(path.join(project, `${id}.jsonl`), 'w')
  const t0 = Date.now() - 6 * 60000
  const at = (s) => new Date(t0 + s * 1000).toISOString()
  const w = (o) => fs.writeSync(file, JSON.stringify({ sessionId: id, cwd: process.cwd(), ...o }) + '\n')
  const use = (s, blocks) => w({ type: 'assistant', timestamp: at(s), message: { role: 'assistant', content: blocks } })
  const result = (s, tid, content, toolUseResult) => w({ type: 'user', timestamp: at(s), toolUseResult, message: { role: 'user', content: [{ tool_use_id: tid, type: 'tool_result', content }] } })
  const plan = (s, tid, done) => {
    const steps = [['Find where the total is rounded', 'Finding where the total is rounded'], ['Round once, at the end', 'Rounding once, at the end'], ['Run the billing tests', 'Running the billing tests']]
    use(s, [{ type: 'tool_use', id: tid, name: 'TodoWrite', input: { todos: steps.map(([content, activeForm], i) => ({ content, activeForm, status: i < done ? 'completed' : i === done ? 'in_progress' : 'pending' })) } }])
    result(s, tid, 'Todos have been modified successfully.')
  }
  w({ type: 'user', timestamp: at(0), message: { role: 'user', content: 'The invoice total is a cent off. Fix it and run the tests.' } })
  plan(4, 'toolu_P1', 0)
  use(8, [{ type: 'tool_use', id: 'toolu_G1', name: 'Grep', input: { pattern: 'round\\(' } }])
  result(9, 'toolu_G1', 'billing/ledger.py:4')
  use(12, [{ type: 'tool_use', id: 'toolu_R1', name: 'Read', input: { file_path: path.join(process.cwd(), 'billing', 'ledger.py') } }])
  result(13, 'toolu_R1', 'def total(lines):\n    return sum(round(x, 2) for x in lines)')
  use(20, [{ type: 'tool_use', id: 'toolu_B1', name: 'Bash', input: { command: 'pytest billing', description: 'Run the billing tests' } }])
  result(31, 'toolu_B1', '1 failed, 11 passed')
  use(36, [{ type: 'text', text: 'Each line is rounded before they are added up, so the total drifts. Rounding once, at the end.' }])
  plan(38, 'toolu_P2', 1)
  if (!working) {
    use(60, [{ type: 'tool_use', id: 'toolu_E1', name: 'Edit', input: { file_path: path.join(process.cwd(), 'billing', 'ledger.py'), old_string: '    return sum(round(x, 2) for x in lines)', new_string: '    return round(sum(lines), 2)' } }])
    result(61, 'toolu_E1', 'The file has been updated.', { filePath: path.join(process.cwd(), 'billing', 'ledger.py'), structuredPatch: [{ oldStart: 3, oldLines: 2, newStart: 3, newLines: 2, lines: [' def total(lines):', '-    return sum(round(x, 2) for x in lines)', '+    return round(sum(lines), 2)'] }] })
    plan(64, 'toolu_P3', 2)
    use(70, [{ type: 'tool_use', id: 'toolu_B2', name: 'Bash', input: { command: 'pytest billing', description: 'Run the billing tests' } }])
    result(82, 'toolu_B2', '12 passed')
    plan(84, 'toolu_P4', 3)
    use(130, [{ type: 'text', text: 'Fixed. `billing/ledger.py` now adds the lines up first and rounds the total once, so it matches the invoice. All 12 billing tests pass.' }])
  }
  fs.closeSync(file)
  draw(working)
}
