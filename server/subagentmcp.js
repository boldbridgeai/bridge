// MCP stdio server giving an orchestrator session tools to hand subtasks to the person's other
// agent CLIs (multisubagent.js), each in its own copy of the folder, with the diff and the result
// of a check to look at before anything is applied.
//
//   node subagentmcp.js <subagent-tools/<pane>.json>
//
// JSON-RPC 2.0 over stdin/stdout (newline-delimited), matching screenmcp.js. The file has where
// Bridge AI is and this attachment's key; once the person turns the session's subagents off it says
// off instead, and the tools list nothing (tools/list_changed tells the agent so).
import fs from 'node:fs'
import readline from 'node:readline'

const PROTOCOL = '2025-06-18'
const keyFile = process.argv[2] || null
const reach = () => {
  try {
    const j = JSON.parse(fs.readFileSync(keyFile, 'utf8'))
    if (j?.off === true) return { off: true }
    return j && typeof j.url === 'string' && typeof j.key === 'string' && typeof j.pane === 'string' ? j : null
  } catch {
    return null
  }
}
const isOn = () => !!reach()?.key

// What the orchestrator is told once, as the server starts (not in the person's message).
const INSTRUCTIONS = [
  'You can hand focused subtasks to other AI agents the person has signed in to on this computer (workers), with these tools. Call list_worker_models first: use only the workers it lists, in the modes it lists for each.',
  'mode="readonly" for research, review and planning; mode="worktree" for code changes, which a worker makes in its own copy of the folder and which come back as a diff. Nothing reaches the person\'s folder until it is applied.',
  'Give each worker a clear scope and acceptance criteria. For code changes, pass a verifyCommand (a test or build check): it is shown to the person, and unless this session has Full access it runs only once they OK it on the Subagents card.',
  'Look at the diff and the check\'s result before you call apply_subagent. Changes without a passing check, or that overlap what changed in the folder since, are applied only by the person. If a tool says it is waiting for the person, tell them what you are waiting for, then call get_subagent with wait=true.',
].join(' ')

const TOOLS = [
  {
    name: 'list_worker_models',
    title: 'List available subagent providers and models',
    description: 'Lists the workers the person picked for this session: each one\'s kind, model and the modes it can work in (readonly, worktree). Only these can be used.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'run_subagent',
    title: 'Spawn a subagent on another model subscription',
    description: 'Hands a focused subtask to one of the workers list_worker_models lists, on the person\'s own sign-in for it. mode="readonly" for research, review or planning; mode="worktree" for code changes, made in the worker\'s own copy of the folder and returned as a diff (nothing touches the folder until apply_subagent). verifyCommand (e.g. "npm test") is run in that copy once the person OKs it (on Full access, by itself).',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', description: 'The worker\'s kind, as list_worker_models gives it (claude or codex). Optional: the first worker the person picked otherwise.' },
        model: { type: 'string', description: 'The worker\'s model, as list_worker_models gives it. Optional: the one the person picked otherwise.' },
        role: { type: 'string', minLength: 1, maxLength: 80, description: 'Short 2-6 word label for what this subagent is doing (shown in the Bridge AI Subagents UI).' },
        prompt: { type: 'string', minLength: 1, maxLength: 32000, description: 'Clear, self-contained task brief with exact file paths, constraints, and acceptance criteria.' },
        mode: { type: 'string', enum: ['readonly', 'worktree'], description: 'readonly (default) for analysis/review; worktree for code changes in an isolated git branch.' },
        verifyCommand: { type: 'string', maxLength: 500, description: 'Optional shell command, one line of plain text, to check a worktree worker\'s changes in a fresh copy of them (e.g. unit tests or a build). Shown to the person in full; runs once they OK it, unless this session has Full access.' },
        background: { type: 'boolean', description: 'If true, returns immediately with the subagent ID so you can run multiple workers in parallel and call get_subagent(wait=true) later.' },
        timeoutSeconds: { type: 'integer', minimum: 30, maximum: 600, description: 'Optional timeout in seconds (default 300).' },
      },
      required: ['role', 'prompt'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'get_subagent',
    title: 'Check or wait for a subagent result',
    description: 'Returns a subagent\'s status, its answer, the files it changed with a diff preview, and its check\'s result. Set wait=true to wait until it finishes (and, for a few minutes, for the person\'s answer when it waits on them).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', minLength: 1, maxLength: 80, description: 'Subagent ID returned by run_subagent.' },
        wait: { type: 'boolean', description: 'Wait until the subagent finishes before returning.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'apply_subagent',
    title: 'Apply or discard a subagent\'s changes',
    description: 'After you have looked at its diff and its check, applies a worktree subagent\'s changes to the folder (only if they still fit; nothing is written otherwise) and removes its copy. On Ask first, and for changes without a passing check, this waits for the person\'s OK. discard=true throws its changes away.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', minLength: 1, maxLength: 80, description: 'Subagent ID to apply or discard.' },
        discard: { type: 'boolean', description: 'If true, throws its changes and its copy away without touching the folder.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'cancel_subagent',
    title: 'Stop a running subagent',
    description: 'Stops a subagent (its worker or its check, and anything they started) and removes its copy of the folder.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', minLength: 1, maxLength: 80, description: 'Subagent ID to stop.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  },
]

async function call(action, args) {
  const r = reach()
  if (r?.off) return { error: 'Subagents are off for this session. The person turns them on in its Subagents menu.' }
  if (!r) return { error: 'Bridge AI subagent tool config is missing. Start this session again in Bridge AI.' }
  const timeout = action === 'run_subagent' || (action === 'get_subagent' && args.wait) ? 620_000 : 45_000
  let res
  try {
    res = await fetch(`${r.url}/api/subagents/mcp/${encodeURIComponent(action)}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${r.key}`,
        'x-bridge-subagent-pane': r.pane,
      },
      body: JSON.stringify(args || {}),
      signal: AbortSignal.timeout(timeout),
    })
  } catch (e) {
    return { error: `Bridge AI isn't reachable: ${e.message}` }
  }
  const j = await res.json().catch(() => ({}))
  if (!res.ok) return { error: j.error || `Bridge AI refused (${res.status})` }
  return j
}

const send = (o) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...o })}\n`)

async function handle(line) {
  let m
  try { m = JSON.parse(line) } catch { return }
  if (m.id === undefined) return
  if (m.method === 'initialize') {
    return send({
      id: m.id,
      result: {
        protocolVersion: m.params?.protocolVersion || PROTOCOL,
        capabilities: { tools: { listChanged: true } },
        serverInfo: { name: 'bridge-ai-subagents', version: '2' },
        instructions: INSTRUCTIONS,
      },
    })
  }
  if (m.method === 'tools/list') return send({ id: m.id, result: { tools: isOn() ? TOOLS : [] } })
  if (m.method === 'tools/call') {
    const name = String(m.params?.name || '')
    if (!TOOLS.some((t) => t.name === name)) return send({ id: m.id, error: { code: -32602, message: `No tool called ${name.slice(0, 60)}` } })
    const a = m.params?.arguments && typeof m.params.arguments === 'object' ? m.params.arguments : {}
    const r = await call(name, a)
    if (r.error && Object.keys(r).length === 1) {
      return send({ id: m.id, result: { content: [{ type: 'text', text: String(r.error) }], isError: true } })
    }
    return send({ id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(r, null, 2) }], ...(r.status === 'failed' ? { isError: true } : {}) } })
  }
  if (m.method === 'ping') return send({ id: m.id, result: {} })
  send({ id: m.id, error: { code: -32601, message: `No method ${m.method}` } })
}

if (keyFile) {
  // Turned off or on again in Bridge AI: the agent is told its tools changed.
  let was = isOn()
  setInterval(() => {
    const on = isOn()
    if (on !== was) { was = on; send({ method: 'notifications/tools/list_changed' }) }
  }, 2000).unref()
  let chain = Promise.resolve()
  const rl = readline.createInterface({ input: process.stdin })
  rl.on('line', (line) => { chain = chain.then(() => handle(line)).catch(() => {}) })
  rl.on('close', () => { chain.finally(() => process.stdout.write('', () => process.exit(0))) })
}
