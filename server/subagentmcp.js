// MCP stdio server giving an orchestrator session tools to spawn cross-provider subagents
// on the user's other model subscriptions (Claude Code, Codex, Antigravity CLI, Gemini CLI, etc.)
// with isolated git worktrees and structured quality verification.
//
//   node subagentmcp.js <subagent-tools/<pane>.json>
//
// JSON-RPC 2.0 over stdin/stdout (newline-delimited), matching screenmcp.js.
import fs from 'node:fs'
import readline from 'node:readline'

const PROTOCOL = '2025-06-18'
const keyFile = process.argv[2] || null
const reach = () => {
  try {
    const j = JSON.parse(fs.readFileSync(keyFile, 'utf8'))
    return j && typeof j.url === 'string' && typeof j.key === 'string' && typeof j.pane === 'string' ? j : null
  } catch {
    return null
  }
}

const TOOLS = [
  {
    name: 'list_worker_models',
    title: 'List available subagent providers and models',
    description: 'Lists the user\'s enabled subagent providers/models for this session and all installed subscription CLIs available on this computer.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'run_subagent',
    title: 'Spawn a subagent on another model subscription',
    description: 'Delegates a focused subtask to another installed model CLI (e.g. claude, codex, agy, gemini) using the user\'s existing subscription tokens. Use mode="readonly" for research/review/planning, or mode="worktree" for code edits (runs in an isolated git branch and returns a diff + verification packet without touching your main checkout until you review and call apply_subagent). Pass verifyCommand (e.g. "npm test" or "node --check ...") for code changes to verify quality.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', description: 'Worker CLI provider: claude, codex, agy, gemini, grok, cursor, opencode, copilot, or qwen. Optional if the user enabled a preferred worker model.' },
        model: { type: 'string', description: 'Optional specific model ID for the worker provider (e.g. sonnet, haiku, gpt-6-luna, gemini-4-neon).' },
        role: { type: 'string', minLength: 1, maxLength: 80, description: 'Short 2-6 word label for what this subagent is doing (shown in the Bridge AI Subagents UI).' },
        prompt: { type: 'string', minLength: 1, maxLength: 32000, description: 'Clear, self-contained task brief with exact file paths, constraints, and acceptance criteria.' },
        mode: { type: 'string', enum: ['readonly', 'worktree'], description: 'readonly (default) for analysis/review; worktree for code changes in an isolated git branch.' },
        verifyCommand: { type: 'string', maxLength: 500, description: 'Optional shell command to run inside the isolated worktree after the worker finishes (e.g. unit tests or build check) to verify output quality.' },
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
    description: 'Returns the status, worker response, diff summary, changed files, and quality verification output of a spawned subagent. Set wait=true to block until a background worker finishes.',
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
    title: 'Apply or discard verified subagent changes',
    description: 'After reviewing the worker\'s diff and verification output, applies a worktree subagent\'s patch cleanly to your working directory (checking for conflicts first) and removes the temporary worktree. Set discard=true to reject low-quality changes and clean up the worktree.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', minLength: 1, maxLength: 80, description: 'Subagent ID to apply or discard.' },
        discard: { type: 'boolean', description: 'If true, discards the worker\'s branch/worktree without touching your workspace.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'cancel_subagent',
    title: 'Stop a running subagent',
    description: 'Stops an active cross-provider subagent and cleans up its temporary worktree.',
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
    return { error: `Bridge AI isn't reachable at ${r.url}: ${e.message}` }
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
        capabilities: { tools: {} },
        serverInfo: { name: 'bridge-ai-subagents', version: '1' },
        instructions: 'Tools to delegate focused subtasks to the user\'s other installed AI model subscriptions. Always inspect worker diffs and run verification commands before applying changes so output quality stays high.',
      },
    })
  }
  if (m.method === 'tools/list') return send({ id: m.id, result: { tools: TOOLS } })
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
  let chain = Promise.resolve()
  const rl = readline.createInterface({ input: process.stdin })
  rl.on('line', (line) => { chain = chain.then(() => handle(line)).catch(() => {}) })
  rl.on('close', () => { chain.finally(() => process.stdout.write('', () => process.exit(0))) })
}
