// Stand-in for the agent CLIs that have no stand-in of their own (Antigravity CLI, Gemini CLI, Qwen
// Code, Copilot CLI, Cursor Agent, OpenCode, Amp, Goose, Crush, Grok Build, another maker's Grok
// CLI (grok-cli.cjs), Aider, Muse, Kiro CLI, Kimi
// Code, Auggie, Droid, Mistral Vibe, and one of your own), put on PATH under each one's program
// name: which it is comes from its file's name (agy.cjs; cursor-agent.cjs is Cursor Agent, any name
// it doesn't know is one of your own). Each takes keys and draws its screen as that CLI does where
// it matters to Bridge AI (PROFILES, from each one's docs and source as server/agents.js cites them):
//   its screen   what you sent ("> …") and what it said ("✦ …" or "● …"), its working line while it
//                works (with "esc to cancel" or "esc to interrupt"), its input box and the hints
//                under it. Antigravity CLI: "esc to cancel" over its box while a turn runs, its
//                status line ("Thinking... 3s"), "? for shortcuts" under it when it's idle, and its
//                permission prompt as 1.5 draws it (its issue 1492: "Requesting permission for:",
//                the command, "Run this command?", four numbered answers, the pointer on the first,
//                "↑/↓ Navigate · tab Amend", "esc to cancel"): 1, 2 or 3 runs it, 4 or Esc doesn't;
//                the arrows move the pointer and Enter picks it; Tab on "No, cancel" takes words to
//                say instead, and Enter turns it down with them ("amended" in tui-events.log)
//                Grok Build: its line over its box, a spinner and what it's at with [stop] at the
//                end while it works, a diamond there while it waits on you; its permission prompt
//                in its box's place ("Allow command?", three numbered answers, its keys under them:
//                its source, views/turn_status.rs and views/permission_view.rs)
//                And, before any of that, whether you trust a folder with an AGENTS.md in it (a menu
//                of two, y and n at the ends of its rows: views/welcome/mod.rs), once a folder
//   keys         it turns bracketed paste on and takes a paste as one; an Enter that comes too soon
//                after a paste is a new line (Gemini CLI's 40 ms, Antigravity CLI's 150 ms here) or
//                is lost (Qwen Code's 500 ms, OpenCode's and Crush's 250 ms: a paste that hasn't
//                landed); Alt+Enter a new line; Backspace; Esc stops a turn ("Request cancelled"),
//                as most do; Copilot CLI, OpenCode, Amp and Crush stop it only on a second Esc within
//                2 s ('esc2'), Cursor Agent, Droid, Aider, Goose and Grok Build only on Ctrl+C ('ctrlc'), and
//                Goose's Ctrl+C on an empty line, not working, ends it (agents.js stop); Amp's
//                Ctrl+S and Crush's Ctrl+L open its model list (pickModel)
//   while it works  what's sent waits in its own queue and goes when the turn ends ('queue': Gemini
//                CLI, Antigravity CLI ("▸ … (alt+m to send immediately)"), Kimi Code, Grok Build), or is taken
//                in at its next step ('steer': Qwen Code, Copilot CLI, OpenCode, Amp, Crush, Kiro
//                CLI, Auggie): the turn goes on either way. The others ('interrupt') stop the turn
//                and take the new one instead, losing the work: what Bridge AI must never cause
//   its logs     the ones whose logs Bridge AI reads write them where and as each does (server/
//                otherlogs.js), as their current versions do: Gemini CLI's chats (0.72: its folder's
//                context first, as your words; what you typed beside what it sent; $set lines),
//                Qwen Code's projects (0.29: what you typed in systemPayload, a snapshot of its own
//                after each reply, last in the file but not in the conversation), Copilot CLI's
//                session-state (1.0.124: event ids, a reply in two parts), Cursor Agent's
//                agent-transcripts (2026.12: a turn_ended line after each turn), Grok Build's
//                updates.jsonl (1.0: what's said in pieces, numbered by your message), and Antigravity
//                CLI's transcript in brain/<conversation>/.system_generated/logs, made with its
//                first message
//   its status   Antigravity CLI with AGY_CLI_OSC7501=on says it in OSC 7501 (idle, working, blocked, done, error),
//                unless ~/agy-no-osc is there
// Messages: "busy <s>" works <s> seconds, "hold" until ~/tui-go-<kind> is there, "ask <command>"
// (Antigravity CLI, Grok Build) asks for permission first (1 runs it, Esc doesn't), "quietly ask <command>" the
// same without saying so in OSC 7501 and with only "↑/↓ Navigate" under it (its issue 189), "plan" (Antigravity CLI)
// ends its turn and then says it's blocked on "Approve plan", anything else a second.
// "fail" (Antigravity CLI) ends its turn with an error on its screen and OSC 7501's error state, with
// nothing said in its log. Its /clear (and /new) starts a new conversation in the same terminal, its
// transcript made with its next message (docs/cli/reference); and it says it's idle, a state its
// 1.6.1 changelog lists, once it's up, after /clear and when its prompt is dismissed. Grok Build's
// /new (and /clear) the same, and it takes its conversation's id as it starts (--session-id), or an
// earlier one's to go on with (--resume).
// Each ends saying "Done: <message>". Its first message can come on its command line, as each CLI
// takes one (-i, chat …, its last argument).
// Logs, in its home: tui-started.log ({ kind, args, cwd }), tui-got.log ({ kind, cwd, text, how:
// 'turn' | 'queued' | 'mid' }), tui-events.log ({ kind, ev: 'cancelled' | 'interrupted' |
// 'answered' | 'quit' | 'models', text }), tui-typed.log ({ kind, chunk, working }: what came in, as it came, and whether
// it was working then).
// Antigravity CLI's model: what it's started with (--model, --effort; else gemini-4-neon-high), on each
// of its replies in its log; /model <id> and /effort <level> change it (its ids carry the level:
// gemini-4-carbon-low), as its docs say: an effort it hasn't, "Invalid effort "<x>" (valid: low,
// medium, high, xhigh, max)"; the model it's on, "Model already set to <id>" (each in
// tui-events.log, ev 'model'). What it says on a switch isn't documented, so nothing here.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')

const BIN = path.basename(__filename, '.cjs')
const KIND = { 'cursor-agent': 'cursor', 'kiro-cli': 'kiro' }[BIN] || BIN
const P = {
  agy: { look: 'agy', paste: { newline: 150 }, busy: 'queue', log: 'agy', first: 'i' },
  gemini: { look: 'ink', paste: { newline: 40 }, busy: 'queue', log: 'gemini', first: 'i' },
  qwen: { look: 'ink', paste: { lost: 500 }, busy: 'steer', log: 'qwen', first: 'i' },
  copilot: { look: 'plain', busy: 'steer', log: 'copilot', stop: 'esc2' },
  cursor: { look: 'plain', busy: 'interrupt', log: 'cursor', stop: 'ctrlc' },
  opencode: { look: 'plain', paste: { lost: 250 }, busy: 'steer', stop: 'esc2', first: '--prompt', foot: 'ctrl+p commands' },
  amp: { look: 'plain', busy: 'steer', stop: 'esc2' },
  crush: { look: 'plain', paste: { lost: 250 }, busy: 'steer', stop: 'esc2' },
  kiro: { look: 'plain', busy: 'steer', first: 'last' },
  kimi: { look: 'plain', busy: 'queue' },
  auggie: { look: 'plain', busy: 'steer', first: 'last' },
  droid: { look: 'plain', busy: 'interrupt', first: 'last', stop: 'ctrlc' },
  vibe: { look: 'plain', busy: 'interrupt', first: 'last' },
  grok: { look: 'grok', busy: 'queue', log: 'grok', first: 'last', stop: 'ctrlc' },
  'grok-cli': { look: 'plain', busy: 'interrupt' },
  goose: { look: 'plain', busy: 'interrupt', stop: 'ctrlc' },
  aider: { look: 'plain', busy: 'interrupt', stop: 'ctrlc' },
  muse: { look: 'plain', busy: 'interrupt' },
}[KIND] || { look: 'plain', busy: 'interrupt', own: true }

const args = process.argv.slice(2)
const HOME = os.homedir()
const CWD = process.cwd()
const note = (file, x) => fs.appendFileSync(path.join(HOME, file), `${JSON.stringify({ kind: KIND, ...x })}\n`)
// (Its version: 1.0.0, or what ~/tui-version says.)
if (args.includes('--version')) { let v = '1.0.0'; try { v = fs.readFileSync(path.join(HOME, 'tui-version'), 'utf8').trim() || v } catch { /* none */ } console.log(`${BIN} ${v} (stand-in)`); process.exit(0) }
// (agy login --status: exits 0 signed in, 1 not, by ~/agy-signed-out; agy login signs in: docs/cli/reference.)
if (KIND === 'agy' && args[0] === 'login') {
  const f = path.join(HOME, 'agy-signed-out')
  const out = fs.existsSync(f)
  if (!args.includes('--status')) fs.rmSync(f, { force: true })
  console.log(args.includes('--status') && out ? 'Not signed in.' : 'Signed in.')
  process.exit(args.includes('--status') && out ? 1 : 0)
}
// (One --settings, its keys settings.json's, which has no mcpServers: docs/cli/settings.)
if (KIND === 'agy') {
  const given = args.flatMap((a, i) => (a === '--settings' ? [args[i + 1]] : a.startsWith('--settings=') ? [a.slice(11)] : []))
  let bad = given.length > 1 ? 'given twice' : null
  for (const g of given) { try { if (JSON.parse(g.trim().startsWith('{') ? g : fs.readFileSync(g, 'utf8')).mcpServers) bad = 'unknown key "mcpServers"' } catch { bad = 'not JSON' } }
  if (bad) { console.error(`Error: --settings: ${bad}`); process.exit(1) }
}
note('tui-started.log', { args, cwd: CWD })
// Its first message, where it takes one on its command line.
const argAt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null)
let agyModel = (() => { const m = argAt('--model') || 'gemini-4-neon-high'; const e = argAt('--effort'); return e ? `${m.replace(/-(low|medium|high|xhigh|max)$/, '')}-${e}` : m })()
const opening = P.first?.startsWith('--') ? argAt(P.first) : P.first === 'i' ? (args.includes('-i') ? args[args.indexOf('-i') + 1] : null)
  : P.first === 'last' ? (args.filter((a, i) => !a.startsWith('-') && a !== 'chat' && !['--model', '--mode', '--session-id', '--resume', '--effort', '--permission-mode'].includes(args[i - 1])).pop() || null) : null

// ---------- its logs ----------
const iso = () => new Date().toISOString()
let sid = (P.log === 'grok' && (argAt('--session-id') || argAt('--resume'))) || crypto.randomUUID()
let logFile = null
let last = null // the latest entry's id (Qwen Code links them)
let step = 0
function logStart() {
  if (P.log === 'gemini') {
    const d = path.join(HOME, '.gemini', 'tmp', crypto.createHash('sha256').update(path.resolve(CWD)).digest('hex'), 'chats')
    fs.mkdirSync(d, { recursive: true })
    logFile = path.join(d, `session-${iso().slice(0, 16).replace(/:/g, '-')}-${sid.slice(0, 8)}.jsonl`)
    fs.writeFileSync(logFile, `${JSON.stringify({ sessionId: sid, projectHash: 'stand-in', startTime: iso(), lastUpdated: iso() })}\n`)
    // (Its folder's context, as your words, which it doesn't show as yours.)
    fs.appendFileSync(logFile, `${JSON.stringify({ id: crypto.randomUUID(), timestamp: iso(), type: 'user', content: [{ text: `<session_context>\nThe folder is ${CWD}.\n</session_context>` }] })}\n`)
  } else if (P.log === 'qwen') {
    const d = path.join(HOME, '.qwen', 'projects', path.resolve(CWD).replace(/[^a-zA-Z0-9]/g, '-'), 'chats')
    fs.mkdirSync(d, { recursive: true })
    logFile = path.join(d, `${sid}.jsonl`)
    fs.writeFileSync(logFile, '')
  } else if (P.log === 'copilot') {
    const d = path.join(HOME, '.copilot', 'session-state', sid)
    fs.mkdirSync(d, { recursive: true })
    logFile = path.join(d, 'events.jsonl')
    fs.writeFileSync(logFile, `${JSON.stringify({ type: 'session.start', data: { sessionId: sid, context: { cwd: CWD } }, timestamp: iso() })}\n`)
  } else if (P.log === 'cursor') {
    const d = path.join(HOME, '.cursor', 'projects', path.resolve(CWD).replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, ''), 'agent-transcripts', sid)
    fs.mkdirSync(d, { recursive: true })
    logFile = path.join(d, `${sid}.jsonl`)
    fs.writeFileSync(logFile, '')
  }
}
function logSaid(role, text) {
  if (P.log === 'agy' && !logFile) {
    // (Its conversation, and its transcript, begin with its first message.)
    const d = path.join(HOME, '.gemini', 'antigravity-cli', 'brain', sid, '.system_generated', 'logs')
    fs.mkdirSync(d, { recursive: true })
    logFile = path.join(d, 'transcript.jsonl')
  }
  if (P.log === 'grok' && !logFile) {
    const d = path.join(HOME, '.grok', 'sessions', encodeURIComponent(CWD), sid)
    fs.mkdirSync(d, { recursive: true })
    logFile = path.join(d, 'updates.jsonl')
    step = 0
    try { step = fs.readFileSync(logFile, 'utf8').split('user_message_chunk').length - 1 } catch { grokLine({ sessionUpdate: 'available_commands_update', availableCommands: [] }) }
  }
  if (!logFile) return
  if (P.log === 'grok') {
    const half = Math.ceil(text.length / 2)
    if (role === 'user') { grokLine({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text }, _meta: { promptIndex: step++ } }); return }
    grokLine({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'What to say.' } })
    for (const piece of [text.slice(0, half), text.slice(half)]) if (piece) grokLine({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: piece } })
    return
  }
  const at = iso()
  let e = null
  const more = [] // entries after it
  if (P.log === 'gemini') {
    e = role === 'user' ? { id: crypto.randomUUID(), type: 'user', content: [{ text }], displayContent: [{ text }], timestamp: at } : { id: crypto.randomUUID(), type: 'gemini', content: text, thoughts: [], model: 'gemini-3-pro', timestamp: at }
    more.push({ $set: { lastUpdated: at } })
  } else if (P.log === 'qwen') {
    const id = crypto.randomUUID()
    e = { uuid: id, parentUuid: last, sessionId: sid, type: role, timestamp: at, provenance: role === 'user' ? 'real_user' : 'assistant_output', cwd: CWD, version: '0.29.8', message: { role: role === 'user' ? 'user' : 'model', parts: [{ text }] }, ...(role === 'user' && { systemPayload: { displayText: text } }) }
    last = id
    if (role !== 'user') more.push({ uuid: crypto.randomUUID(), parentUuid: null, sessionId: sid, type: 'system', subtype: 'session_sources_snapshot', timestamp: at })
  } else if (P.log === 'copilot') {
    if (role === 'user') e = { id: crypto.randomUUID(), type: 'user.message', data: { content: text }, timestamp: at }
    else {
      const half = Math.ceil(text.length / 2)
      e = { id: crypto.randomUUID(), type: 'assistant.message', data: { content: text.slice(0, half), toolRequests: [], chunkIndex: 0, chunkCount: 2 }, timestamp: at }
      more.push({ id: crypto.randomUUID(), type: 'assistant.message', data: { content: text.slice(half), toolRequests: [], chunkIndex: 1, chunkCount: 2 }, timestamp: at })
    }
  } else if (P.log === 'cursor') {
    e = role === 'user' ? { role: 'user', message: { content: [{ type: 'text', text: `<user_query>\n${text}\n</user_query>` }] } } : { role: 'assistant', message: { content: [{ type: 'text', text }] } }
    if (role !== 'user') more.push({ type: 'turn_ended', status: 'success' })
  }
  else if (P.log === 'agy') {
    e = role === 'user'
      ? { step_index: step++, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: at, content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is ${at}.\n</ADDITIONAL_METADATA>` }
      : { step_index: step++, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: at, model: agyModel, content: text }
  }
  fs.appendFileSync(logFile, [e, ...more].map((x) => `${JSON.stringify(x)}\n`).join(''))
}
const grokLine = (update) => fs.appendFileSync(logFile, `${JSON.stringify({ timestamp: Math.floor(Date.now() / 1000), method: 'session/update', params: { sessionId: sid, update } })}\n`)
logStart()

// ---------- its screen ----------
const W = Math.max(40, Math.min(100, (process.stdout.columns || 100) - 2))
const H = process.stdout.rows || 40
const said = [] // lines of the conversation
let box = '' // what's typed
let working = null // { text, at, timer, ask? }
const waiting = [] // its own queue: what was sent while it worked
const trusted = path.join(HOME, '.grok', 'trusted_folders.toml')
let trusting = KIND === 'grok' && fs.existsSync(path.join(CWD, 'AGENTS.md')) && !(() => { try { return fs.readFileSync(trusted, 'utf8').includes(CWD) } catch { return false } })()
let asking = null // Antigravity CLI's permission prompt: { command, then }
// (~/agy-no-osc there: it says nothing, as one started without AGY_CLI_OSC7501, read from its screen.)
const osc = process.env.AGY_CLI_OSC7501 === 'on' && KIND === 'agy' && !fs.existsSync(path.join(HOME, 'agy-no-osc'))
let stateSaid = null
const tell = (state) => { if (osc && state !== stateSaid) { stateSaid = state; process.stdout.write(`\x1b]7501;state=${state}\x1b\\`) } }
const pad = (s, n) => (s.length >= n ? s.slice(0, n) : s + ' '.repeat(n - s.length))
const secs = () => Math.max(1, Math.round((Date.now() - working.at) / 1000))
function draw() {
  if (trusting) {
    const mid = (s) => ' '.repeat(Math.max(0, Math.floor((W - s.length) / 2))) + s
    const rows = ['Do you trust the contents of this directory?', CWD, '', 'Grok Build may run or modify contents in this directory,', 'posing security risks.', '', `Yes, proceed${' '.repeat(17)}y`, `No, quit${' '.repeat(21)}n`, '', '1.0.116']
    process.stdout.write(`\x1b[?25l\x1b[2J\x1b[H${rows.map(mid).join('\r\n')}`)
    return
  }
  const lines = [...said]
  if (asking && P.look === 'grok') {
    const opts = ['Yes, proceed', `Always allow: ${asking.command.split(' ')[0]}`, 'No, reject (type to add feedback)']
    lines.push('', '◆ Waiting for you 1s        [stop]', '', 'Allow command?', asking.command, '', ...opts.map((o, i) => `${i + 1} (${i ? '○' : '●'}) ${o}`), '', '1-3 select  Tab next option  Ctrl+o always-approve  Ctrl+c cancel  Esc back')
  } else if (asking) {
    const first = asking.command.split(' ')[0]
    const opts = ['Yes, run command', `Yes, and always allow in this conversation for commands that start with '${first}'`, `Yes, and always allow for commands that start with '${first}' (Persist to settings.json)`, 'No, cancel']
    lines.push('', 'Requesting permission for:', asking.command, 'Run this command?', ...opts.map((o, i) => `${i === asking.at ? '>' : ' '} ${i + 1}. ${o}`), '', asking.quiet ? '  ↑/↓ Navigate' : '  ↑/↓ Navigate · tab Amend · ctrl+g edit/expand command', ...(asking.amend != null ? [`  Tell Antigravity what to do instead: ${asking.amend}`] : []), 'esc to cancel')
  } else {
    if (working) {
      if (P.look === 'agy') lines.push('', `Thinking... ${secs()}s`)
      else if (P.look === 'grok') lines.push('', `⠧ Thinking… ${secs()}s        ${secs()}s ⇣1.2k [stop]`)
      else if (P.look === 'ink') lines.push('', `⠋ Thinking… (esc to cancel, ${secs()}s)`)
      else lines.push('', `⠋ Working… (${secs()}s · esc to interrupt)`)
    }
    if (P.look === 'agy') for (const q of waiting) lines.push(`▸ ${q.split('\n')[0]} (alt+m to send immediately)`)
    if (P.look === 'agy' && working) lines.push('esc to cancel')
    const typed = box.split('\n')
    if (P.look === 'grok') {
      lines.push('', '─'.repeat(W), ...typed.map((l, i) => `${i ? '  ' : '❯ '}${l}`), '─'.repeat(W), '  Ctrl+. shortcuts')
    } else if (P.look === 'plain') {
      lines.push('', '─'.repeat(W), ...typed.map((l, i) => `${i ? '  ' : '> '}${l}`), '─'.repeat(W), `  ${P.foot || '? for shortcuts'}`)
    } else {
      const hint = P.look === 'agy' ? 'Ask anything, @ for files, / for commands' : 'Type your message or @path/to/file'
      lines.push(`╭${'─'.repeat(W - 2)}╮`, ...(box ? typed.map((l, i) => `│ ${pad(`${i ? '  ' : '> '}${l}`, W - 4)} │`) : [`│ ${pad(`>   ${hint}`, W - 4)} │`]), `╰${'─'.repeat(W - 2)}╯`)
      lines.push(P.look === 'agy' ? '? for shortcuts · Gemini 3.5 Pro (stand-in)' : `${CWD.split(path.sep).pop()}   no sandbox   gemini-stand-in (100% context left)`)
    }
  }
  const shown = lines.slice(-(H - 1))
  process.stdout.write(`\x1b[2J\x1b[H${shown.join('\r\n')}`)
}
setInterval(() => { if (working) draw() }, 1000)

// ---------- a turn ----------
function begin(text, how) {
  note('tui-got.log', { cwd: CWD, text, how })
  said.push('', ...text.split('\n').map((l, i) => `${i ? '  ' : '> '}${l}`))
  logSaid('user', text)
  const m = /^ask (.+)$/.exec(text.trim())
  if (m && (KIND === 'agy' || KIND === 'grok')) {
    asking = { command: m[1], at: 0, amend: null }
    tell('blocked')
    draw()
    return
  }
  // (Its prompt coming up with nothing said in OSC 7501 since its false "Approve plan".)
  const quiet = /^quietly ask (.+)$/.exec(text.trim())
  if (quiet && KIND === 'agy') { asking = { command: quiet[1], at: 0, amend: null, quiet: true }; draw(); return }
  // (A plan written: it ends its turn, then says it's blocked on "Approve plan" with nothing to
  // approve, as Antigravity CLI does after a turn that wrote one: its issue 1765.)
  if (/^plan\b/.test(text.trim())) { working = { text, at: Date.now() }; tell('working'); setTimeout(() => { finish('Wrote the plan to implementation_plan.md and started on it.'); if (osc) { stateSaid = 'blocked'; process.stdout.write('\x1b]7501;state=blocked:kind=permission:msg=Approve plan\x1b\\') } }, 300); draw(); return }
  // (A long job in parts: it stops after the first, asking whether to go on.)
  if (/^parts\b/.test(text.trim())) { working = { text, at: Date.now() }; tell('working'); setTimeout(() => finish('Did the first part: the parser.\nShall I continue with the next part?'), 300); draw(); return }
  if (KIND === 'agy' && /^fail\b/.test(text.trim())) {
    working = { text, at: Date.now() }
    tell('working')
    working.timer = setTimeout(() => { working = null; said.push('', 'Error: the model is overloaded. Try again in a moment.'); tell('error'); draw() }, 600)
    draw()
    return
  }
  run(text)
}
function run(text) {
  const b = /^busy (\d+(?:\.\d+)?)/.exec(text.trim())
  const hold = /^hold\b/.test(text.trim())
  const ms = b ? Number(b[1]) * 1000 : hold ? 3600 * 1000 : 1000
  working = { text, at: Date.now() }
  tell('working')
  const end = () => { if (working?.text === text) finish(`Done: ${text.split('\n')[0]}`) }
  working.timer = setTimeout(end, ms)
  if (hold) {
    const go = path.join(HOME, `tui-go-${KIND}`)
    working.poll = setInterval(() => { if (fs.existsSync(go)) { fs.rmSync(go, { force: true }); clearInterval(working.poll); clearTimeout(working.timer); end() } }, 200)
  }
  draw()
}
function finish(reply) {
  const was = working
  clearTimeout(was?.timer); clearInterval(was?.poll)
  working = null
  said.push('', ...reply.split('\n').map((l, i) => `${i ? '  ' : P.look === 'plain' ? '● ' : '✦ '}${l}`))
  logSaid('assistant', reply)
  // Its own queue: what was sent while it worked goes now, as one.
  if (waiting.length) { const next = waiting.splice(0).join('\n\n'); draw(); setTimeout(() => begin(next, 'queued'), 200); return }
  tell('done')
  draw()
}
function cancel(ev) {
  if (!working) return
  const was = working
  clearTimeout(was.timer); clearInterval(was.poll)
  working = null
  note('tui-events.log', { ev, text: was.text })
  said.push('', ev === 'cancelled' ? 'Request cancelled.' : 'Interrupted.')
  tell('done')
}
function submit() {
  const text = box.trim()
  box = ''
  if (!text) { draw(); return }
  if ((KIND === 'agy' || KIND === 'grok') && !working && /^\/(clear|new)$/.test(text)) {
    note('tui-events.log', { ev: 'cleared', text })
    sid = crypto.randomUUID()
    logFile = null
    step = 0
    said.length = 0
    tell('idle')
    draw()
    return
  }
  const sw = KIND === 'agy' && !working && /^\/(model|effort)\s+(\S+)$/.exec(text)
  if (sw) {
    note('tui-events.log', { ev: 'model', text })
    const base = agyModel.replace(/-(low|medium|high|xhigh|max)$/, '')
    if (sw[1] === 'effort' && !['low', 'medium', 'high', 'xhigh', 'max'].includes(sw[2])) said.push('', `Invalid effort "${sw[2]}" (valid: low, medium, high, xhigh, max)`)
    else if (sw[1] === 'model' && sw[2] === agyModel) said.push('', `Model already set to ${sw[2]}`)
    else agyModel = sw[1] === 'model' ? sw[2] : `${base}-${sw[2]}`
    draw()
    return
  }
  if (working) {
    if (P.busy === 'queue') waiting.push(text)
    else if (P.busy === 'steer') { note('tui-got.log', { cwd: CWD, text, how: 'mid' }); said.push('', `> ${text}`); logSaid('user', text) }
    else { cancel('interrupted'); begin(text, 'turn'); return }
    draw()
    return
  }
  begin(text, 'turn')
}

// ---------- keys ----------
let pasting = null
let pastedAt = 0
let escAt = 0 // the first Esc of two, for one that stops on the second
function key(k) {
  if (trusting) {
    if (k === 'n') process.exit(0)
    if (k !== 'y') return
    trusting = false
    fs.mkdirSync(path.dirname(trusted), { recursive: true })
    fs.appendFileSync(trusted, `["${CWD}"]\n`)
    if (opening) begin(opening, 'turn')
    return
  }
  if (asking) {
    const pick = (i) => {
      const a = asking
      asking = null
      if (i < 3) { note('tui-events.log', { ev: 'answered', text: a.command, key: String(i + 1) }); run(`ran ${a.command}`) } else { note('tui-events.log', { ev: 'cancelled', text: 'permission' }); said.push('', 'Cancelled.'); tell('idle') }
    }
    if (P.look === 'grok') {
      if (/^[12]$/.test(k)) pick(Number(k) - 1)
      else if (k === '3' || k === '\x03') pick(3)
    } else if (asking.amend != null) {
      if (k === '\r') { const a = asking; asking = null; note('tui-events.log', { ev: 'amended', text: a.amend }); finish(`Not run. You said: ${a.amend}`) } else if (k === '\x7f') asking.amend = asking.amend.slice(0, -1); else if (k !== '\x1b') asking.amend += k.replace(/\x1b\[20[01]~/g, '')
    } else if (/^[1-4]$/.test(k)) pick(Number(k) - 1)
    else if (k === '\x1b[A' || k === '\x1bOA') asking.at = Math.max(0, asking.at - 1)
    else if (k === '\x1b[B' || k === '\x1bOB') asking.at = Math.min(3, asking.at + 1)
    else if (k === '\r') pick(asking.at)
    else if (k === '\t' && asking.at === 3) asking.amend = ''
    else if (k === '\x1b') pick(3)
    draw()
    return
  }
  if (k === '\r') {
    const since = Date.now() - pastedAt
    if (P.paste?.newline && since < P.paste.newline) { box += '\n'; return }
    if (P.paste?.lost && since < P.paste.lost) return
    submit()
    return
  }
  if (k === '\x1b\r' || k === '\n') { box += '\n'; return }
  if (k === '\x7f' || k === '\b') { box = Array.from(box).slice(0, -1).join(''); return }
  if (k === '\x1b') {
    if (!working || P.stop === 'ctrlc') return
    if (P.stop === 'esc2' && Date.now() - escAt > 2000) { escAt = Date.now(); return } // (the first of two)
    escAt = 0
    cancel('cancelled')
    return
  }
  if (k === '\x03') { if (working) cancel('cancelled'); else if (KIND === 'goose' && !box) { note('tui-events.log', { ev: 'quit', text: '' }); process.exit(0) } else box = ''; return }
  // Its model list, where that's a key (Amp's Ctrl+S, Crush's Ctrl+L: agents.js pickModel).
  if ((KIND === 'amp' && k === '\x13') || (KIND === 'crush' && k === '\x0c')) { note('tui-events.log', { ev: 'models', text: '' }); said.push('', 'Pick a model:', '  1. Default'); return }
  if (k.length === 1 && k >= ' ') box += k
}
// (A long paste's end can come in two reads: the part of its mark that's here waits for the rest.)
let carry = ''
const endCut = (t) => { for (let i = Math.max(0, t.length - 5); i < t.length; i++) if ('\x1b[201~'.startsWith(t.slice(i))) return i; return t.length }
function take(chunk) {
  let s = carry + chunk
  carry = ''
  while (s.length) {
    if (pasting != null) {
      const end = s.indexOf('\x1b[201~')
      if (end < 0) { const cut = endCut(s); pasting += s.slice(0, cut); carry = s.slice(cut); s = '' } else { pasting += s.slice(0, end); s = s.slice(end + 6); if (asking?.amend != null) asking.amend += pasting; else box += pasting.replace(/\r\n?/g, '\n'); pasting = null; pastedAt = Date.now() }
    } else if (s.startsWith('\x1b[200~')) { pasting = ''; s = s.slice(6) } else if (s.startsWith('\x1b\r')) { key('\x1b\r'); s = s.slice(2) } else if (s.startsWith('\x1b[') || s.startsWith('\x1bO')) {
      const k = /^\x1b[[O][0-9;?]*[A-Za-z~]/.exec(s)
      s = s.slice(k ? k[0].length : 2)
      if (k && asking) key(k[0]) // (its prompt's arrows)
    } else {
      const [c] = s
      s = s.slice(c.length)
      key(c)
    }
  }
}
if (process.stdin.isTTY) process.stdin.setRawMode(true)
process.stdin.setEncoding('utf8')
process.stdout.write('\x1b[?2004h')
process.stdin.on('data', (chunk) => {
  fs.appendFileSync(path.join(HOME, 'tui-typed.log'), `${JSON.stringify({ kind: KIND, chunk, working: !!working })}\n`)
  take(chunk)
  draw()
})
said.push(KIND === 'agy' ? 'Antigravity CLI (stand-in)' : `${BIN} (stand-in)`)
if (opening && !trusting) begin(opening, 'turn')
else { tell('idle'); draw() }
