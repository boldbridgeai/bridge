// The stand-in model a CLI is taken through a conversation against (drive.mjs): both APIs the CLIs
// speak (Claude Code's /v1/messages, Codex's /v1/responses), answering from the script alone
// (conversation.js), on 127.0.0.1 and nowhere else. For a step that runs a command or edits a file it
// asks for that with whichever tool the CLI offers for it, then answers once what came back is in.
// Whatever else a CLI asks for itself (a title, a summary for /compact, whether a model is there)
// gets a short made-up answer.
import http from 'node:http'

const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (typeof x?.text === 'string' ? x.text : '')).join('\n') : '')
const isResult = (m) => /_output$/.test(m?.type || '') || (Array.isArray(m?.content) && m.content.some((b) => b?.type === 'tool_result'))
const resultText = (m) => (Array.isArray(m.content) ? m.content.filter((b) => b?.type === 'tool_result').map((b) => textOf(b.content)).join('\n') : textOf(m.output))

// Tools can come in groups (a `namespace` with tools of its own): each by itself, and which group it's in.
const each = (tools, group = null) => tools.flatMap((t) => (Array.isArray(t?.tools) ? each(t.tools, t.name || null) : t ? [group ? { ...t, group } : t] : []))
// What the program calls one, for a report: a plain name, or nothing of it.
const plain = (x) => (/^[a-z_][\w.-]{0,40}$/i.test(x || '') ? x : '*')
const listed = (tools) => tools.slice(0, 12).map((t) => `${t.group ? `${plain(t.group)}/` : ''}${plain(t.name || t.type)} (${plain(t.type || 'tool')})`).join(', ')

// What a turn takes, with the tools offered: the calls, one after the other; or why it can't be.
export function callsFor(kind, turn, offered) {
  const tools = each(offered)
  const r = calling(kind, turn, tools)
  return { ...r, calls: r.calls.map((c) => { const g = tools.find((t) => (t.name || t.type) === c.name)?.group; return g ? { ...c, group: g } : c }) }
}
function calling(kind, turn, tools) {
  if (!turn.does) return { calls: [] }
  const has = (n) => tools.find((t) => (t.name || t.type) === n)
  const none = () => ({ calls: [], why: `it offers no tool for it that the stand-in model knows (it offers ${listed(tools) || 'none'})` })
  if (kind === 'claude') {
    if (turn.does === 'command') return has('Bash') ? { calls: [{ name: 'Bash', input: { command: turn.command, description: 'Run the check' } }] } : none()
    const read = has('Read') ? [{ name: 'Read', input: { file_path: turn.path } }] : []
    if (has('Edit')) return { calls: [...read, { name: 'Edit', input: { file_path: turn.path, old_string: turn.from, new_string: turn.to } }] }
    if (has('Write')) return { calls: [...read, { name: 'Write', input: { file_path: turn.path, content: turn.after } }] }
    return none()
  }
  const patch = `*** Begin Patch\n*** Update File: ${turn.file}\n@@\n-${turn.from}\n+${turn.to}\n*** End Patch`
  const run = (cmd) => {
    const code = has('exec')
    if (code?.type === 'custom') return { custom: true, name: 'exec', input: `const r = await tools.exec_command({cmd: ${JSON.stringify(cmd)}});\ntext(r.output);` }
    if (has('exec_command')) return { name: 'exec_command', input: { cmd } }
    if (has('shell_command')) return { name: 'shell_command', input: { command: cmd } }
    if (has('shell')) return { name: 'shell', input: { command: ['bash', '-lc', cmd] } }
    return null
  }
  if (turn.does === 'command') { const c = run(turn.command); return c ? { calls: [c] } : none() }
  if (has('exec')?.type === 'custom') return { calls: [{ custom: true, name: 'exec', input: `text(await tools.apply_patch(${JSON.stringify(patch)}));` }] }
  const own = has('apply_patch')
  if (own) return { calls: [own.type === 'custom' ? { custom: true, name: 'apply_patch', input: patch } : { name: 'apply_patch', input: { input: patch } }] }
  const c = run(`apply_patch <<'EOF'\n${patch}\nEOF`)
  return c ? { calls: [c] } : none()
}

export async function startModel(kind) {
  const turns = [] // as they're about to be said (expect), each with what came of it
  const other = [] // what else was asked for, that isn't here
  let sides = 0
  let n = 0
  const server = http.createServer((req, res) => {
    let raw = ''
    req.setEncoding('utf8')
    req.on('data', (d) => { raw += d; if (raw.length > 64 * 1024 * 1024) req.destroy() })
    req.on('end', () => { try { answer(req, res, raw) } catch (e) { try { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { type: 'api_error', message: String(e.message) } })) } catch { res.destroy() } } })
  })
  function answer(req, res, raw) {
    const at = new URL(req.url, 'http://127.0.0.1').pathname
    const json = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(req.method === 'HEAD' ? '' : JSON.stringify(o)) }
    const asks = req.method === 'POST' && (kind === 'claude' ? at === '/v1/messages' : at === '/v1/responses')
    if (req.method === 'POST' && at === '/v1/messages/count_tokens') return json(200, { input_tokens: 1000 })
    if (!asks) { other.push(`${req.method} ${at.split('/').map((x) => (/^(?:v\d|[a-z_-]{0,24})$/.test(x) ? x : '*')).join('/')}`); return json(req.method === 'HEAD' ? 200 : 404, { type: 'error', error: { type: 'not_found_error', message: 'Not here: a stand-in model.' } }) }
    const body = JSON.parse(raw)
    const list = (kind === 'claude' ? body.messages : body.input) || []
    const tools = [...(body.tools || []), ...list.filter((m) => m?.type === 'additional_tools').flatMap((m) => m.tools || [])]
    // Which turn it's on: the latest said that's in there, where, and what's come back since.
    const at2 = (t) => list.findLastIndex((m) => m?.role === 'user' && textOf(m.content).includes(t.text))
    const turn = [...turns].reverse().find((t) => at2(t) >= 0)
    const since = turn ? list.slice(at2(turn) + 1) : []
    const back = since.filter(isResult)
    // (Its own requests carry the conversation too, with a question of their own after it.)
    const mine = turn && tools.length > 0 && !since.some((m) => m?.role === 'user' && !isResult(m) && !/^\s*<[a-z_-]+>/.test(textOf(m.content)))
    let call = null
    let words = 'Where it stands: everything asked for so far is done.'
    if (mine) {
      turn.model = body.model
      const { calls, why } = callsFor(kind, turn, tools)
      if (why) turn.why = why
      turn.came = back.map(resultText).join('\n')
      call = calls[back.length] || null
      words = turn.reply
    } else {
      sides++
      const schema = body.output_config?.format?.schema || body.text?.format?.schema
      if (schema) words = JSON.stringify(Object.fromEntries(Object.entries(schema.properties || {}).map(([k, v]) => [k, v?.type === 'boolean' ? false : v?.type === 'number' || v?.type === 'integer' ? 0 : v?.type === 'array' ? [] : 'Stand-in'])))
      else if (kind === 'claude') words = `<summary>${words}</summary>`
    }
    const done = () => { if (mine && !call) turn.answered = Date.now() }
    ;(kind === 'claude' ? messages : responses)(res, body, words, call, done)
  }
  const stream = (res) => { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }); return (type, d = {}) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`) }
  function messages(res, body, words, call, done) {
    const id = `${Date.now().toString(36)}${++n}`
    const block = call ? { type: 'tool_use', id: `toolu_${id}`, name: call.name, input: call.input } : { type: 'text', text: words }
    const whole = { id: `msg_${id}`, type: 'message', role: 'assistant', model: body.model, content: [block], stop_reason: call ? 'tool_use' : 'end_turn', stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }
    res.on('finish', done)
    if (!body.stream) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(whole)); return }
    const ev = stream(res)
    ev('message_start', { message: { ...whole, content: [], stop_reason: null, usage: { ...whole.usage, output_tokens: 0 } } })
    ev('content_block_start', { index: 0, content_block: call ? { ...block, input: {} } : { type: 'text', text: '' } })
    ev('content_block_delta', { index: 0, delta: call ? { type: 'input_json_delta', partial_json: JSON.stringify(call.input) } : { type: 'text_delta', text: words } })
    ev('content_block_stop', { index: 0 })
    ev('message_delta', { delta: { stop_reason: whole.stop_reason, stop_sequence: null }, usage: { output_tokens: 20 } })
    ev('message_stop')
    res.end()
  }
  function responses(res, body, words, call, done) {
    const id = `${Date.now().toString(36)}${++n}`
    const item = call ? { type: call.custom ? 'custom_tool_call' : 'function_call', id: `${call.custom ? 'ctc' : 'fc'}_${id}`, call_id: `call_${id}`, name: call.name, ...(call.group && { namespace: call.group }), ...(call.custom ? { input: call.input } : { arguments: JSON.stringify(call.input) }), status: 'completed' }
      : { type: 'message', id: `msg_${id}`, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: words, annotations: [] }] }
    const whole = { id: `resp_${id}`, object: 'response', model: body.model, status: 'completed', output: [item], usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 0 }, output_tokens: 20, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 1020 } }
    res.on('finish', done)
    if (body.stream === false) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(whole)); return }
    const ev = stream(res)
    ev('response.created', { response: { ...whole, status: 'in_progress', output: [], usage: null } })
    ev('response.output_item.added', { output_index: 0, item: { ...item, status: 'in_progress', ...(item.content ? { content: [] } : call.custom ? { input: '' } : { arguments: '' }) } })
    if (!call) ev('response.output_text.delta', { output_index: 0, content_index: 0, item_id: item.id, delta: words })
    ev('response.output_item.done', { output_index: 0, item })
    ev('response.completed', { response: whole })
    res.end()
  }
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    expect: (turn) => { turns.push(turn); return turn },
    sides: () => sides,
    other: () => [...new Set(other)],
    close: () => { server.closeAllConnections?.(); server.close() },
  }
}
