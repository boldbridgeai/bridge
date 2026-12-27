// The stand-in model a CLI is taken through a conversation against (drive.mjs): the APIs the CLIs
// speak (Claude Code's /v1/messages, Codex's /v1/responses, Antigravity CLI's the Gemini API's
// generateContent and streamGenerateContent, ai.google.dev/api/generate-content, Grok Build's
// /v1/chat/completions, docs.x.ai), answering from the
// script alone (conversation.js), on 127.0.0.1 and nowhere else. For a step that runs a command or
// edits a file it asks for that with whichever tool the CLI offers for it, then answers once what came
// back is in. Whatever else a CLI asks for itself (a title, a summary for /compact, whether a model is
// there) gets a short made-up answer.
import http from 'node:http'

const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (typeof x?.text === 'string' ? x.text : '')).join('\n') : '')
// (A result: Codex's item, Claude Code's block, the Gemini API's part.)
const inside = (b) => (b?.type === 'tool_result' ? textOf(b.content) : b?.functionResponse ? JSON.stringify(b.functionResponse.response ?? '') : null)
const isResult = (m) => m?.role === 'tool' || /_output$/.test(m?.type || '') || (Array.isArray(m?.content) && m.content.some((b) => inside(b) != null))
const resultText = (m) => (m.role === 'tool' ? textOf(m.content) : Array.isArray(m.content) ? m.content.map(inside).filter((x) => x != null).join('\n') : textOf(m.output))
// What a CLI adds itself as if you'd said it: a tag of its own, or a notice that opens with one.
const ITS_OWN = /^\s*(?:The following is an? )?<[a-z_-]+>/i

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
  // (Antigravity CLI's: antigravity.google/docs/hooks, Supported tools.)
  if (kind === 'agy') {
    if (turn.does === 'command') return has('run_command') ? { calls: [{ name: 'run_command', input: { CommandLine: turn.command, WaitMsBeforeAsync: 10000, toolSummary: 'Run the check' } }] } : none()
    const read = has('read_file') ? [{ name: 'read_file', input: { Path: turn.path } }] : []
    if (has('edit_file')) return { calls: [...read, { name: 'edit_file', input: { Path: turn.path, Target: turn.from, Replacement: turn.to } }] }
    if (has('write_file')) return { calls: [...read, { name: 'write_file', input: { Path: turn.path, Content: turn.after, Overwrite: true } }] }
    return none()
  }
  // (Grok Build's: its user guide's names for them, with what each asks for under the name it has there.)
  if (kind === 'grok') {
    const run = tools.find((t) => /^run_terminal_c(?:ommand|md)$|^bash$/.test(t.name))
    if (turn.does === 'command') return run ? { calls: [{ name: run.name, input: filled(run, [[/^(?:command|cmd)$/, turn.command]]) }] } : none()
    const [read, change] = [has('read_file'), has('search_replace')]
    const file = [/path|file/, turn.path]
    return change ? { calls: [...(read ? [{ name: 'read_file', input: filled(read, [file]) }] : []), { name: 'search_replace', input: filled(change, [file, [/^old/, turn.from], [/^new/, turn.to]]) }] } : none()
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

// What a tool is given, by its schema: ours under its names for them, and the rest it can't do without.
const filled = (tool, ours) => {
  const p = tool.parameters?.properties || {}
  const names = Object.keys(p)
  const given = Object.fromEntries(ours.map(([re, v]) => [names.find((n) => re.test(n)), v]).filter(([n]) => n))
  for (const n of tool.parameters?.required || []) if (!(n in given)) given[n] = n === 'description' ? 'Run the check' : inForm(p[n])
  return given
}

// The Gemini API's address: what's asked of which model.
const GEMINI = /^\/v1(?:beta|alpha)?\/models\/([\w.-]{1,80}):(\w+)$/
// An answer in the form a request asks for one (a JSON schema, in either's spelling of it).
const inForm = (schema) => {
  const t = String(schema?.type || '').toLowerCase()
  return t === 'object' ? Object.fromEntries(Object.entries(schema.properties || {}).map(([k, v]) => [k, inForm(v)])) : t === 'boolean' ? false : t === 'number' || t === 'integer' ? 0 : t === 'array' ? [] : 'Stand-in'
}

export async function startModel(kind, models = []) {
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
    const [, named, does] = (kind === 'agy' && GEMINI.exec(at)) || []
    const asks = req.method === 'POST' && (kind === 'claude' ? at === '/v1/messages' : kind === 'agy' ? /^(?:streamG|g)enerateContent$/.test(does || '') : at === (kind === 'grok' ? '/v1/chat/completions' : '/v1/responses'))
    if (req.method === 'POST' && at === '/v1/messages/count_tokens') return json(200, { input_tokens: 1000 })
    if (req.method === 'POST' && does === 'countTokens') return json(200, { totalTokens: 1000 })
    // (What Grok Build asks before anything else: which models there are, and whether you may use it.)
    if (kind === 'grok' && req.method === 'GET' && at === '/v1/models') return json(200, { object: 'list', data: models.map((id) => ({ id, object: 'model', created: 0, owned_by: 'stand-in' })) })
    if (kind === 'grok' && req.method === 'GET' && at === '/v1/settings') return json(200, { allow_access: true })
    if (!asks) { other.push(`${req.method} ${at.split('/').map((x) => (/^(?:v\d|[a-z_-]{0,24})$/.test(x) ? x : '*')).join('/')}`); return json(req.method === 'HEAD' ? 200 : 404, { type: 'error', error: { type: 'not_found_error', message: 'Not here: a stand-in model.' } }) }
    const body = JSON.parse(raw)
    if (kind === 'agy') Object.assign(body, { model: named, stream: does === 'streamGenerateContent' })
    const list = (kind === 'claude' ? body.messages : kind === 'agy' ? body.contents?.map((c) => ({ role: c.role || 'user', content: c.parts || [] })) : kind === 'grok' ? body.messages : body.input) || []
    const tools = kind === 'agy' ? (body.tools || []).flatMap((t) => t.functionDeclarations || []) : kind === 'grok' ? (body.tools || []).map((t) => t.function || t) : [...(body.tools || []), ...list.filter((m) => m?.type === 'additional_tools').flatMap((m) => m.tools || [])]
    // Which turn it's on: the latest said that's in there, where, and what's come back since.
    const at2 = (t) => list.findLastIndex((m) => m?.role === 'user' && textOf(m.content).includes(t.text))
    const turn = [...turns].reverse().find((t) => at2(t) >= 0)
    const since = turn ? list.slice(at2(turn) + 1) : []
    const back = since.filter(isResult)
    // (Its own requests carry the conversation too, with a question of their own after it.)
    const mine = turn && tools.length > 0 && !since.some((m) => m?.role === 'user' && !isResult(m) && !ITS_OWN.test(textOf(m.content)))
    let call = null
    let words = 'Where it stands: everything asked for so far is done.'
    if (mine) {
      // (Antigravity CLI's go by how hard they think too, gemini-4-neon-high: the API is told that by itself.)
      const hard = kind === 'agy' && body.generationConfig?.thinkingConfig?.thinkingLevel
      turn.model = hard ? `${body.model}-${String(hard).toLowerCase()}` : body.model
      const { calls, why } = callsFor(kind, turn, tools)
      if (why) turn.why = why
      turn.came = back.map(resultText).join('\n')
      call = calls[back.length] || null
      words = turn.reply
    } else {
      sides++
      const schema = body.output_config?.format?.schema || body.text?.format?.schema || body.response_format?.json_schema?.schema || body.generationConfig?.responseJsonSchema || body.generationConfig?.responseSchema
      if (schema) words = JSON.stringify(inForm({ ...schema, type: 'object' }))
      else if (kind === 'claude') words = `<summary>${words}</summary>`
    }
    const done = () => { if (mine && !call) turn.answered = Date.now() }
    const send = () => (kind === 'claude' ? messages : kind === 'agy' ? contents : kind === 'grok' ? completions : responses)(res, body, words, call, done)
    // (hold: how long it takes to begin, for a look at the screen meanwhile.)
    if (mine && turn.hold) setTimeout(send, turn.hold)
    else send()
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
  function completions(res, body, words, call, done) {
    const id = `${Date.now().toString(36)}${++n}`
    const said = call ? { role: 'assistant', content: null, tool_calls: [{ index: 0, id: `call_${id}`, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.input) } }] } : { role: 'assistant', content: words }
    const [why, usage] = [call ? 'tool_calls' : 'stop', { prompt_tokens: 1000, completion_tokens: 20, total_tokens: 1020 }]
    const whole = { id: `chatcmpl-${id}`, created: Math.floor(Date.now() / 1000), model: body.model }
    res.on('finish', done)
    if (!body.stream) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ...whole, object: 'chat.completion', choices: [{ index: 0, message: said, finish_reason: why }], usage })); return }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    const piece = (delta, finish, more = {}) => res.write(`data: ${JSON.stringify({ ...whole, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: finish }], ...more })}\n\n`)
    piece(said, null)
    piece({}, why, { usage })
    res.end('data: [DONE]\n\n')
  }
  // (The words first and why it ended after them, as the API sends them. A call has a signature of the
  // thinking before it, which goes back with it: Gemini 3 and later refuse one that comes without.)
  function contents(res, body, words, call, done) {
    const id = `${Date.now().toString(36)}${++n}`
    const part = call ? { functionCall: { id: `call_${id}`, name: call.name, args: call.input }, thoughtSignature: Buffer.from('stand-in').toString('base64') } : { text: words }
    const piece = (parts, more = {}) => ({ candidates: [{ content: { role: 'model', parts }, index: 0, ...more }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 20, totalTokenCount: 1020 }, modelVersion: body.model, responseId: `resp_${id}` })
    res.on('finish', done)
    if (!body.stream) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(piece([part], { finishReason: 'STOP' }))); return }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    for (const p of [piece([part]), piece([{ text: '' }], { finishReason: 'STOP' })]) res.write(`data: ${JSON.stringify(p)}\r\n\r\n`)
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
