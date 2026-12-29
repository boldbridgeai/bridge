// Stand-in Claude Code for Talk's quick answers (server/talkquick.js): started once for a conversation
// with stream-json both ways, it answers each message a word at a time, as Claude Code's
// --include-partial-messages writes it, then the result.
//   ~/quick.json says how: { ready (ms before it reads anything, as it starts), first (ms to the first
//   word), per (ms a word), answers: [[words in what they said, the answer]], other (the answer to
//   anything else: PASS if not said), fail: 'limit' | 'error' | 'exit' }, looked at for each message.
//   ~/quick.log: { pid, at: 'start', args, settings, rules, env, cwd }, { at: 'ask', text, said },
//   { at: 'interrupt' }, { at: 'end' }.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const args = process.argv.slice(2)
const val = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null }
const read = (f) => { try { return fs.readFileSync(f, 'utf8') } catch { return null } }
const how = () => ({ ready: 0, first: 350, per: 25, answers: [], other: 'PASS', ...JSON.parse(read(path.join(os.homedir(), 'quick.json')) || '{}') })
const note = (o) => fs.appendFileSync(path.join(os.homedir(), 'quick.log'), `${JSON.stringify({ pid: process.pid, t: Date.now(), ...o })}\n`)
const out = (o) => process.stdout.write(`${JSON.stringify({ session_id: 'quick-1', ...o })}\n`)
const wait = (ms) => new Promise((r) => { setTimeout(r, ms) })
note({ at: 'start', args, settings: JSON.parse(read(val('--settings')) || 'null'), rules: read(val('--system-prompt-file')), cwd: process.cwd(), env: Object.fromEntries(['MAX_THINKING_TOKENS', 'ENABLE_CLAUDEAI_MCP_SERVERS', 'CLAUDE_CODE_DISABLE_CLAUDE_MDS', 'CLAUDE_CODE_DISABLE_AUTO_MEMORY', 'CLAUDE_CODE_DISABLE_ARTIFACT', 'CLAUDE_CONFIG_DIR'].map((k) => [k, process.env[k] ?? null])) })
const queue = []
let stop = null
let busy = false
async function answer(text) {
  const h = how()
  const said = /They said, out loud: ([\s\S]*)$/.exec(text)?.[1].trim() || ''
  note({ at: 'ask', text, said })
  let stopped = false
  const stopP = new Promise((r) => { stop = () => { stopped = true; r() } })
  const over = async (ms) => { await Promise.race([wait(ms), stopP]); return stopped }
  if (h.fail === 'exit') process.exit(1)
  const result = (o) => out({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, usage: { input_tokens: 40, cache_creation_input_tokens: 0, cache_read_input_tokens: 900, output_tokens: 24 }, ...o })
  if (h.fail) { await over(h.first); return result({ is_error: true, result: h.fail === 'limit' ? 'You\'ve hit your weekly limit · resets 4am (America/Los_Angeles)' : 'API Error: 500' }) }
  const a = (h.answers.find(([w]) => said.toLowerCase().includes(w.toLowerCase())) || [null, h.other])[1]
  if (await over(h.first)) return result({ subtype: 'error_during_execution', is_error: true, result: '' })
  for (const w of a.match(/\S+\s*/g) || []) {
    out({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: w } } })
    if (await over(h.per)) return result({ subtype: 'error_during_execution', is_error: true, result: '' })
  }
  out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: a }] } })
  result({ result: a })
}
async function next() {
  if (busy) return
  busy = true
  while (queue.length) await answer(queue.shift())
  busy = false
}
let buf = ''
wait(how().ready).then(() => {
  out({ type: 'system', subtype: 'init', tools: [], mcp_servers: [] })
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (d) => {
    buf += d
    for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
      let j = null
      try { j = JSON.parse(buf.slice(0, i)) } catch { /* not one */ }
      buf = buf.slice(i + 1)
      if (j?.type === 'control_request') { note({ at: 'interrupt' }); stop?.(); out({ type: 'control_response', response: { subtype: 'success', request_id: j.request_id } }) }
      if (j?.type === 'user') { queue.push((j.message.content || []).map((c) => c.text || '').join('\n')); next() }
    }
  })
  process.stdin.on('end', () => { note({ at: 'end' }); process.exit(0) })
})
process.on('SIGTERM', () => { note({ at: 'end' }); process.exit(143) })
