// Stand-ins for Claude Code, Codex, Antigravity CLI and Grok Build as scripts/chatlogs/drive.mjs takes them
// through a conversation: in a terminal, asking the model at the address in their settings, doing what it asks
// for (a command, a file edit), and logging it all as the real ones do (lib/clilogs.mjs). Run through a
// link whose name says which, and what a new version of it does differently:
//   claude.mjs, codex.mjs, agy.mjs, grok.mjs   as they are now
//   <kind>.moves.mjs             what's resumed goes on in a new file (as Claude Code 2.1.354 did)
//   <kind>.renamed.mjs           what you say is logged as a kind of its own
//   <kind>.elsewhere.mjs         its logs are in another folder
//   <kind>.quits.mjs             it closes by itself after the first answer
//   <kind>.stuck.mjs             it never asks the model
//   agy.welcomes.mjs             its first start's pages come whatever its settings say
//   claude.asks.mjs              /model asks whether it's meant, and takes nothing but an Enter then
//   grok.forgets.mjs             what it's started with is gone once its question about the folder is answered
//   grok.quiet.mjs               it draws nothing while it works, and asks about the folder in other words
// Knows: what it's started with, a bracketed paste and Enter, /model, /compact, /clear (/new), /exit.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { spawnSync } from 'node:child_process'
import { CliLog } from '../lib/clilogs.mjs'

const [kind, how] = path.basename(process.argv[1]).split('.')
const args = process.argv.slice(2)
const HOME = os.homedir()
const cwd = fs.realpathSync(process.cwd())
const opt = (n) => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1] }
const model = opt('--model')
const given = opt('--session-id')
opt('-C')
opt('--settings')
const going = opt({ claude: '--resume', codex: 'resume', agy: '--conversation', grok: '--resume' }[kind])
const first = (kind === 'agy' ? opt('-i') : args.filter((a) => !a.startsWith('-')).pop()) || null
const settings = kind === 'codex' || kind === 'grok' ? fs.readFileSync(path.join(HOME, `.${kind}`, 'config.toml'), 'utf8') : ''
const url = kind === 'claude' ? process.env.ANTHROPIC_BASE_URL : kind === 'agy' ? process.env.GOOGLE_GEMINI_BASE_URL : /base_url = "([^"]+)\/v1"/.exec(settings)[1]
const key = kind === 'claude' ? process.env.ANTHROPIC_AUTH_TOKEN : kind === 'agy' ? process.env.GEMINI_API_KEY : kind === 'grok' ? process.env.XAI_API_KEY : process.env.STAND_IN_KEY

const change = {
  moves: { resume: (l) => l.moveTo(kind === 'claude' ? { first: (was, id) => ({ type: 'derived-from', v: 1, sessionId: id, sessions: [{ type: 'claude_code_session', id: was, via: 'fork' }] }), all: true } : { all: true }) },
  renamed: { entry: (e) => (e.type === 'USER_INPUT' || (e.type === 'user' && typeof e.message.content === 'string') ? { ...e, type: 'human_turn' } : e.payload?.role === 'user' ? { ...e, payload: { ...e.payload, type: 'human_turn' } } : e) },
  elsewhere: { file: (f) => f.replace(/projects|sessions|brain/, 'threads') },
}[how] || {}
const log = new CliLog({ kind, home: HOME, cwd, change, live: true, id: going || given })
if (model) log.model = model
if (going) {
  const find = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? find(path.join(d, e.name)) : path.join(d, e.name).includes(going) && /^(?!transcript\.).*\.jsonl$/.test(e.name) ? [path.join(d, e.name)] : []))
  log.file = find(path.join(HOME, { claude: '.claude', codex: '.codex', agy: '.gemini', grok: '.grok' }[kind]))[0]
  const rows = fs.readFileSync(log.file, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  log.prev = rows.findLast((r) => r.uuid)?.uuid || null
  log.n = rows.length
  log.asked = rows.filter((r) => r.params?.update?.sessionUpdate === 'user_message_chunk').length
}
const talk = [] // what the model is sent
const takes = (...names) => ({ type: 'object', properties: Object.fromEntries(names.map((n) => [n, { type: 'string' }])), required: names })
const TOOLS = kind === 'grok' ? Object.entries({ run_terminal_command: takes('command', 'description'), read_file: takes('target_file'), search_replace: takes('file_path', 'old_string', 'new_string') }).map(([name, parameters]) => ({ type: 'function', function: { name, parameters } })) : kind === 'agy' ? [{ functionDeclarations: ['run_command', 'read_file', 'edit_file', 'write_file'].map((name) => ({ name, parameters: { type: 'OBJECT' } })) }] : kind === 'claude' ? ['Bash', 'Read', 'Edit', 'Write'].map((name) => ({ name, input_schema: { type: 'object' } })) : [{ type: 'custom', name: 'exec' }, { type: 'function', name: 'wait' }]

function ask(messages, tools) {
  const [, named, hard] = /^(.*?)(?:-(low|medium|high))?$/.exec(log.model)
  const [at, body] = kind === 'grok' ? ['/v1/chat/completions', { model: log.model, stream: true, messages, tools }] : kind === 'agy' ? [`/v1beta/models/${named}:streamGenerateContent?alt=sse`, { contents: messages, tools, generationConfig: { ...(hard && { thinkingConfig: { thinkingLevel: hard.toUpperCase() } }) } }] : kind === 'claude' ? ['/v1/messages', { model: log.model, max_tokens: 100, stream: true, messages, tools }] : ['/v1/responses', { model: log.model, stream: true, input: messages, tools }]
  return new Promise((resolve, reject) => {
    const r = http.request(url + at, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` } }, (res) => {
      let all = ''
      res.on('data', (d) => { all += d })
      res.on('end', () => {
        const evs = all.split('\n').filter((l) => l.startsWith('data: {')).map((l) => JSON.parse(l.slice(6)))
        if (kind === 'grok') return resolve(evs[0].choices[0].delta)
        if (kind === 'agy') return resolve(evs[0].candidates[0].content.parts[0])
        if (kind === 'codex') return resolve(evs.find((e) => e.type === 'response.output_item.done').item)
        const block = evs.find((e) => e.type === 'content_block_start').content_block
        const d = evs.find((e) => e.type === 'content_block_delta').delta
        resolve(block.type === 'tool_use' ? { ...block, input: JSON.parse(d.partial_json) } : { ...block, text: d.text })
      })
    })
    r.on('error', reject)
    r.end(JSON.stringify(body))
  })
}
const edit = (file, from, to) => { const f = path.resolve(cwd, file); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(from, to)) }
async function turn(text) {
  log.you(text)
  if (how === 'stuck') return
  talk.push(kind === 'agy' ? { role: 'user', parts: [{ text }] } : kind === 'claude' || kind === 'grok' ? { role: 'user', content: text } : { type: 'message', role: 'user', content: [{ type: 'input_text', text }] })
  for (;;) {
    if (kind === 'grok' && how !== 'quiet') process.stdout.write('\r\n  ⠋ Thinking… 0.1s   [stop]\r\n')
    const got = await ask(talk, TOOLS)
    if (kind === 'grok') process.stdout.write('\x1b[2J\x1b[H')
    if (kind === 'grok') {
      talk.push(got)
      const [c] = got.tool_calls || []
      if (!c) { log.it(got.content); return got.content }
      const [name, a] = [c.function.name, JSON.parse(c.function.arguments)]
      let out = 'ok'
      if (name === 'run_terminal_command') { out = spawnSync('/bin/sh', ['-c', a.command], { cwd, encoding: 'utf8' }).stdout.trim(); log.ran(a.command, out) }
      if (name === 'search_replace') { edit(a.file_path, a.old_string, a.new_string); log.edited(path.basename(a.file_path), a.old_string, a.new_string) }
      talk.push({ role: 'tool', tool_call_id: c.id, content: out })
    } else if (kind === 'agy') {
      talk.push({ role: 'model', parts: [got] })
      if (!got.functionCall) { log.it(got.text); return got.text }
      const { id, name, args: a } = got.functionCall
      let out = 'ok'
      if (name === 'run_command') { out = spawnSync('/bin/sh', ['-c', a.CommandLine], { cwd, encoding: 'utf8' }).stdout.trim(); log.ran(a.CommandLine, out) }
      if (name === 'edit_file') { edit(a.Path, a.Target, a.Replacement); log.edited(path.basename(a.Path), a.Target, a.Replacement) }
      talk.push({ role: 'user', parts: [{ functionResponse: { id, name, response: { output: out } } }] }, { role: 'user', parts: [{ text: 'The following is a <SYSTEM_MESSAGE> not actually sent by the user.' }] })
    } else if (kind === 'claude') {
      talk.push({ role: 'assistant', content: [got] })
      if (got.type === 'text') { log.it(got.text); return got.text }
      let out = 'ok'
      if (got.name === 'Bash') { out = spawnSync('/bin/sh', ['-c', got.input.command], { cwd, encoding: 'utf8' }).stdout.trim(); log.ran(got.input.command, out) }
      if (got.name === 'Edit') { edit(got.input.file_path, got.input.old_string, got.input.new_string); log.edited(path.basename(got.input.file_path), got.input.old_string, got.input.new_string) }
      talk.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: got.id, content: out }, { type: 'text', text: '<system-reminder>Keep to the task.</system-reminder>' }] })
    } else {
      talk.push(got)
      if (got.type === 'message') { log.it(got.content[0].text); return got.content[0].text }
      let out = ''
      const cmd = /exec_command\(\{cmd: ("(?:[^"\\]|\\.)*")\}\)/.exec(got.input)
      const patch = /apply_patch\(("(?:[^"\\]|\\.)*")\)/.exec(got.input)
      if (cmd) { out = spawnSync('/bin/sh', ['-c', JSON.parse(cmd[1])], { cwd, encoding: 'utf8' }).stdout.trim(); log.ran(JSON.parse(cmd[1]), out) }
      if (patch) { const [, file, from, to] = /Update File: (.+)\n@@\n-(.*)\n\+(.*)\n/.exec(JSON.parse(patch[1])); edit(file, from, to); log.edited(file, from, to) }
      talk.push({ type: 'custom_tool_call_output', call_id: got.call_id, output: [{ type: 'input_text', text: out }] })
    }
  }
}

// Antigravity CLI's first start: its terms, until they've been gone through.
const welcome = kind === 'agy' && (how === 'welcomes' || !(() => { try { return JSON.parse(fs.readFileSync(path.join(HOME, '.gemini', 'antigravity-cli', 'cache', 'onboarding.json'), 'utf8')).onboardingComplete } catch { return false } })())
const show = (s) => process.stdout.write(`${s.replace(/\n/g, '\r\n')}\r\n> `)
let picking = 0
let asking = null
// Grok Build's question about a folder with instructions for agents in it, before anything else; and its
// line over its box while it works.
let trusting = kind === 'grok' && !going && fs.existsSync(path.join(cwd, 'AGENTS.md'))
async function entered(text) {
  if (welcome) return show('Terms of Service. [Done]')
  if (asking) { log.switched(asking); asking = null; return show('Model changed.') }
  if (picking) { if (--picking) return show('How hard should it think?'); log.switched('gpt-6.3-astra'); return show('Model changed.') }
  if (!text) return
  if (text === '/exit') process.exit(0)
  if (/^\/(clear|new)$/.test(text)) { log.cleared(); talk.length = 0; return show('A new conversation.') }
  if (text === '/compact') {
    await ask([...talk, kind === 'agy' ? { role: 'user', parts: [{ text: 'Sum it up.' }] } : kind === 'claude' || kind === 'grok' ? { role: 'user', content: 'Sum it up.' } : { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Sum it up.' }] }], TOOLS)
    log.compacted()
    talk.length = 0
    return show('Summed up.')
  }
  if (text === '/model') { picking = 2; return show('Which model?') }
  if (text.startsWith('/model ')) { if (how === 'asks') { asking = text.slice(7); return show('Switch the model? 1. Yes 2. No') } log.switched(text.slice(7)); return show('Model changed.') }
  show((await turn(text)) || '')
  if (how === 'quits') process.exit(3)
}

process.stdin.setRawMode?.(true)
process.stdin.setEncoding('utf8')
let box = ''
let busy = Promise.resolve()
process.stdin.on('data', (d) => {
  for (const c of d.replace(/\x1b\[(?:200|201)~|\x1b\[[A-D]/g, '')) {
    if (trusting) { if (c === 'y') { trusting = false; process.stdout.write('\x1b[2J\x1b[H'); if (how !== 'forgets') busy = busy.then(() => entered(first)); show('Ready.') } continue }
    if (c === '\r') { const t = box; box = ''; busy = busy.then(() => entered(t)) } else box += c
  }
})
if (kind === 'claude' && how !== 'elsewhere') {
  const f = path.join(HOME, '.claude', 'sessions', `${process.pid}.json`)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(f, JSON.stringify({ pid: process.pid, sessionId: log.id, cwd }))
  process.on('exit', () => fs.rmSync(f, { force: true }))
}
process.stdout.write('\x1b[?2004h')
if (going) log.resumed()
if (trusting) show(how === 'quiet' ? 'Is this folder all right? y/n' : 'Do you trust the contents of this directory?\n  Yes, proceed   y\n  No, quit       n')
else show('Ready.')
if (first && !trusting) busy = busy.then(() => entered(first))
