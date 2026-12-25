// The part of the llama-server stand-in (llama-server.mjs) a coding agent talks to, through Bridge
// AI's gate (server/localgate.js), in llama-server b11960's own shapes: POST /v1/messages and
// /v1/messages/count_tokens (Claude Code), /v1/responses (Codex), /v1/chat/completions streamed
// (OpenCode), and GET /slots, how far it is with reading. Each request is noted in BRIDGE_LLAMA_LOG:
// { agent, model, class, in, cached, tools, choice, effort, stream, said }. Four letters count as a token. What it
// read last stays read (one slot): only what comes after it counts as new (cached).
// What the last message says decides how it goes:
//   "read for <n> s"   reads that long first, counted in /slots, with comments sent meanwhile
//   "write for <n> s"  writes that long
//   "use <command>"    asks to run it (Bash, or Codex's exec_command), then answers with what came back
//   "crash midway"     stops the process once some of the answer is out, the first time
//   "stop before"      stops the process before anything is out, the first time
//   "out of memory…"   refuses, as a computer without the memory would
// More than -c tokens is refused in llama-server's own words. Anything else: "Done here: <its words>".
import fs from 'node:fs'

const tok = (o) => Math.ceil((typeof o === 'string' ? o : JSON.stringify(o ?? '')).length / 4)
const textOf = (c) => (typeof c === 'string' ? c : (c || []).map((x) => x.text || '').join('\n'))
let slot = { text: '', total: 0, done: 0, cached: 0, busy: false }
export const slots = (ctx) => [{ id: 0, n_ctx: ctx, is_processing: slot.busy, n_prompt_tokens: slot.total, n_prompt_tokens_processed: slot.done, n_prompt_tokens_cache: slot.cached }]
export const isAgents = (url) => /^\/v1\/(messages(\/count_tokens)?|responses)(\?|$)/.test(url)

export async function answer(req, res, body, { ctx, log, mark }) {
  const how = req.url.startsWith('/v1/messages') ? 'messages' : req.url.startsWith('/v1/responses') ? 'responses' : 'chat'
  const list = body.messages || body.input || []
  const all = JSON.stringify([body.tools, body.system || body.instructions, list])
  const total = tok(all)
  const json = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) }
  if (req.url.includes('count_tokens')) return json(200, { input_tokens: total })
  // (What each adds of its own round your words isn't yours.)
  const yours = (m) => textOf(m.content).replace(/<(system-reminder|environment_context|user_instructions)>[\s\S]*?<\/\1>/g, '').trim()
  const said = [...list].reverse().filter((m) => m.role === 'user').map(yours).find(Boolean) || ''
  let same = 0
  while (same < all.length && same < slot.text.length && all[same] === slot.text[same]) same++
  const cached = Math.floor(same / 4)
  log({ agent: how, model: body.model, class: req.headers['x-claude-code-request-class'] || null, in: total, cached, tools: body.tools?.length || 0, choice: body.tool_choice || null, effort: body.chat_template_kwargs?.reasoning_effort || body.reasoning_effort || body.reasoning?.effort || null, stream: !!body.stream, said: said.slice(0, 300) })
  if (total > ctx) return json(400, { error: { code: 400, message: `request (${total} tokens) exceeds the available context size (${ctx} tokens), try increasing it`, type: 'exceed_context_size_error', n_prompt_tokens: total, n_ctx: ctx } })
  if (/^out of memory/.test(said)) return json(500, { error: { code: 500, message: 'failed to allocate buffer: out of memory (stand-in)', type: 'server_error' } })
  const once = (name) => { const f = `${mark}.${name}`; if (fs.existsSync(f)) return false; fs.writeFileSync(f, '1'); return true }
  if (/stop before/.test(said) && once('before')) process.exit(1)
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  slot = { text: all, total, done: 0, cached, busy: true }
  let gone = false
  res.on('close', () => { gone = true; slot.busy = false })
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  const ev = (type, d) => res.write(how === 'chat' ? `data: ${JSON.stringify(d)}\n\n` : `event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`)
  const secs = (re) => Number(re.exec(said)?.[1] || 0) * 1000
  const reading = secs(/read for ([\d.]+) s/)
  for (let t = 0; t < reading && !gone; t += 200) { slot.done = Math.floor((total - cached) * (t / reading)); res.write(':\n\n'); await wait(200) }
  if (gone) return
  slot.done = total - cached
  const last = list[list.length - 1] || {}
  const back = how === 'messages' ? (Array.isArray(last.content) ? last.content.find((c) => c.type === 'tool_result') : null) : how === 'responses' ? (/_output$/.test(last.type || '') ? last : null) : last.role === 'tool' ? last : null
  const run = !back && body.tools?.length ? /use `([^`]+)`/.exec(said)?.[1] : null
  const words = back ? `It said: ${textOf(back.content ?? back.output).trim().slice(0, 200)}` : `Done here: ${said.slice(0, 120)}`
  const id = Date.now().toString(36)
  const pieces = words.match(/[\s\S]{1,12}/g) || ['']
  const each = Math.max(5, secs(/write for ([\d.]+) s/) / pieces.length)
  const say = async (put) => { for (const [i, p] of pieces.entries()) { if (gone) return; if (i === 2 && /crash midway/.test(said) && once('midway')) process.exit(1); put(p); await wait(each) } }
  const usage = { input_tokens: total - cached, cache_read_input_tokens: cached, output_tokens: tok(words) }
  if (how === 'messages') {
    ev('message_start', { message: { id: `msg_${id}`, type: 'message', role: 'assistant', content: [], model: body.model, stop_reason: null, stop_sequence: null, usage: { ...usage, output_tokens: 0 } } })
    ev('content_block_start', { index: 0, content_block: run ? { type: 'tool_use', id: `toolu_${id}`, name: 'Bash', input: {} } : { type: 'text', text: '' } })
    if (run) ev('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ command: run, description: 'Run it' }) } })
    else await say((text) => ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text } }))
    ev('content_block_stop', { index: 0 })
    ev('message_delta', { delta: { stop_reason: run ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: usage.output_tokens } })
    ev('message_stop', {})
  } else if (how === 'responses') {
    const t = body.tools?.find((x) => /exec_command|shell/.test(x.name || ''))
    const item = run && t ? { type: 'function_call', id: `fc_${id}`, call_id: `call_${id}`, name: t.name, arguments: JSON.stringify(t.name === 'exec_command' ? { cmd: run } : { command: ['bash', '-lc', run] }), status: 'completed' }
      : { type: 'message', id: `msg_${id}`, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: words, annotations: [] }] }
    const response = { id: `resp_${id}`, object: 'response', model: body.model }
    ev('response.created', { response: { ...response, status: 'in_progress', output: [] } })
    ev('response.output_item.added', { output_index: 0, item: { ...item, status: 'in_progress', ...(item.content ? { content: [] } : { arguments: '' }) } })
    if (item.content) await say((delta) => ev('response.output_text.delta', { output_index: 0, content_index: 0, item_id: item.id, delta }))
    ev('response.output_item.done', { output_index: 0, item })
    ev('response.completed', { response: { ...response, status: 'completed', output: [item], usage: { input_tokens: total, input_tokens_details: { cached_tokens: cached }, output_tokens: usage.output_tokens, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: total + usage.output_tokens } } })
  } else {
    const chunk = (delta, more = {}) => ev('', { id: `c_${id}`, object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta, finish_reason: null, ...more }] })
    chunk({ role: 'assistant', content: null })
    if (run) chunk({ tool_calls: [{ index: 0, id: `call_${id}`, type: 'function', function: { name: 'bash', arguments: JSON.stringify({ command: run, description: 'Run it' }) } }] })
    else await say((content) => chunk({ content }))
    chunk({}, { finish_reason: run ? 'tool_calls' : 'stop' })
    ev('', { id: `c_${id}`, object: 'chat.completion.chunk', model: body.model, choices: [], usage: { prompt_tokens: total, completion_tokens: usage.output_tokens, prompt_tokens_details: { cached_tokens: cached } } })
    res.write('data: [DONE]\n\n')
  }
  slot.busy = false
  res.end()
}
