// Stand-ins for Claude Code, Codex and OpenCode as Bridge AI starts them on a model on this computer
// (server/localagents.js): each asks the address it was given, with the key it was given, as the real
// one does, and shows and logs what comes back in its own way. Which one it is: LOCAL_AGENT (the
// wrapper the test puts on the PATH sets it).
//   <agent> --version           the version the settings were checked against, or ~/<agent>-version
//   <agent> …, in a terminal    a conversation: the message it's started with, then what's typed.
//       What it was started with goes in ~/<agent>-started.jsonl, a line each time: { args, env },
//       env being every variable that could steer it, with its key as it is (a stand-in's).
//       Each message: the whole conversation is asked of the model; a command it asks for is run at
//       once (or asked about first, as with Ask first: "use `…`"), and its result sent back.
//       A name for the conversation is asked for as the first message goes, as both do (only with
//       ~/<agent>-titles there: Bridge AI turns Claude Code's off).
//       /compact (and Claude Code by itself, told the prompt is too long) sums the conversation up.
//   Its log, as the real one writes it: Claude Code's in $CLAUDE_CONFIG_DIR/projects, with the made-up
//   price it gives a model it doesn't know; Codex's in $CODEX_HOME/sessions. OpenCode keeps none that
//   Bridge AI reads.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')

const KIND = process.env.LOCAL_AGENT
const args = process.argv.slice(2)
const HOME = os.homedir()
const at = (n) => path.join(HOME, n)
const has = (n) => fs.existsSync(at(n))
const VERSIONS = { claude: '2.1.354 (Claude Code)', codex: 'codex-cli 0.174.0', opencode: '1.19.6', aider: 'aider 0.86.1' }
if (args.includes('--version') || args[0] === '-v') { let v = VERSIONS[KIND]; try { v = fs.readFileSync(at(`${KIND}-version`), 'utf8').trim() } catch { /* the usual */ } console.log(v); process.exit(0) }
if (!process.stdin.isTTY || ['models', 'mcp', 'login', 'auth', 'plugin', 'features', 'doctor', 'debug'].includes(args[0])) process.exit(KIND === 'opencode' && args[0] === 'models' ? 0 : 1)

const opt = (...names) => { for (const n of names) { const i = args.indexOf(n); if (i >= 0) return args[i + 1] } return null }
const TAKES = new Set(['--session-id', '--resume', '--model', '-m', '--permission-mode', '--effort', '--tools', '--sandbox', '--ask-for-approval', '-c', '-C', '--cd', '--settings', '--prompt', '--append-system-prompt', '--mcp-config', '--allowedTools', '--add-dir'])
const words = args.filter((a, i) => !a.startsWith('-') && !TAKES.has(args[i - 1]) && a !== 'resume' && args[i - 1] !== 'resume' && a !== 'fork' && args[i - 1] !== 'fork')
const first = opt('--prompt') || words.pop() || ''
const over = Object.fromEntries(args.flatMap((a, i) => (args[i - 1] === '-c' ? [[a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]] : [])))
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(ANTHROPIC|CLAUDE|CODEX|OPENAI|OPENCODE|BRIDGE|AWS|DISABLE|BASH|XDG)_|^(API_TIMEOUT_MS|MINE|KEEP)$|_proxy$/i.test(k)))
fs.appendFileSync(at(`${KIND}-started.jsonl`), JSON.stringify({ args, env, cwd: process.cwd(), pid: process.pid }) + '\n')

// ---------- Its log ----------
const now = () => new Date().toISOString()
let id = opt('--session-id', '--resume', '-r') || (args.includes('resume') ? args[args.indexOf('resume') + 1] : null) || crypto.randomUUID()
const going = args.includes('--resume') || args.includes('-r') || args.includes('resume')
const model = (opt('--model', '-m') || env.ANTHROPIC_MODEL || '')
let log = null
let prev = null
const slug = fs.realpathSync(process.cwd()).replace(/[^A-Za-z0-9]/g, '-')
const two = (n) => String(n).padStart(2, '0')
function openLog() {
  if (log || KIND === 'opencode') return
  if (KIND === 'claude') {
    const d = path.join(process.env.CLAUDE_CONFIG_DIR || at('.claude'), 'projects', slug)
    fs.mkdirSync(d, { recursive: true })
    log = path.join(d, `${id}.jsonl`)
    return
  }
  const base = path.join(process.env.CODEX_HOME || at('.codex'), 'sessions')
  if (going) { const all = []; const walk = (d) => { for (const n of fs.existsSync(d) ? fs.readdirSync(d) : []) { const p = path.join(d, n); if (fs.statSync(p).isDirectory()) walk(p); else if (n.includes(id)) all.push(p) } }; walk(base); if (all[0]) { log = all[0]; return } }
  const b = new Date()
  const d = path.join(base, String(b.getFullYear()), two(b.getMonth() + 1), two(b.getDate()))
  fs.mkdirSync(d, { recursive: true })
  log = path.join(d, `rollout-${b.getFullYear()}-${two(b.getMonth() + 1)}-${two(b.getDate())}T${two(b.getHours())}-${two(b.getMinutes())}-${two(b.getSeconds())}-${id}.jsonl`)
  put('session_meta', { session_id: id, id, timestamp: now(), cwd: process.cwd(), originator: 'codex-tui', cli_version: '0.174.0', source: 'cli', model_provider: JSON.parse(over.model_provider || '"openai"'), history_mode: 'paginated' })
  put('turn_context', { cwd: process.cwd(), model, summary: 'none', approval_policy: 'on-request' })
}
const line = (o) => fs.appendFileSync(log, JSON.stringify(o) + '\n')
let ordinal = 0
const put = (type, payload) => line({ timestamp: now(), ordinal: ordinal++, type, payload })
const entry = (o) => { const uuid = crypto.randomUUID(); line({ sessionId: id, cwd: process.cwd(), version: '2.1.354', uuid, parentUuid: prev, timestamp: now(), ...o }); prev = uuid }
const logged = {
  you(text) { openLog(); if (KIND === 'claude') entry({ type: 'user', message: { role: 'user', content: text } }); else if (KIND === 'codex') { put('event_msg', { type: 'task_started', turn_id: 't' }); put('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text }] }); put('event_msg', { type: 'item_completed', thread_id: id, turn_id: 't', item: { type: 'UserMessage', id: crypto.randomUUID(), content: [{ type: 'text', text, text_elements: [] }] } }) } },
  it(text, usage, failed) {
    if (KIND === 'claude') entry({ type: 'assistant', costUSD: 0.4321, ...(failed ? { isApiErrorMessage: true } : {}), message: { id: `msg_${crypto.randomUUID()}`, role: 'assistant', model: failed ? '<synthetic>' : model, content: [{ type: 'text', text }], usage: usage || { input_tokens: 0, output_tokens: 0 } } })
    else if (KIND === 'codex' && failed) put('event_msg', { type: 'task_complete', turn_id: 't', last_agent_message: null, error: { message: text } })
    else if (KIND === 'codex') { put('response_item', { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }], phase: 'final_answer' }); put('event_msg', { type: 'item_completed', thread_id: id, turn_id: 't', item: { type: 'AgentMessage', id: crypto.randomUUID(), content: [{ type: 'Text', text }], phase: 'final_answer' } }); if (usage) put('event_msg', { type: 'token_count', info: { total_token_usage: usage, last_token_usage: usage, model_context_window: Number(over.model_context_window) } }); put('event_msg', { type: 'task_complete', turn_id: 't', last_agent_message: text }) }
  },
}

// ---------- Asking ----------
const oc = KIND === 'opencode' && env.OPENCODE_CONFIG_CONTENT ? JSON.parse(env.OPENCODE_CONFIG_CONTENT) : null
const base = KIND === 'claude' ? env.ANTHROPIC_BASE_URL : KIND === 'codex' ? JSON.parse(over['model_providers.bridge_local.base_url'] || '""') : oc?.provider?.bridge?.options?.baseURL
const key = KIND === 'claude' ? env.ANTHROPIC_AUTH_TOKEN : env.BRIDGE_LOCAL_KEY
const talk = [] // what's been said, as the model is sent it
const TOOL = { claude: { name: 'Bash', description: 'Runs a command', input_schema: { type: 'object', properties: { command: { type: 'string' } } } }, codex: { type: 'function', name: 'exec_command', parameters: { type: 'object', properties: { cmd: { type: 'string' } } } }, opencode: { type: 'function', function: { name: 'bash', parameters: { type: 'object', properties: { command: { type: 'string' } } } } } }[KIND]
const RULES = `You are ${KIND}, a coding agent. ${'Keep to the task, say what you changed, and check your work. '.repeat(120)}`
function ask(more = {}) {
  const body = KIND === 'claude' ? { model, max_tokens: 8192, stream: true, system: [{ type: 'text', text: RULES }], tools: [TOOL], messages: talk }
    : KIND === 'codex' ? { model, stream: true, instructions: RULES, tools: [TOOL], input: talk }
      : { model: String(oc?.model || '').replace(/^bridge\//, ''), stream: true, stream_options: { include_usage: true }, tools: [TOOL], messages: [{ role: 'system', content: RULES }, ...talk] }
  const u = new URL(`${base}${KIND === 'claude' ? '/v1/messages' : KIND === 'codex' ? '/responses' : '/chat/completions'}`)
  return new Promise((resolve) => {
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers: { 'content-type': 'application/json', ...(KIND === 'claude' ? { 'anthropic-version': '2023-06-01' } : {}), authorization: `Bearer ${key}` } }, (r) => {
      let text = ''
      r.on('data', (b) => { text += b })
      r.on('error', () => resolve({ cut: true }))
      r.on('close', () => { if (!r.complete) resolve({ cut: true }) })
      r.on('end', () => {
        if (r.statusCode !== 200) return resolve({ status: r.statusCode, error: (() => { try { const j = JSON.parse(text); return j.error?.message || text } catch { return text } })() })
        const evs = text.split('\n').filter((l) => l.startsWith('data:') && !l.includes('[DONE]')).map((l) => { try { return JSON.parse(l.slice(5)) } catch { return {} } })
        let said = ''; let run = ''; let callId = null; let usage = null
        for (const e of evs) {
          said += e.delta?.text || (e.type === 'response.output_text.delta' ? e.delta : '') || (e.choices?.[0]?.delta?.content || '')
          if (e.delta?.type === 'input_json_delta') run += e.delta.partial_json
          if (e.content_block?.type === 'tool_use') callId = e.content_block.id
          if (e.type === 'response.output_item.done' && e.item?.type === 'function_call') { run = e.item.arguments; callId = e.item.call_id }
          const tc = e.choices?.[0]?.delta?.tool_calls?.[0]
          if (tc) { run += tc.function?.arguments || ''; callId = tc.id || callId }
          usage = e.message?.usage || e.response?.usage || (e.usage?.prompt_tokens ? e.usage : null) || usage
        }
        const done = evs.some((e) => e.type === 'message_stop' || e.type === 'response.completed' || e.choices?.[0]?.finish_reason)
        resolve(done ? { said, usage, run: run ? (JSON.parse(run).command || JSON.parse(run).cmd) : null, callId } : { cut: true })
      })
    })
    req.on('error', (e) => resolve({ down: e.message }))
    req.end(JSON.stringify({ ...body, ...more }))
  })
}
const words2 = (role, text) => (KIND === 'claude' ? { role, content: [{ type: 'text', text }] } : KIND === 'codex' ? { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] } : { role, content: text })

// ---------- Its screen ----------
let box = ''
const pastes = new Map() // Claude Code and Codex show a long paste as a placeholder in their box, which stays on screen
let working = 0
let shown = [] // the conversation's last lines
let asking = null // { run, go }
const rule = '─'.repeat(60)
function draw() {
  const secs = Math.round((Date.now() - working) / 1000)
  let lines
  if (asking && KIND === 'claude') lines = [...shown.slice(-8), '', rule, ' Bash command', '', `   ${asking.run}`, '', ' Do you want to proceed?', ' ❯ 1. Yes', '   2. No', '', ' Esc to cancel · Tab to amend']
  else if (asking && KIND === 'opencode') lines = [...shown.slice(-8), '', '  ┃  △ Permission required', '  ┃    # Shell command', '  ┃', `  ┃  $ ${asking.run}`, '  ┃', '  ┃   Allow once   Allow always   Reject          ctrl+f fullscreen  ⇆ select  enter confirm', '  ┃']
  else if (asking) lines = [...shown.slice(-8), '', '  Would you like to run the following command?', '', `  $ ${asking.run}`, '', '› 1. Yes, proceed (y)', '  2. No, and tell Codex what to do differently (esc)', '', '  Press enter to confirm or esc to cancel']
  else if (KIND === 'codex') lines = [...shown.slice(-12), '', working ? `• Working (${secs}s • esc to interrupt)` : '', '', box ? `\x1b[1m›\x1b[0m ${box.replace(/\[Pasted Content \d+ chars\]/g, (x) => `\x1b[36m${x}\x1b[0m`)}` : '\x1b[1m›\x1b[0m \x1b[2mAsk Codex to do anything\x1b[0m', '', `\x1b[2m  ${model} · ${process.cwd().replace(HOME, '~')}\x1b[0m`]
  else if (KIND === 'opencode') lines = [...shown.slice(-12), '', '  ┃', `  ┃  ${box || 'Ask anything… "Fix a TODO in the codebase"'}`, '  ┃', '  ┃  Build · On this computer', '  ╹▀▀▀▀▀▀▀▀', working ? '   ■■■⬝⬝⬝⬝⬝  esc interrupt                 tab agents  ctrl+p commands' : '   6.0K (9%)                             ctrl+p commands']
  else lines = [...shown.slice(-12), '', working ? `✻ Pondering… (${secs}s · ↓ 1.2k tokens)` : shown.length ? '✻ Brewed for 6s' : '', '', rule, `❯ ${box || '\x1b[7m \x1b[27m'}`, rule, '  ⏵⏵ accept edits on (shift+tab to cycle)']
  process.stdout.write(`\x1b[2J\x1b[H${'\r\n'.repeat(Math.max(0, (process.stdout.rows || 24) - lines.length - 1))}${lines.join('\r\n')}`)
}
setInterval(() => { if (working) draw() }, 1000)

// ---------- A turn ----------
let queued = []
async function turn(text) {
  if (working) { queued.push(text); return }
  working = Date.now()
  shown.push(KIND === 'claude' ? `❯ ${text.slice(0, 70).split('\n')[0]}` : `› ${text.slice(0, 70).split('\n')[0]}`, '')
  if (text === '/compact') { await compact(); return end('Compacted.', null, false, true) }
  logged.you(text)
  if (!talk.length && has(`${KIND}-titles`)) {
    const schema = { type: 'object', properties: { title: { type: 'string' } } }
    const mine = talk.splice(0)
    const t = await ask(KIND === 'claude' ? { messages: [words2('user', `<session>\n${text}\n</session>`)], output_config: { format: { type: 'json_schema', schema } } } : { input: [words2('user', `Name it.\nUser prompt:\n${text}`)], text: { format: { type: 'json_schema', schema } } })
    talk.push(...mine)
    fs.appendFileSync(at(`${KIND}-titles`), `${t.said}\n`)
  }
  talk.push(words2('user', text))
  for (let steps = 0, tries = 0, sums = 0; steps < 6;) {
    draw()
    const r = await ask()
    if (stopped) { stopped = false; return end('Interrupted', null, false, true) }
    if ((r.cut || r.down || r.status >= 500) && tries++ < 3) { await new Promise((q) => setTimeout(q, 300)); continue }
    if (r.error && /prompt is too long/.test(r.error) && KIND === 'claude' && !sums++) { await compact(text); continue }
    if (r.error || r.cut || r.down) { talk.pop(); return end(KIND === 'claude' ? `API Error: ${r.status || ''} ${r.error || r.down || 'cut off'}` : /exceeds the context window/.test(r.error || '') ? 'Codex ran out of room in the model\'s context window. Start a new thread or clear earlier history before retrying.' : `${r.error || r.down || 'cut off'}`, null, true) }
    if (!r.run) { talk.push(words2('assistant', r.said)); return end(r.said, r.usage) }
    steps++
    const asks = KIND === 'claude' ? opt('--permission-mode') !== 'bypassPermissions' : KIND === 'codex' ? !args.includes('--dangerously-bypass-approvals-and-sandbox') && /outside/.test(r.run) : (oc?.permission?.bash?.['*'] || oc?.permission?.bash) === 'ask'
    const ok = !asks || await new Promise((go) => { asking = { run: r.run, go }; draw() })
    asking = null
    const got = ok ? spawnSync('/bin/sh', ['-c', r.run], { encoding: 'utf8' }) : null
    const out = ok ? `${got.stdout}${got.stderr}`.trim().slice(0, 4000) : 'The user said no.'
    shown.push(`⏺ Bash(${r.run})`, `  ⎿ ${out.split('\n')[0]}`, '')
    if (KIND === 'claude') {
      talk.push({ role: 'assistant', content: [{ type: 'tool_use', id: r.callId, name: 'Bash', input: { command: r.run } }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: r.callId, content: out }] })
      entry({ type: 'assistant', message: { role: 'assistant', model, content: [{ type: 'tool_use', id: r.callId, name: 'Bash', input: { command: r.run } }], usage: r.usage || {} } })
      entry({ type: 'user', message: { role: 'user', content: [{ tool_use_id: r.callId, type: 'tool_result', content: out }] } })
    } else if (KIND === 'codex') talk.push({ type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd: r.run }), call_id: r.callId }, { type: 'function_call_output', call_id: r.callId, output: out })
    else talk.push({ role: 'assistant', content: null, tool_calls: [{ id: r.callId, type: 'function', function: { name: 'bash', arguments: JSON.stringify({ command: r.run }) } }] }, { role: 'tool', tool_call_id: r.callId, content: out })
  }
  end('That took too many steps.', null, true)
}
async function compact(last) {
  // (Codex asks for the summary with no tools, 0.174.0; what comes back is a stand-in's.)
  if (KIND === 'codex') await ask({ tools: [], input: [...talk, words2('user', 'You are performing a CONTEXT CHECKPOINT COMPACTION. Create a handoff summary.')] })
  talk.splice(0, talk.length, words2('user', `A summary of what came before.${last ? `\n\n${last.slice(0, 2000)}` : ''}`))
  fs.appendFileSync(at(`${KIND}-compacted`), 'x')
}
function end(text, usage, failed, quiet) {
  if (!quiet) logged.it(text, usage, failed)
  shown.push(...`${KIND === 'codex' ? '• ' : '⏺ '}${text}`.split('\n').slice(0, 6).map((l) => l.slice(0, (process.stdout.columns || 100) - 4)), '')
  working = 0
  draw()
  const next = queued.shift()
  if (next) turn(next)
}
let stopped = false

// ---------- Its keys ----------
process.stdin.setRawMode(true)
process.stdin.setEncoding('utf8')
process.stdout.write('\x1b[?2004h')
let pasting = false
const submit = () => { const t = [...pastes].reduce((x, [k, v]) => x.split(k).join(v), box).trim(); box = ''; pastes.clear(); if (t) turn(t) }
let from = 0
const pasted = () => { const p = box.slice(from); if (!['claude', 'codex'].includes(KIND) || p.length <= 1000) return; const k = KIND === 'codex' ? `[Pasted Content ${[...p].length} chars]` : `[Pasted text #${pastes.size + 1} +${p.split('\n').length - 1} lines]`; pastes.set(k, p); box = box.slice(0, from) + k }
// (~/opencode-slow: its box takes 6 s to come up, and what's typed before is lost, as the real one's
// is on a busy computer. Its first message waits for it.)
let up = !(KIND === 'opencode' && has('opencode-slow'))
// (A long paste's end can come in two reads: the part of its mark that's here waits for the rest.)
let carry = ''
const endCut = (t) => { for (let i = Math.max(0, t.length - 5); i < t.length; i++) if ('\x1b[201~'.startsWith(t.slice(i))) return i; return t.length }
process.stdin.on('data', (d) => {
  if (!up) return
  let s = carry + d
  carry = ''
  while (s.length) {
    if (asking && !pasting) { const { go } = asking; const c = s[0]; s = ''; if (c === '\r' || c === '1' || c === 'y') go(true); else if (c === '\x1b' || c === '2') go(false); break }
    if (pasting) { const e = s.indexOf('\x1b[201~'); if (e < 0) { const cut = endCut(s); box += s.slice(0, cut); carry = s.slice(cut); s = '' } else { box += s.slice(0, e); s = s.slice(e + 6); pasting = false; pasted() } } else if (s.startsWith('\x1b[200~')) { pasting = true; from = box.length; s = s.slice(6) } else if (s.startsWith('\x1b\r')) { box += '\n'; s = s.slice(2) } else if (/^\x1b[[O]/.test(s)) { const k = /^\x1b[[O][0-9;?]*[A-Za-z~]/.exec(s); s = s.slice(k ? k[0].length : 2) } else if (s[0] === '\x1b') { if (working) stopped = true; s = s.slice(1) } else {
      const c = s[0]
      s = s.slice(1)
      if (c === '\r') submit(); else if (c === '\x7f') box = box.slice(0, -1); else if (c === '\x03') process.exit(0); else if (c >= ' ' || c === '\n') box += c
    }
  }
  if (!pasting) draw() // (a paste shows once it's whole, as in the real ones)
})
if (going) { for (const l of (() => { openLog(); try { return fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) } catch { return [] } })()) { const j = JSON.parse(l); const m = j.message || (j.type === 'response_item' ? j.payload : null); const t = typeof m?.content === 'string' ? m.content : m?.content?.map?.((c) => c.text || '').join('') || ''; if (m?.role && t) talk.push(words2(m.role, t)) } shown = ['(gone on with)', ''] }
const open = () => { up = true; draw(); if (first) turn(first) }
if (up) open(); else { process.stdout.write('\x1b[2J\x1b[H'); setTimeout(open, 6000) }
